/**
 * GameEngine — owns the WebGL renderer, scene, camera, global lighting, exp2 fog, the sky dome
 * (stars, drifting clouds, soft moon with halo, blood moon in Chapter 3), per-chapter atmosphere
 * transitions, and a small custom post chain built only from the `three` package:
 *   RenderPass (4× MSAA) → Sanitize → UnrealBloom (HDR emissives only: flames, eyes, moon) →
 *   Final (chapter grade, optional lens effects, ACES + sRGB, static 1-LSB dither).
 * Every effect strength comes from the live FxConfig (see VisualFx). Quality presets disable the
 * expensive parts first; adaptive resolution protects 60 FPS.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { getSprite } from '../world/TextureFactory';
import type { ColliderGrid } from '../world/MapBuilder';
import type { CameraMode, ChapterId, QualityPreset } from './GameState';
import { FX_PRESETS, LIGHTNING_MAX_GAIN, type FxConfig } from './VisualFx';

export type AtmosphereKey = ChapterId | 'title' | 'dawn' | 'curse';

interface Atmosphere {
  fog: number;
  density: number;
  skyTop: number;
  skyHorizon: number;
  hemiSky: number;
  hemiGround: number;
  hemi: number;
  moon: number;
  moonColor: number;
  /** sky moon disc colour (HDR multiplier applied in the shader) */
  moonDisc: number;
  stars: number;
  clouds: number;
  cloudColor: number;
  exposure: number;
  /** colour grade: lift (shadows), gain (highlights), saturation */
  lift: [number, number, number];
  gain: [number, number, number];
  saturation: number;
}

export const MOON_DIRECTION = new THREE.Vector3(-0.35, 0.55, -0.75).normalize();

export const ATMOSPHERES: Record<AtmosphereKey, Atmosphere> = {
  title: {
    fog: 0x0c1926, density: 0.02, skyTop: 0x02060c, skyHorizon: 0x10243a, hemiSky: 0x5a7ea8, hemiGround: 0x1a140e, hemi: 0.5, moon: 0.38, moonColor: 0x9ab8e0,
    moonDisc: 0xdde6f2, stars: 1, clouds: 0.55, cloudColor: 0x1a2a3c, exposure: 1.15, lift: [0.006, 0.011, 0.024], gain: [0.96, 1.0, 1.07], saturation: 0.86,
  },
  1: {
    fog: 0x0c1926, density: 0.022, skyTop: 0x02060c, skyHorizon: 0x10243a, hemiSky: 0x5a7ea8, hemiGround: 0x1a140e, hemi: 0.42, moon: 0.3, moonColor: 0x9ab8e0,
    moonDisc: 0xdde6f2, stars: 1, clouds: 0.55, cloudColor: 0x1a2a3c, exposure: 1.15, lift: [0.006, 0.011, 0.024], gain: [0.96, 1.0, 1.07], saturation: 0.86,
  },
  2: {
    fog: 0x04070a, density: 0.031, skyTop: 0x010203, skyHorizon: 0x060b10, hemiSky: 0x3a5068, hemiGround: 0x0c0a08, hemi: 0.3, moon: 0.13, moonColor: 0x7088a8,
    moonDisc: 0x8fa2b6, stars: 0.35, clouds: 0.85, cloudColor: 0x0a1218, exposure: 1.05, lift: [0.003, 0.009, 0.013], gain: [0.9, 1.0, 1.02], saturation: 0.72,
  },
  3: {
    fog: 0x1f0608, density: 0.027, skyTop: 0x0a0102, skyHorizon: 0x3a0a0c, hemiSky: 0x8a3030, hemiGround: 0x140606, hemi: 0.34, moon: 0.2, moonColor: 0xd06050,
    moonDisc: 0xff4a32, stars: 0.25, clouds: 0.6, cloudColor: 0x2a0808, exposure: 1.1, lift: [0.016, 0.003, 0.004], gain: [1.12, 0.92, 0.88], saturation: 0.9,
  },
  dawn: {
    fog: 0xc8905a, density: 0.014, skyTop: 0x5a7ab0, skyHorizon: 0xf0b070, hemiSky: 0xffd8a0, hemiGround: 0x4a3020, hemi: 1.4, moon: 1.6, moonColor: 0xffc880,
    moonDisc: 0xfff0d0, stars: 0, clouds: 0.5, cloudColor: 0xe8a878, exposure: 1.0, lift: [0.02, 0.012, 0.006], gain: [1.12, 1.04, 0.92], saturation: 1.0,
  },
  curse: {
    fog: 0x000000, density: 0.09, skyTop: 0x000000, skyHorizon: 0x0a0000, hemiSky: 0x200808, hemiGround: 0x000000, hemi: 0.1, moon: 0.0, moonColor: 0x400000,
    moonDisc: 0x600000, stars: 0, clouds: 1, cloudColor: 0x000000, exposure: 0.9, lift: [0.0, 0.0, 0.0], gain: [1.05, 0.55, 0.55], saturation: 0.4,
  },
};

