// DUSTLINE GP v2 — everything the eye sees.
//
// One job: paint the race. Two static layers are pre-rendered once per
// track (the ground + road, and the bridge decks / tunnel roof), then each
// frame draws, in order: base, skid marks, power-up pads, crowd, ghost
// cars (under a deck or the tunnel), deck-level cars, the other cars,
// particles, then the HUD in screen space. The camera is a whole-track
// view in landscape and a follow camera in portrait.
//
// The countdown lights sit ABOVE the start line (the v1 fix, adapted per
// track: computed from the track's start point, not a hard-coded pixel).
// The results HUD is frozen (the race stops stepping, so the view the
// renderer reads is the final state).

import { CAMERA, CARS, DIFFICULTIES, MODES, PHYSICS, THEMES, TRACKS, VIEW } from './config.js';
import { levelOf, roadPoint, underOverlay } from './track.js';
import { touchButtons, touchPressed } from './input.js';

const LAYER_W = 1480;
const LAYER_H = 840;
const OX = 100; // layer offset: track coords -> layer coords
const OY = 60;
const FONT = 'bold 16px "DejaVu Sans", sans-serif';
const FONT_BIG = 'bold 28px "DejaVu Sans", sans-serif';
const FONT_HUGE = 'bold 52px "DejaVu Sans", sans-serif';

function fmtTime(t) {
  if (t === null || t === undefined || !isFinite(t)) return '--:--.--';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}
function fmtGap(gap) {
  if (gap === null || gap === undefined) return '--';
  if (gap === 0) return 'LEADER';
  return `+${gap.toFixed(2)}`;
}

// ---- static layers ----
function makeLayer() {
  const c = document.createElement('canvas');
  c.width = LAYER_W;
  c.height = LAYER_H;
  return c;
}

