import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  GNM_PASSENGER_COUNT,
  PassengerRig,
  randomAppearance,
} from '../src/passengers/PassengerRig';

describe('GNM passengers', () => {
  it('builds 3 GNM rigs with 10 mesh parts and finite geometry', () => {
    expect(GNM_PASSENGER_COUNT).toBe(3);
    for (let i = 0; i < GNM_PASSENGER_COUNT; i++) {
      const appearance = randomAppearance(i);
      appearance.heightScale = 1;
      appearance.widthScale = 1;
      const rig = new PassengerRig({ x: 0, y: 0, z: 0 }, 0, 'idle', appearance, i);

      const keys = Object.keys(rig.partMeshes);
      expect(keys).toHaveLength(10);
      let totalTris = 0;
      for (const key of keys as (keyof typeof rig.partMeshes)[]) {
        const group = rig.partMeshes[key];
        const mesh = group.children.find(
          (c): c is THREE.Mesh => c instanceof THREE.Mesh,
        );
        expect(mesh, `part ${key} has a mesh`).toBeDefined();
        const geo = mesh!.geometry;
        const pos = geo.getAttribute('position');
        expect(pos.count).toBeGreaterThan(50);
        expect(geo.getAttribute('color')).toBeDefined();
        expect(geo.getIndex()).not.toBeNull();
        totalTris += geo.getIndex()!.count / 3;
        for (let v = 0; v < pos.count; v++) {
          expect(Number.isFinite(pos.getX(v))).toBe(true);
          expect(Number.isFinite(pos.getY(v))).toBe(true);
          expect(Number.isFinite(pos.getZ(v))).toBe(true);
        }
      }
      // Decimated GNM body: ~7.5k triangles per person
      expect(totalTris).toBeGreaterThan(6000);
      expect(totalTris).toBeLessThan(9000);
      // Physics specs unchanged: 10 capsule/sphere parts, 9 joints
      expect(rig.partSpecs).toHaveLength(10);
      expect(rig.jointSpecs).toHaveLength(9);
      rig.dispose();
    }
  });

  it('standing transforms place GNM feet near the floor', () => {
    const appearance = randomAppearance(0);
    appearance.heightScale = 1;
    appearance.widthScale = 1;
    const rig = new PassengerRig({ x: 0, y: 0, z: 0 }, 0, 'idle', appearance, 0);
    rig.applyStandingAnimation(0, 0);
    const transforms = rig.getBoneWorldTransforms();
    rig.syncVisualsToTransforms(transforms);
    const box = new THREE.Box3().setFromObject(rig.visualGroup);
    expect(box.min.y).toBeGreaterThan(-0.15);
    expect(box.min.y).toBeLessThan(0.2);
    expect(box.max.y).toBeGreaterThan(1.2);
    expect(box.max.y).toBeLessThan(1.8);
    rig.dispose();
  });
});
