export const DEFAULTS = {
  lang: 'auto', // source language
  target: 'en', // target language
  zhEngine: 'dict', // only for Chinese -> Vietnamese: 'dict' | 'chrome'
  sites: [], // origins to translate automatically
  aiAuto: false, // translate each image with AI as it comes into view
  aiThink: false, // let models think before answering when they can skip it
  orKey: '',
  orModel: 'openrouter/free', // OpenRouter picks an available free model
  orCanSkip: false, // whether orModel can answer without thinking
  orFast: [], // free models that can, used in place of openrouter/free
  orChecked: 0, // when orCanSkip and orFast were last looked up
};
export const getSettings = () => chrome.storage.local.get(DEFAULTS);
export const LANGS = { zh: 'Chinese', ja: 'Japanese', ko: 'Korean', en: 'English' };
// Target languages supported by Chrome's translator
export const TARGETS = {
  en: 'English', vi: 'Vietnamese', zh: 'Chinese (Simplified)', 'zh-Hant': 'Chinese (Traditional)', ja: 'Japanese', ko: 'Korean',
  id: 'Indonesian', th: 'Thai', fr: 'French', de: 'German', es: 'Spanish', pt: 'Portuguese', it: 'Italian', ru: 'Russian', ar: 'Arabic', hi: 'Hindi',
};
// Names are stored per target language
export const namesKey = (target) => (target === 'vi' ? 'names' : `names:${target}`);
export function fillTargets(select, value) {
  for (const [k, v] of Object.entries(TARGETS)) select.add(new Option(v, k, false, k === value));
}
