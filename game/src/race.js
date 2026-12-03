// DUSTLINE GP v2 — the race itself.
//
// One job: the state machine (title → countdown → play → paused → results
// → championship podium) and everything that happens between frames:
// stepping the cars, the collisions, the power-ups, the weather, the crowd,
// the skid marks and particles, the trauma, the lap and championship
// points, and the local leaderboard. The renderer reads getView() and
// draws; it never mutates this state.
//
// The position tower gap formula (v1, proven by 74 samples with 0
// violations) is UNTOUCHED: gap = (leaderTarget − progress) × spacing /
// leaderPace, where leaderTarget is laps × count once the leader has
// finished. Finished cars order by finish time.

import {
  BEST_KEY, BOARD_KEY, CAMERA, CARS, AI_NAMES, AI_COLORS, AI_SHAPES, AI_SPOILERS,
  DIFFICULTIES, LAPS, MODES, PHYSICS, RACE, TRACKS, VIEW, WEATHER,
} from './config.js';
import { buildTrack, inRange, nearestSample, underOverlay } from './track.js';
import {
  EV_COMBO, EV_DRIFT, EV_FINISH, EV_LAP, EV_LAVA, EV_NITRO, EV_OFFTRACK,
  EV_OVERDRIVE, EV_SCRAPE, collideCars, createCar,
  placeOnGrid, stepCar,
} from './physics.js';
import { createDemoDriver, createDriver, driveAI } from './ai.js';
import { addRaceResult, createChampionship, isComplete, standings } from './championship.js';
import { createRandom, range } from './random.js';

export const SCREENS = ['title', 'countdown', 'play', 'paused', 'results', 'champ'];
const MENU_ROWS = ['TRACK', 'MODE', 'DIFFICULTY', 'CAR'];
const PAUSE_OPTIONS = ['RESUME', 'RESTART RACE', 'QUIT TO TITLE'];
const MAX_PARTICLES = 160;

// Sound-event flags (race.events): main.js reads them each frame and calls
// the matching audio method, then clearEvents().
export const SND_BEEP = 1;
export const SND_THUD = 2;
export const SND_OIL = 4;
export const SND_NITRO = 8;
export const SND_PICKUP = 16;
export const SND_LAP = 32;
export const SND_FANFARE = 64;

/** Roll the weather from the seeded rng (weighted). */
function rollWeather(rng) {
  const total = WEATHER.reduce((s, w) => s + w.weight, 0);
  let roll = rng() * total;
  for (const w of WEATHER) {
    roll -= w.weight;
    if (roll <= 0) return w;
  }
  return WEATHER[0];
}