export interface RenderStats {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  fps: number;
  renderScale: number;
  quality: QualityPreset;
}

/**
 * Fog keeps a clear radius around the camera: exp² fog only starts FOG_CLEAR metres out, so the
 * player's surroundings stay crisp while distance still dissolves into the night.
 */
export const FOG_CLEAR = 6;
{
  const before = 'float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );';
  const chunk = THREE.ShaderChunk.fog_fragment;
  if (chunk.includes(before)) {
    THREE.ShaderChunk.fog_fragment = chunk.replace(
      before,
      `float solFogD = max( 0.0, vFogDepth - ${FOG_CLEAR.toFixed(1)} ); float fogFactor = 1.0 - exp( - fogDensity * fogDensity * solFogD * solFogD );`,
    );
  }
}

/** Distance beyond which fog hides (1 − e^(−k²)) of anything, for a given density. */
export function fogReach(density: number, k: number): number {
  return density > 1e-5 ? FOG_CLEAR + k / density : Infinity;
}

/**
 * Near-camera fade for any transparent sprite / particle / mist material: invisible inside
 * `start` metres, fully visible beyond `end`. Points can also get an on-screen size cap (px).
 * Nothing transparent is ever drawn across the lens.
 */
export function softNear<T extends THREE.Material>(mat: T, start: number, end: number, maxPointPx = 0): T {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#ifdef USE_FOG
        diffuseColor.a *= smoothstep( ${start.toFixed(2)}, ${end.toFixed(2)}, vFogDepth );
      #endif
      #include <opaque_fragment>`,
    );
    if (maxPointPx > 0) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <logdepthbuf_vertex>',
        `gl_PointSize = min( gl_PointSize, ${maxPointPx.toFixed(1)} );
        #include <logdepthbuf_vertex>`,
      );
    }
  };
  mat.customProgramCacheKey = () => `softnear-${start}-${end}-${maxPointPx}`;
  return mat;
}

