import fs from 'node:fs';
import path from 'node:path';
import { JOBS_DIR, JOBS_FILE, getConfig } from './config.mjs';
import {
  atomicWriteJson,
  clamp,
  formatBytes,
  formatDuration,
  normalizeUrl,
  nowIso,
  publicJob,
  readJson,
  safeName,
  shortId,
  youtubeId,
} from './util.mjs';
import {
  downloadVideo,
  extractFrames,
  fetchSourceThumbnail,
  ffmpegPath,
  probeVideo,
  resolveVideo,
  trimVideo,
  ytdlpPath,
} from './tools.mjs';
import { cleanTitle, generateThumbnails, normalizeCustomThumbnail } from './thumbs.mjs';
import { setThumbnail, uploadVideo } from './youtube.mjs';

const jobs = new Map();
const controllers = new Map();
let saveTimer = null;

function load() {
  const stored = readJson(JOBS_FILE, []);
  if (!Array.isArray(stored)) return;
  for (const job of stored) {
    if (!job?.id) continue;
    if (job.status === 'working' || job.status === 'uploading') {
      job.status = 'error';
      job.stage = 'error';
      job.error = 'Server berhenti saat proses berjalan. Tempel ulang link untuk memulai lagi.';
    }
    jobs.set(job.id, job);
  }
}

function persistSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      atomicWriteJson(JOBS_FILE, [...jobs.values()]);
    } catch (error) {
      console.error('Gagal menyimpan jobs.json:', error.message);
    }
  }, 600);
  saveTimer.unref?.();
}

function touch(job) {
  job.updatedAt = nowIso();
  persistSoon();
}

function jobDir(id) {
  return path.join(JOBS_DIR, id);
}

function setStage(job, stage, progress, message) {
  job.stage = stage;
  job.progress = clamp(Math.round(progress), 0, 100);
  if (message !== undefined) job.message = message;
  touch(job);
}

function buildDraft(meta) {
  const config = getConfig();
  const suffix = (config.defaults.suffix || '').trim();
  let title = cleanTitle(meta.title) || 'Tanpa judul';
  if (suffix) title = `${title} ${suffix}`;
  title = title.slice(0, 100);

  const credit = config.defaults.credit
    ? `\n\nSumber: ${meta.webpageUrl}\nChannel asal: ${meta.channel}`
    : '';
  const description = `${(meta.description || '').slice(0, 4200)}${credit}`.trim().slice(0, 5000);

  const extra = (config.defaults.tags || '')
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
  const tags = [...new Set([...(meta.tags || []), ...extra])]
    .filter((tag) => tag && tag.length <= 60)
    .slice(0, 20);

  return {
    title,
    description,
    tags,
    privacy: config.defaults.privacy || 'unlisted',
    categoryId: config.defaults.categoryId || '22',
    madeForKids: false,
  };
}

function normalizeTrim(meta, value) {
  if (value === null || value === undefined || value === false) return null;
  const duration = Number(meta?.duration || 0);
  const start = Number(value.start);
  const end = Number(value.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    throw new Error('Waktu potongan tidak valid');
  }
  if (start < 0) throw new Error('Waktu mulai tidak boleh negatif');
  if (end <= start) throw new Error('Waktu selesai harus lebih besar dari waktu mulai');
  if (duration > 0 && start >= duration) throw new Error('Waktu mulai melebihi durasi video');
  const cappedEnd = duration > 0 ? Math.min(end, duration) : end;
  if (cappedEnd - start < 2) throw new Error('Potongan minimal 2 detik');
  return {
    start: Math.round(start * 10) / 10,
    end: Math.round(cappedEnd * 10) / 10,
  };
}

