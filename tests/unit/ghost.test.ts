import { describe, expect, it } from 'vitest';
import {
  GHOST,
  GHOST_TRANSITIONS,
  GhostState,
  WARD,
  animationFor,
  canDetect,
  canTransition,
  detectionRadius,
  insideAnyWard,
  resolveCatch,
  wardStuns,
} from '../../src/ai/GhostAI';
import { GREED_MAX, greedAura } from '../../src/core/GameState';

const ALL = Object.values(GhostState);

describe('ghost FSM', () => {
  it('has a transition row for every state, all targets valid', () => {
    for (const s of ALL) {
      expect(GHOST_TRANSITIONS[s]).toBeDefined();
      for (const t of GHOST_TRANSITIONS[s]) expect(ALL).toContain(t);
    }
  });

  it('allows the documented transitions and self-loops', () => {
    expect(canTransition('DORMANT', 'PATROL')).toBe(true);
    expect(canTransition('PATROL', 'CHASE')).toBe(true);
    expect(canTransition('CHASE', 'INVESTIGATE')).toBe(true);
    expect(canTransition('PATROL', 'ALTAR_ATTACK')).toBe(true);
    for (const s of ALL) expect(canTransition(s, s)).toBe(true);
  });

  it('rejects illegal transitions', () => {
    expect(canTransition('DORMANT', 'CHASE')).toBe(false);
    expect(canTransition('ILLUSION', 'CHASE')).toBe(false);
    expect(canTransition('STUNNED', 'CHASE')).toBe(false); // must recover first
    expect(canTransition('DORMANT', 'STUNNED')).toBe(false);
  });

  it('can be stunned from every hunting state, and always recovers', () => {
    for (const s of ['PATROL', 'INVESTIGATE', 'CHASE', 'ALTAR_ATTACK'] as const) expect(canTransition(s, 'STUNNED')).toBe(true);
    expect(GHOST_TRANSITIONS.STUNNED).toContain('PATROL');
    expect(GHOST.speed.STUNNED).toBe(0);
  });

  it('every state can reach DORMANT (chapter resets)', () => {
    for (const s of ALL) if (s !== 'DORMANT') expect(canTransition(s, 'DORMANT')).toBe(true);
  });

  it('drives the named animation clips', () => {
    expect(animationFor('CHASE', false)).toBe('Frantic_Chase');
    expect(animationFor('PATROL', false)).toBe('Stalk_Walk');
    expect(animationFor('ALTAR_ATTACK', true)).toBe('Blow_Candle');
    expect(animationFor('ALTAR_ATTACK', false)).toBe('Stalk_Walk');
    expect(animationFor('STUNNED', false)).toBe('Stunned_Recoil');
    expect(animationFor('DORMANT', false)).toBe('Float_Idle');
  });
});

describe('detection math', () => {
  it('radius = (torch ? 14 : 2.8) + (sprint ? 3 : 0) + greed, × multiplier', () => {
    expect(detectionRadius(true, false)).toBe(14);
    expect(detectionRadius(false, false)).toBeCloseTo(2.8);
    expect(detectionRadius(true, true)).toBe(17);
    expect(detectionRadius(false, true)).toBeCloseTo(5.8);
    expect(detectionRadius(true, false, 3)).toBe(17);
    expect(detectionRadius(true, true, 8, 0.85)).toBeCloseTo((14 + 3 + 8) * 0.85);
  });

  it('greed aura grows 1 m per coin, capped at +8', () => {
    expect(greedAura(0)).toBe(0);
    expect(greedAura(3)).toBe(3);
    expect(greedAura(8)).toBe(GREED_MAX);
    expect(greedAura(20)).toBe(GREED_MAX);
    expect(greedAura(-2)).toBe(0);
  });

  const base = { distance: 10, torchOn: true, sprinting: false, lineOfSight: true, hidden: false, seenEntering: false };

  it('sees a lit torch within range with line of sight', () => {
    expect(canDetect(base)).toBe(true);
    expect(canDetect({ ...base, distance: 14.5 })).toBe(false);
  });

  it('needs line of sight beyond close-sense range', () => {
    expect(canDetect({ ...base, lineOfSight: false })).toBe(false);
    expect(canDetect({ ...base, distance: GHOST.closeSense - 0.1, lineOfSight: false })).toBe(true);
  });

  it('a dark, quiet player is only sensed up close', () => {
    expect(canDetect({ ...base, torchOn: false, distance: 4 })).toBe(false);
    expect(canDetect({ ...base, torchOn: false, distance: 2.5 })).toBe(true);
    expect(canDetect({ ...base, torchOn: false, sprinting: true, distance: 5 })).toBe(true);
  });

  it('greed aura extends detection, even in the dark', () => {
    expect(canDetect({ ...base, torchOn: false, distance: 6 })).toBe(false);
    expect(canDetect({ ...base, torchOn: false, distance: 6, greedAura: 4 })).toBe(true);
    expect(canDetect({ ...base, distance: 20, greedAura: 8 })).toBe(true);
  });

  it('hidden players are invisible unless she watched them hide', () => {
    expect(canDetect({ ...base, distance: 1, hidden: true })).toBe(false);
    expect(canDetect({ ...base, distance: 1, hidden: true, seenEntering: true })).toBe(true);
  });

  it('story multiplier shrinks the radius', () => {
    expect(canDetect({ ...base, distance: 13 })).toBe(true);
    expect(canDetect({ ...base, distance: 13, multiplier: 0.85 })).toBe(false);
  });
});

describe('incense ward', () => {
  it('stuns only inside the ring and only when not immune', () => {
    expect(wardStuns(true, 0)).toBe(true);
    expect(wardStuns(true, 3)).toBe(false);
    expect(wardStuns(false, 0)).toBe(false);
  });

  it('ring radius 2.5 m, expired wards do nothing', () => {
    const wards = [{ x: 0, z: 0, remaining: 5 }];
    expect(insideAnyWard(2.4, 0, wards)).toBe(true);
    expect(insideAnyWard(2.6, 0, wards)).toBe(false);
    expect(insideAnyWard(0, 0, [{ x: 0, z: 0, remaining: 0 }])).toBe(false);
    expect(WARD).toMatchObject({ radius: 2.5, duration: 15, stun: 4, immunity: 12, kneel: 1.2 });
  });

  it('immunity window: a second ward within 12 s does not stun again', () => {
    let immunity = 0;
    let stuns = 0;
    // she walks into a ward at t=0 and another at t=6 and t=13
    for (const t of [0, 6, 13]) {
      const left = immunity - t;
      if (wardStuns(true, left)) {
        stuns++;
        immunity = t + WARD.immunity;
      }
    }
    expect(stuns).toBe(2);
  });
});

describe('amulet', () => {
  it('a grab consumes the amulet instead of killing', () => {
    expect(resolveCatch(false, true)).toBe('amulet');
    expect(resolveCatch(false, false)).toBe('death');
    expect(resolveCatch(true, false)).toBe('god');
    expect(GHOST.amuletRelocate).toBeGreaterThanOrEqual(20);
    expect(GHOST.amuletGrace).toBe(6);
  });
});
