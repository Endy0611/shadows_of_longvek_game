/**
 * ZodiacPuzzle — Puzzle 1: the Khmer zodiac stone lock sealing the crypt. A DOM modal with three
 * carved stone dials (click / scroll / ◀ ▶). Solution: Year of the Naga, Full Moon, Midnight.
 */
import type { GameState } from '../core/GameState';
import { STRINGS, ZODIAC_DIALS } from './LoreData';
import { surfaceDataURL } from '../world/TextureFactory';

export const ZODIAC_SOLUTION: readonly [number, number, number] = [4, 2, 1];

export function checkZodiac(dials: readonly number[]): boolean {
  return dials.length === 3 && dials.every((v, i) => v === ZODIAC_SOLUTION[i]);
}

export function rotateDial(value: number, delta: number, count: number): number {
  return (((value + delta) % count) + count) % count;
}

const CSS = `
.zp-backdrop{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(8,10,12,.82),rgba(0,0,0,.95));pointer-events:auto;z-index:40;opacity:0;transition:opacity .35s}
.zp-backdrop.show{opacity:1}
.zp-panel{width:min(880px,94vw);padding:28px 28px 22px;border:1px solid rgba(216,176,90,.45);background:linear-gradient(180deg,rgba(20,18,14,.96),rgba(10,9,8,.97));box-shadow:0 0 60px rgba(0,0,0,.8),inset 0 0 40px rgba(216,176,90,.06);color:var(--gold);text-align:center;font-family:var(--font-kh);line-height:1.7}
.zp-title{font-size:28px;font-weight:700;margin:0}
.zp-title-en{font-family:var(--font-latin);font-size:15px;color:#c9b07a;margin:0 0 4px}
.zp-hint{font-size:16px;color:#cdbb92;margin:0 0 18px}
.zp-dials{display:flex;gap:18px;justify-content:center;flex-wrap:wrap}
.zp-dial{flex:1 1 220px;max-width:260px;display:flex;flex-direction:column;align-items:center;gap:8px}
.zp-dlabel{font-size:18px;font-weight:600}
.zp-dlabel small{display:block;font-family:var(--font-latin);font-size:12px;color:#bfa676}
.zp-row{display:flex;align-items:center;gap:8px}
.zp-arrow{width:40px;height:40px;border-radius:50%;border:1px solid rgba(216,176,90,.5);background:rgba(30,26,20,.9);color:var(--gold);font-size:16px;cursor:pointer}
.zp-arrow:hover,.zp-arrow:focus-visible{background:rgba(70,56,30,.9);outline:none;border-color:var(--gold-bright)}
.zp-stone{width:150px;height:150px;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;background-size:220px;box-shadow:inset 0 0 0 6px rgba(0,0,0,.35),inset 0 0 30px rgba(0,0,0,.8),0 6px 18px rgba(0,0,0,.7);transition:transform .35s cubic-bezier(.2,.8,.2,1);border:2px solid rgba(120,100,60,.6)}
.zp-stone .kh{font-size:26px;font-weight:700;color:#f0e2bc;text-shadow:0 2px 0 #000,0 0 10px rgba(0,0,0,.9);line-height:1.8}
.zp-stone .en{font-family:var(--font-latin);font-size:12px;color:#e3d2a4;text-shadow:0 1px 2px #000}
.zp-actions{margin-top:22px;display:flex;gap:14px;justify-content:center}
.zp-btn{font-family:var(--font-kh);font-size:17px;padding:8px 22px;border:1px solid rgba(216,176,90,.6);background:rgba(40,32,18,.9);color:var(--gold-bright);cursor:pointer;line-height:1.7}
.zp-btn small{font-family:var(--font-latin);font-size:12px;color:#cdb98a;margin-left:6px}
.zp-btn:hover,.zp-btn:focus-visible{background:rgba(90,70,32,.95);outline:none}
.zp-msg{min-height:30px;margin-top:10px;font-size:16px;color:#e8c787}
.zp-shake{animation:zpshake .45s}
@keyframes zpshake{0%,100%{transform:translateX(0)}20%{transform:translateX(-10px)}40%{transform:translateX(9px)}60%{transform:translateX(-6px)}80%{transform:translateX(4px)}}
`;

