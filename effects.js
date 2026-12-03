// Ambient particles drawn between your background and X's panels.
var XCEffects = (() => {
  let canvas, ctx, raf = 0, kind = 'none', amount = 0.5, parts = [], w = 0, h = 0, last = 0;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const rand = (a, b) => a + Math.random() * (b - a);

  const KINDS = {
    rain: {
      count: 260,
      make: (fresh) => ({ x: rand(-100, w), y: fresh ? rand(-h, h) : rand(-60, -10), len: rand(10, 24), v: rand(700, 1100), a: rand(0.25, 0.55) }),
      step(p, dt) { p.y += p.v * dt; p.x += p.v * 0.18 * dt; return p.y < h + 30; },
      draw(p) {
        ctx.strokeStyle = `rgba(210,225,255,${p.a})`;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.len * 0.18, p.y - p.len);
        ctx.stroke();
      },
    },
    snow: {
      count: 160,
      make: (fresh) => ({ x: rand(0, w), y: fresh ? rand(0, h) : -10, r: rand(1, 3.2), v: rand(25, 70), sway: rand(0, 6.28), a: rand(0.5, 0.9) }),
      step(p, dt, t) { p.y += p.v * dt; p.x += Math.sin(t / 1400 + p.sway) * 18 * dt; return p.y < h + 10; },
      draw(p) { ctx.fillStyle = `rgba(255,255,255,${p.a})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill(); },
    },
    fireflies: {
      count: 45,
      make: () => ({ x: rand(0, w), y: rand(h * 0.25, h), vx: rand(-12, 12), vy: rand(-10, 6), r: rand(1.5, 3), ph: rand(0, 6.28), life: rand(8, 20) }),
      step(p, dt, t) {
        p.vx += rand(-20, 20) * dt; p.vy += rand(-20, 20) * dt;
        p.vx = Math.max(-18, Math.min(18, p.vx)); p.vy = Math.max(-14, Math.min(14, p.vy));
        p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
        p.glow = 0.35 + 0.65 * Math.max(0, Math.sin(t / 700 + p.ph));
        return p.life > 0 && p.x > -20 && p.x < w + 20 && p.y > -20 && p.y < h + 20;
      },
      draw(p) {
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 6);
        g.addColorStop(0, `rgba(255,236,150,${0.9 * p.glow})`);
        g.addColorStop(1, 'rgba(255,200,80,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 6, 0, 6.283); ctx.fill();
      },
    },
    petals: {
      count: 50,
      make: (fresh) => ({ x: rand(-50, w), y: fresh ? rand(0, h) : -20, s: rand(5, 9), v: rand(30, 60), rot: rand(0, 6.28), vr: rand(-1.5, 1.5), sway: rand(0, 6.28) }),
      step(p, dt, t) { p.y += p.v * dt; p.x += (25 + Math.sin(t / 1100 + p.sway) * 30) * dt; p.rot += p.vr * dt; return p.y < h + 20 && p.x < w + 40; },
      draw(p) {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = 'rgba(255,183,205,.85)';
        ctx.beginPath(); ctx.ellipse(0, 0, p.s, p.s * 0.55, 0, 0, 6.283); ctx.fill();
        ctx.restore();
      },
    },
    stars: {
      count: 140,
      make: () => ({ x: rand(0, w), y: rand(0, h * 0.75), r: rand(0.5, 1.6), ph: rand(0, 6.28), sp: rand(0.6, 2) }),
      step() { return true; },
      draw(p, t) {
        const a = 0.35 + 0.55 * (0.5 + 0.5 * Math.sin(t / 1000 * p.sp + p.ph));
        ctx.fillStyle = `rgba(255,250,235,${a})`;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
      },
    },
  };

  function resize() {
    if (!canvas) return;
    w = canvas.width = innerWidth;
    h = canvas.height = innerHeight;
  }

  function seed() {
    const k = KINDS[kind];
    parts = k ? Array.from({ length: Math.round(k.count * amount) }, () => k.make(true)) : [];
  }

  function frame(t) {
    raf = 0;
    const k = KINDS[kind];
    if (!k || !canvas.isConnected) return;
    const dt = Math.min(0.05, (t - (last || t)) / 1000);
    last = t;
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < parts.length; i++) {
      if (!k.step(parts[i], dt, t)) parts[i] = k.make(false);
      k.draw(parts[i], t);
    }
    if (!document.hidden && !reduceMotion.matches) raf = requestAnimationFrame(frame);
  }

  function start() {
    if (!raf && kind !== 'none' && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); }
  }

  function set(nextKind, nextAmount) {
    const changed = nextKind !== kind || nextAmount !== amount;
    kind = KINDS[nextKind] ? nextKind : 'none';
    amount = Math.max(0, Math.min(1, Number(nextAmount)));
    if (kind === 'none') {
      cancelAnimationFrame(raf); raf = 0;
      if (ctx) ctx.clearRect(0, 0, w, h);
      parts = [];
      return;
    }
    if (changed || !parts.length) seed();
    // With reduced motion we still paint one still frame.
    if (reduceMotion.matches) frame(performance.now()); else start();
  }

  function attach(parent) {
    canvas = document.createElement('canvas');
    canvas.id = 'xc-fx';
    ctx = canvas.getContext('2d');
    parent.appendChild(canvas);
    resize();
    addEventListener('resize', () => { resize(); seed(); });
    document.addEventListener('visibilitychange', start);
  }

  return { attach, set };
})();
