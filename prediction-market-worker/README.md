# Prediction markets Worker

GitHub Pages serves [`prediction_market.html`](../prediction_market.html). This Worker is the only component that calls Kalshi or Polymarket. Every visitor reads the same rows from D1.

The page ships with an empty `WORKER_URL`. It shows no market rows until that constant is the deployed Worker origin (or you open the file with `?api=http://localhost:8787` during `wrangler dev`).

This repository does not deploy the Worker. Deploy is a manual step below, after the D1 database exists.

## What is stored

One row per event:

| Platform | New | Pending go-live |
| --- | --- | --- |
| Kalshi | `GET /markets?status=open&mve_filter=exclude&min_created_ts=` returned an **active** market whose `created_time` or `open_time` is within 14 days. Multivariate `KXMVE*` contracts are skipped. | `GET /events?status=unopened` returned the event. That filter is initialized markets before `open_time` ([market lifecycle](https://docs.kalshi.com/getting_started/market_lifecycle)). |
| Polymarket | Gamma `createdAt` is within 14 days, and `pendingDeployment` / `deploying` are not true. | Only when an event or nested market in the public response has `pendingDeployment: true` or `deploying: true`. |

Polymarket’s public Gamma API does not return a pending-deployment list. On 2026-12-09, `pending_deployment=true`, `deploying=true`, and `accepting_orders=false` were ignored, and `start_date_min` in the future returned no rows. A future `startDate` is shown as the go-live time. It is not treated as pending. The page states this, and the summary field `polymarketPending.available` is true only when at least one stored Polymarket row had those flags.

Times are stored as UTC and shown in Asia/Hong_Kong.

### Recurring short-horizon series

Kalshi series metadata (`GET /series/{ticker}`) supplies `frequency`. `fifteen_min`, `hourly`, `daily`, and `weekly` are marked recurring. `one_off`, `annual`, `monthly`, `quarterly`, and `custom` are not. Until that metadata arrives, a series ticker ending in `15M` is marked recurring because that is the exchange’s 15-minute series id. A short trading window is used only when frequency is still unknown and the category is Crypto, Financials, or Commodities.

Polymarket rows are recurring when a tag slug is `recurring`, `hide-from-new`, `5m`, or `15m`, or `series.recurrence` is `5m`, `15m`, `1h`, `4h`, or `hourly`. A sports event whose series recurrence is `daily` stays visible.

The page hides those rows by default (`recurring=hide`). Reset clears the saved filters.

### Retention

- Kalshi unopened events stay while they remain on a completed `status=unopened` pass.
- When a completed pass no longer lists a pending event, it becomes **new** only if `open_at` has already passed and is inside 14 days. Otherwise it is marked inactive. The collector does not invent an open time.
- Non-recurring **new** rows older than 14 days are marked inactive.
- Recurring **new** rows older than 24 hours are marked inactive. The unopened Kalshi catalog is not part of that cutoff.
- A Polymarket pending row not seen again for 7 days is marked inactive, and only after a Polymarket request succeeded on that run.

The full Kalshi unopened catalog is paged (about 2,800 events on 2026-12-09, one page of 200 per run). Newest Kalshi markets are also read every run, so a listing created since the previous wake shows up without waiting for the backfill.

## Cadence

Cron: `*/15 * * * *` (every 15 minutes, 96 wakes a day).

Each wake, in order, stops if Kalshi or Polymarket returns 429 after one 1-second retry:

1. Newest open Kalshi markets (`limit=100`, `mve_filter=exclude`, created within 14 days).
2. Next page of unopened Kalshi events (`limit=200`, no nested markets).
3. First page of unopened Kalshi markets (open/close/listed times for the newest contracts).
4. Next backfill page of unopened Kalshi markets.
5. One Polymarket page, alternating the newest keyset page (`limit=8`) and the non-recurring page (`limit=3`, `exclude_tag_id` for the public tag slug `recurring`).
6. Up to two missing Kalshi `GET /series/{ticker}` lookups.

That is at most 8 upstream GETs, or 9 if one 429 is retried. The free plan allows 50 subrequests per invocation.

Why 15 minutes, not a tighter cron:

- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/): 100,000 requests/day, 10 ms CPU, 50 subrequests, and **5 cron triggers per account**. `crisis-indicator` already uses one (`17 */8 * * *`). This Worker uses one more.
- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) on the free plan: 5 million rows read/day, **100,000 rows written/day**, 5 GB. A catalog pass used to rewrite every current Kalshi event (a generation bump on the market row). That upsert rewrote the row and both secondary indexes, about 57,000 of the 80,258 rows written on 2026-12-10. The collector now records the seen set in `meta` and updates a market only when its public fields change. `recent_at` is set once, at insert. Expiry is three updates, one per retention rule, each matching a partial index on the active rows that rule can touch. The two series lookups in one wake share one indexed lookup of those series keys, including a first-time series. The finished unopened-event pass reads active Kalshi pending rows through a partial pending index. Each fetched Kalshi page looks up only the series tickers on that page, and the run reuses those rows, so the collector does not scan all of `series_meta`. A later market of a series already stored is filled from that memo, or from `series_meta` on the write, and an identity update does not clear a category that is already set. A dropped pending row is updated only when status, active, upstream status, or the content hash actually changes. A new row whose `listed_at` is already past the retention cutoff is not inserted. `0004_reads.sql` must be applied before the Worker that names those indexes is deployed. See the pull request notes for the rows-read estimate.
- [Kalshi rate limits](https://docs.kalshi.com/getting_started/rate_limits): authenticated tiers are documented; unauthenticated public requests have a separate budget and should back off on `429`. Kalshi does not publish a numeric public quota. Market responses are cached for a short `max-age`. A 1-minute cron would multiply D1 writes and spend another account cron slot without a documented rate-limit reason to poll that often.
- Polymarket Gamma `/events` is a public API. Published summaries of the current limit put it around 500 requests per 10 seconds. This Worker sends one Polymarket GET per wake.

No Workers AI. No API keys for Kalshi or Polymarket. Chinese market text uses the DeepL Free key already configured on `yeung0516-translator` as `DEEPL_API_KEY`. Wrangler cannot copy a secret between Workers. After this code is deployed, set the same key on this Worker without committing it:

```bash
npx wrangler secret put DEEPL_API_KEY
```

`lang=zh-HK` translates titles and categories into `ZH-HANT` with `formality=prefer_more`. DeepL does not apply formality to Traditional Chinese or Cantonese; `prefer_more` keeps the request formal where that feature exists and does not fail where it does not. Each distinct sentence pattern is translated once, and each distinct name is translated once and reused, so a new price or a repeated team does not send the whole title again. Numbers, times, amounts, and codes such as `T20` are copied through. Month dates are written in Chinese without a DeepL call, for example `2030年7月1日` and `2026年12月`. A stored full-title translation is kept. A missing key, a DeepL error, or the character cap returns the original text. This Worker reserves at most 12,000 source characters a day and 300,000 a month in D1 before it calls DeepL. Counters already stored as text such as `2265.0` still match. The monthly figure is a hard ceiling for this Worker, under the 500,000-character DeepL API Free quota shared with `yeung0516-translator`. The reservation compares the stored counter text, so uncached filter combinations cannot spend past it. The 120-second response cache is not that ceiling.

## Visitor counter

`visitor_weeks` stores one integer per week. The week starts Monday 00:00 Asia/Hong_Kong. The page keeps `prediction-market-visit-week` in `localStorage` and POSTs `/v1/visit` once per browser per week. The request does not send a name or a client id. The published number is that integer.

`abuse_windows` stores a truncated SHA-256 of `CF-Connecting-IP` plus the hour, so one network cannot increment the counter more than once an hour. Those rows are not shown and are deleted after they expire. New buckets stop being created after 400 open windows, so a flood of addresses cannot keep inserting rows. GET traffic is capped at 20 requests a minute per client (Workers Rate Limiting binding `READ_LIMIT`, plus the same cap in the isolate) and successful reads are cached for 120 seconds. A page view does not write.

Existing pages (`History.html`, `Spain.html`) count in `localStorage` only. That pattern cannot show one shared weekly total, so this page uses the aggregate above.

## HTTP API

CORS allows `https://yeung0516.github.io` and `http://localhost` or `http://127.0.0.1` on any port. POST `/v1/visit` requires one of those origins. Other browser origins get 403.

| Method | Path | Who |
| --- | --- | --- |
| GET | `/v1/markets` | Public read. `limit` 1–100, `cursor` offset up to 2000, `platform` and `status` and `category` (one value or a comma list), `duration` (`under_1d`, `1_7d`, `7_30d`, `30_90d`, `over_90d`, `unknown`), `sports=exclude`, `window` (`2` default, `7`, `14`, `all`), `lang` (`zh-HK` translates titles and categories, `en` or omitted leaves the source text), `q`, `listed_from`, `listed_to`, `open_from`, `open_to`, `sort`, `dir`, `recurring` (`all`, `hide`, `only`). Dates `YYYY-MM-DD` are Hong Kong civil dates. `window` keeps rows whose `recent_at` (the insert time) falls on that many Hong Kong calendar days, including today. |
| GET | `/v1/summary` | Counts, categories, crawl timestamps, Polymarket pending note, weekly visitor total. |
| GET | `/v1/health` | `{ "ok": true }` when D1 answers. |
| POST | `/v1/visit` | Adds one to the current Hong Kong week. |
| POST | `/admin/refresh` | `Authorization: Bearer $REFRESH_TOKEN`. Runs one collection pass. Not linked from the page. 503 until the secret exists. |

Query values that fail validation return 400. SQL uses bound parameters.

## Deploy

Do these in order. Steps 1, 5, and 6 are done in the Cloudflare dashboard or by the Wrangler commands that talk to the dashboard’s account. This pull request does not run them.

1. In the Cloudflare dashboard, confirm the account is on the Workers Free plan and has a free cron slot. Workers → your Workers → each Worker’s Triggers. Five crons per account. `crisis-indicator` already uses one.
2. From this directory, install and log in:

   ```bash
   npm install
   npx wrangler login
   ```

3. Create the D1 database (dashboard: Workers & Pages → D1 → Create, name `prediction-markets`, or the CLI):

   ```bash
   npx wrangler d1 create prediction-markets
   ```

4. Replace both `database_id` and `preview_database_id` in [`wrangler.jsonc`](wrangler.jsonc). The `00000000-0000-0000-0000-000000000000` values are placeholders so the file parses. They are not a database.
5. Apply the migrations to the remote database, including `0002_writes.sql` before deploying the Worker that reads `recent_at`, and `0004_reads.sql` before deploying the Worker that names the partial collector indexes. The `0002` backfill sets `recent_at` once per existing row. `0004` builds three partial indexes and runs `ANALYZE`. Apply `0004` shortly after 00:00 UTC if that day's rows written are already high: building the indexes writes one row per indexed active market, and the free plan allows 100,000 rows written per day. The dashboard can also run the SQL files in the D1 console.

   ```bash
   npx wrangler d1 migrations apply prediction-markets --remote
   ```

6. Optional: create a refresh token and store it as a secret. Do not put it in git, HTML, or `wrangler.jsonc`.

   ```bash
   npx wrangler secret put REFRESH_TOKEN
   ```

7. Deploy. Wrangler registers the cron from `triggers.crons`. Then open the Worker in the dashboard and confirm the trigger `*/15 * * * *` is listed.

   ```bash
   npm run deploy
   ```

8. Copy the `*.workers.dev` origin into `WORKER_URL` in [`prediction_market.html`](../prediction_market.html):

   ```javascript
   const WORKER_URL = "https://prediction-markets.<account>.workers.dev";
   ```

   The page’s Content-Security-Policy allows `https://*.workers.dev` and `http://localhost:8787`. A custom hostname has to be added to that `connect-src` before the browser will call it.
9. Commit the HTML change and let the existing GitHub Pages workflow publish `main`. Until that constant is set, the live page shows the setup message and an empty table.

`ALLOWED_ORIGIN` stays `https://yeung0516.github.io`. Localhost is allowed in code for `wrangler dev` and does not need a dashboard edit.

## Local check

```bash
npm install
npm test
npx wrangler d1 migrations apply prediction-markets --local
npm run dev
```

`0004_reads.sql` has to be on the local database before `wrangler dev` runs a collection. The collector queries name those indexes.

Open the HTML with a local static server and `?api=http://localhost:8787`. The first cron does not run until something calls the collector. With the secret in `.dev.vars` (gitignored):

```bash
curl -X POST http://localhost:8787/admin/refresh -H "Authorization: Bearer <token>"
```

`npm test` covers classification, the D1 upserts, the JSON shape, CORS, the visitor aggregate, and the 429 stop. Those tests mock `fetch` inside the test process. They do not write fixture markets into the page or the migration.
