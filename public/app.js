const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const CATEGORIES = [
  ['1', 'Film & Animation'],
  ['2', 'Autos & Vehicles'],
  ['10', 'Music'],
  ['15', 'Pets & Animals'],
  ['17', 'Sports'],
  ['19', 'Travel & Events'],
  ['20', 'Gaming'],
  ['22', 'People & Blogs'],
  ['23', 'Comedy'],
  ['24', 'Entertainment'],
  ['25', 'News & Politics'],
  ['26', 'Howto & Style'],
  ['27', 'Education'],
  ['28', 'Science & Technology'],
  ['29', 'Nonprofits & Activism'],
];

const STATUS = {
  queued: 'Menunggu',
  working: 'Berjalan',
  ready: 'Siap',
  uploading: 'Mengunggah',
  done: 'Selesai',
  error: 'Gagal',
};

const STAGES = [
  ['metadata', 'Metadata'],
  ['download', 'Unduh video'],
  ['thumbnail', 'Thumbnail'],
  ['ready', 'Siap upload'],
  ['upload', 'Upload'],
];

const SAMPLE_URL = 'https://www.youtube.com/watch?v=sdCUM8_I3gQ';
const MIN_TRIM = 2;

const state = {
  view: 'new',
  config: null,
  tools: null,
  storage: { total: 0, videos: 0 },
  jobs: [],
  job: null,
  draft: null,
  draftJobId: null,
  selectedVariant: null,
  thumbText: '',
  renderedKey: '',
  poll: null,
  polling: false,
  busy: false,
  formTimer: null,
  studioJobId: null,
  trimStart: null,
  trimEnd: null,
  trimJobId: null,
  loopTrim: false,
  guide916: false,
  composer: null,
  publishJobId: null,
  tagDraft: '',
};

const viewNew = $('#view-new');
const viewPublish = $('#view-publish');
const viewHistory = $('#view-history');
const viewSettings = $('#view-settings');
const studio = $('#studio');
const studioFrame = $('#studio-frame');
const studioTitle = $('#studio-title');

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}

function icon(name) {
  return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

function fmtBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** i;
  return `${value >= 100 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

function fmtDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${m}:${String(s).padStart(2, '0')}`;
}

// "1:23" / "01:02:03" / "83" -> detik. NaN kalau tidak valid.
function parseClock(value) {
  const text = String(value ?? '').trim().replace(',', '.');
  if (!text) return Number.NaN;
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(text)) return Number.NaN;
  const parts = text.split(':').map(Number);
  if (parts.some((part) => !Number.isFinite(part))) return Number.NaN;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function fmtViews(count) {
  const value = Number(count) || 0;
  return new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

function fmtDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'content-type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Permintaan gagal (${res.status})`);
  return data;
}

function toast(message, tone = '') {
  const host = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast';
  el.dataset.tone = tone;
  el.innerHTML = `${icon(tone === 'bad' ? 'alert' : tone === 'ok' ? 'check' : 'clock')}<span>${esc(
    message,
  )}</span>`;
  host.append(el);
  setTimeout(() => el.remove(), 5200);
}

async function copyText(text, label = 'Disalin') {
  try {
    await navigator.clipboard.writeText(text);
    toast(label, 'ok');
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    toast(label, 'ok');
  }
}

