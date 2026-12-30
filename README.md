# Techimation

**Techimation** is a browser-based creative studio for generating Instagram Reels, Shorts, and visual art out of **special characters (`/*-!@#$%^&*()`)** and **animated 3D text sculptures** (such as an `"I LOVE YOU"` 3D Rose with text-clipped photos on its petals).

Runs 100% client-side in the browser with no database or media storage required, and deploys directly to Vercel.

---

## Features

### 1. Special Character Video (`/*-!@#$%^&*()`)
- **Multiple Sources:** Upload any video or photo (with drag-and-drop), use your live webcam, or test with the built-in animated 3D heart demo.
- **Character Presets & Custom Text:** Includes Special Chars (`/*-!@#$%^&*()`), Ultra Detailed 70-level ASCII, Classic ASCII, Matrix, Blocks, Love Text (`I LOVE YOU ♥`), plus an editable character sequence and **Spell Text** mode.
- **Clip HD Inside Text:** Composites full-resolution video/photo pixels directly inside the character strokes (`source-in`) on a pure black background.
- **Color & Detail Controls:** Original Full Color, Neon Cyber, Romantic Crimson, Matrix Green, Fire & Gold, Pure White, Char Size (`4px–24px`), Edge Boost, Contrast, Brightness, Motion Trail, Media Blend, and Soft Glow.
- **Playback & Audio Preservation:** Built-in video play/pause, restart, timeline scrubber, preview mute, and Web Audio routing so exported videos keep their original audio.

### 2. 3D Text Maker (Powered by Three.js + GLSL SDF Shaders)
- **100% Text-Sculpted 3D Shapes:** Built using a real 2D Euclidean Signed Distance Field (SDF) glyph atlas and `fwidth()` fragment shaders:
  - **3D Rose** (4 petal layers, sepals, curved stem, thorns, serrated leaves, and photo petals)
  - **3D Beating Heart** (lub-dub pulse + orbital halo rings + front/back photos)
  - **3D Flapping Butterfly** (symmetrical animated wings + wing photos)
  - **3D Blooming Lotus** (multi-ring petals, stamens, water ripples + petal photos)
  - **3D Infinity Ribbon**
  - **3D Galaxy & Ringed Planet** (planet photo wrap + Cassini-division rings)
  - **3D Diamond Crystal** (16-facet brilliant cut + glowing core)
  - **3D DNA Love Helix**
  - **Photo 3D** (5-layer volumetric 3D depth-extruded relief built purely from text)
  - **Draw Anything 3D** (interactive touch/mouse draw pad with Mirror Symmetry and shape stamps)
- **Pure Text-Clipped Photo Surfaces:** Uploaded photos are packed into a `2048×2048` texture atlas and clipped directly inside animated SDF letters (adjustable with the **Text Boldness** slider).
- **Animations:** Swirling 3D **Text Build-Up → Bloom** assembly (`Replay`), **Breathing Bloom & Wave**, and **Spin & Petal Dance**.

### 3. Auto Aspect Ratio, Export & Mobile Support
- **Auto Match Upload:** Automatically detects uploaded video/photo aspect ratios (`9:16`, `4:5`, `1:1`, `16:9`, etc.) and scales cleanly to `1080p Full HD` or `720p Smooth`.
- **One-Click Reel Export:**
  - Locally (`npm run dev`), a Vite middleware converts recorded streams to constant-30fps H.264 `.mp4` (with AAC audio) via `ffmpeg-static`.
  - On static hosting (e.g., Vercel), automatically records browser-native `.mp4` (or `.webm` fallback) directly on the client.
  - Supports full-loop video export, 10s/8s auto-recording, manual Start/Stop recording, and PNG snapshots.
- **Mobile Friendly:** Responsive top preview stage (`44dvh`), scrollable controls, `100dvh` viewport support, and touch-friendly 3D orbit and drawing interactions.

---

## Tech Stack
- **Frontend:** Vite, Vanilla JavaScript (ES Modules), HTML5 Canvas 2D, CSS3
- **3D Graphics:** Three.js (`InstancedBufferGeometry`, custom GLSL WebGL2 SDF & photo-clip shaders, `OrbitControls`)
- **Local MP4 Encoding:** `ffmpeg-static` (via Vite dev middleware in `vite.config.js`)

---

## Local Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

---

## Deploying to Vercel

`Techimation` runs client-side without external storage or databases (uploaded photos/videos stay strictly inside the user's browser).

```bash
npx vercel login
npx vercel --prod
```

Or connect your GitHub repository in the Vercel dashboard (`vercel.json` is preconfigured for Vite with `outputDirectory: "dist"`).
