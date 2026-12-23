import { UNITS, UNIT_ORDER, WAVES, USTAD, GHOSTS, COUNTRIES, waveSize } from './config.js';

const $ = (id) => document.getElementById(id);

// Bendera digambar sebagai SVG karena Windows tidak menampilkan emoji bendera.
const stripes = (list) => { let y = 0; return list.map(([c, h]) => { const r = `<rect y="${y}" width="36" height="${h + 0.2}" fill="${c}"/>`; y += h; return r; }).join(''); };
const FLAGS = {
  ID: stripes([['#c8202c', 12], ['#f4f1ea', 12]]),
  TH: stripes([['#a51931', 4], ['#f4f1ea', 4], ['#2d2a4a', 8], ['#f4f1ea', 4], ['#a51931', 4]]),
  PH: `${stripes([['#1f4aa8', 12], ['#c8202c', 12]])}<path d="M0 0 20.8 12 0 24z" fill="#f4f1ea"/><circle cx="7" cy="12" r="3" fill="#f2c230"/>`,
  VN: '<rect width="36" height="24" fill="#d0202a"/><path d="M18 5l1.65 5.08h5.34l-4.32 3.14 1.65 5.08L18 15.16l-4.32 3.14 1.65-5.08-4.32-3.14h5.34z" fill="#f8d030"/>',
  MY: `${stripes(Array.from({ length: 14 }, (_, i) => [i % 2 ? '#f4f1ea' : '#c8202c', 24 / 14]))}<rect width="18" height="13.7" fill="#1c2a6b"/><circle cx="7.5" cy="6.9" r="4.6" fill="#f2c230"/><circle cx="9" cy="6.9" r="3.9" fill="#1c2a6b"/><circle cx="13" cy="6.9" r="2" fill="#f2c230"/>`,
};
const flag = (c) => `<svg class="flag" viewBox="0 0 36 24" role="img" aria-label="${COUNTRIES[c]}">${FLAGS[c]}</svg>`;

export class UI {
  constructor(audio) {
    this.audio = audio;
    this.cards = {};
    this.lastEnergy = null;
    this.notices = [];
    this.floating = [];
  }

