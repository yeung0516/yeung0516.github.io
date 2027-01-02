/**
 * Greedy-ish voxel meshing for the city. Returns transferable typed arrays.
 * No Three.js dependency so the same code can run in a Worker.
 */
import { GRID, SPACING } from "./config.js";
import { hash32, heightAt, worldOf } from "./city.js";

function pushBox(out, x, y, z, sx, sy, sz, color, ao) {
  const hx = sx / 2;
  const hy = sy / 2;
  const hz = sz / 2;
  const faces = [
    [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz], [0, 0, 1]],
    [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz], [0, 0, -1]],
    [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [1, 0, 0]],
    [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-1, 0, 0]],
    [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz], [0, 1, 0]],
    [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz], [0, -1, 0]],
  ];
  for (const face of faces) {
    const base = out.pos.length / 3;
    const shade = face[4][1] > 0.5 ? 1 : face[4][1] < -0.5 ? 0.55 : 0.78 * ao;
    for (let i = 0; i < 4; i += 1) {
      out.pos.push(x + face[i][0], y + face[i][1], z + face[i][2]);
      out.nrm.push(face[4][0], face[4][1], face[4][2]);
      out.col.push(color[0] * shade, color[1] * shade, color[2] * shade);
    }
    out.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

const PALETTE = [
  [0.72, 0.62, 0.52],
  [0.62, 0.66, 0.58],
  [0.70, 0.55, 0.50],
  [0.55, 0.60, 0.68],
  [0.78, 0.70, 0.48],
];

function streetY(seed, x, z) {
  return heightAt(seed, x, z) + 0.18;
}

export function buildChunk(seed, cx, cz, lod) {
  const out = { pos: [], nrm: [], col: [], idx: [] };
  const x0 = cx * 4;
  const z0 = cz * 4;
  const step = lod ? 2 : 1;
  // Continuous streets along the grid so the runner is never over a gap.
  for (let z = z0; z < Math.min(GRID, z0 + 4); z += 1) {
    for (let x = x0; x < Math.min(GRID, x0 + 4); x += 1) {
      const a = worldOf(x, z);
      const ya = streetY(seed, x, z);
      if (x + 1 < GRID) {
        const b = worldOf(x + 1, z);
        const yb = streetY(seed, x + 1, z);
        pushBox(out, (a.x + b.x) / 2, (ya + yb) / 2, a.z, SPACING + 0.4, 0.45, 7.2, [0.22, 0.23, 0.25], 1);
      }
      if (z + 1 < GRID) {
        const b = worldOf(x, z + 1);
        const yb = streetY(seed, x, z + 1);
        pushBox(out, a.x, (ya + yb) / 2, (a.z + b.z) / 2, 7.2, 0.45, SPACING + 0.4, [0.22, 0.23, 0.25], 1);
      }
    }
  }
  for (let z = z0; z < Math.min(GRID, z0 + 4); z += step) {
    for (let x = x0; x < Math.min(GRID, x0 + 4); x += step) {
      const w = worldOf(x, z);
      const h = Math.max(1, Math.round(heightAt(seed, x, z)));
      const ground = z <= 1 ? [0.18, 0.32, 0.42] : [0.28, 0.30, 0.32];
      pushBox(out, w.x, h * 0.5, w.z, SPACING * 0.92, h, SPACING * 0.92, ground, 0.9);
      if (lod) {
        const bh = 6 + (hash32(seed, x, z) % 10);
        pushBox(out, w.x, h + bh * 0.5, w.z, 8, bh, 8, PALETTE[(x + z) % PALETTE.length], 0.8);
        continue;
      }
      // street canyon: buildings sit in the block interior, not on the running line
      const inset = 7.2;
      const bh = 5 + (hash32(seed, x + 3, z) % 14);
      const color = PALETTE[hash32(seed, x, z + 9) % PALETTE.length];
      pushBox(out, w.x + inset, h + bh * 0.5, w.z + inset, 6.5, bh, 6.5, color, 0.86);
      pushBox(out, w.x - inset, h + bh * 0.45, w.z - inset, 6.2, bh * 0.9, 6.2, color, 0.8);
      if ((x + z) % 3 === 0) {
        pushBox(out, w.x + 4.6, h + 3.2, w.z, 0.3, 1.6, 0.8, [0.95, 0.25, 0.35], 1);
      }
    }
  }
  return {
    cx,
    cz,
    lod: Boolean(lod),
    position: new Float32Array(out.pos),
    normal: new Float32Array(out.nrm),
    color: new Float32Array(out.col),
    index: new Uint32Array(out.idx),
  };
}

export function chunkCount() {
  return Math.ceil(GRID / 4);
}

export function buildLandmarks(seed) {
  const out = { pos: [], nrm: [], col: [], idx: [] };
  const marks = [
    { x: 12, z: 14, y: 18, s: [10, 16, 10], c: [0.35, 0.48, 0.32] },
    { x: 8, z: 1, y: 8, s: [3, 14, 3], c: [0.82, 0.78, 0.62] },
    { x: 4, z: 1, y: 10, s: [12, 12, 2], c: [0.85, 0.55, 0.25] },
    { x: 11, z: 2, y: 6, s: [14, 8, 8], c: [0.75, 0.78, 0.82] },
    { x: 7, z: 0, y: 4, s: [6, 6, 6], c: [0.95, 0.82, 0.2] },
    { x: 14, z: 3, y: 22, s: [6, 36, 6], c: [0.45, 0.55, 0.7] },
    { x: 6, z: 8, y: 3, s: [3, 4, 3], c: [0.85, 0.7, 0.45] },
    { x: 13, z: 5, y: 7, s: [4, 10, 4], c: [0.9, 0.75, 0.4] },
  ];
  for (const m of marks) {
    const w = worldOf(m.x, m.z);
    const base = heightAt(seed, m.x, m.z);
    pushBox(out, w.x, base + m.y, w.z, m.s[0], m.s[1], m.s[2], m.c, 0.92);
  }
  return {
    position: new Float32Array(out.pos),
    normal: new Float32Array(out.nrm),
    color: new Float32Array(out.col),
    index: new Uint32Array(out.idx),
  };
}
