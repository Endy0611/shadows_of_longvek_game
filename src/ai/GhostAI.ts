/**
 * GhostAI — the vengeful spirit of Longvek.
 *  - Procedural model: tattered sampot & shawl (CPU vertex-displaced cloth), pale face, glowing
 *    cyan-white eyes (emissive + small light), long hair strands, trailing wisps.
 *  - Explicit FSM with a transition table (unit-tested): DORMANT, ILLUSION, PATROL,
 *    INVESTIGATE, CHASE, ALTAR_ATTACK.
 *  - Navigation: auto-connected waypoint graph + A*, direct steering when the path is clear,
 *    circle-vs-AABB sliding and a stuck detector (< 0.3 m in 2 s → new waypoint).
 */
import * as THREE from 'three';
import type { GameState } from '../core/GameState';
import { LAYOUT, SIGHT_FILTER, inRect, type ColliderFilter, type World } from '../world/MapBuilder';
import { SHADOW_LAYER } from '../core/GameEngine';
import { mergeGeometries } from '../world/KhmerPropFactory';
import { getSprite, getSurface } from '../world/TextureFactory';

export const GhostState = {
  DORMANT: 'DORMANT',
  ILLUSION: 'ILLUSION',
  PATROL: 'PATROL',
  INVESTIGATE: 'INVESTIGATE',
  CHASE: 'CHASE',
  ALTAR_ATTACK: 'ALTAR_ATTACK',
  STUNNED: 'STUNNED',
} as const;
export type GhostState = (typeof GhostState)[keyof typeof GhostState];

/** Allowed transitions. Anything else is rejected by `canTransition`. */
export const GHOST_TRANSITIONS: Readonly<Record<GhostState, readonly GhostState[]>> = {
  DORMANT: ['ILLUSION', 'PATROL'],
  ILLUSION: ['DORMANT', 'PATROL'],
  PATROL: ['INVESTIGATE', 'CHASE', 'ALTAR_ATTACK', 'STUNNED', 'DORMANT'],
  INVESTIGATE: ['PATROL', 'CHASE', 'ALTAR_ATTACK', 'STUNNED', 'DORMANT'],
  CHASE: ['INVESTIGATE', 'ALTAR_ATTACK', 'STUNNED', 'DORMANT'],
  ALTAR_ATTACK: ['PATROL', 'STUNNED', 'DORMANT'],
  STUNNED: ['PATROL', 'INVESTIGATE', 'DORMANT'],
};

/** Animation clip name driven by the FSM (for the rig and for debugging). */
export type GhostAnimation = 'Float_Idle' | 'Stalk_Walk' | 'Frantic_Chase' | 'Blow_Candle' | 'Stunned_Recoil';

export function animationFor(state: GhostState, nearCandle: boolean): GhostAnimation {
  switch (state) {
    case 'CHASE':
      return 'Frantic_Chase';
    case 'PATROL':
    case 'INVESTIGATE':
      return 'Stalk_Walk';
    case 'ALTAR_ATTACK':
      return nearCandle ? 'Blow_Candle' : 'Stalk_Walk';
    case 'STUNNED':
      return 'Stunned_Recoil';
    default:
      return 'Float_Idle';
  }
}

/** Sacred incense ward tuning. */
export const WARD = { radius: 2.5, duration: 15, stun: 4, immunity: 12, kneel: 1.2 } as const;

/** A ward stuns her only if she is inside its smoke ring and not still immune. */
export function wardStuns(insideWard: boolean, immunityLeft: number): boolean {
  return insideWard && immunityLeft <= 0;
}

export function insideAnyWard(x: number, z: number, wards: readonly { x: number; z: number; remaining: number }[]): boolean {
  return wards.some((w) => w.remaining > 0 && Math.hypot(w.x - x, w.z - z) <= WARD.radius);
}

/** What a fatal grab does: nothing in god mode, consume the Katha amulet if held, else death. */
export function resolveCatch(godMode: boolean, amulet: boolean): 'god' | 'amulet' | 'death' {
  if (godMode) return 'god';
  return amulet ? 'amulet' : 'death';
}

export function canTransition(from: GhostState, to: GhostState): boolean {
  return from === to || GHOST_TRANSITIONS[from].includes(to);
}

export const GHOST = {
  speed: { DORMANT: 0, ILLUSION: 0, PATROL: 1.8, INVESTIGATE: 2.6, CHASE: 4.4, ALTAR_ATTACK: 4.2, STUNNED: 0 } as Record<GhostState, number>,
  radius: 0.35,
  catchDistance: 1.35,
  closeSense: 2.8,
  loseTargetAfter: 3.0,
  investigateTime: 5.0,
  hiddenSearchTime: 6.0,
  amuletRelocate: 20,
  amuletGrace: 6,
  graceAfterRespawn: 4.0,
  pacingNearRadius: 20,
  pacingBiasAfter: 90,
  illusionLife: 4.0,
  illusionVanishDist: 8.0,
} as const;

/**
 * Detection radius = (torch ? 14 : 2.8) + (sprinting ? 3 : 0) + greedAura, scaled by the difficulty
 * stealth multiplier (Story is more forgiving).
 */
export function detectionRadius(torchOn: boolean, sprinting: boolean, greedAura = 0, multiplier = 1): number {
  return ((torchOn ? 14 : 2.8) + (sprinting ? 3 : 0) + greedAura) * multiplier;
}

export interface DetectionInput {
  distance: number;
  torchOn: boolean;
  sprinting: boolean;
  lineOfSight: boolean;
  hidden: boolean;
  seenEntering: boolean;
  greedAura?: number;
  multiplier?: number;
}

/** Pure detection rule (unit-tested). */
export function canDetect(i: DetectionInput): boolean {
  if (i.hidden && !i.seenEntering) return false;
  if (i.distance > detectionRadius(i.torchOn, i.sprinting, i.greedAura ?? 0, i.multiplier ?? 1)) return false;
  return i.distance <= GHOST.closeSense || i.lineOfSight;
}

interface ClothPiece {
  geo: THREE.BufferGeometry;
  base: Float32Array;
  weight: Float32Array;
  phase: Float32Array;
}

export interface SoakReport {
  seconds: number;
  wallViolations: number;
  stuckEvents: number;
  maxStuckSeconds: number;
  distanceTravelled: number;
  states: Record<string, number>;
}

