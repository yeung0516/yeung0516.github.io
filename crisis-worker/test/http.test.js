import assert from "node:assert/strict";
import test from "node:test";
import worker from "../src/index.js";
import { BUDGETS, tryConsume } from "../src/budget.js";
import { createEnv } from "./helpers.js";

function request(path, { origin = "https://yeung0516.github.io", method = "GET", token = "" } = {}) {
  return new Request(`https://crisis-indicator.example${path}`, {
    method,
    headers: {
      Origin: origin,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
}

test("public reads are limited to the Pages origin and do not call upstream", async () => {
  let called = false;
  const env = createEnv();
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    called = true;
    throw new Error("upstream should not be called");
  };
  try {
    const denied = await worker.fetch(request("/stats", { origin: "https://example.com" }), env);
    assert.equal(denied.status, 403);

    const response = await worker.fetch(request("/stats"), env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("access-control-allow-origin"), "https://yeung0516.github.io");
    assert.equal(body.version, 1);
    assert.equal(body.composite.score, null);
    assert.equal(body.factors.length, 18);
    assert.equal(called, false);
    assert.ok(Array.isArray(body.attribution));
    assert.equal(body.attribution.length, 0);
    assert.ok(body.notes.some((note) => note.includes("FRED")));
  } finally {
    globalThis.fetch = original;
  }
});

test("stats returns the stored snapshot bytes unchanged", async () => {
  const env = createEnv();
  const payload = JSON.stringify({ version: 1, marker: "shared-snapshot" });
  await env.SNAPSHOT.put("snapshot", payload);
  const response = await worker.fetch(request("/stats"), env);
  assert.equal(await response.text(), payload);
});

test("manual refresh requires the bearer token and does not spend a blocked provider", async () => {
  const env = createEnv();
  const anonymous = await worker.fetch(request("/admin/refresh", { method: "POST" }), env);
  assert.equal(anonymous.status, 401);

  const wrong = await worker.fetch(request("/admin/refresh", { method: "POST", token: "nope" }), env);
  assert.equal(wrong.status, 401);

  const now = new Date();
  const limit = BUDGETS.yahoo.find((rule) => rule.kind === "hour").limit;
  for (let i = 0; i < limit; i += 1) await tryConsume(env.DB, "yahoo", now);

  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    return new Response("nope", { status: 503 });
  };
  try {
    const response = await worker.fetch(request("/admin/refresh", { method: "POST", token: env.REFRESH_TOKEN }), env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.steps.some((step) => step.task === "yahoo-market"), false);
    assert.equal(seen.some((url) => url.includes("query1.finance.yahoo.com")), false);
    assert.equal(JSON.stringify(body).includes(env.REFRESH_TOKEN), false);
  } finally {
    globalThis.fetch = original;
  }
});

test("the page fetches only the worker snapshot", async () => {
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(new URL("../../Crisis.html", import.meta.url), "utf8");
  assert.match(html, /https:\/\/crisis-indicator\.yeunghy0516\.workers\.dev/);
  const script = html.slice(html.indexOf("<script>"));
  for (const host of [
    "query1.finance.yahoo.com",
    "query2.finance.yahoo.com",
    "stooq.com",
    "api.stlouisfed.org",
    "serpapi.com",
    "finnhub.io",
    "financialmodelingprep.com",
    "polygon.io",
    "api.massive.com",
    "allorigins.win",
    "corsproxy.io",
    "api_key=",
    "DEMO_KEY",
  ]) {
    assert.equal(script.includes(host), false, host);
  }
});
