// Semua angka keseimbangan permainan ada di file ini.
export const ROWS = 5;
export const COLS = 9;
export const TILE = 2;
export const START_ENERGY = 150;
export const ORB_VALUE = 25;
export const SKY_ORB_INTERVAL = 8;
export const ORB_LIFETIME = 14;
export const SPAWN_X = 11.5;
export const FIRE_X = 9.3; // unit baru menembak setelah hantu masuk halaman
export const HOUSE_X = -10.2; // hantu yang melewati garis ini = kalah
export const PREP_TIME = 18;

export const colToX = (c) => (c - (COLS - 1) / 2) * TILE;
export const rowToZ = (r) => (r - (ROWS - 1) / 2) * TILE;

export const UNITS = {
  melati: { name: 'Bunga Melati', cost: 50, hp: 100, cooldown: 4, first: 5, interval: 11, info: 'Menghasilkan 25 Energi Melati' },
  bambu: { name: 'Bambu Runcing', cost: 100, hp: 120, cooldown: 4, interval: 1.4, damage: 20, info: 'Menembak lurus di barisnya' },
  bawang: { name: 'Bawang Merah', cost: 50, hp: 400, cooldown: 12, info: 'Tembok tebal penahan hantu' },
  kendi: { name: 'Kendi Tanah', cost: 150, hp: 120, cooldown: 6, interval: 1.6, damage: 15, slow: 3, info: 'Bola air yang memperlambat' },
  petasan: { name: 'Petasan Banting', cost: 150, hp: 100, cooldown: 18, fuse: 1.1, damage: 400, info: 'Meledak di area 3x3 petak' },
};
export const UNIT_ORDER = ['melati', 'bambu', 'bawang', 'kendi', 'petasan'];

// speed: petak per detik, dps: kerusakan ke unit per detik, reach: jarak serang (bawaan 1.05)
// origin 'ID' = hantu lokal, 'SEA' = hantu Asia Tenggara yang tidak paham doa Ustad
const local = { origin: 'ID', country: 'ID', immuneToUstad: false };
const foreign = (country) => ({ origin: 'SEA', country, immuneToUstad: true });
export const COUNTRIES = { ID: 'Indonesia', TH: 'Thailand', PH: 'Filipina', MY: 'Malaysia', VN: 'Vietnam' };
export const GHOSTS = {
  pocong: { ...local, name: 'Pocong', hp: 120, speed: 0.22, dps: 25, height: 2.1, info: 'Melompat pelan' },
  tuyul: { ...local, name: 'Tuyul', hp: 70, speed: 0.6, dps: 20, height: 1.2, info: 'Kecil dan sangat cepat' },
  kuntilanak: { ...local, name: 'Kuntilanak', hp: 180, speed: 0.33, dps: 32, height: 2.4, info: 'Melayang halus' },
  genderuwo: { ...local, name: 'Genderuwo', hp: 420, speed: 0.15, dps: 80, height: 3, info: 'Raksasa lambat, pukulan berat' },
  // burn: kerusakan panas per detik ke unit dalam radius heat
  banaspati: { ...local, name: 'Banaspati', hp: 140, speed: 0.5, dps: 20, height: 1.5, burn: 6, heat: 2.4, info: 'Bola api Jawa, panasnya merusak unit di dekatnya' },
  // fog: peluang meninggalkan kabut tipis saat kalah
  lampor: { ...local, name: 'Lampor', hp: 320, speed: 0.2, dps: 45, height: 1.9, fog: 0.35, info: 'Keranda terbang Jawa, lambat tapi berat' },
  kolorijo: { ...local, name: 'Kolor Ijo', hp: 280, speed: 0.42, dps: 38, height: 2, info: 'Melompati satu unit, kecuali Bawang Merah' },
  // hunt: jarak mulai mengincar Bunga Melati di baris sendiri atau sebelahnya
  palasik: { ...local, name: 'Palasik', hp: 160, speed: 0.33, dps: 30, height: 2.1, hunt: 5, info: 'Dari Sumatera Barat, mengincar Bunga Melati' },
  krasue: { ...foreign('TH'), name: 'Krasue', hp: 160, speed: 0.33, dps: 25, height: 1.9, info: 'Kepala melayang naik-turun' },
  penanggal: { ...foreign('MY'), name: 'Penanggal', hp: 140, speed: 0.42, dps: 22, height: 1.9, info: 'Melayang zigzag, cukup cepat' },
  manananggal: { ...foreign('PH'), name: 'Manananggal', hp: 240, speed: 0.5, dps: 35, height: 1.9, info: 'Terbang rendah dan cepat' },
  maenak: { ...foreign('TH'), name: 'Mae Nak', hp: 300, speed: 0.26, dps: 40, height: 2.2, reach: 2.6, info: 'Lengannya memanjang dari jauh' },
  phipop: { ...foreign('TH'), name: 'Phi Pop', hp: 180, speed: 0.48, dps: 28, height: 1.75, info: 'Berlari membungkuk, cepat' },
  aswang: { ...foreign('PH'), name: 'Aswang', hp: 260, speed: 0.62, dps: 35, height: 1.4, info: 'Siluman berkaki empat, sangat cepat' },
  mada: { ...foreign('VN'), name: 'Ma Da', hp: 220, speed: 0.32, dps: 32, height: 2.1, info: 'Arwah air yang basah kuyup' },
  hanturaya: { ...foreign('MY'), name: 'Hantu Raya', hp: 550, speed: 0.14, dps: 100, height: 3.1, scale: 1.18, info: 'Boss raksasa bertanduk' },
};

