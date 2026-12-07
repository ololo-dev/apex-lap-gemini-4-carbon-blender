import { clamp } from './circuit.ts';
import type { CarControls, CarState, Pose2D } from './types.ts';

export const MAX_ROAD_SPEED_KMH = 216;
export const MAX_ROAD_SPEED_MPS = MAX_ROAD_SPEED_KMH / 3.6;

export const MAX_BOOST_SPEED_KMH = 270;
const MAX_BOOST_SPEED_MPS = MAX_BOOST_SPEED_KMH / 3.6;
export const BOOST_BURN_DURATION_S = 3;
export const BOOST_RECHARGE_DURATION_S = 10;

export const MAX_OFF_ROAD_SPEED_KMH = 72;
export const MAX_OFF_ROAD_SPEED_MPS = MAX_OFF_ROAD_SPEED_KMH / 3.6;

export const WHEELBASE_M = 2.68;
export const MAX_STEER_RAD = 0.46;

const MAX_REVERSE_SPEED_MPS = 14;
const FORWARD_ACCEL_MPS2 = 19.5;
const BOOST_FORWARD_ACCEL_MPS2 = 28.5;
const BOOST_SETTLE_DECEL_MPS2 = 16.0;
const SERVICE_BRAKE_MPS2 = 30.0;
const REVERSE_ACCEL_MPS2 = 11.0;
const REVERSE_HOLD_DELAY_S = 0.12;
const OFF_ROAD_BOG_DECEL_MPS2 = 85.0;
const COAST_ROLLING_DECEL_MPS2 = 3.2;
const COAST_AERO_DRAG = 0.0022;
const WHEEL_RADIUS_M = 0.35;
const ROAD_MAX_LAT_ACCEL_MPS2 = 25.0;
const OFF_ROAD_MAX_LAT_ACCEL_MPS2 = 14.0;

export function createInitialCarState(pose: Pose2D): CarState {
  return {
    x: pose.x,
    z: pose.z,
    heading: pose.heading,
    vx: 0,
    vz: 0,
    forwardSpeed: 0,
    lateralSpeed: 0,
    speed: 0,
    speedKmh: 0,
    wheelSteerAngle: 0,
    wheelSpinAngle: 0,
    yawRate: 0,
    offRoad: false,
    reverseHoldTimer: 0,
    boostCharge: 1,
    boostActive: false,
  };
}

