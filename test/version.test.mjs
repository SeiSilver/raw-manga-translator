import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setVersion } from '../scripts/version.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const names = ['package.json', 'package-lock.json', 'extension/manifest.json'];

test('a release writes its version everywhere and changes nothing else', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmt-version-'));
  try {
    fs.mkdirSync(path.join(dir, 'extension'));
    for (const f of names) fs.copyFileSync(path.join(root, f), path.join(dir, f));
    const read = (from, f) => JSON.parse(fs.readFileSync(path.join(from, f), 'utf8'));
    const [major, minor] = read(root, 'package.json').version.split('.'), version = `${major}.${minor}.65000`;
    assert.equal(setVersion(dir, '65000'), version);
    for (const f of names) {
      const want = read(root, f); want.version = version;
      if (want.packages) want.packages[''].version = version;
      assert.deepEqual(read(dir, f), want, f);
      assert.equal(fs.readFileSync(path.join(dir, f), 'utf8').split('\n').length, fs.readFileSync(path.join(root, f), 'utf8').split('\n').length);
    }
    for (const bad of ['', '70000', '1.2', 'x']) assert.throws(() => setVersion(dir, bad), /does not accept/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
