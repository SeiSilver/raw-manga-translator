import { drawLimits, isFree, keyInfo, limitRows, routerModels } from './lib/router.js';
import * as db from './lib/db.js';
import { LANGS, fillTargets, getSettings, namesKey } from './lib/settings.js';
import { parsePairs } from './lib/text.js';
const $ = (id) => document.getElementById(id);
const ask = (type, data) => chrome.runtime.sendMessage({ to: 'sw', type, ...data });
const n = (x) => x.toLocaleString('en');

const s = await getSettings();
fillTargets($('target'), s.target);

function packLine(lang, target) {
  const line = document.createElement('div'); line.className = 'pack';
  const name = document.createElement('span'), msg = document.createElement('span'), btn = document.createElement('button');
  name.textContent = LANGS[lang]; btn.textContent = 'Download'; btn.hidden = true; msg.className = 'dim'; msg.setAttribute('role', 'status');
  line.append(name, msg, btn);
  const opts = { sourceLanguage: lang, targetLanguage: target };
  const check = async () => {
    const state = 'Translator' in self ? await Translator.availability(opts) : 'unavailable';
    btn.hidden = state === 'available' || state === 'unavailable';
    msg.className = state === 'available' ? 'ok' : 'dim';
    msg.textContent = state === 'available' ? 'Ready' : state === 'unavailable' ? 'Chrome does not support this pair' : '';
  };
  btn.onclick = async () => {
    btn.disabled = true; msg.className = 'dim'; msg.textContent = 'Downloading…';
    try {
      (await Translator.create({ ...opts, monitor: (m) => m.addEventListener('downloadprogress', (e) => { msg.textContent = `Downloading ${Math.round(e.loaded * 100)}%`; }) })).destroy();
      await check();
    } catch (e) { msg.className = 'bad'; msg.textContent = `Download failed: ${e.message}`; } finally { btn.disabled = false; }
  };
  check();
  return line;
}
async function showTarget() {
  const target = $('target').value;
  $('packs').replaceChildren(...Object.keys(LANGS).filter((l) => l !== target).map((l) => packLine(l, target)));
  $('namesMsg').textContent = '';
  $('names').value = (await db.get('kv', namesKey(target))) ?? '';
}
$('target').onchange = async () => { await chrome.storage.local.set({ target: $('target').value }); await showTarget(); };
await showTarget();

const phrasesInfo = async () => { const c = Object.keys(parsePairs(await db.get('kv', 'phrases'))).length; $('phrasesMsg').textContent = c ? `Using ${n(c)} entries.` : 'No dictionary imported.'; $('clearPhrases').hidden = !c; };
const stats = async () => { $('stats').textContent = `Images read: ${n(await db.size('ocr'))}. Machine-translated lines: ${n(await db.size('mt'))}. Lines edited by you or translated by AI: ${n(await db.size('memory'))}.`; };

$('saveNames').onclick = async () => { await db.put('kv', namesKey($('target').value), $('names').value); await ask('reload'); $('namesMsg').textContent = `Saved. Names: ${n(Object.keys(parsePairs($('names').value)).length)}.`; };
$('phrases').onchange = async (e) => {
  const file = e.target.files[0]; if (!file) return;
  const text = await file.text();
  if (!Object.keys(parsePairs(text)).length || text.includes('\ufffd')) { $('phrasesMsg').textContent = 'The file is not in word=meaning format, or is not UTF-8.'; return; }
  await db.put('kv', 'phrases', text); await ask('reload'); phrasesInfo();
};
$('clearPhrases').onclick = async () => { await db.del('kv', 'phrases'); await ask('reload'); phrasesInfo(); };
$('clearCache').onclick = async () => { await db.clear('ocr'); await db.clear('mt'); stats(); };

