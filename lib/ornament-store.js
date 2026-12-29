'use strict';

/**
 * Durable, Private, Year-Based Family Christmas Tree & Ornament Store
 *
 * Storage layout (strictly outside public/, separate from village state.json):
 *   <DATA_DIR>/villages/<slug>/ornaments/<year>/ornaments.json
 *   <DATA_DIR>/villages/<slug>/ornaments/<year>/ornaments.backup.json
 *   <DATA_DIR>/villages/<slug>/ornaments/<year>/media/<safe-filename>
 *
 * Guarantees:
 * - Zero mutations to existing village state.json, characters, photos, or songs.
 * - Serialized per-village async lock + atomic temp-file/rename writes + rolling backup
 *   so simultaneous decorators across different households never overwrite each other.
 * - Idempotency deduplication via clientRequestId (prevents duplicate hangs on retries/double-taps).
 * - Strict magic-byte media validation & sanitized filenames (zero path traversal).
 * - Multi-year architecture (2026, 2027, 2028+) with complete private ZIP backup export.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const store = require('./store');
const zipUtil = require('./zip');

const DEFAULT_TREE_YEAR = 2026;
const MIN_YEAR = 2020;
const MAX_YEAR = 2099;
const MAX_PHOTO_BYTES = 6 * 1024 * 1024; // 6 MB
const MAX_AUDIO_BYTES = 6 * 1024 * 1024; // 6 MB
const MAX_AUDIO_DURATION_SEC = 65;

const TREE_SIDES = Object.freeze([
  { id: 'front', label: 'Village Front', emoji: '🎄', desc: 'Facing Gingerbread Lane & the warm cottage lights' },
  { id: 'fireside', label: 'Fireside Side', emoji: '🔥', desc: 'Cozy lower & mid evergreen boughs facing the hearth' },
  { id: 'starlight', label: 'Starlight Side', emoji: '✨', desc: 'Snowy twinkling boughs under the Christmas stars' },
]);

const TREE_SIDE_IDS = new Set(TREE_SIDES.map((s) => s.id));

// 14 Festive + 7 Tasteful Memorial handcrafted ornament templates (all $0.00 rich dimensional canvas art!)
const ORNAMENT_TEMPLATES = Object.freeze([
  // ── 14 Festive Templates ──
  {
    id: 'glass-ball',
    name: 'Traditional Glass Ball',
    emoji: '🔴',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#b91c2c',
    defaultAccent: '#e8bd5a',
    defaultPattern: 'sparkle',
    shape: 'sphere',
    blurb: 'Hand-blown heirloom glass bauble with warm reflections & satin bow',
  },
  {
    id: 'wooden-carved',
    name: 'Hand-Carved Wood',
    emoji: '🪵',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#8a5228',
    defaultAccent: '#e8bd5a',
    defaultPattern: 'holly',
    shape: 'medallion',
    blurb: 'Turned walnut wood keepsake with gilded winter border',
  },
  {
    id: 'snow-globe',
    name: 'Miniature Snow Globe',
    emoji: '🔮',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#1e4e6e',
    defaultAccent: '#e8bd5a',
    defaultPattern: 'snowflakes',
    shape: 'globe',
    blurb: 'Glass dome filled with gentle falling snow on a brass pedestal',
  },
  {
    id: 'gingerbread',
    name: 'Gingerbread Cookie',
    emoji: '🍪',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#a86430',
    defaultAccent: '#fff6e6',
    defaultPattern: 'icing',
    shape: 'gingerbread',
    blurb: 'Warm spiced gingerbread with hand-piped royal icing',
  },
  {
    id: 'porcelain-star',
    name: 'Porcelain Christmas Star',
    emoji: '⭐',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#f6edd9',
    defaultAccent: '#d9a43c',
    defaultPattern: 'gold-rim',
    shape: 'star',
    blurb: 'Glossy heirloom cream porcelain star with gold leaf trim',
  },
  {
    id: 'picture-frame',
    name: 'Christmas Picture Frame',
    emoji: '🖼️',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#8d1d26',
    defaultAccent: '#e5b952',
    defaultPattern: 'holly',
    shape: 'oval-frame',
    blurb: 'Ornate brass & holly portrait medallion for family photos',
  },
  {
    id: 'stocking',
    name: 'Personalized Stocking',
    emoji: '🧦',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#b21f2d',
    defaultAccent: '#f8f0df',
    defaultPattern: 'knit',
    shape: 'stocking',
    blurb: 'Cozy knitted Christmas stocking with plush cream cuff',
  },
  {
    id: 'christmas-bell',
    name: 'Christmas Bell',
    emoji: '🔔',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#cfa03c',
    defaultAccent: '#9f1d28',
    defaultPattern: 'gold-rim',
    shape: 'bell',
    blurb: 'Burnished brass sleigh bell topped with a crimson velvet bow',
  },
  {
    id: 'candy-cane',
    name: 'Candy Cane',
    emoji: '🍬',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#c92332',
    defaultAccent: '#fff8ef',
    defaultPattern: 'stripes',
    shape: 'candycane',
    blurb: 'Hand-twisted peppermint wreath with festive ribbon',
  },
  {
    id: 'christmas-heart',
    name: 'Christmas Heart',
    emoji: '❤️',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#a81c2c',
    defaultAccent: '#f2ca6b',
    defaultPattern: 'sparkle',
    shape: 'heart',
    blurb: 'Faceted ruby enamel & gold filigree keepsake heart',
  },
  {
    id: 'paw-print',
    name: 'Paw-Print Keepsake',
    emoji: '🐾',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#1f6443',
    defaultAccent: '#f2ca6b',
    defaultPattern: 'holly',
    shape: 'paw',
    blurb: 'Made for our beloved family dogs & furry Christmas friends',
  },
  {
    id: 'irish-shamrock',
    name: 'Irish Shamrock',
    emoji: '☘️',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#146b42',
    defaultAccent: '#e8bd5a',
    defaultPattern: 'gold-rim',
    shape: 'shamrock',
    blurb: 'Emerald glass & gold festive shamrock bauble',
  },
  {
    id: 'snowflake',
    name: 'Crystal Snowflake',
    emoji: '❄️',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#285e8c',
    defaultAccent: '#e7f5ff',
    defaultPattern: 'snowflakes',
    shape: 'snowflake',
    blurb: 'Cut-crystal winter frost medallion with silver filigree',
  },
  {
    id: 'wrapped-present',
    name: 'Miniature Gift Box',
    emoji: '🎁',
    category: 'festive',
    isMemorial: false,
    defaultColor: '#1f5c3e',
    defaultAccent: '#d9323e',
    defaultPattern: 'plaid',
    shape: 'present',
    blurb: 'Hand-wrapped miniature Christmas parcel tied with satin ribbon',
  },

  // ── 7 Tasteful Memorial Templates ("In Loving Memory") ──
  {
    id: 'memorial-candle',
    name: 'Softly Glowing Candle',
    emoji: '🕯️',
    category: 'memorial',
    isMemorial: true,
    defaultColor: '#f5ecd9',
    defaultAccent: '#e5be67',
    defaultPattern: 'soft-glow',
    shape: 'mem-candle',
    blurb: 'A warm, gentle candle flame kept lit in loving remembrance',
  },
  {
    id: 'memorial-angel',
    name: 'Porcelain Angel',
    emoji: '👼',
    category: 'memorial',
    isMemorial: true,
    defaultColor: '#f3ede0',
    defaultAccent: '#dfc076',
    defaultPattern: 'soft-glow',
    shape: 'mem-angel',
    blurb: 'Serene cream porcelain & soft gold remembrance keepsake',
  },
  {
    id: 'memorial-porcelain-heart',
    name: 'White Porcelain Heart',
    emoji: '🤍',
    category: 'memorial',
    isMemorial: true,
    defaultColor: '#f7f3ea',
    defaultAccent: '#d8b668',
    defaultPattern: 'gold-rim',
    shape: 'mem-heart',
    blurb: 'Understated pearl-glazed heart edged in brushed gold',
  },
  {
    id: 'memorial-golden-star',
    name: 'Golden Remembrance Star',
    emoji: '✨',
    category: 'memorial',
    isMemorial: true,
    defaultColor: '#e6c26c',
    defaultAccent: '#fff6de',
    defaultPattern: 'soft-glow',
    shape: 'mem-star',
    blurb: 'A quiet golden star shining forever on our family tree',
  },
  {
    id: 'memorial-feather',
    name: 'Delicate Feather',
    emoji: '🪶',
    category: 'memorial',
    isMemorial: true,
    defaultColor: '#f4efe5',
    defaultAccent: '#d9b96f',
    defaultPattern: 'soft-glow',
    shape: 'mem-feather',
    blurb: 'Gentle pearl-and-gold feather honoring someone always near',
  },
  {
    id: 'memorial-photo-frame',
    name: 'Remembrance Photo Frame',
    emoji: '🕊️',
    category: 'memorial',
    isMemorial: true,
    defaultColor: '#f4ece0',
    defaultAccent: '#cfa855',
    defaultPattern: 'gold-rim',
    shape: 'mem-frame',
    blurb: 'Timeless ivory & antique-brass frame for a cherished photograph',
  },
  {
    id: 'memorial-paw-print',
    name: 'Memorial Paw Print',
    emoji: '🐾',
    category: 'memorial',
    isMemorial: true,
    defaultColor: '#efe7d6',
    defaultAccent: '#d2ae60',
    defaultPattern: 'soft-glow',
    shape: 'mem-paw',
    blurb: 'Quiet remembrance medallion for a beloved family pet',
  },
]);

const TEMPLATE_MAP = new Map(ORNAMENT_TEMPLATES.map((t) => [t.id, t]));

const ORNAMENT_COLORS = Object.freeze([
  { id: 'crimson', label: 'Holly Crimson', hex: '#b91c2c' },
  { id: 'emerald', label: 'Irish Emerald', hex: '#146b42' },
  { id: 'royal-blue', label: 'Midnight Starlight', hex: '#1e4e6e' },
  { id: 'gold', label: 'Antique Gold', hex: '#cfa03c' },
  { id: 'ivory', label: 'Heirloom Pearl', hex: '#f5ecd9' },
  { id: 'cranberry', label: 'Mulled Berry', hex: '#7f1d3a' },
  { id: 'walnut', label: 'Carved Walnut', hex: '#8a5228' },
  { id: 'frost', label: 'Winter Frost', hex: '#4882a8' },
]);

const ORNAMENT_PATTERNS = Object.freeze([
  { id: 'sparkle', label: 'Starlight Specks' },
  { id: 'holly', label: 'Holly & Gold' },
  { id: 'snowflakes', label: 'Falling Snow' },
  { id: 'gold-rim', label: 'Heirloom Gold Rim' },
  { id: 'plaid', label: 'Cozy Tartan' },
  { id: 'stripes', label: 'Candy Stripes' },
  { id: 'icing', label: 'Piped Icing' },
  { id: 'knit', label: 'Sweater Knit' },
  { id: 'soft-glow', label: 'Warm Candlelight' },
]);

const PATTERN_IDS = new Set(ORNAMENT_PATTERNS.map((p) => p.id));

/**
 * Generate 36 curated non-overlapping branch anchor slots per tree side (108 total primary slots!)
 * Coordinates are percentage (x: 0..100, y: 0..100) matching the conical evergreen tree silhouette:
 *   Top star sits around (50, 9); evergreen canopy spans y=17..81, widening gracefully downward.
 */
