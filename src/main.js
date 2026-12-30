import { AsciiEngine, ASCII_PRESETS } from './asciiEngine.js';
import { RoseEngine } from './roseEngine.js';
import { CanvasRecorder } from './recorder.js';
import { LandingController } from './landing.js';
import { ThemeTransitionFX } from './themeTransition.js';
import { exportFastMp4 } from './fastExporter.js';

const PRESET_RATIOS = {
  '9:16': [9, 16],
  '4:5': [4, 5],
  '1:1': [1, 1],
  '16:9': [16, 9],
};

const asciiCanvas = document.getElementById('ascii-canvas');
const roseCanvas = document.getElementById('rose-canvas');
const stageEl = document.getElementById('stage');
const canvasWrapper = document.getElementById('canvas-wrapper');
const hudRes = document.getElementById('hud-res');
const hudHint = document.getElementById('hud-hint');

const playbackBar = document.getElementById('playback-bar');
const btnPlayPause = document.getElementById('btn-play-pause');
const btnRestartVid = document.getElementById('btn-restart-vid');
const vidScrub = document.getElementById('vid-scrub');
const vidTime = document.getElementById('vid-time');
const btnMuteVid = document.getElementById('btn-mute-vid');

const btnExportAuto = document.getElementById('btn-export-auto');
const btnRecord = document.getElementById('btn-record');
const recStatus = document.getElementById('rec-status');

let activeTab = 'ascii';
let currentRatioMode = 'auto';
// 720p default on phones for smooth 30fps export; 1080p on desktop (user can change anytime)
let currentQuality = window.innerWidth <= 860 ? 720 : 1080;
const qualityEl = document.getElementById('export-quality');
if (qualityEl) qualityEl.value = String(currentQuality);

let asciiMediaSize = { width: 1080, height: 1920, type: 'demo', duration: 0 };
let roseMediaSize = { width: 1080, height: 1920 };
let currentCanvasSize = { width: 1080, height: 1920 };

function debounce(fn, ms = 70) {
  let id = null;
  return (...args) => {
    clearTimeout(id);
    id = setTimeout(() => fn(...args), ms);
  };
}

const recorder = new CanvasRecorder();

function formatTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function makeEven(n) {
  const r = Math.round(n);
  return r % 2 === 0 ? r : r + 1;
}

function computeTargetDimensions(srcW, srcH, targetShortSide) {
  const safeW = Math.max(16, srcW || 1080);
  const safeH = Math.max(16, srcH || 1920);
  const aspect = safeW / safeH;

  let w, h;
  if (aspect <= 1) {
    // Portrait or square: short side is width
    w = targetShortSide;
    h = targetShortSide / aspect;
    if (h > 2160) {
      h = 2160;
      w = h * aspect;
    }
  } else {
    // Landscape: short side is height
    h = targetShortSide;
    w = targetShortSide * aspect;
    if (w > 2160) {
      w = 2160;
      h = w / aspect;
    }
  }
  return { width: makeEven(w), height: makeEven(h) };
}

function fitStageWrapper() {
  const stageRect = stageEl.getBoundingClientRect();
  const isMobile = window.innerWidth <= 860;
  const padW = isMobile ? 20 : 48;
  const hasPlayback = playbackBar.style.display !== 'none';
  const reservedH = isMobile ? (hasPlayback ? 86 : 42) : (hasPlayback ? 136 : 84);

  const availW = Math.max(120, stageRect.width - padW);
  const availH = Math.max(110, stageRect.height - reservedH);

  const aspect = currentCanvasSize.width / currentCanvasSize.height;
  let cssW = availW;
  let cssH = cssW / aspect;
  if (cssH > availH) {
    cssH = availH;
    cssW = cssH * aspect;
  }
  canvasWrapper.style.width = `${Math.floor(cssW)}px`;
  canvasWrapper.style.height = `${Math.floor(cssH)}px`;
}

window.addEventListener('resize', fitStageWrapper);
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(fitStageWrapper).observe(stageEl);
}

function refreshResolution() {
  let baseW, baseH;
  if (currentRatioMode === 'auto') {
    if (activeTab === 'ascii') {
      baseW = asciiMediaSize.width;
      baseH = asciiMediaSize.height;
    } else {
      baseW = roseMediaSize.width;
      baseH = roseMediaSize.height;
    }
  } else {
    const pair = PRESET_RATIOS[currentRatioMode] || [9, 16];
    baseW = pair[0];
    baseH = pair[1];
  }

  const dims = computeTargetDimensions(baseW, baseH, currentQuality);
  currentCanvasSize = dims;

  asciiEngine.setResolution(dims.width, dims.height);
  roseEngine.setResolution(dims.width, dims.height);

  const ratioLabel = currentRatioMode === 'auto' ? 'Auto Match' : currentRatioMode;
  hudRes.textContent = `${dims.width} × ${dims.height} (${ratioLabel})`;
  fitStageWrapper();
}

