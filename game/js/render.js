/**
 * Renderer, camera spring, adaptive quality, and WebGL context recovery.
 */
import * as THREE from "../vendor/three.module.js";
import {
  CAM_BACK,
  CAM_DAMPING,
  CAM_FOV_BASE,
  CAM_FOV_BOOST,
  CAM_HEIGHT,
  CAM_LOOK_AHEAD,
  CAM_STIFFNESS,
  QUALITY,
} from "./config.js";
import { detectQuality } from "./quality.js";

const _desired = new THREE.Vector3();
const _look = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _camVel = new THREE.Vector3();

export function createRenderer(canvas, qualityName, saveQuality) {
  const detected = detectQuality(saveQuality);
  const qName = qualityName === "auto" || !qualityName ? detected : qualityName;
  const quality = { ...QUALITY[qName] || QUALITY.medium, name: qName, detected };

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: quality.antialias,
      alpha: false,
      powerPreference: "high-performance",
      failIfMajorPerformanceCaveat: false,
    });
  } catch {
    return null;
  }
  if (!renderer.getContext()) return null;

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = quality.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x7eb7c9, 1);

  const camera = new THREE.PerspectiveCamera(CAM_FOV_BASE, 1, 0.1, 280);
  camera.position.set(0, CAM_HEIGHT, -CAM_BACK);

  let dpr = Math.min(window.devicePixelRatio || 1, quality.dprCap);
  let frameEma = 16.7;
  const cam = {
    pos: new THREE.Vector3(0, CAM_HEIGHT, -CAM_BACK),
    look: new THREE.Vector3(0, 1.2, 8),
  };

  function resize() {
    const vv = window.visualViewport;
    const w = Math.max(1, Math.floor(vv ? vv.width : window.innerWidth));
    const h = Math.max(1, Math.floor(vv ? vv.height : window.innerHeight));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
  }

  function adapt(dtMs) {
    frameEma = frameEma * 0.92 + dtMs * 0.08;
    if (frameEma > 22 && dpr > 1) {
      dpr = Math.max(1, dpr - 0.15);
      resize();
    } else if (frameEma < 14.5 && dpr < Math.min(window.devicePixelRatio || 1, quality.dprCap)) {
      dpr = Math.min(Math.min(window.devicePixelRatio || 1, quality.dprCap), dpr + 0.05);
      resize();
    }
  }

  function follow(playerPos, yaw, dt, boost, reducedMotion) {
    _forward.set(Math.sin(yaw), 0, Math.cos(yaw));
    _desired.copy(playerPos).addScaledVector(_forward, -CAM_BACK);
    _desired.y += CAM_HEIGHT;
    _look.copy(playerPos).addScaledVector(_forward, CAM_LOOK_AHEAD);
    _look.y += 1.35;

    const stiffness = reducedMotion ? CAM_STIFFNESS * 1.6 : CAM_STIFFNESS;
    _camVel.x += (_desired.x - cam.pos.x) * stiffness * dt;
    _camVel.y += (_desired.y - cam.pos.y) * stiffness * dt;
    _camVel.z += (_desired.z - cam.pos.z) * stiffness * dt;
    const damp = Math.exp(-CAM_DAMPING * dt);
    _camVel.multiplyScalar(damp);
    cam.pos.addScaledVector(_camVel, dt);
    cam.look.lerp(_look, 1 - Math.exp(-10 * dt));
    camera.position.copy(cam.pos);
    camera.lookAt(cam.look);
    const targetFov = boost ? CAM_FOV_BOOST : CAM_FOV_BASE;
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
    camera.updateProjectionMatrix();
  }

  function snap(playerPos, yaw) {
    _forward.set(Math.sin(yaw), 0, Math.cos(yaw));
    cam.pos.copy(playerPos).addScaledVector(_forward, -CAM_BACK);
    cam.pos.y += CAM_HEIGHT;
    cam.look.copy(playerPos).addScaledVector(_forward, CAM_LOOK_AHEAD);
    cam.look.y += 1.35;
    _camVel.set(0, 0, 0);
    camera.position.copy(cam.pos);
    camera.lookAt(cam.look);
  }

  resize();

  return {
    renderer,
    camera,
    quality,
    resize,
    adapt,
    follow,
    snap,
    getDpr: () => dpr,
    getFrameEma: () => frameEma,
    render(scene) {
      renderer.render(scene, camera);
    },
    dispose() {
      renderer.dispose();
    },
  };
}
