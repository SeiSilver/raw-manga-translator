// Looks for newer versions of the files in scripts/files.mjs and of the npm libraries in package.json. It only reports them: a new version has to be checked by a person first.
// Usage: node scripts/check-updates.mjs [report file]. The report is only written if there is something to update.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { files } from './files.mjs';

const { dependencies } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
export const libraries = Object.entries(dependencies).map(([name, version]) => [`https://registry.npmjs.org/${name}/${version}`, name]);

async function get(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res;
}

// Returns { url, hash?, page, id, install? } of the newer version, or nothing. An address it does not know is an error, so no file is skipped silently.
export async function newer(url) {
  let m;
  if ((m = url.match(/^https:\/\/huggingface\.co\/([^/]+\/[^/]+)\/resolve\/([0-9a-f]{40})\/(.+)$/))) {
    const [, repo, commit, name] = m, api = `https://huggingface.co/api/models/${repo}`;
    const [now, then] = await Promise.all([`${api}?blobs=true`, `${api}/revision/${commit}?blobs=true`].map(async (u) => (await get(u)).json()));
    const file = (info) => info.siblings.find((f) => f.rfilename === name);
    if (!file(then)) throw new Error(`${name} not found in ${repo} at ${commit}`);
    if (!file(now)) throw new Error(`${name} is no longer in ${repo}`);
    // A new commit often changes only the description, so the file itself is compared
    if (file(now).blobId === file(then).blobId) return;
    return { url: url.replace(commit, now.sha), hash: file(now).lfs?.sha256, id: file(now).blobId, page: `https://huggingface.co/${repo}/commits/main` };
  }
  if ((m = url.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([0-9a-f]{40})\/(.+)$/))) {
    const [, repo, commit, name] = m;
    const token = process.env.GH_TOKEN;
    const [last] = await (await get(`https://api.github.com/repos/${repo}/commits?path=${encodeURIComponent(name)}&per_page=1`, token ? { authorization: `Bearer ${token}` } : {})).json();
    if (!last) throw new Error(`${name} is no longer in ${repo}`);
    if (last.sha === commit) return;
    return { url: url.replace(commit, last.sha), id: last.sha, page: `https://github.com/${repo}/compare/${commit}...${last.sha}` };
  }
  if ((m = url.match(/^https:\/\/www\.unicode\.org\/Public\/([\d.]+)\//))) {
    const version = (await (await get('https://www.unicode.org/Public/UCD/latest/ReadMe.txt')).text()).match(/version (\d+\.\d+\.\d+)/i)?.[1];
    if (!version) throw new Error('The latest Unicode version was not found');
    if (version === m[1]) return;
    return { url: url.replace(m[1], version), id: version, page: `https://www.unicode.org/versions/Unicode${version}/` };
  }
  if ((m = url.match(/^https:\/\/registry\.npmjs\.org\/(.+)\/(\d+\.\d+\.\d+)$/))) {
    const { version } = await (await get(`https://registry.npmjs.org/${m[1]}/latest`)).json();
    if (!version) throw new Error(`The latest version of ${m[1]} was not found`);
    if (version === m[2]) return;
    return { url: url.replace(m[2], version), id: version, page: `https://www.npmjs.com/package/${m[1]}?activeTab=versions`, install: `npm install --save-exact ${m[1]}@${version}` };
  }
  throw new Error(`No update check for ${url}`);
}

export async function check(list) {
  const updates = [], failed = [];
  await Promise.all(list.map(async ([url, name]) => {
    try { const found = await newer(url); if (found) updates.push({ name, ...found }); } catch (e) { failed.push({ name, error: e.message }); }
  }));
  const order = (a, b) => a.name.localeCompare(b.name);
  return { updates: updates.sort(order), failed: failed.sort(order) };
}

// The first line names the versions: the workflow uses it to see whether it already asked for them
export const report = (updates) => `<!-- ${updates.map((u) => `${u.name}=${u.id}`).join(' ')} -->
Newer versions of the models, dictionaries or libraries are available. Releases keep using the current versions until you update them.

${updates.map((u) => `- [ ] **${u.name}** ([what changed](${u.page}))${u.install ? `\n  - Run \`${u.install}\`` : `\n  - Address: \`${u.url}\`\n  - SHA-256: ${u.hash ? `\`${u.hash}\`` : 'work it out from the file after checking it'}`}`).join('\n')}

To update:

1. Look at what changed.
2. Model or dictionary: put the new address and SHA-256 in \`scripts/files.mjs\`. Library: run the command above.
3. Run \`npm run setup\`, \`npm test\` and the browser tests in the README.
4. Merge the change into \`main\`.
`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { updates, failed } = await check([...files, ...libraries]);
  const ci = process.env.GITHUB_ACTIONS === 'true';
  const warn = (text) => console.log(ci ? `::warning title=Updates::${text}` : text);
  for (const u of updates) warn(`${u.name} has a newer version: please check it and update. ${u.page}`);
  for (const f of failed) warn(`${f.name} could not be checked for updates: ${f.error}`);
  if (!updates.length && !failed.length) console.log('All models, dictionaries and libraries are up to date.');
  if (updates.length && process.argv[2]) fs.writeFileSync(process.argv[2], report(updates));
  if (process.env.GITHUB_STEP_SUMMARY) {
    const text = [updates.length && report(updates), failed.length && `Could not be checked:\n\n${failed.map((f) => `- ${f.name}: ${f.error}`).join('\n')}\n`].filter(Boolean).join('\n');
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text || 'All models, dictionaries and libraries are up to date.\n');
  }
}
