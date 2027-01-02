# Crisis indicator Worker

GitHub Pages serves [`Crisis.html`](../Crisis.html). This Worker is the only component that fetches upstream data. Every visitor reads the same JSON snapshot from KV.

Public read URL, until a custom hostname is attached:

`https://crisis-indicator.yeunghy0516.workers.dev/stats`

The page also accepts `?api=` for a same-machine test, and uses its own origin when opened on `localhost` or `127.0.0.1`.

## What runs where

- Cron `17 */8 * * *` (one of the five cron triggers allowed on the free account) wakes the Worker every 8 hours, at 00:17, 08:17, and 16:17 UTC (08:17, 16:17, and 00:17 Asia/Hong_Kong).
- Each wake fills missing or stale factors first, then other due work, up to ten upstream tasks, then rebuilds a dirty chart in the same invocation and republishes the snapshot. Free-plan limits this stays inside: 50 external fetches, 1,000 D1 queries, and 10 ms CPU. Network wait does not count as CPU. FRED series refresh every 48 hours; market prices, sector breadth, and social reads every 6 hours; CNN every 12 hours; Massive funding daily; FMP and Finnhub every 12 hours; SerpAPI and Shiller weekly. When the market-data secrets are set, that source takes one slot and, on that wake only, makes at most three reads: index breadth, a short weekly capital-flow history, and one backup.
- Cron and manual refresh share one short D1 lease, so they cannot overwrite each other's cursor or spend the same budget slot twice.
- A manual refresh is `POST /admin/refresh` with `Authorization: Bearer $REFRESH_TOKEN`. It is not linked from the page. It uses the same multi-task pass as the cron and still obeys the shared budgets.
- `GET /admin/usage` with the same token returns recent budget counters. It is not public.
- `GET /stats` and `GET /health` allow only `https://yeung0516.github.io`.

Free-plan ceilings this design stays inside: 100,000 Worker requests/day, 10 ms CPU per invocation, 50 external subrequests, 1,000 D1 queries per invocation, 1,000 KV writes/day, 100,000 KV reads/day, and one cron trigger. The older comment that D1 allowed only 50 queries per invocation is out of date; the current D1 limits page lists 1,000 on Free. Upstream work is not done while answering a page view, because a large parse plus a page view would share that 10 ms.

## Secrets

Create these with Wrangler from this directory. Do not put the values in git, HTML, or an example file.

```bash
npx wrangler secret put FRED_API_KEY
npx wrangler secret put FINNHUB_API_KEY
npx wrangler secret put FMP_API_KEY
npx wrangler secret put POLYGON_API_KEY
npx wrangler secret put SERPAPI_API_KEY
npx wrangler secret put REFRESH_TOKEN
npx wrangler secret put MARKET_DATA_BASE_URL
npx wrangler secret put MARKET_DATA_APP_KEY_ID
npx wrangler secret put MARKET_DATA_PRIVATE_KEY
```

`MARKET_DATA_PRIVATE_KEY` is a PEM used to sign quote reads. The base URL and key id stay in Worker secrets as well. Do not put those values in git or in the page.

`POLYGON_API_KEY` is the Massive key from the former Polygon account. The funding request goes to `api.massive.com`.

Until a secret is present, that keyed provider is skipped and its factors stay unavailable. FRED is the exception: if `FRED_API_KEY` is missing or the API call fails, the Worker reads the keyless `fredgraph.csv` file for that series. Yahoo, CNN, StockTwits, Treasury, NY Fed, Michigan sentiment, and the CAPE CSV fallbacks do not need a key. Reddit is requested, but datacenter addresses often receive HTTP 403; the factor then uses whichever social source succeeded.

## Bindings

`wrangler.jsonc` points at the existing `SNAPSHOT` KV namespace and `crisis-indicator` D1 database.

```bash
npx wrangler kv namespace create SNAPSHOT
npx wrangler d1 create crisis-indicator
```

Replace `SNAPSHOT.id` and `DB.database_id`, then apply the schema:

```bash
npx wrangler d1 migrations apply crisis-indicator --remote
npx wrangler deploy
```

## Budgets

Counters live in D1. A call that would reach the cap is not sent. The caps are shared by the cron and the manual refresh, not by visitors.

| Provider | Published free tier | Cap enforced here |
| --- | --- | --- |
| FRED | 120 requests/minute | 20/minute and 80/day |
| Finnhub | 60 requests/minute | 20/minute and 80/day |
| FMP | 250 calls/day | 10/minute and 200/day |
| Massive / Polygon | 5 requests/minute on an unsubscribed asset class | 4/minute and 40/day |
| SerpAPI | 100/month in the task brief; the pricing page has also listed 250 | 40/month, and at most one search a week |
| CNN, StockTwits, Reddit, Yahoo, Multpl, Treasury, NY Fed, Michigan, CAPE CSV | No documented free key; polite caps | See `src/budget.js` |
| market-data | Set with the three secrets above | 12/day, and at most three reads on the wake that draws this source |

