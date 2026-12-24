import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pbr, dotTexture } from './textures.js';
import { ROWS, COLS, TILE, colToX, rowToZ } from './config.js';

// Kepemilikan resource: geometri, tekstur, dan material dasar dipakai bersama
// dan hidup selama halaman terbuka. Yang dibuat per entitas hanya klon material
// (untuk kedip saat kena hit, warna slow, dan retak); klon dibuang lewat
// group.userData.dispose().

const { PI, sin, cos, abs, random } = Math;
const geoCache = new Map();
const matCache = new Map();
const hitMat = new THREE.MeshBasicMaterial({ visible: false });

// ---------- Pembantu geometri ----------
const dummy = new THREE.Object3D();
dummy.rotation.order = 'YXZ'; // miringkan dulu, baru putar mengelilingi sumbu Y
function at(geo, p = [0, 0, 0], r = [0, 0, 0], s = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  dummy.position.set(...p);
  dummy.rotation.set(r[0], r[1], r[2]);
  Array.isArray(s) ? dummy.scale.set(...s) : dummy.scale.setScalar(s);
  dummy.updateMatrix();
  geo.dispose();
  return g.applyMatrix4(dummy.matrix);
}
// Gabungkan banyak bentuk menjadi satu geometri agar draw call tetap sedikit.
function bake(key, make) {
  if (!geoCache.has(key)) {
    const parts = make();
    geoCache.set(key, mergeGeometries(parts));
    geoCache.get(key).name = key;
    parts.forEach((g) => g.dispose());
  }
  return geoCache.get(key);
}
const sph = (r = 1, w = 20, h = 14) => new THREE.SphereGeometry(r, w, h);
const cyl = (a, b, h, seg = 12, open = false) => new THREE.CylinderGeometry(a, b, h, seg, 1, open);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const cone = (r, h, seg = 8) => new THREE.ConeGeometry(r, h, seg);
const tor = (r, t, seg = 24, arc = PI * 2) => new THREE.TorusGeometry(r, t, 8, seg, arc);
const lathe = (pts, seg = 28) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
const tube = (pts, r, seg = 16) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 6);

function reshape(geo, fn) {
  const p = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); fn(v); p.setXYZ(i, v.x, v.y, v.z); }
  geo.computeVertexNormals();
  return geo;
}
// Daun melengkung: pangkal di origin, memanjang ke +Y lalu merunduk ke +Z.
const leaf = (w, l, bend, sx = 4, sy = 10) => reshape(new THREE.PlaneGeometry(1, 1, sx, sy), (v) => {
  const t = v.y + 0.5, half = Math.pow(sin(PI * Math.min(1, t * 0.92 + 0.06)), 0.6);
  v.set(v.x * w * half, l * t * (1 - bend * t * 0.55), l * bend * t * t * 0.75 + Math.abs(v.x) * w * 0.25);
});

// ---------- Material ----------
const std = (tex, o = {}) => new THREE.MeshStandardMaterial({ ...(tex ? pbr(tex) : {}), bumpScale: 1.5, ...o });
const glow = (color, intensity, base = 0x000000) => {
  const m = new THREE.MeshStandardMaterial({ color: base, emissive: color, emissiveIntensity: intensity, roughness: 0.6 });
  m.userData.glow = true;
  return m;
};
// lapisan api tembus pandang di sekeliling inti
const flame = (color, intensity) => Object.assign(glow(color, intensity), { transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
const MATS = {
  grassA: () => std('grassA', { bumpScale: 3 }),
  grassB: () => std('grassB', { bumpScale: 3 }),
  soil: () => std('soil', { bumpScale: 3 }),
  stone: () => std('stone', { bumpScale: 2 }),
  wood: () => std('wood'),
  woodDark: () => std('wood', { color: 0x8a6a55 }),
  bamboo: () => std('bamboo'),
  bambooDry: () => std('bamboo', { color: 0xc9a672 }),
  cloth: () => std('cloth', { side: THREE.DoubleSide, bumpScale: 3, color: 0xf4f0e6 }),
  dress: () => std('cloth', { side: THREE.DoubleSide, bumpScale: 3, color: 0xf0f3f6 }),
  clay: () => std('clay', { bumpScale: 2, side: THREE.DoubleSide }),
  clayPlain: () => std('clay', { bumpScale: 1, color: 0xffd9bd }),
  onion: () => new THREE.MeshPhysicalMaterial({ ...pbr('onion'), bumpScale: 1, clearcoat: 0.7, clearcoatRoughness: 0.25 }),
  onionLayer: () => new THREE.MeshPhysicalMaterial({ ...pbr('onion'), bumpScale: 1, color: 0xffc6d6, clearcoat: 0.5, clearcoatRoughness: 0.3, side: THREE.DoubleSide }),
  fur: () => std('fur', { bumpScale: 5, color: 0xffe6d8, emissive: 0x0d0808 }),
  roof: () => std('roof', { bumpScale: 4, side: THREE.DoubleSide }),
  leaf: () => std('leaf', { side: THREE.DoubleSide }),
  leafDark: () => std('leaf', { side: THREE.DoubleSide, color: 0x6f8f78 }),
  bark: () => std('bark', { bumpScale: 4 }),
  rope: () => std('bamboo', { color: 0x7a5c3a, roughness: 1 }),
  skinTuyul: () => std(null, { color: 0xa9b896, roughness: 0.45 }),
  skinPale: () => std(null, { color: 0xc6cbc6, roughness: 0.6 }),
  skinDark: () => std(null, { color: 0x2d2926, roughness: 0.8 }),
  shorts: () => std('cloth', { color: 0x9a3b30 }),
  hair: () => std('fur', { color: 0x5b5560, roughness: 0.55, side: THREE.DoubleSide, bumpScale: 3 }),
  ink: () => std(null, { color: 0x0c0a0c, roughness: 0.35 }),
  eyeWhite: () => std(null, { color: 0xc9c5b8, roughness: 0.3 }),
  fang: () => std(null, { color: 0xb8ab8c, roughness: 0.4 }),
  paperRed: () => std(null, { color: 0xa81d1a, roughness: 0.7 }),
  gold: () => std(null, { color: 0xc8963c, roughness: 0.4, metalness: 0.5 }),
  waterStill: () => std(null, { color: 0x3f8fae, roughness: 0.08, metalness: 0.1 }),
  water: () => std(null, { color: 0x7fd4f2, roughness: 0.05, transparent: true, opacity: 0.62, emissive: 0x1d6f92, emissiveIntensity: 0.6, depthWrite: false }),
  // Kelopak sedikit di bawah ambang bloom saat diam, melewatinya saat berdenyut.
  petal: () => glow(0xfff3d0, 0.3, 0xd6d2c4),
  pistil: () => glow(0xffb52e, 1.4, 0x8a5a10),
  orbCore: () => glow(0xffe08a, 2.2, 0x332200),
  orbHalo: () => { const m = new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }); m.userData.glow = true; return m; },
  lamp: () => glow(0xffa040, 5, 0x331800),
  spark: () => glow(0xffb040, 7, 0x000000),
  eyeRed: () => glow(0xff2408, 7, 0x100000),
  eyeDim: () => glow(0xffd9a0, 0.7, 0x000000),
  linen: () => std('linen', { side: THREE.DoubleSide, bumpScale: 2, color: 0xc4c8bc }),
  linenGreen: () => std('linen', { side: THREE.DoubleSide, bumpScale: 2, color: 0x6fae86 }),
  skinUstad: () => std(null, { color: 0xa06a45, roughness: 0.6 }),
  beads: () => std(null, { color: 0x5a2f18, roughness: 0.3 }),
  auraRing: () => glow(0x35d890, 2, 0x04140c),
  auraDisc: () => { const m = glow(0x35d890, 0.5); m.transparent = true; m.opacity = 0.16; m.depthWrite = false; m.side = THREE.DoubleSide; return m; },
  skinWarm: () => std(null, { color: 0xb8957a, roughness: 0.55 }),
  skinAsh: () => std(null, { color: 0x8d8f9a, roughness: 0.6 }),
  viscera: () => std(null, { color: 0x7a2a2c, roughness: 0.35 }),
  wing: () => std('fur', { color: 0xa06a72, roughness: 0.7, side: THREE.DoubleSide, bumpScale: 2 }),
  silkDark: () => std('linen', { side: THREE.DoubleSide, color: 0x4a2450 }),
  silkGold: () => std('linen', { side: THREE.DoubleSide, color: 0xb98a3a, metalness: 0.25 }),
  glowGreen: () => glow(0x7dff7a, 1.5, 0x0c2a10),
  glowOrange: () => glow(0xff8a30, 2.4, 0x2a1004),
  glowRed: () => glow(0xff3a22, 3.6, 0x2a0604),
  saffron: () => std('linen', { side: THREE.DoubleSide, bumpScale: 2, color: 0xe8791a }),
  maroon: () => std('linen', { side: THREE.DoubleSide, bumpScale: 2, color: 0x8a3020 }),
  auraSaffron: () => glow(0xffa22e, 2.6, 0x1c0c02),
  mantra: () => glow(0xffa638, 4, 0x331a04),
  // Api Doa Ustad: inti panas dan lidah api per tingkat
  auraID2: () => glow(0x8f3dff, 1.8), auraID3: () => glow(0x8f3dff, 2.8),
  auraIDmark2: () => glow(0x3dff8a, 1.8), auraIDmark3: () => glow(0x3dff8a, 2.8),
  auraSEA2: () => glow(0xff2a1c, 1.8), auraSEA3: () => glow(0xff2a1c, 2.8),
  auraSEAmark2: () => glow(0xffb02a, 1.8), auraSEAmark3: () => glow(0xffb02a, 2.8),
  doaCore: () => glow(0xffc44a, 3.6, 0x332008),
  flame1: () => flame(0xff3404, 3),
  flame2: () => flame(0xff7a08, 3.2),
  flame3: () => flame(0xffa01c, 3.2),
  flameBlue: () => flame(0x1460ff, 3.2),
  // Tali Cahaya Biksu
  biksuRope: () => glow(0xffaa22, 3.2, 0x3a1e04),
  skinWet: () => std(null, { color: 0x7fa3b8, roughness: 0.12, metalness: 0.05 }),
  clothWet: () => std('cloth', { side: THREE.DoubleSide, bumpScale: 3, color: 0x6f93a8, roughness: 0.45 }),
  rags: () => std('cloth', { side: THREE.DoubleSide, bumpScale: 3, color: 0x5c2f30 }),
  furBlack: () => std('fur', { bumpScale: 5, color: 0x8a7f8c, emissive: 0x07050a }),
  eyeAmber: () => glow(0xffb21e, 5, 0x1a0c00),
  glowBlue: () => glow(0x7fd0ff, 1.6, 0x06141c),
  fireCore: () => glow(0xff5a0c, 3.2, 0x401000),
  fireTip: () => glow(0xff8a1c, 1.9, 0x401800),
  greenCloth: () => std('cloth', { side: THREE.DoubleSide, bumpScale: 4, color: 0x3fa56c }),
  skinIjo: () => std(null, { color: 0x2f5a35, roughness: 0.3, metalness: 0.08 }),
  shortsIjo: () => std('linen', { side: THREE.DoubleSide, color: 0x3fd433 }),
  eyeYellow: () => glow(0xffe04a, 1.5, 0x1a1400),
  robeDark: () => std('cloth', { side: THREE.DoubleSide, bumpScale: 4, color: 0x55405c }),
  clothMinang: () => std('linen', { side: THREE.DoubleSide, bumpScale: 3, color: 0x8c2436 }),
  auraGreen: () => new THREE.SpriteMaterial({ map: dotTexture(), color: 0x2fae62, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }),
  auraViolet: () => new THREE.SpriteMaterial({ map: dotTexture(), color: 0x9a2a8c, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }),
  sealGlass: () => { const m = glow(0x58e8a4, 0.32); m.transparent = true; m.opacity = 0.2; m.depthWrite = false; m.side = THREE.DoubleSide; return m; },
  sealBar: () => glow(0xe8b64a, 1.3, 0x4a3512),
  sealRune: () => glow(0x62ffb0, 2.6, 0x08301c),
  sealCrack: () => glow(0xc48bff, 4, 0x1a0830),
  shadowKing: () => std('fur', { bumpScale: 4, color: 0x5a4672, emissive: 0x0c0518 }),
  shadowRobe: () => std('cloth', { side: THREE.DoubleSide, bumpScale: 4, color: 0x4a3568, emissive: 0x08030f }),
  auraFire: () => new THREE.SpriteMaterial({ map: dotTexture(), color: 0xff6a18, transparent: true, opacity: 0.13, depthWrite: false, blending: THREE.AdditiveBlending }),
  auraRed: () => new THREE.SpriteMaterial({ map: dotTexture(), color: 0xff2a1a, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }),
  crack: () => std(null, { color: 0x1c0610, roughness: 1 }),
};
export function mat(name) {
  if (!matCache.has(name)) matCache.set(name, MATS[name]());
  return matCache.get(name);
}

function mesh(geo, material, parent, { shadow = true, p, r } = {}) {
  const m = new THREE.Mesh(geo, typeof material === 'string' ? mat(material) : material);
  m.castShadow = shadow;
  m.receiveShadow = shadow;
  if (p) m.position.set(...p);
  if (r) m.rotation.set(...r);
  parent.add(m);
  return m;
}
function pivot(parent, p = [0, 0, 0]) {
  const g = new THREE.Group();
  g.position.set(...p);
  parent.add(g);
  return g;
}

// Klon material untuk satu entitas, catat referensi animasi dan fungsi dispose.
function finalize(group, parts = {}) {
  const clones = new Map(), gaze = new Set(); // gaze = material mata, diperkuat pada tingkat 3
  group.traverse((o) => {
    if (!o.isMesh || o.userData.shared) return;
    if (!clones.has(o.material)) clones.set(o.material, o.material.clone());
    o.material = clones.get(o.material);
    if (/Eyes?$/.test(o.geometry.name)) gaze.add(o.material);
  });
  const all = [...clones.values()];
  const tintable = all.filter((m) => !m.userData.glow);
  tintable.forEach((m) => { m.userData.base = m.color.clone(); m.userData.baseEmissive = m.emissive.clone(); });
  group.userData = { parts, tintable, gaze: [...gaze], dispose: () => all.forEach((m) => m.dispose()) };
  return group;
}

