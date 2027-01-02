(() => {
  if (window.__rawManga) return;
  window.__rawManga = true;

  const MIN = 220; // skip icons and avatars
  const AHEAD = 2500; // translate pages about to scroll into view (px)
  const KEEP = 40; // images no longer shown whose translation is kept, for going back
  let on = false, host, root, popover, running = 0, timer, canvasTimer, mutations, packWarned = false, autoBusy = false, autoPaused = false;
  const items = new Map(); // element -> { e, key, memo, layer, state, data }
  const away = new Map(); // memo -> the item of an image the reader has turned away from; e is null
  const known = () => [...items.values(), ...away.values()];

  const ask = async (type, data = {}) => {
    const r = await chrome.runtime.sendMessage({ to: 'sw', type, ...data });
    if (!r) throw new Error('The extension just restarted. Please try again.');
    if (r.error) throw new Error(r.error);
    return r.value;
  };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

  const CSS = `
    :host { all: initial; }
    .layer { position: absolute; pointer-events: none; }
    .status { position: absolute; top: 8px; left: 8px; max-width: 45%; padding: 5px 10px; border-radius: 6px; background: #17151c; color: #fff; font: 600 12px/1.4 "Segoe UI", system-ui, sans-serif; box-shadow: 0 0 0 1px #fff6; }
    .status.error { background: #9c1f18; }
    .tools { position: absolute; top: 8px; right: 8px; display: flex; gap: 6px; z-index: 1; }
    .badge { padding: 5px 9px; border-radius: 6px; background: #fff; color: #17151c; font: 600 12px/1.4 "Segoe UI", system-ui, sans-serif; box-shadow: 0 0 0 1px #17151c66; }
    .badge.ai::before, .badge.busy::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 50%; background: #ffd21f; box-shadow: 0 0 0 1.5px #17151c; }
    .tool { padding: 5px 10px; border: 0; border-radius: 6px; background: #17151c; color: #fff; font: 600 12px/1.4 "Segoe UI", system-ui, sans-serif; box-shadow: 0 0 0 1px #fff6; pointer-events: auto; cursor: pointer; }
    .tool.ai { background: #ffd21f; color: #17151c; box-shadow: 0 0 0 2px #17151c; }
    .tool:hover { background: #3a3742; } .tool.ai:hover { background: #ffdf5c; } .tool:focus-visible { outline: 2px solid #fff; box-shadow: 0 0 0 4px #17151c; } .tool:disabled { cursor: wait; filter: grayscale(1) brightness(.8); }
    .layer.raw .patch, .layer.raw .text { visibility: hidden; }
    .patch { position: absolute; border-radius: 4px; }
    .text { position: absolute; display: flex; align-items: center; justify-content: center; text-align: center; pointer-events: auto; cursor: pointer;
      font-family: "Segoe UI", system-ui, sans-serif; font-weight: 700; line-height: 1.18; overflow-wrap: break-word; }
    .text:hover { outline: 2px solid #17151c; outline-offset: 2px; border-radius: 6px; box-shadow: 0 0 0 7px #ffd21f; }
    .pop { --bg: #fff; --fg: #17151c; --dim: #56535f; --line: #a5a2ad; --edge: #17151c; --btn: #17151c; --bad: #b3261e; --focus: #17151c;
      position: fixed; z-index: 2; width: 320px; box-sizing: border-box; padding: 12px 14px 14px; border: 2px solid var(--edge); border-radius: 8px; background: var(--bg); color: var(--fg); box-shadow: 0 10px 30px #0007; font: 13px/1.45 "Segoe UI", system-ui, sans-serif; pointer-events: auto; }
    @media (prefers-color-scheme: dark) { .pop { --bg: #1b1a21; --fg: #f3f2f6; --dim: #b0adba; --line: #5b5866; --edge: #5b5866; --btn: #ffd21f; --bad: #ff9d94; --focus: #ffd21f; color-scheme: dark; } }
    .pop * { box-sizing: border-box; font: inherit; color: inherit; }
    .pop label { display: block; margin: 12px 0 4px; color: var(--dim); font-size: 12px; }
    .pop textarea, .pop input { width: 100%; padding: 7px 9px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); } .pop textarea { display: block; resize: vertical; }
    .pop .head { display: flex; align-items: center; gap: 2px; } .pop .head label { margin: 0 auto 0 0; }
    .pop .src { max-height: 90px; overflow: auto; user-select: text; font-size: 15px; }
    .row { display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap; } label + .row { margin-top: 0; }
    .pop button { padding: 6px 10px; border: 1px solid var(--line); border-radius: 6px; background: none; font-weight: 600; cursor: pointer; }
    .pop button:hover:not(:disabled) { border-color: var(--fg); }
    .pop .head button { padding: 3px 7px; border-color: transparent; font-size: 12px; text-decoration: underline; text-underline-offset: 3px; }
    .pop button.main, .pop button.main:hover:not(:disabled) { background: #ffd21f; border: 2px solid var(--btn); color: #17151c; width: 100%; font-weight: 700; } .pop button.main:hover:not(:disabled) { background: #ffdf5c; }
    .pop button:disabled { opacity: .5; cursor: wait; }
    .pop button:focus-visible, .pop textarea:focus-visible, .pop input:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
    .note { margin-top: 10px; color: var(--dim); font-size: 12px; } .note.error { color: var(--bad); }`;

  function mount() {
    host = document.createElement('div');
    host.style.cssText = 'all:initial;position:absolute;top:0;left:0;width:0;height:0;z-index:999';
    root = host.attachShadow({ mode: 'closed' });
    root.append(el('style', '', CSS));
    document.documentElement.append(host);
  }

  // Actual box of the image content, including object-fit: contain
  function contentRect(e) {
    const r = e.getBoundingClientRect();
    const w = e.naturalWidth || e.width, h = e.naturalHeight || e.height, cs = getComputedStyle(e);
    const px = (k) => parseFloat(cs[k]) || 0;
    let x = r.left + px('borderLeftWidth') + px('paddingLeft'), y = r.top + px('borderTopWidth') + px('paddingTop');
    let bw = r.width - px('borderLeftWidth') - px('paddingLeft') - px('borderRightWidth') - px('paddingRight');
    let bh = r.height - px('borderTopWidth') - px('paddingTop') - px('borderBottomWidth') - px('paddingBottom');
    if (/contain|scale-down/.test(cs.objectFit) && w && h) {
      const s = Math.min(bw / w, bh / h);
      x += (bw - w * s) / 2; y += (bh - h * s) / 2; bw = w * s; bh = h * s;
    }
    return { x, y, w: bw, h: bh, shown: r.width >= MIN && r.height >= MIN && cs.visibility !== 'hidden' };
  }

  function digest(data) {
    const at = typeof data === 'string' ? (i) => data.charCodeAt(i) : (i) => data[i];
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < data.length; i++) { const c = at(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    return `${data.length}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
  }

  // A reader can draw the next page on the same canvas without any sign in the document, so a canvas is known by a small copy of it
  const drawn = new WeakMap(); // canvas -> { key, since }
  let pen;
  function look(c) {
    let key = 'canvas';
    try {
      pen ??= Object.assign(document.createElement('canvas'), { width: 64, height: 64 }).getContext('2d', { willReadFrequently: true });
      pen.imageSmoothingQuality = 'high';
      pen.clearRect(0, 0, 64, 64); pen.drawImage(c, 0, 0, 64, 64);
      key = `canvas ${c.width}x${c.height} ${digest(pen.getImageData(0, 0, 64, 64).data)}`;
    } catch { pen = null; /* the site blocks access to it, and now to the copy too */ }
    if (drawn.get(c)?.key !== key) drawn.set(c, { key, since: performance.now() });
    return key;
  }
  // Still being drawn, fading or animated: wait until it stays the same
  const steady = (c) => performance.now() - drawn.get(c).since >= 250;
  function watchCanvases() {
    if (document.hidden) return;
    let changed = false;
    for (const c of document.querySelectorAll('canvas')) {
      if (distance(c) > AHEAD || !contentRect(c).shown) continue;
      const key = look(c), it = items.get(c);
      if (it ? it.key !== key : steady(c) || away.has(key)) changed = true;
    }
    if (changed) scan();
  }

  const keyOf = (e) => (e instanceof HTMLImageElement ? e.currentSrc || e.src : drawn.get(e)?.key ?? look(e));
  // What an image is remembered by. The size is part of it in case a site shows another image under the same address.
  const memoOf = (e, key) => (e instanceof HTMLImageElement ? `${key.startsWith('data:') ? digest(key) : key} ${e.naturalWidth}x${e.naturalHeight}` : key);

  // Lines without a language pack are not worth keeping: the pack may be there next time
  const worthKeeping = (it) => !it.old && (it.state === 'busy' || (it.state === 'done' && (it.aiBusy || it.autoDone || !it.data.regions.some((r) => r.engine === 'none'))));
  // The element is gone or shows another image. Work that is still running goes on and is there when the image comes back.
  function leave(e, it) {
    it.layer.remove(); items.delete(e); it.e = null;
    if (!worthKeeping(it)) return;
    away.delete(it.memo); away.set(it.memo, it);
    for (const [memo, x] of away) {
      if (away.size <= KEEP) break;
      if (x.state !== 'busy' && !x.aiBusy) away.delete(memo);
    }
  }
  function comeBack(e, it, key, memo) {
    away.delete(it.memo);
    Object.assign(it, { e, key, memo, w: null, h: null }); // without a size, place() draws it again
    items.set(e, it); root.append(it.layer);
  }
  // The same image in another element or under another address, translated with the same settings
  const twinOf = (it, among) => among.find((x) => x !== it && !x.old && x.data && x.data.id === it.data.id && x.data.lang === it.data.lang && x.data.target === it.data.target);
  // Settings or names were changed: what is on screen stays, but nothing from before comes back
  function outdated() { away.clear(); for (const it of items.values()) it.old = true; }

  function place() {
    if (!on) return;
    const o = host.getBoundingClientRect();
    for (const [e, it] of items) {
      if (!e.isConnected || it.key !== keyOf(e)) { leave(e, it); continue; }
      const r = contentRect(e);
      it.layer.style.display = r.shown ? '' : 'none';
      if (!r.shown) continue;
      it.layer.style.left = `${r.x - o.left}px`; it.layer.style.top = `${r.y - o.top}px`;
      if (Math.abs((it.w ?? 0) - r.w) > 1 || Math.abs((it.h ?? 0) - r.h) > 1) {
        it.w = r.w; it.h = r.h;
        it.layer.style.width = `${r.w}px`; it.layer.style.height = `${r.h}px`;
        if (it.data) draw(it);
      }
    }
  }

  const distance = (e) => { const r = e.getBoundingClientRect(); return r.bottom < 0 ? -r.bottom * 2 : Math.max(0, r.top); };
  function scan() {
    if (!on) return;
    place();
    const waiting = [];
    let back = false;
    for (const e of document.querySelectorAll('img, canvas')) {
      if (items.has(e)) { const it = items.get(e); if (it.state === 'wait') waiting.push(e); continue; }
      if (e instanceof HTMLImageElement && (!e.complete || e.naturalWidth < MIN)) continue;
      if (!contentRect(e).shown) continue;
      const canvas = e instanceof HTMLCanvasElement;
      if (canvas && distance(e) > AHEAD) continue;
      const key = keyOf(e), memo = memoOf(e, key), before = away.get(memo);
      if (before && worthKeeping(before)) { comeBack(e, before, key, memo); back = true; continue; }
      if (canvas && !steady(e)) continue;
      const layer = el('div', 'layer');
      root.append(layer);
      items.set(e, { e, key, memo, layer, state: 'wait' });
      waiting.push(e);
    }
    if (back) place();
    waiting.sort((a, b) => distance(a) - distance(b));
    for (const e of waiting) {
      if (running >= 2 || distance(e) > AHEAD) break;
      work(e, items.get(e));
    }
    autoAi();
  }

  // "Translate with AI" in the popup: one image at a time, only those on screen or just below, and no more after a failure
  async function autoAi() {
    if (autoBusy || autoPaused || document.hidden) return;
    const next = [...items].find(([e, it]) => {
      if (it.state !== 'done' || !it.data.aiAuto || it.aiBusy || it.autoDone || !aiLeft(it)) return false;
      const r = e.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= innerHeight * 1.5) return false;
      // Readers that slide between pages show an image twice for a moment: take over what the AI did for the other one
      const twin = twinOf(it, known().filter((x) => x.aiBusy || x.autoDone));
      if (!twin) return true;
      if (!twin.aiBusy) {
        it.data.regions.forEach((q, i) => { const { result, engine } = twin.data.regions[i]; if (q.engine !== 'manual') Object.assign(q, { result, engine }); });
        it.autoDone = true; it.aiFailed = twin.aiFailed; draw(it);
      }
      return false;
    })?.[1];
    if (!next) return;
    autoBusy = true;
    try { await aiPage(next, true); } catch (e) {
      autoPaused = true;
      for (const it of items.values()) if (it.data) toolbar(it); // offer the button again
      status(next, `${e.message} Automatic AI translation is paused. Press Retry to go on.`, true);
    }
    autoBusy = false;
    if (on) setTimeout(scan);
  }

  const toDataUrl = (blob) => new Promise((ok, fail) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => fail(f.error); f.readAsDataURL(blob); });
  async function imageUrl(e) {
    if (e instanceof HTMLCanvasElement) return e.toDataURL('image/png');
    const src = keyOf(e);
    if (/^(https?|data):/.test(src)) return src;
    try { return await toDataUrl(await (await fetch(src)).blob()); } catch { /* blob was revoked: capture the displayed image instead */ }
    const c = document.createElement('canvas');
    c.width = e.naturalWidth; c.height = e.naturalHeight;
    c.getContext('2d').drawImage(e, 0, 0);
    return c.toDataURL('image/png');
  }

  async function work(e, it, fresh = false) {
    running++; it.state = 'busy'; it.old = false; status(it, 'Translating…');
    if (fresh) toolbar(it);
    try {
      const url = await imageUrl(e);
      // The page was turned in the meantime: this picture must not be remembered as the one before it
      if ((e instanceof HTMLCanvasElement ? look(e) : keyOf(e)) !== it.key) { it.state = 'wait'; return; }
      it.data = await ask('image', { url, fresh });
      it.state = 'done';
      status(it);
      if (fresh) for (const [memo, x] of away) if (x !== it && x.data?.id === it.data.id) away.delete(memo);
      // Seen before under another address, as with readers that make a new one each time
      const before = !fresh && !it.old && it.e && twinOf(it, [...away.values()].filter(worthKeeping));
      if (before) {
        const { e: shown, key, memo } = it;
        it.layer.remove(); it.e = null; before.data.aiAuto = it.data.aiAuto;
        comeBack(shown, before, key, memo); place();
        return;
      }
      if (on && it.e) { place(); draw(it); }
      if (it.data.regions.length && it.data.lang === it.data.target) status(it, 'This page is already in your target language.');
      const missing = it.data.regions.find((r) => r.engine === 'none');
      if (missing && !packWarned) { packWarned = true; status(it, 'No language pack for this pair yet. Click the extension icon, then Settings, to download it.', true); }
    } catch (err) {
      it.state = 'error';
      status(it, err.name === 'SecurityError' ? 'This site blocks access to its images.' : err.message, true);
      if (on && it.e) toolbar(it);
    } finally { running--; if (on) setTimeout(scan); }
  }

  function status(it, text, error) {
    it.status?.remove(); it.status = null;
    if (!text) return;
    it.status = el('div', `status${error ? ' error' : ''}`, text);
    it.layer.append(it.status);
  }

  // Where the lines of an image come from. Lines edited by hand do not count.
  // The AI sometimes skips a line (a sound effect, say); the image still counts as translated by AI.
  function source(it) {
    const lines = it.data.regions.filter((r) => r.engine !== 'manual'), count = (k) => lines.filter((r) => r.engine === k).length;
    if (count('ai') * 2 > lines.length) return 'ai';
    return count('chrome') ? 'chrome' : count('dict') ? 'dict' : '';
  }
  // Whether an AI translation of the whole image is still worth offering
  const aiLeft = (it) => it.data.lang !== it.data.target && (it.aiFailed || source(it) !== 'ai') && it.data.regions.some((r) => !['ai', 'manual'].includes(r.engine));
  let jobs = 0;
  // One click = one AI call for the whole image
  async function aiPage(it, auto = false) {
    if (it.aiBusy || it.state === 'busy') throw new Error('This page is already being translated. Please wait.');
    it.aiBusy = it.autoDone = true; it.aiFailed = false; it.job = ++jobs; toolbar(it);
    const started = Date.now(), seconds = () => Math.round((Date.now() - started) / 1000);
    const { lang, target, width, height, regions } = it.data;
    const waiting = regions.filter((r) => r.engine !== 'manual');
    let got = 0;
    const progress = () => status(it, `AI is translating… ${got}/${waiting.length} lines, ${seconds()} s`);
    // Each line is shown as soon as the AI has finished it
    it.onLine = (index, text) => {
      const r = regions[index];
      if (!r || r.engine === 'manual') return;
      r.result = text; r.engine = 'ai'; got++; draw(it); progress();
    };
    progress();
    const timer = setInterval(progress, 1000);
    try {
      const pct = (a, b, size) => Math.round(((a + b) / 2 / size) * 100);
      const out = await ask('aiPage', { auto, lang, target, job: it.job, regions: regions.map((r) => ({ text: r.text, x: pct(r.box[0], r.box[2], width), y: pct(r.box[1], r.box[3], height), keep: r.engine === 'manual' })) });
      regions.forEach((r, i) => { if (out.lines[i] && r.engine !== 'manual') { r.result = out.lines[i]; r.engine = 'ai'; } });
      const done = `Translated in ${seconds()} s${out.model ? ` by ${out.model}` : ''}`;
      status(it, done);
      setTimeout(() => { if (it.status?.textContent === done) status(it); }, 8000);
    } catch (e) { it.aiFailed = true; status(it, e.message, true); throw e; } finally { clearInterval(timer); it.aiBusy = false; it.job = it.onLine = null; draw(it); }
  }
  // Read and translate the image again, ignoring cached results. Saved edits and AI lines are kept.
  async function retry(it) {
    const { e } = it;
    if (!e || it.state === 'busy' || it.aiBusy) return;
    closePop(); packWarned = autoPaused = it.autoDone = false;
    ask('autoRestart').catch(() => {});
    await work(e, it, true);
  }
  // Top right corner of the image: who translated it, Retry, AI translate page (only when AI has not done it and will not by itself)
  function toolbar(it) {
    it.tools?.remove();
    it.tools = el('div', 'tools');
    const tool = (text, fn, cls = '') => {
      const b = el('button', `tool ${cls}`, text);
      b.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); if (ev.isTrusted) fn().catch((e) => status(it, e.message, true)); });
      it.tools.append(b);
      return b;
    };
    const busy = !!it.aiBusy || it.state === 'busy';
    const from = it.data && (it.aiBusy ? 'busy' : source(it));
    const badge = { busy: 'AI translating…', ai: 'Translated by AI', chrome: 'Machine translated', dict: 'Dictionary translated' }[from];
    if (badge) it.tools.append(el('div', `badge ${from}`, badge));
    tool('Retry', () => retry(it)).disabled = busy;
    // Hide the translation of this image to see the original text, and bring it back
    if (it.data?.regions.some((r) => r.result)) tool(it.layer.classList.contains('raw') ? 'Show' : 'Hide', async () => {
      closePop(); it.layer.classList.toggle('raw'); toolbar(it);
    }).title = 'Hide or show the translation on this image';
    if (it.data && !it.aiBusy && aiLeft(it) && (!it.data.aiAuto || autoPaused || it.autoDone)) tool('AI translate page', () => aiPage(it), 'ai').disabled = busy;
    it.layer.append(it.tools);
  }

  function draw(it) {
    if (!it.e) return; // drawn when the image is shown again
    toolbar(it);
    it.layer.querySelectorAll('.patch, .text').forEach((n) => n.remove());
    const k = it.w / it.data.width;
    for (const r of it.data.regions) {
      const [x0, y0, x1, y1] = r.box;
      const [cr, cg, cb] = r.bg;
      // Cover only the original text lines; leave the image alone when there is no translation
      if (r.result) for (const [px0, py0, px1, py1] of r.cover) {
        const patch = el('div', 'patch');
        patch.style.cssText = `left:${px0 * k}px;top:${py0 * k}px;width:${(px1 - px0) * k}px;height:${(py1 - py0) * k}px;background:rgb(${cr},${cg},${cb})`;
        it.layer.append(patch);
      }
      // The translation is set horizontally, so use the whole bubble instead of the original text column
      let a = [x0, y0, x1, y1];
      if (r.bubble) {
        const [bx0, by0, bx1, by1] = r.bubble, mx = (bx1 - bx0) * 0.14, my = (by1 - by0) * 0.15;
        a = [Math.min(x0, bx0 + mx), Math.min(y0, by0 + my), Math.max(x1, bx1 - mx), Math.max(y1, by1 - my)];
      }
      // Touching bubbles: do not run into the text of the neighbouring one
      for (const { box: o } of it.data.regions) {
        if (o === r.box || a[0] >= o[2] || a[2] <= o[0] || a[1] >= o[3] || a[3] <= o[1]) continue;
        const cuts = [[3, o[1], y1, a[3] - o[1]], [1, o[3], y0, o[3] - a[1]], [2, o[0], x1, a[2] - o[0]], [0, o[2], x0, o[2] - a[0]]]
          .filter(([side, at, own]) => (side > 1 ? at >= own - 2 : at <= own + 2)).sort((p, q) => p[3] - q[3]);
        if (cuts.length) a[cuts[0][0]] = cuts[0][1];
      }
      const text = el('div', 'text');
      const label = el('span', '', r.result ?? '');
      text.replaceChildren(label);
      const w = (a[2] - a[0]) * k, h = (a[3] - a[1]) * k;
      text.style.cssText = `left:${a[0] * k}px;top:${a[1] * k}px;width:${w}px;height:${h}px;color:${cr * 0.3 + cg * 0.59 + cb * 0.11 > 128 ? '#000' : '#fff'}`;
      text.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); edit(it, r, ev); });
      it.layer.append(text);
      fit(text, label, w, h, r.size * k * 1.05);
    }
  }

  // Never larger than the original lettering, to keep the rhythm of the raw page
  function fit(box, label, w, h, max) {
    let lo = 8, hi = Math.max(12, Math.min(max, h / 1.2));
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2;
      box.style.fontSize = `${mid}px`;
      if (label.offsetHeight <= h && label.offsetWidth <= w + 1 && box.scrollWidth <= w + 1) lo = mid; else hi = mid;
    }
    box.style.fontSize = `${lo}px`;
  }

  function closePop() { popover?.remove(); popover = null; }
  function edit(it, r, ev) {
    closePop();
    const { lang, target } = it.data, pop = (popover = el('div', 'pop'));
    const src = el('div', 'src', r.text);
    const area = el('textarea'); area.rows = 3; area.value = r.result ?? '';
    const note = el('div', 'note');
    const names = { dict: 'dictionary', chrome: 'Chrome translator', ai: 'AI', manual: 'edited by you', none: 'not translated', same: 'already in the target language' };
    const say = (t, error) => { note.textContent = t; note.className = `note${error ? ' error' : ''}`; };
    say(`Source: ${names[r.engine] ?? r.engine}`);
    // The same line on other images follows, so going back does not show the old one
    const show = (v) => {
      area.value = v.text;
      for (const x of new Set([it, ...known()])) if (x.data?.lang === lang && x.data.target === target) {
        const same = x === it ? [r] : x.data.regions.filter((q) => q.text === r.text);
        for (const q of same) { q.result = v.text; q.engine = v.engine; }
        if (same.length) draw(x);
      }
    };
    const button = (text, fn, cls) => {
      const b = el('button', cls, text);
      b.onclick = async () => {
        b.disabled = true; say('Working…');
        try { say((await fn()) ?? `Source: ${names[r.engine]}`); } catch (e) { say(e.message, true); } finally { b.disabled = false; }
      };
      return b;
    };
    const again = async (engine) => {
      const v = await ask('text', { text: r.text, lang, target, engine });
      if (v.error) throw new Error('The Chrome language pack is not downloaded. Open Settings to get it.');
      await ask('forget', { text: r.text, lang, target }); show(v);
    };
    const save = button('Save', async () => {
      const text = area.value.trim();
      await ask('remember', { text: r.text, lang, target, result: text }); show({ text, engine: 'manual' }); return 'Saved. This line will always use your version.';
    }, 'main');
    const saveRow = el('div', 'row'); saveRow.append(save);
    const row = el('div', 'row');
    if (lang === 'zh' && target === 'vi') row.append(button('Dictionary', () => again('dict')));
    row.append(button('Chrome', () => again('chrome')));
    row.append(button('AI translate', async () => { show(await ask('ai', { text: r.text, lang, target, context: it.data.regions.map((x) => x.text) })); }));
    if (aiLeft(it)) row.append(button('AI translate page', async () => { await aiPage(it); area.value = r.result; return 'Page translated by AI.'; }));
    const head = el('div', 'head');
    head.append(el('label', '', 'Original'), button('Settings', async () => { await ask('openOptions'); }), button('Close', async () => { closePop(); }));
    const from = el('input'); from.placeholder = 'Original name'; from.setAttribute('aria-label', 'Original name');
    const to = el('input'); to.placeholder = 'Translated name'; to.setAttribute('aria-label', 'Translated name');
    const nameRow = el('div', 'row'); nameRow.style.flexWrap = 'nowrap';
    nameRow.append(from, to, button('Add', async () => {
      const s = from.value.trim(), t = to.value.trim();
      if (!s || !t || /[=\n]/.test(s + t)) throw new Error('Enter both the original and the translated name.');
      await ask('addName', { source: s, name: t, target });
      // Retranslate the lines that contain this name, except lines edited by hand or translated by AI
      for (const x of known()) {
        if (!x.data) continue;
        for (const q of x.data.regions) if (q.text.includes(s) && !['manual', 'ai'].includes(q.engine)) {
          const v = await ask('text', { text: q.text, lang: x.data.lang, target, engine: q.engine === 'none' ? undefined : q.engine });
          q.result = v.text; q.engine = v.engine;
        }
        draw(x);
      }
      area.value = r.result; return 'Name added.';
    }));
    pop.append(head, src, el('label', '', 'Translation'), area, saveRow, el('label', '', 'Translate again with'), row, el('label', '', 'Add a name'), nameRow, note);
    for (const t of ['keydown', 'keyup', 'keypress', 'click', 'mousedown', 'pointerdown', 'wheel']) pop.addEventListener(t, (e) => { e.stopPropagation(); if (e.key === 'Escape') closePop(); });
    root.append(pop);
    pop.style.left = `${Math.max(8, Math.min(innerWidth - 328, ev.clientX - 160))}px`;
    pop.style.top = `${Math.max(8, Math.min(innerHeight - pop.offsetHeight - 8, ev.clientY + 12))}px`;
    area.focus();
  }

  let raf = 0;
  const moved = () => { raf ||= requestAnimationFrame(() => { raf = 0; scan(); }); };
  const outside = (e) => { if (popover && e.target !== host) closePop(); };
  function start() {
    if (on) return;
    on = true; packWarned = autoPaused = false; mount();
    if (window === top) ask('autoRestart').catch(() => {}); // frames such as ads share the count of the page
    addEventListener('scroll', moved, { capture: true, passive: true });
    addEventListener('resize', moved);
    document.addEventListener('load', moved, true); // the load of an image never reaches the window
    addEventListener('mousedown', outside, true);
    mutations = new MutationObserver(moved);
    mutations.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset', 'style', 'class'] });
    timer = setInterval(scan, 1000); canvasTimer = setInterval(watchCanvases, 300);
    scan();
  }
  function stop() {
    on = false; closePop(); clearInterval(timer); clearInterval(canvasTimer); mutations?.disconnect();
    removeEventListener('scroll', moved, true); removeEventListener('resize', moved);
    document.removeEventListener('load', moved, true); removeEventListener('mousedown', outside, true);
    for (const it of known()) it.e = null;
    items.clear(); away.clear(); host?.remove();
  }
  chrome.runtime.onMessage.addListener((m, s, reply) => {
    if (m.type === 'aiLog') { console.log(`%c[Raw Manga AI]%c ${m.text.replaceAll('%', '%%')}`, 'color:#b58900;font-weight:bold', ''); return; }
    if (m.type === 'aiLine') { known().find((i) => i.job === m.job)?.onLine?.(m.index, m.text); return; }
    if (m.type === 'outdated') { outdated(); return; }
    if (m.type === 'on') start(); else if (m.type === 'off') stop(); else if (m.type !== 'state') return;
    const all = [...items.values()];
    reply({ on, done: all.filter((i) => i.state === 'done').length, total: all.length, error: all.find((i) => i.state === 'error')?.status?.textContent });
  });
})();
