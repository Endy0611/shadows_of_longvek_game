/**
 * ChapterManager — orchestrates the three chapters: scripted Ch.1 illusions, gate unlocks,
 * atmosphere shifts, checkpoints, death → checkpoint reload, the Ch.3 ritual tick and the
 * ending decision. Talks to other systems only through GameState events and a few host hooks.
 */
import type { RitualAltar } from '../puzzles/RitualAltar';
import { BARKS, RELIC_IDS, STRINGS, objectiveText, type BarkKey, type LocalizedText } from '../puzzles/LoreData';
import { LAYOUT } from '../world/MapBuilder';
import { PLAYER_FILTER, type ColliderGrid } from '../world/MapBuilder';
import type { AtmosphereKey } from './GameEngine';
import type { ChapterId, EndingKind, GameState } from './GameState';

export interface ChapterHooks {
  setAtmosphere(key: AtmosphereKey, instant: boolean): void;
  /** Rebuild/sync the world, player and ghost after the state was restored from a checkpoint. */
  afterCheckpointLoad(): void;
  openAltarPuzzle(): void;
  colliders(): ColliderGrid | null;
}

export const ILLUSION_DISTANCE = 16;
export const DEATH_RELOAD_DELAY = 2.8;
export const CHAPTER_CARD_DELAY = 3.6;

/** Length of one lightning brightness swell. */
const LIGHTNING_SECONDS = 0.2;

/** Pure ending rule. */
/** Pure ending rule: True needs the ritual, all 8 manuscripts AND the rosary returned. */
export function decideEnding(ritualComplete: boolean, manuscripts: number, rosaryReturned: boolean): EndingKind {
  if (!ritualComplete) return 'bad';
  return manuscripts >= 8 && rosaryReturned ? 'true' : 'bittersweet';
}

/** Khmer rank title for the summary card. */
export function rankFor(kind: EndingKind, coins: number): 'true' | 'bittersweet' | 'bad' | 'greedy' {
  if (kind !== 'true' && coins >= 5) return 'greedy';
  return kind;
}

export function computeObjective(s: GameState): LocalizedText {
  if (s.chapter === 1) {
    if (!s.flags.talkedToMonk) return objectiveText('talkMonk');
    if (s.offerings < 3 && !s.flags.offeringsPlaced) return objectiveText('offerings', s.offerings);
    if (!s.flags.offeringsPlaced) return objectiveText('placeOfferings');
    return objectiveText('enterVihara');
  }
  if (s.chapter === 2) {
    if (s.relics < 3) return objectiveText('relics', s.relics);
    return objectiveText('returnAltar');
  }
  if (s.flags.ritualComplete) return objectiveText('boat');
  if (!s.flags.altarSolved) return objectiveText('placeRelics');
  return objectiveText('ritual');
}

export class ChapterManager {
  private readonly offs: (() => void)[] = [];
  private deathTimer = -1;
  private altarOpenTimer = -1;
  private lastObjective = '';
  private illusionCooldown = 0;
  private readonly said = new Set<BarkKey>();
  // weather moments
  private gustTimer = -1;
  private rainTimer = 50;
  private raining = false;
  private lightningTimer = 30;
  /** seconds into the current lightning swell (-1 = none) */
  private flashT = -1;
  private thunderTimer = -1;
  private readonly shrineCooldown = new Map<string, number>();
  private seed = 1594;

