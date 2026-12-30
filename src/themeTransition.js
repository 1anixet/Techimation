const FX_CHARS = '!@#$%^&*()/*-+=~<>[]{}';

function easeOutCubic(t) {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

export class ThemeTransitionFX {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.rafId = null;
    this.active = false;
  }

  trigger(originEl, targetTheme, onFlip) {
    if (this.rafId) cancelAnimationFrame(this.rafId);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const rect = originEl?.getBoundingClientRect();
    const ox = rect ? rect.left + rect.width / 2 : w / 2;
    const oy = rect ? rect.top + rect.height / 2 : h / 2;
    const maxR = Math.hypot(Math.max(ox, w - ox), Math.max(oy, h - oy));

    // Pre-generate special-character particles spreading from button across entire viewport
    const count = w <= 860 ? 180 : 320;
    const particles = [];
    for (let i = 0; i < count; i++) {
      // Distribute across whole screen with radial distance from button (ox, oy)
      const px = Math.random() * w;
      const py = Math.random() * h;
      const dist = Math.hypot(px - ox, py - oy);
      const angle = Math.atan2(py - oy, px - ox);
      particles.push({
        x: px,
        y: py,
        dist,
        angle,
        drift: 18 + Math.random() * 44,
        size: 12 + Math.floor(Math.random() * 14),
        char: FX_CHARS[(Math.random() * FX_CHARS.length) | 0],
        accent: i % 3 === 0,
        spinSpeed: 2 + Math.floor(Math.random() * 4),
        phase: Math.random() * Math.PI * 2,
      });
    }

    const bgTarget = targetTheme === 'dark' ? '#09090b' : '#f6f6f8';
    const textPrimary = targetTheme === 'dark' ? '#f4f4f5' : '#09090b';
    const textAccent = targetTheme === 'dark' ? '#f43f5e' : '#be123c';

    let flipped = false;
    const duration = 760;
    const start = performance.now();
    this.active = true;

    const frame = (now) => {
      const elapsed = now - start;
      const p = Math.min(1, elapsed / duration);

      const ctx = this.ctx;
      ctx.clearRect(0, 0, w, h);

      // Expanding ring curtain starting at the clicked button
      const rOuter = easeOutCubic(Math.min(1, p / 0.5)) * maxR * 1.06;
      const rInner = p < 0.34 ? 0 : easeOutCubic((p - 0.34) / 0.66) * maxR * 1.08;

      if (!flipped && p >= 0.34) {
        flipped = true;
        onFlip?.();
      }

      // Draw expanding theme ring
      if (rOuter > rInner + 1) {
        ctx.save();
        ctx.fillStyle = bgTarget;
        ctx.globalAlpha = 0.96;
        ctx.beginPath();
        ctx.arc(ox, oy, rOuter, 0, Math.PI * 2, false);
        if (rInner > 0) {
          ctx.arc(ox, oy, rInner, 0, Math.PI * 2, true);
        }
        ctx.fill('evenodd');
        ctx.restore();
      }

      // Draw crisp special characters bursting along & across the wave
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const waveCenter = (rOuter + rInner) * 0.5;
      const bandWidth = Math.max(120, maxR * 0.35);

      for (let i = 0; i < particles.length; i++) {
        const pt = particles[i];
        // Appear right as expanding wavefront passes particle, then scatter & fade
        if (pt.dist > rOuter + 24) continue;

        const sinceHit = Math.max(0, (rOuter - pt.dist) / bandWidth);
        const fade = Math.max(0, 1 - sinceHit * 0.95) * (1 - Math.pow(p, 3));
        if (fade < 0.03) continue;

        const tick = ((elapsed / 55 + i) | 0);
        const ch = FX_CHARS[(tick * pt.spinSpeed) % FX_CHARS.length];
        const moveOut = easeOutCubic(Math.min(1, sinceHit)) * pt.drift;
        const drawX = pt.x + Math.cos(pt.angle) * moveOut;
        const drawY = pt.y + Math.sin(pt.angle) * moveOut;

        ctx.globalAlpha = Math.min(1, fade * 1.15);
        ctx.fillStyle = pt.accent ? textAccent : textPrimary;
        ctx.font = `800 ${pt.size}px "Cascadia Code", "Fira Code", Consolas, monospace`;
        ctx.fillText(ch, drawX, drawY);
      }

      // Shockwave ring outline right at leading edge
      if (p < 0.55) {
        ctx.globalAlpha = (1 - p / 0.55) * 0.65;
        ctx.strokeStyle = textAccent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(ox, oy, rOuter, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.globalAlpha = 1;

      if (p < 1) {
        this.rafId = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, w, h);
        this.active = false;
        this.rafId = null;
      }
    };

    this.rafId = requestAnimationFrame(frame);
  }
}
