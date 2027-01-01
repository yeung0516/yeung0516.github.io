/**
 * Procedural textures, materials, sky, lighting, and pooled track visuals.
 */
import * as THREE from "../vendor/three.module.js";
import { LANE_WIDTH, SEGMENT_LENGTH, TRACK_HALF_WIDTH, TRACK_THICKNESS, TURN_RADIUS } from "./config.js";
import { sampleSegment, segmentLength } from "./math.js";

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

function makeCanvas(size, paint) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  paint(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createTextures() {
  const stone = makeCanvas(512, (ctx, size) => {
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const n = fbm(x / 48, y / 48);
        const crack = Math.abs(fbm(x / 18, y / 18) - 0.5);
        const moss = fbm(x / 70 + 8, y / 70);
        const tile = ((x >> 6) + (y >> 6)) & 1;
        let r = 148 + n * 42 + tile * 8;
        let g = 122 + n * 34 + tile * 6;
        let b = 86 + n * 22;
        if (x % 64 < 2 || y % 64 < 2) {
          r *= 0.62; g *= 0.62; b *= 0.62;
        }
        if (crack < 0.045) {
          r *= 0.55; g *= 0.55; b *= 0.55;
        }
        if (moss > 0.62) {
          r = r * 0.55 + 40;
          g = g * 0.55 + 78;
          b = b * 0.5 + 32;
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
  stone.repeat.set(2, 4);

  const bark = makeCanvas(256, (ctx, size) => {
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const n = fbm(x / 12, y / 40);
        const i = (y * size + x) * 4;
        img.data[i] = 62 + n * 40;
        img.data[i + 1] = 40 + n * 24;
        img.data[i + 2] = 24 + n * 12;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  });

  const leaf = makeCanvas(256, (ctx, size) => {
    ctx.fillStyle = "#1f5a32";
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 180; i += 1) {
      ctx.fillStyle = `rgba(${30 + Math.random() * 40},${90 + Math.random() * 70},${30 + Math.random() * 30},0.55)`;
      ctx.beginPath();
      ctx.ellipse(Math.random() * size, Math.random() * size, 8 + Math.random() * 16, 4 + Math.random() * 8, Math.random() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  return { stone, bark, leaf };
}

export function createMaterials(textures) {
  return {
    stone: new THREE.MeshStandardMaterial({ map: textures.stone, roughness: 0.86, metalness: 0.06 }),
    stoneDark: new THREE.MeshStandardMaterial({ color: 0x8d7d66, roughness: 0.88, metalness: 0.05 }),
    moss: new THREE.MeshStandardMaterial({ color: 0x3a5c34, roughness: 0.92 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xffd45a, roughness: 0.22, metalness: 0.88, emissive: 0xaa7700, emissiveIntensity: 0.55 }),
    gem: new THREE.MeshStandardMaterial({ color: 0x5ce1ff, roughness: 0.18, metalness: 0.4, emissive: 0x1490b0, emissiveIntensity: 0.55 }),
    wood: new THREE.MeshStandardMaterial({ map: textures.bark, roughness: 0.84 }),
    leaf: new THREE.MeshStandardMaterial({ map: textures.leaf, roughness: 0.78 }),
    water: new THREE.MeshStandardMaterial({ color: 0x1a5a62, roughness: 0.18, metalness: 0.45, transparent: true, opacity: 0.86 }),
    beam: new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.7 }),
    hazard: new THREE.MeshStandardMaterial({ color: 0x8a3a28, roughness: 0.6 }),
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
    top: { value: new THREE.Color(0x1a4a6e) },
    mid: { value: new THREE.Color(0x7eb7c9) },
    bot: { value: new THREE.Color(0xe7c48a) },
    sunDir: { value: new THREE.Vector3(0.35, 0.42, 0.25).normalize() },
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
        vec3 col = mix(bot, mid, smoothstep(-0.08, 0.22, h));
        col = mix(col, top, smoothstep(0.18, 0.78, h));
        float sun = pow(max(dot(d, sunDir), 0.0), 240.0);
        col += vec3(1.0, 0.86, 0.55) * sun * 1.6;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(240, 24, 16), mat);
  mesh.frustumCulled = false;
  return mesh;
}

export function createLights(scene, quality) {
  const hemi = new THREE.HemisphereLight(0xb9dcff, 0x3d4a28, 0.72);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe2b0, 1.35);
  sun.position.set(18, 28, 10);
  sun.castShadow = Boolean(quality.shadows);
  if (quality.shadows) {
    sun.shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 80;
    sun.shadow.camera.left = -22;
    sun.shadow.camera.right = 22;
    sun.shadow.camera.top = 22;
    sun.shadow.camera.bottom = -22;
    sun.shadow.bias = -0.0008;
  }
  scene.add(sun);
  scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0x88aacc, 0.28);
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

export function createTrackKit(materials, quality) {
  const floorGeo = new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2, TRACK_THICKNESS, 2.05);
  const longFloorGeo = new THREE.BoxGeometry(TRACK_HALF_WIDTH * 2, TRACK_THICKNESS, SEGMENT_LENGTH);
  const railGeo = new THREE.BoxGeometry(0.28, 0.55, 2.05);
  const longRailGeo = new THREE.BoxGeometry(0.28, 0.55, SEGMENT_LENGTH);
  const pillarGeo = new THREE.BoxGeometry(0.7, 3.4, 0.7);
  const treeTrunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 2.6, 6);
  const treeCrownGeo = new THREE.ConeGeometry(1.35, 2.8, 7);
  const fernGeo = new THREE.ConeGeometry(0.45, 0.7, 5);
  const coinGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.09, 16);
  const gemGeo = new THREE.OctahedronGeometry(0.28, 0);
  const barrierGeo = new THREE.BoxGeometry(1.7, 1.7, 0.7);
  const hurdleGeo = new THREE.BoxGeometry(1.7, 0.72, 0.55);
  const beamGeo = new THREE.BoxGeometry(6.6, 0.38, 0.38);
  const powerGeo = new THREE.IcosahedronGeometry(0.32, 0);
  const tileCount = Math.ceil(SEGMENT_LENGTH / 2) + 2;
  const foliageN = quality.foliage;

  function buildStraight() {
    const group = new THREE.Group();
    const floor = addMesh(group, longFloorGeo, materials.stone, 0, -TRACK_THICKNESS * 0.5, SEGMENT_LENGTH * 0.5);
    const left = addMesh(group, longRailGeo, materials.stoneDark, -TRACK_HALF_WIDTH, 0.12, SEGMENT_LENGTH * 0.5);
    const right = addMesh(group, longRailGeo, materials.stoneDark, TRACK_HALF_WIDTH, 0.12, SEGMENT_LENGTH * 0.5);
    const gapA = addMesh(group, longFloorGeo, materials.stone, 0, -TRACK_THICKNESS * 0.5, 4);
    const gapB = addMesh(group, longFloorGeo, materials.stone, 0, -TRACK_THICKNESS * 0.5, 16);
    gapA.visible = false;
    gapB.visible = false;
    const tiles = [{ tile: floor, left, right, gapA, gapB, z: 0 }];
    const pillars = [];
    for (let i = 0; i < 3; i += 1) {
      pillars.push(addMesh(group, pillarGeo, materials.stone, -TRACK_HALF_WIDTH - 0.7, 1.5, 4 + i * 7));
      pillars.push(addMesh(group, pillarGeo, materials.stone, TRACK_HALF_WIDTH + 0.7, 1.5, 4 + i * 7));
    }
    const trees = [];
    const treeN = Math.round(4 * foliageN);
    for (let i = 0; i < treeN; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      const t = new THREE.Group();
      addMesh(t, treeTrunkGeo, materials.wood, 0, 1.3, 0);
      addMesh(t, treeCrownGeo, materials.leaf, 0, 3.1, 0);
      t.position.set(side * (6.4 + (i % 3) * 0.7), 0, 3 + i * 4.2);
      group.add(t);
      trees.push(t);
    }
    const ferns = [];
    const fernN = Math.round(6 * foliageN);
    for (let i = 0; i < fernN; i += 1) {
      const side = i % 2 === 0 ? -1 : 1;
      ferns.push(addMesh(group, fernGeo, materials.moss, side * 4.6, 0.3, 2 + i * 2.8, false));
    }
    group.userData = { tiles, pillars, trees, ferns, kind: "straight" };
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

  return {
    buildStraight,
    buildTurn,
    hidePickups() {
      for (const m of coinPool) m.visible = false;
      for (const m of gemPool) m.visible = false;
      for (const m of obstaclePool) m.visible = false;
      for (const m of powerPool) m.visible = false;
    },
    syncSegment(group, seg, materialsRef) {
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
      sampleSegment(seg, item.z, item.lane * LANE_WIDTH, item.y, dummyPos, dummyYaw);
      if (item.gem) {
        const mesh = take(gemPool, () => {
          const m = new THREE.Mesh(gemGeo, materials.gem);
          m.castShadow = true;
          scene.add(m);
          return m;
        });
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
      sampleSegment(seg, item.z, item.lane * LANE_WIDTH, item.y, dummyPos, null);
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
      const laneX = ob.allLanes ? 0 : ob.lane * LANE_WIDTH;
      sampleSegment(seg, ob.z, laneX, 0, dummyPos, dummyYaw);
      const mesh = take(obstaclePool, () => {
        const m = new THREE.Mesh(barrierGeo, materials.stoneDark);
        m.castShadow = true;
        m.receiveShadow = true;
        scene.add(m);
        return m;
      });
      if (ob.kind === "beam") {
        mesh.geometry = beamGeo;
        mesh.material = materials.beam;
        mesh.position.set(dummyPos.x, (ob.y || 1.18) + 0.2, dummyPos.z);
        mesh.scale.set(1, 1, 1);
      } else if (ob.kind === "hurdle") {
        mesh.geometry = hurdleGeo;
        mesh.material = materials.hazard;
        mesh.position.set(dummyPos.x, 0.36, dummyPos.z);
      } else if (ob.kind === "bridge") {
        mesh.geometry = floorGeo;
        mesh.material = materials.wood;
        mesh.position.set(dummyPos.x, -0.05, dummyPos.z);
        mesh.scale.set(1, 1, (ob.depth || 8) / 2);
        mesh.rotation.z = ob.tilt || 0;
      } else if (ob.kind === "pillar") {
        mesh.geometry = pillarGeo;
        mesh.material = materials.stoneDark;
        mesh.position.set(dummyPos.x, 1.2, dummyPos.z);
        mesh.scale.set(0.7, 0.7, 0.7);
      } else {
        mesh.geometry = barrierGeo;
        mesh.material = materials.stoneDark;
        mesh.position.set(dummyPos.x, 0.85, dummyPos.z);
        mesh.scale.set(1, 1, 1);
      }
      mesh.rotation.y = dummyYaw.value;
      if (ob.kind !== "bridge") mesh.rotation.z = 0;
      return mesh;
    },
    geos: { floorGeo, longFloorGeo, railGeo, longRailGeo, pillarGeo, treeTrunkGeo, treeCrownGeo, fernGeo, coinGeo, gemGeo, barrierGeo, hurdleGeo, beamGeo, powerGeo },
  };
}

export function createWater(materials) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(420, 420, 1, 1), materials.water);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -3.4;
  mesh.receiveShadow = true;
  return mesh;
}

export function createGround(materials) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(420, 420), materials.moss);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -3.55;
  mesh.receiveShadow = true;
  return mesh;
}
