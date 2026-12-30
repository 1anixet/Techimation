import { defineConfig } from 'vite';
import ffmpegPath from 'ffmpeg-static';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function mp4ExportPlugin() {
  return {
    name: 'mp4-export-middleware',
    configureServer(server) {
      server.middlewares.use('/api/health', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: true, ffmpeg: Boolean(ffmpegPath) }));
      });

      server.middlewares.use('/api/convert-mp4', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }

        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => {
          const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const tmpIn = path.join(os.tmpdir(), `charvid-in-${id}.webm`);
          const tmpOut = path.join(os.tmpdir(), `charvid-out-${id}.mp4`);

          const cleanup = () => {
            fs.unlink(tmpIn, () => {});
            fs.unlink(tmpOut, () => {});
          };

          try {
            fs.writeFileSync(tmpIn, Buffer.concat(chunks));
          } catch (err) {
            res.statusCode = 500;
            res.end('Failed to buffer video: ' + err.message);
            cleanup();
            return;
          }

          const args = [
            '-y',
            '-i', tmpIn,
            '-fps_mode', 'cfr',
            '-r', '30',
            '-c:v', 'libx264',
            '-preset', 'fast',
            '-crf', '18',
            '-pix_fmt', 'yuv420p',
            '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2',
            '-c:a', 'aac',
            '-b:a', '192k',
            '-movflags', '+faststart',
            tmpOut,
          ];

          const proc = spawn(ffmpegPath, args, { windowsHide: true });
          let stderr = '';
          proc.stderr.on('data', (d) => {
            stderr += d.toString();
          });

          proc.on('close', (code) => {
            if (code !== 0 || !fs.existsSync(tmpOut)) {
              res.statusCode = 500;
              res.end('FFmpeg conversion failed:\n' + stderr.slice(-800));
              cleanup();
              return;
            }
            const stat = fs.statSync(tmpOut);
            res.setHeader('Content-Type', 'video/mp4');
            res.setHeader('Content-Length', stat.size);
            const stream = fs.createReadStream(tmpOut);
            stream.pipe(res);
            stream.on('close', cleanup);
            stream.on('error', cleanup);
          });
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [mp4ExportPlugin()],
});
