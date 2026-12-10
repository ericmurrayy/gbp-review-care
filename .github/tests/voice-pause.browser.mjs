// With installed Playwright and Chromium: node --test .github/tests/voice-pause.browser.mjs
// PLAYWRIGHT_MODULE / CHROMIUM_PATH select existing installations; VOICE_SCREENSHOTS saves views.
import assert from 'node:assert/strict';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = new URL('https://fixture.test/gbp-review-care/');
const pages = ['index.html', 'contact.html', 'try.html'];
const files = new Set([...pages, 'style.css', 'site.js', 'voice-line.js', 'inter.woff2', 'favicon.svg']);
const site = new URL('../../', import.meta.url);
const inviteText = /quick question first|ask our ai assistant|talk to our ai assistant/i;
const isProvider = (url) => url.hostname === 'elevenlabs.io' || url.hostname.endsWith('.elevenlabs.io') ||
  (url.hostname === 'unpkg.com' && url.pathname.includes('convai-widget-embed'));

let browser;
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'] });
});
after(async () => { await browser?.close(); });

async function capture(page, name) {
  if (!process.env.VOICE_SCREENSHOTS) return;
  await mkdir(process.env.VOICE_SCREENSHOTS, { recursive: true });
  await page.screenshot({ path: join(process.env.VOICE_SCREENSHOTS, `${name}.png`), animations: 'disabled' });
}

async function fixture({ mode = 'normal', width = 390 } = {}, exercise) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, reducedMotion: 'reduce',
    javaScriptEnabled: mode !== 'no-js', serviceWorkers: 'block' });
  const attemptedProvider = [];
  const nonGets = [];
  try {
    await context.route('**/*', (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (isProvider(url)) attemptedProvider.push(req.url());
      if (req.method() !== 'GET') {
        nonGets.push(req.method());
        return route.abort();
      }
      if (!url.href.startsWith(root.href)) return route.abort();
      const file = url.pathname.slice(root.pathname.length) || 'index.html';
      if (!files.has(file)) return route.abort();
      if (file === 'voice-line.js' && mode === '503') return route.fulfill({ status: 503, body: '' });
      return route.fulfill({ path: fileURLToPath(new URL(file, site)) });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    const voiceStatus = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('response', (res) => {
      if (new URL(res.url()).pathname === root.pathname + 'voice-line.js') voiceStatus.push(res.status());
    });
    const cdp = await context.newCDPSession(page);
    const open = async (file) => {
      assert.equal((await page.goto(new URL(file === 'index.html' ? '' : file, root).href)).status(), 200);
      await page.evaluate(() => document.fonts.ready.then(() => {}));
      assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight]), [width, 844]);
    };
    await exercise({ page, cdp, open, voiceStatus, attemptedProvider, errors });
    assert.deepEqual(nonGets, [], 'no form submission or other non-GET request attempted');
    // Missing-resource messages are expected from blocked external assets and from the injected 503.
    assert.deepEqual(errors.filter((error) => !/^Failed to load resource:/.test(error)), []);
  } finally {
    await context.close();
  }
}

test('no GBP page ships an eager third-party voice embed', async () => {
  const htmlFiles = (await readdir(site)).filter((file) => file.endsWith('.html'));
  const offenders = [];
  for (const file of htmlFiles) {
    const html = await readFile(new URL(file, site), 'utf8');
    if (/<elevenlabs-convai\b|<script\b[^>]*\bsrc\s*=\s*['"][^'"]*(?:convai-widget-embed|elevenlabs\.io)/i.test(html)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

for (const [width, scope, modes] of [[390, pages, ['normal', '503', 'no-js']], [1200, [pages[0]], ['normal']]]) {
  for (const file of scope) {
    for (const mode of modes) {
      test(`${file} keeps voice unavailable at ${width}px (${mode})`, async (t) => {
        await fixture({ mode, width }, async ({ page, cdp, open, voiceStatus, attemptedProvider }) => {
          await open(file);
          assert.deepEqual(voiceStatus, mode === 'no-js' ? [] : [mode === '503' ? 503 : 200]);
          const inquiry = file === 'contact.html' ? page.locator('form#intake') : page.locator('main a[href="contact.html"]').first();
          assert.ok(await inquiry.isVisible(), 'the ordinary Contact path stays visible');
          const { nodes } = await cdp.send('Accessibility.getFullAXTree');
          const accessibleInvite = nodes.some((node) => !node.ignored && inviteText.test(node.name?.value ?? ''));
          const visibleInvite = await page.locator('.vl-hint').isVisible();
          const widgetCount = await page.locator('elevenlabs-convai').count();
          t.diagnostic(JSON.stringify({ voiceStatus, providerAttempts: attemptedProvider.length, widgetCount, visibleInvite, accessibleInvite }));
          await capture(page, `${file.slice(0, -5)}-${mode}-${width}`);
          assert.deepEqual({ providerAttempts: attemptedProvider.length, widgetCount, visibleInvite, accessibleInvite },
            { providerAttempts: 0, widgetCount: 0, visibleInvite: false, accessibleInvite: false });
        });
      });
    }
  }
}

test('Home still opens the Contact inquiry and the local reply draft preview', async () => {
  await fixture({}, async ({ page, open }) => {
    await open('index.html');
    await page.locator('.hero a[href="contact.html"]').click();
    await page.waitForURL(new URL('contact.html', root).href);
    await page.getByRole('link', { name: 'Go to the form', exact: true }).click();
    await page.waitForURL(new URL('contact.html#inquiry-form', root).href);
    const phone = page.locator('#intake [name="phone"]');
    const consent = page.locator('#intake [name="callback_consent"]');
    assert.ok(await page.locator('#intake').isVisible());
    assert.equal(await phone.getAttribute('required'), null);
    await consent.check();
    assert.equal(await phone.evaluate((field) => field.required), true);
    await consent.uncheck();
    assert.equal(await phone.evaluate((field) => field.required), false);
    await capture(page, 'contact-inquiry-390');
    await page.goBack();
    await page.goBack();
    await page.locator('.hero a[href="#try"]').click();
    await page.waitForURL(new URL('#try', root).href);
    assert.equal(await page.locator('#try:target').count(), 1);
    const draft = page.locator('#g-out');
    assert.ok(await draft.isVisible());
    const before = await draft.innerText();
    await page.getByRole('button', { name: 'Load a sample' }).click();
    const after = await draft.innerText();
    assert.ok(after.trim() && after !== before, 'the built-in sample generates a different local reply');
    await draft.scrollIntoViewIfNeeded();
    await capture(page, 'home-draft-sample-390');
  });
});
