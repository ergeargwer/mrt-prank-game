import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generatePassengerLayout } from '../src/passengers/PassengerManager';
import { PassengerRig, randomAppearance } from '../src/passengers/PassengerRig';
import { AraVisual, araPassengerForIndex } from '../src/passengers/AraPassenger';
import {
  assignGrips,
  knockdownScoreMultiplier,
  stabilityRange,
  strapGripPointAtAngle,
  type GripAssignment,
} from '../src/passengers/GripPoints';
import type { RagdollPartKey, Transform } from '../src/types';

function gripsFor(count: 16 | 20 | 24) {
  const layout = generatePassengerLayout(count);
  const grips = assignGrips(
    layout,
    layout.map((_, idx) => araPassengerForIndex(idx) !== null),
  );
  return { layout, grips };
}

describe('grip assignment', () => {
  it('standing passengers grip a unique strap/pole, seated never grip', () => {
    for (const count of [16, 20, 24] as const) {
      const { layout, grips } = gripsFor(count);
      const usedIds = new Set<string>();
      let gripCount = 0;
      layout.forEach((slot, idx) => {
        const grip = grips[idx];
        if (slot.pose === 'seated') {
          expect(grip, `seated idx ${idx}`).toBeNull();
          return;
        }
        if (!grip) return;
        gripCount++;
        expect(usedIds.has(grip.id), `duplicate grip ${grip.id}`).toBe(false);
        usedIds.add(grip.id);
        // Handhold is near the passenger's slot.
        expect(Math.hypot(grip.point.x - slot.x, grip.point.z - slot.z))
          .toBeLessThan(0.75);
      });
      // Nearly every standing passenger holds on (24-mode: 17 of 18,
      // only the centre-aisle idle slot has nothing in reach).
      const standing = layout.filter((s) => s.pose !== 'seated').length;
      expect(gripCount).toBeGreaterThanOrEqual(standing - 1);
      // Every standing Ara passenger grips except possibly the
      // centre-aisle idle slot; seated Ara passengers never grip.
      layout.forEach((slot, idx) => {
        if (slot.pose !== 'seated' && slot.pose !== 'idle') {
          expect(grips[idx], `idx ${idx} ${slot.pose}`).not.toBeNull();
        }
      });
    }
  });

  it('palm touches the handhold (<5cm) standing and swaying, all modes', () => {
    for (const count of [16, 20, 24] as const) {
      const { layout, grips } = gripsFor(count);
      layout.forEach((slot, idx) => {
        const grip = grips[idx];
        if (!grip) return;
        const ara = araPassengerForIndex(idx);
        const appearance = randomAppearance(idx);
        appearance.heightScale = 1;
        appearance.widthScale = 1;
        const rig = new PassengerRig(
          { x: slot.x, y: slot.y ?? 0, z: slot.z },
          slot.yaw,
          slot.pose,
          appearance,
          idx,
          ara,
          grip,
        );
        rig.applyStandingAnimation(1, 0, 0);
        const palm = rig.getPalmWorldPosition();
        expect(palm, `idx ${idx} palm`).not.toBeNull();
        const dist = Math.hypot(
          palm!.x - grip.point.x,
          palm!.y - grip.point.y,
          palm!.z - grip.point.z,
        );
        expect(dist, `${count}人 idx ${idx} ${grip.id}`).toBeLessThan(0.05);

        // Train sway + strap swing: palm follows the ring.
        rig.applyStandingAnimation(1, 0.5, 0.2);
        const palm2 = rig.getPalmWorldPosition()!;
        const target2 =
          grip.kind === 'strap'
            ? strapGripPointAtAngle(grip.point, 0.2)
            : grip.point;
        const dist2 = Math.hypot(
          palm2.x - target2.x,
          palm2.y - target2.y,
          palm2.z - target2.z,
        );
        expect(dist2, `${count}人 idx ${idx} sway`).toBeLessThan(0.05);
        rig.dispose();
      });
    }
  });
});

