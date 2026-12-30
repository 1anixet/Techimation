export const ASCII_PRESETS = {
  special: ' .:-~=+*/!@#$%^&*()',
  ultra: " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  dense: ' .:-=+*#%@',
  matrix: ' 01/*-+アイウエオカキクケコ',
  blocks: ' ░▒▓█',
  love: 'I LOVE YOU ♥ ',
};

export class AsciiEngine {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
    this.sampleCanvas = document.createElement('canvas');
    this.sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });
    this.maskCanvas = document.createElement('canvas');
    this.maskCtx = this.maskCanvas.getContext('2d');
    this.callbacks = callbacks;

    this.mode = 'demo'; // 'demo' | 'video' | 'image' | 'webcam'
    this.videoEl = document.createElement('video');
    this.videoEl.loop = true;
    this.videoEl.playsInline = true;
    this.videoEl.crossOrigin = 'anonymous';
    this.imageEl = null;
    this.webcamStream = null;
    this.currentObjectUrl = null;

    this.audioCtx = null;
    this.audioSource = null;
    this.audioDest = null;
    this.previewGain = null;
    this.previewMuted = false;

    this.sourceWidth = 1080;
    this.sourceHeight = 1920;

    this.settings = {
      preset: 'special',
      chars: ASCII_PRESETS.special,
      sequenceMode: false,
      colorMode: 'original',
      cellSize: 8,
      contrast: 1.25,
      brightness: 1.0,
      edgeBoost: 0.35,
      trail: 0.0,
      bgBlend: 0.0,
      glow: false,
      clipMedia: false,
      invert: false,
    };

    this.running = false;
    this.rafId = null;
    this.t = 0;

    this.videoEl.addEventListener('timeupdate', () => {
      if (this.mode === 'video' && this.callbacks.onTimeUpdate) {
        this.callbacks.onTimeUpdate(this.videoEl.currentTime, this.videoEl.duration || 0);
      }
    });
  }

  ensureAudioGraph() {
    if (this.audioCtx) {
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.audioCtx = new AudioCtx();
    this.audioSource = this.audioCtx.createMediaElementSource(this.videoEl);
    this.audioDest = this.audioCtx.createMediaStreamDestination();
    this.previewGain = this.audioCtx.createGain();
    this.previewGain.gain.value = this.previewMuted ? 0 : 1;

    this.audioSource.connect(this.previewGain);
    this.previewGain.connect(this.audioCtx.destination);
    this.audioSource.connect(this.audioDest);
  }

  getAudioTrack() {
    if (this.mode !== 'video') return null;
    this.ensureAudioGraph();
    const tracks = this.audioDest?.stream?.getAudioTracks();
    return tracks && tracks.length > 0 ? tracks[0] : null;
  }

  setPreviewMuted(muted) {
    this.previewMuted = muted;
    if (this.previewGain) {
      this.previewGain.gain.value = muted ? 0 : 1;
    }
  }

  setResolution(width, height) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx.fillStyle = '#000000';
    this.ctx.fillRect(0, 0, width, height);
  }

  updateSettings(partial) {
    Object.assign(this.settings, partial);
  }

  useDemo() {
    this.stopWebcam();
    this.videoEl.pause();
    this.mode = 'demo';
    this.sourceWidth = 1080;
    this.sourceHeight = 1920;
    this.callbacks.onMediaLoaded?.({
      width: 1080,
      height: 1920,
      type: 'demo',
      duration: 0,
    });
  }

  loadFile(file) {
    this.stopWebcam();
    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
      this.currentObjectUrl = null;
    }

    const url = URL.createObjectURL(file);
    this.currentObjectUrl = url;

    if (file.type.startsWith('video/')) {
      this.videoEl.srcObject = null;
      this.videoEl.src = url;
      this.videoEl.muted = false;
      this.ensureAudioGraph();

      this.videoEl.onloadedmetadata = () => {
        const w = this.videoEl.videoWidth || 1080;
        const h = this.videoEl.videoHeight || 1920;
        this.sourceWidth = w;
        this.sourceHeight = h;
        this.mode = 'video';
        this.videoEl.currentTime = 0;
        this.videoEl.play().catch(() => {});
        this.callbacks.onMediaLoaded?.({
          width: w,
          height: h,
          type: 'video',
          duration: this.videoEl.duration || 0,
        });
      };
    } else if (file.type.startsWith('image/')) {
      this.videoEl.pause();
      const img = new Image();
      img.onload = () => {
        this.imageEl = img;
        this.sourceWidth = img.naturalWidth || 1080;
        this.sourceHeight = img.naturalHeight || 1080;
        this.mode = 'image';
        this.callbacks.onMediaLoaded?.({
          width: this.sourceWidth,
          height: this.sourceHeight,
          type: 'image',
          duration: 0,
        });
      };
      img.src = url;
    }
  }

  async useWebcam() {
    try {
      this.stopWebcam();
      this.webcamStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      this.videoEl.src = '';
      this.videoEl.srcObject = this.webcamStream;
      this.videoEl.muted = true;
      await this.videoEl.play();
      const w = this.videoEl.videoWidth || 1280;
      const h = this.videoEl.videoHeight || 720;
      this.sourceWidth = w;
      this.sourceHeight = h;
      this.mode = 'webcam';
      this.callbacks.onMediaLoaded?.({ width: w, height: h, type: 'webcam', duration: 0 });
    } catch (err) {
      alert('Webcam access denied or unavailable: ' + err.message);
    }
  }

  stopWebcam() {
    if (this.webcamStream) {
      this.webcamStream.getTracks().forEach((t) => t.stop());
      this.webcamStream = null;
      this.videoEl.srcObject = null;
    }
  }

  togglePlayPause() {
    if (this.mode !== 'video') return false;
    if (this.videoEl.paused) {
      this.ensureAudioGraph();
      this.videoEl.play().catch(() => {});
      return true;
    }
    this.videoEl.pause();
    return false;
  }

  seekTo(timeSec) {
    if (this.mode === 'video') {
      this.videoEl.currentTime = Math.max(0, Math.min(this.videoEl.duration || 0, timeSec));
    }
  }

  async playSingleLoopForExport(onEnded) {
    if (this.mode !== 'video') return;
    this.ensureAudioGraph();
    this.videoEl.pause();
    this.videoEl.loop = false;
    this.videoEl.currentTime = 0;

    await new Promise((resolve) => {
      const onSeeked = () => {
        this.videoEl.removeEventListener('seeked', onSeeked);
        resolve();
      };
      this.videoEl.addEventListener('seeked', onSeeked);
    });

    const handleEnded = () => {
      this.videoEl.removeEventListener('ended', handleEnded);
      this.videoEl.loop = true;
      this.videoEl.play().catch(() => {});
      onEnded?.();
    };
    this.videoEl.addEventListener('ended', handleEnded);
    await this.videoEl.play();
    return () => {
      this.videoEl.removeEventListener('ended', handleEnded);
      this.videoEl.loop = true;
    };
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this.renderFrame();
      this.rafId = requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
  }

  drawDemoSource(sw, sh) {
    const sctx = this.sampleCtx;
    this.t += 0.032;
    sctx.fillStyle = '#000';
    sctx.fillRect(0, 0, sw, sh);

    const cx = sw / 2;
    const cy = sh / 2;
    const scale = Math.min(sw, sh) * 0.36;

    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2 + this.t * 0.65;
      const pulse = 1 + 0.14 * Math.sin(this.t * 3 + i * 0.22);
      const hx = 16 * Math.pow(Math.sin(a), 3);
      const hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
      const x = cx + (hx / 18) * scale * pulse;
      const y = cy + (hy / 18) * scale * pulse;

      const hue = (i * 5 + this.t * 55) % 360;
      sctx.fillStyle = `hsl(${hue}, 95%, 60%)`;
      sctx.beginPath();
      sctx.arc(x, y, Math.max(1.8, sw * 0.04), 0, Math.PI * 2);
      sctx.fill();
    }

    const grad = sctx.createRadialGradient(
      cx + Math.cos(this.t) * sw * 0.08,
      cy + Math.sin(this.t * 1.3) * sh * 0.08,
      1,
      cx,
      cy,
      scale * 0.68
    );
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.38, '#ff2e7e');
    grad.addColorStop(0.75, '#00e5ff');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    sctx.fillStyle = grad;
    sctx.beginPath();
    sctx.arc(cx, cy, scale * 0.68, 0, Math.PI * 2);
    sctx.fill();
  }

  drawMediaCoverTo(targetCtx, source, srcW, srcH, dstW, dstH) {
    targetCtx.imageSmoothingEnabled = true;
    targetCtx.imageSmoothingQuality = 'high';
    if (!srcW || !srcH) return;

    const srcAspect = srcW / srcH;
    const dstAspect = dstW / dstH;
    let dw, dh, dx, dy;
    if (srcAspect > dstAspect) {
      dh = dstH;
      dw = dstH * srcAspect;
      dx = (dstW - dw) / 2;
      dy = 0;
    } else {
      dw = dstW;
      dh = dstW / srcAspect;
      dx = 0;
      dy = (dstH - dh) / 2;
    }
    targetCtx.drawImage(source, dx, dy, dw, dh);
  }

  renderFrame() {
    const { width, height } = this.canvas;
    const {
      chars,
      sequenceMode,
      colorMode,
      cellSize,
      contrast,
      brightness,
      edgeBoost,
      trail,
      bgBlend,
      glow,
      clipMedia,
      invert,
    } = this.settings;

    const cellH = Math.max(4, Math.round(cellSize));
    const cellW = Math.max(3, Math.round(cellH * 0.62));
    const cols = Math.max(16, Math.floor(width / cellW));
    const rows = Math.max(16, Math.floor(height / cellH));

    if (this.sampleCanvas.width !== cols || this.sampleCanvas.height !== rows) {
      this.sampleCanvas.width = cols;
      this.sampleCanvas.height = rows;
    }

    let activeSource = null;
    let srcW = 0;
    let srcH = 0;

    if (this.mode === 'demo') {
      this.drawDemoSource(cols, rows);
    } else if ((this.mode === 'video' || this.mode === 'webcam') && this.videoEl.readyState >= 2) {
      activeSource = this.videoEl;
      srcW = this.videoEl.videoWidth;
      srcH = this.videoEl.videoHeight;
      this.sampleCtx.fillStyle = '#000';
      this.sampleCtx.fillRect(0, 0, cols, rows);
      this.drawMediaCoverTo(this.sampleCtx, activeSource, srcW, srcH, cols, rows);
    } else if (this.mode === 'image' && this.imageEl) {
      activeSource = this.imageEl;
      srcW = this.imageEl.naturalWidth;
      srcH = this.imageEl.naturalHeight;
      this.sampleCtx.fillStyle = '#000';
      this.sampleCtx.fillRect(0, 0, cols, rows);
      this.drawMediaCoverTo(this.sampleCtx, activeSource, srcW, srcH, cols, rows);
    } else {
      this.drawDemoSource(cols, rows);
    }

    const pixels = this.sampleCtx.getImageData(0, 0, cols, rows).data;
    const ctx = this.ctx;

    if (trail <= 0.01) {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);
    } else {
      const fadeAlpha = Math.max(0.12, 1 - trail);
      ctx.fillStyle = `rgba(0, 0, 0, ${fadeAlpha.toFixed(2)})`;
      ctx.fillRect(0, 0, width, height);
    }

    if (bgBlend > 0.01) {
      ctx.save();
      ctx.globalAlpha = bgBlend;
      if (activeSource) {
        this.drawMediaCoverTo(ctx, activeSource, srcW, srcH, width, height);
      } else {
        ctx.drawImage(this.sampleCanvas, 0, 0, width, height);
      }
      ctx.restore();
    }

    const palette = chars && chars.length > 0 ? chars : ASCII_PRESETS.special;
    const charLen = palette.length;

    // True CSS-style background-clip: text for Video & Photo (100% crisp HD pixels ONLY inside text strokes!)
    if (clipMedia && activeSource) {
      if (this.maskCanvas.width !== width || this.maskCanvas.height !== height) {
        this.maskCanvas.width = width;
        this.maskCanvas.height = height;
      }
      const mctx = this.maskCtx;
      mctx.globalCompositeOperation = 'source-over';
      mctx.filter = 'none';
      mctx.clearRect(0, 0, width, height);
      mctx.font = `900 ${Math.round(cellH * 1.06)}px "Cascadia Code", "Fira Code", Consolas, monospace`;
      mctx.textBaseline = 'top';
      mctx.textAlign = 'left';
      mctx.fillStyle = '#ffffff';

      for (let y = 0; y < rows; y++) {
        const py = (y * cellH) | 0;
        for (let x = 0; x < cols; x++) {
          const idx = (y * cols + x) * 4;
          const lum = (0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2]) / 255;
          const adjLum = invert ? 1 - lum : lum;
          if (adjLum < 0.04) continue;
          const ch = sequenceMode
            ? palette[(x + y * cols) % charLen]
            : palette[Math.min(charLen - 1, Math.floor(adjLum * charLen))];
          if (ch === ' ') continue;
          mctx.fillText(ch, (x * cellW) | 0, py);
        }
      }

      mctx.globalCompositeOperation = 'source-in';
      mctx.filter = `contrast(${contrast}) brightness(${brightness})`;
      this.drawMediaCoverTo(mctx, activeSource, srcW, srcH, width, height);
      mctx.globalCompositeOperation = 'source-over';
      mctx.filter = 'none';

      ctx.drawImage(this.maskCanvas, 0, 0);
      return;
    }

    ctx.font = `900 ${cellH}px "Cascadia Code", "Fira Code", Consolas, monospace`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.shadowBlur = glow ? Math.max(2, Math.round(cellH * 0.35)) : 0;

    for (let y = 0; y < rows; y++) {
      const py = (y * cellH) | 0;
      for (let x = 0; x < cols; x++) {
        const idx = (y * cols + x) * 4;
        let r = pixels[idx];
        let g = pixels[idx + 1];
        let b = pixels[idx + 2];

        r = Math.min(255, Math.max(0, (r - 128) * contrast + 128 * brightness));
        g = Math.min(255, Math.max(0, (g - 128) * contrast + 128 * brightness));
        b = Math.min(255, Math.max(0, (b - 128) * contrast + 128 * brightness));

        let lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

        if (edgeBoost > 0 && x > 0 && y > 0 && x < cols - 1 && y < rows - 1) {
          const rightIdx = (y * cols + (x + 1)) * 4;
          const downIdx = ((y + 1) * cols + x) * 4;
          const rLum = (0.299 * pixels[rightIdx] + 0.587 * pixels[rightIdx + 1] + 0.114 * pixels[rightIdx + 2]) / 255;
          const dLum = (0.299 * pixels[downIdx] + 0.587 * pixels[downIdx + 1] + 0.114 * pixels[downIdx + 2]) / 255;
          const edge = Math.min(1, (Math.abs(lum - rLum) + Math.abs(lum - dLum)) * 2.5);
          lum = Math.min(1, lum + edge * edgeBoost);
        }

        if (invert) lum = 1 - lum;
        if (lum < 0.05) continue;

        let ch;
        if (sequenceMode) {
          ch = palette[(x + y * cols) % charLen];
        } else {
          const ci = Math.min(charLen - 1, Math.floor(lum * charLen));
          ch = palette[ci];
        }
        if (ch === ' ') continue;

        let color;
        if (colorMode === 'original') {
          color = `rgb(${r | 0},${g | 0},${b | 0})`;
        } else if (colorMode === 'matrix') {
          const green = Math.min(255, 75 + lum * 180) | 0;
          color = lum > 0.85 ? 'rgb(205,255,215)' : `rgb(0,${green},68)`;
        } else if (colorMode === 'neon') {
          const mix = x / cols;
          const nr = (255 * (1 - mix) + 0 * mix) * lum;
          const ng = (46 * (1 - mix) + 229 * mix) * lum;
          const nb = (126 * (1 - mix) + 255 * mix) * lum;
          color = `rgb(${nr | 0},${ng | 0},${nb | 0})`;
        } else if (colorMode === 'rose') {
          const mix = y / rows;
          const nr = 255 * (1 - mix * 0.35) * lum;
          const ng = (30 + 170 * mix) * lum;
          const nb = (95 + 110 * (1 - mix)) * lum;
          color = `rgb(${nr | 0},${ng | 0},${nb | 0})`;
        } else if (colorMode === 'gold') {
          color = `rgb(${(255 * lum) | 0},${(175 * lum) | 0},${(45 * lum) | 0})`;
        } else {
          const w = (255 * lum) | 0;
          color = `rgb(${w},${w},${w})`;
        }

        ctx.fillStyle = color;
        if (glow) ctx.shadowColor = color;
        ctx.fillText(ch, (x * cellW) | 0, py);
      }
    }
    ctx.shadowBlur = 0;
  }
}
