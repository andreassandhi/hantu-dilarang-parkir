# Hantu Dilarang Parkir!

Tower defense 3D di browser bertema hantu Indonesia. Tahan empat wave hantu sebelum ada yang masuk ke rumah. Dibuat dengan Vite, Three.js, dan JavaScript biasa. Semua tekstur, model, dan suara dibuat lewat kode, tanpa file aset.

## Menjalankan

Butuh Node.js 22.12 atau lebih baru.

```sh
npm install
npm run dev      # server pengembangan
npm run build    # hasil produksi di dist/
npm run preview  # cek hasil produksi
```

## Kontrol

| Aksi | Mouse / keyboard | Layar sentuh |
| --- | --- | --- |
| Tanam unit, ambil Energi Melati | Klik kiri | Ketuk |
| Pilih unit | Klik kartu atau `1` sampai `5` | Ketuk kartu |
| Sekop | `S` | Tombol Sekop |
| Batal memilih | Klik kanan atau `Esc` | Ketuk kartu lagi |
| Putar kamera / zoom | Geser klik kanan / roda mouse | Dua jari |
| Reset kamera | `R` | Tombol Reset Kamera |
| Jeda / suara | `P` / `M` | Tombol di kanan bawah |

Tombol **Kamera** mengaktifkan mode bebas: klik kiri memutar, klik kanan menggeser. Klik yang bergeser lebih dari 8 piksel tidak pernah dihitung sebagai aksi menanam.

## Ustad

Mulai Wave 2, Ustad berjaga otomatis di teras dan mendoakan hantu terdekat di baris mana pun. Hantu yang pernah terkena doanya lalu kalah, oleh siapa pun, dihitung sebagai "didoakan".

| Level | Syarat | Kemampuan |
| --- | --- | --- |
| 1 | awal | jangkauan pendek, doa tunggal lemah |
| 2 | 3 hantu | lebih kuat, cepat, dan jauh |
| 3 | 7 hantu | tiga doa beruntun, memperlambat dan mendorong hantu |
| 4 | 14 hantu | jangkauan seluruh halaman |

Serangannya berupa **Api Doa**: bola api kecil jingga di Level 1, kuning-jingga yang lebih besar di Level 2, lalu emas-biru yang melaju lebih cepat mulai Level 3.

Angkanya diatur di `USTAD` dalam `src/config.js`.

## Kampanye Jaga Malam

Stage terbuka satu per satu. Tiap stage membawa hal baru dan tiga bintang: menang, membatasi tanaman yang hancur, dan satu tantangan lagi. Bintang dari beberapa percobaan digabung dan disimpan di perangkat ini.

| Stage | Hal baru |
| --- | --- |
| 1. Ronda Pertama | Melati dan Bambu, hanya tiga jalur |
| 2. Tuyul Masuk Kampung | Bawang Merah, lima jalur |
| 3. Selepas Isya | Kendi Tanah dan Ustad |
| 4. Malam Berkabut | Petasan, hantu tersembunyi di balik kabut |
| 5. Jumat Kliwon | Evolusi hantu, mini boss Genderuwo Lv.3 |
| 6. Tamu dari Seberang | Hantu Asia Tenggara kebal doa Ustad, Biksu datang di wave kedua |
| 7. Musim Hujan | Panas Banaspati tinggal 35%, bola energi langit lebih jarang |
| 8. Kuburan Keramat | Sepuluh petak bernisan tidak bisa ditanami, ditambah kabut |
| 9. Pasukan Gabungan | Serbuan berpasangan yang memusat di dua jalur, mini boss Hantu Raya Lv.3 |
| 10. Malam Raja Hantu | Boss tiga fase |

Isi stage diatur di `NIGHTS` dalam `src/config.js`. **Main Cepat** adalah malam empat wave dengan tema harian.

