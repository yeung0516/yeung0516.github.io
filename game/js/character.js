/**
 * Procedural relic hunter and stone-warden meshes with run / jump / slide poses.
 */
import * as THREE from "../vendor/three.module.js";

function mat(color, extras = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: extras.roughness ?? 0.62,
    metalness: extras.metalness ?? 0.08,
    emissive: extras.emissive ?? 0x000000,
    emissiveIntensity: extras.emissiveIntensity ?? 0,
  });
}

function limb(w, h, d, material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function createHunter() {
  const root = new THREE.Group();
  const cloth = mat(0x1c6b6a, { roughness: 0.7 });
  const clothDark = mat(0x134846, { roughness: 0.72 });
  const skin = mat(0xc68642, { roughness: 0.55 });
  const leather = mat(0x5a3a22, { roughness: 0.8 });
  const gold = mat(0xd4a017, { roughness: 0.35, metalness: 0.7 });
  const hair = mat(0x1b120c, { roughness: 0.85 });
  const scarfMat = mat(0xe8d7a8, { roughness: 0.65 });

  const hips = new THREE.Group();
  hips.position.y = 0.92;
  root.add(hips);
  root.scale.setScalar(1.22);

  const torso = limb(0.46, 0.58, 0.28, cloth);
  torso.position.y = 0.38;
  hips.add(torso);

  const sash = limb(0.5, 0.1, 0.3, gold);
  sash.position.y = 0.12;
  hips.add(sash);

  const pack = limb(0.32, 0.36, 0.18, leather);
  pack.position.set(0, 0.36, -0.2);
  pack.scale.set(0.85, 0.8, 0.7);
  hips.add(pack);

  const head = new THREE.Group();
  head.position.y = 0.78;
  hips.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), skin);
  skull.castShadow = true;
  head.add(skull);
  const hairMesh = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
  hairMesh.position.y = 0.04;
  head.add(hairMesh);
  const band = limb(0.38, 0.05, 0.2, gold);
  band.position.set(0, 0.06, 0.02);
  head.add(band);

  const scarf = limb(0.12, 0.42, 0.04, scarfMat);
  scarf.position.set(0.08, 0.42, -0.16);
  hips.add(scarf);

  function makeArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.3, 0.58, 0);
    hips.add(shoulder);
    const upper = limb(0.12, 0.32, 0.12, clothDark);
    upper.position.y = -0.16;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.32;
    shoulder.add(elbow);
    const lower = limb(0.1, 0.3, 0.1, skin);
    lower.position.y = -0.15;
    elbow.add(lower);
    return { shoulder, elbow };
  }

  function makeLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.12, 0, 0);
    hips.add(hip);
    const thigh = limb(0.14, 0.4, 0.16, clothDark);
    thigh.position.y = -0.2;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.4;
    hip.add(knee);
    const shin = limb(0.12, 0.38, 0.14, leather);
    shin.position.y = -0.19;
    knee.add(shin);
    const boot = limb(0.14, 0.1, 0.24, leather);
    boot.position.set(0, -0.4, 0.04);
    knee.add(boot);
    return { hip, knee };
  }

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  const shieldBubble = new THREE.Mesh(
    new THREE.SphereGeometry(1.05, 16, 12),
    new THREE.MeshStandardMaterial({
      color: 0x7fe7ff,
      transparent: true,
      opacity: 0.22,
      roughness: 0.2,
      metalness: 0.1,
      emissive: 0x2288aa,
      emissiveIntensity: 0.35,
    }),
  );
  shieldBubble.visible = false;
  shieldBubble.position.y = 1;
  root.add(shieldBubble);

  function pose(time, view) {
    const speed = view.speed || 12;
    const cycle = time * speed * 0.92;
    const swing = Math.sin(cycle);
    const swing2 = Math.sin(cycle + Math.PI);
    root.rotation.z = THREE.MathUtils.clamp(-(view.laneX - (view.laneTargetX ?? view.laneX)) * 0.08, -0.18, 0.18);

    if (view.sliding) {
      hips.position.y = 0.48;
      hips.rotation.x = 0.85;
      leftLeg.hip.rotation.x = -1.15;
      rightLeg.hip.rotation.x = -1.05;
      leftLeg.knee.rotation.x = 1.2;
      rightLeg.knee.rotation.x = 1.15;
      leftArm.shoulder.rotation.x = 0.9;
      rightArm.shoulder.rotation.x = 0.9;
      scarf.rotation.x = 0.6;
    } else if (!view.grounded) {
      hips.position.y = 0.92;
      hips.rotation.x = -0.12;
      leftLeg.hip.rotation.x = -0.55;
      rightLeg.hip.rotation.x = 0.35;
      leftLeg.knee.rotation.x = 0.9;
      rightLeg.knee.rotation.x = 0.45;
      leftArm.shoulder.rotation.x = -0.8;
      rightArm.shoulder.rotation.x = -0.7;
      scarf.rotation.x = -0.4 + Math.sin(time * 10) * 0.15;
    } else {
      hips.position.y = 0.92 + Math.abs(swing) * 0.04;
      hips.rotation.x = 0.12;
      leftLeg.hip.rotation.x = swing * 0.85;
      rightLeg.hip.rotation.x = swing2 * 0.85;
      leftLeg.knee.rotation.x = Math.max(0, -swing) * 0.9;
      rightLeg.knee.rotation.x = Math.max(0, -swing2) * 0.9;
      leftArm.shoulder.rotation.x = swing2 * 0.7;
      rightArm.shoulder.rotation.x = swing * 0.7;
      leftArm.elbow.rotation.x = 0.35;
      rightArm.elbow.rotation.x = 0.35;
      scarf.rotation.x = Math.sin(time * 8) * 0.25;
      scarf.rotation.z = Math.sin(time * 6) * 0.12;
    }

    if (view.stumbleT > 0) {
      hips.rotation.z = Math.sin(time * 28) * 0.18;
    } else {
      hips.rotation.z = 0;
    }
    shieldBubble.visible = Boolean(view.shield);
  }

  function applyRagdoll(ragdoll) {
    if (!ragdoll) return;
    root.rotation.set(ragdoll.rx, ragdoll.ry, ragdoll.rz);
  }

  return { root, pose, applyRagdoll, hips };
}

