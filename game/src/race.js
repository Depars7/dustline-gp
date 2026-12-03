// DUSTLINE GP — the race itself.
//
// One job: the state machine (title → countdown → play → paused →
// results) and everything that happens between frames: stepping the cars,
// the collisions, the skid marks and particles, the trauma, the lap and
// position bookkeeping, the banners, and the best times. The renderer
// only paints what this module hands it.

import { AI_COLORS, BEST_KEY, CARS, LAPS, PHYSICS, RACE, STEP, TRACK } from './config.js';
import { createRandom, range } from './random.js';
import { buildTrack } from './track.js';
import {
  EV_DRIFT,
  EV_FINISH,
  EV_LAP,
  EV_OFFTRACK,
  EV_SCRAPE,
  collideCars,
  createCar,
  placeOnGrid,
  stepCar,
} from './physics.js';
import { createDriver, driveAI } from './ai.js';
import { createAudio } from './audio.js';
import {
  ACTION_CONFIRM,
  ACTION_LEFT,
  ACTION_MUTE,
  ACTION_PAUSE,
  ACTION_RESTART,
  ACTION_RIGHT,
} from './input.js';
import {
  SCREEN_COUNTDOWN,
  SCREEN_PAUSED,
  SCREEN_PLAY,
  SCREEN_RESULTS,
  SCREEN_TITLE,
} from './render.js';

const AI_NAMES = ['VEX', 'NOVA', 'ASH', 'RUE', 'KAI', 'MIRA', 'JUNO'];
const MAX_SKIDS = 420;
const MAX_PARTICLES = 220;

function readBest(key) {
  try {
    const v = Number.parseFloat(window.localStorage.getItem(key) ?? '');
    return Number.isFinite(v) ? v : Infinity;
  } catch {
    return Infinity;
  }
}

function saveBest(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Storage can be off: the best time then lasts this visit only.
  }
}

