// Compliance, Demo-Mode Guardrails, Retention & Camera Policy Engine
// Centralizes demo-mode zero-AI enforcement, configurable provider toggles,
// campaign expiry, source-photo purge, and opt-in camera controls.

const path = require('path');

const DEFAULT_SOCIAL_EXPIRES_AT = '2027-01-31T23:59:59-05:00';
const DEFAULT_SOCIAL_EXPIRES_LABEL = 'January 31, 2027 at 11:59 pm ET';
const DEFAULT_SOURCE_PHOTO_TTL_HOURS = 24;
const DEFAULT_SOCIAL_SANTA_MAX_SECONDS = 120;
const PUBLIC_REPO_URL = 'https://github.com/alchemyagentic/holiday-world';
const ALCHEMY_SITE_URL = 'https://alchemyagentic.ai';

function envBool(name, defaultValue = false) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).trim().toLowerCase());
}

function isDemoMode() {
  return envBool('DEMO_MODE', false);
}

/**
 * Resolve storage directory with strict separation between Demo Mode and real villages:
 * - Explicit DATA_DIR always wins (e.g., Railway volume, tests, or custom operator path).
 * - In DEMO_MODE=true, defaults to DEMO_DATA_DIR or `<repo>/data-demo` so demo state never shares `./data`.
 * - In normal mode, defaults to DEFAULT_DATA_DIR or `<repo>/data`.
 */
function getDefaultDataDir() {
  const explicit = String(process.env.DATA_DIR || '').trim();
  if (explicit) return path.resolve(explicit);
  if (isDemoMode()) {
    const demoDir = String(process.env.DEMO_DATA_DIR || '').trim();
    return path.resolve(demoDir || path.join(__dirname, '..', 'data-demo'));
  }
  const prodDir = String(process.env.DEFAULT_DATA_DIR || '').trim();
  return path.resolve(prodDir || path.join(__dirname, '..', 'data'));
}

function getDefaultVillageSlug() {
  return String(process.env.DEFAULT_VILLAGE_SLUG || 'holiday-village')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '') || 'holiday-village';
}

function getSocialExpiresAt() {
  const raw = String(process.env.SOCIAL_EXPIRES_AT || DEFAULT_SOCIAL_EXPIRES_AT).trim();
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_SOCIAL_EXPIRES_AT;
  return raw;
}

function getSourcePhotoTtlHours() {
  const n = Number(process.env.SOURCE_PHOTO_TTL_HOURS);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_SOURCE_PHOTO_TTL_HOURS;
  return n;
}

function getSocialSantaMaxSeconds() {
  const n = Number(process.env.SOCIAL_SANTA_MAX_SECONDS);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_SOCIAL_SANTA_MAX_SECONDS;
  return Math.floor(n);
}

function isRetentionCleanupEnabled() {
  return envBool('ENABLE_RETENTION_CLEANUP', false);
}

function getTakedownContact() {
  return {
    url: (process.env.TAKEDOWN_CONTACT_URL || process.env.HOST_URL || PUBLIC_REPO_URL).trim(),
    email: (process.env.TAKEDOWN_CONTACT_EMAIL || '').trim(),
  };
}

function isFlagshipVillage(slug) {
  const clean = String(slug || '').trim().toLowerCase();
  return clean === getDefaultVillageSlug() || clean === 'holiday-village';
}

function isProtectedVillage(village) {
  if (!village) return false;
  if (village.protected === true) return true;
  if (isFlagshipVillage(village.slug)) return true;
  if (village.giftMeta?.tier === 'vip') return true;
  return false;
}

function isSocialVillage(village) {
  return String(village?.giftMeta?.tier || '').toLowerCase() === 'social';
}

function isVillageExpired(village, nowMs = Date.now()) {
  if (!village || isProtectedVillage(village)) return false;
  if (!village.expiresAt) return false;
  const ts = Date.parse(village.expiresAt);
  if (!Number.isFinite(ts)) return false;
  return nowMs >= ts;
}

/**
 * Direct Google Gemini API access:
 * - Strictly disabled in DEMO_MODE=true or when GEMINI_API_KEY is unset.
 * - For self-hosted instances where the host explicitly supplies GEMINI_API_KEY, enabled by default
 *   unless ENABLE_DIRECT_GEMINI_API=false (for child-directed or strict local-only deployments).
 */
function isDirectGeminiAllowedForVillage(village) {
  if (isDemoMode()) return false;
  const hasKey = Boolean((process.env.GEMINI_API_KEY || '').trim());
  if (!hasKey) return false;
  if (isSocialVillage(village)) {
    return envBool('ENABLE_DIRECT_GEMINI_API', true) && envBool('ENABLE_DIRECT_GEMINI_API_SOCIAL', false);
  }
  return envBool('ENABLE_DIRECT_GEMINI_API', true);
}

/**
 * ElevenLabs Live Conversational Santa & TTS:
 * - Strictly disabled in DEMO_MODE=true or when ELEVENLABS_API_KEY is unset.
 * - When the self-hoster supplies ELEVENLABS_API_KEY, enabled by default unless set to false.
 * - Pre-rendered local holiday MP3 soundtracks & SFX remain 100% local and zero-cost.
 */
function isLiveSantaAllowedForVillage(village) {
  if (isDemoMode()) return false;
  const hasKey = Boolean((process.env.ELEVENLABS_API_KEY || '').trim());
  if (!hasKey) return false;
  if (isSocialVillage(village)) {
    return envBool('ENABLE_ELEVENLABS_LIVE_SANTA', true) && envBool('ENABLE_ELEVENLABS_LIVE_SANTA_SOCIAL', false);
  }
  return envBool('ENABLE_ELEVENLABS_LIVE_SANTA', true);
}

