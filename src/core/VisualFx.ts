/**
 * VisualFx — the single place that decides how strong every full-screen / near-camera effect is.
 * Each system (HUD, post chain, fog, particles, torch, camera motion, weather) reads the live
 * `FxConfig` on GameState instead of owning its own constants, so the "Visual Comfort" setting,
 * the accessibility options and the dev FX panel all act on the same numbers.
 *
 * Pure (no three.js, no DOM): unit-tested.
 */

export type ComfortMode = 'clean' | 'cinematic' | 'custom';

export interface FxConfig {
  /** film-grain overlay opacity (0 = element not rendered). Static texture, never animated by CSS. */
  grain: number;
  /** darkening at the screen corners (0..1 alpha of the static radial vignette; centre is always clear) */
  vignette: number;
  /** extra edge darkening (red) at the peak of the danger pulse */
  dangerPulse: number;
  /** chromatic aberration amount (0 = none) */
  chromatic: number;
  /** bloom strength (0 = pass disabled). Only HDR emissives are above the bloom threshold. */
  bloom: number;
  /** fog density multiplier on the chapter's base density */
  fog: number;
  /** mist: drifting fog sprites, ground mist sheets, moon shafts (opacity + count) */
  mist: number;
  /** particles: embers, dust motes, fireflies, ash, leaves, rain (count + opacity) */
  particles: number;
  /** torch flicker amplitude (1 = ±8 % of the light's intensity, ≤ 4 Hz) */
  flicker: number;
  /** head-bob (1 = 0.02 m at ~1.8 Hz). Never any camera roll. */
  headBob: number;
  /** event camera shake (1 = 0.012 rad, 150–300 ms) */
  shake: number;
  /** sprint FOV kick in degrees (eased over 0.3 s) */
  fovKick: number;
  /** low-oil hallucinations and the distortion around the spirit */
  hallucinations: number;
  /** lightning brightness pulse (1 = +30 % over ~200 ms) */
  lightning: number;
  /** chapter colour grade blend (0 = ungraded) */
  grade: number;
  /** lens effects: torch heat shimmer + lens dirt */
  lens: number;
  /** static 1-LSB dither in the final pass (removes banding in dark gradients) */
  dither: number;
  /** 0 force-disables any CSS filter / backdrop-filter on the canvas and overlays (diagnostic) */
  cssFilters: number;
  /** render resolution scale on top of min(devicePixelRatio, 2) */
  renderScale: number;
}

export type FxKey = keyof FxConfig;

/** Hard safety limits: no preset, custom value or setting may exceed these. */
export const FX_LIMITS: Readonly<FxConfig> = {
  grain: 0.03,
  vignette: 0.25,
  dangerPulse: 0.15,
  chromatic: 1,
  bloom: 0.35,
  fog: 1.1,
  mist: 1,
  particles: 1,
  flicker: 1,
  headBob: 1,
  shake: 1,
  fovKick: 4,
  hallucinations: 1,
  lightning: 1,
  grade: 1,
  lens: 1,
  dither: 1,
  cssFilters: 1,
  renderScale: 1,
};

export const FX_PRESETS: Readonly<Record<'clean' | 'cinematic', Readonly<FxConfig>>> = {
  /** Default. Sharp and calm: nothing drawn over the whole screen except a light static vignette. */
  clean: {
    grain: 0,
    vignette: 0.18,
    dangerPulse: 0.12,
    chromatic: 0,
    bloom: 0.22,
    fog: 1,
    mist: 0.4,
    particles: 0.5,
    flicker: 0.6,
    headBob: 0.5,
    shake: 0.5,
    fovKick: 0,
    hallucinations: 0.6,
    lightning: 0.7,
    grade: 1,
    lens: 0,
    dither: 1,
    cssFilters: 1,
    renderScale: 1,
  },
  /** The moodier film look, but inside the same safety limits. */
  cinematic: {
    grain: 0.025,
    vignette: 0.25,
    dangerPulse: 0.15,
    chromatic: 0.5,
    bloom: 0.35,
    fog: 1.1,
    mist: 0.8,
    particles: 1,
    flicker: 1,
    headBob: 1,
    shake: 1,
    fovKick: 3,
    hallucinations: 1,
    lightning: 1,
    grade: 1,
    lens: 0.6,
    dither: 1,
    cssFilters: 1,
    renderScale: 1,
  },
};

