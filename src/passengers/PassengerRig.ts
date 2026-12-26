import * as THREE from 'three';
import type {
  PoseType,
  Quat,
  RagdollJointSpec,
  RagdollPartKey,
  RagdollPartSpec,
  Transform,
  Vec3,
} from '../types';
import { GNM_PEOPLE, type GnmPartData } from './gnmData';
import { AraVisual, type AraPassengerSpec } from './AraPassenger';
import { strapGripPointAtAngle, type GripAssignment } from './GripPoints';
import { solveArmIk } from './armIk';

/** Number of GNM-generated passengers available (first N spawns use them). */
export const GNM_PASSENGER_COUNT = GNM_PEOPLE.length;
export const gnmMassKg = (i: number): number => GNM_PEOPLE[i].massKg;

// Decoded GNM geometries are shared across respawns and never disposed.
const gnmGeometryCache = new Map<string, THREE.BufferGeometry>();

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function gnmPartGeometry(personIndex: number, key: RagdollPartKey): THREE.BufferGeometry {
  const cacheKey = `${personIndex}:${key}`;
  const cached = gnmGeometryCache.get(cacheKey);
  if (cached) return cached;

  const part: GnmPartData = GNM_PEOPLE[personIndex].parts[key];
  const posBytes = decodeBase64(part.p);
  const posI16 = new Int16Array(posBytes.buffer, posBytes.byteOffset, posBytes.byteLength / 2);
  const positions = new Float32Array(posI16.length);
  for (let i = 0; i < posI16.length; i++) positions[i] = posI16[i] / 1000;

  const colBytes = decodeBase64(part.c);
  const colors = new Float32Array(colBytes.length);
  for (let i = 0; i < colBytes.length; i++) colors[i] = colBytes[i] / 255;

  const idxBytes = decodeBase64(part.i);
  const indices = new Uint16Array(idxBytes.buffer, idxBytes.byteOffset, idxBytes.byteLength / 2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals(); // normals not stored (saves ~25% data)
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  gnmGeometryCache.set(cacheKey, geo);
  return geo;
}

export interface PassengerAppearance {
  heightScale: number;
  widthScale: number;
  massKg: number;
  skinColor: number;
  shirtColor: number;
  pantsColor: number;
  shoeColor: number;
  hairColor: number;
  accessory: 'shortHair' | 'bobHair' | 'cap' | 'beanie' | 'bun';
}

const SKIN_TONES = [0xf4cbb0, 0xebc09e, 0xdca57d, 0xc3855c, 0x8d5524, 0xf8d9c6];
const SHIRT_COLORS = [
  0x264653, 0x2a9d8f, 0xe76f51, 0x457b9d, 0xf4a261, 0xe63946,
  0xf1faee, 0x3d405b, 0x6d597a, 0x588157, 0xffb703, 0x219ebc,
];
const PANTS_COLORS = [0x1d2d44, 0x2b2d42, 0x3c4048, 0x4a4e69, 0x5c4d3c, 0x111827];
const HAIR_COLORS = [0x1a1412, 0x3b2820, 0x5a3e28, 0x8c6239, 0x9ca3af, 0x2f1b14];
const ACCESSORIES: PassengerAppearance['accessory'][] = [
  'shortHair',
  'bobHair',
  'cap',
  'beanie',
  'bun',
];

export function randomAppearance(seedIndex: number): PassengerAppearance {
  const pick = <T,>(arr: T[], offset: number): T =>
    arr[(seedIndex * 7 + offset + Math.floor(Math.random() * arr.length)) % arr.length];

  const heightScale = 0.88 + Math.random() * 0.24; // ~1.52m to 1.92m
  const widthScale = 0.86 + Math.random() * 0.3;
  const massKg = Math.round(52 * heightScale * widthScale + Math.random() * 14);

  return {
    heightScale,
    widthScale,
    massKg,
    skinColor: pick(SKIN_TONES, 1),
    shirtColor: pick(SHIRT_COLORS, 2),
    pantsColor: pick(PANTS_COLORS, 3),
    shoeColor: 0x1f242b,
    hairColor: pick(HAIR_COLORS, 4),
    accessory: pick(ACCESSORIES, 5),
  };
}

interface BoneHierarchy {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  neck: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  markers: Record<RagdollPartKey, THREE.Object3D>;
}

export class PassengerRig {
  readonly visualGroup = new THREE.Group();
  readonly partMeshes: Record<RagdollPartKey, THREE.Group>;
  readonly partSpecs: RagdollPartSpec[];
  readonly jointSpecs: RagdollJointSpec[];

  private readonly bones: BoneHierarchy;
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly animSeed = Math.random() * Math.PI * 2;
  private readonly araVisual: AraVisual | null;
  private lastStandingTransforms: Record<RagdollPartKey, Transform> | null = null;
  private lastAnimTimeSec = 0;
  private lastSwayZ = 0;
  private lastStrapAngle = 0;
  /** Arm segment lengths for grip IK (shoulder->elbow, elbow->palm). */
  private readonly armUpperLength: number;
  private readonly armForeLength: number;
  /** Palm world position after the last grip IK solve, if gripping. */
  private palmWorldPos: THREE.Vector3 | null = null;
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();

  constructor(
    public homePos: Vec3,
    public homeYaw: number,
    readonly pose: PoseType,
    readonly appearance: PassengerAppearance,
    /** When set, visual meshes come from this GNM-generated person instead
     *  of capsules. Physics specs, bones and poses are unchanged. */
    readonly gnmIndex: number | null = null,
    /** Ara passenger spec: skinned GLB replaces the GNM meshes once loaded
     *  (GNM parts remain as fallback). Physics specs are unchanged. */
    readonly araPassenger: AraPassengerSpec | null = null,
    /** Handhold this passenger grips while standing (strap ring / pole). */
    readonly grip: GripAssignment | null = null,
  ) {
    const h = appearance.heightScale;
    const w = appearance.widthScale;

    // Dimensions scaled cleanly
    const torsoRadius = 0.145 * w;
    const torsoHalfH = 0.19 * h;
    const headRadius = 0.115 * (0.6 + 0.4 * h);
    const upperArmR = 0.048 * w;
    const upperArmHalfH = 0.11 * h;
    const forearmR = 0.042 * w;
    const forearmHalfH = 0.105 * h;
    const thighR = 0.068 * w;
    const thighHalfH = 0.15 * h;
    const calfR = 0.054 * w;
    const calfHalfH = 0.15 * h;

    this.armUpperLength = (upperArmHalfH + upperArmR * 0.55) * 2;
    // Forearm marker offset + hand length beyond it (GNM forearm meshes
    // extend ~0.32m past the marker to the fingertips).
    this.armForeLength = forearmHalfH + forearmR * 0.55 + 0.33 * h;

    const skinMat = new THREE.MeshStandardMaterial({
      color: appearance.skinColor,
      roughness: 0.68,
    });
    const shirtMat = new THREE.MeshStandardMaterial({
      color: appearance.shirtColor,
      roughness: 0.65,
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: appearance.pantsColor,
      roughness: 0.72,
    });
    const shoeMat = new THREE.MeshStandardMaterial({
      color: appearance.shoeColor,
      roughness: 0.8,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: appearance.hairColor,
      roughness: 0.75,
    });
    this.materials.push(skinMat, shirtMat, pantsMat, shoeMat, hairMat);

    // Build invisible skeletal hierarchy for smooth standing animation
    const root = new THREE.Group();
    root.position.set(homePos.x, homePos.y, homePos.z);
    root.rotation.y = homeYaw;

    const legHeight = (thighHalfH * 2 + thighR * 2) * 0.52 + (calfHalfH * 2 + calfR * 2) * 0.52;
    const pelvisY = legHeight + 0.02;

    const pelvis = new THREE.Group();
    pelvis.position.set(0, pelvisY, 0);
    root.add(pelvis);

    const torso = new THREE.Group();
    torso.position.set(0, 0.05, 0);
    pelvis.add(torso);

    const torsoCenterY = torsoHalfH + torsoRadius * 0.7;
    const torsoMarker = new THREE.Object3D();
    torsoMarker.position.set(0, torsoCenterY, 0);
    torso.add(torsoMarker);

    const shoulderY = torsoCenterY + torsoHalfH + 0.02;
    const neck = new THREE.Group();
    neck.position.set(0, shoulderY + 0.08, 0);
    torso.add(neck);

    const headMarker = new THREE.Object3D();
    headMarker.position.set(0, headRadius * 0.85, 0);
    neck.add(headMarker);

    const shoulderX = torsoRadius + upperArmR + 0.02;
    const makeArm = (side: -1 | 1) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * shoulderX, shoulderY, 0);
      torso.add(shoulder);

      const upperCenterOffset = -(upperArmHalfH + upperArmR * 0.55);
      const upperMarker = new THREE.Object3D();
      upperMarker.position.set(0, upperCenterOffset, 0);
      shoulder.add(upperMarker);

      const elbow = new THREE.Group();
      elbow.position.set(0, upperCenterOffset * 2, 0);
      shoulder.add(elbow);

      const foreCenterOffset = -(forearmHalfH + forearmR * 0.55);
      const foreMarker = new THREE.Object3D();
      foreMarker.position.set(0, foreCenterOffset, 0);
      elbow.add(foreMarker);

      return { shoulder, elbow, upperMarker, foreMarker };
    };

    const leftArm = makeArm(-1);
    const rightArm = makeArm(1);

    const hipX = torsoRadius * 0.56;
    const makeLeg = (side: -1 | 1) => {
      const hip = new THREE.Group();
      hip.position.set(side * hipX, 0, 0);
      pelvis.add(hip);

      const thighCenterOffset = -(thighHalfH + thighR * 0.5);
      const thighMarker = new THREE.Object3D();
      thighMarker.position.set(0, thighCenterOffset, 0);
      hip.add(thighMarker);

      const knee = new THREE.Group();
      knee.position.set(0, thighCenterOffset * 2, 0);
      hip.add(knee);

      const calfCenterOffset = -(calfHalfH + calfR * 0.5);
      const calfMarker = new THREE.Object3D();
      calfMarker.position.set(0, calfCenterOffset, 0);
      knee.add(calfMarker);

      return { hip, knee, thighMarker, calfMarker };
    };

    const leftLeg = makeLeg(-1);
    const rightLeg = makeLeg(1);

    this.bones = {
      root,
      pelvis,
      torso,
      neck,
      leftShoulder: leftArm.shoulder,
      leftElbow: leftArm.elbow,
      rightShoulder: rightArm.shoulder,
      rightElbow: rightArm.elbow,
      leftHip: leftLeg.hip,
      leftKnee: leftLeg.knee,
      rightHip: rightLeg.hip,
      rightKnee: rightLeg.knee,
      markers: {
        torso: torsoMarker,
        head: headMarker,
        leftUpperArm: leftArm.upperMarker,
        leftForearm: leftArm.foreMarker,
        rightUpperArm: rightArm.upperMarker,
        rightForearm: rightArm.foreMarker,
        leftThigh: leftLeg.thighMarker,
        leftCalf: leftLeg.calfMarker,
        rightThigh: rightLeg.thighMarker,
        rightCalf: rightLeg.calfMarker,
      },
    };

    // Create visual meshes for each ragdoll segment. GNM passengers use
    // generated body meshes (vertex colours); others use capsules. Both
    // share the same 10 part groups driven by bones / ragdoll transforms.
    if (gnmIndex !== null) {
      const gnmMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.68,
      });
      this.materials.push(gnmMat);
      const makeGnmGroup = (key: RagdollPartKey) => {
        const g = new THREE.Group();
        const mesh = new THREE.Mesh(gnmPartGeometry(gnmIndex, key), gnmMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        g.add(mesh);
        this.visualGroup.add(g);
        return g;
      };
      this.partMeshes = {
        torso: makeGnmGroup('torso'),
        head: makeGnmGroup('head'),
        leftUpperArm: makeGnmGroup('leftUpperArm'),
        leftForearm: makeGnmGroup('leftForearm'),
        rightUpperArm: makeGnmGroup('rightUpperArm'),
        rightForearm: makeGnmGroup('rightForearm'),
        leftThigh: makeGnmGroup('leftThigh'),
        leftCalf: makeGnmGroup('leftCalf'),
        rightThigh: makeGnmGroup('rightThigh'),
        rightCalf: makeGnmGroup('rightCalf'),
      };
      if (pose === 'phone') {
        const phoneGeo = new THREE.BoxGeometry(0.065, 0.12, 0.012);
        const phoneMat = new THREE.MeshStandardMaterial({
          color: 0x1b263b,
          emissive: 0x72efdd,
          emissiveIntensity: 1.2,
        });
        this.geometries.push(phoneGeo);
        this.materials.push(phoneMat);
        const phoneMesh = new THREE.Mesh(phoneGeo, phoneMat);
        phoneMesh.position.set(0, -(forearmHalfH + forearmR * 0.7), 0.05);
        phoneMesh.rotation.x = -0.6;
        this.partMeshes.rightForearm.add(phoneMesh);
      }
    } else {
      // Create visual meshes for each ragdoll segment
      const makeCapsuleGroup = (
        radius: number,
        halfHeight: number,
        mat: THREE.Material,
      ) => {
        const g = new THREE.Group();
        const geo = new THREE.CapsuleGeometry(radius, halfHeight * 2, 6, 12);
        this.geometries.push(geo);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        g.add(mesh);
        this.visualGroup.add(g);
        return g;
      };

      const headGroup = new THREE.Group();
      const headGeo = new THREE.SphereGeometry(headRadius, 14, 12);
      this.geometries.push(headGeo);
      const headMesh = new THREE.Mesh(headGeo, skinMat);
      headMesh.castShadow = true;
      headGroup.add(headMesh);

      // Eyes so facing direction is clear
      const eyeGeo = new THREE.SphereGeometry(headRadius * 0.12, 6, 6);
      this.geometries.push(eyeGeo);
      for (const ex of [-0.34, 0.34]) {
        const eye = new THREE.Mesh(eyeGeo, shoeMat);
        eye.position.set(ex * headRadius, headRadius * 0.1, headRadius * 0.9);
        headGroup.add(eye);
      }

      // Hair / Hat accessory
      this.addHeadAccessory(headGroup, headRadius, appearance.accessory, hairMat, shirtMat);
      this.visualGroup.add(headGroup);

      const torsoGroup = makeCapsuleGroup(torsoRadius, torsoHalfH, shirtMat);
      const leftUpperGroup = makeCapsuleGroup(upperArmR, upperArmHalfH, shirtMat);
      const leftForeGroup = makeCapsuleGroup(forearmR, forearmHalfH, skinMat);
      const rightUpperGroup = makeCapsuleGroup(upperArmR, upperArmHalfH, shirtMat);
      const rightForeGroup = makeCapsuleGroup(forearmR, forearmHalfH, skinMat);
      const leftThighGroup = makeCapsuleGroup(thighR, thighHalfH, pantsMat);
      const leftCalfGroup = makeCapsuleGroup(calfR, calfHalfH, pantsMat);
      const rightThighGroup = makeCapsuleGroup(thighR, thighHalfH, pantsMat);
      const rightCalfGroup = makeCapsuleGroup(calfR, calfHalfH, pantsMat);

      // Simple shoes at bottom of calves
      const shoeGeo = new THREE.BoxGeometry(calfR * 2.1, calfR * 1.1, calfR * 3.1);
      this.geometries.push(shoeGeo);
      for (const cg of [leftCalfGroup, rightCalfGroup]) {
        const shoe = new THREE.Mesh(shoeGeo, shoeMat);
        shoe.position.set(0, -(calfHalfH + calfR * 0.65), calfR * 0.45);
        shoe.castShadow = true;
        cg.add(shoe);
      }

      // Glowing phone prop for 'phone' pose
      if (pose === 'phone') {
        const phoneGeo = new THREE.BoxGeometry(0.065, 0.12, 0.012);
        const phoneMat = new THREE.MeshStandardMaterial({
          color: 0x1b263b,
          emissive: 0x72efdd,
          emissiveIntensity: 1.2,
        });
        this.geometries.push(phoneGeo);
        this.materials.push(phoneMat);
        const phoneMesh = new THREE.Mesh(phoneGeo, phoneMat);
        phoneMesh.position.set(0, -(forearmHalfH + forearmR * 0.7), 0.05);
        phoneMesh.rotation.x = -0.6;
        rightForeGroup.add(phoneMesh);
      }

      this.partMeshes = {
        torso: torsoGroup,
        head: headGroup,
        leftUpperArm: leftUpperGroup,
        leftForearm: leftForeGroup,
        rightUpperArm: rightUpperGroup,
        rightForearm: rightForeGroup,
        leftThigh: leftThighGroup,
        leftCalf: leftCalfGroup,
        rightThigh: rightThighGroup,
        rightCalf: rightCalfGroup,
      };
    }

    this.araVisual = araPassenger
      ? new AraVisual(
          araPassenger.modelFile,
          homePos,
          homeYaw,
          () => {
            // Model loaded: hide the GNM fallback parts.
            for (const g of Object.values(this.partMeshes)) g.visible = false;
          },
          undefined,
          grip,
          araPassenger.gripSide ?? null,
          pose,
          araPassenger.index,
        )
      : null;
    if (this.araVisual) this.visualGroup.add(this.araVisual.group);

    // Pose initially and snapshot transforms for physics creation
    this.applyStandingAnimation(0, 0);
    const initialTransforms = this.getBoneWorldTransforms();
    this.syncVisualsToTransforms(initialTransforms);

    this.partSpecs = [
      { key: 'torso', shape: 'capsule', radius: torsoRadius, halfHeight: torsoHalfH, massFraction: 0.38, initialTransform: initialTransforms.torso },
      { key: 'head', shape: 'sphere', radius: headRadius, halfHeight: 0, massFraction: 0.1, initialTransform: initialTransforms.head },
      { key: 'leftUpperArm', shape: 'capsule', radius: upperArmR, halfHeight: upperArmHalfH, massFraction: 0.05, initialTransform: initialTransforms.leftUpperArm },
      { key: 'leftForearm', shape: 'capsule', radius: forearmR, halfHeight: forearmHalfH, massFraction: 0.04, initialTransform: initialTransforms.leftForearm },
      { key: 'rightUpperArm', shape: 'capsule', radius: upperArmR, halfHeight: upperArmHalfH, massFraction: 0.05, initialTransform: initialTransforms.rightUpperArm },
      { key: 'rightForearm', shape: 'capsule', radius: forearmR, halfHeight: forearmHalfH, massFraction: 0.04, initialTransform: initialTransforms.rightForearm },
      { key: 'leftThigh', shape: 'capsule', radius: thighR, halfHeight: thighHalfH, massFraction: 0.1, initialTransform: initialTransforms.leftThigh },
      { key: 'leftCalf', shape: 'capsule', radius: calfR, halfHeight: calfHalfH, massFraction: 0.07, initialTransform: initialTransforms.leftCalf },
      { key: 'rightThigh', shape: 'capsule', radius: thighR, halfHeight: thighHalfH, massFraction: 0.1, initialTransform: initialTransforms.rightThigh },
      { key: 'rightCalf', shape: 'capsule', radius: calfR, halfHeight: calfHalfH, massFraction: 0.07, initialTransform: initialTransforms.rightCalf },
    ];

    // Local-space joint anchors linking each child segment to its parent
    const upperOffset = upperArmHalfH + upperArmR * 0.55;
    const foreOffset = forearmHalfH + forearmR * 0.55;
    const thighOffset = thighHalfH + thighR * 0.5;
    const calfOffset = calfHalfH + calfR * 0.5;

    this.jointSpecs = [
      {
        partA: 'torso',
        partB: 'head',
        anchorA: { x: 0, y: torsoHalfH + torsoRadius * 0.7, z: 0 },
        anchorB: { x: 0, y: -headRadius * 0.9, z: 0 },
        coneAngle: 0.65,
        twistAngle: 0.55,
      },
      {
        partA: 'torso',
        partB: 'leftUpperArm',
        anchorA: { x: -shoulderX, y: torsoHalfH + 0.02, z: 0 },
        anchorB: { x: 0, y: upperOffset, z: 0 },
        coneAngle: 1.25,
        twistAngle: 0.8,
      },
      {
        partA: 'leftUpperArm',
        partB: 'leftForearm',
        anchorA: { x: 0, y: -upperOffset, z: 0 },
        anchorB: { x: 0, y: foreOffset, z: 0 },
        coneAngle: 1.15,
        twistAngle: 0.5,
      },
      {
        partA: 'torso',
        partB: 'rightUpperArm',
        anchorA: { x: shoulderX, y: torsoHalfH + 0.02, z: 0 },
        anchorB: { x: 0, y: upperOffset, z: 0 },
        coneAngle: 1.25,
        twistAngle: 0.8,
      },
      {
        partA: 'rightUpperArm',
        partB: 'rightForearm',
        anchorA: { x: 0, y: -upperOffset, z: 0 },
        anchorB: { x: 0, y: foreOffset, z: 0 },
        coneAngle: 1.15,
        twistAngle: 0.5,
      },
      {
        partA: 'torso',
        partB: 'leftThigh',
        anchorA: { x: -hipX, y: -(torsoHalfH + torsoRadius * 0.55), z: 0 },
        anchorB: { x: 0, y: thighOffset, z: 0 },
        coneAngle: 1.05,
        twistAngle: 0.45,
      },
      {
        partA: 'leftThigh',
        partB: 'leftCalf',
        anchorA: { x: 0, y: -thighOffset, z: 0 },
        anchorB: { x: 0, y: calfOffset, z: 0 },
        coneAngle: 1.15,
        twistAngle: 0.25,
      },
      {
        partA: 'torso',
        partB: 'rightThigh',
        anchorA: { x: hipX, y: -(torsoHalfH + torsoRadius * 0.55), z: 0 },
        anchorB: { x: 0, y: thighOffset, z: 0 },
        coneAngle: 1.05,
        twistAngle: 0.45,
      },
      {
        partA: 'rightThigh',
        partB: 'rightCalf',
        anchorA: { x: 0, y: -thighOffset, z: 0 },
        anchorB: { x: 0, y: calfOffset, z: 0 },
        coneAngle: 1.15,
        twistAngle: 0.25,
      },
    ];
  }

  private addHeadAccessory(
    headGroup: THREE.Group,
    r: number,
    accessory: PassengerAppearance['accessory'],
    hairMat: THREE.Material,
    hatMat: THREE.Material,
  ): void {
    if (accessory === 'cap') {
      const crownGeo = new THREE.SphereGeometry(r * 1.06, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
      const brimGeo = new THREE.BoxGeometry(r * 1.5, r * 0.16, r * 1.15);
      this.geometries.push(crownGeo, brimGeo);
      const crown = new THREE.Mesh(crownGeo, hatMat);
      crown.position.y = r * 0.1;
      const brim = new THREE.Mesh(brimGeo, hatMat);
      brim.position.set(0, r * 0.22, r * 0.85);
      headGroup.add(crown, brim);
    } else if (accessory === 'beanie') {
      const beanieGeo = new THREE.SphereGeometry(r * 1.08, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6);
      this.geometries.push(beanieGeo);
      const beanie = new THREE.Mesh(beanieGeo, hatMat);
      beanie.position.y = r * 0.12;
      headGroup.add(beanie);
    } else {
      const capGeo = new THREE.SphereGeometry(r * 1.05, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58);
      this.geometries.push(capGeo);
      const hair = new THREE.Mesh(capGeo, hairMat);
      hair.position.y = r * 0.08;
      hair.rotation.x = -0.22;
      headGroup.add(hair);

      if (accessory === 'bun') {
        const bunGeo = new THREE.SphereGeometry(r * 0.45, 8, 8);
        this.geometries.push(bunGeo);
        const bun = new THREE.Mesh(bunGeo, hairMat);
        bun.position.set(0, r * 0.65, -r * 0.85);
        headGroup.add(bun);
      } else if (accessory === 'bobHair') {
        const sideGeo = new THREE.BoxGeometry(r * 2.05, r * 1.1, r * 1.25);
        this.geometries.push(sideGeo);
        const bob = new THREE.Mesh(sideGeo, hairMat);
        bob.position.set(0, -r * 0.1, -r * 0.25);
        headGroup.add(bob);
      }
    }
  }

  applyStandingAnimation(
    timeSec: number,
    trainSwayZ: number,
    strapAngle = 0,
  ): void {
    this.lastAnimTimeSec = timeSec;
    this.lastSwayZ = trainSwayZ;
    this.lastStrapAngle = strapAngle;
    const t = timeSec + this.animSeed;
    const b = this.bones;

    // Reset base rotations
    b.pelvis.rotation.set(0, 0, trainSwayZ * 0.12);
    b.torso.rotation.set(0, 0, 0);
    b.neck.rotation.set(0, 0, 0);
    b.leftShoulder.rotation.set(0, 0, 0);
    b.leftElbow.rotation.set(0, 0, 0);
    b.rightShoulder.rotation.set(0, 0, 0);
    b.rightElbow.rotation.set(0, 0, 0);
    b.leftHip.rotation.set(0, 0, 0);
    b.leftKnee.rotation.set(0, 0, 0);
    b.rightHip.rotation.set(0, 0, 0);
    b.rightKnee.rotation.set(0, 0, 0);

    const idleBob = Math.sin(t * 1.9) * 0.02;
    b.torso.rotation.z = Math.sin(t * 1.1) * 0.03 + trainSwayZ * 0.15;
    b.torso.rotation.x = idleBob;

    if (this.pose === 'grab') {
      // Right arm raised up gripping overhead handrail/strap; left arm relaxed
      b.rightShoulder.rotation.set(-2.55 + Math.sin(t * 1.5) * 0.04, 0, 0.18);
      b.rightElbow.rotation.set(-0.45, 0, 0);
      b.leftShoulder.rotation.set(0.08 + Math.sin(t * 1.6) * 0.04, 0, -0.1);
      b.leftElbow.rotation.set(-0.22, 0, 0);
      b.neck.rotation.set(Math.sin(t * 0.8) * 0.04, Math.sin(t * 0.5) * 0.14, 0);
    } else if (this.pose === 'phone') {
      // Head bowed down looking at glowing smartphone held in front
      b.neck.rotation.set(0.46 + Math.sin(t * 2.1) * 0.03, 0, 0);
      b.torso.rotation.x = 0.08;
      b.rightShoulder.rotation.set(-0.62, -0.25, 0.08);
      b.rightElbow.rotation.set(-1.35 + Math.sin(t * 4.0) * 0.03, 0, 0);
      b.leftShoulder.rotation.set(-0.58, 0.25, -0.08);
      b.leftElbow.rotation.set(-1.32, 0, 0);
    } else if (this.pose === 'seated') {
      // Seated on a bench: thighs forward, calves down, hands on lap.
      // Sway rolls the torso along the train axis; the seat keeps the
      // pelvis planted, so only the upper body leans.
      b.pelvis.rotation.z = trainSwayZ * 0.05;
      b.torso.rotation.set(-0.05, 0, Math.sin(t * 1.1) * 0.02 + trainSwayZ * 0.12);
      const phoneDown = Math.sin(this.animSeed) > 0.2;
      b.neck.rotation.set(
        phoneDown ? 0.42 + Math.sin(t * 2.1) * 0.03 : 0.05,
        Math.sin(t * 0.5) * 0.1,
        -trainSwayZ * 0.05,
      );
      b.leftShoulder.rotation.set(-0.48, 0.12, -0.14);
      b.leftElbow.rotation.set(phoneDown ? -1.15 : -0.8, 0, 0);
      b.rightShoulder.rotation.set(-0.48, -0.12, 0.14);
      b.rightElbow.rotation.set(phoneDown ? -1.18 : -0.84, 0, 0);
      b.leftHip.rotation.set(-1.42, 0, -0.07);
      b.leftKnee.rotation.set(1.38, 0, 0);
      b.rightHip.rotation.set(-1.38, 0, 0.07);
      b.rightKnee.rotation.set(1.34, 0, 0);
    } else {
      // Idle / zoning out (放空)
      b.leftShoulder.rotation.set(Math.sin(t * 1.4) * 0.06, 0, -0.12);
      b.leftElbow.rotation.set(-0.15, 0, 0);
      b.rightShoulder.rotation.set(-Math.sin(t * 1.4) * 0.06, 0, 0.12);
      b.rightElbow.rotation.set(-0.15, 0, 0);
      b.neck.rotation.set(0.04, Math.sin(t * 0.7) * 0.18, Math.sin(t * 0.6) * 0.05);
    }

    if (this.pose !== 'seated') {
      // Slight stance weight shift
      b.leftHip.rotation.set(-0.04, 0, -0.04);
      b.leftKnee.rotation.set(0.08, 0, 0);
      b.rightHip.rotation.set(0.04, 0, 0.04);
      b.rightKnee.rotation.set(0.05, 0, 0);
    }

    b.root.updateMatrixWorld(true);
    this.solveGripIk(strapAngle);
  }

  /** Move the home slot (boarding/alighting walk drives this). */
  setHome(pos: Vec3, yaw: number): void {
    this.homePos = { ...pos };
    this.homeYaw = yaw;
    this.bones.root.position.set(pos.x, pos.y, pos.z);
    this.bones.root.rotation.y = yaw;
    this.araVisual?.setHome(pos, yaw);
  }

  /**
   * Walking pose for boarding/alighting (GNM fallback skeleton; the Ara
   * visual gets the same phase via syncWalking). Legs/arms swing
   * opposite-phase; `phase` advances with distance travelled.
   */
  applyWalkingAnimation(timeSec: number, phase: number): void {
    this.lastAnimTimeSec = timeSec;
    this.lastSwayZ = 0;
    const b = this.bones;
    const swing = Math.sin(phase);
    const swingOpp = Math.sin(phase + Math.PI);
    b.root.position.set(
      this.homePos.x,
      this.homePos.y + Math.abs(Math.cos(phase)) * 0.03,
      this.homePos.z,
    );
    b.root.rotation.set(0, this.homeYaw, Math.sin(phase) * 0.03);
    b.pelvis.rotation.set(0.05, swing * 0.08, 0);
    b.torso.rotation.set(0.06, -swing * 0.06, 0);
    b.neck.rotation.set(-0.03, 0, 0);
    b.leftHip.rotation.set(-swing * 0.55, 0, -0.03);
    b.leftKnee.rotation.set(Math.max(0, -swingOpp) * 0.75 + 0.06, 0, 0);
    b.rightHip.rotation.set(-swingOpp * 0.55, 0, 0.03);
    b.rightKnee.rotation.set(Math.max(0, -swing) * 0.75 + 0.06, 0, 0);
    b.leftShoulder.rotation.set(-swingOpp * 0.34, 0, -0.1);
    b.leftElbow.rotation.set(-0.3 - Math.max(0, swingOpp) * 0.2, 0, 0);
    b.rightShoulder.rotation.set(-swing * 0.34, 0, 0.1);
    b.rightElbow.rotation.set(-0.3 - Math.max(0, swing) * 0.2, 0, 0);
    b.root.updateMatrixWorld(true);
    this.palmWorldPos = null;
  }

  /** Sync visuals for the walking state (Ara gait + fallback parts). */
  syncWalking(
    transforms: Record<RagdollPartKey, Transform>,
    phase: number,
  ): void {
    this.araVisual?.updateWalking(this.lastAnimTimeSec, phase);
    (Object.keys(this.partMeshes) as RagdollPartKey[]).forEach((key) => {
      const meshGroup = this.partMeshes[key];
      const xf = transforms[key];
      meshGroup.position.set(xf.position.x, xf.position.y, xf.position.z);
      meshGroup.quaternion.set(xf.rotation.x, xf.rotation.y, xf.rotation.z, xf.rotation.w);
    });
  }

  /**
   * Place the gripping palm exactly on the assigned handhold. Runs
   * after the pose/sway is applied, so the hand stays planted on the
   * ring or pole while the body sways. Ragdoll sync does not call this:
   * falling releases the grip, and recovery lerps back to the standing
   * transforms (which include the IK arm), re-gripping on arrival.
   */
  private solveGripIk(strapAngle: number): void {
    this.palmWorldPos = null;
    if (!this.grip || this.pose === 'seated') return;
    const b = this.bones;
    const base = this.grip.point;
    const point =
      this.grip.kind === 'strap'
        ? strapGripPointAtAngle(base, strapAngle)
        : base;
    const target = new THREE.Vector3(point.x, point.y, point.z);

    // Phone pose grips with the left hand (right holds the phone);
    // otherwise use whichever shoulder is closer to the handhold.
    let side: -1 | 1;
    if (this.pose === 'phone') {
      side = -1;
    } else {
      const leftPos = b.leftShoulder.getWorldPosition(new THREE.Vector3());
      const rightPos = b.rightShoulder.getWorldPosition(new THREE.Vector3());
      side =
        leftPos.distanceToSquared(target) <= rightPos.distanceToSquared(target)
          ? -1
          : 1;
    }
    const shoulder = side < 0 ? b.leftShoulder : b.rightShoulder;
    const elbow = side < 0 ? b.leftElbow : b.rightElbow;

    // The non-gripping arm relaxes (grab pose pre-raises the right arm).
    if (this.pose === 'grab') {
      const otherShoulder = side < 0 ? b.rightShoulder : b.leftShoulder;
      const otherElbow = side < 0 ? b.rightElbow : b.leftElbow;
      otherShoulder.rotation.set(0.08, 0, side < 0 ? 0.1 : -0.1);
      otherElbow.rotation.set(-0.22, 0, 0);
    }

    const yaw = this.homeYaw;
    const rotateY = (v: THREE.Vector3): THREE.Vector3 =>
      v.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    // Elbow bends outward, slightly down and back, like a real grip.
    const poleDir = rotateY(new THREE.Vector3(side * 1, -0.35, -0.25));
    const twistRef = rotateY(new THREE.Vector3(0, 0, 1));

    b.root.updateMatrixWorld(true);
    this.palmWorldPos = solveArmIk(
      {
        shoulder,
        elbow,
        upperLength: this.armUpperLength,
        foreLength: this.armForeLength,
        axisSign: -1,
      },
      target,
      poleDir,
      twistRef,
    );
    b.root.updateMatrixWorld(true);
  }

  /** Palm world position from the last grip IK solve (null if no grip). */
  getPalmWorldPosition(): THREE.Vector3 | null {
    return this.palmWorldPos?.clone() ?? null;
  }

  getBoneWorldTransforms(): Record<RagdollPartKey, Transform> {
    this.bones.root.updateMatrixWorld(true);
    const out = {} as Record<RagdollPartKey, Transform>;
    (Object.keys(this.bones.markers) as RagdollPartKey[]).forEach((key) => {
      const marker = this.bones.markers[key];
      marker.getWorldPosition(this.tmpPos);
      marker.getWorldQuaternion(this.tmpQuat);
      out[key] = {
        position: { x: this.tmpPos.x, y: this.tmpPos.y, z: this.tmpPos.z },
        rotation: { x: this.tmpQuat.x, y: this.tmpQuat.y, z: this.tmpQuat.z, w: this.tmpQuat.w },
      };
    });
    return out;
  }

  syncVisualsToTransforms(
    transforms: Record<RagdollPartKey, Transform>,
    mode: 'standing' | 'ragdoll' = 'standing',
  ): void {
    if (mode === 'standing') {
      this.lastStandingTransforms = transforms;
      this.araVisual?.updateStanding(
        this.lastAnimTimeSec,
        this.lastSwayZ,
        this.lastStrapAngle,
      );
    } else {
      this.palmWorldPos = null; // falling releases the handhold
      this.araVisual?.updateRagdoll(
        transforms,
        this.lastStandingTransforms ?? transforms,
      );
    }
    (Object.keys(this.partMeshes) as RagdollPartKey[]).forEach((key) => {
      const meshGroup = this.partMeshes[key];
      const xf = transforms[key];
      meshGroup.position.set(xf.position.x, xf.position.y, xf.position.z);
      meshGroup.quaternion.set(xf.rotation.x, xf.rotation.y, xf.rotation.z, xf.rotation.w);
    });
  }

  lerpVisualsToward(targets: Record<RagdollPartKey, Transform>, alpha: number): void {
    this.araVisual?.updateRecovering(this.lastAnimTimeSec, this.lastSwayZ, alpha);
    const tPos = new THREE.Vector3();
    const tQuat = new THREE.Quaternion();
    (Object.keys(this.partMeshes) as RagdollPartKey[]).forEach((key) => {
      const meshGroup = this.partMeshes[key];
      const xf = targets[key];
      tPos.set(xf.position.x, xf.position.y, xf.position.z);
      tQuat.set(xf.rotation.x, xf.rotation.y, xf.rotation.z, xf.rotation.w);
      meshGroup.position.lerp(tPos, alpha);
      meshGroup.quaternion.slerp(tQuat, alpha);
    });
  }

  setFlashHighlight(active: boolean): void {
    this.araVisual?.setFlashHighlight(active);
    for (const mat of this.materials) {
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.emissive.setHex(active ? 0xff4d6d : 0x000000);
        mat.emissiveIntensity = active ? 0.35 : 0;
      }
    }
  }

  dispose(): void {
    this.araVisual?.dispose();
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}

export function quatToThree(q: Quat): THREE.Quaternion {
  return new THREE.Quaternion(q.x, q.y, q.z, q.w);
}
