# ReUploader

Status: `done`

Aplikasi lokal untuk mengunggah ulang video YouTube ke channel sendiri. Tempel satu link, aplikasi mengunduh videonya, menyimpan thumbnail asli dari link sebagai pilihan default, membuat empat varian pembanding, lalu mengunggah video beserta thumbnail pilihan ke YouTube.

UI memakai gaya OpenRouter: latar gelap kehijauan, aksen lime, tipografi Plus Jakarta Sans, dan panel berbatas tipis. Tersedia tema terang.

## Cara jalankan

Butuh Node.js 20 atau lebih baru.

```bash
npm install
npm run setup     # mengunduh yt-dlp ke bin/ (ffmpeg sudah lewat ffmpeg-static)
npm start
```

Buka <http://127.0.0.1:4321>. Untuk mode pengembangan dengan auto-restart: `npm run dev`.

Pemeriksaan cepat:

```bash
npm run check
```

Perintah ini menguji yt-dlp, ffmpeg, pembuatan empat varian thumbnail, dan endpoint `/api/health`.

## Hubungkan YouTube

1. Di Google Cloud, aktifkan **YouTube Data API v3** untuk sebuah project.
2. Buat kredensial **OAuth client ID** dengan tipe **Web application**.
3. Daftarkan redirect URI persis: `http://127.0.0.1:4321/api/auth/callback`.
4. Buka **Pengaturan**, isi Client ID dan Client secret, lalu simpan.
5. Klik **Hubungkan**, pilih akun Google yang memiliki channel target, dan setujui scope `youtube.upload` serta `youtube.readonly`.
6. Halaman akan kembali ke Pengaturan dengan status channel terhubung.

Token disimpan hanya di `data/config.json` di mesin ini. File tersebut masuk `.gitignore` dan tidak pernah dikirim ke browser selain status `connected`, nama channel, dan informasi apakah secret sudah diisi.

## Pakai

1. Di halaman **Upload baru**, tempel link YouTube (`watch`, `youtu.be`, `/shorts`, `/live`) lalu klik **Proses**. Tombol **Tempel** hanya mengambil link YouTube dari clipboard; teks lain seperti nama atau catatan diabaikan.
2. Tunggu tahap metadata → unduh → thumbnail. Progres bisa dipantau langsung.
3. Di panel **Video**, putar pratinjau hasil unduhan. Isi **Mulai** dan **Selesai** (format `mm:ss` atau `hh:mm:ss`), klik **Preview potongan** untuk memutar hanya rentang itu, lalu **Simpan potongan**. Klik **Pakai utuh** untuk membatalkan potongan.
4. Di panel **Thumbnail**, klik **Buat thumbnail** untuk membuka studio teks langsung di dalam aplikasi (frame bersih job sudah terpilih), atau **Unggah gambar** untuk memakai file sendiri. Kolom teks singkat tetap bisa dipakai untuk mengubah judul pada varian lalu **Terapkan**.
5. Periksa judul, deskripsi, tag, privasi, dan kategori di panel **Detail video**.
6. Centang pernyataan hak unggah, lalu klik **Upload ke YouTube**.

Job lama tetap bisa dibuka dari **Riwayat**: klik baris atau ikon pensil di kolom aksi. Judul, deskripsi, tag, thumbnail, dan titik potong bisa diubah lagi; upload hanya aktif untuk job berstatus **Siap**.

Thumbnail yang tersedia:

| Pilihan | Karakter |
| --- | --- |
| Asli | Thumbnail asli dari link, dipilih default |
| Impact | Frame dekat, Anton, warna kuning/putih/cyan |
| Frame | Frame video lain, Anton, judul di bawah |
| Duotone | Hitam putih kontras, Anton, judul tebal |
| Bersih | Frame penuh, Anton, tipografi lebih ringan |
| Gambar sendiri | Hasil studio teks di dalam aplikasi, atau unggahan sendiri (1920×1080) |

