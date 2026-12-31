import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { pbr, dotTexture, moonTexture } from './textures.js';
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
const windUniforms = [];
const volUniforms = [];
const std = (tex, o = {}) => {
  const maps = tex ? pbr(tex) : {};
  const { bumpScale, ...rest } = o;
  const ns = bumpScale ? Math.min(1.8, bumpScale * 0.35) : 0.85;
  return new THREE.MeshStandardMaterial({
    ...(tex ? { map: maps.map, normalMap: maps.normalMap, roughnessMap: maps.roughnessMap, normalScale: new THREE.Vector2(ns, ns) } : {}),
    envMapIntensity: 1.05,
    ...rest,
  });
};
// Material PBR dengan goyangan angin langsung di vertex shader GPU (untuk GPU Instancing dedaunan/rumput)
function windMat(tex, o = {}, swayAmp = 0.14) {
  const m = std(tex, o);
  m.onBeforeCompile = (shader) => {
    const u = { value: 0 };
    windUniforms.push(u);
    shader.uniforms.uWindTime = u;
    shader.uniforms.uWindAmp = { value: swayAmp };
    shader.vertexShader = 'uniform float uWindTime;\nuniform float uWindAmp;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec4 wp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
      #endif
      float hFactor = clamp(position.y, 0.0, 2.5);
      float wPhase = uWindTime * 2.1 + wp.x * 0.55 + wp.z * 0.45;
      transformed.x += sin(wPhase) * uWindAmp * hFactor;
      transformed.z += cos(wPhase * 0.83) * uWindAmp * 0.65 * hFactor;`
    );
  };
  return m;
}
const glow = (color, intensity, base = 0x000000) => {
  const m = new THREE.MeshStandardMaterial({ color: base, emissive: color, emissiveIntensity: intensity, roughness: 0.6 });
  m.userData.glow = true;
  return m;
};
// lapisan api tembus pandang di sekeliling inti
const flame = (color, intensity) => Object.assign(glow(color, intensity), { transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
const soft = (color, lift = 0.1, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, emissive: new THREE.Color(color).multiplyScalar(lift), ...o });
const aura = (color, opacity) => new THREE.SpriteMaterial({ map: dotTexture(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
// Material satu-untuk-banyak-warna: warna disimpan di geometri, jadi satu kelompok gerak = satu draw call.
// Dipercantik dengan MeshPhysicalMaterial (sheen + clearcoat + HDRI IBL + Fresnel rim) agar hantu chibi tampak hidup!
class PaintMaterial extends THREE.MeshPhysicalMaterial {
  onBeforeCompile(shader) {
    const { lift = 0.14, rim = 0x000000 } = this.userData;
    shader.uniforms.paintLift = { value: lift };
    shader.uniforms.paintRim = { value: new THREE.Color(rim) };
    shader.fragmentShader = 'uniform float paintLift;\nuniform vec3 paintRim;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n float fr = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.2);\n totalEmissiveRadiance += diffuseColor.rgb * paintLift + (paintRim + vec3(0.14, 0.11, 0.07)) * fr;');
  }
}
const painted = (lift, o = {}, rim = 0) => Object.assign(
  new PaintMaterial({
    vertexColors: true, roughness: 0.56, metalness: 0.04, side: THREE.DoubleSide,
    sheen: 0.45, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xffe6be),
    clearcoat: 0.18, clearcoatRoughness: 0.42, envMapIntensity: 1.35, ...o,
  }),
  { userData: { lift, rim } }
);

const mist = (color) => Object.assign(glow(color, 0.55, 0x303038), { transparent: true, opacity: 0.55, depthWrite: false });
const MATS = {
  grassA: () => std('grassA', { bumpScale: 3 }),
  grassB: () => std('grassB', { bumpScale: 3 }),
  soil: () => std('soil', { bumpScale: 3 }),
  stone: () => std('stone', { bumpScale: 2 }),
  wood: () => std('wood'),
  woodDark: () => std('wood', { color: 0x8a6a55 }),
  bamboo: () => new THREE.MeshPhysicalMaterial({ ...pbr('bamboo'), normalScale: new THREE.Vector2(0.85, 0.85), clearcoat: 0.35, clearcoatRoughness: 0.38, envMapIntensity: 1.15 }),
  bambooDry: () => std('bamboo', { color: 0xc9a672 }),
  cloth: () => new THREE.MeshPhysicalMaterial({ ...pbr('cloth'), normalScale: new THREE.Vector2(1.05, 1.05), side: THREE.DoubleSide, color: 0xf4f0e6, sheen: 0.55, sheenRoughness: 0.65, sheenColor: new THREE.Color(0xffe8c8), envMapIntensity: 1.2 }),
  dress: () => new THREE.MeshPhysicalMaterial({ ...pbr('cloth'), normalScale: new THREE.Vector2(1.05, 1.05), side: THREE.DoubleSide, color: 0xf0f3f6, sheen: 0.6, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xd8f0ff), envMapIntensity: 1.25 }),
  clay: () => new THREE.MeshPhysicalMaterial({ ...pbr('clay'), normalScale: new THREE.Vector2(0.95, 0.95), clearcoat: 0.28, clearcoatRoughness: 0.45, envMapIntensity: 1.1, side: THREE.DoubleSide }),
  clayPlain: () => std('clay', { bumpScale: 1, color: 0xffd9bd }),
  onion: () => new THREE.MeshPhysicalMaterial({ ...pbr('onion'), normalScale: new THREE.Vector2(0.65, 0.65), clearcoat: 0.8, clearcoatRoughness: 0.2, envMapIntensity: 1.35 }),
  onionLayer: () => new THREE.MeshPhysicalMaterial({ ...pbr('onion'), normalScale: new THREE.Vector2(0.65, 0.65), color: 0xffc6d6, clearcoat: 0.55, clearcoatRoughness: 0.28, envMapIntensity: 1.2, side: THREE.DoubleSide }),
  fur: () => std('fur', { bumpScale: 5, color: 0xffe6d8, emissive: 0x0d0808 }),
  roof: () => new THREE.MeshPhysicalMaterial({ ...pbr('roof'), normalScale: new THREE.Vector2(1.2, 1.2), clearcoat: 0.22, clearcoatRoughness: 0.5, envMapIntensity: 1.15, side: THREE.DoubleSide }),
  leaf: () => std('leaf', { side: THREE.DoubleSide }),
  leafDark: () => std('leaf', { side: THREE.DoubleSide, color: 0x6f8f78 }),
  leafWind: () => windMat('leaf', { side: THREE.DoubleSide, color: 0x90ba84 }, 0.14),
  fernWind: () => windMat('leaf', { side: THREE.DoubleSide, color: 0x669668 }, 0.18),
  bambooWind: () => windMat('bamboo', { color: 0xaac46e }, 0.08),
  wildFlower: () => windMat(null, { color: 0xfff3d4, roughness: 0.55, emissive: 0x3a2c12, emissiveIntensity: 0.35 }, 0.16),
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
  lamp: () => glow(0xffa842, 4.2, 0x3a1c00),
  windowWarm: () => glow(0xffae4a, 0.65, 0x5c3412),
  spark: () => glow(0xffb040, 7, 0x000000),
  eyeRed: () => glow(0xff2408, 7, 0x100000),
  eyeDim: () => glow(0xffd9a0, 0.7, 0x000000),
  linen: () => std('linen', { side: THREE.DoubleSide, bumpScale: 2, color: 0xc4c8bc }),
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
  keranda: () => soft(0x2f9150, 0.16, { side: THREE.DoubleSide }),
  eyeMoon: () => glow(0x6e684c, 2, 0xfff6d0),
  eyeEmber: () => glow(0x5c0c02, 6, 0xff3a22),
  eyeHoney: () => glow(0x6a3c02, 5, 0xffb21e),
  banaFlame: () => glow(0xff6a0a, 0.95, 0x501400),
  auraCyan: () => aura(0x8fd8e8, 0.16),
  auraMint: () => aura(0x7dff7a, 0.2),
  paint: () => painted(0.15, {}, 0x2a466e),
  paintEye: () => painted(0.16, { roughness: 0.1, clearcoat: 1.0, clearcoatRoughness: 0.05, sheen: 0, envMapIntensity: 1.85 }),
  paintLit: () => painted(0.68, { clearcoat: 0.35, clearcoatRoughness: 0.25 }),
  paintDark: () => painted(0.17, { roughness: 0.52, clearcoat: 0.24, clearcoatRoughness: 0.35 }, 0x32627c),
  eyeLampor: () => glow(0x5dff5a, 1.5, 0x0a2a08), flameTeal: () => glow(0x2fd8e0, 1.3, 0x06343a),
  auraHaze: () => Object.assign(glow(0xb79ad8, 0.6, 0x2a2038), { transparent: true, opacity: 0.6, depthWrite: false }),
  paintKrasue: () => painted(0.3, {}, 0x3adf4a), paintFire: () => painted(0.62, { roughness: 1 }),
  mistCyan: () => mist(0x8fd8f0), mistViolet: () => mist(0xd08ae0), mistGrey: () => mist(0xc4c4cc),
  auraGreen: () => new THREE.SpriteMaterial({ map: dotTexture(), color: 0x2fae62, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }),
  auraViolet: () => new THREE.SpriteMaterial({ map: dotTexture(), color: 0x9a2a8c, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }),
  sealGlass: () => { const m = glow(0x58e8a4, 0.32); m.transparent = true; m.opacity = 0.2; m.depthWrite = false; m.side = THREE.DoubleSide; return m; },
  kingShield: () => Object.assign(glow(0xb070ff, 0.5), { transparent: true, opacity: 0.26, depthWrite: false }),
  sealBar: () => glow(0xe8b64a, 1.3, 0x4a3512),
  sealRune: () => glow(0x62ffb0, 2.6, 0x08301c),
  sealCrack: () => glow(0xc48bff, 4, 0x1a0830),
  shadowKing: () => new THREE.MeshPhysicalMaterial({ ...pbr('fur'), normalScale: new THREE.Vector2(1.2, 1.2), color: 0x624c7d, emissive: 0x100620, sheen: 0.65, sheenColor: new THREE.Color(0xc88bff), envMapIntensity: 1.35 }),
  shadowRobe: () => new THREE.MeshPhysicalMaterial({ ...pbr('cloth'), normalScale: new THREE.Vector2(1.1, 1.1), side: THREE.DoubleSide, color: 0x523b72, emissive: 0x0b0416, sheen: 0.7, sheenColor: new THREE.Color(0xb07cff), envMapIntensity: 1.3 }),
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
  const white = 0xf4f2ea, shade = 0xd8d6cc, vest = 0x76803e, skin = 0xd9a47c, beard = 0x3a2418, leather = 0x6a4428, bead = 0x7a4a24;
  mesh(paint('ustadOutfit', () => [
    [white, [at(lathe([[0.27, 0.5], [0.24, 0.8], [0.22, 1.06], [0.12, 1.22], [0, 1.22]], 20), [0, 0, 0], [0, 0, 0], [1, 1, 0.82]), ...[-1, 1].map((k) => seg([k * 0.11, 0.56, 0], [k * 0.12, 0.13, 0], 0.1, 0.085, 9))]],
    [shade, [at(box(0.07, 0.3, 0.02), [0, 0.98, 0.205], [-0.1, 0, 0]), dot([0, 1.04, 0.225], [0.018, 0.018, 0.012]), dot([0, 0.94, 0.232], [0.018, 0.018, 0.012])]],
    [vest, [at(new THREE.CylinderGeometry(0.235, 0.285, 0.52, 22, 1, true, 0.36, PI * 2 - 0.72), [0, 0.89, 0], [0, 0, 0], [1.04, 1, 0.86]), ...[-1, 1].map((k) => at(box(0.11, 0.025, 0.02), [k * 0.17, 0.76, 0.2], [0, k * 0.65, 0]))]],
    [skin, [-1, 1].map((k) => dot([k * 0.12, 0.09, 0.05], [0.075, 0.05, 0.13]))],
    [leather, [-1, 1].flatMap((k) => [at(sph(1, 10, 6), [k * 0.12, 0.04, 0.06], [0, 0, 0], [0.095, 0.035, 0.17]), at(tor(0.07, 0.018, 8, PI), [k * 0.12, 0.08, 0.1])])],
  ]), 'paint', body);

  const R = 0.37, head = pivot(body, [0, 1.2, 0]), c = [0, 0.36, 0];
  const f = face(R, c, { skin, mouth: 'warm', brow: beard, calm: true, blush: 0xd4806a });
  const on = (x, y, l = 0) => { const q = surf(R)(x, y, l); return [q[0] + c[0], q[1] + c[1], q[2] + c[2]]; };
  mesh(paint('ustadFace', () => [
    ...f.head,
    [skin, [-1, 1].map((k) => dot([k * R * 0.99, c[1] - 0.03, 0], [0.05, 0.085, 0.06]))],
    [beard, [
      // cambang, janggut, dan kumis
      at(new THREE.SphereGeometry(R * 1.015, 24, 8, 0, PI, 2.22, PI - 2.22), [c[0], c[1], c[2]]),
      ...[-1, 1].map((k) => lock([on(k * 0.96, 0.12, -0.03), on(k * 0.86, -0.3, -0.02), on(k * 0.6, -0.66, -0.01), on(k * 0.25, -0.8, 0)], 0.05, 0.085, 14, 0.7)),
      dot(on(0, -0.86, -0.04), [R * 0.34, R * 0.24, R * 0.2]),
      ...[-1, 1].map((k) => lock([on(0.02 * k, -0.38, 0.07), on(0.22 * k, -0.37, 0.09), on(0.42 * k, -0.48, 0.05)], 0.028, 0.01, 8)),
      at(new THREE.SphereGeometry(R * 1.04, 18, 9, PI, PI, 0.6, 1.55), [0, c[1], -0.02]),
    ]],
    [white, [at(cyl(R * 0.8, R * 0.95, R * 0.66, 24), [0, c[1] + R * 0.88, -0.02], [-0.1, 0, 0]), dot([0, c[1] + R * 1.2, -0.05], [R * 0.79, R * 0.1, R * 0.79])]],
  ]), 'paint', head);
  mesh(paint('ustadOrbEyes', () => f.eyes), 'paintEye', head, { shadow: false });

  const sleeve = () => [[white, [dot([0, 0, 0], [0.085, 0.085, 0.085]), seg([0, 0, 0], [0, -0.38, 0], 0.082, 0.068, 9)]]];
  const armL = pivot(body, [-0.27, 1.08, 0]), armR = pivot(body, [0.27, 1.08, 0]);
  mesh(paint('ustadArmL', () => [...sleeve(), [skin, fist(0, -0.44, 0, 0.85)]]), 'paint', armL);
  // telapak terbuka: ditekuk tegak saat lengan terangkat ke depan
  mesh(paint('ustadArmR', () => [...sleeve(), [skin, [
    at(sph(1, 10, 8), [0, -0.43, 0.05], [1.25, 0, 0], [0.07, 0.085, 0.035]),
    ...[-1.5, -0.5, 0.5, 1.5].map((n) => seg([n * 0.031, -0.43, 0.09], [n * 0.038, -0.44, 0.2], 0.017, 0.014, 5)),
    seg([-0.05, -0.43, 0.04], [-0.11, -0.43, 0.09], 0.02, 0.015, 5),
  ]]]), 'paint', armR);
  const tasbih = pivot(armL, [0, -0.45, 0.03]);
  mesh(paint('ustadTasbih', () => [
    [bead, [...Array(16)].map((_, i) => { const a = (i / 16) * PI * 2; return dot([cos(a) * 0.085, -0.13 + sin(a) * 0.14, 0], [0.028, 0.028, 0.028]); })],
    [0xc89a58, [at(cyl(0.012, 0.035, 0.11, 6), [0, -0.33, 0])]],
  ]), 'paint', tasbih);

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
  const robe = 0xf08c1c, fold = 0xc8660e, sash = 0xd99a2a, skin = 0xe0ac82, stubble = 0xbc9a82, wood = 0x7a4c28, leather = 0x8a5a30;
  mesh(paint('biksuOutfit', () => [
    [robe, [at(lathe([[0.3, 0.16], [0.26, 0.45], [0.22, 0.7], [0.235, 0.9], [0.22, 1.0], [0, 1.0]], 22), [0, 0, 0], [0, 0, 0], [1, 1, 0.82])]],
    [skin, [dot([0, 1.04, 0], [0.22, 0.17, 0.16]), seg([0, 1.1, 0], [0, 1.24, 0], 0.085, 0.085, 9), ...[-1, 1].flatMap((k) => [seg([k * 0.11, 0.3, 0], [k * 0.11, 0.1, 0], 0.062, 0.052, 8), dot([k * 0.12, 0.09, 0.05], [0.075, 0.05, 0.13])])]],
    // kain menyampir dari satu bahu; bahu lainnya terbuka
    [robe, [lock([[0.17, 1.2, 0.02], [0.08, 1.06, 0.18], [-0.1, 0.9, 0.19], [-0.2, 0.76, 0.1]], 0.12, 0.1, 14, 0.4), lock([[0.17, 1.2, 0.02], [0.1, 1.08, -0.16], [-0.1, 0.9, -0.18], [-0.2, 0.76, -0.08]], 0.12, 0.1, 14, 0.4)]],
    [fold, [lock([[0.1, 1.2, 0.1], [-0.04, 1.02, 0.21], [-0.21, 0.86, 0.14]], 0.022, 0.018, 12), seg([0.08, 0.66, 0.21], [0.12, 0.2, 0.25], 0.012, 0.012, 4), seg([-0.1, 0.62, 0.2], [-0.14, 0.2, 0.245], 0.012, 0.012, 4)]],
    [sash, [at(tor(0.228, 0.036, 24), [0, 0.72, 0], [PI / 2, 0, 0], [1, 0.84, 1]), dot([0.02, 0.72, 0.2], [0.055, 0.05, 0.035]), ...[-1, 1].map((k) => lock([[0.02, 0.7, 0.21], [0.02 + k * 0.05, 0.55, 0.24], [0.02 + k * 0.08, 0.4, 0.25]], 0.028, 0.022, 8, 0.4))]],
    [leather, [-1, 1].flatMap((k) => [at(sph(1, 10, 6), [k * 0.12, 0.04, 0.06], [0, 0, 0], [0.095, 0.035, 0.17]), at(tor(0.07, 0.018, 8, PI), [k * 0.12, 0.08, 0.1])])],
  ]), 'paint', body);

  const R = 0.37, head = pivot(body, [0, 1.2, 0]), c = [0, 0.36, 0];
  const f = face(R, c, { skin, mouth: 'warm', brow: 0x3a2418, calm: true, blush: 0xe08c74 });
  mesh(paint('biksuFace', () => [
    ...f.head,
    [skin, [-1, 1].map((k) => dot([k * R * 1.01, c[1] - 0.02, 0], [0.06, 0.1, 0.07]))],
    [stubble, [at(new THREE.SphereGeometry(R * 1.015, 24, 9, 0, PI * 2, 0, 1.0), [0, c[1], -0.01], [-0.26, 0, 0]), at(new THREE.SphereGeometry(R * 1.012, 18, 9, PI, PI, 0.6, 1.3), [0, c[1], -0.01])]],
  ]), 'paint', head);
  mesh(paint('biksuOrbEyes', () => f.eyes), 'paintEye', head, { shadow: false });

  const armL = pivot(body, [-0.25, 1.06, 0]), armR = pivot(body, [0.25, 1.06, 0]);
  // lengan bahu terbuka, ditekuk dengan telapak tegak di depan dada
  mesh(paint('biksuArmL', () => [[skin, [
    dot([0, 0, 0], [0.085, 0.085, 0.085]), seg([0, 0, 0], [-0.07, -0.27, 0.05], 0.072, 0.056, 8), seg([-0.07, -0.27, 0.05], [0.19, -0.16, 0.25], 0.056, 0.042, 8),
    at(sph(1, 10, 8), [0.23, -0.07, 0.27], [0, 0, -0.1], [0.038, 0.11, 0.055]),
  ]]]), 'paint', armL);
  mesh(paint('biksuArmR', () => [
    [robe, [dot([0, 0, 0], [0.095, 0.095, 0.095]), at(cyl(0.085, 0.12, 0.34, 12, true), [0, -0.16, 0])]],
    [skin, [seg([0, -0.28, 0], [0, -0.46, 0], 0.048, 0.042, 7), ...fist(0, -0.5, 0.02, 0.85)]],
  ]), 'paint', armR);
  const staff = pivot(armR, [0, -0.5, 0.05]);
  mesh(paint('biksuStaff', () => [
    [wood, [at(cyl(0.028, 0.032, 1.7, 8), [0, 0.03, 0])]],
    [0xe8b840, [-1, 1].map((k) => at(tor(0.105, 0.017, 18), [k * 0.07, 0.6, 0], [0, k * 0.5, 0]))],
  ]), 'paint', staff);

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

// Kabut tebal di sisi kanan halaman (kampanye). Sprite dan materialnya dibuat sekali.
export function createFogBank(left, right, depth) {
  const g = new THREE.Group(), cols = 5, rows = 5;
  for (const [color, opacity, y, size] of [[0x31425a, 0.62, 0.9, 5.2], [0x5a6f8c, 0.3, 1.9, 4.4]]) {
    const m = new THREE.SpriteMaterial({ map: dotTexture(), color, opacity, transparent: true, depthWrite: false });
    for (let i = 0; i < cols * rows; i++) {
      if (y > 1 && i % 2) continue;
      const s = new THREE.Sprite(m);
      s.userData.home = [left + ((i % cols) + 0.5) * ((right - left) / cols), y, (Math.floor(i / cols) / (rows - 1) - 0.5) * depth, i * 1.7];
      s.position.set(...s.userData.home); s.scale.set(size, size * 0.72, 1);
      g.add(s);
    }
  }
  g.userData.drift = (t) => g.children.forEach((s) => { const [x, h, z, k] = s.userData.home; s.position.set(x + sin(t * 0.23 + k) * 0.55, h + sin(t * 0.4 + k * 2) * 0.12, z + cos(t * 0.19 + k) * 0.4); });
  return g;
}

// Hujan: satu gambar garis, jatuhnya dihitung di shader.
export function createRain(count = 620) {
  const pos = [], end = [], rnd = seeded(77);
  for (let i = 0; i < count; i++) {
    const p = [rnd() * 34 - 17, rnd() * 14, rnd() * 24 - 12];
    pos.push(...p, ...p); end.push(0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('end', new THREE.Float32BufferAttribute(end, 1));
  const m = new THREE.LineSegments(geo, new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } }, transparent: true, depthWrite: false,
    vertexShader: 'attribute float end; uniform float uTime; varying float vA; void main() { vec3 p = position; p.y = mod(p.y - uTime * 17.0, 14.0) + end * 0.75; p.x += p.y * 0.12; vA = end; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
    fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4(0.5, 0.64, 0.82, 0.12 + 0.3 * (1.0 - vA)); }',
  }));
  m.frustumCulled = false;
  m.userData.fall = (t) => { m.material.uniforms.uTime.value = t; };
  return m;
}

const graveGeo = () => bake('nisan', () => [at(box(0.7, 0.85, 0.2), [0, 0.42, 0]), at(cyl(0.35, 0.35, 0.2, 18), [0, 0.85, 0], [PI / 2, 0, 0]), at(box(0.95, 0.16, 0.45), [0, 0.06, 0])]);
// Nisan di petak halaman: gundukan tanah membuat petaknya terbaca tidak bisa ditanami.
export function createGrave(i = 0) {
  const g = new THREE.Group();
  mesh(bake('gundukan', () => [at(sph(1, 20, 10), [0, 0, 0.12], [0, 0, 0], [0.82, 0.2, 0.74])]), 'soil', g);
  mesh(graveGeo(), 'stone', g, { p: [0, 0.08, -0.38], r: [-0.08, sin(i * 2.3) * 0.18, sin(i * 1.7) * 0.1] });
  return g;
}

// Kemenyan di anglo tanah liat: sumber Energi Mistis pihak hantu di stage akhir.
export function createIncense() {
  const g = new THREE.Group();
  mesh(bake('anglo', () => [at(lathe([[0.3, 0], [0.34, 0.06], [0.2, 0.2], [0.22, 0.34], [0.5, 0.56], [0.54, 0.74], [0.46, 0.74], [0.38, 0.6], [0.01, 0.56]], 24))]), 'clay', g);
  const coals = mesh(bake('bara', () => [0, 1, 2, 3, 4, 5].map((i) => at(new THREE.IcosahedronGeometry(0.14, 0), [cos(i * 1.05) * (i ? 0.22 : 0), 0.68, sin(i * 1.05) * (i ? 0.22 : 0)], [i, i * 2, 0]))), 'glowOrange', g, { shadow: false });
  return finalize(g, { coals });
}

// ---------- Segel Raja Hantu ----------
function buildKing(parent, p) {
  // Raja Hantu: Genderuwo Agung berjubah bayangan, bertanduk dan bermahkota
  const king = pivot(parent, p);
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
  return { king, eyes, armL, armR };
}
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

  const { king, eyes, armL, armR } = buildKing(g, [0, 0.62, 0]);
  king.rotation.y = 0.75;
  return finalize(g, { cage, glass, rune, runeA, runeB, crackA, crackB, king, eyes, armL, armR });
}

// ---------- Hantu (model menghadap +Z, lalu diputar ke arah rumah) ----------
// Gaya chibi: kepala besar, mata bulat, warna datar. Nama bagian (armL, hair, dst.)
// dipakai animasi di game.js, jadi jangan diubah.
const FACE_HOUSE = -PI / 2 + 0.85; // sedikit menoleh ke kamera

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

// bake dengan warna: groups = [[warna, [geometri]], ...]
function paint(key, groups) {
  return bake(key, () => groups().flatMap(([hex, list]) => {
    const c = new THREE.Color(hex);
    return list.map((geo) => {
      const n = geo.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.toArray(a, i * 3);
      geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return geo;
    });
  }));
}
const dot = (p, s) => ball(p, s, 9, 7);
const surf = (R) => (x, y, lift = 0) => [x * R, y * R, Math.sqrt(Math.max(0.02, 1 - x * x - y * y)) * R * 0.96 + lift * R];
// Wajah hemat: kepala, alis, mulut (satu geometri) dan mata (geometri terpisah agar bisa membara).
// mouth: smile | frown | open | grit. sides memilih mata yang digambar, socket memberi lingkar gelap.
function face(R, c, { skin, iris = 0x2a1a14, white = 0xf6f0e4, brow = 0x2a1a14, mouth = 'smile', fangs = false, blush = 0, sides = [-1, 1], socket = 0, calm = false }) {
  const on = surf(R), at3 = (k, x, y, l) => { const q = on(k * x, y, l); return [q[0] + c[0], q[1] + c[1], q[2] + c[2]]; };
  const lip = mouth === 'grit' ? [[0x4a1a1a, [dot(at3(1, 0, -0.51, -0.01), [R * 0.24, R * 0.11, R * 0.06])]], [0xfaf4e4, [dot(at3(1, 0, -0.5, 0.04), [R * 0.19, R * 0.045, R * 0.03])]]]
    : mouth === 'open' ? [[0x4a1a1a, [dot(at3(1, 0, -0.5, -0.01), [R * 0.2, R * 0.13, R * 0.08])]]]
      // senyum lebar: deretan gigi di atas bibir bawah yang melengkung
      : mouth === 'warm' ? [
        [0xfaf4e8, [lock([at3(1, -0.2, -0.53, 0.075), at3(1, 0, -0.58, 0.1), at3(1, 0.2, -0.53, 0.075)], R * 0.034, R * 0.034, 12)]],
        [0xa8463c, [lock([at3(1, -0.28, -0.47, 0.06), at3(1, -0.15, -0.6, 0.08), at3(1, 0, -0.64, 0.1), at3(1, 0.15, -0.6, 0.08), at3(1, 0.28, -0.47, 0.06)], R * 0.028, R * 0.028, 18)]]]
      : [[0x5a1c1c, [at(tor(R * 0.12, R * 0.028, 10, PI * 0.8), at3(1, 0, mouth === 'frown' ? -0.56 : -0.45, 0.03), [0, 0, mouth === 'frown' ? PI * 0.1 : PI * 1.1])]]];
  const head = [[skin, [dot(c, [R, R * 0.95, R * 0.95]), dot(at3(1, 0, -0.26, 0), [R * 0.06, R * 0.05, R * 0.05])]],
    [brow, calm
      // alis teduh: melengkung lembut, tidak menukik ke tengah
      ? sides.map((k) => lock([at3(k, 0.2, 0.23, 0.07), at3(k, 0.38, 0.28, 0.08), at3(k, 0.57, 0.22, 0.06)], R * 0.026, R * 0.02, 10))
      : sides.map((k) => seg(at3(k, 0.14, 0.12, 0.08), at3(k, 0.56, 0.28, 0.06), R * 0.045, R * 0.025, 5))], ...lip];
  if (fangs) head.push([0xfaf2dc, [-1, 1].map((k) => at(cone(R * 0.05, R * 0.17, 5), at3(k, 0.11, -0.46, 0.1), [PI, 0, 0]))]);
  if (blush) head.push([blush, [-1, 1].map((k) => dot(at3(k, 0.6, -0.3, -0.005), [R * 0.11, R * 0.06, R * 0.04]))]);
  const eyes = [[white, sides.map((k) => dot(at3(k, 0.38, -0.07, 0.0), [R * 0.2, R * 0.19, R * 0.09]))]];
  if (iris !== null) eyes.push([iris, sides.map((k) => dot(at3(k, 0.36, -0.09, 0.08), [R * 0.12, R * 0.14, R * 0.05]))], [0xffffff, sides.map((k) => dot(at3(k, 0.41, -0.03, 0.14), [R * 0.035, R * 0.035, R * 0.02]))]);
  if (socket) eyes.unshift([socket, sides.map((k) => dot(at3(k, 0.38, -0.06, -0.03), [R * 0.29, R * 0.27, R * 0.08]))]);
  return { head, eyes };
}
// tempurung rambut: puncak, bagian belakang, dua helai samping di dahi
const hairCap = (R) => [
  at(new THREE.SphereGeometry(R * 1.09, 18, 7, 0, PI * 2, 0, 1.0), [0, 0.01, -0.02], [-0.22, 0, 0]),
  at(new THREE.SphereGeometry(R * 1.08, 18, 9, PI * 0.9, PI * 1.2, 0.2, 2.1), [0, 0, -0.04]),
  ...[-1, 1].map((k) => lock([[0, R * 1.04, R * 0.34], [k * R * 0.6, R * 0.76, R * 0.76], [k * R * 0.98, R * 0.16, R * 0.52]], R * 0.3, 0.012, 10, 0.5)),
];
// rambut panjang tergerai sampai len di bawah pusat kepala
const longHair = (R, len) => [
  ...hairCap(R),
  lock([[0, R * 0.2, -R * 0.72], [0, -len * 0.45, -R * 0.95], [0, -len * 0.95, -R * 0.8]], R * 1.05, R * 0.4, 12, 0.36),
  ...[-1, 1].flatMap((k) => [
    lock([[k * R * 0.8, R * 0.45, R * 0.2], [k * R * 1.1, -len * 0.3, R * 0.25], [k * R * 0.92, -len * 0.62, R * 0.28], [k * R * 1.15, -len * 0.9, R * 0.15]], R * 0.3, 0.012, 14, 0.6),
    lock([[k * R * 0.7, R * 0.5, -R * 0.4], [k * R * 1.12, -len * 0.3, -R * 0.55], [k * R * 0.9, -len * 0.66, -R * 0.55], [k * R * 1.1, -len, -R * 0.45]], R * 0.36, 0.015, 14, 0.6),
  ]),
];
// kepala lengkap dengan mata; hairGroups ikut menempel pada kepala
function headOn(parent, key, p, R, opts, extra = []) {
  const head = pivot(parent, p), f = face(R, [0, 0, 0], opts);
  mesh(paint(`${key}Face`, () => [...f.head, ...extra]), 'paint', head);
  mesh(paint(`${key}OrbEyes`, () => f.eyes), 'paintEye', head, { shadow: false });
  return head;
}
// tangan dan kaki sederhana
const fist = (x, y, z, s = 1) => [dot([x, y, z], [0.085 * s, 0.085 * s, 0.075 * s])];
const palm = (x, y, z, s = 1) => [dot([x, y, z], [0.055 * s, 0.075 * s, 0.035 * s]), ...[-1, 0, 1].map((n) => seg([x + n * 0.028 * s, y - 0.04 * s, z], [x + n * 0.055 * s, y - 0.14 * s, z + 0.02], 0.017 * s, 0.008 * s, 5))];
const claws = (x, y, z, s = 1) => [dot([x, y, z], [0.075 * s, 0.075 * s, 0.06 * s]), ...[-1, 0, 1].map((n) => at(cone(0.022 * s, 0.14 * s, 5), [x + n * 0.05 * s, y - 0.11 * s, z + 0.035], [PI - 0.3, 0, 0]))];
const foot = (x, y, z, s = 1) => [dot([x, y, z], [0.08 * s, 0.05 * s, 0.13 * s])];
// sepasang anggota gerak berwarna; mengembalikan [kiri, kanan]
const pair = (parent, key, x, y, z, groups) => [-1, 1].map((s) => {
  const j = pivot(parent, [s * x, y, z]);
  mesh(paint(`${key}${s}`, () => groups(s)), 'paint', j);
  return j;
});
const ears = (R, len = 1) => [-1, 1].map((k) => lock([[k * R * 0.9, -R * 0.05, 0], [k * R * (1 + 0.28 * len), R * 0.06, -R * 0.05], [k * R * (1 + 0.62 * len), R * 0.3, -R * 0.1]], R * 0.21, 0.004, 7, 0.45));

function auraSprite(parent, name, p, size) {
  const s = new THREE.Sprite(mat(name)); // material bersama, tidak perlu dispose
  s.position.set(...p); s.scale.setScalar(size);
  parent.add(s);
  return s;
}

// Cahaya oranyenya berasal dari satu PointLight tetap milik engine; menambah lampu
// saat bermain akan memaksa semua shader dikompilasi ulang.
function makePocong() {
  const { g, body } = root();
  const HY = 1.55, R = 0.34, f = face(R, [0, HY, 0.13], { skin: 0xe0ac86, frown: true });
  const cloth = 0xe9e0c8, fold = 0xc4b898;
  mesh(paint('pocongCandy', () => [
    [cloth, [
      // badan permen: pinggang terikat, ujung mengembang
      at(lathe([[0.24, 0.02], [0.08, 0.2], [0.26, 0.36], [0.35, 0.62], [0.33, 0.86], [0.22, 1.02], [0.3, 1.12], [0.12, 1.3], [0, 1.3]], 18), [0, 0, 0], [0, 0, 0], [1, 1, 0.85]),
      at(new THREE.SphereGeometry(0.46, 20, 14, PI / 2 + 0.9, PI * 2 - 1.8), [0, HY, 0]),
      at(new THREE.SphereGeometry(0.46, 14, 6, PI / 2 - 0.9, 1.8, 0, 0.72), [0, HY, 0]),
      at(new THREE.SphereGeometry(0.46, 14, 6, PI / 2 - 0.9, 1.8, 2.32, PI - 2.32), [0, HY, 0]),
      at(lathe([[0.07, 1.96], [0.19, 2.14], [0.08, 2.2], [0, 2.17]], 10), [0, 0, 0]),
    ]],
    [fold, [
      at(tor(0.34, 0.035, 22), [0, HY, 0.3], [0, 0, 0], [1, 1.04, 0.8]),
      at(tor(0.085, 0.032, 12), [0, 0.2, 0], [PI / 2, 0, 0]), at(tor(0.085, 0.032, 12), [0, 1.98, 0], [PI / 2, 0, 0]),
      dot([0, 1.14, 0.29], [0.055, 0.05, 0.04]), ...[-1, 1].flatMap((k) => [at(tor(0.07, 0.018, 10), [k * 0.1, 1.15, 0.28], [0, 0, k * 0.4], [1.2, 0.7, 1]), seg([0, 1.12, 0.3], [k * 0.09, 0.94, 0.32], 0.018, 0.018, 5)]),
      lock([[-0.33, 0.56, 0.1], [-0.16, 0.6, 0.27], [0.08, 0.72, 0.31], [0.32, 0.84, 0.13]], 0.014, 0.014, 14),
    ]],
    ...f.head,
  ]), 'paint', body);
  mesh(paint('pocongEyes', () => f.eyes), 'paintEye', body, { shadow: false });
  return finalize(g, { body });
}

function makeTuyul() {
  const { g, body } = root();
  const skin = 0xb4bcae, cloth = 0xcdb992;
  const torso = pivot(body, [0, 0.38, 0]);
  torso.rotation.x = 0.22;
  mesh(paint('tuyulTrunk', () => [
    [skin, [dot([0, 0.15, 0], [0.17, 0.23, 0.14])]],
    [cloth, [at(cyl(0.175, 0.2, 0.13, 14), [0, -0.01, 0], [0, 0, 0], [1, 1, 0.9]), at(cone(0.11, 0.24, 4), [0, -0.12, 0.17], [PI, 0, 0], [1, 1, 0.25])]],
  ]), 'paint', torso);
  const R = 0.43, head = headOn(torso, 'tuyul', [0, 0.72, 0.03], R, { skin, mouth: 'grit', white: 0xf6f0c8, brow: 0x3a3a34 }, [[skin, ears(R)]]);
  head.rotation.x = -0.22;
  const [armL, armR] = pair(torso, 'tuyulArm', 0.18, 0.26, 0, () => [[skin, [seg([0, 0, 0], [0, -0.28, 0.04], 0.055, 0.04, 7), ...fist(0, -0.32, 0.05, 0.85)]]]);
  const [legL, legR] = pair(body, 'tuyulLeg', 0.1, 0.37, 0, () => [[skin, [seg([0, 0, 0], [0, -0.3, 0.02], 0.08, 0.05, 7), ...foot(0, -0.33, 0.06, 0.95)]]]);
  return finalize(g, { body, torso, head, armL, armR, legL, legR });
}

function makeKuntilanak() {
  const { g, body } = root();
  const gownC = 0xe6eef2, skin = 0xc3d2d8, hairC = 0x2c2c38;
  const dress = mesh(paint('kuntiDress', () => [[gownC, [skirt([[0.11, 1.38], [0.21, 1.26], [0.17, 1.05], [0.23, 0.78], [0.34, 0.45], [0.46, 0.24]], { waves: 0.1, tatter: 0.07 })]]]), 'paint', body);
  mesh(paint('kuntiLegs', () => [[skin, [-1, 1].flatMap((k) => [seg([k * 0.08, 0.42, 0], [k * 0.075, 0.1, 0.02], 0.045, 0.032, 6), ...foot(k * 0.075, 0.08, 0.04, 0.65)]).concat(seg([0, 1.3, 0], [0, 1.48, 0], 0.065, 0.065, 8))]]), 'paint', body);
  const R = 0.41, head = headOn(body, 'kunti', [0, 1.78, 0.02], R, { skin, sides: [1], socket: 0x333644, iris: null, white: 0xffffff, brow: 0x2c2c38, mouth: 'frown' });
  const hair = pivot(head);
  mesh(paint('kuntiMane', () => [[hairC, [
    ...longHair(R, R * 2.5),
    // tirai rambut menutup satu mata
    ...[[-0.2, -0.3], [-0.42, -0.62], [-0.62, -0.95]].map(([x1, x2], i) => lock([[0.05 * R, R * 1.04, R * 0.36], [x1 * R, R * 0.4, R * 1.02], [x2 * R, -R * 0.45, R * 0.98], [x2 * R * 1.05, -R * (1.25 + i * 0.25), R * 0.72]], R * 0.27, 0.01, 14, 0.4)),
  ]]]), 'paint', hair);
  const arms = [-1, 1].map((s) => {
    const j = pivot(body, [s * 0.2, 1.24, 0.02]);
    mesh(paint(`kuntiArm${s}`, () => [[gownC, [at(cyl(0.065, 0.14, 0.4, 12, true), [s * 0.02, -0.19, 0])]], [skin, palm(s * 0.02, -0.44, 0)]]), 'paint', j);
    j.rotation.set(-1.25, 0, s * 0.3);
    return j;
  });
  mesh(bake('kuntiMist', () => [[-0.55, 0.55, 0.1], [0.56, 0.9, -0.2], [0.42, 0.15, 0.3]].map(([x, y, z]) => lock([[x, y, z], [x * 1.15, y + 0.14, z], [x * 0.95, y + 0.28, z], [x * 1.08, y + 0.4, z]], 0.045, 0.003, 10))), 'mistCyan', body, { shadow: false });
  auraSprite(body, 'auraCyan', [0, 0.85, -0.2], 2.5);
  return finalize(g, { body, dress, hair, armL: arms[0], armR: arms[1] });
}

// tubuh berbulu hemat: gumpalan halus ditambah jumbai di tepinya
const tufts = (list) => list.map(([x, y, z, rz, s = 1]) => at(cone(0.08 * s, 0.24 * s, 4), [x, y, z], [0, 0, rz], [1, 1, 0.6]));

function makeGenderuwo() {
  const { g, body } = root();
  body.scale.setScalar(0.9);
  const fur = 0x4a352c, skin = 0x8f6a58, horn = 0xe8dcc0, cloth = 0xc09050;
  const torso = pivot(body, [0, 0.95, 0]);
  mesh(paint('gdrTorso', () => [
    [fur, [dot([0, 0.22, 0], [0.45, 0.45, 0.35]), at(sph(1, 14, 10), [0, 0.78, -0.08], [0, 0, 0], [0.74, 0.5, 0.42]), ...tufts([[-0.6, 1.14, -0.1, 0.7], [0.6, 1.14, -0.1, -0.7], [-0.3, 1.28, -0.15, 0.3], [0.3, 1.28, -0.15, -0.3]])]],
    [skin, [dot([0, 0.24, 0.2], [0.32, 0.34, 0.2]), ...[-1, 1].map((k) => dot([k * 0.24, 0.78, 0.24], [0.29, 0.22, 0.15]))]],
    [cloth, [at(cyl(0.45, 0.5, 0.26, 18, true), [0, -0.1, 0], [0, 0, 0], [1, 1, 0.86]), ...[-1, 0, 1].map((k) => at(cone(0.21, 0.42, 4), [k * 0.24, -0.34, 0.36 - Math.abs(k) * 0.07], [PI, 0, 0], [1, 1, 0.22]))]],
    [0x6e4a24, [at(tor(0.46, 0.04, 22), [0, 0.04, 0], [PI / 2, 0, 0], [1, 0.86, 1]), ...[-2, -1, 0, 1, 2].map((i) => seg([i * 0.16 - 0.07, -0.22, 0.45 - i * i * 0.02], [i * 0.16 + 0.07, -0.04, 0.45 - i * i * 0.02], 0.012, 0.012, 4))]],
  ]), 'paint', torso);
  const head = pivot(torso, [0, 1.36, 0.2]);
  mesh(paint('gdrSkull', () => [
    [fur, [dot([0, 0.08, -0.08], [0.46, 0.45, 0.35]), dot([0, -0.16, -0.14], [0.42, 0.4, 0.26]), ...tufts([[0, 0.52, -0.05, 0, 1.3], [-0.2, 0.47, -0.05, 0.4], [0.2, 0.47, -0.05, -0.4], [-0.46, -0.1, -0.05, 2.0], [0.46, -0.1, -0.05, -2.0]])]],
    [skin, [dot([0, 0, 0.2], [0.31, 0.3, 0.2]), dot([0, -0.12, 0.34], [0.22, 0.16, 0.14]), dot([0, -0.03, 0.47], [0.1, 0.065, 0.06]), ...[-1, 1].map((k) => lock([[k * 0.36, 0, 0.1], [k * 0.5, 0.07, 0.07], [k * 0.62, 0.22, 0.02]], 0.085, 0.004, 7, 0.5))]],
    [0x241812, [...[-1, 1].map((k) => seg([k * 0.02, 0.12, 0.43], [k * 0.29, 0.21, 0.32], 0.07, 0.035, 6)), dot([0, -0.2, 0.45], [0.14, 0.035, 0.04])]],
    [fur, [-2, -1, 0, 1, 2].map((i) => at(cone(0.11, 0.3, 5), [i * 0.11, -0.4 + Math.abs(i) * 0.05, 0.3], [PI + 0.2, 0, i * 0.18]))],
    [horn, [...[-1, 1].map((k) => lock([[k * 0.26, 0.3, 0.1], [k * 0.52, 0.4, 0.08], [k * 0.56, 0.62, 0.1], [k * 0.44, 0.76, 0.12]], 0.11, 0.004, 14)), ...[-1, 1].map((k) => at(cone(0.04, 0.15, 6), [k * 0.1, -0.14, 0.48], [-0.2, 0, -k * 0.15]))]],
  ]), 'paint', head);
  const eyes = mesh(bake('gdrGlare', () => [-1, 1].map((k) => at(sph(1, 10, 8), [k * 0.13, 0.07, 0.42], [0, k * 0.3, k * 0.3], [0.085, 0.052, 0.045]))), 'eyeHoney', head, { shadow: false });
  const [armL, armR] = pair(torso, 'gdrArm', 0.68, 0.92, 0, (s) => [
    [fur, [seg([0, 0, 0], [s * 0.2, -0.45, 0], 0.23, 0.18, 8), dot([0, -0.02, 0], [0.26, 0.24, 0.24]), seg([s * 0.2, -0.45, 0], [s * 0.2, -0.9, 0.12], 0.19, 0.23, 8), ...tufts([[s * 0.34, -0.42, 0, s * 2.2]])]],
    [skin, [dot([s * 0.2, -1.04, 0.14], [0.2, 0.18, 0.19]), ...[0, 1, 2].map((i) => dot([s * 0.2 - 0.09 + i * 0.09, -1.1, 0.3], [0.05, 0.08, 0.05]))]],
  ]);
  const [legL, legR] = pair(body, 'gdrLeg', 0.26, 0.86, 0, () => [[fur, [seg([0, 0, 0], [0, -0.66, 0], 0.26, 0.17, 9)]], [skin, [dot([0, -0.76, 0.1], [0.19, 0.1, 0.27])]]]);
  return finalize(g, { body, torso, head, eyes, armL, armR, legL, legR });
}

// ---------- Hantu lokal Wave 4 ----------
// Cahaya oranyenya berasal dari satu PointLight tetap milik engine; menambah lampu
// saat bermain akan memaksa semua shader dikompilasi ulang.
export function createBanaspatiModel() {
  const g = new THREE.Group(), body = pivot(g, [0, 0.95, 0]);
  body.rotation.y = FACE_HOUSE;
  const R = 0.46, f = face(R, [0, -0.05, 0.02], { skin: 0xffb21e, iris: 0x6a1a08, white: 0xfff4d0, brow: 0x8a2204, mouth: 'frown' });
  mesh(paint('banaCore', () => f.head), 'paintFire', body, { shadow: false });
  mesh(paint('banaOrbEyes', () => f.eyes), 'paintEye', body, { shadow: false });
  const flames = pivot(body);
  mesh(paint('banaBlaze', () => [[0xf4560c, [
    at(new THREE.SphereGeometry(0.52, 20, 14, PI / 2 + 1.0, PI * 2 - 2.0), [0, -0.05, 0]),
    lock([[0, 0.3, -0.08], [-0.12, 0.62, -0.08], [0.08, 0.82, -0.1], [-0.04, 1.04, -0.12]], 0.27, 0.003, 14, 0.6),
    ...[-1, 1].flatMap((k) => [
      lock([[k * 0.26, 0.28, -0.08], [k * 0.46, 0.5, -0.08], [k * 0.4, 0.78, -0.1]], 0.17, 0.003, 10, 0.6),
      lock([[k * 0.38, 0.06, -0.08], [k * 0.6, 0.18, -0.1], [k * 0.62, 0.46, -0.12]], 0.13, 0.003, 10, 0.6),
    ]),
    lock([[0, 0.1, -0.3], [0.04, 0.45, -0.5], [-0.03, 0.72, -0.62]], 0.24, 0.003, 10, 0.8),
  ]]]), 'paintFire', flames, { shadow: false });
  const ring = pivot(body);
  mesh(bake('banaSparks', () => [...Array(7)].flatMap((_, i) => { const a = (i / 7) * PI * 2, x = cos(a) * 0.88, z = sin(a) * 0.88, y = -0.42 + sin(a * 3) * 0.08; return [dot([x, y, z], [0.05, 0.06, 0.05]), at(cone(0.042, 0.13, 5), [x, y + 0.08, z])]; })), 'banaFlame', ring, { shadow: false });
  auraSprite(body, 'auraFire', [0, 0.05, -0.15], 2.4);
  return finalize(g, { body, flames, ring });
}

export function createLamporModel() {
  const g = new THREE.Group(), body = pivot(g, [0, 0.85, 0]);
  body.rotation.y = FACE_HOUSE;
  const green = 0x5f8f42, drape = 0x3f8a55, brass = 0xc79a4a, wood = 0x8a5a34;
  mesh(paint('keranda', () => [
    [green, [at(box(0.96, 0.46, 1.7), [0, -0.27, 0])]],
    [0x7aa85a, [at(box(1.06, 0.09, 1.8), [0, -0.02, 0])]],
    [brass, [-1, 1].flatMap((x) => [-1, 1].map((z) => at(box(0.13, 0.13, 0.13), [x * 0.45, -0.45, z * 0.81])))],
    [wood, [-1, 1].flatMap((k) => [at(cyl(0.065, 0.065, 2.45, 8), [k * 0.58, -0.3, 0], [PI / 2, 0, 0]), at(tor(0.075, 0.025, 8), [k * 0.58, -0.3, 0.55]), at(tor(0.075, 0.025, 8), [k * 0.58, -0.3, -0.55])])],
    [0x07100a, [at(new THREE.CircleGeometry(0.47, 20, 0, PI), [0, 0.02, 0.06], [0, 0, 0], [1, 1.2, 1]), dot([0, 0.13, 0.4], [0.35, 0.36, 0.32])]],
  ]), 'paint', body);
  const cloth = mesh(paint('kerandaDrape', () => [
    [drape, [
      at(new THREE.CylinderGeometry(0.55, 0.55, 0.95, 20, 1, true, -PI / 2, PI), [0, 0, -0.355], [-PI / 2, 0, 0], [1, 1, 1.18]),
      at(new THREE.CircleGeometry(0.55, 20, 0, PI), [0, 0, -0.82], [0, PI, 0], [1, 1.18, 1]),
    ]],
    [0x2c6a42, [
      at(tor(0.51, 0.07, 22, PI), [0, 0, 0.12], [0, 0, 0], [1, 1.19, 1]),
      // tirai tersibak di kiri dan kanan bukaan
      ...[-1, 1].map((k) => lock([[k * 0.05, 0.57, 0.1], [k * 0.33, 0.42, 0.11], [k * 0.43, 0.18, 0.13], [k * 0.46, 0.0, 0.15]], 0.07, 0.13, 10, 0.4)),
    ]],
  ]), 'paint', body);
  mesh(bake('lamporGlare', () => [-1, 1].map((k) => at(sph(1, 10, 8), [k * 0.14, 0.27, 0.69], [-0.55, k * 0.2, k * 0.42], [0.12, 0.068, 0.055]))), 'eyeLampor', body, { shadow: false });
  mesh(bake('lamporHaze', () => [[-0.78, 0.35, 0.3], [0.8, 0.55, -0.2], [0.72, -0.1, 0.75]].flatMap(([x, y, z]) => [dot([x, y, z], [0.09, 0.1, 0.09]), lock([[x, y + 0.05, z], [x * 1.08, y + 0.2, z - 0.04], [x * 0.96, y + 0.34, z - 0.1]], 0.07, 0.003, 8)])), 'auraHaze', body, { shadow: false });
  auraSprite(body, 'auraViolet', [0, 0.1, -0.3], 2.8);
  return finalize(g, { body, cloth });
}

export function createKolorIjoModel() {
  const { g, body } = root();
  const skin = 0x64bc3c, deep = 0x1f6a2c, horn = 0xefe4c4, shorts = 0x2f8a34;
  const torso = pivot(body, [0, 0.66, 0]);
  torso.rotation.x = 0.2;
  mesh(paint('ijoTrunk', () => [
    [skin, [dot([0, 0.17, 0], [0.19, 0.25, 0.15]), ...[-1, 1].map((k) => dot([k * 0.09, 0.27, 0.09], [0.11, 0.08, 0.07]))]],
    [shorts, [at(cyl(0.185, 0.23, 0.18, 14, true), [0, -0.02, 0], [0, 0, 0], [1, 1, 0.85]), ...[-1, 1].map((k) => at(cone(0.12, 0.18, 4), [k * 0.1, -0.14, 0.14], [PI, 0, 0], [1, 1, 0.25]))]],
  ]), 'paint', torso);
  const R = 0.39, head = headOn(torso, 'ijo', [0, 0.72, 0.04], R, { skin, iris: 0x1a1a08, white: 0xf2e850, brow: deep, mouth: 'open', fangs: true }, [
    [skin, ears(R, 1.35)],
    [deep, [at(new THREE.SphereGeometry(R * 1.07, 18, 7, 0, PI * 2, 0, 0.9), [0, 0.01, -0.02], [-0.3, 0, 0]), at(new THREE.SphereGeometry(R * 1.06, 16, 9, PI, PI, 0.2, 1.8), [0, 0, -0.03]),
      ...[...Array(11)].map((_, i) => { const a = i * 2.4, x = cos(a) * R * 0.7, z = sin(a) * R * 0.55 - 0.08; return lock([[x * 0.8, R * 0.7, z], [x * 1.25, R * 1.2, z - 0.05], [x * 1.45, R * (1.45 + 0.2 * sin(i)), z - 0.18]], R * 0.27, 0.003, 9, 0.7); })]],
    [horn, [-1, 1].map((k) => lock([[k * R * 0.5, R * 0.62, R * 0.62], [k * R * 0.66, R * 0.95, R * 0.74], [k * R * 0.56, R * 1.28, R * 0.74]], R * 0.17, 0.004, 8))],
  ]);
  head.rotation.x = -0.16;
  const [armL, armR] = pair(torso, 'ijoArm', 0.22, 0.32, 0, () => [[skin, [seg([0, 0, 0], [0, -0.22, 0], 0.07, 0.052, 7), seg([0, -0.22, 0], [0, -0.4, 0.06], 0.055, 0.045, 7), ...fist(0, -0.45, 0.07, 0.95)]]]);
  const [legL, legR] = pair(body, 'ijoLeg', 0.11, 0.66, 0, () => [
    [skin, [seg([0, 0, 0], [0, -0.3, 0.05], 0.09, 0.062, 7), seg([0, -0.3, 0.05], [0, -0.58, 0], 0.062, 0.045, 7), ...foot(0, -0.61, 0.07, 1.15)]],
    [shorts, [at(cyl(0.1, 0.115, 0.17, 12, true), [0, -0.08, 0.01])]],
  ]);
  return finalize(g, { body, torso, head, armL, armR, legL, legR });
}

// Organ kartun yang menggantung di bawah kepala melayang (Penanggal, Palasik).
function organs(parent, key, { lungs = false } = {}) {
  const trail = pivot(parent, [0, 1.14, 0]);
  const zig = (y) => [[-0.11, y, 0.06], [-0.05, y - 0.04, 0.11], [0.01, y + 0.01, 0.11], [0.07, y - 0.04, 0.11], [0.11, y - 0.01, 0.06]];
  mesh(paint(`${key}Organs`, () => [
    [0xe59a9a, [seg([0, 0.06, 0], [0, -0.1, 0.02], 0.035, 0.035, 8), at(sph(1, 12, 9), [0.05, -0.19, 0.04], [0, 0, 0.7], [0.12, 0.075, 0.07])]],
    [0xc25c64, [lock([[-0.12, -0.62, 0.04], [-0.19, -0.5, 0.04], [-0.18, -0.32, 0.05], [-0.06, -0.3, 0.06], [0.1, -0.31, 0.06], [0.19, -0.39, 0.05], [0.18, -0.55, 0.04], [0.08, -0.64, 0.04], [0.02, -0.72, 0.03], [0.03, -0.82, 0.02]], 0.055, 0.033, 30)]],
    [0xe8a0a0, [lock([...zig(-0.39), ...zig(-0.46).reverse(), ...zig(-0.53), ...zig(-0.59).reverse()], 0.032, 0.032, 56)]],
    [0x8a3a30, [at(sph(1, 12, 9), [-0.09, -0.21, 0.08], [0, 0, 0.35], [0.11, 0.075, 0.06])]],
    ...(lungs ? [[0xe8868c, [-1, 1].map((k) => at(sph(1, 10, 8), [k * 0.13, -0.09, -0.01], [0, 0, k * 0.3], [0.07, 0.12, 0.06]))], [0xc0303a, [dot([0, -0.07, 0.07], [0.055, 0.065, 0.045])]]] : []),
  ]), 'paint', trail);
  return trail;
}

export function createPalasikModel() {
  const { g, body } = root();
  const skin = 0xd9a47c, cloth = 0x8a3a2c, goldC = 0xe8b840;
  const robe = organs(body, 'palasik', { lungs: true }); // tanpa gaun: organ menggantikannya
  const R = 0.36, head = headOn(body, 'palasik', [0, 1.48, 0], R, { skin, blush: 0xd97a68, brow: 0x241612 }, [[0x2a1c18, [...[-1, 1].map((k) => dot([k * R * 0.9, -R * 0.05, -R * 0.1], [R * 0.22, R * 0.42, R * 0.4])), at(new THREE.SphereGeometry(R * 1.04, 16, 8, PI, PI, 0.4, 1.8), [0, 0, -0.03])]]]);
  // tengkuluk Minang: lilitan dengan dua ujung runcing
  const hair = pivot(head);
  mesh(paint('tengkuluk', () => [
    [cloth, [
      at(new THREE.SphereGeometry(R * 1.14, 20, 8, 0, PI * 2, 0, 1.05), [0, R * 0.06, -0.02], [-0.14, 0, 0]),
      at(cyl(R * 1.05, R * 1.02, R * 0.34, 20, true), [0, R * 0.68, -0.02], [-0.1, 0, 0]),
      ...[-1, 1].map((k) => lock([[k * R * 0.35, R * 0.85, 0], [k * R * 1.05, R * 1.25, 0], [k * R * 1.75, R * 1.72, -0.02]], R * 0.55, 0.004, 12, 0.6)),
      lock([[-R * 0.9, R * 0.6, 0], [-R * 1.22, -R * 0.1, R * 0.05], [-R * 1.15, -R * 0.9, R * 0.12]], R * 0.2, R * 0.26, 10, 0.35),
    ]],
    [goldC, [
      lock([[-R * 0.98, R * 0.5, R * 0.34], [-R * 0.4, R * 0.74, R * 0.92], [R * 0.4, R * 0.96, R * 0.82], [R * 0.95, R * 0.86, R * 0.3]], R * 0.05, R * 0.05, 18),
      dot([0, R * 0.5, R * 0.98], [R * 0.09, R * 0.11, R * 0.05]),
    ]],
  ]), 'paint', hair);
  const [armL, armR] = [pivot(body), pivot(body)]; // Palasik tidak berlengan; animasi tetap butuh sendinya
  mesh(paint('jasmine', () => [
    [0xfff8e4, [0, 1, 2, 3, 4, 5].map((i) => { const a = (i / 6) * PI * 2; return at(sph(1, 8, 6), [0.5 + cos(a) * 0.1, 0.97 + sin(a) * 0.1, 0.3], [0, 0, a], [0.11, 0.055, 0.03]); })],
    [0xf2c030, [dot([0.5, 0.97, 0.34], [0.045, 0.045, 0.03])]],
    [0x4a9a44, [seg([0.5, 0.9, 0.27], [0.4, 0.6, 0.27], 0.017, 0.017, 6), ...[-1, 1].map((k) => at(sph(1, 8, 6), [0.44 + k * 0.09, 0.7 - k * 0.04, 0.27], [0, 0, k * 0.6], [0.095, 0.042, 0.02]))]],
  ]), 'paintLit', body);
  auraSprite(body, 'auraViolet', [0, 0.85, -0.15], 2.4);
  return finalize(g, { body, robe, head, hair, armL, armR });
}

// ---------- Hantu Asia Tenggara ----------
function makeKrasue() {
  const { g, body } = root();
  const R = 0.4, hairC = 0x5a4034;
  const head = pivot(body, [0, 1.52, 0]), f = face(R, [0, 0, 0], { skin: 0xc98e66, blush: 0xe0806c, smile: true }), hair = pivot(head);
  mesh(paint('krasueFace', () => f.head), 'paintKrasue', head);
  mesh(paint('krasueOrbEyes', () => f.eyes), 'paintEye', head, { shadow: false });
  mesh(paint('krasueMane', () => [[hairC, [
    at(new THREE.SphereGeometry(R * 1.09, 18, 7, 0, PI * 2, 0, 1.0), [0, 0.01, -0.02], [-0.22, 0, 0]),
    at(new THREE.SphereGeometry(R * 1.08, 18, 9, PI * 0.9, PI * 1.2, 0.2, 2.1), [0, 0, -0.04]),
    lock([[-0.04, R * 1.04, R * 0.4], [-R * 0.55, R * 0.72, R * 0.9], [-R * 0.95, R * 0.1, R * 0.62]], R * 0.3, 0.006, 10, 0.45),
    lock([[-0.04, R * 1.04, R * 0.4], [R * 0.45, R * 0.66, R * 0.95], [R * 0.95, R * 0.14, R * 0.6]], R * 0.3, 0.006, 10, 0.45),
    lock([[0.02, R * 1.06, R * 0.3], [-R * 0.3, R * 0.8, R * 0.86], [-R * 0.62, R * 0.46, R * 0.86]], R * 0.3, 0.02, 10, 0.45),
    lock([[0.02, R * 1.06, R * 0.3], [R * 0.2, R * 0.82, R * 0.88], [R * 0.56, R * 0.5, R * 0.86]], R * 0.3, 0.02, 10, 0.45),
    ...[-1, 1].map((k) => lock([[k * R * 0.55, R * 0.7, -R * 0.2], [k * R * 1.12, R * 0.05, -R * 0.1], [k * R * 1.0, -R * 0.62, -R * 0.05], [k * R * 1.38, -R * 1.0, -R * 0.2]], R * 0.44, 0.012, 14, 0.6)),
    lock([[0, R * 0.2, -R * 0.7], [0, -R * 0.55, -R * 0.95], [0, -R * 1.25, -R * 1.2]], R * 0.85, 0.05, 12, 0.4),
    ...[-1, 1].map((k) => lock([[0, R * 1.02, R * 0.3], [k * R * 0.66, R * 0.8, R * 0.62], [k * R * 1.0, R * 0.22, R * 0.45]], R * 0.3, 0.02, 10, 0.5)),
    // gelombang rambut tersibak ke belakang
    ...[-1, -0.55, -0.1, 0.35, 0.8].map((k, i) => lock([[k * R * 0.8, R * 0.3, -R * 0.55], [k * R * 1.35, -R * 0.45, -R * 0.75], [k * R * 1.2, -R * 0.9, -R * 1.15], [k * R * 1.55, -R * (0.95 + (i % 2) * 0.3), -R * 1.55]], R * 0.36, 0.01, 12, 0.6)),
    ...[-1, 1].map((k) => lock([[k * R * 0.8, R * 0.45, R * 0.3], [k * R * 1.08, -R * 0.3, R * 0.35], [k * R * 0.86, -R * 0.82, R * 0.3], [k * R * 1.12, -R * 1.15, R * 0.2]], R * 0.24, 0.006, 12, 0.6)),
  ]]]), 'paintKrasue', hair);
  const trail = pivot(body, [0, 1.14, 0]);
  const zig = (y) => [[-0.11, y, 0.06], [-0.05, y - 0.04, 0.11], [0.01, y + 0.01, 0.11], [0.07, y - 0.04, 0.11], [0.11, y - 0.01, 0.06]];
  mesh(paint('krasueGlowGut', () => [
    [0x8fe06a, [seg([0, 0.04, 0], [0.0, -0.1, 0.02], 0.035, 0.035, 8), at(sph(1, 12, 9), [0.04, -0.17, 0.03], [0, 0, 0.7], [0.14, 0.085, 0.08])]],
    [0x52b846, [
      lock([[-0.12, -0.62, 0.04], [-0.19, -0.5, 0.04], [-0.18, -0.32, 0.05], [-0.06, -0.27, 0.06], [0.1, -0.29, 0.06], [0.19, -0.38, 0.05], [0.18, -0.55, 0.04], [0.08, -0.64, 0.04], [0.02, -0.72, 0.03], [0.03, -0.82, 0.02]], 0.058, 0.035, 30),
    ]],
    [0x9ee878, [lock([...zig(-0.38), ...zig(-0.45).reverse(), ...zig(-0.52), ...zig(-0.58).reverse()], 0.033, 0.033, 60)]],
  ]), 'paintLit', trail);
  auraSprite(body, 'auraMint', [0, 1.05, -0.2], 2.7);
  return finalize(g, { body, head, hair, trail });
}

function makePenanggal() {
  const { g, body } = root();
  const hairC = 0x2e2024, goldC = 0xf4c23c;
  const trail = organs(body, 'penanggal');
  const R = 0.39, head = headOn(body, 'penanggal', [0, 1.52, 0], R, { skin: 0xedc4a4, mouth: 'open', fangs: true, blush: 0xe08478 });
  const hair = pivot(head);
  mesh(paint('penanggalBun', () => [
    [hairC, [...hairCap(R), dot([0, R * 1.3, -R * 0.2], [R * 0.52, R * 0.45, R * 0.48]), ...[-1, 1].map((k) => lock([[k * R * 0.9, R * 0.3, R * 0.2], [k * R * 1.04, -R * 0.35, R * 0.35], [k * R * 0.86, -R * 0.75, R * 0.4]], R * 0.12, 0.004, 9, 0.6))]],
    [goldC, [
      at(new THREE.CylinderGeometry(R * 0.46, R * 0.46, R * 0.2, 14, 1, false, -PI / 2, PI), [0, R * 1.5, R * 0.14], [PI / 2, PI, 0]),
      ...[-1, 1].flatMap((k) => [[0.35, 1.7], [0.02, 1.32]].flatMap(([dy, x]) => [seg([0, R * 1.3, R * 0.05], [k * R * x, R * (1.3 + dy), 0], 0.015, 0.015, 5), at(new THREE.OctahedronGeometry(0.05), [k * R * x, R * (1.3 + dy), 0])])),
      ...[-1, 1].map((k) => dot([k * R * 1.02, -R * 0.42, R * 0.34], [0.035, 0.065, 0.03])),
    ]],
  ]), 'paint', hair);
  mesh(bake('penanggalWisp', () => [-1, 1].map((k) => lock([[k * 0.1, -0.1, -0.05], [k * 0.26, -0.3, -0.1], [k * 0.16, -0.55, -0.15], [k * 0.3, -0.78, -0.2]], 0.045, 0.003, 14))), 'mistViolet', trail, { shadow: false });
  const aura = auraSprite(body, 'auraViolet', [0, 0.95, -0.15], 2.5);
  return finalize(g, { body, head, hair, trail, aura });
}

function makeManananggal() {
  const { g, body } = root();
  const skin = 0xc99470, hairC = 0x2e2024, top = 0xe6d8b4;
  const torso = pivot(body, [0, 1.02, 0]);
  mesh(paint('mngTop', () => [
    [top, [skirt([[0.08, 0.3], [0.19, 0.22], [0.15, 0.06], [0.19, -0.08]], { tatter: 0.07, waves: 0.03 })]],
    [skin, [at(cyl(0.14, 0.15, 0.1, 14), [0, -0.09, 0], [0, 0, 0], [1, 1, 0.85]), seg([0, 0.28, 0], [0, 0.4, 0], 0.06, 0.06, 8)]],
    [0xb0303a, [at(cyl(0.155, 0.12, 0.06, 16), [0, -0.16, 0], [0, 0, 0], [1, 1, 0.85])]],
  ]), 'paint', torso);
  mesh(bake('mngSmoke', () => [-1, 0, 1].map((k) => lock([[k * 0.07, -0.18, 0], [k * 0.16, -0.34, 0.03], [-k * 0.07, -0.46, 0], [k * 0.07 + 0.06, -0.6, -0.04]], 0.075, 0.003, 14, 0.6))), 'mistGrey', torso, { shadow: false });
  const R = 0.39, head = headOn(torso, 'mng', [0, 0.68, 0.03], R, { skin, mouth: 'open', fangs: true, blush: 0xd9745c }, [[skin, ears(R, 0.6)]]);
  const hair = pivot(head);
  mesh(paint('mngMane', () => [[hairC, longHair(R, R * 1.9)]]), 'paint', hair);
  const [armL, armR] = pair(torso, 'mngArm', 0.19, 0.19, 0.02, (s) => [[skin, [seg([0, 0, 0], [s * 0.08, -0.4, 0], 0.045, 0.032, 6), ...palm(s * 0.09, -0.45, 0)]]]);
  // sayap kelelawar lebar: selaput berlekuk ditambah tulang jari
  const bones = [[0.7, 0.68], [1.62, 0.54], [1.46, -0.2], [0.9, -0.5]];
  const membrane = () => {
    const s = new THREE.Shape();
    s.moveTo(0, 0.12); s.lineTo(...bones[0]); s.quadraticCurveTo(1.14, 0.76, ...bones[1]);
    s.quadraticCurveTo(1.28, 0.2, ...bones[2]); s.quadraticCurveTo(1.06, -0.12, ...bones[3]); s.quadraticCurveTo(0.55, -0.1, 0.3, -0.36); s.quadraticCurveTo(0.14, -0.14, 0, -0.12);
    return at(new THREE.ShapeGeometry(s, 8));
  };
  const [wingL, wingR] = [-1, 1].map((k) => {
    const w = pivot(torso, [k * 0.1, 0.18, -0.18]);
    if (k < 0) w.scale.x = -1;
    mesh(paint('mngWing', () => [
      [0x8a6070, [membrane()]],
      [0x4a2e3c, [lock([[0, 0, 0.01], [0.36, 0.42, 0.02], [...bones[0], 0.01]], 0.045, 0.03, 8), ...bones.slice(1).map(([x, y]) => lock([[...bones[0], 0.01], [(0.7 + x) / 2, (0.68 + y) / 2 + 0.05, 0.02], [x, y, 0.01]], 0.028, 0.006, 8)), at(cone(0.035, 0.18, 5), [0.7, 0.8, 0.01])]],
    ]), 'paint', w);
    return w;
  });
  return finalize(g, { body, torso, head, hair, armL, armR, wingL, wingR });
}

function makeMaeNak() {
  const { g, body } = root();
  const skin = 0xc99470, red = 0xa8382c, deep = 0x8a3428, goldC = 0xf0bc3c;
  mesh(paint('nakBody', () => [
    [deep, [skirt([[0.18, 1.02], [0.23, 0.8], [0.22, 0.45], [0.26, 0.12]], { waves: 0.03 })]],
    [skin, [at(lathe([[0.16, 0.98], [0.14, 1.1], [0.18, 1.27], [0.16, 1.4], [0.06, 1.48], [0, 1.48]], 18), [0, 0, 0], [0, 0, 0], [1, 1, 0.8]), ...[-1, 1].flatMap((k) => foot(k * 0.09, 0.05, 0.07, 0.85))]],
    [red, [at(cyl(0.19, 0.17, 0.2, 18, true), [0, 1.23, 0], [0, 0, -0.16], [1, 1, 0.84]), lock([[-0.04, 1.2, 0.16], [0.12, 1.37, 0.14], [0.19, 1.44, 0.0], [0.19, 1.3, -0.15], [0.25, 0.9, -0.2], [0.33, 0.6, -0.18]], 0.085, 0.045, 18, 0.45)]],
    [goldC, [at(tor(0.19, 0.035, 22), [0, 1.01, 0], [PI / 2, 0, 0], [1, 0.82, 1]), dot([0, 1.01, 0.17], [0.06, 0.06, 0.035]), at(cyl(0.262, 0.272, 0.09, 26, true), [0, 0.2, 0], [0, 0, 0], [1, 1, 0.86])]],
  ]), 'paint', body);
  const R = 0.39, head = headOn(body, 'nak', [0, 1.82, 0.02], R, { skin, blush: 0xd9745c });
  const hair = pivot(head);
  mesh(paint('nakMane', () => [[0x3a2620, longHair(R, R * 2.6)]]), 'paint', hair);
  // lengan sepanjang 1 satuan; engine menskalakan `sleeve` dan menggeser `hand` saat menyerang
  const arms = [-1, 1].map((k) => {
    const j = pivot(body, [k * 0.19, 1.36, 0.02]);
    const sleeve = mesh(paint('nakArm', () => [[skin, [at(cyl(0.048, 0.033, 1, 8), [0, -0.5, 0])]]]), 'paint', j);
    const tip = pivot(j);
    mesh(paint(`nakPalm${k}`, () => [[skin, palm(0, -0.04, 0)], ...(k < 0 ? [[0xece0c0, [dot([0, -0.25, 0.02], [0.14, 0.15, 0.12]), at(cone(0.07, 0.12, 7), [0, -0.1, 0.02], [PI, 0, 0]), ...[-1, 1].map((n) => at(sph(1, 7, 5), [n * 0.05, -0.05, 0.02], [0, 0, -n * 0.7], [0.03, 0.08, 0.025]))]]] : [])]), 'paint', tip);
    return { joint: j, sleeve, hand: tip };
  });
  return finalize(g, { body, head, hair, arms });
}

function makePhiPop() {
  const { g, body } = root();
  const skin = 0xae8264, rag = 0x8a765a, hairC = 0x4a3426, claw = 0x8a6048;
  const torso = pivot(body, [0, 0.58, 0]);
  torso.rotation.x = 0.6; // membungkuk
  mesh(paint('popTunic', () => [
    [rag, [skirt([[0.08, 0.44], [0.18, 0.36], [0.14, 0.1], [0.21, -0.08], [0.28, -0.28]], { tatter: 0.1, waves: 0.07 })]],
    [0x6a3a24, [at(tor(0.155, 0.038, 18), [0, 0.08, 0], [PI / 2, 0, 0], [1, 0.85, 1])]],
  ]), 'paint', torso);
  const R = 0.39, head = headOn(torso, 'pop', [0, 0.76, 0.1], R, { skin, socket: 0x4a2a2a, iris: null, white: 0xfff6c8, brow: 0x241410, mouth: 'open', fangs: true }, [[skin, ears(R, 0.5)]]);
  head.rotation.x = -0.55;
  const hair = pivot(head);
  mesh(paint('popMane', () => [[hairC, [
    ...hairCap(R),
    ...[...Array(13)].map((_, i) => { const a = PI * (-0.18 + (i / 12) * 1.36), x = cos(a), y = sin(a), w = 0.08 * (i % 2 ? 1 : -1); return lock([[x * R * 0.85, y * R * 0.8, -R * 0.3], [x * R * 1.45 + w, y * R * 1.2, -R * 0.45], [x * R * 1.55 - w, y * R * 1.5 - R * 0.35, -R * 0.55], [x * R * 1.95 + w, y * R * 1.6 - R * 0.55, -R * 0.5]], R * 0.3, 0.004, 14, 0.6); }),
  ]]]), 'paint', hair);
  const [armL, armR] = pair(torso, 'popArm', 0.2, 0.32, 0.03, () => [[skin, [seg([0, 0, 0], [0, -0.26, 0], 0.055, 0.04, 6), seg([0, -0.26, 0], [0, -0.5, 0.03], 0.04, 0.032, 6)]], [claw, claws(0, -0.55, 0.04)]]);
  const [legL, legR] = pair(body, 'popLeg', 0.11, 0.58, 0, () => [[skin, [seg([0, 0, 0], [0, -0.28, 0.05], 0.065, 0.046, 6), seg([0, -0.28, 0.05], [0, -0.52, 0], 0.046, 0.033, 6), ...foot(0, -0.54, 0.07, 0.95)]]]);
  auraSprite(body, 'auraRed', [0, 0.9, -0.2], 2.0);
  return finalize(g, { body, torso, head, hair, armL, armR, legL, legR });
}

function makeAswang() {
  const { g, body } = root();
  const fur = 0x454250, deep = 0x2c2a34, fang = 0xf4ecd8;
  const torso = pivot(body, [0, 0.66, 0]);
  mesh(paint('aswTrunk', () => [
    [fur, [at(sph(1, 14, 10), [0, 0.1, 0.22], [0, 0, 0], [0.33, 0.32, 0.35]), at(sph(1, 14, 10), [0, 0.02, -0.3], [0.1, 0, 0], [0.22, 0.22, 0.4]), ...[...Array(7)].map((_, i) => at(cone(0.09, 0.24, 4), [0, 0.38 - i * 0.022, 0.3 - i * 0.13], [-0.9, 0, 0], [0.6, 1, 1])),
      lock([[0, 0.08, -0.62], [0, 0.22, -0.92], [0.02, 0.46, -1.0], [0, 0.68, -0.86]], 0.17, 0.006, 16, 0.8)]],
  ]), 'paintDark', torso);
  const head = pivot(torso, [0, 0.42, 0.55]);
  mesh(paint('aswHead', () => [
    [fur, [dot([0, 0, 0], [0.34, 0.3, 0.28]), ...[-1, 1].flatMap((k) => [at(cone(0.15, 0.42, 4), [k * 0.22, 0.35, -0.03], [-0.1, 0, -k * 0.32], [1, 1, 0.5]), ...[0, 1].map((i) => lock([[k * 0.24, -0.02 - i * 0.11, 0.06], [k * 0.4, -0.1 - i * 0.12, 0.04], [k * 0.52, -0.1 - i * 0.2, -0.02]], 0.085, 0.004, 7, 0.6))]), dot([0, -0.07, 0.27], [0.17, 0.11, 0.16]), dot([0, -0.23, 0.22], [0.13, 0.06, 0.13])]],
    [deep, [dot([0, -0.01, 0.43], [0.07, 0.048, 0.045]), ...[-1, 1].map((k) => seg([k * 0.03, 0.11, 0.33], [k * 0.25, 0.2, 0.22], 0.04, 0.02, 5))]],
    [0x9a4a58, [dot([0, -0.155, 0.3], [0.12, 0.05, 0.1])]],
    [0x7a5a66, [-1, 1].map((k) => at(cone(0.08, 0.26, 4), [k * 0.222, 0.35, 0.045], [-0.1, 0, -k * 0.32], [1, 1, 0.3]))],
    [fang, [-0.085, -0.03, 0.03, 0.085].flatMap((x, i) => [at(cone(0.02, i % 3 ? 0.06 : 0.12, 5), [x, -0.14 - (i % 3 ? 0 : 0.02), 0.4], [PI, 0, 0]), at(cone(0.016, i % 3 ? 0.045 : 0.08, 5), [x * 0.85, -0.2, 0.34])])],
  ]), 'paintDark', head);
  const eyes = mesh(bake('aswGlare', () => [-1, 1].map((k) => at(sph(1, 10, 8), [k * 0.14, 0.065, 0.265], [0, k * 0.3, k * 0.42], [0.09, 0.052, 0.04]))), 'eyeMoon', head, { shadow: false });
  const legs = [[-0.2, 0.34], [0.2, 0.34], [-0.18, -0.48], [0.18, -0.48]].map(([x, z]) => {
    const j = pivot(body, [x, 0.66, z]);
    mesh(paint('aswLeg', () => [[fur, [seg([0, 0, -0.02], [0, -0.3, 0.05], 0.11, 0.065, 7), seg([0, -0.3, 0.05], [0, -0.57, 0.02], 0.065, 0.05, 7), ...claws(0, -0.59, 0.07, 1.15)]]]), 'paintDark', j);
    return j;
  });
  return finalize(g, { body, torso, head, eyes, legs });
}

function makeMaDa() {
  const { g, body } = root();
  const skin = 0x9fdcd4, hairC = 0x8fd8e4, cloth = 0x5f7a68;
  mesh(paint('madaBody', () => [
    [cloth, [skirt([[0.09, 1.24], [0.19, 1.16], [0.16, 0.95], [0.22, 0.68], [0.32, 0.4]], { tatter: 0.13, waves: 0.08 })]],
    [0x45584a, [at(tor(0.17, 0.022, 18), [0, 0.93, 0], [PI / 2, 0, 0], [1, 0.86, 1]), seg([-0.15, 1.02, 0.14], [0.11, 1.27, 0.1], 0.025, 0.025, 5)]],
    [skin, [-1, 1].flatMap((k) => [seg([k * 0.09, 0.48, 0], [k * 0.09, 0.07, 0.02], 0.052, 0.038, 6), ...foot(k * 0.09, 0.05, 0.06, 0.75)]).concat(seg([0, 1.2, 0], [0, 1.4, 0], 0.065, 0.065, 8))],
  ]), 'paint', body);
  const R = 0.41, head = headOn(body, 'mada', [0, 1.7, 0.03], R, { skin, iris: 0x1f7890, white: 0xf4ffff, brow: 0x9fdcd4, blush: 0x78c0c8 }, [[skin, ears(R, 0.8)]]);
  const hair = pivot(head);
  mesh(paint('madaMane', () => [
    [hairC, [...longHair(R, R * 2.3), lock([[0, R * 1.04, R * 0.36], [R * 0.18, R * 0.6, R * 0.98], [-R * 0.1, R * 0.28, R * 1.02]], R * 0.2, 0.004, 10, 0.45)]],
    // teratai di atas daunnya
    [0x4f9a48, [at(cyl(R * 0.62, R * 0.62, 0.025, 14), [R * 0.2, R * 1.1, 0], [0.12, 0, -0.18])]],
    [0xfdfdf4, [0, 1, 2, 3, 4, 5, 6].map((i) => { const a = (i / 7) * PI * 2; return lock([[R * 0.2, R * 1.13, 0], [R * 0.2 + cos(a) * R * 0.3, R * 1.3, sin(a) * R * 0.3], [R * 0.2 + cos(a) * R * 0.44, R * 1.48, sin(a) * R * 0.44]], R * 0.14, 0.003, 7, 0.6); })],
    [0xf2c838, [dot([R * 0.2, R * 1.28, 0], [R * 0.14, R * 0.11, R * 0.14])]],
  ]), 'paint', hair);
  const [armL, armR] = pair(body, 'madaArm', 0.2, 1.15, 0.02, (s) => [[skin, [seg([0, 0, 0], [s * 0.06, -0.44, 0], 0.042, 0.03, 6), ...palm(s * 0.07, -0.49, 0)]]]);
  mesh(bake('madaSplash', () => [
    at(tor(0.42, 0.03, 30), [0, 0.035, 0], [PI / 2, 0, 0]),
    ...[...Array(9)].flatMap((_, i) => { const a = (i / 9) * PI * 2, x = cos(a), z = sin(a), h = 0.2 + (i % 3) * 0.07; return [lock([[x * 0.42, 0.02, z * 0.42], [x * 0.53, h, z * 0.53], [x * 0.65, h * 0.7, z * 0.65]], 0.06, 0.004, 8), dot([x * 0.7, h + 0.06, z * 0.7], [0.028, 0.034, 0.028])]; }),
  ]), 'water', body, { shadow: false });
  return finalize(g, { body, head, hair, armL, armR });
}

function makeHantuRaya() {
  const { g, body } = root();
  body.scale.setScalar(0.82);
  const plate = 0x4a4656, dark = 0x2a2732, skin = 0x565064, goldC = 0xffc93c;
  const torso = pivot(body, [0, 0.98, 0]);
  mesh(paint('rayaCuirass', () => [
    [dark, [dot([0, 0.24, 0], [0.34, 0.34, 0.27]), at(cyl(0.38, 0.47, 0.26, 12, true), [0, 0.02, 0], [0, 0, 0], [1, 1, 0.82]), ...[-1, 0, 1].map((k) => at(cone(0.19, 0.5, 4), [k * 0.23, -0.27, 0.32 - Math.abs(k) * 0.07], [PI, 0, 0], [1, 1, 0.22]))]],
    [plate, [dot([0, 0.78, 0], [0.6, 0.45, 0.36]), ...[-1, 1].map((k) => at(sph(1, 10, 8), [k * 0.23, 0.86, 0.23], [0, k * 0.25, k * 0.15], [0.3, 0.23, 0.17])), dot([0, 0.46, 0.17], [0.26, 0.2, 0.15])]],
    [goldC, [at(tor(0.37, 0.045, 18), [0, 0.16, 0], [PI / 2, 0, 0], [1, 0.82, 1]), ...[-1, 1].flatMap((k) => [lock([[0, 0.6, 0.37], [k * 0.26, 0.7, 0.4], [k * 0.5, 0.95, 0.24]], 0.022, 0.012, 10), seg([k * 0.04, 0.52, 0.32], [k * 0.2, 0.32, 0.27], 0.018, 0.018, 5)]), at(new THREE.OctahedronGeometry(0.11), [0, 0.15, 0.33], [0, 0, 0], [1, 1.1, 0.5])]],
  ]), 'paintDark', torso);
  const head = pivot(torso, [0, 1.33, 0.14]);
  mesh(paint('rayaHead', () => [
    [skin, [dot([0, 0, 0], [0.37, 0.36, 0.34]), dot([0, -0.15, 0.2], [0.23, 0.15, 0.17]), dot([0, -0.04, 0.34], [0.07, 0.055, 0.06]), ...[-1, 1].map((k) => lock([[k * 0.33, -0.02, 0], [k * 0.5, 0.06, -0.03], [k * 0.66, 0.24, -0.06]], 0.085, 0.004, 8, 0.45))]],
    [dark, [...[-1, 1].map((k) => seg([k * 0.02, 0.09, 0.36], [k * 0.29, 0.2, 0.28], 0.06, 0.03, 6)), dot([0, -0.2, 0.34], [0.13, 0.035, 0.04])]],
    [0xb9b2a4, [-1, 1].map((k) => lock([[k * 0.22, 0.24, 0.02], [k * 0.55, 0.36, 0], [k * 0.63, 0.62, 0], [k * 0.46, 0.88, 0.02]], 0.13, 0.004, 16))],
    [0xf0e6c8, [-1, 1].map((k) => at(cone(0.04, 0.14, 6), [k * 0.1, -0.15, 0.37], [-0.2, 0, -k * 0.15]))],
  ]), 'paintDark', head);
  const eyes = mesh(bake('rayaGlare', () => [-1, 1].map((k) => at(sph(1, 10, 8), [k * 0.14, 0.05, 0.325], [0, k * 0.3, k * 0.35], [0.1, 0.05, 0.04]))), 'eyeEmber', head, { shadow: false });
  const flame = (x, y, z, s) => [dot([x, y, z], [0.085 * s, 0.1 * s, 0.085 * s]), lock([[x, y + 0.04 * s, z], [x + 0.06 * s, y + 0.18 * s, z], [x - 0.02 * s, y + 0.34 * s, z - 0.04]], 0.075 * s, 0.003, 8)];
  const arms = [-1, 1].map((s) => {
    const j = pivot(torso, [s * 0.62, 0.95, 0]);
    mesh(paint(`rayaLimb${s}`, () => [
      [skin, [seg([0, 0, 0], [s * 0.13, -0.46, 0], 0.15, 0.12, 8), dot([s * 0.19, -1.06, 0.08], [0.17, 0.17, 0.16])]],
      [plate, [seg([s * 0.13, -0.46, 0], [s * 0.18, -0.92, 0.07], 0.19, 0.15, 8), at(new THREE.SphereGeometry(0.34, 14, 6, 0, PI * 2, 0, PI / 2), [s * 0.05, 0.0, 0], [0, 0, -s * 0.55])]],
      [goldC, [at(tor(0.335, 0.035, 18), [s * 0.05, 0, 0], [PI / 2, 0, -s * 0.55]), at(tor(0.19, 0.028, 8), [s * 0.13, -0.49, 0], [PI / 2, 0, 0]), at(tor(0.155, 0.028, 8), [s * 0.18, -0.9, 0.07], [PI / 2, 0, 0])]],
      [0x77727c, [at(cone(0.09, 0.34, 6), [s * 0.27, 0.36, 0], [0, 0, -s * 0.6])]],
    ]), 'paintDark', j);
    mesh(bake(`rayaWisp${s}`, () => [...flame(s * 0.42, -0.72, 0.14, 1.7), ...flame(s * 0.36, 0.42, -0.08, 1.45)]), 'flameTeal', j, { shadow: false });
    j.rotation.z = s * 0.14;
    return j;
  });
  const [legL, legR] = [-1, 1].map((s) => {
    const j = pivot(body, [s * 0.24, 0.9, 0]);
    mesh(paint('rayaGreave', () => [
      [skin, [seg([0, 0, 0], [0, -0.45, 0.02], 0.17, 0.13, 8)]],
      [plate, [seg([0, -0.45, 0.02], [0, -0.8, 0], 0.14, 0.17, 8), dot([0, -0.82, 0.08], [0.18, 0.09, 0.25])]],
      [goldC, [at(tor(0.14, 0.026, 8), [0, -0.46, 0.02], [PI / 2, 0, 0])]],
    ]), 'paintDark', j);
    return j;
  });
  auraSprite(body, 'auraCyan', [0, 1.6, -0.45], 3.8);
  auraSprite(body, 'auraCyan', [0, 0.3, 0], 2.4);
  return finalize(g, { body, torso, head, eyes, armL: arms[0], armR: arms[1], legL, legR });
}

// Raja Hantu yang sudah lepas (boss Stage 10), dengan perisai fase 3.
function makeRaja() {
  const { g, body } = root(), parts = buildKing(body, [0, 0, 0]);
  parts.shield = mesh(bake('kingShield', () => [at(new THREE.IcosahedronGeometry(1.15, 2), [0, 1.1, 0])]), 'kingShield', body, { shadow: false });
  parts.shield.visible = false;
  return finalize(g, { body, ...parts });
}

const UNIT_FACTORY = { melati: makeMelati, bambu: makeBambu, bawang: makeBawang, kendi: makeKendi, petasan: makePetasan };
const GHOST_FACTORY = { pocong: makePocong, tuyul: makeTuyul, kuntilanak: makeKuntilanak, genderuwo: makeGenderuwo, banaspati: createBanaspatiModel, lampor: createLamporModel, kolorijo: createKolorIjoModel, palasik: createPalasikModel, krasue: makeKrasue, penanggal: makePenanggal, manananggal: makeManananggal, maenak: makeMaeNak, phipop: makePhiPop, aswang: makeAswang, mada: makeMaDa, hanturaya: makeHantuRaya, raja: makeRaja };
export const createUnit = (type) => UNIT_FACTORY[type]();
// Aura cahaya volumetrik & partikel GPU yang mengorbit tiap hantu chibi
const GHOST_VFX_COLOR = {
  pocong: 0x8ef2e0, tuyul: 0x9cf08a, kuntilanak: 0x9edcff, genderuwo: 0xff8654,
  banaspati: 0xff9a38, lampor: 0x64f096, kolorijo: 0x72f068, palasik: 0xd888ff,
  krasue: 0x7cff8a, maenak: 0xffc864, penanggal: 0xff84a8, manananggal: 0xc284ff,
  phipop: 0x98b4ff, aswang: 0xff6e52, mada: 0x78e8ff, hanturaya: 0xffb24a,
};
let ghostSparkGeo;
function getGhostSparkGeo() {
  if (ghostSparkGeo) return ghostSparkGeo;
  const n = 16, pos = new Float32Array(n * 3), ph = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * PI * 2, r = 0.42 + (i % 3) * 0.16;
    pos[i * 3] = cos(a) * r; pos[i * 3 + 1] = 0.25 + (i / n) * 1.45; pos[i * 3 + 2] = sin(a) * r;
    ph[i * 3] = i * 1.37; ph[i * 3 + 1] = 0.9 + (i % 4) * 0.35; ph[i * 3 + 2] = 0.65 + (i % 3) * 0.25;
  }
  ghostSparkGeo = new THREE.BufferGeometry();
  ghostSparkGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  ghostSparkGeo.setAttribute('aSeed', new THREE.BufferAttribute(ph, 3));
  return ghostSparkGeo;
}
const ghostSparkMats = new Map();
function getGhostSparkMat(colorHex) {
  if (ghostSparkMats.has(colorHex)) return ghostSparkMats.get(colorHex);
  const uTime = { value: 0 };
  volUniforms.push(uTime);
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime, uColor: { value: new THREE.Color(colorHex) }, uMap: { value: dotTexture() } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aSeed; uniform float uTime; varying float vA;
      void main() {
        float ang = uTime * aSeed.y + aSeed.x;
        vec3 p = position;
        float r = length(p.xz);
        p.x = cos(ang) * r; p.z = sin(ang) * r;
        p.y = mod(p.y + uTime * 0.32 * aSeed.y, 1.75) + 0.15;
        vA = (1.0 - smoothstep(1.3, 1.9, p.y)) * (0.45 + 0.45 * sin(uTime * 3.0 + aSeed.x));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(15.0 * aSeed.z * (12.0 / max(1.0, -mv.z)), 2.5, 18.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform sampler2D uMap; varying float vA;
      void main() {
        vec4 t = texture2D(uMap, gl_PointCoord);
        if (t.a * vA < 0.02) discard;
        gl_FragColor = vec4(uColor * 1.4, t.a * vA);
      }`,
  });
  ghostSparkMats.set(colorHex, m);
  return m;
}
const ghostVolMats = new Map();
function getGhostVolCone(colorHex) {
  if (!ghostVolMats.has(colorHex)) {
    const c = createVolumetricCone(0.28, 0.72, 1.75, colorHex, 0.13);
    ghostVolMats.set(colorHex, { geo: c.geometry, mat: c.material });
  }
  const { geo, mat: vm } = ghostVolMats.get(colorHex);
  const m = new THREE.Mesh(geo, vm);
  m.position.y = 1.85;
  m.userData.shared = true;
  m.renderOrder = 2;
  return m;
}

