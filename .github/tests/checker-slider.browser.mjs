// Run offline with node --test. PLAYWRIGHT_MODULE and CHROMIUM_PATH can select local installs.
// Set SLIDER_SCREENSHOTS to retain the endpoint, midpoint and keyboard-focus views.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = new URL('https://fixture.test/gbp-review-care/');
const assets = new Set(['index.html', 'review-checker.html', 'site.js', 'voice-line.js', 'style.css', 'inter.woff2', 'favicon.svg']);
const views = process.env.SLIDER_SCREENSHOTS;
const cases = [
  ['normal', 'none', 'light'],
  ['forced-light', 'active', 'light'],
  ['forced-dark', 'active', 'dark'],
];
let browser;
before(async () => {
  if (views) await mkdir(views, { recursive: true });
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'],
  });
});
after(() => browser?.close());

const luminance = rgb => rgb.map(n => n / 255)
  .map(n => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4)
  .reduce((sum, n, i) => sum + n * [.2126, .7152, .0722][i], 0);
const contrast = (a, b) => {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
};
const maxContrast = (samples, reference) => Math.max(...samples.map(p => contrast(p, reference)));

async function paint(page, slider, tag, atEnd) {
  await slider.evaluate(async e => {
    e.scrollIntoView({ block: 'center', behavior: 'instant' });
    // Let the Home header and sticky CTA settle before reading screen coordinates.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const box = await slider.boundingBox();
  const png = await page.screenshot({ path: views ? join(views, `${tag}.png`) : undefined, animations: 'disabled' });
  return page.evaluate(async ({ data, box, atEnd }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
    const c = canvas.getContext('2d');
    c.drawImage(image, 0, 0);
    const pixel = (x, y) => Array.from(c.getImageData(Math.floor(x), Math.floor(y), 1, 1).data).slice(0, 3);
    const y = box.y + box.height / 2;
    const x = f => box.x + box.width * f;
    const column = (x, positions) => positions.map(d => pixel(x, y + d));
    // Sample away from the thumb to measure both halves of the rail.
    const left = column(x(.25), [-3, -2, -1, 0, 1, 2, 3]);
    const right = column(x(.75), [-3, -2, -1, 0, 1, 2, 3]);
    const outline = column(x(.25), [-11, -10, -9, -8]);
    // Only the thumb projects this far above the rail when unfocused.
    const thumbBand = center => [-11, -10, -9].flatMap(d =>
      Array.from({ length: 21 }, (_, i) => pixel(center - 10 + i, y + d)));
    const thumb = thumbBand(atEnd ? box.x + box.width - 13 : x(.5));
    const away = thumbBand(atEnd ? x(.5) : box.x + box.width - 13);
    return { left, right, thumb, away, outline, gap: pixel(x(.25), y - 6), adjacent: pixel(x(.25), y + 12) };
  }, { data: png.toString('base64'), box, atEnd });
}

for (const route of ['index.html', 'review-checker.html']) {
  for (const width of [390, 1200]) {
    for (const [palette, forcedColors, colorScheme] of cases) {
      const tag = `${route}-${width}-${palette}`;
      test(`${tag}: the native age slider shows its track and position`, async t => {
        const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1,
          hasTouch: width === 390, forcedColors, colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block' });
        t.after(() => ctx.close());
        const writes = [], errors = [];
        await ctx.route('**/*', r => {
          const req = r.request();
          if (req.method() !== 'GET') { writes.push(req.method()); return r.abort(); }
          const url = new URL(req.url());
          const file = url.href.startsWith(root.href) ? url.pathname.slice(root.pathname.length) : '';
          return assets.has(file) ? r.fulfill({ path: fileURLToPath(new URL(`../../${file}`, import.meta.url)) }) : r.abort();
        });
        const page = await ctx.newPage();
        page.on('pageerror', e => errors.push(e.message));
        assert.equal((await page.goto(new URL(route, root).href)).status(), 200);
        await page.evaluate(async () => { await document.fonts.ready; });
        assert.equal(await page.evaluate(() => innerWidth), width);
        const slider = page.getByRole('slider', { name: 'Days your oldest unanswered review has waited' });
        assert.equal(await slider.getAttribute('type'), 'range');
        assert.equal(await slider.getAttribute('aria-valuetext'), '14 days');
        assert.equal(await page.locator('#r-score').innerText(), '24/100');
        assert.deepEqual(await slider.evaluate(e => ({
          active: matchMedia('(forced-colors: active)').matches,
          dark: matchMedia('(prefers-color-scheme: dark)').matches,
          adjust: getComputedStyle(e).forcedColorAdjust,
        })), { active: forcedColors === 'active', dark: colorScheme === 'dark', adjust: 'auto' });

        await page.locator('#k-replied').focus();
        await page.keyboard.press('Tab');
        assert(await slider.evaluate(e => e === document.activeElement && e.matches(':focus-visible')));
        await page.keyboard.press('End');
        assert.equal(await slider.inputValue(), '90');
        assert.equal(await slider.getAttribute('aria-valuetext'), '90 days or more');
        assert.equal(await page.locator('#o-days').innerText(), '90 days or more');
        assert.equal(await page.locator('#r-score').innerText(), '18/100');
        await slider.blur();
        const end = await paint(page, slider, `${tag}-end`, true);

        const box = await slider.boundingBox();
        const target = { position: { x: Math.round(box.width / 2), y: Math.floor(box.height / 2) } };
        if (width === 390) await slider.tap(target); else await slider.click(target);
        const picked = Number(await slider.inputValue());
        assert(picked >= 44 && picked <= 46, `midpoint set ${picked}`);
        assert.equal(await slider.getAttribute('aria-valuetext'), `${picked} days`);
        assert.equal(await page.locator('#o-days').innerText(), `${picked} days`);
        assert.equal(await page.locator('#r-score').innerText(), '18/100');
        await slider.blur();
        const mid = await paint(page, slider, `${tag}-mid`, false);

        const track = [end.left, end.right, mid.left, mid.right].map((pixels, i) =>
          maxContrast(pixels, i < 2 ? end.adjacent : mid.adjacent));
        const failures = [];
        const check = (ok, message) => { if (!ok) failures.push(message); };
        const targetTrack = forcedColors === 'active' ? track : track.slice(0, 3);
        check(targetTrack.every(ratio => ratio >= 3), `track against card: ${track.map(ratio => ratio.toFixed(2)).join(', ')}`);
        for (const [name, samples] of [['end', end], ['midpoint', mid]]) {
          check(maxContrast(samples.thumb, samples.adjacent) >= 3, `${name} thumb must be visible at the actual position`);
          check(maxContrast(samples.away, samples.adjacent) < 1.2, `${name} must not paint a thumb at the other position`);
        }
        if (forcedColors === 'active') {
          check((luminance(mid.adjacent) < .2) === (colorScheme === 'dark'), 'expected forced palette was not painted');
          // Establish keyboard modality again after the preceding pointer input.
          await page.locator('#k-replied').focus();
          await page.keyboard.press('Tab');
          assert(await slider.evaluate(e => e === document.activeElement && e.matches(':focus-visible')));
          const focus = await paint(page, slider, `${tag}-mid-focused`, false);
          const focusContrast = focus.outline.map((p, i) => Math.min(contrast(p, mid.outline[i]), contrast(p, focus.gap)));
          check(maxContrast(mid.outline, mid.gap) < 1.2 && maxContrast([focus.gap], mid.gap) < 1.2 &&
            Math.max(...focusContrast) >= 3, `keyboard focus must paint separately from the track: ${Math.max(...focusContrast).toFixed(2)}`);
        } else {
          check(contrast(mid.left[3], mid.right[3]) >= 3, 'normal mode keeps the filled and unfilled portions');
        }
        assert.deepEqual(errors, []);
        assert.deepEqual(writes, []);
        assert.deepEqual(failures, [], 'the painted slider must identify the rail, thumb and keyboard focus');
      });
    }
  }
}
