// DUSTLINE GP v2 — the cars' physics.
//
// One job: how a car moves. A scalar forward speed, a heading and a
// velocity vector that chases the nose: when the chase is slow the tail
// slides out and the car drifts. Drift chains into a combo that multiplies
// the nitro it earns; a full nitro bar arms OVERDRIVE (1.6x boost). Oil
// slicks make the car slip, a shield blocks oil and lava, lava pools drag
// a car down. No engine, no DOM, no rendering here — stepCar takes an
// input and returns events, and the race loop turns them into sound,
// particles and popups.

import { PHYSICS, RACE } from './config.js';
import { lateralOffset, levelOf, nearestSample, roadPoint, sampleAt } from './track.js';

export const EV_SCRAPE = 0x01;
export const EV_DRIFT = 0x02;
export const EV_OFFTRACK = 0x04;
export const EV_LAP = 0x08;
export const EV_FINISH = 0x10;
export const EV_NITRO = 0x20;
export const EV_POWERUP = 0x40;
export const EV_OIL = 0x80;
export const EV_LAVA = 0x100;
export const EV_COMBO = 0x200;
export const EV_OVERDRIVE = 0x400;

/** A fresh car. `spec` is a CARS entry (or an AI colour/shape spec). */
export function createCar(spec, name, number) {
  return {
    name, number, color: spec.color, roof: spec.roof || spec.color,
    shape: spec.shape, spoiler: spec.spoiler || 'wing',
    topSpeed: spec.topSpeed, accel: spec.accel, grip: spec.grip,
    x: 0, y: 0, heading: 0, vx: 0, vy: 0, speed: 0,
    sample: 0, uSample: 0, progress: 0, lateral: 0,
    lap: 1, gate: 0, lapStart: 0, lapTimes: [], finished: false,
    totalTime: 0, nitro: 0, overdrive: 0, drifting: false,
    driftScore: 0, driftTime: 0, driftCombo: 0, comboTimer: 0,
    shield: 0, oilSlip: 0, trail: [],
  };
}

/** Place a car on the grid: `grid` is { row, col } (0-based, row 0 first). */
export function placeOnGrid(car, grid, track) {
  const pxPerSample = track.length / track.count;
  const back = 24 + grid.row * RACE.rowGap + grid.col * RACE.colGap;
  const s = track.startIndex - back / pxPerSample;
  const p = sampleAt(track, s);
  const lateral = (grid.col - 0.5) * RACE.colGap;
  const nx = -Math.sin(p.heading);
  const ny = Math.cos(p.heading);
  car.x = p.x + nx * lateral;
  car.y = p.y + ny * lateral;
  car.heading = p.heading;
  car.vx = 0;
  car.vy = 0;
  car.speed = 0;
  car.sample = ((s % track.count) + track.count) % track.count;
  car.uSample = s;
  car.progress = car.uSample - track.startIndex;
  car.lateral = lateral;
  car.trail = [{ x: car.x, y: car.y }, { x: car.x, y: car.y }];
}

/**
 * Step one car. `input` is { steer (-1..1), throttle (0..1), brake (0..1),
 * nitro (bool), drift (bool, handbrake) }. `opts` is { laps, gripScale }.
 * Returns an event bitmask (EV_*). `now` is the race clock in seconds.
 */
