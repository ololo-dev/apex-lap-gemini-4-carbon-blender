import { describe, expect, it } from 'vitest';
import { runHeadlessLap } from '../src/cli/lap.ts';
import { Simulation } from '../src/core/simulation.ts';

describe('Fixed-timestep clock, autonomous demo mode, and headless lap parity', () => {
  it('covers the exact same distance in one second whether drawn at 60 FPS or 5 FPS', () => {
    const fastMachine = new Simulation();
    const slowMachine = new Simulation();

    fastMachine.setManualControls({ throttle: 1, brake: 0, steer: 0.15 });
    slowMachine.setManualControls({ throttle: 1, brake: 0, steer: 0.15 });

    // 60 frames of 1/60 s (3.0 seconds total)
    for (let i = 0; i < 180; i++) {
      fastMachine.advanceWallClock(1 / 60);
    }

    // 15 frames of 0.2 s (5 FPS slow software WebGL, 3.0 seconds total)
    for (let i = 0; i < 15; i++) {
      slowMachine.advanceWallClock(0.2);
    }

    const fastCar = fastMachine.getState().car;
    const slowCar = slowMachine.getState().car;

    expect(slowCar.x).toBeCloseTo(fastCar.x, 6);
    expect(slowCar.z).toBeCloseTo(fastCar.z, 6);
    expect(slowCar.speedKmh).toBeCloseTo(fastCar.speedKmh, 6);
    expect(slowMachine.getState().lap.currentLapTime).toBeCloseTo(
      fastMachine.getState().lap.currentLapTime,
      6,
    );
  });

  it('drives itself in demo mode, brakes for corners, and completes a lap with 0 off-road time', () => {
    const sim = new Simulation();
    sim.setDemoMode(true);

    let observedBrakingForCorner = false;
    let maxSpeedSeen = 0;

    // Step up to 60 simulated seconds max
    for (let step = 0; step < 60 * 60; step++) {
      sim.stepFixed();
      const state = sim.getState();
      maxSpeedSeen = Math.max(maxSpeedSeen, state.car.speedKmh);
      if (state.controls.brake > 0.1 && state.car.speedKmh > 80) {
        observedBrakingForCorner = true;
      }
      expect(state.car.offRoad).toBe(false);
      if (state.lap.completedLaps >= 1) {
        break;
      }
    }

    const finalState = sim.getState();
    expect(finalState.lap.completedLaps).toBe(1);
    expect(finalState.lap.offRoadTime).toBe(0);
    expect(observedBrakingForCorner).toBe(true);
    expect(maxSpeedSeen).toBeGreaterThan(180);
    expect(finalState.lap.lastLapTime).not.toBeNull();
    expect(finalState.lap.lastLapTime!).toBeGreaterThan(20);
    expect(finalState.lap.lastLapTime!).toBeLessThan(45);
  });

  it('produces identical deterministic single-lap JSON across repeated headless runs', () => {
    const first = runHeadlessLap();
    const second = runHeadlessLap();

    expect(first).toEqual(second);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.laps).toBe(1);
    expect(first.offRoad).toBe(0);
    expect(first.time).toBeGreaterThan(20);
    expect(first.time).toBeLessThan(45);
  });
});
