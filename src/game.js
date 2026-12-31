import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import { createEnvironment, createUnit, createGhost, createGhostRingPool, createProjectile, createOrb, createUstadModel, createBiksuModel, createRope, createKnot, createTargetRing, createGhostKingSealModel, createTierAura, createFogBank, createRain, createGrave, createIncense } from './models.js';
import { Effects } from './effects.js';
import { OffenseMode } from './offenseMode.js';
import { dailyNight } from './weton.js';
import { KingFight } from './kingFight.js';
import { DuelHost, DuelGuest } from './duelMode.js';
import {
  ROWS, COLS, TILE, ORB_VALUE, ORB_LIFETIME, SPAWN_X, FIRE_X, HOUSE_X,
  UNITS, UNIT_ORDER, GHOSTS, USTAD, BIKSU, OFFENSE, MERGE, NIGHTS, QUICK, ENDLESS, LEVELS, FURY, endlessWave, endlessHp, FOG_X, TIERS, ghostDef, waveSize, colToX, rowToZ,
} from './config.js';

const { sin, cos, abs, max, min, PI } = Math;
const GHOST_SCALE = 1.08;
const DRAG_THRESHOLD = 8; // piksel; geser lebih jauh dari ini dianggap memutar kamera
const LIMITS = { minPolar: PI / 6, maxPolar: PI / 2.2, azimuth: PI / 4 };
const VIEW_DIR = new THREE.Vector3(0, 0.79, 0.61).normalize();
// Panglima melihat dari sisi kanan ke arah teras
const RAID_DIR = VIEW_DIR.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.36);
const FLASH = new THREE.Color(0xff6a4a), COLD = new THREE.Color(0x5fb4ff), CHARRED = new THREE.Color(0x6a4450);
const BEAM_IDLE = new THREE.Color(0xc8762a), BEAM_LOCK = new THREE.Color(0xffc040), BEAM_BAD = new THREE.Color(0x8a4038);
const BLESSED = new THREE.Color(0xffd77a), EMERALD = new THREE.Color(0x35d890), GOLD = new THREE.Color(0xffc24a);
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), hand = new THREE.Vector3();
const BIND_TICK = 0.25; // detik antar luka dari Tali Cahaya

// Tingkat kualitas dari yang paling tajam. Game turun sendiri bila terlalu berat.
// MSAA mahal di GPU terintegrasi, jadi tingkat berikutnya memakai FXAA (samples 0).
const QUALITY = [
  { maxRatio: 1.5, scale: 1, samples: 4 },
  { maxRatio: 1, scale: 1, samples: 0 },
  { maxRatio: 1, scale: 0.85, samples: 0 },
  { maxRatio: 1, scale: 0.72, samples: 0 },
  { maxRatio: 1, scale: 0.6, samples: 0 },
];
// GPU bawaan laptop dan HP langsung mulai dari tingkat FXAA
function startQuality(gl) {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return /intel|iris|uhd|mali|adreno|powervr|apple gpu|swiftshader|llvmpipe/i.test(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '') ? 1 : 0;
}

export class Game {
  constructor(canvas, audio, hooks) {
    this.canvas = canvas; this.audio = audio; this.hooks = hooks;
    this.time = 0; this.state = 'menu'; this.paused = false; this.debugCamera = false;
    this.selected = null; this.shovel = false; this.hover = null;
    this.ustad = null; this.biksu = null; this.drag = null;
    this.offense = null; // terisi di Mode Penyerang dan 1v1, yaitu saat ada Segel Raja Hantu
    this.king = null; // boss Stage 10
    this.serial = 0; // nomor unit dan hantu, dipakai mencocokkan layar kedua pemain
    this.units = []; this.ghosts = []; this.shots = []; this.orbs = [];
    this.gaps = [];
    this.setupRenderer();
    this.setupScene();
    this.setupControls();
    this.setupInput();
    this.resetState();
    this.resize();
    this.resetCamera();
    window.addEventListener('resize', () => this.resize());
    this.prewarm();
    this.lastFrame = 0;
    this.frame = this.frame.bind(this);
    requestAnimationFrame(this.frame);
  }

  // Pemain ini memegang hantu (Mode Penyerang atau Panglima online).
  get attacking() { return !!this.offense && this.offense.role !== 'host' && this.offense.part !== 'biksu'; }
  // Pemain ini yang menarik garis Biksu.
  get leadsBiksu() { return !this.offense || this.offense.monk; }
  // Kartu atau tombol peran ini ada di bawah layar.
  get deckBelow() { return !!this.offense && this.offense.role !== 'host'; }
  // Layar ini hanya mencerminkan simulasi host, tidak menentukan hasil apa pun.
  get replica() { return this.offense?.role === 'guest'; }
  emit(...event) { this.offense?.record?.(event); }

  // ---------- Setup ----------
  setupRenderer() {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    this.quality = startQuality(r.getContext());
    r.shadowMap.enabled = true;
    // Sejak three r182, PCFSoftShadowMap digabung ke PCFShadowMap yang kini sudah lembut.
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.08;
    r.shadowMap.autoUpdate = false; // bayangan digambar selang satu bingkai, lihat frame()
  }

  setupScene() {
    const s = this.scene = new THREE.Scene();
    s.background = new THREE.Color(0x101c33);
    s.fog = new THREE.Fog(0x101c33, 36, 94);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 220);
    // pencahayaan hangat dan ceria khas ronda kampung: langit biru tinta + pantulan tanah hangat
    this.hemi = new THREE.HemisphereLight(0xa4bce8, 0x4d3b28, 2.05);
    s.add(this.hemi);
    const moon = this.moonLight = new THREE.DirectionalLight(0xd8e4ff, 2.45);
    moon.position.set(9, 19, 9);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    Object.assign(moon.shadow.camera, { left: -19, right: 19, top: 15, bottom: -15, near: 1, far: 50 });
    moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.03;
    s.add(moon);
    // cahaya hangat dari arah teras supaya ekspresi Ustad, Biksu, dan hantu chibi terbaca cerah
    const fill = new THREE.DirectionalLight(0xffcf8a, 1.05);
    fill.position.set(-12, 7, 10);
    s.add(fill);
    this.setupHDRI();

    this.env = createEnvironment();
    s.add(this.env.group);
    this.dynamic = new THREE.Group(); // semua entitas sementara ada di sini
    s.add(this.dynamic);
    // GPU Instancing pool untuk cincin aura tanah semua hantu aktif (1 draw call)
    this.ghostRings = createGhostRingPool(96);
    s.add(this.ghostRings);
    this.ringDummy = new THREE.Object3D();
    this.ringColID = new THREE.Color(0x64f0d8);
    this.ringColSEA = new THREE.Color(0xffb448);
    this.ringColTier = new THREE.Color(0xc87cff);
    this.fx = new Effects(s);
    // lampu Ustad juga disiapkan sejak awal, padam sampai Wave 2
    this.ustadLight = new THREE.PointLight(0xffdf9a, 0, 8, 1.6);
    s.add(this.ustadLight);

    // garis tarik Biksu dan cincin target: satu untuk incaran, satu untuk yang terkunci
    // tali pratinjau saat menarik garis, tali yang sedang mengikat, dan lilitannya
    this.aimRope = createRope(); this.rope = createRope(); this.knot = createKnot();
    this.aimRing = createTargetRing(); this.lockRing = createTargetRing();
    for (const o of [this.aimRope, this.rope, this.knot, this.aimRing, this.lockRing]) { o.visible = false; s.add(o); }

    // kampanye: jalur yang tidak dipakai digelapkan, dan kabut menutup sisi kanan
    const lane = new THREE.PlaneGeometry(COLS * TILE, TILE).rotateX(-PI / 2), shade = new THREE.MeshBasicMaterial({ color: 0x05080f, transparent: true, opacity: 0.62, depthWrite: false });
    this.shades = Array.from({ length: ROWS }, (_, r) => { const m = new THREE.Mesh(lane, shade); m.position.set(0, 0.04, rowToZ(r)); m.visible = false; s.add(m); return m; });
    this.fogBank = createFogBank(FOG_X + 0.2, SPAWN_X + 1.5, ROWS * TILE + 1);
    this.fogBank.visible = false; s.add(this.fogBank);

    this.rain = createRain(); this.rain.visible = false; s.add(this.rain);
    // nisan sebanyak stage yang paling padat, dipindahkan ke petaknya saat stage dimulai
    this.tombs = Array.from({ length: max(...NIGHTS.map((n) => n.graves.length)) }, (_, i) => { const m = createGrave(i); m.visible = false; s.add(m); return m; });

