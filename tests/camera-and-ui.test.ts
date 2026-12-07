import { describe, expect, it } from 'vitest';
import { createInitialCameraPose, stepChaseCamera } from '../src/core/camera.ts';
import { createInitialCarState, stepCarPhysics } from '../src/core/car.ts';
import { Circuit } from '../src/core/circuit.ts';
import { RaceSimulation } from '../src/core/race.ts';
import { Simulation } from '../src/core/simulation.ts';
import { HudController, formatLapTime } from '../src/ui/hud.ts';
import { InputController } from '../src/ui/input.ts';

describe('Chase camera, discoverable keyboard controls, and telemetry HUD', () => {
  const circuit = new Circuit();

  it('positions the chase camera behind and above the car and follows through corners', () => {
    let car = createInitialCarState(circuit.getStartPose());
    let cam = createInitialCameraPose(car);

    // Car is at (0, 0) facing East (+X): camera must be behind (-X) and above (+Y)
    expect(cam.x).toBeLessThan(-5);
    expect(cam.y).toBeGreaterThan(2.5);
    expect(cam.lookAtX).toBeGreaterThan(5);

    for (let i = 0; i < 120; i++) {
      car = stepCarPhysics(car, { throttle: 0.8, brake: 0, steer: 0.7 }, true, 1 / 60);
      cam = stepChaseCamera(cam, car, 1 / 60);
    }

    // After turning right toward South (+Z), camera trails behind the car and widens FOV
    const toCarX = car.x - cam.x;
    const toCarZ = car.z - cam.z;
    const forwardDot = toCarX * Math.cos(car.heading) + toCarZ * Math.sin(car.heading);
    expect(forwardDot).toBeGreaterThan(4);
    expect(cam.fov).toBeGreaterThan(58);
  });

  it('maps WASD and Arrow keys to controls and takes the car back from demo mode with one key', () => {
    const sim = new Simulation();
    const target = new EventTarget();
    const input = new InputController(sim, target);

    target.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }));
    target.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight' }));
    expect(input.getControls()).toEqual({ throttle: 1, brake: 0, steer: 1, boost: false });

    target.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }));
    target.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowDown' }));
    target.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA' }));
    expect(input.getControls()).toEqual({ throttle: 0, brake: 1, steer: -1, boost: false });

    target.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowDown' }));
    target.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyA' }));
    target.dispatchEvent(new KeyboardEvent('keyup', { code: 'ArrowRight' }));

    // Turn on demo mode with M, then take back control with ONE key (e.g. ArrowUp)
    target.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM' }));
    expect(sim.getState().demoMode).toBe(true);

    target.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp' }));
    expect(sim.getState().demoMode).toBe(false);
    expect(input.getControls().throttle).toBe(1);

    // Space applies brake, R resets simulation
    sim.stepFixed();
    expect(sim.getState().elapsedTime).toBeGreaterThan(0);
    target.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    expect(input.getControls().brake).toBe(1);
    target.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
    expect(sim.getState().elapsedTime).toBe(0);

    input.dispose();
  });

  it('renders speed in km/h, lap number, current/last/best lap times, and off-road alert in the HUD', () => {
    expect(formatLapTime(null)).toBe('--:--.--');
    expect(formatLapTime(34.095)).toBe('0:34.10');
    expect(formatLapTime(75.4)).toBe('1:15.40');

    const root = document.createElement('div');
    const sim = new Simulation();
    const hud = new HudController(root, sim);

    // Simulate driving off-road
    sim.setManualControls({ throttle: 1, brake: 0, steer: 1 });
    for (let i = 0; i < 180; i++) {
      sim.stepFixed();
    }
    hud.update(sim.getState());

    expect(root.querySelector('[data-hud="speed"]')!.textContent).toMatch(/^\d+$/);
    expect(root.querySelector('[data-hud="lap"]')!.textContent).toContain('1');
    expect(root.querySelector('[data-hud="current-lap"]')!.textContent).not.toBe('0:00.00');
    expect(root.querySelector('[data-hud="last-lap"]')!.textContent).toBe('--:--.--');
    expect(root.querySelector('[data-hud="best-lap"]')!.textContent).toBe('--:--.--');

    const offRoadEl = root.querySelector('[data-hud="off-road"]') as HTMLElement;
    expect(offRoadEl.hidden).toBe(false);
    expect(offRoadEl.textContent!.toLowerCase()).toContain('off road');

    // Toggle demo mode via HUD button and reset via HUD button
    const demoBtn = root.querySelector('[data-action="toggle-demo"]') as HTMLButtonElement;
    demoBtn.click();
    expect(sim.getState().demoMode).toBe(true);
    hud.update(sim.getState());
    expect((root.querySelector('[data-hud="demo-banner"]') as HTMLElement).hidden).toBe(false);

    const resetBtn = root.querySelector('[data-action="reset"]') as HTMLButtonElement;
    resetBtn.click();
    expect(sim.getState().elapsedTime).toBe(0);
  });

  it('displays 3-2-1-GO countdown, live position X / 4, and end-of-race results table with New Race button', () => {
    const root = document.createElement('div');
    const race = new RaceSimulation();
    const hud = new HudController(root, race);

    hud.updateRace(race.getState());
    const countdownEl = root.querySelector('[data-hud="countdown"]') as HTMLElement;
    const posEl = root.querySelector('[data-hud="position"]') as HTMLElement;
    const resultsPanel = root.querySelector('[data-hud="results-panel"]') as HTMLElement;

    expect(countdownEl.hidden).toBe(false);
    expect(countdownEl.textContent).toContain('3');
    expect(posEl.textContent).toBe('4 / 4');
    expect(resultsPanel.hidden).toBe(true);

    // Run full 3-lap demo race to finish
    race.setDemoMode(true);
    while (race.getState().phase !== 'finished') {
      race.stepFixed();
    }
    hud.updateRace(race.getState());

    expect(resultsPanel.hidden).toBe(false);
    const rows = root.querySelectorAll('[data-hud="results-body"] tr');
    expect(rows.length).toBe(4);
    expect(rows[0]!.textContent).toContain('Helion RS-7');
    expect(rows[3]!.textContent).toContain('On Road');

    // Click New Race button from results panel
    const newRaceBtn = root.querySelector('[data-action="new-race"]') as HTMLButtonElement;
    newRaceBtn.click();
    expect(race.getState().phase).toBe('countdown');
    expect(race.getState().countdownLabel).toBe('3');
    expect(resultsPanel.hidden).toBe(true);
  });
});
