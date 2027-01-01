// Copies the built extension to dist/raw-manga-translator, ready for "Load unpacked". Run "npm run setup" first.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.join(root, 'extension'), to = path.join(root, 'dist', 'raw-manga-translator');

const needed = ['manifest.json', 'sw.js', 'content.js', 'offscreen.html', 'popup.html', 'options.html',
  ...['bubble.onnx', 'det.onnx', 'rec-main.onnx', 'rec-main.json', 'rec-korean.onnx', 'rec-korean.json', 'zh.json'].map((f) => `assets/${f}`),
  ...['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'].map((f) => `vendor/${f}`)];
const missing = needed.filter((f) => !fs.existsSync(path.join(from, f)));
if (missing.length) throw new Error(`Run "npm run setup" first. Missing: ${missing.join(', ')}`);

fs.cpSync(from, to, { recursive: true });
// The models and dictionaries may only be passed on with their licences named
const licences = fs.readFileSync(path.join(root, 'README.md'), 'utf8').match(/## Data licences\s+([^]*?)(?=\n## |$)/)?.[1].trim();
if (!licences) throw new Error('README.md has no "Data licences" section');
fs.writeFileSync(path.join(to, 'LICENCES.txt'), `${licences}\n`);
console.log(`dist/raw-manga-translator is ready, version ${JSON.parse(fs.readFileSync(path.join(to, 'manifest.json'), 'utf8')).version}`);
