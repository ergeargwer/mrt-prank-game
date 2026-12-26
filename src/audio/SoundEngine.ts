/**
 * Procedural MRT sound effects (2026-12-26 user request).
 *
 * Everything is synthesized with the Web Audio API — no audio files, so
 * no copyrighted Taipei MRT chimes/recordings are reproduced. The
 * arrival jingle is an original pentatonic phrase in a similar style.
 * Station names are spoken with SpeechSynthesis (zh-TW).
 *
 * Sounds:
 *  - door open: two-tone chime + pneumatic hiss
 *  - door close: warning double-beep x2 + pneumatic hiss + soft thud
 *  - arriving: original jingle, then 「下一站，○○站」 speech
 *  - departing: short rising chime
 *  - complaints: formant-style grumbles/exclamations, voices & volume
 *    scale with how many passengers fell
 *  - scream: restrained synthesized glissando voices (EB / mass fall)
 *  - ambient: low rumble + motor whine following train speed,
 *    brake squeal on braking, lever notch click
 *
 * AudioContext starts only after the first user interaction (browser
 * autoplay policy). Mute/volume persist in localStorage.
 */

export interface SoundSettings {
  muted: boolean;
  /** 0..1 */
  volume: number;
}

export const SOUND_STORAGE_KEY = 'mrt-sound-v1';
export const DEFAULT_SOUND_SETTINGS: SoundSettings = { muted: false, volume: 0.8 };

const clamp01 = (v: number): number =>
  Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;

/** Parse persisted settings defensively (bad JSON / out-of-range). */
export function parseSoundSettings(raw: string | null): SoundSettings {
  if (!raw) return { ...DEFAULT_SOUND_SETTINGS };
  try {
    const obj = JSON.parse(raw) as Partial<SoundSettings>;
    return {
      muted: obj.muted === true,
      volume:
        typeof obj.volume === 'number'
          ? clamp01(obj.volume)
          : DEFAULT_SOUND_SETTINGS.volume,
    };
  } catch {
    return { ...DEFAULT_SOUND_SETTINGS };
  }
}

/** Spoken announcement for the arriving station. */
export function arrivalAnnouncement(stationName: string): string {
  return `下一站，${stationName}站`;
}

/**
 * Original arrival jingle (pentatonic, MRT-jingle style but not the
 * Taipei MRT melody): [frequency Hz, start offset s, duration s].
 */
export const ARRIVAL_JINGLE: ReadonlyArray<readonly [number, number, number]> = [
  [659.25, 0.0, 0.22], // E5
  [783.99, 0.18, 0.22], // G5
  [880.0, 0.36, 0.3], // A5
  [783.99, 0.62, 0.42], // G5
];

/** Short rising departure chime. */
export const DEPARTURE_CHIME: ReadonlyArray<readonly [number, number, number]> = [
  [523.25, 0.0, 0.18], // C5
  [659.25, 0.16, 0.3], // E5
];

/**
 * How many complaint voices / how loud, from passengers knocked down.
 * 0 fell -> silence; more fell -> more voices, capped so it stays fun
 * rather than a wall of noise.
 */
export function complaintPlan(knocked: number): { voices: number; gain: number } {
  if (!Number.isFinite(knocked) || knocked <= 0) return { voices: 0, gain: 0 };
  const voices = Math.min(5, 1 + Math.floor(knocked / 2));
  const gain = Math.min(0.5, 0.16 + knocked * 0.045);
  return { voices, gain };
}

/** Scream when emergency braking or a mass fall (direct + chain). */
export function shouldScream(args: {
  emergency: boolean;
  knocked: number;
}): boolean {
  return args.emergency || args.knocked >= 4;
}

/** Ambient rumble gain from speed (km/h); silent when stopped. */
export function rumbleGainForSpeed(speedKmh: number): number {
  if (!Number.isFinite(speedKmh) || speedKmh <= 1) return 0;
  return Math.min(0.16, 0.02 + (speedKmh / 95) * 0.14);
}

