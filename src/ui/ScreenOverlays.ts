/**
 * ScreenOverlays — title screen, content warning, how-to-play, chapter title cards, palm-leaf
 * manuscript reader, Old Monk dialogue, pause menu (journal, settings, controls), death overlay,
 * "click to continue" layer and the three endings with run statistics.
 */
import { rankFor } from '../core/ChapterManager';
import type { Difficulty, EndingKind, GameState, Settings } from '../core/GameState';
import { CUSTOM_KEYS, type ComfortMode, type CustomKey } from '../core/VisualFx';
import {
  CHAPTER_TITLES,
  CONTROLS_LIST,
  MANUSCRIPTS,
  MONK_DIALOGUE,
  SPEAKER_NAMES,
  STRINGS,
  missedManuscriptsText,
  RANKS,
  toKhmerDigits,
  type DialogueLine,
  type LocalizedText,
} from '../puzzles/LoreData';
import { surfaceDataURL } from '../world/TextureFactory';

export interface OverlayActions {
  newGame(difficulty?: Difficulty): void;
  continueGame(): void;
  resume(): void;
  restartCheckpoint(): void;
  returnToTitle(): void;
  unlockAudio(): void;
  /** A modal (reader / dialogue) closed — return to play. `viaClick` = inside a user gesture. */
  modalClosed(viaClick: boolean): void;
}

