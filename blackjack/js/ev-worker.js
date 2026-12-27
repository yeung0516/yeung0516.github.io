import { BlackjackAnalyzer } from "./ev.js";

const analyzer = new BlackjackAnalyzer();

self.onmessage = (event) => {
  const { id, context } = event.data || {};
  try {
    const result = analyzer.analyzeDecision(context);
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: String(error && error.message ? error.message : error) });
  }
};
