import * as THREE from 'three';
import { SdfGlyphCache } from './sdfUtils.js';

export const ASCII_PRESETS = {
  special: ' .:-~=+*/!@#$%^&*()',
  ultra: " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  dense: ' .:-=+*#%@',
  matrix: ' 01/*-+アイウエオカキクケコ',
  blocks: ' ░▒▓█',
  love: 'I LOVE YOU ♥ ',
};

const COLOR_MODE_MAP = {
  original: 0,
  neon: 1,
  rose: 2,
  matrix: 3,
  gold: 4,
  mono: 5,
};

const ASCII_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// 100% GPU Fullscreen Shader: computes cover-fit, contrast, brightness, edges, color palettes,
// SDF character rendering, free GPU glow, and Clip-HD-Inside-Text in <1.5ms on phones!
const ASCII_FRAGMENT = `
  precision highp float;

  uniform sampler2D uMediaTex;
  uniform sampler2D uAtlasTex;
  uniform sampler2D uSeqTex;
  uniform vec2 uGridSize;
  uniform vec2 uCanvasSize;
  uniform vec2 uSourceSize;
  uniform float uCharCount;
  uniform float uAtlasCols;
  uniform float uSequenceMode;
  uniform float uColorMode;
  uniform float uContrast;
  uniform float uBrightness;
  uniform float uEdgeBoost;
  uniform float uBgBlend;
  uniform float uGlow;
  uniform float uClipMedia;
  uniform float uInvert;

  varying vec2 vUv;

  vec2 toCoverUv(vec2 uv) {
    float srcAspect = max(0.01, uSourceSize.x / max(1.0, uSourceSize.y));
    float dstAspect = max(0.01, uCanvasSize.x / max(1.0, uCanvasSize.y));
    vec2 outUv = uv;
    if (srcAspect > dstAspect) {
      float scale = dstAspect / srcAspect;
      outUv.x = 0.5 + (uv.x - 0.5) * scale;
    } else {
      float scale = srcAspect / dstAspect;
      outUv.y = 0.5 + (uv.y - 0.5) * scale;
    }
    return clamp(outUv, vec2(0.001), vec2(0.999));
  }

  vec3 adjustColor(vec3 col) {
    return clamp((col - 0.5) * uContrast + 0.5 * uBrightness, 0.0, 1.0);
  }

  void main() {
    vec2 coverUv = toCoverUv(vUv);

    // Character grid coordinates (top-to-bottom row ordering for text reading)
    vec2 gridCoord = vUv * uGridSize;
    vec2 cellIdx = floor(gridCoord);
    vec2 cellLocal = fract(gridCoord);

    vec2 cellUv = toCoverUv((cellIdx + 0.5) / uGridSize);
    vec3 rgb = adjustColor(texture2D(uMediaTex, cellUv).rgb);
    float lum = dot(rgb, vec3(0.299, 0.587, 0.114));

    if (uEdgeBoost > 0.001) {
      vec2 stepUv = 1.0 / uGridSize;
      vec3 rgbR = adjustColor(texture2D(uMediaTex, toCoverUv((cellIdx + vec2(1.5, 0.5)) * stepUv)).rgb);
      vec3 rgbD = adjustColor(texture2D(uMediaTex, toCoverUv((cellIdx + vec2(0.5, -0.5)) * stepUv)).rgb);
      float lumR = dot(rgbR, vec3(0.299, 0.587, 0.114));
      float lumD = dot(rgbD, vec3(0.299, 0.587, 0.114));
      float edge = min(1.0, (abs(lum - lumR) + abs(lum - lumD)) * 2.5);
      lum = min(1.0, lum + edge * uEdgeBoost);
    }

    if (uInvert > 0.5) {
      lum = 1.0 - lum;
    }

    vec3 bgCol = vec3(0.0);
    if (uBgBlend > 0.005) {
      bgCol = texture2D(uMediaTex, coverUv).rgb * uBgBlend;
    }

    if (lum < 0.045) {
      gl_FragColor = vec4(bgCol, 1.0);
      return;
    }

    float rowTopDown = (uGridSize.y - 1.0) - cellIdx.y;
    float posIdx = 0.0;
    if (uSequenceMode > 0.5) {
      posIdx = mod(cellIdx.x + rowTopDown * uGridSize.x, max(1.0, uCharCount));
    } else {
      posIdx = min(max(0.0, uCharCount - 1.0), floor(lum * uCharCount));
    }

    vec4 seqInfo = texture2D(uSeqTex, vec2((posIdx + 0.5) / 128.0, 0.5));
    if (seqInfo.g < 0.5) {
      gl_FragColor = vec4(bgCol, 1.0);
      return;
    }

    // Slot in 9x9 atlas (up to 81 glyphs)
    float slot = floor(seqInfo.r * 80.0 + 0.5);
    float col = mod(slot, uAtlasCols);
    float row = floor(slot / uAtlasCols);
    vec2 innerUv = mix(vec2(0.04), vec2(0.96), cellLocal);
    vec2 atlasUv = vec2((col + innerUv.x) / uAtlasCols, 1.0 - (row + 1.0 - innerUv.y) / uAtlasCols);

    float sigDist = texture2D(uAtlasTex, atlasUv).r - 0.5;
    float fw = clamp(fwidth(sigDist) * 0.72, 0.008, 0.11);
    float glyphAlpha = smoothstep(-fw, fw, sigDist);
    float glowAlpha = uGlow > 0.5 ? smoothstep(-0.28, 0.06, sigDist) * 0.42 : 0.0;
    float alpha = max(glyphAlpha, glowAlpha);

    if (alpha < 0.02) {
      gl_FragColor = vec4(bgCol, 1.0);
      return;
    }

    vec3 charColor;
    if (uClipMedia > 0.5) {
      // Exact per-pixel HD media clipped cleanly inside bold characters!
      charColor = adjustColor(texture2D(uMediaTex, coverUv).rgb);
    } else if (uColorMode < 0.5) {
      charColor = rgb;
    } else if (uColorMode < 1.5) {
      // Neon Cyber
      float mixX = cellIdx.x / max(1.0, uGridSize.x);
      charColor = mix(vec3(1.0, 0.18, 0.49), vec3(0.0, 0.90, 1.0), mixX) * lum;
    } else if (uColorMode < 2.5) {
      // Crimson Rose
      float mixY = rowTopDown / max(1.0, uGridSize.y);
      charColor = vec3(1.0 - mixY * 0.35, 0.12 + 0.66 * mixY, 0.37 + 0.43 * (1.0 - mixY)) * lum;
    } else if (uColorMode < 3.5) {
      // Matrix Green
      charColor = lum > 0.85 ? vec3(0.80, 1.0, 0.84) : vec3(0.0, 0.3 + 0.7 * lum, 0.26);
    } else if (uColorMode < 4.5) {
      // Gold
      charColor = vec3(1.0, 0.68, 0.18) * lum;
    } else {
      // Monochrome
      charColor = vec3(lum);
    }

    vec3 finalRgb = mix(bgCol, charColor, alpha);
    gl_FragColor = vec4(finalRgb, 1.0);
  }
`;

