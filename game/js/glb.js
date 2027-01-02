/**
 * Minimal GLB loader for the exported block avatars. No external decoder.
 */
import * as THREE from "../vendor/three.module.js";

function readString(view, offset, length) {
  let s = "";
  for (let i = 0; i < length; i += 1) s += String.fromCharCode(view.getUint8(offset + i));
  return s;
}

export async function loadGlb(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("角色模型載入失敗");
  const buf = await res.arrayBuffer();
  const view = new DataView(buf);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error("角色模型格式不正確");
  const jsonLen = view.getUint32(12, true);
  const json = JSON.parse(readString(view, 20, jsonLen));
  const binOffset = 20 + jsonLen + 8;
  const bin = buf.slice(binOffset);

  function accessorArray(index) {
    const acc = json.accessors[index];
    const bv = json.bufferViews[acc.bufferView];
    const start = (bv.byteOffset || 0);
    const comps = acc.type === "VEC3" ? 3 : acc.type === "VEC2" ? 2 : 1;
    if (acc.componentType === 5126) return new Float32Array(bin, start, acc.count * comps);
    if (acc.componentType === 5123) return new Uint16Array(bin, start, acc.count * comps);
    return new Uint32Array(bin, start, acc.count * comps);
  }

  let texture = null;
  if (json.images && json.images[0]) {
    const img = json.images[0];
    const bv = json.bufferViews[img.bufferView];
    const bytes = new Uint8Array(bin, bv.byteOffset || 0, bv.byteLength);
    const blob = new Blob([bytes], { type: "image/png" });
    const bmp = await createImageBitmap(blob);
    texture = new THREE.Texture(bmp);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
  }

  const root = new THREE.Group();
  const nodes = json.nodes.map((node) => {
    const g = new THREE.Group();
    g.name = node.name || "";
    if (node.translation) g.position.fromArray(node.translation);
    if (node.mesh != null) {
      const prim = json.meshes[node.mesh].primitives[0];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(accessorArray(prim.attributes.POSITION).slice(), 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(accessorArray(prim.attributes.NORMAL).slice(), 3));
      if (prim.attributes.TEXCOORD_0 != null) {
        geo.setAttribute("uv", new THREE.BufferAttribute(accessorArray(prim.attributes.TEXCOORD_0).slice(), 2));
      }
      geo.setIndex(new THREE.BufferAttribute(accessorArray(prim.indices).slice(), 1));
      const mat = new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 0.85,
        metalness: 0.02,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      g.add(mesh);
    }
    return g;
  });
  json.nodes.forEach((node, i) => {
    (node.children || []).forEach((child) => nodes[i].add(nodes[child]));
  });
  const sceneRoot = json.scenes[0].nodes[0];
  root.add(nodes[sceneRoot]);
  root.userData.bones = {};
  root.traverse((obj) => {
    if (obj.name) root.userData.bones[obj.name] = obj;
  });
  return root;
}

export function poseAvatar(root, time, mode) {
  const bones = root.userData.bones || {};
  const swing = Math.sin(time * 10);
  if (bones.legL) bones.legL.rotation.x = mode === "slide" ? -0.8 : swing * 0.7;
  if (bones.legR) bones.legR.rotation.x = mode === "slide" ? -0.7 : -swing * 0.7;
  if (bones.armL) bones.armL.rotation.x = mode === "wave" ? -2.2 : -swing * 0.6;
  if (bones.armR) bones.armR.rotation.x = swing * 0.6;
  if (bones.head) bones.head.rotation.y = mode === "wave" ? Math.sin(time * 3) * 0.2 : 0;
  if (mode === "jump") {
    if (bones.legL) bones.legL.rotation.x = -0.4;
    if (bones.legR) bones.legR.rotation.x = 0.3;
  }
}
