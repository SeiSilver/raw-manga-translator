import { drawLimits, keyInfo, limitRows } from './lib/router.js';
import { fillTargets, getSettings } from './lib/settings.js';
const $ = (id) => document.getElementById(id);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const ask = async (type, data) => { const r = await chrome.runtime.sendMessage({ to: 'sw', type, ...data }); if (r?.error) throw new Error(r.error); return r?.value; };
const settings = await getSettings();
const usable = /^https?:/.test(tab.url ?? '');
const origin = usable ? new URL(tab.url).origin : '';

const state = () => chrome.tabs.sendMessage(tab.id, { type: 'state' }, { frameId: 0 }).catch(() => null);
async function refresh() {
  if (!usable) { $('toggle').disabled = $('auto').disabled = true; $('state').textContent = 'Open a comic page to translate it.'; return; }
  const s = await state();
  $('toggle').textContent = s?.on ? 'Stop translating' : 'Translate this page';
  $('toggle').classList.toggle('stop', !!s?.on);
  $('state').textContent = s?.on ? (s.error ?? `Translated ${s.done}/${s.total} images`) : '';
}
fillTargets($('target'), settings.target);
const showZh = () => { $('zhField').hidden = $('target').value !== 'vi'; };
showZh();
$('lang').value = settings.lang; $('zhEngine').value = settings.zhEngine; $('auto').checked = settings.sites.includes(origin);
$('toggle').onclick = async () => {
  try { await ask('toggle', { tabId: tab.id }); await refresh(); } catch (e) { $('state').textContent = `Cannot run on this page: ${e.message}`; }
};
$('auto').onchange = async (e) => {
  const { sites } = await getSettings();
  await chrome.storage.local.set({ sites: e.target.checked ? [...new Set([...sites, origin])] : sites.filter((s) => s !== origin) });
  if (e.target.checked && !(await state())?.on) $('toggle').click();
};
const restart = async () => { if ((await state())?.on) { await ask('toggle', { tabId: tab.id }); await ask('toggle', { tabId: tab.id }); refresh(); } };
for (const k of ['lang', 'target', 'zhEngine']) $(k).onchange = async (e) => {
  await chrome.storage.local.set({ [k]: e.target.value });
  showZh(); await restart();
};
const hasKey = !!settings.orKey;
const showAi = () => { $('aiNote').textContent = $('aiAuto').checked ? 'Uses one AI request for each image you scroll to.' : ''; };
$('aiAuto').checked = settings.aiAuto && hasKey;
showAi();
$('aiAuto').onchange = async (e) => {
  if (!hasKey) { e.target.checked = false; $('aiNote').textContent = 'Add an API key in Settings first.'; return; }
  await chrome.storage.local.set({ aiAuto: e.target.checked });
  showAi(); await restart();
};
chrome.commands.getAll().then((all) => { $('keys').textContent = all.find((c) => c.name === 'toggle')?.shortcut ?? ''; });
$('options').onclick = () => chrome.runtime.openOptionsPage();
refresh(); setInterval(refresh, 800);
// What is left on the OpenRouter key; the details are in Settings
if (hasKey) {
  $('limitRows').hidden = false;
  drawLimits($('limitRows'), [{ name: 'AI limits', brief: 'Checking…' }], true);
  keyInfo(settings.orKey).then((d) => drawLimits($('limitRows'), limitRows(d), true), (e) => drawLimits($('limitRows'), [{ name: 'AI limits', brief: e.message, state: 'out' }], true));
}
