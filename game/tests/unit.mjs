import assert from "node:assert/strict";
import { classifyExit, createCity, defaultExit } from "../js/city.js";
import { laneOffset } from "../js/config.js";
import { applyAction, createRunner, stepRunner } from "../js/sim.js";

const city = createCity(42);
assert.equal(city.nodes.length, 256);
assert.ok(city.edges.length > 400);
assert.ok(laneOffset(-1) > 0);

const start = 120;
const runner = createRunner(city, { startNode: start });
const exit = defaultExit(city, runner.to, runner.from, runner.yaw);
assert.ok(exit);
assert.equal(classifyExit(0, 0), "straight");
assert.equal(classifyExit(0, -Math.PI / 2), "left");
assert.equal(classifyExit(0, Math.PI / 2), "right");

applyAction(city, runner, "left");
assert.equal(runner.lane, -1);
for (let i = 0; i < 30; i += 1) stepRunner(city, runner, 1 / 60);
assert.ok(runner.distance > 4);
assert.equal(runner.crashed, false);

const chooser = createRunner(city, { startNode: start });
chooser.pending = "straight";
for (let i = 0; i < 200 && !chooser.crashed; i += 1) stepRunner(city, chooser, 1 / 60);
assert.ok(chooser.distance > 20);

console.log("unit ok", { edges: city.edges.length, distance: runner.distance.toFixed(1) });
