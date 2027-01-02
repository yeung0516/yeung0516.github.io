import { tryConsume, pruneUsage } from "./budget.js";
import {
  BACKUP_SYMBOLS,
  SOURCE_LABEL,
  capitalFlowRequest,
  fetchMarketData,
  historyKlineRequest,
  marketDataConfigured,
  missingMarketDataSecret,
  parseCapitalFlowHistory,
  parseHistoryKline,
  parseMarketSnapshot,
  parsePlateIndicator,
  parseShortInterest,
  plateRequest,
  shortInterestRequest,
  snapshotRequest,
} from "./market_data.js";
import { ageDays, deriveLatest, loadStored, publishSnapshot, buildChart, chartInputs } from "./publish.js";
import { FACTOR_META, clampScore } from "./scoring.js";
import { scorePosts, scoreStocktwits } from "./sentiment.js";
import {
  BROWSER_HEADERS,
  CNN_HEADERS,
  CAPE_CSV_URLS,
  FRED_SERIES,
  HISTORY_SYMBOLS,
  HISTORY_WINDOWS,
  MARKET_SYMBOLS,
  SECTORS,
  SMALL_CAP_KEEP,
  UMICH_CSV_URL,
  FRED_HEADERS,
  OFR_FSI_URL,
  alfredCsvUrl,
  fetchUpstream,
  fredCsvUrl,
  fredObservationsUrl,
  parseOfrFsi,
  nyFedEffrUrl,
  parseCapeCsv,
  parseCnn,
  parseEconomicIndicator,
  parseFinnhubInsider,
  parseFinnhubNews,
  parseFredCsv,
  parseFredObservations,
  parseFunding,
  parseInsiderTrades,
  parseJson,
  parseMultplCape,
  parseNyFedEffr,
  parseReddit,
  parseStocktwits,
  parseTreasurySpreads,
  parseTreasuryYieldCsv,
  parseTrends,
  parseUmichCsv,
  parseYahooChart,
  parseYahooSpark,
  redactSecrets,
  seriesIsCurrent,
  treasuryYieldCsvUrl,
  yahooChartUrl,
  yahooHistoryUrl,
  yahooSparkUrl,
} from "./sources.js";
import { acquireLease, readDoc, readLatest, readMeta, releaseLease, saveLatest, saveMeta, writeDoc, mergeBars, mergeByDate, mergePoints } from "./store.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// Free-plan cron CPU is 10 ms, external fetches are capped at 50, and D1
// allows 1,000 queries per invocation. Eight data tasks plus one chart
// rebuild stay inside those ceilings. Network wait does not count as CPU.
const MAX_TASKS_PER_RUN = 10;
const MAX_FETCHES_PER_RUN = 36;
const FACTOR_TASKS = {
  creditSpread: ["fred:BAMLH0A0HYM2"],
  yieldCurve: ["fred:T10Y2Y"],
  initialClaims: ["fred:ICSA"],
  consumerSentiment: ["fred:UMCSENT"],
  financialStress: ["fred:STLFSI4"],
  fedFunds: ["fred:DFF"],
  dollar: ["fred:DTWEXBGS"],
  cape: ["shiller"],
  social: ["stocktwits", "finnhub", "reddit"],
  vix: ["yahoo-market", "fred:VIXCLS", "cnn"],
  momentum: ["yahoo-market"],
  correlation: ["yahoo-market"],
  smallCapWeakness: ["yahoo-market"],
  breadth: ["market-data", "yahoo-breadth"],
  fearGreed: ["cnn"],
  putCall: ["cnn"],
  fundingStress: ["polygon"],
  fundFlows: ["fmp", "finnhub", "fred:BOGZ1FA653064100Q", "fred:BOGZ1FU533064105Q", "fred:BOGZ1FL663067003Q"],
  searchTrends: ["serpapi"],
};

function mark(meta, name, now, { ok, error = "", delay }) {
  const previous = meta.tasks[name] || {};
  meta.tasks[name] = {
    ...previous,
    lastAttempt: now.toISOString(),
    lastSuccess: ok ? now.toISOString() : (previous.lastSuccess || null),
    lastError: ok ? null : redactSecrets(error).slice(0, 180),
    nextDue: new Date(now.getTime() + delay).toISOString(),
  };
}

function due(meta, name, now, force) {
  if (force) return true;
  const nextDue = meta.tasks[name]?.nextDue;
  return !nextDue || Date.parse(nextDue) <= now.getTime();
}

function noteMissing(meta, name, secret, now) {
  if (!due(meta, name, now, false)) return;
  mark(meta, name, now, { ok: false, error: `${secret} is not configured.`, delay: 6 * HOUR });
}

function listDue(meta, env, now, force) {
  const peers = [];
  const consider = (plan) => {
    if (plan.secret && !env[plan.secret]) {
      noteMissing(meta, plan.name, plan.secret, now);
      return;
    }
    if (!due(meta, plan.name, now, force)) return;
    peers.push(plan);
  };

  consider({ name: "yahoo-market", provider: "yahoo" });
  if (!meta.history?.done && due(meta, "yahoo-history", now, force)) {
    peers.push({ name: "yahoo-history", provider: "yahoo" });
  }
  consider({ name: "yahoo-breadth", provider: "yahoo" });
  consider({ name: "cnn", provider: "cnn" });
  consider({ name: "stocktwits", provider: "stocktwits" });
  consider({ name: "reddit", provider: "reddit" });
  // Keyless fredgraph CSV is enough to refresh a series. The API key is used
  // first when it is present, then the CSV if the API call fails.
  for (const series of dueFred(meta, now, force)) {
    peers.push({ name: "fred", provider: "fred", series });
  }
  consider({ name: "polygon", provider: "polygon", secret: "POLYGON_API_KEY" });
  consider({ name: "fmp", provider: "fmp", secret: "FMP_API_KEY" });
  consider({ name: "finnhub", provider: "finnhub", secret: "FINNHUB_API_KEY" });
  consider({ name: "serpapi", provider: "serpapi", secret: "SERPAPI_API_KEY" });
  consider({ name: "shiller", provider: "shiller" });
  if (marketDataConfigured(env)) {
    consider({ name: "market-data", provider: "marketData" });
  } else {
    noteMissing(meta, "market-data", missingMarketDataSecret(env), now);
  }

  const plans = [];
  if (peers.length) {
    const start = (meta.fairCursor || 0) % peers.length;
    for (let index = 0; index < peers.length; index += 1) {
      plans.push(peers[(start + index) % peers.length]);
    }
  }
  return plans;
}

