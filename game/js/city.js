/**
 * Deterministic square Hong Kong city: street graph, heights, landmarks.
 * Shared by the client, the mesh worker, and tests. No DOM.
 */
import { GRID, SPACING } from "./config.js";

export function hash32(seed, a, b = 0) {
  let h = (seed | 0) ^ Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

export function nodeId(x, z) {
  return z * GRID + x;
}

export function nodeXZ(id) {
  return { x: id % GRID, z: Math.floor(id / GRID) };
}

export function worldOf(x, z) {
  return { x: (x - (GRID - 1) / 2) * SPACING, z: (z - (GRID - 1) / 2) * SPACING };
}

/** Harbour is the south edge (low z). Hills rise toward the north. */
export function heightAt(seed, x, z) {
  const nx = x / (GRID - 1);
  const nz = z / (GRID - 1);
  const hill = Math.max(0, nz - 0.55) * 18;
  const peak = Math.exp(-((nx - 0.72) ** 2 + (nz - 0.82) ** 2) * 18) * 16;
  const stair = (z % 3 === 0 && z > 6) ? 1.2 : 0;
  const wobble = ((hash32(seed, x, z) % 100) / 100) * 0.6;
  if (z <= 1) return 0.2;
  return 0.4 + hill + peak + stair + wobble;
}

export function createCity(seed) {
  const nodes = [];
  for (let z = 0; z < GRID; z += 1) {
    for (let x = 0; x < GRID; x += 1) {
      const w = worldOf(x, z);
      nodes.push({
        id: nodeId(x, z),
        x,
        z,
        wx: w.x,
        wz: w.z,
        y: heightAt(seed, x, z),
      });
    }
  }

  const edges = [];
  const adj = Array.from({ length: GRID * GRID }, () => []);
  function addEdge(a, b) {
    const id = edges.length;
    const na = nodes[a];
    const nb = nodes[b];
    const len = Math.hypot(nb.wx - na.wx, nb.wz - na.wz);
    edges.push({ id, a, b, len });
    adj[a].push({ edge: id, to: b });
    adj[b].push({ edge: id, to: a });
  }
  for (let z = 0; z < GRID; z += 1) {
    for (let x = 0; x < GRID; x += 1) {
      if (x + 1 < GRID) addEdge(nodeId(x, z), nodeId(x + 1, z));
      if (z + 1 < GRID) addEdge(nodeId(x, z), nodeId(x, z + 1));
    }
  }

  const landmarks = [
    { id: "lionrock", name: "獅山", x: 12, z: 14, kind: "hill" },
    { id: "clock", name: "碼頭鐘樓", x: 8, z: 1, kind: "clock" },
    { id: "wheel", name: "海旁摩天輪", x: 4, z: 1, kind: "wheel" },
    { id: "museum", name: "海旁美術館", x: 11, z: 2, kind: "museum" },
    { id: "opera", name: "戲棚", x: 3, z: 6, kind: "opera" },
    { id: "gate", name: "圍村門樓", x: 2, z: 12, kind: "gate" },
    { id: "duck", name: "橡皮鴨", x: 7, z: 0, kind: "duck" },
    { id: "bun", name: "包山", x: 13, z: 5, kind: "bun" },
    { id: "milktea", name: "奶茶杯", x: 6, z: 8, kind: "milktea" },
    { id: "colonial", name: "舊式大樓", x: 9, z: 4, kind: "colonial" },
    { id: "tower", name: "維港高樓", x: 14, z: 3, kind: "tower" },
    { id: "lantern", name: "燈籠街", x: 5, z: 10, kind: "lantern" },
  ];

  return { seed, nodes, edges, adj, landmarks, grid: GRID, spacing: SPACING };
}

export function headingOf(city, fromId, toId) {
  const a = city.nodes[fromId];
  const b = city.nodes[toId];
  return Math.atan2(b.wx - a.wx, b.wz - a.wz);
}

/** Exits from `at`, excluding the edge we arrived on when possible. */
export function exitsFrom(city, at, cameFrom) {
  return city.adj[at]
    .filter((item) => item.to !== cameFrom)
    .map((item) => {
      const h = headingOf(city, at, item.to);
      return { ...item, heading: h };
    });
}

/**
 * Default route: keep going straight relative to arrival heading.
 * If straight is blocked, take the rightmost exit, then left. Never a penalty.
 */
export function defaultExit(city, at, cameFrom, arrivalHeading) {
  const exits = exitsFrom(city, at, cameFrom);
  if (!exits.length) {
    const back = city.adj[at][0];
    return back;
  }
  let best = exits[0];
  let bestScore = Infinity;
  for (const exit of exits) {
    let delta = exit.heading - arrivalHeading;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    const score = Math.abs(delta);
    if (score < bestScore) {
      bestScore = score;
      best = exit;
    }
  }
  return best;
}

export function classifyExit(arrivalHeading, exitHeading) {
  let delta = exitHeading - arrivalHeading;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  if (Math.abs(delta) < 0.4) return "straight";
  return delta < 0 ? "left" : "right";
}

export function startNode(city, seed, playerKey) {
  const h = hash32(seed, playerKey, 91);
  const x = 2 + (h % (GRID - 4));
  const z = 3 + ((h >>> 8) % (GRID - 6));
  return nodeId(x, z);
}

export function sampleEdge(city, edgeId, dist, laneX, out) {
  const edge = city.edges[edgeId];
  const a = city.nodes[edge.a];
  const b = city.nodes[edge.b];
  const t = Math.max(0, Math.min(1, dist / edge.len));
  const dx = b.wx - a.wx;
  const dz = b.wz - a.wz;
  const len = edge.len || 1;
  const rx = dz / len;
  const rz = -dx / len;
  out.x = a.wx + dx * t + rx * laneX;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.wz + dz * t + rz * laneX;
  out.yaw = Math.atan2(dx, dz);
  return out;
}

export function obstaclesOnEdge(city, edgeId) {
  const edge = city.edges[edgeId];
  const h = hash32(city.seed, edgeId, 7);
  if (edge.len < 16) return [];
  const kindRoll = h % 5;
  const z = 14 + (h % 6);
  if ((h % 3) !== 0) return [];
  if (kindRoll === 0) return [{ kind: "gap", z, lane: 0, allLanes: true }];
  if (kindRoll === 1) return [{ kind: "beam", z, lane: 0, allLanes: true }];
  if (kindRoll === 2) return [{ kind: "taxi", z, lane: (h % 3) - 1 }];
  if (kindRoll === 3) return [{ kind: "tram", z, lane: (h % 3) - 1 }];
  return [{ kind: "monster", z, lane: (h % 3) - 1 }];
}
