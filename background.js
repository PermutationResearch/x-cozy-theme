// Reads the extension's own files for the content scripts. A content
// script's fetch() runs under the page's Content Security Policy, and x.com's
// connect-src doesn't allow chrome-extension: URLs, so fonts and the Studio
// stylesheet are read here and handed over as text or base64.
const READABLE = /^(studio\.css|fonts\/[a-z0-9-]+\.woff2)$/;

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg || msg.type !== 'xc-file') return;
  if (typeof msg.path !== 'string' || !READABLE.test(msg.path)) {
    reply({ error: `not readable: ${msg.path}` });
    return;
  }
  fetch(chrome.runtime.getURL(msg.path))
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return msg.as === 'base64' ? r.arrayBuffer().then(toBase64) : r.text();
    })
    .then((data) => reply({ data }), (e) => reply({ error: e && e.message ? e.message : String(e) }));
  return true; // reply comes asynchronously
});
