/**
 * PlayerModel — Vireak (វីរៈ), a young 16th-century Khmer royal guard, as an articulated rig of
 * named joints (THREE.Group hierarchy) animated procedurally: Idle, Walk, Sprint, Hide_Crouch,
 * Use_Mirror, Place_Ward. Also exports the shared rig helpers used by the Old Monk (and the
 * spring used for secondary motion of hair & cloth). Visible in third person only.
 */
import * as THREE from 'three';
import type { GameState } from '../core/GameState';
import { getSurface } from '../world/TextureFactory';

// =============================================================================================
// Shared rig helpers
// =============================================================================================

/** A named joint (pivot) parented to `parent` at local (x,y,z). */
export function joint(name: string, parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/** Tapered limb segment hanging down (−Y) from its joint, length `len`. */
export function limbGeometry(len: number, r0: number, r1: number, radial = 8): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, len, radial, 2);
  g.translate(0, -len / 2, 0);
  // round the ends a little so joints don't show hard rims
  const cap = new THREE.SphereGeometry(r0, radial, 4, 0, Math.PI * 2, 0, Math.PI / 2);
  cap.rotateX(0);
  return mergeSimple([g, cap]);
}

/** Merge geometries that all have position/normal/uv (no material groups). */
export function mergeSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of parts) n += g.getAttribute('position').count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of parts) {
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const nn = g.getAttribute('normal') as THREE.BufferAttribute;
    const u = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    for (let i = 0; i < p.count; i++) {
      pos.set([p.getX(i), p.getY(i), p.getZ(i)], (o + i) * 3);
      nor.set([nn.getX(i), nn.getY(i), nn.getZ(i)], (o + i) * 3);
      uv.set([u ? u.getX(i) : 0, u ? u.getY(i) : 0], (o + i) * 2);
    }
    o += p.count;
  }
  for (const g of geos) g.dispose();
  for (const g of parts) g.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

/** Bake a transform into a geometry (returns it). */
export function placed(g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz, 'YXZ');
  o.scale.set(sx, sy, sz);
  o.updateMatrix();
  return g.applyMatrix4(o.matrix);
}

/** Critically-damped-ish 1-D spring for secondary motion (hair, cloth tails). */
export class Spring {
  x = 0;
  v = 0;
  constructor(
    private readonly k = 60,
    private readonly damping = 9,
  ) {}