  constructor(
    private readonly state: GameState,
    private readonly ritual: RitualAltar,
    private readonly hooks: ChapterHooks,
  ) {
    const s = state;
    this.offs.push(
      s.events.on('rosaryReturned', () => s.saveCheckpoint('rosary')),
      s.events.on('offeringsPlaced', () => this.openGate1()),
      s.events.on('sealBroken', () => this.breakSeal()),
      s.events.on('openAltar', () => this.onAltar()),
      s.events.on('itemCollected', ({ item }) => {
        if ((RELIC_IDS as readonly string[]).includes(item)) {
          s.saveCheckpoint(`relic:${item}`);
          if (s.relics >= 3) this.say('relicsAll');
        }
      }),
      s.events.on('ghostStateChanged', ({ to }) => {
        if (to === 'CHASE') this.say('firstChase');
      }),
      s.events.on('hideChanged', ({ hidden }) => {
        if (hidden && s.chapter >= 2) this.say('hidden');
      }),
      s.events.on('gateOpened', ({ gate, instant }) => {
        if (gate === 'crypt' && !instant) this.say('cryptOpen');
      }),
      s.events.on('ritualStarted', () => this.say('ritualStart')),
      s.events.on('candleChanged', ({ state: cs }) => {
        if (cs === 'out') this.say('candleOut', true);
      }),
      s.events.on('ritualCompleted', () => this.say('ritualDone')),
      s.events.on('wellWhisper', () => this.say('wellWhisper', true)),
      s.events.on('noise', () => {
        if (s.chapter >= 2) this.say('bellRung');
      }),
      s.events.on('ghostVanished', () => this.say('ghostVanished')),
      s.events.on('shrinePrayed', ({ id }) => this.pray(id)),
      s.events.on('relicsPlaced', () => s.saveCheckpoint('altar')),
      s.events.on('chapterChanged', ({ chapter }) => this.onChapter(chapter)),
      s.events.on('boardBoat', () => this.board()),
      s.events.on('playerCaught', () => this.onCaught()),
    );
  }

  /** The player speaks a short thought aloud (once per run unless `repeat`). */
  say(key: BarkKey, repeat = false): void {
    if (!repeat && this.said.has(key)) return;
    this.said.add(key);
    this.state.events.emit('bark', { speaker: 'player', text: BARKS[key] });
  }

  /** Start a fresh run (state already reset by the caller). */
  beginNewGame(): void {
    this.said.clear();
    this.resetWeather();
    this.deathTimer = -1;
    this.altarOpenTimer = -1;
    this.ritual.reset();
    this.hooks.setAtmosphere(1, true);
    this.state.saveCheckpoint('chapter1');
    this.refreshObjective(true);
  }

  private resetWeather(): void {
    const w = this.state.weather;
    w.rain = 0;
    w.wind = 1;
    w.flash = 0;
    this.raining = false;
    this.rainTimer = 55;
    this.gustTimer = -1;
    this.flashT = -1;
    this.thunderTimer = -1;
    this.shrineCooldown.clear();
  }

  /** Continue from a loaded save. */
  beginContinue(): void {
    this.resetWeather();
    this.deathTimer = -1;
    this.altarOpenTimer = -1;
    this.ritual.reset();
    this.hooks.setAtmosphere(this.state.chapter, true);
    this.refreshObjective(true);
  }

  private openGate1(): void {
    const s = this.state;
    if (s.flags.gate1Open) return;
    s.flags.gate1Open = true;
    s.events.emit('gateOpened', { gate: 'gate1', instant: false });
    s.toast(STRINGS.gateOpens);
    s.saveCheckpoint('gate1');
    this.say('gateOpen');
  }

  private breakSeal(): void {
    const s = this.state;
    if (s.chapter !== 1 || !s.flags.gate1Open) return;
    s.flags.sealBroken = true;
    s.flags.gate2Open = true;
    s.flags.gate3Open = true;
    s.events.emit('sfx', { name: 'sealBreak' });
    s.events.emit('gateOpened', { gate: 'gate2', instant: false });
    s.events.emit('gateOpened', { gate: 'gate3', instant: false });
    s.setChapter(2);
  }

  private onAltar(): void {
    const s = this.state;
    if (s.chapter === 2) {
      if (s.relics >= 3) s.setChapter(3);
      return;
    }
    if (s.chapter === 3) {
      if (!s.flags.altarSolved) this.hooks.openAltarPuzzle();
      else if (!s.ritual.active && !s.flags.ritualComplete) this.ritual.startRitual();
    }
  }

  private onChapter(chapter: ChapterId): void {
    const s = this.state;
    this.hooks.setAtmosphere(chapter, false);
    if (chapter === 2) {
      this.gustTimer = 2.2;
      this.rainTimer = 55;
      this.say('sealBroken');
      s.toast(STRINGS.spiritAwakens, 'warn');
      s.saveCheckpoint('chapter2');
    }
    if (chapter === 3) {
      s.flags.backGateOpen = true;
      s.events.emit('gateOpened', { gate: 'back', instant: false });
      s.saveCheckpoint('chapter3');
      this.altarOpenTimer = CHAPTER_CARD_DELAY;
    }
    this.refreshObjective(true);
  }

