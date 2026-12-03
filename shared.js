// Shared by the content script, the Studio panel and the popup.
var XC = (() => {
  const KEYS = { settings: 'xcSettings', lib: 'xcLib', legacyBg: 'xcBg' };
  const bgKey = (id) => `xcBg:${id}`;

  // `sky` is the backdrop shown while no background is uploaded.
  const PRESETS = {
    cream: {
      label: 'Cozy Cream', panel: '#f2e2c6', text: '#4b3a30', muted: '#8b7563', accent: '#8f74d8', panelOpacity: 0.9,
      sky: 'linear-gradient(160deg, #2b2448 0%, #5b3f63 45%, #c07a55 80%, #e8b27a 100%)',
    },
    midnight: {
      label: 'Midnight Lofi', panel: '#1c1a2c', text: '#ece6ff', muted: '#a49bc4', accent: '#b49cff', panelOpacity: 0.8,
      sky: 'linear-gradient(170deg, #0b0c1f 0%, #1d1840 50%, #3d2a5c 100%)',
    },
    matcha: {
      label: 'Matcha', panel: '#e3ead1', text: '#33402c', muted: '#6f7d5f', accent: '#6b9a4f', panelOpacity: 0.88,
      sky: 'linear-gradient(160deg, #3f5b3a 0%, #8aa56b 55%, #e6dcb0 100%)',
    },
    sakura: {
      label: 'Sakura', panel: '#fbe5e9', text: '#5a3540', muted: '#a07580', accent: '#e26d93', panelOpacity: 0.88,
      sky: 'linear-gradient(160deg, #6b4a73 0%, #d78fa8 55%, #f8d7c4 100%)',
    },
    ocean: {
      label: 'Ocean Glass', panel: '#0f2233', text: '#e2f1ff', muted: '#8fb0c8', accent: '#4fc3f7', panelOpacity: 0.72,
      sky: 'linear-gradient(170deg, #031421 0%, #0c3b5c 55%, #2a7a8c 100%)',
    },
    espresso: {
      label: 'Espresso', panel: '#2a1f1a', text: '#f3e6d8', muted: '#b9a28f', accent: '#e0a458', panelOpacity: 0.84,
      sky: 'linear-gradient(165deg, #140d0a 0%, #3b2418 55%, #8a5a33 100%)',
    },
  };

  const FONTS = {
    chirp: { label: 'X default', family: null },
    nunito: { label: 'Nunito', family: 'XC Nunito', file: 'fonts/nunito.woff2', weight: '200 1000' },
    quicksand: { label: 'Quicksand', family: 'XC Quicksand', file: 'fonts/quicksand.woff2', weight: '300 700' },
    lexend: { label: 'Lexend', family: 'XC Lexend', file: 'fonts/lexend.woff2', weight: '100 900' },
    fredoka: { label: 'Fredoka', family: 'XC Fredoka', file: 'fonts/fredoka.woff2', weight: '300 700' },
    system: { label: 'System', family: '-apple-system' },
  };

  const EFFECTS = {
    none: 'None', rain: 'Rain', snow: 'Snow', fireflies: 'Fireflies', petals: 'Petals', stars: 'Stars',
  };

  const DEFAULTS = {
    enabled: true,
    // colors
    preset: 'cream',
    panel: PRESETS.cream.panel,
    text: PRESETS.cream.text,
    muted: PRESETS.cream.muted,
    accent: PRESETS.cream.accent,
    panelOpacity: PRESETS.cream.panelOpacity,
    blur: 16,          // px, frosted glass behind panels
    // layout
    radius: 26,        // px
    gap: 10,           // px between floating panels
    shadow: 0.6,       // 0..1
    wideFeed: false,   // timeline grows to the right
    feedWidth: 900,    // px, used when wideFeed is on
    navStyle: 'pill',  // pill (icons, like the screenshot) | labeled | classic
    font: 'nunito',
    birdLogo: true,
    // background
    bgMode: 'single',  // single | shuffle | daynight
    bgActive: null,    // library id, null = preset sky
    bgDay: null,
    bgNight: null,
    dayStart: '07:00',
    nightStart: '19:00',
    dim: 0.1,          // 0..0.7
    bgBlur: 0,         // px
    fit: 'cover',      // cover | contain
    bgMotion: 'none',  // none | drift | parallax
    // ambience
    effect: 'none',
    effectAmount: 0.5, // 0..1
    // focus
    hideGrok: false,
    hidePremium: false,
    hideTrends: false,
    hideWhoToFollow: false,
    hideRightColumn: false,
    hideMetrics: false,
    // studio
    launcher: true,
    // Color layer that blends X's own black/white into the theme color.
    // Works on any page structure (iframes, sealed components, canvas).
    blend: 'chat',     // chat | always | off
    v: 3,              // settings version, see loadSettings
    customCss: '',
  };

  // Settings that "Share theme" exports. Backgrounds stay local (too big).
  const SHARE_KEYS = [
    'preset', 'panel', 'text', 'muted', 'accent', 'panelOpacity', 'blur', 'radius', 'gap', 'shadow', 'wideFeed', 'feedWidth', 'navStyle',
    'font', 'birdLogo', 'dim', 'bgBlur', 'fit', 'bgMotion', 'effect', 'effectAmount', 'hideGrok', 'hidePremium',
    'hideTrends', 'hideWhoToFollow', 'hideRightColumn', 'hideMetrics', 'customCss', 'blend',
  ];

  // ---- color math ---------------------------------------------------------
  function rgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.replace(/./g, (c) => c + c) : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgba = (c, a) => `rgba(${(typeof c === 'string' ? rgb(c) : c).join(',')},${a})`;
  const mix = (hexA, hexB, t) => rgb(hexA).map((v, i) => Math.round(v + (rgb(hexB)[i] - v) * t));
  const toHex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const luma = (hex) => { const [r, g, b] = rgb(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const isDark = (hex) => luma(hex) < 128;

  function rgbToHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0, s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }
  function hslToHex(h, s, l) {
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return toHex([f(0) * 255, f(8) * 255, f(4) * 255]);
  }
  // X's shadcn-style tokens are bare HSL triplets like "210 25% 8%".
  function hslTriplet(c) {
    const [h, s, l] = rgbToHsl(typeof c === 'string' ? rgb(c) : c);
    return `${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%`;
  }

  function cssVars(s) {
    const op = Number(s.panelOpacity);
    const surface = mix(s.panel, s.text, 0.07);
    const line = mix(s.panel, s.text, 0.14);
    const preset = PRESETS[s.preset] || PRESETS.cream;
    const dark = isDark(s.panel);
    const sh = Number(s.shadow);
    return {
      '--xc-panel': rgba(s.panel, op),
      '--xc-solid': s.panel,
      '--xc-sticky': rgba(s.panel, Math.min(1, op + 0.08)),
      '--xc-surface': toHex(surface),
      '--xc-line': toHex(line),
      '--xc-border': rgba(s.text, 0.13),
      '--xc-hover': rgba(s.text, 0.06),
      '--xc-press': rgba(s.text, 0.12),
      '--xc-input': rgba(s.text, 0.07),
      '--xc-text': s.text,
      '--xc-muted': s.muted,
      '--xc-faint': rgba(s.muted, 0.7),
      '--xc-accent': s.accent,
      '--xc-accent-hover': toHex(mix(s.accent, s.text, 0.15)),
      '--xc-on-accent': luma(s.accent) > 160 ? '#1b1726' : '#ffffff',
      '--xc-panel-hsl': hslTriplet(s.panel),
      '--xc-surface-hsl': hslTriplet(surface),
      '--xc-line-hsl': hslTriplet(line),
      '--xc-text-hsl': hslTriplet(s.text),
      '--xc-muted-hsl': hslTriplet(s.muted),
      '--xc-accent-hsl': hslTriplet(s.accent),
      '--xc-blur': `${s.blur}px`,
      '--xc-radius': `${s.radius}px`,
      '--xc-gap': `${s.gap}px`,
      '--xc-feed-width': `${s.feedWidth}px`,
      '--xc-dim': String(s.dim),
      '--xc-bgblur': `${s.bgBlur}px`,
      '--xc-fit': s.fit,
      '--xc-sky': preset.sky,
      '--xc-shadow': sh === 0 ? 'none' : dark
        ? `0 ${Math.round(14 * sh)}px ${Math.round(48 * sh)}px rgba(0,0,0,${(0.6 * sh).toFixed(2)})`
        : `0 ${Math.round(14 * sh)}px ${Math.round(48 * sh)}px rgba(40,20,10,${(0.32 * sh).toFixed(2)})`,
      '--xc-scheme': dark ? 'dark' : 'light',
      // Thin highlight around panels: lifts dark panels off dark backdrops.
      '--xc-edge': dark ? 'rgba(255,255,255,.09)' : 'rgba(255,255,255,.45)',
    };
  }

  // ---- storage ------------------------------------------------------------
  const store = {
    get: (keys) => new Promise((res) => chrome.storage.local.get(keys, res)),
    set: (obj) => new Promise((res, rej) => chrome.storage.local.set(obj, () =>
      chrome.runtime.lastError ? rej(new Error(chrome.runtime.lastError.message)) : res())),
    remove: (keys) => new Promise((res) => chrome.storage.local.remove(keys, res)),
  };

  // v2 switched the blend layer off while clicks were broken on X. The real
  // cause was the left-menu wrapper (fixed in 0.8.4), so v3 switches it back
  // on for Messages.
  const SETTINGS_VERSION = 3;
  async function loadSettings() {
    const got = await store.get(KEYS.settings);
    const saved = got[KEYS.settings] || {};
    if ((saved.v || 0) < SETTINGS_VERSION) {
      const migrated = { ...saved, blend: 'chat', v: SETTINGS_VERSION };
      await store.set({ [KEYS.settings]: migrated });
      return { ...DEFAULTS, ...migrated };
    }
    return { ...DEFAULTS, ...saved };
  }
  const saveSettings = (s) => store.set({ [KEYS.settings]: s });

  async function loadLibrary() {
    const got = await store.get([KEYS.lib, KEYS.legacyBg]);
    let lib = got[KEYS.lib] || [];
    // v0.1 stored a single background under xcBg; fold it into the library.
    const legacy = got[KEYS.legacyBg];
    if (legacy && legacy.data) {
      const id = 'bg' + Date.now().toString(36);
      const thumb = await makeThumb(legacy.data, legacy.type).catch(() => null);
      lib = [...lib, { id, name: legacy.name || 'Background', type: legacy.type, thumb }];
      const s = await loadSettings();
      await store.set({ [bgKey(id)]: { type: legacy.type, data: legacy.data }, [KEYS.lib]: lib, [KEYS.settings]: { ...s, bgActive: id } });
      await store.remove(KEYS.legacyBg);
    }
    return lib;
  }

  const readAsDataUrl = (file) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(new Error('Could not read that file.'));
    r.readAsDataURL(file);
  });

  // A small JPEG preview for the library grid.
  function makeThumb(dataUrl, type) {
    return new Promise((res, rej) => {
      const draw = (src, w, h) => {
        const c = document.createElement('canvas');
        c.width = 192; c.height = 120;
        const scale = Math.max(c.width / w, c.height / h);
        c.getContext('2d').drawImage(src, (c.width - w * scale) / 2, (c.height - h * scale) / 2, w * scale, h * scale);
        res(c.toDataURL('image/jpeg', 0.7));
      };
      if (type === 'video') {
        const v = document.createElement('video');
        v.muted = true;
        v.preload = 'auto';
        v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); };
        v.onseeked = () => draw(v, v.videoWidth, v.videoHeight);
        v.onerror = () => rej(new Error('Could not read that video.'));
        v.src = dataUrl;
      } else {
        const img = new Image();
        img.onload = () => draw(img, img.naturalWidth, img.naturalHeight);
        img.onerror = () => rej(new Error('Could not read that image.'));
        img.src = dataUrl;
      }
    });
  }

  const MAX_MB = 60;
  async function addBackground(file) {
    if (!/^(image|video)\//.test(file.type)) throw new Error('Use an image, GIF, MP4 or WebM file.');
    if (file.size > MAX_MB * 1048576) throw new Error(`That file is ${(file.size / 1048576).toFixed(0)} MB. Keep it under ${MAX_MB} MB.`);
    const type = file.type.startsWith('video/') ? 'video' : 'image';
    const data = await readAsDataUrl(file);
    const thumb = await makeThumb(data, type).catch(() => null);
    const id = 'bg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const lib = await loadLibrary();
    const entry = { id, name: file.name.replace(/\.[^.]+$/, ''), type, thumb };
    await store.set({ [bgKey(id)]: { type, data }, [KEYS.lib]: [...lib, entry] });
    return entry;
  }

  async function removeBackground(id) {
    const lib = (await loadLibrary()).filter((b) => b.id !== id);
    await store.set({ [KEYS.lib]: lib });
    await store.remove(bgKey(id));
    const s = await loadSettings();
    const patch = {};
    for (const k of ['bgActive', 'bgDay', 'bgNight']) if (s[k] === id) patch[k] = null;
    if (Object.keys(patch).length) await saveSettings({ ...s, ...patch });
  }

  // Which library background should show right now.
  function pickBackgroundId(s, lib, now = new Date()) {
    if (!lib.length) return null;
    if (s.bgMode === 'daynight') {
      const mins = now.getHours() * 60 + now.getMinutes();
      const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
      const day = toMin(s.dayStart), night = toMin(s.nightStart);
      const isDay = day < night ? mins >= day && mins < night : !(mins >= night && mins < day);
      const id = isDay ? s.bgDay : s.bgNight;
      return lib.some((b) => b.id === id) ? id : null;
    }
    if (s.bgMode === 'shuffle') return lib[Math.floor(Math.random() * lib.length)].id;
    return lib.some((b) => b.id === s.bgActive) ? s.bgActive : null;
  }

  // ---- share codes --------------------------------------------------------
  function exportTheme(s) {
    const out = {};
    for (const k of SHARE_KEYS) out[k] = s[k];
    return 'XCT1.' + btoa(unescape(encodeURIComponent(JSON.stringify(out))));
  }
  function importTheme(code) {
    const m = String(code).trim().match(/^XCT1\.([A-Za-z0-9+/=]+)$/);
    if (!m) throw new Error('That isn\'t a theme code. Codes start with XCT1.');
    const parsed = JSON.parse(decodeURIComponent(escape(atob(m[1]))));
    const out = {};
    for (const k of SHARE_KEYS) {
      if (k in parsed && typeof parsed[k] === typeof DEFAULTS[k]) out[k] = parsed[k];
    }
    for (const k of ['panel', 'text', 'muted', 'accent']) {
      if (out[k] && !/^#[0-9a-f]{6}$/i.test(out[k])) delete out[k];
    }
    return out;
  }

  // Reads one of the extension's own files through background.js (see there
  // for why content scripts can't fetch them directly). as: 'text' | 'base64'.
  function readFile(path, as = 'text') {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: 'xc-file', path, as }, (res) => {
        const err = chrome.runtime.lastError;
        if (err) return reject(new Error(err.message));
        if (!res || res.error) return reject(new Error(res ? res.error : 'no reply from background'));
        resolve(res.data);
      });
    });
  }

  return {
    readFile,
    KEYS, bgKey, PRESETS, FONTS, EFFECTS, DEFAULTS, MAX_MB,
    rgb, toHex, mix, rgbToHsl, hslToHex, luma, isDark, cssVars,
    store, loadSettings, saveSettings, loadLibrary, addBackground, removeBackground, pickBackgroundId,
    exportTheme, importTheme,
  };
})();
