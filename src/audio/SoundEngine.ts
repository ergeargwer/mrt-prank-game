/**
 * Procedural MRT sound effects (2026-12-26 user request).
 *
 * Effects are synthesized with the Web Audio API; the arrival jingle
 * is an original pentatonic phrase. Cabin ambience uses a real Taipei
 * MRT recording by PeterLin07 via Pixabay (Pixabay Content License):
 * https://pixabay.com/zh/sound-effects/city-taiwan-taipei-inthemassrapidtransit-inside-broadcast-mrt-h1e-st-401938/
 * The file is loaded lazily and fails silently if absent.
 *
 * Station announcements are real Taipei MRT recordings by Shippo Hsu
 * (台北捷運廣播選播, https://hippoinwindow20.github.io/trtc/),
 * used with the author's permission (2026-12-27, attribution
 * required): Bannan line BL01-BL23 arrival announcements, trimmed
 * and loudness-normalized only, originals not redistributed.
 *
 * Sounds:
 *  - door open: two-tone chime + pneumatic hiss
 *  - door close: warning double-beep x2 + pneumatic hiss + soft thud
 *  - arriving: original jingle + real station announcement recording
 *  - departing: short rising chime
 *  - scream: restrained synthesized glissando voices (EB / mass fall)
 *  - ambient: low rumble + motor whine following train speed,
 *    brake squeal on braking, lever notch click
 *
 * AudioContext starts only after the first user interaction (browser
 * autoplay policy). Mute/volume persist in localStorage.
 */
import { DEDICATED_VOICE_CLIPS, VOICE_CLIPS } from './voiceClips';


export interface SoundSettings {
  muted: boolean;
  /** 0..1 */
  volume: number;
}

export const SOUND_STORAGE_KEY = 'mrt-sound-v1';
/** Real cabin recording (PeterLin07 via Pixabay), under public/audio/. */
export const CABIN_AMBIENT_FILE = 'audio/mrt-cabin-ambient.mp3';
export const CABIN_AMBIENT_CREDIT =
  '車廂廣播環境音：PeterLin07 via Pixabay';
/** Real Bannan-line station announcements (Shippo Hsu, with permission). */
export const STATION_ANNOUNCE_CREDIT =
  '廣播錄音：@ShippoHsuVlog（Shippo Hsu 台北捷運廣播選播）';
export const STATION_ANNOUNCE_SOURCE_URL =
  'https://hippoinwindow20.github.io/trtc/index.html?tab=home';
/** Bannan line station count covered by announcement recordings. */
export const STATION_ANNOUNCE_COUNT = 23;

/**
 * Announcement file for a Bannan station index (0=頂埔 BL01 ..
 * 22=台北南港展覽館 BL23), under public/audio/announce/.
 * Null outside the covered range.
 */
export function announceFileForStation(stationIndex: number): string | null {
  if (!Number.isInteger(stationIndex)
    || stationIndex < 0 || stationIndex >= STATION_ANNOUNCE_COUNT) {
    return null;
  }
  return `audio/announce/bl${String(stationIndex + 1).padStart(2, '0')}.mp3`;
}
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

/** Scream when emergency braking or a mass fall (direct + chain). */
export function shouldScream(args: {
  emergency: boolean;
  knocked: number;
}): boolean {
  return args.emergency || args.knocked >= 4;
}

/**
 * Collision lines (2026-12-26 user request): a falling passenger bumps
 * into someone — the striker apologizes, the victim scolds, in
 * Taiwanese commuter style. Spoken via SpeechSynthesis zh-TW.
 */
export const APOLOGY_LINES = [
  '對不起！',
  '不好意思，不好意思！',
  '抱歉抱歉，我不是故意的！',
  '對不起，站不穩啦！',
  '歹勢歹勢！',
] as const;

export const VICTIM_LINES = [
  '你撞到我了啦！',
  '要死了啦，站好一點！',
  '小心一點啦！',
  '欸，撞到人了啦！',
  '抓好扶手啦！',
  '哎喲，痛死了！',
] as const;