export function createRace(seed, carIndex = 1, options = {}) {
  const rng = createRandom(seed);
  const track = buildTrack(rng);
  const audio = createAudio();
  const race = {
    track,
    rng,
    audio,
    seed,
    carIndex,
    // Demo mode (?demo=1): an AI drives the player's car — an attract
    // mode for the title screen's backdrop, and the scripted playtest.
    autopilot: options.autopilot === true,
    playerDriver: null,
    screen: SCREEN_TITLE,
    cars: [],
    drivers: [],
    playerIndex: 0,
    time: 0, // race clock: seconds since GO
    countT: 0, // countdown timer
    lights: 0,
    goShown: false,
    skidMarks: [],
    particles: [],
    trauma: 0,
    banner: null,
    popup: null,
    lastPosition: 8,
    stuckTime: 0,
    results: null,
    bestTotal: readBest(BEST_KEY),
    muted: false,
    order: [],
    debug: null,
  };

  function buildField() {
    race.cars = [];
    race.drivers = [];
    const playerDef = CARS[race.carIndex];
    const player = createCar(playerDef, playerDef.color, playerDef.shape, true);
    player.name = 'YOU';
    player.number = 1;
    race.cars.push(player);
    race.playerIndex = 0;
    // Seven rivals: the three shapes cycle, colours stay distinct.
    for (let i = 0; i < 7; i += 1) {
      const def = CARS[i % CARS.length];
      const color = AI_COLORS[i];
      const ai = createCar(def, color, def.shape, false);
      ai.name = AI_NAMES[i];
      ai.number = i + 2;
      race.cars.push(ai);
      race.drivers.push(createDriver(rng, 0.84 + rng() * 0.14, (rng() * 2 - 1) * 32));
    }
    // Grid: the player starts at the back (row 3, col 1) — a comeback race.
    const slots = [];
    for (let row = 0; row < RACE.gridRows; row += 1) {
      for (let col = 0; col < RACE.gridCols; col += 1) slots.push({ row, col });
    }
    // Front rows first, so the player (last slot) sits at the back.
    race.cars.forEach((car, i) => {
      const slot = slots[i === 0 ? slots.length - 1 : i - 1];
      placeOnGrid(car, track, slot.row, slot.col);
      car.lapStart = 0;
    });
    race.playerDriver = race.autopilot ? createDriver(rng, 0.95, 0) : null;
    // Progress before the first step, so the grid order is real (the
    // player starts at the back) instead of insertion order.
    race.cars.forEach((car) => {
      const rel = (car.sample - track.startIdx + track.count) % track.count;
      car.progress = rel > track.count - 40 ? rel - track.count : rel;
    });
    race.lastPosition = 8;
    race.stuckTime = 0;
    race.skidMarks = [];
    race.particles = [];
    race.trauma = 0;
    race.banner = null;
    race.popup = null;
    race.results = null;
    race.time = 0;
    recomputeOrder();
  }

  function recomputeOrder() {
    const spacing = track.length / track.count;
    const sorted = [...race.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    const leader = sorted[0];
    // A gap in seconds is measured at the leader's pace: dividing by the
    // chaser's own speed makes a slow car look further behind than it is
    // (a car crawling off-track at 129 px/s showed +23 s from P6).
    // Once the leader has finished, the target is the finish line itself
    // — otherwise a finished car's time gap and an unfinished car's
    // distance gap would mix units and read out of order at the line.
    const leaderPace = Math.max(80, Math.abs(leader.speed));
    const leaderTarget = leader.finished ? LAPS * track.count : leader.progress;
    race.order = sorted.map((car) => {
      let gap = 0;
      if (car !== leader) {
        if (car.finished && leader.finished) gap = car.finishTime - leader.finishTime;
        else gap = ((leaderTarget - car.progress) * spacing) / leaderPace;
      }
      return { car, gap: Math.max(0, gap) };
    });
    return race.order;
  }

  function showBanner(text) {
    race.banner = { text, at: performance.now() / 1000 };
  }

  function showPopup(text) {
    race.popup = { text, at: performance.now() / 1000 };
  }

  function addSkid(car) {
    if (race.skidMarks.length >= MAX_SKIDS) race.skidMarks.shift();
    const fx = Math.cos(car.heading);
    const fy = Math.sin(car.heading);
    const nx = -fy;
    const ny = fx;
    for (const side of [-1, 1]) {
      race.skidMarks.push({
        x: car.x - fx * 14 + nx * side * 8,
        y: car.y - fy * 14 + ny * side * 8,
        angle: car.heading,
        alpha: 1,
        level: track.points[car.sample].level,
      });
    }
  }

  function addParticle(kind, x, y, vx, vy, life, size, level) {
    if (race.particles.length >= MAX_PARTICLES) race.particles.shift();
    race.particles.push({ kind, x, y, vx, vy, life, maxLife: life, size, level });
  }

  function burst(car, events) {
    if (events & EV_DRIFT) {
      addSkid(car);
      addParticle('smoke', car.x, car.y, (rng() - 0.5) * 30, (rng() - 0.5) * 30, 0.7, 9, track.points[car.sample].level);
    }
    if (events & EV_SCRAPE) {
      for (let i = 0; i < 3; i += 1) {
        addParticle('spark', car.x, car.y, (rng() - 0.5) * 260, (rng() - 0.5) * 260, 0.25, 3, track.points[car.sample].level);
      }
    }
    if (events & EV_OFFTRACK) {
      addParticle('dust', car.x, car.y, (rng() - 0.5) * 40, (rng() - 0.5) * 40, 0.9, 11, track.points[car.sample].level);
    }
  }

  function finishRace(player) {
    const total = player.totalTime;
    const newBest = total < race.bestTotal;
    if (newBest) {
      race.bestTotal = total;
      saveBest(BEST_KEY, total);
    }
    const orderLine = race.order.map((e, i) => `${i + 1}. ${e.car === player ? 'YOU' : e.car.name}`).join('  ');
    race.results = {
      position: race.order.findIndex((e) => e.car === player) + 1,
      totalTime: total,
      bestLap: player.bestLap,
      driftScore: player.driftScore,
      bestTotal: race.bestTotal,
      newBest,
      orderLine,
    };
    race.screen = SCREEN_RESULTS;
    audio.fanfare();
    audio.stopEngine();
  }

  function startCountdown() {
    buildField();
    race.screen = SCREEN_COUNTDOWN;
    race.countT = 0;
    race.lights = 0;
    race.goShown = false;
    audio.init();
  }

  function toTitle() {
    buildField();
    race.screen = SCREEN_TITLE;
    audio.stopEngine();
  }

  buildField();

  // --- the step ------------------------------------------------------------

  function step(input, dt) {
    const actions = input.takeActions();
    const player = race.cars[race.playerIndex];

    if (actions & ACTION_MUTE) {
      race.muted = !race.muted;
      audio.setMuted(race.muted);
    }

    if (race.screen === SCREEN_TITLE) {
      if (actions & ACTION_LEFT) race.carIndex = (race.carIndex + CARS.length - 1) % CARS.length;
      if (actions & ACTION_RIGHT) race.carIndex = (race.carIndex + 1) % CARS.length;
      const currentIdx = CARS.findIndex((c) => c.id === race.cars[race.playerIndex].def.id);
      if (currentIdx !== race.carIndex) buildField();
      if (actions & ACTION_CONFIRM) {
        audio.init();
        startCountdown();
      }
      return;
    }

    if (race.screen === SCREEN_COUNTDOWN) {
      race.countT += dt;
      const wantLights = Math.min(3, Math.floor(race.countT / RACE.lightSeconds) + 1);
      if (wantLights > race.lights) {
        race.lights = wantLights;
        audio.beep(660, 0.14, 'sine', 0.2);
      }
      if (race.countT >= RACE.countLights * RACE.lightSeconds) {
        if (!race.goShown) {
          race.goShown = true;
          audio.beep(990, 0.3, 'sine', 0.26);
          race.cars.forEach((car) => {
            car.lapStart = 0;
          });
        }
        if (race.countT >= RACE.countLights * RACE.lightSeconds + RACE.goSeconds) {
          race.screen = SCREEN_PLAY;
        }
      }
      if (actions & ACTION_RESTART) startCountdown();
      return;
    }

    if (race.screen === SCREEN_PAUSED) {
      if (actions & (ACTION_PAUSE | ACTION_CONFIRM)) race.screen = SCREEN_PLAY;
      if (actions & ACTION_RESTART) startCountdown();
      return;
    }

    if (race.screen === SCREEN_RESULTS) {
      // The field keeps racing behind the panel.
      stepWorld(null, dt, false);
      if (actions & ACTION_RESTART) startCountdown();
      else if (actions & ACTION_CONFIRM) toTitle();
      return;
    }

    // SCREEN_PLAY.
    if (actions & ACTION_PAUSE) {
      race.screen = SCREEN_PAUSED;
      audio.stopEngine();
      return;
    }
    if (actions & ACTION_RESTART) {
      startCountdown();
      return;
    }
    race.time += dt;
    stepWorld(input, dt, true);
  }

  function stepWorld(input, dt, racing) {
    const player = race.cars[race.playerIndex];
    const playerInput =
      racing && race.autopilot && race.playerDriver
        ? driveAI(race.playerDriver, player, track, player.progress, dt)
        : racing && input
          ? typeof input.axis === 'function'
            ? input.axis()
            : input
          : { throttle: 0, brake: 0, steer: 0, nitro: false };
    race.cars.forEach((car, i) => {
      let events = 0;
      if (i === race.playerIndex) {
        if (racing) events = stepCar(car, playerInput, track, race.time, dt);
      } else {
        const driver = race.drivers[i - 1];
        const aiInput = driveAI(driver, car, track, player.progress, dt);
        events = stepCar(car, aiInput, track, race.time, dt);
      }
      if (events & EV_LAP) {
        if (car === player) {
          if (car.lap === 2) showBanner('LAST LAP');
          else audio.beep(880, 0.12, 'sine', 0.16);
        }
      }
      if (events & EV_FINISH && car === player) finishRace(player);
      burst(car, events);
      if (car.scraping && car === player) race.trauma = Math.min(1, race.trauma + 0.12);
    });
    // A player wedged against a wall holds the throttle and crawls along
    // it — progress still creeps, so progress alone never trips the
    // rescue. Judge it by speed: throttle held, under 150 px/s for 3 s,
    // and the car goes back on the centreline. A race never soft-locks.
    if (racing && playerInput.throttle > 0.1 && Math.abs(player.speed) < 150) {
      race.stuckTime += dt;
      if (race.stuckTime > 3) {
        const p = track.points[player.sample];
        player.x = p.x;
        player.y = p.y;
        player.heading = Math.atan2(p.ty, p.tx);
        player.vx = 0;
        player.vy = 0;
        player.speed = 0;
        race.stuckTime = 0;
        showBanner('BACK ON TRACK');
      }
    } else {
      race.stuckTime = 0;
    }
    if (collideCars(race.cars, track)) {
      race.trauma = Math.min(1, race.trauma + 0.35);
      audio.thud();
    }
    recomputeOrder();
    const pos = race.order.findIndex((e) => e.car === player) + 1;
    if (pos !== race.lastPosition && race.screen === SCREEN_PLAY) {
      showPopup(`P${pos}`);
      race.lastPosition = pos;
    }
    // Marks fade; particles drift and die; trauma decays in real time.
    for (const m of race.skidMarks) m.alpha = Math.max(0, m.alpha - dt * 0.02);
    race.skidMarks = race.skidMarks.filter((m) => m.alpha > 0.05);
    for (const p of race.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    race.particles = race.particles.filter((p) => p.life > 0);
    race.trauma = Math.max(0, race.trauma - 1.4 * dt);
    const p = race.cars[race.playerIndex];
    audio.update(Math.abs(p.speed), p.def.topSpeed, p.slip, p.drifting);
  }

  // --- the view ------------------------------------------------------------

  function getView(input, debugInfo) {
    const player = race.cars[race.playerIndex];
    const position = race.order.findIndex((e) => e.car === player) + 1;
    const bestLap = Number.isFinite(player.bestLap) ? player.bestLap : Infinity;
    return {
      screen: race.screen,
      cars: race.cars,
      playerIndex: race.playerIndex,
      order: race.order,
      position,
      lapTime: race.time - player.lapStart,
      bestLap,
      cars3: CARS,
      carIndex: race.carIndex,
      bestTotal: race.bestTotal,
      countdown: { lights: race.lights, go: race.goShown },
      trauma: race.trauma,
      time: race.time,
      skidMarks: race.skidMarks,
      particles: race.particles,
      banner: race.banner,
      popup: race.popup,
      results: race.results,
      touchVisible: input ? input.touchUsed : false,
      touchHeld: input ? input.touchHeld() : new Set(),
      debug: debugInfo || null,
      muted: race.muted,
    };
  }

  return {
    race,
    step,
    getView,
    startCountdown,
    toTitle,
    buildField,
    /** Skip the countdown: straight onto the grid, clock at zero. */
    beginPlay() {
      buildField();
      race.screen = SCREEN_PLAY;
      race.time = 0;
      race.cars.forEach((car) => {
        car.lapStart = 0;
      });
    },
    /** Pose the countdown at `lights` lit lamps (for the cover shot). */
    setCountdown(lights) {
      buildField();
      race.screen = SCREEN_COUNTDOWN;
      race.lights = lights;
      race.countT = lights * RACE.lightSeconds;
      race.goShown = false;
    },
    /** One world step with a raw driving input (the screenshot autopilot). */
    drive(playerInput, dt) {
      race.time += dt;
      stepWorld(playerInput, dt, true);
    },
  };
}
