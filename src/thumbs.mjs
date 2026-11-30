import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';

const W = 1280;
const H = 720;
const LIME = '#c8ff00';
const INK = '#05090a';
const families = new Set(GlobalFonts.families.map((f) => f.family));

function pick(candidates) {
  return candidates.find((name) => families.has(name)) || 'sans-serif';
}

const HEADLINE = pick(['Arial Black', 'Arial', 'Segoe UI', 'sans-serif']);
const IMPACT = pick(['Haettenschweiler', 'Franklin Gothic Heavy', 'Impact', 'Arial Black', 'Arial', 'sans-serif']);
const UI = pick(['Segoe UI', 'Arial', 'sans-serif']);

export const VARIANT_META = [
  { id: 'impact', label: 'Impact', note: 'Potongan dekat, judul besar, panah sorotan' },
  { id: 'frame', label: 'Frame', note: 'Frame lain, judul tengah' },
  { id: 'duotone', label: 'Duotone', note: 'Lime wash, kontras tinggi' },
  { id: 'clean', label: 'Bersih', note: 'Foto penuh, label kecil' },
];

const STOPWORDS = new Set([
  'yang', 'untuk', 'dengan', 'dari', 'dalam', 'pada', 'adalah', 'akan', 'tidak', 'bisa',
  'the', 'and', 'with', 'from', 'this', 'that', 'your', 'you', 'for', 'are', 'was',
  'video', 'youtube', 'official', 'full', 'part', 'episode', 'terbaru', 'lengkap',
]);

export function cleanTitle(value) {
  return String(value || '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/gu, ' ')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[|#>_*~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const LOWERCASE_WORDS = new Set([
  'di', 'ke', 'dari', 'yang', 'untuk', 'dan', 'atau', 'dengan', 'pada', 'dalam',
  'ini', 'itu', 'ada', 'jadi', 'buat', 'sampai', 'tanpa', 'versus', 'vs',
  'the', 'of', 'and', 'or', 'to', 'in', 'on', 'at', 'for', 'with', 'from',
]);

function titleCase(value) {
  let index = 0;
  return value.replace(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu, (word) => {
    const lower = word.toLowerCase();
    const keep = index++ > 0 && LOWERCASE_WORDS.has(lower);
    return keep ? lower : lower.replace(/^\p{L}/u, (c) => c.toUpperCase());
  });
}

function pickKeyword(text) {
  const words = text
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}-]/gu, ''))
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w.toLowerCase()));
  if (!words.length) return '';
  return words.sort((a, b) => b.length - a.length)[0];
}

