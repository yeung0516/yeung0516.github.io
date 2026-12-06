export async function tokensMatch(provided, expected) {
  if (!provided || !expected) return false;
  const encoder = new TextEncoder();
  const [leftBuffer, rightBuffer] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(String(provided))),
    crypto.subtle.digest("SHA-256", encoder.encode(String(expected))),
  ]);
  const left = new Uint8Array(leftBuffer);
  const right = new Uint8Array(rightBuffer);
  if (typeof crypto.subtle.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(left, right);
  }
  // Workers expose SubtleCrypto.timingSafeEqual. Node's test runtime keeps the
  // same primitive on node:crypto. Both inputs are fixed-length hashes.
  const { timingSafeEqual } = await import("node:crypto");
  return timingSafeEqual(left, right);
}

export function bearerToken(request) {
  const header = request.headers.get("Authorization") || "";
  const match = header.match(/^Bearer\s+(\S+)\s*$/i);
  return match ? match[1] : "";
}

export async function authorize(request, env) {
  if (!env.REFRESH_TOKEN) {
    return { ok: false, status: 503, message: "Refresh token is not configured." };
  }
  const provided = bearerToken(request);
  if (!(await tokensMatch(provided, env.REFRESH_TOKEN))) {
    return { ok: false, status: 401, message: "Unauthorized." };
  }
  return { ok: true };
}
