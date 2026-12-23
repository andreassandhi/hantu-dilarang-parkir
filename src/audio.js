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
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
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
  // doa Ustad: lonceng lembut dengan nada atas tipis
  pray() { if (this.ready('pray', 0.09)) { this.tone(880, 876, 0.7, 0.09, 'sine', 0, 0.02); this.tone(1318, 1314, 0.5, 0.045, 'sine', 0.05, 0.02); } }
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
  // gong meditasi: parsial tak selaras dengan peluruhan panjang
  gong(high = false) {
    if (!this.ready('gong', 0.25)) return;
    const f = high ? 392 : 131, d = high ? 1.8 : 3.6, v = high ? 0.6 : 1;
    [[1, 0.24], [1.48, 0.1], [2.02, 0.12], [2.76, 0.06], [4.1, 0.03]].forEach(([m, g], i) => this.tone(f * m, f * m * 0.992, d / (1 + i * 0.35), g * v, 'sine', 0, 0.015));
  }
  mantra() { if (this.ready('mantra', 0.1)) { this.tone(523, 520, 0.6, 0.08, 'sine', 0, 0.02); this.tone(262, 260, 0.7, 0.07, 'triangle', 0, 0.03); } }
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

  startAmbience() {
    const { ctx } = this, wind = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    wind.buffer = this.noiseBuf; wind.loop = true;
    f.type = 'lowpass'; f.frequency.value = 260; g.gain.value = 0.05;
    wind.connect(f).connect(g).connect(this.master);
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    lfo.frequency.value = 0.09; depth.gain.value = 0.025;
    lfo.connect(depth).connect(g.gain);
    wind.start(); lfo.start();
    // jangkrik: nada tinggi yang dipotong LFO cepat dan lambat
    for (const [freq, chirp, slow] of [[4300, 27, 0.7], [4850, 31, 0.43]]) {
      const o = ctx.createOscillator(), a = ctx.createGain(), b = ctx.createGain();
      o.frequency.value = freq; a.gain.value = 0; b.gain.value = 0;
      const l1 = ctx.createOscillator(), l2 = ctx.createOscillator(), d2 = ctx.createGain();
      l1.frequency.value = chirp; l2.frequency.value = slow; l2.type = 'square'; d2.gain.value = 0.006;
      l1.connect(a.gain); l2.connect(d2).connect(b.gain);
      o.connect(a).connect(b).connect(this.master);
      o.start(); l1.start(); l2.start();
    }
  }
}
