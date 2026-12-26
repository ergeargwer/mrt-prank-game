import { describe, expect, it } from 'vitest';
import { generatePassengerLayout } from '../src/passengers/PassengerManager';
import { PassengerRig, randomAppearance } from '../src/passengers/PassengerRig';
import { ARA_PASSENGERS } from '../src/passengers/AraPassenger';

describe('seated passengers', () => {
  it('layout keeps totals, >70% seated at every density (12/16, 15/20, 18/24, 32/40)', () => {
    const araIndices = new Set(ARA_PASSENGERS.map((p) => p.index));
    for (const [count, seatedCount] of [[16, 12], [20, 15], [24, 18], [32, 24], [40, 32]] as const) {
      const layout = generatePassengerLayout(count);
      expect(layout).toHaveLength(count);
      const seated = layout
        .map((slot, idx) => ({ slot, idx }))
        .filter(({ slot }) => slot.pose === 'seated');
      expect(seated).toHaveLength(seatedCount);
      expect(seatedCount / count).toBeGreaterThan(0.7);
      for (const { slot, idx } of seated) {
        expect(araIndices.has(idx)).toBe(true); // seated Ara procedural pose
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

import * as THREE from 'three';
import { AraVisual } from '../src/passengers/AraPassenger';

describe('ara seated pose overlay', () => {
  it('hips on bench, thighs forward, calves down to floor', () => {
    const scene = new THREE.Group();
    const bones = new Map<string, THREE.Bone>();
    const mk = (name: string, parent: THREE.Object3D, pos: [number, number, number], rotX = 0) => {
      const b = new THREE.Bone();
      b.name = name;
      b.position.set(...pos);
      b.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), rotX);
      parent.add(b);
      bones.set(name, b);
      return b;
    };
    const hips = mk('Hips', scene, [0, 0.95, 0]);
    const spine = mk('Spine', hips, [0, 0.1, 0]);
    const spine1 = mk('Spine1', spine, [0, 0.1, 0]);
    const neck = mk('Neck', spine1, [0, 0.3, 0]);
    mk('Head', neck, [0, 0.1, 0]);
    for (const side of ['Left', 'Right'] as const) {
      const sx = side === 'Left' ? 1 : -1;
      // Arms point down in Idle: bone +Y rotated to world -Y.
      const arm = mk(`${side}Arm`, spine1, [sx * 0.2, 0.25, 0], Math.PI);
      mk(`${side}ForeArm`, arm, [0, 0.25, 0]);
      mk(`${side}Hand`, bones.get(`${side}ForeArm`)!, [0, 0.24, 0]);
      const upLeg = mk(`${side}UpLeg`, hips, [sx * 0.1, -0.02, 0], Math.PI);
      const leg = mk(`${side}Leg`, upLeg, [0, 0.41, 0]);
      mk(`${side}Foot`, leg, [0, 0.42, 0]);
    }
    const tracks = [...bones.values()].map(
      (b) =>
        new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, [0, 1], [
          ...b.quaternion.toArray(),
          ...b.quaternion.toArray(),
        ]),
    );
    tracks.push(
      new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [0, 0.95, 0, 0, 0.95, 0]),
    );
    const clip = new THREE.AnimationClip('Idle', 1, tracks);
    const visual = new AraVisual(
      'fake.glb',
      { x: -1.9, y: 0.01, z: -1.24 },
      0,
      () => {},
      { scene, animations: [clip] },
      null,
      null,
      'seated',
      1, // lap variant
    );
    for (let i = 0; i < 30; i++) visual.updateStanding(1 + i * 0.016, 0);
    visual.group.updateMatrixWorld(true);
    const wp = (name: string) => bones.get(name)!.getWorldPosition(new THREE.Vector3());
    expect(wp('Hips').y).toBeCloseTo(0.51, 1);
    // Knees forward of hips (facing +z), roughly at bench height.
    expect(wp('LeftLeg').z).toBeGreaterThan(wp('Hips').z + 0.3);
    expect(wp('LeftLeg').y).toBeGreaterThan(0.35);
    expect(wp('LeftLeg').y).toBeLessThan(0.65);
    // Feet below knees near the floor.
    expect(wp('LeftFoot').y).toBeLessThan(0.2);
    expect(Math.abs(wp('LeftFoot').z - wp('LeftLeg').z)).toBeLessThan(0.15);
    expect(wp('Head').y).toBeGreaterThan(1.0);
    visual.dispose();
  });
});
