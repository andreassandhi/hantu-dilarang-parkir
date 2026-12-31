// Mode online 1v1, co-op 2v1, dan 1v1v1. DuelHost berjalan di layar Penjaga dan memegang
// seluruh aturan. DuelGuest berjalan di layar tamu (Panglima atau Biksu): hanya mencerminkan
// keadaan dari host dan mengirim perintah.
// `link` disediakan lobby: { send(msg), askPause(p), ended(), present(role) }.
import * as THREE from 'three';
import { OffenseMode } from './offenseMode.js';
import { ROWS, COLS, TILE, UNITS, UNIT_ORDER, GHOSTS, SUMMONS, SUMMON_ORDER, OFFENSE, DUEL, USTAD, MODES, DECKS, ROLES, AURA, FURY, colToX, rowToZ } from './config.js';

const { min, max, sin, round, abs } = Math;
const cheapest = (deck) => min(...deck.map((t) => SUMMONS[t].cost));
const DELAY = 0.16; // detik; layar Panglima tertinggal sedikit agar selalu ada dua titik untuk diinterpolasi
const r2 = (n) => round(n * 100) / 100;
const v = new THREE.Vector3();
const HOT = new THREE.Color(0xe0307a), COOL = new THREE.Color(0x8a4aff);

class Duel extends OffenseMode {
  constructor(game, link, mode, part) {
    super(game, -1, { ...DUEL, ...MODES[mode].rules });
    this.link = link; this.mode = mode; this.part = part;
    this.commanders = MODES[mode].seats.filter((r) => DECKS[r]);
    this.left = this.stage.time; this.prep = this.stage.prep; this.reason = '';
    this.aura = 0; // sisa jeda Aura Penenang
    this.damage = { ghost_id: 0, ghost_sea: 0 }; this.lastHit = ''; // hanya dipakai 1v1v1
    this.solo = MODES[mode].solo || ''; // pihak yang sendirian
    this.fury = 0; this.rage = 0; this.spark = 0; // isi kemampuan pamungkas dan sisa detik Amukan
  }
  // Panglima yang memenangkan 1v1v1: kerusakan terbanyak, seri jatuh ke serangan terakhir.
  get leader() {
    const { ghost_id: a, ghost_sea: b } = this.damage;
    return this.mode !== 'race' || round(a) === round(b) ? this.lastHit : a > b ? 'ghost_id' : 'ghost_sea';
  }
  whyFury() { return this.prep > 0 ? 'Pertandingan belum mulai' : this.fury < 100 ? `${FURY[this.solo].name} belum penuh` : !this.game.ghosts.some((g) => !g.dying) ? 'Belum ada hantu di halaman' : ''; }
  // Tampilan kemampuan pamungkas, sama di semua layar.
  unleash() {
    const { game } = this, mine = this.part === this.solo;
    if (this.solo === 'host') {
      for (let r = 0; r < ROWS; r++) for (let x = colToX(0); x <= colToX(COLS - 1) + 2; x += 1.4) game.fx.calm(v.set(x, 0.3, rowToZ(r)));
      game.audio.bedug();
      game.hooks.notice('Bedug Subuh!', mine ? 'Semua hantu terpukul mundur' : 'Semua hantu di halaman terpukul mundur');
    } else {
      game.audio.freedom();
      game.hooks.notice('Amukan Raja Hantu!', mine ? 'Pasukanmu lebih ganas dan kebal perlambatan' : `Hantu lebih ganas dan kebal perlambatan selama ${FURY.ghost_all.time} detik`, true);
    }
    game.fx.shake = max(game.fx.shake, 0.5);
  }
  animate(dt) {
    super.animate(dt);
    this.rage = max(0, this.rage - dt); this.spark -= dt;
    if (this.rage > 0 && this.spark <= 0) { this.spark = 0.07; for (const g of this.game.ghosts) if (!g.dying) this.game.fx.ember(v.set(g.x, 1, g.z)); }
  }
  // Pemain 2 sedang memegang Biksu.
  get partner() { return MODES[this.mode].seats.includes('biksu') && this.link.present('biksu'); }
  owner(g) { return this.mode === 'race' ? (g.def.origin === 'ID' ? 'ghost_id' : 'ghost_sea') : 'ghost_all'; }
  // Cahaya menyapu jalur target dan jalur sebelahnya.
  calm(z) {
    const { game } = this;
    for (let x = colToX(0); x <= colToX(COLS - 1) + 2; x += 1) for (const d of [-TILE, 0, TILE]) if (abs(z + d) <= TILE * 2.6) game.fx.calm(v.set(x, 0.3, z + d));
    if (game.biksu) { game.biksu.surge = 1; game.biksu.cast = 1; game.fx.halo(game.biksu.obj.position, 1.2); }
    game.audio.gong();
  }
  // Susunan awal kosong: Penjaga menanam sendiri, Ustad sudah berjaga.
  buildDefence() { this.game.spawnUstad(this.stage.ustad); }
  replant() {}
  harvest() {}
  conclude(won, reason) { this.reason = reason; this.game.finish(won); this.link.ended(); }
}

