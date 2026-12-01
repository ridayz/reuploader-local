# reUploader — YouTube Clipper & Thumbnail Studio

Status: `done`

Aplikasi lokal untuk memotong ulang video YouTube (atau MP4 lokal), merancang thumbnail teks di atas frame pilihan, lalu mengunggah video + thumbnail ke channel sendiri. Semua jalan di mesin ini: unduh, potong, komposisi thumbnail, dan upload.

Tampilan memakai arah **IVL Blue Clean HD**: terang saja, aksen biru `#003070`, kartu radius besar, shadow berlapis, tipografi Segoe UI Variable, dan angka monospace. Tidak ada mode gelap.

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
npm run check          # yt-dlp, ffmpeg, varian thumbnail, endpoint /api/health
node scripts/check-client.mjs   # sintaks app.js + referensi id di HTML
```

## Hubungkan YouTube

1. Di Google Cloud, aktifkan **YouTube Data API v3** untuk sebuah project.
2. Buat kredensial **OAuth client ID** dengan tipe **Web application**.
3. Daftarkan redirect URI persis: `http://127.0.0.1:4321/api/auth/callback`.
4. Buka **Pengaturan**, isi Client ID dan Client secret, lalu simpan.
5. Klik **Hubungkan**, pilih akun Google yang memiliki channel target, dan setujui scope `youtube.force-ssl` (mencakup upload, baca, dan ubah metadata seperti judul, deskripsi, serta visibilitas).
6. Halaman akan kembali ke Pengaturan dengan status channel terhubung.

Token disimpan hanya di `data/config.json` di mesin ini. File tersebut masuk `.gitignore` dan tidak pernah dikirim ke browser selain status `connected`, nama channel, dan informasi apakah secret sudah diisi.

## Alur pakai

Tiga tab di header: **Workspace**, **Publish YT**, dan **History Upload** (plus ikon Pengaturan).

1. **Workspace** — tempel link YouTube lalu **Fetch**, klik **Muat contoh** untuk membuka job terakhir tanpa mengunduh ulang, atau **Upload MP4 Lokal** untuk memakai file sendiri (maksimal 4 GB). Progres unduh/probe/frame tampil langsung.
2. **Video Clipper** — putar pratinjau, tarik handle IN/OUT di timeline (atau isi kolom `mm:ss`/`hh:mm:ss`), pakai preset **15s / 30s / 60s**, nyalakan **Loop Trim**, dan **Capture Frame** untuk menambah frame ke galeri latar thumbnail. **Simpan potongan** menulis titik potong ke metadata job; **Pakai utuh** menghapusnya. File asli tidak pernah dipotong.
3. **Thumbnail Composer** — pilih latar dari **Thumbnail asli**, **Galeri frame** (termasuk hasil capture/upload foto), atau **Upload foto**. Atur slider **Zoom latar**, **Brightness**, dan **Vignette**. Tombol **Buka Studio Teks** membuka mesin teks; tombol download di kartu ini juga mengarah ke studio karena hanya di sana teks dirender.
4. **Studio teks** — tulis tiga baris (kuning, putih, cyan), pilih font, atur kemiringan/ukuran, lalu **geser kotak teks** di kanvas atau tarik **4 sudut** untuk skala. Slider **Geser Kiri/Kanan** dan **Geser Atas/Bawah** tetap sinkron dengan kotak. Studio memuat frame job yang sedang dibuka, menyimpan pengaturan per job di browser, dan menyediakan **Download Full Thumbnail** (PNG 1920×1080) serta **Download Teks Transparan** (PNG 1920×1080, teks saja). Tombol **Pakai sebagai thumbnail** langsung memasang hasilnya ke job.
5. **Publish YT** — judul otomatis mengikuti teks thumbnail (bisa **Sinkron dari teks thumbnail** kapan saja), **Generate Deskripsi Bersih** membuat deskripsi tanpa credit/watermark/link, tag dikelola sebagai chip, dan visibilitas bisa **Public / Unlisted / Private**. Centang pernyataan hak unggah lalu **Publish ke YouTube**.
6. **History Upload** — di desktop berupa tabel, di layar kecil berubah jadi kartu. Judul yang tampil adalah judul publish (bukan judul video sumber). Setiap baris punya **Edit Potong & Thumbnail** (membuka workspace job) dan **Edit Deskripsi** (langsung ke Publish). Kalau video sudah terunggah tetapi thumbnail kustomnya gagal, muncul tombol **Pasang Thumbnail** yang memasang ulang tanpa upload ulang video. Thumbnail, durasi potong, titik IN/OUT, teks, dan posisi bisa diedit ulang.

