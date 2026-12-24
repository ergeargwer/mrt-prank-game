import { describe, it } from 'vitest';
import { PassengerRig, randomAppearance } from '../src/passengers/PassengerRig';
import { createPhysicsWorld } from '../src/physics';

// P0 引擎壓測：20 人同時 ragdoll（超過遊戲分級上限 16，測引擎原始上限），600 步。
describe('engine stress benchmark', () => {
  it.each(['rapier', 'jolt'] as const)('%s: 20 ragdolls x 600 steps', async (engine) => {
    const world = await createPhysicsWorld(engine);
    world.createStaticBox({ center: { x: 0, y: -0.15, z: 0 }, halfExtents: { x: 8, y: 0.15, z: 2 } });
    world.createStaticBox({ center: { x: -8, y: 1.5, z: 0 }, halfExtents: { x: 0.15, y: 1.5, z: 2 } });
    world.createStaticBox({ center: { x: 8, y: 1.5, z: 0 }, halfExtents: { x: 0.15, y: 1.5, z: 2 } });
    const rigs: PassengerRig[] = [];
    const handles = [];
    for (let i = 0; i < 20; i++) {
      const appearance = randomAppearance(i + 1);
      const rig = new PassengerRig({ x: -5 + i * 0.52, y: 0, z: (i % 2) * 0.6 - 0.3 }, i, 'phone', appearance);
      rigs.push(rig);
      const h = world.createPassengerRagdoll(i, appearance.massKg, rig.partSpecs, rig.jointSpecs);
      world.setPassengerMode(h, true, rig.getBoneWorldTransforms());
      handles.push(h);
    }
    for (const h of handles) world.applyInertialImpulse(h, { x: 9, y: 1.2, z: 0 });
    const times: number[] = [];
    for (let s = 0; s < 600; s++) {
      if (s === 300) for (const h of handles) world.applyInertialImpulse(h, { x: -9, y: 1.2, z: 0 });
      const t0 = performance.now();
      world.step(1 / 60);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    console.log(`BENCH ${engine}: avg=${avg.toFixed(3)}ms p50=${times[300].toFixed(3)}ms p95=${times[570].toFixed(3)}ms max=${times[599].toFixed(3)}ms`);
    rigs.forEach((r) => r.dispose());
    world.dispose();
  }, 60000);
});
