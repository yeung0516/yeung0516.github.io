import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import worker from "../src/index.js";

const originalFetch = globalThis.fetch;
const originalCaches = globalThis.caches;
let cachedResponses;

beforeEach(() => {
  cachedResponses = new Map();
  globalThis.caches = {
    default: {
      async match(key) {
        return cachedResponses.get(key.url) || undefined;
      },
      async put(key, response) {
        cachedResponses.set(key.url, response.clone());
      },
    },
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  globalThis.caches = originalCaches;
});

function request(path, init = {}) {
  return new Request(`https://worker.example${path}`, {
    ...init,
    headers: {
      Origin: "https://yeung0516.github.io",
      ...(init.headers || {}),
    },
  });
}

function environment(overrides = {}) {
  return {
    ALLOWED_ORIGIN: "https://yeung0516.github.io",
    DEEPL_API_KEY: "test-only-key",
    ...overrides,
  };
}

function deepLResponse(body, init = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "X-Trace-ID": "trace-123",
      ...(init.headers || {}),
    },
    ...init,
  });
}

test("public config contains only browser-safe values", async () => {
  const response = await worker.fetch(request("/config"), environment({
    DEEPL_API_KEY: "",
    TURNSTILE_SITE_KEY: "public-site-key",
    TURNSTILE_SECRET: "private-secret",
  }), {});
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.configured, false);
  assert.equal(data.turnstileSiteKey, "public-site-key");
  assert.equal(data.maxCharacters, 5000);
  assert.deepEqual(data.defaultTargets, ["YUE", "EN-US"]);
  assert.equal("TURNSTILE_SECRET" in data, false);
});

test("rejects an origin outside the configured Pages origin", async () => {
  const response = await worker.fetch(new Request("https://worker.example/usage", {
    headers: { Origin: "https://example.com" },
  }), environment(), {});

  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { message: "Origin not allowed." });
});

const FORMALITY_PROMPTS = {
  casual: "You are a Hong Kong local translator. Translate the Japanese text into natural, colloquial spoken Hong Kong Cantonese (純正香港口語). Use authentic slang, particles (e.g., 啦, 囉, 嘅, 咩, 唔係掛), and casual tone. Capture the implied meaning, not literal word-for-word. Output ONLY the Cantonese translation.",
  polite: "You are a Hong Kong translator. Translate the Japanese text into polite, natural spoken Cantonese suitable for acquaintances, colleagues, or service contexts (自然得體嘅香港粵語). Preserve Japanese keigo/politeness smoothly without sounding stiff. Output ONLY the Cantonese translation.",
  formal: "You are a professional translator. Translate the Japanese text into formal Standard Written Chinese as used in Hong Kong business and official documents (香港正式書面語). Output ONLY the translation.",
};

