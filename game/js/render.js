/**
 * Renderer, camera spring, adaptive quality, and WebGL context recovery.
 */
import * as THREE from "../vendor/three.module.js";
import {
  CAM_BACK,
  CAM_FOV_BASE,
  CAM_FOV_BOOST,
  CAM_FOV_PORTRAIT,
  CAM_HEIGHT,
  CAM_LOOK_AHEAD,
  CAM_LOOK_HEIGHT,
  CAM_YAW_DAMP,
  QUALITY,
} from "./config.js";
import { detectQuality } from "./quality.js";

const _desired = new THREE.Vector3();
const _look = new THREE.Vector3();
const _forward = new THREE.Vector3();

function wrapAngle(delta) {
  let d = delta;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function fovForAspect(aspect, boost) {
  let fov = CAM_FOV_BASE;
  if (aspect < 0.92) fov = CAM_FOV_PORTRAIT;
  if (aspect < 0.58) fov = CAM_FOV_PORTRAIT + 4;
  if (boost) fov = Math.max(fov, CAM_FOV_BOOST);
  return fov;
}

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
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = quality.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x12182a, 1);

  const camera = new THREE.PerspectiveCamera(CAM_FOV_BASE, 1, 0.1, 420);
  camera.position.set(0, CAM_HEIGHT, -CAM_BACK);

  let dpr = Math.min(window.devicePixelRatio || 1, quality.dprCap);
  let frameEma = 16.7;
  const cam = {
    pos: new THREE.Vector3(0, CAM_HEIGHT, -CAM_BACK),
    look: new THREE.Vector3(0, CAM_LOOK_HEIGHT, CAM_LOOK_AHEAD),
    yaw: 0,
  };

  function resize() {
    const vv = window.visualViewport;
    const w = Math.max(1, Math.floor(vv ? vv.width : window.innerWidth));
    const h = Math.max(1, Math.floor(vv ? vv.height : window.innerHeight));
    camera.aspect = w / h;
    camera.fov = fovForAspect(camera.aspect, false);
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
    const yawDamp = reducedMotion ? CAM_YAW_DAMP * 1.35 : CAM_YAW_DAMP;
    cam.yaw += wrapAngle(yaw - cam.yaw) * (1 - Math.exp(-yawDamp * dt));
    _forward.set(Math.sin(cam.yaw), 0, Math.cos(cam.yaw));
    _desired.copy(playerPos).addScaledVector(_forward, -CAM_BACK);
    _desired.y += CAM_HEIGHT;
    _look.copy(playerPos).addScaledVector(_forward, CAM_LOOK_AHEAD);
    _look.y = playerPos.y + CAM_LOOK_HEIGHT;

    const posLambda = reducedMotion ? 16 : 12.5;
    const lookLambda = reducedMotion ? 14 : 9.5;
    cam.pos.lerp(_desired, 1 - Math.exp(-posLambda * dt));
    cam.look.lerp(_look, 1 - Math.exp(-lookLambda * dt));
    camera.position.copy(cam.pos);
    camera.lookAt(cam.look);
    const targetFov = fovForAspect(camera.aspect, boost);
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
    camera.updateProjectionMatrix();
  }

  function snap(playerPos, yaw) {
    cam.yaw = yaw;
    _forward.set(Math.sin(yaw), 0, Math.cos(yaw));
    cam.pos.copy(playerPos).addScaledVector(_forward, -CAM_BACK);
    cam.pos.y += CAM_HEIGHT;
    cam.look.copy(playerPos).addScaledVector(_forward, CAM_LOOK_AHEAD);
    cam.look.y = playerPos.y + CAM_LOOK_HEIGHT;
    camera.position.copy(cam.pos);
    camera.lookAt(cam.look);
    camera.fov = fovForAspect(camera.aspect, false);
    camera.updateProjectionMatrix();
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
