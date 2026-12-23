// Mode 1v1. DuelHost berjalan di layar Penjaga dan memegang seluruh aturan.
// DuelGuest berjalan di layar Panglima: hanya mencerminkan keadaan dari host
// dan mengirim perintah. `link` disediakan lobby: { send(msg), askPause(p), ended() }.
import * as THREE from 'three';
import { OffenseMode, CHEAPEST } from './offenseMode.js';
import { ROWS, COLS, TILE, UNITS, UNIT_ORDER, GHOSTS, SUMMONS, SUMMON_ORDER, OFFENSE, DUEL, USTAD, colToX, rowToZ } from './config.js';

const { min, max, sin, round } = Math;
const DELAY = 0.16; // detik; layar Panglima tertinggal sedikit agar selalu ada dua titik untuk diinterpolasi
const r2 = (n) => round(n * 100) / 100;
const v = new THREE.Vector3();
const HOT = new THREE.Color(0xe0307a), COOL = new THREE.Color(0x8a4aff);

class Duel extends OffenseMode {
  constructor(game, link) {
    super(game, -1, DUEL);
    this.link = link; this.left = DUEL.time; this.prep = DUEL.prep; this.reason = '';
  }
  // Susunan awal kosong: Penjaga menanam sendiri, Ustad sudah berjaga.
  buildDefence() { this.game.spawnUstad(this.stage.ustad); }
  replant() {}
  harvest() {}
  conclude(won, reason) { this.reason = reason; this.game.finish(won); this.link.ended(); }
}

export class DuelHost extends Duel {
  constructor(game, link) {
    super(game, link);
    this.mystic = this.stage.energy; this.cool = Object.fromEntries(SUMMON_ORDER.map((t) => [t, 0]));
    game.energy = DUEL.guard;
    game.cooldowns = Object.fromEntries(UNIT_ORDER.map((t) => [t, 0]));
    this.gates.forEach((g) => { g.visible = false; });
    this.events = []; this.clock = 0; this.wait = 0;
  }
  get role() { return 'host'; }
  intro() { return ['Kamu Penjaga', `Lindungi Segel Raja Hantu selama ${DUEL.time / 60} menit`]; }
  record(event) { this.events?.push(event); }

  // Perintah dari lawan selalu diperiksa ulang di sini.
  command(type, row) {
    const { game } = this;
    if (game.state !== 'playing' || game.paused || this.prep > 0) return;
    if (!Object.hasOwn(SUMMONS, type) || !Number.isInteger(row) || row < 0 || row >= ROWS) return;
    if (this.mystic < SUMMONS[type].cost || this.cool[type] > 0) return;
    this.mystic -= SUMMONS[type].cost; this.cool[type] = SUMMONS[type].cooldown;
    this.sent++;
    this.arrive(game.spawnGhost(type, row));
  }

  // Petasan yang meledak sendiri bukan jarahan.
  unitLost(u, exploded) {
    if (exploded) return;
    this.mystic += OFFENSE.loot[u.type];
    this.showLoot(u, 'Dijarah!');
  }

  update(dt) {
    const { game } = this;
    this.clock += dt;
    for (const t in this.cool) this.cool[t] = max(0, this.cool[t] - dt);
    if (this.prep > 0) this.prep = max(0, this.prep - dt);
    else {
      this.left = max(0, this.left - dt);
      const gain = min(this.fog, this.stage.regen * dt);
      this.fog -= gain; this.mystic += gain;
      if (!game.biksu && DUEL.time - this.left >= DUEL.biksuAt) game.spawnBiksu(DUEL.biksu, false);
    }
    this.animate(dt);
    this.idle = this.mystic < CHEAPEST && this.fog <= 0 && !game.ghosts.length ? this.idle + dt : 0;
    this.wait -= dt;
    if (this.wait <= 0) this.sync();
    if (this.left <= 0) this.over('time');
    else if (this.idle > 1.5) this.over('dry');
  }
  over(reason) {
    this.sync();
    this.link.send({ t: 'end', reason });
    this.conclude(true, reason);
  }

