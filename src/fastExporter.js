import { Muxer, ArrayBufferTarget } from 'mp4-muxer';

const H264_CODECS = [
  'avc1.420028', // Baseline L4.0 (widest hardware support up to 1080p)
  'avc1.640028', // High L4.0
  'avc1.4d0028', // Main L4.0
  'avc1.42E028', // Constrained Baseline L4.0
  'avc1.42001f', // Baseline L3.1 (720p)
  'avc1.420033', // Baseline L5.1
];

const configCache = new Map();

export async function findSupportedVideoEncoderConfig(width, height, fps, bitrate) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;

  const cacheKey = `${width}x${height}@${fps}`;
  if (configCache.has(cacheKey)) {
    const cached = configCache.get(cacheKey);
    return cached ? { ...cached, bitrate } : null;
  }

  for (const accel of ['no-preference', 'prefer-software']) {
    for (const codec of H264_CODECS) {
      const cfg = {
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: accel,
        avc: { format: 'avc' },
      };
      try {
        const res = await VideoEncoder.isConfigSupported(cfg);
        if (res?.supported) {
          configCache.set(cacheKey, res.config || cfg);
          return res.config || cfg;
        }
      } catch {
        // Try next codec/acceleration
      }
    }
  }
  configCache.set(cacheKey, null);
  return null;
}

async function decodeAndPrepareAudio(file) {
  if (!file || typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;

  let ctx = null;
  try {
    const arr = await file.arrayBuffer();
    ctx = new AudioCtx();
    const audioBuf = await ctx.decodeAudioData(arr);
    const numberOfChannels = Math.min(2, audioBuf.numberOfChannels || 1);
    const sampleRate = audioBuf.sampleRate;

    const aacConfig = {
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels,
      bitrate: 128_000,
    };
    const sup = await AudioEncoder.isConfigSupported(aacConfig);
    if (!sup?.supported) return null;

    return { audioBuf, numberOfChannels, sampleRate, aacConfig };
  } catch {
    return null;
  } finally {
    try {
      await ctx?.close();
    } catch {}
  }
}

export async function exportFastMp4({
  canvas,
  totalFrames,
  fps = 24,
  bitrate = 6_000_000,
  audioFile = null,
  maxDurationSec = 0,
  renderFrameAt,
  onProgress,
  shouldCancel,
}) {
  const width = canvas.width;
  const height = canvas.height;
  const videoConfig = await findSupportedVideoEncoderConfig(width, height, fps, bitrate);
  if (!videoConfig) {
    throw new Error('WebCodecs H.264 unavailable');
  }

  onProgress?.(2, 'Preparing encoder...');
  const audioPrep = audioFile ? await decodeAndPrepareAudio(audioFile) : null;

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width, height, frameRate: fps },
    audio: audioPrep
      ? { codec: 'aac', numberOfChannels: audioPrep.numberOfChannels, sampleRate: audioPrep.sampleRate }
      : undefined,
    fastStart: 'in-memory',
  });

  let encodeError = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encodeError = err;
    },
  });
  videoEncoder.configure(videoConfig);

  let audioEncoder = null;
  if (audioPrep) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (err) => {
        encodeError = err;
      },
    });
    audioEncoder.configure(audioPrep.aacConfig);
  }

  const frameDurUs = Math.round(1_000_000 / fps);

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (shouldCancel?.()) throw new Error('Export cancelled');
      if (encodeError) throw encodeError;

      await renderFrameAt(i, totalFrames, fps);

      const frame = new VideoFrame(canvas, {
        timestamp: i * frameDurUs,
        duration: frameDurUs,
      });
      videoEncoder.encode(frame, { keyFrame: i % fps === 0 });
      frame.close();

      // Non-blocking backpressure: never call flush() inside the loop!
      while (videoEncoder.encodeQueueSize > 20) {
        if (shouldCancel?.()) throw new Error('Export cancelled');
        if (encodeError) throw encodeError;
        await new Promise((r) => setTimeout(r, 4));
      }

      if (i % 6 === 0 || i === totalFrames - 1) {
        const pct = Math.round(((i + 1) / totalFrames) * (audioEncoder ? 88 : 96));
        onProgress?.(pct, `Exporting ${i + 1}/${totalFrames} frames (${pct}%)...`);
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (audioEncoder && audioPrep) {
      onProgress?.(92, 'Encoding audio...');
      const { audioBuf, numberOfChannels, sampleRate } = audioPrep;
      const maxSamples = Math.min(
        audioBuf.length,
        Math.floor((maxDurationSec > 0 ? maxDurationSec : totalFrames / fps) * sampleRate)
      );
      const chunkFrames = 1024;
      for (let offset = 0; offset < maxSamples; offset += chunkFrames) {
        if (shouldCancel?.()) throw new Error('Export cancelled');
        const frames = Math.min(chunkFrames, maxSamples - offset);
        const planar = new Float32Array(frames * numberOfChannels);
        for (let ch = 0; ch < numberOfChannels; ch++) {
          const chData = audioBuf.getChannelData(ch);
          planar.set(chData.subarray(offset, offset + frames), ch * frames);
        }
        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate,
          numberOfFrames: frames,
          numberOfChannels,
          timestamp: Math.round((offset / sampleRate) * 1_000_000),
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();
        while (audioEncoder.encodeQueueSize > 32) {
          await new Promise((r) => setTimeout(r, 2));
        }
      }
      await audioEncoder.flush();
      audioEncoder.close();
    }

    onProgress?.(98, 'Finalizing MP4...');
    await videoEncoder.flush();
    videoEncoder.close();
    if (encodeError) throw encodeError;

    muxer.finalize();
    return new Blob([target.buffer], { type: 'video/mp4' });
  } catch (err) {
    try {
      videoEncoder.close();
    } catch {}
    try {
      audioEncoder?.close();
    } catch {}
    throw err;
  }
}
