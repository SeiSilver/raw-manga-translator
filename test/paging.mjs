// Goes forward and back in readers that show one page at a time, in a real Chrome. Needs no other server.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { attach, cdp, close, evaluate, loadExtension, logs, open, root, sleep } from './chrome.mjs';

const files = {};
const server = http.createServer((q, s) => {
  if (q.url === '/sample.js') return s.writeHead(200, { 'content-type': 'text/javascript' }).end(fs.readFileSync(path.join(root, 'test/sample.js')));
  const file = files[q.url.split('?')[0]];
  if (file) return s.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }).end(file);
  s.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><style>body{margin:0}img,canvas{display:block;width:600px}</style><div id="reader"></div>');
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://localhost:${server.address().port}/`;
const limit = setTimeout(() => { console.error('Over 80 seconds'); close().then(() => process.exit(1)); }, 80000);
let failed = true;
try {
  const { ext, sw } = await loadExtension();
  const ui = await open(`chrome-extension://${ext}/options.html`);
  const page = await open(url);
  await sleep(500);
  // Page a is Chinese written horizontally, page b vertically
  for (const [name, key] of [['a', 'zh'], ['b', 'zhv']]) files[`/${name}.png`] = Buffer.from((await evaluate(page, `return (await import('/sample.js')).draw('${key}').toDataURL()`)).split(',')[1], 'base64');
  const A = '太可怕了！', B = '我知道了';
  const tab = await evaluate(sw, `return (await chrome.tabs.query({})).find(t=>t.url?.startsWith('${url}')).id`);
  const toggle = () => evaluate(ui, `const r=await chrome.runtime.sendMessage({to:'sw',type:'toggle',tabId:${tab}});if(r.error)throw new Error(r.error)`);
  const restart = async () => { await toggle(); await toggle(); };

  const nodes = async (match) => {
    const out = [], walk = (n) => { if (match(n)) out.push(n); for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c); };
    walk((await cdp('DOM.getDocument', { depth: -1, pierce: true }, page)).root);
    return out;
  };
  const textOf = (n) => (n.nodeValue ?? '') + (n.children ?? []).map(textOf).join('');
  const onPage = async () => (await nodes((n) => /^(text|status|badge|tool )/.test(n.attributes?.[n.attributes.indexOf('class') + 1] ?? ''))).map(textOf).join(' | ');
  const until = async (what, ms = 15000) => {
    for (const t = Date.now(); ; await sleep(60)) {
      const text = await onPage();
      if (what(text)) return text;
      if (Date.now() - t > ms) assert.fail(`waited for ${what}: ${text}`);
    }
  };
  const click = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, page); await sleep(250); };
  const press = async (label) => {
    const [n] = await nodes((x) => x.nodeName === 'BUTTON' && textOf(x) === label);
    assert.ok(n, `no "${label}" button: ${await onPage()}`);
    const q = (await cdp('DOM.getBoxModel', { backendNodeId: n.backendNodeId }, page)).model.content;
    await click((q[0] + q[4]) / 2, (q[1] + q[5]) / 2);
  };
  const reader = (code) => evaluate(page, `const reader=document.getElementById('reader'),image=async(src)=>{const i=new Image();i.src=src;await i.decode();return i};${code}`);

  await reader(`reader.append(await image('/a.png'))`);
  await toggle();
  const off = await attach((t) => t.url.endsWith('offscreen.html'));
  // Chrome's translator and the AI are simulated. The AI answers one line of four, slowly.
  await evaluate(off, `self.Translator={availability:async()=>'available',create:async(o)=>({translate:async(t)=>'['+o.targetLanguage+'] '+t})};
    self.loads=0;self.asked=[];const f=fetch;self.fetch=async(u,o)=>{u=String(u);if(!u.includes('openrouter.ai')){if(/^data:|[.]png/.test(u)||u.startsWith('http://localhost'))loads++;return f(u,o)}
      const text=JSON.parse(o.body).messages[1].content;asked.push(text.includes('${A}')?'a':'b');await new Promise(r=>setTimeout(r,1500));
      return new Response('data: '+JSON.stringify({model:'x/y',choices:[{delta:{content:JSON.stringify({lines:[{id:0,translation:'AI line'}]})},finish_reason:'stop'}]})+'\\n\\n',{headers:{'content-type':'text/event-stream'}})}`);
  await until((t) => t.includes('Retry')); await evaluate(off, `await import('./lib/db.js').then(d=>d.clear('mt'))`); await restart();
  const loads = () => evaluate(off, `return loads`), asked = () => evaluate(off, `return asked.join('')`);
  const isA = (t) => t.includes(A) && !t.includes(B), isB = (t) => t.includes(B) && !t.includes(A);
  // Turns to a page seen before: its translation must be there at once, without loading the image again
  const back = async (turn, is, name) => {
    const before = await loads();
    await reader(turn); await sleep(100);
    const text = await onPage();
    assert.ok(is(text) && !text.includes('Translating…'), `${name}: ${text}`);
    assert.equal(await loads(), before, `${name}: nothing is loaded again`);
    return text;
  };

  await until(isA);
  const src = (name) => `const i=reader.firstChild;i.src='/${name}.png';await i.decode()`;
  const replace = (name) => `reader.replaceChildren(await image('/${name}.png'))`;
  await reader(src('b')); await until(isB);
  await back(src('a'), isA, 'same element'); await back(src('b'), isB, 'same element, forward');
  await back(replace('a'), isA, 'new element'); await back(replace('b'), isB, 'new element, forward');
  console.log('ok: back and forward at once');

  // Hide, an edit, Retry
  await press('Hide'); await back(src('a'), isA, 'next to a hidden page');
  assert.match(await back(src('b'), isB, 'hidden page'), /Show/, 'still hidden');
  await press('Show'); await reader(src('a')); await sleep(100);
  await click(0.64 * 600 + 20, 172 * 0.75);
  await press('Close');
  const first = '你竟然敢打我的徒弟！';
  await click(0.64 * 600 + 20, 172 * 0.75);
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2, commands: ['selectAll'] }, page);
  await cdp('Input.insertText', { text: 'My own line' }, page);
  await press('Save'); await press('Close');
  await back(src('b'), isB, 'after an edit');
  const edited = await back(src('a'), isA, 'edited page');
  assert.ok(edited.includes('My own line') && !edited.includes(first), edited);
  const before = await loads();
  await press('Retry'); await sleep(200); await until((t) => isA(t) && !t.includes('Translating…'));
  assert.equal(await loads(), before + 1, 'Retry loads the image again');
  console.log('ok: Hide, edits and Retry');

  // Other settings, or a new name: nothing from before comes back
  await evaluate(sw, `await chrome.storage.local.set({target:'fr'})`); await sleep(200);
  await reader(src('b')); await until((t) => isB(t) && t.includes('[fr]'));
  await reader(src('a')); await until((t) => isA(t) && t.includes('[fr]') && !t.includes('[en]') && !t.includes('My own line'));
  await evaluate(ui, `const db=await import('./lib/db.js');await db.put('kv','names:fr','${B}=Name\\n');await chrome.runtime.sendMessage({to:'sw',type:'reload'})`); await sleep(200);
  await reader(src('b')); await until((t) => t.includes('Name'));
  await evaluate(ui, `const db=await import('./lib/db.js');await db.del('kv','names:fr');await chrome.runtime.sendMessage({to:'sw',type:'reload'})`);
  await evaluate(sw, `await chrome.storage.local.set({target:'en'})`); await sleep(200);
  console.log('ok: changed settings and names');

  // A reader that draws every page on one canvas
  await reader(`window.pics={a:await image('/a.png'),b:await image('/b.png')};const c=document.createElement('canvas');c.width=800;c.height=1150;c.getContext('2d').drawImage(pics.a,0,0);reader.replaceChildren(c)`);
  const paint = (name) => `reader.firstChild.getContext('2d').drawImage(pics.${name},0,0);await new Promise(r=>setTimeout(r,500))`;
  await until(isA); await reader(paint('b')); await until(isB);
  await back(paint('a'), isA, 'canvas'); await back(paint('b'), isB, 'canvas, forward');
  // Turned while the image is being read: the result must not end up on the other page
  await evaluate(off, `await import('./lib/db.js').then(d=>d.clear('ocr'))`); await restart(); await sleep(500);
  await reader(paint('a')); await reader(paint('b')); await until(isB); await reader(paint('a')); await until(isA); await sleep(1200);
  assert.ok(isA(await onPage()));
  // Always moving: never sent to be read
  const still = await loads();
  await reader(`const g=reader.firstChild.getContext('2d');let n=0;window.moving=setInterval(()=>{g.fillStyle='hsl('+(n+=7)+' 90% 50%)';g.fillRect(0,0,800,600)},50)`);
  await sleep(2500); assert.equal(await loads(), still, 'an animation is left alone');
  await reader(`clearInterval(moving);reader.replaceChildren(await image('/a.png'))`);
  console.log('ok: one canvas for all pages');

  // Automatic AI: one call for each image, whatever happens while it is working
  await until((t) => isA(t) && !t.includes('Translating…'));
  await evaluate(off, `await import('./lib/db.js').then(d=>d.clear('memory'))`);
  await evaluate(sw, `await chrome.storage.local.set({orKey:'test',orFast:['x/y'],orChecked:Date.now(),aiAuto:true})`);
  await restart(); await until((t) => t.includes('AI is translating'));
  await reader(src('b')); await until(isB);
  assert.match(await back(src('a'), isA, 'AI still working'), /AI translating…/);
  await until((t) => t.includes('AI line') && !t.includes('AI translating…'));
  assert.equal(await asked(), 'a', 'joined, not asked again');
  await reader(src('b')); await until((t) => isB(t) && t.includes('AI line') && !t.includes('AI translating…'));
  await back(src('a'), isA, 'after AI'); await back(src('b'), isB, 'after AI, forward'); await sleep(1500);
  assert.equal(await asked(), 'ab', 'one call for each image');
  // A new address each time, and a second copy during a page-turning animation
  const blob = (name) => `const b=await(await fetch('/${name}.png')).blob();reader.replaceChildren(await image(URL.createObjectURL(b)))`;
  await reader(blob('a')); await until((t) => isA(t) && t.includes('AI line')); await sleep(1500);
  await reader(`reader.append(await image('/a.png?copy'))`); await sleep(1500); await reader(`reader.firstChild.remove()`);
  await until((t) => isA(t) && t.includes('AI line')); await sleep(1500);
  assert.equal(await asked(), 'ab', 'known by its content');
  console.log('ok: one AI call for each image');
  assert.deepEqual(logs, []);
  failed = false;
} catch (e) { console.error(e); } finally { clearTimeout(limit); server.close(); await close(); }
process.exit(failed ? 1 : 0);
