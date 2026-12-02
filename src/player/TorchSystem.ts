/**
 * TorchSystem — first-person forearm holding a woven-bamboo oil torch. One shadow-casting
 * PointLight (512² cube map) with layered-noise flicker, an animated flame cone + sprites and
 * ~40 ember particles in world space. Oil drains only in Chapter 2+ while lit.
 */
import * as THREE from 'three';
import type { ChapterId, GameState } from '../core/GameState';
import { STRINGS } from '../puzzles/LoreData';
import { SHADOW_LAYER, softNear } from '../core/GameEngine';
import { flickerFactor } from '../core/VisualFx';
import { mergeGeometries } from '../world/KhmerPropFactory';
import { getSprite, getSurface } from '../world/TextureFactory';
import type { Input } from './PlayerController';

export const TORCH = {
  drainPerSec: 0.55,
  lowThreshold: 15,
  color: 0xff8c2a,
  distance: 18,
  /** Mean light level; flicker moves it by at most ±8 % (VisualFx.flickerFactor). */
  flickerMid: 2.6,
  /** Physical-units scale applied to the flicker level (calibrated for ACES + decay 1.5). */
  intensityScale: 5.2,
  decay: 1.5,
  emberRadius: 3,
  offset: new THREE.Vector3(0.32, -0.28, -0.55),
} as const;

/** Pure oil step: drains 0.55 %/s while lit from Chapter 2 on. Never below 0. */
export function stepOil(oil: number, dt: number, chapter: ChapterId, lit: boolean): number {
  if (!lit || chapter < 2) return oil;
  return Math.max(0, oil - TORCH.drainPerSec * dt);
}

