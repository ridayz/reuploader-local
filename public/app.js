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
};

const viewNew = $('#view-new');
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

/* Theme */

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('reuploader-theme', theme);
  const use = $('#theme-toggle use');
  if (use) use.setAttribute('href', theme === 'dark' ? '#i-moon' : '#i-sun');
}

function initTheme() {
  const stored = localStorage.getItem('reuploader-theme');
  setTheme(stored === 'light' ? 'light' : 'dark');
}

/* Shell */

function updateShell() {
  const auth = state.config?.auth;
  const connected = Boolean(auth?.connected);
  const name = auth?.channel?.title || 'Belum terhubung';

  $('#job-count').textContent = String(state.jobs.length);
  $('#channel-name').textContent = name;

  const channelDot = $('#channel-card .dot');
  if (channelDot) channelDot.dataset.state = connected ? 'ok' : 'idle';

  const conn = $('#conn-line');
  if (conn) {
    conn.innerHTML = `<span class="dot" data-state="${connected ? 'ok' : 'idle'}"></span> ${
      connected ? `YouTube · ${esc(auth.channel?.handle || auth.channel?.title || '')}` : 'YouTube belum terhubung'
    }`;
  }

  const storage = $('#storage-line');
  if (storage) {
    storage.textContent = `${fmtBytes(state.storage.total)} · ${fmtBytes(state.storage.videos)} video`;
  }
}

/* Routing */

const CRUMBS = { new: 'Upload baru', history: 'Riwayat', settings: 'Pengaturan' };

function setView(view) {
  state.view = view;
  $$('.nav-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.nav === view);
  });
  $('#crumb').textContent = CRUMBS[view] || 'Upload baru';
  viewNew.hidden = view !== 'new';
  viewHistory.hidden = view !== 'history';
  viewSettings.hidden = view !== 'settings';

  if (view === 'new') renderNew();
  if (view === 'history') renderHistory();
  if (view === 'settings') renderSettings();
}

