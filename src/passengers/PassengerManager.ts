import * as THREE from 'three';
import type { PhysicsWorld, RagdollHandle } from '../physics';
import type {
  PassengerState,
  PoseType,
  RagdollPartKey,
  Vec3,
} from '../types';
import { PassengerRig, randomAppearance } from './PassengerRig';
import {
  araPassengerForIndex,
  PASSENGER_POOL_SIZE,
  WIFE_POOL_ID,
} from './AraPassenger';
import {
  assignGrips,
  knockdownScoreMultiplier,
  sampleStability,
  type GripAssignment,
} from './GripPoints';
import type { ExchangePlan, Rng } from '../game/Stations';
import {
  destinationWeights,
  makeBehaviorProfile,
  pickBehaviorVariant,
  slotDestinationKind,
  unlockedBehaviorCount,
  type BehaviorProfile,
  type DestinationKind,
} from './BehaviorVariants';

export const MAX_DYNAMIC_RAGDOLLS = 16;
const RECOVERY_REST_SECONDS = 1.5;
const RECOVERY_LERP_SECONDS = 0.5;
const SHEEPISH_SECONDS = 1.5;
/** Door centres on the back wall (scene doors at x = ±3.9, z = -1.45). */
export const DOOR_XS = [-3.9, 3.9];
const PLATFORM_Z = -2.35;
const WALK_SPEED = 0.92; // m/s, brisk commuter pace

/** A falling passenger physically bumped into a standing one. */
export interface CollisionVoiceEvent {
  strikerPoolId: number;
  victimPoolId: number;
  impactSpeed: number;
  worldPos: Vec3;
  /** Passenger type/age for voice-language preference. */
  victimLabel: string;
  victimAgeYears: number;
  strikerLabel: string;
  strikerAgeYears: number;
}

export interface KnockdownScoreEvent {
  passengerId: number;
  points: number;
  distanceMeters: number;
  chainMultiplier: number;
  /** Difficulty multiplier: gripping / seated passengers score more. */
  scoreMultiplier: number;
  worldPos: Vec3;
}

export interface PassengerSlotInfo {
  x: number;
  /** Root height offset; seated slots sit slightly above floor level. */
  y?: number;
  z: number;
  yaw: number;
  pose: PoseType;
}

interface WalkState {
  kind: 'board' | 'alight';
  waypoints: Vec3[];
  /** Seconds to wait before starting (stagger through the doors). */
  delay: number;
  phase: number;
  /** Pose/grip to assume on arrival (boarders). */
  finalPose: PoseType;
  finalGrip: GripAssignment | null;
  /**
   * Seat-search scan (boarders): pause just inside the door, head
   * sweeping the seat rows before walking to the slot. `scanTotal`
   * 0 = no scan (alighting / seat-fill walkers already inside).
   */
  scanTotal: number;
  scanElapsed: number;
  /** True when the scan found a seat (destination seated). */
  scanFound: boolean;
  scanDone: boolean;
}

interface ManagedPassenger {
  /** Slot index; also the physics passenger id. */
  id: number;
  /** Pool id (which of the 48 people this is). */
  poolId: number;
  rig: PassengerRig;
  handle: RagdollHandle;
  state: PassengerState;
  pose: PoseType;
  /** Handhold gripped while standing; raises stability and score value. */
  grip: GripAssignment | null;
  stability: number; // knockdown forceRatio threshold, ~0.22 .. 1.2
  scoreMultiplier: number;
  massKg: number;
  /** Stations ridden since boarding (alighting preference). */
  rideStations: number;
  walk: WalkState | null;
  restTimer: number;
  recoverTimer: number;
  /** Sheepish phase timer (head bowed, brushing clothes after a fall). */
  sheepishTimer: number;
  /** Where/how to stand after recovery: nearest handhold, not the old slot. */
  pendingRecovery: {
    pos: Vec3;
    yaw: number;
    pose: PoseType;
    grip: GripAssignment | null;
  } | null;
  /** True once a fall moved this passenger off their original slot. */
  relocated: boolean;
  pendingImpulse: Vec3 | null;
  pendingSpin: Vec3 | null;
  queuedAtTime: number;
  chainDepth: number;
  lastScoredPos: Vec3;
  hasScoredLaunch: boolean;
  flashTimer: number;
  behavior: BehaviorProfile;
  destination: DestinationKind;
  unstableTimer: number;
  unstableDuration: number;
  restSeconds: number;
  recoverSeconds: number;
  sheepishSeconds: number;
}

const PART_KEYS: RagdollPartKey[] = [
  'torso',
  'head',
  'leftUpperArm',
  'leftForearm',
  'rightUpperArm',
  'rightForearm',
  'leftThigh',
  'leftCalf',
  'rightThigh',
  'rightCalf',
];

// Stability tiers live in GripPoints.stabilityRange: gripping a strap
// ring or pole resists ~1.5-2x a free-standing passenger, seated most.

/**
 * 40 slots in the car (11 seated incl. 3 priority-bay seats at
 * |x| = 5.45, 29 standing; seated count raised 2026-12-27 so most
 * passengers sit when seats are free — 盡量坐在位子上). Hand-curated collision-free grid inside
 * the aisle & door zones; bench centre |z| = 1.18, top y = 0.46,
 * seated root y = 0.01 puts the pelvis on the bench. Poles are at
 * (±2.6, ±0.52) and (0, ±0.82); seats occupy |z| >= 0.92. Standing
 * slots sit within arm reach of a strap ring (rails z=±0.46, rings
 * every 0.86m) or a pole so grip IK can plant the palm on the
 * handhold; see GripPoints.assignGrips. Slot order is spread across
 * the car so the first 16/20 slots already look like a full car.
 */
