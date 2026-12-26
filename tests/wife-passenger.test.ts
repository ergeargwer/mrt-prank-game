import { describe, expect, it } from 'vitest';
import { generatePassengerLayout } from '../src/passengers/PassengerManager';
import { PassengerRig, randomAppearance } from '../src/passengers/PassengerRig';
import {
  WIFE_BONE_MAP,
  WIFE_MASS_KG,
  WIFE_PASSENGER_INDEX,
} from '../src/passengers/WifePassenger';
import type { RagdollPartKey } from '../src/types';

describe('wife passenger', () => {
  it('maps all 10 ragdoll segments to model bones (left/right crossed)', () => {
    const keys: RagdollPartKey[] = [
      'torso', 'head',
      'leftUpperArm', 'leftForearm', 'rightUpperArm', 'rightForearm',
      'leftThigh', 'leftCalf', 'rightThigh', 'rightCalf',
    ];
    expect(Object.keys(WIFE_BONE_MAP).sort()).toEqual([...keys].sort());
    // Rig segments are viewer-sided, model bones anatomical: crossed.
    expect(WIFE_BONE_MAP.leftUpperArm).toBe('RightArm');
    expect(WIFE_BONE_MAP.rightUpperArm).toBe('LeftArm');
    expect(WIFE_BONE_MAP.leftThigh).toBe('RightUpLeg');
    expect(WIFE_BONE_MAP.rightCalf).toBe('LeftLeg');
    expect(WIFE_BONE_MAP.torso).toBe('Hips');
    expect(WIFE_BONE_MAP.head).toBe('Head');
  });

  it('wife slot exists in every passenger-count mode', () => {
    for (const count of [12, 18, 24] as const) {
      const layout = generatePassengerLayout(count);
      expect(layout).toHaveLength(count);
      expect(WIFE_PASSENGER_INDEX).toBeLessThan(count);
    }
  });

  it('wife rig keeps GNM fallback parts and unchanged physics specs', () => {
    const appearance = randomAppearance(WIFE_PASSENGER_INDEX);
    appearance.heightScale = 1;
    appearance.widthScale = 1;
    appearance.massKg = WIFE_MASS_KG;
    const rig = new PassengerRig(
      { x: -1.15, y: 0, z: 0.02 },
      Math.PI * 0.5,
      'idle',
      appearance,
      WIFE_PASSENGER_INDEX,
      true,
    );
    expect(rig.isWife).toBe(true);
    expect(Object.keys(rig.partMeshes)).toHaveLength(10);
    expect(rig.partSpecs).toHaveLength(10);
    expect(rig.jointSpecs).toHaveLength(9);
    // Standing + ragdoll sync must not throw before the GLB loads
    // (in tests there is no window, so the fallback stays visible).
    rig.applyStandingAnimation(1, 0);
    const transforms = rig.getBoneWorldTransforms();
    rig.syncVisualsToTransforms(transforms);
    rig.syncVisualsToTransforms(transforms, 'ragdoll');
    rig.lerpVisualsToward(transforms, 0.5);
    rig.setFlashHighlight(true);
    rig.setFlashHighlight(false);
    rig.dispose();
  });
});
