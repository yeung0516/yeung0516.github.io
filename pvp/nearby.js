import { MAX_PLAYERS, bluetoothSupport, nearbyCapabilities, webrtcSupport } from "./rules.js";

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function bluetoothStatus(nav = globalThis.navigator) {
  if (!bluetoothSupport(nav)) {
    return { supported: false, phoneToPhone: false, reason: "unsupported" };
  }
  return {
    supported: true,
    phoneToPhone: false,
    reason: "gatt-client-only",
  };
}

export function canUseNearbyWebrtc(env = globalThis) {
  return webrtcSupport(env.RTCPeerConnection);
}

export function nearbyHelp(env = globalThis) {
  const caps = nearbyCapabilities(env);
  const bt = bluetoothStatus(env.navigator);
  return {
    ...caps,
    bluetoothDetail: bt,
    worksOnIphone: caps.webrtc,
    bluetoothOnIphone: false,
  };
}

export async function packSignal(payload) {
  const json = JSON.stringify(payload);
  if (typeof CompressionStream === "function") {
    const stream = new Blob([textEncoder.encode(json)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    const buffer = await new Response(stream).arrayBuffer();
    return `CC1.${base64UrlEncode(new Uint8Array(buffer))}`;
  }
  return `CC0.${base64UrlEncode(textEncoder.encode(json))}`;
}

export async function unpackSignal(code) {
  const text = String(code || "").trim();
  const split = text.indexOf(".");
  if (split < 1) throw new Error("bad-signal");
  const kind = text.slice(0, split);
  const raw = base64UrlDecode(text.slice(split + 1));
  let jsonBytes = raw;
  if (kind === "CC1") {
    if (typeof DecompressionStream !== "function") throw new Error("no-decompress");
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    jsonBytes = new Uint8Array(await new Response(stream).arrayBuffer());
  } else if (kind !== "CC0") {
    throw new Error("bad-signal");
  }
  const payload = JSON.parse(textDecoder.decode(jsonBytes));
  if (!payload || typeof payload !== "object") throw new Error("bad-signal");
  return payload;
}

export function drawQr(canvas, text, qrFactory = globalThis.qrcode) {
  if (typeof qrFactory !== "function") throw new Error("qr-missing");
  const qr = qrFactory(0, "M");
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const size = canvas.width;
  const cell = Math.floor(size / (count + 2));
  const offset = Math.floor((size - cell * count) / 2);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#1f3b57";
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.isDark(row, col)) ctx.fillRect(offset + col * cell, offset + row * cell, cell, cell);
    }
  }
  return count;
}

export async function decodeQrFromImageData(imageData, jsQR = globalThis.jsQR) {
  if (typeof globalThis.BarcodeDetector === "function") {
    try {
      const detector = new globalThis.BarcodeDetector({ formats: ["qr_code"] });
      const bitmap = await createImageBitmap(imageData);
      const codes = await detector.detect(bitmap);
      if (codes[0]?.rawValue) return codes[0].rawValue;
    } catch {
      // Fall through to jsQR. iPhone Safari does not reliably provide BarcodeDetector.
    }
  }
  if (typeof jsQR !== "function") return "";
  const result = jsQR(imageData.data, imageData.width, imageData.height);
  return result?.data || "";
}

export function iceServersForOffline() {
  return [];
}

export async function createPeer(onMessage, onState) {
  if (!canUseNearbyWebrtc()) throw new Error("webrtc-missing");
  const pc = new RTCPeerConnection({ iceServers: iceServersForOffline() });
  pc.onconnectionstatechange = () => onState?.(pc.connectionState);
  pc.ondatachannel = (event) => bindChannel(event.channel, onMessage);
  return pc;
}

export function bindChannel(channel, onMessage) {
  channel.onmessage = (event) => {
    try {
      onMessage?.(JSON.parse(event.data));
    } catch {
      // Ignore malformed nearby packets.
    }
  };
  return channel;
}

export function sendJson(channel, payload) {
  if (channel && channel.readyState === "open") channel.send(JSON.stringify(payload));
}

export async function waitIce(pc, timeoutMs = 2500) {
  if (pc.iceGatheringState === "complete") return;
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

export function nearbySlotsLeft(connectedGuests) {
  return Math.max(0, MAX_PLAYERS - 1 - connectedGuests);
}

export function canAcceptNearbyGuest(connectedGuests) {
  return nearbySlotsLeft(connectedGuests) > 0;
}

export function nearbySeatCount(connectedGuests) {
  return Math.min(MAX_PLAYERS, 1 + Math.max(0, connectedGuests));
}

function base64UrlEncode(bytes) {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(text) {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
