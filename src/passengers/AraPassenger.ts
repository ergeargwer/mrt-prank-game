import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { PoseType } from '../types';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { RagdollPartKey, Transform, Vec3 } from '../types';
import { strapGripPointAtAngle, type GripAssignment } from './GripPoints';
import { solveArmIk } from './armIk';
import { POOL3_META } from './pool3Meta';
import { POOL4_META } from './pool4Meta';
import type { BehaviorProfile } from './BehaviorVariants';

/**
 * Ara passengers: Ara 3D Gen models (MakeHuman CC0), optimized with
 * tools/optimize-ara-model.py to ~10-12k tris / 3-5 draw calls / <800 KB
 * each in public/models/. One per pool slot;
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
  /** Pool id (0..169); also the seated/phone variant seed. */
  index: number;
  /** File under public/models/. */
  modelFile: string;
  massKg: number;
  label: string;
  ageYears: number;
  /** No backpack / long skirt: can take a seated slot cleanly. */
  canSit: boolean;
  /** Preferred gripping arm (e.g. wife carries her bag in the left hand). */
  gripSide?: 'Left' | 'Right';
}

/** The wife rides the whole journey and never alights. */
export const WIFE_POOL_ID = 6;

/**
 * Passenger pool: 170 Ara passengers (wife + 169 generated commuters
 * of all kinds, mass-produced with tools/passengers/*.json, meshopt
 * ~300 KB each, ~52 MB total on disk). Pool4 (150..169) is the
 * four-model idea selection (docs/model-ideas/SELECTION.md), each
 * with 2 dedicated voice lines bound by label. 18-40 ride at once
 * (rush hour); each station exchanges a random subset so faces change
 * per station. Models load on demand (boarding ids are prefetched
 * during the preceding run), never all 170 up front. Capsule bodies remain
 * only as the load-failure fallback.
 */
// [massKg, ageYears, canSit] per pool id; ages/labels per MANIFEST.md.
// canSit is true for nearly everyone since 2026-12-27 (>70% seated
// direction); only couriers with a delivery box (外送員) cannot sit.
// Standing preference by type lives in destinationWeights instead.
const POOL_META: Record<number, [number, number, boolean]> = {
  0: [68, 17, true], 1: [54, 16, true], 2: [76, 72, true],
  3: [60, 58, true], 5: [52, 28, true], 7: [64, 24, true],
  8: [80, 35, true], 10: [57, 70, true], 12: [70, 19, true],
  13: [49, 21, true], 14: [66, 62, true], 15: [74, 38, true],
  16: [58, 48, true], 17: [62, 45, true], 18: [45, 24, true],
  19: [82, 29, true], 20: [56, 55, true], 21: [69, 18, true],
  22: [51, 75, true], 23: [73, 34, true],
  24: [50, 15, true], 25: [58, 16, true], 26: [56, 27, true],
  27: [74, 41, true], 28: [52, 78, true], 29: [63, 80, true],
  30: [59, 33, true], 31: [72, 36, true], 32: [57, 26, true],
  33: [76, 29, true], 34: [64, 44, true], 35: [70, 38, false],
  36: [53, 20, true], 37: [66, 22, true], 38: [62, 52, true],
  39: [78, 58, true], 40: [55, 23, true], 41: [68, 25, true],
  42: [58, 66, true], 43: [60, 34, true], 44: [57, 31, true],
  45: [71, 33, true], 46: [52, 17, true], 47: [65, 71, true],
};

const POOL_LABELS: Record<number, string> = {
  24: '高中女生', 25: '高中男生', 26: '上班族女', 27: '上班族男',
  28: '年長女', 29: '年長男', 30: '觀光客女', 31: '觀光客男',
  32: '運動女', 33: '運動男', 34: '女技師', 35: '外送員',
  36: '大學生女', 37: '大學生男', 38: '中年女', 39: '中年男',
  40: '年輕休閒女', 41: '年輕休閒男', 42: '年長女', 43: '年輕媽媽',
  44: '上班族女', 45: '上班族男', 46: '高中女生', 47: '年長男',
};

