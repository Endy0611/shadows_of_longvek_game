import { describe, expect, it } from 'vitest';
import { CELL_SIZE, CELL_VIEW_RANGE, FORTRESS, GroundMap, MAP_LAYOUT, cellVisible, fortressZoneOf, inRect } from '../../src/world/MapBuilder';

describe('groundHeightAt (GroundMap)', () => {
  const g = new GroundMap();
  // Vihear-like terrace at 0.4 m with a north staircase, and a Kuti floor at 0.9 m reached by a
  // stair from the terrace level (ramp with a raised low end)
  g.push({ minX: -6, maxX: 6, minZ: -8, maxZ: 8, y: 0.4, surface: 'stone' });
  g.push({ minX: -2, maxX: 2, minZ: 8, maxZ: 10, y: 0.4, surface: 'stone', ramp: 'maxZ' });
  g.push({ minX: 20, maxX: 26, minZ: 0, maxZ: 6, y: 0.9, surface: 'wood' });
  g.push({ minX: 18, maxX: 20, minZ: 2, maxZ: 4, y: 0.9, surface: 'wood', ramp: 'minX' });
  // bridge: deck at 0.5 with a ramp at each end
  g.push({ minX: -40, maxX: -20, minZ: 45, maxZ: 47, y: 0.5, surface: 'wood' });
  g.push({ minX: -42, maxX: -40, minZ: 45, maxZ: 47, y: 0.5, surface: 'wood', ramp: 'minX' });
  g.push({ minX: -20, maxX: -18, minZ: 45, maxZ: 47, y: 0.5, surface: 'wood', ramp: 'maxX' });
  // a stair that climbs from a 0.4 m terrace to a 0.9 m floor
  g.push({ minX: 50, maxX: 52, minZ: 0, maxZ: 2, y: 0.9, y0: 0.4, surface: 'wood', ramp: 'minX' });

  it('open ground is 0 (fast path) and mud', () => {
    expect(g.heightAt(60, -60)).toBe(0);
    expect(g.heightAt(7, 0)).toBe(0);
    expect(g.surfaceAt(60, -60)).toBe('mud');
  });

  it('platforms report their height and surface', () => {
    expect(g.heightAt(0, 0)).toBeCloseTo(0.4);
    expect(g.heightAt(23, 3)).toBeCloseTo(0.9);
    expect(g.surfaceAt(0, 0)).toBe('stone');
    expect(g.surfaceAt(23, 3)).toBe('wood');
  });

  it('stairs are smooth ramps: no step larger than a few centimetres', () => {
    expect(g.heightAt(0, 10)).toBeCloseTo(0);
    expect(g.heightAt(0, 9)).toBeCloseTo(0.2);
    expect(g.heightAt(0, 8)).toBeCloseTo(0.4);
    let prev = g.heightAt(0, 10.5);
    for (let z = 10.5; z >= 7; z -= 0.05) {
      const h = g.heightAt(0, z);
      expect(Math.abs(h - prev)).toBeLessThan(0.03);
      prev = h;
    }
  });

  it('ramps in every direction, including from a raised base', () => {
    expect(g.heightAt(19, 3)).toBeCloseTo(0.45);
    expect(g.heightAt(51, 1)).toBeCloseTo(0.65);
    expect(g.heightAt(50, 1)).toBeCloseTo(0.4);
    expect(g.heightAt(52, 1)).toBeCloseTo(0.9);
  });

  it('a bridge can be walked end to end', () => {
    let prev = 0;
    let max = 0;
    for (let x = -43; x <= -17; x += 0.1) {
      const h = g.heightAt(x, 46);
      expect(Math.abs(h - prev)).toBeLessThan(0.04);
      prev = h;
      max = Math.max(max, h);
    }
    expect(max).toBeCloseTo(0.5);
    expect(g.heightAt(-17, 46)).toBe(0);
    expect(g.heightAt(-30, 48)).toBe(0); // off the deck
  });

  it('the highest surface wins where rects overlap', () => {
    const o = new GroundMap();
    o.push({ minX: 0, maxX: 4, minZ: 0, maxZ: 4, y: 0.4, surface: 'stone' });
    o.push({ minX: 1, maxX: 3, minZ: 1, maxZ: 3, y: 0.9, surface: 'wood' });
    expect(o.heightAt(2, 2)).toBeCloseTo(0.9);
    expect(o.surfaceAt(2, 2)).toBe('wood');
    expect(o.heightAt(0.5, 0.5)).toBeCloseTo(0.4);
  });
});

