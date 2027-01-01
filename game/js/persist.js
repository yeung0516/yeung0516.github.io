/**
 * localStorage wrapper that never throws in private mode or quota errors.
 */
import { STORAGE_KEY } from "./config.js";

const DEFAULTS = Object.freeze({
  bestScore: 0,
  bestDistance: 0,
  muted: false,
  quality: "auto",
  tutorialDone: false,
  reducedMotion: false,
});

function canUseStorage() {
  try {
    const probe = "__rr_probe__";
    window.localStorage.setItem(probe, "1");
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

const storageOk = typeof window !== "undefined" && canUseStorage();

export function loadSave() {
  const data = { ...DEFAULTS };
  if (!storageOk) return data;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return data;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      if (Number.isFinite(parsed.bestScore)) data.bestScore = Math.max(0, parsed.bestScore | 0);
      if (Number.isFinite(parsed.bestDistance)) data.bestDistance = Math.max(0, parsed.bestDistance);
      if (typeof parsed.muted === "boolean") data.muted = parsed.muted;
      if (parsed.quality === "auto" || parsed.quality === "low" || parsed.quality === "medium" || parsed.quality === "high") {
        data.quality = parsed.quality;
      }
      if (typeof parsed.tutorialDone === "boolean") data.tutorialDone = parsed.tutorialDone;
      if (typeof parsed.reducedMotion === "boolean") data.reducedMotion = parsed.reducedMotion;
    }
  } catch {
    return { ...DEFAULTS };
  }
  return data;
}

export function saveSave(partial) {
  const next = { ...loadSave(), ...partial };
  if (!storageOk) return next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* private mode / quota — keep playing */
  }
  return next;
}

export function storageAvailable() {
  return storageOk;
}
