/**
 * TextureFactory — every surface texture is generated procedurally on HTML5 Canvas, once,
 * and cached for the lifetime of the engine. Colour maps use sRGB; bump/roughness maps are
 * linear. All maps tile seamlessly (tileable value-noise lattice).
 */
import * as THREE from 'three';

export type SurfaceSet =
  | 'laterite'
  | 'mossyStone'
  | 'mud'
  | 'ground'
  | 'woodPlanks'
  | 'wovenBamboo'
  | 'bambooStalk'
  | 'palmLeaf'
  | 'redLacquer'
  | 'bronze'
  | 'roofTiles'
  | 'plaster'
  | 'cloth'
  | 'sampot'
  | 'yantra'
  | 'water'
  | 'thatch'
  | 'rustIron'
  | 'ash';

export type SpriteName =
  | 'soft'
  | 'flame'
  | 'leaf'
  | 'grass'
  | 'fog'
  | 'lotus'
  | 'petal'
  | 'flower'
  | 'reed'
  | 'fern'
  | 'crow'
  | 'mist'
  | 'shaft'
  | 'rain'
  | 'dirt'
  | 'decals'
  | 'silhouette';

export interface SurfaceMaps {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

interface FieldResult {
  color: Uint8ClampedArray;
  height: Float32Array;
  rough: Float32Array;
}

// ---------------------------------------------------------------------------------------------
// Tileable value noise
// ---------------------------------------------------------------------------------------------

function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function vnoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  const u = smooth(xf);
  const v = smooth(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Fractal noise over a unit tile: (u,v) in [0,1), base lattice `freq`, tileable. */
function fbm(u: number, v: number, freq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = freq;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(u * f, v * f, f, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

type RGB = readonly [number, number, number];

function mixRGB(a: RGB, b: RGB, t: number): [number, number, number] {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

function makeField(
  size: number,
  fn: (u: number, v: number, px: number, py: number) => { c: [number, number, number]; h: number; r: number },
): FieldResult {
  const color = new Uint8ClampedArray(size * size * 4);
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const i = py * size + px;
      const res = fn(px / size, py / size, px, py);
      color[i * 4] = res.c[0];
      color[i * 4 + 1] = res.c[1];
      color[i * 4 + 2] = res.c[2];
      color[i * 4 + 3] = 255;
      height[i] = clamp01(res.h);
      rough[i] = clamp01(res.r);
    }
  }
  return { color, height, rough };
}

/** Running-bond block pattern: returns distance to nearest mortar line (0..0.5) & block id. */
function blocks(u: number, v: number, rows: number, cols: number): { edge: number; id: number; vy: number } {
  const ry = v * rows;
  const row = Math.floor(ry);
  const offset = row % 2 === 0 ? 0 : 0.5;
  const rx = u * cols + offset;
  const col = Math.floor(rx);
  const fx = rx - col;
  const fy = ry - row;
  const edge = Math.min(fx, 1 - fx, (fy * cols) / rows, ((1 - fy) * cols) / rows);
  return { edge, id: (((col % cols) + cols) % cols) * 31 + row * 7, vy: fy };
}

// ---------------------------------------------------------------------------------------------
// Surface generators
// ---------------------------------------------------------------------------------------------

const GENERATORS: Record<SurfaceSet, { size: number; gen: (size: number) => FieldResult }> = {
  laterite: {
    size: 512,
    gen: (s) =>
      makeField(s, (u, v) => {
        const b = blocks(u, v, 4, 2);
        const n = fbm(u, v, 8, 4, 11);
        const pits = fbm(u, v, 32, 2, 23);
        const tone = hash2(b.id, 3, 5);
        const base = mixRGB([168, 84, 46], [118, 54, 34], clamp01(n * 0.9 + tone * 0.4 - 0.2));
        const mortar = b.edge < 0.03;
        const pit = pits > 0.68;
        const grime = clamp01((b.vy - 0.55) * 1.6) * 0.35;
        let c = mixRGB(base, [40, 24, 18], grime);
        if (pit) c = mixRGB(c, [36, 18, 12], 0.75);
        if (mortar) c = mixRGB(c, [52, 40, 30], 0.85);
        const moss = clamp01((fbm(u, v, 4, 3, 41) - 0.6) * 4);
        c = mixRGB(c, [52, 70, 34], moss * 0.6);
        const h = mortar ? 0.1 : pit ? 0.25 : 0.65 + n * 0.3 - grime * 0.2;
        return { c, h, r: mortar ? 0.95 : pit ? 1 : 0.82 + n * 0.1 };
      }),
  },
  mossyStone: {
    size: 512,
    gen: (s) =>
      makeField(s, (u, v) => {
        const b = blocks(u, v, 3, 2);
        const n = fbm(u, v, 8, 5, 7);
        const tone = hash2(b.id, 9, 1);
        let c = mixRGB([104, 104, 96], [70, 72, 68], clamp01(n + tone * 0.3 - 0.15));
        const mossField = fbm(u, v, 5, 4, 77) + (1 - b.vy) * 0.25;
        const moss = clamp01((mossField - 0.55) * 3.5);
        c = mixRGB(c, [46, 74, 32], moss * 0.85);
        const mortar = b.edge < 0.035;
        if (mortar) c = mixRGB(c, [30, 34, 28], 0.8);
        const cracks = Math.abs(fbm(u, v, 12, 3, 99) - 0.5) < 0.012;
        if (cracks) c = mixRGB(c, [25, 25, 22], 0.7);
        return { c, h: mortar ? 0.05 : 0.55 + n * 0.4 + moss * 0.1 - (cracks ? 0.3 : 0), r: 0.88 - moss * 0.1 };
      }),
  },
  mud: {
    size: 512,
    gen: (s) =>
      makeField(s, (u, v) => {
        const n = fbm(u, v, 6, 5, 3);
        const fine = fbm(u, v, 48, 2, 5);
        const puddle = clamp01((0.36 - fbm(u, v, 3, 3, 13)) * 7);
        let c = mixRGB([66, 48, 34], [38, 28, 20], clamp01(n * 1.1 - 0.1));
        c = mixRGB(c, [22, 18, 16], puddle * 0.7);
        const pebble = fine > 0.74 ? 1 : 0;
        if (pebble) c = mixRGB(c, [96, 86, 74], 0.5);
        return { c, h: 0.5 + n * 0.3 + pebble * 0.2 - puddle * 0.4, r: mix(0.9, 0.12, puddle) };
      }),
  },
  ground: {
    size: 512,
    gen: (s) =>
      makeField(s, (u, v) => {
        const n = fbm(u, v, 6, 5, 31);
        const grass = clamp01((fbm(u, v, 4, 4, 57) - 0.42) * 3.2);
        const blades = fbm(u, v, 64, 2, 61);
        let c = mixRGB([60, 46, 32], [40, 30, 22], n);
        c = mixRGB(c, mixRGB([38, 58, 26], [58, 76, 34], blades), grass * 0.9);
        const leaf = fbm(u, v, 24, 2, 71) > 0.72 ? 1 : 0;
        if (leaf) c = mixRGB(c, [92, 64, 30], 0.6);
        return { c, h: 0.45 + n * 0.3 + grass * blades * 0.3, r: 0.92 };
      }),
  },
  woodPlanks: {
    size: 512,
    gen: (s) =>
      makeField(s, (u, v) => {
        const planks = 6;
        const px = u * planks;
        const plank = Math.floor(px);
        const fx = px - plank;
        const tone = hash2(plank, 1, 21);
        const warp = fbm(u, v, 4, 3, 33 + plank) * 6;
        const grain = 0.5 + 0.5 * Math.sin((fx * 10 + warp) * Math.PI * 2 + v * 3);
        const knotN = fbm(u, v, 10, 2, 88 + plank);
        const knot = knotN > 0.76 ? clamp01((knotN - 0.76) * 12) : 0;
        let c = mixRGB([104, 70, 42], [64, 42, 26], clamp01(tone * 0.6 + grain * 0.35));
        c = mixRGB(c, [34, 22, 14], knot * 0.8);
        const weather = fbm(u, v, 8, 4, 45);
        c = mixRGB(c, [86, 82, 72], clamp01(weather - 0.55) * 0.9);
        const gap = fx < 0.025 || fx > 0.975;
        if (gap) c = [18, 12, 8];
        return { c, h: gap ? 0 : 0.6 + grain * 0.15 - knot * 0.2, r: gap ? 1 : 0.78 + weather * 0.15 };
      }),
  },
  wovenBamboo: {
    size: 256,
    gen: (s) =>
      makeField(s, (u, v) => {
        const cells = 8;
        const cx = u * cells;
        const cy = v * cells;
        const ix = Math.floor(cx);
        const iy = Math.floor(cy);
        const fx = cx - ix;
        const fy = cy - iy;
        const horizontal = (ix + iy) % 2 === 0;
        const across = horizontal ? fy : fx;
        const along = horizontal ? fx : fy;
        const shade = Math.sin(across * Math.PI);
        const n = fbm(u, v, 16, 3, 101);
        let c = mixRGB([118, 96, 58], [176, 150, 96], shade * 0.8 + n * 0.2);
        c = mixRGB(c, [70, 56, 36], clamp01(0.3 - Math.abs(along - 0.5)) * 0.3);
        return { c, h: shade * 0.8 + n * 0.1, r: 0.7 };
      }),
  },
  bambooStalk: {
    size: 256,
    gen: (s) =>
      makeField(s, (u, v) => {
        const nodeV = (v * 3) % 1;
        const node = Math.exp(-Math.pow((nodeV - 0.02) * 40, 2)) + Math.exp(-Math.pow((nodeV - 0.98) * 40, 2));
        const streak = fbm(u * 1, v * 0.1, 24, 2, 131);
        const n = fbm(u, v, 6, 3, 137);
        let c = mixRGB([86, 102, 44], [140, 140, 66], clamp01(n * 0.8 + streak * 0.4 - 0.2));
        c = mixRGB(c, [56, 52, 26], clamp01(fbm(u, v, 3, 3, 139) - 0.55) * 1.3);
        c = mixRGB(c, [168, 150, 92], node * 0.7);
        return { c, h: 0.5 + node * 0.5 + streak * 0.1, r: 0.55 + n * 0.2 };
      }),
  },
  palmLeaf: {
    size: 256,
    gen: (s) =>
      makeField(s, (u, v) => {
        const fiber = fbm(u * 0.2, v * 4, 32, 2, 151);
        const stain = fbm(u, v, 4, 3, 157);
        let c = mixRGB([214, 186, 124], [176, 140, 82], clamp01(fiber * 0.6 + stain * 0.5 - 0.25));
        const line = (v * 7) % 1;
        const script = line > 0.35 && line < 0.55 && fbm(u * 3, v, 40, 2, 163) > 0.55 ? 1 : 0;
        c = mixRGB(c, [48, 32, 18], script * 0.75);
        const edge = Math.min(v, 1 - v);
        c = mixRGB(c, [96, 64, 30], clamp01(0.1 - edge) * 6);
        return { c, h: 0.5 + fiber * 0.2 - script * 0.2, r: 0.75 };
      }),
  },
  redLacquer: {
    size: 256,
    gen: (s) =>
      makeField(s, (u, v) => {
        const n = fbm(u, v, 6, 4, 171);
        const wear = clamp01((fbm(u, v, 10, 3, 173) - 0.62) * 5);
        let c = mixRGB([132, 22, 18], [88, 12, 12], n);
        c = mixRGB(c, [40, 22, 14], wear);
        return { c, h: 0.6 - wear * 0.3, r: mix(0.32, 0.85, wear) };
      }),
  },
  bronze: {
    size: 256,
    gen: (s) =>
      makeField(s, (u, v) => {
        const n = fbm(u, v, 8, 4, 181);
        const patina = clamp01((fbm(u, v, 5, 4, 187) - 0.5) * 3);
        let c = mixRGB([150, 108, 52], [104, 72, 36], n);
        c = mixRGB(c, [70, 118, 96], patina * 0.8);
        return { c, h: 0.5 + n * 0.3, r: mix(0.35, 0.8, patina) };
      }),
  },
  roofTiles: {
    size: 256,
    gen: (s) =>
      makeField(s, (u, v) => {
        const rows = 8;
        const cols = 6;
        const ry = v * rows;
        const row = Math.floor(ry);
        const fy = ry - row;
        const off = row % 2 ? 0.5 : 0;
        const rx = u * cols + off;
        const fx = rx - Math.floor(rx);
        const scallop = fy - 0.25 * Math.sin(fx * Math.PI);
        const shade = clamp01(scallop * 1.4);
        const n = fbm(u, v, 8, 3, 191);
        let c = mixRGB([132, 58, 34], [72, 30, 22], clamp01(1 - shade + n * 0.3));
        const moss = clamp01((fbm(u, v, 4, 3, 193) - 0.58) * 4);
        c = mixRGB(c, [48, 62, 30], moss * 0.7);
        return { c, h: shade, r: 0.7 + moss * 0.2 };
      }),
  },
  plaster: {
    size: 512,
    gen: (s) =>
      makeField(s, (u, v) => {
        const n = fbm(u, v, 6, 5, 201);
        const streaks = fbm(u * 1, v * 0.15, 20, 3, 203);
        const mold = clamp01((streaks - 0.5) * 2.5) * clamp01(v * 1.2);
        let c = mixRGB([172, 166, 150], [138, 132, 118], n);
        c = mixRGB(c, [44, 48, 40], mold * 0.7);
        const moss = clamp01((fbm(u, v, 4, 4, 207) - 0.6) * 4) * clamp01(v - 0.3);
        c = mixRGB(c, [56, 78, 36], moss);
        const flake = fbm(u, v, 20, 2, 209) > 0.73;
        if (flake) c = mixRGB(c, [120, 70, 46], 0.6);
        return { c, h: 0.6 + n * 0.2 - (flake ? 0.2 : 0), r: 0.9 };
      }),
  },
  cloth: {
    size: 256,
    gen: (s) =>
      makeField(s, (u, v) => {
        const weave = 0.5 + 0.25 * Math.sin(u * Math.PI * 2 * 64) + 0.25 * Math.sin(v * Math.PI * 2 * 64);
        const n = fbm(u, v, 6, 4, 211);
        let c = mixRGB([30, 24, 34], [12, 10, 14], n);
        c = mixRGB(c, [60, 18, 22], clamp01(fbm(u, v, 3, 3, 213) - 0.6) * 1.5);
        return { c: mixRGB(c, [0, 0, 0], weave * 0.25), h: weave, r: 0.95 };
      }),
  },
  sampot: {
    size: 256,
    gen: (s) =>
      makeField(s, (u, v) => {
        // faded Khmer hol (ikat) silk: diamond lattice in tarnished gold on aubergine, hem border
        const weave = 0.5 + 0.25 * Math.sin(u * Math.PI * 2 * 96) + 0.25 * Math.sin(v * Math.PI * 2 * 96);
        const n = fbm(u, v, 6, 4, 241);
        const wear = clamp01((fbm(u, v, 5, 4, 243) - 0.48) * 3);
        let c = mixRGB([58, 34, 64], [26, 16, 34], n);
        const du = Math.abs(((u * 6) % 1) - 0.5);
        const dv = Math.abs(((v * 6) % 1) - 0.5);
        const d = du + dv;
        const line = Math.abs(d - 0.34) < 0.035 || Math.abs(d - 0.18) < 0.02 || d < 0.05;
        const border = v < 0.14;
        const stripe = border && (Math.abs(v - 0.03) < 0.012 || Math.abs(v - 0.11) < 0.012 || (v > 0.05 && v < 0.09 && ((u * 24) % 1) < 0.5));
        const gold = (line && !border) || stripe ? 1 - wear * 0.85 : 0;
        c = mixRGB(c, [168, 128, 62], gold * 0.8);
        c = mixRGB(c, [10, 8, 12], wear * 0.5);
        const stain = clamp01((fbm(u, v, 3, 3, 247) - 0.62) * 4);
        c = mixRGB(c, [44, 12, 14], stain * 0.6);
        return { c: mixRGB(c, [0, 0, 0], weave * 0.18), h: weave * 0.6 + gold * 0.4, r: 0.92 - gold * 0.25 };
      }),
  },
  yantra: {
    size: 256,
    gen: (s) =>
      makeField(s, (u, v) => {
        const n = fbm(u, v, 8, 3, 221);
        const c = mixRGB([226, 214, 186], [190, 176, 146], n);
        return { c, h: 0.5, r: 0.9 };
      }),
  },
  thatch: {
    size: 256,
    gen: (s) =>
      makeField(s, (u, v) => {
        // layered palm thatch: overlapping rows of straw, darker underneath each row, rot patches
        const rows = 7;
        const fy = (v * rows) % 1;
        const strand = fbm(u * 1, v * 0.08, 64, 2, 251);
        const n = fbm(u, v, 6, 4, 253);
        let c = mixRGB([132, 108, 64], [86, 68, 40], clamp01(strand * 0.7 + n * 0.5 - 0.2));
        c = mixRGB(c, [30, 24, 16], clamp01(fy - 0.72) * 2.8);
        const rot = clamp01((fbm(u, v, 4, 4, 257) - 0.58) * 4);
        c = mixRGB(c, [42, 46, 26], rot * 0.75);
        return { c, h: 0.4 + strand * 0.4 - clamp01(fy - 0.72) * 0.8, r: 0.95 };
      }),
  },
  rustIron: {
    size: 256,
    gen: (s) =>
      makeField(s, (u, v) => {
        const n = fbm(u, v, 8, 5, 261);
        const rust = clamp01((fbm(u, v, 5, 4, 263) - 0.35) * 2.5);
        let c = mixRGB([58, 56, 54], [34, 32, 30], n);
        c = mixRGB(c, mixRGB([122, 58, 24], [84, 36, 16], n), rust);
        return { c, h: 0.5 + n * 0.3 + rust * 0.2, r: mix(0.5, 0.95, rust) };
      }),
  },
  ash: {
    size: 256,
    gen: (s) =>
      makeField(s, (u, v) => {
        const n = fbm(u, v, 8, 5, 271);
        const ember = fbm(u, v, 40, 2, 273) > 0.8 ? 1 : 0;
        let c = mixRGB([92, 88, 84], [40, 38, 36], n);
        c = mixRGB(c, [20, 16, 14], clamp01(fbm(u, v, 3, 3, 275) - 0.5) * 1.6);
        if (ember) c = mixRGB(c, [120, 40, 14], 0.5);
        return { c, h: 0.4 + n * 0.3, r: 0.98 };
      }),
  },
  water: {
    size: 256,
    gen: (s) =>
      makeField(s, (u, v) => {
        const n = fbm(u, v, 6, 4, 231);
        const c = mixRGB([10, 22, 28], [20, 40, 46], n);
        return { c, h: n, r: 0.08 };
      }),
  },
};

// ---------------------------------------------------------------------------------------------
// Cache & public API
// ---------------------------------------------------------------------------------------------

const surfaceCache = new Map<SurfaceSet, SurfaceMaps>();
const spriteCache = new Map<SpriteName, THREE.CanvasTexture>();
const dataUrlCache = new Map<string, string>();
let maxAnisotropy = 4;

function canvas(w: number, h: number): { cv: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  return { cv, ctx };
}

function toTexture(cv: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function grayCanvas(size: number, data: Float32Array): HTMLCanvasElement {
  const { cv, ctx } = canvas(size, size);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < data.length; i++) {
    const g = Math.round((data[i] ?? 0) * 255);
    img.data[i * 4] = g;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = g;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

function decorateYantra(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.strokeStyle = 'rgba(150,20,20,0.9)';
  ctx.lineWidth = size / 128;
  const c = size / 2;
  ctx.strokeRect(size * 0.08, size * 0.08, size * 0.84, size * 0.84);
  ctx.strokeRect(size * 0.14, size * 0.14, size * 0.72, size * 0.72);
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(c, c, size * (0.12 + i * 0.09), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.moveTo(c, c);
    ctx.lineTo(c + Math.cos(a) * size * 0.36, c + Math.sin(a) * size * 0.36);
  }
  ctx.stroke();
  // grid of script-like glyph marks
  ctx.fillStyle = 'rgba(30,20,20,0.85)';
  const rnd = (i: number) => hash2(i, 7, 333);
  for (let gy = 0; gy < 5; gy++) {
    for (let gx = 0; gx < 5; gx++) {
      if (gx > 0 && gx < 4 && gy > 0 && gy < 4) continue;
      const x = size * (0.2 + gx * 0.15);
      const y = size * (0.2 + gy * 0.15);
      ctx.beginPath();
      ctx.arc(x, y, size * 0.012, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(x - size * 0.03 * rnd(gx * 5 + gy), y + size * 0.02, size * 0.05, size * 0.008);
    }
  }
}

/** Initialise with the renderer so anisotropy matches the GPU (capped at 8). */
export function initTextureFactory(renderer: THREE.WebGLRenderer): void {
  maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
}

export function getSurface(name: SurfaceSet): SurfaceMaps {
  const cached = surfaceCache.get(name);
  if (cached) return cached;
  const g = GENERATORS[name];
  const res = g.gen(g.size);
  const { cv, ctx } = canvas(g.size, g.size);
  const img = ctx.createImageData(g.size, g.size);
  img.data.set(res.color);
  ctx.putImageData(img, 0, 0);
  if (name === 'yantra') decorateYantra(ctx, g.size);
  const maps: SurfaceMaps = {
    map: toTexture(cv, true),
    bumpMap: toTexture(grayCanvas(g.size, res.height), false),
    roughnessMap: toTexture(grayCanvas(g.size, res.rough), false),
  };
  surfaceCache.set(name, maps);
  return maps;
}

function drawSprite(name: SpriteName): HTMLCanvasElement {
  const size =
    name === 'decals' || name === 'dirt' || name === 'silhouette'
      ? 512
      : name === 'mist'
        ? 256
        : name === 'leaf' || name === 'grass' || name === 'reed' || name === 'fern' || name === 'flower' || name === 'crow'
          ? 128
          : 64;
  const { cv, ctx } = name === 'decals' ? canvas(size, size / 2) : canvas(size, size);
  const c = size / 2;
  switch (name) {
    case 'soft': {
      const g = ctx.createRadialGradient(c, c, 0, c, c, c);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
      break;
    }
    case 'flame': {
      const g = ctx.createRadialGradient(c, size * 0.7, 0, c, size * 0.62, size * 0.5);
      g.addColorStop(0, 'rgba(255,250,220,1)');
      g.addColorStop(0.25, 'rgba(255,200,90,0.95)');
      g.addColorStop(0.6, 'rgba(255,110,30,0.55)');
      g.addColorStop(1, 'rgba(180,40,10,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(c, 0);
      ctx.bezierCurveTo(size * 0.95, size * 0.55, size * 0.85, size, c, size);
      ctx.bezierCurveTo(size * 0.15, size, size * 0.05, size * 0.55, c, 0);
      ctx.fill();
      break;
    }
    case 'fog': {
      const img = ctx.createImageData(size, size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = (x - c) / c;
          const dy = (y - c) / c;
          const r = Math.sqrt(dx * dx + dy * dy);
          const n = fbm(x / size, y / size, 4, 4, 401);
          const a = clamp01(1 - r) * clamp01(n * 1.6 - 0.2);
          const i = (y * size + x) * 4;
          img.data[i] = 255;
          img.data[i + 1] = 255;
          img.data[i + 2] = 255;
          img.data[i + 3] = Math.round(a * a * 255);
        }
      }
      ctx.putImageData(img, 0, 0);
      break;
    }
    case 'leaf': {
      ctx.clearRect(0, 0, size, size);
      for (let i = 0; i < 9; i++) {
        const x = size * (0.15 + hash2(i, 1, 411) * 0.7);
        const y = size * (0.1 + hash2(i, 2, 411) * 0.75);
        const ang = -0.6 + hash2(i, 3, 411) * 1.2 + Math.PI / 2;
        const len = size * (0.28 + hash2(i, 4, 411) * 0.2);
        const wid = size * 0.045;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(ang);
        const shade = Math.round(70 + hash2(i, 5, 411) * 50);
        ctx.fillStyle = `rgb(${Math.round(shade * 0.55)},${shade},${Math.round(shade * 0.35)})`;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(wid, len * 0.4, 0, len);
        ctx.quadraticCurveTo(-wid, len * 0.4, 0, 0);
        ctx.fill();
        ctx.restore();
      }
      break;
    }
    case 'grass': {
      ctx.clearRect(0, 0, size, size);
      for (let i = 0; i < 22; i++) {
        const x = size * (0.1 + hash2(i, 1, 421) * 0.8);
        const h = size * (0.4 + hash2(i, 2, 421) * 0.55);
        const lean = (hash2(i, 3, 421) - 0.5) * size * 0.3;
        const g = Math.round(60 + hash2(i, 4, 421) * 50);
        ctx.strokeStyle = `rgb(${Math.round(g * 0.6)},${g},${Math.round(g * 0.3)})`;
        ctx.lineWidth = size * 0.022;
        ctx.beginPath();
        ctx.moveTo(x, size);
        ctx.quadraticCurveTo(x + lean * 0.3, size - h * 0.5, x + lean, size - h);
        ctx.stroke();
      }
      break;
    }
    case 'lotus': {
      ctx.clearRect(0, 0, size, size);
      for (let i = 0; i < 8; i++) {
        ctx.save();
        ctx.translate(c, c);
        ctx.rotate((i / 8) * Math.PI * 2);
        const g = ctx.createLinearGradient(0, 0, 0, -c);
        g.addColorStop(0, 'rgba(255,240,230,1)');
        g.addColorStop(1, 'rgba(250,210,220,1)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(0, -c * 0.45, c * 0.18, c * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      break;
    }
    case 'petal': {
      ctx.clearRect(0, 0, size, size);
      const g = ctx.createRadialGradient(c, c * 1.1, 0, c, c, c * 0.9);
      g.addColorStop(0, 'rgba(255,252,240,1)');
      g.addColorStop(0.55, 'rgba(250,236,214,0.95)');
      g.addColorStop(1, 'rgba(240,220,200,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(c, c, c * 0.42, c * 0.78, 0.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'flower': {
      // frangipani (ចំប៉ី): five pale petals with a warm yellow heart
      ctx.clearRect(0, 0, size, size);
      for (let i = 0; i < 5; i++) {
        ctx.save();
        ctx.translate(c, c);
        ctx.rotate((i / 5) * Math.PI * 2 + 0.3);
        const g = ctx.createLinearGradient(0, 0, 0, -c * 0.9);
        g.addColorStop(0, 'rgba(250,206,90,1)');
        g.addColorStop(0.35, 'rgba(252,246,232,1)');
        g.addColorStop(1, 'rgba(246,240,228,1)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(c * 0.12, -c * 0.45, c * 0.26, c * 0.46, 0.35, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      break;
    }
    case 'reed': {
      ctx.clearRect(0, 0, size, size);
      for (let i = 0; i < 16; i++) {
        const x = size * (0.08 + hash2(i, 1, 431) * 0.84);
        const h = size * (0.55 + hash2(i, 2, 431) * 0.45);
        const lean = (hash2(i, 3, 431) - 0.5) * size * 0.18;
        const g = Math.round(70 + hash2(i, 4, 431) * 60);
        ctx.strokeStyle = `rgb(${Math.round(g * 0.85)},${g},${Math.round(g * 0.45)})`;
        ctx.lineWidth = size * 0.016;
        ctx.beginPath();
        ctx.moveTo(x, size);
        ctx.quadraticCurveTo(x + lean * 0.2, size - h * 0.6, x + lean, size - h);
        ctx.stroke();
        if (i % 4 === 0) {
          ctx.fillStyle = 'rgb(70,52,30)';
          ctx.beginPath();
          ctx.ellipse(x + lean, size - h + size * 0.05, size * 0.018, size * 0.06, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case 'fern': {
      ctx.clearRect(0, 0, size, size);
      for (let f = 0; f < 6; f++) {
        const a = -Math.PI / 2 + (f - 2.5) * 0.36;
        const len = size * (0.38 + hash2(f, 1, 441) * 0.12);
        ctx.strokeStyle = 'rgb(40,66,30)';
        ctx.fillStyle = `rgb(${46 + f * 4},${78 + f * 5},${32})`;
        ctx.lineWidth = size * 0.012;
        ctx.beginPath();
        ctx.moveTo(c, size);
        const ex = c + Math.cos(a) * len;
        const ey = size + Math.sin(a) * len * 1.6;
        ctx.quadraticCurveTo(c + Math.cos(a) * len * 0.4, size + Math.sin(a) * len, ex, ey);
        ctx.stroke();
        for (let l = 1; l < 9; l++) {
          const t = l / 9;
          const px = c + (ex - c) * t;
          const py = size + (ey - size) * t;
          const w = size * 0.05 * (1 - t * 0.7);
          ctx.beginPath();
          ctx.ellipse(px, py, w, w * 0.35, a + Math.PI / 2.4, 0, Math.PI * 2);
          ctx.ellipse(px, py, w, w * 0.35, a - Math.PI / 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    }
    case 'crow': {
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = 'rgb(6,6,8)';
      ctx.beginPath();
      ctx.ellipse(c, c * 1.05, size * 0.12, size * 0.06, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(c - size * 0.05, c);
      ctx.quadraticCurveTo(c - size * 0.25, c - size * 0.22, c - size * 0.46, c - size * 0.08);
      ctx.quadraticCurveTo(c - size * 0.25, c - size * 0.02, c - size * 0.05, c + size * 0.04);
      ctx.moveTo(c + size * 0.05, c);
      ctx.quadraticCurveTo(c + size * 0.25, c - size * 0.22, c + size * 0.46, c - size * 0.08);
      ctx.quadraticCurveTo(c + size * 0.25, c - size * 0.02, c + size * 0.05, c + size * 0.04);
      ctx.fill();
      break;
    }
    case 'mist': {
      // tileable soft noise for rolling ground fog
      const img = ctx.createImageData(size, size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const n = fbm(x / size, y / size, 3, 5, 451);
          const a = clamp01((n - 0.5) * 2.6);
          const i = (y * size + x) * 4;
          img.data[i] = 255;
          img.data[i + 1] = 255;
          img.data[i + 2] = 255;
          img.data[i + 3] = Math.round(a * a * 255);
        }
      }
      ctx.putImageData(img, 0, 0);
      break;
    }
    case 'shaft': {
      const g = ctx.createLinearGradient(0, 0, 0, size);
      g.addColorStop(0, 'rgba(255,255,255,0.0)');
      g.addColorStop(0.15, 'rgba(255,255,255,0.9)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
      const h = ctx.createLinearGradient(0, 0, size, 0);
      h.addColorStop(0, 'rgba(0,0,0,1)');
      h.addColorStop(0.5, 'rgba(0,0,0,0)');
      h.addColorStop(1, 'rgba(0,0,0,1)');
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = h;
      ctx.fillRect(0, 0, size, size);
      ctx.globalCompositeOperation = 'source-over';
      break;
    }
    case 'rain': {
      ctx.clearRect(0, 0, size, size);
      const g = ctx.createLinearGradient(0, 0, 0, size);
      g.addColorStop(0, 'rgba(200,220,235,0)');
      g.addColorStop(1, 'rgba(200,220,235,0.85)');
      ctx.fillStyle = g;
      ctx.fillRect(c - size * 0.03, 0, size * 0.06, size);
      break;
    }
    case 'dirt': {
      // lens dirt: smudges and specks, lit only by bright light in the grade pass
      ctx.fillStyle = 'rgb(0,0,0)';
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 70; i++) {
        const x = hash2(i, 1, 461) * size;
        const y = hash2(i, 2, 461) * size;
        const r = size * (0.01 + hash2(i, 3, 461) * (i < 8 ? 0.16 : 0.035));
        const a = i < 8 ? 0.18 : 0.5;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(255,236,210,${a})`);
        g.addColorStop(1, 'rgba(255,236,210,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'decals': {
      drawDecalAtlas(ctx, size);
      break;
    }
    case 'silhouette': {
      // a gaunt standing figure at the edge of the light (low-oil hallucination)
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = 'rgba(0,0,0,0.92)';
      ctx.beginPath();
      ctx.ellipse(c, size * 0.14, size * 0.07, size * 0.09, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(c - size * 0.11, size * 0.24);
      ctx.quadraticCurveTo(c - size * 0.16, size * 0.6, c - size * 0.12, size);
      ctx.lineTo(c + size * 0.12, size);
      ctx.quadraticCurveTo(c + size * 0.16, size * 0.6, c + size * 0.11, size * 0.24);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(c - size * 0.2, size * 0.26, size * 0.05, size * 0.4);
      ctx.fillRect(c + size * 0.15, size * 0.26, size * 0.05, size * 0.4);
      break;
    }
  }
  return cv;
}

/** Decal atlas cells (4 × 2). */
export const DECAL = {
  handprint: 0,
  crack: 1,
  stain: 2,
  wax: 3,
  claw: 4,
  sigil: 5,
  footprint: 6,
  ash: 7,
} as const;
export type DecalKind = keyof typeof DECAL;

function drawDecalAtlas(ctx: CanvasRenderingContext2D, size: number): void {
  // atlas is size×(size/2): 4 columns × 2 rows of (size/4)² cells
  const cw = size / 4;
  ctx.clearRect(0, 0, size, size / 2);
  const cell = (idx: number, fn: (cx: number, cy: number, s: number) => void) => {
    ctx.save();
    const col = idx % 4;
    const row = Math.floor(idx / 4);
    ctx.beginPath();
    ctx.rect(col * cw, row * cw, cw, cw);
    ctx.clip();
    fn(col * cw + cw / 2, row * cw + cw / 2, cw);
    ctx.restore();
  };
  // 0 muddy handprint
  cell(DECAL.handprint, (x, y, s) => {
    ctx.fillStyle = 'rgba(38,24,16,0.85)';
    ctx.beginPath();
    ctx.ellipse(x, y + s * 0.12, s * 0.15, s * 0.17, 0, 0, Math.PI * 2);
    ctx.fill();
    const fingers: [number, number, number, number][] = [
      [-0.13, -0.08, 0.035, 0.12],
      [-0.05, -0.16, 0.035, 0.14],
      [0.04, -0.17, 0.035, 0.15],
      [0.12, -0.12, 0.033, 0.13],
      [0.2, 0.08, 0.035, 0.1],
    ];
    fingers.forEach(([fx, fy, rw, rh], i) => {
      ctx.beginPath();
      ctx.ellipse(x + fx * s, y + fy * s, rw * s, rh * s, i === 4 ? 0.9 : (i - 1.5) * 0.12, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = 'rgba(38,24,16,0.4)';
    for (let i = 0; i < 4; i++) ctx.fillRect(x - s * 0.12 + i * s * 0.07, y + s * 0.2, s * 0.012, s * (0.08 + hash2(i, 9, 471) * 0.2));
  });
  // 1 crack
  cell(DECAL.crack, (x, y, s) => {
    ctx.strokeStyle = 'rgba(12,10,8,0.9)';
    ctx.lineWidth = s * 0.018;
    const branch = (px: number, py: number, ang: number, len: number, depth: number, seed: number) => {
      let cx = px;
      let cy = py;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let i = 0; i < 6; i++) {
        ang += (hash2(i, seed, 473) - 0.5) * 0.9;
        cx += Math.cos(ang) * len / 6;
        cy += Math.sin(ang) * len / 6;
        ctx.lineTo(cx, cy);
        if (depth > 0 && hash2(i, seed, 475) > 0.7) branch(cx, cy, ang + 0.8, len * 0.45, depth - 1, seed + i + 3);
      }
      ctx.stroke();
    };
    branch(x - s * 0.4, y - s * 0.1, 0.2, s * 0.8, 2, 1);
  });
  // 2 water stain / grime
  cell(DECAL.stain, (x, y, s) => {
    for (let i = 0; i < 14; i++) {
      const g = ctx.createRadialGradient(x + (hash2(i, 1, 477) - 0.5) * s * 0.5, y + (hash2(i, 2, 477) - 0.3) * s * 0.6, 0, x, y, s * 0.42);
      g.addColorStop(0, 'rgba(20,24,16,0.18)');
      g.addColorStop(1, 'rgba(20,24,16,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
    }
    ctx.fillStyle = 'rgba(18,20,14,0.35)';
    for (let i = 0; i < 9; i++) ctx.fillRect(x - s * 0.3 + i * s * 0.07, y, s * 0.02, s * (0.2 + hash2(i, 3, 477) * 0.3));
  });
  // 3 candle wax pool
  cell(DECAL.wax, (x, y, s) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, s * 0.4);
    g.addColorStop(0, 'rgba(250,238,200,1)');
    g.addColorStop(0.7, 'rgba(236,218,170,0.95)');
    g.addColorStop(1, 'rgba(236,218,170,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r = s * (0.26 + hash2(i % 24, 1, 479) * 0.14);
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.fill();
  });
  // 4 claw scratches
  cell(DECAL.claw, (x, y, s) => {
    ctx.strokeStyle = 'rgba(14,10,8,0.85)';
    ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      ctx.lineWidth = s * (0.02 - i * 0.002);
      ctx.beginPath();
      ctx.moveTo(x - s * 0.25 + i * s * 0.11, y - s * 0.35);
      ctx.quadraticCurveTo(x - s * 0.18 + i * s * 0.12, y, x - s * 0.28 + i * s * 0.12, y + s * 0.36);
      ctx.stroke();
    }
  });
  // 5 sacred sigil (yantra) — faint gold
  cell(DECAL.sigil, (x, y, s) => {
    ctx.strokeStyle = 'rgba(214,170,80,0.85)';
    ctx.lineWidth = s * 0.014;
    ctx.strokeRect(x - s * 0.32, y - s * 0.32, s * 0.64, s * 0.64);
    ctx.beginPath();
    ctx.arc(x, y, s * 0.22, 0, Math.PI * 2);
    ctx.moveTo(x, y - s * 0.32);
    ctx.lineTo(x + s * 0.32, y + s * 0.32);
    ctx.lineTo(x - s * 0.32, y + s * 0.32);
    ctx.closePath();
    ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.fillStyle = 'rgba(214,170,80,0.85)';
      ctx.beginPath();
      ctx.arc(x + Math.cos(a) * s * 0.4, y + Math.sin(a) * s * 0.4, s * 0.02, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  // 6 wet bare footprint
  cell(DECAL.footprint, (x, y, s) => {
    ctx.fillStyle = 'rgba(10,12,12,0.8)';
    ctx.beginPath();
    ctx.ellipse(x, y + s * 0.08, s * 0.1, s * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.ellipse(x - s * 0.08 + i * s * 0.04, y - s * 0.2 + Math.abs(i - 1) * s * 0.01, s * 0.022, s * 0.03, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  // 7 ash / burn mark
  cell(DECAL.ash, (x, y, s) => {
    for (let i = 0; i < 10; i++) {
      const g = ctx.createRadialGradient(x + (hash2(i, 1, 481) - 0.5) * s * 0.3, y + (hash2(i, 2, 481) - 0.5) * s * 0.3, 0, x, y, s * 0.45);
      g.addColorStop(0, 'rgba(10,8,8,0.3)');
      g.addColorStop(0.6, 'rgba(40,36,34,0.15)');
      g.addColorStop(1, 'rgba(40,36,34,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
    }
  });
}

export function getSprite(name: SpriteName): THREE.CanvasTexture {
  const cached = spriteCache.get(name);
  if (cached) return cached;
  const tex = toTexture(drawSprite(name), true);
  const repeat = name === 'mist';
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  spriteCache.set(name, tex);
  return tex;
}

const inscriptionCache = new Map<string, THREE.CanvasTexture>();

/**
 * A weathered Khmer wall inscription (shown only through the Bronze Mirror). Drawn with the
 * loaded Noto Sans Khmer font so subscripts render correctly; cached per text.
 */
export function inscriptionTexture(text: string): THREE.CanvasTexture {
  const cached = inscriptionCache.get(text);
  if (cached) return cached;
  const { cv, ctx } = canvas(512, 128);
  ctx.clearRect(0, 0, 512, 128);
  ctx.font = '600 40px "Noto Sans Khmer", "Khmer OS", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(120,220,255,0.9)';
  ctx.shadowBlur = 12;
  ctx.fillStyle = 'rgba(200,245,255,0.95)';
  ctx.fillText(text, 256, 64, 490);
  const tex = toTexture(cv, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  inscriptionCache.set(text, tex);
  return tex;
}

/** Data URL of a surface's colour map, for DOM backgrounds (note reader, stone dials). */
export function surfaceDataURL(name: SurfaceSet): string {
  const cached = dataUrlCache.get(name);
  if (cached) return cached;
  const tex = getSurface(name);
  const img = tex.map.image as HTMLCanvasElement;
  const url = img.toDataURL('image/png');
  dataUrlCache.set(name, url);
  return url;
}

/** Dispose every cached GPU texture (engine teardown only). */
export function disposeTextureFactory(): void {
  for (const s of surfaceCache.values()) {
    s.map.dispose();
    s.bumpMap.dispose();
    s.roughnessMap.dispose();
  }
  for (const t of spriteCache.values()) t.dispose();
  for (const t of inscriptionCache.values()) t.dispose();
  inscriptionCache.clear();
  surfaceCache.clear();
  spriteCache.clear();
  dataUrlCache.clear();
}

/** Exposed for unit tests: tileable fbm in [0,1]. */
export const noise = { fbm, vnoise, hash2 };
