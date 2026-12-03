// DUSTLINE GP v2 — boot and the one loop.
//
// Input is read every frame, the race advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints
// what is there. The game moves between six screens: title, countdown,
// play, paused, results, champ (the championship podium). The canvas is
// a 16:9 letterbox in landscape and a full-width 720x1280 follow-camera
// view in portrait — a phone never squishes the race into a thin strip.
//
// URL params: ?seed=1 ?shot=start|play|end|select ?track=0|1|2
// ?mode=quick|championship|timetrial ?diff=easy|normal|hard ?car=0|1|2
// ?debug=1 ?demo=1 (the player car is AI-driven, for playtests).

import { STEP, VIEW } from './config.js';
import {
  SND_BEEP, SND_FANFARE, SND_LAP, SND_OIL, SND_PICKUP, SND_THUD,
  beginPlay, clearEvents, createRace, drive, getView, menuAdjust, menuConfirm,
  menuMove, nextChampionshipRound, pauseConfirm, pauseMove,
} from './race.js';
import { createRenderer } from './render.js';
import {
  ACTION_CONFIRM, ACTION_DOWN, ACTION_LEFT, ACTION_MUTE, ACTION_PAUSE,
  ACTION_RESTART, ACTION_RIGHT, ACTION_UP, anyTouch, axis, bind, readEdges,
  setPortrait as setInputPortrait,
} from './input.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const renderer = createRenderer(canvas);
const audio = createAudio();

const seed = parseInt(params.get('seed') || '1', 10) || 1;
const race = createRace(
  seed,
  parseInt(params.get('car') || '1', 10) || 0,
  {
    autopilot: params.get('demo') === '1' || params.get('shot') !== null,
    trackIndex: parseInt(params.get('track') || '0', 10) || 0,
    mode: params.get('mode') || 'quick',
    difficulty: params.get('diff') || 'normal',
  },
);
race.debug = params.get('debug') === '1';
race.menu.track = race.trackIndex;
race.menu.mode = ['quick', 'championship', 'timetrial'].indexOf(params.get('mode') || 'quick');
if (race.menu.mode < 0) race.menu.mode = 0;
race.menu.diff = ['easy', 'normal', 'hard'].indexOf(params.get('diff') || 'normal');
if (race.menu.diff < 0) race.menu.diff = 1;

bind(canvas);