export const PASSENGER_SLOTS: PassengerSlotInfo[] = [
  { x: -5.1, z: -0.42, yaw: 0, pose: 'grab' },
  { x: -1.9, y: 0.01, z: -1.24, yaw: 0, pose: 'seated' },
  { x: 1.55, y: 0.01, z: -1.24, yaw: 0, pose: 'seated' },
  { x: -5.45, y: 0.01, z: -1.24, yaw: 0, pose: 'seated' },
  { x: -2.0, z: -0.44, yaw: 0, pose: 'grab' },
  { x: -2.45, y: 0.01, z: 1.24, yaw: Math.PI, pose: 'seated' },
  { x: -0.2, y: 0.01, z: -1.24, yaw: 0, pose: 'seated' },
  { x: -0.35, z: -0.44, yaw: 0, pose: 'grab' },
  { x: 0.55, z: 0.44, yaw: Math.PI, pose: 'grab' },
  { x: 1.0, z: -0.2, yaw: -Math.PI * 0.5, pose: 'phone' },
  { x: 5.45, y: 0.01, z: -1.24, yaw: 0, pose: 'seated' },
  { x: 2.45, y: 0.01, z: 1.24, yaw: Math.PI, pose: 'seated' },
  { x: 2.45, y: 0.01, z: -1.24, yaw: 0, pose: 'seated' },
  { x: 3.6, z: 0.44, yaw: Math.PI, pose: 'grab' },
  { x: 0.75, y: 0.01, z: 1.24, yaw: Math.PI, pose: 'seated' },
  { x: 5.0, z: 0.42, yaw: Math.PI, pose: 'grab' },
  { x: -4.7, z: 0.05, yaw: Math.PI * 0.5, pose: 'idle' },
  { x: -5.45, y: 0.01, z: 1.24, yaw: Math.PI, pose: 'seated' },
  { x: -2.55, z: 0.0, yaw: Math.PI * 0.5, pose: 'phone' },
  { x: 2.55, z: 0.0, yaw: -Math.PI * 0.5, pose: 'phone' },
  { x: -3.3, z: -0.45, yaw: 0, pose: 'grab' },
  { x: 1.35, z: 0.45, yaw: Math.PI, pose: 'grab' },
  { x: -0.9, y: 0.01, z: 1.24, yaw: Math.PI, pose: 'seated' },
  { x: 0.15, z: -0.35, yaw: -0.15, pose: 'idle' },
  // Rush-hour extra standing slots (25..40): second row against the
  // seat backs (|z| = 0.62) plus car-end spots, offset from row one.
  { x: -5.6, z: -0.12, yaw: Math.PI * 0.5, pose: 'idle' },
  { x: -4.34, z: 0.62, yaw: Math.PI, pose: 'grab' },
  { x: -4.34, z: -0.62, yaw: 0, pose: 'grab' },
  { x: -3.48, z: 0.62, yaw: Math.PI, pose: 'grab' },
  { x: -3.48, z: -0.62, yaw: 0, pose: 'grab' },
  { x: -1.76, z: 0.62, yaw: Math.PI, pose: 'grab' },
  { x: -1.76, z: -0.62, yaw: 0, pose: 'phone' },
  { x: -0.7, z: 0.02, yaw: Math.PI * 0.5, pose: 'idle' },
  { x: 0.7, z: -0.02, yaw: -Math.PI * 0.5, pose: 'idle' },
  { x: 1.68, z: 0.62, yaw: Math.PI, pose: 'grab' },
  { x: 1.68, z: -0.62, yaw: 0, pose: 'grab' },
  { x: 3.4, z: 0.62, yaw: Math.PI, pose: 'phone' },
  { x: 3.4, z: -0.62, yaw: 0, pose: 'grab' },
  { x: 4.26, z: 0.62, yaw: Math.PI, pose: 'grab' },
  { x: 4.26, z: -0.62, yaw: 0, pose: 'phone' },
  { x: 5.6, z: 0.12, yaw: -Math.PI * 0.5, pose: 'idle' },
];

export function generatePassengerLayout(count: number): PassengerSlotInfo[] {
  return PASSENGER_SLOTS.slice(0, Math.min(count, PASSENGER_SLOTS.length));
}

/**
 * After a fall, a passenger does NOT return to their old spot: they
 * sheepishly grab the nearest free handhold (strap ring / pole) to
 * where they landed, or brace against a seat back if none is free.
 */
