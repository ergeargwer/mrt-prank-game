/**
 * 板南線 (Taipei MRT Bannan / Blue line) station journey: one station
 * passed = one level cleared. The train starts at 板橋 heading east
 * (toward 台北南港展覽館), reverses direction at each terminus, and
 * keeps counting levels. Score / rage accumulate across stations.
 */

export interface StationInfo {
  /** Traditional Chinese station name. */
  name: string;
  /** 0..1 how busy the station is; drives boarding/alighting volume. */
  crowd: number;
}

/** West → east, all 23 Bannan line stations. */
export const BANNAN_STATIONS: StationInfo[] = [
  { name: '頂埔', crowd: 0.25 },
  { name: '永寧', crowd: 0.35 },
  { name: '土城', crowd: 0.45 },
  { name: '海山', crowd: 0.4 },
  { name: '亞東醫院', crowd: 0.55 },
  { name: '府中', crowd: 0.6 },
  { name: '板橋', crowd: 0.95 },
  { name: '新埔', crowd: 0.65 },
  { name: '江子翠', crowd: 0.6 },
  { name: '龍山寺', crowd: 0.75 },
  { name: '西門', crowd: 1.0 },
  { name: '台北車站', crowd: 1.0 },
  { name: '善導寺', crowd: 0.65 },
  { name: '忠孝新生', crowd: 0.8 },
  { name: '忠孝復興', crowd: 0.95 },
  { name: '忠孝敦化', crowd: 0.85 },
  { name: '國父紀念館', crowd: 0.7 },
  { name: '市政府', crowd: 0.85 },
  { name: '永春', crowd: 0.55 },
  { name: '後山埤', crowd: 0.5 },
  { name: '昆陽', crowd: 0.35 },
  { name: '南港', crowd: 0.75 },
  { name: '台北南港展覽館', crowd: 0.7 },
];

/** Start at 板橋 (busy interchange) heading east. */
export const START_STATION_INDEX = 6;

export const MIN_ONBOARD = 16;
export const MAX_ONBOARD = 24;
export const MAX_EXCHANGE = 8;

export type JourneyPhase =
  | 'running' // between stations, prank buttons live
  | 'arriving' // decelerating into the next station
  | 'doorsOpening'
  | 'dwelling' // doors open, passengers boarding/alighting
  | 'doorsClosing'
  | 'departing'; // accelerating away, level +1

export interface ExchangePlan {
  stationIndex: number;
  /** Pool ids leaving the train at this station. */
  alightIds: number[];
  /** Pool ids boarding at this station (not onboard, not recently alighted). */
  boardIds: number[];
  onboardBefore: number;
  onboardAfter: number;
}

/** Deterministic-friendly RNG type so tests can seed the exchange. */
export type Rng = () => number;

/** Small seeded PRNG (mulberry32) for tests / reproducible runs. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], rng: Rng): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const clampInt = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, Math.round(v)));

/**
 * Plan one station's passenger exchange.
 *
 * Counts are random 0..8 each way, weighted by station crowd level
 * (台北車站/西門/板橋 busy, 頂埔/昆陽 quiet), then clamped so the car
 * stays within 16..24 onboard. Boarding ids are drawn from the pool
 * excluding everyone onboard and anyone who alighted within the last
 * few stations, so consecutive stations rarely repeat a face.
 * `protectedId` (the wife) never alights.
 */
export function planExchange(args: {
  stationIndex: number;
  onboardIds: number[];
  poolSize: number;
  /** Pool ids that alighted recently (cooldown), most recent last. */
  recentAlightedIds: number[];
  /** Stations ridden per onboard pool id; longer rides alight first. */
  rideStations?: Map<number, number>;
  protectedId?: number;
  rng?: Rng;
}): ExchangePlan {
  const rng = args.rng ?? Math.random;
  const station = BANNAN_STATIONS[args.stationIndex];
  const onboard = args.onboardIds.length;

  // Busy stations exchange more people; quiet ones may exchange none.
  const volume = () =>
    clampInt(1.5 + station.crowd * 6 + rng() * 3.5 - 1, 0, MAX_EXCHANGE);
  let alightCount = volume();
  let boardCount = volume();

  // Keep the car 16..24: boarding limited by free slots after alighting,
  // alighting limited so boarding can refill to at least MIN_ONBOARD.
  alightCount = Math.min(alightCount, onboard - 4, MAX_EXCHANGE);
  const freeAfterAlight = MAX_ONBOARD - (onboard - alightCount);
  boardCount = Math.min(boardCount, freeAfterAlight, MAX_EXCHANGE);
  if (onboard - alightCount + boardCount < MIN_ONBOARD) {
    boardCount = Math.min(
      MAX_EXCHANGE,
      freeAfterAlight,
      MIN_ONBOARD - (onboard - alightCount),
    );
  }
  if (onboard - alightCount + boardCount < MIN_ONBOARD) {
    alightCount = Math.max(0, onboard + boardCount - MIN_ONBOARD);
  }
  alightCount = clampInt(alightCount, 0, MAX_EXCHANGE);
  boardCount = clampInt(boardCount, 0, MAX_EXCHANGE);

  // Alighting: weighted toward passengers who have ridden longest,
  // with randomness so the same faces do not always leave first.
  const ride = args.rideStations ?? new Map<number, number>();
  const alightCandidates = args.onboardIds
    .filter((id) => id !== args.protectedId)
    .map((id) => ({ id, score: (ride.get(id) ?? 0) * 0.7 + rng() * 3 }))
    .sort((a, b) => b.score - a.score);
  const alightIds = alightCandidates.slice(0, alightCount).map((c) => c.id);

  // Boarding: anyone in the pool who is not onboard, not just alighted.
  const excluded = new Set<number>([
    ...args.onboardIds,
    ...args.recentAlightedIds,
  ]);
  const boardCandidates: number[] = [];
  for (let id = 0; id < args.poolSize; id++) {
    if (!excluded.has(id)) boardCandidates.push(id);
  }
  const boardIds = shuffled(boardCandidates, rng).slice(0, boardCount);

  return {
    stationIndex: args.stationIndex,
    alightIds,
    boardIds,
    onboardBefore: onboard,
    onboardAfter: onboard - alightIds.length + boardIds.length,
  };
}

/**
 * Journey state: current station, direction, level. The train ping-pongs
 * between 頂埔 and 台北南港展覽館; every arrival clears one level.
 */
export class StationJourney {
  stationIndex = START_STATION_INDEX;
  direction: 1 | -1 = 1;
  /** Levels cleared (stations arrived at). Display level = cleared + 1. */
  levelsCleared = 0;
  phase: JourneyPhase = 'running';

  get station(): StationInfo {
    return BANNAN_STATIONS[this.stationIndex];
  }

  get nextStationIndex(): number {
    return this.stationIndex + this.direction;
  }

  get nextStation(): StationInfo {
    return BANNAN_STATIONS[this.nextStationIndex];
  }

  get level(): number {
    return this.levelsCleared + 1;
  }

  /** Advance into the next station; reverse at the termini. */
  arriveNext(): StationInfo {
    this.stationIndex = this.nextStationIndex;
    this.levelsCleared += 1;
    if (this.stationIndex >= BANNAN_STATIONS.length - 1) this.direction = -1;
    if (this.stationIndex <= 0) this.direction = 1;
    return this.station;
  }

  reset(): void {
    this.stationIndex = START_STATION_INDEX;
    this.direction = 1;
    this.levelsCleared = 0;
    this.phase = 'running';
  }
}