// ---------- Unit pertahanan (menghadap +X) ----------
function flowerGeo(petals, r) {
  const list = [];
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * PI * 2;
    list.push(at(sph(1, 10, 8), [cos(a) * r * 0.62, 0.02, sin(a) * r * 0.62], [0, -a, 0.35], [r * 0.52, r * 0.1, r * 0.3]));
    const b = a + PI / petals;
    list.push(at(sph(1, 10, 8), [cos(b) * r * 0.36, r * 0.2, sin(b) * r * 0.36], [0, -b, 0.8], [r * 0.38, r * 0.09, r * 0.24]));
  }
  return list;
}

function makeMelati() {
  const g = new THREE.Group();
  mesh(bake('pot', () => [
    at(lathe([[0, 0], [0.4, 0], [0.44, 0.06], [0.56, 0.48], [0.66, 0.5], [0.66, 0.62], [0.55, 0.62], [0.52, 0.52], [0, 0.52]])),
  ]), 'clay', g);
  mesh(bake('potSoil', () => [at(cyl(0.53, 0.53, 0.04, 20), [0, 0.54, 0])]), 'soil', g);
  const plant = pivot(g, [0, 0.54, 0]);
  const heads = [[0.1, 0.92, 0.22, 0.4], [-0.32, 0.62, 0.2, 0.31], [0.34, 0.58, -0.22, 0.32], [-0.08, 0.72, -0.34, 0.28]];
  mesh(bake('melatiGreen', () => {
    const l = heads.map(([x, y, z]) => at(tube([[0, 0, 0], [x * 0.4, y * 0.55, z * 0.4], [x, y, z]], 0.028)));
    for (let i = 0; i < 11; i++) {
      const a = i * 2.4, h = 0.05 + (i % 4) * 0.13;
      l.push(at(leaf(0.24, 0.52, 0.8), [0, h, 0], [0.5 + (i % 3) * 0.25, a, 0]));
    }
    return l;
  }), 'leaf', plant);
  const blooms = heads.map(([x, y, z, r], i) => {
    const b = pivot(plant, [x, y, z]);
    b.rotation.set(0.45, i, -0.15);
    mesh(bake(`flower${i}`, () => flowerGeo(6, r)), 'petal', b);
    mesh(bake(`pistil${i}`, () => [at(sph(r * 0.17, 10, 8), [0, r * 0.22, 0])]), 'pistil', b, { shadow: false });
    return b;
  });
  finalize(g, { plant, blooms });
  g.userData.parts.petal = blooms[0].children[0].material;
  return g;
}

// Satu batang bambu berujung runcing sepanjang sumbu Y.
function cane(h, r, p, rot) {
  const tip = reshape(cyl(r * 0.96, r, h, 12), (v) => { if (v.y > 0) v.y += (v.x / r) * r * 2.6; });
  const list = [at(tip, [0, h / 2, 0])];
  for (let y = 0.32; y < h - 0.2; y += 0.42) list.push(at(tor(r * 1.02, r * 0.16, 14), [0, y, 0], [PI / 2, 0, 0]));
  dummy.position.set(...p); dummy.rotation.set(...rot); dummy.scale.setScalar(1); dummy.updateMatrix();
  const m = dummy.matrix.clone();
  return list.map((x) => x.applyMatrix4(m));
}

function makeBambu() {
  const g = new THREE.Group();
  mesh(bake('bambuBase', () => {
    const l = [];
    for (let i = 0; i < 9; i++) { const a = (i / 9) * PI * 2; l.push(at(new THREE.DodecahedronGeometry(0.17), [cos(a) * 0.55, 0.06, sin(a) * 0.55], [i, i * 2, 0], [1, 0.7, 1])); }
    return l;
  }), 'stone', g);
  const canes = pivot(g);
  mesh(bake('bambuCanes', () => [
    ...cane(1.9, 0.13, [-0.2, 0, 0], [0, 0, 0.08]),
    ...cane(1.6, 0.12, [-0.12, 0, -0.32], [-0.14, 0.5, 0.04]),
    ...cane(1.55, 0.12, [-0.12, 0, 0.32], [0.14, -0.5, 0.04]),
    ...cane(1.15, 0.1, [-0.45, 0, 0.18], [0.1, 1, 0.28]),
    ...cane(1.2, 0.1, [-0.45, 0, -0.18], [-0.1, 2, 0.28]),
  ]), 'bamboo', canes);
  mesh(bake('bambuLeaf', () => [0, 1, 2, 3, 4, 5].map((i) => at(leaf(0.13, 0.55, 0.9), [-0.2 + sin(i) * 0.1, 0.75 + i * 0.14, cos(i * 2) * 0.14], [0.9, i * 1.9, 0]))), 'leaf', canes);
  // laras horizontal yang tersentak saat menembak
  const barrel = pivot(g, [0.05, 0.82, 0]);
  mesh(bake('bambuBarrel', () => [...cane(1.05, 0.17, [-0.35, 0, 0], [0, 0, -PI / 2])]), 'bamboo', barrel);
  mesh(bake('bambuTie', () => [at(tor(0.19, 0.035), [-0.12, 0, 0], [0, PI / 2, 0]), at(tor(0.19, 0.035), [-0.04, 0, 0], [0, PI / 2, 0])]), 'rope', barrel);
  return finalize(g, { canes, barrel });
}

const eyesAt = (x, y, z, r) => [at(sph(r, 12, 10), [x, y, z], [0, 0, 0], [0.6, 1, 0.9]), at(sph(r, 12, 10), [x, y, -z], [0, 0, 0], [0.6, 1, 0.9])];

function makeBawang() {
  const g = new THREE.Group(), body = pivot(g);
  const bulb = [[0, 0.02], [0.34, 0.03], [0.66, 0.2], [0.8, 0.5], [0.74, 0.86], [0.5, 1.16], [0.24, 1.36], [0.13, 1.56], [0.09, 1.72], [0, 1.74]];
  mesh(bake('bulb', () => [at(lathe(new THREE.SplineCurve(bulb.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(34).map((v) => [Math.max(0, v.x), v.y]), 36))]), 'onion', body);
  // lapisan luar yang terkelupas
  const shell = mesh(bake('bulbShell', () => [0.4, 2.6, 4.6].map((s) => at(new THREE.SphereGeometry(0.83, 16, 14, s, 1.25, 0.75, 1.75), [0, 0.57, 0], [0, 0, 0], [1.01, 0.92, 1.01]))), 'onionLayer', body);
  mesh(bake('bulbSprout', () => [0, 1, 2].map((i) => at(leaf(0.16, 0.6, 0.5), [0, 1.62, 0], [0.25, i * 2.1, 0]))), 'leaf', body);
  const face = pivot(body);
  face.rotation.y = -0.55;
  mesh(bake('bulbEyes', () => eyesAt(0.77, 0.74, 0.21, 0.13)), 'eyeWhite', face);
  mesh(bake('bulbPupil', () => [...eyesAt(0.85, 0.72, 0.2, 0.06), at(box(0.05, 0.06, 0.25), [0.8, 0.92, 0.22], [0.35, 0, 0]), at(box(0.05, 0.06, 0.25), [0.8, 0.92, -0.22], [-0.35, 0, 0])]), 'ink', face);
  const cracks = mesh(bake('bulbCrack', () => [0.2, 1.5, 2.9, 4.4, 5.4].map((a) => {
    const pts = [];
    for (let i = 0; i < 6; i++) { const y = 0.25 + i * 0.17, r = 0.86 * Math.sqrt(Math.max(0.05, 1 - ((y - 0.55) / 0.82) ** 2)); const b = a + (i % 2 ? 0.12 : -0.1); pts.push([cos(b) * r, y, sin(b) * r]); }
    return at(tube(pts, 0.026, 20));
  })), 'crack', body);
  cracks.visible = false;
  return finalize(g, { body, shell, cracks });
}

function makeKendi() {
  const g = new THREE.Group(), body = pivot(g);
  mesh(bake('kendi', () => [
    at(lathe([[0, 0], [0.36, 0], [0.38, 0.08], [0.3, 0.13], [0.55, 0.32], [0.68, 0.6], [0.6, 0.88], [0.32, 1.06], [0.19, 1.2], [0.17, 1.42], [0.29, 1.56], [0.3, 1.62], [0.2, 1.6], [0.12, 1.44], [0, 1.42]], 32)),
    at(lathe([[0.2, 0], [0.13, 0.25], [0.1, 0.45], [0.15, 0.56], [0.09, 0.55], [0.06, 0.4]], 16), [0.48, 0.72, 0], [0, 0, -1.05]),
    at(tube([[-0.2, 1.36, 0], [-0.55, 1.32, 0], [-0.72, 1.0, 0], [-0.6, 0.72, 0]], 0.055)),
  ]), 'clay', body);
  mesh(bake('kendiBand', () => [at(tor(0.665, 0.03, 32), [0, 0.7, 0], [PI / 2, 0, 0]), at(tor(0.2, 0.03), [0, 1.2, 0], [PI / 2, 0, 0])]), 'clayPlain', body);
  mesh(bake('kendiWater', () => [at(cyl(0.15, 0.15, 0.02, 16), [0, 1.55, 0]), at(sph(0.1, 12, 10), [0.95, 1.0, 0])]), 'waterStill', body, { shadow: false });
  return finalize(g, { body });
}

function makePetasan() {
  const g = new THREE.Group(), body = pivot(g);
  const spots = [[0, 0], ...[0, 1, 2, 3, 4, 5].map((i) => [cos((i * PI) / 3) * 0.33, sin((i * PI) / 3) * 0.33])];
  mesh(bake('petasan', () => spots.map(([x, z], i) => at(cyl(0.165, 0.165, 1.05 + (i % 2) * 0.1, 14), [x, 0.56, z]))), 'paperRed', body);
  mesh(bake('petasanGold', () => [
    ...spots.flatMap(([x, z], i) => [at(cyl(0.172, 0.172, 0.08, 14), [x, 0.16, z]), at(cyl(0.12, 0.12, 0.03, 12), [x, 1.1 + (i % 2) * 0.05, z])]),
  ]), 'gold', body);
  mesh(bake('petasanRope', () => [at(tor(0.5, 0.045), [0, 0.5, 0], [PI / 2, 0, 0]), at(tor(0.5, 0.045), [0, 0.6, 0], [PI / 2, 0, 0]), at(tube([[0, 1.1, 0], [0.05, 1.3, 0], [0.2, 1.42, 0.05], [0.34, 1.6, 0.08]], 0.03))]), 'rope', body);
  const spark = mesh(bake('spark', () => [at(new THREE.IcosahedronGeometry(0.1, 1))]), 'spark', body, { shadow: false, p: [0.34, 1.62, 0.08] });
  return finalize(g, { body, spark });
}

// ---------- Ustad penjaga (model menghadap +Z, diputar ke arah halaman) ----------
export function createUstadModel() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = PI / 2 - 0.75;
  // gamis putih dengan rompi hijau lembut
  mesh(bake('ustadRobe', () => [at(reshape(lathe([[0, 0.04], [0.4, 0.04], [0.42, 0.1], [0.36, 0.5], [0.31, 0.95], [0.33, 1.3], [0.27, 1.5], [0.13, 1.6], [0, 1.6]], 36), (v) => {
    const a = Math.atan2(v.z, v.x), low = Math.max(0, 1 - v.y / 1.1), k = 1 + low * 0.08 * sin(a * 9);
    v.x *= k; v.z *= k * 0.86;
  }))]), 'linen', body);
  mesh(bake('ustadVest', () => [
    at(new THREE.CylinderGeometry(0.31, 0.36, 0.85, 28, 1, true, 0.32, PI * 2 - 0.64), [0, 1.08, 0], [0, 0, 0], [1.08, 1, 0.94]),
    at(tor(0.17, 0.045, 20), [0, 1.57, 0.01], [PI / 2, 0, 0]),
  ]), 'linenGreen', body);
  mesh(bake('ustadShoe', () => [-0.14, 0.14].map((x) => at(sph(1, 10, 8), [x, 0.05, 0.3], [0, 0, 0], [0.09, 0.06, 0.17]))), 'beads', body);

  const head = pivot(body, [0, 1.62, 0]);
  mesh(bake('ustadHead', () => [
    at(sph(0.235, 20, 16), [0, 0.2, 0], [0, 0, 0], [0.92, 1.08, 0.95]), at(sph(0.045, 8, 6), [0, 0.18, 0.225]),
    at(sph(0.05, 8, 6), [-0.215, 0.19, 0]), at(sph(0.05, 8, 6), [0.215, 0.19, 0]),
  ]), 'skinUstad', head);
  mesh(bake('ustadInk', () => [
    at(sph(0.17, 14, 10), [0, 0.04, 0.09], [0.2, 0, 0], [1, 0.85, 0.8]), // janggut
    ...[-0.08, 0.08].flatMap((x) => [at(sph(0.026, 8, 6), [x, 0.235, 0.21]), at(box(0.09, 0.02, 0.03), [x, 0.295, 0.21], [0, 0, x > 0 ? -0.12 : 0.12])]),
  ]), 'ink', head);
  mesh(bake('ustadTurban', () => [
    at(sph(0.25, 20, 10), [0, 0.38, -0.01], [0, 0, 0], [1, 0.78, 1]),
    ...[0, 1, 2, 3].map((i) => at(tor(0.225 - i * 0.022, 0.06, 28), [0, 0.345 + i * 0.055, -0.01], [PI / 2 + (i % 2 ? 0.16 : -0.16), 0, 0])),
    at(box(0.13, 0.5, 0.035), [0.06, 0.12, -0.25], [0.12, 0, 0]), // ujung sorban
  ]), 'linen', head);

  const arm = (s) => {
    const j = pivot(body, [s * 0.31, 1.46, 0]);
    mesh(bake('ustadSleeve', () => [at(cyl(0.085, 0.14, 0.56, 14, true), [0, -0.27, 0]), at(sph(0.095, 12, 8))]), 'linen', j);
    mesh(bake('ustadHand', () => [at(sph(0.075, 10, 8), [0, -0.6, 0], [0, 0, 0], [0.8, 1.25, 0.55]), at(cyl(0.05, 0.055, 0.14, 8), [0, -0.5, 0])]), 'skinUstad', j);
    return j;
  };
  const armL = arm(-1), armR = arm(1);
  const tasbih = pivot(armL, [0, -0.62, 0.03]);
  mesh(bake('ustadTasbih', () => {
    const l = [];
    for (let i = 0; i < 18; i++) { const a = (i / 18) * PI * 2; l.push(at(sph(0.026, 8, 6), [cos(a) * 0.09, -0.15 + sin(a) * 0.17, 0])); }
    l.push(at(cyl(0.012, 0.035, 0.12, 6), [0, -0.38, 0]));
    return l;
  }), 'beads', tasbih);

  // cincin doa berjari-jari 1; engine mengatur skala dan emissiveIntensity per level
  const aura = pivot(g, [0, 0.09, 0]);
  const ring = mesh(bake('auraRing', () => {
    const l = [at(tor(1, 0.022, 64), [0, 0, 0], [PI / 2, 0, 0]), at(tor(0.8, 0.012, 56), [0, 0, 0], [PI / 2, 0, 0])];
    for (let i = 0; i < 16; i++) { const a = (i / 16) * PI * 2; l.push(at(new THREE.OctahedronGeometry(0.045), [cos(a) * 0.9, 0, sin(a) * 0.9], [0, -a, 0], [1.3, 0.4, 0.7])); }
    return l;
  }), 'auraRing', aura, { shadow: false });
  const disc = mesh(bake('auraDisc', () => [at(new THREE.CircleGeometry(1, 48), [0, -0.01, 0], [-PI / 2, 0, 0])]), 'auraDisc', aura, { shadow: false });
  return finalize(g, { body, head, armL, armR, tasbih, aura, ring, disc });
}