function updateAutoExportLabel() {
  if (activeTab === 'ascii' && asciiMediaSize.type === 'video' && asciiMediaSize.duration > 0) {
    const d = Math.max(1, Math.round(asciiMediaSize.duration));
    btnExportAuto.textContent = `Export Full Video (${d}s MP4)`;
  } else if (activeTab === 'rose') {
    btnExportAuto.textContent = 'Auto-Export 10s 3D MP4';
  } else {
    btnExportAuto.textContent = 'Auto-Export 8s MP4';
  }
}

function setPlayPauseIcon(isPlaying) {
  const pauseIcon = btnPlayPause.querySelector('.icon-pause');
  const playIcon = btnPlayPause.querySelector('.icon-play');
  if (pauseIcon) pauseIcon.style.display = isPlaying ? 'block' : 'none';
  if (playIcon) playIcon.style.display = isPlaying ? 'none' : 'block';
}

function setMuteIcon(isMuted) {
  const volOn = btnMuteVid.querySelector('.icon-vol-on');
  const volOff = btnMuteVid.querySelector('.icon-vol-off');
  if (volOn) volOn.style.display = isMuted ? 'none' : 'block';
  if (volOff) volOff.style.display = isMuted ? 'block' : 'none';
}

const asciiEngine = new AsciiEngine(asciiCanvas, {
  onMediaLoaded(info) {
    asciiMediaSize = info;
    if (info.type === 'video') {
      playbackBar.style.display = 'flex';
      setPlayPauseIcon(true);
      vidScrub.max = info.duration || 100;
      vidTime.textContent = `0:00 / ${formatTime(info.duration)}`;
      hudHint.textContent = `Source: ${info.width}×${info.height} Video`;
    } else {
      playbackBar.style.display = 'none';
      hudHint.textContent =
        info.type === 'image'
          ? `Source: ${info.width}×${info.height} Photo`
          : info.type === 'webcam'
          ? `Source: Live Webcam (${info.width}×${info.height})`
          : 'Built-in 3D Heart Demo';
    }
    refreshResolution();
    updateAutoExportLabel();
  },
  onTimeUpdate(cur, dur) {
    if (dur > 0) {
      vidScrub.max = dur;
      vidScrub.value = cur;
      vidTime.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
    }
  },
});

const landingPageEl = document.getElementById('landing-page');
const studioAppEl = document.getElementById('studio-app');

const landing = new LandingController({
  bgCanvas: document.getElementById('landing-bg-canvas'),
  roseCanvas: document.getElementById('landing-rose-canvas'),
  titleEl: document.getElementById('landing-title'),
});

const themeFx = new ThemeTransitionFX(document.getElementById('theme-fx-canvas'));

// Light / Dark UI Theme Management (Default: Light / White UI)
function applyUiTheme(mode) {
  const theme = mode === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('techimation-theme', theme);
  document.querySelectorAll('.theme-label').forEach((el) => {
    el.textContent = theme === 'light' ? 'Dark' : 'Light';
  });
  landing.setUiTheme(theme);
}

function toggleThemeAnimated(btnEl) {
  const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const next = current === 'light' ? 'dark' : 'light';

  btnEl?.classList.add('spinning');
  setTimeout(() => btnEl?.classList.remove('spinning'), 420);

  landing.pausedForFx = true;
  themeFx.trigger(
    btnEl,
    next,
    () => {
      applyUiTheme(next);
    },
    () => {
      landing.pausedForFx = false;
      if (landing.running) {
        landing.runTitleScramble();
      }
    }
  );
}

const savedTheme = localStorage.getItem('techimation-theme') || 'light';
applyUiTheme(savedTheme);

document.getElementById('theme-toggle-landing')?.addEventListener('click', (e) => {
  toggleThemeAnimated(e.currentTarget);
});
document.getElementById('theme-toggle-studio')?.addEventListener('click', (e) => {
  toggleThemeAnimated(e.currentTarget);
});

const roseEngine = new RoseEngine(roseCanvas);

