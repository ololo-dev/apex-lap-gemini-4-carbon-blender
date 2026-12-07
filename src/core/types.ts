export const FIXED_DT = 1 / 60;
export const MAX_WALL_DELTA_S = 2.0;

export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

export interface Pose2D {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

export interface CircuitPoint {
  readonly id: string;
  readonly x: number;
  readonly z: number;
}

export interface TrackProjection {
  readonly x: number;
  readonly z: number;
  readonly arcLength: number;
  readonly distance: number;
  readonly signedOffset: number;
  readonly tangent: Vec2;
}

export interface CarControls {
  readonly throttle: number;
  readonly brake: number;
  readonly steer: number;
  readonly boost?: boolean;
}

export interface CarState {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly vx: number;
  readonly vz: number;
  readonly forwardSpeed: number;
  readonly lateralSpeed: number;
  readonly speed: number;
  readonly speedKmh: number;
  readonly wheelSteerAngle: number;
  readonly wheelSpinAngle: number;
  readonly yawRate: number;
  readonly offRoad: boolean;
  readonly reverseHoldTimer: number;
  readonly boostCharge: number;
  readonly boostActive: boolean;
}

export interface GhostPose {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly wheelSteerAngle: number;
  readonly wheelSpinAngle: number;
}

export interface LapSnapshot {
  readonly completedLaps: number;
  readonly currentLap: number;
  readonly currentLapTime: number;
  readonly lastLapTime: number | null;
  readonly bestLapTime: number | null;
  readonly offRoadTime: number;
  readonly checkpointsPassed: number;
  readonly nextCheckpointIndex: number;
}

export interface SimulationState {
  readonly car: CarState;
  readonly lap: LapSnapshot;
  readonly controls: CarControls;
  readonly demoMode: boolean;
  readonly elapsedTime: number;
  readonly ghost: GhostPose | null;
}

export interface LapCliResult {
  readonly laps: number;
  readonly time: number;
  readonly offRoad: number;
}

export interface DriverProfile {
  readonly maxSpeedMps: number;
  readonly cornerLatAccelMps2: number;
  readonly baseLaneOffsetM: number;
  readonly allowBoost?: boolean;
}

export type RacePhase = 'countdown' | 'racing' | 'finished';

export interface RaceCarEntry {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly accentColor: string;
  readonly isPlayer: boolean;
  readonly car: CarState;
  readonly lap: LapSnapshot;
  readonly controls: CarControls;
  readonly position: number;
  readonly progressMeters: number;
  readonly finishTime: number | null;
}

export interface RaceResultEntry {
  readonly position: number;
  readonly id: string;
  readonly name: string;
  readonly color: string;
  readonly isPlayer: boolean;
  readonly finished: boolean;
  readonly time: number | null;
  readonly best: number | null;
  readonly lapsCompleted: number;
}

export interface RaceState {
  readonly phase: RacePhase;
  readonly countdownLabel: '3' | '2' | '1' | 'GO' | null;
  readonly raceTime: number;
  readonly totalLaps: number;
  readonly demoMode: boolean;
  readonly playerPosition: number;
  readonly cars: readonly RaceCarEntry[];
  readonly results: readonly RaceResultEntry[];
  readonly ghost: GhostPose | null;
}

interface RaceCliEntry {
  readonly name: string;
  readonly time: number;
  readonly best: number;
}

export interface RaceCliResult {
  readonly laps: number;
  readonly results: readonly RaceCliEntry[];
}

export type SceneryKind = 'gantry' | 'grandstand' | 'cypress' | 'pine' | 'chevron' | 'pylon';

export interface SceneryPlacement {
  readonly kind: SceneryKind;
  readonly x: number;
  readonly z: number;
  readonly rotationY: number;
  readonly scale: number;
}

export interface TrackMeshData {
  readonly roadPositions: Float32Array;
  readonly roadUvs: Float32Array;
  readonly roadIndices: Uint32Array;
  readonly curbLeftPositions: Float32Array;
  readonly curbLeftColors: Float32Array;
  readonly curbRightPositions: Float32Array;
  readonly curbRightColors: Float32Array;
  readonly curbIndices: Uint32Array;
  readonly centerDashPositions: Float32Array;
  readonly centerDashIndices: Uint32Array;
  readonly startLineCorners: readonly Vec2[];
  readonly sceneryPlacements: readonly SceneryPlacement[];
}