export const ARA_PASSENGERS: AraPassengerSpec[] = [
  ...Object.entries(POOL_META).map(([index, [massKg, ageYears, canSit]]) => ({
    index: Number(index),
    modelFile: `passenger-${index.padStart(2, '0')}.glb`,
    massKg,
    label: POOL_LABELS[Number(index)] ?? `passenger ${index}`,
    ageYears,
    canSit,
  })),
  { index: 4, modelFile: 'passenger-b.glb', massKg: 72, label: 'commuter male', ageYears: 45, canSit: true },
  { index: 6, modelFile: 'wife.glb', massKg: 62, label: 'wife', ageYears: 50, canSit: true, gripSide: 'Right' as const },
  { index: 9, modelFile: 'passenger-a.glb', massKg: 55, label: 'office female', ageYears: 32, canSit: true },
  { index: 11, modelFile: 'passenger-c.glb', massKg: 58, label: 'elder female', ageYears: 68, canSit: true },
  ...POOL3_META.map(([index, massKg, ageYears, canSit, label]) => ({
    index,
    modelFile: `passenger-${index}.glb`,
    massKg,
    label,
    ageYears,
    canSit,
  })),
  ...POOL4_META.map(([index, massKg, ageYears, canSit, label]) => ({
    index,
    modelFile: `passenger-${index}.glb`,
    massKg,
    label,
    ageYears,
    canSit,
  })),
].sort((a, b) => a.index - b.index);

export const PASSENGER_POOL_SIZE = ARA_PASSENGERS.length;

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
      .setMeshoptDecoder(MeshoptDecoder)
      .loadAsync(url)
      .then((gltf) => ({ scene: gltf.scene, animations: gltf.animations }));
    modelCache.set(modelFile, promise);
  }
  return promise;
}

/**
 * Prefetch a pool model before its owner boards (called during the
 * preceding run once the exchange plan is known), so boarding never
 * pops in late. Failures are swallowed: the capsule fallback covers them.
 */
export function preloadAraModel(modelFile: string): void {
  if (typeof window === 'undefined') return;
  loadModel(modelFile).catch(() => modelCache.delete(modelFile));
}

const PART_KEYS = Object.keys(ARA_BONE_MAP) as RagdollPartKey[];

function forwardAxis(yaw: number): THREE.Vector3 {
  return new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
}
function upAxis(): THREE.Vector3 { return new THREE.Vector3(0, 1, 0); }

export class AraVisual {
  readonly group = new THREE.Group();
  /** True once the GLB has loaded and replaced the capsule fallback meshes. */
  ready = false;
  readonly materials: THREE.MeshStandardMaterial[] = [];

  private mixer: THREE.AnimationMixer | null = null;
  private bones = new Map<string, THREE.Bone>();
  private disposed = false;
  private lastIdleTime: number | null = null;
  /** Arm segment lengths per side, measured from the loaded skeleton. */
  private armLengths: Record<
    'Left' | 'Right',
    { upper: number; fore: number }
  > | null = null;
  /** Palm world position after the last grip IK solve, if gripping. */
  private palmWorldPos: THREE.Vector3 | null = null;
  /** Group Y offset so seated hips rest on the bench (0 standing). */
  private poseOffsetY = 0;
  private behavior: BehaviorProfile | null = null;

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
  /** Idle pose before overlay; overlay restores from this each frame
   *  because the mixer never rewrites constant-track bones (legs),
   *  so overlay rotations would otherwise accumulate frame to frame. */
  private basePose = new Map<string, THREE.Quaternion>();
  private standingHipsPos: THREE.Vector3 | null = null;

  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpQuat2 = new THREE.Quaternion();
  private readonly tmpVec = new THREE.Vector3();

  constructor(
    private readonly modelFile: string,
    private homePos: Vec3,
    private homeYaw: number,
    private readonly onReady: () => void,
    /** Test hook: inject a preloaded model instead of fetching the GLB. */
    preloaded?: LoadedModel,
    /** Handhold gripped while standing (strap ring / pole), if any. */
    private readonly grip: GripAssignment | null = null,
    private readonly gripSide: 'Left' | 'Right' | null = null,
    /** Slot pose: seated / phone get a procedural bone overlay on Idle. */
    private readonly pose: PoseType = 'idle',
    /** Spawn index, seeds seated/phone pose variants. */
    private readonly variantSeed = 0,
  ) {
    this.group.position.set(homePos.x, homePos.y, homePos.z);
    this.group.rotation.y = homeYaw;
    if (preloaded) {
      this.setupModel(preloaded.scene, preloaded.animations);
      return;
    }
    if (typeof window === 'undefined') return; // tests: keep capsule fallback
    loadModel(this.modelFile)
      .then(({ scene, animations }) => {
        if (this.disposed) return;
        this.setupModel(skeletonClone(scene) as THREE.Group, animations);
      })
      .catch((err) => {
        // Keep the capsule fallback passenger visible if the model fails.
        console.error(`Failed to load Ara model ${this.modelFile}, keeping capsule fallback:`, err);
        modelCache.delete(this.modelFile);
      });
  }

