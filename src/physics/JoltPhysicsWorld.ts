import initJolt from 'jolt-physics';
import type JoltNS from 'jolt-physics';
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

type JoltModule = typeof JoltNS;

const LAYER_NON_MOVING = 0;
const LAYER_MOVING = 1;
const NUM_OBJECT_LAYERS = 2;

const PART_INDEX: Record<RagdollPartKey, number> = {
  torso: 0,
  head: 1,
  leftUpperArm: 2,
  leftForearm: 3,
  rightUpperArm: 4,
  rightForearm: 5,
  leftThigh: 6,
  leftCalf: 7,
  rightThigh: 8,
  rightCalf: 9,
};

interface JoltPartEntry {
  bodyId: JoltNS.BodyID;
  mass: number;
}

interface JoltRagdollRecord {
  passengerId: number;
  isDynamic: boolean;
  parts: Map<RagdollPartKey, JoltPartEntry>;
  constraints: JoltNS.TwoBodyConstraint[];
}

export class JoltPhysicsWorld implements PhysicsWorld {
  readonly engineType = 'jolt' as const;
  readonly displayName = 'Jolt Physics (WASM)';

  private Jolt!: JoltModule;
  private joltInterface!: JoltNS.JoltInterface;
  private physicsSystem!: JoltNS.PhysicsSystem;
  private bodyInterface!: JoltNS.BodyInterface;
  private groupFilter!: JoltNS.GroupFilterTable;
  private contactListener!: JoltNS.ContactListenerJS;
  private staticBodyIds: JoltNS.BodyID[] = [];
  private ragdolls = new Map<number, JoltRagdollRecord>();
  private pendingChainContacts: ChainContactEvent[] = [];

  // Reusable scratch objects to prevent WASM heap allocations per frame
  private scratchRVec3!: JoltNS.RVec3;
  private scratchVec3!: JoltNS.Vec3;
  private scratchQuat!: JoltNS.Quat;
  private scratchZeroVec!: JoltNS.Vec3;

  async init(): Promise<void> {
    const Jolt = await initJolt();
    this.Jolt = Jolt;

    const settings = new Jolt.JoltSettings();
    settings.mMaxBodies = 1024;
    settings.mMaxBodyPairs = 2048;
    settings.mMaxContactConstraints = 2048;

    const bpInterface = new Jolt.BroadPhaseLayerInterfaceTable(NUM_OBJECT_LAYERS, 2);
    const bp0 = new Jolt.BroadPhaseLayer(0);
    const bp1 = new Jolt.BroadPhaseLayer(1);
    bpInterface.MapObjectToBroadPhaseLayer(LAYER_NON_MOVING, bp0);
    bpInterface.MapObjectToBroadPhaseLayer(LAYER_MOVING, bp1);
    Jolt.destroy(bp0);
    Jolt.destroy(bp1);

    const objectLayerFilter = new Jolt.ObjectLayerPairFilterTable(NUM_OBJECT_LAYERS);
    objectLayerFilter.DisableCollision(LAYER_NON_MOVING, LAYER_NON_MOVING);
    objectLayerFilter.EnableCollision(LAYER_MOVING, LAYER_NON_MOVING);
    objectLayerFilter.EnableCollision(LAYER_MOVING, LAYER_MOVING);

    const bpFilter = new Jolt.ObjectVsBroadPhaseLayerFilterTable(
      bpInterface,
      2,
      objectLayerFilter,
      NUM_OBJECT_LAYERS,
    );

    settings.mBroadPhaseLayerInterface = bpInterface;
    settings.mObjectLayerPairFilter = objectLayerFilter;
    settings.mObjectVsBroadPhaseLayerFilter = bpFilter;

    this.joltInterface = new Jolt.JoltInterface(settings);
    Jolt.destroy(settings);

    this.physicsSystem = this.joltInterface.GetPhysicsSystem();
    const gravity = new Jolt.Vec3(0, -9.81, 0);
    this.physicsSystem.SetGravity(gravity);
    Jolt.destroy(gravity);

    this.bodyInterface = this.physicsSystem.GetBodyInterface();

    // Shared GroupFilterTable for 10 ragdoll subparts:
    // Parts with different GroupID (different passengers) always collide;
    // Parts within the same GroupID disable intra-ragdoll self-collisions to prevent jitter.
    this.groupFilter = new Jolt.GroupFilterTable(10);
    this.groupFilter.AddRef();
    for (let i = 0; i < 10; i++) {
      for (let j = i + 1; j < 10; j++) {
        this.groupFilter.DisableCollision(i, j);
      }
    }

    // Setup ContactListener for dynamic-vs-standing chain knockdowns
    const listener = new Jolt.ContactListenerJS();
    listener.OnContactValidate = () => Jolt.ValidateResult_AcceptAllContactsForThisBodyPair;
    listener.OnContactAdded = (body1Ptr: number, body2Ptr: number) => {
      const b1 = Jolt.wrapPointer(body1Ptr, Jolt.Body);
      const b2 = Jolt.wrapPointer(body2Ptr, Jolt.Body);
      const u1 = b1.GetUserData();
      const u2 = b2.GetUserData();
      if (u1 <= 0 || u2 <= 0 || u1 === u2) return;

      const p1 = u1 - 1;
      const p2 = u2 - 1;
      const d1 = b1.IsDynamic();
      const d2 = b2.IsDynamic();

      if (d1 && !d2) {
        const vel = b1.GetLinearVelocity();
        this.pendingChainContacts.push({
          dynamicPassengerId: p1,
          standingPassengerId: p2,
          impactSpeed: vel.Length(),
        });
      } else if (d2 && !d1) {
        const vel = b2.GetLinearVelocity();
        this.pendingChainContacts.push({
          dynamicPassengerId: p2,
          standingPassengerId: p1,
          impactSpeed: vel.Length(),
        });
      }
    };
    listener.OnContactPersisted = () => {};
    listener.OnContactRemoved = () => {};
    this.contactListener = listener;
    this.physicsSystem.SetContactListener(listener);

    this.scratchRVec3 = new Jolt.RVec3(0, 0, 0);
    this.scratchVec3 = new Jolt.Vec3(0, 0, 0);
    this.scratchQuat = new Jolt.Quat(0, 0, 0, 1);
    this.scratchZeroVec = new Jolt.Vec3(0, 0, 0);
  }

