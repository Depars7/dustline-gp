// DUSTLINE GP — the rival drivers.
//
// One job: turn a racing line into pedal and wheel. Perceive (the bend
// ahead, the gap to the player) → decide (a target speed) → steer (a
// lookahead point). No raycasts, no pathfinding: the centreline IS the
// path, and each driver holds their own lateral offset on it, so the
// field spreads out instead of queuing nose-to-tail.

import { TRACK } from './config.js';

const TAU = Math.PI * 2;

/** A driver's persistent state: skill, lane, and their current mistake. */
export function createDriver(rng, skill, lateral) {
  return {
    rng,
    skill, // 0..1: fraction of the car's top speed they dare to use
    lateral, // px off the centreline they prefer
    errT: 0, // seconds until their next small mistake
    errSteer: 0, // the mistake's steering offset
    errLeft: 0, // seconds the mistake lasts
    stuckT: 0, // seconds spent barely moving
    reverseT: 0, // seconds left of a stuck-recovery reverse
  };
}

function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return d;
}

/**
 * Drive `car` one step. `playerProgress` is the player's progress in
 * samples (for the rubber band). `showboat` makes the driver drift the
 * sweepers on purpose — used by the screenshot autopilot, never in a race.
 * Returns { throttle, brake, steer, nitro }.
 */
export function driveAI(driver, car, track, playerProgress, dt, showboat = false) {
  const pts = track.points;
  const n = track.count;
  const spacing = track.length / n;
  const speed = Math.abs(car.speed);

  // --- steer: aim at a lookahead point on their own lane ----------------
  const lookPx = Math.min(170, Math.max(55, speed * 0.42));
  const lookSamples = Math.max(4, Math.round(lookPx / spacing));
  const targetIdx = (car.sample + lookSamples) % n;
  const tp = pts[targetIdx];
  const tx = tp.x + tp.nx * driver.lateral;
  const ty = tp.y + tp.ny * driver.lateral;
  let steer = Math.max(-1, Math.min(1, angleDiff(car.heading, Math.atan2(ty - car.y, tx - car.x)) * 2.2));

  // --- small mistakes: a wobble every second or so ----------------------
  driver.errT -= dt;
  if (driver.errT <= 0) {
    driver.errT = 0.6 + driver.rng() * 0.9;
    driver.errLeft = 0.25 + driver.rng() * 0.3;
    driver.errSteer = (driver.rng() * 2 - 1) * 0.28;
  }
  if (driver.errLeft > 0) {
    driver.errLeft -= dt;
    steer = Math.max(-1, Math.min(1, steer + driver.errSteer));
  }
  if (showboat) steer = Math.max(-1, Math.min(1, steer * 1.45));

  // --- target speed: slow for the bend ahead, fast on the straights -----
  const bend = pts[car.sample].bend;
  let targetSpeed = Math.max(185, 640 - bend * 980);
  targetSpeed = Math.min(targetSpeed, car.def.topSpeed * driver.skill);
  // Rubber band, capped so it never feels like cheating.
  const gapPx = (car.progress - playerProgress) * spacing;
  if (gapPx > 380) targetSpeed *= 0.96;
  else if (gapPx < -380) targetSpeed *= 1.05;

  let throttle = 0;
  let brake = 0;
  if (speed < targetSpeed) throttle = 1;
  else if (speed > targetSpeed + 45) brake = 1;

  // --- nitro on a straight, with something in the tank ------------------
  const nitro = car.nitro > 55 && bend < 0.28 && speed > 200;

  // --- stuck guard: reverse out, then carry on --------------------------
  if (speed < 22) driver.stuckT += dt;
  else driver.stuckT = 0;
  if (driver.stuckT > 2) {
    driver.reverseT = 0.8;
    driver.stuckT = 0;
  }
  if (driver.reverseT > 0) {
    driver.reverseT -= dt;
    return { throttle: 0, brake: 1, steer: -steer, nitro: false };
  }

  return { throttle, brake, steer, nitro };
}
