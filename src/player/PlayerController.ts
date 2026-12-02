/**
 * PlayerController — keyboard/mouse input, WASD + sprint/stamina, circle-vs-AABB sliding
 * collision (radius 0.35) against the world grid, ground-height following, head-bob, footsteps
 * by surface and the hidden-in-a-spot camera.
 */
import * as THREE from 'three';
import { COIN_SPEED_BONUS, type GameState } from '../core/GameState';
import { PLAYER_FILTER, type World } from '../world/MapBuilder';
import { HEAD_BOB_MAX } from '../core/VisualFx';

export const WALK_SPEED = 3.1;
export const SPRINT_SPEED = 5.4;
export const PLAYER_RADIUS = 0.35;
export const EYE_HEIGHT = 1.65;
export const PITCH_LIMIT = (80 * Math.PI) / 180;

// =============================================================================================
// Input
// =============================================================================================

export class Input {
  readonly keys = new Set<string>();
  private readonly pressed = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  locked = false;
  private readonly offs: (() => void)[] = [];

  constructor(private readonly target: HTMLElement) {
    const kd = (e: KeyboardEvent) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
    };
    const ku = (e: KeyboardEvent) => this.keys.delete(e.code);
    const mm = (e: MouseEvent) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    };
    const plc = () => {
      this.locked = document.pointerLockElement === this.target;
    };
    const blur = () => this.keys.clear();
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    document.addEventListener('mousemove', mm);
    document.addEventListener('pointerlockchange', plc);
    window.addEventListener('blur', blur);
    this.offs.push(
      () => window.removeEventListener('keydown', kd),
      () => window.removeEventListener('keyup', ku),
      () => document.removeEventListener('mousemove', mm),
      () => document.removeEventListener('pointerlockchange', plc),
      () => window.removeEventListener('blur', blur),
    );
  }

  /** True once per key press (edge), consumed on read. */
  consume(code: string): boolean {
    if (this.pressed.has(code)) {
      this.pressed.delete(code);
      return true;
    }
    return false;
  }

  down(code: string): boolean {
    return this.keys.has(code);
  }

  requestLock(): void {
    if (document.pointerLockElement === this.target) return;
    try {
      const r = this.target.requestPointerLock() as unknown;
      if (r instanceof Promise) r.catch(() => undefined);
    } catch {
      /* not allowed without a gesture — the UI shows "click to continue" */
    }
  }

  exitLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  endFrame(): void {
    this.pressed.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
  }

  clearAll(): void {
    this.keys.clear();
    this.endFrame();
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
  }
}

// =============================================================================================
// Stamina model (pure, unit-tested)
// =============================================================================================

export const STAMINA = {
  max: 100,
  drainPerSec: 20, // 100 → 0 in 5 s
  regenPerSec: 25,
  regenDelay: 1.2,
  resumeThreshold: 15,
} as const;

export class Stamina {
  value: number = STAMINA.max;
  private idle = 0;
  private sprinting = false;

  /** Advance the model. Returns whether the player is sprinting this frame. */
  update(dt: number, wantsSprint: boolean, moving: boolean): boolean {
    const canStart = this.value > STAMINA.resumeThreshold;
    if (wantsSprint && moving && (this.sprinting ? this.value > 0 : canStart)) {
      this.sprinting = true;
      this.value = Math.max(0, this.value - STAMINA.drainPerSec * dt);
      this.idle = 0;
      if (this.value <= 0) this.sprinting = false;
    } else {
      this.sprinting = false;
      this.idle += dt;
      if (this.idle >= STAMINA.regenDelay) this.value = Math.min(STAMINA.max, this.value + STAMINA.regenPerSec * dt);
    }
    return this.sprinting;
  }

  get isSprinting(): boolean {
    return this.sprinting;
  }

  reset(): void {
    this.value = STAMINA.max;
    this.idle = 0;
    this.sprinting = false;
  }
}