function dueFred(meta, now, force) {
  const dueSeries = [];
  for (let offset = 0; offset < FRED_SERIES.length; offset += 1) {
    const series = FRED_SERIES[(meta.fredCursor + offset) % FRED_SERIES.length];
    if (due(meta, `fred:${series.id}`, now, force)) dueSeries.push(series);
  }
  dueSeries.sort((a, b) => {
    const aSuccess = meta.tasks[`fred:${a.id}`]?.lastSuccess || "";
    const bSuccess = meta.tasks[`fred:${b.id}`]?.lastSuccess || "";
    if (!aSuccess && bSuccess) return -1;
    if (aSuccess && !bSuccess) return 1;
    return String(aSuccess).localeCompare(String(bSuccess));
  });
  return dueSeries;
}

function planKey(plan) {
  return plan.series ? `fred:${plan.series.id}` : plan.name;
}

function prioritizePlans(plans, latest, nowIso) {
  const urgent = new Set();
  for (const factor of FACTOR_META) {
    const reading = latest?.factors?.[factor.id];
    const missing = !reading || reading.status !== "ok" || ageDays(reading.asOf, nowIso) > factor.maxAgeDays;
    if (!missing) continue;
    for (const task of FACTOR_TASKS[factor.id] || []) urgent.add(task);
  }
  return [...plans].sort((a, b) => {
    const aUrgent = urgent.has(planKey(a)) ? 0 : 1;
    const bUrgent = urgent.has(planKey(b)) ? 0 : 1;
    return aUrgent - bUrgent;
  });
}

function countFetches(fetchImpl, budget) {
  return async (url, init) => {
    budget.used += 1;
    if (budget.used > budget.limit) {
      const error = new Error("Refresh stopped at the subrequest cap.");
      error.code = "SUBREQUEST_CAP";
      throw error;
    }
    return fetchImpl(url, init);
  };
}

async function getJson(fetchImpl, url, label, headers) {
  const text = await getText(fetchImpl, url, label, headers);
  return parseJson(text, label);
}

async function getText(fetchImpl, url, label, headers) {
  let response;
  try {
    response = await fetchUpstream(fetchImpl, url, { headers, timeoutMs: 15000 });
  } catch (error) {
    if (error?.name === "AbortError") throw new Error(`${label} timed out.`);
    throw new Error(`${label} failed: ${error.message}`);
  }
  if (!response.ok) {
    const failure = new Error(`${label} HTTP ${response.status}`);
    failure.status = response.status;
    throw failure;
  }
  return response.text;
}

export async function runOne(env, { force = false, now = new Date(), fetchImpl = globalThis.fetch } = {}) {
  const steps = await runRefresh(env, { force, now, fetchImpl, maxSteps: 1, rebuildChart: true });
  return steps[0] || { task: "idle", status: "idle", changed: false };
}

export async function runRefresh(env, options = {}) {
  const now = options.now || new Date();
  const nowIso = now.toISOString();
  const force = Boolean(options.force);
  const maxSteps = Number.isFinite(options.maxSteps) ? options.maxSteps : MAX_TASKS_PER_RUN;
  const fetchBudget = { used: 0, limit: MAX_FETCHES_PER_RUN };
  const fetchImpl = countFetches(options.fetchImpl || globalThis.fetch, fetchBudget);
  const lease = await acquireLease(env.DB, nowIso, 180000);
  if (!lease) return [{ task: "busy", status: "skipped" }];
  try {
    return await runBatchLocked(env, { force, now, nowIso, fetchImpl, maxSteps, fetchBudget });
  } finally {
    await releaseLease(env.DB, lease, new Date().toISOString());
  }
}

