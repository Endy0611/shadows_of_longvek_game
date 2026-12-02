/**
 * End-to-end smoke: boots the real game (headless WebGL via SwiftShader), plays through the
 * story beats with the debug API, and reaches all three endings. Also checks the Nightmare spawn
 * validator against the live world, and that checkpoint reloads do not leak GPU resources or
 * listeners. SwiftShader runs at ~1–2 fps, so time-based gameplay is driven by debug shortcuts.
 */
import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any -- the debug API is untyped from the test side */

const SETTINGS = JSON.stringify({ contentWarningSeen: true, comfortChosen: true, quality: 'low', adaptiveResolution: false });

async function boot(page: Page, errors: string[]): Promise<void> {
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript((s) => {
    localStorage.clear();
    localStorage.setItem('sol.settings', s);
  }, SETTINGS);
  await page.goto('/?debug');
  await page.waitForFunction(() => (window as any).__sol !== undefined, null, { timeout: 90_000 });
}

const mode = (page: Page) => page.evaluate(() => (window as any).__sol.state().mode as string);

async function newGame(page: Page, difficulty: 'story' | 'nightmare' = 'story'): Promise<void> {
  await page.evaluate((d) => {
    (window as any).__sol.newGame(d);
    (window as any).__sol.godMode(true);
  }, difficulty);
  await expect.poll(() => mode(page), { timeout: 60_000 }).toBe('playing');
}

/**
 * Close any open dialogue / puzzle panel: dialogue advances with E, puzzle panels close with Esc.
 * Keys are only pressed while a modal is open (Esc during play would pause the game).
 */
async function dismiss(page: Page): Promise<void> {
  for (let i = 0; i < 80 && (await mode(page)) === 'modal'; i++) {
    await page.keyboard.press(i % 6 === 5 ? 'Escape' : 'e');
    await page.waitForTimeout(150);
  }
}

async function board(page: Page): Promise<string> {
  await page.evaluate(() => (window as any).__sol.teleport(0, -35.5, Math.PI));
  expect(await page.evaluate(() => (window as any).__sol.interact('boat'))).toBe(true);
  await expect.poll(() => mode(page), { timeout: 30_000 }).toBe('ending');
  return page.evaluate(() => (window as any).__sol.state().ending as string);
}

test.describe.configure({ timeout: 300_000 });

test('boots without errors and starts a game', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  await expect(page.locator('body')).toContainText('ស្រមោលលង្វែក');
  await newGame(page);
  const s = await page.evaluate(() => (window as any).__sol.state());
  expect(s.chapter).toBe(1);
  expect(s.player.z).toBeCloseTo(38, 0);
  const perf = await page.evaluate(() => (window as any).__sol.perf());
  expect(perf.calls).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as any).__sol.findNaN())).toEqual([]);
  expect(errors).toEqual([]);
});

test('Bad ending: flee on the boat without the ritual', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  await newGame(page);
  await page.evaluate(() => (window as any).__sol.setChapter(3));
  await dismiss(page);
  expect(await board(page)).toBe('bad');
  await expect(page.locator('.ov-rank')).toHaveAttribute('data-rank', 'bad');
  expect(errors).toEqual([]);
});

test('Bittersweet ending: ritual done, manuscripts missing, rosary not returned', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  await newGame(page);
  await page.evaluate(() => (window as any).__sol.setChapter(3));
  await dismiss(page);
  await page.evaluate(() => (window as any).__sol.skipRitual());
  expect((await page.evaluate(() => (window as any).__sol.state())).flags.ritualComplete).toBe(true);
  await dismiss(page);
  expect(await board(page)).toBe('bittersweet');
  await expect(page.locator('.ov-rank')).toHaveAttribute('data-rank', 'bittersweet');
  expect(errors).toEqual([]);
});

test('True ending: rosary returned, all 8 manuscripts, ritual complete', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  await newGame(page);
  await page.evaluate(() => (window as any).__sol.setChapter(2));
  await dismiss(page);
  // side quest: the Old Monk's rosary by the broken stupa → Blessed Katha Amulet
  expect(await page.evaluate(() => (window as any).__sol.interact('rosary'))).toBe(true);
  expect((await page.evaluate(() => (window as any).__sol.state())).rosary).toBe(true);
  expect(await page.evaluate(() => (window as any).__sol.interact('monk'))).toBe(true);
  await dismiss(page);
  const afterMonk = await page.evaluate(() => (window as any).__sol.state());
  expect(afterMonk.flags.rosaryReturned).toBe(true);
  expect(afterMonk.amulet).toBe(true);
  expect(afterMonk.rosary).toBe(false);
  await page.evaluate(() => (window as any).__sol.giveAll());
  expect((await page.evaluate(() => (window as any).__sol.state())).manuscripts).toHaveLength(8);
  await page.evaluate(() => (window as any).__sol.setChapter(3));
  await dismiss(page);
  await page.evaluate(() => (window as any).__sol.skipRitual());
  await dismiss(page);
  expect(await board(page)).toBe('true');
  await expect(page.locator('.ov-rank')).toHaveAttribute('data-rank', 'true');
  expect(errors).toEqual([]);
});

test('Nightmare: seeded placements are deterministic and valid in the real world', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  const layout = async (seed: number) => {
    await page.evaluate((n) => (window as any).__sol.seed(n), seed);
    await newGame(page, 'nightmare');
    return page.evaluate(() => (window as any).__sol.placements() as Record<string, number[]>);
  };
  const a = await layout(123);
  const b = await layout(123);
  expect(b).toEqual(a);
  const others = [await layout(7), await layout(4242)];
  expect(others.some((o) => JSON.stringify(o) !== JSON.stringify(a))).toBe(true);

  const audit: { id: string; spots: number[][]; valid: boolean[] }[] = await page.evaluate(() => (window as any).__sol.spawnAudit());
  for (const pool of audit) {
    expect(pool.valid[0], `${pool.id} canonical spot`).toBe(true);
    expect(pool.valid.filter(Boolean).length, `${pool.id} valid candidates`).toBeGreaterThanOrEqual(2);
  }
  // every chosen spot is one of its pool's valid candidates
  for (const placements of [a, ...others]) {
    for (const pool of audit) {
      const k = pool.spots.findIndex((spot) => JSON.stringify(spot) === JSON.stringify(placements[pool.id]));
      expect(k, `${pool.id} placed on a pool candidate`).toBeGreaterThanOrEqual(0);
      expect(pool.valid[k], `${pool.id} placed on a valid candidate`).toBe(true);
    }
  }
  expect(errors).toEqual([]);
});

test('checkpoint reloads do not leak GPU resources or listeners', async ({ page }) => {
  const errors: string[] = [];
  await boot(page, errors);
  await newGame(page);
  await page.evaluate(() => (window as any).__sol.setChapter(2));
  await dismiss(page);
  const reload = async () => {
    await page.evaluate(() => (window as any).__sol.reload());
    await expect.poll(() => mode(page), { timeout: 60_000 }).toBe('playing');
    await page.waitForTimeout(500);
    return page.evaluate(() => (window as any).__sol.memory());
  };
  const first = await reload();
  let last = first;
  for (let i = 0; i < 4; i++) last = await reload();
  expect(last.geometries).toBeLessThanOrEqual(first.geometries);
  expect(last.textures).toBeLessThanOrEqual(first.textures);
  expect(last.listeners).toBeLessThanOrEqual(first.listeners);
  expect(last.sceneChildren).toBeLessThanOrEqual(first.sceneChildren);
  expect(errors).toEqual([]);
});
