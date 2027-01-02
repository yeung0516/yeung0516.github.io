# hk-block-run Worker

Multiplayer backend for 霓虹巷走. One Durable Object per room, max 100 players. Clients send sparse events. The room relays them and does not simulate frames.

## Deploy
This VM cannot deploy. Upload `dist-deploy/worker.js` with `dist-deploy/metadata.json`.

`PUT /accounts/{account_id}/workers/scripts/hk-block-run`

Multipart parts:
- `metadata`: the JSON in `dist-deploy/metadata.json`
- `worker.js`: the bundled module, filename `worker.js`

No KV or D1 namespace is required. The daily leaderboard lives in the `Leaderboard` SQLite Durable Object.

Health check after deploy:

`GET https://hk-block-run.yeunghy0516.workers.dev/health`

Expected JSON: `{"ok":true,"service":"hk-block-run","rooms":100}`

The game client reads `https://hk-block-run.yeunghy0516.workers.dev` and accepts `?server=` for local tests.

Rebuild the bundle with `node scripts/bundle.mjs` after source changes. The bundle imports only the Workers runtime module `cloudflare:workers`.

## Free-tier arithmetic
Figures checked against Cloudflare docs on 2027-01-02:

- Workers Free requests: 100,000 / day
- Durable Object requests: 100,000 / day
- Durable Object duration: 13,000 GB-s / day
- Incoming WebSocket messages billed at 20:1
- SQLite rows read: 5,000,000 / day
- SQLite rows written: 100,000 / day

Example: 100 concurrent players for 1 hour.

- Match + WebSocket upgrade: about 200 Worker/DO requests
- Heartbeat every 10 s: 100 × 360 = 36,000 incoming messages
- Game events, assume 12 per player per minute: 100 × 12 × 60 = 72,000 messages
- Incoming messages total: 108,000
- Billed DO requests from messages: 108,000 / 20 = 5,400
- Total DO requests for the hour: about 5,600, under 100,000
- If the room hibernates between messages and each message costs about 8 ms: 108,000 × 0.008 = 864 s × 0.128 GB ≈ 111 GB-s, under 13,000
- Worst case if the object stayed awake the whole hour: 3,600 × 0.128 = 461 GB-s, still under 13,000
- SQLite writes: room seed once, matchmaker count updates, one leaderboard row per finish. Far below 100,000 writes

Local load test, 100 clients in one room for 8 seconds, one jump event per client per second:

- outbound client messages: 800 in 8 s, about 6,000 / minute
- inbound messages received by clients: 79,300 in 8 s, about 594,000 / minute
- The inbound figure is fan-out: each event is copied to the other sockets. Billing counts incoming messages to the Durable Object, not outbound copies.

## Optional services
None required. Cloudflare Web Analytics is optional and not wired in, because the game is hosted on GitHub Pages.