export class DuelHost extends Duel {
  constructor(game, link, mode = 'duel') {
    super(game, link, mode, 'host');
    const { energy, fog } = this.stage;
    // tiap Panglima punya Energi Mistis, kabut, dan jeda kartu sendiri
    this.purses = Object.fromEntries(this.commanders.map((r) => [r, { mystic: energy, fog, deck: DECKS[r], cool: Object.fromEntries(DECKS[r].map((t) => [t, 0])) }]));
    game.energy = this.stage.guard;
    game.cooldowns = Object.fromEntries(UNIT_ORDER.map((t) => [t, 0]));
    this.gates.forEach((g) => { g.visible = false; });
    this.events = []; this.clock = 0; this.wait = 0;
    if (!this.stage.biksuAt) game.spawnBiksu(this.stage.biksu, true);
  }
  get role() { return 'host'; }
  // Penjaga menarik garis Biksu sendiri kecuali Pemain 2 memegangnya.
  get monk() { return !this.partner; }
  intro() { return ['Kamu Penjaga', `Lindungi Segel Raja Hantu selama ${this.stage.time / 60} menit`]; }
  record(event) {
    this.events?.push(event);
    if (event[0] !== 'fell' || this.solo !== 'ghost_all') return;
    const g = this.game.ghosts.find((x) => x.id === event[1]);
    if (g) this.charge(SUMMONS[g.type].cost * g.souls * FURY.ghost_all.fallen);
  }
  charge(n) { if (this.rage <= 0) this.fury = min(100, this.fury + n); }
  cast() {
    const { game } = this;
    if (this.solo !== 'host' || game.state !== 'playing' || game.paused) return;
    const why = this.whyFury();
    if (why) { game.audio.deny(); return game.hooks.deny('', why); }
    this.castFury();
  }
  castFury() {
    if (this.whyFury()) return;
    this.fury = 0;
    this.record(['fury', 0, 0]);
    this.unleash();
    if (this.solo !== 'host') { this.rage = FURY.ghost_all.time; return; }
    const { push, damage, slow } = FURY.host;
    for (const g of [...this.game.ghosts]) {
      if (g.dying) continue;
      if (!g.breach) g.push = (g.push || 0) + push;
      this.game.hurtGhost(g, damage, slow);
    }
  }

