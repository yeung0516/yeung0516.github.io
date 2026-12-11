// Market titles and categories, translated once with the DeepL Free key
// already used by yeung0516-translator (secret name DEEPL_API_KEY).
// ZH-HANT is written Traditional Chinese. DeepL does not support the
// formality feature for ZH-HANT or YUE; prefer_more asks for formal
// language where DeepL has it and is ignored otherwise, instead of
// failing the request. A short context string asks for formal Hong Kong
// written Chinese.

const DEEPL_TRANSLATE_URL = "https://api-free.deepl.com/v2/translate";
export const TARGET_LANG = "ZH-HANT";
const DAILY_CHAR_CAP = 12000;
const MONTHLY_CHAR_CAP = 400000;
const MAX_TEXTS_PER_REQUEST = 30;
const MAX_CHARS_PER_REQUEST = 4000;
const MAX_TEXT_CHARS = 400;

function normalizeText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function alreadyChinese(text) {
  return /[\u3400-\u9fff]/.test(text) && !/[A-Za-z]/.test(text);
}

async function sourceHash(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${TARGET_LANG}\n${text}`));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function readCounter(db, key) {
  const row = await db.prepare("SELECT value FROM meta WHERE key = ?").bind(key).first();
  const number = Number(row?.value || 0);
  return Number.isFinite(number) ? number : 0;
}

async function addCounter(db, key, amount) {
  await db.prepare(`
    INSERT INTO meta (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = CAST(value AS INTEGER) + ?
  `).bind(key, String(amount), amount).run();
}

function budgetKeys(now) {
  const iso = now.toISOString();
  return { day: `deepl_chars_${iso.slice(0, 10)}`, month: `deepl_chars_${iso.slice(0, 7)}` };
}

async function loadCached(db, hashes) {
  const found = new Map();
  for (let i = 0; i < hashes.length; i += 40) {
    const slice = hashes.slice(i, i + 40);
    const result = await db.prepare(
      `SELECT source_hash, translated_text FROM translations WHERE target_lang = ? AND source_hash IN (${slice.map(() => "?").join(",")})`,
    ).bind(TARGET_LANG, ...slice).all();
    const rows = Array.isArray(result?.results) ? result.results : [];
    for (const row of rows) found.set(row.source_hash, row.translated_text);
  }
  return found;
}

async function storeTranslations(db, rows, nowIso) {
  if (!rows.length) return 0;
  const statements = rows.map((row) => db.prepare(`
    INSERT OR IGNORE INTO translations (
      source_hash, target_lang, source_text, translated_text, characters, created_at
    ) VALUES (?, ?, ?, ?, ?, ?)
  `).bind(row.hash, TARGET_LANG, row.source, row.translated, row.characters, nowIso));
  let changed = 0;
  if (typeof db.batch === "function") {
    for (let i = 0; i < statements.length; i += 40) {
      const results = await db.batch(statements.slice(i, i + 40));
      for (const result of results || []) changed += Number(result?.meta?.changes ?? result?.changes ?? 0);
    }
    return changed;
  }
  for (const statement of statements) {
    const result = await statement.run();
    changed += Number(result?.meta?.changes ?? result?.changes ?? 0);
  }
  return changed;
}

async function deeplTranslate(env, texts, fetchImpl) {
  const send = async (body) => {
    const response = await fetchImpl(DEEPL_TRANSLATE_URL, {
      method: "POST",
      headers: {
        Authorization: `DeepL-Auth-Key ${env.DEEPL_API_KEY}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    return response;
  };
  const base = {
    text: texts,
    target_lang: TARGET_LANG,
    formality: "prefer_more",
    preserve_formatting: true,
    context: "Formal written Traditional Chinese as used in Hong Kong, for a prediction-market title or category.",
  };
  let response = await send(base);
  if (response.status === 400) {
    const { context, ...withoutContext } = base;
    response = await send(withoutContext);
  }
  if (!response.ok) return null;
  const data = await response.json();
  const translated = Array.isArray(data?.translations) ? data.translations : [];
  if (translated.length !== texts.length) return null;
  return translated.map((item) => (typeof item?.text === "string" ? item.text.trim() : ""));
}

export async function localizeMarkets(env, markets, options = {}) {
  if (!env?.DEEPL_API_KEY || !env?.DB || !Array.isArray(markets) || !markets.length) return markets;
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now instanceof Date ? options.now : new Date();
  try {
    const wanted = [];
    const seen = new Set();
    const push = (value) => {
      const text = normalizeText(value);
      if (!text || text.length > MAX_TEXT_CHARS || seen.has(text)) return;
      seen.add(text);
      wanted.push(text);
    };
    for (const market of markets) push(market.category);
    for (const market of markets) push(market.title);

    const hashed = await Promise.all(wanted.map(async (text) => ({ text, hash: await sourceHash(text) })));
    const cached = await loadCached(env.DB, hashed.map((item) => item.hash));
    const resolved = new Map();
    const missing = [];
    for (const item of hashed) {
      if (cached.has(item.hash)) resolved.set(item.text, cached.get(item.hash));
      else missing.push(item);
    }

    const keys = budgetKeys(now);
    const dayUsed = await readCounter(env.DB, keys.day);
    const monthUsed = await readCounter(env.DB, keys.month);
    let room = Math.min(DAILY_CHAR_CAP - dayUsed, MONTHLY_CHAR_CAP - monthUsed, MAX_CHARS_PER_REQUEST);
    const toCall = [];
    const passthrough = [];
    for (const item of missing) {
      if (alreadyChinese(item.text)) {
        passthrough.push({ ...item, translated: item.text, characters: 0 });
        resolved.set(item.text, item.text);
        continue;
      }
      if (toCall.length >= MAX_TEXTS_PER_REQUEST || room < item.text.length) continue;
      toCall.push(item);
      room -= item.text.length;
    }

    if (toCall.length) {
      const translated = await deeplTranslate(env, toCall.map((item) => item.text), fetchImpl);
      if (translated) {
        const billed = toCall.reduce((sum, item) => sum + item.text.length, 0);
        const stored = [];
        translated.forEach((text, index) => {
          if (!text) return;
          const item = toCall[index];
          resolved.set(item.text, text);
          stored.push({ ...item, source: item.text, translated: text, characters: item.text.length });
        });
        await storeTranslations(env.DB, stored, now.toISOString());
        if (stored.length) {
          await addCounter(env.DB, keys.day, billed);
          await addCounter(env.DB, keys.month, billed);
        }
      }
    }
    if (passthrough.length) await storeTranslations(env.DB, passthrough.map((item) => ({ ...item, source: item.text })), now.toISOString());

    return markets.map((market) => {
      const title = normalizeText(market.title);
      const category = normalizeText(market.category);
      const next = { ...market };
      if (resolved.has(title)) next.titleZh = resolved.get(title);
      if (category && resolved.has(category)) next.categoryZh = resolved.get(category);
      return next;
    });
  } catch (error) {
    console.log(JSON.stringify({ event: "translate_failed", message: String(error?.message || "error").slice(0, 160) }));
    return markets;
  }
}