type AudioContextCtor = typeof AudioContext;

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private settings: SoundSettings;
  private lastComplaintAt = 0;
  private lastScreamAt = 0;
  private lastClickAt = 0;

  // Ambient loop nodes (created on unlock).
  private rumbleGain: GainNode | null = null;
  private rumbleFilter: BiquadFilterNode | null = null;
  private motorOsc: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;

  constructor() {
    this.settings = this.loadSettings();
  }

  get muted(): boolean {
    return this.settings.muted;
  }
  get volume(): number {
    return this.settings.volume;
  }
  get unlocked(): boolean {
    return this.ctx !== null;
  }

  /** Headless / dev state snapshot. */
  state(): { unlocked: boolean; ctxState: string; muted: boolean; volume: number } {
    return {
      unlocked: this.unlocked,
      ctxState: this.ctx?.state ?? 'none',
      muted: this.settings.muted,
      volume: this.settings.volume,
    };
  }

  private loadSettings(): SoundSettings {
    try {
      return parseSoundSettings(window.localStorage.getItem(SOUND_STORAGE_KEY));
    } catch {
      return { ...DEFAULT_SOUND_SETTINGS };
    }
  }

  private saveSettings(): void {
    try {
      window.localStorage.setItem(SOUND_STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      /* storage unavailable (private mode) — settings just won't persist */
    }
  }

  setMuted(muted: boolean): void {
    this.settings.muted = muted;
    this.saveSettings();
    this.applyMasterGain();
    if (muted) this.cancelSpeech();
  }

  setVolume(volume: number): void {
    this.settings.volume = clamp01(volume);
    if (this.settings.volume > 0) this.settings.muted = false;
    this.saveSettings();
    this.applyMasterGain();
  }

  private applyMasterGain(): void {
    if (!this.ctx || !this.master) return;
    const target = this.settings.muted ? 0 : this.settings.volume;
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.03);
  }

  /**
   * Create/resume the AudioContext. Must be called from a user gesture
   * at least once; safe to call repeatedly and in non-browser envs.
   */
  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const Ctor: AudioContextCtor | undefined =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: AudioContextCtor })
          .webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor();
      } catch {
        return;
      }
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.ratio.value = 6;
      comp.connect(this.ctx.destination);
      this.master = this.ctx.createGain();
      this.master.gain.value = this.settings.muted ? 0 : this.settings.volume;
      this.master.connect(comp);
      this.startAmbientLoop();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  private get ready(): boolean {
    return this.ctx !== null && this.master !== null && !this.settings.muted;
  }

  private noise(): AudioBuffer | null {
    if (!this.ctx) return null;
    if (!this.noiseBuffer) {
      const len = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    return this.noiseBuffer;
  }

  /** Simple enveloped tone. */
  private tone(args: {
    freq: number;
    freqEnd?: number;
    type?: OscillatorType;
    at?: number; // offset seconds from now
    dur: number;
    gain: number;
    attack?: number;
  }): void {
    if (!this.ready || !this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + (args.at ?? 0);
    const osc = this.ctx.createOscillator();
    osc.type = args.type ?? 'sine';
    osc.frequency.setValueAtTime(args.freq, t0);
    if (args.freqEnd) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, args.freqEnd), t0 + args.dur);
    }
    const g = this.ctx.createGain();
    const attack = args.attack ?? 0.01;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(args.gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + args.dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + args.dur + 0.05);
  }

  /** Filtered noise burst (pneumatics, squeal, clicks, thuds). */
  private noiseBurst(args: {
    at?: number;
    dur: number;
    gain: number;
    filterType?: BiquadFilterType;
    freq: number;
    freqEnd?: number;
    q?: number;
  }): void {
    if (!this.ready || !this.ctx || !this.master) return;
    const buf = this.noise();
    if (!buf) return;
    const t0 = this.ctx.currentTime + (args.at ?? 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = args.filterType ?? 'bandpass';
    filter.frequency.setValueAtTime(args.freq, t0);
    if (args.freqEnd) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, args.freqEnd), t0 + args.dur);
    }
    filter.Q.value = args.q ?? 0.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(args.gain, t0 + Math.min(0.05, args.dur / 3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + args.dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + args.dur + 0.05);
  }

  // ---- Doors -------------------------------------------------------

  doorOpen(): void {
    if (!this.ready) return;
    // Two-tone chime + pneumatic hiss as doors slide.
    this.tone({ freq: 880, dur: 0.16, gain: 0.12 });
    this.tone({ freq: 1174.66, at: 0.14, dur: 0.24, gain: 0.12 });
    this.noiseBurst({ at: 0.05, dur: 0.8, gain: 0.1, freq: 2400, freqEnd: 900, q: 0.6 });
  }

  doorCloseWarning(): void {
    if (!this.ready) return;
    // Warning double-beep, twice (MRT door-closing style), then hiss+thud.
    for (const at of [0, 0.22, 0.55, 0.77]) {
      this.tone({ freq: 1567.98, at, dur: 0.14, gain: 0.1, type: 'triangle' });
    }
    this.noiseBurst({ at: 0.35, dur: 0.7, gain: 0.09, freq: 900, freqEnd: 2400, q: 0.6 });
    this.noiseBurst({ at: 1.0, dur: 0.12, gain: 0.14, filterType: 'lowpass', freq: 220 });
  }

  // ---- Station announcements ---------------------------------------

  private cancelSpeech(): void {
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* no speech synthesis */
    }
  }

  speak(text: string): void {
    if (this.settings.muted || typeof window === 'undefined') return;
    try {
      const synth = window.speechSynthesis;
      if (!synth) return;
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-TW';
      utter.rate = 0.95;
      utter.pitch = 1.05;
      utter.volume = this.settings.volume;
      const voice = synth
        .getVoices()
        .find((v) => v.lang.toLowerCase().startsWith('zh'));
      if (voice) utter.voice = voice;
      synth.speak(utter);
    } catch {
      /* speech is enhancement only */
    }
  }

  /** Arriving: original jingle, then spoken 「下一站，○○站」. */
  arriving(stationName: string): void {
    if (this.ready) {
      for (const [freq, at, dur] of ARRIVAL_JINGLE) {
        this.tone({ freq, at, dur, gain: 0.11, type: 'triangle' });
        this.tone({ freq: freq * 2, at, dur: dur * 0.7, gain: 0.03 });
      }
    }
    // Speech needs the same user-gesture unlock in some browsers; if the
    // context was never unlocked the player hasn't interacted yet, so
    // skip speaking into the void.
    if (this.unlocked) {
      window.setTimeout(() => this.speak(arrivalAnnouncement(stationName)), 1150);
    }
  }

  departing(): void {
    if (!this.ready) return;
    for (const [freq, at, dur] of DEPARTURE_CHIME) {
      this.tone({ freq, at, dur, gain: 0.09, type: 'triangle' });
    }
  }

  // ---- Passenger voices --------------------------------------------

  /**
   * One formant-style grumble/exclamation: sawtooth glottal source
   * through two bandpass "formant" filters, pitch contour falls like
   * an annoyed 「欸！」/「哎喲」. No recorded voices.
   */
  private voiceGrumble(at: number, basePitch: number, gain: number): void {
    if (!this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + at;
    const dur = 0.32 + Math.random() * 0.25;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    // Pitch: quick rise (surprise) then fall (complaint).
    osc.frequency.setValueAtTime(basePitch * 1.25, t0);
    osc.frequency.exponentialRampToValueAtTime(basePitch * 1.05, t0 + dur * 0.3);
    osc.frequency.exponentialRampToValueAtTime(basePitch * 0.72, t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.04);
    g.gain.setValueAtTime(gain, t0 + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    // Two formants give it a vowel-like, voice-ish colour.
    for (const [freq, q, level] of [
      [520, 4, 1],
      [1150, 6, 0.5],
    ] as const) {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = freq * (0.9 + Math.random() * 0.25);
      filter.Q.value = q;
      const fg = this.ctx.createGain();
      fg.gain.value = level;
      osc.connect(filter).connect(fg).connect(g);
    }
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  /** Complaints from passengers who just fell. Throttled. */
  complaints(knocked: number): void {
    if (!this.ready) return;
    const plan = complaintPlan(knocked);
    if (plan.voices === 0) return;
    const now = performance.now();
    if (now - this.lastComplaintAt < 450) return;
    this.lastComplaintAt = now;
    for (let i = 0; i < plan.voices; i++) {
      // Mix of lower/higher voices, staggered like a crowd reacting.
      const pitch = 110 + Math.random() * 160;
      this.voiceGrumble(i * (0.07 + Math.random() * 0.09), pitch, plan.gain / plan.voices + 0.05);
    }
  }

  /** Restrained synthesized scream (glissando + vibrato). Throttled. */
  scream(intensity = 1): void {
    if (!this.ready || !this.ctx || !this.master) return;
    const now = performance.now();
    if (now - this.lastScreamAt < 1200) return;
    this.lastScreamAt = now;
    const voices = intensity >= 1 ? 3 : 2;
    for (let i = 0; i < voices; i++) {
      const t0 = this.ctx.currentTime + i * 0.06;
      const dur = 0.65 + Math.random() * 0.25;
      const base = 720 + Math.random() * 380;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(base, t0);
      osc.frequency.exponentialRampToValueAtTime(base * 1.55, t0 + dur * 0.35);
      osc.frequency.exponentialRampToValueAtTime(base * 0.95, t0 + dur);
      // Vibrato so it reads as a voice, not a siren.
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = 26 + Math.random() * 8;
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = base * 0.035;
      lfo.connect(lfoGain).connect(osc.frequency);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1600;
      filter.Q.value = 1.1;
      const g = this.ctx.createGain();
      const peak = 0.07 * Math.min(1.4, intensity);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + 0.07);
      g.gain.setValueAtTime(peak, t0 + dur * 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(filter).connect(g).connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
      lfo.start(t0);
      lfo.stop(t0 + dur + 0.05);
    }
  }

  // ---- Train / lever ------------------------------------------------

  /** Lever notch click; EB gets a heavier clunk. */
  leverClick(notch: string): void {
    if (!this.ready) return;
    const now = performance.now();
    if (now - this.lastClickAt < 40) return;
    this.lastClickAt = now;
    if (notch === 'EB') {
      this.noiseBurst({ dur: 0.09, gain: 0.2, filterType: 'lowpass', freq: 500 });
      this.tone({ freq: 140, freqEnd: 70, dur: 0.14, gain: 0.16, type: 'triangle' });
    } else {
      this.noiseBurst({ dur: 0.035, gain: 0.12, freq: 2600, q: 2 });
      this.tone({ freq: notch.startsWith('P') ? 980 : notch.startsWith('B') ? 720 : 840, dur: 0.045, gain: 0.05, type: 'square' });
    }
  }

  /** Brake friction squeal; strength 0..1 (charge / emergency). */
  brakeSqueal(strength: number): void {
    if (!this.ready) return;
    const s = clamp01(strength);
    this.noiseBurst({
      dur: 0.5 + s * 0.9,
      gain: 0.015 + s * 0.05,
      freq: 3000 + s * 900,
      freqEnd: 2100,
      q: 9,
    });
    this.tone({
      freq: 3350,
      freqEnd: 2450,
      dur: 0.4 + s * 0.7,
      gain: 0.006 + s * 0.016,
    });
  }

  /** Acceleration motor surge whoosh. */
  accelSurge(strength: number): void {
    if (!this.ready) return;
    const s = clamp01(strength);
    this.noiseBurst({
      dur: 0.7,
      gain: 0.02 + s * 0.05,
      filterType: 'lowpass',
      freq: 320,
      freqEnd: 950,
      q: 0.7,
    });
  }

  private startAmbientLoop(): void {
    if (!this.ctx || !this.master) return;
    const buf = this.noise();
    if (!buf) return;
    // Rolling rumble: looped noise through a lowpass.
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    this.rumbleFilter = this.ctx.createBiquadFilter();
    this.rumbleFilter.type = 'lowpass';
    this.rumbleFilter.frequency.value = 160;
    this.rumbleGain = this.ctx.createGain();
    this.rumbleGain.gain.value = 0;
    src.connect(this.rumbleFilter).connect(this.rumbleGain).connect(this.master);
    src.start();
    // Traction motor whine.
    this.motorOsc = this.ctx.createOscillator();
    this.motorOsc.type = 'triangle';
    this.motorOsc.frequency.value = 60;
    this.motorGain = this.ctx.createGain();
    this.motorGain.gain.value = 0;
    this.motorOsc.connect(this.motorGain).connect(this.master);
    this.motorOsc.start();
  }

  /** Per-frame ambient update following train speed. */
  updateAmbient(speedKmh: number): void {
    if (!this.ctx || !this.rumbleGain || !this.rumbleFilter || !this.motorOsc || !this.motorGain) {
      return;
    }
    const t = this.ctx.currentTime;
    const speed01 = clamp01(speedKmh / 95);
    this.rumbleGain.gain.setTargetAtTime(rumbleGainForSpeed(speedKmh), t, 0.25);
    this.rumbleFilter.frequency.setTargetAtTime(120 + speed01 * 260, t, 0.25);
    this.motorOsc.frequency.setTargetAtTime(55 + speed01 * 240, t, 0.2);
    this.motorGain.gain.setTargetAtTime(speedKmh > 2 ? 0.004 + speed01 * 0.012 : 0, t, 0.25);
  }
}
