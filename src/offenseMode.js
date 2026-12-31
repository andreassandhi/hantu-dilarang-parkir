// Mode Penyerang. Pemain mengirim hantu; kelas ini mengatur pertahanan otomatis,
// Energi Mistis, Segel Raja Hantu, dan adegan kemenangan. game.js tetap memegang
// pergerakan, tembakan, dan render yang dipakai bersama kedua mode.
import * as THREE from 'three';
import { createGhostKingSealModel, createTargetRing, createIncense } from './models.js';
import { ROWS, COLS, UNITS, GHOSTS, SUMMONS, SUMMON_ORDER, OFFENSE, STAGES, INCENSE_OUT, SPAWN_X, FIRE_X, colToX, rowToZ } from './config.js';

const { sin, cos, min, max, random, PI } = Math;
const LETTERS = { M: 'melati', B: 'bambu', K: 'kendi', W: 'bawang', P: 'petasan' };
const CHEAPEST = min(...SUMMON_ORDER.map((t) => SUMMONS[t].cost));
const NIGHT = { sky: 0x120b24, hemi: 0x8a80d8, hemiPower: 1.55, moon: 0xa9a4ff, moonPower: 1.8 };
const VIOLET = 0xa65cff, SEAL_LIGHT = 0x7dffb0;
const BREAK_AT = 1.2, FINALE = 4.8;
const v = new THREE.Vector3();

export class OffenseMode {
  constructor(game, index, stage = STAGES[index]) {
    this.game = game; this.index = index; this.stage = stage; this.speed = stage.speed || OFFENSE.speed;
    game.offense = this; // dipakai game selama pertahanan disusun di bawah ini
    this.fog = this.stage.fog; this.sent = 0; this.idle = 0; this.mist = 0;
    this.savings = 0; this.fallen = [];
    game.energy = this.stage.energy;
    game.cooldowns = Object.fromEntries(SUMMON_ORDER.map((t) => [t, 0]));
    this.darken();
    this.buildDefence();

    const { x, y, z } = OFFENSE.seal, obj = createGhostKingSealModel();
    obj.position.set(x, y, z);
    game.dynamic.add(obj);
    // bentuknya mirip unit supaya serangan hantu memakai jalur kerusakan yang sama
    this.seal = { isSeal: true, obj, x, z, hp: this.stage.seal, max: this.stage.seal, flash: 0, shake: 0, dead: false, def: { height: 2.6 } };

    if (stage.incense) {
      const pot = createIncense();
      pot.position.set(7.6, -0.02, 6.7);
      game.dynamic.add(pot);
      this.incense = { obj: pot, gain: stage.incense.first, timer: stage.incense.every, smoke: 0, pulse: 0 };
    }

    this.gates = Array.from({ length: ROWS }, (_, r) => {
      const ring = createTargetRing();
      ring.position.set(colToX(COLS - 1), 0.07, rowToZ(r));
      ring.material.emissive.set(VIOLET);
      game.dynamic.add(ring);
      return ring;
    });
  }

  get role() { return 'solo'; }
  get monk() { return false; } // apakah pemain ini yang menarik garis Biksu
  intro() { return [`Stage ${this.index + 1}: ${this.stage.name}`, this.index ? this.stage.hint : 'Pilih kartu hantu, lalu klik lingkaran ungu di sisi kanan']; }

  // ---------- Suasana ----------
  darken() {
    const { scene, hemi, moonLight } = this.game;
    this.day = { sky: scene.background.getHex(), hemi: hemi.color.getHex(), hemiPower: hemi.intensity, moon: moonLight.color.getHex(), moonPower: moonLight.intensity };
    this.paint(NIGHT);
  }
  paint(p) {
    const { scene, hemi, moonLight } = this.game;
    scene.background.set(p.sky); scene.fog.color.set(p.sky);
    hemi.color.set(p.hemi); hemi.intensity = p.hemiPower;
    moonLight.color.set(p.moon); moonLight.intensity = p.moonPower;
  }
  // Lampu bersama menyala hijau di segel selama tidak dipakai ledakan atau Banaspati.
  lamp(light, time) {
    light.position.set(this.seal.x + 1, 2, this.seal.z + 0.8);
    light.color.set(this.finale > BREAK_AT ? VIOLET : SEAL_LIGHT);
    light.distance = 7;
    light.intensity = this.finale > BREAK_AT ? 26 : 5 + sin(time * 2.2) + this.seal.flash * 6;
  }

