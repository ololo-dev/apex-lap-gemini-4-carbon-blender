import type {
  CircuitPoint,
  Pose2D,
  SceneryPlacement,
  TrackMeshData,
  TrackProjection,
  Vec2,
} from './types.ts';

export const ROAD_WIDTH_M = 12;
export const ROAD_HALF_WIDTH_M = ROAD_WIDTH_M / 2;

export const CIRCUIT_POINTS: readonly CircuitPoint[] = [
  { id: 'A', x: 0, z: 0 },
  { id: 'B', x: 120, z: 0 },
  { id: 'C', x: 200, z: 40 },
  { id: 'D', x: 220, z: 120 },
  { id: 'E', x: 160, z: 180 },
  { id: 'F', x: 80, z: 160 },
  { id: 'G', x: 40, z: 220 },
  { id: 'H', x: -60, z: 240 },
  { id: 'I', x: -140, z: 180 },
  { id: 'J', x: -120, z: 80 },
  { id: 'K', x: -180, z: 20 },
  { id: 'L', x: -100, z: -40 },
];

interface SplineSample {
  readonly x: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
  readonly curvature: number;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function roundMillis(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

export function wrapAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerpVec(a: Vec2, b: Vec2, w: number): Vec2 {
  return { x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w };
}

function evalCentripetalCatmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, u: number): Vec2 {
  const knotGap = (a: Vec2, b: Vec2): number =>
    Math.max(1e-4, Math.sqrt(Math.hypot(b.x - a.x, b.z - a.z)));

  const t0 = 0;
  const t1 = t0 + knotGap(p0, p1);
  const t2 = t1 + knotGap(p1, p2);
  const t3 = t2 + knotGap(p2, p3);
  const t = t1 + u * (t2 - t1);

  const a1 = lerpVec(p0, p1, (t - t0) / (t1 - t0));
  const a2 = lerpVec(p1, p2, (t - t1) / (t2 - t1));
  const a3 = lerpVec(p2, p3, (t - t2) / (t3 - t2));
  const b1 = lerpVec(a1, a2, (t - t0) / (t2 - t0));
  const b2 = lerpVec(a2, a3, (t - t1) / (t3 - t1));
  return lerpVec(b1, b2, (t - t1) / (t2 - t1));
}

function buildRawLoop(points: readonly CircuitPoint[], stepsPerSegment: number): Vec2[] {
  const n = points.length;
  const raw: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n]!;
    const p1 = points[i]!;
    const p2 = points[(i + 1) % n]!;
    const p3 = points[(i + 2) % n]!;
    for (let s = 0; s < stepsPerSegment; s++) {
      raw.push(evalCentripetalCatmullRom(p0, p1, p2, p3, s / stepsPerSegment));
    }
  }
  return raw;
}

export class Circuit {
  readonly totalLength: number;
  private readonly samples: readonly SplineSample[];
  private readonly sampleStep: number;

  constructor(points: readonly CircuitPoint[] = CIRCUIT_POINTS, uniformSampleCount = 1200) {
    const raw = buildRawLoop(points, 80);
    const cumLengths = [0];
    for (let i = 0; i < raw.length; i++) {
      const curr = raw[i]!;
      const next = raw[(i + 1) % raw.length]!;
      cumLengths.push(cumLengths[i]! + Math.hypot(next.x - curr.x, next.z - curr.z));
    }
    const total = cumLengths[raw.length]!;
    this.totalLength = total;
    this.sampleStep = total / uniformSampleCount;

    const uniformPts: Vec2[] = [];
    let segIdx = 0;
    for (let k = 0; k < uniformSampleCount; k++) {
      const targetLen = k * this.sampleStep;
      while (segIdx < raw.length - 1 && cumLengths[segIdx + 1]! < targetLen) {
        segIdx++;
      }
      const segStart = cumLengths[segIdx]!;
      const segEnd = cumLengths[segIdx + 1]!;
      const frac = segEnd > segStart ? (targetLen - segStart) / (segEnd - segStart) : 0;
      uniformPts.push(lerpVec(raw[segIdx]!, raw[(segIdx + 1) % raw.length]!, frac));
    }

    const tangents: Vec2[] = uniformPts.map((_, k) => {
      const prev = uniformPts[(k - 1 + uniformSampleCount) % uniformSampleCount]!;
      const next = uniformPts[(k + 1) % uniformSampleCount]!;
      const dx = next.x - prev.x;
      const dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      return { x: dx / len, z: dz / len };
    });

    this.samples = uniformPts.map((pt, k) => {
      const tPrev = tangents[(k - 1 + uniformSampleCount) % uniformSampleCount]!;
      const tCurr = tangents[k]!;
      const tNext = tangents[(k + 1) % uniformSampleCount]!;
      const hPrev = Math.atan2(tPrev.z, tPrev.x);
      const hNext = Math.atan2(tNext.z, tNext.x);
      const curvature = wrapAngle(hNext - hPrev) / (2 * this.sampleStep);
      return { x: pt.x, z: pt.z, tx: tCurr.x, tz: tCurr.z, curvature };
    });
  }

