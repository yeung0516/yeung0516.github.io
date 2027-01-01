import {
  FACTOR_META,
  WEIGHTS,
  alignForward,
  attributionFromReadings,
  mergeSeries,
  composite,
  correlation,
  freshestPoint,
  historicalPercentile,
  scoreBreadth,
  scorePlateBreadth,
  scoreCape,
  scoreClaimsRatio,
  scoreConsumerSentiment,
  scoreCorrelation,
  scoreCreditSpread,
  scoreDollarChange,
  scoreFearGreed,
  scoreFedChange,
  scoreFinancialStress,
  scoreFundingGap,
  scoreMomentum,
  scorePutCall,
  scoreSmallCapWeakness,
  scoreVix,
  scoreYieldCurve,
  alignedRatioReturn,
  trailingMedian,
  yoyPercent,
  changeOverDays,
  percentChangeOverDays,
  flowStress,
  lastPoint,
  scoreMarginGrowth,
} from "./scoring.js";
import { averageScores } from "./sentiment.js";
import { readDoc, readDocs, readLatest, readMeta } from "./store.js";

const NOTES = [
  "綜合分數只計算目前有讀數的因子，並按它們的權重重新正規化。缺失不是 0 分。",
  "每個訪客讀到的是同一份 KV 快照。瀏覽器不會呼叫 FRED、Finnhub、FMP、Polygon/Massive 或 SerpAPI，也沒有金鑰。",
  "TED 利差（FRED TEDRATE）在 LIBOR 停刊後於 2022 年結束。融資壓力改用 Massive 的 SOFR、OBFR 與有效聯邦基金利率。",
  "CBOE 公開的認沽認購 CSV 停在 2019-10-04。認沽認購比改用 CNN Fear & Greed 公布的原始比率。",
  "ISM 製造業 PMI 沒有可再散佈的免費序列。勞動市場因子改為 FRED 初次申領失業金（ICSA）。",
  "FINRA 保證金頁面有機器人攔截。槓桿因子改用聯儲 Z.1 的經紀商客戶應收融資（BOGZ1FL663067003Q）。",
  "FMP 免費計劃不包含 13F；Finnhub 的基金持倉是付費端點。兩者都不會被呼叫。資金因子使用 Z.1 基金淨買入，以及兩個免費計劃實際提供的內部人數據。",
  "行業廣度優先採用指數成分的上漲占比和站上 200 日均線的占比。週資金淨流併入資金因子。短倉只存研究，不計入分數。",
  "Stooq 對這類伺服器回傳瀏覽器驗證頁，不再作為價格來源。價格來自 Yahoo Finance 圖表。",
  "小型股相對弱勢比較 IWM 與 SPY 近 63 個交易日的相對報酬。價格來自 Yahoo Finance。缺 IWM 或 SPY 時這項不計入綜合分數。",
  "FRED 序列優先使用既有 API 金鑰；金鑰失敗或未設定時改讀免金鑰的 FRED CSV。收益率曲線可改用美國財政部每日曲線，聯邦基金利率可改用紐約聯儲 EFFR，美元可改用 Yahoo Finance DX-Y.NYB，消費者信心可改用密歇根大學調查，CAPE 在 Multpl 失敗時改讀公開的席勒 CAPE CSV。",
  "This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.",
];