async function runBatchLocked(env, { force, now, nowIso, fetchImpl, maxSteps, fetchBudget }) {
  const meta = await readMeta(env.DB);
  const latest = await readLatest(env.DB);
  const steps = [];
  const attempted = new Set();
  let changed = false;

  for (let step = 0; step < maxSteps; step += 1) {
    if (fetchBudget.used >= fetchBudget.limit - 4) break;
    const plans = prioritizePlans(listDue(meta, env, now, force), latest, nowIso);
    let outcome = null;
    for (const plan of plans) {
      if (attempted.has(planKey(plan))) continue;
      if (plan.provider) {
        const gate = await tryConsume(env.DB, plan.provider, now);
        if (!gate.ok) {
          meta.notes[plan.provider] = `Paused before the upstream call: ${gate.kind} budget ${gate.used}/${gate.limit}.`;
          continue;
        }
      }
      try {
        outcome = await execute(plan, { env, meta, now, nowIso, fetchImpl });
        outcome.task = plan.name;
      } catch (error) {
        if (error?.code === "SUBREQUEST_CAP") {
          outcome = { task: plan.name, status: "error", changed: false, error: error.message };
          steps.push(outcome);
          outcome = null;
          break;
        }
        const delay = plan.name === "serpapi" ? 2 * DAY : plan.name === "reddit" ? 12 * HOUR : 2 * HOUR;
        mark(meta, plan.series ? `fred:${plan.series.id}` : plan.name, now, {
          ok: false,
          error: error.message,
          delay,
        });
        outcome = { task: plan.name, status: "error", changed: false, error: redactSecrets(error.message) };
      }
      attempted.add(planKey(plan));
      meta.fairCursor = (meta.fairCursor || 0) + 1;
      break;
    }
    if (!outcome) break;
    steps.push(outcome);
    if (outcome.changed) changed = true;
    if (outcome.status === "error" && outcome.error === "Refresh stopped at the subrequest cap.") break;
  }

  if (meta.dirtyChart) {
    const rebuilt = await execute({ name: "rebuild-chart" }, { env, meta, now, nowIso, fetchImpl });
    rebuilt.task = "rebuild-chart";
    steps.push(rebuilt);
  }

  if (!steps.length) steps.push({ task: "idle", status: "idle", changed: false });

  if (!meta.lastPrune || Date.parse(meta.lastPrune) < now.getTime() - DAY) {
    await pruneUsage(env.DB, now);
    meta.lastPrune = nowIso;
  }
  await saveMeta(env.DB, meta, nowIso);

  if (changed || steps.some((step) => step.task === "rebuild-chart")) {
    const stored = await loadStored(env.DB);
    await saveLatest(env.DB, deriveLatest(stored, nowIso), nowIso);
  }
  await publishSnapshot(env, nowIso);
  console.log(JSON.stringify({
    event: "crisis_refresh",
    tasks: steps.map((step) => step.task),
    status: steps.some((step) => step.status === "ok") ? "ok" : steps[0].status,
  }));
  return steps;
}

async function execute(plan, ctx) {
  const handlers = {
    "yahoo-market": taskYahooMarket,
    "yahoo-breadth": taskYahooBreadth,
    "yahoo-history": taskYahooHistory,
    cnn: taskCnn,
    stocktwits: taskStocktwits,
    reddit: taskReddit,
    fred: taskFred,
    polygon: taskPolygon,
    fmp: taskFmp,
    finnhub: taskFinnhub,
    serpapi: taskSerpapi,
    shiller: taskShiller,
    "market-data": taskMarketData,
    "rebuild-chart": taskRebuildChart,
  };
  return handlers[plan.name](plan, ctx);
}

async function taskYahooMarket(plan, ctx) {
  const json = await getJson(ctx.fetchImpl, yahooSparkUrl(MARKET_SYMBOLS, "1y"), "Yahoo market", BROWSER_HEADERS);
  const parsed = parseYahooSpark(json);
  if (!parsed["^GSPC"]?.length) throw new Error("Yahoo market response had no S&P 500 prices.");
  await mergeBars(ctx.env.DB, "bars:GSPC", parsed["^GSPC"], ctx.nowIso);
  if (parsed["^VIX"]?.length) {
    await mergePoints(ctx.env.DB, "series:VIX_YAHOO", parsed["^VIX"].map((bar) => [bar.date, bar.close]), ctx.nowIso);
  }
  if (parsed.TLT?.length) await mergeBars(ctx.env.DB, "bars:TLT", parsed.TLT, ctx.nowIso);
  await storeSmallCapBars(ctx, parsed.IWM, parsed.SPY);
  ctx.meta.dirtyChart = true;
  mark(ctx.meta, plan.name, ctx.now, { ok: true, delay: 6 * HOUR });
  return { status: "ok", changed: true };
}

async function storeSmallCapBars(ctx, iwmBars, spyBars) {
  let iwm = iwmBars || [];
  let spy = spyBars || [];
  if (iwm.length < 64 || spy.length < 64) {
    const fetched = await fetchAdjustedPair(ctx);
    if (fetched.iwm.length) iwm = fetched.iwm;
    if (fetched.spy.length) spy = fetched.spy;
  } else {
    const fetched = await fetchAdjustedPair(ctx);
    if (fetched.iwm.length >= 64) iwm = fetched.iwm;
    if (fetched.spy.length >= 64) spy = fetched.spy;
  }
  if (iwm.length) await mergeBars(ctx.env.DB, "bars:IWM", iwm.slice(-SMALL_CAP_KEEP), ctx.nowIso);
  if (spy.length) await mergeBars(ctx.env.DB, "bars:SPY", spy.slice(-SMALL_CAP_KEEP), ctx.nowIso);
}

async function fetchAdjustedPair(ctx) {
  const out = { iwm: [], spy: [] };
  for (const [symbol, key] of [["IWM", "iwm"], ["SPY", "spy"]]) {
    const gate = await tryConsume(ctx.env.DB, "yahoo", ctx.now);
    if (!gate.ok) break;
    try {
      const json = await getJson(ctx.fetchImpl, yahooChartUrl(symbol, "1y"), `Yahoo ${symbol}`, BROWSER_HEADERS);
      out[key] = parseYahooChart(json).bars;
    } catch {
      // Spark closes remain the fallback when the adjusted chart is unavailable.
    }
  }
  return out;
}

