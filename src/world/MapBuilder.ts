/**
 * MapBuilder — builds the single interconnected Longvek map (4 zones + back path & dock),
 * registers colliders (spatial grid, 4 m cells), interactables, hiding spots and the ghost's
 * waypoint graph. Static architecture is batched per zone-chunk & material to keep draw calls
 * low; bamboo/grass are InstancedMesh. Everything is disposed by `world.dispose()`.
 */
import * as THREE from 'three';
import type { GameState, GateId, HideKind, Surface } from '../core/GameState';
import type { Interactable } from '../player/InteractionSystem';
import {
  ITEM_NAMES,
  MANUSCRIPTS,
  PROMPTS,
  STRINGS,
  INSCRIPTION_TEXTS,
  itemPickedText,
  pickUpPrompt,
  type ItemId,
  type LocalizedText,
} from '../puzzles/LoreData';
import {
  PropFactory,
  SURFACE,
  foldTint,
  WIND,
  at,
  boxGeo,
  cylGeo,
  lathe,
  mergeGeometries,
  stylize,
  taperedTube,
  type MatKey,
  type Part,
  type SacredCandle,
  type WindOpts,
} from './KhmerPropFactory';
import { DECAL, getSprite, inscriptionTexture, type DecalKind } from './TextureFactory';
import { SHADOW_LAYER, fogReach, softNear } from '../core/GameEngine';

// =============================================================================================
// Colliders
// =============================================================================================

export type ColliderMask = 'all' | 'ghost' | 'player';

export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  enabled: boolean;
  mask: ColliderMask;
  tag: string;
  /** internal query stamp */
  q: number;
}

/** Returns true if the box should block the mover. */
export type ColliderFilter = (b: AABB) => boolean;

export const PLAYER_FILTER: ColliderFilter = (b) => b.mask !== 'ghost';
export const SIGHT_FILTER: ColliderFilter = (b) => b.mask === 'all';

export interface Vec2Like {
  x: number;
  z: number;
}

export class ColliderGrid {
  readonly boxes: AABB[] = [];
  private readonly cells = new Map<number, AABB[]>();
  private stamp = 1;
  private readonly scratch: AABB[] = [];

  constructor(readonly cellSize = 4) {}

  private key(cx: number, cz: number): number {
    return (cx + 1024) * 4096 + (cz + 1024);
  }

  add(minX: number, maxX: number, minZ: number, maxZ: number, mask: ColliderMask = 'all', tag = ''): AABB {
    const box: AABB = {
      minX: Math.min(minX, maxX),
      maxX: Math.max(minX, maxX),
      minZ: Math.min(minZ, maxZ),
      maxZ: Math.max(minZ, maxZ),
      enabled: true,
      mask,
      tag,
      q: 0,
    };
    this.boxes.push(box);
    const c = this.cellSize;
    for (let cx = Math.floor(box.minX / c); cx <= Math.floor(box.maxX / c); cx++) {
      for (let cz = Math.floor(box.minZ / c); cz <= Math.floor(box.maxZ / c); cz++) {
        const k = this.key(cx, cz);
        let list = this.cells.get(k);
        if (!list) {
          list = [];
          this.cells.set(k, list);
        }
        list.push(box);
      }
    }
    return box;
  }

  /** Collect boxes overlapping the rect into `out` (cleared first). Allocation-free. */
  query(minX: number, maxX: number, minZ: number, maxZ: number, out: AABB[]): AABB[] {
    out.length = 0;
    const s = ++this.stamp;
    const c = this.cellSize;
    const x0 = Math.floor(minX / c);
    const x1 = Math.floor(maxX / c);
    const z0 = Math.floor(minZ / c);
    const z1 = Math.floor(maxZ / c);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const list = this.cells.get(this.key(cx, cz));
        if (!list) continue;
        for (const b of list) {
          if (b.q === s) continue;
          b.q = s;
          if (b.maxX < minX || b.minX > maxX || b.maxZ < minZ || b.minZ > maxZ) continue;
          out.push(b);
        }
      }
    }
    return out;
  }

  /** Push a circle out of all blocking boxes. Returns true if any contact happened. */
  resolveCircle(p: Vec2Like, r: number, filter: ColliderFilter): boolean {
    let hit = false;
    for (let iter = 0; iter < 3; iter++) {
      const list = this.query(p.x - r, p.x + r, p.z - r, p.z + r, this.scratch);
      let moved = false;
      for (const b of list) {
        if (!b.enabled || !filter(b)) continue;
        const cx = p.x < b.minX ? b.minX : p.x > b.maxX ? b.maxX : p.x;
        const cz = p.z < b.minZ ? b.minZ : p.z > b.maxZ ? b.maxZ : p.z;
        const dx = p.x - cx;
        const dz = p.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        hit = true;
        moved = true;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          const push = (r - d) / d;
          p.x += dx * push;
          p.z += dz * push;
        } else {
          // centre inside the box: exit through the nearest face
          const left = p.x - b.minX;
          const right = b.maxX - p.x;
          const down = p.z - b.minZ;
          const up = b.maxZ - p.z;
          const m = Math.min(left, right, down, up);
          if (m === left) p.x = b.minX - r;
          else if (m === right) p.x = b.maxX + r;
          else if (m === down) p.z = b.minZ - r;
          else p.z = b.maxZ + r;
        }
      }
      if (!moved) break;
    }
    return hit;
  }

  /** Axis-separated circle move with sliding, sub-stepped to avoid tunnelling. */
  moveCircle(p: Vec2Like, dx: number, dz: number, r: number, filter: ColliderFilter): boolean {
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / (r * 0.5)));
    let hit = false;
    for (let i = 0; i < steps; i++) {
      p.x += dx / steps;
      hit = this.resolveCircle(p, r, filter) || hit;
      p.z += dz / steps;
      hit = this.resolveCircle(p, r, filter) || hit;
    }
    return hit;
  }

  circleBlocked(x: number, z: number, r: number, filter: ColliderFilter): boolean {
    const list = this.query(x - r, x + r, z - r, z + r, this.scratch);
    for (const b of list) {
      if (!b.enabled || !filter(b)) continue;
      const cx = x < b.minX ? b.minX : x > b.maxX ? b.maxX : x;
      const cz = z < b.minZ ? b.minZ : z > b.maxZ ? b.maxZ : z;
      if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true;
    }
    return false;
  }

  /**
   * Segment vs boxes (slab test), boxes expanded by `pad`. Boxes that contain `ignoreAt`
   * (e.g. the pedestal an item sits on) are skipped.
   */
  segmentBlocked(x0: number, z0: number, x1: number, z1: number, pad: number, filter: ColliderFilter, ignoreAt?: Vec2Like): boolean {
    const list = this.query(Math.min(x0, x1) - pad, Math.max(x0, x1) + pad, Math.min(z0, z1) - pad, Math.max(z0, z1) + pad, this.scratch);
    const dx = x1 - x0;
    const dz = z1 - z0;
    for (const b of list) {
      if (!b.enabled || !filter(b)) continue;
      if (ignoreAt && ignoreAt.x >= b.minX && ignoreAt.x <= b.maxX && ignoreAt.z >= b.minZ && ignoreAt.z <= b.maxZ) continue;
      const minX = b.minX - pad;
      const maxX = b.maxX + pad;
      const minZ = b.minZ - pad;
      const maxZ = b.maxZ + pad;
      let t0 = 0;
      let t1 = 1;
      if (Math.abs(dx) < 1e-9) {
        if (x0 < minX || x0 > maxX) continue;
      } else {
        let ta = (minX - x0) / dx;
        let tb = (maxX - x0) / dx;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta);
        t1 = Math.min(t1, tb);
        if (t0 > t1) continue;
      }
      if (Math.abs(dz) < 1e-9) {
        if (z0 < minZ || z0 > maxZ) continue;
      } else {
        let ta = (minZ - z0) / dz;
        let tb = (maxZ - z0) / dz;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta);
        t1 = Math.min(t1, tb);
        if (t0 > t1) continue;
      }
      return true;
    }
    return false;
  }

  clear(): void {
    this.boxes.length = 0;
    this.cells.clear();
  }
}

// =============================================================================================
// World contracts
// =============================================================================================

export interface HidingSpot {
  id: string;
  kind: HideKind;
  x: number;
  z: number;
  eyeY: number;
  viewYaw: number;
  exitX: number;
  exitZ: number;
}

export interface WaypointNode {
  x: number;
  z: number;
  sanctuary: boolean;
  neighbors: number[];
}

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Key coordinates shared with chapter logic & AI. */
export const LAYOUT = {
  spawn: { x: 0, z: 38, yaw: 0 },
  monk: { x: -6, z: 26 },
  /** 8 m of holy ground around the monk's pavilion: the spirit never enters. */
  holyGround: { minX: -18, maxX: -1.6, minZ: 18, maxZ: 34 } as Rect,
  altar: { x: 0, y: 0.4, z: 2 },
  tray: { x: 0, y: 0.9, z: 16 },
  boat: { x: 0, y: 0.2, z: -38 },
  viharaInterior: { minX: -4.85, maxX: 4.85, minZ: -6.85, maxZ: 7.35 } as Rect,
  buddha: { x: 0, y: 0.4, z: -5 },
  cryptInterior: { minX: -41.5, maxX: -32.5, minZ: -4, maxZ: 4 } as Rect,
  bounds: 45,
  candleSpots: [
    { x: -2.2, z: 3.4 },
    { x: 2.2, z: 3.4 },
    { x: 0, z: -0.1 },
  ],
} as const;

export function inRect(r: Rect, x: number, z: number, pad = 0): boolean {
  return x >= r.minX - pad && x <= r.maxX + pad && z >= r.minZ - pad && z <= r.maxZ + pad;
}

// =============================================================================================
// Ground heights (terraces, stairs, boardwalks, bridges)
// =============================================================================================

export interface GroundRect extends Rect {
  /** top height of the surface (or of the high end of a ramp) */
  y: number;
  surface: Surface;
  /**
   * Linear ramp (stairs walked as a smooth slope): the height runs from `y0` at the named edge
   * to `y` at the opposite edge. Without it the rect is a flat platform at `y`.
   */
  ramp?: 'minZ' | 'maxZ' | 'minX' | 'maxX';
  /** height at the low end of a ramp (default 0 = the ground) */
  y0?: number;
}

/**
 * Walkable surface heights for the player, the camera and the spirit. Platforms and ramps are
 * registered as rects; a coarse cell grid makes the common case — flat ground, no rect nearby —
 * a single map lookup with no iteration.
 */
export class GroundMap {
  readonly rects: GroundRect[] = [];
  private readonly cells = new Map<number, GroundRect[]>();

  constructor(private readonly cellSize = 8) {}

  private key(cx: number, cz: number): number {
    return (cx + 512) * 2048 + (cz + 512);
  }

  /** Register a platform or ramp. (Named `push` so call sites read like a list.) */
  push(r: GroundRect): void {
    this.rects.push(r);
    const c = this.cellSize;
    for (let cx = Math.floor(r.minX / c); cx <= Math.floor(r.maxX / c); cx++) {
      for (let cz = Math.floor(r.minZ / c); cz <= Math.floor(r.maxZ / c); cz++) {
        const k = this.key(cx, cz);
        const list = this.cells.get(k);
        if (list) list.push(r);
        else this.cells.set(k, [r]);
      }
    }
  }

  private static heightOn(g: GroundRect, x: number, z: number): number {
    if (!g.ramp) return g.y;
    const t =
      g.ramp === 'maxZ'
        ? (g.maxZ - z) / (g.maxZ - g.minZ)
        : g.ramp === 'minZ'
          ? (z - g.minZ) / (g.maxZ - g.minZ)
          : g.ramp === 'maxX'
            ? (g.maxX - x) / (g.maxX - g.minX)
            : (x - g.minX) / (g.maxX - g.minX);
    const y0 = g.y0 ?? 0;
    return y0 + (g.y - y0) * Math.max(0, Math.min(1, t));
  }

  /** Height of the highest surface under (x, z); 0 on open ground. */
  heightAt(x: number, z: number): number {
    const list = this.cells.get(this.key(Math.floor(x / this.cellSize), Math.floor(z / this.cellSize)));
    if (!list) return 0; // fast path: nothing but flat ground in this cell
    let h = 0;
    for (const g of list) {
      if (x < g.minX || x > g.maxX || z < g.minZ || z > g.maxZ) continue;
      const y = GroundMap.heightOn(g, x, z);
      if (y > h) h = y;
    }
    return h;
  }

  /** Footstep surface of the highest rect under (x, z); mud on open ground. */
  surfaceAt(x: number, z: number): Surface {
    const list = this.cells.get(this.key(Math.floor(x / this.cellSize), Math.floor(z / this.cellSize)));
    let s: Surface = 'mud';
    if (!list) return s;
    let best = -1;
    for (const g of list) {
      if (x < g.minX || x > g.maxX || z < g.minZ || z > g.maxZ) continue;
      const y = GroundMap.heightOn(g, x, z);
      if (y >= best) {
        best = y;
        s = g.surface;
      }
    }
    return s;
  }

  clear(): void {
    this.rects.length = 0;
    this.cells.clear();
  }
}

// =============================================================================================
// Zone-cell visibility
// =============================================================================================

/** Static geometry is batched per CELL_SIZE-metre cell; whole cells are hidden beyond this range. */
export const CELL_SIZE = 30;
export const CELL_VIEW_RANGE = 110;

/**
 * Should a batch cell be drawn? Hidden when its nearest corner is farther than `range` from the
 * camera (frustum culling then handles what is left). Pure: unit-tested.
 */
export function cellVisible(cellCx: number, cellCz: number, camX: number, camZ: number, range = CELL_VIEW_RANGE, size = CELL_SIZE): boolean {
  const half = size / 2;
  const dx = Math.max(0, Math.abs(camX - cellCx) - half);
  const dz = Math.max(0, Math.abs(camZ - cellCz) - half);
  return dx * dx + dz * dz <= range * range;
}

// =============================================================================================
// MAP_LAYOUT — the 160 m × 160 m fortress map (x, z ∈ [−80, 80]; +Z is north, the entrance)
// =============================================================================================

export const FORTRESS = {
  bounds: 80,
  /** inner face of the bamboo palisade */
  palisade: 76,
  spawn: { x: 0, z: 66, yaw: 0 },
  zones: {
    1: { minX: -74, maxX: 74, minZ: 25, maxZ: 74 } as Rect, // outer courtyard: road, Sala Chan (E), lotus pond (W)
    2: { minX: -74, maxX: -18, minZ: -25, maxZ: 25 } as Rect, // Chedey graveyard & crypt
    3: { minX: 18, maxX: 74, minZ: -25, maxZ: 25 } as Rect, // Kuti compound
    4: { minX: -18, maxX: 18, minZ: -18, maxZ: 25 } as Rect, // Preah Vihear plaza
    trail: { minX: -4, maxX: 4, minZ: -72, maxZ: -18 } as Rect, // bamboo-lined river trail & dock
  },
} as const;

export type LayoutKind =
  | 'spawn'
  | 'gate'
  | 'building'
  | 'landmark'
  | 'offering'
  | 'manuscript'
  | 'relic'
  | 'oil'
  | 'coin'
  | 'incense'
  | 'quest'
  | 'hide'
  | 'npc'
  | 'puzzle';

export interface LayoutEntry {
  id: string;
  kind: LayoutKind;
  zone: 1 | 2 | 3 | 4 | 'trail';
  /** position on the old 90 m map (null = new on the fortress map) */
  old: readonly [number, number, number] | null;
  /** position on the 160 m fortress map */
  pos: readonly [number, number, number];
  note: string;
}

const L = (id: string, kind: LayoutKind, zone: LayoutEntry['zone'], old: LayoutEntry['old'], pos: LayoutEntry['pos'], note: string): LayoutEntry => ({ id, kind, zone, old, pos, note });

/**
 * Every gameplay object and landmark: where it was on the 90 m map and where it goes on the
 * fortress map. Phase 3 builds the world from this table; tests check it (bounds, zones, counts).
 * Raised items carry their support height: Sala Chan floor 0.6, Vihear terrace 0.4, Kuti floor 0.9.
 */
export const MAP_LAYOUT: readonly LayoutEntry[] = [
  // ---- spawn, gates, buildings ----
  L('spawn', 'spawn', 1, [0, 0, 38], [0, 0, 66], 'inside the entrance gate, facing −Z down the courtyard road'),
  L('gate_entrance', 'gate', 1, null, [0, 0, 73], 'Klaong Tvear entrance gate (sealed behind the player; set dressing)'),
  L('gate1', 'gate', 1, [0, 0, 15], [0, 0, 25], 'Klaong Tvear, Zone 1 → Vihear plaza; opens when the offerings are placed'),
  L('tray', 'puzzle', 1, [0, 0.9, 16], [0, 0.9, 26.4], 'Offering Tray, north face of Gate 1'),
  L('gate2', 'gate', 4, [-12, 0, 0], [-18, 0, 0], 'Klaong Tvear, plaza → graveyard (west)'),
  L('gate3', 'gate', 4, [12, 0, 0], [18, 0, 0], 'Klaong Tvear, plaza → Kuti compound (east)'),
  L('gate_back', 'gate', 4, [0, 0, -12], [0, 0, -18], 'Back Gate → river trail; opens at Chapter III'),
  L('vihear', 'building', 4, [0, 0, 0.5], [0, 0, 0.5], 'Preah Vihear on a 0.4 m terrace, front stair to the north (+Z)'),
  L('altar', 'puzzle', 4, [0, 0.4, 2], [0, 0.4, 2], 'Banishment Altar (relic order + candle defence)'),
  L('buddha', 'landmark', 4, [0, 0.4, -5], [0, 0.4, -5], 'Seated Buddha: never animated, damaged or approached by the spirit'),
  L('bell', 'landmark', 4, [-9.2, 0, 5.6], [-12.5, 0, 9], 'Bell tower (ringing it calls the spirit)'),
  L('sala_chan', 'building', 1, [-6, 0, 26], [28, 0, 48], 'Sala Chan 14 × 10 m on a 0.6 m terrace (replaces the old pavilion); holy ground within 8 m'),
  L('monk', 'npc', 1, [-6, 0, 26], [25, 0.6, 48], 'Old Monk, sheltering in the Sala Chan'),
  L('pond', 'landmark', 1, null, [-28, 0, 46], 'Lotus pond 22 × 14 m with a wooden bridge (deck 0.5 m) along z = 46'),
  L('banyan', 'landmark', 1, [13, 0, 28.5], [10, 0, 34], 'Banyan tree with offerings'),
  L('shrine1', 'landmark', 1, [-19.6, 0, 40.2], [-44, 0, 62], 'Spirit shrine (rest point / checkpoint)'),
  L('well', 'landmark', 1, [-12.6, 0, 31.6], [-12, 0, 54], 'Old well'),
  L('crypt', 'building', 2, [-37, 0, 0], [-64, 0, 0], 'Zodiac Crypt, interior x −68.5…−59.5, z −4…4'),
  L('zodiac', 'puzzle', 2, [-32.2, 1.2, 0], [-59.2, 1.2, 0], 'Zodiac stone lock on the crypt door'),
  L('broken_stupa', 'landmark', 2, [-26.4, 0, 12.3], [-46.4, 0, 17.3], 'Broken-top Chedey (rosary beside it)'),
  L('tall_chedey', 'landmark', 2, null, [-40, 0, 2], 'Tallest Chedey spire: orientation landmark'),
  L('shrine3', 'landmark', 3, [16.2, 0, -12.9], [24, 0, -20], 'Spirit shrine (rest point / checkpoint)'),
  L('kuti1', 'building', 3, [30, 0, -8], [46, 0, 16], 'Kuti 1 (northernmost): Holy Water Bowl'),
  L('kuti2', 'building', 3, [21, 0, 6], [30, 0, 6], 'Kuti 2: Manuscript VI'),
  L('kuti3', 'building', 3, [37, 0, 4], [60, 0, 4], 'Kuti 3: Manuscript VII'),
  L('kuti4', 'building', 3, null, [36, 0, -13], 'Kuti 4 (new): oil jar'),
  L('kuti5', 'building', 3, null, [58, 0, -15], 'Kuti 5 (new): incense, wardrobe'),
  L('dock', 'landmark', 'trail', [-1.75, 0.2, -38.2], [-1.75, 0.2, -66.5], 'Riverside dock'),
  L('boat', 'puzzle', 'trail', [0, 0.2, -38], [0, 0.2, -70], 'Escape boat (ending trigger)'),
  // ---- Chapter I: offerings ----
  L('offer_incense', 'offering', 1, [8, 0.9, 30], [9.4, 0.9, 35.6], 'on the banyan altar stone'),
  L('offer_candle', 'offering', 1, [-10, 0.5, 20], [-14, 0.5, 31], 'on a low stone by the west walkway'),
  L('offer_lotus', 'offering', 1, [11, 0.6, 18], [-17, 0.6, 41.5], 'on the pond rim, by the bridge head'),
  // ---- manuscripts ----
  L('ms1', 'manuscript', 1, [-3.2, 0.95, 27.4], [-3.2, 0.95, 57.4], 'reading stand beside the courtyard road'),
  L('ms2', 'manuscript', 1, [13.6, 0.62, 35.2], [31.5, 1.22, 50.2], 'inside the Sala Chan, on a serving table'),
  L('ms3', 'manuscript', 2, [-19.5, 0.62, 9.5], [-29.5, 0.62, 14.5], 'graveyard, east rows'),
  L('ms4', 'manuscript', 2, [-26.5, 0.62, -4.6], [-44.5, 0.62, -8.6], 'graveyard, centre of the labyrinth'),
  L('ms5', 'manuscript', 2, [-38.4, 0.82, 2.2], [-57.4, 0.82, 5.2], 'outside the crypt door'),
  L('ms6', 'manuscript', 3, [21, 1.36, 7.6], [30, 1.56, 7.6], 'Kuti 2 table'),
  L('ms7', 'manuscript', 3, [37.6, 1.36, 5.6], [60.6, 1.56, 5.6], 'Kuti 3 table'),
  L('ms8', 'manuscript', 3, [17.4, 0.62, -12.2], [26.4, 0.62, -18.2], 'outdoors by the shrine'),
  // ---- relics & quest ----
  L('relic_holyWater', 'relic', 3, [30, 1.3, -8], [46, 1.5, 16], 'Holy Water Bowl, Kuti 1 table'),
  L('relic_yantra', 'relic', 2, [-22, 0.8, -10], [-36, 0.8, -17], 'Yantra pedestal'),
  L('relic_mirror', 'relic', 2, [-38.5, 0.9, -1.5], [-65.5, 0.9, -1.5], 'Bronze Mirror, inside the crypt'),
  L('rosary', 'quest', 2, [-26, 0.3, 10], [-46, 0.3, 15], 'Old Monk’s rosary by the broken Chedey'),
  // ---- oil jars: 5 → 7 (longer walks) ----
  L('oil1', 'oil', 1, [11.3, 0, 28.5], [33, 0.6, 45], 'inside the Sala Chan'),
  L('oil2', 'oil', 2, [-19, 0, -1.5], [-26, 0, -2.5], 'graveyard entrance'),
  L('oil3', 'oil', 2, [-37.5, 0, 12.5], [-56, 0, 18.5], 'graveyard north-west'),
  L('oil4', 'oil', 3, [19.2, 0.7, 4.4], [28, 0.9, 4.4], 'Kuti 2 veranda'),
  L('oil5', 'oil', 3, [40, 0, -12], [62, 0, -8], 'compound south-east'),
  L('oil6', 'oil', 1, null, [-36, 0, 52], 'west bank of the lotus pond (new)'),
  L('oil7', 'oil', 3, null, [36, 0.9, -11.4], 'Kuti 4 veranda (new)'),
  // ---- cursed coins at the hacked palisade gaps: 2 + 3 + 3 ----
  L('coin0', 'coin', 1, [-18.2, 0, 37.6], [-52, 0, 72.6], 'north palisade gap, west'),
  L('coin1', 'coin', 1, [19.6, 0, 19], [54, 0, 72.6], 'north palisade gap, east'),
  L('coin2', 'coin', 2, [-41.2, 0, -13.2], [-72.6, 0, -14], 'west palisade gap, south'),
  L('coin3', 'coin', 2, [-30.8, 0, 13.4], [-72.6, 0, 16], 'west palisade gap, north'),
  L('coin4', 'coin', 2, [-13.6, 0, -10.2], [-40, 0, -23.6], 'graveyard south hedge gap'),
  L('coin5', 'coin', 3, [41.6, 0, 11.6], [72.6, 0, 12], 'east palisade gap, north'),
  L('coin6', 'coin', 3, [14.6, 0, -6.8], [44, 0, -23.6], 'compound south hedge gap'),
  L('coin7', 'coin', 3, [34.2, 0, -13.2], [72.6, 0, -16], 'east palisade gap, south'),
  // ---- sacred incense sticks: 2 per zone ----
  L('inc1a', 'incense', 1, [-4.6, 0.05, 34.6], [-5, 0.05, 44], 'courtyard road'),
  L('inc1b', 'incense', 1, [20.4, 0.05, 25.2], [40, 0.05, 36], 'Sala Chan plaza'),
  L('inc2a', 'incense', 2, [-15.2, 0.05, -3.8], [-24, 0.05, -8], 'graveyard east'),
  L('inc2b', 'incense', 2, [-27.8, 0.05, -6.6], [-50, 0.05, -12], 'graveyard west'),
  L('inc3a', 'incense', 3, [26.4, 0.05, -2.8], [42, 0.05, -2], 'compound boardwalk'),
  L('inc3b', 'incense', 3, [16.2, 0.05, -8.2], [58, 0.9, -13.4], 'Kuti 5 veranda'),
  // ---- hiding spots ----
  L('hide_z1a', 'hide', 1, [-18.5, 0, 30], [-40, 0, 34], 'bamboo thicket'),
  L('hide_z1b', 'hide', 1, [19.6, 0, 35.4], [16, 0, 58], 'bamboo thicket'),
  L('hide_z2a', 'hide', 2, [-14.8, 0, -12.5], [-23, 0, -20], 'bamboo thicket'),
  L('hide_z2b', 'hide', 2, [-33, 0, 12.8], [-50, 0, 21], 'bamboo thicket'),
  L('hide_z2c', 'hide', 2, [-40, 0, -7.5], [-62, 0, -12], 'bamboo thicket'),
  L('hide_z3a', 'hide', 3, [14.8, 0, 12.5], [22, 0, 20], 'bamboo thicket'),
  L('hide_k1', 'hide', 3, [32.2, 0.7, -10], [48.2, 0.9, 14], 'Kuti 1 wardrobe'),
  L('hide_k2', 'hide', 3, [23.3, 0.7, 8], [32.3, 0.9, 8], 'Kuti 2 wardrobe'),
  L('hide_k3', 'hide', 3, [35, 0.7, 6], [58, 0.9, 6], 'Kuti 3 wardrobe'),
  L('hide_k4', 'hide', 3, null, [38.2, 0.9, -15], 'Kuti 4 wardrobe (new)'),
  L('hide_k5', 'hide', 3, null, [60.2, 0.9, -17], 'Kuti 5 wardrobe (new)'),
];

