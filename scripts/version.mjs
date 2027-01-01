// Writes the version into package.json, package-lock.json and extension/manifest.json, and prints it.
// Usage: node scripts/version.mjs <build number>. The version is the first two numbers in package.json plus the build number.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function setVersion(root, build) {
  if (!/^\d{1,5}$/.test(build) || +build > 65535) throw new Error(`Chrome does not accept ${build} as a build number`);
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const current = JSON.parse(read('package.json')).version;
  if (!/^\d{1,5}\.\d{1,5}\.\d+$/.test(current)) throw new Error(`The version in package.json must look like 1.2.3, not ${current}`);
  const version = [...current.split('.').slice(0, 2), +build].join('.');
  // Only the version is replaced, so the rest of the file keeps its layout. The lock file has it twice, before any library.
  const changed = [['package.json', 1], ['package-lock.json', 2], ['extension/manifest.json', 1]].map(([file, times]) => {
    let text = read(file), from = 0;
    for (let i = 0; i < times; i++) {
      const found = /"version": "[^"]*"/.exec(text.slice(from));
      if (!found) throw new Error(`${file} has no version`);
      const at = from + found.index, now = `"version": "${version}"`;
      text = text.slice(0, at) + now + text.slice(at + found[0].length);
      from = at + now.length;
    }
    return [file, text];
  });
  for (const [file, text] of changed) fs.writeFileSync(path.join(root, file), text);
  return version;
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === self) console.log(setVersion(path.resolve(path.dirname(self), '..'), process.argv[2] ?? ''));
