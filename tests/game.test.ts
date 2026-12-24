import { describe, expect, it } from 'vitest';
import { GameLogic, ACTION_COOLDOWNS, INITIAL_SPEED_KMH } from '../src/game/GameLogic';
import { generatePassengerLayout, MAX_DYNAMIC_RAGDOLLS } from '../src/passengers/PassengerManager';
import { PassengerRig, randomAppearance } from '../src/passengers/PassengerRig';
import { createPhysicsWorld, parseEngineFromUrl } from '../src/physics';

function makeRigRagdoll(x = 0) {
  const appearance = randomAppearance(1);
  const rig = new PassengerRig({ x, y: 0, z: 0 }, 0, 'phone', appearance);
  const transforms = rig.getBoneWorldTransforms();
  return {
    mass: appearance.massKg,
    parts: rig.partSpecs,
    joints: rig.jointSpecs,
    transforms,
    dispose: () => rig.dispose(),
  };
}

describe('parseEngineFromUrl', () => {
  it('defaults to rapier and switches to jolt when requested', () => {
    expect(parseEngineFromUrl('')).toBe('rapier');
    expect(parseEngineFromUrl('?engine=rapier')).toBe('rapier');
    expect(parseEngineFromUrl('?engine=jolt')).toBe('jolt');
    expect(parseEngineFromUrl('?foo=1&engine=JOLT')).toBe('jolt');
  });
});

describe('GameLogic', () => {
  it('enforces cooldowns and applies opposite inertial directions', () => {
    const game = new GameLogic('rapier', 18);
    expect(game.speedKmh).toBe(INITIAL_SPEED_KMH);

    const accel = game.triggerAction('accelerate');
    expect(accel.accepted).toBe(true);
    expect(accel.directionX).toBe(-1);
    expect(game.cooldowns.accelerate).toBe(ACTION_COOLDOWNS.accelerate);
    expect(game.triggerAction('accelerate').accepted).toBe(false);

    const emerg = game.triggerAction('emergency');
    expect(emerg.accepted).toBe(true);
    expect(emerg.directionX).toBe(1);
    expect(emerg.impulsePerKg).toBeGreaterThan(accel.impulsePerKg);
    expect(game.cooldowns.emergency).toBe(ACTION_COOLDOWNS.emergency);
  });

  it('accumulates rage, decays slowly, and triggers game over at 100%', () => {
    const game = new GameLogic('rapier', 18);
    game.recordKnockdowns(4, 2, 1);
    expect(game.rage).toBeGreaterThan(0);
    expect(game.totalKnockdowns).toBe(6);
    expect(game.maxChain).toBe(1);

    // Decay when nobody is down
    const beforeDecay = game.rage;
    game.stepTimers(1.0, 0);
    expect(game.rage).toBeLessThan(beforeDecay);

    // Overload rage
    game.stepTimers(20, 12);
    expect(game.rage).toBe(100);
    expect(game.isGameOver).toBe(true);

    game.reset();
    expect(game.isGameOver).toBe(false);
    expect(game.rage).toBe(0);
    expect(game.score).toBe(0);
  });
});

describe('Passenger layout & stress cap', () => {
  it('generates exact 12, 18, and 24 passenger layouts within aisle bounds', () => {
    expect(MAX_DYNAMIC_RAGDOLLS).toBe(16);
    for (const count of [12, 18, 24] as const) {
      const slots = generatePassengerLayout(count);
      expect(slots).toHaveLength(count);
      for (const s of slots) {
        expect(Math.abs(s.x)).toBeLessThanOrEqual(5.5);
        expect(Math.abs(s.z)).toBeLessThanOrEqual(0.75);
      }
    }
  });
});

describe('PhysicsWorld dual-engine smoke tests', () => {
  it('initializes Rapier, steps ragdoll, and responds to inertial impulse', async () => {
    const world = await createPhysicsWorld('rapier');
    world.createStaticBox({
      center: { x: 0, y: -0.15, z: 0 },
      halfExtents: { x: 6, y: 0.15, z: 2 },
    });
    const rag = makeRigRagdoll(0);
    const handle = world.createPassengerRagdoll(0, rag.mass, rag.parts, rag.joints);
    world.setPassengerMode(handle, true, rag.transforms);
    world.applyInertialImpulse(handle, { x: 8, y: 1.5, z: 0 });

    let stepMs = 0;
    for (let i = 0; i < 15; i++) {
      stepMs = world.step(1 / 60);
    }
    const after = world.getPartTransform(handle, 'torso');
    expect(stepMs).toBeGreaterThanOrEqual(0);
    expect(after.position.x).toBeGreaterThan(0.2);
    rag.dispose();
    world.dispose();
  });

  it('initializes Jolt, steps ragdoll, and responds to inertial impulse', async () => {
    const world = await createPhysicsWorld('jolt');
    world.createStaticBox({
      center: { x: 0, y: -0.15, z: 0 },
      halfExtents: { x: 6, y: 0.15, z: 2 },
    });
    const rag = makeRigRagdoll(0);
    const handle = world.createPassengerRagdoll(0, rag.mass, rag.parts, rag.joints);
    world.setPassengerMode(handle, true, rag.transforms);
    world.applyInertialImpulse(handle, { x: 8, y: 1.5, z: 0 });

    let stepMs = 0;
    for (let i = 0; i < 15; i++) {
      stepMs = world.step(1 / 60);
    }
    const after = world.getPartTransform(handle, 'torso');
    expect(stepMs).toBeGreaterThanOrEqual(0);
    expect(after.position.x).toBeGreaterThan(0.2);
    rag.dispose();
    world.dispose();
  });

  it.each(['rapier', 'jolt'] as const)(
    'detects dynamic-to-standing chain collisions in %s',
    async (engine) => {
      const world = await createPhysicsWorld(engine);
      world.createStaticBox({
        center: { x: 0, y: -0.15, z: 0 },
        halfExtents: { x: 6, y: 0.15, z: 2 },
      });
      const striker = makeRigRagdoll(0);
      const victim = makeRigRagdoll(0.55);
      const hStriker = world.createPassengerRagdoll(0, striker.mass, striker.parts, striker.joints);
      world.createPassengerRagdoll(1, victim.mass, victim.parts, victim.joints);

      world.setPassengerMode(hStriker, true, striker.transforms);
      world.applyInertialImpulse(hStriker, { x: 10, y: 0.5, z: 0 });

      let chainHits = 0;
      for (let i = 0; i < 20; i++) {
        world.step(1 / 60);
        const events = world.drainChainContacts();
        chainHits += events.filter(
          (e) => e.dynamicPassengerId === 0 && e.standingPassengerId === 1,
        ).length;
      }

      expect(chainHits).toBeGreaterThan(0);
      striker.dispose();
      victim.dispose();
      world.dispose();
    },
  );
});
