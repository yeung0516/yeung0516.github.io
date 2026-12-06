const DEEPL_FREE_ORIGIN = "https://api-free.deepl.com";
const MAX_TEXT_LENGTH = 5000;
const WORDING_MODEL = "@cf/qwen/qwen3-30b-a3b-fp8";
const FORMALITIES = ["casual", "polite", "formal"];
const FORMALITY_PROMPTS = {
  casual: "You are a Hong Kong local translator. Translate the Japanese text into natural, colloquial spoken Hong Kong Cantonese (純正香港口語). Use authentic slang, particles (e.g., 啦, 囉, 嘅, 咩, 唔係掛), and casual tone. Capture the implied meaning, not literal word-for-word. Output ONLY the Cantonese translation.",
  polite: "You are a Hong Kong translator. Translate the Japanese text into polite, natural spoken Cantonese suitable for acquaintances, colleagues, or service contexts (自然得體嘅香港粵語). Preserve Japanese keigo/politeness smoothly without sounding stiff. Output ONLY the Cantonese translation.",
  formal: "You are a professional translator. Translate the Japanese text into formal Standard Written Chinese as used in Hong Kong business and official documents (香港正式書面語). Output ONLY the translation.",
};
const MAX_TARGETS = 2;
const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const DOCUMENT_EXTENSIONS = new Set(["pdf", "doc", "docx", "pptx", "xlsx", "xlsm", "txt", "html", "htm", "xlf", "xliff", "srt", "odt", "rtf", "png", "jpg", "jpeg"]);
const RETRY_DELAYS_MS = [300, 900];

export default {
  async fetch(request, env, context) {
    const origin = request.headers.get("Origin") || "";
    const allowedOrigin = getAllowedOrigin(origin, env.ALLOWED_ORIGIN);

    if (request.method === "OPTIONS") {
      return origin && !allowedOrigin
        ? json({ message: "Origin not allowed." }, 403, origin, env.ALLOWED_ORIGIN)
        : new Response(null, {
            status: 204,
            headers: corsHeaders(allowedOrigin),
          });
    }

    if (!allowedOrigin) {
      return json({ message: "Origin not allowed." }, 403, "", env.ALLOWED_ORIGIN);
    }

    const url = new URL(request.url);
    try {
      if (url.pathname === "/config" && request.method === "GET") {
        return json({
          configured: Boolean(env.AI) || Boolean(env.DEEPL_API_KEY),
          wording: Boolean(env.AI),
          documents: Boolean(env.DEEPL_API_KEY),
          turnstileSiteKey: env.TURNSTILE_SITE_KEY || "",
          maxCharacters: MAX_TEXT_LENGTH,
          defaultTargets: ["YUE", "EN-US"],
          formalities: FORMALITIES,
        }, 200, allowedOrigin);
      }

      if (url.pathname === "/api/translate" && request.method === "POST") {
        return await translateWording(request, env, allowedOrigin);
      }

      if (!env.DEEPL_API_KEY) {
        return json({ message: "Translation service is not configured." }, 503, allowedOrigin);
      }

      if (url.pathname === "/document" && request.method === "POST") {
        return await uploadDocument(request, env, allowedOrigin);
      }

      if ((url.pathname === "/document/status" || url.pathname === "/document/result") && request.method === "POST") {
        return await documentRequest(request, env, allowedOrigin, url.pathname.endsWith("/result"));
      }

      if (url.pathname === "/languages" && request.method === "GET") {
        return await languages(request, env, allowedOrigin);
      }

      if (url.pathname === "/usage" && request.method === "GET") {
        return await usage(request, env, allowedOrigin);
      }

      return json({ message: "Not found." }, 404, allowedOrigin);
    } catch (error) {
      if (error instanceof ApiError) {
        return json(
          { message: error.message, code: error.code, traceIds: error.traceIds },
          error.status,
          allowedOrigin,
          env.ALLOWED_ORIGIN,
          error.headers,
        );
      }

      console.error("Unexpected worker error", error);
      return json({ message: "Translation service is temporarily unavailable." }, 502, allowedOrigin);
    }
  },
};

