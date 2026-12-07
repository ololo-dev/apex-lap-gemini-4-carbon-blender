import {
  MAX_BOOST_SPEED_KMH,
  MAX_OFF_ROAD_SPEED_KMH,
  MAX_ROAD_SPEED_KMH,
} from '../core/car.ts';
import { CIRCUIT_POINTS, Circuit } from '../core/circuit.ts';
import type { GhostPose, RaceState, SimulationState } from '../core/types.ts';

interface HudSession {
  readonly circuit: Circuit;
  setDemoMode(enabled: boolean): void;
  reset(): void;
  getState(): SimulationState | RaceState;
}

function isRaceState(state: SimulationState | RaceState): state is RaceState {
  return 'cars' in state;
}

export function formatLapTime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return '--:--.--';
  }
  const clamped = Math.max(0, seconds);
  const totalCentis = Math.round(clamped * 100);
  const mins = Math.floor(totalCentis / 6000);
  const secs = Math.floor((totalCentis % 6000) / 100);
  const centis = totalCentis % 100;
  return `${mins}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function buildMinimapSvg(circuit: Circuit): string {
  const pts: string[] = [];
  const samples = 160;
  for (let i = 0; i < samples; i++) {
    const p = circuit.getPointAtArcLength((i / samples) * circuit.totalLength);
    pts.push(`${p.x.toFixed(1)},${p.z.toFixed(1)}`);
  }
  const dots = CIRCUIT_POINTS.map(
    (p, idx) =>
      `<circle data-cp-dot="${idx}" cx="${p.x}" cy="${p.z}" r="${idx === 0 ? 7 : 4.5}" class="cp-dot ${idx === 0 ? 'cp-start' : ''}" />`,
  ).join('');

  return `
    <svg class="minimap-svg" viewBox="-215 -75 470 350" aria-label="Circuit map">
      <polygon points="${pts.join(' ')}" class="minimap-road-outline" />
      <polygon points="${pts.join(' ')}" class="minimap-road-fill" />
      <line x1="0" y1="-13" x2="0" y2="13" class="minimap-start-line-bg" />
      <line x1="0" y1="-13" x2="0" y2="13" class="minimap-start-line" />
      ${dots}
      <circle data-hud="ghost-marker" cx="0" cy="0" r="6.2" class="minimap-ghost" hidden />
      <g data-hud="rival-markers"></g>
      <g data-hud="car-marker">
        <polygon points="10,0 -7,-6 -4,0 -7,6" class="minimap-car" />
      </g>
    </svg>
  `;
}

export class HudController {
  private readonly session: HudSession;
  private readonly positionCellEl: HTMLElement;
  private readonly positionEl: HTMLElement;
  private readonly speedEl: HTMLElement;
  private readonly speedFillEl: HTMLElement;
  private readonly surfaceEl: HTMLElement;
  private readonly boostValueEl: HTMLElement;
  private readonly boostStatusEl: HTMLElement;
  private readonly boostFillEl: HTMLElement;
  private readonly lapEl: HTMLElement;
  private readonly currentLapEl: HTMLElement;
  private readonly lastLapEl: HTMLElement;
  private readonly bestLapEl: HTMLElement;
  private readonly offRoadEl: HTMLElement;
  private readonly demoBannerEl: HTMLElement;
  private readonly lapToastEl: HTMLElement;
  private readonly countdownEl: HTMLElement;
  private readonly countdownDigitsEl: HTMLElement;
  private readonly leaderboardEl: HTMLElement;
  private readonly resultsPanelEl: HTMLElement;
  private readonly resultsHeadlineEl: HTMLElement;
  private readonly resultsBodyEl: HTMLElement;
  private readonly demoBtnEl: HTMLButtonElement;
  private readonly ghostMarkerEl: SVGCircleElement;
  private readonly rivalMarkersEl: SVGGElement;
  private readonly carMarkerEl: SVGGElement;
  private readonly sectorEls: HTMLElement[];
  private readonly cpDotEls: Element[];
  private lastCompletedLaps = 0;
  private toastUntilElapsed = -1;

  constructor(container: HTMLElement, session: HudSession) {
    this.session = session;
    const pipsHtml = CIRCUIT_POINTS.map(
      (pt, i) => `<span class="sector-pip" data-sector="${i}">${pt.id}</span>`,
    ).join('');

    const hudWrapper = document.createElement('div');
    hudWrapper.className = 'hud-overlay';
    hudWrapper.innerHTML = `
      <div class="hud-top-row">
        <section class="hud-card timing-card" aria-label="Lap timing">
          <div class="brand-header">
            <span class="brand-circuit">SUNDIAL AUTODROME</span>
            <span class="brand-car">HELION RS-7</span>
          </div>
          <div class="timing-grid">
            <div class="timing-cell pos-cell" data-hud="position-cell" hidden>
              <span class="timing-label">PLACE</span>
              <span class="timing-value pos-number" data-hud="position">4 / 4</span>
            </div>
            <div class="timing-cell lap-cell">
              <span class="timing-label">LAP</span>
              <span class="timing-value lap-number" data-hud="lap">1</span>
            </div>
            <div class="timing-cell">
              <span class="timing-label">CURRENT LAP</span>
              <span class="timing-value" data-hud="current-lap">0:00.00</span>
            </div>
            <div class="timing-cell">
              <span class="timing-label">LAST LAP</span>
              <span class="timing-value" data-hud="last-lap">--:--.--</span>
            </div>
            <div class="timing-cell">
              <span class="timing-label">BEST LAP</span>
              <span class="timing-value accent-best" data-hud="best-lap">--:--.--</span>
            </div>
          </div>
          <div class="sector-row" aria-label="Checkpoints A to L">${pipsHtml}</div>
        </section>

        <div class="hud-banners">
          <div class="status-banner offroad-banner" data-hud="off-road" hidden>
            OFF ROAD — HELD TO 72 KM/H
          </div>
          <div class="status-banner demo-banner" data-hud="demo-banner" hidden>
            DEMO MODE ACTIVE — PRESS ANY KEY TO TAKE CONTROL
          </div>
          <div class="status-banner lap-toast" data-hud="lap-toast" hidden></div>
        </div>

        <aside class="right-telemetry">
          <div class="hud-card minimap-card">
            ${buildMinimapSvg(session.circuit)}
          </div>
          <div class="hud-card standings-card" data-hud="leaderboard" hidden></div>
        </aside>
      </div>

      <div class="countdown-stage" data-hud="countdown" hidden>
        <div class="countdown-lights">
          <span class="gantry-lamp"></span>
          <span class="gantry-lamp"></span>
          <span class="gantry-lamp"></span>
        </div>
        <div class="countdown-digits" data-hud="countdown-digits">3</div>
      </div>

      <section class="results-backdrop" data-hud="results-panel" hidden aria-label="Race results">
        <div class="hud-card results-modal">
          <div class="results-kicker">SUNDIAL AUTODROME · 3-LAP GRAND PRIX</div>
          <h2 class="results-headline" data-hud="results-headline">RACE COMPLETE</h2>
          <table class="results-table" data-hud="results-table">
            <thead>
              <tr>
                <th>POS</th>
                <th>CAR</th>
                <th>RACE TIME</th>
                <th>BEST LAP</th>
              </tr>
            </thead>
            <tbody data-hud="results-body"></tbody>
          </table>
          <div class="results-actions">
            <button type="button" class="hud-btn btn-primary-lg" data-action="new-race">
              Start New Race [Enter]
            </button>
          </div>
        </div>
      </section>

      <div class="hud-lower-stack">
        <div class="touch-controls" data-hud="touch-controls" aria-label="Touch driving controls">
          <div class="touch-cluster touch-steer">
            <button type="button" class="touch-pad" data-touch="left" aria-label="Steer left">◀</button>
            <button type="button" class="touch-pad" data-touch="right" aria-label="Steer right">▶</button>
          </div>
          <div class="touch-cluster touch-pedals">
            <button type="button" class="touch-pad touch-brake" data-touch="brake">BRAKE</button>
            <button type="button" class="touch-pad touch-boost" data-touch="boost">BOOST</button>
            <button type="button" class="touch-pad touch-gas" data-touch="throttle">GAS</button>
          </div>
        </div>

        <div class="hud-bottom-row">
          <section class="hud-card controls-card" aria-label="Controls">
            <div class="action-buttons">
              <button type="button" class="hud-btn" data-action="toggle-demo">
                Demo Drive [M]
              </button>
              <button type="button" class="hud-btn hud-btn-secondary" data-action="reset">
                New Race [R]
              </button>
            </div>
            <div class="controls-legend">
              <span><kbd>W</kbd><kbd>↑</kbd> Gas</span>
              <span><kbd>S</kbd><kbd>↓</kbd> Brake</span>
              <span><kbd>A</kbd><kbd>D</kbd><kbd>←</kbd><kbd>→</kbd> Steer</span>
              <span><kbd>Shift</kbd><kbd>B</kbd> Boost</span>
              <span><kbd>M</kbd> Demo</span>
            </div>
          </section>

          <section class="hud-card speed-card" aria-label="Speedometer and boost">
            <div class="speed-surface" data-hud="surface">ON ROAD · MAX 216 KM/H</div>
            <div class="speed-readout">
              <span class="speed-digits" data-hud="speed">0</span>
              <span class="speed-unit">km/h</span>
            </div>
            <div class="speed-bar-track">
              <div class="speed-bar-fill" data-hud="speed-fill"></div>
            </div>
            <div class="boost-gauge" aria-label="Boost charge">
              <div class="boost-header">
                <span class="boost-title" data-hud="boost-status">BOOST READY</span>
                <span class="boost-pct" data-hud="boost-value">100%</span>
              </div>
              <div class="boost-bar-track">
                <div class="boost-bar-fill" data-hud="boost-fill"></div>
              </div>
            </div>
          </section>
        </div>
      </div>
    `;

    container.appendChild(hudWrapper);

    this.positionCellEl = hudWrapper.querySelector('[data-hud="position-cell"]')!;
    this.positionEl = hudWrapper.querySelector('[data-hud="position"]')!;
    this.speedEl = hudWrapper.querySelector('[data-hud="speed"]')!;
    this.speedFillEl = hudWrapper.querySelector('[data-hud="speed-fill"]')!;
    this.surfaceEl = hudWrapper.querySelector('[data-hud="surface"]')!;
    this.boostValueEl = hudWrapper.querySelector('[data-hud="boost-value"]')!;
    this.boostStatusEl = hudWrapper.querySelector('[data-hud="boost-status"]')!;
    this.boostFillEl = hudWrapper.querySelector('[data-hud="boost-fill"]')!;
    this.lapEl = hudWrapper.querySelector('[data-hud="lap"]')!;
    this.currentLapEl = hudWrapper.querySelector('[data-hud="current-lap"]')!;
    this.lastLapEl = hudWrapper.querySelector('[data-hud="last-lap"]')!;
    this.bestLapEl = hudWrapper.querySelector('[data-hud="best-lap"]')!;
    this.offRoadEl = hudWrapper.querySelector('[data-hud="off-road"]')!;
    this.demoBannerEl = hudWrapper.querySelector('[data-hud="demo-banner"]')!;
    this.lapToastEl = hudWrapper.querySelector('[data-hud="lap-toast"]')!;
    this.countdownEl = hudWrapper.querySelector('[data-hud="countdown"]')!;
    this.countdownDigitsEl = hudWrapper.querySelector('[data-hud="countdown-digits"]')!;
    this.leaderboardEl = hudWrapper.querySelector('[data-hud="leaderboard"]')!;
    this.resultsPanelEl = hudWrapper.querySelector('[data-hud="results-panel"]')!;
    this.resultsHeadlineEl = hudWrapper.querySelector('[data-hud="results-headline"]')!;
    this.resultsBodyEl = hudWrapper.querySelector('[data-hud="results-body"]')!;
    this.demoBtnEl = hudWrapper.querySelector('[data-action="toggle-demo"]')!;
    this.ghostMarkerEl = hudWrapper.querySelector('[data-hud="ghost-marker"]')!;
    this.rivalMarkersEl = hudWrapper.querySelector('[data-hud="rival-markers"]')!;
    this.carMarkerEl = hudWrapper.querySelector('[data-hud="car-marker"]')!;
    this.sectorEls = Array.from(hudWrapper.querySelectorAll('.sector-pip'));
    this.cpDotEls = Array.from(hudWrapper.querySelectorAll('[data-cp-dot]'));

    this.demoBtnEl.addEventListener('click', () => {
      const next = !this.session.getState().demoMode;
      this.session.setDemoMode(next);
      this.demoBtnEl.blur();
      this.syncFromSession();
    });

    const resetBtn = hudWrapper.querySelector('[data-action="reset"]') as HTMLButtonElement;
    resetBtn.addEventListener('click', () => {
      this.session.setDemoMode(false);
      this.restartRace();
      resetBtn.blur();
    });

    const newRaceBtn = hudWrapper.querySelector('[data-action="new-race"]') as HTMLButtonElement;
    newRaceBtn.addEventListener('click', () => {
      this.restartRace();
      newRaceBtn.blur();
    });

    this.syncFromSession();
  }

  private restartRace(): void {
    this.session.reset();
    this.lastCompletedLaps = 0;
    this.toastUntilElapsed = -1;
    this.syncFromSession();
  }

  private syncFromSession(): void {
    const state = this.session.getState();
    if (isRaceState(state)) {
      this.updateRace(state);
    } else {
      this.update(state);
    }
  }

  update(state: SimulationState): void {
    this.positionCellEl.hidden = true;
    this.countdownEl.hidden = true;
    this.leaderboardEl.hidden = true;
    this.resultsPanelEl.hidden = true;
    this.rivalMarkersEl.innerHTML = '';

    this.renderCommonTelemetry(
      state.car,
      state.lap,
      String(state.lap.currentLap),
      state.demoMode,
      state.elapsedTime,
      state.ghost,
    );
  }

  updateRace(state: RaceState): void {
    const player = state.cars.find((c) => c.isPlayer) ?? state.cars[0]!;
    const totalCars = state.cars.length;

    this.positionCellEl.hidden = false;
    this.positionEl.textContent = `${state.playerPosition} / ${totalCars}`;

    const displayLap = Math.min(state.totalLaps, player.lap.currentLap);
    this.renderCommonTelemetry(
      player.car,
      player.lap,
      `${displayLap} / ${state.totalLaps}`,
      state.demoMode,
      state.raceTime,
      state.ghost,
    );

    if (state.countdownLabel !== null && state.phase !== 'finished') {
      this.countdownEl.hidden = false;
      this.countdownDigitsEl.textContent = state.countdownLabel;
      this.countdownEl.classList.toggle('countdown-go', state.countdownLabel === 'GO');
    } else {
      this.countdownEl.hidden = true;
    }

    this.rivalMarkersEl.innerHTML = state.cars
      .filter((c) => !c.isPlayer)
      .map(
        (c) =>
          `<circle cx="${c.car.x.toFixed(1)}" cy="${c.car.z.toFixed(1)}" r="6.8" fill="${c.color}" stroke="#ffffff" stroke-width="1.8" />`,
      )
      .join('');

    this.leaderboardEl.hidden = false;
    this.leaderboardEl.innerHTML = state.results
      .map(
        (r) => `
        <div class="standings-row ${r.isPlayer ? 'standings-you' : ''}">
          <span class="standings-pos">${r.position}</span>
          <span class="standings-swatch" style="background:${r.color}"></span>
          <span class="standings-name">${r.name}</span>
        </div>`,
      )
      .join('');

    this.resultsPanelEl.hidden = state.phase !== 'finished';
    if (state.phase === 'finished') {
      this.resultsHeadlineEl.textContent =
        state.playerPosition === 1
          ? 'VICTORY — 1ST PLACE!'
          : `FINISHED ${state.playerPosition} / ${totalCars}`;
      this.resultsBodyEl.innerHTML = state.results
        .map((row) => {
          const raceTimeLabel = row.finished
            ? formatLapTime(row.time)
            : `On Road (Lap ${Math.min(state.totalLaps, row.lapsCompleted + 1)})`;
          return `
            <tr class="${row.isPlayer ? 'result-row-player' : ''}">
              <td class="col-pos">${row.position}</td>
              <td class="col-car">
                <span class="standings-swatch" style="background:${row.color}"></span>
                ${row.name}${row.isPlayer ? ' (You)' : ''}
              </td>
              <td class="col-time">${raceTimeLabel}</td>
              <td class="col-best">${formatLapTime(row.best)}</td>
            </tr>
          `;
        })
        .join('');
    }
  }

  private renderCommonTelemetry(
    car: SimulationState['car'],
    lap: SimulationState['lap'],
    lapLabel: string,
    demoMode: boolean,
    elapsed: number,
    ghost: GhostPose | null,
  ): void {
    this.speedEl.textContent = String(Math.round(car.speedKmh));
    const fillPct = Math.min(100, (car.speedKmh / MAX_BOOST_SPEED_KMH) * 100);
    this.speedFillEl.style.width = `${fillPct.toFixed(1)}%`;
    this.speedFillEl.classList.toggle('fill-offroad', car.offRoad);
    this.speedFillEl.classList.toggle('fill-boosting', car.boostActive && !car.offRoad);

    if (car.offRoad) {
      this.surfaceEl.textContent = `OFF ROAD · HELD TO ${MAX_OFF_ROAD_SPEED_KMH} KM/H`;
    } else if (car.boostActive) {
      this.surfaceEl.textContent = `BOOST ACTIVE · MAX ${MAX_BOOST_SPEED_KMH} KM/H`;
    } else {
      this.surfaceEl.textContent = `ON ROAD · MAX ${MAX_ROAD_SPEED_KMH} KM/H`;
    }
    this.surfaceEl.classList.toggle('surface-offroad', car.offRoad);

    const boostPct = Math.round(car.boostCharge * 100);
    this.boostValueEl.textContent = `${boostPct}%`;
    this.boostFillEl.style.width = `${(car.boostCharge * 100).toFixed(1)}%`;
    this.boostFillEl.classList.toggle('boost-burning', car.boostActive);
    if (car.boostActive) {
      this.boostStatusEl.textContent = 'BOOST BURNING';
    } else if (boostPct >= 100) {
      this.boostStatusEl.textContent = 'BOOST READY';
    } else {
      this.boostStatusEl.textContent = 'RECHARGING';
    }

    this.lapEl.textContent = lapLabel;
    this.currentLapEl.textContent = formatLapTime(lap.currentLapTime);
    this.lastLapEl.textContent = formatLapTime(lap.lastLapTime);
    this.bestLapEl.textContent = formatLapTime(lap.bestLapTime);

    this.offRoadEl.hidden = !car.offRoad;
    this.demoBannerEl.hidden = !demoMode;
    this.demoBtnEl.textContent = demoMode ? 'Stop Demo [Any Key]' : 'Demo Drive [M]';
    this.demoBtnEl.classList.toggle('btn-active', demoMode);

    if (lap.completedLaps < this.lastCompletedLaps) {
      this.lastCompletedLaps = lap.completedLaps;
      this.toastUntilElapsed = -1;
    } else if (lap.completedLaps > this.lastCompletedLaps && lap.lastLapTime !== null) {
      this.lastCompletedLaps = lap.completedLaps;
      this.toastUntilElapsed = elapsed + 4.5;
      this.lapToastEl.textContent = `LAP ${lap.completedLaps} COMPLETE — ${formatLapTime(lap.lastLapTime)}`;
    }
    this.lapToastEl.hidden = elapsed > this.toastUntilElapsed;

    for (let i = 0; i < this.sectorEls.length; i++) {
      const passed = i < lap.checkpointsPassed;
      this.sectorEls[i]!.classList.toggle('pip-passed', passed);
      this.cpDotEls[i]?.classList.toggle('cp-passed', passed);
    }

    if (ghost) {
      this.ghostMarkerEl.removeAttribute('hidden');
      this.ghostMarkerEl.setAttribute('cx', ghost.x.toFixed(1));
      this.ghostMarkerEl.setAttribute('cy', ghost.z.toFixed(1));
    } else {
      this.ghostMarkerEl.setAttribute('hidden', '');
    }

    const deg = (car.heading * 180) / Math.PI;
    this.carMarkerEl.setAttribute(
      'transform',
      `translate(${car.x.toFixed(1)} ${car.z.toFixed(1)}) rotate(${deg.toFixed(1)})`,
    );
  }
}
