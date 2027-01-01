// Copies the built extension to dist/raw-manga-translator, ready for "Load unpacked". Run "npm run setup" first.
// Usage: node scripts/pack.mjs [build number]. The version is the first two numbers of extension/manifest.json plus the build number.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const from = path.join(root, 'extension'), to = path.join(root, 'dist', 'raw-manga-translator');
const build = process.argv[2] ?? '0';
if (!/^\d{1,5}$/.test(build) || +build > 65535) throw new Error(`Chrome does not accept ${build} as a build number`);

const needed = ['manifest.json', 'sw.js', 'content.js', 'offscreen.html', 'popup.html', 'options.html',
  ...['bubble.onnx', 'det.onnx', 'rec-main.onnx', 'rec-main.json', 'rec-korean.onnx', 'rec-korean.json', 'zh.json'].map((f) => `assets/${f}`),
  ...['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'].map((f) => `vendor/${f}`)];
const missing = needed.filter((f) => !fs.existsSync(path.join(from, f)));
if (missing.length) throw new Error(`Run "npm run setup" first. Missing: ${missing.join(', ')}`);

fs.cpSync(from, to, { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(from, 'manifest.json'), 'utf8'));
manifest.version = [...manifest.version.split('.').slice(0, 2), +build].join('.');
fs.writeFileSync(path.join(to, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
// The models and dictionaries may only be passed on with their licences named
const licences = fs.readFileSync(path.join(root, 'README.md'), 'utf8').match(/## Data licences\s+([^]*?)(?=\n## |$)/)?.[1].trim();
if (!licences) throw new Error('README.md has no "Data licences" section');
fs.writeFileSync(path.join(to, 'LICENCES.txt'), `${licences}\n`);
console.log(manifest.version);
