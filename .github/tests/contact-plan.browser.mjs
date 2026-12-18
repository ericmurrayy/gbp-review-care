// node --test .github/tests/contact-plan.browser.mjs (installed Playwright and Chromium)
// PLAYWRIGHT_MODULE / CHROMIUM_PATH can select existing installations.
// CONTACT_SCREENSHOTS optionally names a directory outside the site tree.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = new URL('https://fixture.test/gbp-review-care/');
const files = new Set(['contact.html', 'style.css', 'site.js', 'voice-line.js', 'inter.woff2', 'favicon.svg']);
let browser;
before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });
});
after(() => browser?.close());

async function fixture(t, width) {
  const context = await browser.newContext({
    viewport: { width, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block',
  });
  const writes = [];
  const errors = [];
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    const file = url.pathname.slice(base.pathname.length);
    if (request.method() !== 'GET') {
      writes.push(request.method());
      return route.abort();
    }
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) || !files.has(file)) return route.abort();
    return route.fulfill({
      path: fileURLToPath(new URL(`../../${file}`, import.meta.url)),
      // Preview-only guard; the checked-in form action stays untouched.
      headers: { 'Content-Security-Policy': "form-action 'none'; connect-src 'none'" },
    });
  });
  t.after(async () => {
    await context.close();
    assert.deepEqual(writes, [], 'no form transport');
    assert.deepEqual(errors, [], 'no page errors');
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  return page;
}

async function openContact(page, query = '') {
  const response = await page.goto(new URL(`contact.html${query}`, base).href);
  assert.equal(response.status(), 200);
  const plan = page.getByLabel('I’m interested in (optional)');
  await plan.waitFor({ state: 'visible' });
  return plan;
}

async function assertSelection(plan, index, value, label) {
  const state = await plan.evaluate(select => ({
    index: select.selectedIndex,
    label: select.selectedOptions[0]?.text ?? null,
    value: select.value,
    payload: new FormData(select.form).getAll('plan'),
  }));
  assert.deepEqual(state, { index, label, value, payload: [value] });
}

const chooser = [0, '', 'Choose a plan'];
const monthly = [1, 'monthly', 'Monthly'];
const question = [2, 'question', 'Just a question'];

for (const width of [390, 1200]) {
  test(`Contact plan links at ${width}px`, async t => {
    const page = await fixture(t, width);
    for (const [query, expected] of [
      ['', chooser],
      ['?plan=annual', chooser],
      ['?plan=monthly', monthly],
      ['?plan=unknown', chooser],
      ['?plan=question', chooser],
      ['?plan=monthly&plan=annual', chooser],
      ['?plan=annual&plan=monthly', chooser],
      ['?plan=monthly&plan=monthly', chooser],
    ]) {
      await t.test(query || 'no plan parameter', async () => {
        const plan = await openContact(page, query);
        await assertSelection(plan, ...expected);
        if (query === '?plan=annual' && process.env.CONTACT_SCREENSHOTS) {
          await mkdir(process.env.CONTACT_SCREENSHOTS, { recursive: true });
          await plan.evaluate(select => select.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await page.screenshot({
            path: join(process.env.CONTACT_SCREENSHOTS, `contact-old-annual-${width}.png`),
            animations: 'disabled',
          });
        }
      });
    }
    await t.test('Monthly and Just a question remain available by hand from an old link', async () => {
      const plan = await openContact(page, '?plan=annual');
      assert.deepEqual(await plan.locator('option').evaluateAll(options => options.map(option => [option.value, option.text])),
        [chooser, monthly, question].map(([, value, label]) => [value, label]));
      for (const selection of [monthly, question]) {
        await plan.press('ArrowDown');
        await assertSelection(plan, ...selection);
      }
    });
  });
}

for (const width of [320, 390, 1200]) {
  test(`Contact plan help is readable at ${width}px`, async t => {
    const page = await fixture(t, width);
    const plan = await openContact(page);
    const id = await plan.getAttribute('aria-describedby');
    const help = page.locator(`#${id}`);
    assert.equal(await help.count(), 1);
    await help.waitFor({ state: 'visible' });
    assert.equal((await help.textContent()).trim(), 'OneMode Review Care — monthly ($499/mo, OneMode Premium).');
    await page.evaluate(() => document.fonts.ready.then(() => {}));

    for (const spaced of [false, true]) {
      if (spaced) {
        await page.addStyleTag({ content: '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-block-end: 2em !important; }' });
      }
      const bounds = await help.evaluate(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const doc = document.documentElement;
        const field = element.parentElement.getBoundingClientRect();
        const copy = range.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          viewport: innerWidth, content: doc.clientWidth, overflow: doc.scrollWidth > doc.clientWidth,
          fits: copy.left >= Math.max(0, field.left) && copy.right <= Math.min(doc.clientWidth, field.right),
          spacing: ['lineHeight', 'marginBlockEnd', 'letterSpacing', 'wordSpacing'].map(key =>
            Math.round(100 * parseFloat(style[key]) / parseFloat(style.fontSize)) / 100),
        };
      });
      assert.equal(bounds.viewport, width);
      assert.ok(bounds.fits && !bounds.overflow, `helper fits at ${width}px (reader spacing: ${spaced})`);
      if (spaced) assert.deepEqual(bounds.spacing, [1.5, 2, 0.12, 0.16]);
      t.diagnostic(`viewport ${width} CSS px; content ${bounds.content} CSS px; reader spacing ${spaced}`);
    }
  });
}