/** Which fortress zone a ground point is in (0 = none). */
export function fortressZoneOf(x: number, z: number): 0 | 1 | 2 | 3 | 4 | 'trail' {
  for (const key of [4, 1, 2, 3, 'trail'] as const) {
    if (inRect(FORTRESS.zones[key], x, z)) return key;
  }
  return 0;
}

export interface World {
  readonly root: THREE.Group;
  /** half-size of the playable square: the player is kept within ±(bounds − 0.5) */
  readonly bounds: number;
  readonly colliders: ColliderGrid;
  readonly interactables: Interactable[];
  readonly hidingSpots: HidingSpot[];
  readonly nodes: WaypointNode[];
  /** Stone guardian statues (they turn toward you when unseen, at low oil). Never the Buddha. */
  readonly statues: THREE.Object3D[];
  /** Where seeded items were placed this run (debug / tests). */
  readonly placements: ReadonlyMap<string, SpawnSpot>;
  /** Ghost collision filter, aware of sanctuaries (crypt, Vihara before Ch.2 / during ritual). */
  ghostFilter(altarAttack: boolean): ColliderFilter;
  rebuildGraph(): void;
  groundHeight(x: number, z: number): number;
  surfaceAt(x: number, z: number): Surface;
  update(dt: number, time: number, camera: THREE.Camera): void;
  dispose(): void;
}

interface GateModel {
  id: GateId;
  collider: AABB;
  leaves: { pivot: THREE.Object3D; openAngle: number }[];
  slab: THREE.Object3D | null;
  slabOpenOffset: number;
  open: boolean;
  t: number;
}

// =============================================================================================
// Deterministic RNG
// =============================================================================================

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Static batches use a 30 m cell grid so the torch's cube-shadow faces and the camera can cull them. */
function cellOf(x: number, z: number): string {
  return `c${Math.floor((x + 45) / CELL_SIZE)}_${Math.floor((z + 45) / CELL_SIZE)}`;
}

interface BatchCell {
  group: THREE.Group;
  /** cell centre (NaN for custom chunks that are always drawn) */
  x: number;
  z: number;
}

/** Centre of a batch cell from its key (see cellOf). */
function cellCentre(key: string): { x: number; z: number } {
  const m = /^c(-?\d+)_(-?\d+)/.exec(key);
  return { x: (Number(m?.[1] ?? 0) + 0.5) * CELL_SIZE - 45, z: (Number(m?.[2] ?? 0) + 0.5) * CELL_SIZE - 45 };
}

/** Thin trim and flat decals never cast torch shadows (saves shadow-pass triangles). */
const NO_SHADOW_MATS = new Set<MatKey>(['gold', 'water', 'mud', 'yantra', 'woven', 'palm', 'wax']);

/** Vegetation instancing chunks (per zone). */
// =============================================================================================
// Seeded spawn placement (Nightmare Mode) — pure & unit-tested
// =============================================================================================

export type SpawnSpot = readonly [number, number, number];

export interface SpawnPool {
  /** pickup id */
  id: string;
  /** zone the item must stay in (1 courtyard, 2 graveyard, 3 kuti quarters) */
  zone: 1 | 2 | 3;
  /** candidate spots; index 0 is the canonical (Story Mode) placement */
  spots: readonly SpawnSpot[];
}

/** Candidate pools (≥ 4 spots each). Manuscripts and relics are always fixed. */
export const SPAWN_POOLS: readonly SpawnPool[] = [
  // offerings (Zone 1)
  { id: 'offer_incense', zone: 1, spots: [[8, 0.9, 30], [14.6, 0.05, 33.4], [-14.0, 0.05, 23.6], [4.6, 0.05, 36.6], [-4.4, 0.05, 41.4]] },
  { id: 'offer_candle', zone: 1, spots: [[-10, 0.5, 20], [17.4, 0.05, 18.6], [-20.2, 0.05, 34.4], [5.6, 0.05, 25.6], [-3.8, 0.05, 18.8]] },
  { id: 'offer_lotus', zone: 1, spots: [[11, 0.6, 18], [-16.6, 0.05, 28.6], [9.2, 0.05, 38.4], [-4.6, 0.05, 32.2], [15.2, 0.05, 24.8]] },
  // oil jars: 1 in Zone 1, 2 in Zone 2, 2 in Zone 3
  { id: 'oil1', zone: 1, spots: [[11.3, 0, 28.5], [-20.0, 0, 22.6], [19.8, 0, 39.0], [-6.6, 0, 36.8]] },
  { id: 'oil2', zone: 2, spots: [[-19, 0, -1.5], [-36.6, 0, -13.4], [-29.6, 0, 4.4], [-17.2, 0, 13.2]] },
  { id: 'oil3', zone: 2, spots: [[-37.5, 0, 12.5], [-30.8, 0, -12.6], [-22.6, 0, 13.6], [-13.8, 0, 6.6]] },
  { id: 'oil4', zone: 3, spots: [[19.2, 0.7, 4.4], [41.6, 0, 0.6], [25.6, 0, -13.4], [33.2, 0, 8.6]] },
  { id: 'oil5', zone: 3, spots: [[40, 0, -12], [36.6, 0, 13.4], [28.6, 0, 8.8], [15.4, 0, 9.4]] },
  // sacred incense sticks (ward fuel): 2 per zone
  { id: 'inc1a', zone: 1, spots: [[-4.6, 0.05, 34.6], [16.2, 0.05, 31.8], [-13.6, 0.05, 38.8], [6.8, 0.05, 19.6]] },
  { id: 'inc1b', zone: 1, spots: [[20.4, 0.05, 25.2], [-20.6, 0.05, 27.0], [3.8, 0.05, 41.8], [-7.6, 0.05, 17.4]] },
  { id: 'inc2a', zone: 2, spots: [[-15.2, 0.05, -3.8], [-32.6, 0.05, 7.4], [-40.6, 0.05, 13.2], [-23.6, 0.05, -13.6]] },
  { id: 'inc2b', zone: 2, spots: [[-27.8, 0.05, -6.6], [-18.6, 0.05, 4.6], [-36.8, 0.05, -5.6], [-14.0, 0.05, 10.2]] },
  { id: 'inc3a', zone: 3, spots: [[26.4, 0.05, -2.8], [18.8, 0.05, 11.8], [41.2, 0.05, 8.8], [32.6, 0.05, -12.4]] },
  { id: 'inc3b', zone: 3, spots: [[16.2, 0.05, -8.2], [38.6, 0.05, -5.6], [24.8, 0.05, 12.4], [35.8, 0.05, 10.2]] },
];

/** Which zone a ground point is in (0 = none of the item zones). */
export function zoneOf(x: number, z: number): 0 | 1 | 2 | 3 | 4 {
  if (z > 15 && z < 44 && Math.abs(x) < 22.5) return 1;
  if (z > -15 && z < 15 && x < -12 && x > -44) return 2;
  if (z > -15 && z < 15 && x > 12 && x < 44) return 3;
  if (z > -12 && z < 15 && Math.abs(x) < 12) return 4;
  return 0;
}

/** Deterministic PRNG (mulberry32). Same seed → same sequence. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Flood-fill walkable ground from `start` on a 0.5 m grid (player-sized clearance), with every
 * gate collider treated as open. Returns a lookup "is there walkable ground within r of (x,z)".
 */
export function reachability(grid: ColliderGrid, start: Vec2Like, bounds = 44.5, step = 0.5): (x: number, z: number, r?: number) => boolean {
  const gates = grid.boxes.filter((b) => b.tag.startsWith('gate:'));
  const saved = gates.map((g) => g.enabled);
  for (const g of gates) g.enabled = false;
  const n = Math.round((bounds * 2) / step) + 1;
  const seen = new Uint8Array(n * n);
  const idx = (x: number, z: number) => Math.round((z + bounds) / step) * n + Math.round((x + bounds) / step);
  const free = (x: number, z: number) => !grid.circleBlocked(x, z, 0.3, PLAYER_FILTER);
  const queue: number[] = [];
  const s0 = idx(start.x, start.z);
  if (free(start.x, start.z)) {
    seen[s0] = 1;
    queue.push(s0);
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const c = queue[qi]!;
    const cx = (c % n) * step - bounds;
    const cz = Math.floor(c / n) * step - bounds;
    for (const [dx, dz] of [
      [step, 0],
      [-step, 0],
      [0, step],
      [0, -step],
    ] as const) {
      const x = cx + dx;
      const z = cz + dz;
      if (Math.abs(x) > bounds || Math.abs(z) > bounds) continue;
      const k = idx(x, z);
      if (seen[k] || !free(x, z)) continue;
      seen[k] = 1;
      queue.push(k);
    }
  }
  gates.forEach((g, i) => (g.enabled = saved[i] ?? true));
  return (x, z, r = 1.2) => {
    for (let dz = -r; dz <= r + 1e-6; dz += step) {
      for (let dx = -r; dx <= r + 1e-6; dx += step) {
        const px = x + dx;
        const pz = z + dz;
        if (Math.abs(px) > bounds || Math.abs(pz) > bounds) continue;
        if (seen[idx(px, pz)]) return true;
      }
    }
    return false;
  };
}

/**
 * Validator: the spot is inside its zone, not inside geometry (ground items need player-sized
 * clearance; raised items sit on a support), and walkable ground is reachable within reach.
 */
export function validSpot(grid: ColliderGrid, reach: (x: number, z: number, r?: number) => boolean, spot: SpawnSpot, zone: number): boolean {
  const [x, y, z] = spot;
  if (zoneOf(x, z) !== zone) return false;
  const raised = y > 0.3;
  if (!raised && grid.circleBlocked(x, z, 0.32, PLAYER_FILTER)) return false;
  return reach(x, z, raised ? 1.4 : 0.8);
}

/**
 * Choose one spot per pool. Story: the canonical spot. Nightmare: a seeded pick; invalid spots
 * are skipped deterministically (next candidate), falling back to the canonical spot.
 */
export function pickPlacements(pools: readonly SpawnPool[], seed: number, randomize: boolean, isValid: (spot: SpawnSpot, zone: number) => boolean): Map<string, SpawnSpot> {
  const out = new Map<string, SpawnSpot>();
  const rnd = seededRandom(seed);
  for (const pool of pools) {
    const canonical = pool.spots[0]!;
    if (!randomize) {
      out.set(pool.id, canonical);
      continue;
    }
    const start = Math.floor(rnd() * pool.spots.length);
    let chosen: SpawnSpot = canonical;
    for (let k = 0; k < pool.spots.length; k++) {
      const spot = pool.spots[(start + k) % pool.spots.length]!;
      if (isValid(spot, pool.zone)) {
        chosen = spot;
        break;
      }
    }
    out.set(pool.id, chosen);
  }
  return out;
}

function chunkOf(x: number, z: number): string {
  if (z > 15) return 'z1';
  if (z < -12) return 'path';
  if (x < -12) return 'z2';
  if (x > 12) return 'z3';
  return 'z4';
}

// =============================================================================================
// Static batcher
// =============================================================================================

class StaticBatcher {
  private readonly buckets = new Map<string, { mat: MatKey; cast: boolean; geos: THREE.BufferGeometry[] }>();
  /** depth-only shadow proxies on a 15 m grid (independent of the visual cells) */
  private readonly proxyParts = new Map<string, THREE.BufferGeometry[]>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly p = new THREE.Vector3();

  add(parts: Part[], x: number, y: number, z: number, ry = 0, cast = true, chunk = cellOf(x, z)): void {
    this.e.set(0, ry, 0);
    this.q.setFromEuler(this.e);
    this.p.set(x, y, z);
    this.m.compose(this.p, this.q, this.one);
    for (const part of parts) {
      part.geo.applyMatrix4(this.m);
      const castPart = cast && !NO_SHADOW_MATS.has(part.mat);
      const mat = foldTint(part);
      const key = `${chunk}|${mat}|${castPart ? 1 : 0}`;
      let b = this.buckets.get(key);
      if (!b) {
        b = { mat, cast: castPart, geos: [] };
        this.buckets.set(key, b);
      }
      b.geos.push(part.geo);
      if (castPart) {
        const key2 = `p${Math.floor((x + 45) / 15)}_${Math.floor((z + 45) / 15)}`;
        const lean = new THREE.BufferGeometry();
        lean.setAttribute('position', part.geo.getAttribute('position'));
        if (part.geo.index) lean.setIndex(part.geo.index);
        const list = this.proxyParts.get(key2) ?? [];
        list.push(lean);
        this.proxyParts.set(key2, list);
      }
    }
  }

  /**
   * Visible meshes are merged per (cell, material). The torch's cube shadow would re-draw each of
   * those per face, so shadows instead come from ONE merged depth proxy per cell that lives only
   * on SHADOW_LAYER (the main camera never draws it).
   */
  /**
   * Merge the buckets into meshes. Visual meshes are grouped per cell so a whole cell can be
   * hidden at once (zone-cell visibility); returns those groups with their cell centres.
   */
  build(factory: PropFactory, parent: THREE.Object3D, proxyMaterial: THREE.Material): BatchCell[] {
    const cells = new Map<string, BatchCell>();
    for (const [key, b] of this.buckets) {
      const geo = mergeGeometries(b.geos);
      const mesh = new THREE.Mesh(geo, factory.mats[b.mat]);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      const cellKey = key.split('|')[0] ?? '';
      let cell = cells.get(cellKey);
      if (!cell) {
        const group = new THREE.Group();
        group.name = `cell:${cellKey}`;
        group.matrixAutoUpdate = false;
        parent.add(group);
        // custom chunk keys (not a grid cell) are never distance-hidden
        cell = { group, ...(/^c-?\d+_-?\d+$/.test(cellKey) ? cellCentre(cellKey) : { x: Number.NaN, z: Number.NaN }) };
        cells.set(cellKey, cell);
      }
      cell.group.add(mesh);
    }
    for (const list of this.proxyParts.values()) {
      const proxy = new THREE.Mesh(mergeGeometries(list), proxyMaterial);
      proxy.castShadow = true;
      proxy.receiveShadow = false;
      proxy.layers.set(SHADOW_LAYER);
      proxy.matrixAutoUpdate = false;
      proxy.updateMatrix();
      parent.add(proxy);
    }
    this.buckets.clear();
    this.proxyParts.clear();
    return [...cells.values()];
  }
}

// =============================================================================================
// Builder
// =============================================================================================

interface InstanceBuckets {
  stalks: Map<string, THREE.Matrix4[]>;
  leaves: Map<string, THREE.Matrix4[]>;
  grass: Map<string, THREE.Matrix4[]>;
}

