const { KEYS, PRESETS, loadSettings, saveSettings, loadLibrary, addBackground } = XC;
const $ = (id) => document.getElementById(id);
$('ver').textContent = 'v' + chrome.runtime.getManifest().version;

let settings;
let library = [];

function note(id, msg, error = false) {
  $(id).textContent = msg;
  $(id).classList.toggle('error', error);
}

function renderPresets() {
  const wrap = $('presets');
  wrap.replaceChildren();
  for (const [key, p] of Object.entries(PRESETS)) {
    const b = document.createElement('button');
    const active = ['panel', 'text', 'muted', 'accent'].every((k) => settings[k].toLowerCase() === p[k].toLowerCase());
    b.className = 'preset' + (active ? ' active' : '');
    b.title = p.label;
    b.innerHTML = `<i style="background:${p.panel};border-color:${p.accent}"></i>`;
    b.setAttribute('aria-label', p.label);
    b.addEventListener('click', async () => {
      const { label, sky, ...colors } = p;
      settings = { ...settings, ...colors, preset: key };
      await saveSettings(settings);
      renderPresets();
    });
    wrap.appendChild(b);
  }
}

function renderTiles() {
  const wrap = $('tiles');
  wrap.replaceChildren();
  const items = [{ id: null, thumb: null, name: 'Theme gradient' }, ...library];
  for (const bg of items) {
    const b = document.createElement('button');
    b.className = 'tile' + ((settings.bgActive || null) === bg.id ? ' active' : '');
    b.title = bg.name;
    b.style.backgroundImage = bg.thumb ? `url("${bg.thumb}")` : (PRESETS[settings.preset] || PRESETS.cream).sky;
    b.addEventListener('click', async () => {
      settings = { ...settings, bgActive: bg.id, bgMode: settings.bgMode === 'daynight' ? 'daynight' : 'single' };
      await saveSettings(settings);
      renderTiles();
    });
    wrap.appendChild(b);
  }
}

$('enabled').addEventListener('change', async (e) => {
  settings = { ...settings, enabled: e.target.checked };
  await saveSettings(settings);
});

$('file').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  let last = null;
  for (const f of files) {
    note('fileNote', `Adding ${f.name}…`);
    try { last = await addBackground(f); } catch (err) { note('fileNote', err.message, true); }
  }
  if (!last) return;
  library = await loadLibrary();
  settings = { ...settings, bgActive: last.id };
  await saveSettings(settings);
  note('fileNote', 'Applied to open X tabs.');
  renderTiles();
});

$('studio').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'xc-open-studio' });
    window.close();
  } catch {
    note('studioNote', 'Open an x.com tab first (refresh it if it was already open), then try again.', true);
  }
});

Promise.all([loadSettings(), loadLibrary()]).then(([s, lib]) => {
  settings = s;
  library = lib;
  $('enabled').checked = s.enabled !== false;
  renderPresets();
  renderTiles();
});

// ---- Chat frame -------------------------------------------------------------
// X Chat can load in a frame from another address. The page script finds that
// address; here we ask Chrome for access to it and register the recolor
// script for it, so Chat is recolored from the inside and stays clickable.
const FRAME_SCRIPT_ID = 'xc-chat-frames';
const CONTENT = chrome.runtime.getManifest().content_scripts[0];
let missingOrigins = [];

async function registerFrames(origins) {
  if (!origins.length) return;
  const def = {
    id: FRAME_SCRIPT_ID,
    matches: origins.map((o) => `${o}/*`),
    js: CONTENT.js,
    css: CONTENT.css,
    allFrames: true,
    runAt: 'document_start',
    persistAcrossSessions: true,
  };
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [FRAME_SCRIPT_ID] });
  if (existing.length) await chrome.scripting.updateContentScripts([def]);
  else await chrome.scripting.registerContentScripts([def]);
}

async function renderChat() {
  const got = await chrome.storage.local.get('xcFrameOrigins');
  const origins = got.xcFrameOrigins || [];
  if (!origins.length) return;
  const granted = [];
  missingOrigins = [];
  for (const o of origins) ((await chrome.permissions.contains({ origins: [`${o}/*`] })) ? granted : missingOrigins).push(o);
  try { await registerFrames(granted); } catch (e) { note('chatNote', e.message, true); }
  await chrome.storage.local.set({ xcFrameGranted: granted });
  $('chatSec').hidden = false;
  $('chatAllow').hidden = !missingOrigins.length;
  if (missingOrigins.length) {
    note('chatNote', `X Chat loads from ${missingOrigins.join(', ')}. Allow the theme to recolor it there; Chrome asks once. Until then Chat keeps X's colors so it stays clickable.`);
  } else {
    note('chatNote', `Recoloring inside Chat is on (${granted.join(', ')}). Refresh your Chat tab if it still looks unchanged.`);
  }
}

$('chatAllow').addEventListener('click', () => {
  // Ask first, while the click still counts as a user gesture.
  chrome.permissions.request({ origins: missingOrigins.map((o) => `${o}/*`) }, async (ok) => {
    if (!ok) { note('chatNote', 'Permission was not granted, so Chat keeps X\'s colors.', true); return; }
    await renderChat();
    note('chatNote', 'Done. Refresh your Chat tab.');
  });
});

renderChat();
