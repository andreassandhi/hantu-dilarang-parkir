// Pembungkus PeerJS dengan pola bintang: satu host (Penjaga) dan satu atau dua tamu.
// Data game mengalir langsung antar browser; server PeerJS hanya mempertemukan pemain.
const VERSION = 3; // naikkan bila bentuk pesan berubah
const PREFIX = 'hantu-dilarang-parkir-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // tanpa huruf dan angka yang mirip
export const CODE_LENGTH = 5;
const PING_EVERY = 1000, SILENCE = 6000, JOIN_LIMIT = 15000, RETRY = 2500;

export const cleanCode = (text) => String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
export const inviteLink = (code) => `${location.origin}${location.pathname}?room=${code}`;
const pick = (n) => Array.from(crypto.getRandomValues(new Uint32Array(n)), (v) => ALPHABET[v % ALPHABET.length]).join('');

// Tanda pengenal per tab, supaya pemain yang memuat ulang halaman bisa merebut kembali
// tempatnya. Tab hasil duplikat membawa sessionStorage yang sama, jadi tanda yang masih
// dikunci tab lain diganti baru.
let seat = null;
const lock = (token) => new Promise((done) => {
  if (!navigator.locks) return done(true);
  navigator.locks.request(`kursi-${token}`, { ifAvailable: true }, (held) => {
    done(!!held);
    return held ? new Promise(() => {}) : undefined; // dipegang selama tab terbuka
  }).catch(() => done(true));
});
async function claimToken() {
  let token = null;
  try { token = sessionStorage.getItem('seat'); } catch { /* penyimpanan diblokir */ }
  // halaman lama kadang baru melepas kuncinya sesaat setelah dimuat ulang
  for (let i = 0; token && i < 3; i++) { if (await lock(token)) return token; await new Promise((r) => setTimeout(r, 200)); }
  token = pick(16);
  await lock(token);
  try { sessionStorage.setItem('seat', token); } catch { /* cukup diingat di memori */ }
  return token;
}
const seatToken = () => (seat ??= claimToken());

// Satu sambungan = { token, role, ready, ping, conn, live, heard }. Host menyimpan satu per
// tamu; tamu hanya menyimpan sambungan ke host.
// on: { waiting(code), open(link), lost(link), message(msg, link), ping(ms, link), fail(text) }
export class Network {
  constructor(on) {
    this.on = on; this.peer = null; this.hosting = false; this.code = '';
    this.connections = new Map(); this.capacity = 0;
    this.closed = false; this.met = false; this.announced = false; this.timers = new Set();
  }
  get live() { return [...this.connections.values()].some((l) => l.live); }

  async host(capacity) { this.hosting = true; this.capacity = capacity; this.code = pick(CODE_LENGTH); await this.open(PREFIX + this.code); }
  async join(code) {
    this.code = code;
    this.deadline = setTimeout(() => this.fail('Tidak bisa tersambung ke host. Coba lagi atau ganti jaringan.'), JOIN_LIMIT);
    this.token = await seatToken();
    if (!this.closed) await this.open();
  }

  async open(id) {
    let Peer;
    try { ({ Peer } = await import('peerjs')); } catch { return this.fail('Modul online gagal dimuat. Periksa koneksi internet.'); }
    if (this.closed) return;
    const peer = this.peer = id ? new Peer(id) : new Peer();
    peer.on('open', () => {
      if (this.closed || peer !== this.peer) return;
      if (!this.hosting) this.dial();
      else if (!this.announced) { this.announced = true; this.on.waiting(this.code); }
    });
    peer.on('connection', (conn) => this.greet(conn));
    peer.on('error', (err) => this.trouble(err, peer));
    if (this.timers.size) return;
    this.every(PING_EVERY, () => this.beat());
    this.every(RETRY, () => this.recover());
  }
  every(ms, fn) { this.timers.add(setInterval(fn, ms)); }

  // Host: terima tamu selama masih ada kursi. Tamu lama boleh menggantikan sambungannya sendiri.
  greet(conn) {
    const { v, token } = conn.metadata || {};
    conn.on('open', () => {
      if (this.closed) return conn.close();
      const known = this.connections.get(token);
      const refuse = v !== VERSION || typeof token !== 'string' ? 'version' : !this.hosting || (!known && this.connections.size >= this.capacity) ? 'full' : '';
      if (refuse) { conn.send({ t: 'refused', why: refuse }); return setTimeout(() => conn.close(), 500); }
      this.adopt(known || { token, role: null, ready: false }, conn);
    });
  }
  // Kosongkan kursi agar orang lain bisa bergabung.
  release(link) {
    if (this.connections.get(link.token) === link) this.connections.delete(link.token);
    const { conn } = link;
    link.conn = null; link.live = false;
    conn?.close();
  }

