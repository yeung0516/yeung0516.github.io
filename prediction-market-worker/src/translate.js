// Market titles and categories, translated with the DeepL Free key already
// used by yeung0516-translator (secret name DEEPL_API_KEY). ZH-HANT is
// written Traditional Chinese. DeepL does not support formality for ZH-HANT;
// prefer_more asks for formal language where DeepL has it and is ignored
// otherwise. A short context string asks for formal Hong Kong written Chinese.
//
// DeepL bills every source character. The same sentence with a new number or
// a new name is not a new sentence: those slots are copied into the Chinese
// line, and each distinct wording pattern is stored once. The monthly ceiling
// is reserved in D1 before the call, so uncached filter combinations cannot
// spend past it. DeepL API Free is 500,000 characters a month for the whole
// key. This Worker stops at 300,000 and leaves the rest for the document
// translator. It does not read that Worker's usage.

import { applyTranslation, billedSourceLength, markersIntact, skeletonize } from "./skeleton.js";

const DEEPL_TRANSLATE_URL = "https://api-free.deepl.com/v2/translate";
export const TARGET_LANG = "ZH-HANT";
export const DAILY_CHAR_CAP = 12000;
export const MONTHLY_CHAR_CAP = 300000;
const MAX_TEXTS_PER_REQUEST = 50;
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

async function ensureCounter(db, key) {
  await db.prepare(
    "INSERT INTO meta (key, value) VALUES (?, '0') ON CONFLICT(key) DO NOTHING",
  ).bind(key).run();
}

function changed(result) {
  return Number(result?.meta?.changes ?? result?.changes ?? 0);
}

async function compareAndSwap(db, key, from, to) {
  const result = await db.prepare(
    "UPDATE meta SET value = ? WHERE key = ? AND value = ?",
  ).bind(to, key, from).run();
  return changed(result) === 1;
}

function budgetKeys(now) {
  const iso = now.toISOString();
  return { day: `deepl_chars_${iso.slice(0, 10)}`, month: `deepl_chars_${iso.slice(0, 7)}` };
}

async function reserveBudget(db, keys, amount) {
  if (amount <= 0) return true;
  await ensureCounter(db, keys.day);
  await ensureCounter(db, keys.month);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const month = await readCounter(db, keys.month);
    const day = await readCounter(db, keys.day);
    if (month + amount > MONTHLY_CHAR_CAP || day + amount > DAILY_CHAR_CAP) return false;
    const monthOk = await compareAndSwap(db, keys.month, String(month), String(month + amount));
    if (!monthOk) continue;
    const dayOk = await compareAndSwap(db, keys.day, String(day), String(day + amount));
    if (dayOk) return true;
    await compareAndSwap(db, keys.month, String(month + amount), String(month));
  }
  return false;
}

async function addSpent(db, keys, amount) {
  if (amount <= 0) return;
  for (const key of [keys.day, keys.month]) {
    await ensureCounter(db, key);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const current = await readCounter(db, key);
      if (await compareAndSwap(db, key, String(current), String(current + amount))) break;
    }
  }
}

async function releaseBudget(db, keys, amount) {
  if (amount <= 0) return;
  for (const key of [keys.day, keys.month]) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const current = await readCounter(db, key);
      const next = Math.max(0, current - amount);
      if (next === current) break;
      if (await compareAndSwap(db, key, String(current), String(next))) break;
    }
  }
}

