import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ffmpegStatic from 'ffmpeg-static';
import { BIN_DIR, getConfig } from './config.mjs';
import { fetchBuffer, normalizeUrl, youtubeId } from './util.mjs';

const isWin = process.platform === 'win32';
const YTDLP_NAME = isWin ? 'yt-dlp.exe' : 'yt-dlp';
const YTDLP_PATH = path.join(BIN_DIR, YTDLP_NAME);

export function ytdlpPath() {
  if (process.env.YTDLP_PATH && fs.existsSync(process.env.YTDLP_PATH)) {
    return process.env.YTDLP_PATH;
  }
  if (fs.existsSync(YTDLP_PATH)) return YTDLP_PATH;
  return null;
}

export function ffmpegPath() {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH;
  }
  if (ffmpegStatic && fs.existsSync(ffmpegStatic)) return ffmpegStatic;
  return null;
}

function spawnCapture(cmd, args, { timeout = 120000, signal } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, signal });
    const stdout = [];
    const stderr = [];
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Perintah timeout setelah ${Math.round(timeout / 1000)} detik`));
    }, timeout);

    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const out = Buffer.concat(stdout).toString('utf8');
      const err = Buffer.concat(stderr).toString('utf8');
      if (code === 0) resolve({ stdout: out, stderr: err });
      else reject(new Error((err || out || `exit ${code}`).trim().slice(-1200)));
    });
  });
}

export async function toolStatus() {
  const ytdlp = ytdlpPath();
  const ffmpeg = ffmpegPath();
  const status = {
    ytdlp: { ok: Boolean(ytdlp), path: ytdlp, version: null },
    ffmpeg: { ok: Boolean(ffmpeg), path: ffmpeg, version: null },
    cookies: Boolean(process.env.YTDLP_COOKIES && fs.existsSync(process.env.YTDLP_COOKIES)),
  };
  if (ytdlp) {
    try {
      const { stdout } = await spawnCapture(ytdlp, ['--version'], { timeout: 20000 });
      status.ytdlp.version = stdout.trim();
    } catch {
      status.ytdlp.ok = false;
    }
  }
  if (ffmpeg) {
    try {
      const { stdout } = await spawnCapture(ffmpeg, ['-version'], { timeout: 20000 });
      status.ffmpeg.version = stdout.split('\n')[0].trim();
    } catch {
      status.ffmpeg.ok = false;
    }
  }
  return status;
}

export async function installYtdlp({ onProgress } = {}) {
  const asset = isWin ? 'yt-dlp.exe' : process.platform === 'darwin' ? 'yt-dlp_macos' : 'yt-dlp_linux';
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`;
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) throw new Error(`Gagal mengunduh yt-dlp: HTTP ${res.status}`);

  const total = Number(res.headers.get('content-length') || 0);
  const tmp = `${YTDLP_PATH}.part`;
  const handle = fs.createWriteStream(tmp);
  let received = 0;

  await new Promise((resolve, reject) => {
    res.body.on('data', (chunk) => {
      received += chunk.length;
      if (total) onProgress?.(Math.round((received / total) * 100));
    });
    res.body.pipe(handle);
    handle.on('finish', resolve);
    handle.on('error', reject);
    res.body.on('error', reject);
  });

  if (received < 1024 * 1024) {
    fs.rmSync(tmp, { force: true });
    throw new Error('Unduhan yt-dlp tidak lengkap');
  }
  fs.renameSync(tmp, YTDLP_PATH);
  if (!isWin) fs.chmodSync(YTDLP_PATH, 0o755);
  const { stdout } = await spawnCapture(YTDLP_PATH, ['--version'], { timeout: 30000 });
  return stdout.trim();
}

function cookieArgs() {
  const file = process.env.YTDLP_COOKIES;
  return file && fs.existsSync(file) ? ['--cookies', file] : [];
}

