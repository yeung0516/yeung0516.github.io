# yeung0516.github.io

A collection of interactive web applications hosted on GitHub Pages.

## Pages

### 🌐 [LingoShift DeepL Translator](Translate.html)
Responsive photo-first translator with camera capture, photo-library selection, translated image previews, optional on-device OCR, a combined Cantonese/English subtitle-style text result, document downloads, and a live DeepL character-quota meter. GitHub Pages hosts the static interface; a Cloudflare Worker keeps the DeepL API key out of browser code.
Wording translation uses Cloudflare Workers AI; image and document translation stay on the existing provider.

### 🚌 [Shuttle Bus Schedule](index.html)
Real-time shuttle bus timetable dashboard for Villa Concerto ↔ Sunshine City (Ma On Shan) / New Town Plaza (Sha Tin). Features live countdown timers, next-bus tracking, in-transit status, bilingual interface (Chinese/English), day-type auto-detection (weekday/weekend), and font-size accessibility control. Schedule data is loaded from `shuttle_bus_schedule.json`.

### 🗼 [Tokyo Itinerary](Tokyo.html)
A 7-day Tokyo travel itinerary planner (Feb 17–23, 2026) with expandable daily schedules, event check-off functionality, real-time weather widget via Open-Meteo API, embedded Google Maps links, and accommodation details. Built with Tailwind CSS for a responsive, mobile-friendly layout.

### 🇷🇺 [Russian Language Learning](Russian.html)
Interactive Russian language learning module featuring 10 real-life conversation scenarios. Includes color-coded keyword categories, text-to-speech (Web Speech API + Google Translate TTS fallback), pronunciation guides, and multi-language translations (English, Hong Kong Cantonese, Taiwan Mandarin, Mainland Chinese) with a language switcher.

### 🇪🇸 [Spanish Language Learning](Spain.html)
Spanish language learning module with 10 conversational scenarios and a unique animated walking character. Features the same multi-language translation system and TTS support as the Russian module, plus an inline SVG Spanish-style character that wanders the page with boundary-aware collision detection to avoid overlapping text content.

### 🫐 [Blueberry Washing Guide](Berry.html)
Comprehensive blueberry washing and health guide (藍莓清洗完全指南) designed for Hong Kong households. Features detailed step-by-step washing instructions with illustrated visuals, extensive health benefits section backed by academic research, interactive origin guide covering 8 major blueberry-producing regions worldwide, and seasonal harvest calendar with sweetness ratings by region. Built with Traditional Chinese (Hong Kong) language, gradient styling, and smooth animations for an engaging educational experience.

### 📊 [US Stock Market Crisis Detection Dashboard](Crisis.html)
One chart of the S&P 500 and a crisis index from 0 to 100. A higher index means more stress: below 30 is normal, 30–60 is a warning, and 60 or above is crisis.

### 📈 [Prediction markets](prediction_market.html)
A light table of one shared Kalshi and Polymarket dataset: recently listed markets, and markets created but not yet open. Hong Kong times, filters saved in the browser, and a weekly visitor total. The page reads a Cloudflare Worker; collection and D1 setup are in [`prediction-market-worker/README.md`](prediction-market-worker/README.md).

### ⏱️ [History Incident Alignment](History.html)
White-themed horizontal timelines that align 100 incidents per region (East Asia, Europe, Middle East & Africa, Americas & Oceania) on a unified calendar year. Includes draggable timeline plates, language toggles (English, 中文, Español), a daily visitor counter that avoids duplicate refreshes, and inline self-tests for translation, marker math, and counting logic.

### 🗺️ [Hong Kong Live Map 香港即時地圖](HKMap.html)
Full-screen interactive Hong Kong map powered by Leaflet.js and CartoDB Voyager tiles in a cartoon/anime visual style. Integrates live data from multiple Hong Kong Government Open APIs across 7 toggleable layers:

