/**
 * Path sampling for straight streets and 90° corners.
 * Yaw 0 faces +Z; positive yaw turns toward +X.
 * laneX is metres along the mathematical right vector; callers pass laneOffset()
 * so lane -1 stays runner-left / screen-left after the chase camera lookAt.
 */
import { TURN_RADIUS } from "./config.js";

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function smoothstep(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

export function yawForward(yaw, out) {
  out.x = Math.sin(yaw);
  out.y = 0;
  out.z = Math.cos(yaw);
  return out;
}

export function yawRight(yaw, out) {
  out.x = Math.cos(yaw);
  out.y = 0;
  out.z = -Math.sin(yaw);
  return out;
}

export function turnArcLength(radius = TURN_RADIUS) {
  return radius * Math.PI * 0.5;
}

/**
 * Write world position and heading for a point on a segment.
 * `z` is distance along the segment centreline; `laneX` is metres along yawRight.
 */
export function sampleSegment(seg, z, laneX, y, outPos, outYaw) {
  if (seg.kind === "straight") {
    const fx = Math.sin(seg.yaw);
    const fz = Math.cos(seg.yaw);
    const rx = Math.cos(seg.yaw);
    const rz = -Math.sin(seg.yaw);
    outPos.x = seg.ox + fx * z + rx * laneX;
    outPos.y = y;
    outPos.z = seg.oz + fz * z + rz * laneX;
    if (outYaw) outYaw.value = seg.yaw;
    return;
  }

  const left = seg.kind === "left";
  const sign = left ? -1 : 1;
  const radius = seg.radius;
  const theta = clamp(z / radius, 0, Math.PI * 0.5);
  const yaw = seg.yaw + sign * theta;
  const fx0 = Math.sin(seg.yaw);
  const fz0 = Math.cos(seg.yaw);
  const rx0 = Math.cos(seg.yaw);
  const rz0 = -Math.sin(seg.yaw);
  const cx = seg.ox + (left ? -rx0 : rx0) * radius;
  const cz = seg.oz + (left ? -rz0 : rz0) * radius;
  // Left: radial starts along +right and sweeps toward +forward.
  // Right: radial starts along -right and sweeps toward +forward.
  const alongX = left
    ? rx0 * Math.cos(theta) + fx0 * Math.sin(theta)
    : -rx0 * Math.cos(theta) + fx0 * Math.sin(theta);
  const alongZ = left
    ? rz0 * Math.cos(theta) + fz0 * Math.sin(theta)
    : -rz0 * Math.cos(theta) + fz0 * Math.sin(theta);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  outPos.x = cx + alongX * radius + rx * laneX;
  outPos.y = y;
  outPos.z = cz + alongZ * radius + rz * laneX;
  if (outYaw) outYaw.value = yaw;
}

export function segmentLength(seg) {
  return seg.kind === "straight" ? seg.length : turnArcLength(seg.radius);
}

export function aabbOverlap(a, b) {
  return a.minX <= b.maxX && a.maxX >= b.minX
    && a.minY <= b.maxY && a.maxY >= b.minY
    && a.minZ <= b.maxZ && a.maxZ >= b.minZ;
}
