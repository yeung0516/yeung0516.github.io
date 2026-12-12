// Market titles and categories, translated with the DeepL Free key already
// used by yeung0516-translator (secret name DEEPL_API_KEY). ZH-HANT is
// written Traditional Chinese. DeepL does not support formality for ZH-HANT;
// prefer_more asks for formal language where DeepL has it and is ignored
// otherwise. A short context string asks for formal Hong Kong written Chinese.
//
// Each sentence pattern is translated once, and each distinct name is
// translated once into Chinese and reused. Numbers, dates, times, amounts,
// and codes such as T20 or 45Z are copied through. The monthly ceiling is
// reserved in D1 before the call. A counter already stored as "2265.0" is
// matched as that text, then rewritten as an integer. DeepL API Free is
// 500,000 characters a month for the whole key. This Worker stops at 300,000
// and leaves the rest for the document translator. It does not read that
// Worker's usage.

import { applyTranslation, billedSourceLength, chineseDate, markersIntact, skeletonize } from "./skeleton.js";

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

function parseCounter(raw) {
  if (raw == null || String(raw).trim() === "") return 0;
  const number = Number(String(raw).trim());
  if (!Number.isFinite(number) || number < 0) return 0;
  return Math.floor(number);
}

async function readCounterRow(db, key) {
  const row = await db.prepare("SELECT value FROM meta WHERE key = ?").bind(key).first();
  if (!row) return { value: 0, stored: null };
  return { value: parseCounter(row.value), stored: String(row.value) };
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
    const month = await readCounterRow(db, keys.month);
    const day = await readCounterRow(db, keys.day);
    if (month.value + amount > MONTHLY_CHAR_CAP || day.value + amount > DAILY_CHAR_CAP) return false;
    const monthFrom = month.stored ?? "0";
    const dayFrom = day.stored ?? "0";
    const monthNext = String(month.value + amount);
    const dayNext = String(day.value + amount);
    const monthOk = await compareAndSwap(db, keys.month, monthFrom, monthNext);
    if (!monthOk) continue;
    const dayOk = await compareAndSwap(db, keys.day, dayFrom, dayNext);
    if (dayOk) return true;
    await compareAndSwap(db, keys.month, monthNext, monthFrom);
  }
  return false;
}

async function addSpent(db, keys, amount) {
  if (amount <= 0) return;
  for (const key of [keys.day, keys.month]) {
    await ensureCounter(db, key);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const current = await readCounterRow(db, key);
      const from = current.stored ?? "0";
      if (await compareAndSwap(db, key, from, String(current.value + amount))) break;
    }
  }
}

async function releaseBudget(db, keys, amount) {
  if (amount <= 0) return;
  for (const key of [keys.day, keys.month]) {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const current = await readCounterRow(db, key);
      const next = Math.max(0, current.value - amount);
      if (next === current.value) break;
      const from = current.stored ?? "0";
      if (await compareAndSwap(db, key, from, String(next))) break;
    }
  }
}

