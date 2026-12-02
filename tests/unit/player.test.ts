import { describe, expect, it } from 'vitest';
import { STAMINA, Stamina } from '../../src/player/PlayerController';
import { TORCH, stepOil } from '../../src/player/TorchSystem';
import { BREATH_GRACE, stepBreath, type BreathState } from '../../src/player/InteractionSystem';
import { DIFFICULTY } from '../../src/core/GameState';

const run = (s: Stamina, seconds: number, sprint: boolean, moving = true, dt = 0.05) => {
  let sprinting = false;
  for (let t = 0; t < seconds - 1e-9; t += dt) sprinting = s.update(dt, sprint, moving);
  return sprinting;
};

describe('stamina', () => {
  it('a full bar lasts 5 s of sprinting', () => {
    const s = new Stamina();
    expect(run(s, 4.9, true)).toBe(true);
    run(s, 0.2, true);
    expect(s.value).toBe(0);
    expect(s.isSprinting).toBe(false);
  });

  it('does not sprint while standing still', () => {
    const s = new Stamina();
    expect(run(s, 1, true, false)).toBe(false);
    expect(s.value).toBe(STAMINA.max);
  });

  it('regenerates only after the delay, and needs the resume threshold to sprint again', () => {
    const s = new Stamina();
    run(s, 5.05, true); // exhausted (holding Shift after this already counts as rest)
    expect(s.value).toBe(0);
    run(s, STAMINA.regenDelay - 0.1, false);
    expect(s.value).toBe(0);
    run(s, 0.3, false);
    expect(s.value).toBeGreaterThan(0);
    expect(s.value).toBeLessThan(STAMINA.resumeThreshold);
    expect(s.update(0.05, true, true)).toBe(false); // below threshold: no restart
    run(s, 2, false);
    expect(s.update(0.05, true, true)).toBe(true);
  });

  it('caps at max', () => {
    const s = new Stamina();
    run(s, 30, false);
    expect(s.value).toBe(STAMINA.max);
  });
});

describe('torch oil', () => {
  it('never drains in Chapter 1 or when unlit', () => {
    expect(stepOil(50, 10, 1, true)).toBe(50);
    expect(stepOil(50, 10, 2, false)).toBe(50);
  });

  it('drains at the tuned rate and clamps at 0', () => {
    expect(stepOil(50, 10, 2, true)).toBeCloseTo(50 - TORCH.drainPerSec * 10);
    expect(stepOil(1, 100, 3, true)).toBe(0);
  });

  it('a full torch lasts about 3 minutes; Nightmare jars are scarcer', () => {
    expect(100 / TORCH.drainPerSec).toBeGreaterThan(150);
    expect(DIFFICULTY.nightmare.oilJar).toBeLessThan(DIFFICULTY.story.oilJar);
  });
});

describe('breath holding', () => {
  const fresh: BreathState = { breath: 100, holding: false, unheld: 0 };
  const hold = (s: BreathState, seconds: number, key: boolean, inspected = true, dt = 0.05) => {
    let cur = { ...s, gasp: false };
    for (let t = 0; t < seconds - 1e-9; t += dt) {
      cur = stepBreath(cur, dt, inspected, key, 6);
      if (cur.gasp) break;
    }
    return cur;
  };

  it('holding drains the meter over the configured seconds, then gasps', () => {
    const half = hold(fresh, 3, true);
    expect(half.gasp).toBe(false);
    expect(half.breath).toBeCloseTo(50, 0);
    expect(hold(fresh, 6.2, true).gasp).toBe(true);
  });

  it('releasing early while inspected gives you away', () => {
    const held = hold(fresh, 1, true);
    expect(stepBreath(held, 0.05, true, false, 6).gasp).toBe(true);
  });

  it('never holding: a short grace, then a gasp', () => {
    expect(hold(fresh, BREATH_GRACE - 0.2, false).gasp).toBe(false);
    expect(hold(fresh, BREATH_GRACE + 0.2, false).gasp).toBe(true);
  });

  it('refills when not inspected', () => {
    const low = { breath: 10, holding: true, unheld: 0 };
    const r = stepBreath(low, 1, false, true, 6);
    expect(r).toMatchObject({ breath: 50, holding: false, gasp: false });
  });
});