  private board(): void {
    const s = this.state;
    if (s.mode === 'ending') return;
    const kind = decideEnding(s.flags.ritualComplete, s.manuscripts.size, s.flags.rosaryReturned);
    this.hooks.setAtmosphere(kind === 'bad' ? 'curse' : 'dawn', false);
    s.setMode('ending');
    s.events.emit('ending', { kind });
    s.clearStoredSave();
  }

  private onCaught(): void {
    const s = this.state;
    if (s.mode === 'dead' || s.godMode) return;
    s.stats.deaths++;
    s.events.emit('sfx', { name: 'jumpscare' });
    s.setMode('dead');
    this.deathTimer = DEATH_RELOAD_DELAY;
  }

  /** Reload the last checkpoint (death or pause menu). */
  reloadCheckpoint(): void {
    const s = this.state;
    this.deathTimer = -1;
    this.altarOpenTimer = -1;
    this.ritual.reset();
    if (!s.loadCheckpoint()) return;
    s.persistStats();
    this.hooks.setAtmosphere(s.chapter, true);
    this.hooks.afterCheckpointLoad();
    // never spawn inside geometry
    const grid = this.hooks.colliders();
    if (grid) {
      const p = { x: s.player.x, z: s.player.z };
      grid.resolveCircle(p, 0.35, PLAYER_FILTER);
      s.player.x = p.x;
      s.player.z = p.z;
    }
    s.events.emit('respawned', { x: s.player.x, z: s.player.z });
    this.refreshObjective(true);
    s.setMode('playing');
  }

  private refreshObjective(force = false): void {
    const obj = computeObjective(this.state);
    const key = obj.en;
    if (force || key !== this.lastObjective) {
      const changed = key !== this.lastObjective;
      this.lastObjective = key;
      this.state.objective = obj;
      this.state.events.emit('objectiveChanged', { text: obj });
      if (changed && !force) this.state.events.emit('sfx', { name: 'click' });
    }
  }

