import * as THREE from 'three';
import type { StaticColliderSpec } from '../types';
import {
  POLE_COORDS,
  STRAP_PIVOT_Y,
  STRAP_RAIL_ZS,
  STRAP_XS,
} from '../passengers/GripPoints';

export interface MrtSceneContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  staticColliders: StaticColliderSpec[];
  /** Current strap swing angle (rad); gripping palms follow the rings. */
  readonly strapAngle: number;
  update(dt: number, speedKmh: number, accelGs: number, shakeIntensity: number): void;
  dispose(): void;
}

const CAR_HALF_LENGTH = 6.4;
const CAR_HALF_WIDTH = 1.45;
const CAR_HEIGHT = 2.38;

const TUNNEL_SPAN = 48;
const TUNNEL_PILLAR_COUNT = 16;

export function createMrtScene(): MrtSceneContext {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0f15);
  scene.fog = new THREE.Fog(0x0b0f15, 10, 28);

  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 60);
  const baseCamPos = new THREE.Vector3(0, 1.82, 6.25);
  const baseLookAt = new THREE.Vector3(0, 1.02, -0.15);
  camera.position.copy(baseCamPos);
  camera.lookAt(baseLookAt);

  // Lighting
  const ambient = new THREE.AmbientLight(0xdce6f2, 0.65);
  scene.add(ambient);

  const hemi = new THREE.HemisphereLight(0xf3f7ff, 0x263242, 0.8);
  scene.add(hemi);

  const keyLight1 = new THREE.DirectionalLight(0xffffff, 1.15);
  keyLight1.position.set(3.5, 4.5, 4.0);
  keyLight1.castShadow = true;
  keyLight1.shadow.mapSize.set(1024, 1024);
  keyLight1.shadow.camera.near = 0.5;
  keyLight1.shadow.camera.far = 16;
  keyLight1.shadow.camera.left = -7.5;
  keyLight1.shadow.camera.right = 7.5;
  keyLight1.shadow.camera.top = 4;
  keyLight1.shadow.camera.bottom = -2;
  keyLight1.shadow.bias = -0.001;
  scene.add(keyLight1);

  const fillLight = new THREE.DirectionalLight(0x9ec5ff, 0.45);
  fillLight.position.set(-4, 2.5, 3);
  scene.add(fillLight);

  // Materials (Taipei MRT realistic palette)
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xc9cfd4,
    roughness: 0.72,
    metalness: 0.05,
  });
  const aisleMat = new THREE.MeshStandardMaterial({
    color: 0x9aa3ac,
    roughness: 0.78,
    metalness: 0.05,
  });
  const yellowStripMat = new THREE.MeshStandardMaterial({
    color: 0xf5be18,
    roughness: 0.55,
    metalness: 0.05,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xe6eaee,
    roughness: 0.55,
    metalness: 0.08,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x2a333d,
    roughness: 0.45,
    metalness: 0.4,
  });
  const seatBlueMat = new THREE.MeshStandardMaterial({
    color: 0x1659ad,
    roughness: 0.42,
    metalness: 0.08,
  });
  const seatDarkBlueMat = new THREE.MeshStandardMaterial({
    color: 0x0f3f7d,
    roughness: 0.5,
    metalness: 0.1,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xd8e0e6,
    roughness: 0.22,
    metalness: 0.88,
  });
  const strapBandMat = new THREE.MeshStandardMaterial({
    color: 0x5c6873,
    roughness: 0.65,
  });
  const strapRingMat = new THREE.MeshStandardMaterial({
    color: 0xdbe5ee,
    roughness: 0.35,
    metalness: 0.1,
  });
  const ceilLightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe8f3ff,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const doorSilverMat = new THREE.MeshStandardMaterial({
    color: 0xbac4cd,
    roughness: 0.32,
    metalness: 0.65,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x9ec4db,
    transparent: true,
    opacity: 0.18,
    roughness: 0.1,
    metalness: 0.1,
  });

  const carGroup = new THREE.Group();
  scene.add(carGroup);

  const staticColliders: StaticColliderSpec[] = [];

  // 1. Floor
  const floorGeo = new THREE.BoxGeometry(CAR_HALF_LENGTH * 2, 0.2, CAR_HALF_WIDTH * 2);
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.position.set(0, -0.1, 0);
  floorMesh.receiveShadow = true;
  carGroup.add(floorMesh);

  staticColliders.push({
    center: { x: 0, y: -0.15, z: 0 },
    halfExtents: { x: CAR_HALF_LENGTH, y: 0.15, z: CAR_HALF_WIDTH },
    friction: 0.7,
    restitution: 0.12,
  });

  // Aisle strip
  const aisleMesh = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_HALF_LENGTH * 2 - 0.3, 0.008, 1.15),
    aisleMat,
  );
  aisleMesh.position.set(0, 0.004, 0);
  aisleMesh.receiveShadow = true;
  carGroup.add(aisleMesh);

  // Door zone yellow safety lines
  for (const dx of [-3.9, 3.9]) {
    const warnLine = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.01, 0.12),
      yellowStripMat,
    );
    warnLine.position.set(dx, 0.006, -1.32);
    carGroup.add(warnLine);

    const warnLineFront = warnLine.clone();
    warnLineFront.position.z = 1.32;
    carGroup.add(warnLineFront);
  }

  // 2. Invisible physics walls for front cutaway + ceiling + back wall + both ends
  // Back wall collider
  staticColliders.push({
    center: { x: 0, y: CAR_HEIGHT / 2, z: -CAR_HALF_WIDTH - 0.1 },
    halfExtents: { x: CAR_HALF_LENGTH + 0.2, y: CAR_HEIGHT / 2 + 0.2, z: 0.1 },
    friction: 0.5,
    restitution: 0.2,
  });
  // Front cutaway invisible containment wall
  staticColliders.push({
    center: { x: 0, y: CAR_HEIGHT / 2, z: CAR_HALF_WIDTH + 0.1 },
    halfExtents: { x: CAR_HALF_LENGTH + 0.2, y: CAR_HEIGHT / 2 + 0.2, z: 0.1 },
    friction: 0.5,
    restitution: 0.2,
  });
  // Left & Right end bulkhead colliders
  for (const sign of [-1, 1]) {
    staticColliders.push({
      center: { x: sign * (CAR_HALF_LENGTH + 0.1), y: CAR_HEIGHT / 2, z: 0 },
      halfExtents: { x: 0.1, y: CAR_HEIGHT / 2 + 0.2, z: CAR_HALF_WIDTH + 0.2 },
      friction: 0.5,
      restitution: 0.25,
    });
  }
  // Ceiling collider
  staticColliders.push({
    center: { x: 0, y: CAR_HEIGHT + 0.15, z: 0 },
    halfExtents: { x: CAR_HALF_LENGTH + 0.2, y: 0.15, z: CAR_HALF_WIDTH + 0.2 },
    friction: 0.4,
    restitution: 0.1,
  });

  // 3. Back Wall Visuals (with window cutouts & door bays)
  // Lower back wall skirt
  const backLower = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_HALF_LENGTH * 2, 0.92, 0.1),
    wallMat,
  );
  backLower.position.set(0, 0.46, -CAR_HALF_WIDTH - 0.05);
  backLower.receiveShadow = true;
  carGroup.add(backLower);

  // Upper back header above windows
  const backUpper = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_HALF_LENGTH * 2, 0.5, 0.12),
    wallMat,
  );
  backUpper.position.set(0, 2.13, -CAR_HALF_WIDTH - 0.05);
  carGroup.add(backUpper);

  // Wall pillars between windows & doors
  const pillarPositions = [-6.25, -4.75, -3.05, -0.95, 0.95, 3.05, 4.75, 6.25];
  for (const px of pillarPositions) {
    const pillar = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 1.02, 0.12),
      wallMat,
    );
    pillar.position.set(px, 1.4, -CAR_HALF_WIDTH - 0.05);
    carGroup.add(pillar);
  }

  // Windows along back wall
  const windowCenterXs = [-5.5, -2.0, 0, 2.0, 5.5];
  for (const wx of windowCenterXs) {
    const wWidth = wx === 0 ? 1.58 : wx === -2.0 || wx === 2.0 ? 1.75 : 1.15;
    const frameTop = new THREE.Mesh(
      new THREE.BoxGeometry(wWidth + 0.06, 0.05, 0.13),
      darkTrimMat,
    );
    frameTop.position.set(wx, 1.88, -CAR_HALF_WIDTH - 0.04);
    carGroup.add(frameTop);

    const frameBot = frameTop.clone();
    frameBot.position.y = 0.92;
    carGroup.add(frameBot);

    const pane = new THREE.Mesh(
      new THREE.PlaneGeometry(wWidth, 0.94),
      glassMat,
    );
    pane.position.set(wx, 1.4, -CAR_HALF_WIDTH - 0.01);
    carGroup.add(pane);
  }

  // Sliding passenger doors on back wall (x = -3.9 and +3.9)
  for (const dx of [-3.9, 3.9]) {
    const doorGroup = new THREE.Group();
    doorGroup.position.set(dx, 0, -CAR_HALF_WIDTH - 0.02);

    for (const side of [-0.36, 0.36]) {
      const leaf = new THREE.Mesh(
        new THREE.BoxGeometry(0.68, 1.92, 0.06),
        doorSilverMat,
      );
      leaf.position.set(side, 0.96, 0);
      doorGroup.add(leaf);

      const dWin = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.65, 0.07),
        glassMat,
      );
      dWin.position.set(side, 1.38, 0.01);
      doorGroup.add(dWin);
    }

    // Route indicator LED above door
    const ledBar = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.11, 0.04),
      new THREE.MeshStandardMaterial({
        color: 0x1a2634,
        emissive: 0x20a4f3,
        emissiveIntensity: 0.75,
      }),
    );
    ledBar.position.set(0, 2.06, 0.05);
    doorGroup.add(ledBar);
    carGroup.add(doorGroup);
  }

  // 4. End Bulkhead Doors (兩端車門 - x = -6.4 and +6.4)
  for (const sign of [-1, 1]) {
    const endGroup = new THREE.Group();
    endGroup.position.set(sign * CAR_HALF_LENGTH, 0, 0);

    // Side panels beside gangway door
    for (const zs of [-0.95, 0.95]) {
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, CAR_HEIGHT, 1.0),
        wallMat,
      );
      panel.position.set(0, CAR_HEIGHT / 2, zs);
      endGroup.add(panel);
    }
    // Header
    const header = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.45, 0.92),
      wallMat,
    );
    header.position.set(0, 2.15, 0);
    endGroup.add(header);

    // End gangway door
    const gangDoor = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 1.92, 0.88),
      doorSilverMat,
    );
    gangDoor.position.set(0, 0.96, 0);
    endGroup.add(gangDoor);

    const gangWin = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.72, 0.44),
      darkTrimMat,
    );
    gangWin.position.set(0, 1.38, 0);
    endGroup.add(gangWin);

    // LED destination sign
    const signBoard = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.14, 0.76),
      new THREE.MeshStandardMaterial({
        color: 0x101820,
        emissive: 0xff9f1c,
        emissiveIntensity: 0.9,
      }),
    );
    signBoard.position.set(-sign * 0.04, 2.1, 0);
    endGroup.add(signBoard);

    carGroup.add(endGroup);
  }

  // 5. Ad Lightboxes (發光廣告燈箱)
  const adSpecs = [
    { x: -2.0, color: 0x4cc9f0, accent: 0xf72585 },
    { x: 0.0, color: 0xffbe0b, accent: 0x3a86ff },
    { x: 2.0, color: 0x80ed99, accent: 0x22577a },
    { x: -5.5, color: 0xff9f1c, accent: 0xffffff },
    { x: 5.5, color: 0xb5179e, accent: 0x4cc9f0 },
  ];
  for (const ad of adSpecs) {
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.32, 0.05),
      darkTrimMat,
    );
    frame.position.set(ad.x, 2.1, -CAR_HALF_WIDTH + 0.02);
    carGroup.add(frame);

    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.24),
      new THREE.MeshStandardMaterial({
        color: ad.color,
        emissive: ad.color,
        emissiveIntensity: 0.72,
        roughness: 0.3,
      }),
    );
    face.position.set(ad.x, 2.1, -CAR_HALF_WIDTH + 0.048);
    carGroup.add(face);

    const badge = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28, 0.14),
      new THREE.MeshStandardMaterial({
        color: ad.accent,
        emissive: ad.accent,
        emissiveIntensity: 0.65,
      }),
    );
    badge.position.set(ad.x - 0.32, 2.1, -CAR_HALF_WIDTH + 0.052);
    carGroup.add(badge);
  }

  // 6. Blue Seat Rows on Both Sides (藍色座椅排)
  const seatBays = [
    { x: -5.45, len: 1.45 },
    { x: 0.0, len: 5.2 },
    { x: 5.45, len: 1.45 },
  ];

  for (const bay of seatBays) {
    for (const sideSign of [-1, 1]) {
      const seatZ = sideSign * 1.18;
      const isFront = sideSign > 0;

      // Seat bench base
      const bench = new THREE.Mesh(
        new THREE.BoxGeometry(bay.len, 0.14, 0.48),
        seatBlueMat,
      );
      bench.position.set(bay.x, 0.39, seatZ);
      bench.castShadow = true;
      bench.receiveShadow = true;
      carGroup.add(bench);

      // Pedestal under seat
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(bay.len - 0.12, 0.32, 0.36),
        seatDarkBlueMat,
      );
      base.position.set(bay.x, 0.16, seatZ + sideSign * 0.04);
      carGroup.add(base);

      // Backrest (lower on front cutaway side so camera stays clear)
      const backH = isFront ? 0.24 : 0.5;
      const backrest = new THREE.Mesh(
        new THREE.BoxGeometry(bay.len, backH, 0.09),
        seatBlueMat,
      );
      backrest.position.set(
        bay.x,
        0.44 + backH / 2,
        seatZ + sideSign * 0.21,
      );
      carGroup.add(backrest);

      // Stainless side dividers at ends of bay
      for (const endSign of [-1, 1]) {
        const div = new THREE.Mesh(
          new THREE.BoxGeometry(0.03, 0.38, 0.44),
          steelMat,
        );
        div.position.set(
          bay.x + endSign * (bay.len / 2 - 0.02),
          0.56,
          seatZ,
        );
        carGroup.add(div);
      }

      // Physics collider for seat row
      staticColliders.push({
        center: { x: bay.x, y: 0.23, z: seatZ },
        halfExtents: { x: bay.len / 2, y: 0.23, z: 0.25 },
        friction: 0.55,
        restitution: 0.15,
      });
    }
  }

  // Front cutaway floor trim rail
  const frontCutawayTrim = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_HALF_LENGTH * 2, 0.08, 0.08),
    darkTrimMat,
  );
  frontCutawayTrim.position.set(0, 0.04, CAR_HALF_WIDTH);
  carGroup.add(frontCutawayTrim);

  // 7. Ceiling & Ceiling Lights (車頂燈)
  const ceilingShell = new THREE.Mesh(
    new THREE.BoxGeometry(CAR_HALF_LENGTH * 2, 0.08, CAR_HALF_WIDTH * 1.4),
    wallMat,
  );
  ceilingShell.position.set(0, CAR_HEIGHT + 0.04, -0.35);
  carGroup.add(ceilingShell);

  for (const lz of [-0.52, 0.35]) {
    for (let lx = -5.0; lx <= 5.0; lx += 2.5) {
      const lightPanel = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.03, 0.24),
        ceilLightMat,
      );
      lightPanel.position.set(lx, CAR_HEIGHT - 0.01, lz);
      carGroup.add(lightPanel);
    }
  }

  // 8. Stainless Steel Handrails & Triangular Hand Straps (扶手桿 + 三角形吊環)
  const railZs = STRAP_RAIL_ZS;
  for (const rz of railZs) {
    const hBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, CAR_HALF_LENGTH * 1.9, 12),
      steelMat,
    );
    hBar.rotation.z = Math.PI / 2;
    hBar.position.set(0, 2.02, rz);
    carGroup.add(hBar);
  }

  // Vertical stanchion poles (positioned cleanly away from aisle passenger grid)
  const poleCoords = POLE_COORDS;
  for (const [px, pz] of poleCoords) {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, CAR_HEIGHT, 12),
      steelMat,
    );
    pole.position.set(px, CAR_HEIGHT / 2, pz);
    pole.castShadow = true;
    carGroup.add(pole);

    staticColliders.push({
      center: { x: px, y: CAR_HEIGHT / 2, z: pz },
      halfExtents: { x: 0.03, y: CAR_HEIGHT / 2, z: 0.03 },
      friction: 0.3,
      restitution: 0.35,
    });
  }

  // Triangular hand straps (hang from overhead rails & swing with acceleration!)
  const strapPivots: THREE.Group[] = [];
  for (const rz of railZs) {
    for (const sx of STRAP_XS) {
      const pivot = new THREE.Group();
      pivot.position.set(sx, STRAP_PIVOT_Y, rz);

      const strap = new THREE.Mesh(
        new THREE.BoxGeometry(0.022, 0.215, 0.01),
        strapBandMat,
      );
      strap.position.set(0, -0.1075, 0);
      pivot.add(strap);

      // Triangular ring formed by 3 thin segments
      const triGroup = new THREE.Group();
      triGroup.position.set(0, -0.255, 0);

      const bottomBar = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.016, 0.016),
        strapRingMat,
      );
      bottomBar.position.set(0, -0.055, 0);
      triGroup.add(bottomBar);

      for (const s of [-1, 1]) {
        const leg = new THREE.Mesh(
          new THREE.BoxGeometry(0.016, 0.115, 0.016),
          strapRingMat,
        );
        leg.position.set(s * 0.026, -0.002, 0);
        leg.rotation.z = s * 0.44;
        triGroup.add(leg);
      }

      pivot.add(triGroup);
      carGroup.add(pivot);
      strapPivots.push(pivot);
    }
  }

  // 9. Tunnel Flowing Lights & Pillars Outside Windows (窗外隧道流動光影)
  const tunnelGroup = new THREE.Group();
  scene.add(tunnelGroup);

  // Dark tunnel backdrop wall
  const tunnelBack = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 8),
    new THREE.MeshBasicMaterial({ color: 0x0d121a }),
  );
  tunnelBack.position.set(0, 1.5, -5.2);
  tunnelGroup.add(tunnelBack);

  const tunnelSegments: THREE.Group[] = [];
  const pillarGeo = new THREE.BoxGeometry(0.32, 4.6, 0.45);
  const pillarMat = new THREE.MeshStandardMaterial({
    color: 0x202a36,
    roughness: 0.85,
  });
  const warmLightMat = new THREE.MeshBasicMaterial({ color: 0xffe4a0 });
  const cyanStripMat = new THREE.MeshBasicMaterial({ color: 0x4cc9f0 });

  for (let i = 0; i < TUNNEL_PILLAR_COUNT; i++) {
    const seg = new THREE.Group();
    const xPos = -TUNNEL_SPAN / 2 + (i / TUNNEL_PILLAR_COUNT) * TUNNEL_SPAN;
    seg.position.set(xPos, 0, 0);

    const tPillar = new THREE.Mesh(pillarGeo, pillarMat);
    tPillar.position.set(0, 1.5, -3.1);
    seg.add(tPillar);

    // Bright horizontal tunnel light fixture
    const lamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 0.08, 0.08),
      i % 2 === 0 ? warmLightMat : cyanStripMat,
    );
    lamp.position.set(1.2, 1.75, -3.6);
    seg.add(lamp);

    // Lower speed-streak conduit reflector
    const streak = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.04, 0.04),
      new THREE.MeshBasicMaterial({ color: 0x3b5370 }),
    );
    streak.position.set(1.4, 1.05, -4.1);
    seg.add(streak);

    tunnelGroup.add(seg);
    tunnelSegments.push(seg);
  }

  let strapAngle = 0;
  let strapVel = 0;
  let shakeTime = 0;

  return {
    scene,
    camera,
    staticColliders,
    get strapAngle() {
      return strapAngle;
    },
    update(dt: number, speedKmh: number, accelGs: number, shakeIntensity: number) {
      // Scroll tunnel segments opposite to train +X travel
      const metersPerSec = speedKmh / 3.6;
      const halfSpan = TUNNEL_SPAN / 2;
      for (const seg of tunnelSegments) {
        seg.position.x -= metersPerSec * dt;
        if (seg.position.x < -halfSpan) {
          seg.position.x += TUNNEL_SPAN;
        } else if (seg.position.x > halfSpan) {
          seg.position.x -= TUNNEL_SPAN;
        }
      }

      // Spring-damper swing for triangular hand straps
      const targetAngle = THREE.MathUtils.clamp(-accelGs * 0.55, -0.65, 0.65);
      const springForce = (targetAngle - strapAngle) * 28 - strapVel * 4.5;
      strapVel += springForce * dt;
      strapAngle += strapVel * dt;
      for (let i = 0; i < strapPivots.length; i++) {
        const phaseOffset = Math.sin(performance.now() * 0.004 + i * 0.9) * 0.025;
        strapPivots[i].rotation.z = strapAngle + phaseOffset;
      }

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
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
    },
  };
}
