/**
 * 霓虹巷走 bootstrap: state machine, fixed-timestep loop, scene sync, debug API.
 */
import * as THREE from "../vendor/three.module.js";
import { createAudio } from "./audio.js";
import { createHunter, createWarden } from "./character.js";
import {
  FOG_DENSITY,
  MAX_FRAME_DT,
  MAX_PHYS_STEPS,
  PHYS_DT,
  TURN_WINDOW_BEFORE,
} from "./config.js";
import {
  createGround,
  createLights,
  createMaterials,
  createSky,
  createSkyline,
  createTextures,
  createTrackKit,
  createWater,
} from "./gfx.js";
import { createInput } from "./input.js";
import { sampleSegment, segmentLength } from "./math.js";
import { createParticles } from "./particles.js";
import { loadSave, saveSave } from "./persist.js";
import { createSim } from "./physics.js";
import { prefersReducedMotion } from "./quality.js";
import { createRenderer } from "./render.js";
import { createRng, hashSeed } from "./rng.js";
import { createUI } from "./ui.js";
import { createWorld, upcomingTurn } from "./world.js";

const canvas = document.getElementById("gameCanvas");
const ui = createUI(document.getElementById("app"));
const params = new URLSearchParams(window.location.search);
const debug = params.has("debug") || params.has("autostart");

function showFatal(message) {
  ui.showError(message || "出咗問題，請重新載入再試。");
}

window.addEventListener("error", (event) => {
  showFatal(event.message || "發生未預期錯誤");
});
window.addEventListener("unhandledrejection", (event) => {
  showFatal(String(event.reason || "發生未預期錯誤"));
});

