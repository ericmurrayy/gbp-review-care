// With installed Playwright and Chromium: node --test .github/tests/mobile-menu.browser.mjs
// PLAYWRIGHT_MODULE / CHROMIUM_PATH can select existing installations.
// MENU_SCREENSHOTS optionally saves the Pricing phone views.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = 'https://fixture.test/gbp-review-care/';
const prefix = new URL(base).pathname;
const files = new Set(['pricing.html', 'index.html', 'product.html', 'style.css', 'site.js', 'inter.woff2', 'favicon.svg']);
const menu = '.mnav';
const summary = `${menu} summary`;
const brand = '.site-header .brand';
const breadcrumb = '.crumbs a';
const destinations = ['product.html', 'try.html', 'index.html#industries', 'pricing.html', 'guides.html', 'contact.html'];

async function fixture(t, { width = 390, hasTouch = false } = {}) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width, height: 844 }, hasTouch, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const file = url.pathname.slice(prefix.length);
    if (request.method() !== 'GET' || !url.href.startsWith(base) || !files.has(file)) return route.abort();
    return route.fulfill({ path: fileURLToPath(new URL(`../../${file}`, import.meta.url)) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, [], 'no uncaught page errors'));
  const js = page.waitForResponse((response) => response.url().split('?')[0] === base + 'site.js');
  const css = page.waitForResponse((response) => response.url().split('?')[0] === base + 'style.css');
  await page.goto(base + 'pricing.html');
  assert.ok((await js).ok() && (await css).ok(), 'Pricing loaded the real shared script and stylesheet');
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  const viewport = await page.evaluate(() => [innerWidth, innerHeight, document.documentElement.clientWidth]);
  assert.deepEqual(viewport.slice(0, 2), [width, 844]);
  t.diagnostic(`Pricing ${width}×844 CSS px; document width ${viewport[2]} CSS px`);
  return page;
}

async function menuIsOpen(page) {
  return page.locator(menu).evaluate((element) => element.open);
}

async function focusState(page, selector) {
  return page.locator(selector).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    const style = getComputedStyle(element);
    return {
      focused: document.activeElement === element,
      hit: element.contains(hit),
      hitText: hit?.textContent.trim(),
      visibleFocus: element.matches(':focus-visible') && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0,
    };
  });
}

async function tabTo(page, selector, key = 'Tab') {
  await page.keyboard.press(key);
  assert.ok((await focusState(page, selector)).focused, `${key} focuses ${selector}`);
}

async function reachSummary(page) {
  for (const selector of ['.skip', '.om-band a:nth-of-type(1)', '.om-band a:nth-of-type(2)', brand, summary]) await tabTo(page, selector);
}

async function capture(page, name) {
  if (!process.env.MENU_SCREENSHOTS) return;
  await mkdir(process.env.MENU_SCREENSHOTS, { recursive: true });
  await page.screenshot({ path: join(process.env.MENU_SCREENSHOTS, `${name}.png`), animations: 'disabled' });
}

const panelLink = (href) => `${menu} .panel a[href="${href}"]`;

test('forward Tab out of the mobile menu uncovers the Home breadcrumb', async (t) => {
  const page = await fixture(t);
  await reachSummary(page);
  await tabTo(page, breadcrumb);
  const control = await focusState(page, breadcrumb);
  assert.ok(control.hit && control.visibleFocus, 'with the menu closed, Home is hit-testable with a focus outline');
  await capture(page, 'closed-control');
  await tabTo(page, summary, 'Shift+Tab');
  await page.keyboard.press('Enter');
  assert.ok(await menuIsOpen(page), 'native Enter opens the disclosure');
  assert.deepEqual(await page.locator(`${menu} .panel a`).evaluateAll((links) => links.map((link) => link.getAttribute('href'))), destinations);
  assert.equal(await page.locator(`${menu} [aria-current="page"]`).getAttribute('href'), 'pricing.html');
  for (const href of destinations) {
    await tabTo(page, panelLink(href));
    assert.ok(await menuIsOpen(page), 'the disclosure stays open while focus moves inside it');
  }
  await tabTo(page, breadcrumb);
  const exit = await focusState(page, breadcrumb);
  await capture(page, 'forward-exit');
  assert.deepEqual(exit, control, `Home should match the closed control; its center hits ${exit.hitText}`);
  assert.equal(await menuIsOpen(page), false);
});