Pilihan **Asli** memakai `source-thumb.jpg` apa adanya, jadi bentuknya sama dengan thumbnail sumber dan berisiko dianggap duplikat. Empat varian lain diambil dari frame video dan diberi skor beda. Teks varian memakai font Anton dengan outer stroke putih, outline hitam, dan gradient; warnanya otomatis mengikuti palet kuning → putih → cyan, dan kata kunci mendapat warna kontras. Skor "beda" adalah perpaduan perbedaan struktur (hash 16×16) dan warna rata-rata terhadap thumbnail sumber. Custom thumbnail menampilkan label "gambar sendiri".

Upload memakai **1.600 unit kuota** per video, jadi akun biasa dengan kuota 10.000 unit hanya cukup untuk sekitar enam upload per hari. Channel belum terverifikasi hanya bisa memproses video sampai **15 menit**; video lebih panjang tetap terunggah tetapi YouTube menandainya "Tidak dapat diproses". Thumbnail kustom juga hanya bisa dipasang jika channel sudah terverifikasi untuk fitur tersebut; jika gagal, video tetap terunggah dan alasan kegagalan muncul di job.

## Preview & potong video

Panel **Video** muncul setelah unduhan selesai dan bisa dipakai tanpa memakai kuota YouTube.

- Pemutar video memakai file hasil unduhan (`source.mp4`) langsung dari disk, lengkap dengan kontrol putar, seek, dan volume.
- Isi **Mulai** dan **Selesai** dalam `mm:ss` atau `hh:mm:ss`, lalu **Preview potongan** memutar hanya rentang tersebut dan berhenti otomatis di titik selesai.
- **Simpan potongan** menyimpan titik potong ke metadata job. Rentang minimal 2 detik dan tidak boleh melewati durasi video.
- **Pakai utuh** menghapus titik potong.
- Potongan baru benar-benar dipotong oleh ffmpeg **saat upload**: aplikasi membuat `upload-trim.mp4` sementara (H.264, AAC, faststart), mengunggahnya, lalu menghapusnya. File asli tetap utuh sehingga pratinjau selalu versi lengkap dan bisa diputar ulang kapan saja.
- Tanpa titik potong, upload memakai file asli apa adanya tanpa re-encode.

## Generator teks thumbnail

Menu **Generator teks** di sidebar membuka <http://127.0.0.1:4321/thumb-text.html> di tab baru, jadi job yang sedang berjalan tidak terganggu. Di dalam workspace job, tombol **Buat thumbnail** membuka mesin yang sama sebagai **studio** tanpa meninggalkan aplikasi.

- Tiga baris teks (kuning, putih, cyan) dengan pratinjau SVG langsung.
- Empat gaya font: Luckiest Guy, Titan One, Lilita One, Bangers.
- Slider kemiringan (skew), ukuran teks, plus **Geser Kiri/Kanan** dan **Geser Atas/Bawah** untuk menaruh teks di posisi mana pun. Posisi ini ikut terbawa ke hasil export. Preset contoh cepat tetap tersedia.
- Kata sambung seperti `DAN`, `DI`, `KE`, `VS`, `&` di baris ketiga otomatis jadi putih kecil.
- Panel **Gambar Latar** menempelkan teks final langsung ke foto: unggah gambar sendiri, atau pilih **frame bersih** dari job ReUploader (frame video tanpa teks thumbnail lama). Di studio, hanya frame job yang sedang dibuka yang ditampilkan dan frame pertama langsung terpasang.
- Slider **Redupkan latar (opsional)** mulai dari 0% supaya gambar tetap terang; naikkan hanya kalau teks perlu kontras tambahan.
- Tombol export otomatis jadi **Export JPG** saat ada foto (JPG 1920×1080, teks sudah menempel). Tanpa foto, tombol tetap **Export PNG** untuk PNG transparan 1920×1080.
- Di studio ada tombol **Pakai sebagai thumbnail**: JPG 1920×1080 langsung dipasang ke job sebagai varian **gambar sendiri**, tanpa mengunduh lalu mengunggah ulang.
- Pengaturan studio (teks, font, slider, frame) disimpan per job di browser. Menutup studio atau pindah menu tidak menghilangkan editor; membuka job yang sama lagi akan memulihkan susunan terakhir.
- Kotak kode menyediakan SVG + CSS untuk disalin.