  createStaticBox(spec: StaticColliderSpec): void {
    const Jolt = this.Jolt;
    const halfExt = new Jolt.Vec3(
      spec.halfExtents.x,
      spec.halfExtents.y,
      spec.halfExtents.z,
    );
    // Jolt Box 預設 convex radius 為 0.05，必須小於最小 half extent；
    // 扶手桿 half extent 只有 0.03，未指定會建立無效 shape，
    // 之後 CreateAndAddBody 會在 WASM 內 memory access out of bounds。
    const minHalfExtent = Math.min(
      spec.halfExtents.x,
      spec.halfExtents.y,
      spec.halfExtents.z,
    );
    const convexRadius = Math.min(0.05, minHalfExtent * 0.9);
    const shapeSettings = new Jolt.BoxShapeSettings(halfExt, convexRadius);
    Jolt.destroy(halfExt);

    const shapeResult = shapeSettings.Create();
    if (shapeResult.HasError()) {
      const message = String(shapeResult.GetError());
      Jolt.destroy(shapeSettings);
      throw new Error(`Jolt static box shape 建立失敗: ${message}`);
    }
    const shape = shapeResult.Get();
    Jolt.destroy(shapeSettings);

    const pos = new Jolt.RVec3(spec.center.x, spec.center.y, spec.center.z);
    const rot = new Jolt.Quat(0, 0, 0, 1);
    const bodySettings = new Jolt.BodyCreationSettings(
      shape,
      pos,
      rot,
      Jolt.EMotionType_Static,
      LAYER_NON_MOVING,
    );
    bodySettings.mFriction = spec.friction ?? 0.65;
    bodySettings.mRestitution = spec.restitution ?? 0.15;
    bodySettings.mUserData = 0;

    const rawBodyId = this.bodyInterface.CreateAndAddBody(
      bodySettings,
      Jolt.EActivation_DontActivate,
    );
    const bodyId = new Jolt.BodyID(rawBodyId.GetIndexAndSequenceNumber());
    this.staticBodyIds.push(bodyId);

    Jolt.destroy(bodySettings);
    Jolt.destroy(pos);
    Jolt.destroy(rot);
  }

