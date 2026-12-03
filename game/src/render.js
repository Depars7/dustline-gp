// DUSTLINE GP — everything the eye sees.
//
// One job: paint the race. Two static layers are pre-rendered once
// (the canyon + road, and the bridge deck), then each frame draws, in
// order: base, ground-level skid marks, ground cars, deck, deck-level
// skid marks and cars, particles, and the screen-space HUD and screens.
// The camera never scrolls — the whole circuit stays in frame — so the
// "camera" is a gentle zoom pulse plus trauma shake around the player.

import { VIEW, TRACK, LAPS } from './config.js';
import { TOUCH_BUTTONS } from './input.js';

const TAU = Math.PI * 2;

export const SCREEN_TITLE = 'title';
export const SCREEN_COUNTDOWN = 'countdown';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_RESULTS = 'results';

const FONT = 'Arial, Helvetica, sans-serif';
const FONT_BLACK = '"Arial Black", Arial, Helvetica, sans-serif';

function fmtTime(seconds) {
  if (!Number.isFinite(seconds)) return '--:--.--';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

export function createRenderer(canvas, track, rng) {
  const ctx = canvas.getContext('2d');
  // The static layers are larger than the viewport (1480x840 vs 1280x720)
  // so the camera's zoom pulse and focus lean never show the void outside
  // the world. World (0,0) sits at layer pixel (100,60).
  const LAYER_W = 1480;
  const LAYER_H = 840;
  const LAYER_OX = 100;
  const LAYER_OY = 60;
  const base = document.createElement('canvas');
  base.width = LAYER_W;
  base.height = LAYER_H;
  const deck = document.createElement('canvas');
  deck.width = LAYER_W;
  deck.height = LAYER_H;
  paintBase(base.getContext('2d'), track, rng);
  paintDeck(deck.getContext('2d'), track);

  // --- static layers ------------------------------------------------------

  function paintBase(c, trackData, rngData) {
    c.save();
    c.translate(LAYER_OX, LAYER_OY);
    // Sand.
    const sand = c.createLinearGradient(0, -LAYER_OY, 0, VIEW.height + LAYER_OY);
    sand.addColorStop(0, '#e9b26c');
    sand.addColorStop(0.55, '#df9f56');
    sand.addColorStop(1, '#d18a44');
    c.fillStyle = sand;
    c.fillRect(-LAYER_OX, -LAYER_OY, LAYER_W, LAYER_H);
    // Dunes: soft darker ellipses.
    for (let i = 0; i < 26; i += 1) {
      c.fillStyle = `rgba(120, 70, 25, ${0.05 + rngData() * 0.05})`;
      c.beginPath();
      c.ellipse(
        -LAYER_OX + rngData() * LAYER_W,
        -LAYER_OY + rngData() * LAYER_H,
        90 + rngData() * 190,
        26 + rngData() * 46,
        rngData() * 3,
        0,
        TAU,
      );
      c.fill();
    }
    // Speckle.
    c.fillStyle = 'rgba(90, 50, 15, 0.16)';
    for (let i = 0; i < 1500; i += 1) {
      c.fillRect(-LAYER_OX + rngData() * LAYER_W, -LAYER_OY + rngData() * LAYER_H, 2, 2);
    }
    // Decorations.
    for (const d of trackData.decor) drawDecor(c, d);
    // Road: light border first, then asphalt, then centre dashes.
    strokePath(c, trackData.points, TRACK.halfWidth * 2 + 8, '#efe6cf');
    strokePath(c, trackData.points, TRACK.halfWidth * 2, '#3a3f4a');
    c.strokeStyle = '#f5d76e';
    c.lineWidth = 3;
    c.setLineDash([20, 26]);
    strokePath(c, trackData.points, 0, null, true);
    c.setLineDash([]);
    // Brake chevrons before the two tightest bends only — a carpet of
    // them reads as noise, a few read as a warning.
    const peaks = [];
    for (let i = 0; i < trackData.count; i += 1) {
      if (trackData.points[i].bend > 0.8) peaks.push(i);
    }
    peaks.sort((a, b) => trackData.points[b].bend - trackData.points[a].bend);
    const chosen = [];
    for (const i of peaks) {
      const far = chosen.every(
        (j) => Math.min(Math.abs(i - j), trackData.count - Math.abs(i - j)) > 120,
      );
      if (far) chosen.push(i);
      if (chosen.length >= 2) break;
    }
    c.fillStyle = '#ffd60a';
    for (const peak of chosen) {
      for (let k = 1; k <= 3; k += 1) {
        const back = trackData.points[(peak - k * 14 + trackData.count * 2) % trackData.count];
        drawChevron(c, back.x, back.y, Math.atan2(back.ty, back.tx), 7);
      }
    }
    // Start/finish: a checkered band across the road.
    drawStartLine(c, trackData);
    c.restore();
  }

  function paintDeck(c, trackData) {
    c.save();
    c.translate(LAYER_OX, LAYER_OY);
    // The bridge deck: shadow, slab, rails, centre line.
    const deckPts = [];
    let i = trackData.deckStart;
    for (let k = 0; k < 90; k += 1) {
      deckPts.push(trackData.points[i]);
      i = (i + 1) % trackData.count;
      if (i === trackData.deckEnd) {
        deckPts.push(trackData.points[i]);
        break;
      }
    }
    c.save();
    c.translate(7, 12);
    strokePath(c, deckPts, TRACK.halfWidth * 2 + 16, 'rgba(0, 0, 0, 0.32)');
    c.restore();
    strokePath(c, deckPts, TRACK.halfWidth * 2 + 16, '#4c5260');
    strokePath(c, deckPts, TRACK.halfWidth * 2 + 8, '#5d6577');
    // Rails: two bright lines along the deck edges.
    for (const side of [-1, 1]) {
      c.strokeStyle = '#ffd60a';
      c.lineWidth = 4;
      c.beginPath();
      for (let j = 0; j < deckPts.length; j += 1) {
        const p = deckPts[j];
        const x = p.x + p.nx * side * (TRACK.halfWidth + 6);
        const y = p.y + p.ny * side * (TRACK.halfWidth + 6);
        if (j === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
    }
    c.restore();
  }

  function strokePath(c, pts, width, color, dashed = false) {
    if (width > 0) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.lineJoin = 'round';
      c.lineCap = 'round';
    }
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) c.lineTo(pts[i].x, pts[i].y);
    if (dashed) c.closePath();
    c.stroke();
  }

  function drawChevron(c, x, y, angle, size) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.beginPath();
    c.moveTo(-size, -size);
    c.lineTo(0, 0);
    c.lineTo(-size, size);
    c.lineWidth = 4;
    c.strokeStyle = '#ffd60a';
    c.stroke();
    c.restore();
  }

  function drawStartLine(c, trackData) {
    const s = trackData.points[trackData.startIdx];
    const cols = 8;
    const rows = 2;
    const cell = (TRACK.halfWidth * 2) / cols;
    c.save();
    c.translate(s.x, s.y);
    c.rotate(Math.atan2(s.ty, s.tx));
    for (let r = 0; r < rows; r += 1) {
      for (let col = 0; col < cols; col += 1) {
        c.fillStyle = (r + col) % 2 === 0 ? '#111111' : '#f8f8f8';
        c.fillRect(-cell, -TRACK.halfWidth + col * cell, cell, cell);
      }
    }
    c.restore();
  }

  function drawDecor(c, d) {
    c.save();
    c.translate(d.x, d.y);
    c.rotate(d.rot);
    c.scale(d.size, d.size);
    if (d.kind === 'rock') {
      c.fillStyle = '#8a6a4a';
      c.beginPath();
      c.moveTo(-14, 8);
      c.lineTo(-8, -10);
      c.lineTo(6, -12);
      c.lineTo(14, 4);
      c.lineTo(4, 10);
      c.closePath();
      c.fill();
      c.fillStyle = 'rgba(255, 255, 255, 0.14)';
      c.beginPath();
      c.moveTo(-8, -10);
      c.lineTo(6, -12);
      c.lineTo(2, -2);
      c.closePath();
      c.fill();
    } else if (d.kind === 'cactus') {
      c.strokeStyle = '#3f7d3a';
      c.lineWidth = 7;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(0, 12);
      c.lineTo(0, -14);
      c.stroke();
      c.beginPath();
      c.moveTo(0, -2);
      c.lineTo(-11, -2);
      c.lineTo(-11, -11);
      c.stroke();
      c.beginPath();
      c.moveTo(0, 4);
      c.lineTo(11, 4);
      c.lineTo(11, -5);
      c.stroke();
    } else if (d.kind === 'tires') {
      for (let k = 0; k < 3; k += 1) {
        c.fillStyle = k % 2 === 0 ? '#22242a' : '#2e323c';
        c.beginPath();
        c.arc((k - 1) * 13, 0, 10, 0, TAU);
        c.fill();
        c.fillStyle = '#565b66';
        c.beginPath();
        c.arc((k - 1) * 13, 0, 4, 0, TAU);
        c.fill();
      }
    } else {
      // Bones: a pale scatter, pure decoration.
      c.strokeStyle = '#efe6cf';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(-10, 0);
      c.lineTo(10, 0);
      c.stroke();
      c.beginPath();
      c.arc(-10, 0, 3, 0, TAU);
      c.arc(10, 0, 3, 0, TAU);
      c.stroke();
    }
    c.restore();
  }

  // --- cars ---------------------------------------------------------------

  function drawCar(c, car, isPlayer) {
    // Shadow.
    c.fillStyle = 'rgba(0, 0, 0, 0.28)';
    c.beginPath();
    c.ellipse(car.x + 3, car.y + 5, 19, 12, car.heading, 0, TAU);
    c.fill();
    c.save();
    c.translate(car.x, car.y);
    c.rotate(car.heading);
    // Body by silhouette.
    c.fillStyle = car.color;
    c.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    c.lineWidth = 2;
    c.beginPath();
    if (car.shape === 'wedge') {
      c.moveTo(19, 0);
      c.lineTo(9, -10);
      c.lineTo(-13, -10);
      c.lineTo(-17, -6);
      c.lineTo(-17, 6);
      c.lineTo(-13, 10);
      c.lineTo(9, 10);
    } else if (car.shape === 'box') {
      c.moveTo(16, -10);
      c.lineTo(16, 10);
      c.lineTo(-16, 10);
      c.lineTo(-16, -10);
    } else {
      // round
      c.moveTo(17, 0);
      c.quadraticCurveTo(14, -11, 0, -11);
      c.quadraticCurveTo(-15, -11, -17, -5);
      c.lineTo(-17, 5);
      c.quadraticCurveTo(-15, 11, 0, 11);
      c.quadraticCurveTo(14, 11, 17, 0);
    }
    c.closePath();
    c.fill();
    c.stroke();
    // Racing stripe.
    c.fillStyle = car.accent;
    c.fillRect(-14, -2.5, 26, 5);
    // Windshield + roof.
    c.fillStyle = '#1b2432';
    c.fillRect(4, -7, 7, 14);
    c.fillStyle = car.accent;
    c.fillRect(-6, -7, 8, 14);
    // Rear wing.
    c.fillStyle = '#22242a';
    c.fillRect(-19, -12, 4, 24);
    // Headlights.
    c.fillStyle = '#fff8c0';
    c.fillRect(16, -7, 2.5, 3);
    c.fillRect(16, 4, 2.5, 3);
    // Number on the roof.
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(-2, 0, 5.5, 0, TAU);
    c.fill();
    c.fillStyle = '#111111';
    c.font = 'bold 8px ' + FONT;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(String(car.number || ''), -2, 0.5);
    c.restore();
    if (isPlayer) {
      // The player's ring + chevron: never lose your own car in the pack.
      c.strokeStyle = '#ffffff';
      c.lineWidth = 2.5;
      c.beginPath();
      c.arc(car.x, car.y, 24, 0, TAU);
      c.stroke();
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.moveTo(car.x - 7, car.y - 30);
      c.lineTo(car.x + 7, car.y - 30);
      c.lineTo(car.x, car.y - 21);
      c.closePath();
      c.fill();
    }
  }

  // --- the frame ----------------------------------------------------------

  // Is this sample underneath the bridge deck (the range wraps the loop)?
  function underDeck(sample) {
    const { deckStart, deckEnd, count } = track;
    if (deckStart <= deckEnd) return sample >= deckStart && sample <= deckEnd;
    return sample >= deckStart || sample <= deckEnd;
  }

  function draw(view) {
    const player = view.cars[view.playerIndex];
    const speedNorm = Math.min(1, Math.abs(player.speed) / player.def.topSpeed);
    const zoom = 1.0 - (1.0 - 0.94) * speedNorm;
    // The focus leans toward the player, clamped so the zoomed view never
    // leaves the oversized static layers.
    const focusX = Math.max(610, Math.min(670, VIEW.width / 2 + (player.x - VIEW.width / 2) * 0.12));
    const focusY = Math.max(330, Math.min(390, VIEW.height / 2 + (player.y - VIEW.height / 2) * 0.12));
    // Trauma shake: summed sines under a decaying trauma^2, real time.
    const shake = view.trauma * view.trauma * 11;
    const st = view.time * 31;
    const shX = shake * (Math.sin(st * 1.7) * 0.6 + Math.sin(st * 2.9) * 0.4);
    const shY = shake * (Math.sin(st * 2.3) * 0.6 + Math.sin(st * 3.7) * 0.4);

    ctx.save();
    ctx.clearRect(0, 0, VIEW.width, VIEW.height);
    ctx.translate(VIEW.width / 2, VIEW.height / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-focusX + shX, -focusY + shY);
    ctx.drawImage(base, -LAYER_OX, -LAYER_OY);
    drawSkids(view.skidMarks, 0);
    drawParticles(view.particles, 0);
    for (const car of view.cars) {
      if (track.points[car.sample].level === 0) drawCar(ctx, car, car === player);
    }
    ctx.drawImage(deck, -LAYER_OX, -LAYER_OY);
    drawSkids(view.skidMarks, 1);
    for (const car of view.cars) {
      if (track.points[car.sample].level === 1) drawCar(ctx, car, car === player);
    }
    // A ground-level car under the deck would vanish for half a second a
    // lap; show it as a ghost through the deck instead.
    ctx.globalAlpha = 0.38;
    for (const car of view.cars) {
      if (track.points[car.sample].level !== 0) continue;
      if (!underDeck(car.sample)) continue;
      drawCar(ctx, car, car === player);
    }
    ctx.globalAlpha = 1;
    drawParticles(view.particles, 1);
    ctx.restore();

    // Screen space from here on.
    if (speedNorm > 0.65 && view.screen === SCREEN_PLAY) drawSpeedLines(speedNorm);
    drawHud(view, speedNorm);
    if (view.banner) drawBanner(view.banner);
    if (view.popup) drawPopup(view.popup);
    if (view.screen === SCREEN_COUNTDOWN) drawCountdown(view.countdown);
    if (view.screen === SCREEN_TITLE) drawTitle(view);
    if (view.screen === SCREEN_PAUSED) drawPaused(view);
    if (view.screen === SCREEN_RESULTS) drawResults(view);
    if (view.touchVisible) drawTouch(view.touchHeld);
    if (view.debug) drawDebug(view.debug);
  }

  function drawSkids(marks, level) {
    ctx.strokeStyle = 'rgba(20, 16, 12, 0.55)';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    for (const m of marks) {
      if (m.level !== level) continue;
      ctx.globalAlpha = m.alpha * 0.55;
      ctx.beginPath();
      ctx.moveTo(m.x - Math.cos(m.angle) * 7, m.y - Math.sin(m.angle) * 7);
      ctx.lineTo(m.x + Math.cos(m.angle) * 7, m.y + Math.sin(m.angle) * 7);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawParticles(parts, level) {
    for (const p of parts) {
      if (p.level !== level) continue;
      const a = Math.max(0, p.life / p.maxLife);
      if (p.kind === 'smoke') {
        ctx.fillStyle = `rgba(220, 220, 220, ${a * 0.5})`;
      } else if (p.kind === 'spark') {
        ctx.fillStyle = `rgba(255, 190, 60, ${a})`;
      } else {
        ctx.fillStyle = `rgba(200, 160, 100, ${a * 0.6})`;
      }
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1 + (1 - a) * 1.6), 0, TAU);
      ctx.fill();
    }
  }

  function drawSpeedLines(norm) {
    ctx.strokeStyle = `rgba(255, 255, 255, ${(norm - 0.72) * 1.6})`;
    ctx.lineWidth = 2;
    const cx = VIEW.width / 2;
    const cy = VIEW.height / 2;
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * TAU + norm * 2;
      const r1 = 300 + ((i * 53) % 90);
      const r2 = r1 + 26 + norm * 60;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      ctx.stroke();
    }
  }

  // --- HUD ----------------------------------------------------------------

  function panel(x, y, w, h, alpha = 0.82) {
    ctx.fillStyle = `rgba(16, 20, 28, ${alpha})`;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawHud(view, speedNorm) {
    // The title screen has its own layout — the race HUD (LAP 1/3,
    // POS 7/8, SPEED 0) would only sit behind the cards as noise.
    if (view.screen === SCREEN_TITLE) return;
    const player = view.cars[view.playerIndex];
    // On the results screen the race is over: freeze the readouts (speed
    // 0, best lap) instead of showing a live 116 km/h and a 0:00 lap time.
    const speedShown = view.screen === SCREEN_RESULTS ? 0 : Math.abs(player.speed);
    const lapTimeShown = view.screen === SCREEN_RESULTS ? view.bestLap : view.lapTime;
    // Top bar.
    panel(8, 8, VIEW.width - 16, 52, 0.78);
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.font = 'bold 13px ' + FONT;
    ctx.fillStyle = '#ffd60a';
    ctx.fillText('LAP', 24, 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px ' + FONT;
    ctx.fillText(`${Math.min(player.lap + 1, LAPS)}/${LAPS}`, 24, 44);
    ctx.font = 'bold 13px ' + FONT;
    ctx.fillStyle = '#ffd60a';
    ctx.fillText('POS', 130, 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 26px ' + FONT;
    ctx.fillText(`${view.position}/${view.cars.length}`, 130, 44);
    // Speed, centre.
    ctx.textAlign = 'center';
    ctx.font = 'bold 13px ' + FONT;
    ctx.fillStyle = '#ffd60a';
    ctx.fillText('SPEED', 640, 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px ' + FONT;
    ctx.fillText(`${Math.round(speedShown * 0.62)}`, 640, 45);
    ctx.font = 'bold 12px ' + FONT;
    ctx.fillStyle = '#bbbbbb';
    ctx.fillText('km/h', 712, 46);
    // Nitro bar.
    ctx.textAlign = 'left';
    ctx.font = 'bold 13px ' + FONT;
    ctx.fillStyle = '#ffd60a';
    ctx.fillText('NITRO', 800, 24);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(800, 34, 150, 12);
    const nitroW = (player.nitro / 100) * 150;
    ctx.fillStyle = player.nitroOn ? '#ff9f1c' : '#ffd60a';
    ctx.fillRect(800, 34, nitroW, 12);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px ' + FONT;
    ctx.fillText('SPACE', 956, 40);
    // Drift + lap time, right.
    ctx.textAlign = 'right';
    ctx.font = 'bold 13px ' + FONT;
    ctx.fillStyle = '#ffd60a';
    ctx.fillText('DRIFT', 1080, 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px ' + FONT;
    ctx.fillText(`${Math.round(player.driftScore)}`, 1080, 44);
    ctx.font = 'bold 13px ' + FONT;
    ctx.fillStyle = '#ffd60a';
    ctx.fillText('LAP TIME', 1252, 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px ' + FONT;
    ctx.fillText(fmtTime(lapTimeShown), 1252, 44);

    // Position tower, inside the right loop. On the title screen the
    // select cards own the stage — these panels would only bleed through.
    if (view.screen !== SCREEN_TITLE) {
      panel(806, 236, 252, 262, 0.8);
      ctx.textAlign = 'left';
      ctx.font = 'bold 13px ' + FONT;
      ctx.fillStyle = '#ffd60a';
      ctx.fillText('POSITIONS', 822, 254);
      ctx.font = 'bold 14px ' + FONT;
      view.order.forEach((entry, i) => {
        const y = 278 + i * 26;
        const isPlayer = entry.car === player;
        if (isPlayer) {
          ctx.fillStyle = 'rgba(255, 214, 10, 0.18)';
          ctx.fillRect(812, y - 11, 240, 22);
        }
        ctx.fillStyle = entry.car.color;
        ctx.fillRect(822, y - 7, 12, 12);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(`${i + 1}`, 842, y);
        ctx.fillText(isPlayer ? 'YOU' : entry.car.name, 872, y);
        ctx.textAlign = 'right';
        ctx.fillStyle = '#bbbbbb';
        ctx.fillText(i === 0 ? 'LEADER' : `+${entry.gap.toFixed(1)}s`, 1044, y);
        ctx.textAlign = 'left';
      });

      // Minimap + lap times, inside the left loop.
      panel(222, 236, 252, 150, 0.8);
      ctx.textAlign = 'left';
      ctx.font = 'bold 13px ' + FONT;
      ctx.fillStyle = '#ffd60a';
      ctx.fillText('DUSTLINE GP — CANYON 8', 238, 254);
      drawMinimap(238, 266, 220, 108, view);
      panel(222, 398, 252, 100, 0.8);
      ctx.font = 'bold 13px ' + FONT;
      ctx.fillStyle = '#ffd60a';
      ctx.fillText('LAP TIMES', 238, 416);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 14px ' + FONT;
      player.lapTimes.forEach((t, i) => {
        ctx.fillText(`LAP ${i + 1}`, 238, 440 + i * 20);
        ctx.textAlign = 'right';
        ctx.fillText(fmtTime(t), 458, 440 + i * 20);
        ctx.textAlign = 'left';
      });
      ctx.fillStyle = '#ffd60a';
      ctx.fillText('BEST', 238, 440 + Math.max(player.lapTimes.length, 1) * 20);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(fmtTime(view.bestLap), 458, 440 + Math.max(player.lapTimes.length, 1) * 20);
      ctx.textAlign = 'left';
    }
  }

  function drawMinimap(x, y, w, h, view) {
    const pts = track.points;
    const scale = Math.min(w / 1090, h / 520);
    const ox = x + (w - 1090 * scale) / 2;
    const oy = y + (h - 520 * scale) / 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    pts.forEach((p, i) => {
      const px = ox + (p.x - 95) * scale;
      const py = oy + (p.y - 112) * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.stroke();
    // Start line tick.
    const s = pts[track.startIdx];
    ctx.strokeStyle = '#ffd60a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ox + (s.x - 95) * scale - 5, oy + (s.y - 112) * scale);
    ctx.lineTo(ox + (s.x - 95) * scale + 5, oy + (s.y - 112) * scale);
    ctx.stroke();
    for (const car of view.cars) {
      const px = ox + (car.x - 95) * scale;
      const py = oy + (car.y - 112) * scale;
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.arc(px, py, car === view.cars[view.playerIndex] ? 5 : 3.5, 0, TAU);
      ctx.fill();
      if (car === view.cars[view.playerIndex]) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  function drawBanner(banner) {
    const age = performance.now() / 1000 - banner.at;
    const alpha = age < 0.2 ? age / 0.2 : age > 1.6 ? Math.max(0, 1 - (age - 1.6) / 0.5) : 1;
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 64px ' + FONT_BLACK;
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(0,0,0,0.65)';
    ctx.strokeText(banner.text, 640, 150);
    ctx.fillStyle = '#ffd60a';
    ctx.fillText(banner.text, 640, 150);
    ctx.restore();
  }

  function drawPopup(popup) {
    const age = performance.now() / 1000 - popup.at;
    if (age > 1.4) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - age / 1.4);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 30px ' + FONT;
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.strokeText(popup.text, 640, 210);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(popup.text, 640, 210);
    ctx.restore();
  }

  function drawCountdown(cd) {
    // Three lamps over the start line (the grid sits just below them),
    // then GO in the same spot.
    const cx = 940;
    const cy = 520;
    for (let i = 0; i < 3; i += 1) {
      const lit = cd.lights > i;
      ctx.fillStyle = lit ? '#ff3b30' : 'rgba(255,255,255,0.25)';
      ctx.beginPath();
      ctx.arc(cx - 76 + i * 76, cy, 28, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    if (cd.go) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 92px ' + FONT_BLACK;
      ctx.lineWidth = 12;
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.strokeText('GO!', cx, cy);
      ctx.fillStyle = '#7ee081';
      ctx.fillText('GO!', cx, cy);
    }
  }

  function drawTitle(view) {
    ctx.fillStyle = 'rgba(10, 12, 18, 0.55)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 84px ' + FONT_BLACK;
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText('DUSTLINE GP', 640, 108);
    ctx.fillStyle = '#ffd60a';
    ctx.fillText('DUSTLINE GP', 640, 108);
    ctx.font = 'bold 20px ' + FONT;
    ctx.fillStyle = '#ffffff';
    ctx.fillText('CANYON FIGURE-8  •  3 LAPS  •  8 DRIVERS  •  DRIFT TO CHARGE NITRO', 640, 168);
    // Car cards.
    const cardW = 300;
    const gap = 24;
    const total = cardW * 3 + gap * 2;
    const x0 = (VIEW.width - total) / 2;
    view.cars3.forEach((def, i) => {
      const x = x0 + i * (cardW + gap);
      const y = 210;
      const selected = i === view.carIndex;
      ctx.fillStyle = selected ? 'rgba(255, 214, 10, 0.16)' : 'rgba(16, 20, 28, 0.8)';
      ctx.beginPath();
      ctx.roundRect(x, y, cardW, 300, 12);
      ctx.fill();
      ctx.strokeStyle = selected ? '#ffd60a' : 'rgba(255,255,255,0.2)';
      ctx.lineWidth = selected ? 3 : 1;
      ctx.stroke();
      // The car, drawn big.
      const fake = { x: x + cardW / 2, y: y + 78, heading: -Math.PI / 2, color: def.color, accent: def.accent, shape: def.shape, number: i + 1 };
      drawCarAt(ctx, fake, x + cardW / 2, y + 78, 2.1);
      ctx.textAlign = 'center';
      ctx.font = 'bold 22px ' + FONT;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(def.name, x + cardW / 2, y + 150);
      // Stat bars.
      const stats = [
        ['TOP SPEED', def.topSpeed / 472],
        ['ACCEL', def.accel / 382],
        ['GRIP', def.grip / 1.16],
        ['NITRO', def.nitroGain / 1.35],
      ];
      stats.forEach((s, k) => {
        const sy = y + 182 + k * 22;
        ctx.textAlign = 'left';
        ctx.font = 'bold 11px ' + FONT;
        ctx.fillStyle = '#bbbbbb';
        ctx.fillText(s[0], x + 24, sy);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(x + 110, sy - 6, 160, 10);
        ctx.fillStyle = def.color;
        ctx.fillRect(x + 110, sy - 6, 160 * s[1], 10);
      });
      ctx.textAlign = 'center';
      ctx.font = '13px ' + FONT;
      ctx.fillStyle = '#dddddd';
      wrapText(def.blurb, x + cardW / 2, y + 268, cardW - 40, 17);
    });
    ctx.font = 'bold 20px ' + FONT;
    ctx.fillStyle = '#ffffff';
    ctx.fillText('← → CHOOSE CAR   •   SPACE / TAP TO RACE', 640, 556);
    ctx.font = '16px ' + FONT;
    ctx.fillStyle = '#dddddd';
    ctx.fillText('ARROWS / WASD drive  •  SPACE nitro  •  R instant restart  •  P pause  •  M mute', 640, 590);
    if (Number.isFinite(view.bestTotal)) {
      ctx.font = 'bold 18px ' + FONT;
      ctx.fillStyle = '#ffd60a';
      ctx.fillText(`BEST RACE: ${fmtTime(view.bestTotal)}`, 640, 622);
    }
    ctx.font = '14px ' + FONT;
    ctx.fillStyle = '#bbbbbb';
    ctx.fillText('Drift the sweepers to charge nitro. Early braking wins the hairpins.', 640, 652);
    // A portrait phone shows the race as a thin strip — say so plainly.
    if (canvas.clientHeight > canvas.clientWidth) {
      ctx.font = 'bold 16px ' + FONT;
      ctx.fillStyle = '#ffd60a';
      ctx.fillText('ROTATE YOUR PHONE — THE RACE IS WIDESCREEN', 640, 684);
    }
  }

  // Draw one car at an arbitrary screen spot (title cards), scaled up.
  function drawCarAt(c, car, x, y, scale) {
    c.save();
    c.translate(x, y);
    c.scale(scale, scale);
    c.rotate(car.heading);
    c.fillStyle = car.color;
    c.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    c.lineWidth = 2;
    c.beginPath();
    if (car.shape === 'wedge') {
      c.moveTo(19, 0);
      c.lineTo(9, -10);
      c.lineTo(-13, -10);
      c.lineTo(-17, -6);
      c.lineTo(-17, 6);
      c.lineTo(-13, 10);
      c.lineTo(9, 10);
    } else if (car.shape === 'box') {
      c.moveTo(16, -10);
      c.lineTo(16, 10);
      c.lineTo(-16, 10);
      c.lineTo(-16, -10);
    } else {
      c.moveTo(17, 0);
      c.quadraticCurveTo(14, -11, 0, -11);
      c.quadraticCurveTo(-15, -11, -17, -5);
      c.lineTo(-17, 5);
      c.quadraticCurveTo(-15, 11, 0, 11);
      c.quadraticCurveTo(14, 11, 17, 0);
    }
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = car.accent;
    c.fillRect(-14, -2.5, 26, 5);
    c.fillStyle = '#1b2432';
    c.fillRect(4, -7, 7, 14);
    c.fillStyle = car.accent;
    c.fillRect(-6, -7, 8, 14);
    c.fillStyle = '#22242a';
    c.fillRect(-19, -12, 4, 24);
    c.restore();
  }

  function wrapText(text, cx, y, maxW, lineH) {
    const words = text.split(' ');
    let line = '';
    let ly = y;
    ctx.textAlign = 'center';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, cx, ly);
        line = w;
        ly += lineH;
      } else {
        line = test;
      }
    }
    ctx.fillText(line, cx, ly);
  }

  function drawPaused(view) {
    ctx.fillStyle = 'rgba(10, 12, 18, 0.6)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 72px ' + FONT_BLACK;
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText('PAUSED', 640, 300);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('PAUSED', 640, 300);
    ctx.font = 'bold 20px ' + FONT;
    ctx.fillText('P / ESC resume   •   R restart   •   M mute', 640, 380);
  }

  function drawResults(view) {
    const r = view.results;
    ctx.fillStyle = 'rgba(10, 12, 18, 0.62)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
    panel(340, 150, 600, 420, 0.94);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 56px ' + FONT_BLACK;
    ctx.fillStyle = r.position === 1 ? '#ffd60a' : '#ffffff';
    ctx.fillText(r.position === 1 ? 'YOU WIN!' : `FINISH — P${r.position}`, 640, 205);
    ctx.font = 'bold 20px ' + FONT;
    ctx.fillStyle = '#dddddd';
    const rows = [
      ['TOTAL TIME', fmtTime(r.totalTime)],
      ['BEST LAP', fmtTime(r.bestLap)],
      ['DRIFT SCORE', String(Math.round(r.driftScore))],
      ['BEST RACE', fmtTime(r.bestTotal) + (r.newBest ? '  ★ NEW BEST!' : '')],
    ];
    rows.forEach((row, i) => {
      const y = 270 + i * 44;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffd60a';
      ctx.fillText(row[0], 400, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(row[1], 880, y);
    });
    ctx.textAlign = 'center';
    ctx.font = 'bold 18px ' + FONT;
    ctx.fillStyle = '#bbbbbb';
    ctx.fillText('R race again   •   SPACE back to title', 640, 480);
    ctx.font = '16px ' + FONT;
    ctx.fillText('Final order:', 640, 520);
    ctx.font = 'bold 15px ' + FONT;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(r.orderLine, 640, 546);
  }

  function drawTouch(held) {
    for (const b of TOUCH_BUTTONS) {
      const isHeld = held.has(b.id);
      ctx.fillStyle = isHeld ? 'rgba(255, 214, 10, 0.45)' : 'rgba(16, 20, 28, 0.45)';
      ctx.beginPath();
      ctx.roundRect(b.x, b.y, b.w, b.h, 14);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 22px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2);
    }
  }

  function drawDebug(dbg) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = '12px monospace';
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(8, 66, 340, 86);
    ctx.fillStyle = '#7ee081';
    const lines = [
      `fps ${dbg.fps}  step ${dbg.stepMs}ms  draw ${dbg.drawMs}ms`,
      `player lap ${dbg.lap} sample ${dbg.sample} prog ${dbg.progress}`,
      `speed ${Math.round(dbg.speed)} slip ${Math.round(dbg.slip)} drift ${dbg.drifting}`,
      `ai gaps: ${dbg.aiGaps}`,
      `pos ${dbg.position}  cars ${dbg.cars}`,
    ];
    lines.forEach((line, i) => ctx.fillText(line, 14, 72 + i * 16));
  }

  return { draw };
}