async function runPipeline(job) {
  const controller = new AbortController();
  controllers.set(job.id, controller);
  const dir = jobDir(job.id);

  try {
    job.status = 'working';
    job.error = null;
    setStage(job, 'metadata', 2, 'Membaca metadata');

    const meta = await resolveVideo(job.url, { signal: controller.signal });
    job.meta = meta;
    job.draft = buildDraft(meta);
    setStage(job, 'metadata', 6, 'Metadata siap');

    setStage(job, 'download', 7, 'Mengunduh video');
    const videoPath = await downloadVideo(job.url, dir, {
      signal: controller.signal,
      onProgress: ({ percent, downloaded, total, speed, eta }) => {
        const pct = 7 + (clamp(percent, 0, 100) / 100) * 67;
        const size = total ? formatBytes(total) : formatBytes(downloaded);
        const bits = [size];
        if (speed) bits.push(speed.trim());
        if (eta) bits.push(`sisa ${eta.trim()}`);
        setStage(job, 'download', pct, `Mengunduh · ${bits.join(' · ')}`);
      },
    });

    job.files = {
      video: path.basename(videoPath),
      videoSize: fs.statSync(videoPath).size,
      sourceThumb: null,
    };
    setStage(job, 'thumbnail', 76, 'Menyiapkan thumbnail');

    const source = await fetchSourceThumbnail(meta.id, meta.thumbnail);
    if (source) {
      fs.writeFileSync(path.join(dir, 'source-thumb.jpg'), source.buffer);
      job.files.sourceThumb = 'source-thumb.jpg';
    }

    const frames = await extractFrames(videoPath, dir, meta.duration);
    job.frames = frames.map((file) => path.basename(file));
    setStage(job, 'thumbnail', 84, 'Membuat varian thumbnail');

    try {
      const variants = await generateThumbnails({
        jobDir: dir,
        sourceThumbBuffer: source?.buffer || null,
        frames,
        title: meta.title,
        channel: meta.channel,
        duration: formatDuration(meta.duration),
        text: job.thumbText || '',
        seed: Number.parseInt(job.id.slice(0, 4), 16) || 7,
      });
      job.variants = variants;
      job.selectedVariant = variants[0]?.id || null;
    } catch (error) {
      job.variants = [];
      job.selectedVariant = null;
      job.warning = `Thumbnail otomatis gagal: ${error.message}`;
    }

    job.status = 'ready';
    setStage(job, 'ready', 100, 'Siap diunggah');
  } catch (error) {
    if (controller.signal.aborted) {
      job.status = 'error';
      job.error = 'Dibatalkan';
    } else {
      job.status = 'error';
      job.error = String(error.message || error).slice(0, 500);
    }
    job.stage = 'error';
    touch(job);
  } finally {
    controllers.delete(job.id);
  }
}

export function listJobs() {
  return [...jobs.values()]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .map(publicJob);
}

export function getJob(id) {
  const job = jobs.get(id);
  return job ? publicJob(job) : null;
}

export function getRawJob(id) {
  return jobs.get(id) || null;
}

export function createJob(url) {
  if (!ytdlpPath()) {
    throw new Error('yt-dlp belum terpasang. Buka Pengaturan lalu klik Pasang yt-dlp.');
  }
  const normalized = normalizeUrl(url);
  if (!youtubeId(normalized)) throw new Error('Link YouTube tidak dikenali');

  const id = shortId();
  const job = {
    id,
    url: normalized,
    videoId: youtubeId(normalized),
    createdAt: nowIso(),
    updatedAt: nowIso(),
    status: 'queued',
    stage: 'queued',
    progress: 0,
    message: 'Menunggu',
    meta: null,
    files: null,
    frames: [],
    variants: [],
    selectedVariant: null,
    thumbText: '',
    trim: null,
    draft: null,
    upload: null,
    warning: null,
    error: null,
  };
  fs.mkdirSync(jobDir(id), { recursive: true });
  jobs.set(id, job);
  touch(job);
  runPipeline(job);
  return publicJob(job);
}

// Job dari file MP4 lokal: metadata dibaca lewat ffmpeg, tanpa yt-dlp.
export async function importLocalVideo(id, originalName = 'video.mp4') {
  const dir = jobDir(id);
  const videoPath = path.join(dir, 'source.mp4');
  if (!fs.existsSync(videoPath)) throw new Error('File video tidak ditemukan');

  const label = cleanTitle(
    String(originalName || 'video.mp4')
      .replace(/\.[A-Za-z0-9]+$/, '')
      .replace(/[._-]+/g, ' ')
      .trim() || 'Video lokal',
  );

  const job = {
    id,
    url: '',
    videoId: null,
    source: 'local',
    createdAt: nowIso(),
    updatedAt: nowIso(),
    status: 'working',
    stage: 'metadata',
    progress: 4,
    message: 'Membaca file video',
    meta: {
      id: `local-${id}`,
      title: label,
      description: '',
      channel: 'File lokal',
      channelId: '',
      uploaderUrl: '',
      duration: 0,
      viewCount: 0,
      uploadDate: nowIso().slice(0, 10).replace(/-/g, ''),
      tags: [],
      categories: [],
      thumbnail: '',
      width: 0,
      height: 0,
      isLive: false,
      webpageUrl: '',
    },
    files: {
      video: 'source.mp4',
      videoSize: fs.statSync(videoPath).size,
      sourceThumb: null,
    },
    frames: [],
    variants: [],
    selectedVariant: null,
    thumbText: '',
    trim: null,
    draft: null,
    upload: null,
    warning: null,
    error: null,
  };

  jobs.set(id, job);
  job.draft = buildDraft(job.meta);
  touch(job);
  runLocalPipeline(job).catch((error) => {
    job.status = 'error';
    job.stage = 'error';
    job.error = String(error.message || error).slice(0, 500);
    touch(job);
  });
  return publicJob(job);
}

