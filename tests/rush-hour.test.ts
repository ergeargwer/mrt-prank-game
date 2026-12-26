import { describe, expect, it } from 'vitest';
import {
  BANNAN_STATIONS,
  MAX_ONBOARD,
  mulberry32,
  planExchange,
  targetOnboardForCrowd,
} from '../src/game/Stations';
import {
  findRecoverySpot,
  PASSENGER_SLOTS,
  PassengerManager,
} from '../src/passengers/PassengerManager';
import { PASSENGER_POOL_SIZE, WIFE_POOL_ID } from '../src/passengers/AraPassenger';
import {
  APOLOGY_LINES,
  pickCollisionLines,
  SoundEngine,
  VICTIM_LINES,
} from '../src/audio/SoundEngine';
import { createPhysicsWorld } from '../src/physics';

describe('rush-hour crowd simulation', () => {
  it('has 40 slots; peak stations target 36-40, quiet termini ~20', () => {
    expect(PASSENGER_SLOTS).toHaveLength(40);
    expect(targetOnboardForCrowd(1.0)).toBeGreaterThanOrEqual(36);
    expect(targetOnboardForCrowd(1.0)).toBeLessThanOrEqual(MAX_ONBOARD);
    expect(targetOnboardForCrowd(0.25)).toBeLessThanOrEqual(26);
    expect(targetOnboardForCrowd(1.0, 24)).toBe(24); // ?max= cap
  });

  it('pool has 150 people including the wife', () => {
    expect(PASSENGER_POOL_SIZE).toBe(150);
  });

  it('peak station boarding fills the car toward 36+', () => {
    const taipeiMain = BANNAN_STATIONS.findIndex((s) => s.name === '台北車站');
    let reached = 0;
    for (let trial = 0; trial < 30; trial++) {
      const plan = planExchange({
        stationIndex: taipeiMain,
        onboardIds: [WIFE_POOL_ID, ...Array.from({ length: 23 }, (_, i) => i + 10)],
        poolSize: PASSENGER_POOL_SIZE,
        recentAlightedIds: [],
        protectedId: WIFE_POOL_ID,
        rng: mulberry32(trial * 97 + 5),
      });
      if (plan.onboardAfter >= 34) reached++;
      expect(plan.onboardAfter).toBeLessThanOrEqual(40);
    }
    expect(reached).toBeGreaterThan(15);
  });
});

describe('fall recovery: grab nearest handhold, do not return', () => {
  it('finds a grip near the landing spot', () => {
    const spot = findRecoverySpot({ x: 1.2, y: 0.4, z: 0.3 }, []);
    expect(spot.grip).not.toBeNull();
    expect(spot.pose).toBe('grab');
    expect(Math.abs(spot.pos.x - 1.2)).toBeLessThan(0.8);
  });

  it('braces against seat back when all handholds reserved', () => {
    // Reserve every strap/pole near x=0 by assigning many grips there.
    const reserved = [];
    for (let i = 0; i < 30; i++) {
      const s = findRecoverySpot(
        { x: (i % 7) - 3, y: 0, z: i % 2 ? 0.4 : -0.4 },
        reserved,
      );
      if (s.grip) reserved.push(s.grip);
    }
    const spot = findRecoverySpot({ x: 0, y: 0, z: 0.1 }, reserved);
    // Either a farther grip or seat-back brace; never the old slot logic.
    expect(Math.abs(spot.pos.z)).toBeGreaterThan(0.3);
  });

  it('knocked passenger recovers sheepish at a new spot with a grip', async () => {
    const world = await createPhysicsWorld('rapier');
    world.createStaticBox({
      center: { x: 0, y: -0.15, z: 0 },
      halfExtents: { x: 7, y: 0.15, z: 2.2 },
    });
    const pm = new PassengerManager(world);
    pm.spawnPassengers(28, mulberry32(11));
    const before = new Map(
      pm.getGripInfo().map((g) => [g.poolId, g]),
    );
    expect(before.size).toBe(28);
    pm.applyTrainInertialEvent(1.7, 1, 4.2);
    let sawSheepish = false;
    let collisionEvents = 0;
    for (let i = 0; i < 60 * 26; i++) {
      pm.updatePreStep(1 / 60, 0);
      world.step(1 / 60);
      const out = pm.updatePostStep(1 / 60);
      collisionEvents += out.collisionEvents.length;
      if (pm.getGripInfo().some((g) => g.state === 'sheepish')) sawSheepish = true;
    }
    expect(sawSheepish).toBe(true);
    const after = pm.getGripInfo();
    const standing = after.filter((g) => g.state === 'standing');
    // Most passengers are seated now (>70%) and harder to knock
    // down; the rest recover to standing.
    expect(standing.length).toBeGreaterThan(14);
    // Recovered passengers grip a handhold (most of them).
    expect(standing.filter((g) => g.grip).length).toBeGreaterThan(5);
    void collisionEvents;
  }, 30000);
});

describe('collision voices', () => {
  it('lines include apology and Taiwanese scolding', () => {
    expect(APOLOGY_LINES.some((l) => l.includes('對不起'))).toBe(true);
    expect(VICTIM_LINES.some((l) => l.includes('你撞到我了'))).toBe(true);
    expect(VICTIM_LINES.some((l) => l.includes('要死了'))).toBe(true);
    const lines = pickCollisionLines(mulberry32(3));
    expect(APOLOGY_LINES).toContain(lines.apology);
    expect(VICTIM_LINES).toContain(lines.victim);
  });

  it('collisionVoices is safe without speechSynthesis (node)', () => {
    const engine = new SoundEngine();
    expect(engine.collisionVoices()).toBeNull();
  });
});