function buildBranchSlots() {
  // Generously spaced branch anchors mapped cleanly onto the 6 evergreen SVG bough tiers (x: 20..80, y: 21..79)
  const tierSpec = [
    { tier: 1, y: 22.5, xs: [46.0, 54.0] },
    { tier: 2, y: 32.0, xs: [39.5, 46.8, 53.5, 60.5] },
    { tier: 3, y: 42.5, xs: [33.5, 40.5, 47.0, 53.5, 60.0, 66.8] },
    { tier: 4, y: 53.5, xs: [28.0, 35.5, 42.8, 50.0, 57.2, 64.5, 72.0] },
    { tier: 5, y: 65.0, xs: [24.0, 31.6, 39.2, 46.8, 54.4, 62.0, 69.6, 76.8] },
    { tier: 6, y: 76.2, xs: [20.5, 28.0, 35.5, 43.0, 50.5, 58.0, 65.5, 73.0, 79.8] },
  ]; // 2 + 4 + 6 + 7 + 8 + 9 = 36 generously spaced slots per side (108 primary slots across 3 sides!)

  // Curated artistic placement order across tiers 1..6 so even 5-12 ornaments fill the whole tree gracefully!
  const curatedOrderPerSide = [
    15, 9, 24, 4, 18, 29, 11, 22, 33, 6, 14, 27, 8, 20, 31, 1, 16, 25, 35, 3,
    12, 23, 30, 5, 17, 26, 34, 2, 10, 21, 28, 7, 13, 19, 32, 36,
  ];
  const orderRank = new Map(curatedOrderPerSide.map((slotNum, rank) => [slotNum, rank]));

  const slots = [];
  for (const sideObj of TREE_SIDES) {
    let idx = 1;
    for (const row of tierSpec) {
      row.xs.forEach((bx, colIdx) => {
        const yJitter = (colIdx % 2 === 0 ? -1.3 : 1.3) + (sideObj.id === 'fireside' ? 0.45 : sideObj.id === 'starlight' ? -0.45 : 0);
        const xJitter = sideObj.id === 'front' ? 0 : sideObj.id === 'fireside' ? 0.5 : -0.5;
        slots.push({
          id: `${sideObj.id}-${idx}`,
          side: sideObj.id,
          tier: row.tier,
          rank: orderRank.get(idx) ?? 99 + idx,
          x: Number(Math.max(18, Math.min(82, bx + xJitter)).toFixed(2)),
          y: Number(Math.max(19, Math.min(79, row.y + yJitter)).toFixed(2)),
        });
        idx += 1;
      });
    }
  }
  return Object.freeze(slots);
}

