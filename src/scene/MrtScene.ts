import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { StaticColliderSpec } from '../types';
import {
  POLE_COORDS,
  STRAP_PIVOT_Y,
  STRAP_RAIL_ZS,
  STRAP_XS,
} from '../passengers/GripPoints';
import {
  brushedSteelTexture,
  ceilingVentTexture,
  createDynamicTexture,
  drawBannanRouteMap,
  drawLedBoard,
  drawPlatformSign,
  extinguisherLabelTexture,
  floorTexture,
  signTexture,
  wallPanelTexture,
  windowGlassTexture,
  type SignKind,
} from './carriageTextures';
import { BANNAN_STATIONS } from '../game/Stations';
import { routeDisplayState, type DoorSide, type RouteDisplayState } from '../game/RouteDisplay';
import { AD_DESIGNS, adTexture, assignAds, type AdFormat } from './ads';

export interface MrtSceneContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  staticColliders: StaticColliderSpec[];
  /** Current strap swing angle (rad); gripping palms follow the rings. */
  readonly strapAngle: number;
  /** Update route map / LED / platform signs for a station. */
  setStation(currentIndex: number, direction: 1 | -1, ledText: string): void;
  setRouteDisplay(state: RouteDisplayState): void;
  routeDisplayDebug(): { state: RouteDisplayState | null; flashOn: boolean };
  /** Randomly re-assign the 20 ad designs to the carriage ad slots. */
  refreshAds(): void;
  /** Design ids currently shown in each ad slot (verification hook). */
  adDesignIds(): string[];
  /** 0 = doors closed, 1 = fully open (leaves slide apart). */
  setDoorOpen01(t: number): void;
  /** Platform outside the doors (visible while arriving/dwelling). */
  setPlatformVisible(visible: boolean): void;
  update(dt: number, speedKmh: number, accelGs: number, shakeIntensity: number): void;
  dispose(): void;
}

const CAR_HALF_LENGTH = 6.4;
const CAR_HALF_WIDTH = 1.45;
const CAR_HEIGHT = 2.38;

export const DOOR_CLEAR_WIDTH = 1.5;
export const DOOR_CLEAR_HEIGHT = 1.86;
export const CAR_DIMENSIONS = {
  length: CAR_HALF_LENGTH * 2, width: CAR_HALF_WIDTH * 2, height: CAR_HEIGHT,
} as const;
export const SEAT_DEPTH = 0.535;

const TUNNEL_SPAN = 48;
const TUNNEL_PILLAR_COUNT = 16;

/** Clone `geo` transformed into place, for merging into one draw call. */
function placed(
  geo: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const g = geo.clone();
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1),
  );
  g.applyMatrix4(m);
  return g;
}

function box(w: number, h: number, d: number): THREE.BoxGeometry {
  return new THREE.BoxGeometry(w, h, d);
}

function roundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Flat rounded-rect frame (outer shape with a rounded-rect hole). */
function frameGeometry(w: number, h: number, r: number, border: number): THREE.BufferGeometry {
  const shape = roundedRectShape(w, h, r);
  const hole = roundedRectShape(w - border * 2, h - border * 2, Math.max(0.02, r - border));
  shape.holes.push(new THREE.Path(hole.getPoints(24)));
  return new THREE.ShapeGeometry(shape, 24);
}

function tube(points: Array<[number, number, number]>, radius: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(curve, 24, radius, 10, false);
}

/** Fill a geometry with a single vertex colour (for merged multi-colour parts). */
function tinted(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const color = new THREE.Color(hex);
  const count = geo.attributes.position.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

type Tex = THREE.CanvasTexture | null;
/** Optional map props — avoids `map: undefined` warnings under Node tests. */
const mapOnly = (t: Tex) => (t ? { map: t } : {});
const mapEmissive = (t: Tex) => (t ? { map: t, emissiveMap: t } : {});

/**
 * One-piece moulded seat shell profile (reference photos: glossy teal
 * shell, dished seat pan, rolled front edge, reclined back). Shape axes:
 * x = depth from the wall (0..0.535), y = height. Extruded across the
 * seat width, then rotated so depth runs along world z (toward +z);
 * the front cutaway row reuses it rotated 180° with a truncated back.
 */
function seatShellGeometry(backTop: number, frontRow: boolean): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.1, 0.26);
  s.lineTo(0.045, backTop * 0.72);
  s.lineTo(0.075, backTop * 0.72 + 0.025); // groove across the outer back
  s.lineTo(0.02, backTop * 0.72 + 0.05);
  s.lineTo(0.01, backTop - 0.03);
  s.quadraticCurveTo(0.01, backTop + 0.01, 0.07, backTop);
  s.quadraticCurveTo(0.1, backTop - 0.02, 0.12, (backTop + 0.56) / 2);
  s.quadraticCurveTo(0.14, 0.56, 0.19, 0.49);
  s.quadraticCurveTo(0.23, 0.45, 0.3, 0.445); // seat-pan dish
  s.quadraticCurveTo(0.43, 0.44, 0.51, 0.462); // seat top ≈ 0.46
  s.quadraticCurveTo(0.545, 0.455, SEAT_DEPTH, 0.4); // rolled front edge
  s.lineTo(0.51, 0.33);
  s.quadraticCurveTo(0.3, 0.275, 0.12, 0.26);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.44,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.015,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geo.translate(0, 0, -0.22);
  geo.rotateY(-Math.PI / 2); // depth -> +z, width -> x
  if (frontRow) geo.rotateY(Math.PI); // depth -> -z
  return geo;
}