## Generator teks thumbnail

Menu ini juga bisa dibuka mandiri di <http://127.0.0.1:4321/thumb-text.html>; di dalam workspace job mesin yang sama muncul sebagai **studio** lewat iframe `?embed=1&job=<id>`.

- Tiga baris teks (kuning, putih, cyan) dengan pratinjau SVG langsung.
- Empat gaya font: Luckiest Guy, Titan One, Lilita One, Bangers.
- Kata sambung seperti `DAN`, `DI`, `KE`, `VS`, `&`, `BARENG` di baris ketiga otomatis jadi putih kecil.
- Posisi teks disimpan sebagai `posX`, `posY`, dan `scale`; drag kotak atau tarik sudut memakai Pointer Events sehingga jalan untuk mouse maupun sentuh.
- Panel **Gambar Latar** menempelkan teks ke foto: unggah gambar sendiri, pilih frame job, atau pakai thumbnail asli. Slider zoom/brightness/vignette/redupkan ikut tersimpan dan tercermin ke komposer di luar studio.
- Ekspor menghasilkan PNG 1920×1080: **full** (latar + teks) atau **teks transparan** saja. Mesin render SVG (font, gradasi, auto-parser kata sambung, multi-layer shadow) dipertahankan apa adanya.

Halaman ini memakai CDN (Tailwind, Google Fonts, Lucide), jadi butuh koneksi internet saat dibuka. Kalau offline, gaya dan ikon bisa tidak muncul.

## Thumbnail job

| Pilihan | Karakter |
| --- | --- |
| Custom / Studio | Hasil studio teks atau unggahan sendiri (1920×1080); dipilih setelah dipasang |
| Asli | Thumbnail asli dari link |
| Impact | Frame dekat, Anton, warna kuning/putih/cyan |
| Frame | Frame video lain, Anton, judul di bawah |
| Duotone | Hitam putih kontras, Anton, judul tebal |
| Bersih | Frame penuh, Anton, tipografi lebih ringan |

Pilihan **Asli** memakai `source-thumb.jpg` apa adanya, jadi bentuknya sama dengan thumbnail sumber dan berisiko dianggap duplikat. Empat varian otomatis diambil dari frame video dan diberi skor beda. Skor "beda" adalah perpaduan perbedaan struktur (hash 16×16) dan warna rata-rata terhadap thumbnail sumber.

## Potong video

- Pemutar memakai `source.mp4` langsung dari disk, lengkap dengan kontrol putar, seek, dan volume.
- Rentang minimal 2 detik dan tidak boleh melewati durasi video.
- Potongan baru benar-benar dipotong oleh ffmpeg **saat upload**: aplikasi membuat `upload-trim.mp4` sementara (H.264, AAC, faststart), mengunggahnya, lalu menghapusnya. File asli tetap utuh sehingga pratinjau selalu versi lengkap.
- Tanpa titik potong, upload memakai file asli apa adanya tanpa re-encode.

## Kuota & batasan YouTube

Upload memakai **1.600 unit kuota** per video, jadi akun biasa dengan kuota 10.000 unit hanya cukup untuk sekitar enam upload per hari. Channel belum terverifikasi hanya bisa memproses video sampai **15 menit**; video lebih panjang tetap terunggah tetapi YouTube menandainya "Tidak dapat diproses". Thumbnail kustom juga hanya bisa dipasang jika channel sudah terverifikasi untuk fitur tersebut; jika gagal, video tetap terunggah dan alasan kegagalan muncul di job.