async function translateWording(request, env, origin) {
  assertContentType(request);
  const body = await readJson(request);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const formality = typeof body.formality === "string" ? body.formality.trim() : "";

  if (!text) {
    throw new ApiError(400, "Enter text to translate.", "invalid_text");
  }
  if ([...text].length > MAX_TEXT_LENGTH) {
    throw new ApiError(400, `Text must be ${MAX_TEXT_LENGTH} characters or fewer.`, "text_too_long");
  }
  if (!FORMALITY_PROMPTS[formality]) {
    throw new ApiError(400, "Formality must be casual, polite, or formal.", "invalid_formality");
  }

  await verifyTurnstile(body.turnstileToken, request, env);

  if (env.RATE_LIMITS) {
    await checkRateLimit(request, env);
  }

  if (!env.AI || typeof env.AI.run !== "function") {
    throw new ApiError(503, "Translation service is not configured.", "ai_not_configured");
  }

  let result;
  try {
    result = await env.AI.run(WORDING_MODEL, {
      messages: [
        { role: "system", content: `${FORMALITY_PROMPTS[formality]}\n/no_think` },
        { role: "user", content: text },
      ],
      chat_template_kwargs: { enable_thinking: false },
      temperature: 0.7,
      top_p: 0.8,
      top_k: 20,
      max_tokens: 4096,
    });
    if (result instanceof Response) {
      result = await result.json();
    }
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    console.error(JSON.stringify({ event: "wording_translate_failed" }));
    throw new ApiError(502, "Translation service is temporarily unavailable.", "ai_failed");
  }

  const translation = translationFromModel(result);
  if (!translation) {
    throw new ApiError(502, "Translation service returned an empty result.", "empty_translation");
  }

  return json({ translation }, 200, origin);
}

function translationFromModel(result) {
  if (typeof result === "string") {
    return stripThink(result);
  }
  const message = result?.choices?.[0]?.message ?? {};
  const candidates = [message.content, result?.response, message.reasoning_content, message.reasoning];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") {
      continue;
    }
    const cleaned = stripThink(candidate);
    if (cleaned) {
      return cleaned;
    }
  }
  return "";
}

function stripThink(text) {
  return String(text)
    .replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, "")
    .replace(/<think\b[^>]*>[\s\S]*$/gi, "")
    .trim();
}

async function uploadDocument(request, env, origin) {
  if (!request.headers.get("Content-Type")?.toLowerCase().startsWith("multipart/form-data")) {
    throw new ApiError(415, "Content-Type must be multipart/form-data.", "invalid_content_type");
  }
  const reader = request.body?.getReader();
  const chunks = [];
  let size = 0;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_DOCUMENT_BYTES + 65536) {
      await reader.cancel();
      throw new ApiError(413, "Document exceeds the 10 MB limit.", "document_too_large");
    }
    chunks.push(value);
  }
  let form;
  try {
    form = await new Response(new Blob(chunks), { headers: { "Content-Type": request.headers.get("Content-Type") } }).formData();
  } catch {
    throw new ApiError(400, "Invalid document upload.", "invalid_document");
  }
  const file = form.get("file");
  const targets = [...new Set(form.getAll("targets"))];
  const extension = typeof file?.name === "string" ? file.name.split(".").pop().toLowerCase() : "";
  const fileLimit = extension === "txt" ? 1024 * 1024 : ["html", "htm"].includes(extension) ? 5 * 1024 * 1024 : extension === "srt" ? 150 * 1024 : ["png", "jpg", "jpeg"].includes(extension) ? 3 * 1024 * 1024 : MAX_DOCUMENT_BYTES;
  if (!(file instanceof Blob) || !file.size || file.size > fileLimit || !DOCUMENT_EXTENSIONS.has(extension)) {
    throw new ApiError(400, "Unsupported or oversized document.", "invalid_document");
  }
  if (!targets.length || targets.length > MAX_TARGETS || targets.some((target) => typeof target !== "string" || !/^[A-Z]{2,3}(?:-[A-Z]{2,4})?$/.test(target))) {
    throw new ApiError(400, "Invalid target languages.", "invalid_targets");
  }
  await verifyTurnstile(form.get("turnstileToken"), request, env);
  if (env.RATE_LIMITS) await checkRateLimit(request, env);

  const results = await Promise.allSettled(targets.map(async (target) => {
    const upload = new FormData();
    upload.append("file", file, file.name);
    upload.append("target_lang", target);
    const result = await deeplRequest(env, "/v2/document", { method: "POST", body: upload }, { retries: false });
    return { target, documentId: result.data.document_id, documentKey: result.data.document_key };
  }));
  return json({
    jobs: results.filter((result) => result.status === "fulfilled").map((result) => result.value),
    failures: results.flatMap((result, index) => result.status === "rejected" ? [{ target: targets[index], message: result.reason?.message || "Upload failed.", code: result.reason?.code }] : []),
  }, 200, origin);
}