  setBehavior(behavior: BehaviorProfile): void { this.behavior = behavior; }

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
    // Measure arm segment lengths from bone offsets (child joint sits at
    // local +Y in Mixamo/Ara skeletons). Forearm length includes the
    // hand beyond the wrist joint so the palm lands on the handhold.
    const measure = (side: 'Left' | 'Right') => {
      const fore = this.bones.get(`${side}ForeArm`);
      const hand = this.bones.get(`${side}Hand`);
      return {
        upper: fore?.position.length() ?? 0,
        fore: (hand?.position.length() ?? 0) + 0.09,
      };
    };
    const left = measure('Left');
    const right = measure('Right');
    this.armLengths =
      left.upper > 0.05 && right.upper > 0.05 ? { Left: left, Right: right } : null;
    const idle = animations.find((a) => a.name === 'Idle') ?? animations[0];
    if (idle) {
      this.mixer = new THREE.AnimationMixer(model);
      this.mixer.clipAction(idle).play();
      this.mixer.update(0);
    }
    if (this.pose === 'seated') {
      // Lower the whole model so the hips sit on the bench top (0.46m
      // seat + pelvis half-height); thighs/calves fold in the overlay.
      this.group.updateMatrixWorld(true);
      const hips = this.bones.get('Hips');
      if (hips) {
        const hipsY = hips.getWorldPosition(new THREE.Vector3()).y;
        this.poseOffsetY = this.homePos.y + 0.5 - hipsY;
      }
      this.group.position.y = this.homePos.y + this.poseOffsetY;
    }
    for (const bone of this.bones.values()) {
      this.basePose.set(bone.name, bone.quaternion.clone());
    }
    this.applyPoseOverlay(0, 0);
    this.solveGripIk(0);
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

  /** Standing/queued: play Idle, sway with the train, grip handhold. */
  updateStanding(timeSec: number, trainSwayZ: number, strapAngle = 0): void {
    if (!this.ready) return;
    this.ragdollActive = false;
    if (this.recoverFrom) {
      // Recovery ended (manager switched state): snap exactly to the
      // standing pose. The mixer alone cannot do this for constant
      // Idle tracks (see standingPose note).
      this.applyStandingPose();
      this.recoverFrom = null;
    }
    this.group.position.set(
      this.homePos.x,
      this.homePos.y + this.poseOffsetY,
      this.homePos.z,
    );
    this.group.rotation.set(0, this.homeYaw, trainSwayZ * 0.05);
    if (this.mixer) {
      const dt =
        this.lastIdleTime === null
          ? 0
          : THREE.MathUtils.clamp(timeSec - this.lastIdleTime, 0, 0.1);
      this.mixer.update(dt);
    }
    this.lastIdleTime = timeSec;
    this.applyPoseOverlay(timeSec, trainSwayZ);
    // Grip IK after Idle so the palm stays planted on the ring/pole;
    // captured into the standing pose, so recovery blends back to the
    // gripping arm and ragdoll (which skips IK) visibly releases it.
    this.solveGripIk(strapAngle);
    this.captureStandingPose();
  }

