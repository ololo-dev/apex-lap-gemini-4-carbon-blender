import { MAX_ROAD_SPEED_MPS, createInitialCarState, stepCarPhysics } from './car.ts';
import { Circuit, clamp } from './circuit.ts';
import { computeOvertakeControls } from './driver.ts';
import { GhostTracker } from './ghost.ts';
import { LapTracker } from './lap-tracker.ts';
import { drainFixedAccumulator } from './simulation.ts';
import {
  FIXED_DT,
  type CarControls,
  type CarState,
  type DriverProfile,
  type Pose2D,
  type RaceCarEntry,
  type RacePhase,
  type RaceResultEntry,
  type RaceState,
} from './types.ts';

export { computeOvertakeControls };

export const RACE_LAPS = 3;
const COUNTDOWN_SECONDS = 3.0;
const GO_BANNER_DURATION_S = 1.0;

const CAPSULE_HALF_LEN_M = 1.12;
const CAPSULE_MIN_DIST_M = 1.98;
const COLLISION_RESTITUTION = 0.25;
const COLLISION_SPEED_SCRUB = 0.91;

const IDLE_CONTROLS: CarControls = { throttle: 0, brake: 0, steer: 0 };

interface RacerSpec {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly accentColor: string;
  readonly isPlayer: boolean;
  readonly gridBackMeters: number;
  readonly gridLateralMeters: number;
  readonly profile: DriverProfile;
}

const RACER_SPECS: readonly RacerSpec[] = [
  {
    id: 'rival-boreas',
    name: 'Boreas GT',
    color: '#9b2cf5',
    accentColor: '#e5d4ff',
    isPlayer: false,
    gridBackMeters: 6.2,
    gridLateralMeters: -2.4,
    profile: {
      maxSpeedMps: 50.6,
      cornerLatAccelMps2: 11.9,
      baseLaneOffsetM: -0.3,
    },
  },
  {
    id: 'rival-solara',
    name: 'Solara V10',
    color: '#12a858',
    accentColor: '#ffd84d',
    isPlayer: false,
    gridBackMeters: 7.8,
    gridLateralMeters: 2.4,
    profile: {
      maxSpeedMps: 54.6,
      cornerLatAccelMps2: 13.4,
      baseLaneOffsetM: 0.35,
    },
  },
  {
    id: 'rival-valken',
    name: 'Valken Apex',
    color: '#1868f0',
    accentColor: '#e8f3ff',
    isPlayer: false,
    gridBackMeters: 14.0,
    gridLateralMeters: -2.4,
    profile: {
      maxSpeedMps: 59.0,
      cornerLatAccelMps2: 15.1,
      baseLaneOffsetM: -0.25,
    },
  },
  {
    id: 'player-helion',
    name: 'Helion RS-7',
    color: '#ee520c',
    accentColor: '#12c8f8',
    isPlayer: true,
    gridBackMeters: 15.6,
    gridLateralMeters: 2.4,
    profile: {
      maxSpeedMps: MAX_ROAD_SPEED_MPS,
      cornerLatAccelMps2: 16.5,
      baseLaneOffsetM: 0.0,
      allowBoost: true,
    },
  },
];

interface InternalRacer {
  readonly spec: RacerSpec;
  readonly lapTracker: LapTracker;
  car: CarState;
  controls: CarControls;
  finishTime: number | null;
}

function computeGridPose(circuit: Circuit, backMeters: number, lateralMeters: number): Pose2D {
  const s = circuit.totalLength - backMeters;
  const pt = circuit.getPointAtArcLength(s);
  const tan = circuit.getTangentAtArcLength(s);
  const rx = -tan.z;
  const rz = tan.x;
  return {
    x: pt.x + rx * lateralMeters,
    z: pt.z + rz * lateralMeters,
    heading: Math.atan2(tan.z, tan.x),
  };
}

