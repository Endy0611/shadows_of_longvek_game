/**
 * FxPanel — dev-only diagnostics for everything that can touch the whole screen.
 * Open with `?fx` in the URL or F9. Each row overrides one VisualFx value live (tick = override
 * on, slider = value; untick = back to what the Visual Comfort setting gives). `?fx=off` starts
 * with every effect disabled at once. Overrides are never saved.
 */
import type { GameState } from '../core/GameState';
import { FX_ALL_OFF, FX_LIMITS, FX_PRESETS, type FxConfig, type FxKey } from '../core/VisualFx';

interface Row {
  key: FxKey;
  label: string;
  /** slider maximum (the panel may exceed the safe limit to reproduce a problem) */
  max: number;
  step: number;
  note?: string;
}

const ROWS: readonly Row[] = [
  { key: 'grain', label: 'Film grain (overlay opacity)', max: 0.1, step: 0.005 },
  { key: 'vignette', label: 'Vignette (corner darkening)', max: 0.95, step: 0.01 },
  { key: 'dangerPulse', label: 'Danger pulse (edge red)', max: 0.6, step: 0.01 },
  { key: 'chromatic', label: 'Chromatic aberration', max: 2, step: 0.05 },
  { key: 'bloom', label: 'Bloom strength', max: 1, step: 0.01 },
  { key: 'fog', label: 'Fog density ×', max: 3, step: 0.05 },
  { key: 'mist', label: 'Mist: fog sprites / ground mist / shafts', max: 1, step: 0.05 },
  { key: 'particles', label: 'Particles: embers, dust, fireflies, ash, leaves, rain', max: 1, step: 0.05 },
  { key: 'flicker', label: 'Torch flicker (1 = ±8 %)', max: 3, step: 0.05 },
  { key: 'headBob', label: 'Head-bob (1 = 2 cm)', max: 3, step: 0.05 },
  { key: 'shake', label: 'Camera shake (events)', max: 3, step: 0.05 },
  { key: 'fovKick', label: 'Sprint FOV kick (°)', max: 8, step: 0.5 },
  { key: 'hallucinations', label: 'Hallucinations + spirit distortion', max: 1, step: 0.05 },
  { key: 'lightning', label: 'Lightning pulse (1 = +30 %)', max: 3, step: 0.05 },
  { key: 'grade', label: 'Colour grade', max: 1, step: 0.05 },
  { key: 'lens', label: 'Lens: heat shimmer + dirt', max: 1, step: 0.05 },
  { key: 'dither', label: 'Static dither (anti-banding)', max: 1, step: 1 },
  { key: 'cssFilters', label: 'CSS filters allowed on canvas', max: 1, step: 1, note: 'none are used; 0 forces filter:none' },
  { key: 'renderScale', label: 'Render scale', max: 1, step: 0.05 },
];

const CSS = `
.fxp{position:fixed;right:8px;top:8px;z-index:9999;width:372px;max-height:calc(100vh - 16px);overflow:auto;padding:10px 12px;background:rgba(10,12,16,.94);border:1px solid #445;color:#dfe6ee;font:12px/1.5 ui-monospace,Consolas,monospace;pointer-events:auto}
.fxp h4{margin:0 0 6px;font:700 13px/1.4 ui-monospace,Consolas,monospace;color:#ffd890}
.fxp .r{display:grid;grid-template-columns:16px 1fr 96px 44px;gap:6px;align-items:center;padding:1px 0}
.fxp .r small{grid-column:2/5;color:#8a97a8}
.fxp input[type=range]{width:96px}
.fxp .b{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 4px}
.fxp button{font:inherit;color:#dfe6ee;background:#1c2530;border:1px solid #445;padding:2px 8px;cursor:pointer}
.fxp .n{color:#8a97a8;margin-top:6px}
html.fx-nofilter canvas,html.fx-nofilter #app,html.fx-nofilter #ui-root,html.fx-nofilter .hud{filter:none!important;backdrop-filter:none!important}
`;

export class FxPanel {
  private el: HTMLDivElement | null = null;

  constructor(private readonly state: GameState) {
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /** `?fx=off`: every effect disabled at once. */
  allOff(): void {
    this.state.fxOverride = { ...FX_ALL_OFF };
    this.apply();
  }

  get open(): boolean {
    return this.el !== null;
  }

  toggle(): void {
    if (this.el) {
      this.el.remove();
      this.el = null;
    } else this.build();
  }

  private apply(): void {
    this.state.refreshFx();
    document.documentElement.classList.toggle('fx-nofilter', this.state.fx.cssFilters < 0.5);
    if (this.el) this.sync();
  }

  private build(): void {
    const el = document.createElement('div');
    el.className = 'fxp';
    el.innerHTML = `<h4>FX panel (dev) — F9 to close</h4>`;
    const buttons = document.createElement('div');
    buttons.className = 'b';
    const button = (label: string, fn: () => void) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', () => {
        fn();
        this.apply();
      });
      buttons.appendChild(b);
    };
    button('All off', () => (this.state.fxOverride = { ...FX_ALL_OFF }));
    button('Clean', () => (this.state.fxOverride = { ...FX_PRESETS.clean }));
    button('Cinematic', () => (this.state.fxOverride = { ...FX_PRESETS.cinematic }));
    button('Use settings', () => (this.state.fxOverride = {}));
    el.appendChild(buttons);
    for (const row of ROWS) {
      const r = document.createElement('div');
      r.className = 'r';
      r.dataset.key = row.key;
      const on = document.createElement('input');
      on.type = 'checkbox';
      on.title = 'override this effect';
      const label = document.createElement('span');
      label.textContent = row.label;
      const range = document.createElement('input');
      range.type = 'range';
      range.min = row.key === 'renderScale' ? '0.5' : '0';
      range.max = String(row.max);
      range.step = String(row.step);
      const value = document.createElement('span');
      const set = (v: number | null) => {
        const o: Partial<FxConfig> = { ...this.state.fxOverride };
        if (v === null) delete o[row.key];
        else o[row.key] = v;
        this.state.fxOverride = o;
        this.apply();
      };
      on.addEventListener('change', () => set(on.checked ? Number(range.value) : null));
      range.addEventListener('input', () => set(Number(range.value)));
      r.append(on, label, range, value);
      if (row.note) {
        const n = document.createElement('small');
        n.textContent = row.note;
        r.appendChild(n);
      }
      el.appendChild(r);
    }
    const note = document.createElement('div');
    note.className = 'n';
    note.textContent = `Safe limits: grain ≤ ${FX_LIMITS.grain}, vignette ≤ ${FX_LIMITS.vignette}, bloom ≤ ${FX_LIMITS.bloom}. Not in this build: scanlines, CSS/backdrop filters, blur.`;
    el.appendChild(note);
    document.body.appendChild(el);
    this.el = el;
    this.sync();
  }

  private sync(): void {
    if (!this.el) return;
    for (const r of Array.from(this.el.querySelectorAll<HTMLDivElement>('.r'))) {
      const key = r.dataset.key as FxKey;
      const [on, range] = Array.from(r.querySelectorAll('input')) as [HTMLInputElement, HTMLInputElement];
      const value = r.querySelector('span:last-of-type') as HTMLSpanElement;
      const v = this.state.fx[key];
      on.checked = key in this.state.fxOverride;
      range.value = String(v);
      value.textContent = v.toFixed(v < 0.1 && v > 0 ? 3 : 2);
    }
  }
}
