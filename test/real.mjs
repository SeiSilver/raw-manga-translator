// Translates a real image with Chrome's real language pack (downloads the pack into a temporary profile).
// Usage: node test/real.mjs /test/out/page.webp ja [en] [screenshot folder]. Needs node test/server.mjs running.
import { attach, cdp, close, evaluate, loadExtension, logs, open, saveTo, shot, sleep } from './chrome.mjs';
const [, , image, lang = 'ja', target = 'en', dir] = process.argv;
saveTo(dir);
const limit = setTimeout(() => { console.error('Over 170 seconds'); close().then(() => process.exit(1)); }, 170000);
try {
  const { ext, sw } = await loadExtension();
  const ui = await open(`chrome-extension://${ext}/options.html`);
  await sleep(800);
  await evaluate(sw, `await chrome.storage.local.set({target:'${target}'})`);
  const t0 = Date.now();
  const made = await evaluate(ui, `try{const t=await Translator.create({sourceLanguage:'${lang}',targetLanguage:'${target}'});t.destroy();return 'ok'}catch(e){return e.name+': '+e.message}`, true);
  console.log('pack download:', made, Date.now() - t0, 'ms');
  const page = await open('http://localhost:8765/test/sample.html?p=zh&tall=' + encodeURIComponent(image));
  await cdp('Emulation.setDeviceMetricsOverride', { width: 760, height: 1100, deviceScaleFactor: 1.5, mobile: false }, page);
  await sleep(800);
  const tab = await evaluate(sw, `return (await chrome.tabs.query({})).find(t=>t.url?.includes('tall=')).id`);
  await evaluate(ui, `const r=await chrome.runtime.sendMessage({to:'sw',type:'toggle',tabId:${tab}});if(r.error)throw new Error(r.error)`);
  let st; const t1 = Date.now();
  do { await sleep(300); st = await evaluate(sw, `return chrome.tabs.sendMessage(${tab},{type:'state'},{frameId:0})`); } while (!st.done && !/no language pack|error|block|could not|unsupported/i.test(st.error ?? '') && Date.now() - t1 < 40000);
  console.log('page translation:', JSON.stringify(st), Date.now() - t1, 'ms');
  const off = await attach((t) => t.url.endsWith('offscreen.html'));
  console.log((await evaluate(off, `const db=await import('./lib/db.js');const o=await new Promise(ok=>{const r=indexedDB.open('raw-manga');r.onsuccess=()=>{const q=r.result.transaction('ocr').objectStore('ocr').getAll();q.onsuccess=()=>ok(q.result)}});const {translate}=await import('./lib/translate.js');const out=[];for(const p of o)for(const x of p.regions){const v=await translate(x.text,p.lang,{target:'${target}'});out.push(x.text+'\\n   => ['+v.engine+'] '+v.text+(v.detail??''))}return out`)).join('\n'));
  await cdp('Target.activateTarget', { targetId: (await cdp('Target.getTargets')).targetInfos.find((t) => t.url.includes('tall=')).targetId });
  await evaluate(page, `document.querySelector('h1').remove()`); await sleep(1200); await shot(page, 'real.png');
  console.log('JS errors:', logs.length ? logs : 'none');
} finally { clearTimeout(limit); await close(); }
process.exit(0);
