// DUSTLINE GP v2 — the rival drivers.
//
// One job: turn a racing line into pedal and wheel. Perceive (the bend
// ahead, the gap to the player, the oil slicks ahead) → decide (a target
// speed, whether to drift or boost) → steer (a lookahead point). No
// raycasts, no pathfinding: the centreline IS the racing line, and each
// driver holds a lateral offset from it. On Hard the rivals drift through
// corners and spend their nitro on the straights, like a real driver.

import { PHYSICS } from './config.js';
import { lateralOffset, roadPoint } from './track.js';

/** A rival driver: skill (0..1), a lateral offset, a mistake timer. */
export function createDriver(rng, skill, lateral) {
  return {
    skill, lateral,
    wobble: 0, wobbleTimer: 0.6 + rng() * 0.9,
    reverseTimer: 0, stuckTimer: 0,
    driftTimer: 0,
  };
}

/**
 * Drive one AI car for a step. Returns the input { steer, throttle, brake,
 * nitro, drift } for stepCar. `opts` is { difficulty, showboat }.
 */
export function driveAI(driver, car, track, playerProgress, dt, opts) {
  const diff = opts.difficulty;
  const n = track.count;
  const pxPerSample = track.length / n;
  // Look ahead further the faster we go.
  const lookPx = 70 + Math.min(130, Math.abs(car.speed) * 0.45);
  const lookSamples = Math.max(8, Math.round(lookPx / pxPerSample));
  const ahead = Math.round(car.sample) + lookSamples;
  const p = roadPoint(track, ahead);
  // Target: the centreline plus our lateral offset, plus a wobble (mistakes).
  driver.wobbleTimer -= dt;
  if (driver.wobbleTimer <= 0) {
    driver.wobble = (Math.random() - 0.5) * 16;
    driver.wobbleTimer = 0.6 + Math.random() * 0.9;
  }
  let lateral = driver.lateral + driver.wobble;
  // Oil avoidance: slide away from a slick that is on our line ahead.
  for (const slick of track.oilSlicks) {
    const dS = (slick.sample - car.sample + n * 2) % n;
    if (dS > 0 && dS < lookSamples + 12) {
      const q = roadPoint(track, slick.sample);
      const dx = q.x - car.x;
      const dy = q.y - car.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 150) lateral += (car.lateral > 0 ? -1 : 1) * 34;
    }
  }
  const nx = -Math.sin(p.heading);
  const ny = Math.cos(p.heading);
  const tx = p.x + nx * lateral;
  const ty = p.y + ny * lateral;
  const dx = tx - car.x;
  const dy = ty - car.y;
  const targetHeading = Math.atan2(dy, dx);
  let steer = targetHeading - car.heading;
  while (steer > Math.PI) steer -= 2 * Math.PI;
  while (steer < -Math.PI) steer += 2 * Math.PI;
  steer = Math.max(-1, Math.min(1, steer * 1.8));

  // Target speed from the bend ahead, capped by skill.
  const bend = track.bend[Math.round(car.sample) % n];
  let target = Math.max(170, 580 - bend * 820);
  target = Math.min(target, car.topSpeed * (0.9 + driver.skill * 0.1));
  // Rubber-banding: a little slower when far ahead, a little faster when
  // far behind. Thin on Easy, stronger on Hard.
  const gap = playerProgress - car.progress;
  if (gap > 380) target *= 1 - diff.rubber;
  if (gap < -380) target *= 1 + diff.rubber;
  if (opts.showboat) target *= 0.9;

  // Drift: on Hard/Normal, force the tail out on real corners only.
  let drift = false;
  const canDrift = driver.skill > 0.88 && bend > 0.35 && bend < 0.7 && car.speed > 220;
  if (canDrift) {
    steer = Math.max(-1, Math.min(1, steer * 1.45));
    drift = true;
    driver.driftTimer = 0.4;
  } else if (driver.driftTimer > 0) {
    driver.driftTimer -= dt;
    drift = true;
  }

  // Nitro: on a straight, when the bar is full enough — sooner when behind.
  let nitro = false;
  if (car.nitro > diff.aiNitro && bend < 0.28 && car.speed > 200) nitro = true;
  if (car.nitro > 80 && gap < -200 && bend < 0.4) nitro = true;

  const input = { steer, throttle: 1, brake: 0, nitro, drift };
  if (car.speed > target) {
    input.throttle = 0.25;
    if (car.speed > target + 60) input.brake = 0.6;
  }
  // Stuck guard: reversing out of a wedge.
  if (driver.reverseTimer > 0) {
    driver.reverseTimer -= dt;
    return { steer: -steer, throttle: 0, brake: 0.7, nitro: false, drift: false };
  }
  if (Math.abs(car.speed) < 22) {
    driver.stuckTimer += dt;
    if (driver.stuckTimer > 2) {
      driver.stuckTimer = 0;
      driver.reverseTimer = 0.8;
    }
  } else {
    driver.stuckTimer = 0;
  }
  return input;
}

/** The demo autopilot's driver: fast, showboats (drifts, uses nitro). Create
 * it ONCE per car and keep it — driveAI mutates its timers. */
export function createDemoDriver() {
  return { skill: 0.97, lateral: 0, wobble: 0, wobbleTimer: 1, reverseTimer: 0, stuckTimer: 0, driftTimer: 0 };
}