## Data & penyimpanan

- `data/config.json` — OAuth client, token, dan default upload (rahasia; jangan dibagikan).
- `data/jobs.json` — indeks seluruh job, termasuk `trim`, `draft`, `frames`, dan varian.
- `data/jobs/<id>/` — video sumber, tiga frame, thumbnail sumber, varian thumbnail, frame hasil capture/upload, dan `thumb-custom.jpg` bila memakai studio/gambar sendiri. Saat upload dengan potongan, `upload-trim.mp4` hanya ada sementara lalu dihapus.
- `bin/yt-dlp.exe` — biner yt-dlp yang diunduh oleh `npm run setup`.
- `assets/fonts/Anton-Regular.ttf` — font varian thumbnail; lisensi OFL ada di folder yang sama.
- Pengaturan studio disimpan per job di `localStorage` (`thumbtext-job:<id>`), komposer di `reuploader-compose:<id>`.

Halaman **Pengaturan → Alat & penyimpanan** bisa memasang ulang yt-dlp dan menghapus file video dari job yang sudah selesai. Video dari job yang belum selesai sengaja disimpan agar tetap bisa diunggah.

File sementara/probe selalu taruh di `D:\tmp\reuploader\`, **jangan di drive C**. Setelah selesai, folder itu boleh dihapus.

Aplikasi hanya mendengarkan di `127.0.0.1`. Untuk video yang memerlukan login, set `YTDLP_COOKIES` ke file cookies berformat Netscape (lihat `.env.example`). Jangan simpan cookies di repo.

## Pintasan API

```bash
# Mulai job dari link YouTube
curl -X POST http://127.0.0.1:4321/api/jobs \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://www.youtube.com/watch?v=U84gwLKWJz8"}'

# Unggah MP4 lokal (body biner)
curl -X POST "http://127.0.0.1:4321/api/jobs/local?name=klip.mp4" \
  -H 'Content-Type: video/mp4' --data-binary "@klip.mp4"

# Simpan titik potong
curl -X PATCH http://127.0.0.1:4321/api/jobs/<id> \
  -H 'Content-Type: application/json' -d '{"trim":{"start":14,"end":60}}'
```

Capture frame dan upload foto latar memakai `POST /api/jobs/:id/frames` dengan `dataUrl` gambar.

## Catatan hak

Alat ini netral: tanggung jawab atas hak cipta, lisensi, dan kepatuhan terhadap kebijakan konten YouTube ada pada pengguna. Centang konfirmasi hak unggah hanya tersedia sebagai pengingat, bukan jaminan.

## Troubleshooting

- **"yt-dlp belum terpasang"** — jalankan `npm run setup` atau klik **Pasang yt-dlp** di Pengaturan.
- **"File video tidak ditemukan setelah unduhan"** — pastikan ffmpeg bisa diakses. Aplikasi memberi tahu yt-dlp letak `ffmpeg.exe` dari `ffmpeg-static` dan punya fallback penggabungan video+audio.
- **"YouTube belum terhubung"** — periksa Client ID/secret, redirect URI yang terdaftar, dan klik **Hubungkan** ulang.
- **"custom thumbnail gagal"** — YouTube menolak dengan `403 youtube.thumbnail forbidden` kalau channel belum lolos verifikasi nomor HP. Verifikasi sekali di <https://www.youtube.com/verify>, lalu tekan **Pasang Thumbnail** di History (tidak perlu upload ulang video).
- **"Tidak dapat diproses · durasi terlalu panjang"** — channel belum terverifikasi membatasi video maksimal 15 menit. Potong videonya atau verifikasi channel.
- **Port 4321 dipakai** — set `PORT` lain di environment; redirect URI di Google Cloud harus ikut diubah.