async function counterValue(db, key) {
  return (await readCounterRow(db, key)).value;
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

function patternProse(template) {
  return String(template || "").replace(/<v\d+\s*\/>/g, "");
}

function needsPatternCall(template) {
  return /[A-Za-z]/.test(patternProse(template));
}

function composeTitle(template, slots, patternTranslation, names) {
  const values = [];
  for (const slot of slots) {
    if (!slot.translate) {
      values.push(chineseDate(slot.text) || slot.text);
      continue;
    }
    if (!names.has(slot.text)) return null;
    values.push(names.get(slot.text));
  }
  if (needsPatternCall(template)) {
    if (!patternTranslation || !markersIntact(patternTranslation, slots.length)) return null;
    return applyTranslation(patternTranslation, values);
  }
  return applyTranslation(template, values);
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
      const names = [];
      for (const slot of skeleton.slots) {
        if (!slot.translate) continue;
        names.push({ text: slot.text, hash: await sourceHash(slot.text) });
      }
      const templateHash = needsPatternCall(skeleton.template) ? await sourceHash(skeleton.template) : null;
      prepared.push({ text, mode: "translate", skeleton, exactHash, templateHash, names });
    }

    const hashes = [];
    for (const item of prepared) {
      if (item.hash) hashes.push(item.hash);
      if (item.exactHash) hashes.push(item.exactHash);
      if (item.templateHash) hashes.push(item.templateHash);
      for (const name of item.names || []) hashes.push(name.hash);
    }
    const cached = await loadCached(env.DB, hashes);
    const resolved = new Map();
    const passthrough = [];
    const patternZh = new Map();
    const nameZh = new Map();
    for (const [hash, translated] of cached) {
      if (String(translated).includes("<v")) patternZh.set(hash, translated);
      else nameZh.set(hash, translated);
    }
    const jobs = [];
    const seenJob = new Set();
    const addJob = (hash, text, kind, slotCount) => {
      if (!hash || seenJob.has(hash) || cached.has(hash)) return;
      seenJob.add(hash);
      jobs.push({ hash, text, kind, slotCount });
    };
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
      const exact = cached.get(item.exactHash);
      if (exact && !String(exact).includes("<v")) {
        remember(resolved, item.text, exact);
        continue;
      }
      if (item.templateHash && !cached.has(item.templateHash)) {
        addJob(item.templateHash, item.skeleton.template, "pattern", item.skeleton.slots.length);
      }
      for (const name of item.names) {
        if (!cached.has(name.hash)) addJob(name.hash, name.text, "name", 0);
      }
    }

    const keys = budgetKeys(now);
    const dayUsed = await counterValue(env.DB, keys.day);
    const monthUsed = await counterValue(env.DB, keys.month);
    let room = Math.min(DAILY_CHAR_CAP - dayUsed, MONTHLY_CHAR_CAP - monthUsed, MAX_CHARS_PER_REQUEST);
    const toCall = [];
    for (const job of jobs) {
      const cost = job.text.length;
      if (toCall.length >= MAX_TEXTS_PER_REQUEST || room < cost) continue;
      toCall.push(job);
      room -= cost;
    }

    let translationPending = false;
    if (toCall.length) {
      const reserved = toCall.reduce((sum, job) => sum + job.text.length, 0);
      const reservedOk = await reserveBudget(env.DB, keys, reserved);
      if (reservedOk) {
        let result = null;
        try {
          result = await deeplTranslate(env, toCall.map((job) => job.text), fetchImpl);
        } catch (error) {
          await releaseBudget(env.DB, keys, reserved);
          throw error;
        }
        if (!result) {
          await releaseBudget(env.DB, keys, reserved);
        } else {
          const estimate = toCall.reduce((sum, job) => sum + (job.kind === "pattern" ? billedSourceLength(job.text) : job.text.length), 0);
          const billed = result.billed == null ? estimate : result.billed;
          if (billed < reserved) await releaseBudget(env.DB, keys, reserved - billed);
          else if (billed > reserved) await addSpent(env.DB, keys, billed - reserved);
          const stored = [];
          let missingMarkers = 0;
          result.texts.forEach((text, index) => {
            const job = toCall[index];
            if (!text) return;
            if (job.kind === "pattern" && !markersIntact(text, job.slotCount)) {
              missingMarkers += 1;
              return;
            }
            if (job.kind === "pattern") patternZh.set(job.hash, text);
            else nameZh.set(job.hash, text);
            cached.set(job.hash, text);
            stored.push({
              hash: job.hash,
              source: job.text,
              translated: text,
              characters: job.kind === "pattern" ? billedSourceLength(job.text) : job.text.length,
            });
          });
          if (missingMarkers) {
            console.log(JSON.stringify({ event: "translate_markers_missing", count: missingMarkers }));
          }
          await storeTranslations(env.DB, stored, now.toISOString());
          const sent = new Set(toCall.map((job) => job.hash));
          const unsent = jobs.filter((job) => !sent.has(job.hash) && !cached.has(job.hash));
          const dayAfter = await counterValue(env.DB, keys.day);
          const monthAfter = await counterValue(env.DB, keys.month);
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
      const patternTranslation = item.templateHash ? (patternZh.get(item.templateHash) || cached.get(item.templateHash)) : null;
      const names = new Map();
      for (const name of item.names) {
        const translated = nameZh.get(name.hash) || cached.get(name.hash);
        if (translated && !String(translated).includes("<v")) names.set(name.text, translated);
      }
      remember(resolved, item.text, composeTitle(item.skeleton.template, item.skeleton.slots, patternTranslation, names));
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