  private normalizeArc(arcLength: number): number {
    const mod = arcLength % this.totalLength;
    return mod < 0 ? mod + this.totalLength : mod;
  }

  getStartPose(): Pose2D {
    const a = CIRCUIT_POINTS[0]!;
    const b = CIRCUIT_POINTS[1]!;
    return {
      x: a.x,
      z: a.z,
      heading: Math.atan2(b.z - a.z, b.x - a.x),
    };
  }

  private sampleSpan(arcLength: number): { s0: SplineSample; s1: SplineSample; frac: number } {
    const s = this.normalizeArc(arcLength);
    const exact = s / this.sampleStep;
    const i0 = Math.floor(exact) % this.samples.length;
    const i1 = (i0 + 1) % this.samples.length;
    return {
      s0: this.samples[i0]!,
      s1: this.samples[i1]!,
      frac: exact - Math.floor(exact),
    };
  }

  getPointAtArcLength(arcLength: number): Vec2 {
    const { s0, s1, frac } = this.sampleSpan(arcLength);
    return { x: s0.x + (s1.x - s0.x) * frac, z: s0.z + (s1.z - s0.z) * frac };
  }

  getTangentAtArcLength(arcLength: number): Vec2 {
    const { s0, s1, frac } = this.sampleSpan(arcLength);
    const tx = s0.tx + (s1.tx - s0.tx) * frac;
    const tz = s0.tz + (s1.tz - s0.tz) * frac;
    const len = Math.hypot(tx, tz) || 1;
    return { x: tx / len, z: tz / len };
  }

  getCurvatureAtArcLength(arcLength: number): number {
    const { s0, s1, frac } = this.sampleSpan(arcLength);
    return s0.curvature * (1 - frac) + s1.curvature * frac;
  }

  projectPoint(x: number, z: number): TrackProjection {
    const n = this.samples.length;
    const stride = 12;
    let firstIdx = 0;
    let secondIdx = 0;
    let firstDistSq = Number.POSITIVE_INFINITY;
    let secondDistSq = Number.POSITIVE_INFINITY;

    for (let i = 0; i < n; i += stride) {
      const s = this.samples[i]!;
      const dSq = (x - s.x) * (x - s.x) + (z - s.z) * (z - s.z);
      if (dSq < firstDistSq) {
        secondDistSq = firstDistSq;
        secondIdx = firstIdx;
        firstDistSq = dSq;
        firstIdx = i;
      } else if (dSq < secondDistSq) {
        secondDistSq = dSq;
        secondIdx = i;
      }
    }

    let bestDistSq = Number.POSITIVE_INFINITY;
    let bestX = 0;
    let bestZ = 0;
    let bestArc = 0;
    let bestTan: Vec2 = { x: 1, z: 0 };

    for (const center of [firstIdx, secondIdx]) {
      for (let offset = -stride - 1; offset <= stride + 1; offset++) {
        const i = ((center + offset) % n + n) % n;
        const a = this.samples[i]!;
        const b = this.samples[(i + 1) % n]!;
        const abx = b.x - a.x;
        const abz = b.z - a.z;
        const lenSq = abx * abx + abz * abz || 1;
        const u = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / lenSq));
        const px = a.x + abx * u;
        const pz = a.z + abz * u;
        const dx = x - px;
        const dz = z - pz;
        const distSq = dx * dx + dz * dz;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestX = px;
          bestZ = pz;
          bestArc = (i + u) * this.sampleStep;
          bestTan = { x: a.tx, z: a.tz };
        }
      }
    }

    const distance = Math.sqrt(bestDistSq);
    const rx = -bestTan.z;
    const rz = bestTan.x;
    const signedOffset = (x - bestX) * rx + (z - bestZ) * rz;

    return {
      x: bestX,
      z: bestZ,
      arcLength: this.normalizeArc(bestArc),
      distance,
      signedOffset,
      tangent: bestTan,
    };
  }

  isOnRoad(x: number, z: number): boolean {
    return this.projectPoint(x, z).distance <= ROAD_HALF_WIDTH_M;
  }
}