  // ---------- Pertahanan otomatis ----------
  buildDefence() {
    const { game, stage } = this;
    stage.map.forEach((line, row) => [...line].forEach((c, col) => { if (LETTERS[c]) this.place(LETTERS[c], col, row); }));
    game.spawnUstad(stage.ustad);
    if (stage.biksu) game.spawnBiksu(stage.biksu);
  }

  place(type, col, row) {
    const u = this.game.addUnit(type, col, row);
    u.timer = type === 'melati' ? u.def.interval * (0.4 + random() * 0.6) : random() * u.def.interval || 0;
    if (type === 'petasan') { u.mine = true; u.obj.position.y = -0.5; u.obj.userData.parts.spark.visible = false; }
    return u;
  }

  fireDelay(u) { return u.def.interval * this.stage.fire; }

  // Ranjau menyala begitu ada hantu di dekatnya. Mengembalikan sumbu 0..1.
  mineFuse(u, dt) {
    if (!u.armed) {
      u.armed = this.game.ghosts.some((g) => !g.dying && !g.breach && g.row === u.row && Math.abs(g.x - u.x) < 1.15);
      if (u.armed) { u.burn = 0; u.obj.userData.parts.spark.visible = true; this.game.audio.fuse(); }
      return 0;
    }
    u.burn += dt;
    u.obj.position.y = min(0.02, u.obj.position.y + dt * 3);
    return min(1, u.burn / 0.55);
  }

  // Panen melati lawan menjadi tabungan untuk menanam ulang unit yang hancur.
  harvest() { this.savings += this.stage.rebuild; }
  replant() {
    const slot = this.fallen[0];
    if (!slot || this.savings < UNITS[slot.type].cost) return;
    const x = colToX(slot.col);
    if (this.game.ghosts.some((g) => !g.dying && g.row === slot.row && g.x > x - 3 && g.x < x + 5)) return this.fallen.push(this.fallen.shift());
    this.fallen.shift();
    this.savings -= UNITS[slot.type].cost;
    const u = this.place(slot.type, slot.col, slot.row);
    this.game.fx.dust(v.set(u.x, 0.15, u.z), 9);
    this.game.audio.plant();
  }

  unitLost(u) {
    const bonus = OFFENSE.loot[u.type];
    this.game.energy += bonus;
    if (this.stage.rebuild && u.type !== 'melati' && u.type !== 'petasan') this.fallen.push({ type: u.type, col: u.col, row: u.row });
    this.showLoot(u, `+${bonus}`);
  }
  showLoot(u, text) {
    const { game } = this;
    game.fx.summon(v.set(u.x, 0.6, u.z));
    game.hooks.shrug({ obj: { position: new THREE.Vector3(u.x, 0, u.z) }, def: { height: 1 } }, text);
    game.hooks.hud(game, true);
  }

  aimBiksu() {
    const { biksu, ghosts } = this.game;
    if (!biksu || biksu.age < 2 || biksu.target) return;
    let best = null;
    for (const g of ghosts) if (!g.dying && g.def.origin === 'SEA' && g.x < FIRE_X && (!best || g.x < best.x)) best = g;
    if (best) this.game.lockTarget(best);
  }

  // ---------- Kiriman pemain ----------
  why(type) {
    if (this.game.energy < SUMMONS[type].cost) return 'Energi Mistis belum cukup';
    return this.game.cooldowns[type] > 0 ? 'Hantu masih bersiap' : '';
  }

  send({ col, row }) {
    const { game } = this, type = game.selected;
    if (!type) return;
    const problem = col !== COLS - 1 ? 'Klik petak paling kanan' : this.why(type);
    if (problem) { game.audio.deny(); return game.hooks.deny(type, problem); }
    this.dispatch(type, row);
    // kartu tetap terpilih agar mudah mengirim beruntun
    if (game.energy < SUMMONS[type].cost) game.clearSelection();
    game.hooks.hud(game);
  }
  dispatch(type, row) {
    const { game } = this;
    game.energy -= SUMMONS[type].cost;
    game.cooldowns[type] = SUMMONS[type].cooldown;
    this.sent++;
    this.arrive(game.spawnGhost(type, row));
  }
  arrive(g) {
    this.game.fx.summon(v.set(g.x, 0.6, g.z), 26);
    this.game.audio.summon();
    return g;
  }

