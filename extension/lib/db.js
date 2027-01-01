// kv: word lists entered by the user; memory: user edits and AI translations; mt: machine translation cache; ocr: OCR cache by image hash
const STORES = ['kv', 'memory', 'mt', 'ocr'];
let opening;
const open = () => (opening ??= new Promise((ok, fail) => {
  const r = indexedDB.open('raw-manga', 1);
  r.onupgradeneeded = () => STORES.forEach((s) => r.result.createObjectStore(s));
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { opening = null; fail(r.error); };
}));
async function run(store, mode, fn) {
  const db = await open();
  return new Promise((ok, fail) => {
    const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
    tx.oncomplete = () => ok(req.result);
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}
export const get = (s, k) => run(s, 'readonly', (o) => o.get(k));
export const put = (s, k, v) => run(s, 'readwrite', (o) => o.put(v, k));
export const del = (s, k) => run(s, 'readwrite', (o) => o.delete(k));
export const clear = (s) => run(s, 'readwrite', (o) => o.clear());
export const size = (s) => run(s, 'readonly', (o) => o.count());
