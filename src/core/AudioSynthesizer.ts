/**
 * AudioSynthesizer — every sound is synthesised with the Web Audio API (no audio files).
 * Graph: [sfx | ambience | music] buses → master → DynamicsCompressor → destination.
 * The context is created/resumed only on the first user gesture. One-shot voices are capped (~24).
 */
import { WHISPERS, type Speaker } from '../puzzles/LoreData';
import type { GameState, SfxName, Surface } from './GameState';

const MAX_VOICES = 24;

interface Continuous {
  stop(): void;
}

export class AudioSynthesizer {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private ambBus!: GainNode;
  private musicBus!: GainNode;
  private noise!: AudioBuffer;
  private voices = 0;
  private readonly continuous: Continuous[] = [];
  private readonly offs: (() => void)[] = [];
  // dynamic layers
  private droneGain!: GainNode;
  private droneOscA!: OscillatorNode;
  private droneOscB!: OscillatorNode;
  private whisperGain!: GainNode;
  private torchRoar!: GainNode;
  private windGain!: GainNode;
  private rainGain!: GainNode;
  private heartTimer = 0;
  private drumTimer = 0;
  private drumAlt = false;
  private crackleTimer = 0;
  private insectTimer = 1;
  private creakTimer = 5;
  private seed = 12345;
  private whisperTimer = 16;
  private jingleTimer = 0;

  constructor(private readonly state: GameState) {
    const s = state;
    this.offs.push(
      s.events.on('sfx', ({ name }) => this.play(name)),
      s.events.on('footstep', ({ surface, sprint }) => this.footstep(surface, sprint)),
      s.events.on('gateOpened', ({ gate, instant }) => {
        if (!instant && gate !== 'crypt') this.play('gate');
      }),
      s.events.on('settingsChanged', () => this.applyVolumes()),
      s.events.on('ending', ({ kind }) => this.endingChord(kind === 'bad')),
      s.events.on('manuscriptCollected', () => this.play('pickup')),
      s.events.on('wellWhisper', () => {
        this.whisper((this.ctx?.currentTime ?? 0) + 0.1, 2.2);
        this.play('drip');
      }),
      s.events.on('gust', () => this.play('gust')),
      s.events.on('voice', ({ speaker, syllables }) => this.speak(speaker, syllables)),
      s.events.on('bark', ({ speaker, text }) => this.speak(speaker, Math.max(3, Math.min(10, Math.round(text.kh.length / 6))))),
    );
  }

  private rand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  get ready(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Must be called from a user gesture (click). Safe to call repeatedly. */
  unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 12;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.25;
      comp.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.connect(comp);
      this.sfxBus = ctx.createGain();
      this.ambBus = ctx.createGain();
      this.musicBus = ctx.createGain();
      this.sfxBus.connect(this.master);
      this.ambBus.connect(this.master);
      this.musicBus.connect(this.master);
      const len = ctx.sampleRate * 2;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = this.rand() * 2 - 1;
      this.applyVolumes();
      this.startAmbience();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  applyVolumes(): void {
    if (!this.ctx) return;
    const st = this.state.settings;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(st.master, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(st.sfx, t, 0.05);
    this.ambBus.gain.setTargetAtTime(st.music, t, 0.05);
    this.musicBus.gain.setTargetAtTime(st.music, t, 0.05);
  }

  // =============================================================================================
  // Building blocks
  // =============================================================================================

  private noiseSrc(loop = true): AudioBufferSourceNode {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = loop;
    return src;
  }

  /** Reserve a voice; returns false when the cap is reached. */
  private voice(lifetime: number): boolean {
    if (this.voices >= MAX_VOICES) return false;
    this.voices++;
    window.setTimeout(() => {
      this.voices = Math.max(0, this.voices - 1);
    }, lifetime * 1000 + 50);
    return true;
  }

  private envGain(t0: number, attack: number, hold: number, release: number, peak: number, dest: AudioNode): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + Math.max(0.002, attack));
    g.gain.setValueAtTime(Math.max(0.0002, peak), t0 + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + hold + release);
    g.connect(dest);
    return g;
  }

