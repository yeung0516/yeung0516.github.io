export async function readDoc(db, id) {
  const row = await db.prepare("SELECT body FROM documents WHERE id = ?").bind(id).first();
  if (!row?.body) return null;
  return JSON.parse(row.body);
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
