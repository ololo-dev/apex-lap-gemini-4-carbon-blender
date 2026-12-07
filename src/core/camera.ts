import { MAX_BOOST_SPEED_KMH } from './car.ts';
import { clamp, wrapAngle } from './circuit.ts';
import type { CarState } from './types.ts';

export interface CameraPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly lookAtX: number;
  readonly lookAtY: number;
  readonly lookAtZ: number;
  readonly yaw: number;
  readonly fov: number;
  readonly speedFactor: number;
}

const BASE_FOLLOW_DIST_M = 6.8;
const SPEED_EXTRA_DIST_M = 3.4;
const BASE_HEIGHT_M = 3.05;
const SPEED_EXTRA_HEIGHT_M = 0.55;
const LOOK_AHEAD_DIST_M = 11.0;
const LOOK_AT_HEIGHT_M = 1.05;
const BASE_FOV_DEG = 53;
const MAX_EXTRA_FOV_DEG = 26;
const YAW_FOLLOW_RATE = 6.5;
const POS_FOLLOW_RATE = 14.0;
const SPEED_STRETCH_RATE = 3.8;

function computeTargetCamera(car: CarState, yaw: number, speedFactor: number): CameraPose {
  const stretch = 0.45 * speedFactor + 0.55 * speedFactor * speedFactor;
  const dist = BASE_FOLLOW_DIST_M + stretch * SPEED_EXTRA_DIST_M;
  const height = BASE_HEIGHT_M + stretch * SPEED_EXTRA_HEIGHT_M;

  const x = car.x - Math.cos(yaw) * dist;
  const z = car.z - Math.sin(yaw) * dist;
  const lookAtX = car.x + Math.cos(car.heading) * LOOK_AHEAD_DIST_M;
  const lookAtZ = car.z + Math.sin(car.heading) * LOOK_AHEAD_DIST_M;
  const fov = BASE_FOV_DEG + stretch * MAX_EXTRA_FOV_DEG;

  return {
    x,
    y: height,
    z,
    lookAtX,
    lookAtY: LOOK_AT_HEIGHT_M,
    lookAtZ,
    yaw,
    fov,
    speedFactor,
  };
}

export function createInitialCameraPose(car: CarState): CameraPose {
  const initialFactor = clamp(car.speedKmh / MAX_BOOST_SPEED_KMH, 0, 1);
  return computeTargetCamera(car, car.heading, initialFactor);
}

export function stepChaseCamera(prev: CameraPose, car: CarState, dt: number): CameraPose {
  const safeDt = Math.max(0, dt);
  const yawAlpha = 1 - Math.exp(-YAW_FOLLOW_RATE * safeDt);
  const posAlpha = 1 - Math.exp(-POS_FOLLOW_RATE * safeDt);
  const speedAlpha = 1 - Math.exp(-SPEED_STRETCH_RATE * safeDt);

  const rawSpeedFactor = clamp(car.speedKmh / MAX_BOOST_SPEED_KMH, 0, 1);
  const nextSpeedFactor = prev.speedFactor + (rawSpeedFactor - prev.speedFactor) * speedAlpha;
  const nextYaw = prev.yaw + wrapAngle(car.heading - prev.yaw) * yawAlpha;
  const ideal = computeTargetCamera(car, nextYaw, nextSpeedFactor);

  return {
    x: prev.x + (ideal.x - prev.x) * posAlpha,
    y: prev.y + (ideal.y - prev.y) * posAlpha,
    z: prev.z + (ideal.z - prev.z) * posAlpha,
    lookAtX: prev.lookAtX + (ideal.lookAtX - prev.lookAtX) * posAlpha,
    lookAtY: ideal.lookAtY,
    lookAtZ: prev.lookAtZ + (ideal.lookAtZ - prev.lookAtZ) * posAlpha,
    yaw: nextYaw,
    fov: prev.fov + (ideal.fov - prev.fov) * posAlpha,
    speedFactor: nextSpeedFactor,
  };
}
