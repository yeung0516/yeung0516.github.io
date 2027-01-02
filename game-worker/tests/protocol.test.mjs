import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const src = await readFile(new URL("../src/index.js", import.meta.url), "utf8");
assert.match(src, /acceptWebSocket/);
assert.match(src, /new_sqlite_classes|Matchmaker/);
assert.match(src, /MAX_ROOM = 100/);
assert.doesNotMatch(src, /chat/i);

const meta = JSON.parse(await readFile(new URL("../dist-deploy/metadata.json", import.meta.url), "utf8"));
assert.equal(meta.main_module, "worker.js");
assert.deepEqual(meta.migrations.new_sqlite_classes, ["Matchmaker", "GameRoom", "Leaderboard"]);
assert.equal(meta.bindings.length, 3);

const bundle = await readFile(new URL("../dist-deploy/worker.js", import.meta.url), "utf8");
assert.match(bundle, /cloudflare:workers/);
assert.doesNotMatch(bundle, /from "\.\//);
console.log("protocol ok");