| Layer | Data Source | Update Frequency |
|---|---|---|
| 🌤️ **Weather** | Hong Kong Observatory Open Data API | Real-time |
| 🚗 **Traffic** | TD Speed Map API + cached snapshot | Every 2 min (live) / Every 5 min (CI cache) |
| 🚌 **KMB Bus** | KMB/LWB ETA Open Data API + cached route data | Every 30s (GPS tracker) |
| 🚇 **MTR** | MTR Next Train Open Data API | Real-time |
| 🅿️ **Car Parks** | TD Parking Vacancy API + Basic Info API | Every few minutes |
| 🎭 **Events & Culture** | LCSD venue reference data | Static |
| 🏥 **Public Health** | Hospital Authority reference data | Static |

**Traffic Speed Layer** — Color-coded polylines across 10 major expressways (Island Eastern Corridor, Tolo Highway, Tuen Mun Highway, Nathan Road Corridor, Route 8 / Stonecutters Bridge, etc.) showing real-time average vehicle speed versus the posted speed limit. Color scale:
- 🟢 **Green** ≥70% of speed limit — Free flow
- 🟠 **Amber** 40–70% — Moderate congestion
- 🔴 **Red** 20–40% — Slow traffic
- 🟣 **Purple** <20% — Near standstill

**Tunnel & Bridge Traffic** — Major tunnels and bridges (Cross Harbour Tunnel, Eastern Harbour Crossing, Western Harbour Crossing, Lion Rock Tunnel, Tate's Cairn Tunnel, Aberdeen Tunnel, Tsing Ma Bridge) display real-time congestion metrics including:
- Calculated travel time based on current traffic speed
- Normal travel time comparison
- Delay estimates with color-coded status indicators

**Car Park Information** — Enhanced parking data includes:
- Real-time vacancy counts and capacity
- Hourly parking fees
- Electric vehicle (EV) charging availability
- Height restrictions and district information
- Color-coded markers (green/yellow/red) based on availability percentage

**Bus GPS Tracker** — For KMB routes with cached stop coordinates, the estimated live position of each bus is calculated by linearly interpolating between the previous and next stop using the KMB ETA timestamps. A directional arrow icon rotates to show the direction of travel. Positions update every 30 seconds.

**CI/CD Data Pipeline** — Low-frequency reference data (KMB route stops, TD speed map) is fetched every 5 minutes by GitHub Actions (`.github/workflows/update_hk_map_data.yml`) and committed to `data/hk_bus_routes.json` and `data/hk_traffic_speeds.json`. This dramatically reduces client-side API call volume.

**Collapsible Legend** — Click the legend header to collapse/expand, preventing overlap with other map elements. The legend shows color codes for temperature, traffic speed, car park availability, bus companies, and MTR lines.

**Mobile Landscape Support** — A collapsible layer panel (🎛️ toggle button) ensures all controls remain clickable in phone landscape/portrait mode. Panel auto-hides on screens ≤600 px wide or landscape viewports ≤500 px tall.

Other features: draggable/zoomable map, weather warning banner, per-station temperature badges with float animations, MTR coloured polylines with next-train schedules, carpark vacancy colour coding (green/yellow/red), marker clustering for bus stops and car parks, and comic-book cartoon styling throughout.

### ✈️ [HK Airport Bus Routes & Traffic Map](AirportMap.html)

Full-screen interactive map centred on Hong Kong International Airport (HKIA), powered by Leaflet.js and OpenStreetMap tiles. Integrates live bus route data and real-time traffic speed information from Hong Kong Government Open APIs.

| Layer | Data Source | Update Frequency |
|---|---|---|
| 🚦 **Traffic Speed** | HK Transport Department detector speed XML | Every 10 min (CI cache) |
| 🚌 **Bus Routes** | KMB/LWB ETA API + CTB API + NLB API | Progressive batch (every 10 min CI) |
| 🚏 **Bus Stops** | KMB/CTB/NLB Stop Coordinate APIs | Cached with route data |

**Traffic Speed Layer** — 616 colour-coded polyline segments across major HK expressways and arterial roads (Kwun Tong Bypass, West Kowloon Highway, Lion Rock Tunnel Road, Tate's Cairn Highway, Waterloo Road, Princess Margaret Road, Canal Road Flyover, Aberdeen Tunnel, etc.):
- 🟢 **Green** ≥50 km/h — Free flow
- 🟡 **Yellow** 30–49 km/h — Moderate
- 🟠 **Orange** 15–29 km/h — Slow
- 🔴 **Red** <15 km/h — Congested
- ⚪ **Grey** — No data

**Bus Routes Panel** — Lists all airport bus routes (A, E, N, NA, S series from KMB/LWB, CTB, and NLB). Filter tabs by operator prefix. Each route button is an independent **toggle** — tap any combination of routes to display them simultaneously on the map. Multiple routes can be active at once with distinct colours per route.

**Map Auto-Fit** — On load, the map automatically fits its bounds to display both HKIA and all available traffic segments, giving a full overview of the relevant corridor.

**Status Panel** — Shows the last successful traffic data update time as a human-readable relative timestamp (e.g. "3 min ago"), refreshed every 30 seconds in-page.

**Collapsible Panels** — All four floating UI panels (info panel, traffic legend, route list, toggle controls) can be individually collapsed to a small circular icon button to maximise the map view. Click the icon to restore any panel.

## DeepL Translator Deployment

The translator frontend is [`Translate.html`](Translate.html). The request proxy is [`worker/src/index.js`](worker/src/index.js). GitHub Pages cannot hold a DeepL secret safely because every static file is public, so the DeepL API key is read only from a Cloudflare Worker secret.

### Security Prerequisite

The DeepL key previously shared in chat must be treated as compromised: deactivate it in the DeepL account and generate a replacement before deployment. Never paste that replacement into HTML, JavaScript, `wrangler.toml`, a GitHub Actions workflow, a GitHub secret used to build Pages, or any committed file.

### One-time Cloudflare Setup

1. Sign in to Cloudflare and open Workers & Pages. A free account is sufficient for this implementation.
2. Create an Invisible Turnstile widget for `yeung0516.github.io`. Keep its **site key** public and its **secret key** private.
3. In [`worker/wrangler.toml`](worker/wrangler.toml), set `TURNSTILE_SITE_KEY` to the public site key. Keep `ALLOWED_ORIGIN` set to the exact GitHub Pages origin.
4. From `worker/`, install the tooling with `npm install` and authenticate with `npx wrangler login`.
5. Store the newly rotated DeepL key with `npx wrangler secret put DEEPL_API_KEY`.
6. Store the Turnstile secret with `npx wrangler secret put TURNSTILE_SECRET`.
7. Deploy with `npm run deploy` and copy the resulting HTTPS Worker URL.
8. Set the `<html data-api-base="">` value in [`Translate.html`](Translate.html) to that URL, or append `?api=https://your-worker.example` while testing.
9. Commit and deploy the static page through the existing GitHub Pages workflow.

For shared request throttling, create a Cloudflare KV namespace with `npx wrangler kv namespace create RATE_LIMITS`, then uncomment the `[[kv_namespaces]]` binding in `wrangler.toml` and use the returned namespace ID. Without the binding, Turnstile and the origin restriction still apply, but quota throttling is not shared across Worker isolates.

### Runtime Behavior

- The browser calls only the Cloudflare Worker. The Worker calls `api-free.deepl.com` using `Authorization: DeepL-Auth-Key ...`.
- Source language is auto-detected because the proxy intentionally omits `source_lang`.
- Photo translation sends the image to DeepL as a document using the first selected target language and displays the returned image. Each translated image is billed at a minimum of 50,000 characters; uploads over DeepL's 3 MB limit are converted and compressed in the browser. The camera requires HTTPS and permission.
- Optional photo text recognition uses Tesseract.js locally; its code and selected language models are downloaded from a CDN. Only the recognized text is sent to DeepL in text mode. OCR quality depends on the image and selected recognition language.
- Text is translated in up to 50 source-line segments per request and shown as paired language lines. The updated Worker must be deployed before publishing the page so it returns aligned segments.
- The first default is DeepL `YUE` (廣東話), followed by `EN-US`. `ZH-HANT` remains available as 繁體中文（香港）.
- Document uploads use `/document`, `/document/status`, and `/document/result` on the Worker. Deploy the updated Worker with `npm run deploy` from `worker/` before publishing the updated page. Existing `DEEPL_API_KEY`, `TURNSTILE_SECRET`, `TURNSTILE_SITE_KEY`, and `ALLOWED_ORIGIN` settings remain in use; no new binding is required.
- Files are sent to DeepL separately for each distinct supported target. The browser checks the document-specific language list, polls each job, retrieves each result once, and holds it in memory for download until the page is cleared or closed. Text files also appear in the output boxes; formatted files retain their formatting and must be opened after download. `.doc` results are returned as `.docx`.
- Document uploads are limited to 10 MB, with lower DeepL limits for text (1 MB), HTML (5 MB), and SRT (150 KB). DeepL applies a minimum charge of 50,000 characters per document for PDF, Word, Excel and other document-like formats, **for each target language**. Confirm the account's remaining quota before uploading. See [DeepL usage limits](https://developers.deepl.com/docs/resources/usage-limits).
- Every translation reports DeepL's billed characters, and the quota meter reads `/v2/usage`. The DeepL Free response does not provide a billing-period end timestamp, so the page does not invent a daily reset countdown.
- The Worker retries only transient 429/5xx responses. It does not retry invalid requests or HTTP 456 quota exhaustion.
- The public project uses the official read-only DeepL Docs MCP at `https://developers.deepl.com/mcp`, configured in [`.vscode/mcp.json`](.vscode/mcp.json). It is for development only and is not called by the webpage.

### Local Worker Check

From `worker/`, run `npm test` for focused contract tests. Use `npm run dev` for a local Worker and open the page with `?api=http://localhost:8787` after adding `http://localhost` to `ALLOWED_ORIGIN` for local testing only.

## Prediction markets

[`prediction_market.html`](prediction_market.html) stays empty until [`prediction-market-worker`](prediction-market-worker/README.md) is deployed and `WORKER_URL` is set to that Worker’s `*.workers.dev` origin. The Worker cron is `*/15 * * * *`. D1 holds the rows. Kalshi `status=unopened` is the pending list. Polymarket pending rows are stored only when the public payload sets `pendingDeployment` or `deploying`. Deploy steps, including the D1 database and the cron trigger, are in the Worker README. They are not run from this repository’s GitHub Actions.

## GitHub Actions Workflows

This repository uses GitHub Actions to deploy the site and to keep the data files powering the live dashboards up to date on a recurring schedule. The table below summarizes every workflow defined in [`.github/workflows`](.github/workflows), when it runs, what it does, and which files/pages it affects.

| Workflow | File | Trigger / Schedule | What it does | Impacted file(s) / page(s) |
|---|---|---|---|---|
| Deploy static content to Pages | [`static.yml`](.github/workflows/static.yml) | On every push to `main`, or manually via `workflow_dispatch` | Publishes the entire repository as static content to GitHub Pages, redeploying the live site | Entire site (all `.html` pages) |
| Update Stock Data | [`update_stocks.yml`](.github/workflows/update_stocks.yml) | Hourly at minute `:15` (`15 * * * *`), or manually via `workflow_dispatch` | Fetches the SeekingAlpha portfolio history via `yfinance` (`scripts/fetch_stock_data.py`) and commits the result | `data/stocks.json` → [`SeekingAlpha.html`](SeekingAlpha.html) |
| Update HK Map Data | [`update_hk_map_data.yml`](.github/workflows/update_hk_map_data.yml) | Every 5 minutes (`*/5 * * * *`), or manually via `workflow_dispatch` | Fetches KMB bus route stop coordinates and TD speed map data (`scripts/fetch_hk_map_data.py`) and commits the result | `data/hk_bus_routes.json`, `data/hk_traffic_speeds.json` → [`HKMap.html`](HKMap.html) |
| Update Airport Bus Map Data | [`update_airport_map.yml`](.github/workflows/update_airport_map.yml) | Every 10 minutes (`*/10 * * * *`), or manually via `workflow_dispatch` | Fetches KMB/CTB/NLB airport bus stop coordinates (progressive batch of 10 routes per run) and refreshes TD detector speed data (`scripts/fetch_airport_bus_data.py`) and commits the result | `data/airport_bus_routes.json`, `data/airport_traffic_speeds.json` → [`AirportMap.html`](AirportMap.html) |
