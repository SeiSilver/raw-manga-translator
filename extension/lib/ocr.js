// Speech bubble detection and text recognition, entirely on the device with onnxruntime-web (WASM).
import * as ort from '../vendor/ort.wasm.min.mjs';

const asset = (p) => new URL(`../assets/${p}`, import.meta.url).href;
ort.env.wasm.wasmPaths = new URL('../vendor/', import.meta.url).href;
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, navigator.hardwareConcurrency >> 1)) : 1;
ort.env.logLevel = 'error';

const HANGUL = /[\uac00-\ud7a3]/g;
const KANA = /[\u3041-\u30fa]/g;
const HAN = /[\u3400-\u9fff]/g;
const LATIN = /[A-Za-z]/g;
const count = (s, re) => (s.match(re) || []).length;

const sessions = {};
const session = (name) => (sessions[name] ??= ort.InferenceSession.create(asset(`${name}.onnx`), { executionProviders: ['wasm'], logSeverityLevel: 3 })
  .catch((e) => { delete sessions[name]; throw e; }));
const dicts = {};
const charDict = (name) => (dicts[name] ??= fetch(asset(`${name}.json`)).then((r) => r.json()).then((d) => ['', ...d, ' ']));

function pixels(source, sx, sy, sw, sh, dw, dh) {
  const canvas = new OffscreenCanvas(dw, dh);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, dw, dh);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, dw, dh);
  return ctx.getImageData(0, 0, dw, dh).data;
}

// RGBA -> CHW. PP-OCR takes BGR, the bubble model takes RGB.
function toTensor(data, w, h, { mean, std, bgr }, padW = w) {
  const out = new Float32Array(3 * h * padW);
  for (let c = 0; c < 3; c++) {
    const src = bgr ? 2 - c : c;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        out[c * h * padW + y * padW + x] = (data[(y * w + x) * 4 + src] / 255 - mean[c]) / std[c];
  }
  return new ort.Tensor('float32', out, [1, 3, h, padW]);
}
const PLAIN = { mean: [0, 0, 0], std: [1, 1, 1], bgr: false };
const DET = { mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225], bgr: true };
const REC = { mean: [0.5, 0.5, 0.5], std: [0.5, 0.5, 0.5], bgr: true };

const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const inter = (a, b) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);

// Merge duplicate boxes (long images are cut into overlapping tiles)
export function mergeBoxes(items, threshold = 0.6) {
  const out = [];
  for (const it of [...items].sort((a, b) => b.score - a.score)) {
    const hit = out.find((o) => o.label === it.label && inter(o.box, it.box) > threshold * Math.min(area(o.box), area(it.box)));
    if (!hit) out.push({ ...it, box: [...it.box] });
    else if (hit.tile !== it.tile)
      hit.box = [Math.min(hit.box[0], it.box[0]), Math.min(hit.box[1], it.box[1]), Math.max(hit.box[2], it.box[2]), Math.max(hit.box[3], it.box[3])];
  }
  return out;
}

export function tiles(w, h) {
  if (h <= w * 1.7) return [[0, h]];
  const size = Math.round(w * 1.4), step = Math.round(w * 1.05), out = [];
  for (let y = 0; ; y += step) {
    if (y + size >= h) { out.push([Math.max(0, h - size), h]); return out; }
    out.push([y, y + size]);
  }
}

