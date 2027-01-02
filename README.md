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
One chart of the S&P 500 and a crisis index from 0 to 100. A higher index means more stress: below 30 is normal, 30–60 is a warning, and 60 or above is crisis. The index is a weighted composite (weights sum to 100%, and a temporarily missing component is re-weighted rather than counted as zero), with the largest weights on VIX, the six-month change in the federal funds rate, Michigan consumer sentiment, the 10Y–2Y yield curve, and high-yield OAS. The page reads a shared snapshot from the Cloudflare Worker in [`crisis-worker/`](crisis-worker/README.md), which refreshes on a cron (`17 */8 * * *`, every 8 hours) from FRED, market-price, breadth, sentiment, and other upstream sources and publishes the result to KV/D1; see [`crisis-worker/README.md`](crisis-worker/README.md) for the sources, budgets, and admin endpoints.

### 📈 [Prediction markets](prediction_market.html)
A light table of one shared Kalshi and Polymarket dataset: recently listed markets, and markets created but not yet open. Hong Kong times, filters saved in the browser, and a weekly visitor total. The page reads a Cloudflare Worker; collection and D1 setup are in [`prediction-market-worker/README.md`](prediction-market-worker/README.md).

### ⏱️ [History Incident Alignment](History.html)
White-themed horizontal timelines that align 100 incidents per region (East Asia, Europe, Middle East & Africa, Americas & Oceania) on a unified calendar year. Includes draggable timeline plates, language toggles (English, 中文, Español), a daily visitor counter that avoids duplicate refreshes, and inline self-tests for translation, marker math, and counting logic.

### 📈 [SeekingAlpha Top10 Quant Buy 2026](SeekingAlpha.html)
Equal-weight portfolio dashboard for the SeekingAlpha Top 10 Quant Buy list for 2026 (MU, AMD, CIEN, CLS, COHR, ALL, INCY, B, WLDN, ATI). Shows the portfolio equity curve with YTD / 1Y / 3Y / 5Y / 10Y / ALL ranges, risk and return metrics (total and annualised return, annualised volatility, Sharpe, maximum drawdown), and individual holdings performance. Data is loaded from `data/stocks.json`, which is refreshed hourly by GitHub Actions from `yfinance` (`scripts/fetch_stock_data.py`); see the workflows table below.

### 🎓 [Career & Certification Path](career.html)
Portfolio-first learning blueprint: a curated stack of credentials, courses, and publishable artifacts, structured for impact rather than completion. Covers Business Intelligence & Reporting, Cloud, AI & Productivity, and Quant Finance & Risk, plus umbrella programmes, capstone credentials, what to publish in a portfolio, best-fit route combinations, and Hong Kong vs online options, with links out to the course and certification providers.

### 💰 [Personal Finance Dashboard](spending.html)
Power BI-style personal finance and spending dashboard (HKD, merchants and locations anonymised). Data is embedded in the page. Includes total spending, transaction count and average ticket, largest category, credit-card rewards offset, daily spending trend, spending by category, top 10 merchants, monthly and payment-mix comparison, and smart insights. Filters cover month, category, and payment method (including Apple Pay), with a toggle to exclude e-wallet top-ups.

### ⚖️ [Body Composition Dashboard](weight.html)
InBody body-composition dashboard. Data is embedded in the page as a series of InBody reports. Includes a latest-measurement summary, weight / BMI trend, body-fat and skeletal-muscle trends, fat vs muscle mass, visceral-fat level, body water, BMR and body age, segmental muscle and fat, and a full data table.

### 📸 [Instagram Stats](instagram.html)
Public Instagram stats dashboard for Cloud-Robe Chronicles (@bestdeal_hk_1121): profile counts, the next scheduled post, upcoming posts, recent posts, and engagement totals. A number is shown only when the public feed includes it. The page reads a public JSON feed from a Cloudflare Worker (`https://instagram-stats.yeunghy0516.workers.dev/stats`); it does not log in to Instagram.

### 🂡 [Blackjack Probability Lab](blackjack.html)
Single-player educational 21-point casino game against a bot dealer. Uses virtual chips only. After each player action, the page reveals win / push / lose / bust probabilities and expected value for every legal choice, then marks the highest-EV action. Default language is Hong Kong Traditional Chinese, with an English toggle. Add `?seed=` to replay the same shoe. Static HTML/CSS/ES modules live in [`blackjack/`](blackjack/).

### 🚗 [Plate Lottery Simulator](plate.html)
Simulator for mainland China small-passenger-vehicle licence-plate (小客車指標) draws. Tap to start a 5-second roll, which randomly generates five plate numbers (prefixes include 京, 沪, 粤, and 津, followed by one letter and digits) to pick from and confirm. A simulation only; it is not connected to any official lottery.

### 🛫 [HKIA Lounge Cost Comparison](hkia-lounge-cost/index.html)
Cost comparison for two people taking 6 trips a year (12 lounge entries) from Hong Kong International Airport. Net cost deducts cashback, annual-fee waivers, and Asia Miles-convertible points (valued at HK$0.10 per mile). The default premium winner is Citi Prestige, at about HK$1,544 two-year average into the Kyra Lounge; Amex Explorer is cheaper after miles but gives ordinary Plaza Premium access, not Kyra. Also covers which CX, UO, HB, and HX economy tickets can enter, and the difference between premium and ordinary Plaza Premium lounges. Data checked 2026-11-27. Styling is in [`hkia-lounge-cost/styles.css`](hkia-lounge-cost/styles.css).

