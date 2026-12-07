import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/core/simulation.ts';
import { bootstrapGame } from '../src/main.ts';
import { RacingWorld, type RendererLike } from '../src/render/world.ts';

function createStubRenderer(): RendererLike & { renderCount: number } {
  const canvas = document.createElement('canvas');
  return {
    domElement: canvas,
    renderCount: 0,
    setSize() {},
    setPixelRatio() {},
    render() {
      this.renderCount++;
    },
    dispose() {},
  };
}

describe('Three.js 3D RacingWorld and browser game bootstrap', () => {
  it('constructs perspective 3D scene with road, curbs, start line, ground, scenery, and car rig', () => {
    const sim = new Simulation();
    const renderer = createStubRenderer();
    const world = new RacingWorld(sim.circuit, { renderer, loadExternalAssets: false });

    expect(world.scene.getObjectByName('GroundPlane')).toBeDefined();
    expect(world.scene.getObjectByName('AsphaltRoad')).toBeDefined();
    expect(world.scene.getObjectByName('CurbLeft')).toBeDefined();
    expect(world.scene.getObjectByName('CurbRight')).toBeDefined();
    expect(world.scene.getObjectByName('StartLineCheckers')).toBeDefined();
    expect(world.scene.getObjectByName('SceneryGroup')!.children.length).toBeGreaterThan(30);
    expect(world.scene.getObjectByName('CarRig')).toBeDefined();

    sim.setManualControls({ throttle: 1, brake: 0, steer: 0.4 });
    for (let i = 0; i < 30; i++) {
      sim.stepFixed();
    }
    world.update(sim.getState(), 0.5);
    world.resize(1280, 720);

    expect(renderer.renderCount).toBe(1);
    const carRig = world.scene.getObjectByName('CarRig')!;
    expect(carRig.position.x).toBeCloseTo(sim.getState().car.x, 4);
    expect(carRig.position.z).toBeCloseTo(sim.getState().car.z, 4);

    // Verify glTF car and props binding helpers bind wheel pivots, brake lights, and scenery templates
    const mockCar = new THREE.Group();
    mockCar.name = 'HelionRS7';
    for (const [name, x, y, z] of [
      ['Wheel_FL', 1.3, 0.34, -0.9],
      ['Wheel_FR', 1.3, 0.34, 0.9],
      ['Wheel_RL', -1.3, 0.36, -0.9],
      ['Wheel_RR', -1.3, 0.36, 0.9],
    ] as const) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.2), new THREE.MeshStandardMaterial());
      w.name = name;
      w.position.set(x, y, z);
      mockCar.add(w);
    }
    const brakeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.1, 1.5),
      new THREE.MeshStandardMaterial(),
    );
    brakeMesh.name = 'BrakeLights';
    mockCar.add(brakeMesh);
    world.applyLoadedCarModel(mockCar);

    const mockProps = new THREE.Group();
    for (const name of [
      'StartGantry',
      'Grandstand',
      'CypressTree',
      'PineTree',
      'ChevronSign',
      'TrackPylon',
    ]) {
      const g = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
      g.name = name;
      mockProps.add(g);
    }
    world.applyLoadedPropsModel(mockProps);

    sim.setManualControls({ throttle: 0, brake: 1, steer: -0.5 });
    sim.stepFixed();
    world.update(sim.getState(), 1 / 60);
    expect(renderer.renderCount).toBe(2);

    world.dispose();
  });

  it('bootstraps the full browser application, advances by wall-clock frame timestamps, and supports ?demo=1', () => {
    const container = document.createElement('div');
    container.id = 'app';
    document.body.innerHTML = '';
    document.body.appendChild(container);

    const renderer = createStubRenderer();
    const rafCallbacks: FrameRequestCallback[] = [];
    const app = bootstrapGame({
      container,
      search: '?demo=1',
      renderer,
      loadExternalAssets: false,
      requestFrame: (cb) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      },
      cancelFrame: () => {},
    });

    expect(app).not.toBeNull();
    expect(app!.race.getState().demoMode).toBe(true);
    expect(rafCallbacks.length).toBe(1);

    // Deliver frames spanning countdown (3.5s) and racing launch (1.0s)
    rafCallbacks[0]!(1000);
    rafCallbacks[1]!(2800);
    rafCallbacks[2]!(4600);
    rafCallbacks[3]!(5600);

    const playerEntry = app!.race.getState().cars.find((c) => c.isPlayer)!;
    expect(playerEntry.car.speed).toBeGreaterThan(2);
    expect(app!.world.scene.getObjectByName('CarRig_rival-valken')).toBeDefined();
    expect(renderer.renderCount).toBeGreaterThanOrEqual(4);

    app!.dispose();
  });
});
