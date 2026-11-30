import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';

const W = 1280;
const H = 720;
const LIME = '#c8ff00';
const INK = '#05090a';

const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts');
const ANTON_PATH = path.join(FONT_DIR, 'Anton-Regular.ttf');
if (fs.existsSync(ANTON_PATH)) GlobalFonts.registerFromPath(ANTON_PATH, 'Anton');

const families = new Set(GlobalFonts.families.map((f) => f.family));

function pick(candidates) {
  return candidates.find((name) => families.has(name)) || 'sans-serif';
}

const IMPACT = pick(['Anton', 'Impact', 'Haettenschweiler', 'Franklin Gothic Heavy', 'Arial Black', 'Arial', 'sans-serif']);
const HEADLINE = IMPACT;
const UI = pick(['Segoe UI', 'Arial', 'sans-serif']);

const YELLOW = '#ffd400';
const CYAN = '#35d6ff';
const TEXT_COLORS = [
  { fill: YELLOW, light: '#fff27a', hit: CYAN },
  { fill: '#ffffff', light: '#ffffff', hit: YELLOW },
  { fill: CYAN, light: '#b8f4ff', hit: YELLOW },
];

function colorForLine(index) {
  return TEXT_COLORS[Math.min(index, TEXT_COLORS.length - 1)];
}

function lineFill(ctx, y, block, palette) {
  const gradient = ctx.createLinearGradient(0, y - block.size * 0.95, 0, y);
  gradient.addColorStop(0, palette.light);
  gradient.addColorStop(1, palette.fill);
  return gradient;
}