function postWording(body, env = environment()) {
  return worker.fetch(request("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }), env, {});
}

function aiEnvironment(run, overrides = {}) {
  return environment({
    AI: { run },
    ...overrides,
  });
}

test("public config reports wording availability without secrets", async () => {
  const response = await worker.fetch(request("/config"), environment({
    AI: { async run() {} },
    DEEPL_API_KEY: "secret-key",
    TURNSTILE_SECRET: "private-secret",
  }), {});
  const data = await response.json();

  assert.equal(data.configured, true);
  assert.equal(data.wording, true);
  assert.equal(data.documents, true);
  assert.deepEqual(data.formalities, ["casual", "polite", "formal"]);
  assert.equal(JSON.stringify(data).includes("secret-key"), false);
  assert.equal(JSON.stringify(data).includes("private-secret"), false);
});

test("maps each formality to its system prompt and disables thinking", async () => {
  const calls = [];
  const env = aiEnvironment(async (model, input) => {
    calls.push({ model, input });
    return { choices: [{ message: { content: "譯文" } }] };
  });

  for (const formality of ["casual", "polite", "formal"]) {
    const response = await postWording({ text: "こんにちは", formality }, env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { translation: "譯文" });
  }

  assert.deepEqual(calls.map((call) => call.input.messages[0].content), [
    `${FORMALITY_PROMPTS.casual}\n/no_think`,
    `${FORMALITY_PROMPTS.polite}\n/no_think`,
    `${FORMALITY_PROMPTS.formal}\n/no_think`,
  ]);
  for (const call of calls) {
    assert.equal(call.model, "@cf/qwen/qwen3-30b-a3b-fp8");
    assert.equal(call.input.messages[0].role, "system");
    assert.deepEqual(call.input.messages[1], { role: "user", content: "こんにちは" });
    assert.equal(call.input.chat_template_kwargs.enable_thinking, false);
    assert.match(call.input.messages[0].content, /\/no_think$/);
  }
});

test("returns only the translation and strips think tags", async () => {
  const response = await postWording({ text: "ありがとう", formality: "casual" }, aiEnvironment(async () => ({
    choices: [{
      message: {
        content: "<think>plan slang\nthen answer</think>\n唔該晒",
        reasoning_content: "do not return this",
      },
    }],
    usage: { completion_tokens: 40 },
  })));
  const raw = await response.text();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "application/json; charset=utf-8");
  assert.deepEqual(JSON.parse(raw), { translation: "唔該晒" });
  assert.equal(raw.includes("<think>"), false);
  assert.equal(raw.includes("plan slang"), false);
  assert.equal(raw.includes("do not return this"), false);
  assert.equal(raw.includes("completion_tokens"), false);
});

test("strips an unclosed think block and uses reasoning only when content is empty", async () => {
  const unclosed = await postWording({ text: "はい", formality: "formal" }, aiEnvironment(async () => ({
    response: "<think>still thinking",
  })));
  assert.equal(unclosed.status, 502);
  assert.equal((await unclosed.json()).code, "empty_translation");

  const fallback = await postWording({ text: "はい", formality: "formal" }, aiEnvironment(async () => ({
    choices: [{ message: { content: null, reasoning_content: "<think></think>你好" } }],
  })));
  assert.deepEqual(await fallback.json(), { translation: "你好" });
});

test("rejects invalid wording requests before calling the model", async () => {
  let runs = 0;
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    throw new Error("DeepL should not be called");
  };
  const env = aiEnvironment(async () => {
    runs += 1;
    return { response: "should not run" };
  });

  const cases = [
    [{ text: "   ", formality: "casual" }, "invalid_text"],
    [{ text: "x".repeat(5001), formality: "casual" }, "text_too_long"],
    [{ text: "こんにちは", formality: "Casual" }, "invalid_formality"],
    [{ text: "こんにちは" }, "invalid_formality"],
    [{ formality: "polite" }, "invalid_text"],
  ];

  for (const [body, code] of cases) {
    const response = await postWording(body, env);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, code);
  }

  const invalidJson = await worker.fetch(request("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{",
  }), env, {});
  assert.equal((await invalidJson.json()).code, "invalid_json");

  const wrongType = await worker.fetch(request("/api/translate", {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: "こんにちは",
  }), env, {});
  assert.equal((await wrongType.json()).code, "invalid_content_type");
  assert.equal(runs, 0);
  assert.equal(fetchCount, 0);
});

test("wording translation does not require or call DeepL", async () => {
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    throw new Error("DeepL should not be called");
  };
  const response = await postWording({ text: "おはよう", formality: "polite" }, aiEnvironment(async () => ({
    response: "早晨",
  }), { DEEPL_API_KEY: "" }));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { translation: "早晨" });
  assert.equal(fetchCount, 0);
});

test("requires Turnstile for wording translation when its server secret is configured", async () => {
  let runs = 0;
  const response = await postWording({ text: "こんにちは", formality: "casual" }, aiEnvironment(async () => {
    runs += 1;
    return { response: "你好" };
  }, { TURNSTILE_SECRET: "turnstile-secret" }));

  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "turnstile_required");
  assert.equal(runs, 0);
});

test("allows the GitHub Pages origin on wording translation", async () => {
  const response = await postWording({ text: "こんにちは", formality: "casual" }, aiEnvironment(async () => ({
    response: "你好",
  })));

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://yeung0516.github.io");
  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "GET,POST,OPTIONS");
  assert.equal(response.headers.get("Vary"), "Origin");
});

test("preflight allows wording translation from GitHub Pages", async () => {
  const response = await worker.fetch(request("/api/translate", { method: "OPTIONS" }), environment(), {});

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://yeung0516.github.io");
  assert.match(response.headers.get("Access-Control-Allow-Methods"), /POST/);
  assert.match(response.headers.get("Access-Control-Allow-Headers"), /Content-Type/);
});