const TRAIL_FRAGMENT = `
  precision highp float;
  uniform sampler2D uCurrTex;
  uniform sampler2D uPrevTex;
  uniform float uTrail;
  varying vec2 vUv;
  void main() {
    vec3 curr = texture2D(uCurrTex, vUv).rgb;
    vec3 prev = texture2D(uPrevTex, vUv).rgb;
    gl_FragColor = vec4(max(curr, prev * uTrail), 1.0);
  }
`;

export class AsciiEngine {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(1);

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // Built-in animated demo source (tiny 240x320 offscreen canvas uploaded cleanly)
    this.demoCanvas = document.createElement('canvas');
    this.demoCanvas.width = 240;
    this.demoCanvas.height = 320;
    this.demoCtx = this.demoCanvas.getContext('2d');
    this.demoTex = new THREE.CanvasTexture(this.demoCanvas);
    this.demoTex.minFilter = THREE.LinearFilter;
    this.demoTex.magFilter = THREE.LinearFilter;
    this.demoTex.generateMipmaps = false;

    this.mode = 'demo'; // 'demo' | 'video' | 'image' | 'webcam'
    this.videoEl = document.createElement('video');
    this.videoEl.loop = true;
    this.videoEl.playsInline = true;
    this.videoEl.crossOrigin = 'anonymous';
    this.videoTex = null;
    this.imageTex = null;
    this.imageEl = null;
    this.webcamStream = null;
    this.currentObjectUrl = null;
    this.currentFile = null;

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

    // 9x9 SDF Atlas (81 slots @ 96px -> 864x864)
    this.atlasCols = 9;
    this.glyphCellPx = 96;
    const atlasDim = this.atlasCols * this.glyphCellPx;
    this.atlasData = new Uint8Array(atlasDim * atlasDim * 4);
    this.atlasTex = new THREE.DataTexture(this.atlasData, atlasDim, atlasDim, THREE.RGBAFormat);
    this.atlasTex.flipY = true;
    this.atlasTex.minFilter = THREE.LinearFilter;
    this.atlasTex.magFilter = THREE.LinearFilter;
    this.atlasTex.generateMipmaps = false;
    this.sdfCache = new SdfGlyphCache(this.glyphCellPx, 11);

