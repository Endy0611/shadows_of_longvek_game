/**
 * Minimal PNG reader + image metrics for the visual-comfort tests (no dependencies: Node zlib).
 * Supports what Playwright screenshots produce: 8-bit RGB / RGBA, non-interlaced.
 */
import zlib from 'node:zlib';

export interface Image {
  width: number;
  height: number;
  /** luminance per pixel, 0..255 (Rec. 709 on the stored sRGB values) */
  luma: Float32Array;
}

export function decodePng(buf: Buffer): Image {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let off = 8;
  let width = 0;
  let height = 0;
  let channels = 3;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const depth = data[8];
      const color = data[9];
      if (depth !== 8 || (color !== 2 && color !== 6) || data[12] !== 0) throw new Error(`unsupported PNG (depth ${depth}, colour ${color})`);
      channels = color === 6 ? 4 : 3;
    } else if (type === 'IDAT') idat.push(Buffer.from(data));
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const cur = new Uint8Array(stride);
  const prev = new Uint8Array(stride);
  const luma = new Float32Array(width * height);
  let p = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[p++];
    for (let x = 0; x < stride; x++) {
      const v = raw[p++] ?? 0;
      const a = x >= channels ? (cur[x - channels] ?? 0) : 0;
      const b = prev[x] ?? 0;
      const c = x >= channels ? (prev[x - channels] ?? 0) : 0;
      let out = v;
      if (filter === 1) out = v + a;
      else if (filter === 2) out = v + b;
      else if (filter === 3) out = v + ((a + b) >> 1);
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        out = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
      cur[x] = out & 255;
    }
    for (let x = 0; x < width; x++) {
      const i = x * channels;
      luma[y * width + x] = 0.2126 * (cur[i] ?? 0) + 0.7152 * (cur[i + 1] ?? 0) + 0.0722 * (cur[i + 2] ?? 0);
    }
    prev.set(cur);
  }
  return { width, height, luma };
}

/** A rectangle in 0..1 screen fractions. */
export interface Region {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const inside = (r: Region, u: number, v: number) => u >= r.x0 && u <= r.x1 && v >= r.y0 && v <= r.y1;

export interface DiffStats {
  /** mean absolute luminance difference, in 8-bit levels */
  mean: number;
  /** share of pixels that changed by more than `big` levels */
  bigShare: number;
  /**
   * median absolute difference (quarter-level resolution). Full-screen noise or pulsing moves
   * every pixel, so the median rises; local motion (swaying leaves, a flame) leaves it at 0.
   */
  median: number;
}

/** Frame-to-frame difference outside the excluded regions (torch flame, HUD text…). */
export function frameDiff(a: Image, b: Image, exclude: readonly Region[] = [], big = 6): DiffStats {
  let sum = 0;
  let n = 0;
  let bigN = 0;
  const hist = new Uint32Array(1024);
  for (let y = 0; y < a.height; y++) {
    const v = y / a.height;
    for (let x = 0; x < a.width; x++) {
      const u = x / a.width;
      if (exclude.some((r) => inside(r, u, v))) continue;
      const d = Math.abs((a.luma[y * a.width + x] ?? 0) - (b.luma[y * a.width + x] ?? 0));
      sum += d;
      if (d > big) bigN++;
      const bin = Math.min(1023, Math.floor(d * 4));
      hist[bin] = (hist[bin] ?? 0) + 1;
      n++;
    }
  }
  let acc = 0;
  let median = 0;
  for (let i = 0; i < hist.length; i++) {
    acc += hist[i] ?? 0;
    if (acc >= n / 2) {
      median = i / 4;
      break;
    }
  }
  return { mean: sum / Math.max(1, n), bigShare: bigN / Math.max(1, n), median };
}

/** Mean and standard deviation of luminance inside a region (readable-detail check). */
export function regionStats(img: Image, r: Region): { mean: number; std: number } {
  let sum = 0;
  let sq = 0;
  let n = 0;
  for (let y = Math.floor(r.y0 * img.height); y < Math.floor(r.y1 * img.height); y++) {
    for (let x = Math.floor(r.x0 * img.width); x < Math.floor(r.x1 * img.width); x++) {
      const l = img.luma[y * img.width + x] ?? 0;
      sum += l;
      sq += l * l;
      n++;
    }
  }
  const mean = sum / Math.max(1, n);
  return { mean, std: Math.sqrt(Math.max(0, sq / Math.max(1, n) - mean * mean)) };
}
