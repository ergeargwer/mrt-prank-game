import type { PoseType } from '../types';

/**
 * Passenger behaviour variants (2026-12-26 user request: more random
 * passenger expression, up to 150 kinds, more kinds shown as the car
 * fills). Variants are parameterised combinations of a base action and
 * a modifier; every parameter below is consumed by the rig/Ara overlay
 * animation (tempo, amplitude, side, head/arm/leg modes, phase), so a
 * variant is a recognisably different motion, not just a label.
 *
 * Unlocking: each variant has an unlockRank interleaved across
 * categories. A quiet car (18 aboard) draws from ~30 kinds; a rush-hour
 * car (40 aboard) draws from all 150.
 */

export type BehaviorCategory =
  | 'boarding'
  | 'standing'
  | 'seated'
  | 'walking'
  | 'unstable'
  | 'getUp'
  | 'sheepish'
  | 'collision';

export type DestinationKind =
  | 'seated'
  | 'door'
  | 'strap'
  | 'pole'
  | 'wall'
  | 'aisle';

export interface BehaviorVariant {
  /** Stable id, e.g. "standing-07". */
  id: string;
  category: BehaviorCategory;
  /** Human label, e.g. "抓吊環・滑手機". */
  label: string;
  /** 1..150; shown once unlockedBehaviorCount(onboard) >= rank. */
  unlockRank: number;
  /** Animation tempo multiplier. */
  tempo: number;
  /** Motion amplitude multiplier. */
  amplitude: number;
  /** Dominant side: -1 left, +1 right. */
  side: -1 | 1;
  /** Head pitch bias (rad, + bowed). */
  headPitch: number;
  /** Head yaw oscillation amplitude (rad). */
  headYaw: number;
  /** Torso lean bias (rad). */
  torsoLean: number;
  /** Arm gesture mode 0..5 (see rig overlay). */
  armMode: number;
  /** Leg stance mode 0..4 (see rig overlay). */
  legMode: number;
  /** Phase offset so neighbours never move in sync. */
  phase: number;
  /** Destination for boarding variants; null otherwise. */
  destination: DestinationKind | null;
}

const DESTINATIONS: Array<[DestinationKind, string]> = [
  ['seated', '找座位坐下'],
  ['door', '專門站門口'],
  ['strap', '站吊環下'],
  ['pole', '靠扶手桿'],
  ['wall', '靠車端隔板'],
  ['aisle', '站走道滑手機'],
];
const BOARDING_STYLES = ['快步直達', '邊走邊找位', '讓人先過再走', '貼邊慢慢移動'];
const STANDING_POSTURES = ['抓吊環', '扶扶手桿', '抱胸站', '叉腰站', '背靠隔板', '雙手垂放'];
const STANDING_ACTIVITIES = ['看窗外', '滑手機', '放空發呆', '看路線圖', '與鄰座聊天'];
const SEATED_POSTURES = ['正坐', '翹腳坐', '抱包坐', '靠窗側坐', '雙手放膝'];
const SEATED_ACTIVITIES = ['滑手機', '閉目養神', '看窗外', '打瞌睡'];
const GAITS = ['快步', '慢步', '小碎步', '大步', '邊走邊閃人'];
const WALK_ATTENTION = ['看前方', '低頭看手機', '東張西望'];
const UNSTABLE_REACTIONS = [
  '踉蹌小步穩住',
  '揮手找平衡',
  '扶牆穩住',
  '抓鄰座手臂',
  '蹲下穩住',
  '原地小跳一步',
  '扭腰轉身穩住',
  '雙手張開平衡',
  '扶座椅靠背',
  '僵住不動',
];
const GETUP_METHODS = ['扶座椅起身', '扶桿起身', '跪起', '坐地緩一下再起', '撐地彈起'];
const GETUP_TEMPOS = ['慢慢來', '正常速度', '趕緊站好'];
const SHEEPISH_GESTURES = [
  '拍衣低頭',
  '摸頭苦笑',
  '瞪駕駛方向',
  '搖頭嘆氣',
  '低頭快步換位',
  '聳肩攤手',
  '整理頭髮',
  '拍屁股灰塵',
  '假裝看手機',
  '雙手合十道歉',
];
const COLLISION_REACTIONS = [
  '被撞瞪眼',
  '被撞扶腰',
  '被撞退一步',
  '被撞拍胸口',
  '撞人鞠躬',
  '撞人擺手道歉',
  '撞人扶對方',
  '雙方互看愣住',
];

interface RawVariant {
  category: BehaviorCategory;
  label: string;
  destination: DestinationKind | null;
}