    // 128x1 sequence lookup texture
    this.seqData = new Uint8Array(128 * 4);
    this.seqTex = new THREE.DataTexture(this.seqData, 128, 1, THREE.RGBAFormat);
    this.seqTex.minFilter = THREE.NearestFilter;
    this.seqTex.magFilter = THREE.NearestFilter;

    this.uniforms = {
      uMediaTex: { value: this.demoTex },
      uAtlasTex: { value: this.atlasTex },
      uSeqTex: { value: this.seqTex },
      uGridSize: { value: new THREE.Vector2(100, 180) },
      uCanvasSize: { value: new THREE.Vector2(1080, 1920) },
      uSourceSize: { value: new THREE.Vector2(240, 320) },
      uCharCount: { value: 19 },
      uAtlasCols: { value: this.atlasCols },
      uSequenceMode: { value: 0.0 },
      uColorMode: { value: 0.0 },
      uContrast: { value: 1.25 },
      uBrightness: { value: 1.0 },
      uEdgeBoost: { value: 0.35 },
      uBgBlend: { value: 0.0 },
      uGlow: { value: 0.0 },
      uClipMedia: { value: 0.0 },
      uInvert: { value: 0.0 },
    };

    const quadGeo = new THREE.PlaneGeometry(2, 2);
    this.asciiMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: ASCII_VERTEX,
      fragmentShader: ASCII_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.quadMesh = new THREE.Mesh(quadGeo, this.asciiMat);
    this.scene.add(this.quadMesh);

    // Ping-pong render targets for GPU Motion Trail when trail > 0
    this.rtCurr = null;
    this.rtPrev = null;
    this.rtOut = null;
    this.trailScene = new THREE.Scene();
    this.trailMat = new THREE.ShaderMaterial({
      uniforms: {
        uCurrTex: { value: null },
        uPrevTex: { value: null },
        uTrail: { value: 0.0 },
      },
      vertexShader: ASCII_VERTEX,
      fragmentShader: TRAIL_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.trailScene.add(new THREE.Mesh(quadGeo, this.trailMat));

    this.running = false;
    this.rafId = null;
    this.t = 0;
    this.lastFrameNow = 0;
    this.lastTimeUpdateUi = 0;

    this.rebuildCharAtlas();
    this.syncUniforms();

    this.videoEl.addEventListener('timeupdate', () => {
      if (this.mode === 'video' && this.callbacks.onTimeUpdate) {
        const now = performance.now();
        if (now - this.lastTimeUpdateUi > 120 || this.videoEl.paused) {
          this.lastTimeUpdateUi = now;
          this.callbacks.onTimeUpdate(this.videoEl.currentTime, this.videoEl.duration || 0);
        }
      }
    });
  }

  rebuildCharAtlas() {
    const raw = this.settings.chars && this.settings.chars.length > 0 ? this.settings.chars : ASCII_PRESETS.special;
    const chars = Array.from(raw).slice(0, 128);
    const uniqueMap = new Map();
    const uniqueList = [];

    for (const ch of chars) {
      if (ch === ' ') continue;
      if (!uniqueMap.has(ch) && uniqueList.length < 81) {
        uniqueMap.set(ch, uniqueList.length);
        uniqueList.push(ch);
      }
    }

    const atlasDim = this.atlasCols * this.glyphCellPx;
    this.atlasData.fill(0);

    for (let i = 0; i < uniqueList.length; i++) {
      const sdf = this.sdfCache.getGlyphSdf(uniqueList[i]);
      const col = i % this.atlasCols;
      const row = Math.floor(i / this.atlasCols);
      const xOff = col * this.glyphCellPx;
      const yOff = row * this.glyphCellPx;

      for (let y = 0; y < this.glyphCellPx; y++) {
        for (let x = 0; x < this.glyphCellPx; x++) {
          const val = sdf[y * this.glyphCellPx + x];
          const dst = ((yOff + y) * atlasDim + (xOff + x)) * 4;
          this.atlasData[dst] = val;
          this.atlasData[dst + 1] = val;
          this.atlasData[dst + 2] = val;
          this.atlasData[dst + 3] = 255;
        }
      }
    }
    this.atlasTex.needsUpdate = true;

    this.seqData.fill(0);
    for (let i = 0; i < 128; i++) {
      const ch = chars[i % chars.length];
      const base = i * 4;
      if (ch === ' ') {
        this.seqData[base] = 0;
        this.seqData[base + 1] = 0;
        this.seqData[base + 2] = 0;
        this.seqData[base + 3] = 255;
      } else {
        const slot = uniqueMap.get(ch) ?? 0;
        this.seqData[base] = Math.round((slot / 80) * 255);
        this.seqData[base + 1] = 255;
        this.seqData[base + 2] = 0;
        this.seqData[base + 3] = 255;
      }
    }
    this.seqTex.needsUpdate = true;
    this.uniforms.uCharCount.value = chars.length;
  }

  ensureTrailTargets(width, height) {
    if (this.rtCurr && this.rtCurr.width === width && this.rtCurr.height === height) return;
    this.disposeTrailTargets();
    const opts = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false };
    this.rtCurr = new THREE.WebGLRenderTarget(width, height, opts);
    this.rtPrev = new THREE.WebGLRenderTarget(width, height, opts);
    this.rtOut = new THREE.WebGLRenderTarget(width, height, opts);
  }