SerpAPI is one Google Trends timeseries for `stock market crash`, `recession`, and `bank run`. pytrends is not used.

## Source audit

| Previous path | Result |
| --- | --- |
| Browser → Yahoo `^GSPC`, via direct CORS or AllOrigins / corsproxy.io | Moved server-side. Spark `range=1y` for `^GSPC`, `^VIX`, and `TLT` answered HTTP 200. The public proxies are no longer used. |
| Browser → Stooq | Stooq returned a JavaScript challenge. It is not called. |
| Browser → FRED with `api_key=DEMO_KEY` | `DEMO_KEY` is rejected. The Worker uses `FRED_API_KEY` against `api.stlouisfed.org`. |
| `data/stocks.json` hourly Action | That file is the SeekingAlpha portfolio, not this page. The Action is unchanged. |
| Simulated CAPE (`price / 25`), breadth, put/call, TED, margin, AAII, ISM, dollar | Removed. A factor stays blank until a real series arrives. |
| CBOE put/call CSV | The public file ends on 2019-10-04. The raw ratio is taken from CNN's put/call component instead. |
| TEDRATE | Discontinued with LIBOR in 2022. Replaced by Massive `/fed/v1/funding-conditions` (SOFR, OBFR, EFFR), which is included on every Massive plan, plus FRED `STLFSI4`. |
| FINRA margin page | Bot wall. Replaced by FRED `BOGZ1FL663067003Q` (broker margin receivables). |
| ISM PMI | No redistributable free series. Replaced by FRED `ICSA` initial claims. |
| AAII `.xls` | The file still downloads, but it is a 1.3 MB spreadsheet and does not fit the free CPU budget. CNN Fear & Greed is the sentiment series. |
| CNN Fear & Greed | `graphdata` returns HTTP 200 when the request sends a browser `User-Agent` plus the CNN referrer. A bare agent `User-Agent` receives HTTP 418. |
| StockTwits `SPY.json` | HTTP 200, with user-labeled Bullish / Bearish. Unlabeled messages are excluded. Fewer than five labels produces no score. |
| Reddit `.json` | HTTP 403 from this network. The Worker still requests `r/stocks/hot.json` and ignores the failure. |
| FMP 13F and Finnhub fund ownership | Not on the free plans, so they are not requested. Free substitutes: FRED Z.1 mutual-fund and ETF equity transactions, FMP latest open-market insider trades, and Finnhub insider sentiment for SPY. |
| Shiller CAPE | Multpl still fails from some networks (HTTP 521 / TLS). The Worker tries Multpl first, then the Eco3min and Buffett Indicator CSV copies of the Shiller series, and leaves CAPE blank when none of those has a current value. The Yale `ie_data.xls` file on the old URL stopped in 2023 and is not used. |
| FRED API stall | Live snapshot providers showed FRED last success on 2026-12-06 while the key remained configured. Credit, claims, stress, funds, and dollar then stayed empty. The Worker now falls back to `https://fred.stlouisfed.org/graph/fredgraph.csv?id=SERIES`. |
| FRED browser User-Agent | `fredgraph.csv` stalls when the request looks like Chrome, and the Worker timed out at 15 seconds. A plain `crisis-indicator` User-Agent returns the same CSV immediately. ALFRED CSV is the second host. If STLFSI4 still fails, the OFR Financial Stress Index is the documented stress fallback. |
| FMP treasury and sentiment pages | Free FMP responses behaved like a short first page from the requested start date. After sorting, the last points were 2016-03-31 for 10Y-2Y and 2015-01-01 for UMCSENT. Those truncated pages are rejected. Curve falls back to the Treasury daily CSV; sentiment falls back to the Michigan `tbmics.csv`. |
| Small-cap relative weakness | IWM and SPY are read from Yahoo Finance. The score uses the 63-session percent change in IWM/SPY. |
| Index breadth and capital flow | Optional market-data reads, labeled `market-data` on the snapshot. Breadth prefers the share of constituents rising and the share above their 200-day average. Weekly capital flow is averaged into fund flows. Short interest is stored for research and has no weight. SPY and VIXY prices are a silent backup when the primary price history is empty. |
| SerpAPI / Finnhub / FMP / Massive | Not called until the matching secret exists. |

FRED attribution, which the page prints: "This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis."

## Local check

```bash
npm install
npm test
python3 research/test_panel.py
python3 research/train_weights.py --quick
```

The training script lives under `research/` and is not imported by the Worker. It fits XGBoost and CatBoost on `research/data/weekly_panel.csv` and checks `research/weights.json`. Install `research/requirements.txt` before the fit. The Worker score remains the weighted average in `src/scoring.js`.
