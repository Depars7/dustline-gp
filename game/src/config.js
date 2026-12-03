// DUSTLINE GP v2 — configuration.
//
// Three tracks, three themes, three modes, three difficulties. The numbers
// here are the whole game balance: top speeds are a touch lower than v1
// (a lap is longer and more technical, so a race runs 70-110s, not 39s).

export const VIEW = { width: 1280, height: 720 };
export const STEP = 1 / 60;
export const BEST_KEY = 'dustline-gp-best-ms';
export const BOARD_KEY = 'dustline-gp-board';

// Laps per mode. Quick and Championship both run 4 laps: at a ~25s lap
// that is a 90-120s race (the v2 duration target); Time Trial is 3 laps.
export const LAPS = { quick: 4, championship: 4, timetrial: 3 };

// Championship points for positions 1-8.
export const CHAMP_POINTS = [10, 8, 6, 5, 4, 3, 2, 1];

// ---- tracks ----
//
// Every track is a closed Catmull-Rom spline through control points (the
// order is the driving direction). Lengths measured in node (see
// ../track-design.mjs): T1 3900px, T2 3565px, T3 4115px — about 1.2-1.35x
// the v1 lemniscate (3249px); the rest of the duration comes from slower
// average speed (technical corners) and 4 laps in Championship.
// `start` is a point on the road; the start sample is the nearest sample.
// `deck` (bridge) and `tunnel` are computed in track.js from these hints:
//   deck: { cx, cy, r, hint } — the over-pass is the sample run around the
//   sample nearest `hint` that stays within 60px of (cx, cy).
//   tunnel: { hint } — a roof over the road around the sample nearest hint;
//   every car under it is drawn as a ghost (dimmed), like under a bridge.
// `lava` (T3): glowing pools at roadside sample fractions (hazards).
// `powerFrac` / `oilFrac`: sample fractions of the power-up pads / oil slicks.
export const TRACKS = [
  {
    id: 'canyon',
    name: 'CANYON 8',
    subtitle: 'Three-lobe clover · bridge crossing',
    theme: 'canyon',
    halfWidth: 46,
    points: [
      [640, 360], [860, 180], [1040, 150], [1180, 230], [1170, 430], [1000, 540], [780, 520],
      [640, 360], [420, 180], [240, 150], [100, 230], [110, 430], [280, 540], [500, 520],
      [640, 360], [500, 200], [500, 110], [640, 90], [780, 110], [780, 200],
    ],
    start: { x: 1000, y: 520 },
    deck: { cx: 640, cy: 360, r: 130, hint: 0 },
    powerFrac: [0.18, 0.5, 0.82],
    oilFrac: [0.33, 0.66, 0.93],
  },
  {
    id: 'neon',
    name: 'NEON NIGHT CITY',
    subtitle: 'Street circuit · 90° corners · neon tunnel',
    theme: 'neon',
    halfWidth: 46,
    points: [
      [150, 560], [150, 190], [320, 170], [380, 170],
      [400, 320], [620, 320], [640, 170],
      [1130, 170], [1150, 300], [1020, 360], [1150, 420], [1150, 560],
      [900, 580], [840, 480], [840, 420], [660, 420], [660, 480], [600, 580], [380, 580],
    ],
    start: { x: 600, y: 580 },
    tunnel: { hint: { x: 1000, y: 170 } },
    powerFrac: [0.22, 0.52, 0.84],
    oilFrac: [0.36, 0.68, 0.94],
  },
  {
    id: 'volcano',
    name: 'LAVA VOLCANO',
    subtitle: 'Mountain road · narrow · lava bridge',
    theme: 'lava',
    halfWidth: 36,
    points: [
      [180, 170], [450, 150], [750, 190], [1080, 170],
      [1120, 220], [1080, 280],
      [700, 330], [400, 345], [180, 320],
      [160, 400], [180, 470],
      [500, 520], [800, 500], [1080, 480],
      [980, 400], [850, 370], [720, 295], [580, 260], [380, 250], [320, 245], [180, 170],
    ],
    start: { x: 500, y: 500 },
    deck: { cx: 772, cy: 324, r: 95, hint: 750 },
    lavaFrac: [0.12, 0.3, 0.47, 0.64, 0.8, 0.94],
    powerFrac: [0.2, 0.5, 0.8],
    oilFrac: [0.35, 0.65, 0.92],
  },
];

// ---- themes ----
//
// One palette per track. The road is drawn from the theme; decor kinds are
// per theme too (see track.js scatterDecor).
export const THEMES = {
  canyon: {
    bg0: '#f7c873', bg1: '#e08a3e', bg2: '#c96a2e',
    ground: '#e9b26c', groundDark: '#d18a44',
    road: '#3a3f4a', roadEdge: '#f5d76e', roadDash: '#f5d76e',
    accent: '#ffd60a', accent2: '#ff7a1a', accent3: '#b388ff',
    decor: ['rock', 'cactus', 'tires', 'bones'],
    particle: 'dust', sky: '#ff9a3d',
  },
  neon: {
    bg0: '#0b0e1a', bg1: '#141a30', bg2: '#0a0d18',
    ground: '#10142a', groundDark: '#0b0e1e',
    road: '#1c2138', roadEdge: '#00e5ff', roadDash: '#ff2ea6',
    accent: '#00e5ff', accent2: '#ff2ea6', accent3: '#b388ff',
    decor: ['billboard', 'pylon', 'grid'],
    particle: 'spark', sky: '#1a1440',
  },
  lava: {
    bg0: '#241410', bg1: '#17110f', bg2: '#100a08',
    ground: '#2a1a12', groundDark: '#1d120c',
    road: '#2a2320', roadEdge: '#ff5a00', roadDash: '#ffb300',
    accent: '#ff5a00', accent2: '#ffb300', accent3: '#ff3b30',
    decor: ['obsidian', 'crack', 'ember'],
    particle: 'dust', sky: '#3d0f08',
  },
};

