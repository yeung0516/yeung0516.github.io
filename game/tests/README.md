# 霓虹巷走 tests

These checks are local only. They are not wired into the GitHub Pages workflow.

```bash
node game/tests/unit.mjs
# Playwright is required for the browser checks:
# npm install playwright && npx playwright install chromium webkit
node game/tests/smoke.mjs
node game/tests/swipe.mjs
node game/tests/playthrough.mjs
```

`smoke.mjs` loads the game in Chromium and WebKit at desktop, iPhone, and iPad sizes, then starts a run, changes lanes, jumps, slides, pauses, crashes, and restarts. `swipe.mjs` dispatches synthetic touch swipes before and after left and right turns and asserts the runner's screen-space x moves the expected way. `playthrough.mjs` auto-dodges a seeded run and asserts distance, coins, and turns.
