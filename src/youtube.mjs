import fs from 'node:fs';
import https from 'node:https';
import { getConfig, saveConfig } from './config.mjs';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
export const SCOPES = [
  // force-ssl mencakup upload, baca, dan ubah metadata (judul/deskripsi/visibilitas).
  'https://www.googleapis.com/auth/youtube.force-ssl',
];

export function buildAuthUrl(state) {
  const { oauth } = getConfig();
  if (!oauth.clientId || !oauth.clientSecret) {
    throw new Error('Client ID dan Client secret Google belum diisi');
  }
  const params = new URLSearchParams({
    client_id: oauth.clientId,
    redirect_uri: oauth.redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `${AUTH_URL}?${params.toString()}`;
}

async function tokenRequest(body) {
  const { oauth } = getConfig();
  const params = new URLSearchParams({
    ...body,
    client_id: oauth.clientId,
    client_secret: oauth.clientSecret,
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error_description || data.error || `Token gagal (HTTP ${res.status})`);
  }
  return data;
}

async function fetchChannel(accessToken) {
  const res = await fetch(
    'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
    { headers: { authorization: `Bearer ${accessToken}` } },
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Gagal membaca channel (HTTP ${res.status})`);
  }
  const item = data.items?.[0];
  if (!item) return null;
  return {
    id: item.id,
    title: item.snippet?.title || '',
    handle: item.snippet?.customUrl || '',
    avatar: item.snippet?.thumbnails?.default?.url || '',
    subscribers: Number(item.statistics?.subscriberCount || 0),
    videos: Number(item.statistics?.videoCount || 0),
  };
}

export async function exchangeCode(code) {
  const tokens = await tokenRequest({
    grant_type: 'authorization_code',
    code,
    redirect_uri: getConfig().oauth.redirectUri,
  });
  const channel = await fetchChannel(tokens.access_token);
  const auth = {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || getConfig().auth?.refreshToken || '',
    expiry: Date.now() + Number(tokens.expires_in || 3600) * 1000,
    scope: tokens.scope || '',
    channel,
    connectedAt: new Date().toISOString(),
  };
  saveConfig({ auth });
  return auth;
}

export async function accessToken({ force = false } = {}) {
  const { auth, oauth } = getConfig();
  if (!auth?.refreshToken && !auth?.accessToken) {
    throw new Error('YouTube belum terhubung. Buka Pengaturan lalu hubungkan channel.');
  }
  if (!force && auth.accessToken && auth.expiry && auth.expiry > Date.now() + 90_000) {
    return auth.accessToken;
  }
  if (!auth.refreshToken) throw new Error('Sesi YouTube kedaluwarsa. Hubungkan ulang channel.');

  const tokens = await tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: auth.refreshToken,
  });
  const next = {
    ...auth,
    accessToken: tokens.access_token,
    expiry: Date.now() + Number(tokens.expires_in || 3600) * 1000,
    scope: tokens.scope || auth.scope,
  };
  saveConfig({ auth: next });
  return next.accessToken;
}

export async function refreshChannel() {
  const token = await accessToken({ force: true });
  const channel = await fetchChannel(token);
  const auth = { ...getConfig().auth, channel };
  saveConfig({ auth });
  return channel;
}

export function disconnect() {
  saveConfig({ auth: null });
}

function apiError(data, fallback) {
  const error = data?.error;
  if (!error) return fallback;
  const reason = error.errors?.[0]?.reason;
  const map = {
    quotaExceeded: 'Kuota YouTube API habis. Coba lagi besok atau minta tambahan kuota.',
    uploadLimitExceeded: 'Channel sudah mencapai batas upload hari ini.',
    invalidCredentials: 'Token YouTube tidak valid. Hubungkan ulang channel.',
    forbidden: 'Akses ditolak YouTube. Pastikan channel punya izin upload.',
    invalidTitle: 'Judul video tidak valid.',
    invalidDescription: 'Deskripsi video tidak valid.',
    invalidTags: 'Tag video tidak valid.',
    invalidCategoryId: 'Kategori video tidak valid.',
    mediaBodyRequired: 'File video kosong.',
  };
  return map[reason] || error.message || fallback;
}

export async function uploadVideo({
  filePath,
  title,
  description,
  tags,
  categoryId,
  privacy,
  madeForKids,
  onProgress,
  signal,
}) {
  const token = await accessToken();
  const size = fs.statSync(filePath).size;

  const initRes = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json; charset=UTF-8',
        'x-upload-content-length': String(size),
        'x-upload-content-type': 'video/mp4',
      },
      body: JSON.stringify({
        snippet: {
          title,
          description,
          tags,
          categoryId,
        },
        status: {
          privacyStatus: privacy,
          selfDeclaredMadeForKids: Boolean(madeForKids),
          embeddable: true,
          license: 'youtube',
        },
      }),
      signal,
    },
  );

  if (!initRes.ok) {
    const data = await initRes.json().catch(() => ({}));
    throw new Error(apiError(data, `Gagal memulai upload (HTTP ${initRes.status})`));
  }

  const location = initRes.headers.get('location');
  if (!location) throw new Error('YouTube tidak memberi URL upload');

  const result = await new Promise((resolve, reject) => {
    const req = https.request(
      location,
      {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'video/mp4',
          'content-length': String(size),
        },
        timeout: 60 * 60 * 1000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const body = Buffer.concat(chunks).toString('utf8');
          let data = {};
          try {
            data = JSON.parse(body);
          } catch {
            // empty body on some responses
          }
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(data);
          else reject(new Error(apiError(data, `Upload gagal (HTTP ${res.statusCode})`)));
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error('Upload timeout setelah 60 menit'));
    });
    req.on('error', reject);
    if (signal) signal.addEventListener('abort', () => req.destroy(new Error('Upload dibatalkan')));

    const stream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    let sent = 0;
    let last = 0;
    stream.on('data', (chunk) => {
      sent += chunk.length;
      const now = Date.now();
      if (now - last > 400) {
        last = now;
        onProgress?.(Math.min(99, Math.round((sent / size) * 100)), sent, size);
      }
    });
    stream.on('error', reject);
    stream.pipe(req);
  });

  return result;
}

export async function setThumbnail(videoId, filePath) {
  const token = await accessToken();
  const buffer = fs.readFileSync(filePath);
  const res = await fetch(
    `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(
      videoId,
    )}&uploadType=media`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'image/jpeg',
        'content-length': String(buffer.length),
      },
      body: buffer,
    },
  );
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    // 403 youtube.thumbnail = channel belum lolos verifikasi nomor HP.
    if (res.status === 403 && data?.error?.errors?.[0]?.reason === 'forbidden') {
      throw new Error(
        'Channel belum diverifikasi untuk thumbnail kustom. Verifikasi nomor HP di youtube.com/verify, lalu klik "Pasang Thumbnail" lagi.',
      );
    }
    throw new Error(apiError(data, `Gagal memasang thumbnail (HTTP ${res.status})`));
  }
  return true;
}