function switchTab(tabName) {
  if (recorder.isRecording) recorder.stop();
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.panel').forEach((p) => {
    p.classList.toggle('active', p.id === `panel-${tabName}`);
  });

  activeTab = tabName;
  if (activeTab === 'ascii') {
    roseCanvas.style.display = 'none';
    asciiCanvas.style.display = 'block';
    roseEngine.stop();
    asciiEngine.start();
    playbackBar.style.display = asciiMediaSize.type === 'video' ? 'flex' : 'none';
    hudHint.textContent = 'Drop video or photo anywhere';
  } else {
    asciiCanvas.style.display = 'none';
    roseCanvas.style.display = 'block';
    asciiEngine.stop();
    roseEngine.start();
    playbackBar.style.display = 'none';
    hudHint.textContent = 'Drag 3D shape to rotate • Scroll to zoom';
  }
  refreshResolution();
  updateAutoExportLabel();
}

function enterStudio(initialTab = 'rose') {
  landing.stop();
  landingPageEl.style.display = 'none';
  studioAppEl.style.display = 'flex';
  switchTab(initialTab);
}

function backToHome() {
  if (recorder.isRecording) recorder.stop();
  asciiEngine.stop();
  roseEngine.stop();
  studioAppEl.style.display = 'none';
  landingPageEl.style.display = 'flex';
  landing.start();
}

document.getElementById('enter-rose-btn').addEventListener('click', () => enterStudio('rose'));
document.getElementById('nav-open-studio')?.addEventListener('click', () => enterStudio('rose'));
document.getElementById('enter-ascii-btn').addEventListener('click', () => enterStudio('ascii'));
document.getElementById('btn-back-home').addEventListener('click', backToHome);

// Start landing page hero animations first on every load
landing.start();

// Tab switching
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// Aspect Ratio & Quality
document.getElementById('aspect-ratio').addEventListener('change', (e) => {
  currentRatioMode = e.target.value;
  refreshResolution();
});

document.getElementById('export-quality').addEventListener('change', (e) => {
  currentQuality = Number(e.target.value);
  refreshResolution();
});

// Drag & Drop support on Stage
['dragenter', 'dragover'].forEach((ev) => {
  stageEl.addEventListener(ev, (e) => {
    e.preventDefault();
    stageEl.classList.add('dragging');
  });
});

['dragleave', 'drop'].forEach((ev) => {
  stageEl.addEventListener(ev, (e) => {
    e.preventDefault();
    stageEl.classList.remove('dragging');
  });
});

stageEl.addEventListener('drop', async (e) => {
  const files = e.dataTransfer?.files;
  if (!files || files.length === 0) return;
  if (activeTab === 'ascii') {
    asciiEngine.loadFile(files[0]);
  } else {
    await handleRosePhotosUpload(files);
  }
});

// Playback Controls
btnPlayPause.addEventListener('click', () => {
  const playing = asciiEngine.togglePlayPause();
  setPlayPauseIcon(playing);
});

btnRestartVid.addEventListener('click', () => {
  asciiEngine.seekTo(0);
});

vidScrub.addEventListener('input', (e) => {
  asciiEngine.seekTo(Number(e.target.value));
});

let muted = false;
btnMuteVid.addEventListener('click', () => {
  muted = !muted;
  asciiEngine.setPreviewMuted(muted);
  setMuteIcon(muted);
});

// ASCII Controls
document.getElementById('ascii-file').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (file) asciiEngine.loadFile(file);
  e.target.value = '';
});

document.getElementById('ascii-webcam').addEventListener('click', () => asciiEngine.useWebcam());
document.getElementById('ascii-demo').addEventListener('click', () => asciiEngine.useDemo());

const asciiCharsInput = document.getElementById('ascii-chars');
const asciiSeqCheckbox = document.getElementById('ascii-seq');

document.getElementById('ascii-preset').addEventListener('change', (e) => {
  const preset = e.target.value;
  const val = ASCII_PRESETS[preset] || ASCII_PRESETS.special;
  asciiCharsInput.value = val;
  const isLove = preset === 'love';
  asciiSeqCheckbox.checked = isLove;
  asciiEngine.updateSettings({ preset, chars: val, sequenceMode: isLove });
});

const debouncedAsciiChars = debounce((val) => {
  asciiEngine.updateSettings({ chars: val });
}, 70);

asciiCharsInput.addEventListener('input', (e) => {
  debouncedAsciiChars(e.target.value);
});

asciiSeqCheckbox.addEventListener('change', (e) => {
  asciiEngine.updateSettings({ sequenceMode: e.target.checked });
});

document.getElementById('ascii-color').addEventListener('change', (e) => {
  asciiEngine.updateSettings({ colorMode: e.target.value });
});

document.getElementById('ascii-cell').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  document.getElementById('val-cell').textContent = v;
  asciiEngine.updateSettings({ cellSize: v });
});

document.getElementById('ascii-edge').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  document.getElementById('val-edge').textContent = v.toFixed(2);
  asciiEngine.updateSettings({ edgeBoost: v });
});

