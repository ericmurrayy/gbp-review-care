// Run in a loopback-only network namespace (Node 22+ and installed Chromium).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

const [chrome, checkout, out] = process.argv.slice(2);
assert(chrome && checkout && out, 'Usage: node check-worksheet-navigation.mjs CHROMIUM CHECKOUT OUTPUT_DIR');
await mkdir(out, {recursive:true});
const routes = { 'guides.html':'text/html', 'review-reply-worksheet.html':'text/html', 'site.js':'application/javascript', 'voice-line.js':'application/javascript', 'style.css':'text/css', 'inter.woff2':'font/woff2', 'favicon.svg':'image/svg+xml' };
const files = new Map(await Promise.all(Object.entries(routes).map(async ([name,type])=>[name,[type,await readFile(join(checkout,name))]])));
const server = createServer((req,res)=>{
  const match = new URL(req.url,'http://127.0.0.1').pathname.match(/^\/gbp-review-care\/([\w.-]+)$/);
  const asset = match && files.get(match[1]);
  if (req.method !== 'GET' || !asset) return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':asset[0], 'Cache-Control':'no-store', 'Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'none'; form-action 'none'"}).end(asset[1]);
});
server.listen(0,'127.0.0.1'); await once(server,'listening');
const base = `http://127.0.0.1:${server.address().port}/gbp-review-care/`;
const profile = await mkdtemp(join(tmpdir(),'gbp-worksheet-navigation-'));
const child = spawn(chrome,['--headless=new','--no-sandbox','--no-first-run','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',`--user-data-dir=${profile}`,'--remote-debugging-pipe','about:blank'],{stdio:['ignore','ignore','ignore','pipe','pipe']});
const end = once(child,'exit');
let buffer = '', seq = 0;
const pending = new Map();
child.stdio[4].setEncoding('utf8').on('data', chunk=>{
  buffer += chunk;
  for (let i; (i=buffer.indexOf('\0'))!==-1;) {
    const msg=JSON.parse(buffer.slice(0,i)); buffer=buffer.slice(i+1);
    pending.get(msg.id)?.(msg);
  }
});
function send(method, params={}, sessionId) {
  return new Promise((resolve,reject)=>{
    const id=++seq;
    const timer=setTimeout(()=>{pending.delete(id);reject(new Error(`Timeout: ${method}`));},5000);
    pending.set(id,({error,result})=>{ clearTimeout(timer);pending.delete(id); if(error) reject(new Error(error.message));else resolve(result);});
    child.stdio[3].write(`${JSON.stringify({id,method,params,sessionId})}\0`);
  });
}
try {
  const {targetId}=await send('Target.createTarget',{url:'about:blank'});
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
  const rpc=(method,params)=>send(method,params,sessionId);
  const run=async expression=>{
    const r=await rpc('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    assert(!r.exceptionDetails,r.exceptionDetails?.text); return r.result.value;
  };
  const ready=async name=>{
    for(let i=0;i<100;i++) {
      try { if(await run(`location.href===${JSON.stringify(base+name)} && document.readyState==='complete'`)) return; } catch {}
      await pause(30);
    }
    assert.fail(`Page not ready: ${name}`);
  };
  const go=async name=>{await rpc('Page.navigate',{url:base+name});await ready(name);};
  const press=async (key,modifiers=0)=>{
    const [code,windowsVirtualKeyCode]={Tab:['Tab',9],Enter:['Enter',13],' ':['Space',32]}[key];
    for(const type of ['keyDown','keyUp']) await rpc('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode,modifiers});
  };
  const focused=selector=>run(`document.activeElement.matches(${JSON.stringify(selector)})`);
  const tabTo=async selector=>{
    for(let i=0;i<80;i++) {
      await press('Tab');
      if(await focused(selector)) return;
    }
    assert.fail(`Tab could not reach ${selector}`);
  };
  const snapshot=async name=>{
    const {data}=await rpc('Page.captureScreenshot',{format:'png'});
    await writeFile(join(out,name),Buffer.from(data,'base64'));
  };
  const viewport=width=>rpc('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width<=600});
  const skipLink='a[href="#main"]';
  const returnLink='a[href="guides.html"]';
  const printButton='header button';
  const visible=selector=>run(`[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e=>e.getClientRects().length).length`);
  const skipIsHit=()=>run(`(() => {
    const link=document.querySelector(${JSON.stringify(skipLink)});
    if(!link) return false;
    const rect=link.getBoundingClientRect();
    return link.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
  })()`);
  const layout=async width=>{
    const value=await run(`(() => {
      const link=document.activeElement, print=document.querySelector('header button');
      const rect=link.getBoundingClientRect(), button=print.getBoundingClientRect();
      const range=document.createRange(); range.selectNodeContents(link);
      const css=getComputedStyle(link), box=document.documentElement;
      return {viewport:innerWidth, content:box.clientWidth, scrollWidth:box.scrollWidth,
        readingWidth:Math.round(print.closest('header').getBoundingClientRect().width),
        hit:link.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)),
        targetHeight:rect.height, targetWidth:rect.width,
        nonoverlap:rect.left>=button.right || rect.top>=button.bottom || rect.bottom<=button.top,
        textFits:[...range.getClientRects()].every(r=>r.left>=0 && r.right<=box.clientWidth && r.left>=rect.left-1 && r.right<=rect.right+1),
        focusVisible:link.matches(':focus-visible'), outline:css.outlineWidth,
        ringFits:rect.left>=6 && rect.top>=6 && rect.right+6<=box.clientWidth && rect.bottom+6<=innerHeight};
    })()`);
    assert.equal(value.viewport,width);
    assert.equal(value.scrollWidth,value.content,'Worksheet must not overflow horizontally');
    assert(value.hit && value.nonoverlap && value.textFits,`Worksheet actions overlap or clip at ${width}px`);
    assert(value.targetWidth>=24 && value.targetHeight>=24,`Focused link has a small hit box at ${width}px`);
    assert(value.focusVisible && value.outline==='3px' && value.ringFits,`Focus ring missing or clipped at ${width}px`);
    return value;
  };
  const media=media=>rpc('Emulation.setEmulatedMedia',{media,features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await rpc('Page.enable'); await rpc('Network.enable');
  await rpc('Network.setBlockedURLs',{urls:['https://*','ws://*','wss://*']});
  await media('screen');
  for(const width of [390,1200]) {
    await viewport(width);
    await go('guides.html');
    await press('Tab');
    assert(await focused(skipLink),'Guides should start with Skip to content');
    await press('Enter');
    assert(await focused('main#main'),'Guides skip link should focus main');
    await tabTo('a[href="review-reply-worksheet.html"]');
    await press('Enter');
    await ready('review-reply-worksheet.html');
    assert.equal(await visible('.line'),4);
    assert.equal(await visible(returnLink),1,'Worksheet should offer one visible return link to Guides');
    assert.equal(await run(`document.querySelector(${JSON.stringify(returnLink)}).innerText.trim()`),'Back to Guides');
    assert.equal(await skipIsHit(),false,'Unfocused skip link should not cover the banner');
    await press('Tab');
    assert(await focused(skipLink),`Worksheet first Tab should reach Skip to content at ${width}px, not ${await run('document.activeElement.textContent.trim()')}`);
    assert.equal(await run('document.activeElement.textContent.trim()'),'Skip to content');
    await layout(width);
    if(width===390) await snapshot('worksheet-skip-390.png');
    for(const href of ['https://murrayshq.com/onemode','https://hq-try.ericmurrayy.workers.dev/try']) {
      await press('Tab');
      assert(await focused(`.om-band a[href="${href}"]`),'Banner links should still be keyboard reachable');
    }
    await press('Tab',8); await press('Tab',8); // Shift+Tab back through both banner links.
    assert(await focused(skipLink));
    await press('Enter');
    await ready('review-reply-worksheet.html#main');
    assert(await focused('main#main'),'Worksheet skip link should focus main, not just scroll');
    await press('Tab');
    assert(await focused(printButton),'The next Tab after skipping the banner should reach Print');
    // Check the button still invokes Print without opening an OS dialog.
    await run('window.print = () => { window.printInvoked = true; }');
    await press(' ');
    assert.equal(await run('window.printInvoked'),true);
    await press('Tab');
    assert(await focused(returnLink),'The next Tab after Print should reach Guides');
    const reading=await layout(width);
    await snapshot(`worksheet-${width}.png`);
    await press('Enter');
    await ready('guides.html');
    console.log(`PASS: native Guides → worksheet → Skip to content → Print → Back to Guides at ${width}px (worksheet header ${reading.readingWidth}px); both banner links remain tabbable.`);
  }
  await go('review-reply-worksheet.html');
  await press('Tab');
  assert(await focused(skipLink));
  await media('print');
  assert.equal(await visible(skipLink),0,'Skip to content is screen-only even if focused');
  assert.equal(await visible(returnLink),0,'Return link is screen-only');
  assert.equal(await visible(printButton),0,'Print button stays hidden on paper');
  assert.equal(await visible('.line'),4,'Four writing lines remain on paper');
  const {data}=await rpc('Page.printToPDF',{paperWidth:8.5,paperHeight:11,displayHeaderFooter:false,
    marginTop:.25,marginBottom:.25,marginLeft:.25,marginRight:.25});
  await writeFile(join(out,'worksheet-letter.pdf'),Buffer.from(data,'base64'));
  await media('screen');
  for(const width of [320,600,601]) {
    await viewport(width);
    await go('review-reply-worksheet.html');
    await press('Tab');
    assert(await focused(skipLink));
    await layout(width);
    await tabTo(returnLink);
    await layout(width);
    await run(`(() => {
      const style=document.createElement('style');
      style.textContent='.skip, .sheet * {line-height:1.5!important; letter-spacing:.12em!important; word-spacing:.16em!important} .sheet p {margin-block-end:2em!important}';
      document.head.append(style);
    })()`);
    const spaced=await layout(width);
    if(width===320) await snapshot('worksheet-320-reader-spacing.png');
    for(let i=0;i<4;i++) await press('Tab',8);
    assert(await focused(skipLink),'Reverse Tab from the actions should reach the skip link');
    assert(await run(`(() => {
      const link=getComputedStyle(document.activeElement), paragraph=getComputedStyle(document.querySelector('.sheet p'));
      const font=parseFloat(link.fontSize), near=(value,expected)=>Math.abs(parseFloat(value)-expected)<.01;
      return near(link.lineHeight,font*1.5) && near(link.letterSpacing,font*.12) && near(link.wordSpacing,font*.16)
        && near(paragraph.marginBlockEnd,parseFloat(paragraph.fontSize)*2);
    })()`),'Reader spacing should apply to the skip link and worksheet');
    await layout(width);
    if(width===320) await snapshot('worksheet-skip-320-reader-spacing.png');
    console.log(`PASS: skip link and actions fit at ${width}px (document ${spaced.content}px, worksheet header ${spaced.readingWidth}px), including with reader spacing.`);
  }
} finally {
  child.kill(); await end; server.close(); await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
