// DUSTLINE GP v2 — the circuits.
//
// One job: the three tracks. Each is a closed Catmull-Rom spline through
// its control points, sampled into a dense centreline, then measured
// (length, tangents, curvature ahead, lap gates, bridge decks, tunnel,
// lava pools, power-up pads, oil slicks) with per-theme decorations and
// spectators scattered beside the road. Nothing here knows about cars.

import { THEMES } from './config.js';

// Rectangles the HUD panels sit over: no decor inside them, so nothing
// pokes out from behind a panel. (The road may pass through — the panel
// is drawn over it, which is fine.)
const KEEP_CLEAR = [
  { x: 190, y: 225, w: 300, h: 290 },
  { x: 800, y: 180, w: 280, h: 260 },
];
const SAMPLES_PER_SEG = 48;

/** Closed Catmull-Rom spline through `points`, `SAMPLES_PER_SEG` per span. */
function catmullRom(points) {
  const pts = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    for (let j = 0; j < SAMPLES_PER_SEG; j++) {
      const t = j / SAMPLES_PER_SEG;
      const t2 = t * t;
      const t3 = t2 * t;
      pts.push({
        x: 0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        y: 0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      });
    }
  }
  return pts;
}

/** The contiguous sample run around `hint` that stays within 60px of (cx, cy). */
function deckRange(points, cx, cy, hint) {
  const n = points.length;
  const at = (i) => points[((i % n) + n) % n];
  const d = (i) => Math.hypot(at(i).x - cx, at(i).y - cy);
  if (d(hint) >= 60) return null;
  let start = hint;
  let end = hint;
  while (d(start - 1) < 60 && start - 1 > hint - 80) start -= 1;
  while (d(end + 1) < 60 && end + 1 < hint + 80) end += 1;
  return { start: ((start % n) + n) % n, end: ((end % n) + n) % n };
}

/** True when sample `i` lies in the (possibly wrapping) range [start, end]. */
export function inRange(i, start, end) {
  return start <= end ? i >= start && i <= end : i >= start || i <= end;
}

