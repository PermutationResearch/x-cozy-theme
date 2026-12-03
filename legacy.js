// Support for X's older web app, which logged-in pages (including Chat)
// still use. That app is built with react-native-web: one hashed atomic
// class per style (`.r-14lw9ot{background-color:#fff}`) and no design
// tokens. So we read its stylesheets, find every rule that uses one of
// X's palette colors, and override it with our --xc-* variables. This
// works in X's Light, Dim and Lights out modes alike.
var XCLegacy = (() => {
  const html = document.documentElement;

  // X's palette across its three display modes, as "r,g,b".
  const PALETTE = {
    base: new Set(['255,255,255', '0,0,0', '21,32,43']),
    surface: new Set(['247,249,249', '239,243,244', '30,39,50', '39,51,64', '22,24,28', '32,35,39', '24,24,24']),
    text: new Set(['15,20,25', '231,233,234', '247,249,249']),
    muted: new Set(['83,100,113', '113,118,123', '139,152,165', '110,118,125']),
    border: new Set(['239,243,244', '207,217,222', '56,68,77', '47,51,54', '51,54,57', '66,83,100', '83,100,113']),
    accent: '29,155,240',
    button: '15,20,25',
  };
  const BORDER_PROPS = ['border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color'];
  const FONT_STACK = 'var(--xc-font), TwitterChirp, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';

  const mapStyle = document.createElement('style');
  mapStyle.id = 'xc-legacy-map';

  function parseColor(value) {
    const m = value && value.match(/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
    if (!m) return null;
    return { key: `${m[1]},${m[2]},${m[3]}`, a: m[4] === undefined ? 1 : parseFloat(m[4]) };
  }

  // Splits "a, b:not(c, d)" on top-level commas only.
  function splitSelectors(sel) {
    const out = [];
    let depth = 0, start = 0;
    for (let i = 0; i < sel.length; i++) {
      const c = sel[i];
      if (c === '(') depth++;
      else if (c === ')') depth--;
      else if (c === ',' && depth === 0) { out.push(sel.slice(start, i).trim()); start = i + 1; }
    }
    out.push(sel.slice(start).trim());
    return out.filter(Boolean);
  }

  const accentMix = (a) => `color-mix(in srgb, var(--xc-accent) ${Math.round(a * 100)}%, transparent)`;

  // Returns [[scope, prop, value], ...]. Scopes:
  //   ''       everywhere
  //   'layers' menus, dialogs and hover cards, which X renders in #layers
  //   'font'   only when a custom typeface is picked
  //   'wide'   inside the feed column, only when Wide feed has room
  function overridesFor(style) {
    const out = [];
    const raw = style.getPropertyValue('background-color');
    const bg = parseColor(raw);
    if (bg) {
      if (PALETTE.base.has(bg.key) && bg.a === 1) {
        // Page surfaces go see-through; the glass panels behind them carry the color.
        out.push(['', 'background-color', 'transparent']);
        out.push(['layers', 'background-color', 'var(--xc-solid)']);
      } else if (PALETTE.base.has(bg.key) && bg.a >= 0.5) {
        // Translucent sticky headers. In #layers this is the photo viewer: leave it.
        out.push(['', 'background-color', 'var(--xc-sticky)']);
        out.push(['layers', 'background-color', raw]);
      } else if (bg.key === PALETTE.accent) {
        out.push(['', 'background-color', bg.a === 1 ? 'var(--xc-accent)' : accentMix(bg.a)]);
      } else if (bg.key === PALETTE.button && bg.a === 1) {
        out.push(['', 'background-color', 'var(--xc-accent)']);
      } else if (PALETTE.surface.has(bg.key) && bg.a === 1) {
        out.push(['', 'background-color', 'var(--xc-surface)']);
      } else if (bg.a > 0 && bg.a <= 0.2 && (PALETTE.text.has(bg.key) || PALETTE.base.has(bg.key) || PALETTE.surface.has(bg.key))) {
        out.push(['', 'background-color', 'var(--xc-hover)']);
      }
    }
    const fg = parseColor(style.getPropertyValue('color'));
    if (fg && fg.a === 1) {
      if (PALETTE.text.has(fg.key)) out.push(['', 'color', 'var(--xc-text)']);
      else if (PALETTE.muted.has(fg.key)) out.push(['', 'color', 'var(--xc-muted)']);
      else if (fg.key === PALETTE.accent) out.push(['', 'color', 'var(--xc-accent)']);
    }
    for (const prop of BORDER_PROPS) {
      const bc = parseColor(style.getPropertyValue(prop));
      if (!bc) continue;
      if (PALETTE.border.has(bc.key)) out.push(['', prop, 'var(--xc-border)']);
      else if (bc.key === PALETTE.accent) out.push(['', prop, 'var(--xc-accent)']);
    }
    if (/TwitterChirp/.test(style.getPropertyValue('font-family'))) out.push(['font', 'font-family', FONT_STACK]);
    // X caps the feed's insides (header, tabs, posts) at its 600px column
    // width; Wide feed lifts those caps so the content grows with the panel.
    if (FEED_WIDTH.test(style.getPropertyValue('max-width'))) out.push(['wide', 'max-width', 'none']);
    if (FEED_WIDTH.test(style.getPropertyValue('width'))) out.push(['wide', 'width', '100%']);
    return out;
  }

  const FEED_WIDTH = /^(59[89]|600)(\.\d+)?px$/;
  const PREFIX = {
    '': 'html.xc-on ', layers: 'html.xc-on #layers ', font: 'html.xc-on.xc-font ',
    wide: 'html.xc-on.xc-wide.xc-wide-fit [data-testid="primaryColumn"] ',
  };

  function walk(rules, lines) {
    for (const rule of rules) {
      if (rule.selectorText) {
        const ov = overridesFor(rule.style);
        if (!ov.length) continue;
        const parts = splitSelectors(rule.selectorText);
        for (const scope of Object.keys(PREFIX)) {
          const decls = ov.filter((o) => o[0] === scope).map((o) => `${o[1]}:${o[2]}!important`);
          if (decls.length) lines.push(`${parts.map((p) => PREFIX[scope] + p).join(',')}{${decls.join(';')}}`);
        }
      } else if (rule.cssRules) {
        walk(rule.cssRules, lines); // @media / @supports
      }
    }
  }

  let lastSignature = '';
  function remap() {
    if (!mapStyle.isConnected) html.appendChild(mapStyle);
    const sheets = [];
    let signature = '';
    for (const sheet of document.styleSheets) {
      if (sheet.ownerNode === mapStyle || (sheet.ownerNode && sheet.ownerNode.id && sheet.ownerNode.id.startsWith('xc-'))) continue;
      try {
        signature += sheet.cssRules.length + ':';
        sheets.push(sheet);
      } catch {
        // cross-origin sheet: not X's atomic styles
      }
    }
    if (signature === lastSignature) return;
    lastSignature = signature;
    const lines = [];
    for (const sheet of sheets) walk(sheet.cssRules, lines);
    mapStyle.textContent = lines.join('\n');
  }

  // ---- column detection -------------------------------------------------------
  // Pages like Chat have no stable test ids, so find the tall side-by-side
  // columns inside <main> and tag them data-xc="col" (each gets a glass panel).
  function tagColumns() {
    const main = document.querySelector('main[role="main"], main');
    if (!main) return;
    const vh = innerHeight;
    const found = [];
    const tall = (el) => { const r = el.getBoundingClientRect(); return r.width >= 240 && r.height >= vh * 0.6 ? r : null; };
    let el = main;
    for (let depth = 0; el && depth < 10; depth++) {
      const kids = [...el.children].map((c) => [c, tall(c)]).filter(([, r]) => r);
      const lefts = new Set(kids.map(([, r]) => Math.round(r.left)));
      if (kids.length >= 2 && lefts.size === kids.length) {
        for (const [c] of kids) if (c.getAttribute('data-testid') !== 'sidebarColumn') found.push(c);
        break;
      }
      el = kids.length === 1 ? kids[0][0] : null;
    }
    for (const old of document.querySelectorAll('[data-xc="col"]')) if (!found.includes(old)) delete old.dataset.xc;
    for (const c of found) if (c.dataset.xc !== 'col' && !c.dataset.xc) c.dataset.xc = 'col';
  }

  // ---- lifecycle ----------------------------------------------------------------
  let active = false;
  function detect() {
    // The new app (x-web) stamps <html data-app-version>; the older one renders into #react-root.
    if (html.hasAttribute('data-app-version') || !document.getElementById('react-root')) return false;
    if (!active) {
      active = true;
      html.classList.add('xc-legacy');
      // react-native-web adds rules with insertRule(), which no observer sees,
      // so poll the rule count. Rebuilding only happens when it changes.
      setInterval(remap, 1000);
      addEventListener('resize', tagColumns);
    }
    remap();
    return true;
  }

  return {
    detect,
    tag() { if (active) tagColumns(); },
    get active() { return active; },
  };
})();
