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

test("rejects oversized and invalid translation requests before DeepL", async () => {
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    throw new Error("DeepL should not be called");
  };

  const response = await worker.fetch(request("/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "x".repeat(5001), targets: ["EN-US"] }),
  }), environment(), {});

  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "text_too_long");
  assert.equal(fetchCount, 0);
});

test("requires Turnstile when its server secret is configured", async () => {
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return deepLResponse({});
  };

  const response = await worker.fetch(request("/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "Hello", targets: ["EN-US"] }),
  }), environment({ TURNSTILE_SECRET: "turnstile-secret" }), {});

  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "turnstile_required");
  assert.equal(fetchCount, 0);
});

test("accepts current three-letter DeepL target codes", async () => {
  let requestedTarget = "";
  globalThis.fetch = async (_url, init) => {
    requestedTarget = JSON.parse(init.body).target_lang;
    return deepLResponse({
      translations: [{ detected_source_language: "EN", text: "你好", billed_characters: 5 }],
    });
  };

  const response = await worker.fetch(request("/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "Hello", targets: ["YUE"] }),
  }), environment(), {});

  assert.equal(response.status, 200);
  assert.equal(requestedTarget, "YUE");
});

test("translates both targets with DeepL and preserves source auto-detection", async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const body = JSON.parse(init.body);
    const text = body.target_lang === "EN-US" ? "Hello" : "你好";
    return deepLResponse({
      translations: [{
        detected_source_language: "ZH",
        text,
        billed_characters: 2,
      }],
    });
  };

  const response = await worker.fetch(request("/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "你好", targets: ["EN-US", "ZH-HANT"] }),
  }), environment(), {});
  const data = await response.json();

  assert.equal(response.status, 200);
  assert.equal(data.detectedSourceLanguage, "ZH");
  assert.deepEqual(data.translations.map((item) => item.target), ["EN-US", "ZH-HANT"]);
  assert.equal(data.translations[1].text, "你好");
  assert.equal(calls.length, 2);
  for (const call of calls) {
    const body = JSON.parse(call.init.body);
    assert.equal("source_lang" in body, false);
    assert.equal(call.init.headers.Authorization, "DeepL-Auth-Key test-only-key");
    assert.equal(call.url, "https://api-free.deepl.com/v2/translate");
  }
});

test("translates source lines as aligned bilingual segments in one request per language", async () => {
  const calls = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    return deepLResponse({ translations: body.text.map((line) => ({ text: `${body.target_lang}:${line}`, detected_source_language: "EN" })) });
  };
  const response = await worker.fetch(request("/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "First line\nSecond line", targets: ["YUE", "EN-US"] }),
  }), environment(), {});
  const data = await response.json();
  assert.deepEqual(calls[0].text, ["First line", "Second line"]);
  assert.equal(calls[0].context, "First line\nSecond line");
  assert.deepEqual(data.translations[0].segments, ["YUE:First line", "YUE:Second line"]);
  assert.equal(data.translations[1].text, "EN-US:First line\nEN-US:Second line");
  assert.equal(calls.length, 2);
});

test("keeps multi-line translations within DeepL's 50-text request limit", async () => {
  let submitted;
  globalThis.fetch = async (_url, init) => {
    submitted = JSON.parse(init.body).text;
    return deepLResponse({ translations: submitted.map((text) => ({ text })) });
  };
  const text = Array.from({ length: 60 }, (_, index) => `Line ${index + 1}`).join("\n");
  const response = await worker.fetch(request("/translate", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, targets: ["EN-US"] }),
  }), environment(), {});
  const result = await response.json();
  assert.equal(submitted.length, 50);
  assert.equal(submitted[49], Array.from({ length: 11 }, (_, index) => `Line ${index + 50}`).join("\n"));
  assert.equal(result.translations[0].segments.length, 50);
});

test("returns DeepL quota exhaustion without retrying", async () => {
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return deepLResponse({ message: "Quota exceeded" }, {
      status: 456,
      headers: { "X-Trace-ID": "quota-trace" },
    });
  };

  const response = await worker.fetch(request("/translate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "Hello", targets: ["EN-US"] }),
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
