/**
 * Deterministic modular track generation: straights, 90° turns, obstacles, pickups.
 */
import {
  BASE_SPEED,
  FIRST_TURN_AT,
  LANE_WIDTH,
  MAX_SPEED,
  SAFE_SEGMENTS,
  SEGMENT_LENGTH,
  SEGMENTS_AHEAD,
  SEGMENTS_BEHIND,
  SPEED_RAMP,
  TURN_RADIUS,
} from "./config.js";
import { sampleSegment, segmentLength, turnArcLength } from "./math.js";

const _pos = { x: 0, y: 0, z: 0 };
const _yaw = { value: 0 };

function difficultyAt(distance) {
  return Math.min(1, distance / 1400);
}

function speedAt(distance, boost) {
  const raw = Math.min(MAX_SPEED, BASE_SPEED + distance * SPEED_RAMP);
  return boost ? raw * 1.38 : raw;
}

function placeCoins(rng, seg, lane, z0, count, arc) {
  for (let i = 0; i < count; i += 1) {
    const z = z0 + i * 1.35;
    if (z < 1.2 || z > segmentLength(seg) - 1.2) continue;
    const y = arc ? 0.9 + Math.sin((i / Math.max(1, count - 1)) * Math.PI) * 1.15 : 0.85;
    seg.coins.push({ lane, z, y, taken: false, gem: false });
  }
}

function addObstacle(seg, kind, lane, z, extra = {}) {
  seg.obstacles.push({
    kind,
    lane,
    z,
    taken: false,
    ...extra,
  });
}

function fillPattern(rng, seg, distance, index) {
  const len = segmentLength(seg);
  const diff = difficultyAt(distance);
  if (index < SAFE_SEGMENTS || seg.kind !== "straight") {
    const lane = rng.pick([-1, 0, 1]);
    placeCoins(rng, seg, lane, 4, 6, false);
    if (seg.kind !== "straight" && rng.chance(0.7)) {
      seg.coins.push({ lane: 0, z: len * 0.5, y: 1.05, taken: false, gem: rng.chance(0.25) });
    }
    return;
  }

  const roll = rng();
  if (roll < 0.14) {
    addObstacle(seg, "gap", 0, len * 0.5, { depth: 4.4 + diff * 1.4, allLanes: true });
    placeCoins(rng, seg, 0, len * 0.5 - 2.2, 5, true);
  } else if (roll < 0.28) {
    addObstacle(seg, "beam", 0, len * 0.52, { allLanes: true, width: 6.6, height: 0.38, y: 1.18 });
    placeCoins(rng, seg, rng.pick([-1, 0, 1]), 3.2, 4, false);
  } else if (roll < 0.44) {
    const blocked = rng.pick([-1, 0, 1]);
    addObstacle(seg, "barrier", blocked, len * 0.5, { width: 1.7, height: 1.7, depth: 0.7, y: 0 });
    const safe = [-1, 0, 1].filter((l) => l !== blocked);
    placeCoins(rng, seg, rng.pick(safe), 4, 6, false);
  } else if (roll < 0.56) {
    const blocked = rng.pick([-1, 0, 1]);
    addObstacle(seg, "hurdle", blocked, len * 0.48, { width: 1.7, height: 0.72, depth: 0.55, y: 0 });
    placeCoins(rng, seg, blocked, len * 0.48 - 1.6, 4, true);
  } else if (roll < 0.68 && diff > 0.12) {
    const open = rng.pick([-1, 0, 1]);
    for (const lane of [-1, 0, 1]) {
      if (lane !== open) addObstacle(seg, "barrier", lane, len * 0.5, { width: 1.7, height: 1.85, depth: 0.7, y: 0 });
    }
    placeCoins(rng, seg, open, 4.2, 6, false);
  } else if (roll < 0.78 && diff > 0.18) {
    addObstacle(seg, "gap", 0, len * 0.38, { depth: 3.8, allLanes: true });
    addObstacle(seg, "beam", 0, len * 0.72, { allLanes: true, width: 6.6, height: 0.38, y: 1.18 });
    placeCoins(rng, seg, 0, len * 0.38 - 2, 4, true);
  } else if (roll < 0.88 && diff > 0.22) {
    addObstacle(seg, "bridge", 0, len * 0.5, { depth: 8.5, allLanes: true, tilt: rng.range(-0.12, 0.12) });
    placeCoins(rng, seg, rng.pick([-1, 0, 1]), 5, 7, false);
  } else {
    const lane = rng.pick([-1, 0, 1]);
    placeCoins(rng, seg, lane, 3.5, 8, false);
    if (rng.chance(0.18 + diff * 0.2)) {
      addObstacle(seg, "pillar", rng.pick([-1, 1]), len * 0.62, { width: 0.9, height: 2.4, depth: 0.9, y: 0 });
    }
  }

  if (rng.chance(0.16 + diff * 0.1)) {
    const kinds = ["magnet", "shield", "boost", "multi"];
    seg.powerups.push({
      kind: rng.pick(kinds),
      lane: rng.pick([-1, 0, 1]),
      z: len * rng.range(0.28, 0.72),
      y: 1.15,
      taken: false,
    });
  }
  if (rng.chance(0.12 + diff * 0.08)) {
    seg.coins.push({
      lane: rng.pick([-1, 0, 1]),
      z: len * rng.range(0.3, 0.7),
      y: 1.2,
      taken: false,
      gem: true,
    });
  }
}