async function runLocalPipeline(job) {
  const dir = jobDir(job.id);
  const videoPath = path.join(dir, job.files.video);
  try {
    const probe = await probeVideo(videoPath);
    job.meta.duration = probe.duration;
    job.meta.width = probe.width;
    job.meta.height = probe.height;
    job.draft = buildDraft(job.meta);
    setStage(job, 'metadata', 12, 'Metadata file lokal siap');

    setStage(job, 'thumbnail', 40, 'Mengambil frame video');
    const frames = await extractFrames(videoPath, dir, probe.duration);
    job.frames = frames.map((file) => path.basename(file));

    setStage(job, 'thumbnail', 72, 'Membuat varian thumbnail');
    try {
      const variants = await generateThumbnails({
        jobDir: dir,
        sourceThumbBuffer: null,
        frames,
        title: job.meta.title,
        channel: job.meta.channel,
        duration: formatDuration(probe.duration),
        text: '',
        seed: Number.parseInt(job.id.slice(0, 4), 16) || 7,
      });
      job.variants = variants;
      job.selectedVariant = variants[0]?.id || null;
    } catch (error) {
      job.variants = [];
      job.selectedVariant = null;
      job.warning = `Thumbnail otomatis gagal: ${error.message}`;
    }

    job.status = 'ready';
    setStage(job, 'ready', 100, 'Siap diunggah');
  } catch (error) {
    job.status = 'error';
    job.stage = 'error';
    job.error = String(error.message || error).slice(0, 500);
    touch(job);
  }
}

// Simpan satu frame hasil tombol "Capture" ke galeri job.
export function addCapturedFrame(id, dataUrl) {
  const job = jobs.get(id);
  if (!job) throw new Error('Job tidak ditemukan');
  if (!job.files) throw new Error('Video belum siap');

  const match = String(dataUrl || '').match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
  if (!match) throw new Error('Format gambar tidak didukung');
  const ext = match[1] === 'jpg' ? 'jpeg' : match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 6 * 1024 * 1024) throw new Error('Frame maksimal 6 MB');

  const file = `capture-${Date.now()}.${ext}`;
  fs.writeFileSync(path.join(jobDir(id), file), buffer);
  job.frames = [...(job.frames || []), file];
  touch(job);
  return publicJob(job);
}

export function updateJob(id, patch = {}) {
  const job = jobs.get(id);
  if (!job) throw new Error('Job tidak ditemukan');

  if (patch.selectedVariant && job.variants.some((v) => v.id === patch.selectedVariant)) {
    job.selectedVariant = patch.selectedVariant;
  }

  if (patch.draft && job.draft) {
    const next = { ...job.draft };
    if (typeof patch.draft.title === 'string') next.title = patch.draft.title.slice(0, 100);
    if (typeof patch.draft.description === 'string') {
      next.description = patch.draft.description.slice(0, 5000);
    }
    if (Array.isArray(patch.draft.tags)) {
      next.tags = patch.draft.tags
        .map((tag) => String(tag).trim())
        .filter(Boolean)
        .slice(0, 20);
    }
    if (['public', 'unlisted', 'private'].includes(patch.draft.privacy)) {
      next.privacy = patch.draft.privacy;
    }
    if (typeof patch.draft.categoryId === 'string') next.categoryId = patch.draft.categoryId;
    if (typeof patch.draft.madeForKids === 'boolean') next.madeForKids = patch.draft.madeForKids;
    job.draft = next;
  }

  if ('trim' in patch) {
    job.trim = normalizeTrim(job.meta, patch.trim);
  }

  touch(job);
  return publicJob(job);
}

