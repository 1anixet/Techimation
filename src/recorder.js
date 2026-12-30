export class CanvasRecorder {
  constructor() {
    this.mediaRecorder = null;
    this.chunks = [];
    this.isRecording = false;
    this.startTime = 0;
    this.timerId = null;
    this.autoStopTimer = null;
    this.hasFfmpegServer = null;
    this.disableDirectMp4 = false;
    this.lastBlobUrl = null;
    this.lastBlob = null;
    this.lastFilename = '';
    this.checkServer();
  }

  async checkServer() {
    try {
      const res = await fetch('/api/health');
      if (!res.ok) {
        this.hasFfmpegServer = false;
        return;
      }
      const data = await res.json();
      this.hasFfmpegServer = Boolean(data?.ok && data?.ffmpeg);
    } catch {
      this.hasFfmpegServer = false;
    }
  }

  getCandidateMimeTypes(preferMp4Direct = false, hasAudio = false) {
    const isSafari =
      typeof navigator !== 'undefined' &&
      /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

    const mp4Candidates = hasAudio
      ? ['video/mp4;codecs=avc1.42E028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4']
      : ['video/mp4;codecs=avc1.42E028', 'video/mp4;codecs=avc1', 'video/mp4'];
    const webmCandidates = hasAudio
      ? ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm']
      : ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm'];

    // On Chrome/Android/Firefox MediaRecorder fallback, WebM is 100% reliable; Safari uses MP4
    const list = (preferMp4Direct && isSafari && !this.disableDirectMp4)
      ? [...mp4Candidates, ...webmCandidates]
      : [...webmCandidates, ...mp4Candidates];

    const supported = list.filter((t) => {
      try {
        return typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t);
      } catch {
        return false;
      }
    });
    return supported;
  }

  async convertToMp4(blob) {
    const res = await fetch('/api/convert-mp4', {
      method: 'POST',
      body: blob,
    });
    if (!res.ok) {
      throw new Error(await res.text());
    }
    return await res.blob();
  }

  triggerDownload(blob, filename) {
    if (this.lastBlobUrl) {
      URL.revokeObjectURL(this.lastBlobUrl);
    }
    const url = URL.createObjectURL(blob);
    this.lastBlobUrl = url;
    this.lastBlob = blob;
    this.lastFilename = filename;

    // Must append to document.body for Chrome Android, Firefox, and Safari download compatibility!
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 1500);

    return { url, filename, blob, sizeBytes: blob.size };
  }

  createWorkingRecorder(stream, candidates, bitrate) {
    for (const mimeType of candidates) {
      try {
        const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bitrate });
        rec.start(250);
        return rec;
      } catch {
        // Try next codec
      }
    }
    try {
      const rec = new MediaRecorder(stream, { videoBitsPerSecond: bitrate });
      rec.start(250);
      return rec;
    } catch {
      const rec = new MediaRecorder(stream);
      rec.start(250);
      return rec;
    }
  }

  async start(canvas, { audioTrack = null, durationSec = 0, bitrate = 8_000_000, onTick, onProcessing, onStop, onError } = {}) {
    if (this.isRecording) return;
    if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      throw new Error('Video recording is not supported in this browser.');
    }

    if (this.hasFfmpegServer === null) {
      await this.checkServer();
    }

    const canvasStream = canvas.captureStream(30);
    const tracks = [...canvasStream.getVideoTracks()];
    if (audioTrack) {
      tracks.push(audioTrack);
    }
    const combinedStream = new MediaStream(tracks);

    const preferDirectMp4 = !this.hasFfmpegServer;
    const candidates = this.getCandidateMimeTypes(preferDirectMp4, Boolean(audioTrack));

    this.chunks = [];
    this.mediaRecorder = this.createWorkingRecorder(combinedStream, candidates, bitrate);
    const activeMime = this.mediaRecorder.mimeType || candidates[0] || 'video/webm';

    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };

    this.mediaRecorder.onerror = (ev) => {
      clearInterval(this.timerId);
      clearTimeout(this.autoStopTimer);
      this.isRecording = false;
      const msg = ev?.error?.message || 'MediaRecorder encoding failed.';
      if (activeMime.includes('mp4')) {
        this.disableDirectMp4 = true;
      }
      onError?.(msg);
    };

    this.mediaRecorder.onstop = async () => {
      clearInterval(this.timerId);
      clearTimeout(this.autoStopTimer);
      this.isRecording = false;

      const rawBlob = new Blob(this.chunks, { type: activeMime });
      if (!rawBlob || rawBlob.size < 256) {
        if (activeMime.includes('mp4')) {
          this.disableDirectMp4 = true;
          onError?.('Browser MP4 recorder produced empty output — switched to WebM, please tap Export again.');
        } else {
          onError?.('Recorded video was empty. Make sure the canvas animation is running.');
        }
        return;
      }

      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

      if (this.hasFfmpegServer) {
        try {
          onProcessing?.('Converting to MP4 (H.264)...');
          const mp4Blob = await this.convertToMp4(rawBlob);
          const info = this.triggerDownload(mp4Blob, `techimation-reel-${ts}.mp4`);
          onStop?.('mp4', info);
          return;
        } catch (err) {
          onError?.('FFmpeg failed, saving browser format: ' + err.message);
        }
      }

      const ext = activeMime.includes('mp4') ? 'mp4' : 'webm';
      const info = this.triggerDownload(rawBlob, `techimation-reel-${ts}.${ext}`);
      onStop?.(ext, info);
    };

    this.isRecording = true;
    this.startTime = Date.now();

    await new Promise((r) => requestAnimationFrame(r));

    this.timerId = setInterval(() => {
      const sec = Math.floor((Date.now() - this.startTime) / 1000);
      onTick?.(sec, durationSec);
    }, 200);

    if (durationSec > 0) {
      this.autoStopTimer = setTimeout(() => {
        this.stop();
      }, durationSec * 1000);
    }
  }

  stop() {
    clearTimeout(this.autoStopTimer);
    if (this.mediaRecorder && this.isRecording) {
      try {
        if (this.mediaRecorder.state === 'recording') {
          this.mediaRecorder.requestData();
        }
      } catch {
        // Ignore requestData unsupported errors
      }
      if (this.mediaRecorder.state !== 'inactive') {
        this.mediaRecorder.stop();
      }
    }
  }

  snapshot(canvas, onDone) {
    // Use toBlob -> blob: URL instead of data: URL so Chrome/Mobile never fails on >2MB images!
    canvas.toBlob((blob) => {
      if (!blob) return;
      const info = this.triggerDownload(blob, `techimation-snap-${Date.now()}.png`);
      onDone?.(info);
    }, 'image/png');
  }
}