// ---- sizing: landscape letterbox, portrait full-width ----
let portrait = false;
function fitCanvas() {
  portrait = window.innerHeight > window.innerWidth;
  race.portrait = portrait;
  setInputPortrait(portrait);
  renderer.resize(portrait);
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (portrait) {
    canvas.style.width = `${w}px`;
    canvas.style.height = `${(w * 1280) / 720}px`;
    canvas.style.left = '0px';
    canvas.style.top = `${Math.max(0, (h - (w * 1280) / 720) / 2)}px`;
  } else {
    const scale = Math.min(w / VIEW.width, h / VIEW.height);
    const cw = Math.floor(VIEW.width * scale);
    const ch = Math.floor(VIEW.height * scale);
    canvas.style.width = `${cw}px`;
    canvas.style.height = `${ch}px`;
    canvas.style.left = `${Math.floor((w - cw) / 2)}px`;
    canvas.style.top = `${Math.floor((h - ch) / 2)}px`;
  }
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

// ---- screen changes (audio follows the screen) ----
let lastScreen = race.screen;
function onScreenChange(screen) {
  if (screen === 'play') {
    audio.setMusic(race.track.theme);
    audio.startEngine();
    audio.startSkid();
    audio.startMusic();
  } else {
    audio.stopEngine();
    audio.stopSkid();
    audio.stopMusic();
  }
  if (screen === 'title') audio.setMusic(race.track.theme);
}

function setScreenFromRace() {
  if (race.screen !== lastScreen) {
    if (lastScreen === 'countdown' && race.screen === 'play') audio.go();
    lastScreen = race.screen;
    onScreenChange(race.screen);
  }
}

// ---- input dispatch, by screen ----
function dispatchEdges(bits) {
  if (bits & ACTION_MUTE) {
    race.muted = !race.muted;
    audio.setMuted(race.muted);
  }
  const screen = race.screen;
  if (screen === 'title') {
    if (bits & ACTION_UP) menuMove(race, -1);
    if (bits & ACTION_DOWN) menuMove(race, 1);
    if (bits & ACTION_LEFT) menuAdjust(race, -1);
    if (bits & ACTION_RIGHT) menuAdjust(race, 1);
    if (bits & ACTION_CONFIRM) menuConfirm(race);
  } else if (screen === 'countdown') {
    if (bits & ACTION_PAUSE) {
      race.screen = 'paused';
      race.pauseMenu.index = 0;
    }
  } else if (screen === 'play') {
    if (bits & ACTION_PAUSE) {
      race.screen = 'paused';
      race.pauseMenu.index = 0;
    }
    if (bits & ACTION_RESTART) beginPlay(race);
  } else if (screen === 'paused') {
    if (bits & ACTION_UP) pauseMove(race, -1);
    if (bits & ACTION_DOWN) pauseMove(race, 1);
    if (bits & ACTION_CONFIRM) pauseConfirm(race);
    if (bits & ACTION_PAUSE) race.screen = 'play';
  } else if (screen === 'results') {
    if (bits & ACTION_CONFIRM) {
      if (race.results && race.results.champ && !race.results.champ.complete) {
        nextChampionshipRound(race);
      } else {
        beginPlay(race);
      }
    }
    if (bits & ACTION_RESTART) {
      race.screen = 'title';
    }
  } else if (screen === 'champ') {
    if (bits & ACTION_CONFIRM) race.screen = 'title';
  }
}

function playSounds(events) {
  if (events & SND_BEEP) audio.beep();
  if (events & SND_THUD) audio.thud();
  if (events & SND_OIL) audio.oil();
  if (events & SND_PICKUP) audio.pickup();
  if (events & SND_LAP) audio.lap();
  if (events & SND_FANFARE) audio.fanfare();
}

// ---- the loop ----
let last = performance.now();
let acc = 0;
let frames = 0;
let fpsTime = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const dtMs = now - last;
  last = now;
  acc += Math.min(100, dtMs) / 1000;
  // Touch: once a finger is used, the touch UI stays visible.
  if (anyTouch()) race.touchVisible = true;
  dispatchEdges(readEdges());
  const stepStart = performance.now();
  let steps = 0;
  while (acc >= STEP && steps < 5) {
    if (race.screen === 'play' || race.screen === 'countdown') {
      drive(race, axis(), STEP);
    }
    acc -= STEP;
    steps += 1;
  }
  if (steps === 5) acc = 0;
  const stepMs = performance.now() - stepStart;
  setScreenFromRace();
  // Engine + skid follow the player while racing.
  if (race.screen === 'play') {
    const player = race.cars[race.playerIndex];
    const speedNorm = Math.min(1, Math.abs(player.speed) / player.topSpeed);
    audio.updateEngine(speedNorm, player.drifting, axis().nitro);
    audio.updateSkid(player.drifting);
  }
  playSounds(getView(race).events);
  clearEvents(race);
  const view = getView(race);
  const drawStart = performance.now();
  renderer.draw(view);
  const drawMs = performance.now() - drawStart;
  race.stepMs = race.stepMs * 0.9 + stepMs * 0.1;
  race.drawMs = race.drawMs * 0.9 + drawMs * 0.1;
  frames += 1;
  if (now - fpsTime >= 1000) {
    race.fps = Math.round((frames * 1000) / (now - fpsTime));
    frames = 0;
    fpsTime = now;
  }
  if (statusEl) {
    const player = race.cars[race.playerIndex];
    const pos = view.order.findIndex((e) => e.car === player) + 1;
    statusEl.textContent = `DUSTLINE GP: ${race.track.name}, lap ${Math.min(player.lap, race.laps)} of ${race.laps}, position ${pos} of ${race.cars.length}.`;
  }
}

// Auto-pause when the tab hides.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && race.screen === 'play') {
    race.screen = 'paused';
    race.pauseMenu.index = 0;
  }
});

// ---- shots ----
const shot = params.get('shot');
if (shot) {
  stageShot(shot, race);
  // Paint twice (the second pass settles the static layers), then signal.
  renderer.draw(getView(race));
  renderer.draw(getView(race));
  window.__shotReady = true;
} else {
  requestAnimationFrame(frame);
}

window.__dustline = { race, getView, renderer, audio, version: 2 };
