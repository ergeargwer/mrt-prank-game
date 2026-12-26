import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { RagdollPartKey, Transform, Vec3 } from '../types';

/**
 * Ara passengers: Ara 3D Gen models (MakeHuman CC0), optimized with
 * tools/optimize-ara-model.py to ~10-12k tris / 3-5 draw calls / <800 KB
 * each in public/models/. They replace GNM passengers one-for-one;
 * physics, scoring and the 10-segment ragdoll are unchanged.
 *
 * Standing: the model's built-in Idle clip plays at the home slot.
 * Ragdoll: the 10 physics segment transforms reverse-drive the mapped
 * bones (orientation delta from the pose captured at knockdown, so
 * there is no pop from Idle to bind pose). Unmapped bones (spine chain,
 * neck, hands, feet) keep their local pose and follow their parents.
 *
 * NOTE left/right mirroring: the rig names segments from the viewer's
 * side (leftUpperArm at -x), while the model uses anatomical naming
 * (LeftArm at +x when facing +z). The map below crosses them over.
 */
export const ARA_BONE_MAP: Record<RagdollPartKey, string> = {
  torso: 'Hips',
  head: 'Head',
  leftUpperArm: 'RightArm',
  leftForearm: 'RightForeArm',
  rightUpperArm: 'LeftArm',
  rightForearm: 'LeftForeArm',
  leftThigh: 'RightUpLeg',
  leftCalf: 'RightLeg',
  rightThigh: 'LeftUpLeg',
  rightCalf: 'LeftLeg',
};

export interface AraPassengerSpec {
  /** Spawn index replaced in every passenger-count mode (12/18/24). */
  index: number;
  /** File under public/models/. */
  modelFile: string;
  massKg: number;
  label: string;
}

/**
 * Trial set: wife + 3 Ara passengers (4 Ara + 20 GNM at 24). Indices are
 * spread across the car and exist in the 12-passenger layout too.
 */
export const ARA_PASSENGERS: AraPassengerSpec[] = [
  { index: 4, modelFile: 'passenger-b.glb', massKg: 72, label: 'commuter male' },
  { index: 6, modelFile: 'wife.glb', massKg: 62, label: 'wife' },
  { index: 9, modelFile: 'passenger-a.glb', massKg: 55, label: 'office female' },
  { index: 11, modelFile: 'passenger-c.glb', massKg: 58, label: 'elder female' },
];

export function araPassengerForIndex(index: number): AraPassengerSpec | null {
  return ARA_PASSENGERS.find((p) => p.index === index) ?? null;
}

interface LoadedModel {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

const modelCache = new Map<string, Promise<LoadedModel>>();

function loadModel(modelFile: string): Promise<LoadedModel> {
  let promise = modelCache.get(modelFile);
  if (!promise) {
    const url = `${import.meta.env.BASE_URL}models/${modelFile}`;
    promise = new GLTFLoader()
      .loadAsync(url)
      .then((gltf) => ({ scene: gltf.scene, animations: gltf.animations }));
    modelCache.set(modelFile, promise);
  }
  return promise;
}

const PART_KEYS = Object.keys(ARA_BONE_MAP) as RagdollPartKey[];

export class AraVisual {
  readonly group = new THREE.Group();
  /** True once the GLB has loaded and replaced the GNM fallback meshes. */
  ready = false;
  readonly materials: THREE.MeshStandardMaterial[] = [];

  private mixer: THREE.AnimationMixer | null = null;
  private bones = new Map<string, THREE.Bone>();
  private disposed = false;
  private lastIdleTime: number | null = null;

  // Ragdoll reference pose captured at knockdown.
  private refSegmentQuat = new Map<RagdollPartKey, THREE.Quaternion>();
  private refBoneWorldQuat = new Map<string, THREE.Quaternion>();
  private refTorsoPos = new THREE.Vector3();
  private refHipsPos = new THREE.Vector3();
  private ragdollActive = false;

  // Recovery blend snapshot.
  private recoverFrom: Map<string, THREE.Quaternion> | null = null;
  private recoverHipsPos: THREE.Vector3 | null = null;
  private recoverProgress = 0;

  // Last standing Idle pose, captured every standing frame. Recovery
  // blends toward this snapshot instead of the mixer's live sample:
  // THREE's PropertyMixer only writes a bone when its accumulated value
  // changes between frames, so bones with a constant Idle track (legs,
  // feet) are never rewritten after ragdoll overwrites them externally.
  // Trusting mixer.update() to restore the pose leaves limbs scrambled.
  private standingPose = new Map<string, THREE.Quaternion>();
  private standingHipsPos: THREE.Vector3 | null = null;

  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpQuat2 = new THREE.Quaternion();
  private readonly tmpVec = new THREE.Vector3();