  dial() {
    if (this.closed || this.live || !this.peer || this.peer.disconnected) return;
    this.trial?.close();
    const conn = this.trial = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json', metadata: { v: VERSION, token: this.token } });
    conn?.on('open', () => { if (conn === this.trial) { this.trial = null; this.adopt({ token: 'host', role: 'host' }, conn); } });
  }

  adopt(link, conn) {
    const old = link.conn;
    link.conn = conn; link.live = true; link.heard = performance.now();
    this.connections.set(link.token, link);
    this.met = true;
    old?.close();
    clearTimeout(this.deadline);
    conn.on('data', (msg) => { if (conn === link.conn) this.receive(msg, link); });
    conn.on('close', () => { if (conn === link.conn) this.drop(link); });
    // tamu menunggu sambutan host, karena host masih bisa menolak
    if (this.hosting) this.on.open(link);
  }

  receive(msg, link) {
    if (this.closed || !msg || typeof msg !== 'object') return;
    link.heard = performance.now();
    if (msg.t === 'ping') return this.sendTo(link, { t: 'pong', s: msg.s });
    if (msg.t === 'pong') { link.ping = Math.max(0, Math.round(performance.now() - msg.s)) || 0; return this.on.ping(link.ping, link); }
    if (msg.t === 'refused' && !this.hosting) return this.fail(msg.why === 'version' ? 'Versi game berbeda. Muat ulang halaman di semua perangkat.' : 'Room ini sudah penuh.');
    this.on.message(msg, link);
  }

  // Ke semua sambungan aktif: siaran bagi host, ke host bagi tamu.
  send(msg) { for (const link of [...this.connections.values()]) this.sendTo(link, msg); }
  sendTo(link, msg) {
    if (!link.live || !link.conn?.open) return;
    try { link.conn.send(msg); } catch { this.drop(link); }
  }

  beat() {
    const now = performance.now(), slept = now - (this.lastBeat || now) > 3000;
    this.lastBeat = now;
    for (const link of [...this.connections.values()]) {
      if (!link.live) continue;
      if (slept) link.heard = now; // tab ini yang tertidur, bukan lawan yang hilang
      if (now - link.heard > SILENCE) this.drop(link); else this.sendTo(link, { t: 'ping', s: now });
    }
  }

  // Sambungan putus, tetapi kursinya tetap disimpan sampai release().
  drop(link) {
    const { conn, live } = link;
    link.conn = null; link.live = false;
    conn?.close();
    if (live && !this.closed) this.on.lost(link);
  }

  // Sambungkan lagi ke server perantara, dan bagi tamu juga ke host.
  recover() {
    const { peer } = this;
    if (this.closed || !peer) return;
    if (peer.destroyed) { if (!this.live) this.open(this.hosting ? PREFIX + this.code : undefined); }
    else if (peer.disconnected) peer.reconnect();
    else if (!this.hosting && !this.live) this.dial();
  }

  trouble(err, peer) {
    if (this.closed || peer !== this.peer) return;
    if (err.type === 'browser-incompatible') return this.fail('Browser ini tidak mendukung permainan online (WebRTC).');
    if (this.met || this.announced) return; // recover() terus mencoba
    if (err.type === 'unavailable-id' && this.hosting) { this.code = pick(CODE_LENGTH); peer.destroy(); return this.open(PREFIX + this.code); }
    if (err.type === 'peer-unavailable') return this.fail('Room tidak ditemukan. Periksa kodenya, dan pastikan temanmu masih membuka room.');
    if (!peer.id) this.fail('Server perantara tidak bisa dihubungi. Periksa koneksi internet, lalu coba lagi.');
  }

  fail(text) { if (this.closed) return; this.close(); this.on.fail(text); }

  close() {
    if (this.closed) return;
    this.send({ t: 'bye' });
    this.closed = true;
    clearTimeout(this.deadline);
    this.timers.forEach(clearInterval); this.timers.clear();
    const { peer } = this;
    for (const link of this.connections.values()) link.live = false;
    this.peer = null;
    setTimeout(() => peer?.destroy(), 200); // beri waktu pesan terakhir terkirim
  }
}
