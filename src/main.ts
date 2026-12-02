/**
 * main.ts — bootstrap, Web Audio unlock on first click, pointer-lock flow and the fixed-order
 * frame loop: input → player → interaction → AI → chapter logic → audio → camera → HUD → render.
 * Dev builds expose a debug API at `window.__sol` when the URL contains `?debug`.
 */
import * as THREE from 'three';
import { GhostAI, GhostState } from './ai/GhostAI';
import { OldMonk } from './ai/OldMonk';
import { AudioSynthesizer } from './core/AudioSynthesizer';
import { ChapterManager } from './core/ChapterManager';
import { GameEngine, type RenderStats } from './core/GameEngine';
import { GameState, type ChapterId, type Difficulty, type EndingKind, type KeyValueStorage } from './core/GameState';
import { InteractionSystem } from './player/InteractionSystem';
import { Input, PlayerController } from './player/PlayerController';
import { PlayerModel } from './player/PlayerModel';
import { TorchSystem } from './player/TorchSystem';
import { MANUSCRIPTS, OFFERING_IDS, RELIC_IDS } from './puzzles/LoreData';
import { RitualAltar } from './puzzles/RitualAltar';
import { ZodiacPuzzle } from './puzzles/ZodiacPuzzle';
import { HUDManager } from './ui/HUDManager';
import { FxPanel } from './ui/FxPanel';
import type { FxConfig } from './core/VisualFx';
import { ScreenOverlays, type OverlayActions } from './ui/ScreenOverlays';
import { FORTRESS, LAYOUT, SPAWN_POOLS, buildFortressPreview, buildLayoutOverlay, buildWorld, layoutPoint, reachability, validSpot, type World } from './world/MapBuilder';
import { initTextureFactory } from './world/TextureFactory';

declare global {
  interface Window {
    __sol?: Record<string, unknown>;
    __solBeauty?: { shots(): { name: string; title: string }[]; go(i: number): Promise<(RenderStats & { name: string; title: string }) | null> };
  }
}

function safeStorage(): KeyValueStorage | null {
  try {
    const k = '__sol_probe';
    window.localStorage.setItem(k, '1');
    window.localStorage.removeItem(k);
    return window.localStorage;
  } catch {
    return null;
  }
}

