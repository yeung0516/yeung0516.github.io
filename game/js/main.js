/**
 * 霓虹巷走 bootstrap: avatar select, voxel city, local sim, optional multiplayer.
 */
import * as THREE from "../vendor/three.module.js";
import { CHARACTERS } from "./avatars.js";
import { createCity, obstaclesOnEdge, sampleEdge } from "./city.js";
import {
  CAM_BACK,
  CAM_HEIGHT,
  CAM_LOOK_AHEAD,
  CAM_LOOK_HEIGHT,
  GAME_VERSION,
  JUNCTION_WINDOW,
  ROUND_SECONDS,
  laneOffset,
} from "./config.js";
import { loadGlb, poseAvatar } from "./glb.js";
import { createInput } from "./input.js";
import { buildChunk, buildLandmarks, chunkCount } from "./mesh.js";
import { createNet } from "./net.js";
import { applyAction, createRunner, poseOf, stepRunner } from "./sim.js";

const canvas = document.getElementById("gameCanvas");
const params = new URLSearchParams(location.search);
const VERSION = GAME_VERSION;

function $(id) { return document.getElementById(id); }

function showError(message) {
  $("errorPanel").hidden = false;
  $("errorText").textContent = message || "出咗問題，請重新載入。";
}

window.addEventListener("error", (event) => showError(event.message));
window.addEventListener("unhandledrejection", (event) => showError(String(event.reason || "發生未預期錯誤")));

function geometryFrom(chunk) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(chunk.position, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(chunk.normal, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(chunk.color, 3));
  geo.setIndex(new THREE.BufferAttribute(chunk.index, 1));
  return geo;
}

async function buildWorld(seed, lod) {
  try {
    const worker = new Worker(new URL("./voxel-worker.js", import.meta.url), { type: "module" });
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("worker timeout")), 8000);
      worker.onmessage = (event) => {
        clearTimeout(timer);
        resolve(event.data);
      };
      worker.onerror = (err) => {
        clearTimeout(timer);
        reject(err);
      };
      worker.postMessage({ seed, lod });
    });
    worker.terminate();
    return result;
  } catch {
    const n = chunkCount();
    const chunks = [];
    for (let cz = 0; cz < n; cz += 1) {
      for (let cx = 0; cx < n; cx += 1) chunks.push(buildChunk(seed, cx, cz, lod));
    }
    return { chunks, landmarks: buildLandmarks(seed) };
  }
}