  // Potret keadaan lengkap, jadi lawan yang baru tersambung lagi langsung cocok.
  sync() {
    const { game } = this, { ustad, biksu } = game;
    this.wait = DUEL.snap;
    this.link.send({
      t: 'state', c: r2(this.clock), left: r2(this.left), prep: r2(this.prep), me: r2(this.mystic), fog: r2(this.fog),
      cool: SUMMON_ORDER.map((t) => r2(this.cool[t])), seal: r2(this.seal.hp), sent: this.sent,
      units: game.units.filter((u) => !u.dead).map((u) => [u.id, UNIT_ORDER.indexOf(u.type), u.col, u.row, Math.ceil(u.hp)]),
      ghosts: game.ghosts.filter((g) => !g.dying).map((g) => [g.id, SUMMON_ORDER.indexOf(g.type), g.row, r2(g.x), r2(g.z), g.slow > 0 ? 1 : 0, g.breach && g.biting ? 1 : 0]),
      ustad: ustad.level, biksu: biksu ? (biksu.target && !biksu.target.dying ? biksu.target.id : -1) : 0,
      ev: this.events,
    });
    this.events = [];
  }

  free() { super.free(); this.sync(); }
  concluded() { this.conclude(false, 'seal'); }
}

export class DuelGuest extends Duel {
  constructor(game, link) {
    super(game, link);
    game.energy = this.stage.energy;
    this.local = 0; this.offset = null; this.started = false;
    const geo = this.laneGeo = new THREE.PlaneGeometry(TILE * 0.9, TILE * 0.9);
    // petak kanan menyala ungu-merah pada jalur yang siap dikirimi hantu
    this.lanes = this.gates.map((_, r) => {
      const strip = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
        m.rotation.x = -Math.PI / 2; m.position.set(colToX(COLS - 1 - i), 0.045, rowToZ(r));
        strip.add(m);
      }
      game.dynamic.add(strip);
      return strip;
    });
  }
  get role() { return 'guest'; }
  intro() { return ['Kamu Panglima Hantu', `Pecahkan Segel Raja Hantu dalam ${DUEL.time / 60} menit`]; }

  why(type) { return this.prep > 0 ? 'Penjaga masih bersiap' : super.why(type); }
  dispatch(type, row) {
    const { game } = this;
    this.link.send({ t: 'summon', type, row });
    // langsung dikurangi di layar; angka pasti datang di potret berikutnya
    game.energy -= SUMMONS[type].cost; game.cooldowns[type] = SUMMONS[type].cooldown;
    game.fx.summon(v.set(colToX(COLS - 1) + 2, 0.5, rowToZ(row)), 14);
    game.audio.click();
  }
  hurtSeal() {} // hanya host yang mengurangi segel, lihat apply()
  unitLost(u, exploded) { if (!exploded) this.showLoot(u, `+${OFFENSE.loot[u.type]}`); }
  target(g) { return g.hitting ? this.seal : null; }
  walk(g) { this.face(g, this.seal.x - g.x, this.seal.z - g.z); }

  update(dt) {
    const { game } = this;
    this.local += dt;
    if (this.offset !== null) {
      const at = this.local + this.offset - DELAY;
      for (const g of game.ghosts) if (g.path && !g.dying) this.glide(g, at);
    }
    this.animate(dt);
    const armed = !!game.selected && !this.why(game.selected);
    this.lanes.forEach((strip, r) => strip.children.forEach((m, i) => {
      const hot = game.hover?.row === r && game.hover.col === COLS - 1;
      m.material.color.lerpColors(COOL, HOT, hot ? 1 : 0.5 + 0.5 * sin(game.time * 3 - i * 0.8));
      m.material.opacity = armed ? (hot ? 0.5 : 0.24) * (1 - i * 0.22) : 0;
    }));
  }

  // Posisi di antara dua potret yang mengapit waktu tampil.
  glide(g, at) {
    const p = g.path;
    while (p.length > 2 && p[1].c <= at) p.shift();
    const [a, b = a] = p, k = b.c > a.c ? min(1, max(0, (at - a.c) / (b.c - a.c))) : 1;
    g.x = a.x + (b.x - a.x) * k; g.z = a.z + (b.z - a.z) * k;
  }

  apply(s) {
    const { game } = this;
    if (game.state !== 'playing') return;
    const drift = s.c - this.local;
    this.offset = this.offset === null || Math.abs(drift - this.offset) > 0.6 ? drift : this.offset + (drift - this.offset) * 0.08;
    this.left = s.left; this.prep = s.prep; this.fog = s.fog; this.sent = s.sent;
    game.energy = s.me;
    SUMMON_ORDER.forEach((t, i) => { game.cooldowns[t] = s.cool[i]; });

    const units = new Map(game.units.map((u) => [u.id, u])), ghosts = new Map(game.ghosts.map((g) => [g.id, g]));
    const alive = new Set();
    for (const [id, type, col, row, hp] of s.units) {
      alive.add(id);
      let u = units.get(id);
      if (!u) {
        const old = game.grid[row][col];
        if (old) game.removeUnit(old);
        u = game.addUnit(UNIT_ORDER[type], col, row);
        u.id = id; units.set(id, u);
        if (this.started) { game.fx.dust(v.set(u.x, 0.15, u.z), 9); game.audio.plant(); if (u.type === 'petasan') game.audio.fuse(); }
      }
      u.hp = hp;
    }
    for (const [id, type, row, x, z, slow, hitting] of s.ghosts) {
      alive.add(id);
      let g = ghosts.get(id);
      if (!g) {
        g = game.spawnGhost(SUMMON_ORDER[type], row);
        g.id = id; g.x = x; g.z = z; g.path = []; ghosts.set(id, g);
        g.obj.position.set(x, 0, z);
        if (this.started) this.arrive(g);
      }
      g.path.push({ c: s.c, x, z });
      g.slow = slow ? 0.4 : 0; g.hitting = !!hitting;
    }
    this.replay(s.ev, units, ghosts);
    for (const u of units.values()) if (!alive.has(u.id) && !u.dead) { game.removeUnit(u); game.fx.dust(v.set(u.x, 0.2, u.z), 12); }
    for (const g of ghosts.values()) if (!alive.has(g.id) && !g.dying) g.gone = true;

    this.guards(s, ghosts);
    const lost = this.seal.hp - s.seal;
    if (lost > 0) super.hurtSeal(lost, lost > 1.5);
    this.started = true;
  }

  // Kejadian sesaat: tembakan, doa, ledakan, dan kematian.
  replay(events, units, ghosts) {
    const { game } = this;
    for (const [kind, id, how] of events) {
      const u = units.get(id), g = ghosts.get(id);
      if (kind === 'shoot' && u && !u.dead) { u.recoil = 1; game.shoot(u); }
      else if (kind === 'lost' && u && !u.dead) game.loseUnit(u);
      else if (kind === 'boom' && u && !u.dead) game.explode(u);
      else if (kind === 'pray' && g && !g.dying) game.pray(game.ustad, USTAD.levels[game.ustad.level - 1], g);
      else if (kind === 'chant' && g && !g.dying && game.biksu) { game.biksu.target = g; game.chant(game.biksu); }
      else if (kind === 'fell' && g && !g.dying) { g.prayed = how === 1; g.sealed = how === 2; game.fell(g); }
    }
  }

  guards({ ustad: level, biksu: aim }, ghosts) {
    const { game } = this, u = game.ustad;
    if (level !== u.level && USTAD.levels[level - 1]) {
      u.level = level;
      if (this.started) { u.surge = 1; game.fx.halo(u.obj.position, USTAD.levels[level - 1].aura); game.hooks.notice(`Ustad naik ke Level ${level}`, 'Hantu lokal makin rawan. Selingi dengan hantu SEA.'); }
      game.hooks.ustad(u);
    }
    if (aim && !game.biksu) {
      game.spawnBiksu(DUEL.biksu, true);
      game.hooks.guards(game);
      if (this.started) game.hooks.notice('Biksu tiba!', 'Penjaga kini bisa memburu hantu Asia Tenggara');
    }
    if (!game.biksu) return;
    const target = aim > 0 ? ghosts.get(aim) : null;
    if (target && target !== game.biksu.target) game.lockTarget(target);
    game.biksu.target = target && !target.dying ? target : null;
  }

  ended(reason) { if (this.game.state === 'playing') this.conclude(false, reason); }
  concluded() { this.conclude(true, 'seal'); }

  dispose() {
    super.dispose();
    this.lanes.forEach((strip) => { this.game.dynamic.remove(strip); strip.children.forEach((m) => m.material.dispose()); });
    this.laneGeo.dispose();
  }
}