/** Build one track from its config def. `rng` is the seeded random. */
export function buildTrack(def, rng) {
  const theme = THEMES[def.theme];
  const points = catmullRom(def.points);
  const count = points.length;
  const dist = new Float64Array(count);
  const bend = new Float64Array(count);
  const level = new Uint8Array(count);
  let length = 0;
  for (let i = 0; i < count; i++) {
    const p = points[i];
    const q = points[(i + 1) % count];
    length += Math.hypot(q.x - p.x, q.y - p.y);
  }
  // Curvature ahead: how much the heading changes over the next ~150px.
  // The AI and the chevron painter both read this.
  for (let i = 0; i < count; i++) {
    const h0 = Math.atan2(points[(i + 1) % count].y - points[i].y, points[(i + 1) % count].x - points[i].x);
    let j = i;
    let walked = 0;
    while (walked < 150) {
      const k = (j + 1) % count;
      walked += Math.hypot(points[k].x - points[j].x, points[k].y - points[j].y);
      j = k;
    }
    const h1 = Math.atan2(points[(j + 1) % count].y - points[j].y, points[(j + 1) % count].x - points[j].x);
    let dh = h1 - h0;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    bend[i] = Math.abs(dh);
  }
  // The start sample is the one nearest the def's start point.
  let startIndex = 0;
  let best = Infinity;
  for (let i = 0; i < count; i++) {
    const d = Math.hypot(points[i].x - def.start.x, points[i].y - def.start.y);
    if (d < best) { best = d; startIndex = i; }
  }
  // Bridge deck(s): the over-pass sample run around the hint.
  const decks = [];
  if (def.deck) {
    const range = deckRange(points, def.deck.cx, def.deck.cy, def.deck.hint);
    if (range) {
      decks.push({ cx: def.deck.cx, cy: def.deck.cy, r: def.deck.r, start: range.start, end: range.end });
      for (let i = 0; i < count; i++) {
        if (inRange(i, range.start, range.end)) level[i] = 1;
      }
    }
  }
  // Neon tunnel: a roof over the road around the hint sample.
  let tunnel = null;
  if (def.tunnel) {
    let hint = 0;
    let hb = Infinity;
    for (let i = 0; i < count; i++) {
      const d = Math.hypot(points[i].x - def.tunnel.hint.x, points[i].y - def.tunnel.hint.y);
      if (d < hb) { hb = d; hint = i; }
    }
    tunnel = { start: (hint - 32 + count) % count, end: (hint + 32) % count, hint };
  }
  const track = {
    id: def.id, name: def.name, subtitle: def.subtitle, theme: def.theme,
    points, count, length, dist, bend, level,
    halfWidth: def.halfWidth, startIndex, decks, tunnel,
    gates: [Math.floor(count / 4), Math.floor(count / 2), Math.floor((3 * count) / 4)],
    decor: [], crowd: [], lava: [], powerPads: [], oilSlicks: [],
  };
  // Lava pools (T3): at the road edge, alternating sides, glowing hazards.
  if (def.lavaFrac) {
    def.lavaFrac.forEach((frac, k) => {
      const s = Math.floor(frac * count);
      const p = roadPoint(track, s);
      const side = k % 2 === 0 ? 1 : -1;
      const nx = -Math.sin(p.heading);
      const ny = Math.cos(p.heading);
      track.lava.push({
        x: p.x + nx * side * def.halfWidth * 0.75,
        y: p.y + ny * side * def.halfWidth * 0.75,
        r: 26, sample: s,
      });
    });
  }
  // Power-up pads (nitro / shield alternating) and oil slicks.
  (def.powerFrac || []).forEach((frac, k) => {
    const s = Math.floor(frac * count);
    const p = roadPoint(track, s);
    track.powerPads.push({ sample: s, x: p.x, y: p.y, type: k % 2 === 0 ? 'nitro' : 'shield', taken: 0 });
  });
  (def.oilFrac || []).forEach((frac) => {
    const s = Math.floor(frac * count);
    const p = roadPoint(track, s);
    track.oilSlicks.push({ sample: s, x: p.x, y: p.y, r: 30 });
  });
  scatterDecor(track, rng, theme);
  scatterCrowd(track, rng);
  return track;
}

/** The centreline point and heading at sample `i` (integer, wraps). */
export function roadPoint(track, i) {
  const n = track.count;
  const a = track.points[((i % n) + n) % n];
  const b = track.points[((i + 1) % n + n) % n];
  return { x: a.x, y: a.y, heading: Math.atan2(b.y - a.y, b.x - a.x) };
}

/** The centreline point and heading at a float sample index `s`. */
export function sampleAt(track, s) {
  const n = track.count;
  const i = Math.floor(s);
  const f = s - i;
  const a = track.points[((i % n) + n) % n];
  const b = track.points[(((i + 1) % n) + n) % n];
  const c = track.points[(((i + 2) % n) + n) % n];
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    heading: Math.atan2(c.y - a.y, c.x - a.x),
  };
}

/** The nearest sample to (x, y), searching a window around `hint`. */
export function nearestSample(track, x, y, hint) {
  const n = track.count;
  let best = hint;
  let bestD = Infinity;
  for (let k = -60; k <= 60; k++) {
    const i = ((hint + k) % n + n) % n;
    const p = track.points[i];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) { bestD = d; best = i; }
  }
  // The window can trap the search on a parallel straight; rescan whole
  // when the best is still far away.
  if (bestD > 120 * 120) {
    for (let i = 0; i < n; i++) {
      const p = track.points[i];
      const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
      if (d < bestD) { bestD = d; best = i; }
    }
  }
  return best;
}

/** Signed lateral offset of a car from the centreline (px, + = left). */
export function lateralOffset(track, car) {
  const s = nearestSample(track, car.x, car.y, car.sample);
  const p = track.points[s];
  const q = track.points[(s + 1) % track.count];
  const hx = q.x - p.x;
  const hy = q.y - p.y;
  const len = Math.hypot(hx, hy) || 1;
  return ((car.x - p.x) * -hy + (car.y - p.y) * hx) / len;
}

