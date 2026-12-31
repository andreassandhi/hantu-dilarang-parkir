// Synthesizer Web Audio: semua suara dibuat dari osilator dan noise, tanpa file audio.
const KEY = 'jaga-malam-mute';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.last = {};
    try { this.muted = localStorage.getItem(KEY) === '1'; } catch { /* storage diblokir */ }
  }

  // Dipanggil dari gestur pengguna pertama (kebijakan autoplay browser).
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      // musik berhenti saat tab disembunyikan dan lanjut saat dibuka lagi
      document.addEventListener('visibilitychange', () => { document.hidden ? this.ctx.suspend() : this.ctx.resume().catch(() => {}); });
      this.build();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  build() {
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.7;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.startAmbience();
  }

  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem(KEY, m ? '1' : '0'); } catch { /* storage diblokir */ }
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.7, this.ctx.currentTime, 0.03);
  }

  // Batasi suara sejenis agar banyak tembakan bersamaan tidak menumpuk.
  ready(id, gap) {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return false;
    const t = this.ctx.currentTime;
    if (t - (this.last[id] ?? -9) < gap) return false;
    this.last[id] = t;
    return true;
  }

  env(gain, t, dur, attack = 0.005) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.master);
    return g;
  }

  tone(f0, f1, dur, gain, type = 'sine', delay = 0, attack) {
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    o.connect(this.env(gain, t, dur, attack));
    o.start(t); o.stop(t + dur + 0.02);
  }

  hiss(type, f0, f1, dur, gain, q = 1, delay = 0) {
    const t = this.ctx.currentTime + delay, s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter();
    s.buffer = this.noiseBuf;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    s.connect(f).connect(this.env(gain, t, dur));
    s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }

  click() { if (this.ready('click', 0.03)) this.tone(620, 420, 0.07, 0.18, 'triangle'); }
  deny() { if (this.ready('deny', 0.1)) this.tone(170, 120, 0.18, 0.2, 'square'); }
  plant() { if (this.ready('plant', 0.03)) { this.tone(180, 70, 0.16, 0.4); this.hiss('lowpass', 900, 200, 0.16, 0.3); } }
  dig() { if (this.ready('dig', 0.03)) this.hiss('bandpass', 700, 1800, 0.2, 0.4, 2); }
  collect() {
    // tiga nada slendro seperti petikan gamelan
    if (this.ready('collect', 0.04)) [784, 1046, 1175].forEach((f, i) => this.tone(f, f * 0.995, 0.4, 0.14, 'sine', i * 0.055));
  }
  bamboo() { if (this.ready('bamboo', 0.06)) { this.tone(520, 210, 0.09, 0.2, 'triangle'); this.hiss('bandpass', 2200, 900, 0.08, 0.16, 3); } }
  splash() { if (this.ready('splash', 0.07)) { this.hiss('bandpass', 900, 2600, 0.2, 0.2, 1.5); this.tone(340, 760, 0.12, 0.1); } }
  hit() { if (this.ready('hit', 0.07)) { this.tone(260, 130, 0.13, 0.16, 'sawtooth'); this.hiss('lowpass', 1200, 300, 0.08, 0.16); } }
  chew() { if (this.ready('chew', 0.25)) this.hiss('bandpass', 420, 240, 0.1, 0.28, 2); }
  ghostDie() { if (this.ready('die', 0.08)) { this.tone(520, 90, 0.7, 0.13, 'triangle', 0, 0.04); this.tone(534, 84, 0.75, 0.1, 'sine', 0, 0.05); } }
  // Api Doa Ustad: kobaran pendek dengan sisa nada lonceng
  pray() {
    if (!this.ready('pray', 0.09)) return;
    this.hiss('bandpass', 380, 1700, 0.32, 0.26, 0.9); this.hiss('lowpass', 900, 200, 0.42, 0.2);
    this.tone(150, 70, 0.26, 0.13, 'triangle'); this.tone(880, 876, 0.5, 0.04, 'sine', 0.04, 0.02);
  }
  bless() { if (this.ready('bless', 0.1)) [659, 880, 1318].forEach((f, i) => this.tone(f, f, 1.1, 0.07, 'sine', i * 0.11, 0.04)); }
  // doa memantul: "bonk" tumpul lalu nada bertanya "hah?"
  bonk() {
    if (!this.ready('bonk', 0.3)) return;
    this.tone(230, 88, 0.16, 0.34, 'triangle'); this.hiss('lowpass', 600, 180, 0.07, 0.25);
    this.tone(300, 290, 0.11, 0.07, 'square', 0.2, 0.02); this.tone(330, 510, 0.2, 0.07, 'square', 0.33, 0.02);
  }
  sizzle() { if (this.ready('sizzle', 0.35)) { this.hiss('bandpass', 2600, 5200, 0.45, 0.09, 0.8); this.hiss('lowpass', 500, 160, 0.3, 0.12); } }
  creak() {
    // derit kayu: gigi gergaji rendah yang tersendat
    if (this.ready('creak', 0.5)) [[92, 128, 0], [118, 84, 0.17], [76, 104, 0.32]].forEach(([a, b, d]) => this.tone(a, b, 0.17, 0.09, 'sawtooth', d, 0.03));
  }
  // Mode Penyerang: bisikan naik saat hantu dipanggil
  summon() {
    if (!this.ready('summon', 0.12)) return;
    this.tone(98, 196, 0.7, 0.15, 'triangle', 0, 0.12); this.tone(147, 311, 0.75, 0.07, 'sine', 0.05, 0.2);
    this.hiss('bandpass', 500, 2400, 0.6, 0.08, 2.5);
  }
  // segel retak: denting kaca tak beraturan di atas dentum pendek
  crack(big = false) {
    if (!this.ready('crack', big ? 0 : 0.42)) return;
    const n = big ? 9 : 3;
    for (let i = 0; i < n; i++) { const f = 1500 + Math.random() * 2200; this.tone(f, f * 0.93, 0.22, 0.05, 'triangle', i * (big ? 0.12 : 0.035)); }
    this.tone(150, 62, 0.22, big ? 0.36 : 0.2); this.hiss('highpass', 3200, 5200, 0.12, 0.09);
  }
  // bedug: tiga pukulan kulit besar yang makin rapat
  bedug() { if (this.ready('bedug', 0.5)) for (const d of [0, 0.32, 0.54]) { this.tone(96, 44, 0.75, 0.5, 'sine', d); this.tone(180, 70, 0.14, 0.2, 'triangle', d); } }
  slam() { if (this.ready('slam', 0.2)) { this.tone(110, 28, 0.7, 0.5); this.hiss('lowpass', 700, 90, 0.5, 0.4); } }
  // Raja Hantu bebas: ledakan kaca, gong besar, lalu paduan nada yang naik
  freedom() {
    if (!this.ready('freedom', 1)) return;
    this.hiss('highpass', 5200, 1400, 0.9, 0.24); this.tone(120, 30, 1.4, 0.5);
    this.tone(73.4, 73, 4.2, 0.22, 'sine', 0, 0.02); this.tone(110.5, 110, 3.8, 0.13, 'triangle', 0, 0.03);
    [[146.8, 0.25], [220, 0.6], [293.7, 0.95], [311.1, 1.3], [440, 1.65], [587.3, 2]].forEach(([f, d]) => { this.tone(f, f, 2.6 - d * 0.4, 0.085, 'sawtooth', d, 0.18); this.tone(f * 2, f * 2.004, 2.4 - d * 0.4, 0.04, 'sine', d, 0.2); });
  }
  // gong meditasi: parsial tak selaras dengan peluruhan panjang
  gong(high = false) {
    if (!this.ready('gong', 0.25)) return;
    const f = high ? 392 : 131, d = high ? 1.8 : 3.6, v = high ? 0.6 : 1;
    [[1, 0.24], [1.48, 0.1], [2.02, 0.12], [2.76, 0.06], [4.1, 0.03]].forEach(([m, g], i) => this.tone(f * m, f * m * 0.992, d / (1 + i * 0.35), g * v, 'sine', 0, 0.015));
  }
  // dua hantu melebur: bas lembut yang naik, lebih dalam untuk tingkat 3
  evolve(tier) {
    if (!this.ready('evolve', 0.18)) return;
    const f = tier > 2 ? 49 : 65;
    this.tone(f, f * 3, 0.75, 0.34, 'sine', 0, 0.1); this.tone(f * 2.01, f * 6, 0.8, 0.1, 'triangle', 0.04, 0.15);
    this.hiss('bandpass', 260, 1500, 0.6, 0.08, 2);
    this.tone(f * 6, f * 5.94, 0.9, 0.07, 'sine', 0.55, 0.03); if (tier > 2) this.tone(f * 9, f * 8.95, 1.1, 0.05, 'sine', 0.66, 0.03);
  }
  // Tali Cahaya mengikat: tali ditarik kencang, lalu dengung lonceng halus
  bind() {
    if (!this.ready('bind', 0.2)) return;
    this.tone(170, 640, 0.22, 0.11, 'sawtooth', 0, 0.08); this.hiss('bandpass', 700, 3200, 0.22, 0.12, 3);
    [[1, 0.13], [2.01, 0.07], [2.97, 0.04]].forEach(([m, g], i) => this.tone(523 * m, 519 * m, 1.7 - i * 0.4, g, 'sine', 0.2, 0.012));
    this.tone(131, 130, 1.5, 0.08, 'triangle', 0.2, 0.05);
  }
  levelUp() {
    if (!this.ready('levelUp', 0.5)) return;
    [[262, 392, 523], [294, 440, 587], [392, 587, 784, 1175]].forEach((chord, i) => chord.forEach((f) => this.tone(f, f, i === 2 ? 2 : 0.7, 0.08, 'triangle', i * 0.26, 0.06)));
  }
  fuse() { if (this.ready('fuse', 0.1)) this.hiss('highpass', 3500, 6000, 1.0, 0.1); }
  explode() {
    if (!this.ready('explode', 0.05)) return;
    this.tone(130, 28, 0.7, 0.9);
    this.hiss('lowpass', 3800, 90, 0.9, 0.9);
    for (let i = 0; i < 6; i++) this.hiss('highpass', 2000, 3000, 0.04, 0.3, 1, 0.1 + Math.random() * 0.45);
  }
  wave() {
    // kentongan ronda
    if (this.ready('wave', 0.5)) [0, 0.18, 0.36, 0.72, 0.9].forEach((d) => { this.tone(430, 390, 0.13, 0.4, 'triangle', d); this.tone(870, 800, 0.06, 0.12, 'square', d); });
  }
  win() { if (this.ready('win', 1)) [523, 587, 698, 784, 932, 1046].forEach((f, i) => this.tone(f, f, 0.6, 0.18, 'triangle', i * 0.13)); }
  lose() {
    if (!this.ready('lose', 1)) return;
    [392, 370, 311, 233].forEach((f, i) => this.tone(f, f * 0.94, 0.8, 0.2, 'sawtooth', i * 0.32, 0.05));
    this.tone(900, 340, 1.8, 0.08, 'sine', 0.5, 0.3);
  }

  // ---------- Suasana malam ----------
  // Hujan: desis berulang yang naik dan turun halus, berbunyi hanya di stage hujan.
  rain(on) {
    if (!this.ctx || (!on && !this.rainGain)) return;
    if (!this.rainGain) {
      const g = this.rainGain = this.ctx.createGain(); g.gain.value = 0; g.connect(this.master);
      for (const [type, f, rate, level] of [['lowpass', 900, 0.7, 0.5], ['bandpass', 4200, 1, 0.3]]) {
        const s = this.ctx.createBufferSource(), q = this.ctx.createBiquadFilter(), k = this.ctx.createGain();
        s.buffer = this.noiseBuf; s.loop = true; s.playbackRate.value = rate;
        q.type = type; q.frequency.value = f; q.Q.value = 0.5; k.gain.value = level;
        s.connect(q).connect(k).connect(g); s.start();
      }
    }
    this.rainGain.gain.setTargetAtTime(on ? 0.14 : 0, this.ctx.currentTime, 0.8);
  }

  startAmbience() {
    const { ctx } = this;
    // gema panjang dari noise yang meluruh, memberi kesan halaman luas dan kosong
    const len = ctx.sampleRate * 3.5, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = ir;
    const wet = ctx.createGain(), dark = ctx.createBiquadFilter();
    wet.gain.value = 0.5; dark.type = 'lowpass'; dark.frequency.value = 2400;
    this.reverb.connect(dark).connect(wet).connect(this.master);
    this.music = ctx.createGain();
    this.music.connect(this.master); this.music.connect(this.reverb);

    // angin pelan
    const wind = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    wind.buffer = this.noiseBuf; wind.loop = true;
    f.type = 'lowpass'; f.frequency.value = 260; g.gain.value = 0.032;
    wind.connect(f).connect(g).connect(this.master);
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    lfo.frequency.value = 0.09; depth.gain.value = 0.016;
    lfo.connect(depth).connect(g.gain);
    wind.start(); lfo.start();

    // dengung rendah yang mengalun naik-turun (D dan A, sedikit sumbang)
    const pad = ctx.createBiquadFilter(), swell = ctx.createGain(), slow = ctx.createOscillator(), amt = ctx.createGain();
    pad.type = 'lowpass'; pad.frequency.value = 320; swell.gain.value = 0.021;
    slow.frequency.value = 0.055; amt.gain.value = 0.01;
    slow.connect(amt).connect(swell.gain); slow.start();
    for (const hz of [73.4, 73.9, 110, 110.6, 146.8]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz; o.connect(pad); o.start(); }
    pad.connect(swell).connect(this.music);

    this.phrase = 0;
    this.nextPhrase = ctx.currentTime + 1.5;
    this.nextCricket = ctx.currentTime + 5;
    this.scheduleAmbience();
    this.timer = setInterval(() => this.scheduleAmbience(), 500);
  }

  // Menjadwalkan nada sedikit di depan jam audio, sehingga tempo tetap stabil.
  scheduleAmbience(ahead = 1.5) {
    const until = this.ctx.currentTime + ahead;
    while (this.nextPhrase < until) this.nextPhrase += this.playPhrase(this.nextPhrase);
    while (this.nextCricket < until) { this.cricket(this.nextCricket); this.nextCricket += 9 + Math.random() * 13; }
  }

  // Melodi asli bertangga nada pelog: D, Es, F, A, Bes. Angka = [indeks nada, ketukan], null = diam.
  playPhrase(t0) {
    const scale = [220, 233.1, 293.7, 311.1, 349.2, 440, 466.2, 587.3], beat = 1.2;
    const phrases = [
      [[5, 2], [6, 1], [5, 3], [4, 1], [3, 1], [2, 4], [null, 2]],
      [[2, 1], [3, 1], [4, 2], [3, 1], [2, 1], [1, 2], [0, 4], [null, 2]],
      [[7, 3], [6, 1], [5, 2], [4, 1], [5, 1], [3, 4], [null, 2]],
      [[4, 1.5], [3, 0.5], [2, 2], [0, 2], [1, 1], [2, 5], [null, 4]],
    ];
    const notes = phrases[this.phrase++ % phrases.length];
    let t = t0;
    for (const [i, beats] of notes) {
      if (i !== null) this.suling(scale[i], t + Math.random() * 0.05, beats * beat);
      t += beats * beat;
    }
    // bilah gamelan jarang-jarang di bawah melodi
    const bars = [146.8, 220, 174.6, 233.1];
    for (let b = 0, k = 0; t0 + b * beat < t - beat; b += 2, k++) this.gender(bars[k % bars.length], t0 + b * beat, k % 4 ? 0.028 : 0.045);
    return t - t0;
  }

  suling(freq, t, dur) {
    const { ctx } = this, out = ctx.createGain(), vib = ctx.createOscillator(), depth = ctx.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.066, t + Math.min(0.35, dur * 0.4));
    out.gain.setTargetAtTime(0.045, t + dur * 0.5, dur * 0.25);
    out.gain.setTargetAtTime(0, t + dur * 0.92, 0.16);
    out.connect(this.music);
    // vibrato baru terasa di ujung nada panjang
    vib.frequency.value = 4.6;
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(freq * 0.011, t + Math.min(dur, 1.6));
    vib.connect(depth);
    const end = t + dur + 1;
    for (const [m, type, v] of [[1, 'sine', 1], [1, 'triangle', 0.25], [2, 'sine', 0.12]]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; g.gain.value = v;
      o.frequency.setValueAtTime(freq * m * 0.965, t); // nada meluncur naik dari bawah
      o.frequency.exponentialRampToValueAtTime(freq * m, t + 0.16);
      depth.connect(o.frequency);
      o.connect(g).connect(out); o.start(t); o.stop(end);
    }
    const breath = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), bg = ctx.createGain();
    breath.buffer = this.noiseBuf; breath.loop = true;
    bp.type = 'bandpass'; bp.frequency.value = freq * 3; bp.Q.value = 1.5; bg.gain.value = 0.1;
    breath.connect(bp).connect(bg).connect(out);
    breath.start(t, Math.random()); breath.stop(end);
    vib.start(t); vib.stop(end);
  }

  gender(freq, t, gain) {
    for (const [m, v, d] of [[1, 1, 4.2], [1.006, 0.6, 4], [2.76, 0.16, 1.4]]) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.frequency.value = freq * m;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain * v, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(this.music); o.start(t); o.stop(t + d + 0.05);
    }
  }

  // Seekor jangkrik jauh: beberapa derik pendek, lalu sunyi lama.
  cricket(t) {
    const { ctx } = this, o = ctx.createOscillator(), g = ctx.createGain(), pan = ctx.createStereoPanner();
    const n = 3 + Math.floor(Math.random() * 3);
    o.frequency.value = 4100 + Math.random() * 500;
    pan.pan.value = Math.random() * 1.6 - 0.8;
    g.gain.setValueAtTime(0, t);
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) {
      const s = t + i * 0.42 + j * 0.045;
      g.gain.linearRampToValueAtTime(0.009, s + 0.012);
      g.gain.linearRampToValueAtTime(0, s + 0.034);
      g.gain.setValueAtTime(0, s + 0.044);
    }
    o.connect(g).connect(pan); pan.connect(this.master); pan.connect(this.reverb);
    o.start(t); o.stop(t + n * 0.42 + 0.2);
  }
}
