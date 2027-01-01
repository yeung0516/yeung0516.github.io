/**
 * Mulberry32 — deterministic 32-bit PRNG for seeded runs (?seed=).
 */
export function hashSeed(value) {
  const text = String(value ?? "");
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed) {
  let t = (typeof seed === "number" ? seed : hashSeed(seed)) >>> 0;
  if (t === 0) t = 0x9e3779b9;
  function next() {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  }
  next.int = (min, max) => min + Math.floor(next() * (max - min + 1));
  next.pick = (list) => list[Math.floor(next() * list.length)];
  next.chance = (p) => next() < p;
  next.range = (min, max) => min + next() * (max - min);
  next.seed = t;
  return next;
}