// ---------- Evolusi hantu ----------
// Dua hantu sejenis dan setingkat yang berdekatan di satu baris melebur menjadi satu hantu
// setingkat lebih tinggi. distance dalam satuan dunia, fromWave = wave pertama evolusi berlaku di
// Jaga Malam (mode lain selalu), rest = jeda detik sebelum hantu yang sama bisa melebur lagi.
// heal = porsi HP yang hilang yang terisi saat melebur (0 = hanya jumlah sisa HP, 1 = penuh).
export const MERGE = { distance: 1.1, fromWave: 3, rest: 0.6, heal: 1 };
// steady: kebal perlambatan Kendi Tanah. Perlambatan dari Ustad dan Biksu tetap berlaku.
export const TIERS = [
  { scale: 1, hpMult: 1, dmgMult: 1, speedMult: 1, steady: false },
  { scale: 1.25, hpMult: 2.2, dmgMult: 1.5, speedMult: 0.95, steady: false },
  { scale: 1.5, hpMult: 4, dmgMult: 2, speedMult: 0.95, steady: true },
];
// Angka GHOSTS yang sudah dikalikan tingkatnya; dibuat sekali per jenis dan tingkat.
const evolved = new Map();
export function ghostDef(type, tier = 1) {
  const base = GHOSTS[type], t = TIERS[tier - 1], key = type + tier;
  if (tier === 1) return base;
  if (!evolved.has(key)) evolved.set(key, { ...base, hp: base.hp * t.hpMult, dps: base.dps * t.dmgMult, burn: (base.burn || 0) * t.dmgMult, speed: base.speed * t.speedMult, scale: (base.scale || 1) * t.scale, steady: t.steady });
  return evolved.get(key);
}

// Ustad muncul otomatis di teras. Hantu yang pernah terkena doanya lalu kalah
// (oleh siapa pun) menambah prayedCount; `need` adalah syarat naik ke level itu.
// range dalam satuan dunia (1 petak = 2), speed = laju Api Doa, burst = jumlah doa beruntun per tembakan.
export const USTAD = {
  wave: 2,
  x: -10.2, y: 0.5, z: -1,
  levels: [
    { need: 0, range: 18.5, speed: 10, damage: 12, interval: 2.2, burst: 1, size: 0.8, slow: 0, push: 0, aura: 0.8, glow: 2, light: 2.5 },
    { need: 3, range: 20.5, speed: 11, damage: 22, interval: 1.5, burst: 1, size: 1.15, slow: 0, push: 0, aura: 1.05, glow: 2.7, light: 4, text: 'Doanya semakin kuat.' },
    { need: 7, range: 22, speed: 14, damage: 15, interval: 1.6, burst: 3, size: 1.2, slow: 1.5, push: 0.22, aura: 1.35, glow: 3.4, light: 6, text: 'Doa beruntun kini menahan langkah hantu.' },
    { need: 14, range: 24, speed: 15.5, damage: 20, interval: 1.4, burst: 3, size: 1.4, slow: 2, push: 0.28, aura: 1.6, glow: 4.2, light: 8, text: 'Cahayanya menjangkau seluruh halaman!' },
  ],
};

