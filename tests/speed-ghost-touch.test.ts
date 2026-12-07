import { describe, expect, it } from 'vitest';
import { runHeadlessLap } from '../src/cli/lap.ts';
import { runHeadlessRace } from '../src/cli/race.ts';
import { createInitialCameraPose, stepChaseCamera } from '../src/core/camera.ts';
import {
  BOOST_BURN_DURATION_S,
  BOOST_RECHARGE_DURATION_S,
  MAX_BOOST_SPEED_KMH,
  createInitialCarState,
  stepCarPhysics,
} from '../src/core/car.ts';
import { Circuit } from '../src/core/circuit.ts';
import { GhostTracker } from '../src/core/ghost.ts';
import { RaceSimulation } from '../src/core/race.ts';
import { Simulation } from '../src/core/simulation.ts';
import { RacingWorld, type RendererLike } from '../src/render/world.ts';
import { HudController } from '../src/ui/hud.ts';
import { InputController } from '../src/ui/input.ts';

function createStubRenderer(): RendererLike {
  return {
    domElement: document.createElement('canvas'),
    setSize() {},
    setPixelRatio() {},
    render() {},
    dispose() {},
  };
}

describe('Task #2: Speed camera, 270 km/h boost & recharge, best-lap ghost, map, and phone touch controls', () => {
  const circuit = new Circuit();
  const dt = 1 / 60;

  it('widens FOV and drops camera back smoothly with speed up to 270 km/h and settles smoothly without jumps', () => {
    let car = createInitialCarState(circuit.getStartPose());
    let cam = createInitialCameraPose(car);
    const restFov = cam.fov;
    const restDist = Math.hypot(car.x - cam.x, car.z - cam.z);

    let prevFov = cam.fov;
    let prevDist = restDist;

    // Accelerate with boost up to 270 km/h over 4 seconds
    for (let i = 0; i < 240; i++) {
      car = stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0, boost: true }, true, dt);
      cam = stepChaseCamera(cam, car, dt);
      const dist = Math.hypot(car.x - cam.x, car.z - cam.z);
      expect(Math.abs(cam.fov - prevFov)).toBeLessThan(1.2);
      expect(Math.abs(dist - prevDist)).toBeLessThan(0.35);
      prevFov = cam.fov;
      prevDist = dist;
    }

    const highSpeedFov = cam.fov;
    const highSpeedDist = Math.hypot(car.x - cam.x, car.z - cam.z);
    expect(highSpeedFov).toBeGreaterThan(restFov + 18);
    expect(highSpeedDist).toBeGreaterThan(restDist + 2.2);

    // Brake smoothly down to rest: FOV and camera distance settle smoothly without any jump
    for (let i = 0; i < 240; i++) {
      car = stepCarPhysics(car, { throttle: 0, brake: 1, steer: 0, boost: false }, true, dt);
      if (car.forwardSpeed <= 0) {
        car = stepCarPhysics(car, { throttle: 0, brake: 0, steer: 0, boost: false }, true, dt);
      }
      cam = stepChaseCamera(cam, car, dt);
      const dist = Math.hypot(car.x - cam.x, car.z - cam.z);
      expect(Math.abs(cam.fov - prevFov)).toBeLessThan(1.2);
      expect(Math.abs(dist - prevDist)).toBeLessThan(0.35);
      prevFov = cam.fov;
      prevDist = dist;
    }

    expect(cam.fov).toBeLessThan(restFov + 2.5);
    expect(Math.hypot(car.x - cam.x, car.z - cam.z)).toBeLessThan(restDist + 0.5);
  });

  it('lifts road limit to 270 km/h while boost burns for 3s, refills in 10s when let go, and stays 72 km/h off-road', () => {
    expect(MAX_BOOST_SPEED_KMH).toBe(270);
    expect(BOOST_BURN_DURATION_S).toBe(3);
    expect(BOOST_RECHARGE_DURATION_S).toBe(10);

    let car = createInitialCarState(circuit.getStartPose());
    // Reach 216 km/h without boost first so full 3s boost reaches 270 km/h cleanly
    for (let i = 0; i < 240; i++) {
      car = stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0, boost: false }, true, dt);
    }
    expect(car.speedKmh).toBeCloseTo(216, 1);
    expect(car.boostCharge).toBeCloseTo(1, 5);

    // Burn boost for 179 steps (~2.98s): reaches 270 km/h while charge drains near 0
    for (let i = 0; i < 179; i++) {
      car = stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0, boost: true }, true, dt);
    }
    expect(car.speedKmh).toBeCloseTo(270, 1);
    expect(car.speedKmh).toBeLessThanOrEqual(270.001);
    expect(car.boostCharge).toBeCloseTo(1 / 180, 3);

    // Step 180 (exact 3.00s): charge hits 0 and stays 0 while boost key remains held
    for (let i = 0; i < 30; i++) {
      car = stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0, boost: true }, true, dt);
    }
    expect(car.boostCharge).toBe(0);
    expect(car.boostActive).toBe(false);

    // Let go of boost: recharges linearly to 0.5 in 5s (300 steps) and 1.0 in 10s (600 steps)
    for (let i = 0; i < 300; i++) {
      car = stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0, boost: false }, true, dt);
    }
    expect(car.boostCharge).toBeCloseTo(0.5, 3);

    for (let i = 0; i < 300; i++) {
      car = stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0, boost: false }, true, dt);
    }
    expect(car.boostCharge).toBeCloseTo(1.0, 5);

    // Off the road: boost does NOT lift the 72 km/h limit
    let offRoad = createInitialCarState({ x: 0, z: 30, heading: 0 });
    for (let i = 0; i < 240; i++) {
      offRoad = stepCarPhysics(offRoad, { throttle: 1, brake: 0, steer: 0, boost: true }, false, dt);
    }
    expect(offRoad.speedKmh).toBeLessThanOrEqual(72.001);
  });

  it('replays the best-lap ghost from the start line in step with the clock, replaces only on quicker laps, and never collides', () => {
    const ghost = new GhostTracker();
    expect(ghost.getPoseAtTime(1.0)).toBeNull();

    // Record a 30s lap from start line (0, 0) along +X
    for (let i = 0; i <= 30; i++) {
      ghost.recordSample(i, {
        ...createInitialCarState({ x: i * 10, z: 0, heading: 0 }),
      });
    }
    ghost.onLapCompleted(30.0);

    // Next lap begins: ghost replays from start line in step with the clock
    const atStart = ghost.getPoseAtTime(0);
    expect(atStart).not.toBeNull();
    expect(atStart!.x).toBeCloseTo(0, 3);
    const atMid = ghost.getPoseAtTime(12.5);
    expect(atMid!.x).toBeCloseTo(125, 3);

    // A slower lap (35s) does NOT replace the 30s best ghost
    for (let i = 0; i <= 35; i++) {
      ghost.recordSample(i, {
        ...createInitialCarState({ x: i * 5, z: 4, heading: 0 }),
      });
    }
    ghost.onLapCompleted(35.0);
    expect(ghost.getPoseAtTime(10)!.z).toBeCloseTo(0, 3);

    // A quicker lap (25s at z = -2) DOES replace the ghost
    for (let i = 0; i <= 25; i++) {
      ghost.recordSample(i, {
        ...createInitialCarState({ x: i * 12, z: -2, heading: 0 }),
      });
    }
    ghost.onLapCompleted(25.0);
    expect(ghost.getPoseAtTime(10)!.z).toBeCloseTo(-2, 3);

    // Full Simulation integration: complete Lap 1 in demo mode, verify ghost appears on Lap 2 and cars pass through it
    const sim = new Simulation();
    sim.setDemoMode(true);
    while (sim.getState().lap.completedLaps < 1) {
      sim.stepFixed();
    }
    sim.stepFixed();
    const lap2State = sim.getState();
    expect(lap2State.ghost).not.toBeNull();
    expect(Math.hypot(lap2State.ghost!.x, lap2State.ghost!.z)).toBeLessThan(12);
  });

  it('supports touch steering, acceleration, braking, and boost on narrow screens plus boost gauge and 3D ghost rig', () => {
    const root = document.createElement('div');
    const race = new RaceSimulation();
    const hud = new HudController(root, race);
    const input = new InputController(race, window, root);
    const world = new RacingWorld(race.circuit, {
      renderer: createStubRenderer(),
      loadExternalAssets: false,
    });

    // Touch pads exist and drive controls (taking over from demo mode on touch)
    race.setDemoMode(true);
    const gasBtn = root.querySelector('[data-touch="throttle"]') as HTMLElement;
    const boostBtn = root.querySelector('[data-touch="boost"]') as HTMLElement;
    const leftBtn = root.querySelector('[data-touch="left"]') as HTMLElement;
    const brakeBtn = root.querySelector('[data-touch="brake"]') as HTMLElement;

    gasBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(race.getState().demoMode).toBe(false);
    expect(input.getControls().throttle).toBe(1);

    boostBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    leftBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(input.getControls()).toEqual({ throttle: 1, brake: 0, steer: -1, boost: true });

    gasBtn.dispatchEvent(new Event('pointerup', { bubbles: true }));
    boostBtn.dispatchEvent(new Event('pointerup', { bubbles: true }));
    leftBtn.dispatchEvent(new Event('pointerup', { bubbles: true }));
    brakeBtn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(input.getControls()).toEqual({ throttle: 0, brake: 1, steer: 0, boost: false });
    brakeBtn.dispatchEvent(new Event('pointerup', { bubbles: true }));

    // Boost gauge and 4-car coloured map markers update in HUD, and translucent GhostCarRig renders in 3D world
    race.setDemoMode(true);
    while (race.getState().cars.find((c) => c.isPlayer)!.lap.completedLaps < 1) {
      race.stepFixed();
    }
    race.stepFixed();
    const stateOnLap2 = race.getState();
    expect(stateOnLap2.ghost).not.toBeNull();

    hud.updateRace(stateOnLap2);
    world.updateRace(stateOnLap2, 1 / 60);

    expect(root.querySelector('[data-hud="boost-value"]')!.textContent).toMatch(/^\d+%$/);
    expect(root.querySelectorAll('[data-hud="rival-markers"] circle').length).toBe(3);
    expect(world.scene.getObjectByName('GhostCarRig')!.visible).toBe(true);

    input.dispose();
    world.dispose();
  });

  it('keeps both lap: and race: headless commands strictly deterministic across repeated runs', () => {
    expect(runHeadlessLap()).toEqual(runHeadlessLap());
    expect(runHeadlessRace()).toEqual(runHeadlessRace());
  });
});
