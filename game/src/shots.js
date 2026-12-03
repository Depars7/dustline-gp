// DUSTLINE GP v2 — the screenshot scenes behind ?shot=.
//
// One job: pose the four frames the entry ships. Each one plays the real
// rules forward from a fresh field for a fixed time, steered by the same
// AI that races (the player car included), so every frame is what a short
// play session produces — nothing is hand-placed except the camera.
//
//   1-start: a ROLLING shot on Canyon — the cars are moving (SPEED > 60),
//     with motion blur, the whole track + HUD + finish line in one frame.
//   2-play:  mid-race action on Neon Night City (the new theme) — drift,
//     nitro, a power-up pad on the road.
//   3-end:   a full championship, played out for real (3 races, autopilot),
//     ending on the podium with confetti.
//   4-select: the title menu (track / mode / difficulty / car) on Neon,
//     with the local leaderboard.

import { STEP } from './config.js';
import {
  beginPlay, drive, menuAdjust, menuConfirm, menuMove, nextChampionshipRound,
} from './race.js';

const ZERO_INPUT = { steer: 0, throttle: 0, brake: 0, nitro: false, drift: false };

/** Step the race forward `seconds` of game time (autopilot drives). */
function simulate(race, seconds) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i++) {
    drive(race, ZERO_INPUT, STEP);
    if (race.screen === 'results' || race.screen === 'champ') break;
  }
}

export function stageShot(name, race) {
  race.autopilot = true;
  if (name === 'select') {
    // The menu on Neon + Championship, so the shot shows the new depth.
    menuAdjust(race, 1); // TRACK: Canyon -> Neon
    menuMove(race, 1);
    menuAdjust(race, 1); // MODE: Quick -> Championship
    race.screen = 'title';
    return;
  }
  if (name === 'start') {
    // Canyon, rolling: countdown + GO + 2.2s of racing, motion blur on.
    beginPlay(race);
    simulate(race, 2.16 + 1.0 + 2.2);
    race.motionBlur = true;
    return;
  }
  if (name === 'play') {
    // Neon Night City, mid-race: 14s of racing after the countdown.
    menuAdjust(race, 1); // TRACK: Canyon -> Neon
    beginPlay(race);
    simulate(race, 2.16 + 1.0 + 14);
    return;
  }
  if (name === 'end') {
    // A full championship, played for real. Cap the steps; if the sim
    // does not reach the podium in time, fall back to a single race
    // finish on the Volcano (results screen + confetti).
    race.menu.track = 0; // the championship starts on Canyon
    race.menu.mode = 1; // Championship
    menuConfirm(race); // creates the championship state + beginPlay
    let steps = 0;
    const cap = 60000;
    while (race.screen !== 'champ' && steps < cap) {
      drive(race, ZERO_INPUT, STEP);
      steps++;
      if (race.screen === 'results') nextChampionshipRound(race);
    }
    if (race.screen !== 'champ') {
      // Fallback: one quick race on the Volcano, driven to the finish.
      race.menu.mode = 0;
      race.menu.track = 2;
      menuConfirm(race);
      simulate(race, 600);
    }
    return;
  }
  // Unknown shot: the title screen.
  race.screen = 'title';
}
