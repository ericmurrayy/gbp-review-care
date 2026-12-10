import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Usage: node check-sample.mjs CHROME CHECKOUT OUTPUT_DIR
const [chrome, checkout, output] = process.argv.slice(2);
assert(chrome && checkout && output);
const types = { 'index.html':'text/html', 'try.html':'text/html', 'site.js':'text/javascript', 'style.css':'text/css', 'inter.woff2':'font/woff2', 'favicon.svg':'image/svg+xml', 'voice-line.js':'text/javascript' };
const files = new Map(await Promise.all(Object.entries(types).map(async ([name,type]) => [name,[type,await readFile(join(checkout,name))]])));
const server = createServer((req,res) => {
  const file = files.get(req.url.split('?')[0].split('/').at(-1));
  if (!file || req.method !== 'GET') return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': file[0], 'Content-Security-Policy': "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'none'; form-action 'none'" }).end(file[1]);
});
const profile = await mkdtemp(join(tmpdir(), 'gbp-sample-'));
server.listen(0, '127.0.0.1');
await once(server,'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const child = spawn(chrome,['--headless=new','--no-sandbox','--no-first-run','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',`--user-data-dir=${profile}`,'--remote-debugging-pipe','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
const end = once(child,'exit');
let buffer = '', seq = 0;
const pending = new Map(), errors = [], loads = new Map();
child.stdio[4].setEncoding('utf8').on('data', chunk => {
  buffer += chunk;
  for (let i; (i = buffer.indexOf('\0')) !== -1;) {
    const msg = JSON.parse(buffer.slice(0,i)); buffer = buffer.slice(i+1);
    pending.get(msg.id)?.(msg);
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.text);
    if (msg.method === 'Page.loadEventFired') loads.get(msg.sessionId)?.();
  }
});
function send(method,params = {},sessionId) {
  return new Promise((resolve,reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); },5000);
    pending.set(id,({error,result}) => {
      pending.delete(id); clearTimeout(timer);
      if (error) reject(new Error(error.message)); else resolve(result);
    });
    child.stdio[3].write(`${JSON.stringify({id,method,params,sessionId})}\0`);
  });
}
try {
  for (const route of ['try','index']) for (const width of [390,1280]) {
    const {targetId} = await send('Target.createTarget',{url:'about:blank'});
    const {sessionId} = await send('Target.attachToTarget',{targetId,flatten:true});
    const rpc = (m,p) => send(m,p,sessionId);
    const run = async expression => {
      const r = await rpc('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      assert(!r.exceptionDetails,r.exceptionDetails?.text); return r.result.value;
    };
    const press = async (key,windowsVirtualKeyCode) => {
      for (const type of ['keyDown','keyUp']) await rpc('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode});
    };
    await rpc('Page.enable'); await rpc('Runtime.enable'); await rpc('Network.enable');
    await rpc('Network.setBlockedURLs',{urls:['https://*','ws://*','wss://*']});
    await rpc('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await rpc('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390});
    let timer;
    const ready = new Promise((resolve,reject) => { timer = setTimeout(() => reject(new Error(`Page did not load: ${route}`)),5000); loads.set(sessionId,resolve); });
    await rpc('Page.navigate',{url:`${origin}/gbp-review-care/${route}.html`});
    await ready; clearTimeout(timer); loads.delete(sessionId);
    const measured = await run(`innerWidth`);
    assert.equal(measured,width);
    const read = () => run(`(() => {
      const $ = id => document.getElementById(id);
      return {name:$('g-name').value, review:$('g-text').value, stars:$('g-stars').querySelector('[aria-pressed=true]').ariaLabel, draft:$('g-out').textContent, biz:$('g-biz').value, tone:$('g-tone').querySelector('[aria-pressed=true]').dataset.t, dialog:$('g-sample-confirm').open};
    })()`);
    const click = id => run(`document.getElementById(${JSON.stringify(id)}).click()`);
    const sample = () => click('g-sample');
    const set = (id, value) => run(`(() => {
      const e = document.getElementById(${JSON.stringify(id)});
      e.value = ${JSON.stringify(value)};
      e.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    assert.equal((await read()).review,'');
    await set('g-biz','Example Plumbing');
    await run(`document.querySelector('#g-tone [data-t=pro]').click()`);
    // Repeat a draw that picks a non-first example, so the old picker fails deterministically.
    await run(`Math.random = () => 0.3`);
    await sample();
    let last = await read();
    assert(last.name === 'Maria' && last.review && !last.dialog, 'first activation still uses the random draw');
    const seen = new Set([last.name]);
    const unchanged = [];
    const checkExample = state => {
      assert.equal(state.dialog,false);
      assert.equal(state.biz,'Example Plumbing');
      assert.equal(state.tone,'pro');
      assert(state.draft.includes(`Hi ${state.name}, thank you for sharing your feedback.`));
      assert(state.draft.endsWith(' — Example Plumbing'));
    };
    const capture = async label => {
      if (width !== 390) return;
      await run(`new Promise(resolve => {
        document.getElementById('g-sample').scrollIntoView({block:'end',behavior:'instant'});
        window.scrollBy({top:100,behavior:'instant'});
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      })`);
      const {data} = await rpc('Page.captureScreenshot',{format:'png'});
      await writeFile(join(output,`sample-${route}-${width}-${label}.png`),Buffer.from(data,'base64'));
    };
    checkExample(last);
    await capture('first');
    for (let i=0;i<4;i++) {
      await sample();
      const next = await read();
      checkExample(next);
      const same = ['name','review','stars','draft'].filter(key => next[key] === last[key]);
      if (same.length) unchanged.push(`activation ${i+2}: ${same.join(', ')}`);
      seen.add(next.name);
      last = next;
      if (i === 0) await capture('next');
    }
    // Independent negative control: user-authored data is not silently overwritten.
    await set('g-text','Fictional note: the technician arrived early.');
    const edited = await read();
    await sample();
    assert.deepEqual(await read(),{...edited,dialog:true});
    await click('g-sample-keep');
    assert.deepEqual(await read(),edited);
    await sample();
    assert.deepEqual(await read(),{...edited,dialog:true});
    await press('Escape',27);
    assert.deepEqual(await read(),edited);
    await sample();
    assert.deepEqual(await read(),{...edited,dialog:true});
    await click('g-sample-replace');
    const replaced = await read();
    checkExample(replaced);
    assert.notEqual(replaced.review,edited.review);
    assert.equal(await run(`document.activeElement.id`),'g-sample');
    await sample();
    const afterReplace = await read();
    checkExample(afterReplace);
    assert.notEqual(afterReplace.review,edited.review);
    if (replaced.name === last.name) unchanged.push('explicit replacement repeated the last loaded example');
    if (afterReplace.name === replaced.name) unchanged.push('same example after replacement');
    assert.deepEqual(errors,[]);
    const controls = 'random first load, business and tone, Keep, Escape, and explicit Replace preserved';
    if (unchanged.length || seen.size !== 4) {
      console.error(`${route} ${width}px: FAIL — ${unchanged.join('; ')}; saw ${[...seen].join(', ')}; ${controls}`);
      process.exitCode=1;
    } else {
      assert.deepEqual([...seen].sort(),['Chris','Dan','Maria','Priya']);
      console.log(`${route} ${width}px: PASS — visited ${[...seen].join(', ')} with no consecutive repeats; ${controls}`);
    }
    await send('Target.closeTarget',{targetId});
  }
} finally {
  child.kill(); await end; server.close(); await rm(profile,{recursive:true,force:true});
}
