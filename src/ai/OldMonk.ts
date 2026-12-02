/**
 * OldMonk — តាអាចារ្យ, the elderly monk by the pavilion. An articulated rig (shared helpers from
 * PlayerModel): breathing, head-tracking toward the player within limits, a Sampeah (សំពះ)
 * greeting with palms pressed together, nods while speaking. Owns his conversation choice and
 * the Rosary → Blessed Katha Amulet side quest. His pavilion is holy ground (see MapBuilder).
 */
import * as THREE from 'three';
import type { GameState } from '../core/GameState';
import { SHADOW_LAYER } from '../core/GameEngine';
import { joint, limbGeometry, placed, skinRig, withRim } from '../player/PlayerModel';
import {
  MONK_BLESSING_DIALOGUE,
  MONK_DIALOGUE,
  MONK_REPEAT_DIALOGUE,
  MONK_ROSARY_DIALOGUE,
  STRINGS,
  type DialogueLine,
} from '../puzzles/LoreData';
import { getSurface } from '../world/TextureFactory';

export const MONK_POSITION = { x: -6, z: 26 } as const;
const REST_YAW = Math.atan2(6, 12);

export type MonkTopic = 'first' | 'rosary' | 'blessing' | 'repeat';

/** Pure: which conversation the monk has now (unit-tested). */
export function monkTopic(s: Pick<GameState, 'rosary' | 'flags'>): MonkTopic {
  if (!s.flags.talkedToMonk) return 'first';
  if (s.rosary && !s.flags.rosaryReturned && !s.flags.ritualStarted) return 'rosary';
  if (s.flags.rosaryReturned) return 'blessing';
  return 'repeat';
}

