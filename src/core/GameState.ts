/**
 * GameState — the single source of truth for the game. Systems read/write this store and
 * talk to each other only through its typed event emitter (no system imports another system).
 * Save format is versioned (v3) with a migration path from v1/v2.
 */
import { CUSTOM_KEYS, FX_PRESETS, defaultCustomFx, resolveFx, type ComfortMode, type CustomFx, type FxConfig } from './VisualFx';
import type { GhostState } from '../ai/GhostAI';
import {
  OFFERING_IDS,
  RELIC_IDS,
  type DialogueLine,
  type ItemId,
  type LocalizedText,
  type Speaker,
} from '../puzzles/LoreData';

export type ChapterId = 1 | 2 | 3;
export type GameMode = 'boot' | 'title' | 'playing' | 'paused' | 'modal' | 'dead' | 'ending' | 'cinematic';
export type GateId = 'gate1' | 'gate2' | 'gate3' | 'crypt' | 'back';
export type Surface = 'mud' | 'stone' | 'wood';
export type CandleState = 'lit' | 'out' | 'relighting';
export type EndingKind = 'bad' | 'bittersweet' | 'true';
export type HideKind = 'bamboo' | 'cabinet';
export type Difficulty = 'story' | 'nightmare';
export type CameraMode = 'fpp' | 'tpp';
export type SfxName =
  | 'pickup'
  | 'paper'
  | 'gate'
  | 'stoneGrind'
  | 'thud'
  | 'tick'
  | 'whisper'
  | 'candleWhoosh'
  | 'candleLight'
  | 'flint'
  | 'extinguish'
  | 'jumpscare'
  | 'oil'
  | 'hide'
  | 'sealBreak'
  | 'drumHit'
  | 'click'
  | 'bell'
  | 'drip'
  | 'crows'
  | 'thunder'
  | 'gust'
  | 'shrine'
  | 'vanish'
  | 'coin'
  | 'jingle'
  | 'ward'
  | 'screech'
  | 'gasp'
  | 'breathHold'
  | 'amuletShatter'
  | 'mirror';

export type QualityPreset = 'low' | 'medium' | 'high';

// ---------------------------------------------------------------------------------------------
// Tuning: difficulty, greed aura, incense
// ---------------------------------------------------------------------------------------------

export interface DifficultyTuning {
  /** Ghost speed multiplier. */
  ghostSpeed: number;
  /** Oil gained per jar (%). */
  oilJar: number;
  /** Multiplier on the Ghost's detection radius (forgiving stealth on Story). */
  detection: number;
  /** Seconds of held breath before a gasp. */
  breathSeconds: number;
  /** Seeded randomised placement of offerings, oil jars and incense. */
  randomPlacement: boolean;
}

export const DIFFICULTY: Readonly<Record<Difficulty, DifficultyTuning>> = {
  story: { ghostSpeed: 0.85, oilJar: 45, detection: 0.85, breathSeconds: 8, randomPlacement: false },
  nightmare: { ghostSpeed: 1.15, oilJar: 25, detection: 1.0, breathSeconds: 5, randomPlacement: true },
};

/** Each cursed coin permanently widens the Ghost's detection radius ("Greed Aura"). */
export const GREED_PER_COIN = 1.0;
export const GREED_MAX = 8;
export const COIN_BOOST_SECONDS = 5;
export const COIN_SPEED_BONUS = 0.2;
export const INCENSE_MAX = 2;

export function greedAura(coins: number): number {
  return Math.min(GREED_MAX, Math.max(0, coins) * GREED_PER_COIN);
}

export interface Settings {
  quality: QualityPreset;
  adaptiveResolution: boolean;
  master: number;
  music: number;
  sfx: number;
  sensitivity: number;
  fov: number;
  reduceMotion: boolean;
  reduceJumpscare: boolean;
  /** Suppress lightning flashes (photosensitivity). */
  reduceFlashes: boolean;
  /** Bronze Mirror vision: hold Q (true) or toggle with Q (false). */
  mirrorHold: boolean;
  subtitles: boolean;
  contentWarningSeen: boolean;
  /** Visual Comfort: Clean (default), Cinematic, or Custom sliders. */
  comfort: ComfortMode;
  /** Custom-mode sliders, each 0..1 of that effect's safe limit. */
  custom: CustomFx;
  /** The first-run Visual Comfort prompt has been answered. */
  comfortChosen: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  quality: 'medium',
  adaptiveResolution: true,
  master: 0.8,
  music: 0.7,
  sfx: 0.85,
  sensitivity: 1,
  fov: 75,
  reduceMotion: false,
  reduceJumpscare: false,
  reduceFlashes: false,
  mirrorHold: true,
  subtitles: true,
  contentWarningSeen: false,
  comfort: 'clean',
  custom: defaultCustomFx(),
  comfortChosen: false,
};