export async function resolveVideo(url, { signal } = {}) {
  const ytdlp = ytdlpPath();
  if (!ytdlp) throw new Error('yt-dlp belum terpasang. Buka Pengaturan lalu klik Pasang yt-dlp.');
  const normalized = normalizeUrl(url);
  if (!youtubeId(normalized)) throw new Error('Link YouTube tidak dikenali');

  const { stdout } = await spawnCapture(
    ytdlp,
    [
      '--dump-single-json',
      '--no-warnings',
      '--no-playlist',
      '--socket-timeout',
      '20',
      '--retries',
      '3',
      ...cookieArgs(),
      normalized,
    ],
    { timeout: 90000, signal },
  );

  const raw = JSON.parse(stdout);
  const thumbnails = Array.isArray(raw.thumbnails) ? raw.thumbnails : [];
  const bestThumb =
    thumbnails
      .filter((t) => t.url)
      .sort((a, b) => (b.width || 0) * (b.height || 0) - (a.width || 0) * (a.height || 0))[0]?.url ||
    raw.thumbnail ||
    null;

  return {
    id: raw.id,
    title: raw.title || raw.fulltitle || 'Tanpa judul',
    description: raw.description || '',
    channel: raw.channel || raw.uploader || '',
    channelId: raw.channel_id || '',
    uploaderUrl: raw.uploader_url || raw.channel_url || '',
    duration: Number(raw.duration || 0),
    viewCount: Number(raw.view_count || 0),
    uploadDate: raw.upload_date || '',
    tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 30) : [],
    categories: Array.isArray(raw.categories) ? raw.categories : [],
    thumbnail: bestThumb,
    width: Number(raw.width || 0),
    height: Number(raw.height || 0),
    isLive: Boolean(raw.is_live),
    webpageUrl: raw.webpage_url || normalized,
  };
}

export async function downloadVideo(url, dir, { onProgress, signal } = {}) {
  const ytdlp = ytdlpPath();
  if (!ytdlp) throw new Error('yt-dlp belum terpasang. Buka Pengaturan lalu klik Pasang yt-dlp.');
  const ffmpeg = ffmpegPath();
  const output = path.join(dir, 'source.%(ext)s');
  const format = ffmpeg
    ? 'bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b'
    : 'b[ext=mp4][height<=720]/b[ext=mp4]/b';

  const args = [
    '--no-playlist',
    '--newline',
    '--no-warnings',
    '--no-part',
    '--retries',
    '5',
    '--concurrent-fragments',
    '4',
    '--progress-template',
    'download:%(progress._percent_str)s|%(progress.downloaded_bytes)s|%(progress.total_bytes_estimate)s|%(progress._speed_str)s|%(progress._eta_str)s',
    '-f',
    format,
    '-o',
    output,
    ...cookieArgs(),
  ];
  if (ffmpeg) {
    args.push('--ffmpeg-location', path.dirname(ffmpeg));
    args.push('--merge-output-format', 'mp4');
  }
  args.push(normalizeUrl(url));

  await new Promise((resolve, reject) => {
    const child = spawn(ytdlp, args, { windowsHide: true, signal });
    let buffer = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(
      () => {
        if (!settled) {
          child.kill();
          reject(new Error('Unduhan melewati batas 60 menit'));
        }
      },
      60 * 60 * 1000,
    );

    const handleLine = (line) => {
      if (!line.startsWith('download:')) return;
      const [pct, got, total, speed, eta] = line.slice(9).split('|');
      onProgress?.({
        percent: Number.parseFloat(pct) || 0,
        downloaded: Number(got) || 0,
        total: Number(total) || 0,
        speed: (speed || '').trim(),
        eta: (eta || '').trim(),
      });
    };

    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) handleLine(line.trim());
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-4000);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      settled = true;
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      settled = true;
      if (code === 0) resolve();
      else reject(new Error((stderr || `yt-dlp exit ${code}`).trim().slice(-1200)));
    });
  });

  let file = fs
    .readdirSync(dir)
    .filter((name) => /^source\.(mp4|mkv|webm|mov)$/i.test(name))
    .map((name) => path.join(dir, name))
    .sort((a, b) => fs.statSync(b).size - fs.statSync(a).size)[0];

  if (!file && ffmpeg) {
    const parts = fs.readdirSync(dir).filter((name) => /^source\./i.test(name));
    const videoPart = parts.find((name) => /\.(mp4|mkv|webm|mov)$/i.test(name));
    const audioPart = parts.find((name) => /\.(m4a|mp3|aac|opus|ogg|flac)$/i.test(name));
    if (videoPart && audioPart) {
      const merged = path.join(dir, 'source.mp4');
      const inputs = ['-y', '-v', 'error', '-i', path.join(dir, videoPart), '-i', path.join(dir, audioPart)];
      try {
        await spawnCapture(ffmpeg, [...inputs, '-c', 'copy', '-movflags', '+faststart', merged], {
          timeout: 30 * 60 * 1000,
        });
      } catch {
        await spawnCapture(
          ffmpeg,
          [...inputs, '-c:v', 'libx264', '-crf', '22', '-preset', 'veryfast', '-c:a', 'aac', merged],
          { timeout: 60 * 60 * 1000 },
        );
      }
      if (fs.existsSync(merged)) file = merged;
    }
  }

  if (!file) throw new Error('File video tidak ditemukan setelah unduhan');
  return file;
}