function closestPointsOnSegments(
  ax0: number,
  az0: number,
  ax1: number,
  az1: number,
  bx0: number,
  bz0: number,
  bx1: number,
  bz1: number,
): { ax: number; az: number; bx: number; bz: number } {
  const dax = ax1 - ax0;
  const daz = az1 - az0;
  const dbx = bx1 - bx0;
  const dbz = bz1 - bz0;
  const rx = ax0 - bx0;
  const rz = az0 - bz0;

  const a = dax * dax + daz * daz;
  const e = dbx * dbx + dbz * dbz;
  const f = dbx * rx + dbz * rz;
  const c = dax * rx + daz * rz;
  const b = dax * dbx + daz * dbz;
  const denom = a * e - b * b;

  let s = denom > 1e-6 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
  let t = (b * s + f) / (e || 1);
  if (t < 0) {
    t = 0;
    s = clamp(-c / (a || 1), 0, 1);
  } else if (t > 1) {
    t = 1;
    s = clamp((b - c) / (a || 1), 0, 1);
  }

  return {
    ax: ax0 + dax * s,
    az: az0 + daz * s,
    bx: bx0 + dbx * t,
    bz: bz0 + dbz * t,
  };
}

function rebuildCarVelocity(car: CarState, x: number, z: number, vx: number, vz: number): CarState {
  const fx = Math.cos(car.heading);
  const fz = Math.sin(car.heading);
  const rx = -fz;
  const rz = fx;
  const forwardSpeed = vx * fx + vz * fz;
  const lateralSpeed = vx * rx + vz * rz;
  const speed = Math.hypot(vx, vz);
  return {
    ...car,
    x,
    z,
    vx,
    vz,
    forwardSpeed,
    lateralSpeed,
    speed,
    speedKmh: speed * 3.6,
  };
}

export function resolvePairCollision(
  carA: CarState,
  carB: CarState,
): [CarState, CarState, boolean] {
  const centerDist = Math.hypot(carB.x - carA.x, carB.z - carA.z);
  if (centerDist > CAPSULE_HALF_LEN_M * 2 + CAPSULE_MIN_DIST_M + 0.5) {
    return [carA, carB, false];
  }

  const afx = Math.cos(carA.heading) * CAPSULE_HALF_LEN_M;
  const afz = Math.sin(carA.heading) * CAPSULE_HALF_LEN_M;
  const bfx = Math.cos(carB.heading) * CAPSULE_HALF_LEN_M;
  const bfz = Math.sin(carB.heading) * CAPSULE_HALF_LEN_M;

  const seg = closestPointsOnSegments(
    carA.x - afx,
    carA.z - afz,
    carA.x + afx,
    carA.z + afz,
    carB.x - bfx,
    carB.z - bfz,
    carB.x + bfx,
    carB.z + bfz,
  );

  const dx = seg.bx - seg.ax;
  const dz = seg.bz - seg.az;
  const dist = Math.hypot(dx, dz);
  if (dist >= CAPSULE_MIN_DIST_M) {
    return [carA, carB, false];
  }

  const nx = dist > 1e-5 ? dx / dist : Math.cos(carA.heading);
  const nz = dist > 1e-5 ? dz / dist : Math.sin(carA.heading);
  const overlap = CAPSULE_MIN_DIST_M - dist;
  const push = overlap * 0.52;

  const nextAx = carA.x - nx * push;
  const nextAz = carA.z - nz * push;
  const nextBx = carB.x + nx * push;
  const nextBz = carB.z + nz * push;

  let avx = carA.vx * COLLISION_SPEED_SCRUB;
  let avz = carA.vz * COLLISION_SPEED_SCRUB;
  let bvx = carB.vx * COLLISION_SPEED_SCRUB;
  let bvz = carB.vz * COLLISION_SPEED_SCRUB;

  const relVn = (bvx - avx) * nx + (bvz - avz) * nz;
  if (relVn < 0) {
    const impulse = -(1 + COLLISION_RESTITUTION) * relVn * 0.5;
    avx -= impulse * nx;
    avz -= impulse * nz;
    bvx += impulse * nx;
    bvz += impulse * nz;
  }

  return [
    rebuildCarVelocity(carA, nextAx, nextAz, avx, avz),
    rebuildCarVelocity(carB, nextBx, nextBz, bvx, bvz),
    true,
  ];
}

export class RaceSimulation {
  readonly circuit: Circuit;
  private readonly racers: InternalRacer[];
  private readonly ghostTracker = new GhostTracker();
  private playerCrossedStartLine = false;
  private manualControls: CarControls = IDLE_CONTROLS;
  private demoMode = false;
  private countdownElapsed = 0;
  private raceTime = 0;
  private playerFinished = false;
  private accumulator = 0;

