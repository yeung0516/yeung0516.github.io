import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "dist-deploy");
await mkdir(outDir, { recursive: true });

await build({
  entryPoints: [join(root, "src/index.js")],
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  outfile: join(outDir, "worker.js"),
  external: ["cloudflare:workers"],
  legalComments: "none",
});

const metadata = {
  main_module: "worker.js",
  compatibility_date: "2026-12-31",
  bindings: [
    { type: "durable_object_namespace", name: "MATCHMAKER", class_name: "Matchmaker" },
    { type: "durable_object_namespace", name: "ROOMS", class_name: "GameRoom" },
    { type: "durable_object_namespace", name: "LEADERBOARD", class_name: "Leaderboard" },
  ],
  migrations: {
    new_tag: "v1",
    new_sqlite_classes: ["Matchmaker", "GameRoom", "Leaderboard"],
  },
  observability: { enabled: true },
};
await writeFile(join(outDir, "metadata.json"), JSON.stringify(metadata, null, 2));
console.log("wrote dist-deploy/worker.js and metadata.json");