async function boot() {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  if (!renderer.getContext()) {
    $("fallback").hidden = false;
    $("menu").hidden = true;
    return;
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x8eb7d2, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x9ec4dc, 48, 220);
  const camera = new THREE.PerspectiveCamera(68, 1, 0.1, 520);
  const hemi = new THREE.HemisphereLight(0xddeeff, 0x445544, 0.85);
  const sun = new THREE.DirectionalLight(0xfff1d2, 1.15);
  sun.position.set(30, 48, 16);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  scene.add(hemi, sun);

  const seed = Number(params.get("seed")) || 20270102;
  const forcedStart = params.has("start") ? Number(params.get("start")) : null;
  const safe = params.has("safe");
  const city = createCity(seed);
  const coarse = matchMedia("(pointer: coarse)").matches || innerWidth < 800;
  const world = await buildWorld(seed, coarse);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.04 });
  const chunkMeshes = [];
  for (const chunk of world.chunks) {
    const mesh = new THREE.Mesh(geometryFrom(chunk), mat);
    mesh.castShadow = !coarse;
    mesh.receiveShadow = true;
    scene.add(mesh);
    chunkMeshes.push(mesh);
  }
  const land = new THREE.Mesh(geometryFrom(world.landmarks), mat);
  scene.add(land);

  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(520, 180),
    new THREE.MeshStandardMaterial({ color: 0x2a6f8f, roughness: 0.25, metalness: 0.2 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, -0.4, -((city.grid - 1) / 2) * city.spacing - 70);
  scene.add(water);

  const avatarCache = new Map();
  async function avatarRoot(id) {
    if (!avatarCache.has(id)) {
      const root = await loadGlb(`game/assets/characters/${id}.glb?v=${VERSION}`);
      avatarCache.set(id, root);
    }
    return avatarCache.get(id).clone(true);
  }

  let selected = localStorage.getItem("neon-avatar") || "office";
  const previewScene = new THREE.Scene();
  const previewCam = new THREE.PerspectiveCamera(35, 1, 0.1, 20);
  previewCam.position.set(0, 1.3, 3.2);
  previewCam.lookAt(0, 0.9, 0);
  previewScene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1));
  let previewRoot = null;

  async function showPreview(id) {
    if (previewRoot) previewScene.remove(previewRoot);
    previewRoot = await avatarRoot(id);
    previewRoot.userData.bones = {};
    previewRoot.traverse((obj) => { if (obj.name) previewRoot.userData.bones[obj.name] = obj; });
    previewScene.add(previewRoot);
  }

  const picker = $("avatarPicker");
  for (const ch of CHARACTERS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "avatarBtn";
    btn.dataset.id = ch.id;
    btn.innerHTML = `<strong>${ch.name}</strong><span>${ch.role}</span>`;
    btn.setAttribute("aria-label", `${ch.name}，${ch.role}`);
    if (ch.id === selected) btn.classList.add("on");
    btn.addEventListener("click", () => {
      selected = ch.id;
      localStorage.setItem("neon-avatar", selected);
      picker.querySelectorAll("button").forEach((el) => el.classList.toggle("on", el.dataset.id === selected));
      showPreview(selected);
    });
    picker.appendChild(btn);
  }
  await showPreview(selected);

  const previewCanvas = $("avatarPreview");
  const previewRenderer = new THREE.WebGLRenderer({ canvas: previewCanvas, antialias: true, alpha: true });
  previewRenderer.setSize(180, 180, false);

  let mode = "menu";
  let runner = createRunner(city, { avatar: selected, playerKey: 7, name: "你" });
  const others = new Map();
  const remotes = new Map();
  let net = null;
  let solo = true;
  let roundT = 0;
  let last = performance.now();
  let acc = 0;
  const STEP = 1 / 60;

  const obstacleGroup = new THREE.Group();
  scene.add(obstacleGroup);
  const obstacleMat = {
    taxi: new THREE.MeshStandardMaterial({ color: 0xd1262c, roughness: 0.5 }),
    tram: new THREE.MeshStandardMaterial({ color: 0x2f9a58, roughness: 0.5 }),
    beam: new THREE.MeshStandardMaterial({ color: 0xe0c36a, roughness: 0.6 }),
    monster: new THREE.MeshStandardMaterial({ color: 0x7a4ad1, roughness: 0.55 }),
    gap: new THREE.MeshStandardMaterial({ color: 0x11151c, roughness: 0.9 }),
  };
  function syncObstacles() {
    obstacleGroup.clear();
    const edge = city.edges[runner.edge];
    for (const ob of obstaclesOnEdge(city, runner.edge)) {
      const pose = { x: 0, y: 0, z: 0, yaw: 0 };
      sampleEdge(city, runner.edge, ob.z, ob.allLanes ? 0 : laneOffset(ob.lane), pose);
      let mesh;
      if (ob.kind === "beam") mesh = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.28, 0.28), obstacleMat.beam);
      else if (ob.kind === "gap") mesh = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.2, 2.4), obstacleMat.gap);
      else if (ob.kind === "tram") mesh = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 2.4), obstacleMat.tram);
      else if (ob.kind === "monster") mesh = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.6, 1.3), obstacleMat.monster);
      else mesh = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.8, 2.2), obstacleMat.taxi);
      mesh.position.set(pose.x, pose.y + (ob.kind === "beam" ? 1.35 : ob.kind === "tram" ? 1.1 : 0.5), pose.z);
      mesh.rotation.y = pose.yaw;
      obstacleGroup.add(mesh);
    }
    void edge;
  }

  const localAvatar = await avatarRoot(selected);
  localAvatar.userData.bones = {};
  localAvatar.traverse((obj) => { if (obj.name) localAvatar.userData.bones[obj.name] = obj; });
  scene.add(localAvatar);

  function resize() {
    const w = Math.max(1, innerWidth);
    const h = Math.max(1, innerHeight);
    camera.aspect = w / h;
    camera.fov = camera.aspect < 0.8 ? 74 : 64;
    camera.updateProjectionMatrix();
    const dpr = Math.min(devicePixelRatio || 1, coarse ? 1.25 : 1.75);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
  }
  addEventListener("resize", resize);
  resize();

  function setHud() {
    $("scoreValue").textContent = String(Math.floor(runner.score));
    $("coinValue").textContent = String(runner.coins);
    $("distValue").textContent = `${Math.floor(runner.distance)} 米`;
    const bots = [...remotes.values()].filter((r) => r.bot).length;
    $("multiValue").textContent = solo ? (bots ? `單人 · 電腦 ${bots}` : "單人") : `${1 + others.size} 人`;
    $("bestValue").textContent = String(Math.floor(Number(localStorage.getItem("neon-best") || 0)));
  }

  function junctionUi() {
    const edge = city.edges[runner.edge];
    const remain = edge.len - runner.dist;
    const box = $("routeChoice");
    if (mode !== "playing" || remain > JUNCTION_WINDOW || remain < 0.4) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
  }

  async function spawnRemote(info) {
    if (remotes.has(info.id) || info.id === (net && net.playerId)) return;
    const root = await avatarRoot(info.avatar || "office");
    root.userData.bones = {};
    root.traverse((obj) => { if (obj.name) root.userData.bones[obj.name] = obj; });
    scene.add(root);
    const sim = createRunner(city, {
      id: info.id,
      avatar: info.avatar,
      name: info.name,
      startNode: info.startNode,
      bot: info.bot,
    });
    remotes.set(info.id, { root, sim, bot: Boolean(info.bot) });
    others.set(info.id, info);
  }

  function startRun(useNet) {
    runner = createRunner(city, { avatar: selected, playerKey: Math.floor(Math.random() * 1e6), startNode: forcedStart ?? undefined, safe, name: "你" });
    mode = "playing";
    roundT = 0;
    solo = !useNet;
    camera.position.set(0, 20, 0);
    $("menu").hidden = true;
    $("hud").hidden = false;
    $("pauseBtn").hidden = false;
    $("touchPad").hidden = false;
    $("overPanel").hidden = true;
    $("netStatus").textContent = solo ? "單人模式" : "連線中";
    if (solo) {
      for (let i = 0; i < 3; i += 1) {
        const node = city.nodes[runner.startNode];
        const nx = Math.max(0, Math.min(city.grid - 1, node.x + (i - 1)));
        const nz = Math.max(0, Math.min(city.grid - 1, node.z + 1));
        spawnRemote({ id: `bot-${i}`, avatar: CHARACTERS[(i + 2) % CHARACTERS.length].id, name: "電腦", startNode: nz * city.grid + nx, bot: true });
      }
    }
  }

  async function tryOnline() {
    net = createNet(location.search);
    try {
      const assigned = await net.enter({ avatar: selected, name: ($("nickInput").value || "").slice(0, 12) });
      startRun(true);
      runner.startNode = assigned.startNode ?? runner.startNode;
      net.on((msg) => {
        if (msg.t === "welcome") {
          $("netStatus").textContent = `房間 ${msg.roomId} · ${msg.count} 人`;
          if (msg.startNode != null) {
            runner = createRunner(city, { avatar: selected, startNode: msg.startNode, name: "你" });
          }
        }
        if (msg.t === "peer") spawnRemote(msg);
        if (msg.t === "event" && remotes.has(msg.id)) {
          const remote = remotes.get(msg.id);
          if (msg.action) applyAction(city, remote.sim, msg.action);
        }
        if (msg.t === "leave") {
          const remote = remotes.get(msg.id);
          if (remote) scene.remove(remote.root);
          remotes.delete(msg.id);
          others.delete(msg.id);
        }
        if (msg.t === "offline") $("netStatus").textContent = "連線中斷，改為單人";
      });
    } catch {
      $("netStatus").textContent = "伺服器未連上，單人模式";
      startRun(false);
    }
  }

  function finish(reason) {
    mode = "over";
    const best = Math.max(Number(localStorage.getItem("neon-best") || 0), Math.floor(runner.score));
    localStorage.setItem("neon-best", String(best));
    $("overScore").textContent = String(Math.floor(runner.score));
    $("overDist").textContent = `${Math.floor(runner.distance)} 米`;
    $("overReason").textContent = reason;
    $("overPanel").hidden = false;
    $("hud").hidden = true;
    $("routeChoice").hidden = true;
    if (net && !solo) net.send({ t: "finish", score: Math.floor(runner.score), distance: Math.floor(runner.distance), choices: runner.choiceLog });
  }

  function onAction(action) {
    if (mode !== "playing") return;
    applyAction(city, runner, action);
    if (net && !solo) net.send({ t: "event", action, at: runner.time });
  }

  createInput(document.body, onAction);
  $("playBtn").addEventListener("click", () => tryOnline());
  $("soloBtn").addEventListener("click", () => startRun(false));
  $("retryBtn").addEventListener("click", () => startRun(solo));
  $("menuBtn").addEventListener("click", () => {
    mode = "menu";
    $("overPanel").hidden = true;
    $("menu").hidden = false;
  });
  $("pauseBtn").addEventListener("click", () => {
    if (mode === "playing") {
      mode = "paused";
      $("pausePanel").hidden = false;
    }
  });
  $("resumeBtn").addEventListener("click", () => {
    mode = "playing";
    $("pausePanel").hidden = true;
  });
  $("routeChoice").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-route]");
    if (btn) onAction(btn.dataset.route);
  });
  $("touchPad").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-act]");
    if (btn) onAction(btn.dataset.act);
  });

  const camPos = new THREE.Vector3();
  const look = new THREE.Vector3();

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;

    if (previewRoot && mode === "menu") {
      previewRoot.rotation.y += dt * 0.7;
      poseAvatar(previewRoot, t, "wave");
      previewRenderer.render(previewScene, previewCam);
    }

    if (mode === "playing") {
      acc += dt;
      while (acc >= STEP) {
        stepRunner(city, runner, STEP);
        for (const remote of remotes.values()) stepRunner(city, remote.sim, STEP);
        acc -= STEP;
        roundT += STEP;
      }
      if (runner.crashed) finish("撞到障礙");
      else if (roundT >= ROUND_SECONDS) finish("今鋪時間到");
      setHud();
      junctionUi();
    }

    const pose = poseOf(city, runner);
    localAvatar.position.set(pose.x, pose.y, pose.z);
    localAvatar.rotation.y = pose.yaw;
    poseAvatar(localAvatar, t, runner.sliding ? "slide" : runner.grounded ? "run" : "jump");

    for (const remote of remotes.values()) {
      const p = poseOf(city, remote.sim);
      remote.root.position.set(p.x, p.y, p.z);
      remote.root.rotation.y = p.yaw;
      poseAvatar(remote.root, t, remote.sim.sliding ? "slide" : "run");
    }

    const fx = Math.sin(pose.yaw);
    const fz = Math.cos(pose.yaw);
    camPos.set(pose.x - fx * CAM_BACK, pose.y + CAM_HEIGHT, pose.z - fz * CAM_BACK);
    look.set(pose.x + fx * CAM_LOOK_AHEAD, pose.y + CAM_LOOK_HEIGHT, pose.z + fz * CAM_LOOK_AHEAD);
    syncObstacles();
    camera.position.lerp(camPos, 1 - Math.exp(-8 * dt));
    camera.lookAt(look);
    renderer.render(scene, camera);
  }
  requestAnimationFrame(frame);

  window.__HK_BLOCK_RUN__ = {
    version: VERSION,
    startSolo: () => startRun(false),
    action: (name) => onAction(name),
    getState: () => ({
      mode,
      solo,
      score: runner.score,
      distance: runner.distance,
      lane: runner.lane,
      laneX: runner.laneX,
      yaw: runner.yaw,
      y: runner.y,
      x: runner.x,
      z: runner.z,
      sliding: runner.sliding,
      grounded: runner.grounded,
      crashed: runner.crashed,
      others: [...remotes.values()].map((r) => ({ id: r.sim.id, bot: r.bot, x: r.sim.x, z: r.sim.z, name: r.sim.name })),
      pending: runner.pending,
      edge: runner.edge,
      dist: runner.dist,
      remain: city.edges[runner.edge].len - runner.dist,
    }),
    projectRunner: () => {
      const v = new THREE.Vector3(runner.x || 0, (runner.yWorld || 0) + 1, runner.z || 0).project(camera);
      return {
        screenX: (v.x * 0.5 + 0.5) * canvas.clientWidth,
        screenY: (-v.y * 0.5 + 0.5) * canvas.clientHeight,
      };
    },
    city,
    choose: (kind) => onAction(kind),
  };
}

boot().catch((err) => showError(err && err.message ? err.message : "開唔到霓虹巷走"));
