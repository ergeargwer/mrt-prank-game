import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AraVisual } from '../src/passengers/AraPassenger';
import type { RagdollPartKey, Transform } from '../src/types';

const BONE_NAMES = [
  'Hips', 'Spine', 'Neck', 'Head',
  'LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm',
  'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg',
];

function fakeModel() {
  const scene = new THREE.Group();
  const bones = new Map<string, THREE.Bone>();
  for (const name of BONE_NAMES) {
    const bone = new THREE.Bone();
    bone.name = name;
    bones.set(name, bone);
  }
  const hips = bones.get('Hips')!;
  hips.position.set(0, 0.95, 0);
  scene.add(hips);
  hips.add(bones.get('Spine')!);
  bones.get('Spine')!.add(bones.get('Neck')!);
  bones.get('Neck')!.add(bones.get('Head')!);
  for (const side of ['Left', 'Right'] as const) {
    bones.get('Spine')!.add(bones.get(`${side}Arm`)!);
    bones.get(`${side}Arm`)!.add(bones.get(`${side}ForeArm`)!);
    hips.add(bones.get(`${side}UpLeg`)!);
    bones.get(`${side}UpLeg`)!.add(bones.get(`${side}Leg`)!);
  }
  // Constant Idle tracks, like the Ara legs/feet in the shipped GLBs.
  // THREE's PropertyMixer skips writing unchanged accumulated values,
  // so it never restores these bones after external ragdoll drive.
  const idleEuler = new THREE.Euler(0.08, 0.02, -0.05);
  const idleQuat = new THREE.Quaternion().setFromEuler(idleEuler);
  const tracks = BONE_NAMES.map(
    (name) =>
      new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, [0, 1], [
        ...idleQuat.toArray(),
        ...idleQuat.toArray(),
      ]),
  );
  tracks.push(
    new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [0, 0.95, 0, 0, 0.95, 0]),
  );
  const clip = new THREE.AnimationClip('Idle', 1, tracks);
  return { scene, animations: [clip], bones, idleQuat };
}

function transforms(rot: THREE.Quaternion): Record<RagdollPartKey, Transform> {
  const keys: RagdollPartKey[] = [
    'torso', 'head', 'leftUpperArm', 'leftForearm', 'rightUpperArm',
    'rightForearm', 'leftThigh', 'leftCalf', 'rightThigh', 'rightCalf',
  ];
  const out = {} as Record<RagdollPartKey, Transform>;
  for (const key of keys) {
    out[key] = {
      position: { x: 0, y: key === 'torso' ? 0.4 : 0.2, z: 0 },
      rotation: { x: rot.x, y: rot.y, z: rot.z, w: rot.w },
    };
  }
  return out;
}

describe('ara recovery', () => {
  it('limbs return to Idle after ragdoll + recovery, repeatedly', () => {
    const { scene, animations, bones, idleQuat } = fakeModel();
    const visual = new AraVisual('fake.glb', { x: 0, y: 0, z: 0 }, 0, () => {}, {
      scene,
      animations,
    });
    expect(visual.ready).toBe(true);

    const standing = transforms(new THREE.Quaternion());
    // Per-segment rotations differ (limbs flail), unlike a rigid fall.
    const fallen = transforms(new THREE.Quaternion());
    const flail: Record<string, [number, number, number]> = {
      torso: [1.4, 0.5, -0.8],
      head: [0.6, -0.9, 0.4],
      leftUpperArm: [-1.8, 0.3, 1.2],
      leftForearm: [2.2, -0.6, 0.1],
      rightUpperArm: [0.9, 1.4, -1.6],
      rightForearm: [-0.7, 2.0, 0.8],
      leftThigh: [1.1, -0.4, 0.9],
      leftCalf: [-1.5, 0.8, -0.3],
      rightThigh: [0.4, 1.1, -1.3],
      rightCalf: [1.9, -1.2, 0.6],
    };
    for (const [key, e] of Object.entries(flail)) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...e));
      fallen[key as RagdollPartKey].rotation = { x: q.x, y: q.y, z: q.z, w: q.w };
    }

    for (let cycle = 0; cycle < 3; cycle++) {
      visual.updateStanding(cycle * 10, 0);
      visual.updateStanding(cycle * 10 + 0.016, 0);
      // Knockdown: ragdoll drive overwrites mapped bones.
      for (let i = 0; i < 10; i++) visual.updateRagdoll(fallen, standing);
      const scrambled = bones.get('LeftUpLeg')!.quaternion.angleTo(idleQuat);
      expect(scrambled).toBeGreaterThan(0.3);
      // Recovery blend (alpha as in PassengerManager at 60 fps).
      for (let i = 0; i < 30; i++) {
        visual.updateRecovering(cycle * 10 + 1 + i * 0.016, 0, 0.1417);
      }
      visual.updateStanding(cycle * 10 + 2, 0);
      visual.updateStanding(cycle * 10 + 2.016, 0);
      for (const name of BONE_NAMES) {
        const angle = bones.get(name)!.quaternion.angleTo(idleQuat);
        expect(angle, `${name} cycle ${cycle}`).toBeLessThan(0.01);
      }
      expect(bones.get('Hips')!.position.y).toBeCloseTo(0.95, 3);
    }
    visual.dispose();
  });
});