// =============================================================================================
// Player
// =============================================================================================

export class PlayerController {
  readonly stamina = new Stamina();
  private world: World | null = null;
  private readonly pos = { x: 0, z: 0 };
  private eyeY = EYE_HEIGHT;
  private bobPhase = 0;
  private lastStepSign = 1;
  private swayT = 0;
  private shakeLeft = 0;
  private shakeDur = 0.2;
  private fovKick = 0;
  private readonly move = new THREE.Vector2();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly state: GameState,
    private readonly input: Input,
  ) {}

  setWorld(world: World): void {
    this.world = world;
  }

  /** Brief event shake (amulet shatter, grab): 150–300 ms, small, scaled by VisualFx. */
  shake(seconds = 0.22): void {
    this.shakeDur = Math.min(0.3, Math.max(0.15, seconds));
    this.shakeLeft = this.shakeDur;
  }

  teleport(x: number, z: number, yaw?: number): void {
    this.pos.x = x;
    this.pos.z = z;
    const p = this.state.player;
    p.x = x;
    p.z = z;
    if (yaw !== undefined) {
      p.yaw = yaw;
      p.pitch = 0;
    }
    this.eyeY = (this.world?.groundHeight(x, z) ?? 0) + EYE_HEIGHT;
    p.y = this.eyeY;
    this.applyCamera(0);
  }

  syncFromState(): void {
    this.teleport(this.state.player.x, this.state.player.z, this.state.player.yaw);
    this.stamina.reset();
  }

  update(dt: number): void {
    const s = this.state;
    const p = s.player;
    const sens = 0.0022 * s.settings.sensitivity;
    p.yaw -= this.input.mouseDX * sens;
    p.pitch -= this.input.mouseDY * sens;

    if (p.isHidden) {
      const spot = this.world?.hidingSpots.find((h) => h.id === p.hidingSpotId);
      if (spot) {
        // constrained look while hidden
        let dy = p.yaw - spot.viewYaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        p.yaw = spot.viewYaw + Math.max(-0.8, Math.min(0.8, dy));
        p.pitch = Math.max(-0.45, Math.min(0.45, p.pitch));
        this.pos.x = spot.x;
        this.pos.z = spot.z;
        p.x = spot.x;
        p.z = spot.z;
        this.eyeY += ((this.world?.groundHeight(spot.x, spot.z) ?? 0) + spot.eyeY - 0.1 - this.eyeY) * Math.min(1, dt * 6);
      }
      p.moving = false;
      p.sprinting = false;
      p.speed = 0;
      this.stamina.update(dt, false, false);
      s.stamina = this.stamina.value;
      this.applyCamera(dt);
      return;
    }

    p.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, p.pitch));

    // movement input relative to camera yaw
    this.move.set(0, 0);
    if (this.input.down('KeyW') || this.input.down('ArrowUp')) this.move.y += 1;
    if (this.input.down('KeyS') || this.input.down('ArrowDown')) this.move.y -= 1;
    if (this.input.down('KeyD') || this.input.down('ArrowRight')) this.move.x += 1;
    if (this.input.down('KeyA') || this.input.down('ArrowLeft')) this.move.x -= 1;
    const moving = this.move.lengthSq() > 0;
    if (moving) this.move.normalize();
    const wantsSprint = this.input.down('ShiftLeft') || this.input.down('ShiftRight');
    const sprinting = this.stamina.update(dt, wantsSprint && this.move.y > 0, moving);
    s.stamina = this.stamina.value;
    // coin rush +20 %, mirror vision −35 %, no movement while kneeling to plant a ward
    s.coinBoost = Math.max(0, s.coinBoost - dt);
    const kneeling = p.kneel > 0;
    const mult = (s.coinBoost > 0 ? 1 + COIN_SPEED_BONUS : 1) * (s.mirrorVision ? 0.65 : 1) * (kneeling ? 0 : 1);
    const speed = moving ? (sprinting ? SPRINT_SPEED : WALK_SPEED) * mult : 0;
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    // forward = (-sin, -cos), right = (cos, -sin)
    const vx = (-sin * this.move.y + cos * this.move.x) * speed;
    const vz = (-cos * this.move.y - sin * this.move.x) * speed;

    this.pos.x = p.x;
    this.pos.z = p.z;
    if (this.world) {
      this.world.colliders.moveCircle(this.pos, vx * dt, vz * dt, PLAYER_RADIUS, PLAYER_FILTER);
    } else {
      this.pos.x += vx * dt;
      this.pos.z += vz * dt;
    }
    const lim = (this.world?.bounds ?? 45) - 0.5;
    this.pos.x = Math.max(-lim, Math.min(lim, this.pos.x));
    this.pos.z = Math.max(-lim, Math.min(lim, this.pos.z));
    const actualSpeed = dt > 0 ? Math.hypot(this.pos.x - p.x, this.pos.z - p.z) / dt : 0;
    p.x = this.pos.x;
    p.z = this.pos.z;
    p.moving = moving && actualSpeed > 0.3;
    p.sprinting = sprinting && p.moving;
    p.speed = actualSpeed;

    // follow ground height smoothly (steps / platforms)
    const ground = this.world?.groundHeight(p.x, p.z) ?? 0;
    const targetEye = ground + EYE_HEIGHT;
    this.eyeY += (targetEye - this.eyeY) * Math.min(1, dt * 12);

    // head-bob & footsteps
    if (p.moving) {
      this.bobPhase += dt * actualSpeed * 2.1;
      const sign = Math.sin(this.bobPhase) >= 0 ? 1 : -1;
      if (sign !== this.lastStepSign) {
        this.lastStepSign = sign;
        s.events.emit('footstep', { surface: this.world?.surfaceAt(p.x, p.z) ?? 'mud', sprint: p.sprinting });
      }
    } else {
      this.bobPhase *= 0.9;
    }
    this.applyCamera(dt);
  }

  private applyCamera(dt: number): void {
    const p = this.state.player;
    const fx = this.state.fx; // "Reduce motion" already zeroes headBob / shake / fovKick there
    this.swayT += dt;
    // head-bob: at most 2 cm, one dip per footstep; no sway of the horizon, never any roll
    const bobAmp = Math.min(1, p.speed / SPRINT_SPEED) * HEAD_BOB_MAX * fx.headBob * (p.sprinting ? 1 : 0.8);
    const bobY = Math.abs(Math.sin(this.bobPhase)) * bobAmp;
    const bobX = Math.cos(this.bobPhase) * bobAmp * 0.5;
    const breathe = Math.sin(this.swayT * 0.9) * 0.003 * fx.headBob;
    p.y = this.eyeY;
    this.camera.position.set(p.x + Math.cos(p.yaw) * bobX, this.eyeY + bobY + breathe, p.z - Math.sin(p.yaw) * bobX);
    // event shake: a short decaying wobble
    let shakeP = 0;
    let shakeY = 0;
    if (this.shakeLeft > 0) {
      this.shakeLeft = Math.max(0, this.shakeLeft - dt);
      const k = (this.shakeLeft / this.shakeDur) * 0.012 * fx.shake;
      shakeP = Math.sin(this.swayT * 55) * k;
      shakeY = Math.cos(this.swayT * 47) * k;
    }
    this.camera.rotation.set(p.pitch + shakeP, p.yaw + shakeY, 0, 'YXZ');
    // sprint FOV kick (0 in Clean): eased in/out over ~0.3 s
    this.fovKick += ((p.sprinting ? fx.fovKick : 0) - this.fovKick) * Math.min(1, dt * 10);
    const fov = this.state.settings.fov + this.fovKick;
    if (Math.abs(this.camera.fov - fov) > 0.02) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }
}