// ---------- Biksu penjaga ----------
export function createBiksuModel() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = PI / 2 - 0.75;
  // jubah kasaya: badan jingga dengan lipatan dan selempang yang menyilang
  mesh(bake('biksuRobe', () => [at(reshape(lathe([[0, 0.04], [0.37, 0.04], [0.39, 0.1], [0.36, 0.5], [0.34, 0.95], [0.36, 1.28], [0.28, 1.48], [0.12, 1.57], [0, 1.57]], 40), (v) => {
    const a = Math.atan2(v.z, v.x), k = 1 + 0.05 * sin(a * 8 + v.y * 5) * (1.7 - v.y) * 0.7;
    v.x *= k; v.z *= k * 0.88;
  }))]), 'saffron', body);
  mesh(bake('biksuSash', () => [
    at(cyl(0.385, 0.385, 0.24, 40, true), [0, 1.17, 0], [0, 0, 0.62], [1.13, 1, 0.92]),
    at(box(0.2, 0.75, 0.05), [-0.24, 0.82, 0.27], [-0.06, -0.55, 0.06]),
  ]), 'maroon', body);
  mesh(bake('biksuFeet', () => [-0.13, 0.13].map((x) => at(sph(1, 10, 8), [x, 0.05, 0.28], [0, 0, 0], [0.085, 0.055, 0.16]))), 'skinUstad', body);

  const head = pivot(body, [0, 1.6, 0]);
  mesh(bake('biksuHead', () => [
    at(sph(0.245, 24, 18), [0, 0.22, 0], [0, 0, 0], [0.94, 1.08, 0.97]), at(sph(0.042, 8, 6), [0, 0.18, 0.235]),
    ...[-1, 1].map((k) => at(sph(0.055, 8, 8), [k * 0.23, 0.16, 0], [0, 0, 0], [0.6, 1.5, 0.8])), at(cyl(0.1, 0.12, 0.14, 12), [0, -0.02, 0]),
  ]), 'skinUstad', head);
  // mata terpejam dan senyum tenang
  mesh(bake('biksuInk', () => [
    ...[-0.085, 0.085].flatMap((x) => [at(tor(0.036, 0.009, 10, PI), [x, 0.235, 0.222], [0, 0, PI]), at(box(0.085, 0.015, 0.02), [x, 0.315, 0.218], [0, 0, x > 0 ? -0.12 : 0.12])]),
    at(tor(0.055, 0.009, 12, PI), [0, 0.105, 0.222], [0.15, 0, PI]),
  ]), 'ink', head);
  mesh(bake('biksuBeads', () => [...Array(22)].map((_, i) => {
    const a = (i / 22) * PI * 2, front = (1 + sin(a)) / 2;
    return at(sph(0.05, 10, 8), [cos(a) * 0.25, 1.56 - front * front * 0.24, sin(a) * 0.25 + front * 0.13]);
  })), 'beads', body);

  const arm = (s) => {
    const j = pivot(body, [s * 0.31, 1.42, 0]);
    mesh(bake('biksuSleeve', () => [at(cyl(0.09, 0.16, 0.5, 14, true), [0, -0.24, 0]), at(sph(0.1, 12, 8))]), 'saffron', j);
    mesh(bake('biksuHand', () => [at(cyl(0.048, 0.052, 0.2, 8), [0, -0.5, 0]), at(sph(0.072, 10, 8), [0, -0.62, 0], [0, 0, 0], [0.7, 1.35, 0.55])]), 'skinUstad', j);
    return j;
  };
  const armL = arm(-1), armR = arm(1);
  const staff = pivot(armR, [0, -0.6, 0.03]);
  mesh(bake('biksuStaff', () => [at(cyl(0.026, 0.032, 1.25, 8), [0, 0.12, 0])]), 'woodDark', staff);
  mesh(bake('biksuStaffTop', () => [at(tor(0.11, 0.02, 20), [0, 0.84, 0]), at(sph(0.045, 10, 8), [0, 0.98, 0]), at(tor(0.04, 0.01, 10), [-0.1, 0.78, 0]), at(tor(0.04, 0.01, 10), [0.1, 0.78, 0])]), 'gold', staff);

  const aura = pivot(g, [0, 0.09, 0]);
  const ring = mesh(bake('biksuAura', () => {
    // roda delapan jari-jari
    const l = [at(tor(1, 0.024, 64), [0, 0, 0], [PI / 2, 0, 0]), at(tor(0.55, 0.012, 48), [0, 0, 0], [PI / 2, 0, 0])];
    for (let i = 0; i < 8; i++) { const a = (i * PI) / 4; l.push(at(box(0.42, 0.012, 0.022), [cos(a) * 0.77, 0, sin(a) * 0.77], [0, -a, 0])); }
    return l;
  }), 'auraSaffron', aura, { shadow: false });
  // bidang sentuh besar supaya mudah ditarik di layar kecil
  const hit = new THREE.Mesh(bake('biksuHit', () => [at(cyl(0.85, 0.85, 2.6, 10), [0, 1.2, 0])]), hitMat);
  hit.userData.shared = true;
  g.add(hit);
  return finalize(g, { body, head, armL, armR, staff, aura, ring, hit });
}