const BRANCH_SLOTS = buildBranchSlots();
const SLOT_MAP = new Map(BRANCH_SLOTS.map((s) => [s.id, s]));

// Per-village async write queue so concurrent requests from multiple households never clobber disk state
const villageLocks = new Map();

function withVillageLock(rawSlug, fn) {
  const slug = store.sanitizeSlug(rawSlug);
  const prev = villageLocks.get(slug) || Promise.resolve();
  const next = prev.then(
    () => fn(),
    () => fn()
  );
  const cleanup = () => {
    if (villageLocks.get(slug) === tracked) {
      villageLocks.delete(slug);
    }
  };
  const tracked = next.then(cleanup, cleanup);
  villageLocks.set(slug, tracked);
  return next;
}

function normalizeYear(rawYear) {
  const parsed = Number.parseInt(String(rawYear ?? DEFAULT_TREE_YEAR), 10);
  if (Number.isFinite(parsed) && parsed >= MIN_YEAR && parsed <= MAX_YEAR) return parsed;
  return DEFAULT_TREE_YEAR;
}

function getOrnamentsRootDir(rawSlug) {
  const { dir } = store.getVillageDir(rawSlug);
  const root = path.join(dir, 'ornaments');
  fs.mkdirSync(root, { recursive: true });
  return root;
}

function getYearDir(rawSlug, rawYear) {
  const year = normalizeYear(rawYear);
  const root = getOrnamentsRootDir(rawSlug);
  const yearDir = path.join(root, String(year));
  const mediaDir = path.join(yearDir, 'media');
  fs.mkdirSync(mediaDir, { recursive: true });
  return {
    year,
    yearDir,
    mediaDir,
    dataFile: path.join(yearDir, 'ornaments.json'),
    backupFile: path.join(yearDir, 'ornaments.backup.json'),
  };
}

function defaultYearRecord(year) {
  return {
    schemaVersion: 1,
    year,
    updatedAt: Date.now(),
    ornaments: [],
  };
}

function loadYearRecord(rawSlug, rawYear) {
  const { year, dataFile, backupFile } = getYearDir(rawSlug, rawYear);
  for (const candidate of [dataFile, backupFile]) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      if (parsed && Array.isArray(parsed.ornaments)) {
        return {
          schemaVersion: Number(parsed.schemaVersion) || 1,
          year,
          updatedAt: Number(parsed.updatedAt) || Date.now(),
          ornaments: parsed.ornaments.filter((o) => o && typeof o === 'object' && o.id),
        };
      }
    } catch (_) {
      // Fall through to backup file or default
    }
  }
  return defaultYearRecord(year);
}

