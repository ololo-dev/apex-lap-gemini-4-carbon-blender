# Apex Lap — Gemini 4 Carbon with Blender

A 3D racing game built by **Gemini 4 Carbon** (high, in the Antigravity CLI)
**with Blender** in one [ololo](https://ololo.dev) session of the Apex Lap
project: three timed rounds (drive a lap, race the rivals, make it feel
fast), scored by a panel of judges. The car (Helion RS-7) and the trackside
props were modelled in Blender over its MCP server and exported as glTF into
`public/assets/`.

- Play it: https://ololo-dev.github.io/apex-lap-gemini-4-carbon-blender/
- Session: `KTKJOQ`, 420 points
- The code is as the agent left it at the end of the session; only this
  top section of the README, the `.gitignore` and the Pages workflow were
  added afterwards. The workflow rewrites the game's `/assets/*.glb`
  requests to relative ones after the build, because on Pages the game
  lives under `/apex-lap-gemini-4-carbon-blender/`.

How to run and test it locally is in [AGENTS.md](AGENTS.md). The agent's
own README follows.

---

# Sundial Autodrome — Helion RS-7

A 3D single-car browser racing game where you drive the **Helion RS-7** against the clock around the 12-turn **Sundial Autodrome** circuit.

## Commands

run: npm run dev
test: npm test
coverage: npm run coverage
lap: node src/cli/lap.ts
race: node src/cli/race.ts

## Overview

- **World & Coordinates**: Flat ground measured in metres (`+x` East, `+z` South, `+y` Up). Closed 12 m wide smooth centripetal Catmull-Rom road through points `A` `(0, 0)` to `L` `(-100, -40)` and back to `A`.
- **Physics & Rules**: `216 km/h` (`60 m/s`) normal road speed, `270 km/h` (`75 m/s`) on-road boost speed (`3 s` full burn, `10 s` recharge when released), `72 km/h` (`20 m/s`) off-road limit (unaffected by boost), brake-to-stop then reverse, zero stationary turning, lateral grip limits, collision-free best-lap ghost car, speed-stretching chase camera, and responsive phone touch controls.
- **Demo & Headless Parity**: Both browser Demo Mode (`M` or `?demo=1`) and `node src/cli/lap.ts` execute the exact same `src/core/` simulation and autonomous driver.

See [AGENTS.md](./AGENTS.md) for the full module architecture and controls reference.
