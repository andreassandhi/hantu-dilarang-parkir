import * as THREE from 'three';
import { dotTexture } from './textures.js';

const VERT = `
attribute float aSize; attribute vec4 aColor; varying vec4 vColor; uniform float uScale;
void main() {
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
uniform sampler2D uMap; varying vec4 vColor;
void main() { float a = texture2D(uMap, gl_PointCoord).a * vColor.a; if (a < 0.004) discard; gl_FragColor = vec4(vColor.rgb, a); }`;

// Kolam partikel berukuran tetap: tidak ada alokasi GPU saat permainan berjalan.
class Pool {
  constructor(scene, max, blending) {
    this.max = max; this.items = []; this.free = [];
    const g = this.geo = new THREE.BufferGeometry();
    for (const [n, s] of [['position', 3], ['aColor', 4], ['aSize', 1]]) g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(max * s), s).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uMap: { value: dotTexture() }, uScale: { value: 500 } }, transparent: true, depthWrite: false, blending });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  emit(o) {
    if (this.items.length >= this.max) return;
    const p = this.free.pop() || {};
    Object.assign(p, { gravity: 0, drag: 0, grow: 0, alpha: 1, age: 0 }, o);
    this.items.push(p);
  }
  update(dt) {
    const { position, aColor, aSize } = this.geo.attributes;
    let n = 0;
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      p.age += dt;
      if (p.age >= p.life) { this.free.push(p); continue; }
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k; p.vy = p.vy * k - p.gravity * dt; p.vz *= k;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.05 && p.gravity) { p.y = 0.05; p.vy *= -0.3; }
      const f = 1 - p.age / p.life;
      position.setXYZ(n, p.x, p.y, p.z);
      aColor.setXYZW(n, p.r, p.g, p.b, p.alpha * f);
      aSize.setX(n, p.size + p.grow * p.age);
      this.items[n++] = p;
    }
    this.items.length = n;
    this.geo.setDrawRange(0, n);
    position.needsUpdate = aColor.needsUpdate = aSize.needsUpdate = n > 0;
  }
  clear() { this.items.length = 0; this.geo.setDrawRange(0, 0); }
}

const rnd = (a, b) => a + Math.random() * (b - a);

const FLAME = [[0.95, 0.24, 0.03], [1.15, 0.5, 0.06], [1.1, 0.62, 0.14], [0.1, 0.36, 1.2]];

export class Effects {
  constructor(scene) {
    this.smoke = new Pool(scene, 260, THREE.NormalBlending);
    this.fire = new Pool(scene, 900, THREE.AdditiveBlending);
    // lampu ledakan disiapkan di awal; menambah lampu saat main memicu kompilasi ulang shader
    // satu lampu dipakai bergantian: ledakan, atau nyala Banaspati saat tidak ada ledakan
    this.light = new THREE.PointLight(0xffa050, 0, 16, 1.6);
    scene.add(this.light);
    // gelombang kejut tipis di tanah saat hantu melebur; tiga cincin dipakai bergantian
    const geo = new THREE.RingGeometry(0.9, 1, 56).rotateX(-Math.PI / 2);
    this.waves = Array.from({ length: 3 }, () => {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.visible = false; m.userData.age = 1; scene.add(m);
      return m;
    });
    this.flash = 0;
    this.flashAt = new THREE.Vector3();
    this.shake = 0;
  }
  setScale(s) { this.smoke.mat.uniforms.uScale.value = this.fire.mat.uniforms.uScale.value = s; }

