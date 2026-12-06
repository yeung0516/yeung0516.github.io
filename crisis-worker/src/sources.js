export const BROWSER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json,text/plain,*/*",
  "Accept-Language": "en-US,en;q=0.9",
};

export const CNN_HEADERS = {
  ...BROWSER_HEADERS,
  Referer: "https://edition.cnn.com/markets/fear-and-greed",
  Origin: "https://edition.cnn.com",
};

export const SECTORS = ["XLK", "XLF", "XLE", "XLV", "XLI", "XLY", "XLP", "XLU", "XLRE", "XLB", "XLC"];

export const HISTORY_SYMBOLS = ["^GSPC", "^VIX", "TLT"];

export const HISTORY_WINDOWS = [
  ["2016-12-01", "2018-12-01"],
  ["2018-12-01", "2020-12-01"],
  ["2020-12-01", "2022-12-01"],
  ["2022-12-01", "2024-12-01"],
  ["2024-12-01", "2027-01-01"],
];

export const FRED_SERIES = [
  { id: "VIXCLS", role: "vix" },
  { id: "BAMLH0A0HYM2", role: "credit" },
  { id: "T10Y2Y", role: "curve" },
  { id: "DFF", role: "fed" },
  { id: "UMCSENT", role: "consumer" },
  { id: "ICSA", role: "claims" },
  { id: "STLFSI4", role: "stress" },
  { id: "DTWEXBGS", role: "dollar" },
  { id: "BOGZ1FL663067003Q", role: "margin" },
  { id: "BOGZ1FA653064100Q", role: "flowMutual" },
  { id: "BOGZ1FU533064105Q", role: "flowEtf" },
];

export function isoDateFromUnix(seconds) {
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

export function isoDateFromMs(milliseconds) {
  return new Date(milliseconds).toISOString().slice(0, 10);
}

function finite(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function parseYahooChart(json) {
  const result = json?.chart?.result?.[0];
  if (!result?.timestamp) throw new Error("Yahoo chart did not include timestamps.");
  const quote = result.indicators?.quote?.[0] || {};
  const bars = [];
  for (let i = 0; i < result.timestamp.length; i += 1) {
    const close = finite(quote.close?.[i]);
    if (close == null || close <= 0) continue;
    bars.push({
      date: isoDateFromUnix(result.timestamp[i]),
      open: finite(quote.open?.[i]),
      high: finite(quote.high?.[i]),
      low: finite(quote.low?.[i]),
      close,
    });
  }
  if (!bars.length) throw new Error("Yahoo chart had no prices.");
  return { symbol: result.meta?.symbol || "", bars };
}

export function parseYahooSpark(json) {
  const rows = json?.spark?.result || [];
  const parsed = {};
  for (const row of rows) {
    const chart = row?.response?.[0];
    if (!chart?.timestamp) continue;
    try {
      const result = parseYahooChart({ chart: { result: [chart] } });
      parsed[row.symbol || result.symbol] = result.bars;
    } catch {
      // One symbol failing does not discard the rest of the spark response.
    }
  }
  return parsed;
}

export function parseFredObservations(json) {
  const points = [];
  for (const observation of json?.observations || []) {
    if (observation.value == null || observation.value === ".") continue;
    const value = finite(observation.value);
    if (!observation.date || value == null) continue;
    points.push([observation.date, value]);
  }
  points.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return points;
}

export function parseCnn(json) {
  const fear = json?.fear_and_greed || {};
  const historyOf = (block, field = "y") => (block?.data || [])
    .map((point) => [isoDateFromMs(point.x), finite(point[field])])
    .filter((point) => point[0] && point[1] != null);

  const fearHistory = historyOf(json?.fear_and_greed_historical);
  const putHistory = historyOf(json?.put_call_options);
  const vixHistory = historyOf(json?.market_volatility_vix);
  const putLast = putHistory.at(-1);
  return {
    fearGreed: finite(fear.score),
    rating: fear.rating || "",
    asOf: fear.timestamp ? String(fear.timestamp).slice(0, 10) : fearHistory.at(-1)?.[0] || null,
    putCall: putLast ? putLast[1] : null,
    putCallAsOf: putLast ? putLast[0] : null,
    history: {
      fear: fearHistory,
      putCall: putHistory,
      vix: vixHistory,
    },
  };
}

export function parseStocktwits(json) {
  let bull = 0;
  let bear = 0;
  let unlabeled = 0;
  for (const message of json?.messages || []) {
    const sentiment = message?.entities?.sentiment?.basic;
    if (sentiment === "Bullish") bull += 1;
    else if (sentiment === "Bearish") bear += 1;
    else unlabeled += 1;
  }
  return { bull, bear, unlabeled, sampled: (json?.messages || []).length };
}

export function parseReddit(json) {
  return (json?.data?.children || [])
    .map((child) => `${child?.data?.title || ""} ${child?.data?.selftext || ""}`.trim())
    .filter(Boolean)
    .slice(0, 25);
}

export function parseFunding(json) {
  const rows = [];
  for (const row of json?.results || []) {
    const effr = finite(row.effective_fed_funds_rate);
    const sofr = finite(row.secured_overnight_financing_rate);
    const obfr = finite(row.overnight_bank_funding_rate);
    if (!row.date || effr == null || sofr == null || obfr == null) continue;
    rows.push({ date: row.date, effr, sofr, obfr });
  }
  rows.sort((a, b) => (a.date < b.date ? -1 : 1));
  return rows;
}

export function parseTreasurySpreads(rows) {
  const points = [];
  for (const row of rows || []) {
    const year10 = finite(row.year10);
    const year2 = finite(row.year2);
    if (!row.date || year10 == null || year2 == null) continue;
    points.push([row.date, Math.round((year10 - year2) * 10000) / 10000]);
  }
  points.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return points;
}

export function parseEconomicIndicator(rows) {
  const points = [];
  for (const row of rows || []) {
    const value = finite(row.value);
    if (!row.date || value == null) continue;
    points.push([String(row.date).slice(0, 10), value]);
  }
  points.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return points;
}

export function parseInsiderTrades(rows) {
  let buys = 0;
  let sells = 0;
  for (const row of rows || []) {
    const type = String(row.transactionType || "");
    if (/^P-/i.test(type) || /purchase/i.test(type)) buys += 1;
    else if (/^S-/i.test(type)) sells += 1;
  }
  return { buys, sells, sampled: (rows || []).length };
}

export function parseFinnhubInsider(json) {
  const rows = json?.data || [];
  let best = null;
  for (const row of rows) {
    const mspr = finite(row.mspr);
    if (mspr == null) continue;
    const stamp = Number(row.year) * 12 + Number(row.month || 0);
    if (!best || stamp >= best.stamp) best = { mspr, year: row.year, month: row.month, stamp };
  }
  return best ? { mspr: best.mspr, year: best.year, month: best.month } : null;
}

export function parseFinnhubNews(json) {
  return (Array.isArray(json) ? json : [])
    .slice(0, 30)
    .map((article) => `${article.headline || ""} ${article.summary || ""}`.trim())
    .filter(Boolean);
}

export function parseTrends(json) {
  const byQuery = new Map();
  for (const row of json?.interest_over_time?.timeline_data || []) {
    for (const value of row.values || []) {
      const extracted = finite(value.extracted_value);
      if (!value.query || extracted == null) continue;
      if (!byQuery.has(value.query)) byQuery.set(value.query, []);
      byQuery.get(value.query).push(extracted);
    }
  }
  return [...byQuery.entries()].map(([query, values]) => ({ query, values }));
}

export function parseMultplCape(html) {
  const text = String(html || "");
  const current = text.match(/Current Shiller PE Ratio(?: is|:)?\s*([0-9]+(?:\.[0-9]+)?)/i)
    || text.match(/id=["']current["'][^>]*>\s*([0-9]+(?:\.[0-9]+)?)/i)
    || text.match(/<td[^>]*>\s*Current\s*<\/td>\s*<td[^>]*>\s*([0-9]+(?:\.[0-9]+)?)/i);
  if (!current) return null;
  const value = finite(current[1]);
  return value;
}

export function yahooSparkUrl(symbols, range) {
  const url = new URL("https://query1.finance.yahoo.com/v7/finance/spark");
  url.searchParams.set("symbols", symbols.join(","));
  url.searchParams.set("range", range);
  url.searchParams.set("interval", "1d");
  return url.toString();
}

export function yahooHistoryUrl(symbol, start, end) {
  const url = new URL(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}`);
  url.searchParams.set("period1", String(Math.floor(Date.parse(`${start}T00:00:00Z`) / 1000)));
  url.searchParams.set("period2", String(Math.floor(Date.parse(`${end}T00:00:00Z`) / 1000) + 86400));
  url.searchParams.set("interval", "1d");
  return url.toString();
}

export function fredObservationsUrl(seriesId, apiKey) {
  const url = new URL("https://api.stlouisfed.org/fred/series/observations");
  url.searchParams.set("series_id", seriesId);
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("file_type", "json");
  url.searchParams.set("observation_start", "2014-01-01");
  url.searchParams.set("sort_order", "asc");
  return url.toString();
}

export function redactSecrets(value) {
  return String(value || "")
    .replace(/(api[_-]?key|apikey|token|authorization)=([^&\s]+)/gi, "$1=[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/-----BEGIN [A-Z0-9 ]+-----[\s\S]*?-----END [A-Z0-9 ]+-----/g, "[redacted]")
    .slice(0, 180);
}

export async function fetchUpstream(fetchImpl, url, { headers, timeoutMs = 12000, method = "GET", body } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method,
      headers,
      body,
      signal: controller.signal,
      redirect: "follow",
    });
    const text = await response.text();
    return { ok: response.ok, status: response.status, text };
  } finally {
    clearTimeout(timer);
  }
}

export function parseJson(text, label) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} did not return JSON.`);
  }
}