export function buildWorld(state: GameState): World {
  const root = new THREE.Group();
  root.name = 'world';
  const factory = new PropFactory();
  const colliders = new ColliderGrid(4);
  const batch = new StaticBatcher();
  const interactables: Interactable[] = [];
  const hidingSpots: HidingSpot[] = [];
  const grounds = new GroundMap();
  const rand = mulberry32(1594);
  const inst: InstanceBuckets = { stalks: new Map(), leaves: new Map(), grass: new Map() };
  const disposers: (() => void)[] = [];
  const offs: (() => void)[] = [];
  const updaters: ((dt: number, t: number, cam: THREE.Camera) => void)[] = [];
  const gates = new Map<GateId, GateModel>();

  const pushInst = (map: Map<string, THREE.Matrix4[]>, chunk: string, m: THREE.Matrix4) => {
    let arr = map.get(chunk);
    if (!arr) {
      arr = [];
      map.set(chunk, arr);
    }
    arr.push(m);
  };

  const box = (minX: number, maxX: number, minZ: number, maxZ: number, mask: ColliderMask = 'all', tag = ''): AABB =>
    colliders.add(minX, maxX, minZ, maxZ, mask, tag);
  const boxAt = (x: number, z: number, hw: number, hd: number, tag = ''): AABB => box(x - hw, x + hw, z - hd, z + hd, 'all', tag);

  // ---------------------------------------------------------------------------------------
  // Vegetation helpers
  // ---------------------------------------------------------------------------------------
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  const tmpP = new THREE.Vector3();
  const tmpS = new THREE.Vector3();

  const stalk = (x: number, z: number, h: number, chunk: string) => {
    tmpE.set((rand() - 0.5) * 0.12, rand() * Math.PI * 2, (rand() - 0.5) * 0.12);
    tmpQ.setFromEuler(tmpE);
    const w = 0.85 + rand() * 0.5;
    tmpS.set(w, h, w);
    tmpP.set(x, 0, z);
    pushInst(inst.stalks, chunk, new THREE.Matrix4().compose(tmpP, tmpQ, tmpS));
    const leafCount = 2 + Math.floor(rand() * 2);
    for (let i = 0; i < leafCount; i++) {
      const ly = h * (0.5 + rand() * 0.45);
      tmpE.set((rand() - 0.5) * 0.4, rand() * Math.PI * 2, (rand() - 0.5) * 0.4);
      tmpQ.setFromEuler(tmpE);
      const s = 1.6 + rand() * 1.6;
      tmpS.set(s, s * 1.1, s);
      tmpP.set(x + (rand() - 0.5) * 0.6, ly, z + (rand() - 0.5) * 0.6);
      pushInst(inst.leaves, chunk, new THREE.Matrix4().compose(tmpP, tmpQ, tmpS));
    }
  };

  const clump = (x: number, z: number, n: number, spread: number, hMin = 6, hMax = 10) => {
    const chunk = chunkOf(x, z);
    for (let i = 0; i < n; i++) {
      stalk(x + (rand() - 0.5) * spread, z + (rand() - 0.5) * spread, hMin + rand() * (hMax - hMin), chunk);
    }
  };

  /** Impassable bamboo wall from (x0,z0) to (x1,z1) (axis aligned). */
  const bambooWall = (x0: number, z0: number, x1: number, z1: number, thick = 1.8) => {
    box(Math.min(x0, x1) - (x0 === x1 ? thick / 2 : 0), Math.max(x0, x1) + (x0 === x1 ? thick / 2 : 0), Math.min(z0, z1) - (z0 === z1 ? thick / 2 : 0), Math.max(z0, z1) + (z0 === z1 ? thick / 2 : 0), 'all', 'bamboo');
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.ceil(len / 1.15);
    const nx = z0 === z1 ? 0 : 1;
    const nz = z0 === z1 ? 1 : 0;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = x0 + (x1 - x0) * t;
      const z = z0 + (z1 - z0) * t;
      for (const off of [-0.45, 0.45]) {
        const j = (rand() - 0.5) * 0.4;
        clump(x + nx * (off * thick + j), z + nz * (off * thick + j), 3 + Math.floor(rand() * 3), 0.7);
      }
    }
  };

  /** Bamboo thicket hiding spot: a ring of stalks around a hollow centre. */
  const thicket = (id: string, x: number, z: number, exitX: number, exitZ: number, viewYaw: number) => {
    box(x - 1.1, x + 1.1, z - 1.1, z + 1.1, 'all', 'thicket');
    const chunk = chunkOf(x, z);
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + rand() * 0.2;
      const r = 0.85 + rand() * 0.35;
      stalk(x + Math.cos(a) * r, z + Math.sin(a) * r, 7 + rand() * 4, chunk);
    }
    const spot: HidingSpot = { id, kind: 'bamboo', x, z, eyeY: 1.55, viewYaw, exitX, exitZ };
    hidingSpots.push(spot);
    interactables.push({
      id,
      position: new THREE.Vector3(x, 1.3, z),
      radius: 1.25,
      get prompt() {
        return PROMPTS.hideBamboo;
      },
      canInteract: (s) => !s.player.isHidden,
      onInteract: () => hideRequest(spot),
    });
  };

  const hideRequest = (spot: HidingSpot) => state.events.emit('hideRequest', { spotId: spot.id });

  // ---------------------------------------------------------------------------------------
  // Ground & paths
  // ---------------------------------------------------------------------------------------
  {
    const g = new THREE.PlaneGeometry(96, 96, 1, 1);
    g.rotateX(-Math.PI / 2);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 96 * 0.2, uv.getY(i) * 96 * 0.2);
    const ground = new THREE.Mesh(g, factory.mats.ground);
    ground.receiveShadow = true;
    ground.matrixAutoUpdate = false;
    ground.updateMatrix();
    root.add(ground);
    factory.ownGeo(g);
  }
  const slabPath = (minX: number, maxX: number, minZ: number, maxZ: number, mat: MatKey = 'stone') => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    batch.add([{ geo: boxGeo(w, 0.04, d, mat), mat }], (minX + maxX) / 2, 0.02, (minZ + maxZ) / 2, 0, false);
    grounds.push({ minX, maxX, minZ, maxZ, y: 0, surface: 'stone' });
  };
  const mudPatch = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    batch.add([{ geo: boxGeo(maxX - minX, 0.02, maxZ - minZ, 'mud'), mat: 'mud' }], (minX + maxX) / 2, 0.01, (minZ + maxZ) / 2, 0, false);
  };
  mudPatch(-3.5, 3.5, 15.5, 42.5);
  slabPath(-1.3, 1.3, 15.5, 42);
  slabPath(-1.3, 1.3, 10.6, 15);
  slabPath(-12, -6.5, -1.1, 1.1);
  slabPath(6.5, 12, -1.1, 1.1);
  slabPath(-1.1, 1.1, -12, -8.5);
  mudPatch(-2.6, 2.6, -30, -12);
  mudPatch(-7.5, 7.5, -36.5, -30);
  slabPath(-31.5, -12.5, -1, 1, 'laterite');
  slabPath(12.5, 30, -1, 1, 'laterite');

  // ---------------------------------------------------------------------------------------
  // Enclosure: laterite walls with gates, bamboo boundaries
  // ---------------------------------------------------------------------------------------
  const lateriteWallX = (x0: number, x1: number, z: number) => {
    const len = x1 - x0;
    batch.add(factory.wall(len, 2.6, 0.6), (x0 + x1) / 2, 0, z, 0);
    box(x0, x1, z - 0.3, z + 0.3, 'all', 'wall');
  };
  const lateriteWallZ = (z0: number, z1: number, x: number) => {
    const len = z1 - z0;
    batch.add(factory.wall(len, 2.6, 0.6), x, 0, (z0 + z1) / 2, Math.PI / 2);
    box(x - 0.3, x + 0.3, z0, z1, 'all', 'wall');
  };

  const makeGate = (id: GateId, x: number, z: number, alongX: boolean) => {
    const ry = alongX ? 0 : Math.PI / 2;
    batch.add(factory.gateway(3.2), x, 0, z, ry);
    const collider = alongX ? box(x - 1.6, x + 1.6, z - 0.3, z + 0.3, 'all', `gate:${id}`) : box(x - 0.3, x + 0.3, z - 1.6, z + 1.6, 'all', `gate:${id}`);
    const holder = new THREE.Group();
    holder.position.set(x, 0, z);
    holder.rotation.y = ry;
    root.add(holder);
    const leaves: GateModel['leaves'] = [];
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 1.6, 0, 0);
      const leaf = factory.doorLeaf(1.6, 2.9);
      leaf.rotation.y = side < 0 ? 0 : Math.PI;
      pivot.add(leaf);
      holder.add(pivot);
      // Doors swing away from the courtyard side (toward -z local for gate1 / back gate).
      leaves.push({ pivot, openAngle: side * -1.45 });
    }
    const g: GateModel = { id, collider, leaves, slab: null, slabOpenOffset: 0, open: false, t: 0 };
    gates.set(id, g);
    return g;
  };

  // Zone 1 / Zone 4 boundary wall (z = 15) with Gate 1
  lateriteWallX(-43.3, -1.6, 15);
  lateriteWallX(1.6, 43.3, 15);
  makeGate('gate1', 0, 15, true);
  // Zone 4 side walls with Gate 2 (west) and Gate 3 (east)
  lateriteWallZ(-15.3, -1.6, -12);
  lateriteWallZ(1.6, 14.7, -12);
  lateriteWallZ(-15.3, -1.6, 12);
  lateriteWallZ(1.6, 14.7, 12);
  makeGate('gate2', -12, 0, false);
  makeGate('gate3', 12, 0, false);
  // Back wall (z = -12) with the back gate
  lateriteWallX(-11.7, -1.6, -12);
  lateriteWallX(1.6, 11.7, -12);
  makeGate('back', 0, -12, true);

  // Bamboo boundaries
  bambooWall(-22.5, 15.5, -22.5, 44); // zone 1 west
  bambooWall(22.5, 15.5, 22.5, 19.5); // zone 1 east (south part)
  bambooWall(22.5, 40.5, 22.5, 44); // zone 1 east (north part); a low fence between overlooks the paddy
  bambooWall(-22.5, 44, 22.5, 44); // zone 1 north
  bambooWall(-44, -16, -44, 15); // zone 2 west
  bambooWall(-44, -16, -12.5, -16); // zone 2 south
  bambooWall(44, -16, 44, 15); // zone 3 east
  bambooWall(12.5, -16, 44, -16); // zone 3 south
  bambooWall(-3.6, -12.5, -3.6, -30.5, 1.4); // back path west
  bambooWall(3.6, -12.5, 3.6, -30.5, 1.4); // back path east
  bambooWall(-8.7, -30.5, -8.7, -45, 1.4); // dock west
  bambooWall(8.7, -30.5, 8.7, -45, 1.4); // dock east
  bambooWall(-8.7, -30.5, -4.3, -30.5, 1.4);
  bambooWall(4.3, -30.5, 8.7, -30.5, 1.4);
  // filler groves beyond the walls for depth (no colliders needed — unreachable)
  for (let i = 0; i < 70; i++) {
    const side = rand();
    let x: number;
    let z: number;
    if (side < 0.3) {
      x = -44 + rand() * 20;
      z = -44 + rand() * 26;
    } else if (side < 0.6) {
      x = 12 + rand() * 32;
      z = -44 + rand() * 26;
    } else if (side < 0.8) {
      x = -44 + rand() * 20;
      z = 17 + rand() * 27;
    } else {
      x = 24 + rand() * 20;
      z = 17 + rand() * 27;
    }
    if (Math.abs(x) < 10 && z < -10) continue;
    if (x > 22 && x < 40 && z > 16) continue; // keep the paddy field open
    clump(x, z, 4, 1.6, 7, 12);
  }

  // River & dock
  {
    const wg = new THREE.PlaneGeometry(40, 10, 1, 1);
    wg.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(factory.ownGeo(wg), factory.mats.water);
    water.position.set(0, 0.05, -41.5);
    water.receiveShadow = true;
    root.add(water);
    const tex = factory.mats.water.map;
    updaters.push((dt) => {
      if (tex) tex.offset.x = (tex.offset.x + dt * 0.01) % 1;
    });
    batch.add([{ geo: boxGeo(1.7, 0.12, 5.4, 'wood'), mat: 'wood' }], -1.75, 0.14, -38.2, 0);
    for (const z of [-36, -38, -40.4]) {
      for (const x of [-2.5, -1.0]) batch.add([{ geo: cylGeo(0.07, 0.08, 1.1, 6, 'darkWood'), mat: 'darkWood' }], x, 0.1, z);
    }
    grounds.push({ minX: -2.6, maxX: -0.9, minZ: -40.9, maxZ: -35.5, y: 0.2, surface: 'wood' });
    box(-8.5, -2.6, -45, -36.6, 'all', 'river');
    box(-0.9, 8.5, -45, -36.6, 'all', 'river');
    box(-2.6, -0.9, -45, -40.9, 'all', 'river');
    // the boat
    const boat = factory.boat();
    boat.position.set(LAYOUT.boat.x, LAYOUT.boat.y, LAYOUT.boat.z);
    boat.rotation.y = 0.05;
    root.add(boat);
    updaters.push((_dt, t) => {
      boat.position.y = LAYOUT.boat.y + Math.sin(t * 0.9) * 0.04;
      boat.rotation.z = Math.sin(t * 0.7) * 0.03;
    });
    const lantern = factory.glowSprite(0xffb060, 1.2, 0.5);
    lantern.position.set(0.3, 1.1, -36.0);
    root.add(lantern);
    interactables.push({
      id: 'boat',
      position: new THREE.Vector3(LAYOUT.boat.x, 0.6, LAYOUT.boat.z),
      radius: 1.6,
      get prompt(): LocalizedText {
        return state.flags.backGateOpen ? PROMPTS.boardBoat : PROMPTS.boatBarred;
      },
      canInteract: () => true,
      onInteract: () => {
        if (state.flags.backGateOpen) state.events.emit('boardBoat');
      },
    });
  }

  // ---------------------------------------------------------------------------------------
  // Lanterns (landmark glows)
  // ---------------------------------------------------------------------------------------
  // All lantern flames + glows are drawn as two Points objects (2 draw calls for every lantern).
  const lanterns: { x: number; z: number; y: number; seed: number; snuff: number; dark: number }[] = [];
  const stoneLantern = (x: number, z: number) => {
    batch.add(factory.stoneLantern(), x, 0, z);
    boxAt(x, z, 0.32, 0.32, 'lantern');
    lanterns.push({ x, z, y: 1.36, seed: rand() * 100, snuff: -1, dark: 0 });
  };
  for (const z of [40, 31, 22]) {
    stoneLantern(-2.4, z);
    stoneLantern(2.4, z);
  }
  stoneLantern(-3.2, 12.2);
  stoneLantern(3.2, 12.2);
  stoneLantern(-14, 2.2);
  stoneLantern(14, 2.2);
  stoneLantern(-30.6, 3.2);
  stoneLantern(-1.6, -29.4);

  // ---------------------------------------------------------------------------------------
  // ZONE 1 — Outer Pagoda Courtyard
  // ---------------------------------------------------------------------------------------
  const stupaAt = (x: number, z: number, s: number, v: number, y = 0) => {
    batch.add(factory.stupa(s, v), x, y, z, (v * 0.7) % (Math.PI / 2));
    if (y === 0) boxAt(x, z, 1.15 * s, 1.15 * s, 'stupa');
  };
  stupaAt(-15, 36, 1.1, 0);
  stupaAt(15.8, 36.8, 1.0, 1);
  stupaAt(-16.5, 21.5, 0.9, 2);
  stupaAt(16.8, 22.5, 0.95, 3);
  stupaAt(-9, 41.2, 0.8, 1);
  stupaAt(9.5, 41.5, 0.8, 0);
  // pavilion (sala) and monk
  batch.add(factory.pavilion(), -10, 0, 26, 0);
  box(-12.3, -7.7, 24.2, 27.8, 'all', 'pavilion');
  const pavLamp = new THREE.PointLight(0xffa050, 0, 9, 2);
  pavLamp.position.set(-10, 2.6, 26);
  root.add(pavLamp);
  const pavGlow = factory.glowSprite(0xffb060, 1.4, 0.6);
  pavGlow.position.copy(pavLamp.position);
  root.add(pavGlow);
  // the Old Monk himself is an articulated NPC (ai/OldMonk.ts); the world keeps his collider
  boxAt(LAYOUT.monk.x, LAYOUT.monk.z, 0.4, 0.4, 'monk');
  // holy ground: the spirit never comes within 8 m of the pavilion (ghost-only blocker)
  box(LAYOUT.holyGround.minX, LAYOUT.holyGround.maxX, LAYOUT.holyGround.minZ, LAYOUT.holyGround.maxZ, 'ghost', 'holyGround');
  updaters.push((_dt, t) => {
    pavLamp.intensity = 6 + Math.sin(t * 7.3) * 0.6 + Math.sin(t * 13.1) * 0.4;
  });
  interactables.push({
    id: 'monk',
    position: new THREE.Vector3(LAYOUT.monk.x, 1.4, LAYOUT.monk.z),
    radius: 0.6,
    get prompt() {
      return PROMPTS.talkMonk;
    },
    canInteract: () => true,
    onInteract: () => state.events.emit('openMonk'),
  });

  // offerings platforms
  batch.add([{ geo: at(boxGeo(0.9, 0.88, 0.6, 'stone'), 0, 0.44, 0), mat: 'stone' }], 8, 0, 30);
  boxAt(8, 30, 0.45, 0.3, 'altarStone');
  batch.add([{ geo: at(boxGeo(0.6, 0.48, 0.6, 'stone'), 0, 0.24, 0), mat: 'stone' }], -10, 0, 20);
  boxAt(-10, 20, 0.3, 0.3, 'step');
  batch.add(
    [
      { geo: lathe([[0, 0], [0.9, 0], [1.0, 0.45], [0.95, 0.5], [0.85, 0.45], [0, 0.4]], 18, 'stone'), mat: 'stone' },
      { geo: at(new THREE.CircleGeometry(0.85, 18), 0, 0.5, 0, 0, -Math.PI / 2), mat: 'water' },
    ],
    11,
    0,
    18,
  );
  boxAt(11, 18, 0.9, 0.9, 'basin');
  // lectern for manuscript #1
  batch.add(factory.table(0.5, 0.4, 0.92), -3.2, 0, 27.4);
  boxAt(-3.2, 27.4, 0.25, 0.2, 'lectern');
  // stone slab for manuscript #2
  batch.add([{ geo: at(boxGeo(0.7, 0.6, 0.5, 'stone'), 0, 0.3, 0), mat: 'stone' }], 13.6, 0, 35.2);
  boxAt(13.6, 35.2, 0.35, 0.25, 'slab');
  // offering tray
  batch.add(factory.pedestal(0.85), LAYOUT.tray.x, 0, LAYOUT.tray.z);
  batch.add([{ geo: at(cylGeo(0.42, 0.38, 0.06, 16, 'wood'), 0, 0.88, 0), mat: 'wood' }], LAYOUT.tray.x, 0, LAYOUT.tray.z);
  boxAt(LAYOUT.tray.x, LAYOUT.tray.z, 0.3, 0.3, 'tray');
  thicket('hide_z1a', -18.5, 30, -16.6, 30, -Math.PI / 2);
  thicket('hide_z1b', 19.6, 35.4, 17.7, 35.4, Math.PI / 2);
  for (const [x, z] of [
    [-20, 17.5],
    [20, 17.5],
    [-6, 42],
    [6, 17.5],
  ] as const) {
    clump(x, z, 5, 1.2);
    boxAt(x, z, 0.75, 0.75, 'clump');
  }

  // ---------------------------------------------------------------------------------------
  // ZONE 4 — Main Vihara & Riverside approach
  // ---------------------------------------------------------------------------------------
  batch.add(factory.vihara(), 0, 0, 0, 0);
  grounds.push({ minX: -6.5, maxX: 6.5, minZ: -8.5, maxZ: 9.5, y: 0.4, surface: 'stone' });
  grounds.push({ minX: -2.1, maxX: 2.1, minZ: 9.5, maxZ: 10.8, y: 0.4, surface: 'stone', ramp: 'maxZ' });
  grounds.push({ minX: -4.85, maxX: 4.85, minZ: -6.85, maxZ: 7.35, y: 0.4, surface: 'wood' });
  // Vihara colliders: walls
  box(-5.15, -4.85, -7.15, 7.65, 'all', 'vihara');
  box(4.85, 5.15, -7.15, 7.65, 'all', 'vihara');
  box(-5.15, 5.15, -7.15, -6.85, 'all', 'vihara');
  box(-5.15, -1.4, 7.35, 7.65, 'all', 'vihara');
  box(1.4, 5.15, 7.35, 7.65, 'all', 'vihara');
  for (const z of [-7.6, -4.6, -1.6, 1.4, 4.4, 6.8, 9.0]) {
    boxAt(-6.1, z, 0.22, 0.22, 'pillar');
    boxAt(6.1, z, 0.22, 0.22, 'pillar');
  }
  for (const x of [-3.6, -1.8, 1.8, 3.6]) boxAt(x, 9.0, 0.22, 0.22, 'pillar');
  // the seated Buddha on his lotus throne, facing the entrance — a place of calm
  batch.add(factory.seatedBuddha(), LAYOUT.buddha.x, LAYOUT.buddha.y, LAYOUT.buddha.z, 0);
  box(-1.4, 1.4, -6.85, -3.95, 'all', 'buddha');
  // the spirit never touches the statue
  box(-2.6, 2.6, -6.85, -3.0, 'ghost', 'buddhaSanctum');
  // naga balustrades at the foot of the stairs
  boxAt(-2.3, 11.25, 0.32, 0.3, 'naga');
  boxAt(2.3, 11.25, 0.32, 0.3, 'naga');
  // altar & seal
  batch.add(factory.altar(), LAYOUT.altar.x, LAYOUT.altar.y, LAYOUT.altar.z);
  box(-1.3, 1.3, 1.25, 2.75, 'all', 'altar');
  const seal = factory.cursedSeal();
  seal.position.set(0, LAYOUT.altar.y + 0.95, LAYOUT.altar.z);
  root.add(seal);
  const sealGlow = seal.getObjectByName('sealGlow') as THREE.Sprite | undefined;
  const viharaLamp = new THREE.PointLight(0xffa860, 0, 11, 2);
  viharaLamp.position.set(0, 2.5, -2.4);
  root.add(viharaLamp);
  // sanctuary (ghost-only blocker): crypt always; Vihara interior before Ch.2 & during ritual
  const sanctuaryBox = box(LAYOUT.viharaInterior.minX, LAYOUT.viharaInterior.maxX, LAYOUT.viharaInterior.minZ, LAYOUT.viharaInterior.maxZ + 0.9, 'ghost', 'sanctuary');
  box(LAYOUT.cryptInterior.minX, -31.2, LAYOUT.cryptInterior.minZ, LAYOUT.cryptInterior.maxZ, 'ghost', 'crypt');
  // relic display on the altar (shown after the altar puzzle)
  const relicDisplay = new THREE.Group();
  {
    const hw = factory.holyWaterBowl();
    hw.position.set(-0.75, 0, 0);
    const yc = factory.yantraCloth();
    yc.position.set(0.0, 0, 0.1);
    const mr = factory.bronzeMirror();
    mr.position.set(0.0, 0.02, 0.05);
    mr.rotation.y = 0;
    const mirrorHolder = new THREE.Group();
    mirrorHolder.add(mr);
    mirrorHolder.position.set(0.0, 0, -0.25);
    relicDisplay.add(hw, yc, mirrorHolder);
    relicDisplay.position.set(LAYOUT.altar.x, LAYOUT.altar.y + 0.95, LAYOUT.altar.z);
    relicDisplay.visible = state.flags.altarSolved;
    root.add(relicDisplay);
  }
  // sacred candles
  const candles: SacredCandle[] = [];
  for (const c of LAYOUT.candleSpots) {
    batch.add(factory.candleStand(), c.x, LAYOUT.altar.y, c.z);
    boxAt(c.x, c.z, 0.2, 0.2, 'candleStand');
    const sc = factory.sacredCandle();
    sc.group.position.set(c.x, LAYOUT.altar.y + 1.05, c.z);
    root.add(sc.group);
    candles.push(sc);
  }
  LAYOUT.candleSpots.forEach((c, i) => {
    interactables.push({
      id: `candle${i}`,
      position: new THREE.Vector3(c.x, LAYOUT.altar.y + 1.3, c.z),
      radius: 0.45,
      get prompt() {
        return PROMPTS.relightCandle;
      },
      canInteract: (s) => s.ritual.active && s.ritual.candles[i] === 'out',
      onInteract: () => state.events.emit('relightCandle', { index: i }),
    });
  });
  interactables.push({
    id: 'altar',
    position: new THREE.Vector3(LAYOUT.altar.x, LAYOUT.altar.y + 1.0, LAYOUT.altar.z),
    radius: 0.9,
    get prompt(): LocalizedText {
      const s = state;
      if (s.chapter === 1) return PROMPTS.touchSeal;
      if (s.chapter === 2) return s.relics >= 3 ? PROMPTS.altarBegin : PROMPTS.altarNeeds;
      if (s.flags.ritualComplete) return PROMPTS.altarDone;
      if (s.ritual.active) return PROMPTS.altarActive;
      if (s.flags.altarSolved) return PROMPTS.altarBegin;
      return PROMPTS.altarPlace;
    },
    canInteract: (s) => s.chapter > 1 || s.flags.gate1Open,
    onInteract: () => {
      if (state.chapter === 1) state.events.emit('sealBroken');
      else state.events.emit('openAltar');
    },
  });
  // flanking stupas, tree and lanterns
  stupaAt(-8.8, 12, 0.85, 1);
  stupaAt(8.8, 12, 0.85, 2);
  stupaAt(-9, -9, 0.75, 0);
  batch.add(factory.tree(), 8.5, 0, -8.5);
  boxAt(8.5, -8.5, 0.7, 0.7, 'tree');
  {
    // tree canopy (instanced leaf cards share the bamboo leaf texture)
    for (let i = 0; i < 40; i++) {
      const a = rand() * Math.PI * 2;
      const r = rand() * 3.4;
      tmpE.set(rand() * 0.6, rand() * Math.PI * 2, rand() * 0.6);
      tmpQ.setFromEuler(tmpE);
      const s = 2.6 + rand() * 1.6;
      tmpS.set(s, s, s);
      tmpP.set(8.5 + Math.cos(a) * r, 5.5 + rand() * 2.5, -8.5 + Math.sin(a) * r);
      pushInst(inst.leaves, 'z4', new THREE.Matrix4().compose(tmpP, tmpQ, tmpS));
    }
  }

  // ---------------------------------------------------------------------------------------
  // ZONE 2 — Ancient Stupa Graveyard & crypt
  // ---------------------------------------------------------------------------------------
  const graveStupas: [number, number, number][] = [
    [-16, 7, 0.9],
    [-16, -7, 1.0],
    [-20, 12, 0.85],
    [-21, 1.5, 1.0],
    [-25, -5, 1.05],
    [-29, 7.5, 0.8],
    [-29, -9, 1.0],
    [-34, 10, 0.95],
    [-38.5, 8.2, 0.9],
    [-35, -10, 1.0],
    [-40, -11.5, 0.85],
    [-19, -12.8, 0.8],
    [-24, 6, 1.9],
  ];
  graveStupas.forEach(([x, z, s], i) => stupaAt(x, z, s, i));
  batch.add(factory.brokenStupa(), -26.4, 0, 12.3, 0.4);
  box(-27.45, -25.35, 11.25, 13.35, 'all', 'brokenStupa');
  // ruined laterite wall fragments
  batch.add(factory.wall(4, 1.6, 0.5), -27.25, 0, 3, Math.PI / 2);
  box(-27.5, -27.0, 1, 5, 'all', 'ruin');
  batch.add(factory.wall(4, 1.4, 0.5), -33, 0, -6.75, 0);
  box(-35, -31, -7, -6.5, 'all', 'ruin');
  batch.add(factory.wall(3.5, 1.2, 0.5), -14.6, 0, 1.8, Math.PI / 2);
  box(-14.85, -14.35, 0.05, 3.55, 'all', 'ruin');
  // crypt: laterite chamber with a stupa on top, door on the east (x = -32)
  {
    const cx0 = -42;
    const cx1 = -32;
    const H = 3.2;
    batch.add([{ geo: at(boxGeo(10, H, 0.5, 'laterite'), 0, H / 2, 0), mat: 'laterite' }], (cx0 + cx1) / 2, 0, 4.25);
    batch.add([{ geo: at(boxGeo(10, H, 0.5, 'laterite'), 0, H / 2, 0), mat: 'laterite' }], (cx0 + cx1) / 2, 0, -4.25);
    batch.add([{ geo: at(boxGeo(0.5, H, 9, 'laterite'), 0, H / 2, 0), mat: 'laterite' }], cx0 + 0.25, 0, 0);
    batch.add([{ geo: at(boxGeo(0.5, H, 3.4, 'laterite'), 0, H / 2, 0), mat: 'laterite' }], cx1 - 0.25, 0, 2.8);
    batch.add([{ geo: at(boxGeo(0.5, H, 3.4, 'laterite'), 0, H / 2, 0), mat: 'laterite' }], cx1 - 0.25, 0, -2.8);
    batch.add([{ geo: at(boxGeo(0.5, 0.9, 2.2, 'laterite'), 0, H - 0.45, 0), mat: 'laterite' }], cx1 - 0.25, 0, 0);
    batch.add([{ geo: at(boxGeo(10.6, 0.4, 9.6, 'stone'), 0, H + 0.2, 0), mat: 'stone' }], (cx0 + cx1) / 2, 0, 0);
    batch.add([{ geo: at(boxGeo(9.4, 0.04, 8, 'stone'), 0, 0.02, 0), mat: 'stone' }], (cx0 + cx1) / 2, 0, 0, 0, false);
    stupaAt(-37, 0, 1.25, 5, H + 0.4);
    grounds.push({ minX: -41.75, maxX: -32.25, minZ: -4, maxZ: 4, y: 0, surface: 'stone' });
    box(cx0, cx1, 4, 4.5, 'all', 'crypt');
    box(cx0, cx1, -4.5, -4, 'all', 'crypt');
    box(cx0, cx0 + 0.5, -4.5, 4.5, 'all', 'crypt');
    box(cx1 - 0.5, cx1, 1.1, 4.5, 'all', 'crypt');
    box(cx1 - 0.5, cx1, -4.5, -1.1, 'all', 'crypt');
    // zodiac plaque
    batch.add(
      [
        { geo: at(boxGeo(0.12, 1.1, 1.1, 'stone'), 0, 0, 0), mat: 'stone' },
        { geo: at(cylGeo(0.14, 0.14, 0.06, 12, 'bronze'), 0.07, 0.3, 0, 0, 0, Math.PI / 2), mat: 'bronze' },
        { geo: at(cylGeo(0.14, 0.14, 0.06, 12, 'bronze'), 0.07, 0, 0, 0, 0, Math.PI / 2), mat: 'bronze' },
        { geo: at(cylGeo(0.14, 0.14, 0.06, 12, 'bronze'), 0.07, -0.3, 0, 0, 0, Math.PI / 2), mat: 'bronze' },
      ],
      -31.7,
      1.4,
      2.4,
    );
    // sliding stone slab door
    const slabHolder = new THREE.Group();
    slabHolder.position.set(cx1 - 0.25, 0, 0);
    const slab = factory.cryptSlab(2.2, 2.3);
    slabHolder.add(slab);
    root.add(slabHolder);
    const collider = box(cx1 - 0.5, cx1, -1.1, 1.1, 'all', 'gate:crypt');
    gates.set('crypt', { id: 'crypt', collider, leaves: [], slab, slabOpenOffset: 2.15, open: false, t: 0 });
    // crypt interior: mirror pedestal & manuscript stand, faint eerie glow
    batch.add(factory.pedestal(0.9), -38.5, 0, -1.5);
    boxAt(-38.5, -1.5, 0.4, 0.4, 'pedestal');
    batch.add(factory.table(0.6, 0.4, 0.8), -38.4, 0, 2.2);
    boxAt(-38.4, 2.2, 0.3, 0.2, 'stand');
    const cryptGlow = factory.glowSprite(0x6ac8c0, 3, 0.18);
    cryptGlow.position.set(-38.5, 1.6, -1.5);
    root.add(cryptGlow);
    interactables.push({
      id: 'zodiac',
      position: new THREE.Vector3(-31.6, 1.4, 1.4),
      radius: 1.2,
      get prompt() {
        return PROMPTS.zodiacLock;
      },
      canInteract: (s) => !s.flags.cryptOpen && s.chapter >= 2,
      onInteract: () => state.events.emit('openZodiac'),
    });
  }
  // yantra pedestal
  batch.add(factory.pedestal(0.8), -22, 0, -10);
  boxAt(-22, -10, 0.4, 0.4, 'pedestal');
  thicket('hide_z2a', -14.8, -12.5, -14.8, -10.6, Math.PI);
  thicket('hide_z2b', -33, 12.8, -33, 10.8, 0);
  thicket('hide_z2c', -40, -7.5, -38.1, -7.5, -Math.PI / 2);
  for (const [x, z] of [
    [-42, 13.5],
    [-13.6, 13.6],
    [-42.2, -14.2],
    [-25, 14],
  ] as const) {
    clump(x, z, 5, 1.0);
    boxAt(x, z, 0.65, 0.65, 'clump');
  }

  // ---------------------------------------------------------------------------------------
  // ZONE 3 — Abandoned Kuti monk quarters
  // ---------------------------------------------------------------------------------------
  const KUTI_FLOOR = 0.7;
  interface KutiDef {
    cx: number;
    cz: number;
    flip: boolean;
    wardrobe: { x: number; z: number; exitX: number; exitZ: number; yaw: number; id: string };
    table: { x: number; z: number };
  }
  const kutis: KutiDef[] = [
    { cx: 30, cz: -8, flip: true, wardrobe: { x: 32.2, z: -10.0, exitX: 32.2, exitZ: -8.9, yaw: Math.PI, id: 'hide_k1' }, table: { x: 30, z: -8 } },
    { cx: 21, cz: 6, flip: false, wardrobe: { x: 23.3, z: 8.0, exitX: 23.3, exitZ: 6.9, yaw: 0, id: 'hide_k2' }, table: { x: 21, z: 7.6 } },
    { cx: 37, cz: 4, flip: false, wardrobe: { x: 35.0, z: 6.0, exitX: 35.0, exitZ: 4.9, yaw: 0, id: 'hide_k3' }, table: { x: 37.6, z: 5.6 } },
  ];
  for (const k of kutis) {
    const W = 6;
    const D = 5;
    const s = k.flip ? -1 : 1;
    const variant = kutis.indexOf(k);
    batch.add(factory.kuti(W, D, KUTI_FLOOR, variant === 1 ? 'roof' : 'thatch', variant === 0 ? 0.1 : variant === 2 ? -0.05 : 0), k.cx, 0, k.cz, k.flip ? Math.PI : 0);
    const T = 0.14;
    const bz = (lz: number) => k.cz + s * lz;
    // back wall
    box(k.cx - W / 2, k.cx + W / 2, bz(D / 2 - T), bz(D / 2), 'all', 'kuti');
    // side walls
    box(k.cx - W / 2, k.cx - W / 2 + T, bz(-D / 2), bz(D / 2), 'all', 'kuti');
    box(k.cx + W / 2 - T, k.cx + W / 2, bz(-D / 2), bz(D / 2), 'all', 'kuti');
    // front walls around the 1.4 m door
    box(k.cx - W / 2, k.cx - 0.7, bz(-D / 2), bz(-D / 2 + T), 'all', 'kuti');
    box(k.cx + 0.7, k.cx + W / 2, bz(-D / 2), bz(-D / 2 + T), 'all', 'kuti');
    grounds.push({ minX: k.cx - W / 2, maxX: k.cx + W / 2, minZ: Math.min(bz(-D / 2), bz(D / 2)), maxZ: Math.max(bz(-D / 2), bz(D / 2)), y: KUTI_FLOOR, surface: 'wood' });
    // entrance ramp/steps
    const r0 = bz(-D / 2);
    const r1 = bz(-D / 2 - 1.2);
    grounds.push({ minX: k.cx - 0.7, maxX: k.cx + 0.7, minZ: Math.min(r0, r1), maxZ: Math.max(r0, r1), y: KUTI_FLOOR, surface: 'wood', ramp: k.flip ? 'maxZ' : 'minZ' });
    for (let i = 0; i < 3; i++) {
      const h = KUTI_FLOOR * ((3 - i) / 3);
      batch.add([{ geo: at(boxGeo(1.3, h, 0.4, 'wood'), 0, h / 2, 0), mat: 'wood' }], k.cx, 0, bz(-D / 2 - 0.2 - i * 0.4));
    }
    // furniture
    batch.add(factory.table(1.0, 0.6, 0.6), k.table.x, KUTI_FLOOR, k.table.z);
    boxAt(k.table.x, k.table.z, 0.5, 0.3, 'table');
    batch.add(factory.wardrobe(), k.wardrobe.x, KUTI_FLOOR, k.wardrobe.z, k.wardrobe.yaw);
    boxAt(k.wardrobe.x, k.wardrobe.z, 0.55, 0.36, 'wardrobe');
    batch.add([{ geo: at(boxGeo(1.6, 0.02, 1.0, 'woven'), 0, 0.01, 0), mat: 'woven' }], k.cx - 1.4 * s, KUTI_FLOOR, k.cz + 0.6 * s, 0, false);
    const spot: HidingSpot = {
      id: k.wardrobe.id,
      kind: 'cabinet',
      x: k.wardrobe.x,
      z: k.wardrobe.z,
      eyeY: KUTI_FLOOR + 1.5,
      viewYaw: k.wardrobe.yaw,
      exitX: k.wardrobe.exitX,
      exitZ: k.wardrobe.exitZ,
    };
    hidingSpots.push(spot);
    interactables.push({
      id: spot.id,
      position: new THREE.Vector3(spot.x, KUTI_FLOOR + 1.1, spot.z),
      radius: 0.75,
      get prompt() {
        return PROMPTS.hideCabinet;
      },
      canInteract: (st) => !st.player.isHidden,
      onInteract: () => hideRequest(spot),
    });
  }
  // well, spirit house, slab for manuscript #8
  batch.add(
    [
      { geo: lathe([[0.9, 0], [0.95, 0], [0.95, 0.8], [0.75, 0.8], [0.75, 0.05], [0, 0.05]], 16, 'stone'), mat: 'stone' },
      { geo: at(boxGeo(0.1, 1.6, 0.1, 'darkWood'), 0.85, 0.8, 0), mat: 'darkWood' },
      { geo: at(boxGeo(0.1, 1.6, 0.1, 'darkWood'), -0.85, 0.8, 0), mat: 'darkWood' },
      { geo: at(boxGeo(1.9, 0.1, 0.12, 'darkWood'), 0, 1.6, 0), mat: 'darkWood' },
    ],
    27,
    0,
    1.5,
  );
  boxAt(27, 1.5, 0.95, 0.95, 'well');
  batch.add(factory.spiritHouse(), 16.2, 0, -12.9);
  boxAt(16.2, -12.9, 0.4, 0.4, 'spiritHouse');
  batch.add([{ geo: at(boxGeo(0.7, 0.6, 0.5, 'stone'), 0, 0.3, 0), mat: 'stone' }], 17.4, 0, -12.2);
  boxAt(17.4, -12.2, 0.35, 0.25, 'slab');
  thicket('hide_z3a', 14.8, 12.5, 14.8, 10.6, 0);
  for (const [x, z] of [
    [42, 13.5],
    [41.8, -13.8],
    [26, 13.8],
    [13.6, -13.6],
    [33, -13.8],
  ] as const) {
    clump(x, z, 5, 1.0);
    boxAt(x, z, 0.65, 0.65, 'clump');
  }
  // woodpile & jars as dressing
  batch.add([{ geo: at(boxGeo(1.6, 0.6, 0.8, 'darkWood'), 0, 0.3, 0), mat: 'darkWood' }], 34.5, 0, -2.5, 0.3);
  boxAt(34.5, -2.5, 0.8, 0.5, 'woodpile');

  // =======================================================================================
  // "BEAUTIFUL HORROR" SET DRESSING (Section 14)
  // =======================================================================================
  const windLeafMat = factory.own(
    stylize(new THREE.MeshStandardMaterial({ map: getSprite('leaf'), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, color: 0x6f8a58 }), {
      wind: { height: 12, amp: 0.16, flutter: 0.035 },
    }),
  );
  const addInstanced = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], parent: THREE.Object3D = root) => {
    if (list.length === 0) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    parent.add(im);
    disposers.push(() => im.dispose());
    return im;
  };
  const clothMeshes = (geos: THREE.BufferGeometry[], base: MatKey, wind: WindOpts) => {
    if (geos.length === 0) return;
    const m = new THREE.Mesh(factory.ownGeo(mergeGeometries(geos)), factory.windMaterial(base, wind));
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    root.add(m);
  };
  const RIBBON_WIND: WindOpts = { height: 4, amp: 0.25, flutter: 0.06 };
  const extraLamps: { x: number; y: number; z: number }[] = [];
  const extraLotus: THREE.Vector3[] = [];
  const crowPerches: THREE.Vector3[] = [];
  const decals: { pos: [number, number, number]; rot: [number, number, number]; size: number; kind: DecalKind; alpha: number }[] = [];
  const floorDecal = (x: number, y: number, z: number, size: number, kind: DecalKind, alpha = 0.85, spin = 0) =>
    decals.push({ pos: [x, y + 0.012, z], rot: [-Math.PI / 2, 0, spin], size, kind, alpha });
  const wallDecal = (x: number, y: number, z: number, yaw: number, size: number, kind: DecalKind, alpha = 0.8) =>
    decals.push({ pos: [x, y, z], rot: [0, yaw, 0], size, kind, alpha });

  // ---- Zone 1 hero: the giant banyan (ដើមពោធិ៍) -----------------------------------------
  const BANYAN = { x: 13, z: 28.5 };
  {
    const b = factory.banyan(rand);
    batch.add(b.parts, BANYAN.x, 0, BANYAN.z, 0, true);
    box(BANYAN.x - 1.3, BANYAN.x + 1.3, BANYAN.z - 1.3, BANYAN.z + 1.3, 'all', 'banyan');
    for (const r of b.propRoots) boxAt(BANYAN.x + r.x, BANYAN.z + r.z, 0.2, 0.2, 'aerialRoot');
    const canopy = b.canopy.map((m) => new THREE.Matrix4().makeTranslation(BANYAN.x, 0, BANYAN.z).multiply(m));
    addInstanced(factory.ownGeo(factory.crossedCards(1.0, 1.0)), windLeafMat, canopy);
    const shift = (g: THREE.BufferGeometry) => g.translate(BANYAN.x, 0, BANYAN.z);
    clothMeshes(b.ribbons.whiteCloth.map(shift), 'whiteCloth', RIBBON_WIND);
    clothMeshes(b.ribbons.saffron.map(shift), 'saffron', RIBBON_WIND);
    clothMeshes(b.ribbons.redCloth.map(shift), 'redCloth', RIBBON_WIND);
    for (const l of b.lamps) {
      const lx = BANYAN.x + l.x;
      const lz = BANYAN.z + l.z;
      batch.add(
        [
          { geo: at(cylGeo(0.006, 0.006, 1.0, 4, 'rustIron'), 0, 0.55, 0), mat: 'rustIron' },
          { geo: at(new THREE.CylinderGeometry(0.1, 0.13, 0.24, 6, 1, true), 0, 0, 0), mat: 'bronze' },
          { geo: at(new THREE.ConeGeometry(0.15, 0.12, 6), 0, 0.17, 0), mat: 'bronze' },
        ],
        lx,
        l.y,
        lz,
        0,
        false,
      );
      extraLamps.push({ x: lx, y: l.y - 0.02, z: lz });
    }
    // offerings at the roots, a bowl of fresh rice among them
    batch.add(factory.offerings(), BANYAN.x - 1.75, 0, BANYAN.z - 0.9, Math.PI / 2, false);
    batch.add(factory.offerings(), BANYAN.x - 1.6, 0, BANYAN.z + 1.1, Math.PI / 2 + 0.4, false);
    floorDecal(BANYAN.x - 1.9, 0, BANYAN.z + 0.1, 1.2, 'wax', 0.6);
    floorDecal(BANYAN.x - 2.0, 0, BANYAN.z - 1.4, 0.9, 'ash', 0.7);
    // a swing still moving, though nobody sits on it
    const pivot = new THREE.Vector3(BANYAN.x + b.swing.x, b.swing.y, BANYAN.z + b.swing.z);
    const swing = factory.swing(pivot.y - 0.62);
    swing.position.copy(pivot);
    swing.rotation.y = 0.4;
    root.add(swing);
    updaters.push((_dt, t) => {
      swing.rotation.x = Math.sin(t * 1.15) * 0.16 * (0.7 + 0.3 * WIND.uSolWind.value);
    });
  }
  // oil jar 1 now hides in the banyan's hollow
  // (position kept in sync with the pickup table below)

  // ---- Zone 1: spirit shrine (rest point), old well, villager hut, frangipani ------------
  const SHRINE1 = { x: -19.6, z: 40.2 };
  batch.add(factory.spiritShrine(), SHRINE1.x, 0, SHRINE1.z, Math.PI / 2);
  boxAt(SHRINE1.x, SHRINE1.z, 0.5, 0.75, 'shrine');
  extraLamps.push({ x: SHRINE1.x + 0.65, y: 0.72, z: SHRINE1.z });
  const WELL1 = { x: -12.6, z: 31.6 };
  batch.add(factory.well(), WELL1.x, 0, WELL1.z, 0.3);
  boxAt(WELL1.x, WELL1.z, 1.0, 1.0, 'well');
  floorDecal(WELL1.x + 1.2, 0, WELL1.z + 0.6, 1.4, 'stain', 0.7);
  batch.add(factory.villagerHut(3.6, 2.8, false, true, 'thatch'), 17.6, 0, 41.0, 0);
  box(15.8, 19.4, 39.6, 42.4, 'all', 'hut');
  batch.add(factory.villageProps(), 13.8, 0, 41.3, 0.2);
  wallDecal(16.3, 1.2, 39.53, Math.PI, 0.45, 'handprint', 0.75);
  {
    const fr = factory.frangipani(rand);
    batch.add(fr.parts, -8.6, 0, 31.4, 0);
    boxAt(-8.6, 31.4, 0.25, 0.25, 'frangipani');
    const flowerMat = factory.own(
      stylize(new THREE.MeshStandardMaterial({ map: getSprite('flower'), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.7, emissive: 0x2a2620 }), {
        wind: { height: 4, amp: 0.08, flutter: 0.02 },
      }),
    );
    const bloomCards = fr.blooms.map((p) => {
      tmpE.set(rand() * Math.PI, rand() * Math.PI * 2, 0);
      tmpQ.setFromEuler(tmpE);
      tmpS.setScalar(0.35 + rand() * 0.2);
      return new THREE.Matrix4().compose(new THREE.Vector3(-8.6 + p.x, p.y, 31.4 + p.z), tmpQ, tmpS);
    });
    // pale trail of fallen flowers leading from the path toward the Old Monk
    const fallen: THREE.Matrix4[] = [];
    for (let i = 0; i < 46; i++) {
      const t = rand();
      const x = -1.6 + (-5.0 + 1.6) * t + (rand() - 0.5) * 1.1;
      const z = 33.2 + (27.6 - 33.2) * t + (rand() - 0.5) * 1.1;
      tmpE.set(-Math.PI / 2, 0, rand() * Math.PI * 2);
      tmpQ.setFromEuler(tmpE);
      tmpS.setScalar(0.2 + rand() * 0.12);
      fallen.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0.025, z), tmpQ, tmpS));
    }
    for (let i = 0; i < 18; i++) {
      tmpE.set(-Math.PI / 2, 0, rand() * Math.PI * 2);
      tmpQ.setFromEuler(tmpE);
      tmpS.setScalar(0.2 + rand() * 0.1);
      fallen.push(new THREE.Matrix4().compose(new THREE.Vector3(-8.6 + (rand() - 0.5) * 3, 0.025, 31.4 + (rand() - 0.5) * 3), tmpQ, tmpS));
    }
    const quad = factory.ownGeo(new THREE.PlaneGeometry(1, 1));
    addInstanced(factory.ownGeo(factory.crossedCards(1, 1)), flowerMat, bloomCards);
    const fallenMat = factory.own(new THREE.MeshStandardMaterial({ map: getSprite('flower'), alphaTest: 0.4, roughness: 0.8, emissive: 0x302c26, side: THREE.DoubleSide }));
    addInstanced(quad, fallenMat, fallen);
  }

  // ---- dead trees with crows and hanging rags ------------------------------------------
  const deadTree = (x: number, z: number) => {
    const d = factory.deadTree(rand);
    batch.add(d.parts, x, 0, z, 0);
    boxAt(x, z, 0.35, 0.35, 'deadTree');
    // perches/rags are in local (unrotated) space; this tree uses no rotation for them
    clothMeshes(d.rags.map((g) => g.translate(x, 0, z)), 'whiteCloth', RIBBON_WIND);
    for (const p of d.perches.slice(0, 3)) crowPerches.push(new THREE.Vector3(x + p.x, p.y, z + p.z));
  };
  deadTree(-19.4, 25.2);
  deadTree(-35.5, 6.2);
  deadTree(-17.8, -3.2);

  // ---- paddy field & sugar palms beyond the low east fence of the courtyard ---------------
  {
    // low bamboo fence (you can see over it into the dry rice field)
    batch.add([{ geo: at(boxGeo(0.12, 0.08, 21, 'bamboo'), 0, 0.55, 0), mat: 'bamboo' }, { geo: at(boxGeo(0.12, 0.08, 21, 'bamboo'), 0, 1.0, 0), mat: 'bamboo' }], 22.5, 0, 30, 0);
    for (let z = 19.6; z <= 40.5; z += 1.5) batch.add([{ geo: at(cylGeo(0.05, 0.06, 1.25, 6, 'bamboo'), 0, 0.62, 0), mat: 'bamboo' }], 22.5, 0, z, 0);
    box(22.2, 22.8, 19.5, 40.5, 'all', 'fence');
    // bunds and fields
    const fieldMat: MatKey = 'mud';
    for (let i = 0; i < 4; i++) {
      const z = 18 + i * 7;
      batch.add([{ geo: at(boxGeo(21, 0.3, 0.9, 'ground'), 0, 0.15, 0), mat: 'ground' }], 33.5, 0, z, 0, false);
      batch.add([{ geo: at(boxGeo(20, 0.03, 6.1, fieldMat), 0, 0.02, 0), mat: fieldMat }], 33.5, 0, z + 3.5, 0, false);
      if (i % 2 === 0) batch.add([{ geo: at(new THREE.PlaneGeometry(9, 4.4), 0, 0.045, 0, 0, -Math.PI / 2), mat: 'puddle' }], 30 + i, 0, z + 3.5, 0, false);
    }
    batch.add([{ geo: at(boxGeo(0.9, 0.3, 28, 'ground'), 0, 0.15, 0), mat: 'ground' }], 30, 0, 31, 0, false);
    // sugar palms along the bunds
    const fans: THREE.Matrix4[] = [];
    for (const [x, z, h] of [
      [26, 18.2, 11],
      [33, 25.1, 13],
      [41, 18.4, 12],
      [38, 32.2, 14],
      [27, 39.1, 10.5],
      [43, 38.5, 12.5],
      [35.5, 43, 11.5],
    ] as const) {
      const p = factory.sugarPalm(h, (rand() - 0.5) * 0.6, rand);
      batch.add(p.parts, x, 0, z, 0, false);
      for (const m of p.crown) fans.push(new THREE.Matrix4().makeTranslation(x, 0, z).multiply(m));
    }
    const fanMat = factory.own(
      stylize(new THREE.MeshStandardMaterial({ color: 0x3a4e2c, roughness: 0.8, side: THREE.DoubleSide }), { wind: { height: 14, amp: 0.3, flutter: 0.03 } }),
    );
    addInstanced(factory.ownGeo(factory.palmFanGeometry()), fanMat, fans);
    // dry rice stubble in rows, so the field reads as a field even under the mist
    const stubble: THREE.Matrix4[] = [];
    for (let x = 23.6; x < 38; x += 0.75) {
      for (let z = 18.8; z < 43; z += 0.62) {
        if (Math.abs(((z - 18) % 7) - 0) < 0.6) continue; // the bunds
        if (Math.abs(x - 30) < 0.6) continue;
        if (rand() < 0.18) continue;
        tmpE.set(0, rand() * Math.PI, 0);
        tmpQ.setFromEuler(tmpE);
        const sc = 0.35 + rand() * 0.25;
        tmpS.set(sc, sc * (0.7 + rand() * 0.5), sc);
        stubble.push(new THREE.Matrix4().compose(new THREE.Vector3(x + (rand() - 0.5) * 0.2, 0.02, z + (rand() - 0.5) * 0.15), tmpQ, tmpS));
      }
    }
    const stubbleMat = factory.own(
      stylize(new THREE.MeshStandardMaterial({ map: getSprite('reed'), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.95, color: 0xb8a070 }), {
        wind: { height: 0.6, amp: 0.05, flutter: 0.02 },
      }),
    );
    addInstanced(factory.ownGeo(factory.crossedCards(1.0, 0.8)), stubbleMat, stubble);
  }
  // the scarecrow: never moves while watched
  const scarecrow = factory.scarecrow();
  scarecrow.position.set(27.4, 0, 29.6);
  scarecrow.scale.setScalar(1.1);
  scarecrow.rotation.y = -Math.PI / 2;
  root.add(scarecrow);
  const scareHead = scarecrow.getObjectByName('head');
  {
    let watchedFor = 0;
    const scPos = new THREE.Vector3();
    updaters.push((dt, _t, cam) => {
      if (!scareHead) return;
      cam.getWorldPosition(scPos);
      const camPos = scPos;
      const dx = scarecrow.position.x - camPos.x;
      const dz = scarecrow.position.z - camPos.z;
      const d = Math.hypot(dx, dz);
      const fx = -Math.sin(state.player.yaw);
      const fz = -Math.cos(state.player.yaw);
      const watched = (dx * fx + dz * fz) / Math.max(0.01, d) > 0.45;
      watchedFor = watched ? watchedFor + dt : 0;
      if (!watched && d < 30) {
        // while unobserved, the head has turned to follow you
        const want = Math.atan2(-dx, -dz) - scarecrow.rotation.y;
        scareHead.rotation.y = Math.atan2(Math.sin(want), Math.cos(want)) * 0.9;
        scareHead.rotation.z = 0.35;
      }
    });
  }

  // ---- Zone 4: bell tower, hanging lanterns, Vihara wear ----------------------------------
  const BELL = { x: -9.2, z: 5.6 };
  batch.add(factory.bellTower(), BELL.x, 0, BELL.z, 0);
  box(BELL.x - 1.3, BELL.x + 1.3, BELL.z - 1.3, BELL.z + 1.3, 'all', 'bellTower');
  const bell = factory.bell();
  bell.position.set(BELL.x, 3.85, BELL.z);
  root.add(bell);
  let bellSwing = 0;
  let bellCooldown = 0;
  updaters.push((dt, t) => {
    bellCooldown = Math.max(0, bellCooldown - dt);
    bellSwing *= Math.exp(-dt * 0.6);
    bell.rotation.x = Math.sin(t * 3.2) * bellSwing;
  });
  interactables.push({
    id: 'bell',
    position: new THREE.Vector3(BELL.x + 0.08, 1.4, BELL.z),
    radius: 0.9,
    get prompt() {
      return PROMPTS.ringBell;
    },
    canInteract: () => bellCooldown <= 0,
    onInteract: () => {
      bellCooldown = 15;
      bellSwing = 0.35;
      state.events.emit('sfx', { name: 'bell' });
      state.events.emit('noise', { x: BELL.x, z: BELL.z });
    },
  });
  for (const x of [-2.7, 2.7]) {
    batch.add(
      [
        { geo: at(cylGeo(0.006, 0.006, 0.6, 4, 'rustIron'), 0, 0.42, 0), mat: 'rustIron' },
        { geo: at(new THREE.CylinderGeometry(0.13, 0.16, 0.32, 6, 1, true), 0, 0, 0), mat: 'lacquer' },
        { geo: at(new THREE.ConeGeometry(0.19, 0.14, 6), 0, 0.22, 0), mat: 'gold' },
      ],
      x,
      4.05,
      9.4,
      0,
      false,
    );
    extraLamps.push({ x, y: 4.03, z: 9.4 });
  }
  // wear: cracked steps, wax pools, incense ash, peeling stains, handprints, a sigil
  floorDecal(-0.8, 0.4, 9.75, 1.3, 'crack', 0.9, 0.4);
  floorDecal(1.1, 0.27, 10.15, 1.0, 'crack', 0.8, 2.1);
  for (const c of LAYOUT.candleSpots) floorDecal(c.x, LAYOUT.altar.y, c.z, 0.75, 'wax', 0.9, c.x);
  floorDecal(0.9, LAYOUT.altar.y, 0.9, 0.8, 'ash', 0.8);
  floorDecal(0, LAYOUT.altar.y, 4.6, 2.0, 'sigil', 0.35);
  wallDecal(-3.4, 2.2, 7.68, 0, 2.2, 'stain', 0.7);
  wallDecal(3.6, 1.7, 7.68, 0, 1.8, 'stain', 0.6);
  wallDecal(-1.9, 1.35, 7.69, 0, 0.42, 'handprint', 0.8);
  wallDecal(-2.15, 1.05, 7.69, 0, 0.4, 'handprint', 0.65);
  wallDecal(5.17, 1.6, 2.0, Math.PI / 2, 2.0, 'stain', 0.7);
  wallDecal(-5.17, 1.4, -1.0, -Math.PI / 2, 1.6, 'claw', 0.7);
  wallDecal(-4.83, 1.3, 3.4, Math.PI / 2, 0.42, 'handprint', 0.8);

  // ---- Zone 3: bathing pond, villager hut, storehouse ruin -------------------------------
  const POND = { x: 21, z: -6, r: 2.3 };
  {
    batch.add(factory.pondRim(POND.r), POND.x, 0, POND.z, 0);
    box(POND.x - POND.r - 0.3, POND.x + POND.r + 0.3, POND.z - POND.r - 0.3, POND.z + POND.r + 0.3, 'all', 'pond');
    batch.add([{ geo: at(new THREE.CircleGeometry(POND.r, 28), 0, 0.1, 0, 0, -Math.PI / 2), mat: 'puddle' }], POND.x, 0, POND.z, 0, false);
    const pads: THREE.Matrix4[] = [];
    for (let i = 0; i < 16; i++) {
      const a = rand() * Math.PI * 2;
      const r = rand() * (POND.r - 0.4);
      tmpE.set(0, rand() * Math.PI * 2, 0);
      tmpQ.setFromEuler(tmpE);
      tmpS.setScalar(0.7 + rand() * 0.7);
      pads.push(new THREE.Matrix4().compose(new THREE.Vector3(POND.x + Math.cos(a) * r, 0.11, POND.z + Math.sin(a) * r), tmpQ, tmpS));
    }
    addInstanced(factory.ownGeo(factory.lotusPadGeometry()), factory.mats.leafGreen, pads);
    for (let i = 0; i < 5; i++) {
      const a = rand() * Math.PI * 2;
      const r = rand() * (POND.r - 0.6);
      extraLotus.push(new THREE.Vector3(POND.x + Math.cos(a) * r, 0.16, POND.z + Math.sin(a) * r));
    }
  }
  batch.add(factory.villagerHut(3.4, 2.8, true, false, 'roof'), 31, 0, 11.8, 0);
  box(29.3, 32.7, 10.4, 13.2, 'all', 'hut');
  batch.add(factory.villageProps(), 27.6, 0, 11.2, -0.3);
  batch.add(factory.storehouseRuin(), 39.2, 0, -9.4, 0.15);
  box(37.1, 41.3, -10.8, -8.0, 'all', 'ruin');
  floorDecal(39.2, 0, -9.4, 3.0, 'ash', 0.6);
  // zone 2: scorched earth & claw marks among the stupas
  floorDecal(-24, 0, 1.6, 2.4, 'ash', 0.7);
  floorDecal(-30.2, 0, -2.6, 1.8, 'ash', 0.6);
  wallDecal(-31.98, 1.3, -2.6, Math.PI / 2, 0.9, 'claw', 0.85);
  wallDecal(-31.98, 1.9, 2.0, Math.PI / 2, 0.8, 'sigil', 0.5);

  // ---- riverside: fishing nets, abandoned boats, reeds ---------------------------------
  {
    for (const [x, z, ry] of [
      [-6.2, -33.4, 0.3],
      [6.0, -33.8, -0.35],
    ] as const) {
      const n = factory.netFrame();
      batch.add(n.parts, x, 0, z, ry);
      boxAt(x, z, 1.2, 0.25, 'netFrame');
      clothMeshes([at(n.net, x, 0, z, ry)], 'net', { height: 3, amp: 0.12, flutter: 0.04, slow: true });
    }
    const sunk = factory.boat();
    sunk.position.set(-5.4, -0.3, -40.6);
    sunk.rotation.set(0.12, 0.7, 0.32);
    root.add(sunk);
    const capsized = factory.boat();
    capsized.position.set(5.6, 0.12, -40.2);
    capsized.rotation.set(0, -0.5, Math.PI);
    root.add(capsized);
    const reeds: THREE.Matrix4[] = [];
    for (let i = 0; i < 70; i++) {
      const x = -8 + rand() * 16;
      if (x > -3 && x < 1.2) continue;
      const z = -36.8 - rand() * 1.6;
      tmpE.set(0, rand() * Math.PI, 0);
      tmpQ.setFromEuler(tmpE);
      tmpS.set(0.9 + rand() * 0.6, 1.2 + rand() * 0.9, 0.9);
      reeds.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), tmpQ, tmpS));
    }
    const reedMat = factory.own(
      stylize(new THREE.MeshStandardMaterial({ map: getSprite('reed'), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9, color: 0x8a9a6a }), {
        wind: { height: 1.8, amp: 0.12, flutter: 0.03 },
      }),
    );
    addInstanced(factory.ownGeo(factory.crossedCards(1.0, 1.0)), reedMat, reeds);
  }

  // ---- ferns, fallen branches, roots across paths, puddles ------------------------------
  {
    const ferns: THREE.Matrix4[] = [];
    const tryFern = (x: number, z: number) => {
      if (colliders.circleBlocked(x, z, 0.35, SIGHT_FILTER)) return;
      if (grounds.rects.some((g) => g.surface !== 'mud' && inRect(g, x, z, 0.3))) return;
      tmpE.set(0, rand() * Math.PI * 2, 0);
      tmpQ.setFromEuler(tmpE);
      tmpS.setScalar(0.6 + rand() * 0.6);
      ferns.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), tmpQ, tmpS));
    };
    // hug the bamboo walls and tree bases where ferns would grow
    for (let i = 0; i < 520 && ferns.length < 240; i++) {
      const edge = rand();
      if (edge < 0.25) tryFern(-21 + rand() * 1.6, 16 + rand() * 27);
      else if (edge < 0.4) tryFern(-21 + rand() * 42, 42 + rand() * 1.2);
      else if (edge < 0.6) tryFern(-42.5 + rand() * 30, -14.5 + rand() * 1.8);
      else if (edge < 0.75) tryFern(13 + rand() * 30, -14.5 + rand() * 1.8);
      else if (edge < 0.85) tryFern(-42.6 + rand() * 1.6, -14 + rand() * 28);
      else tryFern(BANYAN.x + (rand() - 0.5) * 9, BANYAN.z + (rand() - 0.5) * 9);
    }
    const fernMat = factory.own(
      stylize(new THREE.MeshStandardMaterial({ map: getSprite('fern'), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, color: 0x9ab07a }), {
        wind: { height: 1.2, amp: 0.05, flutter: 0.02 },
      }),
    );
    addInstanced(factory.ownGeo(factory.crossedCards(1.0, 0.8)), fernMat, ferns);
    // roots snaking across the courtyard path near the banyan, fallen branches
    for (let i = 0; i < 3; i++) {
      const z = 26.5 + i * 1.6;
      const root0 = new THREE.CatmullRomCurve3([
        new THREE.Vector3(BANYAN.x - 1.2, 0.05, BANYAN.z - 0.6 + i * 0.6),
        new THREE.Vector3(7, 0.12, z),
        new THREE.Vector3(3.6, 0.02, z + 0.4),
      ]);
      batch.add([{ geo: taperedTube(root0, 0.16, 0.04, 14, 6), mat: 'darkWood' }], 0, 0, 0, 0, false, cellOf(6, z));
    }
    for (const [x, z, a] of [
      [-7, 36, 0.4],
      [-23.5, 9, 1.4],
      [-37, -2, 2.2],
      [27, -3, 0.9],
      [-1.8, -20, 1.6],
      [8, 3.5, 2.8],
    ] as const) {
      const br = new THREE.CatmullRomCurve3([new THREE.Vector3(-1, 0.06, 0), new THREE.Vector3(0, 0.1, 0.2), new THREE.Vector3(1.2, 0.05, -0.1)]);
      batch.add([{ geo: taperedTube(br, 0.07, 0.025, 8, 5), mat: 'darkWood' }], x, 0, z, a, false);
    }
    // mud puddles that catch the torch light
    const puddles: [number, number, number, number][] = [
      [-1.9, 36.5, 1.2, 0.7],
      [2.0, 33.5, 0.9, 0.6],
      [-2.2, 25.0, 1.4, 0.8],
      [1.9, 19.5, 1.1, 0.7],
      [-6.8, 22.5, 1.6, 1.0],
      [7.0, 36.0, 1.3, 0.8],
      [-8.5, 7.0, 1.5, 0.9],
      [8.0, -3.0, 1.2, 0.8],
      [-20.5, 5.0, 1.4, 0.8],
      [-27.5, -11.5, 1.6, 1.0],
      [-38.6, 3.6, 1.0, 0.6],
      [17.0, -1.6, 1.3, 0.7],
      [33.0, -3.6, 1.6, 0.9],
      [26.0, 8.6, 1.1, 0.7],
      [0.9, -16.0, 0.9, 0.6],
      [-1.0, -25.0, 1.2, 0.7],
      [2.5, -32.0, 1.6, 0.9],
    ];
    for (const [x, z, sx, sz] of puddles) {
      batch.add([{ geo: at(new THREE.CircleGeometry(1, 16), 0, 0.022, 0, rand() * Math.PI, -Math.PI / 2, 0, [sx, sz, 1]), mat: 'puddle' }], x, 0, z, 0, false);
    }
  }

  // ---- Kuti dressing: variants, nets, cobwebs, clotheslines ------------------------------
  for (const [i, k] of kutis.entries()) {
    const dress = factory.kutiDressing(6, 5, KUTI_FLOOR, i);
    const ry = k.flip ? Math.PI : 0;
    batch.add(dress.parts, k.cx, 0, k.cz, ry);
    batch.add(dress.net, k.cx, 0, k.cz, ry, false);
    const m = new THREE.Matrix4().makeRotationY(ry).setPosition(k.cx, 0, k.cz);
    clothMeshes(dress.cloths.map((g) => g.applyMatrix4(m)), (['saffron', 'whiteCloth', 'redCloth'] as const)[i % 3]!, RIBBON_WIND);
    const s = k.flip ? -1 : 1;
    wallDecal(k.cx - 1.8, KUTI_FLOOR + 1.0, k.cz + s * (2.5 - 0.15) , k.flip ? 0 : Math.PI, 0.4, 'handprint', 0.7);
    floorDecal(k.cx + 1.2 * s, KUTI_FLOOR, k.cz - 0.6 * s, 0.9, 'stain', 0.8);
  }

  for (const l of extraLamps) lanterns.push({ ...l, seed: rand() * 100, snuff: -1, dark: 0 });

  // ---------------------------------------------------------------------------------------
  // Pickups
  // ---------------------------------------------------------------------------------------
  const pickupMeshes: { obj: THREE.Object3D; baseY: number; spin: boolean }[] = [];
  const randomize = state.tuning.randomPlacement;
  const reach = randomize ? reachability(colliders, { x: LAYOUT.spawn.x, z: LAYOUT.spawn.z }) : null;
  const placements = pickPlacements(SPAWN_POOLS, state.seed, randomize, (spot, zone) => (reach ? validSpot(colliders, reach, spot, zone) : true));
  const spotOf = (id: string): SpawnSpot => placements.get(id) ?? SPAWN_POOLS.find((p) => p.id === id)!.spots[0]!;
  const addPickupItem = (id: string, item: ItemId, obj: THREE.Object3D, x: number, y: number, z: number, check: () => boolean = () => true) => {
    obj.position.set(x, y, z);
    root.add(obj);
    obj.visible = !state.collected.has(id);
    pickupMeshes.push({ obj, baseY: y, spin: false });
    interactables.push({
      id,
      position: new THREE.Vector3(x, y + 0.2, z),
      radius: 0.45,
      get prompt() {
        return pickUpPrompt(item);
      },
      canInteract: (s) => !s.collected.has(id) && check(),
      onInteract: () => {
        state.collectItem(id, item);
        obj.visible = false;
        state.toast(itemPickedText(item));
        state.events.emit('sfx', { name: 'pickup' });
      },
    });
  };
  addPickupItem('offer_incense', 'incense', factory.incenseBundle(), ...spotOf('offer_incense'));
  addPickupItem('offer_candle', 'candle', factory.beeswaxCandle(), ...spotOf('offer_candle'));
  addPickupItem('offer_lotus', 'lotus', factory.whiteLotus(), ...spotOf('offer_lotus'));
  addPickupItem('relic_holyWater', 'holyWater', factory.holyWaterBowl(), 30, 1.3, -8);
  addPickupItem('relic_yantra', 'yantra', factory.yantraCloth(), -22, 0.8, -10);
  addPickupItem('relic_mirror', 'mirror', factory.bronzeMirror(), -38.5, 0.9, -1.5);
  void ITEM_NAMES;

  // offerings shown on the tray once placed
  const trayItems = new THREE.Group();
  {
    const a = factory.incenseBundle();
    a.position.set(-0.2, 0, 0.05);
    const b = factory.beeswaxCandle();
    b.position.set(0.18, 0, 0.1);
    const c = factory.whiteLotus();
    c.position.set(0, 0, -0.18);
    trayItems.add(a, b, c);
    trayItems.position.set(LAYOUT.tray.x, LAYOUT.tray.y + 0.02, LAYOUT.tray.z);
    trayItems.visible = state.flags.offeringsPlaced;
    root.add(trayItems);
  }
  interactables.push({
    id: 'tray',
    position: new THREE.Vector3(LAYOUT.tray.x, LAYOUT.tray.y + 0.1, LAYOUT.tray.z),
    radius: 0.6,
    get prompt() {
      return state.offerings >= 3 ? PROMPTS.trayPlace : PROMPTS.trayNeeds;
    },
    canInteract: (s) => !s.flags.offeringsPlaced,
    onInteract: () => {
      if (state.offerings < 3) return;
      state.flags.offeringsPlaced = true;
      trayItems.visible = true;
      state.events.emit('offeringsPlaced');
    },
  });

  // manuscripts
  for (const ms of MANUSCRIPTS) {
    const id = `ms${ms.id}`;
    const obj = factory.manuscript();
    obj.position.set(ms.position[0], ms.position[1], ms.position[2]);
    obj.rotation.y = ms.id * 0.9;
    obj.visible = !state.collected.has(id);
    root.add(obj);
    interactables.push({
      id,
      position: new THREE.Vector3(ms.position[0], ms.position[1] + 0.1, ms.position[2]),
      radius: 0.45,
      get prompt() {
        return PROMPTS.read;
      },
      canInteract: (s) => !s.collected.has(id),
      onInteract: () => {
        state.collectManuscript(id, ms.id);
        obj.visible = false;
        state.events.emit('sfx', { name: 'paper' });
        state.events.emit('openManuscript', { id: ms.id });
      },
    });
  }

  // oil jars
  const oilJars: [string, number, number, number][] = ['oil1', 'oil2', 'oil3', 'oil4', 'oil5'].map((id) => {
    const [x, y, z] = spotOf(id);
    return [id, x, y, z] as [string, number, number, number];
  });
  for (const [id, x, y, z] of oilJars) {
    const obj = factory.oilJar();
    obj.position.set(x, y, z);
    obj.visible = !state.collected.has(id);
    root.add(obj);
    interactables.push({
      id,
      position: new THREE.Vector3(x, y + 0.35, z),
      radius: 0.4,
      get prompt() {
        return state.torchOil >= 99.5 ? PROMPTS.oilFull : PROMPTS.oilJar;
      },
      canInteract: (s) => !s.collected.has(id),
      onInteract: () => {
        if (state.collectOil(id)) {
          obj.visible = false;
          state.toast(STRINGS.torchRefilled);
          state.events.emit('sfx', { name: 'oil' });
        }
      },
    });
  }

  // cursed silver coins (risk/reward), along side paths: 2 in Zone 1, 3 in Zone 2, 3 in Zone 3
  const COINS: [number, number][] = [
    [-18.2, 37.6],
    [19.6, 19.0],
    [-41.2, -13.2],
    [-30.8, 13.4],
    [-13.6, -10.2],
    [41.6, 11.6],
    [14.6, -6.8],
    [34.2, -13.2],
  ];
  COINS.forEach(([x, z], i) => {
    const id = `coin${i + 1}`;
    const obj = factory.silverCoin();
    obj.position.set(x, 0, z);
    obj.visible = !state.collected.has(id);
    root.add(obj);
    interactables.push({
      id,
      position: new THREE.Vector3(x, 0.25, z),
      radius: 0.4,
      get prompt() {
        return PROMPTS.takeCoin;
      },
      canInteract: (st) => !st.collected.has(id),
      onInteract: () => {
        if (state.collectCoin(id)) {
          obj.visible = false;
          state.toast(STRINGS.coinTaken, 'warn');
          state.events.emit('sfx', { name: 'coin' });
        }
      },
    });
  });
  // sacred incense sticks (ward fuel), 2 per zone, seeded on Nightmare
  for (const id of ['inc1a', 'inc1b', 'inc2a', 'inc2b', 'inc3a', 'inc3b']) {
    const [x, y, z] = spotOf(id);
    const obj = factory.incenseStick();
    obj.position.set(x, y, z);
    obj.visible = !state.collected.has(id);
    root.add(obj);
    interactables.push({
      id,
      position: new THREE.Vector3(x, y + 0.2, z),
      radius: 0.4,
      get prompt() {
        return state.incense >= 2 ? PROMPTS.incenseFull : PROMPTS.takeIncense;
      },
      canInteract: (st) => !st.collected.has(id),
      onInteract: () => {
        if (state.collectIncense(id)) {
          obj.visible = false;
          state.toast(STRINGS.incenseTaken);
          state.events.emit('sfx', { name: 'pickup' });
        } else state.toast(STRINGS.incenseFull, 'warn');
      },
    });
  }
  // the Old Monk's rosary, by the broken stupa
  {
    const obj = factory.rosary();
    obj.position.set(-26, 0.3, 10);
    const taken = () => state.collected.has('rosary');
    obj.visible = !taken();
    root.add(obj);
    interactables.push({
      id: 'rosary',
      position: new THREE.Vector3(-26, 0.4, 10),
      radius: 0.45,
      get prompt() {
        return PROMPTS.pickRosary;
      },
      canInteract: () => !taken(),
      onInteract: () => {
        state.collectRosary('rosary');
        obj.visible = false;
        state.toast(STRINGS.rosaryFound, 'save');
        state.events.emit('sfx', { name: 'pickup' });
      },
    });
  }
  // stone guardian lions (សិង្ហ) at the inner gates
  const statues: THREE.Object3D[] = [];
  for (const [x, z, ry] of [
    [-2.6, 14.0, 0],
    [2.6, 14.0, 0],
    [-10.8, 2.6, -Math.PI / 2],
    [-10.8, -2.6, -Math.PI / 2],
    [10.8, 2.6, Math.PI / 2],
    [10.8, -2.6, Math.PI / 2],
  ] as const) {
    const lion = factory.guardianLion();
    lion.position.set(x, 0, z);
    lion.rotation.y = ry;
    lion.userData.restYaw = ry;
    root.add(lion);
    boxAt(x, z, 0.36, 0.36, 'lion');
    statues.push(lion);
  }

  // ---------------------------------------------------------------------------------------
  // Grass tufts (instanced, avoid colliders and paths)
  // ---------------------------------------------------------------------------------------
  {
    const regions: Rect[] = [
      { minX: -21, maxX: 21, minZ: 16.5, maxZ: 42.5 },
      { minX: -42.5, maxX: -13, minZ: -14.5, maxZ: 13.8 },
      { minX: 13, maxX: 42.5, minZ: -14.5, maxZ: 13.8 },
      { minX: -11, maxX: 11, minZ: -11, maxZ: 13.8 },
      { minX: -2.6, maxX: 2.6, minZ: -30, maxZ: -12.5 },
    ];
    const weights = [0.28, 0.27, 0.27, 0.12, 0.06];
    let placed = 0;
    let attempts = 0;
    while (placed < 1500 && attempts < 6000) {
      attempts++;
      let r = rand();
      let ri = 0;
      for (; ri < weights.length - 1; ri++) {
        r -= weights[ri] ?? 0;
        if (r < 0) break;
      }
      const reg = regions[ri]!;
      const x = reg.minX + rand() * (reg.maxX - reg.minX);
      const z = reg.minZ + rand() * (reg.maxZ - reg.minZ);
      if (Math.abs(x) < 1.6 && z > 10) continue;
      if (colliders.circleBlocked(x, z, 0.3, SIGHT_FILTER)) continue;
      if (grounds.rects.some((g) => g.surface !== 'mud' && inRect(g, x, z, 0.2))) continue;
      tmpE.set(0, rand() * Math.PI, 0);
      tmpQ.setFromEuler(tmpE);
      const s = 0.45 + rand() * 0.5;
      tmpS.set(s, s * (0.8 + rand() * 0.6), s);
      tmpP.set(x, 0, z);
      pushInst(inst.grass, chunkOf(x, z), new THREE.Matrix4().compose(tmpP, tmpQ, tmpS));
      placed++;
    }
  }

  // ---------------------------------------------------------------------------------------
  // Build static batches & instanced meshes
  // ---------------------------------------------------------------------------------------
  const staticGroup = new THREE.Group();
  staticGroup.name = 'static';
  root.add(staticGroup);
  const shadowProxyMat = factory.own(new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }));
  const batchCells = batch.build(factory, staticGroup, shadowProxyMat);
  // zone-cell visibility: whole 30 m cells beyond CELL_VIEW_RANGE are not drawn at all
  let cellTick = 0;
  const cellCam = new THREE.Vector3();
  updaters.push((_dt, _t, camera) => {
    if (cellTick++ % 8 !== 0) return;
    cellCam.setFromMatrixPosition(camera.matrixWorld);
    for (const c of batchCells) c.group.visible = Number.isNaN(c.x) || cellVisible(c.x, c.z, cellCam.x, cellCam.z);
  });

  const stalkGeo = factory.ownGeo(factory.bambooStalkGeometry());
  const leafGeo = factory.ownGeo(factory.crossedCards(1.0, 1.0));
  const grassGeo = factory.ownGeo(factory.crossedCards(1.0, 0.7));
  const leafMat = factory.own(
    stylize(new THREE.MeshStandardMaterial({ map: getSprite('leaf'), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9, color: 0x9fb27a }), {
      wind: { height: 9, amp: 0.34, flutter: 0.045 },
    }),
  );
  const grassMat = factory.own(
    stylize(new THREE.MeshStandardMaterial({ map: getSprite('grass'), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, color: 0x8aa070 }), {
      wind: { height: 0.7, amp: 0.07, flutter: 0.025 },
    }),
  );
  const makeInstanced = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], cast: boolean) => {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = cast;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    im.computeBoundingBox();
    staticGroup.add(im);
    disposers.push(() => im.dispose());
    return im;
  };
  for (const [, list] of inst.stalks) makeInstanced(stalkGeo, factory.mats.bamboo, list, false);
  for (const [, list] of inst.leaves) makeInstanced(leafGeo, leafMat, list, false);
  for (const [, list] of inst.grass) makeInstanced(grassGeo, grassMat, list, false);

  // ---------------------------------------------------------------------------------------
  // Ambient particles: drifting fog sprites, fireflies, falling leaves
  // ---------------------------------------------------------------------------------------
  const fogCount = 44;
  const fogMat = factory.own(
    // drifting fog banks: smaller and fewer than before, and they dissolve as the camera gets
    // close (gone inside 1.5 m, full only beyond 5 m) so no smoke plane ever crosses the lens
    softNear(new THREE.MeshBasicMaterial({ map: getSprite('fog'), transparent: true, opacity: 0.11, depthWrite: false, color: 0x8aa4b8, fog: true }), 1.5, 5.0),
  );
  const fogGeo = factory.ownGeo(new THREE.PlaneGeometry(1, 1));
  const fogMesh = new THREE.InstancedMesh(fogGeo, fogMat, fogCount);
  fogMesh.frustumCulled = false;
  fogMesh.renderOrder = 2;
  disposers.push(() => fogMesh.dispose());
  root.add(fogMesh);
  const fogData = Array.from({ length: fogCount }, () => ({
    x: -40 + rand() * 80,
    y: 0.6 + rand() * 1.6,
    z: -38 + rand() * 80,
    s: 4 + rand() * 4,
    vx: (rand() - 0.5) * 0.3,
    vz: (rand() - 0.5) * 0.3,
  }));

  const flyCount = 90;
  const flyGeo = factory.ownGeo(new THREE.BufferGeometry());
  const flyPos = new Float32Array(flyCount * 3);
  const flyBase = Array.from({ length: flyCount }, () => {
    const zone = rand();
    return {
      x: zone < 0.5 ? -20 + rand() * 40 : zone < 0.75 ? 14 + rand() * 28 : -42 + rand() * 28,
      z: zone < 0.5 ? 17 + rand() * 25 : -14 + rand() * 28,
      y: 0.4 + rand() * 2.2,
      ph: rand() * 100,
    };
  });
  flyGeo.setAttribute('position', new THREE.BufferAttribute(flyPos, 3));
  const flyMat = factory.own(
    // fireflies: small points that fade out near the camera (invisible inside 1 m, ≤ 10 px)
    softNear(new THREE.PointsMaterial({ map: getSprite('soft'), size: 0.13, color: 0xd8ff8a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }), 1.0, 3.5, 10),
  );
  const flies = new THREE.Points(flyGeo, flyMat);
  flies.frustumCulled = false;
  root.add(flies);

  const leafCount = 48;
  const fallMat = factory.own(new THREE.MeshStandardMaterial({ map: getSprite('leaf'), alphaTest: 0.4, side: THREE.DoubleSide, color: 0x8a7a40 }));
  const fallGeo = factory.ownGeo(new THREE.PlaneGeometry(0.35, 0.35));
  const fall = new THREE.InstancedMesh(fallGeo, fallMat, leafCount);
  fall.frustumCulled = false;
  disposers.push(() => fall.dispose());
  root.add(fall);
  const fallData = Array.from({ length: leafCount }, () => ({ x: 0, y: -1, z: 0, ph: rand() * 10, vy: 0.4 + rand() * 0.4 }));

  const sM = new THREE.Matrix4();
  const sQ = new THREE.Quaternion();
  const sE = new THREE.Euler();
  const sP = new THREE.Vector3();
  const sS = new THREE.Vector3();
  const camPos = new THREE.Vector3();

  updaters.push((dt, t, cam) => {
    cam.getWorldPosition(camPos);
    const fx = state.fx;
    // fog sprites: billboard around Y, slow drift, wrap around the camera
    fogMesh.count = Math.round(fogCount * Math.min(1, fx.mist));
    fogMesh.visible = fogMesh.count > 0;
    fogMat.opacity = 0.11 * Math.min(1, 0.4 + fx.mist * 0.6);
    flies.geometry.setDrawRange(0, Math.round(flyCount * Math.min(1, fx.particles)));
    flies.visible = fx.particles > 0.01;
    fall.count = Math.round(leafCount * Math.min(1, fx.particles));
    fall.visible = fall.count > 0;
    for (let i = 0; i < fogCount; i++) {
      const f = fogData[i]!;
      f.x += f.vx * dt;
      f.z += f.vz * dt;
      if (f.x - camPos.x > 40) f.x -= 80;
      if (camPos.x - f.x > 40) f.x += 80;
      if (f.z - camPos.z > 40) f.z -= 80;
      if (camPos.z - f.z > 40) f.z += 80;
      const yaw = Math.atan2(camPos.x - f.x, camPos.z - f.z);
      sE.set(0, yaw, 0);
      sQ.setFromEuler(sE);
      sP.set(f.x, f.y + Math.sin(t * 0.2 + i) * 0.2, f.z);
      sS.set(f.s, f.s * 0.45, 1);
      sM.compose(sP, sQ, sS);
      fogMesh.setMatrixAt(i, sM);
    }
    fogMesh.instanceMatrix.needsUpdate = true;
    // fireflies
    for (let i = 0; i < flyCount; i++) {
      const b = flyBase[i]!;
      flyPos[i * 3] = b.x + Math.sin(t * 0.3 + b.ph) * 1.4;
      flyPos[i * 3 + 1] = b.y + Math.sin(t * 0.7 + b.ph * 2) * 0.4;
      flyPos[i * 3 + 2] = b.z + Math.cos(t * 0.25 + b.ph) * 1.4;
    }
    (flyGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    flyMat.opacity = state.chapter === 1 ? 0.9 : state.chapter === 2 ? 0.45 : 0.2;
    // falling leaves near the camera
    for (let i = 0; i < leafCount; i++) {
      const l = fallData[i]!;
      l.y -= l.vy * dt;
      if (l.y < 0.02) {
        l.x = camPos.x + (rand() - 0.5) * 24;
        l.z = camPos.z + (rand() - 0.5) * 24;
        l.y = 4 + rand() * 5;
      }
      sE.set(t * 1.3 + l.ph, t * 0.7 + l.ph, Math.sin(t + l.ph));
      sQ.setFromEuler(sE);
      sP.set(l.x + Math.sin(t * 1.2 + l.ph) * 0.5, l.y, l.z + Math.cos(t + l.ph) * 0.3);
      sS.set(1, 1, 1);
      sM.compose(sP, sQ, sS);
      fall.setMatrixAt(i, sM);
    }
    fall.instanceMatrix.needsUpdate = true;
  });

  // =======================================================================================
  // "BEAUTIFUL HORROR" ATMOSPHERE: ground mist, moon shafts, rain, crows, decals, reactions
  // =======================================================================================
  // rolling ground mist: two noise layers following the camera, scrolling in opposite drifts
  const mistTex = getSprite('mist');
  const mistLayers: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; y: number; speed: THREE.Vector2; scale: number }[] = [];
  for (const [y, sx, sz, scale, op] of [
    [0.3, 0.012, 0.004, 9, 0.18],
    [1.0, -0.007, 0.009, 15, 0.1],
  ] as const) {
    const tex = mistTex.clone();
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(70 / scale, 70 / scale);
    // ground mist pools in the distance: it thins out to nothing within 1.5–6 m of the camera
    const mat = factory.own(softNear(new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: op, depthWrite: false, color: 0x9fb4c6, fog: true }), 1.5, 6.0));
    disposers.push(() => tex.dispose());
    const mesh = new THREE.Mesh(factory.ownGeo(new THREE.PlaneGeometry(70, 70)), mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    root.add(mesh);
    mistLayers.push({ mesh, mat, y, speed: new THREE.Vector2(sx, sz), scale });
  }
  // moon light shafts slanting through the canopy and over the graveyard
  const MOON_DIR = new THREE.Vector3(-0.35, 0.55, -0.75).normalize();
  const shaftMat = factory.own(
    new THREE.MeshBasicMaterial({ map: getSprite('shaft'), color: 0x9cb8e0, transparent: true, opacity: 0.05, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: true }),
  );
  const shafts: THREE.Matrix4[] = [];
  const shaftSpots: [number, number, number][] = [
    [BANYAN.x - 2, BANYAN.z + 1.5, 1.6],
    [BANYAN.x + 2.5, BANYAN.z - 2, 1.2],
    [-6, 34, 1.4],
    [-24, 6, 2.2],
    [-20, -6, 1.6],
    [-33, 3, 1.8],
    [0, 3, 1.4],
    [27, 2, 1.6],
    [0, -22, 1.2],
  ];
  {
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(up, MOON_DIR);
    for (const [x, z, w] of shaftSpots) {
      const len = 12;
      const center = new THREE.Vector3(x, 0, z).addScaledVector(MOON_DIR, len / 2);
      shafts.push(new THREE.Matrix4().compose(center, q, new THREE.Vector3(w, len, 1)));
      const q2 = q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(up, Math.PI / 2));
      shafts.push(new THREE.Matrix4().compose(center, q2, new THREE.Vector3(w, len, 1)));
    }
  }
  const shaftMesh = addInstanced(factory.ownGeo(new THREE.PlaneGeometry(1, 1)), shaftMat, shafts);
  if (shaftMesh) shaftMesh.renderOrder = 4;

  // rain (Chapter 2 weather moments): streak sprites recycled around the camera
  const RAIN = 700;
  const rainPos = new Float32Array(RAIN * 3);
  const rainGeo = factory.ownGeo(new THREE.BufferGeometry());
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = factory.own(
    // rain streaks never cross the lens: invisible inside 1 m, ≤ 18 px tall
    softNear(new THREE.PointsMaterial({ map: getSprite('rain'), size: 0.5, color: 0xa8c0d0, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true }), 1.0, 2.5, 18),
  );
  const rainPts = new THREE.Points(rainGeo, rainMat);
  rainPts.frustumCulled = false;
  root.add(rainPts);
  for (let i = 0; i < RAIN; i++) rainPos.set([(rand() - 0.5) * 30, rand() * 12, (rand() - 0.5) * 30], i * 3);

  // pond lotus blossoms
  {
    const g = factory.ownGeo(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(extraLotus.flatMap((v) => [v.x, v.y, v.z]), 3));
    const pts = new THREE.Points(g, factory.own(new THREE.PointsMaterial({ map: getSprite('lotus'), size: 0.42, transparent: true, alphaTest: 0.3, depthWrite: false, sizeAttenuation: true })));
    root.add(pts);
  }

  // crows perched on dead trees; they scatter when you come close
  const crowGeo = factory.ownGeo(factory.crowGeometry());
  const crowMat = factory.own(new THREE.MeshStandardMaterial({ color: 0x060608, roughness: 0.45, metalness: 0.1 }));
  const crowData = crowPerches.map((p) => ({ home: p.clone(), pos: p.clone(), vel: new THREE.Vector3(), yaw: rand() * Math.PI * 2, state: 0 as 0 | 1 | 2, t: 0 }));
  const crowMesh = crowData.length > 0 ? new THREE.InstancedMesh(crowGeo, crowMat, crowData.length) : null;
  if (crowMesh) {
    crowMesh.frustumCulled = false;
    root.add(crowMesh);
    disposers.push(() => crowMesh.dispose());
  }

  // decals (instanced projected quads sharing one atlas) + wet footprints behind the player
  const decalMat = factory.own(
    new THREE.MeshStandardMaterial({ map: getSprite('decals'), transparent: true, depthWrite: false, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  );
  decalMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aDecal;\nvarying float vDecalA;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = uv * vec2(0.25, 0.5) + aDecal.xy;\nvDecalA = aDecal.z;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vDecalA;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vDecalA;');
  };
  decalMat.customProgramCacheKey = () => 'solDecal';
  const decalCell = (kind: DecalKind): [number, number] => {
    const idx = DECAL[kind];
    return [(idx % 4) * 0.25, idx < 4 ? 0.5 : 0];
  };
  const decalQuad = factory.ownGeo(new THREE.PlaneGeometry(1, 1));
  const makeDecalMesh = (count: number) => {
    const g = decalQuad.clone();
    factory.ownGeo(g);
    const attr = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    g.setAttribute('aDecal', attr);
    const mesh = new THREE.InstancedMesh(g, decalMat, count);
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    disposers.push(() => mesh.dispose());
    root.add(mesh);
    return { mesh, attr };
  };
  {
    const { mesh, attr } = makeDecalMesh(decals.length);
    decals.forEach((d, i) => {
      tmpE.set(d.rot[0], d.rot[1], d.rot[2], 'YXZ');
      tmpQ.setFromEuler(tmpE);
      tmpS.set(d.size, d.size, 1);
      tmpP.set(d.pos[0], d.pos[1], d.pos[2]);
      mesh.setMatrixAt(i, new THREE.Matrix4().compose(tmpP, tmpQ, tmpS));
      const [u, v] = decalCell(d.kind);
      attr.setXYZW(i, u, v, d.alpha, 0);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
  const FOOT = 28;
  const foot = makeDecalMesh(FOOT);
  foot.mesh.frustumCulled = false;
  const footAge = new Float32Array(FOOT).fill(999);
  let footCursor = 0;
  let footSide = 1;
  const [footU, footV] = decalCell('footprint');
  for (let i = 0; i < FOOT; i++) foot.attr.setXYZW(i, footU, footV, 0, 0);
  offs.push(
    state.events.on('footstep', ({ surface }) => {
      if (surface !== 'mud') return;
      const p = state.player;
      const i = footCursor;
      footCursor = (footCursor + 1) % FOOT;
      footSide = -footSide;
      const fx = -Math.sin(p.yaw);
      const fz = -Math.cos(p.yaw);
      tmpE.set(-Math.PI / 2, p.yaw, 0, 'YXZ');
      tmpQ.setFromEuler(tmpE);
      tmpS.set(0.32, 0.32, 1);
      tmpP.set(p.x + fz * 0.13 * footSide - fx * 0.2, groundHeight(p.x, p.z) + 0.018, p.z - fx * 0.13 * footSide - fz * 0.2);
      foot.mesh.setMatrixAt(i, new THREE.Matrix4().compose(tmpP, tmpQ, tmpS));
      foot.mesh.instanceMatrix.needsUpdate = true;
      footAge[i] = 0;
    }),
  );

  // per-frame atmosphere & environment reactions
  const ghostNear = { v: 0 };
  let lastChapter = state.chapter;
  let wellCooldown = 0;
  let dripTimer = 2;
  const crowM = new THREE.Matrix4();
  updaters.push((dt, t, cam) => {
    cam.getWorldPosition(camPos);
    const g = state.ghost;
    const ghostActive = g.state !== 'DORMANT';
    const gdPlayer = ghostActive ? Math.hypot(g.x - state.player.x, g.z - state.player.z) : 999;
    // "the wind stops" when she is near
    ghostNear.v += ((gdPlayer < 14 ? 1 - gdPlayer / 14 : 0) - ghostNear.v) * Math.min(1, dt * 1.5);
    WIND.uSolTime.value = t;
    const windTarget = state.weather.wind * (1 - ghostNear.v * 0.95);
    WIND.uSolWind.value += (windTarget - WIND.uSolWind.value) * Math.min(1, dt * 1.2);
    SURFACE.uSolWetness.value += (0.25 + state.weather.rain * 0.65 - SURFACE.uSolWetness.value) * Math.min(1, dt * 0.3);
    // ground mist
    for (const m of mistLayers) {
      m.mesh.position.set(Math.round(camPos.x / 4) * 4, m.y, Math.round(camPos.z / 4) * 4);
      const map = m.mat.map;
      if (map) {
        map.offset.x = (m.mesh.position.x / 70) * map.repeat.x + t * m.speed.x;
        map.offset.y = (-m.mesh.position.z / 70) * map.repeat.y + t * m.speed.y;
      }
      m.mat.opacity = (m.y < 0.5 ? 0.18 : 0.1) * (state.chapter === 2 ? 1.3 : state.chapter === 3 ? 0.9 : 1) * state.fx.mist;
      m.mesh.visible = state.fx.mist > 0.01;
      m.mat.color.setHex(state.chapter === 3 ? 0xb07070 : 0x9fb4c6);
    }
    shaftMat.opacity = (state.chapter === 3 ? 0.035 : state.chapter === 2 ? 0.03 : 0.055) * Math.min(1, state.fx.mist * 1.5);
    if (shaftMesh) shaftMesh.visible = state.fx.mist > 0.01;
    shaftMat.color.setHex(state.chapter === 3 ? 0xd06060 : 0x9cb8e0);
    // rain
    rainMat.opacity = state.weather.rain * 0.45;
    rainPts.visible = state.weather.rain > 0.01 && state.fx.particles > 0.01;
    rainGeo.setDrawRange(0, Math.round(RAIN * Math.min(1, 0.4 + state.fx.particles * 0.6)));
    if (rainPts.visible) {
      for (let i = 0; i < RAIN; i++) {
        let y = (rainPos[i * 3 + 1] ?? 0) - dt * 11;
        let x = rainPos[i * 3] ?? 0;
        let z = rainPos[i * 3 + 2] ?? 0;
        if (y < 0 || Math.abs(x - camPos.x) > 15 || Math.abs(z - camPos.z) > 15) {
          y = 6 + rand() * 6;
          x = camPos.x + (rand() - 0.5) * 30;
          z = camPos.z + (rand() - 0.5) * 30;
        }
        rainPos[i * 3] = x - dt * 0.6;
        rainPos[i * 3 + 1] = y;
        rainPos[i * 3 + 2] = z;
      }
      (rainGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
    // fireflies scatter away from her
    if (ghostActive) {
      for (let i = 0; i < flyCount; i++) {
        const dx = (flyPos[i * 3] ?? 0) - g.x;
        const dz = (flyPos[i * 3 + 2] ?? 0) - g.z;
        const d = Math.hypot(dx, dz);
        if (d < 7 && d > 0.01) {
          const push = (7 - d) * 0.9;
          flyPos[i * 3] = (flyPos[i * 3] ?? 0) + (dx / d) * push;
          flyPos[i * 3 + 2] = (flyPos[i * 3 + 2] ?? 0) + (dz / d) * push;
          flyPos[i * 3 + 1] = (flyPos[i * 3 + 1] ?? 0) + push * 0.3;
        }
      }
      (flyGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
    // crows: perched → startled → flown (respawn later)
    if (crowMesh) {
      crowData.forEach((c, i) => {
        const pd = Math.hypot(c.home.x - state.player.x, c.home.z - state.player.z);
        const gd = ghostActive ? Math.hypot(c.home.x - g.x, c.home.z - g.z) : 999;
        if (c.state === 0 && (pd < 6.5 || gd < 6)) {
          c.state = 1;
          c.t = 0;
          const a = rand() * Math.PI * 2;
          c.vel.set(Math.cos(a) * 4, 3 + rand() * 2, Math.sin(a) * 4);
          if (i === 0 || rand() < 0.3) state.events.emit('sfx', { name: 'crows' });
        }
        if (c.state === 1) {
          c.t += dt;
          c.pos.addScaledVector(c.vel, dt);
          c.vel.y += dt * 1.5;
          c.yaw = Math.atan2(c.vel.x, c.vel.z);
          if (c.t > 4) {
            c.state = 2;
            c.t = 0;
          }
        } else if (c.state === 2) {
          c.t += dt;
          if (c.t > 45 && pd > 14) {
            c.state = 0;
            c.pos.copy(c.home);
          }
        }
        const flap = c.state === 1 ? 1 + Math.sin(t * 30 + i) * 0.5 : 1;
        tmpE.set(c.state === 1 ? -0.4 : 0, c.yaw + (c.state === 0 ? Math.sin(t * 0.7 + i) * 0.3 : 0), 0);
        tmpQ.setFromEuler(tmpE);
        tmpS.set(flap, c.state === 2 ? 0 : 1, 1);
        crowM.compose(c.pos, tmpQ, tmpS);
        crowMesh.setMatrixAt(i, crowM);
      });
      crowMesh.instanceMatrix.needsUpdate = true;
    }
    // footprints fade
    let footDirty = false;
    for (let i = 0; i < FOOT; i++) {
      if ((footAge[i] ?? 999) > 30) continue;
      footAge[i] = (footAge[i] ?? 0) + dt;
      foot.attr.setZ(i, Math.max(0, 0.6 * (1 - (footAge[i] ?? 0) / 30)));
      footDirty = true;
    }
    if (footDirty) foot.attr.needsUpdate = true;
    // the well whispers when you lean over it
    wellCooldown = Math.max(0, wellCooldown - dt);
    const wd = Math.hypot(state.player.x - WELL1.x, state.player.z - WELL1.z);
    if (wellCooldown <= 0 && wd < 2.1 && state.player.pitch < -0.5 && state.mode === 'playing') {
      wellCooldown = 40;
      state.events.emit('wellWhisper');
    }
    // dripping water by the bathing pond
    dripTimer -= dt;
    if (dripTimer <= 0) {
      dripTimer = 0.8 + rand() * 2.2;
      if (Math.hypot(state.player.x - POND.x, state.player.z - POND.z) < 9 && state.mode === 'playing') state.events.emit('sfx', { name: 'drip' });
    }
    // relight all lanterns (crimson) when the ritual chapter begins
    if (state.chapter !== lastChapter) {
      lastChapter = state.chapter;
      if (state.chapter !== 2)
        for (const l of lanterns) {
          l.dark = 0;
          l.snuff = -1;
        }
    }
  });
  // a sudden gust blows out the distant lanterns (wave outward from the player)
  offs.push(
    state.events.on('gust', () => {
      for (const l of lanterns) {
        const d = Math.hypot(l.x - state.player.x, l.z - state.player.z);
        if (d > 14) l.snuff = (d - 14) * 0.08; // delay grows with distance: a wave of darkness
      }
    }),
  );
  interactables.push(
    {
      id: 'well1',
      position: new THREE.Vector3(WELL1.x, 0.9, WELL1.z),
      radius: 1.0,
      get prompt() {
        return PROMPTS.lookWell;
      },
      canInteract: () => wellCooldown <= 0,
      onInteract: () => {
        wellCooldown = 40;
        state.events.emit('wellWhisper');
      },
    },
    ...[
      { id: 'shrine1', x: SHRINE1.x + 0.6, z: SHRINE1.z },
      { id: 'shrine3', x: 16.2, z: -12.9 },
    ].map((sh) => ({
      id: sh.id,
      position: new THREE.Vector3(sh.x, 0.9, sh.z),
      radius: 0.75,
      get prompt() {
        return PROMPTS.prayShrine;
      },
      canInteract: () => true,
      onInteract: () => state.events.emit('shrinePrayed', { id: sh.id }),
    })),
  );

  const INSCRIPTION_SPOTS = [
    { x: -41.46, y: 1.6, z: 0, yaw: Math.PI / 2 },
    { x: -4.82, y: 2.3, z: -2.0, yaw: Math.PI / 2 },
    { x: 19.8, y: KUTI_FLOOR + 1.7, z: 8.34, yaw: Math.PI },
    { x: -26.97, y: 1.0, z: 3.0, yaw: Math.PI / 2 },
  ];
  const INSCRIPTIONS = INSCRIPTION_TEXTS.map((text, i) => ({ text, ...(INSCRIPTION_SPOTS[i] ?? INSCRIPTION_SPOTS[0]!) }));
  // =======================================================================================
  // v3 mechanics visuals: incense wards, Bronze Mirror vision, coin vision, Ch.3 red ash
  // =======================================================================================
  // ---- incense wards: golden smoke ring (2.5 m) + rising smoke + the planted sticks ----
  const wardVis: { group: THREE.Group; smoke: THREE.Points; smokePos: Float32Array }[] = [];
  {
    const ringMat = factory.own(new THREE.MeshBasicMaterial({ color: 0xffc860, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true }));
    const smokeMat = factory.own(
      new THREE.PointsMaterial({ map: getSprite('fog'), size: 0.9, color: 0xe8c890, transparent: true, opacity: 0.35, depthWrite: false, sizeAttenuation: true, blending: THREE.AdditiveBlending }),
    );
    const ringGeo = factory.ownGeo(new THREE.RingGeometry(2.35, 2.5, 48));
    ringGeo.rotateX(-Math.PI / 2);
    for (let w = 0; w < 2; w++) {
      const group = new THREE.Group();
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.06;
      const sticks = factory.incenseStick();
      const smokePos = new Float32Array(40 * 3);
      const sg = factory.ownGeo(new THREE.BufferGeometry());
      sg.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
      const smoke = new THREE.Points(sg, smokeMat);
      smoke.frustumCulled = false;
      group.add(ring, sticks);
      group.visible = false;
      root.add(group, smoke);
      wardVis.push({ group, smoke, smokePos });
    }
  }
  updaters.push((_dt, t) => {
    wardVis.forEach((v, i) => {
      const w = state.wards[i];
      v.group.visible = !!w;
      v.smoke.visible = !!w;
      if (!w) return;
      v.group.position.set(w.x, groundHeight(w.x, w.z), w.z);
      v.group.rotation.y = t * 0.3;
      const fade = Math.min(1, w.remaining / 2);
      (v.group.children[0] as THREE.Mesh).scale.setScalar(0.96 + Math.sin(t * 3) * 0.04);
      ((v.group.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.55 * fade;
      for (let k = 0; k < 40; k++) {
        const a = (k / 40) * Math.PI * 2 + t * 0.2;
        const life = (t * 0.25 + k / 40) % 1;
        const r = k % 2 === 0 ? 2.42 : 0.15 + life * 0.6;
        v.smokePos[k * 3] = w.x + Math.cos(a) * r;
        v.smokePos[k * 3 + 1] = groundHeight(w.x, w.z) + 0.2 + life * (k % 2 === 0 ? 1.4 : 2.6);
        v.smokePos[k * 3 + 2] = w.z + Math.sin(a) * r;
      }
      (v.smoke.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    });
  });

  // ---- vision targets: uncollected relics & manuscripts ----
  const visionTargets: { id: string; x: number; y: number; z: number }[] = [
    ...MANUSCRIPTS.map((m) => ({ id: `ms${m.id}`, x: m.position[0], y: m.position[1], z: m.position[2] })),
    { id: 'relic_holyWater', x: 30, y: 1.3, z: -8 },
    { id: 'relic_yantra', x: -22, y: 0.8, z: -10 },
    { id: 'relic_mirror', x: -38.5, y: 0.9, z: -1.5 },
    { id: 'rosary', x: -26, y: 0.3, z: 10 },
  ];
  // coin vision: markers seen THROUGH walls while a cursed-coin rush lasts
  const coinMarkers = visionTargets.map((tg) => {
    const sp = new THREE.Sprite(
      factory.own(new THREE.SpriteMaterial({ map: getSprite('soft'), color: 0xd0e8ff, transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })),
    );
    sp.position.set(tg.x, tg.y + 0.5, tg.z);
    sp.scale.setScalar(1.1);
    sp.renderOrder = 20;
    root.add(sp);
    return { sp, id: tg.id };
  });
  // mirror vision: glowing spirit footprints leading toward what is still missing in this zone
  const STEPS = 40;
  const mirrorFoot = makeDecalMesh(STEPS);
  mirrorFoot.mesh.frustumCulled = false;
  const [mfU, mfV] = decalCell('footprint');
  const mirrorFootMat = factory.own(
    new THREE.MeshBasicMaterial({ map: getSprite('decals'), color: 0x7fe8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 }),
  );
  mirrorFootMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aDecal;\nvarying float vDecalA;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = uv * vec2(0.25, 0.5) + aDecal.xy;\nvDecalA = aDecal.z;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vDecalA;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vDecalA;');
  };
  mirrorFootMat.customProgramCacheKey = () => 'solMirrorFoot';
  (mirrorFoot.mesh as THREE.InstancedMesh).material = mirrorFootMat;
  // hidden Khmer wall inscriptions, legible only in the mirror
  const inscriptions: THREE.Mesh[] = [];
  for (const ins of INSCRIPTIONS) {
    const m = new THREE.Mesh(
      factory.ownGeo(new THREE.PlaneGeometry(2.4, 0.6)),
      factory.own(new THREE.MeshBasicMaterial({ map: inscriptionTexture(ins.text.kh), transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })),
    );
    m.position.set(ins.x, ins.y, ins.z);
    m.rotation.y = ins.yaw;
    m.renderOrder = 5;
    root.add(m);
    inscriptions.push(m);
  }
  let mirrorBlend = 0;
  let footTimer = 0;
  const footM = new THREE.Matrix4();
  updaters.push((dt, t) => {
    const p = state.player;
    mirrorBlend += ((state.mirrorVision ? 1 : 0) - mirrorBlend) * Math.min(1, dt * 5);
    const boost = state.coinBoost > 0 ? Math.min(1, state.coinBoost) : 0;
    for (const cm of coinMarkers) {
      const taken = state.collected.has(cm.id) || (cm.id === 'rosary' && (state.rosary || state.flags.rosaryReturned));
      (cm.sp.material as THREE.SpriteMaterial).opacity = taken ? 0 : boost * (0.6 + 0.3 * Math.sin(t * 6));
      cm.sp.visible = !taken && boost > 0.01;
    }
    for (const ins of inscriptions) {
      (ins.material as THREE.MeshBasicMaterial).opacity = mirrorBlend * (0.75 + 0.2 * Math.sin(t * 2));
      ins.visible = mirrorBlend > 0.01;
    }
    mirrorFoot.mesh.visible = mirrorBlend > 0.01;
    footTimer -= dt;
    if (footTimer <= 0) {
      footTimer = 0.35;
      let k = 0;
      if (mirrorBlend > 0.05) {
        const zone = zoneOf(p.x, p.z);
        for (const tg of visionTargets) {
          if (state.collected.has(tg.id)) continue;
          if (tg.id === 'rosary' && (state.rosary || state.flags.rosaryReturned)) continue;
          if (zoneOf(tg.x, tg.z) !== zone) continue;
          const dx = tg.x - p.x;
          const dz = tg.z - p.z;
          const d = Math.hypot(dx, dz);
          if (d < 1.5 || d > 32) continue;
          const yaw = Math.atan2(dx, dz) + Math.PI;
          for (let s = 1; s <= 10 && k < STEPS; s++) {
            const along = 1.2 + s * 0.72;
            if (along > d - 0.6) break;
            const side = s % 2 === 0 ? 0.12 : -0.12;
            const fx = p.x + (dx / d) * along + (dz / d) * side;
            const fz = p.z + (dz / d) * along - (dx / d) * side;
            tmpE.set(-Math.PI / 2, yaw, 0, 'YXZ');
            tmpQ.setFromEuler(tmpE);
            tmpS.set(0.3, 0.3, 1);
            tmpP.set(fx, groundHeight(fx, fz) + 0.03, fz);
            footM.compose(tmpP, tmpQ, tmpS);
            mirrorFoot.mesh.setMatrixAt(k, footM);
            mirrorFoot.attr.setXYZW(k, mfU, mfV, 0.85 * (1 - s / 12), 0);
            k++;
          }
        }
      }
      for (; k < STEPS; k++) mirrorFoot.attr.setZ(k, 0);
      mirrorFoot.attr.needsUpdate = true;
      mirrorFoot.mesh.instanceMatrix.needsUpdate = true;
    }
    mirrorFootMat.opacity = mirrorBlend;
  });

  // ---- Chapter 3: rising red ash embers ----
  const ASH = 140;
  const ashPos = new Float32Array(ASH * 3);
  const ashGeo = factory.ownGeo(new THREE.BufferGeometry());
  ashGeo.setAttribute('position', new THREE.BufferAttribute(ashPos, 3));
  const ashMat = factory.own(
    softNear(new THREE.PointsMaterial({ map: getSprite('soft'), color: 0xff5a2a, size: 0.07, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }), 1.0, 2.5, 8),
  );
  const ash = new THREE.Points(ashGeo, ashMat);
  ash.frustumCulled = false;
  root.add(ash);
  for (let i = 0; i < ASH; i++) ashPos.set([(rand() - 0.5) * 24, rand() * 8, (rand() - 0.5) * 24], i * 3);
  updaters.push((dt, t, cam) => {
    const on = state.chapter === 3 && !state.flags.ritualComplete;
    ashMat.opacity += ((on ? 0.85 : 0) - ashMat.opacity) * Math.min(1, dt * 0.5);
    ash.visible = ashMat.opacity > 0.01 && state.fx.particles > 0.01;
    if (!ash.visible) return;
    ashGeo.setDrawRange(0, Math.round(ASH * Math.min(1, state.fx.particles)));
    cam.getWorldPosition(camPos);
    for (let i = 0; i < ASH; i++) {
      let x = (ashPos[i * 3] ?? 0) + Math.sin(t * 0.7 + i) * dt * 0.3;
      let y = (ashPos[i * 3 + 1] ?? 0) + dt * (0.35 + (i % 5) * 0.08);
      let z = (ashPos[i * 3 + 2] ?? 0) + Math.cos(t * 0.5 + i * 1.7) * dt * 0.3;
      if (y > 9 || Math.abs(x - camPos.x) > 13 || Math.abs(z - camPos.z) > 13) {
        x = camPos.x + (rand() - 0.5) * 24;
        z = camPos.z + (rand() - 0.5) * 24;
        y = 0.1 + rand() * 0.5;
      }
      ashPos[i * 3] = x;
      ashPos[i * 3 + 1] = y;
      ashPos[i * 3 + 2] = z;
    }
    (ashGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  });

  // lantern flicker (layered sines — deterministic, no per-frame Math.random)
  const nL = lanterns.length;
  const flamePos = new Float32Array(nL * 3);
  const glowPos = new Float32Array(nL * 3);
  const flameCol = new Float32Array(nL * 3);
  const glowCol = new Float32Array(nL * 3);
  lanterns.forEach((l, i) => {
    flamePos.set([l.x, l.y, l.z], i * 3);
    glowPos.set([l.x, l.y + 0.09, l.z], i * 3);
  });
  const mkPoints = (pos: Float32Array, col: Float32Array, sprite: 'flame' | 'soft', size: number) => {
    const g = factory.ownGeo(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = factory.own(
      new THREE.PointsMaterial({ map: getSprite(sprite), size, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }),
    );
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    root.add(p);
    return g;
  };
  const flameGeo = mkPoints(flamePos, flameCol, 'flame', 0.34);
  const glowGeo = mkPoints(glowPos, glowCol, 'soft', 2.4);
  const tintC = new THREE.Color();
  // lantern flicker (layered sines — deterministic, no per-frame Math.random)
  updaters.push((_dt: number, t: number) => {
    tintC.setHex(state.chapter === 3 ? 0xff5030 : 0xff9a40);
    const glowK = state.chapter === 2 ? 0.35 : 0.55;
    for (let i = 0; i < nL; i++) {
      const l = lanterns[i]!;
      if (l.snuff >= 0) {
        l.snuff -= _dt;
        if (l.snuff < 0) l.dark = 1;
      }
      // near the spirit, flames gutter and turn cold blue
      const gd = state.ghost.state === 'DORMANT' ? 99 : Math.hypot(state.ghost.x - l.x, state.ghost.z - l.z);
      const cold = gd < 9 ? 1 - gd / 9 : 0;
      const f = (0.85 + 0.1 * Math.sin(t * 9.1 + l.seed) + 0.06 * Math.sin(t * 17.3 + l.seed * 2) + 0.04 * Math.sin(t * 31.7 + l.seed)) * (1 - l.dark) * (1 - cold * 0.55 * (0.6 + 0.4 * Math.sin(t * 23 + l.seed)));
      flameCol[i * 3] = f * (1 - cold * 0.6);
      flameCol[i * 3 + 1] = f * (0.92 - cold * 0.1);
      flameCol[i * 3 + 2] = f * (0.8 + cold * 0.4);
      glowCol[i * 3] = (tintC.r * (1 - cold) + 0.35 * cold) * f * glowK;
      glowCol[i * 3 + 1] = (tintC.g * (1 - cold) + 0.6 * cold) * f * glowK;
      glowCol[i * 3 + 2] = (tintC.b * (1 - cold) + 0.9 * cold) * f * glowK;
    }
    (flameGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    (glowGeo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  });

  // pickup shimmer
  updaters.push((_dt, t) => {
    for (const p of pickupMeshes) {
      if (!p.obj.visible) continue;
      p.obj.position.y = p.baseY + Math.sin(t * 1.5 + p.baseY * 10) * 0.01;
    }
  });

  // seal, vihara lamp, relic display
  updaters.push((_dt, t) => {
    const sealActive = state.chapter === 1 || (state.chapter >= 2 && !state.flags.ritualComplete);
    const pulse = 0.5 + 0.5 * Math.sin(t * (state.chapter === 1 ? 1.5 : 3));
    if (sealGlow) {
      sealGlow.visible = sealActive;
      (sealGlow.material as THREE.SpriteMaterial).opacity = 0.25 + pulse * 0.4;
      (sealGlow.material as THREE.SpriteMaterial).color.setHex(state.flags.ritualComplete ? 0xffd070 : state.chapter === 1 ? 0xff3018 : 0xa01010);
    }
    factory.mats.sealGlow.emissiveIntensity = sealActive ? 0.6 + pulse * 1.2 : 0.1;
    const base = state.chapter === 3 ? (state.flags.ritualComplete ? 9 : 5.5) : state.chapter === 2 ? 3.4 : 4.2;
    viharaLamp.intensity = base + Math.sin(t * 6.1) * 0.25 + Math.sin(t * 11.7) * 0.15;
    viharaLamp.color.setHex(state.chapter === 3 && !state.flags.ritualComplete ? 0xff6a40 : 0xffa860);
    relicDisplay.visible = state.flags.altarSolved;
  });

  // sacred candles: lit / bending (threat telegraph) / out / relighting
  const candleT = [0, 0, 0];
  updaters.push((dt, t) => {
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i]!;
      const st = state.ritual.candles[i] ?? 'lit';
      const showRitual = state.chapter === 3;
      c.group.visible = true;
      const threatened = state.ritual.threatIndex === i;
      candleT[i] = (candleT[i] ?? 0) + dt;
      const mat = c.flame.material as THREE.SpriteMaterial;
      const cs = LAYOUT.candleSpots[i]!;
      const cgd = state.ghost.state === 'DORMANT' ? 99 : Math.hypot(state.ghost.x - cs.x, state.ghost.z - cs.z);
      const coldC = cgd < 7 ? 1 - cgd / 7 : 0;
      mat.color.setRGB(1 - coldC * 0.55, 1 - coldC * 0.2, 1 + coldC * 0.6);
      if (!showRitual) {
        c.flame.visible = state.chapter === 1 || state.chapter === 2;
        const f = 0.9 + 0.08 * Math.sin(t * 8 + i);
        c.flame.scale.set(c.baseScale * 0.55 * f, c.baseScale * f, 1);
        mat.rotation = 0;
        continue;
      }
      if (st === 'out') {
        c.flame.visible = false;
        continue;
      }
      c.flame.visible = true;
      let f = 0.92 + 0.08 * Math.sin(t * 9 + i * 2) + 0.05 * Math.sin(t * 23 + i);
      if (st === 'relighting') f *= 0.4 + 0.6 * Math.min(1, (candleT[i] ?? 0) / 0.8);
      else candleT[i] = 0;
      if (threatened) {
        mat.rotation = 0.55 + Math.sin(t * 14) * 0.25;
        f *= 0.7 + Math.sin(t * 20) * 0.2;
      } else mat.rotation *= 0.85;
      const gold = state.flags.ritualComplete ? 1.6 : 1;
      c.flame.scale.set(c.baseScale * 0.55 * f * gold, c.baseScale * f * gold, 1);
    }
  });

  // gates animation
  updaters.push((dt) => {
    for (const g of gates.values()) {
      const target = g.open ? 1 : 0;
      if (g.t === target) continue;
      g.t = target > g.t ? Math.min(1, g.t + dt * 0.45) : Math.max(0, g.t - dt * 0.45);
      const e = g.t * g.t * (3 - 2 * g.t);
      for (const l of g.leaves) l.pivot.rotation.y = l.openAngle * e;
      if (g.slab) g.slab.position.z = g.slabOpenOffset * e;
    }
  });

  // ---------------------------------------------------------------------------------------
  // Gate state from flags + events
  // ---------------------------------------------------------------------------------------
  const gateFlag: Record<GateId, () => boolean> = {
    gate1: () => state.flags.gate1Open,
    gate2: () => state.flags.gate2Open,
    gate3: () => state.flags.gate3Open,
    crypt: () => state.flags.cryptOpen,
    back: () => state.flags.backGateOpen,
  };
  const setGate = (g: GateModel, open: boolean, instant: boolean) => {
    g.open = open;
    g.collider.enabled = !open;
    if (instant) {
      g.t = open ? 1 : 0;
      for (const l of g.leaves) l.pivot.rotation.y = l.openAngle * g.t;
      if (g.slab) g.slab.position.z = g.slabOpenOffset * g.t;
    }
  };
  for (const g of gates.values()) setGate(g, gateFlag[g.id](), true);

  // ---------------------------------------------------------------------------------------
  // Ground height & surfaces
  // ---------------------------------------------------------------------------------------
  const groundHeight = (x: number, z: number): number => grounds.heightAt(x, z);
  const surfaceAt = (x: number, z: number): Surface => grounds.surfaceAt(x, z);

  // ---------------------------------------------------------------------------------------
  // Ghost filter & waypoint graph
  // ---------------------------------------------------------------------------------------
  const sanctuaryActive = () => state.chapter < 2 || state.ritual.active;
  const filterNormal: ColliderFilter = (b) => b.mask !== 'player' && !(b === sanctuaryBox && !sanctuaryActive());
  const filterAttack: ColliderFilter = (b) => b.mask !== 'player' && b !== sanctuaryBox;
  const graphFilter: ColliderFilter = (b) => b.mask !== 'player' && b !== sanctuaryBox;

  const nodes: WaypointNode[] = [];
  {
    const candidates: [number, number][] = [];
    const grid = (r: Rect, step: number) => {
      for (let x = r.minX; x <= r.maxX + 1e-6; x += step) {
        for (let z = r.minZ; z <= r.maxZ + 1e-6; z += step) candidates.push([x, z]);
      }
    };
    grid({ minX: -20, maxX: 20, minZ: 17.5, maxZ: 41.5 }, 4);
    grid({ minX: -10.5, maxX: 10.5, minZ: -10.5, maxZ: 13.5 }, 3.5);
    grid({ minX: -41.5, maxX: -14, minZ: -13.5, maxZ: 13.5 }, 3.9);
    grid({ minX: 14, maxX: 41.5, minZ: -13.5, maxZ: 13.5 }, 3.9);
    // hand-authored connectors: gates, door thresholds, back path, dock, Vihara interior
    candidates.push(
      [0, 17.2], [0, 13], [-13.6, 0], [-10.4, 0], [13.6, 0], [10.4, 0], [0, -10.4], [0, -13.6],
      [0, -18], [0, -23], [0, -28], [-4, -32.5], [4, -32.5], [0, -33.5],
      [0, 11.6], [0, 6.2], [-3.2, 5.6], [3.2, 5.6], [-3.2, -1.6], [3.2, -1.6], [0, 0.4],
      [-30.4, 0], [-29, 2.4], [-29, -2.4],
    );
    for (const k of kutis) {
      const s = k.flip ? -1 : 1;
      candidates.push([k.cx, k.cz + s * (-2.5 - 2.0)], [k.cx, k.cz + s * (-2.5 + 1.2)], [k.cx - 1.6, k.cz], [k.cx + 1.6, k.cz]);
    }
    for (const [x, z] of candidates) {
      if (colliders.circleBlocked(x, z, 0.6, graphFilter)) continue;
      if (nodes.some((n) => Math.hypot(n.x - x, n.z - z) < 1.2)) continue;
      nodes.push({ x, z, sanctuary: inRect(LAYOUT.viharaInterior, x, z, 0.5), neighbors: [] });
    }
  }
  const rebuildGraph = () => {
    for (const n of nodes) n.neighbors.length = 0;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]!;
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j]!;
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        if (d > 6.2) continue;
        if (colliders.segmentBlocked(a.x, a.z, b.x, b.z, 0.38, graphFilter)) continue;
        a.neighbors.push(j);
        b.neighbors.push(i);
      }
    }
  };
  rebuildGraph();

  // ---------------------------------------------------------------------------------------
  // Event wiring
  // ---------------------------------------------------------------------------------------
  offs.push(
    state.events.on('gateOpened', ({ gate, instant }) => {
      const g = gates.get(gate);
      if (!g) return;
      setGate(g, true, instant);
      rebuildGraph();
    }),
  );
  // dynamic shadow casters (doors, monk, boat, crypt slab…) must also be seen by the shadow pass
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.castShadow && o.layers.isEnabled(0)) o.layers.enable(SHADOW_LAYER);
  });
  root.updateMatrixWorld(true);

  // Distance culling for small props: past fogReach(density, 1.9) metres fog hides > 97 % of them, so
  // they leave every pass (layer mask 0). Layers, not `.visible`, so game logic keeps owning
  // visibility. Fog-less materials (vision aids meant to read through the murk) are never culled.
  const details: { o: THREE.Object3D; mask: number; c: THREE.Vector3 }[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!(m.isMesh || (o as THREE.Sprite).isSprite || (o as THREE.Points).isPoints)) return;
    if ((o as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material)) return;
    if ((m.material as { fog?: boolean }).fog !== true) return;
    const g = m.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const s = g.boundingSphere;
    if (!s || s.radius * o.matrixWorld.getMaxScaleOnAxis() > 4) return;
    details.push({ o, mask: o.layers.mask, c: s.center.clone() });
  });
  const cullCam = new THREE.Vector3();
  const cullAt = new THREE.Vector3();
  const cullLast = new THREE.Vector3(1e9, 0, 0);
  let cullTick = 0;
  updaters.push((_dt, _time, camera) => {
    cullCam.setFromMatrixPosition(camera.matrixWorld);
    // every 4th frame, or at once after a jump (teleport, checkpoint load, camera-mode switch)
    if (cullTick++ % 4 !== 0 && cullCam.distanceToSquared(cullLast) < 16) return;
    cullLast.copy(cullCam);
    const fog = (root.parent as THREE.Scene | null)?.fog;
    const reach = fog instanceof THREE.FogExp2 ? fogReach(fog.density, 1.9) : Infinity;
    const reach2 = reach * reach;
    for (const e of details) {
      cullAt.copy(e.c).applyMatrix4(e.o.matrixWorld);
      e.o.layers.mask = cullAt.distanceToSquared(cullCam) < reach2 ? e.mask : 0;
    }
  });

  const world: World = {
    root,
    bounds: LAYOUT.bounds,
    colliders,
    interactables,
    hidingSpots,
    nodes,
    statues,
    placements,
    ghostFilter: (altarAttack) => (altarAttack ? filterAttack : filterNormal),
    rebuildGraph,
    groundHeight,
    surfaceAt,
    update(dt, time, camera) {
      for (const u of updaters) u(dt, time, camera);
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      for (const d of disposers) d();
      root.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Sprite) {
          if (!(o instanceof THREE.Sprite)) o.geometry.dispose();
        }
      });
      factory.dispose();
      root.removeFromParent();
      root.clear();
      colliders.clear();
      interactables.length = 0;
      hidingSpots.length = 0;
      nodes.length = 0;
      statues.length = 0;
    },
  };
  return world;
}

