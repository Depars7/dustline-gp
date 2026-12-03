// DUSTLINE GP — input.
//
// One job: turn keys and fingers into named actions. Gameplay never reads
// a key directly: it reads steer/gas/brake/nitro (held) and the edge
// actions confirm/pause/restart/mute/select. Touch routes through the
// same actions, so a finger and a keyboard are indistinguishable downstream.

// Edge actions, consumed by takeActions().
export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_RESTART = 4;
export const ACTION_MUTE = 8;
export const ACTION_LEFT = 16;
export const ACTION_RIGHT = 32;

const KEY_GAS = new Set(['ArrowUp', 'KeyW']);
const KEY_BRAKE = new Set(['ArrowDown', 'KeyS']);
const KEY_LEFT = new Set(['ArrowLeft', 'KeyA']);
const KEY_RIGHT = new Set(['ArrowRight', 'KeyD']);

/**
 * Touch buttons live in canvas space (1280x720) and are drawn by the
 * renderer from this same table, so hit and picture can never drift apart.
 */
export const TOUCH_BUTTONS = [
  { id: 'left', x: 36, y: 566, w: 104, h: 118, label: '◀' },
  { id: 'right', x: 152, y: 566, w: 104, h: 118, label: '▶' },
  { id: 'brake', x: 1024, y: 566, w: 104, h: 118, label: 'BRK' },
  { id: 'gas', x: 1140, y: 566, w: 104, h: 118, label: 'GAS' },
  { id: 'nitro', x: 1082, y: 452, w: 104, h: 96, label: 'N₂O' },
];

export function createInput(canvas) {
  const keys = new Set();
  const touches = new Map(); // pointerId -> button id
  let edges = 0;
  let usedTouch = false;

  function pressEdge(bit) {
    edges |= bit;
  }

  function onKeyDown(e) {
    if (e.repeat) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    keys.add(e.code);
    if (e.code === 'Space' || e.code === 'Enter') pressEdge(ACTION_CONFIRM);
    else if (e.code === 'KeyP' || e.code === 'Escape') pressEdge(ACTION_PAUSE);
    else if (e.code === 'KeyR') pressEdge(ACTION_RESTART);
    else if (e.code === 'KeyM') pressEdge(ACTION_MUTE);
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA') pressEdge(ACTION_LEFT);
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') pressEdge(ACTION_RIGHT);
  }

  function onKeyUp(e) {
    keys.delete(e.code);
  }

  function toCanvas(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * 1280,
      y: ((e.clientY - rect.top) / rect.height) * 720,
    };
  }

  function buttonAt(x, y) {
    return TOUCH_BUTTONS.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) || null;
  }

  function onPointerDown(e) {
    usedTouch = true;
    const p = toCanvas(e);
    const b = buttonAt(p.x, p.y);
    if (b) {
      touches.set(e.pointerId, b.id);
      e.preventDefault();
    } else {
      // A tap anywhere else is a confirm (start the race, dismiss a panel).
      pressEdge(ACTION_CONFIRM);
    }
  }

  function onPointerUp(e) {
    touches.delete(e.pointerId);
  }

  function onPointerCancel(e) {
    touches.delete(e.pointerId);
  }

  function onBlur() {
    keys.clear();
    touches.clear();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', onPointerUp);

  function held(id) {
    for (const v of touches.values()) if (v === id) return true;
    return false;
  }

  return {
    /** Edge actions since the last call; reading consumes them. */
    takeActions() {
      const out = edges;
      edges = 0;
      return out;
    },

    /** Continuous driving state, from keys or touch, whichever is live. */
    axis() {
      let steer = 0;
      if (keys.has('ArrowLeft') || keys.has('KeyA') || held('left')) steer -= 1;
      if (keys.has('ArrowRight') || keys.has('KeyD') || held('right')) steer += 1;
      const gas = keys.has('ArrowUp') || keys.has('KeyW') || held('gas') ? 1 : 0;
      const brake = keys.has('ArrowDown') || keys.has('KeyS') || held('brake') ? 1 : 0;
      const nitro = keys.has('Space') || held('nitro');
      return { steer, throttle: gas, brake, nitro };
    },

    /** True once a finger has touched the game: show the touch buttons. */
    get touchUsed() {
      return usedTouch;
    },

    /** Which touch buttons are held right now (for drawing them pressed). */
    touchHeld() {
      const out = new Set();
      for (const v of touches.values()) out.add(v);
      return out;
    },

    /** Is this key currently down (for menus that read raw arrows)? */
    keyDown(code) {
      return keys.has(code);
    },
  };
}