$('orKey').value = s.orKey;
$('orModel').add(new Option(s.orModel, s.orModel));
// OpenRouter's public model list, loaded only for people who use it: with a key, or once they touch the form. "AI translate page" needs structured output.
let models;
const canSkip = new Set();
let fastFree = [];
async function loadModels() {
  if (models) return;
  $('orInfo').textContent = 'Loading the model list…';
  try {
    const { list, canSkip: skip, fastFree: fast } = await routerModels();
    fastFree = fast; for (const id of skip) canSkip.add(id);
    const price = (v) => `$${Number((v * 1e6).toFixed(3))}`;
    const group = (label, items) => { const g = document.createElement('optgroup'); g.label = label; g.append(...items); return g; };
    const option = (m) => new Option(m.name, m.id);
    const auto = list.find((m) => m.id === 'openrouter/free');
    models = new Map(list.map((m) => [m.id, isFree(m) ? 'Free. OpenRouter limits how many free requests you can make per day.' + (m === auto ? ' A quick free model is used when there is one.' : '')
      : m.pricing.prompt < 0 ? 'Price depends on the model OpenRouter picks.' : `${price(m.pricing.prompt)} in, ${price(m.pricing.completion)} out per 1M tokens.`]));
    await chrome.storage.local.set({ orCanSkip: canSkip.has(s.orModel), orFast: fastFree, orChecked: Date.now() });
    const chosen = $('orModel').value;
    $('orModel').replaceChildren(
      group('Free', [...(auto ? [new Option('Any free model (automatic)', auto.id)] : []), ...list.filter((m) => isFree(m) && m !== auto).map(option)]),
      group('Paid', list.filter((m) => !isFree(m)).map(option)));
    // A saved model that is no longer offered stays visible until another one is picked
    if (!models.has(chosen)) $('orModel').prepend(new Option(`${chosen} (unavailable)`, chosen));
    $('orModel').value = chosen;
  } catch { models = null; }
  modelInfo();
}
const modelInfo = () => {
  const id = $('orModel').value;
  $('orInfo').textContent = !models ? 'Could not load the model list. Check your connection and open Settings again.' : models.get(id) ?? 'This model is no longer available. Pick another one.';
  thinkInfo();
};
// Only some models can answer without thinking
const thinkInfo = () => {
  const id = $('orModel').value, skip = canSkip.has(id) || (id === 'openrouter/free' && fastFree.length > 0);
  $('aiThink').disabled = !skip;
  $('thinkInfo').textContent = skip || !models ? '' : 'This model always decides for itself how much to think, so it can be slower.';
};
$('orModel').onchange = modelInfo;
$('aiThink').checked = s.aiThink;
$('orInfo').textContent = 'Free models are used by default. The full list loads when you click here.';
$('orForm').addEventListener('focusin', loadModels);
thinkInfo();
if (s.orKey) loadModels();
// Free requests left today and the spending limit of the saved key
let asked = 0;
async function showLimits() {
  const { orKey } = await getSettings(), turn = ++asked;
  $('limits').hidden = !orKey;
  if (!orKey) return;
  $('limitMsg').className = 'dim'; $('limitMsg').textContent = 'Checking…'; $('checkLimits').disabled = true;
  let rows = [], problem = '';
  try { rows = limitRows(await keyInfo(orKey)); } catch (e) { problem = e.message; }
  if (turn !== asked) return; // a newer check is running
  drawLimits($('limitRows'), rows);
  $('limitMsg').className = problem ? 'bad' : 'dim'; $('limitMsg').textContent = problem; $('checkLimits').disabled = false;
}
$('checkLimits').onclick = showLimits;
showLimits();
$('saveAi').onclick = async () => {
  const v = { orKey: $('orKey').value.trim(), orModel: $('orModel').value };
  const problem = /^sk-ant-/.test(v.orKey) ? 'This is not an OpenRouter key. OpenRouter keys start with sk-or-.'
    : models && !models.has(v.orModel) ? 'Pick a model from the list.' : '';
  $('aiMsg').className = problem ? 'bad' : 'dim';
  if (!problem) await chrome.storage.local.set({ ...v, aiThink: $('aiThink').checked, ...(models && { orCanSkip: canSkip.has(v.orModel) }) });
  $('aiMsg').textContent = problem || 'Saved.';
  if (!problem) showLimits();
};
phrasesInfo(); stats();
