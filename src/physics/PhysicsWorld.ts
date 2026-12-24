import type {
  ChainContactEvent,
  PhysicsEngineType,
  RagdollJointSpec,
  RagdollPartKey,
  RagdollPartSpec,
  StaticColliderSpec,
  Transform,
  Vec3,
} from '../types';

export interface RagdollHandle {
  readonly passengerId: number;
}

/**
 * Unified physics world abstraction shared by Rapier and Jolt backends.
 * Game logic talks exclusively to this interface.
 */
export interface PhysicsWorld {
  readonly engineType: PhysicsEngineType;
  readonly displayName: string;

  init(): Promise<void>;

  createStaticBox(spec: StaticColliderSpec): void;

  createPassengerRagdoll(
    passengerId: number,
    totalMass: number,
    parts: RagdollPartSpec[],
    joints: RagdollJointSpec[],
  ): RagdollHandle;

  removePassengerRagdoll(handle: RagdollHandle): void;

  /**
   * Switches a passenger ragdoll between kinematic animation mode and dynamic ragdoll mode.
   */
  setPassengerMode(
    handle: RagdollHandle,
    dynamic: boolean,
    partTransforms: Record<RagdollPartKey, Transform>,
  ): void;

  /**
   * Updates kinematic rigid bodies to follow animated bone transforms while standing.
   */
  updateKinematicParts(
    handle: RagdollHandle,
    partTransforms: Record<RagdollPartKey, Transform>,
    dt: number,
  ): void;

  /**
   * Applies an inertial impulse (scaled per part mass) plus optional angular jitter.
   */
  applyInertialImpulse(
    handle: RagdollHandle,
    impulsePerKg: Vec3,
    spinJitter?: Vec3,
  ): void;

  getPartTransform(handle: RagdollHandle, part: RagdollPartKey): Transform;

  getPartLinearVelocity(handle: RagdollHandle, part: RagdollPartKey): Vec3;

  /**
   * Drains collision events where a dynamic ragdoll struck a standing kinematic passenger.
   */
  drainChainContacts(): ChainContactEvent[];

  /**
   * Advances simulation by dt seconds and returns elapsed CPU step time in ms.
   */
  step(dt: number): number;

  dispose(): void;
}
