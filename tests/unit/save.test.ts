import { describe, expect, it } from 'vitest';
import { GameState, SAVE_KEY, SAVE_VERSION, migrateSave, type KeyValueStorage } from '../../src/core/GameState';
import { monkTopic } from '../../src/ai/OldMonk';

class MemoryStorage implements KeyValueStorage {
  readonly map = new Map<string, string>();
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

describe('save / load', () => {
  it('round-trips every persisted field through storage', () => {
    const store = new MemoryStorage();
    const a = new GameState(store);
    a.resetForNewGame('nightmare', 777);
    a.setChapter(2);
    a.collectItem('relic_water', 'holyWater');
    a.collectManuscript('ms3', 3);
    a.collectCoin('coin1');
    a.collectIncense('inc1a');
    a.collectRosary('rosary');
    a.flags.talkedToMonk = true;
    a.torchOil = 42;
    a.player.x = -12.5;
    a.player.z = 4.25;
    a.stats.timesHidden = 3;
    const snap = a.saveCheckpoint('test');
    expect(snap.version).toBe(SAVE_VERSION);

    const b = new GameState(store);
    expect(b.continueFromStorage()).toBe(true);
    expect(b.snapshot('test')).toEqual({ ...snap, savedAt: expect.any(Number) as number });
    expect(b.difficulty).toBe('nightmare');
    expect(b.seed).toBe(777);
    expect(b.hasItem('holyWater')).toBe(true);
    expect(b.coins).toBe(1);
    expect(b.greedAura).toBe(1);
    expect(b.rosary).toBe(true);
  });

  it('checkpoint reload restores state but keeps run stats', () => {
    const s = new GameState(null);
    s.resetForNewGame('story', 1);
    s.saveCheckpoint('start');
    s.collectCoin('c1');
    s.torchOil = 5;
    s.stats.deaths = 2;
    expect(s.loadCheckpoint()).toBe(true);
    expect(s.coins).toBe(0);
    expect(s.torchOil).toBe(100);
    expect(s.stats.deaths).toBe(2);
  });

  it('migrates v1 saves', () => {
    const v1 = { version: 1, chapter: 2, inventory: ['incense', 'bogus'], flags: { sealBroken: true }, manuscripts: [1, 2], collected: ['a'], oil: 60, player: { x: 1, z: 2, yaw: 0.5 } };
    const m = migrateSave(v1)!;
    expect(m.version).toBe(3);
    expect(m.chapter).toBe(2);
    expect(m.torchOil).toBe(60);
    expect(m.inventory).toEqual(['incense']);
    expect(m.flags.sealBroken).toBe(true);
    expect(m.flags.wardUnlocked).toBe(true);
    expect(m).toMatchObject({ coins: 0, incense: 0, rosary: false, amulet: false, difficulty: 'story' });
  });

  it('migrates v2 saves (ward unlocked if the monk was met)', () => {
    const v2 = { version: 2, chapter: 1, inventory: [], flags: { talkedToMonk: true }, manuscripts: [], collected: [], torchOil: 80, torchLit: true, player: { x: 0, z: 38, yaw: 0 }, stats: { playTime: 10, deaths: 1, timesHidden: 0 } };
    const m = migrateSave(v2)!;
    expect(m.flags.wardUnlocked).toBe(true);
    expect(m.stats.deaths).toBe(1);
    expect(m.difficulty).toBe('story');
  });

  it('sanitises hostile or broken data', () => {
    expect(migrateSave(null)).toBeNull();
    expect(migrateSave({ version: 99 })).toBeNull();
    expect(migrateSave('x')).toBeNull();
    const m = migrateSave({ version: 3, chapter: 7, torchOil: 500, incense: 9, coins: -3, player: 'nope' })!;
    expect(m.chapter).toBe(1);
    expect(m.torchOil).toBe(100);
    expect(m.incense).toBe(2);
    expect(m.coins).toBe(0);
    expect(m.player).toEqual({ x: 0, z: 38, yaw: 0 });
  });

  it('corrupt JSON in storage is ignored', () => {
    const store = new MemoryStorage();
    store.setItem(SAVE_KEY, '{not json');
    expect(new GameState(store).hasStoredSave()).toBe(false);
  });
});

describe('pickups', () => {
  it('incense is capped at 2, coins stack and boost', () => {
    const s = new GameState(null);
    s.resetForNewGame('story', 1);
    expect(s.collectIncense('i1')).toBe(true);
    expect(s.collectIncense('i2')).toBe(true);
    expect(s.collectIncense('i3')).toBe(false);
    expect(s.collectCoin('c1')).toBe(true);
    expect(s.collectCoin('c1')).toBe(false);
    expect(s.coinBoost).toBe(5);
  });

  it('oil jar amount depends on difficulty, refused when full', () => {
    const s = new GameState(null);
    s.resetForNewGame('nightmare', 1);
    expect(s.collectOil('o1')).toBe(false);
    s.torchOil = 50;
    expect(s.collectOil('o1')).toBe(true);
    expect(s.torchOil).toBe(75);
  });
});

describe('old monk conversations', () => {
  it('first → rosary (when carried) → blessing; repeat otherwise', () => {
    const s = new GameState(null);
    s.resetForNewGame('story', 1);
    expect(monkTopic(s)).toBe('first');
    s.flags.talkedToMonk = true;
    expect(monkTopic(s)).toBe('repeat');
    s.rosary = true;
    expect(monkTopic(s)).toBe('rosary');
    s.flags.ritualStarted = true;
    expect(monkTopic(s)).toBe('repeat'); // too late once the ritual began
    s.flags.ritualStarted = false;
    s.rosary = false;
    s.flags.rosaryReturned = true;
    expect(monkTopic(s)).toBe('blessing');
  });
});
