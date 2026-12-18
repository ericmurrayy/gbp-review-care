// With installed Playwright and Chromium: node --test .github/tests/header-reader-spacing.browser.mjs
// PLAYWRIGHT_MODULE and CHROMIUM_PATH can select existing installations.
// HEADER_SCREENSHOTS optionally saves focused header views to an existing directory.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = 'https://fixture.test/gbp-review-care/';
const pages = ['index.html', 'pricing.html', 'product.html'];
const files = new Set([...pages, 'contact.html', 'thanks.html', 'style.css', 'site.js', 'inter.woff2', 'favicon.svg', 'voice-line.js']);
const destinations = ['product.html', 'try.html', 'index.html#industries', 'pricing.html', 'guides.html', 'contact.html'].map((href) => new URL(href, base).href);
const readerSpacing = '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}';
const summary = '.site-header .mnav summary';
let browser;

before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });
});
after(() => browser?.close());

async function fixture(t, width, { height = 844, hasTouch = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch, reducedMotion: 'reduce', serviceWorkers: 'block' });
  t.after(() => context.close());
  await context.route('**/*', (route) => {
    const request = route.request();
    const file = request.url().split('?')[0].slice(base.length);
    if (request.method() !== 'GET' || !request.url().startsWith(base) || !files.has(file)) return route.abort();
    return route.fulfill({ path: fileURLToPath(new URL(`../../${file}`, import.meta.url)) });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  return page;
}

async function openPage(page, path, spaced) {
  const css = page.waitForResponse((r) => r.url().split('?')[0] === `${base}style.css`);
  const script = page.waitForResponse((r) => r.url().split('?')[0] === `${base}site.js`);
  assert.ok((await page.goto(base + path)).ok());
  assert.ok((await css).ok() && (await script).ok(), 'loaded the fixture stylesheet and script');
  if (spaced) await page.addStyleTag({ content: readerSpacing });
  assert.ok(await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].some((font) => font.family === 'Inter' && font.status === 'loaded');
  }), 'loaded Inter');
}

async function tabTo(page, locator) {
  for (let i = 0; i < 16; i++) {
    await page.keyboard.press('Tab');
    if (await locator.evaluate((element) => document.activeElement === element)) return;
  }
  assert.fail(`native Tab did not reach ${locator}`);
}

async function checkContact(contact, width, spaced, focused) {
  const state = await contact.evaluate((link) => {
    const bounds = link.getBoundingClientRect();
    const style = getComputedStyle(link);
    const outset = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    const range = document.createRange();
    range.selectNodeContents(link);
    const text = [...range.getClientRects()].filter((rect) => rect.width && rect.height);
    const clip = { left: 0, top: 0, right: document.documentElement.clientWidth, bottom: document.documentElement.clientHeight };
    for (let parent = link.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      const rect = parent.getBoundingClientRect();
      const css = getComputedStyle(parent);
      if (css.overflowX !== 'visible') {
        clip.left = Math.max(clip.left, rect.left + parent.clientLeft);
        clip.right = Math.min(clip.right, rect.left + parent.clientLeft + parent.clientWidth);
      }
      if (css.overflowY !== 'visible') {
        clip.top = Math.max(clip.top, rect.top + parent.clientTop);
        clip.bottom = Math.min(clip.bottom, rect.top + parent.clientTop + parent.clientHeight);
      }
    }
    const inside = (r, pad = 0) => r.left - pad >= clip.left && r.right + pad <= clip.right
      && r.top - pad >= clip.top && r.bottom + pad <= clip.bottom;
    const p = document.querySelector('main p');
    const px = parseFloat(style.fontSize);
    return {
      viewport: innerWidth, content: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth, x: scrollX,
      textRight: Math.max(...text.map((r) => r.right)), outlineRight: bounds.right + outset,
      textFits: text.length > 0 && text.every((r) => inside(r)),
      focusFits: link === document.activeElement && link.matches(':focus-visible') && style.outlineStyle === 'solid' && outset > 0 && inside(bounds, outset),
      hit: link.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)),
      spacing: [parseFloat(style.lineHeight) / px, parseFloat(style.letterSpacing) / px, parseFloat(style.wordSpacing) / px,
        parseFloat(getComputedStyle(p).marginBottom) / parseFloat(getComputedStyle(p).fontSize)],
    };
  });
  assert.equal(state.viewport, width);
  if (spaced) state.spacing.forEach((actual, i) => assert.ok(Math.abs(actual - [1.5, 0.12, 0.16, 2][i]) < 0.001, `reader spacing ${i} was not applied: ${actual}`));
  assert.ok(state.textFits && state.hit && state.x === 0, `Contact label must be visible at initial x=0: ${JSON.stringify(state)}`);
  if (focused) assert.ok(state.focusFits, `native focus outline must fit: ${JSON.stringify(state)}`);
  return state;
}