// =============================================================================================
// Fortress map, Phase 1: the empty 160 m shell (dev preview: `?layout=fortress`)
// =============================================================================================

/** Named teleport targets: 'spawn', 'zone1'…'zone4', 'trail', or any MAP_LAYOUT id. */
export function layoutPoint(name: string, fortress: boolean): { x: number; z: number; yaw: number } | null {
  const centres: Record<string, readonly [number, number, number, number]> = {
    //        classic x, z      fortress x, z
    zone1: [0, 30, 0, 48],
    zone2: [-28, 0, -44, 0],
    zone3: [28, 0, 44, 0],
    zone4: [0, 11, 0, 16],
    trail: [0, -24, 0, -44],
  };
  const c = centres[name];
  if (c) return fortress ? { x: c[2], z: c[3], yaw: 0 } : { x: c[0], z: c[1], yaw: 0 };
  const e = MAP_LAYOUT.find((l) => l.id === name);
  if (!e) return null;
  const p = fortress ? e.pos : e.old;
  return p ? { x: p[0], z: p[2] + (e.kind === 'spawn' ? 0 : 1.6), yaw: 0 } : null;
}

/**
 * The fortress shell: ground, bamboo palisade, zone walls with gate openings, the river trail,
 * and plain terraces / floors / stairs / bridge at their final heights, so the 160 m space and
 * its walking surfaces can be judged before the architecture and content move in (Phases 2–3).
 * No gameplay objects are placed here.
 */