/** True when sample `i` is on a bridge deck (level 1). */
export function levelOf(track, i) {
  return track.level[((i % track.count) + track.count) % track.count];
}

/** True when the car's nearest sample is under a deck or the tunnel roof. */
export function underOverlay(track, car) {
  for (const deck of track.decks) {
    // The deck is a band following the over-pass run (see paintOverlay):
    // the car is under it when it is within the band's half-width of the
    // run polyline, and not past either end of the run (the slab has butt
    // caps — the ghost region must match the visual slab exactly, or a
    // car just past the bridge is dimmed on open road). The old test was
    // a circle around the deck centre — it ghosted cars on open road
    // beside the bridge.
    const halfW = track.halfWidth + 20;
    const n = track.count;
    const span = (deck.end - deck.start + n) % n;
    let minD2 = Infinity;
    for (let k = 0; k < span; k++) {
      const a = track.points[(deck.start + k) % n];
      const b = track.points[(deck.start + k + 1) % n];
      const d2 = distToSegment2(car.x, car.y, a.x, a.y, b.x, b.y);
      if (d2 < minD2) minD2 = d2;
    }
    if (minD2 >= halfW * halfW) continue;
    // Past the run's ends (beyond the butt caps)?
    const p0 = track.points[deck.start];
    const p1 = track.points[(deck.start + 1) % n];
    const q0 = track.points[deck.end];
    const q1 = track.points[(deck.end - 1 + n) % n];
    const pastStart = (car.x - p0.x) * (p1.x - p0.x) + (car.y - p0.y) * (p1.y - p0.y) < 0;
    const pastEnd = (car.x - q0.x) * (q0.x - q1.x) + (car.y - q0.y) * (q0.y - q1.y) > 0;
    if (!pastStart && !pastEnd) return true;
  }
  if (track.tunnel && inRange(car.sample, track.tunnel.start, track.tunnel.end)) return true;
  return false;
}

/** Squared distance from (px, py) to the segment (x1, y1)–(x2, y2). */
function distToSegment2(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}

/** Scatter the theme's decorations off the road, clear of the HUD panels. */
function scatterDecor(track, rng, theme) {
  const kinds = theme.decor;
  let tries = 0;
  while (track.decor.length < 90 && tries < 3000) {
    tries++;
    const x = 100 + rng() * 1080;
    const y = 100 + rng() * 560;
    if (KEEP_CLEAR.some((r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h)) continue;
    const s = nearestSample(track, x, y, 0);
    const p = track.points[s];
    if (Math.hypot(p.x - x, p.y - y) < track.halfWidth + 10) continue;
    // Keep off the lava pools and the tunnel approach.
    if (track.lava.some((pool) => Math.hypot(pool.x - x, pool.y - y) < pool.r + 14)) continue;
    track.decor.push({ kind: kinds[Math.floor(rng() * kinds.length)], x, y, s: 0.4 + rng() * 1.4, rot: rng() * Math.PI * 2 });
  }
}

/** Spectators in small groups beside the road at four spots. */
function scatterCrowd(track, rng) {
  const fracs = [0.02, 0.25, 0.5, 0.75];
  for (const frac of fracs) {
    const s = Math.floor(frac * track.count);
    const p = roadPoint(track, s);
    const side = rng() > 0.5 ? 1 : -1;
    const nx = -Math.sin(p.heading);
    const ny = Math.cos(p.heading);
    const group = [];
    const n = 5 + Math.floor(rng() * 4);
    for (let k = 0; k < n; k++) {
      group.push({
        x: p.x + nx * side * (track.halfWidth + 26) + (rng() - 0.5) * 44,
        y: p.y + ny * side * (track.halfWidth + 26) + (rng() - 0.5) * 18,
        phase: rng() * Math.PI * 2,
        color: ['#ff5a3c', '#ffd60a', '#5ac8fa', '#7ee081', '#b388ff'][Math.floor(rng() * 5)],
      });
    }
    track.crowd.push(group);
  }
}