Halaman ini memakai CDN (Tailwind, Google Fonts, Lucide), jadi butuh koneksi internet saat dibuka. Kalau offline, gaya dan ikon bisa tidak muncul. Di studio, hasil komposit langsung dipasang ke job lewat `setCustomThumbnail`; halaman generator mandiri tetap bisa mengunduh JPG/PNG.

Pilihan tema terang dan gelap ada di tombol pill pojok kanan header. Pilihan terakhir disimpan di browser (localStorage), jadi tetap sama saat halaman dibuka lagi.

## Data & penyimpanan

- `data/config.json` — OAuth client, token, dan default upload (rahasia; jangan dibagikan).
- `data/jobs.json` — indeks seluruh job.
- `data/jobs/<id>/` — video sumber, tiga frame, thumbnail sumber, empat varian thumbnail, dan `thumb-custom.jpg` bila memakai studio/gambar sendiri. Pilihan **Asli** memakai `source-thumb.jpg` langsung. Saat upload dengan potongan, `upload-trim.mp4` hanya ada sementara lalu dihapus.
- `bin/yt-dlp.exe` — biner yt-dlp yang diunduh oleh `npm run setup`.
- `assets/fonts/Anton-Regular.ttf` — font thumbnail; lisensi OFL ada di folder yang sama.

Halaman **Pengaturan → Alat & penyimpanan** bisa memasang ulang yt-dlp dan menghapus file video dari job yang sudah selesai. Video dari job yang belum selesai sengaja disimpan agar tetap bisa diunggah.

File sementara/probe selalu taruh di `D:\tmp\reuploader\`, **jangan di drive C**. Setelah selesai, folder itu boleh dihapus.

Aplikasi hanya mendengarkan di `127.0.0.1`. Untuk video yang memerlukan login, set `YTDLP_COOKIES` ke file cookies berformat Netscape (lihat `.env.example`). Jangan simpan cookies di repo.

## Catatan hak

Alat ini netral: tanggung jawab atas hak cipta, lisensi, dan kepatuhan terhadap kebijakan konten YouTube ada pada pengguna. Centang konfirmasi hak unggah hanya tersedia sebagai pengingat, bukan jaminan.

## Troubleshooting

- **"yt-dlp belum terpasang"** — jalankan `npm run setup` atau klik **Pasang yt-dlp** di Pengaturan.
- **"File video tidak ditemukan setelah unduhan"** — pastikan ffmpeg bisa diakses. Aplikasi memberi tahu yt-dlp letak `ffmpeg.exe` dari `ffmpeg-static` dan punya fallback penggabungan video+audio.
- **"YouTube belum terhubung"** — periksa Client ID/secret, redirect URI yang terdaftar, dan klik **Hubungkan** ulang.
- **"custom thumbnail gagal"** — verifikasi channel dan izin `youtube.upload`, lalu coba lagi dari job yang sudah ada.
- **"Tidak dapat diproses · durasi terlalu panjang"** — channel belum terverifikasi membatasi video maksimal 15 menit. Potong videonya atau verifikasi channel.
- **Port 4321 dipakai** — set `PORT` lain di environment; redirect URI di Google Cloud harus ikut diubah.

Reproduksi cepat dari contoh link:

```bash
curl -X POST http://127.0.0.1:4321/api/jobs \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://www.youtube.com/watch?v=U84gwLKWJz8"}'
```