**Tema harian** (`src/weton.js`) dihitung dari tanggal di perangkat memakai kalender Jawa dan berganti pukul 18.00, karena hari Jawa berganti saat magrib. Pasaran memilih hantu pemimpin, yang juga datang sebagai mini boss Lv.3 di wave terakhir; hari memilih pendampingnya. Jumat Kliwon dan Selasa Kliwon berkabut. Pasangan hantunya karangan game ini.

| Legi | Pahing | Pon | Wage | Kliwon |
| --- | --- | --- | --- | --- |
| Pocong | Banaspati | Tuyul | Lampor | Kuntilanak |

**Raja Hantu** (`src/kingFight.js`, angka di `KING`):

1. Terkurung. Segelnya retak setiap wave.
2. Bangkit. Ia berpindah jalur, memanggil pengawal, dan memukul area 3x3 yang lebih dulu ditandai merah.
3. Murka saat HP tinggal 30%. Hantu Lv.1 di dekatnya dipaksa menjadi Lv.2, dan perisainya menahan 85% kerusakan. Ikat ia dengan garis Biksu; Api Doa Ustad yang mengenainya saat terikat membuka perisai selama 3,5 detik.

**Tingkat kesulitan** (`LEVELS`): Santai hanya memberi bintang pertama, dan Angker terbuka per stage setelah menang di Normal. **Malam Tanpa Akhir** terbuka setelah Stage 10 dimenangkan; wave dibuat otomatis (`endlessWave`) dan rekornya disimpan di perangkat.

## Hantu internasional

Di akhir Wave 2 datang hantu Asia Tenggara: Krasue dan Mae Nak (Thailand), Penanggal (Malaysia), Manananggal (Filipina). Mereka kebal doa karena beda bahasa (`immuneToUstad: true`), jadi hanya unit pertahanan yang bisa mengalahkannya. Ustad mendahulukan hantu lokal, dan baru mencoba hantu internasional kalau tidak ada hantu lokal dalam jangkauan.

## Biksu

Mulai Wave 4, Biksu berdiri di samping Ustad dan khusus menangani hantu Asia Tenggara. Tekan Biksu, tarik garis cahaya ke hantu yang diincar, lalu lepas. **Tali Cahaya** mengikat target itu, melukainya terus-menerus dan memperlambat langkahnya sampai kalah atau sampai Anda memilih target lain. Kekuatannya diatur lewat `dps` dan `hold` di `BIKSU`. Selama garis ditarik, putaran kamera dimatikan. Wave ini membawa Phi Pop (Thailand), Aswang (Filipina), Ma Da (Vietnam), dan boss Hantu Raya (Malaysia).

## Hantu lokal Wave 4

- **Banaspati**: bola api yang panasnya merusak unit di dekatnya.
- **Lampor**: keranda terbang yang lambat dan kuat, kadang meninggalkan kabut tipis.
- **Kolor Ijo**: melompati satu unit penghalang, kecuali Bawang Merah.
- **Palasik**: pindah baris untuk mengincar Bunga Melati yang sudah dekat.

Keempatnya bisa didoakan Ustad.

## Evolusi hantu

Dua hantu sejenis dan setingkat yang berdekatan di satu jalur melebur menjadi satu hantu yang lebih kuat. Berlaku di Mode Penyerang, Main Ber-2, Main Ber-3, Main Cepat mulai Wave 3, dan Stage 5 kampanye. Hantu yang sudah menembus ke segel tidak melebur lagi.

| Tingkat | Ukuran | HP | Serangan | Catatan |
| --- | --- | --- | --- | --- |
| Lv.2 | 1,25x | 2,2x | 1,5x | Sedikit lebih lambat |
| Lv.3 | 1,5x | 4x | 2x | Kebal perlambatan Kendi Tanah |

HP terisi penuh saat melebur. Di mode online hanya 15% dari HP yang hilang yang pulih, supaya Penjaga tetap punya peluang. Angkanya diatur di `MERGE`, `TIERS`, dan `DUEL.heal` dalam `src/config.js`.

## Mode Penyerang: Bebaskan Raja Hantu

