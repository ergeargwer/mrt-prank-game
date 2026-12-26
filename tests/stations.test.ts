import { describe, expect, it } from 'vitest';
import {
  BANNAN_STATIONS,
  MAX_EXCHANGE,
  MAX_ONBOARD,
  MIN_ONBOARD,
  mulberry32,
  planExchange,
  StationJourney,
} from '../src/game/Stations';
import { PassengerManager } from '../src/passengers/PassengerManager';
import { PASSENGER_POOL_SIZE, WIFE_POOL_ID } from '../src/passengers/AraPassenger';
import { createPhysicsWorld } from '../src/physics';

describe('bannan line stations', () => {
  it('has all 23 stations west to east with correct names', () => {
    expect(BANNAN_STATIONS).toHaveLength(23);
    expect(BANNAN_STATIONS.map((s) => s.name)).toEqual([
      '頂埔', '永寧', '土城', '海山', '亞東醫院', '府中', '板橋', '新埔',
      '江子翠', '龍山寺', '西門', '台北車站', '善導寺', '忠孝新生',
      '忠孝復興', '忠孝敦化', '國父紀念館', '市政府', '永春', '後山埤',
      '昆陽', '南港', '台北南港展覽館',
    ]);
    const crowd = new Map(BANNAN_STATIONS.map((s) => [s.name, s.crowd]));
    expect(crowd.get('台北車站')).toBeGreaterThan(crowd.get('昆陽')!);
    expect(crowd.get('板橋')).toBeGreaterThan(crowd.get('頂埔')!);
  });

  it('journey starts at 板橋 eastbound, levels up, reverses at termini', () => {
    const j = new StationJourney();
    expect(j.station.name).toBe('板橋');
    expect(j.nextStation.name).toBe('新埔');
    expect(j.level).toBe(1);
    j.arriveNext();
    expect(j.station.name).toBe('新埔');
    expect(j.level).toBe(2);
    // Ride to the east terminus and reverse.
    while ((j.station.name as string) !== '台北南港展覽館') j.arriveNext();
    expect(j.direction).toBe(-1);
    expect(j.nextStation.name).toBe('南港');
    // Ride back to the west terminus and reverse again.
    while ((j.station.name as string) !== '頂埔') j.arriveNext();
    expect(j.direction).toBe(1);
    expect(j.nextStation.name).toBe('永寧');
    expect(j.levelsCleared).toBeGreaterThan(30);
  });
});

describe('exchange planning', () => {
  it('rush hour: exchange up to 14, onboard stays 18..40, no repeats, wife stays', () => {
    const rng = mulberry32(20261226);
    let onboard = [WIFE_POOL_ID, ...Array.from({ length: 27 }, (_, i) => i + 10)];
    let recent: number[][] = [];
    const alightCounts = new Set<number>();
    const boardCounts = new Set<number>();
    for (let station = 0; station < 60; station++) {
      const plan = planExchange({
        stationIndex: station % BANNAN_STATIONS.length,
        onboardIds: onboard,
        poolSize: PASSENGER_POOL_SIZE,
        recentAlightedIds: recent.flat(),
        protectedId: WIFE_POOL_ID,
        rng,
      });
      expect(plan.alightIds.length).toBeLessThanOrEqual(MAX_EXCHANGE);
      expect(plan.boardIds.length).toBeLessThanOrEqual(MAX_EXCHANGE);
      expect(plan.onboardAfter).toBeGreaterThanOrEqual(MIN_ONBOARD);
      expect(plan.onboardAfter).toBeLessThanOrEqual(MAX_ONBOARD);
      expect(plan.alightIds).not.toContain(WIFE_POOL_ID);
      for (const id of plan.boardIds) {
        expect(onboard).not.toContain(id);
        expect(recent.flat()).not.toContain(id);
      }
      expect(new Set(plan.boardIds).size).toBe(plan.boardIds.length);
      alightCounts.add(plan.alightIds.length);
      boardCounts.add(plan.boardIds.length);
      onboard = onboard
        .filter((id) => !plan.alightIds.includes(id))
        .concat(plan.boardIds);
      expect(new Set(onboard).size).toBe(onboard.length);
      recent.push(plan.alightIds);
      if (recent.length > 3) recent.shift();
    }
    // Randomness: several distinct counts appear over 60 stations.
    expect(alightCounts.size).toBeGreaterThanOrEqual(4);
    expect(boardCounts.size).toBeGreaterThanOrEqual(4);
  });

  it('busy stations exchange more than quiet ones on average', () => {
    const avg = (stationIndex: number) => {
      const rng = mulberry32(7);
      let total = 0;
      for (let i = 0; i < 200; i++) {
        const plan = planExchange({
          stationIndex,
          onboardIds: Array.from({ length: 28 }, (_, k) => k),
          poolSize: PASSENGER_POOL_SIZE,
          recentAlightedIds: [],
          rng,
        });
        total += plan.alightIds.length + plan.boardIds.length;
      }
      return total / 200;
    };
    const taipeiMain = BANNAN_STATIONS.findIndex((s) => s.name === '台北車站');
    const kunyang = BANNAN_STATIONS.findIndex((s) => s.name === '昆陽');
    expect(avg(taipeiMain)).toBeGreaterThan(avg(kunyang) + 2);
  });
});

describe('passenger exchange walk', () => {
  it('boarders/alighters walk through doors and settle into slots', async () => {
    const world = await createPhysicsWorld('rapier');
    const pm = new PassengerManager(world);
    const rng = mulberry32(42);
    pm.spawnPassengers(20, rng);
    const before = pm.getOnboardPoolIds();
    expect(before).toContain(WIFE_POOL_ID);
    expect(new Set(before).size).toBe(20);

    const plan = planExchange({
      stationIndex: 11, // 台北車站, busy
      onboardIds: before,
      poolSize: PASSENGER_POOL_SIZE,
      recentAlightedIds: [],
      rideStations: pm.getRideStations(),
      protectedId: WIFE_POOL_ID,
      rng,
    });
    pm.beginExchange(plan, rng);
    expect(pm.isExchanging()).toBe(true);

    // Simulate the dwell at 20 fps until everyone settles (max 20 s).
    let seconds = 0;
    while (pm.isExchanging() && seconds < 20) {
      pm.updatePreStep(0.05, 0, 0);
      world.step(0.05);
      pm.updatePostStep(0.05);
      seconds += 0.05;
    }
    expect(pm.isExchanging()).toBe(false);
    expect(seconds).toBeLessThan(15);

    const after = pm.getOnboardPoolIds();
    expect(after).toHaveLength(plan.onboardAfter);
    for (const id of plan.alightIds) expect(after).not.toContain(id);
    for (const id of plan.boardIds) expect(after).toContain(id);
    expect(after).toContain(WIFE_POOL_ID);
    // Everyone settled standing/seated, nobody left walking.
    for (const info of pm.getGripInfo()) {
      expect(info.state).toBe('standing');
    }
    pm.clear();
    world.dispose();
  }, 30000);
});