  disposeTrailTargets() {
    this.rtCurr?.dispose();
    this.rtPrev?.dispose();
    this.rtOut?.dispose();
    this.rtCurr = null;
    this.rtPrev = null;
    this.rtOut = null;
  }

  syncUniforms() {
    const s = this.settings;
    const width = this.canvas.width || 1080;
    const height = this.canvas.height || 1920;
    const cellH = Math.max(4, Math.round(s.cellSize));
    const cellW = Math.max(3, Math.round(cellH * 0.62));
    const cols = Math.max(16, Math.floor(width / cellW));
    const rows = Math.max(16, Math.floor(height / cellH));

    this.uniforms.uGridSize.value.set(cols, rows);
    this.uniforms.uCanvasSize.value.set(width, height);
    this.uniforms.uSequenceMode.value = s.sequenceMode ? 1.0 : 0.0;
    this.uniforms.uColorMode.value = COLOR_MODE_MAP[s.colorMode] ?? 0;
    this.uniforms.uContrast.value = s.contrast;
    this.uniforms.uBrightness.value = s.brightness;
    this.uniforms.uEdgeBoost.value = s.edgeBoost;
    this.uniforms.uBgBlend.value = s.bgBlend;
    this.uniforms.uGlow.value = s.glow ? 1.0 : 0.0;
    this.uniforms.uClipMedia.value = s.clipMedia ? 1.0 : 0.0;
    this.uniforms.uInvert.value = s.invert ? 1.0 : 0.0;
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
    this.renderer.setSize(width, height, false);
    this.syncUniforms();
    if (this.settings.trail > 0.01) {
      this.ensureTrailTargets(width, height);
    }
  }

  updateSettings(partial) {
    const charsChanged = partial.chars !== undefined && partial.chars !== this.settings.chars;
    Object.assign(this.settings, partial);
    if (charsChanged) {
      this.rebuildCharAtlas();
    }
    if (partial.trail !== undefined && partial.trail <= 0.01) {
      this.disposeTrailTargets();
    }
    this.syncUniforms();
  }

  useDemo() {
    this.stopWebcam();
    this.videoEl.pause();
    this.currentFile = null;
    this.mode = 'demo';
    this.sourceWidth = 1080;
    this.sourceHeight = 1920;
    this.uniforms.uMediaTex.value = this.demoTex;
    this.uniforms.uSourceSize.value.set(this.demoCanvas.width, this.demoCanvas.height);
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
    this.currentFile = file;

    if (file.type.startsWith('video/')) {
      this.videoEl.srcObject = null;
      this.videoEl.src = url;
      this.videoEl.muted = false;
      // Call synchronously inside file-select user gesture so mobile AudioContext unlocks cleanly
      this.ensureAudioGraph();

      this.videoEl.onloadedmetadata = () => {
        const w = this.videoEl.videoWidth || 1080;
        const h = this.videoEl.videoHeight || 1920;
        this.sourceWidth = w;
        this.sourceHeight = h;
        this.mode = 'video';

        this.videoTex?.dispose();
        this.videoTex = new THREE.VideoTexture(this.videoEl);
        this.videoTex.minFilter = THREE.LinearFilter;
        this.videoTex.magFilter = THREE.LinearFilter;
        this.videoTex.generateMipmaps = false;

        this.uniforms.uMediaTex.value = this.videoTex;
        this.uniforms.uSourceSize.value.set(w, h);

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

        this.imageTex?.dispose();
        this.imageTex = new THREE.Texture(img);
        this.imageTex.minFilter = THREE.LinearFilter;
        this.imageTex.magFilter = THREE.LinearFilter;
        this.imageTex.generateMipmaps = false;
        this.imageTex.needsUpdate = true;

        this.uniforms.uMediaTex.value = this.imageTex;
        this.uniforms.uSourceSize.value.set(this.sourceWidth, this.sourceHeight);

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

      this.videoTex?.dispose();
      this.videoTex = new THREE.VideoTexture(this.videoEl);
      this.videoTex.minFilter = THREE.LinearFilter;
      this.videoTex.magFilter = THREE.LinearFilter;
      this.videoTex.generateMipmaps = false;

      this.uniforms.uMediaTex.value = this.videoTex;
      this.uniforms.uSourceSize.value.set(w, h);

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

  async seekAndRenderFrame(timeSec, dt) {
    if (this.mode === 'video') {
      this.videoEl.pause();
      const targetTime = Math.max(0, Math.min((this.videoEl.duration || 0) - 0.01, timeSec));
      if (Math.abs(this.videoEl.currentTime - targetTime) > 0.002) {
        await new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            this.videoEl.removeEventListener('seeked', finish);
            resolve();
          };
          const timer = setTimeout(finish, 300);
          this.videoEl.addEventListener('seeked', finish);
          this.videoEl.currentTime = targetTime;
        });
      }
      if (this.videoTex) this.videoTex.needsUpdate = true;
    }
    this.renderFrame(dt);
  }