describe('zone-cell visibility', () => {
  it('cells within range are drawn, far cells are not', () => {
    expect(cellVisible(0, 0, 0, 0)).toBe(true);
    expect(cellVisible(60, 0, 0, 0)).toBe(true);
    expect(cellVisible(150, 0, 0, 0)).toBe(false);
    // measured to the nearest edge of the cell, not its centre
    expect(cellVisible(CELL_VIEW_RANGE + CELL_SIZE / 2 - 1, 0, 0, 0)).toBe(true);
    expect(cellVisible(CELL_VIEW_RANGE + CELL_SIZE / 2 + 1, 0, 0, 0)).toBe(false);
  });

  it('from one corner of the fortress the opposite corner is hidden', () => {
    expect(cellVisible(-60, -60, 70, 66)).toBe(false);
    expect(cellVisible(60, 60, 70, 66)).toBe(true);
  });
});

describe('MAP_LAYOUT (160 m fortress map)', () => {
  const count = (kind: string) => MAP_LAYOUT.filter((e) => e.kind === kind).length;
  const byId = (id: string) => MAP_LAYOUT.find((e) => e.id === id)!;

  it('keeps all gameplay content', () => {
    expect(count('manuscript')).toBe(8);
    expect(count('relic')).toBe(3);
    expect(count('offering')).toBe(3);
    expect(count('coin')).toBe(8);
    expect(count('incense')).toBe(6);
    expect(count('oil')).toBeGreaterThanOrEqual(7); // 5 + 2 for the longer walks
    expect(MAP_LAYOUT.filter((e) => e.kind === 'hide' && e.id.startsWith('hide_k'))).toHaveLength(5);
    expect(MAP_LAYOUT.filter((e) => e.id.startsWith('kuti'))).toHaveLength(5);
    for (const id of ['spawn', 'gate1', 'gate2', 'gate3', 'gate_back', 'tray', 'altar', 'buddha', 'boat', 'crypt', 'zodiac', 'rosary', 'monk', 'sala_chan']) {
      expect(byId(id), id).toBeDefined();
    }
  });

  it('ids are unique and every point is inside the world and inside its zone', () => {
    expect(new Set(MAP_LAYOUT.map((e) => e.id)).size).toBe(MAP_LAYOUT.length);
    for (const e of MAP_LAYOUT) {
      const [x, , z] = e.pos;
      expect(Math.abs(x), e.id).toBeLessThanOrEqual(FORTRESS.palisade);
      expect(Math.abs(z), e.id).toBeLessThanOrEqual(FORTRESS.palisade);
      expect(inRect(FORTRESS.zones[e.zone], x, z), `${e.id} in zone ${e.zone}`).toBe(true);
    }
  });

  it('fixed points from the brief', () => {
    expect(byId('spawn').pos).toEqual([0, 0, 66]);
    expect(byId('boat').pos).toEqual([0, 0.2, -70]);
    expect(byId('buddha').pos).toEqual([0, 0.4, -5]);
    expect(FORTRESS.bounds).toBe(80);
  });

  it('coins are split 2 / 3 / 3 across zones 1 / 2 / 3', () => {
    const per = (zone: number) => MAP_LAYOUT.filter((e) => e.kind === 'coin' && e.zone === zone).length;
    expect([per(1), per(2), per(3)]).toEqual([2, 3, 3]);
  });

  it('zone lookup', () => {
    expect(fortressZoneOf(0, 66)).toBe(1);
    expect(fortressZoneOf(0, 0)).toBe(4);
    expect(fortressZoneOf(-40, 0)).toBe(2);
    expect(fortressZoneOf(40, 0)).toBe(3);
    expect(fortressZoneOf(0, -40)).toBe('trail');
    expect(fortressZoneOf(60, -60)).toBe(0);
  });

  it('distances roughly double: spawn → Gate 1 and Gate 2 → crypt', () => {
    const d = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[2]! - b[2]!);
    const ratio1 = d(byId('spawn').pos, byId('gate1').pos) / d(byId('spawn').old!, byId('gate1').old!);
    const ratio2 = d(byId('gate2').pos, byId('crypt').pos) / d(byId('gate2').old!, byId('crypt').old!);
    expect(ratio1).toBeGreaterThan(1.5);
    expect(ratio2).toBeGreaterThan(1.5);
    expect(ratio1).toBeLessThan(2.2);
    expect(ratio2).toBeLessThan(2.2);
  });
});