export function buildFortressPreview(state: GameState): World {
  const root = new THREE.Group();
  root.name = 'world';
  const factory = new PropFactory();
  const colliders = new ColliderGrid(4);
  const batch = new StaticBatcher();
  const grounds = new GroundMap();
  const rand = mulberry32(1594);
  const updaters: ((dt: number, t: number, cam: THREE.Camera) => void)[] = [];
  const disposers: (() => void)[] = [];
  const P = FORTRESS.palisade;
  const B = FORTRESS.bounds;

  // ---- ground ----
  {
    const size = B * 2 + 12;
    const g = new THREE.PlaneGeometry(size, size, 1, 1);
    g.rotateX(-Math.PI / 2);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * size * 0.2, uv.getY(i) * size * 0.2);
    const ground = new THREE.Mesh(factory.ownGeo(g), factory.mats.ground);
    ground.receiveShadow = true;
    ground.matrixAutoUpdate = false;
    root.add(ground);
  }
  const slab = (minX: number, maxX: number, minZ: number, maxZ: number, y: number, mat: MatKey, surface: Surface) => {
    const h = Math.max(0.04, y);
    batch.add([{ geo: boxGeo(maxX - minX, h, maxZ - minZ, mat), mat }], (minX + maxX) / 2, h / 2, (minZ + maxZ) / 2, 0, false);
    grounds.push({ minX, maxX, minZ, maxZ, y: y > 0.05 ? y : 0, surface });
  };
  /** Stair drawn as a wedge of steps and walked as a ramp from `y0` up to `y`. */
  const stair = (minX: number, maxX: number, minZ: number, maxZ: number, y: number, low: NonNullable<GroundRect['ramp']>, mat: MatKey, surface: Surface, y0 = 0) => {
    const steps = Math.max(2, Math.round((y - y0) / 0.15));
    const alongZ = low === 'minZ' || low === 'maxZ';
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const top = y0 + ((y - y0) * (i + 1)) / steps;
      let a0 = minX;
      let a1 = maxX;
      let b0 = minZ;
      let b1 = maxZ;
      if (alongZ) {
        const lo = low === 'minZ' ? minZ + (maxZ - minZ) * t0 : maxZ - (maxZ - minZ) * t1;
        b0 = lo;
        b1 = lo + (maxZ - minZ) / steps;
      } else {
        const lo = low === 'minX' ? minX + (maxX - minX) * t0 : maxX - (maxX - minX) * t1;
        a0 = lo;
        a1 = lo + (maxX - minX) / steps;
      }
      batch.add([{ geo: boxGeo(a1 - a0, top, b1 - b0, mat), mat }], (a0 + a1) / 2, top / 2, (b0 + b1) / 2, 0, false);
    }
    grounds.push({ minX, maxX, minZ, maxZ, y, y0, surface, ramp: low });
  };
  const wallX = (x0: number, x1: number, z: number) => {
    batch.add(factory.wall(x1 - x0, 2.6, 0.6), (x0 + x1) / 2, 0, z, 0);
    colliders.add(x0, x1, z - 0.3, z + 0.3, 'all', 'wall');
  };
  const wallZ = (z0: number, z1: number, x: number) => {
    batch.add(factory.wall(z1 - z0, 2.6, 0.6), x, 0, (z0 + z1) / 2, Math.PI / 2);
    colliders.add(x - 0.3, x + 0.3, z0, z1, 'all', 'wall');
  };

  // ---- roads and walkways ----
  slab(-2, 2, 25.4, 72, 0.04, 'stone', 'stone'); // courtyard road
  slab(2, 21, 46.8, 49.2, 0.04, 'stone', 'stone'); // road → Sala Chan
  slab(-17, -2, 44.8, 47.2, 0.04, 'stone', 'stone'); // road → bridge
  slab(-1.6, 1.6, 12, 24.6, 0.04, 'stone', 'stone'); // Gate 1 → Vihear stair
  slab(-58, -18.4, -1.2, 1.2, 0.04, 'laterite', 'stone'); // graveyard spine
  slab(18.4, 62, -1.2, 1.2, 0.04, 'laterite', 'stone'); // compound spine
  slab(-1.4, 1.4, -62, -18.4, 0.04, 'laterite', 'stone'); // river trail

  // ---- Longvek bamboo palisade (2 rows, instanced per 38 m run) + colliders ----
  {
    const geo = factory.ownGeo(new THREE.CylinderGeometry(0.07, 0.09, 1, 5, 1, true));
    geo.translate(0, 0.5, 0);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const run = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.ceil(len / 0.42);
      const list: THREE.Matrix4[] = [];
      for (let row = 0; row < 2; row++) {
        for (let i = 0; i <= n; i++) {
          const t = (i + row * 0.5) / n;
          const off = (row - 0.5) * 0.7 + (rand() - 0.5) * 0.2;
          const x = x0 + (x1 - x0) * t + (z0 === z1 ? 0 : off);
          const z = z0 + (z1 - z0) * t + (z0 === z1 ? off : 0);
          e.set((rand() - 0.5) * 0.08, rand() * Math.PI, (rand() - 0.5) * 0.08);
          q.setFromEuler(e);
          const w = 0.9 + rand() * 0.6;
          list.push(m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(w, 6.5 + rand() * 3, w)).clone());
        }
      }
      const mesh = new THREE.InstancedMesh(geo, factory.mats.bamboo, list.length);
      list.forEach((mm, i) => mesh.setMatrixAt(i, mm));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      disposers.push(() => mesh.dispose());
      root.add(mesh);
    };
    for (let k = -P; k < P; k += 38) {
      const k1 = Math.min(P, k + 38);
      run(k, P, k1, P);
      run(k, -P, k1, -P);
      run(-P, k, -P, k1);
      run(P, k, P, k1);
    }
    colliders.add(-B, B, P - 0.6, B, 'all', 'palisade');
    colliders.add(-B, B, -B, -P + 0.6, 'all', 'palisade');
    colliders.add(-B, -P + 0.6, -B, B, 'all', 'palisade');
    colliders.add(P - 0.6, B, -B, B, 'all', 'palisade');
  }

  // ---- zone walls with gate openings (3.2 m) ----
  wallX(-74, -1.6, 25);
  wallX(1.6, 74, 25); // Gate 1
  wallZ(-18, -1.6, -18);
  wallZ(1.6, 25, -18); // Gate 2
  wallZ(-18, -1.6, 18);
  wallZ(1.6, 25, 18); // Gate 3
  wallX(-18, -1.6, -18);
  wallX(1.6, 18, -18); // Back Gate
  wallX(-74, -18, -25);
  wallX(18, 74, -25); // south edges of the graveyard / compound
  wallZ(-25, -18, -18);
  wallZ(-25, -18, 18);
  wallZ(-72, -18.4, -4);
  wallZ(-72, -18.4, 4); // river trail
  // river
  {
    const wg = new THREE.PlaneGeometry(B * 2, 10, 1, 1);
    wg.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(factory.ownGeo(wg), factory.mats.water);
    water.position.set(0, 0.05, -73);
    root.add(water);
  }

  // ---- walking surfaces at their final heights ----
  // Preah Vihear terrace (0.4 m) with the front (north) stair
  slab(-7, 7, -8.5, 9.5, 0.4, 'stone', 'stone');
  stair(-2.3, 2.3, 9.5, 12, 0.4, 'maxZ', 'stone', 'stone');
  // Sala Chan terrace (14 × 10 m, 0.6 m) with stairs on the west and south sides
  slab(21, 35, 43, 53, 0.6, 'stone', 'wood');
  stair(18.8, 21, 46.6, 49.4, 0.6, 'minX', 'wood', 'wood');
  stair(26.6, 29.4, 40.8, 43, 0.6, 'minZ', 'wood', 'wood');
  // five Kuti floors (0.9 m) with a stair each
  for (const id of ['kuti1', 'kuti2', 'kuti3', 'kuti4', 'kuti5']) {
    const k = MAP_LAYOUT.find((e) => e.id === id);
    if (!k) continue;
    const [x, , z] = k.pos;
    slab(x - 3, x + 3, z - 2.5, z + 2.5, 0.9, 'wood', 'wood');
    stair(x - 0.8, x + 0.8, z - 4.6, z - 2.5, 0.9, 'minZ', 'wood', 'wood');
  }
  // lotus pond with a wooden bridge (deck 0.5 m, a ramp at each end)
  {
    const pg = new THREE.PlaneGeometry(22, 14, 1, 1);
    pg.rotateX(-Math.PI / 2);
    const pond = new THREE.Mesh(factory.ownGeo(pg), factory.mats.water);
    pond.position.set(-28, 0.04, 46);
    root.add(pond);
    slab(-37, -19, 45, 47, 0.5, 'wood', 'wood');
    stair(-39.2, -37, 45, 47, 0.5, 'minX', 'wood', 'wood');
    stair(-19, -16.8, 45, 47, 0.5, 'maxX', 'wood', 'wood');
    // the pond blocks walking except across the bridge
    colliders.add(-39, -17, 39, 44.9, 'all', 'pond');
    colliders.add(-39, -17, 47.1, 53, 'all', 'pond');
  }
  // dock
  slab(-2.6, -0.9, -69.5, -62.5, 0.2, 'wood', 'wood');

  const cells = batch.build(factory, root, factory.own(new THREE.MeshBasicMaterial()));
  let tick = 0;
  const cam = new THREE.Vector3();
  updaters.push((_dt, _t, camera) => {
    if (tick++ % 8 !== 0) return;
    cam.setFromMatrixPosition(camera.matrixWorld);
    for (const c of cells) c.group.visible = Number.isNaN(c.x) || cellVisible(c.x, c.z, cam.x, cam.z);
  });
  root.updateMatrixWorld(true);

  // ---- waypoints: a grid over every zone, auto-connected with line of sight ----
  const nodes: WaypointNode[] = [];
  const filter: ColliderFilter = (b) => b.mask !== 'player';
  for (const key of [1, 2, 3, 4, 'trail'] as const) {
    const r = FORTRESS.zones[key];
    const step = key === 'trail' ? 5 : 6;
    for (let x = r.minX + 2; x <= r.maxX - 2; x += step) {
      for (let z = r.minZ + 2; z <= r.maxZ - 2; z += step) {
        if (colliders.circleBlocked(x, z, 0.6, filter)) continue;
        nodes.push({ x, z, sanctuary: false, neighbors: [] });
      }
    }
  }
  for (const [x, z] of [
    [0, 25], [0, 22], [0, 28], [-18, 0], [-21, 0], [-15, 0], [18, 0], [21, 0], [15, 0], [0, -18], [0, -15], [0, -21],
  ] as const) nodes.push({ x, z, sanctuary: false, neighbors: [] });
  const rebuildGraph = () => {
    for (const n of nodes) n.neighbors.length = 0;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i]!;
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j]!;
        if (Math.hypot(a.x - b.x, a.z - b.z) > 9) continue;
        if (colliders.segmentBlocked(a.x, a.z, b.x, b.z, 0.38, filter)) continue;
        a.neighbors.push(j);
        b.neighbors.push(i);
      }
    }
  };
  rebuildGraph();
  void state;

  return {
    root,
    bounds: FORTRESS.bounds,
    colliders,
    interactables: [],
    hidingSpots: [],
    nodes,
    statues: [],
    placements: new Map(),
    ghostFilter: () => filter,
    rebuildGraph,
    groundHeight: (x, z) => grounds.heightAt(x, z),
    surfaceAt: (x, z) => grounds.surfaceAt(x, z),
    update(dt, time, camera) {
      for (const u of updaters) u(dt, time, camera);
    },
    dispose() {
      for (const d of disposers) d();
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
      factory.dispose();
      root.removeFromParent();
      root.clear();
      colliders.clear();
      grounds.clear();
      nodes.length = 0;
    },
  };
}

