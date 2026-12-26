import type { PoseType, Vec3 } from '../types';

/**
 * Handhold geometry shared by the scene (visual straps / poles) and the
 * passenger rigs (IK grip targets), so a gripping hand lands exactly on
 * the rendered triangle ring or stanchion pole. Coordinates follow the
 * Taipei MRT reference photos: triangular rings hang from two overhead
 * rails either side of the aisle; vertical poles stand at door bays and
 * the car centre.
 */
export const STRAP_RAIL_ZS = [-0.46, 0.46];
export const STRAP_PIVOT_Y = 2.02;
/** Pivot -> bottom bar of the triangle ring (the part a hand wraps). */
export const STRAP_GRIP_DROP = 0.31;
export const STRAP_GRIP_Y = STRAP_PIVOT_Y - STRAP_GRIP_DROP; // 1.71, ring bottom bar

export const STRAP_XS: number[] = (() => {
  const xs: number[] = [];
  for (let sx = -5.2; sx <= 5.2; sx += 0.86) {
    if (Math.abs(Math.abs(sx) - 2.6) < 0.25) continue; // pole junctions
    xs.push(Number(sx.toFixed(2)));
  }
  return xs;
})();

export const POLE_COORDS: Array<[number, number]> = [
  [-2.6, -0.52],
  [2.6, -0.52],
  [-2.6, 0.52],
  [2.6, 0.52],
  [0.0, -0.82],
  [0.0, 0.82],
];
/** Grip heights on a pole; a second passenger on the same pole grips lower. */
export const POLE_GRIP_YS = [1.5, 1.32];

export type GripKind = 'strap' | 'pole';

export interface GripAssignment {
  kind: GripKind;
  /** Unique id, e.g. "strap:-0.90:-0.46" or "pole:2.60:0.52:0". */
  id: string;
  /** World-space point the palm must touch. */
  point: Vec3;
}

export interface GripSlotInput {
  x: number;
  z: number;
  yaw: number;
  pose: PoseType;
}

interface GripCandidate {
  assignment: GripAssignment;
  cost: number;
  /** Capacity key: straps take one hand, poles take two (two heights). */
  capacityKey: string;
  capacity: number;
}

/**
 * Approximate shoulder position / arm reach used only to decide whether a
 * handhold is reachable at assignment time. The rig IK then solves the
 * exact pose; tests measure the resulting palm-to-grip distance.
 * Ara models have shorter arms than the GNM rig skeleton.
 */
function shoulderEstimate(
  slot: GripSlotInput,
  isAra: boolean,
): { shoulders: Vec3[]; reach: number } {
  const offset = isAra ? 0.2 : 0.21;
  const shoulderY = isAra ? 1.34 : 1.03;
  const reach = isAra ? 0.505 : 0.71;
  const cos = Math.cos(slot.yaw);
  const sin = Math.sin(slot.yaw);
  // Local -x is the rig's left shoulder, +x the right.
  const at = (localX: number): Vec3 => ({
    x: slot.x + localX * cos,
    y: shoulderY,
    z: slot.z - localX * sin,
  });
  // Phone pose: right hand holds the phone, only the left hand can grip.
  const shoulders =
    slot.pose === 'phone' ? [at(-offset)] : [at(-offset), at(offset)];
  return { shoulders, reach };
}

function candidatesFor(slot: GripSlotInput, isAra: boolean): GripCandidate[] {
  if (slot.pose === 'seated') return [];
  const { shoulders, reach } = shoulderEstimate(slot, isAra);
  const reachable = (point: Vec3): boolean =>
    shoulders.some(
      (s) =>
        Math.hypot(point.x - s.x, point.y - s.y, point.z - s.z) <= reach,
    );
  const horiz = (x: number, z: number): number =>
    Math.hypot(x - slot.x, z - slot.z);

  const out: GripCandidate[] = [];
  for (const rz of STRAP_RAIL_ZS) {
    for (const sx of STRAP_XS) {
      const point = { x: sx, y: STRAP_GRIP_Y, z: rz };
      if (horiz(sx, rz) > 0.62 || !reachable(point)) continue;
      out.push({
        assignment: {
          kind: 'strap',
          id: `strap:${sx.toFixed(2)}:${rz.toFixed(2)}`,
          point,
        },
        cost: horiz(sx, rz),
        capacityKey: `strap:${sx.toFixed(2)}:${rz.toFixed(2)}`,
        capacity: 1,
      });
    }
  }
  for (const [px, pz] of POLE_COORDS) {
    if (horiz(px, pz) > 0.68) continue;
    // Capacity 2 via two grip heights; the assignment height is chosen
    // when the candidate is taken (see assignGrips).
    const point = { x: px, y: POLE_GRIP_YS[0], z: pz };
    if (!reachable(point)) continue;
    out.push({
      assignment: {
        kind: 'pole',
        id: `pole:${px.toFixed(2)}:${pz.toFixed(2)}`,
        point,
      },
      // Slight preference for straps at equal distance: rings are the
      // primary handhold in the reference photos.
      cost: horiz(px, pz) + 0.08,
      capacityKey: `pole:${px.toFixed(2)}:${pz.toFixed(2)}`,
      capacity: 2,
    });
  }
  return out.sort((a, b) => a.cost - b.cost);
}