async function findRegions(bitmap) {
  const { width: W, height: H } = bitmap;
  const s = await session('bubble');
  const found = [];
  for (const [i, [y0, y1]] of tiles(W, H).entries()) {
    const images = toTensor(pixels(bitmap, 0, y0, W, y1 - y0, 640, 640), 640, 640, PLAIN);
    const size = new ort.Tensor('int64', BigInt64Array.from([BigInt(W), BigInt(y1 - y0)]), [1, 2]);
    const r = await s.run({ images, orig_target_sizes: size });
    for (let k = 0; k < r.scores.data.length; k++) {
      const score = r.scores.data[k];
      if (score < 0.35) continue;
      const b = r.boxes.data.slice(k * 4, k * 4 + 4);
      found.push({
        tile: i, score, label: Number(r.labels.data[k]),
        box: [Math.max(0, b[0]), Math.max(0, b[1]) + y0, Math.min(W, b[2]), Math.min(y1 - y0, b[3]) + y0],
      });
    }
  }
  const merged = mergeBoxes(found);
  const bubbles = merged.filter((m) => m.label === 0);
  const texts = mergeBoxes(merged.filter((m) => m.label !== 0).map((m) => ({ ...m, kind: m.label, label: 1 })));
  return texts.map((t) => {
    const bubble = bubbles.filter((b) => inter(b.box, t.box) > 0.7 * area(t.box)).sort((a, b) => area(a.box) - area(b.box))[0];
    return { box: t.box, bubble: bubble?.box ?? null };
  });
}

// DBNet post-processing: connected regions -> rectangles, expanded by unclip_ratio
export function dbBoxes(map, w, h, { thresh = 0.3, boxThresh = 0.5, unclip = 1.5 } = {}) {
  const seen = new Uint8Array(w * h), out = [], stack = [];
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || map[i] <= thresh) continue;
    let x0 = w, y0 = h, x1 = 0, y1 = 0, sum = 0, n = 0;
    stack.push(i); seen[i] = 1;
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p / w) | 0;
      sum += map[p]; n++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
        if (q >= 0 && q < w * h && !seen[q] && map[q] > thresh) { seen[q] = 1; stack.push(q); }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (n < 12 || Math.min(bw, bh) < 3 || sum / n < boxThresh) continue;
    const d = (bw * bh * unclip) / (2 * (bw + bh));
    out.push([Math.max(0, x0 - d), Math.max(0, y0 - d), Math.min(w, x1 + 1 + d), Math.min(h, y1 + 1 + d)]);
  }
  return out;
}

async function findLines(bitmap, box) {
  const pad = 8;
  const x = Math.max(0, box[0] - pad), y = Math.max(0, box[1] - pad);
  const w = Math.min(bitmap.width, box[2] + pad) - x, h = Math.min(bitmap.height, box[3] + pad) - y;
  // Very large lettering makes DBNet merge columns, so normalise by page width
  const scale = Math.min(2.5, Math.max(0.5, 1280 / bitmap.width), 1280 / Math.max(w, h));
  const dw = Math.max(32, Math.round((w * scale) / 32) * 32), dh = Math.max(32, Math.round((h * scale) / 32) * 32);
  const s = await session('det');
  const r = await s.run({ [s.inputNames[0]]: toTensor(pixels(bitmap, x, y, w, h, dw, dh), dw, dh, DET) });
  return dbBoxes(r[s.outputNames[0]].data, dw, dh).map((b) => [x + (b[0] * w) / dw, y + (b[1] * h) / dh, x + (b[2] * w) / dw, y + (b[3] * h) / dh]);
}

// Vertical text: drop furigana (narrow columns), order right -> left. Horizontal text: top -> bottom, left -> right.
export function orderLines(boxes, forced) {
  if (!boxes.length) return { vertical: forced ?? false, lines: [] };
  const W = (b) => b[2] - b[0], H = (b) => b[3] - b[1];
  const tall = boxes.filter((b) => H(b) > W(b) * 1.5).reduce((s, b) => s + area(b), 0);
  const vertical = forced ?? tall > boxes.reduce((s, b) => s + area(b), 0) / 2;
  const thick = vertical ? W : H;
  // Reference thickness = area-weighted median: not skewed by merged columns (thick) or furigana (thin)
  const sorted = [...boxes].sort((p, q) => thick(p) - thick(q));
  let half = boxes.reduce((n, b) => n + area(b), 0) / 2;
  const typical = thick(sorted.find((b) => (half -= area(b)) <= 0) ?? sorted.at(-1));
  const kept = boxes.filter((b) => thick(b) > typical * 0.55);
  const [a0, a1, b0] = vertical ? [0, 2, 1] : [1, 3, 0];
  const mid = (b) => (b[a0] + b[a1]) / 2;
  kept.sort((p, q) => (vertical ? mid(q) - mid(p) : mid(p) - mid(q)));
  const rows = [];
  for (const b of kept) {
    const row = rows.at(-1);
    if (row && Math.abs(mid(row[0]) - mid(b)) < 0.5 * Math.min(thick(row[0]), thick(b))) row.push(b);
    else rows.push([b]);
  }
  return { vertical, lines: rows.flatMap((r) => r.sort((p, q) => p[b0] - q[b0])) };
}