document.getElementById('ascii-contrast').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  document.getElementById('val-contrast').textContent = v.toFixed(2);
  asciiEngine.updateSettings({ contrast: v });
});

document.getElementById('ascii-brightness').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  document.getElementById('val-brightness').textContent = v.toFixed(2);
  asciiEngine.updateSettings({ brightness: v });
});

document.getElementById('ascii-trail').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  document.getElementById('val-trail').textContent = v.toFixed(2);
  asciiEngine.updateSettings({ trail: v });
});

document.getElementById('ascii-blend').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  document.getElementById('val-blend').textContent = Math.round(v * 100);
  asciiEngine.updateSettings({ bgBlend: v });
});

document.getElementById('ascii-clip').addEventListener('change', (e) => {
  asciiEngine.updateSettings({ clipMedia: e.target.checked });
});

document.getElementById('ascii-glow').addEventListener('change', (e) => {
  asciiEngine.updateSettings({ glow: e.target.checked });
});

document.getElementById('ascii-invert').addEventListener('change', (e) => {
  asciiEngine.updateSettings({ invert: e.target.checked });
});

// 3D Text Maker Controls
const drawPadBox = document.getElementById('draw-pad-box');
const drawPad = document.getElementById('draw-pad');
const drawCtx = drawPad.getContext('2d');
const drawMirrorEl = document.getElementById('draw-mirror');
const drawColorEl = document.getElementById('draw-color');
let drawInitialized = false;
let isDrawing = false;
let lastPt = null;

function initStarterDrawing() {
  if (drawInitialized) return;
  drawInitialized = true;
  drawCtx.clearRect(0, 0, drawPad.width, drawPad.height);
  // Draw a glowing starter 5-point star so 3D text sculpture appears immediately
  const cx = drawPad.width / 2;
  const cy = drawPad.height / 2;
  drawCtx.strokeStyle = '#ff2e7e';
  drawCtx.lineWidth = 14;
  drawCtx.lineCap = 'round';
  drawCtx.lineJoin = 'round';
  drawCtx.beginPath();
  for (let i = 0; i <= 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const r = i % 2 === 0 ? 74 : 32;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) drawCtx.moveTo(x, y);
    else drawCtx.lineTo(x, y);
  }
  drawCtx.closePath();
  drawCtx.stroke();
  roseEngine.setCustomDrawing(drawPad);
}

function getPadCoords(e) {
  const rect = drawPad.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / rect.width) * drawPad.width,
    y: ((e.clientY - rect.top) / rect.height) * drawPad.height,
  };
}

function strokePad(a, b) {
  drawCtx.strokeStyle = drawColorEl.value;
  drawCtx.lineWidth = 13;
  drawCtx.lineCap = 'round';
  drawCtx.beginPath();
  drawCtx.moveTo(a.x, a.y);
  drawCtx.lineTo(b.x, b.y);
  drawCtx.stroke();

  if (drawMirrorEl.checked) {
    drawCtx.beginPath();
    drawCtx.moveTo(drawPad.width - a.x, a.y);
    drawCtx.lineTo(drawPad.width - b.x, b.y);
    drawCtx.stroke();
  }
}

drawPad.addEventListener('pointerdown', (e) => {
  drawPad.setPointerCapture(e.pointerId);
  isDrawing = true;
  lastPt = getPadCoords(e);
  strokePad(lastPt, lastPt);
});

drawPad.addEventListener('pointermove', (e) => {
  if (!isDrawing) return;
  const pt = getPadCoords(e);
  strokePad(lastPt, pt);
  lastPt = pt;
});

const finishDraw = () => {
  if (!isDrawing) return;
  isDrawing = false;
  lastPt = null;
  roseEngine.setCustomDrawing(drawPad);
};

drawPad.addEventListener('pointerup', finishDraw);
drawPad.addEventListener('pointercancel', finishDraw);

document.getElementById('draw-clear').addEventListener('click', () => {
  drawCtx.clearRect(0, 0, drawPad.width, drawPad.height);
  roseEngine.setCustomDrawing(drawPad);
});

