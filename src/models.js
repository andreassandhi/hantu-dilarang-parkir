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
const soft = (color, lift = 0.1, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, emissive: new THREE.Color(color).multiplyScalar(lift), ...o });
const aura = (color, opacity) => new THREE.SpriteMaterial({ map: dotTexture(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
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
  skinTuyul: () => std(null, { color: 0xaebfa6, roughness: 0.45, emissive: 0x11130f }),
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
  wing: () => soft(0x8d6873, 0.14, { side: THREE.DoubleSide }),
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
  skinWet: () => std(null, { color: 0x9cc4bc, roughness: 0.25, metalness: 0.05, emissive: 0x0f1a18 }),
  clothWet: () => std('cloth', { side: THREE.DoubleSide, bumpScale: 3, color: 0x8aa39c, roughness: 0.45 }),
  rags: () => std('cloth', { side: THREE.DoubleSide, bumpScale: 3, color: 0x5c2f30 }),
  furBlack: () => std('fur', { bumpScale: 5, color: 0x8a7f8c, emissive: 0x07050a }),
  eyeAmber: () => glow(0xffb21e, 5, 0x1a0c00),
  glowBlue: () => glow(0x7fd0ff, 1.6, 0x06141c),
  fireCore: () => glow(0xff5a0c, 3.2, 0x401000),
  fireTip: () => glow(0xff8a1c, 1.9, 0x401800),
  greenCloth: () => std('cloth', { side: THREE.DoubleSide, bumpScale: 4, color: 0x3fa56c }),
  skinIjo: () => std(null, { color: 0x6cab4e, roughness: 0.6, emissive: 0x0c1608 }),
  shortsIjo: () => std('linen', { side: THREE.DoubleSide, color: 0x3fd433 }),
  eyeYellow: () => glow(0xffe04a, 1.5, 0x1a1400),
  robeDark: () => std('cloth', { side: THREE.DoubleSide, bumpScale: 4, color: 0x55405c }),
  clothMinang: () => std('linen', { side: THREE.DoubleSide, bumpScale: 3, color: 0x8c2436 }),
  // ---------- Warna datar hantu chibi (emissive tipis agar terbaca di malam hari) ----------
  skinPeach: () => soft(0xf2c3a2), skinGhost: () => soft(0xcfd3da), skinDirty: () => soft(0xcfa88c), skinOgre: () => soft(0x8a6253),
  skinDemon: () => soft(0x55556a, 0.16), skinWolf: () => soft(0x5a4f55, 0.12),
  shroud: () => soft(0xece6d6, 0.07, { side: THREE.DoubleSide }), shroudShade: () => soft(0xc9bfa8, 0.07),
  gown: () => soft(0xeef2f6, 0.1, { side: THREE.DoubleSide }), blouse: () => soft(0xe6d3ab, 0.08, { side: THREE.DoubleSide }),
  linenCream: () => soft(0xd9c49c, 0.08), ragsTan: () => soft(0xa98c66, 0.08, { side: THREE.DoubleSide }),
  sabai: () => soft(0xb33a2c, 0.12, { side: THREE.DoubleSide }), sarongRed: () => soft(0x9c4030, 0.1, { side: THREE.DoubleSide }),
  sarongOlive: () => soft(0x5d5240, 0.1, { side: THREE.DoubleSide }), keranda: () => soft(0x2f9150, 0.16, { side: THREE.DoubleSide }),
  batik: () => soft(0xc09050, 0.1), batikDark: () => soft(0x4a2c16), armour: () => soft(0x6a5242, 0.1, { metalness: 0.35, roughness: 0.5, side: THREE.DoubleSide }),
  horn: () => soft(0x8a7a5c, 0.1), iron: () => soft(0x9a9aa4, 0.06, { metalness: 0.5, roughness: 0.4 }),
  woodWarm: () => soft(0x8a5a34, 0.07), ropeTan: () => soft(0xd8b477), goldBright: () => soft(0xf0bb3c, 0.28, { metalness: 0.3, roughness: 0.4 }),
  inkHair: () => soft(0x221c22, 0.05, { roughness: 0.55, side: THREE.DoubleSide }), hairTeal: () => soft(0x3f6f78, 0.14, { roughness: 0.4, side: THREE.DoubleSide }),
  hairIjo: () => soft(0x2b6a34, 0.14, { side: THREE.DoubleSide }), furDusk: () => soft(0x3a3440, 0.14, { roughness: 0.95 }), furWolf: () => soft(0x49414c, 0.12, { roughness: 0.95 }),
  irisGrey: () => soft(0x2c2830, 0.05, { roughness: 0.25 }), irisBrown: () => soft(0x4a2512, 0.15, { roughness: 0.25 }), irisTeal: () => soft(0x1f5868, 0.3, { roughness: 0.25 }),
  mouthInk: () => soft(0x4a1418, 0.05), tongue: () => soft(0xd4646a), blush: () => soft(0xee8a86, 0.18), earPink: () => soft(0x9a5a62),
  glint: () => soft(0xffffff, 0.9), eyeStare: () => soft(0xf2eee2, 0.5), voidInk: () => soft(0x241420, 0.05),
  petalCream: () => soft(0xfdf0c4, 0.3), petalWhite: () => soft(0xffffff, 0.3),
  organPink: () => soft(0xe8868c), organRed: () => soft(0xb3222e, 0.2), organGut: () => soft(0xd9737a), organLiver: () => soft(0x7a2e28),
  eyeMoon: () => glow(0x6e684c, 2, 0xfff6d0), eyeEmber: () => glow(0x5c0c02, 6, 0xff3a22), eyeHoney: () => glow(0x6a3c02, 5, 0xffb21e),
  banaSkin: () => glow(0xff4a06, 0.85, 0x6a2000), banaFlame: () => glow(0xff6a0a, 0.95, 0x501400), fireEye: () => glow(0xffe68a, 2.6, 0x403000), fireDeep: () => glow(0xc22a04, 1.5, 0x3a0800),
  spiritGlow: () => glow(0xffd9c4, 1.5, 0x402020), blushGlow: () => glow(0xff8a7a, 1.1, 0x200808),
  spirit: () => Object.assign(glow(0xe6c8d2, 0.55, 0x303038), { transparent: true, opacity: 0.55, depthWrite: false }),
  auraCyan: () => aura(0x8fd8e8, 0.16), auraMint: () => aura(0x7dff7a, 0.2),
  auraSmoke: () => new THREE.SpriteMaterial({ map: dotTexture(), color: 0x0a080c, transparent: true, opacity: 0.55, depthWrite: false }),
  // Varian seram-lucu
  skinDead: () => soft(0xb9c4b8, 0.1), gownDead: () => soft(0xd5dcd6, 0.09, { side: THREE.DoubleSide }),
  shroudDirty: () => soft(0xcfc6ab, 0.06, { side: THREE.DoubleSide }), ropeGrime: () => soft(0x8d7d5e, 0.06), grime: () => soft(0x9a8a64, 0.04), toothLit: () => soft(0xf4ecd0, 0.45),
  eyeSick: () => glow(0xd8ff9a, 1.6, 0x202a10), eyeBlood: () => glow(0xff2a10, 2.6, 0x200000), eyeVenom: () => glow(0x5dff5a, 1.5, 0x0a2a08),
  organPinkLit: () => soft(0x6f9a6a, 0.55), organRedLit: () => soft(0x8a3a34, 0.6), organGutLit: () => soft(0x7fae70, 0.55),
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
// Gaya chibi: kepala besar, mata bulat, warna datar. Nama bagian (armL, hair, dst.)
// dipakai animasi di game.js, jadi jangan diubah.
const FACE_HOUSE = -PI / 2 + 0.85; // sedikit menoleh ke kamera

function limb(parent, key, material, p, list) {
  const j = pivot(parent, p);
  mesh(bake(key, list), material, j);
  return j;
}

function root() {
  const g = new THREE.Group(), body = pivot(g);
  body.rotation.y = FACE_HOUSE;
  return { g, body };
}

const ball = (p, s, w = 12, h = 9) => at(sph(1, w, h), p, [0, 0, 0], s);
// batang antara dua titik (lengan, kaki, tali)
function seg(a, b, r0, r1 = r0, n = 10) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b), d = vb.clone().sub(va), len = d.length();
  const geo = cyl(r1, r0, len, n);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return at(geo, va.add(vb).multiplyScalar(0.5).toArray());
}
// Helai meruncing di sepanjang lengkungan: rambut, tanduk, api, ekor. flat < 1 memipihkan.
function lock(pts, r0, r1 = 0.004, segs = 14, flat = 1) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const geo = new THREE.TubeGeometry(curve, segs, 1, 5), p = geo.attributes.position;
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const t = Math.floor(i / 6) / segs;
    curve.getPointAt(t, c);
    v.fromBufferAttribute(p, i).sub(c).multiplyScalar(r0 + (r1 - r0) * t);
    v.z *= flat;
    p.setXYZ(i, c.x + v.x, c.y + v.y, c.z + v.z);
  }
  geo.computeVertexNormals();
  return at(geo);
}

