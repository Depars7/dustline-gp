// DUSTLINE GP — the cars' physics.
//
// One job: how a car moves. A scalar forward speed, a heading and a
// velocity vector that chases the nose: when the chase is slow the tail
// slides out and the car drifts. No engine, no DOM, no rendering here —
// pure numbers, so the same step runs for the player, the AI and the
// screenshot autopilot.

import { PHYSICS, STEP, TRACK } from './config.js';
import { lateralOffset, nearestSample, roadPoint } from './track.js';

// Event bits a step can report to the race (sound, particles, HUD).
export const EV_SCRAPE = 1;
export const EV_DRIFT = 2;
export const EV_OFFTRACK = 4;
export const EV_LAP = 8;
export const EV_FINISH = 16;

const TAU = Math.PI * 2;

/** A fresh car on the grid (or in the field). `def` is a CARS entry. */
export function createCar(def, color, shape, isPlayer) {
  return {
    def,
    color,
    shape,
    isPlayer,
    x: 0,
    y: 0,
    heading: 0,
    speed: 0,
    vx: 0,
    vy: 0,
    nitro: 50,
    nitroOn: false,
    drifting: false,
    slip: 0,
    offTrack: false,
    scraping: false,
    sample: 0,
    lap: 0,
    gate: 0, // next lap gate: 0..2, then the start line closes the lap
    lapStart: 0,
    lapTimes: [],
    bestLap: Infinity,
    totalTime: 0,
    finished: false,
    finishTime: 0,
    driftScore: 0,
    progress: 0,
  };
}

/** Put a car on its grid slot: `row` back from the line, `col` 0/1 across. */
export function placeOnGrid(car, track, row, col) {
  const spacing = track.length / track.count;
  const rowSamples = Math.round(54 / spacing);
  const idx = (((track.startIdx - row * rowSamples) % track.count) + track.count) % track.count;
  const lateral = col === 0 ? -20 : 20;
  const p = roadPoint(track, idx, lateral);
  const s = track.points[idx];
  car.x = p.x;
  car.y = p.y;
  car.heading = Math.atan2(s.ty, s.tx);
  car.speed = 0;
  car.vx = 0;
  car.vy = 0;
  car.sample = idx;
  car.lap = 0;
  car.gate = 0;
  car.finished = false;
  car.lapTimes = [];
  car.bestLap = Infinity;
  car.totalTime = 0;
  car.driftScore = 0;
  car.nitro = 50;
  car.progress = 0;
}

/** Did the walk from sample `from` to `to` pass `target` (all wrapped)? */
function crossed(from, to, target, n) {
  if (from === to) return false;
  const d = (to - from + n) % n;
  if (d === 0 || d > 12) return false; // a step moves ~2 samples; more is noise
  const t = (target - from + n) % n;
  return t > 0 && t <= d;
}

/**
 * Advance one car one fixed step.
 * `input` is { throttle 0..1, brake 0..1, steer -1..1, nitro bool }.
 * `now` is the race clock (seconds). Returns an event bitmask.
 */
