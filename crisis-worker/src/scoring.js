// Weights sum to 1. Missing factors are left out and the rest are renormalized.
// A missing factor is not scored as zero: zero would make every outage look calm.

// Production weights: the 2026-12-06 forward-drawdown fit, each multiplied by
// 0.95, plus smallCapWeakness at 0.05. Sum is 1.
// capitalFlow and shortInterest stay out of this map: capital flow is a
// fundFlows input, and short interest is research-only.
export const FITTED_WEIGHTS_2026_12_06 = {
  vix: 0.1567,
  creditSpread: 0.0676,
  yieldCurve: 0.0707,
  fundingStress: 0.0637,
  momentum: 0.0449,
  breadth: 0.0507,
  initialClaims: 0.0534,
  fearGreed: 0.0399,
  putCall: 0.0319,
  cape: 0.0399,
  consumerSentiment: 0.0752,
  financialStress: 0.0258,
  correlation: 0.0239,
  social: 0.0239,
  fundFlows: 0.053,
  searchTrends: 0.0239,
  fedFunds: 0.0904,
  dollar: 0.0645,
};

export const WEIGHTS = {
  vix: 0.148865,
  creditSpread: 0.06422,
  yieldCurve: 0.067165,
  fundingStress: 0.060515,
  momentum: 0.042655,
  breadth: 0.048165,
  initialClaims: 0.05073,
  fearGreed: 0.037905,
  putCall: 0.030305,
  cape: 0.037905,
  consumerSentiment: 0.07144,
  financialStress: 0.02451,
  correlation: 0.022705,
  social: 0.022705,
  fundFlows: 0.05035,
  searchTrends: 0.022705,
  fedFunds: 0.08588,
  dollar: 0.061275,
  smallCapWeakness: 0.05,
};

export function clampScore(value) {
  if (!Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, value));
}

