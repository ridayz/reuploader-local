import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  HOST,
  JOBS_DIR,
  ORIGIN,
  PORT,
  PUBLIC_DIR,
  getConfig,
  publicConfig,
  saveConfig,
} from './src/config.mjs';
import {
  addCapturedFrame,
  cancelJob,
  cleanupVideos,
  createJob,
  getJob,
  importLocalVideo,
  listJobs,
  pushThumbnail,
  regenerateThumbnails,
  removeJob,
  setCustomThumbnail,
  storageUsage,
  updateJob,
  uploadJob,
} from './src/jobs.mjs';
import { installYtdlp, toolStatus } from './src/tools.mjs';
import { buildAuthUrl, disconnect, exchangeCode, refreshChannel } from './src/youtube.mjs';
import { formatBytes, inside, safeName, shortId } from './src/util.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

const oauthStates = new Map();
let toolsCache = { at: 0, value: null };

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

function redirect(res, location) {
  res.writeHead(302, { location, 'cache-control': 'no-store' });
  res.end();
}

function readBody(req, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('Body terlalu besar'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('JSON tidak valid'));
      }
    });
    req.on('error', reject);
  });
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  return origin === ORIGIN || origin === `http://localhost:${PORT}`;
}

// Terima upload file besar (MP4 lokal) langsung ke disk, tanpa menahan di memori.
function receiveFile(req, target, limit = 4 * 1024 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(target);
    let size = 0;
    let failed = false;

    const fail = (error) => {
      if (failed) return;
      failed = true;
      out.destroy();
      req.unpipe(out);
      reject(error);
    };

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) fail(new Error('File terlalu besar (maks 4 GB)'));
    });
    req.on('error', fail);
    out.on('error', fail);
    out.on('finish', () => {
      if (failed) return;
      if (!size) return reject(new Error('File kosong'));
      resolve(size);
    });
    req.pipe(out);
  });
}

async function tools() {
  if (toolsCache.value && Date.now() - toolsCache.at < 30_000) return toolsCache.value;
  const value = await toolStatus();
  toolsCache = { at: Date.now(), value };
  return value;
}

function mimeFor(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

function serveFile(req, res, file, { range = true, cache = 'no-cache' } = {}) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return json(res, 404, { error: 'File tidak ditemukan' });
  }
  if (!stat.isFile()) return json(res, 404, { error: 'Bukan file' });

  const headers = {
    'content-type': mimeFor(file),
    'cache-control': cache,
    'accept-ranges': range ? 'bytes' : 'none',
    'x-content-type-options': 'nosniff',
  };

  const rangeHeader = range ? req.headers.range : null;
  if (rangeHeader) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
    if (match) {
      let start = match[1] ? Number(match[1]) : 0;
      let end = match[2] ? Number(match[2]) : stat.size - 1;
      if (!match[1] && match[2]) {
        start = Math.max(0, stat.size - Number(match[2]));
        end = stat.size - 1;
      }
      start = Math.max(0, Math.min(start, stat.size - 1));
      end = Math.max(start, Math.min(end, stat.size - 1));
      res.writeHead(206, {
        ...headers,
        'content-range': `bytes ${start}-${end}/${stat.size}`,
        'content-length': end - start + 1,
      });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
  }

  res.writeHead(200, { ...headers, 'content-length': stat.size });
  if (req.method === 'HEAD') return res.end();
  return fs.createReadStream(file).pipe(res);
}

function serveStatic(req, res, pathname) {
  const relative = decodeURIComponent(pathname).replace(/^\/+/, '');
  const target = path.join(PUBLIC_DIR, relative || 'index.html');
  if (!inside(PUBLIC_DIR, target)) return json(res, 403, { error: 'Akses ditolak' });
  const file = fs.existsSync(target) && fs.statSync(target).isDirectory()
    ? path.join(target, 'index.html')
    : target;
  if (!fs.existsSync(file)) return json(res, 404, { error: 'Tidak ditemukan' });
  const ext = path.extname(file);
  const cache = ['.woff2', '.png', '.jpg', '.svg', '.ico'].includes(ext)
    ? 'public, max-age=86400'
    : 'no-cache';
  return serveFile(req, res, file, { range: false, cache });
}