// =============================================================================================
// `?layout` overlay (dev): colliders, waypoint graph and MAP_LAYOUT points drawn over the world
// =============================================================================================

const LAYOUT_COLORS: Record<LayoutKind, number> = {
  spawn: 0xffffff,
  gate: 0xff9030,
  building: 0xc0a060,
  landmark: 0x8090a0,
  offering: 0xff70c0,
  manuscript: 0xfff060,
  relic: 0x60e0ff,
  oil: 0xffa020,
  coin: 0xd0d8e0,
  incense: 0xb080ff,
  quest: 0x60ff90,
  hide: 0x40a040,
  npc: 0xff6040,
  puzzle: 0xff4040,
};

export function buildLayoutOverlay(world: World, fortress: boolean): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  group.name = 'layout-overlay';
  const owned: { dispose(): void }[] = [];
  const lines = (points: number[], color: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const m = new THREE.LineBasicMaterial({ color, fog: false, transparent: true, opacity: 0.9 });
    owned.push(g, m);
    const l = new THREE.LineSegments(g, m);
    l.frustumCulled = false;
    group.add(l);
  };
  // colliders: footprint at the ground and at 2 m, red = blocks everyone, blue = ghost only, green = player only
  const byMask: Record<string, number[]> = { all: [], ghost: [], player: [] };
  for (const b of world.colliders.boxes) {
    const p = byMask[b.mask] ?? byMask.all!;
    for (const y of [0.06, 2]) {
      p.push(b.minX, y, b.minZ, b.maxX, y, b.minZ, b.maxX, y, b.minZ, b.maxX, y, b.maxZ, b.maxX, y, b.maxZ, b.minX, y, b.maxZ, b.minX, y, b.maxZ, b.minX, y, b.minZ);
    }
  }
  lines(byMask.all!, 0xff4040);
  lines(byMask.ghost!, 0x4080ff);
  lines(byMask.player!, 0x40ff80);
  // waypoint graph
  const graph: number[] = [];
  world.nodes.forEach((n, i) => {
    const y = world.groundHeight(n.x, n.z) + 0.3;
    graph.push(n.x - 0.2, y, n.z, n.x + 0.2, y, n.z, n.x, y, n.z - 0.2, n.x, y, n.z + 0.2);
    for (const j of n.neighbors) {
      if (j < i) continue;
      const m = world.nodes[j]!;
      graph.push(n.x, y, n.z, m.x, world.groundHeight(m.x, m.z) + 0.3, m.z);
    }
  });
  lines(graph, 0x30c0c0);
  // layout points: a 3 m pole per item, coloured by kind
  const byKind = new Map<number, number[]>();
  for (const e of MAP_LAYOUT) {
    const p = fortress ? e.pos : e.old;
    if (!p) continue;
    const color = LAYOUT_COLORS[e.kind];
    const arr = byKind.get(color) ?? [];
    arr.push(p[0], p[1], p[2], p[0], p[1] + 3, p[2], p[0] - 0.4, p[1] + 3, p[2], p[0] + 0.4, p[1] + 3, p[2], p[0], p[1] + 3, p[2] - 0.4, p[0], p[1] + 3, p[2] + 0.4);
    byKind.set(color, arr);
  }
  for (const [color, arr] of byKind) lines(arr, color);
  return {
    group,
    dispose() {
      group.removeFromParent();
      for (const o of owned) o.dispose();
    },
  };
}
