import * as THREE from 'three';
import type { SceneryKind } from '../core/types.ts';

export interface CarRigBindings {
  readonly root: THREE.Group;
  readonly bodyTiltGroup: THREE.Group;
  readonly primaryColor: string;
  readonly accentColor: string;
  readonly isGhost: boolean;
  readonly frontSteerPivots: THREE.Object3D[];
  readonly spinWheels: THREE.Object3D[];
  readonly brakeMaterials: THREE.MeshStandardMaterial[];
  readonly boostFlames: THREE.Object3D[];
}

export function createTurfTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const stripe = Math.floor(y / 16) % 2 === 0;
    for (let x = 0; x < size; x++) {
      const checker = (Math.floor(x / 16) + Math.floor(y / 16)) % 2 === 0;
      const grain = ((x * 37 + y * 91) % 11) - 5;
      const idx = (y * size + x) * 4;
      data[idx] = Math.min(255, Math.max(0, (stripe ? 76 : 64) + (checker ? 5 : 0) + grain));
      data[idx + 1] = Math.min(255, Math.max(0, (stripe ? 132 : 116) + (checker ? 7 : 0) + grain));
      data[idx + 2] = Math.min(255, Math.max(0, (stripe ? 56 : 48) + grain));
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(64, 64);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createAsphaltTexture(): THREE.DataTexture {
  const width = 64;
  const height = 64;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const isEdgeLine = x === 2 || x === 3 || x === width - 3 || x === width - 4;
      const speckle = ((x * 53 + y * 29) % 13) - 6;
      const base = isEdgeLine ? 236 : 46 + speckle;
      const idx = (y * width + x) * 4;
      data[idx] = base;
      data[idx + 1] = isEdgeLine ? 238 : base + 2;
      data[idx + 2] = isEdgeLine ? 240 : base + 6;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createCheckerTexture(): THREE.DataTexture {
  const cols = 16;
  const rows = 4;
  const data = new Uint8Array(cols * rows * 4);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const white = (x + y) % 2 === 0;
      const v = white ? 246 : 22;
      const idx = (y * cols + x) * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.DataTexture {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const ny = (y / (size - 1)) * 2 - 1;
      const rSq = nx * nx * 0.85 + ny * ny * 1.15;
      const alpha = Math.max(0, 1 - rSq);
      const idx = (y * size + x) * 4;
      data[idx] = 10;
      data[idx + 1] = 12;
      data[idx + 2] = 16;
      data[idx + 3] = Math.round(alpha * alpha * 165);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

export function buildProceduralCarRig(
  rigName = 'CarRig',
  primaryColor = '#ee520c',
  accentColor = '#12c8f8',
  isGhost = false,
): CarRigBindings {
  const root = new THREE.Group();
  root.name = rigName;

  if (!isGhost) {
    const shadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
    });
    const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(5.1, 2.55), shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.035;
    root.add(shadowPlane);
  }

  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = 'CarBodyTilt';
  root.add(bodyTiltGroup);

  const ghostProps = isGhost
    ? {
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
        emissive: new THREE.Color(0x14bfff),
        emissiveIntensity: 0.55,
      }
    : {};

  const bodyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isGhost ? '#4ef0ff' : primaryColor),
    metalness: isGhost ? 0.25 : 0.72,
    roughness: 0.24,
    ...ghostProps,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(isGhost ? '#befaff' : accentColor),
    metalness: 0.58,
    roughness: 0.24,
    ...ghostProps,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0x35d8ff : 0x0b1828,
    metalness: 0.9,
    roughness: 0.1,
    ...ghostProps,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0x2ec8f0 : 0x16191f,
    metalness: 0.3,
    roughness: 0.45,
    ...ghostProps,
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0x52eeff : 0xd91414,
    emissive: isGhost ? 0x18cfff : 0xff1e10,
    emissiveIntensity: isGhost ? 0.5 : 0.8,
    roughness: 0.2,
    ...ghostProps,
  });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.56, 1.92), bodyMat);
  chassis.position.set(0, 0.44, 0);
  bodyTiltGroup.add(chassis);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.04, 0.34), stripeMat);
  stripe.position.set(0, 0.73, 0);
  bodyTiltGroup.add(stripe);

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.42, 1.12), glassMat);
  canopy.position.set(-0.1, 0.86, 0);
  bodyTiltGroup.add(canopy);

  const wing = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.06, 1.88), carbonMat);
  wing.position.set(-2.02, 1.08, 0);
  bodyTiltGroup.add(wing);

  const brakeBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 1.56), brakeMat);
  brakeBar.name = 'BrakeLights';
  brakeBar.position.set(-2.21, 0.58, 0);
  bodyTiltGroup.add(brakeBar);

  const boostFlames = isGhost ? [] : attachBoostFlames(bodyTiltGroup);

  const tireMat = new THREE.MeshStandardMaterial({
    color: isGhost ? 0x2ebde8 : 0x141518,
    roughness: 0.82,
    ...ghostProps,
  });
  const wheelPositions: [string, number, number, number, boolean][] = [
    ['Wheel_FL', 1.34, 0.34, -0.92, true],
    ['Wheel_FR', 1.34, 0.34, 0.92, true],
    ['Wheel_RL', -1.34, 0.36, -0.94, false],
    ['Wheel_RR', -1.34, 0.36, 0.94, false],
  ];

  const frontSteerPivots: THREE.Object3D[] = [];
  const spinWheels: THREE.Object3D[] = [];

  for (const [name, wx, wy, wz, isFront] of wheelPositions) {
    const wheelGeom = new THREE.CylinderGeometry(wy, wy, 0.28, 18);
    wheelGeom.rotateX(Math.PI / 2);
    const wheelMesh = new THREE.Mesh(wheelGeom, tireMat);
    wheelMesh.name = name;

    if (isFront) {
      const pivot = new THREE.Group();
      pivot.position.set(wx, wy, wz);
      pivot.add(wheelMesh);
      root.add(pivot);
      frontSteerPivots.push(pivot);
    } else {
      wheelMesh.position.set(wx, wy, wz);
      root.add(wheelMesh);
    }
    spinWheels.push(wheelMesh);
  }

  return {
    root,
    bodyTiltGroup,
    primaryColor,
    accentColor,
    isGhost,
    frontSteerPivots,
    spinWheels,
    brakeMaterials: isGhost ? [] : [brakeMat],
    boostFlames,
  };
}