export const createGhost = (type) => {
  const g = GHOST_FACTORY[type]();
  const c = GHOST_VFX_COLOR[type] || 0x8ef2e0;
  // Volumetric spectral glow + GPU orbiting spirit particles pada tiap hantu chibi
  g.add(getGhostVolCone(c));
  const sparks = new THREE.Points(getGhostSparkGeo(), getGhostSparkMat(c));
  sparks.userData.shared = true;
  g.add(sparks);
  return g;
};

// GPU Instancing: 1 draw call untuk cincin aura tanah seluruh hantu aktif di arena
export function createGhostRingPool(maxCount = 96) {
  const geo = new THREE.RingGeometry(0.46, 0.66, 24);
  geo.rotateX(-PI / 2);
  const uTime = { value: 0 };
  volUniforms.push(uTime);
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec3 vColor; varying vec2 vUv;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(0.5, 0.9, 0.85);
        #endif
        vec4 wp = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * wp;
      }`,
    fragmentShader: `
      uniform float uTime; varying vec3 vColor; varying vec2 vUv;
      void main() {
        float pulse = 0.72 + 0.28 * sin(uTime * 3.8);
        gl_FragColor = vec4(vColor * 1.25, 0.34 * pulse);
      }`,
  });
  const inst = new THREE.InstancedMesh(geo, m, maxCount);
  inst.count = 0;
  inst.frustumCulled = false;
  inst.renderOrder = 1;
  return inst;
}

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

function instanced(geo, material, matrices, parent, shadow = true, colors = null) {
  const m = new THREE.InstancedMesh(geo, mat(material), matrices.length);
  matrices.forEach((x, i) => m.setMatrixAt(i, x));
  if (colors) colors.forEach((c, i) => m.setColorAt(i, c));
  m.castShadow = shadow; m.receiveShadow = true;
  parent.add(m);
  return m;
}
// Kerucut cahaya volumetrik (god-ray / light cone) dengan Fresnel edge falloff & animasi debu di GPU
function createVolumetricCone(rTop, rBot, h, color, opacity = 0.2) {
  const uTime = { value: 0 };
  volUniforms.push(uTime);
  const geo = new THREE.CylinderGeometry(rTop, rBot, h, 24, 1, true);
  geo.translate(0, -h / 2, 0);
  const m = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uTime },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv; varying vec3 vNormalV; varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uOpacity; uniform float uTime;
      varying vec2 vUv; varying vec3 vNormalV; varying vec3 vViewDir;
      void main() {
        float fresnel = pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.75);
        float vertical = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float shimmer = 0.86 + 0.14 * sin(vUv.y * 12.0 - uTime * 1.4 + vUv.x * 18.0);
        float alpha = fresnel * vertical * shimmer * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }`,
  });
  const meshObj = new THREE.Mesh(geo, m);
  meshObj.renderOrder = 2;
  return meshObj;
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
  // cahaya hangat jendela rumah kampung + kusen silang kayu agar hangat tapi tidak silau
  mesh(bake('houseWindowWarm', () => [
    at(box(0.06, 0.92, 1.02), [-0.23, 2.2, -3.6]),
    at(box(0.06, 0.92, 1.02), [-0.23, 2.2, 3.6]),
  ]), 'windowWarm', g, { shadow: false });
  mesh(bake('houseWindowMullion', () => [
    ...[-3.6, 3.6].flatMap((z) => [
      at(box(0.09, 0.98, 0.08), [-0.21, 2.2, z]),
      at(box(0.09, 0.08, 1.08), [-0.21, 2.2, z]),
      at(box(0.1, 0.09, 1.16), [-0.21, 2.68, z]),
      at(box(0.1, 0.09, 1.16), [-0.21, 1.72, z]),
    ]),
  ]), 'woodDark', g, { shadow: false });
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
    const halo = new THREE.Sprite(aura(0xffaa44, 0.3));
    halo.position.set(0, -0.04, 0); halo.scale.set(1.45, 1.45, 1);
    l.add(halo);
    // Volumetric light cone dari lentera teras ke lantai kayu & Ustad
    const coneVol = createVolumetricCone(0.24, 2.6, 3.6, 0xffb85c, 0.2);
    coneVol.position.set(0.05, -0.08, 0);
    l.add(coneVol);
    const light = new THREE.PointLight(0xffa44c, 36, 14.5, 1.65);
    light.position.set(0.3, -0.1, 0);
    l.add(light);
    return { group: l, flame, halo, light, seed: z };
  });
  return lanterns;
}

