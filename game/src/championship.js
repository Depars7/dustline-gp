// DUSTLINE GP v2 — the championship.
//
// One job: points across the three tracks. A race result adds points by
// finishing position; the standings sort by points (ties break by the best
// single race finish, then by name). Nothing here knows about rendering.

import { CHAMP_POINTS } from './config.js';

/** A fresh championship: three rounds, eight drivers, zero points. */
export function createChampionship() {
  return { round: 0, points: [0, 0, 0, 0, 0, 0, 0, 0], best: [0, 0, 0, 0, 0, 0, 0, 0], results: [] };
}

/**
 * Add one race result. `order` is the finishing order: an array of car
 * indices (player is 0) in finishing position. Returns the points gained.
 */
export function addRaceResult(champ, order) {
  const gained = [];
  order.forEach((carIndex, pos) => {
    const pts = CHAMP_POINTS[Math.min(pos, CHAMP_POINTS.length - 1)];
    champ.points[carIndex] += pts;
    if (pos === 0) champ.best[carIndex] += 1;
    gained.push(pts);
  });
  champ.results.push(order.slice());
  champ.round += 1;
  return gained;
}

/** The standings: [{ carIndex, points, wins }] sorted best first. */
export function standings(champ) {
  return champ.points
    .map((points, carIndex) => ({ carIndex, points, wins: champ.best[carIndex] }))
    .sort((a, b) => b.points - a.points || b.wins - a.wins || a.carIndex - b.carIndex);
}

/** True once all three rounds are done. */
export function isComplete(champ) {
  return champ.round >= 3;
}