function route() {
  const hash = location.hash.replace(/^#\/?/, '');
  setView(['new', 'history', 'settings'].includes(hash) ? hash : 'new');
}

/* New / workspace */

function renderNew() {
  const job = state.job;
  if (!job) {
    viewNew.innerHTML = renderLanding();
    return;
  }
  state.renderedKey = jobKey(job);
  viewNew.innerHTML = renderJob(job);
  bindJobForm(job);
}

function jobKey(job) {
  return [
    job.id,
    job.status,
    job.stage,
    job.variants?.length || 0,
    job.upload?.phase || '',
    job.error || '',
    job.warning || '',
    job.trim ? `${job.trim.start}-${job.trim.end}` : 'full',
  ].join('|');
}

function renderLanding() {
  const t = state.tools || {};
  const ytdlp = t.ytdlp?.version || 'belum terpasang';
  return `
    <div class="intro">
      <p class="eyebrow mono">Pipeline / 01 · 02 · 03</p>
      <h1>Tempel link. Ambil alih sisanya.</h1>
      <p class="lede">Unduh satu video YouTube, buat empat thumbnail yang benar-benar berbeda, lalu unggah ke channel sendiri.</p>
    </div>

    <form class="paste" id="paste-form">
      ${icon('link')}
      <input id="url-input" type="url" inputmode="url" autocomplete="off" spellcheck="false"
        placeholder="https://www.youtube.com/watch?v=..." aria-label="Link YouTube" />
      <button class="btn ghost" type="button" data-action="paste">${icon('clipboard')} Tempel</button>
      <button class="btn primary" type="submit">Proses ${icon('arrow')}</button>
    </form>
    <p class="hint mono">youtube.com/watch · youtu.be · /shorts · /live · yt-dlp ${esc(ytdlp)}</p>

    <div class="pipeline">
      <div class="pipeline-head">
        <h2>Cara kerja</h2>
        <span class="mono">satu job · satu video</span>
      </div>
      <div class="pipeline-row">
        <span class="pipeline-num mono">01</span>
        <div>
          <h3>Ambil sumber</h3>
          <p>Metadata dibaca lebih dulu, lalu video diunduh sampai 1080p. Tanpa playlist, tanpa antrean panjang.</p>
        </div>
        <span class="tool mono">yt-dlp</span>
      </div>
      <div class="pipeline-row">
        <span class="pipeline-num mono">02</span>
        <div>
          <h3>Bikin thumbnail berbeda</h3>
          <p>Empat varian dari thumbnail asli dan frame video: potongan, mirror, warna, dan tipografi yang tidak sama.</p>
        </div>
        <span class="tool mono">canvas</span>
      </div>
      <div class="pipeline-row">
        <span class="pipeline-num mono">03</span>
        <div>
          <h3>Upload ke channel</h3>
          <p>Judul, deskripsi, tag, privasi, dan thumbnail dipasang lewat YouTube Data API. Progres terlihat per persen.</p>
        </div>
        <span class="tool mono">data api</span>
      </div>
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

function stageState(job, key, index) {
  if (job.status === 'error' && job.stage === 'error') return 'pending';
  const current = stageIndex(job);
  if (job.status === 'done') return 'done';
  if (job.status === 'uploading' && key === 'upload') return 'active';
  if (job.status === 'uploading') return 'done';
  if (index < current) return 'done';
  if (index === current) return 'active';
  if (job.status === 'ready' && key === 'ready') return 'done';
  return 'pending';
}

function stagePct(job, key) {
  const current = stageIndex(job);
  const index = STAGES.findIndex(([k]) => k === key);
  if (job.status === 'done' || job.status === 'uploading') return '100';
  if (index < current) return '100';
  if (index === current) return String(job.progress || 0);
  return '';
}

function renderStages(job) {
  const rows = STAGES.filter(([key]) => key !== 'upload' || job.status === 'uploading' || job.status === 'done')
    .map(([key, label], index) => {
      const status = stageState(job, key, index);
      const pct = stagePct(job, key);
      return `
        <li class="stage" data-stage="${key}" data-state="${status}">
          <span class="stage-dot"></span>
          <span>${label}</span>
          <span class="stage-pct mono">${pct ? `${pct}%` : ''}</span>
        </li>`;
    })
    .join('');

  return `<div class="panel">
    <div class="panel-head"><h3>Proses</h3><span class="meta mono" data-live="stage">${esc(job.stage)}</span></div>
    <ul class="stages">${rows}</ul>
  </div>`;
}

function renderVariant(job, variant) {
  const selected = (state.selectedVariant || job.selectedVariant) === variant.id;
  return `
    <button class="variant" type="button" data-variant="${esc(variant.id)}" aria-pressed="${selected}">
      <span class="variant-img">
        <img src="/media/${job.id}/${esc(variant.file)}?v=${encodeURIComponent(
          job.updatedAt || '',
        )}" alt="Thumbnail ${esc(variant.label)}" loading="lazy" />
        <span class="variant-score mono">${
          variant.id === 'source'
            ? 'asli'
            : variant.score == null
              ? 'gambar sendiri'
              : `beda ${variant.score}%`
        }</span>
        <span class="variant-check">${icon('check')}</span>
      </span>
      <span class="variant-meta">
        <span class="variant-name">${esc(variant.label)}</span>
        <span class="variant-note">${esc(variant.note)}</span>
      </span>
    </button>`;
}

function renderVideoPanel(job) {
  if (!job.files?.video || !job.files.videoFile) return '';

  const duration = Number(job.meta?.duration) || 0;
  const start = job.trim ? job.trim.start : 0;
  const end = job.trim ? job.trim.end : duration;
  const src = `/media/${job.id}/${encodeURIComponent(job.files.videoFile)}`;
  const label = job.trim
    ? `potong ${fmtDuration(start)}–${fmtDuration(end)} · ${fmtDuration(Math.max(0, end - start))}`
    : 'durasi penuh';

  return `<section class="panel video-panel">
    <div class="panel-head">
      <h2>Video</h2>
      <span class="meta mono">${esc(label)}</span>
      <a class="btn ghost sm spacer" href="${esc(src)}" download title="Unduh video asli">${icon('download')} Unduh</a>
    </div>
    <div class="panel-body">
      <video class="video-preview" data-trim-video controls preload="metadata" src="${esc(src)}"></video>
      <div class="trim-grid">
        <div class="field">
          <label for="trim-start">Mulai</label>
          <input id="trim-start" class="mono" type="text" value="${fmtDuration(start)}" placeholder="0:00" />
        </div>
        <div class="field">
          <label for="trim-end">Selesai</label>
          <input id="trim-end" class="mono" type="text" value="${fmtDuration(end)}" placeholder="${
            duration ? fmtDuration(duration) : '0:00'
          }" />
        </div>
      </div>
      <div class="trim-actions">
        <button class="btn" type="button" data-action="trim-preview">${icon('play')} Preview potongan</button>
        <button class="btn primary" type="button" data-action="trim-save">${icon('scissors')} Simpan potongan</button>
        <button class="btn ghost" type="button" data-action="trim-reset" ${
          job.trim ? '' : 'disabled'
        }>${icon('x')} Pakai utuh</button>
      </div>
      <p class="hint">Format <span class="mono">mm:ss</span> atau <span class="mono">hh:mm:ss</span>. Potongan diterapkan saat upload; file asli tetap utuh.</p>
    </div>
  </section>`;
}

function renderThumbPanel(job) {
  const variants = job.variants || [];
  const body = variants.length
    ? `<div class="variants">${variants.map((v) => renderVariant(job, v)).join('')}</div>`
    : `<div class="variant-empty">${
        job.status === 'working' ? 'Thumbnail dibuat setelah video selesai diunduh' : 'Belum ada varian thumbnail'
      }</div>`;

  return `<section class="panel">
    <div class="panel-head">
      <h2>Thumbnail</h2>
      <span class="meta mono">${variants.length} varian · skor beda visual</span>
      <button class="btn ghost sm spacer" type="button" data-action="regen" ${
        job.files ? '' : 'disabled'
      }>${icon('refresh')} Acak ulang</button>
    </div>
    <div class="panel-body">
      ${body}
      <div class="thumb-actions">
        <button class="btn primary" type="button" data-action="studio-open" ${
          job.files ? '' : 'disabled'
        }>${icon('type')} Buat thumbnail</button>
        <button class="btn ghost" type="button" data-action="thumb-upload" ${
          job.files ? '' : 'disabled'
        }>${icon('upload')} Unggah gambar</button>
        <input id="thumb-file" type="file" accept="image/png,image/jpeg,image/webp" hidden />
      </div>
      <div class="thumb-tools">
        <input type="text" id="thumb-text" data-thumb-text maxlength="80"
          value="${esc(state.thumbText || job.thumbText || '')}"
          placeholder="Teks thumbnail, kosong = judul asli" ${job.files ? '' : 'disabled'} />
        <button class="btn" type="button" data-action="apply-text" ${job.files ? '' : 'disabled'}>Terapkan</button>
      </div>
    </div>
  </section>`;
}

function categoryOptions(selected) {
  return CATEGORIES.map(
    ([id, label]) =>
      `<option value="${id}" ${id === String(selected) ? 'selected' : ''}>${esc(label)}</option>`,
  ).join('');
}

function renderDraft(job) {
  const d = state.draft || job.draft || {
    title: '',
    description: '',
    tags: [],
    privacy: 'unlisted',
    categoryId: '22',
    madeForKids: false,
  };
  const disabled = job.draft ? '' : 'disabled';
  return `<section class="panel">
    <div class="panel-head"><h2>Detail video</h2><span class="meta mono">youtube data api</span></div>
    <div class="panel-body form-grid">
      <div class="field">
        <label for="f-title">Judul</label>
        <input id="f-title" type="text" maxlength="100" data-field="title" value="${esc(d.title)}" ${disabled} />
        <span class="counter mono" data-counter="title">${String(d.title || '').length}/100</span>
      </div>
      <div class="field">
        <label for="f-desc">Deskripsi</label>
        <textarea id="f-desc" maxlength="5000" data-field="description" ${disabled}>${esc(d.description)}</textarea>
        <span class="counter mono" data-counter="description">${String(d.description || '').length}/5000</span>
      </div>
      <div class="field">
        <label for="f-tags">Tag</label>
        <input id="f-tags" type="text" data-field="tags" value="${esc((d.tags || []).join(', '))}"
          placeholder="pisahkan dengan koma" ${disabled} />
      </div>
      <div class="row-2">
        <div class="field">
          <span class="field-label">Privasi</span>
          <div class="segmented" role="group" aria-label="Privasi">
            ${['public', 'unlisted', 'private']
              .map(
                (value) =>
                  `<button type="button" data-privacy="${value}" aria-pressed="${
                    (d.privacy || 'unlisted') === value
                  }" ${disabled}>${
                    value === 'public' ? 'Publik' : value === 'unlisted' ? 'Unlisted' : 'Privat'
                  }</button>`,
              )
              .join('')}
          </div>
        </div>
        <div class="field">
          <label for="f-cat">Kategori</label>
          <select id="f-cat" data-field="categoryId" ${disabled}>${categoryOptions(d.categoryId)}</select>
        </div>
      </div>
      <label class="check">
        <input type="checkbox" data-field="madeForKids" ${d.madeForKids ? 'checked' : ''} ${disabled} />
        <span>Ditujukan untuk anak-anak</span>
      </label>
    </div>
  </section>`;
}

function renderUpload(job) {
  const connected = Boolean(state.config?.auth?.connected);
  const canUpload =
    job.status === 'ready' && Boolean(job.files?.video) && (job.variants || []).length > 0;
  const upload = job.upload;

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
  if (upload?.videoId) {
    const url = upload.url || `https://www.youtube.com/watch?v=${upload.videoId}`;
    extra += `<div class="result">
      <div class="result-head">${icon('check')} Terunggah${upload.thumbSet === false ? ' tanpa thumbnail' : ''}</div>
      <div class="result-url">
        <input type="text" readonly value="${esc(url)}" aria-label="Link video" />
        <button class="btn" type="button" data-copy="${esc(url)}" data-copy-label="Link video disalin">${icon('copy')} Salin</button>
        <a class="btn" href="${esc(url)}" target="_blank" rel="noreferrer">${icon('external')} Buka</a>
      </div>
    </div>`;
  }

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

  return `<section class="panel upload-panel">
    <div class="panel-head"><h2>Upload</h2><span class="meta mono">${connected ? 'channel terhubung' : 'belum terhubung'}</span></div>
    <div class="panel-body">
      <div class="rights">
        <label class="check">
          <input type="checkbox" id="rights" />
          <span>Saya punya hak atau izin untuk mengunggah ulang video ini, dan mematuhi kebijakan konten YouTube.</span>
        </label>
      </div>
      <div class="upload-row">
        <p class="upload-note"><strong>Kuota.</strong> Upload memakai 1.600 unit dari kuota harian YouTube API. Satu akun biasanya cukup untuk enam upload per hari.</p>
        <button class="btn primary" type="button" data-action="upload" ${
          canUpload ? '' : 'disabled'
        }>${icon('upload')} ${job.status === 'uploading' ? 'Mengunggah' : 'Upload ke YouTube'}</button>
      </div>
      ${progress}
      ${extra}
    </div>
  </section>`;
}