const YT_LINK =
  /(?:youtube\.com\/watch\?(?:[^#\s]*&)?v=|youtu\.be\/|youtube\.com\/(?:shorts|live|embed)\/)[A-Za-z0-9_-]{6,}/i;

function extractYoutubeLink(text) {
  for (const token of String(text || '').split(/\s+/).filter(Boolean)) {
    const clean = token.replace(/^[([<"']+|[)\]>"',.;!]+$/g, '');
    const url = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    if (YT_LINK.test(url)) return url;
  }
  return null;
}

/* ==========================================================================
   Per-job state di browser (dipakai composer & studio)
   ========================================================================== */

function studioKey(jobId) {
  return `thumbtext-job:${jobId}`;
}

function readStudioState(jobId) {
  try {
    return JSON.parse(localStorage.getItem(studioKey(jobId)) || 'null') || {};
  } catch {
    return {};
  }
}

function patchStudioState(jobId, patch) {
  if (!jobId) return;
  try {
    const current = readStudioState(jobId);
    localStorage.setItem(studioKey(jobId), JSON.stringify({ ...current, ...patch, savedAt: Date.now() }));
  } catch {
    // localStorage penuh/diblokir: editor tetap jalan
  }
}

function studioLines(jobId) {
  const saved = readStudioState(jobId);
  const lines = Array.isArray(saved.lines) ? saved.lines : [];
  return lines.map((line) => String(line || '').trim()).filter(Boolean);
}

function composeKey(jobId) {
  return `reuploader-compose:${jobId}`;
}

function readCompose(jobId) {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(composeKey(jobId)) || '{}') || {};
  } catch {
    saved = {};
  }
  return {
    source: saved.source === 'frame' ? 'frame' : 'source',
    file: typeof saved.file === 'string' ? saved.file : '',
    zoom: clamp(Number(saved.zoom) || 100, 100, 200),
    brightness: clamp(Number(saved.brightness) || 100, 60, 140),
    vignette: clamp(Number(saved.vignette) || 0, 0, 80),
  };
}

function writeCompose(jobId) {
  if (!jobId || !state.composer) return;
  try {
    localStorage.setItem(composeKey(jobId), JSON.stringify(state.composer));
  } catch {
    // abaikan
  }
}

/* ==========================================================================
   Shell + routing
   ========================================================================== */

function updateShell() {
  const auth = state.config?.auth;
  const connected = Boolean(auth?.connected);
  const name = auth?.channel?.title || 'Belum terhubung';

  const count = $('#job-count');
  if (count) count.textContent = String(state.jobs.length);

  const conn = $('#conn-line');
  if (conn) {
    conn.innerHTML = `<span class="dot" data-state="${connected ? 'ok' : 'idle'}"></span> ${
      connected ? `YouTube · ${esc(auth.channel?.handle || name)}` : 'YouTube belum terhubung'
    }`;
  }

  const storage = $('#storage-line');
  if (storage) {
    storage.textContent = `${fmtBytes(state.storage.total)} · ${fmtBytes(state.storage.videos)} video`;
  }
}

const VIEWS = ['new', 'publish', 'history', 'settings'];

// Di layar kecil pill tab bisa lebih lebar dari header; geser tab aktif ke tengah.
function scrollActiveTab(view) {
  const item = document.querySelector(`.tab.active[data-nav="${view}"]`);
  if (!item) return;
  const nav = item.closest('.tabs');
  if (!nav || nav.scrollWidth <= nav.clientWidth) return;
  const navRect = nav.getBoundingClientRect();
  const itemRect = item.getBoundingClientRect();
  const target =
    nav.scrollLeft + (itemRect.left - navRect.left) - (nav.clientWidth - itemRect.width) / 2;
  nav.scrollTo({
    left: Math.max(0, Math.min(target, nav.scrollWidth - nav.clientWidth)),
    behavior: 'auto',
  });
}

function setView(view) {
  state.view = view;
  $$('[data-nav]').forEach((item) => {
    const active = item.dataset.nav === view;
    item.classList.toggle('active', active);
    if (active && item.tagName === 'A') {
      scrollActiveTab(view);
      // Dua frame: koreksi lagi setelah scrollbar/layout selesai.
      requestAnimationFrame(() => requestAnimationFrame(() => scrollActiveTab(view)));
    }
  });

  viewNew.hidden = view !== 'new';
  viewPublish.hidden = view !== 'publish';
  viewHistory.hidden = view !== 'history';
  viewSettings.hidden = view !== 'settings';

  if (view === 'new') renderNew();
  if (view === 'publish') renderPublish();
  if (view === 'history') renderHistory();
  if (view === 'settings') renderSettings();
}

function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const hash = raw === 'workspace' ? 'new' : raw;
  setView(VIEWS.includes(hash) ? hash : 'new');
}

/* ==========================================================================
   Workspace / landing
   ========================================================================== */

function renderNew() {
  const job = state.job;
  if (!job) {
    viewNew.innerHTML = renderLanding();
    return;
  }
  state.renderedKey = jobKey(job);
  viewNew.innerHTML = renderJob(job);
  bindTrimmer(job);
  syncComposerPreview(job);
}

function jobKey(job) {
  return [
    job.id,
    job.status,
    job.stage,
    job.variants?.length || 0,
    job.frames?.length || 0,
    job.upload?.phase || '',
    job.error || '',
    job.warning || '',
    job.trim ? `${job.trim.start}-${job.trim.end}` : 'full',
  ].join('|');
}

function renderLanding() {
  const t = state.tools || {};
  const ytdlp = t.ytdlp?.version ? `yt-dlp ${t.ytdlp.version}` : 'yt-dlp belum terpasang';
  return `
    <section class="hero">
      <p class="eyebrow">YouTube Clipper &amp; Thumbnail Studio</p>
      <h1>Potong video, rancang thumbnail, langsung publish.</h1>
      <p class="lede">Tempel link YouTube atau unggah MP4 lokal. Atur potongan, tulis teks thumbnail di atas frame pilihan, lalu kirim ke channel sendiri tanpa pindah aplikasi.</p>
    </section>

    <section class="card ingest-card">
      <form class="ingest-row" id="paste-form">
        <div class="ingest-input">
          ${icon('link')}
          <input id="url-input" type="url" inputmode="url" autocomplete="off" spellcheck="false"
            placeholder="https://www.youtube.com/watch?v=..." aria-label="Link YouTube" />
        </div>
        <button class="btn primary" type="submit">${icon('download')} Fetch</button>
      </form>
      <div class="ingest-alt">
        <button class="btn ghost" type="button" data-action="paste">${icon('clipboard')} Tempel</button>
        <button class="btn ghost" type="button" data-action="sample">${icon('spark')} Muat contoh</button>
        <button class="btn soft" type="button" data-action="local-upload">${icon('hard-drive')} Upload MP4 lokal</button>
        <input id="local-file" type="file" accept="video/mp4,video/webm,video/quicktime" hidden />
      </div>
      <div class="upload-meter" id="upload-meter" hidden>
        <div class="slider-row"><span id="upload-label">Mengunggah file…</span><span class="slider-value" id="upload-pct">0%</span></div>
        <div class="bar"><i id="upload-bar"></i></div>
      </div>
      <p class="hint">Link yang didukung: <span class="mono">watch</span>, <span class="mono">youtu.be</span>, <span class="mono">/shorts</span>, <span class="mono">/live</span>. File lokal maksimal 4 GB. ${esc(ytdlp)}.</p>
    </section>

    <div class="feature-grid">
      <article class="feature">
        <span class="feature-icon">${icon('scissors')}</span>
        <h3>Clipper &amp; trimmer</h3>
        <p>Timeline dengan handle IN/OUT, preset 15/30/60 detik, loop, dan capture frame ke galeri thumbnail.</p>
        <span class="badge soft">Potong presisi</span>
      </article>
      <article class="feature">
        <span class="feature-icon">${icon('type')}</span>
        <h3>Thumbnail composer</h3>
        <p>Latar dari thumbnail asli, frame video, atau upload sendiri. Teks SVG bisa digeser dan diskalakan langsung di kanvas.</p>
        <span class="badge soft">Multi-layer vector</span>
      </article>
      <article class="feature">
        <span class="feature-icon">${icon('youtube')}</span>
        <h3>Publish &amp; history</h3>
        <p>Judul sinkron dari teks thumbnail, deskripsi bersih, tag chips, lalu edit ulang dari riwayat kapan saja.</p>
        <span class="badge soft">Zero credit</span>
      </article>
    </div>
  `;
}

function dotFor(job) {
  if (job.status === 'error') return 'bad';
  if (job.status === 'ready' || job.status === 'done') return 'ok';
  if (job.status === 'working' || job.status === 'uploading') return 'busy';
  return 'idle';
}

function stageIndex(job) {
  return STAGES.findIndex(([key]) => key === job.stage);
}

function renderJob(job) {
  const meta = job.meta || {};
  return `
    <header class="job-header">
      <div class="job-heading">
        <div class="meta-row">
          <span class="mono">JOB ${job.id}</span>
          <span class="mono">${esc(meta.id || job.videoId || 'lokal')}</span>
          <span class="status" data-status="${job.status}" data-live="status">
            <span class="dot" data-state="${dotFor(job)}"></span>
            <span data-live="status-text">${STATUS[job.status] || job.status}</span>
          </span>
        </div>
        <h1>${esc(meta.title || 'Membaca metadata')}</h1>
        <div class="meta-row">
          <span>${esc(meta.channel || '')}</span>
          ${meta.duration ? `<span class="mono">${fmtDuration(meta.duration)}</span>` : ''}
          ${meta.width ? `<span class="mono">${meta.width}×${meta.height}</span>` : ''}
          ${job.files?.videoSize ? `<span class="mono">${fmtBytes(job.files.videoSize)}</span>` : ''}
          ${meta.viewCount ? `<span class="mono">${fmtViews(meta.viewCount)} tayangan</span>` : ''}
        </div>
      </div>
      <div class="job-actions">
        <a class="btn soft" href="#/publish">${icon('youtube')} Publish YT</a>
        <a class="btn ghost" href="#/new" data-action="new-job">${icon('upload')} Job baru</a>
        <button class="icon-btn" type="button" data-action="delete" title="Hapus job">${icon('trash')}</button>
      </div>
    </header>
    ${renderProgressStrip(job)}
    <div class="workspace-grid">
      ${renderClipper(job)}
      ${renderComposer(job)}
    </div>
  `;
}

function renderProgressStrip(job) {
  if (!['queued', 'working', 'uploading'].includes(job.status)) return '';
  const label =
    job.status === 'uploading'
      ? job.upload?.phase === 'thumbnail'
        ? 'Memasang thumbnail'
        : 'Mengunggah video'
      : job.message || 'Memproses';
  return `<div class="progress-strip">
    <span class="label" data-live="message">${esc(label)}</span>
    <div class="bar"><i style="--p:${(job.progress || 0) / 100}"></i></div>
    <span class="mono slider-value">${Math.round(job.progress || 0)}%</span>
  </div>`;
}

/* ==========================================================================
   Video clipper
   ========================================================================== */

function jobDuration(job) {
  return Number(job?.meta?.duration) || Number($('[data-trim-video]')?.duration) || 0;
}

function trimBounds(job) {
  const duration = jobDuration(job);
  const start = state.trimJobId === job.id && state.trimStart != null ? state.trimStart : job.trim?.start ?? 0;
  const end =
    state.trimJobId === job.id && state.trimEnd != null ? state.trimEnd : job.trim?.end ?? duration;
  return {
    duration,
    start: clamp(start, 0, duration || start),
    end: clamp(end, start + MIN_TRIM, duration || end),
  };
}

function renderClipper(job) {
  if (!job.files?.videoFile) {
    return `<section class="card col-clipper">
      <div class="card-head"><div><p class="kicker">Video Clipper &amp; Trimmer</p><h2>Video belum siap</h2></div></div>
      <div class="card-body"><div class="empty-state"><span class="feature-icon">${icon(
        'film',
      )}</span><h2>Menunggu video</h2><p>${esc(
        job.error || (job.status === 'working' ? 'Video sedang diunduh.' : 'Tempel link atau unggah MP4 lokal dulu.'),
      )}</p></div></div>
    </section>`;
  }

  const { duration, start, end } = trimBounds(job);
  const src = `/media/${job.id}/${encodeURIComponent(job.files.videoFile)}`;
  const trimLabel = job.trim
    ? `IN ${fmtDuration(start)} · OUT ${fmtDuration(end)}`
    : 'Durasi penuh';

  return `<section class="card col-clipper">
    <div class="card-head">
      <div>
        <p class="kicker">01 · Video Clipper</p>
        <h2>Video Clipper &amp; Trimmer</h2>
      </div>
      <span class="badge mono" data-live="trim-badge">${esc(trimLabel)}</span>
    </div>
    <div class="card-body">
      <div class="player-wrap">
        <video data-trim-video controls preload="metadata" src="${esc(src)}"></video>
        <span class="player-badge mono" data-live="player-time">0:00 / ${fmtDuration(duration)}</span>
        <div class="guide-916" data-guide hidden></div>
        <button class="guide-toggle" type="button" data-action="toggle-guide" aria-pressed="${
          state.guide916 ? 'true' : 'false'
        }">${icon('crop')} Guide 9:16</button>
        <a class="btn ghost sm" style="position:absolute;top:10px;left:10px" href="${esc(
          src,
        )}" download title="Unduh video asli">${icon('download')} Asli</a>
      </div>

      <div class="timeline" data-timeline aria-label="Rentang potongan video">
        <div class="timeline-track" data-track>
          <div class="timeline-window" data-window></div>
          <div class="timeline-playhead" data-playhead></div>
          <button class="trim-handle" type="button" data-handle="in" aria-label="Geser titik mulai"></button>
          <button class="trim-handle" type="button" data-handle="out" aria-label="Geser titik selesai"></button>
        </div>
      </div>

      <div class="time-row">
        <label class="time-field">
          <span>IN</span>
          <input id="trim-start" class="mono" type="text" value="${fmtDuration(start)}" inputmode="numeric" aria-label="Waktu mulai" />
        </label>
        <label class="time-field">
          <span>OUT</span>
          <input id="trim-end" class="mono" type="text" value="${fmtDuration(end)}" inputmode="numeric" aria-label="Waktu selesai" />
        </label>
      </div>

      <div class="chip-row">
        ${[15, 30, 60]
          .map(
            (value) =>
              `<button class="chip" type="button" data-preset="${value}">${value}s</button>`,
          )
          .join('')}
        <button class="chip" type="button" data-action="toggle-loop" aria-pressed="${
          state.loopTrim ? 'true' : 'false'
        }">${icon('loop')} Loop Trim</button>
        <span class="spacer"></span>
        <span class="trim-length" data-live="trim-length">${fmtDuration(
          Math.max(0, end - start),
        )}</span>
      </div>

      <div class="action-row">
        <button class="btn" type="button" data-action="trim-preview">${icon('play')} Preview</button>
        <button class="btn" type="button" data-action="capture-frame">${icon('camera')} Capture Frame</button>
        <button class="btn primary" type="button" data-action="trim-save">${icon('scissors')} Simpan potongan</button>
        <button class="btn ghost" type="button" data-action="trim-reset" ${
          job.trim ? '' : 'disabled'
        }>${icon('x')} Pakai utuh</button>
      </div>
      <p class="hint">Potongan diterapkan saat upload; file asli tetap utuh. Capture frame masuk ke galeri latar thumbnail.</p>
    </div>
  </section>`;
}

function setTrimState(job) {
  if (state.trimJobId === job.id) return;
  state.trimJobId = job.id;
  state.trimStart = job.trim?.start ?? 0;
  state.trimEnd = job.trim?.end ?? (Number(job.meta?.duration) || 0);
}

function currentTrim() {
  const job = state.job;
  if (!job) return null;
  const duration = jobDuration(job);
  const start = clamp(Number(state.trimStart) || 0, 0, duration);
  const end = clamp(Number(state.trimEnd) || duration, start + MIN_TRIM, duration);
  return { duration, start, end };
}

function updateTimelineUI() {
  const job = state.job;
  if (!job) return;
  const track = $('[data-track]');
  if (!track || !track.clientWidth) return;
  const { duration, start, end } = currentTrim();
  if (!duration) return;

  const pct = (value) => `${(clamp(value, 0, duration) / duration) * 100}%`;
  const win = $('[data-window]');
  const handleIn = $('[data-handle="in"]');
  const handleOut = $('[data-handle="out"]');
  if (win) {
    win.style.left = pct(start);
    win.style.width = `${(clamp(end - start, 0, duration) / duration) * 100}%`;
  }
  if (handleIn) handleIn.style.left = pct(start);
  if (handleOut) handleOut.style.left = pct(end);

  const inputStart = $('#trim-start');
  const inputEnd = $('#trim-end');
  if (inputStart && document.activeElement !== inputStart) inputStart.value = fmtDuration(start);
  if (inputEnd && document.activeElement !== inputEnd) inputEnd.value = fmtDuration(end);

  const length = $('[data-live="trim-length"]');
  if (length) length.textContent = fmtDuration(Math.max(0, end - start));
  const badge = $('[data-live="trim-badge"]');
  if (badge) badge.textContent = `IN ${fmtDuration(start)} · OUT ${fmtDuration(end)}`;

  const video = $('[data-trim-video]');
  if (video && video.duration) {
    const playhead = $('[data-playhead]');
    if (playhead) playhead.style.left = pct(video.currentTime || 0);
    const time = $('[data-live="player-time"]');
    if (time) time.textContent = `${fmtDuration(video.currentTime || 0)} / ${fmtDuration(video.duration)}`;
  }
}

function applyTrim(start, end, { seek = true } = {}) {
  const job = state.job;
  if (!job) return;
  const duration = jobDuration(job);
  if (!duration) return;
  state.trimJobId = job.id;
  state.trimStart = clamp(start, 0, Math.max(0, duration - MIN_TRIM));
  state.trimEnd = clamp(end, state.trimStart + MIN_TRIM, duration);
  updateTimelineUI();

  const video = $('[data-trim-video]');
  if (video && seek) {
    const target = state.trimStart;
    if (Number.isFinite(target)) {
      try {
        video.currentTime = target;
      } catch {
        // abaikan
      }
    }
  }
}

function updatePreset(value) {
  const job = state.job;
  if (!job) return;
  const { duration, start } = currentTrim();
  const end = Math.min(duration, start + Number(value));
  if (end - start < MIN_TRIM) {
    applyTrim(Math.max(0, duration - Number(value)), duration);
  } else {
    applyTrim(start, end);
  }
  toast(`Preset ${value} detik siap`, 'ok');
}

function bindTrimmer(job) {
  setTrimState(job);
  const video = $('[data-trim-video]');
  const track = $('[data-track]');
  if (!track) return;

  requestAnimationFrame(updateTimelineUI);

  if (video) {
    primeVideoPreview(video, job);

    video.addEventListener('loadedmetadata', () => {
      if (state.trimJobId !== job.id) return;
      if (!job.trim && !state.trimEnd) state.trimEnd = video.duration;
      if (job.trim || state.trimEnd == null) {
        state.trimStart = job.trim?.start ?? 0;
        state.trimEnd = job.trim?.end ?? video.duration;
      }
      updateTimelineUI();
    });

    video.addEventListener('timeupdate', () => {
      const { start, end } = currentTrim();
      const playhead = $('[data-playhead]');
      if (playhead && video.duration) playhead.style.left = `${(video.currentTime / video.duration) * 100}%`;
      const time = $('[data-live="player-time"]');
      if (time) time.textContent = `${fmtDuration(video.currentTime)} / ${fmtDuration(video.duration || 0)}`;
      if (state.loopTrim && video.currentTime >= end && !video.paused) {
        video.currentTime = start;
        video.play().catch(() => {});
      }
    });
  }

  const pointerMode = { mode: null, pointerId: null, track: null };

  const secondsAt = (clientX) => {
    const rect = track.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    return ratio * jobDuration(job);
  };

  const moveHandle = (mode, clientX) => {
    const { start, end } = currentTrim();
    const seconds = Math.round(secondsAt(clientX) * 10) / 10;
    if (mode === 'in') applyTrim(Math.min(seconds, end - MIN_TRIM), end);
    else applyTrim(start, Math.max(seconds, start + MIN_TRIM));
  };

  track.addEventListener('pointerdown', (event) => {
    const handle = event.target.closest('[data-handle]');
    const mode = handle ? handle.dataset.handle : 'seek';
    pointerMode.mode = mode;
    pointerMode.pointerId = event.pointerId;

    const target = handle || track;
    try {
      target.setPointerCapture?.(event.pointerId);
    } catch {
      // pointer sintetis / sudah lepas: abaikan
    }
    event.preventDefault();

    if (mode === 'seek') {
      const videoEl = $('[data-trim-video]');
      if (videoEl) {
        videoEl.currentTime = secondsAt(event.clientX);
        updateTimelineUI();
      }
      return;
    }
    moveHandle(mode, event.clientX);
  });

  track.addEventListener('pointermove', (event) => {
    if (!pointerMode.mode || pointerMode.pointerId !== event.pointerId) return;
    if (pointerMode.mode === 'seek') return;
    moveHandle(pointerMode.mode, event.clientX);
  });

  const endDrag = (event) => {
    if (pointerMode.pointerId !== event.pointerId) return;
    pointerMode.mode = null;
    pointerMode.pointerId = null;
  };

  track.addEventListener('pointerup', endDrag);
  track.addEventListener('pointercancel', endDrag);

  const inputStart = $('#trim-start');
  const inputEnd = $('#trim-end');
  inputStart?.addEventListener('change', () => {
    const start = parseClock(inputStart.value);
    const { end } = currentTrim();
    if (!Number.isFinite(start)) {
      toast('Format waktu pakai mm:ss atau hh:mm:ss', 'bad');
      updateTimelineUI();
      return;
    }
    applyTrim(start, end);
  });
  inputEnd?.addEventListener('change', () => {
    const endValue = parseClock(inputEnd.value);
    const { start } = currentTrim();
    if (!Number.isFinite(endValue)) {
      toast('Format waktu pakai mm:ss atau hh:mm:ss', 'bad');
      updateTimelineUI();
      return;
    }
    applyTrim(start, endValue);
  });

  window.addEventListener('resize', updateTimelineUI);
}

// Frame awal video sering hitam; lompat sedikit supaya panel tidak terlihat kosong.
function primeVideoPreview(video, job) {
  const seek = () => {
    if (video.dataset.primed) return;
    video.dataset.primed = '1';
    const target = job.trim?.start ?? Math.min(3, (video.duration || job.meta?.duration || 0) * 0.05);
    try {
      video.currentTime = Math.max(0, target);
    } catch {
      // abaikan
    }
  };
  if (video.readyState >= 1) seek();
  else video.addEventListener('loadedmetadata', seek, { once: true });
}

/* ==========================================================================
   Thumbnail composer
   ========================================================================== */

function jobThumb(job) {
  const variant =
    (job.variants || []).find((v) => v.id === (state.selectedVariant || job.selectedVariant)) ||
    (job.variants || [])[0];
  if (variant) return `/media/${job.id}/${encodeURIComponent(variant.file)}?v=${encodeURIComponent(job.updatedAt || '')}`;
  if (job.files?.sourceThumb) return `/media/${job.id}/source-thumb.jpg`;
  return job.meta?.thumbnail || '';
}

function sourceThumbUrl(job) {
  return job.files?.sourceThumb
    ? `/media/${job.id}/source-thumb.jpg?v=${encodeURIComponent(job.updatedAt || '')}`
    : '';
}

function frameUrl(job, file) {
  return `/media/${job.id}/${encodeURIComponent(file)}?v=${encodeURIComponent(job.updatedAt || '')}`;
}

function composerBackground(job) {
  if (!state.composer) state.composer = readCompose(job.id);
  const composer = state.composer;
  if (composer.source === 'frame' && composer.file) {
    return { url: frameUrl(job, composer.file), file: composer.file, label: 'Frame galeri' };
  }
  const source = sourceThumbUrl(job);
  if (source) return { url: source, file: 'source-thumb.jpg', label: 'Thumbnail asli' };
  const variant = (job.variants || []).find((v) => v.id === job.selectedVariant) || (job.variants || [])[0];
  if (variant) return { url: frameUrl(job, variant.file), file: variant.file, label: variant.label || 'Thumbnail' };
  return { url: '', file: '', label: '' };
}

function renderComposer(job) {
  if (!state.composer || state.composer.jobId !== job.id) {
    state.composer = { jobId: job.id, ...readCompose(job.id) };
  }
  const composer = state.composer;
  const background = composerBackground(job);
  const variants = job.variants || [];
  const frames = job.frames || [];
  const selected = state.selectedVariant || job.selectedVariant;
  const selectedVariant = variants.find((v) => v.id === selected);

  const previewStyle = background.url
    ? `style="transform:scale(${composer.zoom / 100});filter:brightness(${composer.brightness / 100})"`
    : '';

  return `<section class="card col-composer">
    <div class="card-head">
      <div>
        <p class="kicker">02 · Thumbnail Composer</p>
        <h2>Thumbnail Composer &amp; Text Studio</h2>
      </div>
      <span class="badge soft">${selectedVariant ? esc(selectedVariant.label) : 'Belum ada'}</span>
    </div>
    <div class="card-body">
      <div class="compose-stage">
        ${
          background.url
            ? `<img id="compose-img" src="${esc(background.url)}" alt="Pratinjau thumbnail" ${previewStyle} />`
            : `<div class="compose-empty">${icon('image')}<span>Belum ada gambar latar. Pilih frame atau upload foto.</span></div>`
        }
        <div class="compose-vignette" id="compose-vignette" style="opacity:${composer.vignette / 100}"></div>
        <span class="compose-badge">1920 × 1080</span>
        <span class="compose-tag">${esc(background.label || 'Kosong')}</span>
      </div>

      <div class="source-tabs" role="group" aria-label="Sumber gambar latar">
        <button type="button" data-source="source" aria-pressed="${
          composer.source === 'source' ? 'true' : 'false'
        }">${icon('youtube')} Thumbnail asli</button>
        <button type="button" data-source="frames" aria-pressed="${
          composer.source === 'frame' ? 'true' : 'false'
        }">${icon('camera')} Galeri frame</button>
        <button type="button" data-source="upload" aria-pressed="false">${icon('upload')} Upload foto</button>
      </div>
      <input id="compose-photo" type="file" accept="image/png,image/jpeg,image/webp" hidden />

      <div class="frame-gallery" data-gallery>
        ${[sourceThumbUrl(job) ? { file: 'source-thumb.jpg', url: sourceThumbUrl(job), label: 'Asli' } : null]
          .concat(frames.map((file, index) => ({ file, url: frameUrl(job, file), label: `F${index + 1}` })))
          .filter(Boolean)
          .map(
            (item, index) => `<button class="frame-thumb" type="button" data-frame="${esc(
              item.file,
            )}" aria-pressed="${
              (composer.source === 'frame' && composer.file === item.file) ||
              (composer.source === 'source' && item.file === 'source-thumb.jpg')
                ? 'true'
                : 'false'
            }" title="${esc(item.label)}"><img src="${esc(item.url)}" alt="" loading="lazy" /><span>${esc(
              item.label,
            )}</span></button>`,
          )
          .join('') || '<p class="hint">Frame belum tersedia.</p>'}
      </div>

      <div class="filter-grid">
        <div class="field">
          <div class="slider-row"><span>Zoom latar</span><span class="slider-value" data-out="zoom">${
            composer.zoom
          }%</span></div>
          <input type="range" data-filter="zoom" min="100" max="200" value="${composer.zoom}" />
        </div>
        <div class="field">
          <div class="slider-row"><span>Brightness</span><span class="slider-value" data-out="brightness">${
            composer.brightness
          }%</span></div>
          <input type="range" data-filter="brightness" min="60" max="140" value="${composer.brightness}" />
        </div>
        <div class="field">
          <div class="slider-row"><span>Vignette</span><span class="slider-value" data-out="vignette">${
            composer.vignette
          }%</span></div>
          <input type="range" data-filter="vignette" min="0" max="80" value="${composer.vignette}" />
        </div>
      </div>

      <div class="compose-actions">
        <button class="btn primary" type="button" data-action="studio-open">${icon('type')} Buka Studio Teks</button>
        <button class="btn" type="button" data-action="download-full">${icon('download')} Download Full PNG</button>
        <button class="btn ghost" type="button" data-action="download-text">${icon('type')} Teks transparan</button>
      </div>

      <div class="variant-strip">
        ${variants
          .map(
            (variant) => `<button class="variant-chip" type="button" data-variant="${esc(
              variant.id,
            )}" aria-pressed="${selected === variant.id}" title="${esc(variant.label)}"><img src="/media/${
              job.id
            }/${esc(variant.file)}?v=${encodeURIComponent(job.updatedAt || '')}" alt="" loading="lazy" /><span>${esc(
              variant.label,
            )}</span></button>`,
          )
          .join('')}
      </div>
    </div>
  </section>`;
}