function nextPose(prev) {
  sampleSegment(prev, segmentLength(prev), 0, 0, _pos, _yaw);
  return { ox: _pos.x, oy: 0, oz: _pos.z, yaw: _yaw.value };
}

export function createWorld(rng) {
  const segments = [];
  let nextIndex = 0;
  let distanceCursor = 0;
  let turnsSince = 0;

  function makeSegment(prev) {
    const index = nextIndex;
    nextIndex += 1;
    const wantTurn = index >= FIRST_TURN_AT && turnsSince >= 4 && rng.chance(0.34 + Math.min(0.3, index * 0.01));
    const kind = wantTurn ? (rng.chance(0.5) ? "left" : "right") : "straight";
    if (kind === "straight") turnsSince += 1;
    else turnsSince = 0;

    const pose = prev ? nextPose(prev) : { ox: 0, oy: 0, oz: 0, yaw: 0 };
    const seg = {
      index,
      kind,
      ox: pose.ox,
      oy: pose.oy,
      oz: pose.oz,
      yaw: pose.yaw,
      length: SEGMENT_LENGTH,
      radius: TURN_RADIUS,
      distanceStart: distanceCursor,
      obstacles: [],
      coins: [],
      powerups: [],
      decorSeed: rng.int(1, 1e9),
    };
    const len = segmentLength(seg);
    fillPattern(rng, seg, distanceCursor, index);
    distanceCursor += len;
    return seg;
  }

  function ensure(playerDistance) {
    while (segments.length === 0 || segments[segments.length - 1].distanceStart < playerDistance + SEGMENTS_AHEAD * SEGMENT_LENGTH) {
      segments.push(makeSegment(segments[segments.length - 1] || null));
    }
    while (segments.length > SEGMENTS_AHEAD + SEGMENTS_BEHIND + 2
      && segments[0].distanceStart + segmentLength(segments[0]) < playerDistance - SEGMENTS_BEHIND * SEGMENT_LENGTH) {
      segments.shift();
    }
  }

  function segmentAtDistance(distance) {
    for (let i = 0; i < segments.length; i += 1) {
      const seg = segments[i];
      const len = segmentLength(seg);
      if (distance >= seg.distanceStart && distance < seg.distanceStart + len) return seg;
    }
    return segments[segments.length - 1] || null;
  }

  function segmentByIndex(index) {
    for (let i = 0; i < segments.length; i += 1) {
      if (segments[i].index === index) return segments[i];
    }
    return null;
  }

  ensure(0);

  return {
    segments,
    ensure,
    segmentAtDistance,
    segmentByIndex,
    speedAt,
    difficultyAt,
    laneX: (lane) => lane * LANE_WIDTH,
    reset(nextRng) {
      rng = nextRng;
      segments.length = 0;
      nextIndex = 0;
      distanceCursor = 0;
      turnsSince = 0;
      ensure(0);
    },
  };
}

export function upcomingTurn(world, distance) {
  const here = world.segmentAtDistance(distance);
  if (!here) return null;
  if (here.kind !== "straight") return here;
  const next = world.segmentByIndex(here.index + 1);
  if (next && next.kind !== "straight") return next;
  return null;
}
