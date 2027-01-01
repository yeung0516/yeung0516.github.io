import assert from "node:assert/strict";
import { createHash, createVerify, generateKeyPairSync } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { BUDGETS, tryConsume } from "../src/budget.js";
import {
  buildQuery,
  capitalFlowRequest,
  parseCapitalFlowHistory,
  parseHistoryKline,
  parseMarketSnapshot,
  parsePlateIndicator,
  parseShortInterest,
  plateRequest,
  signaturePayload,
  signMarketDataRequest,
} from "../src/market_data.js";
import { runOne } from "../src/refresh.js";
import { writeDoc } from "../src/store.js";
import { createEnv } from "./helpers.js";

const root = fileURLToPath(new URL("..", import.meta.url));

test("signature payload keeps the five-line form and hashes a body", () => {
  assert.equal(
    signaturePayload({
      timestamp: "1782357937000",
      method: "get",
      path: "/api/v1.0/quote/trading-days",
      query: "market=HK&start=2025-12-22&end=2025-12-26",
      body: "",
    }),
    "1782357937000\nGET\n/api/v1.0/quote/trading-days\nmarket=HK&start=2025-12-22&end=2025-12-26\n",
  );
  const body = JSON.stringify({ code_list: ["US.SPY", "US.VIXY"] });
  const hash = createHash("sha256").update(body).digest("hex");
  assert.equal(
    signaturePayload({ timestamp: "1", method: "POST", path: "/api/v1.0/quote/snapshot", query: "", body }),
    `1\nPOST\n/api/v1.0/quote/snapshot\n\n${hash}`,
  );
  assert.equal(plateRequest(Date.parse("2026-12-05T16:17:00Z")).path, "/api/v1.0/quote/US..SPX/plate-indicator");
  assert.match(capitalFlowRequest("2026-12-05").query, /period_type=WEEK/);
  assert.match(capitalFlowRequest("2026-12-05").query, /count=8/);
  assert.equal(buildQuery([["fields", ["total_stock", "rise_count"]]]), "fields=total_stock&fields=rise_count");
});

test("parsers read sample rows and raw envelopes", () => {
  const plateFile = JSON.parse(readFileSync(new URL("./fixtures/plate_breadth.json", import.meta.url), "utf8"));
  const plate = parsePlateIndicator(plateFile);
  assert.equal(plateFile.symbol, "US..SPX");
  assert.equal(plate.length, plateFile.rows.length);
  assert.equal(plate[0].date, "2025-10-13");
  assert.equal(plate.at(-1).date, "2026-11-30");
  assert.ok(Math.abs(plate[0].pctRising - plateFile.rows[0].pct_rising) < 1e-6);
  assert.ok(Math.abs(plate[0].pctAboveMa200 - plateFile.rows[0].pct_above_ma200) < 1e-6);

  const flowFile = JSON.parse(readFileSync(new URL("./fixtures/capital_flow.json", import.meta.url), "utf8"));
  const flows = parseCapitalFlowHistory(flowFile);
  assert.equal(flowFile.symbol, "US.SPY");
  assert.equal(flowFile.period, "WEEK");
  assert.equal(flows.length, flowFile.rows.length);
  assert.equal(flows[0][0], "2025-10-13");
  assert.ok(Math.abs(flows[0][1] - flowFile.rows[0].main_in_flow) < 1e-6);
  assert.equal(flows.at(-1)[0], "2026-11-30");

  const envelope = parsePlateIndicator({
    code: 0,
    data: {
      items: [{
        time: Date.parse("2026-12-04T00:00:00Z") * 1000,
        time_zone: 0,
        total_stock: "500",
        rise_count: "100",
        fall_count: "390",
        stock_ma200: "200",
      }],
    },
  });
  assert.equal(envelope[0].date, "2026-12-04");
  assert.equal(envelope[0].pctRising, 20);
  assert.throws(() => parsePlateIndicator({ code: -7, message: "no" }), /rejected the request \(7\)|rejected the request \(-7\)/);

  const bars = parseHistoryKline({
    ret_code: 0,
    data: {
      kline_list: [{
        date: 20261204,
        open: 9,
        high: 11,
        low: 8,
        close: 10,
        name: "SHOULD_NOT_STORE",
        sc_name: "SHOULD_NOT_STORE",
      }],
    },
  });
  assert.deepEqual(bars, [{ date: "2026-12-04", open: 9, high: 11, low: 8, close: 10 }]);

  const snaps = parseMarketSnapshot({
    ret_code: 0,
    data: {
      snapshot_list: [{
        code: "US.SPY",
        data_date: "2026-12-05",
        last_price: 500,
        open_price: 499,
        high_price: 501,
        low_price: 498,
        name: "SHOULD_NOT_STORE",
      }],
    },
  });
  assert.equal(snaps[0].symbol, "US.SPY");
  assert.equal(snaps[0].close, 500);
  assert.equal(Object.hasOwn(snaps[0], "name"), false);

  const shorts = parseShortInterest({
    ret_code: 0,
    data: { items: [{ timestamp_str: "2026-10-30", shares_short: 10, short_percent: 1.2, days_to_cover: 3 }] },
  });
  assert.equal(shorts[0].date, "2026-10-30");
  assert.equal(shorts[0].shortPercent, 1.2);
});