export function stepCar(car, input, track, now, dt, opts) {
  let ev = 0;
  const topSpeed = car.topSpeed * (opts.gripScale || 1);
  const halfW = track.halfWidth;

  // --- oil slip: steering wobbles and the top speed is capped ---
  let steer = input.steer;
  let cap = topSpeed;
  if (car.oilSlip > 0) {
    car.oilSlip -= dt;
    steer = steer * 0.5 + Math.sin(now * 21 + car.number) * 0.35;
    cap = topSpeed * PHYSICS.oilSpeedCap;
  }
  if (car.shield > 0) car.shield -= dt;
  if (car.overdrive > 0) car.overdrive -= dt;

  // --- nitro: while held, the top speed rises by nitroBoost ---
  const wantNitro = input.nitro && car.nitro > 0 && car.speed > 50;
  if (wantNitro) {
    const boost = PHYSICS.nitroBoost * (car.overdrive > 0 ? PHYSICS.overdriveBoost : 1);
    cap = topSpeed + boost;
    car.nitro = Math.max(0, car.nitro - PHYSICS.nitroDrain * dt);
    if (car.overdrive > 0) car.overdrive = 0;
    ev |= EV_NITRO;
  }

  // --- longitudinal: throttle, brake, drag ---
  if (input.throttle > 0) car.speed += car.accel * input.throttle * dt;
  if (input.brake > 0) car.speed -= PHYSICS.brake * input.brake * dt;
  car.speed -= PHYSICS.drag * car.speed * dt;
  if (car.speed < 0) car.speed = 0;

  // --- steering: the heading turns; the velocity chases the nose ---
  // While drifting the heading still turns (80% of normal) — it is the
  // velocity that lags and slides the tail out, not the steering going dead.
  const speedNorm = Math.min(1, Math.abs(car.speed) / 220);
  const drifting =
    (Math.abs(steer) > 0.55 && car.speed > PHYSICS.driftMinSpeed && input.throttle > 0) ||
    (input.drift && car.speed > 100 && input.throttle > 0);
  const grip = drifting ? car.grip * 0.8 : car.grip;
  car.heading += steer * grip * (0.45 + 0.55 * speedNorm) * dt;
  const noseX = Math.cos(car.heading) * car.speed;
  const noseY = Math.sin(car.heading) * car.speed;
  const chase = drifting ? 4.0 : 8.5;
  car.vx += (noseX - car.vx) * Math.min(1, chase * dt);
  car.vy += (noseY - car.vy) * Math.min(1, chase * dt);

  // --- drift combo: continuous drifting builds a multiplier on nitro ---
  if (drifting) {
    car.drifting = true;
    car.driftTime += dt;
    car.comboTimer = PHYSICS.comboWindow;
    const combo = Math.min(5, Math.floor(car.driftTime));
    if (combo > car.driftCombo) {
      car.driftCombo = combo;
      ev |= EV_COMBO;
    }
    const mult = 1 + PHYSICS.comboStep * car.driftCombo;
    const slip = Math.hypot(noseX - car.vx, noseY - car.vy);
    car.driftScore += slip * dt * mult * 0.01;
    car.nitro = Math.min(PHYSICS.nitroMax, car.nitro + PHYSICS.driftNitro * dt * mult);
    if (car.nitro >= PHYSICS.nitroMax && car.overdrive <= 0) {
      car.overdrive = PHYSICS.overdriveSeconds;
      ev |= EV_OVERDRIVE;
    }
    ev |= EV_DRIFT;
  } else {
    car.drifting = false;
    car.comboTimer -= dt;
    if (car.comboTimer <= 0) {
      car.driftCombo = 0;
      car.driftTime = 0;
    }
  }

  // --- integrate, then clamp to the road ---
  car.trail[1] = car.trail[0];
  car.trail[0] = { x: car.x, y: car.y };
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  const oldSample = car.sample;
  car.sample = nearestSample(track, car.x, car.y, Math.round(car.sample));
  let delta = car.sample - oldSample;
  if (delta < -track.count / 2) delta += track.count;
  if (delta > track.count / 2) delta -= track.count;
  car.uSample += delta;
  car.progress = car.uSample - track.startIndex;
  car.lateral = lateralOffset(track, car);
  const lat = Math.abs(car.lateral);

  // Off track: extra drag and a speed cap.
  if (lat > halfW) {
    car.speed -= PHYSICS.offTrackDrag * car.speed * dt;
    if (car.speed > PHYSICS.offTrackCap) car.speed = PHYSICS.offTrackCap;
    ev |= EV_OFFTRACK;
  }
  // Wall scrape: a soft push back toward the centreline.
  if (lat > halfW + PHYSICS.carRadius) {
    const p = roadPoint(track, car.sample);
    const nx = -Math.sin(p.heading);
    const ny = Math.cos(p.heading);
    const side = car.lateral > 0 ? 1 : -1;
    car.x -= nx * side * PHYSICS.wallPush * dt;
    car.y -= ny * side * PHYSICS.wallPush * dt;
    car.speed *= 0.995;
    ev |= EV_SCRAPE;
  }
  // Lava pools: drag the car down unless shielded.
  if (car.shield <= 0) {
    for (const pool of track.lava) {
      const d = Math.hypot(car.x - pool.x, car.y - pool.y);
      if (d < pool.r) {
        car.speed *= PHYSICS.lavaSlow;
        ev |= EV_LAVA;
        break;
      }
    }
  }
  if (car.speed > cap) car.speed = cap;

  // --- lap counting: gates in order, then the start line ---
  const lapLen = track.count;
  const lapBase = track.startIndex + (car.lap - 1) * lapLen;
  if (car.gate < 3 && car.uSample >= lapBase + (lapLen / 4) * (car.gate + 1)) {
    car.gate += 1;
  }
  if (car.gate === 3 && car.uSample >= lapBase + lapLen) {
    const lapTime = now - car.lapStart;
    car.lapTimes.push(lapTime);
    car.lap += 1;
    car.gate = 0;
    car.lapStart = now;
    ev |= EV_LAP;
    if (car.lap > opts.laps) {
      car.finished = true;
      car.totalTime = now;
      ev |= EV_FINISH;
    }
  }
  return ev;
}

/**
 * Resolve car-car collisions. Only cars on the same bridge level can hit
 * each other (a car under the bridge never touches one on top of it).
 * Returns the list of colliding pairs (indices into `cars`).
 */
export function collideCars(cars, track) {
  const hits = [];
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      if (a.finished && b.finished) continue;
      if (levelOf(track, Math.round(a.sample)) !== levelOf(track, Math.round(b.sample))) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = PHYSICS.carRadius * 2 - 2;
      if (d > 0 && d < min) {
        const push = (min - d) / 2;
        const nx = dx / d;
        const ny = dy / d;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
        // The faster car loses a little, the slower gains a little.
        const avg = (a.speed + b.speed) / 2;
        a.speed = avg * 0.97;
        b.speed = avg * 0.97;
        hits.push([i, j]);
      }
    }
  }
  return hits;
}