export function stepCarPhysics(
  state: CarState,
  rawControls: CarControls,
  onRoad: boolean,
  dt: number,
): CarState {
  const rawThrottle = clamp(rawControls.throttle, 0, 1);
  const brake = clamp(rawControls.brake, 0, 1);
  const steer = clamp(rawControls.steer, -1, 1);
  const wantsBoost = Boolean(rawControls.boost);

  const boostActive = wantsBoost && brake === 0 && state.boostCharge > 1e-9;
  let boostCharge = state.boostCharge;
  if (boostActive) {
    boostCharge = Math.max(0, boostCharge - dt / BOOST_BURN_DURATION_S);
    if (boostCharge < 1e-9) boostCharge = 0;
  } else if (!wantsBoost) {
    boostCharge = Math.min(1, boostCharge + dt / BOOST_RECHARGE_DURATION_S);
  } else {
    boostCharge = 0;
  }

  const throttle = boostActive ? Math.max(rawThrottle, 1) : rawThrottle;

  const fx = Math.cos(state.heading);
  const fz = Math.sin(state.heading);
  const rx = -fz;
  const rz = fx;

  let vForward = state.vx * fx + state.vz * fz;
  const vLateral = state.vx * rx + state.vz * rz;
  let reverseHoldTimer = state.reverseHoldTimer;

  const roadTopSpeed = boostActive ? MAX_BOOST_SPEED_MPS : MAX_ROAD_SPEED_MPS;
  const surfaceTopSpeed = onRoad ? roadTopSpeed : MAX_OFF_ROAD_SPEED_MPS;

  if (brake > 0) {
    if (vForward > 0.06) {
      vForward = Math.max(0, vForward - brake * SERVICE_BRAKE_MPS2 * dt);
      reverseHoldTimer = 0;
    } else {
      vForward = Math.min(0, vForward);
      reverseHoldTimer += dt;
      if (reverseHoldTimer >= REVERSE_HOLD_DELAY_S) {
        vForward = Math.max(-MAX_REVERSE_SPEED_MPS, vForward - brake * REVERSE_ACCEL_MPS2 * dt);
      }
    }
  } else {
    reverseHoldTimer = 0;
    if (throttle > 0) {
      const accel = boostActive && onRoad ? BOOST_FORWARD_ACCEL_MPS2 : FORWARD_ACCEL_MPS2;
      if (vForward < 0) {
        vForward = Math.min(0, vForward + throttle * SERVICE_BRAKE_MPS2 * dt);
      } else if (vForward < surfaceTopSpeed) {
        vForward = Math.min(surfaceTopSpeed, vForward + throttle * accel * dt);
      } else if (onRoad && !boostActive && vForward > MAX_ROAD_SPEED_MPS) {
        vForward = Math.max(MAX_ROAD_SPEED_MPS, vForward - BOOST_SETTLE_DECEL_MPS2 * dt);
      }
    } else if (Math.abs(vForward) > 0) {
      const drag = COAST_ROLLING_DECEL_MPS2 + COAST_AERO_DRAG * vForward * vForward;
      const delta = drag * dt;
      vForward = Math.abs(vForward) <= delta ? 0 : vForward - Math.sign(vForward) * delta;
    }
  }

  if (!onRoad && vForward > MAX_OFF_ROAD_SPEED_MPS) {
    vForward = Math.max(MAX_OFF_ROAD_SPEED_MPS, vForward - OFF_ROAD_BOG_DECEL_MPS2 * dt);
  }

  const wheelSteerAngle = steer * MAX_STEER_RAD;
  const preSpeed = Math.hypot(vForward, vLateral);
  const speedSteerAttenuation = 1 + (preSpeed / 34) * (preSpeed / 34) * 0.65;
  const effectiveSteer = wheelSteerAngle / speedSteerAttenuation;
  const maxLatAccel = onRoad ? ROAD_MAX_LAT_ACCEL_MPS2 : OFF_ROAD_MAX_LAT_ACCEL_MPS2;

  let yawRate = 0;
  if (Math.abs(vForward) >= 1e-4) {
    const desiredYawRate = (vForward / WHEELBASE_M) * Math.tan(effectiveSteer);
    const maxYawRate = maxLatAccel / Math.max(Math.abs(vForward), 2.0);
    yawRate = clamp(desiredYawRate, -maxYawRate, maxYawRate);
  }

  const newHeading = state.heading + yawRate * dt;
  const nfx = Math.cos(newHeading);
  const nfz = Math.sin(newHeading);
  const nrx = -nfz;
  const nrz = nfx;

  const worldPreVx = fx * vForward + rx * vLateral;
  const worldPreVz = fz * vForward + rz * vLateral;

  let nextForward = worldPreVx * nfx + worldPreVz * nfz;
  const rawLateral = worldPreVx * nrx + worldPreVz * nrz;
  const maxLateralCorrection = maxLatAccel * dt;
  let nextLateral =
    Math.abs(rawLateral) <= maxLateralCorrection
      ? 0
      : rawLateral - Math.sign(rawLateral) * maxLateralCorrection;

  let speed = Math.hypot(nextForward, nextLateral);
  const activeRoadCap = boostActive
    ? MAX_BOOST_SPEED_MPS
    : Math.max(MAX_ROAD_SPEED_MPS, state.speed - BOOST_SETTLE_DECEL_MPS2 * dt);

  if (nextForward >= 0 && onRoad && speed > activeRoadCap) {
    const scale = activeRoadCap / speed;
    nextForward *= scale;
    nextLateral *= scale;
    speed = activeRoadCap;
  } else if (!onRoad && speed > MAX_OFF_ROAD_SPEED_MPS) {
    const targetCap = Math.max(
      MAX_OFF_ROAD_SPEED_MPS,
      preSpeed - OFF_ROAD_BOG_DECEL_MPS2 * dt,
    );
    const scale = targetCap / speed;
    nextForward *= scale;
    nextLateral *= scale;
    speed = targetCap;
  }

  const vx = nfx * nextForward + nrx * nextLateral;
  const vz = nfz * nextForward + nrz * nextLateral;
  const x = state.x + vx * dt;
  const z = state.z + vz * dt;
  const wheelSpinAngle = state.wheelSpinAngle + (nextForward * dt) / WHEEL_RADIUS_M;

  return {
    x,
    z,
    heading: newHeading,
    vx,
    vz,
    forwardSpeed: nextForward,
    lateralSpeed: nextLateral,
    speed,
    speedKmh: speed * 3.6,
    wheelSteerAngle,
    wheelSpinAngle,
    yawRate,
    offRoad: !onRoad,
    reverseHoldTimer,
    boostCharge,
    boostActive,
  };
}
