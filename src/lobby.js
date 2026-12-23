// Lobby dan alur pertandingan 1v1: membuat room, link undangan, kesiapan,
// jeda bersama, putus sambung, dan tanding ulang.
import { Network, cleanCode, inviteLink, CODE_LENGTH } from './network.js';

const $ = (id) => document.getElementById(id);
const GRACE = 30; // detik menunggu lawan yang terputus
const NAMES = { host: 'Penjaga', guest: 'Panglima Hantu' };

export class Lobby {
  constructor(ui, game) {
    this.ui = ui; this.game = game;
    this.net = null; this.reset();
    $('duel').addEventListener('click', () => { ui.audio.unlock(); ui.audio.click(); this.open(); });
    $('makeRoom').addEventListener('click', () => { ui.audio.click(); this.connect('host'); });
    $('joinForm').addEventListener('submit', (e) => { e.preventDefault(); ui.audio.click(); this.join($('codeInput').value); });
    $('codeInput').addEventListener('input', (e) => { e.target.value = cleanCode(e.target.value); });
    $('copyLink').addEventListener('click', () => this.copy());
    $('ready').addEventListener('click', () => { ui.audio.unlock(); ui.audio.click(); this.ready(); });
    $('lobbyBack').addEventListener('click', () => { ui.audio.click(); this.leave(); $('lobby').hidden = true; $('menu').hidden = false; });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.net?.recover(); });
  }

  reset() {
    this.role = null; this.connected = false; this.match = false; this.mine = this.theirs = false;
    this.dropped = 0; this.leftBehind = false; this.pausedBy = '';
    clearInterval(this.countdown);
  }

  // ---------- Layar lobby ----------
  open(code = '') {
    $('menu').hidden = true; $('lobby').hidden = false;
    this.panel('choose');
    this.status('', '');
    if (code) { $('codeInput').value = code; this.join(code); }
  }
  panel(name) {
    $('choose').hidden = name !== 'choose'; $('room').hidden = name !== 'room';
    if (name !== 'room') return;
    const host = this.role === 'host';
    $('roleName').textContent = host ? 'Kamu Penjaga Rumah' : 'Kamu Panglima Hantu';
    $('roleInfo').textContent = host ? 'Tanam pertahanan, tarik garis Biksu, dan jaga segel sampai waktu habis.' : 'Kirim hantu dari sisi kanan dan pecahkan Segel Raja Hantu sebelum waktu habis.';
    $('invite').hidden = !host;
    this.paint();
  }
  paint() {
    $('ready').disabled = !this.connected || this.mine;
    $('ready').textContent = this.mine ? 'Menunggu lawan...' : 'Siap!';
  }
  status(kind, text) { $('lobbyStatus').className = kind; $('lobbyStatus').textContent = text; }

  join(text) {
    const code = cleanCode(text);
    $('codeInput').value = code;
    if (code.length !== CODE_LENGTH) return this.status('bad', `Kode room terdiri dari ${CODE_LENGTH} huruf atau angka.`);
    this.connect('guest', code);
  }

  connect(role, code) {
    this.net?.close(); this.reset();
    this.role = role;
    const net = this.net = new Network({
      waiting: (c) => { $('roomCode').textContent = c; $('copyLink').disabled = false; this.status('wait', 'Menunggu lawan...'); },
      open: () => this.joined(),
      lost: () => this.lost(),
      ping: (ms) => { $('ping').textContent = `Ping ${ms} ms`; if (!this.match && this.connected) this.status('good', this.theirs ? `Terhubung! Lawan sudah siap. Ping ${ms} ms` : `Terhubung! Ping ${ms} ms`); },
      message: (m) => { try { this.receive(m); } catch (err) { console.error(err); } },
      fail: (text) => this.failed(text),
    });
    $('roomCode').textContent = role === 'host' ? '.....' : code; $('copyLink').disabled = true;
    this.panel('room');
    this.status('wait', role === 'host' ? 'Membuat room...' : 'Menyambungkan...');
    if (role === 'host') net.host(); else net.join(code);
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

  // ---------- Sambungan ----------
  joined() {
    this.connected = true;
    this.ui.audio.levelUp();
    this.status('good', 'Terhubung!');
    this.paint();
    if (this.mine) this.net.send({ t: 'READY' }); // sambungan sempat putus setelah siap
    if (!this.dropped && !this.match) return;
    clearInterval(this.countdown); this.dropped = 0;
    this.ui.connection('');
    if (this.role !== 'host' || !this.match) return;
    // lanjutkan pertandingan: tamu lama mengabaikan `start`, tamu yang memuat ulang membangunnya lagi
    const { game } = this;
    this.net.send({ t: 'start', id: this.match, resume: true });
    if (game.state === 'playing') { game.offense.events = []; game.offense.sync(); this.applyPause(false, 'host'); }
  }

  lost() {
    this.connected = false; this.theirs = false;
    if (!this.match) {
      if (this.role === 'host') { this.mine = false; this.net.release(); this.status('wait', 'Lawan terputus. Menunggu lawan...'); } else this.status('wait', 'Terputus dari host. Menyambungkan lagi...');
      if (!$('end').hidden) this.ui.rematch('Lawan terputus');
      if (this.role === 'guest') this.wait();
      return this.paint();
    }
    if (this.game.state === 'playing') this.game.setPaused(true, true);
    this.wait();
  }
  wait() {
    clearInterval(this.countdown);
    this.dropped = GRACE;
    const tick = () => {
      if (this.match) this.ui.connection(`${NAMES[this.role === 'host' ? 'guest' : 'host']} terputus. Menunggu tersambung lagi... ${this.dropped}`);
      if (this.dropped-- <= 0) this.gone('Lawan tidak kembali.');
    };
    tick();
    this.countdown = setInterval(tick, 1000);
  }
  // Lawan pergi untuk selamanya.
  gone(text) {
    clearInterval(this.countdown); this.dropped = 0;
    this.ui.connection('');
    const inGame = !$('hud').hidden, host = this.role === 'host';
    if (inGame && this.match && (this.game.state === 'playing' || this.game.state === 'finale')) {
      this.leave();
      this.game.abandon();
      return this.ui.abandoned(text);
    }
    this.match = false;
    if (inGame) { this.leave(); return this.ui.rematch(text); }
    if (!host) return this.failed(`${text} Room sudah ditutup.`);
    this.connected = this.mine = this.theirs = false;
    this.net.release();
    this.status('wait', 'Lawan keluar. Menunggu lawan...');
    this.paint();
  }
  failed(text) {
    this.net?.close(); this.net = null; this.reset();
    if (!$('lobby').hidden) this.panel('choose');
    this.status('bad', text);
  }
  leave() {
    this.net?.close(); this.net = null; this.reset();
    if (new URLSearchParams(location.search).has('room')) {
      const url = new URL(location.href); url.searchParams.delete('room');
      history.replaceState(null, '', url);
    }
  }

  // ---------- Pertandingan ----------
  ready() {
    if (!this.connected || this.mine) return;
    this.mine = true;
    this.net.send({ t: 'READY' });
    this.paint();
    if (!$('end').hidden) this.ui.rematch('Menunggu lawan siap...');
    this.tryStart();
  }
  tryStart() {
    if (this.role !== 'host' || !this.mine || !this.theirs || !this.connected) return;
    const id = Date.now();
    this.net.send({ t: 'start', id });
    this.begin(id);
  }
  begin(id) {
    this.match = id; this.mine = this.theirs = false; this.pausedBy = '';
    $('lobby').hidden = true;
    this.ui.begin({ duel: this.role, link: this.link() });
    // yang sedang membuka tab lain belum siap bermain
    if (document.hidden) this.game.setPaused(true);
  }
  link() {
    return {
      send: (m) => this.net?.send(m),
      askPause: (p) => this.askPause(p),
      ended: () => { this.match = false; this.mine = false; this.paint(); },
    };
  }

  receive(m) {
    const { game } = this, o = game.offense, host = this.role === 'host';
    if (m.t === 'bye') { this.connected = false; return this.gone('Lawan keluar dari permainan.'); }
    if (m.t === 'READY') {
      this.theirs = true;
      if (!$('end').hidden && !this.mine) this.ui.rematch('Lawan siap tanding ulang!');
      return this.tryStart();
    }
    if (m.t === 'pause') return host ? this.applyPause(!!m.p, 'guest') : this.showPause(!!m.p, m.by === 'host' ? 'host' : 'guest');
    if (host) { if (m.t === 'summon' && o?.role === 'host') o.command(m.type, m.row); return; }
    if (m.t === 'start') { if (!m.resume || m.id !== this.match || o?.role !== 'guest') this.begin(m.id); return; }
    if (m.t === 'state' && o?.role === 'guest') return o.apply(m);
    if (m.t === 'end' && o?.role === 'guest') o.ended(m.reason);
  }

  // Host yang memutuskan jeda, lalu kedua layar mengikutinya.
  askPause(p) {
    if (!this.connected) return;
    if (this.role === 'host') this.applyPause(p, 'host'); else this.net.send({ t: 'pause', p });
  }
  applyPause(p, by) {
    if (this.game.state !== 'playing' || (!p && document.hidden)) return;
    this.net.send({ t: 'pause', p, by });
    this.showPause(p, by);
  }
  showPause(p, by) {
    this.pausedBy = by === this.role ? 'Kamu menjeda pertandingan.' : `${NAMES[by]} menjeda pertandingan.`;
    this.game.setPaused(p, true);
  }
}