export async function regenerateThumbnails(id, text) {
  const job = jobs.get(id);
  if (!job) throw new Error('Job tidak ditemukan');
  if (!job.files) throw new Error('Video belum siap');

  job.thumbText = String(text || '').slice(0, 80);
  const dir = jobDir(id);
  const sourcePath = job.files.sourceThumb ? path.join(dir, job.files.sourceThumb) : null;
  const sourceBuffer = sourcePath && fs.existsSync(sourcePath) ? fs.readFileSync(sourcePath) : null;
  const frames = (job.frames || [])
    .map((file) => path.join(dir, file))
    .filter((file) => fs.existsSync(file));

  const variants = await generateThumbnails({
    jobDir: dir,
    sourceThumbBuffer: sourceBuffer,
    frames,
    title: job.meta?.title || 'Tanpa judul',
    channel: job.meta?.channel || '',
    duration: formatDuration(job.meta?.duration || 0),
    text: job.thumbText,
    seed: (Number.parseInt(job.id.slice(0, 4), 16) || 7) + Math.floor(Math.random() * 997),
  });

  job.variants = variants;
  if (!variants.some((v) => v.id === job.selectedVariant)) {
    job.selectedVariant = variants[0]?.id || null;
  }
  touch(job);
  return publicJob(job);
}

export async function setCustomThumbnail(id, dataUrl) {
  const job = jobs.get(id);
  if (!job) throw new Error('Job tidak ditemukan');
  const match = String(dataUrl || '').match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
  if (!match) throw new Error('Format gambar tidak didukung');
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 8 * 1024 * 1024) throw new Error('Gambar maksimal 8 MB');

  const variant = await normalizeCustomThumbnail(buffer, jobDir(id));
  job.variants = [variant, ...job.variants.filter((v) => v.id !== 'custom')];
  job.selectedVariant = 'custom';
  touch(job);
  return publicJob(job);
}

export async function uploadJob(id, payload) {
  const job = jobs.get(id);
  if (!job) throw new Error('Job tidak ditemukan');
  if (!job.files?.video) throw new Error('File video tidak ada. Proses ulang link.');
  if (job.status === 'uploading') throw new Error('Upload sedang berjalan');
  if (payload.rights !== true) throw new Error('Konfirmasi hak unggah dulu');
  if (!job.draft) throw new Error('Metadata belum siap');

  const title = String(payload.title ?? job.draft.title).trim();
  if (!title) throw new Error('Judul wajib diisi');
  if (title.length > 100) throw new Error('Judul maksimal 100 karakter');
  const description = String(payload.description ?? job.draft.description).slice(0, 5000);
  const tags = (Array.isArray(payload.tags) ? payload.tags : job.draft.tags)
    .map((tag) => String(tag).trim())
    .filter(Boolean)
    .slice(0, 20);
  const privacy = ['public', 'unlisted', 'private'].includes(payload.privacy)
    ? payload.privacy
    : job.draft.privacy;
  const categoryId = String(payload.categoryId || job.draft.categoryId || '22');
  const madeForKids = Boolean(payload.madeForKids);

  const variant =
    job.variants.find((v) => v.id === (payload.variantId || job.selectedVariant)) || null;
  if (!variant) throw new Error('Pilih thumbnail dulu');

  const sourceVideoPath = path.join(jobDir(id), safeName(job.files.video));
  if (!fs.existsSync(sourceVideoPath)) throw new Error('File video hilang dari disk');

  job.draft = { title, description, tags, privacy, categoryId, madeForKids };
  job.status = 'uploading';
  job.stage = 'upload';
  job.progress = 100;
  job.error = null;
  job.upload = {
    pct: 0,
    phase: 'video',
    error: null,
    videoId: null,
    url: null,
    trimmed: Boolean(job.trim),
  };
  touch(job);

  const controller = new AbortController();
  controllers.set(id, controller);

  let uploadPath = sourceVideoPath;
  let trimmedPath = null;

  try {
    if (job.trim) {
      if (!ffmpegPath()) throw new Error('ffmpeg tidak tersedia untuk memotong video');
      trimmedPath = path.join(jobDir(id), 'upload-trim.mp4');
      job.message = 'Memotong video…';
      touch(job);
      await trimVideo(sourceVideoPath, trimmedPath, job.trim.start, job.trim.end, {
        signal: controller.signal,
      });
      uploadPath = trimmedPath;
      job.message = 'Mengunggah video';
      touch(job);
    }

    const result = await uploadVideo({
      filePath: uploadPath,
      title,
      description,
      tags,
      categoryId,
      privacy,
      madeForKids,
      signal: controller.signal,
      onProgress: (pct) => {
        job.upload.pct = pct;
        job.upload.phase = 'video';
        job.message = `Mengunggah video · ${pct}%`;
        touch(job);
      },
    });

    const videoId = result.id;
    job.upload.videoId = videoId;
    job.upload.url = `https://www.youtube.com/watch?v=${videoId}`;
    job.upload.pct = 100;
    job.upload.phase = 'thumbnail';
    job.message = 'Memasang thumbnail';
    touch(job);

    try {
      await setThumbnail(videoId, path.join(jobDir(id), safeName(variant.file)));
      job.upload.thumbSet = true;
    } catch (error) {
      job.upload.thumbSet = false;
      job.upload.thumbError = error.message;
    }

    job.status = 'done';
    job.stage = 'done';
    job.upload.phase = 'done';
    job.message = 'Terunggah';
    job.upload.completedAt = nowIso();
    touch(job);
  } catch (error) {
    job.status = 'ready';
    job.stage = 'ready';
    job.message = 'Siap diunggah';
    job.upload.error = String(error.message || error).slice(0, 500);
    touch(job);
    throw error;
  } finally {
    if (trimmedPath) {
      try {
        fs.rmSync(trimmedPath, { force: true });
      } catch {
        // abaikan
      }
    }
    controllers.delete(id);
  }

  return publicJob(job);
}

