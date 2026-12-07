import { RaceSimulation } from './core/race.ts';
import { RacingWorld, type RendererLike } from './render/world.ts';
import './style.css';
import { HudController } from './ui/hud.ts';
import { InputController } from './ui/input.ts';

interface BootstrapOptions {
  readonly container?: HTMLElement | null;
  readonly search?: string;
  readonly renderer?: RendererLike;
  readonly loadExternalAssets?: boolean;
  readonly requestFrame?: (cb: FrameRequestCallback) => number;
  readonly cancelFrame?: (id: number) => void;
}

interface GameInstance {
  readonly race: RaceSimulation;
  readonly world: RacingWorld;
  readonly hud: HudController;
  readonly input: InputController;
  dispose(): void;
}

export function bootstrapGame(options: BootstrapOptions = {}): GameInstance | null {
  const container = options.container ?? document.getElementById('app');
  if (!container) {
    return null;
  }

  const race = new RaceSimulation();
  const params = new URLSearchParams(options.search ?? window.location.search);
  if (params.get('demo') === '1') {
    race.setDemoMode(true);
  }

  const world = new RacingWorld(race.circuit, {
    renderer: options.renderer,
    loadExternalAssets: options.loadExternalAssets,
  });
  container.appendChild(world.renderer.domElement);

  const hud = new HudController(container, race);
  const input = new InputController(race, window, container);

  const onResize = (): void => {
    const width = container.clientWidth || window.innerWidth || 1280;
    const height = container.clientHeight || window.innerHeight || 720;
    world.resize(width, height);
  };
  onResize();
  window.addEventListener('resize', onResize);

  const reqFrame = options.requestFrame ?? ((cb) => window.requestAnimationFrame(cb));
  const cancelFrame = options.cancelFrame ?? ((id) => window.cancelAnimationFrame(id));

  let lastTimestampMs: number | null = null;
  let frameId = 0;
  let stopped = false;

  const tick: FrameRequestCallback = (nowMs) => {
    if (stopped) return;
    const wallDelta =
      lastTimestampMs === null ? 1 / 60 : Math.max(0, (nowMs - lastTimestampMs) / 1000);
    lastTimestampMs = nowMs;

    race.advanceWallClock(wallDelta);
    const state = race.getState();
    world.updateRace(state, wallDelta);
    hud.updateRace(state);

    frameId = reqFrame(tick);
  };

  frameId = reqFrame(tick);

  return {
    race,
    world,
    hud,
    input,
    dispose() {
      stopped = true;
      cancelFrame(frameId);
      window.removeEventListener('resize', onResize);
      input.dispose();
      world.dispose();
    },
  };
}

if (typeof document !== 'undefined' && document.getElementById('app')) {
  bootstrapGame();
}
