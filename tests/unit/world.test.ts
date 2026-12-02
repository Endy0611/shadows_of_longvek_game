import { describe, expect, it } from 'vitest';
import {
  ColliderGrid,
  PLAYER_FILTER,
  SPAWN_POOLS,
  pickPlacements,
  reachability,
  seededRandom,
  validSpot,
  zoneOf,
  type SpawnPool,
} from '../../src/world/MapBuilder';
import { AudioSynthesizer } from '../../src/core/AudioSynthesizer';

describe('collider grid', () => {
  it('slides along a wall instead of stopping dead', () => {
    const g = new ColliderGrid();
    g.add(-10, 10, 0, 1); // wall along x at z ∈ [0,1]
    const p = { x: 0, z: -1 };
    g.moveCircle(p, 2, 2, 0.35, PLAYER_FILTER);
    expect(p.z).toBeLessThanOrEqual(-0.35 + 1e-6);
    expect(p.x).toBeCloseTo(2);
  });

  it('does not tunnel through thin walls at high speed', () => {
    const g = new ColliderGrid();
    g.add(0, 0.1, -10, 10);
    const p = { x: -1, z: 0 };
    g.moveCircle(p, 5, 0, 0.35, PLAYER_FILTER);
    expect(p.x).toBeLessThan(0);
  });

  it('ghost-only blockers stop the ghost but not the player; disabled boxes block nothing', () => {
    const g = new ColliderGrid();
    g.add(-1, 1, -1, 1, 'ghost');
    expect(g.circleBlocked(0, 0, 0.3, PLAYER_FILTER)).toBe(false);
    expect(g.circleBlocked(0, 0, 0.3, () => true)).toBe(true);
    const b = g.add(5, 6, 5, 6);
    b.enabled = false;
    expect(g.circleBlocked(5.5, 5.5, 0.3, () => true)).toBe(false);
  });

  it('segment test respects padding', () => {
    const g = new ColliderGrid();
    g.add(-1, 1, -1, 1);
    expect(g.segmentBlocked(-5, 0, 5, 0, 0, () => true)).toBe(true);
    expect(g.segmentBlocked(-5, 1.3, 5, 1.3, 0, () => true)).toBe(false);
    expect(g.segmentBlocked(-5, 1.3, 5, 1.3, 0.5, () => true)).toBe(true);
  });
});

describe('seeded spawn placement (Nightmare)', () => {
  it('PRNG is deterministic per seed and varies across seeds', () => {
    const a = seededRandom(123);
    const b = seededRandom(123);
    const seqA = Array.from({ length: 5 }, () => a());
    expect(Array.from({ length: 5 }, () => b())).toEqual(seqA);
    const c = seededRandom(124);
    expect(Array.from({ length: 5 }, () => c())).not.toEqual(seqA);
    for (const v of seqA) expect(v >= 0 && v < 1).toBe(true);
  });

  it('every pool has ≥ 4 candidates and a canonical spot inside its zone', () => {
    expect(SPAWN_POOLS.length).toBeGreaterThanOrEqual(14);
    for (const p of SPAWN_POOLS) {
      expect(p.spots.length).toBeGreaterThanOrEqual(4);
      const [x, , z] = p.spots[0]!;
      expect(zoneOf(x, z)).toBe(p.zone);
    }
  });

  it('Story always uses the canonical spots', () => {
    const m = pickPlacements(SPAWN_POOLS, 999, false, () => true);
    for (const p of SPAWN_POOLS) expect(m.get(p.id)).toEqual(p.spots[0]);
  });

  it('same seed → same layout; different seeds → different layouts', () => {
    const a = pickPlacements(SPAWN_POOLS, 123, true, () => true);
    const b = pickPlacements(SPAWN_POOLS, 123, true, () => true);
    expect([...a]).toEqual([...b]);
    const layouts = new Set([1, 2, 3, 4, 5, 6].map((s) => JSON.stringify([...pickPlacements(SPAWN_POOLS, s, true, () => true)])));
    expect(layouts.size).toBeGreaterThan(1);
  });

  it('invalid candidates are skipped deterministically, falling back to canonical', () => {
    const pool: SpawnPool = { id: 'x', zone: 1, spots: [[0, 0, 20], [1, 0, 20], [2, 0, 20], [3, 0, 20]] };
    const onlyThird = pickPlacements([pool], 5, true, (s) => s[0] === 2);
    expect(onlyThird.get('x')).toEqual([2, 0, 20]);
    const none = pickPlacements([pool], 5, true, () => false);
    expect(none.get('x')).toEqual([0, 0, 20]);
  });

  it('validator: zone, no collider overlap, reachable from spawn', () => {
    const g = new ColliderGrid();
    // a sealed room in zone 1 (unreachable) and a pillar
    g.add(-10.2, -9.8, 20, 30);
    g.add(-4.2, -3.8, 20, 30);
    g.add(-10.2, -3.8, 29.8, 30.2);
    g.add(-10.2, -3.8, 19.8, 20.2);
    g.add(9, 11, 24, 26);
    const reach = reachability(g, { x: 0, z: 38 });
    expect(validSpot(g, reach, [0, 0, 30], 1)).toBe(true);
    expect(validSpot(g, reach, [10, 0, 25], 1)).toBe(false); // inside the pillar
    expect(validSpot(g, reach, [-7, 0, 25], 1)).toBe(false); // sealed room
    expect(validSpot(g, reach, [-30, 0, 0], 1)).toBe(false); // wrong zone
    expect(validSpot(g, reach, [10, 0.9, 25], 1)).toBe(true); // raised: sits on the pillar, reachable beside it
  });

  it('gates count as open for reachability', () => {
    const g = new ColliderGrid();
    // ring wall around zone 1 interior with a gate
    g.add(-12, 12, 15.8, 16.2);
    g.add(-12.2, -11.8, 16, 44);
    g.add(11.8, 12.2, 16, 44);
    g.add(-12, 12, 43.8, 44.2);
    const reachClosed = reachability(g, { x: 0, z: 10 });
    expect(reachClosed(0, 30)).toBe(false);
    g.boxes[0]!.maxX = -1.5; // split the south wall and put a gate in the gap
    const g2 = new ColliderGrid();
    for (const b of g.boxes) g2.add(b.minX, b.maxX, b.minZ, b.maxZ);
    g2.add(1.5, 12, 15.8, 16.2);
    g2.add(-1.5, 1.5, 15.8, 16.2, 'all', 'gate:test');
    expect(reachability(g2, { x: 0, z: 10 })(0, 30)).toBe(true);
    expect(g2.boxes.find((b) => b.tag === 'gate:test')!.enabled).toBe(true); // restored
  });
});

describe('whispers', () => {
  it('pan opposite to where the spirit really is', () => {
    // player at origin facing −Z (yaw 0): ghost to the right (+x) → whisper from the left
    expect(AudioSynthesizer.oppositePan(0, 0, 0, 10, 0)).toBeLessThan(0);
    expect(AudioSynthesizer.oppositePan(0, 0, 0, -10, 0)).toBeGreaterThan(0);
    const p = AudioSynthesizer.oppositePan(0, 0, 0, 3, -3);
    expect(Math.abs(p)).toBeLessThanOrEqual(1);
  });
});
