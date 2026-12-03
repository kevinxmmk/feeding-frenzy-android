# Feeding Frenzy — Mabar Online (Multiplayer P2P)

Mabar 1 room maks **8 orang**, tiap player punya **nama + title**.
Tidak butuh server sendiri: signaling pakai PeerJS cloud gratis,
gamenya tetap jalan di WebView yang sama, dan mode single-player
tidak berubah sama sekali.

## Cara main mabar (2 HP / 2 browser)

1. Build + install APK seperti biasa (lihat README utama), atau buka
   `app/src/main/assets/index.html` di 2 browser di laptop/HP.
2. HP 1 (host): isi nama → pencet **👥 Mabar Online** → pilih title →
   **＋ Buat Room**. Kode room 6 huruf muncul — pencet **Salin Kode**.
3. HP 2..8: isi nama → **👥 Mabar Online** → pilih title → ketik kode
   room → **➜ Gabung**. Nama + title semua orang muncul di 8 slot.
4. Host pencet **▶ Mulai Game**. Semua player pilih karakter
   masing-masing (ikan 1 / ikan 3), game mulai bareng.
5. Main seperti biasa: makan ikan yang lebih kecil, hindari yang lebih
   besar. Ikan temanmu kelihatan di layar dengan **nama + title di
   atasnya**, dan papan skor live ada di pojok kanan. Yang pertama
   sampai skor 90 menang — papan peringkat akhir muncul di semua HP.

> Mabar butuh internet (hanya untuk signaling PeerJS + koneksi antar
> HP). Kalau offline, lobby menampilkan pesan jelas dan kamu tetap
> bisa main sendiri. Tombol pause ⏸ me-reload halaman, jadi di mode
> mabar itu sama dengan keluar room.

## Desain P2P

```
HP host ──► 0.peerjs.com (signaling gratis, hanya untuk kenalan)
   │  ▲
   │  │  WebRTC DataChannel (terenkripsi, langsung HP-ke-HP)
   ▼  │
HP 2..8 — mesh penuh: tiap player terhubung ke semua player lain
```

- **Signaling**: PeerJS cloud (`0.peerjs.com`). Library PeerJS 1.5.4
  di-vendor lokal di `js/peerjs.min.js` (92 KB), jadi game tidak
  tergantung CDN saat dibuka. Kalau signaling tidak menjawab dalam
  8 detik, lobby menampilkan pesan offline yang jelas.
- **Room**: kode 6 huruf (tanpa I/O/0/1 biar gampang dibaca).
  Host punya Peer ID `ff-frenzy-<KODE>-host` — joiner menemukan host
  dari kode itu, tanpa daftar room di server. Player lain punya ID
  `ff-frenzy-<KODE>-<acak>`.
- **Topologi**: mesh. Tiap pasang player hanya pakai 1 koneksi (aturan
  dedup: yang ID-nya lebih kecil yang menelepon).
- **Host = wasit**: host yang men-spawn ikan mangsa dan memutuskan
  siapa yang berhasil makan kalau dua player berebut mangsa yang sama.
  Klien tidak spawn mangsa sendiri — mangsa datang dari host.
- **Sinkronisasi**:
  - Posisi ikan tiap player: 10x/detik (`{t:'state'}` — posisi
    ternormalisasi 0..1, arah, ukuran, skor, level, nyawa, hidup/mati).
  - Mangsa dari host: snapshot lengkap 5x/detik (`{t:'prey'}` — id,
    gambar, bobot, arah, posisi + kecepatan ternormalisasi). Klien
    menginterpolasi gerakan di antara snapshot.
  - Makan: klien hapus mangsa secara optimis + skor +1, lalu kirim
    klaim ke host. Host mengesahkan klaim pertama; klaim kedua untuk
    mangsa yang sama ditolak (`eat-deny`) — skor dikembalikan dan
    mangsanya muncul lagi.
  - Papan skor live dari state terbaru tiap player.
- **Nama + title**: nama dari kolom isi nama yang sudah ada (maks
  12 huruf). Title dipilih dari daftar di lobby (tersimpan di
  localStorage): Pemula, Pemburu Ikan, Si Cepat, Kapten Laut,
  Raja Laut, Hiu Ganas, Pemburu Harta, Legenda Samudra. Nama + title
  tampil di atas ikan tiap player (ikan remote dibedakan juga dengan
  putaran warna per slot).
- **Host keluar**: player dengan ID terkecil otomatis jadi host baru
  dan melanjutkan spawn mangsa (mangsa lama di-reset sekali).
- **Menang/kalah**: skor 90 = menang, pemenang diumumkan ke semua
  player + papan peringkat akhir. Nyawa habis = ikanmu jadi 💀 di
  layar temanmu, tapi temanmu tetap lanjut. Kalau semua player mati,
  host mengumumkan akhir dan pemenangnya yang skornya tertinggi.