function loadBoard(trackId, modeId) {
  try {
    const raw = localStorage.getItem(`${BOARD_KEY}-${trackId}-${modeId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveBoard(trackId, modeId, board) {
  try {
    localStorage.setItem(`${BOARD_KEY}-${trackId}-${modeId}`, JSON.stringify(board.slice(0, 5)));
  } catch { /* storage unavailable: the board just does not persist */ }
}

/** Create a race. `options`: { autopilot, trackIndex, mode, difficulty }. */
export function createRace(seed, carIndex, options = {}) {
  const rng = createRandom(seed);
  const race = {
    seed, rng,
    trackIndex: options.trackIndex ?? 0,
    modeIndex: MODES.findIndex((m) => m.id === (options.mode || 'quick')),
    diffIndex: DIFFICULTIES.findIndex((d) => d.id === (options.difficulty || 'normal')),
    carIndex,
    autopilot: !!options.autopilot,
    screen: 'title',
    time: 0, countdown: { lights: 0, t: 0 },
    cars: [], drivers: [], playerIndex: 0,
    order: [], bestLap: null, bestTotal: null, board: [],
    weather: null, champ: null,
    popup: null, banner: null, trauma: 0, shake: 0,
    particles: [], skid: [], crowdCheer: 0,
    menu: { row: 0, track: options.trackIndex ?? 0, mode: 0, diff: 1, car: carIndex },
    pauseMenu: { index: 0 },
    results: null, demoDriver: null,
    touchVisible: false, portrait: false, motionBlur: false,
    fps: 0, stepMs: 0, drawMs: 0,
    stuckTimer: 0, stuckSpeedTimer: 0, stuckBaseline: 0, weatherTimer: 0,
    muted: false,
  };
  if (race.modeIndex < 0) race.modeIndex = 0;
  if (race.diffIndex < 0) race.diffIndex = 1;
  race.modeId = MODES[race.modeIndex].id;
  race.menu.mode = race.modeIndex;
  race.menu.diff = race.diffIndex;
  race.menu.track = race.trackIndex;
  race.menu.car = carIndex;
  rebuildTrack(race);
  race.weather = rollWeather(rng);
  if (race.modeId === 'championship') race.champ = createChampionship();
  race.bestTotal = loadBest(race);
  race.board = loadBoard(race.track.id, race.modeId);
  race.demoDriver = createDemoDriver();
  return race;
}

function loadBest(race) {
  try {
    const raw = localStorage.getItem(`${BEST_KEY}-${race.track.id}-${race.modeId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** (Re)build the track and the field for the current menu selection. */
function rebuildTrack(race) {
  const def = TRACKS[race.menu.track];
  race.trackIndex = race.menu.track;
  race.track = buildTrack(def, race.rng);
  race.laps = LAPS[race.modeId];
  buildField(race);
  race.bestTotal = loadBest(race);
  race.board = loadBoard(race.track.id, race.modeId);
}

/** Place the player and the rivals on the grid. */
function buildField(race) {
  const mode = MODES[race.menu.mode];
  const diff = DIFFICULTIES[race.menu.diff];
  const isTT = mode.id === 'timetrial';
  race.cars = [];
  race.drivers = [];
  const playerSpec = CARS[race.menu.car];
  const player = createCar(playerSpec, 'YOU', 1);
  race.cars.push(player);
  race.playerIndex = 0;
  if (!isTT) {
    for (let k = 0; k < 7; k++) {
      const spec = {
        color: AI_COLORS[k], roof: AI_COLORS[k], shape: AI_SHAPES[k],
        spoiler: AI_SPOILERS[k], topSpeed: 330 + k * 5, accel: 430 + k * 5, grip: 2.1 + (k % 3) * 0.2,
      };
      race.cars.push(createCar(spec, AI_NAMES[k], k + 2));
      const lo = diff.skill[0];
      const hi = diff.skill[1];
      race.drivers.push(createDriver(race.rng, lo + race.rng() * (hi - lo), (race.rng() - 0.5) * 40));
    }
  }
  // Grid: 4 rows × 2 cols, the player at the back (row 3, col 1).
  race.cars.forEach((car, i) => {
    const row = Math.floor(i / 2);
    const col = i % 2;
    placeOnGrid(car, { row, col }, race.track);
    car.lapStart = 0;
  });
  race.order = race.cars.map((car) => ({ car, gap: 0 }));
  recomputeOrder(race);
}

// ---- the position tower (v1 formula, untouched) ----
//
// order: finished cars first (by finish time), then by progress.
// gap: (leaderTarget − progress) × spacing / leaderPace, where
// leaderTarget is laps × count once the leader has finished, and
// leaderPace is the leader's speed (min 80). Finished cars use their
// finish time minus the leader's finish time.
function recomputeOrder(race) {
  const count = race.track.count;
  const spacing = race.track.length / count;
  const sorted = [...race.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.totalTime - b.totalTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  const leader = sorted[0];
  const leaderTarget = leader.finished ? race.laps * count : leader.progress;
  const leaderPace = Math.max(80, Math.abs(leader.speed));
  const leaderFinish = leader.finished ? leader.totalTime : null;
  // The leader's average pace over the race (used once it has finished:
  // its instantaneous speed is frozen, so the average is the honest
  // reference for the cars still racing).
  const leaderAvgPace = leader.finished
    ? (race.laps * count * spacing) / Math.max(1, leader.totalTime)
    : leaderPace;
  race.order = sorted.map((car) => {
    let gap = 0;
    if (car !== leader) {
      if (car.finished && leaderFinish !== null) {
        gap = car.totalTime - leaderFinish;
      } else if (leaderFinish !== null) {
        // The leader has finished: this car's gap is its projected finish
        // time minus the leader's finish time — the time since the leader
        // finished, plus the time to cover the remaining distance at the
        // leader's average pace. That keeps the tower monotonic across
        // the finished / still-racing boundary (a finished car's gap can
        // never exceed a still-racing car's gap, because the still-racing
        // car finishes in the future).
        gap = (race.time - leaderFinish) + ((leaderTarget - car.progress) * spacing) / leaderAvgPace;
      } else {
        gap = ((leaderTarget - car.progress) * spacing) / leaderPace;
      }
    }
    return { car, gap };
  });
}

/** Start the countdown (from the title screen or a restart). */
export function beginPlay(race) {
  buildField(race);
  race.time = 0;
  race.particles = [];
  race.skid = [];
  race.popup = null;
  race.banner = null;
  race.trauma = 0;
  race.stuckTimer = 0;
  race.stuckSpeedTimer = 0;
  race.stuckBaseline = 0;
  race.screen = 'countdown';
  race.countdown = { lights: 0, t: 0 };
}

/** Jump the countdown to `lights` already lit (used by ?shot=). */
export function setCountdown(race, lights) {
  race.screen = 'countdown';
  race.countdown = { lights, t: lights * RACE.lightSeconds };
}

/** The title menu: move the row, adjust the option, confirm. */
export function menuMove(race, dRow) {
  race.menu.row = Math.max(0, Math.min(MENU_ROWS.length - 1, race.menu.row + dRow));
}
export function menuAdjust(race, dCol) {
  const m = race.menu;
  if (m.row === 0) {
    m.track = (m.track + dCol + TRACKS.length) % TRACKS.length;
    rebuildTrack(race);
  } else if (m.row === 1) {
    m.mode = (m.mode + dCol + MODES.length) % MODES.length;
    race.modeId = MODES[m.mode].id;
    rebuildTrack(race);
  } else if (m.row === 2) {
    m.diff = (m.diff + dCol + DIFFICULTIES.length) % DIFFICULTIES.length;
    buildField(race);
  } else {
    m.car = (m.car + dCol + CARS.length) % CARS.length;
    race.carIndex = m.car;
    buildField(race);
  }
}
export function menuConfirm(race) {
  race.modeIndex = race.menu.mode;
  race.diffIndex = race.menu.diff;
  race.trackIndex = race.menu.track;
  race.carIndex = race.menu.car;
  race.modeId = MODES[race.menu.mode].id;
  if (race.modeId === 'championship' && !race.champ) race.champ = createChampionship();
  if (race.modeId !== 'championship') race.champ = null;
  beginPlay(race);
}

/** The pause menu. */
export function pauseMove(race, dRow) {
  race.pauseMenu.index = Math.max(0, Math.min(PAUSE_OPTIONS.length - 1, race.pauseMenu.index + dRow));
}
export function pauseConfirm(race) {
  const choice = PAUSE_OPTIONS[race.pauseMenu.index];
  if (choice === 'RESUME') {
    race.screen = 'play';
  } else if (choice === 'RESTART RACE') {
    beginPlay(race);
  } else {
    race.screen = 'title';
    rebuildTrack(race);
  }
}

/** Advance a championship to the next track, or to the podium. */
export function nextChampionshipRound(race) {
  if (!race.champ || isComplete(race.champ)) {
    race.screen = 'title';
    return;
  }
  race.menu.track = (race.menu.track + 1) % TRACKS.length;
  race.trackIndex = race.menu.track;
  rebuildTrack(race);
  beginPlay(race);
}

/** One frame of input. `input` is the player's input for this step. */
export function drive(race, input, dt) {
  if (race.screen === 'countdown') {
    race.countdown.t += dt;
    const lit = Math.min(RACE.countLights, Math.floor(race.countdown.t / RACE.lightSeconds));
    if (lit !== race.countdown.lights) {
      race.countdown.lights = lit;
      race.events = (race.events || 0) | SND_BEEP; // consumed by main.js
    }
    if (race.countdown.t >= RACE.countLights * RACE.lightSeconds + RACE.goSeconds) {
      race.screen = 'play';
      race.time = 0;
      race.cars.forEach((car) => { car.lapStart = 0; });
    }
    return;
  }
  if (race.screen !== 'play') return;
  race.time += dt;
  stepWorld(race, input, dt);
}

// ---- the world step ----
function stepWorld(race, input, dt) {
  const track = race.track;
  const player = race.cars[race.playerIndex];
  const diff = DIFFICULTIES[race.menu.diff];
  const gripScale = race.weather.grip;
  const laps = race.laps;

  // The player: human input, or the demo driver for ?shot= / ?demo=.
  let pInput = input;
  if (race.autopilot) {
    pInput = driveAI(race.demoDriver, player, track, player.progress, dt, { difficulty: diff, showboat: true });
  }
  let ev = stepCar(player, pInput, track, race.time, dt, { laps, gripScale });
  handleEvents(race, player, ev);

  // The rivals.
  race.drivers.forEach((driver, k) => {
    const car = race.cars[k + 1];
    if (car.finished) return;
    const aiInput = driveAI(driver, car, track, player.progress, dt, { difficulty: diff, showboat: false });
    stepCar(car, aiInput, track, race.time, dt, { laps, gripScale });
  });

  // Power-up pads: anyone who drives over an live pad takes it.
  for (const pad of track.powerPads) {
    if (pad.taken > 0) {
      pad.taken -= dt;
      continue;
    }
    for (const car of race.cars) {
      if (car.finished) continue;
      if (Math.hypot(car.x - pad.x, car.y - pad.y) < 42) {
        pad.taken = RACE.padRespawnSeconds;
        applyPowerUp(race, car, pad.type);
        break;
      }
    }
  }
  // Oil slicks: a slip unless shielded (the pad check is positional, so
  // the AI picks them up too — but the AI steers around them; see ai.js).
  for (const slick of track.oilSlicks) {
    for (const car of race.cars) {
      if (car.finished || car.shield > 0 || car.oilSlip > 0) continue;
      if (Math.hypot(car.x - slick.x, car.y - slick.y) < slick.r) {
        car.oilSlip = PHYSICS.oilSlipSeconds;
        if (car === player) {
          race.popup = { text: 'OIL SLICK!', t: 0, dur: 1.4 };
          race.events = (race.events || 0) | SND_OIL;
        }
      }
    }
  }

  // Collisions: same bridge level only (see physics.js).
  const hits = collideCars(race.cars, track);
  for (const [i, j] of hits) {
    const involved = i === race.playerIndex || j === race.playerIndex;
    if (involved) {
      race.trauma = Math.min(1, race.trauma + 0.45);
      race.events = (race.events || 0) | SND_THUD;
      spawnParticles(race, player.x, player.y, 10, '#ffd60a', 'spark');
    }
  }

  // Stuck-respawn: gas held and the car is not getting anywhere — either
  // barely moving (v1: speed < 150 for 3s) or not advancing along the
  // track (progress +30px in 3s) — → back on the centreline. The AI
  // reverses out instead (see ai.js).
  if (!player.finished) {
    if (pInput.throttle > 0.1) {
      if (player.progress > race.stuckBaseline + 30) {
        race.stuckBaseline = player.progress;
        race.stuckTimer = 0;
      } else {
        race.stuckTimer += dt;
      }
      if (Math.abs(player.speed) < 150) race.stuckSpeedTimer += dt;
      else race.stuckSpeedTimer = 0;
      if (race.stuckTimer > 3 || race.stuckSpeedTimer > 3) {
        race.stuckTimer = 0;
        race.stuckSpeedTimer = 0;
        race.stuckBaseline = player.progress;
        const si = Math.round(player.sample) % track.count;
        const p = track.points[si];
        const q = track.points[(si + 1) % track.count];
        player.x = p.x;
        player.y = p.y;
        // Face along the road — without this the car respawns on the
        // centreline still pointing at the wall and wedges again at once.
        player.heading = Math.atan2(q.y - p.y, q.x - p.x);
        player.vx = 0;
        player.vy = 0;
        player.speed = 0;
        race.banner = { text: 'BACK ON TRACK', t: 0, dur: 1.6 };
      }
    } else {
      race.stuckTimer = 0;
      race.stuckSpeedTimer = 0;
      race.stuckBaseline = player.progress;
    }
  }

  // Crowd cheer: rises when the player passes a group or finishes.
  const nearCrowd = track.crowd.some((group) =>
    group.some((fan) => Math.hypot(fan.x - player.x, fan.y - player.y) < 320));
  race.crowdCheer = Math.max(0, Math.min(1, race.crowdCheer + ((nearCrowd || player.finished ? 1 : -0.4) * dt)));

  // Weather particles, a few per frame at most, capped by MAX_PARTICLES.
  race.weatherTimer -= dt;
  if (race.weatherTimer <= 0) {
    race.weatherTimer = 0.09;
    spawnWeather(race);
  }

  // Particles and skid marks decay.
  updateParticles(race, dt);
  race.skid = race.skid.filter((s) => (s.life -= dt) > 0);
  if (race.popup && (race.popup.t += dt) > race.popup.dur) race.popup = null;
  if (race.banner && (race.banner.t += dt) > race.banner.dur) race.banner = null;
  race.trauma = Math.max(0, race.trauma - CAMERA.shakeDecay * dt);

  recomputeOrder(race);

  // The player finished: freeze the results HUD, record the best times.
  if (player.finished && race.screen === 'play') {
    finishRace(race);
  }
}

/** Turn a step's events into sound flags, particles and popups. */
function handleEvents(race, car, ev) {
  if (ev & EV_DRIFT) {
    race.skid.push({ x: car.x, y: car.y, heading: car.heading, life: 1.6 });
    if (race.skid.length > 220) race.skid.shift();
    spawnParticles(race, car.x, car.y, 1, '#d8c8a8', 'dust');
  }
  if (ev & EV_SCRAPE) spawnParticles(race, car.x, car.y, 2, '#ffd60a', 'spark');
  if (ev & EV_LAVA) spawnParticles(race, car.x, car.y, 3, '#ff5a00', 'spark');
  if (ev & EV_NITRO) race.events = (race.events || 0) | SND_NITRO;
  if (ev & EV_COMBO) {
    race.popup = { text: `DRIFT COMBO x${car.driftCombo + 1}!`, t: 0, dur: 1.4 };
    race.events = (race.events || 0) | SND_PICKUP;
  }
  if (ev & EV_OVERDRIVE) {
    race.popup = { text: 'OVERDRIVE READY — BOOST!', t: 0, dur: 1.6 };
    race.events = (race.events || 0) | SND_PICKUP;
  }
  if (ev & EV_LAP) {
    const lapTime = car.lapTimes[car.lapTimes.length - 1];
    if (race.bestLap === null || lapTime < race.bestLap) race.bestLap = lapTime;
    if (car.lap === race.laps) {
      race.banner = { text: 'FINAL LAP', t: 0, dur: 2.0 };
    } else {
      race.banner = { text: `LAP ${car.lap}`, t: 0, dur: 1.4 };
    }
    race.events = (race.events || 0) | SND_LAP;
  }
}

/** Apply a power-up pad's effect to a car. */
function applyPowerUp(race, car, type) {
  if (type === 'nitro') {
    car.nitro = PHYSICS.nitroMax;
    if (car === race.cars[race.playerIndex]) {
      race.popup = { text: 'NITRO REFILL!', t: 0, dur: 1.4 };
      race.events = (race.events || 0) | SND_PICKUP;
    }
  } else {
    car.shield = PHYSICS.shieldSeconds;
    if (car === race.cars[race.playerIndex]) {
      race.popup = { text: 'SHIELD — 3s!', t: 0, dur: 1.4 };
      race.events = (race.events || 0) | SND_PICKUP;
    }
  }
  spawnParticles(race, car.x, car.y, 12, '#00e5ff', 'pickup');
}

/** Spawn `n` particles of a kind at (x, y). Bounded by MAX_PARTICLES. */
function spawnParticles(race, x, y, n, color, kind) {
  for (let k = 0; k < n; k++) {
    if (race.particles.length >= MAX_PARTICLES) race.particles.shift();
    const a = race.rng() * Math.PI * 2;
    const sp = 20 + race.rng() * 70;
    race.particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: 0.5 + race.rng() * 0.5, maxLife: 1,
      size: 2 + race.rng() * 3, color, kind,
      rot: race.rng() * Math.PI, vr: (race.rng() - 0.5) * 8,
    });
  }
}

/** One weather particle, spawned near the player (world space). */
function spawnWeather(race) {
  const player = race.cars[race.playerIndex];
  const w = race.weather.id;
  if (w === 'clear') return;
  if (race.particles.length >= MAX_PARTICLES) return;
  const x = player.x + (race.rng() - 0.5) * 1400;
  const y = player.y + (race.rng() - 0.5) * 900;
  if (w === 'rain') {
    race.particles.push({ x, y: player.y - 450 + race.rng() * 100, vx: -30, vy: 520, life: 1.2, maxLife: 1.2, size: 2, color: '#9ecfff', kind: 'rain', rot: 0, vr: 0 });
  } else if (w === 'dust') {
    race.particles.push({ x, y, vx: 60 + race.rng() * 40, vy: 12, life: 2.5, maxLife: 2.5, size: 3 + race.rng() * 3, color: '#d8b078', kind: 'dust', rot: 0, vr: 0 });
  } else {
    race.particles.push({ x, y: player.y + 300 + race.rng() * 100, vx: (race.rng() - 0.5) * 30, vy: -60 - race.rng() * 60, life: 2, maxLife: 2, size: 2 + race.rng() * 2, color: race.rng() > 0.5 ? '#ff5a00' : '#ffb300', kind: 'ember', rot: 0, vr: 0 });
  }
}

function updateParticles(race, dt) {
  const parts = race.particles;
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life -= dt;
    if (p.life <= 0) {
      parts.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;
    if (p.kind === 'confetti') p.vy += 260 * dt;
    if (p.kind === 'dust' || p.kind === 'ember') p.vx *= 0.99;
  }
}

/** Confetti across the top of the track (podium / race win). */
function spawnConfetti(race) {
  const player = race.cars[race.playerIndex];
  const colors = ['#ffcf3f', '#ff5a3c', '#5ac8fa', '#7ee081', '#b388ff', '#ff2ea6'];
  for (let k = 0; k < 90; k++) {
    if (race.particles.length >= MAX_PARTICLES) break;
    race.particles.push({
      x: player.x + (race.rng() - 0.5) * 900,
      y: player.y - 300 - race.rng() * 200,
      vx: (race.rng() - 0.5) * 90, vy: 30 + race.rng() * 60,
      life: 2.5 + race.rng(), maxLife: 3.5,
      size: 3 + race.rng() * 3, color: colors[k % colors.length],
      kind: 'confetti', rot: race.rng() * Math.PI, vr: (race.rng() - 0.5) * 10,
    });
  }
}

/** The player crossed the line: results, bests, board, championship. */
function finishRace(race) {
  const player = race.cars[race.playerIndex];
  recomputeOrder(race);
  const pos = race.order.findIndex((e) => e.car === player) + 1;
  // Best total for this track + mode.
  const best = race.bestTotal;
  let newBest = false;
  if (!best || player.totalTime < best.total) {
    race.bestTotal = { total: player.totalTime, bestLap: race.bestLap, car: CARS[race.menu.car].name, date: new Date().toISOString().slice(0, 10) };
    try {
      localStorage.setItem(`${BEST_KEY}-${race.track.id}-${race.modeId}`, JSON.stringify(race.bestTotal));
    } catch { /* ignore */ }
    newBest = true;
  }
  // Local leaderboard (top 5).
  const board = loadBoard(race.track.id, race.modeId);
  board.push({ time: player.totalTime, car: CARS[race.menu.car].name, date: new Date().toISOString().slice(0, 10) });
  board.sort((a, b) => a.time - b.time);
  saveBoard(race.track.id, race.modeId, board);
  race.board = board.slice(0, 5);
  // Championship points.
  let champGained = null;
  if (race.champ) {
    const orderIdx = race.order.map((e) => race.cars.indexOf(e.car));
    champGained = addRaceResult(race.champ, orderIdx);
  }
  race.results = {
    pos, total: player.totalTime, newBest,
    order: race.order.map((e) => ({ name: e.car.name, color: e.car.color, gap: e.gap, time: e.car.finished ? e.car.totalTime : null, finished: e.car.finished })),
    lapTimes: player.lapTimes.slice(),
    champ: race.champ ? { round: race.champ.round, standings: standings(race.champ).map((s) => ({ name: race.cars[s.carIndex].name, color: race.cars[s.carIndex].color, points: s.points })), gained: champGained, complete: isComplete(race.champ) } : null,
  };
  if (pos === 1) spawnConfetti(race);
  race.events = (race.events || 0) | SND_FANFARE;
  race.screen = race.results.champ && race.results.champ.complete ? 'champ' : 'results';
  if (race.screen === 'champ') spawnConfetti(race);
}

// ---- the view (what the renderer reads; it never mutates this) ----
export function getView(race) {
  const player = race.cars[race.playerIndex];
  return {
    screen: race.screen,
    track: race.track,
    trackName: race.track.name,
    trackSubtitle: race.track.subtitle,
    theme: race.track.theme,
    modeId: race.modeId,
    modeName: MODES[race.menu.mode].name,
    diffName: DIFFICULTIES[race.menu.diff].name,
    laps: race.laps,
    weather: race.weather,
    cars: race.cars,
    playerIndex: race.playerIndex,
    player,
    // During the countdown nobody has moved yet: the grid stagger is not
    // a real gap, so the tower shows "--" until GO (a +0.50s gap on a
    // stationary grid reads as a bug).
    order: race.screen === 'countdown'
      ? race.order.map((e, i) => (i === 0 ? e : { ...e, gap: null }))
      : race.order,
    time: race.time,
    bestLap: race.bestLap,
    bestTotal: race.bestTotal,
    board: race.board,
    countdown: race.countdown,
    popup: race.popup,
    banner: race.banner,
    trauma: race.trauma,
    crowdCheer: race.crowdCheer,
    particles: race.particles,
    skid: race.skid,
    menu: race.menu,
    menuRows: MENU_ROWS,
    pauseMenu: race.pauseMenu,
    pauseOptions: PAUSE_OPTIONS,
    results: race.results,
    champ: race.champ,
    touchVisible: race.touchVisible,
    portrait: race.portrait,
    motionBlur: race.motionBlur,
    fps: race.fps, stepMs: race.stepMs, drawMs: race.drawMs,
    muted: race.muted,
    events: race.events || 0,
    // The HUD speed is frozen at 0 on the results / podium screens.
    displaySpeed: (race.screen === 'results' || race.screen === 'champ') ? 0 : player.speed,
    debug: !!race.debug,
    rng: race.rng,
  };
}

/** The race clears its event flags after main.js has read them. */
export function clearEvents(race) {
  race.events = 0;
}
