export class CanvasRecorder {
  constructor() {
    this.mediaRecorder = null;
    this.chunks = [];
    this.isRecording = false;
    this.startTime = 0;
    this.timerId = null;
    this.autoStopTimer = null;
    this.hasFfmpegServer = null;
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

  getSupportedMimeType(preferMp4Direct = false) {
    const types = preferMp4Direct
      ? [
          'video/mp4;codecs=avc1,mp4a.40.2',
          'video/mp4;codecs=avc1',
          'video/mp4',
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm;codecs=vp9',
          'video/webm',
        ]
      : [
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm;codecs=vp9',
          'video/webm',
          'video/mp4;codecs=avc1',
          'video/mp4',
        ];
    for (const t of types) {
      if (MediaRecorder.isTypeSupported(t)) return t;
    }
    return '';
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
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 8000);
  }

  async start(canvas, { audioTrack = null, durationSec = 0, onTick, onProcessing, onStop, onError } = {}) {
    if (this.isRecording) return;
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
    const mimeType = this.getSupportedMimeType(preferDirectMp4);
    const options = mimeType
      ? { mimeType, videoBitsPerSecond: 12_000_000 }
      : { videoBitsPerSecond: 12_000_000 };

    this.chunks = [];
    this.mediaRecorder = new MediaRecorder(combinedStream, options);

    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };

    this.mediaRecorder.onstop = async () => {
      clearInterval(this.timerId);
      clearTimeout(this.autoStopTimer);
      this.isRecording = false;

      const rawBlob = new Blob(this.chunks, { type: mimeType || 'video/webm' });
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

      if (this.hasFfmpegServer) {
        try {
          onProcessing?.('Converting to MP4 (H.264)...');
          const mp4Blob = await this.convertToMp4(rawBlob);
          this.triggerDownload(mp4Blob, `techimation-reel-${ts}.mp4`);
          onStop?.('mp4');
          return;
        } catch (err) {
          onError?.(err.message);
        }
      }

      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      this.triggerDownload(rawBlob, `techimation-reel-${ts}.${ext}`);
      onStop?.(ext);
    };

    this.mediaRecorder.start(250);
    this.isRecording = true;
    this.startTime = Date.now();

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
      this.mediaRecorder.stop();
    }
  }

  snapshot(canvas) {
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `techimation-snap-${Date.now()}.png`;
    a.click();
  }
}
