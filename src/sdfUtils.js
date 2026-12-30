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

export function computeSdfGrid(alphaMask, size, spread = 14) {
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

  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const dist = Math.sqrt(fOut[i]) - Math.sqrt(fIn[i]);
    out[i] = Math.max(0, Math.min(255, Math.round((0.5 + dist / spread) * 255)));
  }
  return out;
}

export class SdfGlyphCache {
  constructor(cellSize = 128, spread = 14) {
    this.cellSize = cellSize;
    this.spread = spread;
    this.cache = new Map();
    this.drawCanvas = document.createElement('canvas');
    this.drawCanvas.width = cellSize;
    this.drawCanvas.height = cellSize;
    this.drawCtx = this.drawCanvas.getContext('2d', { willReadFrequently: true });
    this.mask = new Uint8Array(cellSize * cellSize);
  }

  getGlyphSdf(ch) {
    if (this.cache.has(ch)) {
      return this.cache.get(ch);
    }
    const size = this.cellSize;
    const ctx = this.drawCtx;
    ctx.clearRect(0, 0, size, size);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.round(size * 0.68)}px "Cascadia Code", "Fira Code", Consolas, "Segoe UI Symbol", monospace`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(ch, size * 0.5, size * 0.52);

    const img = ctx.getImageData(0, 0, size, size).data;
    for (let p = 0; p < size * size; p++) {
      this.mask[p] = img[p * 4 + 3];
    }
    const sdf = computeSdfGrid(this.mask, size, this.spread);
    // Cap cache size to prevent unbounded growth if user pastes giant blocks
    if (this.cache.size > 300) {
      const firstKey = this.cache.keys().next().value;
      this.cache.delete(firstKey);
    }
    this.cache.set(ch, sdf);
    return sdf;
  }
}
