# DUSTLINE GP

[![Best Racing Game](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![Rank](https://make.fun/badge/best-racing-game-20261202-2000/Depars7/dustline-gp/rank.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![Reward](https://make.fun/badge/best-racing-game-20261202-2000/Depars7/dustline-gp/reward.svg)](https://make.fun/c/best-racing-game-20261202-2000)

A top-down canyon racer for make.fun's **Best Racing Game** bounty. One
figure-8 circuit with a bridge crossover, three laps, eight drivers, and
drift-charged nitro — built to be read from a single screenshot: the whole
track, the HUD, all eight cars and the finish line in one frame.

## Play it

Serve `game/` with any static server — `node serve.ts` opens it at
http://localhost:8080 — and open `game/index.html` in desktop Chrome. No
build step, no network, no dependencies: plain ES modules and a canvas.

## How to play

- **Arrow keys / WASD** — steer, accelerate, brake
- **Space** — nitro (burns the meter; drift to refill it)
- **R** — instant restart
- **P / Esc** — pause
- **M** — mute
- Touch: on-screen steering, gas, brake and nitro buttons

Pick one of three cars — the Comet Dart (top speed), the Dune Wasp
(drift/nitro) or the Canyon Mule (grip) — then beat seven rivals over
three laps. Brake early for the hairpins, drift the sweepers to charge
nitro, and mind the bridge: the car on the deck never touches the car
passing underneath.

## What's inside

- `game/index.html` + `game/src/` — the game: config, track, physics,
  AI, audio, input, render, race, shots, main (one clear job per file)
- `main.ts` — the hand-in program: copies `game/` + `screenshots/` and
  writes `dossier.json` with the vendored make.fun library
- `shots.json` — the four screenshot scenes (`?shot=start|play|end|select`)
- `screenshots/` — four real renders of the game's own code

All art is drawn procedurally on the canvas and all sound is synthesised
with WebAudio — no borrowed assets, no files fetched at runtime.