function rawVariants(): RawVariant[] {
  const out: RawVariant[] = [];
  for (const [destination, label] of DESTINATIONS) {
    for (const style of BOARDING_STYLES) {
      out.push({ category: 'boarding', label: `${label}・${style}`, destination });
    }
  }
  for (const posture of STANDING_POSTURES) {
    for (const activity of STANDING_ACTIVITIES) {
      out.push({ category: 'standing', label: `${posture}・${activity}`, destination: null });
    }
  }
  for (const posture of SEATED_POSTURES) {
    for (const activity of SEATED_ACTIVITIES) {
      out.push({ category: 'seated', label: `${posture}・${activity}`, destination: null });
    }
  }
  for (const gait of GAITS) {
    for (const attention of WALK_ATTENTION) {
      out.push({ category: 'walking', label: `${gait}・${attention}`, destination: null });
    }
  }
  for (const reaction of UNSTABLE_REACTIONS) {
    for (const sideLabel of ['向左', '向右']) {
      out.push({ category: 'unstable', label: `${reaction}（${sideLabel}）`, destination: null });
    }
  }
  for (const method of GETUP_METHODS) {
    for (const tempo of GETUP_TEMPOS) {
      out.push({ category: 'getUp', label: `${method}・${tempo}`, destination: null });
    }
  }
  for (const gesture of SHEEPISH_GESTURES) {
    out.push({ category: 'sheepish', label: gesture, destination: null });
  }
  for (const reaction of COLLISION_REACTIONS) {
    for (const level of ['輕微', '強烈']) {
      out.push({ category: 'collision', label: `${reaction}（${level}）`, destination: null });
    }
  }
  return out;
}

/** Deterministic pseudo-random in [0,1) from an integer seed. */
function seeded(seed: number): number {
  let x = (seed + 1) * 2654435761;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822519);
  x ^= x >>> 13;
  return ((x >>> 0) % 10000) / 10000;
}

function buildCatalog(): BehaviorVariant[] {
  const raw = rawVariants();
  const perCategory = new Map<BehaviorCategory, number>();
  const seenInCategory = new Map<BehaviorCategory, number>();
  for (const r of raw) perCategory.set(r.category, (perCategory.get(r.category) ?? 0) + 1);
  return raw.map((r, i) => {
    const idxInCat = seenInCategory.get(r.category) ?? 0;
    seenInCategory.set(r.category, idxInCat + 1);
    const catCount = perCategory.get(r.category) ?? 1;
    // Interleave unlock ranks across categories so even a quiet car
    // shows boarding/standing/fall variety, not just the first kinds.
    const unlockRank = Math.min(
      150,
      Math.max(1, Math.round(((idxInCat + 0.5) / catCount) * 150)),
    );
    const a = seeded(i * 7 + 1);
    const b = seeded(i * 13 + 5);
    const c = seeded(i * 29 + 11);
    return {
      id: `${r.category}-${String(idxInCat + 1).padStart(2, '0')}`,
      category: r.category,
      label: r.label,
      unlockRank,
      tempo: 0.72 + a * 0.68,
      amplitude: 0.5 + b * 0.95,
      side: i % 2 === 0 ? -1 : 1,
      headPitch: -0.08 + c * 0.5,
      headYaw: 0.04 + a * 0.34,
      torsoLean: (b - 0.5) * 0.16,
      armMode: i % 6,
      legMode: Math.floor(i / 2) % 5,
      phase: c * Math.PI * 2,
      destination: r.destination,
    };
  });
}

export const BEHAVIOR_VARIANTS: readonly BehaviorVariant[] = buildCatalog();

export const BEHAVIOR_CATEGORY_COUNTS: Record<BehaviorCategory, number> = (() => {
  const counts = {} as Record<BehaviorCategory, number>;
  for (const v of BEHAVIOR_VARIANTS) counts[v.category] = (counts[v.category] ?? 0) + 1;
  return counts;
})();

/**
 * How many of the 150 kinds are in play for a given onboard count:
 * 18 aboard -> 30 kinds, 28 -> 85, 36 -> 128, 40 (rush hour) -> 150.
 */
export function unlockedBehaviorCount(onboard: number): number {
  const t = Math.min(1, Math.max(0, (onboard - 18) / 22));
  return Math.round(30 + t * 120);
}

/** Variants of a category available at this onboard count. */
export function availableVariants(
  category: BehaviorCategory,
  onboard: number,
): BehaviorVariant[] {
  const unlocked = unlockedBehaviorCount(onboard);
  const list = BEHAVIOR_VARIANTS.filter(
    (v) => v.category === category && v.unlockRank <= unlocked,
  );
  return list.length > 0
    ? list
    : BEHAVIOR_VARIANTS.filter((v) => v.category === category).slice(0, 1);
}

/** Pick a variant; seed keeps a person's habits recognisable per ride. */
export function pickBehaviorVariant(
  category: BehaviorCategory,
  onboard: number,
  seed: number,
  rng: () => number = Math.random,
): BehaviorVariant {
  const list = availableVariants(category, onboard);
  const roll = (seeded(seed * 31 + category.length * 17) + rng()) % 1;
  return list[Math.min(list.length - 1, Math.floor(roll * list.length))];
}