test("rejects wording translation from an origin outside GitHub Pages", async () => {
  let runs = 0;
  const response = await worker.fetch(new Request("https://worker.example/api/translate", {
    method: "POST",
    headers: {
      Origin: "https://example.com",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text: "こんにちは", formality: "casual" }),
  }), aiEnvironment(async () => {
    runs += 1;
    return { response: "你好" };
  }), {});

  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { message: "Origin not allowed." });
  assert.equal(runs, 0);
});

test("returns a service error when the AI binding is missing or fails", async () => {
  const missing = await postWording({ text: "こんにちは", formality: "casual" }, environment({ AI: undefined }));
  assert.equal(missing.status, 503);
  assert.equal((await missing.json()).code, "ai_not_configured");

  const failed = await postWording({ text: "こんにちは", formality: "casual" }, aiEnvironment(async () => {
    throw new Error("model unavailable");
  }));
  const failedBody = await failed.json();
  assert.equal(failed.status, 502);
  assert.equal(failedBody.code, "ai_failed");
  assert.equal(failedBody.message.includes("model unavailable"), false);
});

test("returns DeepL quota exhaustion for document status without retrying", async () => {
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return deepLResponse({ message: "Quota exceeded" }, {
      status: 456,
      headers: { "X-Trace-ID": "quota-trace" },
    });
  };

  const response = await worker.fetch(request("/document/status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ documentId: "ID123", documentKey: "KEY123" }),
  }), environment(), {});
  const data = await response.json();

  assert.equal(response.status, 456);
  assert.equal(data.code, "quota_exhausted");
  assert.deepEqual(data.traceIds, ["quota-trace"]);
  assert.equal(fetchCount, 1);
});

test("normalizes usage into remaining characters and exposes reset only when DeepL provides it", async () => {
  globalThis.fetch = async () => deepLResponse({
    character_count: 125000,
    character_limit: 500000,
  });

  const response = await worker.fetch(request("/usage"), environment(), {});
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.characterCount, 125000);
  assert.equal(data.characterLimit, 500000);
  assert.equal(data.remaining, 375000);
  assert.equal(data.startTime, null);
  assert.equal(data.endTime, null);
});

test("returns only usable DeepL text targets and caches language metadata", async () => {
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return deepLResponse([
      { lang: "en", name: "English", usable_as_source: true, usable_as_target: false, status: "stable" },
      { lang: "zh-Hant", name: "Chinese (Traditional)", usable_as_target: true, status: "stable" },
    ]);
  };

  const first = await worker.fetch(request("/languages"), environment(), {});
  const firstData = await first.json();
  const second = await worker.fetch(request("/languages"), environment(), {});
  const secondData = await second.json();

  assert.equal(first.status, 200);
  assert.deepEqual(firstData.languages, [{
    code: "ZH-HANT",
    name: "Chinese (Traditional)",
    status: "stable",
  }]);
  assert.deepEqual(secondData.languages, firstData.languages);
  assert.equal(fetchCount, 1);
});

test("uploads each distinct document target once and preserves partial failures", async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const target = init.body.get("target_lang");
    if (target === "YUE") return deepLResponse({ message: "Unsupported target" }, { status: 400 });
    return deepLResponse({ document_id: "ABC123", document_key: "SECRET123" });
  };
  const form = new FormData();
  form.append("file", new Blob(["hello"], { type: "text/plain" }), "sample.txt");
  form.append("targets", "YUE");
  form.append("targets", "EN-US");
  const response = await worker.fetch(request("/document", { method: "POST", body: form }), environment(), {});
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(data.jobs, [{ target: "EN-US", documentId: "ABC123", documentKey: "SECRET123" }]);
  assert.equal(data.failures[0].target, "YUE");
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://api-free.deepl.com/v2/document");
  assert.equal(calls[0].init.headers.Authorization, "DeepL-Auth-Key test-only-key");
  assert.equal("Content-Type" in calls[0].init.headers, false);
  assert.equal(calls[0].init.body.get("file").name, "sample.txt");
});