    // sorotan petak: isi tipis dan bingkai siku
    const h = this.highlight = new THREE.Group();
    this.hlFill = new THREE.Mesh(new THREE.PlaneGeometry(TILE * 0.94, TILE * 0.94), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.16, depthWrite: false }));
    const shape = new THREE.Shape(), a = TILE * 0.48, b = a - 0.07;
    shape.moveTo(-a, -a); shape.lineTo(a, -a); shape.lineTo(a, a); shape.lineTo(-a, a);
    const hole = new THREE.Path();
    hole.moveTo(-b, -b); hole.lineTo(-b, b); hole.lineTo(b, b); hole.lineTo(b, -b);
    shape.holes.push(hole);
    this.hlRing = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false }));
    h.add(this.hlFill, this.hlRing);
    h.rotation.x = -PI / 2; h.position.y = 0.05; h.visible = false;
    s.add(h);

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: QUALITY[this.quality].samples });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(s, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.45, 0.86);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    // Motion Blur berbasis kecepatan kamera & guncangan aksi
    this.motionBlurPass = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uVelocity: { value: new THREE.Vector2(0, 0) } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform vec2 uVelocity;
        varying vec2 vUv;
        void main() {
          float spd = length(uVelocity);
          if (spd < 0.0004) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
          vec4 acc = vec4(0.0);
          const int SAMPLES = 7;
          for (int i = 0; i < SAMPLES; i++) {
            float f = (float(i) / float(SAMPLES - 1)) - 0.5;
            acc += texture2D(tDiffuse, clamp(vUv + uVelocity * f, 0.001, 0.999));
          }
          gl_FragColor = acc / float(SAMPLES);
        }`,
    });
    this.composer.addPass(this.motionBlurPass);
    // Color Grading bergaya poster korek api retro Indonesia: sorotan hangat emas, bayangan biru tinta, kontras filmik
    this.colorGradePass = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform float uTime;
        varying vec2 vUv;
        void main() {
          vec4 tex = texture2D(tDiffuse, vUv);
          vec3 col = tex.rgb;
          // Filmic S-curve lembut
          col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
          // Split-toning: bayangan biru malam hangat, sorotan krem-emas lentera
          float luma = dot(col, vec3(0.299, 0.587, 0.114));
          vec3 shadowTint = vec3(0.09, 0.14, 0.27);
          vec3 hiTint = vec3(1.06, 0.98, 0.86);
          col = mix(col * mix(vec3(1.0), shadowTint * 4.2, (1.0 - smoothstep(0.0, 0.42, luma)) * 0.18), col * hiTint, smoothstep(0.45, 1.0, luma) * 0.22);
          // Vibrance lembut agar Ustad, Biksu, tanaman, dan hantu chibi lebih hidup
          float avg = (col.r + col.g + col.b) / 3.0;
          col = mix(vec3(avg), col, 1.12);
          // Vignette tepi halus + micro film grain retro
          vec2 d = vUv - 0.5;
          float vig = 1.0 - dot(d, d) * 0.42;
          float grain = (fract(sin(dot(vUv * 600.0 + uTime * 3.1, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.014;
          col = clamp(col * vig + grain, 0.0, 1.0);
          gl_FragColor = vec4(col, tex.a);
        }`,
    });
    this.composer.addPass(this.colorGradePass);
    this.fxaaPass = new FXAAPass();
    this.composer.addPass(this.fxaaPass);
    this.prevCamPos = new THREE.Vector3();
    this.prevCamTarget = new THREE.Vector3();
    this.blurVel = new THREE.Vector2();
  }

  // HDRI Lighting prosedural via PMREMGenerator: langit malam nila, bulan emas terang, & pantulan hangat teras
  setupHDRI() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const env = new THREE.Scene();
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(20, 24, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        vertexShader: 'varying vec3 vPos; void main() { vPos = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `
          varying vec3 vPos;
          void main() {
            float y = vPos.y;
            vec3 zenith = vec3(0.09, 0.16, 0.34);
            vec3 horizon = vec3(0.18, 0.24, 0.38);
            vec3 ground = vec3(0.16, 0.12, 0.09);
            vec3 col = y > 0.0 ? mix(horizon, zenith, pow(y, 0.65)) : mix(horizon, ground, pow(-y, 0.5));
            // Hotspot HDR bulan krem-emas
            vec3 moonDir = normalize(vec3(0.32, 0.48, -0.82));
            col += vec3(4.5, 4.0, 3.0) * pow(max(0.0, dot(vPos, moonDir)), 26.0);
            // Hotspot HDR pantulan hangat lentera teras rumah (-X)
            vec3 porchDir = normalize(vec3(-0.92, 0.16, 0.22));
            col += vec3(3.4, 2.0, 0.9) * pow(max(0.0, dot(vPos, porchDir)), 7.0);
            gl_FragColor = vec4(col, 1.0);
          }`,
      })
    );
    env.add(sky);
    const rt = pmrem.fromScene(env, 0.04);
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = 0.85;
    sky.geometry.dispose(); sky.material.dispose();
    pmrem.dispose();
  }

  setupControls() {
    const c = this.controls = new OrbitControls(this.camera, this.canvas);
    c.enableDamping = true; c.dampingFactor = 0.05;
    c.target.set(-1.2, 0, 0.2);
    this.setDebugCamera(false);
  }

  setDebugCamera(on) {
    this.debugCamera = on;
    const c = this.controls;
    // Saat bermain klik kiri khusus aksi, klik kanan memutar kamera. Mode bebas mengaktifkan keduanya.
    c.mouseButtons = { LEFT: on ? THREE.MOUSE.ROTATE : null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: on ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE };
    c.touches = { ONE: on ? THREE.TOUCH.ROTATE : null, TWO: on ? THREE.TOUCH.DOLLY_PAN : THREE.TOUCH.DOLLY_ROTATE };
    c.enablePan = on;
    c.minPolarAngle = LIMITS.minPolar; c.maxPolarAngle = LIMITS.maxPolar;
    c.minAzimuthAngle = on ? -Infinity : -LIMITS.azimuth;
    c.maxAzimuthAngle = on ? Infinity : LIMITS.azimuth;
    if (!on && this.fitDistance) this.resetCamera();
  }

  // Jarak terdekat yang memuat seluruh arena untuk rasio layar apa pun.
  computeFit() {
    const cam = this.camera, pts = [];
    for (const x of [-12.2, 10]) for (const z of [-5.6, 5.6]) pts.push(new THREE.Vector3(x, 0, z));
    pts.push(new THREE.Vector3(-6, 2.2, -5), new THREE.Vector3(9, 2.6, -5));
    // sisakan ruang untuk kartu: di atas saat menjaga, di bawah saat menyerang
    const dir = this.replica && this.attacking ? RAID_DIR : VIEW_DIR, side = this.deckBelow;
    this.controls.target.set(-1.2, 0, side ? 1.7 : 0.2);
    const deck = (2 * min(150, innerHeight * 0.24)) / innerHeight;
    const topRoom = side ? 0.86 : 1 - deck, floor = side ? deck - 1 : -0.95;
    let d = 14;
    for (; d < 90; d += 0.5) {
      cam.position.copy(this.controls.target).addScaledVector(dir, d);
      cam.lookAt(this.controls.target); cam.updateMatrixWorld();
      if (pts.every((p) => { v1.copy(p).project(cam); return abs(v1.x) < 0.97 && v1.y > floor && v1.y < topRoom; })) break;
    }
    this.fitDistance = d;
    this.controls.minDistance = d * 0.5;
    this.controls.maxDistance = d * 1.35;
    this.scene.fog.near = d * 1.25; this.scene.fog.far = d * 3.4;
  }

  resetCamera() {
    const c = this.controls;
    c.target.set(-1.2, 0, this.deckBelow ? 1.7 : 0.2);
    this.camera.position.copy(c.target).addScaledVector(this.replica && this.attacking ? RAID_DIR : VIEW_DIR, this.fitDistance);
    c.saveState();
    c.reset(); // juga menghapus sisa inersia damping
  }

  // Turunkan resolusi render bertahap bila perangkat tidak sanggup sekitar 55 fps.
  // Tiap jeda dibatasi 50 ms agar satu sendatan sesaat tidak menurunkan kualitas.
  watchFps(gap) {
    if (this.state !== 'playing' || this.paused || document.hidden || gap > 250 || this.quality >= QUALITY.length - 1) { this.gaps.length = 0; return; }
    this.gaps.push(min(gap, 50));
    if (this.gaps.length < 70) return;
    const mean = this.gaps.slice(10).reduce((a, b) => a + b) / 60;
    this.gaps.length = 0;
    if (mean > 18.5) { this.quality++; this.resize(); }
  }

  resize() {
    const q = QUALITY[this.quality], w = innerWidth, h = innerHeight, pr = min(devicePixelRatio || 1, q.maxRatio) * q.scale;
    for (const t of [this.composer.renderTarget1, this.composer.renderTarget2]) if (t.samples !== q.samples) { t.samples = q.samples; t.dispose(); }
    this.fxaaPass.enabled = !q.samples;
    const offset = v2.copy(this.camera.position).sub(this.controls.target).clone();
    const ratio = this.fitDistance ? offset.length() / this.fitDistance : 0;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr); this.composer.setSize(w, h);
    // resolusi bloom dibatasi: lebih ringan dan lebar cahayanya sama di semua ukuran layar
    const bh = min(h * pr, 640);
    this.bloomPass.setSize(Math.round((bh * w) / h), Math.round(bh));
    this.computeFit();
    this.fx.setScale((h * pr * this.camera.projectionMatrix.elements[5]) / 2);
    // pertahankan sudut dan zoom relatif pemain setelah ukuran layar berubah
    if (ratio) this.camera.position.copy(this.controls.target).add(offset.setLength(this.fitDistance * ratio));
  }

  // Render satu bingkai berisi semua model agar shader dan tekstur siap sebelum main.
  prewarm() {
    const g = new THREE.Group(), made = [];
    for (const t of UNIT_ORDER) made.push(createUnit(t));
    for (const t of Object.keys(GHOSTS)) made.push(createGhost(t));
    made.push(createUstadModel(), createBiksuModel(), createGhostKingSealModel(), createIncense());
    made.forEach((m, i) => { m.position.set((i * 19) / made.length - 10, 0, 0); g.add(m); });
    g.add(createProjectile('bambu'), createProjectile('kendi'), createProjectile('doa', 1), createProjectile('doa', 2), createProjectile('doa', 3), createOrb());
    for (const o of ['ID', 'SEA']) for (const t of [2, 3]) g.add(createTierAura(t, o));
    this.fx.waves.forEach((w) => { w.visible = true; });
    this.scene.add(g);
    this.rope.visible = this.knot.visible = this.aimRing.visible = this.fogBank.visible = this.shades[0].visible = this.rain.visible = this.tombs[0].visible = true;
    this.renderer.shadowMap.needsUpdate = true;
    this.composer.render();
    this.rope.visible = this.knot.visible = this.aimRing.visible = this.fogBank.visible = this.shades[0].visible = this.rain.visible = this.tombs[0].visible = false;
    this.fx.clear();
    this.scene.remove(g);
    this.warm = made; // material klon ini sengaja disimpan agar program shader tetap hidup
  }

  // ---------- Input ----------
  setupInput() {
    const el = this.canvas, ray = this.raycaster = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ndc = new THREE.Vector2();
    const active = new Set();
    let press = null;
    const aim = (e) => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.camera.updateMatrixWorld();
      ray.setFromCamera(ndc, this.camera);
    };
    this.pickOrb = () => {
      const hits = ray.intersectObjects(this.orbs.filter((o) => !o.taken).map((o) => o.obj.userData.hit), false);
      return hits.length ? this.orbs.find((o) => o.obj.userData.hit === hits[0].object) : null;
    };
    this.pickTile = () => {
      if (!ray.ray.intersectPlane(plane, v1)) return null;
      // Mode Penyerang: area di kanan halaman ikut dihitung sebagai kolom terakhir
      const edge = this.attacking && v1.x > (COLS / 2 - 1) * TILE && v1.x < 13.5;
      const col = edge ? COLS - 1 : Math.floor(v1.x / TILE + COLS / 2), row = Math.floor(v1.z / TILE + ROWS / 2);
      return col >= 0 && col < COLS && row >= 0 && row < ROWS ? { col, row } : null;
    };
    // Tarik garis dari Biksu. Fase capture berjalan sebelum OrbitControls, sehingga
    // orbit bisa dimatikan dulu, juga saat Mode Kamera Bebas memakai klik kiri.
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || active.size || this.drag || !this.biksu || !this.leadsBiksu || this.state !== 'playing' || this.paused) return;
      aim(e);
      if (this.pickOrb() || !this.pickBiksu()) return;
      this.drag = { id: e.pointerId, ndc: ndc.clone(), target: null };
      this.controls.enabled = false;
      this.hover = null;
      try { el.setPointerCapture(e.pointerId); } catch { /* pointer sudah lepas */ }
      el.style.cursor = 'grabbing';
      this.audio.click();
    }, { capture: true });
    this.pickBiksu = () => !!this.biksu && this.leadsBiksu && ray.intersectObject(this.biksu.obj.userData.parts.hit, false).length > 0;
    this.aimDrag = () => { ray.setFromCamera(this.drag.ndc, this.camera); return ray.ray; };

    el.addEventListener('pointerdown', (e) => {
      if (this.drag) return;
      active.add(e.pointerId);
      press = active.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY, button: e.button, moved: false } : null;
      if (e.pointerType === 'touch' && press) { aim(e); this.hover = this.pickTile(); }
    });
    el.addEventListener('pointermove', (e) => {
      if (this.drag) {
        if (e.pointerId === this.drag.id) { aim(e); this.drag.ndc.copy(ndc); }
        return;
      }
      if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > DRAG_THRESHOLD) press.moved = true;
      if (active.size > 1) return;
      aim(e);
      this.hover = this.pickTile();
      const live = this.state === 'playing' && !this.paused;
      el.style.cursor = live && this.pickBiksu() ? 'grab' : live && (this.pickOrb() || (this.hover && (this.selected || this.shovel))) ? 'pointer' : 'default';
    });
    const release = (e, ok) => {
      if (this.drag) {
        if (e.pointerId === this.drag.id) { if (ok) { aim(e); this.drag.ndc.copy(ndc); } this.endDrag(ok); }
        return;
      }
      active.delete(e.pointerId);
      const p = press;
      if (!p || p.id !== e.pointerId) return;
      press = null;
      if (ok && !p.moved) {
        aim(e);
        if (p.button === 0) this.click();
        else if (p.button === 2) this.clearSelection();
      }
      if (e.pointerType === 'touch') this.hover = null;
    };
    // window: pelepasan di luar kanvas tetap membersihkan status sentuhan
    window.addEventListener('pointerup', (e) => release(e, e.target === el));
    window.addEventListener('pointercancel', (e) => release(e, false));
    el.addEventListener('pointerleave', () => { this.hover = null; });
  }

  click() {
    if (this.state !== 'playing' || this.paused) return;
    const orb = this.pickOrb();
    if (orb) return this.collect(orb);
    const tile = this.pickTile();
    if (!tile) return;
    if (this.attacking) return this.offense.send(tile);
    if (this.replica) return; // Biksu tidak menanam
    if (this.shovel) return this.dig(tile);
    if (this.selected) this.plant(tile);
  }

  select(type) {
    if (this.state !== 'playing' || this.paused) return;
    if (this.selected === type) return this.clearSelection();
    if (this.attacking) {
      const why = this.offense.why(type);
      if (why) { this.audio.deny(); return this.hooks.deny(type, why); }
    } else if (this.energy < UNITS[type].cost) { this.audio.deny(); return this.hooks.deny(type, 'Energi Melati belum cukup'); }
    else if (this.cooldowns[type] > 0) { this.audio.deny(); return this.hooks.deny(type, 'Unit masih disiapkan'); }
    this.audio.click();
    this.selected = type; this.shovel = false;
    this.hooks.selection(this);
  }
  toggleShovel() {
    if (this.deckBelow || this.state !== 'playing' || this.paused) return;
    this.audio.click();
    this.shovel = !this.shovel; this.selected = null;
    this.hooks.selection(this);
  }
  clearSelection() { this.selected = null; this.shovel = false; this.hooks.selection(this); }

  // ---------- Status permainan ----------
  resetState(night = QUICK, level = LEVELS.normal) {
    this.night = night; this.level = level;
    this.waves = night.endless ? [endlessWave(0)] : night.waves;
    this.shades.forEach((m, r) => { m.visible = !night.rows.includes(r); });
    this.fogBank.visible = night.fog;
    this.rain.visible = night.rain;
    this.moonLight.intensity = night.rain ? 1.65 : 2.45; // awan menutup bulan
    this.audio.rain(night.rain);
    this.tombs.forEach((m, i) => { const at = night.graves[i]; m.visible = !!at; if (at) m.position.set(colToX(at[1]), 0, rowToZ(at[0])); });
    this.result = { lost: 0, petasan: 0, melati: 0 }; // bahan penilaian bintang
    this.boss = null;
    this.energy = night.energy + level.energy;
    this.cooldowns = Object.fromEntries(UNIT_ORDER.map((t) => [t, 0]));
    this.grid = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
    this.wave = -1; this.queue = []; this.spawnTimer = 0; this.nextWave = night.prep; this.waveAge = 0;
    this.skyTimer = 4; this.killed = 0; this.endTimer = 0;
    this.total = this.waves.reduce((n, w) => n + waveSize(w), night.king ? 1 : 0);
    this.invaded = false;
    this.selected = null; this.shovel = false;
  }

  // stage: null untuk Main Cepat, { night: indeks, level } untuk kampanye, { endless: true }, angka untuk stage Mode Penyerang,
  // atau { duel: 'host' | peran tamu, mode, link } untuk permainan online
  start(stage = null) {
    const seat = () => this.offense && `${this.offense.role} ${this.offense.part}`;
    const old = seat(), moved = this.offense?.finale > 0; // sinematik menggeser kamera
    this.cleanup();
    this.resetState(stage === null ? dailyNight() : stage.endless ? ENDLESS : NIGHTS[stage.night], LEVELS[stage?.level]);
    if (this.night.king) this.king = new KingFight(this);
    this.state = 'playing'; this.paused = false;
    // tiap mode mendaftarkan diri ke this.offense
    if (stage?.duel) new (stage.duel === 'host' ? DuelHost : DuelGuest)(this, stage.link, stage.mode, stage.duel);
    else if (typeof stage === 'number') new OffenseMode(this, stage);
    this.hooks.reset(this);
    if (moved || old !== seat()) { this.computeFit(); this.resetCamera(); }
    if (this.offense) {
      this.hooks.selection(this);
      this.hooks.hud(this);
      this.hooks.guards(this);
      return this.hooks.notice(...this.offense.intro());
    }
    this.hooks.selection(this);
    this.hooks.hud(this);
    if (this.night.endless) this.hooks.notice(this.night.name, this.night.intro);
    else if (this.night.intro) this.hooks.notice(`Stage ${stage.night + 1}: ${this.night.name}`, this.night.intro);
    else if (this.night.weton) this.hooks.notice(`Malam ${this.night.weton.name}`, `${GHOSTS[this.night.weton.leader].name} memimpin${this.night.fog ? ' di tengah kabut' : ''}. Tanam Bunga Melati dulu`);
    else this.hooks.notice('Siapkan pertahanan', 'Tanam Bunga Melati dulu untuk mengumpulkan energi');
  }

  toMenu() {
    this.cleanup();
    this.resetState();
    this.state = 'menu'; this.paused = false;
    this.computeFit(); this.resetCamera();
  }

  cleanup() {
    this.endDrag(false);
    if (this.offense) { this.offense.dispose(); this.offense = null; }
    if (this.king) { this.king.dispose(); this.king = null; }
    if (this.biksu) { this.dynamic.remove(this.biksu.obj); this.biksu.obj.userData.dispose(); this.biksu = null; }
    this.lockRing.visible = this.rope.visible = this.knot.visible = false;
    for (const e of [...this.units, ...this.ghosts]) { this.dynamic.remove(e.obj); e.obj.userData.dispose(); }
    if (this.ustad) { this.dynamic.remove(this.ustad.obj); this.ustad.obj.userData.dispose(); this.ustad = null; }
    this.ustadLight.intensity = 0;
    for (const e of [...this.shots, ...this.orbs]) this.dynamic.remove(e.obj);
    this.units.length = this.ghosts.length = this.shots.length = this.orbs.length = 0;
    this.dynamic.clear();
    this.fx.clear();
  }

  // Saat online jeda harus disepakati semua layar: `agreed` berarti sudah disahkan host.
  setPaused(p, agreed = false) {
    if (this.state !== 'playing') return;
    if (this.offense?.link && !agreed) return this.offense.link.askPause(p);
    this.endDrag(false); this.paused = p; this.hooks.paused(p);
  }

  // Pertandingan online berhenti tanpa pemenang karena lawan pergi.
  abandon() { this.endDrag(false); this.state = 'lost'; this.paused = false; this.clearSelection(); }

  finish(won) {
    if (this.state !== 'playing' && this.state !== 'finale') return;
    this.state = won ? 'won' : 'lost';
    this.endDrag(false);
    this.clearSelection();
    if (!won) this.audio.lose();
    else if (!this.attacking) this.audio.win();
    this.hooks.end(won, this);
  }

  // ---------- Aksi ----------
  buried(row, col) { return this.night.graves.some(([r, c]) => r === row && c === col); }

  plant({ col, row }) {
    const type = this.selected, def = UNITS[type];
    if (this.grid[row][col]) { this.audio.deny(); return this.hooks.deny(type, 'Petak sudah terisi'); }
    if (this.buried(row, col)) { this.audio.deny(); return this.hooks.deny(type, 'Ada nisan di petak ini'); }
    if (!this.night.rows.includes(row)) { this.audio.deny(); return this.hooks.deny(type, 'Jalur ini aman malam ini'); }
    if (this.energy < def.cost) return;
    this.energy -= def.cost;
    this.cooldowns[type] = def.cooldown;
    const { x, z } = this.addUnit(type, col, row);
    this.fx.dust(v1.set(x, 0.15, z), 9);
    this.audio.plant();
    if (type in this.result) this.result[type]++;
    if (type === 'petasan') this.audio.fuse();
    this.clearSelection();
    this.hooks.hud(this);
  }

  addUnit(type, col, row) {
    const def = UNITS[type], obj = createUnit(type), x = colToX(col), z = rowToZ(row);
    obj.position.set(x, 0.02, z);
    this.dynamic.add(obj);
    const u = { id: ++this.serial, type, def, obj, col, row, x, z, hp: def.hp, age: 0, timer: def.first ?? 0.6, recoil: 0, flash: 0, pulse: 0, phase: Math.random() * 6 };
    this.units.push(u);
    this.grid[row][col] = u;
    return u;
  }

  dig({ col, row }) {
    const u = this.grid[row][col];
    if (!u) return this.audio.deny();
    if (u.hp < u.def.hp / 2) this.result.lost++; // mencabut tanaman yang hampir hancur tetap dihitung
    this.removeUnit(u);
    this.fx.dust(v1.set(u.x, 0.2, u.z), 12);
    this.audio.dig();
    this.clearSelection();
  }

  removeUnit(u) {
    u.dead = true;
    this.grid[u.row][u.col] = null;
    this.dynamic.remove(u.obj);
    u.obj.userData.dispose();
  }

  collect(orb) {
    orb.taken = true; orb.age = 0; orb.from = orb.obj.position.clone();
    this.energy += ORB_VALUE;
    this.fx.sparkle(orb.obj.position);
    this.audio.collect();
    this.hooks.hud(this, true);
  }

  dropOrb(x, z, y, ground = 0.75) {
    const obj = createOrb();
    obj.position.set(x, y, z);
    this.dynamic.add(obj);
    this.orbs.push({ obj, age: 0, ground, vy: y > 4 ? 0 : 3.6, sky: y > 4, taken: false });
  }

  spawnGhost(type, row = Math.floor(Math.random() * ROWS)) {
    const def = ghostDef(type, 1, this.level.hp), obj = createGhost(type), z = rowToZ(row);
    obj.position.set(SPAWN_X + Math.random() * 0.8, 0, z);
    obj.scale.setScalar(GHOST_SCALE * (def.scale || 1));
    this.dynamic.add(obj);
    const g = { id: ++this.serial, type, def, obj, row, x: obj.position.x, z, hp: def.hp, tier: 1, souls: 1, pop: 0, rest: 0, slow: 0, flash: 0, phase: Math.random(), dying: 0, biting: false };
    this.ghosts.push(g);
    g.veiled = this.night.fog && g.x > FOG_X;
    obj.visible = !g.veiled;
    if (!g.veiled) this.hooks.label(g); // nama dan bendera negara asal
    this.ghostVoice(type);
    if (def.immuneToUstad && !this.offense) {
      if (!this.invaded) {
        this.invaded = true;
        this.audio.wave();
        this.hooks.notice('Hantu Asia Tenggara Datang!', this.biksu ? 'Doa Ustad memantul (Kendala Bahasa). Tarik garis dari Biksu!' : 'Ustad Gak Bisa Mendoakan (Kendala Bahasa) — Andalkan Pertahanan Level 1!', true);
      }
    }
    return g;
  }

  // ---------- Evolusi ----------
  // Hanya host atau pemain tunggal yang menggabungkan; tamu menerima tier lewat potret keadaan.
  mergeGhosts() {
    if (this.replica || (!this.offense && (!this.night.merge || this.wave < this.night.merge - 1))) return;
    const free = (g) => g.tier < this.level.cap && !g.dying && !g.gone && !g.breach && !g.leap && g.rest <= 0 && g.hp > 0;
    const list = this.ghosts;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!free(a)) continue;
      let mate = null;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.type !== a.type || b.tier !== a.tier || b.row !== a.row || !free(b) || abs(a.x - b.x) >= MERGE.distance || abs(a.z - b.z) >= MERGE.distance) continue;
        if (!mate || abs(b.x - a.x) < abs(mate.x - a.x)) mate = b;
      }
      if (mate) this.fuseGhosts(a, mate);
    }
  }

  // `keep` bertahan dengan id yang sama, `gone` terserap dan dibuang di akhir langkah ini.
  fuseGhosts(keep, gone) {
    const hp = keep.hp + gone.hp;
    gone.gone = true;
    keep.x = (keep.x + gone.x) / 2;
    keep.souls += gone.souls; // tetap dihitung sebanyak hantu asalnya
    keep.prayed ||= gone.prayed; keep.sealed ||= gone.sealed;
    keep.slow = max(keep.slow, gone.slow);
    // ikatan Biksu dan doa yang sedang terbang berpindah ke hantu hasil gabungan
    if (this.biksu?.target === gone) this.biksu.target = keep;
    for (const s of this.shots) if (s.target === gone) s.target = keep;
    this.evolve(keep, keep.tier + 1);
    keep.hp = hp + max(0, keep.def.hp - hp) * (this.offense?.stage.heal ?? MERGE.heal);
    if (keep.def.steady) keep.slow = 0;
  }

  evolve(g, tier, loud = true) {
    g.tier = tier; g.def = ghostDef(g.type, tier, this.level.hp);
    const { obj } = g;
    if (g.aura) obj.remove(g.aura);
    obj.add(g.aura = createTierAura(tier, g.def.origin));
    if (tier === TIERS.length) {
      for (const m of obj.userData.gaze) {
        if (m.userData.glow) { m.emissiveIntensity = max(3.5, m.emissiveIntensity * 1.6); continue; }
        m.userData.baseEmissive.set(0xff3a14); m.emissiveIntensity = 2.6; // mata tanpa cahaya mulai membara
      }
    }
    obj.scale.setScalar(GHOST_SCALE * (g.def.scale || 1));
    this.hooks.evolved(g);
    if (!loud) return;
    g.pop = 1; g.rest = MERGE.rest;
    this.fx.merge(v1.set(g.x, g.def.height * 0.45, g.obj.position.z), g.def.origin, tier);
    this.audio.evolve(tier);
  }

  ghostVoice(type) { if (type === 'banaspati') this.audio.sizzle(); else if (type === 'lampor') this.audio.creak(); }

  // by: hantu yang menyerang
  hurtUnit(u, amount, by) {
    if (u.isSeal) return this.offense.hurtSeal(amount, true, by);
    if (this.replica) return;
    u.hp -= amount;
    if (u.hp <= 0 && !u.dead) this.loseUnit(u, by);
  }

  // by: hantu yang menghancurkan; di layar tamu berupa nama peran pemiliknya
  loseUnit(u, by) {
    this.emit('lost', u.id, !this.replica && by && this.offense?.owner?.(by));
    this.removeUnit(u);
    this.result.lost++;
    this.offense?.unitLost(u, false, by);
    this.fx.dust(v1.set(u.x, 0.5, u.z), 12);
    this.audio.dig();
  }

  // source: 'ustad', 'biksu', atau kosong untuk unit pertahanan
  hurtGhost(g, dmg, slow = 0, source = '') {
    if (g.dying || (source === 'ustad' && g.def.immuneToUstad)) return;
    g.flash = source === 'biksu' ? 0.6 : 1; g.flashColor = source ? BLESSED : FLASH;
    if (this.replica) { if (!source) this.audio.hit(); return; }
    if (g.type === 'raja') dmg = this.king.absorb(g, dmg, source);
    g.hp -= dmg;
    if (source === 'ustad') g.prayed = true;
    if (source === 'biksu') g.sealed = true;
    if (slow && (source || !g.def.steady)) g.slow = max(g.slow, slow); // memperbarui durasi, tidak menumpuk
    if (!source) this.audio.hit();
    this.ghostVoice(g.type);
    if (g.hp <= 0) this.fell(g);
  }

  fell(g) {
    this.emit('fell', g.id, g.prayed ? 1 : g.sealed ? 2 : 0);
    g.dying = 0.001;
    this.killed += g.souls;
    if (g.type === 'raja') this.king.fallen(g);
    if (g.def.fog && Math.random() < g.def.fog) this.fx.fog(v1.set(g.x, 0.5, g.z));
    v1.set(g.x, 1, g.z);
    if (g.prayed || g.sealed) { this.fx.bless(v1); this.audio.bless(); if (g.prayed) for (let i = 0; i < g.souls; i++) this.addPrayed(); } else { this.fx.spirit(v1); this.audio.ghostDie(); }
    this.hooks.hud(this);
  }

  explode(u) {
    this.emit('boom', u.id);
    this.removeUnit(u);
    this.offense?.unitLost(u, true);
    this.fx.explode(v1.set(u.x, 0.7, u.z));
    this.audio.explode();
    for (const g of this.ghosts) {
      if (abs(g.row - u.row) <= 1 && abs(g.x - u.x) <= TILE * 1.5) this.hurtGhost(g, u.def.damage);
    }
  }

  startWave() {
    this.wave++; this.waveAge = 0;
    if (this.night.endless) {
      // wave berikutnya selalu disiapkan, jadi wave terakhir tidak pernah tercapai
      this.waves.push(endlessWave(this.wave + 1));
      this.total += waveSize(this.waves.at(-1));
      this.level = { ...this.level, hp: endlessHp(this.wave) };
      this.hooks.reached(this.wave + 1);
    }
    this.king?.crack(this.wave);
    const { waves } = this, { ustad, biksu } = this.night, w = waves[this.wave], pool = Object.entries(w.list).flatMap(([t, n]) => Array(n).fill(t));
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    if (this.wave === 0) pool.sort((a, b) => (a === 'tuyul') - (b === 'tuyul')); // pocong lambat dulu
    this.queue = [...pool, ...w.boss, ...w.late];
    this.spawnTimer = 0.5;
    this.lastRow = -1; this.front = { left: 0, rows: [] };
    this.audio.wave();
    this.hooks.notice(`Wave ${this.wave + 1}: ${w.title}`, this.wave === waves.length - 1 ? 'Gelombang terakhir. Bertahanlah sampai subuh!' : 'Hantu mulai berdatangan');
    if (!this.ustad && ustad && this.wave >= ustad - 1) this.spawnUstad();
    if (!this.biksu && biksu && this.wave >= biksu - 1) this.spawnBiksu();
    this.hooks.hud(this);
  }

  // ---------- Ustad ----------
  spawnUstad(level = 1) {
    const obj = createUstadModel();
    this.dynamic.add(obj);
    // glow, tint, dan aura bergerak halus menuju nilai level saat ini
    this.ustad = { obj, level, prayedCount: 0, age: 0, timer: 2.2, burst: 0, burstTimer: 0, cast: 0, confused: 0, surge: 0, aura: 0, glow: 0, light: 0 };
    this.updateUstad(0);
    this.hooks.ustad(this.ustad);
    if (this.offense) return;
    this.hooks.notice('Ustad turun ke teras', 'Doanya akan menenangkan hantu yang mendekat');
  }

  addPrayed() {
    const u = this.ustad;
    if (!u || this.deckBelow) return; // level Ustad lawan ditentukan stage atau host
    u.prayedCount++;
    const next = u.level < (this.offense?.stage.ustadMax ?? USTAD.levels.length) && USTAD.levels[u.level];
    if (next && u.prayedCount >= next.need) {
      u.level++; u.surge = 1;
      this.fx.halo(u.obj.position, next.aura);
      this.audio.levelUp();
      this.hooks.notice(`Ustad Naik ke Level ${u.level}!`, next.text);
    }
    this.hooks.ustad(u);
  }

  // Target doa: hantu lokal terdekat didahulukan. Hantu yang kebal hanya diincar
  // kalau tidak ada hantu lokal dalam jangkauan (dan doanya akan memantul).
  prayerTarget(x, z, range) {
    // Raja Hantu yang sedang diikat Biksu didahulukan, karena doa itulah pembuka perisainya
    const tied = this.biksu?.target;
    if (tied?.type === 'raja' && !tied.dying && Math.hypot(tied.x - x, tied.z - z) < range) return tied;
    return this.nearestGhost(x, z, range, false) || this.nearestGhost(x, z, range, true);
  }

  nearestGhost(x, z, range, immune) {
    let best = null, bd = range;
    for (const g of this.ghosts) {
      if (g.dying || g.x > SPAWN_X || g.def.immuneToUstad !== immune) continue;
      const d = Math.hypot(g.x - x, g.z - z);
      if (d < bd) { bd = d; best = g; }
    }
    return best;
  }

  updateUstad(dt) {
    const u = this.ustad, lv = USTAD.levels[u.level - 1], { parts } = u.obj.userData, t = this.time;
    u.age += dt; u.timer -= dt; u.burstTimer -= dt;
    u.cast = max(0, u.cast - dt * 3.2); u.confused = max(0, u.confused - dt * 0.9); u.surge = max(0, u.surge - dt * 0.7);
    const ease = 1 - Math.exp(-3 * dt), walk = min(1, u.age / 1.7);
    u.aura += (lv.aura - u.aura) * ease * (walk < 1 ? 0 : 1);
    u.glow += (lv.glow - u.glow) * ease; u.light += (lv.light - u.light) * ease;

    // berjalan dari pintu ke anak tangga teras
    const k = walk * walk * (3 - 2 * walk);
    u.obj.position.set(USTAD.x - 2.3 * (1 - k), USTAD.y + 0.04 * (1 - k) + (walk < 1 ? abs(sin(walk * 14)) * 0.05 : 0), USTAD.z);

    // tasbih di samping, telapak kanan terbuka ke depan dan mengayun saat melepas doa
    const c = u.cast * u.cast, breathe = sin(t * 1.6);
    parts.armL.rotation.set(-0.25 + breathe * 0.06, 0, -0.22);
    parts.armR.rotation.set(-1.25 + breathe * 0.08 - c * 0.75, 0, 0.3 - c * 0.2);
    parts.head.rotation.x = 0.16 + sin(t * 1.6 - 0.6) * 0.09 - c * 0.22;
    parts.head.rotation.z = min(1, u.confused * 2) * 0.32; // miring kebingungan
    parts.body.rotation.x = -c * 0.12; parts.body.position.y = breathe * 0.012;
    parts.tasbih.rotation.x = 0.25 + sin(t * 2.1) * 0.14;

    const pulse = 1 + sin(t * 2.4) * 0.1 + u.surge * 0.8 + c * 0.25, gold = min(1, (u.level - 1) / 2);
    parts.aura.scale.setScalar(max(0.01, u.aura * (1 + sin(t * 1.7) * 0.03 + u.surge * 0.35)));
    parts.aura.rotation.y += dt * (0.25 + u.level * 0.12);
    parts.ring.material.emissive.lerpColors(EMERALD, GOLD, gold);
    parts.ring.material.emissiveIntensity = u.glow * pulse;
    parts.disc.material.emissive.copy(parts.ring.material.emissive);
    parts.disc.material.emissiveIntensity = u.glow * 0.2 * pulse;
    this.ustadLight.position.set(u.obj.position.x + 1.1, 1.3, u.obj.position.z + 1.2);
    this.ustadLight.color.copy(parts.ring.material.emissive);
    this.ustadLight.intensity = u.light * (1 + u.surge * 0.8 + c * 0.2);
    if (u.level >= 3 && Math.random() < dt * 9) {
      const a = Math.random() * PI * 2;
      this.fx.fire.emit({ x: u.obj.position.x + cos(a) * u.aura, y: 0.65, z: u.obj.position.z + sin(a) * u.aura, vx: 0, vy: 0.9, vz: 0, r: 0.9, g: 0.65, b: 0.2, size: 0.13, life: 1.4 });
    }

    if (walk < 1 || this.replica) return;
    if (u.timer <= 0 && this.prayerTarget(USTAD.x, USTAD.z, lv.range)) { u.timer = lv.interval; u.burst = lv.burst; u.burstTimer = 0; }
    if (u.burst > 0 && u.burstTimer <= 0) {
      const target = this.prayerTarget(USTAD.x, USTAD.z, lv.range);
      u.burst = target ? u.burst - 1 : 0; u.burstTimer = 0.17;
      if (target) this.pray(u, lv, target);
    }
  }

  pray(u, lv, target) {
    this.emit('pray', target.id);
    const obj = createProjectile('doa', u.level);
    obj.position.set(USTAD.x + 0.6, USTAD.y + 1.6, USTAD.z + 0.2);
    obj.scale.setScalar(lv.size);
    this.dynamic.add(obj);
    this.shots.push({ obj, prayer: true, target, lv, tint: min(2, u.level - 1), age: 0, trail: 0 });
    u.cast = 1;
    this.audio.pray();
  }

  updatePrayer(s, dt) {
    const p = s.obj.position;
    s.age += dt;
    if (s.bounce) { // memantul balik lalu padam
      s.bounce.y -= 9 * dt; p.addScaledVector(s.bounce, dt);
      s.obj.scale.setScalar(max(0.01, s.lv.size * (1 - s.age / 0.7)));
      if (s.age >= 0.7) s.gone = true;
      return;
    }
    if (s.target.dying || s.target.gone) s.target = this.prayerTarget(p.x, p.z, 7);
    if (!s.target || s.age > 5) { s.gone = true; return this.fx.flameHit(p, s.tint); }
    const g = s.target, step = s.lv.speed * dt;
    v2.set(g.x, g.obj.position.y + g.def.height * 0.55, g.obj.position.z).sub(p);
    const d = v2.length();
    if (d <= step + 0.35) {
      if (g.def.immuneToUstad) return this.deflectPrayer(s, g);
      s.gone = true;
      this.fx.flameHit(p, s.tint);
      if (s.lv.push) g.push = s.lv.push * (g.type === 'genderuwo' ? 0.4 : 1);
      return this.hurtGhost(g, s.lv.damage, s.lv.slow, 'ustad');
    }
    p.addScaledVector(v2, step / d);
    s.obj.lookAt(v2.add(p)); // lidah api mengekor di belakang arah terbang
    s.obj.scale.setScalar(s.lv.size);
    s.obj.userData.flames.forEach((f, i) => { const k = s.age * (31 + i * 9); f.scale.set(1 + sin(k) * 0.12, 1 + cos(k * 1.3) * 0.12, 1 + sin(k * 0.8 + i) * 0.25); });
    s.trail -= dt;
    if (s.trail <= 0) { s.trail = 0.028; this.fx.flameTrail(p, s.tint, s.lv.size); }
  }

  deflectPrayer(s, g) {
    s.age = 0;
    s.bounce = new THREE.Vector3(-3.6 - Math.random() * 1.5, 3.4, (Math.random() - 0.5) * 4);
    this.fx.deflect(s.obj.position);
    this.audio.bonk();
    if (this.ustad) this.ustad.confused = 1;
    if (this.time - (g.lastShrug ?? -9) > 1) { // satu teks per hantu per detik
      g.lastShrug = this.time;
      this.hooks.shrug(g, Math.random() < 0.5 ? 'Beda Bahasa!' : 'Gak Mempan!');
    }
  }

  // ---------- Biksu ----------
  // power: dps dan hold; stage penyerang memakai angkanya sendiri
  spawnBiksu(power = null, quiet = !!power) {
    const obj = createBiksuModel();
    this.dynamic.add(obj);
    this.biksu = { obj, power: power || BIKSU, def: { height: 2.1 }, age: 0, timer: 0, grip: 0, spark: 0, cast: 0, surge: 1, target: null, nag: 5 };
    this.updateBiksu(0);
    this.audio.gong();
    if (quiet) return;
    this.hooks.guards(this);
    this.hooks.notice('Biksu Tiba!', 'Tarik garis dari Biksu ke hantu Asia Tenggara untuk mengalahkannya.');
  }

  // Hantu SEA, atau Raja Hantu setelah ia murka.
  canBind(g) { return g.def.origin === 'SEA' || (g.type === 'raja' && this.king?.phase === 3); }

  lockTarget(g) {
    const b = this.biksu;
    if (!b || g.dying || g.gone || !this.canBind(g)) return false;
    if (b.target !== g) b.grip = 0;
    b.target = g; b.surge = 1;
    this.audio.bind();
    return true;
  }

  // Dipanggil tiap bingkai karena hantu tetap bergerak walau penunjuk diam.
  updateDrag() {
    const d = this.drag;
    this.aimRope.visible = !!d; this.aimRing.visible = false;
    if (d) {
      const ray = this.aimDrag(), aspect = innerWidth / innerHeight;
      // hantu terdekat dalam ruang layar, dengan toleransi ramah jari
      const reach = max(0.075, 80 / innerHeight);
      let best = null, bd = reach;
      for (const g of this.ghosts) {
        if (g.dying || g.veiled) continue; // yang di balik kabut tidak boleh ketahuan
        v2.set(g.obj.position.x, g.obj.position.y + g.def.height * 0.5, g.obj.position.z).project(this.camera);
        const dist = Math.hypot((v2.x - d.ndc.x) * aspect, v2.y - d.ndc.y);
        if (dist < bd) { bd = dist; best = g; }
      }
      d.target = best;
      const ok = !!best && this.canBind(best);
      if (best) v2.set(best.obj.position.x, best.obj.position.y + best.def.height * 0.5, best.obj.position.z);
      else {
        // tanpa target, ujung garis mengikuti penunjuk pada ketinggian dada
        const t = ray.direction.y < -0.05 ? (0.9 - ray.origin.y) / ray.direction.y : 30;
        v2.copy(ray.direction).multiplyScalar(min(t, 60)).add(ray.origin);
      }
      // pratinjau: tali tipis putus-putus yang bergetar, menguat di atas target yang sah
      const { material, userData } = this.aimRope;
      userData.shape(this.ropeHand(), v2, this.time, { radius: ok ? 0.06 : 0.04, wave: ok ? 0.1 : 0.16, sag: 0.15, dash: true, speed: 16 });
      material.emissive.copy(ok ? BEAM_LOCK : best ? BEAM_BAD : BEAM_IDLE); material.emissiveIntensity = ok ? 4.5 : best ? 1 : 2.2;
      if (ok) this.placeRing(this.aimRing, best, 5, 1.12);
    }
    this.drawRope();
    const t = this.biksu?.target;
    this.lockRing.visible = !!t && !t.dying && !t.gone;
    if (this.lockRing.visible) this.placeRing(this.lockRing, t, 3, 0.92);
  }

  placeRing(ring, g, glow, size) {
    ring.visible = true;
    ring.position.set(g.obj.position.x, 0.07, g.obj.position.z);
    ring.rotation.y = this.time * 1.4;
    ring.scale.setScalar(size * (g.def.scale || 1) * (1 + sin(this.time * 6) * 0.05));
    ring.material.emissiveIntensity = glow;
  }

  endDrag(commit) {
    const d = this.drag;
    if (!d) return;
    if (commit) {
      this.updateDrag();
      if (d.target && this.lockTarget(d.target)) this.offense?.aimed?.(d.target);
      else if (d.target) { this.audio.deny(); this.hooks.shrug(d.target, d.target.type === 'raja' ? 'Belum bisa diikat!' : 'Itu urusan Ustad!'); }
    }
    this.drag = null;
    this.controls.enabled = true;
    this.aimRope.visible = this.aimRing.visible = false;
    this.canvas.style.cursor = 'default';
  }

  updateBiksu(dt) {
    const b = this.biksu, { parts } = b.obj.userData, t = this.time;
    b.age += dt;
    b.cast = max(0, b.cast - dt * 2.6); b.surge = max(0, b.surge - dt * 0.8);
    const walk = min(1, b.age / 1.9), k = walk * walk * (3 - 2 * walk);
    b.obj.position.set(BIKSU.x - 2.3 * (1 - k), BIKSU.y + 0.04 * (1 - k) + (walk < 1 ? abs(sin(walk * 14)) * 0.05 : 0), BIKSU.z);
    if (b.target && (b.target.dying || b.target.gone)) b.target = null;

    // satu telapak tegak di dada; tongkat terangkat saat garis ditarik dan mengayun saat menembak
    const breathe = sin(t * 1.4), c = b.cast * b.cast, ready = this.drag ? 0.8 : b.target ? 0.35 : 0;
    parts.armL.rotation.set(breathe * 0.03 - c * 0.15, 0, 0);
    parts.armR.rotation.set(-1.0 + breathe * 0.04 - ready * 0.35 - c * 0.7, 0, 0.2 - ready * 0.2 - c * 0.2);
    parts.staff.rotation.x = 1.0 - ready * 0.1 + c * 0.55;
    parts.head.rotation.x = 0.13 + sin(t * 1.4 - 0.5) * 0.05 - ready * 0.12;
    parts.body.rotation.x = c * 0.1; parts.body.position.y = breathe * 0.01;
    const waiting = this.leadsBiksu && !b.target && !this.drag && this.ghosts.some((g) => !g.dying && this.canBind(g) && !g.veiled && g.x < FIRE_X);
    const call = waiting ? 0.5 + 0.5 * sin(t * 6) : 0; // aura berkedip mengajak pemain menarik garis
    parts.aura.scale.setScalar(BIKSU.aura * k * (1 + b.surge * 0.35 + call * 0.12 + sin(t * 1.6) * 0.03) + 0.01);
    parts.aura.rotation.y -= dt * (b.target ? 1.3 : 0.35);
    parts.ring.material.emissiveIntensity = BIKSU.glow * (1 + b.surge * 0.9 + call * 0.8 + c * 0.3);

    if (walk < 1) return;
    if (waiting) {
      b.nag -= dt;
      if (b.nag <= 0) { b.nag = 6; this.hooks.shrug(b, 'Tarik garis!'); }
    } else b.nag = 2.5;
    this.updateBind(b, dt);
  }

  // Tali Cahaya: menjulur ke target, lalu melukai terus selama mengikat.
  updateBind(b, dt) {
    const g = b.target;
    if (!g) { b.grip = 0; return; }
    if (b.grip < 1) {
      b.grip = min(1, b.grip + dt / 0.22);
      if (b.grip < 1) return;
      b.cast = 1; b.timer = 0;
      this.fx.sealHit(this.waist(g, v1));
    }
    b.cast = max(b.cast, 0.45 + sin(this.time * 5) * 0.12); // menahan tarikan
    b.spark -= dt;
    if (b.spark <= 0 && this.rope.visible) {
      b.spark = 0.045;
      this.fx.ropeSpark(this.rope.userData.point(Math.random(), v1));
      const a = Math.random() * PI * 2;
      this.waist(g, v1); v1.x += cos(a) * 0.5; v1.z += sin(a) * 0.5;
      this.fx.ropeSpark(v1);
    }
    b.timer -= dt;
    if (b.timer > 0) return;
    b.timer += BIND_TICK;
    this.hurtGhost(g, b.power.dps * BIND_TICK, 0, 'biksu'); // di layar tamu hanya kilatan
  }

  ropeHand() { return this.biksu.obj.userData.parts.armR.localToWorld(hand.set(0, -0.5, 0.05)); }
  waist(g, out) { return out.set(g.obj.position.x, g.obj.position.y + g.def.height * (g.def.scale || 1) * 0.5, g.obj.position.z); }

  drawRope() {
    const b = this.biksu, g = b?.target, on = !!g && !g.dying && !g.gone && this.state === 'playing' && b.age > 1.9;
    this.rope.visible = on; this.knot.visible = on && b.grip >= 1;
    if (!on) return;
    const { rope, knot, time: t } = this, tight = b.grip >= 1, from = this.ropeHand();
    this.waist(g, v2);
    if (!tight) v2.lerpVectors(from, v2, b.grip);
    // baru terikat: tali tersentak lebar, lalu menegang dengan getaran halus
    rope.userData.shape(from, v2, t, { radius: 0.105, wave: 0.13 + b.surge ** 3 * 0.35, sag: tight ? 0.05 : 0.25, speed: 7 });
    rope.material.emissiveIntensity = 2.7 + sin(t * 9) * 0.3 + b.surge * 1.5;
    if (!tight) return;
    const r = 0.52 * (g.def.scale || 1) * (g.def.height > 2.6 ? 2 : 1.1);
    knot.position.copy(v2);
    knot.scale.setScalar(r * (1 + b.surge ** 2 * 0.8 + sin(t * 7) * 0.05));
    knot.userData.loops.forEach((l, i) => { l.rotation.y = t * (i % 2 ? -3.4 : 2.6) + i; });
    knot.userData.material.emissiveIntensity = rope.material.emissiveIntensity;
  }

  // ---------- Simulasi ----------
  update(dt) {
    for (const t in this.cooldowns) this.cooldowns[t] = max(0, this.cooldowns[t] - dt);
    if (this.offense) this.offense.update(dt);
    else this.updateWaves(dt);
    if (this.state !== 'playing') return; // pertandingan bisa berakhir di langkah ini
    if (!this.deckBelow) this.skyTimer -= dt;
    if (this.skyTimer <= 0) { this.skyTimer = this.offense?.stage.sky ?? this.night.sky; this.dropOrb(colToX(Math.floor(Math.random() * 7)), rowToZ(Math.floor(Math.random() * ROWS)), 8); }
    if (this.ustad) this.updateUstad(dt);
    if (this.biksu) this.updateBiksu(dt);
    this.units.forEach((u) => u.dead || this.updateUnit(u, dt));
    this.shots.forEach((s) => this.updateShot(s, dt));
    this.ghosts.forEach((g) => this.updateGhost(g, dt));
    this.mergeGhosts();
    this.orbs.forEach((o) => this.updateOrb(o, dt));
    this.units = this.units.filter((u) => !u.dead);
    for (const key of ['shots', 'orbs', 'ghosts']) {
      this[key] = this[key].filter((e) => {
        if (!e.gone) return true;
        this.dynamic.remove(e.obj);
        if (key === 'ghosts') e.obj.userData.dispose();
        return false;
      });
    }
    if (this.night.fog) this.fogBank.userData.drift(this.time);
    if (this.night.rain) {
      this.rain.userData.fall(this.time);
      if (Math.random() < dt * 24) this.fx.drop(v1.set((Math.random() - 0.5) * COLS * TILE, 0.06, (Math.random() - 0.5) * ROWS * TILE));
    }
    this.king?.update(dt);
    if (this.wave === this.waves.length - 1 && (!this.king || this.king.over) && !this.queue.length && !this.ghosts.length) {
      this.endTimer += dt;
      if (this.endTimer > 0.8) this.finish(true);
    }
  }

  updateWaves(dt) {
    this.waveAge += dt;
    if (this.queue.length) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const { rows, assault } = this.night;
        if (assault) {
          // serbuan memusat di dua jalur, lalu pindah setelah beberapa pasang
          if (!this.front.left--) {
            const pool = rows.filter((r) => !this.front.rows.includes(r)), pick = () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
            this.front = { left: assault - 1, rows: [pick(), pick()] };
          }
          for (const row of this.front.rows) if (this.queue.length) this.arrive(this.queue.shift(), row);
        } else {
          let row;
          do row = rows[Math.floor(Math.random() * rows.length)]; while (row === this.lastRow);
          this.lastRow = row;
          this.arrive(this.queue.shift(), row);
        }
        this.spawnTimer = this.waves[this.wave].gap * this.level.gap * (0.8 + Math.random() * 0.4);
        if (!this.queue.length) this.nextWave = 25;
      }
    } else if (this.wave < this.waves.length - 1) {
      if (this.wave >= 0 && !this.ghosts.length) this.nextWave = min(this.nextWave, 5);
      this.nextWave -= dt;
      if (this.nextWave <= 0) this.startWave();
    }
  }

  // entry: jenis hantu, atau 'jenis:tier' untuk mini boss yang datang sudah berevolusi
  arrive(entry, row) {
    const [type, tier] = entry.split(':'), g = this.spawnGhost(type, row);
    if (!tier) return;
    this.evolve(g, min(+tier, this.level.cap), false);
    g.hp = g.def.hp;
    if (+tier < 3) return;
    this.boss = g;
    this.audio.wave();
    this.hooks.notice(`${g.def.name} Murka!`, 'Mini boss datang. Siapkan tembok dan tembakan terkuatmu', true);
  }

  updateUnit(u, dt) {
    const { obj, def } = u, { parts, tintable } = obj.userData;
    u.age += dt; u.timer -= dt;
    u.recoil = max(0, u.recoil - dt * 5); u.flash = max(0, u.flash - dt * 5); u.pulse = max(0, u.pulse - dt * 1.2);
    // muncul dari tanah dengan sedikit pantulan
    const k = min(1, u.age / 0.35), pop = k < 1 ? 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2 : 1;
    obj.scale.setScalar(max(0.01, pop));
    const t = this.time + u.phase;

    if (u.type === 'melati') {
      const charge = max(0, 1 - u.timer / 1.5); // berdenyut menjelang panen
      parts.petal.emissiveIntensity = 0.3 + charge * (0.7 + 0.35 * sin(t * 12)) + u.pulse * 1.4;
      parts.blooms.forEach((b, i) => b.scale.setScalar(1 + 0.04 * sin(t * 2 + i) + charge * 0.1 + u.pulse * 0.2));
      parts.plant.rotation.z = sin(t * 1.3) * 0.05;
      if (u.timer <= 0) { u.timer = def.interval; u.pulse = 1; this.deckBelow ? this.offense.harvest() : this.dropOrb(u.x + 0.55, u.z + 0.45, 1.4); }
    } else if (u.type === 'bambu' || u.type === 'kendi') {
      const r = u.recoil * u.recoil;
      if (u.type === 'bambu') {
        parts.barrel.position.x = 0.05 - r * 0.38;
        parts.canes.rotation.z = r * 0.13 + sin(t * 1.1) * 0.02;
      } else {
        parts.body.rotation.z = r * 0.24;
        parts.body.scale.set(1 + r * 0.1, 1 - r * 0.12 + sin(t * 2) * 0.01, 1 + r * 0.1);
      }
      if (u.timer <= 0 && !this.replica && this.ghosts.some((g) => !g.dying && g.row === u.row && g.x > u.x - 0.3 && g.x < FIRE_X)) {
        u.timer = this.offense ? this.offense.fireDelay(u) : def.interval; u.recoil = 1;
        this.shoot(u);
      }
    } else if (u.type === 'bawang') {
      const hurt = u.hp / def.hp < 0.5;
      parts.cracks.visible = hurt; parts.shell.visible = !hurt;
      parts.body.scale.set(1 + sin(t * 2) * 0.012 + u.flash * 0.05, 1 - sin(t * 2) * 0.012 - u.flash * 0.05, 1);
    } else if (u.type === 'petasan') {
      const f = u.mine ? this.offense.mineFuse(u, dt) : min(1, u.age / def.fuse);
      parts.spark.scale.setScalar(1 + 0.5 * sin(t * 50));
      parts.body.scale.setScalar(1 + f * f * 0.28 + sin(t * 40) * 0.02 * f);
      if (!u.mine || u.armed) { parts.spark.getWorldPosition(v1); this.fx.fuse(v1); }
      if (f >= 1 && !this.replica) return this.explode(u);
    }
    const dark = u.type === 'bawang' && u.hp / def.hp < 0.5;
    for (const m of tintable) {
      m.color.copy(m.userData.base);
      if (dark) m.color.multiply(CHARRED);
      m.emissive.copy(m.userData.baseEmissive).lerp(FLASH, u.flash * 0.25);
    }
  }

  shoot(u) {
    this.emit('shoot', u.id);
    const water = u.type === 'kendi', obj = createProjectile(u.type);
    obj.position.set(u.x + (water ? 1 : 0.8), water ? 1.02 : 0.84, u.z);
    this.dynamic.add(obj);
    this.shots.push({ obj, water, row: u.row, x: obj.position.x, speed: water ? 8.5 : 12, damage: u.def.damage, slow: u.def.slow || 0, trail: 0 });
    water ? this.audio.splash() : this.audio.bamboo();
  }

  updateShot(s, dt) {
    if (s.prayer) return this.updatePrayer(s, dt);
    const prev = s.x;
    s.x += s.speed * dt;
    s.obj.position.x = s.x;
    if (s.water) {
      const w = sin(this.time * 22) * 0.12;
      s.obj.scale.set(1.12 + w, 1 - w, 1 - w);
      s.trail -= dt;
      if (s.trail <= 0) { s.trail = 0.05; this.fx.burst(this.fx.fire, 1, s.obj.position, [0.1, 0.34, 0.5], { size: 0.13, speed: 0.5, gravity: 5, up: 0, life: 0.4 }); }
    } else s.obj.rotation.x += dt * 14;
    let hit = null;
    for (const g of this.ghosts) if (!g.dying && g.row === s.row && g.x + 0.35 >= prev && g.x - 0.35 <= s.x && (!hit || g.x < hit.x)) hit = g;
    if (hit) {
      s.gone = true;
      v2.set(hit.x - 0.3, min(s.obj.position.y, hit.def.height * 0.7), hit.z);
      s.water ? this.fx.splash(v2) : this.fx.splinter(v2);
      this.hurtGhost(hit, s.damage, s.slow);
    } else if (s.x > SPAWN_X + 2) s.gone = true;
  }

  updateGhost(g, dt) {
    const { obj, def } = g, { parts, tintable } = obj.userData;
    g.flash = max(0, g.flash - dt * 6); g.slow = max(0, g.slow - dt);
    if (g.veiled && g.x < FOG_X) { g.veiled = false; obj.visible = true; this.fx.fog(v1.set(g.x, 0.6, g.obj.position.z)); this.hooks.label(g); }
    for (const m of tintable) {
      m.color.copy(m.userData.base);
      m.emissive.copy(m.userData.baseEmissive).lerp(g.flashColor || FLASH, g.flash * 0.3);
      if (g.slow) { m.color.lerp(COLD, 0.45); m.emissive.lerp(COLD, 0.06); }
    }
    if (g.aura) { // cincin tetap di tanah walau hantunya melompat atau melayang
      g.aura.visible = !g.dying;
      g.aura.position.y = (0.08 - obj.position.y) / obj.scale.y;
      g.aura.rotation.y += dt * (g.tier > 2 ? 1.7 : 1);
      g.aura.userData.marks.rotation.y -= dt * 2.4;
    }
    if (g.dying) {
      g.dying += dt;
      const k = min(1, g.dying / (g.prayed || g.sealed ? 1.3 : 0.7));
      if (g.prayed || g.sealed) {
        // ditenangkan: melayang naik sambil memudar menjadi cahaya
        obj.position.y += dt * (0.6 + k * 1.6);
        for (const m of tintable) m.emissive.lerp(BLESSED, k * 0.5);
        obj.scale.setScalar(max(0.01, GHOST_SCALE * (def.scale || 1) * (1 - k ** 3)));
        if (k >= 1) g.gone = true;
        return;
      }
      obj.rotation.z = -k * 1.3; obj.position.y = k * 0.5;
      obj.scale.setScalar(max(0.01, GHOST_SCALE * (def.scale || 1) * (1 - k * k)));
      if (k >= 1) g.gone = true;
      return;
    }

    if (g.type === 'raja') return this.king.move(g, dt);
    g.rest = max(0, g.rest - dt);
    if (g.pop) {
      g.pop = max(0, g.pop - dt / 0.5);
      obj.scale.setScalar(GHOST_SCALE * (def.scale || 1) * (1 + 0.35 * sin(PI * g.pop ** 0.7)));
    }

    const bound = this.biksu?.target === g && this.biksu.grip >= 1; // terikat Tali Cahaya
    // Amukan Raja Hantu menembus semua perlambatan
    const rate = this.offense?.rage > 0 ? FURY.ghost_all.rate : min(g.slow ? 0.5 : 1, bound ? this.biksu.power.hold : 1);
    if (def.hunt && !g.prey) {
      // Palasik pindah baris bila Bunga Melati di baris sebelah sudah dekat
      g.prey = this.units.find((u) => !u.dead && u.type === 'melati' && abs(u.row - g.row) <= 1 && g.x - u.x > 0.5 && g.x - u.x < def.hunt) || null;
      if (g.prey) g.row = g.prey.row;
    } else if (g.prey?.dead) g.prey = null;
    let target = null;
    if (g.breach) target = this.offense.target(g);
    else for (const u of this.units) if (!u.dead && u.row === g.row && u.type !== 'petasan' && g.x - u.x < (def.reach || 1.05) && g.x - u.x > -0.6) target = u;
    g.biting = !!target;
    let step = def.speed * TILE * rate * dt * (this.offense?.speed ?? 1);
    if (this.replica) step = g.push = 0; // posisi datang dari host
    if (g.push) { // dorongan doa, dihaluskan selama beberapa bingkai
      const back = min(g.push, dt * 2.2);
      g.push -= back; g.x = min(SPAWN_X, g.x + back);
    }
    g.phase += dt * rate;
    if (g.type === 'kolorijo') {
      // sekali saja melompati unit penghalang; Bawang Merah terlalu besar untuk dilompati
      if (target && !g.leap && !g.leapt && target.type !== 'bawang') { g.leapt = true; g.leap = { t: 0, from: g.x, to: target.x - 1.25 }; this.fx.dust(v1.set(g.x, 0.1, g.z), 6); }
      if (g.leap) {
        g.leap.t = min(1, g.leap.t + (dt * rate) / 0.75);
        g.x = g.leap.from + (g.leap.to - g.leap.from) * g.leap.t;
        target = null; step = 0; g.biting = false; g.push = 0;
      }
    }

    if (g.type === 'pocong') {
      // lompatan parabola: hanya maju saat di udara
      const T = 1.0, air = 0.6, before = Math.floor((g.phase - dt * rate) / T), p = (g.phase / T) % 1;
      if (Math.floor(g.phase / T) > before) g.landed = false;
      const q = min(1, p / air), y = 4 * q * (1 - q);
      obj.position.y = y * (target ? 0.22 : 0.62);
      parts.body.rotation.x = (p < air ? cos(q * PI) * -0.13 : 0) + (target ? y * 0.3 : 0);
      const squash = p > air ? sin(((p - air) / (1 - air)) * PI) * 0.13 : 0;
      parts.body.scale.set(1 + squash, 1 - squash, 1 + squash);
      if (p >= air && !g.landed) { g.landed = true; this.fx.dust(v1.set(g.x, 0.1, g.z), 4); }
      step = p < air ? step / air : 0;
    } else if (g.type === 'banaspati') {
      const w = g.phase * 3.2;
      obj.position.y = 0.05 + sin(w) * 0.13;
      parts.body.rotation.z = sin(w * 0.7) * 0.12;
      parts.flames.scale.set(1 + sin(this.time * 17) * 0.06, 1 + sin(this.time * 23 + 1) * 0.14, 1);
      if (this.night.rain) parts.flames.scale.multiplyScalar(0.68);
      parts.flames.rotation.y = sin(this.time * 5) * 0.25;
      parts.ring.rotation.y += dt * 3.4; parts.ring.rotation.x = 0.35 + sin(w * 0.5) * 0.15;
      g.puff = (g.puff || 0) - dt;
      if (g.puff <= 0) { g.puff = 0.09; this.fx[this.night.rain && Math.random() < 0.6 ? 'steam' : 'ember'](v1.set(g.x + 0.15, 1.15, g.z)); }
      for (const u of this.units) {
        if (u.dead || u.type === 'petasan' || Math.hypot(u.x - g.x, u.z - g.z) > def.heat) continue;
        if (Math.random() < dt * 2) u.flash = 1;
        this.hurtUnit(u, def.burn * this.night.burn * dt, g);
      }
      if (g.breach && target) this.offense.hurtSeal(def.burn * dt, false, g);
    } else if (g.type === 'lampor') {
      const w = g.phase * 1.3;
      obj.position.y = 0.12 + sin(w) * 0.12;
      parts.body.rotation.x = -0.07 + sin(w * 0.8) * 0.06 + (target ? sin(g.phase * 8) * 0.12 : 0);
      parts.body.rotation.z = 0.09 + sin(w * 0.6) * 0.06;
      parts.cloth.scale.set(1 + sin(w * 2.3) * 0.02, 1, 1);
    } else if (g.type === 'kolorijo') {
      const w = g.phase * (target ? 8 : 11), air = g.leap ? 4 * g.leap.t * (1 - g.leap.t) : 0;
      obj.position.y = air * 1.9 + (target || g.leap ? 0 : abs(sin(w * 0.5)) * 0.2);
      if (g.leap) {
        parts.legL.rotation.x = -1.1 * air; parts.legR.rotation.x = 0.7 * air;
        parts.armL.rotation.x = -2.4 * air; parts.armR.rotation.x = -2.1 * air;
        if (g.leap.t >= 1) { g.leap = null; this.fx.dust(v1.set(g.x, 0.1, g.z), 8); }
      } else {
        const a = target ? 0.15 : 0.8;
        parts.legL.rotation.x = sin(w) * a; parts.legR.rotation.x = -sin(w) * a;
        parts.armL.rotation.x = target ? -1.3 + sin(w) * 0.7 : -sin(w) * a - 0.2; parts.armR.rotation.x = target ? -1.3 - sin(w) * 0.7 : sin(w) * a - 0.2;
      }
      parts.armL.rotation.z = -0.2; parts.armR.rotation.z = 0.2;
      parts.head.rotation.y = sin(g.phase * 1.3) * 0.2;
    } else if (g.type === 'palasik') {
      const w = g.phase * 1.8, eager = g.prey ? 1 : 0;
      g.z += (rowToZ(g.row) - g.z) * min(1, dt * 2.2); // geser halus ke baris incaran
      obj.position.z = g.z + sin(w * 0.7) * 0.06;
      obj.position.y = 0.14 + sin(w) * 0.07;
      parts.body.rotation.x = 0.06 + eager * 0.14; parts.body.rotation.z = sin(w * 0.6) * 0.05;
      parts.robe.rotation.y = sin(w * 0.4) * 0.2;
      parts.head.rotation.z = sin(w * 0.5) * 0.12;
      const reach = target ? sin(g.phase * 9) * 0.5 : sin(w) * 0.1;
      parts.armL.rotation.x = -0.7 - eager * 0.6 + reach; parts.armR.rotation.x = -0.7 - eager * 0.6 - reach;
      g.puff = (g.puff || 0) - dt;
      if (g.puff <= 0) { g.puff = 0.15; this.fx.violet(v1.set(g.x, 0.25, g.z)); }
    } else if (g.type === 'aswang') {
      // derap empat kaki; menerkam saat menyerang
      const w = g.phase * (target ? 7 : 16), a = target ? 0.2 : 0.85;
      parts.legs.forEach((l, i) => { l.rotation.x = sin(w + (i < 2 ? 0 : 2.4) + (i % 2) * 0.5) * a; });
      const lunge = target ? max(0, sin(g.phase * 9)) : 0;
      parts.body.position.y = target ? 0 : abs(sin(w * 0.5)) * 0.14;
      parts.torso.rotation.x = target ? -lunge * 0.3 : sin(w) * 0.1;
      if (target) { parts.legs[0].rotation.x = -lunge * 1.3; parts.legs[1].rotation.x = -lunge * 1.1; }
      parts.head.rotation.x = 0.1 + lunge * 0.4 - parts.torso.rotation.x * 0.6;
      parts.eyes.material.emissiveIntensity = (7 + sin(this.time * 7) * 1.5) * (g.tier > 2 ? 1.6 : 1);
    } else if (g.type === 'mada') {
      const w = g.phase * 2;
      obj.position.y = 0.05 + sin(w) * 0.04;
      parts.body.rotation.z = sin(w * 0.9) * 0.09;
      parts.head.rotation.z = -sin(w * 0.9 - 0.5) * 0.14; parts.head.rotation.x = 0.15;
      parts.hair.rotation.x = 0.03 + sin(w - 0.7) * 0.03;
      const reach = target ? sin(g.phase * 8) * 0.5 : sin(w) * 0.1;
      parts.armL.rotation.x = (target ? -1.4 : -0.75) + reach; parts.armR.rotation.x = (target ? -1.4 : -0.9) - reach;
      g.puff = (g.puff || 0) - dt;
      if (g.puff <= 0) { g.puff = 0.16; this.fx.mist(v1.set(g.x, 0.6 + Math.random(), g.z)); this.fx.drip(v1); }
    } else if (g.type === 'tuyul' || g.type === 'phipop') {
      if (g.type === 'phipop') { g.puff = (g.puff || 0) - dt; if (g.puff <= 0) { g.puff = 0.12; this.fx.gloom(v1.set(g.x + 0.25, 0.7, g.z)); } }
      const w = g.phase * (target ? 9 : 15), a = target ? 0.25 : 0.95;
      parts.legL.rotation.x = sin(w) * a; parts.legR.rotation.x = -sin(w) * a;
      parts.armL.rotation.x = target ? -1.4 + sin(w * 1.6) * 0.5 : -sin(w) * a - 0.4;
      parts.armR.rotation.x = target ? -1.4 - sin(w * 1.6) * 0.5 : sin(w) * a - 0.4;
      parts.body.position.y = abs(sin(w)) * 0.09;
      parts.body.rotation.z = sin(w) * 0.07;
      parts.head.rotation.z = -sin(w * 0.5) * 0.12;
    } else if (g.type === 'kuntilanak') {
      const w = g.phase * 2.2;
      obj.position.y = 0.42 + sin(w) * 0.17;
      obj.position.z = g.z + sin(w * 0.6) * 0.14;
      parts.body.rotation.x = 0.1 + sin(w * 0.8) * 0.05; parts.body.rotation.z = sin(w * 0.7) * 0.07;
      parts.hair.rotation.x = 0.1 + sin(w * 0.9 - 0.8) * 0.09; parts.hair.rotation.z = sin(w * 0.7 - 1) * 0.06;
      parts.dress.rotation.y = sin(w * 0.5) * 0.2;
      const reach = target ? sin(g.phase * 9) * 0.45 : sin(w) * 0.12;
      parts.armL.rotation.x = -1.25 + reach; parts.armR.rotation.x = -1.25 - reach;
    } else if (g.type === 'krasue' || g.type === 'penanggal') {
      const zig = g.type === 'penanggal', w = g.phase * (zig ? 3.4 : 2.4);
      obj.position.y = zig ? 0.22 + sin(w * 1.3) * 0.09 : 0.3 + sin(w) * 0.27;
      obj.position.z = g.z + (zig ? Math.asin(sin(w)) * 0.32 : 0); // gelombang segitiga = zigzag
      parts.body.rotation.z = zig ? cos(w) * 0.16 : sin(w * 0.6) * 0.06;
      parts.head.rotation.x = target ? -0.1 + sin(g.phase * 12) * 0.32 : 0.06 + sin(w) * 0.06;
      parts.hair.rotation.x = 0.14 + sin(w - 0.9) * 0.1;
      parts.trail.rotation.x = 0.2 + sin(w - 1.1) * 0.16; parts.trail.rotation.z = sin(w * 0.8 - 0.7) * 0.17;
      if (zig) parts.aura.scale.setScalar(2.3 + sin(this.time * 3) * 0.15);
    } else if (g.type === 'manananggal') {
      const w = g.phase * 9, flap = sin(w);
      obj.position.y = 0.3 + sin(w - 1.2) * 0.1;
      parts.wingL.rotation.set(0, -flap * 0.75 + 0.15, -flap * 0.42); parts.wingR.rotation.set(0, flap * 0.75 - 0.15, flap * 0.42);
      parts.torso.rotation.x = target ? 0.25 + sin(g.phase * 10) * 0.2 : 0.38;
      parts.head.rotation.x = -0.3; parts.hair.rotation.x = 0.35 + flap * 0.06;
      const claw = target ? sin(g.phase * 10) * 0.6 : sin(w * 0.3) * 0.1;
      parts.armL.rotation.x = -1.2 + claw; parts.armR.rotation.x = -1.2 - claw;
    } else if (g.type === 'maenak') {
      const w = g.phase * 1.5;
      obj.position.y = 0.16 + sin(w) * 0.05;
      parts.body.rotation.z = sin(w * 0.7) * 0.03;
      parts.head.rotation.z = sin(w * 0.6) * 0.1; parts.hair.rotation.x = 0.05 + sin(w - 0.8) * 0.05;
      // lengan memanjang sampai menyentuh unit yang diserang
      const want = target ? max(0.9, g.x - target.x - 0.2) * (0.82 + 0.18 * sin(g.phase * 7)) : 0.62;
      g.arm = (g.arm ?? 0.62) + (want - (g.arm ?? 0.62)) * min(1, dt * 6);
      const lift = min(1, max(0, (g.arm - 0.62) * 3));
      parts.arms.forEach((a, i) => {
        const side = i ? 1 : -1;
        a.joint.rotation.set(-0.12 - lift * 1.3, lift * -0.7, side * (0.14 - lift * 0.1) + sin(w + i) * 0.03);
        a.sleeve.scale.y = g.arm; a.hand.position.y = -g.arm;
      });
    } else {
      const w = g.phase * 2.8;
      parts.legL.rotation.x = target ? 0 : sin(w) * 0.42; parts.legR.rotation.x = target ? 0 : -sin(w) * 0.42;
      const slam = target ? -1.5 - sin(g.phase * 5) * 0.8 : 0;
      parts.armL.rotation.x = target ? slam : -sin(w) * 0.32; parts.armR.rotation.x = target ? slam : sin(w) * 0.32;
      parts.torso.rotation.x = 0.13 + (target ? sin(g.phase * 5) * 0.12 : 0); parts.torso.rotation.z = sin(w) * 0.05;
      parts.body.position.y = abs(cos(w)) * 0.05;
      parts.head.rotation.y = sin(g.phase * 0.9) * 0.2;
      parts.eyes.material.emissiveIntensity = ((g.type === 'hanturaya' ? 5 : 7) + sin(this.time * 4) * 1.2) * (g.tier > 2 ? 1.6 : 1);
    }

    if (target && !target.dead) {
      this.audio.chew();
      if (Math.random() < dt * 5) target.flash = 1;
      this.hurtUnit(target, def.dps * rate * dt, g);
      if (g.breach) this.offense.face(g, target.x - g.x, target.z - g.z);
    } else if (g.breach) this.offense.walk(g, step);
    else g.x -= step;
    obj.position.x = g.x;
    if (this.offense) { if (!g.breach && g.x < OFFENSE.breachX) this.offense.breach(g); } else if (g.x < HOUSE_X) this.finish(false);
  }

  updateOrb(o, dt) {
    const p = o.obj.position;
    o.age += dt;
    o.obj.rotation.y += dt * 1.6;
    if (o.taken) {
      // melayang ke penghitung energi di sudut kiri atas
      const k = min(1, o.age / 0.45);
      v2.set(-0.9, 0.86, 0.95).unproject(this.camera).sub(this.camera.position).normalize().multiplyScalar(this.fitDistance * 0.55).add(this.camera.position);
      p.lerpVectors(o.from, v2, k * k * (3 - 2 * k));
      o.obj.scale.setScalar(1 - k * 0.7);
      if (k >= 1) o.gone = true;
      return;
    }
    if (o.sky) { p.y = max(o.ground, p.y - 2.1 * dt); if (p.y === o.ground) { o.sky = false; o.rest = true; o.age = 0; } } else if (!o.rest) {
      o.vy -= 11 * dt; p.y += o.vy * dt;
      if (p.y <= o.ground && o.vy < 0) { p.y = o.ground; o.rest = true; }
    } else p.y = o.ground + sin(this.time * 2.4 + p.x) * 0.09;
    const left = ORB_LIFETIME - o.age;
    o.obj.scale.setScalar(left < 3 && !o.sky ? 0.72 + 0.28 * abs(sin(left * 5)) : 1);
    if (left <= 0 && !o.sky) o.gone = true;
  }

  // ---------- Tampilan ----------
  // titik di atas kepala hantu dalam piksel layar, untuk label HTML
  screenPoint(g) {
    v1.set(g.obj.position.x, g.obj.position.y + g.def.height * GHOST_SCALE * (g.def.scale || 1) + 0.25, g.obj.position.z).project(this.camera);
    return { x: ((v1.x + 1) / 2) * innerWidth, y: ((1 - v1.y) / 2) * innerHeight };
  }

  updateHighlight() {
    const h = this.hover, on = h && this.state === 'playing' && !this.paused && (!this.deckBelow || (this.selected && h.col === COLS - 1));
    this.highlight.visible = !!on;
    if (!on) return;
    const taken = !!this.grid[h.row][h.col] || (!this.shovel && this.buried(h.row, h.col));
    const color = this.replica ? 0xe04a9a : this.attacking ? 0xb07aff : this.shovel ? (taken ? 0xff8a4a : 0x8a7a6a) : this.selected ? (taken ? 0xd8483a : 0x9fe08a) : 0xbfd0e8;
    this.hlFill.material.color.set(color).multiplyScalar(0.8); this.hlRing.material.color.set(color).multiplyScalar(0.8);
    this.hlFill.material.opacity = this.selected || this.shovel ? 0.24 : 0.07;
    this.hlRing.material.opacity = this.selected || this.shovel ? 0.75 + 0.2 * sin(this.time * 5) : 0.35;
    this.highlight.position.x = colToX(h.col); this.highlight.position.z = rowToZ(h.row);
  }

  frame(now) {
    requestAnimationFrame(this.frame);
    const gap = now - (this.lastFrame || now), dt = min(0.05, max(0, gap / 1000));
    this.watchFps(gap);
    this.lastFrame = now;
    if (!this.paused) {
      this.time += dt;
      if (this.state === 'playing') { this.update(dt); this.hooks.tick(this); } else if (this.state === 'finale') this.offense.updateFinale(dt);
      this.env.update(this.time);
      this.fx.update(dt);
    }
    this.updateHighlight();
    this.controls.update();
    this.updateDrag();
    const fire = this.ghosts.reduce((a, g) => (g.type === 'banaspati' && !g.dying && !g.veiled && (!a || g.x < a.x) ? g : a), null);
    const lamp = this.fx.light;
    if (this.fx.flash) lamp.position.copy(this.fx.flashAt);
    else if (fire) lamp.position.set(fire.x, 1.5, fire.z + 0.4);
    const keeper = this.offense || this.king;
    if (keeper && !this.fx.flash && !fire) keeper.lamp(lamp, this.time);
    else {
      lamp.color.set(0xffa050);
      lamp.distance = this.fx.flash ? 16 : 6;
      lamp.intensity = this.fx.flash || (fire ? 4 + sin(this.time * 19) * 0.6 : 0);
    }
    // Perbarui GPU-Instanced cincin aura tanah untuk semua hantu aktif (1 draw call)
    let ri = 0;
    for (const g of this.ghosts) {
      if (g.dying || g.veiled || ri >= 96) continue;
      const sc = (g.def.scale || 1) * (g.tier > 2 ? 1.45 : g.tier > 1 ? 1.2 : 1.0);
      this.ringDummy.position.set(g.x, 0.045, g.z);
      this.ringDummy.rotation.set(0, this.time * 0.8 + g.id, 0);
      this.ringDummy.scale.set(sc, 1, sc);
      this.ringDummy.updateMatrix();
      this.ghostRings.setMatrixAt(ri, this.ringDummy.matrix);
      this.ghostRings.setColorAt(ri, g.tier > 1 ? this.ringColTier : g.def.immuneToUstad ? this.ringColSEA : this.ringColID);
      ri++;
    }
    this.ghostRings.count = ri;
    if (ri > 0) {
      this.ghostRings.instanceMatrix.needsUpdate = true;
      if (this.ghostRings.instanceColor) this.ghostRings.instanceColor.needsUpdate = true;
    }
    this.hooks.floats(this, this.paused ? 0 : dt);
    // guncangan hanya offset sesaat, dikembalikan setelah render agar kamera tidak bergeser
    const s = this.fx.shake ** 2 * 0.45, t = this.time;
    const ox = sin(t * 71) * s, oy = sin(t * 93 + 1) * s;
    // Hitung vektor kecepatan kamera + guncangan untuk Motion Blur & perbarui waktu Color Grading
    if (this.prevCamPos.lengthSq() > 0) {
      const dx = (this.camera.position.x - this.prevCamPos.x) + (this.controls.target.x - this.prevCamTarget.x) * 0.5;
      const dy = (this.camera.position.y - this.prevCamPos.y) + (this.camera.position.z - this.prevCamPos.z) * 0.35;
      const shakeKick = this.fx.shake * 0.018;
      const tx = Math.max(-0.024, Math.min(0.024, dx * 0.012 + sin(t * 71) * shakeKick));
      const ty = Math.max(-0.024, Math.min(0.024, dy * 0.012 + sin(t * 93) * shakeKick));
      this.blurVel.x += (tx - this.blurVel.x) * 0.35;
      this.blurVel.y += (ty - this.blurVel.y) * 0.35;
      this.motionBlurPass.uniforms.uVelocity.value.copy(this.blurVel);
    }
    this.prevCamPos.copy(this.camera.position);
    this.prevCamTarget.copy(this.controls.target);
    this.colorGradePass.uniforms.uTime.value = t;
    this.camera.position.x += ox; this.camera.position.y += oy;
    this.odd = !this.odd;
    this.renderer.shadowMap.needsUpdate = this.odd;
    this.composer.render(dt);
    this.camera.position.x -= ox; this.camera.position.y -= oy;
  }
}

// Gambar kartu dirender dari model 3D yang sama lewat renderer sementara.
export function renderThumbnails(size = 160) {
  const jobs = [...UNIT_ORDER.map((t) => [t, createUnit, 1.1]), ...Object.keys(GHOSTS).map((t) => [t, createGhost, -1.3])];
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(size, size, false);
  r.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 20), out = {};
  const key = new THREE.DirectionalLight(0xffe2b8, 3.4);
  key.position.set(3, 4, 4);
  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x4a3a2a, 2.2), key);
  for (const [t, create, side] of jobs) {
    const m = create(t);
    scene.add(m);
    const b = new THREE.Box3().setFromObject(m), c = b.getCenter(new THREE.Vector3()), rad = b.getSize(new THREE.Vector3()).length() / 2;
    cam.position.set(c.x + rad * side, c.y + rad * 1.0, c.z + rad * 3.1); cam.lookAt(c);
    r.render(scene, cam);
    out[t] = r.domElement.toDataURL('image/png');
    scene.remove(m); m.userData.dispose();
  }
  r.dispose(); r.forceContextLoss();
  return out;
}