  private filter(type: BiquadFilterType, freq: number, q = 1): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  private noiseBurst(t0: number, dur: number, type: BiquadFilterType, freq: number, q: number, peak: number, dest: AudioNode, attack = 0.003): void {
    const src = this.noiseSrc(false);
    const f = this.filter(type, freq, q);
    const g = this.envGain(t0, attack, 0, dur, peak, dest);
    src.connect(f).connect(g);
    src.start(t0, this.rand() * 1.5, dur + attack + 0.05);
  }

  private tone(t0: number, type: OscillatorType, f0: number, f1: number, dur: number, peak: number, dest: AudioNode, attack = 0.004): OscillatorNode {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
    const g = this.envGain(t0, attack, 0, dur, peak, dest);
    o.connect(g);
    o.start(t0);
    o.stop(t0 + attack + dur + 0.05);
    return o;
  }

  private panned(dest: AudioNode, pan: number): AudioNode {
    const p = this.ctx!.createStereoPanner();
    p.pan.value = pan;
    p.connect(dest);
    return p;
  }

  // =============================================================================================
  // Ambience (continuous)
  // =============================================================================================

  private startAmbience(): void {
    const ctx = this.ctx!;
    // wind: filtered noise with slow LFO gusts
    const wind = this.noiseSrc();
    const wf = this.filter('lowpass', 420, 0.7);
    const wb = this.filter('bandpass', 260, 0.5);
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.22;
    wind.connect(wf).connect(wb).connect(this.windGain).connect(this.ambBus);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoAmt = ctx.createGain();
    lfoAmt.gain.value = 180;
    lfo.connect(lfoAmt).connect(wf.frequency);
    const lfo2 = ctx.createOscillator();
    lfo2.frequency.value = 0.13;
    const lfo2Amt = ctx.createGain();
    lfo2Amt.gain.value = 0.09;
    lfo2.connect(lfo2Amt).connect(this.windGain.gain);
    wind.start();
    lfo.start();
    lfo2.start();
    this.continuous.push({ stop: () => [wind, lfo, lfo2].forEach((n) => n.stop()) });

    // low drone (pitch rises as the spirit approaches)
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.05;
    const dl = this.filter('lowpass', 320, 0.8);
    this.droneOscA = ctx.createOscillator();
    this.droneOscA.type = 'sine';
    this.droneOscA.frequency.value = 55;
    this.droneOscB = ctx.createOscillator();
    this.droneOscB.type = 'triangle';
    this.droneOscB.frequency.value = 82.7;
    this.droneOscA.connect(dl);
    this.droneOscB.connect(dl);
    dl.connect(this.droneGain).connect(this.ambBus);
    this.droneOscA.start();
    this.droneOscB.start();
    this.continuous.push({ stop: () => [this.droneOscA, this.droneOscB].forEach((n) => n.stop()) });

    // ghost whisper bed (formant-filtered noise) — gain follows proximity
    const wsrc = this.noiseSrc();
    this.whisperGain = ctx.createGain();
    this.whisperGain.gain.value = 0;
    const merge = ctx.createGain();
    for (const [f, q] of [
      [650, 9],
      [1150, 10],
      [2500, 12],
    ] as const) {
      const bp = this.filter('bandpass', f, q);
      wsrc.connect(bp).connect(merge);
    }
    const trem = ctx.createOscillator();
    trem.frequency.value = 3.3;
    const tremAmt = ctx.createGain();
    tremAmt.gain.value = 0.5;
    const tremBase = ctx.createGain();
    tremBase.gain.value = 0.6;
    trem.connect(tremAmt).connect(tremBase.gain);
    merge.connect(tremBase).connect(this.whisperGain).connect(this.ambBus);
    wsrc.start();
    trem.start();
    this.continuous.push({ stop: () => [wsrc, trem].forEach((n) => n.stop()) });

    // torch roar (continuous layer, gain follows torch state)
    const roar = this.noiseSrc();
    this.torchRoar = ctx.createGain();
    this.torchRoar.gain.value = 0;
    roar.connect(this.filter('lowpass', 480, 0.6)).connect(this.torchRoar).connect(this.sfxBus);
    roar.start();
    this.continuous.push({ stop: () => roar.stop() });

    // rain bed (gain follows the weather)
    const rain = this.noiseSrc();
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rain.connect(this.filter('highpass', 1400, 0.4)).connect(this.filter('lowpass', 7000, 0.4)).connect(this.rainGain).connect(this.ambBus);
    rain.start();
    this.continuous.push({ stop: () => rain.stop() });
  }

