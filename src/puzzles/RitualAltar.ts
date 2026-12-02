/**
 * RitualAltar — Puzzle 2 (relic placement order) and the Chapter 3 banishment ritual.
 * `RitualTimer` is a pure, render-independent class (unit-tested): a 180 s countdown that pauses
 * whenever a sacred candle is out, with ghost attacks every 25–35 s telegraphed 2 s ahead.
 */
import type { CandleState, GameState } from '../core/GameState';
import { ITEM_NAMES, RELIC_ORDER, STRINGS, type RelicId } from './LoreData';
import { surfaceDataURL } from '../world/TextureFactory';

export type RelicOrderResult = 'complete' | 'partial' | 'wrong';

/** Validate a (partial) placement sequence against Holy Water → Yantra → Mirror. */
export function validateRelicOrder(seq: readonly RelicId[]): RelicOrderResult {
  for (let i = 0; i < seq.length; i++) if (seq[i] !== RELIC_ORDER[i]) return 'wrong';
  return seq.length === RELIC_ORDER.length ? 'complete' : 'partial';
}

export type RitualEvent =
  | { type: 'approach'; index: number }
  | { type: 'threat'; index: number }
  | { type: 'extinguish'; index: number }
  | { type: 'relit'; index: number }
  | { type: 'complete' };

export interface RitualTimerOptions {
  duration?: number;
  attackMin?: number;
  attackMax?: number;
  telegraph?: number;
  approachLead?: number;
  relightTime?: number;
}

export class RitualTimer {
  readonly duration: number;
  readonly attackMin: number;
  readonly attackMax: number;
  readonly telegraph: number;
  readonly approachLead: number;
  readonly relightTime: number;
  remaining: number;
  candles: CandleState[] = ['lit', 'lit', 'lit'];
  active = false;
  complete = false;
  nextAttackIn = 0;
  targetIndex: number | null = null;
  threatActive = false;
  private approachSent = false;
  private readonly relightLeft = [0, 0, 0];

  constructor(
    private readonly rng: () => number = Math.random,
    opts: RitualTimerOptions = {},
  ) {
    this.duration = opts.duration ?? 180;
    this.attackMin = opts.attackMin ?? 25;
    this.attackMax = opts.attackMax ?? 35;
    this.telegraph = opts.telegraph ?? 2;
    this.approachLead = opts.approachLead ?? 4;
    this.relightTime = opts.relightTime ?? 1;
    this.remaining = this.duration;
  }

  private rollInterval(): number {
    return this.attackMin + this.rng() * (this.attackMax - this.attackMin);
  }

  start(): void {
    this.active = true;
    this.complete = false;
    this.remaining = this.duration;
    this.candles = ['lit', 'lit', 'lit'];
    this.targetIndex = null;
    this.threatActive = false;
    this.approachSent = false;
    this.nextAttackIn = this.rollInterval();
  }

  /** Countdown is paused while any candle is not fully lit. */
  get paused(): boolean {
    return this.candles.some((c) => c !== 'lit');
  }

  update(dt: number): RitualEvent[] {
    const events: RitualEvent[] = [];
    if (!this.active || this.complete) return events;
    for (let i = 0; i < 3; i++) {
      if (this.candles[i] === 'relighting') {
        this.relightLeft[i] = (this.relightLeft[i] ?? 0) - dt;
        if ((this.relightLeft[i] ?? 0) <= 0) {
          this.candles[i] = 'lit';
          events.push({ type: 'relit', index: i });
        }
      }
    }
    if (this.paused) return events;

    this.remaining -= dt;
    if (this.remaining <= 0) {
      this.remaining = 0;
      this.complete = true;
      this.active = false;
      this.targetIndex = null;
      this.threatActive = false;
      events.push({ type: 'complete' });
      return events;
    }

    this.nextAttackIn -= dt;
    if (!this.approachSent && this.nextAttackIn <= this.telegraph + this.approachLead) {
      this.approachSent = true;
      this.targetIndex = Math.floor(this.rng() * 3) % 3;
      events.push({ type: 'approach', index: this.targetIndex });
    }
    if (!this.threatActive && this.targetIndex !== null && this.nextAttackIn <= this.telegraph) {
      this.threatActive = true;
      events.push({ type: 'threat', index: this.targetIndex });
    }
    if (this.nextAttackIn <= 0 && this.targetIndex !== null) {
      // never more than one candle out: guaranteed because the countdown halts while paused
      const idx = this.targetIndex;
      this.candles[idx] = 'out';
      events.push({ type: 'extinguish', index: idx });
      this.targetIndex = null;
      this.threatActive = false;
      this.approachSent = false;
      this.nextAttackIn = this.rollInterval();
    }
    return events;
  }