export class GhostAI {
  readonly group = new THREE.Group();
  private world: World | null = null;
  private fsm: GhostState = GhostState.DORMANT;
  private readonly pos = { x: 0, z: -30 };
  private heading = 0;
  private stateTime = 0;
  private time = 0;
  private visibility = 0;
  private grace = 0;
  private lastSeenTime = 0;
  private readonly lastKnown = { x: 0, z: 0 };
  private readonly goal = { x: 0, z: 0 };
  private path: number[] = [];
  private repathTimer = 0;
  private stuckTimer = 0;
  private readonly stuckRef = { x: 0, z: 0 };
  private investigateTimer = 0;
  private hiddenSearch = false;
  private stunTimer = 0;
  private wardImmunity = 0;
  private recoil = 0;
  private altarCandle = -1;
  private detectTimer = 0;
  private losCached = false;
  private rng: () => number;
  private readonly offs: (() => void)[] = [];
  private readonly disposables: { dispose(): void }[] = [];
  private readonly cloth: ClothPiece[] = [];
  private readonly arms: THREE.Object3D[] = [];
  private readonly elbows: THREE.Object3D[] = [];
  private readonly solidMats: THREE.MeshStandardMaterial[] = [];
  private voidMat: THREE.MeshBasicMaterial | null = null;
  private mouth: THREE.Mesh | null = null;
  private readonly rimUniform = { value: 0 };
  private readonly rimColorUniform = { value: new THREE.Color(0x66cfe6) };
  private headGroup: THREE.Group | null = null;
  private revealT = 0;
  private revealCooldown = 0;
  private readonly petalPos = new Float32Array(14 * 3);
  private petals: THREE.Points | null = null;
  private readonly eyeLight: THREE.PointLight;
  private readonly eyeMats: THREE.MeshBasicMaterial[] = [];
  private readonly bodyMats: THREE.MeshStandardMaterial[] = [];
  private readonly rim: THREE.Sprite;
  private readonly wisps: THREE.Points;
  private readonly wispPos = new Float32Array(24 * 3);
  private wispTimer = 0;
  private wispCursor = 0;
  // A* scratch
  private gScore = new Float32Array(0);
  private fScore = new Float32Array(0);
  private came = new Int32Array(0);
  private closed = new Uint8Array(0);
  private readonly open: number[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    private readonly state: GameState,
    seed = 1594,
  ) {
    let a = seed >>> 0;
    this.rng = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    this.eyeLight = new THREE.PointLight(0x9ff4ff, 0, 4.5, 2);
    this.rim = new THREE.Sprite(
      this.track(new THREE.SpriteMaterial({ map: getSprite('soft'), color: 0x6ac8e0, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false })),
    );
    const wg = this.track(new THREE.BufferGeometry());
    wg.setAttribute('position', new THREE.BufferAttribute(this.wispPos, 3));
    this.wisps = new THREE.Points(
      wg,
      this.track(new THREE.PointsMaterial({ map: getSprite('soft'), color: 0x8adfe8, size: 0.9, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending })),
    );
    this.wisps.frustumCulled = false;
    this.buildModel();
    this.group.visible = false;
    scene.add(this.group);
    scene.add(this.wisps);

    this.offs.push(
      state.events.on('chapterChanged', ({ chapter, previous }) => {
        if (chapter >= 2 && previous === 1) this.awaken();
      }),
      state.events.on('illusion', ({ x, z }) => this.showIllusion(x, z)),
      state.events.on('altarAttack', ({ index }) => this.beginAltarAttack(index)),
      state.events.on('candleChanged', ({ index, state: cs }) => {
        if (cs === 'out' && this.fsm === GhostState.ALTAR_ATTACK && index === this.altarCandle) this.retreatFromAltar();
      }),
      state.events.on('ritualCompleted', () => this.setState(GhostState.DORMANT, true)),
      state.events.on('noise', ({ x, z }) => this.hearNoise(x, z)),
      // a gasp from a hiding spot: she heard you
      state.events.on('gasp', () => {
        if (!this.isHunting()) return;
        this.hiddenSearch = false;
        this.lastKnown.x = state.player.x;
        this.lastKnown.z = state.player.z;
        this.lastSeenTime = this.time;
        this.setState(GhostState.CHASE, true);
      }),
      state.events.on('hideChanged', ({ hidden }) => {
        if (hidden && state.player.seenEntering && this.isHunting()) {
          this.hiddenSearch = true;
          this.lastKnown.x = state.player.x;
          this.lastKnown.z = state.player.z;
          this.setState(GhostState.INVESTIGATE, true);
          this.investigateTimer = GHOST.hiddenSearchTime;
          state.events.emit('sfx', { name: 'whisper' });
        }
        if (!hidden) this.hiddenSearch = false;
      }),
    );
  }

  // =============================================================================================
  // Model
  // =============================================================================================

  private track<T extends { dispose(): void }>(d: T): T {
    this.disposables.push(d);
    return d;
  }