// Kepala chibi. Semua ukuran relatif terhadap jari-jari R.
function chibiHead(parent, key, { p, R = 0.42, skin, iris = 'ink', sclera = null, brow = 'ink', browTilt = 0.1, mouth = 'smile', fangs = false, blush = true, ears = false, eye = 1, squint = 1 }) {
  const head = pivot(parent, p);
  const front = (x, y, lift = 0) => Math.sqrt(Math.max(0.02, 1 - x * x - y * y)) * R * 0.96 + lift * R; // permukaan wajah
  const on = (x, y, lift = 0) => [x * R, y * R, front(x, y, lift)];
  const ex = 0.37, ey = -0.08, er = 0.2 * eye;
  mesh(bake(`${key}Skull`, () => [
    ball([0, 0, 0], [R, R * 0.96, R * 0.96], 22, 16), ball(on(0, -0.27), [R * 0.08, R * 0.065, R * 0.07], 8, 6),
    ...(ears ? [-1, 1].map((k) => lock([[k * R * 0.9, -R * 0.05, 0], [k * R * 1.25, R * 0.05, -R * 0.05], [k * R * 1.62, R * 0.3, -R * 0.1]], R * 0.2, 0.004, 8, 0.45)) : []),
  ]), skin, head);
  const eyeAt = (k, dx, dy, lift, sx, sy) => ball(on(k * ex + dx, ey + dy, lift), [R * er * sx, R * er * sy * squint, R * er * 0.45]);
  if (sclera) mesh(bake(`${key}Sclera`, () => [-1, 1].map((k) => eyeAt(k, 0, 0, -0.01, 1.15, 1.2))), sclera, head, { shadow: false });
  mesh(bake(`${key}Eyes`, () => [-1, 1].map((k) => eyeAt(k, 0, 0, 0.03, sclera ? 0.68 : 1, sclera ? 0.74 : 1.14))), iris, head, { shadow: false });
  mesh(bake(`${key}Glint`, () => [-1, 1].map((k) => ball(on(k * ex + 0.06, ey + 0.07, 0.125), [R * 0.048, R * 0.048, R * 0.03], 8, 6))), 'glint', head, { shadow: false });
  mesh(bake(`${key}Brow`, () => [-1, 1].map((k) => seg(on(k * 0.18, 0.2 - browTilt * 0.5, 0.06), on(k * 0.56, 0.2 + browTilt * 0.5, 0.06), R * 0.035, R * 0.02, 6))), brow, head, { shadow: false });
  mesh(bake(`${key}Mouth`, () => {
    if (mouth === 'open') return [ball(on(0, -0.5, -0.01), [R * 0.2, R * 0.17, R * 0.1])];
    const dir = mouth === 'frown' ? 1 : -1;
    return [at(tor(R * 0.13, R * 0.025, 14, PI * 0.8), on(0, -0.48 - dir * 0.07, 0.035), [0, 0, dir < 0 ? PI * 1.1 : PI * 0.1])];
  }), 'mouthInk', head, { shadow: false });
  if (mouth === 'open') mesh(bake(`${key}Tongue`, () => [ball(on(0, -0.57, 0.055), [R * 0.11, R * 0.06, R * 0.04])]), 'tongue', head, { shadow: false });
  if (fangs) mesh(bake(`${key}Fang`, () => [-1, 1].map((k) => at(cone(R * 0.045, R * 0.17, 7), on(k * 0.11, -0.52, 0.1), [PI, 0, 0]))), 'fang', head, { shadow: false });
  if (blush) mesh(bake(`${key}Blush`, () => [-1, 1].map((k) => ball(on(k * 0.6, -0.34, -0.005), [R * 0.11, R * 0.065, R * 0.04]))), 'blush', head, { shadow: false });
  return head;
}

// Rambut: tempurung, poni, dan helai panjang yang meruncing. wild menambah jambul acak.
function chibiHair(head, key, { R = 0.42, len = 1, material = 'inkHair', bangs = true, wild = 0, side = 1 }) {
  const hair = pivot(head, [0, 0, 0]);
  mesh(bake(`${key}Hair`, () => {
    const l = [at(new THREE.SphereGeometry(R * 1.09, 20, 8, 0, PI * 2, 0, 1.0), [0, 0.01, -0.02], [-0.22, 0, 0]),
      at(new THREE.SphereGeometry(R * 1.08, 20, 10, PI * 0.9, PI * 1.2, 0.2, 2.2), [0, 0, -0.04])]; // setengah bola belakang
    if (bangs) for (const [x0, x1, y1] of [[-0.05, -0.75, 0.18], [0.02, -0.38, 0.34], [-0.02, 0.42, 0.3], [0.06, 0.8, 0.14]]) l.push(lock([[x0 * R, R * 1.02, R * 0.4], [(x0 + x1) * R * 0.5, R * 0.68, R * 0.92], [x1 * R, y1 * R, R * 0.98]], R * 0.24, 0.006, 12, 0.45));
    for (const k of [-1, 1]) l.push(lock([[k * R * 0.82, R * 0.5, R * 0.3], [k * R * 1.08, -R * 0.2, R * 0.42], [k * R * 0.98, -R * 0.9 * side, R * 0.4]], R * 0.2, 0.006, 12, 0.6));
    if (len > 0.5) l.push(lock([[0, R * 0.1, -R * 0.62], [0, -len * 0.45, -R * 0.82], [0, -len * 0.92, -R * 0.66]], R * 1.12, R * 0.5, 16, 0.38));
    if (len > 0) for (let i = 0; i < 11; i++) {
      const a = PI * 1.02 + (i / 10) * PI * 0.96, x = cos(a) * R, z = sin(a) * R, L = len * (0.85 + 0.2 * sin(i * 4.3)), w = (0.05 + wild) * sin(i * 2.7);
      l.push(lock([[x * 0.9, R * 0.15, z * 0.9], [x * 1.18 + w, -L * 0.35, z * 1.1], [x * 1.25 - w, -L * 0.7, z * 1.05], [x * 1.02 + w, -L, z * 0.95]], R * 0.36, 0.035, 16, 0.6));
    }
    if (wild) for (let i = 0; i < 12; i++) {
      const a = i * 2.4, x = cos(a) * R, z = sin(a) * R * 0.6 - R * 0.35;
      l.push(lock([[x * 0.7, R * 0.75, z * 0.7], [x * 1.15, R * 1.15, z], [x * 1.55, R * (0.95 + 0.4 * sin(i)), z * 1.1]], R * 0.2, 0.004, 10, 0.6));
    }
    return l;
  }), material, hair);
  return hair;
}

function flower(parent, key, p, r, petal = 'petalCream') {
  const f = pivot(parent, p);
  mesh(bake(`${key}Petals`, () => [0, 1, 2, 3, 4].map((i) => { const a = (i / 5) * PI * 2 + PI / 2; return at(sph(1, 10, 8), [cos(a) * r * 0.55, sin(a) * r * 0.55, 0], [0, 0, a], [r * 0.55, r * 0.34, r * 0.18]); })), petal, f, { shadow: false });
  mesh(bake(`${key}Core`, () => [ball([0, 0, r * 0.18], [r * 0.24, r * 0.24, r * 0.16], 8, 6)]), 'goldBright', f, { shadow: false });
  return f;
}

// Gaun/kain dari profil putar; tatter membuat ujung bawah compang-camping.
function skirt(pts, { depth = 0.85, tatter = 0, waves = 0.05 } = {}) {
  const low = pts[pts.length - 1][1], top = pts[0][1];
  return at(reshape(lathe(pts, 30), (v) => {
    const a = Math.atan2(v.z, v.x), t = max0((top - v.y) / (top - low)), k = 1 + t * waves * sin(a * 8);
    v.x *= k; v.z *= k * depth;
    if (tatter && t > 0.8) v.y += tatter * ((t - 0.8) / 0.2) * (sin(a * 11) * 0.6 + sin(a * 23) * 0.4);
  }));
}
const max0 = (v) => Math.max(0, v);

const hand = (x, y, z, s = 1) => [ball([x, y, z], [0.075 * s, 0.085 * s, 0.06 * s], 10, 8), ...[-1, 0, 1].map((n) => ball([x + n * 0.042 * s, y - 0.085 * s, z + 0.012], [0.022 * s, 0.05 * s, 0.022 * s], 6, 6))];
const claws = (x, y, z, s = 1) => [ball([x, y, z], [0.085 * s, 0.085 * s, 0.07 * s], 10, 8), ...[-1, 0, 1].map((n) => at(cone(0.022 * s, 0.14 * s, 6), [x + n * 0.05 * s, y - 0.12 * s, z + 0.035], [PI - 0.3, 0, 0]))];
const foot = (x, y, z, s = 1) => [ball([x, y, z], [0.085 * s, 0.055 * s, 0.13 * s], 10, 8), ...[-1, 0, 1].map((n) => ball([x + n * 0.042 * s, y - 0.01, z + 0.12 * s], [0.026 * s, 0.026 * s, 0.03 * s], 6, 6))];

// Bagian wajah seram-lucu yang menempel di permukaan kepala chibi.
const onFace = (R) => (x, y, lift = 0) => [x * R, y * R, Math.sqrt(Math.max(0.02, 1 - x * x - y * y)) * R * 0.96 + lift * R];
// mata cekung hitam dengan titik cahaya kecil; sides memilih mata mana yang dibuat
function hollowEyes(head, key, R, glowName, { sides = [-1, 1], size = 0.27, pupil = 0.07 } = {}) {
  const on = onFace(R);
  mesh(bake(`${key}Socket`, () => sides.map((k) => at(sph(1, 14, 10), on(k * 0.38, -0.05, 0.005), [0, k * 0.35, k * 0.18], [R * size, R * size * 1.12, R * 0.09]))), 'voidInk', head, { shadow: false });
  mesh(bake(`${key}PupilEyes`, () => sides.map((k) => ball(on(k * 0.36, -0.07, 0.12), [R * pupil, R * pupil, R * 0.04], 10, 8))), glowName, head, { shadow: false });
}
// seringai lebar bergigi
function grin(head, key, R, { y = -0.5, width = 0.46 } = {}) {
  const on = onFace(R), curve = (x, dip) => on(x, y + (x / width) ** 2 * 0.2 - dip * (1 - (x / width) ** 2), 0.035);
  const xs = [-1, -0.66, -0.33, 0, 0.33, 0.66, 1].map((v) => v * width);
  const teeth = [-0.78, -0.52, -0.26, 0, 0.26, 0.52, 0.78];
  mesh(bake(`${key}Grin`, () => xs.slice(1).map((x, i) => {
    const mid = (x + xs[i]) / 2, h = 0.035 + 0.1 * (1 - (mid / width) ** 2);
    return at(sph(1, 10, 8), on(mid, y + (mid / width) ** 2 * 0.2 - h * 0.5, 0.005), [0, mid * 0.9, mid * 0.75], [R * width * 0.22, R * h, R * 0.06]);
  })), 'mouthInk', head, { shadow: false });
  mesh(bake(`${key}Teeth`, () => teeth.flatMap((v, i) => {
    const x = v * width, top = y + v * v * 0.2 - 0.025 * (1 - v * v), low = y + v * v * 0.2 - (0.035 + 0.1 * (1 - v * v)) * 0.95;
    return [at(cone(R * 0.045, R * (i % 2 ? 0.15 : 0.1), 5), on(x, top - 0.02, 0.1), [PI, 0, 0]), ...(i < 6 ? [at(cone(R * 0.03, R * 0.07, 5), on(x + width * 0.13, low + 0.005, 0.09))] : [])];
  })), 'toothLit', head, { shadow: false });
}

