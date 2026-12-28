'use strict';

/**
 * Santa's Sketch & Guess (Holiday Pictionary) — Holiday World V2 Integration Bridge
 *
 * Purpose:
 * - Establishes a clean, non-destructive integration seam for the separate Gemini session's
 *   Holiday Pictionary engine without independently rebuilding or overwriting it.
 * - Auto-detects if `lib/sketch-engine.js` or `lib/pictionary-engine.js` has been merged.
 * - Connects end-of-round drawings directly to:
 *     1. Private village drawing download ("Save My Drawing")
 *     2. Family Picture Book ("Add to the Picture Book")
 *     3. Zero-AI local Ornament Studio ("Make a Christmas Ornament" / "Hang It on Our Family Tree")
 *        preserving BOTH the untouched original drawing AND an optional authorized Magic Glow-Up!
 * - Zero paid AI calls ($0.00). Strictly private & password-gated via server.js middleware.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const ornamentStore = require('./ornament-store');

const MAX_DRAWING_BYTES = 6 * 1024 * 1024;
const DRAFT_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours for an in-progress Tree Ornament handoff draft

function detectInstalledSketchEngine() {
  const candidates = [
    path.join(__dirname, 'sketch-engine.js'),
    path.join(__dirname, 'pictionary-engine.js'),
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      try {
        const mod = require(filePath);
        return { installed: true, modulePath: path.basename(filePath), engine: mod };
      } catch (err) {
        return { installed: false, modulePath: path.basename(filePath), error: err.message, engine: null };
      }
    }
  }
  return { installed: false, modulePath: null, engine: null };
}

function getLiveSketchState(slug) {
  const detected = detectInstalledSketchEngine();
  if (!detected.installed || !detected.engine) {
    return {
      installed: false,
      active: false,
      phase: 'not-installed',
      playerCount: 0,
      mode: null,
      drawerName: '',
    };
  }
  try {
    const fn = detected.engine.getGame || detected.engine.getPublicState || detected.engine.getState;
    const st = typeof fn === 'function' ? fn(slug) : null;
    const phase = st?.phase || 'idle';
    const active = Boolean(st && phase !== 'idle' && phase !== 'closed');
    const players = Array.isArray(st?.players) ? st.players : [];
    return {
      installed: true,
      active,
      phase,
      playerCount: players.length,
      mode: st?.mode || null,
      drawerName: st?.drawerName || st?.drawer?.name || '',
    };
  } catch (_) {
    return { installed: true, active: false, phase: 'idle', playerCount: 0, mode: null, drawerName: '' };
  }
}

function sanitizeText(raw, maxLen = 80) {
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLen);
}

function parseDataUrl(dataUrl) {
  const s = String(dataUrl || '').trim();
  const m = s.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) return null;
  try {
    const mime = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
    const buffer = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
    return { mime, buffer };
  } catch (_) {
    return null;
  }
}

function detectImageMagic(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function getDraftsDir(rawSlug) {
  const { dir: vDir } = store.getVillageDir(rawSlug);
  const dir = path.join(vDir, 'sketch-drafts');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function saveVillageDrawingFile(rawSlug, filename, buf) {
  const { slug, uploads } = store.getVillageDir(rawSlug);
  const safeName = path.basename(filename);
  const target = path.join(uploads, safeName);
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, target);
  return `/media/${encodeURIComponent(slug)}/${encodeURIComponent(safeName)}`;
}

function pruneOldDrafts(dir) {
  try {
    const now = Date.now();
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.json')) continue;
      const full = path.join(dir, name);
      try {
        const meta = JSON.parse(fs.readFileSync(full, 'utf8'));
        if (now - Number(meta.createdAt || 0) > DRAFT_TTL_MS) {
          fs.unlinkSync(full);
          if (meta.drawingFile) {
            const fp = path.join(dir, path.basename(meta.drawingFile));
            if (fs.existsSync(fp)) fs.unlinkSync(fp);
          }
          if (meta.glowUpFile) {
            const gp = path.join(dir, path.basename(meta.glowUpFile));
            if (fs.existsSync(gp)) fs.unlinkSync(gp);
          }
        }
      } catch (_) {}
    }
  } catch (_) {}
}

/**
 * Save a finished Sketch & Guess drawing into private village storage and optionally:
 * - Add it to the Family Picture Book (preserving original + optional authorized Magic Glow-Up)
 * - Create an immediate zero-AI Family Christmas Tree Ornament (with optional written/voice greeting)
 * - OR prepare a Tree Studio Draft (`/tree?fromDrawing=<draftId>`) so the artist can pick an ornament frame
 *   and record a Christmas voice greeting before hanging it on our Family Tree!
 */
