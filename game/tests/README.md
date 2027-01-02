# 霓虹巷走 tests

```bash
node game/tests/unit.mjs
node game/tests/swipe.mjs
node game/tests/smoke.mjs
# multiplayer needs the static server and wrangler dev
node game/tests/multi.mjs
node game-worker/tests/load.mjs
```

`swipe.mjs` checks that a left swipe moves the runner screen-left. `smoke.mjs` covers Chromium and WebKit at iPhone and iPad sizes. `multi.mjs` connects two browsers to the local Worker.
