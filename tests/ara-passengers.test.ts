import { describe, expect, it } from 'vitest';
import { generatePassengerLayout } from '../src/passengers/PassengerManager';
import { PassengerRig, randomAppearance } from '../src/passengers/PassengerRig';
import {
  ARA_BONE_MAP,
  ARA_PASSENGERS,
  araPassengerForIndex,
} from '../src/passengers/AraPassenger';
import type { RagdollPartKey } from '../src/types';

describe('ara passengers', () => {
  it('maps all 10 ragdoll segments to model bones (left/right crossed)', () => {
    const keys: RagdollPartKey[] = [
      'torso', 'head',
      'leftUpperArm', 'leftForearm', 'rightUpperArm', 'rightForearm',
      'leftThigh', 'leftCalf', 'rightThigh', 'rightCalf',
    ];
    expect(Object.keys(ARA_BONE_MAP).sort()).toEqual([...keys].sort());
    // Rig segments are viewer-sided, model bones anatomical: crossed.
    expect(ARA_BONE_MAP.leftUpperArm).toBe('RightArm');
    expect(ARA_BONE_MAP.rightUpperArm).toBe('LeftArm');
    expect(ARA_BONE_MAP.leftThigh).toBe('RightUpLeg');
    expect(ARA_BONE_MAP.rightCalf).toBe('LeftLeg');
    expect(ARA_BONE_MAP.torso).toBe('Hips');
    expect(ARA_BONE_MAP.head).toBe('Head');
  });

  it('trial set is wife + 3 Ara passengers, unique slots in every mode', () => {
    expect(ARA_PASSENGERS).toHaveLength(4);
    expect(new Set(ARA_PASSENGERS.map((p) => p.index)).size).toBe(4);
    expect(new Set(ARA_PASSENGERS.map((p) => p.modelFile)).size).toBe(4);
    for (const count of [12, 18, 24] as const) {
      const layout = generatePassengerLayout(count);
      expect(layout).toHaveLength(count);
      for (const spec of ARA_PASSENGERS) {
        expect(spec.index).toBeLessThan(count);
        expect(araPassengerForIndex(spec.index)).toBe(spec);
      }
    }
    expect(araPassengerForIndex(0)).toBeNull();
  });

  it('ara rigs keep GNM fallback parts and unchanged physics specs', () => {
    for (const spec of ARA_PASSENGERS) {
      const appearance = randomAppearance(spec.index);
      appearance.heightScale = 1;
      appearance.widthScale = 1;
      appearance.massKg = spec.massKg;
      const rig = new PassengerRig(
        { x: -1.15, y: 0, z: 0.02 },
        Math.PI * 0.5,
        'idle',
        appearance,
        spec.index,
        spec,
      );
      expect(rig.araPassenger).toBe(spec);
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
    }
  });
});
