// With installed Playwright and Chromium: node --test .github/tests/home-pricing.browser.mjs
// PLAYWRIGHT_MODULE and CHROMIUM_PATH can select existing installations.
// HOME_PRICING_SCREENSHOT optionally saves the focused Home view at 390 CSS px.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = new URL('https://fixture.test/gbp-review-care/');
const files = new Set(['index.html', 'pricing.html', 'style.css', 'site.js', 'voice-line.js', 'inter.woff2', 'favicon.svg']);
const setupHref = 'https://murrayshq.com/onemode/start?plan=enterprise';

const styleResponse = (page) => page.waitForResponse((response) =>
  response.ok() && new URL(response.url()).pathname === `${base.pathname}style.css`);

for (const width of [390, 1200]) {
  test(`Home advertises the Review Care details opened by keyboard at ${width}px`, async (t) => {
    const browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
      args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
    });
    t.after(() => browser.close());
    const context = await browser.newContext({
      viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block',
    });
    const blocked = [];
    await context.route('**/*', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const file = url.pathname.slice(base.pathname.length) || 'index.html';
      if (request.method() === 'GET' && url.origin === base.origin && url.pathname.startsWith(base.pathname) && files.has(file)) {
        return route.fulfill({ path: fileURLToPath(new URL(`../../${file}`, import.meta.url)) });
      }
      if (request.method() !== 'GET' || request.isNavigationRequest()) blocked.push(`${request.method()} ${url.href}`);
      return route.abort();
    });
    const page = await context.newPage();
    const [home] = await Promise.all([page.goto(new URL('#pricing', base).href), styleResponse(page)]);
    assert.ok(home.ok());
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    const viewport = await page.evaluate(() => [innerWidth, document.documentElement.clientWidth]);
    assert.equal(viewport[0], width);

    const section = page.locator('#pricing');
    const card = section.locator('.price-card');
    assert.equal(await card.count(), 1);
    const intro = await section.locator('.section-head').innerText();
    const link = card.locator('a[href="pricing.html"]');
    const label = (await link.innerText()).trim();
    const focused = () => link.evaluate((node) => document.activeElement === node && node.matches(':focus-visible'));
    for (let step = 0; step < 100 && !(await focused()); step++) await page.keyboard.press('Tab');
    assert.ok(await focused(), 'native Tab reaches the Home pricing CTA with keyboard focus');

    if (width === 390 && process.env.HOME_PRICING_SCREENSHOT) {
      await section.locator('.section-head').evaluate((node) => {
        const headerBottom = document.querySelector('.site-header').getBoundingClientRect().bottom;
        window.scrollBy({ top: node.getBoundingClientRect().top - headerBottom - 16, behavior: 'instant' });
      });
      await page.screenshot({ path: process.env.HOME_PRICING_SCREENSHOT, animations: 'disabled' });
    }

    const pricingUrl = new URL('pricing.html', base).href;
    await Promise.all([page.waitForURL(pricingUrl), styleResponse(page), page.keyboard.press('Enter')]);
    const destination = page.locator('main .price-card');
    assert.equal(await destination.count(), 1);
    const plan = (await destination.locator('h3').innerText()).trim();
    assert.equal(plan, 'OneMode Premium');
    const setup = destination.locator('a[href*="/onemode/start"]');
    assert.equal(await setup.count(), 1);
    assert.equal(await setup.getAttribute('href'), setupHref);
    assert.deepEqual(blocked, [], 'no external navigation or non-GET request was attempted');
    t.diagnostic(`${viewport[0]}px viewport, ${viewport[1]}px document: “${label}” → ${plan}; setup href unchanged`);

    assert.doesNotMatch(`${intro}\n${label}`, /\btwo billing options\b|\bannual prepay\b|\bcompare billing options\b/i,
      'Home must not advertise the retired billing choice when Pricing shows one card');
    assert.equal(label, 'See Review Care plan details');
  });
}