function makeTrees(parent) {
  const banana = (x, z, s, rot) => {
    const g = pivot(parent, [x, 0, z]);
    g.scale.setScalar(s); g.rotation.y = rot;
    // batang pisang sedikit melengkung alami
    mesh(bake('bananaTrunk', () => [
      at(tube([[0, 0, 0], [0.06, 1.3, 0.04], [0.14, 2.6, 0.08], [0.16, 3.45, 0.08]], 0.22, 10)),
      at(cyl(0.28, 0.36, 0.6, 10), [0, 0.3, 0]),
    ]), 'bambooDry', g);
    const crown = pivot(g, [0.16, 3.42, 0.08]);
    mesh(bake('bananaLeaf', () => [...Array(12)].map((_, i) => {
      const tier = i % 3;
      return at(leaf(0.82 - tier * 0.1, 2.9 - tier * 0.35, 1.12 - tier * 0.15), [0, tier * 0.16, 0], [0.22 + tier * 0.3, i * 2.399, 0]);
    })), 'leaf', crown);
    // jantung pisang kecil menggantung di bawah tajuk
    mesh(bake('bananaBud', () => [
      at(tube([[0, 0, 0], [0.25, -0.3, 0.1], [0.32, -0.85, 0.15]], 0.035, 8)),
      at(sph(0.14, 10, 8), [0.32, -0.96, 0.15], [0, 0, 0], [0.85, 1.4, 0.85]),
    ]), 'onion', crown, { shadow: false });
    return crown;
  };
  const sway = [banana(-8.6, -8.4, 1, 0), banana(-5.9, -9.6, 1.25, 1.2), banana(9.6, -8.6, 1.1, 2.4), banana(12.6, -7.2, 0.85, 0.7), banana(15.6, 4.6, 1.1, 4)];

  // pohon beringin tua realistis: batang berakar banir, 7 dahan utama + ranting bercabang, akar gantung, & 460+ rumpun daun GPU-instanced
  const b = pivot(parent, [2.4, 0, -12.2]);
  const rnd = seeded(77);
  const boughs = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * PI * 2 + 0.35;
    const reach = 3.4 + (i % 3) * 0.85;
    const topY = 6.6 + (i % 3) * 0.75;
    boughs.push({ a, reach, topY, midX: cos(a) * reach * 0.55, midY: 4.9 + (i % 2) * 0.5, midZ: sin(a) * reach * 0.55, endX: cos(a) * reach, endY: topY, endZ: sin(a) * reach });
  }
  const branchTips = [];
  mesh(bake('beringinTrunk', () => {
    const l = [
      at(cyl(0.85, 1.55, 4.6, 14), [0, 2.3, 0]),
      at(cyl(0.6, 0.9, 2.2, 12), [0.1, 5.1, -0.05], [0.06, 0, -0.05]),
    ];
    // akar banir mencengkeram tanah
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * PI * 2;
      l.push(at(tube([[cos(a) * 0.65, 3.1, sin(a) * 0.65], [cos(a) * 1.25, 1.1, sin(a) * 1.25], [cos(a) * 2.35, -0.1, sin(a) * 2.35]], 0.22, 8)));
    }
    // 7 dahan utama melengkung & ranting bercabang
    for (const d of boughs) {
      l.push(at(tube([[cos(d.a) * 0.4, 4.1, sin(d.a) * 0.4], [d.midX, d.midY, d.midZ], [d.endX, d.endY, d.endZ]], 0.24, 10)));
      branchTips.push([d.endX, d.endY, d.endZ, 1.65], [d.midX, d.midY + 0.55, d.midZ, 1.35]);
      // 3 ranting anak per dahan utama
      for (let k = -1; k <= 1; k++) {
        const subA = d.a + k * 0.52;
        const sr = 1.45 + Math.abs(k) * 0.45;
        const sx = d.midX + cos(subA) * sr, sy = d.midY + 1.25 + (k === 0 ? 0.65 : 0.15), sz = d.midZ + sin(subA) * sr;
        l.push(at(tube([[d.midX, d.midY, d.midZ], [(d.midX + sx) * 0.5, (d.midY + sy) * 0.5 + 0.25, (d.midZ + sz) * 0.5], [sx, sy, sz]], 0.11, 7)));
        branchTips.push([sx, sy, sz, 1.3]);
      }
      // akar gantung beringin menjuntai dari dahan utama
      for (let k = 0; k < 4; k++) {
        const frac = 0.42 + k * 0.16;
        const rx = d.endX * frac + (rnd() - 0.5) * 0.45, rz = d.endZ * frac + (rnd() - 0.5) * 0.45;
        const top = d.midY + (d.endY - d.midY) * (frac - 0.2);
        const len = 2.4 + rnd() * 2.6;
        l.push(at(cyl(0.032, 0.014, len, 5), [rx, top - len / 2, rz]));
      }
    }
    branchTips.push([0, 7.6, 0, 1.85], [0.8, 7.1, 0.6, 1.5], [-0.9, 7.0, -0.5, 1.5]);
    return l;
  }), 'bark', b);

  // GPU Instancing: 460+ tangkai daun beringin bergoyang angin di ujung dahan & ranting (tidak lagi seperti bola/bukit!)
  const leafMats = [], leafCols = [];
  for (const [cx, cy, cz, rad] of branchTips) {
    const count = 14;
    for (let i = 0; i < count; i++) {
      const th = rnd() * PI * 2, ph = (rnd() - 0.35) * PI * 0.72;
      const rr = (0.35 + rnd() * 0.75) * rad;
      const px = cx + cos(th) * cos(ph) * rr;
      const py = cy + sin(ph) * rr * 0.68;
      const pz = cz + sin(th) * cos(ph) * rr;
      const sc = 0.85 + rnd() * 0.65;
      leafMats.push(matrix([px, py, pz], [(rnd() - 0.5) * 0.7, rnd() * PI * 2, (rnd() - 0.5) * 0.7], [sc, sc, sc]));
      // daun bagian atas lebih cerah terkena cahaya bulan, bagian bawah lebih teduh
      const light = 0.26 + Math.max(0, Math.min(1, (py - 5.2) / 3.6)) * 0.24 + (rnd() - 0.5) * 0.08;
      leafCols.push(new THREE.Color().setHSL(0.30 + (rnd() - 0.5) * 0.05, 0.44 + rnd() * 0.14, light));
    }
  }
  const sprigGeo = bake('beringinSprig', () => [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const a = (i / 7) * PI * 2;
    return at(leaf(0.36, 0.92, 0.65, 2, 4), [cos(a) * 0.1, (i % 3) * 0.08, sin(a) * 0.1], [0.42 + (i % 2) * 0.35, a, 0]);
  }));
  instanced(sprigGeo, 'leafWind', leafMats, b, true, leafCols);

  return sway;
}