function renderJob(job) {
  const meta = job.meta || {};
  const thumb = job.files?.sourceThumb
    ? `/media/${job.id}/source-thumb.jpg?v=${encodeURIComponent(job.updatedAt || '')}`
    : meta.thumbnail || '';

  return `
    <header class="job-head">
      <div>
        <div class="job-kicker mono">
          <span>JOB ${job.id}</span>
          <span>·</span>
          <span>${esc(meta.id || job.videoId)}</span>
        </div>
        <h1>${esc(meta.title || 'Membaca metadata')}</h1>
        <div class="job-sub">
          <span>${esc(meta.channel || '')}</span>
          ${meta.duration ? `<span class="mono">${fmtDuration(meta.duration)}</span>` : ''}
          ${meta.width ? `<span class="mono">${meta.width}×${meta.height}</span>` : ''}
          ${job.files?.videoSize ? `<span class="mono">${fmtBytes(job.files.videoSize)}</span>` : ''}
          ${meta.viewCount ? `<span class="mono">${fmtViews(meta.viewCount)} tayangan</span>` : ''}
        </div>
      </div>
      <div class="job-state">
        <span class="status" data-status="${job.status}" data-live="status">
          <span class="dot" data-state="${dotFor(job)}"></span>
          <span data-live="status-text">${STATUS[job.status] || job.status}</span>
        </span>
        <button class="icon-btn" type="button" data-action="delete" title="Hapus job">${icon('trash')}</button>
      </div>
    </header>
    <div class="transport"><i style="--p:${(job.progress || 0) / 100}"></i></div>
    <p class="hint mono" data-live="message">${esc(job.message || '')}</p>

    <div class="workspace">
      <aside class="rail">
        <div class="panel">
          <div class="panel-body">
            ${
              thumb
                ? `<img class="preview-img" src="${esc(thumb)}" alt="Sumber video" />`
                : `<div class="preview-img"></div>`
            }
            <p class="preview-title">${esc(meta.title || '—')}</p>
            <p class="preview-channel">${esc(meta.channel || '')}</p>
            <div class="facts">
              <div><div class="fact-label">Durasi</div><div class="fact-value mono">${
                meta.duration ? fmtDuration(meta.duration) : '—'
              }</div></div>
              <div><div class="fact-label">Resolusi</div><div class="fact-value mono">${
                meta.width ? `${meta.width}×${meta.height}` : '—'
              }</div></div>
              <div><div class="fact-label">File</div><div class="fact-value mono">${
                job.files?.videoSize ? fmtBytes(job.files.videoSize) : '—'
              }</div></div>
              <div><div class="fact-label">Tanggal</div><div class="fact-value mono">${esc(
                meta.uploadDate ? meta.uploadDate.replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3') : '—',
              )}</div></div>
            </div>
          </div>
        </div>
        ${renderStages(job)}
        ${
          job.status === 'error'
            ? `<div class="notice" data-tone="bad">${icon('alert')}<span>${esc(
                job.error || 'Proses gagal',
              )}</span></div>`
            : ''
        }
      </aside>

      <div class="stack">
        ${renderVideoPanel(job)}
        ${renderThumbPanel(job)}
        ${renderDraft(job)}
        ${renderUpload(job)}
      </div>
    </div>
  `;
}