export interface Flags {
  talkedToMonk: boolean;
  wardUnlocked: boolean;
  offeringsPlaced: boolean;
  gate1Open: boolean;
  sealBroken: boolean;
  gate2Open: boolean;
  gate3Open: boolean;
  cryptOpen: boolean;
  altarSolved: boolean;
  ritualStarted: boolean;
  ritualComplete: boolean;
  backGateOpen: boolean;
  rosaryReturned: boolean;
  amuletUsed: boolean;
}

export function defaultFlags(): Flags {
  return {
    talkedToMonk: false,
    wardUnlocked: false,
    offeringsPlaced: false,
    gate1Open: false,
    sealBroken: false,
    gate2Open: false,
    gate3Open: false,
    cryptOpen: false,
    altarSolved: false,
    ritualStarted: false,
    ritualComplete: false,
    backGateOpen: false,
    rosaryReturned: false,
    amuletUsed: false,
  };
}

export const SAVE_VERSION = 3;
export const SAVE_KEY = 'sol.save';
export const SETTINGS_KEY = 'sol.settings';

export const SPAWN = { x: 0, z: 38, yaw: 0 } as const;

export interface RunStats {
  playTime: number;
  deaths: number;
  timesHidden: number;
}

export interface SaveData {
  version: 3;
  savedAt: number;
  label: string;
  difficulty: Difficulty;
  seed: number;
  chapter: ChapterId;
  inventory: ItemId[];
  flags: Flags;
  manuscripts: number[];
  collected: string[];
  torchOil: number;
  torchLit: boolean;
  illusionStage: number;
  coins: number;
  incense: number;
  rosary: boolean;
  amulet: boolean;
  player: { x: number; z: number; yaw: number };
  stats: RunStats;
}