// Biksu berdiri di samping Ustad mulai Wave 4. Ia hanya menyerang hantu SEA yang
// dipilih pemain dengan menarik garis dari tubuhnya. dps = kerusakan per detik selama tali
// mengikat, hold = pengali langkah hantu yang terikat.
export const BIKSU = { wave: 4, x: -10.2, y: 0.5, z: 1, dps: 32, hold: 0.55, aura: 0.95, glow: 2.6 };

// list diacak, lalu boss, lalu late (rombongan penutup) datang berurutan.
export const WAVES = [
  { title: 'Selepas Isya', gap: 7.5, list: { pocong: 4, tuyul: 2 }, boss: [], late: [] },
  { title: 'Tengah Malam', gap: 3.4, list: { pocong: 5, tuyul: 4, kuntilanak: 4 }, boss: ['genderuwo'], late: ['krasue', 'penanggal', 'krasue'] },
  { title: 'Malam Jumat Kliwon', gap: 2.1, list: { pocong: 5, tuyul: 5, kuntilanak: 5, genderuwo: 1, krasue: 2, penanggal: 3, manananggal: 3, maenak: 2 }, boss: ['genderuwo', 'maenak', 'genderuwo'], late: [] },
  { title: 'Ekspansi Asia Tenggara', gap: 1.7, list: { pocong: 1, kuntilanak: 1, banaspati: 3, lampor: 2, kolorijo: 3, palasik: 3, krasue: 1, penanggal: 2, manananggal: 2, maenak: 1, phipop: 5, aswang: 4, mada: 5 }, boss: ['hanturaya', 'aswang'], late: ['hanturaya', 'phipop', 'aswang'] },
];
export const waveSize = (w) => w.boss.length + w.late.length + Object.values(w.list).reduce((a, n) => a + n, 0);

// ---------- Mode Penyerang: Bebaskan Raja Hantu ----------
// Kartu hantu pemain. cost = Energi Mistis, role tampil sebagai petunjuk taktik.
export const SUMMONS = {
  tuyul: { cost: 25, cooldown: 2, role: 'Umpan murah untuk memancing Petasan Banting' },
  pocong: { cost: 40, cooldown: 2.5, role: 'Pasukan dasar pengikis Bawang Merah' },
  banaspati: { cost: 70, cooldown: 5, role: 'Cepat, panasnya membakar tanaman dan segel' },
  lampor: { cost: 110, cooldown: 8, role: 'Tank berat penahan tembakan' },
  krasue: { cost: 75, cooldown: 5, role: 'Lolos dari doa Ustad, bisa jadi umpan Biksu' },
  manananggal: { cost: 120, cooldown: 8, role: 'Terbang cepat menembus jalur Ustad' },
  hanturaya: { cost: 240, cooldown: 18, role: 'Penghancur segel, kirim saat Biksu sibuk' },
};
export const SUMMON_ORDER = Object.keys(SUMMONS);