async function api(req, res, url) {
  const { pathname, searchParams } = url;

  if (req.method === 'GET' && pathname === '/api/health') {
    return json(res, 200, {
      ok: true,
      version: '2.0.0',
      origin: ORIGIN,
      config: publicConfig(),
      tools: await tools(),
      storage: storageUsage(),
      jobs: listJobs().length,
    });
  }

  if (req.method === 'GET' && pathname === '/api/jobs') {
    return json(res, 200, { jobs: listJobs() });
  }

  if (req.method === 'POST' && pathname === '/api/jobs') {
    const body = await readBody(req);
    const job = createJob(String(body.url || ''));
    return json(res, 201, { job });
  }

  if (req.method === 'POST' && pathname === '/api/jobs/local') {
    const id = shortId();
    const dir = path.join(JOBS_DIR, id);
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, 'source.mp4');
    try {
      await receiveFile(req, target);
      const job = await importLocalVideo(id, searchParams.get('name') || 'video.mp4');
      return json(res, 201, { job });
    } catch (error) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw error;
    }
  }

  const jobMatch = pathname.match(/^\/api\/jobs\/([a-f0-9]{8})(?:\/([a-z-]+))?$/);
  if (jobMatch) {
    const [, id, action] = jobMatch;

    if (!action && req.method === 'GET') {
      const job = getJob(id);
      if (!job) return json(res, 404, { error: 'Job tidak ditemukan' });
      return json(res, 200, { job });
    }

    if (!action && req.method === 'PATCH') {
      const body = await readBody(req);
      return json(res, 200, { job: updateJob(id, body) });
    }

    if (!action && req.method === 'DELETE') {
      removeJob(id);
      return json(res, 200, { ok: true });
    }

    if (action === 'thumbnails' && req.method === 'POST') {
      const body = await readBody(req);
      const job = await regenerateThumbnails(id, body.text || '');
      return json(res, 200, { job });
    }

    if (action === 'thumbnail' && req.method === 'POST') {
      const body = await readBody(req);
      const job = await setCustomThumbnail(id, body.dataUrl);
      return json(res, 200, { job });
    }

    if (action === 'push-thumbnail' && req.method === 'POST') {
      return json(res, 200, { job: await pushThumbnail(id) });
    }

    if (action === 'frames' && req.method === 'POST') {
      const body = await readBody(req, 16 * 1024 * 1024);
      return json(res, 200, { job: addCapturedFrame(id, body.dataUrl) });
    }

    if (action === 'upload' && req.method === 'POST') {
      const body = await readBody(req);
      const job = await uploadJob(id, body);
      return json(res, 200, { job });
    }

    if (action === 'cancel' && req.method === 'POST') {
      return json(res, 200, { job: cancelJob(id) });
    }
  }

  if (req.method === 'GET' && pathname === '/api/config') {
    return json(res, 200, {
      config: publicConfig(),
      tools: await tools(),
      storage: storageUsage(),
      origin: ORIGIN,
    });
  }

  if (req.method === 'PUT' && pathname === '/api/config') {
    const body = await readBody(req);
    const patch = {};

    if (body.oauth) {
      const oauth = { ...getConfig().oauth };
      if (typeof body.oauth.clientId === 'string') oauth.clientId = body.oauth.clientId.trim();
      if (typeof body.oauth.clientSecret === 'string' && body.oauth.clientSecret.trim()) {
        oauth.clientSecret = body.oauth.clientSecret.trim();
      }
      if (body.oauth.clearSecret) oauth.clientSecret = '';
      if (typeof body.oauth.redirectUri === 'string' && body.oauth.redirectUri.trim()) {
        const value = body.oauth.redirectUri.trim();
        if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(value)) {
          throw new Error('Redirect URI harus localhost atau 127.0.0.1');
        }
        oauth.redirectUri = value;
      }
      patch.oauth = oauth;
    }

    if (body.defaults) {
      const defaults = { ...getConfig().defaults };
      if (['public', 'unlisted', 'private'].includes(body.defaults.privacy)) {
        defaults.privacy = body.defaults.privacy;
      }
      if (typeof body.defaults.categoryId === 'string') {
        defaults.categoryId = body.defaults.categoryId;
      }
      if (typeof body.defaults.tags === 'string') defaults.tags = body.defaults.tags.slice(0, 300);
      if (typeof body.defaults.credit === 'boolean') defaults.credit = body.defaults.credit;
      if (typeof body.defaults.suffix === 'string') defaults.suffix = body.defaults.suffix.slice(0, 60);
      patch.defaults = defaults;
    }

    saveConfig(patch);
    toolsCache = { at: 0, value: null };
    return json(res, 200, { config: publicConfig() });
  }

  if (req.method === 'GET' && pathname === '/api/auth/google') {
    const state = shortId() + shortId();
    oauthStates.set(state, Date.now() + 10 * 60 * 1000);
    for (const [key, expiry] of oauthStates) if (expiry < Date.now()) oauthStates.delete(key);
    return redirect(res, buildAuthUrl(state));
  }

  if (req.method === 'GET' && pathname === '/api/auth/callback') {
    const error = searchParams.get('error');
    if (error) return redirect(res, `/?view=settings&auth_error=${encodeURIComponent(error)}`);
    const state = searchParams.get('state');
    const code = searchParams.get('code');
    const expiry = oauthStates.get(state);
    if (!code || !state || !expiry || expiry < Date.now()) {
      return redirect(res, '/?view=settings&auth_error=state');
    }
    oauthStates.delete(state);
    try {
      await exchangeCode(code);
      return redirect(res, '/?view=settings&connected=1');
    } catch (err) {
      return redirect(res, `/?view=settings&auth_error=${encodeURIComponent(err.message)}`);
    }
  }

  if (req.method === 'POST' && pathname === '/api/auth/logout') {
    disconnect();
    return json(res, 200, { ok: true });
  }

  if (req.method === 'POST' && pathname === '/api/auth/refresh') {
    const channel = await refreshChannel();
    return json(res, 200, { channel, config: publicConfig() });
  }

  if (req.method === 'POST' && pathname === '/api/tools/install') {
    const version = await installYtdlp();
    toolsCache = { at: 0, value: null };
    return json(res, 200, { version });
  }

  if (req.method === 'POST' && pathname === '/api/storage/cleanup') {
    const freed = cleanupVideos();
    return json(res, 200, { freed, storage: storageUsage() });
  }

  return json(res, 404, { error: 'Endpoint tidak ditemukan' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, ORIGIN);

  try {
    if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) {
      return json(res, 403, { error: 'Origin tidak diizinkan' });
    }

    if (url.pathname.startsWith('/api/')) {
      return await api(req, res, url);
    }

    const mediaMatch = url.pathname.match(/^\/media\/([a-f0-9]{8})\/([A-Za-z0-9._-]+)$/);
    if (mediaMatch) {
      const [, id, rawName] = mediaMatch;
      const name = safeName(rawName);
      const file = path.join(PUBLIC_DIR, '..', 'data', 'jobs', id, name);
      const base = path.resolve(PUBLIC_DIR, '..', 'data', 'jobs', id);
      if (!inside(base, file)) return json(res, 403, { error: 'Akses ditolak' });
      return serveFile(req, res, file);
    }

    return serveStatic(req, res, url.pathname);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) {
      json(res, 400, { error: String(error.message || error).slice(0, 500) });
    } else {
      res.end();
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`ReUploader  →  ${ORIGIN}`);
  console.log(`Folder data →  ${path.resolve(PUBLIC_DIR, '..', 'data')}`);
  console.log(`Redirect URI →  ${getConfig().oauth.redirectUri}`);
});

process.on('SIGINT', () => {
  server.close(() => process.exit(0));
});
