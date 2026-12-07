import { createInitialCarState, stepCarPhysics } from './car.ts';
import { Circuit } from './circuit.ts';
import { computeDemoControls } from './driver.ts';
import { GhostTracker } from './ghost.ts';
import { LapTracker } from './lap-tracker.ts';
import {
  FIXED_DT,
  MAX_WALL_DELTA_S,
  type CarControls,
  type CarState,
  type SimulationState,
} from './types.ts';

const IDLE_CONTROLS: CarControls = { throttle: 0, brake: 0, steer: 0 };

export function drainFixedAccumulator(
  currentAccumulator: number,
  wallDeltaSeconds: number,
  onStep: (dt: number) => void,
): { accumulator: number; steps: number } {
  const clamped = Math.max(0, Math.min(MAX_WALL_DELTA_S, wallDeltaSeconds));
  let accumulator = currentAccumulator + clamped;
  let steps = 0;
  while (accumulator + 1e-12 >= FIXED_DT) {
    onStep(FIXED_DT);
    accumulator = Math.max(0, accumulator - FIXED_DT);
    steps++;
  }
  return { accumulator, steps };
}

export class Simulation {
  readonly circuit: Circuit;
  private readonly lapTracker: LapTracker;
  private readonly ghostTracker = new GhostTracker();
  private car: CarState;
  private manualControls: CarControls = IDLE_CONTROLS;
  private appliedControls: CarControls = IDLE_CONTROLS;
  private demoMode = false;
  private raceClockStarted = false;
  private accumulator = 0;
  private elapsedTime = 0;

  constructor(circuit = new Circuit()) {
    this.circuit = circuit;
    this.lapTracker = new LapTracker(circuit);
    this.car = createInitialCarState(circuit.getStartPose());
    this.ghostTracker.anchorStartLine(0, this.car);
  }

  reset(): void {
    this.lapTracker.reset();
    this.ghostTracker.reset();
    this.car = createInitialCarState(this.circuit.getStartPose());
    this.ghostTracker.anchorStartLine(0, this.car);
    this.appliedControls = IDLE_CONTROLS;
    this.raceClockStarted = false;
    this.accumulator = 0;
    this.elapsedTime = 0;
  }

  setDemoMode(enabled: boolean): void {
    this.demoMode = enabled;
    if (!enabled) {
      this.appliedControls = this.manualControls;
    }
  }

  setManualControls(controls: CarControls): void {
    this.manualControls = controls;
  }

  stepFixed(dt = FIXED_DT): void {
    const controls = this.demoMode
      ? computeDemoControls(this.car, this.circuit)
      : this.manualControls;
    this.appliedControls = controls;

    if (!this.raceClockStarted && (this.demoMode || controls.throttle > 0 || controls.brake > 0)) {
      this.raceClockStarted = true;
    }

    const wasOnRoad = this.circuit.isOnRoad(this.car.x, this.car.z);
    const nextCar = stepCarPhysics(this.car, controls, wasOnRoad, dt);
    const nowOnRoad = this.circuit.isOnRoad(nextCar.x, nextCar.z);
    this.car = nowOnRoad === nextCar.offRoad ? { ...nextCar, offRoad: !nowOnRoad } : nextCar;

    if (this.raceClockStarted) {
      const completed = this.lapTracker.update(this.car.x, this.car.z, nowOnRoad, dt);
      const snap = this.lapTracker.getSnapshot();
      if (completed && snap.lastLapTime !== null) {
        this.ghostTracker.recordSample(snap.lastLapTime, this.car);
        this.ghostTracker.onLapCompleted(snap.lastLapTime, this.car);
      } else {
        this.ghostTracker.recordSample(snap.currentLapTime, this.car);
      }
      this.elapsedTime += dt;
    }
  }

  advanceWallClock(wallDeltaSeconds: number): number {
    const res = drainFixedAccumulator(this.accumulator, wallDeltaSeconds, (dt) =>
      this.stepFixed(dt),
    );
    this.accumulator = res.accumulator;
    return res.steps;
  }

  getState(): SimulationState {
    const lap = this.lapTracker.getSnapshot();
    return {
      car: this.car,
      lap,
      controls: this.appliedControls,
      demoMode: this.demoMode,
      elapsedTime: this.elapsedTime,
      ghost: this.ghostTracker.getPoseAtTime(lap.currentLapTime),
    };
  }
}
