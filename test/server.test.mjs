import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

test('the test server only hands out test pages and the extension', async () => {
  const child = spawn(process.execPath, [fileURLToPath(new URL('server.mjs', import.meta.url))], { env: { ...process.env, PORT: '0' } });
  try {
    const port = await new Promise((ok, fail) => { child.stdout.once('data', (d) => ok(+String(d).match(/:(\d+)/)[1])); child.once('exit', () => fail(new Error('the server stopped'))); });
    // http.get sends the path as it is written, without tidying up ".."
    const status = (path, headers) => new Promise((ok, fail) => http.get({ host: '127.0.0.1', port, path, headers }, (r) => { r.resume(); ok(r.statusCode); }).on('error', fail));
    assert.equal(await status('/test/sample.html'), 200);
    assert.equal(await status('/extension/lib/ocr.js'), 200);
    for (const path of ['/.git/config', '/package.json', '/README.md', '/test/../.git/config', '/test/%2e%2e/.git/config', '/test/..%5c.git%5cconfig', '/extension/../../', '/']) assert.equal(await status(path), 404, path);
    assert.equal(await status('/test/%'), 400);
    assert.equal(await status('/test/sample.html', { host: `evil.example:${port}` }), 403);
  } finally { child.kill(); }
});
