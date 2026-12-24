import RAPIER from '@dimforge/rapier3d-compat';
import type {
  ChainContactEvent,
  RagdollJointSpec,
  RagdollPartKey,
  RagdollPartSpec,
  StaticColliderSpec,
  Transform,
  Vec3,
} from '../types';
import type { PhysicsWorld, RagdollHandle } from './PhysicsWorld';

interface RapierPartEntry {
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  mass: number;
}

interface RapierRagdollRecord {
  passengerId: number;
  isDynamic: boolean;
  parts: Map<RagdollPartKey, RapierPartEntry>;
  joints: RAPIER.ImpulseJoint[];
}

const STATIC_GROUP = (0x0001 << 16) | 0xffff;
const PASSENGER_GROUP = (0x0002 << 16) | 0xffff;

export class RapierPhysicsWorld implements PhysicsWorld {
  readonly engineType = 'rapier' as const;
  readonly displayName = 'Rapier3D (WASM)';

  private world!: RAPIER.World;
  private eventQueue!: RAPIER.EventQueue;
  private ragdolls = new Map<number, RapierRagdollRecord>();
  private colliderToPassenger = new Map<number, number>();
  private pendingChainContacts: ChainContactEvent[] = [];

  async init(): Promise<void> {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.numSolverIterations = 8;
    this.world.numInternalPgsIterations = 2;
    this.eventQueue = new RAPIER.EventQueue(true);
  }

  createStaticBox(spec: StaticColliderSpec): void {
    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(
      spec.center.x,
      spec.center.y,
      spec.center.z,
    );
    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.cuboid(
      spec.halfExtents.x,
      spec.halfExtents.y,
      spec.halfExtents.z,
    )
      .setFriction(spec.friction ?? 0.65)
      .setRestitution(spec.restitution ?? 0.15)
      .setCollisionGroups(STATIC_GROUP);
    this.world.createCollider(colliderDesc, body);
  }

  createPassengerRagdoll(
    passengerId: number,
    totalMass: number,
    parts: RagdollPartSpec[],
    joints: RagdollJointSpec[],
  ): RagdollHandle {
    const partMap = new Map<RagdollPartKey, RapierPartEntry>();

    for (const part of parts) {
      const partMass = Math.max(0.4, totalMass * part.massFraction);
      const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(
          part.initialTransform.position.x,
          part.initialTransform.position.y,
          part.initialTransform.position.z,
        )
        .setRotation(part.initialTransform.rotation)
        .setLinearDamping(0.35)
        .setAngularDamping(2.2);

      const body = this.world.createRigidBody(bodyDesc);

      const colliderDesc =
        part.shape === 'sphere'
          ? RAPIER.ColliderDesc.ball(part.radius)
          : RAPIER.ColliderDesc.capsule(part.halfHeight, part.radius);

      colliderDesc
        .setMass(partMass)
        .setFriction(0.6)
        .setRestitution(0.18)
        .setCollisionGroups(PASSENGER_GROUP)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);

      const collider = this.world.createCollider(colliderDesc, body);
      this.colliderToPassenger.set(collider.handle, passengerId);

      partMap.set(part.key, { body, collider, mass: partMass });
    }

    const jointHandles: RAPIER.ImpulseJoint[] = [];
    for (const j of joints) {
      const entryA = partMap.get(j.partA);
      const entryB = partMap.get(j.partB);
      if (!entryA || !entryB) continue;

      const jointData = RAPIER.JointData.spherical(j.anchorA, j.anchorB);
      const joint = this.world.createImpulseJoint(
        jointData,
        entryA.body,
        entryB.body,
        true,
      );
      joint.setContactsEnabled(false);
      jointHandles.push(joint);
    }

    this.ragdolls.set(passengerId, {
      passengerId,
      isDynamic: false,
      parts: partMap,
      joints: jointHandles,
    });

