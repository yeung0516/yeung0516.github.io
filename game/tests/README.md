# Relic Rush tests

These checks are local only. They are not wired into the GitHub Pages workflow.

```bash
node game/tests/unit.mjs
# Playwright is required for the browser checks:
# npm install playwright && npx playwright install chromium webkit
node game/tests/smoke.mjs
node game/tests/playthrough.mjs
```

`smoke.mjs` loads the game in Chromium and WebKit at desktop, iPhone, and iPad sizes, then starts a run, changes lanes, jumps, slides, pauses, crashes, and restarts. `playthrough.mjs` auto-dodges a seeded run and asserts distance, coins, and turns.
