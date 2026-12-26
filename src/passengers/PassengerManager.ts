import * as THREE from 'three';
import type { PhysicsWorld, RagdollHandle } from '../physics';
import type {
  PassengerCountOption,
  PassengerState,
  PoseType,
  RagdollPartKey,
  Vec3,
} from '../types';
import { GNM_PASSENGER_COUNT, gnmMassKg, PassengerRig, randomAppearance } from './PassengerRig';
import { araPassengerForIndex } from './AraPassenger';
import {
  assignGrips,
  knockdownScoreMultiplier,
  sampleStability,
  type GripAssignment,
} from './GripPoints';

export const MAX_DYNAMIC_RAGDOLLS = 16;
const RECOVERY_REST_SECONDS = 1.5;
const RECOVERY_LERP_SECONDS = 0.5;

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

interface ManagedPassenger {
  id: number;
  rig: PassengerRig;
  handle: RagdollHandle;
  state: PassengerState;
  pose: PoseType;
  /** Handhold gripped while standing; raises stability and score value. */
  grip: GripAssignment | null;
  stability: number; // knockdown forceRatio threshold, ~0.22 .. 1.2
  scoreMultiplier: number;
  massKg: number;
  restTimer: number;
  recoverTimer: number;
  pendingImpulse: Vec3 | null;
  pendingSpin: Vec3 | null;
  queuedAtTime: number;
  chainDepth: number;
  lastScoredPos: Vec3;
  hasScoredLaunch: boolean;
  flashTimer: number;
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

export function generatePassengerLayout(count: PassengerCountOption): PassengerSlotInfo[] {
  // Hand-curated collision-free grid inside MRT aisle & door zones,
  // plus seated passengers on the benches (seat bays x -5.45/0/5.45,
  // bench centre |z| = 1.18, top y = 0.46; seated root y = 0.01 puts
  // the pelvis on the bench). Seated slots replace standing slots, so
  // totals stay 12/18/24: 4 seated at 12, 6 seated at 18/24. All
  // spawns are Ara models; seated ones use the procedural seated pose.
  // Poles are at (±2.6, ±0.52) and (0, ±0.82); seats occupy |z| >= 0.92.
  // Standing slots sit within arm reach of a strap ring (rails z=±0.46,
  // rings every 0.86m) or a pole so the grip IK can plant the palm on
  // the handhold; see GripPoints.assignGrips.
  const candidateSlots: PassengerSlotInfo[] = [
    { x: -5.1, z: -0.42, yaw: 0, pose: 'grab' },
    { x: -1.9, y: 0.01, z: -1.24, yaw: 0, pose: 'seated' },
    { x: 1.55, y: 0.01, z: -1.24, yaw: 0, pose: 'seated' },
    { x: -5.45, y: 0.01, z: -1.24, yaw: 0, pose: 'seated' },
    { x: -2.0, z: -0.44, yaw: 0, pose: 'grab' },
    { x: -1.9, z: 0.42, yaw: Math.PI, pose: 'phone' },
    { x: -0.95, z: -0.28, yaw: 0, pose: 'idle' },
    { x: -0.35, z: -0.44, yaw: 0, pose: 'grab' },
    { x: 0.55, z: 0.44, yaw: Math.PI, pose: 'grab' },
    { x: 1.0, z: -0.2, yaw: -Math.PI * 0.5, pose: 'phone' },
    { x: 5.45, y: 0.01, z: -1.24, yaw: 0, pose: 'seated' },
    { x: 2.0, z: 0.44, yaw: Math.PI, pose: 'grab' },
    { x: 3.2, z: -0.25, yaw: 0.4, pose: 'idle' },
    { x: 3.6, z: 0.44, yaw: Math.PI, pose: 'grab' },
    { x: 0.75, y: 0.01, z: 1.24, yaw: Math.PI, pose: 'seated' },
    { x: 5.0, z: 0.42, yaw: Math.PI, pose: 'grab' },
    // Extra slots for 18 & 24 stress-test densities
    { x: -4.7, z: 0.05, yaw: Math.PI * 0.5, pose: 'idle' },
    { x: -5.45, y: 0.01, z: 1.24, yaw: Math.PI, pose: 'seated' },
    { x: -2.55, z: 0.0, yaw: Math.PI * 0.5, pose: 'phone' },
    { x: 2.55, z: 0.0, yaw: -Math.PI * 0.5, pose: 'phone' },
    { x: -3.3, z: -0.45, yaw: 0, pose: 'grab' },
    { x: 1.35, z: 0.45, yaw: Math.PI, pose: 'grab' },
    { x: -0.15, z: 0.35, yaw: Math.PI * 0.85, pose: 'phone' },
    { x: 0.15, z: -0.35, yaw: -0.15, pose: 'idle' },
  ];

  // Spread across whole car cleanly even at 12 passengers
  if (count === 12) {
    return [
      candidateSlots[0],
      candidateSlots[1],
      candidateSlots[3],
      candidateSlots[4],
      candidateSlots[5],
      candidateSlots[7],
      candidateSlots[8],
      candidateSlots[10],
      candidateSlots[11],
      candidateSlots[12],
      candidateSlots[14],
      candidateSlots[15],
    ];
  }
  return candidateSlots.slice(0, count);
}

export class PassengerManager {
  readonly rootGroup = new THREE.Group();
  private passengers: ManagedPassenger[] = [];
  private byId = new Map<number, ManagedPassenger>();
  private physics: PhysicsWorld;
  private elapsedSec = 0;