  burst(pool, n, p, color, o = {}) {
    const { speed = 2, up = 1, spread = 0.1, size = 0.2, life = 0.5 } = o;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, y = rnd(-0.4, 1), s = speed * rnd(0.35, 1);
      pool.emit({
        ...o, x: p.x + rnd(-spread, spread), y: p.y + rnd(-spread, spread), z: p.z + rnd(-spread, spread),
        vx: Math.cos(a) * s, vy: y * s + up, vz: Math.sin(a) * s,
        r: color[0], g: color[1], b: color[2], size: size * rnd(0.6, 1.3), life: life * rnd(0.6, 1.2),
      });
    }
  }
  splinter(p) { this.burst(this.smoke, 7, p, [0.5, 0.5, 0.22], { gravity: 7, size: 0.13, speed: 2.4 }); }
  splash(p) { this.burst(this.fire, 16, p, [0.12, 0.42, 0.62], { gravity: 8, size: 0.2, speed: 2.8, up: 1.6 }); }
  dust(p, n = 5) { this.burst(this.smoke, n, p, [0.16, 0.13, 0.1], { size: 0.4, grow: 0.9, speed: 0.9, up: 0.25, alpha: 0.4, life: 0.6 }); }
  sparkle(p) { this.burst(this.fire, 14, p, [1.6, 1.15, 0.4], { size: 0.16, speed: 2, up: 1, drag: 2, life: 0.6 }); }
  spirit(p) { this.burst(this.fire, 22, p, [0.16, 0.4, 0.34], { size: 0.5, speed: 0.8, up: 1.6, spread: 0.4, drag: 1, life: 1.1 }); }
  // cahaya lembut yang naik perlahan, untuk hantu yang ditenangkan
  bless(p) {
    this.burst(this.fire, 30, p, [0.9, 0.72, 0.26], { size: 0.22, speed: 0.35, up: 1.9, spread: 0.55, drag: 0.4, life: 1.7 });
    this.burst(this.fire, 12, p, [0.16, 0.42, 0.26], { size: 0.55, speed: 0.25, up: 1.3, spread: 0.4, drag: 0.4, life: 1.5 });
  }
  // cahaya memercik balik ke arah rumah saat doa tidak dipahami
  deflect(p) {
    for (let i = 0; i < 16; i++) {
      const a = rnd(-1.2, 1.2), s = rnd(2, 4.5);
      this.fire.emit({ x: p.x, y: p.y, z: p.z, vx: -Math.cos(a) * s, vy: rnd(0.5, 3), vz: Math.sin(a) * s, r: 0.95, g: 0.9, b: 0.7, size: rnd(0.1, 0.2), gravity: 6, life: rnd(0.35, 0.7) });
    }
  }
  // uap air tipis dan jejak gelap yang menyertai hantu tertentu
  mist(p) { this.burst(this.smoke, 1, p, [0.34, 0.48, 0.58], { size: 0.55, grow: 0.7, speed: 0.25, up: 0.35, spread: 0.4, alpha: 0.2, life: 1.5 }); }
  drip(p) { this.burst(this.fire, 1, p, [0.1, 0.24, 0.34], { size: 0.1, speed: 0.15, up: 0, gravity: 6, spread: 0.3, life: 0.6 }); }
  drop(p) { this.burst(this.fire, 2, p, [0.16, 0.24, 0.32], { size: 0.07, speed: 0.7, up: 1.1, gravity: 7, spread: 0.03, life: 0.3 }); }
  steam(p) { this.burst(this.smoke, 1, p, [0.42, 0.46, 0.5], { size: 0.4, grow: 0.9, speed: 0.3, up: 1, spread: 0.25, alpha: 0.2, life: 1.1 }); }
  ember(p) { this.burst(this.fire, 1, p, [1.3, 0.5, 0.1], { size: 0.13, speed: 0.5, up: 1.1, spread: 0.3, drag: 0.6, life: 0.7 }); }
  violet(p) { this.burst(this.smoke, 1, p, [0.12, 0.03, 0.14], { size: 0.7, grow: 0.7, speed: 0.4, up: 0.12, spread: 0.35, alpha: 0.4, life: 1.2 }); }
  fog(p) { this.burst(this.smoke, 26, p, [0.2, 0.3, 0.24], { size: 1.6, grow: 0.9, speed: 1.3, up: 0.1, spread: 1.1, drag: 1.1, alpha: 0.24, life: 3.6 }); }
  // Mode Penyerang
  summon(p, n = 14) { this.burst(this.fire, n, p, [0.75, 0.22, 1.3], { size: 0.24, speed: 1.5, up: 1.7, spread: 0.35, drag: 1.4, life: 0.8 }); }
  // asap kemenyan: k = sisa kekuatan 0..1, kepulan panen lebih tebal
  incense(p, k) { this.burst(this.smoke, 1, p, [0.42, 0.34, 0.52], { size: 0.35 + 0.35 * k, grow: 0.8, speed: 0.18, up: 0.9, spread: 0.12, drag: 0.2, alpha: 0.12 + 0.24 * k, life: 1.4 + 1.4 * k }); }
  nightMist(p) { this.burst(this.smoke, 1, p, [0.13, 0.08, 0.26], { size: 3, grow: 0.5, speed: 0.4, up: 0.06, spread: 0.6, alpha: 0.13, life: 6 }); }
  sealChip(p) { this.burst(this.fire, 26, p, [0.4, 1.5, 0.9], { size: 0.17, speed: 3.4, up: 1.6, spread: 0.5, gravity: 6, life: 0.8 }); }
  sealBreak(p) {
    this.burst(this.fire, 130, p, [1.5, 0.45, 2.6], { size: 0.42, speed: 7, up: 2.4, spread: 0.7, drag: 1.7, life: 1.5 });
    this.burst(this.fire, 120, p, [2.6, 1.7, 0.45], { size: 0.2, speed: 9, up: 4, spread: 0.7, gravity: 5, drag: 0.6, life: 1.8 });
    this.burst(this.smoke, 26, p, [0.14, 0.06, 0.24], { size: 1.3, grow: 1.6, speed: 2.4, up: 1, spread: 0.8, drag: 1.4, alpha: 0.4, life: 2 });
    this.shake = 1;
  }
  kingAura(p) {
    this.burst(this.fire, 2, p, [0.8, 0.25, 1.4], { size: 0.34, speed: 0.9, up: 0.9, spread: 0.6, drag: 0.8, life: 1.1 });
    this.burst(this.fire, 1, p, [1.6, 1.1, 0.35], { size: 0.14, speed: 1.6, up: 1.5, spread: 0.6, life: 1.2 });
  }
  calm(p) { this.burst(this.fire, 2, p, [0.95, 0.6, 0.22], { size: 0.34, speed: 0.3, up: 0.7, spread: 0.6, drag: 0.6, life: 1.6 }); }
  gloom(p) { this.burst(this.smoke, 1, p, [0.09, 0.012, 0.015], { size: 0.6, grow: 0.6, speed: 0.2, up: 0.5, spread: 0.3, alpha: 0.45, life: 0.9 }); }
  sealHit(p) { this.burst(this.fire, 12, p, [1.2, 0.6, 0.15], { size: 0.2, speed: 1.8, up: 1, spread: 0.2, drag: 2, life: 0.6 }); }
  // Api Doa: jejak lidah api, lalu semburan bara saat mengenai hantu. tint 0..2 = tingkat api
  flameTrail(p, tint, size) {
    const c = FLAME[tint];
    this.burst(this.fire, 2, p, c, { size: 0.3 * size, grow: -0.35, speed: 0.35, up: 0.55, spread: 0.07, life: 0.42 });
    if (Math.random() < 0.35) this.burst(this.fire, 1, p, tint === 2 ? FLAME[3] : c, { size: 0.09, speed: 0.9, up: 0.4, gravity: 2.5, spread: 0.1, life: 0.7 });
  }
  flameHit(p, tint) {
    this.burst(this.fire, 12, p, FLAME[tint], { size: 0.42, grow: -0.3, speed: 1.5, up: 1.3, spread: 0.18, drag: 2.5, life: 0.5 });
    this.burst(this.fire, 14, p, [1.7, 0.85, 0.2], { size: 0.09, speed: 3.2, up: 1.8, gravity: 7, spread: 0.12, life: 0.8 });
    if (tint === 2) this.burst(this.fire, 10, p, FLAME[3], { size: 0.26, speed: 2.2, up: 1.2, drag: 2, life: 0.6 });
  }
  // percikan emas halus di sepanjang Tali Cahaya
  ropeSpark(p) { this.burst(this.fire, 1, p, [1.3, 0.8, 0.22], { size: 0.1, speed: 0.4, up: 0.15, gravity: 1.2, spread: 0.05, life: 0.8 }); }
  // dua hantu melebur: ungu-hijau untuk hantu lokal, merah-emas untuk hantu Asia Tenggara
  merge(p, origin, tier) {
    const [a, b] = origin === 'SEA' ? [[1.5, 0.16, 0.08], [1.5, 0.9, 0.2]] : [[0.75, 0.2, 1.5], [0.2, 1.2, 0.5]], k = tier - 1;
    this.burst(this.fire, 22 + 10 * k, p, a, { size: 0.34, grow: -0.2, speed: 2.4 + k, up: 1.4, spread: 0.35, drag: 1.8, life: 0.9 });
    this.burst(this.fire, 16 + 8 * k, p, b, { size: 0.14, speed: 3 + k, up: 2.6, spread: 0.35, gravity: 4, life: 1.1 });
    const w = this.waves.reduce((x, y) => (y.userData.age > x.userData.age ? y : x));
    w.position.set(p.x, 0.09, p.z); w.material.color.setRGB(...a);
    w.userData.age = 0; w.userData.size = 1.5 + 0.8 * k; w.visible = true;
  }
  // pukulan Raja Hantu: cincin ungu dan tanah terlempar di area 3x3
  slam(p) {
    this.merge(p, 'ID', 3);
    this.burst(this.smoke, 26, p, [0.17, 0.13, 0.11], { size: 0.9, grow: 1.4, speed: 4.5, up: 1.4, drag: 2, spread: 1.2, alpha: 0.45, life: 1 });
    this.shake = 0.7;
  }
  halo(p, r) {
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      this.fire.emit({ x: p.x + c * r * 0.4, y: p.y + 0.15, z: p.z + s * r * 0.4, vx: c * 2.6, vy: 1.6 + (i % 3) * 0.7, vz: s * 2.6, r: 1.3, g: 1.0, b: 0.4, size: 0.24, drag: 1.6, life: 1.3 });
    }
  }
  fuse(p) { this.burst(this.fire, 1, p, [3, 1.5, 0.4], { size: 0.12, speed: 1.6, up: 0.8, gravity: 5, life: 0.3, spread: 0.02 }); }
  explode(p) {
    this.burst(this.fire, 90, p, [3.2, 1.2, 0.25], { size: 0.75, speed: 8, up: 2, drag: 2.6, life: 0.65, spread: 0.3 });
    this.burst(this.fire, 70, p, [4, 2.4, 0.8], { size: 0.15, speed: 11, up: 4, gravity: 9, life: 1, spread: 0.2 });
    this.burst(this.smoke, 34, p, [0.09, 0.08, 0.085], { size: 1.2, grow: 2.2, speed: 3, up: 1.8, drag: 1.6, alpha: 0.5, life: 1.7, spread: 0.8 });
    this.flashAt.set(p.x, p.y + 1.6, p.z);
    this.flash = 140;
    this.shake = 1;
  }
  update(dt) {
    this.smoke.update(dt); this.fire.update(dt);
    this.flash = this.flash < 4 ? 0 : this.flash * Math.exp(-7 * dt);
    this.shake = Math.max(0, this.shake - dt * 2.2);
    for (const w of this.waves) {
      if (!w.visible) continue;
      const k = w.userData.age = Math.min(1, w.userData.age + dt / 0.6);
      w.scale.setScalar(0.3 + w.userData.size * (1 - (1 - k) ** 3)); w.material.opacity = (1 - k) ** 1.5;
      w.visible = k < 1;
    }
  }
  clear() { this.smoke.clear(); this.fire.clear(); this.flash = 0; this.shake = 0; this.waves.forEach((w) => { w.visible = false; w.userData.age = 1; }); }
}
