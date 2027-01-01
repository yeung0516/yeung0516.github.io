/**
 * Fixed-timestep runner simulation: lanes, jump/slide, coyote time, collisions.
 * Arcade-fair hitboxes; crash uses a short physically integrated tumble.
 */
import {
  BOOST_DURATION,
  COIN_VALUE,
  COMBO_WINDOW,
  COYOTE_TIME,
  DISTANCE_SCORE,
  FAST_FALL_SPEED,
  GEM_VALUE,
  GRAVITY,
  HIT_FORGIVE,
  JUMP_BUFFER,
  JUMP_SPEED,
  LANE_CHANGE_TIME,
  LANE_WIDTH,
  MAGNET_DURATION,
  MAGNET_RADIUS,
  MULTIPLIER_DURATION,
  PHYS_DT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  PLAYER_SLIDE_HEIGHT,
  SHIELD_DURATION,
  SLIDE_BUFFER,
  SLIDE_DURATION,
  STUMBLE_DURATION,
  STUMBLE_IFRAMES,
  STUMBLE_SPEED_MUL,
  TURN_WINDOW_AFTER,
  TURN_WINDOW_BEFORE,
  WARDEN_CATCH_GAP,
  WARDEN_MIN_GAP,
  WARDEN_RECOVER_RATE,
  WARDEN_START_GAP,
  WARDEN_STUMBLE_CLOSE,
} from "./config.js";
import { clamp, lerp, sampleSegment, segmentLength, smoothstep } from "./math.js";
import { upcomingTurn } from "./world.js";

function makePlayer() {
  return {
    distance: 0,
    z: 0,
    segIndex: 0,
    lane: 0,
    laneX: 0,
    laneFrom: 0,
    laneT: 1,
    y: 0,
    vy: 0,
    yaw: 0,
    grounded: true,
    sliding: false,
    slideT: 0,
    coyote: 0,
    jumpBuf: 0,
    slideBuf: 0,
    stumbleT: 0,
    iframeT: 0,
    alive: true,
    falling: false,
    fallVy: 0,
    turnArmed: null,
    speed: 12,
  };
}

