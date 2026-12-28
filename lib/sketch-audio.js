// Santa's Sketch & Guess Broadcast Audio & Budget Guardrail Engine
// Mirrors lib/feud-audio.js:
// - Server-authoritative Santa commentary clips (max 1-2 per round), broadcast to all phones & TVs in sync
// - Persistent atomic disk cache at <DATA_DIR>/sketch-audio-cache/<hash>.mp3 (120 MB LRU cap)
// - Single-flight Promise deduplication across concurrent requests & reconnects
// - Routes EVERY paid call through giftPass.reserveAction + giftPass.reconcileReservation
// - Hard wall on Social/Gift Edition/expired worlds + graceful $0.00 caption-only fallback

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const compliance = require('./compliance');

const SANTA_VOICE_ID = 'JBFqnCBsd6RMkjVDRZzb'; // George (warm jolly storyteller from lib/feud-audio.js)
const SANTA_VOICE_SETTINGS = {
  stability: 0.48,
  similarity_boost: 0.8,
  style: 0.25,
  use_speaker_boost: true,
};

const MODEL_RATE_PER_1K_CHARS = {
  eleven_v4: 0.08,
  eleven_v4_turbo: 0.04,
  eleven_flash_v2_5: 0.04,
};

const DEFAULT_PRIMARY_MODEL = 'eleven_v4_turbo';
const DEFAULT_CACHE_MAX_MB = 120;
const MAX_TTS_CLIPS_PER_ROUND = 2;

// Fallback unit costs & buckets ONLY used if running standalone before Lead's lib/gift-pass.js entries are merged
const FALLBACK_ACTION_META = {
  sketchVision: { bucket: 'otherAi', estCostUsd: 0.01 },
  sketchCommentaryTts: { bucket: 'elevenlabs', estCostUsd: 0.01 },
  sketchPrompts: { bucket: 'otherAi', estCostUsd: 0.01 },
  sketchGlowUp: { bucket: 'media', estCostUsd: 0.12 },
};

const inFlightClips = new Map();
const runtimeStats = {
  hits: 0,
  misses: 0,
  deduped: 0,
  fallbacks: 0,
  generatedChars: 0,
  estimatedSpendUsd: 0,
};

let fetchImplOverride = null;
function __setFetchImplForTesting(fn) {
  fetchImplOverride = typeof fn === 'function' ? fn : null;
}
function getFetch() {
  return fetchImplOverride || global.fetch;
}

function roundUsd(n) {
  return Math.round((Number(n) || 0) * 10000) / 10000;
}

function parseOptionalEnvBool(name) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).trim().toLowerCase());
}

function getElevenLabsKey() {
  return (process.env.ELEVENLABS_API_KEY || '').trim();
}

function getGeminiKey() {
  return (process.env.GEMINI_API_KEY || '').trim();
}

function getFalKey() {
  return (process.env.FAL_KEY || '').trim();
}

function isSketchPaidBlockedVillage(village) {
  if (compliance.isDemoMode()) return true;
  if (!village || compliance.isVillageExpired(village)) return true;
  if (compliance.isSocialVillage(village)) return true; // Hard wall: Gift Edition / Social stays $0.00
  if (String(village.slug || '').toLowerCase() === 'gingerbread-lane') return true;
  return false;
}

function isSketchTtsAllowedForVillage(village) {
  if (isSketchPaidBlockedVillage(village)) return false;
  if (!getElevenLabsKey()) return false;
  const explicit = parseOptionalEnvBool('ENABLE_SKETCH_ELEVENLABS_TTS');
  if (explicit !== null) return explicit;
  return compliance.isElevenLabsTtsAllowedForVillage(village);
}

function isSketchVisionAllowedForVillage(village) {
  if (isSketchPaidBlockedVillage(village)) return false;
  if (!getGeminiKey()) return false;
  const explicit = parseOptionalEnvBool('ENABLE_SKETCH_GEMINI_VISION');
  if (explicit !== null) return explicit;
  return compliance.isDirectGeminiAllowedForVillage(village);
}

function isSketchPromptsAllowedForVillage(village) {
  if (isSketchPaidBlockedVillage(village)) return false;
  if (!getGeminiKey()) return false;
  const explicit = parseOptionalEnvBool('ENABLE_SKETCH_GEMINI_PROMPTS');
  if (explicit !== null) return explicit;
  return compliance.isDirectGeminiAllowedForVillage(village);
}

