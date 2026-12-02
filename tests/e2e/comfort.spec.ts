/**
 * Visual comfort, made measurable (Clean = the default):
 *  1. idle stability — standing still, consecutive frames must be near-identical outside the
 *     torch flame (no grain, shimmer or pulsing);
 *  2. overlays — no full-viewport layer except the HUD container and the static vignette, and
 *     none with a backdrop filter, blend mode or CSS animation;
 *  3. contrast — the centre of the image keeps readable detail at three reference spots.
 */
import { expect, test, type Page } from '@playwright/test';
import { SPOTS, bootGame, fx, gotoSpot, startStory } from '../helpers/game';
import { decodePng, frameDiff, regionStats, type Image, type Region } from '../helpers/png';

/* eslint-disable @typescript-eslint/no-explicit-any */

test.describe.configure({ timeout: 600_000 });

/** The first-person torch + arm (right side of the frame): its flame is allowed to move. */
const TORCH: Region = { x0: 0.55, y0: 0, x1: 1, y1: 1 };
/** HUD text that legitimately changes (objective flash, toasts, subtitles). */
const HUD_TOP: Region = { x0: 0, y0: 0, x1: 1, y1: 0.24 };
const HUD_SUBTITLE: Region = { x0: 0.2, y0: 0.7, x1: 0.8, y1: 0.92 };
const CENTER: Region = { x0: 0.3, y0: 0.3, x1: 0.7, y1: 0.7 };

/**
 * Thresholds, from measurements on this suite (software WebGL, frames 50 ms of game time apart).
 *
 *   before the fix (animated grain etc.)   mean 2.7–3.5 levels, 12–16 % of pixels moving > 6 levels
 *   Clean                                   mean ≤ ~1.1 levels, median 0
 *
 * MEDIAN ≤ 0.5 level is the noise / shimmer / pulse detector: full-screen grain, flicker of the
 * ambient light or a pulsing vignette changes nearly every pixel and lifts the median, while the
 * median of a calm frame is 0 — more than half of the screen is pixel-identical between frames.
 * MEAN < 1.6 levels (0.6 % of full scale, half the old value) bounds what is left: real scene
 * motion. A per-cell heat map showed that remainder sits in the cells with wind-swayed trees and
 * grass and is unchanged with the torch and every effect switched off — foliage, not an effect.
 *
 * The torch is a real light: its slow breathing (≤ ±8 %, ≤ 4 Hz) legitimately moves every pixel
 * of a torch-lit room a little. So the still-frame test holds the torch light steady
 * (`fx({flicker: 0})`), and a second test bounds the breathing itself: ±8 % of a mid-dark
 * image is about ±2 levels after gamma, so between two frames it must stay ≤ 2 levels (median).
 */
const IDLE_MEDIAN_MAX = 0.5;
const IDLE_MEAN_MAX = 1.6;
const BREATHING_MEDIAN_MAX = 2;

async function idleStats(page: Page, spotName: string): Promise<{ mean: number; median: number; big: number }> {
  const frames: Image[] = [];
  for (let i = 0; i < 5; i++) {
    frames.push(decodePng(await page.screenshot()));
    await page.waitForTimeout(450);
  }
  const diffs = frames.slice(1).map((f, i) => frameDiff(frames[i]!, f, [TORCH, HUD_TOP, HUD_SUBTITLE]));
  const mean = diffs.reduce((s, d) => s + d.mean, 0) / diffs.length;
  const median = Math.max(...diffs.map((d) => d.median));
  const big = diffs.reduce((s, d) => s + d.bigShare, 0) / diffs.length;
  console.log(`idle ${spotName}: median ${median.toFixed(2)}, mean ${mean.toFixed(3)} levels, ${(big * 100).toFixed(2)} % of pixels > 6 levels`);
  return { mean, median, big };
}

test('Clean: an idle frame is stable (no noise, shimmer or pulsing)', async ({ page }) => {
  const errors: string[] = [];
  await bootGame(page, errors, { comfort: 'clean' });
  await startStory(page);
  for (const spot of SPOTS) {
    await gotoSpot(page, spot);
    await page.waitForTimeout(4500); // let toasts / subtitles from the chapter change fade
    // 1. torch light held steady: nothing else may move the frame
    await fx(page, { flicker: 0 });
    await page.waitForTimeout(1200);
    const still = await idleStats(page, `${spot.name} (steady torch)`);
    expect(still.median, `${spot.name}: median frame-to-frame difference (full-screen noise / pulsing)`).toBeLessThanOrEqual(IDLE_MEDIAN_MAX);
    expect(still.mean, `${spot.name}: mean frame-to-frame difference`).toBeLessThan(IDLE_MEAN_MAX);
    // 2. as shipped: the torch breathes, gently
    await fx(page, 'reset');
    await page.waitForTimeout(1200);
    const live = await idleStats(page, `${spot.name} (Clean as shipped)`);
    expect(live.median, `${spot.name}: torch breathing between two frames`).toBeLessThanOrEqual(BREATHING_MEDIAN_MAX);
    expect(live.mean, `${spot.name}: mean frame-to-frame difference`).toBeLessThan(IDLE_MEAN_MAX);
  }
  expect(errors).toEqual([]);
});