async function taskYahooBreadth(plan, ctx) {
  const json = await getJson(ctx.fetchImpl, yahooSparkUrl(SECTORS, "5d"), "Yahoo breadth", BROWSER_HEADERS);
  const parsed = parseYahooSpark(json);
  let up = 0;
  let counted = 0;
  let asOf = null;
  for (const symbol of SECTORS) {
    const bars = parsed[symbol] || [];
    if (bars.length < 2) continue;
    counted += 1;
    if (bars[bars.length - 1].close > bars[bars.length - 2].close) up += 1;
    asOf = bars[bars.length - 1].date;
  }
  if (!counted) throw new Error("Yahoo breadth response had no sector prices.");
  await writeDoc(ctx.env.DB, "breadth", {
    percentUp: (up / counted) * 100,
    up,
    counted,
    asOf,
  }, ctx.nowIso);
  mark(ctx.meta, plan.name, ctx.now, { ok: true, delay: 6 * HOUR });
  return { status: "ok", changed: true };
}

async function taskYahooHistory(plan, ctx) {
  const index = ctx.meta.history?.index || 0;
  const total = HISTORY_SYMBOLS.length * HISTORY_WINDOWS.length;
  if (index >= total) {
    ctx.meta.history = { index, done: true };
    return { status: "ok", changed: false };
  }
  const symbol = HISTORY_SYMBOLS[Math.floor(index / HISTORY_WINDOWS.length)];
  const [start, end] = HISTORY_WINDOWS[index % HISTORY_WINDOWS.length];
  const json = await getJson(ctx.fetchImpl, yahooHistoryUrl(symbol, start, end), `Yahoo ${symbol}`, BROWSER_HEADERS);
  const parsed = parseYahooChart(json);
  if (symbol === "^GSPC") await mergeBars(ctx.env.DB, "bars:GSPC", parsed.bars, ctx.nowIso);
  if (symbol === "^VIX") await mergePoints(ctx.env.DB, "series:VIX_YAHOO", parsed.bars.map((bar) => [bar.date, bar.close]), ctx.nowIso);
  if (symbol === "TLT") await mergeBars(ctx.env.DB, "bars:TLT", parsed.bars, ctx.nowIso);
  const next = index + 1;
  ctx.meta.history = { index: next, done: next >= total };
  ctx.meta.dirtyChart = true;
  mark(ctx.meta, plan.name, ctx.now, { ok: true, delay: 0 });
  return { status: "ok", changed: true, detail: `${symbol} ${start}` };
}

async function taskCnn(plan, ctx) {
  const json = await getJson(
    ctx.fetchImpl,
    "https://production.dataviz.cnn.io/index/fearandgreed/graphdata",
    "CNN Fear & Greed",
    CNN_HEADERS,
  );
  const parsed = parseCnn(json);
  if (!Number.isFinite(parsed.fearGreed)) throw new Error("CNN Fear & Greed had no score.");
  await writeDoc(ctx.env.DB, "cnn", parsed, ctx.nowIso);
  if (parsed.history.vix.length) await mergePoints(ctx.env.DB, "series:VIX_CNN", parsed.history.vix, ctx.nowIso);
  ctx.meta.dirtyChart = true;
  mark(ctx.meta, plan.name, ctx.now, { ok: true, delay: 12 * HOUR });
  return { status: "ok", changed: true };
}

async function taskStocktwits(plan, ctx) {
  const json = await getJson(ctx.fetchImpl, "https://api.stocktwits.com/api/2/streams/symbol/SPY.json", "StockTwits", BROWSER_HEADERS);
  const counts = parseStocktwits(json);
  const social = (await readDoc(ctx.env.DB, "social")) || {};
  social.bull = counts.bull;
  social.bear = counts.bear;
  social.unlabeled = counts.unlabeled;
  const scored = scoreStocktwits(counts);
  social.stocktwitsScore = scored;
  if (scored != null) social.stocktwitsAsOf = ctx.nowIso.slice(0, 10);
  await writeDoc(ctx.env.DB, "social", social, ctx.nowIso);
  mark(ctx.meta, plan.name, ctx.now, { ok: true, delay: 6 * HOUR });
  return { status: "ok", changed: true };
}

async function taskReddit(plan, ctx) {
  const json = await getJson(
    ctx.fetchImpl,
    "https://www.reddit.com/r/stocks/hot.json?limit=25&raw_json=1",
    "Reddit",
    {
      "User-Agent": "crisis-indicator/1.0 (https://yeung0516.github.io/Crisis.html)",
      Accept: "application/json",
    },
  );
  const posts = parseReddit(json);
  const scored = scorePosts(posts);
  const social = (await readDoc(ctx.env.DB, "social")) || {};
  social.redditScore = scored?.score ?? null;
  social.redditPosts = posts.length;
  if (scored?.score != null) social.redditAsOf = ctx.nowIso.slice(0, 10);
  social.redditError = scored ? null : "Too few lexicon hits to score.";
  await writeDoc(ctx.env.DB, "social", social, ctx.nowIso);
  mark(ctx.meta, plan.name, ctx.now, { ok: true, delay: 6 * HOUR });
  return { status: "ok", changed: true };
}

async function taskFred(plan, ctx) {
  const series = plan.series;
  const fetched = await fetchFredSeries(ctx, series.id);
  if (!fetched.points.length) throw new Error(`FRED ${series.id} returned no observations.`);
  await mergePoints(ctx.env.DB, `series:${series.id}`, fetched.points, ctx.nowIso);
  const sources = (await readDoc(ctx.env.DB, "sources")) || {};
  if (series.id === "T10Y2Y") sources.curveSource = fetched.source;
  if (series.id === "ICSA") sources.claimsSource = fetched.source;
  if (series.id === "UMCSENT") sources.consumerSource = fetched.source;
  if (series.id === "DFF") sources.fedSource = fetched.source;
  if (series.id === "DTWEXBGS") sources.dollarSource = fetched.source;
  if (series.id === "BAMLH0A0HYM2") sources.creditSource = fetched.source;
  if (series.id === "STLFSI4") sources.stressSource = fetched.source;
  await writeDoc(ctx.env.DB, "sources", sources, ctx.nowIso);
  if (["VIXCLS", "BAMLH0A0HYM2", "T10Y2Y"].includes(series.id)) ctx.meta.dirtyChart = true;
  const cursor = FRED_SERIES.findIndex((item) => item.id === series.id);
  ctx.meta.fredCursor = (cursor + 1) % FRED_SERIES.length;
  mark(ctx.meta, `fred:${series.id}`, ctx.now, { ok: true, delay: 2 * DAY });
  mark(ctx.meta, "fred", ctx.now, { ok: true, delay: 0 });
  return { status: "ok", changed: true, detail: `${series.id} ${fetched.source}` };
}