/** Bloom only picks up HDR emissives (flames, lantern bulbs, eyes, the moon), never lit surfaces. */
const BLOOM_THRESHOLD = 1.25;
const BLOOM_RADIUS = 0.22;

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDirt: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uGhost: { value: new THREE.Vector3(0.5, 0.5, 0) },
    uFlame: { value: new THREE.Vector3(0.7, 0.4, 0) },
    uLift: { value: new THREE.Vector3() },
    uGain: { value: new THREE.Vector3(1, 1, 1) },
    uSaturation: { value: 1 },
    uGrade: { value: 1 },
    uLens: { value: 0 },
    uCA: { value: 0 },
    uDistort: { value: 0.6 },
    uPulse: { value: 0 },
    uDither: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDirt;
    uniform float uTime, uAspect, uSaturation, uGrade, uLens, uCA, uDistort, uPulse, uDither;
    uniform vec3 uGhost, uFlame, uLift, uGain;
    varying vec2 vUv;
    float solHash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    void main() {
      vec2 uv = vUv;
      // lens (off in Clean): torch heat shimmer above the flame
      if (uLens > 0.001) {
        vec2 fd = (uv - uFlame.xy) * vec2(uAspect, 1.0);
        float heat = uLens * uFlame.z * smoothstep(0.16, 0.0, length(fd - vec2(0.0, 0.07))) * step(0.0, fd.y + 0.02);
        uv += vec2(sin(uv.y * 90.0 - uTime * 9.0), cos(uv.x * 70.0 + uTime * 7.0)) * 0.0022 * heat;
      }
      // distortion field around the spirit (local to her on screen, never the whole frame)
      vec2 gd = (uv - uGhost.xy) * vec2(uAspect, 1.0);
      float r = length(gd);
      float infl = clamp(uGhost.z * smoothstep(0.42, 0.0, r) + uPulse * smoothstep(0.9, 0.0, r), 0.0, 1.5) * uDistort;
      if (infl > 0.001) {
        uv += (uv - uGhost.xy) * infl * 0.025 * sin(uTime * 5.0 + r * 38.0);
        uv += vec2(sin(uv.y * 55.0 + uTime * 4.0), cos(uv.x * 48.0 - uTime * 3.0)) * 0.0016 * infl;
      }
      float ca = 0.0009 * uCA + infl * 0.006;
      vec3 col;
      if (ca > 0.00002) {
        vec2 dir = uv - 0.5;
        col.r = texture2D(tDiffuse, uv + dir * ca).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv - dir * ca).b;
      } else {
        col = texture2D(tDiffuse, uv).rgb;
      }
      // lens dirt lit by nearby bright light (off in Clean)
      if (uLens > 0.001) {
        vec3 glow = vec3(0.0);
        for (int i = 0; i < 6; i++) {
          float a = float(i) * 1.0472;
          glow += max(texture2D(tDiffuse, vUv + vec2(cos(a), sin(a) * uAspect) * 0.09).rgb - 0.9, 0.0);
        }
        col += texture2D(tDirt, vUv).rgb * uLens * 0.35 * dot(glow, vec3(0.333)) * 0.6;
      }
      // grade (scene-linear, before tone mapping): saturation, lift shadows to moon-blue, gain
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 graded = mix(vec3(l), col, uSaturation);
      graded = graded * uGain + uLift * (1.0 - clamp(l * 6.0, 0.0, 1.0));
      col = mix(col, graded, uGrade);
      // cold desaturation right around her
      col = mix(col, vec3(l) * vec3(0.8, 0.95, 1.1), clamp(infl * 0.45, 0.0, 0.6));
      gl_FragColor = vec4(col, 1.0);
      // this is the last pass: tone map + encode here (no separate output pass) …
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      // … then a STATIC ±½-LSB dither (pixel hash, no time term) so dark fog gradients don't band
      gl_FragColor.rgb += (solHash(gl_FragCoord.xy) - 0.5) * uDither / 255.0;
    }`,
};

const SanitizeShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
      gl_FragColor = vec4(min(c.rgb, vec3(48.0)), c.a);
    }`,
};

/** Render layer used only by the torch's shadow pass (merged depth proxies + dynamic casters). */
export const SHADOW_LAYER = 1;

