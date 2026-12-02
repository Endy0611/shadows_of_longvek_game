/**
 * HUDManager — atmospheric DOM HUD (gold on near-black): objective, chapter, manuscripts,
 * oil & stamina bars, [E] prompt, Ch.3 ritual timer with candle icons, toasts.
 *
 * Full-screen layers are kept to a minimum and all driven by VisualFx: a light STATIC vignette is
 * the only one normally present. The danger pulse, hiding slits, jumpscare flash and optional
 * grain are `display:none` unless active, cover the screen edges only, never use blend modes,
 * backdrop filters or CSS animations.
 */
import type { GameState } from '../core/GameState';
import { dangerOpacity } from '../core/VisualFx';
import { CHAPTER_TITLES, SPEAKER_NAMES, STRINGS, toKhmerDigits, type LocalizedText, type Speaker } from '../puzzles/LoreData';

const CSS = `
.hud{position:fixed;inset:0;pointer-events:none;font-family:var(--font-kh);line-height:1.7;color:var(--gold);transition:opacity .6s}
.hud.hidden{opacity:0}
.hud .sub{font-family:var(--font-latin);font-size:12px;color:#c4ab78;letter-spacing:.02em}
.hud .sub.off{display:none}
.hud-obj{position:absolute;top:22px;left:26px;max-width:min(520px,60vw);text-shadow:0 2px 6px #000,0 0 14px rgba(0,0,0,.9)}
.hud-chapter{font-size:14px;color:#b99a5e}
.hud-objective{font-size:21px;font-weight:600;color:var(--gold-bright);transition:color .4s}
.hud-objective.flash{color:#fff3c8}
.hud-ms{font-size:15px;margin-top:2px}
.hud-bars{position:absolute;left:26px;bottom:24px;display:flex;flex-direction:column;gap:8px;text-shadow:0 2px 4px #000}
.hud-bar{display:flex;align-items:center;gap:10px;transition:opacity .8s}
.hud-bar svg{width:30px;height:30px;flex:none;filter:drop-shadow(0 1px 2px #000)}
.hud-bar .lbl{font-size:15px;min-width:92px}
.hud-track{width:200px;height:9px;border:1px solid rgba(216,176,90,.55);background:rgba(0,0,0,.6);position:relative;overflow:hidden}
.hud-fill{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#8a5a1c,#e2b456 70%,#fbe3a0);transition:width .15s linear}
.hud-fill.stam{background:linear-gradient(90deg,#4a5a3a,#9fb27a)}
.hud-fill.low{background:linear-gradient(90deg,#6a1010,#c8401c);animation:hudlow .7s infinite alternate}
@keyframes hudlow{from{opacity:.6}to{opacity:1}}
.hud-pct{font-family:var(--font-latin);font-size:13px;min-width:40px}
.hud-prompt{position:absolute;right:30px;bottom:30px;text-align:right;opacity:0;transform:translateY(6px);transition:opacity .2s,transform .2s;text-shadow:0 2px 6px #000}
.hud-prompt.show{opacity:1;transform:none}
.hud-prompt .kh{font-size:20px;font-weight:600;color:var(--gold-bright)}
.hud-key{display:inline-block;min-width:28px;padding:0 6px;margin-right:8px;border:1px solid var(--gold);font-family:var(--font-latin);font-size:15px;text-align:center;background:rgba(0,0,0,.6);line-height:1.6}
.hud-ritual{position:absolute;top:18px;left:50%;transform:translateX(-50%);text-align:center;display:none;text-shadow:0 2px 6px #000}
.hud-ritual.show{display:block}
.hud-ritual .t{font-size:24px;font-weight:700;color:#ffd890}
.hud-ritual .t.paused{color:#ff7a5a;animation:hudlow .5s infinite alternate}
.hud-candles{display:flex;gap:16px;justify-content:center;margin-top:4px}
.hud-candle{width:22px;height:40px;position:relative}
.hud-candle .wax{position:absolute;bottom:0;left:6px;width:10px;height:22px;background:linear-gradient(90deg,#c9b98a,#f0e4be);border-radius:2px}
.hud-candle .fl{position:absolute;bottom:22px;left:5px;width:12px;height:16px;border-radius:50% 50% 45% 45%;background:radial-gradient(circle at 50% 70%,#fff6c8,#ffb040 45%,rgba(255,90,20,0) 72%);animation:hudfl .25s infinite alternate}
.hud-candle.out .fl{display:none}
.hud-candle.out .wax{background:linear-gradient(90deg,#5a5040,#7a6e58)}
.hud-candle.relighting .fl{opacity:.45;transform:scale(.6);transform-origin:bottom}
.hud-candle.threat .fl{transform:skewX(-25deg) scale(.85);transform-origin:bottom}
@keyframes hudfl{from{transform:scaleY(.92)}to{transform:scaleY(1.06)}}
.hud-cross{position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px 0 0 -2px;border-radius:50%;background:rgba(243,212,138,.55);box-shadow:0 0 4px #000}
.hud-vignette{position:absolute;inset:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 58%,rgba(0,0,0,var(--vig,.18)) 100%)}
.hud-danger{position:absolute;inset:0;display:none;background:radial-gradient(ellipse at center,rgba(120,0,0,0) 62%,rgba(140,10,10,1) 100%);opacity:0}
.hud-grain{position:absolute;inset:0;display:none;background-size:256px 256px}
.hud-slit{position:absolute;inset:0;display:none}
.hud-slit.show{display:block}
.hud-slit.bamboo{background:radial-gradient(ellipse 34% 22% at 50% 50%,rgba(0,0,0,0) 40%,rgba(2,6,2,.97) 100%),repeating-linear-gradient(100deg,rgba(6,14,4,.92) 0 38px,rgba(6,14,4,0) 38px 70px,rgba(10,22,6,.85) 70px 96px,rgba(0,0,0,0) 96px 140px)}
.hud-slit.cabinet{background:radial-gradient(ellipse 50% 40% at 50% 50%,rgba(0,0,0,0) 30%,rgba(0,0,0,.95) 100%),repeating-linear-gradient(180deg,rgba(18,10,6,.98) 0 34px,rgba(0,0,0,0) 34px 48px)}
.hud-flash{position:absolute;inset:0;display:none;opacity:0;background:radial-gradient(ellipse at center,rgba(160,10,10,0) 52%,rgba(175,22,16,.95) 100%)}
.hud-toasts{position:absolute;top:22px;right:26px;display:flex;flex-direction:column;align-items:flex-end;gap:8px}
.hud-toast{padding:6px 14px;border-left:2px solid var(--gold);background:linear-gradient(90deg,rgba(0,0,0,0),rgba(0,0,0,.72));text-align:right;opacity:0;transform:translateX(12px);transition:opacity .35s,transform .35s;max-width:420px;text-shadow:0 2px 4px #000}
.hud-toast.show{opacity:1;transform:none}
.hud-toast.warn{border-color:#c8401c}
.hud-toast.save{border-color:#9fb27a}
.hud-toast .kh{font-size:17px}
.hud-bark{position:absolute;left:50%;bottom:13vh;transform:translateX(-50%);max-width:min(760px,80vw);text-align:center;opacity:0;transition:opacity .35s;text-shadow:0 2px 6px #000,0 0 16px rgba(0,0,0,.9)}
.hud-bark.show{opacity:1}
.hud-bark .who{font-size:14px;font-weight:700;color:#9fd0e8}
.hud-bark.monk .who{color:#ffb060}
.hud-bark .kh{font-size:21px;color:#eef6f8}
.hud-items{display:flex;gap:14px;font-size:14px;margin-top:2px;color:#d8c08a}
.hud-items span{display:inline-flex;align-items:center;gap:5px}
.hud-items .dim{opacity:.38}
.hud-items .coin{color:#cfd8e2}
.hud-items .amulet{color:#ffd27a}
.hud-mirror{font-size:13px;color:#8adfff;margin-top:2px;opacity:0;transition:opacity .4s}
.hud-mirror.show{opacity:.9}
.hud-breath{position:absolute;left:50%;bottom:22vh;transform:translateX(-50%);text-align:center;opacity:0;transition:opacity .25s;text-shadow:0 2px 6px #000}
.hud-breath.show{opacity:1}
.hud-breath .lbl{font-size:18px;font-weight:600;color:#cfe8f2}
.hud-breath .track{width:260px;height:10px;margin:6px auto 0;border:1px solid rgba(160,210,230,.6);background:rgba(0,0,0,.6);overflow:hidden}
.hud-breath .fill{height:100%;background:linear-gradient(90deg,#3a6a80,#bfe6f2);transition:width .1s linear}
.hud-breath.warn .fill{background:linear-gradient(90deg,#6a1010,#e0603a)}
.hud-breath.urge .lbl{color:#ffb08a;animation:hudlow .35s infinite alternate}
.hud-bark.spirit .who{color:#9fe8f2;font-style:italic}
.hud-fps{position:absolute;right:8px;top:4px;font:12px monospace;color:#8f8;display:none}
`;

