/**
 * InteractionSystem — centre-screen ray (3.2 m) against registered Interactables (sphere test +
 * line-of-sight against colliders), drives the [E] prompt, dispatches `onInteract`, and owns
 * the hiding-spot enter/exit logic.
 */
import * as THREE from 'three';
import type { GameState } from '../core/GameState';
import { WARD } from '../ai/GhostAI';
import { PROMPTS, STRINGS, type LocalizedText } from '../puzzles/LoreData';
import { PLAYER_FILTER, SIGHT_FILTER, type HidingSpot, type World } from '../world/MapBuilder';
import type { Input } from './PlayerController';

export const INTERACT_RANGE = 3.2;
/** The spirit inspects a hiding spot when she is this close. */
export const INSPECT_RADIUS = 5;
/** Seconds you may stay inspected without holding your breath before you give yourself away. */
export const BREATH_GRACE = 1.2;

export interface BreathState {
  breath: number;
  holding: boolean;
  /** seconds inspected without holding breath */
  unheld: number;
}

/**
 * Pure breath-hold rule (unit-tested). While inspected you must hold Space: holding drains the
 * meter over `seconds`; releasing after holding, running dry, or never holding within the grace
 * window all cause a gasp. When not inspected the meter refills.
 */
export function stepBreath(prev: BreathState, dt: number, inspected: boolean, holdKey: boolean, seconds: number): BreathState & { gasp: boolean } {
  if (!inspected) return { breath: Math.min(100, prev.breath + 40 * dt), holding: false, unheld: 0, gasp: false };
  if (holdKey) {
    const breath = Math.max(0, prev.breath - (100 / seconds) * dt);
    return { breath, holding: true, unheld: 0, gasp: breath <= 0 };
  }
  if (prev.holding) return { breath: prev.breath, holding: false, unheld: 0, gasp: true };
  const unheld = prev.unheld + dt;
  return { breath: prev.breath, holding: false, unheld, gasp: unheld > BREATH_GRACE };
}

export interface Interactable {
  id: string;
  position: THREE.Vector3;
  radius: number;
  readonly prompt: LocalizedText;
  canInteract(state: GameState): boolean;
  onInteract(): void;
}

export class InteractionSystem {
  private world: World | null = null;
  focused: Interactable | null = null;
  private readonly origin = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly offs: (() => void)[] = [];

  constructor(
    private readonly camera: THREE.Camera,
    private readonly state: GameState,
    private readonly input: Input,
  ) {
    this.offs.push(state.events.on('hideRequest', ({ spotId }) => this.enterHide(spotId)));
  }

  setWorld(world: World): void {
    this.world = world;
    this.focused = null;
  }

  update(dt: number, handleInput: boolean): void {
    const s = this.state;
    this.updateWards(dt, handleInput);
    this.updateMirror(handleInput);
    if (s.player.isHidden) {
      this.focused = null;
      s.prompt = PROMPTS.leaveHiding;
      this.updateBreath(dt, handleInput);
      if (handleInput && this.input.consume('KeyE')) this.exitHide();
      return;
    }
    s.player.inspected = false;
    s.player.holdingBreath = false;
    s.player.breath = Math.min(100, s.player.breath + 40 * dt);
    if (s.player.kneel > 0) {
      s.prompt = null;
      return;
    }
    this.focused = this.findFocus();
    s.prompt = this.focused ? this.focused.prompt : null;
    if (handleInput && this.input.consume('KeyE') && this.focused) {
      this.focused.onInteract();
    }
  }

  private findFocus(): Interactable | null {
    const world = this.world;
    if (!world) return null;
    // ray from the player's eye (works in first and third person), along the view direction
    this.origin.set(this.state.player.x, this.state.player.y, this.state.player.z);
    this.camera.getWorldDirection(this.dir);
    let best: Interactable | null = null;
    let bestT = Infinity;
    for (const it of world.interactables) {
      if (!it.canInteract(this.state)) continue;
      this.to.subVectors(it.position, this.origin);
      const dist = this.to.length();
      if (dist > INTERACT_RANGE + it.radius) continue;
      const t = this.to.dot(this.dir);
      if (t < 0) continue;
      const perp2 = this.to.lengthSq() - t * t;
      // a little forgiveness: the closer the object, the wider the cone
      const r = it.radius + Math.max(0, 0.25 - dist * 0.04);
      if (perp2 > r * r) continue;
      if (world.colliders.segmentBlocked(this.origin.x, this.origin.z, it.position.x, it.position.z, 0, SIGHT_FILTER, it.position)) {
        // allow if the only blocker is the object's own footprint (handled by ignoreAt) — otherwise occluded
        continue;
      }
      if (t < bestT) {
        bestT = t;
        best = it;
      }
    }
    return best;
  }

  /** Activate an interactable by id (debug / tests). */
  interactById(id: string): boolean {
    const it = this.world?.interactables.find((i) => i.id === id);
    if (!it || !it.canInteract(this.state)) return false;
    it.onInteract();
    return true;
  }

