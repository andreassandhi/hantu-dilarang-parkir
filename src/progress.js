// Kemajuan kampanye di perangkat ini. Tiap stage menyimpan bintang yang pernah diraih sebagai bit:
// 1 = menang, 2 dan 4 = dua target tambahan. Bintang dari beberapa percobaan digabung.
import { NIGHTS } from './config.js';

const STORE = 'hantu-dilarang-parkir:nights';
let memory = []; // dipakai bila localStorage diblokir

function load() {
  try { const s = JSON.parse(localStorage.getItem(STORE)); if (Array.isArray(s)) memory = s; } catch { /* diblokir atau rusak */ }
  return NIGHTS.map((_, i) => (Number.isInteger(memory[i]) ? memory[i] & 7 : 0));
}
export const starsOf = load;
export const countStars = (bits) => (bits & 1) + ((bits >> 1) & 1) + ((bits >> 2) & 1);
export const unlocked = (i, stars = load()) => i === 0 || !!(stars[i - 1] & 1);

// result: { lost, petasan } dari permainan yang dimenangkan. Mengembalikan bit yang diraih kali ini.
export function recordNight(i, result) {
  const got = NIGHTS[i].goals.reduce((bits, g, n) => bits | (result[g.kind] <= g.max ? 2 << n : 0), 1);
  const all = load();
  all[i] |= got; memory = all;
  try { localStorage.setItem(STORE, JSON.stringify(all)); } catch { /* diblokir atau penuh */ }
  return got;
}