export function createSim(world) {
  const player = makePlayer();
  const prev = makePlayer();
  const events = [];
  const pose = { x: 0, y: 0, z: 0 };
  const yawBox = { value: 0 };

  const state = {
    player,
    prev,
    score: 0,
    coins: 0,
    gems: 0,
    combo: 0,
    comboT: 0,
    multiplier: 1,
    distance: 0,
    magnetT: 0,
    shieldT: 0,
    boostT: 0,
    multiT: 0,
    wardenGap: WARDEN_START_GAP,
    time: 0,
    crashed: false,
    crashReason: "",
    ragdoll: null,
  };

  function emit(type, extra) {
    events.push(extra ? { type, ...extra } : { type });
  }

  function currentSeg() {
    return world.segmentByIndex(player.segIndex) || world.segmentAtDistance(player.distance);
  }

  function copyPlayer(dst, src) {
    dst.distance = src.distance;
    dst.z = src.z;
    dst.segIndex = src.segIndex;
    dst.lane = src.lane;
    dst.laneX = src.laneX;
    dst.laneFrom = src.laneFrom;
    dst.laneT = src.laneT;
    dst.y = src.y;
    dst.vy = src.vy;
    dst.yaw = src.yaw;
    dst.grounded = src.grounded;
    dst.sliding = src.sliding;
    dst.slideT = src.slideT;
    dst.coyote = src.coyote;
    dst.jumpBuf = src.jumpBuf;
    dst.slideBuf = src.slideBuf;
    dst.stumbleT = src.stumbleT;
    dst.iframeT = src.iframeT;
    dst.alive = src.alive;
    dst.falling = src.falling;
    dst.fallVy = src.fallVy;
    dst.turnArmed = src.turnArmed;
    dst.speed = src.speed;
  }

  function height() {
    return player.sliding ? PLAYER_SLIDE_HEIGHT : PLAYER_HEIGHT;
  }

  function overGap(seg, z) {
    for (let i = 0; i < seg.obstacles.length; i += 1) {
      const o = seg.obstacles[i];
      if (o.kind !== "gap") continue;
      const half = o.depth * 0.5;
      if (z > o.z - half && z < o.z + half) return true;
    }
    return false;
  }

  function queueJump() {
    player.jumpBuf = JUMP_BUFFER;
  }

  function queueSlide() {
    player.slideBuf = SLIDE_BUFFER;
  }

  function tryJump() {
    if (player.sliding) {
      player.sliding = false;
      player.slideT = 0;
    }
    if (player.grounded || player.coyote > 0) {
      player.vy = JUMP_SPEED;
      player.grounded = false;
      player.coyote = 0;
      player.jumpBuf = 0;
      emit("jump");
      return true;
    }
    return false;
  }

  function trySlide() {
    if (!player.grounded) {
      player.vy = Math.min(player.vy, FAST_FALL_SPEED);
      player.slideBuf = SLIDE_BUFFER;
      return;
    }
    player.sliding = true;
    player.slideT = SLIDE_DURATION;
    player.slideBuf = 0;
    emit("slide");
  }

  function changeLane(dir) {
    const turn = upcomingTurn(world, player.distance);
    if (turn) {
      const onTurn = player.segIndex === turn.index;
      const remain = turn.distanceStart - player.distance;
      const inWindow = onTurn
        ? player.z <= segmentLength(turn) * TURN_WINDOW_AFTER
        : remain <= TURN_WINDOW_BEFORE && remain >= -0.05;
      if (inWindow) {
        player.turnArmed = dir < 0 ? "left" : "right";
        emit("turn-arm", { dir: player.turnArmed });
        return;
      }
    }
    const next = clamp(player.lane + dir, -1, 1);
    if (next === player.lane && player.laneT >= 1) return;
    player.laneFrom = player.laneX;
    player.lane = next;
    player.laneT = 0;
    emit("lane");
  }

  function collectPickups(seg) {
    const magnet = state.magnetT > 0;
    for (let i = 0; i < seg.coins.length; i += 1) {
      const c = seg.coins[i];
      if (c.taken) continue;
      const dx = (c.lane * LANE_WIDTH) - player.laneX;
      const dz = (seg.distanceStart + c.z) - player.distance;
      const dy = c.y - (player.y + 0.7);
      const dist = Math.hypot(dx, dy, dz);
      if (magnet && dist < MAGNET_RADIUS) {
        c.lane = player.lane;
      }
      const reach = magnet ? 1.35 : 0.85;
      if (Math.abs(dx) < reach && Math.abs(dz) < reach && Math.abs(dy) < 1.25) {
        c.taken = true;
        if (c.gem) {
          state.gems += 1;
          state.score += GEM_VALUE * state.multiplier;
          emit("gem");
        } else {
          state.coins += 1;
          state.combo += 1;
          state.comboT = COMBO_WINDOW;
          const comboMul = 1 + Math.min(4, Math.floor(state.combo / 8));
          state.score += COIN_VALUE * state.multiplier * comboMul;
          emit("coin");
        }
      }
    }
    for (let i = 0; i < seg.powerups.length; i += 1) {
      const p = seg.powerups[i];
      if (p.taken) continue;
      const dx = (p.lane * LANE_WIDTH) - player.laneX;
      const dz = (seg.distanceStart + p.z) - player.distance;
      if (Math.abs(dx) < 0.95 && Math.abs(dz) < 0.95 && Math.abs(p.y - (player.y + 0.8)) < 1.4) {
        p.taken = true;
        if (p.kind === "magnet") state.magnetT = MAGNET_DURATION;
        if (p.kind === "shield") state.shieldT = SHIELD_DURATION;
        if (p.kind === "boost") state.boostT = BOOST_DURATION;
        if (p.kind === "multi") {
          state.multiT = MULTIPLIER_DURATION;
          state.multiplier = 2;
        }
        emit("power", { kind: p.kind });
      }
    }
  }

  function hitObstacle(seg) {
    if (player.iframeT > 0 || state.boostT > 0) return;
    const ph = height();
    const pMinY = player.y;
    const pMaxY = player.y + ph;
    for (let i = 0; i < seg.obstacles.length; i += 1) {
      const o = seg.obstacles[i];
      if (o.kind === "gap" || o.kind === "bridge") continue;
      const oz = seg.distanceStart + o.z;
      const depth = (o.depth || 0.7) * 0.5 - HIT_FORGIVE;
      if (Math.abs(player.distance - oz) > depth + PLAYER_RADIUS) continue;
      const lanes = o.allLanes ? [-1, 0, 1] : [o.lane];
      let laneHit = false;
      for (let L = 0; L < lanes.length; L += 1) {
        const lx = lanes[L] * LANE_WIDTH;
        const halfW = ((o.width || 1.7) * 0.5) - HIT_FORGIVE;
        if (Math.abs(player.laneX - lx) < halfW + PLAYER_RADIUS * 0.85) laneHit = true;
      }
      if (!laneHit) continue;
      const oMinY = o.y || 0;
      const oMaxY = oMinY + (o.height || 1.6);
      if (pMaxY < oMinY + HIT_FORGIVE || pMinY > oMaxY - HIT_FORGIVE) continue;
      if (o.kind === "beam" && player.sliding && pMaxY <= o.y + 0.12) continue;
      if (o.kind === "hurdle" && player.y > o.height - 0.08) continue;
      if (state.shieldT > 0) {
        state.shieldT = 0;
        player.iframeT = STUMBLE_IFRAMES;
        emit("shield-break");
        return;
      }
      stumble(o.kind);
      return;
    }
  }

  function stumble(reason) {
    if (player.stumbleT > 0) {
      crash(reason || "caught");
      return;
    }
    player.stumbleT = STUMBLE_DURATION;
    player.iframeT = STUMBLE_IFRAMES;
    state.wardenGap = Math.max(WARDEN_MIN_GAP, state.wardenGap - Math.min(1.4, WARDEN_STUMBLE_CLOSE));
    emit("stumble", { reason });
  }

  function crash(reason) {
    if (state.crashed) return;
    state.crashed = true;
    state.crashReason = reason;
    player.alive = false;
    state.ragdoll = {
      t: 0,
      x: 0,
      y: player.y + 0.9,
      z: 0,
      vx: (Math.random() - 0.5) * 2.2,
      vy: 4.5,
      vz: player.speed * 0.35,
      rx: 0,
      ry: 0,
      rz: 0,
      wx: 6 + Math.random() * 4,
      wy: (Math.random() - 0.5) * 5,
      wz: (Math.random() - 0.5) * 6,
    };
    emit("crash", { reason });
  }

  function advanceSegment() {
    const seg = currentSeg();
    if (!seg) return;
    const len = segmentLength(seg);
    if (player.z < len) return;
    const next = world.segmentByIndex(seg.index + 1);
    if (!next) {
      player.z = len;
      return;
    }
    if (next.kind !== "straight") {
      const needed = next.kind;
      if (player.turnArmed !== needed) {
        crash("missed-turn");
        return;
      }
      emit("turn", { dir: needed });
      player.turnArmed = null;
    }
    player.z -= len;
    player.segIndex = next.index;
  }

  function stepRagdoll(dt) {
    const r = state.ragdoll;
    if (!r) return;
    r.t += dt;
    r.vy -= GRAVITY * dt;
    r.x += r.vx * dt;
    r.y += r.vy * dt;
    r.z += r.vz * dt;
    r.rx += r.wx * dt;
    r.ry += r.wy * dt;
    r.rz += r.wz * dt;
    if (r.y < 0.35) {
      r.y = 0.35;
      r.vy *= -0.28;
      r.vx *= 0.72;
      r.vz *= 0.72;
      r.wx *= 0.6;
      r.wz *= 0.6;
    }
  }

  function step(dt = PHYS_DT) {
    events.length = 0;
    copyPlayer(prev, player);
    state.time += dt;

    if (state.crashed) {
      stepRagdoll(dt);
      return events;
    }

    world.ensure(player.distance);
    const boosting = state.boostT > 0;
    let speed = world.speedAt(player.distance, boosting);
    if (player.stumbleT > 0) speed *= STUMBLE_SPEED_MUL;
    player.speed = speed;

    player.distance += speed * dt;
    player.z += speed * dt;
    advanceSegment();
    if (state.crashed) return events;

    const seg = currentSeg();
    if (!seg) return events;

    if (player.laneT < 1) {
      player.laneT = Math.min(1, player.laneT + dt / LANE_CHANGE_TIME);
      const target = player.lane * LANE_WIDTH;
      player.laneX = lerp(player.laneFrom, target, smoothstep(player.laneT));
    } else {
      player.laneX = player.lane * LANE_WIDTH;
    }

    if (player.jumpBuf > 0) player.jumpBuf -= dt;
    if (player.slideBuf > 0) player.slideBuf -= dt;
    if (player.coyote > 0) player.coyote -= dt;
    if (player.iframeT > 0) player.iframeT -= dt;
    if (player.stumbleT > 0) player.stumbleT -= dt;
    if (player.slideT > 0) {
      player.slideT -= dt;
      if (player.slideT <= 0) player.sliding = false;
    }

    if (player.jumpBuf > 0) tryJump();
    if (player.slideBuf > 0 && player.grounded) trySlide();

    const gap = overGap(seg, player.z);
    player.vy -= GRAVITY * dt;
    player.y += player.vy * dt;
    if (player.y <= 0 && !gap) {
      if (!player.grounded && player.vy < -6) emit("land");
      player.y = 0;
      player.vy = 0;
      player.grounded = true;
      player.coyote = COYOTE_TIME;
    } else if (gap && player.y <= 0.05) {
      player.grounded = false;
      player.falling = true;
      player.fallVy = player.vy;
      crash("gap");
      return events;
    } else {
      if (player.grounded) player.coyote = COYOTE_TIME;
      player.grounded = false;
    }

    sampleSegment(seg, player.z, player.laneX, player.y, pose, yawBox);
    player.yaw = yawBox.value;

    collectPickups(seg);
    const next = world.segmentByIndex(seg.index + 1);
    if (next) collectPickups(next);
    hitObstacle(seg);
    if (next) hitObstacle(next);

    if (state.comboT > 0) {
      state.comboT -= dt;
      if (state.comboT <= 0) state.combo = 0;
    }
    state.magnetT = Math.max(0, state.magnetT - dt);
    state.shieldT = Math.max(0, state.shieldT - dt);
    state.boostT = Math.max(0, state.boostT - dt);
    state.multiT = Math.max(0, state.multiT - dt);
    if (state.multiT <= 0) state.multiplier = 1;

    state.distance = player.distance;
    state.score += speed * dt * DISTANCE_SCORE * state.multiplier;

    const targetGap = player.stumbleT > 0 ? WARDEN_MIN_GAP + 0.4 : WARDEN_START_GAP - Math.min(4, player.distance / 400);
    if (state.wardenGap < targetGap) state.wardenGap = Math.min(targetGap, state.wardenGap + WARDEN_RECOVER_RATE * dt);
    else state.wardenGap = Math.max(targetGap, state.wardenGap - 0.12 * dt);
    if (state.wardenGap <= WARDEN_CATCH_GAP) crash("caught");

    return events;
  }

  function applyAction(action) {
    if (state.crashed) return;
    if (action === "left") changeLane(-1);
    else if (action === "right") changeLane(1);
    else if (action === "jump") queueJump();
    else if (action === "slide") queueSlide();
  }

  function reset() {
    Object.assign(player, makePlayer());
    Object.assign(prev, makePlayer());
    state.score = 0;
    state.coins = 0;
    state.gems = 0;
    state.combo = 0;
    state.comboT = 0;
    state.multiplier = 1;
    state.distance = 0;
    state.magnetT = 0;
    state.shieldT = 0;
    state.boostT = 0;
    state.multiT = 0;
    state.wardenGap = WARDEN_START_GAP;
    state.time = 0;
    state.crashed = false;
    state.crashReason = "";
    state.ragdoll = null;
    world.ensure(0);
  }

  function interpolated(alpha) {
    const a = clamp(alpha, 0, 1);
    return {
      distance: lerp(prev.distance, player.distance, a),
      z: lerp(prev.z, player.z, a),
      laneX: lerp(prev.laneX, player.laneX, a),
      y: lerp(prev.y, player.y, a),
      yaw: player.yaw,
      sliding: player.sliding,
      grounded: player.grounded,
      stumbleT: player.stumbleT,
      speed: player.speed,
      segIndex: player.segIndex,
    };
  }

  return {
    state,
    player,
    step,
    applyAction,
    reset,
    interpolated,
    crash,
    pose,
  };
}