export function createWarden() {
  const root = new THREE.Group();
  const stone = mat(0x8a8070, { roughness: 0.82, metalness: 0.1 });
  const moss = mat(0x3d5a32, { roughness: 0.9 });
  const amber = mat(0xffb000, { roughness: 0.3, metalness: 0.2, emissive: 0xff8a00, emissiveIntensity: 0.85 });

  const body = limb(0.7, 0.48, 1.35, stone);
  body.position.y = 0.72;
  root.add(body);
  const mossPatch = limb(0.5, 0.08, 0.7, moss);
  mossPatch.position.set(0, 0.98, 0.1);
  root.add(mossPatch);

  const head = new THREE.Group();
  head.position.set(0, 0.86, 0.78);
  root.add(head);
  const skull = limb(0.42, 0.36, 0.46, stone);
  head.add(skull);
  const jaw = limb(0.3, 0.12, 0.28, stone);
  jaw.position.set(0, -0.16, 0.16);
  head.add(jaw);
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), amber);
  const eyeR = eyeL.clone();
  eyeL.position.set(-0.12, 0.06, 0.22);
  eyeR.position.set(0.12, 0.06, 0.22);
  head.add(eyeL, eyeR);

  const tail = limb(0.1, 0.1, 0.7, stone);
  tail.position.set(0, 0.78, -0.9);
  root.add(tail);

  const legs = [];
  const offsets = [
    [-0.24, 0.42],
    [0.24, 0.42],
    [-0.24, -0.42],
    [0.24, -0.42],
  ];
  for (let i = 0; i < 4; i += 1) {
    const g = new THREE.Group();
    g.position.set(offsets[i][0], 0.5, offsets[i][1]);
    root.add(g);
    const upper = limb(0.14, 0.32, 0.14, stone);
    upper.position.y = -0.16;
    g.add(upper);
    legs.push(g);
  }

  function pose(time, speed) {
    const cycle = time * (speed || 12) * 0.95;
    for (let i = 0; i < legs.length; i += 1) {
      legs[i].rotation.x = Math.sin(cycle + (i % 2) * Math.PI) * 0.55;
    }
    tail.rotation.y = Math.sin(time * 4) * 0.25;
    head.rotation.x = Math.sin(time * 3) * 0.05;
    body.position.y = 0.72 + Math.abs(Math.sin(cycle)) * 0.04;
  }

  return { root, pose };
}