  async prepareVideoAtStartForExport() {
    if (this.mode !== 'video') return;
    this.ensureAudioGraph();
    if (this.audioCtx?.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }
    this.videoEl.pause();
    this.videoEl.loop = false;

    if (this.videoEl.currentTime > 0.01) {
      await new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(fallbackTimer);
          this.videoEl.removeEventListener('seeked', finish);
          resolve();
        };
        const fallbackTimer = setTimeout(finish, 450);
        this.videoEl.addEventListener('seeked', finish);
        this.videoEl.currentTime = 0;
      });
    }
    this.renderFrame(0.016);
  }

  async startSingleLoopPlayback(onEnded) {
    if (this.mode !== 'video') return () => {};
    let finished = false;
    let safetyTimer = null;

    const handleEnded = () => {
      if (finished) return;
      finished = true;
      clearTimeout(safetyTimer);
      this.videoEl.removeEventListener('ended', handleEnded);
      this.videoEl.loop = true;
      this.videoEl.play().catch(() => {});
      onEnded?.();
    };

    const durMs = Math.ceil((this.videoEl.duration || 10) * 1000) + 1500;
    safetyTimer = setTimeout(handleEnded, durMs);
    this.videoEl.addEventListener('ended', handleEnded);

    try {
      await this.videoEl.play();
    } catch {
      handleEnded();
    }

    return () => {
      finished = true;
      clearTimeout(safetyTimer);
      this.videoEl.removeEventListener('ended', handleEnded);
      this.videoEl.loop = true;
    };
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastFrameNow = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameNow) / 1000));
      this.lastFrameNow = now;
      this.renderFrame(dt);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
  }

  drawDemoSource(dt) {
    const sw = this.demoCanvas.width;
    const sh = this.demoCanvas.height;
    const sctx = this.demoCtx;
    this.t += dt * 1.9;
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
      sctx.arc(x, y, Math.max(3.5, sw * 0.042), 0, Math.PI * 2);
      sctx.fill();
    }

    const grad = sctx.createRadialGradient(
      cx + Math.cos(this.t) * sw * 0.08,
      cy + Math.sin(this.t * 1.3) * sh * 0.08,
      2,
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

    this.demoTex.needsUpdate = true;
  }

  renderFrame(dt = 0.016) {
    if (this.mode === 'demo') {
      this.drawDemoSource(dt);
    }

    const trail = this.settings.trail;
    if (trail > 0.01) {
      const w = this.canvas.width || 1080;
      const h = this.canvas.height || 1920;
      this.ensureTrailTargets(w, h);

      this.renderer.setRenderTarget(this.rtCurr);
      this.renderer.render(this.scene, this.camera);

      this.trailMat.uniforms.uCurrTex.value = this.rtCurr.texture;
      this.trailMat.uniforms.uPrevTex.value = this.rtPrev.texture;
      this.trailMat.uniforms.uTrail.value = trail;

      this.renderer.setRenderTarget(this.rtOut);
      this.renderer.render(this.trailScene, this.camera);

      this.renderer.setRenderTarget(null);
      this.renderer.render(this.trailScene, this.camera);

      const tmp = this.rtPrev;
      this.rtPrev = this.rtOut;
      this.rtOut = tmp;
    } else {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }
  }
}
