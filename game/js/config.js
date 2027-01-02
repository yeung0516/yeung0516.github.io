/**
 * 霓虹巷走 — centralized constants.
 * Distances are metres, time is seconds, angles are radians.
 */
export const GAME_TITLE = "霓虹巷走";
export const GAME_SUBTITLE = "舊城夜奔";
export const STORAGE_KEY = "neon-alley-v1";

export const LANES = Object.freeze([-1, 0, 1]);
export const LANE_WIDTH = 2.15;

/**
 * Lane index -1 is runner-left / screen-left.
 * The chase camera looks along +forward; with yaw 0 that puts world -X on screen-right,
 * so lane offsets are negated relative to the mathematical right vector.
 */
export function laneOffset(lane) {
  return -lane * LANE_WIDTH;
}
export const TRACK_HALF_WIDTH = 3.55;
export const TRACK_THICKNESS = 0.42;

export const PHYS_HZ = 120;
export const PHYS_DT = 1 / PHYS_HZ;
export const MAX_FRAME_DT = 0.05;
export const MAX_PHYS_STEPS = 8;

export const GRAVITY = 32;
export const JUMP_SPEED = 11.4;
export const FAST_FALL_SPEED = -18;
export const COYOTE_TIME = 0.1;
export const JUMP_BUFFER = 0.14;
export const SLIDE_BUFFER = 0.14;
export const SLIDE_DURATION = 0.72;
export const LANE_CHANGE_TIME = 0.13;
export const TURN_WINDOW_BEFORE = 11;
export const TURN_WINDOW_AFTER = 0.42;

export const PLAYER_RADIUS = 0.34;
export const PLAYER_HEIGHT = 1.72;
export const PLAYER_SLIDE_HEIGHT = 0.78;
export const HIT_FORGIVE = 0.08;

export const BASE_SPEED = 12.2;
export const MAX_SPEED = 23.5;
export const SPEED_RAMP = 0.018;
export const BOOST_SPEED_MUL = 1.38;
export const STUMBLE_SPEED_MUL = 0.62;
export const STUMBLE_DURATION = 0.85;
export const STUMBLE_IFRAMES = 1.15;

export const WARDEN_START_GAP = 4.6;
export const WARDEN_MIN_GAP = 2.7;
export const WARDEN_CATCH_GAP = 1.85;
export const WARDEN_STUMBLE_CLOSE = 3.6;
export const WARDEN_RECOVER_RATE = 0.55;

export const SEGMENT_LENGTH = 20;
export const TURN_RADIUS = 9.5;
export const SEGMENTS_AHEAD = 10;
export const SEGMENTS_BEHIND = 3;
export const SAFE_SEGMENTS = 5;
export const FIRST_TURN_AT = 6;

export const COIN_VALUE = 10;
export const GEM_VALUE = 50;
export const DISTANCE_SCORE = 1.15;
export const COMBO_WINDOW = 1.35;
export const MAGNET_RADIUS = 5.4;
export const MAGNET_DURATION = 8;
export const SHIELD_DURATION = 10;
export const BOOST_DURATION = 4.2;
export const MULTIPLIER_DURATION = 9;

export const CAM_BACK = 10.2;
export const CAM_HEIGHT = 7.1;
export const CAM_LOOK_AHEAD = 22;
export const CAM_LOOK_HEIGHT = 0.05;
export const CAM_STIFFNESS = 11;
export const CAM_DAMPING = 6.4;
export const CAM_YAW_DAMP = 7.5;
export const CAM_FOV_BASE = 64;
export const CAM_FOV_PORTRAIT = 76;
export const CAM_FOV_BOOST = 72;
export const FOG_DENSITY = 0.0062;

export const QUALITY = Object.freeze({
  low: {
    dprCap: 1,
    shadows: false,
    shadowSize: 512,
    foliage: 0.35,
    particles: 0.4,
    antialias: false,
    water: false,
    pointLights: false,
  },
  medium: {
    dprCap: 1.35,
    shadows: true,
    shadowSize: 1024,
    foliage: 0.7,
    particles: 0.7,
    antialias: false,
    water: true,
    pointLights: false,
  },
  high: {
    dprCap: 2,
    shadows: true,
    shadowSize: 2048,
    foliage: 1,
    particles: 1,
    antialias: true,
    water: true,
    pointLights: true,
  },
});

export const ACTIONS = Object.freeze({
  LEFT: "left",
  RIGHT: "right",
  JUMP: "jump",
  SLIDE: "slide",
  PAUSE: "pause",
  START: "start",
});
