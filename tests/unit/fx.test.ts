import { describe, expect, it } from 'vitest';
import {
  CUSTOM_KEYS,
  DANGER_PULSE_HZ,
  FLICKER_MAX,
  FX_ALL_OFF,
  FX_LIMITS,
  FX_PRESETS,
  HEAD_BOB_MAX,
  LIGHTNING_MAX_GAIN,
  dangerOpacity,
  defaultCustomFx,
  flickerFactor,
  nearFade,
  resolveFx,
  type FxKey,
} from '../../src/core/VisualFx';
import { DEFAULT_SETTINGS, GameState } from '../../src/core/GameState';

const base = { comfort: 'clean' as const, custom: defaultCustomFx(), reduceMotion: false, reduceJumpscare: false, reduceFlashes: false };

describe('visual comfort presets', () => {
  it('Clean is the default and has no full-screen noise, fringe or lens effects', () => {
    expect(DEFAULT_SETTINGS.comfort).toBe('clean');
    const fx = resolveFx(base);
    expect(fx).toEqual(FX_PRESETS.clean);
    expect(fx.grain).toBe(0);
    expect(fx.chromatic).toBe(0);
    expect(fx.lens).toBe(0);
    expect(fx.fovKick).toBe(0);
    expect(fx.dither).toBe(1);
    expect(fx.renderScale).toBe(1);
  });

  it('every preset stays inside the safety limits', () => {
    for (const preset of [FX_PRESETS.clean, FX_PRESETS.cinematic]) {
      for (const k of Object.keys(FX_LIMITS) as FxKey[]) expect(preset[k], k).toBeLessThanOrEqual(FX_LIMITS[k]);
    }
    expect(FX_LIMITS.grain).toBeLessThanOrEqual(0.03);
    expect(FX_LIMITS.vignette).toBeLessThanOrEqual(0.25);
    expect(FX_LIMITS.dangerPulse).toBeLessThanOrEqual(0.15);
    expect(FX_LIMITS.bloom).toBeLessThanOrEqual(0.35);
    expect(FX_LIMITS.fovKick).toBeLessThanOrEqual(4);
  });

  it('Cinematic is stronger than Clean but capped', () => {
    const c = resolveFx({ ...base, comfort: 'cinematic' });
    expect(c.grain).toBeGreaterThan(0);
    expect(c.mist).toBeGreaterThan(FX_PRESETS.clean.mist);
    expect(c.vignette).toBeGreaterThanOrEqual(FX_PRESETS.clean.vignette);
  });

  it('Custom maps 0..1 sliders onto the limits and clamps bad values', () => {
    const custom = defaultCustomFx();
    custom.grain = 1;
    custom.bloom = 5;
    custom.mist = -3;
    custom.headBob = Number.NaN;
    const fx = resolveFx({ ...base, comfort: 'custom', custom });
    expect(fx.grain).toBeCloseTo(FX_LIMITS.grain);
    expect(fx.bloom).toBeCloseTo(FX_LIMITS.bloom);
    expect(fx.mist).toBe(0);
    expect(fx.headBob).toBe(0);
    // untouched custom sliders reproduce Clean
    const same = resolveFx({ ...base, comfort: 'custom' });
    for (const k of CUSTOM_KEYS) expect(same[k]).toBeCloseTo(FX_PRESETS.clean[k]);
  });
});

describe('accessibility options override any preset', () => {
  it('Reduce motion removes head-bob, shake and the FOV kick', () => {
    const fx = resolveFx({ ...base, comfort: 'cinematic', reduceMotion: true });
    expect(fx.headBob).toBe(0);
    expect(fx.shake).toBe(0);
    expect(fx.fovKick).toBe(0);
    expect(fx.flicker).toBeLessThanOrEqual(0.4);
  });

  it('Reduce flashes removes lightning; Reduce jumpscare softens it and the hallucinations', () => {
    expect(resolveFx({ ...base, comfort: 'cinematic', reduceFlashes: true }).lightning).toBe(0);
    const j = resolveFx({ ...base, comfort: 'cinematic', reduceJumpscare: true });
    expect(j.lightning).toBeLessThanOrEqual(0.45);
    expect(j.hallucinations).toBeLessThanOrEqual(0.3);
  });

  it('the dev override wins last, and fx=off disables everything but resolution', () => {
    expect(resolveFx(base, { grain: 0.07 }).grain).toBe(0.07);
    const off = resolveFx({ ...base, comfort: 'cinematic' }, FX_ALL_OFF);
    for (const k of Object.keys(off) as FxKey[]) expect(off[k], k).toBe(k === 'renderScale' ? 1 : 0);
  });
});