  /**
   * Sheepish recovery (悻悻然): head bowed, spine slumped, arms
   * brushing clothes; grip IK afterwards plants one palm on the
   * nearest handhold they grabbed. Fades with `progress` 0..1.
   */
  updateSheepish(timeSec: number, progress: number, strapAngle = 0): void {
    if (!this.ready) return;
    this.ragdollActive = false;
    this.recoverFrom = null;
    const fade = 1 - progress * 0.75;
    this.group.position.set(this.homePos.x, this.homePos.y, this.homePos.z);
    this.group.rotation.set(0, this.homeYaw, 0);
    if (this.mixer) {
      const dt =
        this.lastIdleTime === null
          ? 0
          : THREE.MathUtils.clamp(timeSec - this.lastIdleTime, 0, 0.1);
      this.mixer.update(dt);
    }
    this.lastIdleTime = timeSec;
    for (const name of [
      'Spine1', 'Head',
      'LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm',
    ]) {
      const bone = this.bones.get(name);
      const base = this.basePose.get(name);
      if (bone && base) bone.quaternion.copy(base);
    }
    this.group.updateMatrixWorld(true);
    const yaw = this.homeYaw;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const up = new THREE.Vector3(0, 1, 0);
    const brush = Math.sin(timeSec * 11) * 0.5 * fade;
    this.rotateBoneWorld('Spine1', right, 0.24 * fade);
    this.rotateBoneWorld('Head', right, 0.55 * fade);
    this.rotateBoneWorld('Head', up, Math.sin(timeSec * 2.2) * 0.14 * fade);
    // Brushing dust off the torso, alternating arms (grip IK overrides
    // the gripping arm onto its handhold).
    this.rotateBoneWorld('LeftArm', right, -0.55 + brush);
    this.rotateBoneWorld('LeftForeArm', right, -0.85 - Math.abs(brush) * 0.45);
    this.rotateBoneWorld('RightArm', right, -0.55 - brush);
    this.rotateBoneWorld('RightForeArm', right, -0.85 - Math.abs(brush) * 0.45);
    // Sheepish gesture variants on top of the brushing base.
    const sv = this.behavior?.sheepish;
    const gesture = sv ? (Number(sv.id.split('-')[1]) - 1) % 10 : 0;
    if (gesture === 2) this.rotateBoneWorld('Head', up, 0.8 * fade); // glare at driver
    if (gesture === 3) this.rotateBoneWorld('Head', up, Math.sin(timeSec * 7) * 0.3 * fade);
    if (gesture === 1 || gesture === 6) {
      this.rotateBoneWorld('RightArm', right, -1.7 * fade);
      this.rotateBoneWorld('RightForeArm', right, -0.5 * fade);
    }
    if (gesture === 5) {
      this.rotateBoneWorld('LeftArm', forwardAxis(yaw), -0.8 * fade);
      this.rotateBoneWorld('RightArm', forwardAxis(yaw), 0.8 * fade);
    }
    if (gesture === 9) {
      this.rotateBoneWorld('LeftForeArm', right, -0.7 * fade);
      this.rotateBoneWorld('RightForeArm', right, -0.7 * fade);
      this.rotateBoneWorld('Head', right, 0.2 * fade);
    }
    this.solveGripIk(strapAngle);
    this.captureStandingPose();
  }

  /** Unstable-but-standing reaction overlay (did not fall). */
  updateUnstable(timeSec: number, progress: number, strapAngle = 0): void {
    if (!this.ready) return;
    this.updateStanding(timeSec, 0, strapAngle);
    const uv = this.behavior?.unstable;
    const reaction = uv ? Math.floor((Number(uv.id.split('-')[1]) - 1) / 2) % 10 : 0;
    const side = uv?.side ?? 1;
    const env = Math.sin(Math.min(1, progress) * Math.PI) * (uv?.amplitude ?? 1);
    const yaw = this.homeYaw;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const forward = forwardAxis(yaw);
    this.group.position.x = this.homePos.x + side * 0.07 * env;
    this.group.position.y = this.homePos.y + this.poseOffsetY - (reaction === 4 ? 0.2 * env : 0);
    this.rotateBoneWorld('Spine1', forward, side * 0.2 * env);
    this.rotateBoneWorld('Spine1', right, (reaction === 4 ? 0.38 : 0.12) * env);
    this.rotateBoneWorld('Head', forward, -side * 0.16 * env);
    if (reaction === 1 || reaction === 7) {
      const flap = Math.sin(timeSec * 16) * 0.65 * env;
      this.rotateBoneWorld('LeftArm', forward, -1.05 * env);
      this.rotateBoneWorld('RightArm', forward, 1.05 * env);
      this.rotateBoneWorld('LeftArm', right, flap);
      this.rotateBoneWorld('RightArm', right, -flap);
    } else if (reaction === 2 || reaction === 8 || reaction === 3) {
      const arm = side < 0 ? 'LeftArm' : 'RightArm';
      this.rotateBoneWorld(arm, forward, side * 0.95 * env);
      this.rotateBoneWorld(arm, right, -0.45 * env);
    }
    if (reaction !== 9) {
      const step = Math.sin(progress * Math.PI * 4) * 0.32 * env;
      this.rotateBoneWorld('LeftUpLeg', right, -step);
      this.rotateBoneWorld('RightUpLeg', right, step);
      this.rotateBoneWorld('LeftLeg', right, Math.max(0, step) * 0.8);
      this.rotateBoneWorld('RightLeg', right, Math.max(0, -step) * 0.8);
    }
    this.solveGripIk(strapAngle);
  }