/** Pick one apology + one scolding line (rng injectable for tests). */
/** Pick the best zh voice: exact zh-TW first, then zh-Hant, then any zh. */
export function pickZhVoice<T extends { lang: string; name?: string; localService?: boolean }>(
  voices: readonly T[],
): T | null {
  const score = (v: T): number => {
    const lang = v.lang.toLowerCase().replace('_', '-');
    let n = 0;
    if (lang === 'zh-tw') n += 100;
    else if (lang.startsWith('zh-hant')) n += 80;
    else if (lang.startsWith('zh')) n += 50;
    else return -1;
    if (/mei-jia|meijia|yating|ya-ting|hanhan|sin-ji/i.test(v.name ?? '')) n += 12;
    if (v.localService) n += 4;
    return n;
  };
  let best: T | null = null;
  let bestScore = -1;
  for (const v of voices) {
    const n = score(v);
    if (n > bestScore) { bestScore = n; best = v; }
  }
  return best;
}

export function pickCollisionLines(rng: () => number = Math.random): {
  apology: string;
  victim: string;
} {
  const pick = <T,>(arr: readonly T[]): T =>
    arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];
  return { apology: pick(APOLOGY_LINES), victim: pick(VICTIM_LINES) };
}

/**
 * Pre-generated voice clips, 220 lines (180 generic after the
 * 2026-12-27 3x expansion: Mandarin VoAI, Taigi via VoAI Mosa model,
 * English via VoAI 英文 style + Gemini TTS, Korean via Gemini TTS —
 * VoAI has no Korean voices; plus 40 dedicated pool4 lines, 2 per
 * idea character passenger-150..169 bound by label, Mandarin Classic
 * / Taigi Mosa; catalog auto-generated in voiceClips.ts from manifest
 * via tools/generate-voice-clips.mjs).
 * Files in public/audio/voices/ (+ taigi/ en/ ko/ dedicated/), manifest there.
 * Collision/scream/
 * sheepish lines prefer these clips; SpeechSynthesis is the fallback
 * when a clip cannot load. The VoAI announce clips stay staged only;
 * station announcements use the real Shippo Hsu recordings instead.
 */
export type VoiceLang = 'zh' | 'taigi' | 'en' | 'ko';
export interface VoiceClip {
  file: string;
  text: string;
  /** Defaults to Mandarin (zh) for the original 32 clips. */
  lang?: VoiceLang;
  /** Mandarin translation shown as small subtitle text. */
  translation?: string;
}
/** Passenger type hint for voice-language preference. */
export interface VoiceHint { label?: string; ageYears?: number }

/**
 * Language mix for collision voices: Mandarin-led, Taigi next,
 * English/Korean tourists occasional. Tourist passengers lean
 * en/ko; elders lean Taigi.
 */
export function voiceLangWeights(
  hint?: VoiceHint,
): Record<VoiceLang, number> {
  const label = hint?.label ?? '';
  if (/觀光/.test(label)) return { zh: 25, taigi: 15, en: 30, ko: 30 };
  if ((hint?.ageYears ?? 0) >= 60 || /年長|長輩|elder/.test(label)) {
    return { zh: 35, taigi: 55, en: 5, ko: 5 };
  }
  return { zh: 55, taigi: 25, en: 10, ko: 10 };
}
export { DEDICATED_VOICE_CLIPS, VOICE_CLIPS } from './voiceClips';

/**
 * Dedicated line for a pool4 idea character, bound by passenger
 * label (e.g. 買菜大姐). Null for generic passengers.
 */
export function pickDedicatedVoiceClip(
  label: string | undefined, rng: () => number = Math.random,
): VoiceClip | null {
  if (!label) return null;
  const arr = DEDICATED_VOICE_CLIPS[label];
  if (!arr || arr.length === 0) return null;
  return arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];
}

export function pickVoiceClip(
  category: string, rng: () => number = Math.random, hint?: VoiceHint,
): VoiceClip | null {
  const arr = VOICE_CLIPS[category];
  if (!arr || arr.length === 0) return null;
  const weights = voiceLangWeights(hint);
  const counts = new Map<VoiceLang, number>();
  for (const c of arr) counts.set(c.lang ?? 'zh', (counts.get(c.lang ?? 'zh') ?? 0) + 1);
  // Per-clip weight = language share split across that language's
  // clips, so the mix holds regardless of clip counts per language.
  let total = 0;
  const clipWeights = arr.map((c) => {
    const lang = c.lang ?? 'zh';
    const w = weights[lang] / (counts.get(lang) ?? 1);
    total += w;
    return w;
  });
  let roll = rng() * total;
  for (let i = 0; i < arr.length; i++) {
    roll -= clipWeights[i];
    if (roll < 0) return arr[i];
  }
  return arr[arr.length - 1];
}