  // ---------- Hantu yang sudah menembus halaman ----------
  breach(g) {
    g.breach = true;
    // tempat berdiri di sisi depan segel, disebar agar tidak bertumpuk
    const a = (random() - 0.5) * 2.2, r = 1.5 + random() * 0.35;
    g.post = { x: this.seal.x + cos(a) * r, z: this.seal.z + sin(a) * r };
    this.game.hooks.shrug(g, 'Tembus!');
  }
  target(g) { return !this.seal.dead && Math.hypot(g.post.x - g.x, g.post.z - g.z) < 0.3 ? this.seal : null; }
  walk(g, step) {
    const dx = g.post.x - g.x, dz = g.post.z - g.z, d = Math.hypot(dx, dz) || 1, k = min(1, step / d);
    g.x += dx * k; g.z += dz * k;
    this.face(g, dx, dz);
  }
  face(g, dx, dz) {
    const want = Math.atan2(dz, -dx), diff = Math.atan2(sin(want - g.obj.rotation.y), cos(want - g.obj.rotation.y));
    g.obj.rotation.y += diff * 0.12;
    g.obj.position.z = g.z;
  }

  hurtSeal(amount, loud = true) {
    const s = this.seal, { game } = this;
    if (s.dead) return;
    const before = s.hp / s.max;
    s.hp = max(0, s.hp - amount);
    const now = s.hp / s.max;
    s.shake = 1;
    if (loud) { s.flash = max(s.flash, 0.7); game.audio.crack(); }
    for (const mark of [0.66, 0.33]) if (before > mark && now <= mark) { s.flash = 1.6; game.fx.sealChip(v.set(s.x, 1.6, s.z)); game.fx.shake = 0.35; }
    if (s.hp <= 0) this.free();
  }

  // ---------- Simulasi ----------
  update(dt) {
    const { game } = this, gain = min(this.fog, OFFENSE.regen * dt);
    this.fog -= gain; game.energy += gain;
    if (this.incense) this.burn(dt);
    this.aimBiksu();
    this.replant();
    this.animate(dt);
    // kalah bila tidak sanggup memanggil siapa pun dan arena sudah kosong
    this.idle = game.energy < CHEAPEST && !this.incense?.gain && !game.ghosts.length && !this.seal.dead ? this.idle + dt : 0;
    if (this.idle > 1.5) game.finish(false);
  }

  // Kemenyan: tiap kepulan memberi energi yang lebih kecil dari sebelumnya sampai habis.
  burn(dt) {
    const { game, incense: k, stage: { incense: rule } } = this, left = k.gain / rule.first, { x, z } = k.obj.position;
    k.pulse = max(0, k.pulse - dt * 1.5);
    k.obj.userData.parts.coals.material.emissiveIntensity = k.gain ? 0.6 + left * 2.4 + k.pulse * 3 + sin(game.time * 7) * 0.2 : 0.05;
    if (!k.gain) return;
    k.smoke -= dt;
    if (k.smoke <= 0) { k.smoke = 0.1; game.fx.incense(v.set(x, 0.85, z), left); }
    k.timer -= dt;
    if (k.timer > 0) return;
    k.timer = rule.every; k.pulse = 1;
    const gain = Math.round(k.gain);
    game.energy += gain;
    game.fx.summon(v.set(x, 0.9, z), 10);
    game.hooks.shrug({ obj: { position: new THREE.Vector3(x, 0, z) }, def: { height: 1 } }, `+${gain}`);
    game.hooks.hud(game, true);
    k.gain *= rule.fade;
    if (k.gain < INCENSE_OUT) { k.gain = 0; game.hooks.notice('Kemenyan habis', 'Tinggal kabut malam dan tanaman lawan sebagai sumber tenaga'); }
  }

