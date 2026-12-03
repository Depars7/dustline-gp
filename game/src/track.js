// DUSTLINE GP — the circuit.
//
// One job: the figure-8 canyon track. It samples a Gerono lemniscate into a
// dense centreline, measures it (length, tangents, curvature ahead, lap
// gates, the bridge level) and scatters the canyon decorations. Nothing
// here moves; the race reads this table every step.

import { TRACK } from './config.js';
import { range } from './random.js';

const TAU = Math.PI * 2;

/** HUD keeps these two loop interiors clear; decor never lands in them. */
const KEEP_CLEAR = [
  { x: 190, y: 225, w: 300, h: 290 }, // left loop: minimap + lap times
  { x: 790, y: 225, w: 300, h: 290 }, // right loop: position tower
];

/**
 * Sample the lemniscate. One sample per step of t; each carries its
 * position, unit tangent, unit normal, distance along the loop and the
 * bridge level (1 = on the overpass deck, 0 = on the ground).
 */
export function buildTrack(rng) {
  const n = TRACK.samples;
  const pts = [];
  for (let i = 0; i < n; i += 1) {
    const t = (i / n) * TAU;
    const x = TRACK.cx + TRACK.a * Math.cos(t);
    const y = TRACK.cy + TRACK.b * Math.sin(t) * Math.cos(t);
    // Tangent: dx/dt = -a sin t, dy/dt = b (cos^2 t - sin^2 t).
    let tx = -TRACK.a * Math.sin(t);
    let ty = TRACK.b * (Math.cos(t) * Math.cos(t) - Math.sin(t) * Math.sin(t));
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    // The second pass through the centre (the second loop, t in (PI, 2PI))
    // rides the bridge; the first pass runs underneath it.
    const nearCentre = Math.hypot(x - TRACK.cx, y - TRACK.cy) < TRACK.bridgeRadius;
    const level = nearCentre && t > Math.PI && t < TAU ? 1 : 0;
    pts.push({ x, y, tx, ty, nx: -ty, ny: tx, level, dist: 0, bend: 0 });
  }
  // Cumulative distance along the loop.
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    total += Math.hypot(b.x - a.x, b.y - a.y);
    pts[(i + 1) % n].dist = total;
  }
  // Bend ahead: how much heading changes over the next ~150 px. The AI
  // brakes on this number; the player reads it as chevrons.
  for (let i = 0; i < n; i += 1) {
    let ahead = i;
    let walked = 0;
    while (walked < 150) {
      const next = (ahead + 1) % n;
      walked += Math.hypot(pts[next].x - pts[ahead].x, pts[next].y - pts[ahead].y);
      ahead = next;
    }
    const a = Math.atan2(pts[i].ty, pts[i].tx);
    const b = Math.atan2(pts[ahead].ty, pts[ahead].tx);
    let d = b - a;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    pts[i].bend = Math.abs(d);
  }
  // The deck spans the level-1 samples plus a short approach each side,
  // so it reads as a bridge with ramps instead of a floating slab.
  let first = -1;
  let last = -1;
  for (let i = 0; i < n; i += 1) {
    if (pts[i].level === 1) {
      if (first === -1) first = i;
      last = i;
    }
  }
  const deckStart = first === -1 ? 0 : (first - 16 + n) % n;
  const deckEnd = last === -1 ? 0 : (last + 16) % n;

  const startIdx = Math.round((TRACK.startT / TAU) * n) % n;
  const gates = [1, 2, 3].map((k) => (startIdx + Math.round((k * n) / 4)) % n);

  return {
    points: pts,
    count: n,
    length: total,
    startIdx,
    gates,
    deckStart,
    deckEnd,
    decor: scatterDecor(rng, pts),
  };
}

/** A point on the road: sample `idx`, shifted `lateral` px along its normal. */
export function roadPoint(track, idx, lateral) {
  const p = track.points[((idx % track.count) + track.count) % track.count];
  return { x: p.x + p.nx * lateral, y: p.y + p.ny * lateral };
}

/**
 * Nearest centreline sample to (x, y), searching a window around `hint`
 * (the car's last sample). A full scan runs only when there is no hint.
 */
export function nearestSample(track, x, y, hint) {
  const pts = track.points;
  const n = track.count;
  let best = hint >= 0 ? hint : 0;
  let bestD = Infinity;
  const span = hint >= 0 ? 70 : n;
  for (let k = -span; k <= span; k += 1) {
    const i = (((hint >= 0 ? hint : 0) + k) % n + n) % n;
    const dx = pts[i].x - x;
    const dy = pts[i].y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return { index: best, dist: Math.sqrt(bestD) };
}

/** Signed lateral offset of (x, y) from sample `idx` (positive = left). */
export function lateralOffset(track, idx, x, y) {
  const p = track.points[idx];
  return (x - p.x) * p.nx + (y - p.y) * p.ny;
}

// --- decorations -----------------------------------------------------------

function inClearRect(x, y) {
  return KEEP_CLEAR.some((r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h);
}

function scatterDecor(rng, pts) {
  const decor = [];
  const kinds = ['rock', 'cactus', 'tires', 'rock', 'cactus', 'bones'];
  for (let tries = 0; tries < 420 && decor.length < 90; tries += 1) {
    const x = range(rng, 30, 1250);
    const y = range(rng, 78, 700);
    if (inClearRect(x, y)) continue;
    // Keep off the road: check a coarse stride of the centreline.
    let clear = true;
    for (let i = 0; i < pts.length; i += 6) {
      const dx = pts[i].x - x;
      const dy = pts[i].y - y;
      if (dx * dx + dy * dy < (TRACK.halfWidth + 34) * (TRACK.halfWidth + 34)) {
        clear = false;
        break;
      }
    }
    if (!clear) continue;
    decor.push({
      kind: kinds[Math.floor(rng() * kinds.length)],
      x,
      y,
      size: range(rng, 0.7, 1.5),
      rot: range(rng, 0, TAU),
    });
  }
  return decor;
}