// Garis cahaya tarik (panjang 1 sepanjang +Z) dan cincin penanda di kaki target.
// Tali Cahaya Biksu: satu TubeGeometry yang titiknya ditulis ulang di tempat, jadi tidak ada
// geometri baru selama bermain. Penampang dua lobus yang berputar membuatnya tampak terpuntir.
const ROPE = { knots: 7, seg: 72, sides: 8 };
// alur pilinan diagonal untuk emissiveMap; bisa diulang ke dua arah
function strandTexture() {
  const n = 32, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = Math.pow(abs(sin(((x + y * 2) / n) * PI)), 1.4);
    data.set([30 + 225 * k, 12 + 243 * k * k, 255 * k ** 3, 255], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
export function createRope() {
  const { knots, seg, sides } = ROPE, pts = Array.from({ length: knots }, (_, i) => new THREE.Vector3(i, 0, 0));
  const curve = new THREE.CatmullRomCurve3(pts), geo = new THREE.TubeGeometry(curve, seg, 0.05, sides);
  geo.attributes.position.setUsage(THREE.DynamicDrawUsage); geo.attributes.normal.setUsage(THREE.DynamicDrawUsage);
  const rope = new THREE.Mesh(geo, mat('biksuRope').clone()), strands = strandTexture();
  rope.material.emissiveMap = strands;
  rope.frustumCulled = false; rope.visible = false;
  const p = new THREE.Vector3(), q = new THREE.Vector3(), tan = new THREE.Vector3(), nor = new THREE.Vector3(), bin = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3();
  const around = Array.from({ length: sides + 1 }, (_, j) => { const a = (j / sides) * PI * 2; return [a, cos(a), sin(a)]; });
  // radius tebal tali, wave simpangan, sag lendutan, dash 0..1 = putus-putus
  rope.userData.shape = (from, to, time, { radius, wave, sag = 0, dash = false, speed = 9 }) => {
    dir.subVectors(to, from);
    side.set(-dir.z, 0, dir.x).normalize();
    for (let i = 0; i < knots; i++) {
      const s = i / (knots - 1), swell = sin(PI * s);
      pts[i].copy(from).addScaledVector(dir, s).addScaledVector(side, swell * wave * sin(s * 11 - time * speed));
      pts[i].y += swell * (wave * 0.8 * sin(s * 8 - time * speed * 1.3 + 1) - sag);
    }
    const { position, normal } = geo.attributes, P = position.array, N = normal.array, length = dir.length();
    strands.repeat.x = length * 1.5; strands.offset.x = -time * 0.9; // pilinan mengalir ke arah hantu
    curve.getPoint(0, p);
    for (let i = 0, n = 0; i <= seg; i++) {
      const s = i / seg;
      if (i < seg) { curve.getPoint((i + 1) / seg, q); tan.subVectors(q, p).normalize(); }
      nor.set(-tan.z, 0, tan.x).normalize(); bin.crossVectors(tan, nor);
      const gap = dash ? Math.max(0.02, Math.min(1, 1.6 * sin(s * length * 5 - time * 9) + 0.6)) : 1;
      const twist = (s * length * 1.5 - time * 0.9) * PI * 2;
      for (let j = 0; j <= sides; j++, n++) {
        const [a, c, d] = around[j], r = radius * gap * (1 + 0.2 * cos(2 * a + twist));
        const x = nor.x * c + bin.x * d, y = nor.y * c + bin.y * d, z = nor.z * c + bin.z * d;
        const k = n * 3;
        N[k] = x; N[k + 1] = y; N[k + 2] = z;
        P[k] = p.x + x * r; P[k + 1] = p.y + y * r; P[k + 2] = p.z + z * r;
      }
      p.copy(q);
    }
    position.needsUpdate = normal.needsUpdate = true;
  };
  rope.userData.point = (s, out) => curve.getPoint(s, out);
  return rope;
}
// Simpul cahaya yang melilit tubuh hantu: tiga lilitan tipis berjari-jari 1.
export function createKnot() {
  const g = new THREE.Group(), m = mat('biksuRope').clone();
  g.userData.loops = [-0.2, 0, 0.2].map((y, i) => {
    const l = mesh(bake('ropeLoop', () => [at(new THREE.TorusGeometry(1, 0.055, 8, 40), [0, 0, 0], [PI / 2, 0, 0]), at(sph(0.12, 10, 8), [1, 0, 0])]), m, g, { shadow: false });
    l.position.y = y; l.rotation.set((i - 1) * 0.22, 0, 0.16 - i * 0.14);
    return l;
  });
  g.userData.material = m;
  g.visible = false;
  return g;
}
export function createTargetRing() {
  return mesh(bake('targetRing', () => {
    const l = [at(tor(0.82, 0.035, 48), [0, 0, 0], [PI / 2, 0, 0])];
    for (let i = 0; i < 4; i++) { const a = (i * PI) / 2; l.push(at(cone(0.11, 0.26, 4), [cos(a) * 1.02, 0, sin(a) * 1.02], [PI / 2, -a - PI / 2, 0], [1, 1, 0.3])); }
    return l;
  }), mat('mantra').clone(), new THREE.Group(), { shadow: false });
}

// Cincin di kaki hantu yang sudah berevolusi. Geometri dan materialnya dipakai bersama,
// jadi tidak ada yang perlu dibuang saat hantunya hilang.
export function createTierAura(tier, origin) {
  const g = new THREE.Group(), big = tier > 2, flat = [PI / 2, 0, 0];
  const arcs = (r, tube, n) => Array.from({ length: n }, (_, i) => at(new THREE.TorusGeometry(r, tube, 6, 20, ((PI * 2) / n) * 0.78), [0, 0, 0], [PI / 2, 0, (i / n) * PI * 2]));
  mesh(bake(`auraRing${tier}`, () => (big ? [...arcs(0.74, 0.05, 3), at(tor(0.6, 0.018, 40), [0, 0, 0], flat)] : arcs(0.7, 0.026, 3))), `aura${origin}${tier}`, g, { shadow: false });
  g.userData.marks = mesh(bake(`auraMark${tier}`, () => Array.from({ length: big ? 6 : 3 }, (_, i) => { const a = (i / (big ? 6 : 3)) * PI * 2, r = big ? 0.9 : 0.82; return at(cone(big ? 0.07 : 0.05, big ? 0.24 : 0.15, 4), [cos(a) * r, 0, sin(a) * r], [PI / 2, -a - PI / 2, 0], [1, 1, 0.4]); })), `aura${origin}mark${tier}`, g, { shadow: false });
  return g;
}

// ---------- Segel Raja Hantu ----------
// Prisma cahaya di atas umpak batu. parts.cage disembunyikan saat segel pecah,
// sedangkan parts.king tetap ada untuk adegan bangkit.
export function createGhostKingSealModel() {
  const g = new THREE.Group();
  mesh(bake('sealPlinth', () => [at(cyl(1.12, 1.25, 0.34, 6), [0, 0.12, 0]), at(cyl(0.98, 1.06, 0.2, 6), [0, 0.38, 0])]), 'stone', g);

  const cage = pivot(g), hex = (i, r) => { const a = (i * PI) / 3 + PI / 6; return [cos(a) * r, sin(a) * r]; };
  const glass = mesh(bake('sealGlass', () => [at(cyl(0.86, 0.86, 2.2, 6, true), [0, 1.6, 0]), at(cone(0.86, 0.55, 6), [0, 2.97, 0])]), 'sealGlass', cage, { shadow: false });
  mesh(bake('sealBars', () => [0, 1, 2, 3, 4, 5].flatMap((i) => {
    const [x, z] = hex(i, 0.87), a = -(i * PI) / 3;
    return [at(cyl(0.028, 0.028, 2.2, 6), [x, 1.6, z]), ...[0.52, 2.7].map((y) => at(box(0.87, 0.05, 0.05), [sin(-a) * 0.75, y, cos(a) * 0.75], [0, -a, 0]))];
  })), 'sealBar', cage, { shadow: false });
  // rune: lambang patah-patah pada dua cincin yang berputar berlawanan
  const runeGeo = (n, r) => [at(tor(r, 0.014, 56), [0, 0, 0], [PI / 2, 0, 0]), ...[...Array(n)].flatMap((_, i) => {
    const a = (i / n) * PI * 2, p = [cos(a) * r, 0, sin(a) * r], ry = PI / 2 - a;
    return [at(box(0.035, 0.26, 0.03), p, [0, ry, 0]), at(box(0.15, 0.035, 0.03), [p[0], i % 2 ? 0.08 : -0.05, p[2]], [0, ry, i % 3 ? 0.6 : -0.5]), at(box(0.1, 0.035, 0.03), [p[0], i % 3 ? -0.11 : 0.12, p[2]], [0, ry, 0])];
  })];
  const runeA = pivot(cage, [0, 2.15, 0]), runeB = pivot(cage, [0, 0.95, 0]);
  const rune = mesh(bake('sealRuneA', () => runeGeo(9, 1.08)), 'sealRune', runeA, { shadow: false });
  mesh(bake('sealRuneB', () => runeGeo(11, 1.2)), 'sealRune', runeB, { shadow: false });
  runeA.rotation.x = 0.1; runeB.rotation.x = -0.08;
  // retakan muncul saat segel tinggal dua pertiga dan sepertiga
  const crack = (key, seeds) => {
    const m = mesh(bake(key, () => seeds.flatMap(([a, y]) => [0, 1, 2, 3].map((i) => {
      const b = a + (i % 2 ? 0.07 : -0.05), r = 0.84;
      return at(box(0.03, 0.3, 0.02), [cos(b) * r, y + i * 0.24, sin(b) * r], [0, PI / 2 - b, i % 2 ? 0.6 : -0.6]);
    }))), 'sealCrack', cage, { shadow: false });
    m.visible = false;
    return m;
  };
  const crackA = crack('sealCrackA', [[0.4, 1.1], [1.9, 0.9]]), crackB = crack('sealCrackB', [[1.1, 1.3], [0, 1.6], [2.6, 1.2]]);

  // Raja Hantu: Genderuwo Agung berjubah bayangan, bertanduk dan bermahkota
  const king = pivot(g, [0, 0.62, 0]);
  mesh(bake('kingRobe', () => [at(reshape(lathe([[0.1, 1.42], [0.36, 1.3], [0.33, 0.95], [0.36, 0.5], [0.5, 0.02]], 40), (v) => {
    const a = Math.atan2(v.z, v.x), k = 1 + Math.max(0, 1 - v.y) * 0.13 * sin(a * 8);
    v.x *= k; v.z *= k * 0.85;
    if (v.y < 0.2) v.y += 0.1 * sin(a * 13);
  }))]), 'shadowRobe', king);
  mesh(bake('kingBody', () => [
    at(sph(1, 18, 12), [0, 1.24, 0], [0, 0, 0], [0.44, 0.25, 0.29]), at(sph(0.24, 18, 14), [0, 1.62, 0.04], [0, 0, 0], [1, 1.08, 1]),
    ...[-1, 1].map((k) => at(tube([[k * 0.15, 1.78, 0], [k * 0.36, 1.92, 0], [k * 0.42, 2.18, 0.06]], 0.05, 10))),
  ]), 'shadowKing', king);
  mesh(bake('kingCrown', () => [at(tor(0.2, 0.03, 24), [0, 1.83, 0.02], [PI / 2, 0, 0]), ...[0, 1, 2, 3, 4, 5, 6].map((i) => { const a = (i / 7) * PI * 2 + PI / 2; return at(cone(0.045, i ? 0.17 : 0.28, 5), [cos(a) * 0.2, i ? 1.92 : 1.98, 0.02 + sin(a) * 0.2]); })]), 'gold', king);
  const eyes = mesh(bake('kingEyes', () => [-0.09, 0.09].map((x) => at(sph(0.05, 10, 8), [x, 1.64, 0.25], [0, 0, x > 0 ? 0.4 : -0.4], [1.35, 0.75, 0.6]))), 'eyeRed', king, { shadow: false });
  const arm = (s) => {
    const j = pivot(king, [s * 0.4, 1.28, 0.03]);
    mesh(bake('kingArm', () => [at(sph(1, 12, 10), [0, -0.24, 0], [0, 0, 0], [0.11, 0.3, 0.12]), at(sph(1, 12, 10), [0, -0.6, 0.05], [0, 0, 0], [0.09, 0.24, 0.1]), ...[-1, 0, 1].map((k) => at(cone(0.022, 0.18, 5), [k * 0.05, -0.88, 0.07], [PI, 0, 0]))]), 'shadowKing', j);
    j.rotation.z = s * 0.25;
    return j;
  };
  const armL = arm(-1), armR = arm(1);
  king.rotation.y = 0.75; king.scale.setScalar(1);
  return finalize(g, { cage, glass, rune, runeA, runeB, crackA, crackB, king, eyes, armL, armR });
}

// ---------- Hantu (model menghadap +Z, lalu diputar ke arah rumah) ----------
const FACE_HOUSE = -PI / 2 + 0.85; // sedikit menoleh ke kamera

function makePocong() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  mesh(bake('pocong', () => {
    const wrap = lathe(new THREE.SplineCurve([[0, 0.02], [0.2, 0.03], [0.18, 0.15], [0.27, 0.4], [0.35, 0.8], [0.41, 1.15], [0.39, 1.4], [0.31, 1.54], [0.35, 1.72], [0.35, 1.92], [0.25, 2.1], [0.09, 2.2], [0.17, 2.34], [0.24, 2.46], [0.05, 2.4]].map(([x, y]) => new THREE.Vector2(x, y))).getPoints(48).map((v) => [Math.max(0, v.x), v.y]), 32);
    return [at(reshape(wrap, (v) => { const a = Math.atan2(v.z, v.x), k = 1 + 0.035 * sin(a * 7 + v.y * 9); v.x *= k; v.z *= k * 0.88; }))];
  }), 'cloth', body);
  mesh(bake('pocongRope', () => [[0.17, 0.17], [0.4, 0.92], [0.32, 1.53], [0.12, 2.19]].flatMap(([r, y]) => [
    at(tor(r, 0.032), [0, y, 0], [PI / 2, 0, 0], [1, 0.9, 1]), at(cyl(0.02, 0.028, 0.2, 6), [0.05, y - 0.1, r * 0.92], [0.1, 0, 0.35]),
  ])), 'rope', body);
  mesh(bake('pocongFace', () => [at(sph(0.25, 18, 14), [0, 1.82, 0.16], [0, 0, 0], [0.95, 1.1, 0.75])]), 'skinDark', body);
  mesh(bake('pocongSocket', () => [at(sph(0.07, 10, 8), [-0.095, 1.87, 0.315]), at(sph(0.07, 10, 8), [0.095, 1.87, 0.315]), at(sph(0.06, 10, 8), [0, 1.7, 0.32], [0, 0, 0], [1.2, 0.7, 0.6])]), 'ink', body);
  mesh(bake('pocongEye', () => [at(sph(0.026, 8, 6), [-0.095, 1.87, 0.375]), at(sph(0.026, 8, 6), [0.095, 1.87, 0.375])]), 'eyeDim', body, { shadow: false });
  return finalize(g, { body });
}

function limb(parent, key, material, p, list) {
  const j = pivot(parent, p);
  mesh(bake(key, list), material, j);
  return j;
}

function makeTuyul() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  const torso = pivot(body, [0, 0.42, 0]);
  torso.rotation.x = 0.55; // membungkuk
  mesh(bake('tuyulTorso', () => [at(sph(0.23, 16, 12), [0, 0.2, 0], [0, 0, 0], [1, 1.2, 0.9])]), 'skinTuyul', torso);
  mesh(bake('tuyulShorts', () => [at(cyl(0.2, 0.25, 0.22, 16), [0, 0.0, 0])]), 'shorts', torso);
  const head = pivot(torso, [0, 0.62, 0.04]);
  head.rotation.x = -0.5;
  mesh(bake('tuyulHead', () => [
    at(sph(0.34, 22, 16), [0, 0.06, 0], [0, 0, 0], [1, 0.98, 1]),
    at(cone(0.1, 0.32, 8), [-0.38, 0.06, 0], [0, 0, 1.25], [1, 1, 0.4]), at(cone(0.1, 0.32, 8), [0.38, 0.06, 0], [0, 0, -1.25], [1, 1, 0.4]),
  ]), 'skinTuyul', head);
  mesh(bake('tuyulEyes', () => [at(sph(0.095, 12, 10), [-0.13, 0.08, 0.28]), at(sph(0.095, 12, 10), [0.13, 0.08, 0.28])]), 'eyeWhite', head);
  mesh(bake('tuyulInk', () => [at(sph(0.045, 8, 6), [-0.13, 0.08, 0.365]), at(sph(0.045, 8, 6), [0.13, 0.08, 0.365]), at(tor(0.12, 0.018, 12, PI), [0, -0.07, 0.3], [0.2, 0, PI])]), 'ink', head);
  const arm = () => [at(cyl(0.055, 0.045, 0.42, 8), [0, -0.2, 0]), at(sph(0.07, 8, 6), [0, -0.43, 0])];
  const leg = () => [at(cyl(0.08, 0.055, 0.4, 8), [0, -0.2, 0]), at(sph(0.09, 8, 6), [0, -0.38, 0.05], [0, 0, 0], [0.9, 0.5, 1.4])];
  const armL = limb(torso, 'tuyulArm', 'skinTuyul', [-0.24, 0.34, 0], arm), armR = limb(torso, 'tuyulArm', 'skinTuyul', [0.24, 0.34, 0], arm);
  const legL = limb(body, 'tuyulLeg', 'skinTuyul', [-0.12, 0.42, 0], leg), legR = limb(body, 'tuyulLeg', 'skinTuyul', [0.12, 0.42, 0], leg);
  return finalize(g, { body, torso, head, armL, armR, legL, legR });
}

function makeKuntilanak() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  const dress = mesh(bake('kuntiDress', () => {
    const pts = new THREE.SplineCurve([[0.1, 1.86], [0.27, 1.74], [0.25, 1.4], [0.31, 1.05], [0.43, 0.6], [0.6, 0.05]].map(([x, y]) => new THREE.Vector2(x, y))).getPoints(26).map((v) => [v.x, v.y]);
    return [at(reshape(lathe(pts, 48), (v) => {
      const a = Math.atan2(v.z, v.x), low = Math.max(0, 1 - v.y / 1.3), k = 1 + low * 0.17 * sin(a * 8 + v.y);
      v.x *= k; v.z *= k * 0.9;
      if (v.y < 0.3) v.y += 0.13 * sin(a * 13) + 0.09 * sin(a * 29); // ujung gaun robek
    }))];
  }), 'dress', body);
  mesh(bake('kuntiSkin', () => [at(sph(0.23, 18, 14), [0, 2.06, 0.03], [0, 0, 0], [0.88, 1.12, 0.92]), at(cyl(0.08, 0.1, 0.2, 10), [0, 1.84, 0])]), 'skinPale', body);
  mesh(bake('kuntiFace', () => [at(sph(0.06, 10, 8), [-0.085, 2.1, 0.215], [0, 0, 0], [1, 1.25, 0.6]), at(sph(0.06, 10, 8), [0.085, 2.1, 0.215], [0, 0, 0], [1, 1.25, 0.6]), at(sph(0.055, 10, 8), [0, 1.93, 0.225], [0, 0, 0], [1.1, 1.3, 0.5])]), 'ink', body);
  mesh(bake('kuntiEye', () => [at(sph(0.022, 8, 6), [-0.085, 2.1, 0.255]), at(sph(0.022, 8, 6), [0.085, 2.1, 0.255])]), 'eyeDim', body, { shadow: false });
  const hair = pivot(body, [0, 2.2, 0]);
  mesh(bake('kuntiHair', () => {
    const l = [at(new THREE.SphereGeometry(0.285, 20, 12, 0, PI * 2, 0, 1.25), [0, -0.1, -0.03])];
    for (let i = 0; i < 17; i++) {
      const a = PI * 0.93 + (i / 16) * PI * 1.14, x = cos(a) * 0.26, z = sin(a) * 0.24 - 0.03, len = 1.15 + 0.35 * sin(i * 5.1);
      l.push(at(tube([[x * 0.8, 0.02, z * 0.8], [x * 1.08, -0.35, z * 1.1], [x * 1.2, -len * 0.6, z * 1.35], [x * 1.1 + 0.05 * sin(i * 3), -len, z * 1.5]], 0.062, 10)));
    }
    return l;
  }), 'hair', hair);
  const sleeve = (s) => () => [at(cyl(0.085, 0.2, 0.62, 14, true), [s * 0.03, -0.28, 0])];
  const hand = (s) => () => [at(sph(0.07, 10, 8), [s * 0.03, -0.62, 0], [0, 0, 0], [0.8, 1.3, 0.5]), ...[-1, 0, 1].map((k) => at(cone(0.02, 0.17, 5), [s * 0.03 + k * 0.035, -0.75, 0], [PI, 0, 0]))];
  const arms = [-1, 1].map((s) => {
    const j = limb(body, `kuntiSleeve${s}`, 'dress', [s * 0.24, 1.7, 0.02], sleeve(s));
    mesh(bake(`kuntiHand${s}`, hand(s)), 'skinPale', j);
    j.rotation.set(-1.25, 0, s * 0.18);
    return j;
  });
  return finalize(g, { body, dress, hair, armL: arms[0], armR: arms[1] });
}

