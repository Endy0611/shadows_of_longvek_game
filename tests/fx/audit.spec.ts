/**
 * Visual-comfort audit (`npm run shots:fx`): the same three fixed cameras, captured
 *   - in Clean (the default), Cinematic ("everything on"), and with `fx('off')`,
 *   - then from Cinematic with each effect switched off one by one,
 * into screenshots/fx-audit/after/, plus a machine-written DOM + WebGL audit (audit.json).
 * The matching captures of the build before the fix are in screenshots/fx-audit/before/.
 */
import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { SPOTS, bootGame, fx, gotoSpot, startStory } from '../helpers/game';
import { decodePng, regionStats } from '../helpers/png';

/* eslint-disable @typescript-eslint/no-explicit-any */

const OUT = path.resolve(process.cwd(), 'screenshots/fx-audit/after');
const CENTER = { x0: 0.3, y0: 0.3, x1: 0.7, y1: 0.7 };
/** Effects that show in a still frame, switched off one at a time from Cinematic. */
const ONE_BY_ONE = ['grain', 'vignette', 'chromatic', 'bloom', 'fog', 'mist', 'particles', 'grade', 'lens', 'dither'] as const;

test('capture the FX audit', async ({ page }) => {
  test.setTimeout(40 * 60_000);
  const errors: string[] = [];
  fs.mkdirSync(OUT, { recursive: true });
  await bootGame(page, errors, { comfort: 'clean' });
  await startStory(page);
  const report: Record<string, unknown> = {};

  for (const spot of SPOTS) {
    await gotoSpot(page, spot);
    const rows: Record<string, unknown> = {};
    const shoot = async (name: string) => {
      await page.waitForTimeout(1500);
      const buf = await page.screenshot({ path: path.join(OUT, `${spot.name}__${name}.png`) });
      const perf = await page.evaluate(() => (window as any).__sol.perf());
      rows[name] = { center: regionStats(decodePng(buf), CENTER), calls: perf.calls, triangles: perf.triangles };
    };
    await page.evaluate(() => (window as any).__sol.comfort('clean'));
    await fx(page, 'reset');
    await shoot('clean');
    await page.evaluate(() => (window as any).__sol.comfort('cinematic'));
    await shoot('cinematic-all-on');
    for (const key of ONE_BY_ONE) {
      await fx(page, 'reset');
      await fx(page, { [key]: 0 });
      await shoot(`cinematic-no-${key}`);
    }
    await fx(page, 'off');
    await shoot('fx-off');
    await fx(page, 'reset');
    await page.evaluate(() => (window as any).__sol.comfort('clean'));
    report[spot.name] = rows;
  }

  // ---- DOM audit (Clean): every positioned element that covers the viewport ---------------------
  report.dom = await page.evaluate(() => {
    const out: Record<string, string>[] = [];
    const describe = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}`;
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'absolute') continue;
      const r = el.getBoundingClientRect();
      if (r.width < innerWidth * 0.95 || r.height < innerHeight * 0.95) continue;
      out.push({
        element: describe(el),
        position: cs.position,
        opacity: cs.opacity,
        mixBlendMode: cs.mixBlendMode,
        backdropFilter: cs.backdropFilter || 'none',
        filter: cs.filter,
        animation: cs.animationName,
      });
    }
    const chain: Record<string, string>[] = [];
    for (let el: Element | null = document.querySelector('canvas'); el; el = el.parentElement) {
      const cs = getComputedStyle(el);
      chain.push({ element: describe(el), filter: cs.filter, backdropFilter: cs.backdropFilter || 'none', opacity: cs.opacity });
    }
    return { fullViewport: out, canvasChain: chain };
  });

  // ---- WebGL audit: transparent / additive objects, camera and renderer -------------------------
  report.webgl = await page.evaluate(() => {
    const { scene, camera, renderer } = (window as any).__sol.three();
    const BLEND = ['None', 'Normal', 'Additive', 'Subtractive', 'Multiply', 'Custom'];
    const groups = new Map<string, Record<string, unknown>>();
    scene.traverse((o: any) => {
      if (!(o.isMesh || o.isPoints || o.isSprite)) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m || !(m.transparent || m.blending !== 1) || m.opacity <= 0 || !o.visible) return;
      const g = o.geometry;
      if (g && !g.boundingSphere) g.computeBoundingSphere();
      const radius = g?.boundingSphere ? +(g.boundingSphere.radius * o.matrixWorld.getMaxScaleOnAxis()).toFixed(1) : 0;
      const row = {
        type: o.isInstancedMesh ? 'InstancedMesh' : o.type,
        material: m.type,
        blending: BLEND[m.blending] ?? String(m.blending),
        depthWrite: m.depthWrite,
        fog: m.fog,
        opacity: +(+m.opacity).toFixed(2),
        pointSize: o.isPoints ? m.size : undefined,
        radius,
        nearFade: typeof m.customProgramCacheKey === 'function' && String(m.customProgramCacheKey()).startsWith('softnear') ? String(m.customProgramCacheKey()) : 'none',
      };
      const key = JSON.stringify(row);
      const cur = groups.get(key);
      if (cur) cur.count = (cur.count as number) + 1;
      else groups.set(key, { ...row, count: 1 });
    });
    return {
      camera: { near: camera.near, far: Math.round(camera.far), fov: camera.fov },
      renderer: {
        pixelRatio: renderer.getPixelRatio(),
        devicePixelRatio,
        toneMappingExposure: renderer.toneMappingExposure,
        shadowMapType: renderer.shadowMap.type,
        maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
      },
      fogDensity: scene.fog.density,
      transparentObjects: [...groups.values()],
    };
  });

  fs.writeFileSync(path.join(OUT, 'audit.json'), JSON.stringify(report, null, 1));
  expect(errors).toEqual([]);
});