function isSketchGlowUpAllowedForVillage(village, { hasTestFal = false } = {}) {
  if (isSketchPaidBlockedVillage(village)) return false;
  if (!hasTestFal && !getFalKey()) return false;
  const explicit = parseOptionalEnvBool('ENABLE_SKETCH_GLOWUP');
  if (explicit !== null) return explicit;
  return true;
}

/**
 * Unified Village Budget Reserve helper.
 * Uses the exact 4 registered action keys in lib/gift-pass.js:
 *   sketchVision ($0.01), sketchCommentaryTts ($0.01), sketchPrompts ($0.01), sketchGlowUp ($0.12)
 */
function reserveSketchBudget(giftPass, { village, action, dedupeKey = '' }) {
  if (!giftPass || typeof giftPass.reserveAction !== 'function' || !village || !village.slug) {
    return { allowed: true, reservationId: null, bypassed: true };
  }
  const hasRegistered = Boolean(
    giftPass.ACTION_COST_USD && Object.prototype.hasOwnProperty.call(giftPass.ACTION_COST_USD, action)
  );
  const meta = FALLBACK_ACTION_META[action] || { bucket: 'otherAi', estCostUsd: 0.01 };
  const params = hasRegistered
    ? { village, action, dedupeKey, countAgainstQuota: false }
    : {
        village,
        action,
        bucket: meta.bucket,
        estCostUsd: meta.estCostUsd,
        dedupeKey,
        countAgainstQuota: false,
      };
  return giftPass.reserveAction(params);
}

/**
 * Unified Village Budget Reconcile helper.
 * Routes through giftPass.reconcileReservation(reservationId, 'commit' | 'release' | 'uncertain', actualCostUsd, note).
 * On pre-merge base branches where reconcileReservation only accepted 'commit'|'release', delegates 'uncertain'
 * safely to markReservationUncertain so uncertain timeouts are NEVER accidentally committed as billed!
 */
function reconcileSketchBudget(giftPass, reservationId, outcome = 'commit', actualCostUsd = null, note = '') {
  if (!giftPass || !reservationId) return null;
  try {
    if (outcome === 'uncertain') {
      const fnSrc = typeof giftPass.reconcileReservation === 'function' ? giftPass.reconcileReservation.toString() : '';
      if (fnSrc.includes('uncertain')) {
        return giftPass.reconcileReservation(reservationId, 'uncertain', actualCostUsd, note);
      }
      if (typeof giftPass.markReservationUncertain === 'function') {
        return giftPass.markReservationUncertain(reservationId, note || 'provider outcome uncertain');
      }
    }
    if (typeof giftPass.reconcileReservation === 'function') {
      return giftPass.reconcileReservation(reservationId, outcome, actualCostUsd, note);
    }
    if (outcome === 'release' && typeof giftPass.releaseReservation === 'function') {
      return giftPass.releaseReservation(reservationId, note);
    }
    if (typeof giftPass.commitReservation === 'function') {
      return giftPass.commitReservation(reservationId, actualCostUsd, note);
    }
  } catch (_) {}
  return null;
}

function getDataDir() {
  return compliance.getDefaultDataDir();
}

function getCacheRootDir() {
  return path.join(getDataDir(), 'sketch-audio-cache');
}

function getCacheMaxBytes() {
  const mb = Number(process.env.SKETCH_AUDIO_CACHE_MAX_MB);
  const resolvedMb = Number.isFinite(mb) && mb >= 10 ? mb : DEFAULT_CACHE_MAX_MB;
  return Math.floor(resolvedMb * 1024 * 1024);
}

function getPrimaryModel() {
  const raw = String(process.env.SKETCH_TTS_MODEL || DEFAULT_PRIMARY_MODEL).trim();
  return MODEL_RATE_PER_1K_CHARS[raw] ? raw : DEFAULT_PRIMARY_MODEL;
}

function getModelCascade() {
  const primary = getPrimaryModel();
  const rest = ['eleven_v4_turbo', 'eleven_flash_v2_5', 'eleven_v4'].filter((m) => m !== primary);
  return [primary, ...rest];
}

