import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const THEMES = {
  crimson: {
    bg: 0x060206,
    inner: new THREE.Color('#ff1744'),
    outer: new THREE.Color('#ff5e8e'),
    rim: new THREE.Color('#ffd166'),
    stem: new THREE.Color('#16a34a'),
    leaf: new THREE.Color('#22c55e'),
    particle: new THREE.Color('#ff85a1'),
  },
  neon: {
    bg: 0x04040e,
    inner: new THREE.Color('#f72585'),
    outer: new THREE.Color('#7209b7'),
    rim: new THREE.Color('#00f5d4'),
    stem: new THREE.Color('#06b6d4'),
    leaf: new THREE.Color('#22d3ee'),
    particle: new THREE.Color('#00f5d4'),
  },
  midnight: {
    bg: 0x02050f,
    inner: new THREE.Color('#2563eb'),
    outer: new THREE.Color('#60a5fa'),
    rim: new THREE.Color('#e2e8f0'),
    stem: new THREE.Color('#0d9488'),
    leaf: new THREE.Color('#2dd4bf'),
    particle: new THREE.Color('#93c5fd'),
  },
  gold: {
    bg: 0x090502,
    inner: new THREE.Color('#f59e0b'),
    outer: new THREE.Color('#fb7185'),
    rim: new THREE.Color('#fef08a'),
    stem: new THREE.Color('#65a30d'),
    leaf: new THREE.Color('#84cc16'),
    particle: new THREE.Color('#fde047'),
  },
  rubyLight: {
    bg: 0xf7f7f8,
    inner: new THREE.Color('#9f1239'),
    outer: new THREE.Color('#e11d48'),
    rim: new THREE.Color('#18181b'),
    stem: new THREE.Color('#15803d'),
    leaf: new THREE.Color('#166534'),
    particle: new THREE.Color('#be123c'),
  },
};

// Fast O(N) 1D Euclidean Squared Distance Transform (Felzenszwalb & Huttenlocher)
function edt1d(f, n, d, v, z) {
  let k = 0;
  v[0] = 0;
  z[0] = -1e20;
  z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dx = q - v[k];
    d[q] = dx * dx + f[v[k]];
  }
}

function computeSdfGrid(alphaMask, size, spread = 12) {
  const n = size * size;
  const fIn = new Float32Array(n);
  const fOut = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const inside = alphaMask[i] >= 128;
    fIn[i] = inside ? 0 : 1e12;
    fOut[i] = inside ? 1e12 : 0;
  }

  const colBuf = new Float32Array(size);
  const rowBuf = new Float32Array(size);
  const dBuf = new Float32Array(size);
  const vBuf = new Int32Array(size);
  const zBuf = new Float32Array(size + 1);

  const run2d = (grid) => {
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) colBuf[y] = grid[y * size + x];
      edt1d(colBuf, size, dBuf, vBuf, zBuf);
      for (let y = 0; y < size; y++) grid[y * size + x] = dBuf[y];
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) rowBuf[x] = grid[y * size + x];
      edt1d(rowBuf, size, dBuf, vBuf, zBuf);
      for (let x = 0; x < size; x++) grid[y * size + x] = dBuf[x];
    }
  };

  run2d(fIn);
  run2d(fOut);

  const out = new Uint8Array(size * size);
  for (let i = 0; i < n; i++) {
    const dist = Math.sqrt(fOut[i]) - Math.sqrt(fIn[i]);
    out[i] = Math.max(0, Math.min(255, Math.round((0.5 + dist / spread) * 255)));
  }
  return out;
}

const SDF_TEXT_VERTEX = `
  attribute vec3 aLocalPos;
  attribute vec3 aPetalOrigin;
  attribute vec4 aPetalMeta;   // x: yaw/side, y: baseTilt, z: phase(0..1), w: partType (0=petal, 1=static3D, 2=particle, 3=wing, 4=heart)
  attribute vec4 aAnim;        // x: assembleOrder(0..1), y: phraseOffset, z: randSeed, w: charSizeScale
  attribute vec3 aColor;

  uniform float uTime;
  uniform float uBloom;
  uniform float uAutoBloom;
  uniform float uAssemble;
  uniform float uCharSize;
  uniform float uScreenScale;
  uniform float uWaveAmount;

  varying vec2 vUv;
  varying float vPhraseOffset;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vUv = uv;
    vPhraseOffset = aAnim.y;

    vec3 p = aLocalPos;
    float partType = aPetalMeta.w;

    if (partType < 0.5) {
      float breath = uAutoBloom * sin(uTime * 1.45 - aPetalMeta.z * 2.2) * 0.13;
      float tilt = aPetalMeta.y * (uBloom + breath);
      p.z += sin(uTime * 2.0 + aLocalPos.y * 3.0 + aPetalMeta.x) * 0.014 * uWaveAmount;

      float ct = cos(tilt);
      float st = sin(tilt);
      p = vec3(p.x, p.y * ct - p.z * st, p.y * st + p.z * ct) + aPetalOrigin;

      float cy = cos(aPetalMeta.x);
      float sy = sin(aPetalMeta.x);
      p = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
    } else if (partType > 1.5 && partType < 2.5) {
      float rise = mod(aLocalPos.y + uTime * (0.22 + aAnim.z * 0.25) + 1.9, 3.9) - 1.9;
      float swirlAngle = uTime * 0.35 + aAnim.z * 6.2831;
      p = vec3(
        aLocalPos.x * cos(swirlAngle * 0.2) - aLocalPos.z * sin(swirlAngle * 0.2),
        rise,
        aLocalPos.x * sin(swirlAngle * 0.2) + aLocalPos.z * cos(swirlAngle * 0.2)
      );
    } else if (partType >= 2.5 && partType < 3.5) {
      float side = aPetalMeta.x;
      float flap = side * (0.18 + (0.34 + 0.14 * uBloom) * sin(uTime * 3.6 - aPetalMeta.z * 0.5));
      float cf = cos(flap);
      float sf = sin(flap);
      p = vec3(p.x * cf + p.z * sf, p.y, -p.x * sf + p.z * cf);
    } else if (partType >= 3.5) {
      float beat1 = pow(max(0.0, sin(uTime * 3.1)), 6.0);
      float beat2 = pow(max(0.0, sin(uTime * 3.1 - 0.55)), 8.0) * 0.6;
      p *= 1.0 + (beat1 + beat2) * (0.06 + 0.05 * uAutoBloom);
    } else {
      p.z += sin(uTime * 2.2 + p.x * 2.5 + p.y * 2.0) * 0.012 * uWaveAmount;
    }

    float order = aAnim.x;
    float prog = clamp((uAssemble - order * 0.72) / 0.28, 0.0, 1.0);
    float inv = 1.0 - prog;
    float ease = 1.0 - inv * inv * inv;

    if (ease < 0.999) {
      float swirl = (1.0 - ease) * (4.5 + aAnim.z * 4.0);
      float cs = cos(swirl);
      float ss = sin(swirl);
      vec3 scattered = vec3(
        p.x * cs - p.z * ss + sin(aAnim.z * 19.0) * (1.0 - ease) * 2.4,
        p.y - (1.0 - ease) * (1.6 + aAnim.z * 1.4),
        p.x * ss + p.z * cs + cos(aAnim.z * 23.0) * (1.0 - ease) * 2.4
      );
      p = mix(scattered, p, ease);
    }

    vec4 mvCenter = modelViewMatrix * vec4(p, 1.0);
    float shimmer = 0.88 + 0.22 * sin(uTime * 3.0 - p.y * 2.4 - length(p.xz) * 2.5 + aPetalMeta.z * 5.0);
    vColor = aColor * (0.92 + 0.26 * shimmer);
    float depthFade = clamp(1.12 - (-mvCenter.z - 3.2) * 0.08, 0.54, 1.08);
    vColor *= depthFade;
    vAlpha = ease * ((partType > 1.5 && partType < 2.5) ? (0.48 + 0.45 * sin(uTime * 2.4 + aAnim.z * 12.0)) : 1.0);

    float glyphScale = uCharSize * aAnim.w * uScreenScale * (0.92 + 0.08 * shimmer) * (0.35 + 0.65 * ease);
    mvCenter.xy += position.xy * glyphScale;
    gl_Position = projectionMatrix * mvCenter;
  }
`;

const SDF_TEXT_FRAGMENT = `
  uniform sampler2D uAtlas;
  uniform sampler2D uPhraseTex;
  uniform float uPhraseLen;
  uniform float uScrollStep;

  varying vec2 vUv;
  varying float vPhraseOffset;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha < 0.04) discard;

    float pos = mod(floor(vPhraseOffset + uScrollStep), max(1.0, uPhraseLen));
    vec4 phraseInfo = texture2D(uPhraseTex, vec2((pos + 0.5) / 64.0, 0.5));
    if (phraseInfo.g < 0.5) discard;

    float slot = floor(phraseInfo.r * 63.0 + 0.5);
    float col = mod(slot, 8.0);
    float row = floor(slot / 8.0);

    vec2 innerUv = mix(vec2(0.03), vec2(0.97), vUv);
    vec2 cellUv = vec2((col + innerUv.x) / 8.0, 1.0 - (row + 1.0 - innerUv.y) / 8.0);

    float sigDist = texture2D(uAtlas, cellUv).r - 0.5;
    float fw = clamp(fwidth(sigDist) * 0.75, 0.008, 0.10);
    float edgeAlpha = smoothstep(-fw, fw, sigDist);

    float finalAlpha = edgeAlpha * vAlpha;
    if (finalAlpha < 0.12) discard;

    gl_FragColor = vec4(vColor, finalAlpha);
  }
`;

