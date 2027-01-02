/**
 * Off-main-thread city meshing. Falls back silently if the page cannot start it.
 */
import { buildChunk, buildLandmarks, chunkCount } from "./mesh.js";

self.onmessage = (event) => {
  const { seed, lod } = event.data;
  const n = chunkCount();
  const chunks = [];
  for (let cz = 0; cz < n; cz += 1) {
    for (let cx = 0; cx < n; cx += 1) {
      chunks.push(buildChunk(seed, cx, cz, lod));
    }
  }
  const landmarks = buildLandmarks(seed);
  const transfer = [];
  for (const chunk of chunks) {
    transfer.push(chunk.position.buffer, chunk.normal.buffer, chunk.color.buffer, chunk.index.buffer);
  }
  transfer.push(landmarks.position.buffer, landmarks.normal.buffer, landmarks.color.buffer, landmarks.index.buffer);
  self.postMessage({ chunks, landmarks }, transfer);
};