function makePocong() {
  const { g, body } = root();
  mesh(bake('pocongWrap', () => [
    at(lathe([[0.02, 0.03], [0.26, 0.05], [0.15, 0.2], [0.17, 0.26], [0.29, 0.5], [0.33, 0.8], [0.3, 1.04], [0.15, 1.2], [0, 1.2]], 34), [0, 0, 0], [0, 0, 0], [1, 1, 0.85]),
    // tudung kafan: bola terbuka di depan, mengelilingi wajah
    at(new THREE.SphereGeometry(0.47, 34, 24, PI / 2 + 0.95, PI * 2 - 1.9), [0, 1.63, -0.02]),
    at(new THREE.SphereGeometry(0.47, 24, 12, PI / 2 - 0.95, 1.9, 0, 0.82), [0, 1.63, -0.02]),
    at(new THREE.SphereGeometry(0.47, 24, 10, PI / 2 - 0.95, 1.9, 2.3, PI - 2.3), [0, 1.63, -0.02]),
    at(tor(0.335, 0.055, 32), [0, 1.6, 0.31], [0, 0, 0], [1, 1.08, 0.8]),
    // jambul ikatan di puncak
    at(cyl(0.07, 0.11, 0.16, 12), [0, 2.13, 0]),
    ...[0, 1, 2, 3, 4, 5].map((i) => { const a = (i / 6) * PI * 2; return lock([[0, 2.16, 0], [cos(a) * 0.1, 2.3, sin(a) * 0.07], [cos(a) * 0.22, 2.36 + 0.04 * (i % 2), sin(a) * 0.15]], 0.085, 0.01, 8, 0.6); }),
  ]), 'shroudDirty', body);
  mesh(bake('pocongTie', () => [
    ...[[0.175, 0.24], [0.325, 0.66]].map(([r, y]) => at(tor(r, 0.04, 32), [0, y, 0], [PI / 2, 0, 0], [1, 0.86, 1])),
    at(tor(0.085, 0.03, 16), [0, 2.09, 0], [PI / 2, 0, 0]),
    // simpul pita di leher
    ball([0, 1.14, 0.29], [0.07, 0.06, 0.05], 10, 8),
    ...[-1, 1].flatMap((k) => [ball([k * 0.13, 1.17, 0.27], [0.11, 0.065, 0.035], 10, 8), lock([[0, 1.13, 0.3], [k * 0.07, 1.0, 0.33], [k * 0.12, 0.9, 0.31]], 0.045, 0.015, 8, 0.4)]),
  ]), 'ropeGrime', body);
  // lengan bersedekap di balik kain
  mesh(bake('pocongArms', () => [-1, 1].flatMap((k) => [lock([[k * 0.24, 1.08, 0.05], [k * 0.34, 0.84, 0.17], [k * 0.12, 0.82 + k * 0.03, 0.3], [-k * 0.09, 0.84 + k * 0.03, 0.31]], 0.095, 0.075, 14)])), 'shroudDirty', body);
  const R = 0.39, head = pivot(body, [0, 1.61, 0.03]), on = onFace(R);
  head.rotation.z = 0.16; // kepala miring
  mesh(bake('pocongSkull', () => [ball([0, 0, 0], [R, R * 0.96, R * 0.96], 22, 16)]), 'skinDead', head);
  hollowEyes(head, 'pocong', R, 'eyeSick', { size: 0.29, pupil: 0.065 });
  mesh(bake('pocongGape', () => [at(sph(1, 12, 10), on(0.04, -0.6, -0.005), [0, 0, -0.2], [R * 0.13, R * 0.2, R * 0.07])]), 'mouthInk', head, { shadow: false });
  mesh(bake('pocongStitch', () => [[0.45, -0.38], [0.53, -0.45], [0.61, -0.52]].map(([x, y]) => seg(on(x - 0.05, y - 0.04, 0.02), on(x + 0.05, y + 0.04, 0.02), R * 0.014, R * 0.014, 5))), 'voidInk', head, { shadow: false });
  // noda tanah di kafan
  mesh(bake('pocongStain', () => [[0.17, 0.52, 0.215, 0.07, 0.11], [-0.12, 0.76, 0.265, 0.045, 0.035], [-0.07, 0.15, 0.135, 0.07, 0.045]].map(([x, y, z, w, h]) => at(sph(1, 9, 7), [x, y, z], [0, x * 2, 0.4], [w, h, 0.018]))), 'grime', body, { shadow: false });
  body.scale.set(0.94, 1.04, 0.94); // lebih jangkung
  return finalize(g, { body });
}

function makeTuyul() {
  const { g, body } = root();
  const torso = pivot(body, [0, 0.38, 0]);
  torso.rotation.x = 0.22;
  mesh(bake('tuyulBelly', () => [ball([0, 0.14, 0], [0.18, 0.23, 0.15]), ball([0, 0.04, 0.05], [0.16, 0.13, 0.12])]), 'skinTuyul', torso);
  mesh(bake('tuyulCloth', () => [at(cyl(0.18, 0.2, 0.14, 18), [0, -0.01, 0.01], [0, 0, 0], [1, 1, 0.9]), at(box(0.15, 0.22, 0.035), [0, -0.1, 0.17], [-0.12, 0, 0]), at(tor(0.18, 0.028, 24), [0, 0.07, 0.01], [PI / 2, 0, 0], [1, 0.9, 1])]), 'linenCream', torso);
  const head = chibiHead(torso, 'tuyul', { p: [0, 0.72, 0.03], R: 0.44, skin: 'skinTuyul', mouth: 'open', ears: true, blush: false, browTilt: -0.04, eye: 1.15 });
  head.rotation.x = -0.22;
  const arm = () => [seg([0, 0, 0], [0, -0.3, 0.03], 0.055, 0.04), ...hand(0, -0.34, 0.04, 0.85)];
  const leg = () => [seg([0, 0, 0], [0, -0.3, 0.02], 0.085, 0.05), ...foot(0, -0.33, 0.06, 0.95)];
  const armL = limb(torso, 'tuyulArm', 'skinTuyul', [-0.19, 0.26, 0], arm), armR = limb(torso, 'tuyulArm', 'skinTuyul', [0.19, 0.26, 0], arm);
  mesh(bake('tuyulCoin', () => [at(cyl(0.085, 0.085, 0.025, 18), [0, -0.4, 0.1], [PI / 2, 0, 0])]), 'goldBright', armL);
  const legL = limb(body, 'tuyulLeg', 'skinTuyul', [-0.11, 0.37, 0], leg), legR = limb(body, 'tuyulLeg', 'skinTuyul', [0.11, 0.37, 0], leg);
  return finalize(g, { body, torso, head, armL, armR, legL, legR });
}

function makeKuntilanak() {
  const { g, body } = root();
  const dress = mesh(bake('kuntiShroudGown', () => [skirt([[0.11, 1.38], [0.2, 1.26], [0.15, 1.05], [0.2, 0.78], [0.31, 0.42], [0.46, -0.06]], { waves: 0.12, tatter: 0.2 })]), 'gownDead', body);
  mesh(bake('kuntiNeck', () => [seg([0, 1.3, 0], [0, 1.5, 0], 0.06)]), 'skinDead', body);
  const R = 0.43, head = pivot(body, [0, 1.8, 0.02]), on = onFace(R);
  head.rotation.z = -0.2;
  mesh(bake('kuntiSkull', () => [ball([0, 0, 0], [R, R * 0.96, R * 0.96], 22, 16)]), 'skinDead', head);
  hollowEyes(head, 'kunti', R, 'eyeBlood', { sides: [1], size: 0.28, pupil: 0.085 });
  grin(head, 'kunti', R, { y: -0.48, width: 0.5 });
  const hair = chibiHair(head, 'kuntiSeram', { R, len: 1.6, bangs: false });
  mesh(bake('kuntiCurtain', () => [
    // tirai rambut menutup mata kiri sampai dada
    ...[-1, 1].map((k) => lock([[0, R * 1.02, R * 0.3], [k * R * 0.66, R * 0.8, R * 0.62], [k * R * 1.0, R * 0.22, R * 0.45]], R * 0.3, 0.02, 12, 0.5)),
    ...[[-0.04, -0.16, -0.1], [-0.14, -0.36, -0.3], [-0.24, -0.58, -0.55], [-0.3, -0.76, -0.82]].map(([x0, x1, x2], i) => lock([[x0 * R * 0.4, R * 1.0, R * 0.42], [x1 * R, R * 0.36, R * 1.02], [x2 * R, -R * 0.55, R * 1.02], [x2 * R * 1.05, -R * (1.5 + i * 0.2), R * 0.72]], R * 0.24, 0.008, 16, 0.4)),
    lock([[0.05 * R, R * 1.02, R * 0.4], [0.62 * R, R * 0.72, R * 0.8], [0.93 * R, R * 0.1, R * 0.6], [1.0 * R, -R * 0.9, R * 0.45]], R * 0.22, 0.008, 14, 0.5),
    lock([[0, R * 0.98, R * 0.45], [0.08 * R, R * 0.3, R * 1.08], [-0.02 * R, -R * 0.3, R * 1.1], [0.05 * R, -R * 1.0, R * 0.9]], R * 0.05, 0.003, 14),
  ]), 'inkHair', head);
  const arms = [-1, 1].map((s) => {
    const j = pivot(body, [s * 0.2, 1.24, 0.02]);
    mesh(bake(`kuntiTatter${s}`, () => [skirtArm(s)]), 'gownDead', j);
    mesh(bake('kuntiTalon', () => [ball([0, -0.5, 0], [0.06, 0.075, 0.045], 10, 8), ...[-1.5, -0.5, 0.5, 1.5].map((n) => lock([[n * 0.028, -0.53, 0], [n * 0.05, -0.65, 0.02], [n * 0.065, -0.77, 0.07]], 0.017, 0.002, 8))]), 'skinDead', j);
    j.rotation.set(-1.25, 0, s * 0.62);
    return j;
  });
  auraSprite(body, 'auraCyan', [0, 0.75, -0.2], 2.6);
  return finalize(g, { body, dress, hair, armL: arms[0], armR: arms[1] });
}
// lengan gaun dengan ujung robek
function skirtArm(s) {
  return at(reshape(new THREE.CylinderGeometry(0.06, 0.17, 0.48, 18, 4, true), (v) => { if (v.y < -0.2) v.y -= 0.09 * Math.abs(sin(Math.atan2(v.z, v.x) * 4)); }), [s * 0.02, -0.22, 0]);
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
      list.push(at(cone(0.05, 0.16 + rnd() * 0.12, 4), pos, [e.x, e.y, e.z]));
    }
  }
  return list;
}

