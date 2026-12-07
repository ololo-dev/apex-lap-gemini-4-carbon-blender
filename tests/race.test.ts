import { describe, expect, it } from 'vitest';
import { runHeadlessRace } from '../src/cli/race.ts';
import { createInitialCarState } from '../src/core/car.ts';
import { Circuit } from '../src/core/circuit.ts';
import {
  RACE_LAPS,
  RaceSimulation,
  computeOvertakeControls,
  resolvePairCollision,
} from '../src/core/race.ts';

describe('Task #1: Three-lap 4-car race, countdown, rivals, contact, positions, and results', () => {
  it('lines up 4 cars two-by-two behind the start line with player 4th and holds until 3, 2, 1, GO', () => {
    expect(RACE_LAPS).toBe(3);
    const race = new RaceSimulation();
    const initial = race.getState();

    expect(initial.cars.length).toBe(4);
    expect(initial.playerPosition).toBe(4);
    expect(initial.countdownLabel).toBe('3');
    expect(initial.phase).toBe('countdown');
    expect(initial.raceTime).toBe(0);

    // Distinct names and colours across all 4 cars
    const names = new Set(initial.cars.map((c) => c.name));
    const colors = new Set(initial.cars.map((c) => c.color));
    expect(names.size).toBe(4);
    expect(colors.size).toBe(4);

    // Two-by-two behind start line: 2 left-lane, 2 right-lane, all behind start line (s > totalLength - 25)
    const leftCount = initial.cars.filter((c) => {
      const proj = race.circuit.projectPoint(c.car.x, c.car.z);
      return proj.signedOffset < -1 && proj.arcLength > race.circuit.totalLength - 25;
    }).length;
    const rightCount = initial.cars.filter((c) => {
      const proj = race.circuit.projectPoint(c.car.x, c.car.z);
      return proj.signedOffset > 1 && proj.arcLength > race.circuit.totalLength - 25;
    }).length;
    expect(leftCount).toBe(2);
    expect(rightCount).toBe(2);

    // Hold full player throttle during countdown: nobody moves before GO (3.0 s = 180 fixed steps)
    race.setManualControls({ throttle: 1, brake: 0, steer: 0 });
    const startPositions = initial.cars.map((c) => ({ x: c.car.x, z: c.car.z }));

    for (let i = 0; i < 60; i++) race.stepFixed(); // 1.0 s -> "2"
    expect(race.getState().countdownLabel).toBe('2');

    for (let i = 0; i < 60; i++) race.stepFixed(); // 2.0 s -> "1"
    expect(race.getState().countdownLabel).toBe('1');

    for (let i = 0; i < 59; i++) race.stepFixed(); // 2.983 s -> still "1", zero movement
    const beforeGo = race.getState();
    expect(beforeGo.phase).toBe('countdown');
    expect(beforeGo.raceTime).toBe(0);
    beforeGo.cars.forEach((entry, idx) => {
      expect(entry.car.speed).toBe(0);
      expect(entry.car.x).toBe(startPositions[idx]!.x);
      expect(entry.car.z).toBe(startPositions[idx]!.z);
    });

    // Step across 3.0 s -> GO! Cars and clock start moving
    for (let i = 0; i < 15; i++) race.stepFixed();
    const afterGo = race.getState();
    expect(afterGo.phase).toBe('racing');
    expect(afterGo.countdownLabel).toBe('GO');
    expect(afterGo.raceTime).toBeGreaterThan(0);
    for (const entry of afterGo.cars) {
      expect(entry.car.speed).toBeGreaterThan(0.5);
    }
  });

  it('pushes colliding cars apart with speed loss so neither passes through the other', () => {
    const faster = {
      ...createInitialCarState({ x: 20, z: 0, heading: 0 }),
      vx: 40,
      vz: 0,
      forwardSpeed: 40,
      speed: 40,
      speedKmh: 144,
    };
    const slower = {
      ...createInitialCarState({ x: 22.8, z: 0.1, heading: 0 }),
      vx: 25,
      vz: 0,
      forwardSpeed: 25,
      speed: 25,
      speedKmh: 90,
    };

    const [resolvedA, resolvedB, collided] = resolvePairCollision(faster, slower);
    expect(collided).toBe(true);
    const distBefore = Math.hypot(slower.x - faster.x, slower.z - faster.z);
    const distAfter = Math.hypot(resolvedB.x - resolvedA.x, resolvedB.z - resolvedA.z);
    expect(distAfter).toBeGreaterThan(distBefore);
    expect(resolvedA.speed).toBeLessThan(faster.speed);
  });

  it('steers a faster rival around a slower car ahead without driving through it', () => {
    const circuit = new Circuit();
    let faster = {
      ...createInitialCarState({ x: 15, z: 0.4, heading: 0 }),
      vx: 44,
      vz: 0,
      forwardSpeed: 44,
      speed: 44,
      speedKmh: 44 * 3.6,
    };
    let slower = {
      ...createInitialCarState({ x: 34, z: 0.5, heading: 0 }),
      vx: 22,
      vz: 0,
      forwardSpeed: 22,
      speed: 22,
      speedKmh: 22 * 3.6,
    };

    const dt = 1 / 60;
    let maxLateralGap = 0;
    let minCenterDist = Number.POSITIVE_INFINITY;

    for (let step = 0; step < 180; step++) {
      const ctrl = computeOvertakeControls(
        faster,
        [slower],
        circuit,
        { maxSpeedMps: 58, cornerLatAccelMps2: 15.2, baseLaneOffsetM: 0.4 },
      );
      // Step both along straight
      faster = {
        ...faster,
        heading: faster.heading + ctrl.steer * 0.65 * dt,
      };
      faster = {
        ...faster,
        vx: Math.cos(faster.heading) * 42,
        vz: Math.sin(faster.heading) * 42,
        x: faster.x + Math.cos(faster.heading) * 42 * dt,
        z: faster.z + Math.sin(faster.heading) * 42 * dt,
      };
      slower = {
        ...slower,
        x: slower.x + 22 * dt,
      };
      const [ra, rb] = resolvePairCollision(faster, slower);
      faster = ra;
      slower = rb;

      maxLateralGap = Math.max(maxLateralGap, Math.abs(faster.z - slower.z));
      minCenterDist = Math.min(minCenterDist, Math.hypot(faster.x - slower.x, faster.z - slower.z));
    }

    expect(faster.x).toBeGreaterThan(slower.x + 5);
    expect(maxLateralGap).toBeGreaterThan(2.0);
    expect(minCenterDist).toBeGreaterThan(1.9);
  });

  it('tracks live race positions, finishes on player lap 3 with on-road cars listed after finishers, and resets cleanly', () => {
    const race = new RaceSimulation();
    race.setDemoMode(true);

    const seenPositions = new Set<number>();
    let stepCount = 0;
    while (race.getState().phase !== 'finished' && stepCount < 60 * 180) {
      race.stepFixed();
      seenPositions.add(race.getState().playerPosition);
      stepCount++;
    }

    const finishedState = race.getState();
    expect(finishedState.phase).toBe('finished');
    // Starting from 4th, demo player overtakes rivals so multiple positions are observed
    expect(seenPositions.has(4)).toBe(true);
    expect(seenPositions.size).toBeGreaterThanOrEqual(3);

    // Verify finishers come first sorted by finish time, and any car still on road is listed after finishers
    expect(finishedState.results.length).toBe(4);
    let sawUnfinished = false;
    let prevTime = 0;
    for (const row of finishedState.results) {
      if (row.finished) {
        expect(sawUnfinished).toBe(false);
        expect(row.time).not.toBeNull();
        expect(row.time!).toBeGreaterThanOrEqual(prevTime);
        prevTime = row.time!;
      } else {
        sawUnfinished = true;
        expect(row.time).toBeNull();
      }
    }
    // At least one slower rival is still on the road when fast player completes Lap 3
    expect(sawUnfinished).toBe(true);

    // Start a new race from finished state
    race.reset();
    const restarted = race.getState();
    expect(restarted.phase).toBe('countdown');
    expect(restarted.countdownLabel).toBe('3');
    expect(restarted.playerPosition).toBe(4);
    expect(restarted.raceTime).toBe(0);
  });

  it('runs a deterministic 3-lap headless race twice with quickest rival ~10% faster than slowest rival', () => {
    const first = runHeadlessRace();
    const second = runHeadlessRace();

    expect(first).toEqual(second);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.laps).toBe(3);
    expect(first.results.length).toBe(4);

    for (let i = 0; i < first.results.length; i++) {
      const entry = first.results[i]!;
      expect(typeof entry.name).toBe('string');
      expect(entry.time).toBeGreaterThan(80);
      expect(entry.best).toBeGreaterThan(25);
      if (i > 0) {
        expect(entry.time).toBeGreaterThanOrEqual(first.results[i - 1]!.time);
      }
    }

    // Check the 3 rivals specifically: quickest rival best lap is ~10% faster than slowest rival
    const rivalResults = first.results.filter((r) => r.name !== 'Helion RS-7');
    expect(rivalResults.length).toBe(3);
    const rivalBestLaps = rivalResults.map((r) => r.best).sort((a, b) => a - b);
    const quickestRivalBest = rivalBestLaps[0]!;
    const slowestRivalBest = rivalBestLaps[2]!;
    const ratio = quickestRivalBest / slowestRivalBest;
    expect(ratio).toBeGreaterThan(0.86);
    expect(ratio).toBeLessThan(0.94);

    // Rivals do not finish in a tight bunched line
    expect(rivalResults[2]!.time - rivalResults[0]!.time).toBeGreaterThan(5);
  });
});