const CSS = `
.ov{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:auto;font-family:var(--font-kh);line-height:1.75;color:var(--gold);opacity:0;transition:opacity .5s}
.ov.show{opacity:1}
.ov .en,.ov small.en{font-family:var(--font-latin);color:#cdb98a}
.ov-btn{display:block;width:100%;margin:8px 0;padding:8px 18px;font-family:var(--font-kh);font-size:19px;line-height:1.7;color:var(--gold-bright);background:linear-gradient(90deg,rgba(40,30,14,.0),rgba(40,30,14,.85),rgba(40,30,14,0));border:none;border-top:1px solid rgba(216,176,90,.25);border-bottom:1px solid rgba(216,176,90,.25);cursor:pointer;transition:background .2s,color .2s}
.ov-btn small{display:block;font-family:var(--font-latin);font-size:12px;color:#c9b07a}
.ov-btn:hover:not(:disabled),.ov-btn:focus-visible{background:linear-gradient(90deg,rgba(80,58,20,0),rgba(90,64,22,.95),rgba(80,58,20,0));color:#fff3cc;outline:none}
.ov-btn:disabled{opacity:.38;cursor:default}
.ov-title{background:radial-gradient(ellipse at 50% 60%,rgba(0,0,0,0) 0%,rgba(0,0,0,.55) 70%,rgba(0,0,0,.85) 100%);flex-direction:column}
.ov-title h1{margin:0;font-size:clamp(54px,8vw,96px);font-weight:700;color:var(--gold-bright);text-shadow:0 0 30px rgba(216,140,40,.35),0 4px 10px #000;line-height:1.9}
.ov-title h2{margin:-10px 0 6px;font-family:var(--font-latin);font-size:clamp(18px,2.4vw,28px);letter-spacing:.32em;color:#e0c486;text-shadow:0 2px 8px #000}
.ov-title .tag{font-size:16px;color:#bda36e;margin-bottom:28px;text-shadow:0 2px 6px #000}
.ov-title .menu{width:min(360px,80vw)}
.ov-title .foot{position:absolute;bottom:18px;font-size:13px;color:#9c8458;text-shadow:0 1px 3px #000}
.ov-panel{width:min(760px,92vw);max-height:86vh;overflow:auto;padding:26px 30px;background:linear-gradient(180deg,rgba(16,13,10,.97),rgba(8,7,6,.98));border:1px solid rgba(216,176,90,.4);box-shadow:0 0 60px rgba(0,0,0,.85)}
.ov-panel h3{margin:0 0 4px;font-size:26px;color:var(--gold-bright)}
.ov-panel h3 small{display:block;font-family:var(--font-latin);font-size:14px;color:#c9b07a;font-weight:600}
.ov-panel p{font-size:18px;margin:10px 0}
.ov-dim{background:rgba(0,0,0,.72)}
.ov-controls{width:100%;border-collapse:collapse;margin:10px 0 16px}
.ov-controls td{padding:6px 8px;border-bottom:1px solid rgba(216,176,90,.15);font-size:17px}
.ov-controls td.k{font-family:var(--font-latin);color:var(--gold-bright);white-space:nowrap;width:120px}
.ov-card{background:transparent;pointer-events:none;flex-direction:column}
.ov-card .bar{position:absolute;left:0;right:0;height:11vh;background:#000;transition:transform .9s}
.ov-card .bar.top{top:0;transform:translateY(-100%)}
.ov-card .bar.bot{bottom:0;transform:translateY(100%)}
.ov-card.show .bar{transform:none}
.ov-card .num{font-size:clamp(34px,4.6vw,56px);font-weight:700;color:var(--gold-bright);text-shadow:0 0 24px rgba(0,0,0,.9),0 3px 8px #000}
.ov-card .en{font-size:clamp(14px,1.6vw,20px);letter-spacing:.25em;text-shadow:0 2px 6px #000}
.ov-reader{background:rgba(0,0,0,.78);flex-direction:column}
.ov-leaf{position:relative;width:min(980px,94vw);padding:34px 70px 30px;border-radius:14px/40px;box-shadow:0 10px 40px rgba(0,0,0,.9),inset 0 0 40px rgba(80,40,10,.55);color:#2a1808;background-size:180px 180px}
.ov-leaf::before,.ov-leaf::after{content:'';position:absolute;top:50%;width:16px;height:16px;margin-top:-8px;border-radius:50%;background:#1a0e06;box-shadow:inset 0 0 4px #000}
.ov-leaf::before{left:30px}.ov-leaf::after{right:30px}
.ov-leaf .ttl{font-size:16px;font-weight:700;color:#5a3010;margin-bottom:8px}
.ov-leaf .ttl small{font-family:var(--font-latin);font-weight:600;margin-left:8px;color:#6a4420}
.ov-leaf .kh{font-size:24px;line-height:1.95;color:#24140a}
.ov-leaf .en{font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:17px;color:#4a2e14;margin-top:14px;line-height:1.6}
.ov-hint{margin-top:16px;font-size:14px;color:#cdb98a}
.ov-hint b{font-family:var(--font-latin)}
.ov-dialog{align-items:flex-end;background:linear-gradient(0deg,rgba(0,0,0,.8),rgba(0,0,0,0) 45%)}
.ov-dialog .box{width:min(900px,92vw);margin-bottom:7vh;padding:16px 26px 14px;background:linear-gradient(90deg,rgba(10,8,6,.94),rgba(10,8,6,.86) 70%,rgba(0,0,0,.25));border-left:3px solid #ffb060;text-align:left;min-height:150px}
.ov-dialog .box.player{background:linear-gradient(270deg,rgba(8,10,14,.94),rgba(8,10,14,.86) 70%,rgba(0,0,0,.25));border-left:none;border-right:3px solid #9fd0e8;text-align:right}
.ov-dialog .who{font-size:17px;font-weight:700;color:#ffb060}
.ov-dialog .box.player .who{color:#9fd0e8}
.ov-dialog .who small{font-family:var(--font-latin);font-weight:600;margin:0 8px;color:#c9965a}
.ov-dialog .box.player .who small{color:#7fa8bc}
.ov-dialog .line{font-size:23px;color:#f6e6c0;text-shadow:0 2px 4px #000;min-height:1.75em}
.ov-dialog .box.player .line{color:#e6f2f6}
.ov-dialog .line-en{font-family:Georgia,serif;font-style:italic;font-size:16px;color:#cdb98a;margin-top:4px}
.ov-dialog .box.player .line-en{color:#a9c2cc}
.ov-pause .tabs{display:flex;gap:6px;margin:12px 0 4px;flex-wrap:wrap}
.ov-pause .tab{flex:1;min-width:120px;padding:6px;font-family:var(--font-kh);font-size:16px;border:1px solid rgba(216,176,90,.3);background:rgba(30,22,12,.8);color:#d8c08a;cursor:pointer;line-height:1.6}
.ov-pause .tab.on,.ov-pause .tab:hover,.ov-pause .tab:focus-visible{background:rgba(90,64,24,.9);color:#fff0c8;outline:none}
.ov-set{display:grid;grid-template-columns:1fr 1.2fr 48px;gap:10px 14px;align-items:center;margin-top:10px}
.ov-set label{font-size:16px}
.ov-set label small{display:block;font-family:var(--font-latin);font-size:11px;color:#b9a070}
.ov-set input[type=range]{width:100%;accent-color:#d8b05a}
.ov-set input[type=checkbox]{width:20px;height:20px;accent-color:#d8b05a}
.ov-select{width:100%;padding:4px 6px;font-family:var(--font-kh);font-size:15px;background:#1a140c;color:#f0dca8;border:1px solid rgba(216,176,90,.45);line-height:1.6}
.ov-set .v{font-family:var(--font-latin);font-size:13px;color:#e8d29a}
.ov-journal{list-style:none;padding:0;margin:10px 0}
.ov-journal li button{width:100%;text-align:left;padding:8px 12px;margin:4px 0;font-family:var(--font-kh);font-size:17px;border:1px solid rgba(216,176,90,.25);background:rgba(30,22,12,.7);color:#f0dca8;cursor:pointer;line-height:1.7}
.ov-journal li button small{font-family:var(--font-latin);color:#bfa676;margin-left:8px}
.ov-journal li button:hover,.ov-journal li button:focus-visible{background:rgba(90,64,24,.9);outline:none}
.ov-journal li.locked{padding:8px 12px;margin:4px 0;color:#6e5c3c;border:1px dashed rgba(216,176,90,.15)}
.ov-death{background:radial-gradient(ellipse at center,rgba(60,0,0,.55),rgba(0,0,0,.96));flex-direction:column}
.ov-death .big{font-size:40px;font-weight:700;color:#d84a3a;text-shadow:0 0 20px #400}
.ov-death .small{font-size:16px;color:#b48a7a}
.ov-resume{background:rgba(0,0,0,.45);flex-direction:column;cursor:pointer}
.ov-resume .big{font-size:28px;color:var(--gold-bright);text-shadow:0 2px 6px #000}
.ov-end{flex-direction:column;text-align:center;padding:24px}
.ov-end.bad{background:radial-gradient(ellipse at 50% 40%,rgba(30,0,0,.4),rgba(0,0,0,.96) 70%)}
.ov-end.good{background:linear-gradient(180deg,rgba(255,200,120,.18),rgba(40,20,6,.75) 70%)}
.ov-end .devour{position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at 50% 50%,rgba(0,0,0,0) 0,rgba(0,0,0,1) 0);animation:devour 6s forwards}
@keyframes devour{from{background:radial-gradient(circle at 50% 50%,rgba(0,0,0,0) 70%,rgba(0,0,0,1) 100%)}to{background:radial-gradient(circle at 50% 50%,rgba(0,0,0,.6) 0%,rgba(0,0,0,1) 30%)}}
.ov-end .inner{position:relative;max-width:760px}
.ov-end h1{margin:0;font-size:clamp(38px,5vw,60px);color:var(--gold-bright);text-shadow:0 0 24px rgba(0,0,0,.9)}
.ov-end.bad h1{color:#d84a3a}
.ov-end h1 small{display:block;font-family:var(--font-latin);font-size:18px;letter-spacing:.25em;color:#e0c486}
.ov-end .txt{font-size:21px;margin:18px 0 6px;color:#f3e2bc;text-shadow:0 2px 6px #000}
.ov-end .txt-en{font-family:var(--font-latin);font-size:15px;color:#d8c49a}
.ov-end .missed{margin-top:10px;font-size:17px;color:#ffc07a}
.ov-stats{display:flex;gap:28px;justify-content:center;margin:22px 0}
.ov-stats div{font-size:16px}
.ov-stats b{display:block;font-family:var(--font-latin);font-size:24px;color:var(--gold-bright)}
.ov-rank{margin:0 auto 22px;font-size:15px;color:#cdb98a}
.ov-rank b{display:block;font-size:26px;color:var(--gold-bright);line-height:1.8}
.ov-rank small{display:block;font-family:var(--font-latin);font-size:13px}
.ov-end .menu{width:min(320px,80vw);margin:0 auto}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  e.innerHTML = html;
  return e;
}

function btn(text: LocalizedText, onClick: () => void, extra = ''): HTMLButtonElement {
  const b = el('button', `ov-btn ${extra}`, `${text.kh}<small>${text.en}</small>`);
  b.addEventListener('click', onClick);
  return b;
}

function fmtTime(sec: number): string {
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export class ScreenOverlays {
  private title: HTMLDivElement | null = null;
  private pause: HTMLDivElement | null = null;
  private reader: HTMLDivElement | null = null;
  private dialog: HTMLDivElement | null = null;
  private death: HTMLDivElement | null = null;
  private resumeLayer: HTMLDivElement | null = null;
  private ending: HTMLDivElement | null = null;
  private card: HTMLDivElement | null = null;
  private cardTimer = 0;
  private dialogIndex = 0;
  private readerFromJournal = false;
  private readonly offs: (() => void)[] = [];
  private readonly onKey = (e: KeyboardEvent) => this.handleKey(e);

  constructor(
    private readonly root: HTMLElement,
    private readonly state: GameState,
    private readonly actions: OverlayActions,
  ) {
    if (!document.getElementById('ov-style')) {
      const st = document.createElement('style');
      st.id = 'ov-style';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    this.offs.push(
      state.events.on('chapterChanged', ({ chapter }) => this.showChapterCard(chapter)),
      state.events.on('openManuscript', ({ id }) => this.openReader(id, false)),
      state.events.on('openDialogue', ({ lines }) => this.openDialog(lines)),
      state.events.on('ending', ({ kind }) => this.showEnding(kind)),
      state.events.on('modeChanged', ({ mode }) => {
        if (mode === 'dead') this.showDeath();
        else this.hideDeath();
      }),
    );
    window.addEventListener('keydown', this.onKey);
  }

  /** Any blocking modal (reader / dialogue) open? */
  get modalOpen(): boolean {
    return this.reader !== null || this.dialog !== null;
  }

  private mount(node: HTMLDivElement): HTMLDivElement {
    this.root.appendChild(node);
    requestAnimationFrame(() => requestAnimationFrame(() => node.classList.add('show')));
    return node;
  }

  private unmount(node: HTMLDivElement | null, fade = true): void {
    if (!node) return;
    if (!fade) {
      node.remove();
      return;
    }
    node.classList.remove('show');
    node.style.pointerEvents = 'none';
    window.setTimeout(() => node.remove(), 500);
  }

  private handleKey(e: KeyboardEvent): void {
    if (e.repeat) return;
    if (this.dialog && (e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter')) {
      e.preventDefault();
      this.advanceDialog(false);
      return;
    }
    if (this.dialog && e.code === 'Escape') {
      this.closeDialog(false);
      return;
    }
    if (this.reader && (e.code === 'KeyE' || e.code === 'Escape' || e.code === 'Space')) {
      e.preventDefault();
      this.closeReader(false);
    }
  }

  // ---- content warning & title -----------------------------------------------------------------

  private warning: HTMLDivElement | null = null;

  showContentWarning(onAccept: () => void): void {
    const o = el('div', 'ov ov-dim');
    this.warning = o;
    const p = el(
      'div',
      'ov-panel',
      `<h3>${STRINGS.contentWarningTitle.kh}<small>${STRINGS.contentWarningTitle.en}</small></h3>
       <p>${STRINGS.contentWarning.kh}</p><p class="en" style="font-size:15px">${STRINGS.contentWarning.en}</p>`,
    );
    p.appendChild(
      btn(STRINGS.understood, () => {
        this.actions.unlockAudio();
        this.state.settings.contentWarningSeen = true;
        this.state.saveSettings();
        this.unmount(o);
        this.warning = null;
        onAccept();
      }),
    );
    o.appendChild(p);
    this.mount(o);
    (p.querySelector('button') as HTMLButtonElement).focus();
  }

  /** First run: choose Visual Comfort (Clean is the default and the first, focused button). */
  showComfortPrompt(onDone: () => void): void {
    const o = el('div', 'ov ov-dim');
    const p = el(
      'div',
      'ov-panel',
      `<h3>${STRINGS.comfortTitle.kh}<small>${STRINGS.comfortTitle.en}</small></h3>
       <p>${STRINGS.comfortPrompt.kh}</p><p class="en" style="font-size:15px">${STRINGS.comfortPrompt.en}</p>`,
    );
    const pick = (mode: ComfortMode) => {
      this.state.settings.comfort = mode;
      this.state.settings.comfortChosen = true;
      this.state.saveSettings();
      this.unmount(o);
      onDone();
    };
    const clean = btn(STRINGS.comfortClean, () => pick('clean'));
    clean.dataset.action = 'comfort-clean';
    clean.insertAdjacentHTML('beforeend', `<small>${STRINGS.comfortCleanDesc.kh} · ${STRINGS.comfortCleanDesc.en}</small>`);
    const cinematic = btn(STRINGS.comfortCinematic, () => pick('cinematic'));
    cinematic.dataset.action = 'comfort-cinematic';
    cinematic.insertAdjacentHTML('beforeend', `<small>${STRINGS.comfortCinematicDesc.kh} · ${STRINGS.comfortCinematicDesc.en}</small>`);
    p.append(clean, cinematic);
    o.appendChild(p);
    this.mount(o);
    clean.focus();
  }

  showTitle(): void {
    this.hideTitle(false);
    const hasSave = this.state.hasStoredSave();
    const o = el(
      'div',
      'ov ov-title',
      `<h1>${STRINGS.gameTitle.kh}</h1><h2>${STRINGS.gameTitle.en}</h2>
       <div class="tag">${STRINGS.subtitle.kh} · <span class="en">${STRINGS.subtitle.en}</span></div>`,
    );
    const menu = el('div', 'menu');
    const ng = btn(STRINGS.newGame, () => {
      this.actions.unlockAudio();
      this.showDifficulty();
    });
    ng.dataset.action = 'new-game';
    const cont = btn(STRINGS.continueGame, () => {
      this.actions.unlockAudio();
      this.actions.continueGame();
    });
    cont.dataset.action = 'continue';
    cont.disabled = !hasSave;
    const how = btn(STRINGS.howToPlay, () => {
      this.actions.unlockAudio();
      this.showHowTo();
    });
    menu.append(ng, cont, how);
    o.appendChild(menu);
    o.appendChild(el('div', 'foot', `Keyboard + Mouse · ${STRINGS.subtitles.en.includes('English') ? 'Khmer / English' : ''}`));
    this.title = this.mount(o);
    ng.focus();
  }

  /** New Game: choose Story Mode or Nightmare Mode. */
  private showDifficulty(): void {
    const o = el('div', 'ov ov-dim');
    o.style.zIndex = '30';
    const p = el('div', 'ov-panel', `<h3>${STRINGS.chooseDifficulty.kh}<small>${STRINGS.chooseDifficulty.en}</small></h3>`);
    const pick = (d: Difficulty) => {
      this.unmount(o, false);
      this.actions.newGame(d);
    };
    const story = btn(STRINGS.story, () => pick('story'));
    story.dataset.action = 'story';
    story.insertAdjacentHTML('beforeend', `<small>${STRINGS.storyDesc.kh} · ${STRINGS.storyDesc.en}</small>`);
    const nightmare = btn(STRINGS.nightmare, () => pick('nightmare'));
    nightmare.dataset.action = 'nightmare';
    nightmare.insertAdjacentHTML('beforeend', `<small>${STRINGS.nightmareDesc.kh} · ${STRINGS.nightmareDesc.en}</small>`);
    p.append(story, nightmare, btn(STRINGS.back, () => this.unmount(o)));
    o.appendChild(p);
    this.mount(o);
    story.focus();
  }

  hideTitle(fade = true): void {
    this.unmount(this.title, fade);
    this.title = null;
  }

  private controlsTable(): string {
    return `<table class="ov-controls">${CONTROLS_LIST.map((c) => `<tr><td class="k">${c.key}</td><td>${c.action.kh} <small class="en">· ${c.action.en}</small></td></tr>`).join('')}</table>`;
  }

  private showHowTo(): void {
    const o = el('div', 'ov ov-dim');
    o.style.zIndex = '30';
    const p = el(
      'div',
      'ov-panel',
      `<h3>${STRINGS.howToPlay.kh}<small>${STRINGS.howToPlay.en}</small></h3>
       <p>${STRINGS.howToPlayBody.kh}</p><p class="en" style="font-size:15px">${STRINGS.howToPlayBody.en}</p>
       ${this.controlsTable()}`,
    );
    p.appendChild(btn(STRINGS.back, () => this.unmount(o)));
    o.appendChild(p);
    this.mount(o);
  }

  // ---- chapter cards -------------------------------------------------------------------------

  showChapterCard(ch: 1 | 2 | 3): void {
    this.unmount(this.card, false);
    window.clearTimeout(this.cardTimer);
    const t = CHAPTER_TITLES[ch];
    const o = el('div', 'ov ov-card', `<div class="bar top"></div><div class="bar bot"></div><div class="num">${t.kh}</div><div class="en">${t.en}</div>`);
    this.card = this.mount(o);
    this.cardTimer = window.setTimeout(() => {
      this.unmount(this.card);
      this.card = null;
    }, 3600);
  }

  // ---- manuscript reader -------------------------------------------------------------------------

  openReader(id: number, fromJournal: boolean): void {
    const ms = MANUSCRIPTS.find((m) => m.id === id);
    if (!ms) return;
    this.closeReader(false, true);
    this.readerFromJournal = fromJournal;
    if (!fromJournal) this.state.setMode('modal');
    const o = el('div', 'ov ov-reader');
    o.style.zIndex = '35';
    const leaf = el(
      'div',
      'ov-leaf',
      `<div class="ttl">${ms.title.kh}<small>${ms.title.en}</small></div>
       <div class="kh">${ms.kh}</div>
       ${this.state.settings.subtitles ? `<div class="en">${ms.en}</div>` : ''}`,
    );
    leaf.style.backgroundImage = `url(${surfaceDataURL('palmLeaf')})`;
    leaf.setAttribute('role', 'document');
    o.appendChild(leaf);
    const hint = el('div', 'ov-hint', `[<b>E</b>] / [<b>Esc</b>] ${STRINGS.close.kh} · <span class="en">${STRINGS.close.en}</span>`);
    o.appendChild(hint);
    const close = btn(STRINGS.close, () => this.closeReader(true));
    close.style.width = '220px';
    close.dataset.action = 'close-reader';
    o.appendChild(close);
    this.reader = this.mount(o);
  }

  closeReader(viaClick: boolean, silent = false): void {
    if (!this.reader) return;
    this.unmount(this.reader);
    this.reader = null;
    if (silent) return;
    if (!this.readerFromJournal) this.actions.modalClosed(viaClick);
  }

  // ---- conversation (monk ⇄ player) ------------------------------------------------------------

  private typeTimer = 0;
  private typeDone = true;
  private typeFinish: (() => void) | null = null;

  private dialogue: readonly DialogueLine[] = MONK_DIALOGUE;

  private openDialog(lines: readonly DialogueLine[]): void {
    this.dialogue = lines;
    this.closeDialog(false, true);
    this.state.setMode('modal');
    this.dialogIndex = 0;
    const o = el('div', 'ov ov-dialog');
    o.style.zIndex = '35';
    const box = el('div', 'box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-live', 'polite');
    o.appendChild(box);
    o.addEventListener('click', () => this.advanceDialog(true));
    this.dialog = this.mount(o);
    this.renderDialog();
  }

  private dialogLines(): readonly DialogueLine[] {
    return this.dialogue;
  }

  /** Split into grapheme clusters so Khmer subscripts/vowels are never revealed half-formed. */
  private graphemes(text: string): string[] {
    const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: string }) => { segment(t: string): Iterable<{ segment: string }> } }).Segmenter;
    if (Seg) return Array.from(new Seg('km', { granularity: 'grapheme' }).segment(text), (s) => s.segment);
    return Array.from(text);
  }

  private renderDialog(): void {
    if (!this.dialog) return;
    const lines = this.dialogLines();
    const line = lines[this.dialogIndex];
    if (!line) return;
    window.clearInterval(this.typeTimer);
    const box = this.dialog.querySelector('.box') as HTMLDivElement;
    const last = this.dialogIndex >= lines.length - 1;
    const who = SPEAKER_NAMES[line.speaker];
    box.className = `box ${line.speaker}`;
    box.innerHTML = `<div class="who">${who.kh}<small>${who.en}</small></div>
      <div class="line"></div>
      ${this.state.settings.subtitles ? `<div class="line-en">${line.en}</div>` : ''}
      <div class="ov-hint">[<b>E</b>] ${last ? STRINGS.close.kh : STRINGS.next.kh} · <span class="en">${last ? STRINGS.close.en : STRINGS.next.en}</span>  ${toKhmerDigits(this.dialogIndex + 1)}/${toKhmerDigits(lines.length)}</div>`;
    const target = box.querySelector('.line') as HTMLDivElement;
    const parts = this.graphemes(line.kh);
    this.state.dialogueSpeaker = line.speaker;
    this.state.events.emit('voice', { speaker: line.speaker, syllables: Math.max(3, Math.min(16, Math.round(parts.length / 3))) });
    let shown = 0;
    this.typeDone = false;
    this.typeFinish = () => {
      window.clearInterval(this.typeTimer);
      target.textContent = line.kh;
      this.typeDone = true;
      this.typeFinish = null;
    };
    this.typeTimer = window.setInterval(() => {
      shown = Math.min(parts.length, shown + 2);
      target.textContent = parts.slice(0, shown).join('');
      if (shown >= parts.length) this.typeFinish?.();
    }, 34);
  }

  private advanceDialog(viaClick: boolean): void {
    if (!this.dialog) return;
    // first press completes the line that is still being spoken
    if (!this.typeDone && this.typeFinish) {
      this.typeFinish();
      return;
    }
    this.dialogIndex++;
    this.state.events.emit('sfx', { name: 'click' });
    if (this.dialogIndex >= this.dialogLines().length) {
      this.closeDialog(viaClick);
      return;
    }
    this.renderDialog();
  }

  private closeDialog(viaClick: boolean, silent = false): void {
    if (!this.dialog) return;
    window.clearInterval(this.typeTimer);
    this.typeFinish = null;
    this.typeDone = true;
    this.state.dialogueSpeaker = null;
    this.unmount(this.dialog);
    this.dialog = null;
    if (!silent) this.actions.modalClosed(viaClick);
  }

  // ---- pause menu ------------------------------------------------------------------------------

  get pauseOpen(): boolean {
    return this.pause !== null;
  }

  showPause(): void {
    if (this.pause) return;
    const o = el('div', 'ov ov-dim ov-pause');
    o.style.zIndex = '30';
    const p = el('div', 'ov-panel', `<h3>${STRINGS.paused.kh}<small>${STRINGS.paused.en}</small></h3>`);
    const tabs = el('div', 'tabs');
    const body = el('div', 'body');
    const tabDefs: [LocalizedText, () => void][] = [
      [{ kh: 'ម៉ឺនុយ', en: 'Menu' }, () => this.renderPauseMain(body)],
      [STRINGS.journal, () => this.renderJournal(body)],
      [STRINGS.settings, () => this.renderSettings(body)],
      [STRINGS.controls, () => (body.innerHTML = this.controlsTable())],
    ];
    tabDefs.forEach(([label, fn], i) => {
      const t = el('button', `tab${i === 0 ? ' on' : ''}`, `${label.kh} <small class="en">${label.en}</small>`);
      t.addEventListener('click', () => {
        tabs.querySelectorAll('.tab').forEach((x) => x.classList.remove('on'));
        t.classList.add('on');
        fn();
      });
      tabs.appendChild(t);
    });
    p.append(tabs, body);
    o.appendChild(p);
    this.renderPauseMain(body);
    this.pause = this.mount(o);
  }

  private renderPauseMain(body: HTMLElement): void {
    body.innerHTML = '';
    const r = btn(STRINGS.resume, () => this.actions.resume());
    r.dataset.action = 'resume';
    body.append(
      r,
      btn(STRINGS.restartCheckpoint, () => this.actions.restartCheckpoint()),
      btn(STRINGS.returnTitle, () => this.actions.returnToTitle()),
    );
    r.focus();
  }

  private renderJournal(body: HTMLElement): void {
    body.innerHTML = '';
    const ul = el('ul', 'ov-journal');
    if (this.state.manuscripts.size === 0) body.appendChild(el('p', '', `${STRINGS.journalEmpty.kh} <small class="en">${STRINGS.journalEmpty.en}</small>`));
    for (const ms of MANUSCRIPTS) {
      const li = document.createElement('li');
      if (this.state.manuscripts.has(ms.id)) {
        const b = el('button', '', `${ms.title.kh}<small>${ms.title.en}</small>`);
        b.addEventListener('click', () => this.openReader(ms.id, true));
        li.appendChild(b);
      } else {
        li.className = 'locked';
        li.textContent = `${toKhmerDigits(ms.id)}. ?????`;
      }
      ul.appendChild(li);
    }
    body.appendChild(ul);
  }

  private renderSettings(body: HTMLElement): void {
    body.innerHTML = '';
    const s = this.state.settings;
    const grid = el('div', 'ov-set');
    const slider = (label: LocalizedText, key: keyof Settings, min: number, max: number, step: number, fmt: (v: number) => string) => {
      const l = el('label', '', `${label.kh}<small>${label.en}</small>`);
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(s[key]);
      input.setAttribute('aria-label', label.en);
      const v = el('span', 'v', fmt(Number(input.value)));
      input.addEventListener('input', () => {
        (s as unknown as Record<string, number>)[key] = Number(input.value);
        v.textContent = fmt(Number(input.value));
        this.state.saveSettings();
      });
      grid.append(l, input, v);
    };
    const check = (label: LocalizedText, key: keyof Settings) => {
      const l = el('label', '', `${label.kh}<small>${label.en}</small>`);
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(s[key]);
      input.setAttribute('aria-label', label.en);
      input.addEventListener('change', () => {
        (s as unknown as Record<string, boolean>)[key] = input.checked;
        this.state.saveSettings();
      });
      grid.append(l, input, el('span', 'v', ''));
    };
    const pct = (v: number) => `${Math.round(v * 100)}%`;
    slider(STRINGS.masterVolume, 'master', 0, 1, 0.05, pct);
    slider(STRINGS.musicVolume, 'music', 0, 1, 0.05, pct);
    slider(STRINGS.sfxVolume, 'sfx', 0, 1, 0.05, pct);
    slider(STRINGS.sensitivity, 'sensitivity', 0.2, 3, 0.05, (v) => v.toFixed(2));
    slider(STRINGS.fov, 'fov', 60, 100, 1, (v) => `${v}°`);
    {
      const l = el('label', '', `${STRINGS.quality.kh}<small>${STRINGS.quality.en}</small>`);
      const sel = document.createElement('select');
      sel.className = 'ov-select';
      sel.setAttribute('aria-label', STRINGS.quality.en);
      for (const [value, label] of [
        ['low', STRINGS.qualityLow],
        ['medium', STRINGS.qualityMedium],
        ['high', STRINGS.qualityHigh],
      ] as const) {
        const o = document.createElement('option');
        o.value = value;
        o.textContent = `${label.kh} · ${label.en}`;
        o.selected = s.quality === value;
        sel.appendChild(o);
      }
      sel.addEventListener('change', () => {
        s.quality = sel.value === 'low' ? 'low' : sel.value === 'high' ? 'high' : 'medium';
        this.state.saveSettings();
      });
      grid.append(l, sel, el('span', 'v', ''));
    }
    {
      // Visual Comfort: Clean (default) / Cinematic / Custom sliders
      const l = el('label', '', `${STRINGS.comfortTitle.kh}<small>${STRINGS.comfortTitle.en}</small>`);
      const sel = document.createElement('select');
      sel.className = 'ov-select';
      sel.dataset.setting = 'comfort';
      sel.setAttribute('aria-label', STRINGS.comfortTitle.en);
      for (const [value, label] of [
        ['clean', STRINGS.comfortClean],
        ['cinematic', STRINGS.comfortCinematic],
        ['custom', STRINGS.comfortCustom],
      ] as const) {
        const o = document.createElement('option');
        o.value = value;
        o.textContent = `${label.kh} · ${label.en}`;
        o.selected = s.comfort === value;
        sel.appendChild(o);
      }
      sel.addEventListener('change', () => {
        s.comfort = sel.value === 'cinematic' ? 'cinematic' : sel.value === 'custom' ? 'custom' : 'clean';
        s.comfortChosen = true;
        this.state.saveSettings();
        this.renderSettings(body);
      });
      grid.append(l, sel, el('span', 'v', ''));
      if (s.comfort === 'custom') {
        const labels: Record<CustomKey, LocalizedText> = {
          grain: STRINGS.fxGrain,
          vignette: STRINGS.fxVignette,
          mist: STRINGS.fxMist,
          bloom: STRINGS.fxBloom,
          flicker: STRINGS.fxFlicker,
          headBob: STRINGS.fxHeadBob,
          shake: STRINGS.fxShake,
          hallucinations: STRINGS.fxHallucinations,
          lightning: STRINGS.fxLightning,
        };
        for (const key of CUSTOM_KEYS) {
          const cl = el('label', '', `— ${labels[key].kh}<small>${labels[key].en}</small>`);
          const input = document.createElement('input');
          input.type = 'range';
          input.min = '0';
          input.max = '1';
          input.step = '0.05';
          input.value = String(s.custom[key]);
          input.dataset.fx = key;
          input.setAttribute('aria-label', labels[key].en);
          const v = el('span', 'v', pct(s.custom[key]));
          input.addEventListener('input', () => {
            s.custom[key] = Number(input.value);
            v.textContent = pct(s.custom[key]);
            this.state.saveSettings();
          });
          grid.append(cl, input, v);
        }
      }
    }
    check(STRINGS.adaptiveResolution, 'adaptiveResolution');
    check(STRINGS.reduceMotion, 'reduceMotion');
    check(STRINGS.reduceJumpscare, 'reduceJumpscare');
    check(STRINGS.reduceFlashes, 'reduceFlashes');
    check(STRINGS.mirrorHoldSetting, 'mirrorHold');
    check(STRINGS.subtitles, 'subtitles');
    body.appendChild(grid);
  }

  hidePause(): void {
    this.closeReader(false, true);
    this.unmount(this.pause);
    this.pause = null;
  }

  // ---- click to continue ------------------------------------------------------------------------

  showResumeLayer(show: boolean): void {
    if (show && !this.resumeLayer) {
      const o = el('div', 'ov ov-resume', `<div class="big">${STRINGS.clickToResume.kh}</div><div class="en">${STRINGS.clickToResume.en}</div>`);
      o.style.zIndex = '25';
      o.dataset.action = 'resume-layer';
      o.addEventListener('click', () => this.actions.resume());
      this.resumeLayer = this.mount(o);
    } else if (!show && this.resumeLayer) {
      this.unmount(this.resumeLayer, false);
      this.resumeLayer = null;
    }
  }

  // ---- death & endings -------------------------------------------------------------------------

  private showDeath(): void {
    if (this.death) return;
    const o = el(
      'div',
      'ov ov-death',
      `<div class="big">${STRINGS.caught.kh}</div><div class="en">${STRINGS.caught.en}</div><div class="small" style="margin-top:18px">${STRINGS.respawning.kh} · <span class="en">${STRINGS.respawning.en}</span></div>`,
    );
    o.style.zIndex = '28';
    this.death = this.mount(o);
  }

  private hideDeath(): void {
    this.unmount(this.death);
    this.death = null;
  }

  showEnding(kind: EndingKind): void {
    this.hideEnding();
    const s = this.state;
    const title = kind === 'bad' ? STRINGS.endingBadTitle : kind === 'true' ? STRINGS.endingTrueTitle : STRINGS.endingBittersweetTitle;
    const text = kind === 'bad' ? STRINGS.endingBad : kind === 'true' ? STRINGS.endingTrue : STRINGS.endingBittersweet;
    const missed = 8 - s.manuscripts.size;
    const notes: LocalizedText[] = [];
    if (kind === 'bittersweet') {
      if (missed > 0) notes.push(missedManuscriptsText(missed));
      if (!s.flags.rosaryReturned) notes.push(STRINGS.rosaryMissed);
    }
    const rank = RANKS[rankFor(kind, s.coins)];
    const o = el(
      'div',
      `ov ov-end ${kind === 'bad' ? 'bad' : 'good'}`,
      `${kind === 'bad' ? '<div class="devour"></div>' : ''}
      <div class="inner">
        <h1 data-ending="${kind}">${title.kh}<small>${title.en}</small></h1>
        <div class="txt">${text.kh}</div>
        <div class="txt-en">${text.en}</div>
        ${notes.map((n) => `<div class="missed">${n.kh} · <span class="en">${n.en}</span></div>`).join('')}
        <div class="ov-stats">
          <div>${STRINGS.statTime.kh}<b>${fmtTime(s.stats.playTime)}</b></div>
          <div>${STRINGS.statManuscripts.kh}<b>${s.manuscripts.size}/8</b></div>
          <div>${STRINGS.statHidden.kh}<b>${s.stats.timesHidden}</b></div>
          <div>${STRINGS.statCoins.kh}<b>${s.coins}/8</b></div>
          <div>${STRINGS.statDeaths.kh}<b>${s.stats.deaths}</b></div>
        </div>
        <div class="ov-rank" data-rank="${rankFor(kind, s.coins)}">${STRINGS.statRank.kh} · <span class="en">${STRINGS.statRank.en}</span><b>${rank.kh}</b><small class="en">${rank.en}</small></div>
        <div class="menu"></div>
      </div>`,
    );
    o.style.zIndex = '32';
    o.style.transitionDuration = '2.5s';
    const b = btn(STRINGS.returnTitle, () => this.actions.returnToTitle());
    b.dataset.action = 'return-title';
    o.querySelector('.menu')?.appendChild(b);
    this.ending = this.mount(o);
  }

  hideEnding(): void {
    this.unmount(this.ending, false);
    this.ending = null;
  }

  /** Close everything (return to title). */
  closeAll(): void {
    this.unmount(this.warning, false);
    this.warning = null;
    this.hidePause();
    this.closeReader(false, true);
    this.closeDialog(false, true);
    this.hideDeath();
    this.hideEnding();
    this.showResumeLayer(false);
    this.unmount(this.card, false);
    this.card = null;
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    window.removeEventListener('keydown', this.onKey);
    this.closeAll();
    this.hideTitle(false);
  }
}
