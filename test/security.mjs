// Plays a hostile page against the extension in a real Chrome. Both "sites" are servers on this computer.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { close, evaluate, loadExtension, logs, open, root, sleep } from './chrome.mjs';

const png = fs.readFileSync(path.join(root, '.github/assets/popup.png')), seen = [];
const listen = (fn) => new Promise((ok) => { const s = http.createServer(fn).listen(0, '127.0.0.1', () => ok(s)); });
const other = await listen((q, s) => {
  if (q.url === '/login') return s.writeHead(200, { 'set-cookie': ['strict=1; SameSite=Strict', 'lax=1; SameSite=Lax'], 'content-type': 'text/html' }).end('ok');
  if (q.url !== '/favicon.ico') seen.push([q.url, q.headers.cookie ?? '']);
  s.writeHead(200, { 'content-type': 'image/png' }).end(png);
});
const otherUrl = `http://127.0.0.1:${other.address().port}`, own = [];
const page = await listen((q, s) => {
  if (!q.url.startsWith('/img')) return s.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'own=1; SameSite=Strict' }).end('<img src="/img-moved" width="400"><img src="/img-plain" width="400">');
  const forPage = q.headers['sec-fetch-dest'] === 'image';
  if (!forPage) own.push([q.url, q.headers.cookie ?? '']);
  // The page gets a normal image; the extension is sent to the other site
  if (!forPage && q.url === '/img-moved') return s.writeHead(302, { location: `${otherUrl}/redirected` }).end();
  s.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }).end(png);
});
const pageUrl = `http://localhost:${page.address().port}`;
const limit = setTimeout(() => { console.error('Over 60 seconds'); close().then(() => process.exit(1)); }, 60000);
let failed = true;
try {
  const { ext, sw } = await loadExtension();
  const ui = await open(`chrome-extension://${ext}/options.html`);
  await open(`${otherUrl}/login`); await sleep(400);
  await open(pageUrl); await sleep(800);
  const tab = await evaluate(sw, `return (await chrome.tabs.query({})).find(t=>t.url?.startsWith('${pageUrl}')).id`);
  const r = await evaluate(ui, `return chrome.runtime.sendMessage({to:'sw',type:'toggle',tabId:${tab}})`);
  assert.equal(r.error, undefined);
  let state;
  for (let i = 0; i < 60 && state?.done !== 2; i++) { await sleep(300); state = await evaluate(sw, `return chrome.tabs.sendMessage(${tab},{type:'state'},{frameId:0})`); }
  assert.equal(state.done, 2, `both images are still translated: ${JSON.stringify(state)}`);

  assert.deepEqual(seen, [['/redirected', '']], 'a redirected image is loaded without the cookies of the other site');
  assert.ok(own.some(([url, cookie]) => url === '/img-plain' && cookie === 'own=1'), 'images of the page itself still get its cookies');
  console.log('ok: no cookies after a redirect');

  // Code in the place of the content script
  const inPage = (code) => evaluate(sw, `const [r]=await chrome.scripting.executeScript({target:{tabId:${tab}},func:async()=>{${code}}});return r.result`);
  const direct = await inPage(`return chrome.runtime.sendMessage({to:'offscreen',type:'image',image:{url:'${otherUrl}/direct',credentials:'include'},settings:{lang:'en',target:'en'}}).then(x=>x??null,()=>null)`);
  await sleep(500);
  assert.equal(direct, null); assert.equal(seen.length, 1, 'the translator ignores orders from a content script');
  console.log('ok: translator not reachable from a page');
  assert.match(await inPage(`return chrome.storage.local.get('orKey').then(()=>'readable',e=>e.message)`), /not allowed/);
  console.log('ok: key not readable from a page');

  // No key is set, so nothing is sent: the first 30 fail on the key, the next one on the limit
  const ask = `const ask=(type,more)=>chrome.runtime.sendMessage({to:'sw',type,...more}).then(x=>x.error??'');const page=(auto)=>ask('aiPage',{auto,regions:[{text:'x',x:1,y:1}],lang:'ja',target:'en',job:1});`;
  const answers = await inPage(`${ask}await ask('autoRestart');const out=await Promise.all(Array.from({length:32},()=>page(true)));out.push(await page(false));await ask('autoRestart');out.push(await page(true));return out`);
  const limited = answers.map((a) => /30 images on this page/.test(a));
  assert.equal(limited.slice(0, 32).filter(Boolean).length, 2, answers.join(' | '));
  assert.ok(answers.filter((_, i) => !limited[i]).every((a) => /No OpenRouter API key/.test(a)), answers.join(' | '));
  assert.deepEqual(limited.slice(32), [false, false], 'a click still works, and so does automatic translation after a restart');
  console.log('ok: automatic AI translation stops after 30 images');
  assert.deepEqual(logs, []);
  failed = false;
} catch (e) { console.error(e); } finally { clearTimeout(limit); other.close(); page.close(); await close(); }
process.exit(failed ? 1 : 0);