// loot: Energi Mistis untuk tiap unit yang hancur. speed: pengali langkah hantu.
export const OFFENSE = {
  speed: 1.3, regen: 4, breachX: -8.75,
  seal: { x: -10.15, y: 0, z: 4 },
  loot: { melati: 45, bambu: 30, kendi: 35, bawang: 20, petasan: 15 },
};
// Denah 5 baris x 9 kolom, kiri = rumah. M melati, B bambu, K kendi, W bawang, P petasan (ranjau).
// Baris terakhir paling dekat ke segel. fire = pengali jeda tembak unit, fog = cadangan kabut malam,
// rebuild = tabungan tanam ulang dari tiap panen melati (0 = tidak menanam ulang).
export const STAGES = [
  { name: 'Halaman Sepi', hint: 'Dijaga Ustad saja', energy: 250, fog: 300, seal: 500, fire: 1.7, ustad: 1, biksu: null, rebuild: 0,
    map: ['M.B..W...', 'M..B..P..', 'M..K.W...', 'M.B..P...', 'M.BB.W.P.'] },
  { name: 'Dua Pendoa', hint: 'Ustad dan Biksu berjaga', energy: 450, fog: 500, seal: 500, fire: 2.4, ustad: 2, biksu: { dps: 12, hold: 0.9 }, rebuild: 0,
    map: ['M.B.KW...', 'MB..B.PW.', 'M.K.B.W..', 'MB.B.WP..', 'M.BK.W.P.'] },
  { name: 'Benteng Doa', hint: 'Tanaman yang hancur ditanam lagi', energy: 700, fog: 800, seal: 600, fire: 2.7, ustad: 2, biksu: { dps: 14, hold: 0.9 }, rebuild: 7,
    map: ['MB.BKW.P.', 'M.BB.PW..', 'M.K.B.WP.', 'M.BKBWP..', 'MB.K.WWP.'] },
];

// ---------- 1v1 online: Penjaga (host) melawan Panglima Hantu ----------
// time = lama bertahan setelah prep detik persiapan, snap = jeda kiriman keadaan ke lawan,
// guard = modal Energi Melati, sky = jeda bola energi dari langit, ustadMax = batas level Ustad,
// fire = pengali jeda tembak tanaman, energy/fog/regen = Energi Mistis Panglima.
// heal menimpa MERGE.heal: melebur dengan HP penuh membuat Panglima terlalu unggul.
export const DUEL = {
  time: 180, prep: 12, snap: 0.09, biksuAt: 45, guard: 250,
  energy: 200, fog: 1500, regen: 8, seal: 500, speed: 1.2, fire: 1.3, ustad: 1, ustadMax: 2, sky: 11, heal: 0.15,
  biksu: { dps: 20, hold: 0.7 },
};

// ---------- Peran dan mode online ----------
// Host selalu Penjaga. seats = peran tamu, rules menimpa angka DUEL.
export const ROLES = {
  host: { name: 'Penjaga', info: 'Tanam pertahanan dan jaga segel sampai waktu habis.' },
  biksu: { name: 'Biksu', info: 'Tarik garis ke hantu Asia Tenggara, dan tekan Aura Penenang untuk memperlambat hantu.' },
  ghost_all: { name: 'Panglima Hantu', info: 'Kirim hantu dari sisi kanan dan pecahkan Segel Raja Hantu sebelum waktu habis.' },
  ghost_id: { name: 'Panglima Lokal', info: 'Kirim hantu Indonesia. Rebut serangan terakhir ke segel sebelum Panglima Asia Tenggara.' },
  ghost_sea: { name: 'Panglima Asia Tenggara', info: 'Kirim hantu Asia Tenggara. Rebut serangan terakhir ke segel sebelum Panglima Lokal.' },
};
const all = SUMMON_ORDER, from = (origin) => all.filter((t) => GHOSTS[t].origin === origin);
export const DECKS = { ghost_all: all, ghost_id: from('ID'), ghost_sea: from('SEA') };
export const MODES = {
  duel: { title: 'Main Ber-2', seats: ['ghost_all'], rules: {} },
  // Panglima melawan dua orang, jadi Energi Mistisnya mengalir 25% lebih deras.
  // Tanaman dan bola energi langit sedikit dipercepat agar tidak berat sebelah.
  coop: { title: 'Main Ber-3: Co-op 2v1', seats: ['biksu', 'ghost_all'], rules: { regen: DUEL.regen * 1.25, fog: DUEL.fog * 1.25, biksuAt: 0, fire: 1.1, sky: 8 } },
  // energy, fog, dan regen berlaku untuk masing-masing Panglima
  race: { title: 'Main Ber-3: Rebutan Raja Hantu', seats: ['ghost_id', 'ghost_sea'], rules: { energy: 150, regen: 5, fog: 900 } },
};
// Aura Penenang milik Biksu: semua hantu di jalur target dan jalur sebelahnya melambat.
export const AURA = { cooldown: 12, slow: 3, width: TILE * 1.3 };
