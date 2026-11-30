import { installYtdlp, toolStatus, ytdlpPath } from '../src/tools.mjs';

const status = await toolStatus();

if (!ytdlpPath()) {
  console.log('yt-dlp belum ada. Mengunduh rilis terbaru…');
  let last = -1;
  const version = await installYtdlp({
    onProgress: (pct) => {
      if (pct === last) return;
      last = pct;
      process.stdout.write(`\r  ${pct}%`);
    },
  });
  process.stdout.write('\r');
  console.log(`yt-dlp ${version} terpasang.`);
} else {
  console.log(`yt-dlp ${status.ytdlp.version || '(versi tidak terbaca)'} siap.`);
}

if (status.ffmpeg.ok) {
  console.log(`ffmpeg siap: ${status.ffmpeg.path}`);
} else {
  console.log('ffmpeg tidak ditemukan. Jalankan npm install ulang atau set FFMPEG_PATH.');
}

if (status.cookies) console.log('Cookie YouTube terdeteksi lewat YTDLP_COOKIES.');
console.log('Selesai. Jalankan: npm start');
