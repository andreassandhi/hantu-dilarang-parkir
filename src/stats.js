// Statistik main: hitungan global lewat Abacus (https://abacus.jasoncameron.dev), waktu main
// terakhir dan cadangan di localStorage. Semua kegagalan jaringan atau penyimpanan ditelan di sini,
// jadi game tetap berjalan tanpa internet.

// Ganti salah satunya untuk memulai hitungan dari nol. Angkanya terbuka untuk umum.
export const COUNTER_NAMESPACE = 'hantu-dilarang-parkir';
export const COUNTER_KEY = 'total-plays';
const API = 'https://abacus.jasoncameron.dev';
const TIMEOUT = 4000; // milidetik
const STORE = 'hantu-dilarang-parkir:stats';

// Percobaan di komputer sendiri memakai hitungan terpisah agar tidak menggelembungkan angka asli.
const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const KEY = local ? `${COUNTER_KEY}-dev` : COUNTER_KEY;

const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
let memory = {}; // dipakai bila localStorage diblokir
let latest = 0; // hanya jawaban dari permintaan terbaru yang disimpan

function load() {
  let s = memory;
  try { s = JSON.parse(localStorage.getItem(STORE)) || memory; } catch { /* diblokir atau rusak */ }
  return {
    totalPlays: count(s.totalPlays) ?? 0, // dimainkan di perangkat ini
    globalPlays: count(s.globalPlays), // null = belum pernah terbaca
    lastPlayedAt: Number.isNaN(Date.parse(s.lastPlayedAt)) ? null : s.lastPlayedAt,
    lastMatch: s.lastMatch ?? null,
  };
}
function save(patch) {
  memory = { ...load(), ...patch };
  try { localStorage.setItem(STORE, JSON.stringify(memory)); } catch { /* diblokir atau penuh */ }
  return memory;
}

// action: 'get' membaca, 'hit' menambah satu. Mengembalikan angka, atau null bila gagal.
async function ask(action) {
  if (navigator.onLine === false) return null;
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), TIMEOUT);
  try {
    const res = await fetch(`${API}/${action}/${COUNTER_NAMESPACE}/${KEY}`, { signal: stop.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: action === 'hit' });
    if (res.status === 404 && action === 'get') return 0; // hitungan baru dibuat saat main pertama
    return res.ok ? count((await res.json()).value) : null;
  } catch { return null; } finally { clearTimeout(timer); }
}
async function refresh(action) {
  const turn = ++latest, n = await ask(action);
  if (n !== null && turn === latest) save({ globalPlays: n });
  return load();
}

// Angka tersimpan, langsung tersedia tanpa menunggu jaringan.
export const cachedStats = load;
export const getPlayStats = () => refresh('get');

// match: id pertandingan online. Tamu yang memuat ulang halaman masuk lagi ke pertandingan
// yang sama, jadi tidak dihitung dua kali.
export function recordGameStart(match = null) {
  const s = load();
  if (match !== null && match === s.lastMatch) return Promise.resolve(s);
  save({ totalPlays: s.totalPlays + 1, lastPlayedAt: new Date().toISOString(), lastMatch: match ?? s.lastMatch });
  return refresh('hit');
}

const part = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export function formatWib(iso) {
  const p = Object.fromEntries(part.formatToParts(new Date(iso)).map(({ type, value }) => [type, value]));
  return `${p.day} ${p.month} ${p.year}, ${p.hour}.${p.minute} WIB`;
}
