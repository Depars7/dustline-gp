// DUSTLINE GP — the screenshot scenes behind ?shot=.
//
// One job: pose the four frames the entry ships. Each one plays the real
// rules forward from a fresh field for a fixed time, steered by the same
// AI that races (the player car included), so every frame is what a short
// game really looks like and the same seed always gives the same frame.
// Popups and banners are cleared after staging: the shots are clean.

import { STEP } from './config.js';
import { createDriver, driveAI } from './ai.js';
import { SCREEN_COUNTDOWN, SCREEN_PLAY, SCREEN_RESULTS, SCREEN_TITLE } from './render.js';

const PLAY_SECONDS = 16;
const END_LIMIT_SECONDS = 600;

/**
 * Stage `name` (start, play, end, select; anything else is start) and
 * return the screen to draw over it.
 */
export function stageShot(name, api) {
  const race = api.race;
  if (name === 'select') {
    api.toTitle();
    race.carIndex = 1;
    api.buildField();
    return { screen: SCREEN_TITLE };
  }
  if (name === 'start') {
    // The grid, two lamps lit, the whole canyon behind them.
    api.setCountdown(2);
    return { screen: SCREEN_COUNTDOWN };
  }
  api.beginPlay();
  const player = race.cars[race.playerIndex];
  const pilot = createDriver(race.rng, 0.97, 0);
  const limit = name === 'end' ? END_LIMIT_SECONDS : PLAY_SECONDS;
  const steps = Math.round(limit / STEP);
  for (let i = 0; i < steps; i += 1) {
    const input = driveAI(pilot, player, race.track, player.progress, STEP, true);
    api.drive(input, STEP);
    if (name === 'end' && player.finished) break;
  }
  // Clean frames: no fresh popup or banner left over from staging.
  race.popup = null;
  race.banner = null;
  if (name === 'end' && player.finished) return { screen: SCREEN_RESULTS };
  return { screen: SCREEN_PLAY };
}
