import { roundMillis } from '../core/circuit.ts';
import { RACE_LAPS, RaceSimulation } from '../core/race.ts';
import type { RaceCliResult } from '../core/types.ts';

const MAX_RACE_SECONDS = 300;
const STEPS_PER_SECOND = 60;

export function runHeadlessRace(): RaceCliResult {
  const race = new RaceSimulation();
  race.setDemoMode(true);

  const maxSteps = MAX_RACE_SECONDS * STEPS_PER_SECOND;
  for (let step = 0; step < maxSteps; step++) {
    race.stepFixed();
    if (race.allCarsFinished()) {
      const state = race.getState();
      return {
        laps: RACE_LAPS,
        results: state.results.map((entry) => ({
          name: entry.name,
          time: roundMillis(entry.time ?? 0),
          best: roundMillis(entry.best ?? 0),
        })),
      };
    }
  }

  throw new Error('Race did not finish within time limit');
}

if ((import.meta as { main?: boolean }).main) {
  console.log(JSON.stringify(runHeadlessRace()));
}
