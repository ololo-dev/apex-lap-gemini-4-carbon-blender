import { roundMillis } from '../core/circuit.ts';
import { Simulation } from '../core/simulation.ts';
import type { LapCliResult } from '../core/types.ts';

const MAX_SIMULATED_SECONDS = 120;
const STEPS_PER_SECOND = 60;

export function runHeadlessLap(): LapCliResult {
  const sim = new Simulation();
  sim.setDemoMode(true);

  const maxSteps = MAX_SIMULATED_SECONDS * STEPS_PER_SECOND;
  for (let step = 0; step < maxSteps; step++) {
    sim.stepFixed();
    const state = sim.getState();
    if (state.lap.completedLaps >= 1 && state.lap.lastLapTime !== null) {
      return {
        laps: 1,
        time: roundMillis(state.lap.lastLapTime),
        offRoad: roundMillis(state.lap.offRoadTime),
      };
    }
  }

  throw new Error('Demo driver did not complete a lap within time limit');
}

if ((import.meta as { main?: boolean }).main) {
  console.log(JSON.stringify(runHeadlessLap()));
}