describe('effect maths', () => {
  it('torch flicker stays within ±8 % and scales with strength', () => {
    expect(FLICKER_MAX).toBeLessThanOrEqual(0.08);
    for (const n of [0, 0.25, 0.5, 0.75, 1, 3, -2]) {
      const f = flickerFactor(n, 1);
      expect(f).toBeGreaterThanOrEqual(1 - FLICKER_MAX - 1e-9);
      expect(f).toBeLessThanOrEqual(1 + FLICKER_MAX + 1e-9);
    }
    expect(flickerFactor(1, 0)).toBe(1);
    expect(flickerFactor(0.5, 1)).toBe(1);
    expect(flickerFactor(1, 0.75)).toBeCloseTo(1.06);
    expect(FX_PRESETS.clean.flicker * FLICKER_MAX).toBeLessThan(0.05); // Clean: under ±5 %
  });

  it('danger pulse is slow, edge-strength capped, and off when she is far', () => {
    expect(DANGER_PULSE_HZ).toBeLessThanOrEqual(0.8);
    expect(dangerOpacity(0, 1, 0.15)).toBe(0);
    let max = 0;
    for (let t = 0; t < 4; t += 0.01) max = Math.max(max, dangerOpacity(1, t, 0.15));
    expect(max).toBeLessThanOrEqual(0.15 + 1e-9);
    expect(max).toBeGreaterThan(0.14);
    expect(dangerOpacity(0.5, 0, 0.15)).toBeLessThan(dangerOpacity(1, 0, 0.15));
  });

  it('near fade: nothing inside the start distance, everything beyond the end', () => {
    expect(nearFade(0.5, 1.5, 5)).toBe(0);
    expect(nearFade(1.5, 1.5, 5)).toBe(0);
    expect(nearFade(5, 1.5, 5)).toBe(1);
    expect(nearFade(40, 1.5, 5)).toBe(1);
    const mid = nearFade(3.25, 1.5, 5);
    expect(mid).toBeGreaterThan(0.4);
    expect(mid).toBeLessThan(0.6);
  });

  it('limits quoted in the spec', () => {
    expect(HEAD_BOB_MAX).toBeLessThanOrEqual(0.02);
    expect(LIGHTNING_MAX_GAIN).toBeLessThanOrEqual(0.3);
  });
});

describe('settings persistence', () => {
  class Mem {
    map = new Map<string, string>();
    getItem(k: string) {
      return this.map.get(k) ?? null;
    }
    setItem(k: string, v: string) {
      this.map.set(k, v);
    }
    removeItem(k: string) {
      this.map.delete(k);
    }
  }

  it('comfort mode and custom sliders survive a reload and drive the live config', () => {
    const store = new Mem();
    const a = new GameState(store);
    a.settings.comfort = 'custom';
    a.settings.custom.mist = 1;
    a.settings.comfortChosen = true;
    a.saveSettings();
    expect(a.fx.mist).toBe(1);
    const b = new GameState(store);
    b.loadSettings();
    expect(b.settings.comfort).toBe('custom');
    expect(b.settings.comfortChosen).toBe(true);
    expect(b.fx.mist).toBe(1);
  });

  it('old settings without comfort fields fall back to Clean; garbage is sanitised', () => {
    const store = new Mem();
    store.setItem('sol.settings', JSON.stringify({ quality: 'high', comfort: 'ultra', custom: { grain: 99, mist: 'x' } }));
    const s = new GameState(store);
    s.loadSettings();
    expect(s.settings.comfort).toBe('clean');
    expect(s.settings.custom.grain).toBe(1);
    expect(s.settings.custom.mist).toBeCloseTo(defaultCustomFx().mist);
    expect(s.fx).toEqual(FX_PRESETS.clean);
  });

  it('the dev override is applied by refreshFx and never persisted', () => {
    const store = new Mem();
    const s = new GameState(store);
    s.fxOverride = { fog: 0 };
    s.refreshFx();
    expect(s.fx.fog).toBe(0);
    s.saveSettings();
    expect(store.getItem('sol.settings')).not.toContain('fxOverride');
  });
});
