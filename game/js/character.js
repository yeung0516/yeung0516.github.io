/**
 * Procedural night-market runner and friendly lion-dance pursuer.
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
  const tee = mat(0xf2efe6, { roughness: 0.7 });
  const teeDark = mat(0x1d3f6e, { roughness: 0.68 });
  const shorts = mat(0x243044, { roughness: 0.74 });
  const skin = mat(0xc68642, { roughness: 0.55 });
  const shoe = mat(0xf4f1ea, { roughness: 0.45 });
  const sole = mat(0x22262e, { roughness: 0.8 });
  const hair = mat(0x1b120c, { roughness: 0.85 });
  const bag = mat(0xc4452d, { roughness: 0.62 });
  const strap = mat(0x2a2118, { roughness: 0.7 });

  const hips = new THREE.Group();
  hips.position.y = 0.92;
  root.add(hips);
  root.scale.setScalar(1.22);

  const torso = limb(0.46, 0.58, 0.28, tee);
  torso.position.y = 0.38;
  hips.add(torso);

  const collar = limb(0.28, 0.08, 0.22, teeDark);
  collar.position.set(0, 0.64, 0.02);
  hips.add(collar);

  const pack = limb(0.28, 0.32, 0.14, bag);
  pack.position.set(0.16, 0.28, -0.2);
  hips.add(pack);
  const sling = limb(0.06, 0.42, 0.04, strap);
  sling.position.set(0.08, 0.42, -0.12);
  sling.rotation.z = 0.45;
  hips.add(sling);

  const head = new THREE.Group();
  head.position.y = 0.78;
  hips.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 12), skin);
  skull.castShadow = true;
  head.add(skull);
  const hairMesh = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
  hairMesh.position.y = 0.04;
  head.add(hairMesh);

  function makeArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.3, 0.58, 0);
    hips.add(shoulder);
    const upper = limb(0.12, 0.32, 0.12, tee);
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
    const thigh = limb(0.14, 0.4, 0.16, shorts);
    thigh.position.y = -0.2;
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.y = -0.4;
    hip.add(knee);
    const shin = limb(0.12, 0.38, 0.14, skin);
    shin.position.y = -0.19;
    knee.add(shin);
    const boot = limb(0.14, 0.1, 0.24, shoe);
    boot.position.set(0, -0.4, 0.04);
    knee.add(boot);
    const soleMesh = limb(0.15, 0.04, 0.26, sole);
    soleMesh.position.set(0, -0.46, 0.04);
    knee.add(soleMesh);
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
    } else if (!view.grounded) {
      hips.position.y = 0.92;
      hips.rotation.x = -0.12;
      leftLeg.hip.rotation.x = -0.55;
      rightLeg.hip.rotation.x = 0.35;
      leftLeg.knee.rotation.x = 0.9;
      rightLeg.knee.rotation.x = 0.45;
      leftArm.shoulder.rotation.x = -0.8;
      rightArm.shoulder.rotation.x = -0.7;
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
  const red = mat(0xd23a32, { roughness: 0.55, emissive: 0x6a1010, emissiveIntensity: 0.18 });
  const gold = mat(0xf0c14a, { roughness: 0.35, metalness: 0.45, emissive: 0xaa7010, emissiveIntensity: 0.25 });
  const cream = mat(0xf6e7c1, { roughness: 0.6 });
  const black = mat(0x1a1410, { roughness: 0.7 });
  const eyeWhite = mat(0xfff6e0, { roughness: 0.3 });
  const fur = mat(0xf08a2a, { roughness: 0.78 });

  const body = limb(0.78, 0.52, 1.2, red);
  body.position.y = 0.7;
  root.add(body);
  const belly = limb(0.5, 0.12, 0.7, gold);
  belly.position.set(0, 0.5, 0.08);
  root.add(belly);

  const head = new THREE.Group();
  head.position.set(0, 1.02, 0.72);
  root.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.38, 14, 12), red);
  skull.castShadow = true;
  skull.scale.set(1.05, 0.92, 1.1);
  head.add(skull);
  const mane = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10), fur);
  mane.scale.set(1.15, 0.85, 0.7);
  mane.position.set(0, 0.02, -0.12);
  head.add(mane);
  const brow = limb(0.42, 0.08, 0.12, gold);
  brow.position.set(0, 0.16, 0.28);
  head.add(brow);
  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), eyeWhite);
  const eyeR = eyeL.clone();
  eyeL.position.set(-0.14, 0.06, 0.3);
  eyeR.position.set(0.14, 0.06, 0.3);
  head.add(eyeL, eyeR);
  const pupilL = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), black);
  const pupilR = pupilL.clone();
  pupilL.position.set(-0.14, 0.06, 0.37);
  pupilR.position.set(0.14, 0.06, 0.37);
  head.add(pupilL, pupilR);
  const hornL = limb(0.08, 0.22, 0.08, gold);
  const hornR = hornL.clone();
  hornL.position.set(-0.16, 0.34, 0.02);
  hornR.position.set(0.16, 0.34, 0.02);
  head.add(hornL, hornR);
  const mouth = limb(0.22, 0.08, 0.1, cream);
  mouth.position.set(0, -0.16, 0.32);
  head.add(mouth);

  const tail = limb(0.12, 0.12, 0.55, fur);
  tail.position.set(0, 0.78, -0.82);
  root.add(tail);

  const legs = [];
  const offsets = [
    [-0.24, 0.38],
    [0.24, 0.38],
    [-0.24, -0.38],
    [0.24, -0.38],
  ];
  for (let i = 0; i < 4; i += 1) {
    const g = new THREE.Group();
    g.position.set(offsets[i][0], 0.48, offsets[i][1]);
    root.add(g);
    const upper = limb(0.16, 0.34, 0.16, red);
    upper.position.y = -0.16;
    g.add(upper);
    const paw = limb(0.18, 0.08, 0.2, gold);
    paw.position.y = -0.34;
    g.add(paw);
    legs.push(g);
  }

  function pose(time, speed) {
    const cycle = time * (speed || 12) * 0.95;
    for (let i = 0; i < legs.length; i += 1) {
      legs[i].rotation.x = Math.sin(cycle + (i % 2) * Math.PI) * 0.55;
    }
    tail.rotation.y = Math.sin(time * 5) * 0.35;
    head.rotation.x = Math.sin(time * 4) * 0.08;
    head.rotation.y = Math.sin(time * 2.4) * 0.12;
    body.position.y = 0.7 + Math.abs(Math.sin(cycle)) * 0.06;
    root.position.y = Math.abs(Math.sin(cycle * 0.5)) * 0.04;
  }

  return { root, pose };
}