export async function trimVideo(input, output, start, end, { signal } = {}) {
  const ffmpeg = ffmpegPath();
  if (!ffmpeg) throw new Error('ffmpeg belum tersedia untuk memotong video');
  const from = Math.max(0, Number(start) || 0);
  const to = Number(end);
  if (!Number.isFinite(to) || to <= from) throw new Error('Rentang potongan tidak valid');
  const duration = to - from;

  try {
    fs.rmSync(output, { force: true });
  } catch {
    // abaikan
  }

  await spawnCapture(
    ffmpeg,
    [
      '-ss',
      String(from),
      '-i',
      input,
      '-t',
      String(duration),
      '-map',
      '0:v:0',
      '-map',
      '0:a?',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
      '-y',
      output,
    ],
    { timeout: 30 * 60 * 1000, signal },
  );

  if (!fs.existsSync(output) || fs.statSync(output).size === 0) {
    throw new Error('Hasil potongan video kosong');
  }

  return output;
}

// Baca durasi & resolusi file video lokal tanpa ffprobe (ffmpeg-static hanya membawa ffmpeg).
export async function probeVideo(video) {
  const ffmpeg = ffmpegPath();
  const fallback = { duration: 0, width: 0, height: 0 };
  if (!ffmpeg || !video || !fs.existsSync(video)) return fallback;

  const stderr = await new Promise((resolve) => {
    const child = spawn(ffmpeg, ['-hide_banner', '-i', video], { windowsHide: true });
    const chunks = [];
    const timer = setTimeout(() => {
      child.kill();
      resolve(Buffer.concat(chunks).toString('utf8'));
    }, 30000);
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => chunks.push(chunk));
    child.on('error', () => {
      clearTimeout(timer);
      resolve('');
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
  });

  const durationMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const sizeMatch = stderr.match(/Video:[\s\S]*?(\d{2,5})x(\d{2,5})/);
  const duration = durationMatch
    ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3])
    : 0;

  return {
    duration: Number.isFinite(duration) ? duration : 0,
    width: sizeMatch ? Number(sizeMatch[1]) : 0,
    height: sizeMatch ? Number(sizeMatch[2]) : 0,
  };
}

export async function extractFrames(video, dir, duration) {
  const ffmpeg = ffmpegPath();
  if (!ffmpeg || !video) return [];
  const length = Math.max(4, Number(duration) || 30);
  const marks = [0.12, 0.42, 0.68];
  const files = [];

  for (let i = 0; i < marks.length; i++) {
    const target = path.join(dir, `frame-${i + 1}.jpg`);
    const seconds = Math.max(0.5, length * marks[i]);
    try {
      await spawnCapture(
        ffmpeg,
        [
          '-y',
          '-v',
          'error',
          '-ss',
          seconds.toFixed(2),
          '-i',
          video,
          '-frames:v',
          '1',
          '-vf',
          'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720',
          '-q:v',
          '2',
          target,
        ],
        { timeout: 60000 },
      );
      if (fs.existsSync(target) && fs.statSync(target).size > 1024) files.push(target);
    } catch {
      // A frame is optional. The source thumbnail still works.
    }
  }
  return files;
}

export async function fetchSourceThumbnail(videoId, fallbackUrl) {
  const candidates = [
    `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  ];
  if (fallbackUrl) candidates.push(fallbackUrl);

  for (const url of candidates) {
    try {
      const { buffer } = await fetchBuffer(url, { timeout: 20000, retries: 0 });
      if (buffer.length > 5 * 1024) return { buffer, url };
    } catch {
      // try the next size
    }
  }
  return null;
}