async function documentRequest(request, env, origin, download) {
  assertContentType(request);
  const body = await readJson(request);
  if (typeof body.documentId !== "string" || !/^[A-Za-z0-9-]{1,128}$/.test(body.documentId) || typeof body.documentKey !== "string" || !/^[A-Za-z0-9-]{1,256}$/.test(body.documentKey)) {
    throw new ApiError(400, "Invalid document credentials.", "invalid_document");
  }
  const path = `/v2/document/${body.documentId}${download ? "/result" : ""}`;
  if (!download) {
    const result = await deeplRequest(env, path, { method: "POST", body: JSON.stringify({ document_key: body.documentKey }) });
    return json(result.data, 200, origin);
  }
  const response = await fetch(`${DEEPL_FREE_ORIGIN}${path}`, {
    method: "POST",
    headers: { Authorization: `DeepL-Auth-Key ${env.DEEPL_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ document_key: body.documentKey }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(response.status, data.message || "Document download failed.", `deepl_${response.status}`);
  }
  return new Response(response.body, { headers: { ...corsHeaders(origin), "Content-Type": response.headers.get("Content-Type") || "application/octet-stream", "Cache-Control": "no-store" } });
}

async function languages(request, env, origin) {
  const cache = caches.default;
  const resource = new URL(request.url).searchParams.get("resource") === "translate_document" ? "translate_document" : "translate_text";
  const cacheKey = new Request(`${request.url.split("?", 1)[0]}?resource=${resource}`, request);
  const cached = await cache.match(cacheKey);
  if (cached) {
    return withCors(cached, origin);
  }

  const result = await deeplRequest(env, `/v3/languages?resource=${resource}`);
  const languages = (Array.isArray(result.data) ? result.data : [])
    .filter((language) => language.usable_as_target)
    .map((language) => ({
      code: String(language.lang).toUpperCase(),
      name: language.name,
      status: language.status,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const response = json({ languages, traceId: result.traceId }, 200, origin);
  response.headers.set("Cache-Control", "public, max-age=86400");
  await cache.put(cacheKey, stripCors(response.clone()));
  return response;
}

async function usage(request, env, origin) {
  const result = await deeplRequest(env, "/v2/usage");
  const characterCount = Number(result.data.character_count || 0);
  const characterLimit = Number(result.data.character_limit || 0);

  return json({
    characterCount,
    characterLimit,
    remaining: Math.max(0, characterLimit - characterCount),
    startTime: result.data.start_time || null,
    endTime: result.data.end_time || null,
    traceId: result.traceId,
  }, 200, origin);
}

async function deeplRequest(env, path, init = {}, options = {}) {
  const requestInit = {
    ...init,
    headers: {
      Authorization: `DeepL-Auth-Key ${env.DEEPL_API_KEY}`,
      Accept: "application/json",
      ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(init.headers || {}),
    },
  };

  let response;
  const retryCount = options.retries === false ? 0 : RETRY_DELAYS_MS.length;
  for (let attempt = 0; attempt <= retryCount; attempt += 1) {
    response = await fetch(`${DEEPL_FREE_ORIGIN}${path}`, {
      ...requestInit,
      signal: AbortSignal.timeout(15000),
    });

    if (response.ok || (response.status !== 429 && response.status < 500 && response.status !== 529)) {
      break;
    }
    if (attempt < retryCount) {
      await delay(RETRY_DELAYS_MS[attempt]);
    }
  }

  const traceId = response.headers.get("X-Trace-ID") || "";
  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok) {
    const message = data.message || data.error?.message || "DeepL request failed.";
    const code = response.status === 456 ? "quota_exhausted" : `deepl_${response.status}`;
    throw new ApiError(response.status, message, code, traceId ? [traceId] : [], retryAfterHeaders(response));
  }

  return { data, traceId };
}

async function verifyTurnstile(token, request, env) {
  if (!env.TURNSTILE_SECRET) {
    return;
  }
  if (typeof token !== "string" || !token) {
    throw new ApiError(400, "Human verification is required.", "turnstile_required");
  }

  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      secret: env.TURNSTILE_SECRET,
      response: token,
      remoteip: request.headers.get("CF-Connecting-IP") || "",
      idempotency_key: crypto.randomUUID(),
    }),
  });
  const result = await response.json();
  if (!result.success) {
    throw new ApiError(403, "Human verification failed. Please try again.", "turnstile_failed");
  }
}

async function checkRateLimit(request, env) {
  const clientKey = await hashIp(request.headers.get("CF-Connecting-IP") || "unknown");
  const bucket = Math.floor(Date.now() / 60000);
  const key = `translate:${clientKey}:${bucket}`;
  const count = Number(await env.RATE_LIMITS.get(key) || 0);
  const limit = Number(env.REQUESTS_PER_MINUTE || 6);
  if (count >= limit) {
    throw new ApiError(429, "Too many translations. Please wait a minute.", "rate_limited", [], { "Retry-After": "60" });
  }
  await env.RATE_LIMITS.put(key, String(count + 1), { expirationTtl: 120 });
}

function assertContentType(request) {
  if (!request.headers.get("Content-Type")?.toLowerCase().includes("application/json")) {
    throw new ApiError(415, "Content-Type must be application/json.", "invalid_content_type");
  }
}

async function readJson(request) {
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > 32768) {
    throw new ApiError(413, "Request body is too large.", "body_too_large");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "Request body must be valid JSON.", "invalid_json");
  }
}

function getAllowedOrigin(origin, configuredOrigins) {
  const allowed = String(configuredOrigins || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return allowed.includes(origin) ? origin : "";
}

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin || "null",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(data, status = 200, origin = "", configuredOrigin = "", headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(origin),
      ...headers,
    },
  });
}

function withCors(response, origin) {
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", origin || "null");
  headers.set("Vary", "Origin");
  return new Response(response.body, { status: response.status, headers });
}

function stripCors(response) {
  const headers = new Headers(response.headers);
  headers.delete("Access-Control-Allow-Origin");
  headers.delete("Vary");
  return new Response(response.body, { status: response.status, headers });
}

function retryAfterHeaders(response) {
  const value = response.headers.get("Retry-After");
  return value ? { "Retry-After": value } : {};
}

async function hashIp(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].slice(0, 12).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

class ApiError extends Error {
  constructor(status, message, code = "request_failed", traceIds = [], headers = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.traceIds = traceIds;
    this.headers = headers;
  }
}