function saveYearRecordAtomic(rawSlug, rawYear, record) {
  const { year, dataFile, backupFile } = getYearDir(rawSlug, rawYear);
  const payload = {
    schemaVersion: 1,
    year,
    updatedAt: Date.now(),
    ornaments: Array.isArray(record.ornaments) ? record.ornaments : [],
  };
  const json = JSON.stringify(payload, null, 2);

  // Preserve previous valid file as rolling backup before replacing
  if (fs.existsSync(dataFile)) {
    try {
      const prevTmp = `${backupFile}.${process.pid}.${Date.now()}.tmp`;
      fs.copyFileSync(dataFile, prevTmp);
      fs.renameSync(prevTmp, backupFile);
    } catch (_) {}
  }

  const tmpFile = `${dataFile}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  fs.writeFileSync(tmpFile, json, 'utf8');
  fs.renameSync(tmpFile, dataFile);
  return payload;
}

function listYears(rawSlug) {
  const root = getOrnamentsRootDir(rawSlug);
  const years = new Set([DEFAULT_TREE_YEAR]);
  try {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (/^\d{4}$/.test(entry.name)) {
        const y = Number.parseInt(entry.name, 10);
        if (y >= MIN_YEAR && y <= MAX_YEAR) years.add(y);
      }
    }
  } catch (_) {}
  return [...years].sort((a, b) => b - a);
}

function sanitizeColorHex(raw, fallback = '#b91c2c') {
  const s = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  return fallback;
}

function sanitizeText(raw, maxLen = 120) {
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLen);
}

function parseDataUrl(dataUrl) {
  const s = String(dataUrl || '').trim();
  const m = s.match(/^data:([a-z0-9.+/-]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) return null;
  try {
    const mime = m[1].toLowerCase();
    const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
    return { mime, buffer: buf };
  } catch (_) {
    return null;
  }
}

function detectImageType(buf, declaredMime = '') {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' };
  }
  // WEBP: RIFF....WEBP
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', mime: 'image/webp' };
  }
  // Reject any disguised SVG, HTML, script, or unknown binary
  void declaredMime;
  return null;
}

function detectAudioType(buf, declaredMime = '') {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  const head4 = buf.slice(0, 4).toString('ascii');
  // WebM / Matroska: 1A 45 DF A3
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { ext: 'webm', mime: 'audio/webm' };
  }
  // Ogg: OggS
  if (head4 === 'OggS') {
    return { ext: 'ogg', mime: 'audio/ogg' };
  }
  // WAV: RIFF....WAVE
  if (head4 === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WAVE') {
    return { ext: 'wav', mime: 'audio/wav' };
  }
  // MP4 / M4A: ....ftyp
  if (buf.slice(4, 8).toString('ascii') === 'ftyp') {
    return { ext: 'm4a', mime: 'audio/mp4' };
  }
  // MP3: ID3 or MPEG sync frame (FF FB / FF F3 / FF F2 / FF E3)
  if (head4.startsWith('ID3') || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) {
    return { ext: 'mp3', mime: 'audio/mpeg' };
  }
  void declaredMime;
  return null;
}

function tryTranscodeAudioToM4a(inputPath, outputPath) {
  return new Promise((resolve) => {
    execFile(
      'ffmpeg',
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        inputPath,
        '-vn',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
        outputPath,
      ],
      { timeout: 12000 },
      (err) => {
        if (err || !fs.existsSync(outputPath)) {
          try {
            if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
          } catch (_) {}
          return resolve(false);
        }
        return resolve(true);
      }
    );
  });
}

function pickBranchSlot(ornaments, preferredSide = 'front', requestedSlotId = '') {
  const occupied = new Set((ornaments || []).map((o) => o.slotId).filter(Boolean));

  // 1. Honor explicit requested branch slot if valid & available
  if (requestedSlotId && SLOT_MAP.has(requestedSlotId) && !occupied.has(requestedSlotId)) {
    const s = SLOT_MAP.get(requestedSlotId);
    return { slotId: s.id, side: s.side, x: s.x, y: s.y, tier: s.tier, layer: 0 };
  }

  // 2. Otherwise pick a balanced, naturally distributed open slot on the requested side first,
  //    then spread across the other two sides so the tree stays lush and uncluttered.
  const sideOrder = TREE_SIDE_IDS.has(preferredSide)
    ? [preferredSide, ...TREE_SIDES.map((s) => s.id).filter((id) => id !== preferredSide)]
    : TREE_SIDES.map((s) => s.id);

  // Order slots gracefully across all 6 evergreen tiers so even 5-12 ornaments fill the whole tree evenly!
  for (const sideId of sideOrder) {
    const candidates = BRANCH_SLOTS.filter((s) => s.side === sideId && !occupied.has(s.id));
    if (candidates.length) {
      candidates.sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
      const chosen = candidates[0];
      return { slotId: chosen.id, side: chosen.side, x: chosen.x, y: chosen.y, tier: chosen.tier, layer: 0 };
    }
  }

  // 3. Overflow layering when 114+ ornaments are hung in a single year (supports hundreds of ornaments!)
  const idx = (ornaments || []).length;
  const side = sideOrder[idx % sideOrder.length];
  const layer = Math.floor(idx / BRANCH_SLOTS.length) + 1;
  const baseSlot = BRANCH_SLOTS.filter((s) => s.side === side)[idx % 38] || BRANCH_SLOTS[0];
  const angle = idx * 2.39996; // Golden angle scatter
  const ox = Math.max(20, Math.min(80, baseSlot.x + Math.cos(angle) * 2.6));
  const oy = Math.max(20, Math.min(77, baseSlot.y + Math.sin(angle) * 2.2));
  return {
    slotId: `${side}-L${layer}-${idx + 1}`,
    side,
    x: Number(ox.toFixed(2)),
    y: Number(oy.toFixed(2)),
    tier: baseSlot.tier,
    layer,
  };
}

function buildMediaUrl(slug, year, filename) {
  if (!filename) return '';
  return `/api/family/ornaments/media/${encodeURIComponent(String(year))}/${encodeURIComponent(path.basename(filename))}?village=${encodeURIComponent(slug)}`;
}

function isOrnamentOwnedByCaller(ornament, { callerToken = '', isHostOrAdmin = false } = {}) {
  if (isHostOrAdmin) return true;
  if (!ornament || !ornament.creatorToken || !callerToken) return false;
  return store.timingSafeTokenEqual(String(ornament.creatorToken), String(callerToken));
}

function sanitizeOrnamentForClient(ornament, { slug, callerToken = '', isHostOrAdmin = false } = {}) {
  if (!ornament) return null;
  const tpl = TEMPLATE_MAP.get(ornament.templateId) || ORNAMENT_TEMPLATES[0];
  const canEdit = isOrnamentOwnedByCaller(ornament, { callerToken, isHostOrAdmin });
  const year = normalizeYear(ornament.year);
  const photoUrl = ornament.photoFile
    ? buildMediaUrl(slug, year, ornament.photoFile)
    : ornament.photoRefUrl || '';
  const originalArtworkUrl = ornament.originalArtworkFile
    ? buildMediaUrl(slug, year, ornament.originalArtworkFile)
    : '';
  // Prefer AAC companion file for Safari/universal playback if generated, falling back to raw original!
  const audioPlayFile = ornament.audioPlaybackFile || ornament.audioFile || '';
  const audioUrl = audioPlayFile ? buildMediaUrl(slug, year, audioPlayFile) : '';
  const audioRawUrl = ornament.audioFile ? buildMediaUrl(slug, year, ornament.audioFile) : '';

  return {
    id: ornament.id,
    year,
    templateId: tpl.id,
    templateName: tpl.name,
    templateEmoji: tpl.emoji,
    category: tpl.category,
    isMemorial: Boolean(ornament.isMemorial || tpl.isMemorial),
    title: ornament.title || ornament.creatorName || 'Family Ornament',
    creatorName: ornament.creatorName || '',
    household: ornament.household || '',
    charId: ornament.charId || '',
    subjectType: ornament.subjectType || 'person',
    colorHex: ornament.colorHex || tpl.defaultColor,
    accentHex: ornament.accentHex || tpl.defaultAccent,
    pattern: ornament.pattern || tpl.defaultPattern,
    message: ornament.message || '',
    dedication: ornament.dedication || '',
    yearsLabel: ornament.yearsLabel || '',
    photoSourceType: ornament.photoSourceType || 'none',
    photoUrl,
    originalArtworkUrl,
    sourceKind: ornament.sourceKind || 'ornament',
    sourceRoundWord: ornament.sourceRoundWord || '',
    sourceArtistName: ornament.sourceArtistName || '',
    hasAudio: Boolean(ornament.audioFile),
    audioUrl,
    audioRawUrl,
    audioMime: ornament.audioPlaybackFile ? 'audio/mp4' : ornament.audioMime || '',
    audioDurationSec: Number(ornament.audioDurationSec) || 0,
    audioPromptUsed: ornament.audioPromptUsed || '',
    slotId: ornament.slotId || '',
    side: ornament.side || 'front',
    x: Number(ornament.x) || 50,
    y: Number(ornament.y) || 45,
    tier: Number(ornament.tier) || 3,
    layer: Number(ornament.layer) || 0,
    createdAt: Number(ornament.createdAt) || Date.now(),
    updatedAt: Number(ornament.updatedAt) || Number(ornament.createdAt) || Date.now(),
    canEdit,
    isMine: Boolean(callerToken && ornament.creatorToken && store.timingSafeTokenEqual(String(ornament.creatorToken), String(callerToken))),
  };
}

function getTreeSummary(rawSlug, rawYear = DEFAULT_TREE_YEAR) {
  const slug = store.sanitizeSlug(rawSlug);
  const year = normalizeYear(rawYear);
  const rec = loadYearRecord(slug, year);
  const list = rec.ornaments || [];
  let voiceCount = 0;
  let memorialCount = 0;
  let writtenCount = 0;
  for (const o of list) {
    if (o.audioFile) voiceCount += 1;
    if (o.isMemorial) memorialCount += 1;
    if (o.message) writtenCount += 1;
  }
  return {
    year,
    years: listYears(slug),
    ornamentsCount: list.length,
    voiceMessagesCount: voiceCount,
    memorialCount,
    writtenMessagesCount: writtenCount,
    updatedAt: rec.updatedAt || Date.now(),
  };
}

function getTreeData(rawSlug, rawYear = DEFAULT_TREE_YEAR, { callerToken = '', isHostOrAdmin = false } = {}) {
  const slug = store.sanitizeSlug(rawSlug);
  const year = normalizeYear(rawYear);
  const rec = loadYearRecord(slug, year);
  const ornaments = (rec.ornaments || []).map((o) =>
    sanitizeOrnamentForClient(o, { slug, callerToken, isHostOrAdmin })
  );
  const summary = getTreeSummary(slug, year);
  return {
    slug,
    ...summary,
    sides: TREE_SIDES,
    branchSlots: BRANCH_SLOTS,
    templates: ORNAMENT_TEMPLATES,
    colors: ORNAMENT_COLORS,
    patterns: ORNAMENT_PATTERNS,
    ornaments,
  };
}

function validateSafeRefUrl(rawUrl, slug) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  // Allow only same-origin village media or bundled static assets — never external tracking URLs or javascript:
  const safeSlugPrefix = `/media/${encodeURIComponent(slug)}/`;
  const rawSlugPrefix = `/media/${slug}/`;
  if (s.startsWith(safeSlugPrefix) || s.startsWith(rawSlugPrefix) || s.startsWith('/assets/')) {
    if (s.includes('..') || s.includes('\\')) return '';
    return s.slice(0, 320);
  }
  return '';
}

async function saveMediaBuffers({
  mediaDir,
  ornamentId,
  photoBuffer,
  photoMime,
  originalArtworkBuffer,
  originalArtworkMime,
  audioBuffer,
  audioMime,
}) {
  const result = {
    photoFile: '',
    photoMime: '',
    originalArtworkFile: '',
    originalArtworkMime: '',
    audioFile: '',
    audioMime: '',
    audioPlaybackFile: '',
  };

  if (photoBuffer && photoBuffer.length) {
    if (photoBuffer.length > MAX_PHOTO_BYTES) {
      const err = new Error('Photo is a bit too large — please pick a photo under 6 MB.');
      err.status = 413;
      throw err;
    }
    const detected = detectImageType(photoBuffer, photoMime);
    if (!detected) {
      const err = new Error('Please upload a JPG, PNG, or WebP photo for your ornament.');
      err.status = 400;
      throw err;
    }
    const filename = `photo-${ornamentId}-${Date.now().toString(36)}.${detected.ext}`;
    const target = path.join(mediaDir, filename);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, photoBuffer);
    fs.renameSync(tmp, target);
    result.photoFile = filename;
    result.photoMime = detected.mime;
  }

  if (originalArtworkBuffer && originalArtworkBuffer.length) {
    if (originalArtworkBuffer.length > MAX_PHOTO_BYTES) {
      const err = new Error('Original drawing file is a bit too large — please keep it under 6 MB.');
      err.status = 413;
      throw err;
    }
    const detectedOrig = detectImageType(originalArtworkBuffer, originalArtworkMime);
    if (!detectedOrig) {
      const err = new Error('Original drawing must be a PNG, JPG, or WebP image.');
      err.status = 400;
      throw err;
    }
    const origFilename = `drawing-orig-${ornamentId}-${Date.now().toString(36)}.${detectedOrig.ext}`;
    const target = path.join(mediaDir, origFilename);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, originalArtworkBuffer);
    fs.renameSync(tmp, target);
    result.originalArtworkFile = origFilename;
    result.originalArtworkMime = detectedOrig.mime;
  }

  if (audioBuffer && audioBuffer.length) {
    if (audioBuffer.length > MAX_AUDIO_BYTES) {
      const err = new Error('Voice message is too large — try recording up to 60 seconds.');
      err.status = 413;
      throw err;
    }
    const detected = detectAudioType(audioBuffer, audioMime);
    if (!detected) {
      const err = new Error('Unrecognized audio recording format — please try recording again.');
      err.status = 400;
      throw err;
    }
    const rawFilename = `voice-${ornamentId}-${Date.now().toString(36)}.${detected.ext}`;
    const target = path.join(mediaDir, rawFilename);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, audioBuffer);
    fs.renameSync(tmp, target);
    result.audioFile = rawFilename;
    result.audioMime = detected.mime;

    // If recorded in WebM/Ogg (Chrome/Android), generate an AAC M4A companion copy for universal iOS Safari playback
    // while ALWAYS preserving the untouched original master recording!
    if (detected.ext === 'webm' || detected.ext === 'ogg' || detected.ext === 'wav') {
      const aacFilename = `voice-${ornamentId}-${Date.now().toString(36)}-aac.m4a`;
      const aacPath = path.join(mediaDir, aacFilename);
      const ok = await tryTranscodeAudioToM4a(target, aacPath);
      if (ok) {
        result.audioPlaybackFile = aacFilename;
      }
    }
  }

  return result;
}

function unlinkQuietly(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (_) {}
}

/**
 * Create and hang a new ornament atomically with idempotency protection.
 */
async function createOrnament(rawSlug, input = {}, { callerToken = '', isHostOrAdmin = false } = {}) {
  const slug = store.sanitizeSlug(rawSlug);
  const year = normalizeYear(input.year);
  const clientRequestId = sanitizeText(input.clientRequestId, 80);

  return withVillageLock(slug, async () => {
    const rec = loadYearRecord(slug, year);

    // Idempotency check: prevent duplicate ornaments on flaky mobile retries or double-taps
    if (clientRequestId) {
      const existing = rec.ornaments.find((o) => o.clientRequestId && o.clientRequestId === clientRequestId);
      if (existing) {
        return {
          deduped: true,
          ornament: sanitizeOrnamentForClient(existing, { slug, callerToken, isHostOrAdmin }),
          summary: getTreeSummary(slug, year),
        };
      }
    }

    const templateId = String(input.templateId || 'glass-ball').trim();
    const tpl = TEMPLATE_MAP.get(templateId) || ORNAMENT_TEMPLATES[0];
    const isMemorial = Boolean(tpl.isMemorial || input.isMemorial === true || input.isMemorial === 'true');

    const title = sanitizeText(input.title || input.creatorName, 64);
    if (!title) {
      const err = new Error('Please give your ornament a name or title first!');
      err.status = 400;
      throw err;
    }

    const creatorName = sanitizeText(input.creatorName || title, 48);
    const household = sanitizeText(input.household, 48);
    const charId = sanitizeText(input.charId, 64);
    const subjectType = input.subjectType === 'pet' ? 'pet' : 'person';
    const colorHex = sanitizeColorHex(input.colorHex, tpl.defaultColor);
    const accentHex = sanitizeColorHex(input.accentHex, tpl.defaultAccent);
    const pattern = PATTERN_IDS.has(String(input.pattern || '')) ? String(input.pattern) : tpl.defaultPattern;
    const message = sanitizeText(input.message, 420);
    const dedication = sanitizeText(input.dedication, 120);
    const yearsLabel = sanitizeText(input.yearsLabel, 40);
    const audioPromptUsed = sanitizeText(input.audioPromptUsed, 120);
    const audioDurationSec = Math.max(0, Math.min(MAX_AUDIO_DURATION_SEC, Number(input.audioDurationSec) || 0));
    const sourceKind = ['sketch-drawing', 'sketch-glowup'].includes(String(input.sourceKind || ''))
      ? String(input.sourceKind)
      : 'ornament';
    const sourceRoundWord = sanitizeText(input.sourceRoundWord, 64);
    const sourceArtistName = sanitizeText(input.sourceArtistName, 48);

    const ornamentId = `orn-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const { mediaDir } = getYearDir(slug, year);

    // Decode optional uploaded photo/drawing/audio buffers (from multipart req.files or base64 data URLs)
    let photoBuf = Buffer.isBuffer(input.photoBuffer) ? input.photoBuffer : null;
    let photoMime = String(input.photoMime || '');
    if (!photoBuf && input.photoDataUrl) {
      const parsed = parseDataUrl(input.photoDataUrl);
      if (parsed) {
        photoBuf = parsed.buffer;
        photoMime = parsed.mime;
      }
    }

    let origArtBuf = Buffer.isBuffer(input.originalArtworkBuffer) ? input.originalArtworkBuffer : null;
    let origArtMime = String(input.originalArtworkMime || '');
    if (!origArtBuf && input.originalArtworkDataUrl) {
      const parsed = parseDataUrl(input.originalArtworkDataUrl);
      if (parsed) {
        origArtBuf = parsed.buffer;
        origArtMime = parsed.mime;
      }
    }

    let audioBuf = Buffer.isBuffer(input.audioBuffer) ? input.audioBuffer : null;
    let audioMime = String(input.audioMime || '');
    if (!audioBuf && input.audioDataUrl) {
      const parsed = parseDataUrl(input.audioDataUrl);
      if (parsed) {
        audioBuf = parsed.buffer;
        audioMime = parsed.mime;
      }
    }

    const savedMedia = await saveMediaBuffers({
      mediaDir,
      ornamentId,
      photoBuffer: photoBuf,
      photoMime,
      originalArtworkBuffer: origArtBuf,
      originalArtworkMime: origArtMime,
      audioBuffer: audioBuf,
      audioMime,
    });

    const photoRefUrl = savedMedia.photoFile ? '' : validateSafeRefUrl(input.photoRefUrl, slug);
    const photoSourceType = savedMedia.photoFile
      ? sourceKind === 'sketch-drawing' || sourceKind === 'sketch-glowup'
        ? sourceKind
        : 'upload'
      : photoRefUrl
        ? ['character', 'picture-book', 'sketch-drawing', 'sketch-glowup'].includes(input.photoSourceType)
          ? input.photoSourceType
          : 'character'
        : 'none';

    const preferredSide = TREE_SIDE_IDS.has(String(input.side || '')) ? String(input.side) : 'front';
    const placement = pickBranchSlot(rec.ornaments, preferredSide, String(input.slotId || '').trim());

    const now = Date.now();
    const record = {
      id: ornamentId,
      clientRequestId: clientRequestId || '',
      year,
      templateId: tpl.id,
      isMemorial,
      title,
      creatorName,
      household,
      charId,
      subjectType,
      colorHex,
      accentHex,
      pattern,
      message,
      dedication,
      yearsLabel,
      photoSourceType,
      photoFile: savedMedia.photoFile,
      photoMime: savedMedia.photoMime,
      photoRefUrl,
      originalArtworkFile: savedMedia.originalArtworkFile,
      originalArtworkMime: savedMedia.originalArtworkMime,
      sourceKind,
      sourceRoundWord,
      sourceArtistName,
      audioFile: savedMedia.audioFile,
      audioPlaybackFile: savedMedia.audioPlaybackFile,
      audioMime: savedMedia.audioMime,
      audioDurationSec: savedMedia.audioFile ? audioDurationSec : 0,
      audioPromptUsed: savedMedia.audioFile ? audioPromptUsed : '',
      slotId: placement.slotId,
      side: placement.side,
      x: placement.x,
      y: placement.y,
      tier: placement.tier,
      layer: placement.layer,
      creatorToken: String(callerToken || '').trim().slice(0, 80),
      createdAt: now,
      updatedAt: now,
    };

    rec.ornaments.push(record);
    saveYearRecordAtomic(slug, year, rec);

    return {
      deduped: false,
      ornament: sanitizeOrnamentForClient(record, { slug, callerToken, isHostOrAdmin }),
      summary: getTreeSummary(slug, year),
    };
  });
}

