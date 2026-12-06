export async function readDoc(db, id) {
  const row = await db.prepare("SELECT body FROM documents WHERE id = ?").bind(id).first();
  if (!row?.body) return null;
  return JSON.parse(row.body);
}

export async function readDocs(db, ids) {
  if (!ids.length) return {};
  const placeholders = ids.map(() => "?").join(", ");
  const result = await db
    .prepare(`SELECT id, body FROM documents WHERE id IN (${placeholders})`)
    .bind(...ids)
    .all();
  const rows = result?.results || result?.rows || [];
  const docs = {};
  for (const row of rows) {
    if (!row?.body) continue;
    docs[row.id] = JSON.parse(row.body);
  }
  return docs;
}

function writeResultChanges(result) {
  if (!result) return 0;
  if (typeof result.changes === "number") return result.changes;
  if (typeof result.meta?.changes === "number") return result.meta.changes;
  return 0;
}

// One refresh at a time. The conditional update is the lock: a live lease
// does not match the WHERE clause, so a second caller cannot replace it.
export async function acquireLease(db, nowIso, ttlMs = 90000) {
  const token = crypto.randomUUID();
  const until = new Date(Date.parse(nowIso) + ttlMs).toISOString();
  const body = JSON.stringify({ token, until });
  const result = await db
    .prepare(`INSERT INTO documents (id, body, updated_at) VALUES ('lease', ?, ?)
      ON CONFLICT(id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at
      WHERE json_extract(documents.body, '$.until') < excluded.updated_at`)
    .bind(body, nowIso)
    .run();
  if (!writeResultChanges(result)) return null;
  const saved = await readDoc(db, "lease");
  return saved?.token === token ? token : null;
}

export async function releaseLease(db, token, nowIso) {
  if (!token) return;
  await db
    .prepare(`UPDATE documents SET body = ?, updated_at = ?
      WHERE id = 'lease' AND json_extract(body, '$.token') = ?`)
    .bind(JSON.stringify({ token: "", until: "1970-01-01T00:00:00.000Z" }), nowIso, token)
    .run();
}

export async function writeDoc(db, id, value, nowIso) {
  await db
    .prepare(`INSERT INTO documents (id, body, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`)
    .bind(id, JSON.stringify(value), nowIso)
    .run();
}

export function mergeByDate(existing, incoming, dateOf) {
  const map = new Map();
  for (const row of existing || []) map.set(dateOf(row), row);
  for (const row of incoming || []) map.set(dateOf(row), row);
  return [...map.values()].sort((a, b) => (dateOf(a) < dateOf(b) ? -1 : 1));
}

export async function mergePoints(db, id, points, nowIso) {
  const existing = (await readDoc(db, id)) || [];
  const merged = mergeByDate(existing, points, (point) => point[0]).slice(-4000);
  await writeDoc(db, id, merged, nowIso);
  return merged;
}

export async function mergeBars(db, id, bars, nowIso) {
  const existing = (await readDoc(db, id)) || [];
  const merged = mergeByDate(existing, bars, (bar) => bar.date).slice(-4000);
  await writeDoc(db, id, merged, nowIso);
  return merged;
}

export async function readLatest(db) {
  return (await readDoc(db, "latest")) || { factors: {}, social: {}, flows: {} };
}

export async function saveLatest(db, latest, nowIso) {
  await writeDoc(db, "latest", latest, nowIso);
}

export function blankMeta() {
  return {
    tasks: {},
    fredCursor: 0,
    history: { index: 0, done: false },
    cooldowns: {},
    dirtyChart: false,
    lastPrune: null,
    notes: {},
  };
}

export async function readMeta(db) {
  return { ...blankMeta(), ...(await readDoc(db, "meta")) };
}

export async function saveMeta(db, meta, nowIso) {
  await writeDoc(db, "meta", meta, nowIso);
}
