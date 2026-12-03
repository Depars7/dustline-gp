// DUSTLINE GP v2 — input.
//
// One job: turn keys and fingers into named actions. Gameplay never reads
// a key directly: it reads steer/gas/brake/nitro/drift (held) and the edge
// actions confirm/pause/restart/mute/up/down/left/right. Touch routes
// through the same buttons the renderer draws, so what you see is what
// you press. Portrait buttons are >= 120 canvas px (about 65 CSS px on a
// 390px-wide phone), landscape buttons keep the v1 layout.

export const ACTION_CONFIRM = 1 << 0;
export const ACTION_PAUSE = 1 << 1;
export const ACTION_RESTART = 1 << 2;
export const ACTION_MUTE = 1 << 3;
export const ACTION_UP = 1 << 4;
export const ACTION_DOWN = 1 << 5;
export const ACTION_LEFT = 1 << 6;
export const ACTION_RIGHT = 1 << 7;

const keys = new Set();
let edgeBits = 0;
let canvasEl = null;
let portraitMode = false;
// Buttons currently held by touch (ids), for the renderer highlight.
export const touchPressed = new Set();
// Active touch pointers: pointerId -> button id (or null for a tap).
const activePointers = new Map();

// Landscape layout (canvas 1280x720): steer left/right, brake, gas on the
// bottom row, nitro above gas. Kept from v1.
const BUTTONS_LANDSCAPE = [
  { id: 'left', label: '◀', x: 24, y: 566, w: 104, h: 118 },
  { id: 'right', label: '▶', x: 140, y: 566, w: 104, h: 118 },
  { id: 'brake', label: 'BRAKE', x: 1064, y: 566, w: 104, h: 118 },
  { id: 'gas', label: 'GAS', x: 1180, y: 566, w: 104, h: 118 },
  { id: 'nitro', label: 'NITRO', x: 1082, y: 452, w: 104, h: 96 },
  { id: 'drift', label: 'DRIFT', x: 940, y: 566, w: 104, h: 118 },
];

// Portrait layout (canvas 720x1280): big buttons, steer bottom-left,
// gas/brake bottom-right, nitro + drift above them.
const BUTTONS_PORTRAIT = [
  { id: 'left', label: '◀', x: 16, y: 1080, w: 150, h: 150 },
  { id: 'right', label: '▶', x: 182, y: 1080, w: 150, h: 150 },
  { id: 'gas', label: 'GAS', x: 556, y: 1080, w: 148, h: 150 },
  { id: 'brake', label: 'BRAKE', x: 392, y: 1080, w: 148, h: 150 },
  { id: 'nitro', label: 'NITRO', x: 556, y: 912, w: 148, h: 148 },
  { id: 'drift', label: 'DRIFT', x: 392, y: 912, w: 148, h: 148 },
];

/** The touch button layout for the current orientation. */
export function touchButtons(portrait) {
  return portrait ? BUTTONS_PORTRAIT : BUTTONS_LANDSCAPE;
}

export function setPortrait(p) {
  portraitMode = p;
}

function buttonAt(x, y) {
  const buttons = touchButtons(portraitMode);
  for (const b of buttons) {
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
  }
  return null;
}

/** Bind keyboard + pointer listeners to the canvas. */
export function bind(canvas) {
  canvasEl = canvas;
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'Space' || e.code === 'Enter') edgeBits |= ACTION_CONFIRM;
    if (e.code === 'KeyP' || e.code === 'Escape') edgeBits |= ACTION_PAUSE;
    if (e.code === 'KeyR') edgeBits |= ACTION_RESTART;
    if (e.code === 'KeyM') edgeBits |= ACTION_MUTE;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') edgeBits |= ACTION_UP;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') edgeBits |= ACTION_DOWN;
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') edgeBits |= ACTION_LEFT;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') edgeBits |= ACTION_RIGHT;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('pointerdown', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const b = buttonAt(x, y);
    if (b) {
      activePointers.set(e.pointerId, b.id);
      touchPressed.add(b.id);
    } else {
      // A tap elsewhere is a confirm (menu select, race start).
      activePointers.set(e.pointerId, null);
      edgeBits |= ACTION_CONFIRM;
    }
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointerup', (e) => {
    const id = activePointers.get(e.pointerId);
    if (id) touchPressed.delete(id);
    activePointers.delete(e.pointerId);
  });
  canvas.addEventListener('pointercancel', (e) => {
    const id = activePointers.get(e.pointerId);
    if (id) touchPressed.delete(id);
    activePointers.delete(e.pointerId);
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
}

/** The held driving input for this frame. */
export function axis() {
  const left = keys.has('ArrowLeft') || keys.has('KeyA') || touchPressed.has('left');
  const right = keys.has('ArrowRight') || keys.has('KeyD') || touchPressed.has('right');
  const up = keys.has('ArrowUp') || keys.has('KeyW') || touchPressed.has('gas');
  const down = keys.has('ArrowDown') || keys.has('KeyS') || touchPressed.has('brake');
  return {
    steer: (right ? 1 : 0) - (left ? 1 : 0),
    throttle: up ? 1 : 0,
    brake: down ? 1 : 0,
    nitro: keys.has('Space') || touchPressed.has('nitro'),
    drift: keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('KeyF') || touchPressed.has('drift'),
  };
}

/** Edge-triggered actions since the last call (cleared on read). */
export function readEdges() {
  const bits = edgeBits;
  edgeBits = 0;
  return bits;
}

/** True when any touch button is currently held (shows the touch UI). */
export function anyTouch() {
  return touchPressed.size > 0;
}
