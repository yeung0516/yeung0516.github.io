import assert from "node:assert/strict";
import test from "node:test";
import { classifyKalshiUnopenedEvent } from "../src/classify.js";
import worker from "../src/index.js";
import { billedSourceLength, skeletonize } from "../src/skeleton.js";
import { saveIdentities } from "../src/store.js";
import { DAILY_CHAR_CAP, MONTHLY_CHAR_CAP } from "../src/translate.js";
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
    assert.equal(calls[0].body.tag_handling, "xml");
    assert.equal(calls[0].authorization, "DeepL-Auth-Key test-only-key");
    const template = skeletonize("Will bitcoin close above 100000");
    assert.deepEqual(calls[0].body.text.sort(), ["Crypto", template.template]);
    assert.equal(calls[0].body.text.some((text) => text.includes("100000")), false);
    assert.equal(JSON.stringify(first).includes("translationPending"), false);
    const month = `deepl_chars_${new Date().toISOString().slice(0, 7)}`;
    const spent = await env.DB.prepare("SELECT value FROM meta WHERE key = ?").bind(month).first();
    assert.equal(Number(spent.value), billedSourceLength(template.template) + "Crypto".length);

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
    const spent = await env.DB.prepare("SELECT COALESCE(SUM(CAST(value AS INTEGER)), 0) AS n FROM meta WHERE key LIKE 'deepl_chars_%'").bind().first();
    assert.equal(Number(spent.n), 0);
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

test("the monthly ceiling is 300000 and does not reserve past it", async () => {
  assert.equal(MONTHLY_CHAR_CAP, 300000);
  assert.equal(DAILY_CHAR_CAP, 12000);
  const month = `deepl_chars_${new Date().toISOString().slice(0, 7)}`;
  const original = globalThis.fetch;

  const blocked = [];
  const tooClose = createEnv({ DEEPL_API_KEY: "test-only-key" });
  await seed(tooClose);
  await tooClose.DB.prepare("INSERT INTO meta (key, value) VALUES (?, '299995')").bind(month).run();
  globalThis.fetch = deeplFetch(blocked);
  try {
    const body = await (await worker.fetch(request("/v1/markets?window=all&lang=zh-HK"), tooClose)).json();
    assert.equal(body.markets[0].titleZh, undefined);
    assert.equal(body.markets[0].categoryZh, undefined);
    assert.equal(blocked.length, 0);
    const row = await tooClose.DB.prepare("SELECT value FROM meta WHERE key = ?").bind(month).first();
    assert.equal(row.value, "299995");
  } finally {
    globalThis.fetch = original;
  }

  const calls = [];
  const roomForCategory = createEnv({ DEEPL_API_KEY: "test-only-key" });
  await seed(roomForCategory);
  await roomForCategory.DB.prepare("INSERT INTO meta (key, value) VALUES (?, '299994')").bind(month).run();
  globalThis.fetch = deeplFetch(calls);
  try {
    const body = await (await worker.fetch(request("/v1/markets?window=all&lang=zh-HK"), roomForCategory)).json();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body.text, ["Crypto"]);
    assert.equal(body.markets[0].titleZh, undefined);
    assert.equal(body.markets[0].categoryZh, "譯：Crypto");
    const row = await roomForCategory.DB.prepare("SELECT value FROM meta WHERE key = ?").bind(month).first();
    assert.equal(Number(row.value), 300000);
  } finally {
    globalThis.fetch = original;
  }
});

