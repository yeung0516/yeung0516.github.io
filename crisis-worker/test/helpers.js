import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

const schema = readFileSync(new URL("../migrations/0001_init.sql", import.meta.url), "utf8");

export function createDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(schema);
  return {
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async first() {
              return db.prepare(sql).get(...params) || null;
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
  };
}

export function createKv() {
  const values = new Map();
  return {
    async get(key) {
      return values.has(key) ? values.get(key) : null;
    },
    async put(key, value) {
      values.set(key, value);
    },
  };
}

export function createEnv(overrides = {}) {
  return {
    ALLOWED_ORIGIN: "https://yeung0516.github.io",
    DB: createDb(),
    SNAPSHOT: createKv(),
    FRED_API_KEY: "",
    FINNHUB_API_KEY: "",
    FMP_API_KEY: "",
    POLYGON_API_KEY: "",
    SERPAPI_API_KEY: "",
    REFRESH_TOKEN: "test-refresh-token",
    ...overrides,
  };
}