export function attachBoostFlames(parent: THREE.Object3D): THREE.Object3D[] {
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x45f2ff,
    transparent: true,
    opacity: 0.88,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.95,
  });

  const flames: THREE.Object3D[] = [];
  for (const zOff of [-0.24, 0.24]) {
    const plume = new THREE.Group();
    plume.position.set(-2.28, 0.28, zOff);
    plume.visible = false;

    const outerGeom = new THREE.ConeGeometry(0.13, 1.35, 10);
    outerGeom.rotateZ(Math.PI / 2);
    outerGeom.translate(-0.65, 0, 0);
    plume.add(new THREE.Mesh(outerGeom, flameMat));

    const innerGeom = new THREE.ConeGeometry(0.065, 0.78, 8);
    innerGeom.rotateZ(Math.PI / 2);
    innerGeom.translate(-0.36, 0, 0);
    plume.add(new THREE.Mesh(innerGeom, coreMat));

    parent.add(plume);
    flames.push(plume);
  }
  return flames;
}

export function buildProceduralPropTemplate(kind: SceneryKind): THREE.Object3D {
  const group = new THREE.Group();
  if (kind === 'gantry') {
    const steel = new THREE.MeshStandardMaterial({ color: 0x303640, roughness: 0.4 });
    const beamMat = new THREE.MeshStandardMaterial({ color: 0xf25c0d, roughness: 0.35 });
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.8, 6.8, 0.8), steel);
    left.position.set(0, 3.4, -7.8);
    const right = left.clone();
    right.position.set(0, 3.4, 7.8);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.15, 16.5), beamMat);
    beam.position.set(0, 6.4, 0);
    group.add(left, right, beam);
  } else if (kind === 'grandstand') {
    const concrete = new THREE.MeshStandardMaterial({ color: 0xbab7b0, roughness: 0.78 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xf0f2f6, roughness: 0.4 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(22, 3.8, 5.2), concrete);
    base.position.set(0, 1.9, -2.6);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(22.6, 0.25, 6.4), roofMat);
    roof.position.set(0, 6.4, -2.2);
    group.add(base, roof);
  } else if (kind === 'cypress' || kind === 'pine') {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4d3018, roughness: 0.85 });
    const leafMat = new THREE.MeshStandardMaterial({
      color: kind === 'cypress' ? 0x1e5c29 : 0x267032,
      roughness: 0.75,
    });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 2.0, 8), trunkMat);
    trunk.position.y = 1.0;
    const crown = new THREE.Mesh(
      new THREE.ConeGeometry(kind === 'cypress' ? 1.05 : 1.85, 6.4, 9),
      leafMat,
    );
    crown.position.y = 4.8;
    group.add(trunk, crown);
  } else if (kind === 'chevron') {
    const boardMat = new THREE.MeshStandardMaterial({ color: 0xf25c0d, roughness: 0.35 });
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.1, 2.4), boardMat);
    board.position.y = 1.3;
    group.add(board);
  } else {
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0xf4f5f8, roughness: 0.35 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0xf25c0d, roughness: 0.3 });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 1.1, 10), pylonMat);
    post.position.y = 0.55;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.26, 10), capMat);
    cap.position.y = 1.22;
    group.add(post, cap);
  }
  return group;
}