// Merge ink runs into columns/lines: join loose strokes of one character, drop bubble outlines at the edge
export function groupRuns(runs, length) {
  const size = (r) => r[1] - r[0];
  const edge = (r) => r[0] <= 1 || r[1] >= length - 1;
  const inner = runs.filter((r) => !edge(r));
  const M = Math.max(0, ...(inner.length ? inner : runs).map(size));
  const out = [];
  for (const r of runs) {
    if (edge(r) && size(r) < M * 0.7) continue;
    const p = out.at(-1);
    if (p && r[0] - p[1] <= M * 0.25 && r[1] - p[0] <= M * 1.15) p[1] = r[1];
    else out.push([...r]);
  }
  return out.filter((r) => size(r) >= 3);
}

// Erase bubble outlines and panel borders: long strokes that run in from the edge of the crop.
// Left in, they join two columns into one or hide a column next to them.
export function dropOutlines(ink, w, h) {
  const seen = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const ex = i % w, ey = (i / w) | 0;
    if (!ink[i] || seen[i] || (ex && ey && ex < w - 1 && ey < h - 1)) continue;
    const part = [i];
    let x0 = ex, x1 = ex, y0 = ey, y1 = ey;
    seen[i] = 1;
    for (let n = 0; n < part.length; n++) {
      const x = part[n] % w, y = (part[n] / w) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++) {
        const q = b * w + a;
        if (ink[q] && !seen[q]) { seen[q] = 1; part.push(q); }
      }
    }
    if (x1 - x0 + 1 > w * 0.3 || y1 - y0 + 1 > h * 0.3) for (const p of part) ink[p] = 0;
  }
  return ink;
}