function drawStamp(type) {
  drawCtx.clearRect(0, 0, drawPad.width, drawPad.height);
  const cx = drawPad.width / 2;
  const cy = drawPad.height / 2;
  drawCtx.strokeStyle = drawColorEl.value;
  drawCtx.fillStyle = drawColorEl.value;
  drawCtx.lineWidth = 13;
  drawCtx.lineCap = 'round';
  drawCtx.lineJoin = 'round';

  if (type === 'star') {
    drawCtx.beginPath();
    for (let i = 0; i <= 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const r = i % 2 === 0 ? 74 : 32;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) drawCtx.moveTo(x, y);
      else drawCtx.lineTo(x, y);
    }
    drawCtx.closePath();
    drawCtx.stroke();
  } else if (type === 'heart') {
    drawCtx.beginPath();
    for (let i = 0; i <= 60; i++) {
      const t = (i / 60) * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      const x = cx + hx * 4.5;
      const y = cy + hy * 4.5 + 8;
      if (i === 0) drawCtx.moveTo(x, y);
      else drawCtx.lineTo(x, y);
    }
    drawCtx.closePath();
    drawCtx.stroke();
  } else if (type === 'crown') {
    drawCtx.beginPath();
    drawCtx.moveTo(cx - 72, cy + 44);
    drawCtx.lineTo(cx - 82, cy - 30);
    drawCtx.lineTo(cx - 38, cy + 6);
    drawCtx.lineTo(cx, cy - 58);
    drawCtx.lineTo(cx + 38, cy + 6);
    drawCtx.lineTo(cx + 82, cy - 30);
    drawCtx.lineTo(cx + 72, cy + 44);
    drawCtx.closePath();
    drawCtx.stroke();
  }
  roseEngine.setCustomDrawing(drawPad);
}

document.querySelectorAll('.stamp-btn').forEach((btn) => {
  btn.addEventListener('click', () => drawStamp(btn.dataset.stamp));
});

document.getElementById('rose-shape').addEventListener('change', (e) => {
  const shape = e.target.value;
  drawPadBox.style.display = shape === 'draw3d' ? 'flex' : 'none';
  if (shape === 'draw3d') {
    initStarterDrawing();
  }
  roseEngine.updateSettings({ shape });
});

const debouncedRoseText = debounce((val) => {
  roseEngine.updateSettings({ text: val });
}, 70);

document.getElementById('rose-text').addEventListener('input', (e) => {
  debouncedRoseText(e.target.value);
});

const photoCountEl = document.getElementById('rose-photo-count');
const clearPhotosBtn = document.getElementById('rose-clear-photos');

async function handleRosePhotosUpload(files) {
  const loaded = await roseEngine.setPhotos(files);
  if (loaded.length > 0) {
    photoCountEl.textContent = `${loaded.length} photo(s) sculpted inside text petals`;
    clearPhotosBtn.style.display = 'block';
    roseMediaSize = {
      width: loaded[0].naturalWidth || 1080,
      height: loaded[0].naturalHeight || 1920,
    };
    if (activeTab === 'rose') refreshResolution();
  }
}

document.getElementById('rose-photos').addEventListener('change', (e) => {
  if (e.target.files?.length) handleRosePhotosUpload(e.target.files);
  e.target.value = '';
});

clearPhotosBtn.addEventListener('click', () => {
  roseEngine.clearPhotos();
  document.getElementById('rose-photos').value = '';
  photoCountEl.textContent = 'No photos uploaded (pure glowing text rose)';
  clearPhotosBtn.style.display = 'none';
  roseMediaSize = { width: 1080, height: 1920 };
  if (activeTab === 'rose') refreshResolution();
});

document.getElementById('rose-anim').addEventListener('change', (e) => {
  roseEngine.updateSettings({ animMode: e.target.value });
});

document.getElementById('rose-replay').addEventListener('click', () => {
  document.getElementById('rose-anim').value = 'assemble';
  roseEngine.replayAssembly();
});

document.getElementById('rose-theme').addEventListener('change', (e) => {
  roseEngine.updateSettings({ theme: e.target.value });
});

document.getElementById('rose-photo-clarity').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  document.getElementById('val-photo-clarity').textContent = Math.round(v * 100);
  roseEngine.updateSettings({ photoClarity: v });
});

document.getElementById('rose-char-size').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  document.getElementById('val-rose-size').textContent = v.toFixed(2);
  roseEngine.updateSettings({ charSize: v });
});

document.getElementById('rose-flow').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  document.getElementById('val-rose-flow').textContent = v.toFixed(1);
  roseEngine.updateSettings({ textFlow: v });
});

document.getElementById('rose-bloom').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  document.getElementById('val-bloom').textContent = v.toFixed(2);
  roseEngine.updateSettings({ bloom: v });
});

document.getElementById('rose-speed').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  document.getElementById('val-speed').textContent = v.toFixed(2);
  roseEngine.updateSettings({ speed: v });
});

document.getElementById('rose-auto-bloom').addEventListener('change', (e) => {
  roseEngine.updateSettings({ autoBloom: e.target.checked });
});

document.getElementById('rose-particles').addEventListener('change', (e) => {
  roseEngine.updateSettings({ particles: e.target.checked });
});