// Wajah raksasa (Genderuwo dan Hantu Raya): moncong, alis tebal, mata menyala, taring bawah.
function ogreFace(head, key, { skin, fur, eye }) {
  mesh(bake(`${key}Mask`, () => [ball([0, -0.01, 0.23], [0.34, 0.33, 0.22], 20, 16), ball([0, -0.04, 0.43], [0.12, 0.085, 0.09]), ...[-1, 1].map((k) => lock([[k * 0.38, 0, 0.1], [k * 0.52, 0.08, 0.07], [k * 0.66, 0.24, 0.02]], 0.085, 0.004, 8, 0.5))]), skin, head);
  const eyes = mesh(bake(`${key}Eyes`, () => [-0.14, 0.14].map((x) => ball([x, 0.07, 0.425], [0.085, 0.06, 0.05]))), eye, head, { shadow: false });
  mesh(bake(`${key}Maw`, () => [ball([0, -0.2, 0.39], [0.19, 0.09, 0.08])]), 'mouthInk', head);
  mesh(bake(`${key}Fang`, () => [...[-1, 1].map((k) => lock([[k * 0.13, -0.27, 0.44], [k * 0.17, -0.18, 0.49], [k * 0.16, -0.07, 0.48]], 0.045, 0.003, 8)), ...[-0.07, 0, 0.07].map((x) => at(cone(0.025, 0.07, 6), [x, -0.14, 0.455], [PI, 0, 0]))]), 'fang', head);
  mesh(bake(`${key}Beard`, () => [
    ...[-1, 1].map((k) => lock([[k * 0.03, 0.14, 0.46], [k * 0.16, 0.2, 0.45], [k * 0.33, 0.21, 0.33]], 0.075, 0.012, 10, 0.6)),
    ...[-3, -2, -1, 0, 1, 2, 3].map((i) => lock([[i * 0.09, -0.27, 0.34], [i * 0.11, -0.42, 0.37], [i * 0.11, -0.56 + Math.abs(i) * 0.05, 0.32]], 0.085, 0.003, 8, 0.7)),
  ]), fur, head);
  return eyes;
}

function makeGenderuwo() {
  const { g, body } = root();
  body.scale.setScalar(0.9);
  const torso = pivot(body, [0, 0.95, 0]);
  mesh(bake('gdrBody', () => furry([[[0, 0.2, -0.02], [0.45, 0.45, 0.36]], [[0, 0.78, -0.08], [0.74, 0.5, 0.42]]], 130, 7)), 'furDusk', torso);
  mesh(bake('gdrSkin', () => [ball([0, 0.22, 0.2], [0.34, 0.36, 0.22]), ...[-1, 1].map((k) => ball([k * 0.24, 0.78, 0.26], [0.29, 0.22, 0.14]))]), 'skinOgre', torso);
  mesh(bake('gdrBatik', () => [at(cyl(0.45, 0.5, 0.3, 24, true), [0, -0.1, 0], [0, 0, 0], [1, 1, 0.86]), ...[-1, 0, 1].map((k) => at(cone(0.2, 0.44, 4), [k * 0.24, -0.34, 0.37 - Math.abs(k) * 0.07], [PI, 0, 0], [1, 1, 0.25]))]), 'batik', torso);
  mesh(bake('gdrSash', () => [at(tor(0.455, 0.045, 30), [0, 0.06, 0], [PI / 2, 0, 0], [1, 0.86, 1]), ...[-3, -2, -1, 0, 1, 2, 3].map((i) => at(box(0.028, 0.2, 0.02), [i * 0.12, -0.14, 0.43 - i * i * 0.012], [0, i * 0.2, 0.6]))]), 'batikDark', torso);
  const head = pivot(torso, [0, 1.38, 0.2]);
  mesh(bake('gdrMane', () => furry([[[0, 0.1, -0.08], [0.47, 0.45, 0.34]], [[0, -0.1, -0.2], [0.42, 0.45, 0.28]]], 90, 21)), 'furDusk', head);
  const eyes = ogreFace(head, 'gdr', { skin: 'skinOgre', fur: 'furDusk', eye: 'eyeEmber' });
  mesh(bake('gdrHorns', () => [-1, 1].map((k) => lock([[k * 0.2, 0.36, 0.2], [k * 0.29, 0.52, 0.25], [k * 0.27, 0.67, 0.27]], 0.085, 0.004, 10))), 'fang', head);
  // lengan terangkat memamerkan kepalan
  const arms = [-1, 1].map((s) => {
    const j = pivot(torso, [s * 0.68, 0.94, 0]);
    mesh(bake(`gdrArm${s}`, () => furry([[[s * 0.2, -0.02, 0], [0.34, 0.25, 0.25]], [[s * 0.44, 0.26, 0.06], [0.22, 0.34, 0.22]]], 45, 33 + s)), 'furDusk', j);
    mesh(bake(`gdrBand${s}`, () => [at(cyl(0.19, 0.17, 0.16, 18), [s * 0.44, 0.55, 0.08])]), 'batik', j);
    mesh(bake(`gdrFist${s}`, () => [ball([s * 0.43, 0.76, 0.1], [0.19, 0.18, 0.17]), ...[0, 1, 2, 3].map((i) => ball([s * 0.43 - 0.11 + i * 0.075, 0.79, 0.25], [0.045, 0.085, 0.05], 8, 6))]), 'skinOgre', j);
    return j;
  });
  const leg = () => furry([[[0, -0.34, 0], [0.24, 0.42, 0.25]]], 45, 55);
  const [legL, legR] = [-1, 1].map((s) => {
    const j = limb(body, 'gdrLeg', 'furDusk', [s * 0.27, 0.86, 0], leg);
    mesh(bake('gdrFoot', () => foot(0, -0.78, 0.1, 1.9)), 'skinOgre', j);
    return j;
  });
  return finalize(g, { body, torso, head, eyes, armL: arms[0], armR: arms[1], legL, legR });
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
  mesh(bake('banaHead', () => [ball([0, 0.08, 0], [0.35, 0.33, 0.3], 24, 18), ball([0, -0.4, -0.02], [0.17, 0.24, 0.15])]), 'banaSkin', body, { shadow: false });
  const flames = pivot(body);
  mesh(bake('banaCrown', () => [
    lock([[0, 0.3, -0.05], [-0.09, 0.62, -0.08], [0.07, 0.8, -0.1], [-0.05, 1.02, -0.14]], 0.19, 0.003, 16, 0.6),
    ...[-1, 1].flatMap((k) => [
      lock([[k * 0.22, 0.3, -0.05], [k * 0.42, 0.5, -0.08], [k * 0.4, 0.78, -0.1]], 0.13, 0.003, 12, 0.6),
      lock([[k * 0.3, 0.1, -0.08], [k * 0.52, 0.18, -0.12], [k * 0.6, 0.45, -0.16]], 0.11, 0.003, 12, 0.6),
      lock([[k * 0.28, -0.08, -0.08], [k * 0.46, -0.12, -0.14], [k * 0.56, 0.06, -0.2]], 0.09, 0.003, 10, 0.6),
    ]),
    ...[-0.12, 0.12].map((x) => lock([[x, 0.34, -0.16], [x * 2, 0.6, -0.26], [x * 1.4, 0.82, -0.36]], 0.12, 0.003, 12, 0.7)),
    lock([[0, -0.55, -0.02], [0.08, -0.76, -0.1], [-0.05, -0.9, -0.24], [0.03, -0.98, -0.42]], 0.15, 0.003, 16, 0.7),
  ]), 'banaFlame', flames, { shadow: false });
  mesh(bake('banaHorns', () => [-1, 1].map((k) => lock([[k * 0.2, 0.3, 0.14], [k * 0.34, 0.44, 0.17], [k * 0.31, 0.68, 0.16]], 0.095, 0.003, 12))), 'fireDeep', body, { shadow: false });
  mesh(bake('banaEyes', () => [-0.14, 0.14].map((x) => ball([x, 0.09, 0.295], [0.085, 0.062, 0.04]))), 'fireEye', body, { shadow: false });
  mesh(bake('banaLines', () => [
    ...[-1, 1].map((k) => seg([k * 0.03, 0.14, 0.33], [k * 0.27, 0.27, 0.27], 0.032, 0.014, 6)),
    at(tor(0.15, 0.04, 18, PI * 0.9), [0, -0.05, 0.285], [0.22, 0, PI * 1.05], [1.15, 0.85, 0.6]), ball([0, 0.0, 0.315], [0.05, 0.035, 0.03], 8, 6),
  ]), 'fireDeep', body, { shadow: false });
  mesh(bake('banaGrin', () => [ball([0, -0.13, 0.27], [0.14, 0.055, 0.05])]), 'fireEye', body, { shadow: false });
  mesh(bake('banaArms', () => [-1, 1].flatMap((k) => [lock([[k * 0.13, -0.3, 0], [k * 0.34, -0.38, 0.04], [k * 0.38, -0.58, 0.08]], 0.07, 0.05, 10), ...claws(k * 0.38, -0.62, 0.08, 0.85)])), 'banaSkin', body, { shadow: false });
  const ring = pivot(body);
  mesh(bake('banaRing', () => [...Array(14)].map((_, i) => { const a = (i / 14) * PI * 2; return at(new THREE.OctahedronGeometry(0.03 + (i % 3) * 0.013), [cos(a) * 0.7, sin(a * 3) * 0.07, sin(a) * 0.7]); })), 'fireTip', ring, { shadow: false });
  auraSprite(body, 'auraFire', [0, 0.05, -0.15], 2.3);
  return finalize(g, { body, flames, ring });
}