function bindJobForm(job) {
  const title = $('#f-title');
  if (title && document.activeElement !== title) {
    // Values already come from state.draft.
  }
  updateCounters();
  primeVideoPreview(job);
}

// Frame awal video sering hitam; lompat sedikit supaya panel tidak terlihat kosong.
function primeVideoPreview(job) {
  const video = $('[data-trim-video]');
  if (!video) return;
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

function updateCounters() {
  const title = $('#f-title');
  const desc = $('#f-desc');
  const tCount = $('[data-counter="title"]');
  const dCount = $('[data-counter="description"]');
  if (title && tCount) tCount.textContent = `${title.value.length}/100`;
  if (desc && dCount) dCount.textContent = `${desc.value.length}/5000`;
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

  const transport = $('.transport > i');
  if (transport) transport.style.setProperty('--p', (job.progress || 0) / 100);

  const message = $('[data-live="message"]');
  if (message) message.textContent = job.message || '';

  const stageLabel = $('[data-live="stage"]');
  if (stageLabel) stageLabel.textContent = job.stage || '';

  $$('.stage').forEach((row) => {
    const key = row.dataset.stage;
    const index = STAGES.findIndex(([k]) => k === key);
    row.dataset.state = stageState(job, key, index);
    const pct = row.querySelector('.stage-pct');
    if (pct) {
      const value = stagePct(job, key);
      pct.textContent = value ? `${value}%` : '';
    }
  });

  const uploadPct = $('[data-live="upload-pct"]');
  if (uploadPct && job.upload) {
    uploadPct.textContent = `${job.upload.pct ?? 0}%`;
    const bar = $('[data-live="upload-progress"] .bar > i');
    if (bar) bar.style.setProperty('--p', (job.upload.pct ?? 0) / 100);
    const phase = $('[data-live="upload-phase"]');
    if (phase) {
      phase.textContent = job.upload.phase === 'thumbnail' ? 'Memasang thumbnail' : 'Mengunggah video';
    }
  }
}

async function applyJob(job, { rebuild = true } = {}) {
  const previous = state.job;
  if (job.id !== state.draftJobId) {
    state.draftJobId = job.id;
    state.draft = job.draft ? { ...job.draft, tags: [...(job.draft.tags || [])] } : null;
    state.selectedVariant = job.selectedVariant;
    state.thumbText = job.thumbText || '';
  } else if (job.draft && !state.draft) {
    state.draft = { ...job.draft, tags: [...(job.draft.tags || [])] };
  }

  state.job = job;
  const index = state.jobs.findIndex((item) => item.id === job.id);
  if (index >= 0) state.jobs[index] = job;
  updateShell();

  if (state.view === 'new') {
    const key = jobKey(job);
    if (rebuild && key !== state.renderedKey) {
      renderNew();
    } else {
      updateLive(job);
    }
  }

  if (previous && previous.status !== job.status) {
    if (job.status === 'ready') toast('Video siap. Pilih thumbnail lalu unggah.', 'ok');
    if (job.status === 'done') toast('Upload selesai.', 'ok');
    if (job.status === 'error') toast(job.error || 'Proses gagal', 'bad');
  }

  startPoll();
}

/* Studio thumbnail */

function openStudio(job) {
  if (!job) {
    toast('Buka job dulu sebelum membuat thumbnail', 'bad');
    return;
  }
  if (!studio || !studioFrame) return;

  studioTitle.textContent = job.meta?.title || `Job ${job.id}`;
  if (state.studioJobId !== job.id) {
    state.studioJobId = job.id;
    studioFrame.src = `/thumb-text.html?embed=1&job=${encodeURIComponent(job.id)}`;
  }
  studio.hidden = false;
  studio.setAttribute('aria-hidden', 'false');
  document.body.classList.add('studio-open');
  studioFrame.focus?.();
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
    } catch (error) {
      clearInterval(state.poll);
      state.poll = null;
    } finally {
      state.polling = false;
    }
  }, 1000);
}