// HD Photo Surface + Crisp Animated SDF Text Shader (up to 2048p crisp photo!)
const PHOTO_SURFACE_VERTEX = `
  attribute vec4 aSurfaceMeta; // x: yaw/side, y: baseTilt, z: phase, w: mode (0=petal, 1=wing, 2=heart, 3=galaxy, 4=photo3d)
  attribute vec3 aSurfaceOrigin;
  attribute vec4 aPhotoRect;   // u0, v0, u1, v1 in 2048x2048 photo atlas
  attribute vec2 aGridSize;    // cols, rows of text grid across surface

  uniform sampler2D uPhotoAtlas;
  uniform float uTime;
  uniform float uBloom;
  uniform float uAutoBloom;
  uniform float uAssemble;

  varying vec2 vSurfUv;
  varying vec4 vPhotoRect;
  varying vec2 vGridSize;
  varying float vMode;
  varying float vPhase;
  varying float vAssembleAlpha;
  varying float vLayerThreshold;
  varying float vLayerShade;
  varying float vLayerShift;

  void main() {
    vSurfUv = uv;
    vPhotoRect = aPhotoRect;
    vGridSize = aGridSize;
    vMode = aSurfaceMeta.w;
    vPhase = aSurfaceMeta.z;
    vLayerThreshold = 0.03;
    vLayerShade = 1.0;
    vLayerShift = 0.0;

    vec3 p = position;
    float mode = aSurfaceMeta.w;

    if (mode < 0.5) {
      float breath = uAutoBloom * sin(uTime * 1.45 - aSurfaceMeta.z * 2.2) * 0.13;
      float tilt = aSurfaceMeta.y * (uBloom + breath);
      p.z += sin(uTime * 2.0 + p.y * 3.0 + aSurfaceMeta.x) * 0.014;
      float ct = cos(tilt);
      float st = sin(tilt);
      p = vec3(p.x, p.y * ct - p.z * st, p.y * st + p.z * ct) + aSurfaceOrigin;
      float cy = cos(aSurfaceMeta.x);
      float sy = sin(aSurfaceMeta.x);
      p = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
    } else if (mode < 1.5) {
      float side = aSurfaceMeta.x;
      float flap = side * (0.18 + (0.34 + 0.14 * uBloom) * sin(uTime * 3.6 - aSurfaceMeta.z * 0.5));
      float cf = cos(flap);
      float sf = sin(flap);
      p = vec3(p.x * cf + p.z * sf, p.y, -p.x * sf + p.z * cf);
    } else if (mode < 2.5) {
      float beat1 = pow(max(0.0, sin(uTime * 3.1)), 6.0);
      float beat2 = pow(max(0.0, sin(uTime * 3.1 - 0.55)), 8.0) * 0.6;
      p *= 1.0 + (beat1 + beat2) * (0.06 + 0.05 * uAutoBloom);
    } else if (mode > 3.5) {
      // Multi-layer volumetric 3D depth relief + curved cylindrical depth
      vec2 sampleUv = mix(aPhotoRect.xy, aPhotoRect.zw, uv);
      vec4 tex = texture2D(uPhotoAtlas, sampleUv);
      float luma = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
      float bow = cos(p.x * 0.55) * 0.24 - 0.14;
      p.z += aSurfaceOrigin.x + bow + (luma - 0.4) * 0.92;
      p.z += sin(uTime * 2.0 + p.x * 2.2 + p.y * 2.0) * 0.015;
      vLayerThreshold = aSurfaceOrigin.y;
      vLayerShade = aSurfaceOrigin.z;
      vLayerShift = floor((aSurfaceOrigin.x + 0.5) * 7.0);
    }

    float prog = clamp((uAssemble - aSurfaceMeta.z * 0.45 - 0.15) / 0.4, 0.0, 1.0);
    vAssembleAlpha = prog * prog * (3.0 - 2.0 * prog);
    float swirl = (1.0 - vAssembleAlpha) * 2.2;
    float cs = cos(swirl);
    float ss = sin(swirl);
    p = vec3(p.x * cs - p.z * ss, p.y - (1.0 - vAssembleAlpha) * 0.5, p.x * ss + p.z * cs) * (0.55 + 0.45 * vAssembleAlpha);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const PHOTO_SURFACE_FRAGMENT = `
  uniform sampler2D uPhotoAtlas;
  uniform sampler2D uAtlas;
  uniform sampler2D uCompactPhraseTex;
  uniform float uCompactPhraseLen;
  uniform float uScrollStep;
  uniform float uTime;
  uniform float uPhotoClarity;
  uniform vec3 uRimColor;

  varying vec2 vSurfUv;
  varying vec4 vPhotoRect;
  varying vec2 vGridSize;
  varying float vMode;
  varying float vPhase;
  varying float vAssembleAlpha;
  varying float vLayerThreshold;
  varying float vLayerShade;
  varying float vLayerShift;

  void main() {
    if (vAssembleAlpha < 0.05) discard;

    // Sample full-HD 2048p photo at exact per-pixel coordinate (zero pixelation!)
    vec2 pUv = mix(vPhotoRect.xy, vPhotoRect.zw, vSurfUv);
    vec4 photo = texture2D(uPhotoAtlas, pUv);
    if (photo.a < 0.15) discard;

    float luma = dot(photo.rgb, vec3(0.299, 0.587, 0.114));
    if (luma < vLayerThreshold) discard;

    // Mask edge gently on Rose/Lotus petals so photo text blends into SDF text rim
    float edgeMask = 1.0;
    if (vMode < 0.5) {
      float ex = smoothstep(0.0, 0.06, vSurfUv.x) * smoothstep(1.0, 0.94, vSurfUv.x);
      float ey = smoothstep(0.0, 0.05, vSurfUv.y) * smoothstep(1.0, 0.93, vSurfUv.y);
      edgeMask = ex * ey;
      if (edgeMask < 0.05) discard;
    }

    // 100% Pure SDF Text Mask (NO solid background image behind text!)
    vec2 gridCoord = vSurfUv * vGridSize;
    vec2 cellIdx = floor(gridCoord);
    vec2 cellLocal = fract(gridCoord);
    float rowInv = (vGridSize.y - 1.0) - cellIdx.y;
    float charIdx = cellIdx.x + rowInv * vGridSize.x + vLayerShift;

    float pos = mod(floor(charIdx + uScrollStep), max(1.0, uCompactPhraseLen));
    vec4 phraseInfo = texture2D(uCompactPhraseTex, vec2((pos + 0.5) / 64.0, 0.5));
    if (phraseInfo.g < 0.5) discard;

    float slot = floor(phraseInfo.r * 63.0 + 0.5);
    float col = mod(slot, 8.0);
    float row = floor(slot / 8.0);
    vec2 innerUv = mix(vec2(0.04), vec2(0.96), cellLocal);
    vec2 atlasUv = vec2((col + innerUv.x) / 8.0, 1.0 - (row + 1.0 - innerUv.y) / 8.0);

    float sigDist = texture2D(uAtlas, atlasUv).r - 0.5;
    float boldBias = mix(-0.04, 0.11, uPhotoClarity) + (luma - 0.45) * 0.035;
    float fw = clamp(fwidth(sigDist) * 0.72, 0.008, 0.09);
    float textMask = smoothstep(-fw, fw, sigDist + boldBias);

    float finalAlpha = textMask * edgeMask * vAssembleAlpha;
    if (finalAlpha < 0.08) discard;

    float wave = 0.88 + 0.18 * sin(uTime * 3.0 - vSurfUv.y * 7.0 - vSurfUv.x * 4.0 + vPhase * 5.0);
    vec3 crispPhoto = pow(max(photo.rgb, vec3(0.001)), vec3(0.92)) * 1.18;
    vec3 outCol = mix(crispPhoto, crispPhoto * 1.12 + uRimColor * 0.08, 0.15) * wave * vLayerShade;

    gl_FragColor = vec4(outCol, finalAlpha);
  }