test("the same sentence is translated once and each name is translated", async () => {
  const calls = [];
  const env = createEnv({ DEEPL_API_KEY: "test-only-key" });
  const rows = ["Spurs (Trinity) wins", "Philadelphia (Marlon) wins"].map((title, index) => {
    const row = classifyKalshiUnopenedEvent({
      event_ticker: `KXNAME-${index}`,
      series_ticker: "KXNAME",
      title,
      category: "Sports",
    }, { frequency: "one_off", category: "Sports" });
    row.listedAt = new Date().toISOString();
    row.openAt = new Date().toISOString();
    row.closeAt = new Date(Date.now() + 10 * 86400000).toISOString();
    return row;
  });
  await saveIdentities(env.DB, rows, new Date().toISOString(), 1);
  const original = globalThis.fetch;
  globalThis.fetch = deeplFetch(calls);
  try {
    const body = await (await worker.fetch(request("/v1/markets?window=all&lang=zh-HK"), env)).json();
    assert.equal(calls.length, 1);
    const sent = calls[0].body.text;
    assert.equal(sent.filter((text) => text.includes("wins")).length, 1);
    assert.equal(sent.includes("Spurs"), true);
    assert.equal(sent.includes("Philadelphia"), true);
    assert.equal(sent.includes("Trinity"), true);
    assert.equal(sent.includes("Marlon"), true);
    assert.equal(sent.includes("Spurs (Trinity) wins"), false);
    const byTitle = new Map(body.markets.map((market) => [market.title, market.titleZh]));
    assert.match(byTitle.get("Spurs (Trinity) wins"), /譯：Spurs/);
    assert.match(byTitle.get("Spurs (Trinity) wins"), /譯：Trinity/);
    assert.match(byTitle.get("Philadelphia (Marlon) wins"), /譯：Philadelphia/);
    assert.match(byTitle.get("Philadelphia (Marlon) wins"), /譯：Marlon/);

    await worker.fetch(request("/v1/markets?window=all&lang=zh-HK"), env);
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test("new titles show Chinese dates and translate a parenthetical nickname", async () => {
  const calls = [];
  const env = createEnv({ DEEPL_API_KEY: "test-only-key" });
  const rows = [
    "Will the 45Z clean fuel credit be extended before Jul 1, 2030?",
    "Will US existing home sales for December 2026 be above 3.80M?",
    "Dallas (Speed) wins",
  ].map((title, index) => {
    const row = classifyKalshiUnopenedEvent({
      event_ticker: `KXDATE-${index}`,
      series_ticker: "KXDATE",
      title,
      category: "Economics",
    }, { frequency: "one_off", category: "Economics" });
    row.listedAt = new Date().toISOString();
    row.openAt = new Date().toISOString();
    row.closeAt = new Date(Date.now() + 10 * 86400000).toISOString();
    return row;
  });
  await saveIdentities(env.DB, rows, new Date().toISOString(), 1);
  const original = globalThis.fetch;
  globalThis.fetch = deeplFetch(calls);
  try {
    const body = await (await worker.fetch(request("/v1/markets?window=all&lang=zh-HK"), env)).json();
    const byTitle = new Map(body.markets.map((market) => [market.title, market.titleZh]));
    const credit = byTitle.get("Will the 45Z clean fuel credit be extended before Jul 1, 2030?");
    const sales = byTitle.get("Will US existing home sales for December 2026 be above 3.80M?");
    const speed = byTitle.get("Dallas (Speed) wins");
    assert.match(credit, /2030年7月1日/);
    assert.equal(credit.includes("Jul"), false);
    assert.match(sales, /2026年12月/);
    assert.equal(sales.includes("December"), false);
    assert.match(speed, /譯：Speed/);
    assert.equal(speed.includes("(Speed)"), false);
    const sent = calls.flatMap((call) => call.body.text).join("\n");
    assert.equal(sent.includes("Jul 1, 2030"), false);
    assert.equal(sent.includes("December 2026"), false);
    assert.equal(sent.includes("\nSpeed") || sent.split("\n").includes("Speed") || sent.includes("Speed"), true);
  } finally {
    globalThis.fetch = original;
  }
});

test("a counter stored as 2265.0 still reserves new characters", async () => {
  const calls = [];
  const env = createEnv({ DEEPL_API_KEY: "test-only-key" });
  await seed(env);
  const month = `deepl_chars_${new Date().toISOString().slice(0, 7)}`;
  const day = `deepl_chars_${new Date().toISOString().slice(0, 10)}`;
  await env.DB.prepare("INSERT INTO meta (key, value) VALUES (?, '2265.0')").bind(month).run();
  await env.DB.prepare("INSERT INTO meta (key, value) VALUES (?, '2265.0')").bind(day).run();
  const original = globalThis.fetch;
  globalThis.fetch = deeplFetch(calls);
  try {
    const body = await (await worker.fetch(request("/v1/markets?window=all&lang=zh-HK"), env)).json();
    assert.equal(calls.length, 1);
    assert.equal(body.markets[0].titleZh, "譯：Will bitcoin close above 100000");
    const template = skeletonize("Will bitcoin close above 100000");
    const added = billedSourceLength(template.template) + "Crypto".length;
    const monthRow = await env.DB.prepare("SELECT value FROM meta WHERE key = ?").bind(month).first();
    const dayRow = await env.DB.prepare("SELECT value FROM meta WHERE key = ?").bind(day).first();
    assert.equal(Number(monthRow.value), 2265 + added);
    assert.equal(Number(dayRow.value), 2265 + added);
    assert.equal(String(monthRow.value).endsWith(".0"), false);
  } finally {
    globalThis.fetch = original;
  }

  const failed = [];
  const blocked = createEnv({ DEEPL_API_KEY: "test-only-key" });
  await seed(blocked);
  await blocked.DB.prepare("INSERT INTO meta (key, value) VALUES (?, '2265.0')").bind(month).run();
  await blocked.DB.prepare("INSERT INTO meta (key, value) VALUES (?, '2265.0')").bind(day).run();
  globalThis.fetch = async () => new Response("no", { status: 456 });
  try {
    const body = await (await worker.fetch(request("/v1/markets?window=all&lang=zh-HK"), blocked)).json();
    assert.equal(body.markets[0].titleZh, undefined);
    const monthRow = await blocked.DB.prepare("SELECT value FROM meta WHERE key = ?").bind(month).first();
    const dayRow = await blocked.DB.prepare("SELECT value FROM meta WHERE key = ?").bind(day).first();
    assert.equal(Number(monthRow.value), 2265);
    assert.equal(Number(dayRow.value), 2265);
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(failed.length, 0);
});