  relight(index: number): boolean {
    if (!this.active || this.candles[index] !== 'out') return false;
    this.candles[index] = 'relighting';
    this.relightLeft[index] = this.relightTime;
    return true;
  }

  forceComplete(): RitualEvent[] {
    if (this.complete) return [];
    this.remaining = 0;
    this.candles = ['lit', 'lit', 'lit'];
    this.complete = true;
    this.active = false;
    this.targetIndex = null;
    this.threatActive = false;
    return [{ type: 'complete' }];
  }

  reset(): void {
    this.active = false;
    this.complete = false;
    this.remaining = this.duration;
    this.candles = ['lit', 'lit', 'lit'];
    this.targetIndex = null;
    this.threatActive = false;
    this.approachSent = false;
  }
}

const CSS = `
.ra-backdrop{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(30,6,6,.78),rgba(0,0,0,.95));pointer-events:auto;z-index:40;opacity:0;transition:opacity .35s}
.ra-backdrop.show{opacity:1}
.ra-panel{width:min(860px,94vw);padding:28px;border:1px solid rgba(216,176,90,.45);background:linear-gradient(180deg,rgba(24,12,10,.96),rgba(10,6,6,.97));color:var(--gold);text-align:center;font-family:var(--font-kh);line-height:1.7;box-shadow:0 0 70px rgba(120,10,10,.35)}
.ra-title{font-size:28px;font-weight:700;margin:0}
.ra-title-en{font-family:var(--font-latin);font-size:15px;color:#c9b07a;margin:0}
.ra-hint{font-size:16px;color:#d8c49a;margin:6px 0 18px}
.ra-slots{display:flex;justify-content:center;gap:16px;margin-bottom:22px}
.ra-slot{width:150px;min-height:110px;border:1px dashed rgba(216,176,90,.5);display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(0,0,0,.35);font-size:18px}
.ra-slot .n{font-family:var(--font-latin);font-size:13px;color:#a98f5c}
.ra-slot.filled{border-style:solid;background-size:cover;box-shadow:inset 0 0 20px rgba(0,0,0,.7)}
.ra-slot .en{font-family:var(--font-latin);font-size:12px;color:#d2be8c}
.ra-relics{display:flex;justify-content:center;gap:14px;flex-wrap:wrap}
.ra-relic{font-family:var(--font-kh);font-size:18px;padding:10px 18px;border:1px solid rgba(216,176,90,.6);background:rgba(44,26,14,.92);color:var(--gold-bright);cursor:pointer;line-height:1.7;min-width:170px}
.ra-relic small{display:block;font-family:var(--font-latin);font-size:12px;color:#cdb98a}
.ra-relic:disabled{opacity:.35;cursor:default}
.ra-relic:hover:not(:disabled),.ra-relic:focus-visible{background:rgba(96,58,24,.95);outline:none}
.ra-msg{min-height:30px;margin-top:14px;font-size:16px;color:#ff9f86}
.ra-close{margin-top:10px;font-family:var(--font-kh);font-size:15px;padding:6px 18px;border:1px solid rgba(216,176,90,.4);background:transparent;color:#cdb98a;cursor:pointer}
.ra-shake{animation:rashake .45s}
@keyframes rashake{0%,100%{transform:translateX(0)}25%{transform:translateX(-9px)}50%{transform:translateX(8px)}75%{transform:translateX(-5px)}}
`;