/** Ambient rumble gain from speed (km/h); silent when stopped. */
export function rumbleGainForSpeed(speedKmh: number): number {
  if (!Number.isFinite(speedKmh) || speedKmh <= 1) return 0;
  return Math.min(0.16, 0.02 + (speedKmh / 95) * 0.14);
}

/**
 * Cabin recording gain: audible at dwell (announcements/doors in the
 * recording), fuller while running, ducked under jingle/door cues.
 */
export function cabinAmbientGain(speedKmh: number, ducked = false): number {
  const base = !Number.isFinite(speedKmh) || speedKmh <= 1
    ? 0.05
    : Math.min(0.14, 0.06 + (speedKmh / 95) * 0.08);
  return ducked ? base * 0.35 : base;
}

type AudioContextCtor = typeof AudioContext;

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private settings: SoundSettings;
  private lastScreamAt = 0;
  private lastClickAt = 0;
  private lastCollisionVoiceAt = 0;
  private activeVoices = 0;
  /** iPad Safari: speechSynthesis only speaks after an utterance has
   *  been started inside a user gesture. Track the prime + diagnostics. */
  private speechPrimed = false;
  private speechPrimeAttempted = false;
  private voicesReady = false;
  private lastSpeechError: string | null = null;
  private fallbackVoiceCount = 0;
  private liveUtterances = new Set<SpeechSynthesisUtterance>();

  // Ambient loop nodes (created on unlock).
  private rumbleGain: GainNode | null = null;
  private rumbleFilter: BiquadFilterNode | null = null;
  private motorOsc: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private cabinGain: GainNode | null = null;
  private cabinState: 'idle' | 'loading' | 'playing' | 'missing' = 'idle';
  private voiceClipCache = new Map<string, AudioBuffer | null>();
  private voiceClipPlayed = 0;
  /** Decoded station announcements by file; null = load failed. */
  private announceCache = new Map<string, Promise<AudioBuffer | null>>();
  private announceSource: AudioBufferSourceNode | null = null;
  private lastAnnouncement: string | null = null;
  private cabinDuckUntil = 0;
  private lastSpeedKmh = 0;

  constructor() {
    this.settings = this.loadSettings();
    // Voices load asynchronously on iOS; refresh the cache when ready.
    try {
      const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
      if (synth) {
        const refresh = () => { this.voicesReady = synth.getVoices().length > 0; };
        refresh();
        synth.addEventListener?.('voiceschanged', refresh);
      }
    } catch { /* TTS unavailable; fallback voice covers it */ }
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
  state(): {
    unlocked: boolean; ctxState: string; muted: boolean; volume: number;
    speechPrimed: boolean; voicesReady: boolean; zhVoice: string | null;
    lastSpeechError: string | null; fallbackVoiceCount: number;
    cabinAmbient: string;
    announceCached: number; lastAnnouncement: string | null;
  } {
    let zhVoice: string | null = null;
    try {
      const v = typeof window !== 'undefined' && window.speechSynthesis
        ? pickZhVoice(window.speechSynthesis.getVoices())
        : null;
      zhVoice = v ? `${v.name ?? ''} (${v.lang})` : null;
    } catch { /* diagnostics only */ }
    return {
      unlocked: this.unlocked,
      ctxState: this.ctx?.state ?? 'none',
      muted: this.settings.muted,
      volume: this.settings.volume,
      speechPrimed: this.speechPrimed,
      voicesReady: this.voicesReady,
      zhVoice,
      lastSpeechError: this.lastSpeechError,
      fallbackVoiceCount: this.fallbackVoiceCount,
      cabinAmbient: this.cabinState,
      announceCached: this.announceCache.size,
      lastAnnouncement: this.lastAnnouncement,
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
      void this.loadCabinAmbient();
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
    this.duckCabin(1.6);
    if (!this.ready) return;
    // Two-tone chime + pneumatic hiss as doors slide.
    this.tone({ freq: 880, dur: 0.16, gain: 0.12 });
    this.tone({ freq: 1174.66, at: 0.14, dur: 0.24, gain: 0.12 });
    this.noiseBurst({ at: 0.05, dur: 0.8, gain: 0.1, freq: 2400, freqEnd: 900, q: 0.6 });
  }

  doorCloseWarning(): void {
    this.duckCabin(1.8);
    if (!this.ready) return;
    // Warning double-beep, twice (MRT door-closing style), then hiss+thud.
    for (const at of [0, 0.22, 0.55, 0.77]) {
      this.tone({ freq: 1567.98, at, dur: 0.14, gain: 0.1, type: 'triangle' });
    }
    this.noiseBurst({ at: 0.35, dur: 0.7, gain: 0.09, freq: 900, freqEnd: 2400, q: 0.6 });
    this.noiseBurst({ at: 1.0, dur: 0.12, gain: 0.14, filterType: 'lowpass', freq: 220 });
  }

  // ---- Station announcements ---------------------------------------

  /**
   * Fetch + decode one station announcement (cached). Resolves null
   * on any failure so callers silently keep the jingle-only fallback.
   * No-op before unlock (no AudioContext to decode with yet).
   */
  private loadAnnouncement(file: string): Promise<AudioBuffer | null> {
    let pending = this.announceCache.get(file);
    if (!pending) {
      pending = (async (): Promise<AudioBuffer | null> => {
        try {
          if (!this.ctx) return null;
          const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
          const res = await fetch(`${base}${file}`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return await this.ctx.decodeAudioData(await res.arrayBuffer());
        } catch {
          return null;
        }
      })();
      this.announceCache.set(file, pending);
    }
    return pending;
  }

  /**
   * Prefetch the next station's announcement during the run so it
   * plays without delay on arrival (lazy: one ~40-80KB file per
   * station, never all 23 up front).
   */
  prefetchAnnouncement(stationIndex: number): void {
    const file = announceFileForStation(stationIndex);
    if (file && this.ctx) void this.loadAnnouncement(file);
  }

  /**
   * Arriving: original jingle, then the real station announcement
   * recording (Shippo Hsu) for `stationIndex`, ducking the cabin
   * ambience underneath. Follows master mute/volume via `master`;
   * if the recording cannot load, the jingle alone plays as before.
   */
  arriving(stationIndex?: number): void {
    this.duckCabin(2.2);
    if (this.ready) {
      for (const [freq, at, dur] of ARRIVAL_JINGLE) {
        this.tone({ freq, at, dur, gain: 0.11, type: 'triangle' });
        this.tone({ freq: freq * 2, at, dur: dur * 0.7, gain: 0.03 });
      }
    }
    const file = stationIndex === undefined
      ? null
      : announceFileForStation(stationIndex);
    if (!file || !this.ctx || !this.master || this.settings.muted) return;
    void this.loadAnnouncement(file).then((buf) => {
      if (!buf || !this.ctx || !this.master || this.settings.muted) return;
      // A newer arrival supersedes any announcement still playing.
      try { this.announceSource?.stop(); } catch { /* already ended */ }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      g.gain.value = 0.95;
      src.connect(g).connect(this.master);
      const delay = 1.1; // let the jingle finish first
      src.start(this.ctx.currentTime + delay);
      this.announceSource = src;
      this.lastAnnouncement = file;
      this.duckCabin(delay + buf.duration + 0.3);
    });
  }

  departing(): void {
    if (!this.ready) return;
    for (const [freq, at, dur] of DEPARTURE_CHIME) {
      this.tone({ freq, at, dur, gain: 0.09, type: 'triangle' });
    }
  }

  // ---- Passenger voices --------------------------------------------

  /** Restrained synthesized scream (glissando + vibrato). Throttled. */
  scream(intensity = 1): void {
    if (!this.ready || !this.ctx || !this.master) return;
    const now = performance.now();
    if (now - this.lastScreamAt < 1200) return;
    this.lastScreamAt = now;
    const clip = pickVoiceClip('scream');
    if (clip) void this.playVoiceClip(clip);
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

  /**
   * Prime speechSynthesis inside a user gesture (iPad Safari requires
   * this; utterances started later from timers are silently dropped).
   * Also unlocks the AudioContext. Safe to call on every gesture.
   */
  unlockFromGesture(): void {
    this.unlock();
    if (this.speechPrimed || typeof window === 'undefined') return;
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return;
    try {
      synth.resume();
      // A near-silent short utterance started synchronously in the
      // gesture handler unlocks later programmatic speech on iOS.
      const u = new SpeechSynthesisUtterance('好');
      u.lang = 'zh-TW';
      u.volume = 0.01;
      u.rate = 2;
      const voice = pickZhVoice(synth.getVoices());
      if (voice) u.voice = voice;
      this.liveUtterances.add(u);
      const done = () => this.liveUtterances.delete(u);
      u.onstart = () => { this.speechPrimed = true; };
      u.onend = () => { this.speechPrimed = true; done(); };
      u.onerror = (e) => {
        this.lastSpeechError = String((e as SpeechSynthesisErrorEvent).error ?? 'prime-error');
        done();
      };
      this.speechPrimeAttempted = true;
      synth.speak(u);
      // Some iOS versions never fire onstart for volume~0; if the queue
      // drains without error, treat speech as primed.
      window.setTimeout(() => {
        if (!synth.speaking && !synth.pending) this.speechPrimed = true;
      }, 900);
    } catch (err) {
      this.lastSpeechError = err instanceof Error ? err.message : String(err);
    }
  }

  /** Audible test line for the 🗣 button (VoAI clip, TTS fallback). */
  testVoice(): boolean {
    this.unlockFromGesture();
    if (this.settings.muted) return false;
    const clip = VOICE_CLIPS.notice[0];
    void this.playVoiceClip(clip).then((ok) => {
      if (!ok && !this.speakLine('語音測試，抓好扶手！', 1.1, 1.05, true)) {
        this.fallbackVoice('語音測試，抓好扶手！', 1.1);
      }
    });
    return true;
  }

  /** Play a pre-generated VoAI clip; false when it cannot load. */
  async playVoiceClip(clip: VoiceClip, delaySec = 0): Promise<boolean> {
    if (!this.ctx || !this.master || this.settings.muted) return false;
    try {
      let buf = this.voiceClipCache.get(clip.file);
      if (buf === undefined) {
        const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
        const res = await fetch(`${base}audio/voices/${clip.file}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
        this.voiceClipCache.set(clip.file, buf);
      }
      if (!buf || !this.ctx || !this.master) return false;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      g.gain.value = 0.9;
      src.connect(g).connect(this.master);
      src.start(this.ctx.currentTime + delaySec);
      this.voiceClipPlayed += 1;
      return true;
    } catch {
      this.voiceClipCache.set(clip.file, null);
      return false;
    }
  }

  /**
   * Speak one line now (no setTimeout: iOS drops timer-started
   * utterances). Keeps a strong reference until end/error (iOS GCs
   * unreferenced utterances mid-speech). Returns false when TTS is
   * unavailable so the caller can use the synthesized fallback.
   */
  private speakLine(text: string, pitch: number, rate: number, force = false): boolean {
    if (typeof window === 'undefined') return false;
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return false;
    if (!force && this.activeVoices >= 2) return false;
    try {
      synth.resume();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-TW';
      u.pitch = pitch;
      u.rate = rate;
      u.volume = Math.min(1, this.settings.volume + 0.2);
      const voice = pickZhVoice(synth.getVoices());
      if (voice) u.voice = voice;
      this.liveUtterances.add(u);
      this.activeVoices += 1;
      let started = false;
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        this.liveUtterances.delete(u);
        this.activeVoices = Math.max(0, this.activeVoices - 1);
      };
      u.onstart = () => { started = true; this.speechPrimed = true; };
      u.onend = settle;
      u.onerror = (e) => {
        this.lastSpeechError = String((e as SpeechSynthesisErrorEvent).error ?? 'speech-error');
        settle();
        if (!started) this.fallbackVoice(text, pitch);
      };
      synth.speak(u);
      // Watchdog: if speech never starts (iOS silent drop), cancel the
      // stuck utterance and give audible synthesized feedback instead.
      window.setTimeout(() => {
        if (!started && !settled) {
          try { synth.cancel(); } catch { /* ignore */ }
          settle();
          this.lastSpeechError = this.lastSpeechError ?? 'speech-not-started';
          this.fallbackVoice(text, pitch);
        }
      }, 850);
      window.setTimeout(settle, 5000);
      return true;
    } catch (err) {
      this.lastSpeechError = err instanceof Error ? err.message : String(err);
      return false;
    }
  }

  /**
   * Synthesized voice-like fallback: formant-filtered syllable pulses
   * with a pitch contour, so a collision always has audible feedback
   * even when TTS is unavailable or silently dropped. Subtitle bubbles
   * carry the exact words.
   */
  private fallbackVoice(text: string, pitch = 1): void {
    if (!this.ready || !this.ctx || !this.master) return;
    this.fallbackVoiceCount += 1;
    const syllables = Math.max(2, Math.min(9, [...text].filter((c) => !'，。！？、 '.includes(c)).length));
    const base = 165 * pitch;
    for (let i = 0; i < syllables; i++) {
      const t0 = this.ctx.currentTime + i * 0.13;
      const dur = 0.11;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      const contour = 1 + Math.sin((i / syllables) * Math.PI) * 0.22 - i * 0.012;
      osc.frequency.setValueAtTime(base * contour, t0);
      osc.frequency.exponentialRampToValueAtTime(base * contour * 0.88, t0 + dur);
      const formant = this.ctx.createBiquadFilter();
      formant.type = 'bandpass';
      formant.frequency.value = 620 + (i % 3) * 260;
      formant.Q.value = 1.6;
      const formant2 = this.ctx.createBiquadFilter();
      formant2.type = 'bandpass';
      formant2.frequency.value = 1450 + (i % 2) * 420;
      formant2.Q.value = 2.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.075, t0 + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(formant).connect(g);
      osc.connect(formant2).connect(g);
      g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    }
  }

  /**
   * Collision voices: victim scolds first, striker apologizes (queued
   * by speechSynthesis itself, no timers). Throttled; subtitle lines
   * are returned even when TTS falls back to synthesized voice.
   */
  collisionVoices(hint?: { victim?: VoiceHint; striker?: VoiceHint }): {
    apology: string; victim: string;
    victimTranslation?: string; apologyTranslation?: string;
  } | null {
    if (this.settings.muted || typeof window === 'undefined') return null;
    const now = performance.now();
    if (now - this.lastCollisionVoiceAt < 1100 || this.activeVoices >= 2) {
      return null;
    }
    this.lastCollisionVoiceAt = now;
    // Pool4 idea characters scold with their own dedicated line.
    const victimClip =
      pickDedicatedVoiceClip(hint?.victim?.label) ??
      pickVoiceClip('hit', Math.random, hint?.victim);
    const apologyClip = pickVoiceClip('sorry', Math.random, hint?.striker);
    const lines = {
      victim: victimClip?.text ?? pickCollisionLines().victim,
      apology: apologyClip?.text ?? pickCollisionLines().apology,
      victimTranslation: victimClip?.translation,
      apologyTranslation: apologyClip?.translation,
    };
    const victimPitch = 1.25 + Math.random() * 0.35;
    const apologyPitch = 0.85 + Math.random() * 0.25;
    const speakFallback = (text: string, pitch: number, rate: number, delayMs = 0) => {
      window.setTimeout(() => {
        if (!this.speakLine(text, pitch, rate)) this.fallbackVoice(text, pitch);
      }, delayMs);
    };
    if (victimClip) {
      void this.playVoiceClip(victimClip).then((ok) => {
        if (!ok) speakFallback(lines.victim, victimPitch, 1.12);
      });
    } else speakFallback(lines.victim, victimPitch, 1.12);
    if (apologyClip) {
      void this.playVoiceClip(apologyClip, 0.85).then((ok) => {
        if (!ok) speakFallback(lines.apology, apologyPitch, 1.0, 620);
      });
    } else speakFallback(lines.apology, apologyPitch, 1.0, 620);
    return lines;
  }

  /** Sheepish mutter after getting up (VoAI clip, throttled). */
  sheepishVoice(hint?: VoiceHint): string | null {
    if (this.settings.muted || typeof window === 'undefined') return null;
    const now = performance.now();
    if (now - this.lastCollisionVoiceAt < 2500) return null;
    this.lastCollisionVoiceAt = now;
    const clip =
      pickDedicatedVoiceClip(hint?.label) ??
      pickVoiceClip('sheepish', Math.random, hint);
    if (!clip) return null;
    void this.playVoiceClip(clip);
    return clip.text;
  }

  private lastCategoryVoiceAt = new Map<string, number>();

  /**
   * One line from a voice category (driver complaints, help calls,
   * excuse-me while boarding, ambient chat mutters...). Throttled
   * per category; returns subtitle text + translation for bubbles.
   */
  categoryVoice(
    category: string,
    hint?: VoiceHint,
    throttleMs = 6000,
    delaySec = 0,
  ): { text: string; translation?: string } | null {
    if (this.settings.muted || typeof window === 'undefined') return null;
    const now = performance.now();
    if (now - (this.lastCategoryVoiceAt.get(category) ?? -Infinity) < throttleMs) {
      return null;
    }
    const clip = pickVoiceClip(category, Math.random, hint);
    if (!clip) return null;
    this.lastCategoryVoiceAt.set(category, now);
    void this.playVoiceClip(clip, delaySec);
    return { text: clip.text, translation: clip.translation };
  }

  /**
   * Dedicated complaint line for a pool4 idea character (by label),
   * e.g. after emergency braking. Throttled per label; returns
   * subtitle text + translation for bubbles.
   */
  dedicatedVoice(
    label: string, delaySec = 0, throttleMs = 9000,
  ): { text: string; translation?: string; label: string } | null {
    if (this.settings.muted || typeof window === 'undefined') return null;
    const clip = pickDedicatedVoiceClip(label);
    if (!clip) return null;
    const now = performance.now();
    const key = `dedicated:${label}`;
    if (now - (this.lastCategoryVoiceAt.get(key) ?? -Infinity) < throttleMs) {
      return null;
    }
    this.lastCategoryVoiceAt.set(key, now);
    void this.playVoiceClip(clip, delaySec);
    return { text: clip.text, translation: clip.translation, label };
  }

  /** Test/headless hook: collision voice throttle state. */
  collisionVoiceState(): {
    activeVoices: number; speechPrimed: boolean; primeAttempted: boolean;
    fallbackVoiceCount: number; lastSpeechError: string | null;
  } {
    return {
      activeVoices: this.activeVoices,
      speechPrimed: this.speechPrimed,
      primeAttempted: this.speechPrimeAttempted,
      fallbackVoiceCount: this.fallbackVoiceCount,
      lastSpeechError: this.lastSpeechError,
    };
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

  /** Duck the cabin recording under jingle / door cues. */
  private duckCabin(seconds: number): void {
    if (!this.ctx || !this.cabinGain) return;
    this.cabinDuckUntil = this.ctx.currentTime + seconds;
    this.cabinGain.gain.setTargetAtTime(
      cabinAmbientGain(this.lastSpeedKmh, true), this.ctx.currentTime, 0.08);
  }

  /** Fetch + decode the cabin recording; silent no-op if absent. */
  private async loadCabinAmbient(): Promise<void> {
    if (!this.ctx || !this.master || this.cabinState !== 'idle') return;
    this.cabinState = 'loading';
    try {
      const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
      const res = await fetch(`${base}${CABIN_AMBIENT_FILE}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
      if (!this.ctx || !this.master) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      this.cabinGain = this.ctx.createGain();
      this.cabinGain.gain.value = cabinAmbientGain(this.lastSpeedKmh);
      src.connect(this.cabinGain).connect(this.master);
      src.start();
      this.cabinState = 'playing';
    } catch {
      this.cabinState = 'missing';
    }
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
    this.lastSpeedKmh = speedKmh;
    if (this.ctx && this.cabinGain) {
      const ducked = this.ctx.currentTime < this.cabinDuckUntil;
      this.cabinGain.gain.setTargetAtTime(
        cabinAmbientGain(speedKmh, ducked), this.ctx.currentTime, 0.3);
    }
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
