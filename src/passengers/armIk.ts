import * as THREE from 'three';

/**
 * Minimal two-bone arm IK used to place a passenger's palm exactly on a
 * handhold (strap ring / pole). The shoulder and elbow are Object3D
 * groups/bones whose segment direction is a fixed local axis
 * (`axisSign` -1 for the GNM rig, whose arms point down local -Y;
 * +1 for Ara/Mixamo bones, whose child joint sits at local +Y).
 *
 * The elbow is placed with the law of cosines toward `poleDir`
 * (outward from the body), then both joints are aimed along their
 * segment directions. If the target is beyond reach the arm extends
 * straight toward it, so the palm ends as close as physically possible.
 */
export interface ArmIkChain {
  shoulder: THREE.Object3D;
  elbow: THREE.Object3D;
  /** Shoulder -> elbow length. */
  upperLength: number;
  /** Elbow -> palm length (includes hand beyond the wrist joint). */
  foreLength: number;
  /** Local axis the segment points along: -1 for -Y, +1 for +Y. */
  axisSign: 1 | -1;
}

const tmpS = new THREE.Vector3();
const tmpT = new THREE.Vector3();
const tmpDir = new THREE.Vector3();
const tmpElbow = new THREE.Vector3();
const tmpPole = new THREE.Vector3();
const tmpAxisY = new THREE.Vector3();
const tmpAxisX = new THREE.Vector3();
const tmpAxisZ = new THREE.Vector3();
const tmpMat = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpParentQuat = new THREE.Quaternion();

function aimJoint(
  joint: THREE.Object3D,
  segmentDir: THREE.Vector3,
  axisSign: 1 | -1,
  twistRef: THREE.Vector3,
): void {
  if (!joint.parent) return;
  // Bone local Y maps to axisSign * segmentDir.
  tmpAxisY.copy(segmentDir).multiplyScalar(axisSign).normalize();
  tmpAxisX.crossVectors(tmpAxisY, twistRef);
  if (tmpAxisX.lengthSq() < 1e-6) {
    tmpAxisX.set(1, 0, 0).cross(tmpAxisY);
  }
  tmpAxisX.normalize();
  tmpAxisZ.crossVectors(tmpAxisX, tmpAxisY).normalize();
  tmpMat.makeBasis(tmpAxisX, tmpAxisY, tmpAxisZ);
  tmpQuat.setFromRotationMatrix(tmpMat);
  joint.parent.getWorldQuaternion(tmpParentQuat);
  joint.quaternion.copy(tmpParentQuat.invert().multiply(tmpQuat));
  joint.updateMatrixWorld(true);
}

/**
 * Solve the arm so the palm touches `target` (world). `poleDir` is the
 * world direction the elbow should bend toward; `twistRef` is the world
 * direction the palm/back-of-hand roughly faces (body forward).
 * Returns the palm world position after solving.
 */
export function solveArmIk(
  chain: ArmIkChain,
  target: THREE.Vector3,
  poleDir: THREE.Vector3,
  twistRef: THREE.Vector3,
): THREE.Vector3 {
  chain.shoulder.updateWorldMatrix(true, false);
  chain.shoulder.getWorldPosition(tmpS);
  tmpT.copy(target);

  const l1 = chain.upperLength;
  const l2 = chain.foreLength;
  tmpDir.copy(tmpT).sub(tmpS);
  const dist = THREE.MathUtils.clamp(tmpDir.length(), 0.05, l1 + l2 - 0.001);
  tmpDir.normalize();
  // Clamp the effective target into the reachable sphere.
  tmpT.copy(tmpS).addScaledVector(tmpDir, dist);

  // Elbow position: distance along shoulder->target axis + perpendicular
  // offset toward the pole direction.
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  tmpPole.copy(poleDir).addScaledVector(tmpDir, -poleDir.dot(tmpDir));
  if (tmpPole.lengthSq() < 1e-6) tmpPole.set(0, -1, 0);
  tmpPole.normalize();
  tmpElbow.copy(tmpS).addScaledVector(tmpDir, a).addScaledVector(tmpPole, h);

  const upperDir = new THREE.Vector3().subVectors(tmpElbow, tmpS).normalize();
  aimJoint(chain.shoulder, upperDir, chain.axisSign, twistRef);

  chain.elbow.updateWorldMatrix(true, false);
  const elbowPos = new THREE.Vector3();
  chain.elbow.getWorldPosition(elbowPos);
  const foreDir = new THREE.Vector3().subVectors(tmpT, elbowPos).normalize();
  aimJoint(chain.elbow, foreDir, chain.axisSign, twistRef);

  // Palm = elbow + foreDir * foreLength (by construction on target
  // unless clamped by reach).
  return elbowPos.addScaledVector(foreDir, l2);
}