  constructor(
    private readonly modelFile: string,
    private readonly homePos: Vec3,
    private readonly homeYaw: number,
    private readonly onReady: () => void,
    /** Test hook: inject a preloaded model instead of fetching the GLB. */
    preloaded?: LoadedModel,
  ) {
    this.group.position.set(homePos.x, homePos.y, homePos.z);
    this.group.rotation.y = homeYaw;
    if (preloaded) {
      this.setupModel(preloaded.scene, preloaded.animations);
      return;
    }
    if (typeof window === 'undefined') return; // tests: keep GNM fallback
    loadModel(this.modelFile)
      .then(({ scene, animations }) => {
        if (this.disposed) return;
        this.setupModel(skeletonClone(scene) as THREE.Group, animations);
      })
      .catch((err) => {
        // Keep the GNM fallback passenger visible if the model fails.
        console.error(`Failed to load Ara model ${this.modelFile}, keeping GNM fallback:`, err);
        modelCache.delete(this.modelFile);
      });
  }

  private setupModel(model: THREE.Group, animations: THREE.AnimationClip[]): void {
    model.traverse((obj) => {
      if (obj instanceof THREE.Bone) this.bones.set(obj.name, obj);
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        // Skinned bounds move with bones; avoid wrong frustum culling.
        obj.frustumCulled = false;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial && !this.materials.includes(m)) {
            this.materials.push(m);
          }
        }
      }
    });
    this.group.add(model);
    const idle = animations.find((a) => a.name === 'Idle') ?? animations[0];
    if (idle) {
      this.mixer = new THREE.AnimationMixer(model);
      this.mixer.clipAction(idle).play();
      this.mixer.update(0);
    }
    this.captureStandingPose();
    this.ready = true;
    this.onReady();
  }

  private captureStandingPose(): void {
    for (const bone of this.bones.values()) {
      const existing = this.standingPose.get(bone.name);
      if (existing) existing.copy(bone.quaternion);
      else this.standingPose.set(bone.name, bone.quaternion.clone());
    }
    const hips = this.bones.get('Hips');
    if (hips) {
      if (this.standingHipsPos) this.standingHipsPos.copy(hips.position);
      else this.standingHipsPos = hips.position.clone();
    }
  }

  /** Standing/queued: play Idle, sway with the train. */
  updateStanding(timeSec: number, trainSwayZ: number): void {
    if (!this.ready) return;
    this.ragdollActive = false;
    if (this.recoverFrom) {
      // Recovery ended (manager switched state): snap exactly to the
      // standing pose. The mixer alone cannot do this for constant
      // Idle tracks (see standingPose note).
      this.applyStandingPose();
      this.recoverFrom = null;
    }
    this.group.position.set(this.homePos.x, this.homePos.y, this.homePos.z);
    this.group.rotation.set(0, this.homeYaw, trainSwayZ * 0.05);
    if (this.mixer) {
      const dt =
        this.lastIdleTime === null
          ? 0
          : THREE.MathUtils.clamp(timeSec - this.lastIdleTime, 0, 0.1);
      this.mixer.update(dt);
    }
    this.lastIdleTime = timeSec;
    this.captureStandingPose();
  }

  private applyStandingPose(): void {
    for (const bone of this.bones.values()) {
      const pose = this.standingPose.get(bone.name);
      if (pose) bone.quaternion.copy(pose);
    }
    const hips = this.bones.get('Hips');
    if (hips && this.standingHipsPos) hips.position.copy(this.standingHipsPos);
  }

  /**
   * Ragdoll: reverse-drive mapped bones from physics segment transforms.
   * `reference` is the last standing segment transforms, used to capture
   * the Idle pose on the first ragdoll frame for pop-free continuity.
   */
  updateRagdoll(
    transforms: Record<RagdollPartKey, Transform>,
    reference: Record<RagdollPartKey, Transform>,
  ): void {
    if (!this.ready) return;
    this.lastIdleTime = null;
    this.recoverFrom = null;
    if (!this.ragdollActive) {
      this.captureReference(reference);
      this.ragdollActive = true;
    }
    this.group.position.set(this.homePos.x, this.homePos.y, this.homePos.z);
    this.group.rotation.set(0, this.homeYaw, 0);
    this.group.updateMatrixWorld(true);

    // Hips position follows the torso segment, offset rotated by its delta.
    const hips = this.bones.get('Hips');
    if (hips?.parent) {
      const delta = this.segmentDelta('torso', transforms, this.tmpQuat);
      const offset = this.tmpVec.copy(this.refHipsPos).sub(this.refTorsoPos).applyQuaternion(delta);
      const target = new THREE.Vector3(
        transforms.torso.position.x + offset.x,
        transforms.torso.position.y + offset.y,
        transforms.torso.position.z + offset.z,
      );
      hips.position.copy(hips.parent.worldToLocal(target));
      hips.updateMatrixWorld(true);
    }

    // Orientation drive in hierarchy order (parents before children).
    const order: RagdollPartKey[] = [
      'torso', 'head',
      'rightUpperArm', 'rightForearm', 'leftUpperArm', 'leftForearm',
      'rightThigh', 'rightCalf', 'leftThigh', 'leftCalf',
    ];
    for (const key of order) {
      const bone = this.bones.get(ARA_BONE_MAP[key]);
      const refWorld = this.refBoneWorldQuat.get(ARA_BONE_MAP[key]);
      if (!bone?.parent || !refWorld) continue;
      const delta = this.segmentDelta(key, transforms, this.tmpQuat);
      const targetWorld = this.tmpQuat2.copy(delta).multiply(refWorld);
      const parentWorld = bone.parent.getWorldQuaternion(new THREE.Quaternion());
      bone.quaternion.copy(parentWorld.invert().multiply(targetWorld));
      bone.updateMatrixWorld(true);
    }
  }

  /** Recovering: blend bones from the ragdoll pose back to Idle. */
  updateRecovering(timeSec: number, trainSwayZ: number, alpha: number): void {
    if (!this.ready) return;
    if (!this.recoverFrom) {
      this.recoverFrom = new Map();
      for (const bone of this.bones.values()) {
        this.recoverFrom.set(bone.name, bone.quaternion.clone());
      }
      this.recoverProgress = 0;
      this.ragdollActive = false;
      const hips = this.bones.get('Hips');
      this.recoverHipsPos = hips ? hips.position.clone() : null;
    }
    this.recoverProgress = 1 - (1 - this.recoverProgress) * (1 - alpha);
    // Slerp each bone from the ragdoll snapshot to the captured
    // standing pose. (The previous code slerped toward
    // bone.quaternion after copy(from) had already overwritten it — a
    // self-slerp no-op that froze the lying pose, and the mixer's
    // change detection never restored constant-track bones
    // afterwards, leaving limbs scrambled after recovery.)
    // The Idle clip is not advanced during recovery, so its phase
    // resumes exactly at the captured standing pose.
    this.group.position.set(this.homePos.x, this.homePos.y, this.homePos.z);
    this.group.rotation.set(0, this.homeYaw, trainSwayZ * 0.05);
    this.lastIdleTime = timeSec;
    for (const bone of this.bones.values()) {
      const from = this.recoverFrom.get(bone.name);
      const target = this.standingPose.get(bone.name);
      if (from && target) {
        bone.quaternion.copy(from).slerp(target, this.recoverProgress);
      }
    }
    const hips = this.bones.get('Hips');
    if (hips && this.recoverHipsPos && this.standingHipsPos) {
      hips.position
        .copy(this.recoverHipsPos)
        .lerp(this.standingHipsPos, this.recoverProgress);
    }
    if (this.recoverProgress > 0.98) {
      this.applyStandingPose();
      this.recoverFrom = null;
    }
  }

  private captureReference(reference: Record<RagdollPartKey, Transform>): void {
    this.group.updateMatrixWorld(true);
    for (const key of PART_KEYS) {
      const r = reference[key].rotation;
      this.refSegmentQuat.set(key, new THREE.Quaternion(r.x, r.y, r.z, r.w));
      const bone = this.bones.get(ARA_BONE_MAP[key]);
      if (bone) {
        this.refBoneWorldQuat.set(
          ARA_BONE_MAP[key],
          bone.getWorldQuaternion(new THREE.Quaternion()),
        );
      }
    }
    const t = reference.torso.position;
    this.refTorsoPos.set(t.x, t.y, t.z);
    const hips = this.bones.get('Hips');
    if (hips) hips.getWorldPosition(this.refHipsPos);
  }

  private segmentDelta(
    key: RagdollPartKey,
    transforms: Record<RagdollPartKey, Transform>,
    out: THREE.Quaternion,
  ): THREE.Quaternion {
    const r = transforms[key].rotation;
    out.set(r.x, r.y, r.z, r.w);
    const ref = this.refSegmentQuat.get(key);
    if (ref) out.multiply(this.tmpQuat2.copy(ref).invert());
    return out;
  }

  setFlashHighlight(active: boolean): void {
    for (const mat of this.materials) {
      mat.emissive.setHex(active ? 0xff4d6d : 0x000000);
      mat.emissiveIntensity = active ? 0.35 : 0;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.mixer?.stopAllAction();
    // Geometry/materials are shared with the cached model for respawns;
    // only detach this instance.
    this.group.clear();
  }
}