/**
 * Assign each standing passenger a handhold (strap ring or pole) near
 * their slot, or null when nothing is in reach. Greedy by regret: the
 * passenger with the fewest / most contested options is served first, so
 * a strap contested by two passengers goes to the one with no fallback
 * (the other takes a pole or another ring).
 */
export function assignGrips(
  slots: GripSlotInput[],
  isAra: boolean[],
  /** Handholds already held by passengers not in `slots` (boarders
   *  joining a car where others keep their grip). */
  reserved: GripAssignment[] = [],
): Array<GripAssignment | null> {
  const result: Array<GripAssignment | null> = slots.map(() => null);
  const pending = new Map<number, GripCandidate[]>();
  slots.forEach((slot, idx) => {
    const cands = candidatesFor(slot, isAra[idx] ?? false);
    if (cands.length > 0) pending.set(idx, cands);
  });
  const taken = new Map<string, number>();
  for (const grip of reserved) {
    // Assignment ids are "<capacityKey>:<usedIndex>".
    const key = grip.id.slice(0, grip.id.lastIndexOf(':'));
    taken.set(key, (taken.get(key) ?? 0) + 1);
  }

  while (pending.size > 0) {
    let bestIdx = -1;
    let bestRegret = -Infinity;
    let bestCand: GripCandidate | null = null;
    for (const [idx, cands] of pending) {
      const available = cands.filter(
        (c) => (taken.get(c.capacityKey) ?? 0) < c.capacity,
      );
      if (available.length === 0) continue;
      const regret =
        available.length === 1
          ? 10 - available[0].cost
          : available[1].cost - available[0].cost;
      if (regret > bestRegret) {
        bestRegret = regret;
        bestIdx = idx;
        bestCand = available[0];
      }
    }
    if (bestIdx < 0 || !bestCand) break; // remaining have no free handhold
    const used = taken.get(bestCand.capacityKey) ?? 0;
    taken.set(bestCand.capacityKey, used + 1);
    const assignment: GripAssignment = {
      kind: bestCand.assignment.kind,
      id: `${bestCand.assignment.id}:${used}`,
      point: { ...bestCand.assignment.point },
    };
    if (assignment.kind === 'pole') {
      assignment.point.y = POLE_GRIP_YS[Math.min(used, POLE_GRIP_YS.length - 1)];
    }
    result[bestIdx] = assignment;
    pending.delete(bestIdx);
  }
  return result;
}

/**
 * Knockdown resistance tiers (forceRatio threshold range). Gripping a
 * strap or pole is roughly 1.5-2x as resistant as standing free; a pole
 * is firmer than a swinging ring; seated passengers are hardest to move.
 * Full-charge deceleration is forceRatio ~1.12 and emergency ~1.45, so
 * grippers still fall to strong inputs, just not to taps.
 */
export function stabilityRange(
  pose: PoseType,
  grip: GripAssignment | null,
): [number, number] {
  if (pose === 'seated') return [1.0, 1.2];
  if (grip?.kind === 'pole') {
    return pose === 'phone' ? [0.7, 0.88] : [0.82, 1.0];
  }
  if (grip?.kind === 'strap') {
    return pose === 'phone' ? [0.62, 0.78] : [0.72, 0.9];
  }
  if (pose === 'phone') return [0.22, 0.37];
  return [0.44, 0.62]; // idle / grab pose without a reachable handhold
}

export function sampleStability(
  pose: PoseType,
  grip: GripAssignment | null,
): number {
  const [lo, hi] = stabilityRange(pose, grip);
  return lo + Math.random() * (hi - lo);
}

/**
 * Score multiplier for knocking this passenger down: harder-to-topple
 * passengers (gripping, seated) are worth more points.
 */
export function knockdownScoreMultiplier(
  pose: PoseType,
  grip: GripAssignment | null,
): number {
  if (pose === 'seated') return 3;
  if (grip?.kind === 'pole') return pose === 'phone' ? 2 : 2.5;
  if (grip?.kind === 'strap') return pose === 'phone' ? 1.6 : 2;
  return pose === 'phone' ? 1 : 1.25;
}

/**
 * World point of a strap ring's bottom bar while the strap swings by
 * `angle` radians about its rail pivot (rotation.z in the scene).
 */
export function strapGripPointAtAngle(
  base: Vec3,
  angle: number,
): Vec3 {
  return {
    x: base.x + Math.sin(angle) * STRAP_GRIP_DROP,
    y: STRAP_PIVOT_Y - Math.cos(angle) * STRAP_GRIP_DROP,
    z: base.z,
  };
}