test("a market-data wake stores breadth, capital flow, and a backup", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  const env = createEnv({
    MARKET_DATA_BASE_URL: "https://market-data.example",
    MARKET_DATA_APP_KEY_ID: "test-key-id",
    MARKET_DATA_PRIVATE_KEY: pem,
  });
  const now = new Date("2026-12-05T16:17:00Z");
  await writeDoc(env.DB, "meta", quietMeta({
    "market-data-short": { lastSuccess: "2026-12-04T00:00:00.000Z" },
  }), now.toISOString());

  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), init });
    const href = String(url);
    if (href.includes("plate-indicator")) {
      return json({
        code: 0,
        data: {
          items: [{
            time: Date.parse("2026-12-04T00:00:00Z") * 1000,
            time_zone: 0,
            total_stock: "500",
            rise_count: "100",
            fall_count: "390",
            stock_ma200: "200",
            sc_name: "SHOULD_NOT_STORE",
          }],
        },
      });
    }
    if (href.includes("capital-flow/history")) {
      return json({
        ret_code: 0,
        data: {
          flow_list: Array.from({ length: 8 }, (_, index) => ({
            capital_flow_item_time: Date.parse("2026-12-05T00:00:00Z") - (7 - index) * 7 * 86400000,
            main_in_flow: index === 7 ? -5e9 : 1e8 + index,
            in_flow: 1,
          })),
        },
      });
    }
    if (href.includes("/quote/snapshot")) {
      return json({
        ret_code: 0,
        data: {
          snapshot_list: [
            {
              code: "US.SPY",
              data_date: "2026-12-05",
              last_price: 500,
              open_price: 499,
              high_price: 501,
              low_price: 498,
              name: "SHOULD_NOT_STORE",
              sc_name: "SHOULD_NOT_STORE",
            },
            {
              code: "US.VIXY",
              data_date: "2026-12-05",
              last_price: 40,
              open_price: 39,
              high_price: 41,
              low_price: 38,
              name: "SHOULD_NOT_STORE",
            },
          ],
        },
      });
    }
    return new Response("no", { status: 404 });
  };

  try {
    const outcome = await runOne(env, { now });
    assert.equal(outcome.task, "market-data");
    assert.equal(outcome.status, "ok");
    assert.equal(seen.length, 3);
    assert.match(seen[0].url, /\/api\/v1\.0\/quote\/US\.\.SPX\/plate-indicator/);
    assert.match(seen[1].url, /\/capital-flow\/history/);
    assert.equal(seen[2].init.method, "POST");
    assert.match(seen[2].url, /\/api\/v1\.0\/quote\/snapshot$/);

    for (const call of seen) {
      const url = new URL(call.url);
      const payload = signaturePayload({
        timestamp: call.init.headers["X-Timestamp"],
        method: call.init.method || "GET",
        path: url.pathname,
        query: url.search.slice(1),
        body: call.init.body || "",
      });
      const verified = createVerify("RSA-SHA256").update(payload).end().verify(publicKey, Buffer.from(call.init.headers.Authorization, "base64"));
      assert.equal(verified, true);
      assert.equal(call.init.headers["X-Api-Key"], "test-key-id");
      assert.equal(String(call.url).includes(pem), false);
    }

    const plate = await doc(env, "plate");
    assert.equal(plate.source, "market-data");
    assert.equal(plate.pctRising, 20);
    assert.equal(plate.aboveMa200, 200);
    const flow = await doc(env, "series:CAPITAL_FLOW");
    assert.equal(flow.length, 8);
    assert.equal(flow.at(-1)[1], -5e9);
    const spy = await doc(env, "bars:SPY_MD");
    const vixy = await doc(env, "bars:VIXY_MD");
    assert.equal(spy[0].close, 500);
    assert.equal(vixy[0].close, 40);
    const stored = JSON.stringify({ plate, flow, spy, vixy });
    assert.equal(stored.includes("SHOULD_NOT_STORE"), false);

    const snapshot = JSON.parse(await env.SNAPSHOT.get("snapshot"));
    const breadth = snapshot.factors.find((factor) => factor.id === "breadth");
    const flowsFactor = snapshot.factors.find((factor) => factor.id === "fundFlows");
    assert.equal(breadth.source, "market-data");
    assert.equal(breadth.score, 55);
    assert.match(flowsFactor.source, /market-data/);
    assert.ok(flowsFactor.score > 0 && flowsFactor.score <= 100);
    const share = snapshot.attribution.reduce((sum, row) => sum + row.share, 0);
    assert.ok(Math.abs(share - 1) < 1e-9);
    assert.equal(snapshot.attribution.some((row) => row.id === "breadth"), true);
    assert.equal(JSON.stringify(snapshot).includes("SHOULD_NOT_STORE"), false);
    assert.equal(JSON.stringify(snapshot).includes("test-key-id"), false);
    assert.equal(JSON.stringify(snapshot).includes("shortInterest"), false);
  } finally {
    globalThis.fetch = original;
  }
});