async function keyboardContact(page, width, spaced, expectedCurrent) {
  const menu = page.locator(summary);
  const compact = await menu.isVisible();
  if (compact) {
    await tabTo(page, menu);
    await page.keyboard.press('Enter');
    assert.ok(await page.locator('.mnav').evaluate((element) => element.open));
  }
  const links = page.locator(compact ? '.mnav .panel a' : '.site-header .nav a');
  const contact = links.last();
  const resting = await checkContact(contact, width, spaced, false);
  assert.deepEqual(await links.evaluateAll((items) => items.map((a) => a.href)), destinations);
  assert.deepEqual(await links.evaluateAll((items) => items.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.href)),
    expectedCurrent ? [base + expectedCurrent] : []);
  await tabTo(page, contact);
  const focused = await checkContact(contact, width, spaced, true);
  return { compact, resting, focused };
}

for (const width of [760, 761, 832, 833, 1200]) {
  test(`Contact label and native focus fit at ${width} CSS px`, async (t) => {
    const page = await fixture(t, width);
    for (const path of pages) for (const spaced of [false, true]) {
      await openPage(page, path, spaced);
      const result = await keyboardContact(page, width, spaced, path === 'index.html' ? null : path);
      if (width !== 761) assert.equal(result.compact, width <= 832, 'only the appropriate navigation is available');
      assert.equal(result.focused.scroll, result.focused.content, 'no document overflow at this transition width');
      if (spaced) t.diagnostic(`${path}: viewport/content ${width}/${result.focused.content}, text/outline right ${result.focused.textRight}/${result.focused.outlineRight}`);
      if (width === 761 || width === 833 || width === 1200) {
        await Promise.all([page.waitForURL(base + 'contact.html'), page.keyboard.press('Enter')]);
        assert.match(await page.title(), /Contact/);
      }
    }
  });
}

test('the desktop header can grow around the longest focused Contact label when sticky', async (t) => {
  const page = await fixture(t, 833, { height: 560 });
  await openPage(page, 'thanks.html', true);
  await keyboardContact(page, 833, true, null);
  const header = page.locator('.site-header');
  await header.evaluate((element) => window.scrollTo({ top: element.offsetTop + 10, behavior: 'instant' }));
  assert.equal((await header.boundingBox()).y, 0, 'header is stuck at the top of the viewport');
  await checkContact(page.locator('.nav a[href="contact.html"]'), 833, true, true);
});

test('a phone-width Contact link fits on keyboard focus and opens by touch', async (t) => {
  const page = await fixture(t, 390, { hasTouch: true });
  await openPage(page, 'pricing.html', true);
  const result = await keyboardContact(page, 390, true, 'pricing.html');
  assert.ok(result.compact);
  if (process.env.HEADER_SCREENSHOTS) {
    await page.screenshot({ path: join(process.env.HEADER_SCREENSHOTS, 'phone-contact-focus.png'), animations: 'disabled' });
  }
  const contact = page.locator('.mnav .panel a[href="contact.html"]');
  await Promise.all([page.waitForURL(base + 'contact.html'), contact.tap()]);
  assert.match(await page.title(), /Contact/);
});