async function loadFonts(): Promise<void> {
  const loads = Promise.all([
    document.fonts.load('400 24px "Noto Sans Khmer"', 'ស្រមោលលង្វែក'),
    document.fonts.load('700 24px "Noto Sans Khmer"', 'ស្រមោលលង្វែក'),
    document.fonts.load('700 24px "Cinzel"', 'SHADOWS'),
  ]);
  await Promise.race([loads.catch(() => undefined), new Promise((r) => setTimeout(r, 4000))]);
}

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  // `?beauty` (dev only) drives the hero-shot camera for art review; it implies the debug API.
  const beauty = import.meta.env.DEV && params.has('beauty');
  const debug = import.meta.env.DEV && (params.has('debug') || beauty);
  // `?seed=123` forces the Nightmare placement seed (also settable from the debug API)
  let forcedSeed: number | null = params.has('seed') ? Number(params.get('seed')) | 0 : null;
  const newSeed = () => (forcedSeed !== null ? forcedSeed : (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0);
  await loadFonts();

  const container = document.getElementById('app') as HTMLDivElement;
  const uiRoot = document.getElementById('ui-root') as HTMLDivElement;
  const state = new GameState(safeStorage());
  state.debug = debug;
  state.loadSettings();

  const engine = new GameEngine(container);
  engine.fx = state.fx; // one live object: settings, accessibility options and the dev panel all write to it
  // dev-only FX diagnostics: `?fx` opens the panel, `?fx=off` also disables every effect, F9 toggles
  const fxPanel = import.meta.env.DEV ? new FxPanel(state) : null;
  if (fxPanel && params.get('fx') === 'off') fxPanel.allOff();
  initTextureFactory(engine.renderer);
  engine.setQuality(state.settings.quality, state.settings.adaptiveResolution);
  engine.setFov(state.settings.fov);
  const canvas = engine.renderer.domElement;
  const input = new Input(canvas);

  // dev: `?layout` draws colliders / waypoints / item points; `?layout=fortress` walks the empty
  // 160 m shell of the new map (world upgrade, Phase 1 — no gameplay objects yet)
  const layoutParam = import.meta.env.DEV && params.has('layout') ? (params.get('layout') ?? '') : null;
  const fortressPreview = layoutParam === 'fortress';
  let overlay: { group: THREE.Group; dispose(): void } | null = null;
  const makeWorld = (): World => {
    overlay?.dispose();
    const w = fortressPreview ? buildFortressPreview(state) : buildWorld(state);
    if (layoutParam !== null) {
      overlay = buildLayoutOverlay(w, fortressPreview);
      w.root.add(overlay.group);
    }
    return w;
  };
  let world: World = makeWorld();
  engine.scene.add(world.root);
  const player = new PlayerController(engine.camera, state, input);
  const torch = new TorchSystem(engine.camera, engine.scene, state, input);
  torch.setShadowSize(state.settings.quality === 'low' ? 256 : 512);
  const interaction = new InteractionSystem(engine.camera, state, input);
  const ghost = new GhostAI(engine.scene, state);
  const audio = new AudioSynthesizer(state);
  const hud = new HUDManager(uiRoot, state);
  const playerModel = new PlayerModel(engine.scene, state);
  const monk = new OldMonk(engine.scene, state);

  const wireWorld = () => {
    player.setWorld(world);
    interaction.setWorld(world);
    ghost.setWorld(world);
    torch.setStatues(world.statues);
  };
  wireWorld();

  const rebuildWorld = () => {
    world.dispose();
    world = makeWorld();
    engine.scene.add(world.root);
    wireWorld();
  };

  // ---- pointer lock & modes ------------------------------------------------------------------
  let lockRequestedAt = 0;
  let wasLocked = false;
  const requestLock = () => {
    lockRequestedAt = performance.now();
    input.requestLock();
  };

  const modalClosed = () => {
    if (state.mode !== 'modal') return;
    state.setMode('playing');
    requestLock();
  };

  const zodiac = new ZodiacPuzzle(uiRoot, state, modalClosed);
  const ritual = new RitualAltar(uiRoot, state, modalClosed);

  const chapters = new ChapterManager(state, ritual, {
    setAtmosphere: (key, instant) => engine.setAtmosphere(key, instant),
    afterCheckpointLoad: () => {
      zodiac.close();
      rebuildWorld();
      player.syncFromState();
      ghost.reset();
      ghost.relocateAwayFrom(state.player.x, state.player.z, 25);
      if (state.chapter >= 2 && !state.flags.ritualComplete) {
        ghost.setState(GhostState.PATROL, true);
        ghost.relocateAwayFrom(state.player.x, state.player.z, 25);
        ghost.setGrace(4);
      }
      state.events.emit('torchChanged', { lit: state.torchLit, reason: 'load' });
    },
    openAltarPuzzle: () => {
      ritual.openPuzzle();
      if (ritual.isOpen) state.setMode('modal');
    },
    colliders: () => world.colliders,
  });

  const pause = () => {
    if (state.mode !== 'playing') return;
    if (state.player.isHidden) interaction.exitHide();
    state.setMode('paused');
    overlays.showResumeLayer(false);
    overlays.showPause();
    audio.suspend();
  };

  const startPlaying = () => {
    overlays.hideTitle();
    overlays.closeAll();
    hud.setVisible(true);
    torch.setVisible(true);
    state.setMode('playing');
    requestLock();
  };

  const toTitle = () => {
    overlays.closeAll();
    zodiac.close();
    ritual.reset();
    input.exitLock();
    state.resetForNewGame();
    rebuildWorld();
    ghost.reset();
    hud.setVisible(false);
    torch.setVisible(false);
    playerModel.setVisible(false);
    engine.setAtmosphere('title', true);
    state.setMode('title');
    overlays.showTitle();
    audio.resume();
  };

  const actions: OverlayActions = {
    newGame: (difficulty: Difficulty = 'story') => {
      state.resetForNewGame(difficulty, newSeed());
      state.clearStoredSave();
      zodiac.close();
      rebuildWorld();
      if (fortressPreview) {
        state.player.x = FORTRESS.spawn.x;
        state.player.z = FORTRESS.spawn.z;
        state.player.yaw = FORTRESS.spawn.yaw;
      }
      player.syncFromState();
      ghost.reset();
      chapters.beginNewGame();
      startPlaying();
      overlays.showChapterCard(1);
    },
    continueGame: () => {
      if (!state.continueFromStorage()) return;
      zodiac.close();
      rebuildWorld();
      player.syncFromState();
      ghost.reset();
      if (state.chapter >= 2 && !state.flags.ritualComplete) {
        ghost.setState(GhostState.PATROL, true);
        ghost.relocateAwayFrom(state.player.x, state.player.z, 25);
        ghost.setGrace(4);
      }
      chapters.beginContinue();
      startPlaying();
      overlays.showChapterCard(state.chapter);
    },
    resume: () => {
      if (state.mode === 'paused') {
        overlays.hidePause();
        state.setMode('playing');
        audio.resume();
      }
      overlays.showResumeLayer(false);
      requestLock();
    },
    restartCheckpoint: () => {
      overlays.hidePause();
      audio.resume();
      chapters.reloadCheckpoint();
      requestLock();
    },
    returnToTitle: () => toTitle(),
    unlockAudio: () => audio.unlock(),
    modalClosed: () => modalClosed(),
  };
  const overlays: ScreenOverlays = new ScreenOverlays(uiRoot, state, actions);

  // modal openers
  state.events.on('openMonk', () => {
    // turn to face the Old Monk for the conversation
    const p = state.player;
    player.teleport(p.x, p.z, Math.atan2(p.x - LAYOUT.monk.x, p.z - LAYOUT.monk.z));
  });
  state.events.on('openZodiac', () => {
    zodiac.open();
    if (zodiac.isOpen) state.setMode('modal');
  });
  let lastModeChange = 0;
  state.events.on('modeChanged', ({ mode }) => {
    lastModeChange = performance.now();
    if (mode === 'modal' || mode === 'ending' || mode === 'title' || mode === 'dead') input.exitLock();
    // always drop buffered key presses on a mode change, so the E/Esc that closed a panel
    // cannot immediately trigger another interaction
    input.clearAll();
  });
  state.events.on('settingsChanged', () => {
    engine.setFov(state.settings.fov);
    engine.setQuality(state.settings.quality, state.settings.adaptiveResolution);
    torch.setShadowSize(state.settings.quality === 'low' ? 256 : 512);
  });
  state.events.on('ghostVanished', () => engine.pulseDistortion());
  state.events.on('amuletUsed', () => player.shake(0.3));
  state.events.on('playerCaught', () => player.shake(0.22));
  state.events.on('ending', ({ kind }) => startEndingCinematic(kind));

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    if (wasLocked && !locked && state.mode === 'playing') pause();
    wasLocked = locked;
  });
  window.addEventListener('keydown', (e) => {
    // Ignore the same Esc press that just closed a reader/puzzle (mode changed this instant).
    if (e.code === 'Escape' && state.mode === 'playing' && !input.locked && performance.now() - lastModeChange > 200) pause();
    if (debug && e.code === 'Backquote') hud.toggleFps();
    if (fxPanel && e.code === 'F9') {
      e.preventDefault();
      fxPanel.toggle();
    }
  });
  window.addEventListener('blur', () => pause());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  canvas.addEventListener('click', () => {
    if (state.mode === 'playing' && !input.locked) requestLock();
  });

  // ---- cinematics ------------------------------------------------------------------------------
  let cineT = 0;
  let endingKind: EndingKind | null = null;
  const startEndingCinematic = (kind: EndingKind) => {
    endingKind = kind;
    cineT = 0;
    hud.setVisible(false);
    torch.setVisible(false);
    if (kind === 'bad') ghost.cinematicRise(LAYOUT.boat.x - 0.4, LAYOUT.boat.z + 4.2, LAYOUT.boat.x, LAYOUT.boat.z - 4);
    else ghost.reset();
  };

  const updateCamera = (dt: number) => {
    const cam = engine.camera;
    cineT += dt;
    if (state.mode === 'title') {
      const a = cineT * 0.05;
      cam.position.set(Math.sin(a) * 13, 3.6 + Math.sin(cineT * 0.3) * 0.3, 28 + Math.cos(a) * 13);
      cam.lookAt(0, 2.2, 22);
    } else if (state.mode === 'ending' && endingKind) {
      const drift = Math.min(cineT * 0.35, 6);
      if (endingKind === 'bad') {
        cam.position.set(LAYOUT.boat.x, 1.5 + Math.sin(cineT * 0.9) * 0.05, LAYOUT.boat.z - 1.5 - drift);
        cam.lookAt(LAYOUT.boat.x, 1.8 + Math.min(1.5, cineT * 0.2), LAYOUT.boat.z + 6);
      } else {
        cam.position.set(LAYOUT.boat.x + Math.sin(cineT * 0.1) * 0.5, 1.6 + Math.sin(cineT * 0.9) * 0.05, LAYOUT.boat.z - 1 - drift);
        cam.lookAt(0, 5 + Math.min(2, cineT * 0.15), 2);
      }
    }
  };

  // ---- debug API -------------------------------------------------------------------------------
  if (debug) {
    const progressTo = (n: ChapterId) => {
      const f = state.flags;
      if (n >= 2) {
        for (const id of OFFERING_IDS) state.collectItem(`offer_${id}`, id);
        f.talkedToMonk = true;
        f.wardUnlocked = true;
        f.offeringsPlaced = true;
        f.gate1Open = true;
        f.sealBroken = true;
        f.gate2Open = true;
        f.gate3Open = true;
        state.illusionStage = 3;
      }
      if (n >= 3) for (const id of RELIC_IDS) state.collectItem(`relic_${id}`, id);
      rebuildWorld();
      if (n > state.chapter) state.setChapter(n);
    };
    window.__sol = {
      /** teleport(x, z, yaw?) or teleport('zone2' | 'spawn' | any MAP_LAYOUT id) */
      teleport: (x: number | string, z = 0, yaw?: number) => {
        if (typeof x === 'string') {
          const p = layoutPoint(x, fortressPreview);
          if (!p) return false;
          player.teleport(p.x, p.z, p.yaw);
          return true;
        }
        player.teleport(x, z, yaw);
        return true;
      },
      setChapter: (n: number) => progressTo((n >= 3 ? 3 : n <= 1 ? 1 : 2) as ChapterId),
      giveAll: () => {
        for (const id of OFFERING_IDS) state.collectItem(`offer_${id}`, id);
        for (const id of RELIC_IDS) state.collectItem(`relic_${id}`, id);
        for (const ms of MANUSCRIPTS) state.collectManuscript(`ms${ms.id}`, ms.id);
        state.torchOil = 100;
        rebuildWorld();
      },
      godMode: (on: boolean) => {
        state.godMode = on;
      },
      ghostState: (s: string) => ghost.setState(s as GhostState, true),
      skipRitual: () => ritual.skip(),
      ghostAt: (x: number, z: number, st = 'INVESTIGATE') => {
        ghost.setState(st as GhostState, true);
        ghost.debugPlace(x, z);
      },
      state: () => ({
        mode: state.mode,
        chapter: state.chapter,
        flags: { ...state.flags },
        inventory: [...state.inventory],
        manuscripts: [...state.manuscripts],
        collected: [...state.collected],
        torchOil: state.torchOil,
        torchLit: state.torchLit,
        player: { ...state.player },
        ghost: { ...state.ghost, fsm: ghost.current },
        ritual: { ...state.ritual, candles: [...state.ritual.candles] },
        objective: state.objective,
        prompt: state.prompt,
        stats: { ...state.stats },
        difficulty: state.difficulty,
        seed: state.seed,
        coins: state.coins,
        incense: state.incense,
        rosary: state.rosary,
        amulet: state.amulet,
        wards: state.wards.map((w) => ({ ...w })),
        cameraMode: state.cameraMode,
        mirrorVision: state.mirrorVision,
        ghostAnimation: ghost.animation,
        illusionStage: state.illusionStage,
        hasCheckpoint: state.hasCheckpoint(),
        ending: endingKind,
      }),
      interact: (id: string) => interaction.interactById(id),
      interactables: () => world.interactables.filter((i) => i.canInteract(state)).map((i) => i.id),
      newGame: (difficulty: Difficulty = 'story') => actions.newGame(difficulty),
      seed: (n?: number) => {
        if (typeof n === 'number') forcedSeed = n | 0;
        return { current: state.seed, forced: forcedSeed };
      },
      placements: () => Object.fromEntries(world.placements),
      /** Read / override the live effect strengths: fx({grain: 0}), fx('off'), fx('reset'). */
      fx: (o?: Partial<FxConfig> | 'off' | 'reset') => {
        if (o === 'off') fxPanel?.allOff();
        else if (o === 'reset') state.fxOverride = {};
        else if (o) state.fxOverride = { ...state.fxOverride, ...o };
        state.refreshFx();
        return { ...state.fx };
      },
      /** Switch the Visual Comfort setting (as the Settings screen does). */
      comfort: (mode: 'clean' | 'cinematic' | 'custom') => {
        state.settings.comfort = mode;
        state.saveSettings();
        return { ...state.fx };
      },
      /** Where the torch flame is on screen (0..1 uv), for masking it out of image tests. */
      flameScreen: () => ({ ...flameUv }),
      /** Live three.js objects, for audits run from the page (dev only). */
      three: () => ({ scene: engine.scene, camera: engine.camera, renderer: engine.renderer }),
      /** Triangle count of each character rig (budget: ≤ 6k each). */
      characterTris: () => {
        const count = (root: THREE.Object3D) => {
          let n = 0;
          root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const g = m.geometry;
            n += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
          });
          return Math.round(n);
        };
        return { vireak: count(playerModel.group), monk: count(monk.group), ghost: count(ghost.group) };
      },
      /** Colliders overlapping a circle (tag, mask, box) — for placing props and spawn spots. */
      collidersAt: (x: number, z: number, r = 0.32) => {
        const out: { tag: string; mask: string; box: number[] }[] = [];
        for (const b of world.colliders.boxes) {
          if (!b.enabled) continue;
          const cx = Math.max(b.minX, Math.min(x, b.maxX));
          const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
          if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) out.push({ tag: b.tag, mask: b.mask, box: [b.minX, b.maxX, b.minZ, b.maxZ].map((v) => +v.toFixed(2)) });
        }
        return out;
      },
      /** Run the Nightmare spawn validator over every candidate against the live world colliders. */
      spawnAudit: () => {
        const reach = reachability(world.colliders, LAYOUT.spawn);
        return SPAWN_POOLS.map((p) => ({ id: p.id, zone: p.zone, spots: p.spots, valid: p.spots.map((spot) => validSpot(world.colliders, reach, spot, p.zone)) }));
      },
      setCamera: (mode: 'fpp' | 'tpp') => {
        state.cameraMode = mode;
      },
      give: (what: 'coin' | 'incense' | 'rosary' | 'amulet' | 'mirror') => {
        if (what === 'coin') state.coins++;
        if (what === 'incense') state.incense = Math.min(2, state.incense + 1);
        if (what === 'rosary') state.rosary = true;
        if (what === 'amulet') state.amulet = true;
        if (what === 'mirror') state.collectItem('relic_mirror', 'mirror');
      },
      reload: () => chapters.reloadCheckpoint(),
      perf: (): RenderStats => engine.stats(),
      memory: () => ({ ...engine.renderer.info.memory, listeners: state.events.listenerCount(), sceneChildren: engine.scene.children.length }),
      soak: (seconds: number) => ghost.soak(seconds),
      findNaN: () => {
        const bad: string[] = [];
        engine.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh && !(o as THREE.Points).isPoints) return;
          const pos = m.geometry.getAttribute('position');
          if (!pos) return;
          for (let i = 0; i < pos.array.length; i++) {
            if (Number.isNaN(pos.array[i])) {
              const mat = Array.isArray(m.material) ? 'multi' : m.material.name || m.material.type;
              const p = new THREE.Vector3();
              m.getWorldPosition(p);
              bad.push(`${o.type}:${mat}:${o.name}@${p.x.toFixed(1)},${p.z.toFixed(1)} count=${pos.count} firstNaN=${i}`);
              break;
            }
          }
        });
        return bad;
      },
      sceneStats: () => {
        const rows: Record<string, { n: number; tris: number; cast: number }> = {};
        engine.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const g = m.geometry;
          const tris = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
          const count = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1;
          const key = `${(m as THREE.InstancedMesh).isInstancedMesh ? 'inst:' : ''}${Array.isArray(m.material) ? 'multi' : m.material.name || m.material.type}`;
          const r = (rows[key] ??= { n: 0, tris: 0, cast: 0 });
          r.n++;
          r.tris += tris * count;
          if (m.castShadow) r.cast += tris * count;
        });
        return rows;
      },
      /** Record every draw of the next frame, grouped by pass (shadow/main) and material. */
      drawBreakdown: () =>
        new Promise<Record<string, number>>((resolve) => {
          const r = engine.renderer as unknown as { renderBufferDirect: (...a: unknown[]) => void };
          const orig = r.renderBufferDirect.bind(r);
          const rows: Record<string, number> = {};
          r.renderBufferDirect = (...a: unknown[]) => {
            const obj = a[4] as THREE.Object3D;
            const mat = a[3] as THREE.Material;
            const shadow = (mat as THREE.MeshDistanceMaterial).isMeshDistanceMaterial || (mat as THREE.MeshDepthMaterial).isMeshDepthMaterial;
            const wp = new THREE.Vector3();
            obj.getWorldPosition(wp);
            let root: THREE.Object3D = obj;
            while (root.parent && root.parent !== engine.scene) root = root.parent;
            const key = `${shadow ? 'S' : 'M'}:${obj.type}:${mat.name || mat.type}:${obj.name}<${root.name || root.type}>@${Math.round(wp.x)},${Math.round(wp.z)}`;
            rows[key] = (rows[key] ?? 0) + 1;
            orig(...a);
          };
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              r.renderBufferDirect = orig;
              resolve(rows);
            }),
          );
        }),
      nodes: () => world.nodes.length,
      illusionSpot: () => chapters.illusionSpot(),
      setTorch: (lit: boolean) => {
        state.torchLit = lit;
      },
      setYawPitch: (yaw: number, pitch: number) => {
        state.player.yaw = yaw;
        state.player.pitch = pitch;
      },
      pause: () => pause(),
      mode: () => state.mode,
    };
  }

  // ---- ?beauty: hero shots for art review (dev only) ----------------------------------------------
  if (beauty) {
    interface HeroShot {
      name: string;
      title: string;
      chapter: ChapterId;
      x: number;
      z: number;
      yaw: number;
      pitch: number;
      torch: boolean;
      ghost?: { x: number; z: number; state: GhostState };
      rain?: number;
    }
    const aim = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(-(tx - fx), -(tz - fz));
    const SHOTS: HeroShot[] = [
      { name: '01-courtyard-spawn', title: 'Courtyard at spawn', chapter: 1, x: 0, z: 40.5, yaw: 0.08, pitch: 0.04, torch: true },
      { name: '02-banyan-offerings', title: 'Banyan tree with offerings', chapter: 1, x: 6.4, z: 31.6, yaw: aim(6.4, 31.6, 13, 28.5), pitch: 0.22, torch: true },
      { name: '03-paddy-scarecrow', title: 'Paddy field, sugar palms & scarecrow', chapter: 1, x: 21.3, z: 32.6, yaw: aim(21.3, 32.6, 27.4, 29.6), pitch: 0.16, torch: false },
      { name: '04-kuti-dusk', title: 'Kuti hut at dusk', chapter: 1, x: 25.8, z: -1.6, yaw: aim(25.8, -1.6, 21, 6), pitch: 0.08, torch: true },
      { name: '05-vihara-steps-ghost', title: 'Vihara steps, the spirit far behind the fog', chapter: 2, x: 0.6, z: 19.5, yaw: 0.02, pitch: 0.05, torch: true, ghost: { x: -7.4, z: 3.2, state: GhostState.INVESTIGATE } },
      { name: '06-bathing-pond-rain', title: 'Monk\'s bathing pond in the rain (stands in for the flooded library)', chapter: 2, x: 16.6, z: -1.8, yaw: aim(16.6, -1.8, 21, -6), pitch: -0.12, torch: true, rain: 1 },
      { name: '07-graveyard-ash', title: 'Stupa graveyard ash field (stands in for the cremation ground)', chapter: 2, x: -14.6, z: 9.4, yaw: aim(-14.6, 9.4, -24, 6), pitch: 0.06, torch: true },
      { name: '08-bell-tower', title: 'Bell tower beside the Vihara', chapter: 2, x: -4.6, z: 12.6, yaw: aim(-4.6, 12.6, -9.2, 5.6), pitch: 0.18, torch: true },
      { name: '09-blood-moon', title: 'Blood moon over the pagoda (stands in for the fortress rampart)', chapter: 3, x: 4.5, z: 26, yaw: aim(0, 0, -0.35, -0.75), pitch: 0.34, torch: false },
    ];
    const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
    window.__solBeauty = {
      shots: () => SHOTS.map((s) => ({ name: s.name, title: s.title })),
      go: async (i: number) => {
        const shot = SHOTS[i];
        if (!shot) return null;
        const sol = window.__sol as { setChapter(n: number): void };
        if (state.mode === 'title' || state.chapter > shot.chapter) actions.newGame();
        if (shot.chapter > state.chapter) sol.setChapter(shot.chapter);
        overlays.closeAll();
        state.godMode = true;
        hud.setVisible(false);
        engine.setAtmosphere(shot.chapter, true);
        state.weather.rain = shot.rain ?? 0;
        state.weather.flash = 0;
        player.teleport(shot.x, shot.z, shot.yaw);
        state.player.pitch = shot.pitch;
        state.torchLit = shot.torch;
        if (shot.ghost) {
          ghost.setState(shot.ghost.state, true);
          ghost.debugPlace(shot.ghost.x, shot.ghost.z);
        } else ghost.reset();
        // let fog, wind, particles and the ghost fade settle; keep pose fixed
        for (let k = 0; k < 10; k++) {
          await wait(250);
          player.teleport(shot.x, shot.z, shot.yaw);
          state.player.pitch = shot.pitch;
          state.weather.rain = shot.rain ?? 0;
          if (shot.ghost) ghost.debugPlace(shot.ghost.x, shot.ghost.z);
        }
        return { ...engine.stats(), name: shot.name, title: shot.title };
      },
    };
  }

  // ---- frame loop --------------------------------------------------------------------------------
  let last = performance.now();
  let time = 0;
  let fpsText = 0;
  const projV = new THREE.Vector3();
  /** Feed the post chain: where the spirit's distortion field and the torch heat shimmer are. */
  /** torch flame position on screen (uv, origin bottom-left) */
  const flameUv = { u: 0.7, v: 0.4 };
  const updatePostAnchors = () => {
    const g = state.ghost;
    let strength = 0;
    if (g.state !== 'DORMANT' && state.mode !== 'title') {
      const d = Math.hypot(g.x - state.player.x, g.z - state.player.z);
      projV.set(g.x, world.groundHeight(g.x, g.z) + 1.75, g.z).project(engine.camera);
      if (projV.z < 1 && Math.abs(projV.x) < 1.4 && Math.abs(projV.y) < 1.4) strength = Math.max(0, 1 - d / 12) * (g.state === 'ILLUSION' ? 0.5 : 1);
      engine.setGhostScreen((projV.x + 1) / 2, (projV.y + 1) / 2, strength);
    } else engine.setGhostScreen(0.5, 0.5, 0);
    torch.flameWorldPosition(projV).project(engine.camera);
    flameUv.u = (projV.x + 1) / 2;
    flameUv.v = (projV.y + 1) / 2;
    engine.setFlameScreen(flameUv.u, flameUv.v, state.mode === 'playing' ? torch.flameStrength * 0.8 : 0);
    engine.setFlash(state.weather.flash);
  };
  const frame = () => {
    // performance.now() delta (not the rAF timestamp), clamped to 50 ms
    const now = performance.now();
    engine.adapt(now - last);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    time += dt;
    const lockOk = input.locked || debug;
    const simulate = state.mode === 'playing' && lockOk;

    if (state.mode === 'playing' && !lockOk && now - lockRequestedAt > 350) overlays.showResumeLayer(true);
    else if (lockOk) overlays.showResumeLayer(false);

    // 1. input: V toggles first / third person at any time
    if (simulate && input.consume('KeyV')) {
      state.cameraMode = state.cameraMode === 'fpp' ? 'tpp' : 'fpp';
      state.events.emit('cameraModeChanged', { mode: state.cameraMode });
    }
    // 2. player
    if (simulate) player.update(dt);
    else if (state.mode === 'title' || state.mode === 'ending') updateCamera(dt);
    // 3. interaction
    if (simulate) interaction.update(dt, true);
    // 4. AI (spirit + Old Monk)
    if (simulate || state.mode === 'ending') ghost.update(dt);
    monk.update(dt);
    // 5. chapter logic
    if (simulate) chapters.update(dt);
    chapters.tickTimers(dt);
    // 6. audio
    audio.update(dt);
    // 7. camera: hiding always uses the first-person peephole view
    const inGame = state.mode === 'playing' || state.mode === 'paused' || state.mode === 'modal' || state.mode === 'dead';
    const view = state.player.isHidden ? 'fpp' : state.cameraMode;
    playerModel.setVisible(inGame && view === 'tpp');
    if (inGame) {
      const ground = world.groundHeight(state.player.x, state.player.z);
      playerModel.update(dt, ground);
      torch.setMode(view, playerModel.rightHandSocket);
      engine.updateCameraRig(view, state.player.x, state.player.z, ground, state.player.yaw, state.player.pitch, world.colliders, dt);
    } else torch.setMode('fpp', null);
    if (simulate) torch.update(dt, true);
    else torch.updateVisuals(dt);
    // 8. HUD
    hud.update(dt);
    world.update(dt, time, engine.camera);
    engine.update(dt);
    // shadow map only re-renders while the torch is lit (the single shadow-casting light)
    engine.renderer.shadowMap.autoUpdate = torch.shadowActive && state.mode !== 'title';
    if (!engine.renderer.shadowMap.autoUpdate) engine.renderer.shadowMap.needsUpdate = false;
    // 9. render
    updatePostAnchors();
    engine.render();
    if (debug && (fpsText += dt) > 0.5) {
      fpsText = 0;
      const st = engine.stats();
      hud.setFpsText(`${st.fps} fps · ${st.calls} calls · ${(st.triangles / 1000).toFixed(0)}k tris · geo ${st.geometries} · tex ${st.textures} · ${st.quality} ×${st.renderScale.toFixed(1)}`);
    }
    input.endFrame();
    requestAnimationFrame(frame);
  };

  // ---- start ---------------------------------------------------------------------------------------
  state.resetForNewGame();
  engine.setAtmosphere('title', true);
  torch.setVisible(false);
  state.setMode('title');
  const bootEl = document.getElementById('boot');
  if (bootEl) {
    bootEl.style.opacity = '0';
    window.setTimeout(() => bootEl.remove(), 900);
  }
  // first run: content warning → Visual Comfort choice → title
  const afterWarning = () => (state.settings.comfortChosen ? overlays.showTitle() : overlays.showComfortPrompt(() => overlays.showTitle()));
  if (!state.settings.contentWarningSeen) overlays.showContentWarning(afterWarning);
  else afterWarning();
  if (fxPanel && params.has('fx')) fxPanel.toggle();
  requestAnimationFrame(() => {
    last = performance.now();
    frame();
  });
}

void boot();