export class GameEngine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly hemi: THREE.HemisphereLight;
  readonly moon: THREE.DirectionalLight;
  readonly fog: THREE.FogExp2;
  private readonly sky: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private current: Atmosphere;
  private target: Atmosphere;
  private blend = 1;
  private blendSpeed = 0.5;
  private readonly cA = new THREE.Color();
  private readonly cB = new THREE.Color();
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fps = 60;
  private time = 0;
  private flash = 0;
  private pulse = 0;
  /** Live effect strengths (main.ts points this at GameState.fx). */
  fx: FxConfig = { ...FX_PRESETS.clean };
  private baseDensity = 0.02;
  private appliedScale = 1;
  // post
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private grade: ShaderPass | null = null;
  private quality: QualityPreset = 'medium';
  private renderScale = 1;
  private adaptive = true;
  private slowTime = 0;
  private fastTime = 0;
  private readonly onResize = () => this.resize();

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    // the post chain calls render() several times per frame: count the whole frame
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / Math.max(1, window.innerHeight), 0.15, 220);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.current = { ...ATMOSPHERES.title };
    this.target = this.current;
    this.fog = new THREE.FogExp2(this.current.fog, this.current.density);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(this.current.fog);

    this.hemi = new THREE.HemisphereLight(this.current.hemiSky, this.current.hemiGround, this.current.hemi);
    this.scene.add(this.hemi);
    this.moon = new THREE.DirectionalLight(this.current.moonColor, this.current.moon);
    this.moon.position.copy(MOON_DIRECTION).multiplyScalar(80);
    this.moon.castShadow = false;
    this.scene.add(this.moon);

    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color(this.current.skyTop) },
        horizon: { value: new THREE.Color(this.current.skyHorizon) },
        fogColor: { value: new THREE.Color(this.current.fog) },
        moonDir: { value: MOON_DIRECTION.clone() },
        moonColor: { value: new THREE.Color(this.current.moonDisc) },
        cloudColor: { value: new THREE.Color(this.current.cloudColor) },
        stars: { value: this.current.stars },
        clouds: { value: this.current.clouds },
        time: { value: 0 },
        flash: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top, horizon, fogColor, moonDir, moonColor, cloudColor;
        uniform float stars, clouds, time, flash;
        varying vec3 vDir;
        float h21(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453); }
        float h31(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        float vn(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
        }
        float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 c = mix(horizon, top, smoothstep(0.0, 0.55, h));
          // stars (hash grid on the direction), twinkling, hidden by clouds below
          vec3 sd = d * 260.0;
          vec3 cell = floor(sd);
          float sh = h31(cell);
          float star = step(0.9972, sh) * smoothstep(0.42, 0.0, length(fract(sd) - 0.5));
          star *= 0.55 + 0.45 * sin(time * (1.5 + sh * 4.0) + sh * 80.0);
          // clouds on a virtual plane, slowly drifting
          vec2 cp = d.xz / max(h + 0.22, 0.05) * 1.6 + vec2(time * 0.008, time * 0.003);
          float cl = smoothstep(0.42, 0.82, fbm(cp)) * clouds * smoothstep(0.0, 0.3, h);
          // moon: disc + wide soft halo (HDR so bloom catches it)
          float md = dot(d, moonDir);
          float disc = smoothstep(0.99935, 0.99955, md);
          float crater = 0.85 + 0.15 * vn(d.xy * 900.0);
          float halo = pow(max(md, 0.0), 220.0) * 0.6 + pow(max(md, 0.0), 24.0) * 0.12 + pow(max(md, 0.0), 4.0) * 0.03;
          c += vec3(0.75, 0.82, 1.0) * star * stars * smoothstep(0.04, 0.3, h) * (1.0 - cl);
          c += moonColor * (disc * crater * 2.6 * (1.0 - cl * 0.8) + halo * (1.0 - cl * 0.35));
          // clouds lit from behind by the moon
          vec3 cloudLit = cloudColor + moonColor * (pow(max(md, 0.0), 12.0) * 0.5 + 0.04);
          c = mix(c, cloudLit, cl * 0.88);
          c += vec3(0.6, 0.66, 0.8) * flash * (0.4 + cl);
          c = mix(fogColor, c, smoothstep(-0.05, 0.22, h));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(120, 32, 16), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);

    window.addEventListener('resize', this.onResize);
  }

  // =============================================================================================
  // Quality / post-processing
  // =============================================================================================

  /** Low: direct render. Medium: half-resolution bloom. High: full-resolution bloom. All at native DPR (≤ 2). */
  setQuality(preset: QualityPreset, adaptive: boolean): void {
    this.adaptive = adaptive;
    if (preset === this.quality && (this.composer !== null) === (preset !== 'low')) return;
    this.quality = preset;
    this.renderScale = 1;
    this.disposeComposer();
    if (preset !== 'low') {
      const composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }));
      // The scene is drawn into the composer's read buffer: give that one 4× MSAA. (Without
      // this the post chain has no antialiasing at all and every edge shimmers.)
      composer.renderTarget2.samples = 4;
      composer.addPass(new RenderPass(this.scene, this.camera));
      // one bad pixel (NaN/Inf from any shader) would be smeared over the whole frame by the
      // bloom blur — scrub it and clamp extreme HDR before bloom
      composer.addPass(new ShaderPass(SanitizeShader));
      const size = new THREE.Vector2(window.innerWidth, window.innerHeight);
      const bloom = new UnrealBloomPass(size, this.fx.bloom, BLOOM_RADIUS, BLOOM_THRESHOLD);
      composer.addPass(bloom);
      const grade = new ShaderPass(FinalShader);
      const dirt = getSprite('dirt');
      (grade.uniforms.tDirt as { value: THREE.Texture | null }).value = dirt;
      composer.addPass(grade);
      this.composer = composer;
      this.bloom = bloom;
      this.grade = grade;
    }
    this.resize();
  }

  private disposeComposer(): void {
    if (!this.composer) return;
    this.bloom?.dispose();
    this.grade?.material.dispose();
    this.composer.dispose();
    this.composer = null;
    this.bloom = null;
    this.grade = null;
  }

  /**
   * Feed real frame time (ms) for adaptive resolution. Full resolution is the default; the scale
   * only drops (to 0.75 at most) after 2 s below 50 FPS, and climbs back after 6 s above 58 FPS.
   */
  adapt(frameMs: number): void {
    if (!this.adaptive) return;
    const dt = Math.min(frameMs, 100) / 1000;
    if (frameMs > 1000 / 50) {
      this.slowTime += dt;
      this.fastTime = 0;
    } else if (frameMs < 1000 / 58) {
      this.fastTime += dt;
      this.slowTime = 0;
    }
    if (this.slowTime > 2 && this.renderScale > 0.75) {
      this.renderScale = Math.max(0.75, this.renderScale - 0.05);
      this.slowTime = 0;
      this.resize();
    } else if (this.fastTime > 6 && this.renderScale < 1) {
      this.renderScale = Math.min(1, this.renderScale + 0.05);
      this.fastTime = 0;
      this.resize();
    }
  }

  /** Screen-space position (uv) + strength of the spirit's distortion field. */
  setGhostScreen(u: number, v: number, strength: number): void {
    const g = this.grade?.uniforms.uGhost?.value as THREE.Vector3 | undefined;
    g?.set(u, v, strength);
  }

  /** Screen-space position (uv) + strength of the torch heat shimmer. */
  setFlameScreen(u: number, v: number, strength: number): void {
    const f = this.grade?.uniforms.uFlame?.value as THREE.Vector3 | undefined;
    f?.set(u, v, strength);
  }

  /** Lightning envelope (0..1): a gentle brightness pulse of the moon/sky fill, never a white frame. */
  setFlash(v: number): void {
    this.flash = v;
  }

  // ---- third-person spring arm ----
  private armLen = 2.6;
  private readonly rigFwd = new THREE.Vector3();

  /**
   * Camera rig. FPP: the player controller already placed the camera at eye height (1.65 m).
   * TPP: over-the-shoulder spring arm (distance 2.6, height 1.85, right offset 0.55) that pulls in
   * toward the shoulder when walls, huts or bamboo would block it, and eases back out.
   */
  updateCameraRig(mode: CameraMode, px: number, pz: number, ground: number, yaw: number, pitch: number, colliders: ColliderGrid | null, dt: number): void {
    if (mode === 'fpp') {
      this.armLen = 0.6;
      return;
    }
    const cp = Math.cos(pitch);
    this.rigFwd.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const pivotX = px + rx * 0.55;
    const pivotZ = pz + rz * 0.55;
    const pivotY = ground + 1.85;
    const want = 2.6;
    let clear = want;
    if (colliders) {
      const blocked = (len: number) =>
        colliders.segmentBlocked(px, pz, pivotX - this.rigFwd.x * len, pivotZ - this.rigFwd.z * len, 0.22, (b) => b.mask === 'all');
      if (blocked(want)) {
        let lo = 0;
        let hi = want;
        for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) / 2;
          if (blocked(mid)) hi = mid;
          else lo = mid;
        }
        clear = Math.max(0.25, lo);
      }
    }
    // snap in immediately when blocked, ease back out smoothly
    this.armLen = clear < this.armLen ? clear : this.armLen + (clear - this.armLen) * Math.min(1, dt * 3);
    this.camera.position.set(pivotX - this.rigFwd.x * this.armLen, Math.max(ground + 0.35, pivotY - this.rigFwd.y * this.armLen), pivotZ - this.rigFwd.z * this.armLen);
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
  }

  /** One-shot ripple of the distortion field (she vanished). */
  pulseDistortion(): void {
    this.pulse = 1;
  }

  setFov(fov: number): void {
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  // =============================================================================================
  // Atmosphere
  // =============================================================================================

  /** Begin a smooth transition to a new atmosphere (instant if requested). */
  setAtmosphere(key: AtmosphereKey, instant = false, seconds = 4): void {
    this.target = ATMOSPHERES[key];
    if (instant) {
      this.current = { ...this.target };
      this.blend = 1;
      this.apply(this.current);
    } else {
      this.blend = 0;
      this.blendSpeed = 1 / Math.max(0.1, seconds);
    }
  }

  private apply(a: Atmosphere): void {
    this.fog.color.setHex(a.fog);
    this.baseDensity = a.density;
    this.applyFog();
    (this.scene.background as THREE.Color).setHex(a.fog);
    this.hemi.color.setHex(a.hemiSky);
    this.hemi.groundColor.setHex(a.hemiGround);
    this.hemi.intensity = a.hemi;
    this.moon.intensity = a.moon;
    this.moon.color.setHex(a.moonColor);
    this.renderer.toneMappingExposure = a.exposure;
    const u = this.skyMat.uniforms;
    (u.top!.value as THREE.Color).setHex(a.skyTop);
    (u.horizon!.value as THREE.Color).setHex(a.skyHorizon);
    (u.fogColor!.value as THREE.Color).setHex(a.fog);
    (u.moonColor!.value as THREE.Color).setHex(a.moonDisc);
    (u.cloudColor!.value as THREE.Color).setHex(a.cloudColor);
    u.stars!.value = a.stars;
    u.clouds!.value = a.clouds;
    if (this.grade) {
      const g = this.grade.uniforms;
      (g.uLift!.value as THREE.Vector3).set(...a.lift);
      (g.uGain!.value as THREE.Vector3).set(...a.gain);
      g.uSaturation!.value = a.saturation;
    }
  }

  /** Fog density = chapter base × fx.fog; the far plane sits where fog is > 99.8 % opaque. */
  private applyFog(): void {
    const density = this.baseDensity * this.fx.fog;
    this.fog.density = density;
    const far = Math.max(40, Math.min(220, fogReach(density, 2.6)));
    if (Math.abs(far - this.camera.far) > 1) {
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
  }

  private lerpHex(a: number, b: number, t: number): number {
    this.cA.setHex(a);
    this.cB.setHex(b);
    return this.cA.lerp(this.cB, t).getHex();
  }

  private lerp3(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  update(dt: number): void {
    this.time += dt;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt * this.blendSpeed);
      const t = this.blend;
      const c = this.current;
      const g = this.target;
      const mixed: Atmosphere = {
        fog: this.lerpHex(c.fog, g.fog, t),
        density: c.density + (g.density - c.density) * t,
        skyTop: this.lerpHex(c.skyTop, g.skyTop, t),
        skyHorizon: this.lerpHex(c.skyHorizon, g.skyHorizon, t),
        hemiSky: this.lerpHex(c.hemiSky, g.hemiSky, t),
        hemiGround: this.lerpHex(c.hemiGround, g.hemiGround, t),
        hemi: c.hemi + (g.hemi - c.hemi) * t,
        moon: c.moon + (g.moon - c.moon) * t,
        moonColor: this.lerpHex(c.moonColor, g.moonColor, t),
        moonDisc: this.lerpHex(c.moonDisc, g.moonDisc, t),
        stars: c.stars + (g.stars - c.stars) * t,
        clouds: c.clouds + (g.clouds - c.clouds) * t,
        cloudColor: this.lerpHex(c.cloudColor, g.cloudColor, t),
        exposure: c.exposure + (g.exposure - c.exposure) * t,
        lift: this.lerp3(c.lift, g.lift, t),
        gain: this.lerp3(c.gain, g.gain, t),
        saturation: c.saturation + (g.saturation - c.saturation) * t,
      };
      this.apply(mixed);
      if (this.blend >= 1) this.current = { ...g, lift: [...g.lift], gain: [...g.gain] };
    } else if (this.grade && (this.grade.uniforms.uSaturation!.value as number) !== this.current.saturation) {
      this.apply(this.current);
    }
    const fx = this.fx;
    this.applyFog();
    if (fx.renderScale !== this.appliedScale) {
      this.appliedScale = fx.renderScale;
      this.resize();
    }
    // lightning: the moonlit fill (hemisphere + moon) swells by at most +30 %; torch-lit areas
    // and the HUD never flash
    const gain = this.flash * LIGHTNING_MAX_GAIN * fx.lightning;
    // (while blending, apply() has just written the unscaled values this frame)
    const base = this.blend < 1 ? this.hemi.intensity : this.current.hemi;
    const moonBase = this.blend < 1 ? this.moon.intensity : this.current.moon;
    this.hemi.intensity = base * (1 + gain);
    this.moon.intensity = moonBase * (1 + gain);
    this.skyMat.uniforms.time!.value = this.time;
    this.skyMat.uniforms.flash!.value = this.flash * fx.lightning * 0.15;
    this.pulse = Math.max(0, this.pulse - dt * 1.2);
    if (this.bloom) {
      this.bloom.enabled = fx.bloom > 0.001;
      this.bloom.strength = fx.bloom;
    }
    if (this.grade) {
      const u = this.grade.uniforms;
      u.uTime!.value = this.time;
      u.uPulse!.value = this.pulse;
      u.uGrade!.value = fx.grade;
      u.uLens!.value = fx.lens;
      u.uCA!.value = fx.chromatic;
      u.uDistort!.value = fx.hallucinations;
      u.uDither!.value = fx.dither;
    }
    this.sky.position.copy(this.camera.position);
    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 1) {
      this.fps = this.fpsFrames / this.fpsAccum;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }
  }

  render(): void {
    this.renderer.info.reset();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    // full resolution by default: min(devicePixelRatio, 2); Low stays at 1 for weak GPUs
    const maxDpr = this.quality === 'low' ? 1 : 2;
    const pr = Math.min(window.devicePixelRatio, maxDpr) * this.renderScale * this.fx.renderScale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      // bloom at half resolution on Medium (cheap), full on High
      if (this.bloom && this.quality === 'medium') this.bloom.setSize(Math.round((w * pr) / 2), Math.round((h * pr) / 2));
    }
    if (this.grade) this.grade.uniforms.uAspect!.value = w / Math.max(1, h);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  stats(): RenderStats {
    const i = this.renderer.info;
    return {
      calls: i.render.calls,
      triangles: i.render.triangles,
      geometries: i.memory.geometries,
      textures: i.memory.textures,
      programs: i.programs?.length ?? 0,
      fps: Math.round(this.fps),
      renderScale: this.renderScale,
      quality: this.quality,
    };
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.disposeComposer();
    this.sky.geometry.dispose();
    this.skyMat.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
