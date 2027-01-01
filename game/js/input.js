/**
 * Keyboard, mouse, and swipe input with buffering-friendly action events.
 * Touch listeners on the game surface call preventDefault to stop iOS gestures.
 */
import { ACTIONS } from "./config.js";

const SWIPE_MIN = 28;
const SWIPE_MAX_TIME = 450;

export function createInput(surface, onAction) {
  const keys = new Set();
  let pointer = null;
  let enabled = true;

  function emit(action) {
    if (!enabled) return;
    onAction(action);
  }

  function onKeyDown(event) {
    if (event.repeat) return;
    const key = event.key;
    keys.add(key);
    if (key === "ArrowLeft" || key === "a" || key === "A") {
      event.preventDefault();
      emit(ACTIONS.LEFT);
    } else if (key === "ArrowRight" || key === "d" || key === "D") {
      event.preventDefault();
      emit(ACTIONS.RIGHT);
    } else if (key === "ArrowUp" || key === "w" || key === "W" || key === " ") {
      event.preventDefault();
      emit(ACTIONS.JUMP);
    } else if (key === "ArrowDown" || key === "s" || key === "S") {
      event.preventDefault();
      emit(ACTIONS.SLIDE);
    } else if (key === "Escape" || key === "p" || key === "P") {
      event.preventDefault();
      emit(ACTIONS.PAUSE);
    } else if (key === "Enter") {
      event.preventDefault();
      emit(ACTIONS.START);
    }
  }

  function onKeyUp(event) {
    keys.delete(event.key);
  }

  function beginPointer(id, x, y, time) {
    pointer = { id, x, y, time };
  }

  function endPointer(id, x, y, time) {
    if (!pointer || pointer.id !== id) return;
    const dx = x - pointer.x;
    const dy = y - pointer.y;
    const dt = time - pointer.time;
    pointer = null;
    if (dt > SWIPE_MAX_TIME) return;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    if (adx < SWIPE_MIN && ady < SWIPE_MIN) return;
    if (adx > ady) emit(dx < 0 ? ACTIONS.LEFT : ACTIONS.RIGHT);
    else emit(dy < 0 ? ACTIONS.JUMP : ACTIONS.SLIDE);
  }

  function onTouchStart(event) {
    if (event.target.closest("button, a, input, select, label")) return;
    event.preventDefault();
    const t = event.changedTouches[0];
    beginPointer(t.identifier, t.clientX, t.clientY, event.timeStamp);
  }

  function onTouchMove(event) {
    if (event.target.closest("button, a, input, select, label")) return;
    event.preventDefault();
  }

  function onTouchEnd(event) {
    if (!pointer) return;
    event.preventDefault();
    const t = event.changedTouches[0];
    endPointer(t.identifier, t.clientX, t.clientY, event.timeStamp);
  }

  function onPointerDown(event) {
    if (event.pointerType === "touch") return;
    if (event.target.closest("button, a, input, select, label")) return;
    beginPointer(event.pointerId, event.clientX, event.clientY, event.timeStamp);
  }

  function onPointerUp(event) {
    if (event.pointerType === "touch") return;
    endPointer(event.pointerId, event.clientX, event.clientY, event.timeStamp);
  }

  function preventGesture(event) {
    event.preventDefault();
  }

  window.addEventListener("keydown", onKeyDown, { passive: false });
  window.addEventListener("keyup", onKeyUp);
  surface.addEventListener("touchstart", onTouchStart, { passive: false });
  surface.addEventListener("touchmove", onTouchMove, { passive: false });
  surface.addEventListener("touchend", onTouchEnd, { passive: false });
  surface.addEventListener("touchcancel", onTouchEnd, { passive: false });
  surface.addEventListener("pointerdown", onPointerDown);
  surface.addEventListener("pointerup", onPointerUp);
  surface.addEventListener("gesturestart", preventGesture);
  document.addEventListener("gesturestart", preventGesture);

  return {
    setEnabled(value) {
      enabled = Boolean(value);
    },
    dispose() {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      surface.removeEventListener("touchstart", onTouchStart);
      surface.removeEventListener("touchmove", onTouchMove);
      surface.removeEventListener("touchend", onTouchEnd);
      surface.removeEventListener("touchcancel", onTouchEnd);
      surface.removeEventListener("pointerdown", onPointerDown);
      surface.removeEventListener("pointerup", onPointerUp);
      surface.removeEventListener("gesturestart", preventGesture);
      document.removeEventListener("gesturestart", preventGesture);
    },
  };
}