test("market-data budget denial does not call upstream", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const env = createEnv({
    MARKET_DATA_BASE_URL: "https://market-data.example",
    MARKET_DATA_APP_KEY_ID: "test-key-id",
    MARKET_DATA_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }),
  });
  const now = new Date("2026-12-05T16:17:00Z");
  await writeDoc(env.DB, "meta", quietMeta(), now.toISOString());
  const limit = BUDGETS.marketData.find((rule) => rule.kind === "day").limit;
  for (let i = 0; i < limit; i += 1) assert.equal((await tryConsume(env.DB, "marketData", now)).ok, true);

  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    seen.push("called");
    throw new Error("upstream should not be called");
  };
  try {
    const outcome = await runOne(env, { now });
    assert.equal(outcome.task, "idle");
    assert.equal(seen.length, 0);
    const meta = await doc(env, "meta");
    assert.match(meta.notes.marketData, /day budget 12\/12/);
  } finally {
    globalThis.fetch = original;
  }
});

test("a partial market-data budget stops the group after the allowed call", async () => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const env = createEnv({
    MARKET_DATA_BASE_URL: "https://market-data.example",
    MARKET_DATA_APP_KEY_ID: "test-key-id",
    MARKET_DATA_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }),
  });
  const now = new Date("2026-12-05T16:17:00Z");
  await writeDoc(env.DB, "meta", quietMeta(), now.toISOString());
  const limit = BUDGETS.marketData.find((rule) => rule.kind === "day").limit;
  for (let i = 0; i < limit - 1; i += 1) await tryConsume(env.DB, "marketData", now);

  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    return json({
      code: 0,
      data: {
        items: [{
          time: Date.parse("2026-12-04T00:00:00Z") * 1000,
          time_zone: 0,
          total_stock: "500",
          rise_count: "250",
          stock_ma200: "300",
        }],
      },
    });
  };
  try {
    const outcome = await runOne(env, { now });
    assert.equal(outcome.task, "market-data");
    assert.equal(outcome.status, "ok");
    assert.equal(seen.length, 1);
    assert.match(seen[0], /plate-indicator/);
    const plate = await doc(env, "plate");
    assert.equal(plate.source, "market-data");
    assert.equal(await doc(env, "series:CAPITAL_FLOW"), null);
  } finally {
    globalThis.fetch = original;
  }
});