  constructor(circuit = new Circuit()) {
    this.circuit = circuit;
    this.racers = RACER_SPECS.map((spec) => {
      const pose = computeGridPose(circuit, spec.gridBackMeters, spec.gridLateralMeters);
      return {
        spec,
        lapTracker: new LapTracker(circuit, { x: pose.x, z: pose.z }, true),
        car: createInitialCarState(pose),
        controls: IDLE_CONTROLS,
        finishTime: null,
      };
    });
  }

  reset(): void {
    this.countdownElapsed = 0;
    this.raceTime = 0;
    this.playerFinished = false;
    this.playerCrossedStartLine = false;
    this.ghostTracker.reset();
    this.accumulator = 0;
    for (const r of this.racers) {
      const pose = computeGridPose(
        this.circuit,
        r.spec.gridBackMeters,
        r.spec.gridLateralMeters,
      );
      r.car = createInitialCarState(pose);
      r.lapTracker.reset({ x: pose.x, z: pose.z });
      r.controls = IDLE_CONTROLS;
      r.finishTime = null;
    }
  }

  setDemoMode(enabled: boolean): void {
    this.demoMode = enabled;
  }

  setManualControls(controls: CarControls): void {
    this.manualControls = controls;
  }

  allCarsFinished(): boolean {
    return this.racers.every((r) => r.finishTime !== null);
  }

