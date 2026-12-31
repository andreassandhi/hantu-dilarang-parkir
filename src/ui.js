import { UNITS, UNIT_ORDER, USTAD, NIGHTS, LEVELS, GHOSTS, COUNTRIES, SUMMONS, SUMMON_ORDER, STAGES, ROLES, AURA, FURY, waveSize } from './config.js';
import { Lobby } from './lobby.js';
import { cachedStats, getPlayStats, recordGameStart, formatWib } from './stats.js';
import { starsOf, countStars, unlocked, angkerOpen, wonAngker, endlessOpen, endlessBest, recordNight, recordEndless } from './progress.js';
import { wetonOf } from './weton.js';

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
    this.stage = null; // null = mode klasik, angka = stage Mode Penyerang, objek = online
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
    SUMMON_ORDER.forEach((t, i) => {
      const d = GHOSTS[t], s = SUMMONS[t], b = document.createElement('button');
      const role = `${s.role}. ${d.origin === 'SEA' ? 'Kebal Ustad, rawan Biksu' : 'Rawan doa Ustad, aman dari Biksu'}`;
      b.className = 'card'; b.type = 'button'; b.title = `${d.name} [${d.country}]: ${role} (tombol ${i + 1})`;
      b.setAttribute('aria-label', `${d.name}, ${d.origin}, biaya ${s.cost}. ${role}`);
      b.innerHTML = `<img alt="" src="${thumbs[t]}"><i class="origin ${d.origin}">${d.origin}</i><span class="name">${d.name}</span><span class="cost">${s.cost}</span><span class="cool"></span>`;
      b.addEventListener('click', () => game.select(t));
      b.addEventListener('pointerenter', () => this.showRole(t));
      b.addEventListener('pointerleave', () => this.showRole(game.selected));
      $('summons').append(b);
      this.cards[t] = b;
    });
    STAGES.forEach((s, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'stage';
      b.innerHTML = `<b>${i + 1}. ${s.name}</b>`; b.title = s.hint;
      b.setAttribute('aria-label', `Stage ${i + 1}: ${s.name}. ${s.hint}`);
      b.addEventListener('click', () => this.begin(i));
      $('stages').append(b);
    });
    this.buildMap();
    $('play').addEventListener('click', () => this.begin(null));
    $('again').addEventListener('click', () => { if (this.stage?.duel) { this.audio.click(); this.lobby.ready(); } else this.begin(this.stage); });
    $('next').addEventListener('click', () => this.begin(this.stage?.night >= 0 ? this.nextNight() : this.stage + 1));
    for (const id of ['toMenu', 'quit']) $(id).addEventListener('click', () => this.openMenu());
    for (const id of ['aura', 'fury']) $(id).addEventListener('click', () => game.offense?.cast?.());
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
    this.lobby = new Lobby(this, game);
    this.paintMute();
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if ($('hud').hidden) return; // jangan mengganggu ketikan kode room
      const k = e.key.toLowerCase();
      if (!$('ghosts').hidden) { if (k === 'escape' || k === 'p') this.closeInfo(); return; }
      if (k >= '1' && k <= '9') { if (this.deck()[k - 1]) game.select(this.deck()[k - 1]); }
      else if (k === ' ') { if (game.offense?.cast) { e.preventDefault(); game.offense.cast(); } }
      else if (k === 's') game.toggleShovel();
      else if (k === 'r') game.resetCamera();
      else if (k === 'm') this.toggleMute();
      else if (k === 'p') game.setPaused(!game.paused);
      else if (k === 'escape') game.selected || game.shovel ? game.clearSelection() : game.setPaused(!game.paused);
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) game.setPaused(true); });
    $('menu').hidden = false;
    $('loading').remove();
    this.loadStats();
  }

  deck() { return this.game.offense?.deck || (this.game.attacking ? SUMMON_ORDER : this.game.night.units); }
  begin(stage) {
    this.audio.unlock(); this.audio.click();
    this.stage = stage;
    $('menu').hidden = $('map').hidden = $('end').hidden = $('paused').hidden = true; $('hud').hidden = false;
    this.game.start(stage);
    // satu-satunya pintu masuk permainan: tombol mulai, Main Lagi, stage, dan pertandingan online
    recordGameStart(stage?.match).then((s) => this.paintStats(s));
  }

  // ---------- Peta stage kampanye ----------
  buildMap() {
    this.level = 'normal';
    NIGHTS.forEach(({ name }, i) => {
      const li = document.createElement('li'), b = document.createElement('button');
      b.type = 'button'; b.innerHTML = `<b>${i + 1}</b><span>${name}</span><i></i>`;
      b.addEventListener('click', () => { this.audio.click(); this.pickNight(i); });
      li.append(b); $('path').append(li);
    });
    $('campaign').addEventListener('click', () => { this.audio.unlock(); this.openMap(); });
    $('mapBack').addEventListener('click', () => { this.audio.click(); $('map').hidden = true; $('menu').hidden = false; });
    $('toMap').addEventListener('click', () => { this.openMenu(); this.openMap(); });
    for (const [key, l] of Object.entries(LEVELS)) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.level = key; b.textContent = l.name;
      b.addEventListener('click', () => { this.audio.click(); this.level = key; this.pickNight(this.picked); });
      $('levels').append(b);
    }
    $('mapStart').addEventListener('click', () => this.begin({ night: this.picked, level: this.level }));
    $('endless').addEventListener('click', () => this.begin({ endless: true }));
    this.paintCampaign();
  }
  nextNight() {
    const night = this.stage.night + 1;
    return { night, level: this.stage.level === 'angker' && !angkerOpen(starsOf()[night]) ? 'normal' : this.stage.level };
  }
  paintCampaign() {
    const w = wetonOf();
    $('weton').textContent = `${w.name}: malam ${GHOSTS[w.leader].name}`;
    const stars = starsOf(), got = stars.reduce((a, b) => a + countStars(b), 0);
    $('campaignInfo').textContent = got ? `${got} dari ${NIGHTS.length * 3} bintang` : 'Mulai dari Stage 1';
  }
  openMap() {
    this.audio.click();
    const stars = starsOf(), open = NIGHTS.map((_, i) => unlocked(i, stars));
    [...$('path').children].forEach((li, i) => {
      const n = countStars(stars[i]), b = li.firstElementChild, hard = wonAngker(stars[i]);
      li.className = !open[i] ? 'locked' : n ? 'done' : 'open';
      li.classList.toggle('angker', hard);
      b.lastElementChild.textContent = !open[i] ? 'Terkunci' : '★'.repeat(n) + '☆'.repeat(3 - n);
      b.setAttribute('aria-label', `Stage ${i + 1}, ${b.children[1].textContent}, ${open[i] ? `${n} dari 3 bintang${hard ? ', menang di Angker' : ''}` : 'terkunci'}`);
    });
    const free = endlessOpen(stars), best = endlessBest();
    $('endless').disabled = !free;
    $('endlessInfo').textContent = !free ? `Terbuka setelah menang di Stage ${NIGHTS.length}` : best ? `Rekor: wave ${best}` : 'Belum ada rekor';
    // langsung menunjuk stage terbuka yang belum dimenangkan
    const next = open.findIndex((ok, i) => ok && !(stars[i] & 1));
    this.pickNight(next < 0 ? NIGHTS.length - 1 : next);
    $('menu').hidden = true; $('map').hidden = false;
  }
  pickNight(i) {
    const n = NIGHTS[i], stars = starsOf(), open = unlocked(i, stars), hard = open && angkerOpen(stars[i]);
    if (this.level === 'angker' && !hard) this.level = 'normal';
    for (const b of $('levels').children) {
      b.disabled = !open || (b.dataset.level === 'angker' && !hard);
      b.setAttribute('aria-pressed', b.dataset.level === this.level);
    }
    $('levelInfo').textContent = !open ? '' : LEVELS[this.level].info || (hard ? 'Aturan asli stage ini.' : 'Menang di Normal untuk membuka Angker.');
    [...$('path').children].forEach((li, k) => li.firstElementChild.setAttribute('aria-pressed', k === i));
    this.picked = i;
    $('mapTitle').textContent = `Stage ${i + 1}: ${n.name}`;
    $('mapInfo').textContent = open ? `Baru: ${n.fresh}. ${n.waves.length} wave${n.king ? ' lalu boss' : ''}.` : `Menangkan Stage ${i} dulu untuk membukanya.`;
    this.paintGoals($('mapGoals'), n, stars[i]);
    $('mapStart').disabled = !open;
  }
  paintGoals(list, n, bits) {
    list.hidden = false;
    list.innerHTML = ['Menang', ...n.goals.map((g) => g.text)].map((t, k) => `<li class="${bits & (1 << k) ? 'got' : ''}"><i aria-hidden="true">${bits & (1 << k) ? '★' : '☆'}</i>${t}</li>`).join('');
  }

  // ---------- Statistik di Menu Utama ----------
  loadStats() {
    this.paintStats(cachedStats(), true);
    getPlayStats().then((s) => this.paintStats(s));
  }
  paintStats({ globalPlays: all, totalPlays, lastPlayedAt }, loading = false) {
    const n = (x) => x.toLocaleString('id-ID');
    $('plays').textContent = all !== null ? `Dimainkan: ${n(all)} kali` : loading ? 'Dimainkan: ...' : `Dimainkan di perangkat ini: ${n(totalPlays)} kali`;
    $('lastPlayed').textContent = `Terakhir dimainkan: ${lastPlayedAt ? formatWib(lastPlayedAt) : 'belum pernah'}`;
  }
  openMenu() {
    this.audio.click();
    this.lobby.leave(); this.connection('');
    this.game.toMenu();
    this.reset(this.game);
    $('end').hidden = $('paused').hidden = $('hud').hidden = true; $('menu').hidden = false;
    this.paintCampaign();
    this.loadStats();
  }
  showRole(t) {
    const d = SUMMONS[t];
    $('role').textContent = d ? `${GHOSTS[t].name} [${GHOSTS[t].origin}]: ${d.role}. ${GHOSTS[t].origin === 'SEA' ? 'Kebal Ustad, rawan Biksu.' : 'Rawan doa Ustad.'}` : '';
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
    if (this.stage?.duel) { $('ghosts').hidden = false; return; } // permainan online tetap berjalan
    this.resumeAfterInfo = !this.game.paused;
    this.game.setPaused(true);
    $('paused').hidden = true; $('ghosts').hidden = false;
    $('infoClose').focus();
  }
  closeInfo() {
    this.audio.click();
    $('ghosts').hidden = true;
    if (this.stage?.duel) return;
    if (this.resumeAfterInfo) this.game.setPaused(false); else $('paused').hidden = false;
  }

  // ---------- Teks melayang yang mengikuti hantu ----------
  addFloat(ghost, html, cls, life, rise = 0) {
    if (this.floating.length > 30) this.floating.splice(Math.max(0, this.floating.findIndex((f) => f.life < Infinity)), 1)[0].el.remove();
    const el = document.createElement('div');
    el.className = `float ${cls}`; el.innerHTML = html;
    $('floats').append(el);
    this.floating.push({ ghost, el, life, age: 0, rise });
  }
  label(g) { this.addFloat(g, `${flag(g.def.country)} ${g.def.name} [${g.def.country}]`, 'tag', 5); }
  // label tetap untuk hantu yang sudah berevolusi, menggantikan label sebelumnya
  evolved(g) {
    this.floating = this.floating.filter((f) => f.ghost !== g || f.rise || f.el.remove());
    this.addFloat(g, `${flag(g.def.country)} ${g.def.name} Lv.${g.tier} <b>${'★'.repeat(g.tier)}</b>`, `tag tier${g.tier}`, Infinity);
  }
  shrug(g, text) { this.addFloat(g, text, 'shrug', 1.1, 46); }
  guards(g) {
    $('biksu').hidden = !g.biksu;
    $('biksu').textContent = g.leadsBiksu ? 'Biksu [SEA - Tarik Garis]' : g.offense.partner ? 'Biksu P2 [SEA]' : 'Biksu [SEA]';
    this.ustad(g.ustad);
  }
  floats(game, dt) {
    // badge P2 di atas Biksu selama dikendalikan Pemain 2
    const p2 = !!game.biksu && !!game.offense?.partner;
    if (p2 === $('p2').hidden) $('p2').hidden = !p2;
    if (p2) { const p = game.screenPoint(game.biksu); $('p2').style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`; }
    this.floating = this.floating.filter((f) => {
      f.age += dt;
      const dead = f.age >= f.life || (f.rise === 0 && (f.ghost.dying || f.ghost.gone));
      if (dead) { f.el.remove(); return false; }
      const p = game.screenPoint(f.ghost), k = f.life < Infinity ? f.age / f.life : 0;
      f.el.style.transform = `translate(${p.x.toFixed(1)}px, ${(p.y - f.rise * k - (f.rise ? 24 : 0)).toFixed(1)}px) translate(-50%, -100%)`;
      f.el.style.opacity = Math.min(1, (1 - k) * 4);
      return true;
    });
  }

  // ---------- Dipanggil oleh Game ----------
  selection(g) {
    for (const t in this.cards) { this.cards[t].classList.toggle('on', g.selected === t); this.cards[t].setAttribute('aria-pressed', g.selected === t); }
    this.showRole(g.selected);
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
    if (g.offense) {
      if (bump) $('energy').animate([{ transform: 'scale(1.14)' }, { transform: 'none' }], { duration: 220 });
      return this.tick(g);
    }
    $('wave').textContent = g.wave < 0 ? 'Persiapan' : g.night.endless ? `Wave ${g.wave + 1}, rekor ${endlessBest()}` : g.king?.phase > 1 ? 'Lawan Raja Hantu' : `Wave ${g.wave + 1} dari ${g.waves.length}`;
    $('fill').style.width = `${(g.killed / g.total) * 100}%`;
    $('bar').setAttribute('aria-valuenow', Math.round((g.killed / g.total) * 100));
    if (bump) $('energy').animate([{ transform: 'scale(1.14)' }, { transform: 'none' }], { duration: 220 });
    this.tick(g);
  }
  tick(g) {
    const energy = Math.floor(g.energy), defs = g.attacking ? SUMMONS : UNITS;
    if (energy !== this.lastEnergy) { this.lastEnergy = energy; $('amount').textContent = energy; }
    for (const t of this.deck()) {
      const c = this.cards[t];
      c.classList.toggle('poor', g.energy < defs[t].cost);
      c.lastElementChild.style.transform = `scaleY(${g.cooldowns[t] / defs[t].cooldown})`;
    }
    const boss = g.boss && !g.boss.gone ? g.boss : null;
    if ($('boss').hidden === !!boss) $('boss').hidden = !boss;
    if (boss) { this.write('bossName', boss.title || `${boss.def.name} Lv.${boss.tier}`); $('bossFill').style.width = `${(Math.max(0, boss.hp) / boss.def.hp) * 100}%`; }
    if (!g.offense) return;
    // teks hanya ditulis saat berubah agar tidak memicu tata letak tiap bingkai
    const { seal, fog } = g.offense, line = `Segel Raja Hantu ${Math.ceil(seal.hp)}/${seal.max}`, smoke = g.offense.incense, mist = `Kabut malam: ${Math.ceil(fog)}${smoke ? `, kemenyan: ${smoke.gain ? `+${Math.round(smoke.gain)}` : 'habis'}` : ''}`;
    if (line !== this.lastSeal) { this.lastSeal = line; $('wave').textContent = line; $('fill').style.width = `${(seal.hp / seal.max) * 100}%`; $('bar').setAttribute('aria-valuenow', Math.round((seal.hp / seal.max) * 100)); }
    if (mist !== this.lastMist) { this.lastMist = mist; $('fog').textContent = mist; }
    const o = g.offense;
    if (!o.link) return;
    if (o.mode === 'race') this.write('race', `Kerusakan: Lokal ${Math.round(o.damage.ghost_id)} | SEA ${Math.round(o.damage.ghost_sea)}`);
    if (o.solo) this.fury(o);
    if (o.monk && o.part === 'biksu') this.monk(g, o);
    const { prep, left } = o, s = Math.ceil(prep || left), time = prep ? `Bersiap ${s}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    if (time !== this.lastTime) { this.lastTime = time; $('clock').textContent = time; $('clock').classList.toggle('late', !prep && s <= 30); }
  }
  write(id, text) { if ($(id).textContent !== text) $(id).textContent = text; }
  // Kemampuan pamungkas pihak yang sendirian; pemain lain melihat isinya sebagai peringatan.
  fury(o) {
    const el = $('fury'), full = o.fury >= 100, text = `${FURY[o.solo].name}: ${o.rage > 0 ? `${Math.ceil(o.rage)} dtk` : full ? (o.part === o.solo ? 'siap (Spasi)' : 'siap') : `${Math.floor(o.fury)}%`}`;
    if (el.firstChild.textContent !== text) el.firstChild.textContent = text;
    el.classList.toggle('full', full || o.rage > 0);
    el.lastChild.style.transform = `scaleX(${o.fury / 100})`;
  }
  // HUD Biksu: target terkunci dan jeda Aura Penenang.
  monk(g, o) {
    const t = g.biksu?.target, near = g.ghosts.some((x) => !x.dying && x.def.origin === 'SEA');
    this.write('target', t ? `Mengunci ${t.def.name}, jalur ${t.row + 1}${o.wish ? '' : `, HP ${o.aimHp}%`}` : near ? 'Tarik garis dari Biksu ke hantu [SEA]' : 'Belum ada hantu [SEA]');
    $('target').classList.toggle('locked', !!t);
    $('aura').classList.toggle('poor', o.aura > 0);
    this.write('auraTime', o.aura > 0.7 ? `${Math.ceil(o.aura)} dtk` : 'Spasi');
    $('auraCool').style.transform = `scaleX(${Math.min(1, o.aura / AURA.cooldown)})`;
  }
  // Status Pemain 2 dan 3 di layar Penjaga.
  crew(list) {
    $('crew').hidden = !list.length;
    list.forEach((c, i) => {
      const el = $('crew').children[i];
      el.dataset.role = c.role; el.className = c.on ? 'on' : '';
      el.textContent = `P${i + 2} ${ROLES[c.role].name}: ${c.on ? 'siap' : c.wait ? 'terputus' : 'kosong'}`;
    });
  }
  crewPing(role, ms) {
    for (const el of $('crew').children) if (el.dataset.role === role) el.title = `Ping ${ms} ms`;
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
  reset(game) {
    const offense = game.attacking, duel = !!game.offense?.link, monk = game.deckBelow && !offense, deck = this.deck();
    this.lastEnergy = this.lastSeal = this.lastMist = this.lastTime = null;
    $('hud').classList.toggle('seal', !!game.offense);
    $('clock').hidden = $('ping').hidden = !duel;
    $('race').hidden = game.offense?.mode !== 'race';
    $('fury').hidden = !game.offense?.solo; $('fury').disabled = game.offense?.part !== game.offense?.solo;
    $('monk').hidden = $('target').hidden = !monk; $('energy').hidden = monk;
    $('hud').classList.toggle('monk', monk);
    for (const t of SUMMON_ORDER) this.cards[t].hidden = !!offense && !deck.includes(t);
    for (const t of UNIT_ORDER) this.cards[t].hidden = !game.night.units.includes(t);
    $('bar').querySelectorAll('i').forEach((m) => m.remove());
    let sum = 0;
    for (const w of game.waves.slice(0, -1)) {
      const mark = document.createElement('i');
      mark.style.left = `${((sum += waveSize(w)) / game.total) * 100}%`;
      $('bar').append(mark);
    }
    $('boss').hidden = true;
    $('hud').classList.toggle('offense', offense);
    $('cards').hidden = $('shovel').hidden = offense || monk; $('summons').hidden = $('fog').hidden = !offense;
    $('energy').title = offense ? 'Energi Mistis' : 'Energi Melati';
    $('bar').setAttribute('aria-label', offense ? 'Kekuatan segel' : 'Hantu diusir');
    this.floating.splice(0).forEach((f) => f.el.remove()); this.notices.length = 0; this.showNotice(); $('ustad').hidden = $('biksu').hidden = true;
  }
  ustad(u) {
    const el = $('ustad'), next = u.level < (this.game.offense?.stage.ustadMax ?? USTAD.levels.length) && USTAD.levels[u.level];
    el.hidden = false;
    // sejak Biksu hadir, badge menonjolkan pembagian tugas kedua penjaga
    if (this.game.deckBelow) { el.textContent = `Ustad Lv. ${u.level} [ID]`; el.title = 'Mendoakan hantu lokal'; return; }
    el.textContent = this.game.biksu ? `Ustad Lv. ${u.level} [Lokal]` : `Ustad Lv. ${u.level} | Hantu Didoakan: ${u.prayedCount}`;
    el.title = `${u.prayedCount} hantu didoakan. ${next ? `Level ${u.level + 1} setelah ${next.need} hantu` : 'Level tertinggi'}`;
    el.animate([{ transform: 'scale(1.1)' }, { transform: 'none' }], { duration: 260 });
  }
  paused(p) {
    $('paused').hidden = !p;
    $('pauseText').textContent = this.stage?.duel ? this.lobby.pausedBy : '';
  }
  // Pesan sambungan. Teks kosong = pulih. soft = permainan tetap berjalan.
  connection(text, soft = false) {
    $('link').hidden = !text; $('linkText').textContent = text;
    $('link').classList.toggle('soft', soft);
    $('resume').hidden = !!text && !soft;
  }
  rematch(text) { $('again').disabled = !this.lobby.connected || this.lobby.mine; $('rematch').textContent = text; }
  abandoned(text) {
    $('paused').hidden = $('next').hidden = $('endGoals').hidden = $('toMap').hidden = true;
    $('endTitle').textContent = 'Pertandingan berhenti'; $('endText').textContent = text;
    $('end').classList.remove('lost');
    this.rematch('');
    $('end').hidden = false;
  }
  end(won, g) {
    const o = g.offense, duel = !!o?.link, level = this.stage?.night;
    $('endGoals').hidden = $('toMap').hidden = true;
    $('again').disabled = false; $('rematch').textContent = '';
    $('next').hidden = !(!duel && won && (o ? o.index < STAGES.length - 1 : level < NIGHTS.length - 1));
    if (duel) this.endDuel(o, won);
    else if (o) {
      $('endTitle').textContent = won ? 'Raja Hantu bebas!' : 'Energi Mistis habis';
      $('endText').textContent = won ? `Segel pecah setelah ${o.sent} hantu dikirim. Halaman Pak Ustad kini milik kalian.` : `Segel masih tersisa ${Math.ceil(o.seal.hp)} dari ${o.seal.max}. Coba jalur lain, atau pancing Biksu dengan hantu murah.`;
    } else if (level >= 0) this.endNight(won, g, level, this.stage.level);
    else if (g.night.endless) this.endEndless(g);
    else this.endClassic(won, g);
    $('end').classList.toggle('lost', !won);
    setTimeout(() => { if (g.state === 'won' || g.state === 'lost') $('end').hidden = false; }, o?.finale ? 200 : 900);
  }
  endDuel({ reason, role, part, mode, seal, sent, leader, damage, stage }, won) {
    const host = role === 'host', guard = host || part === 'biksu', yay = mode === 'coop' ? 'Kalian menang!' : 'Kamu menang!';
    if (reason !== 'seal') {
      const why = reason === 'dry' ? 'Energi Mistis habis' : `Waktu ${stage.time / 60} menit habis`;
      $('endTitle').textContent = guard ? 'Segel selamat!' : 'Segel masih utuh';
      $('endText').textContent = `${why}, segel tersisa ${Math.ceil(seal.hp)} dari ${seal.max}. ${guard ? yay : 'Penjaga menang.'}`;
      return;
    }
    const by = ROLES[leader]?.name || 'Panglima Hantu';
    $('endTitle').textContent = guard ? 'Raja Hantu lepas!' : won ? 'Raja Hantu bebas!' : 'Raja Hantu direbut!';
    if (guard) $('endText').textContent = mode === 'race' ? `${by} merusak segel paling banyak dan menang.` : `${by} memecahkan segel sebelum waktu habis dan menang.`;
    else if (mode === 'race') $('endText').textContent = `${won ? 'Kamu menang' : `${by} menang`}! Nilai kerusakan segel: Lokal ${Math.round(damage.ghost_id)}, Asia Tenggara ${Math.round(damage.ghost_sea)}, termasuk bonus ${stage.bonus} untuk serangan terakhir.`;
    else $('endText').textContent = `Kamu menang! Segel pecah setelah ${sent} hantu dikirim.`;
  }
  reached(wave) { recordEndless(wave); }
  endEndless(g) {
    $('toMap').hidden = false;
    $('endTitle').textContent = `Bertahan sampai wave ${g.wave + 1}`;
    $('endText').textContent = `${g.killed} hantu diusir. ${g.wave + 1 >= endlessBest() ? 'Ini rekor terjauhmu.' : `Rekormu wave ${endlessBest()}.`}`;
  }
  endNight(won, g, i, level = 'normal') {
    const n = NIGHTS[i], bits = won ? recordNight(i, g.result, level) : 0, lost = g.result.lost;
    $('toMap').hidden = false;
    this.paintGoals($('endGoals'), n, bits);
    $('endTitle').textContent = won ? (n.king ? 'Raja Hantu tumbang!' : `Stage ${i + 1} selesai${level === 'normal' ? '' : ` di ${LEVELS[level].name}`}!`) : 'Rumah kemasukan hantu';
    $('endText').textContent = won ? `${g.killed} hantu diusir, ${lost ? `${lost} tanaman hancur` : 'semua tanaman selamat'}.${n.king ? ' Kampung kembali tenang, dan Malam Tanpa Akhir terbuka di peta.' : ''}${level === 'santai' ? ' Santai hanya memberi bintang pertama.' : ''}` : `Kamu mengusir ${g.killed} dari ${g.total} hantu. Coba susun pertahanan yang lain.`;
  }
  endClassic(won, g) {
    $('endTitle').textContent = won ? 'Subuh telah tiba' : 'Rumah kemasukan hantu';
    $('endText').textContent = won ? `Kampung aman. ${g.killed} hantu berhasil diusir malam ini, ${g.ustad?.prayedCount ?? 0} di antaranya didoakan Ustad.` : `Kamu mengusir ${g.killed} dari ${g.total} hantu. Coba susun pertahanan yang lain.`;
  }
}