  private rnd(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /** Spirit shrine: a rest point that saves a checkpoint (not while she is hunting you). */
  private pray(id: string): void {
    const s = this.state;
    const cd = this.shrineCooldown.get(id) ?? 0;
    if (s.ghost.state === 'CHASE' || cd > 0) {
      if (s.ghost.state === 'CHASE') s.toast(STRINGS.shrineBusy, 'warn');
      return;
    }
    this.shrineCooldown.set(id, 45);
    s.events.emit('sfx', { name: 'shrine' });
    s.saveCheckpoint(`shrine:${id}`);
    s.toast(STRINGS.shrineRest, 'save');
  }

  /**
   * Weather moments: the Ch.2 gust that snuffs distant lanterns, light rain cycles with far-off
   * lightning (max 2 flashes per strike, < 3 flashes/s, dimmed by "Reduce jumpscare").
   */
  private updateWeather(dt: number): void {
    const s = this.state;
    const w = s.weather;
    for (const [k, v] of this.shrineCooldown) this.shrineCooldown.set(k, Math.max(0, v - dt));
    const baseWind = s.chapter === 1 ? 1 : s.chapter === 2 ? 1.2 : s.flags.ritualComplete ? 0.35 : 0.75;
    if (this.gustTimer >= 0) {
      this.gustTimer -= dt;
      if (this.gustTimer < 0) {
        s.events.emit('gust');
        this.say('gust');
        w.wind = 2.6;
      }
    }
    w.wind += (baseWind - w.wind) * Math.min(1, dt * 0.25);
    // rain cycles in Chapter 2
    if (s.chapter === 2) {
      this.rainTimer -= dt;
      if (this.rainTimer <= 0) {
        this.raining = !this.raining;
        this.rainTimer = this.raining ? 70 + this.rnd() * 30 : 110 + this.rnd() * 60;
      }
    } else this.raining = false;
    w.rain += ((this.raining ? 1 : 0) - w.rain) * Math.min(1, dt * 0.12);
    // lightning while it rains (and rarely over the Ch.3 blood moon)
    // rare distant lightning in Chapter 2 only (max 2 per minute, photosensitivity-safe)
    const stormy = s.chapter === 2;
    if (stormy && this.flashT < 0) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        // ≥ 30 s apart → at most 2 per minute. How bright it is (and "Reduce flashes", which
        // keeps only the thunder) is decided by VisualFx, not here.
        this.lightningTimer = 30 + this.rnd() * 40;
        this.flashT = 0;
        this.thunderTimer = 1.4 + this.rnd() * 2.2;
      }
    }
    if (this.flashT >= 0) {
      // one smooth 200 ms swell (0 → 1 → 0), never a hard on/off frame
      this.flashT += dt;
      w.flash = this.flashT < LIGHTNING_SECONDS ? Math.sin((this.flashT / LIGHTNING_SECONDS) * Math.PI) : 0;
      if (this.flashT >= LIGHTNING_SECONDS) this.flashT = -1;
    } else w.flash = 0;
    if (this.thunderTimer >= 0) {
      this.thunderTimer -= dt;
      if (this.thunderTimer < 0) s.events.emit('sfx', { name: 'thunder' });
    }
  }

  /** Timers that must run even while dead/paused-by-cinematic. */
  tickTimers(dt: number): void {
    if (this.deathTimer >= 0) {
      this.deathTimer -= dt;
      if (this.deathTimer < 0) this.reloadCheckpoint();
    }
  }

  /** Gameplay update (only while playing). */
  update(dt: number): void {
    const s = this.state;
    s.stats.playTime += dt;
    this.updateWeather(dt);
    if (this.altarOpenTimer >= 0) {
      this.altarOpenTimer -= dt;
      if (this.altarOpenTimer < 0 && s.chapter === 3 && !s.flags.altarSolved) this.hooks.openAltarPuzzle();
    }
    if (s.chapter === 1) this.updateIllusions(dt);
    if (s.chapter >= 2) {
      if (s.torchLit && s.torchOil < 15) this.say('oilLow');
      // the Old Monk is gone once the curse wakes
      if (!this.said.has('monkGone') && Math.hypot(s.player.x - LAYOUT.monk.x, s.player.z - LAYOUT.monk.z) < 7) this.say('monkGone');
    }
    if (s.chapter === 3) this.ritual.update(dt);
    this.refreshObjective();
  }

  private updateIllusions(dt: number): void {
    const s = this.state;
    this.illusionCooldown -= dt;
    if (this.illusionCooldown > 0 || s.ghost.state !== 'DORMANT') return;
    const p = s.player;
    let trigger = false;
    if (s.illusionStage === 0 && s.flags.talkedToMonk && p.z < 32) trigger = true;
    else if (s.illusionStage === 1 && s.offerings >= 2) trigger = true;
    else if (s.illusionStage === 2 && s.flags.gate1Open && p.z < 16.5) trigger = true;
    if (!trigger) return;
    const spot = this.illusionSpot();
    if (!spot) return;
    s.illusionStage++;
    this.illusionCooldown = 8;
    this.say('illusion');
    s.events.emit('illusion', spot);
  }

  /** A point ~16 m ahead of the player along the view direction, not inside geometry. */
  illusionSpot(): { x: number; z: number } | null {
    const s = this.state;
    const grid = this.hooks.colliders();
    const fx = -Math.sin(s.player.yaw);
    const fz = -Math.cos(s.player.yaw);
    for (const d of [ILLUSION_DISTANCE, 14, 18, 12, 20]) {
      for (const side of [0, 2, -2, 4, -4]) {
        const x = s.player.x + fx * d + fz * side;
        const z = s.player.z + fz * d - fx * side;
        if (Math.abs(x) > 43 || Math.abs(z) > 43) continue;
        if (grid && grid.circleBlocked(x, z, 0.5, PLAYER_FILTER)) continue;
        return { x, z };
      }
    }
    return null;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
  }
}