export function createLamporModel() {
  const g = new THREE.Group(), body = pivot(g, [0, 0.85, 0]);
  body.rotation.y = FACE_HOUSE;
  mesh(bake('lamporFrame', () => [
    ...[-0.47, 0.47].map((x) => at(cyl(0.065, 0.065, 2.6, 10), [x, -0.22, 0], [PI / 2, 0, 0])),
    ...[-0.95, 0.95].flatMap((z) => [at(box(1.0, 0.17, 0.11), [0, -0.19, z]), ...[-0.4, 0.4].map((x) => at(box(0.11, 0.62, 0.11), [x, -0.28, z]))]),
    at(box(0.82, 0.08, 1.95), [0, -0.27, 0]),
  ]), 'woodWarm', body);
  // kain penutup berkubah dengan ujung bergelombang; ornamen emas geometris (tanpa tulisan)
  const R = 0.52, dome = (a, z, lift = 0) => [sin(a) * (R + lift), 0.1 + cos(a) * (R + lift) * 1.05, z];
  const cloth = mesh(bake('lamporDrape', () => [
    at(reshape(new THREE.PlaneGeometry(1, 1, 36, 40), (v) => {
      const a = v.x * PI, z = v.y * 2.04, [x, y] = dome(a, z, 0.012 * sin(z * 11 + a * 4));
      v.set(x, y - (Math.abs(v.x) > 0.42 ? 0.07 * Math.abs(sin(z * 8)) : 0), z);
    })),
    ...[-1, 1].map((k) => at(reshape(new THREE.PlaneGeometry(1, 1, 24, 10), (v) => {
      const w = v.x * 2, top = 0.1 + Math.sqrt(max0(1 - w * w)) * R * 1.05, t = v.y + 0.5, low = 0.16 + 0.07 * sin(w * 9);
      v.set(w * R, low + (top - low) * t, (1 - t) * 0.05);
    }), [0, 0, k * 1.02], [0, k < 0 ? PI : 0, 0])),
  ]), 'keranda', body);
  mesh(bake('lamporTrim', () => [
    ...[-1, 1].flatMap((k) => [PI * 0.42, PI * 0.28].flatMap((a) => [seg(dome(k * a, -1.02, 0.02), dome(k * a, 1.02, 0.02), 0.014, 0.014, 6)])),
    ...[-1, 1].flatMap((k) => [...Array(11)].map((_, i) => at(new THREE.OctahedronGeometry(0.055), dome(k * PI * 0.35, -0.9 + i * 0.18, 0.02), [0, 0, -k * PI * 0.35], [0.3, 1, 1]))),
    ...[-1, 1].flatMap((e) => [-3, -2, -1, 0, 1, 2, 3].map((i) => at(new THREE.OctahedronGeometry(0.05), [i * 0.12, 0.33 - i * i * 0.008, e * 1.075], [0, 0, 0], [1, 1, 0.3]))),
  ]), 'goldBright', body);
  mesh(bake('lamporChain', () => [-0.55, 0.55].flatMap((z) => [...Array(21)].map((_, i) => {
    const a = -PI * 0.62 + (i / 20) * PI * 1.24;
    return at(tor(0.055, 0.016, 10), dome(a, z, 0.045), i % 2 ? [PI / 2, 0, -a] : [0, 0, -a], [1.35, 0.8, 1]);
  }))), 'iron', body);
  mesh(bake('lamporFace', () => [ball([0, 0.06, 0.72], [0.36, 0.32, 0.22])]), 'voidInk', body);
  mesh(bake('lamporEyes', () => [-0.14, 0.14].map((x) => at(sph(1, 12, 10), [x, 0.13, 0.93], [0, 0, x < 0 ? 0.35 : -0.35], [0.072, 0.095, 0.04]))), 'spiritGlow', body, { shadow: false });
  mesh(bake('lamporSmile', () => [at(tor(0.07, 0.017, 12, PI * 0.8), [0, 0.03, 0.945], [0, 0, PI * 1.1]), ...[-0.24, 0.24].map((x) => ball([x, 0.02, 0.9], [0.055, 0.028, 0.02], 8, 6))]), 'blushGlow', body, { shadow: false });
  mesh(bake('lamporSmoke', () => [
    ...[-0.3, 0, 0.3].map((x, i) => lock([[x, -0.3, 0.2], [x * 1.4, -0.55, 0.05], [x * 0.6, -0.68, -0.3], [x * 1.2, -0.62 + i * 0.05, -0.7]], 0.15, 0.003, 16, 0.6)),
  ]), 'spirit', body, { shadow: false });
  mesh(bake('lamporWisps', () => [[-0.8, 0.5, 0.2], [0.82, 0.72, -0.3], [0.78, 0.05, 0.6]].flatMap(([x, y, z]) => [ball([x, y, z], [0.085, 0.095, 0.085], 10, 8), lock([[x, y + 0.05, z], [x * 1.07, y + 0.18, z - 0.04], [x * 0.97, y + 0.3, z - 0.1]], 0.065, 0.003, 10)])), 'blushGlow', body, { shadow: false });
  auraSprite(body, 'auraRed', [0, 0.25, -0.2], 3.1);
  return finalize(g, { body, cloth });
}

export function createKolorIjoModel() {
  const { g, body } = root();
  const torso = pivot(body, [0, 0.72, 0]);
  torso.rotation.x = 0.18;
  mesh(bake('ijoBody', () => [
    ball([0, 0.12, 0], [0.22, 0.26, 0.17]), ball([0, 0.4, 0], [0.33, 0.23, 0.2]),
    ...[-1, 1].flatMap((k) => [ball([k * 0.14, 0.43, 0.14], [0.155, 0.11, 0.09]), ball([k * 0.34, 0.49, 0], [0.14, 0.14, 0.14])]),
    ...[0, 1].flatMap((j) => [-1, 1].map((k) => ball([k * 0.065, 0.23 - j * 0.11, 0.155], [0.062, 0.05, 0.035], 10, 8))),
    seg([0, 0.55, 0], [0, 0.72, 0.02], 0.1, 0.09),
  ]), 'skinIjo', torso);
  mesh(bake('ijoShorts', () => [at(cyl(0.235, 0.29, 0.27, 24, true), [0, -0.05, 0], [0, 0, 0], [1, 1, 0.82])]), 'shortsIjo', torso);
  mesh(bake('ijoBelt', () => [at(tor(0.238, 0.032, 28), [0, 0.09, 0], [PI / 2, 0, 0], [1, 0.82, 1]), ball([0, 0.08, 0.22], [0.055, 0.045, 0.04], 10, 8), ...[-1, 1].map((k) => seg([0, 0.07, 0.23], [k * 0.09, -0.1, 0.25], 0.024, 0.024, 8))]), 'ropeTan', torso);
  const head = chibiHead(torso, 'ijo', { p: [0, 1.04, 0.05], R: 0.4, skin: 'skinIjo', sclera: 'eyeWhite', brow: 'hairIjo', browTilt: 0.2, ears: true, fangs: true, blush: false, eye: 1.05 });
  head.rotation.x = -0.14;
  mesh(bake('ijoTuft', () => [
    at(new THREE.SphereGeometry(0.43, 24, 12, 0, PI * 2, 0, 0.95), [0, 0.02, -0.04], [-0.3, 0, 0]),
    at(new THREE.SphereGeometry(0.43, 20, 14, PI, PI, 0.2, 1.8), [0, 0, -0.04]),
    ...[...Array(16)].map((_, i) => { const a = i * 2.4, x = cos(a) * 0.3, z = sin(a) * 0.24 - 0.08; return lock([[x * 0.8, 0.28, z], [x * 1.25, 0.46, z - 0.03], [x * 1.55, 0.54 + 0.08 * sin(i), z - 0.14]], 0.11, 0.003, 10, 0.7); }),
    lock([[0, 0.37, 0.18], [0.02, 0.42, 0.33], [-0.03, 0.27, 0.37]], 0.11, 0.003, 10, 0.6),
  ]), 'hairIjo', head);
  mesh(bake('ijoHorns', () => [-1, 1].map((k) => lock([[k * 0.21, 0.22, 0.27], [k * 0.28, 0.36, 0.32], [k * 0.25, 0.5, 0.33]], 0.085, 0.004, 10))), 'fang', head);
  const arm = () => [seg([0, 0, 0], [0, -0.26, 0], 0.1, 0.075), seg([0, -0.26, 0], [0, -0.5, 0.05], 0.085, 0.065), ball([0, -0.57, 0.06], [0.11, 0.1, 0.1])];
  const armL = limb(torso, 'ijoArm', 'skinIjo', [-0.39, 0.47, 0], arm), armR = limb(torso, 'ijoArm', 'skinIjo', [0.39, 0.47, 0], arm);
  const leg = () => [seg([0, 0, 0], [0, -0.34, 0.04], 0.12, 0.085), seg([0, -0.34, 0.04], [0, -0.64, 0], 0.085, 0.06), ...foot(0, -0.68, 0.06, 1.15)];
  const legL = limb(body, 'ijoLeg', 'skinIjo', [-0.14, 0.73, 0], leg), legR = limb(body, 'ijoLeg', 'skinIjo', [0.14, 0.73, 0], leg);
  for (const j of [legL, legR]) mesh(bake('ijoCuff', () => [at(cyl(0.135, 0.145, 0.22, 16, true), [0, -0.12, 0.01])]), 'shortsIjo', j);
  return finalize(g, { body, torso, head, armL, armR, legL, legR });
}

// Organ kartun yang menggantung di bawah kepala melayang (Krasue, Penanggal, Palasik).
function organs(parent, key, { lungs = true } = {}) {
  const trail = pivot(parent, [0, 1.12, 0]);
  if (lungs) {
    mesh(bake('lungs', () => [-1, 1].map((k) => at(sph(1, 14, 12), [k * 0.105, -0.17, 0], [0, 0, k * 0.22], [0.095, 0.18, 0.085]))), 'organPink', trail);
    mesh(bake('heart', () => [ball([0.025, -0.2, 0.09], [0.066, 0.078, 0.05]), seg([0.02, -0.14, 0.1], [-0.02, -0.07, 0.08], 0.022), seg([0.045, -0.14, 0.1], [0.08, -0.08, 0.07], 0.019)]), 'organRed', trail);
  }
  mesh(bake(`${key}Gut`, () => [
    seg([0, 0.06, 0], [0, -0.14, 0.01], 0.038),
    at(sph(1, 14, 10), [-0.06, -0.35, 0.05], [0, 0, 0.5], [0.13, 0.072, 0.07]),
    // usus: gulungan bertumpuk lalu ekor
    lock([[-0.13, -0.45, 0], [0.13, -0.47, 0.03], [0.1, -0.54, 0.07], [-0.09, -0.54, 0.08], [-0.11, -0.61, 0.07], [0.08, -0.61, 0.09], [0.11, -0.68, 0.06], [-0.08, -0.68, 0.07], [-0.06, -0.75, 0.05], [0.05, -0.76, 0.04], [0.02, -0.86, 0.02], [0.05, -0.93, 0.02]], 0.04, 0.024, 90),
    at(tor(0.14, 0.042, 26), [0, -0.6, 0], [0, 0, 0], [1, 1.25, 0.9]),
  ]), 'organGut', trail);
  mesh(bake('liver', () => [at(sph(1, 14, 10), [0.055, -0.33, 0.06], [0, 0, -0.35], [0.11, 0.07, 0.065])]), 'organLiver', trail);
  return trail;
}

