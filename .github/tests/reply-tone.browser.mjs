// With installed Playwright and Chromium: node --test .github/tests/reply-tone.browser.mjs
// PLAYWRIGHT_MODULE / CHROMIUM_PATH select existing installations. TONE_SCREENSHOTS is optional.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = 'https://fixture.test/gbp-review-care/';
const files = new Set(['index.html', 'try.html', 'style.css', 'site.js', 'voice-line.js', 'inter.woff2', 'favicon.svg']);
const drafts = {
  Warm: 'Thank you for taking the time to share your experience with us. We appreciate hearing from you.',
  Professional: 'Thank you for sharing your feedback. We appreciate your taking the time to write.',
  Short: 'Thanks for taking the time to leave a review.',
};
const shots = process.env.TONE_SCREENSHOTS;
let browser;
before(async () => {
  if (shots) await mkdir(shots, { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'] });
});
after(async () => browser?.close());

async function open(t, route, width, palette, hasTouch, spaced) {
  const forced = palette !== 'normal';
  const context = await browser.newContext({
    viewport: { width, height: 844 }, hasTouch, reducedMotion: 'reduce', serviceWorkers: 'block',
    forcedColors: forced ? 'active' : 'none', colorScheme: palette === 'dark' ? 'dark' : 'light',
  });
  t.after(() => context.close());
  await context.route('**/*', requestRoute => {
    const request = requestRoute.request();
    const url = new URL(request.url());
    const file = url.pathname.split('/').at(-1);
    if (request.method() !== 'GET' || !url.href.startsWith(base) || !files.has(file)) return requestRoute.abort();
    return requestRoute.fulfill({ path: fileURLToPath(new URL(`../../${file}`, import.meta.url)) });
  });
  const page = await context.newPage();
  const statuses = new Map();
  page.on('response', response => statuses.set(new URL(response.url()).pathname.split('/').at(-1), response.status()));
  assert.equal((await page.goto(base + route)).status(), 200);
  assert.equal(statuses.get('style.css'), 200);
  assert.equal(statuses.get('site.js'), 200);
  if (spaced) await page.addStyleTag({ content: `
    main, main * { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important }
    main p { margin-block-end: 2em !important }
  ` });
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  const media = await page.evaluate(() => ({ width: innerWidth, content: document.documentElement.clientWidth,
    forced: matchMedia('(forced-colors: active)').matches, dark: matchMedia('(prefers-color-scheme: dark)').matches }));
  assert.equal(media.width, width);
  assert.equal(media.forced, forced);
  assert.equal(media.dark, palette === 'dark');
  t.diagnostic(`viewport ${media.width}px / content ${media.content}px`);
  return page;
}

async function chooseWithKeyboard(page, label) {
  await page.locator('#g-text').focus();
  for (const tone of Object.keys(drafts)) {
    await page.keyboard.press('Tab');
    const focused = page.locator('#g-tone button:focus-visible');
    assert.equal(await focused.textContent(), tone, 'native Tab follows the visible tone order');
    if (tone === label) {
      await page.keyboard.press('Enter');
      assert.equal(await focused.evaluate(button => getComputedStyle(button).outlineStyle), 'solid');
    }
  }
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('id'), 'g-sample');
}

async function checkWrap(group, width, spaced) {
  const layout = await group.evaluate(group => {
    const boundary = group.getBoundingClientRect();
    const panel = document.querySelector('#gen').getBoundingClientRect();
    const guide = getComputedStyle(document.querySelector('#g-text-guidance'));
    return { groupFits: boundary.left >= panel.left && boundary.right <= Math.min(panel.right, document.documentElement.clientWidth),
      paragraphGap: parseFloat(guide.marginBlockEnd) / parseFloat(guide.fontSize),
      labels: [...group.querySelectorAll('button')].map(button => {
        const box = button.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(button);
        const rects = [...range.getClientRects()];
        const s = getComputedStyle(button), em = parseFloat(s.fontSize);
        return { top: box.top, fits: box.left >= boundary.left && box.right <= boundary.right && rects.length === 1 && rects.every(r =>
          r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom),
          line: parseFloat(s.lineHeight) / em, letter: parseFloat(s.letterSpacing) / em, word: parseFloat(s.wordSpacing) / em };
      }) };
  });
  assert.ok(layout.groupFits, 'the wrapping control fits inside its card and viewport');
  assert.ok(layout.labels.every(label => label.fits), 'each complete label fits its button');
  const rows = new Set(layout.labels.map(label => label.top)).size;
  if (width === 320 && spaced) assert.ok(rows > 1, 'buttons wrap as whole labels under reader spacing');
  if (width === 1200) assert.equal(rows, 1, 'desktop keeps the tones on one row');
  if (spaced) {
    const near = (value, expected) => Math.abs(value - expected) < 0.01;
    assert.ok(near(layout.paragraphGap, 2));
    assert.ok(layout.labels.every(({ line, letter, word }) => near(line, 1.5) && near(letter, 0.12) && near(word, 0.16)));
  }
}

function paintDifferences(page, frames) {
  // Compare painted pixels rather than PNG bytes; ignore tiny rasterization differences.
  return page.evaluate(async encoded => {
    const images = await Promise.all(encoded.map(async png => {
      const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
      ctx.drawImage(image, 0, 0);
      const { data } = ctx.getImageData(0, 0, image.width, image.height);
      image.close();
      return data;
    }));
    const [reference, ...comparisons] = images;
    return comparisons.map(data => {
      if (reference.length !== data.length) throw new Error('Tone crop changed size');
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if ([0, 1, 2].some(c => Math.abs(reference[i + c] - data[i + c]) >= 32)) count++;
      }
      return count;
    });
  }, frames.map(frame => frame.toString('base64')));
}