test("signing round-trips with the key passed to the signer", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs1", format: "pem" }).replace(/\n/g, "\\n");
  const signed = signMarketDataRequest({
    method: "GET",
    path: "/api/v1.0/quote/US.SPY/capital-flow/history",
    query: "period_type=WEEK&count=8",
    body: "",
    timestamp: 1782357937000,
    privateKey: pem,
    keyId: "test-key-id",
    nonce: "nonce-1",
  });
  assert.equal(signed.headers["X-Timestamp"], "1782357937000");
  assert.equal(signed.headers["X-Nonce"], "nonce-1");
  const verified = createVerify("RSA-SHA256").update(signed.payload).end().verify(publicKey, Buffer.from(signed.headers.Authorization, "base64"));
  assert.equal(verified, true);
});

test("worker sources do not name the quote provider or ship a key", () => {
  const brand = ["f", "u", "t", "u"].join("");
  const host = ["f", "u", "t", "u", "n", "n"].join("");
  const desk = ["moo", "moo"].join("");
  const han = String.fromCharCode(0x5bcc, 0x9014);
  const pem = `-----BEGIN ${"PRIVATE KEY"}-----`;
  const files = walk(root, ["src", "research", "test"]);
  files.push(path.join(root, "README.md"), path.join(root, "wrangler.jsonc"));
  const offenders = [];
  for (const file of files) {
    if (!/\.(js|mjs|py|json|csv|md|jsonc|txt)$/.test(file)) continue;
    const text = readFileSync(file, "utf8").toLowerCase();
    let from = 0;
    while (from < text.length) {
      const at = text.indexOf(brand, from);
      if (at < 0) break;
      const after = text.slice(at + brand.length, at + brand.length + 2);
      if (after !== "re") offenders.push(path.relative(root, file));
      from = at + brand.length;
    }
    if (text.includes(host) || text.includes(desk) || text.includes(han) || text.includes(pem.toLowerCase())) {
      offenders.push(path.relative(root, file));
    }
    if (file.includes(`${path.sep}src${path.sep}`) && /xgboost|catboost|gbdt/.test(text)) offenders.push(path.relative(root, file));
  }
  assert.deepEqual(offenders, []);
});

test("panel invariants hold on the attached weekly file", () => {
  const result = spawnSync("python3", ["research/test_panel.py"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

function json(body) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

function quietMeta(extraTasks = {}) {
  const future = "2099-01-01T00:00:00.000Z";
  const tasks = {};
  for (const name of ["yahoo-market", "yahoo-breadth", "yahoo-history", "cnn", "stocktwits", "reddit", "fred", "polygon", "fmp", "finnhub", "serpapi", "shiller"]) {
    tasks[name] = { nextDue: future };
  }
  for (const id of ["VIXCLS", "BAMLH0A0HYM2", "T10Y2Y", "DFF", "UMCSENT", "ICSA", "STLFSI4", "DTWEXBGS", "BOGZ1FL663067003Q", "BOGZ1FA653064100Q", "BOGZ1FU533064105Q"]) {
    tasks[`fred:${id}`] = { nextDue: future };
  }
  return {
    tasks: { ...tasks, ...extraTasks },
    history: { index: 0, done: true },
    fredCursor: 0,
    dirtyChart: false,
    fairCursor: 0,
    marketDataSlot: 0,
    notes: {},
  };
}

async function doc(env, id) {
  const row = await env.DB.prepare("SELECT body FROM documents WHERE id = ?").bind(id).first();
  return row?.body ? JSON.parse(row.body) : null;
}

function walk(base, names) {
  const out = [];
  for (const name of names) {
    const dir = path.join(base, name);
    const visit = (current) => {
      for (const entry of readdirSync(current)) {
        const full = path.join(current, entry);
        if (statSync(full).isDirectory()) visit(full);
        else out.push(full);
      }
    };
    visit(dir);
  }
  return out;
}