function syncComposerPreview(job) {
  if (!state.composer || state.composer.jobId !== job.id) {
    state.composer = { jobId: job.id, ...readCompose(job.id) };
  }
  const img = $('#compose-img');
  if (img) {
    img.style.transform = `scale(${state.composer.zoom / 100})`;
    img.style.filter = `brightness(${state.composer.brightness / 100})`;
  }
  const vignette = $('#compose-vignette');
  if (vignette) vignette.style.opacity = String(state.composer.vignette / 100);
}

// Studio mengirim balik nilai filter latar supaya komposer tetap sinkron.
function applyComposeFromStudio(data) {
  const job = state.job;
  if (!job || data?.jobId !== job.id) return;
  if (!state.composer || state.composer.jobId !== job.id) {
    state.composer = { jobId: job.id, ...readCompose(job.id) };
  }
  const filters = data.filters || {};
  const zoom = Number(filters.zoom);
  const brightness = Number(filters.brightness);
  const vignette = Number(filters.vignette);
  if (Number.isFinite(zoom)) state.composer.zoom = clamp(zoom, 100, 200);
  if (Number.isFinite(brightness)) state.composer.brightness = clamp(brightness, 60, 140);
  if (Number.isFinite(vignette)) state.composer.vignette = clamp(vignette, 0, 80);

  writeCompose(job.id);
  ['zoom', 'brightness', 'vignette'].forEach((name) => {
    const input = $(`[data-filter="${name}"]`);
    const out = $(`[data-out="${name}"]`);
    if (input) input.value = String(state.composer[name]);
    if (out) out.textContent = `${state.composer[name]}%`;
  });
  syncComposerPreview(job);
}

