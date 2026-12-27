import { existsSync } from 'node:fs';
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

  it('passenger pool: 170 Ara passengers, unique models', () => {
    expect(ARA_PASSENGERS).toHaveLength(170);
    expect(new Set(ARA_PASSENGERS.map((p) => p.index)).size).toBe(170);
    expect(new Set(ARA_PASSENGERS.map((p) => p.modelFile)).size).toBe(170);
    for (let idx = 0; idx < 170; idx++) {
      expect(araPassengerForIndex(idx)?.index).toBe(idx);
    }
    // Pool4 idea characters (150..169): prototype labels + GLB files.
    const pool4 = ARA_PASSENGERS.filter((p) => p.index >= 150);
    expect(pool4).toHaveLength(20);
    expect(new Set(pool4.map((p) => p.label)).size).toBe(20);
    for (const spec of pool4) {
      expect(spec.label.length).toBeGreaterThan(1);
      expect(existsSync(`public/models/${spec.modelFile}`)).toBe(true);
      expect(existsSync(`tools/passengers/passenger-${spec.index}.json`)).toBe(true);
    }
    for (const count of [20, 28, 36] as const) {
      expect(generatePassengerLayout(count)).toHaveLength(count);
    }
  });

  it('ara rigs keep capsule fallback parts and unchanged physics specs', () => {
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