  /**
   * Seat-search scan just inside the door: head sweeps left-right
   * over the seat rows, torso turns with it; at the end, a nod when
   * a seat was found, a shrug when the car is full. progress 0..1.
   */
  updateSeatScan(timeSec: number, progress: number, found: boolean): void {
    if (!this.ready) return;
    this.ragdollActive = false;
    this.recoverFrom = null;
    this.palmWorldPos = null;
    this.group.position.set(this.homePos.x, this.homePos.y, this.homePos.z);
    this.group.rotation.set(0, this.homeYaw, 0);
    if (this.mixer) {
      const dt =
        this.lastIdleTime === null
          ? 0
          : THREE.MathUtils.clamp(timeSec - this.lastIdleTime, 0, 0.1);
      this.mixer.update(dt);
    }
    this.lastIdleTime = timeSec;
    for (const name of [
      'Spine1', 'Head',
      'LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm',
    ]) {
      const bone = this.bones.get(name);
      const base = this.basePose.get(name);
      if (bone && base) bone.quaternion.copy(base);
    }
    this.group.updateMatrixWorld(true);
    const yaw = this.homeYaw;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const forward = forwardAxis(yaw);
    // Two full head sweeps across the car, easing out at the end.
    const sweep = Math.sin(progress * Math.PI * 3.2) * 0.85;
    const settle = Math.max(0, (progress - 0.78) / 0.22);
    this.rotateBoneWorld('Head', upAxis(), sweep * (1 - settle * 0.7));
    this.rotateBoneWorld('Spine1', upAxis(), sweep * 0.35);
    // Slight rise on tiptoes to see over heads mid-scan.
    this.group.position.y = this.homePos.y + Math.sin(Math.min(1, progress) * Math.PI) * 0.025;
    if (found) {
      // Nod toward the seat.
      this.rotateBoneWorld('Head', right, Math.sin(settle * Math.PI) * 0.28);
    } else {
      // Shrug: shoulders up, palms out — no seat, stand then.
      const shrug = Math.sin(settle * Math.PI);
      this.rotateBoneWorld('LeftArm', forward, -0.85 * shrug);
      this.rotateBoneWorld('RightArm', forward, 0.85 * shrug);
      this.rotateBoneWorld('LeftForeArm', right, -0.5 * shrug);
      this.rotateBoneWorld('RightForeArm', right, -0.5 * shrug);
      this.rotateBoneWorld('Head', right, 0.18 * shrug);
    }
  }

  /** Move the home slot (boarding/alighting walk drives this). */
  setHome(pos: Vec3, yaw: number): void {
    this.homePos = { ...pos };
    this.homeYaw = yaw;
  }

