import type { PhysicsEngineType } from '../types';
import type { PhysicsWorld } from './PhysicsWorld';

export type { PhysicsWorld, RagdollHandle } from './PhysicsWorld';

export async function createPhysicsWorld(
  engine: PhysicsEngineType,
): Promise<PhysicsWorld> {
  let world: PhysicsWorld;
  if (engine === 'jolt') {
    const { JoltPhysicsWorld } = await import('./JoltPhysicsWorld');
    world = new JoltPhysicsWorld();
  } else {
    const { RapierPhysicsWorld } = await import('./RapierPhysicsWorld');
    world = new RapierPhysicsWorld();
  }
  await world.init();
  return world;
}

export function parseEngineFromUrl(search: string = window.location.search): PhysicsEngineType {
  const params = new URLSearchParams(search);
  const raw = params.get('engine')?.toLowerCase();
  return raw === 'jolt' ? 'jolt' : 'rapier';
}
