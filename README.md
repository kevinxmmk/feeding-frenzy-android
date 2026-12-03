# Feeding Frenzy — Android (WebView)

Port game web Feeding Frenzy (https://github.com/Mk1499/Feeding-Frenzy)
menjadi aplikasi Android. Game dibungkus WebView; seluruh file game ada di
`app/src/main/assets/` dan dimuat lewat WebViewAssetLoader.

## Yang diubah dari game aslinya
- **Kontrol sentuh**: ikan mengikuti jari (touchstart/touchmove di
  `assets/js/main.js`, logika sama seperti mousemove). Scroll/zoom halaman
  dimatikan saat bermain (`touch-action: none`).
- **Tombol pause ⏸** di pojok kanan atas area game (pengganti tombol ESC di
  PC, perilaku sama: tanya "Continue Playing?", kalau tidak lanjut, mulai ulang).
- **Offline**: Bootstrap 4.2.1 + animate.css 3.7.0 yang tadinya dari CDN
  sekarang disimpan lokal di `assets/css/` — game bisa dimainkan tanpa internet.
- **Landscape**: activity dipaksa `sensorLandscape` karena game ini dirancang
  landscape (board lebar).
- Gameplay, level, suara, dan aturan tidak diubah.

## Cara build APK (tanpa PC, lewat GitHub)
1. Buat repo GitHub baru (atau pakai repo yang sudah ada), push seluruh isi
   folder ini ke branch `main`.
2. Buka tab **Actions** di repo → workflow **"Build Feeding Frenzy APK"**
   akan jalan otomatis → tunggu sampai selesai (hijau).
3. Download APK dari **Artifacts → Feeding-Frenzy-APK**, install di HP.
4. Main landscape: putar HP menyamping, pilih karakter, isi nama, pencet Start.
   Gerakkan ikan dengan jari. Tombol ⏸ di pojok kanan atas untuk pause.

Build lokal (butuh JDK 17 + Android SDK):
`./gradlew assembleDebug` → APK di `app/build/outputs/apk/debug/`.

## Mabar Online (Multiplayer P2P, 1 room maks 8 orang)

Isi nama → pencet **👥 Mabar Online** → pilih title → **Buat Room**
(host, kode 6 huruf) atau **Gabung** pakai kode room temanmu. Host
pencet **▶ Mulai Game**, semua pilih karakter, lalu main bareng:
ikan tiap player kelihatan di layar dengan nama + title di atasnya,
ada papan skor live. Yang pertama sampai skor 90 menang.

Tanpa server sendiri: signaling pakai PeerJS cloud gratis, koneksi
langsung antar HP (WebRTC). Mabar butuh internet; kalau offline,
main sendiri tetap bisa. Detail desain, cara test, dan batasan ada di
[`MULTIPLAYER.md`](MULTIPLAYER.md).