// ---- cars ----
//
// Three pickable cars, each a different silhouette (wedge / round / box)
// with its own roof and spoiler shape. The player is always the brightest
// colour, with a white outline and an arrow above the car (see render.js).
export const CARS = [
  { id: 'dart', name: 'DART', color: '#ffcf3f', roof: '#fff3b0', shape: 'wedge', spoiler: 'wing', topSpeed: 360, accel: 430, grip: 2.1, desc: 'Fastest top speed. Loose in the corners.' },
  { id: 'wasp', name: 'WASP', color: '#ff5a3c', roof: '#ffb3a0', shape: 'round', spoiler: 'fin', topSpeed: 340, accel: 470, grip: 2.45, desc: 'Balanced. The all-rounder.' },
  { id: 'mule', name: 'MULE', color: '#5ac8fa', roof: '#c8ecff', shape: 'box', spoiler: 'double', topSpeed: 320, accel: 510, grip: 2.7, desc: 'Slowest, but grips hard and launches.' },
];

// Seven rivals: bold colours, big roof numbers, distinct spoiler shapes.
// Names show above a car when it is near the player, and on the minimap.
export const AI_NAMES = ['VEX', 'NOVA', 'ASH', 'RUE', 'KAI', 'MIRA', 'JUNO'];
export const AI_COLORS = ['#ff7a1a', '#7ee081', '#b388ff', '#ffffff', '#ff3b30', '#ffd60a', '#5ac8fa'];
export const AI_SHAPES = ['wedge', 'round', 'box', 'wedge', 'round', 'box', 'wedge'];
export const AI_SPOILERS = ['wing', 'fin', 'double', 'fin', 'wing', 'double', 'fin'];

// ---- physics ----
export const PHYSICS = {
  drag: 0.32, brake: 760, nitroBoost: 165, nitroDrain: 42, nitroMax: 100,
  driftMinSpeed: 150, driftNitro: 26,
  carRadius: 15, wallPush: 620, offTrackDrag: 1.2, offTrackCap: 260,
  // Drift combo: chaining drift builds a multiplier (see physics.js).
  comboWindow: 1.2, comboStep: 0.25,
  // Overdrive: hitting 100 nitro makes the next boost 1.6x for 2s.
  overdriveBoost: 1.6, overdriveSeconds: 2,
  // Hazards.
  oilSlipSeconds: 1.5, oilSpeedCap: 0.7, shieldSeconds: 3,
  lavaSlow: 0.985, nitroPadRefill: 60,
};

// ---- camera / race ----
export const CAMERA = { zoomNear: 1.0, zoomFar: 0.94, follow: 0.22, shakeDecay: 1.4, shakeMax: 11 };
export const RACE = {
  countLights: 3, lightSeconds: 0.72, goSeconds: 1.0,
  gridRows: 4, gridCols: 2, rowGap: 54, colGap: 40, maxRaceSeconds: 900,
  // Power-up pads respawn this long after being taken.
  padRespawnSeconds: 8,
};

// ---- modes / difficulty ----
export const MODES = [
  { id: 'quick', name: 'QUICK RACE', desc: 'One race, 4 laps, 8 drivers.' },
  { id: 'championship', name: 'CHAMPIONSHIP', desc: '3 tracks, 4 laps each. Points decide the champion.' },
  { id: 'timetrial', name: 'TIME TRIAL', desc: 'Just you and the clock. Best lap counts.' },
];
export const DIFFICULTIES = [
  { id: 'easy', name: 'EASY', skill: [0.76, 0.86], rubber: 0.03, aiNitro: 40, desc: 'Relaxed rivals.' },
  { id: 'normal', name: 'NORMAL', skill: [0.84, 0.98], rubber: 0.045, aiNitro: 55, desc: 'A real fight.' },
  { id: 'hard', name: 'HARD', skill: [0.92, 1.0], rubber: 0.06, aiNitro: 70, desc: 'Rivals drift, boost and hunt you down.' },
];

// ---- weather ----
//
// Rolled at race start from the seed. Rain and dust cut grip a little;
// embers are visual only. Shown in the HUD.
export const WEATHER = [
  { id: 'clear', name: 'CLEAR', grip: 1.0, weight: 60 },
  { id: 'rain', name: 'RAIN', grip: 0.93, weight: 20 },
  { id: 'dust', name: 'DUST STORM', grip: 0.96, weight: 12 },
  { id: 'embers', name: 'EMBERS', grip: 1.0, weight: 8 },
];