function furry(shapes, spikes, seed) {
  // elipsoid berbulu: badan mulus ditambah kerucut kecil sebagai jumbai
  const list = [];
  let n = seed;
  const rnd = () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
  const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');
  for (const [p, s] of shapes) {
    list.push(at(sph(1, 18, 14), p, [0, 0, 0], s));
    for (let i = 0; i < spikes; i++) {
      const y = rnd() * 2 - 1, a = rnd() * PI * 2, r = Math.sqrt(1 - y * y);
      const d = new THREE.Vector3(r * cos(a), y, r * sin(a));
      const pos = [p[0] + d.x * s[0], p[1] + d.y * s[1], p[2] + d.z * s[2]];
      d.y -= 0.9; d.normalize(); // bulu jatuh ke bawah
      e.setFromQuaternion(q.setFromUnitVectors(up, d));
      list.push(at(cone(0.055, 0.24 + rnd() * 0.16, 4), pos, [e.x, e.y, e.z]));
    }
  }
  return list;
}

function makeGenderuwo() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  const torso = pivot(body, [0, 1.0, 0]);
  mesh(bake('gdrTorso', () => furry([[[0, 0.25, 0], [0.62, 0.55, 0.5]], [[0, 0.95, 0.04], [0.82, 0.58, 0.56]]], 130, 7)), 'fur', torso);
  mesh(bake('gdrChest', () => [at(sph(1, 18, 14), [0, 0.86, 0.32], [0.1, 0, 0], [0.48, 0.36, 0.32])]), 'skinDark', torso);
  const head = pivot(torso, [0, 1.5, 0.28]);
  mesh(bake('gdrHead', () => furry([[[0, 0.08, 0], [0.42, 0.42, 0.38]], [[0, 0.3, -0.12], [0.36, 0.34, 0.32]]], 70, 21)), 'fur', head);
  mesh(bake('gdrMuzzle', () => [at(sph(1, 16, 12), [0, -0.08, 0.3], [0, 0, 0], [0.27, 0.19, 0.18]), at(box(0.6, 0.1, 0.16), [0, 0.24, 0.34], [0.25, 0, 0])]), 'skinDark', head);
  mesh(bake('gdrFang', () => [-0.13, 0.13].map((x) => at(cone(0.045, 0.2, 7), [x, -0.06, 0.46]))), 'fang', head);
  const eyes = mesh(bake('gdrEyes', () => [-0.16, 0.16].map((x) => at(sph(0.082, 12, 10), [x, 0.12, 0.385], [0, 0, x > 0 ? 0.35 : -0.35], [1.15, 0.8, 0.7]))), 'eyeRed', head, { shadow: false });
  const arm = () => furry([[[0, -0.4, 0], [0.24, 0.52, 0.24]], [[0, -1.05, 0.08], [0.22, 0.46, 0.22]]], 50, 33);
  const claw = () => [at(sph(0.2, 12, 10), [0, -1.5, 0.12]), ...[-1, 0, 1].map((k) => at(cone(0.04, 0.2, 6), [k * 0.1, -1.68, 0.2], [PI - 0.3, 0, 0]))];
  const [armL, armR] = [-1, 1].map((s) => {
    const j = limb(torso, 'gdrArm', 'fur', [s * 0.82, 1.1, 0.05], arm);
    mesh(bake('gdrClaw', claw), 'skinDark', j);
    j.rotation.z = s * 0.16;
    return j;
  });
  const leg = () => [...furry([[[0, -0.42, 0], [0.29, 0.52, 0.3]]], 50, 55), at(sph(1, 12, 10), [0, -0.87, 0.12], [0, 0, 0], [0.26, 0.13, 0.4])];
  const legL = limb(body, 'gdrLeg', 'fur', [-0.34, 1.0, 0], leg), legR = limb(body, 'gdrLeg', 'fur', [0.34, 1.0, 0], leg);
  return finalize(g, { body, torso, head, eyes, armL, armR, legL, legR });
}

// ---------- Hantu lokal Wave 4 ----------
function auraSprite(parent, name, p, size) {
  const s = new THREE.Sprite(mat(name)); // material bersama, tidak perlu dispose
  s.position.set(...p); s.scale.setScalar(size);
  parent.add(s);
  return s;
}

// Cahaya oranyenya berasal dari satu PointLight tetap milik engine; menambah lampu
// saat bermain akan memaksa semua shader dikompilasi ulang.
export function createBanaspatiModel() {
  const g = new THREE.Group(), body = pivot(g, [0, 0.95, 0]);
  body.rotation.y = FACE_HOUSE;
  mesh(bake('banaCore', () => [at(reshape(sph(0.36, 26, 20), (v) => v.multiplyScalar(1 + 0.07 * sin(v.x * 17) * cos(v.y * 15 + v.z * 9))))]), 'fireCore', body, { shadow: false });
  // lidah api menyapu ke atas dan ke belakang
  const flames = mesh(bake('banaFlame', () => [...Array(15)].map((_, i) => {
    const a = i * 2.4, r = 0.13 + (i % 4) * 0.055, h = 0.42 + (i % 5) * 0.1;
    return at(reshape(cone(0.12, h, 7), (v) => { const t = v.y / h + 0.5; v.x += 0.05 * sin(t * 5 + i); v.z -= t * t * 0.18; }), [cos(a) * r, 0.24 + h * 0.3, sin(a) * r - 0.08], [-0.25 + sin(a) * 0.3, 0, -cos(a) * 0.35]);
  })), 'fireTip', body, { shadow: false });
  mesh(bake('banaFace', () => [
    ...[-0.13, 0.13].map((x) => at(sph(0.08, 10, 8), [x, 0.07, 0.31], [0, 0, x > 0 ? 0.5 : -0.5], [1.3, 0.75, 0.6])),
    at(sph(0.12, 12, 8), [0, -0.13, 0.3], [0, 0, 0], [1.25, 0.6, 0.55]),
  ]), 'ink', body, { shadow: false });
  // cincin bara yang mengorbit
  const ring = pivot(body);
  mesh(bake('banaRing', () => [...Array(14)].map((_, i) => { const a = (i / 14) * PI * 2; return at(new THREE.OctahedronGeometry(0.03 + (i % 3) * 0.013), [cos(a) * 0.68, sin(a * 3) * 0.07, sin(a) * 0.68]); })), 'fireTip', ring, { shadow: false });
  auraSprite(body, 'auraFire', [0, 0.05, -0.1], 2.1);
  return finalize(g, { body, flames, ring });
}

export function createLamporModel() {
  const g = new THREE.Group(), body = pivot(g, [0, 0.85, 0]);
  body.rotation.y = FACE_HOUSE;
  mesh(bake('lamporWood', () => [
    at(box(0.82, 0.12, 2.0), [0, -0.12, 0]), at(box(0.86, 0.3, 0.07), [0, 0.02, 0.98]), at(box(0.86, 0.3, 0.07), [0, 0.02, -0.98]),
    ...[-0.36, 0.36].map((x) => at(cyl(0.045, 0.045, 2.75, 8), [x, -0.2, 0], [PI / 2, 0, 0])), ...[-0.7, 0.7].map((z) => at(cyl(0.035, 0.035, 0.95, 8), [0, -0.2, z], [0, 0, PI / 2])),
    ...[-0.6, 0, 0.6].map((z) => at(tor(0.41, 0.02, 16, PI), [0, 0.08, z])),
  ]), 'woodDark', body);
  // kain kusut di atas rangka lengkung, ujung bawahnya menjuntai compang-camping
  const cloth = mesh(bake('lamporCloth', () => [at(reshape(new THREE.PlaneGeometry(1, 1, 44, 40), (v) => {
    const a = v.x * PI * 1.42, z = v.y * 2.06, over = Math.max(0, Math.abs(a) - PI / 2);
    const r = 0.47 + 0.022 * sin(z * 13 + a * 3) + 0.015 * sin(a * 11 - z * 5);
    const x = sin(Math.min(PI / 2, Math.abs(a))) * Math.sign(a) * (r + over * 0.12), drop = over * (0.6 + 0.13 * sin(z * 9) + 0.08 * sin(z * 23));
    v.set(x, 0.1 + cos(Math.min(PI / 2, Math.abs(a))) * r * 1.05 - drop, z);
  })), ...[-1, 1].map((k) => at(reshape(new THREE.PlaneGeometry(1, 1, 14, 12), (v) => {
    // tirai penutup kedua ujung keranda
    const w = v.x * 2, top = 0.1 + Math.sqrt(Math.max(0, 1 - w * w)) * 0.48, t = v.y + 0.5;
    const low = -0.24 + 0.05 * sin(w * 9);
    v.set(w * 0.46, low + (top - low) * t, 0.03 * sin(w * 10 + t * 3));
  }), [0, 0, k * 1.0]))]), 'greenCloth', body);
  mesh(bake('lamporRope', () => [-0.62, 0, 0.62].flatMap((z) => [at(tor(0.5, 0.024, 26, PI), [0, 0.1, z], [0, 0, 0], [1, 1.07, 1]), at(sph(0.05, 8, 6), [0.06, 0.63, z]), at(cyl(0.016, 0.026, 0.26, 6), [0.15, 0.56, z], [0, 0, 0.9])])), 'rope', body);
  auraSprite(body, 'auraGreen', [0, 0.15, -0.1], 3);
  return finalize(g, { body, cloth });
}

export function createKolorIjoModel() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  const torso = pivot(body, [0, 0.88, 0]);
  torso.rotation.x = 0.35;
  mesh(bake('ijoTorso', () => [
    at(sph(1, 20, 14), [0, 0.14, 0], [0, 0, 0], [0.27, 0.3, 0.21]), at(sph(1, 22, 16), [0, 0.5, 0], [0, 0, 0], [0.4, 0.29, 0.26]),
    ...[-1, 1].flatMap((k) => [at(sph(1, 14, 10), [k * 0.16, 0.54, 0.17], [0, 0, 0], [0.18, 0.13, 0.11]), at(sph(0.165, 14, 10), [k * 0.42, 0.62, 0])]),
    ...[0, 1].flatMap((j) => [-1, 1].map((k) => at(sph(1, 10, 8), [k * 0.075, 0.27 - j * 0.13, 0.19], [0, 0, 0], [0.075, 0.06, 0.05]))),
    at(cyl(0.11, 0.15, 0.16, 12), [0, 0.8, 0.02]),
  ]), 'skinIjo', torso);
  mesh(bake('ijoShorts', () => [at(cyl(0.285, 0.33, 0.3, 22, true), [0, -0.04, 0], [0, 0, 0], [1, 1, 0.84]), at(tor(0.285, 0.03, 24), [0, 0.11, 0], [PI / 2, 0, 0], [1, 0.84, 1])]), 'shortsIjo', torso);
  const head = pivot(torso, [0, 1.0, 0.07]);
  head.rotation.x = -0.3;
  mesh(bake('ijoHead', () => [at(sph(0.225, 20, 16), [0, 0.02, 0], [0, 0, 0], [0.95, 1.08, 1]), at(box(0.32, 0.055, 0.09), [0, 0.1, 0.185], [0.15, 0, 0]), at(sph(0.05, 8, 6), [0, 0, 0.23]), at(sph(1, 10, 8), [0, -0.14, 0.1], [0, 0, 0], [0.15, 0.09, 0.14]), ...[-1, 1].map((k) => at(cone(0.06, 0.2, 7), [k * 0.24, 0.07, 0], [0, 0, -k * 1.0], [1, 1, 0.45]))]), 'skinIjo', head);
  mesh(bake('ijoEye', () => [-0.082, 0.082].map((x) => at(sph(0.036, 10, 8), [x, 0.045, 0.2], [0, 0, x > 0 ? 0.3 : -0.3], [1.3, 0.8, 0.7]))), 'eyeYellow', head, { shadow: false });
  mesh(bake('ijoInk', () => [at(sph(1, 14, 8), [0, 0.15, -0.03], [0, 0, 0], [0.21, 0.13, 0.2]), at(tor(0.07, 0.013, 12, PI), [0, -0.09, 0.212], [0.1, 0, PI])]), 'ink', head);
  const arm = () => [at(sph(1, 12, 10), [0, -0.2, 0], [0, 0, 0], [0.115, 0.22, 0.12]), at(sph(1, 12, 10), [0, -0.52, 0.03], [-0.15, 0, 0], [0.095, 0.2, 0.1]), at(sph(0.1, 10, 8), [0, -0.75, 0.06])];
  const armL = limb(torso, 'ijoArm', 'skinIjo', [-0.47, 0.6, 0], arm), armR = limb(torso, 'ijoArm', 'skinIjo', [0.47, 0.6, 0], arm);
  const leg = () => [at(sph(1, 12, 10), [0, -0.22, 0], [0, 0, 0], [0.135, 0.27, 0.14]), at(sph(1, 12, 10), [0, -0.58, -0.02], [0, 0, 0], [0.09, 0.24, 0.1]), at(sph(1, 10, 8), [0, -0.82, 0.07], [0, 0, 0], [0.095, 0.055, 0.17])];
  const legL = limb(body, 'ijoLeg', 'skinIjo', [-0.17, 0.86, 0], leg), legR = limb(body, 'ijoLeg', 'skinIjo', [0.17, 0.86, 0], leg);
  for (const [j, k] of [[legL, 'L'], [legR, 'R']]) mesh(bake(`ijoCuff${k}`, () => [at(cyl(0.165, 0.18, 0.26, 16, true), [0, -0.15, 0])]), 'shortsIjo', j);
  return finalize(g, { body, torso, head, armL, armR, legL, legR });
}