// Split columns (vertical) or lines (horizontal) at blank gaps; very reliable on a clean bubble background
function projectLines(bitmap, box, vertical) {
  const x = Math.max(0, Math.round(box[0] - 6)), y = Math.max(0, Math.round(box[1] - 6));
  const w = Math.min(bitmap.width, Math.round(box[2] + 6)) - x, h = Math.min(bitmap.height, Math.round(box[3] + 6)) - y;
  const d = pixels(bitmap, x, y, w, h, w, h);
  const lum = new Uint8Array(w * h), hist = new Uint32Array(256);
  for (let i = 0; i < w * h; i++) { lum[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11; hist[lum[i]]++; }
  const bg = hist.indexOf(Math.max(...hist));
  const ink = dropOutlines(lum.map((v) => (Math.abs(v - bg) > 90 ? 1 : 0)), w, h);
  const scan = (n, m, at, min) => {
    const runs = [];
    for (let a = 0; a < n; a++) {
      let c = 0;
      for (let b = 0; b < m; b++) c += ink[at(a, b)];
      if (c <= min) continue;
      if (runs.at(-1)?.[1] === a) runs.at(-1)[1] = a + 1; else runs.push([a, a + 1]);
    }
    return runs;
  };
  const main = groupRuns(vertical ? scan(w, h, (a, b) => b * w + a, 2) : scan(h, w, (a, b) => a * w + b, 2), vertical ? w : h);
  return main.map(([a, b]) => {
    const cross = vertical ? scan(h, b - a, (i, j) => i * w + a + j, 0) : scan(w, b - a, (i, j) => (a + j) * w + i, 0);
    const [c, e] = [cross[0][0], cross.at(-1)[1]];
    return vertical ? [x + a, y + c, x + b, y + e] : [x + c, y + a, x + e, y + b];
  });
}

const grow = ([x0, y0, x1, y1], side, end, vertical) => (vertical
  ? [x0 - (x1 - x0) * side, y0 - end, x1 + (x1 - x0) * side, y1 + end] : [x0 - end, y0 - (y1 - y0) * side, x1 + end, y1 + (y1 - y0) * side]);

function lineCanvas(bitmap, [x0, y0, x1, y1], rotate) {
  const w = x1 - x0, h = y1 - y0;
  const len = Math.max(8, Math.round(rotate ? (48 * h) / w : (48 * w) / h));
  const canvas = new OffscreenCanvas(len, 48);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  if (rotate) { ctx.translate(0, 48); ctx.rotate(-Math.PI / 2); ctx.drawImage(bitmap, x0, y0, w, h, 0, 0, 48, len); }
  else ctx.drawImage(bitmap, x0, y0, w, h, 0, 0, len, 48);
  return canvas;
}

// Lay the characters of a vertical column out as one horizontal line
function restack(bitmap, [x0, y0, x1, y1]) {
  const w = 48, h = Math.round((48 * (y1 - y0)) / (x1 - x0));
  const data = pixels(bitmap, x0, y0, x1 - x0, y1 - y0, w, h);
  const lum = (x, y) => { const i = (y * w + x) * 4; return data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11; };
  const edge = [];
  for (let y = 0; y < h; y++) edge.push(lum(0, y), lum(w - 1, y));
  const bg = edge.sort((a, b) => a - b)[edge.length >> 1];
  const ink = Array.from({ length: h }, (_, y) => { let n = 0; for (let x = 2; x < w - 2; x++) if (Math.abs(lum(x, y) - bg) > 70) n++; return n; });
  const runs = [];
  for (let y = 0; y < h; y++) if (ink[y]) { if (runs.at(-1)?.[1] === y) runs.at(-1)[1] = y + 1; else runs.push([y, y + 1]); }
  const cells = [];
  for (const r of runs) {
    const c = cells.at(-1);
    if (c && r[1] - c[0] <= 46) { c[1] = r[1]; c[2]++; } else cells.push([...r, 1]);
  }
  if (!cells.length) return null;
  const canvas = new OffscreenCanvas(cells.length * 46 + 8, 48);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = `rgb(${bg},${bg},${bg})`;
  ctx.fillRect(0, 0, canvas.width, 48);
  const k = (x1 - x0) / 48;
  cells.forEach(([a, b, parts], i) => {
    const size = Math.min(b - a, 46);
    // A lone thin upright bar is the long vowel mark, which lies flat in horizontal text
    let left = w, right = 0;
    for (let y = a; y < b; y++) for (let x = 2; x < w - 2; x++) if (Math.abs(lum(x, y) - bg) > 70) { left = Math.min(left, x); right = Math.max(right, x); }
    const next = cells[i + 1], dot = next && next[1] - next[0] < 14 && next[0] - b < 16; // the bar of an exclamation mark
    if (!dot && parts === 1 && b - a > 22 && right - left < (b - a) * 0.35) {
      ctx.save(); ctx.translate(4 + i * 46 + 23, 24); ctx.rotate(-Math.PI / 2);
      ctx.drawImage(bitmap, x0, y0 + a * k, x1 - x0, (b - a) * k, -size / 2, -23, size, 46);
      ctx.restore(); return;
    }
    ctx.drawImage(bitmap, x0, y0 + a * k, x1 - x0, (b - a) * k, 4 + i * 46, (48 - size) / 2, 46, size);
  });
  return canvas;
}

async function recognize(canvas, model) {
  const w = canvas.width, pad = Math.max(320, w);
  const data = canvas.getContext('2d').getImageData(0, 0, w, 48).data;
  const s = await session(model), chars = await charDict(model);
  const out = (await s.run({ [s.inputNames[0]]: toTensor(data, w, 48, REC, pad) }))[s.outputNames[0]];
  const [, T, C] = out.dims;
  let text = '', conf = 0, n = 0, prev = 0;
  for (let t = 0; t < T; t++) {
    let best = 0, p = -1;
    for (let c = 0, o = t * C; c < C; c++) if (out.data[o + c] > p) { p = out.data[o + c]; best = c; }
    if (best && best !== prev) { text += chars[best] ?? ''; conf += p; n++; }
    prev = best;
  }
  return { text: text.trim(), conf: n ? conf / n : 0 };
}

// Reading a whole column sideways is the most accurate, but loses small kana and long vowel marks.
// Put back the ones that the character-by-character reading saw between the same neighbours.
export function addSmallKana(text, other) {
  const a = [...text], b = [...other.replace(/！/g, '!').replace(/？/g, '?')], n = a.length, m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  if (L[0][0] < n * 0.6) return text;
  const small = (c, before, after) => {
    if (!/[\u3041-\u30fc]/.test(before) || /[っッー]/.test(before + after) || (c === 'ー' && /[んン]/.test(before))) return '';
    if (/[ーっッ]/.test(c)) return c;
    if (/[つツ]/.test(c)) return c === 'つ' ? 'っ' : 'ッ';
    if (/[ァィェォアイエオ]/.test(c) && /[フヴウチシジテデトドツ]/.test(before)) return { ア: 'ァ', イ: 'ィ', エ: 'ェ', オ: 'ォ' }[c] ?? c;
    if (/[ャュョヤユヨ]/.test(c) && /[キシチニヒミリギジビピ]/.test(before)) return { ヤ: 'ャ', ユ: 'ュ', ヨ: 'ョ' }[c] ?? c;
    return /[ゃゅょ]/.test(c) && /[きしちにひみりぎじびぴ]/.test(before) ? c : '';
  };
  let out = '', i = 0, j = 0, matched = true;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { out += a[i++]; j++; matched = true; }
    else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { if (matched) out += small(b[j], out.at(-1) ?? '', a[i] ?? ''); j++; }
    else { out += a[i++]; matched = false; }
  }
  return out;
}

