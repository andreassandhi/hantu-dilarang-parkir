// Tema harian Main Cepat dari kalender Jawa: pasaran memilih hantu pemimpin, hari memilih
// pendampingnya, jadi ada 35 malam berbeda. Pasangan hantunya karangan game ini, bukan primbon.
import { GHOSTS, QUICK } from './config.js';

const DAYS = [['Minggu', 'tuyul'], ['Senin', 'kolorijo'], ['Selasa', 'banaspati'], ['Rabu', 'palasik'], ['Kamis', 'lampor'], ['Jumat', 'kuntilanak'], ['Sabtu', 'genderuwo']];
const MARKET = [['Legi', 'pocong'], ['Pahing', 'banaspati'], ['Pon', 'tuyul'], ['Wage', 'lampor'], ['Kliwon', 'kuntilanak']];
const ANCHOR = Date.UTC(1945, 7, 17) / 864e5; // Jumat Legi
const DUSK = 18; // hari Jawa berganti saat magrib, jadi Kamis malam sudah terhitung malam Jumat

export function wetonOf(now = new Date()) {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getHours() >= DUSK ? 1 : 0));
  const n = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5 - ANCHOR;
  const [day, second] = DAYS[date.getDay()], [market, leader] = MARKET[((n % 5) + 5) % 5];
  return {
    name: `${day} ${market}`, leader, mate: second === leader ? 'genderuwo' : second,
    sacred: market === 'Kliwon' && (day === 'Jumat' || day === 'Selasa'), // malam keramat: berkabut
  };
}

// Hantu lokal di wave 2 ke atas ditukar dengan pemimpin dan pendamping bernilai HP setara;
// wave pembuka dan hantu Asia Tenggara tetap.
export function dailyNight(now) {
  const w = wetonOf(now), hp = (t) => GHOSTS[t].hp, last = QUICK.waves.length - 1;
  const waves = QUICK.waves.map((wave, i) => {
    if (!i) return wave;
    const locals = Object.entries(wave.list).filter(([t]) => GHOSTS[t].origin === 'ID');
    let budget = locals.reduce((sum, [t, n]) => sum + n * hp(t), 0);
    const list = { ...wave.list }, boss = [...wave.boss];
    for (const [t] of locals) delete list[t];
    if (i === last) { boss.unshift(`${w.leader}:3`); budget -= hp(w.leader) * 4; }
    const add = (t, share) => { const n = Math.max(1, Math.round((budget * share) / hp(t))); list[t] = (list[t] || 0) + n; };
    add(w.leader, 0.4); add(w.mate, 0.2);
    for (const [t, n] of locals) { const k = Math.round(n * 0.4 * (budget / locals.reduce((s, [q, m]) => s + m * hp(q), 0))); if (k) list[t] = (list[t] || 0) + k; }
    return { ...wave, list, boss, title: i === 2 ? `Malam ${w.name}` : wave.title };
  });
  return { ...QUICK, weton: w, fog: w.sacred, waves };
}