  private makeCloth(geo: THREE.BufferGeometry, weightFn: (x: number, y: number, z: number) => number): THREE.BufferGeometry {
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    const base = new Float32Array(p.array as ArrayLike<number>);
    const weight = new Float32Array(p.count);
    const phase = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      weight[i] = weightFn(p.getX(i), p.getY(i), p.getZ(i));
      phase[i] = this.rng() * Math.PI * 2;
    }
    this.cloth.push({ geo, base, weight, phase });
    return geo;
  }

  /** Cold fresnel rim so her silhouette reads against the fog even where no light reaches. */
  private addRim<T extends THREE.MeshStandardMaterial>(mat: T, strength: number): T {
    const rimUniform = this.rimUniform;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.rimColor = this.rimColorUniform;
      shader.uniforms.rimStrength = rimUniform;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 rimColor;\nuniform float rimStrength;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          float ghostRim = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.4);
          totalEmissiveRadiance += rimColor * ghostRim * rimStrength * ${strength.toFixed(2)};`,
        );
    };
    mat.customProgramCacheKey = () => `ghostRim${strength.toFixed(2)}`;
    return mat;
  }

  private buildModel(): void {
    const sampotMaps = getSurface('sampot');
    const clothMaps = getSurface('cloth');
    const sampotMat = this.addRim(
      this.track(
        new THREE.MeshStandardMaterial({ map: sampotMaps.map, bumpMap: sampotMaps.bumpMap, bumpScale: 0.6, color: 0xb8a8c0, roughness: 0.9, side: THREE.DoubleSide, transparent: true, opacity: 0.94 }),
      ),
      0.55,
    );
    const shawlMat = this.addRim(
      this.track(new THREE.MeshStandardMaterial({ bumpMap: clothMaps.bumpMap, bumpScale: 0.5, color: 0x7c2630, roughness: 0.9, side: THREE.DoubleSide, transparent: true, opacity: 0.9, emissive: 0x120406 })),
      0.5,
    );
    const skinMat = this.addRim(this.track(new THREE.MeshStandardMaterial({ color: 0xd2ccc8, roughness: 0.55, emissive: 0x141c22, emissiveIntensity: 0.7, transparent: true })), 0.9);
    const hairMat = this.addRim(this.track(new THREE.MeshStandardMaterial({ color: 0x060608, roughness: 0.6, side: THREE.DoubleSide, transparent: true })), 0.35);
    const goldMat = this.track(new THREE.MeshStandardMaterial({ color: 0x8c6c2c, roughness: 0.5, metalness: 0.5, emissive: 0x1a1204, transparent: true }));
    const voidMat = this.track(new THREE.MeshBasicMaterial({ color: 0x010102, transparent: true }));
    for (const m of [sampotMat, shawlMat, hairMat]) m.forceSinglePass = true;
    this.bodyMats.push(sampotMat, shawlMat);
    this.solidMats.push(skinMat, hairMat, goldMat);
    this.voidMat = voidMat;
    const tmp = new THREE.Object3D();
    const bake = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry => {
      tmp.position.set(x, y, z);
      tmp.rotation.set(rx, ry, rz, 'YXZ');
      tmp.scale.set(sx, sy, sz);
      tmp.updateMatrix();
      return g.applyMatrix4(tmp.matrix);
    };

    // ---- sampot: long tattered skirt + hanging rags + front pleat (ONE cloth mesh) ----
    const skirt = new THREE.CylinderGeometry(0.2, 0.47, 1.12, 26, 14, true);
    skirt.translate(0, 0.6, 0);
    {
      const p = skirt.getAttribute('position') as THREE.BufferAttribute;
      const uv = skirt.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        const a = Math.atan2(p.getZ(i), p.getX(i));
        // soft vertical folds, deeper toward the hem
        const fold = 1 + Math.sin(a * 9) * 0.05 * (1.2 - y);
        p.setX(i, p.getX(i) * fold);
        p.setZ(i, p.getZ(i) * fold * 0.82);
        // ragged hem: long torn points
        if (y < 0.13) p.setY(i, y - Math.max(0, Math.sin(a * 7 + 1.3)) * 0.22 - this.rng() * 0.12);
        uv.setXY(i, uv.getX(i) * 3, uv.getY(i) * 1.6);
      }
    }
    const clothParts: THREE.BufferGeometry[] = [skirt];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + this.rng() * 0.4;
      const len = 0.35 + this.rng() * 0.45;
      const rag = new THREE.PlaneGeometry(0.07 + this.rng() * 0.07, len, 1, 5);
      rag.translate(0, -len / 2, 0);
      clothParts.push(bake(rag, Math.cos(a) * 0.4, 0.22, Math.sin(a) * 0.33, 0, -a + Math.PI / 2, 0));
    }
    const pleat = new THREE.PlaneGeometry(0.16, 0.85, 2, 8);
    pleat.translate(0, -0.42, 0);
    clothParts.push(bake(pleat, 0, 1.12, 0.2, -0.12, 0, 0));
    const skirtGeo = this.track(mergeGeometries(clothParts));
    this.makeCloth(skirtGeo, (_x, y) => Math.max(0, 1.12 - y) * 0.13 + (y < 0.2 ? 0.05 : 0));
    const skirtMesh = new THREE.Mesh(skirtGeo, sampotMat);

    // ---- body (skin): torso, neck, head, jaw merged ----
    const torsoProfile = [
      [0.0, 1.06],
      [0.17, 1.06],
      [0.158, 1.2],
      [0.175, 1.34],
      [0.192, 1.45],
      [0.2, 1.53],
      [0.15, 1.6],
      [0.058, 1.64],
      [0.05, 1.76],
      [0.0, 1.76],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const torso = bake(new THREE.LatheGeometry(torsoProfile, 16), 0, 0, 0, 0, 0, 0, 1, 1, 0.66);
    const head = bake(new THREE.SphereGeometry(0.116, 18, 14), 0, 1.865, 0.012, 0.18, 0, 0, 0.88, 1.12, 0.95);
    const jaw = bake(new THREE.SphereGeometry(0.078, 14, 10), 0, 1.79, 0.036, 0.1, 0, 0, 0.84, 1.08, 0.86);
    const cheekL = bake(new THREE.SphereGeometry(0.03, 8, 6), 0.055, 1.835, 0.078, 0, 0, 0, 1, 0.8, 0.6);
    const cheekR = bake(new THREE.SphereGeometry(0.03, 8, 6), -0.055, 1.835, 0.078, 0, 0, 0, 1, 0.8, 0.6);
    const nose = bake(new THREE.ConeGeometry(0.014, 0.05, 6), 0, 1.84, 0.112, 0.5, 0, 0);
    const body = new THREE.Mesh(this.track(mergeGeometries([torso])), skinMat);
    const headMesh = new THREE.Mesh(this.track(mergeGeometries([head, jaw, cheekL, cheekR, nose])), skinMat);
    const eyeGlows: THREE.Sprite[] = [];

    // ---- sbai: chest wrap + long tail down the back (ONE cloth mesh) ----
    const wrap = new THREE.CylinderGeometry(0.2, 0.163, 0.29, 22, 3, true);
    const sash = new THREE.CylinderGeometry(0.045, 0.045, 0.62, 6, 4, true);
    const tail = new THREE.PlaneGeometry(0.3, 1.5, 4, 14);
    tail.translate(0, -0.75, 0);
    const shawlGeo = this.track(
      mergeGeometries([
        bake(wrap, 0, 1.335, 0, 0, 0, 0, 1.0, 1, 0.675),
        bake(sash, 0.02, 1.47, 0.03, 0.1, 0, 0.82, 1, 1, 1.6),
        bake(tail, 0.13, 1.6, -0.15, 0.2, 0.15, 0.1),
      ]),
    );
    this.makeCloth(shawlGeo, (_x, y, z) => (z < -0.13 ? Math.max(0, 1.58 - y) * 0.17 : 0));
    const shawl = new THREE.Mesh(shawlGeo, shawlMat);

    // ---- tarnished Khmer collar & waist band ----
    const collarProfile = [
      [0.062, 1.675],
      [0.135, 1.615],
      [0.15, 1.585],
      [0.07, 1.64],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const collar = bake(new THREE.LatheGeometry(collarProfile, 20), 0, 0, 0, 0, 0, 0, 1, 1, 0.72);
    const belt = bake(new THREE.TorusGeometry(0.178, 0.018, 6, 22), 0, 1.115, 0, Math.PI / 2, 0, 0, 1, 0.68, 1);
    const clasp = bake(new THREE.SphereGeometry(0.035, 8, 6), 0, 1.115, 0.125, 0, 0, 0, 1, 1, 0.5);
    const jewelry = new THREE.Mesh(this.track(mergeGeometries([collar, belt, clasp])), goldMat);

    // ---- face voids: hollow sockets, tear streaks; the mouth is separate (it opens) ----
    const voids: THREE.BufferGeometry[] = [];
    for (const sx of [-1, 1]) {
      voids.push(bake(new THREE.SphereGeometry(0.03, 10, 8), sx * 0.04, 1.868, 0.092, 0, 0, 0, 1, 0.82, 0.5));
      voids.push(bake(new THREE.PlaneGeometry(0.012, 0.085), sx * 0.043, 1.812, 0.104, -0.12, 0, sx * 0.05));
    }
    const faceVoid = new THREE.Mesh(this.track(mergeGeometries(voids)), voidMat);
    const mouth = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.03, 10, 8)), voidMat);
    mouth.position.set(0, 1.772, 0.098);
    mouth.scale.set(0.9, 0.25, 0.4);
    this.mouth = mouth;

    // ---- eyes: pinpoints of cold light deep inside the sockets ----
    const eyeMat = this.track(new THREE.MeshBasicMaterial({ color: 0xc8fcff, fog: false }));
    this.eyeMats.push(eyeMat);
    const eyes = new THREE.Mesh(
      this.track(mergeGeometries([bake(new THREE.SphereGeometry(0.011, 8, 6), 0.04, 1.868, 0.105), bake(new THREE.SphereGeometry(0.011, 8, 6), -0.04, 1.868, 0.105)])),
      eyeMat,
    );
    for (const sx of [-1, 1]) {
      const glow = new THREE.Sprite(
        this.track(new THREE.SpriteMaterial({ map: getSprite('soft'), color: 0x9ff4ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })),
      );
      glow.scale.setScalar(0.1);
      glow.position.set(sx * 0.04, 1.868, 0.112);
      eyeGlows.push(glow);
    }
    this.eyeLight.position.set(0, 1.8, 0.75);
    this.group.add(this.eyeLight);

    // ---- arms: shoulder + elbow joints, long splayed fingers ----
    for (const sx of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(sx * 0.2, 1.52, 0);
      shoulder.rotation.z = sx * 0.1;
      const upperGeo = new THREE.CylinderGeometry(0.036, 0.03, 0.31, 8);
      upperGeo.translate(0, -0.155, 0);
      const cap = bake(new THREE.SphereGeometry(0.042, 8, 6), 0, 0, 0);
      const upper = new THREE.Mesh(this.track(mergeGeometries([upperGeo, cap])), skinMat);
      const elbow = new THREE.Group();
      elbow.position.set(0, -0.31, 0);
      const foreParts: THREE.BufferGeometry[] = [];
      const fore = new THREE.CylinderGeometry(0.029, 0.02, 0.3, 8);
      fore.translate(0, -0.15, 0);
      foreParts.push(fore);
      foreParts.push(bake(new THREE.SphereGeometry(0.03, 8, 6), 0, -0.335, 0, 0, 0, 0, 0.82, 1.35, 0.4));
      for (let f = 0; f < 5; f++) {
        const thumb = f === 4;
        const fx = thumb ? sx * -0.034 : (f - 1.5) * 0.014;
        const len = thumb ? 0.07 : 0.115 + (f === 1 || f === 2 ? 0.02 : 0);
        const finger = new THREE.ConeGeometry(0.0075, len, 5);
        finger.translate(0, -len / 2, 0);
        foreParts.push(bake(finger, fx, thumb ? -0.31 : -0.37, 0, 0.35 + this.rng() * 0.25, 0, thumb ? sx * -0.9 : (f - 1.5) * 0.16));
      }
      const forearm = new THREE.Mesh(this.track(mergeGeometries(foreParts)), skinMat);
      elbow.add(forearm);
      shoulder.add(upper, elbow);
      this.arms.push(shoulder);
      this.elbows.push(elbow);
      this.group.add(shoulder);
    }

    // ---- hair: 30 long strands (back, sides, and a veil across the face) + scalp, ONE cloth mesh ----
    const strands: THREE.BufferGeometry[] = [];
    const frontAngles = [-0.62, -0.5, 0.2, 0.55, 0.68];
    for (let i = 0; i < 31; i++) {
      const front = i < frontAngles.length;
      // side curtains frame the face; one thin wisp falls across it
      const a = front ? (frontAngles[i] ?? 0) : Math.PI + (i - 18) * 0.2;
      const len = front ? (i === 2 ? 0.34 : 0.7 + this.rng() * 0.3) : 1.0 + this.rng() * 0.6;
      const g = new THREE.PlaneGeometry(front ? (i === 2 ? 0.018 : 0.045) : 0.05 + this.rng() * 0.05, len, 1, 7);
      g.translate(0, -len / 2, 0);
      const r = 0.1 + (front ? 0.008 : this.rng() * 0.02);
      strands.push(bake(g, Math.sin(a) * r, 1.965, Math.cos(a) * r + 0.012, front ? -0.06 : 0.1, a, (this.rng() - 0.5) * 0.12));
    }
    strands.push(bake(new THREE.SphereGeometry(0.12, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.58), 0, 1.9, 0.004, -0.22, 0, 0, 0.9, 1.05, 1));
    const hairGeo = this.track(mergeGeometries(strands));
    this.makeCloth(hairGeo, (_x, y) => Math.max(0, 1.84 - y) * 0.085);
    const hair = new THREE.Mesh(hairGeo, hairMat);

    this.rim.scale.set(1.7, 2.8, 1);
    this.rim.position.y = 1.05;
    // the whole head hangs from a neck pivot so it can tilt at an unnatural angle
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.72, 0.01);
    for (const o of [headMesh, faceVoid, mouth, eyes, hair, ...eyeGlows]) {
      o.position.y -= 1.72;
      o.position.z -= 0.01;
      headGroup.add(o);
    }
    this.headGroup = headGroup;
    // bare, pale feet hovering under the torn hem, toes pointing down
    const feet = new THREE.Mesh(
      this.track(
        mergeGeometries([
          bake(new THREE.SphereGeometry(0.045, 10, 8), 0.075, -0.06, 0.03, 0.95, 0, 0, 0.75, 0.6, 1.9),
          bake(new THREE.SphereGeometry(0.045, 10, 8), -0.07, -0.02, 0.0, 0.8, 0, 0, 0.75, 0.6, 1.9),
        ]),
      ),
      skinMat,
    );
    // pale petals drifting down from her
    const pg = this.track(new THREE.BufferGeometry());
    pg.setAttribute('position', new THREE.BufferAttribute(this.petalPos, 3));
    this.petals = new THREE.Points(
      pg,
      this.track(new THREE.PointsMaterial({ map: getSprite('petal'), size: 0.09, transparent: true, opacity: 0.8, depthWrite: false, sizeAttenuation: true, color: 0xf4ece0 })),
    );
    this.petals.frustumCulled = false;
    for (let i = 0; i < 14; i++) this.petalPos.set([0, -100, 0], i * 3);
    this.scene.add(this.petals);
    this.group.add(skirtMesh, body, shawl, jewelry, headGroup, feet, this.rim);
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.receiveShadow = false;
    });
    // only the main silhouette casts a torch shadow
    for (const m of [skirtMesh, body, hair]) {
      m.castShadow = true;
      m.layers.enable(SHADOW_LAYER);
    }
  }

  private animateModel(dt: number): void {
    const t = this.time;
    const speed = GHOST.speed[this.fsm];
    const wind = 1 + speed * 0.35;
    for (const c of this.cloth) {
      const p = c.geo.getAttribute('position') as THREE.BufferAttribute;
      const arr = p.array as Float32Array;
      for (let i = 0; i < p.count; i++) {
        const w = c.weight[i] ?? 0;
        if (w <= 0) continue;
        const bx = c.base[i * 3] ?? 0;
        const by = c.base[i * 3 + 1] ?? 0;
        const bz = c.base[i * 3 + 2] ?? 0;
        const ph = c.phase[i] ?? 0;
        // drifts as if under water: slow, wide, delayed down the length of the cloth
        arr[i * 3] = bx + Math.sin(t * 1.05 * wind + by * 3 + ph * 0.3) * w * 1.25;
        arr[i * 3 + 1] = by + Math.sin(t * 0.8 + ph) * w * 0.35;
        arr[i * 3 + 2] = bz + Math.cos(t * 1.3 * wind + by * 3.5 + bx * 2) * w * 1.2 - w * speed * 0.35;
      }
      p.needsUpdate = true;
      c.geo.computeVertexNormals();
    }
    // arms: hang with a slow sway; reach out with bent elbows when hunting the player
    const anim = this.animation;
    const mournful = this.state.chapter === 3 && this.fsm !== GhostState.ALTAR_ATTACK;
    const reach = anim === 'Stunned_Recoil' ? -0.9 : anim === 'Blow_Candle' ? -0.3 : mournful ? 0.15 : this.fsm === GhostState.CHASE ? 1 : this.fsm === GhostState.ALTAR_ATTACK ? 0.75 : this.fsm === GhostState.INVESTIGATE ? 0.25 : 0;
    const k = Math.min(1, dt * 3);
    for (let i = 0; i < this.arms.length; i++) {
      const a = this.arms[i]!;
      const e = this.elbows[i]!;
      const sway = Math.sin(t * 1.3 + i * 1.7) * 0.06;
      a.rotation.x += (-0.12 - reach * 1.25 + sway - a.rotation.x) * k;
      e.rotation.x += (-0.2 - reach * 0.35 + Math.sin(t * 2.1 + i) * 0.05 * (1 + reach) - e.rotation.x) * k;
    }
    // mouth: a thin line at rest, a long silent scream when she has seen you
    if (this.mouth) {
      const a2 = this.animation;
      const open = a2 === 'Frantic_Chase' ? 1 : a2 === 'Stunned_Recoil' ? 1.2 : this.cinematic ? 0.8 : a2 === 'Blow_Candle' ? 0.7 : this.fsm === GhostState.ALTAR_ATTACK ? 0.4 : 0;
      const target = 0.25 + open * (1.55 + Math.sin(t * 9) * 0.12);
      this.mouth.scale.y += (target - this.mouth.scale.y) * Math.min(1, dt * 5);
      this.mouth.position.y = 0.052 - (this.mouth.scale.y - 0.25) * 0.012;
    }
    // wisps trail
    this.wispTimer += dt;
    if (this.wispTimer > 0.08 && this.group.visible) {
      this.wispTimer = 0;
      const i = this.wispCursor;
      this.wispCursor = (this.wispCursor + 1) % 24;
      this.wispPos[i * 3] = this.group.position.x + (this.rng() - 0.5) * 0.4;
      this.wispPos[i * 3 + 1] = this.group.position.y + 0.3 + this.rng() * 0.8;
      this.wispPos[i * 3 + 2] = this.group.position.z + (this.rng() - 0.5) * 0.4;
    }
    for (let i = 0; i < 24; i++) this.wispPos[i * 3 + 1] = (this.wispPos[i * 3 + 1] ?? 0) + dt * 0.25;
    (this.wisps.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  // =============================================================================================
  // State machine
  // =============================================================================================

  get current(): GhostState {
    return this.fsm;
  }

  get position(): { x: number; z: number } {
    return this.pos;
  }

  setWorld(world: World): void {
    this.world = world;
    const n = world.nodes.length;
    this.gScore = new Float32Array(n);
    this.fScore = new Float32Array(n);
    this.came = new Int32Array(n);
    this.closed = new Uint8Array(n);
    this.path = [];
  }

  private isHunting(): boolean {
    return this.fsm === GhostState.PATROL || this.fsm === GhostState.INVESTIGATE || this.fsm === GhostState.CHASE;
  }

  /** Transition (validated against the table unless forced). Returns success. */
  setState(to: GhostState, force = false): boolean {
    const from = this.fsm;
    if (from === to) return true;
    if (!force && !canTransition(from, to)) return false;
    this.fsm = to;
    this.stateTime = 0;
    this.path = [];
    this.repathTimer = 0;
    this.stuckTimer = 0;
    this.stuckRef.x = this.pos.x;
    this.stuckRef.z = this.pos.z;
    if (to === GhostState.INVESTIGATE) this.investigateTimer = GHOST.investigateTime;
    if (to === GhostState.PATROL) this.pickPatrolGoal();
    if (to === GhostState.CHASE) this.state.events.emit('sfx', { name: 'whisper' });
    this.state.ghost.state = to;
    this.state.events.emit('ghostStateChanged', { from, to });
    return true;
  }

  private placeAt(x: number, z: number): void {
    this.pos.x = x;
    this.pos.z = z;
    this.state.ghost.x = x;
    this.state.ghost.z = z;
    this.group.position.set(x, this.world?.groundHeight(x, z) ?? 0, z);
  }

  showIllusion(x: number, z: number): void {
    if (this.fsm !== GhostState.DORMANT) return;
    this.placeAt(x, z);
    this.heading = Math.atan2(this.state.player.x - x, this.state.player.z - z);
    this.visibility = 0;
    this.setState(GhostState.ILLUSION);
  }

  /** Chapter 2: wake up somewhere far from the player and start patrolling. */
  awaken(): void {
    this.relocateAwayFrom(this.state.player.x, this.state.player.z, 22);
    this.setState(GhostState.PATROL, true);
    this.grace = 2;
  }

  /** Respawn rule: move ≥ minDist from the player (never in front of them), add a grace period. */
  relocateAwayFrom(px: number, pz: number, minDist = 25): void {
    const nodes = this.world?.nodes ?? [];
    const yaw = this.state.player.yaw;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    let best: { x: number; z: number } | null = null;
    let bestScore = -Infinity;
    for (const n of nodes) {
      if (n.sanctuary) continue;
      const dx = n.x - px;
      const dz = n.z - pz;
      const d = Math.hypot(dx, dz);
      if (d < minDist) continue;
      const facing = (dx * fx + dz * fz) / Math.max(1e-3, d);
      // prefer points behind the player at a moderate distance; jitter for variety
      const score = -facing * 10 - Math.abs(d - (minDist + 8)) + this.rng() * 4;
      if (score > bestScore) {
        bestScore = score;
        best = n;
      }
    }
    if (best) this.placeAt(best.x, best.z);
    this.path = [];
  }

  setGrace(seconds: number): void {
    this.grace = seconds;
  }

  beginAltarAttack(index: number): void {
    this.altarCandle = index;
    this.hiddenSearch = false;
    if (this.fsm === GhostState.DORMANT) {
      this.relocateAwayFrom(LAYOUT.altar.x, LAYOUT.altar.z, 14);
    }
    this.setState(GhostState.ALTAR_ATTACK, true);
    const c = LAYOUT.candleSpots[index] ?? LAYOUT.candleSpots[0]!;
    const dx = c.x - LAYOUT.altar.x;
    const dz = c.z - LAYOUT.altar.z;
    const d = Math.max(0.01, Math.hypot(dx, dz));
    this.goal.x = c.x + (dx / d) * 0.9;
    this.goal.z = c.z + (dz / d) * 0.9;
  }

  private retreatFromAltar(): void {
    this.altarCandle = -1;
    this.setState(GhostState.PATROL, true);
    // head outside the Vihara
    const nodes = this.world?.nodes ?? [];
    const far = nodes.filter((n) => !n.sanctuary && Math.hypot(n.x - LAYOUT.altar.x, n.z - LAYOUT.altar.z) > 12);
    const pick = far[Math.floor(this.rng() * far.length)];
    if (pick) {
      this.goal.x = pick.x;
      this.goal.z = pick.z;
    }
  }

  // =============================================================================================
  // Update
  // =============================================================================================

  update(dt: number): void {
    const s = this.state;
    this.time += dt;
    this.stateTime += dt;
    if (this.grace > 0) this.grace -= dt;
    const p = s.player;
    const dx = p.x - this.pos.x;
    const dz = p.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    s.ghost.distance = this.fsm === GhostState.DORMANT || this.fsm === GhostState.ILLUSION ? 999 : dist;
    s.ghost.x = this.pos.x;
    s.ghost.z = this.pos.z;
    if (dist < GHOST.pacingNearRadius && this.isHunting()) s.ghost.timeSinceNear = 0;
    else s.ghost.timeSinceNear += dt;

    // line of sight (throttled to 10 Hz)
    this.detectTimer -= dt;
    if (this.detectTimer <= 0 && this.world) {
      this.detectTimer = 0.1;
      this.losCached = !this.world.colliders.segmentBlocked(this.pos.x, this.pos.z, p.x, p.z, 0, SIGHT_FILTER);
    }
    s.ghost.hasLineOfSight = this.losCached && this.isHunting();

    // sacred incense wards: entering the smoke ring stuns her (then she is immune for a while)
    this.wardImmunity = Math.max(0, this.wardImmunity - dt);
    if (this.isHunting() || this.fsm === GhostState.ALTAR_ATTACK) {
      if (wardStuns(insideAnyWard(this.pos.x, this.pos.z, s.wards), this.wardImmunity)) this.stun('ward');
    }

    switch (this.fsm) {
      case GhostState.DORMANT:
        break;
      case GhostState.STUNNED:
        this.stunTimer -= dt;
        this.recoil = Math.min(1, this.recoil + dt * 4);
        if (this.stunTimer <= 0) {
          this.recoil = 0;
          this.setState(GhostState.PATROL, true);
        }
        break;
      case GhostState.ILLUSION:
        this.updateIllusion(dist);
        break;
      case GhostState.PATROL:
      case GhostState.INVESTIGATE:
      case GhostState.CHASE:
        this.updateHunt(dt, dist);
        break;
      case GhostState.ALTAR_ATTACK:
        this.navigate(dt, this.goal.x, this.goal.z, this.speedFor(GhostState.ALTAR_ATTACK), true);
        break;
    }
    this.updateVisual(dt, dist);
  }

  private cinematic = false;

  /** Ending cinematic: the spirit rises at (x,z) and stays (no vanish rules). */
  cinematicRise(x: number, z: number, faceX: number, faceZ: number): void {
    this.setState(GhostState.DORMANT, true);
    this.placeAt(x, z);
    this.heading = Math.atan2(faceX - x, faceZ - z);
    this.visibility = 0;
    this.cinematic = true;
    this.setState(GhostState.ILLUSION, true);
  }

  /** Debug: put the spirit at a position. */
  debugPlace(x: number, z: number): void {
    this.placeAt(x, z);
    this.path = [];
    this.heading = Math.atan2(this.state.player.x - x, this.state.player.z - z);
  }

  /** Hard reset for a new run / title screen. */
  reset(): void {
    this.cinematic = false;
    this.hiddenSearch = false;
    this.grace = 0;
    this.setState(GhostState.DORMANT, true);
    this.visibility = 0;
    this.placeAt(0, -30);
  }

  private updateIllusion(dist: number): void {
    if (this.cinematic) return;
    const p = this.state.player;
    this.heading = Math.atan2(p.x - this.pos.x, p.z - this.pos.z);
    if (dist < GHOST.illusionVanishDist || this.stateTime > GHOST.illusionLife) {
      this.setState(GhostState.DORMANT);
      this.state.events.emit('sfx', { name: 'whisper' });
    }
  }

  private playerProtected(): boolean {
    const p = this.state.player;
    if (inRect(LAYOUT.cryptInterior, p.x, p.z, 0.4)) return true;
    if (inRect(LAYOUT.holyGround, p.x, p.z, -0.5)) return true;
    const sanctuary = this.state.chapter < 2 || this.state.ritual.active;
    return sanctuary && inRect(LAYOUT.viharaInterior, p.x, p.z, 0.3);
  }

  private updateHunt(dt: number, dist: number): void {
    const s = this.state;
    const p = s.player;
    // torch reveal: lit and stared at from close by -> she is gone from that spot (rare)
    this.revealCooldown -= dt;
    if (s.torchLit && !p.isHidden && dist > 2.2 && dist < 6.5 && this.losCached && this.revealCooldown <= 0) {
      const fx = -Math.sin(p.yaw);
      const fz = -Math.cos(p.yaw);
      const look = ((this.pos.x - p.x) * fx + (this.pos.z - p.z) * fz) / Math.max(0.01, dist);
      this.revealT = look > 0.93 ? this.revealT + dt : Math.max(0, this.revealT - dt);
      if (this.revealT > 0.9) {
        this.vanish();
        return;
      }
    } else this.revealT = 0;
    const detected =
      this.grace <= 0 &&
      !this.playerProtected() &&
      canDetect({
        distance: dist,
        torchOn: s.torchLit,
        sprinting: p.sprinting,
        lineOfSight: this.losCached,
        hidden: p.isHidden,
        seenEntering: p.seenEntering,
        greedAura: s.greedAura,
        multiplier: s.tuning.detection,
      }) &&
      !(p.isHidden && this.hiddenSearch);

    if (detected) {
      this.lastKnown.x = p.x;
      this.lastKnown.z = p.z;
      this.lastSeenTime = this.time;
      if (this.fsm !== GhostState.CHASE) this.setState(GhostState.CHASE);
    }

    // catch check
    if (
      dist < GHOST.catchDistance &&
      this.grace <= 0 &&
      !s.godMode &&
      !this.playerProtected() &&
      (this.fsm === GhostState.CHASE || this.fsm === GhostState.INVESTIGATE) &&
      !p.isHidden
    ) {
      this.caught();
      return;
    }

    if (this.fsm === GhostState.CHASE) {
      if (this.time - this.lastSeenTime > GHOST.loseTargetAfter) {
        this.setState(GhostState.INVESTIGATE);
        return;
      }
      const tx = this.losCached && !p.isHidden ? p.x : this.lastKnown.x;
      const tz = this.losCached && !p.isHidden ? p.z : this.lastKnown.z;
      this.navigate(dt, tx, tz, this.speedFor(GhostState.CHASE), false);
      return;
    }

    if (this.fsm === GhostState.INVESTIGATE) {
      const near = Math.hypot(this.lastKnown.x - this.pos.x, this.lastKnown.z - this.pos.z) < 1.6;
      if (!near) this.navigate(dt, this.lastKnown.x, this.lastKnown.z, this.speedFor(GhostState.INVESTIGATE), false);
      else {
        this.investigateTimer -= dt;
        this.heading += dt * 1.2 * Math.sin(this.time * 0.7);
      }
      if (this.stateTime > 14) this.investigateTimer = Math.min(this.investigateTimer, 0);
      if (this.investigateTimer <= 0) {
        this.hiddenSearch = false;
        this.setState(GhostState.PATROL);
      }
      return;
    }

    // PATROL
    const gd = Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z);
    if (gd < 1.2 || this.stateTime > 40) {
      this.pickPatrolGoal();
      this.stateTime = 0;
    }
    this.navigate(dt, this.goal.x, this.goal.z, this.speedFor(GhostState.PATROL), false);
  }

  /** A loud sound (the temple bell): if she is not already hunting you, she goes to look. */
  hearNoise(x: number, z: number): void {
    if (this.fsm !== GhostState.PATROL && this.fsm !== GhostState.INVESTIGATE) return;
    if (this.hiddenSearch) return;
    this.lastKnown.x = x;
    this.lastKnown.z = z;
    this.setState(GhostState.INVESTIGATE, true);
    this.investigateTimer = 8;
  }

  /** The torch revealed her face: she is gone from that spot, and reappears out of sight. */
  private vanish(): void {
    const p = this.state.player;
    this.revealT = 0;
    this.revealCooldown = 60;
    this.visibility = 0;
    this.lastKnown.x = p.x;
    this.lastKnown.z = p.z;
    this.relocateAwayFrom(p.x, p.z, 15);
    this.setState(GhostState.INVESTIGATE, true);
    this.grace = 1.5;
    this.state.events.emit('sfx', { name: 'vanish' });
    this.state.events.emit('ghostVanished');
  }

  /** Difficulty-scaled speed for a state. */
  private speedFor(st: GhostState): number {
    return GHOST.speed[st] * this.state.tuning.ghostSpeed;
  }

  /** Stunned by a ward or by the shattering amulet: Stunned_Recoil, then immune to wards. */
  stun(by: 'ward' | 'amulet', seconds: number = WARD.stun): void {
    this.stunTimer = seconds;
    this.recoil = 0;
    this.wardImmunity = WARD.stun + WARD.immunity;
    this.hiddenSearch = false;
    this.setState(GhostState.STUNNED, true);
    this.state.events.emit('sfx', { name: 'screech' });
    this.state.events.emit('ghostStunned', { by });
  }

  private caught(): void {
    const s = this.state;
    const outcome = resolveCatch(s.godMode, s.amulet);
    if (outcome === 'god') return;
    if (outcome === 'amulet') {
      // the Blessed Katha Amulet shatters in gold light and saves the player once
      s.amulet = false;
      s.flags.amuletUsed = true;
      s.events.emit('amuletUsed');
      s.events.emit('sfx', { name: 'amuletShatter' });
      this.relocateAwayFrom(s.player.x, s.player.z, GHOST.amuletRelocate);
      this.stun('amulet', 2);
      this.grace = GHOST.amuletGrace;
      return;
    }
    s.events.emit('playerCaught');
    this.setState(GhostState.DORMANT, true);
  }

  /** Current animation clip (Float_Idle, Stalk_Walk, Frantic_Chase, Blow_Candle, Stunned_Recoil). */
  get animation(): GhostAnimation {
    return animationFor(this.fsm, this.fsm === GhostState.ALTAR_ATTACK && Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z) < 2.5);
  }

  private pickPatrolGoal(): void {
    const nodes = this.world?.nodes;
    if (!nodes || nodes.length === 0) return;
    const s = this.state;
    const sanctuary = s.chapter < 2 || s.ritual.active;
    const bias = s.ghost.timeSinceNear > GHOST.pacingBiasAfter;
    let best = -1;
    let bestScore = -Infinity;
    for (let tries = 0; tries < 24; tries++) {
      const i = Math.floor(this.rng() * nodes.length);
      const n = nodes[i]!;
      if (n.sanctuary && sanctuary) continue;
      if (n.neighbors.length === 0) continue;
      const dSelf = Math.hypot(n.x - this.pos.x, n.z - this.pos.z);
      const dPlayer = Math.hypot(n.x - s.player.x, n.z - s.player.z);
      let score = bias ? -dPlayer : -Math.abs(dSelf - 16);
      if (dSelf < 4) score -= 50;
      score += this.rng() * 6;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    const n = nodes[best];
    if (n) {
      this.goal.x = n.x;
      this.goal.z = n.z;
    }
    this.path = [];
  }

  // =============================================================================================
  // Navigation
  // =============================================================================================

  private filter(altarAttack: boolean): ColliderFilter | null {
    return this.world ? this.world.ghostFilter(altarAttack) : null;
  }

  private navigate(dt: number, tx: number, tz: number, speed: number, altarAttack: boolean): void {
    const world = this.world;
    const filter = this.filter(altarAttack);
    if (!world || !filter) return;
    let aimX = tx;
    let aimZ = tz;
    const direct = !world.colliders.segmentBlocked(this.pos.x, this.pos.z, tx, tz, GHOST.radius * 0.9, filter);
    if (!direct) {
      this.repathTimer -= dt;
      if (this.path.length === 0 || this.repathTimer <= 0) {
        this.path = this.findPath(tx, tz, altarAttack);
        this.repathTimer = 0.6;
      }
      // advance along the path; skip nodes we can already see past
      while (this.path.length > 0) {
        const n = world.nodes[this.path[0]!]!;
        if (Math.hypot(n.x - this.pos.x, n.z - this.pos.z) < 0.7) {
          this.path.shift();
          continue;
        }
        const next = this.path[1] !== undefined ? world.nodes[this.path[1]] : undefined;
        if (next && !world.colliders.segmentBlocked(this.pos.x, this.pos.z, next.x, next.z, GHOST.radius * 0.9, filter)) {
          this.path.shift();
          continue;
        }
        break;
      }
      const n = this.path.length > 0 ? world.nodes[this.path[0]!] : undefined;
      if (n) {
        aimX = n.x;
        aimZ = n.z;
      }
    } else {
      this.path = [];
    }
    const dx = aimX - this.pos.x;
    const dz = aimZ - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.05) {
      const step = Math.min(d, speed * dt);
      const wanted = Math.atan2(dx, dz);
      let diff = wanted - this.heading;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.heading += diff * Math.min(1, dt * 6);
      world.colliders.moveCircle(this.pos, (dx / d) * step, (dz / d) * step, GHOST.radius, filter);
    }
    // stuck detector: < 0.3 m in 2 s while trying to move → pick a new waypoint
    this.stuckTimer += dt;
    if (this.stuckTimer >= 2) {
      const moved = Math.hypot(this.pos.x - this.stuckRef.x, this.pos.z - this.stuckRef.z);
      const wantsMove = Math.hypot(tx - this.pos.x, tz - this.pos.z) > 1.6;
      if (moved < 0.3 && wantsMove) this.onStuck();
      this.stuckTimer = 0;
      this.stuckRef.x = this.pos.x;
      this.stuckRef.z = this.pos.z;
    }
  }

  stuckEvents = 0;

  private onStuck(): void {
    this.stuckEvents++;
    this.path = [];
    this.repathTimer = 0;
    if (this.fsm === GhostState.PATROL) this.pickPatrolGoal();
    else if (this.fsm === GhostState.CHASE || this.fsm === GhostState.INVESTIGATE) {
      // give up on an unreachable target
      if (this.fsm === GhostState.CHASE) this.setState(GhostState.INVESTIGATE);
      else this.setState(GhostState.PATROL);
    }
    // nudge toward the nearest node centre to escape corners
    const n = this.nearestNode(this.pos.x, this.pos.z, this.fsm === GhostState.ALTAR_ATTACK);
    if (n >= 0 && this.world) {
      const node = this.world.nodes[n]!;
      const filter = this.filter(this.fsm === GhostState.ALTAR_ATTACK);
      if (filter) this.world.colliders.moveCircle(this.pos, (node.x - this.pos.x) * 0.2, (node.z - this.pos.z) * 0.2, GHOST.radius, filter);
    }
  }

  private nearestNode(x: number, z: number, allowSanctuary: boolean): number {
    const world = this.world;
    if (!world) return -1;
    const sanctuary = !allowSanctuary && (this.state.chapter < 2 || this.state.ritual.active);
    const filter = this.filter(allowSanctuary);
    let best = -1;
    let bestD = Infinity;
    // two passes: nearest visible node; fall back to nearest overall
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < world.nodes.length; i++) {
        const n = world.nodes[i]!;
        if (sanctuary && n.sanctuary) continue;
        if (n.neighbors.length === 0) continue;
        const d = (n.x - x) ** 2 + (n.z - z) ** 2;
        if (d >= bestD) continue;
        if (pass === 0 && filter &&world.colliders.segmentBlocked(x, z, n.x, n.z, 0.2, filter)) continue;
        bestD = d;
        best = i;
      }
      if (best >= 0) break;
    }
    return best;
  }

  /** A* over the waypoint graph from the ghost to the node nearest the target. */
  findPath(tx: number, tz: number, altarAttack: boolean): number[] {
    const world = this.world;
    if (!world) return [];
    const start = this.nearestNode(this.pos.x, this.pos.z, altarAttack);
    const goal = this.nearestNode(tx, tz, altarAttack);
    if (start < 0 || goal < 0) return [];
    if (start === goal) return [goal];
    const nodes = world.nodes;
    const sanctuary = !altarAttack && (this.state.chapter < 2 || this.state.ritual.active);
    this.gScore.fill(Infinity);
    this.fScore.fill(Infinity);
    this.came.fill(-1);
    this.closed.fill(0);
    this.open.length = 0;
    const g = nodes[goal]!;
    this.gScore[start] = 0;
    this.fScore[start] = Math.hypot(nodes[start]!.x - g.x, nodes[start]!.z - g.z);
    this.open.push(start);
    let iterations = 0;
    while (this.open.length > 0 && iterations++ < 2000) {
      let bi = 0;
      for (let i = 1; i < this.open.length; i++) if ((this.fScore[this.open[i]!] ?? Infinity) < (this.fScore[this.open[bi]!] ?? Infinity)) bi = i;
      const cur = this.open[bi]!;
      if (cur === goal) break;
      this.open.splice(bi, 1);
      this.closed[cur] = 1;
      const cn = nodes[cur]!;
      for (const nb of cn.neighbors) {
        if (this.closed[nb]) continue;
        const nn = nodes[nb]!;
        if (sanctuary && nn.sanctuary) continue;
        const tentative = (this.gScore[cur] ?? Infinity) + Math.hypot(nn.x - cn.x, nn.z - cn.z);
        if (tentative < (this.gScore[nb] ?? Infinity)) {
          this.came[nb] = cur;
          this.gScore[nb] = tentative;
          this.fScore[nb] = tentative + Math.hypot(nn.x - g.x, nn.z - g.z);
          if (!this.open.includes(nb)) this.open.push(nb);
        }
      }
    }
    if (this.came[goal] === -1) return [];
    const out: number[] = [];
    let c = goal;
    while (c !== -1 && c !== start) {
      out.push(c);
      c = this.came[c] ?? -1;
    }
    out.reverse();
    return out;
  }

  // =============================================================================================
  // Visuals
  // =============================================================================================

  private updateVisual(dt: number, dist: number): void {
    const s = this.state;
    const active = this.fsm !== GhostState.DORMANT;
    const target = active ? 1 : 0;
    const fadeSpeed = this.fsm === GhostState.ILLUSION ? 1.6 : 2.5;
    this.visibility += (target - this.visibility) * Math.min(1, dt * fadeSpeed);
    this.group.visible = this.visibility > 0.02;
    this.wisps.visible = this.group.visible;
    if (!this.group.visible) {
      this.eyeLight.intensity = 0;
      if (this.petals) this.petals.visible = false;
      return;
    }
    const ground = this.world?.groundHeight(this.pos.x, this.pos.z) ?? 0;
    const bob = Math.sin(this.time * 1.4) * 0.08;
    const rise = this.cinematic ? Math.min(2.2, this.stateTime * 0.45) - 1.2 : 0;
    this.group.position.set(this.pos.x, ground + 0.12 + bob + rise, this.pos.z);
    if (this.cinematic) this.group.scale.setScalar(1 + Math.min(0.6, this.stateTime * 0.1));
    else this.group.scale.setScalar(1);
    if (this.fsm !== GhostState.ILLUSION && this.fsm !== GhostState.INVESTIGATE) {
      // face movement / player when chasing
      if (this.fsm === GhostState.CHASE) {
        const want = Math.atan2(s.player.x - this.pos.x, s.player.z - this.pos.z);
        let d = want - this.heading;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        this.heading += d * Math.min(1, dt * 5);
      }
    }
    this.group.rotation.y = this.heading;
    // body is only readable in light: lit by the torch it shows; in darkness only eyes + rim
    const lit = s.torchLit && dist < 16 ? 1 : 0.25;
    // chapter forms: Ch.1 a half-transparent mist figure, Ch.2 solid and wet, Ch.3 crimson-lit and mournful
    const ch = s.chapter;
    const form = this.cinematic ? 1 : ch === 1 ? 0.42 : 1;
    for (const m of this.bodyMats) m.opacity = (0.6 + 0.34 * lit) * this.visibility * form;
    for (const m of this.solidMats) m.opacity = this.visibility * form;
    if (this.voidMat) this.voidMat.opacity = this.visibility * form;
    const [skinMat, hairMat] = this.solidMats;
    if (skinMat) skinMat.roughness = ch === 2 ? 0.32 : 0.55;
    if (hairMat) hairMat.roughness = ch === 2 ? 0.22 : 0.6;
    this.rimColorUniform.value.setHex(ch === 3 && !this.cinematic ? 0xff4636 : 0x66cfe6);
    if (this.headGroup) {
      const t = this.time;
      let tx = 0.12;
      let tz = 0.3 + Math.sin(t * 0.4) * 0.05;
      const anim = this.animation;
      if (anim === 'Stunned_Recoil') {
        // thrown back, shuddering
        tx = -0.6 + Math.sin(t * 40) * 0.05 * this.recoil;
        tz = Math.sin(t * 31) * 0.15;
      } else if (anim === 'Blow_Candle') {
        // leaning in toward the flame, mouth stretched
        tx = 0.45;
        tz = 0.05;
      } else if (ch === 3 && this.fsm !== GhostState.ALTAR_ATTACK) {
        tx = 0.55;
        tz = 0.12;
      } else if (this.fsm === GhostState.CHASE) {
        // sudden, wrong head snaps
        const snap = (t * 0.9) % 1 < 0.06 ? 0.35 : 0;
        tz = 0.22 + snap;
        tx = -0.05;
      }
      const k = this.fsm === GhostState.CHASE ? 12 : 2;
      this.headGroup.rotation.x += (tx - this.headGroup.rotation.x) * Math.min(1, dt * k);
      this.headGroup.rotation.z += (tz - this.headGroup.rotation.z) * Math.min(1, dt * k);
    }
    // petals drifting down around her
    if (this.petals) {
      this.petals.visible = true;
      (this.petals.material as THREE.PointsMaterial).opacity = 0.75 * this.visibility * form;
      for (let i = 0; i < 14; i++) {
        let y = (this.petalPos[i * 3 + 1] ?? -100) - dt * 0.35;
        if (y < this.group.position.y - 0.2 || y > this.group.position.y + 3) {
          y = this.group.position.y + 1.2 + this.rng() * 0.8;
          this.petalPos[i * 3] = this.pos.x + (this.rng() - 0.5) * 0.9;
          this.petalPos[i * 3 + 2] = this.pos.z + (this.rng() - 0.5) * 0.9;
        }
        this.petalPos[i * 3] = (this.petalPos[i * 3] ?? 0) + Math.sin(this.time * 1.3 + i) * dt * 0.2;
        this.petalPos[i * 3 + 1] = y;
      }
      (this.petals.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
    // cold rim: faint while she drifts, stronger when she has seen you
    this.rimUniform.value = (this.fsm === GhostState.CHASE ? 0.75 : this.fsm === GhostState.ILLUSION ? 0.6 : 0.42) * this.visibility;
    const eyePulse = 0.85 + 0.15 * Math.sin(this.time * 5);
    // HDR eye colour (> 1) so the bloom pass makes them burn
    for (const em of this.eyeMats) em.color.setRGB(2.0 * eyePulse * this.visibility, 2.6 * eyePulse * this.visibility, 2.8 * this.visibility);
    this.eyeLight.intensity = 0.9 * this.visibility * eyePulse;
    // Bronze Mirror vision outlines her through fog and walls
    const rimMat = this.rim.material as THREE.SpriteMaterial;
    const mv = s.mirrorVision;
    if (rimMat.depthTest === mv) {
      rimMat.depthTest = !mv;
      rimMat.fog = !mv;
      rimMat.needsUpdate = true;
      this.rim.renderOrder = mv ? 30 : 0;
    }
    rimMat.opacity = (mv ? 0.55 : this.fsm === GhostState.CHASE ? 0.14 : 0.08) * this.visibility;
    rimMat.color.setHex(mv ? 0x8af4ff : 0x6ac8e0);
    // stunned: whole-body recoil
    this.group.rotation.x = this.fsm === GhostState.STUNNED ? -0.18 * this.recoil + Math.sin(this.time * 37) * 0.02 : 0;
    (this.wisps.material as THREE.PointsMaterial).opacity = 0.12 * this.visibility;
    this.animateModel(dt);
  }

  // =============================================================================================
  // Debug soak test: simulate N seconds of autoplay; report wall violations & stuck events
  // =============================================================================================

  soak(seconds: number, dt = 1 / 30): SoakReport {
    const world = this.world;
    const report: SoakReport = { seconds, wallViolations: 0, stuckEvents: 0, maxStuckSeconds: 0, distanceTravelled: 0, states: {} };
    if (!world) return report;
    const s = this.state;
    const saved = { px: s.player.x, pz: s.player.z, god: s.godMode, torch: s.torchLit };
    s.godMode = true;
    const stuckBefore = this.stuckEvents;
    if (this.fsm === GhostState.DORMANT || this.fsm === GhostState.ILLUSION) this.setState(GhostState.PATROL, true);
    const nodes = world.nodes.filter((n) => !n.sanctuary && n.neighbors.length > 0);
    let playerTarget = nodes[0] ?? { x: 0, z: 0 };
    let lastX = this.pos.x;
    let lastZ = this.pos.z;
    let noProgress = 0;
    const filter = world.ghostFilter(false);
    const scratch = { x: 0, z: 0 };
    for (let t = 0; t < seconds; t += dt) {
      // synthetic player wanders node to node with the torch flickering on/off
      const pdx = playerTarget.x - s.player.x;
      const pdz = playerTarget.z - s.player.z;
      const pd = Math.hypot(pdx, pdz);
      if (pd < 0.5) playerTarget = nodes[Math.floor(this.rng() * nodes.length)] ?? playerTarget;
      else {
        s.player.x += (pdx / pd) * Math.min(pd, 3.1 * dt);
        s.player.z += (pdz / pd) * Math.min(pd, 3.1 * dt);
      }
      s.torchLit = Math.sin(t * 0.05) > 0;
      this.update(dt);
      if (this.fsm === GhostState.DORMANT) this.setState(GhostState.PATROL, true);
      report.states[this.fsm] = (report.states[this.fsm] ?? 0) + dt;
      // wall check: ghost centre must not be inside a blocking box (beyond small tolerance)
      scratch.x = this.pos.x;
      scratch.z = this.pos.z;
      if (world.colliders.circleBlocked(this.pos.x, this.pos.z, GHOST.radius - 0.08, filter)) report.wallViolations++;
      const step = Math.hypot(this.pos.x - lastX, this.pos.z - lastZ);
      report.distanceTravelled += step;
      if (step < 0.002) {
        noProgress += dt;
        report.maxStuckSeconds = Math.max(report.maxStuckSeconds, noProgress);
      } else noProgress = 0;
      lastX = this.pos.x;
      lastZ = this.pos.z;
    }
    report.stuckEvents = this.stuckEvents - stuckBefore;
    s.player.x = saved.px;
    s.player.z = saved.pz;
    s.godMode = saved.god;
    s.torchLit = saved.torch;
    return report;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.scene.remove(this.group);
    this.scene.remove(this.wisps);
    if (this.petals) this.scene.remove(this.petals);
    for (const d of this.disposables) d.dispose();
    this.eyeLight.dispose();
  }
}