async function loadCached(db, hashes) {
  const found = new Map();
  const unique = [...new Set(hashes)];
  for (let i = 0; i < unique.length; i += 40) {
    const slice = unique.slice(i, i + 40);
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
  let changedRows = 0;
  if (typeof db.batch === "function") {
    for (let i = 0; i < statements.length; i += 40) {
      const results = await db.batch(statements.slice(i, i + 40));
      for (const result of results || []) changedRows += changed(result);
    }
    return changedRows;
  }
  for (const statement of statements) {
    changedRows += changed(await statement.run());
  }
  return changedRows;
}

async function deeplTranslate(env, texts, fetchImpl) {
  const send = async (body) => fetchImpl(DEEPL_TRANSLATE_URL, {
    method: "POST",
    headers: {
      Authorization: `DeepL-Auth-Key ${env.DEEPL_API_KEY}`,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const base = {
    text: texts,
    target_lang: TARGET_LANG,
    formality: "prefer_more",
    preserve_formatting: true,
    tag_handling: "xml",
    tag_handling_version: "v2",
    show_billed_characters: true,
    context: "Formal written Traditional Chinese as used in Hong Kong, for a prediction-market title or category.",
  };
  let response = await send(base);
  if (response.status === 400) {
    const { context, ...withoutContext } = base;
    response = await send(withoutContext);
    if (response.status === 400) {
      const { tag_handling_version, ...withoutVersion } = withoutContext;
      response = await send(withoutVersion);
    }
  }
  if (!response.ok) return null;
  const data = await response.json();
  const translated = Array.isArray(data?.translations) ? data.translations : [];
  if (translated.length !== texts.length) return null;
  const billed = Number(data?.billed_characters);
  return {
    texts: translated.map((item) => (typeof item?.text === "string" ? item.text.trim() : "")),
    billed: Number.isFinite(billed) ? billed : null,
  };
}

function remember(resolved, text, translated) {
  if (translated) resolved.set(text, translated);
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

    const prepared = [];
    for (const text of wanted) {
      if (alreadyChinese(text)) {
        prepared.push({ text, mode: "chinese", hash: await sourceHash(text) });
        continue;
      }
      const skeleton = skeletonize(text);
      if (!skeleton.translatable) {
        prepared.push({ text, mode: "copy" });
        continue;
      }
      const exactHash = await sourceHash(text);
      const templateHash = skeleton.template === text ? exactHash : await sourceHash(skeleton.template);
      prepared.push({ text, mode: "translate", skeleton, exactHash, templateHash });
    }

    const hashes = [];
    for (const item of prepared) {
      if (item.hash) hashes.push(item.hash);
      if (item.exactHash) hashes.push(item.exactHash);
      if (item.templateHash) hashes.push(item.templateHash);
    }
    const cached = await loadCached(env.DB, hashes);
    const resolved = new Map();
    const passthrough = [];
    const missing = [];
    const seenTemplate = new Set();
    for (const item of prepared) {
      if (item.mode === "copy") {
        remember(resolved, item.text, item.text);
        continue;
      }
      if (item.mode === "chinese") {
        remember(resolved, item.text, item.text);
        if (!cached.has(item.hash)) passthrough.push(item);
        continue;
      }
      if (cached.has(item.exactHash) && !String(cached.get(item.exactHash)).includes("<v")) {
        remember(resolved, item.text, cached.get(item.exactHash));
        continue;
      }
      if (cached.has(item.templateHash) && markersIntact(cached.get(item.templateHash), item.skeleton.slots.length)) {
        remember(resolved, item.text, applyTranslation(cached.get(item.templateHash), item.skeleton.slots));
        continue;
      }
      if (seenTemplate.has(item.skeleton.template)) continue;
      seenTemplate.add(item.skeleton.template);
      missing.push(item);
    }

    const keys = budgetKeys(now);
    const dayUsed = await readCounter(env.DB, keys.day);
    const monthUsed = await readCounter(env.DB, keys.month);
    let room = Math.min(DAILY_CHAR_CAP - dayUsed, MONTHLY_CHAR_CAP - monthUsed, MAX_CHARS_PER_REQUEST);
    const toCall = [];
    for (const item of missing) {
      const cost = item.skeleton.template.length;
      if (toCall.length >= MAX_TEXTS_PER_REQUEST || room < cost) continue;
      toCall.push(item);
      room -= cost;
    }

    const translatedTemplates = new Map();
    let translationPending = false;
    if (toCall.length) {
      const reserved = toCall.reduce((sum, item) => sum + item.skeleton.template.length, 0);
      const reservedOk = await reserveBudget(env.DB, keys, reserved);
      if (reservedOk) {
        let result = null;
        try {
          result = await deeplTranslate(env, toCall.map((item) => item.skeleton.template), fetchImpl);
        } catch (error) {
          await releaseBudget(env.DB, keys, reserved);
          throw error;
        }
        if (!result) {
          await releaseBudget(env.DB, keys, reserved);
        } else {
          const estimate = toCall.reduce((sum, item) => sum + billedSourceLength(item.skeleton.template), 0);
          const billed = result.billed == null ? estimate : result.billed;
          if (billed < reserved) await releaseBudget(env.DB, keys, reserved - billed);
          else if (billed > reserved) await addSpent(env.DB, keys, billed - reserved);
          const stored = [];
          let missingMarkers = 0;
          result.texts.forEach((text, index) => {
            const item = toCall[index];
            const intact = Boolean(text) && markersIntact(text, item.skeleton.slots.length);
            if (!intact) missingMarkers += 1;
            const translated = intact ? text : item.skeleton.template;
            translatedTemplates.set(item.skeleton.template, translated);
            stored.push({
              hash: item.templateHash,
              source: item.skeleton.template,
              translated,
              characters: billedSourceLength(item.skeleton.template),
            });
          });
          if (missingMarkers) {
            console.log(JSON.stringify({ event: "translate_markers_missing", count: missingMarkers }));
          }
          await storeTranslations(env.DB, stored, now.toISOString());
          const sent = new Set(toCall.map((item) => item.skeleton.template));
          const unsent = missing.filter((item) => !sent.has(item.skeleton.template));
          const dayAfter = await readCounter(env.DB, keys.day);
          const monthAfter = await readCounter(env.DB, keys.month);
          const budgetRoom = Math.min(DAILY_CHAR_CAP - dayAfter, MONTHLY_CHAR_CAP - monthAfter);
          translationPending = unsent.length > 0 && budgetRoom > 0;
        }
      }
    }
    if (passthrough.length) {
      await storeTranslations(env.DB, passthrough.map((item) => ({
        hash: item.hash,
        source: item.text,
        translated: item.text,
        characters: 0,
      })), now.toISOString());
    }

    for (const item of prepared) {
      if (resolved.has(item.text) || item.mode !== "translate") continue;
      const translated = translatedTemplates.get(item.skeleton.template);
      if (!translated || !markersIntact(translated, item.skeleton.slots.length)) continue;
      remember(resolved, item.text, applyTranslation(translated, item.skeleton.slots));
    }

    const localized = markets.map((market) => {
      const title = normalizeText(market.title);
      const category = normalizeText(market.category);
      const next = { ...market };
      if (resolved.has(title)) next.titleZh = resolved.get(title);
      if (category && resolved.has(category)) next.categoryZh = resolved.get(category);
      return next;
    });
    localized.translationPending = translationPending;
    return localized;
  } catch (error) {
    console.log(JSON.stringify({ event: "translate_failed", message: String(error?.message || "error").slice(0, 160) }));
    return markets;
  }
}
