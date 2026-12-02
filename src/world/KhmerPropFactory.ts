/**
 * PropFactory — procedural Khmer architecture and props built purely from Three.js geometry.
 * Static builders return `Part[]` (geometry + material key, local space) for the static batcher
 * in MapBuilder; dynamic props (pickups, doors, candles, monk, boat) return ready Object3Ds.
 * Materials are owned per-build by a PropFactory instance and disposed with the map.
 */
import * as THREE from 'three';
import { getSprite, getSurface, type SurfaceSet } from './TextureFactory';

export type MatKey =
  | 'laterite'
  | 'stone'
  | 'plaster'
  | 'wood'
  | 'darkWood'
  | 'bamboo'
  | 'woven'
  | 'lacquer'
  | 'gold'
  | 'bronze'
  | 'roof'
  | 'mud'
  | 'ground'
  | 'cloth'
  | 'palm'
  | 'water'
  | 'yantra'
  | 'wax'
  | 'saffron'
  | 'skin'
  | 'ceramic'
  | 'sealGlow'
  | 'thatch'
  | 'rustIron'
  | 'ash'
  | 'whiteCloth'
  | 'redCloth'
  | 'net'
  | 'marigold'
  | 'rice'
  | 'void'
  | 'leafGreen'
  | 'puddle'
  | 'tint'
  | 'buddhaBronze';

export interface Part {
  geo: THREE.BufferGeometry;
  mat: MatKey;
}

interface MatSpec {
  surface?: SurfaceSet;
  color?: number;
  roughness?: number;
  metalness?: number;
  bump?: number;
  emissive?: number;
  emissiveIntensity?: number;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
  metersPerTile: number;
}

const MAT_SPECS: Record<MatKey, MatSpec> = {
  laterite: { surface: 'laterite', bump: 1.2, metersPerTile: 2.4 },
  stone: { surface: 'mossyStone', bump: 1.2, metersPerTile: 2.6 },
  plaster: { surface: 'plaster', bump: 0.6, metersPerTile: 3 },
  wood: { surface: 'woodPlanks', bump: 0.6, metersPerTile: 2 },
  darkWood: { surface: 'woodPlanks', color: 0x6a5040, bump: 0.6, metersPerTile: 2 },
  bamboo: { surface: 'bambooStalk', bump: 0.6, metersPerTile: 3 },
  woven: { surface: 'wovenBamboo', bump: 0.8, metersPerTile: 1.2, side: THREE.DoubleSide },
  lacquer: { surface: 'redLacquer', bump: 0.3, metersPerTile: 1.5 },
  gold: { color: 0xc9973a, roughness: 0.38, metalness: 0.55, emissive: 0x2a1a04, emissiveIntensity: 0.6, metersPerTile: 1 },
  bronze: { surface: 'bronze', metalness: 0.5, bump: 0.4, metersPerTile: 0.6 },
  roof: { surface: 'roofTiles', bump: 1, metersPerTile: 2.5, side: THREE.DoubleSide },
  mud: { surface: 'mud', bump: 0.8, metersPerTile: 4 },
  ground: { surface: 'ground', bump: 0.8, metersPerTile: 5 },
  cloth: { surface: 'cloth', metersPerTile: 1, side: THREE.DoubleSide },
  palm: { surface: 'palmLeaf', metersPerTile: 0.4, side: THREE.DoubleSide },
  water: { surface: 'water', metalness: 0.2, metersPerTile: 6 },
  yantra: { surface: 'yantra', metersPerTile: 0.6, side: THREE.DoubleSide },
  wax: { color: 0xe9dcb4, roughness: 0.55, emissive: 0x3a2a10, emissiveIntensity: 0.4, metersPerTile: 1 },
  saffron: { surface: 'cloth', color: 0xff9a3a, roughness: 0.9, metersPerTile: 1, side: THREE.DoubleSide },
  skin: { color: 0x8a6448, roughness: 0.7, metersPerTile: 1 },
  ceramic: { color: 0x5a3a26, roughness: 0.5, metalness: 0.05, metersPerTile: 1 },
  sealGlow: { color: 0x3a0606, emissive: 0xff2a12, emissiveIntensity: 1.4, roughness: 0.5, metersPerTile: 1 },
  thatch: { surface: 'thatch', bump: 0.9, metersPerTile: 2.2, side: THREE.DoubleSide },
  rustIron: { surface: 'rustIron', metalness: 0.4, bump: 0.5, metersPerTile: 0.8 },
  ash: { surface: 'ash', bump: 0.4, metersPerTile: 1.5 },
  whiteCloth: { color: 0xd9d3c4, roughness: 0.95, side: THREE.DoubleSide, metersPerTile: 1 },
  redCloth: { color: 0x8e1f1f, roughness: 0.9, side: THREE.DoubleSide, metersPerTile: 1 },
  net: { color: 0xd8d4c8, roughness: 1, side: THREE.DoubleSide, transparent: true, opacity: 0.2, metersPerTile: 1 },
  marigold: { color: 0xf0a020, emissive: 0x3a1800, emissiveIntensity: 1, roughness: 0.8, metersPerTile: 1 },
  rice: { color: 0xf2eee2, emissive: 0x1a1a16, emissiveIntensity: 1, roughness: 0.7, metersPerTile: 1 },
  void: { color: 0x020203, roughness: 1, metersPerTile: 1 },
  leafGreen: { color: 0x2f4a22, roughness: 0.55, side: THREE.DoubleSide, metersPerTile: 1 },
  puddle: { color: 0x07090a, roughness: 0.04, metalness: 0.1, metersPerTile: 1 },
  tint: { color: 0xffffff, roughness: 0.78, side: THREE.DoubleSide, metersPerTile: 1 },
  buddhaBronze: { surface: 'bronze', color: 0xd8b070, metalness: 0.75, roughness: 0.28, bump: 0.2, emissive: 0x1a1006, emissiveIntensity: 0.8, metersPerTile: 0.8 },
};

/**
 * Draw-call saver: untextured matte materials are folded into ONE vertex-coloured material when
 * batched (cloth, rice, marigold, ceramic, wax, skin, leaves, voids). Values are display colours.
 */
export const TINT_MATS: Partial<Record<MatKey, number>> = {
  whiteCloth: 0xd9d3c4,
  redCloth: 0x8e1f1f,
  marigold: 0xf0a020,
  rice: 0xf2eee2,
  void: 0x020203,
  wax: 0xe9dcb4,
  ceramic: 0x5a3a26,
  skin: 0x8a6448,
  leafGreen: 0x2f4a22,
};

/** Representative colours for textured materials on tiny props (where the texture is invisible). */
const SMALL_PROP_TINT: Partial<Record<MatKey, number>> = {
  darkWood: 0x4a3a2c,
  wood: 0x6a4a30,
  lacquer: 0x7a1814,
  palm: 0xc8a874,
  woven: 0x9a7e50,
  stone: 0x6a6a62,
  bamboo: 0x7a8a40,
  thatch: 0x6e5838,
  rustIron: 0x5a3420,
};

const tmpTint = new THREE.Color();