export class ZodiacPuzzle {
  private el: HTMLDivElement | null = null;
  private stones: HTMLDivElement[] = [];
  private msg: HTMLDivElement | null = null;
  private panel: HTMLDivElement | null = null;
  private rotations = [0, 0, 0];
  private solvedTimer = 0;
  private readonly onKey = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (e.code === 'Escape' || e.code === 'KeyE') {
      e.preventDefault();
      this.close();
    }
  };

  constructor(
    private readonly root: HTMLElement,
    private readonly state: GameState,
    private readonly onClosed: () => void,
  ) {
    if (!document.getElementById('zp-style')) {
      const st = document.createElement('style');
      st.id = 'zp-style';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
  }

  get isOpen(): boolean {
    return this.el !== null;
  }

  open(): void {
    if (this.el || this.state.flags.cryptOpen) return;
    const el = document.createElement('div');
    el.className = 'zp-backdrop';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', STRINGS.zodiacTitle.en);
    const stoneUrl = surfaceDataURL('mossyStone');
    el.innerHTML = `
      <div class="zp-panel">
        <h2 class="zp-title">${STRINGS.zodiacTitle.kh}</h2>
        <p class="zp-title-en">${STRINGS.zodiacTitle.en}</p>
        <p class="zp-hint">${STRINGS.zodiacHint.kh} — <span style="font-family:var(--font-latin);font-size:13px">${STRINGS.zodiacHint.en}</span></p>
        <div class="zp-dials"></div>
        <div class="zp-msg" aria-live="polite"></div>
        <div class="zp-actions">
          <button class="zp-btn" data-act="confirm">${STRINGS.confirm.kh}<small>${STRINGS.confirm.en}</small></button>
          <button class="zp-btn" data-act="close">${STRINGS.close.kh}<small>${STRINGS.close.en} (Esc)</small></button>
        </div>
      </div>`;
    const dialsEl = el.querySelector('.zp-dials') as HTMLDivElement;
    this.stones = [];
    ZODIAC_DIALS.forEach((dial, i) => {
      const d = document.createElement('div');
      d.className = 'zp-dial';
      d.innerHTML = `<div class="zp-dlabel">${dial.label.kh}<small>${dial.label.en}</small></div>
        <div class="zp-row">
          <button class="zp-arrow" data-dial="${i}" data-dir="-1" aria-label="previous ${dial.label.en}">◀</button>
          <div class="zp-stone" data-dial="${i}" tabindex="0"></div>
          <button class="zp-arrow" data-dial="${i}" data-dir="1" aria-label="next ${dial.label.en}">▶</button>
        </div>`;
      const stone = d.querySelector('.zp-stone') as HTMLDivElement;
      stone.style.backgroundImage = `url(${stoneUrl})`;
      stone.addEventListener('wheel', (e) => {
        e.preventDefault();
        this.turn(i, e.deltaY > 0 ? 1 : -1);
      });
      stone.addEventListener('click', () => this.turn(i, 1));
      stone.addEventListener('keydown', (e) => {
        if (e.code === 'ArrowRight' || e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          this.turn(i, 1);
        }
        if (e.code === 'ArrowLeft') this.turn(i, -1);
      });
      this.stones.push(stone);
      dialsEl.appendChild(d);
    });
    el.querySelectorAll<HTMLButtonElement>('.zp-arrow').forEach((b) =>
      b.addEventListener('click', () => this.turn(Number(b.dataset.dial), Number(b.dataset.dir))),
    );
    el.querySelector('[data-act="confirm"]')?.addEventListener('click', () => this.confirm());
    el.querySelector('[data-act="close"]')?.addEventListener('click', () => this.close());
    this.msg = el.querySelector('.zp-msg');
    this.panel = el.querySelector('.zp-panel');
    this.root.appendChild(el);
    this.el = el;
    window.addEventListener('keydown', this.onKey);
    this.render();
    requestAnimationFrame(() => el.classList.add('show'));
  }

  /** Rotate dial `i` by `dir` (exposed for tests/debug). */
  turn(i: number, dir: number): void {
    const dial = ZODIAC_DIALS[i];
    if (!dial) return;
    const dials = this.state.zodiacDials;
    dials[i] = rotateDial(dials[i] ?? 0, dir, dial.options.length);
    this.rotations[i] = (this.rotations[i] ?? 0) + dir * (360 / dial.options.length);
    this.state.events.emit('sfx', { name: 'tick' });
    this.render();
  }

  private render(): void {
    ZODIAC_DIALS.forEach((dial, i) => {
      const stone = this.stones[i];
      if (!stone) return;
      const opt = dial.options[this.state.zodiacDials[i] ?? 0];
      stone.innerHTML = `<span class="kh">${opt?.kh ?? ''}</span><span class="en">${opt?.en ?? ''}</span>`;
      stone.style.backgroundPosition = `${(this.rotations[i] ?? 0) * 0.6}px ${(this.rotations[i] ?? 0) * 0.3}px`;
      stone.setAttribute('aria-label', `${dial.label.en}: ${opt?.en ?? ''}`);
    });
  }

  confirm(): void {
    if (checkZodiac(this.state.zodiacDials)) {
      this.state.flags.cryptOpen = true;
      this.state.events.emit('sfx', { name: 'stoneGrind' });
      this.state.events.emit('gateOpened', { gate: 'crypt', instant: false });
      this.state.toast(STRINGS.cryptOpens);
      if (this.msg) this.msg.textContent = `${STRINGS.cryptOpens.kh} — ${STRINGS.cryptOpens.en}`;
      this.solvedTimer = window.setTimeout(() => this.close(), 1100);
    } else {
      this.state.events.emit('sfx', { name: 'thud' });
      if (this.msg) this.msg.textContent = `${STRINGS.wrongCombination.kh} — ${STRINGS.wrongCombination.en}`;
      this.panel?.classList.remove('zp-shake');
      void this.panel?.offsetWidth;
      this.panel?.classList.add('zp-shake');
    }
  }

  close(): void {
    if (!this.el) return;
    window.clearTimeout(this.solvedTimer);
    window.removeEventListener('keydown', this.onKey);
    this.el.remove();
    this.el = null;
    this.stones = [];
    this.onClosed();
  }

  dispose(): void {
    this.close();
  }
}
