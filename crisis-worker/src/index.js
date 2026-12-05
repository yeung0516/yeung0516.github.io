import { authorize } from "./auth.js";
import { usageSummary } from "./budget.js";
import { emptySnapshot } from "./publish.js";
import { runRefresh } from "./refresh.js";
import { redactSecrets } from "./sources.js";
import { readMeta } from "./store.js";

const DEFAULT_ORIGIN = "https://yeung0516.github.io";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/admin/")) return admin(request, env, url);
    return publicRead(request, env, url);
  },

  async scheduled(_event, env) {
    await runRefresh(env, { maxSteps: 1 });
  },
};

async function publicRead(request, env, url) {
  const allowed = matchOrigin(request, env);
  if (request.method === "OPTIONS") {
    if (!allowed) return json({ message: "Origin not allowed." }, 403);
    return new Response(null, { status: 204, headers: cors(allowed) });
  }
  if (!allowed) return json({ message: "Origin not allowed." }, 403);
  if (request.method !== "GET") return json({ message: "Method not allowed." }, 405, allowed);

  try {
    if (url.pathname === "/stats") return await snapshot(env, allowed);
    if (url.pathname === "/health") return await health(env, allowed);
    return json({ message: "Not found." }, 404, allowed);
  } catch (error) {
    console.error(JSON.stringify({ event: "crisis_http_error", message: redactSecrets(error.message) }));
    return json({ message: "Crisis snapshot is temporarily unavailable." }, 500, allowed);
  }
}

async function admin(request, env, url) {
  const auth = await authorize(request, env);
  if (!auth.ok) return json({ message: auth.message }, auth.status);
  try {
    if (url.pathname === "/admin/refresh" && request.method === "POST") {
      const steps = await runRefresh(env, { force: true });
      return json({
        steps: steps.map((step) => ({
          task: step.task,
          status: step.status,
          detail: step.detail || null,
          error: step.error || null,
        })),
      }, 200);
    }
    if (url.pathname === "/admin/usage" && request.method === "GET") {
      return json({
        usage: await usageSummary(env.DB),
        tasks: (await readMeta(env.DB)).tasks,
      }, 200);
    }
    return json({ message: "Not found." }, 404);
  } catch (error) {
    console.error(JSON.stringify({ event: "crisis_admin_error", message: redactSecrets(error.message) }));
    return json({ message: "Refresh failed." }, 500);
  }
}

async function snapshot(env, origin) {
  const stored = env.SNAPSHOT ? await env.SNAPSHOT.get("snapshot") : null;
  const body = stored || JSON.stringify(emptySnapshot());
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=30",
      ...cors(origin),
    },
  });
}

async function health(env, origin) {
  const raw = env.SNAPSHOT ? await env.SNAPSHOT.get("snapshot-meta") : null;
  let meta = { pending: true, generatedAt: null, score: null };
  if (raw) {
    try {
      meta = JSON.parse(raw);
    } catch {
      meta = { pending: true, generatedAt: null, score: null };
    }
  }
  return json({ ok: true, pending: !raw, ...meta }, 200, origin);
}

function matchOrigin(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = env.ALLOWED_ORIGIN || DEFAULT_ORIGIN;
  return origin === allowed ? origin : "";
}

function cors(origin) {
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "Content-Type",
    vary: "Origin",
  };
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...(origin ? cors(origin) : {}),
    },
  });
}
