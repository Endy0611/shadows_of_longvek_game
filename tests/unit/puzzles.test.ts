import { describe, expect, it } from 'vitest';
import { ZODIAC_SOLUTION, checkZodiac, rotateDial } from '../../src/puzzles/ZodiacPuzzle';
import { RitualTimer, validateRelicOrder } from '../../src/puzzles/RitualAltar';
import { RELIC_ORDER } from '../../src/puzzles/LoreData';
import { decideEnding, rankFor } from '../../src/core/ChapterManager';

describe('zodiac lock', () => {
  it('solution is Rong, Khal, Chlov = [4, 2, 1]', () => {
    expect(ZODIAC_SOLUTION).toEqual([4, 2, 1]);
    expect(checkZodiac([4, 2, 1])).toBe(true);
    expect(checkZodiac([4, 1, 2])).toBe(false);
    expect(checkZodiac([4, 2])).toBe(false);
  });

  it('dials wrap around the 12 animals both ways', () => {
    expect(rotateDial(11, 1, 12)).toBe(0);
    expect(rotateDial(0, -1, 12)).toBe(11);
    expect(rotateDial(3, 25, 12)).toBe(4);
  });
});

describe('relic order', () => {
  it('holy water → yantra → mirror', () => {
    expect(RELIC_ORDER).toEqual(['holyWater', 'yantra', 'mirror']);
    expect(validateRelicOrder([])).toBe('partial');
    expect(validateRelicOrder(['holyWater'])).toBe('partial');
    expect(validateRelicOrder(['holyWater', 'yantra', 'mirror'])).toBe('complete');
    expect(validateRelicOrder(['yantra'])).toBe('wrong');
    expect(validateRelicOrder(['holyWater', 'mirror'])).toBe('wrong');
  });
});

describe('ritual timer (180 s candle defence)', () => {
  const tick = (r: RitualTimer, seconds: number, dt = 0.1) => {
    const events: ReturnType<RitualTimer['update']> = [];
    for (let t = 0; t < seconds - 1e-9; t += dt) events.push(...r.update(dt));
    return events;
  };

  it('completes after 180 s if no candle is ever out', () => {
    const r = new RitualTimer(() => 0.5, { attackMin: 1000, attackMax: 1000 });
    r.start();
    expect(tick(r, 179).some((e) => e.type === 'complete')).toBe(false);
    expect(tick(r, 1.2).some((e) => e.type === 'complete')).toBe(true);
    expect(r.complete).toBe(true);
  });

  it('telegraphs (approach → threat) before extinguishing a candle', () => {
    const r = new RitualTimer(() => 0, { attackMin: 10, attackMax: 10 });
    r.start();
    const ev = tick(r, 10.1).map((e) => e.type);
    expect(ev.indexOf('approach')).toBeGreaterThanOrEqual(0);
    expect(ev.indexOf('approach')).toBeLessThan(ev.indexOf('threat'));
    expect(ev.indexOf('threat')).toBeLessThan(ev.indexOf('extinguish'));
    expect(r.candles.filter((c) => c === 'out')).toHaveLength(1);
  });

  it('pauses the countdown while a candle is out, resumes after relighting', () => {
    const r = new RitualTimer(() => 0, { attackMin: 10, attackMax: 10 });
    r.start();
    tick(r, 10.1);
    const frozen = r.remaining;
    expect(r.paused).toBe(true);
    tick(r, 5);
    expect(r.remaining).toBeCloseTo(frozen);
    const out = r.candles.indexOf('out');
    expect(r.relight(out)).toBe(true);
    const ev = tick(r, 1.2);
    expect(ev.some((e) => e.type === 'relit')).toBe(true);
    expect(r.paused).toBe(false);
    tick(r, 1);
    expect(r.remaining).toBeLessThan(frozen);
  });

  it('cannot relight a lit candle; reset restores everything', () => {
    const r = new RitualTimer();
    r.start();
    expect(r.relight(0)).toBe(false);
    r.reset();
    expect(r.active).toBe(false);
    expect(r.remaining).toBe(180);
  });
});

describe('endings', () => {
  it('bad without the ritual', () => {
    expect(decideEnding(false, 8, true)).toBe('bad');
  });

  it('true needs ritual + all 8 manuscripts + rosary returned', () => {
    expect(decideEnding(true, 8, true)).toBe('true');
    expect(decideEnding(true, 7, true)).toBe('bittersweet');
    expect(decideEnding(true, 8, false)).toBe('bittersweet');
  });

  it('greed overrides a non-true rank title', () => {
    expect(rankFor('true', 8)).toBe('true');
    expect(rankFor('bittersweet', 5)).toBe('greedy');
    expect(rankFor('bad', 4)).toBe('bad');
  });
});
