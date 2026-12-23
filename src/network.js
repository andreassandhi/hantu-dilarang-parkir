// Pembungkus PeerJS: satu room berisi satu Penjaga (host) dan satu Panglima (guest).
// Data game mengalir langsung antar browser; server PeerJS hanya mempertemukan keduanya.
const VERSION = 1; // naikkan bila bentuk pesan berubah
const PREFIX = 'hantu-dilarang-parkir-';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // tanpa huruf dan angka yang mirip
export const CODE_LENGTH = 5;
const PING_EVERY = 1000, SILENCE = 6000, JOIN_LIMIT = 15000, RETRY = 2500;

export const cleanCode = (text) => String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
export const inviteLink = (code) => `${location.origin}${location.pathname}?room=${code}`;
const pick = (n) => Array.from(crypto.getRandomValues(new Uint32Array(n)), (v) => ALPHABET[v % ALPHABET.length]).join('');

// Tanda pengenal per tab, supaya pemain yang memuat ulang halaman bisa merebut kembali tempatnya.
function seatToken() {
  try {
    const old = sessionStorage.getItem('seat');
    if (old) return old;
    const made = pick(16);
    sessionStorage.setItem('seat', made);
    return made;
  } catch { return pick(16); }
}

// on: { waiting(code), open(), lost(), message(msg), ping(ms), fail(text) }
export class Network {
  constructor(on) {
    this.on = on; this.peer = null; this.conn = null; this.role = null; this.code = '';
    this.live = false; this.closed = false; this.seat = null; this.timers = new Set();
  }

  async host() { this.role = 'host'; this.code = pick(CODE_LENGTH); await this.open(PREFIX + this.code); }
  async join(code) {
    this.role = 'guest'; this.code = code; this.token = seatToken();
    this.deadline = setTimeout(() => this.fail('Tidak bisa tersambung ke lawan. Coba lagi atau ganti jaringan.'), JOIN_LIMIT);
    await this.open();
  }

  async open(id) {
    let Peer;
    try { ({ Peer } = await import('peerjs')); } catch { return this.fail('Modul online gagal dimuat. Periksa koneksi internet.'); }
    if (this.closed) return;
    const peer = this.peer = id ? new Peer(id) : new Peer();
    peer.on('open', () => {
      if (this.closed || peer !== this.peer) return;
      if (this.role === 'guest') this.dial();
      else if (!this.live) this.on.waiting(this.code);
    });
    peer.on('connection', (conn) => this.greet(conn));
    peer.on('error', (err) => this.trouble(err, peer));
    if (this.timers.size) return;
    this.every(PING_EVERY, () => this.beat());
    this.every(RETRY, () => this.recover());
  }
  every(ms, fn) { this.timers.add(setInterval(fn, ms)); }

  // Host: terima satu lawan. Tamu lama boleh menggantikan sambungannya sendiri.
  greet(conn) {
    const { v, token } = conn.metadata || {};
    conn.on('open', () => {
      if (this.closed) return conn.close();
      const refuse = v !== VERSION ? 'version' : this.seat && this.seat !== token ? 'full' : '';
      if (refuse || this.role !== 'host') { conn.send({ t: 'refused', why: refuse || 'full' }); return setTimeout(() => conn.close(), 500); }
      this.seat = token;
      this.adopt(conn);
    });
  }
  // Kosongkan kursi lawan agar orang lain bisa bergabung.
  release() { this.seat = null; this.drop(); }

  dial() {
    if (this.closed || this.live || !this.peer || this.peer.disconnected) return;
    this.trial?.close();
    const conn = this.trial = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json', metadata: { v: VERSION, token: this.token } });
    conn?.on('open', () => { if (conn === this.trial) { this.trial = null; this.adopt(conn); } });
  }

  adopt(conn) {
    const old = this.conn;
    this.conn = conn; this.live = true; this.heard = this.lastBeat = performance.now();
    old?.close();
    clearTimeout(this.deadline);
    conn.on('data', (msg) => { if (conn === this.conn) this.receive(msg); });
    conn.on('close', () => { if (conn === this.conn) this.drop(); });
    // tamu menunggu pesan pertama host, karena host masih bisa menolak
    if (this.role === 'host') { this.send({ t: 'welcome' }); this.on.open(); }
  }

  receive(msg) {
    if (!msg || typeof msg !== 'object') return;
    this.heard = performance.now();
    if (msg.t === 'ping') return this.send({ t: 'pong', s: msg.s });
    if (msg.t === 'pong') return this.on.ping(Math.max(0, Math.round(performance.now() - msg.s)) || 0);
    if (msg.t === 'refused') return this.fail(msg.why === 'version' ? 'Versi game berbeda. Muat ulang halaman di kedua perangkat.' : 'Room ini sudah berisi dua pemain.');
    if (msg.t === 'welcome') return this.on.open();
    this.on.message(msg);
  }

  send(msg) {
    if (!this.live || !this.conn?.open) return;
    try { this.conn.send(msg); } catch { this.drop(); }
  }

  beat() {
    const now = performance.now(), slept = now - (this.lastBeat || now) > 3000;
    this.lastBeat = now;
    if (!this.live) return;
    if (slept) this.heard = now; // tab ini yang tertidur, bukan lawan yang hilang
    if (now - this.heard > SILENCE) return this.drop();
    this.send({ t: 'ping', s: now });
  }

  drop() {
    const { conn } = this, was = this.live;
    this.conn = null; this.live = false;
    conn?.close();
    if (was && !this.closed) this.on.lost();
  }

  // Sambungkan lagi ke server perantara, dan bagi tamu juga ke host.
  recover() {
    const { peer } = this;
    if (this.closed || !peer) return;
    if (peer.destroyed) { if (!this.live) this.open(this.role === 'host' ? PREFIX + this.code : undefined); }
    else if (peer.disconnected) peer.reconnect();
    else if (this.role === 'guest' && !this.live) this.dial();
  }

  trouble(err, peer) {
    if (this.closed || peer !== this.peer) return;
    const ready = this.role === 'host' ? this.seat : this.token && this.heard; // sudah pernah tersambung
    if (err.type === 'browser-incompatible') return this.fail('Browser ini tidak mendukung permainan online (WebRTC).');
    if (ready) return; // recover() terus mencoba
    if (err.type === 'unavailable-id' && this.role === 'host' && !this.announced) { this.code = pick(CODE_LENGTH); peer.destroy(); return this.open(PREFIX + this.code); }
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
    this.live = false; this.conn = this.peer = null;
    setTimeout(() => peer?.destroy(), 200); // beri waktu pesan terakhir terkirim
  }
}