export function createPalasikModel() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  const robe = mesh(bake('palasikRobe', () => [at(reshape(lathe([[0.1, 1.58], [0.29, 1.48], [0.27, 1.15], [0.3, 0.75], [0.38, 0.35], [0.5, 0.06]], 46), (v) => {
    const a = Math.atan2(v.z, v.x), low = Math.max(0, 1 - v.y / 1.3), k = 1 + low * 0.15 * sin(a * 9 + v.y * 2);
    v.x *= k; v.z *= k * 0.88;
    if (v.y < 0.25) v.y += 0.12 * sin(a * 15) + 0.06 * sin(a * 31);
  }))]), 'robeDark', body);
  const { head, hair } = ghostHead(body, 'palasik', { skin: 'skinPale', eye: 'glowRed', p: [0, 1.84, 0.03], hairLen: 0.55 });
  // tengkuluk: penutup kepala kain bertanduk khas Minangkabau, dibuat kusut dan miring
  mesh(bake('palasikTengkuluk', () => {
    const crumple = (geo, s) => reshape(geo, (v) => { const n = 0.018 * sin(v.x * 31 + s) + 0.016 * sin(v.y * 27 + v.z * 19); v.x += n; v.y += n; v.z += n * 0.6; });
    return [
      at(crumple(new THREE.SphereGeometry(0.335, 26, 14, 0, PI * 2, 0, 1.35), 1), [0, 0.03, -0.045]),
      ...[-1, 1].map((k) => at(crumple(cone(0.17, 0.62, 16), k), [k * 0.29, 0.36, -0.03], [0, 0, -k * 1.08], [1, 1, 0.55])),
      at(crumple(new THREE.PlaneGeometry(0.42, 0.62, 10, 12), 3), [0.05, -0.18, -0.33], [0.12, 0, 0.08]),
    ];
  }), 'clothMinang', head);
  mesh(bake('palasikTrim', () => [at(tor(0.3, 0.02, 28), [0, 0.12, 0], [PI / 2 - 0.12, 0, 0]), ...[-1, 1].map((k) => at(sph(0.035, 8, 6), [k * 0.565, 0.505, -0.03]))]), 'silkGold', head);
  const arm = (s) => () => [at(cyl(0.08, 0.17, 0.55, 14, true), [s * 0.02, -0.25, 0])];
  const hand = () => [at(sph(0.065, 10, 8), [0, -0.56, 0], [0, 0, 0], [0.8, 1.3, 0.55]), ...[-1, 0, 1].map((k) => at(cone(0.018, 0.17, 5), [k * 0.034, -0.69, 0], [PI, 0, 0]))];
  const [armL, armR] = [-1, 1].map((s) => {
    const j = limb(body, `palasikSleeve${s}`, 'robeDark', [s * 0.27, 1.42, 0.02], arm(s));
    mesh(bake('palasikHand', hand), 'skinPale', j);
    return j;
  });
  auraSprite(body, 'auraViolet', [0, 0.75, -0.15], 2.7);
  return finalize(g, { body, robe, head, hair, armL, armR });
}

// ---------- Hantu Asia Tenggara ----------
// Kepala dengan rambut panjang; dipakai Krasue, Penanggal, Manananggal, dan Mae Nak.
function ghostHead(parent, key, { skin, eye, p, hairLen = 0.9, fangs = false, bun = false }) {
  const head = pivot(parent, p);
  mesh(bake(`${key}Head`, () => [at(sph(0.27, 20, 16), [0, 0, 0], [0, 0, 0], [0.9, 1.1, 0.94]), at(sph(0.04, 8, 6), [0, -0.02, 0.255]), at(cyl(0.085, 0.1, 0.14, 10), [0, -0.31, 0])]), skin, head);
  mesh(bake(`${key}Face`, () => [
    ...[-0.1, 0.1].flatMap((x) => [at(sph(0.068, 10, 8), [x, 0.05, 0.215], [0, 0, 0], [1.1, 0.95, 0.6]), at(box(0.12, 0.022, 0.03), [x, 0.145, 0.235], [0, 0, x > 0 ? 0.32 : -0.32])]),
    at(sph(0.07, 10, 8), [0, -0.135, 0.215], [0, 0, 0], fangs ? [1.5, 0.75, 0.5] : [1.1, 0.5, 0.5]),
  ]), 'ink', head);
  mesh(bake(`${key}Eye`, () => [-0.1, 0.1].map((x) => at(sph(0.03, 8, 6), [x, 0.05, 0.257]))), eye, head, { shadow: false });
  if (fangs) mesh(bake(`${key}Fang`, () => [-0.055, 0.055].map((x) => at(cone(0.02, 0.09, 6), [x, -0.15, 0.255], [PI, 0, 0]))), 'fang', head);
  const hair = pivot(head, [0, 0.12, 0]);
  mesh(bake(`${key}Hair`, () => {
    const l = [at(new THREE.SphereGeometry(0.315, 20, 12, 0, PI * 2, 0, 1.3), [0, -0.05, -0.035])];
    for (let i = 0; i < 15; i++) {
      const a = PI * 0.96 + (i / 14) * PI * 1.08, x = cos(a) * 0.28, z = sin(a) * 0.26 - 0.03, len = hairLen * (0.85 + 0.25 * sin(i * 4.3));
      l.push(at(tube([[x * 0.85, 0.02, z * 0.85], [x * 1.1, -len * 0.35, z * 1.2], [x * 1.25, -len * 0.7, z * 1.6], [x * 1.05 + 0.06 * sin(i * 3), -len, z * 1.7]], 0.062, 10)));
    }
    if (bun) l.push(at(sph(0.15, 12, 10), [0, 0.3, -0.06], [0, 0, 0], [1.1, 0.85, 1.1]));
    return l;
  }), 'hair', hair);
  return { head, hair };
}

function makeKrasue() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  const { head, hair } = ghostHead(body, 'krasue', { skin: 'skinPale', eye: 'glowGreen', p: [0, 1.5, 0], hairLen: 1.0 });
  const trail = pivot(body, [0, 1.2, 0]);
  mesh(bake('krasueTrail', () => [
    at(tube([[0, 0.05, 0], [0.04, -0.25, 0.02], [-0.03, -0.55, -0.02], [0.03, -0.9, 0.02]], 0.035)),
    at(sph(0.1, 12, 10), [-0.1, -0.22, 0.03], [0, 0, 0.3], [0.8, 1.35, 0.7]), at(sph(0.1, 12, 10), [0.12, -0.24, 0.03], [0, 0, -0.3], [0.8, 1.35, 0.7]),
    at(tube([[0, -0.4, 0.04], [0.13, -0.5, 0.05], [-0.1, -0.6, 0.05], [0.1, -0.7, 0.04], [-0.03, -0.82, 0.03]], 0.035, 28)),
  ]), 'viscera', trail);
  mesh(bake('krasueHeart', () => [at(sph(0.085, 12, 10), [0.01, -0.3, 0.1])]), 'glowOrange', trail, { shadow: false });
  mesh(bake('krasueWisp', () => [0, 1, 2, 3, 4].map((i) => at(sph(0.03, 8, 6), [sin(i * 2.2) * 0.13, -0.42 - i * 0.12, 0.06 + cos(i * 2.2) * 0.07]))), 'glowGreen', trail, { shadow: false });
  return finalize(g, { body, head, hair, trail });
}

function makePenanggal() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  const { head, hair } = ghostHead(body, 'penanggal', { skin: 'skinWarm', eye: 'glowRed', p: [0, 1.5, 0], hairLen: 0.55, fangs: true, bun: true });
  const trail = pivot(body, [0, 1.2, 0]);
  mesh(bake('penanggalTrail', () => [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const a = (i / 7) * PI * 2, r = 0.07 + (i % 3) * 0.05, len = 0.85 + (i % 3) * 0.17;
    return at(tube([[cos(a) * 0.05, 0.05, sin(a) * 0.05], [cos(a) * r * 1.5, -len * 0.35, sin(a) * r], [cos(a + 0.9) * r * 2.2, -len * 0.7, sin(a + 0.9) * r * 1.4], [cos(a + 1.8) * r * 1.6, -len, sin(a + 1.8) * r]], 0.028 + (i % 2) * 0.01, 18));
  })), 'viscera', trail);
  mesh(bake('penanggalTips', () => [0, 2, 4, 6].map((i) => { const a = (i / 7) * PI * 2, r = 0.07 + (i % 3) * 0.05, len = 0.85 + (i % 3) * 0.17; return at(sph(0.04, 8, 6), [cos(a + 1.8) * r * 1.6, -len, sin(a + 1.8) * r]); })), 'glowRed', trail, { shadow: false });
  // sprite lembut, materialnya dipakai bersama
  const aura = new THREE.Sprite(mat('auraRed'));
  aura.position.set(0, 1.25, -0.1);
  body.add(aura);
  return finalize(g, { body, head, hair, trail, aura });
}

function makeManananggal() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  const torso = pivot(body, [0, 0.85, 0]);
  mesh(bake('mngTorso', () => [at(reshape(lathe([[0.02, -0.38], [0.13, -0.3], [0.17, -0.1], [0.21, 0.12], [0.26, 0.34], [0.24, 0.5], [0.1, 0.6], [0, 0.6]], 28), (v) => {
    v.z *= 0.75;
    if (v.y < -0.2) v.y += 0.08 * sin(Math.atan2(v.z, v.x) * 7); // tepi pinggang yang terputus
  }))]), 'silkDark', torso);
  mesh(bake('mngWaist', () => [0, 1, 2, 3].map((i) => at(tube([[sin(i * 1.7) * 0.07, -0.26, cos(i * 1.7) * 0.05], [sin(i * 1.7) * 0.11, -0.42, cos(i * 1.7) * 0.07], [sin(i * 1.7 + 0.8) * 0.08, -0.6 - (i % 2) * 0.12, 0]], 0.028, 10)))), 'viscera', torso);
  const { head, hair } = ghostHead(torso, 'mng', { skin: 'skinAsh', eye: 'glowOrange', p: [0, 0.93, 0.03], hairLen: 0.6, fangs: true });
  const arm = () => [at(cyl(0.05, 0.04, 0.55, 8), [0, -0.27, 0]), at(sph(0.06, 8, 6), [0, -0.56, 0]), ...[-1, 0, 1].map((k) => at(cone(0.018, 0.17, 5), [k * 0.035, -0.67, 0.01], [PI, 0, 0]))];
  const armL = limb(torso, 'mngArm', 'skinAsh', [-0.27, 0.46, 0.02], arm), armR = limb(torso, 'mngArm', 'skinAsh', [0.27, 0.46, 0.02], arm);
  // sayap kelelawar: selaput berlekuk ditambah tulang jari
  const bones = [[0.55, 0.62], [1.5, 0.5], [1.35, -0.2], [0.85, -0.5]];
  const membrane = () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.12); s.lineTo(...bones[0]); s.quadraticCurveTo(1.05, 0.72, ...bones[1]);
    s.quadraticCurveTo(1.2, 0.18, ...bones[2]); s.quadraticCurveTo(1.0, -0.12, ...bones[3]); s.quadraticCurveTo(0.5, -0.1, 0.3, -0.38); s.quadraticCurveTo(0.15, -0.15, 0, -0.12);
    return at(new THREE.ShapeGeometry(s, 10));
  };
  const [wingL, wingR] = [-1, 1].map((k) => {
    const w = pivot(torso, [k * 0.1, 0.36, -0.17]);
    if (k < 0) w.scale.x = -1;
    mesh(bake('mngWing', () => [membrane()]), 'wing', w);
    mesh(bake('mngBone', () => [at(tube([[0, 0, 0], [0.3, 0.36, 0.01], [0.55, 0.62, 0]], 0.03, 8)), ...bones.slice(1).map(([x, y]) => at(tube([[0.55, 0.62, 0], [(0.55 + x) / 2, (0.62 + y) / 2 + 0.05, 0.015], [x, y, 0]], 0.018, 8))), at(cone(0.03, 0.16, 6), [0.55, 0.72, 0])]), 'skinDark', w);
    return w;
  });
  return finalize(g, { body, torso, head, hair, armL, armR, wingL, wingR });
}

function makeMaeNak() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  // kain panjang gelap dengan tepi emas dan selendang sabai
  mesh(bake('nakSkirt', () => [at(reshape(lathe([[0.24, 1.12], [0.27, 0.9], [0.29, 0.5], [0.34, 0.04]], 36), (v) => { v.z *= 0.85; v.x *= 1 + 0.05 * sin(Math.atan2(v.z, v.x) * 10) * (1.1 - v.y); }))]), 'silkDark', body);
  mesh(bake('nakTop', () => [at(lathe([[0.235, 1.08], [0.23, 1.2], [0.27, 1.42], [0.24, 1.58], [0.09, 1.67], [0, 1.67]], 28), [0, 0, 0], [0, 0, 0], [1, 1, 0.8])]), 'silkDark', body);
  mesh(bake('nakGold', () => [
    at(cyl(0.262, 0.262, 0.08, 28, true), [0, 1.1, 0], [0, 0, 0], [1, 1, 0.86]), at(cyl(0.342, 0.35, 0.09, 36, true), [0, 0.12, 0], [0, 0, 0], [1, 1, 0.86]),
    at(tor(0.265, 0.05, 30), [0.01, 1.37, 0], [PI / 2, 0, 0.75], [1.25, 0.85, 1]), at(tor(0.1, 0.022, 18), [0, 1.65, 0.01], [PI / 2 - 0.2, 0, 0]),
  ]), 'silkGold', body);
  const { head, hair } = ghostHead(body, 'nak', { skin: 'skinPale', eye: 'eyeDim', p: [0, 1.98, 0.02], hairLen: 1.25 });
  // lengan sepanjang 1 satuan; engine menskalakan `tube` dan menggeser `hand` saat menyerang
  const arms = [-1, 1].map((k) => {
    const j = pivot(body, [k * 0.27, 1.53, 0.02]);
    const sleeve = mesh(bake('nakArm', () => [at(cyl(0.062, 0.05, 1, 10), [0, -0.5, 0])]), 'skinPale', j);
    const hand = pivot(j);
    mesh(bake('nakHand', () => [at(sph(0.07, 10, 8), [0, -0.04, 0], [0, 0, 0], [0.85, 1.2, 0.55]), ...[-1, 0, 1].map((n) => at(cone(0.018, 0.19, 5), [n * 0.034, -0.18, 0], [PI, 0, 0])), at(tor(0.062, 0.016, 14), [0, 0.06, 0], [PI / 2, 0, 0])]), 'skinPale', hand);
    return { joint: j, sleeve, hand };
  });
  return finalize(g, { body, head, hair, arms });
}

