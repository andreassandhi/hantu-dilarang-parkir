import * as THREE from 'three';

// Generator tekstur PBR prosedural. Setiap tekstur punya map, bumpMap, dan
// roughnessMap yang bisa diulang (tileable) dan hanya dibuat sekali.

function hash(x, y, s) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const fade = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// Value noise dengan periode fx, fy sel sehingga tepinya menyambung.
function noise(u, v, fx, fy, s) {
  const x = u * fx, y = v * fy;
  const xi = Math.floor(x), yi = Math.floor(y);
  const tx = fade(x - xi), ty = fade(y - yi);
  const x0 = ((xi % fx) + fx) % fx, y0 = ((yi % fy) + fy) % fy;
  const x1 = (x0 + 1) % fx, y1 = (y0 + 1) % fy;
  return lerp(
    lerp(hash(x0, y0, s), hash(x1, y0, s), tx),
    lerp(hash(x0, y1, s), hash(x1, y1, s), tx), ty);
}
function fbm(u, v, fx, fy, s, oct = 4) {
  let a = 0.5, sum = 0, total = 0;
  for (let i = 0; i < oct; i++) {
    sum += a * noise(u, v, fx << i, fy << i, s + i * 17);
    total += a; a *= 0.5;
  }
  return sum / total;
}
// Sel Voronoi: jarak ke tepi sel dan id sel, untuk batu dan retakan.
function cells(u, v, f, s) {
  const x = u * f, y = v * f, xi = Math.floor(x), yi = Math.floor(y);
  let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = (xi + i + f) % f, cy = (yi + j + f) % f;
    const px = xi + i + hash(cx, cy, s), py = yi + j + hash(cx, cy, s + 7);
    const d = Math.hypot(px - x, py - y);
    if (d < d1) { d2 = d1; d1 = d; id = hash(cx, cy, s + 13); } else if (d < d2) d2 = d;
  }
  return { edge: d2 - d1, id };
}
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

function build(size, repeat, shade, strokes) {
  const make = () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    return c;
  };
  const [color, height, rough] = [make(), make(), make()];
  const ctx = [color, height, rough].map((c) => c.getContext('2d'));
  const img = ctx.map((c) => c.createImageData(size, size));
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i += 4) {
    const { c, h, r } = shade(x / size, y / size);
    img[0].data.set([c[0], c[1], c[2], 255], i);
    const hv = clamp01(h) * 255, rv = clamp01(r) * 255;
    img[1].data.set([hv, hv, hv, 255], i);
    img[2].data.set([rv, rv, rv, 255], i);
  }
  ctx.forEach((c, k) => c.putImageData(img[k], 0, 0));
  strokes?.(ctx[0], ctx[1], size);

  // Bangun tangent-space normalMap dari kanal tinggi (Sobel) untuk pantulan PBR + HDRI yang tajam
  const hData = ctx[1].getImageData(0, 0, size, size).data;
  const nCanvas = make(), nCtx = nCanvas.getContext('2d'), nImg = nCtx.createImageData(size, size);
  const sampleH = (x, y) => hData[(((y + size) % size) * size + ((x + size) % size)) * 4] / 255;
  const strength = 2.4;
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i += 4) {
    const tl = sampleH(x - 1, y - 1), t = sampleH(x, y - 1), tr = sampleH(x + 1, y - 1);
    const l = sampleH(x - 1, y), r = sampleH(x + 1, y);
    const bl = sampleH(x - 1, y + 1), b = sampleH(x, y + 1), br = sampleH(x + 1, y + 1);
    const dx = ((tr + 2 * r + br) - (tl + 2 * l + bl)) * strength;
    const dy = ((bl + 2 * b + br) - (tl + 2 * t + tr)) * strength;
    const inv = 1 / Math.hypot(dx, dy, 1);
    nImg.data.set([
      clamp01((-dx * inv) * 0.5 + 0.5) * 255,
      clamp01((-dy * inv) * 0.5 + 0.5) * 255,
      clamp01((inv) * 0.5 + 0.5) * 255,
      255,
    ], i);
  }
  nCtx.putImageData(nImg, 0, 0);

  const tex = (canvas, isColor) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
    t.anisotropy = 4;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: tex(color, true), normalMap: tex(nCanvas), bumpMap: tex(height), roughnessMap: tex(rough) };
}