describe('grip resistance & scoring tiers', () => {
  const strap: GripAssignment = {
    kind: 'strap',
    id: 'strap:test',
    point: { x: 0, y: 1.71, z: -0.46 },
  };
  const pole: GripAssignment = {
    kind: 'pole',
    id: 'pole:test',
    point: { x: 0, y: 1.5, z: -0.52 },
  };

  it('gripping resists ~1.5-2x free-standing; seated hardest', () => {
    const phone = stabilityRange('phone', null);
    const idle = stabilityRange('idle', null);
    const phoneStrap = stabilityRange('phone', strap);
    const strapRange = stabilityRange('grab', strap);
    const poleRange = stabilityRange('grab', pole);
    const seated = stabilityRange('seated', null);
    // Strict tier ordering by range minimum.
    expect(phone[0]).toBeLessThan(idle[0]);
    expect(idle[1]).toBeLessThanOrEqual(strapRange[0] + 0.1);
    expect(phoneStrap[0]).toBeGreaterThan(idle[0]);
    expect(strapRange[0]).toBeLessThan(poleRange[0]);
    expect(poleRange[1]).toBeLessThanOrEqual(seated[0]);
    // Mean strap resistance vs mean idle: 1.5-2x.
    const mean = (r: [number, number]) => (r[0] + r[1]) / 2;
    const ratio = mean(strapRange) / mean(idle);
    expect(ratio).toBeGreaterThan(1.4);
    expect(ratio).toBeLessThan(2.1);
    // Emergency force (1.45) still beats every tier's maximum.
    expect(seated[1]).toBeLessThan(1.45);
  });

  it('harder-to-topple passengers score more', () => {
    expect(knockdownScoreMultiplier('phone', null)).toBe(1);
    expect(knockdownScoreMultiplier('idle', null)).toBeGreaterThan(1);
    expect(knockdownScoreMultiplier('phone', strap)).toBeGreaterThan(
      knockdownScoreMultiplier('idle', null),
    );
    expect(knockdownScoreMultiplier('grab', strap)).toBe(2);
    expect(knockdownScoreMultiplier('grab', pole)).toBe(2.5);
    expect(knockdownScoreMultiplier('seated', null)).toBe(3);
  });
});

describe('ara grip IK', () => {
  function fakeAraModel() {
    const scene = new THREE.Group();
    const bones = new Map<string, THREE.Bone>();
    const make = (name: string, x: number, y: number, z: number) => {
      const bone = new THREE.Bone();
      bone.name = name;
      bone.position.set(x, y, z);
      bones.set(name, bone);
      return bone;
    };
    const hips = make('Hips', 0, 0.9, 0);
    scene.add(hips);
    const spine = make('Spine', 0, 0.4, 0);
    hips.add(spine);
    spine.add(make('Neck', 0, 0.15, 0));
    bones.get('Neck')!.add(make('Head', 0, 0.12, 0));
    for (const side of ['Left', 'Right'] as const) {
      const sign = side === 'Left' ? 1 : -1;
      const arm = make(`${side}Arm`, sign * 0.2, 0.1, 0);
      spine.add(arm);
      const fore = make(`${side}ForeArm`, 0, 0.25, 0);
      arm.add(fore);
      fore.add(make(`${side}Hand`, 0, 0.24, 0));
      const upLeg = make(`${side}UpLeg`, sign * 0.1, -0.05, 0);
      hips.add(upLeg);
      upLeg.add(make(`${side}Leg`, 0, -0.4, 0));
    }
    const tracks = [...bones.keys()].map(
      (name) =>
        new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, [0, 1], [
          0, 0, 0, 1, 0, 0, 0, 1,
        ]),
    );
    tracks.push(
      new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [0, 0.9, 0, 0, 0.9, 0]),
    );
    return { scene, animations: [new THREE.AnimationClip('Idle', 1, tracks)], bones };
  }

  function transforms(): Record<RagdollPartKey, Transform> {
    const keys: RagdollPartKey[] = [
      'torso', 'head', 'leftUpperArm', 'leftForearm', 'rightUpperArm',
      'rightForearm', 'leftThigh', 'leftCalf', 'rightThigh', 'rightCalf',
    ];
    const out = {} as Record<RagdollPartKey, Transform>;
    for (const key of keys) {
      out[key] = {
        position: { x: 0, y: 0.4, z: 0 },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
      };
    }
    return out;
  }

  it('palm on ring standing, releases in ragdoll, re-grips after recovery', () => {
    const { scene, animations } = fakeAraModel();
    const grip: GripAssignment = {
      kind: 'strap',
      id: 'strap:-0.90:-0.46:0',
      point: { x: -0.9, y: 1.71, z: -0.46 },
    };
    const visual = new AraVisual(
      'fake.glb',
      { x: -0.95, y: 0, z: -0.28 },
      0,
      () => {},
      { scene, animations },
      grip,
    );
    visual.updateStanding(1, 0, 0);
    const palm = visual.getPalmWorldPosition();
    expect(palm).not.toBeNull();
    expect(
      Math.hypot(palm!.x - grip.point.x, palm!.y - grip.point.y, palm!.z - grip.point.z),
    ).toBeLessThan(0.05);

    // Fall: grip released.
    visual.updateRagdoll(transforms(), transforms());
    expect(visual.getPalmWorldPosition()).toBeNull();

    // Recover then stand: palm back on the ring.
    for (let i = 0; i < 30; i++) visual.updateRecovering(2 + i * 0.016, 0, 0.1417);
    visual.updateStanding(3, 0, 0);
    const palm2 = visual.getPalmWorldPosition();
    expect(palm2).not.toBeNull();
    expect(
      Math.hypot(palm2!.x - grip.point.x, palm2!.y - grip.point.y, palm2!.z - grip.point.z),
    ).toBeLessThan(0.05);
    visual.dispose();
  });
});
