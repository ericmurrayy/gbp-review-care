// With existing Playwright and Chromium: node --test .github/tests/home-checker.browser.mjs
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = new URL('https://fixture.test/gbp-review-care/');
const guide = 'guide-google-business-profile-checklist.html';
const files = new Set(['index.html', guide, 'style.css', 'site.js', 'inter.woff2', 'favicon.svg']);
const screenshots = process.env.CHECKER_SCREENSHOTS;
let browser;
before(async () => {
  if (screenshots) await mkdir(screenshots, { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'] });
});
after(async () => browser?.close());

async function fixture(t, mode, width = 390) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, javaScriptEnabled: mode !== 'no-js', reducedMotion: 'reduce', serviceWorkers: 'block' });
  t.after(() => context.close());
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    const file = url.pathname.slice(base.pathname.length);
    if (request.method() !== 'GET' || url.origin !== base.origin || !url.pathname.startsWith(base.pathname) || !files.has(file)) return route.abort();
    if (file === 'site.js' && mode === '503') return route.fulfill({ status: 503, body: 'Fixture: shared script unavailable' });
    return route.fulfill({ path: fileURLToPath(new URL(`../../${file}`, import.meta.url)) });
  });
  const page = await context.newPage();
  const statuses = new Map();
  const errors = [];
  page.on('response', response => statuses.set(new URL(response.url()).pathname.split('/').at(-1), response.status()));
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, [], 'no script exceptions'));
  const response = await page.goto(new URL('index.html#checker', base).href);
  assert.equal(response.status(), 200);
  assert.equal(statuses.get('style.css'), 200);
  if (mode !== 'no-js') assert.equal(statuses.get('site.js'), mode === '503' ? 503 : 200);
  assert.equal(await page.evaluate(() => innerWidth), width);
  return page;
}

async function capture(page, name, selector = '#checker .section-head') {
  if (!screenshots) return;
  await page.evaluate(async selector => {
    await document.fonts.ready;
    const target = document.querySelector(selector);
    const headerHeight = document.querySelector('.site-header').getBoundingClientRect().height;
    window.scrollBy({ top: target.getBoundingClientRect().top - headerHeight - 16, behavior: 'instant' });
  }, selector);
  await page.screenshot({ path: join(screenshots, `${name}.png`), animations: 'disabled' });
}

for (const [mode, width] of [['503', 390], ['no-js', 390], ['503', 1200]]) {
  test(`Home checker offers the manual guide with ${mode} at ${width}px`, async t => {
    const page = await fixture(t, mode, width);
    const checker = page.locator('#checker');
    const fallback = checker.getByRole('link', { name: 'Use the weekly checklist' });
    await capture(page, `${mode}-${width}`);
    assert.equal(await checker.locator('#r-score').isVisible(), false, 'no score is shown when the checker cannot run');
    assert.doesNotMatch(await checker.ariaSnapshot(), /0\/100|slider|textbox|Reply rate|Replace the example values/);
    assert.equal(await fallback.isVisible(), true);
    assert.equal(await fallback.getAttribute('href'), guide);
    assert.equal(await checker.getByRole('link', { name: 'Ask about review support' }).getAttribute('href'), 'contact.html');
    await fallback.focus();
    await Promise.all([page.waitForURL(new URL(guide, base).href), page.keyboard.press('Enter')]);
    assert.match(await page.locator('h1').innerText(), /checklist/i);
  });
}

test('Home checker keeps keyboard scoring, validation and the deliberate zero-reviews state', async t => {
  const page = await fixture(t, 'working');
  const checker = page.locator('#checker');
  const total = checker.getByRole('textbox', { name: 'Total Google reviews' });
  const score = checker.locator('#r-score');
  assert.equal(await score.innerText(), '24/100');
  assert.equal(await checker.locator('#r-rate').innerText(), '30%');
  assert.equal(await checker.getByRole('link', { name: 'Use the weekly checklist' }).count(), 0);
  assert.match(await checker.ariaSnapshot(), /Replace the example values/);
  await capture(page, 'working-390');
  await capture(page, 'working-result-390', '#checker .tool-out');
  await total.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('20');
  assert.equal(await score.innerText(), '42/100');
  assert.equal(await total.evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('x');
  assert.equal(await total.getAttribute('aria-invalid'), 'true');
  assert.equal(await score.innerText(), 'N/A');
  assert.match(await checker.ariaSnapshot(), /Correct the marked counts/);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('0');
  assert.equal(await total.getAttribute('aria-invalid'), null);
  assert.equal(await score.innerText(), 'N/A');
  assert.equal(await total.evaluate(el => el === document.activeElement), true);
  assert.match(await checker.ariaSnapshot(), /No reviews to score/);
  assert.equal(await checker.getByRole('link', { name: 'Use the weekly checklist' }).getAttribute('href'), guide);
});
