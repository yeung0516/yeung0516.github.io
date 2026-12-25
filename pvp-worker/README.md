# Cloud Carnival PVP Worker

Phase 1 realtime backend for [`pvp.html`](../pvp.html). GitHub Pages hosts the static game. This Worker handles matchmaking, rooms, and the rolling 7-day leaderboard.

This Worker is **not deployed** by the pull request. Deploy only after review.

## What it uses

- Cloudflare Worker
- SQLite Durable Objects: `LobbyShard`, `GameRoom`, `Leaderboard`
- No D1, KV, cron, or secrets

Matchmaking uses one shared open lobby so waiting players with different names land in the same room, up to 5. Extra lobby shard helpers remain for a later scale-up, but phase 1 does not split players by username. Score broadcasts are capped at 4 Hz. Advances wait until every player in the room is ready. The leaderboard object stores scores and drops rows older than 7 days.

## Free-tier capacity

Checked against Cloudflare docs on 2026-12-25:

- Workers Free: 100,000 requests/day. A WebSocket upgrade counts as one request. Later WebSocket messages through the Worker do not count as Worker requests.
- Durable Objects Free: 100,000 requests/day. Incoming WebSocket messages count at 20:1. Outgoing messages are free. Duration: 13,000 GB-s/day. SQLite rows: 5 million reads/day and 100,000 writes/day. Storage: 5 GB/account, 1 GB/object.
- These daily caps are shared with every other Worker on the same Cloudflare account, including the translator, crisis, and prediction-market Workers.

10,000 concurrent users is **not** realistic on the free tier. Duration alone is the hard stop: each active Durable Object is billed at 128 MB. About 10,000 players would be about 2,000 match objects. One hour of that load is far above 13,000 GB-s/day. The 100,000 request/day caps would also run out.

A realistic free-tier target is dozens of concurrent rooms, not thousands. The architecture can grow later by adding shards; the free plan cannot carry 10,000 concurrent players.

## Deploy steps (do these only after review)

1. Create or use a free Cloudflare account.
2. From `pvp-worker/`, run `npm install`.
3. Run `npx wrangler login`.
4. Run `npx wrangler deploy`.
5. Confirm the deployed URL is `https://cloud-carnival-pvp.yeunghy0516.workers.dev`.
6. [`pvp.html`](../pvp.html) already sets `data-api-base` to that URL. If the Worker is unreachable, the page keeps practice and nearby play available.
7. Merge the static page only after unit and acceptance tests pass. GitHub Pages publishes `pvp.html` on the next `main` deploy.

No API key is required.

## Local check

```bash
npm test
npx wrangler dev
```

Then open `pvp.html?api=http://localhost:8787`.