  // Perintah tamu selalu diperiksa ulang di sini, termasuk hak perannya.
  command(m, role) {
    const { game } = this;
    if (game.state !== 'playing' || game.paused || this.prep > 0) return;
    if (m.t === 'SUMMON_GHOST') this.summon(m.type, m.row, this.purses[role]);
    else if (m.t === 'CAST_FURY') { if (role === this.solo) this.castFury(); }
    else if (role !== 'biksu' || !game.biksu) return;
    else if (m.t === 'SET_BIKSU_TARGET') { const g = game.ghosts.find((x) => x.id === m.id); if (g) game.lockTarget(g); }
    else if (m.t === 'CAST_AURA') this.castAura();
  }
  summon(type, row, purse) {
    if (!purse || !purse.deck.includes(type) || !Number.isInteger(row) || row < 0 || row >= ROWS) return;
    if (purse.mystic < SUMMONS[type].cost || purse.cool[type] > 0) return;
    purse.mystic -= SUMMONS[type].cost; purse.cool[type] = SUMMONS[type].cooldown;
    this.sent++;
    this.arrive(this.game.spawnGhost(type, row));
  }
  castAura() {
    const { game } = this;
    if (this.aura > 0) return;
    // tanpa target terkunci, aura mengikuti jalur hantu terdepan
    const alive = game.ghosts.filter((g) => !g.dying), { target } = game.biksu;
    const lead = target && !target.dying ? target : alive.reduce((a, g) => (!a || g.x < a.x ? g : a), null);
    if (!lead) return;
    this.aura = AURA.cooldown;
    for (const g of alive) if (abs(g.z - lead.z) <= AURA.width) g.slow = max(g.slow, AURA.slow);
    this.record(['aura', 0, r2(lead.z)]);
    this.calm(lead.z);
  }

  hurtSeal(amount, loud, g) {
    if (g && !this.seal.dead) { this.lastHit = this.owner(g); this.damage[this.lastHit] += min(amount, this.seal.hp); }
    if (this.solo === 'host') this.charge(min(amount, this.seal.hp) * FURY.host.seal);
    super.hurtSeal(amount, loud);
  }
  // Petasan yang meledak sendiri bukan jarahan.
  unitLost(u, exploded, g) {
    if (exploded) return;
    const purse = this.purses[g ? this.owner(g) : this.commanders[0]];
    if (purse) purse.mystic += OFFENSE.loot[u.type];
    if (this.solo === 'host') this.charge(UNITS[u.type].cost * FURY.host.lost);
    this.showLoot(u, 'Dijarah!');
  }

  update(dt) {
    const { game } = this;
    this.clock += dt;
    const purses = Object.values(this.purses);
    for (const { cool } of purses) for (const t in cool) cool[t] = max(0, cool[t] - dt);
    this.aura = max(0, this.aura - dt);
    if (this.prep > 0) this.prep = max(0, this.prep - dt);
    else {
      // waktu ditahan selama tidak ada satu pun Panglima yang tersambung
      if (this.commanders.some((r) => this.link.present(r))) this.left = max(0, this.left - dt);
      for (const p of purses) { const gain = min(p.fog, this.stage.regen * dt); p.fog -= gain; p.mystic += gain; }
      if (this.solo) this.charge(FURY.trickle * dt);
      if (!game.biksu && this.stage.time - this.left >= this.stage.biksuAt) game.spawnBiksu(this.stage.biksu, false);
    }
    this.animate(dt);
    this.idle = purses.every((p) => p.fog <= 0 && p.mystic < cheapest(p.deck)) && !game.ghosts.length ? this.idle + dt : 0;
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
    this.wait = this.stage.snap;
    this.link.send({
      t: 'state', c: r2(this.clock), left: r2(this.left), prep: r2(this.prep),
      purse: Object.fromEntries(Object.entries(this.purses).map(([r, p]) => [r, [r2(p.mystic), r2(p.fog), ...p.deck.map((t) => r2(p.cool[t]))]])),
      aura: r2(this.aura), fury: [round(this.fury), r2(this.rage)], hit: this.lastHit, dmg: [round(this.damage.ghost_id), round(this.damage.ghost_sea)], seal: r2(this.seal.hp), sent: this.sent,
      units: game.units.filter((u) => !u.dead).map((u) => [u.id, UNIT_ORDER.indexOf(u.type), u.col, u.row, Math.ceil(u.hp)]),
      ghosts: game.ghosts.filter((g) => !g.dying).map((g) => [g.id, SUMMON_ORDER.indexOf(g.type), g.row, r2(g.x), r2(g.z), g.slow > 0 ? 1 : 0, g.breach && g.biting ? 1 : 0, g.tier]),
      ustad: ustad.level, biksu: biksu ? 1 : 0, biksuTargetId: biksu?.target && !biksu.target.dying ? biksu.target.id : null,
      aim: biksu?.target ? round((max(0, biksu.target.hp) / biksu.target.def.hp) * 100) : 0,
      ev: this.events,
    });
    this.events = [];
  }

