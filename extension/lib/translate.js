// Order: your edits -> AI lines saved on this site -> dictionary (Chinese -> Vietnamese only) -> Chrome's offline translator. Never calls AI on its own.
import * as db from './db.js';
import { namesKey } from './settings.js';
import { ZhDict } from './zhdict.js';
import { applyNames, normalizeEnglish, parsePairs } from './text.js';

let zhTable, nameTables = {};
const translators = {};

export function reload() { zhTable = null; nameTables = {}; }

export const loadNames = (target) => (nameTables[target] ??= db.get('kv', namesKey(target)).then(parsePairs));
const loadZh = () => (zhTable ??= (async () => {
  const [base, names, phrases] = await Promise.all([
    fetch(new URL('../assets/zh.json', import.meta.url)).then((r) => r.json()), loadNames('vi'), db.get('kv', 'phrases'),
  ]);
  return new ZhDict(base, { names, phrases: parsePairs(phrases) });
})().catch((e) => { zhTable = null; throw e; }));

const pair = (lang, target) => (target === 'vi' ? lang : `${lang}>${target}`);
const memoryKey = (lang, target, text) => `${pair(lang, target)}|${text.replace(/\s+/g, ' ').trim()}`;
// The text on a page can talk an AI into a wrong translation, so AI lines are only used again on the site they came from
const aiKey = (site, ...line) => `@${site}|${memoryKey(...line)}`;
export const remember = (lang, target, source, text) => db.put('memory', memoryKey(lang, target, source), { text, engine: 'manual' });
export const rememberAi = (site, lang, target, source, text) => db.put('memory', aiKey(site, lang, target, source), { text, engine: 'ai' });
// Forgets your edit; with a site, also the AI line saved there
export const forget = (lang, target, source, site) => Promise.all([db.del('memory', memoryKey(lang, target, source)), site && db.del('memory', aiKey(site, lang, target, source))]);

async function chromeTranslate(text, lang, target) {
  if (!('Translator' in self)) throw new Error('unavailable');
  const id = pair(lang, target);
  translators[id] ??= Translator.create({ sourceLanguage: lang, targetLanguage: target });
  try {
    return (await (await translators[id]).translate(text)).normalize('NFC');
  } catch (e) { delete translators[id]; throw e; }
}

export async function translate(source, lang, { target = 'en', zhEngine = 'dict', engine, fresh, site } = {}) {
  if (lang === target) return { text: '', engine: 'same' };
  const saved = !engine && ((await db.get('memory', memoryKey(lang, target, source))) ?? (site && (await db.get('memory', aiKey(site, lang, target, source)))));
  if (saved) return saved;
  const hasDict = lang === 'zh' && target === 'vi';
  const byDict = async () => ({ text: (await loadZh()).translate(source), engine: 'dict' });
  if (hasDict && (engine ?? zhEngine) === 'dict') return byDict();

  const input = applyNames(lang === 'en' ? normalizeEnglish(source) : source, await loadNames(target), lang);
  const key = `${pair(lang, target)}|${input}`;
  const cached = !fresh && (await db.get('mt', key));
  if (cached) return { text: cached, engine: 'chrome' };
  try {
    const text = await chromeTranslate(input, lang, target);
    await db.put('mt', key, text);
    return { text, engine: 'chrome' };
  } catch (e) {
    if (hasDict) return { ...(await byDict()), error: 'pack' };
    return { text: '', engine: 'none', error: 'pack', detail: String(e?.message ?? e) };
  }
}
