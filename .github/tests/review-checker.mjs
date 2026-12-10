// Run with Node 22+ inside a loopback-only network namespace:
// unshare -Urn sh -c 'ip link set lo up && exec node "$@"' sh \
//   .github/tests/review-checker.mjs /path/to/chrome [/optional/screenshot-directory] [--cached-html]
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';

const args = process.argv.slice(2);
const cachedHtml = args.includes('--cached-html');
const [chrome, screenshots] = args.filter(arg => arg !== '--cached-html');
assert(chrome, 'Pass the installed Chrome executable');
const root = new URL('../../', import.meta.url);
// Use the actual deployed pre-change HTML; only the script and other assets come from the working tree.
const previousHtml = '026a45399406903620773229508d9ac22c13f08c';
const files = new Map(await Promise.all(Object.entries({
  'index.html': 'text/html; charset=utf-8', 'review-checker.html': 'text/html; charset=utf-8',
  'site.js': 'text/javascript', 'style.css': 'text/css', 'inter.woff2': 'font/woff2',
  'favicon.svg': 'image/svg+xml',
}).map(async ([name, mime]) => {
  const contents = cachedHtml && name.endsWith('.html')
    ? execFileSync('git', ['show', `${previousHtml}:${name}`], {cwd:root})
    : await readFile(new URL(name, root));
  return [`/${name}`, [mime, contents]];
})));
const served = [];
const server = createServer((req, res) => {
  const path = req.url.split('?')[0];
  const asset = files.get(path);
  if (req.method !== 'GET' || !asset) return res.writeHead(405).end();
  served.push(path);
  res.writeHead(200, { 'Content-Type': asset[0], 'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'" });
  res.end(asset[1]);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const profile = await mkdtemp(join(tmpdir(), 'gbp-review-checker-'));
const browser = spawn(chrome, ['--headless=new', '--no-sandbox', '--no-first-run',
  '--disable-background-networking', '--disable-component-update', '--disable-sync',
  `--user-data-dir=${profile}`, '--remote-debugging-pipe', 'about:blank'],
{ stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const exited = Promise.race([once(browser, 'exit'), once(browser, 'error')]);
let id = 0, buffer = '';
const pending = new Map(), errors = [], responses = [], requests = [];
browser.stdio[4].setEncoding('utf8').on('data', chunk => {
  buffer += chunk;
  for (let end; (end = buffer.indexOf('\0')) !== -1;) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
    if (message.method === 'Network.responseReceived') responses.push(message.params.response.url);
    if (message.method === 'Network.requestWillBeSent') requests.push(message.params.request.method);
    pending.get(message.id)?.(message);
  }
});
function cdp(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const seq = ++id;
    const timer = setTimeout(() => { pending.delete(seq); reject(new Error(`Timeout: ${method}`)); }, 5000);
    pending.set(seq, ({error, result}) => {
      clearTimeout(timer); pending.delete(seq);
      error ? reject(new Error(`${method}: ${error.message}`)) : resolve(result);
    });
    browser.stdio[3].write(`${JSON.stringify({id:seq, method, params, sessionId})}\0`);
  });
}

try {
  console.log((await cdp('Browser.getVersion')).product);
  const {targetId} = await cdp('Target.createTarget', {url:'about:blank'});
  const {sessionId} = await cdp('Target.attachToTarget', {targetId, flatten:true});
  const cmd = (method, params) => cdp(method, params, sessionId);
  for (const domain of ['Page', 'Runtime', 'Network']) await cmd(`${domain}.enable`);
  await cmd('Network.setBlockedURLs', {urls:['https://*', '*voice-line.js*']});
  const evaluate = async expression => {
    const {result, exceptionDetails} = await cmd('Runtime.evaluate', {expression, awaitPromise:true, returnByValue:true});
    assert(!exceptionDetails, JSON.stringify(exceptionDetails));
    return result.value;
  };
  const key = async (key, windowsVirtualKeyCode) => {
    for (const type of ['keyDown','keyUp']) await cmd('Input.dispatchKeyEvent', {type,key,code:key,windowsVirtualKeyCode});
  };
  const edit = async (id, value) => {
    const selector = `document.getElementById(${JSON.stringify(id)})`;
    const before = await evaluate(`(() => { const el = ${selector}; el.focus(); if(el.type !== 'range') el.select(); return {type:el.type,value:el.value}; })()`);
    if (before.type === 'range') {
      const delta = Number(value) - Number(before.value);
      for (let i = 0; i < Math.abs(delta); i++) await (delta < 0 ? key('ArrowLeft',37) : key('ArrowRight',39));
    } else if (value) await cmd('Input.insertText', {text:value});
    else await key('Backspace',8);
    assert.equal(await evaluate(`${selector}.value`), value, `native edit ${id}`);
  };
  const read = () => evaluate(`(() => {
    const by = id => document.getElementById(id);
    const text = id => by(id).textContent.trim();
    return { total:by('k-total').value, replied:by('k-replied').value, score:text('r-score'),
      rate:text('r-rate'), grade:text('r-grade'), tips:text('r-tips'),
      replyError:by('k-replied').getAttribute('aria-invalid'),
      replyDescription:document.getElementById(by('k-replied').getAttribute('aria-describedby'))?.textContent.trim() || '',
      meter:getComputedStyle(by('r-bar').parentElement).display !== 'none',
      hidden:['k-replied','k-days','k-neg'].map(id => by(id).closest('.range').hidden) };
  })()`);
  const frame = () => evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
  const layout = async width => {
    const view = await evaluate(`(() => {
      const panel = document.getElementById('check'), box = panel.getBoundingClientRect();
      const rects = [...panel.querySelectorAll('input, .tool-in, .tool-out, li')].filter(e=>e.offsetWidth).map(e=>e.getBoundingClientRect());
      const [form, results] = [...panel.children].map(e=>e.getBoundingClientRect());
      return { width:innerWidth, visible:box.left>=0 && box.right<=document.documentElement.clientWidth,
        sideBySide:results.left>=form.right-1 && Math.abs(results.top-form.top)<1,
        inside:rects.every(r=>r.left>=box.left && r.right<=box.right) };
    })()`);
    assert.deepEqual(view, {width, visible:true, sideBySide:width > 1000, inside:true});
  };
  const snap = async (page, label) => {
    if (!screenshots) return;
    await evaluate(`document.activeElement.blur(); window.scrollTo({top:0,behavior:'instant'}); true`);
    await frame();
    await evaluate("Promise.all(document.getElementById('r-bar').getAnimations().map(a => a.finished)).then(() => true)");
    const clip = await evaluate(`(() => {
      const r = document.getElementById('check').getBoundingClientRect();
      return {x:0,y:Math.floor(r.top+scrollY)-8,width:innerWidth,height:Math.ceil(r.height)+16,scale:1};
    })()`);
    const {data} = await cmd('Page.captureScreenshot', {format:'png',captureBeyondViewport:true,clip});
    await writeFile(join(screenshots, `${page}-${label}-320.png`), Buffer.from(data,'base64'));
  };
  const failures = [];
  for (const file of ['review-checker', 'index']) for (const width of [320, 1280]) {
    const subject = `${file} ${width}px${cachedHtml ? ' (cached HTML)' : ''}`;
    await cmd('Emulation.setDeviceMetricsOverride', {width,height:950,deviceScaleFactor:1,mobile:false});
    const responseStart = responses.length;
    const errorStart = errors.length;
    const url = `${origin}/${file}.html`;
    const { errorText } = await cmd('Page.navigate', {url});
    assert(!errorText, errorText);
    const isReady = () => evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`);
    for (let i = 0; i < 50 && !(await isReady()); i++) await pause(50);
    assert(await isReady(), `Document not ready: ${subject}`);
    await evaluate('document.fonts.ready.then(() => true)');
    const loaders = await evaluate(`Array.from(document.scripts, script => script.src)
      .filter(src => src.startsWith(${JSON.stringify(`${origin}/site.js?v=`)}))`);
    assert.equal(loaders.length, 1, 'document has one versioned shared script');
    assert(responses.slice(responseStart).includes(loaders[0]), 'real checker script loaded');
    assert.deepEqual(errors.slice(errorStart).map(error => error.exception?.description || error.text), [], `${subject}: checker initialization`);
    const countLabels = () => evaluate(`['total','replied','neg'].map(id => document.getElementById('o-' + id).textContent)`);
    const initial = await read();
    assert.deepEqual([initial.total,initial.replied,initial.rate,initial.score], ['40','12','30%','24/100']);
    if (cachedHtml) assert.deepEqual(await countLabels(), ['40','12','2']);
    const ageLabels = () => evaluate(`['o-days','k-days'].map((id, i) => {
      const el = document.getElementById(id);
      return i ? el.getAttribute('aria-valuetext') : el.textContent;
    })`);
    await evaluate(`document.getElementById('k-days').focus()`);
    await key('End',35);
    const finalAge = cachedHtml ? '90 days' : '90 days or more';
    assert.deepEqual(await ageLabels(), [finalAge,finalAge], `${subject}: final age stop`);
    const finalAgeScore = (await read()).score;
    await key('ArrowLeft',37);
    assert.deepEqual(await ageLabels(), ['89 days','89 days'], `${subject}: previous age stop`);
    assert.equal((await read()).score, finalAgeScore);
    await edit('k-days','14');
    // Observe HTML writes only while native edits render the correction state.
    await evaluate(`(() => {
      const list = document.getElementById('r-tips');
      const html = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
      list.correctionHtmlWrites = 0;
      Object.defineProperty(list, 'innerHTML', {
        configurable: true,
        get() { return html.get.call(this); },
        set(value) {
          if (document.getElementById('r-score').textContent === 'N/A') this.correctionHtmlWrites++;
          html.set.call(this, value);
        }
      });
    })()`);
    await edit('k-total', '9');
    const conflict = await read();
    const correctionList = await evaluate(`(() => {
      const list = document.getElementById('r-tips');
      const items = Array.from(list.children, item => [item.tagName, item.textContent, item.childElementCount]);
      const htmlWrites = list.correctionHtmlWrites;
      delete list.innerHTML;
      delete list.correctionHtmlWrites;
      return {items, htmlWrites, replyLabel: document.getElementById('k-replied').labels[0].textContent};
    })()`);
    if (cachedHtml) assert.deepEqual(await countLabels(), ['9','12','2']);
    await edit('k-total', '40');
    const restored = await read();
    console.log(`${subject}: total 9 → ${conflict.replied} replies, ${conflict.rate}, ${conflict.score}; total restored → ${restored.replied} replies, ${restored.rate}, ${restored.score}`);
    try {
      assert.deepEqual([conflict.replied,conflict.rate,conflict.score,conflict.grade,conflict.meter], ['12','N/A','N/A','N/A',false], 'impossible total must withhold score without rewriting replies');
      assert.match(conflict.replyDescription, /cannot exceed total/i);
      assert.equal(conflict.replyError, 'true');
      assert.match(conflict.tips, /correct/i);
      assert.deepEqual(correctionList.items, [
        ['LI', 'Correct the marked counts to see your score.', 0],
        ['LI', `${correctionList.replyLabel}: Reviews with a reply cannot exceed total reviews.`, 0],
      ], 'correction list shows the unchanged copy as plain text');
      assert.equal(correctionList.htmlWrites, 0, 'correction list must render without innerHTML writes');
      assert.deepEqual([restored.replied,restored.rate,restored.score,restored.replyError,restored.meter], ['12','30%','24/100',null,true]);
    } catch (error) { failures.push(`${subject}: ${error.message}`); continue; }
    await edit('k-total', '9');
    await layout(width);
    if (width === 320) await snap(file, cachedHtml ? 'cached-correction' : 'correction');
    await edit('k-replied', '5');
    const corrected = await read();
    assert.deepEqual([corrected.replied,corrected.rate,corrected.score,corrected.replyError], ['5','56%','39/100',null]);
    if (cachedHtml) assert.deepEqual(await countLabels(), ['9','5','2']);
    await layout(width);
    await edit('k-total', '0');
    const zero = await read();
    assert.deepEqual([zero.replied,zero.rate,zero.score,zero.meter,zero.hidden], ['5','N/A','N/A',false,[true,true,true]]);
    assert.match(zero.tips, /No reviews to score/);
    assert.equal(await evaluate("document.getElementById('checker-zero-checklist-link').getAttribute('href')"), 'guide-google-business-profile-checklist.html');
    await edit('k-total', '9');
    assert.deepEqual(await read(), corrected);
    // An old unanswered count must not block the result when every review has a reply.
    await edit('k-replied', '9');
    const allAnswered = await read();
    if (width === 320) await snap(file, cachedHtml ? 'cached-all-answered' : 'all-answered');
    assert.deepEqual([allAnswered.rate, allAnswered.score, allAnswered.hidden],
      ['100%', '100/100', [false, true, true]], `${subject}: all reviews answered`);
    await edit('k-replied', '5');
    assert.deepEqual(await read(), corrected, `${subject}: restore the previous unanswered inputs and result`);
    assert.equal(await evaluate("document.getElementById('k-neg').value"), '2');
    if (cachedHtml) {
      await edit('k-total', '50');
      await edit('k-replied', '45');
      assert.deepEqual(await countLabels(), ['50','45','2']);
      assert.deepEqual([(await read()).rate,(await read()).score], ['90%','60/100']);
      console.log(`${subject}: retained slider values, live labels, explicit correction, zero and recovery, layout PASS`);
      continue;
    }
    // Whole counts are exact, not silently coerced or limited by the old sliders.
    for (const [value, message] of [['', /Enter a count/], ['5.5', /whole number/], ['9007199254740992', /too large/]]) {
      await edit('k-replied', value);
      const malformed = await read();
      assert.deepEqual([malformed.score,malformed.replyError,malformed.meter], ['N/A','true',false]);
      assert.match(malformed.replyDescription, message);
    }
    await edit('k-total', '2500');
    await edit('k-replied', '1200');
    await edit('k-neg', '1000');
    const unformatted = await read();
    assert.notEqual(unformatted.score, 'N/A');
    await edit('k-total', '2,500');
    await edit('k-replied', '1,200');
    await edit('k-neg', '1,000');
    const formatted = await read();
    try {
      assert.deepEqual([formatted.rate,formatted.score,formatted.replyError,formatted.meter],
        [unformatted.rate,unformatted.score,null,true], 'pasted comma-grouped counts must score like plain digits');
    } catch (error) { failures.push(`${subject}: ${error.message}`); continue; }
    await layout(width);
    const counts = [
      {field: 'total', plain: '2500', grouped: '2,500'},
      {field: 'replied', plain: '1200', grouped: '1,200'},
      {field: 'neg', plain: '1000', grouped: '1,000'},
    ];
    const result = ({rate, score, grade, tips, meter, hidden}) => ({rate, score, grade, tips, meter, hidden});
    assert.deepEqual([formatted.rate, formatted.score], ['48%', '35/100']);
    const invalid = field => evaluate(`document.getElementById('k-${field}').getAttribute('aria-invalid')`);
    try {
      for (const format of ['plain', 'grouped']) {
        for (const count of counts) await edit(`k-${count.field}`, `  ${count[format]}\u00a0`);
        assert.deepEqual(result(await read()), result(formatted), `padded ${format} counts must score like unpadded counts`);
        for (const {field} of counts) assert.equal(await invalid(field), null, `valid padded ${field}`);
      }
    } catch (error) { failures.push(`${subject}: ${error.message}`); continue; }
    await layout(width);
    if (width === 320) await snap(file, 'padded-counts');
    for (const {field, grouped} of counts) {
      for (const [value, message] of [
        ['', 'Enter a count.'], ['  \u00a0', 'Enter a count.'],
        ...['1 200', '1\u00a0200', '1, 200', '12,00', '+1200', '1e3'].map(text => [`  ${text}\u00a0`, 'Use a whole number']),
        ['  9,007,199,254,740,992\u00a0', 'This count is too large.'],
      ]) {
        await edit(`k-${field}`, value);
        const correction = await read();
        assert.deepEqual([correction.rate, correction.score, correction.meter, await invalid(field)],
          ['N/A', 'N/A', false, 'true'], `${field} must reject ${JSON.stringify(value)}`);
        assert(correction.tips.includes(message), `${field}: expected ${message}`);
      }
      await edit(`k-${field}`, `  ${grouped}\u00a0`);
      assert.deepEqual(result(await read()), result(formatted), `correcting ${field} restores score`);
      assert.equal(await invalid(field), null);
    }
    await edit('k-total', '  9,007,199,254,740,991\u00a0');
    assert.equal(await invalid('total'), null, 'accept the maximum safe integer');
    assert.equal((await read()).rate, '<1%');
    await edit('k-total', '  2,500\u00a0');
    await edit('k-replied', '  2,501\u00a0');
    const replyConflict = await read();
    assert.deepEqual([replyConflict.score, replyConflict.replyError], ['N/A', 'true']);
    assert.match(replyConflict.replyDescription, /cannot exceed total/i);
    await edit('k-replied', '  1,200\u00a0');
    await edit('k-neg', '  1,301\u00a0');
    const negConflict = await read();
    assert.deepEqual([negConflict.score, await invalid('neg')], ['N/A', 'true']);
    assert.match(negConflict.tips, /only 1300 unanswered reviews/);
    await edit('k-neg', '  1,000\u00a0');
    assert.deepEqual(result(await read()), result(formatted), 'score returns after fixing padded count conflicts');
    for (const value of ['1,20', '12,00', '1,,200', '-1,200', '9,007,199,254,740,992']) {
      await edit('k-replied', value);
      const malformed = await read();
      assert.deepEqual([malformed.score,malformed.replyError,malformed.meter], ['N/A','true',false], `refuse ${value}`);
    }
    await edit('k-replied', '1,200');
    assert.equal((await read()).score, unformatted.score, 'score returns after correcting pasted count');
    await edit('k-neg', '2');
    await edit('k-total', '325');
    await edit('k-replied', '300');
    assert.deepEqual([(await read()).rate,(await read()).score], ['92%','61/100']);
    await edit('k-neg', '26');
    const lowRatedConflict = await read();
    assert.equal(lowRatedConflict.score, 'N/A');
    assert.match(lowRatedConflict.tips, /only 25 unanswered reviews/);
    // A recent unanswered review can round the raw score up to 100, but is not a perfect result.
    await edit('k-neg', '0');
    await edit('k-days', '0');
    await edit('k-total', '1,000');
    await edit('k-replied', '999');
    const almostPerfect = await read();
    if (width === 320) await snap(file, 'one-unanswered');
    await edit('k-replied', '1,000');
    const perfect = await read();
    try {
      assert.deepEqual([almostPerfect.rate, almostPerfect.score, almostPerfect.grade, almostPerfect.hidden],
        ['>99%', '99/100', 'A', [false, false, false]], 'one unanswered review must not show a perfect score');
      assert.deepEqual([perfect.rate, perfect.score, perfect.grade, perfect.hidden],
        ['100%', '100/100', 'A', [false, true, true]], 'replying to the last review earns the perfect score');
    } catch (error) { failures.push(`${subject}: ${error.message}`); continue; }
    assert.deepEqual(await evaluate('[localStorage.length,sessionStorage.length]'), [0,0]);
    console.log(`${subject}: 999/1,000 → ${almostPerfect.score}; 1,000/1,000 → ${perfect.score}; count validation, recovery and layout PASS`);
  }
  assert(responses.every(url => url.startsWith(`${origin}/`)), 'external browser response');
  assert(requests.every(method => method === 'GET'), 'non-GET browser request');
  assert(!served.some(path => path.includes('voice')), 'widget helper must not be served');
  assert.deepEqual(errors, [], 'uncaught browser error');
  assert.equal(failures.length, 0, failures.join('\n'));

} finally {
  browser.kill();
  await exited;
  await new Promise(resolve => server.close(resolve));
  await rm(profile, {recursive:true,force:true});
}