  build(game, thumbs) {
    this.game = game;
    UNIT_ORDER.forEach((t, i) => {
      const d = UNITS[t], b = document.createElement('button');
      b.className = 'card'; b.type = 'button'; b.title = `${d.name}: ${d.info} (tombol ${i + 1})`;
      b.setAttribute('aria-label', `${d.name}, biaya ${d.cost}. ${d.info}`);
      b.innerHTML = `<img alt="" src="${thumbs[t]}"><span class="name">${d.name}</span><span class="cost">${d.cost}</span><span class="cool"></span>`;
      b.addEventListener('click', () => game.select(t));
      $('cards').append(b);
      this.cards[t] = b;
    });
    WAVES.slice(1).forEach((_, i) => {
      const mark = document.createElement('i');
      mark.style.left = `${(WAVES.slice(0, i + 1).reduce((a, w) => a + waveSize(w), 0) / game.total) * 100}%`;
      $('bar').append(mark);
    });
    const start = () => { this.audio.unlock(); this.audio.click(); $('menu').hidden = $('end').hidden = true; $('hud').hidden = false; game.start(); };
    $('play').addEventListener('click', start);
    $('again').addEventListener('click', start);
    $('shovel').addEventListener('click', () => game.toggleShovel());
    $('pause').addEventListener('click', () => { this.audio.click(); game.setPaused(!game.paused); });
    $('resume').addEventListener('click', () => { this.audio.click(); game.setPaused(false); });
    this.buildInfo(thumbs);
    for (const id of ['info', 'infoPause']) $(id).addEventListener('click', () => this.openInfo());
    $('infoClose').addEventListener('click', () => this.closeInfo());
    $('reset').addEventListener('click', () => { this.audio.click(); game.resetCamera(); });
    $('mute').addEventListener('click', () => this.toggleMute());
    $('debug').addEventListener('click', () => this.toggleDebug());
    // tombol tidak menyimpan fokus, supaya spasi/enter tidak menekan ulang kartu
    $('hud').addEventListener('pointerup', () => document.activeElement?.blur());
    $('notice').addEventListener('animationend', () => { this.notices.shift(); this.showNotice(); });
    this.paintMute();
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (!$('ghosts').hidden) { if (k === 'escape' || k === 'p') this.closeInfo(); return; }
      if (k >= '1' && k <= '5') game.select(UNIT_ORDER[k - 1]);
      else if (k === 's') game.toggleShovel();
      else if (k === 'r') game.resetCamera();
      else if (k === 'm') this.toggleMute();
      else if (k === 'p') game.setPaused(!game.paused);
      else if (k === 'escape') game.selected || game.shovel ? game.clearSelection() : game.setPaused(!game.paused);
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) game.setPaused(true); });
    $('menu').hidden = false;
    $('loading').remove();
  }

  toggleMute() { this.audio.unlock(); this.audio.setMuted(!this.audio.muted); this.paintMute(); this.audio.click(); }
  paintMute() { $('mute').textContent = this.audio.muted ? 'Suara: mati' : 'Suara: nyala'; $('mute').setAttribute('aria-pressed', this.audio.muted); }
  toggleDebug() {
    this.audio.click();
    this.game.setDebugCamera(!this.game.debugCamera);
    $('debug').textContent = this.game.debugCamera ? 'Kamera: bebas' : 'Kamera: terkunci';
    $('debug').setAttribute('aria-pressed', this.game.debugCamera);
  }

  buildInfo(thumbs) {
    for (const [origin, id] of [['ID', 'listLocal'], ['SEA', 'listForeign']]) {
      $(id).innerHTML = Object.entries(GHOSTS).filter(([, d]) => d.origin === origin).map(([t, d]) => `<li><img alt="" src="${thumbs[t]}"><div><b>${d.name}</b><span>${flag(d.country)} ${COUNTRIES[d.country]}, HP ${d.hp}</span><span>${d.info}</span></div></li>`).join('');
    }
  }
  openInfo() {
    this.audio.click();
    this.resumeAfterInfo = !this.game.paused;
    this.game.setPaused(true);
    $('paused').hidden = true; $('ghosts').hidden = false;
    $('infoClose').focus();
  }
  closeInfo() {
    this.audio.click();
    $('ghosts').hidden = true;
    if (this.resumeAfterInfo) this.game.setPaused(false); else $('paused').hidden = false;
  }

  // ---------- Teks melayang yang mengikuti hantu ----------
  addFloat(ghost, html, cls, life, rise = 0) {
    if (this.floating.length > 30) this.floating.shift().el.remove();
    const el = document.createElement('div');
    el.className = `float ${cls}`; el.innerHTML = html;
    $('floats').append(el);
    this.floating.push({ ghost, el, life, age: 0, rise });
  }
  label(g) { this.addFloat(g, `${flag(g.def.country)} ${g.def.name} [${g.def.country}]`, 'tag', 5); }
  shrug(g, text) { this.addFloat(g, text, 'shrug', 1.1, 46); }
  guards(g) { $('biksu').hidden = false; this.ustad(g.ustad); }
  floats(game, dt) {
    this.floating = this.floating.filter((f) => {
      f.age += dt;
      const dead = f.age >= f.life || (f.rise === 0 && f.ghost.dying);
      if (dead) { f.el.remove(); return false; }
      const p = game.screenPoint(f.ghost), k = f.age / f.life;
      f.el.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y - f.rise * k - (f.rise ? 24 : 0)).toFixed(1)}px) translate(-50%, -100%)`;
      f.el.style.opacity = Math.min(1, (1 - k) * 4);
      return true;
    });
  }

  // ---------- Dipanggil oleh Game ----------
  selection(g) {
    for (const t of UNIT_ORDER) { this.cards[t]?.classList.toggle('on', g.selected === t); this.cards[t]?.setAttribute('aria-pressed', g.selected === t); }
    $('shovel').classList.toggle('on', g.shovel);
    $('shovel').setAttribute('aria-pressed', g.shovel);
  }
  deny(type, text) {
    const c = this.cards[type];
    c?.animate([{ transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'none' }], { duration: 90, iterations: 2 });
    $('hint').textContent = text;
    $('hint').classList.add('show');
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => $('hint').classList.remove('show'), 1400);
  }
  hud(g, bump) {
    $('wave').textContent = g.wave < 0 ? 'Persiapan' : `Wave ${g.wave + 1} dari ${WAVES.length}`;
    $('fill').style.width = `${(g.killed / g.total) * 100}%`;
    $('bar').setAttribute('aria-valuenow', Math.round((g.killed / g.total) * 100));
    if (bump) $('energy').animate([{ transform: 'scale(1.14)' }, { transform: 'none' }], { duration: 220 });
    this.tick(g);
  }
  tick(g) {
    if (g.energy !== this.lastEnergy) { this.lastEnergy = g.energy; $('amount').textContent = g.energy; }
    for (const t of UNIT_ORDER) {
      const c = this.cards[t];
      c.classList.toggle('poor', g.energy < UNITS[t].cost);
      c.lastElementChild.style.transform = `scaleY(${g.cooldowns[t] / UNITS[t].cooldown})`;
    }
  }
  // Notifikasi mengantre supaya pesan wave dan pesan Ustad tidak saling menimpa.
  notice(title, sub, urgent = false) {
    if (urgent) this.notices.length = 0;
    this.notices.push([title, sub, urgent]);
    if (this.notices.length === 1) this.showNotice();
  }
  showNotice() {
    const n = $('notice'), next = this.notices[0];
    n.classList.remove('show');
    if (!next) return;
    [$('noticeTitle').textContent, $('noticeSub').textContent] = next;
    n.classList.toggle('urgent', next[2]);
    void n.offsetWidth; n.classList.add('show');
  }
  reset() { this.floating.splice(0).forEach((f) => f.el.remove()); this.notices.length = 0; this.showNotice(); $('ustad').hidden = $('biksu').hidden = true; }
  ustad(u) {
    const el = $('ustad'), next = USTAD.levels[u.level];
    el.hidden = false;
    // sejak Biksu hadir, badge menonjolkan pembagian tugas kedua penjaga
    el.textContent = this.game.biksu ? `Ustad Lv. ${u.level} [Lokal]` : `Ustad Lv. ${u.level} | Hantu Didoakan: ${u.prayedCount}`;
    el.title = `${u.prayedCount} hantu didoakan. ${next ? `Level ${u.level + 1} setelah ${next.need} hantu` : 'Level tertinggi'}`;
    el.animate([{ transform: 'scale(1.1)' }, { transform: 'none' }], { duration: 260 });
  }
  paused(p) { $('paused').hidden = !p; }
  end(won, g) {
    $('endTitle').textContent = won ? 'Subuh telah tiba' : 'Rumah kemasukan hantu';
    $('endText').textContent = won ? `Kampung aman. ${g.killed} hantu berhasil diusir malam ini, ${g.ustad?.prayedCount ?? 0} di antaranya didoakan Ustad.` : `Kamu mengusir ${g.killed} dari ${g.total} hantu. Coba susun pertahanan yang lain.`;
    $('end').classList.toggle('lost', !won);
    setTimeout(() => { if (g.state !== 'playing') $('end').hidden = false; }, 900);
  }
}