export function createMrtScene(): MrtSceneContext {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0f15);
  scene.fog = new THREE.Fog(0x0b0f15, 10, 28);

  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 60);
  const baseCamPos = new THREE.Vector3(0, 1.82, 6.25);
  const baseLookAt = new THREE.Vector3(0, 1.02, -0.15);
  camera.position.copy(baseCamPos);
  camera.lookAt(baseLookAt);

  // Lighting — bright, even interior like the reference photos.
  scene.add(new THREE.AmbientLight(0xe8f0f6, 0.85));
  scene.add(new THREE.HemisphereLight(0xf5f9ff, 0x3a4652, 0.85));

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.1);
  keyLight.position.set(3.5, 4.5, 4.0);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 16;
  keyLight.shadow.camera.left = -7.5;
  keyLight.shadow.camera.right = 7.5;
  keyLight.shadow.camera.top = 4;
  keyLight.shadow.camera.bottom = -2;
  keyLight.shadow.bias = -0.001;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xbcd6f5, 0.4);
  fillLight.position.set(-4, 2.5, 3);
  scene.add(fillLight);

  // Materials (Taipei MRT palette from the reference photos)
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe9edf0, roughness: 0.55, metalness: 0.05 });
  const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x232a31, roughness: 0.5, metalness: 0.3 });
  const steelTex = brushedSteelTexture();
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xe9eff4, roughness: 0.28, metalness: 0.35,
    ...(steelTex ? { map: steelTex, roughnessMap: steelTex } : {}),
  });
  const tealTrimMat = new THREE.MeshStandardMaterial({ color: 0x0e9aa8, roughness: 0.4, metalness: 0.05 });
  const seatTealMat = new THREE.MeshPhysicalMaterial({
    color: 0x1ac2d0, roughness: 0.26, metalness: 0.0, clearcoat: 0.7, clearcoatRoughness: 0.25,
  });
  const seatNavyMat = new THREE.MeshPhysicalMaterial({
    color: 0x14356e, roughness: 0.26, metalness: 0.0, clearcoat: 0.7, clearcoatRoughness: 0.25,
  });
  const pedestalMat = new THREE.MeshStandardMaterial({ color: 0x565f68, roughness: 0.7, metalness: 0.2 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xf5be18, roughness: 0.55, metalness: 0.05 });
  const redMat = new THREE.MeshPhysicalMaterial({
    color: 0xd92b2b, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.3,
  });
  const ceilLightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, emissive: 0xeef6ff, emissiveIntensity: 1.6, roughness: 0.2,
  });
  const glassTex = windowGlassTexture();
  if (glassTex) {
    glassTex.wrapS = THREE.RepeatWrapping;
    glassTex.wrapT = THREE.RepeatWrapping;
    glassTex.repeat.set(0.55, 1.05);
    glassTex.offset.set(0.5, 0.5);
  }
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    ...mapEmissive(glassTex),
    emissive: 0x8fb6cc,
    emissiveIntensity: glassTex ? 0.35 : 0,
    transparent: true,
    opacity: 0.9,
    roughness: 0.12,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  const partitionGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xcfe4e2, transparent: true, opacity: 0.28, roughness: 0.08, metalness: 0.1,
    side: THREE.DoubleSide,
  });

  const carGroup = new THREE.Group();
  scene.add(carGroup);

  // Geometry buckets merged into one mesh per material (draw-call control).
  const wallGeos: THREE.BufferGeometry[] = [];
  const darkGeos: THREE.BufferGeometry[] = [];
  const steelGeos: THREE.BufferGeometry[] = [];
  const tealGeos: THREE.BufferGeometry[] = [];
  const pedestalGeos: THREE.BufferGeometry[] = [];
  const yellowGeos: THREE.BufferGeometry[] = [];
  const glassGeos: THREE.BufferGeometry[] = [];
  const partitionGeos: THREE.BufferGeometry[] = [];
  const ceilLightGeos: THREE.BufferGeometry[] = [];

  const staticColliders: StaticColliderSpec[] = [];

  // ---- 1. Floor (collider unchanged) + textured floor plane ----
  const floorMesh = new THREE.Mesh(
    box(CAR_HALF_LENGTH * 2, 0.2, CAR_HALF_WIDTH * 2),
    new THREE.MeshStandardMaterial({ color: 0x6b747d, roughness: 0.8 }),
  );
  floorMesh.position.set(0, -0.1, 0);
  carGroup.add(floorMesh);

  const floorPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(CAR_HALF_LENGTH * 2, CAR_HALF_WIDTH * 2),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      ...mapOnly(floorTexture()),
      roughness: 0.42,
      metalness: 0.08,
    }),
  );
  floorPlane.rotation.x = -Math.PI / 2;
  floorPlane.position.y = 0.002;
  floorPlane.receiveShadow = true;
  carGroup.add(floorPlane);

  staticColliders.push({
    center: { x: 0, y: -0.15, z: 0 },
    halfExtents: { x: CAR_HALF_LENGTH, y: 0.15, z: CAR_HALF_WIDTH },
    friction: 0.7,
    restitution: 0.12,
  });

  // Front cutaway sill (low stub of the removed front wall)
  wallGeos.push(placed(box(CAR_HALF_LENGTH * 2, 0.16, 0.08), 0, 0.08, CAR_HALF_WIDTH));
  tealGeos.push(placed(box(CAR_HALF_LENGTH * 2, 0.035, 0.09), 0, 0.175, CAR_HALF_WIDTH));

  // ---- 2. Containment colliders (unchanged) ----
  staticColliders.push({
    center: { x: 0, y: CAR_HEIGHT / 2, z: -CAR_HALF_WIDTH - 0.1 },
    halfExtents: { x: CAR_HALF_LENGTH + 0.2, y: CAR_HEIGHT / 2 + 0.2, z: 0.1 },
    friction: 0.5,
    restitution: 0.2,
  });
  staticColliders.push({
    center: { x: 0, y: CAR_HEIGHT / 2, z: CAR_HALF_WIDTH + 0.1 },
    halfExtents: { x: CAR_HALF_LENGTH + 0.2, y: CAR_HEIGHT / 2 + 0.2, z: 0.1 },
    friction: 0.5,
    restitution: 0.2,
  });
  for (const sign of [-1, 1]) {
    staticColliders.push({
      center: { x: sign * (CAR_HALF_LENGTH + 0.1), y: CAR_HEIGHT / 2, z: 0 },
      halfExtents: { x: 0.1, y: CAR_HEIGHT / 2 + 0.2, z: CAR_HALF_WIDTH + 0.2 },
      friction: 0.5,
      restitution: 0.25,
    });
  }
  staticColliders.push({
    center: { x: 0, y: CAR_HEIGHT + 0.15, z: 0 },
    halfExtents: { x: CAR_HALF_LENGTH + 0.2, y: 0.15, z: CAR_HALF_WIDTH + 0.2 },
    friction: 0.4,
    restitution: 0.1,
  });

  // ---- 3. Back wall: lower panel, header, pillars, windows ----
  wallGeos.push(placed(box(CAR_HALF_LENGTH * 2, 0.92, 0.1), 0, 0.46, -CAR_HALF_WIDTH - 0.05));
  wallGeos.push(placed(box(CAR_HALF_LENGTH * 2, 0.5, 0.12), 0, 2.13, -CAR_HALF_WIDTH - 0.05));
  // Teal stripe along the top of the wall (photo 1)
  tealGeos.push(placed(box(CAR_HALF_LENGTH * 2, 0.07, 0.03), 0, 2.325, -CAR_HALF_WIDTH + 0.01));
  // Stainless window-sill ledge
  steelGeos.push(placed(box(CAR_HALF_LENGTH * 2, 0.035, 0.07), 0, 0.925, -CAR_HALF_WIDTH + 0.02));

  const pillarXs = [-6.25, -4.75, -3.05, -0.95, 0.95, 3.05, 4.75, 6.25];
  for (const px of pillarXs) {
    wallGeos.push(placed(box(0.32, 1.02, 0.12), px, 1.4, -CAR_HALF_WIDTH - 0.05));
  }

  // Lower-wall panel overlay (seams + skirting)
  const wallOverlay = new THREE.Mesh(
    new THREE.PlaneGeometry(CAR_HALF_LENGTH * 2, 0.92),
    new THREE.MeshStandardMaterial({
      color: 0xffffff, ...mapOnly(wallPanelTexture()), roughness: 0.55, metalness: 0.05,
    }),
  );
  wallOverlay.position.set(0, 0.46, -CAR_HALF_WIDTH + 0.006);
  wallOverlay.receiveShadow = true;
  carGroup.add(wallOverlay);

  // Windows: dark rounded frames + tinted glass + centre mullion
  const windowSpecs: Array<{ x: number; w: number }> = [
    { x: -5.5, w: 1.15 },
    { x: -2.0, w: 1.75 },
    { x: 0, w: 1.58 },
    { x: 2.0, w: 1.75 },
    { x: 5.5, w: 1.15 },
  ];
  for (const win of windowSpecs) {
    darkGeos.push(placed(frameGeometry(win.w + 0.1, 1.04, 0.13, 0.07), win.x, 1.4, -CAR_HALF_WIDTH + 0.005));
    glassGeos.push(
      placed(new THREE.ShapeGeometry(roundedRectShape(win.w, 0.94, 0.1), 24), win.x, 1.4, -CAR_HALF_WIDTH - 0.02),
    );
    steelGeos.push(placed(box(0.035, 0.94, 0.03), win.x, 1.4, -CAR_HALF_WIDTH + 0.01));
  }

  // ---- 4. Sliding doors on the back wall ----
  const routeMapGeos: THREE.BufferGeometry[] = [];
  const ledGeos: THREE.BufferGeometry[] = [];
  const doorLampGeos: THREE.BufferGeometry[] = [];
  const doorSideGeos: Record<DoorSide, THREE.BufferGeometry[]> = { left: [], right: [] };
  // Sliding leaves are separate tinted meshes (one draw call each) so
  // they can part at stations; geometry is local to the leaf centre.
  const doorLeaves: Array<{ mesh: THREE.Mesh; baseX: number; dir: number }> = [];
  const leafMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.35, metalness: 0.35,
  });
  for (const dx of [-3.9, 3.9]) {
    for (const side of [-0.375, 0.375]) {
      const leafGeos = [
        tinted(placed(box(0.75, DOOR_CLEAR_HEIGHT, 0.06), 0, DOOR_CLEAR_HEIGHT / 2, 0), 0xd4dade),
        tinted(placed(frameGeometry(0.46, 1.06, 0.16, 0.05), 0, 1.29, 0.035), 0x232a31),
        tinted(
          placed(new THREE.ShapeGeometry(roundedRectShape(0.38, 0.98, 0.13), 24), 0, 1.29, 0.033),
          0x2b4256,
        ),
        tinted(placed(box(0.03, DOOR_CLEAR_HEIGHT, 0.02), -Math.sign(side) * 0.36, DOOR_CLEAR_HEIGHT / 2, 0.032), 0x232a31),
        tinted(placed(box(0.67, 0.16, 0.015), 0, 0.1, 0.035), 0xe9eff4),
      ];
      const unified = leafGeos.map((g) => (g.index ? g.toNonIndexed() : g));
      const leaf = new THREE.Mesh(mergeGeometries(unified), leafMat);
      leaf.position.set(dx + side, 0, -CAR_HALF_WIDTH - 0.02);
      leaf.receiveShadow = true;
      carGroup.add(leaf);
      doorLeaves.push({ mesh: leaf, baseX: dx + side, dir: Math.sign(side) });
    }
    // Threshold, interior warning line, lamp and horizontal grab rail.
    steelGeos.push(placed(box(DOOR_CLEAR_WIDTH, 0.012, 0.16), dx, 0.009, -1.39));
    yellowGeos.push(placed(box(DOOR_CLEAR_WIDTH, 0.008, 0.09), dx, 0.008, -1.25));
    doorLampGeos.push(placed(box(0.09, 0.09, 0.025), dx, 1.91, -CAR_HALF_WIDTH + 0.07));
    for (const side of ['left', 'right'] as const) {
      const sign = side === 'left' ? -1 : 1;
      const shape = new THREE.Shape();
      shape.moveTo(sign * 0.065, 0);
      shape.lineTo(-sign * 0.045, 0.055);
      shape.lineTo(-sign * 0.045, -0.055);
      shape.closePath();
      doorSideGeos[side].push(
        placed(new THREE.ShapeGeometry(shape), dx + sign * 0.22, 1.91, -CAR_HALF_WIDTH + 0.085),
      );
    }
    steelGeos.push(tube([
      [dx - 0.75, 1.98, -1.44], [dx - 0.69, 1.98, -1.31],
      [dx + 0.69, 1.98, -1.31], [dx + 0.75, 1.98, -1.44],
    ], 0.016));
    // Yellow warning strip above the doorway
    yellowGeos.push(placed(box(1.5, 0.035, 0.03), dx, 1.88, -CAR_HALF_WIDTH + 0.01));
    // Route-map strip + LED next-station board
    routeMapGeos.push(placed(new THREE.PlaneGeometry(1.72, 0.215), dx, 2.185, -CAR_HALF_WIDTH + 0.02));
    ledGeos.push(placed(new THREE.PlaneGeometry(1.15, 0.08), dx, 2.035, -CAR_HALF_WIDTH + 0.02));
    darkGeos.push(placed(box(1.78, 0.25, 0.03), dx, 2.185, -CAR_HALF_WIDTH - 0.005));
    darkGeos.push(placed(box(1.21, 0.13, 0.03), dx, 2.035, -CAR_HALF_WIDTH - 0.005));
  }
  const doorLampMat = new THREE.MeshStandardMaterial({
    color: 0x803b0a, emissive: 0xffa000, emissiveIntensity: 0,
  });
  carGroup.add(new THREE.Mesh(mergeGeometries(doorLampGeos), doorLampMat));
  const doorSideMats = { left: doorLampMat.clone(), right: doorLampMat.clone() };
  for (const side of ['left', 'right'] as const) {
    const lamp = new THREE.Mesh(mergeGeometries(doorSideGeos[side]), doorSideMats[side]);
    lamp.name = `${side}-door-indicator`;
    carGroup.add(lamp);
  }

  // ---- 5. End bulkheads with open gangways ----
  for (const sign of [-1, 1]) {
    const ex = sign * CAR_HALF_LENGTH;
    const inward = -sign; // direction toward car centre
    for (const zs of [-0.95, 0.95]) {
      wallGeos.push(placed(box(0.1, CAR_HEIGHT, 1.0), ex, CAR_HEIGHT / 2, zs));
    }
    wallGeos.push(placed(box(0.1, 0.45, 0.92), ex, 2.15, 0));
    tealGeos.push(placed(box(0.03, 0.07, CAR_HALF_WIDTH * 2), ex + inward * 0.06, 2.325, 0));
    // Three receding rubber frames and protective metal side plates.
    for (let layer = 0; layer < 3; layer++) {
      const x = ex - inward * (0.08 + layer * 0.14);
      const halfWidth = 0.49 - layer * 0.035;
      for (const zs of [-halfWidth, halfWidth]) {
        darkGeos.push(placed(box(0.055, 1.95 - layer * 0.08, 0.08), x, 0.98, zs));
      }
      darkGeos.push(placed(box(0.055, 0.08, halfWidth * 2 + 0.08), x, 1.94 - layer * 0.08, 0));
    }
    for (const zs of [-0.54, 0.54]) {
      steelGeos.push(placed(box(0.5, 1.25, 0.04), ex - inward * 0.25, 0.65, zs));
    }
    pedestalGeos.push(placed(box(0.5, 0.04, 0.92), ex - inward * 0.25, -0.02, 0));
    darkGeos.push(placed(box(0.03, 1.86, 0.82), ex - inward * 0.55, 0.93, 0));
    ceilLightGeos.push(placed(box(0.01, 0.35, 0.45), ex - inward * 0.53, 1.35, 0));
    ledGeos.push(placed(new THREE.PlaneGeometry(0.8, 0.11), ex + inward * 0.07, 2.14, 0, 0, inward * Math.PI / 2, 0));
    darkGeos.push(placed(box(0.04, 0.16, 0.86), ex + inward * 0.05, 2.14, 0));
  }

  // ---- 6. Carriage advertisements (20 fictional designs, reshuffled
  //         at every station; see ads.ts) ----
  interface AdSlot {
    mat: THREE.MeshStandardMaterial;
    format: AdFormat;
  }
  const adSlots: AdSlot[] = [];
  const addAdSlot = (
    format: AdFormat,
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    ry = 0,
  ) => {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.38,
      roughness: 0.35,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    carGroup.add(mesh);
    adSlots.push({ mat, format });
  };

  // 6a. Lightbox frames above the windows
  for (const win of windowSpecs) {
    darkGeos.push(placed(box(1.26, 0.36, 0.04), win.x, 2.1, -CAR_HALF_WIDTH + 0.03));
    addAdSlot('lightbox', 1.18, 0.3, win.x, 2.1, -CAR_HALF_WIDTH + 0.055);
  }
  // 6b. Hanging banners along the ceiling fascia (camera side).
  // Kept clear of the door-top route maps / LED boards at x = ±3.9:
  // banners at x = ±4.1 used to hide them completely from the camera.
  for (const [bx, bw] of [[-5.75, 1.9], [0, 3.4], [5.75, 1.9]] as const) {
    steelGeos.push(placed(box(bw + 0.1, 0.03, 0.03), bx, 2.28, 0.72));
    addAdSlot('banner', bw, 0.34, bx, 2.08, 0.72);
  }
  // 6c. Vertical posters on the end bulkheads
  for (const sign of [-1, 1]) {
    const ex = sign * CAR_HALF_LENGTH;
    const inward = -sign;
    darkGeos.push(placed(box(0.04, 1.12, 0.84), ex + inward * 0.04, 1.32, -0.95));
    addAdSlot('poster', 0.74, 1.02, ex + inward * 0.07, 1.32, -0.95, inward * Math.PI / 2);
  }
  // 6d. Window stickers
  for (const wx of [-5.5, -2.0, 2.0, 5.5]) {
    addAdSlot('sticker', 0.56, 0.28, wx + 0.32, 1.66, -CAR_HALF_WIDTH + 0.045);
  }

  let adAssignment: number[] = [];
  const refreshAds = () => {
    adAssignment = assignAds(adSlots.length, adAssignment);
    adSlots.forEach((slot, i) => {
      const tex = adTexture(AD_DESIGNS[adAssignment[i]], slot.format);
      slot.mat.map = tex;
      slot.mat.emissiveMap = tex;
      slot.mat.emissiveIntensity = tex ? 0.38 : 0;
      slot.mat.needsUpdate = true;
    });
  };
  refreshAds();

  // ---- 7. Wall signs (priority / prohibitions / emergency / extinguisher) ----
  const signPlanes = new Map<SignKind, THREE.BufferGeometry[]>();
  const addSign = (kind: SignKind, x: number, y: number, w = 0.17, h = 0.21) => {
    const list = signPlanes.get(kind) ?? [];
    list.push(placed(new THREE.PlaneGeometry(w, h), x, y, -CAR_HALF_WIDTH + 0.065));
    signPlanes.set(kind, list);
  };
  addSign('priority', -6.25, 1.52);
  addSign('priority', 6.25, 1.52);
  addSign('emergency', -4.75, 1.5);
  addSign('emergency', 4.75, 1.5);
  addSign('extinguisher', -3.05, 1.42);
  addSign('extinguisher', 3.05, 1.42);
  addSign('noFood', -0.95, 1.5);
  addSign('noSmoking', 0.95, 1.5);
  for (const [kind, geos] of signPlanes) {
    const tex = signTexture(kind);
    const mesh = new THREE.Mesh(
      mergeGeometries(geos),
      new THREE.MeshStandardMaterial({
        color: 0xffffff, ...mapOnly(tex), roughness: 0.5,
      }),
    );
    carGroup.add(mesh);
  }

  // ---- 8. Fire extinguishers beside the doors (red cylinder + hose) ----
  const redGeos: THREE.BufferGeometry[] = [];
  const hoseGeos: THREE.BufferGeometry[] = [];
  const labelGeos: THREE.BufferGeometry[] = [];
  for (const ex of [-3.05, 3.05]) {
    const ez = -1.3;
    redGeos.push(placed(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 20), ex, 0.28, ez));
    redGeos.push(placed(new THREE.CylinderGeometry(0.032, 0.075, 0.07, 20), ex, 0.525, ez));
    darkGeos.push(placed(new THREE.CylinderGeometry(0.078, 0.082, 0.05, 20), ex, 0.045, ez));
    steelGeos.push(placed(new THREE.CylinderGeometry(0.018, 0.018, 0.06, 10), ex, 0.585, ez));
    steelGeos.push(placed(box(0.13, 0.018, 0.03), ex, 0.625, ez));
    darkGeos.push(placed(box(0.1, 0.014, 0.024), ex + 0.01, 0.608, ez));
    // Hose looping down the side + nozzle
    hoseGeos.push(
      tube(
        [
          [ex + 0.03, 0.6, ez],
          [ex + 0.13, 0.52, ez + 0.03],
          [ex + 0.14, 0.34, ez + 0.05],
          [ex + 0.1, 0.2, ez + 0.06],
        ],
        0.014,
      ),
    );
    hoseGeos.push(placed(new THREE.CylinderGeometry(0.012, 0.026, 0.09, 10), ex + 0.1, 0.15, ez + 0.06, 0.25, 0, 0));
    // Instruction label facing the aisle
    labelGeos.push(
      placed(
        new THREE.CylinderGeometry(0.077, 0.077, 0.24, 20, 1, true, -0.95, 1.9),
        ex, 0.3, ez,
      ),
    );
    // Wall bracket
    steelGeos.push(placed(box(0.05, 0.05, 0.12), ex, 0.42, ez - 0.09));
  }
  carGroup.add(new THREE.Mesh(mergeGeometries(redGeos), redMat));
  carGroup.add(new THREE.Mesh(mergeGeometries(hoseGeos), darkTrimMat));
  const labelTex = extinguisherLabelTexture();
  carGroup.add(
    new THREE.Mesh(
      mergeGeometries(labelGeos),
      new THREE.MeshStandardMaterial({
        color: 0xffffff, ...mapOnly(labelTex), roughness: 0.5, side: THREE.DoubleSide,
      }),
    ),
  );

  // ---- 9. Moulded teal seats + navy priority seats (colliders unchanged) ----
  const seatBays = [
    { x: -5.45, len: 1.45 },
    { x: 0.0, len: 5.2 },
    { x: 5.45, len: 1.45 },
  ];
  const BACK_TOP = 0.96;
  const FRONT_TOP = 0.68; // truncated back on the cutaway row (was backH 0.24)
  const seatTransforms: Record<string, THREE.Matrix4[]> = {
    tealBack: [], navyBack: [], tealFront: [], navyFront: [],
  };
  const dummy = new THREE.Object3D();

  for (const bay of seatBays) {
    const seatCount = Math.round(bay.len / 0.52);
    const pitch = bay.len / seatCount;
    for (const sideSign of [-1, 1]) {
      const seatZ = sideSign * 1.18;
      const isFront = sideSign > 0;
      const backTop = isFront ? FRONT_TOP : BACK_TOP;

      // Recessed pedestal + stainless kick strip
      pedestalGeos.push(placed(box(bay.len - 0.1, 0.3, 0.34), bay.x, 0.15, sideSign * 1.25));
      steelGeos.push(placed(box(bay.len - 0.1, 0.07, 0.02), bay.x, 0.045, sideSign * 1.07));
      // Teal end cheeks closing the bay (thin slice of the shell profile)
      for (const endSign of [-1, 1]) {
        const cheek = seatShellGeometry(backTop, isFront);
        cheek.applyMatrix4(
          new THREE.Matrix4().compose(
            new THREE.Vector3(bay.x + endSign * (bay.len / 2 - 0.02), 0, sideSign * 1.445),
            new THREE.Quaternion(),
            new THREE.Vector3(0.08, 1, 1),
          ),
        );
        tealGeos.push(cheek);
      }

      for (let i = 0; i < seatCount; i++) {
        const sx = bay.x - bay.len / 2 + pitch * (i + 0.5);
        // Priority (navy) seats: the pair nearest each door in the end bays
        const isPriority =
          bay.x !== 0 && (bay.x < 0 ? i >= seatCount - 2 : i < 2);
        dummy.position.set(sx, 0, sideSign * 1.445);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set((pitch - 0.035) / 0.476, 1, 1);
        dummy.updateMatrix();
        const key = `${isPriority ? 'navy' : 'teal'}${isFront ? 'Front' : 'Back'}`;
        seatTransforms[key].push(dummy.matrix.clone());
      }
      // Dividers sit at seams, between seated passengers.
      for (let i = 2; i < seatCount; i += 2) {
        const sx = bay.x - bay.len / 2 + pitch * i;
        steelGeos.push(placed(box(0.025, 0.14, 0.3), sx, 0.55, sideSign * 1.16));
        steelGeos.push(tube([
          [sx, 0.48, sideSign * 1.31],
          [sx, 0.62, sideSign * 1.31],
          [sx, 0.62, sideSign * 1.01],
        ], 0.012));
      }

      // Physics collider for seat row (unchanged)
      staticColliders.push({
        center: { x: bay.x, y: 0.23, z: seatZ },
        halfExtents: { x: bay.len / 2, y: 0.23, z: 0.25 },
        friction: 0.55,
        restitution: 0.15,
      });
    }
  }

  const seatMeshes: Array<[THREE.BufferGeometry, THREE.Material, THREE.Matrix4[]]> = [
    [seatShellGeometry(BACK_TOP, false), seatTealMat, seatTransforms.tealBack],
    [seatShellGeometry(BACK_TOP, false), seatNavyMat, seatTransforms.navyBack],
    [seatShellGeometry(FRONT_TOP, true), seatTealMat, seatTransforms.tealFront],
    [seatShellGeometry(FRONT_TOP, true), seatNavyMat, seatTransforms.navyFront],
  ];
  for (const [geo, mat, transforms] of seatMeshes) {
    const inst = new THREE.InstancedMesh(geo, mat, transforms.length);
    transforms.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.castShadow = true;
    inst.receiveShadow = true;
    carGroup.add(inst);
  }

  // ---- 10. Glass partitions + curved grab rails at the door bays ----
  for (const px of [-4.68, -2.66, 2.66, 4.68]) {
    for (const sideSign of [-1, 1]) {
      partitionGeos.push(placed(box(0.015, 1.26, 0.48), px, 0.99, sideSign * 1.19));
      pedestalGeos.push(placed(box(0.04, 0.36, 0.5), px, 0.18, sideSign * 1.19));
      // Stainless edge tube curving from floor to the wall over the glass
      steelGeos.push(
        tube(
          [
            [px, 0.04, sideSign * 0.94],
            [px, 0.9, sideSign * 0.94],
            [px, 1.48, sideSign * 0.96],
            [px, 1.64, sideSign * 1.16],
            [px, 1.66, sideSign * 1.42],
          ],
          0.017,
        ),
      );
    }
  }
  // Curved grab rails flanking each back-wall door
  for (const dx of [-3.9, 3.9]) {
    for (const off of [-0.92, 0.92]) {
      const gx = dx + off;
      steelGeos.push(
        tube(
          [
            [gx, 0.04, -1.04],
            [gx, 0.9, -1.04],
            [gx, 1.42, -1.06],
            [gx, 1.58, -1.24],
            [gx, 1.6, -1.42],
          ],
          0.017,
        ),
      );
    }
  }

  // ---- 11. Ceiling, light strips, AC vents ----
  wallGeos.push(placed(box(CAR_HALF_LENGTH * 2, 0.08, 2.2), 0, CAR_HEIGHT + 0.04, -0.35));
  // Front fascia + teal stripe on the cutaway ceiling edge
  wallGeos.push(placed(box(CAR_HALF_LENGTH * 2, 0.14, 0.05), 0, CAR_HEIGHT - 0.03, 0.75));
  tealGeos.push(placed(box(CAR_HALF_LENGTH * 2, 0.04, 0.055), 0, CAR_HEIGHT - 0.12, 0.75));
  // Recessed centre panel
  const ceilPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(CAR_HALF_LENGTH * 2, 1.05),
    new THREE.MeshStandardMaterial({ color: 0xe8edf1, roughness: 0.6 }),
  );
  ceilPanel.rotation.x = Math.PI / 2;
  ceilPanel.position.set(0, CAR_HEIGHT - 0.005, -0.35);
  carGroup.add(ceilPanel);

  for (const lz of [-0.92, 0.28]) {
    for (let lx = -5.0; lx <= 5.01; lx += 2.5) {
      pedestalGeos.push(placed(box(2.3, 0.025, 0.3), lx, CAR_HEIGHT - 0.008, lz));
      ceilLightGeos.push(placed(box(2.2, 0.03, 0.24), lx, CAR_HEIGHT - 0.012, lz));
    }
  }
  const ventTex = ceilingVentTexture();
  for (const vz of [-1.28, 0.58]) {
    const vent = new THREE.Mesh(
      new THREE.PlaneGeometry(CAR_HALF_LENGTH * 2 - 0.4, 0.2),
      new THREE.MeshStandardMaterial({
        color: 0xffffff, ...mapOnly(ventTex), roughness: 0.6,
      }),
    );
    vent.rotation.x = Math.PI / 2;
    vent.position.set(0, CAR_HEIGHT - 0.006, vz);
    carGroup.add(vent);
  }

  // ---- 12. Overhead rails, hangers, crossbars, stanchion poles ----
  for (const rz of STRAP_RAIL_ZS) {
    steelGeos.push(
      placed(new THREE.CylinderGeometry(0.018, 0.018, CAR_HALF_LENGTH * 1.9, 12), 0, STRAP_PIVOT_Y, rz, 0, 0, Math.PI / 2),
    );
    // Rail ends curve up to the ceiling
    for (const endSign of [-1, 1]) {
      steelGeos.push(
        tube(
          [
            [endSign * 5.95, STRAP_PIVOT_Y, rz],
            [endSign * 6.18, STRAP_PIVOT_Y + 0.1, rz],
            [endSign * 6.32, STRAP_PIVOT_Y + 0.28, rz],
          ],
          0.018,
        ),
      );
    }
    for (const hx of [-5.2, -2.6, 0, 2.6, 5.2]) {
      steelGeos.push(
        placed(new THREE.CylinderGeometry(0.011, 0.011, CAR_HEIGHT - STRAP_PIVOT_Y, 8), hx, (CAR_HEIGHT + STRAP_PIVOT_Y) / 2, rz),
      );
    }
  }
  for (const cx of [-2.6, 0, 2.6]) {
    steelGeos.push(
      placed(new THREE.CylinderGeometry(0.016, 0.016, 0.92, 10), cx, STRAP_PIVOT_Y, 0, Math.PI / 2, 0, 0),
    );
  }

  for (const [px, pz] of POLE_COORDS) {
    steelGeos.push(placed(new THREE.CylinderGeometry(0.02, 0.02, CAR_HEIGHT, 12), px, CAR_HEIGHT / 2, pz));
    steelGeos.push(placed(new THREE.CylinderGeometry(0.045, 0.055, 0.035, 14), px, 0.018, pz));
    steelGeos.push(placed(new THREE.CylinderGeometry(0.03, 0.03, 0.05, 12), px, CAR_HEIGHT - 0.03, pz));

    staticColliders.push({
      center: { x: px, y: CAR_HEIGHT / 2, z: pz },
      halfExtents: { x: 0.03, y: CAR_HEIGHT / 2, z: 0.03 },
      friction: 0.3,
      restitution: 0.35,
    });
  }

  // ---- 13. Triangular hand straps (one InstancedMesh, swings in update) ----
  // Geometry is built around the rail pivot; the ring's bottom bar sits
  // 0.31 m below it (y = 1.71), matching GripPoints.STRAP_GRIP_Y.
  const strapGeo = mergeGeometries([
    tinted(placed(box(0.026, 0.2, 0.009), 0, -0.1, 0), 0x4a5158), // band
    tinted(placed(box(0.115, 0.019, 0.019), 0, -0.31, 0), 0xffffff), // bottom bar
    tinted(placed(box(0.019, 0.128, 0.019), 0.026, -0.257, 0, 0, 0, 0.46), 0xffffff),
    tinted(placed(box(0.019, 0.128, 0.019), -0.026, -0.257, 0, 0, 0, -0.46), 0xffffff),
    tinted(placed(new THREE.SphereGeometry(0.013, 10, 8), 0, -0.205, 0), 0xffffff),
    tinted(placed(new THREE.SphereGeometry(0.012, 10, 8), 0.052, -0.31, 0), 0xffffff),
    tinted(placed(new THREE.SphereGeometry(0.012, 10, 8), -0.052, -0.31, 0), 0xffffff),
  ]);
  const strapData: Array<{ x: number; z: number }> = [];
  for (const rz of STRAP_RAIL_ZS) {
    for (const sx of STRAP_XS) strapData.push({ x: sx, z: rz });
  }
  const strapMesh = new THREE.InstancedMesh(
    strapGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.05 }),
    strapData.length,
  );
  const strapTeal = new THREE.Color(0x14b8c6);
  const strapYellow = new THREE.Color(0xf5be18); // priority-seat area
  strapData.forEach((s, i) => {
    const priority = Math.abs(Math.abs(s.x) - 4.26) < 0.1;
    const nearDoor = Math.abs(Math.abs(s.x) - 3.9) < 1.0;
    strapMesh.setColorAt(i, priority || nearDoor ? strapYellow : strapTeal);
  });
  if (strapMesh.instanceColor) strapMesh.instanceColor.needsUpdate = true;
  carGroup.add(strapMesh);

  // ---- 14. Merge the material buckets ----
  const addMerged = (
    geos: THREE.BufferGeometry[],
    mat: THREE.Material,
    opts: { cast?: boolean; receive?: boolean } = {},
  ) => {
    if (geos.length === 0) return;
    // ExtrudeGeometry is non-indexed; unify before merging with boxes/tubes.
    const unified = geos.some((g) => !g.index)
      ? geos.map((g) => (g.index ? g.toNonIndexed() : g))
      : geos;
    const mesh = new THREE.Mesh(mergeGeometries(unified), mat);
    mesh.castShadow = opts.cast ?? false;
    mesh.receiveShadow = opts.receive ?? false;
    carGroup.add(mesh);
  };
  addMerged(wallGeos, wallMat, { receive: true });
  addMerged(darkGeos, darkTrimMat);
  addMerged(steelGeos, steelMat, { cast: true });
  addMerged(tealGeos, tealTrimMat);
  addMerged(pedestalGeos, pedestalMat, { receive: true });
  addMerged(yellowGeos, yellowMat);
  addMerged(glassGeos, glassMat);
  addMerged(partitionGeos, partitionGlassMat);
  addMerged(ceilLightGeos, ceilLightMat);

  const routeDyn = createDynamicTexture(2048, 256);
  carGroup.add(
    new THREE.Mesh(
      mergeGeometries(routeMapGeos),
      new THREE.MeshStandardMaterial({
        color: 0xffffff, ...mapEmissive(routeDyn.texture),
        emissive: 0xffffff, emissiveIntensity: 0.35,
        roughness: 0.4,
      }),
    ),
  );
  const ledDyn = createDynamicTexture(768, 96);
  carGroup.add(
    new THREE.Mesh(
      mergeGeometries(ledGeos),
      new THREE.MeshStandardMaterial({
        color: 0x111111, ...mapEmissive(ledDyn.texture),
        emissive: 0xffffff, emissiveIntensity: 0.9,
        roughness: 0.4,
      }),
    ),
  );

  // ---- Platform outside the back-wall doors (station dwell) ----
  const platformGroup = new THREE.Group();
  platformGroup.visible = false;
  scene.add(platformGroup);
  const platformFloor = new THREE.Mesh(
    box(14, 0.12, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x9aa3ab, roughness: 0.8 }),
  );
  platformFloor.position.set(0, -0.06, -2.55);
  platformGroup.add(platformFloor);
  const platformEdge = new THREE.Mesh(
    mergeGeometries([
      tinted(placed(box(14, 0.025, 0.32), 0, 0.012, -1.72), 0xf5be18),
      tinted(placed(box(14, 0.025, 0.055), 0, 0.012, -1.51), 0xffffff),
    ]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
  );
  platformGroup.add(platformEdge);
  // Platform screen doors: fixed panels and two groups of sliding leaves.
  const psdFixed: THREE.BufferGeometry[] = [];
  const psdMoving: THREE.BufferGeometry[][] = [[], []];
  const psdPanel = (x: number, w: number, target: THREE.BufferGeometry[]) => {
    target.push(tinted(placed(box(w, 1.8, 0.025), x, 0.94, -1.82), 0x99b7bd));
    for (const edge of [-1, 1]) {
      target.push(tinted(placed(box(0.035, 1.85, 0.05), x + edge * w / 2, 0.94, -1.8), 0xe9eff4));
    }
    target.push(tinted(placed(box(w, 0.04, 0.05), x, 1.84, -1.8), 0xe9eff4));
  };
  for (const dx of [-3.9, 3.9]) {
    psdPanel(dx - 1.15, 0.8, psdFixed);
    psdPanel(dx + 1.15, 0.8, psdFixed);
    psdPanel(dx - 0.375, 0.75, psdMoving[0]);
    psdPanel(dx + 0.375, 0.75, psdMoving[1]);
  }
  const psdMat = new THREE.MeshStandardMaterial({
    vertexColors: true, transparent: true, opacity: 0.38, roughness: 0.2, metalness: 0.25,
  });
  platformGroup.add(new THREE.Mesh(mergeGeometries(psdFixed), psdMat));
  const psdLeaves = psdMoving.map((geos) => {
    const mesh = new THREE.Mesh(mergeGeometries(geos), psdMat);
    platformGroup.add(mesh);
    return mesh;
  });
  const platformWall = new THREE.Mesh(
    box(14, 3.4, 0.15),
    new THREE.MeshStandardMaterial({ color: 0xdfe5ea, roughness: 0.7 }),
  );
  platformWall.position.set(0, 1.7, -3.7);
  platformGroup.add(platformWall);
  const platformStripe = new THREE.Mesh(
    box(14, 0.22, 0.04),
    new THREE.MeshStandardMaterial({ color: 0x0070bd, roughness: 0.5 }),
  );
  platformStripe.position.set(0, 2.62, -3.6);
  platformGroup.add(platformStripe);
  const signDyn = createDynamicTexture(1024, 300);
  for (const sx of [-3.9, 3.9]) {
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 0.76),
      new THREE.MeshStandardMaterial({
        color: 0xffffff, ...mapEmissive(signDyn.texture),
        emissive: 0xffffff, emissiveIntensity: 0.45, roughness: 0.4,
      }),
    );
    sign.position.set(sx, 1.85, -3.61);
    platformGroup.add(sign);
  }
  for (const cx of [-6, -1.3, 1.3, 6]) {
    const column = new THREE.Mesh(
      box(0.34, 3.4, 0.34),
      new THREE.MeshStandardMaterial({ color: 0xb9c3cb, roughness: 0.6 }),
    );
    column.position.set(cx, 1.7, -3.35);
    platformGroup.add(column);
  }

  // ---- 15. Tunnel outside the windows (instanced, scrolls in update) ----
  const tunnelGroup = new THREE.Group();
  scene.add(tunnelGroup);

  const tunnelBack = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 8),
    new THREE.MeshBasicMaterial({ color: 0x0d121a }),
  );
  tunnelBack.position.set(0, 1.5, -5.2);
  tunnelGroup.add(tunnelBack);

  const tunnelXs: number[] = [];
  for (let i = 0; i < TUNNEL_PILLAR_COUNT; i++) {
    tunnelXs.push(-TUNNEL_SPAN / 2 + (i / TUNNEL_PILLAR_COUNT) * TUNNEL_SPAN);
  }
  const tunnelPillars = new THREE.InstancedMesh(
    box(0.32, 4.6, 0.45),
    new THREE.MeshStandardMaterial({ color: 0x202a36, roughness: 0.85 }),
    TUNNEL_PILLAR_COUNT,
  );
  const tunnelLamps = new THREE.InstancedMesh(
    box(0.9, 0.08, 0.08),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    TUNNEL_PILLAR_COUNT,
  );
  const tunnelStreaks = new THREE.InstancedMesh(
    box(1.4, 0.04, 0.04),
    new THREE.MeshBasicMaterial({ color: 0x3b5370 }),
    TUNNEL_PILLAR_COUNT,
  );
  const tunnelCable = new THREE.InstancedMesh(
    box(2.9, 0.12, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x52606a, roughness: 0.8 }),
    TUNNEL_PILLAR_COUNT,
  );
  const tunnelSignals = new THREE.InstancedMesh(
    box(0.13, 0.13, 0.08),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
    TUNNEL_PILLAR_COUNT,
  );
  const tunnelMarkers = new THREE.InstancedMesh(
    box(0.25, 0.16, 0.04),
    new THREE.MeshBasicMaterial({ color: 0xe6edf0 }),
    TUNNEL_PILLAR_COUNT,
  );
  tunnelXs.forEach((_, i) => {
    tunnelLamps.setColorAt(i, new THREE.Color(i % 2 === 0 ? 0xffe4a0 : 0x4cc9f0));
    tunnelSignals.setColorAt(i, new THREE.Color(i % 2 === 0 ? 0x20e060 : 0xff3030));
  });
  if (tunnelLamps.instanceColor) tunnelLamps.instanceColor.needsUpdate = true;
  if (tunnelSignals.instanceColor) tunnelSignals.instanceColor.needsUpdate = true;
  tunnelGroup.add(tunnelPillars, tunnelLamps, tunnelStreaks, tunnelCable, tunnelSignals, tunnelMarkers);

  const syncTunnel = () => {
    tunnelXs.forEach((x, i) => {
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.position.set(x, 1.5, -3.1);
      dummy.updateMatrix();
      tunnelPillars.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x + 1.2, 1.75, -3.6);
      dummy.updateMatrix();
      tunnelLamps.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x + 1.4, 1.05, -4.1);
      dummy.updateMatrix();
      tunnelStreaks.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x + 1.5, 0.7, -3.9);
      dummy.updateMatrix();
      tunnelCable.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x + 0.35, 1.45, -3.02);
      dummy.updateMatrix();
      tunnelSignals.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x + 0.35, 0.95, -3.02);
      dummy.updateMatrix();
      tunnelMarkers.setMatrixAt(i, dummy.matrix);
    });
    tunnelPillars.instanceMatrix.needsUpdate = true;
    tunnelLamps.instanceMatrix.needsUpdate = true;
    tunnelStreaks.instanceMatrix.needsUpdate = true;
    tunnelCable.instanceMatrix.needsUpdate = true;
    tunnelSignals.instanceMatrix.needsUpdate = true;
    tunnelMarkers.instanceMatrix.needsUpdate = true;
  };

  let strapAngle = 0;
  let strapVel = 0;
  let shakeTime = 0;
  let lastAdStation = -1;

  let routeState: RouteDisplayState | null = null;
  let displayTime = 0;
  let displayFlashOn = true;

  const redrawRouteDisplay = () => {
    if (!routeState) return;
    const state = routeState;
    routeDyn.update((ctx, w, h) => drawBannanRouteMap(ctx, w, h, state, displayFlashOn));
    const fastFlash = state.flash === 'arriving' || state.flash === 'door-warning';
    ledDyn.update((ctx, w, h) => drawLedBoard(ctx, w, h, state.ledText, !fastFlash || displayFlashOn));
    const intensity = displayFlashOn ? 1.5 : 0;
    doorSideMats.left.emissiveIntensity = state.doorSide === 'left' ? intensity : 0;
    doorSideMats.right.emissiveIntensity = state.doorSide === 'right' ? intensity : 0;
    doorLampMat.emissiveIntensity = state.phase === 'running' || state.phase === 'departing' ? 0 : intensity;
  };

  const setRouteDisplay = (state: RouteDisplayState) => {
    if (routeState && JSON.stringify(routeState) === JSON.stringify(state)) return;
    const previous = routeState;
    routeState = { ...state };
    displayTime = 0;
    displayFlashOn = true;
    // Ads reshuffle once per station, including calls from the legacy API.
    if (state.currentIndex !== lastAdStation) {
      if (lastAdStation !== -1) refreshAds();
      lastAdStation = state.currentIndex;
    }
    redrawRouteDisplay();
    if (!previous || previous.currentIndex !== state.currentIndex
      || previous.displayDirection !== state.displayDirection) {
      signDyn.update((ctx, w, h) =>
        drawPlatformSign(ctx, w, h, BANNAN_STATIONS[state.currentIndex].name, state.displayDirection),
      );
    }
  };

  const syncStraps = (timeMs: number) => {
    strapData.forEach((s, i) => {
      const phaseOffset = Math.sin(timeMs * 0.004 + i * 0.9) * 0.025;
      dummy.position.set(s.x, STRAP_PIVOT_Y, s.z);
      dummy.rotation.set(0, 0, strapAngle + phaseOffset);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      strapMesh.setMatrixAt(i, dummy.matrix);
    });
    strapMesh.instanceMatrix.needsUpdate = true;
  };

  syncTunnel();
  syncStraps(0);

  return {
    scene,
    camera,
    staticColliders,
    get strapAngle() {
      return strapAngle;
    },
    refreshAds,
    adDesignIds: () => adAssignment.map((i) => AD_DESIGNS[i].id),
    setRouteDisplay,
    routeDisplayDebug: () => ({ state: routeState, flashOn: displayFlashOn }),
    setStation(currentIndex: number, direction: 1 | -1, ledText: string) {
      setRouteDisplay({
        ...routeDisplayState({ stationIndex: currentIndex, direction, phase: 'running' }),
        ledText,
      });
    },
    setDoorOpen01(t: number) {
      const open = Math.min(1, Math.max(0, t));
      for (const leaf of doorLeaves) {
        leaf.mesh.position.x = leaf.baseX + leaf.dir * open * 0.75;
      }
      psdLeaves[0].position.x = -open * 0.75;
      psdLeaves[1].position.x = open * 0.75;
    },
    setPlatformVisible(visible: boolean) {
      platformGroup.visible = visible;
    },
    update(dt: number, speedKmh: number, accelGs: number, shakeIntensity: number) {
      if (routeState) {
        displayTime += dt;
        const rate = routeState.flash === 'next' ? 2 : 4;
        const flashOn = routeState.flash === null || Math.floor(displayTime * rate) % 2 === 0;
        if (flashOn !== displayFlashOn) {
          displayFlashOn = flashOn;
          redrawRouteDisplay();
        }
      }
      // Scroll tunnel segments opposite to train +X travel
      const metersPerSec = speedKmh / 3.6;
      const halfSpan = TUNNEL_SPAN / 2;
      for (let i = 0; i < tunnelXs.length; i++) {
        tunnelXs[i] -= metersPerSec * dt;
        if (tunnelXs[i] < -halfSpan) {
          tunnelXs[i] += TUNNEL_SPAN;
        } else if (tunnelXs[i] > halfSpan) {
          tunnelXs[i] -= TUNNEL_SPAN;
        }
      }
      syncTunnel();

      // Spring-damper swing for triangular hand straps
      const targetAngle = THREE.MathUtils.clamp(-accelGs * 0.55, -0.65, 0.65);
      const springForce = (targetAngle - strapAngle) * 28 - strapVel * 4.5;
      strapVel += springForce * dt;
      strapAngle += strapVel * dt;
      syncStraps(performance.now());

      // Camera forward lunge & shake on emergency brake + subtle train vibration
      shakeTime += dt * 42;
      const speedJitter = (speedKmh / 90) * 0.006;
      const ambientVibY = Math.sin(shakeTime * 0.65) * speedJitter;

      const lungeX = THREE.MathUtils.clamp(-accelGs * 0.22, -0.15, 0.55);
      const shakeX = Math.sin(shakeTime * 1.7) * shakeIntensity * 0.14;
      const shakeY = Math.cos(shakeTime * 2.1) * shakeIntensity * 0.11 + ambientVibY;
      const shakeZ = Math.sin(shakeTime * 1.3) * shakeIntensity * 0.08;

      camera.position.set(
        baseCamPos.x + lungeX + shakeX,
        baseCamPos.y + shakeY,
        baseCamPos.z + shakeZ,
      );
      camera.lookAt(
        baseLookAt.x + lungeX * 0.7,
        baseLookAt.y + shakeY * 0.5,
        baseLookAt.z,
      );
    },
    dispose() {
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            const std = m as THREE.MeshStandardMaterial;
            std.map?.dispose();
            std.emissiveMap?.dispose();
            m.dispose();
          }
        }
      });
    },
  };
}