export function buildTrackMeshData(circuit: Circuit, sliceCount = 480): TrackMeshData {
  const step = circuit.totalLength / sliceCount;
  const roadPositions = new Float32Array((sliceCount + 1) * 2 * 3);
  const roadUvs = new Float32Array((sliceCount + 1) * 2 * 2);
  const roadIndices = new Uint32Array(sliceCount * 6);

  const curbWidth = 0.95;
  const curbLeftPositions = new Float32Array(sliceCount * 4 * 3);
  const curbLeftColors = new Float32Array(sliceCount * 4 * 3);
  const curbRightPositions = new Float32Array(sliceCount * 4 * 3);
  const curbRightColors = new Float32Array(sliceCount * 4 * 3);
  const curbIndices = new Uint32Array(sliceCount * 6);

  const dashPositions: number[] = [];
  const dashIndices: number[] = [];

  for (let i = 0; i <= sliceCount; i++) {
    const s = i * step;
    const pt = circuit.getPointAtArcLength(s);
    const tan = circuit.getTangentAtArcLength(s);
    const rx = -tan.z;
    const rz = tan.x;

    const vBase = i * 6;
    roadPositions[vBase] = pt.x - rx * ROAD_HALF_WIDTH_M;
    roadPositions[vBase + 1] = 0.02;
    roadPositions[vBase + 2] = pt.z - rz * ROAD_HALF_WIDTH_M;
    roadPositions[vBase + 3] = pt.x + rx * ROAD_HALF_WIDTH_M;
    roadPositions[vBase + 4] = 0.02;
    roadPositions[vBase + 5] = pt.z + rz * ROAD_HALF_WIDTH_M;

    const uvBase = i * 4;
    roadUvs[uvBase] = 0;
    roadUvs[uvBase + 1] = s / 12;
    roadUvs[uvBase + 2] = 1;
    roadUvs[uvBase + 3] = s / 12;
  }

  for (let i = 0; i < sliceCount; i++) {
    const iBase = i * 6;
    const v0 = i * 2;
    roadIndices[iBase] = v0;
    roadIndices[iBase + 1] = v0 + 1;
    roadIndices[iBase + 2] = v0 + 2;
    roadIndices[iBase + 3] = v0 + 1;
    roadIndices[iBase + 4] = v0 + 3;
    roadIndices[iBase + 5] = v0 + 2;

    const s0 = i * step;
    const s1 = (i + 1) * step;
    const p0 = circuit.getPointAtArcLength(s0);
    const p1 = circuit.getPointAtArcLength(s1);
    const t0 = circuit.getTangentAtArcLength(s0);
    const t1 = circuit.getTangentAtArcLength(s1);
    const r0x = -t0.z;
    const r0z = t0.x;
    const r1x = -t1.z;
    const r1z = t1.x;

    const isRed = i % 2 === 0;
    const cr = isRed ? 0.88 : 0.96;
    const cg = isRed ? 0.14 : 0.96;
    const cb = isRed ? 0.1 : 0.97;

    const cBase = i * 12;
    const inner = ROAD_HALF_WIDTH_M - 0.05;
    const outer = ROAD_HALF_WIDTH_M + curbWidth;

    const writeQuad = (
      buf: Float32Array,
      col: Float32Array,
      sign: number,
      inOff: number,
      outOff: number,
    ): void => {
      const pts: [number, number, number][] = [
        [p0.x + r0x * sign * inOff, 0.03, p0.z + r0z * sign * inOff],
        [p0.x + r0x * sign * outOff, 0.06, p0.z + r0z * sign * outOff],
        [p1.x + r1x * sign * inOff, 0.03, p1.z + r1z * sign * inOff],
        [p1.x + r1x * sign * outOff, 0.06, p1.z + r1z * sign * outOff],
      ];
      for (let k = 0; k < 4; k++) {
        buf[cBase + k * 3] = pts[k]![0];
        buf[cBase + k * 3 + 1] = pts[k]![1];
        buf[cBase + k * 3 + 2] = pts[k]![2];
        col[cBase + k * 3] = cr;
        col[cBase + k * 3 + 1] = cg;
        col[cBase + k * 3 + 2] = cb;
      }
    };

    writeQuad(curbLeftPositions, curbLeftColors, -1, inner, outer);
    writeQuad(curbRightPositions, curbRightColors, 1, inner, outer);

    const qVert = i * 4;
    curbIndices[iBase] = qVert;
    curbIndices[iBase + 1] = qVert + 1;
    curbIndices[iBase + 2] = qVert + 2;
    curbIndices[iBase + 3] = qVert + 1;
    curbIndices[iBase + 4] = qVert + 3;
    curbIndices[iBase + 5] = qVert + 2;

    if (i % 4 < 2 && s0 > 6 && s1 < circuit.totalLength - 6) {
      const dVert = dashPositions.length / 3;
      const hw = 0.14;
      dashPositions.push(
        p0.x - r0x * hw,
        0.032,
        p0.z - r0z * hw,
        p0.x + r0x * hw,
        0.032,
        p0.z + r0z * hw,
        p1.x - r1x * hw,
        0.032,
        p1.z - r1z * hw,
        p1.x + r1x * hw,
        0.032,
        p1.z + r1z * hw,
      );
      dashIndices.push(dVert, dVert + 1, dVert + 2, dVert + 1, dVert + 3, dVert + 2);
    }
  }

  const startPt = circuit.getPointAtArcLength(0);
  const startTan = circuit.getTangentAtArcLength(0);
  const srx = -startTan.z;
  const srz = startTan.x;
  const halfDepth = 1.3;
  const startLineCorners: Vec2[] = [
    {
      x: startPt.x - startTan.x * halfDepth - srx * ROAD_HALF_WIDTH_M,
      z: startPt.z - startTan.z * halfDepth - srz * ROAD_HALF_WIDTH_M,
    },
    {
      x: startPt.x - startTan.x * halfDepth + srx * ROAD_HALF_WIDTH_M,
      z: startPt.z - startTan.z * halfDepth + srz * ROAD_HALF_WIDTH_M,
    },
    {
      x: startPt.x + startTan.x * halfDepth + srx * ROAD_HALF_WIDTH_M,
      z: startPt.z + startTan.z * halfDepth + srz * ROAD_HALF_WIDTH_M,
    },
    {
      x: startPt.x + startTan.x * halfDepth - srx * ROAD_HALF_WIDTH_M,
      z: startPt.z + startTan.z * halfDepth - srz * ROAD_HALF_WIDTH_M,
    },
  ];

  const sceneryPlacements = buildSceneryPlacements(circuit);

  return {
    roadPositions,
    roadUvs,
    roadIndices,
    curbLeftPositions,
    curbLeftColors,
    curbRightPositions,
    curbRightColors,
    curbIndices,
    centerDashPositions: new Float32Array(dashPositions),
    centerDashIndices: new Uint32Array(dashIndices),
    startLineCorners,
    sceneryPlacements,
  };
}