/**
 * Edit an existing ornament (creator device token OR Host/Admin ONLY).
 * Supports updating text, template, colors, moving branch slot, replacing photo/audio, or removing audio.
 */
async function updateOrnament(rawSlug, rawYear, ornamentId, patch = {}, { callerToken = '', isHostOrAdmin = false } = {}) {
  const slug = store.sanitizeSlug(rawSlug);
  const year = normalizeYear(rawYear);
  const id = String(ornamentId || '').trim();

  return withVillageLock(slug, async () => {
    const rec = loadYearRecord(slug, year);
    const idx = rec.ornaments.findIndex((o) => o.id === id);
    if (idx === -1) {
      const err = new Error('Ornament not found.');
      err.status = 404;
      throw err;
    }

    const cur = rec.ornaments[idx];
    if (!isOrnamentOwnedByCaller(cur, { callerToken, isHostOrAdmin })) {
      const err = new Error('Only the village member who created this ornament (or the host) can edit or replace its message.');
      err.status = 403;
      err.ownerRequired = true;
      throw err;
    }

    const { mediaDir } = getYearDir(slug, year);
    const next = { ...cur };

    if (patch.templateId !== undefined && TEMPLATE_MAP.has(String(patch.templateId))) {
      const tpl = TEMPLATE_MAP.get(String(patch.templateId));
      next.templateId = tpl.id;
      next.isMemorial = Boolean(tpl.isMemorial || patch.isMemorial === true);
    }
    if (patch.title !== undefined) {
      const t = sanitizeText(patch.title, 64);
      if (t) next.title = t;
    }
    if (patch.creatorName !== undefined) next.creatorName = sanitizeText(patch.creatorName, 48);
    if (patch.household !== undefined) next.household = sanitizeText(patch.household, 48);
    if (patch.colorHex !== undefined) next.colorHex = sanitizeColorHex(patch.colorHex, next.colorHex);
    if (patch.accentHex !== undefined) next.accentHex = sanitizeColorHex(patch.accentHex, next.accentHex);
    if (patch.pattern !== undefined && PATTERN_IDS.has(String(patch.pattern))) next.pattern = String(patch.pattern);
    if (patch.message !== undefined) next.message = sanitizeText(patch.message, 420);
    if (patch.dedication !== undefined) next.dedication = sanitizeText(patch.dedication, 120);
    if (patch.yearsLabel !== undefined) next.yearsLabel = sanitizeText(patch.yearsLabel, 40);

    // Optional branch relocation
    if (patch.slotId !== undefined && patch.slotId !== cur.slotId) {
      const others = rec.ornaments.filter((o) => o.id !== id);
      const placement = pickBranchSlot(others, patch.side || cur.side, String(patch.slotId || '').trim());
      next.slotId = placement.slotId;
      next.side = placement.side;
      next.x = placement.x;
      next.y = placement.y;
      next.tier = placement.tier;
      next.layer = placement.layer;
    }

    // Optional remove audio
    if (patch.removeAudio === true || patch.removeAudio === 'true') {
      if (cur.audioFile) unlinkQuietly(path.join(mediaDir, path.basename(cur.audioFile)));
      if (cur.audioPlaybackFile) unlinkQuietly(path.join(mediaDir, path.basename(cur.audioPlaybackFile)));
      next.audioFile = '';
      next.audioPlaybackFile = '';
      next.audioMime = '';
      next.audioDurationSec = 0;
    }

    // Optional replace photo or audio
    let photoBuf = Buffer.isBuffer(patch.photoBuffer) ? patch.photoBuffer : null;
    let photoMime = String(patch.photoMime || '');
    if (!photoBuf && patch.photoDataUrl) {
      const parsed = parseDataUrl(patch.photoDataUrl);
      if (parsed) {
        photoBuf = parsed.buffer;
        photoMime = parsed.mime;
      }
    }
    let audioBuf = Buffer.isBuffer(patch.audioBuffer) ? patch.audioBuffer : null;
    let audioMime = String(patch.audioMime || '');
    if (!audioBuf && patch.audioDataUrl) {
      const parsed = parseDataUrl(patch.audioDataUrl);
      if (parsed) {
        audioBuf = parsed.buffer;
        audioMime = parsed.mime;
      }
    }

    if (photoBuf || audioBuf) {
      const savedMedia = await saveMediaBuffers({
        mediaDir,
        ornamentId: cur.id,
        photoBuffer: photoBuf,
        photoMime,
        audioBuffer: audioBuf,
        audioMime,
      });
      if (savedMedia.photoFile) {
        if (cur.photoFile) unlinkQuietly(path.join(mediaDir, path.basename(cur.photoFile)));
        next.photoFile = savedMedia.photoFile;
        next.photoMime = savedMedia.photoMime;
        next.photoRefUrl = '';
        next.photoSourceType = 'upload';
      }
      if (savedMedia.audioFile) {
        if (cur.audioFile) unlinkQuietly(path.join(mediaDir, path.basename(cur.audioFile)));
        if (cur.audioPlaybackFile) unlinkQuietly(path.join(mediaDir, path.basename(cur.audioPlaybackFile)));
        next.audioFile = savedMedia.audioFile;
        next.audioPlaybackFile = savedMedia.audioPlaybackFile;
        next.audioMime = savedMedia.audioMime;
        next.audioDurationSec = Math.max(0, Math.min(MAX_AUDIO_DURATION_SEC, Number(patch.audioDurationSec) || 0));
      }
    } else if (patch.photoRefUrl !== undefined) {
      const safeRef = validateSafeRefUrl(patch.photoRefUrl, slug);
      if (safeRef) {
        if (cur.photoFile) unlinkQuietly(path.join(mediaDir, path.basename(cur.photoFile)));
        next.photoFile = '';
        next.photoMime = '';
        next.photoRefUrl = safeRef;
        next.photoSourceType = patch.photoSourceType || 'character';
      }
    }

    next.updatedAt = Date.now();
    rec.ornaments[idx] = next;
    saveYearRecordAtomic(slug, year, rec);

    return {
      ornament: sanitizeOrnamentForClient(next, { slug, callerToken, isHostOrAdmin }),
      summary: getTreeSummary(slug, year),
    };
  });
}