// Pasang ulang thumbnail ke video yang sudah terunggah, tanpa upload ulang video.
export async function pushThumbnail(id) {
  const job = jobs.get(id);
  if (!job) throw new Error('Job tidak ditemukan');
  const videoId = job.upload?.videoId;
  if (!videoId) throw new Error('Video belum terunggah');
  if (job.status === 'uploading') throw new Error('Upload sedang berjalan');

  const variant =
    job.variants.find((v) => v.id === job.selectedVariant) || job.variants.find((v) => v.id === 'custom');
  if (!variant) throw new Error('Thumbnail belum dipilih');
  const filePath = path.join(jobDir(id), safeName(variant.file));
  if (!fs.existsSync(filePath)) throw new Error('File thumbnail hilang dari disk');

  try {
    await setThumbnail(videoId, filePath);
    job.upload.thumbSet = true;
    job.upload.thumbError = null;
  } catch (error) {
    job.upload.thumbSet = false;
    job.upload.thumbError = String(error.message || error).slice(0, 500);
    touch(job);
    throw error;
  }

  job.message = 'Thumbnail terpasang';
  touch(job);
  return publicJob(job);
}

export function cancelJob(id) {
  const controller = controllers.get(id);
  if (controller) controller.abort();
  const job = jobs.get(id);
  if (job && job.status !== 'uploading') {
    job.status = 'error';
    job.stage = 'error';
    job.error = 'Dibatalkan';
    touch(job);
  }
  return job ? publicJob(job) : null;
}

export function removeJob(id) {
  const controller = controllers.get(id);
  if (controller) controller.abort();
  jobs.delete(id);
  fs.rmSync(jobDir(id), { recursive: true, force: true });
  persistSoon();
  return true;
}

export function cleanupVideos() {
  let freed = 0;
  for (const job of jobs.values()) {
    if (job.status !== 'done' || !job.files?.video) continue;
    const file = path.join(jobDir(job.id), safeName(job.files.video));
    try {
      freed += fs.statSync(file).size;
      fs.rmSync(file, { force: true });
      job.files.video = null;
      job.files.videoSize = 0;
      job.cleaned = true;
      touch(job);
    } catch {
      // already gone
    }
  }
  return freed;
}

export function storageUsage() {
  let total = 0;
  let videos = 0;
  try {
    for (const job of jobs.values()) {
      const dir = jobDir(job.id);
      if (!fs.existsSync(dir)) continue;
      for (const name of fs.readdirSync(dir)) {
        try {
          const size = fs.statSync(path.join(dir, name)).size;
          total += size;
          if (/^source\./i.test(name)) videos += size;
        } catch {
          // skip
        }
      }
    }
  } catch {
    // ignore
  }
  return { total, videos };
}

load();