function buildSceneryPlacements(circuit: Circuit): SceneryPlacement[] {
  const placements: SceneryPlacement[] = [];
  const startTan = circuit.getTangentAtArcLength(0);
  const startHeading = Math.atan2(startTan.z, startTan.x);

  placements.push({
    kind: 'gantry',
    x: 0,
    z: 0,
    rotationY: -startHeading,
    scale: 1,
  });

  const tryPlaceOffRoad = (item: SceneryPlacement, minClearance: number): void => {
    if (circuit.projectPoint(item.x, item.z).distance >= minClearance) {
      placements.push(item);
    }
  };

  for (const s of [36, 76]) {
    const pt = circuit.getPointAtArcLength(s);
    const tan = circuit.getTangentAtArcLength(s);
    const rx = -tan.z;
    const rz = tan.x;
    const heading = Math.atan2(tan.z, tan.x);
    tryPlaceOffRoad(
      {
        kind: 'grandstand',
        x: pt.x - rx * 14.5,
        z: pt.z - rz * 14.5,
        rotationY: -heading,
        scale: 1,
      },
      11,
    );
  }

  const pylonCount = 58;
  for (let i = 1; i < pylonCount; i++) {
    const s = (i / pylonCount) * circuit.totalLength;
    const pt = circuit.getPointAtArcLength(s);
    const tan = circuit.getTangentAtArcLength(s);
    const rx = -tan.z;
    const rz = tan.x;
    const curv = circuit.getCurvatureAtArcLength(s);
    const heading = Math.atan2(tan.z, tan.x);

    for (const side of [-1, 1]) {
      tryPlaceOffRoad(
        {
          kind: 'pylon',
          x: pt.x + rx * side * 8.0,
          z: pt.z + rz * side * 8.0,
          rotationY: -heading,
          scale: 1,
        },
        7.5,
      );
    }

    if (Math.abs(curv) > 0.013 && i % 2 === 0) {
      const outsideSign = curv > 0 ? -1 : 1;
      tryPlaceOffRoad(
        {
          kind: 'chevron',
          x: pt.x + rx * outsideSign * 9.4,
          z: pt.z + rz * outsideSign * 9.4,
          rotationY: -heading + Math.PI,
          scale: 1.15,
        },
        8.6,
      );
    }

    const treeSide = i % 2 === 0 ? 1 : -1;
    const treeDist = 15 + ((i * 7) % 13);
    tryPlaceOffRoad(
      {
        kind: i % 3 === 0 ? 'cypress' : 'pine',
        x: pt.x + rx * treeSide * treeDist,
        z: pt.z + rz * treeSide * treeDist,
        rotationY: (i * 1.7) % (Math.PI * 2),
        scale: 0.85 + ((i * 3) % 5) * 0.1,
      },
      12,
    );
  }

  return placements;
}
