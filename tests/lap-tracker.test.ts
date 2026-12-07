import { describe, expect, it } from 'vitest';
import { CIRCUIT_POINTS, Circuit } from '../src/core/circuit.ts';
import { LapTracker } from '../src/core/lap-tracker.ts';

describe('LapTracker rules (valid laps vs shortcuts and wrong-way crossings)', () => {
  const circuit = new Circuit();

  function driveFullCircuitSamples(tracker: LapTracker, totalSeconds: number): void {
    const steps = 600;
    const dt = totalSeconds / steps;
    for (let i = 1; i <= steps; i++) {
      const s = (i / steps) * circuit.totalLength;
      const pt = circuit.getPointAtArcLength(s);
      tracker.update(pt.x, pt.z, true, dt);
    }
    const beyondStart = circuit.getPointAtArcLength(4);
    tracker.update(beyondStart.x, beyondStart.z, true, dt);
  }

  it('starts on lap 1 at point A with checkpoint A already armed', () => {
    const tracker = new LapTracker(circuit);
    const snap = tracker.getSnapshot();
    expect(snap.completedLaps).toBe(0);
    expect(snap.currentLap).toBe(1);
    expect(snap.currentLapTime).toBe(0);
    expect(snap.lastLapTime).toBeNull();
    expect(snap.bestLapTime).toBeNull();
    expect(snap.offRoadTime).toBe(0);
    expect(snap.checkpointsPassed).toBe(1);
  });

  it('counts a lap and updates last and best lap times when all 12 points are passed in order', () => {
    const tracker = new LapTracker(circuit);
    driveFullCircuitSamples(tracker, 30);

    const afterFirst = tracker.getSnapshot();
    expect(afterFirst.completedLaps).toBe(1);
    expect(afterFirst.currentLap).toBe(2);
    expect(afterFirst.lastLapTime).not.toBeNull();
    expect(afterFirst.lastLapTime!).toBeCloseTo(30, 0);
    expect(afterFirst.bestLapTime).toBe(afterFirst.lastLapTime);

    driveFullCircuitSamples(tracker, 26);
    const afterFasterSecond = tracker.getSnapshot();
    expect(afterFasterSecond.completedLaps).toBe(2);
    expect(afterFasterSecond.currentLap).toBe(3);
    expect(afterFasterSecond.lastLapTime!).toBeLessThan(afterFirst.lastLapTime!);
    expect(afterFasterSecond.bestLapTime).toBe(afterFasterSecond.lastLapTime);

    driveFullCircuitSamples(tracker, 33);
    const afterSlowerThird = tracker.getSnapshot();
    expect(afterSlowerThird.completedLaps).toBe(3);
    expect(afterSlowerThird.lastLapTime!).toBeGreaterThan(afterFasterSecond.bestLapTime!);
    expect(afterSlowerThird.bestLapTime).toBe(afterFasterSecond.bestLapTime);
  });

  it('rejects a lap when the car cuts across the middle and misses checkpoints', () => {
    const tracker = new LapTracker(circuit);
    const partialIndices = [0, 1, 2, 3, 4, 9, 10, 11];
    for (const idx of partialIndices) {
      const pt = CIRCUIT_POINTS[idx]!;
      tracker.update(pt.x, pt.z, true, 1.0);
    }
    const beforeStart = circuit.getPointAtArcLength(circuit.totalLength - 4);
    const afterStart = circuit.getPointAtArcLength(4);
    tracker.update(beforeStart.x, beforeStart.z, true, 0.5);
    tracker.update(afterStart.x, afterStart.z, true, 0.5);

    const snap = tracker.getSnapshot();
    expect(snap.completedLaps).toBe(0);
    expect(snap.lastLapTime).toBeNull();
  });

  it('rejects a lap when crossing the start line the wrong way even after visiting all 12 points', () => {
    const tracker = new LapTracker(circuit);
    const steps = 400;
    for (let i = 1; i <= steps; i++) {
      const s = (i / steps) * (circuit.totalLength - 5);
      const pt = circuit.getPointAtArcLength(s);
      tracker.update(pt.x, pt.z, true, 0.05);
    }
    expect(tracker.getSnapshot().checkpointsPassed).toBe(12);

    // Teleport / loop outside road boundary to positive side of A, then cross A backwards
    const forwardOfA = circuit.getPointAtArcLength(4);
    const behindA = circuit.getPointAtArcLength(circuit.totalLength - 4);
    // Move around far outside the start gate so we don't cross the gate forward
    tracker.update(0, -30, false, 0.1);
    tracker.update(forwardOfA.x, forwardOfA.z, true, 0.1);
    // Now cross start line backwards (from +4m to -4m)
    tracker.update(behindA.x, behindA.z, true, 0.1);

    expect(tracker.getSnapshot().completedLaps).toBe(0);
    expect(tracker.getSnapshot().lastLapTime).toBeNull();
  });

  it('accumulates off-road seconds accurately', () => {
    const tracker = new LapTracker(circuit);
    tracker.update(10, 0, true, 0.5);
    tracker.update(10, 20, false, 1.25);
    tracker.update(20, 20, false, 0.75);
    tracker.update(20, 0, true, 0.5);

    expect(tracker.getSnapshot().offRoadTime).toBeCloseTo(2.0, 5);
  });
});
