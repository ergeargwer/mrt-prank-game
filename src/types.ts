export type PhysicsEngineType = 'rapier' | 'jolt';

export type PoseType = 'grab' | 'phone' | 'idle' | 'seated';

export type PassengerState =
  | 'standing'
  | 'queued'
  | 'ragdoll'
  | 'recovering'
  | 'sheepish' // got up after a fall: head bowed, brushing clothes, grabbing nearest handhold
  | 'walking'; // boarding / alighting during a station dwell

/** Initial onboard density; exchanges keep the car within 18..40 (rush hour). */
export type PassengerCountOption = 20 | 28 | 36;

export type GameActionType = 'accelerate' | 'decelerate' | 'emergency';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface Transform {
  position: Vec3;
  rotation: Quat;
}

export type RagdollPartKey =
  | 'torso'
  | 'head'
  | 'leftUpperArm'
  | 'leftForearm'
  | 'rightUpperArm'
  | 'rightForearm'
  | 'leftThigh'
  | 'leftCalf'
  | 'rightThigh'
  | 'rightCalf';

export interface RagdollPartSpec {
  key: RagdollPartKey;
  shape: 'capsule' | 'sphere';
  radius: number;
  /** Half-height of the cylindrical middle section (0 for sphere). */
  halfHeight: number;
  /** Relative weight fraction (sums to ~1 across body). */
  massFraction: number;
  initialTransform: Transform;
}

export interface RagdollJointSpec {
  partA: RagdollPartKey;
  partB: RagdollPartKey;
  /** Anchor in partA local space. */
  anchorA: Vec3;
  /** Anchor in partB local space. */
  anchorB: Vec3;
  /** Half-cone swing limit in radians. */
  coneAngle: number;
  /** Twist half-angle limit in radians. */
  twistAngle: number;
}

export interface StaticColliderSpec {
  center: Vec3;
  halfExtents: Vec3;
  friction?: number;
  restitution?: number;
}

export interface ChainContactEvent {
  dynamicPassengerId: number;
  standingPassengerId: number;
  impactSpeed: number;
}

export interface GameStats {
  score: number;
  speedKmh: number;
  fps: number;
  physicsStepMs: number;
  engine: PhysicsEngineType;
  passengerCount: PassengerCountOption;
  totalKnockdowns: number;
  activeRagdolls: number;
  queuedRagdolls: number;
  maxChain: number;
}
