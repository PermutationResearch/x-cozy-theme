// Runs on x.com. Owns the background layer, applies settings, and tags X's
// layout (left rail, nav, logo, compose, account) with data-xc attributes so
// theme.css can style them without relying on X's generated class names.
var XCApp = (() => {
  const { KEYS, DEFAULTS, FONTS, cssVars, store, bgKey, loadSettings, loadLibrary, pickBackgroundId } = XC;
  const html = document.documentElement;
  // Parts of X (Chat) may load in an embedded frame. Frames only get
  // recolored: the backdrop, effects and Studio live in the top page.
  const IS_FRAME = window.top !== window;
  // Other *.x.com sites (developer docs, help center) are left alone when
  // opened directly; subdomains only matter as frames inside x.com. X frames
  // embedded in any other page (Chrome's New Tab page, embeds on other sites)
  // are left alone too: there they can't even load the extension's fonts.
  const X_HOST = /^(www\.)?(x|twitter)\.com$/;
  const ancestors = location.ancestorOrigins;
  const topHost = ancestors && ancestors.length
    ? (() => { try { return new URL(ancestors[ancestors.length - 1]).hostname; } catch { return ''; } })()
    : null; // unknown in this browser: keep theming
  if ((!IS_FRAME && !X_HOST.test(location.hostname)) || (IS_FRAME && topHost !== null && !X_HOST.test(topHost))) {
    return { apply() {}, ensureFont() {}, alive: () => true, layoutReport: () => '', settings: { ...DEFAULTS }, library: [], shownId: null };
  }
  if (IS_FRAME) html.classList.add('xc-frame');

  // ---- layers that live on <html>, outside React's tree --------------------
  const layer = document.createElement('div');
  layer.id = 'xc-bg';
  const media = document.createElement('div');
  media.id = 'xc-bg-media';
  const dim = document.createElement('div');
  dim.id = 'xc-bg-dim';
  layer.append(media, dim);
  if (!IS_FRAME) XCEffects.attach(layer);

  const customStyle = document.createElement('style');
  customStyle.id = 'xc-custom';

  // A full-height color layer over X's content area. With mix-blend-mode it
  // lifts X's black up to the theme color (lighten) or pulls X's white down
  // to it (darken), while text, icons and media keep their contrast. It
  // works on the final picture, so it doesn't matter how X builds the page.
  // It is split into up to four strips so it never covers an embedded frame:
  // X Chat ignores clicks while anything is painted over it.
  const strips = [0, 1, 2, 3].map(() => {
    const d = document.createElement('div');
    d.className = 'xc-blend';
    d.hidden = true;
    return d;
  });

  const mount = () => {
    if (!IS_FRAME && !layer.isConnected) html.appendChild(layer);
    if (!IS_FRAME) for (const d of strips) if (!d.isConnected) html.appendChild(d);
    if (!customStyle.isConnected) html.appendChild(customStyle);
  };
  mount();
  setInterval(mount, 2000);

  let settings = { ...DEFAULTS };
  let library = [];

  // Is X itself in a dark display mode? X paints <body> with its page color.
  function xIsDark() {
    const raw = (document.body && document.body.style.backgroundColor) || '';
    const m = raw.match(/\d+/g);
    if (m && m.length >= 3) return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2] < 128;
    const t = html.getAttribute('data-theme');
    if (t) return t === 'dark';
    return matchMedia('(prefers-color-scheme: dark)').matches;
  }

  const OWN_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*(x|twitter)\.com$/;
  const CHAT_ROUTE = /^\/(i\/chat|messages)(\/|$)/;

  // Embedded frames big enough to be app content (X Chat may be one). The
  // blend layer leaves a gap around all of them: X Chat ignores clicks while
  // anything is painted over its frame. Same-site frames are recolored by
  // paint.js from out here; other-site ones need the popup's permission.
  function foreignFrames() {
    const out = [];
    for (const f of document.querySelectorAll('iframe')) {
      const r = f.getBoundingClientRect();
      if (r.width < 200 || r.height < 200) continue;
      let same = false;
      try { same = !!f.contentDocument; } catch {}
      let origin = null;
      if (!same) try { origin = new URL(f.getAttribute('src') || '', location.href).origin; } catch {}
      out.push({ rect: r, origin });
    }
    return out;
  }

  // Remember where Chat's frame loads from, so the popup can ask Chrome for
  // permission to recolor inside it. x.com's own subdomains are already covered.
  const reported = new Set();
  function reportOrigins(frames) {
    if (!CHAT_ROUTE.test(location.pathname)) return;
    const fresh = frames.map((f) => f.origin).filter((o) => o && /^https:/.test(o) && !OWN_ORIGIN.test(o) && !reported.has(o));
    if (!fresh.length) return;
    fresh.forEach((o) => reported.add(o));
    store.get('xcFrameOrigins').then((got) => {
      const all = [...new Set([...(got.xcFrameOrigins || []), ...fresh])];
      store.set({ xcFrameOrigins: all });
    });
  }

  // Hint shown on Messages when it loads from another site we haven't been
  // allowed into yet: the popup's button is the only place Chrome lets an
  // extension ask for that access.
  let granted = [];
  store.get('xcFrameGranted').then((g) => { granted = g.xcFrameGranted || []; });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === 'local' && c.xcFrameGranted) granted = c.xcFrameGranted.newValue || [];
  });
  let hintHost = null, hintDismissed = false;
  function updateHint(frames) {
    const needs = !IS_FRAME && settings.enabled !== false && CHAT_ROUTE.test(location.pathname) && !hintDismissed
      && frames.some((f) => f.origin && /^https:/.test(f.origin) && !OWN_ORIGIN.test(f.origin) && !granted.includes(f.origin));
    if (!needs) { if (hintHost) hintHost.hidden = true; return; }
    if (!hintHost) {
      hintHost = document.createElement('div');
      hintHost.id = 'xc-hint';
      const root = hintHost.attachShadow({ mode: 'open' });
      root.innerHTML = `
        <style>
          :host { all: initial; position: fixed; top: 14px; left: 50%; transform: translateX(-50%); z-index: 2147483002; }
          :host([hidden]) { display: none; }
          div { display: flex; align-items: center; gap: 10px; padding: 9px 10px 9px 16px; border-radius: 999px;
            background: var(--xc-accent, #8f74d8); color: var(--xc-on-accent, #fff);
            font: 600 13px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; box-shadow: 0 8px 30px rgba(0,0,0,.35); }
          button { all: unset; cursor: pointer; width: 22px; height: 22px; border-radius: 50%; text-align: center; line-height: 22px; background: rgba(0,0,0,.18); }
        </style>
        <div role="status">To theme Messages: click the X Cozy Theme icon in Chrome's toolbar, then “Allow recoloring inside Chat”.<button aria-label="Dismiss">✕</button></div>`;
      root.querySelector('button').addEventListener('click', () => { hintDismissed = true; hintHost.hidden = true; });
      html.appendChild(hintHost);
    }
    hintHost.hidden = false;
  }

  let blendState = 'off';
  let blendHoles = 0;
  function place(d, x, y, w, h) {
    if (w <= 0 || h <= 0) { d.hidden = true; return; }
    Object.assign(d.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    d.hidden = false;
  }
  function updateBlend() {
    if (IS_FRAME) return;
    const s = settings;
    const frames = foreignFrames();
    reportOrigins(frames);
    updateHint(frames);
    const wanted = s.enabled !== false && (s.blend === 'always' || (s.blend === 'chat' && CHAT_ROUTE.test(location.pathname)));
    // Lighten only works when the theme panel is dark like X's black, and
    // darken only when it's light like X's white. Otherwise text would vanish.
    const dark = xIsDark();
    const match = XC.isDark(s.panel) === dark;
    blendState = !wanted ? 'off' : match ? 'on' : 'mismatch';
    if (blendState !== 'on') { strips.forEach((d) => { d.hidden = true; }); return; }
    for (const d of strips) {
      d.style.backgroundColor = s.panel;
      d.style.mixBlendMode = dark ? 'lighten' : 'darken';
    }
    const rail = document.querySelector('[data-xc="rail"]');
    const L = rail ? Math.max(0, Math.round(rail.getBoundingClientRect().right)) : 0;
    const W = innerWidth, H = innerHeight;
    blendHoles = frames.length;
    if (!frames.length) {
      place(strips[0], L, 0, W - L, H);
      for (const d of strips.slice(1)) d.hidden = true;
      return;
    }
    // One hole around all foreign frames; strips above, below, left and right of it.
    const x1 = Math.max(L, Math.floor(Math.min(...frames.map((f) => f.rect.left))));
    const y1 = Math.max(0, Math.floor(Math.min(...frames.map((f) => f.rect.top))));
    const x2 = Math.min(W, Math.ceil(Math.max(...frames.map((f) => f.rect.right))));
    const y2 = Math.min(H, Math.ceil(Math.max(...frames.map((f) => f.rect.bottom))));
    place(strips[0], L, 0, W - L, y1);
    place(strips[1], L, y2, W - L, H - y2);
    place(strips[2], L, y1, x1 - L, y2 - y1);
    place(strips[3], x2, y1, W - x2, y2 - y1);
  }
  setInterval(updateBlend, 800);
  addEventListener('resize', updateBlend);

  // ---- background ----------------------------------------------------------
  let shownId, shuffleId, bgUrl;

  function dataUrlToBlob(dataUrl) {
    const comma = dataUrl.indexOf(',');
    const mime = (dataUrl.slice(0, comma).match(/data:([^;,]+)/) || [])[1] || 'application/octet-stream';
    const bin = atob(dataUrl.slice(comma + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  function showBackground(bg) {
    if (bgUrl) URL.revokeObjectURL(bgUrl);
    bgUrl = null;
    media.replaceChildren();
    media.style.backgroundImage = '';
    media.classList.toggle('xc-sky', !bg);
    if (!bg) return;
    // X's CSP allows blob: for images and video, but not arbitrary hosts.
    bgUrl = URL.createObjectURL(dataUrlToBlob(bg.data));
    if (bg.type === 'video') {
      const video = document.createElement('video');
      Object.assign(video, { src: bgUrl, autoplay: true, loop: true, muted: true, playsInline: true });
      video.setAttribute('muted', '');
      media.appendChild(video);
      video.play().catch(() => {});
    } else {
      media.style.backgroundImage = `url("${bgUrl}")`;
    }
  }

  async function syncBackground() {
    let id;
    if (settings.bgMode === 'shuffle') {
      if (!library.some((b) => b.id === shuffleId)) shuffleId = pickBackgroundId(settings, library);
      id = shuffleId;
    } else {
      id = pickBackgroundId(settings, library);
    }
    if (id === shownId) return;
    shownId = id;
    const bg = id ? (await store.get(bgKey(id)))[bgKey(id)] : null;
    if (shownId === id) showBackground(bg && bg.data ? bg : null);
  }
  setInterval(() => { if (settings.bgMode === 'daynight') syncBackground(); }, 60000);

  // Parallax: the background leans a few pixels toward the cursor.
  let px = 0, py = 0, pRaf = 0;
  addEventListener('mousemove', (e) => {
    if (settings.bgMotion !== 'parallax') return;
    px = (e.clientX / innerWidth - 0.5) * -24;
    py = (e.clientY / innerHeight - 0.5) * -16;
    if (!pRaf) pRaf = requestAnimationFrame(() => {
      pRaf = 0;
      layer.style.setProperty('--xc-px', `${px.toFixed(1)}px`);
      layer.style.setProperty('--xc-py', `${py.toFixed(1)}px`);
    });
  }, { passive: true });

  // ---- fonts ---------------------------------------------------------------
  // FontFace with raw bytes sidesteps X's font-src policy entirely. The bytes
  // come through background.js: x.com's connect-src blocks fetching
  // chrome-extension: URLs from here. A failed font stays in the map, so it's tried once per page load instead
  // of again on every settings change or Studio open; X's own font shows.
  // After the extension is reloaded, scripts left in already-open tabs can't
  // reach its files any more, and Chrome throws "Extension context
  // invalidated" on any chrome.runtime access. The copy injected on the next
  // page load does the work instead.
  const extensionAlive = () => {
    try { return !!chrome.runtime.id; } catch { return false; }
  };
  const loadedFonts = new Map();
  function ensureFont(key) {
    const f = FONTS[key];
    if (!f || !f.file || loadedFonts.has(key) || !extensionAlive()) return;
    const p = XC.readFile(f.file, 'base64')
      .then((b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer)
      .then((buf) => new FontFace(f.family, buf, { weight: f.weight, display: 'swap' }).load())
      .then((face) => document.fonts.add(face))
      .catch((e) => {
        if (!extensionAlive()) return; // reloaded mid-request
        console.warn(`[X Cozy Theme] font "${key}" (${f.file}) failed to load: ${e && e.message ? e.message : e}`);
      });
    loadedFonts.set(key, p);
  }

  // ---- apply ---------------------------------------------------------------
  const FLAG_CLASSES = {
    hideGrok: 'xc-hide-grok', hidePremium: 'xc-hide-premium', hideTrends: 'xc-hide-trends',
    hideWhoToFollow: 'xc-hide-wtf', hideRightColumn: 'xc-hide-right', hideMetrics: 'xc-hide-metrics',
    birdLogo: 'xc-bird', wideFeed: 'xc-wide',
  };

  function apply(next) {
    const prev = settings;
    settings = { ...DEFAULTS, ...next };
    const s = settings;
    const vars = cssVars(s);
    for (const [k, v] of Object.entries(vars)) html.style.setProperty(k, v);
    XCPaint.setVars(vars);

    const font = FONTS[s.font];
    if (font && font.family) {
      ensureFont(s.font);
      html.style.setProperty('--xc-font', font.file ? `"${font.family}"` : font.family);
    } else {
      html.style.removeProperty('--xc-font');
    }
    const cls = html.classList;
    cls.toggle('xc-on', s.enabled !== false);
    cls.toggle('xc-font', !!(font && font.family));
    for (const [k, c] of Object.entries(FLAG_CLASSES)) cls.toggle(c, !!s[k]);
    for (const n of ['pill', 'labeled', 'classic']) cls.toggle(`xc-nav-${n}`, s.navStyle === n);
    for (const m of ['drift', 'parallax']) cls.toggle(`xc-motion-${m}`, s.bgMotion === m);

    const css = s.enabled !== false ? s.customCss : '';
    if (customStyle.textContent !== css) customStyle.textContent = css;
    XCEffects.set(s.enabled !== false ? s.effect : 'none', s.effectAmount);
    XCPaint.setEnabled(s.enabled !== false);

    if (prev.bgMode !== s.bgMode) shuffleId = null;
    syncBackground();
    tagSoon();
    updateBlend();
    if (!IS_FRAME && typeof XCStudio !== 'undefined') XCStudio.sync(s);
  }

  // ---- layout tagging --------------------------------------------------------
  const NAV_HREFS = ['/home', '/explore', '/notifications', '/i/chat', '/messages', '/i/bookmarks'];

  function mark(el, name) {
    if (el && el.dataset.xc !== name) el.dataset.xc = name;
  }

  function commonAncestor(nodes) {
    if (!nodes.length) return null;
    let a = nodes[0].parentElement;
    while (a && !nodes.every((n) => a.contains(n))) a = a.parentElement;
    return a;
  }

  // Inside a nav link, hide text-only branches that sit beside the icon.
  // Short numbers are notification badges: they stay, tagged data-xc-badge.
  function markLabels(node) {
    for (const child of node.children) {
      if (child.tagName.toLowerCase() === 'svg') continue;
      if (child.querySelector('svg, img')) { markLabels(child); continue; }
      const text = child.textContent.trim();
      const badge = /^\d+\+?$/.test(text);
      if (badge && child.dataset.xcBadge !== '1') child.dataset.xcBadge = '1';
      if (!badge && child.dataset.xcBadge) delete child.dataset.xcBadge;
      if (text && !badge && child.dataset.xcLabel !== '1') child.dataset.xcLabel = '1';
    }
  }

  // Search suggestion lists. X's older app draws them in its base color,
  // which legacy.js turns see-through, so they get tagged for a solid fill.
  // Found by the search input's aria-controls, or else by what is drawn right
  // under the focused search field, whatever X's markup looks like.
  const tagPop = (el) => { if (el && el.dataset.xcPop !== '1') el.dataset.xcPop = '1'; };
  function markPopups() {
    for (const input of document.querySelectorAll('input[aria-controls], input[aria-owns]')) {
      const id = input.getAttribute('aria-controls') || input.getAttribute('aria-owns');
      tagPop(id && document.getElementById(id));
    }
    const input = document.activeElement;
    if (!input || input.tagName !== 'INPUT') return;
    const hint = `${input.type} ${input.getAttribute('role') || ''} ${input.getAttribute('aria-label') || ''} ${input.placeholder || ''} ${input.dataset.testid || ''}`;
    if (!/search|combobox/i.test(hint)) return;
    const field = input.getBoundingClientRect();
    // A suggestion box starts below the field (the focus ring around the
    // field doesn't) and is about as wide as it.
    const isBox = (r) => r.top >= field.bottom - 8 && r.width >= field.width * 0.6 && r.height >= 40;

    // Take what's on top just under the field: the topmost element there and
    // its ancestors, up to the outermost one that is still the box. Stop at
    // the field's own container, or where the stack drops into the page
    // underneath (an element that isn't an ancestor of the previous one).
    // Only a box floating over the page counts, so with the box closed the
    // page's own content (tabs, sticky headers) is left alone.
    const y = field.bottom + 24;
    if (y >= innerHeight) return;
    let best = null, prev = null, floating = false, overPage = false;
    for (const el of document.elementsFromPoint(field.left + field.width / 2, y)) {
      if (el === document.body || el === html || el.contains(input)) break;
      if (prev && !el.contains(prev)) { overPage = true; break; }
      const r = el.getBoundingClientRect();
      if (r.width > field.width * 1.6 + 40) break;
      const pos = getComputedStyle(el).position;
      if (pos === 'absolute' || pos === 'fixed') floating = true;
      if (isBox(r)) best = el;
      prev = el;
    }
    if (best && (floating || overPage)) tagPop(best);
  }

  function tag() {
    if (!document.body) return;
    if (XCLegacy.active || XCLegacy.detect()) XCLegacy.tag();
    const home = document.querySelector('a[href="/home"]');
    const rail = document.querySelector('aside[class*="layout-width-rail"]') || (home && home.closest('aside, header'));
    if (rail) {
      mark(rail, 'rail');
      let nav = rail.querySelector('nav');
      if (!nav) {
        const links = NAV_HREFS.map((h) => rail.querySelector(`a[href="${h}"]`)).filter(Boolean);
        nav = links.length >= 2 ? commonAncestor(links) : null;
      }
      if (nav) {
        mark(nav, 'nav');
        for (const a of nav.querySelectorAll('a[href], button')) markLabels(a);
      }
      const logo = [...rail.querySelectorAll('a[href="/home"], a[href="/"]')]
        .find((a) => !(nav && nav.contains(a)) && a.querySelector('svg'));
      mark(logo, 'logo');
      const compose = rail.querySelector('a[href^="/compose/post"], a[href="/compose/tweet"]');
      mark(compose, 'compose');
      const account = [...rail.querySelectorAll('button, [role="button"]')]
        .filter((b) => !(nav && nav.contains(b)) && b.querySelector('img')).pop();
      mark(account, 'account');
      if (account) markLabels(account);
    }
    mark(document.querySelector('aside[class*="layout-width-right"], [data-testid="sidebarColumn"]'), 'right');
    markPopups();
    sizeFeed();
    XCPaint.start();
  }

  // ---- wide feed -------------------------------------------------------------
  // The feed keeps its left edge and grows to the right: up to the chosen
  // width, or whatever room is left before the window edge (and the right
  // column, when shown), so the page never scrolls sideways. With less room
  // than X's own 600px, X's sizing stays.
  const SIDEBAR_GAP = 30;
  function sizeFeed() {
    const col = settings.wideFeed && settings.enabled !== false && !IS_FRAME
      && document.querySelector(XCLegacy.active ? '[data-testid="primaryColumn"]' : 'main');
    let width = 0;
    if (col) {
      const side = document.querySelector('[data-xc="right"]');
      const sideRoom = side && side.offsetWidth ? side.offsetWidth + SIDEBAR_GAP : 0;
      const room = Math.floor(innerWidth - col.getBoundingClientRect().left - sideRoom - 16);
      width = Math.min(Number(settings.feedWidth) || 900, room);
    }
    const fit = width > 600;
    html.classList.toggle('xc-wide-fit', fit);
    const value = fit ? `${width}px` : '';
    if (html.style.getPropertyValue('--xc-feed-w') !== value) {
      if (fit) html.style.setProperty('--xc-feed-w', value); else html.style.removeProperty('--xc-feed-w');
    }
  }
  addEventListener('resize', () => sizeFeed());

  let tagTimer = 0;
  function tagSoon() {
    if (tagTimer) return;
    tagTimer = setTimeout(() => { tagTimer = 0; tag(); }, 150);
  }
  new MutationObserver(tagSoon).observe(html, { childList: true, subtree: true });
  // A search box's suggestions can open without adding nodes; re-tag on focus.
  addEventListener('focusin', tagSoon, true);

  // ---- wiring ----------------------------------------------------------------
  apply(DEFAULTS);
  Promise.all([loadSettings(), loadLibrary()]).then(([s, lib]) => {
    library = lib;
    apply(s);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[KEYS.lib]) {
      library = changes[KEYS.lib].newValue || [];
      shownId = undefined;
    }
    if (changes[KEYS.settings]) apply(changes[KEYS.settings].newValue || {});
    else if (changes[KEYS.lib]) syncBackground();
  });

  if (!IS_FRAME) chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg && msg.type === 'xc-open-studio') {
      XCStudio.open();
      reply({ ok: true });
    }
  });

  // Alt+Shift+T opens the Studio, Alt+Shift+X turns the theme on/off.
  addEventListener('keydown', (e) => {
    if (IS_FRAME || !e.altKey || !e.shiftKey || e.metaKey || e.ctrlKey) return;
    if (e.code === 'KeyT') { e.preventDefault(); XCStudio.toggle(); }
    if (e.code === 'KeyX' && extensionAlive()) { e.preventDefault(); XC.saveSettings({ ...settings, enabled: settings.enabled === false }); }
  }, true);

  // ---- click & speed check, for the layout report --------------------------
  // Records what sits under the pointer on each press and whether a click
  // followed, plus how long the page was busy. No text or names.
  const describe = (el) => [
    el.tagName.toLowerCase(),
    el.id && `#${el.id}`,
    el.dataset && el.dataset.xc && `[xc=${el.dataset.xc}]`,
    el.getAttribute && el.getAttribute('data-testid') && `[testid=${el.getAttribute('data-testid')}]`,
    typeof el.className === 'string' && el.className && `.${el.className.split(' ')[0]}`,
  ].filter(Boolean).join('');
  const clickLog = [];
  let longTasks = 0, longMs = 0;
  if (!IS_FRAME) {
    addEventListener('pointerdown', (e) => {
      const top = document.elementsFromPoint(e.clientX, e.clientY).slice(0, 3).map(describe);
      clickLog.push({ top, click: false, waited: 0, at: performance.now() });
      if (clickLog.length > 6) clickLog.shift();
    }, true);
    addEventListener('click', () => {
      const last = clickLog[clickLog.length - 1];
      if (last) { last.click = true; last.waited = Math.round(performance.now() - last.at); }
    }, true);
    try {
      new PerformanceObserver((list) => { for (const e of list.getEntries()) { longTasks++; longMs += e.duration; } })
        .observe({ type: 'longtask', buffered: true });
    } catch {}
  }

  // Outline of the left rail for debugging layout: tags, classes, sizes and
  // link paths only. No visible text, so it's safe to paste into a chat.
  function layoutReport() {
    const lines = [`X Cozy Theme layout report · ${location.pathname} · ${innerWidth}x${innerHeight}`];
    const walk = (el, depth, max = 9) => {
      if (depth > max || lines.length > 400) return;
      const r = el.getBoundingClientRect();
      const cls = typeof el.className === 'string' ? el.className.slice(0, 140) : '';
      const bits = [
        el.tagName.toLowerCase(),
        el.dataset.xc && `xc=${el.dataset.xc}`,
        el.dataset.xcLabel && 'label',
        el.getAttribute('role') && `role=${el.getAttribute('role')}`,
        el.tagName === 'A' && `href=${/^\/(home|explore|notifications|messages|compose|i\/)/.test(el.getAttribute('href') || '') ? el.getAttribute('href') : '/…'}`,
        `${Math.round(r.width)}x${Math.round(r.height)}`,
        cls && `"${cls}"`,
      ].filter(Boolean);
      lines.push('  '.repeat(depth) + bits.join(' '));
      if (el.tagName.toLowerCase() === 'svg') return;
      for (const c of el.children) walk(c, depth + 1, max);
    };
    const ps = XCPaint.stats;
    lines.push(`Speed: page busy ${longTasks} times (${Math.round(longMs)} ms) · recolor scanner ${ps.runs} runs, ${Math.round(ps.ms)} ms total, longest ${Math.round(ps.maxMs)} ms, ${XCPaint.queued} waiting`);
    lines.push(`Color layer: ${blendState}, gaps around ${blendHoles} frame(s)`);
    lines.push(`Recent presses (top 3 elements under pointer → did a click follow):`);
    for (const c of clickLog) lines.push(`  ${c.top.join(' > ')} → ${c.click ? `click, ${c.waited} ms` : 'NO CLICK'}`);
    const frames = [...document.querySelectorAll('iframe')];
    lines.push(`main element: ${document.querySelector('main') ? 'yes' : 'NO'} · legacy app: ${XCLegacy.active ? 'yes' : 'no'}`);
    lines.push(`Frames: ${frames.length}`);
    for (const f of frames.slice(0, 8)) {
      const r = f.getBoundingClientRect();
      let src = f.getAttribute('src');
      if (!src) src = f.hasAttribute('srcdoc') ? '(inline document)' : '(no address)';
      else try { const u = new URL(src, location.href); src = u.origin + u.pathname; } catch {}
      lines.push(`  iframe ${Math.round(r.width)}x${Math.round(r.height)} ${src}`);
    }
    const hosts = [...document.querySelectorAll('*')].filter((e) => e.tagName.includes('-') && (e.shadowRoot || (chrome.dom && chrome.dom.openOrClosedShadowRoot && chrome.dom.openOrClosedShadowRoot(e))));
    lines.push(`Sealed components: ${hosts.length}`);
    for (const h of hosts.slice(0, 8)) { const r = h.getBoundingClientRect(); lines.push(`  ${h.tagName.toLowerCase()} ${Math.round(r.width)}x${Math.round(r.height)}`); }
    const painted = document.querySelectorAll('[data-xc-bg]').length;
    lines.push(`Repainted surfaces: ${painted}`);
    const scopes = [...document.querySelectorAll('body [data-theme], body .dark-theme, body .light-theme')];
    lines.push(`Theme scopes inside the page: ${scopes.length}`);
    for (const el of scopes.slice(0, 10)) {
      lines.push(`  ${el.tagName.toLowerCase()} data-theme=${el.getAttribute('data-theme')} "${String(el.className).slice(0, 100)}"`);
    }
    const sections = [['LEFT RAIL', '[data-xc="rail"]', 9], ['RIGHT COLUMN', '[data-xc="right"]', 5], ['MAIN', 'main', 4]];
    for (const [title, sel, depth] of sections) {
      const el = document.querySelector(sel);
      lines.push(`--- ${title} ---`);
      if (el) walk(el, 0, depth); else lines.push('not found');
    }
    return lines.join('\n');
  }

  return {
    apply,
    ensureFont,
    alive: extensionAlive,
    layoutReport,
    get settings() { return settings; },
    get library() { return library; },
    get shownId() { return shownId; },
    get blendState() { return blendState; },
    get blendHoles() { return blendHoles; },
  };
})();