    return { passengerId };
  }

  removePassengerRagdoll(handle: RagdollHandle): void {
    const rec = this.ragdolls.get(handle.passengerId);
    if (!rec) return;

    for (const joint of rec.joints) {
      this.world.removeImpulseJoint(joint, false);
    }
    for (const entry of rec.parts.values()) {
      this.colliderToPassenger.delete(entry.collider.handle);
      this.world.removeRigidBody(entry.body);
    }
    this.ragdolls.delete(handle.passengerId);
  }

  setPassengerMode(
    handle: RagdollHandle,
    dynamic: boolean,
    partTransforms: Record<RagdollPartKey, Transform>,
  ): void {
    const rec = this.ragdolls.get(handle.passengerId);
    if (!rec) return;
    rec.isDynamic = dynamic;

    for (const [key, entry] of rec.parts.entries()) {
      const xf = partTransforms[key];
      entry.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
      entry.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
      entry.body.setTranslation(xf.position, false);
      entry.body.setRotation(xf.rotation, false);

      if (dynamic) {
        entry.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      } else {
        entry.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, false);
        entry.body.setNextKinematicTranslation(xf.position);
        entry.body.setNextKinematicRotation(xf.rotation);
      }
    }
  }

  updateKinematicParts(
    handle: RagdollHandle,
    partTransforms: Record<RagdollPartKey, Transform>,
    _dt: number,
  ): void {
    const rec = this.ragdolls.get(handle.passengerId);
    if (!rec || rec.isDynamic) return;

    for (const [key, entry] of rec.parts.entries()) {
      const xf = partTransforms[key];
      entry.body.setNextKinematicTranslation(xf.position);
      entry.body.setNextKinematicRotation(xf.rotation);
    }
  }

  applyInertialImpulse(
    handle: RagdollHandle,
    impulsePerKg: Vec3,
    spinJitter?: Vec3,
  ): void {
    const rec = this.ragdolls.get(handle.passengerId);
    if (!rec || !rec.isDynamic) return;

    for (const [key, entry] of rec.parts.entries()) {
      // Upper body slightly more responsive to rotational whip
      const whipScale = key === 'head' || key.includes('Arm') ? 1.18 : 1.0;
      entry.body.applyImpulse(
        {
          x: impulsePerKg.x * entry.mass * whipScale,
          y: impulsePerKg.y * entry.mass * whipScale,
          z: impulsePerKg.z * entry.mass * whipScale,
        },
        true,
      );
      if (spinJitter && key === 'torso') {
        entry.body.applyTorqueImpulse(
          {
            x: spinJitter.x * entry.mass,
            y: spinJitter.y * entry.mass,
            z: spinJitter.z * entry.mass,
          },
          true,
        );
      }
    }
  }

  getPartTransform(handle: RagdollHandle, part: RagdollPartKey): Transform {
    const rec = this.ragdolls.get(handle.passengerId);
    const entry = rec?.parts.get(part);
    if (!entry) {
      return { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
    }
    const t = entry.body.translation();
    const r = entry.body.rotation();
    return {
      position: { x: t.x, y: t.y, z: t.z },
      rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
    };
  }

  getPartLinearVelocity(handle: RagdollHandle, part: RagdollPartKey): Vec3 {
    const rec = this.ragdolls.get(handle.passengerId);
    const entry = rec?.parts.get(part);
    if (!entry) return { x: 0, y: 0, z: 0 };
    const v = entry.body.linvel();
    return { x: v.x, y: v.y, z: v.z };
  }

  drainChainContacts(): ChainContactEvent[] {
    const out = this.pendingChainContacts;
    this.pendingChainContacts = [];
    return out;
  }

  step(dt: number): number {
    const t0 = performance.now();
    this.world.timestep = Math.min(Math.max(dt, 1 / 120), 1 / 30);
    this.world.step(this.eventQueue);

    this.eventQueue.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      const p1 = this.colliderToPassenger.get(h1);
      const p2 = this.colliderToPassenger.get(h2);
      if (p1 === undefined || p2 === undefined || p1 === p2) return;

      const r1 = this.ragdolls.get(p1);
      const r2 = this.ragdolls.get(p2);
      if (!r1 || !r2) return;

      if (r1.isDynamic && !r2.isDynamic) {
        const torsoVel = this.getPartLinearVelocity({ passengerId: p1 }, 'torso');
        const speed = Math.hypot(torsoVel.x, torsoVel.y, torsoVel.z);
        this.pendingChainContacts.push({
          dynamicPassengerId: p1,
          standingPassengerId: p2,
          impactSpeed: speed,
        });
      } else if (r2.isDynamic && !r1.isDynamic) {
        const torsoVel = this.getPartLinearVelocity({ passengerId: p2 }, 'torso');
        const speed = Math.hypot(torsoVel.x, torsoVel.y, torsoVel.z);
        this.pendingChainContacts.push({
          dynamicPassengerId: p2,
          standingPassengerId: p1,
          impactSpeed: speed,
        });
      }
    });

    return performance.now() - t0;
  }

  dispose(): void {
    this.ragdolls.clear();
    this.colliderToPassenger.clear();
    this.pendingChainContacts = [];
    this.eventQueue?.free();
    this.world?.free();
  }
}