  free() { if (this.lastHit in this.damage) this.damage[this.lastHit] += this.stage.bonus; super.free(); this.sync(); }
  concluded() { this.conclude(false, 'seal'); }
}

export class DuelGuest extends Duel {
  constructor(game, link, mode = 'duel', part = 'ghost_all') {
    super(game, link, mode, part);
    this.deck = DECKS[part] || [];
    game.energy = this.stage.energy;
    this.local = 0; this.offset = null; this.started = false;
    this.aimHp = 0; this.wish = null; // target yang baru dipilih, menunggu kabar host
    if (this.monk) this.gates.forEach((g) => { g.visible = false; });
    const geo = this.laneGeo = new THREE.PlaneGeometry(TILE * 0.9, TILE * 0.9);
    // petak kanan menyala ungu-merah pada jalur yang siap dikirimi hantu
    this.lanes = (this.monk ? [] : this.gates).map((_, r) => {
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
  get monk() { return this.part === 'biksu'; }
  intro() {
    const sub = this.monk ? 'Tarik garis ke hantu [SEA]. Tekan Spasi untuk Aura Penenang' : this.mode === 'race' ? 'Perusak segel terbanyak menang. Serangan terakhir memberi bonus' : `Pecahkan Segel Raja Hantu dalam ${this.stage.time / 60} menit`;
    return [`Kamu ${ROLES[this.part].name}`, sub];
  }

  // ---------- Perintah Biksu ----------
  aimed(g) { this.wish = { id: g.id, until: this.local + 0.6 }; this.link.send({ t: 'SET_BIKSU_TARGET', id: g.id }); }
  cast() {
    const { game } = this;
    if (this.part === this.solo) return this.castFury();
    if (!this.monk || game.state !== 'playing' || game.paused) return;
    const why = this.aura > 0 ? 'Aura Penenang belum siap' : !game.ghosts.some((g) => !g.dying) ? 'Belum ada hantu di halaman' : '';
    if (why) { game.audio.deny(); return game.hooks.deny('', why); }
    this.link.send({ t: 'CAST_AURA' });
    this.aura = 0.6; // tombol dikunci sebentar; jeda pasti datang di potret berikutnya
  }
  castFury() {
    const { game } = this, why = this.whyFury();
    if (game.state !== 'playing' || game.paused) return;
    if (why) { game.audio.deny(); return game.hooks.deny('', why); }
    this.link.send({ t: 'CAST_FURY' });
    this.fury = 0;
  }


  why(type) { return this.prep > 0 ? 'Penjaga masih bersiap' : super.why(type); }
  dispatch(type, row) {
    const { game } = this;
    this.link.send({ t: 'SUMMON_GHOST', type, row });
    // langsung dikurangi di layar; angka pasti datang di potret berikutnya
    game.energy -= SUMMONS[type].cost; game.cooldowns[type] = SUMMONS[type].cooldown;
    game.fx.summon(v.set(colToX(COLS - 1) + 2, 0.5, rowToZ(row)), 14);
    game.audio.click();
  }
  hurtSeal() {} // hanya host yang mengurangi segel, lihat apply()
  unitLost(u, exploded, who) { if (!exploded) this.showLoot(u, who === this.part ? `+${OFFENSE.loot[u.type]}` : 'Dijarah!'); }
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
    this.aura = max(0, this.aura - dt);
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
    this.left = s.left; this.prep = s.prep; this.sent = s.sent;
    this.aura = s.aura; [this.fury, this.rage] = s.fury; this.aimHp = s.aim; this.lastHit = s.hit;
    [this.damage.ghost_id, this.damage.ghost_sea] = s.dmg;
    if (s.purse[this.part]) {
      const [mystic, fog, ...cool] = s.purse[this.part];
      game.energy = mystic; this.fog = fog;
      this.deck.forEach((t, i) => { game.cooldowns[t] = cool[i]; });
    }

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
    for (const [id, type, row, x, z, slow, hitting, tier] of s.ghosts) {
      alive.add(id);
      let g = ghosts.get(id);
      if (!g) {
        g = game.spawnGhost(SUMMON_ORDER[type], row);
        g.id = id; g.x = x; g.z = z; g.path = []; ghosts.set(id, g);
        g.obj.position.set(x, 0, z);
        if (this.started) this.arrive(g);
      }
      g.path.push({ c: s.c, x, z });
      if (g.path.length > 40) g.path.shift(); // tab tersembunyi tidak mengonsumsi titik
      g.slow = slow ? 0.4 : 0; g.hitting = !!hitting;
      if (tier !== g.tier) game.evolve(g, tier, this.started && !document.hidden);
    }
    if (!document.hidden) this.replay(s.ev, units, ghosts);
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
      else if (kind === 'lost' && u && !u.dead) game.loseUnit(u, how);
      else if (kind === 'boom' && u && !u.dead) game.explode(u);
      else if (kind === 'aura') this.calm(how);
      else if (kind === 'fury') this.unleash();
      else if (kind === 'pray' && g && !g.dying) game.pray(game.ustad, USTAD.levels[game.ustad.level - 1], g);
      else if (kind === 'fell' && g && !g.dying) { g.prayed = how === 1; g.sealed = how === 2; game.fell(g); }
    }
  }

  guards({ ustad: level, biksu: here, biksuTargetId: aim }, ghosts) {
    const { game } = this, u = game.ustad;
    if (level !== u.level && USTAD.levels[level - 1]) {
      u.level = level;
      if (this.started) { u.surge = 1; game.fx.halo(u.obj.position, USTAD.levels[level - 1].aura); game.hooks.notice(`Ustad naik ke Level ${level}`, this.monk ? 'Doanya makin kuat melawan hantu lokal' : this.part === 'ghost_sea' ? 'Hantu lokal makin rawan' : this.part === 'ghost_id' ? 'Hantumu makin rawan doa' : 'Hantu lokal makin rawan. Selingi dengan hantu SEA.'); }
      game.hooks.ustad(u);
    }
    if (here && !game.biksu) {
      game.spawnBiksu(this.stage.biksu, true);
      game.hooks.guards(game);
      if (this.started) game.hooks.notice('Biksu tiba!', 'Penjaga kini bisa memburu hantu Asia Tenggara');
    }
    if (!game.biksu) return;
    if (this.wish && (aim === this.wish.id || this.local > this.wish.until)) this.wish = null;
    if (this.wish) aim = this.wish.id;
    const target = aim ? ghosts.get(aim) : null;
    if (target && target !== game.biksu.target) game.lockTarget(target);
    game.biksu.target = target && !target.dying ? target : null;
  }

  ended(reason) { if (this.game.state === 'playing') this.conclude(this.monk, reason); }
  concluded() { this.conclude(this.leader === this.part, 'seal'); }

  dispose() {
    super.dispose();
    this.lanes.forEach((strip) => { this.game.dynamic.remove(strip); strip.children.forEach((m) => m.material.dispose()); });
    this.laneGeo.dispose();
  }
}