test('reverse Tab out of the mobile menu leaves focus on the brand', async (t) => {
  const page = await fixture(t);
  await reachSummary(page);
  await tabTo(page, brand, 'Shift+Tab');
  const control = await focusState(page, brand);
  assert.ok(control.hit && control.visibleFocus, 'closed reverse traversal exposes the brand focus outline');
  await tabTo(page, summary);
  await page.keyboard.press('Enter');
  await tabTo(page, panelLink(destinations[0]));
  await tabTo(page, summary, 'Shift+Tab');
  assert.ok(await menuIsOpen(page), 'the summary is still inside the disclosure');
  await tabTo(page, brand, 'Shift+Tab');
  assert.deepEqual(await focusState(page, brand), control);
  assert.equal(await menuIsOpen(page), false, 'the disclosure closes as reverse Tab leaves');
});

test('Escape closes the mobile menu and returns visible focus to Menu', async (t) => {
  const page = await fixture(t);
  await reachSummary(page);
  const control = await focusState(page, summary);
  assert.ok(control.focused && control.hit && control.visibleFocus);
  await page.keyboard.press('Enter');
  await tabTo(page, panelLink(destinations[0]));
  await page.keyboard.press('Escape');
  await capture(page, 'escape-return');
  assert.equal(await menuIsOpen(page), false, 'Escape closes the open disclosure');
  assert.deepEqual(await focusState(page, summary), control, 'Menu regains its initial keyboard focus outline');
  await page.keyboard.press('Escape');
  assert.equal(await menuIsOpen(page), false, 'Escape never opens the closed disclosure');
  assert.deepEqual(await focusState(page, summary), control);
  await page.keyboard.press('Enter');
  assert.ok(await menuIsOpen(page), 'the summary still reopens the disclosure');
  await tabTo(page, panelLink(destinations[0]));
  await capture(page, 'reopened');
  await Promise.all([page.waitForURL(base + 'product.html'), page.keyboard.press('Enter')]);
  assert.match(await page.title(), /OneMode Review Care/);
  assert.equal(await menuIsOpen(page), false, 'the destination opens with its own disclosure closed');
});

test('touch keeps the native summary toggle and Industries fragment link', async (t) => {
  const page = await fixture(t, { hasTouch: true });
  await page.locator(summary).tap();
  assert.ok(await menuIsOpen(page));
  await page.locator(summary).tap();
  assert.equal(await menuIsOpen(page), false);

  const industriesURL = base + destinations[2];
  await page.locator(summary).tap();
  await Promise.all([page.waitForURL(industriesURL), page.locator(panelLink(destinations[2])).tap()]);
  assert.equal(await page.locator('#industries:target').count(), 1);

  await page.goto(base + 'index.html');
  await page.locator(summary).tap();
  await Promise.all([page.waitForURL(industriesURL), page.locator(panelLink(destinations[2])).tap()]);
  assert.equal(await page.locator('#industries:target').count(), 1);
  assert.equal(await menuIsOpen(page), false, 'fragment-only activation closes the same disclosure');
});

test('desktop keeps the primary navigation in the native tab order', async (t) => {
  const page = await fixture(t, { width: 1200 });
  assert.equal(await page.locator(summary).isVisible(), false);
  for (const selector of ['.skip', '.om-band a:nth-of-type(1)', '.om-band a:nth-of-type(2)', brand, ...destinations.map((href) => `.nav a[href="${href}"]`), breadcrumb]) {
    await tabTo(page, selector);
  }
  assert.ok((await focusState(page, breadcrumb)).hit);
});