async function saveDrawingKeepsake(rawSlug, input = {}, { callerToken = '', isHostOrAdmin = false } = {}) {
  const slug = store.sanitizeSlug(rawSlug);
  const artistName = sanitizeText(input.artistName || input.creatorName || 'Family Artist', 48);
  const roundWord = sanitizeText(input.roundWord || input.promptWord || input.title || 'Christmas Drawing', 64);
  const charId = sanitizeText(input.charId, 64);
  const household = sanitizeText(input.household, 48);
  const message = sanitizeText(input.message, 420);
  const year = ornamentStore.normalizeYear(input.year || ornamentStore.DEFAULT_TREE_YEAR);

  // Validate primary original drawing buffer (REQUIRED — original artwork is always preserved!)
  let origBuf = Buffer.isBuffer(input.originalDrawingBuffer) ? input.originalDrawingBuffer : null;
  if (!origBuf && input.originalDrawingDataUrl) {
    const parsed = parseDataUrl(input.originalDrawingDataUrl);
    if (parsed) origBuf = parsed.buffer;
  }
  if (!origBuf || origBuf.length < 12) {
    const err = new Error('Please provide a valid PNG, JPG, or WebP drawing first.');
    err.status = 400;
    throw err;
  }
  if (origBuf.length > MAX_DRAWING_BYTES) {
    const err = new Error('Drawing file is too large (6 MB max).');
    err.status = 413;
    throw err;
  }
  const origDetected = detectImageMagic(origBuf);
  if (!origDetected) {
    const err = new Error('Drawing must be a valid PNG, JPG, or WebP image.');
    err.status = 400;
    throw err;
  }

  // Optional authorized Magic Glow-Up buffer (only when explicitly chosen by artist!)
  let glowBuf = Buffer.isBuffer(input.glowUpBuffer) ? input.glowUpBuffer : null;
  if (!glowBuf && input.glowUpDataUrl) {
    const parsed = parseDataUrl(input.glowUpDataUrl);
    if (parsed) glowBuf = parsed.buffer;
  }
  let glowDetected = null;
  if (glowBuf && glowBuf.length > 0) {
    if (glowBuf.length > MAX_DRAWING_BYTES) {
      const err = new Error('Magic Glow-Up image is too large (6 MB max).');
      err.status = 413;
      throw err;
    }
    glowDetected = detectImageMagic(glowBuf);
    if (!glowDetected) {
      const err = new Error('Magic Glow-Up image must be a valid PNG, JPG, or WebP image.');
      err.status = 400;
      throw err;
    }
  }

  const useGlowUpAsOrnament = Boolean(glowBuf && glowDetected && input.useGlowUpAsOrnament !== false);
  const addToPictureBook = Boolean(input.addToPictureBook);
  const hangImmediately = Boolean(input.hangImmediately);
  const createTreeDraft = input.createTreeDraft !== false && !hangImmediately;

  // 1. Always save private village media copy for "Save My Drawing", Picture Book & future reuse (Tree Ornament / Toybox vehicle)!
  const stamp = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const assetId = `skart-${stamp}`;
  const origRelName = `sketch-orig-${stamp}.${origDetected.ext}`;
  const savedOrigUrl = saveVillageDrawingFile(slug, origRelName, origBuf);
  let glowRelName = '';
  let savedGlowUrl = '';
  if (glowBuf && glowDetected) {
    glowRelName = `sketch-glow-${stamp}.${glowDetected.ext}`;
    savedGlowUrl = saveVillageDrawingFile(slug, glowRelName, glowBuf);
  }

  const reusableAsset = recordReusableDrawingAsset(slug, {
    assetId,
    artistName,
    roundWord,
    charId,
    household,
    message,
    originalFile: origRelName,
    originalUrl: savedOrigUrl,
    originalMime: origDetected.mime,
    originalBytes: origBuf.length,
    glowUpFile: glowRelName || null,
    glowUpUrl: savedGlowUrl || null,
    glowUpMime: glowDetected ? glowDetected.mime : null,
    createdAt: Date.now(),
  });

  // 2. Optionally add to Family Picture Book (preserving original drawing alongside glow-up!)
  let pictureBookEntry = null;
  if (addToPictureBook) {
    pictureBookEntry = store.addPoster(slug, {
      id: `sketch-art-${stamp}`,
      reusableAssetId: assetId,
      title: `${artistName}’s "${roundWord}" Drawing`,
      caption: message || `Drawn by ${artistName} in Santa’s Sketch & Guess!`,
      sceneName: "Santa's Sketch & Guess",
      sceneId: 'sketch',
      url: useGlowUpAsOrnament && savedGlowUrl ? savedGlowUrl : savedOrigUrl,
      originalArtworkUrl: savedOrigUrl,
      glowUpUrl: savedGlowUrl || undefined,
      sourceKind: useGlowUpAsOrnament && savedGlowUrl ? 'sketch-glowup' : 'sketch-drawing',
      artistName,
      roundWord,
      charIds: charId ? [charId] : [],
      createdAt: Date.now(),
    });
  }

  // 3. Optionally hang immediately on the Family Christmas Tree ($0.00 local ornament rendering!)
  let ornamentResult = null;
  if (hangImmediately) {
    ornamentResult = await ornamentStore.createOrnament(
      slug,
      {
        year,
        clientRequestId: sanitizeText(input.clientRequestId || `sketch-orn-${stamp}`, 80),
        templateId: sanitizeText(input.templateId || 'picture-frame', 40),
        title: sanitizeText(input.ornamentTitle || `${artistName}’s ${roundWord}`, 64),
        creatorName: artistName,
        household,
        charId,
        colorHex: input.colorHex || '#8d1d26',
        accentHex: input.accentHex || '#e5b952',
        pattern: input.pattern || 'holly',
        message: message || `Drawn by ${artistName} — "${roundWord}"!`,
        side: input.side || 'front',
        photoBuffer: useGlowUpAsOrnament && glowBuf ? glowBuf : origBuf,
        photoMime: useGlowUpAsOrnament && glowDetected ? glowDetected.mime : origDetected.mime,
        // ALWAYS preserve the untouched original drawing right alongside the ornament!
        originalArtworkBuffer: origBuf,
        originalArtworkMime: origDetected.mime,
        sourceKind: useGlowUpAsOrnament && glowBuf ? 'sketch-glowup' : 'sketch-drawing',
        sourceRoundWord: roundWord,
        sourceArtistName: artistName,
        audioBuffer: input.audioBuffer || null,
        audioMime: input.audioMime || '',
        audioDataUrl: input.audioDataUrl || '',
        audioDurationSec: Number(input.audioDurationSec) || 0,
      },
      { callerToken, isHostOrAdmin }
    );
  }

  // 4. Optionally prepare a private Tree Ornament Studio draft so the artist can customize template + record voice!
  let draft = null;
  if (createTreeDraft) {
    const draftsDir = getDraftsDir(slug);
    pruneOldDrafts(draftsDir);
    const draftId = `skd-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const drawingFile = `${draftId}-orig.${origDetected.ext}`;
    fs.writeFileSync(path.join(draftsDir, drawingFile), origBuf);
    let glowUpFile = '';
    if (glowBuf && glowDetected) {
      glowUpFile = `${draftId}-glow.${glowDetected.ext}`;
      fs.writeFileSync(path.join(draftsDir, glowUpFile), glowBuf);
    }
    const meta = {
      draftId,
      slug,
      year,
      artistName,
      roundWord,
      charId,
      household,
      message,
      drawingFile,
      drawingMime: origDetected.mime,
      glowUpFile,
      glowUpMime: glowDetected ? glowDetected.mime : '',
      useGlowUpAsOrnament,
      originalMediaUrl: savedOrigUrl,
      glowUpMediaUrl: savedGlowUrl,
      createdAt: Date.now(),
    };
    fs.writeFileSync(path.join(draftsDir, `${draftId}.json`), JSON.stringify(meta, null, 2));
    draft = {
      draftId,
      treeUrl: `/v/${encodeURIComponent(slug)}/tree?fromDrawing=${encodeURIComponent(draftId)}`,
      artistName,
      roundWord,
      hasGlowUp: Boolean(glowUpFile),
    };
  }

  return {
    ok: true,
    aiSpendUsd: 0,
    reusableAsset,
    drawingUrl: savedOrigUrl,
    glowUpUrl: savedGlowUrl || null,
    pictureBookEntry,
    ornament: ornamentResult ? ornamentResult.ornament : null,
    treeSummary: ornamentResult ? ornamentResult.summary : null,
    draft,
  };
}

function getDrawingsIndexPath(rawSlug) {
  const { dir } = store.getVillageDir(rawSlug);
  return path.join(dir, 'drawings-index.json');
}

function readDrawingsIndex(rawSlug) {
  const idxPath = getDrawingsIndexPath(rawSlug);
  if (!fs.existsSync(idxPath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function recordReusableDrawingAsset(rawSlug, entry) {
  const list = readDrawingsIndex(rawSlug);
  const record = {
    assetId: entry.assetId,
    artistName: entry.artistName,
    roundWord: entry.roundWord,
    charId: entry.charId || '',
    household: entry.household || '',
    message: entry.message || '',
    originalFile: entry.originalFile,
    originalUrl: entry.originalUrl,
    originalMime: entry.originalMime || 'image/png',
    originalBytes: Number(entry.originalBytes || 0),
    glowUpFile: entry.glowUpFile || null,
    glowUpUrl: entry.glowUpUrl || null,
    glowUpMime: entry.glowUpMime || null,
    createdAt: Number(entry.createdAt || Date.now()),
    targets: {
      treeOrnament: true,
      pictureBook: true,
      toyboxVehicleReady: true,
    },
  };
  list.unshift(record);
  if (list.length > 250) list.length = 250;
  const idxPath = getDrawingsIndexPath(rawSlug);
  const tmp = `${idxPath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
  fs.renameSync(tmp, idxPath);
  return {
    assetId: record.assetId,
    artistName: record.artistName,
    roundWord: record.roundWord,
    charId: record.charId,
    household: record.household,
    message: record.message,
    originalUrl: record.originalUrl,
    originalMime: record.originalMime,
    glowUpUrl: record.glowUpUrl,
    createdAt: record.createdAt,
    targets: record.targets,
  };
}

function listReusableDrawings(rawSlug, { limit = 60 } = {}) {
  const max = Math.max(1, Math.min(250, Number(limit) || 60));
  return readDrawingsIndex(rawSlug)
    .slice(0, max)
    .map((r) => ({
      assetId: r.assetId,
      artistName: r.artistName,
      roundWord: r.roundWord,
      charId: r.charId || '',
      household: r.household || '',
      message: r.message || '',
      originalUrl: r.originalUrl,
      originalMime: r.originalMime || 'image/png',
      glowUpUrl: r.glowUpUrl || null,
      createdAt: r.createdAt,
      targets: r.targets || { treeOrnament: true, pictureBook: true, toyboxVehicleReady: true },
    }));
}

function getReusableDrawing(rawSlug, assetId) {
  const id = String(assetId || '').trim();
  if (!/^skart-[a-z0-9-]+$/i.test(id)) return null;
  return readDrawingsIndex(rawSlug).find((r) => r.assetId === id) || null;
}

function readReusableDrawingBuffer(rawSlug, assetId, { variant = 'original' } = {}) {
  const record = getReusableDrawing(rawSlug, assetId);
  if (!record) return null;
  const { uploads } = store.getVillageDir(rawSlug);
  const useGlow = variant === 'glowup' && Boolean(record.glowUpFile);
  const filename = path.basename(useGlow ? record.glowUpFile : record.originalFile || '');
  if (!filename) return null;
  const fullPath = path.join(uploads, filename);
  if (!fs.existsSync(fullPath)) return null;
  return {
    buffer: fs.readFileSync(fullPath),
    mime: (useGlow ? record.glowUpMime : record.originalMime) || 'image/png',
    record,
  };
}

function getDrawingDraft(rawSlug, rawDraftId) {
  const slug = store.sanitizeSlug(rawSlug);
  const draftId = String(rawDraftId || '').trim();
  if (!/^skd-[a-z0-9-]+$/i.test(draftId)) return null;
  const draftsDir = getDraftsDir(slug);
  const metaPath = path.join(draftsDir, `${draftId}.json`);
  if (!fs.existsSync(metaPath)) return null;
  try {
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    if (Date.now() - Number(meta.createdAt || 0) > DRAFT_TTL_MS) return null;
    const origPath = path.join(draftsDir, path.basename(meta.drawingFile || ''));
    const glowPath = meta.glowUpFile ? path.join(draftsDir, path.basename(meta.glowUpFile)) : '';
    const origDataUrl = fs.existsSync(origPath)
      ? `data:${meta.drawingMime || 'image/png'};base64,${fs.readFileSync(origPath).toString('base64')}`
      : '';
    const glowDataUrl = glowPath && fs.existsSync(glowPath)
      ? `data:${meta.glowUpMime || 'image/png'};base64,${fs.readFileSync(glowPath).toString('base64')}`
      : '';
    return {
      draftId: meta.draftId,
      artistName: meta.artistName,
      roundWord: meta.roundWord,
      charId: meta.charId,
      household: meta.household,
      message: meta.message,
      hasGlowUp: Boolean(glowDataUrl),
      useGlowUpAsOrnament: Boolean(meta.useGlowUpAsOrnament && glowDataUrl),
      originalArtworkDataUrl: origDataUrl,
      glowUpDataUrl: glowDataUrl,
      previewDataUrl: meta.useGlowUpAsOrnament && glowDataUrl ? glowDataUrl : origDataUrl,
      originalMediaUrl: meta.originalMediaUrl || '',
      glowUpMediaUrl: meta.glowUpMediaUrl || '',
    };
  } catch (_) {
    return null;
  }
}

module.exports = {
  detectInstalledSketchEngine,
  getLiveSketchState,
  saveDrawingKeepsake,
  getDrawingDraft,
  listReusableDrawings,
  getReusableDrawing,
  readReusableDrawingBuffer,
};