export function findRecoverySpot(
  landedPos: Vec3,
  reservedGrips: GripAssignment[],
): { pos: Vec3; yaw: number; pose: PoseType; grip: GripAssignment | null } {
  const clamp = (v: number, lo: number, hi: number) =>
    Math.min(hi, Math.max(lo, v));
  const x = clamp(landedPos.x, -5.6, 5.6);
  const z = clamp(landedPos.z, -0.72, 0.72);
  // Face the nearer seat row (typical strap-grip stance).
  const yaw = z >= 0 ? Math.PI : 0;
  const [grip] = assignGrips([{ x, z, yaw, pose: 'grab' }], [true], reservedGrips);
  if (grip) {
    // Stand under/beside the handhold so the IK arm reaches naturally.
    const standZ =
      grip.kind === 'strap'
        ? clamp(grip.point.z + Math.sign(z || grip.point.z) * 0.12, -0.72, 0.72)
        : z;
    return {
      pos: { x: clamp(grip.point.x + (x - grip.point.x) * 0.4, -5.6, 5.6), y: 0, z: standZ },
      yaw,
      pose: 'grab',
      grip,
    };
  }
  // No free handhold: brace against the seat back, facing the aisle.
  const braceZ = (z >= 0 ? 1 : -1) * 0.72;
  return {
    pos: { x, y: 0, z: braceZ },
    yaw: z >= 0 ? 0 : Math.PI,
    pose: 'idle',
    grip: null,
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

export class PassengerManager {
  readonly rootGroup = new THREE.Group();
  private passengers: ManagedPassenger[] = [];
  private byId = new Map<number, ManagedPassenger>();
  private physics: PhysicsWorld;
  private elapsedSec = 0;
  private triggeredVariants = new Map<string, number>();
  private destinationCounts = new Map<DestinationKind, number>();
  /** Seat-search outcomes across exchanges (headless verification). */
  private seatSearchStats = { searched: 0, found: 0, failed: 0, filledFromStanding: 0 };

  private noteVariant(id: string): void {
    this.triggeredVariants.set(id, (this.triggeredVariants.get(id) ?? 0) + 1);
  }

  constructor(physics: PhysicsWorld) {
    this.physics = physics;
  }

  setPhysicsWorld(physics: PhysicsWorld): void {
    this.physics = physics;
  }

  /** Pool ids currently in the car (including mid-boarding walkers). */
  getOnboardPoolIds(): number[] {
    return this.passengers.map((p) => p.poolId);
  }

  getOnboardCount(): number {
    // Alighting walkers have left the car for counting purposes, so the
    // HUD never shows >24 mid-exchange while boarders stream in.
    return this.passengers.filter((p) => p.walk?.kind !== 'alight').length;
  }

  /** Stations ridden per pool id, for exchange planning. */
  getRideStations(): Map<number, number> {
    return new Map(this.passengers.map((p) => [p.poolId, p.rideStations]));
  }

  isExchanging(): boolean {
    return this.passengers.some((p) => p.state === 'walking');
  }

  /**
   * Initial load: the wife plus a random draw from the 48-person pool.
   * Seated slots go to the oldest sit-capable passengers (priority
   * bays first); the wife takes a standing grab slot.
   */
  spawnPassengers(count: number, rng: Rng = Math.random): void {
    this.clear();
    const slotIndices = PASSENGER_SLOTS.map((_, i) => i).slice(0, count);
    const others = shuffled(
      Array.from({ length: PASSENGER_POOL_SIZE }, (_, i) => i).filter(
        (id) => id !== WIFE_POOL_ID,
      ),
      rng,
    ).slice(0, count - 1);
    const poolIds = [WIFE_POOL_ID, ...others];
    const assignments = this.assignSlots(poolIds, slotIndices, rng);
    const grips = assignGrips(
      assignments.map((a) => ({ ...PASSENGER_SLOTS[a.slotIndex], pose: a.pose })),
      assignments.map(() => true),
    );
    assignments.forEach((a, i) => {
      this.createPassenger(a.poolId, a.slotIndex, a.pose, grips[i], undefined, undefined, a.destination);
    });
  }

  /**
   * Match people to slots: seated slots (priority bays first) to the
   * oldest sit-capable people, standing slots random poses. The wife
   * always stands (she grips a ring, bag in the other hand).
   */
  private assignSlots(
    poolIds: number[],
    slotIndices: number[],
    rng: Rng,
  ): Array<{ poolId: number; slotIndex: number; pose: PoseType; destination: DestinationKind }> {
    // Preference-weighted greedy matching with seats first
    // (2026-12-27: 盡量坐在位子上): seated slots are matched before
    // standing ones so a free seat is never left empty while a
    // sit-capable boarder stands. Priority-bay seats (|x| = 5.45)
    // go to elders/expectant passengers first; other seats prefer
    // car-end spots for the young (window-ish) and aisle-adjacent
    // spots for everyone else. Standing slots then match by
    // destinationWeights with jitter.
    const weightsOf = (poolId: number) => {
      const spec = araPassengerForIndex(poolId);
      return {
        spec,
        weights: destinationWeights({
          ageYears: spec?.ageYears ?? 35,
          label: spec?.label ?? '',
          canSit: spec?.canSit ?? true,
          isWife: poolId === WIFE_POOL_ID,
        }),
      };
    };
    const pairs: Array<{ poolId: number; slotIndex: number; score: number }> = [];
    for (const poolId of poolIds) {
      const { spec, weights } = weightsOf(poolId);
      const age = spec?.ageYears ?? 35;
      const label = spec?.label ?? '';
      const needsPriority = age >= 55 || /孕婦|媽媽|爸爸|親子/.test(label);
      for (const slotIndex of slotIndices) {
        const slot = PASSENGER_SLOTS[slotIndex];
        const kind = slotDestinationKind(slot);
        const jitter = 0.55 + rng() * 0.9;
        let score = weights[kind] * jitter + rng() * 0.35;
        if (kind === 'seated') {
          // Seat-first phase: every seated pair outranks standing,
          // except people who cannot / must not sit.
          const sitCapable = (spec?.canSit ?? true) && poolId !== WIFE_POOL_ID;
          score += sitCapable ? 100 : -100;
          const priorityBay = Math.abs(slot.x) >= 5.4;
          if (priorityBay) score += needsPriority ? 30 : -6;
          else if (age <= 25) score += Math.abs(slot.x) * 0.6; // ends first
          else score -= Math.abs(slot.x) * 0.4; // nearer the doors
        }
        pairs.push({ poolId, slotIndex, score });
      }
    }
    pairs.sort((a, b) => b.score - a.score);
    const usedPeople = new Set<number>();
    const usedSlots = new Set<number>();
    const result: Array<{ poolId: number; slotIndex: number; pose: PoseType; destination: DestinationKind }> = [];
    for (const pair of pairs) {
      if (usedPeople.has(pair.poolId) || usedSlots.has(pair.slotIndex)) continue;
      usedPeople.add(pair.poolId);
      usedSlots.add(pair.slotIndex);
      const slot = PASSENGER_SLOTS[pair.slotIndex];
      const destination = slotDestinationKind(slot);
      let pose: PoseType;
      if (destination === 'seated') pose = 'seated';
      else if (pair.poolId === WIFE_POOL_ID) pose = 'grab';
      else if (destination === 'strap' || destination === 'pole') pose = rng() < 0.82 ? 'grab' : 'phone';
      else if (destination === 'door') pose = rng() < 0.42 ? 'phone' : rng() < 0.62 ? 'idle' : 'grab';
      else if (destination === 'aisle') pose = rng() < 0.58 ? 'phone' : 'idle';
      else pose = rng() < 0.45 ? 'idle' : rng() < 0.7 ? 'grab' : 'phone';
      result.push({ poolId: pair.poolId, slotIndex: pair.slotIndex, pose, destination });
      if (result.length >= poolIds.length) break;
    }
    return result;
  }

  private createPassenger(
    poolId: number,
    slotIndex: number,
    pose: PoseType,
    grip: GripAssignment | null,
    startPos?: Vec3,
    startYaw?: number,
    destination: DestinationKind = slotDestinationKind(PASSENGER_SLOTS[slotIndex]),
    behavior?: BehaviorProfile,
  ): ManagedPassenger {
    const slot = PASSENGER_SLOTS[slotIndex];
    const araPassenger = araPassengerForIndex(poolId);
    const appearance = randomAppearance(poolId);
    // Ara bodies have baked scale; pin rig dimensions to 1.0.
    appearance.heightScale = 1;
    appearance.widthScale = 1;
    if (araPassenger) appearance.massKg = araPassenger.massKg;
    const pos = startPos ?? { x: slot.x, y: slot.y ?? 0, z: slot.z };
    const rig = new PassengerRig(
      pos,
      startYaw ?? slot.yaw,
      pose,
      appearance,
      araPassenger,
      grip,
    );
    this.rootGroup.add(rig.visualGroup);
    const handle = this.physics.createPassengerRagdoll(
      poolId, // physics id = pool id (unique even while a slot changes hands)
      appearance.massKg,
      rig.partSpecs,
      rig.jointSpecs,
    );
    const onboardEstimate = Math.min(40, this.passengers.length + 1);
    const profile = behavior ?? makeBehaviorProfile(poolId, Math.max(18, onboardEstimate), pose);
    rig.setBehavior(profile);
    this.noteVariant(profile.boarding.id);
    this.noteVariant(profile.idle.id);
    this.destinationCounts.set(destination, (this.destinationCounts.get(destination) ?? 0) + 1);
    const managed: ManagedPassenger = {
      id: slotIndex,
      poolId,
      rig,
      handle,
      state: 'standing',
      pose,
      grip,
      stability: sampleStability(pose, grip),
      scoreMultiplier: knockdownScoreMultiplier(pose, grip),
      massKg: appearance.massKg,
      rideStations: 0,
      walk: null,
      restTimer: 0,
      recoverTimer: 0,
      sheepishTimer: 0,
      pendingRecovery: null,
      relocated: false,
      pendingImpulse: null,
      pendingSpin: null,
      queuedAtTime: 0,
      chainDepth: 0,
      lastScoredPos: { x: slot.x, y: 0.9, z: slot.z },
      hasScoredLaunch: false,
      flashTimer: 0,
      behavior: profile,
      destination,
      unstableTimer: 0,
      unstableDuration: 0,
      restSeconds: RECOVERY_REST_SECONDS,
      recoverSeconds: RECOVERY_LERP_SECONDS,
      sheepishSeconds: SHEEPISH_SECONDS,
    };
    this.passengers.push(managed);
    this.byId.set(poolId, managed);
    return managed;
  }

  private removePassenger(p: ManagedPassenger): void {
    this.physics.removePassengerRagdoll(p.handle);
    this.rootGroup.remove(p.rig.visualGroup);
    p.rig.dispose();
    this.passengers = this.passengers.filter((q) => q !== p);
    this.byId.delete(p.poolId);
  }

  /**
   * Rebuild a passenger in place with a new pose/grip (stand up from a
   * seat to alight, sit down / take a grip after boarding). The Ara
   * model is cached, so the swap is instant.
   */
  private rebuildPassenger(
    p: ManagedPassenger,
    pose: PoseType,
    grip: GripAssignment | null,
    atPos?: Vec3,
    atYaw?: number,
  ): ManagedPassenger {
    const { poolId, id: slotIndex, rideStations, relocated, behavior, destination } = p;
    const refreshed: BehaviorProfile = {
      ...behavior,
      idle: pickBehaviorVariant(
        pose === 'seated' ? 'seated' : 'standing',
        Math.max(18, this.passengers.length),
        poolId * 19 + Math.floor(this.elapsedSec),
      ),
    };
    const pos = atPos ? { ...atPos } : { ...p.rig.homePos };
    const yaw = atYaw ?? p.rig.homeYaw;
    this.removePassenger(p);
    const next = this.createPassenger(poolId, slotIndex, pose, grip, pos, yaw, destination, refreshed);
    next.rideStations = rideStations;
    next.relocated = relocated;
    return next;
  }

  /** Snap everyone back to standing (doors opening: no ragdolls mid-dwell). */
  resetAllStanding(): void {
    for (const p of this.passengers) {
      if (p.state === 'ragdoll' || p.state === 'queued' || p.state === 'recovering' || p.state === 'sheepish') {
        p.state = 'standing';
        p.chainDepth = 0;
        p.pendingImpulse = null;
        p.pendingSpin = null;
        if (!p.relocated) {
          const slot = PASSENGER_SLOTS[p.id];
          p.rig.setHome({ x: slot.x, y: slot.y ?? 0, z: slot.z }, slot.yaw);
        }
        p.pendingRecovery = null;
        p.rig.applyStandingAnimation(this.elapsedSec, 0, 0);
        const targets = p.rig.getBoneWorldTransforms();
        p.rig.syncVisualsToTransforms(targets);
        this.physics.setPassengerMode(p.handle, false, targets);
      }
    }
  }

  /**
   * Start the dwell exchange: alighting passengers walk to the nearer
   * door and out to the platform; boarders enter from the platform
   * and walk the aisle to their slot (seated slots to the oldest
   * sit-capable boarders, priority bays first). Paths run along the
   * centre aisle so nobody crosses the seat rows.
   */
  beginExchange(plan: ExchangePlan, rng: Rng = Math.random): void {
    this.resetAllStanding();
    for (const p of this.passengers) p.rideStations += 1;

    const alightSet = new Set(plan.alightIds);
    const alighting = this.passengers.filter((p) => alightSet.has(p.poolId));
    const freedSlots = alighting.map((p) => p.id);
    const occupied = new Set(this.passengers.map((p) => p.id));
    const emptySlots = PASSENGER_SLOTS.map((_, i) => i).filter(
      (i) => !occupied.has(i),
    );
    // Seated slots first in the candidate list so boarders fill
    // free seats before taking standing spots (盡量坐在位子上).
    const candidateSlots = [...freedSlots, ...emptySlots].sort((a, b) => {
      const sa = PASSENGER_SLOTS[a].pose === 'seated' ? 0 : 1;
      const sb = PASSENGER_SLOTS[b].pose === 'seated' ? 0 : 1;
      return sa - sb;
    });
    const boardSlots = candidateSlots.slice(0, plan.boardIds.length);
    const assignments = this.assignSlots(plan.boardIds, boardSlots, rng);
    const reservedGrips = this.passengers
      .filter((p) => !alightSet.has(p.poolId) && p.grip)
      .map((p) => p.grip as GripAssignment);
    const grips = assignGrips(
      assignments.map((a) => ({ ...PASSENGER_SLOTS[a.slotIndex], pose: a.pose })),
      assignments.map(() => true),
      reservedGrips,
    );

    // Alighting first, staggered; seated passengers stand up first.
    alighting.forEach((orig, i) => {
      let p = orig;
      if (p.pose === 'seated') p = this.rebuildPassenger(p, 'idle', null);
      p.grip = null;
      const slot = { x: p.rig.homePos.x, z: p.rig.homePos.z };
      const doorX = Math.abs(slot.x - DOOR_XS[0]) < Math.abs(slot.x - DOOR_XS[1])
        ? DOOR_XS[0]
        : DOOR_XS[1];
      p.state = 'walking';
      p.walk = {
        kind: 'alight',
        delay: i * 0.32,
        phase: rng() * Math.PI * 2,
        finalPose: 'idle',
        finalGrip: null,
        scanTotal: 0,
        scanElapsed: 0,
        scanFound: false,
        scanDone: true,
        waypoints: [
          { x: slot.x, y: 0, z: 0 },
          { x: doorX, y: 0, z: -0.55 },
          { x: doorX + (i % 3 - 1) * 0.28, y: 0, z: PLATFORM_Z },
          { x: doorX + (i % 3 - 1) * 0.5, y: 0, z: PLATFORM_Z - 0.9 },
        ],
      };
    });

    // Boarders wait on the platform, then file in behind the alighting.
    assignments.forEach((a, i) => {
      const slot = PASSENGER_SLOTS[a.slotIndex];
      const doorX = Math.abs(slot.x - DOOR_XS[0]) < Math.abs(slot.x - DOOR_XS[1])
        ? DOOR_XS[0]
        : DOOR_XS[1];
      const start: Vec3 = {
        x: doorX + (i % 3 - 1) * 0.34,
        y: 0,
        z: PLATFORM_Z - 0.35,
      };
      const p = this.createPassenger(
        a.poolId,
        a.slotIndex,
        'idle',
        null,
        start,
        0,
        a.destination,
      );
      this.noteVariant(p.behavior.walking.id);
      p.state = 'walking';
      // Seat-search scan: everyone looks for a seat first. Elders /
      // expectant passengers scan longer and wider; a found seat
      // ends in a nod, a full car in a shrug before standing.
      const spec = araPassengerForIndex(a.poolId);
      const eager =
        (spec?.ageYears ?? 35) >= 55 || /孕婦|媽媽|爸爸|親子/.test(spec?.label ?? '');
      const found = a.destination === 'seated';
      this.seatSearchStats.searched += 1;
      if (found) this.seatSearchStats.found += 1;
      else this.seatSearchStats.failed += 1;
      p.walk = {
        kind: 'board',
        delay: 0.55 + i * (0.24 + rng() * 0.3) + (p.behavior.boarding.tempo < 0.9 ? 0.35 : 0),
        phase: rng() * Math.PI * 2,
        finalPose: a.pose,
        finalGrip: grips[i],
        scanTotal: (eager ? 1.05 : 0.7) + rng() * 0.35,
        scanElapsed: 0,
        scanFound: found,
        scanDone: false,
        waypoints: [
          { x: doorX + (i % 3 - 1) * 0.22, y: 0, z: -0.55 },
          { x: slot.x, y: 0, z: 0 },
          { x: slot.x, y: slot.y ?? 0, z: slot.z },
        ],
      };
    });

    // Seat-fill: a seated slot still empty after boarding (nobody
    // boarded into it) is taken by a standing passenger already in
    // the car — elders/expectant first — who walks over and sits.
    const takenSlots = new Set([
      ...this.passengers.filter((p) => !alightSet.has(p.poolId)).map((p) => p.id),
    ]);
    const emptySeats = PASSENGER_SLOTS.map((_s, i) => i).filter(
      (i) => PASSENGER_SLOTS[i].pose === 'seated' && !takenSlots.has(i),
    );
    for (const seatIndex of emptySeats) {
      const candidates = this.passengers
        .filter((p) => {
          if (alightSet.has(p.poolId) || p.poolId === WIFE_POOL_ID) return false;
          if (p.state !== 'standing' || p.pose === 'seated' || p.walk) return false;
          const spec = araPassengerForIndex(p.poolId);
          return spec?.canSit ?? true;
        })
        .sort((a, b) => {
          const wa = destinationWeights({
            ageYears: araPassengerForIndex(a.poolId)?.ageYears ?? 35,
            label: araPassengerForIndex(a.poolId)?.label ?? '',
            canSit: true,
          }).seated;
          const wb = destinationWeights({
            ageYears: araPassengerForIndex(b.poolId)?.ageYears ?? 35,
            label: araPassengerForIndex(b.poolId)?.label ?? '',
            canSit: true,
          }).seated;
          return wb - wa;
        });
      const mover = candidates[0];
      if (!mover) break;
      const seat = PASSENGER_SLOTS[seatIndex];
      const from = { ...mover.rig.homePos };
      mover.id = seatIndex;
      mover.destination = 'seated';
      mover.grip = null;
      mover.state = 'walking';
      mover.walk = {
        kind: 'board',
        delay: 0.4 + rng() * 0.5,
        phase: rng() * Math.PI * 2,
        finalPose: 'seated',
        finalGrip: null,
        scanTotal: 0,
        scanElapsed: 0,
        scanFound: true,
        scanDone: true,
        waypoints: [
          { x: from.x, y: 0, z: 0 },
          { x: seat.x, y: 0, z: 0 },
          { x: seat.x, y: seat.y ?? 0, z: seat.z },
        ],
      };
      this.seatSearchStats.filledFromStanding += 1;
    }
  }

  /** Advance one walking passenger; returns true when finished. */
  private updateWalker(p: ManagedPassenger, dt: number): boolean {
    const walk = p.walk;
    if (!walk) return true;
    if (walk.delay > 0) {
      walk.delay -= dt;
      // Wait standing (platform / seat) with idle sway.
      p.rig.applyStandingAnimation(this.elapsedSec, 0, 0);
      const transforms = p.rig.getBoneWorldTransforms();
      p.rig.syncVisualsToTransforms(transforms);
      this.physics.updateKinematicParts(p.handle, transforms, dt);
      return false;
    }
    const pos = p.rig.homePos;
    // Seat-search scan: pause just inside the door (z > -1.2 means
    // the door waypoint is reached), head sweeping the seat rows.
    if (walk.kind === 'board' && !walk.scanDone && walk.scanTotal > 0 && pos.z > -1.2) {
      walk.scanElapsed += dt;
      const progress = Math.min(1, walk.scanElapsed / walk.scanTotal);
      p.rig.applySeatScanAnimation(this.elapsedSec, progress, walk.scanFound);
      const transforms = p.rig.getBoneWorldTransforms();
      p.rig.syncSeatScan(transforms, progress, walk.scanFound);
      this.physics.updateKinematicParts(p.handle, transforms, dt);
      if (progress >= 1) walk.scanDone = true;
      return false;
    }
    const target = walk.waypoints[0];
    if (!target) return true;
    const dx = target.x - pos.x;
    const dz = target.z - pos.z;
    const dist = Math.hypot(dx, dz);
    const step = WALK_SPEED * p.behavior.walking.tempo * dt;
    let next: Vec3;
    let yaw = p.rig.homeYaw;
    if (dist <= step) {
      next = { ...target };
      walk.waypoints.shift();
      walk.phase += dist * 3.6;
    } else {
      next = {
        x: pos.x + (dx / dist) * step,
        y: pos.y + (target.y - pos.y) * (step / dist),
        z: pos.z + (dz / dist) * step,
      };
      yaw = Math.atan2(dx, dz);
      walk.phase += step * 3.6;
    }
    p.rig.setHome(next, yaw);
    p.rig.applyWalkingAnimation(this.elapsedSec, walk.phase);
    const transforms = p.rig.getBoneWorldTransforms();
    p.rig.syncWalking(transforms, walk.phase);
    this.physics.updateKinematicParts(p.handle, transforms, dt);
    return walk.waypoints.length === 0;
  }

  private finishWalk(p: ManagedPassenger): void {
    const walk = p.walk;
    if (!walk) return;
    if (walk.kind === 'alight') {
      this.removePassenger(p);
      return;
    }
    // Arrived at the slot: assume final pose/grip facing the slot yaw.
    const slot = PASSENGER_SLOTS[p.id];
    const next = this.rebuildPassenger(p, walk.finalPose, walk.finalGrip);
    next.rig.setHome({ x: slot.x, y: slot.y ?? 0, z: slot.z }, slot.yaw);
    next.state = 'standing';
    next.walk = null;
  }

  /** Grip / resistance info per passenger (tests, HUD, debugging). */
  getGripInfo(): Array<{
    id: number;
    poolId: number;
    pose: PoseType;
    grip: GripAssignment | null;
    stability: number;
    scoreMultiplier: number;
    state: PassengerState;
    destination: DestinationKind;
    behaviorIds: Record<string, string>;
  }> {
    return this.passengers.map((p) => ({
      id: p.id,
      poolId: p.poolId,
      pose: p.pose,
      grip: p.grip,
      stability: p.stability,
      scoreMultiplier: p.scoreMultiplier,
      state: p.state,
      destination: p.destination,
      behaviorIds: {
        boarding: p.behavior.boarding.id,
        idle: p.behavior.idle.id,
        walking: p.behavior.walking.id,
        unstable: p.behavior.unstable.id,
        getUp: p.behavior.getUp.id,
        sheepish: p.behavior.sheepish.id,
        collision: p.behavior.collision.id,
      },
    }));
  }

  getActiveRagdollCount(): number {
    return this.passengers.filter((p) => p.state === 'ragdoll').length;
  }

  getQueuedCount(): number {
    return this.passengers.filter((p) => p.state === 'queued').length;
  }

  /** Behaviour distribution snapshot (headless verification / HUD dev). */
  getBehaviorStats(): {
    onboard: number;
    unlockedVariants: number;
    activeVariantKinds: number;
    destinations: Record<string, number>;
    triggeredVariantKinds: number;
    triggered: Record<string, number>;
    seatSearch: { searched: number; found: number; failed: number; filledFromStanding: number };
    seatedCount: number;
    seatedSlots: number;
    seatedRatio: number;
  } {
    const destinations: Record<string, number> = {};
    const active = new Set<string>();
    for (const p of this.passengers) {
      destinations[p.destination] = (destinations[p.destination] ?? 0) + 1;
      for (const v of Object.values(p.behavior)) active.add(v.id);
    }
    const seatedSlots = PASSENGER_SLOTS.filter((s) => s.pose === 'seated').length;
    const seatedCount = this.passengers.filter(
      (p) => p.pose === 'seated' && p.walk?.kind !== 'alight',
    ).length;
    return {
      onboard: this.passengers.length,
      unlockedVariants: unlockedBehaviorCount(this.passengers.length),
      activeVariantKinds: active.size,
      destinations,
      triggeredVariantKinds: this.triggeredVariants.size,
      triggered: Object.fromEntries(this.triggeredVariants),
      seatSearch: { ...this.seatSearchStats },
      seatedCount,
      seatedSlots,
      seatedRatio: this.passengers.length
        ? Math.round((seatedCount / this.passengers.length) * 1000) / 1000
        : 0,
    };
  }

  private triggerUnstable(p: ManagedPassenger, strength = 1): void {
    if (p.state !== 'standing' || p.pose === 'seated') return;
    p.behavior = {
      ...p.behavior,
      unstable: pickBehaviorVariant(
        'unstable',
        Math.max(18, this.passengers.length),
        p.poolId * 23 + Math.floor(this.elapsedSec * 10),
      ),
    };
    p.rig.setBehavior(p.behavior);
    p.unstableDuration = (0.65 + Math.random() * 0.75) * Math.min(1.5, strength);
    p.unstableTimer = p.unstableDuration;
    this.noteVariant(p.behavior.unstable.id);
  }

  /**
   * Applies an inertial force impulse to all standing passengers.
   * Passengers whose forceRatio exceeds their stability fall into ragdoll (or queue if >= 16 active).
   */
  applyTrainInertialEvent(
    forceRatio: number,
    directionX: number,
    impulseMagnitudePerKg: number,
  ): { newlyKnocked: number } {
    let newlyKnocked = 0;

    // Sort candidates so least stable passengers get dynamic ragdoll slots first
    const standing = this.passengers
      .filter((p) => p.state === 'standing')
      .sort((a, b) => a.stability - b.stability);

    for (const p of standing) {
      const effectiveThreshold = p.stability * (0.85 + Math.random() * 0.28);
      if (forceRatio < effectiveThreshold) {
        // Near-miss: stagger / brace / windmill instead of falling.
        if (forceRatio > effectiveThreshold * 0.52 && Math.random() < 0.72) {
          this.triggerUnstable(p, forceRatio / Math.max(0.1, effectiveThreshold));
        }
        continue;
      }

      const excess = Math.max(0.25, forceRatio - effectiveThreshold * 0.55);
      const massFactor = 65 / p.massKg;
      const impulsePerKg: Vec3 = {
        x: directionX * impulseMagnitudePerKg * excess * massFactor * (0.85 + Math.random() * 0.35),
        y: (1.2 + Math.random() * 1.4) * excess,
        z: (Math.random() - 0.5) * 1.8 * excess,
      };
      const spin: Vec3 = {
        x: (Math.random() - 0.5) * 3.5,
        y: (Math.random() - 0.5) * 3.0,
        z: -directionX * (2.5 + Math.random() * 2.5),
      };

      this.triggerKnockdown(p, impulsePerKg, spin, 0);
      newlyKnocked++;
    }

    return { newlyKnocked };
  }

  private triggerKnockdown(
    p: ManagedPassenger,
    impulsePerKg: Vec3,
    spin: Vec3,
    chainDepth: number,
  ): void {
    p.chainDepth = chainDepth;
    p.unstableTimer = 0;
    p.behavior = {
      ...p.behavior,
      getUp: pickBehaviorVariant('getUp', Math.max(18, this.passengers.length), p.poolId * 29 + Math.floor(this.elapsedSec * 10)),
      sheepish: pickBehaviorVariant('sheepish', Math.max(18, this.passengers.length), p.poolId * 31 + Math.floor(this.elapsedSec * 10)),
      collision: pickBehaviorVariant('collision', Math.max(18, this.passengers.length), p.poolId * 37 + Math.floor(this.elapsedSec * 10)),
    };
    p.rig.setBehavior(p.behavior);
    const sitLonger = p.behavior.getUp.label.includes('坐地緩一下') ? 1.15 : 0;
    p.restSeconds = (RECOVERY_REST_SECONDS + sitLonger) / p.behavior.getUp.tempo;
    p.recoverSeconds = RECOVERY_LERP_SECONDS / Math.max(0.55, p.behavior.getUp.tempo);
    p.sheepishSeconds = SHEEPISH_SECONDS * (0.75 + p.behavior.sheepish.amplitude * 0.45);
    this.noteVariant(p.behavior.getUp.id);
    p.restTimer = 0;
    p.hasScoredLaunch = false;
    p.flashTimer = chainDepth > 0 ? 0.35 : 0;
    p.rig.setFlashHighlight(p.flashTimer > 0);

    if (this.getActiveRagdollCount() < MAX_DYNAMIC_RAGDOLLS) {
      this.activateRagdoll(p, impulsePerKg, spin);
    } else {
      // Tiered physics: delay dynamic activation until a slot frees up
      p.state = 'queued';
      p.pendingImpulse = impulsePerKg;
      p.pendingSpin = spin;
      p.queuedAtTime = this.elapsedSec;
    }
  }

  private activateRagdoll(
    p: ManagedPassenger,
    impulsePerKg: Vec3,
    spin: Vec3,
  ): void {
    const transforms = p.rig.getBoneWorldTransforms();
    p.state = 'ragdoll';
    p.pendingImpulse = null;
    p.pendingSpin = null;
    p.lastScoredPos = { ...transforms.torso.position };

    this.physics.setPassengerMode(p.handle, true, transforms);
    this.physics.applyInertialImpulse(p.handle, impulsePerKg, spin);
  }

  updatePreStep(dt: number, trainSwayZ: number, strapAngle = 0): void {
    this.elapsedSec += dt;

    // Promote queued passengers if dynamic slots opened up
    while (this.getActiveRagdollCount() < MAX_DYNAMIC_RAGDOLLS) {
      const nextQueued = this.passengers.find((p) => p.state === 'queued');
      if (!nextQueued) break;
      this.activateRagdoll(
        nextQueued,
        nextQueued.pendingImpulse ?? { x: 2.5, y: 1.0, z: 0 },
        nextQueued.pendingSpin ?? { x: 0, y: 0, z: -2 },
      );
    }

    // Walkers first (finishing one may remove/rebuild it).
    for (const p of [...this.passengers]) {
      if (p.state !== 'walking') continue;
      if (this.updateWalker(p, dt)) this.finishWalk(p);
    }

    for (const p of this.passengers) {
      if (p.flashTimer > 0) {
        p.flashTimer = Math.max(0, p.flashTimer - dt);
        if (p.flashTimer === 0) p.rig.setFlashHighlight(false);
      }

      if (p.state === 'standing') {
        if (p.unstableTimer > 0) {
          p.unstableTimer = Math.max(0, p.unstableTimer - dt);
          const progress = 1 - p.unstableTimer / Math.max(0.01, p.unstableDuration);
          p.rig.applyUnstableAnimation(this.elapsedSec, progress, strapAngle);
          const transforms = p.rig.getBoneWorldTransforms();
          p.rig.syncUnstable(transforms, progress);
          this.physics.updateKinematicParts(p.handle, transforms, dt);
        } else {
          p.rig.applyStandingAnimation(this.elapsedSec, trainSwayZ, strapAngle);
          const transforms = p.rig.getBoneWorldTransforms();
          p.rig.syncVisualsToTransforms(transforms);
          this.physics.updateKinematicParts(p.handle, transforms, dt);
        }
      } else if (p.state === 'queued') {
        // Stagger wobble while waiting for a physics ragdoll slot
        p.rig.applyStandingAnimation(this.elapsedSec * 2.4, trainSwayZ + Math.sin(this.elapsedSec * 24) * 0.6, strapAngle);
        const transforms = p.rig.getBoneWorldTransforms();
        p.rig.syncVisualsToTransforms(transforms);
        this.physics.updateKinematicParts(p.handle, transforms, dt);
      } else if (p.state === 'recovering') {
        p.recoverTimer += dt;
        const alpha = Math.min(1, dt * 8.5);
        p.rig.applyStandingAnimation(this.elapsedSec, trainSwayZ, strapAngle);
        const targets = p.rig.getBoneWorldTransforms();
        p.rig.lerpVisualsToward(targets, alpha);

        if (p.recoverTimer >= p.recoverSeconds) {
          // Up again — sheepishly grab the nearest handhold where they
          // landed instead of returning to the original slot.
          const spot = p.pendingRecovery;
          p.chainDepth = 0;
          if (spot) {
            const next = this.rebuildPassenger(p, spot.pose, spot.grip, spot.pos, spot.yaw);
            next.relocated = true;
            next.state = 'sheepish';
            next.sheepishTimer = 0;
            next.sheepishSeconds = p.sheepishSeconds;
            this.noteVariant(next.behavior.sheepish.id);
            next.pendingRecovery = null;
            const t2 = next.rig.getBoneWorldTransforms();
            next.rig.syncVisualsToTransforms(t2);
            this.physics.setPassengerMode(next.handle, false, t2);
          } else {
            p.state = 'standing';
            p.rig.syncVisualsToTransforms(targets);
            this.physics.setPassengerMode(p.handle, false, targets);
          }
        }
      } else if (p.state === 'sheepish') {
        // 悻悻然: head bowed, brushing clothes, one hand already on
        // the nearest handhold (grip IK), then settle into standing.
        p.sheepishTimer += dt;
        const progress = Math.min(1, p.sheepishTimer / p.sheepishSeconds);
        p.rig.applySheepishAnimation(this.elapsedSec, progress, strapAngle);
        const transforms = p.rig.getBoneWorldTransforms();
        p.rig.syncSheepish(transforms, progress);
        this.physics.updateKinematicParts(p.handle, transforms, dt);
        if (p.sheepishTimer >= p.sheepishSeconds) p.state = 'standing';
      }
    }
  }

  updatePostStep(dt: number): {
    scoreEvents: KnockdownScoreEvent[];
    chainKnockdowns: number;
    collisionEvents: CollisionVoiceEvent[];
  } {
    const scoreEvents: KnockdownScoreEvent[] = [];
    const collisionEvents: CollisionVoiceEvent[] = [];
    let chainKnockdowns = 0;

    // 1. Handle chain collisions from physics world
    const contacts = this.physics.drainChainContacts();
    for (const c of contacts) {
      const striker = this.byId.get(c.dynamicPassengerId);
      const victim = this.byId.get(c.standingPassengerId);
      if (!striker || !victim) continue;
      // Bumped into someone while falling: apology / scolding voices,
      // whether or not the victim goes down.
      if (c.impactSpeed > 1.1 && victim.state !== 'ragdoll') {
        const vp = victim.rig.homePos;
        const victimSpec = araPassengerForIndex(victim.poolId);
        const strikerSpec = araPassengerForIndex(striker.poolId);
        collisionEvents.push({
          strikerPoolId: striker.poolId,
          victimPoolId: victim.poolId,
          impactSpeed: c.impactSpeed,
          worldPos: { x: vp.x, y: 1.55, z: vp.z },
          victimLabel: victimSpec?.label ?? '',
          victimAgeYears: victimSpec?.ageYears ?? 35,
          strikerLabel: strikerSpec?.label ?? '',
          strikerAgeYears: strikerSpec?.ageYears ?? 35,
        });
        this.noteVariant(victim.behavior.collision.id);
        this.noteVariant(striker.behavior.collision.id);
        if (victim.state === 'standing') this.triggerUnstable(victim, Math.min(1.6, c.impactSpeed / 2));
      }
      if (victim.state !== 'standing') continue;
      // Gripping / seated passengers also resist being bowled over by a
      // flying neighbour: the impact must beat their stability tier.
      if (c.impactSpeed < 0.6 + victim.stability * 0.7) continue;

      const vel = this.physics.getPartLinearVelocity(striker.handle, 'torso');
      const speed = Math.max(1.5, Math.hypot(vel.x, vel.y, vel.z));
      const invSpeed = 1 / speed;
      const pushScale = Math.min(5.5, speed * 0.95);

      this.triggerKnockdown(
        victim,
        {
          x: vel.x * invSpeed * pushScale,
          y: 1.3 + Math.random() * 0.7,
          z: vel.z * invSpeed * pushScale + (Math.random() - 0.5) * 1.2,
        },
        {
          x: (Math.random() - 0.5) * 3,
          y: (Math.random() - 0.5) * 3,
          z: -Math.sign(vel.x || 1) * 3,
        },
        striker.chainDepth + 1,
      );
      chainKnockdowns++;
    }

    // 2. Sync dynamic ragdolls -> visual meshes, compute displacement score, check rest recovery
    for (const p of this.passengers) {
      if (p.state !== 'ragdoll') continue;

      const xfMap = {} as Record<RagdollPartKey, ReturnType<PhysicsWorld['getPartTransform']>>;
      for (const key of PART_KEYS) {
        xfMap[key] = this.physics.getPartTransform(p.handle, key);
      }
      p.rig.syncVisualsToTransforms(xfMap, 'ragdoll');

      const torsoPos = xfMap.torso.position;
      const vel = this.physics.getPartLinearVelocity(p.handle, 'torso');
      const speed = Math.hypot(vel.x, vel.y, vel.z);

      // Score displacement in meters once passenger flies meaningfully
      const dx = torsoPos.x - p.lastScoredPos.x;
      const dz = torsoPos.z - p.lastScoredPos.z;
      const stepDist = Math.hypot(dx, dz);

      if (stepDist >= 0.45) {
        const chainMultiplier =
          p.chainDepth > 0 ? Math.pow(2, Math.min(p.chainDepth, 3)) : 1;
        // Harder-to-topple passengers (gripping / seated) score more.
        const multiplier = chainMultiplier * p.scoreMultiplier;
        const points = Math.round(stepDist * 100 * multiplier);
        p.lastScoredPos = { ...torsoPos };
        p.hasScoredLaunch = true;
        scoreEvents.push({
          passengerId: p.id,
          points,
          distanceMeters: stepDist,
          chainMultiplier,
          scoreMultiplier: p.scoreMultiplier,
          worldPos: { x: torsoPos.x, y: torsoPos.y + 0.55, z: torsoPos.z },
        });
      }

      // Check resting state on floor/seats for 1.5s recovery
      if (speed < 0.35 && torsoPos.y < 1.05) {
        p.restTimer += dt;
        if (p.restTimer >= p.restSeconds) {
          // If knocked down without flying far, award a base knockdown score
          if (!p.hasScoredLaunch) {
            const chainMultiplier = p.chainDepth > 0 ? 2 : 1;
            scoreEvents.push({
              passengerId: p.id,
              points: Math.round(50 * chainMultiplier * p.scoreMultiplier),
              distanceMeters: 0.5,
              chainMultiplier,
              scoreMultiplier: p.scoreMultiplier,
              worldPos: { x: torsoPos.x, y: torsoPos.y + 0.55, z: torsoPos.z },
            });
          }
          p.state = 'recovering';
          p.recoverTimer = 0;
          p.restTimer = 0;
          // Stand up where they landed and grab the nearest free
          // handhold — no walking back to the original slot.
          const reserved = this.passengers
            .filter((q) => q !== p && q.grip && q.state !== 'ragdoll')
            .map((q) => q.grip as GripAssignment);
          p.pendingRecovery = findRecoverySpot(torsoPos, reserved);
          p.rig.setHome(p.pendingRecovery.pos, p.pendingRecovery.yaw);
          const standTargets = p.rig.getBoneWorldTransforms();
          this.physics.setPassengerMode(p.handle, false, standTargets);
        }
      } else {
        p.restTimer = Math.max(0, p.restTimer - dt * 0.5);
      }
    }

    return { scoreEvents, chainKnockdowns, collisionEvents };
  }

  clear(): void {
    for (const p of [...this.passengers]) {
      this.physics.removePassengerRagdoll(p.handle);
      this.rootGroup.remove(p.rig.visualGroup);
      p.rig.dispose();
    }
    this.passengers = [];
    this.byId.clear();
  }
}