function applyComposeFilter(name, value) {
  const job = state.job;
  if (!job || !state.composer) return;
  state.composer[name] = Number(value);
  if (name === 'zoom') state.composer.zoom = clamp(Number(value), 100, 200);
  if (name === 'brightness') state.composer.brightness = clamp(Number(value), 60, 140);
  if (name === 'vignette') state.composer.vignette = clamp(Number(value), 0, 80);

  const out = $(`[data-out="${name}"]`);
  if (out) out.textContent = `${state.composer[name]}%`;
  syncComposerPreview(job);
  writeCompose(job.id);
  patchStudioState(job.id, {
    zoom: state.composer.zoom,
    brightness: state.composer.brightness,
    vignette: state.composer.vignette,
  });
}

function chooseComposeSource(source, file = '') {
  const job = state.job;
  if (!job || !state.composer) return;
  state.composer.source = source === 'frame' ? 'frame' : 'source';
  state.composer.file = source === 'frame' ? file : '';
  writeCompose(job.id);

  const background = composerBackground(job);
  if (background.url) {
    patchStudioState(job.id, {
      photo: { url: background.url, name: background.label },
    });
  }
  renderNew();
}

async function uploadComposePhoto(file) {
  const job = state.job;
  if (!job || !file) return;
  if (file.size > 6 * 1024 * 1024) {
    toast('Foto latar maksimal 6 MB', 'bad');
    return;
  }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Gagal membaca file'));
    reader.readAsDataURL(file);
  });
  try {
    const { job: fresh } = await api(`/api/jobs/${job.id}/frames`, {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    });
    const frame = (fresh.frames || []).slice(-1)[0];
    await applyJob(fresh);
    if (frame) {
      state.composer = { ...readCompose(fresh.id), source: 'frame', file: frame };
      writeCompose(fresh.id);
      patchStudioState(fresh.id, { photo: { url: frameUrl(fresh, frame), name: 'Foto upload' } });
      renderNew();
    }
    toast('Foto latar ditambahkan ke galeri', 'ok');
  } catch (error) {
    toast(error.message, 'bad');
  }
}

/* ==========================================================================
   Studio thumbnail (iframe)
   ========================================================================== */

function openStudio(job) {
  if (!job) {
    toast('Buka job dulu sebelum membuat thumbnail', 'bad');
    return;
  }
  if (!studio || !studioFrame) return;

  const background = composerBackground(job);
  if (background.url) {
    patchStudioState(job.id, {
      photo: { url: background.url, name: background.label },
      ...(state.composer
        ? {
            zoom: state.composer.zoom,
            brightness: state.composer.brightness,
            vignette: state.composer.vignette,
          }
        : {}),
    });
  }

  studioTitle.textContent = job.meta?.title || `Job ${job.id}`;
  state.studioJobId = job.id;
  studioFrame.src = `/thumb-text.html?embed=1&job=${encodeURIComponent(job.id)}&t=${Date.now()}`;
  studio.hidden = false;
  studio.setAttribute('aria-hidden', 'false');
  document.body.classList.add('studio-open');
}

function closeStudio() {
  if (!studio) return;
  studio.hidden = true;
  studio.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('studio-open');
}

async function receiveStudioThumbnail(data) {
  const jobId = data?.jobId || state.studioJobId;
  if (!jobId || !data?.dataUrl) return;
  const current = state.job?.id === jobId ? state.job : null;
  if (!current) {
    toast('Job studio tidak aktif lagi. Buka job lalu coba lagi.', 'bad');
    return;
  }
  try {
    const { job: fresh } = await api(`/api/jobs/${jobId}/thumbnail`, {
      method: 'POST',
      body: JSON.stringify({ dataUrl: data.dataUrl }),
    });
    state.selectedVariant = fresh.selectedVariant;
    state.renderedKey = '';
    await applyJob(fresh);
    closeStudio();
    toast('Thumbnail dari studio sudah dipasang', 'ok');
  } catch (error) {
    toast(error.message, 'bad');
  }
}

/* ==========================================================================
   Job lifecycle
   ========================================================================== */

function startPoll() {
  clearInterval(state.poll);
  state.poll = null;
  const job = state.job;
  if (!job) return;
  if (!['queued', 'working', 'uploading'].includes(job.status)) return;

  state.poll = setInterval(async () => {
    if (!state.job || state.polling) return;
    state.polling = true;
    try {
      const { job: fresh } = await api(`/api/jobs/${state.job.id}`);
      await applyJob(fresh);
    } catch {
      clearInterval(state.poll);
      state.poll = null;
    } finally {
      state.polling = false;
    }
  }, 1000);
}

async function openJob(id, targetView = 'new') {
  try {
    const { job } = await api(`/api/jobs/${id}`);
    state.renderedKey = '';
    state.publishJobId = null;
    await applyJob(job);
    if (location.hash !== `#/${targetView}`) location.hash = `#/${targetView}`;
    else setView(targetView);
    startPoll();
  } catch (error) {
    toast(error.message, 'bad');
  }
}

async function applyJob(job, { rebuild = true } = {}) {
  const previous = state.job;
  if (job.id !== state.draftJobId) {
    state.draftJobId = job.id;
    state.draft = job.draft ? { ...job.draft, tags: [...(job.draft.tags || [])] } : null;
    state.selectedVariant = job.selectedVariant;
    state.thumbText = job.thumbText || '';
    state.composer = { jobId: job.id, ...readCompose(job.id) };
    state.trimJobId = job.id;
    state.trimStart = job.trim?.start ?? 0;
    state.trimEnd = job.trim?.end ?? (Number(job.meta?.duration) || 0);
  } else if (job.draft && !state.draft) {
    state.draft = { ...job.draft, tags: [...(job.draft.tags || [])] };
  }

  state.job = job;
  const index = state.jobs.findIndex((item) => item.id === job.id);
  if (index >= 0) state.jobs[index] = job;
  updateShell();

  if (state.view === 'new') {
    const key = jobKey(job);
    if (rebuild && key !== state.renderedKey) renderNew();
    else updateLive(job);
  }

  if (state.view === 'publish') {
    const active = document.activeElement;
    const typing = active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) && viewPublish.contains(active);
    const key = jobKey(job);
    if (!typing && key !== state.publishKey) {
      state.publishKey = key;
      renderPublish();
    } else {
      updatePublishLive(job);
    }
  }

  if (state.view === 'history') renderHistory();

  if (previous && previous.status !== job.status) {
    if (job.status === 'ready') toast('Video siap. Atur potongan lalu publish.', 'ok');
    if (job.status === 'done') toast('Upload selesai.', 'ok');
    if (job.status === 'error') toast(job.error || 'Proses gagal', 'bad');
  }

  startPoll();
}

function updateLive(job) {
  const status = $('[data-live="status"]');
  if (status) {
    status.dataset.status = job.status;
    const dot = status.querySelector('.dot');
    if (dot) dot.dataset.state = dotFor(job);
    const text = status.querySelector('[data-live="status-text"]');
    if (text) text.textContent = STATUS[job.status] || job.status;
  }

  const bar = $('.progress-strip .bar > i');
  if (bar) bar.style.setProperty('--p', (job.progress || 0) / 100);
  const message = $('.progress-strip [data-live="message"]');
  if (message) {
    message.textContent =
      job.status === 'uploading'
        ? job.upload?.phase === 'thumbnail'
          ? 'Memasang thumbnail'
          : 'Mengunggah video'
        : job.message || 'Memproses';
  }
}

async function startJob(url) {
  if (state.busy) return;
  const value = String(url || '').trim();
  if (!value) {
    toast('Tempel link YouTube dulu', 'bad');
    $('#url-input')?.focus();
    return;
  }

  state.busy = true;
  const form = $('#paste-form');
  const button = form?.querySelector('button[type="submit"]');
  if (button) {
    button.disabled = true;
    button.innerHTML = 'Menyiapkan…';
  }

  try {
    const { job } = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ url: value }) });
    state.jobs.unshift(job);
    state.draftJobId = null;
    state.job = job;
    state.renderedKey = '';
    renderNew();
    updateShell();
    startPoll();
  } catch (error) {
    toast(error.message, 'bad');
    if (button) {
      button.disabled = false;
      button.innerHTML = `${icon('download')} Fetch`;
    }
  } finally {
    state.busy = false;
  }
}

function uploadLocalFile(file) {
  if (!file || state.busy) return;
  if (!file.type.startsWith('video/') && !/\.(mp4|webm|mov|m4v)$/i.test(file.name)) {
    toast('Pilih file video MP4/WebM/MOV', 'bad');
    return;
  }
  if (file.size > 4 * 1024 * 1024 * 1024) {
    toast('File maksimal 4 GB', 'bad');
    return;
  }

  state.busy = true;
  const meter = $('#upload-meter');
  const bar = $('#upload-bar');
  const pct = $('#upload-pct');
  const label = $('#upload-label');
  if (meter) meter.hidden = false;
  if (label) label.textContent = `Mengunggah ${file.name}`;

  const xhr = new XMLHttpRequest();
  xhr.open('POST', `/api/jobs/local?name=${encodeURIComponent(file.name)}`);
  xhr.setRequestHeader('content-type', file.type || 'video/mp4');

  xhr.upload.onprogress = (event) => {
    if (!event.lengthComputable) return;
    const value = Math.round((event.loaded / event.total) * 100);
    if (bar) bar.style.setProperty('--p', value / 100);
    if (pct) pct.textContent = `${value}%`;
  };

  xhr.onload = async () => {
    state.busy = false;
    if (xhr.status >= 200 && xhr.status < 300) {
      try {
        const { job } = JSON.parse(xhr.responseText);
        state.jobs.unshift(job);
        state.draftJobId = null;
        state.job = job;
        state.renderedKey = '';
        renderNew();
        updateShell();
        startPoll();
        toast('File lokal masuk. Metadata & thumbnail sedang disiapkan.', 'ok');
      } catch {
        toast('Server mengirim respons tidak dikenal', 'bad');
      }
    } else {
      let message = `Upload gagal (${xhr.status})`;
      try {
        message = JSON.parse(xhr.responseText).error || message;
      } catch {
        // abaikan
      }
      toast(message, 'bad');
    }
    if (meter) meter.hidden = true;
    if (bar) bar.style.setProperty('--p', 0);
    if (pct) pct.textContent = '0%';
  };

  xhr.onerror = () => {
    state.busy = false;
    if (meter) meter.hidden = true;
    toast('Upload terputus. Coba lagi.', 'bad');
  };

  xhr.send(file);
}

/* ==========================================================================
   Publish
   ========================================================================== */

function ensureDraft(job) {
  if (!state.draft) {
    state.draft = job?.draft
      ? { ...job.draft, tags: [...(job.draft.tags || [])] }
      : {
          title: job?.meta?.title || '',
          description: '',
          tags: [],
          privacy: 'private',
          categoryId: '22',
          madeForKids: false,
        };
  }
  if (!Array.isArray(state.draft.tags)) state.draft.tags = [];
  return state.draft;
}

