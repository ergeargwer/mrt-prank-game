import { describe, expect, it } from 'vitest';
import { LEVER_CHARGE, LEVER_NOTCHES, leverAction } from '../src/ui/HudOverlay';
import { actionSpeedDeltaKmh } from '../src/game/GameLogic';

describe('throttle lever mapping', () => {
  it('notches run P4..EB with N in the middle', () => {
    expect(LEVER_NOTCHES).toEqual(['P4','P3','P2','P1','N','B1','B2','B3','EB']);
    expect(leverAction('P4')).toBe('accelerate');
    expect(leverAction('B2')).toBe('decelerate');
    expect(leverAction('EB')).toBe('emergency');
    expect(leverAction('N')).toBeNull();
  });

  it('full push/brake match the old full-charge calibration', () => {
    expect(actionSpeedDeltaKmh('accelerate', LEVER_CHARGE.P4)).toBeCloseTo(34, 0);
    expect(actionSpeedDeltaKmh('decelerate', LEVER_CHARGE.B3)).toBeCloseTo(40, 0);
    expect(actionSpeedDeltaKmh('emergency', LEVER_CHARGE.EB)).toBe(72);
  });

  it('notch depth scales impulse monotonically', () => {
    const p = ['P1','P2','P3','P4'].map((n) =>
      actionSpeedDeltaKmh('accelerate', LEVER_CHARGE[n as keyof typeof LEVER_CHARGE]));
    const b = ['B1','B2','B3'].map((n) =>
      actionSpeedDeltaKmh('decelerate', LEVER_CHARGE[n as keyof typeof LEVER_CHARGE]));
    for (let i = 1; i < p.length; i++) expect(p[i]).toBeGreaterThan(p[i - 1]);
    for (let i = 1; i < b.length; i++) expect(b[i]).toBeGreaterThan(b[i - 1]);
    expect(p[0]).toBeLessThan(12); // P1 gentle nudge
    expect(b[0]).toBeLessThan(16); // B1 gentle brake
  });
});