  animate(dt) {
    const { game, seal: s } = this, { parts } = s.obj.userData, t = game.time;
    s.flash = max(0, s.flash - dt * 3); s.shake = max(0, s.shake - dt * 4);
    const hurt = 1 - s.hp / s.max, j = s.shake * 0.05;
    parts.cage.position.x = sin(t * 61) * j; parts.cage.position.z = sin(t * 47 + 1) * j;
    parts.king.position.x = sin(t * 53 + 2) * j * 0.7;
    parts.king.position.y = 0.62 + sin(t * 1.4) * 0.05;
    parts.king.rotation.y = 0.75 + sin(t * 0.6) * 0.25;
    parts.runeA.rotation.y += dt * (0.7 + hurt * 2); parts.runeB.rotation.y -= dt * (0.5 + hurt * 2);
    parts.glass.material.emissiveIntensity = 0.32 + sin(t * 2.2) * 0.06 + s.flash * 0.8;
    parts.rune.material.emissiveIntensity = 2.6 + sin(t * 3) * 0.4 + s.flash * 3;
    parts.eyes.material.emissiveIntensity = 6 + hurt * 5 + sin(t * 5) * 1.2;
    parts.crackA.visible = hurt >= 0.34; parts.crackB.visible = hurt >= 0.67;

    const armed = game.state === 'playing' && !!game.selected;
    this.gates.forEach((r, i) => {
      const hot = armed && game.hover?.row === i && game.hover.col === COLS - 1;
      r.rotation.y = t * (hot ? 2.4 : 0.8) + i;
      r.scale.setScalar((hot ? 1.05 : 0.8) + sin(t * 4 + i) * 0.04);
      r.material.emissiveIntensity = armed ? (hot ? 5 : 2.4) : 0.5;
    });
    this.mist -= dt;
    if (this.mist <= 0) { this.mist = 0.45; game.fx.nightMist(v.set((random() - 0.5) * 26, 0.4, (random() - 0.5) * 16)); }
  }

  // ---------- Kemenangan ----------
  free() {
    const { game } = this;
    this.seal.dead = true;
    this.finale = 0.001;
    game.state = 'finale';
    game.clearSelection();
    game.hooks.tick(game); // HUD menampilkan segel 0
    game.controls.enabled = false;
    this.from = { pos: game.camera.position.clone(), look: game.controls.target.clone() };
    this.gates.forEach((r) => { r.visible = false; });
    game.audio.crack(true);
  }

  updateFinale(dt) {
    const { game, seal: s, from } = this, before = this.finale, { parts } = s.obj.userData;
    const t = this.finale += dt;
    s.shake = t < BREAK_AT ? 1 + t * 1.5 : 0; s.flash = t < BREAK_AT ? t : 0;
    this.animate(dt);
    // zoom halus ke teras tanpa mengubah sudut pandang pemain
    const k = min(1, t / 1.9), e = k * k * (3 - 2 * k);
    game.controls.target.lerpVectors(from.look, v.set(s.x + 2.4, 1.6, s.z - 0.6), e);
    v.copy(from.pos).sub(from.look).multiplyScalar(1 - 0.36 * e);
    game.camera.position.copy(game.controls.target).add(v);

    if (before < BREAK_AT && t >= BREAK_AT) {
      parts.cage.visible = false;
      game.fx.sealBreak(v.set(s.x, 1.7, s.z));
      game.audio.freedom();
    }
    if (t >= BREAK_AT) {
      const r = min(1, (t - BREAK_AT) / 2.6), up = 1 - (1 - r) ** 2;
      parts.king.position.y = 0.62 + up * 2.6 + sin(game.time * 2) * 0.08;
      parts.king.position.x = up * 2.2; // maju ke halaman agar tidak tertutup atap
      parts.king.scale.setScalar(1 + up * 0.75);
      parts.king.rotation.y = 0.75 + sin(game.time * 0.8) * 0.2;
      parts.armL.rotation.z = -0.25 - up * 1.9; parts.armR.rotation.z = 0.25 + up * 1.9;
      parts.eyes.material.emissiveIntensity = 14;
      game.fx.shake = max(game.fx.shake, 0.4 * (1 - r));
      game.fx.kingAura(v.set(s.x + up * 2.2, parts.king.position.y + 0.3, s.z));
    }
    if (t >= FINALE) this.concluded();
  }
  concluded() { this.game.finish(true); }

  dispose() {
    this.paint({ sky: this.day.sky, hemi: this.day.hemi, hemiPower: this.day.hemiPower, moon: this.day.moon, moonPower: this.day.moonPower });
    this.game.dynamic.remove(this.seal.obj, ...this.gates);
    this.seal.obj.userData.dispose();
    if (this.incense) { this.game.dynamic.remove(this.incense.obj); this.incense.obj.userData.dispose(); }
    this.gates.forEach((r) => r.material.dispose());
    this.game.controls.enabled = true;
  }
}
