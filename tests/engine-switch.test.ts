import { describe, expect, it } from 'vitest';
import { PassengerManager } from '../src/passengers/PassengerManager';
import { createPhysicsWorld, type PhysicsWorld } from '../src/physics';
import { createMrtScene } from '../src/scene/MrtScene';
import type { PhysicsEngineType } from '../src/types';

// 回歸測試：扶手桿 static box half extent 0.03 小於 Jolt Box 預設
// convex radius 0.05，曾導致切換至 Jolt 時 WASM
// "memory access out of bounds"，且舊引擎已被銷毀而黑屏。
describe('engine switch with full carriage colliders', () => {
  it('rapier -> jolt -> rapier -> jolt', async () => {
    const scene = createMrtScene();

    const buildWorld = async (engine: PhysicsEngineType): Promise<PhysicsWorld> => {
      const world = await createPhysicsWorld(engine);
      for (const col of scene.staticColliders) {
        world.createStaticBox(col);
      }
      return world;
    };

    let world = await buildWorld('rapier');
    const pm = new PassengerManager(world);
    pm.spawnPassengers(18);

    const stepFrames = (frames: number) => {
      for (let i = 0; i < frames; i++) {
        pm.updatePreStep(1 / 60, 0);
        world.step(1 / 60);
        pm.updatePostStep(1 / 60);
      }
    };
    stepFrames(10);

    for (const next of ['jolt', 'rapier', 'jolt'] as const) {
      // 與 main.ts 相同順序：先建新引擎，成功後才清舊的。
      const nextWorld = await buildWorld(next);
      pm.clear();
      world.dispose();
      world = nextWorld;
      pm.setPhysicsWorld(world);
      pm.spawnPassengers(18);
      stepFrames(30);
      expect(world.engineType).toBe(next);
    }

    pm.clear();
    world.dispose();
  }, 60000);
});
