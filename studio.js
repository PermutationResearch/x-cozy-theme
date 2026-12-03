// The Studio: a customizer drawer that opens on x.com itself, so every
// change previews live on the real page. Lives in a shadow root so X's CSS
// can't reach it; it picks up the theme's --xc-* colors from <html>.
var XCStudio = (() => {
  const {
    PRESETS, FONTS, EFFECTS, DEFAULTS, MAX_MB, saveSettings, loadLibrary, addBackground, removeBackground,
    exportTheme, importTheme,
  } = XC;

  const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = {
    look: svg('<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.9 1.8-1.8 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"/><circle cx="7.5" cy="11" r="1.1"/><circle cx="10.5" cy="7" r="1.1"/><circle cx="15.5" cy="7.5" r="1.1"/>'),
    background: svg('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="9.5" r="1.8"/><path d="M21 16l-5-5-9 9"/>'),
    layout: svg('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8.5 4v16M15.5 8h5.5"/>'),
    ambience: svg('<path d="M12 3l1.7 4.6L18.3 9.3l-4.6 1.7L12 15.6l-1.7-4.6L5.7 9.3l4.6-1.7z"/><path d="M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>'),
    focus: svg('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.2"/>'),
    share: svg('<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4.1M8.2 13.2l7.6 4.1"/>'),
    undo: svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
    close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    wand: svg('<path d="M15 4V2M15 10V8M11 6H9M21 6h-2M18.5 3.5L17 5M18.5 8.5L17 7"/><path d="M3 21l11-11"/>'),
  };

  const TABS = [
    ['look', 'Look'], ['background', 'Backdrop'], ['layout', 'Layout'],
    ['ambience', 'Ambience'], ['focus', 'Focus'], ['share', 'Share'],
  ];

  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  let host, root, drawer, bodyEl, launcher, toastEl;
  let s = { ...DEFAULTS };
  let lib = [];
  let tab = 'look';
  let isOpen = false;
  let suggestions = null;
  let pendingDelete = null;
  let saveTimer = 0, toastTimer = 0;
  const history = [];
  let lastPush = 0;

  // ---- build -----------------------------------------------------------------
  let building = null;
  function build() {
    if (window.top !== window) return Promise.resolve();
    if (building) return building;
    building = (async () => {
      host = document.createElement('div');
      host.id = 'xc-studio-host';
      root = host.attachShadow({ mode: 'open' });
      const css = await XC.readFile('studio.css');
      root.innerHTML = `
        <style>${css}</style>
        <button class="launcher" data-act="open" aria-label="Open theme Studio (Alt+Shift+T)" title="Theme Studio  ·  Alt+Shift+T">${ICON.look}</button>
        <section class="drawer" role="dialog" aria-label="Theme Studio" tabindex="-1" hidden>
          <header>
            <div class="brand"><span class="mark">${ICON.look}</span><div><b>Studio</b><small>X Cozy Theme v${chrome.runtime.getManifest().version}</small></div></div>
            <div class="head-actions">
              <button class="icon" data-act="undo" aria-label="Undo" title="Undo  ·  ⌘Z">${ICON.undo}</button>
              <label class="switch" title="Theme on/off  ·  Alt+Shift+X"><input type="checkbox" data-key="enabled" aria-label="Theme on"><span></span></label>
              <button class="icon" data-act="close" aria-label="Close" title="Close  ·  Esc">${ICON.close}</button>
            </div>
          </header>
          <nav class="tabs" role="tablist">
            ${TABS.map(([id, label]) => `<button role="tab" data-tab="${id}" aria-selected="false">${ICON[id]}<span>${label}</span></button>`).join('')}
          </nav>
          <div class="body" role="tabpanel"></div>
          <div class="drop-hint">Drop to add to your backdrops</div>
          <div class="toast" role="status" aria-live="polite"></div>
        </section>`;
      drawer = root.querySelector('.drawer');
      bodyEl = root.querySelector('.body');
      launcher = root.querySelector('.launcher');
      toastEl = root.querySelector('.toast');
      wire();
      const mount = () => { if (!host.isConnected) document.documentElement.appendChild(host); };
      mount();
      setInterval(mount, 2000);
      syncChrome();
    })();
    return building;
  }

  // ---- state -----------------------------------------------------------------
  function remember() {
    const now = Date.now();
    if (now - lastPush > 700) {
      history.push(JSON.stringify(s));
      if (history.length > 60) history.shift();
    }
    lastPush = now;
  }

  function commit(patch, { rerender = false } = {}) {
    remember();
    s = { ...s, ...patch };
    XCApp.apply(s);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveSettings(s).catch((e) => toast(e.message)), 250);
    syncChrome();
    if (rerender) render();
  }

  function undo() {
    const prev = history.pop();
    if (!prev) return toast('Nothing to undo');
    s = JSON.parse(prev);
    lastPush = 0;
    XCApp.apply(s);
    saveSettings(s);
    render();
    toast('Undone');
  }

  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
  }

  // Header controls and launcher reflect state outside the active tab.
  function syncChrome() {
    if (!root) return;
    launcher.hidden = isOpen || !s.launcher;
    root.querySelector('[data-key="enabled"]').checked = s.enabled !== false;
    root.querySelector('[data-act="undo"]').disabled = !history.length;
  }

  // ---- controls ----------------------------------------------------------------
  const fmt = {
    pct: (v) => `${Math.round(v * 100)}%`,
    px: (v) => `${v}px`,
  };
  const slider = (key, label, min, max, step, f = 'px') => `
    <div class="field">
      <div class="field-row"><label for="f-${key}">${label}</label><output data-out="${key}">${fmt[f](s[key])}</output></div>
      <input id="f-${key}" type="range" data-key="${key}" data-fmt="${f}" min="${min}" max="${max}" step="${step}" value="${s[key]}">
    </div>`;
  const seg = (key, options, label) => `
    <div class="field">
      ${label ? `<div class="field-row"><label>${label}</label></div>` : ''}
      <div class="seg" role="radiogroup">
        ${options.map(([v, l]) => `<button role="radio" data-set="${key}" data-val="${esc(v)}" aria-checked="${String(s[key]) === String(v)}">${l}</button>`).join('')}
      </div>
    </div>`;
  const toggle = (key, label, hint) => `
    <label class="tog">
      <span><b>${label}</b>${hint ? `<small>${hint}</small>` : ''}</span>
      <input type="checkbox" data-key="${key}" ${s[key] ? 'checked' : ''}><i aria-hidden="true"></i>
    </label>`;
  const color = (key, label) => `
    <label class="color">
      <input type="color" data-key="${key}" value="${s[key]}">
      <span>${label}</span><code data-out="${key}">${s[key]}</code>
    </label>`;
  const section = (title, inner, aside = '') => `
    <div class="card"><div class="card-head"><h3>${title}</h3>${aside}</div>${inner}</div>`;

  // ---- tabs ------------------------------------------------------------------------
  const COLOR_KEYS = ['panel', 'text', 'muted', 'accent'];
  const sameColors = (a, b) => COLOR_KEYS.every((k) => String(a[k]).toLowerCase() === String(b[k]).toLowerCase());

  function presetCard(key, p, active) {
    return `
      <button class="preset ${active ? 'active' : ''}" data-preset="${key}" aria-pressed="${active}">
        <span class="mini" style="background:${p.sky}">
          <span class="mini-panel" style="background:${p.panel}">
            <i style="background:${p.text}"></i><i style="background:${p.muted}"></i><em style="background:${p.accent}"></em>
          </span>
        </span>
        <span class="preset-name">${esc(p.label)}</span>
      </button>`;
  }

  function suggestionCard(kind, c) {
    return `
      <button class="suggest" data-suggest="${kind}">
        <span class="sw" style="background:${c.panel}"><i style="background:${c.text}"></i><i style="background:${c.muted}"></i><em style="background:${c.accent}"></em></span>
        <span>${kind === 'light' ? 'Light' : 'Dark'} match</span>
      </button>`;
  }

  const views = {
    look: () => `
      ${section('Themes', `<div class="presets">${Object.entries(PRESETS).map(([k, p]) => presetCard(k, p, sameColors(s, p))).join('')}</div>`)}
      ${section('Match my backdrop', `
        <p class="hint">Pulls colors out of your current background and builds a theme around them.</p>
        ${suggestions
          ? `<div class="suggestions">${suggestionCard('light', suggestions.light)}${suggestionCard('dark', suggestions.dark)}</div>`
          : `<button class="btn wide" data-act="match">${ICON.wand}<span>Match colors</span></button>`}
      `)}
      ${section('Colors', `
        <div class="colors">${color('panel', 'Panels')}${color('text', 'Text')}${color('muted', 'Subtext')}${color('accent', 'Accent')}</div>
        ${slider('panelOpacity', 'Panel opacity', 0.4, 1, 0.02, 'pct')}
        ${slider('blur', 'Frosted glass', 0, 40, 1)}
      `)}`,

    background: () => {
      const tiles = lib.map((b) => {
        const active = XCApp.shownId === b.id;
        const confirming = pendingDelete === b.id;
        return `
          <div class="tile ${active ? 'active' : ''}">
            <button class="tile-pick" data-bg="${b.id}" aria-pressed="${active}" title="${esc(b.name)}"
              style="${b.thumb ? `background-image:url('${b.thumb}')` : ''}">
              ${b.type === 'video' ? '<span class="badge">Video</span>' : ''}
            </button>
            <button class="tile-del ${confirming ? 'confirm' : ''}" data-del="${b.id}" aria-label="Delete ${esc(b.name)}">${confirming ? 'Delete?' : ICON.close}</button>
          </div>`;
      }).join('');
      const options = (sel) => `<option value="">Theme gradient</option>${lib.map((b) => `<option value="${b.id}" ${sel === b.id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}`;
      return `
        ${section('Your backdrops', `
          <div class="tiles">
            <label class="tile add" title="Add image, GIF or video">
              ${ICON.plus}<span>Add</span>
              <input type="file" data-act="upload" accept="image/*,video/mp4,video/webm" multiple hidden>
            </label>
            <div class="tile ${XCApp.shownId ? '' : 'active'}">
              <button class="tile-pick sky" data-bg="" aria-pressed="${!XCApp.shownId}" title="Theme gradient" style="background:${(PRESETS[s.preset] || PRESETS.cream).sky}"></button>
            </div>
            ${tiles}
          </div>
          <p class="hint">Images, GIFs, MP4 or WebM up to ${MAX_MB} MB. You can also drop files onto this panel.</p>
        `)}
        ${section('Rotation', `
          ${seg('bgMode', [['single', 'One'], ['shuffle', 'Shuffle'], ['daynight', 'Day &amp; night']])}
          ${s.bgMode === 'shuffle' ? '<p class="hint">A different backdrop each time you open X.</p>' : ''}
          ${s.bgMode === 'daynight' ? `
            <div class="daynight">
              <label><span>Day from</span><input type="time" data-key="dayStart" value="${s.dayStart}"></label>
              <select data-key="bgDay" aria-label="Day backdrop">${options(s.bgDay)}</select>
              <label><span>Night from</span><input type="time" data-key="nightStart" value="${s.nightStart}"></label>
              <select data-key="bgNight" aria-label="Night backdrop">${options(s.bgNight)}</select>
            </div>` : ''}
        `)}
        ${section('Adjust', `
          ${slider('dim', 'Darken', 0, 0.7, 0.05, 'pct')}
          ${slider('bgBlur', 'Blur', 0, 20, 1)}
          ${seg('fit', [['cover', 'Fill'], ['contain', 'Fit whole']], 'Sizing')}
          ${seg('bgMotion', [['none', 'Still'], ['drift', 'Slow drift'], ['parallax', 'Parallax']], 'Motion')}
        `)}`;
    },

    layout: () => `
      ${section('Navigation', `
        ${seg('navStyle', [['pill', 'Icon pill'], ['labeled', 'Pill + labels'], ['classic', 'Classic']])}
        ${toggle('birdLogo', 'Bring back the bird', 'Swaps the X logo for the classic bird')}
      `)}
      ${section('Recolor X itself', `
        ${seg('blend', [['chat', 'Chat only'], ['always', 'Everywhere'], ['off', 'Off']])}
        <p class="hint">Blends X's own black (or white) into your panel color, for parts like Messages that ignore the theme. ${XCApp.blendState === 'mismatch'
          ? '<b>Not active:</b> your theme is ' + (XC.isDark(s.panel) ? 'dark' : 'light') + ' but X is in ' + (XC.isDark(s.panel) ? 'Light' : 'Dark') + ' mode. Switch X under Settings → Accessibility, display and languages → Display, or pick a ' + (XC.isDark(s.panel) ? 'light' : 'dark') + ' theme.'
          : 'Dark themes need X in Dark or Lights out mode; light themes need X in Light mode.'}</p>
      `)}
      ${section('Panels', `
        ${slider('radius', 'Corner radius', 0, 40, 1)}
        ${slider('gap', 'Floating gap', 0, 28, 1)}
        ${slider('shadow', 'Shadow depth', 0, 1, 0.05, 'pct')}
      `)}
      ${section('Feed', `
        ${toggle('wideFeed', 'Wide feed', 'Stretches the timeline to the right')}
        ${s.wideFeed ? slider('feedWidth', 'Feed width', 600, 1400, 20) : ''}
      `)}
      ${section('Typeface', `
        <div class="fonts">
          ${Object.entries(FONTS).map(([k, f]) => `
            <button class="font ${s.font === k ? 'active' : ''}" data-set="font" data-val="${k}" aria-checked="${s.font === k}" role="radio"
              style="font-family:${f.family ? `'${f.family}',` : ''}TwitterChirp,-apple-system,sans-serif">
              <b>Aa</b><span>${esc(f.label)}</span>
            </button>`).join('')}
        </div>
      `)}`,

    ambience: () => `
      ${section('Weather &amp; light', `
        <div class="fx">
          ${Object.entries(EFFECTS).map(([k, label]) => `
            <button class="fx-chip ${s.effect === k ? 'active' : ''}" data-set="effect" data-val="${k}" role="radio" aria-checked="${s.effect === k}">
              <span class="fx-dot fx-${k}"></span>${label}
            </button>`).join('')}
        </div>
        ${s.effect !== 'none' ? slider('effectAmount', 'Amount', 0.1, 1, 0.05, 'pct') : ''}
        <p class="hint">Drawn behind the panels, so it never covers posts. Pauses when the tab is hidden and respects Reduce Motion.</p>
      `)}`,

    focus: () => `
      ${section('Hide distractions', `
        ${toggle('hideGrok', 'Grok', 'Nav link and Grok buttons')}
        ${toggle('hidePremium', 'Premium upsells', 'Subscribe prompts and the Premium link')}
        ${toggle('hideTrends', 'Trending', 'The “What’s happening” box')}
        ${toggle('hideWhoToFollow', 'Who to follow', 'Account suggestions')}
        ${toggle('hideMetrics', 'View counts', 'The views number under posts')}
        ${toggle('hideRightColumn', 'Zen mode', 'Hide the whole right column')}
      `)}`,

    share: () => `
      ${section('Share this theme', `
        <p class="hint">Colors, layout and effects as a code a friend can paste. Backdrops stay on your computer.</p>
        <div class="code-row"><input class="code" readonly value="${esc(exportTheme(s))}" aria-label="Theme code"><button class="btn" data-act="copy">Copy</button></div>
        <div class="code-row"><input class="code" data-ref="import" placeholder="Paste a theme code (XCT1…)" aria-label="Theme code to import"><button class="btn" data-act="import">Apply</button></div>
      `)}
      ${section('Custom CSS', `
        <p class="hint">Applied after the theme. Use the --xc-* variables, e.g. <code>var(--xc-accent)</code>.</p>
        <textarea data-key="customCss" spellcheck="false" placeholder="main { letter-spacing: .01em; }">${esc(s.customCss)}</textarea>
      `)}
      ${section('Studio', `
        ${toggle('launcher', 'Show Studio button', 'Or press Alt+Shift+T anywhere on X')}
        <button class="btn wide-plain" data-act="report">Copy layout report</button>
        <p class="hint">If something sits wrong, paste this report to whoever is fixing it. It lists page structure only, no posts or names.</p>
        <button class="btn wide danger" data-act="reset">Reset look to defaults</button>
        <p class="hint">Reset keeps your backdrops. Alt+Shift+X turns the whole theme on or off.</p>
      `)}`,
  };

  function render() {
    if (!bodyEl) return;
    const top = bodyEl.scrollTop;
    for (const t of root.querySelectorAll('[data-tab]')) t.setAttribute('aria-selected', String(t.dataset.tab === tab));
    bodyEl.innerHTML = views[tab]();
    bodyEl.scrollTop = top;
    syncChrome();
  }

  // ---- events ------------------------------------------------------------------------
  function coerce(key, raw) {
    const d = DEFAULTS[key];
    if (typeof d === 'number') return Number(raw);
    if (typeof d === 'boolean') return raw === true || raw === 'true';
    if (d === null) return raw || null;
    return raw;
  }

  async function addFiles(files) {
    const list = [...files];
    if (!list.length) return;
    toast(list.length > 1 ? `Adding ${list.length} backdrops…` : 'Adding backdrop…');
    let last = null;
    for (const f of list) {
      try { last = await addBackground(f); } catch (e) { toast(e.message); }
    }
    lib = await loadLibrary();
    if (last) {
      commit({ bgActive: last.id, bgMode: s.bgMode === 'shuffle' ? 'shuffle' : s.bgMode }, { rerender: true });
      suggestions = null;
      toast('Backdrop added');
    }
  }

  function wire() {
    root.addEventListener('click', async (e) => {
      const t = e.target.closest('button, [data-act]');
      if (!t) return;
      if (t.dataset.tab) { tab = t.dataset.tab; pendingDelete = null; bodyEl.scrollTop = 0; render(); return; }
      if (t.dataset.set) {
        const patch = { [t.dataset.set]: coerce(t.dataset.set, t.dataset.val) };
        // Start day & night from whatever is showing now.
        if (patch.bgMode === 'daynight') {
          if (s.bgDay === null) patch.bgDay = XCApp.shownId || null;
          if (s.bgNight === null) patch.bgNight = XCApp.shownId || null;
        }
        commit(patch, { rerender: true });
        return;
      }
      if (t.dataset.preset) {
        const { label, sky, ...colors } = PRESETS[t.dataset.preset];
        commit({ ...colors, preset: t.dataset.preset }, { rerender: true });
        return;
      }
      if (t.dataset.suggest) {
        const c = suggestions[t.dataset.suggest];
        commit({ ...c, panelOpacity: t.dataset.suggest === 'light' ? 0.88 : 0.8 }, { rerender: true });
        toast('Matched to your backdrop');
        return;
      }
      if ('bg' in t.dataset) {
        commit({ bgActive: t.dataset.bg || null, bgMode: s.bgMode === 'daynight' ? 'daynight' : 'single' });
        suggestions = null;
        setTimeout(render, 120);
        return;
      }
      if (t.dataset.del) {
        if (pendingDelete !== t.dataset.del) {
          pendingDelete = t.dataset.del;
          render();
          setTimeout(() => { if (pendingDelete === t.dataset.del) { pendingDelete = null; render(); } }, 3000);
          return;
        }
        pendingDelete = null;
        await removeBackground(t.dataset.del);
        lib = await loadLibrary();
        s = await XC.loadSettings();
        render();
        toast('Backdrop deleted');
        return;
      }
      switch (t.dataset.act) {
        case 'open': open(); break;
        case 'close': close(); break;
        case 'undo': undo(); break;
        case 'match':
          try {
            suggestions = await XCPalette.fromBackground(document.getElementById('xc-bg-media'));
            render();
          } catch (err) { toast(err.message); }
          break;
        case 'copy': {
          const code = root.querySelector('.code').value;
          try { await navigator.clipboard.writeText(code); toast('Theme code copied'); } catch { root.querySelector('.code').select(); toast('Press ⌘C to copy'); }
          break;
        }
        case 'import':
          try {
            commit(importTheme(root.querySelector('[data-ref="import"]').value), { rerender: true });
            toast('Theme applied');
          } catch (err) { toast(err.message); }
          break;
        case 'report':
          try { await navigator.clipboard.writeText(XCApp.layoutReport()); toast('Layout report copied'); } catch { toast('Could not copy. Try again.'); }
          break;
        case 'reset':
          if (t.dataset.armed) {
            const keep = ['bgActive', 'bgMode', 'bgDay', 'bgNight', 'dayStart', 'nightStart', 'launcher'];
            const next = { ...DEFAULTS };
            for (const k of keep) next[k] = s[k];
            commit(next, { rerender: true });
            toast('Look reset. Undo brings it back.');
          } else {
            t.dataset.armed = '1';
            t.textContent = 'Click again to reset';
            setTimeout(() => { if (t.isConnected) { delete t.dataset.armed; t.textContent = 'Reset look to defaults'; } }, 3000);
          }
          break;
      }
    });

    root.addEventListener('input', (e) => {
      const el = e.target;
      const key = el.dataset.key;
      if (!key || el.type === 'checkbox' || el.tagName === 'SELECT') return;
      const value = el.type === 'range' ? Number(el.value) : el.value;
      const out = root.querySelector(`[data-out="${key}"]`);
      if (out) out.textContent = el.dataset.fmt ? fmt[el.dataset.fmt](value) : value;
      commit({ [key]: value });
    });

    root.addEventListener('change', (e) => {
      const el = e.target;
      if (el.dataset.act === 'upload') { addFiles(el.files); el.value = ''; return; }
      const key = el.dataset.key;
      if (!key) return;
      if (el.type === 'checkbox') commit({ [key]: el.checked }, { rerender: key !== 'enabled' });
      else if (el.tagName === 'SELECT') commit({ [key]: el.value || null });
    });

    drawer.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      const typing = /^(TEXTAREA|INPUT)$/.test(e.target.tagName) && !/range|checkbox|color/.test(e.target.type);
      if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !typing) { e.preventDefault(); undo(); }
      // Keep X's own keyboard shortcuts (j/k, n, etc.) from firing while typing here.
      e.stopPropagation();
    });
    drawer.addEventListener('keyup', (e) => e.stopPropagation());
    drawer.addEventListener('keypress', (e) => e.stopPropagation());

    drawer.addEventListener('dragover', (e) => {
      if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); drawer.classList.add('dropping'); }
    });
    drawer.addEventListener('dragleave', (e) => { if (!drawer.contains(e.relatedTarget)) drawer.classList.remove('dropping'); });
    drawer.addEventListener('drop', (e) => {
      e.preventDefault();
      drawer.classList.remove('dropping');
      tab = 'background';
      addFiles(e.dataTransfer.files);
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[XC.KEYS.lib]) {
        lib = changes[XC.KEYS.lib].newValue || [];
        if (isOpen && tab === 'background') render();
      }
    });
  }

  // ---- public ----------------------------------------------------------------------
  async function open() {
    // A tab left over from an extension reload can't reach the extension any
    // more (settings, backdrops, fonts); only a fresh page gets the new copy.
    if (!XCApp.alive()) {
      if (confirm('X Cozy Theme was updated. Reload this page to open the Studio?')) location.reload();
      return;
    }
    await build();
    s = { ...XCApp.settings };
    lib = await loadLibrary();
    // Load every bundled font so the typeface buttons preview correctly.
    for (const k of Object.keys(FONTS)) XCApp.ensureFont(k);
    isOpen = true;
    drawer.hidden = false;
    render();
    requestAnimationFrame(() => drawer.classList.add('in'));
    drawer.focus({ preventScroll: true });
  }

  function close() {
    if (!drawer) return;
    isOpen = false;
    drawer.classList.remove('in');
    setTimeout(() => { if (!isOpen) drawer.hidden = true; }, 220);
    syncChrome();
  }

  // Called by content.js whenever settings change from anywhere.
  function sync(next) {
    const changed = JSON.stringify(next) !== JSON.stringify(s);
    s = { ...next };
    if (!root) {
      if (s.launcher) build();
      return;
    }
    if (!changed) return;
    const active = root.activeElement;
    const midDrag = active && /range|color|text|textarea/.test(active.type || active.tagName.toLowerCase());
    if (isOpen && !midDrag) render(); else syncChrome();
  }

  return { open, close, toggle: () => (isOpen ? close() : open()), sync };
})();