function paintBase(track, rng) {
  const theme = THEMES[track.theme];
  const c = makeLayer();
  const g = c.getContext('2d');
  // Sky gradient ground.
  const grad = g.createLinearGradient(0, 0, 0, LAYER_H);
  grad.addColorStop(0, theme.bg0);
  grad.addColorStop(0.55, theme.bg1);
  grad.addColorStop(1, theme.bg2);
  g.fillStyle = grad;
  g.fillRect(0, 0, LAYER_W, LAYER_H);
  // Ground speckle.
  g.save();
  g.globalAlpha = 0.12;
  for (let k = 0; k < 900; k++) {
    g.fillStyle = k % 2 ? theme.groundDark : theme.ground;
    g.fillRect(OX + rng() * 1280, OY + rng() * 720, 2 + rng() * 4, 2 + rng() * 4);
  }
  g.restore();
  // The road: a wide stroke of the centreline, then the edge lines.
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.beginPath();
  track.points.forEach((p, i) => {
    if (i === 0) g.moveTo(p.x + OX, p.y + OY);
    else g.lineTo(p.x + OX, p.y + OY);
  });
  g.closePath();
  g.strokeStyle = theme.road;
  g.lineWidth = track.halfWidth * 2;
  g.stroke();
  // Edge lines.
  g.strokeStyle = theme.roadEdge;
  g.lineWidth = 3;
  g.globalAlpha = 0.85;
  g.stroke();
  g.globalAlpha = 1;
  // Centre dashes (skip the tunnel and deck ranges: the roof covers them).
  g.strokeStyle = theme.roadDash;
  g.lineWidth = 3;
  g.setLineDash([26, 34]);
  g.beginPath();
  track.points.forEach((p, i) => {
    if (i === 0) g.moveTo(p.x + OX, p.y + OY);
    else g.lineTo(p.x + OX, p.y + OY);
  });
  g.closePath();
  g.stroke();
  g.setLineDash([]);
  // Chevrons on the two tightest bends. (bend is a Float64Array: map
  // would coerce the [b, i] pairs to NaN — Array.from keeps them arrays.)
  const bends = Array.from(track.bend, (b, i) => [b, i]).sort((a, b) => b[0] - a[0]).slice(0, 2);
  for (const [, i] of bends) {
    const p = roadPoint(track, i);
    g.save();
    g.translate(p.x + OX, p.y + OY);
    g.rotate(p.heading);
    g.fillStyle = theme.accent;
    for (let k = -1; k <= 1; k++) {
      g.beginPath();
      g.moveTo(-14 + k * 22, -16);
      g.lineTo(2 + k * 22, 0);
      g.lineTo(-14 + k * 22, 16);
      g.lineTo(-6 + k * 22, 0);
      g.closePath();
      g.fill();
    }
    g.restore();
  }
  // Start / finish line: a checkered band across the road.
  const sp = roadPoint(track, track.startIndex);
  g.save();
  g.translate(sp.x + OX, sp.y + OY);
  g.rotate(sp.heading);
  for (let r = -1; r <= 1; r++) {
    for (let col = -3; col <= 3; col++) {
      g.fillStyle = (r + col) % 2 === 0 ? '#ffffff' : '#111111';
      g.fillRect(col * 13, r * 13, 13, 13);
    }
  }
  g.restore();
  // Lava pools (T3): glowing orange discs at the road edge.
  for (const pool of track.lava) {
    const px = pool.x + OX;
    const py = pool.y + OY;
    const glow = g.createRadialGradient(px, py, 2, px, py, pool.r + 14);
    glow.addColorStop(0, 'rgba(255, 180, 0, 0.95)');
    glow.addColorStop(0.5, 'rgba(255, 90, 0, 0.75)');
    glow.addColorStop(1, 'rgba(255, 90, 0, 0)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(px, py, pool.r + 14, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ff7a00';
    g.beginPath();
    g.arc(px, py, pool.r * 0.7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffd60a';
    g.beginPath();
    g.arc(px, py, pool.r * 0.35, 0, Math.PI * 2);
    g.fill();
  }
  // Oil slicks: dark glossy ellipses on the road.
  for (const slick of track.oilSlicks) {
    g.save();
    g.translate(slick.x + OX, slick.y + OY);
    g.fillStyle = 'rgba(10, 10, 18, 0.85)';
    g.beginPath();
    g.ellipse(0, 0, slick.r, slick.r * 0.6, 0.4, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(120, 90, 255, 0.35)';
    g.beginPath();
    g.ellipse(-6, -4, slick.r * 0.5, slick.r * 0.28, 0.4, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  // Decorations, per theme kind.
  for (const d of track.decor) {
    g.save();
    g.translate(d.x + OX, d.y + OY);
    g.rotate(d.rot);
    g.scale(d.s, d.s);
    paintDecor(g, d.kind, theme);
    g.restore();
  }
  return c;
}

function paintDecor(g, kind, theme) {
  switch (kind) {
    case 'rock':
      g.fillStyle = '#8a6a4a';
      g.beginPath();
      g.moveTo(-12, 8); g.lineTo(-6, -10); g.lineTo(6, -12); g.lineTo(12, 4); g.lineTo(4, 10);
      g.closePath(); g.fill();
      g.fillStyle = '#a8875f';
      g.beginPath();
      g.moveTo(-6, -10); g.lineTo(6, -12); g.lineTo(8, -2); g.lineTo(-4, -2);
      g.closePath(); g.fill();
      break;
    case 'cactus':
      g.fillStyle = '#3f7a3a';
      g.fillRect(-3, -14, 6, 24);
      g.fillRect(-11, -6, 5, 4); g.fillRect(-11, -6, 5, 12);
      g.fillRect(6, -2, 5, 4); g.fillRect(6, -2, 5, 10);
      g.fillStyle = '#ff5a8a';
      g.beginPath(); g.arc(0, -15, 3, 0, Math.PI * 2); g.fill();
      break;
    case 'tires':
      g.strokeStyle = '#222222'; g.lineWidth = 5;
      g.beginPath(); g.arc(-6, 0, 8, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.arc(7, 3, 8, 0, Math.PI * 2); g.stroke();
      break;
    case 'bones':
      g.strokeStyle = '#efe8d8'; g.lineWidth = 3; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-10, 4); g.lineTo(10, -4); g.moveTo(-8, -6); g.lineTo(8, 6); g.stroke();
      break;
    case 'billboard': {
      g.fillStyle = '#0d1230';
      g.fillRect(-13, -20, 26, 40);
      g.strokeStyle = theme.accent2; g.lineWidth = 2;
      g.strokeRect(-13, -20, 26, 40);
      g.fillStyle = theme.accent;
      g.fillRect(-9, -14, 18, 5);
      g.fillRect(-9, -5, 12, 4);
      g.fillRect(-9, 3, 15, 4);
      break;
    }
    case 'pylon':
      g.fillStyle = theme.accent;
      g.beginPath(); g.arc(0, 0, 5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = theme.accent; g.globalAlpha = 0.4; g.lineWidth = 2;
      g.beginPath(); g.arc(0, 0, 10, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1;
      break;
    case 'grid':
      g.fillStyle = '#141a30';
      g.fillRect(-8, -8, 16, 16);
      g.strokeStyle = theme.accent2; g.lineWidth = 1.5;
      g.strokeRect(-8, -8, 16, 16);
      break;
    case 'obsidian':
      g.fillStyle = '#0d0a08';
      g.beginPath();
      g.moveTo(-12, 8); g.lineTo(-8, -12); g.lineTo(4, -14); g.lineTo(12, 2); g.lineTo(6, 10);
      g.closePath(); g.fill();
      g.strokeStyle = '#ff5a00'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(-6, -8); g.lineTo(2, 2); g.lineTo(8, -4); g.stroke();
      break;
    case 'crack':
      g.strokeStyle = '#ff5a00'; g.lineWidth = 2.5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-12, -4); g.lineTo(-2, 0); g.lineTo(4, -6); g.lineTo(12, 2); g.stroke();
      g.strokeStyle = '#ffd60a'; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(-12, -4); g.lineTo(-2, 0); g.lineTo(4, -6); g.stroke();
      break;
    case 'ember':
      g.fillStyle = '#ff5a00';
      g.beginPath(); g.arc(0, 0, 3.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffd60a';
      g.beginPath(); g.arc(0, 0, 1.8, 0, Math.PI * 2); g.fill();
      break;
    default:
      break;
  }
}

/** The overlay layer: bridge deck slabs + the neon tunnel roof. */
function paintOverlay(track) {
  const theme = THEMES[track.theme];
  const c = makeLayer();
  const g = c.getContext('2d');
  for (const deck of track.decks) {
    // The deck is a band following the over-pass run — a bridge deck, not
    // a floating disc. The old circle read as a magnifier: a big brown
    // disc with a short diagonal road inside it. The band is a thick
    // stroke of the run polyline (round joins, butt caps, so the slab and
    // the road end at the same points and the road continues seamlessly),
    // with a white edge for the rails and a drop shadow.
    const span = (deck.end - deck.start + track.count) % track.count;
    const roadPath = () => {
      g.beginPath();
      for (let k = 0; k <= span; k++) {
        const p = track.points[(deck.start + k) % track.count];
        if (k === 0) g.moveTo(p.x + OX, p.y + OY);
        else g.lineTo(p.x + OX, p.y + OY);
      }
    };
    const slabW = track.halfWidth * 2 + 40;
    g.lineJoin = 'round';
    g.lineCap = 'butt';
    // Shadow, offset down-right.
    g.save();
    g.translate(6, 10);
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = slabW;
    roadPath();
    g.stroke();
    g.restore();
    // White edge (the rails), then the slab.
    g.strokeStyle = '#f5f5f5';
    g.lineWidth = slabW + 8;
    roadPath();
    g.stroke();
    g.strokeStyle = track.theme === 'lava' ? '#3a2a22' : '#6a5a4a';
    g.lineWidth = slabW;
    roadPath();
    g.stroke();
    // The road across the deck, following the over-pass centreline.
    g.strokeStyle = theme.road;
    g.lineWidth = track.halfWidth * 2;
    roadPath();
    g.stroke();
    g.strokeStyle = theme.roadDash;
    g.lineWidth = 3;
    g.setLineDash([18, 22]);
    roadPath();
    g.stroke();
    g.setLineDash([]);
  }
  if (track.tunnel) {
    // A dark roof over the road, with neon edge strips (T2).
    const t = track.tunnel;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.beginPath();
    for (let i = 0; i <= 64; i++) {
      const s = t.start + ((t.end - t.start + track.count) % track.count) * (i / 64);
      const p = track.points[Math.round(s) % track.count];
      if (i === 0) g.moveTo(p.x + OX, p.y + OY);
      else g.lineTo(p.x + OX, p.y + OY);
    }
    g.strokeStyle = '#05060f';
    g.lineWidth = track.halfWidth * 2 + 14;
    g.stroke();
    g.strokeStyle = '#00e5ff';
    g.lineWidth = 3;
    g.globalAlpha = 0.9;
    g.stroke();
    g.strokeStyle = '#ff2ea6';
    g.globalAlpha = 0.5;
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i <= 64; i++) {
      const s = t.start + ((t.end - t.start + track.count) % track.count) * (i / 64);
      const p = track.points[Math.round(s) % track.count];
      if (i === 0) g.moveTo(p.x + OX, p.y + OY);
      else g.lineTo(p.x + OX, p.y + OY);
    }
    g.stroke();
    g.globalAlpha = 1;
    // "TUNNEL" label on the roof.
    const span = (t.end - t.start + track.count) % track.count;
    const mid = track.points[(t.start + Math.round(span / 2)) % track.count];
    g.save();
    g.translate(mid.x + OX, mid.y + OY);
    g.fillStyle = '#00e5ff';
    g.font = 'bold 13px "DejaVu Sans", sans-serif';
    g.textAlign = 'center';
    g.fillText('T U N N E L', 0, -track.halfWidth - 12);
    g.restore();
  }
  return c;
}

// ---- the renderer ----
export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const layers = {}; // track id -> { base, overlay }
  // Name labels collected by drawCar each frame, drawn de-collided by
  // drawLabels after all cars (see item 2 of the visual fix round).
  const labels = [];
  let vw = VIEW.width;
  let vh = VIEW.height;
  let portrait = false;

  function getLayers(track, rng) {
    if (!layers[track.id]) {
      layers[track.id] = { base: paintBase(track, rng), overlay: paintOverlay(track) };
    }
    return layers[track.id];
  }

  function resize(isPortrait) {
    portrait = isPortrait;
    if (portrait) {
      canvas.width = 720;
      canvas.height = 1280;
      vw = 720;
      vh = 1280;
    } else {
      canvas.width = VIEW.width;
      canvas.height = VIEW.height;
      vw = VIEW.width;
      vh = VIEW.height;
    }
  }

  function draw(view) {
    const g = ctx;
    const track = view.track;
    const theme = THEMES[view.theme];
    const { base, overlay } = getLayers(track, view.rng || Math.random);
    const player = view.player;
    const speedNorm = Math.min(1, Math.abs(player.speed) / player.topSpeed);

    // ---- camera ----
    let focusX;
    let focusY;
    let zoom;
    if (portrait) {
      zoom = 1.7;
      focusX = player.x + OX + Math.cos(player.heading) * 120;
      focusY = player.y + OY + Math.sin(player.heading) * 120;
      const halfW = vw / zoom / 2;
      const halfH = vh / zoom / 2;
      focusX = Math.max(halfW, Math.min(LAYER_W - halfW, focusX));
      focusY = Math.max(halfH, Math.min(LAYER_H - halfH, focusY));
    } else {
      zoom = CAMERA.zoomNear + (CAMERA.zoomFar - CAMERA.zoomNear) * speedNorm;
      focusX = 740 + (player.x + OX - 740) * 0.15;
      focusY = 420 + (player.y + OY - 420) * 0.15;
      focusX = Math.max(710, Math.min(770, focusX));
      focusY = Math.max(390, Math.min(450, focusY));
    }
    // Trauma shake: summed sines, decaying.
    const t = performance.now() / 1000;
    const sh = view.trauma * CAMERA.shakeMax;
    const shX = sh * (Math.sin(t * 47) * 0.6 + Math.sin(t * 31) * 0.4);
    const shY = sh * (Math.cos(t * 39) * 0.6 + Math.sin(t * 53) * 0.4);
    const cam = { focusX, focusY, zoom };

    g.save();
    g.fillStyle = theme.bg2;
    g.fillRect(0, 0, vw, vh);
    g.translate(vw / 2, vh / 2);
    g.scale(zoom, zoom);
    g.translate(-focusX + shX, -focusY + shY);

    // ---- world ----
    g.drawImage(base, 0, 0);
    // Skid marks.
    g.save();
    g.globalAlpha = 0.5;
    g.fillStyle = '#1a1a1a';
    for (const s of view.skid) {
      g.save();
      g.translate(s.x + OX, s.y + OY);
      g.rotate(s.heading);
      g.fillRect(-14, -8, 28, 3);
      g.fillRect(-14, 5, 28, 3);
      g.restore();
    }
    g.restore();
    // Power-up pads (live ones pulse; taken ones are dim and count down).
    for (const pad of track.powerPads) {
      const pulse = 1 + Math.sin(t * 5) * 0.15;
      g.save();
      g.translate(pad.x + OX, pad.y + OY);
      g.globalAlpha = pad.taken > 0 ? 0.25 : 1;
      g.fillStyle = pad.type === 'nitro' ? '#00e5ff' : '#ffd60a';
      g.beginPath();
      g.arc(0, 0, 20 * pulse, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#0b0e1a';
      g.beginPath();
      g.arc(0, 0, 14 * pulse, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = pad.type === 'nitro' ? '#00e5ff' : '#ffd60a';
      g.font = 'bold 15px "DejaVu Sans", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(pad.type === 'nitro' ? 'N' : 'S', 0, 1);
      g.restore();
    }
    // Crowd: dots that bounce higher when cheering.
    for (const group of track.crowd) {
      for (const fan of group) {
        const bounce = Math.abs(Math.sin(t * 6 + fan.phase)) * 6 * view.crowdCheer;
        g.fillStyle = fan.color;
        g.beginPath();
        g.arc(fan.x + OX, fan.y + OY - bounce, 4, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.drawImage(overlay, 0, 0);
    // Cars: ghosts (under a deck / the tunnel), then deck-level, then the rest.
    labels.length = 0;
    const ghosts = [];
    const onDeck = [];
    const normal = [];
    for (const car of view.cars) {
      if (underOverlay(track, car)) ghosts.push(car);
      else if (levelOf(track, Math.round(car.sample)) === 1) onDeck.push(car);
      else normal.push(car);
    }
    for (const car of ghosts) drawCar(g, car, view, { ghost: true });
    for (const car of onDeck) drawCar(g, car, view, {});
    for (const car of normal) drawCar(g, car, view, {});
    // Name labels, de-collided — only while racing. On the title /
    // countdown grid the cars are parked bumper to bumper and the tower
    // + minimap already name them; labels there only pile up.
    if (view.screen === 'play') drawLabels(g, view);
    // Particles.
    for (const p of view.particles) {
      g.save();
      g.globalAlpha = Math.max(0, p.life / p.maxLife);
      g.translate(p.x + OX, p.y + OY);
      if (p.kind === 'rain') {
        g.strokeStyle = p.color;
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(-4, 16);
        g.stroke();
      } else if (p.kind === 'confetti') {
        g.rotate(p.rot);
        g.fillStyle = p.color;
        g.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      } else {
        g.fillStyle = p.color;
        g.beginPath();
        g.arc(0, 0, p.size, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    }
    // Speed lines: only when fast, stronger with speed.
    if (speedNorm > 0.6 && view.screen === 'play') {
      const n = Math.round((speedNorm - 0.6) * 30);
      g.save();
      g.strokeStyle = 'rgba(255,255,255,0.5)';
      g.lineWidth = 2;
      for (let k = 0; k < n; k++) {
        const a = (k * 137.5 * Math.PI) / 180;
        const r0 = 240 + (k % 5) * 40;
        const r1 = r0 + 60 + speedNorm * 80;
        const cx = player.x + OX;
        const cy = player.y + OY;
        g.beginPath();
        g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        g.stroke();
      }
      g.restore();
    }
    g.restore();

    // ---- HUD (screen space) ----
    if (view.screen === 'title') drawTitle(g, view);
    else if (view.screen === 'results') { drawHUD(g, view); drawResults(g, view); }
    else if (view.screen === 'champ') drawChamp(g, view);
    else if (view.screen === 'paused') { drawHUD(g, view); drawPaused(g, view); }
    else {
      drawHUD(g, view);
      if (view.screen === 'countdown') drawCountdown(g, view, cam);
    }
    if (view.touchVisible) drawTouch(g, view);
    if (view.debug) drawDebug(g, view);
  }

  // ---- one car ----
  function drawCar(g, car, view, opts) {
    const x = car.x + OX;
    const y = car.y + OY;
    // Motion blur (the rolling cover shot): ghost copies at the trail.
    if (view.motionBlur && car.trail && car.trail.length >= 2) {
      g.save();
      g.globalAlpha = 0.22;
      drawCarBody(g, car, car.trail[1].x + OX, car.trail[1].y + OY, car.heading);
      g.globalAlpha = 0.12;
      drawCarBody(g, car, car.trail[0].x + OX, car.trail[0].y + OY, car.heading);
      g.restore();
    }
    if (opts.ghost) {
      g.save();
      g.globalAlpha = 0.38;
      drawCarBody(g, car, x, y, car.heading);
      // A white ring so the ghost is readable under the deck.
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, 20, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    } else {
      drawCarBody(g, car, x, y, car.heading);
    }
    const isPlayer = car === view.player;
    if (isPlayer) {
      // White outline + ring + arrow above the car.
      g.save();
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(x, y, 22, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(x, y - 34);
      g.lineTo(x - 7, y - 24);
      g.lineTo(x + 7, y - 24);
      g.closePath();
      g.fill();
      g.restore();
      // The player's label is collected for the label pass (a fixed
      // anchor there, so rivals never cover it).
      labels.push({ x, y, name: 'YOU', dist: 0, isPlayer: true });
    } else {
      // A rival's name is collected for the label pass (drawLabels):
      // near the player only, never for a ghost under a deck (its label
      // would float on the deck, not on the car).
      const d = Math.hypot(car.x - view.player.x, car.y - view.player.y);
      if (d < 240 && !opts.ghost) {
        labels.push({ x, y, name: car.name, dist: d, isPlayer: false });
      }
    }
    // Shield ring.
    if (car.shield > 0) {
      g.save();
      g.strokeStyle = 'rgba(0, 229, 255, 0.9)';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(x, y, 26 + Math.sin(performance.now() / 150) * 2, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
  }

  function drawCarBody(g, car, x, y, heading) {
    g.save();
    g.translate(x, y);
    g.rotate(heading);
    // Shadow.
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath();
    g.ellipse(2, 3, 18, 11, 0, 0, Math.PI * 2);
    g.fill();
    // Body by shape.
    g.fillStyle = car.color;
    g.beginPath();
    if (car.shape === 'wedge') {
      g.moveTo(18, 0); g.lineTo(-12, -10); g.lineTo(-16, -6); g.lineTo(-16, 6); g.lineTo(-12, 10);
    } else if (car.shape === 'round') {
      g.ellipse(0, 0, 17, 11, 0, 0, Math.PI * 2);
    } else {
      g.rect(-16, -10, 32, 20);
    }
    g.closePath();
    g.fill();
    // Roof (a lighter panel) + the big number on it.
    g.fillStyle = car.roof;
    g.beginPath();
    g.ellipse(-2, 0, 9, 7, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#111111';
    g.font = 'bold 11px "DejaVu Sans", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(car.number), -2, 0.5);
    // Spoiler by type.
    g.fillStyle = '#111111';
    if (car.spoiler === 'wing') {
      g.fillRect(-19, -12, 4, 24);
    } else if (car.spoiler === 'fin') {
      g.beginPath();
      g.moveTo(-16, 0); g.lineTo(-22, -6); g.lineTo(-22, 6);
      g.closePath(); g.fill();
    } else {
      g.fillRect(-19, -13, 4, 8);
      g.fillRect(-19, 5, 4, 8);
    }
    // Headlights.
    g.fillStyle = '#fff8c8';
    g.fillRect(14, -8, 3, 4);
    g.fillRect(14, 4, 3, 4);
    g.restore();
  }

  // ---- name labels, de-collided ----
  //
  // The old code drew each rival's name right above its car, so a bunch
  // read as one unreadable stack (VEX / NOVA / RUE / ASH / KAI piled on
  // each other in the cover shot). Here the nearest 5 rivals + the player
  // are placed top-first: a label is pushed up until it clears the ones
  // already placed (with a leader line to its car), or hidden when it
  // would have to float too far away. Names stay in the tower + minimap.
  function drawLabels(g, view) {
    g.save();
    g.font = 'bold 11px "DejaVu Sans", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    const placed = [];
    const overlaps = (r) => placed.some((p) =>
      r.x0 < p.x1 + 2 && r.x1 > p.x0 - 2 && r.y0 < p.y1 + 2 && r.y1 > p.y0 - 2);
    // The player's label is fixed: a pill above the arrow, the anchor
    // every rival label must clear. It is always drawn.
    const playerLabel = labels.find((l) => l.isPlayer);
    if (playerLabel) {
      const w = g.measureText('YOU').width + 10;
      const rect = {
        x0: playerLabel.x - w / 2, x1: playerLabel.x + w / 2,
        y0: playerLabel.y - 52, y1: playerLabel.y - 37,
      };
      drawLabelPill(g, 'YOU', playerLabel.x, rect);
      placed.push(rect);
    }
    // Nearest 5 rivals, placed top-first so the upper labels keep their
    // natural spot and the lower ones stack above their cars.
    const rivals = labels
      .filter((l) => !l.isPlayer)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 5)
      .sort((a, b) => a.y - b.y);
    for (const l of rivals) {
      const w = g.measureText(l.name).width + 10;
      const rect = { x0: l.x - w / 2, x1: l.x + w / 2, y0: l.y - 36, y1: l.y - 21 };
      let shifts = 0;
      while (overlaps(rect) && shifts < 4) {
        rect.y0 -= 17;
        rect.y1 -= 17;
        shifts++;
      }
      // Hidden when it still collides, or would float > 60px from its car.
      if (overlaps(rect) || (l.y - 21) - rect.y1 > 60) continue;
      drawLabelPill(g, l.name, l.x, rect);
      // A leader line when the label had to move away from its car.
      if (rect.y1 < l.y - 25) {
        g.strokeStyle = 'rgba(255,255,255,0.6)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(l.x, rect.y1);
        g.lineTo(l.x, l.y - 22);
        g.stroke();
      }
      placed.push(rect);
    }
    g.restore();
  }

  function drawLabelPill(g, text, x, rect) {
    g.fillStyle = 'rgba(0,0,0,0.65)';
    g.fillRect(rect.x0, rect.y0, rect.x1 - rect.x0, rect.y1 - rect.y0);
    g.fillStyle = '#ffffff';
    g.fillText(text, x, rect.y1 - 3);
  }

  // ---- HUD ----
  function panel(g, x, y, w, h, alpha) {
    g.fillStyle = `rgba(8, 10, 18, ${alpha === undefined ? 0.72 : alpha})`;
    g.fillRect(x, y, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = 1;
    g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  function drawHUD(g, view) {
    if (view.portrait) drawHUDPortrait(g, view);
    else drawHUDLandscape(g, view);
    // Popup and banner are small pills now, not full-size stroked text:
    // the old 28px gold OIL SLICK! sat on the road under the top bar and
    // the 52px banner filled the middle of the frame — both dominated
    // every screenshot they landed in.
    if (view.popup) {
      g.save();
      g.font = 'bold 16px "DejaVu Sans", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const w = g.measureText(view.popup.text).width + 28;
      const cx = vw / 2;
      // Bottom centre, clear of the touch buttons (landscape: the bottom
      // row is at the corners; portrait: buttons start at y=912).
      const cy = view.portrait ? vh - 420 : vh - 92;
      g.fillStyle = 'rgba(8, 10, 18, 0.85)';
      g.beginPath();
      g.roundRect(cx - w / 2, cy - 16, w, 32, 16);
      g.fill();
      g.strokeStyle = 'rgba(255, 214, 10, 0.45)';
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = '#ffd60a';
      g.fillText(view.popup.text, cx, cy + 1);
      g.restore();
    }
    if (view.banner) {
      g.save();
      g.font = 'bold 26px "DejaVu Sans", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const w = g.measureText(view.banner.text).width + 36;
      const cx = vw / 2;
      const cy = view.portrait ? 700 : vh / 2 - 10;
      g.fillStyle = 'rgba(8, 10, 18, 0.85)';
      g.beginPath();
      g.roundRect(cx - w / 2, cy - 22, w, 44, 22);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 1;
      g.stroke();
      g.fillStyle = '#ffffff';
      g.fillText(view.banner.text, cx, cy + 1);
      g.restore();
    }
  }

  function drawHUDLandscape(g, view) {
    const player = view.player;
    const pos = view.order.findIndex((e) => e.car === player) + 1;
    const speed = Math.round(Math.abs(view.displaySpeed !== undefined ? view.displaySpeed : player.speed));
    // Top bar.
    panel(g, 8, 8, vw - 16, 56, 0.72);
    g.fillStyle = '#ffffff';
    g.font = FONT;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(`LAP ${Math.min(player.lap, view.laps)}/${view.laps}`, 20, 26);
    g.fillText(`POS ${pos}/${view.cars.length}`, 130, 26);
    g.font = FONT_BIG;
    g.fillText(`${speed}`, 250, 26);
    g.font = FONT;
    g.fillText('km/h', 315, 28);
    // Nitro bar (line 1) + label (line 2). Kept clear of the track-info
    // line: the longest info line ends before x=520, the label starts at 560.
    const nx = 560;
    const nw = 140;
    g.fillStyle = 'rgba(255,255,255,0.2)';
    g.fillRect(nx, 18, nw, 16);
    g.fillStyle = player.overdrive > 0 ? '#ff2ea6' : '#00e5ff';
    g.fillRect(nx, 18, nw * (player.nitro / PHYSICS.nitroMax), 16);
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.strokeRect(nx + 0.5, 18.5, nw - 1, 15);
    g.fillStyle = '#ffffff';
    g.fillText('NITRO', nx, 48);
    // COMBO sits right of OVERDRIVE when that is showing: the two were
    // drawn at fixed x and collided (OVERDRIVE!COMBO x6). Measure the
    // OVERDRIVE text and place COMBO after it with a gap.
    let comboX = 740;
    if (player.overdrive > 0) {
      g.fillStyle = '#ff2ea6';
      g.fillText('OVERDRIVE!', nx + 70, 48);
      comboX = nx + 70 + g.measureText('OVERDRIVE!').width + 16;
    }
    g.fillStyle = '#ffffff';
    g.fillText(`DRIFT ${Math.round(player.driftScore)}`, 740, 26);
    if (player.driftCombo > 0) {
      g.fillStyle = '#ffd60a';
      g.fillText(`COMBO x${player.driftCombo + 1}`, comboX, 48);
    }
    if (player.shield > 0) {
      g.fillStyle = '#00e5ff';
      g.fillText(`SHIELD ${player.shield.toFixed(1)}s`, 900, 48);
    }
    // LAP TIME is the RUNNING lap (never blank mid-race): the time since
    // the current lap started. Completed laps live in the LAP TIMES panel.
    const lapTime = Math.max(0, view.time - (player.lapStart || 0));
    g.fillStyle = '#ffffff';
    g.fillText(`LAP TIME ${fmtTime(lapTime)}`, 900, 26);
    g.fillText(`TIME ${fmtTime(view.time)}`, 1070, 26);
    // Second line: track · mode · difficulty · championship. Short on
    // purpose — it must end before the NITRO label at x=560.
    g.fillStyle = '#ffd60a';
    let line = `${view.trackName} · ${view.modeName} · ${view.diffName}`;
    if (view.champ) {
      const myPts = view.champ.points[0];
      line += ` · PTS ${myPts} · R${Math.min(view.champ.round + 1, 3)}/3`;
    }
    g.fillText(line, 20, 52);
    // Position tower — moved up and narrowed (was 806,236,252,262): its
    // old bottom edge sat on the lower road on Canyon and its right edge
    // touched the right-hand road; the new box sits in the loop interior
    // with road visible on all three sides.
    const tx = 806;
    const ty = 196;
    panel(g, tx, ty, 232, 236, 0.72);
    g.fillStyle = '#ffd60a';
    g.font = FONT;
    g.fillText('POSITIONS', tx + 12, ty + 18);
    view.order.forEach((entry, i) => {
      const y = ty + 44 + i * 26;
      const isPlayer = entry.car === player;
      if (isPlayer) {
        g.fillStyle = 'rgba(255, 214, 10, 0.25)';
        g.fillRect(tx + 4, y - 11, 224, 24);
      }
      g.fillStyle = entry.car.color;
      g.fillRect(tx + 12, y - 7, 12, 12);
      g.fillStyle = '#ffffff';
      g.fillText(`${i + 1}`, tx + 30, y);
      g.fillText(entry.car.name, tx + 52, y);
      g.fillText(fmtGap(entry.gap), tx + 150, y);
    });
    // Minimap.
    drawMinimap(g, view, 222, 236, 180, 150);
    // Lap times — never an empty box: the running lap is always shown
    // (gold, with a ►), then the last completed laps, then the best.
    // (The old code listed only completed laps — empty until lap 1
    // finished — and labelled them L-2/L-1/L0 for the first three laps.)
    panel(g, 222, 398, 180, 120, 0.72);
    g.fillStyle = '#ffd60a';
    g.fillText('LAP TIMES', 234, 416);
    const lapRows = [];
    const completed = player.lapTimes.slice(-2);
    completed.forEach((t, i) => {
      const lapNo = player.lapTimes.length - completed.length + 1 + i;
      lapRows.push({ text: `L${lapNo}  ${fmtTime(t)}`, color: '#ffffff' });
    });
    lapRows.push({
      text: `L${Math.min(player.lap, view.laps)}  ${fmtTime(Math.max(0, view.time - (player.lapStart || 0)))} ►`,
      color: '#ffd60a',
    });
    if (view.bestLap !== null) lapRows.push({ text: `BEST ${fmtTime(view.bestLap)}`, color: '#7ee081' });
    lapRows.slice(0, 4).forEach((row, i) => {
      g.fillStyle = row.color;
      g.fillText(row.text, 234, 440 + i * 20);
    });
  }

  function drawHUDPortrait(g, view) {
    const player = view.player;
    const pos = view.order.findIndex((e) => e.car === player) + 1;
    const speed = Math.round(Math.abs(view.displaySpeed !== undefined ? view.displaySpeed : player.speed));
    // Top bar: SPEED huge, LAP + POS.
    panel(g, 8, 8, vw - 16, 110, 0.72);
    g.fillStyle = '#ffffff';
    g.font = 'bold 64px "DejaVu Sans", sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(`${speed}`, 24, 62);
    g.font = FONT;
    g.fillText('km/h', 200, 78);
    g.font = FONT_BIG;
    g.textAlign = 'right';
    g.fillText(`LAP ${Math.min(player.lap, view.laps)}/${view.laps}`, vw - 24, 44);
    g.fillText(`POS ${pos}/${view.cars.length}`, vw - 24, 82);
    g.textAlign = 'left';
    // Nitro bar (full width, big).
    g.fillStyle = 'rgba(255,255,255,0.2)';
    g.fillRect(8, 126, vw - 16, 26);
    g.fillStyle = player.overdrive > 0 ? '#ff2ea6' : '#00e5ff';
    g.fillRect(8, 126, (vw - 16) * (player.nitro / PHYSICS.nitroMax), 26);
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.strokeRect(8.5, 126.5, vw - 17, 25);
    g.fillStyle = '#ffffff';
    g.font = FONT;
    g.fillText('NITRO', 16, 142);
    if (player.overdrive > 0) {
      g.fillStyle = '#ff2ea6';
      g.fillText('OVERDRIVE!', 100, 142);
    }
    if (player.driftCombo > 0) {
      g.fillStyle = '#ffd60a';
      g.fillText(`COMBO x${player.driftCombo + 1}`, 260, 142);
    }
    if (player.shield > 0) {
      g.fillStyle = '#00e5ff';
      g.fillText(`SHIELD ${player.shield.toFixed(1)}s`, 430, 142);
    }
    // Second line: track · mode · weather.
    g.fillStyle = '#ffd60a';
    g.fillText(`${view.trackName} · ${view.modeName} · ${view.weather.name}`, 16, 168);
    if (view.champ) {
      g.fillText(`PTS ${view.champ.points[0]} · ROUND ${Math.min(view.champ.round + 1, 3)}/3`, 16, 190);
    }
    // Minimap (zoomed) + compact tower.
    drawMinimap(g, view, 16, 210, 320, 240);
    panel(g, 352, 210, 352, 240, 0.72);
    g.fillStyle = '#ffd60a';
    g.font = FONT;
    g.fillText('POSITIONS', 364, 228);
    const rows = view.order.slice(0, 3).concat(view.order.filter((e) => e.car === player && view.order.indexOf(e) >= 3));
    rows.forEach((entry, i) => {
      const y = 254 + i * 30;
      const rank = view.order.indexOf(entry) + 1;
      if (entry.car === player) {
        g.fillStyle = 'rgba(255, 214, 10, 0.25)';
        g.fillRect(356, y - 13, 344, 28);
      }
      g.fillStyle = entry.car.color;
      g.fillRect(364, y - 8, 14, 14);
      g.fillStyle = '#ffffff';
      g.fillText(`${rank}`, 384, y);
      g.fillText(entry.car.name, 410, y);
      g.fillText(fmtGap(entry.gap), 560, y);
    });
    // Lap times — same rule as landscape: the running lap is always
    // shown, so the panel is never an empty box.
    panel(g, 16, 470, 320, 150, 0.72);
    g.fillStyle = '#ffd60a';
    g.fillText('LAP TIMES', 28, 488);
    const lapRowsP = [];
    const completedP = player.lapTimes.slice(-2);
    completedP.forEach((t, i) => {
      const lapNo = player.lapTimes.length - completedP.length + 1 + i;
      lapRowsP.push({ text: `L${lapNo}  ${fmtTime(t)}`, color: '#ffffff' });
    });
    lapRowsP.push({
      text: `L${Math.min(player.lap, view.laps)}  ${fmtTime(Math.max(0, view.time - (player.lapStart || 0)))} ►`,
      color: '#ffd60a',
    });
    if (view.bestLap !== null) lapRowsP.push({ text: `BEST ${fmtTime(view.bestLap)}`, color: '#7ee081' });
    lapRowsP.slice(0, 4).forEach((row, i) => {
      g.fillStyle = row.color;
      g.fillText(row.text, 28, 512 + i * 22);
    });
  }

  function drawMinimap(g, view, x, y, w, h) {
    const track = view.track;
    panel(g, x, y, w, h, 0.72);
    // The track's bounds, scaled to fit the panel.
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of track.points) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    const pad = 14;
    const sx = (w - pad * 2) / (maxX - minX);
    const sy = (h - pad * 2) / (maxY - minY);
    const s = Math.min(sx, sy);
    const ox = x + pad + ((w - pad * 2) - (maxX - minX) * s) / 2;
    const oy = y + pad + ((h - pad * 2) - (maxY - minY) * s) / 2;
    const mx = (px) => ox + (px - minX) * s;
    const my = (py) => oy + (py - minY) * s;
    g.strokeStyle = THEMES[view.theme].roadEdge;
    g.lineWidth = 2;
    g.beginPath();
    track.points.forEach((p, i) => {
      if (i === 0) g.moveTo(mx(p.x), my(p.y));
      else g.lineTo(mx(p.x), my(p.y));
    });
    g.closePath();
    g.stroke();
    // Cars: the player's number next to a white dot, rivals as coloured dots.
    for (const car of view.cars) {
      g.fillStyle = car.color;
      g.beginPath();
      g.arc(mx(car.x), my(car.y), car === view.player ? 5 : 4, 0, Math.PI * 2);
      g.fill();
      if (car === view.player) {
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(mx(car.x), my(car.y), 7, 0, Math.PI * 2);
        g.stroke();
      } else {
        g.fillStyle = '#ffffff';
        g.font = 'bold 9px "DejaVu Sans", sans-serif';
        g.textAlign = 'left';
        g.fillText(String(car.number), mx(car.x) + 5, my(car.y) + 3);
      }
    }
  }

  // ---- title screen ----
  function drawTitle(g, view) {
    g.fillStyle = 'rgba(5, 8, 16, 0.55)';
    g.fillRect(0, 0, vw, vh);
    const menu = view.menu;
    if (view.portrait) {
      g.fillStyle = '#ffd60a';
      g.font = 'bold 64px "DejaVu Sans", sans-serif';
      g.textAlign = 'center';
      g.fillText('DUSTLINE GP', vw / 2, 90);
      g.fillStyle = '#ffffff';
      g.font = FONT;
      g.fillText('3 TRACKS · CHAMPIONSHIP · DRIFT TO CHARGE NITRO', vw / 2, 126);
      const rows = [
        ['TRACK', TRACKS.map((t) => t.name)],
        ['MODE', MODES.map((m) => m.name)],
        ['DIFFICULTY', DIFFICULTIES.map((d) => d.name)],
        ['CAR', CARS.map((c) => c.name)],
      ];
      const sel = [menu.track, menu.mode, menu.diff, menu.car];
      rows.forEach(([label, opts], r) => {
        const y = 180 + r * 92;
        g.fillStyle = menu.row === r ? '#ffd60a' : '#ffffff';
        g.font = FONT;
        g.textAlign = 'left';
        g.fillText(label, 24, y);
        opts.forEach((opt, k) => {
          const bx = 24 + k * 220;
          const bw = 208;
          if (sel[r] === k) {
            g.fillStyle = '#ffd60a';
            g.fillRect(bx, y + 12, bw, 44);
            g.fillStyle = '#111111';
          } else {
            g.fillStyle = 'rgba(255,255,255,0.14)';
            g.fillRect(bx, y + 12, bw, 44);
            g.fillStyle = '#ffffff';
          }
          g.font = 'bold 15px "DejaVu Sans", sans-serif';
          g.textAlign = 'center';
          g.fillText(opt, bx + bw / 2, y + 40);
        });
      });
      g.textAlign = 'left';
      drawCarCard(g, CARS[menu.car], 24, 580, 672, 210, true);
      drawBoard(g, view, 24, 810, 672, 190);
      g.fillStyle = '#ffffff';
      g.font = FONT;
      g.textAlign = 'center';
      g.fillText('ARROWS move · SPACE race · M mute', vw / 2, 1040);
      return;
    }
    g.fillStyle = '#ffd60a';
    g.font = FONT_HUGE;
    g.textAlign = 'center';
    g.fillText('DUSTLINE GP', vw / 2, 78);
    g.fillStyle = '#ffffff';
    g.font = FONT;
    g.fillText('3 TRACKS · CHAMPIONSHIP · DRIFT TO CHARGE NITRO', vw / 2, 112);
    const rows = [
      ['TRACK', TRACKS.map((t) => t.name)],
      ['MODE', MODES.map((m) => m.name)],
      ['DIFFICULTY', DIFFICULTIES.map((d) => d.name)],
      ['CAR', CARS.map((c) => c.name)],
    ];
    const sel = [menu.track, menu.mode, menu.diff, menu.car];
    rows.forEach(([label, opts], r) => {
      const y = 168 + r * 62;
      const isRow = menu.row === r;
      g.fillStyle = isRow ? '#ffd60a' : '#ffffff';
      g.font = FONT;
      g.textAlign = 'left';
      g.fillText(label, 80, y);
      if (isRow) {
        g.strokeStyle = '#ffd60a';
        g.lineWidth = 2;
        g.strokeRect(70, y - 20, 610, 44);
      }
      opts.forEach((opt, k) => {
        const bx = 220 + k * 150;
        const bw = 140;
        if (sel[r] === k) {
          g.fillStyle = '#ffd60a';
          g.fillRect(bx, y - 16, bw, 32);
          g.fillStyle = '#111111';
        } else {
          g.fillStyle = 'rgba(255,255,255,0.14)';
          g.fillRect(bx, y - 16, bw, 32);
          g.fillStyle = '#ffffff';
        }
        g.font = 'bold 13px "DejaVu Sans", sans-serif';
        g.textAlign = 'center';
        g.fillText(opt, bx + bw / 2, y + 6);
      });
    });
    // Car cards on the right.
    CARS.forEach((car, k) => {
      drawCarCard(g, car, 700 + k * 190, 150, 176, 250, menu.car === k);
    });
    drawBoard(g, view, 80, 450, 520, 190);
    g.fillStyle = '#ffffff';
    g.font = FONT;
    g.textAlign = 'center';
    g.fillText('ARROWS move · LEFT/RIGHT change · SPACE race · M mute · R restart', vw / 2, 688);
  }

  function drawCarCard(g, car, x, y, w, h, selected) {
    panel(g, x, y, w, h, selected ? 0.85 : 0.6);
    if (selected) {
      g.strokeStyle = '#ffd60a';
      g.lineWidth = 3;
      g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    }
    // The car, drawn big.
    const fake = { ...car, x: 0, y: 0, heading: -Math.PI / 2, number: CARS.indexOf(car) + 1, trail: [] };
    g.save();
    g.translate(x + w / 2, y + 46);
    g.scale(1.6, 1.6);
    g.translate(-fake.x, -fake.y);
    drawCarBody(g, fake, 0, 0, -Math.PI / 2);
    g.restore();
    g.fillStyle = '#ffffff';
    g.font = FONT_BIG;
    g.textAlign = 'center';
    g.fillText(car.name, x + w / 2, y + 92);
    // Stat bars: top speed / accel / grip.
    const stats = [
      ['SPEED', car.topSpeed / 450],
      ['ACCEL', car.accel / 510],
      ['GRIP', car.grip / 2.7],
    ];
    stats.forEach(([label, v], i) => {
      const by = y + 112 + i * 18;
      g.fillStyle = '#ffffff';
      g.font = '11px "DejaVu Sans", sans-serif';
      g.textAlign = 'left';
      g.fillText(label, x + 12, by);
      g.fillStyle = 'rgba(255,255,255,0.2)';
      g.fillRect(x + 62, by - 8, w - 74, 8);
      g.fillStyle = '#ffd60a';
      g.fillRect(x + 62, by - 8, (w - 74) * v, 8);
    });
    g.fillStyle = '#cccccc';
    g.font = '11px "DejaVu Sans", sans-serif';
    g.textAlign = 'center';
    wrapText(g, car.desc, x + w / 2, y + h - 34, w - 20, 13);
  }

  function wrapText(g, text, cx, y, maxW, lh) {
    const words = text.split(' ');
    let line = '';
    let ly = y;
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (g.measureText(test).width > maxW && line) {
        g.fillText(line, cx, ly);
        line = word;
        ly += lh;
      } else {
        line = test;
      }
    }
    if (line) g.fillText(line, cx, ly);
  }

  function drawBoard(g, view, x, y, w, h) {
    panel(g, x, y, w, h, 0.72);
    g.fillStyle = '#ffd60a';
    g.font = FONT;
    g.textAlign = 'left';
    g.fillText(`LOCAL BEST — ${view.trackName} · ${view.modeName}`, x + 12, y + 20);
    g.fillStyle = '#ffffff';
    if (view.board.length === 0) {
      g.fillText('No times yet — set one!', x + 12, y + 48);
    } else {
      view.board.forEach((entry, i) => {
        g.fillText(`${i + 1}.  ${fmtTime(entry.time)}  ·  ${entry.car}  ·  ${entry.date}`, x + 12, y + 48 + i * 22);
      });
    }
    if (view.bestTotal) {
      g.fillStyle = '#7ee081';
      g.fillText(`BEST TOTAL ${fmtTime(view.bestTotal.total)}`, x + 12, y + h - 14);
    }
  }

  // ---- results / podium / pause ----
  function drawResults(g, view) {
    const r = view.results;
    g.fillStyle = 'rgba(5, 8, 16, 0.6)';
    g.fillRect(0, 0, vw, vh);
    const pw = view.portrait ? 640 : 800;
    const ph = view.portrait ? 1060 : 580;
    const px = (vw - pw) / 2;
    const py = view.portrait ? 110 : 70;
    panel(g, px, py, pw, ph, 0.92);
    g.fillStyle = '#ffd60a';
    g.font = FONT_HUGE;
    g.textAlign = 'center';
    g.fillText('RACE RESULTS', vw / 2, py + 58);
    g.fillStyle = '#ffffff';
    g.font = FONT_BIG;
    const posText = r.pos === 1 ? 'YOU WIN!' : `YOU FINISHED ${r.pos}${r.pos === 2 ? 'nd' : r.pos === 3 ? 'rd' : 'th'}`;
    g.fillText(`${posText}  ·  ${fmtTime(r.total)}${r.newBest ? '  ·  NEW BEST!' : ''}`, vw / 2, py + 98);
    // The order table.
    const tx = px + 30;
    let ty = py + 140;
    g.font = FONT;
    g.textAlign = 'left';
    r.order.forEach((entry, i) => {
      const y = ty + i * 28;
      g.fillStyle = entry.color;
      g.fillRect(tx, y - 9, 12, 12);
      g.fillStyle = '#ffffff';
      g.fillText(`${i + 1}`, tx + 20, y);
      g.fillText(entry.name, tx + 48, y);
      g.fillText(entry.finished ? fmtTime(entry.time) : fmtGap(entry.gap), tx + 180, y);
    });
    // Lap times + board (right column, landscape) or below (portrait).
    const lx = view.portrait ? tx : px + 420;
    let ly = view.portrait ? ty + r.order.length * 28 + 30 : ty;
    g.fillStyle = '#ffd60a';
    g.fillText('LAP TIMES', lx, ly);
    g.fillStyle = '#ffffff';
    r.lapTimes.forEach((t, i) => {
      g.fillText(`L${i + 1}  ${fmtTime(t)}`, lx, ly + 24 + i * 22);
    });
    if (r.champ) {
      const cy = ly + 24 + r.lapTimes.length * 22 + 18;
      g.fillStyle = '#ffd60a';
      g.fillText(`CHAMPIONSHIP — ROUND ${r.champ.round}/3`, lx, cy);
      g.fillStyle = '#ffffff';
      r.champ.standings.slice(0, 4).forEach((s, i) => {
        g.fillText(`${i + 1}. ${s.name}  ${s.points} pts`, lx, cy + 24 + i * 22);
      });
    }
    g.fillStyle = '#ffffff';
    g.font = FONT;
    g.textAlign = 'center';
    const hint = r.champ
      ? (r.champ.complete ? 'SPACE — back to title' : 'SPACE — next race')
      : 'SPACE — race again · T — title';
    g.fillText(hint, vw / 2, py + ph - 20);
  }

  function drawChamp(g, view) {
    const r = view.results;
    g.fillStyle = 'rgba(5, 8, 16, 0.55)';
    g.fillRect(0, 0, vw, vh);
    const top3 = r.champ.standings.slice(0, 3);
    const winner = top3[0];
    g.fillStyle = '#ffd60a';
    g.font = FONT_HUGE;
    g.textAlign = 'center';
    if (view.portrait) {
      // Portrait: stacked — title, podium, then the full table.
      g.fillText('CHAMPION', vw / 2, 150);
      g.fillStyle = '#ffffff';
      g.font = FONT_BIG;
      g.fillText(`${winner.name}  ·  ${winner.points} pts`, vw / 2, 196);
      drawPodium(g, view, top3, 80, 560, 780);
      const tx = 100;
      let ty = 820;
      g.fillStyle = '#ffd60a';
      g.font = FONT;
      g.textAlign = 'left';
      g.fillText('FINAL STANDINGS', tx, ty);
      g.fillStyle = '#ffffff';
      r.champ.standings.forEach((s, i) => {
        g.fillText(`${i + 1}. ${s.name}  ${s.points} pts`, tx, ty + 24 + i * 22);
      });
      g.textAlign = 'center';
      g.fillText('SPACE — back to title', vw / 2, 1180);
      return;
    }
    // Landscape: two columns — the table on the left, the podium right.
    // (A single centred column did not fit: 8 standings rows ran past
    // the bottom edge and collided with the SPACE hint.)
    g.fillText('CHAMPION', vw / 2, 70);
    g.fillStyle = '#ffffff';
    g.font = FONT_BIG;
    g.fillText(`${winner.name}  ·  ${winner.points} pts`, vw / 2, 112);
    // Left: the full points table.
    const tx = 100;
    const ty = 185;
    g.fillStyle = '#ffd60a';
    g.font = FONT;
    g.textAlign = 'left';
    g.fillText('FINAL STANDINGS', tx, ty);
    g.fillStyle = '#ffffff';
    r.champ.standings.forEach((s, i) => {
      g.fillText(`${i + 1}. ${s.name}  ${s.points} pts`, tx, ty + 30 + i * 28);
    });
    // Right: the podium (2nd, 1st, 3rd).
    drawPodium(g, view, top3, 620, 560, 480);
    g.fillStyle = '#ffffff';
    g.font = FONT;
    g.textAlign = 'center';
    g.fillText('SPACE — back to title', vw / 2, 690);
  }

  /** The 2nd/1st/3rd podium boxes with the cars standing on them. */
  function drawPodium(g, view, top3, px, pw, baseY) {
    const boxes = [
      { s: top3[1], h: 110, x: px, rank: '2' },
      { s: top3[0], h: 170, x: px + 190, rank: '1' },
      { s: top3[2], h: 80, x: px + 380, rank: '3' },
    ];
    boxes.forEach((box) => {
      if (!box.s) return;
      // Solid dark pedestal (a translucent box read as an empty placeholder
      // with the track showing through it).
      g.fillStyle = '#141a2e';
      g.fillRect(box.x, baseY - box.h, 180, box.h);
      g.strokeStyle = '#ffd60a';
      g.lineWidth = 2;
      g.strokeRect(box.x + 1, baseY - box.h + 1, 178, box.h - 2);
      // Big rank number on the pedestal face.
      g.fillStyle = '#ffd60a';
      g.font = FONT_HUGE;
      g.textAlign = 'center';
      g.fillText(box.rank, box.x + 90, baseY - box.h + box.h / 2 + 18);
      // Name + points above the car, with clear air between the text and
      // the roof (the old pts line sat on the car's roof: its baseline
      // was 4px above the car top). The car is bigger too (scale 2.0):
      // the old 1.4 car looked lost on the 180px pedestal.
      g.fillStyle = '#ffffff';
      g.font = FONT_BIG;
      g.fillText(box.s.name, box.x + 90, baseY - box.h - 124);
      g.font = FONT;
      g.fillText(`${box.s.points} pts`, box.x + 90, baseY - box.h - 102);
      const car = view.cars.find((c) => c.name === box.s.name) || view.player;
      const fake = { ...car, x: 0, y: 0, heading: -Math.PI / 2, trail: [] };
      g.save();
      g.translate(box.x + 90, baseY - box.h - 44);
      g.scale(2.0, 2.0);
      drawCarBody(g, fake, 0, 0, -Math.PI / 2);
      g.restore();
    });
  }

  function drawPaused(g, view) {
    g.fillStyle = 'rgba(5, 8, 16, 0.6)';
    g.fillRect(0, 0, vw, vh);
    const pw = view.portrait ? 560 : 480;
    const ph = view.portrait ? 560 : 380;
    const px = (vw - pw) / 2;
    const py = (vh - ph) / 2;
    panel(g, px, py, pw, ph, 0.92);
    g.fillStyle = '#ffd60a';
    g.font = FONT_HUGE;
    g.textAlign = 'center';
    g.fillText('PAUSED', vw / 2, py + 70);
    view.pauseOptions.forEach((opt, i) => {
      const y = py + 130 + i * 52;
      const selected = view.pauseMenu.index === i;
      if (selected) {
        g.fillStyle = '#ffd60a';
        g.fillRect(px + 40, y - 24, pw - 80, 40);
        g.fillStyle = '#111111';
      } else {
        g.fillStyle = '#ffffff';
      }
      g.font = FONT_BIG;
      g.fillText(opt, vw / 2, y + 4);
    });
    g.fillStyle = '#ffffff';
    g.font = FONT;
    g.fillText('ARROWS move · SPACE confirm · P resume', vw / 2, py + ph - 24);
  }

  // ---- countdown ----
  function drawCountdown(g, view, cam) {
    const track = view.track;
    const sp = roadPoint(track, track.startIndex);
    const nx = -Math.sin(sp.heading);
    const ny = Math.cos(sp.heading);
    // HUD panels in screen space — the lights must not hide under one
    // (the Canyon start sits under the position tower on the "above" side).
    const panels = view.portrait
      ? [[8, 8, 704, 110], [8, 126, 704, 26], [16, 210, 320, 240], [352, 210, 352, 240], [16, 470, 320, 150]]
      : [[8, 8, 1264, 56], [806, 196, 232, 236], [222, 236, 180, 150], [222, 398, 180, 120]];
    const hitsPanel = (cx, cy) => {
      // The 3-light cluster spans (cx-59..cx+59, cy-15..cy+15), plus margin.
      const rx = cx - 69, ry = cy - 25, rw = 138, rh = 50;
      return panels.some(([px, py, pw, ph]) => rx < px + pw && rx + rw > px && ry < py + ph && ry + rh > py);
    };
    const toScreen = (lx, ly) => [(lx - cam.focusX) * cam.zoom + vw / 2, (ly - cam.focusY) * cam.zoom + vh / 2];
    // Prefer the side above the start line (v1 behaviour); take the other
    // side when the lights would hide under a HUD panel. Fall back to
    // top-centre when both sides are blocked.
    let sx, sy;
    const aboveSide = ny < 0 ? 1 : -1;
    for (const side of [aboveSide, -aboveSide]) {
      const [cx, cy] = toScreen(sp.x + OX + nx * side * 78, sp.y + OY + ny * side * 78);
      if (!hitsPanel(cx, cy)) { sx = cx; sy = cy; break; }
    }
    if (sx === undefined) { sx = vw / 2; sy = view.portrait ? 180 : 100; }
    const lit = view.countdown.lights;
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      g.arc(sx + (k - 1) * 44, sy, 15, 0, Math.PI * 2);
      g.fillStyle = k < lit ? '#ff3b30' : 'rgba(255,255,255,0.18)';
      g.fill();
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2;
      g.stroke();
    }
    if (lit >= 3) {
      g.save();
      g.font = FONT_HUGE;
      g.textAlign = 'center';
      g.fillStyle = '#7ee081';
      g.strokeStyle = 'rgba(0,0,0,0.7)';
      g.lineWidth = 8;
      g.strokeText('GO!', sx, sy + 70);
      g.fillText('GO!', sx, sy + 70);
      g.restore();
    }
  }

  // ---- touch buttons ----
  function drawTouch(g, view) {
    const buttons = touchButtons(view.portrait);
    for (const b of buttons) {
      const pressed = touchPressed.has(b.id);
      g.fillStyle = pressed ? 'rgba(255, 214, 10, 0.55)' : 'rgba(255,255,255,0.16)';
      g.beginPath();
      g.roundRect(b.x, b.y, b.w, b.h, 14);
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.5)';
      g.lineWidth = 2;
      g.stroke();
      g.fillStyle = '#ffffff';
      g.font = `bold ${b.h > 110 ? 26 : 18}px "DejaVu Sans", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
    }
    g.textBaseline = 'alphabetic';
  }

  function drawDebug(g, view) {
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillRect(8, vh - 96, 420, 88);
    g.fillStyle = '#7ee081';
    g.font = '13px monospace';
    g.textAlign = 'left';
    const p = view.player;
    g.fillText(`fps ${view.fps}  step ${view.stepMs.toFixed(1)}ms  draw ${view.drawMs.toFixed(1)}ms`, 16, vh - 76);
    g.fillText(`speed ${Math.round(Math.abs(p.speed))}  lap ${p.lap}/${view.laps}  progress ${Math.round(p.progress)}`, 16, vh - 56);
    g.fillText(`sample ${Math.round(p.sample)}  nitro ${Math.round(p.nitro)}  combo x${p.driftCombo + 1}  weather ${view.weather.id}`, 16, vh - 36);
    g.fillText(`screen ${view.screen}  track ${view.track.id}  mode ${view.modeId}  ${view.portrait ? 'portrait' : 'landscape'}`, 16, vh - 16);
  }

  return { draw, resize };
}
