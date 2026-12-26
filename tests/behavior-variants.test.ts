import { describe, expect, it } from 'vitest';
import {
  BEHAVIOR_CATEGORY_COUNTS,
  BEHAVIOR_VARIANTS,
  availableVariants,
  destinationWeights,
  slotDestinationKind,
  unlockedBehaviorCount,
} from '../src/passengers/BehaviorVariants';
import { PASSENGER_SLOTS, PassengerManager } from '../src/passengers/PassengerManager';
import { mulberry32 } from '../src/game/Stations';
import { createPhysicsWorld } from '../src/physics';

describe('150 behaviour variants', () => {
  it('catalog has exactly 150 unique variants across 8 categories', () => {
    expect(BEHAVIOR_VARIANTS).toHaveLength(150);
    expect(new Set(BEHAVIOR_VARIANTS.map((v) => v.id)).size).toBe(150);
    expect(BEHAVIOR_CATEGORY_COUNTS).toEqual({
      boarding: 24,
      standing: 30,
      seated: 20,
      walking: 15,
      unstable: 20,
      getUp: 15,
      sheepish: 10,
      collision: 16,
    });
    for (const v of BEHAVIOR_VARIANTS) {
      expect(v.tempo).toBeGreaterThan(0.5);
      expect(v.amplitude).toBeGreaterThan(0.4);
      expect(v.unlockRank).toBeGreaterThanOrEqual(1);
      expect(v.unlockRank).toBeLessThanOrEqual(150);
    }
  });

  it('more kinds unlock as onboard count grows', () => {
    expect(unlockedBehaviorCount(18)).toBe(30);
    expect(unlockedBehaviorCount(28)).toBe(85);
    expect(unlockedBehaviorCount(36)).toBe(128);
    expect(unlockedBehaviorCount(40)).toBe(150);
    // Every category is represented even in a quiet car.
    for (const cat of Object.keys(BEHAVIOR_CATEGORY_COUNTS) as Array<keyof typeof BEHAVIOR_CATEGORY_COUNTS>) {
      expect(availableVariants(cat, 18).length).toBeGreaterThan(0);
      expect(availableVariants(cat, 40)).toHaveLength(BEHAVIOR_CATEGORY_COUNTS[cat]);
    }
  });

  it('destination preferences differ by passenger type', () => {
    const elder = destinationWeights({ ageYears: 78, label: '年長女', canSit: true });
    const student = destinationWeights({ ageYears: 16, label: '高中女生', canSit: true });
    const office = destinationWeights({ ageYears: 34, label: '上班族男', canSit: true });
    expect(elder.seated).toBeGreaterThan(student.seated * 5);
    expect(student.door).toBeGreaterThan(elder.door * 5);
    expect(office.strap).toBeGreaterThan(office.door);
    const noSit = destinationWeights({ ageYears: 30, label: '觀光客男', canSit: false });
    expect(noSit.seated).toBeLessThan(0.1);
  });

  it('slots classify into seated/door/strap/pole/wall/aisle', () => {
    const kinds = new Set(PASSENGER_SLOTS.map((s) => slotDestinationKind(s)));
    expect(kinds.has('seated')).toBe(true);
    expect(kinds.has('door')).toBe(true);
    expect(kinds.has('strap')).toBe(true);
    expect(kinds.has('aisle')).toBe(true);
    expect(kinds.has('wall')).toBe(true);
  });

  it('rush-hour spawn shows destination mix and many active kinds', async () => {
    const world = await createPhysicsWorld('rapier');
    const pm = new PassengerManager(world);
    pm.spawnPassengers(40, mulberry32(42));
    const stats = pm.getBehaviorStats();
    expect(stats.onboard).toBe(40);
    expect(stats.unlockedVariants).toBe(150);
    expect(stats.activeVariantKinds).toBeGreaterThan(60);
    expect(stats.destinations.seated).toBeGreaterThan(0);
    expect(stats.destinations.door ?? 0).toBeGreaterThan(0);
    expect(
      (stats.destinations.strap ?? 0) + (stats.destinations.pole ?? 0),
    ).toBeGreaterThan(5);
    // Near-miss force triggers unstable reactions without mass falls.
    pm.applyTrainInertialEvent(0.42, 1, 1.2);
    const after = pm.getBehaviorStats();
    expect(after.triggeredVariantKinds).toBeGreaterThan(stats.triggeredVariantKinds);
    pm.clear();
    world.dispose();
  }, 30000);
});
