# DUSTLINE GP

[![Best Racing Game](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![Rank](https://make.fun/badge/best-racing-game-20261202-2000/Depars7/dustline-gp/rank.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![Reward](https://make.fun/badge/best-racing-game-20261202-2000/Depars7/dustline-gp/reward.svg)](https://make.fun/c/best-racing-game-20261202-2000)

A top-down racer for make.fun's **Best Racing Game** bounty. Three tracks,
three modes, three difficulties, eight drivers — built to be read from a
single screenshot: the whole track, the HUD, all eight cars and the finish
line in one frame.

## The tracks

- **Canyon 8** — a three-lobe clover with a bridge crossing at the centre.
  Sunset tan, orange-purple accents, dust and cacti.
- **Neon Night City** — a street circuit with 90° corners and a neon
  tunnel. Cyan-magenta on dark asphalt, glowing billboards.
- **Lava Volcano** — a narrow mountain road over a lava bridge. Glowing
  pools at the road edge slow any car that touches them.

## The modes

- **Quick Race** — one race, 4 laps, 8 drivers.
- **Championship** — 3 tracks, 4 laps each. Points (10-8-6-5-4-3-2-1)
  decide the champion; the podium ends in confetti.
- **Time Trial** — just you and the clock. Best lap counts.
- **Difficulty** — Easy / Normal / Hard: rival speed, nitro use and
  rubber-banding. On Hard the rivals drift and boost like real drivers.

## How to play

Serve `game/` with any static server — `node serve.ts` opens it at
http://localhost:8080 — and open `game/index.html` in desktop Chrome. No
build step, no network, no dependencies: plain ES modules and a canvas.

- **Arrow keys / WASD** — steer, accelerate, brake
- **Space** — nitro (burns the meter; drift to refill it)
- **Shift / F** — handbrake drift (chain drifts for a combo multiplier;
  a full bar arms OVERDRIVE, 1.6x boost)
- **R** — instant restart
- **P / Esc** — pause (with a menu: resume, restart, quit)
- **M** — mute
- Touch: on-screen steering, gas, brake, nitro and drift buttons — big
  and readable in portrait, where the camera follows your car.

Pick one of three cars — the Dart (top speed), the Wasp (balanced) or
the Mule (grip) — then beat seven named rivals. Grab the nitro and
shield pads, dodge the oil slicks, and mind the bridges: the car on the
deck never touches the car passing underneath. Rain and dust storms cut
grip; the crowd cheers when you pass. Your best times and a local top-5
leaderboard are saved per track and mode.

## What's inside

- `game/index.html` + `game/src/` — the game: config, track, physics,
  AI, championship, audio, input, render, race, shots, main (one clear
  job per file)
- `main.ts` — the hand-in program: copies `game/` + `screenshots/` and
  writes `dossier.json` with the vendored make.fun library
- `shots.json` — the four screenshot scenes (`?shot=start|play|end|select`)
- `screenshots/` — four real renders of the game's own code

All art is drawn procedurally on the canvas and all sound is synthesised
with WebAudio (each track has its own music) — no borrowed assets, no
files fetched at runtime.