// Recording & Fast Offline Export
const downloadWrapEl = document.getElementById('download-ready-wrap');
const downloadLinkEl = document.getElementById('download-ready-link');
const progressWrapEl = document.getElementById('export-progress-wrap');
const progressBarEl = document.getElementById('export-progress-bar');

const exportModalEl = document.getElementById('export-modal');
const exportModalTitleEl = document.getElementById('export-modal-title');
const exportModalCloseBtn = document.getElementById('export-modal-close');
const exportPreviewVideoEl = document.getElementById('export-preview-video');
const exportPreviewImgEl = document.getElementById('export-preview-img');
const modalDlLinkEl = document.getElementById('modal-dl-link');
const modalShareBtn = document.getElementById('modal-share');

let fastExportActive = false;
let fastExportCancel = false;
let previewBlobUrl = null;

function setProgress(pct) {
  if (!progressWrapEl || !progressBarEl) return;
  if (pct === null) {
    progressWrapEl.style.display = 'none';
    progressBarEl.style.width = '0%';
  } else {
    progressWrapEl.style.display = 'block';
    progressBarEl.style.width = `${Math.max(0, Math.min(100, pct))}%`;
  }
}

async function shareLastFile() {
  if (!recorder.lastBlob || !navigator.share) return;
  try {
    const file = new File([recorder.lastBlob], recorder.lastFilename, { type: recorder.lastBlob.type });
    await navigator.share({ files: [file], title: 'Techimation Export' });
  } catch {
    // User cancelled share sheet
  }
}

function handleSmartDownloadClick(e) {
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const inApp = isInAppBrowser();
  if ((isIos || inApp) && navigator.canShare && recorder.lastBlob) {
    try {
      const testFile = new File([recorder.lastBlob], recorder.lastFilename, { type: recorder.lastBlob.type });
      if (navigator.canShare({ files: [testFile] })) {
        e.preventDefault();
        shareLastFile();
        return;
      }
    } catch {}
  }
  recStatus.textContent = 'Download started — check browser Downloads!';
}

function isInAppBrowser() {
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|WhatsApp|Telegram|Line\/|Snapchat|Twitter|LinkedInApp|TikTok|BytedanceWebview|MicroMessenger|GSA\/|; wv\)/i.test(ua);
}

function setupInAppBrowserHelper() {
  const inApp = isInAppBrowser();
  const isAndroid = /Android/i.test(navigator.userAgent || '');
  const bannerEl = document.getElementById('inapp-banner');
  const openChromeBtn = document.getElementById('btn-open-chrome');
  const copyUrlBtn = document.getElementById('btn-copy-url');
  const modalInappBox = document.getElementById('modal-inapp-box');
  const modalOpenChrome = document.getElementById('modal-open-chrome');
  const modalCopyUrl = document.getElementById('modal-copy-url');

  const intentUrl = `intent://${location.host}${location.pathname}${location.search}#Intent;scheme=https;package=com.android.chrome;end`;

  if (inApp) {
    if (bannerEl) bannerEl.style.display = 'flex';
    if (modalInappBox) modalInappBox.style.display = 'flex';
  }
  if (isAndroid) {
    if (openChromeBtn) {
      openChromeBtn.href = intentUrl;
      openChromeBtn.style.display = 'inline-flex';
    }
    if (modalOpenChrome) {
      modalOpenChrome.href = intentUrl;
      modalOpenChrome.style.display = 'inline-flex';
    }
  }

  const copyHandler = async (btn) => {
    try {
      await navigator.clipboard.writeText(location.href);
      const orig = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => {
        btn.textContent = orig;
      }, 1800);
    } catch {
      prompt('Copy this link and open in Chrome / Safari:', location.href);
    }
  };

  copyUrlBtn?.addEventListener('click', () => copyHandler(copyUrlBtn));
  modalCopyUrl?.addEventListener('click', () => copyHandler(modalCopyUrl));
}

setupInAppBrowserHelper();

downloadLinkEl?.addEventListener('click', handleSmartDownloadClick);
modalDlLinkEl?.addEventListener('click', handleSmartDownloadClick);
modalShareBtn?.addEventListener('click', shareLastFile);