function rounded(ctx, x, y, w, h, r) {
  const radius = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawCover(ctx, img, { zoom = 1, mirror = false, focusX = 0.5, focusY = 0.5 } = {}) {
  const scale = Math.max(W / img.width, H / img.height) * zoom;
  const dw = img.width * scale;
  const dh = img.height * scale;
  const dx = (W - dw) * focusX;
  const dy = (H - dh) * focusY;

  ctx.save();
  if (mirror) {
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

function shade(ctx, x0, y0, x1, y1, stops) {
  const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, W, H);
}

function leftShade(ctx, strength = 0.9) {
  shade(ctx, 0, 0, W, 0, [
    [0, `rgba(3,6,7,${strength})`],
    [0.52, `rgba(3,6,7,${strength * 0.55})`],
    [1, 'rgba(3,6,7,0.05)'],
  ]);
}

function bottomShade(ctx, strength = 0.92) {
  shade(ctx, 0, H, 0, H * 0.42, [
    [0, `rgba(3,6,7,${strength})`],
    [0.55, `rgba(3,6,7,${strength * 0.6})`],
    [1, 'rgba(3,6,7,0)'],
  ]);
}

function vignette(ctx) {
  const gradient = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.85);
  gradient.addColorStop(0, 'rgba(0,0,0,0)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.42)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, W, H);
}

function wrap(ctx, text, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth || !current) {
      current = test;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function truncateLines(ctx, lines, maxWidth, maxLines) {
  const kept = lines.slice(0, maxLines);
  if (lines.length <= maxLines) return kept;
  let last = kept[kept.length - 1] || '';
  while (last.length > 4 && ctx.measureText(`${last}…`).width > maxWidth) {
    last = last.slice(0, -1).trimEnd();
  }
  kept[kept.length - 1] = `${last}…`;
  return kept;
}

function layout(ctx, text, { maxWidth, maxLines, maxSize, minSize, family, weight }) {
  let size = maxSize;
  let lines = [];
  while (size >= minSize) {
    ctx.font = `${weight} ${size}px "${family}"`;
    lines = wrap(ctx, text, maxWidth);
    const widest = Math.max(...lines.map((line) => ctx.measureText(line).width), 0);
    if (lines.length <= maxLines && widest <= maxWidth) {
      return { lines, size, lineHeight: size * 0.94, truncated: false };
    }
    size -= 4;
  }
  ctx.font = `${weight} ${minSize}px "${family}"`;
  lines = wrap(ctx, text, maxWidth);
  return {
    lines: truncateLines(ctx, lines, maxWidth, maxLines),
    size: minSize,
    lineHeight: minSize * 0.94,
    truncated: lines.length > maxLines,
  };
}

function richLine(ctx, line, x, y, keyword, baseFill, align = 'left') {
  const tokens = line.split(/(\s+)/);
  const total = ctx.measureText(line).width;
  let cursor = align === 'center' ? x - total / 2 : x;

  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  for (const token of tokens) {
    if (!token) continue;
    const width = ctx.measureText(token).width;
    if (token.trim()) {
      ctx.strokeText(token, cursor, y);
    }
    cursor += width;
  }

  cursor = align === 'center' ? x - total / 2 : x;
  for (const token of tokens) {
    if (!token) continue;
    const width = ctx.measureText(token).width;
    if (token.trim()) {
      const normalized = token.replace(/[^\p{L}\p{N}-]/gu, '').toLowerCase();
      const isHit = keyword && normalized === keyword.toLowerCase();
      ctx.fillStyle = isHit ? LIME : baseFill;
      ctx.fillText(token, cursor, y);
    }
    cursor += width;
  }
}

function channelTag(ctx, channel, { light = false } = {}) {
  const text = (channel || '').trim();
  if (!text) return;
  ctx.save();
  ctx.font = `600 22px "${UI}"`;
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(text).width;
  ctx.fillStyle = LIME;
  ctx.beginPath();
  ctx.arc(52, 54, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = light ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.86)';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 8;
  ctx.fillText(text, 70, 55);
  ctx.restore();
  return width;
}

function durationBadge(ctx, duration) {
  if (!duration) return;
  const text = duration;
  ctx.save();
  ctx.font = `600 22px "${UI}"`;
  const width = ctx.measureText(text).width + 28;
  const x = W - 48 - width;
  const y = H - 48 - 40;
  ctx.fillStyle = 'rgba(3,6,7,0.72)';
  rounded(ctx, x, y, width, 40, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + 14, y + 21);
  ctx.restore();
}

function limeRule(ctx, x, y, width = 88) {
  ctx.fillStyle = LIME;
  ctx.fillRect(x, y, width, 5);
}

function clickbaitMarks(ctx) {
  ctx.save();
  ctx.translate(880, 330);
  ctx.rotate(-0.12);
  ctx.strokeStyle = '#ff3b30';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.ellipse(0, 0, 190, 150, 0, 0.18, Math.PI * 2 - 0.22);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, 0, 197, 157, 0, 0.45, Math.PI * 1.85);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(560, 470);
  ctx.rotate(-0.45);
  ctx.fillStyle = '#ffe600';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(220, 0);
  ctx.lineTo(220, -24);
  ctx.lineTo(286, 18);
  ctx.lineTo(220, 60);
  ctx.lineTo(220, 36);
  ctx.lineTo(0, 36);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(2,4,5,0.9)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(W - 52, 112);
  ctx.rotate(0.06);
  ctx.font = `900 28px "${HEADLINE}"`;
  const label = 'WAJIB TONTON';
  const width = ctx.measureText(label).width + 34;
  ctx.fillStyle = '#ff3b30';
  rounded(ctx, -width, -26, width, 52, 8);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, -width + 17, 1);
  ctx.restore();
}

function drawImpact(ctx, img, { text, channel, duration, seed }) {
  drawCover(ctx, img, {
    zoom: 1.04 + (seed % 5) * 0.012,
    focusX: 0.5,
    focusY: 0.46,
  });
  leftShade(ctx, 0.94);
  bottomShade(ctx, 0.55);
  vignette(ctx);

  durationBadge(ctx, duration);
  clickbaitMarks(ctx);

  const keyword = pickKeyword(text);
  const block = layout(ctx, text.toUpperCase(), {
    maxWidth: 800,
    maxLines: 3,
    maxSize: 112,
    minSize: 62,
    family: IMPACT,
    weight: '400',
  });

  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.font = `400 ${block.size}px "${IMPACT}"`;
  ctx.strokeStyle = 'rgba(2,4,5,0.92)';
  ctx.lineWidth = Math.max(6, block.size * 0.075);
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;

  let baseline = 622;
  const totalHeight = block.lines.length * block.lineHeight;
  baseline = Math.min(baseline, H - 92);
  let y = baseline - totalHeight + block.lineHeight * 0.78;
  for (const line of block.lines) {
    richLine(ctx, line, 64, y, keyword, '#ffffff');
    y += block.lineHeight;
  }
  ctx.restore();

  limeRule(ctx, 64, 656, 104);
}

function drawFrame(ctx, img, { text, channel, duration }) {
  ctx.save();
  ctx.filter = 'saturate(1.14) contrast(1.06) brightness(0.96)';
  drawCover(ctx, img, { zoom: 1.12, focusX: 0.5, focusY: 0.46 });
  ctx.restore();
  bottomShade(ctx, 0.9);
  shade(ctx, 0, 0, 0, H * 0.34, [
    [0, 'rgba(3,6,7,0.55)'],
    [1, 'rgba(3,6,7,0)'],
  ]);
  vignette(ctx);

  durationBadge(ctx, duration);

  const keyword = pickKeyword(text);
  const block = layout(ctx, text, {
    maxWidth: 980,
    maxLines: 2,
    maxSize: 92,
    minSize: 54,
    family: HEADLINE,
    weight: '800',
  });

  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 ${block.size}px "${HEADLINE}"`;
  ctx.strokeStyle = 'rgba(2,4,5,0.9)';
  ctx.lineWidth = Math.max(7, block.size * 0.085);
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;

  const totalHeight = block.lines.length * block.lineHeight;
  let y = H - 136 - totalHeight + block.lineHeight * 0.8;
  for (const line of block.lines) {
    richLine(ctx, line, W / 2, y, keyword, '#ffffff', 'center');
    y += block.lineHeight;
  }
  ctx.restore();

  limeRule(ctx, W / 2 - 52, H - 112, 104);
}

function drawDuotone(ctx, img, { text, channel, duration }) {
  ctx.save();
  ctx.filter = 'grayscale(1) contrast(1.22) brightness(0.94)';
  drawCover(ctx, img, { zoom: 1.1, focusX: 0.52 });
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = LIME;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.fillStyle = 'rgba(2,8,10,0.35)';
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  leftShade(ctx, 0.88);
  vignette(ctx);

  durationBadge(ctx, duration);

  const keyword = pickKeyword(text);
  const block = layout(ctx, text.toUpperCase(), {
    maxWidth: 820,
    maxLines: 3,
    maxSize: 100,
    minSize: 58,
    family: HEADLINE,
    weight: '900',
  });

  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.font = `900 ${block.size}px "${HEADLINE}"`;
  ctx.strokeStyle = 'rgba(2,4,5,0.95)';
  ctx.lineWidth = Math.max(7, block.size * 0.08);
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;

  const totalHeight = block.lines.length * block.lineHeight;
  let y = H - 96 - totalHeight + block.lineHeight * 0.8;
  for (const line of block.lines) {
    richLine(ctx, line, 64, y, keyword, '#ffffff');
    y += block.lineHeight;
  }
  ctx.restore();

  limeRule(ctx, 64, 656, 72);
}

function drawClean(ctx, img, { text, channel, duration, seed }) {
  ctx.save();
  ctx.filter = 'saturate(0.92) contrast(1.04)';
  drawCover(ctx, img, {
    zoom: 1.16 + (seed % 3) * 0.02,
    focusX: 0.56,
    focusY: 0.5,
  });
  ctx.restore();

  shade(ctx, 0, 0, W, 0, [
    [0, 'rgba(3,6,7,0.28)'],
    [0.4, 'rgba(3,6,7,0.1)'],
    [1, 'rgba(3,6,7,0.82)'],
  ]);
  bottomShade(ctx, 0.86);
  vignette(ctx);

  durationBadge(ctx, duration);

  const keyword = pickKeyword(text);
  const block = layout(ctx, text, {
    maxWidth: 720,
    maxLines: 2,
    maxSize: 64,
    minSize: 40,
    family: HEADLINE,
    weight: '700',
  });

  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 ${block.size}px "${HEADLINE}"`;
  ctx.strokeStyle = 'rgba(2,4,5,0.85)';
  ctx.lineWidth = Math.max(4, block.size * 0.07);
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 10;

  const totalHeight = block.lines.length * block.lineHeight;
  let y = H - 96 - totalHeight + block.lineHeight * 0.8;
  for (const line of block.lines) {
    richLine(ctx, line, 64, y, keyword, '#ffffff');
    y += block.lineHeight;
  }
  ctx.restore();

  limeRule(ctx, 64, 656, 56);
}

function signature(source) {
  const small = createCanvas(16, 16);
  const ctx = small.getContext('2d');
  ctx.drawImage(source, 0, 0, 16, 16);
  const data = ctx.getImageData(0, 0, 16, 16).data;
  const values = [];
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < data.length; i += 4) {
    values.push(data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  const count = data.length / 4;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    bits: values.map((value) => (value >= mean ? 1 : 0)),
    rgb: [r / count, g / count, b / count],
  };
}

function hashDistance(a, b) {
  let diff = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++;
  return (diff / a.length) * 100;
}

function difference(a, b) {
  const structure = hashDistance(a.bits, b.bits);
  const dr = a.rgb[0] - b.rgb[0];
  const dg = a.rgb[1] - b.rgb[1];
  const db = a.rgb[2] - b.rgb[2];
  const color = Math.min(100, (Math.sqrt(dr * dr + dg * dg + db * db) / 441.67) * 200);
  return Math.round(structure * 0.5 + color * 0.5);
}

function drawVariant(id, img, options) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, W, H);
  if (id === 'impact') drawImpact(ctx, img, options);
  else if (id === 'frame') drawFrame(ctx, img, options);
  else if (id === 'duotone') drawDuotone(ctx, img, options);
  else drawClean(ctx, img, options);
  return canvas;
}