async function fetchFredSeries(ctx, seriesId) {
  const errors = [];
  if (ctx.env.FRED_API_KEY) {
    try {
      const json = await getJson(
        ctx.fetchImpl,
        fredObservationsUrl(seriesId, ctx.env.FRED_API_KEY),
        `FRED ${seriesId}`,
        FRED_HEADERS,
      );
      const points = parseFredObservations(json);
      if (points.length) return withConsumerOverlay(ctx, seriesId, points, `FRED ${seriesId}`);
      errors.push(`FRED ${seriesId} API returned no observations.`);
    } catch (error) {
      errors.push(error.message);
    }
  }
  for (const [label, url] of [["FRED CSV", fredCsvUrl(seriesId)], ["ALFRED CSV", alfredCsvUrl(seriesId)]]) {
    try {
      const text = await getText(ctx.fetchImpl, url, `${label} ${seriesId}`, FRED_HEADERS);
      const points = parseFredCsv(text);
      if (points.length) return withConsumerOverlay(ctx, seriesId, points, `${label} ${seriesId}`);
      errors.push(`${label} ${seriesId} returned no observations.`);
    } catch (error) {
      errors.push(error.message);
    }
  }
  const fallback = await fetchSeriesFallback(ctx, seriesId);
  if (fallback?.points?.length) return fallback;
  throw new Error(errors[0] || `FRED ${seriesId} returned no observations.`);
}

