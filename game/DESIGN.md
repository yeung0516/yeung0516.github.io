# 霓虹巷走 · 方塊城 design notes

## Goals
A phone-first blocky Hong Kong runner. The city is generated from a seed, so every client in a room builds the same streets. Multiplayer sends sparse events, not per-frame positions.

## Rendering budget
- Three.js r188 stays vendored. Gzip of the two vendor files is about 433 KB.
- City meshes are built in a module Worker when available, otherwise on the main thread.
- Chunks are 4×4 intersections. Each chunk is one mesh with vertex colours and baked face shading as a cheap AO stand-in.
- Streets are continuous slabs along grid edges so the runner is never over a hole between blocks.
- Phone tier caps pixel ratio at 1.25 and uses the coarser chunk step.
- Target draw calls: one mesh per chunk (16) plus landmarks, avatar, obstacles, and remote runners. Remote runners clone the selected GLB.
- No per-frame geometry rebuild. Obstacle meshes are recreated when the current edge changes; this is a known cost and should be pooled later.
- Initial playable download stays well under 3 MB compressed: vendor Three.js, a few JS modules, and 12 small GLBs (~12–14 KB each).

## Simulation
- Fixed 60 Hz step in the current build, with render interpolation via the camera lerp.
- Lane −1 is screen-left because `laneOffset` negates the mathematical right vector, matching the chase camera.
- Junction window is the last 9 m of a street. A choice is optional. If none is made, the runner keeps the straightest exit. No penalty.
- Swipe left/right changes lane outside that window and chooses a branch inside it.

## Network
- Position is reconstructed from seed, start node, route choices, and elapsed time.
- Clients send join, route/jump/slide events, heartbeat every 10 s, and finish.
- The room Durable Object relays events immediately and does not run a frame tick, so it can hibernate between messages.
- Server clamps finish scores against distance. Nicknames are stripped to 12 safe characters. No chat.

## Trade-offs
- The city is a readable block grid, not a surveyed replica of Hong Kong.
- Landmark blocks mark the harbour, hills, and festival props, but they are simplified.
- Avatar GLBs use a small pixel texture; animation is procedural on named bones.
- Solo mode adds three runners labelled 電腦. They are never presented as real players.
- Compatibility date is 2026-12-31 because the local Wrangler runtime used for verification does not yet accept 2027-01-02.