const OIL_SVG = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 20c0-3 5-5 11-5s11 2 11 5c0 3-5 6-11 6S5 23 5 20z" fill="#3a2410" stroke="#d8b05a" stroke-width="1.4"/><path d="M27 19l3-2" stroke="#d8b05a" stroke-width="1.4"/><path d="M16 15c-2-3 0-6 0-9 2 3 4 5 2 9" fill="#ffb040" stroke="#ff8a2a" stroke-width="1"/><rect x="11" y="26" width="10" height="2" fill="#d8b05a"/></svg>`;
const RUN_SVG = `<svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="#d8b05a" stroke-width="2" stroke-linecap="round"><circle cx="19" cy="5" r="2.6" fill="#d8b05a"/><path d="M17 9l-4 7 5 3-2 8"/><path d="M13 16l-5 1"/><path d="M17 9l5 4 4-1"/><path d="M16 19l-6 6"/></svg>`;

function grainDataURL(): string {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(128, 128);
  let seed = 7;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    const v = (seed >>> 16) & 255;
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export class HUDManager {
  readonly el: HTMLDivElement;
  private readonly q: <T extends HTMLElement>(sel: string) => T;
  private readonly offs: (() => void)[] = [];
  private readonly cache = new Map<string, string>();
  private flashT = -1;
  private fpsVisible = false;
  private time = 0;
  private grainStep = -1;

  constructor(
    root: HTMLElement,
    private readonly state: GameState,
  ) {
    if (!document.getElementById('hud-style')) {
      const st = document.createElement('style');
      st.id = 'hud-style';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    const el = document.createElement('div');
    el.className = 'hud hidden';
    el.innerHTML = `
      <div class="hud-grain"></div>
      <div class="hud-vignette"></div>
      <div class="hud-danger"></div>
      <div class="hud-slit"></div>
      <div class="hud-cross"></div>
      <div class="hud-obj">
        <div class="hud-chapter"></div>
        <div class="hud-objective"></div>
        <div class="sub hud-objective-en"></div>
        <div class="hud-ms"></div>
        <div class="hud-items"><span class="coin"></span><span class="ward"></span><span class="amulet"></span></div>
        <div class="hud-mirror"></div>
      </div>
      <div class="hud-ritual" role="timer">
        <div class="t"></div>
        <div class="sub hud-ritual-en"></div>
        <div class="hud-candles">
          <div class="hud-candle" data-c="0"><div class="fl"></div><div class="wax"></div></div>
          <div class="hud-candle" data-c="1"><div class="fl"></div><div class="wax"></div></div>
          <div class="hud-candle" data-c="2"><div class="fl"></div><div class="wax"></div></div>
        </div>
      </div>
      <div class="hud-bars">
        <div class="hud-bar hud-oil">${OIL_SVG}<span class="lbl">${STRINGS.oilLabel.kh}</span><div class="hud-track"><div class="hud-fill oil"></div></div><span class="hud-pct oil-pct"></span></div>
        <div class="hud-bar hud-stam">${RUN_SVG}<span class="lbl">${STRINGS.staminaLabel.kh}</span><div class="hud-track"><div class="hud-fill stam"></div></div></div>
      </div>
      <div class="hud-prompt"><div class="kh"><span class="hud-key">E</span><span class="p-kh"></span></div><div class="sub p-en"></div></div>
      <div class="hud-breath" role="status"><div class="lbl"></div><div class="track"><div class="fill"></div></div></div>
      <div class="hud-bark" aria-live="polite"><div class="who"></div><div class="kh"></div><div class="sub bark-en"></div></div>
      <div class="hud-toasts" aria-live="polite"></div>
      <div class="hud-flash"></div>
      <div class="hud-fps"></div>`;
    root.appendChild(el);
    this.el = el;
    this.q = <T extends HTMLElement>(sel: string) => el.querySelector(sel) as T;
    this.q<HTMLDivElement>('.hud-grain').style.backgroundImage = `url(${grainDataURL()})`;

    this.offs.push(
      state.events.on('toast', ({ text, tone }) => this.toast(text, tone ?? 'info')),
      state.events.on('bark', ({ speaker, text }) => this.bark(speaker, text)),
      state.events.on('whisperLine', ({ text }) => this.bark('spirit', text)),
      state.events.on('amuletUsed', () => this.toast(STRINGS.amuletSaved, 'save')),
      state.events.on('checkpointSaved', () => this.toast(STRINGS.checkpointSaved, 'save')),
      state.events.on('objectiveChanged', () => {
        const o = this.q<HTMLDivElement>('.hud-objective');
        o.classList.add('flash');
        window.setTimeout(() => o.classList.remove('flash'), 700);
      }),
      state.events.on('playerCaught', () => {
        if (state.godMode) return;
        this.flashT = 0;
      }),
    );
  }

  setVisible(v: boolean): void {
    this.el.classList.toggle('hidden', !v);
  }

  toggleFps(): void {
    this.fpsVisible = !this.fpsVisible;
    this.q<HTMLDivElement>('.hud-fps').style.display = this.fpsVisible ? 'block' : 'none';
  }

  setFpsText(t: string): void {
    if (this.fpsVisible) this.setText('.hud-fps', t);
  }

  private setText(sel: string, text: string): void {
    if (this.cache.get(sel) === text) return;
    this.cache.set(sel, text);
    this.q<HTMLElement>(sel).textContent = text;
  }

  /** Layers that are not active are not rendered at all (no invisible full-screen compositing). */
  private setShown(sel: string, on: boolean): void {
    const key = `${sel}|d`;
    const v = on ? 'block' : 'none';
    if (this.cache.get(key) === v) return;
    this.cache.set(key, v);
    this.q<HTMLElement>(sel).style.display = v;
  }

  private setStyle(sel: string, prop: 'width' | 'opacity', value: string): void {
    const key = `${sel}|${prop}`;
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    this.q<HTMLElement>(sel).style[prop] = value;
  }

  private setClass(sel: string, cls: string, on: boolean): void {
    const key = `${sel}|c|${cls}`;
    const v = on ? '1' : '0';
    if (this.cache.get(key) === v) return;
    this.cache.set(key, v);
    this.q<HTMLElement>(sel).classList.toggle(cls, on);
  }

  toast(text: LocalizedText, tone: 'info' | 'warn' | 'save' = 'info'): void {
    const box = this.q<HTMLDivElement>('.hud-toasts');
    const t = document.createElement('div');
    t.className = `hud-toast ${tone}`;
    const sub = this.state.settings.subtitles ? `<div class="sub">${text.en}</div>` : '';
    t.innerHTML = `<div class="kh">${text.kh}</div>${sub}`;
    box.appendChild(t);
    while (box.children.length > 4) box.firstElementChild?.remove();
    requestAnimationFrame(() => t.classList.add('show'));
    window.setTimeout(() => {
      t.classList.remove('show');
      window.setTimeout(() => t.remove(), 400);
    }, 3600);
  }

  private barkTimer = 0;

  /** Show a spoken line (player thought / distant voice) as a subtitle for a few seconds. */
  bark(speaker: Speaker, text: LocalizedText): void {
    const box = this.q<HTMLDivElement>('.hud-bark');
    box.classList.toggle('monk', speaker === 'monk');
    box.classList.toggle('spirit', speaker === 'spirit');
    this.q<HTMLDivElement>('.hud-bark .who').textContent = SPEAKER_NAMES[speaker].kh;
    this.q<HTMLDivElement>('.hud-bark .kh').textContent = text.kh;
    this.q<HTMLDivElement>('.bark-en').textContent = this.state.settings.subtitles ? text.en : '';
    box.classList.add('show');
    window.clearTimeout(this.barkTimer);
    this.barkTimer = window.setTimeout(() => box.classList.remove('show'), 4200);
  }

  update(dt: number): void {
    const s = this.state;
    const subs = s.settings.subtitles;
    this.setClass('.hud-objective-en', 'off', !subs);
    this.setClass('.p-en', 'off', !subs);
    this.setClass('.hud-ritual-en', 'off', !subs);
    const ch = CHAPTER_TITLES[s.chapter];
    this.setText('.hud-chapter', subs ? `${ch.kh} · ${ch.en}` : ch.kh);
    this.setText('.hud-objective', `❖ ${s.objective.kh}`);
    this.setText('.hud-objective-en', s.objective.en);
    // coins / wards / amulet
    this.setText('.hud-items .coin', `◈ ${STRINGS.coinsLabel.kh} ${toKhmerDigits(s.coins)}${subs ? ` · ${STRINGS.coinsLabel.en}` : ''}`);
    this.setClass('.hud-items .coin', 'dim', s.coins === 0);
    this.setText('.hud-items .ward', s.flags.wardUnlocked ? `☸ ${STRINGS.incenseLabel.kh} ${toKhmerDigits(s.incense)}/២${subs ? ` · ${STRINGS.incenseLabel.en}` : ''}` : '');
    this.setClass('.hud-items .ward', 'dim', s.incense === 0);
    this.setText('.hud-items .amulet', s.amulet ? `✦ ${STRINGS.amuletLabel.kh}${subs ? ` · ${STRINGS.amuletLabel.en}` : ''}` : '');
    this.setText('.hud-mirror', `${STRINGS.mirrorHint.kh}${subs ? ` · ${STRINGS.mirrorHint.en}` : ''}`);
    this.setClass('.hud-mirror', 'show', s.mirrorAvailable && !s.mirrorVision);
    // breath meter while she inspects your hiding spot
    const showBreath = s.player.isHidden && (s.player.inspected || s.player.breath < 99);
    this.setClass('.hud-breath', 'show', showBreath);
    if (showBreath) {
      this.setText('.hud-breath .lbl', s.player.holdingBreath ? STRINGS.breathLabel.kh : `${STRINGS.holdSpace.kh}${subs ? ` · ${STRINGS.holdSpace.en}` : ''}`);
      this.setStyle('.hud-breath .fill', 'width', `${s.player.breath.toFixed(0)}%`);
      this.setClass('.hud-breath', 'warn', s.player.breath < 30);
      this.setClass('.hud-breath', 'urge', s.player.inspected && !s.player.holdingBreath);
    }
    this.setText('.hud-ms', `${STRINGS.manuscriptsLabel.kh}: ${toKhmerDigits(s.manuscripts.size)}/៨${subs ? `  ·  ${STRINGS.manuscriptsLabel.en} ${s.manuscripts.size}/8` : ''}`);

    // bars
    const oil = Math.round(s.torchOil);
    this.setStyle('.hud-fill.oil', 'width', `${s.torchOil.toFixed(1)}%`);
    this.setText('.oil-pct', `${oil}%`);
    this.setClass('.hud-fill.oil', 'low', s.torchOil < 15);
    this.setStyle('.hud-fill.stam', 'width', `${s.stamina.toFixed(1)}%`);
    this.setStyle('.hud-stam', 'opacity', s.stamina >= 99.5 ? '0' : '1');

    // prompt
    const p = s.prompt;
    this.setClass('.hud-prompt', 'show', p !== null && s.mode === 'playing');
    if (p) {
      this.setText('.p-kh', p.kh);
      this.setText('.p-en', p.en);
    }

    // ritual
    const showRitual = s.chapter === 3 && (s.ritual.active || s.flags.ritualComplete);
    this.setClass('.hud-ritual', 'show', showRitual);
    if (showRitual) {
      this.setText('.hud-ritual .t', `${STRINGS.ritualLabel.kh}៖ ${fmtTime(s.ritual.remaining)}`);
      this.setText('.hud-ritual-en', s.ritual.paused ? `${STRINGS.ritualPaused.kh} · ${STRINGS.ritualPaused.en}` : STRINGS.ritualLabel.en);
      this.setClass('.hud-ritual .t', 'paused', s.ritual.paused);
      for (let i = 0; i < 3; i++) {
        const st = s.ritual.candles[i] ?? 'lit';
        const sel = `.hud-candle[data-c="${i}"]`;
        this.setClass(sel, 'out', st === 'out');
        this.setClass(sel, 'relighting', st === 'relighting');
        this.setClass(sel, 'threat', s.ritual.threatIndex === i);
      }
    }

    // ---- full-screen layers (all strengths from VisualFx) ----
    const fx = s.fx;
    this.time += dt;
    // static vignette: clear centre, light corners
    this.setShown('.hud-vignette', fx.vignette > 0.001);
    const vig = fx.vignette.toFixed(3);
    if (this.cache.get('vig') !== vig) {
      this.cache.set('vig', vig);
      this.el.style.setProperty('--vig', vig);
    }
    // danger: slow red swell at the screen EDGES when the spirit is within 8 m (≤ 0.8 Hz, ≤ 15 %)
    const g = s.ghost;
    const near = g.distance < 8 ? 1 - g.distance / 8 : 0;
    const pulse = dangerOpacity(near, this.time, fx.dangerPulse);
    this.setShown('.hud-danger', pulse > 0.004);
    this.setStyle('.hud-danger', 'opacity', pulse.toFixed(3));
    // optional grain (Cinematic/Custom): a static texture nudged at 8 fps by script, never a CSS animation
    this.setShown('.hud-grain', fx.grain > 0.001);
    if (fx.grain > 0.001) {
      this.setStyle('.hud-grain', 'opacity', fx.grain.toFixed(3));
      const step = Math.floor(this.time * 8);
      if (step !== this.grainStep) {
        this.grainStep = step;
        this.q<HTMLDivElement>('.hud-grain').style.backgroundPosition = `${(step * 97) % 256}px ${(step * 61) % 256}px`;
      }
    }
    // hidden: peephole slits
    const kind = s.player.isHidden ? (s.player.hideKind ?? 'bamboo') : null;
    this.setClass('.hud-slit', 'show', kind !== null);
    if (kind) {
      this.setClass('.hud-slit', 'bamboo', kind === 'bamboo');
      this.setClass('.hud-slit', 'cabinet', kind === 'cabinet');
    }

    // jumpscare: two red swells at the screen edges within 0.8 s (2.5 Hz), capped; never a white frame
    if (this.flashT >= 0) {
      this.flashT += dt;
      const cap = s.settings.reduceJumpscare ? 0.22 : 0.6;
      const period = 0.4;
      const k = this.flashT % period;
      const idx = Math.floor(this.flashT / period);
      const v = idx < 2 ? Math.sin((k / period) * Math.PI) * cap : 0;
      this.setShown('.hud-flash', true);
      this.setStyle('.hud-flash', 'opacity', v.toFixed(2));
      if (this.flashT > period * 2) {
        this.flashT = -1;
        this.setStyle('.hud-flash', 'opacity', '0');
        this.setShown('.hud-flash', false);
      }
    }
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.el.remove();
  }
}
