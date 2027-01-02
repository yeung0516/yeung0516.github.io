/**
 * Reproducible Blockbench source + GLB export for the 12 beta avatars.
 * Run: node game/tools/build-characters.mjs
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = join(root, "assets/characters/src");
const outDir = join(root, "assets/characters");

export const CHARACTERS = [
  { id: "office", name: "阿珊", role: "寫字樓", skin: [232, 190, 150], shirt: [36, 72, 128], pants: [32, 36, 48], accent: [220, 60, 70], hair: [28, 22, 18] },
  { id: "student", name: "阿俊", role: "學生", skin: [224, 178, 138], shirt: [245, 245, 240], pants: [28, 48, 92], accent: [180, 40, 48], hair: [20, 16, 14] },
  { id: "chef", name: "蓮姐", role: "點心師傅", skin: [214, 164, 124], shirt: [248, 248, 246], pants: [40, 40, 44], accent: [200, 40, 40], hair: [36, 28, 22] },
  { id: "driver", name: "強哥", role: "小巴司機", skin: [198, 146, 104], shirt: [232, 196, 64], pants: [36, 52, 78], accent: [40, 40, 44], hair: [24, 20, 16] },
  { id: "artist", name: "阿詩", role: "街頭畫家", skin: [236, 196, 160], shirt: [72, 168, 156], pants: [64, 52, 88], accent: [240, 120, 80], hair: [48, 32, 28] },
  { id: "lion", name: "阿龍", role: "醒獅", skin: [220, 170, 130], shirt: [196, 36, 36], pants: [196, 36, 36], accent: [240, 196, 64], hair: [180, 40, 32] },
  { id: "grandma", name: "珍姐", role: "買餸", skin: [226, 186, 150], shirt: [168, 92, 120], pants: [72, 64, 60], accent: [220, 180, 80], hair: [180, 180, 176] },
  { id: "hiker", name: "阿峰", role: "行山", skin: [206, 156, 112], shirt: [56, 120, 72], pants: [88, 72, 48], accent: [232, 120, 48], hair: [32, 24, 18] },
  { id: "tea", name: "阿晴", role: "茶餐廳", skin: [230, 184, 146], shirt: [248, 232, 196], pants: [92, 56, 40], accent: [196, 72, 48], hair: [40, 28, 22] },
  { id: "tramfan", name: "阿樂", role: "電車迷", skin: [218, 170, 132], shirt: [48, 132, 84], pants: [40, 44, 52], accent: [240, 220, 120], hair: [22, 18, 16] },
  { id: "fisher", name: "阿月", role: "漁家", skin: [200, 150, 112], shirt: [48, 92, 140], pants: [52, 68, 72], accent: [232, 232, 220], hair: [28, 22, 18] },
  { id: "builder", name: "阿斌", role: "地盤", skin: [192, 140, 100], shirt: [232, 140, 36], pants: [56, 60, 68], accent: [240, 208, 64], hair: [26, 20, 16] },
];

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function pngChunk(type, data) {
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4);
  data.copy(out, 8);
  const crc = crc32(Buffer.concat([Buffer.from(type), data]));
  out.writeUInt32BE(crc, 8 + data.length);
  return out;
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function paintTexture(ch) {
  const w = 64;
  const h = 64;
  const rgba = Buffer.alloc(w * h * 4);
  const set = (x, y, c) => {
    const i = (y * w + x) * 4;
    rgba[i] = c[0];
    rgba[i + 1] = c[1];
    rgba[i + 2] = c[2];
    rgba[i + 3] = 255;
  };
  const fill = (x0, y0, x1, y1, c) => {
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) set(x, y, c);
  };
  fill(0, 0, 64, 64, ch.shirt);
  fill(0, 0, 32, 32, ch.skin);
  fill(32, 0, 64, 32, ch.hair);
  fill(0, 32, 32, 64, ch.pants);
  fill(32, 32, 64, 48, ch.accent);
  fill(32, 48, 64, 64, [24, 24, 28]);
  // face
  fill(10, 12, 14, 16, [30, 24, 22]);
  fill(20, 12, 24, 16, [30, 24, 22]);
  fill(14, 22, 20, 24, [160, 70, 70]);
  return encodePng(w, h, rgba);
}

function cube(name, from, to, uv) {
  return {
    name,
    from,
    to,
    origin: [0, 0, 0],
    faces: {
      north: { uv, texture: 0 },
      south: { uv, texture: 0 },
      east: { uv, texture: 0 },
      west: { uv, texture: 0 },
      up: { uv, texture: 0 },
      down: { uv, texture: 0 },
    },
  };
}

function bbmodel(ch) {
  const bones = [
    { name: "root", origin: [0, 0, 0], children: ["body", "head", "armL", "armR", "legL", "legR"] },
    { name: "body", origin: [0, 12, 0] },
    { name: "head", origin: [0, 24, 0] },
    { name: "armL", origin: [-6, 22, 0] },
    { name: "armR", origin: [6, 22, 0] },
    { name: "legL", origin: [-2, 12, 0] },
    { name: "legR", origin: [2, 12, 0] },
  ];
  const elements = [
    cube("body", [-4, 12, -2], [4, 24, 2], [0, 0, 16, 16]),
    cube("head", [-4, 24, -4], [4, 32, 4], [0, 0, 16, 16]),
    cube("armL", [-8, 12, -2], [-4, 24, 2], [0, 0, 8, 16]),
    cube("armR", [4, 12, -2], [8, 24, 2], [0, 0, 8, 16]),
    cube("legL", [-4, 0, -2], [0, 12, 2], [0, 16, 8, 32]),
    cube("legR", [0, 0, -2], [4, 12, 2], [0, 16, 8, 32]),
  ];
  if (ch.id === "grandma") elements.push(cube("trolley", [5, 0, -3], [9, 8, 3], [16, 16, 32, 24]));
  if (ch.id === "lion") elements.push(cube("mane", [-5, 26, -5], [5, 34, 5], [16, 0, 32, 16]));
  if (ch.id === "builder") elements.push(cube("helmet", [-4.5, 31, -4.5], [4.5, 34, 4.5], [16, 16, 32, 24]));
  return {
    meta: { format_version: "4.10", model_format: "free", box_uv: false },
    name: `${ch.name}-${ch.role}`,
    resolution: { width: 64, height: 64 },
    elements,
    outliner: bones.map((b) => ({
      name: b.name,
      origin: b.origin,
      children: b.name === "root" ? b.children : elements.filter((e) => e.name === b.name || (b.name === "head" && (e.name === "mane" || e.name === "helmet")) || (b.name === "armR" && e.name === "trolley")).map((e) => e.name),
    })),
  };
}

function pad4(n) {
  return (n + 3) & ~3;
}

function buildGlb(ch, png) {
  // One mesh per bone cube, node hierarchy matching Blockbench pivots. Units: 1 block = 1/16 m? Use 1 unit = 0.0625 so character ~2m.
  const scale = 1 / 16;
  const parts = [
    { name: "body", parent: "root", pivot: [0, 12, 0], from: [-4, 12, -2], to: [4, 24, 2], color: ch.shirt },
    { name: "head", parent: "root", pivot: [0, 24, 0], from: [-4, 24, -4], to: [4, 32, 4], color: ch.skin },
    { name: "armL", parent: "root", pivot: [-6, 22, 0], from: [-8, 12, -2], to: [-4, 24, 2], color: ch.shirt },
    { name: "armR", parent: "root", pivot: [6, 22, 0], from: [4, 12, -2], to: [8, 24, 2], color: ch.shirt },
    { name: "legL", parent: "root", pivot: [-2, 12, 0], from: [-4, 0, -2], to: [0, 12, 2], color: ch.pants },
    { name: "legR", parent: "root", pivot: [2, 12, 0], from: [0, 0, -2], to: [4, 12, 2], color: ch.pants },
  ];
  if (ch.id === "lion") parts.push({ name: "mane", parent: "head", pivot: [0, 24, 0], from: [-5, 26, -5], to: [5, 34, 5], color: ch.accent });
  if (ch.id === "builder") parts.push({ name: "helmet", parent: "head", pivot: [0, 24, 0], from: [-4.5, 31, -4.5], to: [4.5, 34, 4.5], color: ch.accent });
  if (ch.id === "grandma") parts.push({ name: "trolley", parent: "armR", pivot: [6, 22, 0], from: [5, 0, -3], to: [9, 8, 3], color: ch.accent });

  const bin = [];
  let binLen = 0;
  const views = [];
  const accessors = [];
  const meshes = [];
  const nodes = [{ name: "root", children: [] }];
  const nodeIndex = { root: 0 };

  function pushView(buf, target) {
    const offset = binLen;
    const padded = Buffer.alloc(pad4(buf.length));
    buf.copy(padded);
    bin.push(padded);
    binLen += padded.length;
    views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, target });
    return views.length - 1;
  }

  for (const part of parts) {
    const [x0, y0, z0] = part.from;
    const [x1, y1, z1] = part.to;
    const px = part.pivot[0];
    const py = part.pivot[1];
    const pz = part.pivot[2];
    const corners = [
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
      [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0],
    ];
    const faces = [
      [0, 1, 2, 0, 2, 3],
      [4, 5, 6, 4, 6, 7],
      [1, 4, 7, 1, 7, 2],
      [5, 0, 3, 5, 3, 6],
      [3, 2, 7, 3, 7, 6],
      [5, 4, 1, 5, 1, 0],
    ];
    const pos = [];
    const nrm = [];
    const uv = [];
    const idx = [];
    const normals = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
    faces.forEach((face, fi) => {
      const base = pos.length / 3;
      for (let k = 0; k < 6; k += 1) idx.push(base + k);
      const order = [face[0], face[1], face[2], face[3], face[4], face[5]];
      order.forEach((ci, vi) => {
        const c = corners[ci];
        pos.push((c[0] - px) * scale, (c[1] - py) * scale, (c[2] - pz) * scale);
        nrm.push(...normals[fi]);
        uv.push((vi % 2) * 0.25, vi < 3 ? 0.25 : 0);
      });
    });
    const posBuf = Buffer.from(new Float32Array(pos).buffer);
    const nrmBuf = Buffer.from(new Float32Array(nrm).buffer);
    const uvBuf = Buffer.from(new Float32Array(uv).buffer);
    const idxBuf = Buffer.from(new Uint16Array(idx).buffer);
    const pv = pushView(posBuf, 34962);
    const nv = pushView(nrmBuf, 34962);
    const uvv = pushView(uvBuf, 34962);
    const iv = pushView(idxBuf, 34963);
    const pa = accessors.length;
    accessors.push({ bufferView: pv, componentType: 5126, count: pos.length / 3, type: "VEC3", max: [1, 1, 1], min: [-1, -1, -1] });
    accessors.push({ bufferView: nv, componentType: 5126, count: nrm.length / 3, type: "VEC3" });
    accessors.push({ bufferView: uvv, componentType: 5126, count: uv.length / 2, type: "VEC2" });
    accessors.push({ bufferView: iv, componentType: 5123, count: idx.length, type: "SCALAR" });
    meshes.push({
      primitives: [{ attributes: { POSITION: pa, NORMAL: pa + 1, TEXCOORD_0: pa + 2 }, indices: pa + 3, material: 0 }],
    });
    const ni = nodes.length;
    nodeIndex[part.name] = ni;
    nodes.push({
      name: part.name,
      mesh: meshes.length - 1,
      translation: [part.pivot[0] * scale, part.pivot[1] * scale, part.pivot[2] * scale],
    });
    if (part.parent === "root") nodes[0].children.push(ni);
  }
  // attach child bones
  for (const part of parts) {
    if (part.parent !== "root") {
      const parent = nodes[nodeIndex[part.parent]];
      parent.children = parent.children || [];
      parent.children.push(nodeIndex[part.name]);
      // child translation relative to parent pivot
      const node = nodes[nodeIndex[part.name]];
      const parentPart = parts.find((p) => p.name === part.parent);
      node.translation = [
        (part.pivot[0] - parentPart.pivot[0]) * scale,
        (part.pivot[1] - parentPart.pivot[1]) * scale,
        (part.pivot[2] - parentPart.pivot[2]) * scale,
      ];
    }
  }

  const imgView = pushView(png, undefined);
  const json = {
    asset: { version: "2.0", generator: "hk-block-run character export" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes,
    meshes,
    materials: [{
      name: ch.id,
      pbrMetallicRoughness: {
        baseColorTexture: { index: 0 },
        metallicFactor: 0,
        roughnessFactor: 0.85,
      },
    }],
    textures: [{ source: 0 }],
    images: [{ mimeType: "image/png", bufferView: imgView }],
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: binLen }],
  };
  let jsonBuf = Buffer.from(JSON.stringify(json));
  const jsonPad = pad4(jsonBuf.length) - jsonBuf.length;
  if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  const binBuf = Buffer.concat(bin);
  const total = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(jsonBuf.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  jsonBuf.copy(out, 20);
  const binHeader = 20 + jsonBuf.length;
  out.writeUInt32LE(binBuf.length, binHeader);
  out.writeUInt32LE(0x004e4942, binHeader + 4);
  binBuf.copy(out, binHeader + 8);
  return out;
}

await mkdir(srcDir, { recursive: true });
await mkdir(outDir, { recursive: true });
const manifest = [];
for (const ch of CHARACTERS) {
  const png = paintTexture(ch);
  await writeFile(join(srcDir, `${ch.id}.png`), png);
  await writeFile(join(srcDir, `${ch.id}.bbmodel`), JSON.stringify(bbmodel(ch), null, 2));
  await writeFile(join(outDir, `${ch.id}.glb`), buildGlb(ch, png));
  manifest.push({ id: ch.id, name: ch.name, role: ch.role, glb: `${ch.id}.glb` });
}
await writeFile(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2));
console.log(`exported ${manifest.length} characters`);