function suggestedTitle(job) {
  const lines = studioLines(job.id);
  if (!lines.length) return '';
  return lines.join(' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

function autoSyncTitle(job, draft) {
  if (state.publishJobId === job.id) return;
  state.publishJobId = job.id;
  const suggestion = suggestedTitle(job);
  const original = String(job.meta?.title || '').trim();
  if (suggestion && (!draft.title || draft.title.trim() === original)) {
    draft.title = suggestion;
  }
}

function cleanDescription(job, draft) {
  const lines = studioLines(job.id);
  const title = String(draft.title || job.meta?.title || '').trim();
  const blocks = [];
  if (title) blocks.push(title);

  const hook = lines.filter((line) => line && line.toLowerCase() !== title.toLowerCase()).join(' — ');
  if (hook) blocks.push(`${hook}.`);

  blocks.push(
    'Tonton sampai habis dan jangan lupa like, komentar, serta subscribe untuk konten berikutnya.',
  );

  const tags = (draft.tags || [])
    .slice(0, 8)
    .map((tag) => `#${String(tag).replace(/[^\p{L}\p{N}_]/gu, '')}`)
    .filter((tag) => tag.length > 1);
  if (tags.length) blocks.push(tags.join(' '));

  return blocks.join('\n\n').slice(0, 5000);
}

function renderPublish() {
  const job = state.job;
  if (!job) {
    viewPublish.innerHTML = `<div class="empty-state">
      <span class="feature-icon">${icon('youtube')}</span>
      <h2>Belum ada job aktif</h2>
      <p>Buka atau buat job dulu di Workspace. Setelah video siap, semua metadata di sini terisi otomatis.</p>
      <a class="btn primary" href="#/new">${icon('film')} Ke Workspace</a>
    </div>`;
    return;
  }

  const draft = ensureDraft(job);
  autoSyncTitle(job, draft);
  state.publishKey = jobKey(job);

  const connected = Boolean(state.config?.auth?.connected);
  const thumb = jobThumb(job);
  const upload = job.upload;
  const done = job.status === 'done' && upload?.videoId;
  const canUpload =
    job.status === 'ready' && Boolean(job.files?.video) && (job.variants || []).length > 0;

  let extra = '';
  if (upload?.error) {
    extra += `<div class="notice" data-tone="bad">${icon('alert')}<span>${esc(upload.error)}</span></div>`;
  }
  if (upload?.thumbError) {
    extra += `<div class="notice" data-tone="warn">${icon('alert')}<span>Video terunggah, tetapi thumbnail gagal dipasang: ${esc(
      upload.thumbError,
    )}. Ganti manual di YouTube Studio.</span></div>`;
  }
  if (job.warning) {
    extra += `<div class="notice" data-tone="warn">${icon('alert')}<span>${esc(job.warning)}</span></div>`;
  }

  const result = upload?.videoId
    ? `<div class="result">
        <div class="result-head">${icon('check')} Terunggah${upload.thumbSet === false ? ' tanpa thumbnail' : ''}</div>
        <div class="result-url">
          <input type="text" readonly value="${esc(
            upload.url || `https://www.youtube.com/watch?v=${upload.videoId}`,
          )}" aria-label="Link video" />
          <button class="btn" type="button" data-copy="${esc(
            upload.url || `https://www.youtube.com/watch?v=${upload.videoId}`,
          )}" data-copy-label="Link video disalin">${icon('copy')} Salin</button>
          <a class="btn" href="${esc(
            upload.url || `https://www.youtube.com/watch?v=${upload.videoId}`,
          )}" target="_blank" rel="noreferrer">${icon('external')} Buka</a>
        </div>
      </div>`
    : '';

  const progress =
    job.status === 'uploading'
      ? `<div class="progress" data-live="upload-progress">
          <div class="progress-meta mono">
            <span data-live="upload-phase">${upload?.phase === 'thumbnail' ? 'Memasang thumbnail' : 'Mengunggah video'}</span>
            <span data-live="upload-pct">${upload?.pct ?? 0}%</span>
          </div>
          <div class="bar"><i style="--p:${(upload?.pct ?? 0) / 100}"></i></div>
        </div>`
      : '';

  viewPublish.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">Publish YT</p>
        <h1>Publish ke YouTube</h1>
        <p>Judul otomatis mengikuti teks thumbnail. Deskripsi dibuat bersih tanpa credit, watermark, atau link.</p>
      </div>
      <span class="status" data-status="${job.status}">
        <span class="dot" data-state="${dotFor(job)}"></span>${STATUS[job.status] || job.status}
      </span>
    </div>

    <div class="publish-grid">
      <section class="card">
        <div class="card-head">
          <div><p class="kicker">Metadata</p><h2>Judul, deskripsi &amp; tag</h2></div>
          <span class="badge mono">${job.trim ? `${fmtDuration(job.trim.start)}–${fmtDuration(job.trim.end)}` : 'durasi penuh'}</span>
        </div>
        <div class="card-body">
          <div class="form-grid">
            <div class="field">
              <div class="sync-row">
                <label for="f-title">Judul</label>
                <span class="spacer"></span>
                <button class="btn ghost sm" type="button" data-action="sync-title">${icon('refresh')} Sinkron dari teks thumbnail</button>
              </div>
              <input id="f-title" type="text" maxlength="100" data-field="title" value="${esc(draft.title || '')}" />
              <span class="counter mono" data-counter="title">${String(draft.title || '').length}/100</span>
            </div>

            <div class="field">
              <div class="sync-row">
                <label for="f-desc">Deskripsi</label>
                <span class="spacer"></span>
                <button class="btn ghost sm" type="button" data-action="generate-desc">${icon('spark')} Generate Deskripsi Bersih</button>
              </div>
              <textarea id="f-desc" maxlength="5000" data-field="description">${esc(draft.description || '')}</textarea>
              <span class="counter mono" data-counter="description">${String(draft.description || '').length}/5000</span>
            </div>

            <div class="field">
              <label>Tag</label>
              <div class="tag-box" id="tag-box">
                <div id="tag-chips" style="display:contents">
                  ${(draft.tags || [])
                    .map(
                      (tag) =>
                        `<span class="tag-pill">${esc(tag)}<button type="button" data-remove-tag="${esc(
                          tag,
                        )}" aria-label="Hapus tag ${esc(tag)}">${icon('x')}</button></span>`,
                    )
                    .join('')}
                </div>
                <input id="tag-input" type="text" placeholder="Tambah tag lalu Enter" autocomplete="off" />
              </div>
              <span class="counter mono" data-counter="tags">${(draft.tags || []).length}/20 tag</span>
            </div>

            <div class="row-2">
              <div class="field">
                <span class="field-label">Visibilitas</span>
                <div class="segmented" role="group" aria-label="Visibilitas">
                  ${[
                    ['public', 'Public'],
                    ['unlisted', 'Unlisted'],
                    ['private', 'Private'],
                  ]
                    .map(
                      ([value, label]) =>
                        `<button type="button" data-privacy="${value}" aria-pressed="${
                          (draft.privacy || 'private') === value
                        }">${label}</button>`,
                    )
                    .join('')}
                </div>
              </div>
              <div class="field">
                <label for="f-cat">Kategori</label>
                <select id="f-cat" data-field="categoryId">${categoryOptions(draft.categoryId)}</select>
              </div>
            </div>

            <label class="check">
              <input type="checkbox" data-field="madeForKids" ${draft.madeForKids ? 'checked' : ''} />
              <span>Ditujukan untuk anak-anak</span>
            </label>
          </div>
        </div>
      </section>

      <aside class="publish-side">
        <section class="card">
          <div class="card-body" style="display:flex;flex-direction:column;gap:12px">
            <div class="publish-preview">
              ${thumb ? `<img src="${esc(thumb)}" alt="Thumbnail video" />` : '<span class="ph">Tanpa thumbnail</span>'}
            </div>
            <div>
              <div class="history-title">${esc(draft.title || job.meta?.title || 'Tanpa judul')}</div>
              <div class="history-sub">${esc(job.meta?.channel || '')} · ${
                job.trim
                  ? `${fmtDuration(job.trim.end - job.trim.start)} dipotong`
                  : `${fmtDuration(job.meta?.duration || 0)} penuh`
              }</div>
            </div>

            ${result}

            <div class="quota-note">
              ${icon('alert')}
              <span>Upload memakai 1.600 unit kuota harian YouTube API. Satu akun biasanya cukup untuk enam upload per hari.</span>
            </div>

            ${
              done
                ? `<a class="btn block" href="#/history">${icon('history')} Lihat di History Upload</a>`
                : `<label class="check">
                    <input type="checkbox" id="rights" />
                    <span>Saya punya hak atau izin untuk mengunggah video ini.</span>
                  </label>
                  <button class="btn primary block" type="button" data-action="publish" ${
                    canUpload && connected ? '' : 'disabled'
                  }>${icon('upload')} ${job.status === 'uploading' ? 'Mengunggah…' : 'Publish ke YouTube'}</button>
                  ${
                    !connected
                      ? `<a class="btn ghost block sm" href="#/settings">${icon('youtube')} Hubungkan channel dulu</a>`
                      : ''
                  }
                  ${
                    !canUpload && job.status !== 'uploading'
                      ? `<p class="hint">Tombol aktif setelah video berstatus Siap dan punya thumbnail.</p>`
                      : ''
                  }`
            }
            ${progress}
            ${extra}
          </div>
        </section>
      </aside>
    </div>
  `;
}

function updatePublishLive(job) {
  const pct = $('[data-live="upload-pct"]');
  if (pct && job.upload) {
    pct.textContent = `${job.upload.pct ?? 0}%`;
    const phase = $('[data-live="upload-phase"]');
    if (phase) phase.textContent = job.upload.phase === 'thumbnail' ? 'Memasang thumbnail' : 'Mengunggah video';
    const bar = $('[data-live="upload-progress"] .bar > i');
    if (bar) bar.style.setProperty('--p', (job.upload.pct ?? 0) / 100);
  }
}

function categoryOptions(selected) {
  return CATEGORIES.map(
    ([id, label]) =>
      `<option value="${id}" ${id === String(selected) ? 'selected' : ''}>${esc(label)}</option>`,
  ).join('');
}

function updateCounters() {
  const title = $('#f-title');
  const desc = $('#f-desc');
  const tCount = $('[data-counter="title"]');
  const dCount = $('[data-counter="description"]');
  if (title && tCount) tCount.textContent = `${title.value.length}/100`;
  if (desc && dCount) dCount.textContent = `${desc.value.length}/5000`;
}

function renderTagChips(draft) {
  const host = $('#tag-chips');
  if (!host) return;
  host.innerHTML = (draft.tags || [])
    .map(
      (tag) =>
        `<span class="tag-pill">${esc(tag)}<button type="button" data-remove-tag="${esc(
          tag,
        )}" aria-label="Hapus tag ${esc(tag)}">${icon('x')}</button></span>`,
    )
    .join('');
  const counter = $('[data-counter="tags"]');
  if (counter) counter.textContent = `${(draft.tags || []).length}/20 tag`;
}

function addTag(value) {
  const draft = state.draft;
  if (!draft) return;
  const tag = String(value || '').trim().slice(0, 40);
  if (!tag) return;
  if (!draft.tags.includes(tag) && draft.tags.length < 20) draft.tags.push(tag);
  renderTagChips(draft);
  saveDraftSoon();
}