  createPassengerRagdoll(
    passengerId: number,
    totalMass: number,
    parts: RagdollPartSpec[],
    joints: RagdollJointSpec[],
  ): RagdollHandle {
    const Jolt = this.Jolt;
    const partMap = new Map<RagdollPartKey, JoltPartEntry>();
    const groupId = passengerId + 1;

    for (const part of parts) {
      const partMass = Math.max(0.4, totalMass * part.massFraction);
      const shapeSettings =
        part.shape === 'sphere'
          ? new Jolt.SphereShapeSettings(part.radius)
          : new Jolt.CapsuleShapeSettings(part.halfHeight, part.radius);

      const shapeResult = shapeSettings.Create();
      if (shapeResult.HasError()) {
        const message = String(shapeResult.GetError());
        Jolt.destroy(shapeSettings);
        throw new Error(`Jolt ragdoll shape 建立失敗 (${part.key}): ${message}`);
      }
      const shape = shapeResult.Get();
      Jolt.destroy(shapeSettings);

      const pos = new Jolt.RVec3(
        part.initialTransform.position.x,
        part.initialTransform.position.y,
        part.initialTransform.position.z,
      );
      const rot = new Jolt.Quat(
        part.initialTransform.rotation.x,
        part.initialTransform.rotation.y,
        part.initialTransform.rotation.z,
        part.initialTransform.rotation.w,
      );

      const bodySettings = new Jolt.BodyCreationSettings(
        shape,
        pos,
        rot,
        Jolt.EMotionType_Kinematic,
        LAYER_MOVING,
      );
      bodySettings.mAllowDynamicOrKinematic = true;
      bodySettings.mCollideKinematicVsNonDynamic = false;
      bodySettings.mFriction = 0.6;
      bodySettings.mRestitution = 0.18;
      bodySettings.mLinearDamping = 0.35;
      bodySettings.mAngularDamping = 0.85;
      bodySettings.mUserData = groupId;
      bodySettings.mOverrideMassProperties =
        Jolt.EOverrideMassProperties_CalculateInertia;
      bodySettings.mMassPropertiesOverride.mMass = partMass;

      const collisionGroup = new Jolt.CollisionGroup(
        this.groupFilter,
        groupId,
        PART_INDEX[part.key],
      );
      bodySettings.mCollisionGroup = collisionGroup;

      const rawBodyId = this.bodyInterface.CreateAndAddBody(
        bodySettings,
        Jolt.EActivation_DontActivate,
      );
      const bodyId = new Jolt.BodyID(rawBodyId.GetIndexAndSequenceNumber());

      Jolt.destroy(collisionGroup);
      Jolt.destroy(bodySettings);
      Jolt.destroy(pos);
      Jolt.destroy(rot);

      partMap.set(part.key, { bodyId, mass: partMass });
    }

    const constraints: JoltNS.TwoBodyConstraint[] = [];
    for (const j of joints) {
      const entryA = partMap.get(j.partA);
      const entryB = partMap.get(j.partB);
      if (!entryA || !entryB) continue;

      const cSettings = new Jolt.SwingTwistConstraintSettings();
      cSettings.mSpace = Jolt.EConstraintSpace_LocalToBodyCOM;
      const p1 = new Jolt.RVec3(j.anchorA.x, j.anchorA.y, j.anchorA.z);
      const p2 = new Jolt.RVec3(j.anchorB.x, j.anchorB.y, j.anchorB.z);
      const twistAxis = new Jolt.Vec3(0, 1, 0);
      const planeAxis = new Jolt.Vec3(1, 0, 0);

      cSettings.mPosition1 = p1;
      cSettings.mPosition2 = p2;
      cSettings.mTwistAxis1 = twistAxis;
      cSettings.mTwistAxis2 = twistAxis;
      cSettings.mPlaneAxis1 = planeAxis;
      cSettings.mPlaneAxis2 = planeAxis;
      cSettings.mSwingType = Jolt.ESwingType_Cone;
      cSettings.mNormalHalfConeAngle = j.coneAngle;
      cSettings.mPlaneHalfConeAngle = j.coneAngle;
      cSettings.mTwistMinAngle = -j.twistAngle;
      cSettings.mTwistMaxAngle = j.twistAngle;
      cSettings.mMaxFrictionTorque = 0.45;

      const constraint = this.bodyInterface.CreateConstraint(
        cSettings,
        entryA.bodyId,
        entryB.bodyId,
      );
      constraint.SetEnabled(false);
      this.physicsSystem.AddConstraint(constraint);
      constraints.push(constraint);

      Jolt.destroy(p1);
      Jolt.destroy(p2);
      Jolt.destroy(twistAxis);
      Jolt.destroy(planeAxis);
      Jolt.destroy(cSettings);
    }

    this.ragdolls.set(passengerId, {
      passengerId,
      isDynamic: false,
      parts: partMap,
      constraints,
    });

    return { passengerId };
  }