## File yang diubah / ditambah

| File | Keterangan |
|---|---|
| `app/src/main/assets/js/multiplayer.js` | **Baru.** Semua logika mabar: PeerJS, lobby, mesh, host-wasit, sinkron mangsa, ikan remote + label, papan skor, migrasi host. |
| `app/src/main/assets/js/peerjs.min.js` | **Baru.** PeerJS 1.5.4 di-vendor lokal (92 KB). |
| `app/src/main/assets/css/mp.css` | **Baru.** Gaya lobby, slot, papan skor, label nama/title, layar akhir. |
| `app/src/main/assets/index.html` | Lobby (`#mpLobby`), tombol Mabar, `#mpBoard`, `#mpEnd`, layer ikan remote/mangsa, script PeerJS + multiplayer. |
| `app/src/main/assets/js/main.js` | Hook mabar saja (dijaga `FFMP.active`): pilih karakter lewat `FFMP.pickCharacter`, `UpdateGameGrid` pakai `FFMP.clientTick()` untuk klien / `FFMP.hostTick()` untuk host, hook menang/game-over. |
| `README.md` | Bagian "Mabar Online" (ringkas, menunjuk ke file ini). |
| `tests/mp-harness.js` | Test fungsional (node, tanpa browser): 3 page + FakePeer. |
| `tests/smoke.js` | Smoke test halaman asli di jsdom (butuh `npm install jsdom`). |

Yang **tidak** diubah: `MainActivity.java`, Gradle, workflow Actions,
semua file gameplay single-player lain (`CollisionDetection.js`,
`EnemyFish.js`, `scoreAndLevel.js`, dsb.) — mode single-player
melewati semua hook mabar karena `FFMP.active` false.

## Test yang sudah dijalankan

- `node tests/mp-harness.js` — **22/22 PASS**: buat room, 2 player
  gabung (slot 1–2, nama + title benar), mesh, host start, pilih
  karakter, state 10 Hz, snapshot mangsa host → klien, makan +
  arbitrase host (klaim kedua ditolak, skor kembali 0), migrasi host
  saat host keluar, path offline (pesan jelas, tidak crash).
- `node tests/smoke.js` — **15/15 PASS** (butuh `npm install jsdom`,
  `FF_ASSETS` = folder assets ini, `FF_ORIG` = assets repo asli):
  halaman asli ke-load tanpa error, PeerJS + lobby + 8 slot jalan,
  flow single-player utuh (nama → START → pilih karakter → musuh
  muncul, skor 0 level 1).
- `node --check` semua file JS yang diubah — lolos.
- Cek statis: semua `id` yang dipakai `multiplayer.js` ada di
  `index.html` (kecuali `mpMyTag` yang memang dibuat dinamis oleh JS).

## Yang belum diuji di HP beneran

- Koneksi WebRTC antar 2 HP Android asli (WebView) — logika protokol
  sudah dites dengan FakePeer, tapi STUN/turn dan jaringan seluler
  bisa beda. Kalau dua HP satu WiFi tidak bisa saling terhubung,
  cek dulu internet + coba lagi (PeerJS cloud kadang lambat).
- Performa dengan 8 player penuh (baru dites 3 player di harness).
  Beban per HP: state 10 Hz × 7 teman + snapshot mangsa 5 Hz dari
  host — kecil, tapi belum diukur di HP kentang.
- Ukuran layar yang beda jauh antar HP (posisi dinormalisasi 0..1,
  jadi mestinya aman, tapi belum dites lintas ukuran).

## Batasan yang diketahui

1. **Mabar butuh internet** — hanya untuk signaling PeerJS dan
   WebRTC. Tanpa internet, mabar tidak bisa; single-player tetap bisa.
2. **Rematch = buat/gabung ulang**: setelah game selesai, tombol
   "Kembali ke Menu" me-reload halaman — room lama bubar, buat room
   baru dengan kode yang sama kalau mau main lagi.
3. **Host naik level = mangsa hilang sesaat**: `scoreAndLevel.js`
   asli mengosongkan daftar mangsa saat host naik level; snapshot
   berikutnya mengisi lagi (spawn jalan terus).
4. **Pause = keluar room**: tombol ⏸ me-reload halaman (perilaku
   asli), jadi di mode mabar itu keluar dari room.
5. **Skor bersifat kooperatif-jujur**: skor tiap player dilaporkan
   sendiri lewat state; host hanya jadi wasit untuk mangsa, bukan
   memvalidasi tiap poin skor.
6. **PeerJS cloud itu layanan publik gratis** (0.peerjs.com): kode
   room 6 huruf bisa ditebak orang iseng kalau disebar. Jangan pakai
   nama asli kalau tidak mau terlihat orang lain di room.
