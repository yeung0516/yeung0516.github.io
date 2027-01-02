/**
 * 霓虹巷走 — shared constants. Metres, seconds, radians.
 */
export const GAME_VERSION = "3.0.0";
export const GAME_TITLE = "霓虹巷走";
export const GAME_SUBTITLE = "方塊城";
export const STORAGE_KEY = "neon-alley-v3";

/** Production Worker. Override with ?server= for local wrangler. */
export const SERVER_URL = "https://hk-block-run.yeunghy0516.workers.dev";

export const GRID = 16;
export const SPACING = 32;
export const LANE_WIDTH = 1.7;
export const BASE_SPEED = 11.5;
export const MAX_SPEED = 18.5;
export const ROUND_SECONDS = 120;
export const JUNCTION_WINDOW = 9;

export const GRAVITY = 32;
export const JUMP_SPEED = 11.2;
export const SLIDE_DURATION = 0.7;
export const LANE_CHANGE_TIME = 0.12;

export const CAM_BACK = 9.2;
export const CAM_HEIGHT = 6.4;
export const CAM_LOOK_AHEAD = 26;
export const CAM_LOOK_HEIGHT = 1.1;

export const HEARTBEAT_MS = 10000;
export const MAX_ROOM = 100;

export const ACTIONS = Object.freeze({
  LEFT: "left",
  RIGHT: "right",
  JUMP: "jump",
  SLIDE: "slide",
  STRAIGHT: "straight",
  PAUSE: "pause",
  START: "start",
});

export function laneOffset(lane) {
  // Chase camera lookAt puts mathematical +right on screen-left at yaw 0.
  return -lane * LANE_WIDTH;
}

export function serverBase(search = "") {
  const params = new URLSearchParams(search);
  const override = params.get("server");
  const raw = (override || SERVER_URL).replace(/\/$/, "");
  return raw;
}

export function wsUrl(httpBase, roomId) {
  const u = new URL(httpBase);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  u.pathname = `/room/${encodeURIComponent(roomId)}`;
  u.search = "";
  return u.toString();
}