export function average(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function stdev(values) {
  if (values.length < 2) return null;
  const mean = average(values);
  const variance = average(values.map((value) => (value - mean) ** 2));
  return Math.sqrt(variance);
}

export function scoreVix(vix) {
  return clampScore(((vix - 15) / 35) * 100);
}

export function scoreCreditSpread(spread) {
  return clampScore(((spread - 3) / 7) * 100);
}

export function scoreYieldCurve(spread) {
  return clampScore(Math.max(0, -spread) * 50);
}

export function scoreFundingGap(effr, sofr, obfr) {
  if (![effr, sofr, obfr].every(Number.isFinite)) return null;
  const gap = Math.max(0, sofr - effr) + Math.max(0, obfr - effr);
  return clampScore((gap / 0.5) * 100);
}

export function scoreMomentum(rocPercent) {
  return clampScore(Math.max(0, -rocPercent) * 2);
}

export function scoreBreadth(percentUp) {
  return clampScore((50 - percentUp) * 2);
}

// Constituent breadth. Percent rising uses the same anchor as sector breadth.
// Percent above the 200-day average is stricter: 60% is calm, 20% is the top of the scale.
export function scoreAboveMa200(percentAbove) {
  return clampScore((60 - percentAbove) * 2.5);
}

export function scorePlateBreadth({ riseCount, totalStock, aboveMa200 } = {}) {
  if (!Number.isFinite(totalStock) || totalStock <= 0) return null;
  const parts = [];
  if (Number.isFinite(riseCount)) parts.push(scoreBreadth((riseCount / totalStock) * 100));
  if (Number.isFinite(aboveMa200)) parts.push(scoreAboveMa200((aboveMa200 / totalStock) * 100));
  if (!parts.length) return null;
  return parts.reduce((sum, value) => sum + value, 0) / parts.length;
}

// Positive z means the latest flow is below its recent mean (outflow => stress).
export function capitalFlowZ(latest, history) {
  const values = (history || []).filter(Number.isFinite);
  if (!Number.isFinite(latest) || values.length < 7) return null;
  const mean = average(values);
  const variance = average(values.map((value) => (value - mean) ** 2));
  if (!variance) return null;
  return (mean - latest) / Math.sqrt(variance);
}

export function scoreCapitalFlowZ(z) {
  if (!Number.isFinite(z)) return null;
  return clampScore((z / 2) * 100);
}

export function scoreFearGreed(greedScore) {
  return clampScore(100 - greedScore);
}

export function scorePutCall(ratio) {
  return clampScore(((ratio - 0.7) / 1.3) * 100);
}

export function scoreCape(cape) {
  return clampScore(((cape - 20) / 25) * 100);
}

export function scoreConsumerSentiment(index) {
  return clampScore((85 - index) * 2);
}

export function scoreFinancialStress(index) {
  return clampScore((Math.max(0, index) / 2) * 100);
}

export function scoreCorrelation(correlation) {
  return clampScore(((correlation - 0.3) / 0.6) * 100);
}

export function scoreFedChange(change) {
  return clampScore(Math.abs(change) * 20);
}

export function scoreDollarChange(percent) {
  return clampScore((Math.max(0, percent) / 8) * 100);
}

// IWM/SPY 63-trading-day percent change. Small caps lagging 10% scores 100.
export function scoreSmallCapWeakness(relativePercent) {
  return clampScore(Math.max(0, -relativePercent) * 10);
}

export function alignedRatioReturn(leftBars, rightBars, sessions) {
  const right = new Map();
  for (const bar of rightBars || []) {
    if (bar?.date && Number.isFinite(bar.close) && bar.close > 0) right.set(bar.date, bar.close);
  }
  const aligned = [];
  for (const bar of leftBars || []) {
    const other = right.get(bar?.date);
    if (!bar?.date || !Number.isFinite(bar.close) || bar.close <= 0 || !other) continue;
    aligned.push({ date: bar.date, ratio: bar.close / other });
  }
  if (aligned.length < sessions + 1) return null;
  const latest = aligned[aligned.length - 1];
  const base = aligned[aligned.length - 1 - sessions];
  if (!base.ratio) return null;
  return {
    percent: ((latest.ratio / base.ratio) - 1) * 100,
    asOf: latest.date,
    ratio: latest.ratio,
  };
}

export function scoreMarginPercentile(percentile) {
  return clampScore(percentile);
}

export function scoreMarginGrowth(yoyPercentValue) {
  return clampScore((Math.max(0, yoyPercentValue) / 40) * 100);
}

export function scoreClaimsRatio(latest, trailingMedian) {
  if (!Number.isFinite(latest) || !Number.isFinite(trailingMedian) || trailingMedian <= 0) return null;
  return clampScore((latest / trailingMedian - 1) * 200);
}

export function historicalPercentile(points) {
  if (!points || points.length < 8) return null;
  const window = points.slice(-80);
  const latest = window[window.length - 1][1];
  if (!Number.isFinite(latest)) return null;
  const rank = window.filter((point) => point[1] <= latest).length / window.length;
  return rank * 100;
}

export function yoyPercent(points) {
  if (!points || points.length < 5) return null;
  const [date, latest] = points[points.length - 1];
  const target = shiftIsoDate(date, -365);
  let base = null;
  for (const point of points) {
    if (point[0] <= target) base = point[1];
    else break;
  }
  if (!Number.isFinite(base) || base === 0) return null;
  return ((latest - base) / Math.abs(base)) * 100;
}

export function flowStress(points) {
  if (!points || points.length < 8) return null;
  const latest = points[points.length - 1][1];
  const history = points.slice(-21, -1).map((point) => point[1]);
  return scoreCapitalFlowZ(capitalFlowZ(latest, history));
}

export function changeOverDays(points, days) {
  if (!points?.length) return null;
  const [date, latest] = points[points.length - 1];
  const target = shiftIsoDate(date, -days);
  let base = null;
  for (const point of points) {
    if (point[0] <= target) base = point[1];
    else break;
  }
  if (!Number.isFinite(base) || !Number.isFinite(latest)) return null;
  return latest - base;
}

export function percentChangeOverDays(points, days) {
  if (!points?.length) return null;
  const [date, latest] = points[points.length - 1];
  const target = shiftIsoDate(date, -days);
  let base = null;
  for (const point of points) {
    if (point[0] <= target) base = point[1];
    else break;
  }
  if (!Number.isFinite(base) || base === 0 || !Number.isFinite(latest)) return null;
  return ((latest - base) / Math.abs(base)) * 100;
}

export function trailingMedian(points, count) {
  if (!points || points.length < count) return null;
  const slice = points.slice(-count, -1).map((point) => point[1]).filter(Number.isFinite);
  return median(slice);
}

export function shiftIsoDate(isoDate, days) {
  const time = Date.parse(`${isoDate}T00:00:00Z`);
  if (!Number.isFinite(time)) return isoDate;
  return new Date(time + days * 86400000).toISOString().slice(0, 10);
}

export function lastPoint(points) {
  if (!points?.length) return null;
  const point = points[points.length - 1];
  if (!point || !Number.isFinite(point[1])) return null;
  return point;
}

export function chooseLongest(candidates) {
  const usable = candidates.filter((series) => series?.length);
  usable.sort((a, b) => b.length - a.length || (a[a.length - 1][0] < b[b.length - 1][0] ? 1 : -1));
  return usable[0] || [];
}

// Earlier candidates win on a shared date. Later dates from a shorter
// fallback stay in the series, so a fresh Yahoo VIX print is not dropped
// just because FRED has a longer history.
export function mergeSeries(candidates) {
  const map = new Map();
  for (const series of [...candidates].reverse()) {
    for (const point of series || []) {
      if (point?.[0] && Number.isFinite(point[1])) map.set(point[0], point);
    }
  }
  return [...map.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

export function freshestPoint(candidates) {
  let best = null;
  for (const series of candidates) {
    const point = lastPoint(series);
    if (!point) continue;
    if (!best || point[0] > best[0]) best = point;
  }
  return best;
}

export function alignForward(dates, points) {
  const aligned = new Array(dates.length).fill(null);
  let index = 0;
  let last = null;
  for (let i = 0; i < dates.length; i += 1) {
    while (index < points.length && points[index][0] <= dates[i]) {
      last = points[index][1];
      index += 1;
    }
    aligned[i] = last;
  }
  return aligned;
}

export function correlation(xs, ys) {
  if (!xs || xs.length !== ys?.length || xs.length < 20) return null;
  const meanX = average(xs);
  const meanY = average(ys);
  let numerator = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < xs.length; i += 1) {
    const a = xs[i] - meanX;
    const b = ys[i] - meanY;
    numerator += a * b;
    dx += a * a;
    dy += b * b;
  }
  if (dx === 0 || dy === 0) return null;
  return numerator / Math.sqrt(dx * dy);
}

export function logReturns(closes) {
  const out = [];
  for (let i = 1; i < closes.length; i += 1) {
    if (closes[i] > 0 && closes[i - 1] > 0) out.push(Math.log(closes[i] / closes[i - 1]));
    else out.push(null);
  }
  return out;
}

// contribution = score * weight for factors that are actually in the composite.
// share = contribution / sum(|contribution|). This does not replace composite().
export function attributionFromReadings(readings) {
  const rows = [];
  for (const reading of readings || []) {
    if (!reading || reading.status !== "ok" || !reading.id) continue;
    if (!Number.isFinite(reading.score) || !Number.isFinite(reading.weight)) continue;
    rows.push({
      id: reading.id,
      score: reading.score,
      weight: reading.weight,
      contribution: reading.score * reading.weight,
    });
  }
  const absSum = rows.reduce((sum, row) => sum + Math.abs(row.contribution), 0);
  return rows.map((row) => ({
    ...row,
    share: absSum ? row.contribution / absSum : 0,
  }));
}

export function composite(readings) {
  let weighted = 0;
  let weight = 0;
  for (const reading of readings) {
    if (!reading || reading.status !== "ok" || !Number.isFinite(reading.score) || !Number.isFinite(reading.weight)) continue;
    weighted += reading.score * reading.weight;
    weight += reading.weight;
  }
  if (weight <= 0) {
    return { score: null, coverage: 0, label: "unavailable" };
  }
  const score = Math.round(weighted / weight);
  return { score, coverage: Math.round(weight * 1000) / 1000, label: scoreLabel(score) };
}

export function scoreLabel(score) {
  if (!Number.isFinite(score)) return "unavailable";
  if (score < 30) return "normal";
  if (score < 60) return "warning";
  return "crisis";
}

export const FACTOR_META = [
  {
    id: "vix",
    weight: WEIGHTS.vix,
    group: "market",
    maxAgeDays: 10,
    name: "VIX 波動率",
    nameEN: "VIX",
    unit: "index",
    formula: "危機分數 = (VIX − 15) / 35 × 100，限制在 0–100。15 約為平靜，50 為滿分。",
    why: "VIX 是市場對標普 500 近月波動的價格。它上升通常與避險和流動性需求同時出現。",
    citation: "Whaley, R. E. (2000). The Investor Fear Gauge. Journal of Portfolio Management.",
    sourceUrl: "https://fred.stlouisfed.org/series/VIXCLS",
    thresholds: "正常 < 20；警示 20–30；緊張 > 30。分數 30 約對應 VIX 25.5。",
  },
  {
    id: "creditSpread",
    weight: WEIGHTS.creditSpread,
    group: "credit",
    maxAgeDays: 10,
    name: "高收益債 OAS",
    nameEN: "US high-yield OAS",
    unit: "percent",
    formula: "危機分數 = (OAS − 3) / 7 × 100。3% 約為平靜，10% 為滿分。",
    why: "高收益債與國債的期權調整利差量度信用壓力和對違約的補償，是實體活動的領先指標。",
    citation: "Gilchrist, S., & Zakrajšek, E. (2012). Credit Spreads and Business Cycle Fluctuations. American Economic Review.",
    sourceUrl: "https://fred.stlouisfed.org/series/BAMLH0A0HYM2",
    thresholds: "正常 < 4%；警示 4–6%；緊張 > 6%。",
  },
  {
    id: "yieldCurve",
    weight: WEIGHTS.yieldCurve,
    group: "rates",
    maxAgeDays: 10,
    name: "收益率曲線 10Y−2Y",
    nameEN: "10-year minus 2-year yield",
    unit: "percent",
    formula: "危機分數 = max(0, −利差) × 50。正斜率得 0 分；倒掛 2 個百分點得 100 分。",
    why: "十年期減兩年期國債收益率自 1950 年代以來領先美國衰退。倒掛代表市場預期增長和通膨放緩。",
    citation: "Estrella, A., & Mishkin, F. S. (1998). Predicting U.S. Recessions. Review of Economics and Statistics.",
    sourceUrl: "https://fred.stlouisfed.org/series/T10Y2Y",
    thresholds: "正常 > 0.5%；警示 0–0.5%；倒掛 < 0。",
  },
  {
    id: "fundingStress",
    weight: WEIGHTS.fundingStress,
    group: "credit",
    maxAgeDays: 10,
    name: "隔夜融資壓力",
    nameEN: "Overnight funding stress",
    unit: "percentage points",
    formula: "缺口 = max(0, SOFR − EFFR) + max(0, OBFR − EFFR)。危機分數 = 缺口 / 0.50 × 100。",
    why: "TED 利差（LIBOR 減國庫券）在 2022 年隨 LIBOR 停刊而終止。SOFR 與隔夜銀行融資利率相對有效聯邦基金利率的偏離，是同一類融資壓力的現行公開替代。",
    citation: "Brunnermeier, M. K. (2009). Deciphering the Liquidity and Credit Crunch 2007–2008. Journal of Economic Perspectives. TEDRATE on FRED stops in 2022.",
    sourceUrl: "https://massive.com/docs/rest/economy/funding-conditions",
    thresholds: "平靜時缺口接近 0。合計偏離 0.25 個百分點為警示，0.50 為滿分。",
  },
  {
    id: "momentum",
    weight: WEIGHTS.momentum,
    group: "market",
    maxAgeDays: 10,
    name: "六個月動能",
    nameEN: "Six-month S&P 500 return",
    unit: "percent",
    formula: "危機分數 = max(0, −六個月報酬%) × 2。跌 50% 得 100 分。上漲得 0 分。",
    why: "中期價格動能描述趨勢是否已經轉弱。它不是領先宏觀指標，但會在危機進行中把指數拉高。",
    citation: "Jegadeesh, N., & Titman, S. (1993). Returns to Buying Winners and Selling Losers. Journal of Finance.",
    sourceUrl: "https://finance.yahoo.com/quote/%5EGSPC/",
    thresholds: "六個月報酬 > 0 為正常；−10% 附近為警示；−20% 或更深為緊張。",
  },
  {
    id: "breadth",
    weight: WEIGHTS.breadth,
    group: "market",
    maxAgeDays: 10,
    name: "行業廣度",
    nameEN: "Sector breadth",
    unit: "percent",
    formula: "優先使用指數成分。上漲占比 = 上漲家數 / 成分股數 × 100，分數 = (50 − 占比) × 2。站上 200 日均線占比 = 該家數 / 成分股數 × 100，分數 = (60 − 占比) × 2.5。兩項都有時取平均。沒有成分讀數時，改用 11 個行業 ETF 的上漲占比，分數 = (50 − 占比) × 2。",
    why: "指數可以被少數大市值股票抬高。成分股裡上漲的比例，以及站上 200 日均線的比例，比指數本身的一日漲跌更接近廣度。沒有這組讀數時才退回行業 ETF。這不是紐約證交所漲跌家數線。",
    citation: "Zweig, M. (1990). Winning on Wall Street. 此處用 11 個行業 ETF 的一日漲跌，而不是個股漲跌家數。",
    sourceUrl: "https://finance.yahoo.com/quote/XLF/",
    thresholds: "上漲行業 ≥ 50% 為正常；30–50% 為警示；< 30% 為緊張。",
  },
  {
    id: "initialClaims",
    weight: WEIGHTS.initialClaims,
    group: "macro",
    maxAgeDays: 30,
    name: "初次申領失業金",
    nameEN: "Initial jobless claims",
    unit: "persons",
    formula: "危機分數 = (最新值 / 近一年中位數 − 1) × 200。高於中位數 50% 得 100 分。",
    why: "每週初次申領是公開、高頻的勞動市場轉折。ISM 製造業 PMI 沒有可再散佈的免費序列，因此用這項官方數據代替原來的模擬 PMI。",
    citation: "U.S. Employment and Training Administration, Initial Claims (ICSA), via FRED.",
    sourceUrl: "https://fred.stlouisfed.org/series/ICSA",
    thresholds: "接近自身一年中位數為正常；高出約 20% 為警示；高出 40% 以上為緊張。",
  },
  {
    id: "fearGreed",
    weight: WEIGHTS.fearGreed,
    group: "sentiment",
    maxAgeDays: 7,
    name: "CNN 恐懼與貪婪",
    nameEN: "CNN Fear & Greed",
    unit: "0 fear – 100 greed",
    formula: "危機分數 = 100 − CNN 指數。恐懼提高危機分數。這是同步壓力，不是反向買賣信號。",
    why: "CNN 把波動、廣度、避險需求、認沽認購和垃圾債需求合成一個每日情緒讀數。頁面把它當作情緒，不把它拆開重複計入已經獨立計算的 VIX 或信用利差。",
    citation: "CNN Business Fear & Greed Index.",
    sourceUrl: "https://edition.cnn.com/markets/fear-and-greed",
    thresholds: "CNN 標示 greed 時危機分數較低；fear 約為 60 分以上；extreme fear 接近 75–100。",
  },
  {
    id: "putCall",
    weight: WEIGHTS.putCall,
    group: "sentiment",
    maxAgeDays: 7,
    name: "認沽認購比",
    nameEN: "Put/call ratio",
    unit: "ratio",
    formula: "危機分數 = (比率 − 0.7) / 1.3 × 100。0.7 得 0 分，2.0 得 100 分。",
    why: "認沽相對認購上升代表保護性需求。CBOE 舊的批量 CSV 在 2019-10-04 之後沒有再更新，所以採用 CNN 指數裡公開的原始比率，並單獨標示來源。",
    citation: "McMillan, L. G. (2004). Options as a Strategic Investment. 數據取自 CNN Fear & Greed 的 put/call 分量。",
    sourceUrl: "https://edition.cnn.com/markets/fear-and-greed",
    thresholds: "比率 < 0.8 為正常；0.8–1.2 為警示；> 1.2 為緊張。",
  },
  {
    id: "cape",
    weight: WEIGHTS.cape,
    group: "valuation",
    maxAgeDays: 45,
    name: "席勒 CAPE",
    nameEN: "Shiller CAPE",
    unit: "ratio",
    formula: "危機分數 = (CAPE − 20) / 25 × 100。20 得 0 分，45 得 100 分。",
    why: "週期調整市盈率描述估值是否離開長期盈利。它對十年報酬比對下個月的危機更有信息，所以權重低於 VIX 和信用利差。取不到真實 CAPE 時寧願留空，不用價格除以常數假裝估值。",
    citation: "Shiller, R. J. (2000). Irrational Exuberance. Princeton University Press.",
    sourceUrl: "https://www.multpl.com/shiller-pe",
    thresholds: "CAPE < 25 為正常；25–35 為偏高；> 35 為極高。",
  },
  {
    id: "consumerSentiment",
    weight: WEIGHTS.consumerSentiment,
    group: "macro",
    maxAgeDays: 60,
    name: "密歇根消費者信心",
    nameEN: "Michigan consumer sentiment",
    unit: "index",
    formula: "危機分數 = (85 − 指數) × 2。85 得 0 分，35 得 100 分。",
    why: "消費者信心領先家庭支出。急跌通常和就業、收入預期變差一起出現。",
    citation: "Carroll, C. D., Fuhrer, J. C., & Wilcox, D. W. (1994). Does Consumer Sentiment Forecast Household Spending? American Economic Review.",
    sourceUrl: "https://fred.stlouisfed.org/series/UMCSENT",
    thresholds: "指數 > 85 為正常；70–85 為警示；< 70 為緊張。",
  },
  {
    id: "financialStress",
    weight: WEIGHTS.financialStress,
    group: "credit",
    maxAgeDays: 21,
    name: "聖路易斯聯儲金融壓力",
    nameEN: "St. Louis Fed Financial Stress Index",
    unit: "index",
    formula: "危機分數 = max(0, STLFSI4) / 2 × 100。指數 0 為歷史平均壓力，2 為滿分。負值（較平靜）得 0 分。",
    why: "這是聯儲把利率、利差和波動合成的每週壓力指數，用來補上已停刊的 TED，同時避免和單一高收益利差完全重複。",
    citation: "Federal Reserve Bank of St. Louis, STLFSI4.",
    sourceUrl: "https://fred.stlouisfed.org/series/STLFSI4",
    thresholds: "負值或接近 0 為正常；0.5 附近為警示；1 以上為緊張。",
  },
  {
    id: "correlation",
    weight: WEIGHTS.correlation,
    group: "market",
    maxAgeDays: 10,
    name: "股債相關性",
    nameEN: "S&P 500 / long Treasury correlation",
    unit: "correlation",
    formula: "用標普 500 與 TLT 近 60 個交易日的對數報酬相關性。危機分數 = (相關性 − 0.3) / 0.6 × 100。",
    why: "相關性升向 1 時，股債分散失效。負相關（避險買債）在這條公式裡得 0 分，因為分散仍然有效。它描述的是分散失效，不是所有形式的避險。",
    citation: "Longin, F., & Solnik, B. (2001). Extreme Correlation of International Equity Markets. Journal of Finance.",
    sourceUrl: "https://finance.yahoo.com/quote/TLT/",
    thresholds: "相關性 < 0.3 為正常；0.3–0.6 為警示；> 0.6 為緊張。",
  },
  {
    id: "social",
    weight: WEIGHTS.social,
    group: "sentiment",
    maxAgeDays: 3,
    name: "社交情緒",
    nameEN: "Social sentiment",
    unit: "bearish share",
    formula: "StockTwits 用用戶自標的 Bearish 佔已標籤訊息比例。Reddit 與 Finnhub 標題用本地詞表計熊市詞占比。可用部分取平均。",
    why: "社交討論會在價格已經波動之後放大。樣本少於閾值或來源失敗時，該部分不计入，也不用模擬數填上。",
    citation: "本地詞表是透明規則，不是機器學習模型。未標籤的 StockTwits 訊息不進入比例。",
    sourceUrl: "https://stocktwits.com/symbol/SPY",
    thresholds: "熊市占比 < 40% 為正常；40–60% 為警示；> 60% 為緊張。",
  },
  {
    id: "fundFlows",
    weight: WEIGHTS.fundFlows,
    group: "positioning",
    maxAgeDays: 200,
    name: "資金與內部人流向",
    nameEN: "Fund and insider positioning",
    unit: "mixed",
    formula: "基金：最近一季淨買入相對自身歷史的標準差，低於均值（淨賣出）才加分。資金流：主力淨流入相對近端均值的標準差，淨流出才加分，分數限制在 0–100。內部人：公開市場買入與賣出的賣出占比。資金部分與持倉部分各自平均，再把有讀數的組平均。",
    why: "FMP 免費計劃不包含 13F 機構持倉，Finnhub 的基金持倉端點是付費項。免費且可核對的替代是聯儲 Z.1 的基金股票淨買入，加上 FMP 免費的最新內部人成交和 Finnhub 免費的內部人情緒。週資金淨流併入同一因子，淨流出視為壓力。短倉序列只留作研究，不進入權重。",
    citation: "Board of Governors, Financial Accounts of the United States (Z.1). Geanakoplos, J. (2010). The Leverage Cycle.",
    sourceUrl: "https://fred.stlouisfed.org/series/BOGZ1FA653064100Q",
    thresholds: "淨買入或內部人偏買為正常；輕微淨賣出為警示；明顯低於自身歷史或賣出主導為緊張。",
  },
  {
    id: "searchTrends",
    weight: WEIGHTS.searchTrends,
    group: "sentiment",
    maxAgeDays: 14,
    name: "搜尋趨勢",
    nameEN: "Search interest",
    unit: "vs median",
    formula: "危機分數 = (最新搜尋指數 / 近一年中位數 − 1) × 100，三個恐懼詞取平均。等於中位數得 0 分，兩倍得 100 分。",
    why: "「股市崩盤」「衰退」「銀行擠兌」的搜尋升溫是家庭關注危機的高頻痕跡。每週最多一次查詢，避免消耗搜尋額度。",
    citation: "Google Trends interest over time, via SerpAPI. 沒有把 pytrends 放進 Worker。",
    sourceUrl: "https://trends.google.com/trends/",
    thresholds: "接近一年中位數為正常；高出約 30% 為警示；高出一倍為滿分。",
  },
  {
    id: "fedFunds",
    weight: WEIGHTS.fedFunds,
    group: "rates",
    maxAgeDays: 14,
    name: "聯邦基金利率變化",
    nameEN: "Fed funds six-month change",
    unit: "percentage points",
    formula: "危機分數 = |約 182 日變化| × 20。變化 5 個百分點得 100 分。",
    why: "快速加息或急劇降息都代表政策正在追趕壓力。絕對值同時捕捉緊縮周期和危機式降息。",
    citation: "Bernanke, B., & Blinder, A. (1992). The Federal Funds Rate and the Channels of Monetary Transmission. American Economic Review.",
    sourceUrl: "https://fred.stlouisfed.org/series/DFF",
    thresholds: "半年變化 < 0.5 個百分點為正常；0.5–1.5 為警示；> 2 為緊張。",
  },
  {
    id: "dollar",
    weight: WEIGHTS.dollar,
    group: "macro",
    maxAgeDays: 10,
    name: "廣義美元",
    nameEN: "Broad dollar index",
    unit: "percent, three months",
    formula: "危機分數 = max(0, 三個月升幅%) / 8 × 100。美元轉弱得 0 分；三個月升 8% 得 100 分。",
    why: "廣義美元急升往往伴隨全球美元融資收緊。用聯儲的貿易加權指數，而不是用波動率去模擬美元。",
    citation: "Lustig, H., Roussanov, N., & Verdelhan, A. (2011). Common Risk Factors in Currency Markets. Review of Financial Studies.",
    sourceUrl: "https://fred.stlouisfed.org/series/DTWEXBGS",
    thresholds: "三個月升幅 < 2% 為正常；2–5% 為警示；> 5% 為緊張。",
  },
  {
    id: "smallCapWeakness",
    weight: WEIGHTS.smallCapWeakness,
    group: "market",
    maxAgeDays: 10,
    name: "小型股相對弱勢",
    nameEN: "Small-cap relative weakness",
    unit: "percent, three months",
    formula: "危機分數 = max(0, −(IWM/SPY 的 63 個交易日報酬%)) × 10。小型股相對大型股落後 10% 得 100 分；小型股領先或持平得 0 分。",
    why: "羅素 2000 相對標普 500 轉弱，代表跌勢或融資壓力不只集中在大型股。這項用 Yahoo Finance 的 IWM 與 SPY 收市價，缺資料時不計入綜合分數。",
    citation: "Fama, E. F., & French, K. R. (1993). Common Risk Factors in the Returns on Stocks and Bonds. Journal of Financial Economics.",
    sourceUrl: "https://finance.yahoo.com/quote/IWM/",
    thresholds: "相對報酬 ≥ 0 為正常；落後約 3–6% 為警示；落後 10% 為滿分。",
  },
];

export function factorMeta(id) {
  return FACTOR_META.find((factor) => factor.id === id) || null;
}

export function weightSum() {
  return Math.round(Object.values(WEIGHTS).reduce((sum, weight) => sum + weight, 0) * 1000) / 1000;
}
