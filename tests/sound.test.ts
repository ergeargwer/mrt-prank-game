import { describe, expect, it } from 'vitest';
import {
  ARRIVAL_JINGLE,
  SoundEngine,
  arrivalAnnouncement,
  complaintPlan,
  parseSoundSettings,
  rumbleGainForSpeed,
  shouldScream,
} from '../src/audio/SoundEngine';

describe('procedural MRT sound', () => {
  it('announces the arriving station in zh-TW wording', () => {
    expect(arrivalAnnouncement('新埔')).toBe('下一站，新埔站');
    expect(arrivalAnnouncement('台北車站')).toBe('下一站，台北車站站');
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

  it('complaint voices scale with knockdowns and cap out', () => {
    expect(complaintPlan(0)).toEqual({ voices: 0, gain: 0 });
    expect(complaintPlan(1).voices).toBe(1);
    expect(complaintPlan(4).voices).toBeGreaterThan(complaintPlan(1).voices);
    expect(complaintPlan(20).voices).toBe(5);
    expect(complaintPlan(20).gain).toBeLessThanOrEqual(0.5);
    expect(complaintPlan(Number.NaN).voices).toBe(0);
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

  it('engine is safe without AudioContext / DOM (headless, SSR)', () => {
    const engine = new SoundEngine();
    expect(engine.state().unlocked).toBe(false);
    expect(() => {
      engine.unlock();
      engine.doorOpen();
      engine.doorCloseWarning();
      engine.arriving('新埔');
      engine.departing();
      engine.complaints(5);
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