function makePhiPop() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  const torso = pivot(body, [0, 0.72, 0]);
  torso.rotation.x = 0.85; // membungkuk tajam
  mesh(bake('popTorso', () => [at(reshape(lathe([[0.3, -0.28], [0.25, -0.05], [0.22, 0.2], [0.27, 0.45], [0.2, 0.6], [0, 0.62]], 28), (v) => { v.z *= 0.8; if (v.y < -0.15) v.y += 0.09 * sin(Math.atan2(v.z, v.x) * 9); }))]), 'rags', torso);
  const { head, hair } = ghostHead(torso, 'pop', { skin: 'skinAsh', eye: 'glowRed', p: [0, 0.82, 0.12], hairLen: 0.62, fangs: true });
  head.rotation.x = -0.75;
  const arm = () => [at(cyl(0.05, 0.04, 0.58, 8), [0, -0.28, 0]), at(sph(0.06, 8, 6), [0, -0.58, 0]), ...[-1, 0, 1].map((k) => at(cone(0.017, 0.16, 5), [k * 0.034, -0.69, 0], [PI, 0, 0]))];
  const leg = () => [at(cyl(0.075, 0.05, 0.66, 8), [0, -0.33, 0]), at(sph(1, 8, 6), [0, -0.66, 0.06], [0, 0, 0], [0.07, 0.05, 0.14])];
  const armL = limb(torso, 'popArm', 'skinAsh', [-0.27, 0.46, 0.04], arm), armR = limb(torso, 'popArm', 'skinAsh', [0.27, 0.46, 0.04], arm);
  const legL = limb(body, 'popLeg', 'skinAsh', [-0.13, 0.72, 0], leg), legR = limb(body, 'popLeg', 'skinAsh', [0.13, 0.72, 0], leg);
  const aura = new THREE.Sprite(mat('auraRed'));
  aura.position.set(0, 0.9, -0.1); aura.scale.setScalar(2.4);
  body.add(aura);
  return finalize(g, { body, torso, head, hair, armL, armR, legL, legR });
}

function makeAswang() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  const torso = pivot(body, [0, 0.82, 0]);
  mesh(bake('aswTorso', () => furry([[[0, 0.12, 0.38], [0.34, 0.36, 0.42]], [[0, 0, -0.25], [0.25, 0.27, 0.5]]], 80, 61)), 'furBlack', torso);
  mesh(bake('aswTail', () => [at(tube([[0, 0.05, -0.7], [0.05, 0.25, -1.0], [-0.04, 0.55, -1.12]], 0.045, 12))]), 'furBlack', torso);
  const head = pivot(torso, [0, 0.36, 0.78]);
  mesh(bake('aswHead', () => [...furry([[[0, 0, 0], [0.24, 0.23, 0.25]]], 40, 71), at(cone(0.075, 0.34, 6), [-0.17, 0.27, -0.05], [-0.25, 0, 0.3]), at(cone(0.075, 0.34, 6), [0.17, 0.27, -0.05], [-0.25, 0, -0.3])]), 'furBlack', head);
  mesh(bake('aswSnout', () => [at(cyl(0.075, 0.13, 0.3, 10), [0, -0.05, 0.3], [PI / 2, 0, 0]), at(cyl(0.06, 0.1, 0.24, 10), [0, -0.15, 0.24], [PI / 2 + 0.35, 0, 0])]), 'skinDark', head);
  mesh(bake('aswFang', () => [-0.05, 0.05].flatMap((x) => [at(cone(0.018, 0.1, 5), [x, -0.14, 0.41], [PI, 0, 0]), at(cone(0.015, 0.07, 5), [x, -0.13, 0.33], [PI, 0, 0])])), 'fang', head);
  const eyes = mesh(bake('aswEyes', () => [-0.1, 0.1].map((x) => at(sph(0.052, 10, 8), [x, 0.07, 0.205], [0, 0, x > 0 ? 0.4 : -0.4], [1.3, 0.8, 0.7]))), 'eyeRed', head, { shadow: false });
  const leg = () => [at(cyl(0.1, 0.06, 0.46, 8), [0, -0.2, -0.03], [0.2, 0, 0]), at(cyl(0.055, 0.04, 0.42, 8), [0, -0.57, -0.02], [-0.18, 0, 0]), at(sph(1, 8, 6), [0, -0.77, 0.05], [0, 0, 0], [0.075, 0.05, 0.12])];
  const legs = [[-0.24, 0.48], [0.24, 0.48], [-0.2, -0.5], [0.2, -0.5]].map(([x, z]) => limb(body, 'aswLeg', 'furBlack', [x, 0.82, z], leg));
  return finalize(g, { body, torso, head, eyes, legs });
}

function makeMaDa() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  mesh(bake('madaRobe', () => [at(reshape(lathe([[0.1, 1.6], [0.26, 1.5], [0.25, 1.2], [0.24, 0.85], [0.3, 0.4], [0.44, 0.05]], 44), (v) => {
    const a = Math.atan2(v.z, v.x), low = Math.max(0, 1 - v.y / 1.2);
    v.x *= 1 + low * 0.16 * sin(a * 11); v.z *= (1 + low * 0.16 * sin(a * 11)) * 0.86;
    if (v.y < 0.2) v.y += 0.1 * sin(a * 17); // ujung kain meneteskan air
  }))]), 'clothWet', body);
  const { head, hair } = ghostHead(body, 'mada', { skin: 'skinWet', eye: 'glowBlue', p: [0, 1.9, 0.03], hairLen: 1.2 });
  // helai rambut basah menempel di wajah
  mesh(bake('madaBangs', () => [-0.17, -0.02, 0.19].map((x, i) => at(tube([[x * 0.7, 0.27, 0.12], [x, 0.1, 0.25], [x * 1.1, -0.18 - i * 0.05, 0.255]], 0.026, 10)))), 'hair', head);
  mesh(bake('madaDrops', () => [...Array(12)].map((_, i) => at(sph(0.026, 8, 6), [cos(i * 2.4) * (0.27 + (i % 3) * 0.04), 0.35 + (i % 6) * 0.2, sin(i * 2.4) * 0.27], [0, 0, 0], [1, 1.7, 1]))), 'waterStill', body, { shadow: false });
  const arm = () => [at(cyl(0.055, 0.045, 0.62, 10), [0, -0.3, 0]), at(sph(0.068, 10, 8), [0, -0.63, 0], [0, 0, 0], [0.85, 1.3, 0.55])];
  const armL = limb(body, 'madaArm', 'skinWet', [-0.27, 1.45, 0.02], arm), armR = limb(body, 'madaArm', 'skinWet', [0.27, 1.45, 0.02], arm);
  return finalize(g, { body, head, hair, armL, armR });
}

function makeHantuRaya() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  const torso = pivot(body, [0, 1.0, 0]);
  mesh(bake('rayaTorso', () => furry([[[0, 0.2, 0], [0.56, 0.52, 0.46]], [[0, 0.98, 0.04], [0.92, 0.6, 0.58]], [[0, 1.4, -0.12], [0.6, 0.34, 0.42]]], 120, 91)), 'furBlack', torso);
  const head = pivot(torso, [0, 1.62, 0.32]);
  mesh(bake('rayaHead', () => furry([[[0, 0.06, 0], [0.4, 0.44, 0.37]]], 70, 97)), 'furBlack', head);
  mesh(bake('rayaBrow', () => [at(sph(1, 16, 12), [0, -0.12, 0.27], [0, 0, 0], [0.26, 0.2, 0.18]), at(box(0.3, 0.09, 0.14), [-0.15, 0.26, 0.31], [0.2, 0, -0.3]), at(box(0.3, 0.09, 0.14), [0.15, 0.26, 0.31], [0.2, 0, 0.3])]), 'skinDark', head);
  mesh(bake('rayaHorn', () => [
    ...[-1, 1].map((k) => at(tube([[k * 0.24, 0.36, 0], [k * 0.38, 0.52, 0.03], [k * 0.38, 0.7, 0.1]], 0.05, 10))), ...[-1, 1].map((k) => at(cone(0.05, 0.16, 7), [k * 0.375, 0.77, 0.13], [0.35, 0, 0])),
    ...[-0.12, 0.12].map((x) => at(cone(0.042, 0.2, 7), [x, -0.17, 0.44])),
  ]), 'fang', head);
  const eyes = mesh(bake('rayaEyes', () => [-0.16, 0.16].map((x) => at(sph(0.092, 12, 10), [x, 0.12, 0.355], [0, 0, x > 0 ? 0.35 : -0.35], [1.25, 0.75, 0.6]))), 'eyeAmber', head, { shadow: false });
  mesh(bake('rayaPupil', () => [-0.155, 0.155].map((x) => at(sph(0.045, 10, 8), [x, 0.12, 0.405]))), 'eyeRed', head, { shadow: false });
  const arm = () => furry([[[0, -0.42, 0], [0.27, 0.56, 0.27]], [[0, -1.12, 0.08], [0.25, 0.48, 0.25]]], 50, 103);
  const claw = () => [at(sph(0.21, 12, 10), [0, -1.58, 0.12]), ...[-1, 0, 1].map((k) => at(cone(0.045, 0.28, 6), [k * 0.11, -1.8, 0.2], [PI - 0.3, 0, 0]))];
  const [armL, armR] = [-1, 1].map((s) => {
    const j = limb(torso, 'rayaArm', 'furBlack', [s * 0.92, 1.16, 0.05], arm);
    mesh(bake('rayaClaw', claw), 'skinDark', j);
    j.rotation.z = s * 0.14;
    return j;
  });
  const leg = () => [...furry([[[0, -0.42, 0], [0.31, 0.54, 0.32]]], 50, 107), at(sph(1, 12, 10), [0, -0.87, 0.12], [0, 0, 0], [0.28, 0.13, 0.42])];
  const legL = limb(body, 'rayaLeg', 'furBlack', [-0.36, 1.0, 0], leg), legR = limb(body, 'rayaLeg', 'furBlack', [0.36, 1.0, 0], leg);
  return finalize(g, { body, torso, head, eyes, armL, armR, legL, legR });
}

const UNIT_FACTORY = { melati: makeMelati, bambu: makeBambu, bawang: makeBawang, kendi: makeKendi, petasan: makePetasan };
const GHOST_FACTORY = { pocong: makePocong, tuyul: makeTuyul, kuntilanak: makeKuntilanak, genderuwo: makeGenderuwo, banaspati: createBanaspatiModel, lampor: createLamporModel, kolorijo: createKolorIjoModel, palasik: createPalasikModel, krasue: makeKrasue, penanggal: makePenanggal, manananggal: makeManananggal, maenak: makeMaeNak, phipop: makePhiPop, aswang: makeAswang, mada: makeMaDa, hanturaya: makeHantuRaya };
export const createUnit = (type) => UNIT_FACTORY[type]();
export const createGhost = (type) => GHOST_FACTORY[type]();

// ---------- Proyektil & bola energi (memakai material bersama) ----------
// level: tingkat Ustad, hanya dipakai Api Doa (sumbu +Z = arah terbang)
export function createProjectile(type, level = 1) {
  const g = new THREE.Group();
  if (type === 'bambu') mesh(bake('dart', () => [at(cone(0.1, 0.42, 8), [0.42, 0, 0], [0, 0, -PI / 2]), at(cyl(0.1, 0.09, 0.5, 8), [-0.02, 0, 0], [0, 0, PI / 2])]), 'bamboo', g);
  else if (type === 'doa') {
    // lidah api: bola yang ditarik memanjang ke belakang
    const tongue = (r, tail) => reshape(sph(r, 16, 12), (v) => { if (v.z < 0) { const k = -v.z / r; v.z *= 1 + tail * k; v.x *= 1 - 0.55 * k * k; v.y *= 1 - 0.55 * k * k; } });
    mesh(bake('doaCore', () => [at(sph(0.12, 16, 12))]), 'doaCore', g, { shadow: false });
    g.userData.flames = [mesh(bake('doaInner', () => [at(tongue(0.27, 1.5))]), `flame${Math.min(3, level)}`, g, { shadow: false })];
    if (level > 1) g.userData.flames.push(mesh(bake('doaOuter', () => [at(tongue(0.38, 2.1))]), level > 2 ? 'flameBlue' : 'flame1', g, { shadow: false }));
  } else mesh(bake('waterball', () => [at(sph(0.23, 16, 12))]), 'water', g, { shadow: false });
  return g;
}

export function createOrb() {
  const g = new THREE.Group();
  mesh(bake('orbCore', () => [at(sph(0.2, 16, 12))]), 'orbCore', g, { shadow: false });
  mesh(bake('orbHalo', () => [at(sph(0.42, 16, 12))]), 'orbHalo', g, { shadow: false });
  const petals = mesh(bake('orbPetals', () => flowerGeo(5, 0.44)), 'petal', g, { shadow: false });
  // bidang sentuh lebih besar dari bola agar mudah diklik di layar kecil
  const hit = new THREE.Mesh(bake('orbHit', () => [at(sph(0.85, 8, 6))]), hitMat);
  g.add(hit);
  g.userData = { petals, hit };
  return g;
}

// ---------- Lingkungan ----------
function seeded(seed) { let n = seed; return () => (n = (n * 16807) % 2147483647) / 2147483647; }

function instanced(geo, material, matrices, parent, shadow = true) {
  const m = new THREE.InstancedMesh(geo, mat(material), matrices.length);
  matrices.forEach((x, i) => m.setMatrixAt(i, x));
  m.castShadow = shadow; m.receiveShadow = true;
  parent.add(m);
  return m;
}
const matrix = (p, r = [0, 0, 0], s = [1, 1, 1]) => {
  dummy.position.set(...p); dummy.rotation.set(...r); dummy.scale.set(...s); dummy.updateMatrix();
  return dummy.matrix.clone();
};