  /**
   * Walking gait overlay for boarding/alighting: procedural leg/arm
   * swing opposite-phase with knee bend and a small vertical bob, on
   * top of the Idle clip (Ara exports no walk clip in this pipeline).
   * `phase` advances with distance travelled so feet roughly match
   * ground speed instead of sliding.
   */
  updateWalking(timeSec: number, phase: number): void {
    if (!this.ready) return;
    this.ragdollActive = false;
    this.recoverFrom = null;
    this.palmWorldPos = null;
    const bob = Math.abs(Math.sin(phase)) * 0.035;
    this.group.position.set(
      this.homePos.x,
      this.homePos.y + bob,
      this.homePos.z,
    );
    this.group.rotation.set(0, this.homeYaw, Math.sin(phase) * 0.03);
    if (this.mixer) {
      const dt =
        this.lastIdleTime === null
          ? 0
          : THREE.MathUtils.clamp(timeSec - this.lastIdleTime, 0, 0.1);
      this.mixer.update(dt);
    }
    this.lastIdleTime = timeSec;
    // Restore overlay bones from base, then swing. Negative rotation
    // about the character's right axis swings a downward limb forward.
    for (const name of [
      'Spine1', 'Head',
      'LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm',
      'LeftUpLeg', 'LeftLeg', 'LeftFoot',
      'RightUpLeg', 'RightLeg', 'RightFoot',
    ]) {
      const bone = this.bones.get(name);
      const base = this.basePose.get(name);
      if (bone && base) bone.quaternion.copy(base);
    }
    this.group.updateMatrixWorld(true);
    const yaw = this.homeYaw;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const wv = this.behavior?.walking;
    const amp = wv?.amplitude ?? 1;
    const swing = Math.sin(phase * (wv?.tempo ?? 1));
    const swingOpp = Math.sin(phase * (wv?.tempo ?? 1) + Math.PI);
    // Legs: thigh swing + knee bend while the leg swings forward.
    this.rotateBoneWorld('LeftUpLeg', right, -swing * 0.55 * amp);
    this.rotateBoneWorld('LeftLeg', right, Math.max(0, -swingOpp) * 0.7 + 0.06);
    this.rotateBoneWorld('LeftFoot', right, swing * 0.18);
    this.rotateBoneWorld('RightUpLeg', right, -swingOpp * 0.55 * amp);
    this.rotateBoneWorld('RightLeg', right, Math.max(0, -swing) * 0.7 + 0.06);
    this.rotateBoneWorld('RightFoot', right, swingOpp * 0.18);
    // Arms counter-swing (smaller than legs; bags keep it subtle).
    this.rotateBoneWorld('LeftArm', right, -swingOpp * 0.32 * amp);
    this.rotateBoneWorld('LeftForeArm', right, -0.25 - Math.max(0, swingOpp) * 0.2);
    this.rotateBoneWorld('RightArm', right, -swing * 0.32 * amp);
    this.rotateBoneWorld('RightForeArm', right, -0.25 - Math.max(0, swing) * 0.2);
    this.rotateBoneWorld('Spine1', right, 0.07);
    this.rotateBoneWorld('Head', right, -0.04 + (wv?.headPitch ?? 0) * 0.7);
    this.rotateBoneWorld('Head', upAxis(), Math.sin(timeSec * 0.8 + (wv?.phase ?? 0)) * (wv?.headYaw ?? 0));
  }

  /** Rotate a bone by `angle` about a world axis (parents first). */
  private rotateBoneWorld(name: string, axis: THREE.Vector3, angle: number): void {
    const bone = this.bones.get(name);
    if (!bone?.parent || angle === 0) return;
    bone.updateWorldMatrix(true, false);
    const worldQuat = bone.getWorldQuaternion(new THREE.Quaternion());
    const delta = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    const targetWorld = delta.multiply(worldQuat);
    const parentWorld = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(parentWorld.invert().multiply(targetWorld));
    bone.updateMatrixWorld(true);
  }