function showDownloadReady(info, extLabel, openModal = true) {
  if (!info || !downloadWrapEl || !downloadLinkEl) return;
  const mb = (info.sizeBytes / (1024 * 1024)).toFixed(2);
  const label = `Download .${extLabel.toUpperCase()} (${mb} MB)`;

  downloadLinkEl.href = info.url;
  downloadLinkEl.download = info.filename;
  downloadLinkEl.textContent = label;
  downloadWrapEl.style.display = 'flex';

  let canShare = false;
  if (navigator.canShare && info.blob) {
    try {
      const testFile = new File([info.blob], info.filename, { type: info.blob.type });
      canShare = navigator.canShare({ files: [testFile] });
    } catch {
      canShare = false;
    }
  }
  if (modalShareBtn) modalShareBtn.style.display = canShare ? 'inline-flex' : 'none';

  if (openModal && exportModalEl) {
    exportModalTitleEl.textContent = `Export Ready (${mb} MB • .${extLabel.toUpperCase()})`;
    modalDlLinkEl.href = info.url;
    modalDlLinkEl.download = info.filename;
    modalDlLinkEl.textContent = `Download .${extLabel.toUpperCase()}`;

    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
      previewBlobUrl = null;
    }
    previewBlobUrl = URL.createObjectURL(info.blob);

    if (extLabel === 'png') {
      exportPreviewVideoEl.style.display = 'none';
      exportPreviewVideoEl.pause();
      exportPreviewVideoEl.removeAttribute('src');
      exportPreviewImgEl.src = previewBlobUrl;
      exportPreviewImgEl.style.display = 'block';
    } else {
      exportPreviewImgEl.style.display = 'none';
      exportPreviewVideoEl.src = previewBlobUrl;
      exportPreviewVideoEl.style.display = 'block';
      exportPreviewVideoEl.play().catch(() => {});
    }
    exportModalEl.style.display = 'grid';
  }
}

exportModalCloseBtn?.addEventListener('click', () => {
  exportModalEl.style.display = 'none';
  exportPreviewVideoEl.pause();
});
exportModalEl?.addEventListener('click', (e) => {
  if (e.target === exportModalEl) {
    exportModalEl.style.display = 'none';
    exportPreviewVideoEl.pause();
  }
});

function setRecordingUI(state) {
  // state: 'idle' | 'recording' | 'fast-export' | 'processing'
  btnExportAuto.disabled = state === 'recording' || state === 'processing';
  btnRecord.disabled = state === 'fast-export' || state === 'processing';
  btnRecord.textContent =
    state === 'recording' ? 'Stop & Save' : state === 'processing' ? 'Encoding MP4...' : 'Manual Rec';
  btnRecord.classList.toggle('recording', state === 'recording');
  if (state === 'fast-export') {
    btnExportAuto.textContent = 'Cancel Export';
  } else if (state === 'idle') {
    updateAutoExportLabel();
  }
}

btnRecord.addEventListener('click', async () => {
  if (recorder.isRecording) {
    recorder.stop();
    return;
  }
  const targetCanvas = activeTab === 'ascii' ? asciiCanvas : roseCanvas;
  const audioTrack = activeTab === 'ascii' ? asciiEngine.getAudioTrack() : null;
  const bitrate = currentQuality >= 1080 ? 8_000_000 : 5_000_000;

  if (downloadWrapEl) downloadWrapEl.style.display = 'none';
  setRecordingUI('recording');
  try {
    await recorder.start(targetCanvas, {
      audioTrack,
      bitrate,
      onTick(sec) {
        recStatus.textContent = `Recording... ${sec}s`;
      },
      onProcessing(msg) {
        setRecordingUI('processing');
        recStatus.textContent = msg;
      },
      onStop(ext, info) {
        setRecordingUI('idle');
        showDownloadReady(info, ext, true);
        recStatus.textContent = `Ready ${currentCanvasSize.width}×${currentCanvasSize.height} (.${ext})!`;
      },
      onError(msg) {
        setRecordingUI('idle');
        recStatus.textContent = msg;
      },
    });
  } catch (err) {
    setRecordingUI('idle');
    recStatus.textContent = err?.message || 'Could not start recording.';
  }
});

