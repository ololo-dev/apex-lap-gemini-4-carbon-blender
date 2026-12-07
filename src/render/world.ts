import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  createInitialCameraPose,
  stepChaseCamera,
  type CameraPose,
} from '../core/camera.ts';
import { MAX_BOOST_SPEED_KMH, createInitialCarState } from '../core/car.ts';
import { Circuit, buildTrackMeshData, clamp } from '../core/circuit.ts';
import type {
  CarState,
  GhostPose,
  RaceState,
  SceneryKind,
  SceneryPlacement,
  SimulationState,
} from '../core/types.ts';
import {
  attachBoostFlames,
  buildProceduralCarRig,
  buildProceduralPropTemplate,
  createAsphaltTexture,
  createCheckerTexture,
  createTurfTexture,
  type CarRigBindings,
} from './materials.ts';

export interface RendererLike {
  readonly domElement: HTMLCanvasElement;
  setSize(width: number, height: number): void;
  setPixelRatio(ratio: number): void;
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void;
  dispose(): void;
}

interface RacingWorldOptions {
  readonly renderer?: RendererLike;
  readonly loadExternalAssets?: boolean;
}

const PROP_NODE_NAMES: Record<SceneryKind, string> = {
  gantry: 'StartGantry',
  grandstand: 'Grandstand',
  cypress: 'CypressTree',
  pine: 'PineTree',
  chevron: 'ChevronSign',
  pylon: 'TrackPylon',
};

function createDefaultPropTemplates(): Record<SceneryKind, THREE.Object3D> {
  return {
    gantry: buildProceduralPropTemplate('gantry'),
    grandstand: buildProceduralPropTemplate('grandstand'),
    cypress: buildProceduralPropTemplate('cypress'),
    pine: buildProceduralPropTemplate('pine'),
    chevron: buildProceduralPropTemplate('chevron'),
    pylon: buildProceduralPropTemplate('pylon'),
  };
}

export class RacingWorld {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: RendererLike;
  private readonly sceneryGroup: THREE.Group;
  private readonly placements: readonly SceneryPlacement[];
  private readonly carRigs = new Map<string, CarRigBindings>();
  private readonly speedStreaks: THREE.Mesh[] = [];
  private readonly speedStreakMat: THREE.MeshBasicMaterial;
  private loadedCarTemplate: THREE.Object3D | null = null;
  private gantrySignalMaterials: THREE.MeshStandardMaterial[] = [];
  private cameraPose: CameraPose;
  private streakPhase = 0;
  private disposed = false;

