import { runCollection } from "./collect.js";
import { handleRequest } from "./http.js";

export default {
  async fetch(request, env) {
    return handleRequest(request, env);
  },

  async scheduled(event, env) {
    try {
      await runCollection(env, { trigger: event?.cron || "scheduled" });
    } catch (error) {
      console.log(JSON.stringify({
        event: "collect_failed",
        message: String(error?.message || "error").slice(0, 200),
      }));
    }
  },
};