function makeHouse(parent) {
  const g = pivot(parent, [-13.6, 0, 0]);
  const W = 5.4, D = 11.6, H = 3.5;
  mesh(bake('houseStone', () => [at(box(W + 0.5, 0.45, D + 0.5), [0, 0.2, 0]), at(box(1.1, 0.5, 4.3), [W / 2 + 0.7, 0.24, 0])]), 'stone', g);
  mesh(bake('houseFloor', () => [at(box(W, 0.12, D), [0, 0.48, 0])]), 'wood', g);
  mesh(bake('housePillars', () => {
    const l = [];
    for (const z of [-5.3, -1.9, 1.9, 5.3]) {
      l.push(at(cyl(0.15, 0.18, H, 10), [W / 2 - 0.3, 0.5 + H / 2, z]), at(box(0.5, 0.22, 0.5), [W / 2 - 0.3, 0.62, z]));
      l.push(at(box(0.9, 0.14, 0.14), [W / 2 - 0.55, 3.55, z], [0, 0, -0.7]));
    }
    l.push(at(box(0.22, 0.24, D), [W / 2 - 0.3, H + 0.42, 0]), at(box(0.12, 0.1, 3.2), [W / 2 - 0.3, 1.45, -3.6]), at(box(0.12, 0.1, 3.2), [W / 2 - 0.3, 1.45, 3.6]));
    for (const s of [-1, 1]) for (let i = 0; i < 8; i++) l.push(at(cyl(0.04, 0.04, 0.9, 6), [W / 2 - 0.3, 1.0, s * (2.25 + i * 0.4)]));
    return l;
  }), 'woodDark', g);
  mesh(bake('houseWall', () => [at(box(0.18, H, D - 0.4), [-0.4, 0.5 + H / 2, 0]), at(box(2.2, H, 0.18), [-1.5, 0.5 + H / 2, D / 2 - 0.2]), at(box(2.2, H, 0.18), [-1.5, 0.5 + H / 2, -D / 2 + 0.2])]), 'wood', g);
  mesh(bake('houseDoor', () => [at(box(0.1, 2.5, 1.7), [-0.27, 1.8, 0]), at(box(0.1, 1.2, 1.3), [-0.27, 2.2, -3.6]), at(box(0.1, 1.2, 1.3), [-0.27, 2.2, 3.6])]), 'bambooDry', g);
  // atap limasan bertingkat dua
  const roof = (w, d, y0, y1, top) => {
    const a = w / 2, b = d / 2, c = a * top, e = b - (a - c);
    const v = [[-a, y0, -b], [a, y0, -b], [a, y0, b], [-a, y0, b], [-c, y1, -e], [c, y1, -e], [c, y1, e], [-c, y1, e]];
    const geo = new THREE.BufferGeometry(), pos = [], uv = [];
    for (const [i, j, k, l] of [[1, 2, 6, 5], [3, 0, 4, 7], [2, 3, 7, 6], [0, 1, 5, 4]]) {
      const len = Math.hypot(v[j][0] - v[i][0], v[j][2] - v[i][2]) / 5;
      for (const [q, U, V] of [[i, 0, 0], [l, 0.1, 1], [k, 0.9, 1], [i, 0, 0], [k, 0.9, 1], [j, 1, 0]]) { pos.push(...v[q]); uv.push(U * len, V); }
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals();
    return geo;
  };
  mesh(bake('houseRoof', () => [roof(7.4, 13.4, 3.75, 4.75, 0.52), roof(3.9, 9.9, 4.7, 6.5, 0.06)].map((x) => { x.computeVertexNormals(); return at(x); })), 'roof', g);
  mesh(bake('houseRidge', () => [at(cyl(0.13, 0.13, 6.4, 8), [0, 6.52, 0], [PI / 2, 0, 0]), at(cone(0.16, 0.7, 8), [0, 6.8, -3.2], [-0.5, 0, 0]), at(cone(0.16, 0.7, 8), [0, 6.8, 3.2], [0.5, 0, 0])]), 'woodDark', g);

  const lanterns = [-3.4, 3.4].map((z) => {
    const l = pivot(g, [W / 2 + 0.55, 3.45, z]);
    mesh(bake('lampFrame', () => [
      at(cyl(0.015, 0.015, 0.5, 5), [0, 0.5, 0]), at(cone(0.3, 0.22, 6), [0, 0.28, 0]), at(cyl(0.2, 0.23, 0.06, 6), [0, -0.27, 0]),
      ...[0, 1, 2, 3, 4, 5].map((i) => at(cyl(0.016, 0.016, 0.46, 4), [cos((i * PI) / 3) * 0.2, -0.03, sin((i * PI) / 3) * 0.2])),
    ]), 'woodDark', l, { shadow: false });
    const flame = mesh(bake('lampFlame', () => [at(sph(0.13, 12, 10), [0, -0.04, 0], [0, 0, 0], [1, 1.35, 1])]), mat('lamp').clone(), l, { shadow: false });
    const light = new THREE.PointLight(0xff9a45, 38, 13, 1.7);
    light.position.set(0.3, -0.1, 0);
    l.add(light);
    return { group: l, flame, light, seed: z };
  });
  return lanterns;
}

function makeTrees(parent) {
  const banana = (x, z, s, rot) => {
    const g = pivot(parent, [x, 0, z]);
    g.scale.setScalar(s); g.rotation.y = rot;
    mesh(bake('bananaTrunk', () => [at(cyl(0.2, 0.32, 3, 10), [0, 1.5, 0]), at(cyl(0.13, 0.2, 0.7, 10), [0, 3.3, 0])]), 'bambooDry', g);
    const crown = pivot(g, [0, 3.4, 0]);
    mesh(bake('bananaLeaf', () => [...Array(9)].map((_, i) => at(leaf(0.95, 3, 1.05), [0, 0, 0], [0.25 + (i % 3) * 0.28, i * 2.4, 0]))), 'leaf', crown);
    return crown;
  };
  const sway = [banana(-8.6, -8.4, 1, 0), banana(-5.9, -9.6, 1.25, 1.2), banana(9.6, -8.6, 1.1, 2.4), banana(12.6, -7.2, 0.85, 0.7), banana(15.6, 4.6, 1.1, 4)];

  // pohon beringin tua dengan akar gantung
  const b = pivot(parent, [2.4, 0, -12.2]);
  mesh(bake('beringinTrunk', () => {
    const l = [at(cyl(1.0, 1.7, 5, 14), [0, 2.5, 0])];
    for (let i = 0; i < 9; i++) { const a = (i / 9) * PI * 2; l.push(at(tube([[cos(a) * 0.7, 3, sin(a) * 0.7], [cos(a) * 1.3, 1, sin(a) * 1.3], [cos(a) * 2.4, 0, sin(a) * 2.4]], 0.24, 8))); }
    for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 1.8 + (i % 6) * 0.55, len = 2 + (i % 5) * 0.7; l.push(at(cyl(0.035, 0.02, len, 5), [cos(a) * r, 5.7 - len / 2, sin(a) * r])); }
    return l;
  }), 'bark', b);
  mesh(bake('beringinCrown', () => {
    const rnd = seeded(77), l = [];
    for (let i = 0; i < 15; i++) {
      const a = i * 2.4, r = i ? 1.4 + (i % 4) * 0.95 : 0, s = 1.6 + rnd() * 1.1;
      const ph = rnd() * 9;
      l.push(at(reshape(sph(1, 26, 18), (v) => v.multiplyScalar(1 + 0.13 * sin(v.x * 9 + ph) * cos(v.y * 8) + 0.09 * sin(v.z * 13 + ph))), [cos(a) * r, 6.6 + rnd() * 2, sin(a) * r], [0, 0, 0], [s, s * 0.72, s]));
    }
    return l;
  }), 'leafDark', b);
  return sway;
}

function makeFence(parent) {
  const poles = [], rnd = seeded(5);
  for (let x = -10.6; x <= 10.4; x += 0.36) poles.push(matrix([x, 0.7, -6.4], [(rnd() - 0.5) * 0.08, rnd() * 3, (rnd() - 0.5) * 0.08], [1, 0.85 + rnd() * 0.35, 1]));
  instanced(bake('fencePole', () => cane(1.5, 0.085, [0, -0.75, 0], [0, 0, 0])), 'bambooDry', poles, parent);
  instanced(bake('fenceRail', () => [at(cyl(0.06, 0.06, 21, 8), [0, 0, 0], [0, 0, PI / 2])]), 'bambooDry', [0.45, 1.05].map((y) => matrix([-0.1, y, -6.28])), parent);
}

function makeFireflies(parent, count = 60) {
  const base = [], pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const front = random() < 0.3;
    base.push({ x: random() * 32 - 15, y: 0.8 + random() * 3.6, z: front ? 6 + random() * 4 : -6 - random() * 7, s: random() * 100, v: 0.25 + random() * 0.4 });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.3, map: dotTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  points.frustumCulled = false;
  parent.add(points);
  return (t) => {
    base.forEach((f, i) => {
      pos[i * 3] = f.x + sin(t * f.v + f.s) * 1.6;
      pos[i * 3 + 1] = f.y + sin(t * f.v * 1.7 + f.s * 2) * 0.6;
      pos[i * 3 + 2] = f.z + cos(t * f.v * 0.8 + f.s) * 1.3;
      const k = Math.pow(0.5 + 0.5 * sin(t * 1.6 + f.s * 5), 3) * 4;
      col[i * 3] = 0.75 * k; col[i * 3 + 1] = k; col[i * 3 + 2] = 0.25 * k;
    });
    geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true;
  };
}

export function createEnvironment() {
  const group = new THREE.Group(), rnd = seeded(2026);

  // halaman luar
  const ground = mesh(bake('ground', () => [at(new THREE.PlaneGeometry(120, 120), [0, -0.12, 0], [-PI / 2, 0, 0])]), mat('soil').clone(), group);
  for (const k of ['map', 'bumpMap', 'roughnessMap']) { ground.material[k] = ground.material[k].clone(); ground.material[k].repeat.set(26, 26); }
  ground.material.color.set(0x8c9a8a);
  ground.castShadow = false;
  mesh(bake('bed', () => [at(box(COLS * TILE + 1.3, 0.2, ROWS * TILE + 1.3), [0, -0.1, 0])]), 'soil', group).castShadow = false;

  // papan catur rumput 5x9
  const tiles = [[], []];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) tiles[(r + c) % 2].push(matrix([colToX(c), -0.06, rowToZ(r)], [0, (Math.floor(rnd() * 4) * PI) / 2, 0]));
  const tileGeo = bake('tile', () => [at(box(TILE * 0.985, 0.16, TILE * 0.985))]);
  instanced(tileGeo, 'grassA', tiles[0], group, false);
  instanced(tileGeo, 'grassB', tiles[1], group, false);

  // batu kali di pinggir petak
  const stones = [], hx = (COLS * TILE) / 2 + 0.45, hz = (ROWS * TILE) / 2 + 0.45;
  const stone = (x, z) => { const s = 0.16 + rnd() * 0.18; stones.push(matrix([x + (rnd() - 0.5) * 0.25, 0.02, z + (rnd() - 0.5) * 0.25], [rnd() * 6, rnd() * 6, rnd() * 6], [s * 1.35, s * 0.8, s])); };
  for (let x = -hx; x <= hx; x += 0.42) { stone(x, -hz); stone(x, hz); }
  for (let z = -hz; z <= hz; z += 0.5) if (Math.abs(z) > 1.4) stone(-hx, z);
  for (let i = 0; i < 40; i++) { const a = rnd() * PI * 2, d = 9 + rnd() * 9; stone(cos(a) * d * 1.35, sin(a) * d); }
  instanced(bake('riverStone', () => [at(new THREE.IcosahedronGeometry(1, 2))]), 'stone', stones, group);

  // jumput rumput liar di luar petak
  const tufts = [];
  while (tufts.length < 170) {
    const x = rnd() * 42 - 20, z = rnd() * 28 - 15;
    if ((Math.abs(x) < hx + 0.4 && Math.abs(z) < hz + 0.4) || (x < -10 && Math.abs(z) < 7)) continue;
    const s = 0.6 + rnd() * 0.9;
    tufts.push(matrix([x, -0.12, z], [0, rnd() * 6, 0], [s, s, s]));
  }
  instanced(bake('tuft', () => [0, 1, 2, 3, 4, 5, 6].map((i) => at(leaf(0.08, 0.55, 0.7, 2, 4), [0, 0, 0], [0.15, i * 0.9, 0]))), 'leafDark', tufts, group, false);

  // nisan tua di sisi kedatangan hantu
  const graves = [[12.6, -4.2], [14.2, -1.6], [12.9, 1.2], [14.8, 3.6], [16.6, -3.6], [16.9, 1]].map(([x, z]) => matrix([x, -0.12, z], [(rnd() - 0.5) * 0.25, -0.9 + rnd() * 0.5, (rnd() - 0.5) * 0.3]));
  instanced(bake('nisan', () => [at(box(0.7, 0.85, 0.2), [0, 0.42, 0]), at(cyl(0.35, 0.35, 0.2, 18), [0, 0.85, 0], [PI / 2, 0, 0]), at(box(0.95, 0.16, 0.45), [0, 0.06, 0])]), 'stone', graves, group);

  makeFence(group);
  const lanterns = makeHouse(group), sway = makeTrees(group), flies = makeFireflies(group);

  const moon = mesh(bake('moon', () => [at(sph(3.2, 24, 18))]), new THREE.MeshBasicMaterial({ color: 0xb9c4d4, fog: false }), group, { shadow: false, p: [18, 26, -62] });
  moon.receiveShadow = false;

  return {
    group, lanterns,
    update(t) {
      flies(t);
      sway.forEach((c, i) => { c.rotation.z = sin(t * 0.7 + i * 1.7) * 0.04; c.rotation.x = cos(t * 0.5 + i) * 0.03; });
      lanterns.forEach((l) => {
        const f = 0.88 + 0.08 * sin(t * 9 + l.seed) + 0.06 * sin(t * 23 + l.seed * 3);
        l.light.intensity = 38 * f; l.flame.material.emissiveIntensity = 5 * f;
        l.group.rotation.x = sin(t * 0.9 + l.seed) * 0.05;
      });
    },
  };
}