async function openJob(id) {
  try {
    const { job } = await api(`/api/jobs/${id}`);
    state.renderedKey = '';
    await applyJob(job);
    if (location.hash !== '#/new') {
      location.hash = '#/new';
    }
    startPoll();
  } catch (error) {
    toast(error.message, 'bad');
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
      button.innerHTML = `Proses ${icon('arrow')}`;
    }
  } finally {
    state.busy = false;
  }
}

/* History */

function renderHistory() {
  const rows = state.jobs
    .map((job) => {
      const meta = job.meta || {};
      const variant =
        (job.variants || []).find((v) => v.id === job.selectedVariant) || (job.variants || [])[0];
      const thumb = variant
        ? `/media/${job.id}/${variant.file}?v=${encodeURIComponent(job.updatedAt || '')}`
        : job.files?.sourceThumb
          ? `/media/${job.id}/source-thumb.jpg`
          : meta.thumbnail || '';
      return `<div class="table-row" data-open="${job.id}" role="button" tabindex="0">
        <div class="cell-video">
          ${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy" />` : '<span class="ph"></span>'}
          <div style="min-width:0">
            <div class="cell-title">${esc(meta.title || job.url)}</div>
            <div class="cell-sub">${esc(meta.channel || '')}</div>
          </div>
        </div>
        <div class="cell-meta cell-source">${esc(meta.channel || '—')}</div>
        <div class="cell-meta cell-status">
          <span class="status" data-status="${job.status}"><span class="dot" data-state="${dotFor(
            job,
          )}"></span>${STATUS[job.status] || job.status}</span>
        </div>
        <div class="cell-meta cell-date mono">${fmtDate(job.createdAt)}</div>
        <div class="cell-actions">
          <button class="icon-btn small" type="button" data-open="${job.id}" title="Buka editor">${icon(
            'type',
          )}</button>
          <button class="icon-btn small" type="button" data-delete="${job.id}" title="Hapus">${icon(
            'trash',
          )}</button>
        </div>
      </div>`;
    })
    .join('');

  viewHistory.innerHTML = `
    <div class="page-head">
      <div>
        <h1>Riwayat</h1>
        <p>${state.jobs.length} job tersimpan. File video ada di folder <span class="mono">data/jobs</span>.</p>
      </div>
      <a class="btn primary" href="#/new">${icon('upload')} Upload baru</a>
    </div>
    <div class="table">
      <div class="table-head">
        <span>Video</span>
        <span class="col-source">Sumber</span>
        <span>Status</span>
        <span>Dibuat</span>
        <span></span>
      </div>
      ${rows || '<div class="table-empty">Belum ada job. Tempel satu link untuk mulai.</div>'}
    </div>
  `;
}

/* Settings */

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
        <h1>Pengaturan</h1>
        <p>Koneksi channel, default upload, dan status alat lokal.</p>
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
                    ? `<button class="icon-btn" type="button" data-action="refresh-channel" title="Muat ulang channel">${icon(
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
          <div class="panel-head"><h2>Aplikasi OAuth</h2><span class="meta mono">disimpan lokal</span></div>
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
          <div class="panel-head"><h2>Alat & penyimpanan</h2></div>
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
            <p>ReUploader berjalan lokal di ${esc(state.config?.origin || location.origin)}. Client secret dan token YouTube disimpan di <span class="mono">data/config.json</span> dan tidak dikirim ke mana pun selain Google.</p>
            <p style="margin-top:8px">Gunakan hanya untuk video yang kamu miliki atau sudah diizinkan. Upload ulang tanpa hak dapat melanggar kebijakan YouTube.</p>
          </div>
        </section>
      </div>
    </div>
  `;
}

/* Settings actions */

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

/* Events */

viewNew.addEventListener('submit', (event) => {
  if (event.target.id !== 'paste-form') return;
  event.preventDefault();
  startJob($('#url-input')?.value);
});

viewNew.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action], [data-variant], [data-copy]');
  if (!button) return;

  if (button.dataset.copy) {
    copyText(button.dataset.copy, button.dataset.copyLabel || 'Disalin');
    return;
  }

  if (button.dataset.variant) {
    const job = state.job;
    if (!job) return;
    state.selectedVariant = button.dataset.variant;
    $$('.variant').forEach((item) => {
      item.setAttribute('aria-pressed', String(item.dataset.variant === state.selectedVariant));
    });
    try {
      await api(`/api/jobs/${job.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ selectedVariant: state.selectedVariant }),
      });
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

  if (action === 'studio-open') {
    openStudio(job);
    return;
  }

  if (action === 'thumb-upload') {
    $('#thumb-file')?.click();
    return;
  }

  if (action === 'trim-preview') {
    if (!job) return;
    const video = $('[data-trim-video]');
    if (!video) return;
    const duration = Number(job.meta?.duration) || video.duration || 0;
    const start = parseClock($('#trim-start')?.value);
    const end = parseClock($('#trim-end')?.value);
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      toast('Format waktu pakai mm:ss atau hh:mm:ss', 'bad');
      return;
    }
    if (end <= start) {
      toast('Waktu selesai harus lebih besar dari waktu mulai', 'bad');
      return;
    }
    if (duration > 0 && start >= duration) {
      toast('Waktu mulai melebihi durasi video', 'bad');
      return;
    }
    const stop = duration > 0 ? Math.min(end, duration) : end;
    video.pause();
    video.currentTime = Math.max(0, start);
    video.play().catch(() => {});
    video.ontimeupdate = () => {
      if (video.currentTime >= stop) {
        video.pause();
        video.ontimeupdate = null;
      }
    };
    toast(`Preview ${fmtDuration(start)}–${fmtDuration(stop)}`, 'ok');
    return;
  }

  if (action === 'trim-save' || action === 'trim-reset') {
    if (!job) return;
    const isReset = action === 'trim-reset';
    const duration = Number(job.meta?.duration) || 0;
    const start = isReset ? 0 : parseClock($('#trim-start')?.value);
    const end = isReset ? duration : parseClock($('#trim-end')?.value);
    if (!isReset) {
      if (!Number.isFinite(start) || !Number.isFinite(end)) {
        toast('Format waktu pakai mm:ss atau hh:mm:ss', 'bad');
        return;
      }
      if (end <= start) {
        toast('Waktu selesai harus lebih besar dari waktu mulai', 'bad');
        return;
      }
    }
    const full = isReset || (start <= 0.2 && duration > 0 && end >= duration - 0.2);

    button.disabled = true;
    button.textContent = 'Menyimpan…';
    try {
      const { job: fresh } = await api(`/api/jobs/${job.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ trim: full ? null : { start, end } }),
      });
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

  if (action === 'regen') {
    if (!job) return;
    button.disabled = true;
    button.innerHTML = 'Membuat…';
    try {
      const text = $('#thumb-text')?.value || '';
      state.thumbText = text;
      const { job: fresh } = await api(`/api/jobs/${job.id}/thumbnails`, {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      state.selectedVariant = fresh.selectedVariant;
      state.renderedKey = '';
      await applyJob(fresh);
      toast('Thumbnail dibuat ulang', 'ok');
    } catch (error) {
      toast(error.message, 'bad');
      button.disabled = false;
      button.innerHTML = `${icon('refresh')} Acak ulang`;
    }
    return;
  }

  if (action === 'apply-text') {
    if (!job) return;
    button.disabled = true;
    button.textContent = 'Membuat…';
    try {
      const text = $('#thumb-text')?.value || '';
      state.thumbText = text;
      const { job: fresh } = await api(`/api/jobs/${job.id}/thumbnails`, {
        method: 'POST',
        body: JSON.stringify({ text }),
      });
      state.selectedVariant = fresh.selectedVariant;
      state.renderedKey = '';
      await applyJob(fresh);
      toast('Teks thumbnail diterapkan', 'ok');
    } catch (error) {
      toast(error.message, 'bad');
      button.disabled = false;
      button.textContent = 'Terapkan';
    }
    return;
  }

  if (action === 'upload') {
    if (!job) return;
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
    if (!state.draft) return;

    button.disabled = true;
    button.innerHTML = 'Menyiapkan…';
    try {
      const { job: fresh } = await api(`/api/jobs/${job.id}/upload`, {
        method: 'POST',
        body: JSON.stringify({
          ...state.draft,
          rights: true,
          variantId: state.selectedVariant,
        }),
      });
      await applyJob(fresh);
    } catch (error) {
      toast(error.message, 'bad');
      try {
        const { job: fresh } = await api(`/api/jobs/${job.id}`);
        await applyJob(fresh);
      } catch {
        // ignore
      }
    }
    return;
  }

  if (action === 'delete') {
    if (!job) return;
    if (!confirm('Hapus job ini beserta file videonya?')) return;
    try {
      await api(`/api/jobs/${job.id}`, { method: 'DELETE' });
      state.jobs = state.jobs.filter((item) => item.id !== job.id);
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
  if (target.dataset.field) {
    const field = target.dataset.field;
    if (!state.draft) state.draft = {};
    if (field === 'tags') {
      state.draft.tags = target.value.split(',').map((tag) => tag.trim()).filter(Boolean);
    } else if (field === 'madeForKids') {
      state.draft.madeForKids = target.checked;
    } else {
      state.draft[field] = target.value;
    }
    updateCounters();
    saveDraftSoon();
  }
  if (target.dataset.thumbText !== undefined) {
    state.thumbText = target.value;
  }
});

viewNew.addEventListener('change', (event) => {
  const target = event.target;

  if (target.id === 'thumb-file') {
    const file = target.files && target.files[0];
    target.value = '';
    if (!file || !state.job) return;
    if (file.size > 8 * 1024 * 1024) {
      toast('Gambar maksimal 8 MB', 'bad');
      return;
    }
    const jobId = state.job.id;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const { job: fresh } = await api(`/api/jobs/${jobId}/thumbnail`, {
          method: 'POST',
          body: JSON.stringify({ dataUrl: reader.result }),
        });
        state.selectedVariant = fresh.selectedVariant;
        state.renderedKey = '';
        await applyJob(fresh);
        toast('Gambar thumbnail dipasang', 'ok');
      } catch (error) {
        toast(error.message, 'bad');
      }
    };
    reader.readAsDataURL(file);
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
      // draft is also sent on upload; a failed autosave is not blocking
    }
  }, 700);
}

viewHistory.addEventListener('click', async (event) => {
  const del = event.target.closest('[data-delete]');
  if (del) {
    event.stopPropagation();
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
    return;
  }

  const row = event.target.closest('[data-open]');
  if (row) openJob(row.dataset.open);
});

viewHistory.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const row = event.target.closest('[data-open]');
  if (!row) return;
  event.preventDefault();
  openJob(row.dataset.open);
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

/* Boot */

$('#theme-toggle').addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(next);
});

window.addEventListener('hashchange', route);

/* Studio thumbnail: tutup, klik luar, dan pesan dari iframe */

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
  initTheme();
  route();

  const params = new URLSearchParams(location.search);
  const connected = params.get('connected');
  const authError = params.get('auth_error');
  if (params.get('view')) {
    const view = params.get('view');
    if (['new', 'history', 'settings'].includes(view)) {
      location.hash = `#/${view}`;
    }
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
    })
    .catch((error) => toast(error.message, 'bad'));

  await Promise.all([jobsTask, configTask]);
  route();

  if (connected) toast('Channel YouTube terhubung', 'ok');
  if (authError) toast(`Koneksi gagal: ${authError}`, 'bad');

  setInterval(refreshHealth, 25000);
}

boot();
