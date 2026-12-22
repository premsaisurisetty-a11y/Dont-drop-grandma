/**
 * Fully synthesised audio (Web Audio API): no sound files, so nothing to license and ~0 KB download.
 * Grandma "speaks" in a wobbly sing-song babble timed to her subtitle, like classic cartoon games.
 * Browsers block audio until a user gesture, so call unlock() from the first click/tap/key.
 */
export interface Volumes {
  master: number;
  music: number;
  sfx: number;
  voice: number;
  muted: boolean;
}

export type Sfx =
  | 'grab'
  | 'release'
  | 'thud'
  | 'creak'
  | 'jump'
  | 'checkpoint'
  | 'fallWhistle'
  | 'fail'
  | 'win'
  | 'cookie'
  | 'pop'
  | 'bonk'
  | 'sneeze'
  | 'snore'
  | 'smack'
  | 'achievement'
  | 'click';

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private bus: Record<'music' | 'sfx' | 'voice', GainNode> = {} as never;
  private noiseBuf: AudioBuffer | null = null;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private nextNote = 0;
  private lastCreak = 0;
  private adMuted = false;
  musicOn = true;

  constructor(public volumes: Volumes) {}

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return;
        this.ctx = new Ctx();
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
        for (const k of ['music', 'sfx', 'voice'] as const) {
          this.bus[k] = this.ctx.createGain();
          this.bus[k].connect(this.master);
        }
        const len = this.ctx.sampleRate;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.applyVolumes();
        this.startMusic();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null; // audio unavailable — the game still works silently
    }
  }

  setVolumes(v: Partial<Volumes>): void {
    Object.assign(this.volumes, v);
    this.applyVolumes();
  }

  setAdMuted(muted: boolean): void {
    this.adMuted = muted;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const v = this.volumes;
    this.master.gain.value = v.muted || this.adMuted ? 0 : v.master;
    this.bus.music.gain.value = v.music * 0.35;
    this.bus.sfx.gain.value = v.sfx;
    this.bus.voice.gain.value = v.voice;
  }

  // ── primitives ──
  private tone(freq: number, dur: number, opts: { type?: OscillatorType; gain?: number; slide?: number; delay?: number; bus?: 'sfx' | 'voice' | 'music'; attack?: number } = {}): void {
    const c = this.ctx;
    if (!c) return;
    const t0 = c.currentTime + (opts.delay ?? 0);
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = opts.type ?? 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (opts.slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, opts.slide), t0 + dur);
    const peak = opts.gain ?? 0.3;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + (opts.attack ?? 0.01));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.bus[opts.bus ?? 'sfx']);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, opts: { gain?: number; freq?: number; q?: number; delay?: number; type?: BiquadFilterType; bus?: 'sfx' | 'voice' } = {}): void {
    const c = this.ctx;
    if (!c || !this.noiseBuf) return;
    const t0 = c.currentTime + (opts.delay ?? 0);
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = opts.type ?? 'bandpass';
    f.frequency.value = opts.freq ?? 1000;
    f.Q.value = opts.q ?? 1;
    const g = c.createGain();
    g.gain.setValueAtTime(opts.gain ?? 0.3, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(this.bus[opts.bus ?? 'sfx']);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.02);
  }

  play(name: Sfx): void {
    if (!this.ctx) return;
    switch (name) {
      case 'click':
        this.tone(900, 0.05, { type: 'square', gain: 0.08 });
        break;
      case 'grab':
        this.tone(320, 0.09, { type: 'triangle', gain: 0.25, slide: 520 });
        break;
      case 'release':
        this.noise(0.18, { freq: 1800, q: 0.7, gain: 0.15 });
        break;
      case 'thud':
        this.tone(110, 0.25, { gain: 0.6, slide: 45 });
        this.noise(0.12, { freq: 400, gain: 0.35, type: 'lowpass' });
        this.creak(true);
        break;
      case 'creak':
        this.creak(true);
        break;
      case 'jump':
        this.tone(260, 0.22, { type: 'sine', gain: 0.25, slide: 620 });
        break;
      case 'checkpoint':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, { type: 'triangle', gain: 0.22, delay: i * 0.09 }));
        break;
      case 'fallWhistle':
        this.tone(1400, 1.0, { type: 'sine', gain: 0.22, slide: 180, attack: 0.05 });
        break;
      case 'fail':
        // sad trombone: wah wah wah waaaah
        [311, 294, 277].forEach((f, i) => this.tone(f, 0.35, { type: 'sawtooth', gain: 0.12, delay: i * 0.38, attack: 0.04 }));
        this.tone(262, 1.1, { type: 'sawtooth', gain: 0.12, delay: 1.14, slide: 240, attack: 0.04 });
        break;
      case 'win':
        [523, 659, 784, 659, 784, 1047].forEach((f, i) => this.tone(f, i === 5 ? 0.6 : 0.16, { type: 'square', gain: 0.1, delay: i * 0.13 }));
        [262, 330, 392].forEach((f) => this.tone(f, 0.9, { type: 'triangle', gain: 0.12, delay: 0.65 }));
        break;
      case 'cookie':
        this.noise(0.06, { freq: 3000, q: 2, gain: 0.25 });
        this.noise(0.06, { freq: 2500, q: 2, gain: 0.2, delay: 0.07 });
        this.tone(880, 0.1, { type: 'triangle', gain: 0.15, delay: 0.05, slide: 1320 });
        break;
      case 'pop':
        this.tone(600, 0.08, { type: 'sine', gain: 0.3, slide: 1500 });
        break;
      case 'bonk':
        this.tone(180, 0.15, { type: 'square', gain: 0.2, slide: 90 });
        this.tone(1200, 0.25, { type: 'sine', gain: 0.1, delay: 0.05, slide: 1100 });
        break;
      case 'sneeze':
        this.noise(0.35, { freq: 2500, q: 0.6, gain: 0.5, bus: 'voice' });
        this.tone(700, 0.15, { type: 'sawtooth', gain: 0.12, slide: 300, bus: 'voice' });
        break;
      case 'snore':
        this.noise(0.8, { freq: 300, q: 3, gain: 0.25, bus: 'voice' });
        break;
      case 'smack':
        this.noise(0.08, { freq: 1500, q: 1, gain: 0.5 });
        this.tone(200, 0.1, { gain: 0.3, slide: 80 });
        break;
      case 'achievement':
        [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.25, { type: 'triangle', gain: 0.16, delay: i * 0.07 }));
        break;
    }
  }

  private creak(force = false): void {
    const c = this.ctx;
    if (!c || (!force && c.currentTime - this.lastCreak < 0.9)) return;
    this.lastCreak = c.currentTime;
    const base = 140 + Math.random() * 80;
    this.tone(base, 0.4, { type: 'sawtooth', gain: 0.05, slide: base * 1.4, attack: 0.08 });
  }

  /** Called every frame: wooden chair creaks when it's tilted. */
  chairStrain(tiltDeg: number): void {
    if (tiltDeg > 11 && Math.random() < 0.03) this.creak();
  }

  /** Grandma's babble — one wobbly syllable per ~2 letters, pitch rises when she shouts. */
  babble(text: string): void {
    const c = this.ctx;
    if (!c) return;
    const shouting = text === text.toUpperCase() && /[A-Z]/.test(text);
    const syll = Math.max(2, Math.min(14, Math.round(text.replace(/[^a-zA-Z]/g, '').length / 2.2)));
    const base = shouting ? 620 : 470;
    for (let i = 0; i < syll; i++) {
      const f = base * (0.85 + Math.random() * 0.4);
      const d = 0.07 + Math.random() * 0.04;
      this.tone(f, d, { type: 'triangle', gain: shouting ? 0.22 : 0.15, delay: i * 0.085, slide: f * (Math.random() < 0.5 ? 0.85 : 1.15), bus: 'voice' });
    }
  }

  // ── tiny procedural music loop (bouncy bass + plucks), lookahead-scheduled ──
  private startMusic(): void {
    if (!this.ctx || this.musicTimer !== null) return;
    this.nextNote = this.ctx.currentTime + 0.1;
    const bass = [130.8, 130.8, 196, 196, 174.6, 174.6, 196, 164.8];
    const mel = [523, 0, 659, 0, 784, 659, 587, 0, 523, 0, 587, 0, 659, 0, 523, 0];
    const tick = () => {
      const c = this.ctx;
      if (!c) return;
      while (this.nextNote < c.currentTime + 0.25) {
        const step = this.musicStep++;
        const dt = this.nextNote - c.currentTime;
        if (this.musicOn) {
          if (step % 2 === 0) this.tone(bass[(step / 2) % bass.length | 0]!, 0.22, { type: 'triangle', gain: 0.5, delay: dt, bus: 'music' });
          const m = mel[step % mel.length]!;
          if (m && (step >> 4) % 2 === 1) this.tone(m, 0.12, { type: 'square', gain: 0.12, delay: dt, bus: 'music' });
          if (step % 4 === 2) this.noise(0.05, { freq: 6000, q: 1, gain: 0.05, delay: dt, type: 'highpass' });
        }
        this.nextNote += 0.18;
      }
    };
    this.musicTimer = window.setInterval(tick, 60);
  }
}
