// Lobby dan alur pertandingan online: membuat room, link undangan, pilihan peran,
// kesiapan, jeda bersama, putus sambung, dan tanding ulang.
// 1v1 dijeda saat lawan terputus. Mode Ber-3 tetap berjalan untuk pemain yang tersisa.
import { Network, cleanCode, inviteLink, CODE_LENGTH } from './network.js';
import { MODES, ROLES, DECKS } from './config.js';

const $ = (id) => document.getElementById(id);
const GRACE = 30; // detik menunggu pemain yang terputus
const nameOf = (role) => ROLES[role]?.name || 'Pemain';
const list = (roles) => roles.map(nameOf).join(' dan ');

export class Lobby {
  constructor(ui, game) {
    this.ui = ui; this.game = game;
    this.net = null; this.mode = 'duel'; this.reset();
    $('duel').addEventListener('click', () => { ui.audio.unlock(); ui.audio.click(); this.open('duel'); });
    $('trio').addEventListener('click', () => { ui.audio.unlock(); ui.audio.click(); this.open($('modePick').elements.mode.value); });
    $('modePick').addEventListener('change', (e) => { ui.audio.click(); this.mode = e.target.value; });
    $('makeRoom').addEventListener('click', () => { ui.audio.click(); this.connect('host'); });
    $('joinForm').addEventListener('submit', (e) => { e.preventDefault(); ui.audio.click(); this.join($('codeInput').value); });
    $('codeInput').addEventListener('input', (e) => { e.target.value = cleanCode(e.target.value); });
    $('copyLink').addEventListener('click', () => this.copy());
    $('ready').addEventListener('click', () => { ui.audio.unlock(); ui.audio.click(); this.ready(); });
    $('lobbyBack').addEventListener('click', () => { ui.audio.click(); this.leave(); $('lobby').hidden = true; $('menu').hidden = false; });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.net?.recover(); });
  }

  // crew: isi kursi tamu, [{ role, on, ready, wait }]. Host menyusunnya, tamu menerimanya.
  reset() {
    this.role = null; this.linked = false; this.match = false; this.mine = false;
    this.crew = []; this.dropped = 0; this.pausedBy = '';
    clearInterval(this.countdown); clearInterval(this.patience);
  }
  get host() { return this.role === 'host'; }
  get seats() { return MODES[this.mode].seats; }
  get trio() { return this.seats.length > 1; }
  get full() { return this.crew.length > 0 && this.crew.every((c) => c.on); }
  // Tamu cukup tersambung dan punya peran; host menunggu semua kursi terisi.
  get connected() { return this.host ? this.full : this.linked && !!this.role; }
  seatOf(role) { return [...(this.net?.connections.values() || [])].find((l) => l.role === role); }
  present(role) { return !!this.crew.find((c) => c.role === role)?.on; }

  // ---------- Layar lobby ----------
  open(mode, code = '') {
    this.mode = mode;
    $('menu').hidden = true; $('lobby').hidden = false;
    this.panel('choose');
    this.status('', '');
    if (code) { $('codeInput').value = code; this.join(code); }
  }
  panel(name) {
    $('lobbyTitle').textContent = this.guessing ? 'Main Online' : name === 'choose' && this.trio ? 'Main Ber-3' : MODES[this.mode].title;
    $('modePick').hidden = !this.trio;
    $('joinAs').textContent = this.trio ? 'Pilih peranmu setelah tersambung' : 'Kamu jadi Panglima Hantu';
    $('hostHint').textContent = this.trio ? 'Penjaga membuat room, lalu mengundang dua teman.' : 'Penjaga membuat room, lalu mengundang Panglima Hantu.';
    $('choose').hidden = name !== 'choose'; $('room').hidden = name !== 'room';
    if (name !== 'room') return;
    $('invite').hidden = !this.host;
    this.paint();
  }
  paint() {
    const picking = !this.role;
    $('roleName').textContent = picking ? (this.linked ? 'Pilih peranmu' : '') : `Kamu ${nameOf(this.role)}`;
    $('roleInfo').textContent = picking ? '' : ROLES[this.role].info;
    $('ready').hidden = picking;
    $('ready').disabled = !this.connected || this.mine;
    $('ready').textContent = this.mine ? (this.trio ? 'Menunggu pemain lain...' : 'Menunggu lawan...') : 'Siap!';
    this.paintSeats();
  }
  // Daftar pemain Ber-3, dengan tombol pada peran yang masih kosong.
  paintSeats() {
    $('seats').hidden = !this.trio || !this.crew.length;
    if ($('seats').hidden) return;
    const rows = [{ role: 'host', on: true, ready: this.host ? this.mine : this.boss }, ...this.crew];
    $('seats').replaceChildren(...rows.map((c, i) => {
      const li = document.createElement('li'), who = document.createElement('b'), free = !c.on && !c.held;
      who.textContent = `P${i + 1} ${nameOf(c.role)}`;
      li.append(who);
      if (free && !this.host && this.linked && !this.mine) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'claim'; b.textContent = `Gabung sebagai ${nameOf(c.role)}`;
        b.addEventListener('click', () => { this.ui.audio.unlock(); this.ui.audio.click(); this.net.send({ t: 'claim', role: c.role }); });
        li.append(b);
      } else {
        const s = document.createElement('span');
        s.textContent = `${c.role === this.role ? 'Kamu, ' : ''}${!c.on ? 'menunggu pemain' : c.ready ? 'siap' : 'belum siap'}`;
        s.className = c.on && c.ready ? 'good' : '';
        li.append(s);
      }
      return li;
    }));
  }
  status(kind, text) { $('lobbyStatus').className = kind; $('lobbyStatus').textContent = text; }
  // Ringkasan siapa yang ditunggu, untuk lobby dan layar akhir.
  summary() {
    const away = this.crew.filter((c) => !c.on).map((c) => c.role), set = this.crew.filter((c) => c.on && c.ready && c.role !== this.role).map((c) => c.role);
    if (!this.host && this.boss) set.unshift('host');
    if (away.length) return this.trio ? `Menunggu ${list(away)} bergabung.` : 'Menunggu lawan...';
    return set.length ? `${list(set)} sudah siap.` : '';
  }
  // Tulis ulang semua petunjuk kesiapan setelah susunan pemain berubah.
  refresh() {
    this.paint();
    const text = this.summary();
    if (!$('end').hidden) this.ui.rematch(this.mine && !text ? 'Menunggu pemain lain siap...' : text);
    if (!$('lobby').hidden && this.linkedOnce) this.status(this.full ? 'good' : 'wait', !this.host && !this.role ? 'Terhubung! Pilih peran yang masih kosong.' : text || 'Terhubung!');
    this.ui.crew(this.host && this.trio && this.match ? this.crew : []);
    if (this.game.drag && !this.game.leadsBiksu) this.game.endDrag(false); // Pemain 2 kembali memegang Biksu
    if (this.game.biksu) this.ui.guards(this.game);
    this.banner();
  }

  join(text) {
    const code = cleanCode(text);
    $('codeInput').value = code;
    if (code.length !== CODE_LENGTH) return this.status('bad', `Kode room terdiri dari ${CODE_LENGTH} huruf atau angka.`);
    this.connect('guest', code);
  }

  connect(as, code) {
    this.net?.close(); this.reset();
    const hosting = as === 'host';
    this.role = hosting ? 'host' : null; this.linkedOnce = hosting; this.boss = false; this.guessing = !hosting;
    const net = this.net = new Network({
      waiting: (c) => { $('roomCode').textContent = c; $('copyLink').disabled = false; this.census(); },
      open: (link) => this.arrived(link),
      lost: (link) => (this.host ? this.guestLost(link) : this.hostLost()),
      ping: (ms, link) => this.pinged(ms, link),
      message: (m, link) => { if (net !== this.net) return; try { this.receive(m, link); } catch (err) { console.error(err); } },
      fail: (text) => this.failed(text),
    });
    $('roomCode').textContent = hosting ? '.....' : code; $('copyLink').disabled = true;
    this.panel('room');
    this.status('wait', hosting ? 'Membuat room...' : 'Menyambungkan...');
    if (hosting) net.host(this.seats.length); else net.join(code);
  }

  async copy() {
    const link = inviteLink(this.net.code), b = $('copyLink');
    let ok = true;
    try { await navigator.clipboard.writeText(link); } catch {
      const box = $('linkBox'); // cadangan bila izin papan klip ditolak
      box.hidden = false; box.value = link; box.select();
      ok = document.execCommand('copy');
    }
    b.textContent = ok ? 'Link tersalin!' : 'Salin link di bawah ini';
    clearTimeout(this.copyTimer);
    this.copyTimer = setTimeout(() => { b.textContent = 'Salin Link Undangan'; }, 2000);
  }

  pinged(ms, link) {
    $('ping').textContent = `Ping ${ms} ms`;
    if (this.host && this.trio && this.match) this.ui.crewPing(link.role, ms);
    if (!this.trio && !this.match && this.connected && !$('lobby').hidden) this.status('good', `${this.summary() || 'Terhubung!'} Ping ${ms} ms`);
  }

  // ---------- Sisi host: siapa duduk di mana ----------
  census() {
    this.crew = this.seats.map((role) => {
      const l = this.seatOf(role);
      return { role, on: !!l?.live, held: !!l, ready: !!l?.ready, wait: l && !l.live ? l.wait || 0 : 0 };
    });
    this.net.send({ t: 'crew', crew: this.crew, boss: this.mine });
    this.refresh();
  }
  arrived(link) {
    const back = link.wait > 0;
    link.wait = 0;
    this.net.sendTo(link, { t: 'welcome', mode: this.mode, role: link.role, match: this.match });
    this.ui.audio.levelUp();
    if (link.role) this.seated(link, back);
    this.census();
  }
  // Tamu yang sudah punya peran masuk atau kembali ke pertandingan yang sedang berjalan.
  seated(link, back) {
    if (!this.match) return;
    const { game } = this;
    // tamu lama mengabaikan `start`, tamu yang memuat ulang membangunnya lagi
    this.net.sendTo(link, { t: 'start', id: this.match, resume: true });
    if (!this.trio) {
      clearInterval(this.countdown); this.dropped = 0; this.ui.connection('');
      if (game.state === 'playing') { game.offense.events = []; game.offense.sync(); this.applyPause(false, 'host'); }
      return;
    }
    this.net.sendTo(link, { t: 'pause', p: game.paused, by: 'host' });
    if (game.state === 'playing') { game.offense.sync(); game.hooks.notice(`${nameOf(link.role)} ${back ? 'kembali' : 'bergabung'}`, back ? 'Sambungannya sudah pulih' : 'Kursi yang kosong terisi lagi'); }
  }
  claim(link, role) {
    if (!this.seats.includes(role) || this.seatOf(role) || (this.match && link.role)) return;
    link.role = role; link.ready = false;
    this.net.sendTo(link, { t: 'seat', role });
    this.seated(link, false);
    this.census();
  }

  guestLost(link) {
    link.ready = false;
    if (!this.match || !link.role) { // di lobby kursinya langsung dibuka lagi
      this.mine = false;
      this.net.release(link);
      return this.census();
    }
    this.census();
    if (!this.trio) {
      if (this.game.state === 'playing') this.game.setPaused(true, true);
      return this.wait();
    }
    link.wait = GRACE;
    this.census();
    clearInterval(this.patience);
    this.patience = setInterval(() => {
      const waiting = [...this.net.connections.values()].filter((l) => l.wait > 0);
      if (!waiting.length) return clearInterval(this.patience);
      for (const l of waiting) if (--l.wait <= 0) this.vacate(l);
      if (this.net) this.census();
    }, 1000);
  }
  // Kursi dilepas: pemain itu keluar atau terlalu lama terputus.
  vacate(link) {
    const { game } = this, { role } = link;
    this.net.release(link);
    if (!this.match || !role) { this.mine = false; return; }
    if (this.seats.some((r) => DECKS[r] && this.seatOf(r))) return game.hooks.notice(`${nameOf(role)} keluar`, role === 'biksu' ? 'Kini kamu yang menarik garis Biksu' : 'Pertandingan dilanjutkan tanpa dia');
    if (game.state !== 'playing') return; // adegan segel pecah tetap diselesaikan
    const text = `${nameOf(role)} keluar dari permainan. Tidak ada pemenang.`;
    this.net.send({ t: 'over', text });
    this.halt(text);
  }
  // Pertandingan Ber-3 berhenti, tetapi room tetap terbuka untuk tanding ulang.
  halt(text) {
    this.match = false; this.mine = false; this.dropped = 0;
    clearInterval(this.countdown); clearInterval(this.patience);
    this.ui.connection('');
    this.game.abandon();
    this.ui.abandoned(text);
    if (this.host) this.census(); else this.refresh();
  }

  // Pita pemberitahuan tanpa menghentikan permainan.
  banner() {
    if (!this.trio || this.dropped) return;
    const away = this.match ? this.crew.filter((c) => c.wait > 0 && c.role !== this.role) : [];
    const tail = { biksu: this.host ? 'Kamu bisa menarik garis Biksu sementara.' : 'Penjaga memegang Biksu sementara.' };
    this.ui.connection(away.map((c) => `${nameOf(c.role)} terputus (${c.wait}). ${tail[c.role] || (this.crew.some((o) => DECKS[o.role] && o.on) ? 'Permainan tetap berjalan.' : 'Waktu ditahan sampai ia kembali.')}`).join(' '), true);
  }

  // ---------- Sisi tamu ----------
  welcomed(m) {
    if (!Object.hasOwn(MODES, m.mode)) return;
    this.mode = m.mode; this.guessing = false; this.linked = this.linkedOnce = true;
    clearInterval(this.countdown); this.dropped = 0;
    this.ui.connection('');
    this.ui.audio.levelUp();
    const before = this.role;
    this.role = m.role || null;
    if (!$('lobby').hidden) this.panel('room');
    if (!m.role && (before || !this.trio)) this.net.send({ t: 'claim', role: before || this.seats[0] });
    if (this.mine) this.net.send({ t: 'READY' }); // sambungan sempat putus setelah siap
    if (this.match && this.match !== m.match) this.halt('Pertandingan sudah selesai saat kamu terputus.');
  }
  hostLost() {
    this.linked = false;
    if (!this.match) {
      this.status('wait', 'Terputus dari host. Menyambungkan lagi...');
      if (!$('end').hidden) this.ui.rematch('Penjaga terputus');
    } else if (this.game.state === 'playing') this.game.setPaused(true, true);
    this.wait();
    this.paint();
  }
  // Tanpa lawan (1v1) atau tanpa host tidak ada yang bisa berjalan: tunggu sebentar.
  wait() {
    clearInterval(this.countdown);
    this.dropped = GRACE;
    const who = nameOf(this.host ? this.seats[0] : 'host');
    const tick = () => {
      if (this.match) this.ui.connection(`${who} terputus. Menunggu tersambung lagi... ${this.dropped}`);
      if (this.dropped-- <= 0) this.gone(`${this.trio ? 'Penjaga' : 'Lawan'} tidak kembali.`);
    };
    tick();
    this.countdown = setInterval(tick, 1000);
  }
  // Lawan 1v1 atau host pergi untuk selamanya.
  gone(text) {
    clearInterval(this.countdown); this.dropped = 0;
    this.ui.connection('');
    const inGame = !$('hud').hidden;
    if (inGame && this.match && (this.game.state === 'playing' || this.game.state === 'finale')) {
      this.leave();
      this.game.abandon();
      return this.ui.abandoned(`${text} Tidak ada pemenang.`);
    }
    this.match = false;
    if (inGame) { this.leave(); return this.ui.rematch(text); }
    if (!this.host) return this.failed(`${text} Room sudah ditutup.`);
    this.mine = false;
    const link = this.seatOf(this.seats[0]);
    if (link) this.net.release(link);
    this.census();
  }
  failed(text) {
    this.net?.close(); this.net = null; this.reset(); this.guessing = false;
    if (!$('lobby').hidden) this.panel('choose');
    this.status('bad', text);
  }
  leave() {
    this.net?.close(); this.net = null; this.reset(); this.guessing = false;
    this.ui.crew([]);
    if (new URLSearchParams(location.search).has('room')) {
      const url = new URL(location.href); url.searchParams.delete('room');
      history.replaceState(null, '', url);
    }
  }

  // ---------- Pertandingan ----------
  ready() {
    if (!this.connected || this.mine || this.match) return;
    this.mine = true;
    if (this.host) { this.census(); this.tryStart(); } else { this.net.send({ t: 'READY' }); this.refresh(); }
  }
  tryStart() {
    if (!this.host || this.match || !this.mine || !this.full || !this.crew.every((c) => c.ready)) return;
    const id = Date.now();
    for (const l of this.net.connections.values()) l.ready = false;
    this.net.send({ t: 'start', id });
    this.begin(id);
    this.census();
  }
  begin(id) {
    this.match = id; this.mine = false; this.pausedBy = '';
    $('lobby').hidden = true;
    this.ui.begin({ duel: this.role, mode: this.mode, link: this.link(), match: id });
    // yang sedang membuka tab lain belum siap bermain
    if (document.hidden) this.game.setPaused(true);
  }
  link() {
    return {
      send: (m) => this.net?.send(m),
      askPause: (p) => this.askPause(p),
      present: (role) => this.present(role),
      ended: () => this.ended(),
    };
  }
  ended() {
    this.match = false; this.mine = false;
    clearInterval(this.patience);
    if (this.host && this.trio) for (const l of [...this.net.connections.values()]) if (!l.live) this.net.release(l);
    if (this.host) this.census(); else this.refresh();
  }

  receive(m, link) {
    const { game } = this, o = game.offense;
    if (this.host) {
      if (m.t === 'bye') {
        if (!this.trio) return link.role && this.gone(`${nameOf(link.role)} keluar dari permainan.`);
        this.vacate(link);
        return this.census();
      }
      if (m.t === 'claim') return this.claim(link, m.role);
      if (!link.role) return;
      if (m.t === 'READY') { if (this.match) return; link.ready = true; this.census(); return this.tryStart(); }
      if (m.t === 'pause') return this.applyPause(!!m.p, link.role);
      if (this.match && o?.role === 'host') o.command(m, link.role);
      return;
    }
    if (m.t === 'bye') { this.linked = false; return this.gone('Penjaga keluar dari permainan.'); }
    if (m.t === 'welcome') return this.welcomed(m);
    if (!this.linked) return;
    if (m.t === 'seat') { this.role = m.role; return this.refresh(); }
    if (m.t === 'crew') { this.crew = m.crew; this.boss = m.boss; return this.refresh(); }
    if (m.t === 'over') return this.match && this.halt(m.text);
    if (!this.role) return;
    if (m.t === 'pause') return this.showPause(!!m.p, m.by);
    if (m.t === 'start') { if (!m.resume || m.id !== this.match || o?.role !== 'guest') this.begin(m.id); return; }
    if (!this.match || o?.role !== 'guest') return;
    if (m.t === 'state') o.apply(m); else if (m.t === 'end') o.ended(m.reason);
  }

  // Host yang memutuskan jeda, lalu semua layar mengikutinya.
  askPause(p) {
    if (!this.linked && !this.host) return;
    if (this.host) return (this.trio || this.connected) && this.applyPause(p, 'host');
    if (this.trio && p && document.hidden) return; // tamu yang pindah tab tidak menghentikan dua pemain lain
    this.net.send({ t: 'pause', p });
  }
  applyPause(p, by) {
    if (this.game.state !== 'playing' || (!p && document.hidden)) return;
    this.net.send({ t: 'pause', p, by });
    this.showPause(p, by);
  }
  showPause(p, by) {
    this.pausedBy = by === this.role ? 'Kamu menjeda pertandingan.' : `${nameOf(by)} menjeda pertandingan.`;
    this.game.setPaused(p, true);
  }
}
