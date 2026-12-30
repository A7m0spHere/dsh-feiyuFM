// Run in each checkout with --expose-gc, a built client, local React 18 UMD
// files and a Chromium browser. Only synthetic data reaches this new profile.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { registerClientAssets } from '../../index.js';
import { clientArtwork } from '../../src/ui/artwork-assets.mjs';

const [, , reactRoot, browser] = process.argv;
assert.ok(global.gc && reactRoot && browser, 'node --expose-gc scripts/probes/ui-memory.mjs <react-root> <chrome>');
const root = resolve(import.meta.dirname, '../..');
const routes = new Map();
const mib = bytes => +(bytes / 1048576).toFixed(3);
const collect = () => { global.gc(); global.gc(); return process.memoryUsage().arrayBuffers; };
const base = collect();
let cleanup;
registerClientAssets({
  effect(fn) { cleanup = fn(); },
  webServer: { register(route) { routes.set(route.path, route); return () => routes.delete(route.path); } },
});
assert.equal(routes.size, 11);
const report = { registrationBuffersMiB: mib(collect() - base) };
const files = new Map([
  ['/', join(root, 'prototypes/fishfm-ui-preview.html')],
  ['/react.js', join(reactRoot, 'react/umd/react.production.min.js')],
  ['/react-dom.js', join(reactRoot, 'react-dom/umd/react-dom.production.min.js')],
  ['/client.js', join(root, 'src/ui/dsh-client.js')],
  ['/expression.js', join(root, 'src/expression.mjs')],
  ['/contracts.mjs', join(root, 'src/contracts.mjs')],
]);
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (routes.has(path)) return routes.get(path).handler(req, res);
  if (path === '/artwork.json') return res.end(JSON.stringify(clientArtwork().capabilities));
  if (!files.has(path)) { res.writeHead(404); res.end(); return; }
  res.setHeader('content-type', path === '/' ? 'text/html; charset=utf-8' : 'text/javascript');
  res.end(readFileSync(files.get(path)));
});
async function until(read) {
  const end = Date.now() + 15000;
  do { const value = await read(); if (value) return value; await delay(50); } while (Date.now() < end);
  throw new Error('Timed out: ' + read);
}

const directory = mkdtempSync(join(tmpdir(), 'fishfm-ui-'));
let chrome, socket;
try {
  await once(server.listen(0, '127.0.0.1'), 'listening');
  chrome = spawn(browser, ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + directory,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--mute-audio', '--window-size=1440,1000', 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  chrome.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8192); });
  const port = await until(() => stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
  const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
  socket = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open');
  const pending = new Map(), errors = [];
  let id = 0;
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text);
    const task = pending.get(m.id);
    if (!task) return;
    clearTimeout(task.timer);
    pending.delete(m.id);
    if (m.error) task.reject(new Error(m.error.message)); else task.resolve(m.result);
  };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(method + ' timeout')), 15000);
    pending.set(++id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  async function evaluate(expression) {
    const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || expression);
    return result.result.value;
  }
  async function snapshot() {
    await delay(350);
    await cdp('HeapProfiler.collectGarbage');
    const heap = await cdp('Runtime.getHeapUsage');
    const counts = await evaluate(`({ elements:document.querySelectorAll('*').length,
      rows:document.querySelectorAll('.fm-lyric-line').length })`);
    return { heapMiB: mib(heap.usedSize), ...counts };
  }
  const click = text => evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()`);
  const rows = n => until(() => evaluate(`document.querySelectorAll('.fm-lyric-line').length===${n}`));
  await cdp('Runtime.enable');
  await cdp('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port });
  await rows(24);
  report.browser = await evaluate('navigator.userAgent.match(/(?:HeadlessChrome|Chrome)\\/[^ ]+/)?.[0]');
  report.visible = await snapshot();
  await click('发现记录');
  report.hidden = await snapshot();
  // Give both bundles the exact same large list, including two secondary lines.
  await evaluate(`{
    const {connection,controller} = __fishfmPreview, call=connection.rpc.call.bind(connection.rpc);
    controller.setMotion('off');
    connection.rpc.call=async(...args)=>{
      const response=await call(...args);
      if (args[1]==='fishfm/lyrics') response.value.lyrics.lines=Array.from({length:1000},(_,i)=>({
        id:String(i),startMs:i*180,endMs:(i+1)*180,text:'示例 '+i,translation:'sample '+i,romanization:'shi li '+i}));
      return response;
    };
  }`);
  await click('正在听');
  await rows(1000);
  await click('翻译'); await click('音译');
  await until(() => evaluate("document.querySelectorAll('.fm-lyric-secondary').length===2000"));
  await evaluate(`{const v=document.querySelector('.fm-lyrics-scroll'); v.dispatchEvent(new WheelEvent('wheel',{bubbles:true})); v.scrollTop=1234;}`);
  report.large = await snapshot();
  await click('发现记录');
  report.largeHidden = await snapshot();
  await click('正在听');
  await rows(1000);
  await delay(350);
  assert.equal(await evaluate("document.querySelector('.fm-lyrics-scroll').scrollTop"), 1234);
  assert.equal(await evaluate("document.querySelectorAll('.fm-lyric-secondary').length"), 2000);
  await evaluate("document.querySelector('[data-lyric-index=\"500\"]').click()");
  await until(() => evaluate('__fishfmPreview.controller.getSnapshot().snapshot.current.positionMs>=90000'));
  await evaluate(`{
    window.drawSizes=[];
    const draw=CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
      if(this.canvas.classList.contains('fm-doll-layer')&&drawSizes.length<6)
        drawSizes.push([source.naturalWidth||source.width,source.naturalHeight||source.height]);
      return draw.call(this,source,...args);
    };
    __fishfmPreview.controller.setMotion('full');
    __fishfmPreview.controller.setPlaybackEffects(true);
  }`);
  await until(() => evaluate('drawSizes.length===6'));
  report.spritePixels = await evaluate('drawSizes.reduce((n,[w,h])=>n+w*h,0)');
  await evaluate('__fishfmPreview.controller.setPlaybackEffects(false)');
  await until(() => evaluate("!document.querySelector('.fm-doll-layer')"));
  await delay(300);
  assert.deepEqual(errors, []);
  report.afterServingBuffersMiB = mib(collect() - base);
  console.log(JSON.stringify(report));
} finally {
  socket?.close();
  if (chrome?.pid && chrome.exitCode === null && chrome.signalCode === null) {
    const exit = once(chrome, 'exit');
    chrome.kill();
    await exit;
  }
  server.closeAllConnections(); server.close();
  cleanup();
  rmSync(directory, { recursive: true, force: true, maxRetries: 3 });
}