test('Clean: nothing is drawn over the whole screen except the HUD container and a static vignette', async ({ page }) => {
  const errors: string[] = [];
  await bootGame(page, errors, { comfort: 'clean' });
  await startStory(page);
  await gotoSpot(page, SPOTS[0]!);
  const audit = await page.evaluate(() => {
    const rows: { element: string; mixBlendMode: string; backdropFilter: string; filter: string; animation: string; transition: string }[] = [];
    const describe = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/)[0]}` : ''}`;
    const all = [document.documentElement, document.body, ...Array.from(document.querySelectorAll('body *'))];
    for (const el of all) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const covers = r.width >= innerWidth * 0.95 && r.height >= innerHeight * 0.95;
      if (!covers) continue;
      rows.push({
        element: describe(el),
        mixBlendMode: cs.mixBlendMode,
        backdropFilter: cs.backdropFilter || 'none',
        filter: cs.filter,
        animation: cs.animationName,
        transition: cs.transitionProperty,
      });
    }
    return rows;
  });
  // structural containers + the canvas + the one static vignette; nothing else may cover the view
  const allowed = new Set(['html', 'body', 'div#app', 'canvas', 'div#ui-root', 'div.hud', 'div.hud-vignette']);
  for (const row of audit) {
    expect(allowed.has(row.element), `unexpected full-viewport element ${row.element}`).toBe(true);
    expect(row.mixBlendMode, `${row.element} blend mode`).toBe('normal');
    expect(row.backdropFilter, `${row.element} backdrop-filter`).toBe('none');
    expect(row.filter, `${row.element} filter`).toBe('none');
    expect(row.animation, `${row.element} CSS animation`).toBe('none');
  }
  // the vignette is static (no opacity animation/transition) and light
  const vig = audit.find((r) => r.element === 'div.hud-vignette');
  expect(vig).toBeDefined();
  expect(vig!.transition === 'all' || vig!.transition === 'none').toBe(true);
  const strength = await page.evaluate(() => (window as any).__sol.fx().vignette);
  expect(strength).toBeLessThanOrEqual(0.25);
  // and the live config really is Clean
  const live = await page.evaluate(() => (window as any).__sol.fx());
  expect(live.grain).toBe(0);
  expect(live.chromatic).toBe(0);
  expect(live.lens).toBe(0);
  expect(live.bloom).toBeLessThanOrEqual(0.35);
  expect(live.renderScale).toBe(1);
  expect(errors).toEqual([]);
});

test('Clean: the centre of the image keeps readable detail', async ({ page }) => {
  const errors: string[] = [];
  await bootGame(page, errors, { comfort: 'clean' });
  await startStory(page);
  for (const spot of SPOTS) {
    await gotoSpot(page, spot);
    const img = decodePng(await page.screenshot());
    const c = regionStats(img, CENTER);
    console.log(`contrast ${spot.name}: centre mean ${c.mean.toFixed(1)}, std ${c.std.toFixed(1)}`);
    // readable = neither crushed nor washed out: enough spread of luminance, mid-low average
    expect(c.std, `${spot.name}: luminance spread in the centre`).toBeGreaterThan(18);
    expect(c.mean, `${spot.name}: centre not crushed to black`).toBeGreaterThan(12);
    expect(c.mean, `${spot.name}: centre not washed out`).toBeLessThan(150);
  }
  expect(errors).toEqual([]);
});

test('Cinematic stays inside the safe limits', async ({ page }) => {
  const errors: string[] = [];
  await bootGame(page, errors, { comfort: 'cinematic' });
  const live = await page.evaluate(() => (window as any).__sol.fx());
  expect(live.grain).toBeGreaterThan(0);
  expect(live.grain).toBeLessThanOrEqual(0.03);
  expect(live.vignette).toBeLessThanOrEqual(0.25);
  expect(live.bloom).toBeLessThanOrEqual(0.35);
  expect(live.fovKick).toBeLessThanOrEqual(4);
  // the grain layer, when on, is a static texture: no CSS animation, no blend mode
  await startStory(page);
  const grain = await page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector('.hud-grain') as Element);
    return { display: cs.display, animation: cs.animationName, blend: cs.mixBlendMode, opacity: Number(cs.opacity) };
  });
  expect(grain.display).toBe('block');
  expect(grain.animation).toBe('none');
  expect(grain.blend).toBe('normal');
  expect(grain.opacity).toBeLessThanOrEqual(0.03);
  expect(errors).toEqual([]);
});
