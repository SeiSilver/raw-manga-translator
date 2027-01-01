// Drives a real Chrome over CDP with a temporary profile, shared by the tests
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let shots = os.tmpdir();
export const saveTo = (dir) => { if (dir) shots = dir; };
const chromePath = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'rmt-'));
const chrome = spawn(chromePath, [`--user-data-dir=${profile}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check',
  ...(process.env.HEADED ? [] : ['--headless=new']), '--window-size=1000,1300', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let id = 0, buf = '';
const waiting = new Map();
export const logs = [], prints = []; // JS errors, console.log lines
chrome.stdio[4].setEncoding('utf8').on('data', (d) => {
  buf += d;
  for (let i; (i = buf.indexOf('\0')) >= 0; buf = buf.slice(i + 1)) {
    const m = JSON.parse(buf.slice(0, i));
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.fail(new Error(m.error.message)) : w.ok(m.result); }
    else if (m.method === 'Runtime.consoleAPICalled') prints.push(m.params.args.map((a) => a.value ?? '').join(' '));
    else if (m.method === 'Runtime.exceptionThrown') logs.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  }
});
export const cdp = (method, params = {}, sessionId) => new Promise((ok, fail) => { waiting.set(++id, { ok, fail }); chrome.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`); });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function attach(match, tries = 40) {
  for (; tries; tries--, await sleep(250)) {
    const t = (await cdp('Target.getTargets', { filter: [{}] })).targetInfos.find(match);
    if (t) { const { sessionId } = await cdp('Target.attachToTarget', { targetId: t.targetId, flatten: true }); await cdp('Runtime.enable', {}, sessionId); return sessionId; }
  }
  throw new Error('Target not found');
}
export const evaluate = async (s, expression, userGesture = false) => {
  const r = await cdp('Runtime.evaluate', { expression: `(async()=>{${expression}})()`, awaitPromise: true, returnByValue: true, userGesture }, s);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
export const shot = async (s, name) => { const f = path.join(shots, name); fs.writeFileSync(f, Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' }, s)).data, 'base64')); console.log('screenshot:', f); };
export const open = async (url) => { const { targetId } = await cdp('Target.createTarget', { url }); return attach((t) => t.targetId === targetId); };

export const loadExtension = async () => {
  const { id: ext } = await cdp('Extensions.loadUnpacked', { path: process.env.EXTENSION ?? path.join(root, 'extension') });
  return { ext, sw: await attach((t) => t.type === 'service_worker' && t.url.includes(ext)) };
};
export async function close() {
  chrome.kill(); await sleep(800);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Chrome still holds the files */ }
}
