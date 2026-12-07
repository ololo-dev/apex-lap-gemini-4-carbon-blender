import { describe, expect, it } from 'vitest';
import {
  CIRCUIT_POINTS,
  Circuit,
  ROAD_HALF_WIDTH_M,
  ROAD_WIDTH_M,
  buildTrackMeshData,
} from '../src/core/circuit.ts';

describe('Sundial Autodrome Circuit', () => {
  const circuit = new Circuit();

  it('defines the exact twelve points A through L in metres (x east, z south)', () => {
    expect(ROAD_WIDTH_M).toBe(12);
    expect(ROAD_HALF_WIDTH_M).toBe(6);
    expect(CIRCUIT_POINTS).toEqual([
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
    ]);
  });

  it('forms a closed smooth curve passing through every one of the twelve points', () => {
    expect(circuit.totalLength).toBeGreaterThan(1000);
    expect(circuit.totalLength).toBeLessThan(1500);

    for (const pt of CIRCUIT_POINTS) {
      const projection = circuit.projectPoint(pt.x, pt.z);
      expect(projection.distance).toBeLessThan(0.05);
    }

    const startPt = circuit.getPointAtArcLength(0);
    const endPt = circuit.getPointAtArcLength(circuit.totalLength);
    expect(Math.hypot(startPt.x - endPt.x, startPt.z - endPt.z)).toBeLessThan(1e-4);

    const sampleCount = 1200;
    const step = circuit.totalLength / sampleCount;
    for (let i = 0; i < sampleCount; i++) {
      const t0 = circuit.getTangentAtArcLength(i * step);
      const t1 = circuit.getTangentAtArcLength((i + 1) * step);
      const dot = t0.x * t1.x + t0.z * t1.z;
      expect(dot).toBeGreaterThan(0.995);
    }
  });

  it('places the start pose on the start line at point A facing point B', () => {
    const startPose = circuit.getStartPose();
    expect(startPose.x).toBe(0);
    expect(startPose.z).toBe(0);
    expect(Math.cos(startPose.heading)).toBeCloseTo(1, 5);
    expect(Math.sin(startPose.heading)).toBeCloseTo(0, 5);
  });

  it('classifies points within 6 m of centerline as on-road and beyond 6 m as off-road', () => {
    expect(circuit.isOnRoad(0, 0)).toBe(true);
    expect(circuit.isOnRoad(60, 0)).toBe(true);
    const nearA = circuit.getPointAtArcLength(0);
    const tangentA = circuit.getTangentAtArcLength(0);
    const normalA = { x: -tangentA.z, z: tangentA.x };

    expect(circuit.isOnRoad(nearA.x + normalA.x * 5.8, nearA.z + normalA.z * 5.8)).toBe(true);
    expect(circuit.isOnRoad(nearA.x + normalA.x * 6.3, nearA.z + normalA.z * 6.3)).toBe(false);
    expect(circuit.isOnRoad(30, 110)).toBe(false);
  });

  it('generates road, curb, start-line, and off-road scenery placement geometry', () => {
    const meshData = buildTrackMeshData(circuit);
    expect(meshData.roadPositions.length).toBeGreaterThan(300);
    expect(meshData.roadIndices.length).toBeGreaterThan(300);
    expect(meshData.curbLeftPositions.length).toBeGreaterThan(300);
    expect(meshData.curbRightPositions.length).toBeGreaterThan(300);
    expect(meshData.startLineCorners.length).toBe(4);
    expect(meshData.sceneryPlacements.length).toBeGreaterThan(30);

    for (const item of meshData.sceneryPlacements) {
      if (item.kind !== 'gantry') {
        expect(circuit.isOnRoad(item.x, item.z)).toBe(false);
      }
    }
  });
});