const palettes = ['normal', 'light', 'dark'];
const cases = [
  [320, 'normal', false, true], [320, 'light', true, true], [320, 'dark', false, true],
  ...palettes.flatMap(palette => [[390, palette, false, false], [390, palette, true, true]]),
  ...[760, 761, 1000, 1001].map(width => [width, 'light', false, true]),
  ...palettes.map(palette => [1200, palette, false, false]),
];
for (const route of ['index.html', 'try.html']) for (const [width, palette, hasTouch, spaced] of cases) {
  const name = `${route}-${width}-${palette}-${hasTouch ? 'touch' : 'keyboard'}${spaced ? '-spacing' : ''}`;
  test(`the chosen tone stays visibly marked after focus leaves: ${name}`, async t => {
    const page = await open(t, route, width, palette, hasTouch, spaced);
    const group = page.getByRole('group', { name: 'Tone', exact: true });
    const buttons = group.getByRole('button');
    await checkWrap(group, width, spaced);
    for (const label of ['Short', 'Professional', 'Warm']) {
      if (hasTouch) {
        await group.getByRole('button', { name: label, exact: true }).tap();
        await page.locator('#g-text').tap();
      } else await chooseWithKeyboard(page, label);
      assert.equal(await group.locator(':focus').count(), 0, 'focus has left the entire Tone group');
      assert.deepEqual(await buttons.evaluateAll(es => es.map(e => [e.textContent, e.getAttribute('aria-pressed')])),
        Object.keys(drafts).map(tone => [tone, String(tone === label)]));
      assert.equal(await page.locator('#g-out').evaluate(output => output.lastChild.textContent), drafts[label]);
      // Native focus may start a smooth scroll. Fix the crop's position before comparing paint.
      await group.evaluate(el => {
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
        return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      const { x, y, width: w, height: h } = await group.boundingBox();
      const clip = { x: Math.floor(x), y: Math.floor(y), width: Math.ceil(x + w) - Math.floor(x), height: Math.ceil(y + h) - Math.floor(y) };
      const capture = async () => {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        return page.screenshot({ clip });
      };
      const rest = await capture();
      // Remove only decoration in this comparison; keep selection, colors, and geometry in place.
      const control = await page.addStyleTag({ content: '#g-tone button { text-decoration-line: none !important }' });
      const markerOff = await capture();
      await control.evaluate(style => style.remove());
      const restored = await capture();
      const [hiddenPixels, restoredPixels] = await paintDifferences(page, [rest, markerOff, restored]);
      assert.ok(hiddenPixels >= 24, `the resting ${label} underline must visibly paint`);
      assert.equal(restoredPixels, 0, `removing the control restores the resting ${label} paint`);
      const decoration = await buttons.evaluateAll(es => es.map(e => getComputedStyle(e).textDecorationLine));
      assert.deepEqual(decoration, Object.keys(drafts).map(tone => tone === label ? 'underline' : 'none'));
      if (shots && width === 390) {
        await writeFile(join(shots, `${name}-${label}.png`), rest);
        if (label === 'Short') await writeFile(join(shots, `${name}-marker-off.png`), markerOff);
        if (label === 'Professional') await page.screenshot({ path: join(shots, `${name}-phone.png`) });
      }
    }
  });
}