/** Legacy v1 layout (pre-release builds): oil was `oil`, no stats/label/illusions. */
export interface SaveDataV1 {
  version: 1;
  chapter: number;
  inventory: string[];
  flags: Partial<Flags>;
  manuscripts: number[];
  collected: string[];
  oil: number;
  player: { x: number; z: number; yaw: number };
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const ALL_ITEMS: readonly ItemId[] = [...OFFERING_IDS, ...RELIC_IDS];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function clampChapter(n: unknown): ChapterId {
  return n === 2 ? 2 : n === 3 ? 3 : 1;
}

function toNumberArray(v: unknown): number[] {
  return Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : [];
}

function toStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function toFlags(v: unknown): Flags {
  const f = defaultFlags();
  if (isRecord(v)) {
    for (const key of Object.keys(f) as (keyof Flags)[]) {
      if (typeof v[key] === 'boolean') f[key] = v[key] as boolean;
    }
  }
  return f;
}

function toPlayer(v: unknown): { x: number; z: number; yaw: number } {
  if (isRecord(v) && typeof v.x === 'number' && typeof v.z === 'number') {
    return { x: v.x, z: v.z, yaw: typeof v.yaw === 'number' ? v.yaw : 0 };
  }
  return { x: SPAWN.x, z: SPAWN.z, yaw: SPAWN.yaw };
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function toItems(v: unknown): ItemId[] {
  return toStringArray(v).filter((i): i is ItemId => (ALL_ITEMS as readonly string[]).includes(i));
}

/** Parse + migrate any stored save into the current (v3) layout. Returns null if unusable. */
export function migrateSave(raw: unknown): SaveData | null {
  if (!isRecord(raw) || typeof raw.version !== 'number') return null;
  if (raw.version === 1) {
    const oil = num(raw.oil, 100);
    const chapter = clampChapter(raw.chapter);
    return {
      version: 3,
      savedAt: 0,
      label: 'migrated',
      difficulty: 'story',
      seed: 1594,
      chapter,
      inventory: toItems(raw.inventory),
      flags: { ...toFlags(raw.flags), wardUnlocked: chapter > 1 },
      manuscripts: toNumberArray(raw.manuscripts),
      collected: toStringArray(raw.collected),
      torchOil: Math.max(0, Math.min(100, oil)),
      torchLit: oil > 0,
      illusionStage: chapter > 1 ? 3 : 0,
      coins: 0,
      incense: 0,
      rosary: false,
      amulet: false,
      player: toPlayer(raw.player),
      stats: { playTime: 0, deaths: 0, timesHidden: 0 },
    };
  }
  if (raw.version === 2 || raw.version === 3) {
    const stats = isRecord(raw.stats) ? raw.stats : {};
    const flags = toFlags(raw.flags);
    if (raw.version === 2) flags.wardUnlocked = flags.talkedToMonk;
    const chapter = clampChapter(raw.chapter);
    return {
      version: 3,
      savedAt: num(raw.savedAt, 0),
      label: typeof raw.label === 'string' ? raw.label : 'checkpoint',
      difficulty: raw.difficulty === 'nightmare' ? 'nightmare' : 'story',
      seed: Math.floor(num(raw.seed, 1594)),
      chapter,
      inventory: toItems(raw.inventory),
      flags,
      manuscripts: toNumberArray(raw.manuscripts),
      collected: toStringArray(raw.collected),
      torchOil: Math.max(0, Math.min(100, num(raw.torchOil, 100))),
      torchLit: raw.torchLit === true,
      illusionStage: num(raw.illusionStage, 0),
      coins: Math.max(0, Math.floor(num(raw.coins, 0))),
      incense: Math.max(0, Math.min(INCENSE_MAX, Math.floor(num(raw.incense, 0)))),
      rosary: raw.rosary === true,
      amulet: raw.amulet === true,
      player: toPlayer(raw.player),
      stats: {
        playTime: num(stats.playTime, 0),
        deaths: num(stats.deaths, 0),
        timesHidden: num(stats.timesHidden, 0),
      },
    };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Typed event emitter
// ---------------------------------------------------------------------------------------------

export interface GameEvents {
  chapterChanged: { chapter: ChapterId; previous: ChapterId };
  itemCollected: { item: ItemId };
  manuscriptCollected: { id: number };
  oilCollected: { amount: number };
  ghostStateChanged: { from: GhostState; to: GhostState };
  candleChanged: { index: number; state: CandleState };
  candleThreat: { index: number };
  objectiveChanged: { text: LocalizedText };
  toast: { text: LocalizedText; tone?: 'info' | 'warn' | 'save' };
  gateOpened: { gate: GateId; instant: boolean };
  checkpointSaved: { label: string };
  playerCaught: undefined;
  respawned: { x: number; z: number };
  openManuscript: { id: number };
  openMonk: undefined;
  /** Show a two-speaker conversation (Old Monk ⇄ Vireak). */
  openDialogue: { lines: readonly DialogueLine[] };
  openZodiac: undefined;
  openAltar: undefined;
  hideChanged: { hidden: boolean; kind: HideKind | null };
  torchChanged: { lit: boolean; reason: 'toggle' | 'empty' | 'hide' | 'refill' | 'load' };
  footstep: { surface: Surface; sprint: boolean };
  sfx: { name: SfxName };
  illusion: { x: number; z: number };
  sealBroken: undefined;
  offeringsPlaced: undefined;
  hideRequest: { spotId: string };
  relightCandle: { index: number };
  relicsPlaced: undefined;
  ritualStarted: undefined;
  ritualCompleted: undefined;
  altarAttack: { index: number };
  boardBoat: undefined;
  ending: { kind: EndingKind };
  modeChanged: { mode: GameMode; previous: GameMode };
  settingsChanged: undefined;
  worldReset: undefined;
  /** A short non-blocking spoken line (player thoughts, whispers). */
  bark: { speaker: Speaker; text: LocalizedText };
  /** A loud sound in the world (temple bell): the spirit comes to investigate. */
  noise: { x: number; z: number };
  /** Scripted wind gust (blows out distant lanterns). */
  gust: undefined;
  /** The player prayed at a spirit shrine (rest point). */
  shrinePrayed: { id: string };
  /** Something whispered from the old well. */
  wellWhisper: undefined;
  /** The torch revealed her face and she vanished from that spot. */
  ghostVanished: undefined;
  /** Synthesised speech blips for a spoken line. */
  voice: { speaker: Speaker; syllables: number };
  /** Narration hook: every spoken/read text id goes through here (Khmer voice can plug in). */
  speak: { id: string };
  /** A stereo whisper, panned opposite to the spirit's true approach (-1 left … +1 right). */
  whisperLine: { text: LocalizedText; pan: number };
  coinCollected: { total: number };
  incenseCollected: { total: number };
  wardPlaced: { x: number; z: number };
  ghostStunned: { by: 'ward' | 'amulet' };
  amuletUsed: undefined;
  rosaryCollected: undefined;
  rosaryReturned: undefined;
  /** The player gasped while hidden — the spirit heard. */
  gasp: undefined;
  mirrorToggled: { on: boolean };
  cameraModeChanged: { mode: CameraMode };
}

type Args<T> = [T] extends [undefined] ? [] : [T];
type AnyHandler = (payload: never) => void;

export class Emitter<E extends object> {
  private readonly handlers = new Map<keyof E, Set<AnyHandler>>();

  on<K extends keyof E>(key: K, handler: (payload: E[K]) => void): () => void {
    let set = this.handlers.get(key);
    if (!set) {
      set = new Set();
      this.handlers.set(key, set);
    }
    set.add(handler as AnyHandler);
    return () => this.off(key, handler);
  }

  off<K extends keyof E>(key: K, handler: (payload: E[K]) => void): void {
    this.handlers.get(key)?.delete(handler as AnyHandler);
  }

  emit<K extends keyof E>(key: K, ...args: Args<E[K]>): void {
    const set = this.handlers.get(key);
    if (!set) return;
    for (const h of [...set]) (h as (p: E[K] | undefined) => void)(args[0]);
  }

  listenerCount(): number {
    let n = 0;
    for (const s of this.handlers.values()) n += s.size;
    return n;
  }

  clear(): void {
    this.handlers.clear();
  }
}

// ---------------------------------------------------------------------------------------------
// Runtime sub-states (never saved)
// ---------------------------------------------------------------------------------------------

export interface PlayerRuntime {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  speed: number;
  moving: boolean;
  sprinting: boolean;
  isHidden: boolean;
  hideKind: HideKind | null;
  hidingSpotId: string | null;
  /** Ghost watched the player enter the current hiding spot (within 3 m with line of sight). */
  seenEntering: boolean;
  /** Seconds left of the Place_Ward kneel (movement locked while > 0). */
  kneel: number;
  /** Breath meter 0..100 (only drains while holding breath in a hiding spot). */
  breath: number;
  /** The spirit is inspecting the player's hiding spot (within 5 m). */
  inspected: boolean;
  holdingBreath: boolean;
}

export interface GhostRuntime {
  state: GhostState;
  x: number;
  z: number;
  distance: number;
  hasLineOfSight: boolean;
  /** Seconds since the ghost was last within 20 m of the player (pacing guard). */
  timeSinceNear: number;
}

export interface RitualRuntime {
  active: boolean;
  remaining: number;
  duration: number;
  candles: CandleState[];
  paused: boolean;
  threatIndex: number | null;
}

export interface WardRuntime {
  x: number;
  z: number;
  /** seconds left */
  remaining: number;
}

export class GameState {
  readonly events = new Emitter<GameEvents>();

  difficulty: Difficulty = 'story';
  seed = 1594;
  chapter: ChapterId = 1;
  inventory = new Set<ItemId>();
  flags: Flags = defaultFlags();
  manuscripts = new Set<number>();
  /** World pickup ids already taken (offerings, relics, manuscripts, oil jars, coins, incense). */
  collected = new Set<string>();
  torchOil = 100;
  torchLit = true;
  stamina = 100;
  illusionStage = 0;
  coins = 0;
  incense = 0;
  rosary = false;
  amulet = false;
  settings: Settings = { ...DEFAULT_SETTINGS, custom: { ...DEFAULT_SETTINGS.custom } };
  /**
   * Live strengths of every full-screen / near-camera effect (see VisualFx). One stable object,
   * mutated in place by `refreshFx`, so systems can hold a reference to it.
   */
  readonly fx: FxConfig = { ...FX_PRESETS.clean };
  /** Dev FX panel / `?fx=off` overrides, applied on top of the settings (never persisted). */
  fxOverride: Partial<FxConfig> = {};
  stats: RunStats = { playTime: 0, deaths: 0, timesHidden: 0 };
  zodiacDials: [number, number, number] = [0, 0, 0];

  mode: GameMode = 'boot';
  godMode = false;
  debug = false;
  prompt: LocalizedText | null = null;
  /** Who is speaking in the open conversation (drives the monk's talk animation). */
  dialogueSpeaker: Speaker | null = null;
  objective: LocalizedText = { kh: '', en: '' };
  cameraMode: CameraMode = 'fpp';
  mirrorVision = false;
  /** Seconds left of a cursed-coin rush (+speed, relic vision through walls). */
  coinBoost = 0;
  wards: WardRuntime[] = [];

  player: PlayerRuntime = {
    x: SPAWN.x,
    y: 1.65,
    z: SPAWN.z,
    yaw: SPAWN.yaw,
    pitch: 0,
    speed: 0,
    moving: false,
    sprinting: false,
    isHidden: false,
    hideKind: null,
    hidingSpotId: null,
    seenEntering: false,
    kneel: 0,
    breath: 100,
    inspected: false,
    holdingBreath: false,
  };

  ghost: GhostRuntime = {
    state: 'DORMANT',
    x: 0,
    z: -30,
    distance: 999,
    hasLineOfSight: false,
    timeSinceNear: 0,
  };

  /** Weather & ambience runtime (driven by ChapterManager, read by world/engine/audio). */
  weather = { rain: 0, wind: 1, flash: 0 };

  ritual: RitualRuntime = {
    active: false,
    remaining: 180,
    duration: 180,
    candles: ['lit', 'lit', 'lit'],
    paused: false,
    threatIndex: null,
  };

  private checkpoint: SaveData | null = null;

  constructor(private readonly storage: KeyValueStorage | null = null) {}

  // ---- derived -------------------------------------------------------------------------------

  get offerings(): number {
    return OFFERING_IDS.filter((id) => this.inventory.has(id)).length;
  }

  get relics(): number {
    return RELIC_IDS.filter((id) => this.inventory.has(id)).length;
  }

  get tuning(): DifficultyTuning {
    return DIFFICULTY[this.difficulty];
  }

  /** Extra detection radius from cursed coins. */
  get greedAura(): number {
    return greedAura(this.coins);
  }

  /** Mirror vision is available once the mirror is carried and before it is placed on the altar. */
  get mirrorAvailable(): boolean {
    return this.inventory.has('mirror') && !this.flags.altarSolved;
  }

  hasItem(id: ItemId): boolean {
    return this.inventory.has(id);
  }

  setMode(mode: GameMode): void {
    if (mode === this.mode) return;
    const previous = this.mode;
    this.mode = mode;
    this.events.emit('modeChanged', { mode, previous });
  }

  /** Narration hook (no-op voice for now): every spoken or read text id passes through here. */
  speak(id: string): void {
    this.events.emit('speak', { id });
  }

  // ---- mutations -----------------------------------------------------------------------------

  /** Reset to a brand new game (settings are kept; difficulty/seed are chosen by the caller). */
  resetForNewGame(difficulty: Difficulty = this.difficulty, seed: number = this.seed): void {
    this.difficulty = difficulty;
    this.seed = seed;
    this.chapter = 1;
    this.inventory.clear();
    this.flags = defaultFlags();
    this.manuscripts.clear();
    this.collected.clear();
    this.torchOil = 100;
    this.torchLit = true;
    this.stamina = 100;
    this.illusionStage = 0;
    this.coins = 0;
    this.incense = 0;
    this.rosary = false;
    this.amulet = false;
    this.stats = { playTime: 0, deaths: 0, timesHidden: 0 };
    this.zodiacDials = [0, 0, 0];
    this.checkpoint = null;
    this.resetRuntime(SPAWN.x, SPAWN.z, SPAWN.yaw);
  }

  resetRuntime(x: number, z: number, yaw: number): void {
    Object.assign(this.player, {
      x,
      y: 1.65,
      z,
      yaw,
      pitch: 0,
      speed: 0,
      moving: false,
      sprinting: false,
      isHidden: false,
      hideKind: null,
      hidingSpotId: null,
      seenEntering: false,
      kneel: 0,
      breath: 100,
      inspected: false,
      holdingBreath: false,
    });
    this.ghost.state = 'DORMANT';
    this.ghost.distance = 999;
    this.ghost.hasLineOfSight = false;
    this.ghost.timeSinceNear = 0;
    this.ritual.active = false;
    this.ritual.remaining = this.ritual.duration;
    this.ritual.candles = ['lit', 'lit', 'lit'];
    this.ritual.paused = false;
    this.ritual.threatIndex = null;
    this.stamina = 100;
    this.prompt = null;
    this.mirrorVision = false;
    this.coinBoost = 0;
    this.wards = [];
  }

  collectItem(pickupId: string, item: ItemId): void {
    if (this.collected.has(pickupId)) return;
    this.collected.add(pickupId);
    this.inventory.add(item);
    this.events.emit('itemCollected', { item });
  }

  collectManuscript(pickupId: string, id: number): void {
    if (!this.collected.has(pickupId)) {
      this.collected.add(pickupId);
      this.manuscripts.add(id);
      this.events.emit('manuscriptCollected', { id });
    }
  }

  /** Oil jar: +amount (difficulty-tuned), capped at 100. False (and nothing) if the torch is full. */
  collectOil(pickupId: string, amount: number = this.tuning.oilJar): boolean {
    if (this.collected.has(pickupId) || this.torchOil >= 99.5) return false;
    this.collected.add(pickupId);
    this.torchOil = Math.min(100, this.torchOil + amount);
    this.events.emit('oilCollected', { amount });
    return true;
  }

  /** Cursed silver coin: a 5 s rush, but the Greed Aura grows permanently. */
  collectCoin(pickupId: string): boolean {
    if (this.collected.has(pickupId)) return false;
    this.collected.add(pickupId);
    this.coins++;
    this.coinBoost = COIN_BOOST_SECONDS;
    this.events.emit('coinCollected', { total: this.coins });
    return true;
  }

  /** Sacred incense stick (ward fuel). Max 2 carried; false if full. */
  collectIncense(pickupId: string): boolean {
    if (this.collected.has(pickupId) || this.incense >= INCENSE_MAX) return false;
    this.collected.add(pickupId);
    this.incense++;
    this.events.emit('incenseCollected', { total: this.incense });
    return true;
  }

  collectRosary(pickupId: string): void {
    if (this.collected.has(pickupId)) return;
    this.collected.add(pickupId);
    this.rosary = true;
    this.events.emit('rosaryCollected');
  }

  setChapter(chapter: ChapterId): void {
    if (chapter === this.chapter) return;
    const previous = this.chapter;
    this.chapter = chapter;
    this.events.emit('chapterChanged', { chapter, previous });
  }

  toast(text: LocalizedText, tone: 'info' | 'warn' | 'save' = 'info'): void {
    this.events.emit('toast', { text, tone });
  }

  // ---- persistence ---------------------------------------------------------------------------

  snapshot(label: string): SaveData {
    return {
      version: SAVE_VERSION,
      savedAt: Date.now(),
      label,
      difficulty: this.difficulty,
      seed: this.seed,
      chapter: this.chapter,
      inventory: [...this.inventory],
      flags: { ...this.flags },
      manuscripts: [...this.manuscripts].sort((a, b) => a - b),
      collected: [...this.collected],
      torchOil: this.torchOil,
      torchLit: this.torchLit,
      illusionStage: this.illusionStage,
      coins: this.coins,
      incense: this.incense,
      rosary: this.rosary,
      amulet: this.amulet,
      player: { x: this.player.x, z: this.player.z, yaw: this.player.yaw },
      stats: { ...this.stats },
    };
  }

  /**
   * Restore a snapshot. Stats (play time, deaths, times hidden) are NOT rolled back — they are
   * lifetime counters for the run. Everything else returns exactly to the checkpoint.
   */
  applySnapshot(data: SaveData, keepStats = true): void {
    this.difficulty = data.difficulty;
    this.seed = data.seed;
    this.chapter = data.chapter;
    this.inventory = new Set(data.inventory);
    this.flags = { ...data.flags };
    this.manuscripts = new Set(data.manuscripts);
    this.collected = new Set(data.collected);
    this.torchOil = data.torchOil;
    this.torchLit = data.torchLit && data.torchOil > 0;
    this.illusionStage = data.illusionStage;
    this.coins = data.coins;
    this.incense = data.incense;
    this.rosary = data.rosary;
    this.amulet = data.amulet;
    if (!keepStats) this.stats = { ...data.stats };
    this.resetRuntime(data.player.x, data.player.z, data.player.yaw);
  }

  saveCheckpoint(label: string): SaveData {
    const snap = this.snapshot(label);
    this.checkpoint = snap;
    this.writeStorage(SAVE_KEY, JSON.stringify(snap));
    this.events.emit('checkpointSaved', { label });
    return snap;
  }

  /** Persist current stats into the stored checkpoint (deaths/time survive a page reload). */
  persistStats(): void {
    if (!this.checkpoint) return;
    this.checkpoint.stats = { ...this.stats };
    this.writeStorage(SAVE_KEY, JSON.stringify(this.checkpoint));
  }

  hasCheckpoint(): boolean {
    return this.checkpoint !== null;
  }

  /** Reload the in-memory checkpoint. Returns false if there is none. */
  loadCheckpoint(): boolean {
    if (!this.checkpoint) return false;
    this.applySnapshot(this.checkpoint, true);
    return true;
  }

  /** Read the stored save (for "Continue"). */
  readStoredSave(): SaveData | null {
    const raw = this.readStorage(SAVE_KEY);
    if (!raw) return null;
    try {
      return migrateSave(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  hasStoredSave(): boolean {
    return this.readStoredSave() !== null;
  }

  /** Continue from storage: applies the save including stats and makes it the checkpoint. */
  continueFromStorage(): boolean {
    const save = this.readStoredSave();
    if (!save) return false;
    this.applySnapshot(save, false);
    this.checkpoint = save;
    return true;
  }

  clearStoredSave(): void {
    try {
      this.storage?.removeItem(SAVE_KEY);
    } catch {
      /* storage unavailable */
    }
  }

  loadSettings(): void {
    const raw = this.readStorage(SETTINGS_KEY);
    if (!raw) return;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) return;
      const s = { ...DEFAULT_SETTINGS } as Settings;
      for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
        const v = parsed[key];
        if (typeof v === typeof DEFAULT_SETTINGS[key]) (s as unknown as Record<string, unknown>)[key] = v;
      }
      s.fov = Math.max(60, Math.min(100, s.fov));
      if (s.quality !== 'low' && s.quality !== 'medium' && s.quality !== 'high') s.quality = DEFAULT_SETTINGS.quality;
      s.sensitivity = Math.max(0.2, Math.min(3, s.sensitivity));
      if (s.comfort !== 'clean' && s.comfort !== 'cinematic' && s.comfort !== 'custom') s.comfort = DEFAULT_SETTINGS.comfort;
      const custom = defaultCustomFx();
      const stored: unknown = parsed.custom;
      if (isRecord(stored)) {
        for (const k of CUSTOM_KEYS) {
          const v = stored[k];
          if (typeof v === 'number' && Number.isFinite(v)) custom[k] = Math.min(1, Math.max(0, v));
        }
      }
      s.custom = custom;
      this.settings = s;
      this.refreshFx();
    } catch {
      /* corrupted settings: keep defaults */
    }
  }

  saveSettings(): void {
    this.writeStorage(SETTINGS_KEY, JSON.stringify(this.settings));
    this.refreshFx();
    this.events.emit('settingsChanged');
  }

  /** Recompute the live effect strengths from settings + dev overrides. */
  refreshFx(): void {
    Object.assign(this.fx, resolveFx(this.settings, this.fxOverride));
  }

  private readStorage(key: string): string | null {
    try {
      return this.storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private writeStorage(key: string, value: string): void {
    try {
      this.storage?.setItem(key, value);
    } catch {
      /* storage full or unavailable: game continues with in-memory checkpoint */
    }
  }
}