export function createPalasikModel() {
  const { g, body } = root();
  const robe = organs(body, 'palasik'); // tanpa gaun: organ menggantikannya
  const head = chibiHead(body, 'palasik', { p: [0, 1.5, 0], R: 0.42, skin: 'skinPeach', iris: 'irisGrey', browTilt: -0.03, eye: 1.12 });
  const hair = chibiHair(head, 'palasik', { R: 0.42, len: 0.82 });
  const [armL, armR] = [pivot(body), pivot(body)]; // Palasik tidak berlengan; animasi tetap butuh sendinya
  const bloom = flower(body, 'palasikJasmine', [0.52, 0.94, 0.3], 0.19);
  mesh(bake('palasikStem', () => [seg([0, -0.1, -0.02], [-0.09, -0.34, -0.02], 0.017), at(sph(1, 10, 8), [0.04, -0.23, -0.02], [0, 0, 0.5], [0.1, 0.045, 0.02]), at(sph(1, 10, 8), [-0.14, -0.2, -0.02], [0, 0, -0.6], [0.09, 0.04, 0.02])]), 'leaf', bloom);
  auraSprite(body, 'auraViolet', [0, 0.75, -0.15], 2.7);
  return finalize(g, { body, robe, head, hair, armL, armR });
}

// ---------- Hantu Asia Tenggara ----------
function makeKrasue() {
  const { g, body } = root();
  const trail = organs(body, 'krasueSeram');
  const glowing = { organPink: 'organPinkLit', organRed: 'organRedLit', organGut: 'organGutLit', organLiver: 'organRedLit' };
  trail.children.forEach((m) => { const name = Object.keys(glowing).find((n) => m.material === mat(n)); if (name) m.material = mat(glowing[name]); });
  const R = 0.42, head = pivot(body, [0, 1.5, 0]), on = onFace(R);
  mesh(bake('krasueSkull', () => [ball([0, 0, 0], [R, R * 0.96, R * 0.96], 22, 16)]), 'skinDead', head);
  mesh(bake('krasueSocket', () => [-1, 1].map((k) => at(sph(1, 14, 10), on(k * 0.38, -0.04, 0.0), [0, k * 0.35, k * 0.38], [R * 0.27, R * 0.19, R * 0.1]))), 'voidInk', head, { shadow: false });
  mesh(bake('krasueSlitEyes', () => [-1, 1].map((k) => at(sph(1, 12, 10), on(k * 0.37, -0.05, 0.09), [0, k * 0.35, k * 0.38], [R * 0.19, R * 0.1, R * 0.05]))), 'eyeVenom', head, { shadow: false });
  mesh(bake('krasueSlit', () => [-1, 1].map((k) => ball(on(k * 0.37, -0.05, 0.14), [R * 0.022, R * 0.085, R * 0.02], 8, 6))), 'voidInk', head, { shadow: false });
  grin(head, 'krasue', R, { y: -0.52, width: 0.42 });
  const hair = pivot(head, [0, 0, 0]);
  mesh(bake('krasueFloatHair', () => [
    at(new THREE.SphereGeometry(R * 1.09, 20, 8, 0, PI * 2, 0, 1.0), [0, 0.01, -0.02], [-0.22, 0, 0]),
    at(new THREE.SphereGeometry(R * 1.08, 20, 10, PI * 0.9, PI * 1.2, 0.2, 2.0), [0, 0, -0.04]),
    ...[[-0.05, -0.75, 0.2], [0.02, -0.3, 0.42], [0.0, 0.45, 0.36], [0.06, 0.8, 0.16]].map(([x0, x1, y1]) => lock([[x0 * R, R * 1.02, R * 0.4], [(x0 + x1) * R * 0.5, R * 0.72, R * 0.92], [x1 * R, y1 * R, R * 0.98]], R * 0.22, 0.006, 12, 0.45)),
    ...[-1, 1].map((k) => lock([[0, R * 1.02, R * 0.3], [k * R * 0.66, R * 0.8, R * 0.62], [k * R * 1.0, R * 0.22, R * 0.45]], R * 0.3, 0.02, 12, 0.5)),
    // helai melayang ke atas seperti di dalam air
    ...[...Array(13)].map((_, i) => {
      const a = PI * (-0.12 + (i / 12) * 1.24), x = cos(a), y = sin(a), L = R * (1.9 + 0.5 * sin(i * 3.1)), w = 0.13 * (i % 2 ? 1 : -1);
      return lock([[x * R * 0.8, y * R * 0.8, -R * 0.35], [x * L * 0.62 + w, y * L * 0.66 + 0.05, -R * 0.5], [x * L * 0.86 - w, y * L * 0.9 + 0.16, -R * 0.55], [x * L + w * 0.6, y * L + 0.34, -R * 0.45]], R * 0.24, 0.004, 18, 0.55);
    }),
  ]), 'inkHair', hair);
  auraSprite(body, 'auraMint', [0, 0.75, -0.12], 2.5);
  return finalize(g, { body, head, hair, trail });
}

function makePenanggal() {
  const { g, body } = root();
  const trail = organs(body, 'penanggal', { lungs: false });
  const head = chibiHead(body, 'penanggal', { p: [0, 1.5, 0], R: 0.42, skin: 'skinPeach', iris: 'irisBrown', browTilt: 0.14, fangs: true, eye: 1.08 });
  const hair = chibiHair(head, 'penanggal', { R: 0.42, len: 0.6, wild: 0.03 });
  // tusuk konde dan anting emas
  mesh(bake('penanggalPins', () => [
    ...[[0.62, 0.66], [0.72, 0.5], [0.75, 0.32]].flatMap(([x, y]) => [seg([0.3, 0.26, 0.28], [x, y, 0.2], 0.014), at(new THREE.OctahedronGeometry(0.045), [x, y, 0.2], [0, 0, 0], [0.8, 1.3, 0.5])]),
    ...[0, 1, 2, 3, 4].map((i) => { const a = (i / 5) * PI * 2; return ball([0.3 + cos(a) * 0.07, 0.26 + sin(a) * 0.07, 0.31], [0.042, 0.042, 0.025], 8, 6); }),
    ...[-1, 1].flatMap((k) => [ball([k * 0.415, -0.14, 0.12], [0.033, 0.033, 0.033], 8, 6), at(cone(0.062, 0.14, 8), [k * 0.425, -0.25, 0.13]), ...[-1, 0, 1].map((n) => ball([k * 0.425 + n * 0.032, -0.35, 0.13], [0.017, 0.025, 0.017], 6, 6))]),
  ]), 'goldBright', head);
  mesh(bake('penanggalGems', () => [ball([0.3, 0.26, 0.345], [0.035, 0.035, 0.02], 8, 6), ...[-1, 1].map((k) => ball([k * 0.43, -0.25, 0.19], [0.02, 0.028, 0.015], 8, 6))]), 'organRed', head);
  mesh(bake('penanggalVein', () => [-1, 1].map((k) => lock([[k * 0.07, 0.04, 0], [k * 0.2, -0.2, 0.02], [k * 0.17, -0.45, 0.01]], 0.022, 0.012, 14))), 'organRed', trail);
  const aura = auraSprite(body, 'auraRed', [0, 1.0, -0.15], 2.3);
  return finalize(g, { body, head, hair, trail, aura });
}

function makeManananggal() {
  const { g, body } = root();
  const torso = pivot(body, [0, 1.02, 0]);
  mesh(bake('mngBlouse', () => [skirt([[0.08, 0.3], [0.17, 0.24], [0.15, 0.06], [0.19, -0.12]], { tatter: 0.07, waves: 0.03 })]), 'blouse', torso);
  mesh(bake('mngWaist', () => [at(cyl(0.16, 0.13, 0.08, 20), [0, -0.13, 0], [0, 0, 0], [1, 1, 0.85])]), 'viscera', torso);
  mesh(bake('mngWisp', () => [-1, 0, 1].map((k) => lock([[k * 0.07, -0.15, 0], [k * 0.14, -0.28, 0.03], [-k * 0.06, -0.36, 0], [k * 0.05 + 0.04, -0.46, -0.04]], 0.065, 0.003, 14, 0.6))), 'spirit', torso, { shadow: false });
  const head = chibiHead(torso, 'mng', { p: [0, 0.68, 0.03], R: 0.4, skin: 'skinGhost', iris: 'irisGrey', mouth: 'open', fangs: true, ears: true, eye: 1.08 });
  const hair = chibiHair(head, 'mng', { R: 0.4, len: 0.85 });
  const arm = () => [at(cyl(0.065, 0.085, 0.16, 12), [0, -0.06, 0]), seg([0, -0.1, 0], [0, -0.44, 0], 0.04, 0.03), ...hand(0, -0.49, 0, 0.85)];
  const armL = limb(torso, 'mngArm', 'skinGhost', [-0.2, 0.2, 0.02], arm), armR = limb(torso, 'mngArm', 'skinGhost', [0.2, 0.2, 0.02], arm);
  // sayap kelelawar: selaput berlekuk ditambah tulang jari
  const bones = [[0.6, 0.6], [1.45, 0.48], [1.3, -0.18], [0.82, -0.46]];
  const membrane = () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.12); s.lineTo(...bones[0]); s.quadraticCurveTo(1.02, 0.68, ...bones[1]);
    s.quadraticCurveTo(1.15, 0.18, ...bones[2]); s.quadraticCurveTo(0.96, -0.1, ...bones[3]); s.quadraticCurveTo(0.5, -0.08, 0.28, -0.34); s.quadraticCurveTo(0.14, -0.14, 0, -0.12);
    return at(new THREE.ShapeGeometry(s, 10));
  };
  const [wingL, wingR] = [-1, 1].map((k) => {
    const w = pivot(torso, [k * 0.1, 0.18, -0.18]);
    if (k < 0) w.scale.x = -1;
    mesh(bake('mngWing', () => [membrane()]), 'wing', w);
    mesh(bake('mngBone', () => [lock([[0, 0, 0], [0.32, 0.36, 0.01], [...bones[0], 0]], 0.04, 0.026, 10), ...bones.slice(1).map(([x, y]) => lock([[...bones[0], 0], [(0.6 + x) / 2, (0.6 + y) / 2 + 0.05, 0.015], [x, y, 0]], 0.022, 0.006, 10)), at(cone(0.032, 0.17, 6), [0.6, 0.71, 0])]), 'voidInk', w);
    return w;
  });
  // bagian bawah yang ditinggalkan, mengikuti di bawah badan
  mesh(bake('mngLower', () => [skirt([[0.14, 0.42], [0.18, 0.32], [0.24, 0.02], [0.3, -0.14]], { tatter: 0.06, waves: 0.08 })]), 'sarongOlive', body);
  mesh(bake('mngSash', () => [at(tor(0.165, 0.04, 24), [0, 0.37, 0], [PI / 2, 0, 0], [1, 0.85, 1]), ball([0.14, 0.34, 0.11], [0.05, 0.045, 0.04], 8, 6), at(cone(0.11, 0.26, 4), [0.1, 0.23, 0.17], [PI, 0, 0.2], [1, 1, 0.25])]), 'batik', body);
  mesh(bake('mngStump', () => [at(cyl(0.125, 0.125, 0.02, 20), [0, 0.425, 0], [0, 0, 0], [1, 1, 0.85])]), 'viscera', body);
  mesh(bake('mngFeet', () => [-1, 1].flatMap((k) => [seg([k * 0.09, 0, 0], [k * 0.09, -0.2, 0], 0.05, 0.035), ...foot(k * 0.09, -0.22, 0.05, 0.8)])), 'skinGhost', body);
  return finalize(g, { body, torso, head, hair, armL, armR, wingL, wingR });
}