### 🏢 [Atlas II Investment Memo](atlas-ii/index.html)
Private residential investment memo for Atlas II (擎海II, Phase 2, Yau Tong), dated 2026-11-27 for a 2026-11-28 first sale day. It asks whether to buy one two-bedroom unit under the official Group B rules (at most one specified property, after Groups AX/AZ) using the building-period payment plan (the least-discounted plan) as the decision basis. Conclusion: cautiously wait, defaulting to not buying on the Saturday, with low to low-medium conviction, unless a narrow set of conditions is met. Includes pricing, stamp duty and affordability, the outline zoning plan and Yau Tong Bay / Phase 3 context, nearby industrial and environmental factors, and conservative sea-view / floor selection. Charts and brochure, floorplan, and location images are in [`atlas-ii/charts/` and `atlas-ii/images/`](atlas-ii/index.html); sources and retrieval dates are in [`atlas-ii/sources.html`](atlas-ii/sources.html). Not an offer or solicitation.

### 🏃 [霓虹巷走 / Neon Alley Dash](game.html)
Original 3D endless runner, titled **霓虹巷走** (Neon Alley Dash), set on old Hong Kong night streets. The runner dashes past tong lau facades, canvas-drawn Chinese neon signs, bamboo scaffolding, hanging laundry poles, and market stalls, with a Victoria Harbour-style skyline in the distance. Obstacles stay readable: jump red taxis and street gaps, slide under laundry poles, and change lanes around double-decker trams, minibuses, and scaffold posts. A friendly lion-dance pursuer follows from behind. Collect coins, egg tarts, and pineapple buns, plus magnet / shield / boost / score-x2 power-ups, and chase a persisted best score. The whole interface is Hong Kong Traditional Chinese. Play at [https://yeung0516.github.io/game.html](https://yeung0516.github.io/game.html).

**Controls** — Swipe or Left/Right / A/D to change lanes (or to take a turn when prompted). Swipe left moves to the screen-left lane; swipe right moves to the screen-right lane, including after turns. Swipe up, Up, W, or Space to jump. Swipe down, Down, or S to slide. Esc or P pauses. On phones and tablets, on-screen 左 / 跳 / 跣 / 右 buttons are shown. The game auto-pauses when the tab is hidden.

**Features** — Fixed 120 Hz physics with render interpolation, coyote time, input buffering, stumble-then-catch tension, coins and dim-sum pickups, combo multiplier, tutorial prompts kept off the track ahead, a raised look-ahead chase camera, synthesized music and sound effects, mute and quality settings, safe-area layout, and adaptive pixel ratio.

**Tech** — Static GitHub Pages only: [`game.html`](game.html) loads ES modules from [`game/`](game/) and a vendored Three.js r188 build (`game/vendor/`, MIT). No runtime CDN and no build step. Optional `?seed=` replays a run.

**Browser support** — Recent Safari and Chrome on desktop, plus iPhone and iPad Safari/Chrome (WebKit) in portrait and landscape. Keyboard and mouse on desktop; touch swipes on mobile. WebGL is required.

### 🏢 [One Victoria Cove Investment Memo](one-victoria-cove/index.html)
Private residential investment memo for One Victoria Cove (首岸, Phase 2, Hung Hom / To Kwa Wan), dated 2026-11-28. It asks whether to buy one two-bedroom unit from the developer, constrained to a discounted total of at most HK$8.1 million, the building-period (least-discounted) payment plan, and about a five-year exit. Conclusion: conditionally buy one unit if it matches the shortlist, otherwise wait, with medium-low to medium conviction. Includes the highest-probability combination and shortlist, unit-level orientation / view / floor / cost, project-level phases, supply and transactions, and the Hung Hom / To Kwa Wan and East Victoria Harbour planning context. Charts and images are in [`one-victoria-cove/charts/` and `one-victoria-cove/images/`](one-victoria-cove/index.html); sources and retrieval dates are in [`one-victoria-cove/sources.html`](one-victoria-cove/sources.html). City-level macro, tax, and mortgage background is reused from the Atlas II memo (2026-11-27 retrieval). Not an offer or solicitation.

## Repository structure

- Root `.html` pages: the pages listed above. `index.html` is the shuttle-bus dashboard; the other root pages are standalone single-page apps. [`blackjack.html`](blackjack.html) and [`blackjack/`](blackjack/) are the single-player 21-point probability lab. [`game.html`](game.html) and [`game/`](game/) are the Relic Rush endless runner.
- [`data/`](data/) — generated JSON snapshot read by the stock dashboard: `stocks.json`. `shuttle_bus_schedule.json` at the root is the shuttle timetable read by `index.html`.
- [`scripts/`](scripts/) — the Python fetcher that refreshes `data/`: `fetch_stock_data.py`.
- [`worker/`](worker/) — Cloudflare Worker proxy for the DeepL translator (`Translate.html`); see the deployment section below.
- [`crisis-worker/`](crisis-worker/) — Cloudflare Worker behind `Crisis.html`, with D1/KV storage, tests, and a research folder (`research/`, including the panel data and weighting model). See [`crisis-worker/README.md`](crisis-worker/README.md).
- [`prediction-market-worker/`](prediction-market-worker/) — Cloudflare Worker behind `prediction_market.html`, with D1 storage and tests. See [`prediction-market-worker/README.md`](prediction-market-worker/README.md).
- [`atlas-ii/`](atlas-ii/index.html), [`one-victoria-cove/`](one-victoria-cove/index.html), [`hkia-lounge-cost/`](hkia-lounge-cost/index.html) — self-contained sub-sites, each with its own `index.html` (and `sources.html` for the two property memos).
- [`.github/workflows/`](.github/workflows/) — GitHub Pages deployment plus the scheduled data refreshers; see the workflows table below.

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
