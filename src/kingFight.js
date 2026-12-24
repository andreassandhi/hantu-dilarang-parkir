// Boss Stage 10. Fase 1: Raja Hantu terkurung dan segelnya retak tiap wave. Fase 2: ia bangkit,
// berpindah jalur, dan memukul area 3x3. Fase 3: berperisai sampai Tali Biksu dan Api Doa bertemu.
import * as THREE from 'three';
import { createGhostKingSealModel } from './models.js';
import { KING, ROWS, TILE, HOUSE_X, colToX, rowToZ } from './config.js';

const { sin, min, max, abs, random, PI } = Math;
const v = new THREE.Vector3();
const pick = (list) => list[Math.floor(random() * list.length)];

export class KingFight {
  constructor(game) {
    this.game = game; this.phase = 1; this.over = false; this.body = null;
    this.wait = 0; this.break = 0; this.flash = 0; this.shake = 0; this.cracks = 0;
    this.slam = null; this.rest = 2; this.shift = KING.shift; this.call = 4; this.rage = 0; this.open = 0; this.age = 0; this.told = 0;
    const seal = this.seal = createGhostKingSealModel();
    seal.position.set(KING.x, 0, 0); seal.scale.setScalar(0.92);
    game.dynamic.add(seal);
    // tanda merah di petak yang akan dipukul
    this.mark = new THREE.Mesh(new THREE.PlaneGeometry(TILE * 3, TILE * 3).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ color: 0xff2a14, transparent: true, opacity: 0, depthWrite: false }));
    this.mark.visible = false; game.dynamic.add(this.mark);
  }

  // Dipanggil tiap wave dimulai: retakan pertama di wave 2, kedua di wave 3.
  crack(wave) {
    if (!wave) return;
    this.cracks = wave; this.flash = 1.6; this.shake = 1;
    this.game.fx.sealChip(v.set(KING.x, 1.6, 0)); this.game.fx.shake = 0.35;
    this.game.audio.crack();
  }

  lamp(light, time) {
    const g = this.body, loose = this.phase > 1;
    light.position.set(loose && g ? g.x - 0.8 : KING.x - 1, 2.2, loose && g ? g.z + 1 : 1);
    light.color.set(loose ? 0xa65cff : 0x7dffb0);
    light.distance = 8; light.intensity = this.over ? 0 : loose ? 14 + sin(time * 5) * 2 : 5 + sin(time * 2.2) + this.flash * 6;
  }

  update(dt) {
    const { game } = this, { parts } = this.seal.userData, t = game.time;
    this.flash = max(0, this.flash - dt * 2); this.shake = max(0, this.shake - dt * 2);
    if (this.phase === 1) {
      const j = this.shake * 0.05 + this.break * 0.05;
      parts.cage.position.set(sin(t * 61) * j, 0, sin(t * 47 + 1) * j);
      parts.king.position.y = 0.62 + sin(t * 1.4) * 0.05;
      parts.king.rotation.y = -0.6 + sin(t * 0.6) * 0.25;
      parts.runeA.rotation.y += dt * (0.7 + this.cracks); parts.runeB.rotation.y -= dt * (0.5 + this.cracks);
      parts.glass.material.emissiveIntensity = 0.32 + this.flash * 0.6;
      parts.rune.material.emissiveIntensity = 2.6 + this.flash * 2;
      parts.crackA.visible = this.cracks > 0; parts.crackB.visible = this.cracks > 1;
      if (game.wave < game.waves.length - 1 || game.queue.length) return;
      // segel pecah setelah pengawalnya habis, atau setelah beberapa saat
      this.wait += dt;
      if (!this.break && (this.wait > 14 || !game.ghosts.some((g) => !g.dying))) { this.break = 0.001; game.audio.crack(true); }
      if (this.break) { this.break += dt; if (this.break > 1.3) this.rise(); }
      return;
    }
    if (this.over || this.body.dying) return;
    this.call -= dt;
    if (this.call <= 0) {
      this.call = KING.call * game.level.gap;
      const rows = [0, 1, 2, 3, 4].filter((r) => r !== this.body.row);
      for (let i = 0; i < 2; i++) { game.total++; game.spawnGhost(pick(KING.guards), rows.splice(Math.floor(random() * rows.length), 1)[0]); }
    }
  }

  rise() {
    const { game } = this, { parts } = this.seal.userData;
    this.phase = 2;
    parts.cage.visible = parts.king.visible = false;
    game.fx.sealBreak(v.set(KING.x, 1.7, 0));
    game.audio.freedom();
    const g = this.body = game.boss = game.spawnGhost('raja', 2);
    g.x = KING.x; g.obj.position.x = g.x; g.title = 'Raja Hantu';
    game.hooks.notice('Raja Hantu Bangkit!', 'Ia berpindah jalur. Jangan menumpuk tanaman di petak merah', true);
    game.hooks.hud(game);
  }

  // Perisai fase 3: hanya terbuka sesaat setelah Api Doa mengenai Raja yang terikat Tali Biksu.
  absorb(g, dmg, source) {
    const { game } = this;
    if (this.phase === 2) {
      if (g.hp - dmg > g.def.hp * KING.fury) return dmg;
      this.enrage(g);
      return max(0, g.hp - g.def.hp * KING.fury); // fase 3 selalu mulai dari batas yang sama
    }
    if (source === 'ustad' && this.bound(g)) {
      if (!this.open) { game.fx.deflect(v.set(g.x, 1.8, g.z)); game.audio.crack(true); game.hooks.shrug(g, 'Perisai terbuka!'); }
      this.open = KING.open;
    }
    if (this.open) return dmg;
    if (game.time - this.told > 2.5) { this.told = game.time; game.hooks.shrug(g, this.bound(g) ? 'Tunggu Api Doa!' : 'Kebal! Ikat dengan Biksu'); }
    return dmg * KING.shield;
  }
  bound(g) { const b = this.game.biksu; return b?.target === g && b.grip >= 1; }

  enrage(g) {
    const { game } = this;
    this.phase = 3; this.rage = 0; g.title = 'Raja Hantu Murka';
    g.obj.userData.parts.shield.visible = true;
    game.fx.shake = 1; game.audio.gong();
    game.hooks.notice('Raja Hantu Murka!', 'Ikat dengan garis Biksu, lalu Api Doa Ustad membuka perisainya', true);
  }

  // Hantu Lv.1 di dekatnya dipaksa berevolusi.
  inspire(g) {
    for (const q of this.game.ghosts) {
      if (q === g || q.tier > 1 || q.dying || q.gone || q.veiled || abs(q.x - g.x) > KING.aura) continue;
      const hurt = q.hp / q.def.hp;
      this.game.evolve(q, 2);
      q.hp = q.def.hp * hurt;
    }
  }

  move(g, dt) {
    const { game } = this, { parts } = g.obj.userData, t = game.time, bound = this.bound(g);
    this.age += dt; this.open = max(0, this.open - dt); this.rest = max(0, this.rest - dt);
    const up = min(1, this.age / 1.4);
    let lift = 0;
    if (up >= 1) {
      let target = null;
      for (const u of game.units) if (!u.dead && u.row === g.row && u.type !== 'petasan' && g.x - u.x < KING.reach && g.x - u.x > -0.8 && (!target || u.x > target.x)) target = u;
      if (this.slam) {
        const s = this.slam; s.t += dt;
        lift = min(1, s.t / (KING.windup * 0.8));
        this.mark.material.opacity = 0.14 + 0.3 * (s.t / KING.windup) * (0.7 + 0.3 * sin(t * 22));
        if (s.t >= KING.windup) this.strike(g, s);
      } else if (target && !this.rest) {
        this.slam = { t: 0, row: target.row, col: target.col };
        this.mark.position.set(target.x, 0.06, target.z); this.mark.visible = true;
        game.audio.creak();
      } else if (!target) g.x -= KING.speed * (this.phase === 3 ? 1.25 : 1) * (bound ? game.biksu.power.hold : 1) * TILE * dt;
      this.shift -= dt;
      if (this.shift <= 0 && !this.slam && !bound) {
        this.shift = KING.shift;
        g.row = pick([g.row - 1, g.row + 1].filter((r) => r >= 0 && r < ROWS));
        game.fx.gloom(v.set(g.x, 0.6, g.z));
      }
      if (this.phase === 3) { this.rage -= dt; if (this.rage <= 0) { this.rage = 6; this.inspire(g); } }
    }
    g.phase += dt; g.biting = false;
    g.z += (rowToZ(g.row) - g.z) * min(1, dt * 1.6);
    g.obj.position.set(g.x, 0.1 + sin(g.phase * 1.7) * 0.07 + (1 - up) * 0.8, g.z);
    parts.king.scale.setScalar(0.6 + 0.4 * up);
    parts.king.rotation.x = 0.06 + lift * -0.16 + (this.rest > KING.rest - 0.35 ? 0.35 : 0);
    parts.king.rotation.z = sin(g.phase * 1.1) * 0.04;
    parts.armL.rotation.x = parts.armR.rotation.x = -0.25 + sin(g.phase * 1.7) * 0.08 - lift * 2.5 - (1 - up) * 1.8;
    parts.eyes.material.emissiveIntensity = (this.phase === 3 ? 13 : 8) + sin(t * 6) * 1.5;
    if (parts.shield.visible) {
      const k = this.open ? 0.12 : 1;
      parts.shield.material.opacity += ((this.open ? 0.02 : 0.26) - parts.shield.material.opacity) * min(1, dt * 8);
      parts.shield.material.emissiveIntensity = (0.5 + sin(t * 4) * 0.12) * k + g.flash * 0.5 * k;
      parts.shield.rotation.y += dt * 0.8;
    }
    if (random() < dt * 14) game.fx.kingAura(v.set(g.x, 0.5 + random(), g.z));
    if (g.x < HOUSE_X) game.finish(false);
  }

  strike(g, { row, col }) {
    const { game } = this;
    this.slam = null; this.rest = KING.rest; this.mark.visible = false;
    v.set(colToX(col), 0.2, rowToZ(row));
    game.fx.slam(v); game.audio.slam();
    for (const u of [...game.units]) if (!u.dead && abs(u.row - row) <= 1 && abs(u.col - col) <= 1) { u.flash = 1; game.hurtUnit(u, KING.damage, g); }
  }

  // Raja tumbang: pasukannya ikut bubar.
  fallen(g) {
    const { game } = this;
    this.over = true; this.slam = null; this.mark.visible = false;
    g.obj.userData.parts.shield.visible = false;
    game.fx.sealBreak(v.set(g.x, 1.7, g.z)); game.audio.freedom();
    for (const q of [...game.ghosts]) if (q !== g && !q.dying && !q.gone) game.fell(q);
  }

  dispose() {
    this.game.dynamic.remove(this.seal, this.mark);
    this.seal.userData.dispose(); this.mark.geometry.dispose(); this.mark.material.dispose();
  }
}