export async function generateThumbnails({
  jobDir,
  sourceThumbBuffer,
  frames = [],
  title,
  channel,
  duration,
  text,
  seed = 7,
}) {
  const sources = [];
  if (sourceThumbBuffer) sources.push({ key: 'thumb', buffer: sourceThumbBuffer });
  for (let i = 0; i < frames.length; i++) {
    sources.push({ key: `frame${i + 1}`, buffer: fs.readFileSync(frames[i]) });
  }
  if (!sources.length) throw new Error('Tidak ada gambar sumber untuk thumbnail');

  const loaded = [];
  for (const source of sources) {
    try {
      loaded.push({ ...source, image: await loadImage(source.buffer) });
    } catch {
      // skip broken image
    }
  }
  if (!loaded.length) throw new Error('Gambar sumber tidak bisa dibaca');

  const base = loaded.find((item) => item.key === 'thumb') || loaded[0];
  const frameA = loaded.find((item) => item.key === 'frame1') || base;
  const frameB = loaded.find((item) => item.key === 'frame2') || frameA;
  const frameC = loaded.find((item) => item.key === 'frame3') || frameB;

  const headline = titleCase(cleanTitle(text || title) || 'Tanpa judul').slice(0, 78);
  const common = { text: headline, channel, duration, seed };

  const sourceSig = signature(base.image);
  const variants = [];

  const plan = [
    { id: 'impact', image: base.image },
    { id: 'frame', image: frameA.image },
    { id: 'duotone', image: frameB.image },
    { id: 'clean', image: frameC.image },
  ];

  for (const item of plan) {
    const canvas = drawVariant(item.id, item.image, common);
    const file = `thumb-${item.id}.jpg`;
    fs.writeFileSync(path.join(jobDir, file), canvas.toBuffer('image/jpeg', 88));
    const meta = VARIANT_META.find((v) => v.id === item.id);
    variants.push({
      ...meta,
      file,
      score: difference(sourceSig, signature(canvas)),
    });
  }

  return variants;
}

export async function normalizeCustomThumbnail(buffer, jobDir) {
  const image = await loadImage(buffer);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, W, H);
  drawCover(ctx, image, { zoom: 1 });
  const file = 'thumb-custom.jpg';
  fs.writeFileSync(path.join(jobDir, file), canvas.toBuffer('image/jpeg', 90));
  return {
    id: 'custom',
    label: 'Custom',
    note: 'Gambar yang kamu unggah',
    file,
    score: null,
  };
}