`;

export class RoseEngine {
  constructor(canvas, { transparent = false } = {}) {
    this.canvas = canvas;
    this.transparentBg = transparent;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, 9 / 16, 0.1, 100);
    this.camera.position.set(0, 1.2, 5.2);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: transparent,
      preserveDrawingBuffer: true,
    });
    if (transparent) {
      this.renderer.setClearColor(0x000000, 0);
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 0, 0);

    this.settings = {
      shape: 'rose',
      text: 'I LOVE YOU',
      theme: 'crimson',
      animMode: 'assemble',
      bloom: 0.9,
      speed: 0.65,
      textFlow: 3.5,
      charSize: 1.0,
      photoClarity: 0.8,
      autoBloom: true,
      particles: true,
    };

    this.photos = [];
    this.photoRects = [];
    this.customDrawing = null;
    this.roseGroup = new THREE.Group();
    this.scene.add(this.roseGroup);

    // 1024x1024 Real Euclidean SDF Glyph Atlas (linear, no mipmaps -> razor sharp!)
    this.atlasData = new Uint8Array(1024 * 1024 * 4);
    this.atlasTex = new THREE.DataTexture(this.atlasData, 1024, 1024, THREE.RGBAFormat);
    this.atlasTex.flipY = true;
    this.atlasTex.minFilter = THREE.LinearFilter;
    this.atlasTex.magFilter = THREE.LinearFilter;
    this.atlasTex.generateMipmaps = false;

    this.glyphDrawCanvas = document.createElement('canvas');
    this.glyphDrawCanvas.width = 128;
    this.glyphDrawCanvas.height = 128;
    this.glyphDrawCtx = this.glyphDrawCanvas.getContext('2d', { willReadFrequently: true });

    // 2048x2048 High-Res Photo Atlas (up to 4 photos @ 1024x1024 each, or 1 @ 2048x2048!)
    this.photoAtlasCanvas = document.createElement('canvas');
    this.photoAtlasCanvas.width = 2048;
    this.photoAtlasCanvas.height = 2048;
    this.photoAtlasCtx = this.photoAtlasCanvas.getContext('2d');
    this.photoAtlasTex = new THREE.CanvasTexture(this.photoAtlasCanvas);
    this.photoAtlasTex.colorSpace = THREE.SRGBColorSpace;
    this.photoAtlasTex.minFilter = THREE.LinearFilter;
    this.photoAtlasTex.magFilter = THREE.LinearFilter;
    this.photoAtlasTex.generateMipmaps = false;
    this.photoAtlasTex.anisotropy = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());

    this.phraseData = new Uint8Array(64 * 4);
    this.phraseTex = new THREE.DataTexture(this.phraseData, 64, 1, THREE.RGBAFormat);
    this.phraseTex.minFilter = THREE.NearestFilter;
    this.phraseTex.magFilter = THREE.NearestFilter;
    this.phraseLen = 11;

    // Compact non-space phrase texture for photo-clip surfaces (zero missing holes on faces!)
    this.compactPhraseData = new Uint8Array(64 * 4);
    this.compactPhraseTex = new THREE.DataTexture(this.compactPhraseData, 64, 1, THREE.RGBAFormat);
    this.compactPhraseTex.minFilter = THREE.NearestFilter;
    this.compactPhraseTex.magFilter = THREE.NearestFilter;
    this.compactPhraseLen = 8;

    this.mesh = null;
    this.photoMesh = null;

    this.uniforms = {
      uAtlas: { value: this.atlasTex },
      uPhotoAtlas: { value: this.photoAtlasTex },
      uPhraseTex: { value: this.phraseTex },
      uPhraseLen: { value: 11 },
      uCompactPhraseTex: { value: this.compactPhraseTex },
      uCompactPhraseLen: { value: 8 },
      uScrollStep: { value: 0 },
      uTime: { value: 0 },
      uBloom: { value: 0.9 },
      uAutoBloom: { value: 1.0 },
      uAssemble: { value: 1.0 },
      uCharSize: { value: 0.088 },
      uScreenScale: { value: 1.0 },
      uWaveAmount: { value: 1.0 },
      uPhotoClarity: { value: 0.8 },
      uRimColor: { value: THEMES.crimson.rim.clone() },
    };

    this.running = false;
    this.rafId = null;
    this.t = 0;
    this.assembleTimer = 0;

    this.rebuildAtlasAndPhrase();
    this.rebuildGeometry();
    this.applyTheme();
  }

  rebuildAtlasAndPhrase() {
    const raw = (this.settings.text || 'I LOVE YOU').trim();
    const phrase = (raw.length > 0 ? raw : 'I LOVE YOU') + ' ';
    const chars = Array.from(phrase).slice(0, 64);
    this.phraseLen = chars.length;

    const uniqueMap = new Map();
    const uniqueList = [];
    for (const ch of chars) {
      if (ch === ' ') continue;
      if (!uniqueMap.has(ch) && uniqueList.length < 63) {
        uniqueMap.set(ch, uniqueList.length);
        uniqueList.push(ch);
      }
    }
    if (!uniqueMap.has('♥') && uniqueList.length < 64) {
      uniqueMap.set('♥', uniqueList.length);
      uniqueList.push('♥');
    }

    // Build exact Euclidean SDF for each unique character
    this.atlasData.fill(0);
    const gctx = this.glyphDrawCtx;
    const cellSize = 128;
    const mask = new Uint8Array(cellSize * cellSize);

    for (let i = 0; i < uniqueList.length; i++) {
      gctx.clearRect(0, 0, cellSize, cellSize);
      gctx.textAlign = 'center';
      gctx.textBaseline = 'middle';
      gctx.font = '800 88px "Cascadia Code", "Fira Code", Consolas, "Segoe UI Symbol", sans-serif';
      gctx.fillStyle = '#ffffff';
      gctx.fillText(uniqueList[i], 64, 66);

      const img = gctx.getImageData(0, 0, cellSize, cellSize).data;
      for (let p = 0; p < cellSize * cellSize; p++) {
        mask[p] = img[p * 4 + 3];
      }
      const sdf = computeSdfGrid(mask, cellSize, 14);

      const atlasCol = i % 8;
      const atlasRow = Math.floor(i / 8);
      const xOff = atlasCol * cellSize;
      const yOff = atlasRow * cellSize;

      for (let y = 0; y < cellSize; y++) {
        for (let x = 0; x < cellSize; x++) {
          const val = sdf[y * cellSize + x];
          const dst = ((yOff + y) * 1024 + (xOff + x)) * 4;
          this.atlasData[dst] = val;
          this.atlasData[dst + 1] = val;
          this.atlasData[dst + 2] = val;
          this.atlasData[dst + 3] = 255;
        }
      }
    }
    this.atlasTex.needsUpdate = true;

    this.phraseData.fill(0);
    for (let i = 0; i < 64; i++) {
      const ch = chars[i % chars.length];
      const base = i * 4;
      if (ch === ' ') {
        this.phraseData[base] = 0;
        this.phraseData[base + 1] = 0;
        this.phraseData[base + 2] = 0;
        this.phraseData[base + 3] = 255;
      } else {
        const slot = uniqueMap.get(ch) ?? 0;
        this.phraseData[base] = Math.round((slot / 63) * 255);
        this.phraseData[base + 1] = 255;
        this.phraseData[base + 2] = 0;
        this.phraseData[base + 3] = 255;
      }
    }
    this.phraseTex.needsUpdate = true;
    this.uniforms.uPhraseLen.value = this.phraseLen;

    // Pack space-free compact sequence so every pixel cell on photo surfaces holds a crisp letter
    const compactChars = chars.filter((c) => c !== ' ');
    const seq = compactChars.length > 0 ? compactChars : ['♥'];
    this.compactPhraseLen = seq.length;
    this.compactPhraseData.fill(0);
    for (let i = 0; i < 64; i++) {
      const ch = seq[i % seq.length];
      const slot = uniqueMap.get(ch) ?? 0;
      const base = i * 4;
      this.compactPhraseData[base] = Math.round((slot / 63) * 255);
      this.compactPhraseData[base + 1] = 255;
      this.compactPhraseData[base + 2] = 0;
      this.compactPhraseData[base + 3] = 255;
    }
    this.compactPhraseTex.needsUpdate = true;
    this.uniforms.uCompactPhraseLen.value = this.compactPhraseLen;
  }

  rebuildPhotoAtlas() {
    const ctx = this.photoAtlasCtx;
    ctx.clearRect(0, 0, 2048, 2048);
    this.photoRects = [];

    const list = this.photos.slice(0, 9);
    if (list.length === 0) {
      this.photoAtlasTex.needsUpdate = true;
      return;
    }

    const grid = list.length === 1 ? 1 : list.length <= 4 ? 2 : 3;
    const tile = Math.floor(2048 / grid);
    const pad = 12;
    const inner = tile - pad * 2;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    list.forEach((pObj, idx) => {
      const col = idx % grid;
      const row = Math.floor(idx / grid);
      const dx = col * tile + pad;
      const dy = row * tile + pad;

      // Draw photo filling its tile cleanly; store UV rect + natural aspect
      ctx.drawImage(pObj.img, dx, dy, inner, inner);

      // Flip Y for CanvasTexture UV (y=0 in canvas is v=1.0 in WebGL)
      const u0 = dx / 2048;
      const u1 = (dx + inner) / 2048;
      const vTop = 1 - dy / 2048;
      const vBot = 1 - (dy + inner) / 2048;
      this.photoRects.push({
        rect: [u0, vBot, u1, vTop],
        aspect: pObj.naturalWidth / pObj.naturalHeight,
      });
    });

    this.photoAtlasTex.needsUpdate = true;
  }

  // Computes aspect-preserving sub-rect within tile rect so faces never stretch!
  getAspectRect(photoIdx, targetAspect) {
    const entry = this.photoRects[photoIdx % this.photoRects.length];
    const [u0, v0, u1, v1] = entry.rect;
    const photoAspect = entry.aspect;

    let su0 = u0;
    let sv0 = v0;
    let su1 = u1;
    let sv1 = v1;

    if (photoAspect > targetAspect) {
      const keep = targetAspect / photoAspect;
      const mid = (u0 + u1) * 0.5;
      const half = (u1 - u0) * 0.5 * keep;
      su0 = mid - half;
      su1 = mid + half;
    } else if (photoAspect < targetAspect) {
      const keep = photoAspect / targetAspect;
      const mid = (v0 + v1) * 0.5;
      const half = (v1 - v0) * 0.5 * keep;
      sv0 = mid - half;
      sv1 = mid + half;
    }
    return [su0, sv0, su1, sv1];
  }

  buildRoseShape(pushPoint, pushSurfaceGeo, theme) {
    const hasPhotos = this.photos.length > 0;
    const goldenAngle = 137.508 * (Math.PI / 180);
    const layers = [
      { count: 6, cols: 14, rows: 16, width: 0.44, height: 0.68, rMin: 0.02, rMax: 0.08, tMin: 0.04, tMax: 0.18, yBase: 0.22, orderStart: 0.12, orderEnd: 0.26, photoLayer: false },
      { count: 9, cols: 20, rows: 24, width: 0.72, height: 0.96, rMin: 0.09, rMax: 0.22, tMin: 0.22, tMax: 0.44, yBase: 0.15, orderStart: 0.24, orderEnd: 0.44, photoLayer: false },
      { count: 11, cols: 24, rows: 28, width: 1.06, height: 1.28, rMin: 0.23, rMax: 0.41, tMin: 0.46, tMax: 0.74, yBase: 0.09, orderStart: 0.42, orderEnd: 0.68, photoLayer: hasPhotos },
      { count: 14, cols: 30, rows: 34, width: 1.44, height: 1.56, rMin: 0.42, rMax: 0.65, tMin: 0.76, tMax: 1.15, yBase: 0.01, orderStart: 0.62, orderEnd: 0.92, photoLayer: hasPhotos },
    ];

    let globalPetalIdx = 0;
    for (let lIdx = 0; lIdx < layers.length; lIdx++) {
      const layer = layers[lIdx];
      for (let i = 0; i < layer.count; i++) {
        const pNorm = i / Math.max(1, layer.count - 1);
        const yaw = globalPetalIdx * goldenAngle;
        const radius = layer.rMin + pNorm * (layer.rMax - layer.rMin);
        const baseTilt = layer.tMin + pNorm * (layer.tMax - layer.tMin);
        const yOffset = layer.yBase - pNorm * 0.06;
        const origin = [0, yOffset, radius];
        const petalPhase = globalPetalIdx / 40;
        const petalOrderBase = layer.orderStart + pNorm * (layer.orderEnd - layer.orderStart);
        const isPhotoPetal = layer.photoLayer && hasPhotos;

        const calcPos = (u, v) => {
          const xNorm = (u - 0.5) * 2;
          const ruffle = Math.sin(v * 14.0 + i) * 0.02 * v;
          const contour = Math.sin(Math.pow(v, 0.62) * Math.PI) * 0.96 + 0.1 + ruffle;
          const x = xNorm * contour * (layer.width * 0.5);
          const y = v * layer.height;
          const cup = -Math.pow(xNorm * contour, 2) * (0.34 + 0.16 * Math.sin(v * Math.PI));
          const veinRidge = Math.exp(-Math.pow(xNorm * 4.5, 2)) * 0.03 * (1 - v);
          const curl = Math.pow(Math.max(0, v - 0.62), 2) * (0.45 + lIdx * 0.38);
          const z = cup + curl + veinRidge + Math.sin(v * Math.PI) * 0.12;
          return [x, y, z];
        };

        // Add crisp curved HD Photo Mesh on photo petals
        if (isPhotoPetal) {
          const segU = 16;
          const segV = 20;
          const geo = new THREE.PlaneGeometry(1, 1, segU, segV);
          const posAttr = geo.attributes.position;
          const uvAttr = geo.attributes.uv;
          for (let vi = 0; vi < posAttr.count; vi++) {
            const u = uvAttr.getX(vi);
            const v = uvAttr.getY(vi);
            const [px, py, pz] = calcPos(u, v);
            posAttr.setXYZ(vi, px, py, pz);
          }
          const rect = this.getAspectRect(globalPetalIdx, layer.width / layer.height);
          pushSurfaceGeo(geo, origin, [yaw, baseTilt, petalPhase, 0], rect, [lIdx === 3 ? 46 : 34, lIdx === 3 ? 42 : 32]);
        }

        // Crisp SDF Text skeleton / full text petals
        for (let r = 0; r < layer.rows; r++) {
          const v = r / (layer.rows - 1);
          for (let c = 0; c < layer.cols; c++) {
            const u = c / (layer.cols - 1);
            const xNorm = (u - 0.5) * 2;
            const isEdge = Math.abs(xNorm) > 0.85 || v > 0.91 || v < 0.07;
            // On photo petals, render crisp SDF text rim + spine around the HD photo surface
            if (isPhotoPetal && !isEdge) continue;

            const [x, y, z] = calcPos(u, v);
            const grad = new THREE.Color().lerpColors(theme.inner, theme.outer, v * 0.72 + lIdx * 0.1);
            let sizeScale = 0.94 - lIdx * 0.05;
            if (isEdge) {
              grad.lerp(theme.rim, 0.75);
              sizeScale *= 1.08;
            }
            pushPoint(
              [x, y, z],
              origin,
              [yaw, baseTilt, petalPhase, 0],
              [petalOrderBase + v * 0.08, c + r * layer.cols, ((c * 13 + r * 7 + globalPetalIdx) % 97) / 97, sizeScale],
              [grad.r, grad.g, grad.b]
            );
          }
        }
        globalPetalIdx++;
      }
    }

    // 5 Detailed Long Pointed Sepals
    for (let s = 0; s < 5; s++) {
      const yaw = (s / 5) * Math.PI * 2 + 0.3;
      for (let r = 0; r < 14; r++) {
        const v = r / 13;
        const w = Math.pow(1 - v, 0.85) * 0.24 + 0.015;
        for (let c = 0; c < 8; c++) {
          const xNorm = (c / 7 - 0.5) * 2;
          const lx = xNorm * w;
          const ly = 0.04 - v * 0.42;
          const lz = 0.26 + v * 0.52 - Math.pow(v, 2) * 0.32;
          const cy = Math.cos(yaw);
          const sy = Math.sin(yaw);
          const isEdge = Math.abs(xNorm) > 0.75;
          pushPoint(
            [lx * cy + lz * sy, ly, -lx * sy + lz * cy],
            [0, 0, 0],
            [0, 0, 0, 1],
            [0.1 + v * 0.1, c + r * 8, s * 0.19, isEdge ? 0.92 : 0.78],
            [theme.leaf.r, theme.leaf.g, theme.leaf.b]
          );
        }
      }
    }

    // Detailed Curved Stem + 6 Thorns
    const stemCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.08, 0),
      new THREE.Vector3(0.09, -0.72, 0.06),
      new THREE.Vector3(-0.08, -1.58, -0.05),
      new THREE.Vector3(0.03, -2.5, 0.02),
    ]);
    for (let i = 0; i < 86; i++) {
      const t = i / 85;
      const pt = stemCurve.getPoint(t);
      const radius = 0.072 * (1 - t * 0.16);
      for (let j = 0; j < 8; j++) {
        const a = (j / 8) * Math.PI * 2 + t * 4.5;
        const shade = 0.78 + 0.32 * Math.cos(a);
        pushPoint(
          [pt.x + Math.cos(a) * radius, pt.y, pt.z + Math.sin(a) * radius],
          [0, 0, 0],
          [0, 0, 0, 1],
          [t * 0.18, j + i * 8, (i * 0.13) % 1, 0.72],
          [theme.stem.r * shade, theme.stem.g * shade, theme.stem.b * shade]
        );
      }
    }

    for (let k = 0; k < 6; k++) {
      const t = 0.18 + k * 0.13;
      const pt = stemCurve.getPoint(t);
      const angle = k * 2.3 + 0.4;
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      for (let r = 0; r < 6; r++) {
        const v = r / 5;
        const len = v * 0.16;
        const spread = (1 - v) * 0.035;
        for (let w = -1; w <= 1; w++) {
          pushPoint(
            [pt.x + dx * (0.06 + len), pt.y + v * 0.07 + w * spread, pt.z + dz * (0.06 + len)],
            [0, 0, 0],
            [0, 0, 0, 1],
            [t * 0.18 + 0.04, r * 3 + w + 1, k * 0.15, 0.68],
            [theme.rim.r * 0.85, theme.stem.g * 0.9, theme.stem.b * 0.6]
          );
        }
      }
    }

    // 3 Detailed Serrated Botanical Leaves
    const leafDefs = [
      { attach: stemCurve.getPoint(0.32), yaw: 0.22, roll: -0.95, pitch: 0.45, scale: 1.0 },
      { attach: stemCurve.getPoint(0.54), yaw: Math.PI + 0.35, roll: 0.95, pitch: 0.42, scale: 1.08 },
      { attach: stemCurve.getPoint(0.76), yaw: -0.9, roll: -0.88, pitch: 0.48, scale: 0.88 },
    ];
    for (let l = 0; l < leafDefs.length; l++) {
      const ld = leafDefs[l];
      const rows = 22;
      const cols = 18;
      const mat = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(ld.pitch, ld.yaw, ld.roll));
      for (let r = 0; r < rows; r++) {
        const v = r / (rows - 1);
        const serration = 1.0 + 0.08 * Math.sin(v * 30.0);
        const w = Math.sin(Math.pow(v, 0.65) * Math.PI) * 0.36 * ld.scale * serration;
        for (let c = 0; c < cols; c++) {
          const u = c / (cols - 1);
          const xNorm = (u - 0.5) * 2;
          const isMidrib = Math.abs(xNorm) < 0.1;
          const isLatVein = Math.abs(((v - Math.abs(xNorm) * 0.22) * 6.0) % 1.0 - 0.5) < 0.09;
          const isRim = Math.abs(xNorm) > 0.86;
          const vec = new THREE.Vector3(
            xNorm * w,
            v * 0.94 * ld.scale,
            Math.sin(v * Math.PI) * 0.12 - Math.abs(xNorm) * 0.08
          ).applyMatrix4(mat);
          const cMul = isMidrib || isRim ? 1.3 : isLatVein ? 1.12 : 0.85;
          pushPoint(
            [ld.attach.x + vec.x, ld.attach.y + vec.y, ld.attach.z + vec.z],
            [0, 0, 0],
            [0, 0, 0, 1],
            [0.08 + v * 0.14, c + r * cols, l * 0.43, isMidrib || isRim ? 0.82 : 0.7],
            [theme.leaf.r * cMul, theme.leaf.g * cMul, theme.leaf.b * cMul]
          );
        }
      }
    }
    this.roseGroup.position.y = 0.28;
  }

  buildHeartShape(pushPoint, pushSurfaceGeo, theme) {
    const hasPhotos = this.photos.length > 0;

    if (hasPhotos) {
      // Build Front & Back Curved 3D Heart HD Photo Shells!
      for (const side of [1, -1]) {
        const segU = 56;
        const segP = 28;
        const geo = new THREE.PlaneGeometry(1, 1, segU, segP);
        const posAttr = geo.attributes.position;
        const uvAttr = geo.attributes.uv;

        for (let vi = 0; vi < posAttr.count; vi++) {
          const uNorm = uvAttr.getX(vi);
          const pNorm = uvAttr.getY(vi); // 0 = center pole, 1 = outer heart rim
          const uAngle = uNorm * Math.PI * 2;
          const phi = pNorm * Math.PI * 0.5;
          const rScale = Math.sin(phi);
          const hx = 16 * Math.pow(Math.sin(uAngle), 3);
          const hy = 13 * Math.cos(uAngle) - 5 * Math.cos(2 * uAngle) - 2 * Math.cos(3 * uAngle) - Math.cos(4 * uAngle);
          const x = (hx / 16) * 1.48 * rScale;
          const y = ((hy + 2.2) / 16) * 1.48 * rScale;
          const z = side * Math.cos(phi) * 0.68 * (0.42 + 0.58 * rScale);
          posAttr.setXYZ(vi, x, y, z);

          const pu = Math.max(0, Math.min(1, (x + 1.48) / 2.96));
          const pv = Math.max(0, Math.min(1, (y + 1.35) / 2.7));
          uvAttr.setXY(vi, side === 1 ? pu : 1 - pu, pv);
        }
        const rect = this.getAspectRect(side === 1 ? 0 : 1, 1.05);
        pushSurfaceGeo(geo, [0, 0, 0], [0, 0, 0, 2], rect, [68, 56]);
      }
    }

    // Crisp SDF Text Heart Rim (or full volumetric 3D text heart when no photo)
    const uSteps = 84;
    const pSteps = hasPhotos ? 6 : 44;
    for (let pi = 0; pi < pSteps; pi++) {
      const phi = hasPhotos
        ? Math.PI * 0.5 + ((pi / (pSteps - 1)) - 0.5) * 0.16
        : (pi / (pSteps - 1)) * Math.PI;
      const rScale = Math.sin(phi);
      const z = Math.cos(phi) * 0.72 * (0.42 + 0.58 * rScale);

      for (let ui = 0; ui < uSteps; ui++) {
        const u = (ui / uSteps) * Math.PI * 2;
        const hx = 16 * Math.pow(Math.sin(u), 3);
        const hy = 13 * Math.cos(u) - 5 * Math.cos(2 * u) - 2 * Math.cos(3 * u) - Math.cos(4 * u);
        const x = (hx / 16) * 1.52 * rScale;
        const y = ((hy + 2.2) / 16) * 1.52 * rScale;
        const isRim = Math.abs(phi - Math.PI * 0.5) < 0.09;

        const col = new THREE.Color().lerpColors(theme.inner, theme.outer, (y + 1.35) / 2.7);
        if (isRim) col.lerp(theme.rim, 0.85);
        pushPoint(
          [x, y, z],
          [0, 0, 0],
          [0, 0, ui / uSteps, 4],
          [(ui / uSteps) * 0.72 + (pi / pSteps) * 0.24, ui + pi * uSteps, ((ui * 17 + pi) % 89) / 89, isRim ? 1.04 : 0.86],
          [col.r, col.g, col.b]
        );
      }
    }

    // Two detailed orbital halo ribbons circling the 3D Heart
    const haloTilts = [new THREE.Euler(0.45, 0.2, 0.55), new THREE.Euler(-0.35, -0.25, -0.52)];
    for (let h = 0; h < haloTilts.length; h++) {
      const mat = new THREE.Matrix4().makeRotationFromEuler(haloTilts[h]);
      for (let k = 0; k < 140; k++) {
        const a = (k / 140) * Math.PI * 2;
        const vec = new THREE.Vector3(Math.cos(a) * 1.85, 0, Math.sin(a) * 1.85).applyMatrix4(mat);
        pushPoint(
          [vec.x, vec.y, vec.z],
          [0, 0, 0],
          [0, 0, k / 140, 1],
          [0.5 + (k / 140) * 0.4, k, (k * 0.17) % 1, 0.88],
          [theme.rim.r, theme.rim.g, theme.rim.b]
        );
      }
    }
    this.roseGroup.position.y = 0;
  }

  buildButterflyShape(pushPoint, pushSurfaceGeo, theme) {
    const hasPhotos = this.photos.length > 0;

    if (hasPhotos) {
      for (const side of [-1, 1]) {
        const segT = 56;
        const segS = 22;
        const geo = new THREE.PlaneGeometry(1, 1, segT, segS);
        const posAttr = geo.attributes.position;
        const uvAttr = geo.attributes.uv;

        for (let vi = 0; vi < posAttr.count; vi++) {
          const tNorm = uvAttr.getX(vi);
          const sNorm = 0.08 + uvAttr.getY(vi) * 0.9;
          const theta = tNorm * Math.PI;
          const scallop = 1.0 + 0.035 * Math.sin(theta * 14.0) * sNorm;
          const r = (Math.exp(Math.cos(theta)) - 2 * Math.cos(4 * theta) + Math.pow(Math.sin(theta / 12), 5)) * scallop;
          const wx = Math.sin(theta) * r * sNorm * 0.56 * side;
          const wy = Math.cos(theta) * r * sNorm * 0.56 + 0.15;
          const wz = Math.sin(sNorm * Math.PI) * 0.15;
          posAttr.setXYZ(vi, wx, wy, wz);

          const pu = Math.max(0, Math.min(1, Math.abs(wx) / 1.95));
          const pv = Math.max(0, Math.min(1, (wy + 1.45) / 2.95));
          uvAttr.setXY(vi, side === -1 ? 1 - pu : pu, pv);
        }
        const rect = this.getAspectRect(side === -1 ? 0 : 1, 0.72);
        pushSurfaceGeo(geo, [0, 0, 0], [side, 0, 0.5, 1], rect, [48, 52]);
      }
    }

    const tSteps = 76;
    const sSteps = hasPhotos ? 4 : 28;
    for (const side of [-1, 1]) {
      for (let si = 1; si <= sSteps; si++) {
        const s = hasPhotos ? 0.92 + (si / sSteps) * 0.08 : si / sSteps;
        for (let ti = 0; ti < tSteps; ti++) {
          const theta = (ti / (tSteps - 1)) * Math.PI;
          const scallop = 1.0 + 0.035 * Math.sin(theta * 14.0) * s;
          const r = (Math.exp(Math.cos(theta)) - 2 * Math.cos(4 * theta) + Math.pow(Math.sin(theta / 12), 5)) * scallop;
          const wx = Math.sin(theta) * r * s * 0.58 * side;
          const wy = Math.cos(theta) * r * s * 0.58 + 0.15;
          const wz = Math.sin(s * Math.PI) * 0.16;
          const isRim = si >= sSteps - 1;
          const isVein = Math.abs(Math.sin(theta * 7.0)) < 0.11 || Math.abs(s - 0.55) < 0.025;

          const col = new THREE.Color().lerpColors(theme.inner, theme.outer, s);
          let sizeScale = 0.86;
          if (isRim || isVein) {
            col.lerp(theme.rim, isRim ? 0.85 : 0.45);
            sizeScale *= isRim ? 1.1 : 0.98;
          }
          pushPoint(
            [wx, wy, wz],
            [0, 0, 0],
            [side, 0, s, 3],
            [s * 0.7 + (ti / tSteps) * 0.2, ti + si * tSteps, ((ti * 7 + si) % 73) / 73, sizeScale],
            [col.r, col.g, col.b]
          );
        }
      }
    }

    // Segmented Body + Clubbed Antennae
    for (let i = 0; i < 55; i++) {
      const v = i / 54;
      const y = -0.82 + v * 1.65;
      const seg = 1 + 0.12 * Math.sin(v * 32);
      const r = (0.085 * Math.sin(v * Math.PI) + 0.025) * seg;
      for (let j = 0; j < 8; j++) {
        const a = (j / 8) * Math.PI * 2;
        pushPoint(
          [Math.cos(a) * r, y, Math.sin(a) * r],
          [0, 0, 0],
          [0, 0, 0, 1],
          [v * 0.25, j + i * 8, i * 0.1, 0.8],
          [theme.rim.r, theme.rim.g, theme.rim.b]
        );
      }
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < 24; i++) {
        const v = i / 23;
        pushPoint(
          [side * (0.06 + Math.pow(v, 1.4) * 0.48), 0.78 + v * 0.56, Math.sin(v * Math.PI) * 0.14],
          [0, 0, 0],
          [0, 0, 0, 1],
          [0.25 + v * 0.2, i, v, v > 0.85 ? 1.25 : 0.8],
          [theme.rim.r, theme.rim.g, theme.rim.b]
        );
      }
    }
    this.roseGroup.position.y = 0;
  }

  buildLotusShape(pushPoint, pushSurfaceGeo, theme) {
    const hasPhotos = this.photos.length > 0;
    const rings = [
      { count: 6, cols: 16, rows: 18, w: 0.62, h: 0.88, r: 0.11, tilt: 0.2, y: 0.1 },
      { count: 10, cols: 22, rows: 24, w: 0.9, h: 1.15, r: 0.24, tilt: 0.52, y: 0.04 },
      { count: 12, cols: 26, rows: 28, w: 1.18, h: 1.4, r: 0.38, tilt: 0.92, y: -0.02 },
      { count: 14, cols: 28, rows: 30, w: 1.36, h: 1.54, r: 0.52, tilt: 1.28, y: -0.08 },
    ];
    let idx = 0;
    for (let l = 0; l < rings.length; l++) {
      const ring = rings[l];
      for (let i = 0; i < ring.count; i++) {
        const yaw = (i / ring.count) * Math.PI * 2 + l * 0.26;
        const isPhotoPetal = l >= 2 && hasPhotos;

        const calcPos = (u, v) => {
          const xNorm = (u - 0.5) * 2;
          const contour = Math.sin(v * Math.PI) * 0.96 + 0.06;
          const x = xNorm * contour * (ring.w * 0.5);
          const y = v * ring.h;
          const keel = Math.exp(-Math.pow(xNorm * 5, 2)) * 0.04;
          const z = -Math.pow(xNorm * contour, 2) * 0.36 + keel + Math.sin(v * Math.PI) * 0.16;
          return [x, y, z];
        };

        if (isPhotoPetal) {
          const geo = new THREE.PlaneGeometry(1, 1, 14, 18);
          const posAttr = geo.attributes.position;
          const uvAttr = geo.attributes.uv;
          for (let vi = 0; vi < posAttr.count; vi++) {
            const [px, py, pz] = calcPos(uvAttr.getX(vi), uvAttr.getY(vi));
            posAttr.setXYZ(vi, px, py, pz);
          }
          const rect = this.getAspectRect(idx, ring.w / ring.h);
          pushSurfaceGeo(geo, [0, ring.y, ring.r], [yaw, ring.tilt, idx / 42, 0], rect, [44, 42]);
        }

        for (let r = 0; r < ring.rows; r++) {
          const v = r / (ring.rows - 1);
          for (let c = 0; c < ring.cols; c++) {
            const u = c / (ring.cols - 1);
            const xNorm = (u - 0.5) * 2;
            const isEdge = Math.abs(xNorm) > 0.85 || v > 0.91;
            if (isPhotoPetal && !isEdge) continue;

            const [x, y, z] = calcPos(u, v);
            const col = new THREE.Color().lerpColors(theme.inner, theme.outer, v * 0.8);
            if (isEdge) col.lerp(theme.rim, 0.78);
            pushPoint(
              [x, y, z],
              [0, ring.y, ring.r],
              [yaw, ring.tilt, idx / 42, 0],
              [l * 0.2 + v * 0.22, c + r * ring.cols, ((c + r + idx) % 67) / 67, 0.88],
              [col.r, col.g, col.b]
            );
          }
        }
        idx++;
      }
    }
    for (let i = 0; i < 200; i++) {
      const a = i * 2.39996;
      const rad = Math.sqrt(i / 200) * 0.3;
      pushPoint(
        [Math.cos(a) * rad, 0.34 + (1 - rad) * 0.14, Math.sin(a) * rad],
        [0, 0, 0],
        [0, 0, 0, 1],
        [0.1, i, (i * 0.3) % 1, 0.88],
        [theme.rim.r, theme.rim.g, theme.rim.b]
      );
    }
    for (let s = 0; s < 32; s++) {
      const a = (s / 32) * Math.PI * 2;
      for (let h = 0; h < 6; h++) {
        const t = h / 5;
        pushPoint(
          [Math.cos(a) * (0.28 + t * 0.12), 0.34 + t * 0.32, Math.sin(a) * (0.28 + t * 0.12)],
          [0, 0, 0],
          [0, 0, 0, 1],
          [0.15 + t * 0.1, h + s * 6, s * 0.1, h === 5 ? 1.05 : 0.72],
          [theme.rim.r, theme.rim.g, theme.rim.b]
        );
      }
    }
    for (let ring = 0; ring < 3; ring++) {
      const rad = 1.45 + ring * 0.34;
      const cnt = 64 + ring * 18;
      for (let k = 0; k < cnt; k++) {
        const a = (k / cnt) * Math.PI * 2;
        pushPoint(
          [Math.cos(a) * rad, -0.45, Math.sin(a) * rad],
          [0, 0, 0],
          [0, 0, ring / 3, 1],
          [0.5 + ring * 0.12, k, k / cnt, 0.85],
          [theme.leaf.r, theme.leaf.g, theme.leaf.b]
        );
      }
    }
    this.roseGroup.position.y = -0.05;
  }

  buildInfinityShape(pushPoint, theme) {
    const steps = 320;
    const ring = 20;
    for (let i = 0; i < steps; i++) {
      const t = (i / steps) * Math.PI * 2;
      const denom = 1 + Math.sin(t) * Math.sin(t);
      const cx = (1.78 * Math.cos(t)) / denom;
      const cy = (1.78 * Math.sin(t) * Math.cos(t)) / denom;
      const cz = 0.45 * Math.sin(t);

      const dt = 0.01;
      const denom2 = 1 + Math.sin(t + dt) * Math.sin(t + dt);
      const nx = (1.78 * Math.cos(t + dt)) / denom2 - cx;
      const ny = (1.78 * Math.sin(t + dt) * Math.cos(t + dt)) / denom2 - cy;
      const nz = 0.45 * Math.sin(t + dt) - cz;
      const tangent = new THREE.Vector3(nx, ny, nz).normalize();
      const up = new THREE.Vector3(0, 0, 1);
      const binorm = new THREE.Vector3().crossVectors(tangent, up).normalize();
      const norm = new THREE.Vector3().crossVectors(binorm, tangent).normalize();

      for (let j = 0; j < ring; j++) {
        const a = (j / ring) * Math.PI * 2 + t * 3;
        const rad = 0.25;
        const isRail = j % 5 === 0;
        const p = new THREE.Vector3(cx, cy, cz)
          .addScaledVector(binorm, Math.cos(a) * rad)
          .addScaledVector(norm, Math.sin(a) * rad * 0.52);

        const col = isRail
          ? theme.rim
          : new THREE.Color().lerpColors(theme.inner, theme.outer, (Math.sin(t * 2 + a) + 1) * 0.5);
        pushPoint(
          [p.x, p.y, p.z],
          [0, 0, 0],
          [0, 0, i / steps, 1],
          [i / steps, j + i * ring, (i * 0.17) % 1, isRail ? 0.98 : 0.82],
          [col.r, col.g, col.b]
        );
      }
    }
    this.roseGroup.position.y = 0;
  }

  buildGalaxyShape(pushPoint, pushSurfaceGeo, theme) {
    const hasPhotos = this.photos.length > 0;
    if (hasPhotos) {
      const geo = new THREE.SphereGeometry(0.84, 48, 36);
      const rect = this.getAspectRect(0, 1.8);
      pushSurfaceGeo(geo, [0, 0, 0], [0, 0, 0, 3], rect, [92, 48]);
    } else {
      const latSteps = 48;
      const lonSteps = 72;
      for (let la = 0; la < latSteps; la++) {
        const v = la / (latSteps - 1);
        const phi = v * Math.PI;
        for (let lo = 0; lo < lonSteps; lo++) {
          const theta = (lo / lonSteps) * Math.PI * 2;
          const r = 0.84;
          const col = new THREE.Color().lerpColors(theme.inner, theme.outer, v);
          pushPoint(
            [r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta)],
            [0, 0, 0],
            [0, 0, v, 1],
            [v * 0.4, lo + la * lonSteps, (lo * 0.13) % 1, 0.86],
            [col.r, col.g, col.b]
          );
        }
      }
    }

    const tiltMat = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.45, 0, 0.28));
    for (let rIdx = 0; rIdx < 24; rIdx++) {
      if (rIdx === 14 || rIdx === 15) continue;
      const rad = 1.08 + rIdx * 0.048;
      const count = Math.floor(54 + rIdx * 4);
      for (let k = 0; k < count; k++) {
        const a = (k / count) * Math.PI * 2 + rIdx * 0.2;
        const vec = new THREE.Vector3(Math.cos(a) * rad, (Math.random() - 0.5) * 0.03, Math.sin(a) * rad).applyMatrix4(tiltMat);
        const col = new THREE.Color().lerpColors(theme.rim, theme.outer, rIdx / 23);
        pushPoint(
          [vec.x, vec.y, vec.z],
          [0, 0, 0],
          [0, 0, rIdx / 24, 1],
          [0.35 + (rIdx / 24) * 0.5, k + rIdx * 40, (k * 0.29) % 1, 0.82],
          [col.r, col.g, col.b]
        );
      }
    }
    this.roseGroup.position.y = 0;
  }

  buildDiamondShape(pushPoint, theme) {
    const facets = 16;
    const rings = [
      { y: 0.78, r: 0.62 },
      { y: 0.28, r: 1.28 },
      { y: 0.18, r: 1.28 },
      { y: -1.42, r: 0.01 },
    ];
    const addLine = (p1, p2, steps, orderBase, isHighlight) => {
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = p1[0] + (p2[0] - p1[0]) * t;
        const y = p1[1] + (p2[1] - p1[1]) * t;
        const z = p1[2] + (p2[2] - p1[2]) * t;
        const col = isHighlight ? theme.rim : new THREE.Color().lerpColors(theme.inner, theme.outer, (y + 1.42) / 2.2);
        pushPoint([x, y, z], [0, 0, 0], [0, 0, t, 1], [orderBase + t * 0.2, i, (i * 0.17) % 1, isHighlight ? 0.96 : 0.76], [col.r, col.g, col.b]);
      }
    };

    const ringPts = rings.map((rg) =>
      Array.from({ length: facets }, (_, k) => {
        const a = (k / facets) * Math.PI * 2;
        return [Math.cos(a) * rg.r, rg.y, Math.sin(a) * rg.r];
      })
    );

    for (let k = 0; k < facets; k++) {
      const nk = (k + 1) % facets;
      addLine(ringPts[0][k], ringPts[0][nk], 10, 0.1, true);
      addLine(ringPts[1][k], ringPts[1][nk], 14, 0.25, true);
      addLine(ringPts[2][k], ringPts[2][nk], 14, 0.28, true);
      addLine(ringPts[1][k], ringPts[2][k], 4, 0.26, true);
      addLine(ringPts[0][k], ringPts[1][k], 16, 0.18, true);
      addLine(ringPts[0][k], ringPts[1][nk], 14, 0.2, false);
      addLine(ringPts[2][k], ringPts[3][k], 34, 0.45, k % 2 === 0);

      for (let r = 1; r < 14; r++) {
        const v = r / 14;
        const pL = [ringPts[2][k][0] * (1 - v), ringPts[2][k][1] + (ringPts[3][k][1] - ringPts[2][k][1]) * v, ringPts[2][k][2] * (1 - v)];
        const pR = [ringPts[2][nk][0] * (1 - v), ringPts[2][nk][1] + (ringPts[3][nk][1] - ringPts[2][nk][1]) * v, ringPts[2][nk][2] * (1 - v)];
        addLine(pL, pR, Math.max(2, Math.round(9 * (1 - v))), 0.4 + v * 0.4, false);
      }
    }
    for (let i = 0; i < 180; i++) {
      const a = i * 2.39996;
      const rad = Math.sqrt(i / 180) * 0.58;
      pushPoint([Math.cos(a) * rad, 0.78, Math.sin(a) * rad], [0, 0, 0], [0, 0, 0, 1], [0.15, i, i * 0.1, 0.8], [theme.outer.r, theme.outer.g, theme.outer.b]);
    }
    for (let i = 0; i < 90; i++) {
      const a = i * 2.39996;
      const phi = Math.acos(1 - (2 * (i + 0.5)) / 90);
      const r = 0.28;
      pushPoint(
        [r * Math.sin(phi) * Math.cos(a), 0.1 + r * Math.cos(phi), r * Math.sin(phi) * Math.sin(a)],
        [0, 0, 0],
        [0, 0, 0, 1],
        [0.08, i, i * 0.2, 0.95],
        [theme.rim.r, theme.rim.g, theme.rim.b]
      );
    }
    this.roseGroup.position.y = 0.2;
  }

  buildHelixShape(pushPoint, theme) {
    const turns = 2.8;
    const steps = 250;
    for (let i = 0; i < steps; i++) {
      const v = i / (steps - 1);
      const y = -1.65 + v * 3.3;
      const a = v * Math.PI * 2 * turns;
      const r = 0.75;

      for (const strand of [0, Math.PI]) {
        const sa = a + strand;
        const cx = Math.cos(sa) * r;
        const cz = Math.sin(sa) * r;
        const col = strand === 0 ? theme.inner : theme.outer;

        for (let b = 0; b < 8; b++) {
          const ba = (b / 8) * Math.PI * 2;
          pushPoint(
            [cx + Math.cos(ba) * 0.095, y, cz + Math.sin(ba) * 0.095],
            [0, 0, 0],
            [0, 0, v, 1],
            [v * 0.8, b + i * 8, (i * 0.11) % 1, 0.84],
            [col.r, col.g, col.b]
          );
        }
      }

      if (i % 7 === 0) {
        const x1 = Math.cos(a) * r;
        const z1 = Math.sin(a) * r;
        for (let k = 1; k < 18; k++) {
          const t = k / 18;
          pushPoint(
            [x1 * (1 - 2 * t), y, z1 * (1 - 2 * t)],
            [0, 0, 0],
            [0, 0, v, 1],
            [v * 0.8 + 0.05, k + i, t, Math.abs(t - 0.5) < 0.08 ? 1.08 : 0.8],
            [theme.rim.r, theme.rim.g, theme.rim.b]
          );
        }
      }
    }
    this.roseGroup.position.y = 0;
  }

  buildPhoto3DShape(pushPoint, pushSurfaceGeo, theme) {
    if (this.photos.length === 0) {
      this.buildHeartShape(pushPoint, pushSurfaceGeo, theme);
      return;
    }
    const aspect = this.photos[0].naturalWidth / this.photos[0].naturalHeight;
    const worldH = 2.85;
    const worldW = Math.min(3.0, worldH * aspect);
    const rect = this.getAspectRect(0, aspect);
    const gridCols = Math.round(68 * (worldW / 2.2));
    const gridRows = Math.round(64 * (worldH / 2.6));

    // 5-layer volumetric 3D extruded relief sculpted from pure text!
    const layers = [
      { z: -0.26, thresh: 0.03, shade: 0.62 },
      { z: -0.13, thresh: 0.16, shade: 0.76 },
      { z: 0.0, thresh: 0.30, shade: 0.90 },
      { z: 0.13, thresh: 0.46, shade: 1.02 },
      { z: 0.26, thresh: 0.62, shade: 1.16 },
    ];
    for (let i = 0; i < layers.length; i++) {
      const ly = layers[i];
      const geo = new THREE.PlaneGeometry(worldW, worldH, 68, 68);
      pushSurfaceGeo(geo, [ly.z, ly.thresh, ly.shade], [0, 0, i * 0.08, 4], rect, [gridCols, gridRows]);
    }

    // 3D Floating SDF Text Frame Ring around the photo sculpture
    for (let k = 0; k < 140; k++) {
      const a = (k / 140) * Math.PI * 2;
      const rx = (worldW * 0.62) * Math.cos(a);
      const ry = (worldH * 0.58) * Math.sin(a);
      const rz = 0.22 * Math.sin(a * 2.0);
      pushPoint(
        [rx, ry, rz],
        [0, 0, 0],
        [0, 0, k / 140, 1],
        [0.4 + (k / 140) * 0.4, k, (k * 0.17) % 1, 0.92],
        [theme.rim.r, theme.rim.g, theme.rim.b]
      );
    }
    this.roseGroup.position.y = 0;
  }

  buildDraw3DShape(pushPoint, theme) {
    if (!this.customDrawing) {
      this.buildHeartShape(pushPoint, () => {}, theme);
      return;
    }
    const src = this.customDrawing;
    const cols = 96;
    const rows = 96;
    const worldH = 2.75;
    const worldW = 2.75;
    const depthLayers = [-0.16, -0.08, 0, 0.08, 0.16];

    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1);
      for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1);
        const px = Math.min(src.width - 1, Math.floor(u * src.width));
        const py = Math.min(src.height - 1, Math.floor((1 - v) * src.height));
        const idx = (py * src.width + px) * 4;
        const pr = src.data[idx] / 255;
        const pg = src.data[idx + 1] / 255;
        const pb = src.data[idx + 2] / 255;
        const pa = src.data[idx + 3] / 255;
        if (pa < 0.2) continue;

        const x = (u - 0.5) * worldW;
        const y = (v - 0.5) * worldH;
        for (let dl = 0; dl < depthLayers.length; dl++) {
          const shade = dl === 0 ? 0.85 : 1.15;
          pushPoint(
            [x, y, depthLayers[dl]],
            [0, 0, 0],
            [0, 0, v, 1],
            [u * 0.35 + v * 0.35, c + r * cols, ((c * 13 + r * 7) % 97) / 97, 0.72],
            [Math.min(1, pr * shade), Math.min(1, pg * shade), Math.min(1, pb * shade)]
          );
        }
      }
    }
    this.roseGroup.position.y = 0;
  }

  rebuildGeometry() {
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.mesh.material.dispose();
      this.roseGroup.remove(this.mesh);
      this.mesh = null;
    }
    if (this.photoMesh) {
      this.photoMesh.geometry.dispose();
      this.photoMesh.material.dispose();
      this.roseGroup.remove(this.photoMesh);
      this.photoMesh = null;
    }

    const theme = THEMES[this.settings.theme] || THEMES.crimson;
    this.uniforms.uRimColor.value.copy(theme.rim);

    const points = [];
    const pushPoint = (localPos, origin, meta, anim, color) => {
      points.push({ localPos, origin, meta, anim, color });
    };

    const surfaceGeos = [];
    const pushSurfaceGeo = (geo, origin, meta, rect, grid) => {
      surfaceGeos.push({ geo, origin, meta, rect, grid });
    };

    switch (this.settings.shape) {
      case 'heart':
        this.buildHeartShape(pushPoint, pushSurfaceGeo, theme);
        break;
      case 'butterfly':
        this.buildButterflyShape(pushPoint, pushSurfaceGeo, theme);
        break;
      case 'lotus':
        this.buildLotusShape(pushPoint, pushSurfaceGeo, theme);
        break;
      case 'infinity':
        this.buildInfinityShape(pushPoint, theme);
        break;
      case 'galaxy':
        this.buildGalaxyShape(pushPoint, pushSurfaceGeo, theme);
        break;
      case 'diamond':
        this.buildDiamondShape(pushPoint, theme);
        break;
      case 'helix':
        this.buildHelixShape(pushPoint, theme);
        break;
      case 'photo3d':
        this.buildPhoto3DShape(pushPoint, pushSurfaceGeo, theme);
        break;
      case 'draw3d':
        this.buildDraw3DShape(pushPoint, theme);
        break;
      case 'rose':
      default:
        this.buildRoseShape(pushPoint, pushSurfaceGeo, theme);
        break;
    }

    if (this.settings.particles) {
      for (let i = 0; i < 320; i++) {
        const angle = (i * 2.39996) % (Math.PI * 2);
        const rad = 1.25 + (((i * 37) % 100) / 100) * 1.9;
        const y = -1.8 + (((i * 53) % 100) / 100) * 3.6;
        pushPoint(
          [Math.cos(angle) * rad, y, Math.sin(angle) * rad],
          [0, 0, 0],
          [0, 0, 0, 2],
          [0.75 + (i % 25) * 0.01, i, (i * 0.618) % 1, 0.92],
          [theme.particle.r, theme.particle.g, theme.particle.b]
        );
      }
    }

    // 1. Merge and build HD Photo Surface Mesh (if shape uses photos)
    if (surfaceGeos.length > 0) {
      let totalVerts = 0;
      let totalIdx = 0;
      for (const s of surfaceGeos) {
        totalVerts += s.geo.attributes.position.count;
        totalIdx += s.geo.index.count;
      }
      const posArr = new Float32Array(totalVerts * 3);
      const uvArr = new Float32Array(totalVerts * 2);
      const originArr = new Float32Array(totalVerts * 3);
      const metaArr = new Float32Array(totalVerts * 4);
      const rectArr = new Float32Array(totalVerts * 4);
      const gridArr = new Float32Array(totalVerts * 2);
      const idxArr = new Uint32Array(totalIdx);

      let vOff = 0;
      let iOff = 0;
      for (const s of surfaceGeos) {
        const p = s.geo.attributes.position.array;
        const u = s.geo.attributes.uv.array;
        const vc = s.geo.attributes.position.count;
        posArr.set(p, vOff * 3);
        uvArr.set(u, vOff * 2);

        for (let k = 0; k < vc; k++) {
          originArr.set(s.origin, (vOff + k) * 3);
          metaArr.set(s.meta, (vOff + k) * 4);
          rectArr.set(s.rect, (vOff + k) * 4);
          gridArr.set(s.grid, (vOff + k) * 2);
        }
        const ind = s.geo.index.array;
        for (let k = 0; k < ind.length; k++) {
          idxArr[iOff + k] = ind[k] + vOff;
        }
        vOff += vc;
        iOff += ind.length;
        s.geo.dispose();
      }

      const merged = new THREE.BufferGeometry();
      merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
      merged.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
      merged.setAttribute('aSurfaceOrigin', new THREE.BufferAttribute(originArr, 3));
      merged.setAttribute('aSurfaceMeta', new THREE.BufferAttribute(metaArr, 4));
      merged.setAttribute('aPhotoRect', new THREE.BufferAttribute(rectArr, 4));
      merged.setAttribute('aGridSize', new THREE.BufferAttribute(gridArr, 2));
      merged.setIndex(new THREE.BufferAttribute(idxArr, 1));

      const surfMat = new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: PHOTO_SURFACE_VERTEX,
        fragmentShader: PHOTO_SURFACE_FRAGMENT,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: true,
        depthTest: true,
      });
      this.photoMesh = new THREE.Mesh(merged, surfMat);
      this.photoMesh.frustumCulled = false;
      this.roseGroup.add(this.photoMesh);
    }

    // 2. Build SDF 3D Text InstancedMesh
    const count = points.length;
    if (count === 0) return;

    const basePlane = new THREE.PlaneGeometry(1, 1);
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.index = basePlane.index;
    instGeo.attributes.position = basePlane.attributes.position;
    instGeo.attributes.uv = basePlane.attributes.uv;
    instGeo.instanceCount = count;

    const aLocalPos = new Float32Array(count * 3);
    const aPetalOrigin = new Float32Array(count * 3);
    const aPetalMeta = new Float32Array(count * 4);
    const aAnim = new Float32Array(count * 4);
    const aColor = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const pt = points[i];
      aLocalPos.set(pt.localPos, i * 3);
      aPetalOrigin.set(pt.origin, i * 3);
      aPetalMeta.set(pt.meta, i * 4);
      aAnim.set(pt.anim, i * 4);
      aColor.set(pt.color, i * 3);
    }

    instGeo.setAttribute('aLocalPos', new THREE.InstancedBufferAttribute(aLocalPos, 3));
    instGeo.setAttribute('aPetalOrigin', new THREE.InstancedBufferAttribute(aPetalOrigin, 3));
    instGeo.setAttribute('aPetalMeta', new THREE.InstancedBufferAttribute(aPetalMeta, 4));
    instGeo.setAttribute('aAnim', new THREE.InstancedBufferAttribute(aAnim, 4));
    instGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(aColor, 3));

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: SDF_TEXT_VERTEX,
      fragmentShader: SDF_TEXT_FRAGMENT,
      transparent: true,
      depthWrite: true,
      depthTest: true,
    });

    this.mesh = new THREE.Mesh(instGeo, material);
    this.mesh.frustumCulled = false;
    this.roseGroup.add(this.mesh);
  }

  applyTheme() {
    if (this.transparentBg) {
      this.scene.background = null;
      return;
    }
    const theme = THEMES[this.settings.theme] || THEMES.crimson;
    this.scene.background = new THREE.Color(theme.bg);
  }

  setResolution(width, height) {
    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.8 ? 50 : 42;
    this.camera.updateProjectionMatrix();
    this.uniforms.uScreenScale.value = Math.max(0.75, Math.min(1.35, Math.min(width, height) / 720));
  }

  updateSettings(partial) {
    const textChanged = partial.text !== undefined && partial.text !== this.settings.text;
    const geomChanged =
      (partial.shape !== undefined && partial.shape !== this.settings.shape) ||
      (partial.theme !== undefined && partial.theme !== this.settings.theme) ||
      (partial.particles !== undefined && partial.particles !== this.settings.particles);

    const modeChangedToAssemble =
      partial.animMode === 'assemble' && this.settings.animMode !== 'assemble';

    Object.assign(this.settings, partial);

    this.uniforms.uBloom.value = this.settings.bloom;
    this.uniforms.uAutoBloom.value = this.settings.autoBloom ? 1.0 : 0.0;
    this.uniforms.uCharSize.value = 0.088 * this.settings.charSize;
    this.uniforms.uPhotoClarity.value = this.settings.photoClarity;

    if (textChanged) {
      this.rebuildAtlasAndPhrase();
    }
    if (geomChanged) {
      this.applyTheme();
      this.rebuildGeometry();
    }
    if (modeChangedToAssemble || partial.shape !== undefined) {
      this.replayAssembly();
    }
  }

  replayAssembly() {
    this.assembleTimer = 0;
    this.uniforms.uAssemble.value = 0;
  }

  setCustomDrawing(drawCanvas) {
    const w = 128;
    const h = 128;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(drawCanvas, 0, 0, w, h);
    this.customDrawing = {
      width: w,
      height: h,
      data: ctx.getImageData(0, 0, w, h).data,
    };
    if (this.settings.shape === 'draw3d') {
      this.rebuildGeometry();
    }
  }

  async setPhotos(files) {
    const loaded = [];
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));

    await Promise.all(
      list.map(
        (file) =>
          new Promise((resolve) => {
            const url = URL.createObjectURL(file);
            const img = new Image();
            img.onload = () => {
              loaded.push({
                img,
                naturalWidth: img.naturalWidth,
                naturalHeight: img.naturalHeight,
              });
              resolve();
            };
            img.onerror = () => {
              URL.revokeObjectURL(url);
              resolve();
            };
            img.src = url;
          })
      )
    );

    this.photos = loaded;
    this.rebuildPhotoAtlas();
    this.rebuildGeometry();
    return loaded;
  }

  clearPhotos() {
    this.photos = [];
    this.rebuildPhotoAtlas();
    this.rebuildGeometry();
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      const dt = 0.016;
      this.t += dt;

      if (this.settings.animMode === 'assemble') {
        this.assembleTimer = Math.min(1.0, this.assembleTimer + dt * 0.24);
        this.uniforms.uAssemble.value = this.assembleTimer;
        this.uniforms.uWaveAmount.value = 1.0;
      } else if (this.settings.animMode === 'orbit') {
        this.uniforms.uAssemble.value = 1.0;
        this.uniforms.uWaveAmount.value = 2.0;
      } else {
        this.uniforms.uAssemble.value = 1.0;
        this.uniforms.uWaveAmount.value = 1.0;
      }

      this.uniforms.uTime.value = this.t;
      this.uniforms.uScrollStep.value = Math.floor(this.t * this.settings.textFlow);

      const rotMult = this.settings.animMode === 'orbit' ? 1.8 : 1.0;
      this.roseGroup.rotation.y += 0.0075 * this.settings.speed * rotMult;

      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
  }
}