/** Smooth 1-D value noise in [0,1] (for flicker — no per-frame Math.random). */
function noise1(t: number, seed: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const h = (n: number) => {
    const x = Math.sin((n + seed * 57.13) * 127.1) * 43758.5453;
    return x - Math.floor(x);
  };
  const u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

const EMBERS = 40;

export class TorchSystem {
  readonly light: THREE.PointLight;
  private readonly rig = new THREE.Group();
  /** first-person forearm + hand (hidden in third person) */
  private readonly armGroup = new THREE.Group();
  /** the torch itself: shaft, flame, embers origin and the light (moves to Vireak's hand in TPP) */
  private readonly torchGroup = new THREE.Group();
  /** first-person left arm raising the Bronze Mirror */
  private readonly mirrorArm = new THREE.Group();
  private mirrorBlend = 0;
  private mode: 'fpp' | 'tpp' = 'fpp';
  private socket: THREE.Object3D | null = null;
  private readonly qA = new THREE.Quaternion();
  private readonly qB = new THREE.Quaternion();
  private readonly eul = new THREE.Euler();
  private statues: THREE.Object3D[] = [];
  private readonly shadowFigure: THREE.Sprite;
  private figureTimer = 7;
  private figureLife = 0;
  private readonly tmpV = new THREE.Vector3();
  private readonly flameGroup = new THREE.Group();
  private readonly flameCone: THREE.Mesh;
  private readonly flameSprites: THREE.Sprite[] = [];
  private readonly emberPoints: THREE.Points;
  private readonly emberPos = new Float32Array(EMBERS * 3);
  private readonly emberVel = new Float32Array(EMBERS * 3);
  private readonly emberLife = new Float32Array(EMBERS);
  private readonly disposables: { dispose(): void }[] = [];
  private readonly tipWorld = new THREE.Vector3();
  private time = 0;
  private flameScale = 1;
  private lowered = 0;
  private emberCursor = 0;
  private emberAccum = 0;
  private lean = 0;
  private readonly dust: THREE.Points;
  private readonly dustPos = new Float32Array(70 * 3);
  private readonly camWorld = new THREE.Vector3();
  /** Whether the shadow map needs re-rendering this frame (lit). */
  shadowActive = true;

  constructor(
    private readonly camera: THREE.Camera,
    private readonly scene: THREE.Scene,
    private readonly state: GameState,
    private readonly input: Input,
  ) {
    // ---- arm ----
    const skin = this.track(new THREE.MeshStandardMaterial({ color: 0x7a5038, roughness: 0.75 }));
    const sleeveMaps = getSurface('cloth');
    const sleeve = this.track(new THREE.MeshStandardMaterial({ map: sleeveMaps.map, color: 0x5a4a3a, roughness: 0.95 }));
    const bambooMaps = getSurface('wovenBamboo');
    const bamboo = this.track(new THREE.MeshStandardMaterial({ map: bambooMaps.map, bumpMap: bambooMaps.bumpMap, bumpScale: 0.8, roughness: 0.8 }));
    const rag = this.track(new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 1, emissive: 0x401000, emissiveIntensity: 0.6 }));
    const cord = this.track(new THREE.MeshStandardMaterial({ color: 0x3a2a18, roughness: 0.9 }));

    const forearm = new THREE.Mesh(this.trackG(new THREE.CylinderGeometry(0.045, 0.055, 0.42, 10)), skin);
    forearm.rotation.x = Math.PI / 2 - 0.35;
    forearm.position.set(0.05, -0.1, 0.2);
    const cuff = new THREE.Mesh(this.trackG(new THREE.CylinderGeometry(0.065, 0.07, 0.2, 10)), sleeve);
    cuff.rotation.copy(forearm.rotation);
    cuff.position.set(0.07, -0.16, 0.36);
    // palm on the near side of the shaft, four fingers and a thumb wrapped around it
    const hand = new THREE.Mesh(this.trackG(new THREE.SphereGeometry(0.05, 12, 8)), skin);
    hand.scale.set(1.05, 1.25, 0.7);
    hand.position.set(0.012, -0.005, 0.03);
    const wrist = new THREE.Mesh(this.trackG(new THREE.CylinderGeometry(0.04, 0.045, 0.07, 10)), skin);
    wrist.rotation.x = Math.PI / 2 - 0.35;
    wrist.position.set(0.03, -0.045, 0.085);
    const fingers: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(this.trackG(new THREE.TorusGeometry(0.041 - i * 0.0015, 0.0115 - i * 0.0008, 6, 12, Math.PI * 1.25)), skin);
      f.rotation.set(Math.PI / 2, 0, 2.5 + i * 0.05, 'YXZ');
      f.position.set(-0.01, 0.036 - i * 0.026, -0.02);
      fingers.push(f);
    }
    const thumb = new THREE.Mesh(this.trackG(new THREE.TorusGeometry(0.04, 0.0125, 6, 10, Math.PI * 0.75)), skin);
    thumb.rotation.set(Math.PI / 2 - 0.35, 0, 0.35, 'YXZ');
    thumb.position.set(-0.01, 0.062, -0.02);
    fingers.push(thumb, wrist);
    // torch shaft
    const shaft = new THREE.Mesh(this.trackG(new THREE.CylinderGeometry(0.03, 0.026, 0.62, 8)), bamboo);
    shaft.position.set(-0.01, 0.2, -0.02);
    const head = new THREE.Mesh(this.trackG(new THREE.CylinderGeometry(0.055, 0.04, 0.16, 10)), bamboo);
    head.position.set(-0.01, 0.53, -0.02);
    const ragMesh = new THREE.Mesh(this.trackG(new THREE.SphereGeometry(0.05, 10, 8)), rag);
    ragMesh.scale.set(1, 0.8, 1);
    ragMesh.position.set(-0.01, 0.62, -0.02);
    const binding1 = new THREE.Mesh(this.trackG(new THREE.TorusGeometry(0.058, 0.008, 5, 12)), cord);
    binding1.rotation.x = Math.PI / 2;
    binding1.position.set(-0.01, 0.48, -0.02);
    const binding2 = binding1.clone();
    binding2.position.y = 0.57;
    // bake the parts and merge them per material: 9 pieces → 4 draw calls
    const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
    for (const m of [forearm, cuff, hand, ...fingers, shaft, head, ragMesh, binding1, binding2]) {
      m.updateMatrix();
      const g = m.geometry.clone().applyMatrix4(m.matrix);
      const mat = m.material as THREE.Material;
      const key = mat === cord ? bamboo : mat;
      const list = byMat.get(key) ?? [];
      list.push(g);
      byMat.set(key, list);
    }
    for (const [mat, geos] of byMat) {
      const merged = new THREE.Mesh(this.trackG(mergeGeometries(geos)), mat);
      merged.castShadow = false;
      merged.receiveShadow = false;
      (mat === skin || mat === sleeve ? this.armGroup : this.torchGroup).add(merged);
    }
    this.rig.add(this.armGroup, this.torchGroup);

    // left arm with the Bronze Mirror (first person, raised on Q)
    {
      const fore = new THREE.Mesh(this.trackG(new THREE.CylinderGeometry(0.042, 0.05, 0.4, 10)), skin);
      fore.rotation.x = Math.PI / 2 - 0.5;
      fore.position.set(0.02, -0.12, 0.17);
      const cuffL = new THREE.Mesh(this.trackG(new THREE.CylinderGeometry(0.06, 0.066, 0.18, 10)), sleeve);
      cuffL.rotation.copy(fore.rotation);
      cuffL.position.set(0.03, -0.2, 0.32);
      const handL = new THREE.Mesh(this.trackG(new THREE.SphereGeometry(0.05, 10, 8)), skin);
      handL.scale.set(1, 0.8, 1.2);
      const bronzeMat = this.track(new THREE.MeshStandardMaterial({ color: 0xb08848, metalness: 0.85, roughness: 0.18, emissive: 0x1a2a30 }));
      const disc = new THREE.Mesh(this.trackG(new THREE.CylinderGeometry(0.13, 0.13, 0.016, 24)), bronzeMat);
      disc.rotation.x = Math.PI / 2;
      disc.position.set(0, 0.12, -0.02);
      const glass = new THREE.Mesh(
        this.trackG(new THREE.CircleGeometry(0.115, 24)),
        this.track(new THREE.MeshBasicMaterial({ color: 0x8adfff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })),
      );
      glass.position.set(0, 0.12, 0.0);
      for (const m of [fore, cuffL, handL, disc, glass]) this.mirrorArm.add(m);
      this.mirrorArm.position.set(-0.3, -0.8, -0.5);
      this.mirrorArm.visible = false;
      camera.add(this.mirrorArm);
    }

    // ---- flame ----
    this.flameGroup.position.set(-0.01, 0.66, -0.02);
    const coneMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    this.flameCone = new THREE.Mesh(this.trackG(new THREE.ConeGeometry(0.05, 0.22, 10, 1, true)), coneMat);
    this.flameCone.position.y = 0.1;
    this.flameGroup.add(this.flameCone);
    for (let i = 0; i < 2; i++) {
      const mat = this.track(
        new THREE.SpriteMaterial({ map: getSprite('flame'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, color: i === 0 ? 0xffffff : 0xffc080 }),
      );
      const s = new THREE.Sprite(mat);
      s.center.set(0.5, 0.12);
      s.scale.set(0.16 + i * 0.05, 0.3 + i * 0.08, 1);
      this.flameSprites.push(s);
      this.flameGroup.add(s);
    }
    const halo = new THREE.Sprite(
      this.track(new THREE.SpriteMaterial({ map: getSprite('soft'), color: 0xff8030, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })),
    );
    halo.scale.setScalar(0.9);
    halo.position.y = 0.12;
    this.flameSprites.push(halo);
    this.flameGroup.add(halo);
    this.torchGroup.add(this.flameGroup);

    // ---- light ----
    this.light = new THREE.PointLight(TORCH.color, 0, TORCH.distance, TORCH.decay);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(512, 512);
    this.light.shadow.camera.near = 0.15;
    // shadows fade out in the fog well before 18 m: a 12 m shadow range culls most proxies
    this.light.shadow.camera.far = 12;
    this.light.shadow.bias = -0.004;
    this.light.shadow.normalBias = 0.02;
    // shadows come from merged depth proxies + dynamic casters on the shadow layer only
    this.light.shadow.camera.layers.set(SHADOW_LAYER);
    this.light.position.set(0.05, 0.75, 0.1);
    this.torchGroup.add(this.light);

    this.rig.position.copy(TORCH.offset);
    this.rig.rotation.set(-0.62, 0.3, -0.18);
    this.rig.scale.setScalar(0.82);
    camera.add(this.rig);

    // low-oil hallucination: a shadow figure at the edge of the light
    this.shadowFigure = new THREE.Sprite(this.track(new THREE.SpriteMaterial({ map: getSprite('silhouette'), color: 0x000000, transparent: true, opacity: 0, depthWrite: false })));
    this.shadowFigure.scale.set(1.0, 2.0, 1);
    this.shadowFigure.center.set(0.5, 0);
    scene.add(this.shadowFigure);

    // ---- embers (world space) ----
    const eg = this.trackG(new THREE.BufferGeometry());
    eg.setAttribute('position', new THREE.BufferAttribute(this.emberPos, 3));
    const emat = this.track(
      // embers never render within ~0.6 m of the lens and are capped at 8 px on screen
      softNear(new THREE.PointsMaterial({ map: getSprite('soft'), color: 0xffa040, size: 0.035, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }), 0.6, 1.2, 8),
    );
    this.emberPoints = new THREE.Points(eg, emat);
    this.emberPoints.frustumCulled = false;
    for (let i = 0; i < EMBERS; i++) this.emberPos[i * 3 + 1] = -100;
    scene.add(this.emberPoints);

    // dust motes floating in the torch light (world space, wrapped around the camera)
    const dg = this.trackG(new THREE.BufferGeometry());
    for (let i = 0; i < 70; i++) {
      this.dustPos[i * 3] = (noise1(i * 3.1, 21) - 0.5) * 5;
      this.dustPos[i * 3 + 1] = noise1(i * 2.7, 22) * 2.6;
      this.dustPos[i * 3 + 2] = (noise1(i * 1.9, 23) - 0.5) * 5;
    }
    dg.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    this.dust = new THREE.Points(
      dg,
      // dust motes: invisible within 1 m of the lens, at most 5 px on screen
      this.track(softNear(new THREE.PointsMaterial({ map: getSprite('soft'), color: 0xffd8a0, size: 0.022, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }), 1.0, 2.2, 5)),
    );
    this.dust.frustumCulled = false;
    scene.add(this.dust);
  }

  private track<T extends THREE.Material>(m: T): T {
    this.disposables.push(m);
    return m;
  }

  private trackG<T extends THREE.BufferGeometry>(g: T): T {
    this.disposables.push(g);
    return g;
  }

  /** F key: toggle. Returns nothing; emits torchChanged + sfx. */
  toggle(): void {
    const s = this.state;
    if (s.player.isHidden) return;
    if (s.torchLit) {
      s.torchLit = false;
      s.events.emit('torchChanged', { lit: false, reason: 'toggle' });
      s.events.emit('sfx', { name: 'extinguish' });
    } else if (s.torchOil > 0) {
      s.torchLit = true;
      s.events.emit('torchChanged', { lit: true, reason: 'toggle' });
      s.events.emit('sfx', { name: 'flint' });
    } else {
      s.toast(STRINGS.torchNoOil, 'warn');
    }
  }

  extinguishForHide(): void {
    if (!this.state.torchLit) return;
    this.state.torchLit = false;
    this.state.events.emit('torchChanged', { lit: false, reason: 'hide' });
    this.state.events.emit('sfx', { name: 'extinguish' });
  }

  update(dt: number, handleInput: boolean): void {
    const s = this.state;
    this.time += dt;
    if (handleInput && this.input.consume('KeyF')) this.toggle();

    // oil economy
    const before = s.torchOil;
    s.torchOil = stepOil(s.torchOil, dt, s.chapter, s.torchLit);
    if (s.torchLit && s.torchOil <= 0 && before > 0) {
      s.torchLit = false;
      s.events.emit('torchChanged', { lit: false, reason: 'empty' });
      s.events.emit('sfx', { name: 'extinguish' });
      s.toast(STRINGS.torchEmpty, 'warn');
    }
    this.updateVisuals(dt);
  }

  /** Visual-only update (used on the title screen / while paused animations run). */
  updateVisuals(dt: number): void {
    const s = this.state;
    const lit = s.torchLit;
    const ember = !lit && s.torchOil <= 0;
    const low = lit && s.torchOil < TORCH.lowThreshold;
    const t = this.time;

    // smooth, slow flicker: two noise octaves below 4 Hz, ±6–8 % — a breathing flame, never a
    // blink. Low oil dims it a little more deeply, still slowly.
    const n = 0.65 * noise1(t * 2.1, 1) + 0.35 * noise1(t * 3.7, 2);
    const harsh = low ? 0.82 + 0.18 * noise1(t * 3.1, 4) : 1;
    const flicker = TORCH.flickerMid * flickerFactor(n, s.fx.flicker);

    const targetScale = lit ? (low ? 0.55 + 0.45 * (s.torchOil / TORCH.lowThreshold) : 1) : ember ? 0.18 : 0;
    this.flameScale += (targetScale - this.flameScale) * Math.min(1, dt * 8);

    if (lit) {
      this.light.intensity = flicker * TORCH.intensityScale * harsh * (0.6 + 0.4 * this.flameScale);
      this.light.distance = TORCH.distance * (0.75 + 0.25 * this.flameScale);
    } else if (ember) {
      // never soft-lock: a dim ember glow (radius 3 m) remains when the oil is gone
      this.light.intensity = 1.1 + 0.25 * n;
      this.light.distance = TORCH.emberRadius;
    } else {
      this.light.intensity = 0;
    }
    this.light.color.setHex(ember ? 0xff5a1a : TORCH.color);
    this.shadowActive = lit;

    // flame meshes
    this.flameGroup.visible = this.flameScale > 0.02;
    const sx = this.flameScale * (0.9 + 0.2 * n);
    // flames lean toward the spirit when she is near
    const g = s.ghost;
    let leanTarget = 0;
    if (g.state !== 'DORMANT' && g.distance < 10) {
      const dx = g.x - s.player.x;
      const dz = g.z - s.player.z;
      const d = Math.max(0.01, Math.hypot(dx, dz));
      const right = (dx * Math.cos(s.player.yaw) - dz * Math.sin(s.player.yaw)) / d;
      leanTarget = -right * (1 - g.distance / 10) * 0.9;
    }
    this.lean += (leanTarget - this.lean) * Math.min(1, dt * 3);
    this.flameCone.rotation.z = this.lean * 0.7;
    this.flameCone.scale.set(sx, this.flameScale * (0.8 + 0.4 * n), sx);
    (this.flameCone.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.3 * n;
    this.flameSprites.forEach((sp, i) => {
      if (i === 2) {
        sp.scale.setScalar(0.55 * this.flameScale * (0.85 + 0.3 * n));
        return;
      }
      const k = 1 + i * 0.3;
      sp.scale.set((0.08 + i * 0.03) * this.flameScale * (0.9 + 0.25 * noise1(t * 9 + i, 6)), (0.15 + i * 0.045) * this.flameScale * k * (0.85 + 0.3 * n), 1);
      (sp.material as THREE.SpriteMaterial).rotation = (noise1(t * 4 + i * 3, 7) - 0.5) * 0.25 + this.lean;
    });

    // arm pose: walk bob/sway, sprint lower & tilt, hidden = lowered out of view
    const p = s.player;
    const reduce = s.settings.reduceMotion;
    const targetLower = p.isHidden ? 1 : 0;
    this.lowered += (targetLower - this.lowered) * Math.min(1, dt * 6);
    const sprint = p.sprinting ? 1 : 0;
    const bob = reduce ? 0 : Math.sin(t * (p.moving ? 9 : 1.6)) * (p.moving ? 0.012 : 0.004);
    this.rig.position.set(
      TORCH.offset.x + (reduce ? 0 : Math.sin(t * 4.5) * 0.006 * (p.moving ? 1 : 0.3)),
      TORCH.offset.y + bob - sprint * 0.08 - this.lowered * 0.5,
      TORCH.offset.z + sprint * 0.05,
    );
    this.rig.rotation.set(-0.62 - sprint * 0.35, 0.3 + sprint * 0.15, -0.18 - sprint * 0.25);
    // first-person Bronze Mirror: raised into view while mirror vision is on
    this.mirrorBlend += ((s.mirrorVision && this.mode === 'fpp' ? 1 : 0) - this.mirrorBlend) * Math.min(1, dt * 7);
    this.mirrorArm.visible = this.mirrorBlend > 0.02 && this.rig.visible;
    this.mirrorArm.position.set(-0.3 + this.mirrorBlend * 0.08, -0.8 + this.mirrorBlend * 0.56, -0.5);
    this.mirrorArm.rotation.set(0.35 - this.mirrorBlend * 0.25, -0.25, 0.1);
    // third person: the torch stands upright in Vireak's right hand, tilted forward
    if (this.mode === 'tpp' && this.socket) {
      this.socket.getWorldQuaternion(this.qA).invert();
      this.eul.set(0.22, p.yaw + Math.PI, 0, 'YXZ');
      this.qB.setFromEuler(this.eul);
      this.torchGroup.quaternion.copy(this.qA.multiply(this.qB));
    }
    this.updateHallucinations(dt);

    // embers
    this.flameGroup.getWorldPosition(this.tipWorld);
    if (lit) {
      this.emberAccum += dt * 14 * s.fx.particles * this.flameScale;
      while (this.emberAccum >= 1) {
        this.emberAccum -= 1;
        const i = this.emberCursor;
        this.emberCursor = (this.emberCursor + 1) % EMBERS;
        const j1 = noise1(t * 50 + i, 8) - 0.5;
        const j2 = noise1(t * 43 + i, 9) - 0.5;
        this.emberPos[i * 3] = this.tipWorld.x + j1 * 0.05;
        this.emberPos[i * 3 + 1] = this.tipWorld.y + 0.08;
        this.emberPos[i * 3 + 2] = this.tipWorld.z + j2 * 0.05;
        this.emberVel[i * 3] = j1 * 0.6;
        this.emberVel[i * 3 + 1] = 0.5 + noise1(t * 30 + i, 10) * 0.6;
        this.emberVel[i * 3 + 2] = j2 * 0.6;
        this.emberLife[i] = 0.6 + noise1(t * 20 + i, 11) * 0.8;
      }
    }
    for (let i = 0; i < EMBERS; i++) {
      const life = (this.emberLife[i] ?? 0) - dt;
      this.emberLife[i] = life;
      if (life <= 0) {
        this.emberPos[i * 3 + 1] = -100;
        continue;
      }
      this.emberPos[i * 3] = (this.emberPos[i * 3] ?? 0) + (this.emberVel[i * 3] ?? 0) * dt;
      this.emberPos[i * 3 + 1] = (this.emberPos[i * 3 + 1] ?? 0) + (this.emberVel[i * 3 + 1] ?? 0) * dt;
      this.emberPos[i * 3 + 2] = (this.emberPos[i * 3 + 2] ?? 0) + (this.emberVel[i * 3 + 2] ?? 0) * dt;
    }
    (this.emberPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

    // dust motes drift slowly; brighter in torch light
    this.camera.getWorldPosition(this.camWorld);
    for (let i = 0; i < 70; i++) {
      let x = (this.dustPos[i * 3] ?? 0) + Math.sin(t * 0.3 + i) * dt * 0.05;
      let y = (this.dustPos[i * 3 + 1] ?? 0) - dt * 0.03;
      let z = (this.dustPos[i * 3 + 2] ?? 0) + Math.cos(t * 0.27 + i * 1.3) * dt * 0.05;
      if (x - this.camWorld.x > 2.5) x -= 5;
      if (this.camWorld.x - x > 2.5) x += 5;
      if (z - this.camWorld.z > 2.5) z -= 5;
      if (this.camWorld.z - z > 2.5) z += 5;
      if (y < this.camWorld.y - 1.6) y += 2.8;
      if (y > this.camWorld.y + 1.2) y -= 2.8;
      this.dustPos[i * 3] = x;
      this.dustPos[i * 3 + 1] = y;
      this.dustPos[i * 3 + 2] = z;
    }
    (this.dust.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.dust.material as THREE.PointsMaterial).opacity = lit ? 0.35 * this.flameScale : 0.05;
    this.dust.geometry.setDrawRange(0, Math.round(70 * Math.min(1, s.fx.particles)));
    this.dust.visible = s.fx.particles > 0.01;
    this.emberPoints.visible = s.fx.particles > 0.01;
  }

/** Stone statues for the low-oil hallucination (never the Buddha). */
  setStatues(list: THREE.Object3D[]): void {
    this.statues = list;
  }

  /**
   * First person: forearm + torch on the camera. Third person: the torch (with its light and
   * shadow) moves into Vireak's right hand; the first-person arms are hidden.
   */
  setMode(mode: 'fpp' | 'tpp', socket: THREE.Object3D | null): void {
    if (mode === this.mode && socket === this.socket) return;
    this.mode = mode;
    this.socket = socket;
    if (mode === 'tpp' && socket) {
      socket.add(this.torchGroup);
      this.torchGroup.position.set(0, -0.02, 0.0);
      this.torchGroup.scale.setScalar(1.05);
      this.armGroup.visible = false;
    } else {
      this.rig.add(this.torchGroup);
      this.torchGroup.position.set(0, 0, 0);
      this.torchGroup.quaternion.identity();
      this.torchGroup.scale.setScalar(1);
      this.armGroup.visible = true;
    }
  }

  /**
   * Low-oil hallucinations (< 25 %, Chapter 2+): guardian statues turn toward you while unseen,
   * and a shadow figure flickers at the edge of the light. Never the Buddha.
   */
  private updateHallucinations(dt: number): void {
    const s = this.state;
    const active = s.chapter >= 2 && s.torchOil < 25 && s.mode === 'playing' && s.fx.hallucinations > 0.01;
    this.camera.getWorldPosition(this.camWorld);
    const fx = -Math.sin(s.player.yaw);
    const fz = -Math.cos(s.player.yaw);
    for (const st of this.statues) {
      const dx = st.position.x - this.camWorld.x;
      const dz = st.position.z - this.camWorld.z;
      const d = Math.hypot(dx, dz);
      const seen = (dx * fx + dz * fz) / Math.max(0.01, d) > 0.35;
      if (seen) continue;
      const rest = typeof st.userData.restYaw === 'number' ? (st.userData.restYaw as number) : 0;
      const want = active && d < 25 ? Math.atan2(-dx, -dz) : rest;
      let diff = want - st.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      st.rotation.y += diff * Math.min(1, dt * 2.5);
    }
    const mat = this.shadowFigure.material as THREE.SpriteMaterial;
    if (!active) {
      mat.opacity = 0;
      this.shadowFigure.visible = false;
      this.figureLife = 0;
      return;
    }
    this.figureTimer -= dt;
    if (this.figureTimer <= 0) {
      this.figureTimer = 6 + noise1(this.time * 0.37, 31) * 6;
      this.figureLife = 0.2;
      // peripheral angle, just beyond the light's reach
      const side = noise1(this.time * 1.7, 32) > 0.5 ? 1 : -1;
      const ang = s.player.yaw + side * (0.75 + noise1(this.time, 33) * 0.35);
      const r = 5.5 + noise1(this.time * 2.3, 34) * 2.5;
      this.tmpV.set(this.camWorld.x - Math.sin(ang) * r, 0, this.camWorld.z - Math.cos(ang) * r);
      this.shadowFigure.position.copy(this.tmpV);
    }
    this.figureLife = Math.max(0, this.figureLife - dt);
    // a brief silhouette at the edge of the light; it wavers slowly (3 Hz) rather than strobing
    mat.opacity = this.figureLife > 0 ? 0.85 * s.fx.hallucinations * (0.75 + 0.25 * Math.sin(this.time * 19)) : 0;
    this.shadowFigure.visible = this.figureLife > 0;
  }

  /** Shadow cube map size per quality preset (Low 256, Medium/High 512). */
  setShadowSize(size: number): void {
    if (this.light.shadow.mapSize.x === size) return;
    this.light.shadow.mapSize.set(size, size);
    this.light.shadow.map?.dispose();
    this.light.shadow.map = null;
  }

  /** Where the flame is, for the heat-shimmer pass. */
  flameWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    return this.flameGroup.getWorldPosition(out);
  }

  get flameStrength(): number {
    return this.state.torchLit ? this.flameScale : 0;
  }

  setVisible(v: boolean): void {
    this.rig.visible = v;
    this.torchGroup.visible = v;
    this.emberPoints.visible = v;
    this.dust.visible = v;
  }

  dispose(): void {
    this.camera.remove(this.rig);
    this.camera.remove(this.mirrorArm);
    this.torchGroup.removeFromParent();
    this.scene.remove(this.shadowFigure);
    this.scene.remove(this.emberPoints);
    this.scene.remove(this.dust);
    for (const d of this.disposables) d.dispose();
    this.light.dispose();
  }
}
