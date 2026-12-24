// Kemajuan kampanye di perangkat ini. Tiap stage menyimpan hasil sebagai bit: 1 = menang,
// 2 dan 4 = dua target tambahan, 8 = menang di Angker, 16 = baru menang di Santai.
// Bintang dari beberapa percobaan digabung.
import { NIGHTS } from './config.js';

const STORE = 'hantu-dilarang-parkir:nights', RECORD = 'hantu-dilarang-parkir:endless';
let memory = [], best = 0; // dipakai bila localStorage diblokir

function load() {
  try { const s = JSON.parse(localStorage.getItem(STORE)); if (Array.isArray(s)) memory = s; } catch { /* diblokir atau rusak */ }
  return NIGHTS.map((_, i) => (Number.isInteger(memory[i]) ? memory[i] & 31 : 0));
}
export const starsOf = load;
export const countStars = (bits) => (bits & 1) + ((bits >> 1) & 1) + ((bits >> 2) & 1);
export const unlocked = (i, stars = load()) => i === 0 || !!(stars[i - 1] & 1);
export const angkerOpen = (bits) => (bits & 17) === 1;
export const wonAngker = (bits) => !!(bits & 8);
export const endlessOpen = (stars = load()) => !!(stars[NIGHTS.length - 1] & 1);

// result: { lost, petasan, melati } dari permainan yang dimenangkan. Mengembalikan bintang yang diraih kali ini.
export function recordNight(i, result, level = 'normal') {
  const easy = level === 'santai';
  const got = easy ? 1 : NIGHTS[i].goals.reduce((bits, g, n) => bits | (result[g.kind] <= g.max ? 2 << n : 0), 1);
  const all = load(), before = all[i];
  if (!easy) all[i] = (before | got) & ~16;
  else if (!(before & 1)) all[i] = 17;
  if (level === 'angker') all[i] |= 8;
  memory = all;
  try { localStorage.setItem(STORE, JSON.stringify(all)); } catch { /* diblokir atau penuh */ }
  return got;
}

// Wave terjauh di Malam Tanpa Akhir.
export function endlessBest() {
  try { const n = Number(localStorage.getItem(RECORD)); if (Number.isInteger(n) && n > best) best = n; } catch { /* diblokir */ }
  return best;
}
export function recordEndless(wave) {
  if (wave <= endlessBest()) return;
  best = wave;
  try { localStorage.setItem(RECORD, String(wave)); } catch { /* diblokir atau penuh */ }
}