function makeMaeNak() {
  const { g, body } = root();
  mesh(bake('nakSarong', () => [skirt([[0.19, 1.0], [0.23, 0.8], [0.22, 0.45], [0.25, 0.1]], { waves: 0.03 })]), 'sarongRed', body);
  mesh(bake('nakTorso', () => [at(lathe([[0.17, 0.98], [0.15, 1.1], [0.19, 1.27], [0.17, 1.4], [0.07, 1.47], [0, 1.47]], 26), [0, 0, 0], [0, 0, 0], [1, 1, 0.8]), ...[-1, 1].flatMap((k) => foot(k * 0.09, 0.05, 0.07, 0.8))]), 'skinGhost', body);
  mesh(bake('nakSabai', () => [
    at(cyl(0.2, 0.18, 0.17, 26, true), [0, 1.23, 0], [0, 0, -0.12], [1, 1, 0.82]),
    lock([[-0.02, 1.2, 0.17], [0.13, 1.37, 0.14], [0.2, 1.45, 0.0], [0.19, 1.3, -0.15], [0.24, 0.9, -0.2], [0.3, 0.55, -0.17]], 0.075, 0.035, 24, 0.5),
  ]), 'sabai', body);
  mesh(bake('nakGold', () => [
    at(tor(0.195, 0.035, 30), [0, 1.0, 0], [PI / 2, 0, 0], [1, 0.82, 1]), at(cyl(0.252, 0.262, 0.11, 36, true), [0, 0.18, 0], [0, 0, 0], [1, 1, 0.86]),
    ...[-1, 1].map((k) => seg([k * 0.08, 1.45, 0.11], [0, 1.31, 0.19], 0.012)), at(new THREE.OctahedronGeometry(0.055), [0, 1.27, 0.2], [0, 0, 0], [1, 1, 0.45]),
  ]), 'goldBright', body);
  const head = chibiHead(body, 'nak', { p: [0, 1.83, 0.02], R: 0.41, skin: 'skinGhost', iris: 'irisGrey', browTilt: 0.03, blush: false, eye: 1.08 });
  const hair = chibiHair(head, 'nak', { R: 0.41, len: 1.15, bangs: false });
  mesh(bake('nakPart', () => [-1, 1].map((k) => lock([[k * 0.01, 0.43, 0.12], [k * 0.17, 0.33, 0.35], [k * 0.33, 0.1, 0.34], [k * 0.4, -0.2, 0.22]], 0.12, 0.02, 14, 0.5))), 'inkHair', head);
  // lengan sepanjang 1 satuan; engine menskalakan `sleeve` dan menggeser `hand` saat menyerang
  const arms = [-1, 1].map((k) => {
    const j = pivot(body, [k * 0.19, 1.36, 0.02]);
    const sleeve = mesh(bake('nakArm', () => [at(cyl(0.05, 0.035, 1, 10), [0, -0.5, 0])]), 'skinGhost', j);
    const palm = pivot(j);
    mesh(bake('nakPalm', () => hand(0, -0.04, 0, 0.9)), 'skinGhost', palm);
    return { joint: j, sleeve, hand: palm };
  });
  // buntalan kain di tangan kanan
  mesh(bake('nakBag', () => [ball([0, -0.24, 0.02], [0.14, 0.15, 0.12]), at(cone(0.07, 0.12, 8), [0, -0.09, 0.02], [PI, 0, 0]), ...[-1, 1].map((k) => at(sph(1, 8, 6), [k * 0.05, -0.04, 0.02], [0, 0, -k * 0.7], [0.03, 0.08, 0.025]))]), 'linenCream', arms[0].hand);
  return finalize(g, { body, head, hair, arms });
}

function makePhiPop() {
  const { g, body } = root();
  const torso = pivot(body, [0, 0.58, 0]);
  torso.rotation.x = 0.6; // membungkuk
  mesh(bake('popWrap', () => [skirt([[0.09, 0.44], [0.18, 0.36], [0.14, 0.1], [0.22, -0.08], [0.29, -0.3]], { tatter: 0.1, waves: 0.07 })]), 'ragsTan', torso);
  mesh(bake('popSash', () => [at(tor(0.155, 0.045, 24), [0, 0.07, 0], [PI / 2, 0, 0], [1, 0.85, 1]), ball([0.1, 0.06, 0.13], [0.055, 0.05, 0.045], 10, 8), ...[0, 1].map((i) => lock([[0.1, 0.05, 0.15], [0.18 + i * 0.06, -0.1, 0.18], [0.2 + i * 0.1, -0.28, 0.16]], 0.045, 0.02, 10, 0.4))]), 'sabai', torso);
  const head = chibiHead(torso, 'pop', { p: [0, 0.78, 0.1], R: 0.41, skin: 'skinDirty', iris: 'ink', sclera: 'eyeStare', browTilt: -0.01, mouth: 'open', fangs: true, blush: false, eye: 1.22 });
  head.rotation.x = -0.55;
  mesh(bake('popScowl', () => [-1, 1].map((k) => seg([k * 0.05, 0.035, 0.42], [k * 0.27, 0.13, 0.34], 0.026, 0.018, 6))), 'ink', head);
  const hair = chibiHair(head, 'pop', { R: 0.41, len: 0.62, wild: 0.12 });
  const arm = () => [seg([0, 0, 0], [0, -0.26, 0], 0.055, 0.042), seg([0, -0.26, 0], [0, -0.5, 0.03], 0.042, 0.032), ...claws(0, -0.56, 0.04, 0.95)];
  const leg = () => [seg([0, 0, 0], [0, -0.28, 0.04], 0.07, 0.048), seg([0, -0.28, 0.04], [0, -0.52, 0], 0.048, 0.035), ...foot(0, -0.54, 0.06, 0.9)];
  const armL = limb(torso, 'popArm', 'skinDirty', [-0.21, 0.32, 0.03], arm), armR = limb(torso, 'popArm', 'skinDirty', [0.21, 0.32, 0.03], arm);
  const legL = limb(body, 'popLeg', 'skinDirty', [-0.12, 0.58, 0], leg), legR = limb(body, 'popLeg', 'skinDirty', [0.12, 0.58, 0], leg);
  auraSprite(body, 'auraRed', [0, 0.9, -0.2], 2.0);
  return finalize(g, { body, torso, head, hair, armL, armR, legL, legR });
}

function makeAswang() {
  const { g, body } = root();
  const torso = pivot(body, [0, 0.66, 0]);
  mesh(bake('aswBody', () => furry([[[0, 0.1, 0.22], [0.31, 0.3, 0.34]], [[0, 0.02, -0.3], [0.23, 0.23, 0.38]]], 90, 61)), 'furWolf', torso);
  mesh(bake('aswTail', () => furry([[[0, 0.16, -0.72], [0.1, 0.13, 0.17]], [[0.02, 0.36, -0.86], [0.11, 0.16, 0.13]], [[0, 0.56, -0.82], [0.075, 0.13, 0.1]]], 24, 83)), 'furWolf', torso);
  const head = pivot(torso, [0, 0.42, 0.55]);
  mesh(bake('aswSkull', () => [
    ...furry([[[0, 0, 0], [0.35, 0.31, 0.28]]], 60, 71),
    ...[-1, 1].flatMap((k) => [at(cone(0.15, 0.42, 4), [k * 0.23, 0.35, -0.03], [-0.1, 0, -k * 0.32], [1, 1, 0.5]), lock([[k * 0.25, -0.02, 0.08], [k * 0.4, -0.12, 0.06], [k * 0.52, -0.15, 0]], 0.1, 0.004, 8, 0.6)]),
  ]), 'furWolf', head);
  mesh(bake('aswEarIn', () => [-1, 1].map((k) => at(cone(0.085, 0.27, 4), [k * 0.232, 0.35, 0.045], [-0.1, 0, -k * 0.32], [1, 1, 0.3]))), 'earPink', head);
  mesh(bake('aswMuzzle', () => [ball([0, -0.07, 0.27], [0.17, 0.11, 0.15]), ball([0, -0.22, 0.22], [0.13, 0.065, 0.12])]), 'skinWolf', head);
  mesh(bake('aswMaw', () => [ball([0, -0.16, 0.29], [0.125, 0.055, 0.1]), ball([0, -0.015, 0.415], [0.065, 0.045, 0.04])]), 'mouthInk', head);
  mesh(bake('aswTeeth', () => [-0.085, -0.03, 0.03, 0.085].flatMap((x, i) => [at(cone(0.018, i % 3 ? 0.055 : 0.11, 5), [x, -0.14 - (i % 3 ? 0 : 0.02), 0.385], [PI, 0, 0]), at(cone(0.015, i % 3 ? 0.045 : 0.075, 5), [x * 0.85, -0.195, 0.33])])), 'fang', head);
  const eyes = mesh(bake('aswEyes', () => [-0.14, 0.14].map((x) => at(sph(1, 12, 10), [x, 0.07, 0.265], [0, 0, x > 0 ? 0.4 : -0.4], [0.082, 0.055, 0.035]))), 'eyeMoon', head, { shadow: false });
  const leg = () => [seg([0, 0, -0.02], [0, -0.3, 0.04], 0.11, 0.065), seg([0, -0.3, 0.04], [0, -0.57, 0.02], 0.065, 0.05), ...claws(0, -0.59, 0.07, 1.15)];
  const legs = [[-0.21, 0.32], [0.21, 0.32], [-0.18, -0.46], [0.18, -0.46]].map(([x, z]) => limb(body, 'aswLeg', 'furWolf', [x, 0.66, z], leg));
  return finalize(g, { body, torso, head, eyes, legs });
}

