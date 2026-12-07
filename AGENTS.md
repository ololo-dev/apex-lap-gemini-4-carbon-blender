# Sundial Autodrome — Helion RS-7

A 3D single-car time-trial racing game built for the browser, featuring the original **Helion RS-7** prototype coupe around the 12-point **Sundial Autodrome** circuit (`A` through `L`). Simulation physics, road geometry, checkpoint/lap rules, and the autonomous demo driver live in a pure browser-free core (`src/core/`) shared identically between the interactive 3D web client and the deterministic headless CLI runner.

## Commands

run: npm run dev
test: npm test
coverage: npm run coverage
lap: node src/cli/lap.ts
race: node src/cli/race.ts

## Stack

- **Language & Runtime**: TypeScript (ES2023 / ESM), Node.js native TypeScript execution for headless CLI simulation
- **Build & Dev Server**: Vite
- **3D Rendering**: Three.js (`three`, `GLTFLoader`) with Blender-authored glTF 2.0 (`.glb`) models for the Helion RS-7 race car and trackside structures
- **Testing & Coverage**: Vitest (`vitest`, `@vitest/coverage-v8`, `jsdom`)

## Architecture & Directory Layout

- `src/core/` — Pure deterministic domain & simulation layer (no DOM, no WebGL, no `three` imports):
  - `src/core/types.ts` — Constants (`216 km/h` road cap, `270 km/h` boost cap, `72 km/h` off-road limit, `12 m` road width, `1/60 s` fixed step) and core data structures
  - `src/core/circuit.ts` — Closed centripetal Catmull-Rom spline passing smoothly through points `A..L`, arc-length parameterization, closest-point/off-road distance queries, curvature profile, and pure mesh/placement builders
  - `src/core/car.ts` — 2D vehicle dynamics with speed-sensitive steering, zero turn-in-place when stationary, brake-to-stop-then-reverse, lateral tire grip saturation, surface speed limits, and 3 s boost burn / 10 s recharge mechanics (`270 km/h` on road, held to `72 km/h` off road)
  - `src/core/lap-tracker.ts` — Strict sequential 12-point (`A..L`) checkpoint tracker and forward start-line crossing detector at point `A`, rejecting shortcuts and reverse crossings
  - `src/core/ghost.ts` — Deterministic best-lap ghost recorder and time-synchronized start-line replayer (collision-free phantom pose)
  - `src/core/driver.ts` — Autonomous demo and rival driver using lookahead pure-pursuit steering, curvature-preview braking, deterministic straightaway boost, and lane-changing overtake steering
  - `src/core/camera.ts` — Smooth speed-stretching 3D chase camera pose and dynamic FOV solver (widening FOV and dropping back seamlessly up to `270 km/h`)
  - `src/core/simulation.ts` — Fixed-timestep (`1/60 s`) single-car simulation coordinator with best-lap ghost replay
  - `src/core/race.ts` — Deterministic 3-lap, 4-car race coordinator (`2x2` grid behind start line with player starting 4th, `3, 2, 1, GO` countdown lock, three distinct autonomous rivals with ~10% pace spread, capsule car-to-car collision & speed loss, best-lap ghost replay, live position ranking, and finish/results table)
- `src/cli/lap.ts` — Headless single-lap runner using `Simulation` in demo mode; prints one deterministic JSON line `{"laps":1,"time":...,"offRoad":...}`
- `src/cli/race.ts` — Headless 3-lap, 4-car race runner using `RaceSimulation` with player car driven by the built-in driver; prints one deterministic JSON line `{"laps":3,"results":[{"name":...,"time":...,"best":...},...]}`
- `src/ui/` — Browser keyboard & multi-touch input controller (`WASD` / Arrow keys, `Shift` / `B` boost, `Space` brake, on-screen touch steer/gas/brake/boost pads for narrow phone screens, `M` demo toggle, single-input player takeover, `R` reset) and responsive telemetry HUD (km/h, boost charge gauge, position, lap timing, off-road indicator, live multi-car & ghost circuit mini-map, results table)
- `src/render/` — Three.js 3D scene builder and frame updater (asphalt ribbon, red/white curbs, checkered start line at `A`, Helion RS-7 & rival glTF cars with spinning/steerable wheels, reactive brake lights, boost exhaust flames, peripheral speed streaks, translucent best-lap ghost car, gantry, grandstands, trees, distance chevrons)
- `src/main.ts` — Browser bootstrap wiring the fixed-timestep clock, input state, 3D scene, and HUD
- `public/assets/` — Blender-exported `.glb` assets (`helion-rs7.glb`, `trackside-props.glb`)
- `tests/` — Unit and scenario tests covering driving dynamics, boost burn/recharge, ghost replay, speed camera smoothness, circuit math, lap/race rules, CLI determinism, touch/keyboard UI, and 3D scene synchronization
- `docs/demo/`, `docs/race/`, `docs/speed/` — Live browser `video/webm` recordings and extracted verification stills

## Controls

- **Accelerate**: `W` or `ArrowUp` (or touch **GAS**)
- **Brake / Reverse**: `S` or `ArrowDown` (`Space` for pure brake, or touch **BRAKE**)
- **Steer Left / Right**: `A` / `D` or `ArrowLeft` / `ArrowRight` (or touch **◀** / **▶**)
- **Boost (up to 270 km/h on road)**: `Shift` or `B` (or touch **BOOST**)
- **Toggle Demo Mode**: `M` (or click **Demo Drive**; pressing any single driving key or touch pad immediately returns control to the player)
- **New Race / Reset**: `R` (or `Enter` from the results screen)