// tries: how far to grow/shrink the box; stop once confident
async function readLine(bitmap, box, vertical, model, tries) {
  const tall = vertical && box[3] - box[1] > (box[2] - box[0]) * 1.1;
  let best = { text: '', conf: 0 };
  const keep = (r) => { if (r && (r.conf > best.conf + 0.01 || (r.conf > best.conf - 0.01 && r.text.length > best.text.length))) best = r; };
  for (const [side, end] of tries) {
    keep(await recognize(lineCanvas(bitmap, grow(box, side, end, vertical), tall), model));
    if (best.conf > 0.95) break;
  }
  if (!tall || (best.conf > 0.95 && !/[\u3041-\u30fc]/.test(best.text))) return best;
  const canvas = restack(bitmap, grow(box, tries[0][0], tries[0][1], true));
  const other = canvas && await recognize(canvas, model);
  if (!other) return best;
  const sideways = best;
  if (best.conf <= 0.95) keep(other);
  return best === sideways && other.conf > 0.75 ? { ...best, text: addSmallKana(best.text, other.text) } : best;
}
const TIGHT = [[0.08, 4], [0.15, 4]];
const LOOSE = [[-0.12, 3], [0, 0]];
const FLAT = [[0, 0], [-0.1, 3]];

// Read a region with several line splits and keep the one that gives the most confident characters
// pageVertical: overall text direction of the page, used when a grid of characters reads validly both ways
async function readRegion(bitmap, r, model, pageVertical) {
  const det = orderLines(r.det);
  const plans = det.vertical !== pageVertical
    ? [['det', det.vertical], ['proj', pageVertical], ['proj', !pageVertical]]
    : pageVertical ? [['proj', true], ['det', true], ['proj', false]] : [['det', false], ['proj', false], ['proj', true]];
  let best = { score: 0, read: [], cover: [], vertical: det.vertical };
  const whole = det.lines.reduce((n, b) => n + area(b), 0);
  for (const [kind, vertical] of plans) {
    const cover = kind === 'det' ? r.det : projectLines(bitmap, r.box, vertical);
    const lines = kind === 'det' ? det.lines : orderLines(cover, vertical).lines;
    if (!lines.length || lines.length > 25) continue;
    const read = [];
    for (const b of lines) read.push(await readLine(bitmap, b, vertical, model, kind !== 'det' ? TIGHT : vertical ? LOOSE : FLAT));
    const passed = lines.filter((b, i) => read[i].text && read[i].conf > 0.5);
    const good = read.filter((t) => t.text && t.conf > 0.5);
    // Minimum number of characters if the direction is right: column length / column thickness
    const expect = passed.reduce((n, b) => n + Math.max((b[2] - b[0]) / (b[3] - b[1]), (b[3] - b[1]) / (b[2] - b[0])), 0);
    const chars = good.reduce((n, t) => n + t.text.length, 0);
    const conf = good.reduce((n, t) => n + t.text.length * t.conf, 0) / (chars || 1);
    const score = chars * (conf - 0.5) * (vertical === pageVertical ? 1.2 : 1);
    if (score > best.score) {
      // Cover the lines read and the furigana between them, not the bubble outline
      const [i, j] = vertical ? [0, 2] : [1, 3];
      const lo = Math.min(...passed.map((b) => b[i])), hi = Math.max(...passed.map((b) => b[j])) + (passed[0][j] - passed[0][i]) * 0.7;
      const hide = cover.filter((b) => passed.includes(b) || (!lines.includes(b) && b[i] >= lo && b[j] <= hi));
      const thick = passed.map((b) => b[j] - b[i]).sort((a, b) => a - b)[passed.length >> 1];
      const pad = Math.max(3, thick * 0.12);
      best = { score, conf, read: good, vertical, size: kind === 'det' ? thick * 0.8 : thick, cover: kind === 'det' ? hide : hide.map((b) => grow(grow(b, 0, pad, vertical), 0, pad, !vertical)) };
    }
    // Also compare with the detector's lines, in case this split lost a whole column
    const seen = det.lines.reduce((n, b) => n + Math.min(area(b), passed.reduce((m, p) => m + inter(b, p), 0)), 0);
    if (good.length === read.length && conf > 0.9 && chars >= expect * 0.6 && seen > whole * 0.6) break;
  }
  return best;
}

