import { routerModels } from './lib/router.js';
import { getSettings } from './lib/settings.js';

// The API key lives in storage.local: keep content scripts from reading it
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

// Claude could be used directly in earlier versions: do not leave its key behind
chrome.runtime.onInstalled.addListener(() => chrome.storage.local.remove(['aiProvider', 'aiKey', 'aiModel']));

let creating;
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  creating ??= chrome.offscreen.createDocument({
    url: 'offscreen.html', reasons: ['WORKERS', 'DOM_PARSER'], justification: 'Read text in comic images and translate it on the device',
  }).finally(() => { creating = null; });
  await creating;
}
async function offscreen(msg) {
  await ensureOffscreen();
  const r = await chrome.runtime.sendMessage({ ...msg, to: 'offscreen' });
  if (!r) throw new Error('The translator is not ready yet. Please try again.');
  if (r.error) throw new Error(r.error);
  return r.value;
}

// Many comic image hosts reject requests without the Referer of the reading page
const refererFor = new Map();
async function allowReferer(imageUrl, pageUrl) {
  const host = new URL(imageUrl).hostname, referer = `${new URL(pageUrl).origin}/`;
  if (refererFor.get(host) === referer) return;
  const rules = await chrome.declarativeNetRequest.getSessionRules();
  const old = rules.find((r) => r.condition.requestDomains?.[0] === host);
  const id = old?.id ?? Math.max(0, ...rules.map((r) => r.id)) + 1;
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [id],
    addRules: [{
      id, condition: { requestDomains: [host], initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest'] },
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'referer', operation: 'set', value: referer }] },
    }],
  });
  refererFor.set(host, referer);
}
let refererQueue = Promise.resolve();

// Which models answer quickly changes over time, so look it up once a day. On failure the saved answer is used.
async function checkRouter() {
  const { orKey, orModel, orChecked } = await getSettings();
  if (!orKey || Date.now() - orChecked < 864e5) return;
  try {
    const { canSkip, fastFree } = await routerModels(AbortSignal.timeout(6000));
    await chrome.storage.local.set({ orCanSkip: canSkip.has(orModel), orFast: fastFree, orChecked: Date.now() });
  } catch { /* offline or the list is unavailable */ }
}
const aiSettings = async () => { await checkRouter(); const { aiThink, orKey, orModel, orCanSkip, orFast } = await getSettings(); return { aiThink, orKey, orModel, orCanSkip, orFast }; };

// Automatic AI translation stops after this many images in a tab, so a page that keeps adding images cannot use up the
// user's requests or credits. Loading a page, turning translation on and pressing Retry start the count again.
const AUTO_LIMIT = 30;
let counting = Promise.resolve();
const countAuto = (tabId, restart) => {
  const key = `auto:${tabId}`;
  const turn = counting.then(async () => {
    const n = restart ? 0 : ((await chrome.storage.session.get(key))[key] ?? 0) + 1;
    if (n > AUTO_LIMIT) throw new Error(`AI has translated ${AUTO_LIMIT} images on this page.`);
    await chrome.storage.session.set({ [key]: n });
  });
  counting = turn.catch(() => {});
  return turn;
};
chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove(`auto:${tabId}`));

// The page or frame that shows the image, not the tab: an ad must not save lines for the site it is on
const siteOf = (sender) => sender.origin ?? new URL(sender.url).origin;

// Pages keep the translations of images the reader has turned away from. After a change of settings or names those are out of date.
async function outdated(except) {
  for (const { id } of await chrome.tabs.query({})) if (id !== except) chrome.tabs.sendMessage(id, { type: 'outdated' }).catch(() => {});
}
chrome.storage.local.onChanged.addListener((changes) => { if (['lang', 'target', 'zhEngine', 'aiAuto', 'orKey'].some((k) => k in changes)) outdated(); });