  stepFixed(dt = FIXED_DT): void {
    if (this.countdownElapsed < COUNTDOWN_SECONDS) {
      this.countdownElapsed += dt;
      return;
    }

    this.raceTime += dt;

    const snapshotCars = this.racers.map((r) => r.car);
    for (let i = 0; i < this.racers.length; i++) {
      const racer = this.racers[i]!;
      const others = snapshotCars.filter((_, idx) => idx !== i);

      let controls: CarControls;
      if (racer.spec.isPlayer) {
        controls =
          this.demoMode || this.playerFinished
            ? computeOvertakeControls(racer.car, others, this.circuit, racer.spec.profile)
            : this.manualControls;
      } else {
        controls = computeOvertakeControls(racer.car, others, this.circuit, racer.spec.profile);
      }

      racer.controls = controls;
      const wasOnRoad = this.circuit.isOnRoad(racer.car.x, racer.car.z);
      racer.car = stepCarPhysics(racer.car, controls, wasOnRoad, dt);
    }

    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.racers.length; i++) {
        for (let j = i + 1; j < this.racers.length; j++) {
          const [ra, rb] = resolvePairCollision(this.racers[i]!.car, this.racers[j]!.car);
          this.racers[i]!.car = ra;
          this.racers[j]!.car = rb;
        }
      }
    }

    for (const racer of this.racers) {
      const nowOnRoad = this.circuit.isOnRoad(racer.car.x, racer.car.z);
      if (racer.car.offRoad === nowOnRoad) {
        racer.car = { ...racer.car, offRoad: !nowOnRoad };
      }

      if (racer.finishTime === null) {
        const prevX = racer.car.x - racer.car.vx * dt;
        const prevZ = racer.car.z - racer.car.vz * dt;
        const completedLap = racer.lapTracker.update(racer.car.x, racer.car.z, nowOnRoad, dt);
        const snap = racer.lapTracker.getSnapshot();

        if (racer.spec.isPlayer) {
          if (!this.playerCrossedStartLine) {
            const startTan = this.circuit.getTangentAtArcLength(0);
            const dPrev = prevX * startTan.x + prevZ * startTan.z;
            const dCurr = racer.car.x * startTan.x + racer.car.z * startTan.z;
            if (dPrev < 0 && dCurr >= 0) {
              this.playerCrossedStartLine = true;
              this.ghostTracker.anchorStartLine(snap.currentLapTime, racer.car);
            }
          } else if (completedLap && snap.lastLapTime !== null) {
            this.ghostTracker.recordSample(snap.lastLapTime, racer.car);
            this.ghostTracker.onLapCompleted(snap.lastLapTime, racer.car);
          } else {
            this.ghostTracker.recordSample(snap.currentLapTime, racer.car);
          }
        }

        if (completedLap && snap.completedLaps >= RACE_LAPS) {
          racer.finishTime = Math.max(dt, this.raceTime - snap.currentLapTime);
          if (racer.spec.isPlayer) {
            this.playerFinished = true;
          }
        }
      }
    }
  }

  advanceWallClock(wallDeltaSeconds: number): number {
    const res = drainFixedAccumulator(this.accumulator, wallDeltaSeconds, (dt) =>
      this.stepFixed(dt),
    );
    this.accumulator = res.accumulator;
    return res.steps;
  }

  private computeProgressMeters(racer: InternalRacer): number {
    const snap = racer.lapTracker.getSnapshot();
    const proj = this.circuit.projectPoint(racer.car.x, racer.car.z);
    const totalLen = this.circuit.totalLength;

    let lapDist = proj.arcLength;
    if (snap.checkpointsPassed <= 1 && proj.arcLength > totalLen * 0.5) {
      lapDist = proj.arcLength - totalLen;
    } else if (snap.checkpointsPassed >= 11 && proj.arcLength < 25) {
      lapDist = totalLen - 0.01;
    }

    return snap.completedLaps * totalLen + lapDist;
  }

  getState(): RaceState {
    let phase: RacePhase = 'racing';
    if (this.playerFinished) {
      phase = 'finished';
    } else if (this.countdownElapsed < COUNTDOWN_SECONDS) {
      phase = 'countdown';
    }

    let countdownLabel: '3' | '2' | '1' | 'GO' | null = null;
    if (this.countdownElapsed < 1.0 - 1e-9) {
      countdownLabel = '3';
    } else if (this.countdownElapsed < 2.0 - 1e-9) {
      countdownLabel = '2';
    } else if (this.countdownElapsed < COUNTDOWN_SECONDS - 1e-9) {
      countdownLabel = '1';
    } else if (this.raceTime < GO_BANNER_DURATION_S) {
      countdownLabel = 'GO';
    }

    const withProgress = this.racers.map((r) => ({
      racer: r,
      snap: r.lapTracker.getSnapshot(),
      progress: this.computeProgressMeters(r),
    }));

    const ranked = [...withProgress].sort((a, b) => {
      const aDone = a.racer.finishTime !== null;
      const bDone = b.racer.finishTime !== null;
      if (aDone && bDone) {
        return a.racer.finishTime! - b.racer.finishTime!;
      }
      if (aDone !== bDone) {
        return aDone ? -1 : 1;
      }
      if (b.snap.completedLaps !== a.snap.completedLaps) {
        return b.snap.completedLaps - a.snap.completedLaps;
      }
      return b.progress - a.progress;
    });

    const positionById = new Map<string, number>();
    ranked.forEach((item, idx) => {
      positionById.set(item.racer.spec.id, idx + 1);
    });

    const cars: RaceCarEntry[] = withProgress.map(({ racer, snap, progress }) => ({
      id: racer.spec.id,
      name: racer.spec.name,
      color: racer.spec.color,
      accentColor: racer.spec.accentColor,
      isPlayer: racer.spec.isPlayer,
      car: racer.car,
      lap: snap,
      controls: racer.controls,
      position: positionById.get(racer.spec.id) ?? 4,
      progressMeters: progress,
      finishTime: racer.finishTime,
    }));

    const playerEntry = cars.find((c) => c.isPlayer);
    const playerPosition = playerEntry?.position ?? 4;
    const ghost =
      playerEntry && !this.playerFinished
        ? this.ghostTracker.getPoseAtTime(playerEntry.lap.currentLapTime)
        : null;

    const results: RaceResultEntry[] = ranked.map((item, idx) => ({
      position: idx + 1,
      id: item.racer.spec.id,
      name: item.racer.spec.name,
      color: item.racer.spec.color,
      isPlayer: item.racer.spec.isPlayer,
      finished: item.racer.finishTime !== null,
      time: item.racer.finishTime,
      best: item.snap.bestLapTime,
      lapsCompleted: item.snap.completedLaps,
    }));

    return {
      phase,
      countdownLabel,
      raceTime: this.raceTime,
      totalLaps: RACE_LAPS,
      demoMode: this.demoMode,
      playerPosition,
      cars,
      results,
      ghost,
    };
  }
}