Pilih kartu hantu di bawah, lalu klik lingkaran ungu di sisi kanan salah satu jalur. Tembus halaman Pak Ustad dan pecahkan Segel Raja Hantu di dekat teras.

- **Energi Mistis** datang dari kabut malam yang jumlahnya terbatas dan dari menghancurkan tanaman lawan. Kalah bila energi habis dan tidak ada hantu tersisa.
- Hantu **ID** rawan doa Ustad. Hantu **SEA** kebal Ustad, tetapi diincar Biksu (Stage 3 ke atas).
- Biksu mengincar satu hantu sampai kalah, jadi hantu SEA murah bisa menjadi umpan.
- Petasan terkubur sebagai ranjau. Pancing dengan Tuyul.
- Jalur terdepan paling dekat ke segel. Di Stage 4 dan 6 tanaman yang hancur ditanam lagi memakai panen Bunga Melati.
- **Kemenyan** (Stage 5 dan 6) memberi energi tiap 5 detik, tetapi tiap kepulan 10% lebih kecil dari sebelumnya sampai habis. Menunggu terlalu lama merugikan.

Biaya kartu, denah, dan tingkat kesulitan ada di `SUMMONS`, `OFFENSE`, dan `STAGES` di `src/config.js`.

## Main Ber-2 (online 1v1)

1. Penjaga memilih **Main Ber-2**, lalu **Buat Room**, dan mengirim **link undangan** (`?room=KODE`).
2. Teman yang membuka link langsung masuk sebagai Panglima Hantu. Bisa juga mengetik kodenya.
3. Setelah keduanya menekan **Siap!**, Penjaga punya 12 detik persiapan, lalu bertahan 3 menit.

- Penjaga menang bila segel utuh sampai waktu habis, atau Panglima kehabisan Energi Mistis tanpa hantu tersisa.
- Panglima menang bila Segel Raja Hantu pecah.
- Biksu tiba di detik ke-45. Ustad paling tinggi Level 2 di mode ini.
- Jeda berlaku di kedua layar. Pindah tab juga menjeda pertandingan.
- Bila sambungan putus, pertandingan menunggu 30 detik. Memuat ulang halaman Panglima tidak menghilangkan pertandingan; memuat ulang halaman Penjaga mengakhirinya.

## Main Ber-3 (online 2v1 atau 1v1v1)

Pilih **Main Ber-3**, tentukan mode, lalu **Buat Room** dan kirim satu link ke kedua teman. Setelah tersambung, tiap teman memilih peran yang masih kosong.

| Mode | P1 (host) | P2 | P3 |
| --- | --- | --- | --- |
| Co-op 2v1 | Penjaga | Biksu | Panglima Hantu (semua hantu, Energi Mistis +25%) |
| 1v1v1 Rebutan Raja Hantu | Penjaga | Panglima Lokal (hantu ID) | Panglima Asia Tenggara (hantu SEA) |

- **Biksu** hadir sejak awal. Tarik garis ke hantu SEA, dan tekan `Spasi` untuk **Aura Penenang**: hantu di jalur target dan jalur sebelahnya melambat 3 detik, jeda 12 detik. Tanpa target terkunci, aura mengikuti jalur hantu terdepan.
- Di 1v1v1 tiap Panglima punya energi sendiri. Saat segel pecah, Panglima yang **paling banyak merusak segel** menang; serangan terakhir memberi bonus 75. Penjaga menang bila waktu habis.
- Pihak yang sendirian memegang **kemampuan pamungkas** (`FURY`). Isinya bertambah pelan dengan sendirinya dan cepat saat ia terdesak; tekan `Spasi` saat penuh. Pemain lain melihat isinya sebagai peringatan.
  - 2v1, Panglima: **Amukan Raja Hantu**. Selama 6 detik semua hantunya 35% lebih cepat dan lebih ganas, serta kebal perlambatan.
  - 1v1v1, Penjaga: **Bedug Subuh**. Semua hantu di halaman terpukul mundur, terluka, dan melambat 3 detik.
