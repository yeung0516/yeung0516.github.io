import assert from "node:assert/strict";
import { createRng, hashSeed } from "../js/rng.js";
import { sampleSegment, segmentLength, turnArcLength } from "../js/math.js";
import { createWorld } from "../js/world.js";
import { createSim } from "../js/physics.js";
import { laneOffset, SEGMENT_LENGTH, TURN_RADIUS } from "../js/config.js";

const rngA = createRng(hashSeed("relic"));
const rngB = createRng(hashSeed("relic"));
assert.equal(rngA(), rngB());
assert.equal(rngA.int(1, 10), rngB.int(1, 10));

const straight = { kind: "straight", ox: 0, oz: 0, yaw: 0, length: SEGMENT_LENGTH, radius: TURN_RADIUS };
const pos = { x: 0, y: 0, z: 0 };
const yaw = { value: 0 };
sampleSegment(straight, 5, 0, 1.2, pos, yaw);
assert.equal(pos.x, 0);
assert.equal(pos.z, 5);
assert.equal(pos.y, 1.2);
assert.equal(yaw.value, 0);

const left = { kind: "left", ox: 0, oz: SEGMENT_LENGTH, yaw: 0, length: SEGMENT_LENGTH, radius: TURN_RADIUS };
sampleSegment(left, 0, 0, 0, pos, yaw);
assert.ok(Math.abs(pos.x) < 1e-6);
assert.ok(Math.abs(pos.z - SEGMENT_LENGTH) < 1e-6);
sampleSegment(left, turnArcLength(), 0, 0, pos, yaw);
assert.ok(Math.abs(pos.x + TURN_RADIUS) < 1e-5, `left end x ${pos.x}`);
assert.ok(Math.abs(pos.z - (SEGMENT_LENGTH + TURN_RADIUS)) < 1e-5, `left end z ${pos.z}`);
assert.ok(Math.abs(yaw.value + Math.PI / 2) < 1e-6);

const right = { kind: "right", ox: 0, oz: SEGMENT_LENGTH, yaw: 0, length: SEGMENT_LENGTH, radius: TURN_RADIUS };
sampleSegment(right, turnArcLength(), 0, 0, pos, yaw);
assert.ok(Math.abs(pos.x - TURN_RADIUS) < 1e-5, `right end x ${pos.x}`);
assert.ok(Math.abs(yaw.value - Math.PI / 2) < 1e-6);

const world = createWorld(createRng(42));
assert.ok(world.segments.length >= 8);
assert.equal(world.segments[0].kind, "straight");
const sim = createSim(world);
for (let i = 0; i < 240; i += 1) sim.step();
assert.ok(sim.state.distance > 10);
assert.equal(sim.state.crashed, false);
sim.applyAction("left");
for (let i = 0; i < 24; i += 1) sim.step();
assert.equal(sim.player.lane, -1);
assert.ok(laneOffset(-1) > 0, "left lane sits on mathematical +X so the chase camera shows it screen-left");
assert.ok(sim.player.laneX > 1, `left laneX ${sim.player.laneX}`);
sim.applyAction("right");
sim.applyAction("right");
for (let i = 0; i < 40; i += 1) sim.step();
assert.equal(sim.player.lane, 1);
assert.ok(sim.player.laneX < -1, `right laneX ${sim.player.laneX}`);
sim.applyAction("jump");
for (let i = 0; i < 8; i += 1) sim.step();
assert.ok(sim.player.y > 0.2 || !sim.player.grounded);

const turnWorld = createWorld(createRng(7));
const turnSim = createSim(turnWorld);
let sawTurn = false;
for (let i = 0; i < 4000 && !turnSim.state.crashed; i += 1) {
  const p = turnSim.player;
  const next = turnWorld.segmentByIndex(p.segIndex + 1);
  const here = turnWorld.segmentByIndex(p.segIndex);
  if (here && here.kind !== "straight") {
    sawTurn = true;
  } else if (next && next.kind !== "straight" && next.distanceStart - p.distance < 9) {
    turnSim.applyAction(next.kind);
    sawTurn = true;
  }
  const look = 8;
  for (const seg of turnWorld.segments) {
    for (const ob of seg.obstacles) {
      const dz = seg.distanceStart + ob.z - p.distance;
      if (dz < 0.3 || dz > look) continue;
      if (ob.kind === "gap" || ob.kind === "hurdle") turnSim.applyAction("jump");
      if (ob.kind === "beam") turnSim.applyAction("slide");
      if ((ob.kind === "barrier" || ob.kind === "pillar") && ob.lane === p.lane) {
        turnSim.applyAction(p.lane === 1 ? "left" : "right");
      }
    }
  }
  turnSim.step();
}
assert.equal(turnSim.state.crashReason === "missed-turn", false, turnSim.state.crashReason);
assert.ok(sawTurn, "expected a turn in the seeded run");
assert.ok(turnSim.state.distance > 140, `survived ${turnSim.state.distance}`);

console.log("unit ok", {
  distance: sim.state.distance.toFixed(2),
  turnDistance: turnSim.state.distance.toFixed(2),
  crash: turnSim.state.crashReason || "none",
  length: segmentLength(world.segments[0]),
});
