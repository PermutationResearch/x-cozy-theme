// Builds a light and a dark theme from the colors in your background.
var XCPalette = (() => {
  const { rgbToHsl, hslToHex } = XC;

  // Returns pixel data from an <img>/<video>/blob URL, downscaled to 64px.
  async function sample(source) {
    let el = source;
    if (typeof source === 'string') {
      el = new Image();
      el.src = source;
      await el.decode();
    }
    const w = el.naturalWidth || el.videoWidth, h = el.naturalHeight || el.videoHeight;
    if (!w || !h) throw new Error('The background has not loaded yet.');
    const scale = 64 / Math.max(w, h);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(el, 0, 0, c.width, c.height);
    return ctx.getImageData(0, 0, c.width, c.height).data;
  }

  const BINS = 24;
  const hueDist = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

  function analyze(data) {
    const weight = new Array(BINS).fill(0);
    const satSum = new Array(BINS).fill(0);
    let lightSum = 0, n = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [h, s, l] = rgbToHsl([data[i], data[i + 1], data[i + 2]]);
      lightSum += l; n++;
      const chroma = s * (1 - Math.abs(2 * l - 1));
      const b = Math.floor(h / (360 / BINS)) % BINS;
      weight[b] += chroma;
      satSum[b] += s * chroma;
    }
    const total = weight.reduce((a, b) => a + b, 0);
    const binHue = (b) => (b + 0.5) * (360 / BINS);
    const smooth = weight.map((w, i) => w + 0.5 * (weight[(i + 1) % BINS] + weight[(i + BINS - 1) % BINS]));

    let base = 30, baseSat = 0.2;
    if (total > n * 0.02) {
      const b = smooth.indexOf(Math.max(...smooth));
      base = binHue(b);
      baseSat = weight[b] ? satSum[b] / weight[b] : 0.3;
    }

    // Accent: a strong color that stands apart from the base hue.
    let accent = (base + 200) % 360, accentSat = 0.55, best = 0;
    smooth.forEach((w, b) => {
      const score = w * Math.min(1, hueDist(binHue(b), base) / 70);
      if (score > best) { best = score; accent = binHue(b); accentSat = weight[b] ? satSum[b] / weight[b] : 0.5; }
    });
    if (best < total * 0.03) accent = (base + 200) % 360;
    const aS = Math.min(0.72, Math.max(0.42, accentSat));
    const pS = Math.min(0.5, 0.18 + baseSat * 0.5);

    return {
      brightness: n ? lightSum / n : 0.5,
      light: {
        panel: hslToHex(base, pS, 0.87),
        text: hslToHex(base, 0.24, 0.22),
        muted: hslToHex(base, 0.14, 0.45),
        accent: hslToHex(accent, aS, 0.6),
      },
      dark: {
        panel: hslToHex(base, Math.min(0.32, pS), 0.12),
        text: hslToHex(base, 0.35, 0.92),
        muted: hslToHex(base, 0.16, 0.68),
        accent: hslToHex(accent, aS, 0.7),
      },
    };
  }

  async function fromBackground(mediaEl) {
    const video = mediaEl.querySelector('video');
    if (video) return analyze(await sample(video));
    const m = (mediaEl.style.backgroundImage || '').match(/url\("?(.*?)"?\)/);
    if (!m) throw new Error('Upload a background first.');
    return analyze(await sample(m[1]));
  }

  return { fromBackground, analyze };
})();