export function joinLines(texts, lang) {
  // Japanese dialogue often breaks the column instead of using a full stop; without one, machine translation drops the second half
  if (lang === 'ja') return texts.reduce((a, t) => a + (/(?:よね|だね|ですね|だよ|ですよ|です|ます|ました|ません)$/.test(a) && !/^[かがけしよねのとっ、。!?！？…]/.test(t) ? '。' : '') + t, '');
  if (lang === 'zh') return texts.join('');
  return texts.reduce((a, t) => (!a ? t : /[A-Za-z]-$/.test(a) ? a.slice(0, -1) + t : `${a} ${t}`), '').replace(/\s+/g, ' ').trim();
}

// Fix systematic OCR errors, only where there is no ambiguity
export function cleanLine(text, lang) {
  if (lang !== 'ja' && lang !== 'zh') return text;
  text = text.replace(/^[`'|$*_.,/\\√]+|[`'|$*_,/\\]+$/g, '').replace(/(?<=.)[：:]$/, '…');
  if (/」$/.test(text) && !text.includes('「')) text = text.slice(0, -1);
  if (lang === 'ja') {
    // ゃゅょ only follow "i" row kana; the one-column interjection "えつ" is "えっ"
    text = text.replace(/(?<![きしちにひみりぎじぢびぴキシチニヒミリギジヂビピ])[ゃゅょ]/g, (c) => ({ ゃ: 'や', ゅ: 'ゆ', ょ: 'よ' })[c]);
    text = text.replace(/^([あえうおはわ])[つフ口]$/, '$1っ');
    text = text.replace(/(?<=ッ[シチジ])[ヤユヨ]/g, (c) => ({ ヤ: 'ャ', ユ: 'ュ', ヨ: 'ョ' })[c]).replace(/だつ(?=[たて])/g, 'だっ').replace(/終わた/g, '終わった');
  }
  return text;
}

// Drop hearts, strokes and the like that were read as digits or a stray character
export function isSpeech(text, conf, lang) {
  const native = { ja: /[\u3041-\u30fa\u3400-\u9fff]/g, zh: HAN, ko: HANGUL }[lang];
  if (!native) return /[\p{L}\p{N}]/u.test(text);
  const n = count(text, native);
  return n >= 2 ? conf > 0.55 : n === 1 && conf > 0.85;
}

export function guessLang(text) {
  const kana = count(text, KANA), han = count(text, HAN), latin = count(text, LATIN), hangul = count(text, HANGUL);
  if (hangul && hangul >= (han + kana + latin) / 2) return 'ko';
  if (kana >= 2 && kana > (han + kana) * 0.08) return 'ja';
  return latin > (han + kana) * 2 ? 'en' : 'zh';
}

function background(bitmap, [x0, y0, x1, y1]) {
  const w = 24, h = 24, d = pixels(bitmap, x0, y0, x1 - x0, y1 - y0, w, h);
  const ch = [[], [], []];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if (!x || !y || x === w - 1 || y === h - 1) for (let c = 0; c < 3; c++) ch[c].push(d[(y * w + x) * 4 + c]);
  return ch.map((v) => v.sort((a, b) => a - b)[v.length >> 1]);
}

export async function analyze(bitmap, lang = 'auto') {
  const regions = await findRegions(bitmap);
  for (const r of regions) r.det = await findLines(bitmap, r.box);
  if (lang === 'auto' && regions.length) {
    // The main model does not know Hangul, so try the Korean model on a few of the longest lines
    const sample = regions.flatMap((r) => { const o = orderLines(r.det); return o.lines.map((b) => ({ b, v: o.vertical })); })
      .sort((p, q) => area(q.b) - area(p.b)).slice(0, 3);
    let hits = 0;
    for (const { b, v } of sample) {
      const t = await readLine(bitmap, b, v, 'rec-korean', LOOSE.slice(0, 1));
      if (t.conf > 0.7 && count(t.text, HANGUL) >= t.text.replace(/\s/g, '').length / 2) hits++;
    }
    if (hits * 2 > sample.length) lang = 'ko';
  }
  const model = lang === 'ko' ? 'rec-korean' : 'rec-main';
  const votes = regions.map((r) => orderLines(r.det)).reduce((n, o) => n + (o.vertical ? 1 : -1) * o.lines.length, 0);
  for (const r of regions) r.best = await readRegion(bitmap, r, model, votes > 0);
  if (lang === 'auto') lang = guessLang(regions.flatMap((r) => r.best.read.map((t) => t.text)).join(''));
  const out = [];
  for (const { box, bubble, best } of regions) {
    const text = joinLines(best.read.map((t) => cleanLine(t.text, lang)), lang);
    if (!isSpeech(text, best.conf, lang)) continue;
    out.push({
      box: box.map(Math.round), bubble: bubble?.map(Math.round) ?? null, vertical: best.vertical,
      cover: best.cover.map((b) => b.map(Math.round)), text, size: best.size, conf: best.conf, bg: background(bitmap, box),
    });
  }
  return { width: bitmap.width, height: bitmap.height, lang, regions: out };
}
