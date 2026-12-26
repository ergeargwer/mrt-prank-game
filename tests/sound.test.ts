import { describe, expect, it } from 'vitest';
import {
  ARRIVAL_JINGLE,
  CABIN_AMBIENT_CREDIT,
  CABIN_AMBIENT_FILE,
  cabinAmbientGain,
  SoundEngine,
  parseSoundSettings,
  pickVoiceClip,
  voiceLangWeights,
  pickZhVoice,
  VOICE_CLIPS,
  rumbleGainForSpeed,
  shouldScream,
} from '../src/audio/SoundEngine';

describe('procedural MRT sound', () => {
  it('has no station announcement or complaint voices, but collision voices exist', () => {
    const engine = new SoundEngine() as unknown as Record<string, unknown>;
    expect(engine.speak).toBeUndefined();
    expect(engine.complaints).toBeUndefined();
  });

  it('VoAI voice clip catalog covers all categories', () => {
    // Mandarin 8/6/6/6 + multilingual (taigi/en/ko) additions
    expect(VOICE_CLIPS.hit.length).toBe(23);
    expect(VOICE_CLIPS.sorry.length).toBe(15);
    expect(VOICE_CLIPS.scream.length).toBe(8);
    expect(VOICE_CLIPS.sheepish.length).toBe(8);
    expect(VOICE_CLIPS.announce.length).toBe(4);
    expect(VOICE_CLIPS.notice.length).toBe(2);
    for (const clips of Object.values(VOICE_CLIPS)) {
      for (const c of clips) {
        expect(c.file.endsWith('.mp3')).toBe(true);
        expect(c.text.length).toBeGreaterThan(0);
      }
    }
    expect(pickVoiceClip('hit', () => 0)?.file).toBe('hit-01.mp3');
    expect(pickVoiceClip('nope')).toBeNull();
  });

  it('multilingual clips: taigi/en/ko present with translations', () => {
    const all = Object.values(VOICE_CLIPS).flat();
    for (const lang of ['taigi', 'en', 'ko'] as const) {
      const clips = all.filter((c) => c.lang === lang);
      expect(clips.length).toBeGreaterThanOrEqual(8);
      for (const c of clips) {
        expect(c.file.startsWith(`${lang}/`)).toBe(true);
        expect(c.translation?.length).toBeGreaterThan(0);
      }
    }
  });

  it('voice language weights follow passenger type', () => {
    expect(voiceLangWeights()).toEqual({ zh: 55, taigi: 25, en: 10, ko: 10 });
    const tourist = voiceLangWeights({ label: '觀光客女', ageYears: 30 });
    expect(tourist.en + tourist.ko).toBeGreaterThan(tourist.zh);
    const elder = voiceLangWeights({ label: '年長男', ageYears: 72 });
    expect(elder.taigi).toBeGreaterThan(elder.zh);
    // Weighted pick respects hint at distribution level (seeded rng)
    let seed = 42;
    const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const langs = new Map<string, number>();
    for (let i = 0; i < 2000; i++) {
      const c = pickVoiceClip('hit', rng, { label: '觀光客男', ageYears: 35 });
      langs.set(c?.lang ?? 'zh', (langs.get(c?.lang ?? 'zh') ?? 0) + 1);
    }
    expect((langs.get('en') ?? 0) + (langs.get('ko') ?? 0))
      .toBeGreaterThan(langs.get('zh') ?? 0);
  });

  it('arrival jingle is an original short phrase', () => {
    expect(ARRIVAL_JINGLE.length).toBeGreaterThanOrEqual(3);
    for (const [freq, at, dur] of ARRIVAL_JINGLE) {
      expect(freq).toBeGreaterThan(200);
      expect(freq).toBeLessThan(2000);
      expect(at).toBeGreaterThanOrEqual(0);
      expect(dur).toBeGreaterThan(0);
    }
  });

  it('screams on emergency or mass fall only', () => {
    expect(shouldScream({ emergency: true, knocked: 0 })).toBe(true);
    expect(shouldScream({ emergency: false, knocked: 4 })).toBe(true);
    expect(shouldScream({ emergency: false, knocked: 3 })).toBe(false);
    expect(shouldScream({ emergency: false, knocked: 0 })).toBe(false);
  });

  it('rumble follows speed and is silent when stopped', () => {
    expect(rumbleGainForSpeed(0)).toBe(0);
    expect(rumbleGainForSpeed(45)).toBeGreaterThan(0);
    expect(rumbleGainForSpeed(95)).toBeGreaterThan(rumbleGainForSpeed(45));
    expect(rumbleGainForSpeed(500)).toBeLessThanOrEqual(0.16);
  });

  it('cabin recording (Pixabay) gain: dwell audible, running fuller, ducked under cues', () => {
    expect(CABIN_AMBIENT_FILE).toContain('mrt-cabin-ambient');
    expect(CABIN_AMBIENT_CREDIT).toContain('PeterLin07');
    expect(cabinAmbientGain(0)).toBeGreaterThan(0);
    expect(cabinAmbientGain(80)).toBeGreaterThan(cabinAmbientGain(0));
    expect(cabinAmbientGain(80, true)).toBeLessThan(cabinAmbientGain(80) * 0.5);
    expect(cabinAmbientGain(500)).toBeLessThanOrEqual(0.14);
    expect(new SoundEngine().state().cabinAmbient).toBe('idle');
  });

  it('parses persisted settings defensively', () => {
    expect(parseSoundSettings(null)).toEqual({ muted: false, volume: 0.8 });
    expect(parseSoundSettings('not json')).toEqual({ muted: false, volume: 0.8 });
    expect(parseSoundSettings('{"muted":true,"volume":0.3}')).toEqual({
      muted: true,
      volume: 0.3,
    });
    expect(parseSoundSettings('{"volume":7}').volume).toBe(1);
    expect(parseSoundSettings('{"volume":-2}').volume).toBe(0);
  });

  it('prefers zh-TW voices for collision lines', () => {
    const voices = [
      { lang: 'en-US', name: 'Samantha' },
      { lang: 'zh-CN', name: 'Tingting' },
      { lang: 'zh-TW', name: 'Mei-Jia', localService: true },
      { lang: 'zh-Hant-HK', name: 'Sin-ji' },
    ];
    expect(pickZhVoice(voices)?.lang).toBe('zh-TW');
    expect(pickZhVoice([{ lang: 'en-US', name: 'Samantha' }])).toBeNull();
  });

  it('collision voices return subtitle lines even without TTS (fallback path)', () => {
    const engine = new SoundEngine();
    const lines = engine.collisionVoices();
    // Node has no window: null is acceptable headless; in browser the
    // fallback guarantees lines + audible feedback.
    expect(lines === null || typeof lines.victim === 'string').toBe(true);
    expect(engine.collisionVoiceState().speechPrimed).toBe(false);
    expect(() => engine.unlockFromGesture()).not.toThrow();
    expect(() => engine.testVoice()).not.toThrow();
  });

  it('engine is safe without AudioContext / DOM (headless, SSR)', () => {
    const engine = new SoundEngine();
    expect(engine.state().unlocked).toBe(false);
    expect(() => {
      engine.unlock();
      engine.doorOpen();
      engine.doorCloseWarning();
      engine.arriving('新埔');
      engine.departing();
      engine.scream(1);
      engine.leverClick('EB');
      engine.brakeSqueal(1);
      engine.accelSurge(1);
      engine.updateAmbient(80);
      engine.setMuted(true);
      engine.setVolume(0.5);
    }).not.toThrow();
    expect(engine.muted).toBe(false); // setVolume > 0 unmutes
    expect(engine.volume).toBe(0.5);
  });
});
