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
  // digerakkan oleh kingFight.js, angka lainnya di KING
  raja: { ...local, name: 'Raja Hantu', hp: 6600, speed: 0.1, dps: 0, height: 2.1, scale: 1.55, steady: true, info: 'Boss Stage 10. Pukulannya merusak area 3x3' },
};

// ---------- Evolusi hantu ----------
// Dua hantu sejenis dan setingkat yang berdekatan di satu baris melebur menjadi satu hantu
// setingkat lebih tinggi. distance dalam satuan dunia, fromWave = wave pertama evolusi berlaku di
// Main Cepat (mode lain selalu), rest = jeda detik sebelum hantu yang sama bisa melebur lagi.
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
// mult = pengali HP dari tingkat kesulitan.
export function ghostDef(type, tier = 1, mult = 1) {
  const base = GHOSTS[type], t = TIERS[tier - 1], key = `${type}${tier}x${mult}`;
  if (tier === 1 && mult === 1) return base;
  if (!evolved.has(key)) evolved.set(key, { ...base, hp: Math.round(base.hp * t.hpMult * mult), dps: base.dps * t.dmgMult, burn: (base.burn || 0) * t.dmgMult, speed: base.speed * t.speedMult, scale: (base.scale || 1) * t.scale, steady: t.steady || !!base.steady });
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
// incense = kemenyan, padanan Bunga Melati di pihak hantu: memberi Energi Mistis tiap every detik,
// mulai dari first lalu menyusut sebesar fade tiap kepulan, dan padam di bawah INCENSE_OUT.
export const INCENSE_OUT = 5;
// Tiap stage membawa satu hal baru; hint menjelaskannya saat stage dimulai.
export const STAGES = [
  { name: 'Halaman Sepi', hint: 'Dijaga Ustad saja', energy: 250, fog: 300, seal: 500, fire: 1.7, ustad: 1, biksu: null, rebuild: 0,
    map: ['M.B..W...', 'M..B..P..', 'M..K.W...', 'M.B..P...', 'M.BB.W.P.'] },
  { name: 'Kebun Petasan', hint: 'Ranjau di mana-mana. Pancing dengan Tuyul', energy: 300, fog: 350, seal: 500, fire: 2, ustad: 1, biksu: null, rebuild: 0,
    map: ['M.B.P.P.P', 'M..BP.PP.', 'M.K.PP.P.', 'M.B.P.PP.', 'M.BP.PW.P'] },
  { name: 'Dua Pendoa', hint: 'Biksu ikut berjaga. Kirim umpan Asia Tenggara', energy: 550, fog: 700, seal: 400, fire: 3.1, ustad: 2, biksu: { dps: 9, hold: 1 }, rebuild: 0,
    map: ['M.B.KW...', 'MB..B.PW.', 'M.K.B.W..', 'MB.B.WP..', 'M.BK.W.P.'] },
  { name: 'Benteng Doa', hint: 'Tanaman yang hancur ditanam lagi', energy: 800, fog: 1000, seal: 440, fire: 3.2, ustad: 2, biksu: { dps: 12, hold: 1 }, rebuild: 8,
    map: ['MB.BKW.P.', 'M.BB.PW..', 'M.K.B.WP.', 'M.BKBWP..', 'MB.K.WWP.'] },
  { name: 'Doa Beruntun', hint: 'Kemenyan memberi tenaga yang terus menyusut. Serang selagi asapnya tebal', energy: 900, fog: 1000, incense: { first: 50, every: 5, fade: 0.9 }, seal: 500, fire: 3.4, ustad: 3, biksu: { dps: 14, hold: 0.9 }, rebuild: 0,
    map: ['MB.BKW.P.', 'M.BB.PW..', 'M.K.B.WP.', 'M.BKBWP..', 'MB.K.WWP.'] },
  { name: 'Penjaga Terakhir', hint: 'Biksu berkekuatan penuh dan tanaman ditanam lagi. Kemenyan paling tebal', energy: 1200, fog: 1300, incense: { first: 70, every: 5, fade: 0.9 }, seal: 600, fire: 2.5, ustad: 3, biksu: { dps: 26, hold: 0.62 }, rebuild: 8,
    map: ['MBBK.WWP.', 'MB.BKPW..', 'MBK.B.WP.', 'MB.KBWP..', 'MBKB.WWP.'] },
];

// ---------- 1v1 online: Penjaga (host) melawan Panglima Hantu ----------
// time = lama bertahan setelah prep detik persiapan, snap = jeda kiriman keadaan ke lawan,
// guard = modal Energi Melati, sky = jeda bola energi dari langit, ustadMax = batas level Ustad,
// fire = pengali jeda tembak tanaman, energy/fog/regen = Energi Mistis Panglima.
// heal menimpa MERGE.heal: melebur dengan HP penuh membuat Panglima terlalu unggul.
export const DUEL = {
  time: 180, prep: 12, snap: 0.09, biksuAt: 45, guard: 250,
  energy: 200, fog: 1500, regen: 8, seal: 500, speed: 1.2, fire: 1.3, ustad: 1, ustadMax: 2, sky: 11, heal: 0.15, bonus: 0,
  biksu: { dps: 20, hold: 0.7 },
};

// ---------- Peran dan mode online ----------
// Host selalu Penjaga. seats = peran tamu, rules menimpa angka DUEL, solo = pihak yang sendirian
// dan karena itu memegang kemampuan pamungkas (FURY).
export const ROLES = {
  host: { name: 'Penjaga', info: 'Tanam pertahanan dan jaga segel sampai waktu habis.' },
  biksu: { name: 'Biksu', info: 'Tarik garis ke hantu Asia Tenggara, dan tekan Aura Penenang untuk memperlambat hantu.' },
  ghost_all: { name: 'Panglima Hantu', info: 'Kirim hantu dari sisi kanan dan pecahkan Segel Raja Hantu sebelum waktu habis.' },
  ghost_id: { name: 'Panglima Lokal', info: 'Kirim hantu Indonesia. Rusak segel lebih banyak daripada Panglima Asia Tenggara.' },
  ghost_sea: { name: 'Panglima Asia Tenggara', info: 'Kirim hantu Asia Tenggara. Rusak segel lebih banyak daripada Panglima Lokal.' },
};
const all = SUMMON_ORDER, from = (origin) => all.filter((t) => GHOSTS[t].origin === origin);
export const DECKS = { ghost_all: all, ghost_id: from('ID'), ghost_sea: from('SEA') };
export const MODES = {
  duel: { title: 'Main Ber-2', seats: ['ghost_all'], rules: {} },
  // Panglima melawan dua orang, jadi Energi Mistisnya mengalir 25% lebih deras.
  // Tanaman dan bola energi langit sedikit dipercepat agar tidak berat sebelah.
  coop: { title: 'Main Ber-3: Co-op 2v1', solo: 'ghost_all', seats: ['biksu', 'ghost_all'], rules: { regen: DUEL.regen * 1.25, fog: DUEL.fog * 1.25, biksuAt: 0, fire: 1.1, sky: 8 } },
  // energy, fog, dan regen berlaku untuk masing-masing Panglima. Saat segel pecah, Panglima dengan
  // kerusakan terbanyak menang; bonus = nilai tambahan untuk serangan terakhir.
  race: { title: 'Main Ber-3: Rebutan Raja Hantu', solo: 'host', seats: ['ghost_id', 'ghost_sea'], rules: { energy: 210, regen: 6.7, fog: 1250, bonus: 75 } },
};
// Aura Penenang milik Biksu: semua hantu di jalur target dan jalur sebelahnya melambat.
// Kemampuan pamungkas pihak yang sendirian. Terisi sampai 100: pelan dengan sendirinya (trickle per
// detik) dan cepat saat terdesak. fallen = isi per Energi Mistis hantu yang kalah, seal = per HP segel
// yang hilang, lost = per energi tanaman yang hancur.
export const FURY = {
  trickle: 0.8,
  ghost_all: { name: 'Amukan Raja Hantu', fallen: 0.07, time: 6, rate: 1.35 },
  host: { name: 'Bedug Subuh', seal: 0.3, lost: 0.12, push: 3, damage: 60, slow: 3 },
};
export const AURA = { cooldown: 12, slow: 3, width: TILE * 1.3 };

// ---------- Kampanye Jaga Malam ----------
// units = kartu yang tersedia, rows = jalur yang dilewati hantu, ustad/biksu = wave kedatangan
// (0 = tidak datang), merge = wave pertama evolusi berlaku, fog = kabut menutup sisi kanan.
// rain = hujan, burn = pengali panas Banaspati, sky = jeda bola energi langit, graves = petak bernisan
// [baris, kolom] yang tidak bisa ditanami, assault = hantu datang berpasangan di dua jalur, pindah jalur
// setelah sekian pasang (0 = satu per satu di jalur acak).
// 'genderuwo:3' berarti hantu itu datang sudah berevolusi; yang Lv.3 diumumkan sebagai mini boss.
// king = Raja Hantu bangkit setelah wave terakhir.
// goals = syarat bintang kedua dan ketiga; bintang pertama selalu untuk menang.
const EVERY_ROW = [0, 1, 2, 3, 4];
export const QUICK = { name: 'Main Cepat', units: UNIT_ORDER, rows: EVERY_ROW, energy: START_ENERGY, prep: PREP_TIME, sky: SKY_ORB_INTERVAL, ustad: USTAD.wave, biksu: BIKSU.wave, merge: MERGE.fromWave, fog: false, rain: false, burn: 1, graves: [], assault: 0, king: false, endless: false, waves: WAVES };
const night = (o) => ({ ...QUICK, ustad: 0, biksu: 0, merge: 0, ...o });
const LOST = (n) => ({ kind: 'lost', max: n, text: n ? `Paling banyak ${n} tanaman hancur` : 'Tidak ada tanaman yang hancur' });
const NO_BANG = { kind: 'petasan', max: 0, text: 'Menang tanpa Petasan Banting' };
const FEW_MELATI = (n) => ({ kind: 'melati', max: n, text: `Menanam paling banyak ${n} Bunga Melati` });
export const NIGHTS = [
  night({
    name: 'Ronda Pertama', fresh: 'Bunga Melati dan Bambu Runcing', intro: 'Tanam Bunga Melati dulu, lalu Bambu Runcing di jalur Pocong',
    units: ['melati', 'bambu'], rows: [1, 2, 3], prep: 16, goals: [LOST(1), LOST(0)],
    waves: [
      { title: 'Pocong Lewat', gap: 9, list: { pocong: 4 }, boss: [], late: [] },
      { title: 'Rombongan Pocong', gap: 4.5, list: { pocong: 8 }, boss: [], late: [] },
    ],
  }),
  night({
    name: 'Tuyul Masuk Kampung', fresh: 'Bawang Merah', intro: 'Tuyul berlari cepat. Tahan mereka dengan Bawang Merah',
    units: ['melati', 'bambu', 'bawang'], goals: [LOST(2), LOST(0)],
    waves: [
      { title: 'Pengintai Kecil', gap: 8, list: { pocong: 2, tuyul: 2 }, boss: [], late: [] },
      { title: 'Lari Malam', gap: 4.5, list: { pocong: 4, tuyul: 5 }, boss: [], late: [] },
      { title: 'Serbuan Tuyul', gap: 2.8, list: { pocong: 6, tuyul: 7 }, boss: [], late: ['tuyul', 'tuyul', 'tuyul'] },
    ],
  }),
  night({
    name: 'Selepas Isya', fresh: 'Kendi Tanah dan Ustad', intro: 'Kendi Tanah memperlambat hantu. Ustad datang di wave kedua',
    units: ['melati', 'bambu', 'bawang', 'kendi'], ustad: 2, goals: [LOST(2), LOST(0)],
    waves: [
      { title: 'Suara dari Pohon', gap: 7.5, list: { pocong: 4, kuntilanak: 1 }, boss: [], late: [] },
      { title: 'Ustad Turun Tangan', gap: 4, list: { pocong: 4, tuyul: 3, kuntilanak: 4 }, boss: [], late: [] },
      { title: 'Langkah Berat', gap: 3, list: { pocong: 5, tuyul: 4, kuntilanak: 5 }, boss: ['genderuwo', 'genderuwo'], late: [] },
    ],
  }),
  night({
    name: 'Malam Berkabut', fresh: 'Petasan Banting dan kabut', intro: 'Hantu di balik kabut baru terlihat saat sudah dekat',
    ustad: 2, prep: 26, energy: 225, fog: true, goals: [LOST(2), NO_BANG],
    waves: [
      { title: 'Kabut Turun', gap: 9, list: { pocong: 5, kuntilanak: 1 }, boss: [], late: [] },
      { title: 'Keranda Terbang', gap: 3.8, list: { pocong: 4, tuyul: 3, kuntilanak: 3, lampor: 2 }, boss: [], late: [] },
      { title: 'Bayangan Hijau', gap: 2.9, list: { pocong: 4, tuyul: 4, kuntilanak: 4, kolorijo: 3, lampor: 2 }, boss: ['genderuwo'], late: ['kolorijo', 'kolorijo'] },
    ],
  }),
  night({
    name: 'Jumat Kliwon', fresh: 'Evolusi hantu dan mini boss', intro: 'Dua hantu sejenis yang berdekatan akan melebur jadi lebih kuat',
    ustad: 2, merge: 1, goals: [LOST(3), NO_BANG],
    waves: [
      { title: 'Berpasangan', gap: 5.5, list: { pocong: 6, kuntilanak: 2 }, boss: [], late: [] },
      { title: 'Api dan Bayangan', gap: 2.8, list: { pocong: 5, tuyul: 4, banaspati: 4, palasik: 4 }, boss: [], late: [] },
      { title: 'Makin Rapat', gap: 2.1, list: { pocong: 6, kuntilanak: 6, kolorijo: 4, lampor: 3 }, boss: ['genderuwo', 'genderuwo'], late: [] },
      { title: 'Raksasa Kliwon', gap: 1.9, list: { pocong: 6, tuyul: 5, kuntilanak: 5, banaspati: 4, kolorijo: 3 }, boss: ['genderuwo:3'], late: ['kuntilanak', 'kuntilanak', 'kolorijo', 'kolorijo'] },
    ],
  }),
  night({
    name: 'Tamu dari Seberang', fresh: 'Hantu Asia Tenggara dan Biksu', intro: 'Doa Ustad tidak mempan pada tamu ini. Tunggu Biksu di wave kedua',
    ustad: 1, biksu: 2, goals: [LOST(2), LOST(0)],
    waves: [
      { title: 'Beda Bahasa', gap: 6, list: { pocong: 4, krasue: 2 }, boss: [], late: [] },
      { title: 'Biksu Turun Tangan', gap: 3.4, list: { pocong: 4, tuyul: 3, krasue: 3, penanggal: 3 }, boss: [], late: [] },
      { title: 'Rombongan Seberang', gap: 2.4, list: { kuntilanak: 5, krasue: 3, penanggal: 4, phipop: 3, manananggal: 3 }, boss: ['maenak', 'maenak'], late: [] },
    ],
  }),
  night({
    name: 'Musim Hujan', fresh: 'Hujan', intro: 'Api Banaspati meredup, tetapi bola energi dari langit jarang turun',
    ustad: 1, biksu: 2, merge: 3, rain: true, burn: 0.35, sky: 16, goals: [LOST(2), FEW_MELATI(5)],
    waves: [
      { title: 'Gerimis', gap: 6, list: { pocong: 5, banaspati: 2 }, boss: [], late: [] },
      { title: 'Arwah Air', gap: 2.6, list: { pocong: 5, banaspati: 5, kuntilanak: 4, mada: 4 }, boss: [], late: [] },
      { title: 'Hujan Deras', gap: 1.6, list: { pocong: 6, banaspati: 8, lampor: 4, mada: 8, krasue: 4 }, boss: ['genderuwo', 'genderuwo'], late: ['mada', 'mada'] },
    ],
  }),
  night({
    name: 'Kuburan Keramat', fresh: 'Nisan', intro: 'Petak bernisan tidak bisa ditanami, dan kabut kembali turun',
    ustad: 1, biksu: 2, prep: 20, energy: 175, fog: true, goals: [LOST(2), LOST(0)],
    graves: [[0, 1], [0, 4], [1, 2], [1, 6], [2, 0], [2, 4], [3, 3], [3, 6], [4, 1], [4, 5]],
    waves: [
      { title: 'Tanah Bergerak', gap: 5.2, list: { pocong: 6, kuntilanak: 1, palasik: 1 }, boss: [], late: [] },
      { title: 'Penghuni Lama', gap: 1.9, list: { pocong: 7, kuntilanak: 6, palasik: 4, krasue: 4, lampor: 1 }, boss: [], late: [] },
      { title: 'Pintu Makam Terbuka', gap: 1.3, list: { pocong: 8, kuntilanak: 7, kolorijo: 6, palasik: 4, mada: 5, lampor: 4 }, boss: ['genderuwo', 'maenak', 'genderuwo'], late: ['pocong', 'pocong', 'kolorijo'] },
    ],
  }),
  night({
    name: 'Pasukan Gabungan', fresh: 'Serbuan dua jalur bersamaan', intro: 'Hantu datang berpasangan di dua jalur sekaligus',
    ustad: 2, biksu: 2, merge: 2, assault: 4, prep: 20, energy: 150, goals: [LOST(5), LOST(2)],
    waves: [
      { title: 'Dua Arah', gap: 7, list: { pocong: 7, kuntilanak: 3 }, boss: [], late: [] },
      { title: 'Lintas Negara', gap: 3, list: { pocong: 6, kuntilanak: 6, penanggal: 4, phipop: 4, banaspati: 3 }, boss: [], late: [] },
      { title: 'Barisan Berat', gap: 2.3, list: { pocong: 6, kolorijo: 5, lampor: 4, manananggal: 4, mada: 5, palasik: 2 }, boss: ['genderuwo', 'hanturaya'], late: [] },
      { title: 'Semua Turun', gap: 1.7, list: { pocong: 6, kuntilanak: 6, tuyul: 5, banaspati: 4, aswang: 5, phipop: 5, penanggal: 4, maenak: 2 }, boss: ['genderuwo', 'hanturaya:3'], late: ['aswang', 'kolorijo'] },
    ],
  }),
  night({
    name: 'Malam Raja Hantu', fresh: 'Raja Hantu', intro: 'Segelnya retak setiap wave. Bersiaplah sebelum ia bangkit',
    ustad: 1, biksu: 2, merge: 2, king: true, prep: 22, energy: 200, goals: [LOST(25), NO_BANG],
    waves: [
      { title: 'Segel Bergetar', gap: 5.5, list: { pocong: 6, kuntilanak: 2 }, boss: [], late: [] },
      { title: 'Retakan Pertama', gap: 2.5, list: { pocong: 4, kuntilanak: 4, tuyul: 3, krasue: 3, penanggal: 2 }, boss: [], late: [] },
      { title: 'Segel Hampir Pecah', gap: 1.8, list: { pocong: 5, kuntilanak: 5, kolorijo: 4, lampor: 3, phipop: 4, mada: 4, aswang: 2 }, boss: ['genderuwo'], late: [] },
    ],
  }),
];
// Raja Hantu. speed petak per detik, fury = porsi HP saat fase 3 mulai, shield = porsi luka yang
// masih masuk saat perisai tertutup, open = detik perisai terbuka, aura = jarak ia memaksa evolusi,
// shift/call = jeda pindah jalur dan memanggil pengawal, windup = peringatan sebelum pukulan 3x3.
export const KING = { x: 10, speed: 0.14, fury: 0.3, shield: 0.15, open: 3.5, aura: 7, shift: 9, call: 8, reach: 2.5, windup: 1.5, rest: 3.2, damage: 170, guards: ['pocong', 'kuntilanak', 'tuyul', 'krasue', 'phipop', 'kolorijo'] };

// ---------- Tingkat kesulitan kampanye ----------
// energy = tambahan modal, gap = pengali jeda antar hantu, cap = evolusi tertinggi, hp = pengali HP hantu.
export const LEVELS = {
  santai: { name: 'Santai', energy: 150, gap: 1.6, cap: 2, hp: 0.75, info: 'Modal lebih besar dan hantu lebih jarang. Hanya memberi bintang pertama.' },
  normal: { name: 'Normal', energy: 0, gap: 1, cap: 3, hp: 1, info: '' },
  angker: { name: 'Angker', energy: -25, gap: 0.82, cap: 3, hp: 1.12, info: 'Modal lebih kecil, hantu lebih rapat dan sedikit lebih kuat.' },
};

// ---------- Malam Tanpa Akhir ----------
// Tiap wave dibelanjakan dari anggaran yang terus naik. [harga, wave pertama hantu itu muncul]
const PRICES = {
  pocong: [1, 0], tuyul: [1, 0], kuntilanak: [1.5, 1], palasik: [1.5, 2], banaspati: [1.6, 2], krasue: [1.3, 3], penanggal: [1.3, 3], phipop: [1.6, 4],
  lampor: [2.2, 4], kolorijo: [2.2, 4], mada: [1.8, 5], maenak: [2.3, 6], manananggal: [2.2, 6], aswang: [2.5, 7], genderuwo: [3, 3], hanturaya: [4, 8],
};
const TITLES = ['Malam Makin Larut', 'Angin Berhenti', 'Anjing Melolong', 'Bau Kembang', 'Lampu Berkedip', 'Langkah di Atap', 'Kentongan Bertalu', 'Bulan Tertutup'];
export const ENDLESS = night({ name: 'Malam Tanpa Akhir', intro: 'Tidak ada subuh malam ini. Bertahanlah selama mungkin', ustad: 2, biksu: 4, merge: 3, endless: true, waves: [], goals: [] });
export function endlessWave(n) {
  let budget = (5 + n * 3.4) * 1.07 ** n;
  const list = {}, open = Object.keys(PRICES).filter((t) => PRICES[t][1] <= n);
  // setelah wave 8, hantu ke-17 dan seterusnya datang sebagai Lv.2 agar layar tidak penuh
  for (let count = 0; budget > 0; count++) {
    const t = open[Math.floor(Math.random() * open.length)], big = count >= 16 && n > 7;
    const key = big ? `${t}:2` : t;
    list[key] = (list[key] || 0) + 1;
    budget -= PRICES[t][0] * (big ? 2.4 : 1);
  }
  return { title: TITLES[n % TITLES.length], gap: Math.max(0.75, 6.5 * 0.84 ** n), list, boss: n % 5 === 4 ? [n % 10 === 4 ? 'genderuwo:3' : 'hanturaya:3'] : [], late: [] };
}
export const endlessHp = (n) => 1 + Math.max(0, n - 9) * 0.05;
export const FOG_X = 2.6; // hantu di kanan garis ini masih tersembunyi di dalam kabut