function boot() {
  const save = loadSave();
  const reducedPref = prefersReducedMotion() || save.reducedMotion;
  ui.setBest(save.bestScore);
  ui.setMuted(save.muted);
  ui.setQuality(save.quality);
  ui.setMotion(save.reducedMotion);

  const forcedQuality = params.get("quality");
  const gfx = createRenderer(canvas, forcedQuality || save.quality, forcedQuality || save.quality);
  if (!gfx) {
    ui.showFallback(true);
    ui.showMenu(false);
    return;
  }

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x1a2438, FOG_DENSITY);
  const textures = createTextures();
  const materials = createMaterials(textures);
  const sky = createSky();
  scene.add(sky);
  const skyline = createSkyline(materials);
  scene.add(skyline.root);
  const lights = createLights(scene, gfx.quality);
  const ground = createGround(materials);
  scene.add(ground);
  let water = null;
  if (gfx.quality.water) {
    water = createWater(materials);
    scene.add(water);
  }

  const kit = createTrackKit(materials, gfx.quality);
  const hunter = createHunter();
  const warden = createWarden();
  scene.add(hunter.root);
  scene.add(warden.root);
  const particles = createParticles(scene, gfx.quality.particles);
  const audio = createAudio();
  audio.setMuted(save.muted);

  let seedValue = params.get("seed") || String(Date.now());
  let rng = createRng(hashSeed(seedValue));
  const world = createWorld(rng);
  const sim = createSim(world);

  const views = new Map();
  const playerPos = new THREE.Vector3();
  const wardenPos = new THREE.Vector3();
  const yawBox = { value: 0 };
  const pose = { x: 0, y: 0, z: 0 };

  let mode = "menu";
  let acc = 0;
  let last = performance.now();
  let frames = 0;
  let fpsTime = 0;
  let fps = 0;
  let tutorialT = 0;
  let reducedMotion = reducedPref;
  let running = true;

  function recycleViews() {
    const live = new Set(world.segments.map((s) => s.index));
    for (const [index, group] of views) {
      if (!live.has(index)) {
        scene.remove(group);
        views.delete(index);
      }
    }
    for (const seg of world.segments) {
      let group = views.get(seg.index);
      if (!group) {
        group = seg.kind === "straight" ? kit.buildStraight() : kit.buildTurn();
        scene.add(group);
        views.set(seg.index, group);
      }
      kit.syncSegment(group, seg, materials);
    }
  }

  function syncWorld(time) {
    recycleViews();
    kit.hidePickups();
    for (const seg of world.segments) {
      for (const coin of seg.coins) {
        if (!coin.taken) kit.placePickup(scene, seg, coin, time);
      }
      for (const p of seg.powerups) {
        if (!p.taken) kit.placePower(scene, seg, p, time);
      }
      for (const ob of seg.obstacles) kit.placeObstacle(scene, seg, ob);
    }
  }

  function placeActors(view, time) {
    const seg = world.segmentByIndex(view.segIndex) || world.segmentAtDistance(view.distance);
    if (!seg) return;
    const localZ = Math.max(0, view.distance - seg.distanceStart);
    sampleSegment(seg, Math.min(localZ, segmentLength(seg)), view.laneX, view.y, pose, yawBox);
    playerPos.set(pose.x, pose.y, pose.z);
    hunter.root.position.copy(playerPos);
    hunter.root.rotation.y = yawBox.value;
    const runnerYaw = yawBox.value;
    hunter.pose(time, {
      speed: view.speed,
      sliding: view.sliding,
      grounded: view.grounded,
      stumbleT: view.stumbleT,
      laneX: view.laneX,
      shield: sim.state.shieldT > 0,
    });

    const wardenDist = Math.max(0, view.distance - sim.state.wardenGap);
    const wSeg = world.segmentAtDistance(wardenDist);
    if (wSeg) {
      sampleSegment(wSeg, Math.max(0, wardenDist - wSeg.distanceStart), view.laneX * 0.35, 0, pose, yawBox);
      wardenPos.set(pose.x, pose.y, pose.z);
      warden.root.position.copy(wardenPos);
      warden.root.rotation.y = yawBox.value;
      warden.pose(time, view.speed);
      warden.root.scale.setScalar(0.92);
    }

    sky.position.copy(playerPos);
    skyline.follow(playerPos, runnerYaw);
    ground.position.x = playerPos.x;
    ground.position.z = playerPos.z;
    if (water) {
      water.position.x = playerPos.x;
      water.position.z = playerPos.z;
      water.position.y = -3.4 + Math.sin(time * 0.7) * 0.05;
    }
    lights.sun.position.set(playerPos.x + 18, 28, playerPos.z + 10);
    lights.sun.target.position.copy(playerPos);
    lights.sun.target.updateMatrixWorld();
  }

  function tutorialText() {
    if (save.tutorialDone) return "";
    if (tutorialT < 3.2) return "左右掃，或者用方向鍵轉線。";
    if (tutorialT < 6.2) return "向上掃或者撳空白鍵，跳過缺口同的士。";
    if (tutorialT < 9.2) return "向下掃，跣過晾衫竹。";
    if (tutorialT < 12.5) return "見到轉角，就向同一邊掃。";
    return "";
  }

  function startRun(freshSeed) {
    if (freshSeed && !params.get("seed")) seedValue = String(Date.now());
    rng = createRng(hashSeed(seedValue));
    world.reset(rng);
    sim.reset();
    for (const group of views.values()) scene.remove(group);
    views.clear();
    mode = "playing";
    acc = 0;
    tutorialT = 0;
    ui.showMenu(false);
    ui.showPause(false);
    ui.hideOver();
    ui.showHud(true);
    ui.setTutorial(tutorialText());
    audio.unlock();
    if (!save.muted) audio.startMusic();
    gfx.snap(new THREE.Vector3(0, 0, 0), 0);
  }

  function pauseGame() {
    if (mode !== "playing") return;
    mode = "paused";
    ui.showPause(true);
    audio.stopMusic();
  }

  function resumeGame() {
    if (mode !== "paused") return;
    mode = "playing";
    ui.showPause(false);
    last = performance.now();
    if (!save.muted) audio.startMusic();
  }

  function finishRun() {
    mode = "over";
    audio.stopMusic();
    audio.crash();
    const score = Math.floor(sim.state.score);
    const isNewBest = score > save.bestScore;
    if (isNewBest) save.bestScore = score;
    if (sim.state.distance > save.bestDistance) save.bestDistance = sim.state.distance;
    save.tutorialDone = true;
    saveSave(save);
    ui.setBest(save.bestScore);
    ui.showHud(false);
    ui.setTurn(null);
    ui.setTutorial("");
    ui.setPowers({ magnetT: 0, shieldT: 0, boostT: 0, multiT: 0 });
    ui.showOver({
      score,
      best: save.bestScore,
      distance: sim.state.distance,
      coins: sim.state.coins,
      gems: sim.state.gems,
      isNewBest,
    });
  }

  function handleAction(action) {
    audio.unlock();
    if (action === "pause") {
      if (mode === "playing") pauseGame();
      else if (mode === "paused") resumeGame();
      return;
    }
    if (action === "start") {
      if (mode === "menu" || mode === "over") startRun(true);
      return;
    }
    if (mode !== "playing") return;
    sim.applyAction(action);
  }

  const input = createInput(document.body, handleAction);

  document.getElementById("playBtn").addEventListener("click", () => {
    audio.click();
    startRun(true);
  });
  document.getElementById("touchPad").addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-act]");
    if (!btn) return;
    handleAction(btn.dataset.act);
  });
  document.getElementById("resumeBtn").addEventListener("click", () => resumeGame());
  document.getElementById("quitBtn").addEventListener("click", () => {
    mode = "menu";
    ui.showPause(false);
    ui.showHud(false);
    ui.showMenu(true);
    audio.stopMusic();
  });
  document.getElementById("retryBtn").addEventListener("click", () => startRun(true));
  document.getElementById("menuBtn").addEventListener("click", () => {
    mode = "menu";
    ui.hideOver();
    ui.showMenu(true);
  });
  document.getElementById("pauseBtn").addEventListener("click", () => pauseGame());
  document.getElementById("muteBtn").addEventListener("click", () => {
    save.muted = !save.muted;
    saveSave(save);
    audio.setMuted(save.muted);
    ui.setMuted(save.muted);
    if (!save.muted && mode === "playing") audio.startMusic();
  });
  document.getElementById("qualitySelect").addEventListener("change", (event) => {
    save.quality = event.target.value;
    saveSave(save);
  });
  document.getElementById("motionToggle").addEventListener("change", (event) => {
    save.reducedMotion = event.target.checked;
    reducedMotion = save.reducedMotion || prefersReducedMotion();
    saveSave(save);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && mode === "playing") pauseGame();
  });
  window.addEventListener("pagehide", () => {
    if (mode === "playing") pauseGame();
  });

  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    pauseGame();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    gfx.resize();
  });

  function onResize() {
    gfx.resize();
  }
  window.addEventListener("resize", onResize);
  window.addEventListener("orientationchange", onResize);
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", onResize);
    window.visualViewport.addEventListener("scroll", onResize);
  }

  function handleEvents(events, view) {
    for (let i = 0; i < events.length; i += 1) {
      const e = events[i];
      if (e.type === "coin") {
        audio.coin();
        particles.coin(playerPos.x, playerPos.y + 1, playerPos.z);
      } else if (e.type === "gem") {
        audio.gem();
        particles.gem(playerPos.x, playerPos.y + 1.1, playerPos.z);
      } else if (e.type === "jump") audio.jump();
      else if (e.type === "slide") {
        audio.slide();
        particles.dust(playerPos.x, 0.1, playerPos.z);
      } else if (e.type === "land") {
        audio.land();
        particles.dust(playerPos.x, 0.1, playerPos.z);
      } else if (e.type === "lane") audio.lane();
      else if (e.type === "turn") audio.turn();
      else if (e.type === "power") audio.power();
      else if (e.type === "stumble") {
        audio.stumble();
        particles.spark(playerPos.x, playerPos.y + 0.8, playerPos.z);
      } else if (e.type === "shield-break") {
        audio.stumble();
        particles.spark(playerPos.x, playerPos.y + 1, playerPos.z);
      } else if (e.type === "crash") {
        particles.crash(playerPos.x, playerPos.y + 0.6, playerPos.z);
      }
    }
  }

  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    const rawDt = Math.min(MAX_FRAME_DT, (now - last) / 1000);
    last = now;
    fpsTime += rawDt;
    frames += 1;
    if (fpsTime >= 0.4) {
      fps = frames / fpsTime;
      frames = 0;
      fpsTime = 0;
      if (debug) {
        ui.els.fps.hidden = false;
        ui.setFps(`${fps.toFixed(0)} fps · ${gfx.getFrameEma().toFixed(1)} ms`);
      }
    }
    gfx.adapt(rawDt * 1000);

    if (mode === "playing") {
      acc += rawDt;
      let steps = 0;
      while (acc >= PHYS_DT && steps < MAX_PHYS_STEPS) {
        const events = sim.step(PHYS_DT);
        handleEvents(events);
        acc -= PHYS_DT;
        steps += 1;
        if (sim.state.crashed) {
          finishRun();
          break;
        }
      }
      tutorialT += rawDt;
      ui.setTutorial(tutorialText());
      if (tutorialT > 13 && !save.tutorialDone) {
        save.tutorialDone = true;
        saveSave(save);
      }
    } else if (mode === "over" && sim.state.ragdoll) {
      sim.step(PHYS_DT);
    }

    const alpha = mode === "playing" ? acc / PHYS_DT : 1;
    const view = sim.interpolated(alpha);
    const time = sim.state.time;
    syncWorld(time);
    placeActors(view, time);

    if (sim.state.crashed && sim.state.ragdoll) {
      hunter.applyRagdoll(sim.state.ragdoll);
      hunter.root.position.x += sim.state.ragdoll.x;
      hunter.root.position.y = sim.state.ragdoll.y;
      hunter.root.position.z += sim.state.ragdoll.z;
    }

    if (mode === "playing" || mode === "paused" || mode === "over") {
      gfx.follow(playerPos, view.yaw, rawDt, sim.state.boostT > 0, reducedMotion);
      if (mode === "playing" || mode === "paused") {
        ui.setHud(sim.state);
        ui.setPowers(sim.state);
      }
      const turn = upcomingTurn(world, sim.player.distance);
      if (mode === "playing" && turn) {
        const remain = turn.distanceStart - sim.player.distance;
        const show = turn.kind !== "straight" && (remain <= TURN_WINDOW_BEFORE + 2 || sim.player.segIndex === turn.index);
        ui.setTurn(show ? turn.kind : null);
      } else ui.setTurn(null);
    } else {
      gfx.follow(new THREE.Vector3(0, 0, 4), 0, rawDt, false, true);
      hunter.root.position.set(0, 0, 4);
      hunter.pose(now / 1000, { speed: 8, sliding: false, grounded: true, stumbleT: 0, laneX: 0, shield: false });
      warden.root.position.set(0, 0, -6);
      syncWorld(now / 1000);
    }

    particles.update(rawDt);
    gfx.render(scene);
  }

  ui.showMenu(true);
  ui.showHud(false);
  recycleViews();
  requestAnimationFrame(frame);

  if (params.has("autostart")) startRun(false);

  window.__RELIC_RUSH__ = {
    start: () => startRun(false),
    pause: pauseGame,
    resume: resumeGame,
    action: (name) => handleAction(name),
    crash: (reason) => {
      sim.crash(reason || "debug");
      finishRun();
    },
    getState: () => ({
      mode,
      score: sim.state.score,
      coins: sim.state.coins,
      gems: sim.state.gems,
      distance: sim.state.distance,
      lane: sim.player.lane,
      laneX: sim.player.laneX,
      yaw: sim.player.yaw,
      y: sim.player.y,
      sliding: sim.player.sliding,
      grounded: sim.player.grounded,
      crashed: sim.state.crashed,
      crashReason: sim.state.crashReason,
      magnetT: sim.state.magnetT,
      shieldT: sim.state.shieldT,
      boostT: sim.state.boostT,
      multiplier: sim.state.multiplier,
      wardenGap: sim.state.wardenGap,
      turnArmed: sim.player.turnArmed,
      segIndex: sim.player.segIndex,
      fps,
      frameMs: gfx.getFrameEma(),
      quality: gfx.quality.name,
      dpr: gfx.getDpr(),
    }),
    grant: (kind) => {
      if (kind === "magnet") sim.state.magnetT = 8;
      if (kind === "shield") sim.state.shieldT = 10;
      if (kind === "boost") sim.state.boostT = 4;
      if (kind === "multi") {
        sim.state.multiT = 9;
        sim.state.multiplier = 2;
      }
    },
    forceCoin: () => {
      sim.state.coins += 1;
      sim.state.score += 10;
    },
    world,
    sim,
    projectRunner: () => {
      const v = playerPos.clone().project(gfx.camera);
      return {
        ndcX: v.x,
        ndcY: v.y,
        screenX: (v.x * 0.5 + 0.5) * canvas.clientWidth,
        screenY: (-v.y * 0.5 + 0.5) * canvas.clientHeight,
      };
    },
  };
}

try {
  boot();
} catch (err) {
  showFatal(err && err.message ? err.message : "開唔到霓虹巷走");
}
