// Cek cepat sisi klien tanpa browser:
// - semua <script> inline di public/*.html bisa diparse
// - id yang dipakai app.js/studio benar-benar ada di markup
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..');
let failures = 0;
const ok = (label) => console.log(`  ok   ${label}`);
const bad = (label, extra = '') => {
  failures++;
  console.log(`  FAIL ${label}${extra ? ` — ${extra}` : ''}`);
};

function inlineScripts(html) {
  const blocks = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(html))) {
    if (/\bsrc\s*=/.test(match[1])) continue;
    if (!match[2].trim()) continue;
    blocks.push(match[2]);
  }
  return blocks;
}

function collectIds(html) {
  const ids = new Set();
  for (const match of html.matchAll(/\bid="([^"]+)"/g)) ids.add(match[1]);
  return ids;
}

const pages = ['public/index.html', 'public/thumb-text.html'];

for (const page of pages) {
  const file = path.join(root, page);
  if (!fs.existsSync(file)) continue;
  const html = fs.readFileSync(file, 'utf8');
  const ids = collectIds(html);

  inlineScripts(html).forEach((code, index) => {
    try {
      new vm.Script(code, { filename: `${page}#script${index + 1}` });
      ok(`${page} script ${index + 1} parse`);
    } catch (error) {
      bad(`${page} script ${index + 1}`, error.message);
    }
  });

  const referenced = [...html.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]);
  const missing = [...new Set(referenced)].filter((id) => !ids.has(id));
  if (missing.length) bad(`${page} id hilang`, missing.join(', '));
  else ok(`${page} referensi id lengkap`);
}

for (const file of ['public/app.js']) {
  const code = fs.readFileSync(path.join(root, file), 'utf8');
  try {
    new vm.Script(code, { filename: file });
    ok(`${file} parse`);
  } catch (error) {
    bad(file, error.message);
  }
}

console.log(failures ? `\n${failures} pemeriksaan gagal.` : '\nSemua pemeriksaan klien lolos.');
process.exit(failures ? 1 : 0);