export function stepCar(car, input, track, now, dt = STEP) {
  let events = 0;
  const def = car.def;
  const top = def.topSpeed + (car.nitroOn && car.nitro > 0 ? PHYSICS.nitroBoost : 0);

  // --- longitudinal: throttle, nitro, brake, drag, reverse -------------
  let accel = 0;
  if (input.throttle > 0) {
    accel += def.accel * input.throttle;
    if (car.nitroOn && car.nitro > 0) accel += PHYSICS.nitroAccel;
  }
  if (input.brake > 0) {
    if (car.speed > 8) accel -= PHYSICS.brake * input.brake;
    else accel -= PHYSICS.brake * 0.45 * input.brake; // reverse out slowly
  }
  accel -= PHYSICS.drag * car.speed;
  if (car.offTrack) accel -= PHYSICS.offTrackDrag * car.speed;
  car.speed += accel * dt;
  if (car.speed > top) car.speed = top;
  if (car.speed < -PHYSICS.reverseTop) car.speed = -PHYSICS.reverseTop;
  if (car.speed > PHYSICS.offTrackTop && car.offTrack) {
    car.speed += (PHYSICS.offTrackTop - car.speed) * Math.min(1, 3 * dt);
  }

  // --- steering: less bite at very low speed, less at very high speed --
  const speedAbs = Math.abs(car.speed);
  const bite = Math.min(1, speedAbs / 140) * (1 - 0.32 * Math.min(1, speedAbs / top));
  car.drifting =
    Math.abs(input.steer) > 0.55 && speedAbs > PHYSICS.driftMinSpeed && input.throttle > 0;
  const turnRate = input.steer * def.turn * bite * (car.drifting ? 1.5 : 1);
  car.heading += turnRate * dt;

  // --- velocity chases the nose; while drifting it lags and slides ------
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const gripRate = (car.drifting ? PHYSICS.driftGrip : def.grip) * 9;
  const k = 1 - Math.exp(-gripRate * dt);
  car.vx += (fx * car.speed - car.vx) * k;
  car.vy += (fy * car.speed - car.vy) * k;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Slip is the sideways part of the velocity: what the tyres are doing.
  const fwdSpeed = car.vx * fx + car.vy * fy;
  car.slip = Math.hypot(car.vx - fx * fwdSpeed, car.vy - fy * fwdSpeed);
  if (car.drifting && car.slip > 30) {
    car.driftScore += car.slip * dt;
    car.nitro = Math.min(PHYSICS.nitroMax, car.nitro + PHYSICS.driftNitro * dt);
    events |= EV_DRIFT;
  }

  // --- nitro burns -------------------------------------------------------
  car.nitroOn = Boolean(input.nitro) && car.nitro > 0 && car.speed > 60;
  if (car.nitroOn) car.nitro = Math.max(0, car.nitro - PHYSICS.nitroDrain * dt);

  // --- road: off-track drag, wall scrape, sample + level ----------------
  const prevSample = car.sample;
  const near = nearestSample(track, car.x, car.y, car.sample);
  car.sample = near.index;
  const p = track.points[car.sample];
  const lat = lateralOffset(track, car.sample, car.x, car.y);
  car.offTrack = Math.abs(lat) > TRACK.halfWidth + 6;
  if (car.offTrack) events |= EV_OFFTRACK;
  car.scraping = false;
  if (Math.abs(lat) > TRACK.halfWidth + 24) {
    // Shove back onto the road and bleed speed; the scrape reads as sparks.
    const push = Math.sign(lat) * -1;
    car.x += p.nx * push * (Math.abs(lat) - (TRACK.halfWidth + 24)) * 0.5;
    car.y += p.ny * push * (Math.abs(lat) - (TRACK.halfWidth + 24)) * 0.5;
    car.speed *= PHYSICS.wallScrape;
    car.scraping = true;
    events |= EV_SCRAPE;
  }

  // --- laps: gates in order, then the line closes the lap ---------------
  const rel = (car.sample - track.startIdx + track.count) % track.count;
  // Before the first crossing a car behind the line sits at rel near the
  // loop's end (the grid is ~33 samples back); count it negative, or the
  // grid would rank back-to-front. Past halfway is not behind the line.
  car.progress = car.lap * track.count + (car.lap === 0 && rel > track.count - 40 ? rel - track.count : rel);
  if (!car.finished) {
    if (car.gate < 3) {
      const g = track.gates[car.gate];
      if (crossed(prevSample, car.sample, g, track.count)) car.gate += 1;
    } else if (crossed(prevSample, car.sample, track.startIdx, track.count)) {
      car.lap += 1;
      car.gate = 0;
      const lapTime = now - car.lapStart;
      car.lapTimes.push(lapTime);
      if (lapTime < car.bestLap) car.bestLap = lapTime;
      car.lapStart = now;
      events |= EV_LAP;
      if (car.lap >= 3) {
        car.finished = true;
        car.finishTime = now;
        car.totalTime = now;
        events |= EV_FINISH;
      }
    }
  }
  return events;
}

/**
 * Push overlapping cars apart (same bridge level only — a car on the deck
 * never touches one passing underneath). Returns true when the player was
 * in a hit, for the thud + trauma.
 */
export function collideCars(cars, track) {
  let playerHit = false;
  for (let i = 0; i < cars.length; i += 1) {
    for (let j = i + 1; j < cars.length; j += 1) {
      const a = cars[i];
      const b = cars[j];
      if (track.points[a.sample].level !== track.points[b.sample].level) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = PHYSICS.carRadius * 2;
      if (d > 0.01 && d < min) {
        const nx = dx / d;
        const ny = dy / d;
        const push = (min - d) / 2;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
        // Swap a little forward speed along the hit normal.
        const av = a.vx * nx + a.vy * ny;
        const bv = b.vx * nx + b.vy * ny;
        const swap = (av - bv) * 0.5;
        a.vx -= nx * swap;
        a.vy -= ny * swap;
        b.vx += nx * swap;
        b.vy += ny * swap;
        if (a.isPlayer || b.isPlayer) playerHit = true;
      }
    }
  }
  return playerHit;
}
