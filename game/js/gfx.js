/**
 * Procedural Hong Kong night-street textures, materials, skyline, and pooled track visuals.
 */
import * as THREE from "../vendor/three.module.js";
import { laneOffset, SEGMENT_LENGTH, TRACK_HALF_WIDTH, TRACK_THICKNESS } from "./config.js";
import { sampleSegment, segmentLength } from "./math.js";

const SIGN_FONT = '"PingFang HK", "PingFang TC", "Noto Sans HK", "WenQuanYi Zen Hei", sans-serif';
const SIGN_WORDS = ["夜市", "茶記", "涼茶", "糖水", "街坊", "燒味", "當舖", "通宵"];
const SIGN_COLORS = [
  ["#ff4d6d", "#2a0610"],
  ["#3dffd2", "#04241c"],
  ["#ffd166", "#2a1c04"],
  ["#7aa2ff", "#071428"],
  ["#ff8fab", "#240814"],
];

function hash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function valueNoise(x, y) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0);
  const b = hash2(x0 + 1, y0);
  const c = hash2(x0, y0 + 1);
  const d = hash2(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(x, y) {
  let v = 0;
  let a = 0.5;
  let f = 1;
  for (let i = 0; i < 5; i += 1) {
    v += a * valueNoise(x * f, y * f);
    a *= 0.5;
    f *= 2;
  }
  return v;
}

function makeCanvas(size, paint, repeat = true) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  paint(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeSignTexture(text, fg, bg) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 512);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 12;
  ctx.strokeRect(10, 10, 236, 492);
  ctx.fillStyle = fg;
  ctx.shadowColor = fg;
  ctx.shadowBlur = 18;
  ctx.font = `bold 96px ${SIGN_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const chars = Array.from(text);
  chars.forEach((ch, i) => {
    ctx.fillText(ch, 128, 120 + i * 140);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createTextures() {
  const asphalt = makeCanvas(512, (ctx, size) => {
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const n = fbm(x / 36, y / 36);
        const grit = hash2(x, y);
        let r = 42 + n * 18 + grit * 10;
        let g = 44 + n * 16 + grit * 8;
        let b = 50 + n * 18 + grit * 8;
        if (x > size * 0.48 && x < size * 0.52) {
          r = 210; g = 186; b = 72;
        }
        const i = (y * size + x) * 4;
        img.data[i] = r;
        img.data[i + 1] = g;
        img.data[i + 2] = b;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });
  asphalt.repeat.set(1.4, 6);

  const facade = makeCanvas(256, (ctx, size) => {
    ctx.fillStyle = "#c9b39a";
    ctx.fillRect(0, 0, size, size);
    for (let y = 8; y < size; y += 36) {
      for (let x = 10; x < size; x += 32) {
        const lit = hash2(x, y) > 0.42;
        ctx.fillStyle = lit ? "#f3d48a" : "#2a3348";
        ctx.fillRect(x, y, 18, 22);
        ctx.fillStyle = "rgba(20,16,12,0.35)";
        ctx.fillRect(x, y + 22, 18, 3);
      }
    }
  });
  facade.repeat.set(1, 2);

  const bamboo = makeCanvas(128, (ctx, size) => {
    ctx.fillStyle = "#c9a24a";
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 16) {
      ctx.fillStyle = "#8a6a28";
      ctx.fillRect(0, y, size, 3);
    }
  });

  const signs = SIGN_WORDS.map((word, i) => {
    const pair = SIGN_COLORS[i % SIGN_COLORS.length];
    return makeSignTexture(word, pair[0], pair[1]);
  });

  return { asphalt, facade, bamboo, signs };
}

export function createMaterials(textures) {
  const signMats = textures.signs.map((map) => new THREE.MeshStandardMaterial({
    map,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: 0.85,
    roughness: 0.4,
  }));
  return {
    stone: new THREE.MeshStandardMaterial({ map: textures.asphalt, roughness: 0.9, metalness: 0.04 }),
    stoneDark: new THREE.MeshStandardMaterial({ color: 0x6d675c, roughness: 0.86, metalness: 0.05 }),
    moss: new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.95 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xffd45a, roughness: 0.22, metalness: 0.88, emissive: 0xaa7700, emissiveIntensity: 0.55 }),
    gem: new THREE.MeshStandardMaterial({ color: 0xf0b24a, roughness: 0.35, metalness: 0.15, emissive: 0xaa5a10, emissiveIntensity: 0.35 }),
    bun: new THREE.MeshStandardMaterial({ color: 0xe8b85a, roughness: 0.55, emissive: 0x8a4a10, emissiveIntensity: 0.2 }),
    wood: new THREE.MeshStandardMaterial({ map: textures.bamboo, roughness: 0.78 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x3d6b48, roughness: 0.8 }),
    water: new THREE.MeshStandardMaterial({ color: 0x16364a, roughness: 0.16, metalness: 0.5, transparent: true, opacity: 0.88 }),
    beam: new THREE.MeshStandardMaterial({ color: 0xd8c27a, roughness: 0.62 }),
    hazard: new THREE.MeshStandardMaterial({ color: 0xc42828, roughness: 0.48, metalness: 0.18 }),
    taxi: new THREE.MeshStandardMaterial({ color: 0xe1262d, roughness: 0.38, metalness: 0.2, emissive: 0x6a1010, emissiveIntensity: 0.28 }),
    taxiRoof: new THREE.MeshStandardMaterial({ color: 0xf7f4ec, roughness: 0.35, emissive: 0x444038, emissiveIntensity: 0.12 }),
    tram: new THREE.MeshStandardMaterial({ color: 0x2f9a58, roughness: 0.45, metalness: 0.12, emissive: 0x0d3a20, emissiveIntensity: 0.22 }),
    tramCream: new THREE.MeshStandardMaterial({ color: 0xf6e7b4, roughness: 0.48, emissive: 0x5a4a20, emissiveIntensity: 0.16 }),
    minibus: new THREE.MeshStandardMaterial({ color: 0xf3e2a8, roughness: 0.45, emissive: 0x5a4a18, emissiveIntensity: 0.18 }),
    minibusStripe: new THREE.MeshStandardMaterial({ color: 0xd1262c, roughness: 0.42, emissive: 0x5a1010, emissiveIntensity: 0.2 }),
    facade: new THREE.MeshStandardMaterial({ map: textures.facade, roughness: 0.78, color: 0xf0dcc4 }),
    pastel: [
      new THREE.MeshStandardMaterial({ color: 0xd7b59a, roughness: 0.84 }),
      new THREE.MeshStandardMaterial({ color: 0xc9c2a8, roughness: 0.84 }),
      new THREE.MeshStandardMaterial({ color: 0xb7c4b0, roughness: 0.84 }),
      new THREE.MeshStandardMaterial({ color: 0xd2a8a0, roughness: 0.84 }),
    ],
    cloth: [
      new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.8, side: THREE.DoubleSide }),
      new THREE.MeshStandardMaterial({ color: 0x7eb0d6, roughness: 0.8, side: THREE.DoubleSide }),
      new THREE.MeshStandardMaterial({ color: 0xe7a0a8, roughness: 0.8, side: THREE.DoubleSide }),
    ],
    stall: new THREE.MeshStandardMaterial({ color: 0x8a3a28, roughness: 0.7 }),
    awning: new THREE.MeshStandardMaterial({ color: 0xe25b3a, roughness: 0.65, side: THREE.DoubleSide }),
    skyline: new THREE.MeshStandardMaterial({ color: 0x243044, roughness: 0.88, emissive: 0x2a3c58, emissiveIntensity: 0.35 }),
    windowLit: new THREE.MeshStandardMaterial({ color: 0xf0d48a, emissive: 0xc9a24a, emissiveIntensity: 0.7, roughness: 0.4 }),
    signMats,
    power: {
      magnet: new THREE.MeshStandardMaterial({ color: 0xff5a7a, emissive: 0xaa2040, emissiveIntensity: 0.5, roughness: 0.3 }),
      shield: new THREE.MeshStandardMaterial({ color: 0x6ad7ff, emissive: 0x2080aa, emissiveIntensity: 0.5, roughness: 0.3 }),
      boost: new THREE.MeshStandardMaterial({ color: 0xffc14a, emissive: 0xaa7010, emissiveIntensity: 0.5, roughness: 0.3 }),
      multi: new THREE.MeshStandardMaterial({ color: 0xc084ff, emissive: 0x6020aa, emissiveIntensity: 0.5, roughness: 0.3 }),
    },
  };
}

export function createSky() {
  const uniforms = {
    top: { value: new THREE.Color(0x070d1c) },
    mid: { value: new THREE.Color(0x1a2744) },
    bot: { value: new THREE.Color(0xc46a48) },
    sunDir: { value: new THREE.Vector3(-0.2, 0.08, 0.7).normalize() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 top;
      uniform vec3 mid;
      uniform vec3 bot;
      uniform vec3 sunDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(bot, mid, smoothstep(-0.12, 0.18, h));
        col = mix(col, top, smoothstep(0.12, 0.72, h));
        float sun = pow(max(dot(d, sunDir), 0.0), 180.0);
        col += vec3(1.0, 0.62, 0.32) * sun * 1.1;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(280, 24, 16), mat);
  mesh.frustumCulled = false;
  return mesh;
}

export function createLights(scene, quality) {
  const hemi = new THREE.HemisphereLight(0x8aa4d8, 0x2a2218, 0.62);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffd2a0, 0.95);
  sun.position.set(18, 28, 10);
  sun.castShadow = Boolean(quality.shadows);
  if (quality.shadows) {
    sun.shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 120;
    sun.shadow.camera.left = -36;
    sun.shadow.camera.right = 36;
    sun.shadow.camera.top = 36;
    sun.shadow.camera.bottom = -36;
    sun.shadow.bias = -0.0008;
  }
  scene.add(sun);
  scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0x6f8cff, 0.28);
  fill.position.set(-12, 10, -8);
  scene.add(fill);
  return { hemi, sun, fill };
}

function addMesh(parent, geo, mat, x, y, z, cast = true) {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function createSkyline(materials) {
  const root = new THREE.Group();
  const heights = [18, 28, 22, 34, 16, 40, 24, 30, 20, 36, 26, 32];
  for (let i = 0; i < heights.length; i += 1) {
    const h = heights[i];
    const w = 4.2 + (i % 3);
    const side = i < 6 ? -1 : 1;
    const slot = i < 6 ? i : i - 6;
    const x = side * (16 + slot * 6.4);
    const tower = addMesh(root, new THREE.BoxGeometry(w, h, 4.5), materials.skyline, x, h * 0.5, 0, false);
    tower.receiveShadow = false;
    if (i % 2 === 0) {
      addMesh(root, new THREE.BoxGeometry(w * 0.35, 0.4, 0.2), materials.windowLit, x, h * 0.62, 2.3, false);
    }
  }
  root.position.set(0, -1.2, 110);
  return {
    root,
    follow(pos, yaw) {
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      root.position.set(pos.x + fx * 118, -1.2, pos.z + fz * 118);
      root.rotation.y = yaw;
    },
  };
}

export function createTrackKit(materials, quality) {
  const floorGeo = new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2, TRACK_THICKNESS, 2.05);
  const longFloorGeo = new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2, TRACK_THICKNESS, SEGMENT_LENGTH);
  const railGeo = new THREE.BoxGeometry(0.22, 0.18, 2.05);
  const longRailGeo = new THREE.BoxGeometry(0.22, 0.18, SEGMENT_LENGTH);
  const buildingGeo = new THREE.BoxGeometry(3.6, 9.2, 5.4);
  const signGeo = new THREE.PlaneGeometry(1.05, 2.3);
  const poleGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6);
  const clothGeo = new THREE.PlaneGeometry(0.55, 0.7);
  const scaffoldGeo = new THREE.CylinderGeometry(0.05, 0.05, 4.2, 6);
  const stallGeo = new THREE.BoxGeometry(1.3, 1.1, 1.1);
  const awningGeo = new THREE.BoxGeometry(1.5, 0.06, 1.3);
  const coinGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.08, 16);
  const tartGeo = new THREE.CylinderGeometry(0.26, 0.3, 0.16, 12);
  const bunGeo = new THREE.SphereGeometry(0.26, 10, 8);
  const powerGeo = new THREE.IcosahedronGeometry(0.32, 0);
  const foliageN = quality.foliage;

  function addStreetDecor(group, seedish) {
    const buildings = [];
    const signs = [];
    const laundry = [];
    const scaffolds = [];
    const stalls = [];
    const n = Math.max(2, Math.round(3 * foliageN));
    for (let i = 0; i < n; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = 3.2 + i * 5.6;
      const b = addMesh(group, buildingGeo, materials.facade, side * 7.4, 4.4, z);
      b.scale.y = 0.85 + ((i + seedish) % 3) * 0.12;
      buildings.push(b);
      const sign = addMesh(group, signGeo, materials.signMats[(i + seedish) % materials.signMats.length], side * 5.35, 3.6, z + 0.4, false);
      sign.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      signs.push(sign);
    }
    const laundryN = Math.round(2 * foliageN);
    for (let i = 0; i < laundryN; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = 6 + i * 7;
      const pole = addMesh(group, poleGeo, materials.stoneDark, side * 5.1, 4.6, z, false);
      pole.rotation.z = Math.PI / 2;
      pole.scale.y = 0.7;
      const cloth = addMesh(group, clothGeo, materials.cloth[i % materials.cloth.length], side * 5.1, 4.15, z, false);
      laundry.push(pole, cloth);
    }
    if (foliageN > 0.4) {
      for (let i = 0; i < 4; i += 1) {
        const side = i % 2 === 0 ? -1 : 1;
        const pole = addMesh(group, scaffoldGeo, materials.wood, side * 4.55, 2.1, 2.4 + i * 4.4, false);
        scaffolds.push(pole);
      }
      const stall = addMesh(group, stallGeo, materials.stall, -5.3, 0.55, 12);
      const awning = addMesh(group, awningGeo, materials.awning, -5.3, 1.2, 12, false);
      stalls.push(stall, awning);
    }
    return { buildings, signs, laundry, scaffolds, stalls };
  }

  function buildStraight() {
    const group = new THREE.Group();
    const floor = addMesh(group, longFloorGeo, materials.stone, 0, -TRACK_THICKNESS * 0.5, SEGMENT_LENGTH * 0.5);
    const left = addMesh(group, longRailGeo, materials.stoneDark, -TRACK_HALF_WIDTH, 0.02, SEGMENT_LENGTH * 0.5);
    const right = addMesh(group, longRailGeo, materials.stoneDark, TRACK_HALF_WIDTH, 0.02, SEGMENT_LENGTH * 0.5);
    const gapA = addMesh(group, longFloorGeo, materials.stone, 0, -TRACK_THICKNESS * 0.5, 4);
    const gapB = addMesh(group, longFloorGeo, materials.stone, 0, -TRACK_THICKNESS * 0.5, 16);
    gapA.visible = false;
    gapB.visible = false;
    const tiles = [{ tile: floor, left, right, gapA, gapB, z: 0 }];
    const decor = addStreetDecor(group, 1);
    group.userData = { tiles, ...decor, kind: "straight" };
    return group;
  }

  function buildTurn() {
    const group = new THREE.Group();
    const tiles = [];
    const steps = 12;
    for (let i = 0; i < steps; i += 1) {
      const tile = addMesh(group, floorGeo, materials.stone, 0, -TRACK_THICKNESS * 0.5, 0);
      tiles.push(tile);
    }
    group.userData = { tiles, kind: "turn" };
    return group;
  }

  const coinPool = [];
  const gemPool = [];
  const obstaclePool = [];
  const powerPool = [];

  function take(pool, factory) {
    for (let i = 0; i < pool.length; i += 1) {
      if (!pool[i].visible) {
        pool[i].visible = true;
        return pool[i];
      }
    }
    const mesh = factory();
    pool.push(mesh);
    return mesh;
  }

  function makeObstacle() {
    const root = new THREE.Group();
    const taxi = new THREE.Group();
    addMesh(taxi, new THREE.BoxGeometry(1.7, 0.48, 0.95), materials.taxi, 0, 0.34, 0);
    addMesh(taxi, new THREE.BoxGeometry(1.2, 0.36, 0.86), materials.taxiRoof, 0, 0.74, -0.02);
    addMesh(taxi, new THREE.BoxGeometry(0.34, 0.1, 0.16), materials.gold, 0, 0.98, 0);
    addMesh(taxi, new THREE.BoxGeometry(1.74, 0.08, 0.18), materials.gold, 0, 0.18, 0.42);
    root.add(taxi);

    const tram = new THREE.Group();
    addMesh(tram, new THREE.BoxGeometry(1.7, 1.2, 1.05), materials.tram, 0, 0.72, 0);
    addMesh(tram, new THREE.BoxGeometry(1.64, 0.95, 1.0), materials.tramCream, 0, 1.78, 0);
    addMesh(tram, new THREE.BoxGeometry(1.72, 0.1, 1.08), materials.tram, 0, 2.3, 0);
    addMesh(tram, new THREE.BoxGeometry(1.2, 0.28, 0.08), materials.gold, 0, 1.15, 0.54);
    root.add(tram);

    const bus = new THREE.Group();
    addMesh(bus, new THREE.BoxGeometry(1.68, 1.55, 1.0), materials.minibus, 0, 0.88, 0);
    addMesh(bus, new THREE.BoxGeometry(1.72, 0.22, 1.04), materials.minibusStripe, 0, 0.72, 0);
    addMesh(bus, new THREE.BoxGeometry(1.1, 0.32, 0.08), materials.tram, 0, 1.25, 0.52);
    root.add(bus);

    const beam = new THREE.Group();
    addMesh(beam, new THREE.BoxGeometry(6.8, 0.22, 0.22), materials.gold, 0, 0, 0);
    addMesh(beam, new THREE.BoxGeometry(0.55, 0.38, 0.06), materials.awning, -1.6, -0.28, 0, false);
    addMesh(beam, new THREE.BoxGeometry(0.55, 0.38, 0.06), materials.taxi, 0.1, -0.26, 0, false);
    addMesh(beam, new THREE.BoxGeometry(0.55, 0.38, 0.06), materials.awning, 1.7, -0.3, 0, false);
    root.add(beam);

    const scaffold = new THREE.Group();
    addMesh(scaffold, new THREE.CylinderGeometry(0.12, 0.12, 2.6, 6), materials.gold, 0, 1.3, 0);
    addMesh(scaffold, new THREE.BoxGeometry(0.85, 0.1, 0.1), materials.gold, 0, 1.9, 0);
    addMesh(scaffold, new THREE.BoxGeometry(0.1, 0.1, 0.85), materials.gold, 0, 1.35, 0);
    root.add(scaffold);

    const bridge = addMesh(root, floorGeo, materials.wood, 0, 0, 0);
    root.userData = { taxi, tram, bus, beam, scaffold, bridge };
    return root;
  }

  function showKind(root, kind) {
    const u = root.userData;
    u.taxi.visible = kind === "hurdle";
    u.tram.visible = kind === "barrier";
    u.bus.visible = kind === "minibus";
    u.beam.visible = kind === "beam";
    u.scaffold.visible = kind === "pillar";
    u.bridge.visible = kind === "bridge";
  }

  return {
    buildStraight,
    buildTurn,
    hidePickups() {
      for (const m of coinPool) m.visible = false;
      for (const m of gemPool) m.visible = false;
      for (const m of obstaclePool) m.visible = false;
      for (const m of powerPool) m.visible = false;
    },
    syncSegment(group, seg) {
      const len = segmentLength(seg);
      group.position.set(seg.ox, 0, seg.oz);
      group.rotation.y = seg.yaw;
      if (seg.kind === "straight") {
        const piece = group.userData.tiles[0];
        let gap = null;
        for (let o = 0; o < seg.obstacles.length; o += 1) {
          if (seg.obstacles[o].kind === "gap") gap = seg.obstacles[o];
        }
        if (!gap) {
          piece.tile.visible = true;
          piece.gapA.visible = false;
          piece.gapB.visible = false;
        } else {
          piece.tile.visible = false;
          const half = gap.depth * 0.5;
          const aLen = Math.max(0.4, gap.z - half);
          const bStart = gap.z + half;
          const bLen = Math.max(0.4, len - bStart);
          piece.gapA.visible = true;
          piece.gapB.visible = true;
          piece.gapA.scale.z = aLen / SEGMENT_LENGTH;
          piece.gapB.scale.z = bLen / SEGMENT_LENGTH;
          piece.gapA.position.z = aLen * 0.5;
          piece.gapB.position.z = bStart + bLen * 0.5;
        }
        piece.left.visible = true;
        piece.right.visible = true;
      } else {
        group.position.set(0, 0, 0);
        group.rotation.y = 0;
        const tiles = group.userData.tiles;
        const dummyPos = { x: 0, y: 0, z: 0 };
        const dummyYaw = { value: 0 };
        for (let i = 0; i < tiles.length; i += 1) {
          const z = ((i + 0.5) / tiles.length) * len;
          sampleSegment(seg, z, 0, 0, dummyPos, dummyYaw);
          tiles[i].position.set(dummyPos.x, -TRACK_THICKNESS * 0.5, dummyPos.z);
          tiles[i].rotation.y = dummyYaw.value;
        }
      }
    },
    placePickup(scene, seg, item, time) {
      const dummyPos = { x: 0, y: 0, z: 0 };
      const dummyYaw = { value: 0 };
      sampleSegment(seg, item.z, laneOffset(item.lane), item.y, dummyPos, dummyYaw);
      if (item.gem) {
        const mesh = take(gemPool, () => {
          const m = new THREE.Group();
          const tart = new THREE.Mesh(tartGeo, materials.gem);
          tart.castShadow = true;
          const bun = new THREE.Mesh(bunGeo, materials.bun);
          bun.position.y = 0.08;
          bun.scale.set(1.05, 0.72, 1.05);
          bun.castShadow = true;
          m.add(tart, bun);
          scene.add(m);
          return m;
        });
        const useBun = (Math.floor(item.z * 3) % 2) === 0;
        mesh.children[0].visible = !useBun;
        mesh.children[1].visible = useBun;
        mesh.position.set(dummyPos.x, dummyPos.y + Math.sin(time * 3 + item.z) * 0.12, dummyPos.z);
        mesh.rotation.y = time * 2.2;
        return mesh;
      }
      const mesh = take(coinPool, () => {
        const m = new THREE.Mesh(coinGeo, materials.gold);
        m.rotation.x = Math.PI / 2;
        m.castShadow = true;
        scene.add(m);
        return m;
      });
      mesh.position.set(dummyPos.x, dummyPos.y + Math.sin(time * 4 + item.z) * 0.1, dummyPos.z);
      mesh.rotation.z = time * 3.4;
      return mesh;
    },
    placePower(scene, seg, item, time) {
      const dummyPos = { x: 0, y: 0, z: 0 };
      sampleSegment(seg, item.z, laneOffset(item.lane), item.y, dummyPos, null);
      const mesh = take(powerPool, () => {
        const m = new THREE.Mesh(powerGeo, materials.power.magnet);
        m.castShadow = true;
        scene.add(m);
        return m;
      });
      mesh.material = materials.power[item.kind] || materials.power.magnet;
      mesh.position.set(dummyPos.x, dummyPos.y + Math.sin(time * 3) * 0.15, dummyPos.z);
      mesh.rotation.y = time * 1.8;
      return mesh;
    },
    placeObstacle(scene, seg, ob) {
      if (ob.kind === "gap") return null;
      const dummyPos = { x: 0, y: 0, z: 0 };
      const dummyYaw = { value: 0 };
      const laneX = ob.allLanes ? 0 : laneOffset(ob.lane);
      sampleSegment(seg, ob.z, laneX, 0, dummyPos, dummyYaw);
      const root = take(obstaclePool, () => {
        const g = makeObstacle();
        scene.add(g);
        return g;
      });
      const kind = ob.kind === "barrier" && (Math.floor(ob.z) % 2 === 0) ? "minibus" : ob.kind;
      showKind(root, kind);
      root.position.set(dummyPos.x, 0, dummyPos.z);
      root.rotation.set(0, dummyYaw.value, 0);
      root.scale.set(1, 1, 1);
      if (ob.kind === "beam") {
        root.position.y = (ob.y || 1.18) + 0.22;
      } else if (ob.kind === "bridge") {
        root.position.y = -0.05;
        root.scale.z = (ob.depth || 8) / 2;
        root.rotation.z = ob.tilt || 0;
      }
      return root;
    },
  };
}

export function createWater(materials) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(520, 520, 1, 1), materials.water);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -3.4;
  mesh.receiveShadow = true;
  return mesh;
}

export function createGround(materials) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), materials.moss);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -3.55;
  mesh.receiveShadow = true;
  return mesh;
}
