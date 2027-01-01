// CVDICT is an explanatory dictionary; keep one short, usable meaning per entry.
const SKIP = /^(biến thể|xem |dùng trong|dùng cho|cũng đọc|cũng viết|viết tắt|lượng từ|trợ từ|CL:|bộ thủ|phiên âm)/i;

export function cleanGloss(senses) {
  for (const sense of senses) {
    let s = sense.replace(/\([^()]*\)/g, ' ').replace(/\([^()]*\)/g, ' ').replace(/\[[^\]]*\]/g, '');
    if (/[()|{}~]/.test(s)) continue;
    s = s.trim();
    if (!s || SKIP.test(s)) continue;
    s = s.split(/[;:,]/)[0].replace(/[?!.…]+$/, '').replace(/^["“]|["”]$/g, '').replace(/\s+/g, ' ').trim();
    if (s && s.length <= 48 && !/[\u3400-\u9fff]/.test(s)) return s.replace(/-$/, '');
  }
  return '';
}

export function parsePairs(text) {
  const map = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\uFEFF/, '');
    if (!line.trim() || line.startsWith('#') || line.startsWith('//')) continue;
    const i = line.indexOf('=');
    if (i > 0) map[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return map;
}

export function buildZhData({ cvdict, readings, core, names }) {
  const entries = new Map();
  const votes = new Map();
  const asSimp = new Map();
  for (const line of cvdict.split(/\r?\n/)) {
    const m = /^(\S+) (\S+) \[([^\]]*)\] \/(.*)\/\s*$/.exec(line);
    if (!m) continue;
    const [, trad, simp, pinyin, body] = m;
    const t = [...trad], s = [...simp];
    if (t.length === s.length) {
      t.forEach((c, i) => {
        if (!votes.has(c)) votes.set(c, new Map());
        votes.get(c).set(s[i], (votes.get(c).get(s[i]) || 0) + 1);
        asSimp.set(s[i], (asSimp.get(s[i]) || 0) + 1);
      });
    }
    if (!/[\u3400-\u9fff]/.test(simp)) continue;
    const gloss = cleanGloss(body.split('/'));
    if (!gloss) continue;
    const proper = /^[A-Z]/.test(pinyin);
    const old = entries.get(simp);
    // Prefer ordinary meanings over "surname X"/place names
    if (!old || (old.proper && !proper)) entries.set(simp, { gloss, proper });
  }

  const t2s = {};
  for (const [c, v] of votes) {
    const best = [...v].sort((a, b) => b[1] - a[1])[0][0];
    const asTrad = [...v.values()].reduce((a, b) => a + b, 0);
    // 么, 干, 后... are already common simplified characters, so keep them
    if (best !== c && asTrad > (asSimp.get(c) || 0)) t2s[c] = best;
  }

  const hanviet = {};
  for (const line of readings.split('\n')) {
    const [cp, prop, value] = line.split('\t');
    if (prop !== 'kVietnamese' || !cp.startsWith('U+')) continue;
    const c = String.fromCodePoint(parseInt(cp.slice(2), 16));
    hanviet[c] = value.trim().split(/\s+/)[0].normalize('NFC');
  }
  for (const [t, s] of Object.entries(t2s)) if (hanviet[t]) hanviet[s] = hanviet[t];
  Object.assign(hanviet, parsePairs(names.normalize('NFC')));

  const dict = {};
  // "中的" (on target), "把门" (guard a door)... are almost always wrong splits in dialogue
  const isNoise = (k) => k.length === 2 && (k.endsWith('的') || k.startsWith('把') || k.startsWith('的'));
  for (const [k, v] of entries) if (!isNoise(k)) dict[k] = v.gloss.normalize('NFC');
  return { dict, core: parsePairs(core.normalize('NFC')), t2s, hanviet };
}
