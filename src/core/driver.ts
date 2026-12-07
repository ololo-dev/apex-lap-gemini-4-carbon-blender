import { MAX_ROAD_SPEED_MPS, MAX_STEER_RAD, WHEELBASE_M } from './car.ts';
import { Circuit, clamp, wrapAngle } from './circuit.ts';
import type { CarControls, CarState, DriverProfile } from './types.ts';

const DEFAULT_DEMO_PROFILE: DriverProfile = {
  maxSpeedMps: MAX_ROAD_SPEED_MPS,
  cornerLatAccelMps2: 15.5,
  baseLaneOffsetM: 0,
  allowBoost: true,
};

const PLAN_BRAKE_DECEL_MPS2 = 18.5;
const PREVIEW_HORIZON_M = 110;
const PREVIEW_STEP_M = 3;
const MAX_SAFE_LANE_OFFSET_M = 3.5;

export function computeDemoControls(car: CarState, circuit: Circuit): CarControls {
  return computeOvertakeControls(car, [], circuit, DEFAULT_DEMO_PROFILE);
}

export function computeOvertakeControls(
  car: CarState,
  others: readonly CarState[],
  circuit: Circuit,
  profile: DriverProfile = DEFAULT_DEMO_PROFILE,
): CarControls {
  const proj = circuit.projectPoint(car.x, car.z);
  const totalLen = circuit.totalLength;
  let desiredOffset = profile.baseLaneOffsetM;
  let emergencySpeedCap = profile.maxSpeedMps;

  let closestBlockerGap = Number.POSITIVE_INFINITY;
  for (const other of others) {
    const otherProj = circuit.projectPoint(other.x, other.z);
    let forwardGap = (otherProj.arcLength - proj.arcLength) % totalLen;
    if (forwardGap < 0) forwardGap += totalLen;
    const signedLongGap = forwardGap > totalLen * 0.5 ? forwardGap - totalLen : forwardGap;
    const latSep = Math.abs(otherProj.signedOffset - proj.signedOffset);

    if (Math.abs(signedLongGap) < 5.6 && latSep < 2.9) {
      desiredOffset =
        proj.signedOffset <= otherProj.signedOffset
          ? clamp(otherProj.signedOffset - 2.8, -MAX_SAFE_LANE_OFFSET_M, MAX_SAFE_LANE_OFFSET_M)
          : clamp(otherProj.signedOffset + 2.8, -MAX_SAFE_LANE_OFFSET_M, MAX_SAFE_LANE_OFFSET_M);
    } else if (
      signedLongGap > 0 &&
      signedLongGap < 34 &&
      signedLongGap < closestBlockerGap &&
      Math.abs(otherProj.signedOffset - desiredOffset) < 2.6 &&
      car.speed + 4 >= other.speed
    ) {
      closestBlockerGap = signedLongGap;
      const roomLeft = otherProj.signedOffset + MAX_SAFE_LANE_OFFSET_M;
      const roomRight = MAX_SAFE_LANE_OFFSET_M - otherProj.signedOffset;
      desiredOffset =
        roomLeft >= roomRight
          ? clamp(otherProj.signedOffset - 3.0, -MAX_SAFE_LANE_OFFSET_M, MAX_SAFE_LANE_OFFSET_M)
          : clamp(otherProj.signedOffset + 3.0, -MAX_SAFE_LANE_OFFSET_M, MAX_SAFE_LANE_OFFSET_M);
    }

    if (signedLongGap > 0 && signedLongGap < 7.0 && latSep < 1.75) {
      emergencySpeedCap = Math.min(emergencySpeedCap, Math.max(8, other.speed - 1.5));
    }
  }

  const lookahead = clamp(8.5 + car.speed * 0.42, 9.0, 27.0);
  const centerTarget = circuit.getPointAtArcLength(proj.arcLength + lookahead);
  const tanTarget = circuit.getTangentAtArcLength(proj.arcLength + lookahead);
  const rx = -tanTarget.z;
  const rz = tanTarget.x;
  const targetPt = {
    x: centerTarget.x + rx * desiredOffset,
    z: centerTarget.z + rz * desiredOffset,
  };

  const desiredHeading = Math.atan2(targetPt.z - car.z, targetPt.x - car.x);
  const headingError = wrapAngle(desiredHeading - car.heading);

  const speedSteerAttenuation = 1 + (car.speed / 34) * (car.speed / 34) * 0.65;
  const desiredWheelAngle = Math.atan2(
    2 * WHEELBASE_M * Math.sin(headingError),
    lookahead,
  );
  const steer = clamp(
    (desiredWheelAngle * speedSteerAttenuation) / MAX_STEER_RAD,
    -1,
    1,
  );

  let targetSpeed = Math.min(profile.maxSpeedMps, emergencySpeedCap);
  for (let dist = 0; dist <= PREVIEW_HORIZON_M; dist += PREVIEW_STEP_M) {
    const k0 = Math.abs(circuit.getCurvatureAtArcLength(proj.arcLength + dist));
    const k1 = Math.abs(circuit.getCurvatureAtArcLength(proj.arcLength + dist + 4));
    const curvature = Math.max(k0, k1);
    if (curvature > 1e-4) {
      const cornerSpeed = Math.min(
        profile.maxSpeedMps,
        Math.sqrt(profile.cornerLatAccelMps2 / curvature),
      );
      const allowedHere = Math.sqrt(
        cornerSpeed * cornerSpeed + 2 * PLAN_BRAKE_DECEL_MPS2 * dist,
      );
      targetSpeed = Math.min(targetSpeed, allowedHere);
    }
  }

  let throttle = 0;
  let brake = 0;
  if (car.speed > targetSpeed + 0.6 && !car.boostActive) {
    brake = clamp((car.speed - targetSpeed) / 6.0, 0.15, 1.0);
  } else if (car.speed > targetSpeed + 3.0) {
    brake = clamp((car.speed - targetSpeed) / 6.0, 0.2, 1.0);
  } else if (car.speed < targetSpeed - 0.2) {
    throttle = clamp((targetSpeed - car.speed) / 4.0, 0.25, 1.0);
  } else {
    throttle = 0.15;
  }

  let straightClearForBoost = Boolean(profile.allowBoost) && brake === 0 && Math.abs(steer) < 0.16;
  if (straightClearForBoost) {
    if (emergencySpeedCap < profile.maxSpeedMps - 0.5 || targetSpeed < profile.maxSpeedMps - 0.5) {
      straightClearForBoost = false;
    }
  }
  const hasBoostReserve = car.boostActive ? car.boostCharge > 0.01 : car.boostCharge >= 0.85;
  const boost = straightClearForBoost && hasBoostReserve;
  if (boost) {
    throttle = 1;
    brake = 0;
  }

  return { throttle, brake, steer, boost };
}
