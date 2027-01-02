/**
 * 100 clients in one room. Measures inbound messages over ~8 seconds.
 * Requires wrangler dev on 127.0.0.1:8787.
 */
const base = process.env.WORKER || "http://127.0.0.1:8787";
const health = await fetch(`${base}/health`).then((r) => r.json());
if (!health.ok) throw new Error("health failed");

const match = await fetch(`${base}/match`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.json());
const roomId = match.roomId;
const clients = [];
let inbound = 0;
let outbound = 0;

function openClient(i) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${base.replace("http", "ws")}/room/${roomId}`);
    const timer = setTimeout(() => reject(new Error("ws timeout")), 8000);
    ws.addEventListener("open", () => {
      ws.send(JSON.stringify({ t: "join", avatar: "office", name: `p${i}` }));
      outbound += 1;
      clearTimeout(timer);
      resolve(ws);
    });
    ws.addEventListener("message", () => { inbound += 1; });
    ws.addEventListener("error", reject);
  });
}

for (let i = 0; i < 100; i += 1) clients.push(await openClient(i));
const started = Date.now();
const pulse = setInterval(() => {
  for (const ws of clients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ t: "event", action: "jump", at: 1 }));
      outbound += 1;
    }
  }
}, 1000);
await new Promise((r) => setTimeout(r, 8000));
clearInterval(pulse);
for (const ws of clients) ws.close();
const seconds = (Date.now() - started) / 1000;
console.log(JSON.stringify({
  clients: clients.length,
  roomId,
  seconds,
  outbound,
  inbound,
  outboundPerMinute: Math.round((outbound / seconds) * 60),
  inboundPerMinute: Math.round((inbound / seconds) * 60),
}, null, 2));