btnExportAuto.addEventListener('click', async () => {
  if (fastExportActive) {
    fastExportCancel = true;
    return;
  }
  if (recorder.isRecording) return;

  const targetCanvas = activeTab === 'ascii' ? asciiCanvas : roseCanvas;
  const isMobile = window.innerWidth <= 860;
  const bitrate = currentQuality >= 1080 ? 7_500_000 : isMobile ? 3_500_000 : 4_500_000;
  if (downloadWrapEl) downloadWrapEl.style.display = 'none';

  // 1. Try Ultra-Fast Hardware WebCodecs MP4 Export first (3x-6x faster than real time!)
  fastExportActive = true;
  fastExportCancel = false;
  setRecordingUI('fast-export');
  setProgress(1);

  const isVideoUpload = activeTab === 'ascii' && asciiMediaSize.type === 'video' && asciiMediaSize.duration > 0;
  const durationSec = isVideoUpload
    ? asciiMediaSize.duration
    : activeTab === 'rose'
    ? 10
    : 8;
  const fps = 24;
  const totalFrames = Math.max(1, Math.round(durationSec * fps));

  try {
    if (activeTab === 'rose') {
      roseEngine.stop();
    } else {
      asciiEngine.stop();
    }

    const mp4Blob = await exportFastMp4({
      canvas: targetCanvas,
      totalFrames,
      fps,
      bitrate,
      audioFile: isVideoUpload ? asciiEngine.currentFile : null,
      maxDurationSec: durationSec,
      shouldCancel: () => fastExportCancel,
      onProgress: (pct, msg) => {
        setProgress(pct);
        recStatus.textContent = msg;
      },
      renderFrameAt: async (frameIdx, total, targetFps) => {
        const t = frameIdx / targetFps;
        if (activeTab === 'rose') {
          const assembleProg = Math.min(1, t * 0.28);
          roseEngine.renderExportFrame(t, assembleProg);
        } else {
          await asciiEngine.seekAndRenderFrame(t, 1 / targetFps);
        }
      },
    });

    const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const info = recorder.triggerDownload(mp4Blob, `techimation-reel-${ts}.mp4`);
    setProgress(null);
    fastExportActive = false;
    setRecordingUI('idle');
    showDownloadReady(info, 'mp4', true);
    recStatus.textContent = `Exported ${currentCanvasSize.width}×${currentCanvasSize.height} (.mp4)!`;

    if (activeTab === 'rose') roseEngine.start();
    else asciiEngine.start();
    return;
  } catch (err) {
    setProgress(null);
    fastExportActive = false;
    if (activeTab === 'rose') roseEngine.start();
    else asciiEngine.start();

    if (err?.message === 'Export cancelled') {
      setRecordingUI('idle');
      recStatus.textContent = 'Export cancelled';
      return;
    }
    // Fallback cleanly to MediaRecorder if WebCodecs isn't supported in this browser
  }

  // 2. Fallback: Real-time MediaRecorder (for browsers without WebCodecs H.264)
  if (isVideoUpload) {
    const audioTrack = asciiEngine.getAudioTrack();
    const total = Math.round(asciiMediaSize.duration);
    setRecordingUI('recording');
    setPlayPauseIcon(true);
    recStatus.textContent = 'Preparing frame 0...';

    let cancelLoopListener = null;
    try {
      await asciiEngine.prepareVideoAtStartForExport();

      await recorder.start(targetCanvas, {
        audioTrack,
        durationSec: 0,
        bitrate,
        onTick(sec) {
          recStatus.textContent = `Exporting video... ${sec}s / ${total}s`;
        },
        onProcessing(msg) {
          cancelLoopListener?.();
          setRecordingUI('processing');
          recStatus.textContent = msg;
        },
        onStop(ext, info) {
          setRecordingUI('idle');
          showDownloadReady(info, ext, true);
          recStatus.textContent = `Ready ${currentCanvasSize.width}×${currentCanvasSize.height} (.${ext})!`;
        },
        onError(msg) {
          cancelLoopListener?.();
          setRecordingUI('idle');
          recStatus.textContent = msg;
        },
      });

      cancelLoopListener = await asciiEngine.startSingleLoopPlayback(() => {
        recorder.stop();
      });
    } catch (err) {
      cancelLoopListener?.();
      setRecordingUI('idle');
      recStatus.textContent = err?.message || 'Video export failed.';
    }
  } else {
    const dur = activeTab === 'rose' ? 10 : 8;
    if (activeTab === 'rose') {
      roseEngine.replayAssembly();
    }
    setRecordingUI('recording');
    try {
      await recorder.start(targetCanvas, {
        durationSec: dur,
        bitrate,
        onTick(sec, total) {
          recStatus.textContent = `Auto-recording... ${sec}s / ${total}s`;
        },
        onProcessing(msg) {
          setRecordingUI('processing');
          recStatus.textContent = msg;
        },
        onStop(ext, info) {
          setRecordingUI('idle');
          showDownloadReady(info, ext, true);
          recStatus.textContent = `Ready ${currentCanvasSize.width}×${currentCanvasSize.height} (.${ext})!`;
        },
        onError(msg) {
          setRecordingUI('idle');
          recStatus.textContent = msg;
        },
      });
    } catch (err) {
      setRecordingUI('idle');
      recStatus.textContent = err?.message || 'Recording failed.';
    }
  }
});

document.getElementById('btn-snap').addEventListener('click', () => {
  const targetCanvas = activeTab === 'ascii' ? asciiCanvas : roseCanvas;
  recorder.snapshot(targetCanvas, (info) => {
    showDownloadReady(info, 'png', true);
    recStatus.textContent = 'Snapshot ready!';
  });
});