  // =============================================================================================
  // Per-frame dynamics
  // =============================================================================================

  update(dt: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const s = this.state;
    const t = ctx.currentTime;
    const playing = s.mode === 'playing' || s.mode === 'title';
    const g = s.ghost;
    const hunting = g.state === 'PATROL' || g.state === 'INVESTIGATE' || g.state === 'CHASE' || g.state === 'ALTAR_ATTACK';
    const prox = hunting ? Math.max(0, 1 - g.distance / 25) : g.state === 'ILLUSION' ? 0.35 : 0;

    this.droneOscA.frequency.setTargetAtTime(55 * (1 + prox * 0.45), t, 0.4);
    this.droneOscB.frequency.setTargetAtTime(82.7 * (1 + prox * 0.5), t, 0.4);
    const chapterBed = s.chapter === 1 ? 0.04 : s.chapter === 2 ? 0.07 : 0.06;
    this.droneGain.gain.setTargetAtTime(chapterBed + prox * 0.12, t, 0.5);
    this.whisperGain.gain.setTargetAtTime(prox * prox * 0.18, t, 0.3);
    // the wind dies away when she is close ("the wind stops")
    const windK = s.mode === 'ending' ? 0.2 : s.weather.wind * (1 - prox * 0.9);
    this.windGain.gain.setTargetAtTime(0.22 * windK, t, 0.8);
    this.rainGain.gain.setTargetAtTime(s.weather.rain * 0.16, t, 1.2);
    this.torchRoar.gain.setTargetAtTime(s.torchLit && playing ? 0.05 : 0, t, 0.1);

    if (!playing) return;

    // torch crackle pops
    if (s.torchLit) {
      this.crackleTimer -= dt;
      if (this.crackleTimer <= 0) {
        this.crackleTimer = 0.03 + this.rand() * 0.12;
        if (this.voice(0.05)) this.noiseBurst(t, 0.012 + this.rand() * 0.03, 'highpass', 1800 + this.rand() * 2500, 0.7, 0.03 + this.rand() * 0.06, this.sfxBus);
      }
    }

    // whispers in the ear opposite to her true approach («មកនេះ...», «ជួយផង...»)
    if (hunting && g.distance < 18 && s.mode === 'playing') {
      this.whisperTimer -= dt;
      if (this.whisperTimer <= 0) {
        this.whisperTimer = 14 + this.rand() * 12;
        const pan = AudioSynthesizer.oppositePan(s.player.x, s.player.z, s.player.yaw, g.x, g.z);
        this.whisper(t, 1.4, pan);
        const text = WHISPERS[Math.floor(this.rand() * WHISPERS.length)] ?? WHISPERS[0]!;
        s.events.emit('whisperLine', { text, pan });
      }
    }
    // the cursed coins jingle when you sprint
    if (s.coins > 0 && s.player.sprinting) {
      this.jingleTimer -= dt;
      if (this.jingleTimer <= 0) {
        this.jingleTimer = 0.32;
        this.play('jingle');
      }
    }

    // heartbeat (< 14 m), BPM inversely proportional to distance
    if (hunting && g.distance < 14 && g.state !== 'ALTAR_ATTACK') {
      this.heartTimer -= dt;
      if (this.heartTimer <= 0) {
        const bpm = 62 + (1 - g.distance / 14) * 88;
        this.heartTimer = 60 / bpm;
        const vol = 0.35 + (1 - g.distance / 14) * 0.45;
        if (this.voice(0.5)) {
          this.tone(t, 'sine', 62, 38, 0.13, vol, this.sfxBus);
          this.tone(t + 0.19, 'sine', 55, 34, 0.12, vol * 0.65, this.sfxBus);
        }
      }
    } else this.heartTimer = 0;

    // Skor Thom war drums in Chapter 3 (60 → 90 BPM as the ritual nears completion)
    if (s.chapter === 3 && s.mode === 'playing' && !s.flags.ritualComplete) {
      this.drumTimer -= dt;
      if (this.drumTimer <= 0) {
        const progress = s.ritual.active ? 1 - s.ritual.remaining / s.ritual.duration : 0;
        const bpm = 60 + progress * 30;
        this.drumTimer = 60 / bpm;
        this.drum(t, this.drumAlt);
        this.drumAlt = !this.drumAlt;
      }
    }

    // insects (fewer as the curse deepens)
    this.insectTimer -= dt;
    if (this.insectTimer <= 0) {
      this.insectTimer = (s.chapter === 1 ? 0.25 : 1.2) + this.rand() * (s.chapter === 1 ? 0.9 : 3);
      if (this.voice(0.3)) {
        const f = 4200 + this.rand() * 2200;
        const pan = this.panned(this.ambBus, this.rand() * 2 - 1);
        for (let i = 0; i < 3 + Math.floor(this.rand() * 4); i++) this.tone(t + i * 0.045, 'sine', f, f * 0.98, 0.025, 0.012, pan, 0.003);
      }
    }

    // bamboo creaks (resonant filter sweeps)
    this.creakTimer -= dt;
    if (this.creakTimer <= 0) {
      this.creakTimer = 4 + this.rand() * 9;
      if (this.voice(1.2)) this.creak(t, 0.05 + this.rand() * 0.04, this.panned(this.ambBus, this.rand() * 2 - 1), 0.9);
    }
  }

