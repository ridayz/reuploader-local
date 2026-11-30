import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { toolStatus } from '../src/tools.mjs';
import { generateThumbnails } from '../src/thumbs.mjs';

let failures = 0;
const ok = (label, extra = '') => console.log(`  ok   ${label}${extra ? ` — ${extra}` : ''}`);
const bad = (label, extra = '') => {
  failures++;
  console.log(`  FAIL ${label}${extra ? ` — ${extra}` : ''}`);
};

console.log('Alat');
const tools = await toolStatus();
tools.ytdlp.ok ? ok('yt-dlp', tools.ytdlp.version || '') : bad('yt-dlp', 'jalankan npm run setup');
tools.ffmpeg.ok ? ok('ffmpeg', tools.ffmpeg.version || '') : bad('ffmpeg', 'jalankan npm install');

console.log('Thumbnail');
const dir = 'D:/tmp/reuploader/check-thumbs';
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

const source = createCanvas(1280, 720);
const sctx = source.getContext('2d');
const grad = sctx.createLinearGradient(0, 0, 1280, 720);
grad.addColorStop(0, '#1b3a44');
grad.addColorStop(1, '#c2762b');
sctx.fillStyle = grad;
sctx.fillRect(0, 0, 1280, 720);
sctx.fillStyle = 'rgba(255,255,255,0.85)';
sctx.beginPath();
sctx.arc(640, 360, 180, 0, Math.PI * 2);
sctx.fill();

try {
  const variants = await generateThumbnails({
    jobDir: dir,
    sourceThumbBuffer: source.toBuffer('image/jpeg', 90),
    frames: [],
    title: 'Uji thumbnail: empat varian yang berbeda',
    channel: 'Kanal Uji',
    duration: '12:04',
    text: '',
    seed: 11,
  });
  if (variants.length === 4) ok('4 varian dibuat');
  else bad('jumlah varian', String(variants.length));
  for (const variant of variants) {
    const file = path.join(dir, variant.file);
    const size = fs.existsSync(file) ? fs.statSync(file).size : 0;
    if (size > 20_000) ok(variant.id, `${Math.round(size / 1024)} KB · beda ${variant.score}%`);
    else bad(variant.id, 'file kosong');
  }
} catch (error) {
  bad('render thumbnail', error.message);
}
fs.rmSync(dir, { recursive: true, force: true });

console.log('Server');
const port = 4399;
const child = spawn(process.execPath, ['server.mjs'], {
  cwd: path.resolve(import.meta.dirname, '..'),
  env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});

let output = '';
child.stdout.on('data', (chunk) => (output += chunk.toString()));
child.stderr.on('data', (chunk) => (output += chunk.toString()));

const started = Date.now();
let health = null;
while (Date.now() - started < 12000) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    if (res.ok) {
      health = await res.json();
      break;
    }
  } catch {
    // server not up yet
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
}
child.kill();

if (health?.ok) {
  ok('/api/health', `job ${health.jobs} · ${health.config.auth.connected ? 'YouTube terhubung' : 'YouTube belum terhubung'}`);
} else {
  bad('server', output.trim().slice(-400) || 'tidak merespons');
}

console.log(failures ? `\n${failures} pemeriksaan gagal.` : '\nSemua pemeriksaan lolos.');
process.exit(failures ? 1 : 0);