function makeFence(parent) {
  const poles = [], rnd = seeded(5);
  for (let x = -10.6; x <= 10.4; x += 0.36) poles.push(matrix([x, 0.7, -6.4], [(rnd() - 0.5) * 0.08, rnd() * 3, (rnd() - 0.5) * 0.08], [1, 0.85 + rnd() * 0.35, 1]));
  instanced(bake('fencePole', () => cane(1.5, 0.085, [0, -0.75, 0], [0, 0, 0])), 'bambooDry', poles, parent);
  instanced(bake('fenceRail', () => [at(cyl(0.06, 0.06, 21, 8), [0, 0, 0], [0, 0, PI / 2])]), 'bambooDry', [0.45, 1.05].map((y) => matrix([-0.1, y, -6.28])), parent);
}

function makeGpuParticles(parent) {
  // Sistem partikel 100% GPU (vertex shader): kunang-kunang, bara lentera, dan debu cahaya malam
  const count = 420, rnd = seeded(4040);
  const pos = new Float32Array(count * 3), seed = new Float32Array(count * 3), kind = new Float32Array(count), col = new Float32Array(count * 3);
  const cFirefly = new THREE.Color(0xd8ff62), cEmber = new THREE.Color(0xffa642), cMote = new THREE.Color(0xcce2ff);
  for (let i = 0; i < count; i++) {
    const k = i < 200 ? 0 : i < 310 ? 1 : 2; // 0 = kunang-kunang, 1 = bara lentera/teras, 2 = debu cahaya bulan
    kind[i] = k;
    if (k === 0) {
      const front = rnd() < 0.36;
      pos[i * 3] = rnd() * 38 - 17; pos[i * 3 + 1] = 0.6 + rnd() * 3.8; pos[i * 3 + 2] = front ? 5.6 + rnd() * 7.5 : -6.2 - rnd() * 9.5;
      cFirefly.toArray(col, i * 3);
    } else if (k === 1) {
      pos[i * 3] = -11.8 + rnd() * 4.5; pos[i * 3 + 1] = 0.5 + rnd() * 3.8; pos[i * 3 + 2] = (rnd() - 0.5) * 11.0;
      cEmber.toArray(col, i * 3);
    } else {
      pos[i * 3] = rnd() * 34 - 14; pos[i * 3 + 1] = 0.4 + rnd() * 5.8; pos[i * 3 + 2] = (rnd() - 0.5) * 18.0;
      cMote.toArray(col, i * 3);
    }
    seed[i * 3] = rnd() * 60; seed[i * 3 + 1] = 0.4 + rnd() * 0.9; seed[i * 3 + 2] = 0.5 + rnd() * 1.1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  geo.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  const uTime = { value: 0 };
  const matP = new THREE.ShaderMaterial({
    uniforms: { uTime, uMap: { value: dotTexture() } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aSeed; attribute float aKind; attribute vec3 aColor;
      uniform float uTime;
      varying vec3 vColor; varying float vAlpha;
      void main() {
        vec3 p = position;
        float t = uTime * aSeed.y + aSeed.x;
        if (aKind < 0.5) {
          p.x += sin(t * 0.7) * 1.5; p.y += sin(t * 1.3) * 0.55; p.z += cos(t * 0.6) * 1.2;
          vAlpha = pow(0.5 + 0.5 * sin(t * 2.1), 2.5) * 0.95;
        } else if (aKind < 1.5) {
          p.y = mod(p.y + uTime * (0.45 * aSeed.y) + aSeed.x, 4.6) + 0.35;
          p.x += sin(t * 1.6) * 0.4; p.z += cos(t * 1.2) * 0.4;
          vAlpha = (1.0 - smoothstep(3.2, 4.8, p.y)) * (0.45 + 0.4 * sin(t * 4.0));
        } else {
          p.x += sin(t * 0.35) * 0.9; p.y += cos(t * 0.45) * 0.4; p.z += sin(t * 0.28) * 0.8;
          vAlpha = 0.28 + 0.22 * sin(t * 1.1);
        }
        vColor = aColor;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float sz = (aKind < 0.5 ? 24.0 : aKind < 1.5 ? 16.0 : 12.0) * aSeed.z;
        gl_PointSize = clamp(sz * (16.0 / max(1.0, -mv.z)), 2.0, 28.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D uMap;
      varying vec3 vColor; varying float vAlpha;
      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        if (tex.a * vAlpha < 0.01) discard;
        gl_FragColor = vec4(vColor * (1.25 + tex.a * 0.5), tex.a * vAlpha);
      }`,
  });
  const pts = new THREE.Points(geo, matP);
  pts.frustumCulled = false;
  parent.add(pts);
  return (t) => { uTime.value = t; };
}

function makeKentongan(parent) {
  // kentongan bambu khas pos ronda kampung di pinggir teras (di luar petak main)
  const g = pivot(parent, [-10.4, 0, -5.8]);
  g.rotation.y = 0.25;
  mesh(bake('kentonganFrame', () => [
    at(cyl(0.06, 0.08, 2.1, 8), [0, 1.05, 0]),
    at(cyl(0.05, 0.05, 0.9, 8), [0.35, 2.02, 0], [0, 0, PI / 2]),
    at(box(0.55, 0.08, 0.45), [0.32, 2.18, 0], [0, 0, -0.18]),
  ]), 'woodDark', g);
  const body = pivot(g, [0.48, 1.98, 0]);
  mesh(bake('kentonganTube', () => [
    at(cyl(0.015, 0.015, 0.28, 6), [0, -0.14, 0]),
    at(cyl(0.14, 0.15, 0.72, 12), [0, -0.62, 0]),
    at(box(0.06, 0.36, 0.16), [0.11, -0.62, 0]),
  ]), 'bamboo', body);
  // lentera kecil hangat + kerucut cahaya volumetrik di tiang ronda
  mesh(bake('rondaLamp', () => [at(sph(0.1, 10, 8), [-0.08, 1.78, 0.12])]), 'lamp', g, { shadow: false });
  const h = new THREE.Sprite(aura(0xffb44c, 0.28));
  h.position.set(-0.08, 1.78, 0.12); h.scale.set(1.2, 1.2, 1);
  g.add(h);
  const vol = createVolumetricCone(0.14, 1.45, 2.1, 0xffb85c, 0.18);
  vol.position.set(-0.08, 1.74, 0.12);
  g.add(vol);
  return body;
}

function makeMoonBeams(parent) {
  // Berkas cahaya bulan volumetrik menembus rimbun beringin dan halaman kampung
  const beams = [
    [2.8, 10.5, -8.5, 1.4, 4.6, 13.5, 0.11],
    [8.2, 10.8, -5.2, 1.2, 4.0, 13.0, 0.08],
    [-3.5, 10.2, -7.2, 1.1, 3.8, 12.5, 0.07],
  ];
  for (const [x, y, z, rt, rb, h, op] of beams) {
    const b = createVolumetricCone(rt, rb, h, 0xd8e6ff, op);
    b.position.set(x, y, z);
    b.rotation.set(0.26, 0, 0.34);
    parent.add(b);
  }
}

function makeStars(parent, count = 85) {
  const rnd = seeded(1337), pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rnd() - 0.5) * 140;
    pos[i * 3 + 1] = 15 + rnd() * 36;
    pos[i * 3 + 2] = -52 - rnd() * 34;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffecc2, size: 0.36, map: dotTexture(), transparent: true, opacity: 0.65, depthWrite: false, fog: false }));
  pts.frustumCulled = false;
  parent.add(pts);
}

export function createEnvironment() {
  const group = new THREE.Group(), rnd = seeded(2026);

  // halaman luar
  const ground = mesh(bake('ground', () => [at(new THREE.PlaneGeometry(120, 120), [0, -0.12, 0], [-PI / 2, 0, 0])]), mat('soil').clone(), group);
  for (const k of ['map', 'normalMap', 'roughnessMap']) if (ground.material[k]) { ground.material[k] = ground.material[k].clone(); ground.material[k].repeat.set(26, 26); }
  ground.material.color.set(0x949e8a);
  ground.castShadow = false;
  mesh(bake('bed', () => [at(box(COLS * TILE + 1.3, 0.2, ROWS * TILE + 1.3), [0, -0.1, 0])]), 'soil', group).castShadow = false;

  // papan catur rumput 5x9
  const tiles = [[], []];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) tiles[(r + c) % 2].push(matrix([colToX(c), -0.06, rowToZ(r)], [0, (Math.floor(rnd() * 4) * PI) / 2, 0]));
  const tileGeo = bake('tile', () => [at(box(TILE * 0.985, 0.16, TILE * 0.985))]);
  instanced(tileGeo, 'grassA', tiles[0], group, false);
  instanced(tileGeo, 'grassB', tiles[1], group, false);

  // batu kali & kerikil halaman (GPU Instancing dengan variasi warna alami)
  const stones = [], stoneColors = [], hx = (COLS * TILE) / 2 + 0.45, hz = (ROWS * TILE) / 2 + 0.45;
  const stone = (x, z, sc = 1) => {
    const s = (0.16 + rnd() * 0.18) * sc;
    stones.push(matrix([x + (rnd() - 0.5) * 0.25, 0.02, z + (rnd() - 0.5) * 0.25], [rnd() * 6, rnd() * 6, rnd() * 6], [s * 1.35, s * 0.8, s]));
    const tint = 0.76 + rnd() * 0.36;
    stoneColors.push(new THREE.Color(tint, tint * (0.98 + rnd() * 0.06), tint * 0.96));
  };
  for (let x = -hx; x <= hx; x += 0.42) { stone(x, -hz); stone(x, hz); }
  for (let z = -hz; z <= hz; z += 0.5) if (Math.abs(z) > 1.4) stone(-hx, z);
  for (let i = 0; i < 180; i++) {
    const x = rnd() * 44 - 20, z = rnd() * 32 - 16;
    if ((Math.abs(x) < hx + 0.5 && Math.abs(z) < hz + 0.5) || (x < -10 && Math.abs(z) < 6.8)) continue;
    stone(x, z, 0.45 + rnd() * 0.85);
  }
  instanced(bake('riverStone', () => [at(new THREE.IcosahedronGeometry(1, 2))]), 'stone', stones, group, true, stoneColors);

  // GPU Instancing: 1.000+ rumpun rumput bergoyang angin + pakis + bunga liar + rumpun bambu latar
  const tufts = [], tuftCols = [], ferns = [], fernCols = [], blooms = [], bambooClumps = [];
  const inYard = (x, z) => (Math.abs(x) < hx + 0.45 && Math.abs(z) < hz + 0.45) || (x < -10.2 && Math.abs(z) < 6.8);
  while (tufts.length < 950) {
    const x = rnd() * 48 - 22, z = rnd() * 34 - 17;
    if (inYard(x, z)) continue;
    const s = 0.65 + rnd() * 1.15;
    tufts.push(matrix([x, -0.12, z], [0, rnd() * 6.28, 0], [s, s * (0.85 + rnd() * 0.5), s]));
    tuftCols.push(new THREE.Color().setHSL(0.28 + (rnd() - 0.5) * 0.08, 0.42 + rnd() * 0.18, 0.42 + rnd() * 0.24));
  }
  instanced(bake('tuft', () => [0, 1, 2, 3, 4, 5, 6].map((i) => at(leaf(0.09, 0.62, 0.72, 2, 4), [0, 0, 0], [0.18, i * 0.9, 0]))), 'leafWind', tufts, group, false, tuftCols);

  while (ferns.length < 220) {
    const x = rnd() * 46 - 21, z = rnd() * 32 - 16;
    if (inYard(x, z)) continue;
    const s = 0.75 + rnd() * 0.95;
    ferns.push(matrix([x, -0.12, z], [0, rnd() * 6.28, 0], [s, s, s]));
    fernCols.push(new THREE.Color().setHSL(0.32 + (rnd() - 0.5) * 0.06, 0.45 + rnd() * 0.15, 0.36 + rnd() * 0.2));
  }
  instanced(bake('fern', () => [0, 1, 2, 3, 4, 5].map((i) => at(leaf(0.24, 1.05, 1.0, 3, 5), [0, 0.04, 0], [0.35 + (i % 2) * 0.22, i * 1.05, 0]))), 'fernWind', ferns, group, false, fernCols);

  while (blooms.length < 130) {
    const x = rnd() * 40 - 18, z = rnd() * 28 - 14;
    if (inYard(x, z)) continue;
    const s = 0.6 + rnd() * 0.6;
    blooms.push(matrix([x, 0.12 + rnd() * 0.14, z], [0, rnd() * 6.28, 0], [s, s, s]));
  }
  instanced(bake('wildBloom', () => [0, 1, 2, 3, 4].map((i) => at(sph(0.08, 6, 5), [cos(i * 1.25) * 0.12, 0.1, sin(i * 1.25) * 0.12], [0, 0, 0], [1, 0.5, 1]))), 'wildFlower', blooms, group, false);

  // Rumpun bambu kampung di latar belakang & sisi luar
  const clusters = [[-13.5, -10.5], [-10.8, -11.2], [-3.2, -10.8], [6.5, -11.5], [14.2, -9.8], [17.8, -6.5], [18.4, 5.2], [15.5, 9.8]];
  for (const [cx, cz] of clusters) {
    for (let i = 0; i < 8; i++) {
      const ox = (rnd() - 0.5) * 2.2, oz = (rnd() - 0.5) * 2.0, h = 0.8 + rnd() * 0.65;
      bambooClumps.push(matrix([cx + ox, -0.1, cz + oz], [(rnd() - 0.5) * 0.12, rnd() * 6.28, (rnd() - 0.5) * 0.12], [1, h, 1]));
    }
  }
  instanced(bake('bgBamboo', () => [
    at(cyl(0.055, 0.085, 4.4, 7), [0, 2.2, 0]),
    at(leaf(0.18, 0.9, 0.9, 2, 4), [0, 3.3, 0], [0.4, 0.5, 0]),
    at(leaf(0.18, 0.85, 0.9, 2, 4), [0, 3.8, 0], [0.45, 2.6, 0]),
    at(leaf(0.18, 0.9, 0.9, 2, 4), [0, 4.1, 0], [0.38, 4.8, 0]),
  ]), 'bambooWind', bambooClumps, group, true);

  // nisan tua di sisi kedatangan hantu
  const graves = [[12.6, -4.2], [14.2, -1.6], [12.9, 1.2], [14.8, 3.6], [16.6, -3.6], [16.9, 1]].map(([x, z]) => matrix([x, -0.12, z], [(rnd() - 0.5) * 0.25, -0.9 + rnd() * 0.5, (rnd() - 0.5) * 0.3]));
  instanced(graveGeo(), 'stone', graves, group);

  makeFence(group);
  const lanterns = makeHouse(group), sway = makeTrees(group), gpuParts = makeGpuParticles(group), kentongan = makeKentongan(group);
  makeMoonBeams(group);
  makeStars(group);

  // bulan purnama krem-emas hangat khas poster korek api retro Indonesia
  const moon = mesh(bake('moon', () => [at(sph(3.8, 24, 18))]), new THREE.MeshBasicMaterial({ map: moonTexture(), color: 0xfff0cc, fog: false }), group, { shadow: false, p: [18, 25, -62] });
  moon.receiveShadow = false;
  const moonHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0xffd27a, opacity: 0.32, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  moonHalo.position.set(18, 25, -63); moonHalo.scale.set(22, 22, 1);
  group.add(moonHalo);

  return {
    group, lanterns,
    update(t) {
      gpuParts(t);
      windUniforms.forEach((u) => { u.value = t; });
      volUniforms.forEach((u) => { u.value = t; });
      kentongan.rotation.z = sin(t * 1.1) * 0.045;
      const mh = 21.5 + sin(t * 0.6) * 1.0;
      moonHalo.scale.set(mh, mh, 1);
      sway.forEach((c, i) => { c.rotation.z = sin(t * 0.7 + i * 1.7) * 0.04; c.rotation.x = cos(t * 0.5 + i) * 0.03; });
      lanterns.forEach((l) => {
        const f = 0.88 + 0.08 * sin(t * 9 + l.seed) + 0.06 * sin(t * 23 + l.seed * 3);
        l.light.intensity = 36 * f; l.flame.material.emissiveIntensity = 4.2 * f;
        l.halo.scale.setScalar(1.38 + 0.18 * f);
        l.group.rotation.x = sin(t * 0.9 + l.seed) * 0.05;
      });
    },
  };
}
