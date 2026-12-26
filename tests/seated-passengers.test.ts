import { describe, expect, it } from 'vitest';
import { generatePassengerLayout } from '../src/passengers/PassengerManager';
import { PassengerRig, randomAppearance } from '../src/passengers/PassengerRig';
import { ARA_PASSENGERS } from '../src/passengers/AraPassenger';

describe('seated passengers', () => {
  it('layout keeps totals, seats 4 at 12 and 6 at 18/24, never on Ara slots', () => {
    const araIndices = new Set(ARA_PASSENGERS.map((p) => p.index));
    for (const [count, seatedCount] of [[12, 4], [18, 6], [24, 6]] as const) {
      const layout = generatePassengerLayout(count);
      expect(layout).toHaveLength(count);
      const seated = layout
        .map((slot, idx) => ({ slot, idx }))
        .filter(({ slot }) => slot.pose === 'seated');
      expect(seated).toHaveLength(seatedCount);
      for (const { slot, idx } of seated) {
        expect(araIndices.has(idx)).toBe(false);
        // On a bench: |z| at bench centre, x inside a seat bay.
        expect(Math.abs(slot.z)).toBeCloseTo(1.24, 2);
        const inBay =
          Math.abs(slot.x) <= 2.6 || Math.abs(Math.abs(slot.x) - 5.45) <= 0.72;
        expect(inBay).toBe(true);
        // Facing the aisle.
        expect(slot.yaw).toBe(slot.z < 0 ? 0 : Math.PI);
      }
    }
  });

  it('seated rig pose: thighs forward, calves down, torso above bench', () => {
    const appearance = randomAppearance(1);
    appearance.heightScale = 1;
    appearance.widthScale = 1;
    const rig = new PassengerRig(
      { x: -1.9, y: 0.04, z: -1.24 },
      0,
      'seated',
      appearance,
      1,
    );
    rig.applyStandingAnimation(1, 0);
    const xf = rig.getBoneWorldTransforms();
    // Torso above bench top (0.46), head above torso.
    expect(xf.torso.position.y).toBeGreaterThan(0.7);
    expect(xf.head.position.y).toBeGreaterThan(xf.torso.position.y);
    // Thighs extend toward the aisle (+z when facing +z), roughly level.
    expect(xf.leftThigh.position.z).toBeGreaterThan(-1.24 + 0.1);
    expect(xf.leftThigh.position.y).toBeGreaterThan(0.35);
    expect(xf.leftThigh.position.y).toBeLessThan(0.75);
    // Calves drop below thighs toward the floor, knees forward of seat edge.
    expect(xf.leftCalf.position.y).toBeLessThan(xf.leftThigh.position.y - 0.1);
    expect(xf.leftCalf.position.z).toBeGreaterThan(-0.94);
    expect(xf.rightCalf.position.y).toBeLessThan(xf.rightThigh.position.y - 0.1);
    // Physics specs unchanged in shape.
    expect(rig.partSpecs).toHaveLength(10);
    expect(rig.jointSpecs).toHaveLength(9);
    rig.dispose();
  });
});