  constructor(circuit: Circuit, options: RacingWorldOptions = {}) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x7cb8e8);
    this.scene.fog = new THREE.FogExp2(0xa8cde8, 0.0011);

    this.camera = new THREE.PerspectiveCamera(53, 16 / 9, 0.25, 1600);
    this.scene.add(this.camera);
    this.renderer = options.renderer ?? createWebGLRenderer();

    this.speedStreakMat = new THREE.MeshBasicMaterial({
      color: 0x99f6ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.buildSpeedStreaks();

    this.setupLightingAndHorizon();

    const meshData = buildTrackMeshData(circuit);
    this.placements = meshData.sceneryPlacements;
    this.buildGroundAndTrack(meshData);

    this.sceneryGroup = new THREE.Group();
    this.sceneryGroup.name = 'SceneryGroup';
    this.scene.add(this.sceneryGroup);
    this.populateSceneryWithTemplates(createDefaultPropTemplates());

    const defaultRig = this.ensureCarRig('default', 'CarRig', '#ee520c', '#12c8f8', false);
    const ghostRig = this.ensureCarRig('ghost', 'GhostCarRig', '#4ef0ff', '#befaff', true);
    ghostRig.root.visible = false;

    const startCar = createInitialCarState(circuit.getStartPose());
    this.cameraPose = createInitialCameraPose(startCar);
    this.syncSingleCarRig(defaultRig, startCar, 0);
    this.syncCameraToPose();

    if (options.loadExternalAssets !== false) {
      void this.loadBlenderAssets();
    }
  }

  private buildSpeedStreaks(): void {
    const streakGroup = new THREE.Group();
    streakGroup.name = 'SpeedStreaks';
    const streakGeom = new THREE.BoxGeometry(0.025, 0.025, 2.8);
    const count = 22;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      const radius = 2.6 + (i % 3) * 0.55;
      const mesh = new THREE.Mesh(streakGeom, this.speedStreakMat);
      mesh.position.set(
        Math.cos(ang) * radius * 1.45,
        Math.sin(ang) * radius * 0.85,
        -4 - (i % 5) * 2.4,
      );
      streakGroup.add(mesh);
      this.speedStreaks.push(mesh);
    }
    this.camera.add(streakGroup);
  }

  private updateSpeedStreaks(speedKmh: number, boostActive: boolean, wallDt: number): void {
    const threshold = 180;
    const rawIntensity = clamp((speedKmh - threshold) / (MAX_BOOST_SPEED_KMH - threshold), 0, 1);
    const intensity = boostActive ? Math.max(0.45, rawIntensity) : rawIntensity * 0.55;
    this.speedStreakMat.opacity = intensity * 0.55;
    if (intensity <= 0.01) return;

    this.streakPhase += wallDt * (24 + speedKmh * 0.22);
    for (let i = 0; i < this.speedStreaks.length; i++) {
      const streak = this.speedStreaks[i]!;
      const cycle = ((this.streakPhase + i * 2.1) % 14) - 14;
      streak.position.z = cycle;
    }
  }

  private ensureCarRig(
    id: string,
    rigName: string,
    primaryColor: string,
    accentColor: string,
    isGhost: boolean,
  ): CarRigBindings {
    const existing = this.carRigs.get(id);
    if (existing) {
      return existing;
    }
    const created = buildProceduralCarRig(rigName, primaryColor, accentColor, isGhost);
    this.carRigs.set(id, created);
    this.scene.add(created.root);
    if (this.loadedCarTemplate) {
      this.upgradeRigWithModel(id, created, this.loadedCarTemplate);
    }
    return this.carRigs.get(id)!;
  }

  private setupLightingAndHorizon(): void {
    this.scene.add(new THREE.HemisphereLight(0xdff2ff, 0x4f783b, 1.15));

    const sun = new THREE.DirectionalLight(0xfff3dc, 1.9);
    sun.position.set(140, 220, -110);
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight(0x9dc9ff, 0.55);
    fill.position.set(-120, 90, 160);
    this.scene.add(fill);

    const hillGroup = new THREE.Group();
    hillGroup.name = 'HorizonHills';
    const hillMat = new THREE.MeshStandardMaterial({
      color: 0x567d54,
      roughness: 0.92,
      flatShading: true,
    });
    const hillCount = 28;
    for (let i = 0; i < hillCount; i++) {
      const ang = (i / hillCount) * Math.PI * 2;
      const radius = 490 + (i % 3) * 55;
      const height = 38 + ((i * 17) % 44);
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(75 + (i % 4) * 20, height, 7),
        hillMat,
      );
      cone.position.set(Math.cos(ang) * radius, height * 0.42, Math.sin(ang) * radius);
      hillGroup.add(cone);
    }
    this.scene.add(hillGroup);
  }

  private buildGroundAndTrack(meshData: ReturnType<typeof buildTrackMeshData>): void {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1500, 1500),
      new THREE.MeshStandardMaterial({
        map: createTurfTexture(),
        roughness: 0.92,
        metalness: 0.02,
      }),
    );
    ground.name = 'GroundPlane';
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);

    const roadGeom = new THREE.BufferGeometry();
    roadGeom.setAttribute('position', new THREE.BufferAttribute(meshData.roadPositions, 3));
    roadGeom.setAttribute('uv', new THREE.BufferAttribute(meshData.roadUvs, 2));
    roadGeom.setIndex(new THREE.BufferAttribute(meshData.roadIndices, 1));
    roadGeom.computeVertexNormals();
    const roadMesh = new THREE.Mesh(
      roadGeom,
      new THREE.MeshStandardMaterial({
        map: createAsphaltTexture(),
        roughness: 0.78,
        metalness: 0.08,
        side: THREE.DoubleSide,
      }),
    );
    roadMesh.name = 'AsphaltRoad';
    this.scene.add(roadMesh);

    const curbMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.52,
      side: THREE.DoubleSide,
    });
    this.scene.add(
      createColoredMesh('CurbLeft', meshData.curbLeftPositions, meshData.curbLeftColors, meshData.curbIndices, curbMat),
      createColoredMesh('CurbRight', meshData.curbRightPositions, meshData.curbRightColors, meshData.curbIndices, curbMat),
    );

    const dashGeom = new THREE.BufferGeometry();
    dashGeom.setAttribute('position', new THREE.BufferAttribute(meshData.centerDashPositions, 3));
    dashGeom.setIndex(new THREE.BufferAttribute(meshData.centerDashIndices, 1));
    dashGeom.computeVertexNormals();
    const dashMesh = new THREE.Mesh(
      dashGeom,
      new THREE.MeshBasicMaterial({ color: 0xeef2f7, side: THREE.DoubleSide }),
    );
    dashMesh.name = 'CenterLineDashes';
    this.scene.add(dashMesh);

    const c = meshData.startLineCorners;
    const startGeom = new THREE.BufferGeometry();
    startGeom.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([
          c[0]!.x, 0.036, c[0]!.z,
          c[1]!.x, 0.036, c[1]!.z,
          c[2]!.x, 0.036, c[2]!.z,
          c[3]!.x, 0.036, c[3]!.z,
        ]),
        3,
      ),
    );
    startGeom.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2),
    );
    startGeom.setIndex([0, 1, 2, 0, 2, 3]);
    startGeom.computeVertexNormals();
    const startLine = new THREE.Mesh(
      startGeom,
      new THREE.MeshBasicMaterial({ map: createCheckerTexture(), side: THREE.DoubleSide }),
    );
    startLine.name = 'StartLineCheckers';
    this.scene.add(startLine);
  }

  populateSceneryWithTemplates(templates: Record<SceneryKind, THREE.Object3D>): void {
    this.sceneryGroup.clear();
    this.gantrySignalMaterials = [];
    for (const item of this.placements) {
      const instance = templates[item.kind].clone(true);
      instance.position.set(item.x, 0, item.z);
      instance.rotation.y = item.rotationY;
      instance.scale.setScalar(item.scale);
      if (item.kind === 'gantry') {
        instance.traverse((node) => {
          if (node instanceof THREE.Mesh && node.name.includes('SignalLamp')) {
            const mat = (node.material as THREE.MeshStandardMaterial).clone();
            node.material = mat;
            this.gantrySignalMaterials.push(mat);
          }
        });
      }
      this.sceneryGroup.add(instance);
    }
  }

  applyLoadedCarModel(loadedRoot: THREE.Object3D): void {
    this.loadedCarTemplate = loadedRoot.clone(true);
    for (const [id, rig] of this.carRigs.entries()) {
      this.upgradeRigWithModel(id, rig, this.loadedCarTemplate);
    }
  }

  private upgradeRigWithModel(
    id: string,
    rig: CarRigBindings,
    template: THREE.Object3D,
  ): void {
    rig.bodyTiltGroup.clear();
    for (const pivot of rig.frontSteerPivots) {
      rig.root.remove(pivot);
    }
    for (const wheel of rig.spinWheels) {
      if (wheel.parent === rig.root) {
        rig.root.remove(wheel);
      }
    }

    const model = template.clone(true);
    const frontSteerPivots: THREE.Object3D[] = [];
    const spinWheels: THREE.Object3D[] = [];
    const brakeMaterials: THREE.MeshStandardMaterial[] = [];

    model.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      const clonedMats = materials.map((orig) => {
        const mat = (orig as THREE.MeshStandardMaterial).clone();
        if (rig.isGhost) {
          mat.transparent = true;
          mat.opacity = 0.36;
          mat.depthWrite = false;
          mat.color.setHex(0x52eeff);
          mat.emissive.setHex(0x14bfff);
          mat.emissiveIntensity = 0.55;
        } else if (mat.name.includes('Body')) {
          mat.color.set(rig.primaryColor);
        } else if (mat.name.includes('Stripe')) {
          mat.color.set(rig.accentColor);
        } else if (node.name.includes('BrakeLights')) {
          brakeMaterials.push(mat);
        }
        return mat;
      });
      node.material = Array.isArray(node.material) ? clonedMats : clonedMats[0]!;
    });

    const wheelNames = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'] as const;
    for (const wName of wheelNames) {
      const wheelObj = model.getObjectByName(wName);
      if (!wheelObj) continue;
      wheelObj.updateMatrixWorld(true);
      const pos = wheelObj.position.clone();
      wheelObj.removeFromParent();

      if (wName === 'Wheel_FL' || wName === 'Wheel_FR') {
        const pivot = new THREE.Group();
        pivot.position.copy(pos);
        wheelObj.position.set(0, 0, 0);
        pivot.add(wheelObj);
        rig.root.add(pivot);
        frontSteerPivots.push(pivot);
      } else {
        wheelObj.position.copy(pos);
        rig.root.add(wheelObj);
      }
      spinWheels.push(wheelObj);
    }

    rig.bodyTiltGroup.add(model);
    const boostFlames = rig.isGhost ? [] : attachBoostFlames(rig.bodyTiltGroup);

    this.carRigs.set(id, {
      root: rig.root,
      bodyTiltGroup: rig.bodyTiltGroup,
      primaryColor: rig.primaryColor,
      accentColor: rig.accentColor,
      isGhost: rig.isGhost,
      frontSteerPivots,
      spinWheels,
      brakeMaterials,
      boostFlames,
    });
  }

  applyLoadedPropsModel(loadedScene: THREE.Object3D): void {
    const templates = createDefaultPropTemplates();
    for (const kind of Object.keys(PROP_NODE_NAMES) as SceneryKind[]) {
      const found = loadedScene.getObjectByName(PROP_NODE_NAMES[kind]);
      if (found) {
        const cleanClone = found.clone(true);
        cleanClone.position.set(0, 0, 0);
        cleanClone.rotation.set(0, 0, 0);
        templates[kind] = cleanClone;
      }
    }
    this.populateSceneryWithTemplates(templates);
  }

  private async loadBlenderAssets(): Promise<void> {
    const loader = new GLTFLoader();
    try {
      const [carGltf, propsGltf] = await Promise.all([
        loader.loadAsync('/assets/helion-rs7.glb'),
        loader.loadAsync('/assets/trackside-props.glb'),
      ]);
      if (this.disposed) return;
      const carNode = carGltf.scene.getObjectByName('HelionRS7') ?? carGltf.scene;
      this.applyLoadedCarModel(carNode);
      this.applyLoadedPropsModel(propsGltf.scene);
    } catch {
      // Procedural fallback remains active
    }
  }

  resize(width: number, height: number): void {
    const safeW = Math.max(1, width);
    const safeH = Math.max(1, height);
    this.camera.aspect = safeW / safeH;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(safeW, safeH);
  }

  update(state: SimulationState, wallDt: number): void {
    const rig = this.ensureCarRig('default', 'CarRig', '#ee520c', '#12c8f8', false);
    rig.root.visible = true;
    this.cameraPose = stepChaseCamera(this.cameraPose, state.car, wallDt);
    this.syncSingleCarRig(rig, state.car, state.controls.brake);
    this.syncGhostRig(state.ghost);
    this.updateSpeedStreaks(state.car.speedKmh, state.car.boostActive, wallDt);
    this.syncCameraToPose();
    this.renderer.render(this.scene, this.camera);
  }

  updateRace(state: RaceState, wallDt: number): void {
    const defaultSingle = this.carRigs.get('default');
    if (defaultSingle) {
      defaultSingle.root.visible = false;
    }

    let playerCar: CarState | null = null;
    for (const entry of state.cars) {
      const rig = this.ensureCarRig(
        entry.id,
        `CarRig_${entry.id}`,
        entry.color,
        entry.accentColor,
        false,
      );
      rig.root.visible = true;
      this.syncSingleCarRig(rig, entry.car, entry.controls.brake);
      if (entry.isPlayer) {
        playerCar = entry.car;
        this.cameraPose =
          state.phase === 'countdown' && state.raceTime === 0
            ? createInitialCameraPose(entry.car)
            : stepChaseCamera(this.cameraPose, entry.car, wallDt);
      }
    }

    this.syncGhostRig(state.ghost);
    if (playerCar) {
      this.updateSpeedStreaks(playerCar.speedKmh, playerCar.boostActive, wallDt);
    }

    const isCountdownHold = state.phase === 'countdown';
    for (const lampMat of this.gantrySignalMaterials) {
      lampMat.color.setHex(isCountdownHold ? 0xff2222 : 0x18f258);
      lampMat.emissive.setHex(isCountdownHold ? 0xff1111 : 0x12e850);
    }

    this.syncCameraToPose();
    this.renderer.render(this.scene, this.camera);
  }

  private syncGhostRig(ghost: GhostPose | null): void {
    const ghostRig = this.ensureCarRig('ghost', 'GhostCarRig', '#4ef0ff', '#befaff', true);
    if (!ghost) {
      ghostRig.root.visible = false;
      return;
    }
    ghostRig.root.visible = true;
    ghostRig.root.position.set(ghost.x, 0.01, ghost.z);
    ghostRig.root.rotation.y = -ghost.heading;
    for (const pivot of ghostRig.frontSteerPivots) {
      pivot.rotation.y = -ghost.wheelSteerAngle;
    }
    for (const wheel of ghostRig.spinWheels) {
      wheel.rotation.z = -ghost.wheelSpinAngle;
    }
  }

  private syncSingleCarRig(rig: CarRigBindings, car: CarState, brakeAmount: number): void {
    const rumbleY = car.offRoad && car.speed > 1 ? Math.sin(car.wheelSpinAngle * 3.5) * 0.025 : 0;
    rig.root.position.set(car.x, rumbleY, car.z);
    rig.root.rotation.y = -car.heading;

    const pitch = brakeAmount > 0.05 && car.forwardSpeed > 1 ? 0.032 * brakeAmount : 0;
    const roll = Math.max(-0.055, Math.min(0.055, car.yawRate * (car.speed / 55) * 0.045));
    rig.bodyTiltGroup.rotation.set(roll, 0, -pitch);

    for (const pivot of rig.frontSteerPivots) {
      pivot.rotation.y = -car.wheelSteerAngle;
    }
    for (const wheel of rig.spinWheels) {
      wheel.rotation.z = -car.wheelSpinAngle;
    }
    const brakeGlow = brakeAmount > 0.05 ? 4.2 : 0.65;
    for (const mat of rig.brakeMaterials) {
      mat.emissiveIntensity = brakeGlow;
    }
    const flamePulse = 0.92 + Math.sin(car.wheelSpinAngle * 2.3) * 0.16;
    for (const flame of rig.boostFlames) {
      flame.visible = car.boostActive && !car.offRoad;
      flame.scale.set(flamePulse, 1, 1);
    }
  }

  private syncCameraToPose(): void {
    this.camera.position.set(this.cameraPose.x, this.cameraPose.y, this.cameraPose.z);
    this.camera.lookAt(
      this.cameraPose.lookAtX,
      this.cameraPose.lookAtY,
      this.cameraPose.lookAtZ,
    );
    if (Math.abs(this.camera.fov - this.cameraPose.fov) > 0.05) {
      this.camera.fov = this.cameraPose.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.dispose();
  }
}

function createColoredMesh(
  name: string,
  positions: Float32Array,
  colors: Float32Array,
  indices: Uint32Array,
  material: THREE.Material,
): THREE.Mesh {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeVertexNormals();
  const mesh = new THREE.Mesh(geom, material);
  mesh.name = name;
  return mesh;
}

function createWebGLRenderer(): RendererLike {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  return renderer;
}
