// With installed Playwright and Chromium: node --test .github/tests/draft-rating.browser.mjs
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = new URL('https://fixture.test/gbp-review-care/');
const files = new Set(['index.html', 'try.html', 'style.css', 'site.js', 'favicon.svg', 'inter.woff2']);
const screenshots = process.env.RATING_SCREENSHOTS;
const lowReply = 'Thank you for taking the time to tell us about your experience. We appreciate hearing from you.';
const highReply = 'Thank you for taking the time to share your experience with us. We appreciate hearing from you.';
let browser;
before(async () => {
  if (screenshots) await mkdir(screenshots, { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'] });
});
after(async () => browser?.close());

async function fixture(t, file, width, forcedColors) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, forcedColors,
    hasTouch: width === 390, reducedMotion: 'reduce', serviceWorkers: 'block' });
  const nonReads = [], errors = [];
  t.after(async () => {
    await context.close();
    assert.deepEqual(nonReads, [], 'draft interactions do not attempt a submission');
    assert.deepEqual(errors, [], 'no script exceptions');
  });
  await context.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    const asset = url.pathname.slice(base.pathname.length);
    if (request.method() !== 'GET') nonReads.push(request.method());
    return request.method() === 'GET' && url.origin === base.origin && url.pathname.startsWith(base.pathname) && files.has(asset)
      ? route.fulfill({ path: fileURLToPath(new URL(`../../${asset}`, import.meta.url)) }) : route.abort();
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base.origin });
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  page.on('pageerror', error => errors.push(error.message));
  // Use the first fictional sample (Dan, 2 stars) so it must change the rating.
  await page.addInitScript(() => { Math.random = () => 0; });
  assert.equal((await page.goto(new URL(`${file}#try`, base).href)).status(), 200);
  assert.deepEqual(await page.evaluate(() => [innerWidth, matchMedia('(forced-colors: active)').matches]), [width, forcedColors === 'active']);
  return page;
}

function luminance(color) {
  const [red, green, blue] = color.match(/[\d.]+/g).slice(0, 3).map(n => Number(n) / 255)
    .map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

async function assertRating(group, rating) {
  const label = `${rating} ${rating === 1 ? 'star' : 'stars'}`;
  const buttons = group.getByRole('button');
  assert.equal(await buttons.count(), 5);
  assert.equal(await group.getByRole('button', { pressed: true }).count(), 1);
  assert.equal(await group.getByRole('button', { name: label, exact: true, pressed: true }).count(), 1);
  assert.deepEqual(await buttons.allInnerTexts(), Array.from({ length: 5 }, (_, i) => i < rating ? '★' : '☆'),
    `${label} must be indicated by filled versus outline stars, not color alone`);
  const [card, colors] = await group.evaluate(el => [getComputedStyle(el.closest('.gen')).backgroundColor,
    [...el.querySelectorAll('button')].map(button => getComputedStyle(button).color)]);
  for (const color of colors) {
    const a = luminance(color), b = luminance(card);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    assert(ratio >= 3, `each star needs at least 3:1 contrast against the card (got ${ratio.toFixed(2)})`);
  }
}

for (const file of ['index.html', 'try.html']) {
  for (const [width, forcedColors] of [[390, 'none'], [390, 'active'], [1200, 'none'], [1200, 'active']]) {
    test(`${file} makes the chosen draft rating visible at ${width}px (${forcedColors})`, async t => {
      const page = await fixture(t, file, width, forcedColors);
      const group = page.getByRole('group', { name: 'Star rating' });
      const ratingButton = n => group.getByRole('button', { name: `${n} ${n === 1 ? 'star' : 'stars'}`, exact: true });
      const draft = () => page.locator('#g-out').innerText().then(s => s.replace(/^Draft response\s*/, ''));
      await page.getByRole('textbox', { name: 'Your business' }).focus();
      await page.keyboard.press('Tab');
      for (const n of [1, 2]) {
        assert.equal(await ratingButton(n).evaluate(el => el === document.activeElement), true);
        if (n === 1) await page.keyboard.press('Tab');
      }
      await page.keyboard.press('Enter');
      assert.equal(await draft(), lowReply);
      await assertRating(group, 2);
      if (screenshots) {
        // Leave focus on the next (unselected) star to show the two cues are separate.
        await page.keyboard.press('Tab');
        await group.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        await page.evaluate(() => document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
        await page.screenshot({ path: join(screenshots, `${file.replace('.html', '')}-${forcedColors}-${width}.png`), animations: 'disabled' });
        await page.keyboard.press('Shift+Tab');
      }
      for (const n of [3, 4, 5]) {
        await page.keyboard.press('Tab');
        assert.equal(await ratingButton(n).evaluate(el => el === document.activeElement), true);
      }
      await page.keyboard.press('Space');
      assert.equal(await draft(), highReply);
      await assertRating(group, 5);
      if (width === 390) {
        for (const n of [1, 2, 3, 4, 5]) {
          await group.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
          await ratingButton(n).tap();
          await assertRating(group, n);
        }
      }
      const sample = page.getByRole('button', { name: 'Load a sample' });
      const confirm = page.getByRole('dialog', { name: 'Replace your review details?' });
      await sample.click();
      assert(await confirm.isVisible());
      await confirm.getByRole('button', { name: 'Keep my details' }).click();
      assert.equal(await draft(), highReply);
      await assertRating(group, 5);
      await sample.click();
      await confirm.getByRole('button', { name: 'Replace with sample' }).click();
      await assertRating(group, 2);
      const sampleReply = `Hi Dan, ${lowReply[0].toLowerCase()}${lowReply.slice(1)}`;
      assert.equal(await draft(), sampleReply);
      const copy = page.getByRole('button', { name: 'Copy reply' });
      await copy.click();
      await page.getByRole('button', { name: 'Copied', exact: true }).waitFor();
      assert.equal(await page.evaluate(() => navigator.clipboard.readText()), sampleReply);
    });
  }
}
