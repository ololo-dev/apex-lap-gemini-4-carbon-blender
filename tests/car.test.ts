import { describe, expect, it } from 'vitest';
import {
  MAX_OFF_ROAD_SPEED_KMH,
  MAX_OFF_ROAD_SPEED_MPS,
  MAX_ROAD_SPEED_KMH,
  MAX_ROAD_SPEED_MPS,
  createInitialCarState,
  stepCarPhysics,
} from '../src/core/car.ts';
import { Circuit } from '../src/core/circuit.ts';

describe('Helion RS-7 Car Physics', () => {
  const circuit = new Circuit();
  const dt = 1 / 60;

  it('accelerates up to 216 km/h on the road and no more', () => {
    expect(MAX_ROAD_SPEED_KMH).toBe(216);
    expect(MAX_ROAD_SPEED_MPS).toBe(60);

    let car = createInitialCarState(circuit.getStartPose());
    for (let i = 0; i < 600; i++) {
      car = stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0 }, true, dt);
    }

    expect(car.speedKmh).toBeCloseTo(216, 1);
    expect(car.speedKmh).toBeLessThanOrEqual(216.0001);
    expect(car.x).toBeGreaterThan(200);
  });

  it('brakes to a stop and when held longer reverses', () => {
    let car = createInitialCarState(circuit.getStartPose());
    for (let i = 0; i < 120; i++) {
      car = stepCarPhysics(car, { throttle: 1, brake: 0, steer: 0 }, true, dt);
    }
    expect(car.forwardSpeed).toBeGreaterThan(20);

    let reachedNearStop = false;
    for (let i = 0; i < 300; i++) {
      car = stepCarPhysics(car, { throttle: 0, brake: 1, steer: 0 }, true, dt);
      if (Math.abs(car.forwardSpeed) < 0.5) {
        reachedNearStop = true;
      }
    }

    expect(reachedNearStop).toBe(true);
    expect(car.forwardSpeed).toBeLessThan(-3);
  });

  it('does not turn on the spot when standing still, and turns while moving', () => {
    let stationary = createInitialCarState(circuit.getStartPose());
    const initialHeading = stationary.heading;
    for (let i = 0; i < 180; i++) {
      stationary = stepCarPhysics(stationary, { throttle: 0, brake: 0, steer: 1 }, true, dt);
    }
    expect(stationary.heading).toBe(initialHeading);
    expect(stationary.x).toBe(0);
    expect(stationary.z).toBe(0);

    let movingRight = createInitialCarState(circuit.getStartPose());
    let movingLeft = createInitialCarState(circuit.getStartPose());
    for (let i = 0; i < 90; i++) {
      movingRight = stepCarPhysics(movingRight, { throttle: 0.7, brake: 0, steer: 1 }, true, dt);
      movingLeft = stepCarPhysics(movingLeft, { throttle: 0.7, brake: 0, steer: -1 }, true, dt);
    }
    expect(movingRight.heading).toBeGreaterThan(0.2);
    expect(movingLeft.heading).toBeLessThan(-0.2);
  });

  it('carries the car wide when a corner is taken too fast compared to moderate speed', () => {
    // Enter Turn C-D-E at moderate speed (24 m/s) vs flat-out 216 km/h (60 m/s)
    const entryArc = 125;
    const entryPt = circuit.getPointAtArcLength(entryArc);
    const entryTan = circuit.getTangentAtArcLength(entryArc);
    const entryHeading = Math.atan2(entryTan.z, entryTan.x);

    let controlled = {
      ...createInitialCarState({ x: entryPt.x, z: entryPt.z, heading: entryHeading }),
      vx: entryTan.x * 24,
      vz: entryTan.z * 24,
      forwardSpeed: 24,
      speed: 24,
      speedKmh: 24 * 3.6,
    };

    let overFast = {
      ...createInitialCarState({ x: entryPt.x, z: entryPt.z, heading: entryHeading }),
      vx: entryTan.x * 60,
      vz: entryTan.z * 60,
      forwardSpeed: 60,
      speed: 60,
      speedKmh: 216,
    };

    let controlledTurnRadiusMetric = 0;
    let overFastMaxLateral = 0;

    for (let i = 0; i < 90; i++) {
      // Both drivers apply full right steering into the right-hand corner
      controlled = stepCarPhysics(controlled, { throttle: 0, brake: 0, steer: 1 }, true, dt);
      overFast = stepCarPhysics(
        overFast,
        { throttle: 1, brake: 0, steer: 1 },
        circuit.isOnRoad(overFast.x, overFast.z),
        dt,
      );
      const projFast = circuit.projectPoint(overFast.x, overFast.z);
      overFastMaxLateral = Math.max(overFastMaxLateral, projFast.distance);
      controlledTurnRadiusMetric = Math.abs(controlled.heading - entryHeading);
    }

    // At 216 km/h lateral tire grip saturates, carrying the car wide off the 12 m road (> 6 m)
    expect(overFastMaxLateral).toBeGreaterThan(6.0);
    expect(controlledTurnRadiusMetric).toBeGreaterThan(Math.abs(overFast.heading - entryHeading));
  });

  it('holds the car to 72 km/h off the road until back on the road', () => {
    expect(MAX_OFF_ROAD_SPEED_KMH).toBe(72);
    expect(MAX_OFF_ROAD_SPEED_MPS).toBe(20);

    // Accelerate from standstill while off-road
    let offRoadCar = createInitialCarState({ x: 0, z: 30, heading: 0 });
    for (let i = 0; i < 360; i++) {
      offRoadCar = stepCarPhysics(offRoadCar, { throttle: 1, brake: 0, steer: 0 }, false, dt);
    }
    expect(offRoadCar.speedKmh).toBeCloseTo(72, 1);
    expect(offRoadCar.speedKmh).toBeLessThanOrEqual(72.0001);

    // Leave the road at 216 km/h: quickly brought down and held to 72 km/h
    let excursionCar = createInitialCarState(circuit.getStartPose());
    for (let i = 0; i < 360; i++) {
      excursionCar = stepCarPhysics(excursionCar, { throttle: 1, brake: 0, steer: 0 }, true, dt);
    }
    expect(excursionCar.speedKmh).toBeCloseTo(216, 1);

    for (let i = 0; i < 60; i++) {
      excursionCar = stepCarPhysics(excursionCar, { throttle: 1, brake: 0, steer: 0 }, false, dt);
    }
    expect(excursionCar.speedKmh).toBeCloseTo(72, 1);
    expect(excursionCar.speedKmh).toBeLessThanOrEqual(72.0001);

    // Back on the road: accelerates past 72 km/h again
    for (let i = 0; i < 120; i++) {
      excursionCar = stepCarPhysics(excursionCar, { throttle: 1, brake: 0, steer: 0 }, true, dt);
    }
    expect(excursionCar.speedKmh).toBeGreaterThan(120);
  });
});