  constructor(physics: PhysicsWorld) {
    this.physics = physics;
  }

  setPhysicsWorld(physics: PhysicsWorld): void {
    this.physics = physics;
  }

  spawnPassengers(count: PassengerCountOption): void {
    this.clear();
    const layout = generatePassengerLayout(count);
    // Assign handholds first: standing passengers near a strap ring or
    // pole grip it (IK palm contact), which raises their knockdown
    // resistance and score value. Seated passengers never grip.
    const grips = assignGrips(
      layout,
      layout.map((_, idx) => araPassengerForIndex(idx) !== null),
    );

    layout.forEach((slot, idx) => {
      const appearance = randomAppearance(idx);
      // All passengers (up to 24) are GNM-generated bodies; their geometry scale is
      // baked in, so pin the rig dimensions to the tuned default (1.0).
      const gnmIndex = idx < GNM_PASSENGER_COUNT ? idx : null;
      if (gnmIndex !== null) {
        appearance.heightScale = 1;
        appearance.widthScale = 1;
        appearance.massKg = gnmMassKg(gnmIndex);
      }
      // Every spawn is an Ara GLB passenger (GNM is load-failure
      // fallback only); slot pose drives the procedural seated/phone
      // overlay, grip IK and stability tiers as before.
      const araPassenger = araPassengerForIndex(idx);
      const pose: PoseType = slot.pose;
      if (araPassenger) appearance.massKg = araPassenger.massKg;
      const grip = grips[idx];
      const rig = new PassengerRig(
        { x: slot.x, y: slot.y ?? 0, z: slot.z },
        slot.yaw,
        pose,
        appearance,
        gnmIndex,
        araPassenger,
        grip,
      );
      this.rootGroup.add(rig.visualGroup);

      const handle = this.physics.createPassengerRagdoll(
        idx,
        appearance.massKg,
        rig.partSpecs,
        rig.jointSpecs,
      );

      const managed: ManagedPassenger = {
        id: idx,
        rig,
        handle,
        state: 'standing',
        pose,
        grip,
        stability: sampleStability(pose, grip),
        scoreMultiplier: knockdownScoreMultiplier(pose, grip),
        massKg: appearance.massKg,
        restTimer: 0,
        recoverTimer: 0,
        pendingImpulse: null,
        pendingSpin: null,
        queuedAtTime: 0,
        chainDepth: 0,
        lastScoredPos: { x: slot.x, y: 0.9, z: slot.z },
        hasScoredLaunch: false,
        flashTimer: 0,
      };
      this.passengers.push(managed);
      this.byId.set(idx, managed);
    });
  }

  /** Grip / resistance info per passenger (tests, HUD, debugging). */
  getGripInfo(): Array<{
    id: number;
    pose: PoseType;
    grip: GripAssignment | null;
    stability: number;
    scoreMultiplier: number;
    state: PassengerState;
  }> {
    return this.passengers.map((p) => ({
      id: p.id,
      pose: p.pose,
      grip: p.grip,
      stability: p.stability,
      scoreMultiplier: p.scoreMultiplier,
      state: p.state,
    }));
  }

  getActiveRagdollCount(): number {
    let n = 0;
    for (const p of this.passengers) {
      if (p.state === 'ragdoll') n++;
    }
    return n;
  }

  getQueuedCount(): number {
    let n = 0;
    for (const p of this.passengers) {
      if (p.state === 'queued') n++;
    }
    return n;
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
      if (forceRatio < effectiveThreshold) continue;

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

    for (const p of this.passengers) {
      if (p.flashTimer > 0) {
        p.flashTimer = Math.max(0, p.flashTimer - dt);
        if (p.flashTimer === 0) p.rig.setFlashHighlight(false);
      }

      if (p.state === 'standing') {
        p.rig.applyStandingAnimation(this.elapsedSec, trainSwayZ, strapAngle);
        const transforms = p.rig.getBoneWorldTransforms();
        p.rig.syncVisualsToTransforms(transforms);
        this.physics.updateKinematicParts(p.handle, transforms, dt);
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

        if (p.recoverTimer >= RECOVERY_LERP_SECONDS) {
          p.state = 'standing';
          p.chainDepth = 0;
          p.rig.syncVisualsToTransforms(targets);
          this.physics.setPassengerMode(p.handle, false, targets);
        }
      }
    }
  }

  updatePostStep(dt: number): {
    scoreEvents: KnockdownScoreEvent[];
    chainKnockdowns: number;
  } {
    const scoreEvents: KnockdownScoreEvent[] = [];
    let chainKnockdowns = 0;

    // 1. Handle chain collisions from physics world
    const contacts = this.physics.drainChainContacts();
    for (const c of contacts) {
      const striker = this.byId.get(c.dynamicPassengerId);
      const victim = this.byId.get(c.standingPassengerId);
      if (!striker || !victim || victim.state !== 'standing') continue;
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
        if (p.restTimer >= RECOVERY_REST_SECONDS) {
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
          const standTargets = p.rig.getBoneWorldTransforms();
          this.physics.setPassengerMode(p.handle, false, standTargets);
        }
      } else {
        p.restTimer = Math.max(0, p.restTimer - dt * 0.5);
      }
    }

    return { scoreEvents, chainKnockdowns };
  }

  clear(): void {
    for (const p of this.passengers) {
      this.physics.removePassengerRagdoll(p.handle);
      this.rootGroup.remove(p.rig.visualGroup);
      p.rig.dispose();
    }
    this.passengers = [];
    this.byId.clear();
  }
}
