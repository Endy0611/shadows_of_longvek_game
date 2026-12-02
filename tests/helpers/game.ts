/**
 * Shared Playwright helpers for driving the game through the dev debug API (`/?debug`).
 * The three reference camera spots used by every visual test live here, so a map change only
 * needs updating in one place.
 */
import type { Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any -- the debug API is untyped from the test side */

export interface BootOptions {
  quality?: 'low' | 'medium' | 'high';
  comfort?: 'clean' | 'cinematic' | 'custom';
  query?: string;
}

export async function bootGame(page: Page, errors: string[], opts: BootOptions = {}): Promise<void> {
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const settings = JSON.stringify({
    contentWarningSeen: true,
    comfortChosen: true,
    comfort: opts.comfort ?? 'clean',
    quality: opts.quality ?? 'medium',
    adaptiveResolution: false,
  });
  await page.addInitScript((s) => {
    localStorage.clear();
    localStorage.setItem('sol.settings', s);
  }, settings);
  await page.goto(`/?debug${opts.query ? `&${opts.query}` : ''}`);
  await page.waitForFunction(() => (window as any).__sol !== undefined, null, { timeout: 90_000 });
}

export async function startStory(page: Page): Promise<void> {
  await page.evaluate(() => {
    const s = (window as any).__sol;
    s.newGame('story');
    s.godMode(true);
  });
  await page.waitForFunction(() => (window as any).__sol.state().mode === 'playing', null, { timeout: 60_000 });
  await page.waitForTimeout(2000);
}

export interface Spot {
  name: string;
  /** chapter the spot is captured in */
  chapter: 1 | 2;
  x: number;
  z: number;
  yaw: number;
}

/** Fixed first-person cameras: the spawn courtyard, inside a kuti, the vihara steps. */
export const SPOTS: readonly Spot[] = [
  { name: 'spawn-courtyard', chapter: 1, x: 0, z: 38, yaw: 0 },
  { name: 'kuti-interior', chapter: 2, x: 21, z: 5.2, yaw: Math.PI },
  { name: 'vihara-steps', chapter: 2, x: 0.5, z: 19.5, yaw: 0 },
];

/** Stand still at a spot (spirit dormant), first person, torch lit, looking level. */
export async function gotoSpot(page: Page, spot: Spot): Promise<void> {
  await page.evaluate((sp) => {
    const s = (window as any).__sol;
    if (s.state().chapter < sp.chapter) s.setChapter(sp.chapter);
    s.ghostState('DORMANT');
    s.setCamera('fpp');
    s.setTorch(true);
    s.teleport(sp.x, sp.z, sp.yaw);
    s.setYawPitch(sp.yaw, 0);
  }, spot);
  // software WebGL renders ~1–2 fps: give it a few frames to settle (culling, shadows, HUD text)
  await page.waitForTimeout(3500);
}

export const fx = (page: Page, o: Record<string, number> | 'off' | 'reset') => page.evaluate((v) => (window as any).__sol.fx(v), o);