/**
 * Delete an ornament and clean up its private photo/audio files (creator or Host/Admin ONLY).
 */
async function deleteOrnament(rawSlug, rawYear, ornamentId, { callerToken = '', isHostOrAdmin = false } = {}) {
  const slug = store.sanitizeSlug(rawSlug);
  const year = normalizeYear(rawYear);
  const id = String(ornamentId || '').trim();

  return withVillageLock(slug, async () => {
    const rec = loadYearRecord(slug, year);
    const idx = rec.ornaments.findIndex((o) => o.id === id);
    if (idx === -1) {
      const err = new Error('Ornament not found.');
      err.status = 404;
      throw err;
    }

    const cur = rec.ornaments[idx];
    if (!isOrnamentOwnedByCaller(cur, { callerToken, isHostOrAdmin })) {
      const err = new Error('Only the creator of this ornament (or the host) can remove it.');
      err.status = 403;
      err.ownerRequired = true;
      throw err;
    }

    const { mediaDir } = getYearDir(slug, year);
    if (cur.photoFile) unlinkQuietly(path.join(mediaDir, path.basename(cur.photoFile)));
    if (cur.originalArtworkFile) unlinkQuietly(path.join(mediaDir, path.basename(cur.originalArtworkFile)));
    if (cur.audioFile) unlinkQuietly(path.join(mediaDir, path.basename(cur.audioFile)));
    if (cur.audioPlaybackFile) unlinkQuietly(path.join(mediaDir, path.basename(cur.audioPlaybackFile)));

    rec.ornaments.splice(idx, 1);
    saveYearRecordAtomic(slug, year, rec);

    return {
      deletedId: id,
      year,
      summary: getTreeSummary(slug, year),
    };
  });
}

