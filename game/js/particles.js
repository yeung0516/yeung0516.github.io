/**
 * Pooled particles with gravity, drag, and simple ground bounce. No per-frame allocs.
 */
import * as THREE from "../vendor/three.module.js";

const MAX = 220;

export function createParticles(scene, budget = 1) {
  const count = Math.max(40, Math.floor(MAX * budget));
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.12,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);

  const parts = new Array(count);
  for (let i = 0; i < count; i += 1) {
    parts[i] = {
      alive: false,
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      life: 0, maxLife: 1,
      r: 1, g: 1, b: 1,
      bounce: false,
    };
    positions[i * 3 + 1] = -999;
  }

  function spawn(opts) {
    for (let i = 0; i < count; i += 1) {
      const p = parts[i];
      if (p.alive) continue;
      p.alive = true;
      p.x = opts.x;
      p.y = opts.y;
      p.z = opts.z;
      p.vx = opts.vx;
      p.vy = opts.vy;
      p.vz = opts.vz;
      p.life = opts.life;
      p.maxLife = opts.life;
      p.r = opts.r;
      p.g = opts.g;
      p.b = opts.b;
      p.bounce = Boolean(opts.bounce);
      return;
    }
  }

  function burst(x, y, z, n, palette, speed, bounce) {
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random());
      spawn({
        x, y, z,
        vx: Math.cos(a) * s,
        vy: 1.5 + Math.random() * speed,
        vz: Math.sin(a) * s,
        life: 0.35 + Math.random() * 0.4,
        r: palette[0], g: palette[1], b: palette[2],
        bounce,
      });
    }
  }

  function update(dt) {
    for (let i = 0; i < count; i += 1) {
      const p = parts[i];
      const i3 = i * 3;
      if (!p.alive) {
        positions[i3 + 1] = -999;
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        positions[i3 + 1] = -999;
        continue;
      }
      p.vy -= 14 * dt;
      p.vx *= 1 - 1.4 * dt;
      p.vz *= 1 - 1.4 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.bounce && p.y < 0.05) {
        p.y = 0.05;
        p.vy *= -0.35;
      }
      const fade = p.life / p.maxLife;
      positions[i3] = p.x;
      positions[i3 + 1] = p.y;
      positions[i3 + 2] = p.z;
      colors[i3] = p.r * fade;
      colors[i3 + 1] = p.g * fade;
      colors[i3 + 2] = p.b * fade;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
  }

  function dispose() {
    scene.remove(points);
    geo.dispose();
    mat.dispose();
  }

  return {
    burst,
    dust(x, y, z) { burst(x, y, z, 6, [0.55, 0.48, 0.32], 1.6, true); },
    coin(x, y, z) { burst(x, y, z, 10, [1, 0.82, 0.2], 2.4, false); },
    gem(x, y, z) { burst(x, y, z, 12, [0.4, 0.9, 1], 2.6, false); },
    spark(x, y, z) { burst(x, y, z, 14, [1, 0.55, 0.15], 3.2, true); },
    crash(x, y, z) { burst(x, y, z, 22, [0.7, 0.62, 0.45], 3.8, true); },
    update,
    dispose,
  };
}
