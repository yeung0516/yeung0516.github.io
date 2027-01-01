/**
 * Device/GPU heuristic for the initial quality preset.
 */
export function detectQuality(saved) {
  if (saved === "low" || saved === "medium" || saved === "high") return saved;
  const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && window.innerWidth < 1100);
  const mem = navigator.deviceMemory || (mobile ? 4 : 8);
  const cores = navigator.hardwareConcurrency || 4;
  const saveData = navigator.connection && navigator.connection.saveData;
  if (saveData || mem <= 2 || cores <= 2) return "low";
  if (mobile || mem <= 4 || cores <= 4) return "medium";
  return "high";
}

export function prefersReducedMotion() {
  return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
