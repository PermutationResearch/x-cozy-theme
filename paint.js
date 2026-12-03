// Repaints whatever X actually renders, judged by computed color.
//
// Parts of X (Chat especially) don't use the stylesheet colors or design
// tokens that legacy.js and theme.css override. So this looks at each
// element's final color: big X-black/white/dim surfaces become a theme
// panel (or see-through if a panel is already behind them), small ones
// become the theme surface, and X's text grays become the theme's text
// colors. Results are stored as data-xc-bg / data-xc-fg attributes.
var XCPaint = (() => {
  const BASE = new Set(['0,0,0', '255,255,255', '21,32,43']);
  const SURFACE = new Set(['247,249,249', '239,243,244', '30,39,50', '39,51,64', '22,24,28', '32,35,39', '24,24,24', '22,22,22']);
  const TEXT = new Set(['15,20,25', '231,233,234', '247,249,249']);
  const MUTED = new Set(['83,100,113', '113,118,123', '139,152,165', '110,118,125']);

  // Anything already painted as a theme panel by theme.css or by us.
  const PANEL_ANCESTOR = [
    '[data-xc-bg="panel"]', '[data-xc="col"]', '[data-testid="primaryColumn"]',
    '[data-xc="right"] section', '[data-xc="right"] aside', '[data-xc="right"] form',
    'html:not(.xc-legacy) main',
  ].join(',');
  const SKIP = 'svg, img, video, canvas, picture, #xc-bg, #xc-studio-host, [data-testid="tweetPhoto"], [data-testid="videoPlayer"]';

  const RULES = `
    [data-xc-bg="panel"] { background-color: var(--xc-panel) !important; }
    [data-xc-bg="clear"] { background-color: transparent !important; }
    [data-xc-bg="surface"] { background-color: var(--xc-surface) !important; }
    [data-xc-fg="text"] { color: var(--xc-text) !important; }
    [data-xc-fg="muted"] { color: var(--xc-muted) !important; }
    [data-xc-fg="dark"]:not(#xc-none) { color: #15121d !important; }
    [data-xc-fg="light"]:not(#xc-none) { color: #ffffff !important; }`;

  let enabled = true;
  const docStyle = document.createElement('style');
  docStyle.id = 'xc-paint';
  const shadowStyles = new Set();

  function cssFor(prefix) {
    return enabled ? RULES.replace(/\[data-xc-/g, `${prefix}[data-xc-`) : '';
  }
  function syncStyles() {
    docStyle.textContent = cssFor('html.xc-on ');
    for (const s of shadowStyles) s.textContent = cssFor('');
    for (const st of frameStyles.values()) st.textContent = frameCss();
  }

  // ---- same-origin frames -------------------------------------------------------
  // X can render parts of the app (Chat) inside a frame from x.com itself and
  // rewrite its contents, which loses scripts loaded into it. The page can
  // reach into such frames directly, so they are painted from out here.
  const frameStyles = new Map(); // frame document -> our <style> in it
  let vars = {};
  function frameCss() {
    // Chrome may paint an opaque default color behind a frame's page, so
    // the frame gets the theme's solid panel color instead of see-through.
    return enabled ? `${RULES}\n html, body { background: var(--xc-solid) !important; }` : '';
  }
  function applyVars(doc) {
    for (const [k, v] of Object.entries(vars)) doc.documentElement.style.setProperty(k, v);
    if (vars['--xc-scheme']) doc.documentElement.style.setProperty('color-scheme', vars['--xc-scheme']);
  }
  function adoptFrames() {
    for (const f of document.querySelectorAll('iframe')) {
      let doc = null;
      try { doc = f.contentDocument; } catch {}
      if (!doc || !doc.documentElement) continue;
      let st = frameStyles.get(doc);
      if (st && st.isConnected) continue;
      const fresh = !st;
      st = doc.createElement('style');
      st.textContent = frameCss();
      (doc.head || doc.documentElement).appendChild(st);
      frameStyles.set(doc, st);
      applyVars(doc);
      if (fresh) observer.observe(doc, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
      enqueueTree(doc.body || doc.documentElement);
    }
    for (const doc of frameStyles.keys()) if (!doc.defaultView) frameStyles.delete(doc);
  }
  function setVars(next) {
    vars = next;
    for (const doc of frameStyles.keys()) if (doc.defaultView) applyVars(doc);
  }

  const parse = (v) => {
    const m = v && v.match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
    return m ? { key: `${m[1]},${m[2]},${m[3]}`, r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : parseFloat(m[4]) } : null;
  };
  const parseHex = (v) => {
    const m = v && v.trim().match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i);
    return m ? { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16), a: 1 } : null;
  };

  // ---- readability ---------------------------------------------------------------
  // Text can end up unreadable two ways: X colors it outside its usual grays
  // (pure black in sports cards, dark on a dark theme), or the theme turns
  // X's dark text light while it sits on one of X's white buttons. Text that
  // barely stands out from what's actually behind it gets the theme's text
  // color if that reads well there, else plain dark or light ink.
  // (The :not(#xc-none) in the ink rules only adds weight, so they beat
  // legacy.js's recolors of the same element.)
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const contrast = (x, y) => { const a = lum(x), b = lum(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };
  const hasOwnText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  // First mostly-opaque background at or above el (across shadow roots);
  // the theme's panel color when everything up to the page is see-through.
  function colorBehind(el, win) {
    for (let n = el; n; ) {
      const c = parse(win.getComputedStyle(n).backgroundColor);
      if (c && c.a >= 0.5) return c;
      const root = n.getRootNode();
      n = n.parentElement || (root && root.host) || null;
    }
    return parseHex(vars['--xc-solid']);
  }
  // shown: the color the text would end up with. Returns a marker or null.
  function inkFor(el, win, shown) {
    if (!shown || !hasOwnText(el)) return null;
    const behind = colorBehind(el, win);
    if (!behind || contrast(shown, behind) >= 3) return null;
    const themeText = parseHex(vars['--xc-text']);
    if (themeText && contrast(themeText, behind) >= 4.5) return 'text';
    return lum(behind) > 0.18 ? 'dark' : 'light';
  }

  // ---- queue -------------------------------------------------------------------
  const queue = new Set();
  // Work only runs when Chrome is idle, in time-boxed chunks, so clicks,
  // typing and scrolling always come first.
  let scheduled = false;
  const idle = window.requestIdleCallback
    ? (cb) => window.requestIdleCallback(cb, { timeout: 2000 })
    : (cb) => setTimeout(() => cb({ timeRemaining: () => 8 }), 150);
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    idle(flush);
  }
  const stats = { runs: 0, ms: 0, maxMs: 0, elements: 0 };
  // The whole app, minus the left rail (styled by theme.css). Menus and
  // dialogs (#layers) are themed by the other layers; here they only get the
  // readability check.
  const roots = () => [document.getElementById('react-root') || document.body].filter(Boolean);
  const OUT_OF_SCOPE = '[data-xc="rail"], #xc-bg, #xc-studio-host';
  const inScope = (el) => el.isConnected && !el.closest(OUT_OF_SCOPE) && roots().some((r) => r.contains(el));

  // closest() that keeps climbing out through shadow roots to their hosts.
  function closestAcross(el, sel) {
    for (let node = el; node; ) {
      const hit = node.closest(sel);
      if (hit) return hit;
      const root = node.getRootNode();
      node = root && root.host ? root.host : null;
    }
    return null;
  }

  function enqueue(el) {
    if (!(el && el.nodeType === 1) || el.matches(SKIP)) return;
    queue.add(el);
    schedule();
  }
  function enqueueTree(el) {
    if (!(el && el.nodeType === 1)) return;
    enqueue(el);
    for (const d of el.querySelectorAll('*')) if (!d.closest(SKIP)) queue.add(d);
  }

  function shadowOf(el) {
    if (!el.tagName.includes('-')) return null;
    try { return el.shadowRoot || (chrome.dom && chrome.dom.openOrClosedShadowRoot ? chrome.dom.openOrClosedShadowRoot(el) : null); } catch { return null; }
  }
  const watchedShadows = new WeakSet();
  function adoptShadow(sr) {
    if (watchedShadows.has(sr)) return;
    watchedShadows.add(sr);
    const st = document.createElement('style');
    shadowStyles.add(st);
    st.textContent = cssFor('');
    sr.appendChild(st);
    observer.observe(sr, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    for (const d of sr.querySelectorAll('*')) queue.add(d);
  }

  function flush(deadline) {
    scheduled = false;
    if (!enabled) { queue.clear(); return; }
    const t0 = performance.now();
    const all = [...queue].filter((el) => el.isConnected && (el.ownerDocument !== document || el.getRootNode() !== document ? !closestAcross(el, OUT_OF_SCOPE) : inScope(el)));
    queue.clear();
    if (!all.length) return;
    clearWrappers();
    // Ancestors first, so children can see the decision made for them.
    all.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    let i = 0;
    do {
      paintChunk(all.slice(i, i + 150));
      i += 150;
    } while (i < all.length && deadline.timeRemaining() > 4);
    // Whatever didn't fit waits for the next idle moment.
    for (; i < all.length; i++) queue.add(all[i]);
    const ms = performance.now() - t0;
    stats.runs++; stats.ms += ms; stats.maxMs = Math.max(stats.maxMs, ms); stats.elements += Math.min(i, all.length);
    if (queue.size) schedule();
  }

  function paintChunk(batch) {
    // Read X's own colors: drop our markers for one style pass, read, then decide.
    for (const el of batch) { delete el.dataset.xcBg; delete el.dataset.xcFg; }
    const reads = batch.map((el) => {
      const win = el.ownerDocument.defaultView || window;
      const cs = win.getComputedStyle(el);
      return { el, win, bg: parse(cs.backgroundColor), fg: parse(cs.color) };
    });
    // Size only matters for X's base colors; measuring just those keeps layout work down.
    for (const r of reads) {
      if (r.bg && r.bg.a === 1 && BASE.has(r.bg.key)) {
        const rect = r.el.getBoundingClientRect();
        r.big = rect.width >= 280 && rect.height >= 100;
        r.full = rect.width >= r.win.innerWidth * 0.9;
      }
    }

    for (const { el, win, bg, fg, big, full } of reads) {
      const sr = shadowOf(el);
      if (sr) adoptShadow(sr);
      if (closestAcross(el, '#layers')) {
        const ink = fg && fg.a >= 0.5 && inkFor(el, win, fg);
        if (ink) el.dataset.xcFg = ink;
        continue;
      }
      if (bg && bg.a === 1 && BASE.has(bg.key)) {
        if (big && !el.querySelector('video')) {
          // Full-width surfaces are page backgrounds: show the backdrop.
          // Others become a panel, unless a panel already sits behind them.
          const parent = el.parentElement || el.getRootNode().host;
          el.dataset.xcBg = full || (parent && closestAcross(parent, PANEL_ANCESTOR)) ? 'clear' : 'panel';
        } else {
          el.dataset.xcBg = 'surface';
        }
      } else if (bg && bg.a === 1 && SURFACE.has(bg.key)) {
        el.dataset.xcBg = 'surface';
      }
      if (fg && fg.a === 1) {
        if (TEXT.has(fg.key)) el.dataset.xcFg = 'text';
        else if (MUTED.has(fg.key)) el.dataset.xcFg = 'muted';
        else if (fg.key === '255,255,255' && closestAcross(el, '[data-xc-bg="panel"], [data-xc-bg="clear"]')) el.dataset.xcFg = 'text';
      }
      if (fg && fg.a >= 0.5) {
        const mark = el.dataset.xcFg;
        const shown = mark === 'text' ? parseHex(vars['--xc-text']) : mark === 'muted' ? parseHex(vars['--xc-muted']) : fg;
        const ink = inkFor(el, win, shown);
        if (ink) el.dataset.xcFg = ink;
      }
    }
  }

  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'childList') r.addedNodes.forEach(enqueueTree);
      else enqueue(r.target);
    }
  });

  let started = false;
  function start() {
    if (started || !document.body) return;
    started = true;
    document.documentElement.appendChild(docStyle);
    syncStyles();
    // Only class changes: X rewrites inline styles constantly for animation and
    // scrolling (positions, not colors), and reacting to those wastes time.
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    setInterval(adoptFrames, 1500);
    rescan();
  }

  // Wrappers between <body> and <main> that X paints black/white would hide
  // the backdrop entirely, so they always go see-through.
  function clearWrappers() {
    const main = document.querySelector('main');
    for (let el = main && main.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.dataset.xcBg === 'clear') continue;
      const bg = parse(getComputedStyle(el).backgroundColor);
      if (bg && bg.a > 0 && (BASE.has(bg.key) || SURFACE.has(bg.key))) el.dataset.xcBg = 'clear';
    }
  }

  // Full pass, e.g. after the theme is turned back on or X changes page.
  function rescan() {
    adoptFrames();
    clearWrappers();
    for (const r of roots()) enqueueTree(r);
  }

  function setEnabled(on) {
    if (on === enabled) return;
    enabled = on;
    syncStyles();
    if (on) rescan();
  }

  return { start, rescan, setEnabled, setVars, stats, get queued() { return queue.size; } };
})();
