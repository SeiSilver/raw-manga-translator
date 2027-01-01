export function parsePairs(text) {
  const map = Object.create(null);
  for (const raw of (text || '').split(/\r?\n/)) {
    const line = raw.replace(/^\uFEFF/, '');
    if (!line.trim() || line.startsWith('#') || line.startsWith('//')) continue;
    const i = line.indexOf('=');
    if (i > 0 && line.slice(i + 1).trim()) map[line.slice(0, i).trim()] = line.slice(i + 1).trim().normalize('NFC');
  }
  return map;
}

// Replace names with their translation before machine translation, longest first
export function applyNames(text, names, lang) {
  for (const k of Object.keys(names).sort((a, b) => b.length - a.length)) {
    if (!/[A-Za-z]/.test(k)) text = text.split(k).join(lang === 'ko' ? names[k] : ` ${names[k]} `);
    else text = text.replace(new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), () => names[k]);
  }
  return text.replace(/\s+/g, ' ').trim();
}

// All-caps English comics translate worse, so restore normal case
export function normalizeEnglish(text) {
  // OCR often glues I to the next word: IWILL -> I WILL
  text = text.replace(/\bI(?=(?:will|am|was|have|can|know|think|want|need|love|don't|can't|won't|didn't)\b)/gi, (m, i, all) => (all[i] === 'I' ? 'I ' : m));
  const letters = text.replace(/[^A-Za-z]/g, '');
  const upper = text.replace(/[^A-Z]/g, '').length;
  if (letters.length < 2 || upper < letters.length * 0.7) return text;
  return text.toLowerCase().replace(/(^|[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\bi\b/g, 'I');
}