  removePassengerRagdoll(handle: RagdollHandle): void {
    const rec = this.ragdolls.get(handle.passengerId);
    if (!rec) return;

    for (const c of rec.constraints) {
      this.physicsSystem.RemoveConstraint(c);
    }
    for (const entry of rec.parts.values()) {
      this.bodyInterface.RemoveBody(entry.bodyId);
      this.bodyInterface.DestroyBody(entry.bodyId);
      this.Jolt.destroy(entry.bodyId);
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
    const Jolt = this.Jolt;
    rec.isDynamic = dynamic;

    for (const [key, entry] of rec.parts.entries()) {
      const xf = partTransforms[key];
      this.scratchRVec3.Set(xf.position.x, xf.position.y, xf.position.z);
      this.scratchQuat.Set(
        xf.rotation.x,
        xf.rotation.y,
        xf.rotation.z,
        xf.rotation.w,
      );

      this.bodyInterface.SetLinearVelocity(entry.bodyId, this.scratchZeroVec);
      this.bodyInterface.SetAngularVelocity(entry.bodyId, this.scratchZeroVec);
      this.bodyInterface.SetPositionAndRotation(
        entry.bodyId,
        this.scratchRVec3,
        this.scratchQuat,
        dynamic ? Jolt.EActivation_Activate : Jolt.EActivation_DontActivate,
      );
      this.bodyInterface.SetMotionType(
        entry.bodyId,
        dynamic ? Jolt.EMotionType_Dynamic : Jolt.EMotionType_Kinematic,
        dynamic ? Jolt.EActivation_Activate : Jolt.EActivation_DontActivate,
      );
    }

    for (const c of rec.constraints) {
      c.SetEnabled(dynamic);
    }
  }

  updateKinematicParts(
    handle: RagdollHandle,
    partTransforms: Record<RagdollPartKey, Transform>,
    dt: number,
  ): void {
    const rec = this.ragdolls.get(handle.passengerId);
    if (!rec || rec.isDynamic) return;
    const stepDt = Math.max(dt, 1 / 120);

    for (const [key, entry] of rec.parts.entries()) {
      const xf = partTransforms[key];
      this.scratchRVec3.Set(xf.position.x, xf.position.y, xf.position.z);
      this.scratchQuat.Set(
        xf.rotation.x,
        xf.rotation.y,
        xf.rotation.z,
        xf.rotation.w,
      );
      this.bodyInterface.MoveKinematic(
        entry.bodyId,
        this.scratchRVec3,
        this.scratchQuat,
        stepDt,
      );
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
      const whipScale = key === 'head' || key.includes('Arm') ? 1.18 : 1.0;
      this.scratchVec3.Set(
        impulsePerKg.x * entry.mass * whipScale,
        impulsePerKg.y * entry.mass * whipScale,
        impulsePerKg.z * entry.mass * whipScale,
      );
      this.bodyInterface.AddImpulse(entry.bodyId, this.scratchVec3);

      if (spinJitter && key === 'torso') {
        this.scratchVec3.Set(
          spinJitter.x * 0.4,
          spinJitter.y * 0.4,
          spinJitter.z * 0.4,
        );
        this.bodyInterface.SetAngularVelocity(entry.bodyId, this.scratchVec3);
      }
    }
  }

  getPartTransform(handle: RagdollHandle, part: RagdollPartKey): Transform {
    const rec = this.ragdolls.get(handle.passengerId);
    const entry = rec?.parts.get(part);
    if (!entry) {
      return { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
    }
    const p = this.bodyInterface.GetPosition(entry.bodyId);
    const r = this.bodyInterface.GetRotation(entry.bodyId);
    return {
      position: { x: p.GetX(), y: p.GetY(), z: p.GetZ() },
      rotation: { x: r.GetX(), y: r.GetY(), z: r.GetZ(), w: r.GetW() },
    };
  }

  getPartLinearVelocity(handle: RagdollHandle, part: RagdollPartKey): Vec3 {
    const rec = this.ragdolls.get(handle.passengerId);
    const entry = rec?.parts.get(part);
    if (!entry) return { x: 0, y: 0, z: 0 };
    const v = this.bodyInterface.GetLinearVelocity(entry.bodyId);
    return { x: v.GetX(), y: v.GetY(), z: v.GetZ() };
  }

  drainChainContacts(): ChainContactEvent[] {
    const out = this.pendingChainContacts;
    this.pendingChainContacts = [];
    return out;
  }

  step(dt: number): number {
    const t0 = performance.now();
    const clampedDt = Math.min(Math.max(dt, 1 / 120), 1 / 30);
    const subSteps = clampedDt > 1 / 55 ? 2 : 1;
    this.joltInterface.Step(clampedDt, subSteps);
    return performance.now() - t0;
  }

  dispose(): void {
    const Jolt = this.Jolt;
    if (!Jolt) return;

    for (const id of [...this.ragdolls.keys()]) {
      this.removePassengerRagdoll({ passengerId: id });
    }
    for (const bodyId of this.staticBodyIds) {
      this.bodyInterface.RemoveBody(bodyId);
      this.bodyInterface.DestroyBody(bodyId);
      Jolt.destroy(bodyId);
    }
    this.staticBodyIds = [];

    if (this.groupFilter) {
      this.groupFilter.Release();
    }
    if (this.scratchRVec3) Jolt.destroy(this.scratchRVec3);
    if (this.scratchVec3) Jolt.destroy(this.scratchVec3);
    if (this.scratchQuat) Jolt.destroy(this.scratchQuat);
    if (this.scratchZeroVec) Jolt.destroy(this.scratchZeroVec);
    if (this.contactListener) Jolt.destroy(this.contactListener);
    if (this.joltInterface) Jolt.destroy(this.joltInterface);
  }
}
