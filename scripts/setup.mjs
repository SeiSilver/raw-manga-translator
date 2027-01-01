// Download models/dictionaries (if missing) and build extension/assets + extension/vendor.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { buildZhData } from './build-dict.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dl = (...p) => path.join(root, 'downloads', ...p);
const out = (...p) => path.join(root, 'extension', ...p);
const HF = 'https://huggingface.co';

const files = [
  [`${HF}/PaddlePaddle/PP-OCRv5_mobile_det_onnx/resolve/main/inference.onnx`, 'det/inference.onnx'],
  [`${HF}/PaddlePaddle/PP-OCRv5_mobile_rec_onnx/resolve/main/inference.onnx`, 'rec/inference.onnx'],
  [`${HF}/PaddlePaddle/PP-OCRv5_mobile_rec_onnx/resolve/main/inference.yml`, 'rec/inference.yml'],
  [`${HF}/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx/resolve/main/inference.onnx`, 'korean/inference.onnx'],
  [`${HF}/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx/resolve/main/inference.yml`, 'korean/inference.yml'],
  [`${HF}/ogkalu/comic-text-and-bubble-detector/resolve/main/detector-v4-s_int8.onnx`, 'bubble/detector-v4-s_int8.onnx'],
  ['https://raw.githubusercontent.com/ph0ngp/CVDICT/master/CVDICT.u8', 'cvdict/CVDICT.u8'],
  ['https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip', 'unihan/Unihan.zip'],
];

for (const [url, rel] of files) {
  if (fs.existsSync(dl(rel))) continue;
  console.log('Downloading', url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  fs.mkdirSync(path.dirname(dl(rel)), { recursive: true });
  fs.writeFileSync(dl(rel), Buffer.from(await res.arrayBuffer()));
}

// The character list of the recognition model is in inference.yml
function charDict(file) {
  const yml = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const start = yml.findIndex((l) => l.trim() === 'character_dict:');
  const chars = [];
  for (const line of yml.slice(start + 1)) {
    if (!line.startsWith('  - ')) break;
    let c = line.slice(4);
    if (/^'.*'$/s.test(c) && c.length > 1) c = c.slice(1, -1).replaceAll("''", "'");
    else if (/^".*"$/s.test(c) && c.length > 1) c = JSON.parse(c);
    chars.push(c);
  }
  return chars;
}

function unzip(file, name) {
  const b = fs.readFileSync(file);
  let p = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  const count = b.readUInt16LE(p + 10);
  p = b.readUInt32LE(p + 16);
  for (let i = 0; i < count; i++) {
    const n = b.readUInt16LE(p + 28);
    if (b.toString('utf8', p + 46, p + 46 + n) === name) {
      const size = b.readUInt32LE(p + 20);
      const h = b.readUInt32LE(p + 42);
      const data = h + 30 + b.readUInt16LE(h + 26) + b.readUInt16LE(h + 28);
      return zlib.inflateRawSync(b.subarray(data, data + size)).toString('utf8');
    }
    p += 46 + n + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  throw new Error(`${name} not found`);
}

fs.mkdirSync(out('assets'), { recursive: true });
fs.mkdirSync(out('vendor'), { recursive: true });
fs.copyFileSync(dl('det/inference.onnx'), out('assets/det.onnx'));
fs.copyFileSync(dl('rec/inference.onnx'), out('assets/rec-main.onnx'));
fs.copyFileSync(dl('korean/inference.onnx'), out('assets/rec-korean.onnx'));
fs.copyFileSync(dl('bubble/detector-v4-s_int8.onnx'), out('assets/bubble.onnx'));
fs.writeFileSync(out('assets/rec-main.json'), JSON.stringify(charDict(dl('rec/inference.yml'))));
fs.writeFileSync(out('assets/rec-korean.json'), JSON.stringify(charDict(dl('korean/inference.yml'))));

const ort = path.join(root, 'node_modules/onnxruntime-web/dist');
for (const f of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'])
  fs.copyFileSync(path.join(ort, f), out('vendor', f));

const zh = buildZhData({
  cvdict: fs.readFileSync(dl('cvdict/CVDICT.u8'), 'utf8'),
  readings: unzip(dl('unihan/Unihan.zip'), 'Unihan_Readings.txt'),
  core: fs.readFileSync(path.join(root, 'scripts/data/zh-core.txt'), 'utf8'),
  names: fs.readFileSync(path.join(root, 'scripts/data/hanviet-names.txt'), 'utf8'),
});
fs.writeFileSync(out('assets/zh.json'), JSON.stringify(zh));
console.log(`Done. Chinese-Vietnamese words: ${Object.keys(zh.dict).length}, core words: ${Object.keys(zh.core).length}, Sino-Vietnamese readings: ${Object.keys(zh.hanviet).length}`);
