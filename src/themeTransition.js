const FX_CHARS = '!@#$%^&*()/*-+=~<>[]';

function easeInOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutQuart(t) {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 4);
}

export class ThemeTransitionFX {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.rafId = null;
    this.active = false;

    this.cellPx = 44;
    this.palettes = {
      darkPrimary: this.buildAtlas('#f4f4f5'),
      darkAccent: this.buildAtlas('#f43f5e'),
      lightPrimary: this.buildAtlas('#09090b'),
      lightAccent: this.buildAtlas('#be123c'),
    };
  }

  buildAtlas(color) {
    const c = document.createElement('canvas');
    c.width = FX_CHARS.length * this.cellPx;
    c.height = this.cellPx;
    const g = c.getContext('2d');
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '800 28px "Cascadia Code", "Fira Code", Consolas, monospace';
    g.fillStyle = color;
    for (let i = 0; i < FX_CHARS.length; i++) {
      g.fillText(FX_CHARS[i], i * this.cellPx + this.cellPx * 0.5, this.cellPx * 0.52);
    }
    return c;
  }

  trigger(originEl, targetTheme, onFlip, onDone) {
    if (this.rafId) cancelAnimationFrame(this.rafId);

    // Use dpr = 1 for buttery 60fps fullscreen compositing on high-DPI mobile screens
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = w;
    this.canvas.height = h;

    const rect = originEl?.getBoundingClientRect();
    const ox = rect ? rect.left + rect.width / 2 : w / 2;
    const oy = rect ? rect.top + rect.height / 2 : h / 2;
    const maxR = Math.hypot(Math.max(ox, w - ox), Math.max(oy, h - oy)) * 1.12;

    const step = w <= 860 ? 38 : 42;
    const cols = Math.ceil(w / step) + 1;
    const rows = Math.ceil(h / step) + 1;
    const particles = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const px = c * step + (Math.random() - 0.5) * step * 0.6;
        const py = r * step + (Math.random() - 0.5) * step * 0.6;
        const dx = px - ox;
        const dy = py - oy;
        const dist = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);
        particles.push({
          x: px,
          y: py,
          dist,
          cosA: Math.cos(angle),
          sinA: Math.sin(angle),
          baseSize: (w <= 860 ? 15 : 17) + Math.random() * 10,
          charIdx: (c + r * 3) % FX_CHARS.length,
          accent: (c + r) % 4 === 0,
        });
      }
    }

    const bgTarget = targetTheme === 'dark' ? '#09090b' : '#f6f6f8';
    const primaryAtlas = targetTheme === 'dark' ? this.palettes.darkPrimary : this.palettes.lightPrimary;
    const accentAtlas = targetTheme === 'dark' ? this.palettes.darkAccent : this.palettes.lightAccent;
    const waveBand = Math.max(160, maxR * 0.27);

    let flipped = false;
    const duration = 740;
    const start = performance.now();
    this.active = true;

    const drawRing = (outerR, innerR, alpha) => {
      if (outerR <= innerR + 1 || alpha <= 0.01) return;
      const ctx = this.ctx;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = bgTarget;
      ctx.beginPath();
      ctx.arc(ox, oy, outerR, 0, Math.PI * 2, false);
      if (innerR > 0) ctx.arc(ox, oy, innerR, 0, Math.PI * 2, true);
      ctx.fill('evenodd');
    };

    const frame = (now) => {
      const elapsed = now - start;
      const p = Math.min(1, elapsed / duration);
      const ctx = this.ctx;
      ctx.clearRect(0, 0, w, h);

      const rOuter = easeInOutCubic(Math.min(1, p / 0.5)) * maxR;
      const rInner = p < 0.44 ? 0 : easeOutQuart((p - 0.44) / 0.56) * maxR;

      if (!flipped && p >= 0.46) {
        flipped = true;
        onFlip?.();
      }

      // Fast hardware-accelerated 2-ring soft wave veil (zero per-pixel radial gradient lag!)
      if (rOuter > rInner + 2) {
        const edgePad = Math.min(48, (rOuter - rInner) * 0.25);
        drawRing(rOuter, rInner, 0.36);
        drawRing(rOuter - edgePad, rInner > 0 ? rInner + edgePad : 0, 0.92);
      }

      // Smooth bitmap-blitted special-character wave crest
      const crestR = (rOuter + rInner) * 0.5;
      const stepFrame = (elapsed / 70) | 0;
      const cellPx = this.cellPx;

      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        const distFromCrest = Math.abs(pt.dist - crestR);
        if (distFromCrest > waveBand) continue;

        const waveEnv = Math.cos((distFromCrest / waveBand) * Math.PI * 0.5);
        const alpha = waveEnv * waveEnv * (1 - Math.pow(p, 4));
        if (alpha < 0.05) continue;

        const scale = 0.65 + 0.6 * waveEnv;
        const sz = pt.baseSize * scale;
        const ripplePush = Math.sin(waveEnv * Math.PI) * 14;
        const dx = (pt.x + pt.cosA * ripplePush - sz * 0.5) | 0;
        const dy = (pt.y + pt.sinA * ripplePush - sz * 0.5) | 0;

        const chIdx = (pt.charIdx + stepFrame + (i % 5)) % FX_CHARS.length;
        const atlas = pt.accent ? accentAtlas : primaryAtlas;

        ctx.globalAlpha = alpha;
        ctx.drawImage(atlas, chIdx * cellPx, 0, cellPx, cellPx, dx, dy, sz, sz);
      }

      ctx.globalAlpha = 1;

      if (p < 1) {
        this.rafId = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, w, h);
        this.active = false;
        this.rafId = null;
        onDone?.();
      }
    };

    this.rafId = requestAnimationFrame(frame);
  }
}