/** Give a geometry a uniform vertex colour (display hex → linear). */
export function tintGeometry(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  tmpTint.setHex(hex);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = tmpTint.r;
    arr[i * 3 + 1] = tmpTint.g;
    arr[i * 3 + 2] = tmpTint.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** If a part's material folds into the tint material, colour it and return 'tint'. */
export function foldTint(part: Part, smallProp = false): MatKey {
  const hex = TINT_MATS[part.mat] ?? (smallProp ? SMALL_PROP_TINT[part.mat] : undefined);
  if (hex === undefined) return part.mat;
  tintGeometry(part.geo, hex);
  return 'tint';
}

/** Clean the per-part material color when using the 'cloth' surface for saffron robes. */
// =============================================================================================
// Shared shader layer ("Beautiful Horror"): wind animation + surface wear, via onBeforeCompile
// =============================================================================================

/** Global wind uniforms. `uSolWind` → 0 when the spirit is near ("the wind stops"). */
export const WIND = {
  uSolTime: { value: 0 },
  uSolWind: { value: 1 },
};

/** Global surface uniforms: wetness (rain), moss tint. */
export const SURFACE = {
  uSolWetness: { value: 0.25 },
  uSolMossColor: { value: new THREE.Color(0x3a5226) },
};

export interface WindOpts {
  /** Height (m above ground) at which sway reaches full amplitude. */
  height: number;
  /** Sway amplitude in metres at full height. */
  amp: number;
  /** High-frequency flutter amplitude in metres. */
  flutter: number;
  /** Slow underwater-like motion (cloth) instead of brisk wind. */
  slow?: boolean;
}

export interface StylizeOpts {
  wind?: WindOpts;
  /** Macro colour variation + moss on up-facing surfaces + wetness darkening. */
  wear?: { moss: number; macro: number };
}

const GLSL_NOISE = /* glsl */ `
float solHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float solNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(solHash(i), solHash(i + vec2(1.0, 0.0)), f.x), mix(solHash(i + vec2(0.0, 1.0)), solHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`;

const f = (v: number) => v.toFixed(3);

/** Patch a material with wind sway and/or surface wear. One onBeforeCompile per material. */
export function stylize<T extends THREE.Material>(mat: T, opts: StylizeOpts): T {
  const w = opts.wind;
  const wear = opts.wear;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSolTime = WIND.uSolTime;
    shader.uniforms.uSolWind = WIND.uSolWind;
    shader.uniforms.uSolWetness = SURFACE.uSolWetness;
    shader.uniforms.uSolMossColor = SURFACE.uSolMossColor;
    let vHead = `uniform float uSolTime;\nuniform float uSolWind;\nvarying vec3 vSolWorld;\nvarying vec3 vSolNormalW;\n`;
    if (w) {
      vHead += `
vec3 solWindOffset(vec3 p) {
  float h = clamp(p.y / ${f(w.height)}, 0.0, 1.25);
  h *= h;
  float ph = p.x * 0.21 + p.z * 0.17;
  float t = uSolTime * ${w.slow ? '0.45' : '1.0'};
  float gust = 0.55 + 0.45 * sin(t * 0.31 + p.x * 0.05 + p.z * 0.03);
  vec2 sway = vec2(sin(t * 0.9 + ph), cos(t * 0.7 + ph * 1.3)) * gust;
  vec2 flutter = vec2(sin(t * 7.3 + p.y * 3.1 + p.x * 2.3), cos(t * 8.1 + p.z * 2.7 + p.y)) * ${f(w.flutter)};
  return vec3(sway.x * ${f(w.amp)} + flutter.x, 0.0, sway.y * ${f(w.amp * 0.6)} + flutter.y) * uSolWind * h;
}`;
    }
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${vHead}`).replace(
      '#include <project_vertex>',
      `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
vec4 solWP = modelMatrix * mvPosition;
${w ? 'solWP.xyz += solWindOffset(solWP.xyz);' : ''}
vSolWorld = solWP.xyz;
vec3 solN = objectNormal;
#ifdef USE_INSTANCING
  solN = mat3(instanceMatrix) * solN;
#endif
vSolNormalW = normalize(mat3(modelMatrix) * solN);
mvPosition = viewMatrix * solWP;
gl_Position = projectionMatrix * mvPosition;`,
    );
    let fHead = `uniform float uSolWetness;\nuniform vec3 uSolMossColor;\nvarying vec3 vSolWorld;\nvarying vec3 vSolNormalW;\n`;
    if (wear) fHead += GLSL_NOISE;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${fHead}`);
    if (wear) {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
float solMacro = solNoise(vSolWorld.xz * 0.11 + vSolWorld.y * 0.07) * 0.6 + solNoise(vSolWorld.xz * 0.47 + vSolWorld.y * 0.3 + 7.1) * 0.4;
diffuseColor.rgb *= mix(1.0 - ${f(wear.macro)}, 1.0 + ${f(wear.macro * 0.6)}, solMacro);
float solUp = smoothstep(0.45, 0.95, normalize(vSolNormalW).y);
float solLow = 1.0 - smoothstep(0.2, 1.6, vSolWorld.y);
float solMossN = smoothstep(0.42, 0.78, solNoise(vSolWorld.xz * 0.9 + vSolWorld.y * 0.6));
float solMoss = clamp((solUp * 0.8 + solLow * 0.5) * solMossN * ${f(wear.moss)}, 0.0, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, uSolMossColor * (0.65 + 0.6 * solMacro), solMoss);
float solWet = uSolWetness * (0.55 + 0.45 * solNoise(vSolWorld.xz * 0.3 + vec2(vSolWorld.y * 0.2)));
diffuseColor.rgb *= 1.0 - solWet * 0.3;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.35, clamp(solWet, 0.0, 1.0) * (1.0 - solMoss));`,
        );
    }
  };
  const key = `sol:${w ? `${w.height},${w.amp},${w.flutter},${w.slow ? 1 : 0}` : '-'}|${wear ? `${wear.moss},${wear.macro}` : '-'}`;
  mat.customProgramCacheKey = () => key;
  return mat;
}

/** Which tiled materials get the wear layer, and how mossy they are. */
const WEAR: Partial<Record<MatKey, { moss: number; macro: number }>> = {
  laterite: { moss: 0.55, macro: 0.3 },
  stone: { moss: 0.7, macro: 0.3 },
  plaster: { moss: 0.5, macro: 0.32 },
  wood: { moss: 0.25, macro: 0.3 },
  darkWood: { moss: 0.25, macro: 0.3 },
  roof: { moss: 0.6, macro: 0.3 },
  thatch: { moss: 0.35, macro: 0.3 },
  mud: { moss: 0.2, macro: 0.35 },
  ground: { moss: 0.3, macro: 0.4 },
  lacquer: { moss: 0.15, macro: 0.22 },
  ash: { moss: 0.0, macro: 0.3 },
  rustIron: { moss: 0.1, macro: 0.25 },
};

const TINT_ONLY_SURFACE: Partial<Record<MatKey, boolean>> = { saffron: true, darkWood: true };

export function density(mat: MatKey): number {
  return 1 / MAT_SPECS[mat].metersPerTile;
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers (all return fresh, UV-scaled geometry)
// ---------------------------------------------------------------------------------------------

export function boxGeo(w: number, h: number, d: number, mat: MatKey): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const k = density(mat);
  const dims: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const dm = dims[f] ?? [1, 1];
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * dm[0] * k, uv.getY(i) * dm[1] * k);
    }
  }
  return g;
}

export function cylGeo(rt: number, rb: number, h: number, seg: number, mat: MatKey, open = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
  scaleUV(g, Math.PI * (rt + rb) * density(mat), h * density(mat));
  return g;
}

export function scaleUV(g: THREE.BufferGeometry, su: number, sv: number): THREE.BufferGeometry {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv) return g;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}

export function lathe(points: [number, number][], seg: number, mat: MatKey): THREE.BufferGeometry {
  const pts = points.map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, seg);
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += pts[i]!.distanceTo(pts[i - 1]!);
  const maxR = Math.max(...points.map((p) => p[0]));
  scaleUV(g, Math.PI * 2 * maxR * density(mat), len * density(mat));
  return g;
}

export function at(
  g: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  ry = 0,
  rx = 0,
  rz = 0,
  s: number | [number, number, number] = 1,
): THREE.BufferGeometry {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  const sc = typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(s[0], s[1], s[2]);
  m.compose(new THREE.Vector3(x, y, z), q, sc);
  g.applyMatrix4(m);
  return g;
}

/** Tube along a curve whose radius tapers from r0 to r1 (naga finials, hair, horns). */
export function taperedTube(curve: THREE.Curve<THREE.Vector3>, r0: number, r1: number, segs: number, radial: number): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(segs, false);
  const pos: number[] = [];
  const nor: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, p);
    const r = r0 + (r1 - r0) * t;
    const N = frames.normals[i] ?? new THREE.Vector3(1, 0, 0);
    const B = frames.binormals[i] ?? new THREE.Vector3(0, 0, 1);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      const nx = cx * N.x + cy * B.x;
      const ny = cx * N.y + cy * B.y;
      const nz = cx * N.z + cy * B.z;
      pos.push(p.x + nx * r, p.y + ny * r, p.z + nz * r);
      nor.push(nx, ny, nz);
      uvs.push(j / radial, t);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

/**
 * Khmer gable roof: two slopes along Z with upswept eave ends. Width = full span (x), length
 * along z. Origin at eave height, centre. Returns roof slopes.
 */
export function gableRoof(width: number, length: number, rise: number, sweep: number, mat: MatKey): THREE.BufferGeometry {
  const segZ = 10;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  const k = density(mat);
  const half = width / 2;
  const slopeLen = Math.hypot(half, rise);
  for (let side = 0; side < 2; side++) {
    const sx = side === 0 ? -1 : 1;
    const base = pos.length / 3;
    for (let i = 0; i <= segZ; i++) {
      const t = i / segZ;
      const z = -length / 2 + t * length;
      const e = Math.pow(Math.abs(t * 2 - 1), 3) * sweep;
      // eave vertex
      pos.push(sx * half, e, z);
      uvs.push(z * k, 0);
      // ridge vertex
      pos.push(0, rise + e * 0.6, z);
      uvs.push(z * k, slopeLen * k);
    }
    for (let i = 0; i < segZ; i++) {
      const a = base + i * 2;
      if (sx < 0) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Flat triangle (gable face) in the XY plane, facing +Z. */
export function triangleGeo(halfW: number, h: number, mat: MatKey): THREE.BufferGeometry {
  const k = density(mat);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-halfW, 0, 0, halfW, 0, 0, 0, h, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, halfW * 2 * k, 0, halfW * k, h * k], 2));
  g.setIndex([0, 1, 2]);
  return g;
}

/** Merge geometries (position/normal/uv, indexed). Disposes the inputs. */
export function mergeGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let vCount = 0;
  let iCount = 0;
  for (const g of geos) {
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const n = g.getAttribute('position').count;
    vCount += n;
    iCount += g.index ? g.index.count : n;
  }
  const pos = new Float32Array(vCount * 3);
  const nor = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  const hasColor = geos.some((g) => g.getAttribute('color'));
  const col = hasColor ? new Float32Array(vCount * 3).fill(1) : null;
  const index = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);
  let vo = 0;
  let io = 0;
  for (const g of geos) {
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const n = g.getAttribute('normal') as THREE.BufferAttribute;
    const u = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const c = g.getAttribute('color') as THREE.BufferAttribute | undefined;
    for (let i = 0; i < p.count; i++) {
      if (col && c) {
        col[(vo + i) * 3] = c.getX(i);
        col[(vo + i) * 3 + 1] = c.getY(i);
        col[(vo + i) * 3 + 2] = c.getZ(i);
      }
      pos[(vo + i) * 3] = p.getX(i);
      pos[(vo + i) * 3 + 1] = p.getY(i);
      pos[(vo + i) * 3 + 2] = p.getZ(i);
      nor[(vo + i) * 3] = n.getX(i);
      nor[(vo + i) * 3 + 1] = n.getY(i);
      nor[(vo + i) * 3 + 2] = n.getZ(i);
      uv[(vo + i) * 2] = u ? u.getX(i) : 0;
      uv[(vo + i) * 2 + 1] = u ? u.getY(i) : 0;
    }
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) index[io + i] = g.index.getX(i) + vo;
      io += g.index.count;
    } else {
      for (let i = 0; i < p.count; i++) index[io + i] = i + vo;
      io += p.count;
    }
    vo += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

// ---------------------------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------------------------

export interface SacredCandle {
  group: THREE.Group;
  flame: THREE.Sprite;
  baseScale: number;
}

export class PropFactory {
  readonly mats: Record<MatKey, THREE.MeshStandardMaterial>;
  private readonly extraMaterials: THREE.Material[] = [];
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];

  constructor() {
    const mats = {} as Record<MatKey, THREE.MeshStandardMaterial>;
    for (const key of Object.keys(MAT_SPECS) as MatKey[]) {
      const spec = MAT_SPECS[key];
      const params: THREE.MeshStandardMaterialParameters = {
        color: spec.color ?? 0xffffff,
        roughness: spec.roughness ?? 1,
        metalness: spec.metalness ?? 0,
        side: spec.side ?? THREE.FrontSide,
      };
      if (spec.surface) {
        const maps = getSurface(spec.surface);
        params.map = maps.map;
        params.roughnessMap = TINT_ONLY_SURFACE[key] ? null : maps.roughnessMap;
        if (spec.bump) {
          params.bumpMap = maps.bumpMap;
          params.bumpScale = spec.bump;
        }
      }
      if (spec.emissive !== undefined) {
        params.emissive = spec.emissive;
        params.emissiveIntensity = spec.emissiveIntensity ?? 1;
      }
      if (spec.transparent) {
        params.transparent = true;
        params.opacity = spec.opacity ?? 1;
        params.depthWrite = false;
      }
      if (key === 'tint') params.vertexColors = true;
      const m = new THREE.MeshStandardMaterial(params);
      m.name = key;
      const wear = WEAR[key];
      if (key === 'bamboo') stylize(m, { wind: { height: 9, amp: 0.32, flutter: 0.012 } });
      else if (wear) stylize(m, { wear });
      mats[key] = m;
    }
    this.mats = mats;
  }

  /** A wind-animated clone of a table material (hanging cloth, ribbons, nets, vines). */
  windMaterial(base: MatKey, wind: WindOpts): THREE.MeshStandardMaterial {
    const m = this.mats[base].clone();
    m.name = `${base}:wind`;
    return this.own(stylize(m, { wind }));
  }

  /** Track a material created outside the table (sprites, special shaders) for disposal. */
  own<T extends THREE.Material>(m: T): T {
    this.extraMaterials.push(m);
    return m;
  }

  ownGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.ownedGeometries.push(g);
    return g;
  }

  dispose(): void {
    for (const m of Object.values(this.mats)) m.dispose();
    for (const m of this.extraMaterials) m.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    this.extraMaterials.length = 0;
    this.ownedGeometries.length = 0;
  }

  /** Merge parts per material into a group. Small dynamic props don't cast torch shadows by default. */
  mesh(parts: Part[], castShadow = false, smallProp = false): THREE.Group {
    const group = new THREE.Group();
    const byMat = new Map<MatKey, THREE.BufferGeometry[]>();
    for (const p of parts) {
      const key = foldTint(p, smallProp);
      const arr = byMat.get(key) ?? [];
      arr.push(p.geo);
      byMat.set(key, arr);
    }
    for (const [mat, geos] of byMat) {
      const m = new THREE.Mesh(mergeGeometries(geos), this.mats[mat]);
      m.castShadow = castShadow;
      m.receiveShadow = true;
      group.add(m);
    }
    return group;
  }

  glowSprite(color: number, size: number, opacity = 1): THREE.Sprite {
    const mat = this.own(
      new THREE.SpriteMaterial({
        map: getSprite('soft'),
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: true,
      }),
    );
    const s = new THREE.Sprite(mat);
    s.scale.setScalar(size);
    return s;
  }

  flameSprite(size: number): THREE.Sprite {
    const mat = this.own(
      new THREE.SpriteMaterial({
        map: getSprite('flame'),
        color: 0xffffff,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: true,
      }),
    );
    const s = new THREE.Sprite(mat);
    s.scale.set(size * 0.55, size, 1);
    s.center.set(0.5, 0.1);
    return s;
  }

  // ---- static architecture -------------------------------------------------------------------

  /** Bell-shaped Khmer stupa (chedey): stepped square base, bell body, rings, spire, gold finial. */
  stupa(scale = 1, variant = 0): Part[] {
    const s = scale;
    const parts: Part[] = [];
    const baseMat: MatKey = variant % 2 === 0 ? 'laterite' : 'stone';
    parts.push({ geo: at(boxGeo(2.3 * s, 0.5 * s, 2.3 * s, baseMat), 0, 0.25 * s, 0), mat: baseMat });
    parts.push({ geo: at(boxGeo(1.9 * s, 0.4 * s, 1.9 * s, baseMat), 0, 0.7 * s, 0), mat: baseMat });
    parts.push({ geo: at(boxGeo(1.55 * s, 0.35 * s, 1.55 * s, 'plaster'), 0, 1.07 * s, 0), mat: 'plaster' });
    // redented corner blocks (Khmer indented base)
    for (const [cx, cz] of [
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ] as const) {
      parts.push({ geo: at(boxGeo(0.35 * s, 0.55 * s, 0.35 * s, 'plaster'), cx * 0.62 * s, 1.15 * s, cz * 0.62 * s), mat: 'plaster' });
    }
    const bell: [number, number][] = [
      [0.0, 1.25],
      [0.72, 1.25],
      [0.8, 1.45],
      [0.86, 1.8],
      [0.8, 2.25],
      [0.62, 2.65],
      [0.4, 2.9],
      [0.3, 3.0],
      [0.0, 3.0],
    ];
    parts.push({ geo: lathe(bell.map(([r, y]) => [r * s, y * s] as [number, number]), 16, 'plaster'), mat: 'plaster' });
    // harmika: square collar above the dome
    parts.push({ geo: at(boxGeo(0.62 * s, 0.24 * s, 0.62 * s, 'plaster'), 0, 3.1 * s, 0), mat: 'plaster' });
    parts.push({ geo: at(boxGeo(0.7 * s, 0.05 * s, 0.7 * s, 'gold'), 0, 3.24 * s, 0), mat: 'gold' });
    // chhatravali: a tall tapering stack of parasol rings
    const rings: [number, number][] = [[0, 3.26]];
    let y = 3.26;
    let r = 0.3;
    for (let i = 0; i < 9; i++) {
      rings.push([r, y], [r, y + 0.1], [r * 0.8, y + 0.13]);
      y += 0.15;
      r *= 0.88;
    }
    rings.push([0, y]);
    parts.push({ geo: lathe(rings.map(([rr, yy]) => [rr * s, yy * s] as [number, number]), 12, 'plaster'), mat: 'plaster' });
    parts.push({ geo: at(cylGeo(0.02 * s, 0.14 * s, 1.1 * s, 8, 'gold'), 0, (y + 0.55) * s, 0), mat: 'gold' });
    parts.push({ geo: at(new THREE.SphereGeometry(0.07 * s, 8, 6), 0, (y + 0.4) * s, 0), mat: 'gold' });
    parts.push({ geo: at(cylGeo(0.42 * s, 0.42 * s, 0.08 * s, 16, 'gold'), 0, 1.3 * s, 0), mat: 'gold' });
    return parts;
  }

  /** Stone lantern pillar (flame added separately). */
  stoneLantern(): Part[] {
    return [
      { geo: at(boxGeo(0.6, 0.25, 0.6, 'stone'), 0, 0.125, 0), mat: 'stone' },
      { geo: at(cylGeo(0.12, 0.16, 0.9, 8, 'stone'), 0, 0.7, 0), mat: 'stone' },
      { geo: at(boxGeo(0.5, 0.08, 0.5, 'stone'), 0, 1.18, 0), mat: 'stone' },
      { geo: at(boxGeo(0.12, 0.34, 0.12, 'stone'), 0.17, 1.39, 0.17), mat: 'stone' },
      { geo: at(boxGeo(0.12, 0.34, 0.12, 'stone'), -0.17, 1.39, 0.17), mat: 'stone' },
      { geo: at(boxGeo(0.12, 0.34, 0.12, 'stone'), 0.17, 1.39, -0.17), mat: 'stone' },
      { geo: at(boxGeo(0.12, 0.34, 0.12, 'stone'), -0.17, 1.39, -0.17), mat: 'stone' },
      { geo: at(new THREE.ConeGeometry(0.46, 0.4, 4), 0, 1.76, 0, Math.PI / 4), mat: 'stone' },
      { geo: at(new THREE.SphereGeometry(0.07, 6, 5), 0, 2.0, 0), mat: 'stone' },
    ];
  }

  /** Crimson lacquered pillar with gilded bands. Base at y=0. */
  pillar(h: number, r = 0.2): Part[] {
    return [
      { geo: at(boxGeo(r * 2.6, 0.3, r * 2.6, 'laterite'), 0, 0.15, 0), mat: 'laterite' },
      { geo: at(cylGeo(r, r * 1.08, h - 0.3, 10, 'lacquer'), 0, 0.3 + (h - 0.3) / 2, 0), mat: 'lacquer' },
      { geo: at(cylGeo(r * 1.15, r * 1.15, 0.12, 10, 'gold'), 0, 0.55, 0), mat: 'gold' },
      { geo: at(cylGeo(r * 1.15, r * 1.15, 0.12, 10, 'gold'), 0, h - 0.35, 0), mat: 'gold' },
      { geo: at(boxGeo(r * 2.4, 0.18, r * 2.4, 'gold'), 0, h - 0.09, 0), mat: 'gold' },
    ];
  }

  /** Naga finial (chheung) — a curling serpent head rising from a gable/eave corner. */
  nagaFinial(len = 1.2): Part[] {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(len * 0.45, len * 0.12, 0),
      new THREE.Vector3(len * 0.8, len * 0.45, 0),
      new THREE.Vector3(len * 0.78, len * 0.85, 0),
      new THREE.Vector3(len * 0.62, len * 1.0, 0),
    ]);
    return [
      { geo: taperedTube(curve, 0.09 * len, 0.025 * len, 12, 6), mat: 'gold' },
      { geo: at(new THREE.SphereGeometry(0.07 * len, 6, 5), len * 0.62, len * 1.0, 0), mat: 'gold' },
    ];
  }

  /**
   * Tiered Khmer roof. Eaves at y=0 (local). Two stacked gable tiers with upswept ends,
   * lacquered gable faces, gilded barge boards, naga finials and a ridge spire.
   */
  tieredRoof(width: number, length: number, rise: number, tiers: number, roofMat: MatKey = 'roof'): Part[] {
    const parts: Part[] = [];
    let w = width;
    let l = length;
    let r = rise;
    let y = 0;
    for (let t = 0; t < tiers; t++) {
      // Khmer gables are straight: no upswept (Chinese-style) eave ends
      parts.push({ geo: at(gableRoof(w, l, r, 0, roofMat), 0, y, 0), mat: roofMat });
      for (const sz of [-1, 1]) {
        const z = (sz * l) / 2 - sz * 0.25;
        const tri = triangleGeo(w * 0.42, r * 0.92, 'lacquer');
        parts.push({ geo: at(tri, 0, y + 0.05, z, sz > 0 ? 0 : Math.PI), mat: 'lacquer' });
        // gilded barge boards along both slopes
        const slope = Math.atan2(r, w / 2);
        const len = Math.hypot(w / 2, r);
        for (const sx of [-1, 1]) {
          parts.push({
            geo: at(boxGeo(len, 0.16, 0.14, 'gold'), (sx * w) / 4, y + r / 2 + 0.05, z + sz * 0.05, 0, 0, -sx * slope),
            mat: 'gold',
          });
          // naga finial at the eave end, curling outward
          for (const p of this.nagaFinial(0.9 + 0.2 * (tiers - t))) {
            at(p.geo, (sx * w) / 2, y + 0.55 * (1 - t * 0.3), z, sx > 0 ? 0 : Math.PI);
            parts.push(p);
          }
        }
        // ridge horn at the apex
        const horn = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0, 0.5, sz * 0.25),
          new THREE.Vector3(0, 0.9, sz * 0.7),
        ]);
        parts.push({ geo: at(taperedTube(horn, 0.1, 0.02, 8, 6), 0, y + r + 0.35, z), mat: 'gold' });
      }
      y += r * 0.55;
      w *= 0.62;
      l *= 0.8;
      r *= 0.85;
    }
    // ridge spire
    parts.push({ geo: at(cylGeo(0.02, 0.16, 1.6, 8, 'gold'), 0, y + r * 0.6 + 0.8, 0), mat: 'gold' });
    return parts;
  }

  /** Open wooden pavilion (sala) with four lacquer pillars and a tiered roof. Centre origin. */
  pavilion(): Part[] {
    const parts: Part[] = [];
    parts.push({ geo: at(boxGeo(4.6, 0.35, 3.6, 'laterite'), 0, 0.175, 0), mat: 'laterite' });
    parts.push({ geo: at(boxGeo(3.8, 0.1, 2.8, 'wood'), 0, 0.4, 0), mat: 'wood' });
    for (const [x, z] of [
      [1.9, 1.4],
      [-1.9, 1.4],
      [1.9, -1.4],
      [-1.9, -1.4],
    ] as const) {
      for (const p of this.pillar(2.8, 0.13)) parts.push({ geo: at(p.geo, x, 0.35, z), mat: p.mat });
    }
    for (const p of this.tieredRoof(5.4, 4.6, 1.8, 2)) parts.push({ geo: at(p.geo, 0, 3.15, 0, Math.PI / 2), mat: p.mat });
    return parts;
  }

  /** Enclosure wall segment centred at origin, running along X. */
  wall(length: number, height: number, thick: number, mat: MatKey = 'laterite'): Part[] {
    return [
      { geo: at(boxGeo(length, height, thick, mat), 0, height / 2, 0), mat },
      { geo: at(boxGeo(length, 0.18, thick + 0.16, 'stone'), 0, height + 0.09, 0), mat: 'stone' },
    ];
  }

  /** Gateway frame (posts + lintel + small tiered roof) for an opening of width `w` along X. */
  gateway(w: number): Part[] {
    const parts: Part[] = [];
    for (const sx of [-1, 1]) {
      for (const p of this.pillar(3.1, 0.22)) parts.push({ geo: at(p.geo, sx * (w / 2 + 0.25), 0, 0), mat: p.mat });
    }
    parts.push({ geo: at(boxGeo(w + 1.2, 0.35, 0.7, 'lacquer'), 0, 3.25, 0), mat: 'lacquer' });
    parts.push({ geo: at(boxGeo(w + 1.0, 0.1, 0.75, 'gold'), 0, 3.05, 0), mat: 'gold' });
    for (const p of this.tieredRoof(w + 2.2, 2.0, 1.2, 2)) parts.push({ geo: at(p.geo, 0, 3.45, 0, Math.PI / 2), mat: p.mat });
    return parts;
  }

  /**
   * Main Vihara (local origin = platform centre at ground). Laterite terrace (y=0.4) spanning
   * z −8.5…9.5; walls x=±5, z=−7…7.5 with a front door; front stairs flanked by 7-headed Naga
   * balustrades; steep pitched gable roof (no upturned eaves) with Chofa horns at the peaks.
   * The seated Buddha is built separately (seatedBuddha) at (0, 0.4, −5).
   */
  vihara(): Part[] {
    const parts: Part[] = [];
    const P = 0.4;
    // laterite terrace with moulded edge
    parts.push({ geo: at(boxGeo(13, P, 18, 'laterite'), 0, P / 2, 0.5), mat: 'laterite' });
    parts.push({ geo: at(boxGeo(13.4, 0.12, 18.4, 'stone'), 0, P - 0.02, 0.5), mat: 'stone' });
    // front steps
    for (let i = 0; i < 3; i++) {
      const h = P * ((3 - i) / 3);
      parts.push({ geo: at(boxGeo(4.2, h, 0.42, 'stone'), 0, h / 2, 9.7 + i * 0.4), mat: 'stone' });
    }
    // 7-headed Naga balustrades (បង្កាន់ដៃនាគ) flanking the stairs
    for (const sx of [-1, 1]) for (const p of this.nagaBalustrade()) parts.push({ geo: at(p.geo, sx * 2.3, 0, 0), mat: p.mat });
    // walls (plaster with lacquer base band)
    const H = 4.4;
    const wallT = 0.3;
    const sideLen = 14.5;
    const sideZ = 0.25;
    for (const sx of [-1, 1]) {
      parts.push({ geo: at(boxGeo(wallT, H, sideLen, 'plaster'), sx * 5, P + H / 2, sideZ), mat: 'plaster' });
      parts.push({ geo: at(boxGeo(wallT + 0.06, 0.6, sideLen, 'lacquer'), sx * 5, P + 0.3, sideZ), mat: 'lacquer' });
      parts.push({ geo: at(boxGeo(wallT + 0.08, 0.12, sideLen, 'gold'), sx * 5, P + 0.66, sideZ), mat: 'gold' });
      for (const wz of [-4.4, -0.6, 3.2]) {
        parts.push({ geo: at(boxGeo(wallT + 0.1, 1.4, 1.1, 'darkWood'), sx * 5, P + 2.3, wz), mat: 'darkWood' });
        parts.push({ geo: at(boxGeo(wallT + 0.14, 0.1, 1.3, 'gold'), sx * 5, P + 3.05, wz), mat: 'gold' });
      }
    }
    parts.push({ geo: at(boxGeo(10.3, H, wallT, 'plaster'), 0, P + H / 2, -7), mat: 'plaster' });
    parts.push({ geo: at(boxGeo(10.3, 0.6, wallT + 0.06, 'lacquer'), 0, P + 0.3, -7), mat: 'lacquer' });
    // front wall with door opening (x −1.4…1.4)
    for (const sx of [-1, 1]) {
      parts.push({ geo: at(boxGeo(3.6, H, wallT, 'plaster'), sx * 3.2, P + H / 2, 7.5), mat: 'plaster' });
      parts.push({ geo: at(boxGeo(3.6, 0.6, wallT + 0.06, 'lacquer'), sx * 3.2, P + 0.3, 7.5), mat: 'lacquer' });
    }
    parts.push({ geo: at(boxGeo(2.8, 1.2, wallT, 'plaster'), 0, P + H - 0.6, 7.5), mat: 'plaster' });
    parts.push({ geo: at(boxGeo(3.2, 0.25, wallT + 0.2, 'gold'), 0, P + 3.1, 7.5), mat: 'gold' });
    for (const sx of [-1, 1]) parts.push({ geo: at(boxGeo(0.2, 3.0, wallT + 0.2, 'lacquer'), sx * 1.5, P + 1.5, 7.5), mat: 'lacquer' });
    // interior floor & ceiling beam
    parts.push({ geo: at(boxGeo(9.7, 0.05, 14.2, 'wood'), 0, P + 0.025, sideZ), mat: 'wood' });
    parts.push({ geo: at(boxGeo(9.8, 0.2, 14.4, 'darkWood'), 0, P + H, sideZ), mat: 'darkWood' });
    // crimson-and-gold lacquered columns
    for (const z of [-7.6, -4.6, -1.6, 1.4, 4.4, 6.8, 9.0]) {
      for (const sx of [-1, 1]) {
        for (const p of this.pillar(H + 0.2, 0.17)) parts.push({ geo: at(p.geo, sx * 6.1, P, z), mat: p.mat });
      }
    }
    for (const x of [-3.6, -1.8, 1.8, 3.6]) {
      for (const p of this.pillar(H + 0.2, 0.17)) parts.push({ geo: at(p.geo, x, P, 9.0), mat: p.mat });
    }
    // steep pitched roof, carved pediments, Chofa
    for (const p of this.tieredRoof(13.6, 19.4, 3.8, 3)) parts.push({ geo: at(p.geo, 0, P + H + 0.2, 0.7), mat: p.mat });
    // candle cluster before the Buddha (soft altar light)
    for (let i = 0; i < 5; i++) {
      const x = -0.8 + i * 0.4;
      parts.push({ geo: at(cylGeo(0.03, 0.035, 0.18 + (i % 2) * 0.08, 8, 'wax'), x, P + 1.35, -3.45), mat: 'wax' });
    }
    return parts;
  }

  /**
   * Seven-headed Naga balustrade along one side of the front stairs: the serpent body runs down
   * from the terrace and rears up at the foot of the stairs into a fan of seven hooded heads.
   */
  nagaBalustrade(): Part[] {
    const parts: Part[] = [];
    const body = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.95, 8.4),
      new THREE.Vector3(0, 0.82, 9.6),
      new THREE.Vector3(0, 0.62, 10.6),
      new THREE.Vector3(0, 0.66, 11.15),
    ]);
    parts.push({ geo: taperedTube(body, 0.13, 0.15, 18, 8), mat: 'stone' });
    // scale ridge along the back (gilded)
    parts.push({ geo: taperedTube(body, 0.05, 0.05, 18, 5).translate(0, 0.12, 0), mat: 'gold' });
    // plinth under the hood
    parts.push({ geo: at(boxGeo(0.55, 0.5, 0.5, 'laterite'), 0, 0.25, 11.25), mat: 'laterite' });
    // fan-shaped hood plate behind the heads
    const hood = new THREE.CircleGeometry(0.62, 18, Math.PI * 0.12, Math.PI * 0.76);
    parts.push({ geo: at(hood, 0, 0.62, 11.24), mat: 'stone' });
    parts.push({ geo: at(new THREE.TorusGeometry(0.62, 0.025, 5, 18, Math.PI * 0.76), 0, 0.62, 11.25, 0, 0, Math.PI * 0.12), mat: 'gold' });
    // seven heads, the central one tallest, facing outward (+z)
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * 0.18 + (i / 6) * Math.PI * 0.64;
      const r = i === 3 ? 0.5 : 0.44;
      const x = Math.cos(a) * r;
      const y = 0.62 + Math.sin(a) * r;
      parts.push({ geo: at(new THREE.SphereGeometry(0.075, 8, 6), x, y, 11.32, 0, 0, 0, [0.85, 1, 1.3]), mat: 'stone' });
      parts.push({ geo: at(new THREE.ConeGeometry(0.045, 0.11, 6), x, y - 0.015, 11.43, 0, Math.PI / 2, 0), mat: 'stone' });
      parts.push({ geo: at(new THREE.SphereGeometry(0.02, 5, 4), x, y + 0.06, 11.33), mat: 'gold' });
    }
    return parts;
  }

  /**
   * Seated Buddha (ព្រះពុទ្ធបដិមា) on a gilded lotus throne (បល្ល័ង្កផ្កាឈូក) in Maravijaya
   * (ផ្ចាញ់មារ): right hand over the right knee, fingers pointing down to touch the earth; left
   * palm up in the lap. Crossed legs, robe over the left shoulder, serene face, elongated
   * earlobes, curled hair, Ushnisha and Ketumala flame finial. Local origin at the terrace floor;
   * faces +z (the entrance). A place of calm: never animated, never touched by the spirit.
   */
  seatedBuddha(): Part[] {
    const parts: Part[] = [];
    const B: MatKey = 'buddhaBronze';
    // stepped lacquer & gold base
    parts.push({ geo: at(boxGeo(2.6, 0.35, 2.0, 'lacquer'), 0, 0.175, 0), mat: 'lacquer' });
    parts.push({ geo: at(boxGeo(2.7, 0.08, 2.1, 'gold'), 0, 0.39, 0), mat: 'gold' });
    parts.push({ geo: at(boxGeo(2.2, 0.3, 1.7, 'lacquer'), 0, 0.58, 0), mat: 'lacquer' });
    // lotus throne: inverted lower petals, upright upper petals
    const throneY = 0.73;
    const petal = (rad: number, y: number, tilt: number, n: number, size: number, phase: number) => {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + phase;
        const g = new THREE.SphereGeometry(size, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2);
        // broad, gently pointed lotus petal
        g.scale(1.0, 1.35, 0.32);
        parts.push({ geo: at(g, Math.sin(a) * rad, y, Math.cos(a) * rad * 0.8, a, tilt), mat: 'gold' });
      }
    };
    parts.push({ geo: at(cylGeo(0.95, 1.0, 0.14, 24, 'gold'), 0, throneY + 0.07, 0, 0, 0, 0, [1, 1, 0.8]), mat: 'gold' });
    petal(0.98, throneY + 0.02, Math.PI * 0.85, 18, 0.16, 0);
    petal(1.0, throneY + 0.14, 0.35, 18, 0.18, Math.PI / 18);
    petal(0.86, throneY + 0.18, 0.2, 14, 0.16, 0);
    const seat = throneY + 0.26;
    parts.push({ geo: at(cylGeo(0.9, 0.92, 0.06, 24, 'gold'), 0, seat - 0.02, 0, 0, 0, 0, [1, 1, 0.8]), mat: 'gold' });
    // crossed legs: two folded shins forming a wide base, right foot sole-up on the left thigh
    parts.push({ geo: at(new THREE.CapsuleGeometry(0.17, 0.62, 6, 12), -0.05, seat + 0.17, 0.18, 0.1, 0, Math.PI / 2 + 0.12), mat: B });
    parts.push({ geo: at(new THREE.CapsuleGeometry(0.16, 0.6, 6, 12), 0.04, seat + 0.27, 0.12, -0.15, 0, Math.PI / 2 - 0.1), mat: B });
    parts.push({ geo: at(new THREE.SphereGeometry(0.1, 10, 8), 0.3, seat + 0.36, 0.22, 0, 0, 0, [1.2, 0.5, 0.9]), mat: B });
    // lap and robe hem fan
    parts.push({ geo: at(new THREE.SphereGeometry(0.42, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), 0, seat + 0.12, 0.02, 0, 0, 0, [1.25, 0.6, 0.85]), mat: B });
    // torso: slim waist, broad chest and shoulders
    const torso = lathe(
      [
        [0, 0],
        [0.3, 0],
        [0.27, 0.22],
        [0.3, 0.45],
        [0.36, 0.62],
        [0.4, 0.72],
        [0.2, 0.8],
        [0, 0.81],
      ],
      18,
      B,
    );
    parts.push({ geo: at(torso, 0, seat + 0.32, -0.08, 0, 0, 0, [1, 1, 0.7]), mat: B });
    // robe (sanghati) across the left shoulder, flap falling over the chest
    parts.push({ geo: at(boxGeo(0.16, 0.85, 0.05, B), 0.12, seat + 0.72, 0.1, 0.05, 0, -0.42), mat: B });
    parts.push({ geo: at(boxGeo(0.12, 0.42, 0.04, B), 0.2, seat + 0.55, 0.14, 0.05, 0, 0.05), mat: B });
    // arms
    const shoulderY = seat + 1.02;
    // right: down to the right knee, fingers to the earth
    const rArm = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.38, shoulderY, -0.08),
      new THREE.Vector3(-0.46, shoulderY - 0.38, 0.02),
      new THREE.Vector3(-0.42, seat + 0.42, 0.22),
      new THREE.Vector3(-0.38, seat + 0.24, 0.34),
    ]);
    parts.push({ geo: taperedTube(rArm, 0.08, 0.05, 14, 8), mat: B });
    parts.push({ geo: at(new THREE.SphereGeometry(0.065, 10, 8), -0.37, seat + 0.18, 0.37, 0, 0, 0, [0.7, 1.4, 0.55]), mat: B });
    for (let f = 0; f < 4; f++) parts.push({ geo: at(cylGeo(0.012, 0.014, 0.12, 5, B), -0.4 + f * 0.022, seat + 0.07, 0.38), mat: B });
    // left: forearm across the lap, palm up
    const lArm = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.38, shoulderY, -0.08),
      new THREE.Vector3(0.44, shoulderY - 0.4, 0.0),
      new THREE.Vector3(0.3, seat + 0.36, 0.2),
      new THREE.Vector3(0.05, seat + 0.33, 0.26),
    ]);
    parts.push({ geo: taperedTube(lArm, 0.08, 0.05, 14, 8), mat: B });
    parts.push({ geo: at(new THREE.SphereGeometry(0.08, 10, 8), 0.0, seat + 0.33, 0.27, 0, 0, 0, [1.3, 0.35, 0.9]), mat: B });
    // neck with three beauty folds
    for (let i = 0; i < 3; i++) parts.push({ geo: at(new THREE.TorusGeometry(0.09, 0.012, 5, 14), 0, shoulderY + 0.04 + i * 0.045, -0.06, 0, Math.PI / 2, 0), mat: B });
    parts.push({ geo: at(cylGeo(0.085, 0.095, 0.16, 12, B), 0, shoulderY + 0.08, -0.06), mat: B });
    // head: serene oval face
    const headY = shoulderY + 0.33;
    parts.push({ geo: at(new THREE.SphereGeometry(0.175, 18, 14), 0, headY, -0.05, 0, 0, 0, [0.88, 1.12, 0.92]), mat: B });
    parts.push({ geo: at(new THREE.ConeGeometry(0.03, 0.09, 8), 0, headY - 0.02, 0.115, 0.35), mat: B });
    // downcast eyelids, brow ridge, soft smile
    for (const sx of [-1, 1]) {
      parts.push({ geo: at(new THREE.CapsuleGeometry(0.012, 0.05, 3, 6), sx * 0.055, headY + 0.03, 0.105, 0, 0, Math.PI / 2 + sx * 0.12), mat: B });
      parts.push({ geo: at(new THREE.CapsuleGeometry(0.009, 0.08, 3, 6), sx * 0.06, headY + 0.075, 0.1, 0, 0, Math.PI / 2 - sx * 0.25), mat: B });
      // elongated earlobes
      parts.push({ geo: at(new THREE.CapsuleGeometry(0.03, 0.2, 4, 8), sx * 0.165, headY - 0.06, -0.05), mat: B });
    }
    parts.push({ geo: at(new THREE.CapsuleGeometry(0.01, 0.06, 3, 6), 0, headY - 0.085, 0.11, 0, 0, Math.PI / 2), mat: B });
    // snail-shell hair curls over the crown
    for (let i = 0; i < 54; i++) {
      const phi = Math.acos(1 - (i / 54) * 0.95);
      const th = i * 2.399963;
      const r = 0.168;
      const x = Math.sin(phi) * Math.cos(th) * r * 0.9;
      const z = Math.sin(phi) * Math.sin(th) * r * 0.94 - 0.05;
      const y = headY + 0.03 + Math.cos(phi) * r * 1.1;
      if (z > 0.06 && y < headY + 0.12) continue; // keep the forehead clear
      parts.push({ geo: at(new THREE.IcosahedronGeometry(0.022, 0), x, y, z), mat: B });
    }
    // Ushnisha and Ketumala flame finial
    parts.push({ geo: at(new THREE.SphereGeometry(0.085, 12, 8), 0, headY + 0.22, -0.06), mat: B });
    const flame = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, headY + 0.27, -0.06),
      new THREE.Vector3(0.02, headY + 0.38, -0.06),
      new THREE.Vector3(-0.015, headY + 0.48, -0.06),
      new THREE.Vector3(0.0, headY + 0.6, -0.06),
    ]);
    parts.push({ geo: taperedTube(flame, 0.05, 0.004, 10, 8), mat: 'gold' });
    // halo-like aureole panel behind (lacquer with gold rim)
    parts.push({ geo: at(lathe([[0, 0], [0.9, 0], [1.0, 0.5], [0.95, 1.2], [0.7, 1.9], [0.3, 2.3], [0, 2.4]], 18, 'lacquer'), 0, seat - 0.05, -0.62, 0, 0, 0, [1, 1, 0.05]), mat: 'lacquer' });
    return parts;
  }

  /** A broken stupa: cracked plinth, half a bell, the spire fallen in pieces beside it. */
  brokenStupa(): Part[] {
    const parts: Part[] = [];
    parts.push({ geo: at(boxGeo(2.1, 0.45, 2.1, 'stone'), 0, 0.225, 0, 0.05), mat: 'stone' });
    parts.push({ geo: at(boxGeo(1.7, 0.35, 1.7, 'stone'), 0.05, 0.6, 0, 0.1, 0, 0.04), mat: 'stone' });
    parts.push({ geo: lathe([[0, 0.77], [0.66, 0.77], [0.74, 0.95], [0.78, 1.3], [0.6, 1.45], [0, 1.45]], 14, 'plaster'), mat: 'plaster' });
    parts.push({ geo: at(lathe([[0, 0], [0.3, 0], [0.26, 0.5], [0.12, 1.1], [0, 1.2]], 10, 'plaster'), 1.4, 0.2, 0.6, 0.3, Math.PI / 2 - 0.1, 0), mat: 'plaster' });
    parts.push({ geo: at(boxGeo(0.45, 0.3, 0.4, 'stone'), -1.25, 0.15, 0.7, 0.6, 0.2, 0.3), mat: 'stone' });
    parts.push({ geo: at(boxGeo(0.3, 0.22, 0.35, 'plaster'), 0.9, 0.11, -1.2, 1.1), mat: 'plaster' });
    return parts;
  }

  /** Small seated stone guardian lion (សិង្ហ). Dynamic so hallucinations can turn its head. */
  guardianLion(): THREE.Group {
    const g = new THREE.Group();
    g.add(
      this.mesh(
        [
          { geo: at(boxGeo(0.7, 0.3, 0.7, 'stone'), 0, 0.15, 0), mat: 'stone' },
          { geo: at(new THREE.SphereGeometry(0.28, 10, 8), 0, 0.55, -0.05, 0, 0, 0, [0.9, 1.0, 1.2]), mat: 'stone' },
          { geo: at(cylGeo(0.07, 0.08, 0.35, 6, 'stone'), 0.15, 0.45, 0.2), mat: 'stone' },
          { geo: at(cylGeo(0.07, 0.08, 0.35, 6, 'stone'), -0.15, 0.45, 0.2), mat: 'stone' },
        ],
        true,
      ),
    );
    const head = new THREE.Group();
    head.name = 'head';
    head.position.set(0, 0.88, 0.08);
    head.add(
      this.mesh(
        [
          { geo: at(new THREE.SphereGeometry(0.22, 12, 10), 0, 0, 0, 0, 0, 0, [1.15, 1, 1]), mat: 'stone' },
          { geo: at(new THREE.SphereGeometry(0.1, 8, 6), 0, -0.03, 0.18, 0, 0, 0, [1.2, 0.8, 0.9]), mat: 'stone' },
          { geo: at(new THREE.SphereGeometry(0.035, 6, 5), 0.08, 0.06, 0.17), mat: 'void' },
          { geo: at(new THREE.SphereGeometry(0.035, 6, 5), -0.08, 0.06, 0.17), mat: 'void' },
        ],
        true,
      ),
    );
    g.add(head);
    return g;
  }

  /** The Old Monk's sacred rosary (ខ្សែផ្គាំ) lying on a stone. */
  rosary(): THREE.Group {
    const g = new THREE.Group();
    const parts: Part[] = [{ geo: at(boxGeo(0.4, 0.12, 0.3, 'stone'), 0, -0.06, 0), mat: 'stone' }];
    for (let i = 0; i < 27; i++) {
      const a = (i / 27) * Math.PI * 2;
      parts.push({ geo: at(new THREE.SphereGeometry(0.016, 6, 5), Math.cos(a) * 0.1, 0.012, Math.sin(a) * 0.07), mat: 'darkWood' });
    }
    parts.push({ geo: at(new THREE.SphereGeometry(0.028, 8, 6), 0.12, 0.015, 0.0), mat: 'saffron' });
    g.add(this.mesh(parts, false, true));
    const glow = this.glowSprite(0xffc070, 0.5, 0.3);
    glow.position.y = 0.1;
    g.add(glow);
    return g;
  }

  /** Cursed silver coin (ប្រាក់ដួង), standing on edge in the mud. */
  silverCoin(): THREE.Group {
    const g = new THREE.Group();
    const mat = this.own(new THREE.MeshStandardMaterial({ color: 0xd8dde4, metalness: 0.9, roughness: 0.25, emissive: 0x20242a }));
    const coin = new THREE.Mesh(this.ownGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.008, 16)), mat);
    coin.rotation.set(Math.PI / 2, 0, 0.3);
    coin.position.y = 0.06;
    g.add(coin);
    const glint = this.glowSprite(0xc8e0ff, 0.25, 0.35);
    glint.position.y = 0.07;
    g.add(glint);
    return g;
  }

  /** A sacred incense stick bundle (ward fuel) in a small clay holder. */
  incenseStick(): THREE.Group {
    const g = new THREE.Group();
    g.add(
      this.mesh(
        [
          { geo: at(cylGeo(0.035, 0.045, 0.06, 8, 'ceramic'), 0, 0.03, 0), mat: 'ceramic' },
          { geo: at(cylGeo(0.006, 0.006, 0.34, 4, 'redCloth'), 0, 0.2, 0, 0, 0.05, 0), mat: 'redCloth' },
          { geo: at(cylGeo(0.006, 0.006, 0.32, 4, 'redCloth'), 0.012, 0.19, 0, 0, -0.08, 0.05), mat: 'redCloth' },
        ],
        false,
        true,
      ),
    );
    const ember = this.glowSprite(0xff8a3a, 0.14, 0.8);
    ember.position.y = 0.37;
    g.add(ember);
    return g;
  }

  /** Banishment altar block (local origin at platform level). Top at y=0.9. */
  altar(): Part[] {
    return [
      { geo: at(boxGeo(2.6, 0.25, 1.5, 'laterite'), 0, 0.125, 0), mat: 'laterite' },
      { geo: at(boxGeo(2.3, 0.55, 1.2, 'lacquer'), 0, 0.525, 0), mat: 'lacquer' },
      { geo: at(boxGeo(2.4, 0.1, 1.3, 'gold'), 0, 0.85, 0), mat: 'gold' },
      { geo: at(boxGeo(2.2, 0.05, 1.1, 'yantra'), 0, 0.92, 0), mat: 'yantra' },
    ];
  }

  /** Candle stand (sacred candle sits on top at y=1.05). */
  candleStand(): Part[] {
    return [
      { geo: at(cylGeo(0.22, 0.28, 0.12, 10, 'bronze'), 0, 0.06, 0), mat: 'bronze' },
      { geo: at(cylGeo(0.05, 0.06, 0.9, 8, 'bronze'), 0, 0.55, 0), mat: 'bronze' },
      { geo: at(cylGeo(0.16, 0.08, 0.1, 10, 'bronze'), 0, 1.0, 0), mat: 'bronze' },
    ];
  }

  /** Stilt Kuti hut. Origin = hut centre on the ground. Door gap centred on the -Z wall. */
  kuti(w: number, d: number, floorY: number, roofMat: MatKey = 'roof', sag = 0): Part[] {
    const parts: Part[] = [];
    const H = 2.5;
    const T = 0.14;
    for (const [x, z] of [
      [-w / 2 + 0.2, -d / 2 + 0.2],
      [w / 2 - 0.2, -d / 2 + 0.2],
      [-w / 2 + 0.2, d / 2 - 0.2],
      [w / 2 - 0.2, d / 2 - 0.2],
      [0, -d / 2 + 0.2],
      [0, d / 2 - 0.2],
    ] as const) {
      parts.push({ geo: at(cylGeo(0.12, 0.14, floorY, 6, 'darkWood'), x, floorY / 2, z), mat: 'darkWood' });
      parts.push({ geo: at(boxGeo(0.34, 0.12, 0.34, 'stone'), x, 0.06, z), mat: 'stone' });
    }
    parts.push({ geo: at(boxGeo(w, 0.12, d, 'wood'), 0, floorY - 0.06, 0), mat: 'wood' });
    // walls (plank) — back, left, right full; front split around a 1.4 m door
    parts.push({ geo: at(boxGeo(w, H, T, 'wood'), 0, floorY + H / 2, d / 2 - T / 2), mat: 'wood' });
    for (const sx of [-1, 1]) {
      parts.push({ geo: at(boxGeo(T, H, d, 'wood'), sx * (w / 2 - T / 2), floorY + H / 2, 0), mat: 'wood' });
      // window shutters (woven bamboo panels)
      parts.push({ geo: at(boxGeo(T + 0.04, 0.8, 1.2, 'woven'), sx * (w / 2 - T / 2), floorY + 1.5, 0), mat: 'woven' });
    }
    const side = (w - 1.4) / 2;
    for (const sx of [-1, 1]) {
      parts.push({ geo: at(boxGeo(side, H, T, 'wood'), sx * (0.7 + side / 2), floorY + H / 2, -d / 2 + T / 2), mat: 'wood' });
    }
    parts.push({ geo: at(boxGeo(1.4, 0.5, T, 'wood'), 0, floorY + H - 0.25, -d / 2 + T / 2), mat: 'wood' });
    // roof (rotated so the ridge runs along x)
    // roof (ridge along x); a sagging roof dips toward one side
    for (const p of this.tieredRoof(d + 1.6, w + 1.4, 1.7, 1, roofMat)) parts.push({ geo: at(p.geo, 0, floorY + H - Math.abs(sag) * 0.3, 0, Math.PI / 2, 0, sag), mat: p.mat });
    return parts;
  }

  /** Simple low wooden table (top at y=h). */
  table(w: number, d: number, h: number): Part[] {
    const parts: Part[] = [{ geo: at(boxGeo(w, 0.06, d, 'wood'), 0, h - 0.03, 0), mat: 'wood' }];
    for (const [x, z] of [
      [w / 2 - 0.06, d / 2 - 0.06],
      [-w / 2 + 0.06, d / 2 - 0.06],
      [w / 2 - 0.06, -d / 2 + 0.06],
      [-w / 2 + 0.06, -d / 2 + 0.06],
    ] as const) {
      parts.push({ geo: at(boxGeo(0.06, h - 0.06, 0.06, 'darkWood'), x, (h - 0.06) / 2, z), mat: 'darkWood' });
    }
    return parts;
  }

  /** Wooden wardrobe (hiding spot) — slatted doors face -Z local. */
  wardrobe(): Part[] {
    const parts: Part[] = [
      { geo: at(boxGeo(1.1, 2.0, 0.08, 'darkWood'), 0, 1.0, 0.31), mat: 'darkWood' },
      { geo: at(boxGeo(0.08, 2.0, 0.7, 'darkWood'), 0.51, 1.0, 0), mat: 'darkWood' },
      { geo: at(boxGeo(0.08, 2.0, 0.7, 'darkWood'), -0.51, 1.0, 0), mat: 'darkWood' },
      { geo: at(boxGeo(1.1, 0.08, 0.7, 'darkWood'), 0, 2.0, 0), mat: 'darkWood' },
      { geo: at(boxGeo(1.1, 0.08, 0.7, 'darkWood'), 0, 0.04, 0), mat: 'darkWood' },
    ];
    for (let i = 0; i < 9; i++) {
      parts.push({ geo: at(boxGeo(0.94, 0.1, 0.04, 'wood'), 0, 0.2 + i * 0.2, -0.32), mat: 'wood' });
    }
    parts.push({ geo: at(boxGeo(0.04, 1.9, 0.05, 'darkWood'), 0, 1.0, -0.33), mat: 'darkWood' });
    return parts;
  }

  /** Small spirit house (ខ្ទមអ្នកតា) on a post. */
  spiritHouse(): Part[] {
    const parts: Part[] = [
      { geo: at(cylGeo(0.07, 0.09, 1.2, 6, 'darkWood'), 0, 0.6, 0), mat: 'darkWood' },
      { geo: at(boxGeo(0.8, 0.06, 0.7, 'wood'), 0, 1.22, 0), mat: 'wood' },
      { geo: at(boxGeo(0.5, 0.45, 0.45, 'lacquer'), 0, 1.48, 0), mat: 'lacquer' },
    ];
    for (const p of this.tieredRoof(0.8, 0.8, 0.4, 2)) parts.push({ geo: at(p.geo, 0, 1.7, 0), mat: p.mat });
    return parts;
  }

  /** Pedestal for relics. Top at y=h. */
  pedestal(h: number): Part[] {
    return [
      { geo: at(boxGeo(0.9, 0.2, 0.9, 'stone'), 0, 0.1, 0), mat: 'stone' },
      { geo: at(boxGeo(0.6, h - 0.35, 0.6, 'laterite'), 0, 0.2 + (h - 0.35) / 2, 0), mat: 'laterite' },
      { geo: at(boxGeo(0.8, 0.15, 0.8, 'stone'), 0, h - 0.075, 0), mat: 'stone' },
    ];
  }

  /** Big tree silhouette (landmark): trunk + clustered canopy. */
  tree(): Part[] {
    const parts: Part[] = [];
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.3, 2.5, 0.1),
      new THREE.Vector3(-0.2, 5, 0.3),
      new THREE.Vector3(0.1, 7, 0),
    ]);
    parts.push({ geo: taperedTube(curve, 0.7, 0.25, 10, 8), mat: 'darkWood' });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const br = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 4.5 + i * 0.4, 0),
        new THREE.Vector3(Math.cos(a) * 1.6, 5.6 + i * 0.3, Math.sin(a) * 1.6),
        new THREE.Vector3(Math.cos(a) * 3.2, 6.4, Math.sin(a) * 3.2),
      ]);
      parts.push({ geo: taperedTube(br, 0.25, 0.06, 6, 5), mat: 'darkWood' });
    }
    return parts;
  }

  // =============================================================================================
  // "Beautiful Horror" set dressing builders (all local space; MapBuilder places & batches them)
  // =============================================================================================

  /**
   * Giant banyan / bodhi tree (ដើមពោធិ៍): fluted strangler trunk with buttress fins, seven great
   * limbs, curtains of aerial roots (some thickened into prop roots that reach the ground),
   * sacred cloth bands. Returns static parts plus anchor points for leaves, ribbons, lamps, swing.
   */
  banyan(rnd: () => number): {
    parts: Part[];
    canopy: THREE.Matrix4[];
    ribbons: Record<'whiteCloth' | 'saffron' | 'redCloth', THREE.BufferGeometry[]>;
    propRoots: { x: number; z: number }[];
    lamps: THREE.Vector3[];
    swing: THREE.Vector3;
  } {
    const parts: Part[] = [];
    // trunk: lathe with flutes and a flared base
    const prof: [number, number][] = [
      [0, -0.1],
      [1.75, -0.1],
      [1.45, 0.25],
      [1.12, 0.8],
      [1.0, 1.8],
      [0.98, 3.2],
      [0.9, 4.6],
      [0.75, 5.6],
      [0, 5.7],
    ];
    const trunk = lathe(prof, 28, 'darkWood');
    {
      const p = trunk.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        const a = Math.atan2(p.getZ(i), p.getX(i));
        const flute = 1 + (0.18 + Math.max(0, 1.5 - y) * 0.12) * Math.sin(a * 6 + y * 0.9) + 0.06 * Math.sin(a * 13 - y * 2.1);
        p.setX(i, p.getX(i) * flute);
        p.setZ(i, p.getZ(i) * flute);
      }
      trunk.computeVertexNormals();
    }
    parts.push({ geo: trunk, mat: 'darkWood' });
    // buttress fins
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + 0.3;
      const fin = new THREE.BoxGeometry(2.2, 1.2, 0.22, 6, 3, 1);
      const p = fin.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < p.count; v++) {
        const x = p.getX(v) + 1.1; // 0 (trunk) … 2.2 (tip)
        const y = p.getY(v) + 0.6;
        const top = 1.2 * Math.pow(Math.max(0, 1 - x / 2.2), 1.6);
        p.setX(v, x);
        p.setY(v, Math.min(y, top + 0.02) - 0.05);
        p.setZ(v, p.getZ(v) * (1 - x / 3.2));
      }
      fin.computeVertexNormals();
      scaleUV(fin, 1.2, 0.6);
      parts.push({ geo: at(fin, Math.cos(a) * 0.8, 0, Math.sin(a) * 0.8, -a), mat: 'darkWood' });
    }
    // limbs
    const canopy: THREE.Matrix4[] = [];
    const ribbons: Record<'whiteCloth' | 'saffron' | 'redCloth', THREE.BufferGeometry[]> = { whiteCloth: [], saffron: [], redCloth: [] };
    const propRoots: { x: number; z: number }[] = [];
    const lamps: THREE.Vector3[] = [];
    let swing = new THREE.Vector3(-3, 5.2, -2);
    const tmpQ = new THREE.Quaternion();
    const tmpE = new THREE.Euler();
    const pt = new THREE.Vector3();
    const limbCount = 7;
    for (let i = 0; i < limbCount; i++) {
      const a = (i / limbCount) * Math.PI * 2 + rnd() * 0.4;
      const reach = 6 + rnd() * 1.8;
      const y0 = 4.2 + rnd() * 1.2;
      const limb = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, y0, 0),
        new THREE.Vector3(Math.cos(a) * reach * 0.35, y0 + 1.4, Math.sin(a) * reach * 0.35),
        new THREE.Vector3(Math.cos(a) * reach * 0.7, y0 + 2.4 + rnd(), Math.sin(a) * reach * 0.7),
        new THREE.Vector3(Math.cos(a) * reach, y0 + 2.1 + rnd() * 1.2, Math.sin(a) * reach),
      ]);
      parts.push({ geo: taperedTube(limb, 0.5, 0.12, 14, 7), mat: 'darkWood' });
      // two sub-branches
      for (let b = 0; b < 2; b++) {
        limb.getPointAt(0.55 + b * 0.2, pt);
        const ba = a + (b === 0 ? 0.7 : -0.6);
        const sub = new THREE.CatmullRomCurve3([
          pt.clone(),
          pt.clone().add(new THREE.Vector3(Math.cos(ba) * 1.2, 0.9, Math.sin(ba) * 1.2)),
          pt.clone().add(new THREE.Vector3(Math.cos(ba) * 2.6, 1.3, Math.sin(ba) * 2.6)),
        ]);
        parts.push({ geo: taperedTube(sub, 0.16, 0.04, 8, 5), mat: 'darkWood' });
        const end = pt.clone().add(new THREE.Vector3(Math.cos(ba) * 2.6, 1.3, Math.sin(ba) * 2.6));
        for (let k = 0; k < 18; k++) canopy.push(this.leafCard(end, 1.8, rnd, tmpQ, tmpE));
      }
      limb.getPointAt(1, pt);
      for (let k = 0; k < 34; k++) canopy.push(this.leafCard(pt, 2.6, rnd, tmpQ, tmpE));
      limb.getPointAt(0.6, pt);
      for (let k = 0; k < 12; k++) canopy.push(this.leafCard(pt, 1.6, rnd, tmpQ, tmpE));
      // aerial roots dropping from the limb
      for (let r = 0; r < 5; r++) {
        const t = 0.35 + r * 0.14 + rnd() * 0.05;
        limb.getPointAt(t, pt);
        const toGround = r === 1 || (r === 3 && i % 2 === 0);
        const bottom = toGround ? -0.05 : pt.y * (0.25 + rnd() * 0.5);
        const root = new THREE.CatmullRomCurve3([
          pt.clone(),
          new THREE.Vector3(pt.x + (rnd() - 0.5) * 0.3, (pt.y + bottom) / 2, pt.z + (rnd() - 0.5) * 0.3),
          new THREE.Vector3(pt.x + (rnd() - 0.5) * 0.2, bottom, pt.z + (rnd() - 0.5) * 0.2),
        ]);
        parts.push({ geo: taperedTube(root, toGround ? 0.09 : 0.035, toGround ? 0.16 : 0.01, 8, 5), mat: 'darkWood' });
        if (toGround) propRoots.push({ x: pt.x, z: pt.z });
      }
      // ribbons tied to the limb
      for (let r = 0; r < 3; r++) {
        limb.getPointAt(0.25 + r * 0.22, pt);
        const len = 0.7 + rnd() * 1.0;
        const g = new THREE.PlaneGeometry(0.09, len, 1, 6);
        g.translate(0, -len / 2, 0);
        const key = (['whiteCloth', 'saffron', 'redCloth'] as const)[(i + r) % 3]!;
        ribbons[key].push(at(g, pt.x, pt.y - 0.15, pt.z, rnd() * Math.PI));
      }
      // hanging lamps on alternate limbs; the swing hangs from the 3rd limb
      limb.getPointAt(0.5, pt);
      if (i % 2 === 0) lamps.push(new THREE.Vector3(pt.x, pt.y - 1.1, pt.z));
      if (i === 3) {
        limb.getPointAt(0.42, pt);
        swing = pt.clone();
      }
    }
    // sacred cloth bands around the trunk (white, saffron, red) with knotted tails
    const bands: [MatKey, number][] = [
      ['whiteCloth', 1.15],
      ['saffron', 1.38],
      ['redCloth', 1.6],
    ];
    for (const [mat, y] of bands) {
      parts.push({ geo: at(new THREE.TorusGeometry(1.08, 0.045, 6, 36), 0, y, 0, 0, Math.PI / 2, 0, [1.12, 1.12, 0.7]), mat });
      parts.push({ geo: at(boxGeo(0.08, 0.5, 0.02, mat), -1.18, y - 0.25, 0.1, 0, 0, 0.1), mat });
    }
    // dark hollow in the trunk (an item can hide inside)
    parts.push({ geo: at(new THREE.CircleGeometry(0.42, 16), -1.12, 0.62, 0, -Math.PI / 2, 0, 0, [1, 1.45, 1]), mat: 'void' });
    return { parts, canopy, ribbons, propRoots, lamps, swing };
  }

  private leafCard(center: THREE.Vector3, radius: number, rnd: () => number, q: THREE.Quaternion, e: THREE.Euler): THREE.Matrix4 {
    const u = rnd() * Math.PI * 2;
    const v = Math.acos(2 * rnd() - 1);
    const r = radius * Math.cbrt(rnd());
    const pos = new THREE.Vector3(center.x + Math.sin(v) * Math.cos(u) * r, center.y + Math.cos(v) * r * 0.55 - 0.3, center.z + Math.sin(v) * Math.sin(u) * r);
    e.set((rnd() - 0.5) * 0.8, rnd() * Math.PI * 2, (rnd() - 0.5) * 0.8);
    q.setFromEuler(e);
    const s = 1.7 + rnd() * 1.4;
    return new THREE.Matrix4().compose(pos, q, new THREE.Vector3(s, s * 0.9, s));
  }

  /** Offerings at a shrine or tree base: rice bowl, incense pot, marigold garland, baysei cone. */
  offerings(): Part[] {
    const parts: Part[] = [];
    // bowl of fresh white rice
    parts.push({ geo: lathe([[0, 0], [0.07, 0], [0.13, 0.05], [0.14, 0.09], [0, 0.09]], 14, 'ceramic'), mat: 'ceramic' });
    parts.push({ geo: at(new THREE.SphereGeometry(0.115, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.08, 0, 0, 0, 0, [1, 0.7, 1]), mat: 'rice' });
    // incense pot with sticks
    parts.push({ geo: at(cylGeo(0.08, 0.1, 0.12, 10, 'bronze'), 0.32, 0.06, 0.05), mat: 'bronze' });
    for (let i = 0; i < 5; i++) {
      parts.push({ geo: at(cylGeo(0.005, 0.005, 0.36, 4, 'redCloth'), 0.32 + (i - 2) * 0.015, 0.28, 0.05, 0, (i - 2) * 0.06, 0), mat: 'redCloth' });
    }
    // marigold garland
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      parts.push({ geo: at(new THREE.SphereGeometry(0.035, 6, 5), -0.3 + Math.cos(a) * 0.14, 0.03, 0.05 + Math.sin(a) * 0.1), mat: 'marigold' });
    }
    // baysei offering cone of folded leaves, topped with a marigold
    parts.push({ geo: at(new THREE.ConeGeometry(0.08, 0.34, 8), 0.05, 0.17, -0.25), mat: 'palm' });
    parts.push({ geo: at(new THREE.SphereGeometry(0.035, 6, 5), 0.05, 0.36, -0.25), mat: 'marigold' });
    return parts;
  }

  /** Bell tower (ប៉មកណ្តឹង): laterite base, four lacquered posts, small tiered roof. Bell is separate. */
  bellTower(): Part[] {
    const parts: Part[] = [
      { geo: at(boxGeo(2.6, 0.4, 2.6, 'laterite'), 0, 0.2, 0), mat: 'laterite' },
      { geo: at(boxGeo(2.2, 0.08, 2.2, 'stone'), 0, 0.44, 0), mat: 'stone' },
    ];
    for (const [x, z] of [
      [0.9, 0.9],
      [-0.9, 0.9],
      [0.9, -0.9],
      [-0.9, -0.9],
    ] as const) {
      for (const p of this.pillar(3.4, 0.11)) parts.push({ geo: at(p.geo, x, 0.4, z), mat: p.mat });
    }
    parts.push({ geo: at(boxGeo(2.2, 0.16, 0.18, 'darkWood'), 0, 3.55, 0), mat: 'darkWood' });
    for (const p of this.tieredRoof(2.9, 2.9, 1.3, 2)) parts.push({ geo: at(p.geo, 0, 3.8, 0), mat: p.mat });
    return parts;
  }

  /** Bronze temple bell with clapper, origin at the hanging point. */
  bell(): THREE.Group {
    const g = new THREE.Group();
    g.add(
      this.mesh(
        [
          { geo: lathe([[0, -0.02], [0.12, -0.04], [0.2, -0.2], [0.23, -0.52], [0.3, -0.7], [0.28, -0.74], [0, -0.74]], 18, 'bronze'), mat: 'bronze' },
          { geo: at(new THREE.TorusGeometry(0.05, 0.015, 6, 12), 0, 0.02, 0), mat: 'bronze' },
          { geo: at(cylGeo(0.012, 0.012, 0.5, 5, 'rustIron'), 0, -0.4, 0), mat: 'rustIron' },
          { geo: at(new THREE.SphereGeometry(0.045, 8, 6), 0, -0.66, 0), mat: 'rustIron' },
          { geo: at(cylGeo(0.01, 0.01, 1.6, 4, 'whiteCloth'), 0.08, -1.5, 0), mat: 'whiteCloth' },
        ],
        true,
      ),
    );
    return g;
  }

  /** Village spirit shrine (ទីសក្ការៈអ្នកតា): spirit house on a post, a low altar, offerings. */
  spiritShrine(): Part[] {
    const parts: Part[] = [...this.spiritHouse()];
    parts.push({ geo: at(boxGeo(1.0, 0.35, 0.6, 'laterite'), 0, 0.175, 0.65), mat: 'laterite' });
    for (const p of this.offerings()) parts.push({ geo: at(p.geo, 0, 0.35, 0.65, 0, 0, 0, 0.9), mat: p.mat });
    for (let i = 0; i < 3; i++) {
      parts.push({ geo: at(boxGeo(0.1, 0.18, 0.08, 'plaster'), -0.25 + i * 0.25, 1.33, 0.25), mat: 'plaster' });
    }
    parts.push({ geo: at(new THREE.TorusGeometry(0.11, 0.03, 6, 14), 0, 0.98, 0.04, 0, Math.PI / 2), mat: 'marigold' });
    return parts;
  }

  /** Old well (អណ្តូង) with crossbar, rope and a bucket resting on the rim. */
  well(): Part[] {
    return [
      { geo: lathe([[0.95, 0], [1.0, 0], [1.0, 0.85], [0.78, 0.85], [0.78, 0.05], [0, 0.05]], 18, 'stone'), mat: 'stone' },
      { geo: at(new THREE.CircleGeometry(0.78, 18), 0, 0.3, 0, 0, -Math.PI / 2), mat: 'void' },
      { geo: at(cylGeo(0.06, 0.07, 2.0, 6, 'darkWood'), 0.9, 1.0, 0), mat: 'darkWood' },
      { geo: at(cylGeo(0.06, 0.07, 2.0, 6, 'darkWood'), -0.9, 1.0, 0), mat: 'darkWood' },
      { geo: at(cylGeo(0.07, 0.07, 2.0, 8, 'darkWood'), 0, 1.85, 0, 0, 0, Math.PI / 2), mat: 'darkWood' },
      { geo: at(cylGeo(0.012, 0.012, 1.5, 4, 'whiteCloth'), 0.1, 1.1, 0), mat: 'whiteCloth' },
      { geo: at(cylGeo(0.12, 0.1, 0.22, 10, 'wood'), 0.88, 0.97, 0.3, 0, 0, 0.3), mat: 'wood' },
    ];
  }

  /** Lone scarecrow; child `head` turns when nobody is watching. */
  scarecrow(): THREE.Group {
    const g = new THREE.Group();
    g.add(
      this.mesh(
        [
          { geo: at(cylGeo(0.04, 0.05, 2.2, 6, 'darkWood'), 0, 1.1, 0), mat: 'darkWood' },
          { geo: at(cylGeo(0.03, 0.03, 1.5, 6, 'darkWood'), 0, 1.6, 0, 0, 0, Math.PI / 2), mat: 'darkWood' },
          { geo: at(cylGeo(0.2, 0.26, 0.75, 10, 'thatch'), 0, 1.3, 0), mat: 'thatch' },
          { geo: at(boxGeo(1.3, 0.35, 0.3, 'whiteCloth'), 0, 1.55, 0), mat: 'whiteCloth' },
          { geo: at(boxGeo(0.35, 0.9, 0.02, 'whiteCloth'), 0.5, 1.15, 0.05, 0, 0, 0.1), mat: 'whiteCloth' },
          { geo: at(boxGeo(0.35, 0.7, 0.02, 'whiteCloth'), -0.5, 1.2, 0.05, 0, 0, -0.08), mat: 'whiteCloth' },
        ],
        false,
      ),
    );
    const head = new THREE.Group();
    head.name = 'head';
    head.position.set(0, 1.9, 0);
    head.add(
      this.mesh([
        { geo: at(new THREE.SphereGeometry(0.17, 10, 8), 0, 0.05, 0, 0, 0, 0, [1, 1.1, 0.95]), mat: 'whiteCloth' },
        // Khmer conical hat
        { geo: at(new THREE.ConeGeometry(0.42, 0.24, 14, 1, true), 0, 0.27, 0), mat: 'thatch' },
        { geo: at(boxGeo(0.05, 0.012, 0.01, 'void'), 0.06, 0.08, 0.16), mat: 'void' },
        { geo: at(boxGeo(0.05, 0.012, 0.01, 'void'), -0.06, 0.08, 0.16), mat: 'void' },
      ]),
    );
    g.add(head);
    return g;
  }

  /** Sugar palm (ត្នោត) trunk; returns crown anchor for the fan-leaf instances. */
  sugarPalm(h: number, lean: number, rnd: () => number): { parts: Part[]; crown: THREE.Matrix4[] } {
    const top = new THREE.Vector3(lean * h * 0.25, h, lean * h * 0.08);
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(top.x * 0.3, h * 0.5, top.z * 0.3), top.clone()]);
    const parts: Part[] = [{ geo: taperedTube(curve, 0.26, 0.2, 10, 7), mat: 'darkWood' }];
    const crown: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + rnd() * 0.3;
      const droop = -0.15 + rnd() * 0.9;
      e.set(droop, a, 0, 'YXZ');
      q.setFromEuler(e);
      const s = 1.6 + rnd() * 0.5;
      crown.push(new THREE.Matrix4().compose(top.clone().add(new THREE.Vector3(0, 0.1, 0)), q, new THREE.Vector3(s, s, s)));
    }
    return { parts, crown };
  }

  /**
   * Sugar-palm fan leaf: a long stalk ending in a fan of separate, drooping leaflet blades with
   * gaps between them, so the crown reads as a spiky silhouette against the moon (not a blob).
   * Origin at the crown, extends along +z.
   */
  palmFanGeometry(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const stalk = new THREE.BoxGeometry(0.035, 0.035, 1.0);
    stalk.translate(0, 0, 0.5);
    parts.push(stalk);
    const blades = 13;
    for (let i = 0; i < blades; i++) {
      const a = -Math.PI * 0.38 + (i / (blades - 1)) * Math.PI * 0.76;
      const len = 1.05 + 0.25 * Math.cos(a * 1.6);
      // a thin blade: base at the fan centre, tip drooping
      const blade = new THREE.BufferGeometry();
      const w = 0.055;
      const pos = [-w, 0, 0, w, 0, 0, w * 0.6, -0.08, len * 0.55, -w * 0.6, -0.08, len * 0.55, 0, -0.32, len];
      blade.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      blade.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 0.55, 0, 0.55, 0.5, 1], 2));
      blade.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4]);
      blade.computeVertexNormals();
      blade.rotateY(a);
      blade.translate(0, 0, 1.0);
      parts.push(blade);
    }
    return mergeGeometries(parts);
  }

  /** Frangipani (ចំប៉ី) tree: short forked trunk; returns flower anchors. */
  frangipani(rnd: () => number): { parts: Part[]; blooms: THREE.Vector3[] } {
    const parts: Part[] = [];
    const blooms: THREE.Vector3[] = [];
    const trunk = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.1, 0.9, 0), new THREE.Vector3(0, 1.5, 0.05)]);
    parts.push({ geo: taperedTube(trunk, 0.17, 0.12, 8, 6), mat: 'plaster' });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rnd() * 0.5;
      const end = new THREE.Vector3(Math.cos(a) * 1.4, 2.6 + rnd() * 0.6, Math.sin(a) * 1.4);
      const br = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 1.45, 0), new THREE.Vector3(Math.cos(a) * 0.6, 1.9, Math.sin(a) * 0.6), end]);
      parts.push({ geo: taperedTube(br, 0.09, 0.05, 8, 5), mat: 'plaster' });
      for (let k = 0; k < 5; k++) blooms.push(end.clone().add(new THREE.Vector3((rnd() - 0.5) * 0.7, rnd() * 0.3, (rnd() - 0.5) * 0.7)));
    }
    return { parts, blooms };
  }

  /** Dead, twisted tree with claw branches. Returns perch points and rag anchors. */
  deadTree(rnd: () => number): { parts: Part[]; perches: THREE.Vector3[]; rags: THREE.BufferGeometry[] } {
    const parts: Part[] = [];
    const perches: THREE.Vector3[] = [];
    const rags: THREE.BufferGeometry[] = [];
    const trunk = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.3, 1.5, 0.1),
      new THREE.Vector3(-0.25, 3.0, -0.1),
      new THREE.Vector3(0.2, 4.6, 0.15),
    ]);
    parts.push({ geo: taperedTube(trunk, 0.32, 0.08, 14, 7), mat: 'ash' });
    for (let i = 0; i < 7; i++) {
      const t = 0.35 + rnd() * 0.6;
      const start = trunk.getPointAt(t);
      const a = rnd() * Math.PI * 2;
      const len = 1.2 + rnd() * 1.6;
      const mid = start.clone().add(new THREE.Vector3(Math.cos(a) * len * 0.5, 0.4 + rnd() * 0.5, Math.sin(a) * len * 0.5));
      const end = start.clone().add(new THREE.Vector3(Math.cos(a + 0.4) * len, 0.2 + rnd() * 1.2, Math.sin(a + 0.4) * len));
      parts.push({ geo: taperedTube(new THREE.CatmullRomCurve3([start, mid, end]), 0.08, 0.012, 8, 5), mat: 'ash' });
      // claw twigs
      for (let c = 0; c < 2; c++) {
        const tip = end.clone().add(new THREE.Vector3((rnd() - 0.5) * 0.7, 0.3 + rnd() * 0.3, (rnd() - 0.5) * 0.7));
        parts.push({ geo: taperedTube(new THREE.CatmullRomCurve3([end.clone(), end.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, 0.1, 0)), tip]), 0.02, 0.004, 5, 4), mat: 'ash' });
      }
      perches.push(mid.clone());
      if (i % 2 === 0) {
        const lenR = 0.5 + rnd() * 0.6;
        const g = new THREE.PlaneGeometry(0.14, lenR, 1, 5);
        g.translate(0, -lenR / 2, 0);
        rags.push(at(g, mid.x, mid.y - 0.05, mid.z, rnd() * Math.PI));
      }
    }
    return { parts, perches, rags };
  }

  /**
   * Small abandoned villager house. `stilts` raises it; `boarded` nails planks across the door and
   * strings white sacred thread; otherwise the door hangs ajar onto darkness. One corner collapsed.
   */
  villagerHut(w: number, d: number, stilts: boolean, boarded: boolean, roofMat: MatKey): Part[] {
    const parts: Part[] = [];
    const fy = stilts ? 0.9 : 0.12;
    const H = 2.0;
    const T = 0.1;
    if (stilts) {
      for (const [x, z] of [
        [-w / 2 + 0.15, -d / 2 + 0.15],
        [w / 2 - 0.15, -d / 2 + 0.15],
        [-w / 2 + 0.15, d / 2 - 0.15],
      ] as const) {
        parts.push({ geo: at(cylGeo(0.09, 0.11, fy, 6, 'darkWood'), x, fy / 2, z), mat: 'darkWood' });
      }
      // the fourth corner post has snapped: that corner sags
      parts.push({ geo: at(cylGeo(0.09, 0.11, fy * 0.45, 6, 'darkWood'), w / 2 - 0.15, fy * 0.22, d / 2 - 0.15, 0, 0.2, 0.15), mat: 'darkWood' });
    }
    const sag = stilts ? 0.1 : 0.04;
    parts.push({ geo: at(boxGeo(w, 0.1, d, 'wood'), 0, fy - 0.05, 0, 0, sag * 0.5, -sag * 0.5), mat: 'wood' });
    // walls (plank), front split around a door
    parts.push({ geo: at(boxGeo(w, H, T, 'wood'), 0, fy + H / 2, d / 2 - T / 2, 0, 0, -sag * 0.4), mat: 'wood' });
    parts.push({ geo: at(boxGeo(T, H, d, 'wood'), -w / 2 + T / 2, fy + H / 2, 0), mat: 'wood' });
    parts.push({ geo: at(boxGeo(T, H * 0.8, d * 0.7, 'wood'), w / 2 - T / 2, fy + H * 0.4 - 0.1, -d * 0.15, 0, 0.12, -0.08), mat: 'wood' });
    const side = (w - 0.9) / 2;
    parts.push({ geo: at(boxGeo(side, H, T, 'wood'), -(0.45 + side / 2), fy + H / 2, -d / 2 + T / 2), mat: 'wood' });
    parts.push({ geo: at(boxGeo(side, H, T, 'wood'), 0.45 + side / 2, fy + H / 2, -d / 2 + T / 2), mat: 'wood' });
    // darkness inside
    parts.push({ geo: at(new THREE.PlaneGeometry(0.9, H * 0.95), 0, fy + H * 0.48, -d / 2 + 0.25, Math.PI), mat: 'void' });
    if (boarded) {
      for (let i = 0; i < 3; i++) parts.push({ geo: at(boxGeo(1.15, 0.12, 0.04, 'darkWood'), 0, fy + 0.5 + i * 0.55, -d / 2 - 0.03, 0, 0, (i - 1) * 0.25), mat: 'darkWood' });
      // white sacred thread (ខ្សែចងដៃ) crossing the door
      parts.push({ geo: at(cylGeo(0.006, 0.006, 1.6, 4, 'whiteCloth'), 0, fy + 1.0, -d / 2 - 0.06, 0, 0, 0.95), mat: 'whiteCloth' });
      parts.push({ geo: at(cylGeo(0.006, 0.006, 1.6, 4, 'whiteCloth'), 0, fy + 1.0, -d / 2 - 0.06, 0, 0, -0.95), mat: 'whiteCloth' });
    } else {
      // door hanging ajar
      parts.push({ geo: at(boxGeo(0.85, H * 0.92, 0.05, 'darkWood'), -0.45 + Math.cos(1.0) * 0.42, fy + H * 0.47, -d / 2 - Math.sin(1.0) * 0.42, 1.0), mat: 'darkWood' });
    }
    // roof
    for (const p of this.tieredRoof(d + 1.0, w + 0.9, 1.1, 1, roofMat)) parts.push({ geo: at(p.geo, 0, fy + H - 0.05, 0, Math.PI / 2, 0, sag * 0.8), mat: p.mat });
    // vines climbing the back wall
    for (let i = 0; i < 4; i++) {
      const x = -w / 2 + 0.3 + i * (w / 4);
      const vine = new THREE.CatmullRomCurve3([new THREE.Vector3(x, 0, d / 2 + 0.06), new THREE.Vector3(x + 0.2, fy + 0.8, d / 2 + 0.07), new THREE.Vector3(x - 0.1, fy + H, d / 2 + 0.06)]);
      parts.push({ geo: taperedTube(vine, 0.025, 0.01, 8, 4), mat: 'leafGreen' });
    }
    return parts;
  }

  /** Village clutter: ox-cart wheel, fish-trap baskets, clay water jars, rice mortar. */
  villageProps(): Part[] {
    const parts: Part[] = [];
    // ox-cart wheel leaning on a post
    parts.push({ geo: at(new THREE.TorusGeometry(0.55, 0.05, 6, 18), 0, 0.56, 0, 0, 0.2, 0), mat: 'darkWood' });
    for (let i = 0; i < 6; i++) parts.push({ geo: at(boxGeo(1.05, 0.04, 0.04, 'darkWood'), 0, 0.56, 0, 0.2, 0, (i / 6) * Math.PI), mat: 'darkWood' });
    // fish traps (woven lathe)
    for (let i = 0; i < 2; i++) {
      parts.push({ geo: at(lathe([[0.05, 0], [0.22, 0.1], [0.24, 0.45], [0.12, 0.7], [0.06, 0.72]], 12, 'woven'), 1.0 + i * 0.5, 0, 0.3, 0, 0, i * 1.5), mat: 'woven' });
    }
    // water jars
    for (let i = 0; i < 3; i++) {
      parts.push({ geo: at(lathe([[0, 0], [0.18, 0], [0.32, 0.25], [0.3, 0.5], [0.16, 0.66], [0.17, 0.72], [0, 0.72]], 14, 'ceramic'), -0.9 - i * 0.65, 0, 0.2 + (i % 2) * 0.3), mat: 'ceramic' });
    }
    // rice mortar & pestle
    parts.push({ geo: at(cylGeo(0.26, 0.3, 0.5, 12, 'darkWood'), 0.5, 0.25, -0.7), mat: 'darkWood' });
    parts.push({ geo: at(cylGeo(0.05, 0.06, 1.2, 6, 'wood'), 0.5, 0.7, -0.7, 0, 0.3, 0.2), mat: 'wood' });
    return parts;
  }

  /** Collapsed elephant stable / storehouse: broken posts, fallen beams, rusted tether rings. */
  storehouseRuin(): Part[] {
    const parts: Part[] = [];
    const posts: [number, number, number][] = [
      [-1.8, -1.3, 2.6],
      [1.8, -1.3, 1.4],
      [-1.8, 1.3, 2.4],
      [1.8, 1.3, 2.7],
      [0, -1.3, 0.9],
    ];
    for (const [x, z, h] of posts) {
      parts.push({ geo: at(boxGeo(0.25, h, 0.25, 'darkWood'), x, h / 2, z), mat: 'darkWood' });
      parts.push({ geo: at(new THREE.TorusGeometry(0.12, 0.022, 6, 12), x, 0.9, z + 0.16), mat: 'rustIron' });
    }
    parts.push({ geo: at(boxGeo(4.2, 0.2, 0.22, 'darkWood'), 0, 2.4, 1.3, 0, 0, -0.04), mat: 'darkWood' });
    parts.push({ geo: at(boxGeo(4.0, 0.2, 0.22, 'darkWood'), -0.3, 1.1, -1.0, 0.3, 0, -0.55), mat: 'darkWood' });
    parts.push({ geo: at(boxGeo(2.6, 0.18, 0.2, 'darkWood'), 1.0, 0.12, 0.2, 1.1, 0, 0), mat: 'darkWood' });
    // sagging roof slab and fallen thatch
    parts.push({ geo: at(boxGeo(4.4, 0.08, 2.0, 'thatch'), 0, 2.3, 0.6, 0, -0.35, 0.05), mat: 'thatch' });
    parts.push({ geo: at(boxGeo(2.4, 0.1, 1.6, 'thatch'), 0.6, 0.15, -0.6, 0.4, 0.08, 0), mat: 'thatch' });
    // tether chain
    for (let i = 0; i < 7; i++) parts.push({ geo: at(new THREE.TorusGeometry(0.05, 0.012, 5, 8), -1.8 + 0.08 * i, 0.15 + Math.abs(3 - i) * 0.05, -1.05, 0, i % 2 ? Math.PI / 2 : 0, 0), mat: 'rustIron' });
    return parts;
  }

  /** Monk's bathing pond: stone rim, washing stones; water & lotus pads are separate. */
  pondRim(radius: number): Part[] {
    const parts: Part[] = [
      { geo: lathe([[radius - 0.05, -0.05], [radius + 0.35, -0.05], [radius + 0.38, 0.22], [radius, 0.25], [radius - 0.05, -0.05]], 28, 'stone'), mat: 'stone' },
    ];
    for (let i = 0; i < 3; i++) {
      const a = 2.4 + i * 0.35;
      parts.push({ geo: at(boxGeo(0.8, 0.14, 0.5, 'stone'), Math.cos(a) * (radius - 0.2), 0.12, Math.sin(a) * (radius - 0.2), -a), mat: 'stone' });
    }
    return parts;
  }

  /** Flat lotus pad (notched disc). */
  lotusPadGeometry(): THREE.BufferGeometry {
    const g = new THREE.CircleGeometry(0.3, 14, 0.25, Math.PI * 2 - 0.5);
    g.rotateX(-Math.PI / 2);
    return g;
  }

  /** Kuti interior & exterior clutter (hut-local, floor at `fy`, door on -z). */
  kutiDressing(w: number, d: number, fy: number, variant: number): { parts: Part[]; net: Part[]; cloths: THREE.BufferGeometry[] } {
    const parts: Part[] = [];
    const net: Part[] = [];
    const cloths: THREE.BufferGeometry[] = [];
    // shutter hanging off one hinge on the side wall
    parts.push({ geo: at(boxGeo(0.06, 0.8, 0.6, 'woven'), w / 2 + 0.12, fy + 1.25, 0.55, 0.5, 0, 0.35), mat: 'woven' });
    // mosquito net over the sleeping mat
    net.push({ geo: at(new THREE.BoxGeometry(1.7, 1.25, 1.05, 1, 1, 1), -1.4, fy + 0.68, 0.6), mat: 'net' });
    // broken prayer shelf on the back wall
    parts.push({ geo: at(boxGeo(0.7, 0.05, 0.22, 'wood'), 0.9, fy + 1.55, d / 2 - 0.2, 0, 0, 0.22), mat: 'wood' });
    parts.push({ geo: at(lathe([[0, 0], [0.06, 0], [0.05, 0.08], [0.035, 0.13], [0.03, 0.17], [0, 0.19]], 10, 'gold'), 0.78, fy + 1.59, d / 2 - 0.2), mat: 'gold' });
    parts.push({ geo: at(cylGeo(0.02, 0.02, 0.06, 6, 'wax'), 1.05, fy + 1.62, d / 2 - 0.2), mat: 'wax' });
    // half-eaten meal on the mat
    parts.push({ geo: at(lathe([[0, 0], [0.05, 0], [0.09, 0.04], [0.095, 0.06], [0, 0.06]], 12, 'ceramic'), -0.9 + variant * 0.2, fy + 0.02, 0.2), mat: 'ceramic' });
    parts.push({ geo: at(new THREE.SphereGeometry(0.07, 10, 5, 0, Math.PI, 0, Math.PI / 2), -0.9 + variant * 0.2, fy + 0.05, 0.2, 0, 0, 0, [1, 0.5, 1]), mat: 'rice' });
    parts.push({ geo: at(cylGeo(0.12, 0.11, 0.015, 14, 'ceramic'), -0.62 + variant * 0.2, fy + 0.02, 0.32), mat: 'ceramic' });
    parts.push({ geo: at(boxGeo(0.16, 0.008, 0.02, 'bronze'), -0.75 + variant * 0.2, fy + 0.025, 0.12, 0.4), mat: 'bronze' });
    // overturned oil lamp
    parts.push({ geo: at(lathe([[0, 0], [0.05, 0], [0.07, 0.03], [0.04, 0.05], [0.02, 0.09], [0, 0.1]], 10, 'ceramic'), 1.2, fy + 0.05, -0.6, 0.6, 0, Math.PI / 2), mat: 'ceramic' });
    // cobwebs in the upper corners
    for (const [sx, sz] of [
      [-1, 1],
      [1, 1],
    ] as const) {
      const web = new THREE.BufferGeometry();
      const cx = sx * (w / 2 - 0.15);
      const cz = sz * (d / 2 - 0.15);
      const top = fy + 2.42;
      web.setAttribute('position', new THREE.Float32BufferAttribute([cx, top, cz, cx - sx * 0.55, top, cz, cx, top - 0.5, cz - sz * 0.02, cx, top, cz - sz * 0.5], 3));
      web.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 1]);
      web.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
      web.computeVertexNormals();
      net.push({ geo: web, mat: 'net' });
    }
    // rice jar by the stairs
    parts.push({ geo: at(lathe([[0, 0], [0.2, 0], [0.34, 0.3], [0.32, 0.6], [0.18, 0.78], [0, 0.8]], 14, 'ceramic'), 1.1, 0, -d / 2 - 0.8), mat: 'ceramic' });
    parts.push({ geo: at(cylGeo(0.2, 0.2, 0.04, 12, 'woven'), 1.1, 0.8, -d / 2 - 0.8), mat: 'woven' });
    // clothesline between two posts beside the hut
    const lx = -w / 2 - 0.9;
    parts.push({ geo: at(cylGeo(0.04, 0.05, 1.9, 6, 'darkWood'), lx, 0.95, -d / 2 + 0.2), mat: 'darkWood' });
    parts.push({ geo: at(cylGeo(0.04, 0.05, 1.9, 6, 'darkWood'), lx, 0.95, d / 2 - 0.2), mat: 'darkWood' });
    parts.push({ geo: at(cylGeo(0.006, 0.006, d - 0.4, 4, 'whiteCloth'), lx, 1.85, 0, 0, Math.PI / 2), mat: 'whiteCloth' });
    for (let i = 0; i < 3; i++) {
      const len = 0.7 + ((i + variant) % 2) * 0.35;
      const g = new THREE.PlaneGeometry(0.5, len, 2, 5);
      g.translate(0, -len / 2, 0);
      cloths.push(at(g, lx, 1.84, -d / 2 + 0.8 + i * ((d - 1.4) / 2), Math.PI / 2));
    }
    return { parts, net, cloths };
  }

  /** Fishing net hung on a pole frame. Returns the frame; the net itself is a wind-cloth plane. */
  netFrame(): { parts: Part[]; net: THREE.BufferGeometry } {
    const parts: Part[] = [
      { geo: at(cylGeo(0.05, 0.06, 2.4, 6, 'darkWood'), -1.1, 1.2, 0), mat: 'darkWood' },
      { geo: at(cylGeo(0.05, 0.06, 2.4, 6, 'darkWood'), 1.1, 1.2, 0), mat: 'darkWood' },
      { geo: at(cylGeo(0.035, 0.035, 2.4, 6, 'darkWood'), 0, 2.3, 0, 0, 0, Math.PI / 2), mat: 'darkWood' },
    ];
    const net = new THREE.PlaneGeometry(2.1, 1.8, 6, 8);
    net.translate(0, 1.35, 0.02);
    return { parts, net };
  }

  /** Swing: two ropes and a plank, origin at the branch pivot. */
  swing(length: number): THREE.Group {
    const g = new THREE.Group();
    g.add(
      this.mesh(
        [
          { geo: at(cylGeo(0.012, 0.012, length, 4, 'whiteCloth'), 0.28, -length / 2, 0), mat: 'whiteCloth' },
          { geo: at(cylGeo(0.012, 0.012, length, 4, 'whiteCloth'), -0.28, -length / 2, 0), mat: 'whiteCloth' },
          { geo: at(boxGeo(0.7, 0.05, 0.24, 'wood'), 0, -length, 0), mat: 'wood' },
        ],
        true,
      ),
    );
    return g;
  }

  /** Small perched crow (merged), for instancing. */
  crowGeometry(): THREE.BufferGeometry {
    return mergeGeometries([
      at(new THREE.SphereGeometry(0.09, 8, 6), 0, 0.09, 0, 0, 0, 0, [0.8, 0.85, 1.4]),
      at(new THREE.SphereGeometry(0.055, 8, 6), 0, 0.17, 0.11),
      at(new THREE.ConeGeometry(0.018, 0.07, 5), 0, 0.165, 0.18, 0, Math.PI / 2),
      at(new THREE.BoxGeometry(0.08, 0.015, 0.14), 0, 0.07, -0.16, 0, 0.35),
    ]);
  }

  // ---- instanced vegetation geometry ---------------------------------------------------------

  bambooStalkGeometry(): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(0.055, 0.07, 1, 6, 1, true);
    g.translate(0, 0.5, 0);
    scaleUV(g, 1, 3);
    return g;
  }

  /** Two crossed quads (leaf cluster card), origin at the bottom centre. */
  crossedCards(w: number, h: number): THREE.BufferGeometry {
    const a = new THREE.PlaneGeometry(w, h);
    a.translate(0, h / 2, 0);
    const b = a.clone();
    b.rotateY(Math.PI / 2);
    const c = a.clone();
    c.rotateY(Math.PI / 4);
    return mergeGeometries([a, b, c]);
  }

  // ---- dynamic props ---------------------------------------------------------------------------

  incenseBundle(): THREE.Group {
    const g = new THREE.Group();
    const parts: Part[] = [{ geo: at(cylGeo(0.07, 0.09, 0.12, 10, 'ceramic'), 0, 0.06, 0), mat: 'ceramic' }];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      parts.push({ geo: at(cylGeo(0.006, 0.006, 0.42, 4, 'lacquer'), Math.cos(a) * 0.025, 0.3, Math.sin(a) * 0.025, 0, Math.cos(a) * 0.08, Math.sin(a) * 0.08), mat: 'lacquer' });
    }
    g.add(this.mesh(parts, false, true));
    const ember = this.glowSprite(0xff6a2a, 0.12, 0.9);
    ember.position.y = 0.52;
    g.add(ember);
    return g;
  }

  beeswaxCandle(): THREE.Group {
    const g = new THREE.Group();
    g.add(
      this.mesh([
        { geo: at(cylGeo(0.05, 0.05, 0.3, 10, 'wax'), 0, 0.15, 0), mat: 'wax' },
        { geo: at(cylGeo(0.1, 0.12, 0.03, 10, 'bronze'), 0, 0.015, 0), mat: 'bronze' },
      ]),
    );
    return g;
  }

  whiteLotus(): THREE.Group {
    const g = new THREE.Group();
    const petalMat = this.own(new THREE.MeshStandardMaterial({ color: 0xf6efe6, roughness: 0.6, emissive: 0x2a2420, side: THREE.DoubleSide }));
    // 12 petals merged into one mesh (one draw call)
    const petals: THREE.BufferGeometry[] = [];
    const tmp = new THREE.Object3D();
    for (let ring = 0; ring < 2; ring++) {
      for (let i = 0; i < 6; i++) {
        const petal = new THREE.SphereGeometry(0.06, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2);
        petal.scale(0.6, 1.6, 1);
        const a = (i / 6) * Math.PI * 2 + ring * 0.5;
        tmp.position.set(Math.cos(a) * 0.04, 0.05, Math.sin(a) * 0.04);
        tmp.rotation.set(0, -a + Math.PI / 2, 0.5 + ring * 0.4, 'YXZ');
        tmp.rotateX(-0.4 - ring * 0.3);
        tmp.updateMatrix();
        petal.applyMatrix4(tmp.matrix);
        petals.push(petal);
      }
    }
    g.add(new THREE.Mesh(this.ownGeo(mergeGeometries(petals)), petalMat));
    g.add(this.mesh([{ geo: at(new THREE.CircleGeometry(0.16, 12), 0, 0.01, 0, 0, -Math.PI / 2), mat: 'stone' }]));
    return g;
  }

  holyWaterBowl(): THREE.Group {
    const g = new THREE.Group();
    g.add(this.mesh([{ geo: lathe([[0, 0], [0.08, 0], [0.16, 0.05], [0.18, 0.12], [0.17, 0.13], [0.0, 0.13]], 16, 'bronze'), mat: 'bronze' }]));
    const water = new THREE.Mesh(
      this.ownGeo(new THREE.CircleGeometry(0.15, 16)),
      this.own(new THREE.MeshStandardMaterial({ color: 0x5fa8c4, emissive: 0x1a4a5a, emissiveIntensity: 0.8, roughness: 0.05, metalness: 0.2 })),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0.115;
    g.add(water);
    return g;
  }

  yantraCloth(): THREE.Group {
    const g = new THREE.Group();
    g.add(this.mesh([{ geo: at(boxGeo(0.5, 0.015, 0.5, 'yantra'), 0, 0.01, 0), mat: 'yantra' }]));
    return g;
  }

  bronzeMirror(): THREE.Group {
    const g = new THREE.Group();
    g.add(
      this.mesh([
        { geo: at(cylGeo(0.2, 0.2, 0.03, 20, 'bronze'), 0, 0.25, 0, 0, Math.PI / 2), mat: 'bronze' },
        { geo: at(boxGeo(0.08, 0.1, 0.06, 'bronze'), 0, 0.05, 0), mat: 'bronze' },
        { geo: at(cylGeo(0.12, 0.14, 0.03, 12, 'gold'), 0, 0.015, 0), mat: 'gold' },
      ]),
    );
    const face = new THREE.Mesh(
      this.ownGeo(new THREE.CircleGeometry(0.17, 20)),
      this.own(new THREE.MeshStandardMaterial({ color: 0xd8c08a, metalness: 0.9, roughness: 0.12, emissive: 0x30260e })),
    );
    face.position.set(0, 0.25, 0.017);
    g.add(face);
    return g;
  }

  oilJar(): THREE.Group {
    const g = new THREE.Group();
    g.add(
      this.mesh([
        { geo: lathe([[0, 0], [0.12, 0], [0.2, 0.12], [0.21, 0.26], [0.13, 0.42], [0.08, 0.46], [0.1, 0.5], [0, 0.5]], 14, 'ceramic'), mat: 'ceramic' },
        { geo: at(cylGeo(0.09, 0.09, 0.03, 10, 'woven'), 0, 0.51, 0), mat: 'woven' },
      ]),
    );
    const sheen = this.glowSprite(0xffb050, 0.5, 0.25);
    sheen.position.y = 0.35;
    g.add(sheen);
    return g;
  }

  manuscript(): THREE.Group {
    const g = new THREE.Group();
    const parts: Part[] = [];
    for (let i = 0; i < 6; i++) parts.push({ geo: at(boxGeo(0.46, 0.008, 0.06, 'palm'), 0, 0.01 + i * 0.009, 0, i * 0.02), mat: 'palm' });
    parts.push({ geo: at(boxGeo(0.48, 0.02, 0.065, 'darkWood'), 0, 0.005, 0), mat: 'darkWood' });
    parts.push({ geo: at(boxGeo(0.48, 0.02, 0.065, 'darkWood'), 0, 0.068, 0), mat: 'darkWood' });
    parts.push({ geo: at(cylGeo(0.004, 0.004, 0.1, 4, 'lacquer'), 0.12, 0.04, 0), mat: 'lacquer' });
    g.add(this.mesh(parts, false, true));
    const glow = this.glowSprite(0xf3d48a, 0.6, 0.35);
    glow.position.y = 0.15;
    g.add(glow);
    return g;
  }

  sacredCandle(): SacredCandle {
    const group = new THREE.Group();
    group.add(
      this.mesh([
        { geo: at(cylGeo(0.07, 0.075, 0.45, 12, 'wax'), 0, 0.225, 0), mat: 'wax' },
        { geo: at(cylGeo(0.004, 0.004, 0.05, 4, 'darkWood'), 0, 0.47, 0), mat: 'darkWood' },
      ]),
    );
    const flame = this.flameSprite(0.22);
    flame.position.y = 0.47;
    group.add(flame);
    const glow = this.glowSprite(0xffa040, 0.9, 0.5);
    glow.position.y = 0.55;
    flame.add(glow);
    glow.position.set(0, 0.3, 0);
    return { group, flame, baseScale: 0.22 };
  }

  /**
   * Old Monk (តាអាចារ្យ): an elderly, slightly stooped monk in a folded saffron robe with one
   * bare shoulder, prayer beads in his left hand and a bamboo staff in his right. The head is a
   * separate child named `head` (pivot at the neck) so it can turn toward the player and nod.
   */
  monk(): THREE.Group {
    const g = new THREE.Group();
    // robe: lathe body with vertical folds pressed into it
    const robe = lathe(
      [
        [0, 0.02],
        [0.33, 0.02],
        [0.36, 0.1],
        [0.33, 0.5],
        [0.29, 0.92],
        [0.25, 1.2],
        [0.22, 1.34],
        [0.12, 1.42],
        [0, 1.43],
      ],
      24,
      'saffron',
    );
    {
      const p = robe.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        const a = Math.atan2(p.getZ(i), p.getX(i));
        const fold = 1 + Math.sin(a * 11 + y * 2.5) * 0.045 * Math.max(0, 1.2 - y);
        // stoop: the upper body leans forward a little
        const lean = Math.max(0, y - 0.7) * 0.12;
        p.setX(i, p.getX(i) * fold);
        p.setZ(i, p.getZ(i) * fold * 0.82 + lean);
      }
      robe.computeVertexNormals();
    }
    const body: Part[] = [
      { geo: robe, mat: 'saffron' },
      // outer robe folded over the left shoulder, hanging down the back
      { geo: at(boxGeo(0.17, 0.74, 0.07, 'saffron'), -0.13, 1.06, 0.12, 0, 0.1, 0.34), mat: 'saffron' },
      { geo: at(new THREE.SphereGeometry(0.115, 12, 8), -0.2, 1.33, 0.08, 0, 0, 0, [1, 0.72, 1]), mat: 'saffron' },
      { geo: at(boxGeo(0.2, 0.6, 0.05, 'saffron'), -0.16, 1.02, -0.13, 0, -0.08, -0.12), mat: 'saffron' },
      // bare right shoulder and arm reaching to the staff
      { geo: at(new THREE.SphereGeometry(0.085, 12, 8), 0.2, 1.33, 0.08), mat: 'skin' },
      { geo: at(cylGeo(0.048, 0.055, 0.34, 8, 'skin'), 0.26, 1.17, 0.13, 0, -0.35, -0.22), mat: 'skin' },
      { geo: at(cylGeo(0.036, 0.046, 0.32, 8, 'skin'), 0.3, 0.98, 0.3, 0, -1.15, -0.05), mat: 'skin' },
      { geo: at(new THREE.SphereGeometry(0.05, 10, 8), 0.31, 0.94, 0.44, 0, 0, 0, [1, 1.2, 1]), mat: 'skin' },
      // left forearm raised to the chest, holding prayer beads
      { geo: at(cylGeo(0.036, 0.05, 0.3, 8, 'saffron'), -0.17, 1.0, 0.24, 0, -1.0, 0.25), mat: 'saffron' },
      { geo: at(new THREE.SphereGeometry(0.046, 10, 8), -0.1, 0.98, 0.36), mat: 'skin' },
      { geo: at(new THREE.TorusGeometry(0.085, 0.012, 6, 18), -0.1, 0.89, 0.37, 0, 0.25), mat: 'darkWood' },
      // neck
      { geo: at(cylGeo(0.055, 0.065, 0.12, 8, 'skin'), 0, 1.44, 0.09), mat: 'skin' },
      // bare feet under the hem
      { geo: at(new THREE.SphereGeometry(0.06, 8, 6), 0.11, 0.03, 0.3, 0, 0, 0, [0.8, 0.45, 1.6]), mat: 'skin' },
      { geo: at(new THREE.SphereGeometry(0.06, 8, 6), -0.11, 0.03, 0.3, 0, 0, 0, [0.8, 0.45, 1.6]), mat: 'skin' },
    ];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      body.push({ geo: at(new THREE.SphereGeometry(0.016, 6, 5), -0.1 + Math.cos(a) * 0.085, 0.89 + Math.sin(a) * 0.082, 0.39 + Math.sin(a) * 0.02), mat: 'darkWood' });
    }
    g.add(this.mesh(body, true));
    // walking staff
    g.add(this.mesh([{ geo: at(cylGeo(0.018, 0.024, 1.85, 6, 'bamboo'), 0.32, 0.92, 0.46, 0, 0.04, -0.03), mat: 'bamboo' }], true));

    // head (local origin = base of the neck)
    const head = new THREE.Group();
    head.name = 'head';
    head.position.set(0, 1.5, 0.1);
    const face: Part[] = [
      { geo: at(new THREE.SphereGeometry(0.125, 18, 14), 0, 0.13, 0, 0, 0, 0, [0.9, 1.08, 1]), mat: 'skin' },
      { geo: at(new THREE.SphereGeometry(0.085, 12, 10), 0, 0.055, 0.035, 0, 0, 0, [0.88, 1, 0.9]), mat: 'skin' },
      // ears
      { geo: at(new THREE.SphereGeometry(0.035, 8, 6), 0.113, 0.12, 0, 0, 0, 0, [0.35, 1.25, 0.8]), mat: 'skin' },
      { geo: at(new THREE.SphereGeometry(0.035, 8, 6), -0.113, 0.12, 0, 0, 0, 0, [0.35, 1.25, 0.8]), mat: 'skin' },
      // nose and heavy brow
      { geo: at(new THREE.ConeGeometry(0.02, 0.06, 6), 0, 0.105, 0.125, 0, 0.55), mat: 'skin' },
      { geo: at(boxGeo(0.15, 0.02, 0.03, 'skin'), 0, 0.165, 0.105), mat: 'skin' },
      // lowered eyes, mouth line
      { geo: at(boxGeo(0.034, 0.007, 0.01, 'darkWood'), 0.042, 0.142, 0.113), mat: 'darkWood' },
      { geo: at(boxGeo(0.034, 0.007, 0.01, 'darkWood'), -0.042, 0.142, 0.113), mat: 'darkWood' },
      { geo: at(boxGeo(0.05, 0.006, 0.01, 'darkWood'), 0, 0.055, 0.112), mat: 'darkWood' },
      // white eyebrows of old age
      { geo: at(boxGeo(0.046, 0.011, 0.012, 'wax'), 0.043, 0.168, 0.118, 0, 0, -0.12), mat: 'wax' },
      { geo: at(boxGeo(0.046, 0.011, 0.012, 'wax'), -0.043, 0.168, 0.118, 0, 0, 0.12), mat: 'wax' },
    ];
    head.add(this.mesh(face, true));
    g.add(head);
    return g;
  }

  /** Khmer wooden longboat (tapered hull), local +Z = bow. */
  boat(): THREE.Group {
    const g = new THREE.Group();
    const hull = new THREE.CylinderGeometry(0.8, 0.8, 5.2, 12, 14, true, Math.PI / 2, Math.PI);
    hull.rotateX(Math.PI / 2);
    const p = hull.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i);
      const t = Math.abs(z) / 2.6;
      const f = Math.sqrt(Math.max(0.02, 1 - Math.pow(t, 3)));
      p.setX(i, p.getX(i) * f);
      p.setY(i, p.getY(i) * 0.7 * f + Math.pow(t, 4) * 0.5);
    }
    hull.computeVertexNormals();
    scaleUV(hull, 2.5, 3);
    const parts: Part[] = [{ geo: hull, mat: 'wood' }];
    for (const z of [-1.2, 0, 1.2]) parts.push({ geo: at(boxGeo(1.2, 0.05, 0.25, 'darkWood'), 0, -0.15, z), mat: 'darkWood' });
    parts.push({ geo: at(boxGeo(0.12, 0.06, 5.0, 'lacquer'), 0.72, 0.02, 0), mat: 'lacquer' });
    parts.push({ geo: at(boxGeo(0.12, 0.06, 5.0, 'lacquer'), -0.72, 0.02, 0), mat: 'lacquer' });
    for (const p2 of this.nagaFinial(0.8)) parts.push({ geo: at(p2.geo, 0, 0.35, 2.4, -Math.PI / 2), mat: p2.mat });
    // oar
    parts.push({ geo: at(cylGeo(0.025, 0.025, 2.4, 6, 'darkWood'), 0.5, 0.1, -0.6, 0, 1.2, 0.3), mat: 'darkWood' });
    g.add(this.mesh(parts, true));
    return g;
  }

  /** Wooden gate door leaf (width w, height h). Hinge at local x=0, leaf extends +X. */
  doorLeaf(w: number, h: number): THREE.Group {
    const parts: Part[] = [
      { geo: at(boxGeo(w, h, 0.12, 'darkWood'), w / 2, h / 2, 0), mat: 'darkWood' },
      { geo: at(boxGeo(w - 0.2, h - 0.3, 0.14, 'lacquer'), w / 2, h / 2, 0), mat: 'lacquer' },
    ];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 3; c++) {
        parts.push({ geo: at(new THREE.SphereGeometry(0.035, 6, 4), 0.25 + c * ((w - 0.5) / 2), 0.5 + r * ((h - 1) / 3), 0.08), mat: 'gold' });
      }
    }
    parts.push({ geo: at(boxGeo(w, 0.1, 0.16, 'gold'), w / 2, h * 0.5, 0), mat: 'gold' });
    return this.mesh(parts, true);
  }

  /** Sliding crypt stone slab with carved zodiac relief. */
  cryptSlab(w: number, h: number): THREE.Group {
    const parts: Part[] = [{ geo: at(boxGeo(0.3, h, w, 'stone'), 0, h / 2, 0), mat: 'stone' }];
    for (let i = 0; i < 3; i++) {
      parts.push({ geo: at(cylGeo(0.22, 0.22, 0.06, 12, 'laterite'), 0.17, 0.8 + i * 0.65, 0, 0, 0, Math.PI / 2), mat: 'laterite' });
    }
    return this.mesh(parts, true);
  }

  /** Cursed seal disc on the altar (emissive crimson). */
  cursedSeal(): THREE.Group {
    const g = new THREE.Group();
    g.add(
      this.mesh([
        { geo: at(cylGeo(0.32, 0.34, 0.06, 20, 'sealGlow'), 0, 0.03, 0), mat: 'sealGlow' },
        { geo: at(new THREE.TorusGeometry(0.33, 0.025, 6, 24), 0, 0.06, 0, 0, Math.PI / 2), mat: 'gold' },
      ]),
    );
    const glow = this.glowSprite(0xff3018, 1.6, 0.55);
    glow.position.y = 0.2;
    glow.name = 'sealGlow';
    g.add(glow);
    return g;
  }
}
