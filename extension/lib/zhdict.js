// Chinese -> Vietnamese by dictionary: split into the fewest words, then a few reordering rules.
const PUNCT = { '，': ',', '。': '.', '！': '!', '？': '?', '：': ':', '；': ';', '、': ',', '（': '(', '）': ')', '“': '"', '”': '"', '「': '"', '」': '"', '『': '"', '』': '"', '《': '"', '》': '"', '…': '...', '～': '~', '—': '-' };
const PRONOUN = new Set(['我', '你', '您', '他', '她', '它', '我们', '咱们', '你们', '他们', '她们', '它们', '自己', '大家', '谁', '别人', '人类']);
const DEMO = { 这: 'này', 那: 'kia', 这个: 'này', 那个: 'kia', 这种: 'loại', 那种: 'loại' };
const NOT_NOUN = new Set(['是', '不', '不是', '就', '就是', '都', '也', '还', '还是', '才', '要', '会', '能', '可以', '怎么', '什么', '有', '没有', '在', '的', '了', '吗', '么', '真', '真是', '太', '很', '对', '让', '到底', '可', '一定', '只是', '样']);
const SURNAME = /^(欧阳|上官|司徒|慕容|诸葛|司马|东方|南宫|[萧秦李苏张王刘赵黄周吴徐孙胡朱何郭罗梁宋郑谢韩唐冯董程曹袁邓许傅沈彭吕卢蒋蔡贾丁魏薛阎余潘杜戴夏钟汪姜范姚谭廖邹熊陆郝孔崔邱江顾侯邵孟楚凌林叶陈杨])[\u3400-\u9fff]{1,2}$/;
const HAN = /[\u3400-\u9fff]/;
const MAX = 12;

export class ZhDict {
  // layers: word tables in priority order; names are among them but flagged
  constructor(base, { names = {}, phrases = {} } = {}) {
    this.base = base;
    const norm = (o) => new Map(Object.entries(o).map(([k, v]) => [this.simplify(k), v]));
    this.names = norm(names);
    this.phrases = norm(phrases);
    this.core = new Map(Object.entries(base.core));
  }

  simplify(s) { return [...s].map((c) => this.base.t2s[c] ?? c).join(''); }

  lookup(w) {
    if (this.names.has(w)) return { vi: this.names.get(w), name: true, cost: 0.5 };
    if (this.phrases.has(w)) return { vi: this.phrases.get(w).split(/[/|]/)[0], cost: 0.9 };
    if (this.core.has(w)) return { vi: this.core.get(w), cost: 0.95 };
    if (Object.hasOwn(this.base.dict, w)) return { vi: this.base.dict[w], cost: w.length > 1 ? 1 : 1.2 };
    return null;
  }

  segment(text) {
    const n = text.length, best = Array(n + 1).fill(null);
    best[n] = { cost: 0 };
    for (let i = n - 1; i >= 0; i--) {
      const hv = this.base.hanviet[text[i]];
      best[i] = { cost: 2 + best[i + 1].cost, next: i + 1, tok: { zh: text[i], vi: hv ?? text[i], unknown: true } };
      for (let len = 1; len <= Math.min(MAX, n - i); len++) {
        const zh = text.slice(i, i + len), hit = this.lookup(zh);
        if (!hit) continue;
        const cost = hit.cost + best[i + len].cost;
        if (cost <= best[i].cost) best[i] = { cost, next: i + len, tok: { zh, ...hit } };
      }
    }
    const out = [];
    for (let i = 0; i < n; i = best[i].next) out.push(best[i].tok);
    return out;
  }

  clause(text) {
    // The clause is just a full name ("林凡，...") -> Sino-Vietnamese reading
    if (SURNAME.test(text) && !this.lookup(text) && [...text].every((c) => this.base.hanviet[c]) && !/[的了是不吗我你他她]/.test(text))
      return [...text].map((c) => this.base.hanviet[c]).map((v) => v[0].toUpperCase() + v.slice(1)).join(' ');
    let t = this.segment(text);
    // A run of unknown characters is usually a name -> capitalised Sino-Vietnamese
    t = t.reduce((a, x) => {
      const p = a.at(-1);
      if (x.unknown && p?.unknown && p.run) { p.vi += ` ${x.vi}`; p.zh += x.zh; } else a.push(x.unknown ? { ...x, run: true } : { ...x });
      return a;
    }, []);
    for (const x of t) if (x.unknown && x.zh.length > 1) x.vi = x.vi.replace(/(^| )(\p{L})/gu, (m, a, b) => a + b.toUpperCase());

    const ends = t.at(-1);
    if (ends?.zh === '了' && t.length > 1) {
      const i = t.findIndex((x) => x.zh === '太');
      if (i >= 0) { const [tai] = t.splice(i, 1); t.pop(); t.push({ ...tai, vi: 'quá' }); }
      else ends.vi = 'rồi';
    } else if (ends?.zh === '吗' && t.length > 1) ends.vi = 'sao';

    // Noun + 这/那: 这个人 -> người này
    for (let i = 0; i < t.length - 1; i++) {
      const d = DEMO[t[i].zh], noun = t[i + 1];
      if (!d || !noun.vi || NOT_NOUN.has(noun.zh) || PRONOUN.has(noun.zh)) continue;
      const kind = t[i].zh.endsWith('种');
      const word = t[i].zh.startsWith('这') ? 'này' : 'kia';
      t.splice(i, 2, { zh: t[i].zh + noun.zh, vi: `${kind ? 'loại ' : ''}${noun.vi} ${word}` });
    }
    // A 的 B -> B của A (pronouns, names) or B A (adjectives)
    for (let i = 1; i < t.length - 1; i++) {
      if (t[i].zh !== '的') continue;
      const a = t[i - 1], b = t[i + 1];
      if (!a.vi || !b.vi || NOT_NOUN.has(b.zh)) continue;
      const own = a.name || PRONOUN.has(a.zh) || a.unknown;
      t.splice(i - 1, 3, { zh: a.zh + '的' + b.zh, vi: `${b.vi}${own ? ' của' : ''} ${a.vi}` });
      i--;
    }
    return t.map((x) => x.vi).filter(Boolean).join(' ');
  }

  translate(source) {
    const text = this.simplify(source.replace(/\s+/g, '')).replace(/[，。！？：；、（）“”「」『』《》…～—]/g, (c) => PUNCT[c]).replace(/\.{4,}/g, '...');
    const parts = text.match(/[\u3400-\u9fff]+|[^\u3400-\u9fff]+/g) ?? [];
    let out = '';
    for (const p of parts) {
      const s = HAN.test(p) ? this.clause(p) : p;
      if (!s) continue;
      const glue = !out || /^[,.!?:;)~"]/.test(s) || /[("]$/.test(out);
      out += glue ? s : ` ${s}`;
      if (/^[,.!?:;]/.test(s)) out = out.replace(/\s+([,.!?:;]+)$/, '$1');
    }
    return out.replace(/\s+/g, ' ').trim().replace(/(^|[.!?]\s+)(["(]?)(\p{Ll})/gu, (m, a, b, c) => a + b + c.toUpperCase());
  }
}