function isElevenLabsTtsAllowedForVillage(village) {
  if (isDemoMode()) return false;
  const hasKey = Boolean((process.env.ELEVENLABS_API_KEY || '').trim());
  if (!hasKey) return false;
  if (isSocialVillage(village)) {
    return envBool('ENABLE_ELEVENLABS_TTS', true) && envBool('ENABLE_ELEVENLABS_TTS_SOCIAL', false);
  }
  return envBool('ENABLE_ELEVENLABS_TTS', true);
}

/**
 * Webcam Vision for Santa:
 * - ALWAYS off by default; requires explicit opt-in via ENABLE_PRIVATE_SANTA_CAMERA=true.
 */
function isPrivateCameraRuntimeEnabled() {
  if (isDemoMode()) return false;
  return envBool('ENABLE_PRIVATE_SANTA_CAMERA', false);
}

function getVillageFeaturePolicy(village, nowMs = Date.now()) {
  const demoMode = isDemoMode();
  const tier = isProtectedVillage(village) && village?.giftMeta?.tier === 'vip'
    ? 'vip'
    : String(village?.giftMeta?.tier || 'deluxe').toLowerCase();
  const isSocial = tier === 'social';
  const isProtected = isProtectedVillage(village);
  const expired = isVillageExpired(village, nowMs);

  const allowDirectGemini = !demoMode && !expired && isDirectGeminiAllowedForVillage(village);
  const allowLiveSanta = !demoMode && !expired && isLiveSantaAllowedForVillage(village);
  const allowElevenLabsTts = !demoMode && !expired && isElevenLabsTtsAllowedForVillage(village);

  const cameraEligible = Boolean(!demoMode && !isSocial && village?.santaCamera?.eligible === true);
  const cameraRuntimeAllowed = isPrivateCameraRuntimeEnabled() && allowDirectGemini;
  const cameraEnabled = Boolean(
    !demoMode &&
      !expired &&
      cameraEligible &&
      cameraRuntimeAllowed &&
      village?.santaCamera?.enabled === true
  );

  return {
    demoMode,
    tier,
    isSocial,
    isProtected,
    isFlagship: isFlagshipVillage(village?.slug),
    expired,
    expiresAt: village?.expiresAt || null,
    expiresLabel: isSocial ? DEFAULT_SOCIAL_EXPIRES_LABEL : null,
    sourcePhotoTtlHours: getSourcePhotoTtlHours(),
    retentionCleanupEnabled: isRetentionCleanupEnabled(),
    allowDirectGemini,
    allowLiveSanta,
    allowElevenLabsTts,
    allowFeudAiJudge: allowDirectGemini,
    allowFeudAiTopics: allowDirectGemini,
    allowSantaVoiceAskStt: allowDirectGemini,
    allowAskSantaAi: allowDirectGemini,
    allowWebcamVision: cameraEnabled,
    cameraEligible,
    cameraEnabled,
    cameraRuntimeAllowed,
    cameraAvailableOnSocial: false,
    santaMaxSeconds: isSocial ? getSocialSantaMaxSeconds() : null,
    takedown: getTakedownContact(),
    publicRepoUrl: PUBLIC_REPO_URL,
    alchemySiteUrl: ALCHEMY_SITE_URL,
    fallbacks: {
      askSanta: 'Local scripted Santa Tour Guide (zero external AI calls)',
      feud: 'Built-in holiday survey boards + deterministic fuzzy/synonym matcher',
      audio: 'Pre-rendered local holiday music & SFX MP3 library + WebAudio synth',
      talkingVideo: 'Local microphone recording in browser -> fal.ai lip-sync (requires FAL_KEY)',
    },
    complianceNotes: {
      directGemini: demoMode
        ? 'Disabled in zero-key Demo Mode; local fallbacks active.'
        : allowDirectGemini
          ? 'Enabled via GEMINI_API_KEY.'
          : 'Inactive (add GEMINI_API_KEY to enable; local fallbacks active).',
      elevenLabsLive: demoMode
        ? 'Disabled in zero-key Demo Mode; local Santa Guide & static audio active.'
        : allowLiveSanta
          ? 'Enabled via ELEVENLABS_API_KEY with privacy flags (record_voice=false, retention_days=0).'
          : 'Inactive (add ELEVENLABS_API_KEY to enable; local Santa Guide & static audio active).',
      camera: cameraEnabled
        ? 'Enabled by host (one-still explicit confirmation required per capture).'
        : 'Off by default (set ENABLE_PRIVATE_SANTA_CAMERA=true to opt in).',
    },
  };
}

module.exports = {
  DEFAULT_SOCIAL_EXPIRES_AT,
  DEFAULT_SOCIAL_EXPIRES_LABEL,
  DEFAULT_SOURCE_PHOTO_TTL_HOURS,
  DEFAULT_SOCIAL_SANTA_MAX_SECONDS,
  PUBLIC_REPO_URL,
  ALCHEMY_SITE_URL,
  envBool,
  isDemoMode,
  getDefaultDataDir,
  getDefaultVillageSlug,
  getSocialExpiresAt,
  getSourcePhotoTtlHours,
  getSocialSantaMaxSeconds,
  isRetentionCleanupEnabled,
  getTakedownContact,
  isProtectedVillage,
  isFlagshipVillage,
  isSocialVillage,
  isVillageExpired,
  isDirectGeminiAllowedForVillage,
  isLiveSantaAllowedForVillage,
  isElevenLabsTtsAllowedForVillage,
  isPrivateCameraRuntimeEnabled,
  getVillageFeaturePolicy,
};