/**
 * Resolve a private ornament media file safely (strictly preventing directory traversal).
 */
function resolveMediaFile(rawSlug, rawYear, rawFilename) {
  const slug = store.sanitizeSlug(rawSlug);
  const year = normalizeYear(rawYear);
  const safeName = path.basename(String(rawFilename || ''));
  if (!safeName || !/^[a-z0-9._-]+$/i.test(safeName)) return null;
  const { mediaDir } = getYearDir(slug, year);
  const fullPath = path.join(mediaDir, safeName);
  const resolved = path.resolve(fullPath);
  if (!resolved.startsWith(path.resolve(mediaDir) + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;

  const ext = path.extname(safeName).toLowerCase();
  const mimeByExt = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.m4a': 'audio/mp4',
    '.mp4': 'audio/mp4',
    '.mp3': 'audio/mpeg',
    '.webm': 'audio/webm',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
  };
  const mime = mimeByExt[ext];
  if (!mime) return null;
  return { fullPath: resolved, safeName, mime, isAudio: mime.startsWith('audio/') };
}

/**
 * Build a complete private backup ZIP archive containing all ornament metadata, photos, and raw voice recordings.
 * Intended for Host / Super-Admin archival download.
 */
function buildBackupZip(rawSlug, specificYear = null) {
  const slug = store.sanitizeSlug(rawSlug);
  const years = specificYear ? [normalizeYear(specificYear)] : listYears(slug);
  const entries = [];
  const manifestYears = [];

  for (const year of years) {
    const { yearDir, mediaDir } = getYearDir(slug, year);
    const rec = loadYearRecord(slug, year);
    // Strip internal device tokens from backup manifest while preserving complete memory metadata
    const portableOrnaments = (rec.ornaments || []).map(({ creatorToken, ...rest }) => rest);
    const jsonBuf = Buffer.from(
      JSON.stringify({ ...rec, ornaments: portableOrnaments }, null, 2),
      'utf8'
    );
    entries.push({ name: `${year}/ornaments.json`, buffer: jsonBuf });

    let mediaCount = 0;
    if (fs.existsSync(mediaDir)) {
      for (const fname of fs.readdirSync(mediaDir)) {
        const full = path.join(mediaDir, fname);
        try {
          const stat = fs.statSync(full);
          if (!stat.isFile()) continue;
          entries.push({
            name: `${year}/media/${fname}`,
            buffer: fs.readFileSync(full),
            mtime: stat.mtime,
          });
          mediaCount += 1;
        } catch (_) {}
      }
    }
    manifestYears.push({
      year,
      ornamentsCount: portableOrnaments.length,
      mediaFilesCount: mediaCount,
      dirPresent: fs.existsSync(yearDir),
    });
  }

  const manifest = {
    exportVersion: 1,
    villageSlug: slug,
    exportedAt: new Date().toISOString(),
    years: manifestYears,
    note: 'Holiday World Community Christmas Tree backup archive (metadata, original uploaded photos, and voice recordings).',
  };
  entries.unshift({
    name: 'MANIFEST.json',
    buffer: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'),
  });

  return {
    filename: `Holiday-World-Tree-Backup-${specificYear ? normalizeYear(specificYear) : 'AllYears'}.zip`,
    buffer: zipUtil.buildZipBuffer(entries),
    manifest,
  };
}

module.exports = {
  DEFAULT_TREE_YEAR,
  TREE_SIDES,
  ORNAMENT_TEMPLATES,
  ORNAMENT_COLORS,
  ORNAMENT_PATTERNS,
  BRANCH_SLOTS,
  MAX_PHOTO_BYTES,
  MAX_AUDIO_BYTES,
  MAX_AUDIO_DURATION_SEC,
  normalizeYear,
  listYears,
  getTreeSummary,
  getTreeData,
  createOrnament,
  updateOrnament,
  deleteOrnament,
  resolveMediaFile,
  buildBackupZip,
  detectImageType,
  detectAudioType,
  pickBranchSlot,
};
