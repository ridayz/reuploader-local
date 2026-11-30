import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const PUBLIC_DIR = path.join(ROOT, 'public');
export const DATA_DIR = path.join(ROOT, 'data');
export const JOBS_DIR = path.join(DATA_DIR, 'jobs');
export const BIN_DIR = path.join(ROOT, 'bin');
export const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
export const JOBS_FILE = path.join(DATA_DIR, 'jobs.json');

export const PORT = Number(process.env.PORT || 4321);
export const HOST = process.env.HOST || '127.0.0.1';
export const ORIGIN = process.env.PUBLIC_ORIGIN || `http://${HOST}:${PORT}`;

for (const dir of [DATA_DIR, JOBS_DIR, BIN_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const DEFAULT_CONFIG = {
  oauth: {
    clientId: '',
    clientSecret: '',
    redirectUri: `${ORIGIN}/api/auth/callback`,
  },
  auth: null,
  defaults: {
    privacy: 'unlisted',
    categoryId: '22',
    tags: '',
    credit: true,
    suffix: '',
  },
  thumbs: {
    text: '',
  },
};

function merge(base, patch) {
  if (Array.isArray(base) || Array.isArray(patch)) return patch ?? base;
  if (!base || typeof base !== 'object' || !patch || typeof patch !== 'object') {
    return patch === undefined ? base : patch;
  }
  const out = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    out[key] = merge(base[key], value);
  }
  return out;
}

export function loadConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    return merge(structuredClone(DEFAULT_CONFIG), raw);
  } catch {
    return structuredClone(DEFAULT_CONFIG);
  }
}

let config = loadConfig();

export function getConfig() {
  return config;
}

export function saveConfig(patch = {}) {
  config = merge(config, patch);
  const tmp = CONFIG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2));
  fs.renameSync(tmp, CONFIG_FILE);
  return config;
}

export function publicConfig() {
  const c = getConfig();
  return {
    oauth: {
      clientId: c.oauth.clientId,
      clientSecretSet: Boolean(c.oauth.clientSecret),
      redirectUri: c.oauth.redirectUri,
    },
    auth: c.auth
      ? {
          connected: true,
          channel: c.auth.channel || null,
          connectedAt: c.auth.connectedAt || null,
        }
      : { connected: false, channel: null, connectedAt: null },
    defaults: c.defaults,
    thumbs: c.thumbs,
  };
}
