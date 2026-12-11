import assert from "node:assert/strict";
import test from "node:test";
import { classifyKalshiUnopenedEvent } from "../src/classify.js";
import worker from "../src/index.js";
import { saveIdentities } from "../src/store.js";
import { createEnv } from "./helpers.js";

function request(path) {
  return new Request(`https://worker.example${path}`, {
    headers: { Origin: "https://yeung0516.github.io" },
  });
}

async function seed(env) {
  const row = classifyKalshiUnopenedEvent({
    event_ticker: "KXTEST-1",
    series_ticker: "KXTEST",
    title: "Will bitcoin close above 100000",
    category: "Crypto",
  }, { frequency: "one_off", category: "Crypto" });
  row.listedAt = new Date().toISOString();
  row.openAt = new Date().toISOString();
  row.closeAt = new Date(Date.now() + 10 * 86400000).toISOString();
  await saveIdentities(env.DB, [row], new Date().toISOString(), 1);
}

function deeplFetch(calls, status = 200, payload) {
  return async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), body, authorization: init.headers.Authorization });
    if (payload) return payload(body);
    return new Response(JSON.stringify({
      translations: body.text.map((text) => ({ text: `譯：${text}` })),
    }), { status, headers: { "content-type": "application/json" } });
  };
}

test("a Chinese page translates each distinct market string once", async () => {
  const calls = [];
  const env = createEnv({ DEEPL_API_KEY: "test-only-key" });
  await seed(env);
  const original = globalThis.fetch;
  globalThis.fetch = deeplFetch(calls);
  try {
    const first = await (await worker.fetch(request("/v1/markets?window=all&lang=zh-HK"), env)).json();
    const market = first.markets[0];
    assert.equal(market.title, "Will bitcoin close above 100000");
    assert.equal(market.titleZh, "譯：Will bitcoin close above 100000");
    assert.equal(market.categoryZh, "譯：Crypto");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api-free.deepl.com/v2/translate");
    assert.equal(calls[0].body.target_lang, "ZH-HANT");
    assert.equal(calls[0].body.formality, "prefer_more");
    assert.equal(calls[0].authorization, "DeepL-Auth-Key test-only-key");
    assert.deepEqual(calls[0].body.text.sort(), ["Crypto", "Will bitcoin close above 100000"]);

    const second = await (await worker.fetch(request("/v1/markets?window=all&lang=zh-HK"), env)).json();
    assert.equal(second.markets[0].titleZh, market.titleZh);
    assert.equal(calls.length, 1);
    const stored = await env.DB.prepare("SELECT COUNT(*) AS n FROM translations").bind().first();
    assert.equal(stored.n, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test("English responses and a missing key do not call DeepL", async () => {
  const calls = [];
  const env = createEnv({ DEEPL_API_KEY: "test-only-key" });
  await seed(env);
  const original = globalThis.fetch;
  globalThis.fetch = deeplFetch(calls);
  try {
    const english = await (await worker.fetch(request("/v1/markets?window=all"), env)).json();
    assert.equal(english.markets[0].titleZh, undefined);
    assert.equal(calls.length, 0);
  } finally {
    globalThis.fetch = original;
  }

  const bare = createEnv();
  await seed(bare);
  globalThis.fetch = deeplFetch(calls);
  try {
    const body = await (await worker.fetch(request("/v1/markets?window=all&lang=zh-HK"), bare)).json();
    assert.equal(body.markets[0].title, "Will bitcoin close above 100000");
    assert.equal(body.markets[0].titleZh, undefined);
    assert.equal(calls.length, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test("a DeepL failure leaves the original title", async () => {
  const env = createEnv({ DEEPL_API_KEY: "test-only-key" });
  await seed(env);
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ message: "Quota exceeded" }), { status: 456 });
  try {
    const body = await (await worker.fetch(request("/v1/markets?window=all&lang=zh-HK"), env)).json();
    assert.equal(body.markets[0].title, "Will bitcoin close above 100000");
    assert.equal(body.markets[0].titleZh, undefined);
    const stored = await env.DB.prepare("SELECT COUNT(*) AS n FROM translations").bind().first();
    assert.equal(stored.n, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test("the daily character cap stops further DeepL calls", async () => {
  const calls = [];
  const env = createEnv({ DEEPL_API_KEY: "test-only-key" });
  await seed(env);
  const day = `deepl_chars_${new Date().toISOString().slice(0, 10)}`;
  await env.DB.prepare("INSERT INTO meta (key, value) VALUES (?, '12000')").bind(day).run();
  const original = globalThis.fetch;
  globalThis.fetch = deeplFetch(calls);
  try {
    const body = await (await worker.fetch(request("/v1/markets?window=all&lang=zh-HK&q=bitcoin"), env)).json();
    assert.equal(body.markets[0].titleZh, undefined);
    assert.equal(calls.length, 0);
    assert.equal(calls.some((call) => JSON.stringify(call.body || {}).includes("bitcoin") && JSON.stringify(call.body).includes("q=")), false);
  } finally {
    globalThis.fetch = original;
  }
});