- Pemain yang terputus tidak menghentikan permainan. Penjaga memegang Biksu selama P2 pergi, dan waktu ditahan bila tidak ada Panglima yang tersambung. Setelah 30 detik kursinya dibuka, dan siapa pun bisa masuk lewat link yang sama.
- Kalau Penjaga yang terputus, tamu menunggu 30 detik karena simulasinya berjalan di sana.

Host memeriksa setiap perintah menurut peran pengirimnya: `SUMMON_GHOST` hanya untuk Panglima, `SET_BIKSU_TARGET` dan `CAST_AURA` hanya untuk Biksu, `CAST_FURY` hanya untuk pihak yang sendirian. Peran dan angkanya ada di `ROLES`, `MODES`, `AURA`, dan `FURY` di `src/config.js`.

## Teknis online

Simulasi berjalan di browser Penjaga (host) dan dikirim ke semua tamu sekitar 11 kali per detik lewat WebRTC. Server PeerJS publik hanya dipakai untuk mempertemukan para pemain, jadi butuh internet. Jaringan kantor yang ketat bisa memblokirnya. Angka keseimbangannya ada di `DUEL` di `src/config.js`.

## Statistik main

Menu Utama menampilkan jumlah main global dan waktu main terakhir di perangkat ini. Hitungan global memakai [Abacus](https://abacus.jasoncameron.dev), layanan gratis tanpa akun. Yang dikirim hanya permintaan "tambah satu", tanpa data pemain. Di mode online setiap pemain dihitung satu. Kalau internet mati, game tetap jalan dan menampilkan angka terakhir yang tersimpan.

Untuk memulai dari nol, ganti `COUNTER_NAMESPACE` atau `COUNTER_KEY` di `src/stats.js`. Percobaan di `localhost` memakai hitungan terpisah (`total-plays-dev`).

## Struktur

```
index.html            HUD dan layar menu
vite.config.js        base relatif untuk hosting di subfolder
src/main.js           titik masuk
src/config.js         biaya, HP, kecepatan, dan isi wave
src/game.js           renderer, bloom, kamera, input, simulasi
src/models.js         model unit, hantu, dan lingkungan
src/textures.js       tekstur PBR prosedural
src/effects.js        partikel, kilatan, guncangan layar
src/offenseMode.js    Mode Penyerang: AI pertahanan, segel, kiriman pemain
src/duelMode.js       online: aturan di host, cermin halus di layar tamu
src/lobby.js          room, peran, kesiapan, jeda bersama, putus sambung
src/progress.js       bintang, stage yang terbuka, dan rekor Malam Tanpa Akhir
src/kingFight.js      boss Stage 10
src/weton.js          tema harian Main Cepat dari kalender Jawa
src/stats.js          hitungan main global (Abacus) dan cadangan localStorage
src/network.js        pembungkus PeerJS, satu host dengan satu atau dua tamu
src/audio.js          synthesizer Web Audio
src/ui.js, style.css  tampilan HUD
```

Tambahkan `?debug` pada URL untuk mengakses objek `__game` dari konsol, misalnya `__game.spawnGhost('genderuwo', 2)`.

Catatan: Three.js terbaru sudah menghapus `PCFSoftShadowMap`. Project ini memakai `PCFShadowMap`, yang kini menghasilkan bayangan lembut.

## Deploy

**Cloudflare Pages**

```sh
npm run build
npx wrangler login
npx wrangler pages project create hantu-dilarang-parkir --production-branch main
npx wrangler pages deploy dist --project-name hantu-dilarang-parkir --branch main
```

**GitHub Pages**: push folder ini sebagai root repo ke branch `main`, lalu pilih Settings > Pages > Source: **GitHub Actions**. Workflow di `.github/workflows/deploy.yml` membangun dan menerbitkannya.

**Vercel**: impor repo ini (preset Vite terdeteksi otomatis), atau jalankan `npx vercel --prod`.