  /**
   * Procedural pose overlay on top of the Idle clip (Ara has no seated
   * clip). Rotations are about the character's world right/forward/up
   * axes: negative about right swings a downward limb forward, positive
   * bows an upward bone (spine/head) forward. Runs every standing frame
   * after the mixer and before grip IK; the result is captured into the
   * standing pose, so ragdoll release and recovery blend back to the
   * seated/phone pose exactly.
   */
  private applyPoseOverlay(timeSec: number, trainSwayZ: number): void {
    // All poses get the behaviour overlay; seated/phone add base folds.
    for (const name of [
      'Spine1', 'Head',
      'LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm',
      'LeftUpLeg', 'LeftLeg', 'LeftFoot',
      'RightUpLeg', 'RightLeg', 'RightFoot',
    ]) {
      const bone = this.bones.get(name);
      const base = this.basePose.get(name);
      if (bone && base) bone.quaternion.copy(base);
    }
    this.group.updateMatrixWorld(true);
    const yaw = this.homeYaw;
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const up = new THREE.Vector3(0, 1, 0);
    const variant = Math.abs(this.variantSeed) % 3;
    const seatedBv = this.behavior?.idle;
    const breathe = Math.sin(timeSec * 1.9 + this.variantSeed) * 0.015;

    const bv = this.behavior?.idle;
    if (this.pose !== 'seated' && this.pose !== 'phone') {
      if (!bv) return;
      const bt = timeSec * bv.tempo + bv.phase;
      this.rotateBoneWorld('Spine1', forward, bv.torsoLean + Math.sin(bt * 0.9) * 0.02 * bv.amplitude);
      this.rotateBoneWorld('Head', right, bv.headPitch * 0.55 + Math.sin(bt * 1.7) * 0.035 * bv.amplitude);
      this.rotateBoneWorld('Head', up, Math.sin(bt * 0.63) * bv.headYaw);
      if (this.pose === 'idle') {
        const gesture = Math.sin(bt * 2.3) * 0.16 * bv.amplitude;
        switch (bv.armMode) {
          case 1:
            this.rotateBoneWorld('LeftArm', right, -0.42);
            this.rotateBoneWorld('LeftArm', up, -0.55);
            this.rotateBoneWorld('LeftForeArm', right, -1.5);
            this.rotateBoneWorld('RightArm', right, -0.42);
            this.rotateBoneWorld('RightArm', up, 0.55);
            this.rotateBoneWorld('RightForeArm', right, -1.35);
            break;
          case 2:
            this.rotateBoneWorld('LeftArm', forward, -0.55);
            this.rotateBoneWorld('LeftForeArm', right, -0.8);
            this.rotateBoneWorld('RightArm', forward, 0.55);
            this.rotateBoneWorld('RightForeArm', right, -0.8);
            break;
          case 3:
            this.rotateBoneWorld('LeftArm', right, 0.18);
            this.rotateBoneWorld('RightArm', right, gesture);
            break;
          case 4:
            this.rotateBoneWorld('LeftArm', right, -0.35 + gesture);
            this.rotateBoneWorld('LeftForeArm', right, -0.65);
            this.rotateBoneWorld('RightArm', right, -0.35 - gesture);
            this.rotateBoneWorld('RightForeArm', right, -0.65);
            break;
          case 5:
            this.rotateBoneWorld('LeftArm', right, -0.34);
            this.rotateBoneWorld('LeftForeArm', right, -0.72);
            this.rotateBoneWorld('RightArm', right, -0.34);
            this.rotateBoneWorld('RightForeArm', right, -0.72);
            break;
          default:
            this.rotateBoneWorld('LeftArm', right, gesture * 0.5);
            this.rotateBoneWorld('RightArm', right, -gesture * 0.5);
        }
        const stance = [0.04, 0.13, 0.02, 0.08, 0.17][bv.legMode];
        this.rotateBoneWorld('LeftUpLeg', forward, -stance);
        this.rotateBoneWorld('RightUpLeg', forward, stance);
        if (bv.legMode === 2) this.rotateBoneWorld('LeftLeg', right, 0.2);
        if (bv.legMode === 1) this.rotateBoneWorld('RightLeg', right, 0.16);
      }
      return;
    }
    if (this.pose === 'phone') {
      // Head bowed over the phone, both forearms raised in front; the
      // grip IK afterwards overrides the gripping arm onto its ring.
      this.rotateBoneWorld('Spine1', right, 0.1 + breathe);
      this.rotateBoneWorld('Head', right, 0.42);
      for (const side of ['Left', 'Right'] as const) {
        this.rotateBoneWorld(`${side}Arm`, right, -0.55);
        this.rotateBoneWorld(`${side}ForeArm`, right, -1.05);
      }
      return;
    }

    // Seated: thighs forward horizontal, calves hanging down, feet flat.
    if (seatedBv) {
      this.rotateBoneWorld('Head', up, Math.sin(timeSec * 0.6 * seatedBv.tempo + seatedBv.phase) * seatedBv.headYaw);
      this.rotateBoneWorld('Spine1', forward, seatedBv.torsoLean);
    }
    this.rotateBoneWorld('Spine1', right, 0.06 + breathe);
    this.rotateBoneWorld('Spine1', forward, trainSwayZ * 0.1);
    for (const side of ['Left', 'Right'] as const) {
      const outward = side === 'Left' ? 1 : -1;
      this.rotateBoneWorld(`${side}UpLeg`, right, -1.38);
      this.rotateBoneWorld(`${side}UpLeg`, up, outward * 0.06);
      this.rotateBoneWorld(`${side}Leg`, right, 1.34);
      this.rotateBoneWorld(`${side}Foot`, right, -0.12);
    }
    if (variant === 0) {
      // Looking at phone held over the lap.
      this.rotateBoneWorld('Head', right, 0.45);
      for (const side of ['Left', 'Right'] as const) {
        this.rotateBoneWorld(`${side}Arm`, right, -0.5);
        this.rotateBoneWorld(`${side}ForeArm`, right, -1.0);
      }
    } else if (variant === 1) {
      // Hands resting on thighs, gaze forward.
      this.rotateBoneWorld('Head', right, 0.1);
      for (const side of ['Left', 'Right'] as const) {
        this.rotateBoneWorld(`${side}Arm`, right, -0.62);
        this.rotateBoneWorld(`${side}ForeArm`, right, -0.3);
      }
    } else {
      // One hand gripping the seat edge, other on lap, looking aside.
      this.rotateBoneWorld('Head', up, 0.35);
      this.rotateBoneWorld('Head', right, 0.08);
      this.rotateBoneWorld('LeftArm', forward, 0.55);
      this.rotateBoneWorld('LeftArm', right, -0.15);
      this.rotateBoneWorld('LeftForeArm', right, -0.25);
      this.rotateBoneWorld('RightArm', right, -0.62);
      this.rotateBoneWorld('RightForeArm', right, -0.3);
    }
  }