function makeMaDa() {
  const { g, body } = root();
  mesh(bake('madaDress', () => [skirt([[0.1, 1.26], [0.2, 1.17], [0.17, 0.95], [0.23, 0.68], [0.33, 0.36]], { tatter: 0.13, waves: 0.08 })]), 'clothWet', body);
  mesh(bake('madaBelt', () => [at(tor(0.18, 0.025, 24), [0, 0.93, 0], [PI / 2, 0, 0], [1, 0.86, 1]), seg([0.05, 0.93, 0.16], [0.1, 0.72, 0.22], 0.018)]), 'ropeTan', body);
  mesh(bake('madaLegs', () => [-1, 1].flatMap((k) => [seg([k * 0.09, 0.45, 0], [k * 0.09, 0.07, 0.02], 0.055, 0.04), ...foot(k * 0.09, 0.05, 0.06, 0.75)]).concat([seg([0, 1.2, 0], [0, 1.38, 0], 0.07)])), 'skinWet', body);
  const head = chibiHead(body, 'mada', { p: [0, 1.7, 0.03], R: 0.43, skin: 'skinWet', iris: 'irisTeal', mouth: 'frown', brow: 'hairTeal', browTilt: -0.14, ears: true, blush: false, eye: 1.18 });
  const hair = chibiHair(head, 'mada', { R: 0.43, len: 0.95, material: 'hairTeal', wild: 0.07 });
  mesh(bake('madaBangs', () => [[0.03, -0.02, -0.34], [0.16, 0.25, -0.2]].map(([x, x1, y1]) => lock([[x * 0.4, 0.45, 0.18], [x, 0.22, 0.43], [x * 0.6, -0.06, 0.46], [x1, y1, 0.38]], 0.05, 0.004, 14, 0.4))), 'hairTeal', head);
  mesh(bake('madaTears', () => [-1, 1].map((k) => lock([[k * 0.16, -0.14, 0.4], [k * 0.18, -0.23, 0.38], [k * 0.185, -0.3, 0.33]], 0.012, 0.028, 8))), 'water', head, { shadow: false });
  // teratai, daun, dan gelagah di kepala
  flower(head, 'madaLotus', [0.3, 0.37, 0.22], 0.17, 'petalWhite').rotation.set(-0.5, 0.6, 0);
  flower(head, 'madaLotusSmall', [-0.3, 0.38, 0.18], 0.1, 'petalWhite').rotation.set(-0.5, -0.6, 0);
  mesh(bake('madaWeeds', () => [
    at(sph(1, 12, 8), [0.33, 0.3, 0.18], [0.3, 0, -0.5], [0.2, 0.04, 0.15]),
    ...[[0.62, 0.72], [0.74, 0.6]].map(([x, y]) => seg([0.28, 0.34, 0], [x, y, -0.05], 0.014)),
    ...[-1, 1].map((k) => lock([[k * 0.1, 0.46, 0.05], [k * 0.42, 0.22, 0.12], [k * 0.46, -0.3, 0.1]], 0.025, 0.008, 14)),
  ]), 'leaf', head);
  mesh(bake('madaCattail', () => [[0.6, 0.7], [0.72, 0.585]].map(([x, y]) => at(sph(1, 8, 8), [x, y, -0.05], [0, 0, -0.75], [0.04, 0.11, 0.04]))), 'woodWarm', head);
  const arm = () => [at(cyl(0.06, 0.11, 0.26, 14, true), [0, -0.1, 0]), seg([0, -0.18, 0], [0, -0.46, 0], 0.038, 0.03), ...hand(0, -0.51, 0, 0.85)];
  const armL = limb(body, 'madaArm', 'skinWet', [-0.2, 1.16, 0.02], arm), armR = limb(body, 'madaArm', 'skinWet', [0.2, 1.16, 0.02], arm);
  // genangan dan cipratan di kaki
  mesh(bake('madaSplash', () => [
    at(tor(0.44, 0.018, 36), [0, 0.03, 0], [PI / 2, 0, 0]),
    ...[...Array(9)].map((_, i) => { const a = (i / 9) * PI * 2, x = cos(a), z = sin(a); return lock([[x * 0.45, 0.02, z * 0.45], [x * 0.55, 0.18 + (i % 3) * 0.05, z * 0.55], [x * 0.66, 0.12, z * 0.66]], 0.045, 0.004, 10); }),
  ]), 'water', body, { shadow: false });
  return finalize(g, { body, head, hair, armL, armR });
}

function makeHantuRaya() {
  const { g, body } = root();
  body.scale.setScalar(0.84);
  const torso = pivot(body, [0, 0.98, 0]);
  mesh(bake('rayaBulk', () => [ball([0, 0.22, 0], [0.4, 0.42, 0.31]), ball([0, 0.84, 0], [0.66, 0.48, 0.4]), ...[-1, 1].map((k) => ball([k * 0.24, 0.9, 0.27], [0.28, 0.22, 0.17])), ...[0, 1, 2].flatMap((j) => [-1, 1].map((k) => ball([k * 0.11, 0.5 - j * 0.16, 0.27], [0.11, 0.08, 0.07], 10, 8)))]), 'skinDemon', torso);
  mesh(bake('rayaBack', () => furry([[[0, 0.95, -0.24], [0.56, 0.54, 0.3]], [[0, 0.45, -0.22], [0.34, 0.4, 0.2]]], 90, 91)), 'furDusk', torso);
  mesh(bake('rayaSkirt', () => [at(cyl(0.42, 0.48, 0.22, 24, true), [0, 0.0, 0], [0, 0, 0], [1, 1, 0.82]), ...[-1, 0, 1].map((k) => at(cone(0.2, 0.56, 4), [k * 0.23, -0.25, 0.34 - Math.abs(k) * 0.06], [PI, 0, 0], [1, 1, 0.2]))]), 'woodWarm', torso);
  mesh(bake('rayaArmour', () => [
    at(tor(0.42, 0.06, 32), [0, 0.13, 0], [PI / 2, 0, 0], [1, 0.82, 1]),
    ...[...Array(11)].map((_, i) => { const t = (i - 5) / 5; return at(box(0.1, 0.085, 0.045), [t * 0.5, 0.92 + t * t * 0.24, 0.45 - t * t * 0.14], [0, t * 0.5, t * 0.5]); }),
    ball([0, 0.13, 0.37], [0.14, 0.15, 0.08]), ball([0, 0.04, 0.39], [0.085, 0.07, 0.05]),
  ]), 'gold', torso);
  mesh(bake('rayaSkull', () => [-0.055, 0.055].map((x) => ball([x, 0.16, 0.445], [0.033, 0.026, 0.02], 8, 6))), 'eyeRed', torso, { shadow: false });
  const head = pivot(torso, [0, 1.45, 0.2]);
  mesh(bake('rayaMane', () => furry([[[0, 0.08, -0.08], [0.46, 0.46, 0.33]], [[0, -0.1, -0.24], [0.42, 0.46, 0.28]], [[0, 0.42, -0.1], [0.22, 0.26, 0.22]]], 90, 97)), 'furDusk', head);
  const eyes = ogreFace(head, 'raya', { skin: 'skinDemon', fur: 'furDusk', eye: 'eyeHoney' });
  // tanduk besar melengkung seperti kerbau
  mesh(bake('rayaHorns', () => [-1, 1].map((k) => lock([[k * 0.24, 0.28, 0.08], [k * 0.64, 0.36, 0], [k * 0.78, 0.68, -0.02], [k * 0.52, 0.98, 0]], 0.14, 0.004, 24))), 'horn', head);
  mesh(bake('rayaRings', () => [-1, 1].flatMap((k) => [[0.42, 0.3, 0.05, -1.4], [0.68, 0.45, 0, -0.55]].map(([x, y, z, r]) => at(tor(0.115, 0.022, 18), [k * x, y, z], [PI / 2, 0, k * r])))), 'gold', head);
  const arms = [-1, 1].map((s) => {
    const j = pivot(torso, [s * 0.7, 1.02, 0]);
    mesh(bake(`rayaArm${s}`, () => [seg([0, 0, 0], [s * 0.1, -0.5, 0], 0.2, 0.15), seg([s * 0.1, -0.5, 0], [s * 0.13, -0.98, 0.1], 0.16, 0.14), ...claws(s * 0.13, -1.12, 0.12, 2.2)]), 'skinDemon', j);
    mesh(bake(`rayaPauldron${s}`, () => [
      at(new THREE.SphereGeometry(0.34, 22, 10, 0, PI * 2, 0, PI / 2), [s * 0.04, 0.02, 0], [0, 0, -s * 0.55], [1, 0.95, 1]),
      at(new THREE.SphereGeometry(0.28, 22, 10, 0, PI * 2, 0, PI / 2), [s * 0.15, -0.13, 0], [0, 0, -s * 0.85]),
      at(cyl(0.19, 0.17, 0.34, 8), [s * 0.12, -0.8, 0.07], [-0.2, 0, s * 0.06]),
    ]), 'armour', j);
    mesh(bake(`rayaEdge${s}`, () => [at(tor(0.335, 0.035, 28), [s * 0.04, 0.02, 0], [PI / 2, 0, -s * 0.55]), at(tor(0.275, 0.03, 28), [s * 0.15, -0.13, 0], [PI / 2, 0, -s * 0.85]), ...[-0.64, -0.96].map((y) => at(tor(0.185, 0.026, 8), [s * 0.12, y, 0.07 - (y + 0.8) * 0.2], [PI / 2 - 0.2, 0, 0])), at(new THREE.OctahedronGeometry(0.075), [s * 0.14, -0.8, 0.27], [0, 0, 0], [1, 1.3, 0.4])]), 'gold', j);
    j.rotation.z = s * 0.16;
    return j;
  });
  const leg = () => furry([[[0, -0.34, 0], [0.24, 0.44, 0.25]]], 45, 107);
  const [legL, legR] = [-1, 1].map((s) => {
    const j = limb(body, 'rayaLeg', 'furDusk', [s * 0.27, 0.9, 0], leg);
    mesh(bake('rayaFoot', () => foot(0, -0.82, 0.1, 2.0)), 'skinDemon', j);
    return j;
  });
  for (const x of [-0.62, 0.62]) auraSprite(body, 'auraSmoke', [x, 1.5, -0.3], 1.5);
  auraSprite(body, 'auraSmoke', [0, 0.15, 0], 2.2);
  return finalize(g, { body, torso, head, eyes, armL: arms[0], armR: arms[1], legL, legR });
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