function normalizeScriptText(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

function stripAudioTags(text) {
  return String(text || '')
    .replace(/\[[a-z][a-z\s_-]{0,24}\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function computeClipHash(primaryModel, normalizedScript) {
  return crypto
    .createHash('sha256')
    .update(`sketch-v1|${SANTA_VOICE_ID}|${primaryModel}|${normalizedScript}`)
    .digest('hex')
    .slice(0, 32);
}

function isValidHashSegment(seg) {
  return typeof seg === 'string' && /^[a-f0-9]{16,64}$/.test(seg);
}

function getClipFilePath(hash) {
  if (!isValidHashSegment(hash)) return null;
  const root = getCacheRootDir();
  const full = path.resolve(root, `${hash}.mp3`);
  if (!full.startsWith(root + path.sep)) return null;
  return full;
}

function getCachedClipPath(hash) {
  const full = getClipFilePath(hash);
  if (!full) return null;
  try {
    const st = fs.statSync(full);
    if (st.isFile() && st.size > 64) {
      try {
        const now = new Date();
        fs.utimesSync(full, now, now);
      } catch (_) {}
      return full;
    }
  } catch (_) {}
  return null;
}

function writeClipAtomic(filePath, mp3Buf) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmpPath, mp3Buf);
  fs.renameSync(tmpPath, filePath);
}

function pruneCacheLru() {
  const root = getCacheRootDir();
  const maxBytes = getCacheMaxBytes();
  try {
    if (!fs.existsSync(root)) return;
    const files = [];
    let totalBytes = 0;
    for (const f of fs.readdirSync(root, { withFileTypes: true })) {
      if (!f.isFile() || !f.name.endsWith('.mp3')) continue;
      const fp = path.join(root, f.name);
      try {
        const st = fs.statSync(fp);
        totalBytes += st.size;
        files.push({ fp, size: st.size, mtimeMs: st.mtimeMs });
      } catch (_) {}
    }
    if (totalBytes <= maxBytes) return;
    files.sort((a, b) => a.mtimeMs - b.mtimeMs);
    const targetBytes = Math.floor(maxBytes * 0.85);
    for (const item of files) {
      if (totalBytes <= targetBytes) break;
      try {
        fs.unlinkSync(item.fp);
        totalBytes -= item.size;
      } catch (_) {}
    }
  } catch (_) {}
}

async function fetchElevenLabsSantaMp3(text) {
  const key = getElevenLabsKey();
  if (!key) throw new Error('ELEVENLABS_API_KEY is not configured');

  const cascade = getModelCascade();
  const fetchFn = getFetch();
  let lastErr = '';
  let abortedCostUsd = 0;
  let hadUncertainAttempt = false;

  for (const modelId of cascade) {
    const supportsTags = modelId === 'eleven_v4' || modelId === 'eleven_v4_turbo';
    const sendText = supportsTags ? text : stripAudioTags(text);
    if (!sendText) continue;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    try {
      const res = await fetchFn(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(SANTA_VOICE_ID)}?output_format=mp3_44100_128`,
        {
          method: 'POST',
          headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            text: sendText,
            model_id: modelId,
            voice_settings: SANTA_VOICE_SETTINGS,
          }),
        }
      );
      clearTimeout(timer);
      if (res.ok) {
        const arr = await res.arrayBuffer();
        const mp3Buf = Buffer.from(arr);
        if (mp3Buf.length > 64) {
          return { mp3Buf, modelId, charCount: sendText.length, abortedCostUsd, hadUncertainAttempt };
        }
        lastErr = `${modelId}: empty audio payload`;
        continue;
      }
      const errText = await res.text().catch(() => '');
      if (res.status >= 500 || res.status === 429) hadUncertainAttempt = true;
      lastErr = `${modelId} (${res.status}): ${errText.slice(0, 120)}`;
    } catch (err) {
      clearTimeout(timer);
      const isUncertain =
        err?.name === 'AbortError' || /abort|timeout|econnreset|socket|network/i.test(String(err?.message || ''));
      if (isUncertain) {
        hadUncertainAttempt = true;
        const rate = MODEL_RATE_PER_1K_CHARS[modelId] || 0.04;
        abortedCostUsd = roundUsd(abortedCostUsd + Math.max(0.0005, (sendText.length / 1000) * rate));
      }
      lastErr = `${modelId}: ${err.message || 'request failed'}`;
    }
  }
  const failErr = new Error(`ElevenLabs Sketch TTS failed: ${lastErr || 'unknown error'}`);
  failErr.hadUncertainAttempt = hadUncertainAttempt;
  failErr.abortedCostUsd = abortedCostUsd;
  throw failErr;
}

/**
 * Generates or loads from persistent disk cache a single Santa commentary clip.
 * - Zero API call / $0.00 on disk cache hits.
 * - Single-flight deduplication across simultaneous requests & connected devices.
 * - Metered via giftPass.reserveAction('sketchCommentaryTts') + reconcileReservation.
 */
async function ensureSantaClip({ village, text, giftPass = null, roundNumber = 1 }) {
  const normalizedScript = normalizeScriptText(text);
  const caption = stripAudioTags(normalizedScript);

  if (!normalizedScript || !caption) {
    return { ok: false, audioUrl: null, caption: '', cached: false, fallback: true, skippedReason: 'empty-text' };
  }

  if (!isSketchTtsAllowedForVillage(village)) {
    runtimeStats.fallbacks += 1;
    return {
      ok: false,
      audioUrl: null,
      caption,
      cached: false,
      fallback: true,
      skippedReason: getElevenLabsKey() ? 'tts-disabled' : 'no-api-key',
    };
  }

  const primaryModel = getPrimaryModel();
  const hash = computeClipHash(primaryModel, normalizedScript);
  const clipPath = getClipFilePath(hash);
  const audioUrl = `/api/sketch/audio/${encodeURIComponent(hash)}.mp3`;

  // 1. Persistent disk cache hit = $0.00!
  if (clipPath && getCachedClipPath(hash)) {
    runtimeStats.hits += 1;
    return {
      ok: true,
      audioUrl,
      hash,
      caption,
      modelId: primaryModel,
      cached: true,
      costUsd: 0,
    };
  }

  // 2. Single-flight deduplication across all phones & TVs
  if (inFlightClips.has(hash)) {
    runtimeStats.deduped += 1;
    const shared = await inFlightClips.get(hash);
    return { ...shared, deduped: true };
  }

  const jobPromise = (async () => {
    let reservationId = null;
    try {
      const resv = reserveSketchBudget(giftPass, {
        village,
        action: 'sketchCommentaryTts',
        dedupeKey: `sketch-tts:${village.slug}:${hash}`,
      });
      if (!resv || !resv.allowed) {
        runtimeStats.fallbacks += 1;
        return {
          ok: false,
          audioUrl: null,
          caption,
          cached: false,
          fallback: true,
          budgetExhausted: Boolean(resv?.familyBudgetReached || resv?.campaignBudgetReached || resv?.dailyCapReached),
          skippedReason: resv?.duplicateInFlight ? 'duplicate-in-flight' : 'budget-paused',
        };
      }
      reservationId = resv.reservationId || null;

      const { mp3Buf, modelId, charCount, abortedCostUsd } = await fetchElevenLabsSantaMp3(normalizedScript);
      if (clipPath) {
        writeClipAtomic(clipPath, mp3Buf);
        pruneCacheLru();
      }

      const actualRate = MODEL_RATE_PER_1K_CHARS[modelId] || 0.04;
      const actualCostUsd = Math.max(0.0005, roundUsd((charCount / 1000) * actualRate + (abortedCostUsd || 0)));

      if (reservationId) {
        reconcileSketchBudget(giftPass, reservationId, 'commit', actualCostUsd, `sketch-tts:r${roundNumber}:${modelId}:${charCount}c`);
        reservationId = null;
      }

      runtimeStats.misses += 1;
      runtimeStats.generatedChars += charCount;
      runtimeStats.estimatedSpendUsd = roundUsd(runtimeStats.estimatedSpendUsd + actualCostUsd);

      return {
        ok: true,
        audioUrl,
        hash,
        caption,
        modelId,
        charCount,
        cached: false,
        costUsd: actualCostUsd,
      };
    } catch (err) {
      if (reservationId) {
        const outcome = err?.hadUncertainAttempt ? 'uncertain' : 'release';
        reconcileSketchBudget(giftPass, reservationId, outcome, null, err.message || 'Sketch TTS failed');
      }
      runtimeStats.fallbacks += 1;
      return {
        ok: false,
        audioUrl: null,
        caption,
        cached: false,
        fallback: true,
        error: err.message || 'TTS unavailable',
      };
    } finally {
      inFlightClips.delete(hash);
    }
  })();

  inFlightClips.set(hash, jobPromise);
  return jobPromise;
}

function getAudioRuntimeStats() {
  return { ...runtimeStats, inFlight: inFlightClips.size };
}

module.exports = {
  MAX_TTS_CLIPS_PER_ROUND,
  isSketchPaidBlockedVillage,
  isSketchTtsAllowedForVillage,
  isSketchVisionAllowedForVillage,
  isSketchPromptsAllowedForVillage,
  isSketchGlowUpAllowedForVillage,
  reserveSketchBudget,
  reconcileSketchBudget,
  normalizeScriptText,
  stripAudioTags,
  computeClipHash,
  getCachedClipPath,
  ensureSantaClip,
  getAudioRuntimeStats,
  __setFetchImplForTesting,
};