const fromPage = {
  autoRestart: (msg, sender) => countAuto(sender.tab.id, true),
  async image({ url, fresh }, sender) {
    const { lang, target, zhEngine, aiAuto, orKey } = await getSettings();
    const image = { url, credentials: 'omit' };
    if (/^https?:/.test(url)) {
      const page = sender.url ?? sender.tab.url;
      if (new URL(url).origin === new URL(page).origin) image.credentials = 'include';
      refererQueue = refererQueue.catch(() => {}).then(() => allowReferer(url, page));
      await refererQueue;
    } else if (!url.startsWith('data:image/')) throw new Error('Unsupported image type');
    const data = await offscreen({ type: 'image', image, fresh: !!fresh, settings: { lang, target, zhEngine, site: siteOf(sender) } });
    return { ...data, aiAuto: aiAuto && !!orKey };
  },
  text: ({ text, lang, target, engine }, sender) => offscreen({ type: 'text', text, lang, engine, settings: { target, site: siteOf(sender) } }),
  // The API is called from the offscreen document: Chrome may stop the service worker during a long wait
  ai: async ({ text, lang, target, context }, sender) => offscreen({ type: 'ai', site: siteOf(sender), text, lang, target, context, job: { tabId: sender.tab.id, frameId: sender.frameId }, settings: await aiSettings() }),
  aiPage: async ({ regions, lang, target, job, auto }, sender) => { if (auto) await countAuto(sender.tab.id); return offscreen({ type: 'aiPage', site: siteOf(sender), regions, lang, target, job: { id: job, tabId: sender.tab.id, frameId: sender.frameId }, settings: await aiSettings() }); },
  remember: ({ text, lang, target, result }) => offscreen({ type: 'remember', text, lang, target, result }),
  forget: ({ text, lang, target }, sender) => offscreen({ type: 'forget', site: siteOf(sender), text, lang, target }),
  // The page that adds a name updates its own lines
  addName: async ({ source, name, target }, sender) => { await offscreen({ type: 'addName', source, name, target }); outdated(sender.tab.id); return true; },
  openOptions: () => chrome.runtime.openOptionsPage(),
};
const fromUi = {
  toggle: ({ tabId }) => toggle(tabId),
  reload: async () => { await offscreen({ type: 'reload' }); outdated(); return true; },
  // What the AI is doing, for the console of the page
  aiLog: ({ job, text }) => chrome.tabs.sendMessage(job.tabId, { type: 'aiLog', text }, { frameId: job.frameId }).catch(() => {}),
  // One finished line of an AI page translation, passed on from the offscreen document
  aiLine: ({ job, index, text }) => chrome.tabs.sendMessage(job.tabId, { type: 'aiLine', job: job.id, index, text }, { frameId: job.frameId }).catch(() => {}),
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.to !== 'sw' || sender.id !== chrome.runtime.id) return;
  const ui = sender.url?.startsWith(chrome.runtime.getURL(''));
  const fn = ui ? fromUi[msg.type] : fromPage[msg.type];
  if (!fn) return;
  Promise.resolve().then(() => fn(msg, sender)).then((value) => reply({ value }), (e) => reply({ error: String(e?.message ?? e) }));
  return true;
});

const inject = (tabId) => chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] });
async function send(tabId, type) {
  try { return await chrome.tabs.sendMessage(tabId, { type }, { frameId: 0 }); } catch { return null; }
}
async function toggle(tabId) {
  const state = await send(tabId, 'state');
  if (!state) await inject(tabId);
  await chrome.tabs.sendMessage(tabId, { type: state?.on ? 'off' : 'on' });
  return !state?.on;
}

chrome.commands.onCommand.addListener((name, tab) => { if (name === 'toggle' && tab?.id) toggle(tab.id).catch(() => {}); });
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== 'complete' || !/^https?:/.test(tab.url ?? '')) return;
  const { sites } = await getSettings();
  if (!sites.includes(new URL(tab.url).origin)) return;
  try { await inject(tabId); await chrome.tabs.sendMessage(tabId, { type: 'on' }); } catch { /* the page does not allow script injection */ }
});
