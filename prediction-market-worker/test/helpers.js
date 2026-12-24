import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

const schema = ["0001_init.sql", "0002_writes.sql", "0003_translations.sql", "0004_reads.sql"]
  .map((name) => readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8"))
  .join("\n");

export function createDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  return {
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async first() {
              const row = db.prepare(sql).get(...params);
              return row === undefined ? null : row;
            },
            async run() {
              return db.prepare(sql).run(...params);
            },
            async all() {
              return { results: db.prepare(sql).all(...params) };
            },
          };
        },
      };
    },
    async batch(statements) {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      return results;
    },
  };
}

export function createEnv(overrides = {}) {
  return {
    ALLOWED_ORIGIN: "https://yeung0516.github.io",
    DB: createDb(),
    REFRESH_TOKEN: "",
    POLYMARKET_RECURRING_TAG_ID: "101757",
    ...overrides,
  };
}
