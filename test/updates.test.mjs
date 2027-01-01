import test from 'node:test';
import assert from 'node:assert/strict';
import { files } from '../scripts/files.mjs';
import { check, libraries, report } from '../scripts/check-updates.mjs';

const all = [...files, ...libraries];
const NEW = 'f'.repeat(40);
// Answers like the three sites; `changed` says whether they have something newer
const sites = (changed) => async (url) => {
  url = String(url);
  if (url.startsWith('https://registry.npmjs.org/')) return Response.json({ version: changed ? '99.0.0' : libraries[0][0].split('/').pop() });
  const names = files.filter(([u]) => url.startsWith('https://huggingface.co/api/models/' + u.split('/').slice(3, 5).join('/'))).map(([u]) => u.split('/').pop());
  if (names.length) {
    const old = url.includes('/revision/');
    // The commit is always new: only a changed file counts
    return Response.json({ sha: NEW, siblings: names.map((rfilename) => ({ rfilename, blobId: old || !changed ? 'a' : 'b', lfs: rfilename.endsWith('.onnx') ? { sha256: 'c'.repeat(64) } : undefined })) });
  }
  if (url.startsWith('https://api.github.com/')) return Response.json([{ sha: changed ? NEW : files.find(([u]) => u.includes('githubusercontent'))[0].split('/')[5] }]);
  return new Response(`data files for version ${changed ? '99.0.0' : files.find(([u]) => u.includes('unicode'))[0].split('/')[4]} of the`);
};

test('nothing to update, even if only the description of a model changed', async (t) => {
  t.mock.method(globalThis, 'fetch', sites(false));
  assert.deepEqual(await check(all), { updates: [], failed: [] });
});
test('finds a newer version of every file', async (t) => {
  t.mock.method(globalThis, 'fetch', sites(true));
  const { updates, failed } = await check(all);
  assert.deepEqual(failed, []); assert.equal(updates.length, all.length);
  for (const u of updates) assert.ok(!all.some(([url]) => url === u.url) && /f{40}|99\.0\.0/.test(u.url), u.url);
  const text = report(updates);
  assert.match(text, /npm install --save-exact onnxruntime-web@99\.0\.0/);
  for (const [, name] of all) assert.ok(text.includes(name), name);
});
test('a site that does not answer is reported and does not stop the others', async (t) => {
  const ok = sites(true);
  t.mock.method(globalThis, 'fetch', async (url) => { if (String(url).includes('unicode')) throw new Error('offline'); return ok(url); });
  const { updates, failed } = await check([...files, ['https://example.com/a.zip', 'new/a.zip']]);
  assert.equal(updates.length, files.length - 1);
  assert.deepEqual(failed.map((f) => f.name), ['new/a.zip', 'unihan/Unihan.zip']);
});