export const VARIANT_META = [
  { id: 'impact', label: 'Impact', note: 'Frame dekat, judul tebal, tanpa aksen' },
  { id: 'frame', label: 'Frame', note: 'Frame lain, judul bawah' },
  { id: 'duotone', label: 'Duotone', note: 'Hitam putih kontras, judul tebal' },
  { id: 'clean', label: 'Bersih', note: 'Frame penuh, tipografi ringan' },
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

function richLine(ctx, line, x, y, keyword, baseFill, align = 'left', hitFill = LIME, outer = false) {
  const tokens = line.split(/(\s+)/);
  const total = ctx.measureText(line).width;
  let cursor = align === 'center' ? x - total / 2 : x;

  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  if (outer) {
    const blackWidth = ctx.lineWidth;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = Math.max(10, blackWidth * 1.9);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    for (const token of tokens) {
      if (!token) continue;
      const width = ctx.measureText(token).width;
      if (token.trim()) ctx.strokeText(token, cursor, y);
      cursor += width;
    }
    ctx.restore();
    cursor = align === 'center' ? x - total / 2 : x;
  }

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
      ctx.fillStyle = isHit ? hitFill : baseFill;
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

function drawImpact(ctx, img, { text, seed }) {
  ctx.save();
  ctx.filter = 'saturate(1.08) contrast(1.08)';
  drawCover(ctx, img, {
    zoom: 1.18 + (seed % 4) * 0.02,
    focusX: seed % 2 ? 0.42 : 0.58,
    focusY: 0.44,
    mirror: seed % 3 === 0,
  });
  ctx.restore();
  leftShade(ctx, 0.9);
  bottomShade(ctx, 0.6);
  vignette(ctx);

  const keyword = pickKeyword(text);
  const block = layout(ctx, text.toUpperCase(), {
    maxWidth: 1120,
    maxLines: 3,
    maxSize: 168,
    minSize: 64,
    family: IMPACT,
    weight: '400',
  });

  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.font = `400 ${block.size}px "${IMPACT}"`;
  ctx.strokeStyle = 'rgba(2,4,5,0.92)';
  ctx.lineWidth = Math.max(6, block.size * 0.07);
  ctx.shadowColor = 'rgba(0,0,0,0.32)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;

  const totalHeight = block.lines.length * block.lineHeight;
  const baseline = Math.min(H - 70, 640);
  let y = baseline - totalHeight + block.lineHeight * 0.78;
  let lineIndex = 0;
  for (const line of block.lines) {
    const palette = colorForLine(lineIndex);
    const fill = lineFill(ctx, y, block, palette);
    richLine(ctx, line, 64, y, keyword, fill, 'left', palette.hit, true);
    y += block.lineHeight;
    lineIndex++;
  }
  ctx.restore();
}

function drawFrame(ctx, img, { text }) {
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

  const keyword = pickKeyword(text);
  const block = layout(ctx, text.toUpperCase(), {
    maxWidth: 1120,
    maxLines: 2,
    maxSize: 148,
    minSize: 56,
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
  let lineIndex = 0;
  for (const line of block.lines) {
    const palette = colorForLine(lineIndex);
    const fill = lineFill(ctx, y, block, palette);
    richLine(ctx, line, W / 2, y, keyword, fill, 'center', palette.hit, true);
    y += block.lineHeight;
    lineIndex++;
  }
  ctx.restore();

}

function drawDuotone(ctx, img, { text }) {
  ctx.save();
  ctx.filter = 'grayscale(1) contrast(1.28) brightness(0.98)';
  drawCover(ctx, img, { zoom: 1.14, focusX: 0.48, focusY: 0.5 });
  ctx.restore();

  leftShade(ctx, 0.88);
  vignette(ctx);

  const keyword = pickKeyword(text);
  const block = layout(ctx, text.toUpperCase(), {
    maxWidth: 1100,
    maxLines: 3,
    maxSize: 156,
    minSize: 60,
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
  let lineIndex = 0;
  for (const line of block.lines) {
    const palette = colorForLine(lineIndex);
    const fill = lineFill(ctx, y, block, palette);
    richLine(ctx, line, 64, y, keyword, fill, 'left', palette.hit, true);
    y += block.lineHeight;
    lineIndex++;
  }
  ctx.restore();

}

function drawClean(ctx, img, { text, seed }) {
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

  const keyword = pickKeyword(text);
  const block = layout(ctx, text.toUpperCase(), {
    maxWidth: 960,
    maxLines: 2,
    maxSize: 96,
    minSize: 44,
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
  let lineIndex = 0;
  for (const line of block.lines) {
    const palette = colorForLine(lineIndex);
    const fill = lineFill(ctx, y, block, palette);
    richLine(ctx, line, 64, y, keyword, fill, 'left', palette.hit, true);
    y += block.lineHeight;
    lineIndex++;
  }
  ctx.restore();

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

  // Thumbnail sumber jadi pilihan "Asli"; varian lain tetap dari frame video.
  const reference = loaded.find((item) => item.key === 'thumb') || loaded[0];
  const frameImages = loaded
    .filter((item) => item.key.startsWith('frame'))
    .map((item) => item.image);
  const frameA = frameImages[0] || reference.image;
  const frameB = frameImages[1] || frameImages[0] || reference.image;
  const frameC = frameImages[2] || frameImages[1] || frameImages[0] || reference.image;

  const headline = titleCase(cleanTitle(text || title) || 'Tanpa judul').slice(0, 78);
  const common = { text: headline, channel, duration, seed };

  const sourceSig = signature(reference.image);
  const variants = [];

  // Selalu pakai frame video supaya hasilnya bukan salinan thumbnail sumber.
  const plan = [
    { id: 'impact', image: frameA },
    { id: 'frame', image: frameB },
    { id: 'duotone', image: frameC },
    { id: 'clean', image: frameA },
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

  if (
    loaded.some((item) => item.key === 'thumb') &&
    fs.existsSync(path.join(jobDir, 'source-thumb.jpg'))
  ) {
    variants.unshift({
      id: 'source',
      label: 'Asli',
      note: 'Thumbnail dari link sumber',
      file: 'source-thumb.jpg',
      score: 0,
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
