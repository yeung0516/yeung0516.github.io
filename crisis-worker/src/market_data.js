// Generic quote client. The base URL, key id, and private key come from
// Worker secrets. Nothing in this module names an upstream operator.
import { createHash, createSign, randomUUID } from "node:crypto";
import { fetchUpstream, parseJson } from "./sources.js";

export const PLATE_SYMBOL = "US..SPX";
export const FLOW_SYMBOL = "US.SPY";
export const BACKUP_SYMBOLS = ["US.SPY", "US.VIXY"];
export const SOURCE_LABEL = "market-data";

const PLATE_FIELDS = ["total_stock", "rise_count", "fall_count", "stock_ma200"];

function finite(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function normalizePem(value) {
  const text = String(value || "").trim();
  if (text.includes("-----") && text.includes("\\n")) return text.replace(/\\n/g, "\n");
  return text;
}

export function buildQuery(pairs) {
  const search = new URLSearchParams();
  for (const [key, value] of pairs) {
    if (value == null || value === "") continue;
    if (Array.isArray(value)) {
      for (const item of value) search.append(key, String(item));
    } else {
      search.append(key, String(value));
    }
  }
  return search.toString();
}

// Five lines, including an empty body line. A non-empty body is the lowercase
// SHA-256 hex of the exact bytes that will be sent.
export function signaturePayload({ timestamp, method, path, query = "", body = "" }) {
  const bodyPart = body ? createHash("sha256").update(body).digest("hex") : "";
  return `${timestamp}\n${String(method || "GET").toUpperCase()}\n${path}\n${query}\n${bodyPart}`;
}

export function signMarketDataRequest({ method, path, query = "", body = "", timestamp, privateKey, keyId, nonce }) {
  const payload = signaturePayload({ timestamp, method, path, query, body });
  const signature = createSign("RSA-SHA256")
    .update(payload)
    .end()
    .sign(normalizePem(privateKey))
    .toString("base64");
  return {
    payload,
    headers: {
      "X-Api-Key": keyId,
      "X-Timestamp": String(timestamp),
      "X-Nonce": nonce || randomUUID(),
      Authorization: signature,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
  };
}

export function plateRequest(nowMs = Date.now()) {
  const end = Math.trunc(nowMs * 1000);
  const begin = end - 20 * 86400 * 1000 * 1000;
  return {
    method: "GET",
    path: `/api/v1.0/quote/${encodeURIComponent(PLATE_SYMBOL)}/plate-indicator`,
    query: buildQuery([
      ["begin_time", begin],
      ["end_time", end],
      ["ktype", 2],
      ["page_size", 8],
      ["fields", PLATE_FIELDS],
    ]),
    body: "",
  };
}

export function capitalFlowRequest(endDate) {
  return {
    method: "GET",
    path: `/api/v1.0/quote/${encodeURIComponent(FLOW_SYMBOL)}/capital-flow/history`,
    query: buildQuery([
      ["period_type", "WEEK"],
      ["count", 8],
      ["end", endDate],
    ]),
    body: "",
  };
}

export function historyKlineRequest(symbol, endDate) {
  return {
    method: "GET",
    path: `/api/v1.0/quote/${encodeURIComponent(symbol)}/history-kline`,
    query: buildQuery([
      ["end", endDate],
      ["ktype", 2],
      ["num", 8],
    ]),
    body: "",
  };
}

export function snapshotRequest(symbols = BACKUP_SYMBOLS) {
  return {
    method: "POST",
    path: "/api/v1.0/quote/snapshot",
    query: "",
    body: JSON.stringify({ code_list: symbols }),
  };
}

export function shortInterestRequest(symbol = FLOW_SYMBOL) {
  return {
    method: "GET",
    path: `/api/v1.0/quote/${encodeURIComponent(symbol)}/short/interest`,
    query: buildQuery([["count", 8]]),
    body: "",
  };
}

function statusCode(json) {
  if (!json || typeof json !== "object") return null;
  if (Object.prototype.hasOwnProperty.call(json, "ret_code")) return finite(json.ret_code);
  const code = json.code;
  if (typeof code === "number") return code;
  if (typeof code === "string" && /^-?\d+$/.test(code)) return Number(code);
  return null;
}

export function unwrapMarketData(json) {
  if (!json || typeof json !== "object") throw new Error("market-data returned an empty body.");
  const code = statusCode(json);
  if (code != null && code !== 0) throw new Error(`market-data rejected the request (${code}).`);
  if (json.data && typeof json.data === "object") return json.data;
  return json;
}

export function isoDateFromMicros(micros, timeZoneHours = 0) {
  const ms = Number(micros) / 1000;
  if (!Number.isFinite(ms)) return null;
  const shifted = ms + (Number(timeZoneHours) || 0) * 3600000;
  return new Date(shifted).toISOString().slice(0, 10);
}

export function isoDateFromCompact(value) {
  const text = String(value ?? "");
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  if (/^\d{8}$/.test(text)) return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`;
  return null;
}

function sortByDate(rows) {
  return rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function parsePlateIndicator(json) {
  const body = unwrapMarketData(json);
  const items = body.items || body.rows || (Array.isArray(body) ? body : []);
  const points = [];
  for (const row of items) {
    const totalStock = finite(row.total_stock ?? row.totalStock);
    const riseCount = finite(row.rise_count ?? row.riseCount);
    const fallCount = finite(row.fall_count ?? row.fallCount);
    const aboveMa200 = finite(row.stock_ma200 ?? row.aboveMa200);
    const date = isoDateFromCompact(row.date) || isoDateFromMicros(row.time, row.time_zone);
    if (!date || totalStock == null || totalStock <= 0) continue;
    points.push({
      date,
      totalStock,
      riseCount,
      fallCount,
      aboveMa200,
      pctRising: riseCount == null ? null : (riseCount / totalStock) * 100,
      pctAboveMa200: aboveMa200 == null ? null : (aboveMa200 / totalStock) * 100,
    });
  }
  return sortByDate(points);
}

export function parseCapitalFlowHistory(json) {
  const body = unwrapMarketData(json);
  const items = body.flow_list || body.rows || (Array.isArray(body) ? body : []);
  const points = [];
  for (const row of items) {
    const value = finite(row.main_in_flow ?? row.mainInFlow);
    const date = isoDateFromCompact(row.date)
      || (finite(row.capital_flow_item_time) != null
        ? new Date(Number(row.capital_flow_item_time)).toISOString().slice(0, 10)
        : null);
    if (!date || value == null) continue;
    points.push([date, value]);
  }
  points.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return points;
}

export function parseHistoryKline(json) {
  const body = unwrapMarketData(json);
  const items = body.kline_list || body.rows || (Array.isArray(body) ? body : []);
  const bars = [];
  for (const row of items) {
    const close = finite(row.close);
    const date = isoDateFromCompact(row.date) || isoDateFromMicros(row.time_key, row.time_zone);
    if (!date || close == null || close <= 0) continue;
    bars.push({
      date,
      open: finite(row.open),
      high: finite(row.high),
      low: finite(row.low),
      close,
    });
  }
  return sortByDate(bars);
}

export function parseMarketSnapshot(json) {
  const body = unwrapMarketData(json);
  const items = body.snapshot_list || body.rows || (Array.isArray(body) ? body : []);
  const bars = [];
  for (const row of items) {
    const close = finite(row.last_price ?? row.close);
    const date = isoDateFromCompact(row.data_date || row.date)
      || (finite(row.update_time) != null ? new Date(Number(row.update_time)).toISOString().slice(0, 10) : null);
    if (!date || close == null || close <= 0) continue;
    bars.push({
      symbol: String(row.code || row.symbol || ""),
      date,
      open: finite(row.open_price ?? row.open),
      high: finite(row.high_price ?? row.high),
      low: finite(row.low_price ?? row.low),
      close,
    });
  }
  return bars;
}

export function parseShortInterest(json) {
  const body = unwrapMarketData(json);
  const items = body.items || body.rows || (Array.isArray(body) ? body : []);
  const points = [];
  for (const row of items) {
    const date = isoDateFromCompact(row.timestamp_str || row.date)
      || (finite(row.timestamp) != null ? new Date(Number(row.timestamp)).toISOString().slice(0, 10) : null);
    if (!date) continue;
    points.push({
      date,
      sharesShort: finite(row.shares_short ?? row.sharesShort),
      shortPercent: finite(row.short_percent ?? row.shortPercent),
      daysToCover: finite(row.days_to_cover ?? row.daysToCover),
    });
  }
  return sortByDate(points);
}

export function marketDataConfigured(env) {
  return Boolean(env?.MARKET_DATA_BASE_URL && env?.MARKET_DATA_APP_KEY_ID && env?.MARKET_DATA_PRIVATE_KEY);
}

export function missingMarketDataSecret(env) {
  if (!env?.MARKET_DATA_BASE_URL) return "MARKET_DATA_BASE_URL";
  if (!env?.MARKET_DATA_APP_KEY_ID) return "MARKET_DATA_APP_KEY_ID";
  if (!env?.MARKET_DATA_PRIVATE_KEY) return "MARKET_DATA_PRIVATE_KEY";
  return null;
}

export async function fetchMarketData(fetchImpl, env, request, timestamp = Date.now()) {
  const missing = missingMarketDataSecret(env);
  if (missing) throw new Error(`${missing} is not configured.`);
  const base = String(env.MARKET_DATA_BASE_URL).replace(/\/$/, "");
  const signed = signMarketDataRequest({
    ...request,
    timestamp,
    privateKey: env.MARKET_DATA_PRIVATE_KEY,
    keyId: env.MARKET_DATA_APP_KEY_ID,
  });
  const url = `${base}${request.path}${request.query ? `?${request.query}` : ""}`;
  let response;
  try {
    response = await fetchUpstream(fetchImpl, url, {
      method: request.method,
      headers: signed.headers,
      body: request.body || undefined,
      timeoutMs: 10000,
    });
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("market-data timed out.");
    throw new Error("market-data request failed.");
  }
  if (!response.ok) throw new Error(`market-data HTTP ${response.status}`);
  return parseJson(response.text, "market-data");
}