  update(target: number, dt: number): number {
    const a = (target - this.x) * this.k - this.v * this.damping;
    this.v += a * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

/** Add a cold fresnel rim so characters read as grounded rather than flat plastic. */
export function withRim<T extends THREE.MeshStandardMaterial>(mat: T, color: number, strength: number): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: new THREE.Color(color) };
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uRimColor;').replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float solRim = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 3.0);
      totalEmissiveRadiance += uRimColor * solRim * ${strength.toFixed(3)};`,
    );
  };
  mat.customProgramCacheKey = () => `rim${color}-${strength}`;
  return mat;
}

/**
 * Draw-call saver for rigs: turn the joint hierarchy into a real skeleton. Every joint (Group)
 * becomes a bone, and all unnamed single-material meshes merge into ONE SkinnedMesh per
 * (material, shadow, layers) — rigid skinning, weight 1 to the owning joint — bound at the rest
 * pose. The joints keep animating exactly as before; named meshes (spring tails) and `exclude`
 * subtrees (held props) stay as they are. Call once, after building, before any animation.
 */
export function skinRig(
  root: THREE.Object3D,
  track: (d: { dispose(): void }) => void,
  exclude: readonly THREE.Object3D[] = [],
): THREE.SkinnedMesh[] {
  root.updateMatrixWorld(true);
  const bones: THREE.Object3D[] = [];
  const parts: { mesh: THREE.Mesh; bone: number }[] = [];
  const visit = (o: THREE.Object3D) => {
    if (exclude.includes(o)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      if (!m.name && !Array.isArray(m.material) && o.parent) parts.push({ mesh: m, bone: bones.indexOf(o.parent) });
      return;
    }
    bones.push(o);
    for (const c of [...o.children]) visit(c);
  };
  visit(root);
  const groups = new Map<string, { mat: THREE.Material; cast: boolean; mask: number; items: { mesh: THREE.Mesh; bone: number }[] }>();
  for (const p of parts) {
    const mat = p.mesh.material as THREE.Material;
    const key = `${mat.uuid}|${p.mesh.castShadow ? 1 : 0}|${p.mesh.layers.mask}`;
    const g = groups.get(key) ?? { mat, cast: p.mesh.castShadow, mask: p.mesh.layers.mask, items: [] };
    g.items.push(p);
    groups.set(key, g);
  }
  // Bones need no special type: the skeleton only reads matrixWorld, which the scene keeps fresh.
  const skeleton = new THREE.Skeleton(bones as THREE.Bone[]);
  track(skeleton);
  const rootInverse = root.matrixWorld.clone().invert();
  const rel = new THREE.Matrix4();
  const out: THREE.SkinnedMesh[] = [];
  for (const g of groups.values()) {
    const geos: THREE.BufferGeometry[] = [];
    const spans: { count: number; bone: number }[] = [];
    for (const { mesh, bone } of g.items) {
      const geo = mesh.geometry.clone().applyMatrix4(rel.multiplyMatrices(rootInverse, mesh.matrixWorld));
      spans.push({ count: geo.index ? geo.index.count : geo.getAttribute('position').count, bone });
      geos.push(geo);
      mesh.removeFromParent();
    }
    const merged = mergeSimple(geos);
    const n = merged.getAttribute('position').count;
    const index = new Uint16Array(n * 4);
    const weight = new Float32Array(n * 4);
    let o = 0;
    for (const s of spans) {
      for (let i = 0; i < s.count; i++, o++) {
        index[o * 4] = s.bone;
        weight[o * 4] = 1;
      }
    }
    merged.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4));
    merged.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));
    track(merged);
    const sm = new THREE.SkinnedMesh(merged, g.mat);
    sm.castShadow = g.cast;
    sm.layers.mask = g.mask;
    root.add(sm);
    sm.updateMatrixWorld(true);
    sm.bind(skeleton, sm.matrixWorld.clone());
    // rest-pose bounds padded for the widest pose (reach, crouch); computed once, so culling
    // (especially in the 6 torch shadow faces) costs nothing per frame
    merged.computeBoundingSphere();
    sm.boundingSphere = merged.boundingSphere!.clone();
    sm.boundingSphere.radius += 0.6;
    out.push(sm);
  }
  return out;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// =============================================================================================
// Vireak
// =============================================================================================

export class PlayerModel {
  readonly group = new THREE.Group();
  /** Torch mounts here in third person. */
  readonly rightHandSocket: THREE.Group;
  /** Bronze Mirror mounts here in third person. */
  readonly leftHandSocket: THREE.Group;
  private readonly j: Record<string, THREE.Group> = {};
  private readonly disposables: { dispose(): void }[] = [];
  private readonly mirror: THREE.Group;
  private phase = 0;
  private time = 0;
  private kneelBlend = 0;
  private mirrorBlend = 0;
  private crouchBlend = 0;
  private readonly hairSpring = new Spring(45, 6);
  private readonly clothSpring = new Spring(60, 8);
  private lastYaw = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly state: GameState,
  ) {
    const clothMaps = getSurface('cloth');
    const mk = (color: number, rough: number, map = false, rim = 0.18) =>
      this.track(
        withRim(
          new THREE.MeshStandardMaterial({ color, roughness: rough, map: map ? clothMaps.map : null, bumpMap: map ? clothMaps.bumpMap : null, bumpScale: 0.5 }),
          0x6a8aa8,
          rim,
        ),
      );
    const skin = mk(0x8a5a3c, 0.62, false, 0.22);
    const tunic = mk(0x3a3e66, 0.9, true);
    const kben = mk(0x6a4a2c, 0.9, true);
    const sash = mk(0x8a1e18, 0.85, true);
    const hair = mk(0x0a0806, 0.5, false, 0.1);
    const gold = this.track(new THREE.MeshStandardMaterial({ color: 0xc9973a, roughness: 0.35, metalness: 0.6 }));
    const sandal = mk(0x3a2414, 0.9);

    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D) => {
      // Vireak carries the only shadow-casting light in his own hand: his body casts no torch shadow
      const m = new THREE.Mesh(this.track(geo), mat);
      m.castShadow = false;
      parent.add(m);
      return m;
    };

    // ---- skeleton ----
    const J = this.j;
    J.pelvis = joint('pelvis', this.group, 0, 0.95, 0);
    J.spine = joint('spine', J.pelvis, 0, 0.08, 0);
    J.chest = joint('chest', J.spine, 0, 0.26, 0);
    J.neck = joint('neck', J.chest, 0, 0.28, 0);
    J.head = joint('head', J.neck, 0, 0.08, 0);
    for (const [side, sx] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      J[`shoulder${side}`] = joint(`shoulder${side}`, J.chest, sx * 0.2, 0.2, 0);
      J[`elbow${side}`] = joint(`elbow${side}`, J[`shoulder${side}`]!, 0, -0.29, 0);
      J[`wrist${side}`] = joint(`wrist${side}`, J[`elbow${side}`]!, 0, -0.26, 0);
      J[`hip${side}`] = joint(`hip${side}`, J.pelvis, sx * 0.1, -0.04, 0);
      J[`knee${side}`] = joint(`knee${side}`, J[`hip${side}`]!, 0, -0.44, 0);
      J[`ankle${side}`] = joint(`ankle${side}`, J[`knee${side}`]!, 0, -0.43, 0);
    }

    // ---- body meshes ----
    // tunic (Av): torso with a slight flare, short sleeves
    mesh(placed(new THREE.CylinderGeometry(0.17, 0.15, 0.5, 14, 2), 0, 0.17, 0, 0, 0, 0, 1, 1, 0.72), tunic, J.spine);
    mesh(placed(new THREE.SphereGeometry(0.175, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.4, 0, 0, 0, 0, 1.05, 0.55, 0.74), tunic, J.spine);
    // sash with a hanging tail
    mesh(placed(new THREE.TorusGeometry(0.155, 0.03, 6, 18), 0, -0.02, 0, Math.PI / 2, 0, 0, 1, 0.72, 1), sash, J.spine);
    const sashTail = mesh(placed(new THREE.BoxGeometry(0.07, 0.32, 0.02), 0, -0.16, 0), sash, joint('sashTail', J.spine, 0.06, -0.03, 0.11));
    sashTail.name = 'sashTail';
    // Chong Kben: wrapped lower garment, pulled through between the legs (bulky around hips & thighs)
    mesh(placed(new THREE.CylinderGeometry(0.19, 0.2, 0.26, 14, 1), 0, -0.08, 0, 0, 0, 0, 1, 1, 0.78), kben, J.pelvis);
    // neck & head
    mesh(limbGeometry(0.1, 0.05, 0.055), skin, J.neck).position.y = 0.08;
    const head = new THREE.Group();
    J.head.add(head);
    mesh(placed(new THREE.SphereGeometry(0.105, 16, 12), 0, 0.1, 0.005, 0, 0, 0, 0.9, 1.08, 0.98), skin, head);
    mesh(placed(new THREE.SphereGeometry(0.07, 12, 8), 0, 0.045, 0.03, 0, 0, 0, 0.92, 0.9, 0.88), skin, head);
    mesh(placed(new THREE.ConeGeometry(0.016, 0.045, 6), 0, 0.1, 0.105, 0.5, 0, 0), skin, head);
    for (const sx of [-1, 1]) mesh(placed(new THREE.SphereGeometry(0.022, 8, 6), sx * 0.098, 0.1, 0, 0, 0, 0, 0.4, 1.2, 0.7), skin, head);
    // hair cap, top knot, headband
    mesh(placed(new THREE.SphereGeometry(0.11, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 0.12, -0.01, -0.25, 0, 0, 0.94, 1, 1), hair, head);
    const knot = joint('hairKnot', head, 0, 0.2, -0.05);
    mesh(placed(new THREE.SphereGeometry(0.045, 10, 8), 0, 0.02, 0), hair, knot);
    mesh(placed(new THREE.TorusGeometry(0.104, 0.012, 6, 20), 0, 0.15, 0, Math.PI / 2 + 0.12, 0, 0), sash, head);
    mesh(placed(new THREE.SphereGeometry(0.018, 6, 5), 0, 0.165, 0.1), gold, head);
    const bandTail = mesh(placed(new THREE.BoxGeometry(0.03, 0.18, 0.006), 0, -0.09, 0), sash, joint('bandTail', head, 0.02, 0.15, -0.1));
    bandTail.name = 'bandTail';

    // arms & legs
    for (const side of ['L', 'R'] as const) {
      mesh(limbGeometry(0.29, 0.052, 0.045), skin, J[`shoulder${side}`]!);
      mesh(placed(new THREE.CylinderGeometry(0.065, 0.06, 0.12, 10, 1), 0, -0.05, 0), tunic, J[`shoulder${side}`]!);
      mesh(limbGeometry(0.26, 0.043, 0.035), skin, J[`elbow${side}`]!);
      mesh(placed(new THREE.TorusGeometry(0.038, 0.008, 5, 12), 0, -0.2, 0, Math.PI / 2, 0, 0), gold, J[`elbow${side}`]!);
      mesh(placed(new THREE.SphereGeometry(0.042, 10, 8), 0, -0.04, 0.01, 0, 0, 0, 0.85, 1.25, 0.6), skin, J[`wrist${side}`]!);
      // thigh wrapped in Chong Kben, bare shin, sandal
      mesh(limbGeometry(0.44, 0.085, 0.065), kben, J[`hip${side}`]!);
      mesh(limbGeometry(0.43, 0.055, 0.04), skin, J[`knee${side}`]!);
      mesh(placed(new THREE.BoxGeometry(0.09, 0.05, 0.22), 0, -0.03, 0.05), skin, J[`ankle${side}`]!);
      mesh(placed(new THREE.BoxGeometry(0.1, 0.018, 0.25), 0, -0.06, 0.05), sandal, J[`ankle${side}`]!);
    }
    this.rightHandSocket = joint('torchSocket', J.wristR!, 0, -0.05, 0.02);
    this.leftHandSocket = joint('mirrorSocket', J.wristL!, 0, -0.06, 0.02);
    // the Bronze Mirror held in the left hand (shown while using mirror vision)
    this.mirror = new THREE.Group();
    const bronze = this.track(new THREE.MeshStandardMaterial({ color: 0x9a7038, metalness: 0.75, roughness: 0.28, emissive: 0x1a1206 }));
    const disc = new THREE.Mesh(this.track(placed(new THREE.CylinderGeometry(0.11, 0.11, 0.015, 20), 0, 0, 0.0, Math.PI / 2, 0, 0)), bronze);
    this.mirror.add(disc);
    this.mirror.visible = false;
    this.leftHandSocket.add(this.mirror);

    skinRig(this.group, (d) => this.track(d), [this.mirror]);
    this.group.visible = false;
    scene.add(this.group);
  }

  private track<T extends { dispose(): void }>(d: T): T {
    this.disposables.push(d);
    return d;
  }

  setVisible(v: boolean): void {
    this.group.visible = v;
  }

  /** Pose the rig from the player's state. */
  update(dt: number, groundY: number): void {
    const s = this.state;
    const p = s.player;
    const J = this.j;
    this.time += dt;
    const t = this.time;
    this.group.position.set(p.x, groundY, p.z);
    this.group.rotation.y = p.yaw + Math.PI;
    const yawRate = dt > 0 ? Math.atan2(Math.sin(p.yaw - this.lastYaw), Math.cos(p.yaw - this.lastYaw)) / dt : 0;
    this.lastYaw = p.yaw;

    const speed = p.moving ? p.speed : 0;
    const sprint = p.sprinting ? 1 : 0;
    this.phase += dt * speed * (sprint ? 1.6 : 1.9);
    const stride = Math.min(1, speed / 3.1) * (sprint ? 0.75 : 0.5);
    const sw = Math.sin(this.phase);
    this.kneelBlend += ((p.kneel > 0 ? 1 : 0) - this.kneelBlend) * Math.min(1, dt * 8);
    this.mirrorBlend += ((s.mirrorVision ? 1 : 0) - this.mirrorBlend) * Math.min(1, dt * 6);
    this.crouchBlend += ((p.isHidden ? 1 : 0) - this.crouchBlend) * Math.min(1, dt * 6);
    const breathe = Math.sin(t * 1.6) * 0.012;

    // pelvis bob & lean (forward lean when sprinting, crouch/kneel lowers)
    const bob = Math.abs(Math.cos(this.phase)) * 0.035 * Math.min(1, speed / 3);
    const lower = this.kneelBlend * 0.42 + this.crouchBlend * 0.32;
    J.pelvis!.position.y = 0.95 + bob - lower;
    J.pelvis!.rotation.y = sw * 0.08 * stride;
    J.spine!.rotation.x = 0.06 + sprint * 0.22 + this.kneelBlend * 0.25 + this.crouchBlend * 0.35 + breathe;
    J.chest!.rotation.y = -sw * 0.12 * stride;
    J.chest!.scale.set(1 + breathe * 0.6, 1, 1 + breathe);
    J.head!.rotation.x = -0.06 - sprint * 0.12 - p.pitch * 0.4;
    J.head!.rotation.y = Math.sin(t * 0.4) * 0.05;

    // legs: swing + knee bend with foot planting (knee only bends on the forward swing)
    for (const [side, sgn] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      const s1 = Math.sin(this.phase + (sgn > 0 ? 0 : Math.PI));
      let hipX = -s1 * stride;
      let knee = Math.max(0, Math.sin(this.phase + (sgn > 0 ? 0 : Math.PI) + 1.2)) * stride * 1.4;
      // kneel (Place_Ward): left knee forward, right knee down
      hipX = lerp(hipX, sgn > 0 ? -1.45 : -0.15, this.kneelBlend);
      knee = lerp(knee, sgn > 0 ? 1.5 : 1.85, this.kneelBlend);
      // crouch (Hide_Crouch)
      hipX = lerp(hipX, -1.2, this.crouchBlend);
      knee = lerp(knee, 2.0, this.crouchBlend);
      J[`hip${side}`]!.rotation.x = hipX;
      J[`knee${side}`]!.rotation.x = knee;
      J[`ankle${side}`]!.rotation.x = -knee * 0.35 - hipX * 0.3;
    }

    // left arm: counter-swing, or raise the Bronze Mirror, or plant incense
    let lShoulderX = s1(this.phase) * stride * 0.9;
    let lElbow = -0.25 - stride * 0.4;
    lShoulderX = lerp(lShoulderX, -1.45, this.mirrorBlend);
    lElbow = lerp(lElbow, -0.55, this.mirrorBlend);
    J.shoulderL!.rotation.set(lShoulderX, 0, 0.12 - this.mirrorBlend * 0.2);
    J.elbowL!.rotation.x = lElbow;
    this.mirror.visible = this.mirrorBlend > 0.3;

    // right arm holds the torch raised in front; dips to plant a ward while kneeling
    const torchSway = Math.sin(t * 1.3) * 0.04 + sw * 0.05 * stride;
    let rShoulderX = -0.75 + torchSway - sprint * 0.2;
    let rElbow = -0.95;
    rShoulderX = lerp(rShoulderX, -0.6, this.kneelBlend);
    rElbow = lerp(rElbow, -0.2, this.kneelBlend);
    J.shoulderR!.rotation.set(rShoulderX, 0, -0.18);
    J.elbowR!.rotation.x = rElbow;
    J.wristR!.rotation.x = 0.45;

    // secondary motion: hair knot & headband tail lag behind turns and steps
    const hairLag = this.hairSpring.update(-yawRate * 0.04 + Math.cos(this.phase * 2) * 0.05 * stride, dt);
    const knot = this.group.getObjectByName('hairKnot');
    if (knot) knot.rotation.z = Math.max(-0.5, Math.min(0.5, hairLag));
    const band = this.group.getObjectByName('bandTail')?.parent;
    if (band) band.rotation.set(0.3 + speed * 0.08 + Math.sin(t * 3) * 0.05, 0, hairLag * 1.5);
    const cloth = this.clothSpring.update(sw * 0.2 * stride + sprint * 0.35, dt);
    const sash = this.group.getObjectByName('sashTail')?.parent;
    if (sash) sash.rotation.x = Math.max(-0.2, cloth);
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}

/** sin helper kept separate for readability in the arm swing. */
function s1(phase: number): number {
  return Math.sin(phase);
}
