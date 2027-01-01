// Static server for the test pages (cross-origin isolated so WASM can use threads)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  // Only the test pages and the extension, and only under a local name: another site could otherwise point its own name here
  const { port } = server.address();
  if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host)) return res.writeHead(403).end();
  let file;
  try { file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch { return res.writeHead(400).end(); }
  const [top, ...rest] = path.relative(root, file).split(path.sep);
  if (!['test', 'extension'].includes(top) || rest.some((name) => name.startsWith('.'))) return res.writeHead(404).end();
  // Imitates an image host that blocks hotlinking
  if (top === 'test' && rest[0] === 'out' && !req.headers.referer?.startsWith('http://localhost:')) return res.writeHead(403).end();
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp', 'cross-origin-resource-policy': 'cross-origin' });
  fs.createReadStream(file).pipe(res);
});
server.listen(Number(process.env.PORT ?? 8765), '127.0.0.1', () => console.log(`http://localhost:${server.address().port}/test/sample.html`));
