// Runs the extension in a real Chrome with a temporary profile. Usage: node test/e2e.mjs [screenshot folder]
// Needs the test server running: node test/server.mjs
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { attach, cdp, close, evaluate, loadExtension, logs, open, root, saveTo, shot, sleep, prints } from './chrome.mjs';

saveTo(process.argv[2]);
const limit = setTimeout(() => { console.error('Over 80 seconds'); close().then(() => process.exit(1)); }, 80000);
try {
  const { ext, sw } = await loadExtension();
  const page = await open('http://localhost:8765/test/sample.html?p=zh,zhv,ja,en');
  await sleep(1000);
  const tab = await evaluate(sw, `return (await chrome.tabs.query({})).find(t=>t.url?.includes('sample.html')).id`);
  const ui = await open(`chrome-extension://${ext}/options.html`);
  await sleep(700);
  console.log('packs:', await evaluate(ui, `return document.getElementById('packs').innerText.replace(/\\s+/g,' ')`));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1000, height: 1290, deviceScaleFactor: 1, mobile: false }, ui);
  await shot(ui, 'options.png');
  const shown = await evaluate(ui, `return [document.getElementById('target').value, document.getElementById('packs').innerText]`);
  assert.equal(shown[0], 'en', 'English is the default target');
  assert.ok(!shown[1].includes('English') && shown[1].includes('Chinese'), shown[1]);
  await evaluate(ui, `const r=await chrome.runtime.sendMessage({to: 'sw',type:'toggle',tabId:${tab}}); if(r.error) throw new Error(r.error)`);
  const settle = async (id, want, ms = 25000) => {
    for (const t = Date.now(); ; await sleep(250)) {
      const st = await evaluate(sw, `return chrome.tabs.sendMessage(${id},{type:'state'},{frameId:0})`);
      if (st.done >= want || Date.now() - t > ms) { assert.ok(st.done >= want, JSON.stringify(st)); console.log(`${st.done}/${st.total} images after`, Date.now() - t, 'ms'); return st; }
    }
  };
  const front = async (m) => cdp('Target.activateTarget', { targetId: (await cdp('Target.getTargets')).targetInfos.find((t) => t.url.includes(m)).targetId });
  const click = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, page); await sleep(300); };
  // Find a control inside the closed shadow root by its text or placeholder, then click its centre
  const control = async (label) => {
    const walk = (n) => (n.nodeName === 'BUTTON' && n.children?.[0]?.nodeValue === label) || n.attributes?.includes(label) ? n
      : [...(n.children ?? []), ...(n.shadowRoots ?? [])].reduce((hit, c) => hit ?? walk(c), null);
    const node = walk((await cdp('DOM.getDocument', { depth: -1, pierce: true }, page)).root);
    assert.ok(node, `no "${label}" on the page`);
    const q = (await cdp('DOM.getBoxModel', { backendNodeId: node.backendNodeId }, page)).model.content;
    return [(q[0] + q[4]) / 2, (q[1] + q[5]) / 2];
  };
  const press = async (label) => click(...(await control(label)));
  const bubble = async () => { const [x, y] = await evaluate(page, `const r=document.getElementById('zh').getBoundingClientRect(),k=r.width/800;return [r.x+518*k,r.y+172*k]`); await click(x, y); };
  const call = (type, data) => evaluate(ui, `const r=await chrome.runtime.sendMessage({to: 'sw',type:'${type}',...${JSON.stringify(data)}});if(r.error)throw new Error(r.error);return r.value`);
  const pick = (v) => evaluate(ui, `const t=document.getElementById('target');t.value='${v}';t.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,300));return document.getElementById('packs').innerText.replace(/\\s+/g,' ')`);
  const restart = async () => { await call('toggle', { tabId: tab }); await call('toggle', { tabId: tab }); await settle(tab, 2); await sleep(300); };

  // English by default: without a language pack the page is left as it is
  await settle(tab, 3);
  const off = await attach((t) => t.url.endsWith('offscreen.html'));
  console.log('offscreen:', JSON.stringify(await evaluate(off, `return {isolated:crossOriginIsolated, ja:await Translator.availability({sourceLanguage:'ja',targetLanguage:'en'})}`)));
  await front('sample.html'); await sleep(300); await shot(page, 'page-nopack.png');

  // Pretend the packs are downloaded, then start again
  const EN = {
    '你竟然敢打我的徒弟！': 'How dare you hit my disciple!', '快走，那个怪物要来了！': 'Run, that monster is coming!', '林凡，你终于回来了！': "Lin Fan, you're finally back!", '太可怕了！': "That's terrifying!",
    '師父，救命！': 'Master, help!', '你到底想要什麼？': 'What do you really want?', '他被敵人殺死了': 'He was killed by the enemy', '我知道了': 'I see',
  };
  await evaluate(off, `const EN=${JSON.stringify(EN)};self.Translator={availability:async()=>'available',create:async(o)=>({translate:async(t)=>(o.targetLanguage==='en'&&EN[t])||'['+o.targetLanguage+'] '+t})}`);
  await restart(); await shot(page, 'page-en.png');
  await bubble(); await sleep(200); await shot(page, 'edit-en.png'); await press('Close');
  // Hide shows the original image again, where bubbles cannot be clicked; Show brings the translation back
  await press('Hide'); await shot(page, 'page-hidden.png');
  await bubble(); await assert.rejects(control('Save'), 'no edit box while hidden');
  await press('Show'); await bubble(); await press('Close'); await control('Hide');

  // Open the popup in the background so the comic page stays the active tab
  const { targetId: popId } = await cdp('Target.createTarget', { url: `chrome-extension://${ext}/popup.html`, background: true });
  const popup = await attach((t) => t.targetId === popId);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 320, height: 430, deviceScaleFactor: 2, mobile: false }, popup);
  await sleep(1000); await shot(popup, 'popup.png');
  assert.deepEqual(await evaluate(popup, `const a=document.getElementById('aiAuto');a.click();await new Promise(r=>setTimeout(r,200));return [a.checked,document.getElementById('aiNote').textContent,(await chrome.storage.local.get({aiAuto:false})).aiAuto]`), [false, 'Add an API key in Settings first.', false]);
  await cdp('Target.closeTarget', { targetId: popId }); await front('sample.html');

  // Vietnamese: the built-in dictionary needs no pack
  await pick('vi'); await restart(); await shot(page, 'page-vi.png');
  assert.equal((await evaluate(off, `const {translate}=await import('./lib/translate.js');return translate('快走，那个怪物要来了！','zh',{target:'vi'})`)).engine, 'dict');

  // Edit box: real clicks, AI translation with a fake API, check that the result is saved
  await evaluate(sw, `await chrome.storage.local.set({orKey:'test',orFast:['b/free:free'],orChecked:Date.now()})`);
  await evaluate(off, `const f=fetch;self.calls=[];self.fetch=(u,o)=>{if(!String(u).includes('openrouter.ai'))return f(u,o);const b=JSON.parse(o.body);calls.push(b);
    const page=b.response_format&&b.messages[1].content.match(/<page>\\n([^]*)\\n<.page>/)[1].split('\\n').map(l=>JSON.parse(l));
    const text=page?JSON.stringify({lines:page.map(l=>({id:l.id,translation:'AI '+l.id}))}):'Ngươi dám đánh đồ đệ ta sao!';
    return new Promise(r=>setTimeout(()=>r(new Response('data: '+JSON.stringify({model:'b/free',choices:[{delta:{content:text},finish_reason:'stop'}]})+'\\n\\n',{headers:{'content-type':'text/event-stream'}})),300))}`);
  await evaluate(page, `scrollTo(0,0)`); await sleep(500);
  await bubble(); await press('AI translate');
  await sleep(500); await shot(page, 'popover.png');
  const calls = await evaluate(off, `return calls`);
  assert.equal(calls.length, 1, 'AI is called exactly once, on click');
  assert.match(calls[0].messages[1].content, /<target>\n你竟然敢打我的徒弟/);
  const saved = await evaluate(ui, `const db=await import('./lib/db.js');return [await db.get('memory','@http://localhost:8765|zh|你竟然敢打我的徒弟！'), await db.size('memory')]`);
  assert.equal(saved[0].engine, 'ai');

  // Add a name from the edit box: it goes only into the Vietnamese name list
  await press('Original name'); await cdp('Input.insertText', { text: '林凡' }, page);
  await press('Translated name'); await cdp('Input.insertText', { text: 'Lin Fan' }, page);
  await press('Add'); await sleep(400);
  assert.deepEqual(await evaluate(ui, `const db=await import('./lib/db.js');return [await db.get('kv','names'),await db.get('kv','names:en')??null]`), ['林凡=Lin Fan\n', null]);

  // AI translate page: a double click still makes one call, and lines edited by hand are kept
  await call('toggle', { tabId: tab });
  await evaluate(off, `const t=await import('./lib/translate.js');await t.remember('zh','vi','太可怕了！','My own line')`);
  await call('toggle', { tabId: tab }); await settle(tab, 2); await sleep(300);
  assert.equal(await evaluate(off, `return calls.length`), 1, 'turning translation on never calls AI');
  await shot(page, 'page-ai-button.png');
  await assert.rejects(control('Settings'), 'no Settings button on the image');
  await bubble(); await press('Settings'); await sleep(400);
  assert.match(await evaluate(sw, `return (await chrome.tabs.query({active:true,lastFocusedWindow:true}))[0].url`), /options\.html$/, 'Settings in the edit box opens the options page');
  await front('sample.html'); await sleep(200); await press('Close');
  const corner = await control('AI translate page');
  await click(...corner); await click(...corner);
  await sleep(700); await shot(page, 'page-ai.png');
  const pageCalls = await evaluate(off, `return calls.slice(1)`);
  assert.equal(pageCalls.length, 1, 'one call for the whole page');
  assert.equal(pageCalls[0].messages[1].content.match(/"id":/g).length, 4);
  assert.deepEqual(await evaluate(off, `const {translate}=await import('./lib/translate.js');return [(await translate('太可怕了！','zh',{target:'vi'})).text,...await Promise.all(['http://localhost:8765','https://other.example'].map(async(site)=>(await translate('林凡，你终于回来了！','zh',{target:'vi',site})).engine))]`), ['My own line', 'ai', 'dict'], 'edits are used everywhere, AI lines only on the site they came from');

  // Back to English through the real select in Settings
  const ask = (lang, text) => evaluate(off, `const {translate}=await import('./lib/translate.js');return translate(${JSON.stringify(text)},'${lang}',{target:'en',site:'http://localhost:8765'})`);
  await pick('en'); await restart();
  assert.deepEqual(await ask('zh', '你竟然敢打我的徒弟！'), { text: EN['你竟然敢打我的徒弟！'], engine: 'chrome' }, 'saved Vietnamese AI lines do not leak into English');
  assert.equal((await ask('en', 'HELLO')).engine, 'same');

  // Retry: replaces bad cached results, never calls AI, and is still there after a failure
  const cache = (code) => evaluate(off, `const db=await import('./lib/db.js');const all=(s)=>new Promise(ok=>{const r=indexedDB.open('raw-manga');r.onsuccess=()=>{const q=r.result.transaction(s).objectStore(s),k=q.getAllKeys(),v=q.getAll();v.onsuccess=()=>ok(k.result.map((x,i)=>[x,v.result[i]]))}});${code}`);
  const line = 'zh>en|太可怕了！';
  const aiBefore = await evaluate(off, `return calls.length`);
  await cache(`for(const [k,v] of await all('ocr'))await db.put('ocr',k,{...v,regions:[]});await db.put('mt','${line}','STALE');self.good=fetch;self.fetch=async()=>{throw new Error('offline')}`);
  await press('Retry'); await sleep(300); await shot(page, 'page-retry-error.png');
  assert.equal(await cache(`return db.get('mt','${line}')`), 'STALE', 'a failed retry changes nothing');
  await evaluate(off, `self.fetch=good`);
  await press('Retry');
  for (let n = 0; n < 40 && (await cache(`return db.get('mt','${line}')`)) === 'STALE'; n++) await sleep(150);
  await sleep(300); await shot(page, 'page-retry.png');
  assert.equal(await cache(`return db.get('mt','${line}')`), EN['太可怕了！'], 'the line is translated again');
  assert.deepEqual(await cache(`return (await all('ocr')).map(([,v])=>v.regions.length).filter(Boolean)`), [4], 'only the retried image is read again');
  assert.equal(await evaluate(off, `return calls.length`), aiBefore, 'Retry never calls AI');

  // OpenRouter: picked in Settings, then one click on the page makes one call to it
  const fakeKey = `self.cap=null;self.keyReply=(o)=>o.headers.authorization==='Bearer sk-or-test'?Response.json({data:{free_model_daily_requests:{used:6,limit:50,remaining:44},limit:cap,limit_remaining:cap&&cap-1.5,limit_reset:cap&&'monthly',effective_budget:null,usage_daily:0,usage_monthly:1.5}}):new Response('{}',{status:401});`;
  const save = (values) => evaluate(ui, `document.getElementById('orForm').dispatchEvent(new Event('focusin'));await new Promise(r=>setTimeout(r,200));for(const [k,v] of Object.entries(${JSON.stringify(values)})){const e=document.getElementById(k);e.value=v;e.dispatchEvent(new Event(e.tagName==='SELECT'?'change':'input'))}await new Promise(r=>setTimeout(r,200));document.getElementById('saveAi').click();await new Promise(r=>setTimeout(r,200));return document.getElementById('aiMsg').textContent`);
  await evaluate(ui, `const model=(id,more)=>({id,name:'Model '+id,pricing:{prompt:'0.0000001',completion:'0.0000005'},supported_parameters:['structured_outputs'],architecture:{output_modalities:['text']},...more}),zero={pricing:{prompt:'0',completion:'0'}};
    ${fakeKey}self.fetch=async(u,o)=>String(u).endsWith('/key')?keyReply(o):new Response(JSON.stringify({data:[model('a/paid'),model('a/paid:batch'),model('a/plain',{supported_parameters:[]}),model('b/free:free',{...zero,reasoning:{mandatory:false}}),model('b/slow:free',{...zero,reasoning:{mandatory:true}}),model('openrouter/free',zero),model('c/per-request',{pricing:{prompt:'0',completion:'0',request:'0.1'}})]}))`);
  assert.match(await save({ orKey: 'sk-ant-wrong' }), /not an OpenRouter key/);
  assert.deepEqual(await evaluate(ui, `const m=document.getElementById('orModel');return [m.value,...[...m.children].map(g=>[g.label,...[...g.children].map(o=>o.value)])]`),
    ['openrouter/free', ['Free', 'openrouter/free', 'b/free:free', 'b/slow:free'], ['Paid', 'a/paid', 'c/per-request']], 'free models come first, a free one is the default');
  assert.equal(await save({ orKey: 'sk-or-test' }), 'Saved.');
  const limits = () => evaluate(ui, `await new Promise(r=>setTimeout(r,200));return document.getElementById('limits').innerText`);
  await front('options.html');
  assert.match(await limits(), /6 of 50 used, 44 left[^]*Not set\./);
  await shot(ui, 'options-openrouter.png');
  await evaluate(ui, `cap=5;document.getElementById('checkLimits').click()`);
  assert.match(await limits(), /\$1\.50 of \$5\.00 used/);
  await evaluate(ui, `document.getElementById('limits').scrollIntoView({block:'center'})`); await shot(ui, 'options-limit-set.png');
  await evaluate(off, `const f=fetch;self.routed=[];self.fetch=async(u,o)=>{if(!String(u).includes('openrouter.ai'))return f(u,o);const b=JSON.parse(o.body);routed.push([o.headers.authorization,b.models,b.reasoning.enabled]);
    const ids=[...b.messages[1].content.matchAll(/"id":(\\d+)/g)].map(m=>+m[1]),enc=new TextEncoder(),say=(c,content,finish_reason=null)=>c.enqueue(enc.encode('data: '+JSON.stringify({model:'b/free',choices:[{delta:{content},finish_reason}]})+'\\n\\n'));
    return new Response(new ReadableStream({async start(c){say(c,'{"lines":[');for(const id of ids.filter(i=>i!==2)){say(c,(id?',':'')+JSON.stringify({id,translation:'Router '+id}));if(!id)await new Promise(r=>setTimeout(r,1500))}say(c,']}','stop');c.close()}}),{headers:{'content-type':'text/event-stream'}})}`);
  const onPage = async () => {
    const textOf = (n) => (n.nodeValue ?? '') + (n.children ?? []).map(textOf).join(''), out = [];
    const walk = (n) => { if (/^(text|status|badge|tool )/.test(n.attributes?.[n.attributes.indexOf('class') + 1] ?? '')) out.push(textOf(n)); else for (const c of [...(n.children ?? []), ...(n.shadowRoots ?? [])]) walk(c); };
    walk((await cdp('DOM.getDocument', { depth: -1, pierce: true }, page)).root);
    return out.join(' | ');
  };
  // As if Settings had never been opened: the quick free models are looked up by the extension itself
  await evaluate(sw, `await chrome.storage.local.set({orFast:[],orChecked:0});self.looked=0;self.fetch=async()=>{looked++;const free={pricing:{prompt:'0',completion:'0'},supported_parameters:['structured_outputs'],architecture:{output_modalities:['text']}};return Response.json({data:[{id:'b/free:free',name:'A',reasoning:{mandatory:false},...free},{id:'b/slow:free',name:'B',reasoning:{mandatory:true},...free}]})}`);
  await front('sample.html'); await sleep(200); await press('AI translate page'); await sleep(500);
  const early = await onPage(); await shot(page, 'page-openrouter-early.png');
  assert.ok(early.includes('Router 0') && !early.includes('Router 3'), `the first line shows before the rest: ${early}`);
  await sleep(1500); await shot(page, 'page-openrouter.png');
  const late = await onPage();
  assert.ok(late.includes('Router 3') && late.includes('by b/free'), late);
  assert.equal(await evaluate(sw, `return looked`), 1);
  const story = prints.filter((l) => l.includes('[Raw Manga AI]'));
  console.log(story.join('\n'));
  for (const part of ['Sending to OpenRouter: b/free:free, thinking off', 'Answering model: b/free', 'Writing the translation', 'Router 0', 'Done']) assert.ok(story.some((l) => l.includes(part)), `console: ${part}`);
  assert.ok(!story.join().includes('sk-or-test'), 'the key is never logged');
  // One line was skipped by the AI, yet the image is labelled as AI and its button is gone; the next image keeps both
  assert.ok(early.includes('AI translating…') && early.includes('Machine translated'), early);
  assert.equal(late.split('Translated by AI').length - 1, 1, late);
  assert.equal(late.split('AI translate page').length, early.split('AI translate page').length, late);
  assert.deepEqual(await evaluate(off, `return routed`), [['Bearer sk-or-test', ['b/free:free'], false]]);
  assert.equal(await evaluate(off, `return calls.length`), aiBefore, 'one service only');
  assert.match((await ask('zh', '太可怕了！')).text, /^Router/);

  // "Translate with AI" in the popup: one call for each image in view, none for the others, and it stops after a failure
  const { targetId: autoId } = await cdp('Target.createTarget', { url: 'about:blank', background: true });
  const autoPopup = await attach((t) => t.targetId === autoId);
  await cdp('Page.enable', {}, autoPopup);
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `${fakeKey}self.fetch=async(u,o)=>keyReply(o)` }, autoPopup);
  await cdp('Page.navigate', { url: `chrome-extension://${ext}/popup.html` }, autoPopup);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 320, height: 430, deviceScaleFactor: 2, mobile: false }, autoPopup);
  await sleep(700);
  const flip = () => evaluate(autoPopup, `document.getElementById('aiAuto').click()`);
  const forgetAi = () => cache(`await db.clear('memory');self.routed=[]`);
  await cache(`await db.clear('ocr')`); // drop the empty results planted by the Retry check
  assert.match(await evaluate(autoPopup, `return document.getElementById('limitRows').innerText`), /44 of 50 left[^]*Not set/);
  await forgetAi(); await flip(); await sleep(600); await shot(autoPopup, 'popup-ai.png');
  await sleep(7000); await shot(page, 'page-auto-ai.png');
  assert.equal(await evaluate(off, `return routed.length`), 2, 'only the two images in view');
  const auto = await onPage();
  assert.ok(auto.split('Translated by AI').length === 3 && !auto.includes('AI translate page'), auto);
  await flip(); await forgetAi(); await sleep(1200);
  assert.equal(await evaluate(off, `return routed.length`), 0, 'nothing is sent once it is off');
  await evaluate(off, `self.works=fetch;self.failed=0;self.fetch=async(u,o)=>{if(!String(u).includes('openrouter.ai'))return works(u,o);failed++;return Response.json({error:{message:'Daily limit reached.'}},{status:429})}`);
  await flip(); await sleep(2500); await shot(page, 'page-auto-paused.png');
  assert.equal(await evaluate(off, `return failed`), 1, 'no more calls after a failure');
  assert.match(await onPage(), /Daily limit reached\. Automatic AI translation is paused/);
  assert.match(await onPage(), /AI translate page/, 'the button is back once automatic translation is paused');
  await flip(); await evaluate(off, `self.fetch=works`); await cdp('Target.closeTarget', { targetId: autoId });

  // Long image from another origin whose host requires a Referer
  fs.mkdirSync(path.join(root, 'test/out'), { recursive: true });
  fs.writeFileSync(path.join(root, 'test/out/tall.png'), Buffer.from((await evaluate(page, `return stack(['zh','zhv','zh'])`)).split(',')[1], 'base64'));
  const tallPage = await open('http://localhost:8765/test/sample.html?p=zh&tall=' + encodeURIComponent('http://127.0.0.1:8765/test/out/tall.png'));
  await sleep(800);
  const tab2 = await evaluate(sw, `return (await chrome.tabs.query({})).find(t=>t.url?.includes('tall=')).id`);
  await call('toggle', { tabId: tab2 });
  await settle(tab2, 1);
  const tall = await evaluate(ui, `const o=await indexedDB.databases();return new Promise(ok=>{const r=indexedDB.open('raw-manga');r.onsuccess=()=>{const q=r.result.transaction('ocr').objectStore('ocr').getAll();q.onsuccess=()=>ok(q.result.find(x=>x.height>3000)?.regions.map(x=>x.text))}})`);
  console.log('long image:', tall.length, 'bubbles', tall.join(' | '));
  assert.equal(tall.length, 12);
  await front('tall='); await evaluate(tallPage, `scrollTo(0,900)`); await sleep(400); await shot(tallPage, 'page-tall.png');
  console.log('JS errors:', logs.length ? logs : 'none');
} finally { clearTimeout(limit); await close(); }
process.exit(0);