test("rejects invalid files and requires Turnstile for document uploads", async () => {
  let fetchCount = 0;
  globalThis.fetch = async () => { fetchCount += 1; return deepLResponse({}); };
  const invalid = new FormData();
  invalid.append("file", new Blob(["data"]), "file.exe");
  invalid.append("targets", "EN-US");
  const rejected = await worker.fetch(request("/document", { method: "POST", body: invalid }), environment(), {});
  assert.equal((await rejected.json()).code, "invalid_document");
  const valid = new FormData();
  valid.append("file", new Blob(["data"]), "file.pdf");
  valid.append("targets", "EN-US");
  const verification = await worker.fetch(request("/document", { method: "POST", body: valid }), environment({ TURNSTILE_SECRET: "secret" }), {});
  assert.equal((await verification.json()).code, "turnstile_required");
  assert.equal(fetchCount, 0);
});

test("proxies document status and binary result with document credentials", async () => {
  const paths = [];
  globalThis.fetch = async (url, init) => {
    paths.push(String(url));
    assert.deepEqual(JSON.parse(init.body), { document_key: "KEY123" });
    if (String(url).endsWith("/result")) return new Response(new Uint8Array([0, 1, 255]), { headers: { "Content-Type": "application/pdf" } });
    return deepLResponse({ status: "done" });
  };
  const init = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documentId: "ID123", documentKey: "KEY123" }) };
  const status = await worker.fetch(request("/document/status", init), environment(), {});
  assert.equal((await status.json()).status, "done");
  const result = await worker.fetch(request("/document/result", init), environment(), {});
  assert.equal(result.headers.get("Content-Type"), "application/pdf");
  assert.deepEqual([...new Uint8Array(await result.arrayBuffer())], [0, 1, 255]);
  assert.deepEqual(paths, ["https://api-free.deepl.com/v2/document/ID123", "https://api-free.deepl.com/v2/document/ID123/result"]);
});

test("uses a separate cache for document languages", async () => {
  const paths = [];
  globalThis.fetch = async (url) => { paths.push(String(url)); return deepLResponse([{ lang: "EN-US", name: "English", usable_as_target: true }]); };
  await worker.fetch(request("/languages"), environment(), {});
  await worker.fetch(request("/languages?resource=translate_document"), environment(), {});
  assert.deepEqual(paths, ["https://api-free.deepl.com/v3/languages?resource=translate_text", "https://api-free.deepl.com/v3/languages?resource=translate_document"]);
});

test("enforces format-specific limits before calling DeepL", async () => {
  let fetchCount = 0;
  globalThis.fetch = async () => { fetchCount += 1; return deepLResponse({}); };
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(1024 * 1024 + 1)]), "large.txt");
  form.append("targets", "EN-US");
  const response = await worker.fetch(request("/document", { method: "POST", body: form }), environment(), {});
  assert.equal((await response.json()).code, "invalid_document");
  assert.equal(fetchCount, 0);
});

test("accepts PNG image uploads and rejects images above DeepL's 3 MB limit", async () => {
  let fetchCount = 0;
  globalThis.fetch = async (_url, init) => {
    fetchCount += 1;
    assert.equal(init.body.get("file").name, "photo.png");
    assert.equal(init.body.get("target_lang"), "YUE");
    return deepLResponse({ document_id: "PHOTO123", document_key: "KEY123" });
  };
  const valid = new FormData();
  valid.append("file", new Blob(["image"], { type: "image/png" }), "photo.png");
  valid.append("targets", "YUE");
  const result = await worker.fetch(request("/document", { method: "POST", body: valid }), environment(), {});
  assert.equal((await result.json()).jobs[0].target, "YUE");
  const oversized = new FormData();
  oversized.append("file", new Blob([new Uint8Array(3 * 1024 * 1024 + 1)], { type: "image/png" }), "photo.png");
  oversized.append("targets", "YUE");
  const rejected = await worker.fetch(request("/document", { method: "POST", body: oversized }), environment(), {});
  assert.equal((await rejected.json()).code, "invalid_document");
  assert.equal(fetchCount, 1);
});

test("does not retry a document upload after an upstream failure", async () => {
  let fetchCount = 0;
  globalThis.fetch = async () => { fetchCount += 1; return deepLResponse({ message: "Unavailable" }, { status: 503 }); };
  const form = new FormData();
  form.append("file", new Blob(["hello"]), "file.pdf");
  form.append("targets", "EN-US");
  const response = await worker.fetch(request("/document", { method: "POST", body: form }), environment(), {});
  const data = await response.json();
  assert.equal(data.jobs.length, 0);
  assert.equal(data.failures[0].target, "EN-US");
  assert.equal(fetchCount, 1);
});