  /** Sacred Incense Ward [C]: kneel 1.2 s, then a 15 s smoke ring that stuns the spirit. */
  private updateWards(dt: number, handleInput: boolean): void {
    const s = this.state;
    for (const w of s.wards) w.remaining -= dt;
    if (s.wards.some((w) => w.remaining <= 0)) s.wards = s.wards.filter((w) => w.remaining > 0);
    if (s.player.kneel > 0) {
      s.player.kneel -= dt;
      if (s.player.kneel <= 0) {
        s.player.kneel = 0;
        s.incense = Math.max(0, s.incense - 1);
        s.wards.push({ x: s.player.x, z: s.player.z, remaining: WARD.duration });
        s.events.emit('wardPlaced', { x: s.player.x, z: s.player.z });
        s.events.emit('sfx', { name: 'ward' });
        s.toast(STRINGS.wardPlaced, 'save');
        s.speak('ward:placed');
      }
      return;
    }
    if (!handleInput || !this.input.consume('KeyC')) return;
    if (s.player.isHidden) return;
    if (!s.flags.wardUnlocked) s.toast(STRINGS.wardLocked, 'warn');
    else if (s.incense <= 0) s.toast(STRINGS.noIncense, 'warn');
    else {
      s.player.kneel = WARD.kneel;
      s.mirrorVision = false;
    }
  }

  /** Bronze Mirror vision [Q] (hold or toggle per settings). */
  private updateMirror(handleInput: boolean): void {
    const s = this.state;
    const was = s.mirrorVision;
    if (!s.mirrorAvailable || s.player.kneel > 0) s.mirrorVision = false;
    else if (handleInput) {
      if (s.settings.mirrorHold) {
        s.mirrorVision = this.input.down('KeyQ');
        this.input.consume('KeyQ');
      } else if (this.input.consume('KeyQ')) s.mirrorVision = !s.mirrorVision;
    }
    if (was !== s.mirrorVision) {
      s.events.emit('mirrorToggled', { on: s.mirrorVision });
      if (s.mirrorVision) s.events.emit('sfx', { name: 'mirror' });
    }
  }

  /** Breath-holding [Space] while the spirit inspects your hiding spot. */
  private updateBreath(dt: number, handleInput: boolean): void {
    const s = this.state;
    const p = s.player;
    const g = s.ghost;
    const hunting = g.state === 'PATROL' || g.state === 'INVESTIGATE' || g.state === 'CHASE';
    const inspected = hunting && g.distance <= INSPECT_RADIUS;
    const hold = handleInput && this.input.down('Space');
    const wasHolding = p.holdingBreath;
    const next = stepBreath({ breath: p.breath, holding: p.holdingBreath, unheld: this.unheld }, dt, inspected && !s.godMode, hold, s.tuning.breathSeconds);
    p.breath = next.breath;
    p.holdingBreath = next.holding;
    p.inspected = inspected;
    this.unheld = next.unheld;
    if (next.holding && !wasHolding) s.events.emit('sfx', { name: 'breathHold' });
    if (next.gasp) {
      s.events.emit('sfx', { name: 'gasp' });
      s.toast(STRINGS.gasped, 'warn');
      s.events.emit('gasp');
      this.exitHide();
    }
  }

  private unheld = 0;

  enterHide(spotId: string): void {
    const s = this.state;
    const spot = this.world?.hidingSpots.find((h) => h.id === spotId);
    if (!spot || s.player.isHidden) return;
    s.stats.timesHidden++;
    this.unheld = 0;
    s.mirrorVision = false;
    const g = s.ghost;
    const active = g.state !== 'DORMANT' && g.state !== 'ILLUSION';
    // The spirit only knows where you are if it watched you slip in from close by.
    s.player.seenEntering = active && g.hasLineOfSight && g.distance <= 3;
    s.player.isHidden = true;
    s.player.hideKind = spot.kind;
    s.player.hidingSpotId = spot.id;
    s.player.yaw = spot.viewYaw;
    s.player.pitch = 0;
    s.player.x = spot.x;
    s.player.z = spot.z;
    if (s.torchLit) {
      s.torchLit = false;
      s.events.emit('torchChanged', { lit: false, reason: 'hide' });
      s.events.emit('sfx', { name: 'extinguish' });
    }
    s.events.emit('sfx', { name: 'hide' });
    s.events.emit('hideChanged', { hidden: true, kind: spot.kind });
  }

  exitHide(): void {
    const s = this.state;
    if (!s.player.isHidden) return;
    const spot: HidingSpot | undefined = this.world?.hidingSpots.find((h) => h.id === s.player.hidingSpotId);
    s.player.isHidden = false;
    s.player.hideKind = null;
    s.player.hidingSpotId = null;
    s.player.seenEntering = false;
    if (spot && this.world) {
      const p = { x: spot.exitX, z: spot.exitZ };
      this.world.colliders.resolveCircle(p, 0.35, PLAYER_FILTER);
      s.player.x = p.x;
      s.player.z = p.z;
      s.player.yaw = spot.viewYaw;
    }
    s.events.emit('sfx', { name: 'hide' });
    s.events.emit('hideChanged', { hidden: false, kind: null });
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
  }
}
