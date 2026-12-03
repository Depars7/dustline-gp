// DUSTLINE GP — tuning constants.
//
// One file, one job: every number the game balances on lives here, so a
// retune never means hunting through the physics, the AI or the renderer.
// Units: pixels, seconds, radians. Speeds are px/s.
export const VIEW = { width: 1280, height: 720 };
export const STEP = 1 / 60;
export const LAPS = 3;
export const BEST_KEY = 'dustline-gp-best-ms';

// The circuit: a Gerono lemniscate (a figure-8) centred on the frame.
// a sets the left-right reach, b the top-bottom reach of each loop.
// startT is where the start/finish line sits, on the lower-right sweep.
export const TRACK = {
  cx: 640,
  cy: 372,
  a: 545,
  b: 520,
  samples: 720,
  halfWidth: 46,
  startT: Math.PI / 4,
  // The second pass through the centre (t in the second loop) runs on the
  // bridge; the first pass runs underneath it.
  bridgeRadius: 120,
};

// The three cars the player can pick. Silhouette first, colour second:
// each shape is a different polygon, so the cars read apart even in grey.
export const CARS = [
  {
    id: 'dart',
    name: 'COMET DART',
    shape: 'wedge',
    color: '#ffcf3f',
    accent: '#e2543e',
    topSpeed: 472,
    accel: 330,
    grip: 0.86,
    turn: 2.9,
    nitroGain: 1.0,
    blurb: 'Top speed monster. Slides wide — brake early, trust the drift.',
  },
  {
    id: 'wasp',
    name: 'DUNE WASP',
    shape: 'round',
    color: '#ff5d8f',
    accent: '#7b2d8b',
    topSpeed: 442,
    accel: 352,
    grip: 1.0,
    turn: 3.15,
    nitroGain: 1.35,
    blurb: 'Balanced sting. Charges nitro fastest — drift everything.',
  },
  {
    id: 'mule',
    name: 'CANYON MULE',
    shape: 'box',
    color: '#4fc3f7',
    accent: '#274b8f',
    topSpeed: 406,
    accel: 382,
    grip: 1.16,
    turn: 2.55,
    nitroGain: 0.8,
    blurb: 'Grips like a goat. Slowest top end, fastest out of corners.',
  },
];

// The AI field's paint. The player always drives their picked car; the
// seven rivals cycle these colours (and the three shapes above).
export const AI_COLORS = ['#ff7a1a', '#7ee081', '#b388ff', '#ffffff', '#ff3b30', '#ffd60a', '#5ac8fa'];

// How the car answers the road. grip scales how fast velocity catches the
// nose; driftGrip is the grip while sliding. Numbers tuned by driving.
export const PHYSICS = {
  drag: 0.32, // 1/s of speed lost to rolling drag
  brake: 760, // px/s^2
  reverseTop: 120,
  offTrackDrag: 1.5, // extra drag in the sand
  offTrackTop: 205, // speed cap in the sand (px/s)
  wallPush: 620, // px/s^2 shove back onto the road
  wallScrape: 0.985, // speed kept per step while scraping the edge
  nitroBoost: 165, // extra top speed while nitro burns (px/s)
  nitroAccel: 260, // extra accel while nitro burns (px/s^2)
  nitroDrain: 42, // nitro units burned per second
  nitroMax: 100,
  driftMinSpeed: 150, // below this the car will not break loose
  driftGrip: 0.34, // velocity-catch rate while sliding (vs grip 0.86-1.16)
  driftNitro: 26, // nitro units earned per second of real slide
  carRadius: 15, // collision circle
};

// The camera: the whole circuit stays in frame (criterion 1), so zoom is a
// gentle pulse around the player, never a scroll.
export const CAMERA = {
  zoomNear: 1.0, // at standstill
  zoomFar: 0.94, // at top speed
  follow: 0.22, // how far the focus leans toward the player
  shakeDecay: 1.4, // trauma lost per real second
  shakeMax: 11, // px at trauma 1
};

// Countdown pacing and the race clock.
export const RACE = {
  countLights: 3,
  lightSeconds: 0.72,
  goSeconds: 1.0,
  gridRows: 4,
  gridCols: 2,
  gridRowGap: 54, // px along the track between rows
  gridColGap: 40, // px across the track between columns
  maxRaceSeconds: 600,
};