  private drum(t: number, small: boolean): void {
    if (!this.voice(0.9)) return;
    const base = small ? 120 : 78;
    this.tone(t, 'sine', base, base * 0.5, 0.55, small ? 0.35 : 0.6, this.musicBus, 0.003);
    this.tone(t, 'triangle', base * 1.5, base * 0.7, 0.18, 0.12, this.musicBus, 0.002);
    this.noiseBurst(t, 0.08, 'lowpass', small ? 1400 : 700, 0.8, 0.18, this.musicBus);
  }

  private creak(t: number, peak: number, dest: AudioNode, dur: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(70 + this.rand() * 70, t);
    o.frequency.linearRampToValueAtTime(90 + this.rand() * 90, t + dur);
    const wob = ctx.createOscillator();
    wob.frequency.value = 5 + this.rand() * 5;
    const wobAmt = ctx.createGain();
    wobAmt.gain.value = 12;
    wob.connect(wobAmt).connect(o.frequency);
    const bp = this.filter('bandpass', 350, 10);
    bp.frequency.setValueAtTime(320, t);
    bp.frequency.exponentialRampToValueAtTime(900 + this.rand() * 300, t + dur);
    const g = this.envGain(t, 0.08, dur * 0.5, dur * 0.5, peak, dest);
    o.connect(bp).connect(g);
    o.start(t);
    wob.start(t);
    o.stop(t + dur + 0.2);
    wob.stop(t + dur + 0.2);
  }