export class OldMonk {
  readonly group = new THREE.Group();
  private readonly j: Record<string, THREE.Group> = {};
  private readonly disposables: { dispose(): void }[] = [];
  private readonly offs: (() => void)[] = [];
  private time = 0;
  private sampeah = 0;
  private greeted = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly state: GameState,
  ) {
    this.build();
    this.group.position.set(MONK_POSITION.x, 0, MONK_POSITION.z);
    this.group.rotation.y = REST_YAW;
    scene.add(this.group);
    this.offs.push(state.events.on('openMonk', () => this.talk()));
  }

  private track<T extends { dispose(): void }>(d: T): T {
    this.disposables.push(d);
    return d;
  }

  private build(): void {
    const cloth = getSurface('cloth');
    const robe = this.track(withRim(new THREE.MeshStandardMaterial({ color: 0xd8802a, map: cloth.map, bumpMap: cloth.bumpMap, bumpScale: 0.4, roughness: 0.9, side: THREE.DoubleSide }), 0x8aa8c8, 0.16));
    const skin = this.track(withRim(new THREE.MeshStandardMaterial({ color: 0x7a5236, roughness: 0.65 }), 0x8aa8c8, 0.2));
    const white = this.track(new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.8 }));
    const beads = this.track(new THREE.MeshStandardMaterial({ color: 0x3a2214, roughness: 0.5 }));
    const staff = this.track(new THREE.MeshStandardMaterial({ color: 0x8a7a40, roughness: 0.8 }));
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D) => {
      // only the robe casts a torch shadow (one shadow draw per cube face, not one per limb)
      const m = new THREE.Mesh(this.track(geo), mat);
      m.castShadow = mat === robe;
      if (m.castShadow) m.layers.enable(SHADOW_LAYER);
      parent.add(m);
      return m;
    };
    const J = this.j;
    J.pelvis = joint('pelvis', this.group, 0, 0.9, 0);
    J.chest = joint('chest', J.pelvis, 0, 0.32, 0.02);
    J.neck = joint('neck', J.chest, 0, 0.26, 0.05);
    J.head = joint('head', J.neck, 0, 0.07, 0);
    // robe: long lathe from the shoulders to the ankles, with folds; the outer robe crosses the left shoulder
    const robeGeo = new THREE.LatheGeometry(
      [
        [0.02, -0.88],
        [0.3, -0.88],
        [0.31, -0.6],
        [0.27, -0.2],
        [0.24, 0.1],
        [0.22, 0.38],
        [0.19, 0.56],
        [0.1, 0.62],
      ].map(([r, y]) => new THREE.Vector2(r, y)),
      22,
    );
    {
      const p = robeGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getZ(i), p.getX(i));
        const y = p.getY(i);
        const fold = 1 + Math.sin(a * 11 + y * 3) * 0.04 * Math.max(0, 0.6 - y);
        p.setX(i, p.getX(i) * fold);
        p.setZ(i, p.getZ(i) * fold * 0.82);
      }
      robeGeo.computeVertexNormals();
    }
    add(robeGeo, robe, J.pelvis);
    add(placed(new THREE.BoxGeometry(0.2, 0.7, 0.05), -0.12, 0.25, 0.13, 0.05, 0, 0.35), robe, J.pelvis);
    add(placed(new THREE.SphereGeometry(0.105, 12, 8), 0.0, 0.06, 0.02, 0, 0, 0, 1.6, 0.6, 1.0), robe, J.chest);
    // head: shaved, elongated earlobes, heavy white brows, lowered eyes
    add(placed(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 8), 0, 0, 0), skin, J.neck);
    const H = J.head;
    add(placed(new THREE.SphereGeometry(0.115, 16, 12), 0, 0.11, 0, 0, 0, 0, 0.9, 1.06, 1), skin, H);
    add(placed(new THREE.SphereGeometry(0.075, 12, 8), 0, 0.05, 0.03, 0, 0, 0, 0.9, 0.95, 0.9), skin, H);
    add(placed(new THREE.ConeGeometry(0.018, 0.05, 6), 0, 0.1, 0.112, 0.5, 0, 0), skin, H);
    for (const sx of [-1, 1]) {
      add(placed(new THREE.SphereGeometry(0.03, 8, 6), sx * 0.105, 0.08, 0, 0, 0, 0, 0.4, 1.6, 0.8), skin, H);
      add(placed(new THREE.BoxGeometry(0.045, 0.011, 0.012), sx * 0.04, 0.15, 0.106, 0, 0, sx * -0.12), white, H);
      add(placed(new THREE.BoxGeometry(0.032, 0.006, 0.01), sx * 0.04, 0.128, 0.11), beads, H);
    }
    add(placed(new THREE.BoxGeometry(0.05, 0.006, 0.01), 0, 0.05, 0.11), beads, H);
    // arms: right shoulder bare, left in the robe
    for (const [side, sx] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      J[`shoulder${side}`] = joint(`shoulder${side}`, J.chest, sx * 0.19, 0.18, 0.02);
      J[`elbow${side}`] = joint(`elbow${side}`, J[`shoulder${side}`]!, 0, -0.28, 0);
      J[`hand${side}`] = joint(`hand${side}`, J[`elbow${side}`]!, 0, -0.25, 0);
      add(limbGeometry(0.28, 0.055, 0.045), side === 'L' ? robe : skin, J[`shoulder${side}`]!);
      add(limbGeometry(0.25, 0.045, 0.036), side === 'L' ? robe : skin, J[`elbow${side}`]!);
      add(placed(new THREE.SphereGeometry(0.042, 10, 8), 0, -0.035, 0, 0, 0, 0, 0.7, 1.3, 0.5), skin, J[`hand${side}`]!);
    }
    // prayer beads looped on the left wrist
    add(placed(new THREE.TorusGeometry(0.05, 0.009, 6, 16), 0, 0.02, 0, Math.PI / 2, 0, 0), beads, J.handL!);
    // bamboo walking staff leaning against him
    add(placed(new THREE.CylinderGeometry(0.018, 0.022, 1.8, 6), 0.34, 0.9, 0.2, 0.06, 0, -0.05), staff, this.group);
    skinRig(this.group, (d) => this.track(d));
  }

  /** Choose the conversation, apply quest effects, open the dialogue. */
  talk(): void {
    const s = this.state;
    const topic = monkTopic(s);
    let lines: readonly DialogueLine[];
    switch (topic) {
      case 'first':
        s.flags.talkedToMonk = true;
        s.flags.wardUnlocked = true;
        lines = MONK_DIALOGUE;
        break;
      case 'rosary':
        s.rosary = false;
        s.flags.rosaryReturned = true;
        s.amulet = true;
        s.toast(STRINGS.amuletReceived, 'save');
        s.events.emit('sfx', { name: 'shrine' });
        s.events.emit('rosaryReturned');
        lines = MONK_ROSARY_DIALOGUE;
        break;
      case 'blessing':
        lines = MONK_BLESSING_DIALOGUE;
        break;
      default:
        lines = s.chapter === 1 ? MONK_REPEAT_DIALOGUE : MONK_BLESSING_DIALOGUE;
    }
    this.sampeah = 2.6;
    s.speak(`monk:${topic}`);
    s.events.emit('openDialogue', { lines });
  }

  update(dt: number): void {
    const s = this.state;
    const J = this.j;
    this.time += dt;
    const t = this.time;
    const dx = s.player.x - MONK_POSITION.x;
    const dz = s.player.z - MONK_POSITION.z;
    const dist = Math.hypot(dx, dz);
    if (!this.greeted && dist < 5 && s.mode === 'playing') {
      this.greeted = true;
      this.sampeah = 2.6;
    }
    this.sampeah = Math.max(0, this.sampeah - dt);
    // body turns slowly toward a nearby visitor; the head leads within ±70°
    const want = dist < 9 ? Math.atan2(dx, dz) : REST_YAW;
    let d = want - this.group.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.group.rotation.y += d * Math.min(1, dt * 1.2);
    const headYaw = Math.max(-1.2, Math.min(1.2, d));
    J.head!.rotation.y += (headYaw - J.head!.rotation.y) * Math.min(1, dt * 4);
    const talking = s.dialogueSpeaker === 'monk';
    const listening = s.dialogueSpeaker === 'player';
    const nod = talking ? 0.08 + Math.sin(t * 7.5) * 0.045 + Math.sin(t * 3.1) * 0.03 : listening ? 0.12 + Math.sin(t * 1.2) * 0.02 : 0.06;
    J.head!.rotation.x += (nod - J.head!.rotation.x) * Math.min(1, dt * 8);
    // breathing and an elderly stoop
    const breathe = Math.sin(t * 1.3) * 0.015;
    J.chest!.rotation.x = 0.14 + breathe;
    J.chest!.scale.set(1 + breathe * 0.5, 1, 1 + breathe);
    // Sampeah: palms pressed together before the chest, a slight bow
    const sp = Math.min(1, this.sampeah / 0.4, (2.6 - this.sampeah) / 0.4 + (this.sampeah > 0 ? 0 : 0));
    const k = this.sampeah > 0 ? Math.min(1, sp) : 0;
    const gesture = talking ? Math.sin(t * 2.4) * 0.12 : 0;
    for (const [side, sx] of [
      ['L', 1],
      ['R', -1],
    ] as const) {
      const restX = side === 'R' ? -0.25 + gesture : -0.35;
      J[`shoulder${side}`]!.rotation.set(restX * (1 - k) + -0.55 * k, 0, sx * (0.1 * (1 - k) + -0.32 * k));
      J[`elbow${side}`]!.rotation.x = (side === 'L' ? -1.1 : -0.35 + gesture) * (1 - k) + -2.05 * k;
      J[`hand${side}`]!.rotation.set(0, 0, sx * 0.25 * k);
    }
    J.pelvis!.rotation.x = k * 0.12;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.scene.remove(this.group);
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
