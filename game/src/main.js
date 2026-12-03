// DUSTLINE GP — boot and the one loop.
//
// Input is read every frame, the race advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints
// what is there. The game moves between five screens: title, countdown,
// play, paused and results.
//
// ?seed=N fixes the track decorations and the AI mistakes.
// ?shot=start|play|end|select (with &seed=N) stages that scene instead of
// running the loop, paints it twice and sets window.__shotReady.
// ?debug=1 draws the diagnostics overlay.
// ?demo=1 lets an AI drive the player's car (attract mode / playtest).
import { STEP } from './config.js';
import { createRandom } from './random.js';
import { createRace } from './race.js';
import { createInput } from './input.js';
import { createRenderer } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall is dropped. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);
const debug = params.get('debug') === '1';
const demo = params.get('demo') === '1';

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const input = createInput(canvas);
const api = createRace(seed, 1, { autopilot: demo });
const renderer = createRenderer(canvas, api.race.track, createRandom(seed ^ 0x9e3779b9));

// Letterbox: the 1280x720 canvas keeps its shape on any screen (a phone
// gets dark bars, never a squished race). Pointer mapping reads the rect,
// so touch buttons stay under the finger.
function fitCanvas() {
  const scale = Math.min(window.innerWidth / 1280, window.innerHeight / 720);
  const w = Math.floor(1280 * scale);
  const h = Math.floor(720 * scale);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  canvas.style.left = `${Math.floor((window.innerWidth - w) / 2)}px`;
  canvas.style.top = `${Math.floor((window.innerHeight - h) / 2)}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

// Debug builds expose the race for scripted playtests (?debug=1 only).
if (debug) window.__dustline = api;

function announce(message) {
  status.textContent = message;
}

function runShot(name) {
  const scene = stageShot(name, api);
  let painted = 0;
  function paint() {
    const view = api.getView(input, null);
    view.screen = scene.screen;
    renderer.draw(view);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  let accumulator = 0;
  let last = performance.now();
  let fps = 60;
  let stepMs = 0;
  let drawMs = 0;

  announce('DUSTLINE GP. Arrow keys or WASD to drive, Space for nitro. Press Space or tap to start.');

  function frame(now) {
    requestAnimationFrame(frame);
    const frameDt = Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    fps += ((1 / Math.max(frameDt, 0.001)) - fps) * 0.05;

    const t0 = performance.now();
    accumulator += frameDt;
    let steps = 0;
    while (accumulator >= STEP && steps < 5) {
      api.step(input, STEP);
      accumulator -= STEP;
      steps += 1;
    }
    if (steps === 5) accumulator = 0;
    const t1 = performance.now();
    stepMs = stepMs * 0.9 + (t1 - t0) * 0.1;

    const debugInfo = debug
      ? {
          fps: Math.round(fps),
          stepMs: stepMs.toFixed(2),
          drawMs: drawMs.toFixed(2),
          lap: api.race.cars[api.race.playerIndex].lap,
          sample: api.race.cars[api.race.playerIndex].sample,
          progress: api.race.cars[api.race.playerIndex].progress,
          speed: Math.round(Math.abs(api.race.cars[api.race.playerIndex].speed)),
          slip: Math.round(api.race.cars[api.race.playerIndex].slip),
          drifting: api.race.cars[api.race.playerIndex].drifting,
          aiGaps: api.race.order
            .slice(0, 3)
            .map((e) => `${e.car.name}:${e.gap.toFixed(1)}`)
            .join(' '),
          position: api.race.order.findIndex((e) => e.car === api.race.cars[api.race.playerIndex]) + 1,
          cars: api.race.cars.length,
        }
      : null;
    const view = api.getView(input, debugInfo);
    renderer.draw(view);
    drawMs = drawMs * 0.9 + (performance.now() - t1) * 0.1;
  }

  // Leaving the tab pauses a running game rather than letting rivals race on.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      const apiRace = api.race;
      if (apiRace.screen === 'play') apiRace.screen = 'paused';
    }
  });

  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