  footstep(surface: Surface, sprint: boolean): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.voice(0.25)) return;
    const t = ctx.currentTime;
    const v = sprint ? 1.4 : 1;
    const pan = this.panned(this.sfxBus, (this.rand() - 0.5) * 0.3);
    if (surface === 'mud') {
      this.noiseBurst(t, 0.12, 'lowpass', 340, 0.8, 0.22 * v, pan, 0.01);
      this.noiseBurst(t + 0.03, 0.08, 'bandpass', 700 + this.rand() * 300, 3, 0.05 * v, pan, 0.01);
    } else if (surface === 'stone') {
      this.noiseBurst(t, 0.05, 'bandpass', 2400 + this.rand() * 600, 1.5, 0.16 * v, pan);
      this.noiseBurst(t, 0.09, 'lowpass', 500, 0.7, 0.12 * v, pan);
    } else {
      this.tone(t, 'triangle', 170 + this.rand() * 30, 120, 0.1, 0.16 * v, pan);
      this.noiseBurst(t, 0.06, 'bandpass', 850, 2, 0.1 * v, pan);
    }
  }

  // =============================================================================================
  // One-shot SFX
  // =============================================================================================

  play(name: SfxName): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const bus = this.sfxBus;
    switch (name) {
      case 'pickup':
        if (!this.voice(1.6)) return;
        for (const [f, a] of [
          [784, 0.16],
          [784 * 2.76, 0.06],
          [784 * 5.4, 0.025],
          [1175, 0.1],
        ] as const)
          this.tone(t, 'sine', f, f, 1.4, a, bus, 0.005);
        break;
      case 'paper':
        if (!this.voice(0.6)) return;
        for (let i = 0; i < 7; i++) this.noiseBurst(t + i * 0.05 + this.rand() * 0.03, 0.04, 'bandpass', 2800 + this.rand() * 1800, 1.2, 0.05 + this.rand() * 0.05, bus);
        break;
      case 'gate':
        if (!this.voice(2.2)) return;
        this.creak(t, 0.22, bus, 1.8);
        this.noiseBurst(t + 1.7, 0.3, 'lowpass', 220, 0.8, 0.25, bus);
        break;
      case 'stoneGrind': {
        if (!this.voice(2)) return;
        const src = this.noiseSrc(false);
        const lp = this.filter('lowpass', 260, 1.2);
        const g = this.envGain(t, 0.15, 1.2, 0.4, 0.5, bus);
        const am = ctx.createOscillator();
        am.frequency.value = 9;
        const amG = ctx.createGain();
        amG.gain.value = 0.25;
        am.connect(amG).connect(g.gain);
        src.connect(lp).connect(g);
        src.start(t, 0, 1.9);
        am.start(t);
        am.stop(t + 1.9);
        this.tone(t, 'sawtooth', 48, 40, 1.6, 0.05, bus, 0.1);
        break;
      }
      case 'thud':
        if (!this.voice(0.5)) return;
        this.tone(t, 'sine', 80, 42, 0.32, 0.5, bus);
        this.noiseBurst(t, 0.12, 'lowpass', 400, 0.8, 0.2, bus);
        break;
      case 'tick':
        if (!this.voice(0.1)) return;
        this.noiseBurst(t, 0.02, 'bandpass', 2600, 3, 0.2, bus);
        this.tone(t, 'square', 180, 120, 0.04, 0.05, bus);
        break;
      case 'click':
        if (!this.voice(0.1)) return;
        this.tone(t, 'sine', 1400, 900, 0.05, 0.05, bus);
        break;
      case 'whisper':
        this.whisper(t, 1.3);
        break;
      case 'candleWhoosh':
        if (!this.voice(0.8)) return;
        {
          const src = this.noiseSrc(false);
          const bp = this.filter('bandpass', 2200, 1.5);
          bp.frequency.setValueAtTime(2200, t);
          bp.frequency.exponentialRampToValueAtTime(350, t + 0.6);
          const g = this.envGain(t, 0.05, 0.1, 0.5, 0.35, bus);
          src.connect(bp).connect(g);
          src.start(t, 0, 0.8);
        }
        break;
      case 'candleLight':
        if (!this.voice(0.8)) return;
        this.noiseBurst(t, 0.04, 'highpass', 4200, 0.7, 0.2, bus);
        {
          const src = this.noiseSrc(false);
          const bp = this.filter('bandpass', 400, 1.5);
          bp.frequency.setValueAtTime(400, t + 0.05);
          bp.frequency.exponentialRampToValueAtTime(1600, t + 0.45);
          const g = this.envGain(t + 0.05, 0.1, 0.1, 0.35, 0.2, bus);
          src.connect(bp).connect(g);
          src.start(t + 0.05, 0, 0.7);
        }
        break;
      case 'flint':
        if (!this.voice(0.6)) return;
        this.noiseBurst(t, 0.03, 'highpass', 4500, 0.8, 0.35, bus);
        this.noiseBurst(t + 0.09, 0.03, 'highpass', 5200, 0.8, 0.3, bus);
        this.tone(t + 0.09, 'sine', 3100, 2600, 0.06, 0.05, bus);
        this.noiseBurst(t + 0.12, 0.4, 'lowpass', 900, 0.6, 0.22, bus, 0.08);
        break;
      case 'extinguish': {
        if (!this.voice(0.7)) return;
        const src = this.noiseSrc(false);
        const lp = this.filter('lowpass', 2400, 0.7);
        lp.frequency.setValueAtTime(2400, t);
        lp.frequency.exponentialRampToValueAtTime(200, t + 0.45);
        const g = this.envGain(t, 0.01, 0.05, 0.45, 0.3, bus);
        src.connect(lp).connect(g);
        src.start(t, 0, 0.6);
        break;
      }
      case 'jumpscare': {
        const soft = this.state.settings.reduceJumpscare;
        const peak = soft ? 0.18 : 0.55;
        this.voices = Math.max(0, this.voices - 4); // the scare always plays
        for (const f of [220, 233.1, 311.1, 466.2, 622.3, 659.3]) {
          const o = this.tone(t, 'sawtooth', f, f * 0.94, 1.1, peak / 4, bus, 0.005);
          o.detune.value = (this.rand() - 0.5) * 40;
        }
        this.noiseBurst(t, 0.9, 'highpass', 900, 0.6, peak, bus, 0.005);
        this.tone(t, 'sine', 70, 30, 1.2, peak, bus, 0.005);
        break;
      }
      case 'oil':
        if (!this.voice(0.9)) return;
        for (let i = 0; i < 5; i++) {
          const f = 240 + this.rand() * 160;
          this.tone(t + i * 0.11, 'sine', f, f * 0.6, 0.09, 0.12, bus, 0.01);
        }
        break;
      case 'hide':
        if (!this.voice(0.6)) return;
        for (let i = 0; i < 5; i++) this.noiseBurst(t + i * 0.06, 0.06, 'bandpass', 1600 + this.rand() * 1200, 1, 0.06, bus);
        break;
      case 'sealBreak':
        if (!this.voice(3)) return;
        this.tone(t, 'sine', 55, 28, 2.6, 0.6, bus, 0.01);
        this.noiseBurst(t, 2.2, 'lowpass', 300, 0.8, 0.35, bus, 0.02);
        for (const f of [146.8, 155.6, 207.7]) this.tone(t + 0.2, 'sawtooth', f, f * 0.97, 2.4, 0.04, bus, 0.6);
        break;
      case 'bell': {
        // bronze temple bell: inharmonic partials with a long shimmering decay
        if (!this.voice(6)) return;
        this.voices = Math.max(0, this.voices - 2);
        for (const [r, a, d] of [
          [1, 0.32, 5.5],
          [2.41, 0.16, 4.2],
          [3.88, 0.08, 3.0],
          [5.3, 0.05, 2.2],
          [0.5, 0.12, 6.0],
        ] as const) {
          const o = this.tone(t, 'sine', 196 * r, 196 * r * 0.998, d, a, bus, 0.004);
          o.detune.value = (this.rand() - 0.5) * 8;
        }
        this.noiseBurst(t, 0.06, 'bandpass', 2400, 1.2, 0.25, bus);
        break;
      }
      case 'drip':
        if (!this.voice(0.4)) return;
        {
          const f0 = 900 + this.rand() * 900;
          this.tone(t, 'sine', f0, f0 * 0.45, 0.12, 0.08, this.panned(this.ambBus, this.rand() * 1.4 - 0.7), 0.002);
        }
        break;
      case 'crows':
        if (!this.voice(1.6)) return;
        for (let i = 0; i < 3; i++) {
          const st = t + i * (0.28 + this.rand() * 0.15);
          const pan = this.panned(bus, this.rand() * 1.6 - 0.8);
          const o = this.tone(st, 'sawtooth', 620 + this.rand() * 120, 380, 0.22, 0.06, pan, 0.01);
          o.connect(this.filter('bandpass', 1300, 2));
          this.noiseBurst(st, 0.18, 'bandpass', 1500, 2.5, 0.08, pan, 0.01);
        }
        for (let i = 0; i < 8; i++) this.noiseBurst(t + i * 0.07, 0.05, 'lowpass', 900, 0.8, 0.07, bus);
        break;
      case 'thunder':
        if (!this.voice(4)) return;
        this.noiseBurst(t, 3.2, 'lowpass', 160, 0.7, 0.35, this.ambBus, 0.4);
        this.noiseBurst(t + 0.3, 1.6, 'lowpass', 320, 0.6, 0.12, this.ambBus, 0.2);
        break;
      case 'gust': {
        if (!this.voice(3)) return;
        const src = this.noiseSrc(false);
        const bp = this.filter('bandpass', 300, 0.8);
        bp.frequency.setValueAtTime(260, t);
        bp.frequency.linearRampToValueAtTime(900, t + 1.2);
        bp.frequency.linearRampToValueAtTime(220, t + 2.8);
        const g = this.envGain(t, 0.8, 0.6, 1.4, 0.45, this.ambBus);
        src.connect(bp).connect(g);
        src.start(t, this.rand(), 3);
        break;
      }
      case 'shrine':
        if (!this.voice(3)) return;
        for (const [fr, a] of [
          [523.3, 0.08],
          [659.3, 0.06],
          [784, 0.05],
          [1046.5, 0.03],
        ] as const)
          this.tone(t + fr / 8000, 'sine', fr, fr, 2.4, a, bus, 0.01);
        break;
      case 'vanish': {
        if (!this.voice(1.5)) return;
        // a reversed breath: noise swelling then cut, with a falling cold tone
        const src = this.noiseSrc(false);
        const bp = this.filter('bandpass', 900, 2);
        bp.frequency.setValueAtTime(400, t);
        bp.frequency.exponentialRampToValueAtTime(2600, t + 0.7);
        const g = this.ctx!.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.35, t + 0.7);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.78);
        g.connect(bus);
        src.connect(bp).connect(g);
        src.start(t, 0, 0.9);
        this.tone(t + 0.6, 'sine', 1200, 300, 0.8, 0.05, bus, 0.01);
        break;
      }
      case 'coin':
        if (!this.voice(1.2)) return;
        for (const [f0, a] of [
          [2100, 0.08],
          [2100 * 2.4, 0.04],
          [3300, 0.05],
        ] as const)
          this.tone(t, 'sine', f0, f0 * 0.995, 0.9, a, bus, 0.002);
        this.tone(t + 0.05, 'sawtooth', 110, 70, 1.2, 0.03, bus, 0.3);
        break;
      case 'jingle':
        if (!this.voice(0.2)) return;
        for (let i = 0; i < 3; i++) this.tone(t + i * 0.025, 'sine', 2600 + this.rand() * 900, 2500, 0.08, 0.025, bus, 0.002);
        break;
      case 'ward': {
        if (!this.voice(2)) return;
        this.noiseBurst(t, 0.05, 'highpass', 4200, 0.8, 0.25, bus);
        const src = this.noiseSrc(false);
        const bp = this.filter('bandpass', 700, 1.2);
        bp.frequency.setValueAtTime(400, t);
        bp.frequency.exponentialRampToValueAtTime(1500, t + 1.2);
        const g2 = this.envGain(t + 0.05, 0.4, 0.4, 1.0, 0.18, bus);
        src.connect(bp).connect(g2);
        src.start(t, 0, 2);
        for (const fr of [392, 587.3]) this.tone(t + 0.1, 'sine', fr, fr, 1.6, 0.04, bus, 0.3);
        break;
      }
      case 'screech': {
        if (!this.voice(1.4)) return;
        const peak = this.state.settings.reduceJumpscare ? 0.12 : 0.3;
        for (const fr of [880, 932, 1245]) {
          const o = this.tone(t, 'sawtooth', fr, fr * 0.6, 1.0, peak / 3, bus, 0.01);
          o.detune.value = (this.rand() - 0.5) * 60;
        }
        this.noiseBurst(t, 0.7, 'bandpass', 2400, 2, peak * 0.6, bus, 0.01);
        break;
      }
      case 'gasp':
        if (!this.voice(0.6)) return;
        this.noiseBurst(t, 0.35, 'bandpass', 1100, 1.5, 0.28, bus, 0.03);
        this.noiseBurst(t + 0.05, 0.25, 'bandpass', 2600, 3, 0.12, bus, 0.02);
        break;
      case 'breathHold':
        if (!this.voice(0.4)) return;
        this.noiseBurst(t, 0.25, 'bandpass', 900, 1.2, 0.08, bus, 0.05);
        break;
      case 'amuletShatter':
        if (!this.voice(2.5)) return;
        this.noiseBurst(t, 0.5, 'highpass', 3000, 0.7, 0.35, bus);
        for (const fr of [1046.5, 1318.5, 1568, 2093]) this.tone(t, 'sine', fr, fr * 0.99, 2.2, 0.06, bus, 0.005);
        this.tone(t, 'sine', 65, 40, 1.4, 0.35, bus, 0.005);
        break;
      case 'mirror':
        if (!this.voice(1.2)) return;
        for (const fr of [1760, 2217, 2637]) this.tone(t + fr / 40000, 'sine', fr, fr * 1.01, 0.9, 0.025, bus, 0.05);
        break;
      case 'drumHit':
        this.drum(t, false);
        break;
    }
  }

  /**
   * Synthesised speech: a run of vowel-like syllables (glottal sawtooth through two formant
   * band-passes). The Old Monk is low and slow, the player higher and quicker. Each syllable
   * picks a vowel and a small pitch contour, so it reads as a voice without real words.
   */
  speak(speaker: Speaker, syllables: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const monk = speaker === 'monk';
    const base = monk ? 104 : 178;
    const step = monk ? 0.105 : 0.082;
    const vowels: readonly (readonly [number, number])[] = [
      [730, 1090],
      [570, 840],
      [440, 1020],
      [300, 870],
      [530, 1840],
      [390, 1990],
    ];
    if (!this.voice(syllables * step + 0.3)) return;
    const pan = this.panned(this.sfxBus, monk ? -0.15 : 0.1);
    const out = ctx.createGain();
    out.gain.value = monk ? 0.5 : 0.42;
    out.connect(pan);
    let t = ctx.currentTime + 0.02;
    for (let i = 0; i < syllables; i++) {
      const v = vowels[Math.floor(this.rand() * vowels.length)] ?? vowels[0]!;
      // phrase contour: slight rise, then fall on the last syllables
      const contour = 1 + 0.08 * Math.sin((i / Math.max(1, syllables - 1)) * Math.PI) - (i >= syllables - 2 ? 0.07 : 0);
      const f0 = base * contour * (0.96 + this.rand() * 0.1);
      const dur = step * (0.75 + this.rand() * 0.35);
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.linearRampToValueAtTime(f0 * (0.94 + this.rand() * 0.1), t + dur);
      const g = this.envGain(t, 0.012, dur * 0.45, dur * 0.5, 0.22, out);
      const f1 = this.filter('bandpass', v[0], 6);
      const f2 = this.filter('bandpass', v[1], 8);
      const mix = ctx.createGain();
      mix.gain.value = 1;
      osc.connect(f1).connect(mix);
      osc.connect(f2).connect(mix);
      mix.connect(g);
      osc.start(t);
      osc.stop(t + dur + 0.08);
      // breath / consonant onset on some syllables
      if (this.rand() < 0.45) this.noiseBurst(t - 0.012, 0.03, 'bandpass', 2200 + this.rand() * 1800, 1.4, 0.035, out);
      t += step * (0.9 + this.rand() * 0.3) + (this.rand() < 0.12 ? step * 1.2 : 0);
    }
  }

  /**
   * Pan for a psychological whisper: it comes from the side OPPOSITE to the spirit's true
   * approach (pure; unit-tested). Returns -1 (left) … +1 (right).
   */
  static oppositePan(playerX: number, playerZ: number, yaw: number, ghostX: number, ghostZ: number): number {
    const dx = ghostX - playerX;
    const dz = ghostZ - playerZ;
    const d = Math.max(1e-3, Math.hypot(dx, dz));
    const right = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / d; // + = she is to the right
    return Math.max(-0.9, Math.min(0.9, -Math.sign(right || 1) * (0.55 + Math.abs(right) * 0.35)));
  }

  private whisper(t: number, dur: number, panOverride?: number): void {
    if (!this.voice(dur + 0.3)) return;
    const ctx = this.ctx!;
    const pan = this.panned(this.sfxBus, panOverride ?? this.rand() * 1.6 - 0.8);
    const src = this.noiseSrc(false);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    const syll = 5 + Math.floor(this.rand() * 4);
    for (let i = 0; i < syll; i++) {
      const st = t + (i / syll) * dur;
      g.gain.exponentialRampToValueAtTime(0.12 + this.rand() * 0.12, st + 0.05);
      g.gain.exponentialRampToValueAtTime(0.01, st + dur / syll - 0.02);
    }
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.1);
    const merge = ctx.createGain();
    for (const [f, q] of [
      [700 + this.rand() * 200, 8],
      [1200 + this.rand() * 300, 9],
      [2600, 11],
    ] as const) {
      src.connect(this.filter('bandpass', f, q)).connect(merge);
    }
    merge.connect(g).connect(pan);
    src.start(t, this.rand(), dur + 0.2);
  }

  private endingChord(dark: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const freqs = dark ? [65.4, 69.3, 98, 103.8] : [261.6, 329.6, 392, 523.3];
    for (const f of freqs) this.tone(t, dark ? 'sawtooth' : 'sine', f, f, 6, dark ? 0.03 : 0.06, this.musicBus, 2.5);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    for (const c of this.continuous) {
      try {
        c.stop();
      } catch {
        /* already stopped */
      }
    }
    this.continuous.length = 0;
    if (this.ctx) void this.ctx.close();
    this.ctx = null;
  }
}
