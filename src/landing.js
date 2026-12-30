import { RoseEngine } from './roseEngine.js';

const SCRAMBLE_CHARS = '/*-!@#$%^&*()+=~';

export class LandingController {
  constructor({ bgCanvas, roseCanvas, titleEl }) {
    this.bgCanvas = bgCanvas;
    this.bgCtx = bgCanvas.getContext('2d');
    this.roseCanvas = roseCanvas;
    this.titleEl = titleEl;
    this.uiTheme = 'light';

    this.roseEngine = new RoseEngine(roseCanvas, { transparent: true });
    this.roseEngine.updateSettings({
      shape: 'rose',
      text: 'TECHIMATION • I LOVE YOU',
      theme: 'crimson',
      lightUi: true,
      animMode: 'assemble',
      speed: 0.72,
      textFlow: 3.5,
      bloom: 0.92,
      charSize: 0.95,
      particles: true,
    });

    this.running = false;
    this.pausedForFx = false;
    this.rafId = null;
    this.sparks = [];
    this.scrambleTimer = null;

    this.handleResize = () => this.resize();
    window.addEventListener('resize', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(this.handleResize).observe(roseCanvas);
    }
    this.initSparks();
    this.resize();
  }

  setUiTheme(mode) {
    this.uiTheme = mode === 'light' ? 'light' : 'dark';
    // Instant zero-lag GPU uniform swap (no geometry rebuild or shader recompile!)
    this.roseEngine.updateSettings({
      lightUi: this.uiTheme === 'light',
    });
  }

  initSparks() {
    this.sparks = [];
    const count = window.innerWidth <= 860 ? 36 : 72;
    for (let i = 0; i < count; i++) {
      this.sparks.push({
        x: Math.random(),
        y: Math.random(),
        speed: 0.0004 + Math.random() * 0.001,
        drift: (Math.random() - 0.5) * 0.0003,
        size: 11 + Math.floor(Math.random() * 9),
        char: SCRAMBLE_CHARS[i % SCRAMBLE_CHARS.length],
        tone: i % 2,
        alpha: 0.1 + Math.random() * 0.24,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  resize() {
    if (!this.bgCanvas || !this.roseCanvas) return;
    // dpr=1 on ambient background characters saves 4x fill rate on mobile
    const bw = window.innerWidth;
    const bh = window.innerHeight;
    this.bgCanvas.width = bw;
    this.bgCanvas.height = bh;

    const rect = this.roseCanvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      this.roseEngine.setResolution(Math.floor(rect.width), Math.floor(rect.height));
    }
  }

  runTitleScramble() {
    if (!this.titleEl) return;
    const target = 'TECHIMATION';
    const spans = Array.from(this.titleEl.querySelectorAll('.hero-char'));
    if (spans.length !== target.length) {
      this.titleEl.innerHTML = target
        .split('')
        .map((ch, i) => `<span class="hero-char" style="--i:${i}">${ch}</span>`)
        .join('');
    }
    const chars = Array.from(this.titleEl.querySelectorAll('.hero-char'));
    let frame = 0;
    const totalFrames = 34;

    clearInterval(this.scrambleTimer);
    this.scrambleTimer = setInterval(() => {
      frame++;
      chars.forEach((span, idx) => {
        const lockFrame = 6 + idx * 2.3;
        if (frame >= lockFrame) {
          span.textContent = target[idx];
          span.classList.add('locked');
        } else {
          span.textContent = SCRAMBLE_CHARS[(frame + idx * 3) % SCRAMBLE_CHARS.length];
          span.classList.remove('locked');
        }
      });
      if (frame >= totalFrames) {
        clearInterval(this.scrambleTimer);
      }
    }, 42);
  }

  drawBgFrame() {
    const ctx = this.bgCtx;
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);

    const t = performance.now() * 0.001;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const colorA = this.uiTheme === 'light' ? '#be123c' : '#f43f5e';
    const colorB = this.uiTheme === 'light' ? '#52525b' : '#71717a';

    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      s.y -= s.speed;
      s.x += s.drift;
      if (s.y < -0.05) {
        s.y = 1.05;
        s.x = Math.random();
      }
      if (s.x < -0.05) s.x = 1.05;
      if (s.x > 1.05) s.x = -0.05;

      if (Math.random() < 0.012) {
        s.char = SCRAMBLE_CHARS[(Math.random() * SCRAMBLE_CHARS.length) | 0];
      }

      const pulse = 0.65 + 0.35 * Math.sin(t * 2.2 + s.phase);
      ctx.globalAlpha = s.alpha * pulse;
      ctx.fillStyle = s.tone === 0 ? colorA : colorB;
      ctx.font = `600 ${s.size}px "Cascadia Code", Consolas, monospace`;
      ctx.fillText(s.char, s.x * w, s.y * h);
    }
    ctx.globalAlpha = 1;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.resize();
    this.roseEngine.replayAssembly();
    this.roseEngine.start();
    this.runTitleScramble();

    this.reScrambleLoop = setInterval(() => {
      if (this.running) this.runTitleScramble();
    }, 6500);

    const loop = () => {
      if (!this.running) return;
      if (!this.pausedForFx) {
        this.drawBgFrame();
      }
      this.rafId = requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    this.running = false;
    this.roseEngine.stop();
    if (this.rafId) cancelAnimationFrame(this.rafId);
    clearInterval(this.scrambleTimer);
    clearInterval(this.reScrambleLoop);
  }
}