function saveDraftSoon() {
  if (!state.job || !state.draft) return;
  clearTimeout(state.formTimer);
  const jobId = state.job.id;
  state.formTimer = setTimeout(async () => {
    try {
      await api(`/api/jobs/${jobId}`, {
        method: 'PATCH',
        body: JSON.stringify({ draft: state.draft }),
      });
    } catch {
      // draft juga dikirim saat publish; gagal autosave tidak memblokir
    }
  }, 700);
}

/* ==========================================================================
   History
   ========================================================================== */

function historyThumb(job) {
  return jobThumb(job);
}

function trimSummary(job) {
  if (!job.trim) return `${fmtDuration(job.meta?.duration || 0)} penuh`;
  return `${fmtDuration(job.trim.end - job.trim.start)} · ${fmtDuration(job.trim.start)}–${fmtDuration(
    job.trim.end,
  )}`;
}

function historyTitle(job) {
  return job.draft?.title || job.meta?.title || job.url || 'Tanpa judul';
}

function historySub(job) {
  if (job.upload?.videoId) return `YouTube · ${job.upload.videoId}`;
  return job.meta?.channel || '';
}

function historyActions(job, mobile = false) {
  const uploaded = job.status === 'done' && job.upload?.videoId;
  return `
    <button class="btn soft ${mobile ? 'grow' : ''}" type="button" data-edit="${job.id}">${icon(
      'scissors',
    )} Edit Potong &amp; Thumbnail</button>
    <button class="btn ${mobile ? 'grow' : ''}" type="button" data-edit-desc="${job.id}">${icon(
      'edit',
    )} Edit Deskripsi</button>
    ${
      uploaded
        ? `<a class="btn ghost sm" href="${esc(
            job.upload.url || `https://www.youtube.com/watch?v=${job.upload.videoId}`,
          )}" target="_blank" rel="noreferrer" title="Buka di YouTube">${icon('external')}</a>`
        : ''
    }
    ${
      uploaded && !job.upload.thumbSet
        ? `<button class="btn ${mobile ? 'grow' : ''}" type="button" data-push-thumb="${job.id}" title="Pasang thumbnail ke video yang sudah terunggah">${icon(
            'image',
          )} Pasang Thumbnail</button>`
        : ''
    }
    <button class="icon-btn small" type="button" data-delete="${job.id}" title="Hapus job">${icon(
      'trash',
    )}</button>
  `;
}

function renderHistory() {
  const jobs = state.jobs || [];
  const rows = jobs
    .map((job) => {
      const meta = job.meta || {};
      const thumb = historyThumb(job);
      return `<div class="history-row">
        <div class="history-video">
          ${
            thumb
              ? `<img src="${esc(thumb)}" alt="" loading="lazy" />`
              : `<span class="ph">${icon('image')}</span>`
          }
          <div style="min-width:0">
            <div class="history-title">${esc(historyTitle(job))}</div>
            <div class="history-sub">${esc(historySub(job))} · <span class="mono">${fmtDuration(
              meta.duration || 0,
            )}</span></div>
          </div>
        </div>
        <div class="history-meta mono">${esc(trimSummary(job))}</div>
        <div><span class="status" data-status="${job.status}"><span class="dot" data-state="${dotFor(
          job,
        )}"></span>${STATUS[job.status] || job.status}</span></div>
        <div class="history-meta mono">${fmtDate(job.createdAt)}</div>
        <div class="history-actions">${historyActions(job)}</div>
      </div>`;
    })
    .join('');

  const cards = jobs
    .map((job) => {
      const meta = job.meta || {};
      const thumb = historyThumb(job);
      return `<article class="history-card">
        <div class="history-card-top">
          ${
            thumb
              ? `<img src="${esc(thumb)}" alt="" loading="lazy" />`
              : `<span class="ph">${icon('image')}</span>`
          }
          <div class="history-card-info">
            <strong>${esc(historyTitle(job))}</strong>
            <span>${esc(historySub(job))}</span>
            <span class="mono">${esc(trimSummary(job))}</span>
            <span class="status" data-status="${job.status}"><span class="dot" data-state="${dotFor(
              job,
            )}"></span>${STATUS[job.status] || job.status}</span>
          </div>
        </div>
        <div class="history-card-foot">${historyActions(job, true)}</div>
      </article>`;
    })
    .join('');

  viewHistory.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">History Upload</p>
        <h1>Riwayat video</h1>
        <p>${jobs.length} job tersimpan. Thumbnail, durasi potong, dan metadata bisa diedit ulang.</p>
      </div>
      <a class="btn primary" href="#/new">${icon('upload')} Upload baru</a>
    </div>
    ${
      jobs.length
        ? `<div class="history-table">
            <div class="history-head">
              <span>Video</span><span>Potongan</span><span>Status</span><span>Dibuat</span><span style="text-align:right">Aksi</span>
            </div>
            ${rows}
          </div>
          <div class="history-cards">${cards}</div>`
        : `<div class="empty-state">
            <span class="feature-icon">${icon('history')}</span>
            <h2>Belum ada video</h2>
            <p>Tempel link YouTube atau unggah MP4 lokal di Workspace. Riwayat akan menampilkan thumbnail dan durasi potongnya di sini.</p>
            <a class="btn primary" href="#/new">${icon('film')} Mulai dari Workspace</a>
          </div>`
    }
  `;
  scrollActiveTab('history');
  requestAnimationFrame(() => requestAnimationFrame(() => scrollActiveTab('history')));
}

/* ==========================================================================
   Settings
   ========================================================================== */

function renderSettings() {
  const c = state.config || {
    oauth: { clientId: '', clientSecretSet: false, redirectUri: '' },
    auth: { connected: false, channel: null },
    defaults: { privacy: 'unlisted', categoryId: '22', tags: '', credit: true, suffix: '' },
  };
  const t = state.tools || {};
  const auth = c.auth || {};
  const channel = auth.channel;
  const configured = Boolean(c.oauth.clientId && c.oauth.clientSecretSet);

  viewSettings.innerHTML = `
    <div class="page-head">
      <div>
        <p class="eyebrow">Pengaturan</p>
        <h1>Koneksi &amp; default upload</h1>
        <p>Channel YouTube, aplikasi OAuth, dan status alat lokal.</p>
      </div>
    </div>

    <div class="settings-grid">
      <div class="stack">
        <section class="panel">
          <div class="panel-head">
            <h2>Koneksi YouTube</h2>
            <span class="status" data-status="${auth.connected ? 'done' : 'queued'}">
              <span class="dot" data-state="${auth.connected ? 'ok' : 'idle'}"></span>
              ${auth.connected ? 'Terhubung' : 'Belum terhubung'}
            </span>
          </div>
          <div class="panel-body">
            <div class="connect-box">
              ${
                channel?.avatar
                  ? `<img class="avatar" src="${esc(channel.avatar)}" alt="" referrerpolicy="no-referrer" />`
                  : `<span class="avatar"></span>`
              }
              <div style="min-width:0">
                <div class="connect-title">${esc(channel?.title || 'Belum ada channel')}</div>
                <div class="connect-sub">${esc(
                  channel?.handle || (auth.connected ? 'Channel YouTube' : 'Hubungkan channel untuk mengunggah'),
                )}</div>
              </div>
              <div style="margin-left:auto;display:flex;gap:6px">
                ${
                  auth.connected
                    ? `<a class="btn ghost sm" href="/api/auth/google" title="Minta ulang izin (mis. untuk mengubah visibilitas video)">${icon(
                        'youtube',
                      )} Perbarui izin</a>
                       <button class="icon-btn" type="button" data-action="refresh-channel" title="Muat ulang channel">${icon(
                         'refresh',
                       )}</button>
                       <button class="btn danger sm" type="button" data-action="disconnect">Putuskan</button>`
                    : `<a class="btn primary sm" href="/api/auth/google" ${
                        configured ? '' : 'aria-disabled="true" style="pointer-events:none;opacity:.45"'
                      }>${icon('youtube')} Hubungkan</a>`
                }
              </div>
            </div>

            ${
              configured
                ? ''
                : `<div class="notice" data-tone="warn" style="margin-top:14px">${icon(
                    'alert',
                  )}<span>Isi Client ID dan Client secret dari Google Cloud dulu. Redirect URI di bawah harus terdaftar persis.</span></div>`
            }

            <ol class="steps">
              <li class="step"><span class="step-num mono">1</span><span>Aktifkan <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">YouTube Data API v3</a> di project Google Cloud.</span></li>
              <li class="step"><span class="step-num mono">2</span><span>Buat OAuth client tipe <em>Web application</em>, lalu tambahkan redirect URI di bawah.</span></li>
              <li class="step"><span class="step-num mono">3</span><span>Tempel Client ID dan secret, simpan, lalu klik Hubungkan.</span></li>
            </ol>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head"><h2>Aplikasi OAuth</h2><span class="badge mono">disimpan lokal</span></div>
          <div class="panel-body form-grid">
            <div class="field">
              <label for="s-client-id">Client ID</label>
              <input id="s-client-id" type="text" value="${esc(c.oauth.clientId)}" placeholder="…apps.googleusercontent.com" />
            </div>
            <div class="field">
              <label for="s-client-secret">Client secret</label>
              <input id="s-client-secret" type="password" value="" placeholder="${
                c.oauth.clientSecretSet ? 'Tersimpan — isi untuk mengganti' : 'GOCSPX-…'
              }" autocomplete="off" />
            </div>
            <div class="field">
              <label>Redirect URI</label>
              <div class="copy-row">
                <code id="redirect-uri">${esc(c.oauth.redirectUri)}</code>
                <button class="btn sm" type="button" data-copy="${esc(
                  c.oauth.redirectUri,
                )}" data-copy-label="Redirect URI disalin">${icon('copy')} Salin</button>
              </div>
            </div>
            <div class="form-actions">
              <button class="btn primary" type="button" data-action="save-oauth">Simpan</button>
            </div>
          </div>
        </section>
      </div>

      <div class="stack">
        <section class="panel">
          <div class="panel-head"><h2>Default upload</h2></div>
          <div class="panel-body form-grid">
            <div class="field">
              <label for="s-privacy">Privasi</label>
              <select id="s-privacy">
                <option value="public" ${c.defaults.privacy === 'public' ? 'selected' : ''}>Publik</option>
                <option value="unlisted" ${c.defaults.privacy === 'unlisted' ? 'selected' : ''}>Unlisted</option>
                <option value="private" ${c.defaults.privacy === 'private' ? 'selected' : ''}>Privat</option>
              </select>
            </div>
            <div class="field">
              <label for="s-category">Kategori</label>
              <select id="s-category">${categoryOptions(c.defaults.categoryId)}</select>
            </div>
            <div class="field">
              <label for="s-tags">Tag tambahan</label>
              <input id="s-tags" type="text" value="${esc(c.defaults.tags)}" placeholder="pisahkan dengan koma" />
            </div>
            <div class="field">
              <label for="s-suffix">Akhiran judul</label>
              <input id="s-suffix" type="text" value="${esc(c.defaults.suffix)}" placeholder="opsional" maxlength="60" />
            </div>
            <label class="check">
              <input type="checkbox" id="s-credit" ${c.defaults.credit ? 'checked' : ''} />
              <span>Cantumkan link sumber dan nama channel asal di deskripsi</span>
            </label>
            <div class="form-actions">
              <button class="btn primary" type="button" data-action="save-defaults">Simpan</button>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head"><h2>Alat &amp; penyimpanan</h2></div>
          <div class="panel-body">
            <div class="tool-row">
              <div class="tool-name">
                <strong>yt-dlp</strong>
                <span>${esc(t.ytdlp?.version ? `versi ${t.ytdlp.version}` : 'belum terpasang')}</span>
              </div>
              <span class="dot" data-state="${t.ytdlp?.ok ? 'ok' : 'bad'}"></span>
              <button class="btn sm" type="button" data-action="install">${
                t.ytdlp?.ok ? 'Perbarui' : 'Pasang'
              }</button>
            </div>
            <div class="tool-row">
              <div class="tool-name">
                <strong>ffmpeg</strong>
                <span>${esc(t.ffmpeg?.version ? t.ffmpeg.version : 'tidak ditemukan')}</span>
              </div>
              <span class="dot" data-state="${t.ffmpeg?.ok ? 'ok' : 'bad'}"></span>
            </div>
            <div class="tool-row">
              <div class="tool-name">
                <strong>Penyimpanan</strong>
                <span>${fmtBytes(state.storage.total)} total · ${fmtBytes(state.storage.videos)} file video</span>
              </div>
              <button class="btn sm" type="button" data-action="cleanup" ${
                state.storage.videos ? '' : 'disabled'
              }>Hapus video selesai</button>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel-head"><h2>Tentang</h2></div>
          <div class="panel-body about">
            <p>reUploader berjalan lokal di ${esc(state.config?.origin || location.origin)}. Client secret dan token YouTube disimpan di <span class="mono">data/config.json</span> dan tidak dikirim ke mana pun selain Google.</p>
            <p>Gunakan hanya untuk video yang kamu miliki atau sudah diizinkan. Upload ulang tanpa hak dapat melanggar kebijakan YouTube.</p>
          </div>
        </section>
      </div>
    </div>
  `;
}