async function withConsumerOverlay(ctx, seriesId, points, source) {
  if (seriesId !== "UMCSENT") return { points, source };
  const umich = await fetchUmich(ctx);
  if (!umich.length) return { points, source };
  const map = new Map(points.map((point) => [point[0], point]));
  for (const point of umich) map.set(point[0], point);
  const merged = [...map.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const originalLast = points[points.length - 1]?.[0] || "";
  const mergedLast = merged[merged.length - 1]?.[0] || "";
  return { points: merged, source: mergedLast > originalLast ? "University of Michigan SCA" : source };
}

async function fetchUmich(ctx) {
  const gate = await tryConsume(ctx.env.DB, "umich", ctx.now);
  if (!gate.ok) return [];
  try {
    const text = await getText(ctx.fetchImpl, UMICH_CSV_URL, "Michigan sentiment", FRED_HEADERS);
    const points = parseUmichCsv(text);
    if (points.length) {
      const sources = (await readDoc(ctx.env.DB, "sources")) || {};
      sources.consumerOverlay = "University of Michigan SCA";
      await writeDoc(ctx.env.DB, "sources", sources, ctx.nowIso);
    }
    return points;
  } catch {
    return [];
  }
}

async function fetchSeriesFallback(ctx, seriesId) {
  if (seriesId === "T10Y2Y") return fetchTreasuryCurve(ctx);
  if (seriesId === "DFF") return fetchNyFedEffr(ctx);
  if (seriesId === "DTWEXBGS") return fetchYahooDollar(ctx);
  if (seriesId === "UMCSENT") {
    const points = await fetchUmich(ctx);
    return points.length ? { points, source: "University of Michigan SCA" } : null;
  }
  if (seriesId === "STLFSI4") return fetchOfrStress(ctx);
  return null;
}

async function fetchOfrStress(ctx) {
  try {
    const text = await getText(ctx.fetchImpl, OFR_FSI_URL, "OFR Financial Stress Index", FRED_HEADERS);
    const points = parseOfrFsi(text);
    return points.length ? { points, source: "OFR Financial Stress Index" } : null;
  } catch {
    return null;
  }
}

async function fetchTreasuryCurve(ctx) {
  const year = Number(ctx.nowIso.slice(0, 4));
  const points = [];
  for (const value of [year - 1, year]) {
    const gate = await tryConsume(ctx.env.DB, "treasury", ctx.now);
    if (!gate.ok) break;
    try {
      const text = await getText(ctx.fetchImpl, treasuryYieldCsvUrl(value), `Treasury ${value}`, FRED_HEADERS);
      points.push(...parseTreasuryYieldCsv(text));
    } catch {
      // One missing year still leaves the other year's curve usable.
    }
  }
  const merged = [...new Map(points.map((point) => [point[0], point])).values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return merged.length ? { points: merged, source: "US Treasury yield curve" } : null;
}

async function fetchNyFedEffr(ctx) {
  const gate = await tryConsume(ctx.env.DB, "nyfed", ctx.now);
  if (!gate.ok) return null;
  const end = ctx.nowIso.slice(0, 10);
  const start = new Date(ctx.now.getTime() - 400 * DAY).toISOString().slice(0, 10);
  const json = await getJson(ctx.fetchImpl, nyFedEffrUrl(start, end), "NY Fed EFFR", { Accept: "application/json" });
  const points = parseNyFedEffr(json);
  return points.length ? { points, source: "NY Fed EFFR" } : null;
}

async function fetchYahooDollar(ctx) {
  const gate = await tryConsume(ctx.env.DB, "yahoo", ctx.now);
  if (!gate.ok) return null;
  const json = await getJson(ctx.fetchImpl, yahooChartUrl("DX-Y.NYB", "1y"), "Yahoo DX-Y.NYB", BROWSER_HEADERS);
  const bars = parseYahooChart(json).bars;
  const points = bars.map((bar) => [bar.date, bar.close]);
  return points.length ? { points, source: "Yahoo Finance DX-Y.NYB" } : null;
}

async function taskPolygon(plan, ctx) {
  const url = new URL("https://api.massive.com/fed/v1/funding-conditions");
  url.searchParams.set("limit", "400");
  url.searchParams.set("sort", "date.desc");
  url.searchParams.set("fields", "date,effective_fed_funds_rate,secured_overnight_financing_rate,overnight_bank_funding_rate");
  url.searchParams.set("apiKey", ctx.env.POLYGON_API_KEY);
  const json = await getJson(ctx.fetchImpl, url.toString(), "Massive funding", { Accept: "application/json" });
  const rows = parseFunding(json);
  if (!rows.length) throw new Error("Massive funding conditions returned no rows.");
  const existing = (await readDoc(ctx.env.DB, "funding")) || [];
  const map = new Map(existing.map((row) => [row.date, row]));
  for (const row of rows) map.set(row.date, row);
  const merged = [...map.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-2000);
  await writeDoc(ctx.env.DB, "funding", merged, ctx.nowIso);
  mark(ctx.meta, plan.name, ctx.now, { ok: true, delay: DAY });
  return { status: "ok", changed: true };
}

async function taskFmp(plan, ctx) {
  const flows = (await readDoc(ctx.env.DB, "flows")) || {};
  const insider = await getJson(
    ctx.fetchImpl,
    `https://financialmodelingprep.com/stable/insider-trading/latest?page=0&limit=100&apikey=${encodeURIComponent(ctx.env.FMP_API_KEY)}`,
    "FMP insider",
    { Accept: "application/json" },
  );
  const trades = parseInsiderTrades(insider);
  if (trades.buys + trades.sells >= 5) {
    flows.insiderScore = clampScore((trades.sells / (trades.buys + trades.sells)) * 100);
    flows.insiderAsOf = ctx.nowIso.slice(0, 10);
  } else {
    flows.insiderScore = null;
  }
  flows.insiderBuys = trades.buys;
  flows.insiderSells = trades.sells;
  await writeDoc(ctx.env.DB, "flows", flows, ctx.nowIso);

  const sources = (await readDoc(ctx.env.DB, "sources")) || {};
  await refreshOneFmpFallback(ctx, sources);
  await writeDoc(ctx.env.DB, "sources", sources, ctx.nowIso);
  mark(ctx.meta, plan.name, ctx.now, { ok: true, delay: 12 * HOUR });
  return { status: "ok", changed: true };
}

async function refreshOneFmpFallback(ctx, sources) {
  const slots = [
    { kind: "series", id: "ICSA", indicator: "initialClaims", noteKey: "claimsSource", label: "FMP initialClaims" },
    { kind: "series", id: "UMCSENT", indicator: "consumerSentiment", noteKey: "consumerSource", label: "FMP consumerSentiment" },
    { kind: "curve", id: "T10Y2Y", noteKey: "curveSource", label: "FMP treasury-rates (10Y-2Y)" },
  ];
  const start = ctx.meta.fmpCursor || 0;
  for (let offset = 0; offset < slots.length; offset += 1) {
    const slot = slots[(start + offset) % slots.length];
    const existing = (await readDoc(ctx.env.DB, `series:${slot.id}`)) || [];
    const owner = sources[slot.noteKey] || "";
    const fmpOwns = owner === slot.label;
    const officialOwns = /^(FRED|US Treasury|University of Michigan|NY Fed|Yahoo Finance)/.test(owner);
    if (officialOwns && seriesIsCurrent(existing, ctx.nowIso, slot.kind === "curve" ? 10 : 60)) continue;
    if (existing.length && seriesIsCurrent(existing, ctx.nowIso, slot.kind === "curve" ? 10 : 60) && !fmpOwns && owner) continue;
    if (existing.length && !seriesIsCurrent(existing, ctx.nowIso, slot.kind === "curve" ? 10 : 60) && fmpOwns) {
      // A truncated FMP page is not a current series. Leave the slot for FRED,
      // Treasury, or Michigan, and do not refresh the stale FMP window.
      continue;
    }
    const gate = await tryConsume(ctx.env.DB, "fmp", ctx.now);
    ctx.meta.fmpCursor = (start + offset + 1) % slots.length;
    if (!gate.ok) return;
    if (slot.kind === "curve") {
      const json = await getJson(
        ctx.fetchImpl,
        `https://financialmodelingprep.com/stable/treasury-rates?from=2016-01-01&to=${ctx.nowIso.slice(0, 10)}&apikey=${encodeURIComponent(ctx.env.FMP_API_KEY)}`,
        "FMP treasury",
        { Accept: "application/json" },
      );
      const points = parseTreasurySpreads(json);
      if (!points.length || !seriesIsCurrent(points, ctx.nowIso, 10)) return;
      await mergePoints(ctx.env.DB, "series:T10Y2Y", points, ctx.nowIso);
      sources.curveSource = slot.label;
      ctx.meta.dirtyChart = true;
      return;
    }
    const json = await getJson(
      ctx.fetchImpl,
      `https://financialmodelingprep.com/stable/economic-indicators?name=${slot.indicator}&from=2014-01-01&to=${ctx.nowIso.slice(0, 10)}&apikey=${encodeURIComponent(ctx.env.FMP_API_KEY)}`,
      slot.label,
      { Accept: "application/json" },
    );
    const points = parseEconomicIndicator(json);
    const maxAge = slot.id === "ICSA" ? 30 : 60;
    if (!points.length || !seriesIsCurrent(points, ctx.nowIso, maxAge)) return;
    await mergePoints(ctx.env.DB, `series:${slot.id}`, points, ctx.nowIso);
    sources[slot.noteKey] = slot.label;
    return;
  }
}

async function taskFinnhub(plan, ctx) {
  const from = new Date(ctx.now.getTime() - 540 * DAY).toISOString().slice(0, 10);
  const to = ctx.nowIso.slice(0, 10);
  const insiderJson = await getJson(
    ctx.fetchImpl,
    `https://finnhub.io/api/v1/stock/insider-sentiment?symbol=SPY&from=${from}&to=${to}&token=${encodeURIComponent(ctx.env.FINNHUB_API_KEY)}`,
    "Finnhub insider",
    { Accept: "application/json" },
  );
  const insider = parseFinnhubInsider(insiderJson);
  const flows = (await readDoc(ctx.env.DB, "flows")) || {};
  flows.finnhubScore = insider ? clampScore(Math.max(0, -insider.mspr)) : null;
  flows.finnhubMspr = insider?.mspr ?? null;
  flows.finnhubPeriod = insider ? `${insider.year}-${String(insider.month).padStart(2, "0")}` : null;
  if (flows.finnhubScore != null) flows.finnhubAsOf = ctx.nowIso.slice(0, 10);
  await writeDoc(ctx.env.DB, "flows", flows, ctx.nowIso);

  const gate = await tryConsume(ctx.env.DB, "finnhub", ctx.now);
  if (gate.ok) {
    const news = await getJson(
      ctx.fetchImpl,
      `https://finnhub.io/api/v1/news?category=general&token=${encodeURIComponent(ctx.env.FINNHUB_API_KEY)}`,
      "Finnhub news",
      { Accept: "application/json" },
    );
    const scored = scorePosts(parseFinnhubNews(news));
    const social = (await readDoc(ctx.env.DB, "social")) || {};
    social.newsScore = scored?.score ?? null;
    if (scored?.score != null) social.newsAsOf = ctx.nowIso.slice(0, 10);
    await writeDoc(ctx.env.DB, "social", social, ctx.nowIso);
  }
  ctx.meta.notes.finnhub = insider
    ? null
    : "SPY has no Finnhub insider-sentiment row. Fund-ownership is a paid endpoint and is not called.";
  mark(ctx.meta, plan.name, ctx.now, { ok: true, delay: 12 * HOUR });
  return { status: "ok", changed: true };
}

async function taskSerpapi(plan, ctx) {
  const url = new URL("https://serpapi.com/search.json");
  url.searchParams.set("engine", "google_trends");
  url.searchParams.set("q", "stock market crash,recession,bank run");
  url.searchParams.set("data_type", "TIMESERIES");
  url.searchParams.set("geo", "US");
  url.searchParams.set("date", "today 12-m");
  url.searchParams.set("api_key", ctx.env.SERPAPI_API_KEY);
  const json = await getJson(ctx.fetchImpl, url.toString(), "SerpAPI Trends", { Accept: "application/json" });
  const queries = parseTrends(json);
  if (!queries.length) throw new Error("SerpAPI returned no interest-over-time values.");
  await writeDoc(ctx.env.DB, "trends", { asOf: ctx.nowIso.slice(0, 10), queries }, ctx.nowIso);
  mark(ctx.meta, plan.name, ctx.now, { ok: true, delay: 7 * DAY });
  return { status: "ok", changed: true };
}

async function taskShiller(plan, ctx) {
  const errors = [];
  try {
    const response = await fetchUpstream(ctx.fetchImpl, "https://www.multpl.com/shiller-pe/table/by-month", {
      headers: BROWSER_HEADERS,
      timeoutMs: 12000,
    });
    if (!response.ok) throw new Error(`Shiller CAPE HTTP ${response.status}`);
    const value = parseMultplCape(response.text);
    if (!Number.isFinite(value)) throw new Error("Shiller CAPE page did not include a current value.");
    await writeDoc(ctx.env.DB, "cape", {
      value,
      asOf: ctx.nowIso.slice(0, 10),
      source: "Multpl Shiller PE",
    }, ctx.nowIso);
    mark(ctx.meta, plan.name, ctx.now, { ok: true, delay: 7 * DAY });
    return { status: "ok", changed: true };
  } catch (error) {
    errors.push(error?.name === "AbortError" ? "Shiller CAPE timed out." : error.message);
  }

  for (const candidate of CAPE_CSV_URLS) {
    const gate = await tryConsume(ctx.env.DB, "capeCsv", ctx.now);
    if (!gate.ok) break;
    try {
      const text = await getText(ctx.fetchImpl, candidate.url, candidate.source, {
        ...BROWSER_HEADERS,
        Accept: "text/csv,text/plain,*/*",
      });
      const points = parseCapeCsv(text);
      const last = points[points.length - 1];
      if (!last || !seriesIsCurrent(points, ctx.nowIso, 45)) continue;
      await writeDoc(ctx.env.DB, "cape", {
        value: last[1],
        asOf: last[0],
        source: candidate.source,
      }, ctx.nowIso);
      mark(ctx.meta, plan.name, ctx.now, { ok: true, delay: 7 * DAY });
      return { status: "ok", changed: true, detail: candidate.source };
    } catch (error) {
      errors.push(error.message);
    }
  }
  throw new Error(errors[0] || "Shiller CAPE page did not include a current value.");
}

function backupDocId(symbol) {
  return symbol === "US.VIXY" ? "bars:VIXY_MD" : "bars:SPY_MD";
}

async function taskMarketData(plan, ctx) {
  const endDate = ctx.nowIso.slice(0, 10);
  const calls = [
    { name: "plate", request: plateRequest(ctx.now.getTime()), parse: parsePlateIndicator },
    { name: "flow", request: capitalFlowRequest(endDate), parse: parseCapitalFlowHistory },
    { name: "extra", request: null, parse: null },
  ];
  const shortTask = ctx.meta.tasks["market-data-short"];
  const shortNext = Date.parse(shortTask?.nextDue || "");
  const shortLast = Date.parse(shortTask?.lastSuccess || "");
  const shortDue = Number.isFinite(shortNext)
    ? shortNext <= ctx.now.getTime()
    : (!Number.isFinite(shortLast) || ctx.now.getTime() - shortLast >= 14 * DAY);
  const slot = ctx.meta.marketDataSlot || 0;
  if (shortDue) {
    calls[2].request = shortInterestRequest();
    calls[2].parse = parseShortInterest;
    calls[2].kind = "short";
  } else if (slot % 2 === 0) {
    calls[2].request = snapshotRequest(BACKUP_SYMBOLS);
    calls[2].parse = parseMarketSnapshot;
    calls[2].kind = "snapshot";
  } else {
    const symbol = BACKUP_SYMBOLS[Math.floor(slot / 2) % BACKUP_SYMBOLS.length];
    calls[2].request = historyKlineRequest(symbol, endDate);
    calls[2].parse = parseHistoryKline;
    calls[2].kind = "kline";
    calls[2].symbol = symbol;
  }

  let saved = 0;
  const errors = [];
  for (let index = 0; index < calls.length; index += 1) {
    const call = calls[index];
    if (index > 0) {
      const gate = await tryConsume(ctx.env.DB, "marketData", ctx.now);
      if (!gate.ok) {
        ctx.meta.notes.marketData = `Paused before the upstream call: ${gate.kind} budget ${gate.used}/${gate.limit}.`;
        break;
      }
    }
    try {
      const json = await fetchMarketData(ctx.fetchImpl, ctx.env, call.request, ctx.now.getTime());
      const parsed = call.parse(json);
      if (call.name === "plate") {
        if (!parsed.length) throw new Error("market-data plate response had no rows.");
        const existing = (await readDoc(ctx.env.DB, "plate")) || {};
        const history = mergeByDate(existing.history || [], parsed, (row) => row.date).slice(-400);
        const latest = history[history.length - 1];
        await writeDoc(ctx.env.DB, "plate", {
          symbol: "US..SPX",
          source: SOURCE_LABEL,
          asOf: latest.date,
          totalStock: latest.totalStock,
          riseCount: latest.riseCount,
          fallCount: latest.fallCount,
          aboveMa200: latest.aboveMa200,
          pctRising: latest.pctRising,
          pctAboveMa200: latest.pctAboveMa200,
          history,
        }, ctx.nowIso);
      } else if (call.name === "flow") {
        if (!parsed.length) throw new Error("market-data capital-flow response had no rows.");
        await mergePoints(ctx.env.DB, "series:CAPITAL_FLOW", parsed, ctx.nowIso);
      } else if (call.kind === "short") {
        if (parsed.length) {
          const existing = (await readDoc(ctx.env.DB, "research:shortInterest")) || {};
          const points = mergeByDate(existing.points || [], parsed, (row) => row.date).slice(-120);
          await writeDoc(ctx.env.DB, "research:shortInterest", {
            symbol: "US.SPY",
            source: SOURCE_LABEL,
            updatedAt: ctx.nowIso,
            points,
          }, ctx.nowIso);
        }
        mark(ctx.meta, "market-data-short", ctx.now, { ok: true, delay: 14 * DAY });
      } else if (call.kind === "snapshot") {
        for (const symbol of BACKUP_SYMBOLS) {
          const bars = parsed
            .filter((bar) => bar.symbol === symbol)
            .map(({ date, open, high, low, close }) => ({ date, open, high, low, close }));
          if (bars.length) await mergeBars(ctx.env.DB, backupDocId(symbol), bars, ctx.nowIso);
        }
      } else if (call.kind === "kline") {
        if (parsed.length) await mergeBars(ctx.env.DB, backupDocId(call.symbol), parsed, ctx.nowIso);
      }
      saved += 1;
    } catch (error) {
      errors.push(error.message || "market-data request failed.");
      if (call.kind === "short") {
        mark(ctx.meta, "market-data-short", ctx.now, { ok: false, error: error.message, delay: 14 * DAY });
      }
    }
  }

  ctx.meta.marketDataSlot = slot + 1;
  if (!saved) {
    mark(ctx.meta, plan.name, ctx.now, { ok: false, error: errors[0] || "market-data request failed.", delay: 2 * HOUR });
    return { status: "error", changed: false, error: errors[0] || "market-data request failed." };
  }
  mark(ctx.meta, plan.name, ctx.now, { ok: true, delay: errors.length ? 6 * HOUR : DAY });
  return { status: "ok", changed: true };
}

async function taskRebuildChart(_plan, ctx) {
  const stored = await loadStored(ctx.env.DB);
  const chart = buildChart(chartInputs(stored));
  await writeDoc(ctx.env.DB, "chart", chart, ctx.nowIso);
  ctx.meta.dirtyChart = false;
  mark(ctx.meta, "rebuild-chart", ctx.now, { ok: true, delay: 0 });
  return { status: "ok", changed: false };
}
