import { analyze } from './lib/ocr.js';
import { aiTranslate, aiTranslatePage } from './lib/ai.js';
import * as db from './lib/db.js';
import { namesKey } from './lib/settings.js';
import { forget, loadNames, reload, remember, rememberAi, translate } from './lib/translate.js';

const OCR_VERSION = 4;
let queue = Promise.resolve();
// OCR one image at a time so it does not take the whole CPU
const serial = (fn) => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };

// Chrome sends even SameSite cookies with an extension's requests. With cookies, never follow a redirect: the page could
// point it at another site where the user is signed in. A redirected image is loaded again without cookies.
async function download(url, credentials, cache) {
  if (credentials === 'include') try { return await fetch(url, { credentials, cache, redirect: 'error' }); } catch { /* redirected */ }
  return fetch(url, { credentials: 'omit', cache });
}

// fresh: download the image and read it again instead of using the caches
async function readImage({ url, credentials }, lang, fresh) {
  const res = await download(url, credentials, fresh ? 'reload' : 'default');
  if (!res.ok) throw new Error(`Could not load the image (${res.status})`);
  const bytes = await res.arrayBuffer();
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const key = `${OCR_VERSION}|${lang}|${hash}`;
  const hit = !fresh && (await db.get('ocr', key));
  if (hit) return { ...hit, id: hash };
  return serial(async () => {
    const bitmap = await createImageBitmap(new Blob([bytes], { type: res.headers.get('content-type') ?? '' }));
    try {
      const result = await analyze(bitmap, lang);
      await db.put('ocr', key, result);
      return { ...result, id: hash };
    } finally { bitmap.close(); }
  });
}

const logTo = (job) => (text) => { chrome.runtime.sendMessage({ to: 'sw', type: 'aiLog', job, text }).catch(() => {}); };

const handlers = {
  async image({ image, fresh, settings }) {
    const page = await readImage(image, settings.lang, fresh);
    const regions = [];
    for (const r of page.regions) {
      const { text, engine } = await translate(r.text, page.lang, { ...settings, fresh });
      regions.push({ ...r, result: text, engine });
    }
    return { ...page, regions, target: settings.target };
  },
  text: ({ text, lang, engine, settings }) => translate(text, lang, { ...settings, engine }),
  remember: ({ text, lang, target, result }) => remember(lang, target, text, result).then(() => true),
  forget: ({ text, lang, target, site }) => forget(lang, target, text, site).then(() => true),
  async addName({ source, name, target }) {
    const old = (await db.get('kv', namesKey(target))) ?? '';
    await db.put('kv', namesKey(target), `${old.trimEnd()}\n${source}=${name}\n`.trimStart());
    reload();
    return true;
  },
  async ai({ text, lang, target, context, job, site, settings }) {
    const out = await aiTranslate({ text, lang, target, context, names: await loadNames(target) }, settings, logTo(job));
    await forget(lang, target, text); // asked for on this line, so it replaces an edit
    await rememberAi(site, lang, target, text, out);
    return { text: out, engine: 'ai' };
  },
  async aiPage({ regions, lang, target, job, site, settings }) {
    const saved = [];
    try {
      return await aiTranslatePage({ regions, lang, target, names: await loadNames(target) }, settings, (index, text) => {
        // Lines edited by the user only serve as context and are never overwritten
        if (regions[index].keep) return;
        saved.push(rememberAi(site, lang, target, regions[index].text, text));
        chrome.runtime.sendMessage({ to: 'sw', type: 'aiLine', job, index, text }).catch(() => {});
      }, logTo(job));
    } finally { await Promise.all(saved); }
  },
  reload: async () => { reload(); return true; },
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  // Only the extension's own pages and service worker, never a content script: sw.js checks what those ask for
  if (msg.to !== 'offscreen' || sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(''))) return;
  Promise.resolve(handlers[msg.type](msg)).then((value) => reply({ value }), (e) => reply({ error: String(e?.message ?? e) }));
  return true;
});