  private solveGripIk(strapAngle: number): void {
    this.palmWorldPos = null;
    if (!this.grip || !this.armLengths) return;
    const point =
      this.grip.kind === 'strap'
        ? strapGripPointAtAngle(this.grip.point, strapAngle)
        : this.grip.point;
    const target = new THREE.Vector3(point.x, point.y, point.z);
    this.group.updateMatrixWorld(true);

    // Grip with the preferred arm if set; phone pose grips with the
    // anatomical right hand (rig-viewer left, matching GripPoints'
    // assignment estimate) while the other hand holds the phone;
    // otherwise whichever shoulder is closer to the handhold.
    let side: 'Left' | 'Right' =
      this.gripSide ?? (this.pose === 'phone' ? 'Right' : 'Left');
    let bestDist = Infinity;
    if (!this.gripSide && this.pose !== 'phone') {
      for (const s of ['Left', 'Right'] as const) {
        const arm = this.bones.get(`${s}Arm`);
        if (!arm) continue;
        const pos = arm.getWorldPosition(new THREE.Vector3());
        const d = pos.distanceToSquared(target);
        if (d < bestDist) {
          bestDist = d;
          side = s;
        }
      }
    }
    const shoulder = this.bones.get(`${side}Arm`);
    const elbow = this.bones.get(`${side}ForeArm`);
    if (!shoulder || !elbow) return;

    const rotateY = (v: THREE.Vector3): THREE.Vector3 =>
      v.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.homeYaw);
    // Anatomical left is local +x when facing +z.
    const outward = side === 'Left' ? 1 : -1;
    const poleDir = rotateY(new THREE.Vector3(outward, -0.35, -0.25));
    const twistRef = rotateY(new THREE.Vector3(0, 0, 1));
    const lengths = this.armLengths[side];
    this.palmWorldPos = solveArmIk(
      {
        shoulder,
        elbow,
        upperLength: lengths.upper,
        foreLength: lengths.fore,
        axisSign: 1,
      },
      target,
      poleDir,
      twistRef,
    );
    this.group.updateMatrixWorld(true);
  }

  /** Palm world position from the last grip IK solve (null if no grip). */
  getPalmWorldPosition(): THREE.Vector3 | null {
    return this.palmWorldPos?.clone() ?? null;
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
    this.palmWorldPos = null; // falling releases the handhold
    this.lastIdleTime = null;
    this.recoverFrom = null;
    if (!this.ragdollActive) {
      this.captureReference(reference);
      this.ragdollActive = true;
    }
    this.group.position.set(
      this.homePos.x,
      this.homePos.y + this.poseOffsetY,
      this.homePos.z,
    );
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
    this.group.position.set(
      this.homePos.x,
      this.homePos.y + this.poseOffsetY,
      this.homePos.z,
    );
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