export function ageDays(asOf, nowIso) {
  if (!asOf) return Infinity;
  const delta = Date.parse(`${nowIso.slice(0, 10)}T00:00:00Z`) - Date.parse(`${asOf.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(delta)) return Infinity;
  return delta / 86400000;
}

export function applyAge(reading, maxAgeDays, nowIso) {
  if (!reading || reading.status !== "ok") return reading;
  if (ageDays(reading.asOf, nowIso) <= maxAgeDays) return reading;
  return {
    ...reading,
    status: "stale",
    reason: `最後讀數 ${reading.asOf} 已超過 ${maxAgeDays} 日，暫停納入綜合分數。`,
  };
}

function reading(status, extra) {
  return { status, score: null, value: null, asOf: null, source: "", valueLabel: "—", details: {}, reason: "", ...extra };
}

export function currentReadings(latest, nowIso) {
  const factors = latest?.factors || {};
  return FACTOR_META.map((meta) => {
    const stored = factors[meta.id];
    const base = stored
      ? { ...stored, weight: meta.weight }
      : reading("unavailable", {
        weight: meta.weight,
        reason: "這個因子還沒有成功的讀數。",
      });
    return { ...meta, ...applyAge(base, meta.maxAgeDays, nowIso), weight: meta.weight };
  });
}

export function buildChart({ bars = [], tlt = [], vix = [], credit = [], curve = [], fear = [], putCall = [] }) {
  if (!bars.length) return { daily: [], weekly: [], note: "價格歷史尚未寫入。" };
  const dates = bars.map((bar) => bar.date);
  const vixAligned = alignForward(dates, vix);
  const creditAligned = alignForward(dates, credit);
  const curveAligned = alignForward(dates, curve);
  const fearAligned = alignForward(dates, fear);
  const putAligned = alignForward(dates, putCall);
  const tltCloses = alignForward(dates, tlt.map((bar) => [bar.date, bar.close]));
  const closes = bars.map((bar) => bar.close);

  const scored = bars.map((bar, index) => {
    const parts = [];
    if (vixAligned[index] != null) parts.push({ status: "ok", weight: WEIGHTS.vix, score: scoreVix(vixAligned[index]) });
    if (creditAligned[index] != null) parts.push({ status: "ok", weight: WEIGHTS.creditSpread, score: scoreCreditSpread(creditAligned[index]) });
    if (curveAligned[index] != null) parts.push({ status: "ok", weight: WEIGHTS.yieldCurve, score: scoreYieldCurve(curveAligned[index]) });
    if (fearAligned[index] != null) parts.push({ status: "ok", weight: WEIGHTS.fearGreed, score: scoreFearGreed(fearAligned[index]) });
    if (putAligned[index] != null) parts.push({ status: "ok", weight: WEIGHTS.putCall, score: scorePutCall(putAligned[index]) });
    if (index >= 126 && closes[index - 126] > 0) {
      const roc = ((closes[index] - closes[index - 126]) / closes[index - 126]) * 100;
      parts.push({ status: "ok", weight: WEIGHTS.momentum, score: scoreMomentum(roc) });
    }
    if (index >= 61 && tltCloses[index] != null) {
      const equity = [];
      const bonds = [];
      for (let cursor = index - 59; cursor <= index; cursor += 1) {
        if (closes[cursor] > 0 && closes[cursor - 1] > 0 && tltCloses[cursor] > 0 && tltCloses[cursor - 1] > 0) {
          equity.push(Math.log(closes[cursor] / closes[cursor - 1]));
          bonds.push(Math.log(tltCloses[cursor] / tltCloses[cursor - 1]));
        }
      }
      const value = correlation(equity, bonds);
      if (value != null) parts.push({ status: "ok", weight: WEIGHTS.correlation, score: scoreCorrelation(value) });
    }
    const score = composite(parts).score;
    return {
      date: bar.date,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      score,
    };
  });

  const daily = scored.slice(-260);
  const weeklyMap = new Map();
  for (const point of scored.slice(0, -260)) {
    const week = point.date.slice(0, 4) + "-" + Math.floor((Date.parse(`${point.date}T00:00:00Z`) - Date.parse(`${point.date.slice(0, 4)}-01-01T00:00:00Z`)) / (7 * 86400000));
    weeklyMap.set(week, point);
  }
  const weekly = [...weeklyMap.values()].slice(-520);
  return {
    daily,
    weekly,
    note: "近約一年為每個交易日；更早為每週最後一個交易日。歷史線只用當時已有的價格、VIX、利差、收益率曲線和 CNN 序列，所以覆蓋率可以低於頁首的綜合分數。",
  };
}

export function scoreStoredFactor(id, context) {
  if (id === "vix") {
    const point = freshestPoint([context.series.VIXCLS, context.series.VIX_YAHOO, context.series.VIX_CNN]);
    if (!point) return null;
    const source = point === lastPoint(context.series.VIXCLS) ? "FRED VIXCLS" : point === lastPoint(context.series.VIX_YAHOO) ? "Yahoo Finance ^VIX" : "CNN Fear & Greed VIX component";
    return ok(point[1], point[0], source, point[1].toFixed(2), scoreVix(point[1]));
  }
  if (id === "creditSpread") {
    const point = lastPoint(context.series.BAMLH0A0HYM2);
    if (!point) return null;
    return ok(point[1], point[0], context.notes.creditSource || "FRED BAMLH0A0HYM2", `${point[1].toFixed(2)}%`, scoreCreditSpread(point[1]));
  }
  if (id === "yieldCurve") {
    const point = lastPoint(context.series.T10Y2Y);
    if (!point) return null;
    const source = context.notes.curveSource || "FRED T10Y2Y";
    return ok(point[1], point[0], source, `${point[1].toFixed(2)} pp`, scoreYieldCurve(point[1]));
  }
  if (id === "fundingStress") {
    const rows = context.funding || [];
    const row = rows[rows.length - 1];
    if (!row) return null;
    const gap = Math.max(0, row.sofr - row.effr) + Math.max(0, row.obfr - row.effr);
    return ok(gap, row.date, "Massive funding conditions", `${(gap * 100).toFixed(1)} bp`, scoreFundingGap(row.effr, row.sofr, row.obfr), {
      effr: row.effr,
      sofr: row.sofr,
      obfr: row.obfr,
    });
  }
  if (id === "momentum") {
    const primary = context.bars || [];
    const backup = context.spyBackup || [];
    const useBackup = primary.length < 127 && backup.length >= 127;
    const bars = useBackup ? backup : primary;
    if (bars.length < 127) return null;
    const last = bars[bars.length - 1];
    const prev = bars[bars.length - 127];
    const roc = ((last.close - prev.close) / prev.close) * 100;
    return ok(roc, last.date, useBackup ? "market-data" : "Yahoo Finance ^GSPC", `${roc.toFixed(1)}%`, scoreMomentum(roc));
  }
  if (id === "breadth") {
    const plate = latestPlate(context.plate);
    const plateScore = plate ? scorePlateBreadth({
      riseCount: plate.riseCount,
      totalStock: plate.totalStock,
      aboveMa200: plate.aboveMa200,
    }) : null;
    if (plate && plateScore != null) {
      const labels = [];
      if (Number.isFinite(plate.pctRising)) labels.push(`${plate.pctRising.toFixed(0)}% rising`);
      if (Number.isFinite(plate.pctAboveMa200)) labels.push(`${plate.pctAboveMa200.toFixed(0)}% above MA200`);
      return ok(
        plate.pctRising ?? plate.pctAboveMa200,
        plate.asOf || plate.date,
        "market-data",
        labels.join(", ") || plateScore.toFixed(0),
        plateScore,
        {
          pctRising: plate.pctRising ?? null,
          pctAboveMa200: plate.pctAboveMa200 ?? null,
          totalStock: plate.totalStock,
          riseCount: plate.riseCount,
          aboveMa200: plate.aboveMa200,
        },
      );
    }
    const breadth = context.breadth;
    if (!breadth || !Number.isFinite(breadth.percentUp)) return null;
    return ok(breadth.percentUp, breadth.asOf, "Yahoo Finance sector ETFs", `${breadth.percentUp.toFixed(0)}%`, scoreBreadth(breadth.percentUp), {
      up: breadth.up,
      counted: breadth.counted,
    });
  }
  if (id === "initialClaims") {
    const points = context.series.ICSA || [];
    const latest = lastPoint(points);
    const med = trailingMedian(points, 53);
    const score = scoreClaimsRatio(latest?.[1], med);
    if (!latest || score == null) return null;
    return ok(latest[1], latest[0], context.notes.claimsSource || "FRED ICSA", Math.round(latest[1]).toLocaleString("en-US"), score, { median: med });
  }
  if (id === "fearGreed") {
    const fear = context.cnn;
    if (!fear || !Number.isFinite(fear.fearGreed)) return null;
    return ok(fear.fearGreed, fear.asOf, "CNN Fear & Greed", `${fear.fearGreed.toFixed(0)} ${fear.rating || ""}`.trim(), scoreFearGreed(fear.fearGreed));
  }
  if (id === "putCall") {
    const fear = context.cnn;
    if (!fear || !Number.isFinite(fear.putCall)) return null;
    return ok(fear.putCall, fear.putCallAsOf, "CNN Fear & Greed put/call component", fear.putCall.toFixed(2), scorePutCall(fear.putCall));
  }
  if (id === "cape") {
    const cape = context.cape;
    if (!cape || !Number.isFinite(cape.value)) return null;
    return ok(cape.value, cape.asOf, cape.source || "Multpl Shiller PE", cape.value.toFixed(2), scoreCape(cape.value));
  }
  if (id === "consumerSentiment") {
    const point = lastPoint(context.series.UMCSENT);
    if (!point) return null;
    return ok(point[1], point[0], context.notes.consumerSource || "FRED UMCSENT", point[1].toFixed(1), scoreConsumerSentiment(point[1]));
  }
  if (id === "financialStress") {
    const point = lastPoint(context.series.STLFSI4);
    if (!point) return null;
    return ok(point[1], point[0], context.notes.stressSource || "FRED STLFSI4", point[1].toFixed(2), scoreFinancialStress(point[1]));
  }
  if (id === "correlation") {
    const bars = context.bars || [];
    const tlt = context.tlt || [];
    if (bars.length < 61 || tlt.length < 61) return null;
    const dates = bars.map((bar) => bar.date);
    const bond = alignForward(dates, tlt.map((bar) => [bar.date, bar.close]));
    const equity = bars.map((bar) => bar.close);
    const xs = [];
    const ys = [];
    for (let i = equity.length - 60; i < equity.length; i += 1) {
      if (equity[i] > 0 && equity[i - 1] > 0 && bond[i] > 0 && bond[i - 1] > 0) {
        xs.push(Math.log(equity[i] / equity[i - 1]));
        ys.push(Math.log(bond[i] / bond[i - 1]));
      }
    }
    const value = correlation(xs, ys);
    if (value == null) return null;
    return ok(value, bars[bars.length - 1].date, "Yahoo Finance ^GSPC and TLT", value.toFixed(2), scoreCorrelation(value));
  }
  if (id === "social") return context.socialReading || null;
  if (id === "fundFlows") return context.flowReading || null;
  if (id === "searchTrends") return context.trendsReading || null;
  if (id === "fedFunds") {
    const points = context.series.DFF || [];
    const change = changeOverDays(points, 182);
    const latest = lastPoint(points);
    if (change == null || !latest) return null;
    return ok(change, latest[0], context.notes.fedSource || "FRED DFF", `${change >= 0 ? "+" : ""}${change.toFixed(2)} pp`, scoreFedChange(change), { level: latest[1] });
  }
  if (id === "dollar") {
    const points = context.series.DTWEXBGS || [];
    const pct = percentChangeOverDays(points, 92);
    const latest = lastPoint(points);
    if (pct == null || !latest) return null;
    return ok(pct, latest[0], context.notes.dollarSource || "FRED DTWEXBGS", `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`, scoreDollarChange(pct), { level: latest[1] });
  }
  if (id === "smallCapWeakness") {
    const relative = alignedRatioReturn(context.iwm || [], context.spy || [], 63);
    if (!relative) return null;
    return ok(
      relative.percent,
      relative.asOf,
      "Yahoo Finance IWM and SPY",
      `${relative.percent >= 0 ? "+" : ""}${relative.percent.toFixed(1)}%`,
      scoreSmallCapWeakness(relative.percent),
      { ratio: relative.ratio },
    );
  }
  return null;
}

function latestPlate(plate) {
  if (!plate) return null;
  if (Number.isFinite(plate.totalStock) && (Number.isFinite(plate.riseCount) || Number.isFinite(plate.aboveMa200))) return plate;
  const last = plate.history?.at?.(-1) || null;
  return last;
}

function ok(value, asOf, source, valueLabel, score, details = {}) {
  return {
    status: "ok",
    value,
    asOf,
    source,
    valueLabel,
    score,
    details,
    reason: "",
  };
}

function includeComponent(score, asOf, nowIso, maxAgeDays) {
  if (!Number.isFinite(score)) return false;
  if (!nowIso) return true;
  if (!asOf) return false;
  return ageDays(asOf, nowIso) <= maxAgeDays;
}

export function socialReading(social, nowIso = null) {
  if (!social) return null;
  const parts = [];
  const consider = (name, score, asOf) => {
    if (!includeComponent(score, asOf, nowIso, 3)) return;
    parts.push({ name, score, asOf });
  };
  consider("StockTwits", social.stocktwitsScore, social.stocktwitsAsOf);
  consider("Reddit", social.redditScore, social.redditAsOf);
  consider("Finnhub headlines", social.newsScore, social.newsAsOf);
  const score = averageScores(parts.map((part) => part.score));
  if (score == null) return null;
  const asOf = parts.map((part) => part.asOf).filter(Boolean).sort().at(-1) || null;
  return ok(score, asOf, parts.map((part) => part.name).join(" + "), `${Math.round(score)} 熊市占比`, score, { parts });
}

export function flowReading(flows, series, nowIso = null) {
  const parts = [];
  const consider = (name, score, asOf, maxAgeDays, group) => {
    if (!includeComponent(score, asOf, nowIso, maxAgeDays)) return;
    parts.push({ name, score, asOf, group });
  };
  const mutualPoints = series?.BOGZ1FA653064100Q;
  const etfPoints = series?.BOGZ1FU533064105Q;
  const marginPoints = series?.BOGZ1FL663067003Q;
  const marginYoy = yoyPercent(marginPoints);
  consider("FRED mutual-fund equity flows", flowStress(mutualPoints), lastPoint(mutualPoints)?.[0], 200, "fund");
  consider("FRED ETF equity flows", flowStress(etfPoints), lastPoint(etfPoints)?.[0], 200, "fund");
  const capitalPoints = series?.CAPITAL_FLOW;
  consider("market-data", flowStress(capitalPoints), lastPoint(capitalPoints)?.[0], 21, "fund");
  consider("FMP insider trades", flows?.insiderScore, flows?.insiderAsOf, 14, "position");
  consider("Finnhub insider MSPR", flows?.finnhubScore, flows?.finnhubAsOf, 45, "position");
  consider("FRED margin-loan growth", marginYoy == null ? null : scoreMarginGrowth(marginYoy), lastPoint(marginPoints)?.[0], 200, "position");
  const fundScores = parts.filter((part) => part.group === "fund").map((part) => part.score);
  const positionScores = parts.filter((part) => part.group === "position").map((part) => part.score);
  const scores = [];
  if (fundScores.length) scores.push(fundScores.reduce((sum, score) => sum + score, 0) / fundScores.length);
  if (positionScores.length) scores.push(positionScores.reduce((sum, score) => sum + score, 0) / positionScores.length);
  const score = averageScores(scores);
  if (score == null) return null;
  const asOf = parts.map((part) => part.asOf).filter(Boolean).sort().at(-1) || null;
  return ok(score, asOf, parts.map((part) => part.name).join("; "), `${Math.round(score)}`, score, {
    parts,
    marginPercentile: historicalPercentile(marginPoints),
    marginYoy,
    marginSource: "FRED BOGZ1FL663067003Q",
  });
}

export function trendsReading(trends) {
  if (!trends?.queries?.length) return null;
  const ratios = [];
  for (const query of trends.queries) {
    const values = (query.values || []).filter(Number.isFinite);
    if (values.length < 8) continue;
    const latest = values[values.length - 1];
    const ordered = [...values].sort((a, b) => a - b);
    const median = ordered[Math.floor(ordered.length / 2)];
    if (median > 0) ratios.push(latest / median);
  }
  if (!ratios.length) return null;
  const ratio = ratios.reduce((sum, value) => sum + value, 0) / ratios.length;
  const score = Math.max(0, Math.min(100, (ratio - 1) * 100));
  return ok(ratio, trends.asOf, "SerpAPI Google Trends", `${ratio.toFixed(2)}× 中位數`, score, {
    queries: trends.queries.map((query) => query.query),
  });
}

export function deriveLatest(stored, nowIso) {
  const series = stored.series || {};
  const context = {
    ...stored,
    series,
    socialReading: socialReading(stored.social, nowIso),
    flowReading: flowReading(stored.flows, series, nowIso),
    trendsReading: trendsReading(stored.trends),
  };
  const factors = {};
  for (const meta of FACTOR_META) {
    const scored = scoreStoredFactor(meta.id, context);
    if (scored) factors[meta.id] = scored;
  }
  return { factors, social: stored.social || {}, flows: stored.flows || {}, derivedAt: nowIso };
}

export function assembleSnapshot({ latest, chart, meta, env, nowIso }) {
  const readings = currentReadings(latest, nowIso);
  const summary = composite(readings);
  const providers = providerStatus(meta, env, nowIso);
  return {
    version: 1,
    generatedAt: nowIso,
    pending: false,
    composite: {
      score: summary.score,
      label: summary.label,
      coverage: summary.coverage,
      labelZh: { normal: "正常", warning: "警示", crisis: "危機", unavailable: "資料不足" }[summary.label],
    },
    factors: readings.map(publicFactor),
    chart: chart || { daily: [], weekly: [], note: "價格歷史尚未寫入。" },
    providers,
    notes: NOTES,
    attribution: attributionFromReadings(readings),
  };
}

export function emptySnapshot(nowIso = null) {
  return assembleSnapshot({
    latest: { factors: {} },
    chart: { daily: [], weekly: [], note: "排程尚未寫入價格。" },
    meta: { tasks: {}, notes: {} },
    env: {},
    nowIso: nowIso || new Date().toISOString(),
  });
}

function publicFactor(factor) {
  return {
    id: factor.id,
    name: factor.name,
    nameEN: factor.nameEN,
    group: factor.group,
    weight: factor.weight,
    unit: factor.unit,
    formula: factor.formula,
    why: factor.why,
    citation: factor.citation,
    sourceUrl: factor.sourceUrl,
    thresholds: factor.thresholds,
    status: factor.status,
    score: Number.isFinite(factor.score) ? Math.round(factor.score) : null,
    value: factor.value ?? null,
    valueLabel: factor.valueLabel || "—",
    asOf: factor.asOf || null,
    source: factor.source || "",
    reason: factor.reason || "",
    details: factor.details || {},
  };
}

export function providerStatus(meta, env = {}, nowIso) {
  const specs = [
    ["yahoo", "Yahoo Finance", null],
    ["cnn", "CNN Fear & Greed", null],
    ["stocktwits", "StockTwits", null],
    ["reddit", "Reddit", null],
    ["fred", "FRED", "FRED_API_KEY"],
    ["polygon", "Massive (Polygon)", "POLYGON_API_KEY"],
    ["fmp", "Financial Modeling Prep", "FMP_API_KEY"],
    ["finnhub", "Finnhub", "FINNHUB_API_KEY"],
    ["serpapi", "SerpAPI Google Trends", "SERPAPI_API_KEY"],
    ["shiller", "Multpl Shiller CAPE", null],
    ["treasury", "US Treasury yield curve", null],
    ["nyfed", "NY Fed EFFR", null],
    ["umich", "University of Michigan SCA", null],
  ];
  return specs.map(([id, name, secret]) => {
    const task = matchingTask(meta, id);
    return {
      id,
      name,
      configured: secret ? Boolean(env[secret]) : true,
      secret: secret || null,
      status: task?.lastError && !task?.lastSuccess ? "error" : task?.lastSuccess ? "ok" : "waiting",
      lastSuccess: task?.lastSuccess || null,
      lastError: task?.lastError || meta?.notes?.[id] || null,
      checkedAt: nowIso,
    };
  });
}

function matchingTask(meta, id) {
  const tasks = meta?.tasks || {};
  const names = Object.keys(tasks).filter((name) => name === id || name.startsWith(`${id}-`) || name.startsWith(`${id}:`));
  if (!names.length) return null;
  return names.map((name) => tasks[name]).sort((a, b) => String(b.lastSuccess || "").localeCompare(String(a.lastSuccess || "")))[0];
}

export async function loadStored(db) {
  const ids = [
    "bars:GSPC",
    "bars:TLT",
    "bars:IWM",
    "bars:SPY",
    "series:VIXCLS",
    "series:VIX_YAHOO",
    "series:VIX_CNN",
    "series:BAMLH0A0HYM2",
    "series:T10Y2Y",
    "series:DFF",
    "series:UMCSENT",
    "series:ICSA",
    "series:STLFSI4",
    "series:DTWEXBGS",
    "series:BOGZ1FL663067003Q",
    "series:BOGZ1FA653064100Q",
    "series:BOGZ1FU533064105Q",
    "funding",
    "cnn",
    "cape",
    "breadth",
    "plate",
    "bars:SPY_MD",
    "bars:VIXY_MD",
    "series:CAPITAL_FLOW",
    "social",
    "flows",
    "trends",
    "sources",
    "chart",
  ];
  const docs = await readDocs(db, ids);
  const series = {};
  for (const [id, value] of Object.entries(docs)) {
    if (id.startsWith("series:")) series[id.slice(7)] = value || [];
  }
  return {
    bars: docs["bars:GSPC"] || [],
    iwm: docs["bars:IWM"] || [],
    spy: docs["bars:SPY"] || [],
    spyBackup: docs["bars:SPY_MD"] || [],
    vixyBackup: docs["bars:VIXY_MD"] || [],
    tlt: docs["bars:TLT"] || [],
    series,
    funding: docs.funding || [],
    cnn: docs.cnn,
    cape: docs.cape,
    breadth: docs.breadth,
    plate: docs.plate,
    social: docs.social,
    flows: docs.flows,
    trends: docs.trends,
    notes: docs.sources || {},
    chart: docs.chart,
  };
}

export function chartInputs(stored) {
  const vix = mergeSeries([stored.series.VIXCLS, stored.series.VIX_YAHOO, stored.series.VIX_CNN]);
  const bars = stored.bars?.length ? stored.bars : (stored.spyBackup || []);
  return {
    bars,
    tlt: stored.tlt,
    vix,
    credit: stored.series.BAMLH0A0HYM2 || [],
    curve: stored.series.T10Y2Y || [],
    fear: stored.cnn?.history?.fear || [],
    putCall: stored.cnn?.history?.putCall || [],
  };
}

export async function publishSnapshot(env, nowIso) {
  const latest = await readLatest(env.DB);
  const chart = (await readDoc(env.DB, "chart")) || { daily: [], weekly: [], note: "價格歷史尚未寫入。" };
  const meta = await readMeta(env.DB);
  const snapshot = assembleSnapshot({ latest, chart, meta, env, nowIso });
  const body = JSON.stringify(snapshot);
  await env.SNAPSHOT.put("snapshot", body);
  await env.SNAPSHOT.put("snapshot-meta", JSON.stringify({
    generatedAt: snapshot.generatedAt,
    score: snapshot.composite.score,
    pending: false,
  }));
  return snapshot;
}

