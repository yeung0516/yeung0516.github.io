/**
 * Deterministic auto-runner on the city graph.
 * Position is reconstructed from start, route choices, and elapsed time.
 */
import {
  BASE_SPEED,
  GRAVITY,
  JUMP_SPEED,
  JUNCTION_WINDOW,
  LANE_CHANGE_TIME,
  MAX_SPEED,
  SLIDE_DURATION,
  laneOffset,
} from "./config.js";
import {
  classifyExit,
  defaultExit,
  exitsFrom,
  headingOf,
  obstaclesOnEdge,
  sampleEdge,
  startNode,
} from "./city.js";

const _pose = { x: 0, y: 0, z: 0, yaw: 0 };

export function createRunner(city, opts) {
  const start = Number.isFinite(opts.startNode) ? opts.startNode : startNode(city, city.seed, opts.playerKey || 1);
  const first = city.adj[start][0];
  return {
    id: opts.id || "local",
    name: opts.name || "你",
    avatar: opts.avatar || "office",
    bot: Boolean(opts.bot),
    startNode: start,
    from: start,
    to: first.to,
    edge: first.edge,
    dist: 0,
    lane: 0,
    laneX: 0,
    laneFrom: 0,
    laneT: 1,
    y: 0,
    vy: 0,
    grounded: true,
    sliding: false,
    slideT: 0,
    yaw: headingOf(city, start, first.to),
    speed: BASE_SPEED,
    distance: 0,
    score: 0,
    coins: 0,
    crashed: false,
    safe: Boolean(opts.safe),
    crashReason: "",
    pending: null,
    choiceLog: [],
    time: 0,
    boostT: 0,
  };
}

export function queueChoice(runner, kind) {
  runner.pending = kind;
}

function applyLane(runner, dir) {
  const next = Math.max(-1, Math.min(1, runner.lane + dir));
  if (next === runner.lane) return;
  runner.laneFrom = runner.laneX;
  runner.lane = next;
  runner.laneT = 0;
}

export function applyAction(city, runner, action) {
  if (runner.crashed) return;
  const edge = city.edges[runner.edge];
  const remain = edge.len - runner.dist;
  const atJunction = remain <= JUNCTION_WINDOW;
  if (action === "left" || action === "right" || action === "straight") {
    if (atJunction) {
      runner.pending = action;
      return;
    }
    if (action === "left") applyLane(runner, -1);
    if (action === "right") applyLane(runner, 1);
    return;
  }
  if (action === "jump" && runner.grounded) {
    runner.vy = JUMP_SPEED;
    runner.grounded = false;
    runner.sliding = false;
  }
  if (action === "slide" && runner.grounded) {
    runner.sliding = true;
    runner.slideT = SLIDE_DURATION;
  }
}

function chooseNext(city, runner) {
  const arrival = runner.yaw;
  const exits = exitsFrom(city, runner.to, runner.from);
  let picked = null;
  if (runner.pending) {
    picked = exits.find((exit) => classifyExit(arrival, exit.heading) === runner.pending) || null;
    runner.choiceLog.push({ node: runner.to, choice: runner.pending, used: Boolean(picked) });
  }
  if (!picked) picked = defaultExit(city, runner.to, runner.from, arrival);
  runner.pending = null;
  runner.from = runner.to;
  runner.to = picked.to;
  runner.edge = picked.edge;
  runner.dist = 0;
  runner.yaw = headingOf(city, runner.from, runner.to);
}

function hitObstacle(city, runner) {
  if (runner.safe) return;
  const obs = obstaclesOnEdge(city, runner.edge);
  for (const ob of obs) {
    if (Math.abs(runner.dist - ob.z) > 1.1) continue;
    if (!ob.allLanes && ob.lane !== runner.lane) continue;
    if (ob.kind === "gap" && runner.y > 0.4) continue;
    if (ob.kind === "beam" && runner.sliding) continue;
    if (ob.kind === "taxi" && runner.y > 0.7) continue;
    runner.crashed = true;
    runner.crashReason = ob.kind;
    return;
  }
}

export function stepRunner(city, runner, dt) {
  if (runner.crashed) return runner;
  runner.time += dt;
  const ramp = Math.min(1, runner.distance / 800);
  runner.speed = BASE_SPEED + (MAX_SPEED - BASE_SPEED) * ramp + (runner.boostT > 0 ? 2.2 : 0);
  if (runner.boostT > 0) runner.boostT -= dt;

  if (runner.laneT < 1) {
    runner.laneT = Math.min(1, runner.laneT + dt / LANE_CHANGE_TIME);
    const target = laneOffset(runner.lane);
    runner.laneX = runner.laneFrom + (target - runner.laneFrom) * runner.laneT;
  } else {
    runner.laneX = laneOffset(runner.lane);
  }

  if (!runner.grounded) {
    runner.vy -= GRAVITY * dt;
    runner.y += runner.vy * dt;
    if (runner.y <= 0) {
      runner.y = 0;
      runner.vy = 0;
      runner.grounded = true;
    }
  }
  if (runner.slideT > 0) {
    runner.slideT -= dt;
    if (runner.slideT <= 0) runner.sliding = false;
  }

  runner.dist += runner.speed * dt;
  runner.distance += runner.speed * dt;
  runner.score += runner.speed * dt;
  const edge = city.edges[runner.edge];
  if (runner.dist >= edge.len) chooseNext(city, runner);
  hitObstacle(city, runner);
  sampleEdge(city, runner.edge, Math.min(runner.dist, city.edges[runner.edge].len), runner.laneX, _pose);
  runner.x = _pose.x;
  runner.yWorld = _pose.y + runner.y;
  runner.z = _pose.z;
  runner.yaw = _pose.yaw;
  return runner;
}

export function poseOf(city, runner) {
  sampleEdge(city, runner.edge, Math.min(runner.dist, city.edges[runner.edge].len), runner.laneX, _pose);
  return { x: _pose.x, y: _pose.y + runner.y, z: _pose.z, yaw: _pose.yaw };
}

/** Replay a runner from t=0 using recorded choices. Used to validate finishes. */
export function replayDistance(city, start, choices, seconds, step = 1 / 30) {
  const runner = createRunner(city, { startNode: start, playerKey: 1 });
  let choiceIndex = 0;
  for (let t = 0; t < seconds; t += step) {
    const edge = city.edges[runner.edge];
    if (edge.len - runner.dist <= JUNCTION_WINDOW && choices[choiceIndex]) {
      runner.pending = choices[choiceIndex];
      choiceIndex += 1;
    }
    stepRunner(city, runner, step);
    if (runner.crashed) break;
  }
  return runner;
}