/** One person's current behaviour profile across categories. */
export interface BehaviorProfile {
  boarding: BehaviorVariant;
  idle: BehaviorVariant;
  walking: BehaviorVariant;
  unstable: BehaviorVariant;
  getUp: BehaviorVariant;
  sheepish: BehaviorVariant;
  collision: BehaviorVariant;
}

export function makeBehaviorProfile(
  poolId: number,
  onboard: number,
  pose: PoseType,
  rng: () => number = Math.random,
): BehaviorProfile {
  const salt = Math.floor(rng() * 100000);
  return {
    boarding: pickBehaviorVariant('boarding', onboard, poolId + salt, rng),
    idle: pickBehaviorVariant(
      pose === 'seated' ? 'seated' : 'standing',
      onboard,
      poolId * 3 + salt,
      rng,
    ),
    walking: pickBehaviorVariant('walking', onboard, poolId * 5 + salt, rng),
    unstable: pickBehaviorVariant('unstable', onboard, poolId * 7 + salt, rng),
    getUp: pickBehaviorVariant('getUp', onboard, poolId * 11 + salt, rng),
    sheepish: pickBehaviorVariant('sheepish', onboard, poolId * 13 + salt, rng),
    collision: pickBehaviorVariant('collision', onboard, poolId * 17 + salt, rng),
  };
}

/** Classify a slot by where it sits in the car. */
export function slotDestinationKind(slot: {
  x: number;
  z: number;
  pose: PoseType;
}): DestinationKind {
  if (slot.pose === 'seated') return 'seated';
  const nearDoor = Math.abs(Math.abs(slot.x) - 3.9) <= 0.78 && slot.z < -0.12;
  if (nearDoor) return 'door';
  if (Math.abs(slot.x) >= 5.0) return 'wall';
  if (Math.abs(slot.z) <= 0.14) return 'aisle';
  const nearPole =
    Math.abs(Math.abs(slot.x) - 2.6) < 0.45 || Math.abs(slot.x) < 0.45;
  return nearPole && Math.abs(slot.z) > 0.35 ? 'pole' : 'strap';
}

export interface PassengerPreferenceInput {
  ageYears: number;
  label: string;
  canSit: boolean;
  isWife?: boolean;
}

/**
 * Where this person wants to end up when boarding. Sitting is the
 * default wish (2026-12-27 user direction: 盡量坐在位子上): with a
 * free seat most people take it. Elders and expectant/parent
 * passengers want seats most strongly (priority bays first, handled
 * by the caller); students/tourists still lean door/aisle but sit
 * when a seat is free; office workers sit, else straps. Random
 * jitter is applied by the caller so outcomes still vary.
 */
export function destinationWeights(
  person: PassengerPreferenceInput,
): Record<DestinationKind, number> {
  const w: Record<DestinationKind, number> = {
    seated: 3.4,
    door: 1,
    strap: 1.6,
    pole: 1.1,
    wall: 0.8,
    aisle: 0.9,
  };
  const label = person.label;
  if (person.ageYears >= 65) {
    w.seated = 16;
    w.door = 0.25;
    w.aisle = 0.2;
  } else if (person.ageYears >= 55) {
    w.seated = 8;
  } else if (person.ageYears <= 22) {
    w.door = 2.2;
    w.aisle = 1.9;
    w.seated = 2.0;
  }
  if (/孕婦|媽媽|爸爸|親子/.test(label)) {
    w.seated = Math.max(w.seated, 13);
    w.door = 0.4;
  }
  if (/上班族|office|commuter/.test(label)) {
    w.seated = Math.max(w.seated, 3.8);
    w.strap = 2.6;
    w.pole = 1.8;
  }
  if (/學生|高中|大學/.test(label)) {
    w.door = Math.max(w.door, 2.1);
    w.aisle = Math.max(w.aisle, 2.0);
    w.seated = Math.max(w.seated, 2.2);
  }
  if (/觀光|cosplay|藝術/.test(label)) {
    w.door = Math.max(w.door, 1.9);
    w.wall = Math.max(w.wall, 1.6);
    w.seated = Math.max(w.seated, 2.4);
  }
  if (/運動|外送|勞工|技師/.test(label)) {
    w.aisle = Math.max(w.aisle, 2.0);
    w.wall = Math.max(w.wall, 1.9);
    w.seated = Math.min(w.seated, 1.6);
  }
  if (/保全|醫護|空服|廚師|郵差|警察|僧侶|修女|神職/.test(label)) {
    w.pole = Math.max(w.pole, 2.2);
    w.strap = Math.max(w.strap, 2.4);
    w.seated = Math.max(w.seated, 2.6);
  }
  if (person.isWife) {
    // The wife stands and grips a ring for the whole journey.
    w.seated = 0.01;
    w.strap = 12;
    w.door = 0.3;
  }
  if (!person.canSit) w.seated = 0.01;
  return w;
}