async function saveOAuth() {
  const clientId = $('#s-client-id')?.value.trim() || '';
  const clientSecret = $('#s-client-secret')?.value.trim() || '';
  try {
    const { config } = await api('/api/config', {
      method: 'PUT',
      body: JSON.stringify({
        oauth: {
          clientId,
          clientSecret,
          redirectUri: state.config?.oauth?.redirectUri,
        },
      }),
    });
    state.config = config;
    renderSettings();
    updateShell();
    toast('Aplikasi OAuth disimpan', 'ok');
  } catch (error) {
    toast(error.message, 'bad');
  }
}

async function saveDefaults() {
  try {
    const { config } = await api('/api/config', {
      method: 'PUT',
      body: JSON.stringify({
        defaults: {
          privacy: $('#s-privacy')?.value,
          categoryId: $('#s-category')?.value,
          tags: $('#s-tags')?.value || '',
          suffix: $('#s-suffix')?.value || '',
          credit: $('#s-credit')?.checked ?? true,
        },
      }),
    });
    state.config = config;
    toast('Default upload disimpan', 'ok');
  } catch (error) {
    toast(error.message, 'bad');
  }
}

/* ==========================================================================
   Events: workspace
   ========================================================================== */

viewNew.addEventListener('submit', (event) => {
  if (event.target.id !== 'paste-form') return;
  event.preventDefault();
  startJob($('#url-input')?.value);
});

viewNew.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action], [data-variant], [data-copy], [data-preset], [data-source], [data-frame]');
  if (!button) return;

  if (button.dataset.copy) {
    copyText(button.dataset.copy, button.dataset.copyLabel || 'Disalin');
    return;
  }

  if (button.dataset.preset) {
    updatePreset(button.dataset.preset);
    return;
  }

  if (button.dataset.source) {
    const source = button.dataset.source;
    if (source === 'upload') {
      $('#compose-photo')?.click();
      return;
    }
    if (source === 'source') {
      chooseComposeSource('source');
      return;
    }
    const firstFrame = state.job?.frames?.[0];
    if (!firstFrame) {
      toast('Belum ada frame. Capture frame dulu dari video.', 'bad');
      return;
    }
    chooseComposeSource('frame', firstFrame);
    return;
  }

  if (button.dataset.frame) {
    chooseComposeSource('frame', button.dataset.frame);
    return;
  }

  if (button.dataset.variant) {
    const job = state.job;
    if (!job) return;
    state.selectedVariant = button.dataset.variant;
    $$('.variant-chip').forEach((item) => {
      item.setAttribute('aria-pressed', String(item.dataset.variant === state.selectedVariant));
    });
    try {
      const { job: fresh } = await api(`/api/jobs/${job.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ selectedVariant: state.selectedVariant }),
      });
      state.job = fresh;
      const index = state.jobs.findIndex((item) => item.id === fresh.id);
      if (index >= 0) state.jobs[index] = fresh;
      const img = $('#compose-img');
      const url = jobThumb(fresh);
      if (img && url) img.src = url;
    } catch (error) {
      toast(error.message, 'bad');
    }
    return;
  }

  const action = button.dataset.action;
  const job = state.job;

  if (action === 'paste') {
    try {
      const text = await navigator.clipboard.readText();
      const link = extractYoutubeLink(text);
      const input = $('#url-input');
      if (!link) {
        toast('Clipboard bukan link YouTube. Salin link videonya dulu.', 'bad');
      } else if (input) {
        input.value = link;
        input.focus();
      }
    } catch {
      toast('Clipboard tidak bisa dibaca. Tempel manual dengan Ctrl+V.', 'bad');
      $('#url-input')?.focus();
    }
    return;
  }

  if (action === 'sample') {
    if (state.jobs.length) {
      openJob(state.jobs[0].id, 'new');
      toast('Contoh: job terakhir dibuka tanpa mengunduh ulang.', 'ok');
      return;
    }
    const input = $('#url-input');
    if (input) {
      input.value = SAMPLE_URL;
      input.focus();
    }
    toast('Contoh link terisi. Klik Fetch untuk memproses.', 'ok');
    return;
  }

  if (action === 'local-upload') {
    $('#local-file')?.click();
    return;
  }

  if (action === 'new-job') {
    state.job = null;
    state.draft = null;
    state.draftJobId = null;
    state.renderedKey = '';
    renderNew();
    return;
  }

  if (action === 'studio-open') {
    openStudio(job);
    return;
  }

  if (action === 'download-full') {
    openStudio(job);
    toast('Gunakan tombol "Download Full Thumbnail" di studio.', 'ok');
    return;
  }

  if (action === 'download-text') {
    openStudio(job);
    toast('Gunakan tombol "Download Teks Transparan" di studio.', 'ok');
    return;
  }

  if (action === 'toggle-guide') {
    state.guide916 = !state.guide916;
    button.setAttribute('aria-pressed', String(state.guide916));
    const guide = $('[data-guide]');
    if (guide) guide.hidden = !state.guide916;
    return;
  }

  if (action === 'toggle-loop') {
    state.loopTrim = !state.loopTrim;
    button.setAttribute('aria-pressed', String(state.loopTrim));
    toast(state.loopTrim ? 'Loop Trim aktif' : 'Loop Trim mati', 'ok');
    return;
  }

  if (action === 'trim-preview') {
    if (!job) return;
    const video = $('[data-trim-video]');
    if (!video) return;
    const { start, end } = currentTrim();
    if (end - start < MIN_TRIM) {
      toast('Potongan minimal 2 detik', 'bad');
      return;
    }
    video.pause();
    video.currentTime = start;
    video.play().catch(() => {});
    video.ontimeupdate = () => {
      if (video.currentTime >= end) {
        video.pause();
        video.ontimeupdate = null;
      }
    };
    toast(`Preview ${fmtDuration(start)}–${fmtDuration(end)}`, 'ok');
    return;
  }

  if (action === 'capture-frame') {
    if (!job) return;
    const video = $('[data-trim-video]');
    if (!video || !video.videoWidth) {
      toast('Video belum siap untuk capture', 'bad');
      return;
    }
    const width = Math.min(1920, video.videoWidth);
    const height = Math.round((video.videoHeight / video.videoWidth) * width);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, width, height);

    const btn = button;
    btn.disabled = true;
    btn.innerHTML = 'Menyimpan…';
    try {
      const { job: fresh } = await api(`/api/jobs/${job.id}/frames`, {
        method: 'POST',
        body: JSON.stringify({ dataUrl: canvas.toDataURL('image/jpeg', 0.88) }),
      });
      await applyJob(fresh);
      const frame = (fresh.frames || []).slice(-1)[0];
      if (frame) {
        state.composer = { jobId: fresh.id, ...readCompose(fresh.id), source: 'frame', file: frame };
        writeCompose(fresh.id);
        patchStudioState(fresh.id, { photo: { url: frameUrl(fresh, frame), name: 'Frame capture' } });
        renderNew();
      }
      toast('Frame ditambahkan ke galeri thumbnail', 'ok');
    } catch (error) {
      toast(error.message, 'bad');
      btn.disabled = false;
      btn.innerHTML = `${icon('camera')} Capture Frame`;
    }
    return;
  }

  if (action === 'trim-save' || action === 'trim-reset') {
    if (!job) return;
    const isReset = action === 'trim-reset';
    const { duration, start, end } = currentTrim();
    const full = isReset || (start <= 0.2 && duration > 0 && end >= duration - 0.2);

    if (!isReset) {
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        toast('Waktu selesai harus lebih besar dari waktu mulai', 'bad');
        return;
      }
      if (end - start < MIN_TRIM) {
        toast('Potongan minimal 2 detik', 'bad');
        return;
      }
    }

    button.disabled = true;
    button.textContent = 'Menyimpan…';
    try {
      const { job: fresh } = await api(`/api/jobs/${job.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ trim: full ? null : { start, end } }),
      });
      state.trimJobId = fresh.id;
      state.trimStart = fresh.trim?.start ?? 0;
      state.trimEnd = fresh.trim?.end ?? (Number(fresh.meta?.duration) || 0);
      state.renderedKey = '';
      await applyJob(fresh);
      toast(
        full ? 'Video dipakai utuh' : `Potongan ${fmtDuration(start)}–${fmtDuration(end)} disimpan`,
        'ok',
      );
    } catch (error) {
      toast(error.message, 'bad');
      button.disabled = false;
      button.innerHTML = `${icon('scissors')} Simpan potongan`;
    }
    return;
  }

  if (action === 'delete') {
    const target = job || state.job;
    if (!target) return;
    if (!confirm('Hapus job ini beserta file videonya?')) return;
    try {
      await api(`/api/jobs/${target.id}`, { method: 'DELETE' });
      state.jobs = state.jobs.filter((item) => item.id !== target.id);
      state.job = null;
      state.draft = null;
      state.draftJobId = null;
      state.renderedKey = '';
      renderNew();
      updateShell();
      toast('Job dihapus', 'ok');
    } catch (error) {
      toast(error.message, 'bad');
    }
  }
});

viewNew.addEventListener('input', (event) => {
  const target = event.target;
  if (target.dataset.filter) {
    applyComposeFilter(target.dataset.filter, target.value);
    return;
  }
  if (target.dataset.field) {
    const field = target.dataset.field;
    if (!state.draft) state.draft = {};
    if (field === 'tags') {
      state.draft.tags = target.value
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean);
    } else if (field === 'madeForKids') {
      state.draft.madeForKids = target.checked;
    } else {
      state.draft[field] = target.value;
    }
    updateCounters();
    saveDraftSoon();
  }
  if (target.dataset.thumbText !== undefined) state.thumbText = target.value;
});