function grass(dark, light, seed) {
  return build(256, [1, 1], (u, v) => {
    const n = fbm(u, v, 5, 5, seed), wet = noise(u, v, 4, 4, seed + 50);
    return { c: mix(dark, light, n * 0.7), h: 0.25 + n * 0.3, r: 0.95 - wet * 0.4 };
  }, (cc, hc, size) => {
    // helai rumput pendek
    for (let i = 0; i < 2600; i++) {
      const x = hash(i, 1, seed) * size, y = hash(i, 2, seed) * size;
      const len = 5 + hash(i, 3, seed) * 10, lean = (hash(i, 4, seed) - 0.5) * 8;
      const c = mix(dark, light, 0.3 + hash(i, 5, seed) * 0.9);
      const g = 90 + hash(i, 6, seed) * 165;
      cc.strokeStyle = `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},0.75)`;
      hc.strokeStyle = `rgba(${g | 0},${g | 0},${g | 0},0.7)`;
      for (const k of [cc, hc]) {
        k.lineWidth = 1.3;
        k.beginPath(); k.moveTo(x, y); k.lineTo(x + lean, y - len); k.stroke();
      }
    }
  });
}

const RECIPES = {
  grassA: () => grass([30, 62, 38], [86, 134, 68], 11),
  grassB: () => grass([22, 48, 36], [62, 108, 64], 29),
  soil: () => build(256, [6, 6], (u, v) => {
    const n = fbm(u, v, 6, 6, 3, 5), p = cells(u, v, 18, 5);
    const pebble = p.id > 0.8 ? clamp01(p.edge * 2.5) : 0;
    return { c: mix(mix([42, 31, 24], [98, 72, 50], n), [118, 110, 100], pebble * 0.6), h: n * 0.6 + pebble * 0.4, r: 0.92 - pebble * 0.28 };
  }),
  stone: () => build(256, [1, 1], (u, v) => {
    const n = fbm(u, v, 6, 6, 41, 5), k = cells(u, v, 4, 9);
    const crack = clamp01(k.edge * 9);
    return { c: mix([46, 50, 54], mix([92, 98, 100], [128, 130, 124], k.id), n * 0.6 + crack * 0.3), h: n * 0.7 + crack * 0.3, r: 0.65 + n * 0.3 };
  }),
  wood: () => build(256, [1, 1], (u, v) => {
    const warp = noise(u, v, 4, 3, 61) * 0.12;
    const grain = fbm((u + warp) % 1, v, 28, 2, 63, 3), ring = 0.5 + 0.5 * Math.sin((u + warp) * Math.PI * 2 * 9);
    const plank = Math.abs(((u * 4) % 1) - 0.5) > 0.475 ? 0 : 1;
    const t = (grain * 0.75 + ring * 0.25) * (0.35 + 0.65 * plank);
    return { c: mix([42, 24, 15], [138, 88, 50], t), h: t, r: 0.6 + grain * 0.35 };
  }),
  bamboo: () => build(256, [1, 1], (u, v) => {
    const fiber = fbm(u, v, 48, 2, 71, 3), stain = fbm(u, v, 4, 5, 75);
    return { c: mix(mix([86, 112, 44], [176, 178, 84], fiber), [96, 78, 40], clamp01(stain - 0.55) * 2), h: fiber, r: 0.4 + stain * 0.35 };
  }),
  cloth: () => build(256, [1, 1], (u, v) => {
    const fold = fbm(u, v, 9, 3, 81, 4), weave = 0.5 + 0.25 * (Math.sin(u * 256 * 1.57) + Math.sin(v * 256 * 1.57));
    const crease = Math.pow(1 - Math.abs(fold * 2 - 1), 5);
    const dirt = clamp01(fbm(u, v, 4, 4, 87) * 1.9 - 0.8);
    return { c: mix(mix([182, 174, 154], [136, 126, 106], crease * 0.8), [92, 74, 54], dirt * 0.65), h: fold * 0.8 - crease * 0.25 + weave * 0.03 + 0.2, r: 0.9 + weave * 0.08 };
  }),
  linen: () => build(256, [1, 1], (u, v) => {
    const fold = fbm(u, v, 10, 2, 151, 4), thread = noise(u, v, 90, 90, 153);
    return { c: mix([150, 158, 146], [226, 230, 218], fold * 0.8 + thread * 0.2), h: fold * 0.8 + thread * 0.1, r: 0.82 + thread * 0.12 };
  }),
  clay: () => build(256, [1, 1], (u, v) => {
    const n = fbm(u, v, 10, 10, 91, 4), lines = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 22 + n * 2);
    const pit = noise(u, v, 80, 80, 95) > 0.86 ? 1 : 0;
    return { c: mix([116, 52, 30], [190, 100, 60], n * 0.8 + lines * 0.2 - pit * 0.2), h: 0.5 * n + 0.3 * lines - pit * 0.3 + 0.2, r: 0.8 + n * 0.2 };
  }),
  onion: () => build(256, [1, 1], (u, v) => {
    const vein = Math.pow(0.5 + 0.5 * Math.sin((u + noise(u, v, 6, 3, 101) * 0.02) * Math.PI * 2 * 22), 4);
    const n = fbm(u, v, 14, 3, 103);
    return { c: mix(mix([112, 22, 58], [186, 62, 104], n), [226, 148, 166], vein * 0.4), h: vein * 0.6 + n * 0.3, r: 0.2 + n * 0.22 };
  }),
  fur: () => build(256, [2, 2], (u, v) => {
    const clump = fbm(u, v, 8, 3, 111), hair = fbm(u, v, 64, 5, 113, 2);
    const t = clump * 0.45 + hair * 0.55;
    return { c: mix([10, 8, 9], [78, 60, 52], t * t), h: t, r: 0.85 + hair * 0.15 };
  }),
  roof: () => build(256, [4, 3], (u, v) => {
    const row = v * 6, col = u * 8 + (Math.floor(row) % 2) * 0.5;
    const curve = Math.sin((col % 1) * Math.PI), lip = row % 1;
    const n = fbm(u, v, 8, 8, 121), id = hash(Math.floor(col) % 8, Math.floor(row), 123);
    return { c: mix([58, 24, 18], mix([146, 62, 38], [178, 88, 52], id), curve * 0.6 + lip * 0.25 + n * 0.15), h: curve * 0.6 + lip * 0.4, r: 0.72 + n * 0.2 };
  }),
  leaf: () => build(128, [1, 1], (u, v) => {
    const rib = Math.pow(0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 14), 6), n = fbm(u, v, 6, 6, 131);
    return { c: mix([28, 72, 38], [94, 150, 66], n * 0.8 + rib * 0.2), h: rib * 0.6 + n * 0.3, r: 0.48 + n * 0.3 };
  }),
  bark: () => build(256, [2, 2], (u, v) => {
    const n = fbm(u, v, 18, 3, 141, 4);
    return { c: mix([30, 23, 19], [96, 76, 60], n * n * 1.5), h: n, r: 0.92 };
  }),
};

const cache = new Map();
export function pbr(name) {
  if (!cache.has(name)) cache.set(name, RECIPES[name]());
  return cache.get(name);
}

let moonMap;
export function moonTexture() {
  if (moonMap) return moonMap;
  const size = 256, c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d'), img = ctx.createImageData(size, size);
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i += 4) {
    const u = x / size, v = y / size;
    const maria = fbm(u, v, 3, 3, 211, 4), detail = fbm(u, v, 8, 8, 223, 3);
    const tone = clamp01(0.6 + (maria - 0.5) * 0.45 + (detail - 0.5) * 0.16);
    // bulan purnama krem-emas hangat bergaya ilustrasi label korek api lawas
    const col = mix([218, 192, 142], [255, 246, 214], tone);
    img.data.set([col[0], col[1], col[2], 255], i);
  }
  ctx.putImageData(img, 0, 0);
  moonMap = new THREE.CanvasTexture(c);
  moonMap.colorSpace = THREE.SRGBColorSpace;
  return moonMap;
}

let softDot;
export function dotTexture() {
  if (softDot) return softDot;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.65)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  softDot = new THREE.CanvasTexture(c);
  return softDot;
}