/** The effects a player can set individually in "Custom" (each stored as 0..1 of its safe limit). */
export const CUSTOM_KEYS = ['grain', 'vignette', 'mist', 'bloom', 'flicker', 'headBob', 'shake', 'hallucinations', 'lightning'] as const;
export type CustomKey = (typeof CUSTOM_KEYS)[number];
export type CustomFx = Record<CustomKey, number>;

/** Custom starts as Clean, expressed as fractions of the limits. */
export function defaultCustomFx(): CustomFx {
  const out = {} as CustomFx;
  for (const k of CUSTOM_KEYS) out[k] = FX_PRESETS.clean[k] / FX_LIMITS[k];
  return out;
}

export interface FxSettingsInput {
  comfort: ComfortMode;
  custom: CustomFx;
  reduceMotion: boolean;
  reduceJumpscare: boolean;
  reduceFlashes: boolean;
}

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/**
 * Settings → live effect strengths.
 *  1. preset (Clean / Cinematic) or Custom (Clean + the player's 0..1 sliders × the safe limits)
 *  2. everything clamped to FX_LIMITS
 *  3. accessibility options win over any preset: Reduce motion, Reduce jumpscare, Reduce flashes
 *  4. `override` (dev FX panel / `?fx=off`) is applied last and is NOT clamped — it is a diagnostic tool.
 */
export function resolveFx(s: FxSettingsInput, override: Partial<FxConfig> = {}): FxConfig {
  const base: FxConfig = { ...(s.comfort === 'cinematic' ? FX_PRESETS.cinematic : FX_PRESETS.clean) };
  if (s.comfort === 'custom') {
    for (const k of CUSTOM_KEYS) base[k] = clamp01(s.custom[k]) * FX_LIMITS[k];
  }
  for (const k of Object.keys(base) as FxKey[]) base[k] = Math.min(FX_LIMITS[k], Math.max(0, base[k]));
  if (s.reduceMotion) {
    base.headBob = 0;
    base.shake = 0;
    base.fovKick = 0;
    base.flicker = Math.min(base.flicker, 0.4);
  }
  if (s.reduceJumpscare) {
    base.hallucinations = Math.min(base.hallucinations, 0.3);
    base.lightning = Math.min(base.lightning, 0.45);
    base.shake = Math.min(base.shake, 0.3);
  }
  if (s.reduceFlashes) base.lightning = 0;
  return { ...base, ...override };
}

/** `?fx=off`: every effect disabled at once (resolution stays full). */
export const FX_ALL_OFF: Readonly<FxConfig> = {
  grain: 0,
  vignette: 0,
  dangerPulse: 0,
  chromatic: 0,
  bloom: 0,
  fog: 0,
  mist: 0,
  particles: 0,
  flicker: 0,
  headBob: 0,
  shake: 0,
  fovKick: 0,
  hallucinations: 0,
  lightning: 0,
  grade: 0,
  lens: 0,
  dither: 0,
  cssFilters: 0,
  renderScale: 1,
};

// ---- pure helpers shared by the systems (unit-tested) --------------------------------------------

/** Peak torch flicker as a fraction of intensity (±). Spec: ±6–8 %, never blinking. */
export const FLICKER_MAX = 0.08;
/** Head-bob amplitude at full strength, metres. */
export const HEAD_BOB_MAX = 0.02;
/** Danger pulse frequency, Hz (slow: ≤ 0.8). */
export const DANGER_PULSE_HZ = 0.7;
/** Lightning: brightness gain at full strength. */
export const LIGHTNING_MAX_GAIN = 0.3;

/** Torch intensity multiplier from a 0..1 smooth noise sample. */
export function flickerFactor(noise01: number, strength: number): number {
  return 1 + (clamp01(noise01) * 2 - 1) * FLICKER_MAX * Math.max(0, strength);
}

/** Opacity of the red edge layer: `near` 0..1 (how close the spirit is), slow sine pulse. */
export function dangerOpacity(near: number, timeSec: number, strength: number): number {
  if (near <= 0 || strength <= 0) return 0;
  const wave = 0.75 + 0.25 * Math.sin(timeSec * Math.PI * 2 * DANGER_PULSE_HZ);
  return clamp01(near) * wave * strength;
}

/** Fade for anything transparent near the camera: invisible inside `start`, full beyond `end`. */
export function nearFade(dist: number, start: number, end: number): number {
  const t = clamp01((dist - start) / Math.max(1e-6, end - start));
  return t * t * (3 - 2 * t);
}