viewNew.addEventListener('change', (event) => {
  const target = event.target;

  if (target.id === 'local-file') {
    const file = target.files && target.files[0];
    target.value = '';
    if (file) uploadLocalFile(file);
    return;
  }

  if (target.id === 'compose-photo') {
    const file = target.files && target.files[0];
    target.value = '';
    if (file) uploadComposePhoto(file);
    return;
  }

  if (target.dataset.field === 'madeForKids') {
    if (!state.draft) state.draft = {};
    state.draft.madeForKids = target.checked;
    saveDraftSoon();
  }
  if (target.dataset.field === 'categoryId') {
    if (!state.draft) state.draft = {};
    state.draft.categoryId = target.value;
    saveDraftSoon();
  }
});

viewNew.addEventListener('click', (event) => {
  const privacy = event.target.closest('[data-privacy]');
  if (!privacy || !state.draft) return;
  state.draft.privacy = privacy.dataset.privacy;
  $$('[data-privacy]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.privacy === state.draft.privacy));
  });
  saveDraftSoon();
});

/* ==========================================================================
   Events: publish
   ========================================================================== */

viewPublish.addEventListener('input', (event) => {
  const target = event.target;
  if (target.dataset.field) {
    const field = target.dataset.field;
    if (!state.draft) return;
    if (field === 'madeForKids') state.draft.madeForKids = target.checked;
    else state.draft[field] = target.value;
    updateCounters();
    saveDraftSoon();
  }
  if (target.id === 'tag-input') state.tagDraft = target.value;
});

viewPublish.addEventListener('keydown', (event) => {
  if (event.target.id !== 'tag-input') return;
  if (event.key === 'Enter' || event.key === ',') {
    event.preventDefault();
    addTag(event.target.value);
    event.target.value = '';
    state.tagDraft = '';
  }
  if (event.key === 'Backspace' && !event.target.value && state.draft?.tags?.length) {
    state.draft.tags.pop();
    renderTagChips(state.draft);
    saveDraftSoon();
  }
});

viewPublish.addEventListener('change', (event) => {
  const target = event.target;
  if (target.dataset.field === 'madeForKids') {
    if (state.draft) state.draft.madeForKids = target.checked;
    saveDraftSoon();
  }
  if (target.dataset.field === 'categoryId') {
    if (state.draft) state.draft.categoryId = target.value;
    saveDraftSoon();
  }
});

viewPublish.addEventListener('click', async (event) => {
  const remove = event.target.closest('[data-remove-tag]');
  if (remove) {
    if (!state.draft) return;
    state.draft.tags = state.draft.tags.filter((tag) => tag !== remove.dataset.removeTag);
    renderTagChips(state.draft);
    saveDraftSoon();
    return;
  }

  const privacy = event.target.closest('[data-privacy]');
  if (privacy && state.draft) {
    state.draft.privacy = privacy.dataset.privacy;
    $$('[data-privacy]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.privacy === state.draft.privacy));
    });
    saveDraftSoon();
    return;
  }

  const copy = event.target.closest('[data-copy]');
  if (copy) {
    copyText(copy.dataset.copy, copy.dataset.copyLabel || 'Disalin');
    return;
  }

  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action) return;
  const job = state.job;
  if (!job) return;
  const draft = ensureDraft(job);

  if (action === 'sync-title') {
    const suggestion = suggestedTitle(job);
    if (!suggestion) {
      toast('Teks thumbnail masih kosong. Buka studio dan tulis dulu.', 'bad');
      return;
    }
    draft.title = suggestion;
    const input = $('#f-title');
    if (input) input.value = suggestion;
    updateCounters();
    saveDraftSoon();
    toast('Judul disinkronkan dari teks thumbnail', 'ok');
    return;
  }

  if (action === 'generate-desc') {
    draft.description = cleanDescription(job, draft);
    const area = $('#f-desc');
    if (area) area.value = draft.description;
    updateCounters();
    saveDraftSoon();
    toast('Deskripsi bersih dibuat', 'ok');
    return;
  }

  if (action === 'publish') {
    if (!$('#rights')?.checked) {
      toast('Centang konfirmasi hak unggah dulu', 'bad');
      $('#rights')?.focus();
      return;
    }
    if (!state.config?.auth?.connected) {
      toast('Hubungkan channel YouTube dulu', 'bad');
      location.hash = '#/settings';
      return;
    }

    const button = event.target.closest('button');
    if (button) {
      button.disabled = true;
      button.innerHTML = 'Menyiapkan…';
    }
    try {
      const { job: fresh } = await api(`/api/jobs/${job.id}/upload`, {
        method: 'POST',
        body: JSON.stringify({
          ...draft,
          rights: true,
          variantId: state.selectedVariant || job.selectedVariant,
        }),
      });
      state.publishKey = '';
      await applyJob(fresh);
      if (state.view !== 'publish') location.hash = '#/publish';
      else renderPublish();
    } catch (error) {
      toast(error.message, 'bad');
      try {
        const { job: fresh } = await api(`/api/jobs/${job.id}`);
        await applyJob(fresh);
        renderPublish();
      } catch {
        // ignore
      }
    }
  }
});

/* ==========================================================================
   Events: history + settings
   ========================================================================== */

viewHistory.addEventListener('click', async (event) => {
  const edit = event.target.closest('[data-edit]');
  if (edit) {
    openJob(edit.dataset.edit, 'new');
    return;
  }

  const editDesc = event.target.closest('[data-edit-desc]');
  if (editDesc) {
    openJob(editDesc.dataset.editDesc, 'publish');
    return;
  }

  const pushThumb = event.target.closest('[data-push-thumb]');
  if (pushThumb) {
    const id = pushThumb.dataset.pushThumb;
    pushThumb.disabled = true;
    pushThumb.textContent = 'Mengunggah…';
    try {
      const { job } = await api(`/api/jobs/${id}/push-thumbnail`, { method: 'POST' });
      const index = state.jobs.findIndex((item) => item.id === id);
      if (index >= 0) state.jobs[index] = job;
      renderHistory();
      toast('Thumbnail terpasang di YouTube', 'ok');
    } catch (error) {
      toast(error.message, 'bad');
      try {
        const { job } = await api(`/api/jobs/${id}`);
        const index = state.jobs.findIndex((item) => item.id === id);
        if (index >= 0) state.jobs[index] = job;
        renderHistory();
      } catch {
        // ignore
      }
    }
    return;
  }

  const del = event.target.closest('[data-delete]');
  if (del) {
    if (!confirm('Hapus job ini beserta file videonya?')) return;
    try {
      await api(`/api/jobs/${del.dataset.delete}`, { method: 'DELETE' });
      state.jobs = state.jobs.filter((item) => item.id !== del.dataset.delete);
      if (state.job?.id === del.dataset.delete) {
        state.job = null;
        state.draft = null;
        state.draftJobId = null;
      }
      renderHistory();
      updateShell();
      toast('Job dihapus', 'ok');
    } catch (error) {
      toast(error.message, 'bad');
    }
  }
});

viewSettings.addEventListener('click', async (event) => {
  const copy = event.target.closest('[data-copy]');
  if (copy) {
    copyText(copy.dataset.copy, copy.dataset.copyLabel || 'Disalin');
    return;
  }

  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action) return;

  if (action === 'save-oauth') return saveOAuth();
  if (action === 'save-defaults') return saveDefaults();

  if (action === 'disconnect') {
    if (!confirm('Putuskan channel YouTube dari aplikasi ini?')) return;
    try {
      await api('/api/auth/logout', { method: 'POST', body: '{}' });
      const data = await api('/api/config');
      state.config = data.config;
      state.tools = data.tools;
      state.storage = data.storage;
      renderSettings();
      updateShell();
      toast('Channel diputuskan', 'ok');
    } catch (error) {
      toast(error.message, 'bad');
    }
    return;
  }

  if (action === 'refresh-channel') {
    try {
      const data = await api('/api/auth/refresh', { method: 'POST', body: '{}' });
      state.config = data.config;
      renderSettings();
      updateShell();
      toast('Channel dimuat ulang', 'ok');
    } catch (error) {
      toast(error.message, 'bad');
    }
    return;
  }

  if (action === 'install') {
    const button = event.target.closest('button');
    button.disabled = true;
    button.textContent = 'Mengunduh…';
    try {
      const { version } = await api('/api/tools/install', { method: 'POST', body: '{}' });
      const data = await api('/api/config');
      state.tools = data.tools;
      state.storage = data.storage;
      renderSettings();
      toast(`yt-dlp ${version} terpasang`, 'ok');
    } catch (error) {
      toast(error.message, 'bad');
      button.disabled = false;
      button.textContent = 'Coba lagi';
    }
    return;
  }

  if (action === 'cleanup') {
    if (!confirm('Hapus file video dari job yang sudah selesai? Thumbnail tetap disimpan.')) return;
    try {
      const { freed, storage } = await api('/api/storage/cleanup', {
        method: 'POST',
        body: '{}',
      });
      state.storage = storage;
      renderSettings();
      updateShell();
      toast(`${fmtBytes(freed)} dibebaskan`, 'ok');
    } catch (error) {
      toast(error.message, 'bad');
    }
  }
});

/* ==========================================================================
   Boot
   ========================================================================== */

window.addEventListener('hashchange', route);

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && studio && !studio.hidden) closeStudio();
});

document.addEventListener('click', (event) => {
  if (event.target.closest('[data-action="studio-close"]')) closeStudio();
});

studio?.addEventListener('click', (event) => {
  if (event.target === studio) closeStudio();
});

window.addEventListener('message', (event) => {
  if (event.origin !== location.origin) return;
  const data = event.data || {};
  if (data.type === 'reuploader:thumbnail') receiveStudioThumbnail(data);
  if (data.type === 'reuploader:compose') applyComposeFromStudio(data);
});

async function refreshHealth({ silent = true } = {}) {
  try {
    const data = await api('/api/health');
    state.config = data.config;
    state.tools = data.tools;
    state.storage = data.storage;
    updateShell();
    if (state.view === 'settings') {
      const active = document.activeElement;
      const typing = active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName);
      if (!typing) renderSettings();
    }
  } catch (error) {
    if (!silent) toast(error.message, 'bad');
  }
}

async function boot() {
  route();

  const params = new URLSearchParams(location.search);
  const connected = params.get('connected');
  const authError = params.get('auth_error');
  if (params.get('view')) {
    const view = params.get('view');
    if (VIEWS.includes(view)) location.hash = `#/${view}`;
  }
  if (params.toString()) {
    history.replaceState({}, '', location.pathname + location.hash);
  }

  const jobsTask = api('/api/jobs')
    .then((jobsData) => {
      state.jobs = jobsData.jobs || [];
      updateShell();
      if (state.view === 'history') renderHistory();
    })
    .catch((error) => toast(error.message, 'bad'));

  const configTask = api('/api/config')
    .then((configData) => {
      state.config = configData.config;
      state.tools = configData.tools;
      state.storage = configData.storage;
      updateShell();
      if (state.view === 'settings') renderSettings();
      if (state.view === 'publish') renderPublish();
    })
    .catch((error) => toast(error.message, 'bad'));

  await Promise.all([jobsTask, configTask]);
  route();

  if (connected) toast('Channel YouTube terhubung', 'ok');
  if (authError) toast(`Koneksi gagal: ${authError}`, 'bad');

  setInterval(refreshHealth, 25000);
}

boot();
