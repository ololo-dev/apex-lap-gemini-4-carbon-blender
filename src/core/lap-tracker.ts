import { CIRCUIT_POINTS, Circuit, ROAD_HALF_WIDTH_M } from './circuit.ts';
import type { LapSnapshot, Vec2 } from './types.ts';

const CHECKPOINT_CAPTURE_RADIUS_M = ROAD_HALF_WIDTH_M + 6.5;
const START_GATE_HALF_WIDTH_M = ROAD_HALF_WIDTH_M + 3.0;

export class LapTracker {
  private readonly circuit: Circuit;
  private readonly initialPos: Vec2;
  private readonly initialCheckpointIndex: number;
  private completedLaps = 0;
  private currentLapTime = 0;
  private lastLapTime: number | null = null;
  private bestLapTime: number | null = null;
  private offRoadTime = 0;
  private nextCheckpointIndex: number;
  private prevX: number;
  private prevZ: number;

  constructor(circuit: Circuit, startPos?: Vec2, startsBehindLine = false) {
    this.circuit = circuit;
    const defaultStart = circuit.getStartPose();
    this.initialPos = startPos ?? { x: defaultStart.x, z: defaultStart.z };
    this.initialCheckpointIndex = startsBehindLine ? 0 : 1;
    this.nextCheckpointIndex = this.initialCheckpointIndex;
    this.prevX = this.initialPos.x;
    this.prevZ = this.initialPos.z;
  }

  reset(startPos?: Vec2): void {
    const pos = startPos ?? this.initialPos;
    this.completedLaps = 0;
    this.currentLapTime = 0;
    this.lastLapTime = null;
    this.bestLapTime = null;
    this.offRoadTime = 0;
    this.nextCheckpointIndex = this.initialCheckpointIndex;
    this.prevX = pos.x;
    this.prevZ = pos.z;
  }

  update(x: number, z: number, onRoad: boolean, dt: number): boolean {
    this.currentLapTime += dt;
    if (!onRoad) {
      this.offRoadTime += dt;
    }

    this.advanceCheckpoints(x, z);
    const completed = this.checkStartLineCrossing(x, z, dt);

    this.prevX = x;
    this.prevZ = z;
    return completed;
  }

  private advanceCheckpoints(x: number, z: number): void {
    while (this.nextCheckpointIndex < CIRCUIT_POINTS.length) {
      const target = CIRCUIT_POINTS[this.nextCheckpointIndex]!;
      const dist = segmentToPointDistance(this.prevX, this.prevZ, x, z, target.x, target.z);
      if (dist <= CHECKPOINT_CAPTURE_RADIUS_M) {
        this.nextCheckpointIndex++;
      } else {
        break;
      }
    }
  }

  private checkStartLineCrossing(x: number, z: number, dt: number): boolean {
    if (this.nextCheckpointIndex < CIRCUIT_POINTS.length) {
      return false;
    }

    const startA = CIRCUIT_POINTS[0]!;
    const startTan = this.circuit.getTangentAtArcLength(0);
    const dPrev = (this.prevX - startA.x) * startTan.x + (this.prevZ - startA.z) * startTan.z;
    const dCurr = (x - startA.x) * startTan.x + (z - startA.z) * startTan.z;

    if (!(dPrev < 0 && dCurr >= 0)) {
      return false;
    }

    const span = dCurr - dPrev;
    const alpha = span > 1e-9 ? -dPrev / span : 1;
    const crossX = this.prevX + (x - this.prevX) * alpha;
    const crossZ = this.prevZ + (z - this.prevZ) * alpha;
    const lateral = Math.abs(
      (crossX - startA.x) * -startTan.z + (crossZ - startA.z) * startTan.x,
    );

    if (lateral > START_GATE_HALF_WIDTH_M) {
      return false;
    }

    const remainder = (1 - alpha) * dt;
    const lapDuration = Math.max(dt, this.currentLapTime - remainder);
    this.completedLaps += 1;
    this.lastLapTime = lapDuration;
    this.bestLapTime =
      this.bestLapTime === null ? lapDuration : Math.min(this.bestLapTime, lapDuration);
    this.currentLapTime = remainder;
    this.nextCheckpointIndex = 1;
    return true;
  }

  getSnapshot(): LapSnapshot {
    return {
      completedLaps: this.completedLaps,
      currentLap: this.completedLaps + 1,
      currentLapTime: this.currentLapTime,
      lastLapTime: this.lastLapTime,
      bestLapTime: this.bestLapTime,
      offRoadTime: this.offRoadTime,
      checkpointsPassed: this.nextCheckpointIndex,
      nextCheckpointIndex: this.nextCheckpointIndex % CIRCUIT_POINTS.length,
    };
  }
}

function segmentToPointDistance(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  px: number,
  pz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-9) {
    return Math.hypot(px - ax, pz - az);
  }
  const u = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  return Math.hypot(px - (ax + abx * u), pz - (az + abz * u));
}
