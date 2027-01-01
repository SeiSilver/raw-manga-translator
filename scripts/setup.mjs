// Download models/dictionaries (if missing), check them, and build extension/assets + extension/vendor.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { buildZhData } from './build-dict.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dl = (...p) => path.join(root, 'downloads', ...p);
const out = (...p) => path.join(root, 'extension', ...p);
const HF = 'https://huggingface.co';

// Fixed versions: [address, file, SHA-256]. To update one, change its version and hash together after checking the new file.
const files = [
  [`${HF}/PaddlePaddle/PP-OCRv5_mobile_det_onnx/resolve/e6f4fa85f00e168c862bc462aebca69eef9b3d3d/inference.onnx`, 'det/inference.onnx', 'a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d'],
  [`${HF}/PaddlePaddle/PP-OCRv5_mobile_rec_onnx/resolve/ed152b8b495f84de93cda5709d768548a9127622/inference.onnx`, 'rec/inference.onnx', 'da72dc72ca4dc220df0dfde68c1dedc31c58d3e76a25871122e5056227d50092'],
  [`${HF}/PaddlePaddle/PP-OCRv5_mobile_rec_onnx/resolve/ed152b8b495f84de93cda5709d768548a9127622/inference.yml`, 'rec/inference.yml', '5dfeb2777f6d0db8177d8128a8acfcf6e6276dc4ac73ea3bf0dc06d6a5e85d8e'],
  [`${HF}/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx/resolve/5c6f574b8e2230adf4287b33e736d71b9fabd28e/inference.onnx`, 'korean/inference.onnx', '92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08'],
  [`${HF}/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx/resolve/5c6f574b8e2230adf4287b33e736d71b9fabd28e/inference.yml`, 'korean/inference.yml', 'f757fa1c40e99edcf27e9cce879b93eb2a51fa46f5ef39095689b8c37dd75998'],
  [`${HF}/ogkalu/comic-text-and-bubble-detector/resolve/16e8a622f91fabc6b5b65c96d32d1183f8843546/detector-v4-s_int8.onnx`, 'bubble/detector-v4-s_int8.onnx', '5fe9e4f576e49d4e7e8b0e029d6d3cdc252abd4694113e1cae120e62c931ea79'],
  ['https://raw.githubusercontent.com/ph0ngp/CVDICT/c379d909e308343a247e51619f7839a2060a271c/CVDICT.u8', 'cvdict/CVDICT.u8', '4dde4b204193efa9c192d7f7daeab1bb579c8ccd7c41ed90d1b6caee22ba0948'],
  ['https://www.unicode.org/Public/18.0.0/ucd/Unihan.zip', 'unihan/Unihan.zip', '4c93ea9c1f636451729a840978f1667a53886af37ba854fdcce109721c63d43e'],
];
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

for (const [url, rel, hash] of files) {
  if (fs.existsSync(dl(rel))) {
    if (sha256(fs.readFileSync(dl(rel))) === hash) continue;
    console.log(`downloads/${rel} is not the expected version, so it is downloaded again`);
  }
  console.log('Downloading', url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const data = Buffer.from(await res.arrayBuffer()), got = sha256(data);
  if (got !== hash) throw new Error(`${url} does not match its SHA-256, so it was not saved.\n  expected ${hash}\n  got      ${got}`);
  fs.mkdirSync(path.dirname(dl(rel)), { recursive: true });
  fs.writeFileSync(dl(rel), data);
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