export class RitualAltar {
  readonly timer: RitualTimer;
  private el: HTMLDivElement | null = null;
  private placed: RelicId[] = [];
  private resetTimer = 0;
  private readonly offs: (() => void)[] = [];
  private readonly onKey = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      this.closePuzzle();
    }
  };

  constructor(
    private readonly root: HTMLElement,
    private readonly state: GameState,
    private readonly onClosed: () => void,
    rng: () => number = Math.random,
  ) {
    this.timer = new RitualTimer(rng);
    if (!document.getElementById('ra-style')) {
      const st = document.createElement('style');
      st.id = 'ra-style';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    this.offs.push(state.events.on('relightCandle', ({ index }) => this.relight(index)));
  }

  get isOpen(): boolean {
    return this.el !== null;
  }

  openPuzzle(): void {
    if (this.el || this.state.flags.altarSolved) return;
    this.placed = [];
    const el = document.createElement('div');
    el.className = 'ra-backdrop';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', STRINGS.altarTitle.en);
    el.innerHTML = `
      <div class="ra-panel">
        <h2 class="ra-title">${STRINGS.altarTitle.kh}</h2>
        <p class="ra-title-en">${STRINGS.altarTitle.en}</p>
        <p class="ra-hint">${STRINGS.altarHint.kh} — <span style="font-family:var(--font-latin);font-size:13px">${STRINGS.altarHint.en}</span></p>
        <div class="ra-slots"></div>
        <div class="ra-relics"></div>
        <div class="ra-msg" aria-live="polite"></div>
        <button class="ra-close">${STRINGS.close.kh} · ${STRINGS.close.en} (Esc)</button>
      </div>`;
    el.querySelector('.ra-close')?.addEventListener('click', () => this.closePuzzle());
    this.root.appendChild(el);
    this.el = el;
    window.addEventListener('keydown', this.onKey);
    this.renderPuzzle();
    requestAnimationFrame(() => el.classList.add('show'));
  }

  private renderPuzzle(): void {
    if (!this.el) return;
    const slots = this.el.querySelector('.ra-slots') as HTMLDivElement;
    const relics = this.el.querySelector('.ra-relics') as HTMLDivElement;
    const ordinal = ['I', 'II', 'III'];
    slots.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const r = this.placed[i];
      const d = document.createElement('div');
      d.className = `ra-slot${r ? ' filled' : ''}`;
      if (r) {
        d.style.backgroundImage = `linear-gradient(rgba(0,0,0,.55),rgba(0,0,0,.55)),url(${surfaceDataURL(r === 'yantra' ? 'yantra' : r === 'mirror' ? 'bronze' : 'water')})`;
        d.innerHTML = `<span>${ITEM_NAMES[r].kh}</span><span class="en">${ITEM_NAMES[r].en}</span>`;
      } else d.innerHTML = `<span class="n">${ordinal[i]}</span>`;
      slots.appendChild(d);
    }
    relics.innerHTML = '';
    for (const id of ['mirror', 'holyWater', 'yantra'] as RelicId[]) {
      const b = document.createElement('button');
      b.className = 'ra-relic';
      b.dataset.relic = id;
      b.disabled = this.placed.includes(id) || !this.state.hasItem(id);
      b.innerHTML = `${ITEM_NAMES[id].kh}<small>${ITEM_NAMES[id].en}</small>`;
      b.addEventListener('click', () => this.place(id));
      relics.appendChild(b);
    }
  }

  /** Place a relic in the next slot (exposed for tests). */
  place(id: RelicId): void {
    if (this.placed.includes(id) || this.resetTimer) return;
    this.placed.push(id);
    this.state.events.emit('sfx', { name: 'click' });
    const res = validateRelicOrder(this.placed);
    this.renderPuzzle();
    if (res === 'wrong') {
      this.state.events.emit('sfx', { name: 'whisper' });
      const msg = this.el?.querySelector('.ra-msg');
      if (msg) msg.textContent = `${STRINGS.wrongOrder.kh} — ${STRINGS.wrongOrder.en}`;
      const panel = this.el?.querySelector('.ra-panel');
      panel?.classList.remove('ra-shake');
      void (panel as HTMLElement | null)?.offsetWidth;
      panel?.classList.add('ra-shake');
      this.resetTimer = window.setTimeout(() => {
        this.resetTimer = 0;
        this.placed = [];
        this.renderPuzzle();
      }, 700);
    } else if (res === 'complete') {
      this.solve();
    }
  }

  private solve(): void {
    this.state.flags.altarSolved = true;
    this.state.events.emit('sfx', { name: 'sealBreak' });
    this.state.events.emit('relicsPlaced');
    window.setTimeout(() => {
      this.closePuzzle();
      this.startRitual();
    }, 700);
  }

  closePuzzle(): void {
    if (!this.el) return;
    window.clearTimeout(this.resetTimer);
    this.resetTimer = 0;
    window.removeEventListener('keydown', this.onKey);
    this.el.remove();
    this.el = null;
    this.onClosed();
  }

  startRitual(): void {
    const s = this.state;
    if (!s.flags.altarSolved || s.flags.ritualComplete || this.timer.active) return;
    this.timer.start();
    s.flags.ritualStarted = true;
    this.syncState();
    s.events.emit('ritualStarted');
    s.toast(STRINGS.ritualBegins);
  }

  relight(index: number): void {
    if (this.timer.relight(index)) {
      this.state.events.emit('sfx', { name: 'candleLight' });
      this.state.events.emit('candleChanged', { index, state: 'relighting' });
      this.syncState();
    }
  }

  private syncState(): void {
    const r = this.state.ritual;
    r.active = this.timer.active;
    r.remaining = this.timer.remaining;
    r.duration = this.timer.duration;
    r.candles = [...this.timer.candles];
    r.paused = this.timer.paused;
    r.threatIndex = this.timer.threatActive ? this.timer.targetIndex : null;
  }

  private handle(events: readonly RitualEvent[]): void {
    const s = this.state;
    for (const ev of events) {
      switch (ev.type) {
        case 'approach':
          s.events.emit('altarAttack', { index: ev.index });
          break;
        case 'threat':
          s.events.emit('candleThreat', { index: ev.index });
          s.events.emit('sfx', { name: 'whisper' });
          s.toast(STRINGS.coldWind, 'warn');
          break;
        case 'extinguish':
          s.events.emit('sfx', { name: 'candleWhoosh' });
          s.events.emit('candleChanged', { index: ev.index, state: 'out' });
          s.toast(STRINGS.candleOut, 'warn');
          break;
        case 'relit':
          s.events.emit('candleChanged', { index: ev.index, state: 'lit' });
          break;
        case 'complete':
          s.flags.ritualComplete = true;
          s.events.emit('ritualCompleted');
          s.toast(STRINGS.ritualComplete);
          break;
      }
    }
  }

  update(dt: number): void {
    if (!this.timer.active) return;
    const events = this.timer.update(dt);
    this.syncState();
    this.handle(events);
  }

  /** Debug: finish the ritual (solving the altar first if needed). */
  skip(): void {
    const s = this.state;
    if (s.flags.ritualComplete) return;
    if (!s.flags.altarSolved) {
      s.flags.altarSolved = true;
      s.events.emit('relicsPlaced');
    }
    if (!this.timer.active) this.timer.start();
    const ev = this.timer.forceComplete();
    this.syncState();
    this.handle(ev);
  }

  /** Abort any running ritual (checkpoint reload). */
  reset(): void {
    this.timer.reset();
    this.syncState();
    this.closePuzzle();
  }

  dispose(): void {
    this.closePuzzle();
    for (const off of this.offs) off();
    this.offs.length = 0;
  }
}
