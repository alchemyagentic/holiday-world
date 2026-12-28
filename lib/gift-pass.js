// Holiday World Gift Pass & Spend Guardrail Engine — Multi-Code Campaigns, Per-Code Caps, Tiered Quotas,
// Atomic Reserve-Before-Dispatch Cost Control, Fail-Closed Ledger & Live Santa Cumulative Time Cap.
//
// Supported code formats in GIFT_CODE (or ALCHEMY_GIFT_CODE, comma-separated):
//   - Plain code:          CODE                -> deluxe tier, unlimited redemptions
//   - Capped code:         CODE:25             -> deluxe tier, capped at 25 villages
//   - Capped + tiered:     CODE:25:social      -> social tier, capped at 25 villages
//   - Test tier code:      TESTCODE:5:test     -> isolated test tier
//   - Paused code:         CODE:0:social       -> closed to new redemptions (existing villages keep working)

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const compliance = require('./compliance');
const familyGate = require('./family-gate');

function getDataDir() {
  return compliance.getDefaultDataDir();
}

function getLedgerFile() {
  return path.join(getDataDir(), 'gift-ledger.json');
}

const ALCHEMY_CONTACT_URL = (process.env.HOST_URL || process.env.ALCHEMY_CONTACT_URL || compliance.ALCHEMY_SITE_URL).trim();
const PUBLIC_REPO_URL = compliance.PUBLIC_REPO_URL;

const DEFAULT_DAILY_SPEND_CAP_USD = 15;

/**
 * Resolve global self-hosted DAILY_SPEND_CAP_USD explicitly and safely:
 * - Unset / blank -> default $15.00 USD/day.
 * - Explicit 0 -> $0.00 USD/day (hard-blocks all paid AI reservations cleanly).
 * - Non-numeric / negative / NaN / Infinity -> fail closed (valid=false, capUsd=0, HTTP 503).
 */
function getDailySpendCapConfig() {
  const raw = process.env.DAILY_SPEND_CAP_USD;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return {
      capUsd: DEFAULT_DAILY_SPEND_CAP_USD,
      valid: true,
      zeroCap: false,
      invalid: false,
      source: 'default',
      raw: '',
      error: null,
    };
  }
  const trimmed = String(raw).trim();
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) {
    return {
      capUsd: 0,
      valid: false,
      zeroCap: false,
      invalid: true,
      source: 'env-invalid',
      raw: trimmed,
      error: `Invalid DAILY_SPEND_CAP_USD="${trimmed}" (must be a non-negative number, e.g. 15 or 0). Paid AI actions are paused safely until fixed.`,
    };
  }
  const capUsd = roundUsd(n);
  return {
    capUsd,
    valid: true,
    zeroCap: capUsd === 0,
    invalid: false,
    source: 'env',
    raw: trimmed,
    error: null,
  };
}

function getDailySpendCapUsd() {
  return getDailySpendCapConfig().capUsd;
}

// Proposed Social campaign budget caps (USD, local config & testing only — zero live spending authorized)
function getSocialCampaignBudgetConfig() {
  const media = Math.max(0, Number(process.env.SOCIAL_BUDGET_MEDIA_USD ?? 150));
  const elevenlabs = Math.max(0, Number(process.env.SOCIAL_BUDGET_ELEVENLABS_USD ?? 15));
  const otherAi = Math.max(0, Number(process.env.SOCIAL_BUDGET_OTHER_AI_USD ?? 10));
  const hostingStorage = Math.max(0, Number(process.env.SOCIAL_BUDGET_HOSTING_USD ?? 10));
  const contingency = Math.max(0, Number(process.env.SOCIAL_BUDGET_CONTINGENCY_USD ?? 15));
  const totalUsd = Math.max(0, Number(process.env.SOCIAL_CAMPAIGN_BUDGET_USD ?? (media + elevenlabs + otherAi + hostingStorage + contingency)));
  // Automated enforceable API ceiling excludes hosting (platform billing alert only) and contingency (held for manual approval)
  const automatedApiCeilingUsd = Math.round(Math.min(media + elevenlabs + otherAi, Math.max(0, totalUsd - hostingStorage - contingency)) * 100) / 100;

  return {
    totalUsd,
    automatedApiCeilingUsd,
    buckets: {
      media: {
        capUsd: media,
        enforcement: 'enforceable',
        description: 'fal.ai character sculpting, remixes, 2K portraits, 1080P videos/Reels, 3D models & districts',
      },
      elevenlabs: {
        capUsd: elevenlabs,
        enforcement: 'enforceable',
        description: 'ElevenLabs ConvAI Santa (voice + burst buffer + separate LLM estimate) & live TTS',
      },
      otherAi: {
        capUsd: otherAi,
        enforcement: 'enforceable',
        description: 'Direct Gemini API routes (gated OFF by default for family/Social worlds)',
      },
      hostingStorage: {
        capUsd: hostingStorage,
        enforcement: 'estimate_allocation',
        description: 'Railway compute & persistent volume estimate (enforced via Railway billing alerts, not app-metered)',
      },
      contingency: {
        capUsd: contingency,
        enforcement: 'held_for_approval',
        description: 'Held for explicit host approval — never consumed automatically',
      },
    },
  };
}

// Deluxe Gift Pass allowances per gifted family village
const DELUXE_LIMITS = {
  characters: 10,   // 10 sculpted people & pets (2K + 4 live poses)
  remixes: 15,      // 15 art-style / outfit remixes
  videos: 6,        // 6 solo 1080P talking movies, living clips, or 9:16 Reels
  posters: 5,       // 5 2K Family / Group Portraits
  groupMovies: 2,   // 2 1080P Animated Group Movies
  models3d: 2,      // 2 360° Textured 3D Figurines (Tripo P2)
  districts: 2,     // 2 custom AI-painted holiday districts
};

// Social / LinkedIn Gift Pass allowances (25 planned host worlds)
const SOCIAL_LIMITS = {
  characters: 5,    // 5 people/pets combined
  remixes: 6,       // 6 style / outfit remixes
  videos: 2,        // 2 solo 1080P movies or 9:16 Reels
  posters: 2,       // 2 2K group portraits
  groupMovies: 1,   // 1 1080P animated group movie
  models3d: 1,      // 1 360° 3D figurine
  districts: 1,     // 1 custom holiday district
};

// Isolated QA / Test tier allowances (kept strictly separate from Social & Deluxe)
const TEST_LIMITS = {
  characters: 3,
  remixes: 3,
  videos: 1,
  posters: 1,
  groupMovies: 1,
  models3d: 1,
  districts: 1,
};

const TIER_LIMITS = {
  deluxe: DELUXE_LIMITS,
  social: SOCIAL_LIMITS,
  test: TEST_LIMITS,
};

const TIER_LABELS = {
  vip: 'Host Village Pass',
  deluxe: 'Deluxe Holiday Pass',
  social: 'Holiday Gift Pass',
  test: 'QA Test Pass',
};

// Conservative Dec 2026 unit cost estimates (USD) for pre-dispatch reservation & budget caps
const ACTION_COST_USD = {
  characters: 0.24,   // 2K hero + 2K 4-pose sprite sheet on Nano Banana 3 Edit
  remixes: 0.24,      // 2K remix + 2K sprite sheet refresh
  videos: 0.90,       // MiniMax H3 Max 1080P talking/living/reel
  posters: 0.12,      // 2K group portrait
  groupMovies: 0.85,  // MiniMax H3 Max 1080P group movie
  models3d: 1.20,     // Tripo3D P2 textured PBR GLB
  districts: 0.12,    // 2K custom panoramic district
  ttsAnnounce: 0.03,  // ElevenLabs short announcer clip
  santaAskAi: 0.01,   // Direct Gemini text guide call
  santaVoiceAsk: 0.02,// Direct Gemini STT + guide call
  santaVision: 0.02,  // Direct Gemini single-still vision
  feudAiTopic: 0.02,        // Direct Gemini custom Feud survey board
  feudAiJudge: 0.01,        // Direct Gemini guess judge
  feudTts: 0.01,            // ElevenLabs cached Feud host clip
  sketchVision: 0.01,       // Direct Gemini Vision live drawing guess (3-4 snapshots/round)
  sketchCommentaryTts: 0.01,// ElevenLabs cached Santa Pictionary quip
  sketchPrompts: 0.01,      // Direct Gemini custom holiday drawing word pack
  sketchGlowUp: 0.12,       // Explicit opt-in Santa's Magic Paintbrush 2K glow-up
};

// Bucket mapping per action
const ACTION_BUCKET = {
  characters: 'media',
  remixes: 'media',
  videos: 'media',
  posters: 'media',
  groupMovies: 'media',
  models3d: 'media',
  districts: 'media',
  ttsAnnounce: 'elevenlabs',
  feudTts: 'elevenlabs',
  santaLive: 'elevenlabs',
  sketchCommentaryTts: 'elevenlabs',
  santaAskAi: 'otherAi',
  santaVoiceAsk: 'otherAi',
  santaVision: 'otherAi',
  feudAiTopic: 'otherAi',
  feudAiJudge: 'otherAi',
  sketchVision: 'otherAi',
  sketchPrompts: 'otherAi',
  sketchGlowUp: 'media',
};

// ElevenLabs Agents cost assumptions per minute (verified Dec 2026 pricing):
// Base call rate $0.08/min, burst (default ON) $0.16/min, PLUS separate LLM credit usage (~$0.04/min conservative).
const ELEVENLABS_SANTA_RESERVE_PER_MIN_USD = 0.20;
const ELEVENLABS_SANTA_COMMIT_PER_MIN_USD = 0.14; // $0.08-$0.16 blended + separate LLM estimate
const SANTA_RECONNECT_OVERHEAD_SECS = 5;
const SANTA_LEASE_STALE_MS = 95 * 1000;

const ACTION_LABELS = {
  characters: 'sculpted people & pets',
  remixes: 'style & outfit remixes',
  videos: 'solo 1080P movies or Reels',
  posters: '2K group portraits',
  groupMovies: '1080P animated group movies',
  models3d: '360° 3D figurines',
  districts: 'custom holiday districts',
};

function roundUsd(n) {
  return Math.round((Number(n) || 0) * 10000) / 10000;
}

function getLimitsForTier(tier) {
  return TIER_LIMITS[String(tier || 'social').toLowerCase()] || SOCIAL_LIMITS;
}

function getTierLabel(tier) {
  return TIER_LABELS[String(tier || 'social').toLowerCase()] || TIER_LABELS.social;
}

function isGiftCodeRequired() {
  const raw = process.env.REQUIRE_GIFT_CODE;
  if (raw === undefined || raw === null || String(raw).trim() === '') return true;
  return !['0', 'false', 'no', 'off'].includes(String(raw).trim().toLowerCase());
}

function parseGiftCodeConfigs() {
  const raw = String(process.env.GIFT_CODE || process.env.ALCHEMY_GIFT_CODE || '').trim();
  if (!raw) return [];
  const entries = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const configs = [];
  const seen = new Set();

  entries.forEach((entry, idx) => {
    const parts = entry.split(':').map((p) => p.trim());
    const code = String(parts[0] || '').toUpperCase();
    if (!code || seen.has(code)) return;
    seen.add(code);

    let maxVillages = null;
    if (parts[1] !== undefined && parts[1] !== '' && parts[1] !== '*') {
      const parsedMax = Number(parts[1]);
      if (Number.isFinite(parsedMax) && parsedMax >= 0) {
        maxVillages = Math.floor(parsedMax);
      }
    }

    const rawTier = String(parts[2] || 'deluxe').toLowerCase();
    const tier = TIER_LIMITS[rawTier] ? rawTier : 'deluxe';

    configs.push({
      code,
      maxVillages,
      tier,
      tierLabel: getTierLabel(tier),
      isPrimary: idx === 0,
    });
  });

  return configs;
}

function hasConfiguredGiftCodes() {
  return parseGiftCodeConfigs().length > 0;
}

function getAcceptedGiftCodes() {
  return parseGiftCodeConfigs().map((c) => c.code);
}

function getGiftCodeConfig(rawCode) {
  const clean = String(rawCode || '').trim().toUpperCase();
  if (!clean) return null;
  return parseGiftCodeConfigs().find((c) => c.code === clean) || null;
}

function validateGiftCode(rawCode) {
  return Boolean(getGiftCodeConfig(rawCode));
}

function isAdminConfigured() {
  return Boolean(String(process.env.ADMIN_KEY || process.env.ALCHEMY_ADMIN_KEY || '').trim());
}

// Admin auth: requires explicit ADMIN_KEY (or legacy ALCHEMY_ADMIN_KEY).
// Fails closed when unset — NEVER falls back to hardcoded defaults or gift codes.
function validateAdminCode(rawCode) {
  const clean = String(rawCode || '').trim();
  const adminKey = String(process.env.ADMIN_KEY || process.env.ALCHEMY_ADMIN_KEY || '').trim();
  if (!clean || !adminKey) return false;
  const a = Buffer.from(clean, 'utf8');
  const b = Buffer.from(adminKey, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function emptyLedger() {
  return {
    dailySpendUsd: {},
    dailyVillagesCreated: {},
    codeRedemptions: {},
    codeSpendUsd: {},
    tierSpendUsd: {
      social: { media: 0, elevenlabs: 0, otherAi: 0, total: 0 },
      deluxe: { media: 0, elevenlabs: 0, otherAi: 0, total: 0 },
      test: { media: 0, elevenlabs: 0, otherAi: 0, total: 0 },
      vip: { media: 0, elevenlabs: 0, otherAi: 0, total: 0 },
    },
    familyWorldSpend: {},  // { [slug]: { totalUsd, dailyUsd: { [dayKey]: number } } } — strictly isolated from $200 Alchemy gift campaign!
    reservations: {},      // { [id]: { id, slug, tier, code, action, bucket, estCostUsd, actualCostUsd, status: 'pending'|'committed'|'uncertain'|'released', dedupeKey, createdAt, updatedAt, note } }
    santaUsageBySlug: {},  // { [slug]: { usedSeconds, sessionsStarted, activeLease: { sessionId, startedAt, lastHeartbeatAt, maxDurationSeconds, reservationId } | null } }
  };
}

function normalizeLedger(parsed) {
  const base = emptyLedger();
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Gift ledger payload is malformed');
  }
  const tierSpend = base.tierSpendUsd;
  for (const t of ['social', 'deluxe', 'test', 'vip']) {
    const src = parsed.tierSpendUsd?.[t] || {};
    tierSpend[t] = {
      media: roundUsd(src.media),
      elevenlabs: roundUsd(src.elevenlabs),
      otherAi: roundUsd(src.otherAi),
      total: roundUsd(src.total),
    };
  }
  return {
    dailySpendUsd: parsed.dailySpendUsd && typeof parsed.dailySpendUsd === 'object' ? parsed.dailySpendUsd : {},
    dailyVillagesCreated: parsed.dailyVillagesCreated && typeof parsed.dailyVillagesCreated === 'object' ? parsed.dailyVillagesCreated : {},
    codeRedemptions: parsed.codeRedemptions && typeof parsed.codeRedemptions === 'object' ? parsed.codeRedemptions : {},
    codeSpendUsd: parsed.codeSpendUsd && typeof parsed.codeSpendUsd === 'object' ? parsed.codeSpendUsd : {},
    tierSpendUsd: tierSpend,
    familyWorldSpend: parsed.familyWorldSpend && typeof parsed.familyWorldSpend === 'object' ? parsed.familyWorldSpend : {},
    reservations: parsed.reservations && typeof parsed.reservations === 'object' ? parsed.reservations : {},
    santaUsageBySlug: parsed.santaUsageBySlug && typeof parsed.santaUsageBySlug === 'object' ? parsed.santaUsageBySlug : {},
  };
}

class LedgerUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LedgerUnavailableError';
    this.failClosed = true;
  }
}

// Fail-closed strict reader: throws LedgerUnavailableError if file exists and is unreadable or corrupt JSON.
function readLedgerStrict() {
  const file = getLedgerFile();
  try {
    if (!fs.existsSync(file)) {
      return emptyLedger();
    }
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    return normalizeLedger(parsed);
  } catch (err) {
    throw new LedgerUnavailableError(`Budget ledger unavailable: ${err.message}`);
  }
}

function writeLedgerStrict(ledger) {
  const dir = getDataDir();
  const file = getLedgerFile();
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    throw new LedgerUnavailableError(`Budget ledger write failed: ${err.message}`);
  }
}

// Best-effort read for non-billable UI summaries (never used to authorize paid actions!)
function readLedger() {
  try {
    return readLedgerStrict();
  } catch (_) {
    return emptyLedger();
  }
}

function getTodaySpendUsd() {
  const ledger = readLedger();
  return roundUsd(ledger.dailySpendUsd?.[todayKey()] || 0);
}

function isVipVillage(village) {
  if (!village) return false;
  if (compliance.isFlagshipVillage(village.slug)) return true;
  return village.giftMeta?.tier === 'vip';
}

function getVillageTier(village) {
  if (isVipVillage(village)) return 'vip';
  const raw = String(village?.giftMeta?.tier || 'deluxe').toLowerCase();
  return TIER_LIMITS[raw] ? raw : 'deluxe';
}

function normalizeGiftUsage(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    characters: Number(r.characters) || 0,
    remixes: Number(r.remixes) || 0,
    videos: Number(r.videos) || 0,
    posters: Number(r.posters) || 0,
    groupMovies: Number(r.groupMovies) || 0,
    models3d: Number(r.models3d) || 0,
    districts: Number(r.districts) || 0,
    estimatedSpendUsd: roundUsd(r.estimatedSpendUsd || 0),
  };
}

// Compute active pending + uncertain reservations (conservative accounting!)
function summarizeActiveReservations(ledger) {
  const bySlugAction = {};
  const bySlugUsd = {};
  const bySlugTodayUsd = {};
  const bySlugCharUsd = {};
  const bySlugCharTodayUsd = {};
  const bySlugPendingUsd = {};
  const bySlugUncertainUsd = {};
  const bySlugTodayPendingUsd = {};
  const bySlugTodayUncertainUsd = {};
  const bySlugActiveList = {};
  const byTierBucketUsd = {
    social: { media: 0, elevenlabs: 0, otherAi: 0, total: 0 },
    deluxe: { media: 0, elevenlabs: 0, otherAi: 0, total: 0 },
    test: { media: 0, elevenlabs: 0, otherAi: 0, total: 0 },
    vip: { media: 0, elevenlabs: 0, otherAi: 0, total: 0 },
  };
  let todayReservedUsd = 0;
  let uncertainCount = 0;
  let pendingCount = 0;
  const today = todayKey();

  for (const r of Object.values(ledger.reservations || {})) {
    if (!r || (r.status !== 'pending' && r.status !== 'uncertain')) continue;
    if (r.status === 'pending') pendingCount++;
    if (r.status === 'uncertain') uncertainCount++;

    const slugKey = `${r.slug}::${r.action}`;
    bySlugAction[slugKey] = (bySlugAction[slugKey] || 0) + 1;

    const t = byTierBucketUsd[r.tier] ? r.tier : 'deluxe';
    const b = ['media', 'elevenlabs', 'otherAi'].includes(r.bucket) ? r.bucket : 'media';
    const cost = roundUsd(r.estCostUsd || 0);
    byTierBucketUsd[t][b] = roundUsd(byTierBucketUsd[t][b] + cost);
    byTierBucketUsd[t].total = roundUsd(byTierBucketUsd[t].total + cost);

    if (r.slug) {
      bySlugUsd[r.slug] = roundUsd((bySlugUsd[r.slug] || 0) + cost);
      if (r.status === 'pending') {
        bySlugPendingUsd[r.slug] = roundUsd((bySlugPendingUsd[r.slug] || 0) + cost);
      } else {
        bySlugUncertainUsd[r.slug] = roundUsd((bySlugUncertainUsd[r.slug] || 0) + cost);
      }
      if (r.action === 'characters') {
        bySlugCharUsd[r.slug] = roundUsd((bySlugCharUsd[r.slug] || 0) + cost);
      }
      if (r.dayKey === today) {
        bySlugTodayUsd[r.slug] = roundUsd((bySlugTodayUsd[r.slug] || 0) + cost);
        if (r.status === 'pending') {
          bySlugTodayPendingUsd[r.slug] = roundUsd((bySlugTodayPendingUsd[r.slug] || 0) + cost);
        } else {
          bySlugTodayUncertainUsd[r.slug] = roundUsd((bySlugTodayUncertainUsd[r.slug] || 0) + cost);
        }
        if (r.action === 'characters') {
          bySlugCharTodayUsd[r.slug] = roundUsd((bySlugCharTodayUsd[r.slug] || 0) + cost);
        }
      }
      if (!bySlugActiveList[r.slug]) bySlugActiveList[r.slug] = [];
      bySlugActiveList[r.slug].push({
        id: r.id,
        action: r.action,
        bucket: b,
        estCostUsd: cost,
        status: r.status,
        dayKey: r.dayKey || today,
        createdAt: r.createdAt || null,
        updatedAt: r.updatedAt || null,
        note: r.note || '',
      });
    }

    if (r.dayKey === today) {
      todayReservedUsd = roundUsd(todayReservedUsd + cost);
    }
  }

  return {
    bySlugAction,
    bySlugUsd,
    bySlugTodayUsd,
    bySlugCharUsd,
    bySlugCharTodayUsd,
    bySlugPendingUsd,
    bySlugUncertainUsd,
    bySlugTodayPendingUsd,
    bySlugTodayUncertainUsd,
    bySlugActiveList,
    byTierBucketUsd,
    todayReservedUsd,
    pendingCount,
    uncertainCount,
  };
}

function buildFriendlyFamilyLimitMessage(action, { reason = 'limit' } = {}) {
  if (reason === 'disabled') {
    if (action === 'models3d') {
      return '✨ 3D figurine sculpting is currently paused for this village — your character, outfits, snowballs, games, and Picture Book are all ready to enjoy!';
    }
    if (action === 'districts') {
      return '🗺️ All built-in Christmas Village districts and cozy rooms are ready to explore — generating new custom places is paused for now!';
    }
    return '🎄 This workshop extra is currently paused — exploring the village, snowballs, dancing, Holiday Feud, Sketch & Guess, and the Picture Book are all wide open!';
  }
  if (reason === 'reserve' || reason === 'daily-reserve') {
    return '🎄 This studio extra is taking a brief holiday breather so there is plenty of budget reserved for new guests to join! Exploring, snowballs, dancing, games, and Picture Book downloads stay wide open.';
  }
  if (reason === 'daily') {
    return '🎄 The AI workshop has reached its daily spending limit! Exploring the village, snowballs, dancing, games, and Picture Book downloads all stay open — check back tomorrow!';
  }
  if (reason === 'total') {
    return '🎄 The village AI budget ceiling has been reached! Every existing character, photo, video, game, snowball fight, room, and Picture Book download stays ready to enjoy — ask the village host to raise the limit if needed.';
  }
  if (action === 'characters') {
    return '🎄 What a turnout — this village has reached its character creation limit! Exploring, snowballs, games, and Picture Book keepsakes stay open — ask the village host to add more spots.';
  }
  if (action === 'posters') {
    return '📸 The portrait album has reached its limit for now! You can keep exploring, playing games, throwing snowballs, and downloading keepsakes in the Picture Book.';
  }
  if (action === 'groupMovies') {
    return '🎬 The animated movie reel has reached its limit for now! You can still replay and download every movie, explore the village, play games, and throw snowballs anytime.';
  }
  if (action === 'videos') {
    return '🎥 Talking greeting clips have reached their limit for now! You can still replay and download every video, sign the Guestbook, play games, and explore anytime.';
  }
  if (action === 'remixes') {
    return '🧥 The wardrobe workshop has reached its AI generation limit! You can still switch instantly between every look already in your closet, explore, play games, and throw snowballs.';
  }
  return '🎄 This AI studio action has reached its budget limit — exploring the village, snowballs, dancing, games, and Picture Book downloads stay wide open!';
}

function recordFamilyLedgerSpend(ledger, r, finalCost) {
  if (!r || !r.isFamilyWorld || !r.slug || finalCost <= 0) return;
  const key = r.dayKey || todayKey();
  if (!ledger.familyWorldSpend[r.slug]) {
    ledger.familyWorldSpend[r.slug] = {
      totalUsd: 0,
      characterTotalUsd: 0,
      dailyUsd: {},
      characterDailyUsd: {},
      byActionUsd: {},
    };
  }
  const fam = ledger.familyWorldSpend[r.slug];
  if (!fam.dailyUsd || typeof fam.dailyUsd !== 'object') fam.dailyUsd = {};
  if (!fam.characterDailyUsd || typeof fam.characterDailyUsd !== 'object') fam.characterDailyUsd = {};
  if (!fam.byActionUsd || typeof fam.byActionUsd !== 'object') fam.byActionUsd = {};

  fam.totalUsd = roundUsd((fam.totalUsd || 0) + finalCost);
  fam.dailyUsd[key] = roundUsd((fam.dailyUsd[key] || 0) + finalCost);
  if (r.action) {
    fam.byActionUsd[r.action] = roundUsd((fam.byActionUsd[r.action] || 0) + finalCost);
  }
  if (r.action === 'characters') {
    fam.characterTotalUsd = roundUsd((fam.characterTotalUsd || 0) + finalCost);
    fam.characterDailyUsd[key] = roundUsd((fam.characterDailyUsd[key] || 0) + finalCost);
  }
}

function getFamilyCharacterUsedCount(village, usage, active) {
  const existingCharsCount = Array.isArray(village?.characters) ? village.characters.length : 0;
  const createdCount = Number(usage?.characters) || 0;
  const inFlightCount = active.bySlugAction[`${village?.slug}::characters`] || 0;
  return {
    existingCharsCount,
    createdCount,
    inFlightCount,
    committedCount: Math.max(createdCount, existingCharsCount),
    totalUsedAndInFlight: Math.max(createdCount, existingCharsCount) + inFlightCount,
  };
}

function computeFamilyBudgetState(village, ledger, active) {
  const slug = village.slug;
  const cfg = familyGate.normalizeFamilyBudget(village.familyGate?.budget);
  const usage = normalizeGiftUsage(village.giftUsage);
  const rawRec = ledger.familyWorldSpend?.[slug] || {};
  const today = todayKey();

  const totalSpentUsd = roundUsd(rawRec.totalUsd || 0);
  const todaySpentUsd = roundUsd(rawRec.dailyUsd?.[today] || 0);
  const charSpentTotalUsd = roundUsd(rawRec.characterTotalUsd || 0);
  const charSpentTodayUsd = roundUsd(rawRec.characterDailyUsd?.[today] || 0);

  const totalReservedUsd = roundUsd(active.bySlugUsd?.[slug] || 0);
  const todayReservedUsd = roundUsd(active.bySlugTodayUsd?.[slug] || 0);
  const totalPendingUsd = roundUsd(active.bySlugPendingUsd?.[slug] || 0);
  const totalUncertainUsd = roundUsd(active.bySlugUncertainUsd?.[slug] || 0);
  const todayPendingUsd = roundUsd(active.bySlugTodayPendingUsd?.[slug] || 0);
  const todayUncertainUsd = roundUsd(active.bySlugTodayUncertainUsd?.[slug] || 0);
  const charReservedTotalUsd = roundUsd(active.bySlugCharUsd?.[slug] || 0);
  const charReservedTodayUsd = roundUsd(active.bySlugCharTodayUsd?.[slug] || 0);

  const totalCommittedUsd = roundUsd(totalSpentUsd + totalReservedUsd);
  const todayCommittedUsd = roundUsd(todaySpentUsd + todayReservedUsd);
  const charCommittedTotalUsd = roundUsd(charSpentTotalUsd + charReservedTotalUsd);
  const charCommittedTodayUsd = roundUsd(charSpentTodayUsd + charReservedTodayUsd);

  const charCounts = getFamilyCharacterUsedCount(village, usage, active);
  const charLimit = cfg.enforcePerActionLimits ? Math.max(0, Number(cfg.perActionLimits?.characters ?? 60)) : null;
  const remainingCharSlots = charLimit !== null ? Math.max(0, charLimit - charCounts.totalUsedAndInFlight) : null;

  const configuredReserveUsd = Math.max(0, Number(cfg.characterReserveUsd || 0));
  const effectiveConfiguredReserve = cfg.totalCapUsd > 0 ? Math.min(configuredReserveUsd, cfg.totalCapUsd) : configuredReserveUsd;
  const protectedCharReserveUsd =
    effectiveConfiguredReserve > 0 && (remainingCharSlots === null || remainingCharSlots > 0)
      ? roundUsd(Math.max(0, effectiveConfiguredReserve - charCommittedTotalUsd))
      : 0;

  const totalRemainingUsd = cfg.totalCapUsd > 0 ? roundUsd(Math.max(0, cfg.totalCapUsd - totalCommittedUsd)) : null;
  const todayRemainingUsd = cfg.dailyCapUsd > 0 ? roundUsd(Math.max(0, cfg.dailyCapUsd - todayCommittedUsd)) : null;

  const nonCharTotalCeilingUsd = cfg.totalCapUsd > 0 ? roundUsd(Math.max(0, cfg.totalCapUsd - protectedCharReserveUsd)) : null;
  const nonCharDailyCeilingUsd = cfg.dailyCapUsd > 0 ? roundUsd(Math.max(0, cfg.dailyCapUsd - protectedCharReserveUsd)) : null;

  const nonCharTotalRemainingUsd =
    nonCharTotalCeilingUsd !== null ? roundUsd(Math.max(0, nonCharTotalCeilingUsd - totalCommittedUsd)) : null;
  const nonCharTodayRemainingUsd =
    nonCharDailyCeilingUsd !== null ? roundUsd(Math.max(0, nonCharDailyCeilingUsd - todayCommittedUsd)) : null;

  return {
    cfg,
    usage,
    today,
    rawRec,
    totalSpentUsd,
    todaySpentUsd,
    charSpentTotalUsd,
    charSpentTodayUsd,
    totalReservedUsd,
    todayReservedUsd,
    totalPendingUsd,
    totalUncertainUsd,
    todayPendingUsd,
    todayUncertainUsd,
    charReservedTotalUsd,
    charReservedTodayUsd,
    totalCommittedUsd,
    todayCommittedUsd,
    charCommittedTotalUsd,
    charCommittedTodayUsd,
    charCounts,
    charLimit,
    remainingCharSlots,
    configuredReserveUsd: roundUsd(effectiveConfiguredReserve),
    protectedCharReserveUsd,
    totalRemainingUsd,
    todayRemainingUsd,
    nonCharTotalCeilingUsd,
    nonCharDailyCeilingUsd,
    nonCharTotalRemainingUsd,
    nonCharTodayRemainingUsd,
  };
}

function pruneStaleReleasedReservations(ledger, nowMs = Date.now()) {
  const cutoff = nowMs - 48 * 60 * 60 * 1000;
  for (const [id, r] of Object.entries(ledger.reservations || {})) {
    if (!r) {
      delete ledger.reservations[id];
      continue;
    }
    if ((r.status === 'committed' || r.status === 'released') && (r.updatedAt || r.createdAt || 0) < cutoff) {
      delete ledger.reservations[id];
    }
  }
}

/**
 * ATOMIC RESERVE-BEFORE-DISPATCH:
 * Checks ledger integrity (fail-closed!), village expiry, duplicate in-flight actions, per-village quota
 * (including pending + uncertain reservations), Social campaign bucket & automated ceiling caps,
 * Family World $100 total / $50 daily / $20 protected character reserve, and daily spend cap,
 * then synchronously writes a pending reservation BEFORE any external provider call can fire.
 */
function reserveAction({
  village,
  action,
  bucket = null,
  estCostUsd = null,
  dedupeKey = '',
  countAgainstQuota = true,
  nowMs = Date.now(),
}) {
  if (!village || !village.slug) {
    return { allowed: false, status: 400, error: 'Village context is required' };
  }
  const isFamilyWorld = Boolean(familyGate.isFamilyGateEnabled(village));
  if (compliance.isVillageExpired(village, nowMs)) {
    return {
      allowed: false,
      status: 410,
      expired: true,
      error: 'This complimentary Christmas World has reached its end date and is now closed for new creations.',
    };
  }

  let ledger;
  try {
    ledger = readLedgerStrict();
  } catch (err) {
    return {
      allowed: false,
      status: 503,
      failClosed: true,
      error: isFamilyWorld
        ? '🎄 Santa’s studio elves are taking a quick breather — try again in a moment! Exploring the village, games, and Picture Book stay open.'
        : 'Safety & budget limits could not be verified right now — paid actions are paused to protect budgets.',
    };
  }

  pruneStaleReleasedReservations(ledger, nowMs);

  const slug = village.slug;
  const tier = getVillageTier(village);
  const resolvedBucket = bucket || ACTION_BUCKET[action] || 'media';
  const resolvedCost = roundUsd(estCostUsd !== null && estCostUsd !== undefined ? estCostUsd : (ACTION_COST_USD[action] || 0));

  // 1. Prevent duplicate concurrent clicks / identical in-flight dispatch
  const cleanDedupe = String(dedupeKey || '').trim();
  if (cleanDedupe) {
    const existing = Object.values(ledger.reservations || {}).find(
      (r) => r && r.status === 'pending' && r.slug === slug && r.dedupeKey === cleanDedupe
    );
    if (existing) {
      return {
        allowed: false,
        status: 409,
        duplicateInFlight: true,
        reservationId: existing.id,
        error: 'That creation is already in progress — please wait a moment for it to finish!',
      };
    }
  }

  const active = summarizeActiveReservations(ledger);

  // 2. Global self-hosted daily spend circuit breaker (applies UNCONDITIONALLY to ALL villages, including VIP/default!)
  const dailyCapCfg = getDailySpendCapConfig();
  if (!dailyCapCfg.valid) {
    return {
      allowed: false,
      status: 503,
      failClosed: true,
      invalidSpendCap: true,
      dailyCapReached: true,
      action,
      error: dailyCapCfg.error,
    };
  }
  const today = todayKey();
  const todayCommittedAndReserved = roundUsd((ledger.dailySpendUsd?.[today] || 0) + active.todayReservedUsd);
  if (resolvedCost > 0 && (dailyCapCfg.capUsd <= 0 || roundUsd(todayCommittedAndReserved + resolvedCost) > dailyCapCfg.capUsd)) {
    return {
      allowed: false,
      status: 429,
      giftLimitReached: true,
      dailyCapReached: true,
      dailyCapUsd: dailyCapCfg.capUsd,
      todaySpendUsd: todayCommittedAndReserved,
      action,
      error:
        dailyCapCfg.capUsd <= 0
          ? '🎄 Paid AI generation is paused because DAILY_SPEND_CAP_USD is set to $0. All free village exploration, snowballs, games, and Picture Book downloads stay open!'
          : `🎄 Today’s daily AI spending cap ($${dailyCapCfg.capUsd.toFixed(2)}) has been reached! Existing characters, portraits, games, and Picture Book downloads remain open.`,
      contactUrl: ALCHEMY_CONTACT_URL,
      githubUrl: PUBLIC_REPO_URL,
      giftPass: getGiftPassSummary(village, ledger),
    };
  }

  // 3. Per-village quota & campaign caps (VIP/host villages bypass per-tier item counts, but NEVER the global daily spend cap above)
  if (tier !== 'vip') {
    const tierLimits = getLimitsForTier(tier);
    const limit = countAgainstQuota ? tierLimits[action] : undefined;
    if (limit !== undefined) {
      const usage = normalizeGiftUsage(village.giftUsage);
      const committed = usage[action] || 0;
      const inFlightOrUncertain = active.bySlugAction[`${slug}::${action}`] || 0;
      if (committed + inFlightOrUncertain >= limit) {
        const label = ACTION_LABELS[action] || action;
        const passName = getTierLabel(tier);
        return {
          allowed: false,
          status: 402,
          giftLimitReached: true,
          action,
          error: `✨ You’ve used all ${limit} ${label} in your ${passName}! Everything you’ve made stays ready to download in your Picture Book.`,
          contactUrl: ALCHEMY_CONTACT_URL,
          githubUrl: PUBLIC_REPO_URL,
          giftPass: getGiftPassSummary(village, ledger),
        };
      }
    }

    // 4. Enforce Social tier campaign bucket caps when social gift passes are used
    if (tier === 'social') {
      const budgetCfg = getSocialCampaignBudgetConfig();
      const bucketCfg = budgetCfg.buckets[resolvedBucket];
      if (!bucketCfg || bucketCfg.enforcement !== 'enforceable') {
        return {
          allowed: false,
          status: 503,
          failClosed: true,
          error: 'Budget bucket could not be verified — paid action paused.',
        };
      }
      const spentInBucket = roundUsd(ledger.tierSpendUsd.social?.[resolvedBucket] || 0);
      const reservedInBucket = roundUsd(active.byTierBucketUsd.social?.[resolvedBucket] || 0);
      if (roundUsd(spentInBucket + reservedInBucket + resolvedCost) > bucketCfg.capUsd) {
        return {
          allowed: false,
          status: 429,
          giftLimitReached: true,
          campaignBudgetReached: true,
          bucket: resolvedBucket,
          error: '🎄 This Holiday Gift campaign has reached its safety budget for this feature. Existing creations and downloads remain available!',
          contactUrl: ALCHEMY_CONTACT_URL,
          githubUrl: PUBLIC_REPO_URL,
        };
      }

      const spentSocialTotal = roundUsd(ledger.tierSpendUsd.social?.total || 0);
      const reservedSocialTotal = roundUsd(active.byTierBucketUsd.social?.total || 0);
      if (roundUsd(spentSocialTotal + reservedSocialTotal + resolvedCost) > budgetCfg.automatedApiCeilingUsd) {
        return {
          allowed: false,
          status: 429,
          giftLimitReached: true,
          campaignBudgetReached: true,
          error: '🎄 This Holiday Gift campaign has reached its automated safety ceiling. Existing creations and downloads remain available!',
          contactUrl: ALCHEMY_CONTACT_URL,
          githubUrl: PUBLIC_REPO_URL,
        };
      }
    }
  } else if (isFamilyWorld && village.familyGate?.budget?.enabled !== false) {
    // Separate, self-contained Family World overall budget — NEVER touches or consumes the $200 Alchemy Gift Campaign!
    const fam = computeFamilyBudgetState(village, ledger, active);
    const actionLimit = countAgainstQuota && fam.cfg.enforcePerActionLimits ? fam.cfg.perActionLimits?.[action] : undefined;
    if (actionLimit !== undefined) {
      if (actionLimit <= 0) {
        return {
          allowed: false,
          status: 403,
          familyBudgetReached: true,
          featureDisabled: true,
          action,
          error: buildFriendlyFamilyLimitMessage(action, { reason: 'disabled' }),
        };
      }
      const usedCount =
        action === 'characters'
          ? fam.charCounts.totalUsedAndInFlight
          : (fam.usage[action] || 0) + (active.bySlugAction[`${slug}::${action}`] || 0);
      if (usedCount >= actionLimit) {
        return {
          allowed: false,
          status: 429,
          familyBudgetReached: true,
          action,
          error: buildFriendlyFamilyLimitMessage(action, { reason: 'limit', limit: actionLimit }),
        };
      }
    }

    // Hard $100 cumulative total ceiling (applies to EVERY paid action including characters)
    if (fam.cfg.totalCapUsd > 0 && roundUsd(fam.totalCommittedUsd + resolvedCost) > fam.cfg.totalCapUsd) {
      return {
        allowed: false,
        status: 429,
        familyBudgetReached: true,
        action,
        error: buildFriendlyFamilyLimitMessage(action, { reason: 'total' }),
      };
    }

    // Hard $50 daily ceiling (applies to EVERY paid action including characters)
    if (fam.cfg.dailyCapUsd > 0 && roundUsd(fam.todayCommittedUsd + resolvedCost) > fam.cfg.dailyCapUsd) {
      return {
        allowed: false,
        status: 429,
        familyBudgetReached: true,
        dailyCapReached: true,
        action,
        error: buildFriendlyFamilyLimitMessage(action, { reason: 'daily' }),
      };
    }

    // Protect the $20 character creation reserve against BOTH the $100 total ceiling AND $50 daily limit!
    if (action !== 'characters' && fam.protectedCharReserveUsd > 0) {
      if (
        fam.nonCharTotalCeilingUsd !== null &&
        roundUsd(fam.totalCommittedUsd + resolvedCost) > fam.nonCharTotalCeilingUsd
      ) {
        return {
          allowed: false,
          status: 429,
          familyBudgetReached: true,
          characterReserveProtected: true,
          action,
          error: buildFriendlyFamilyLimitMessage(action, { reason: 'reserve' }),
        };
      }
      if (
        fam.nonCharDailyCeilingUsd !== null &&
        roundUsd(fam.todayCommittedUsd + resolvedCost) > fam.nonCharDailyCeilingUsd
      ) {
        return {
          allowed: false,
          status: 429,
          familyBudgetReached: true,
          dailyCapReached: true,
          characterReserveProtected: true,
          action,
          error: buildFriendlyFamilyLimitMessage(action, { reason: 'daily-reserve' }),
        };
      }
    }
  }

  // 5. Synchronously persist reservation BEFORE dispatch
  const reservationId = `res_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  ledger.reservations[reservationId] = {
    id: reservationId,
    slug,
    tier,
    isFamilyWorld,
    code: String(village.giftMeta?.giftCodeUsed || '').trim().toUpperCase(),
    action,
    bucket: resolvedBucket,
    estCostUsd: resolvedCost,
    actualCostUsd: null,
    status: 'pending',
    dedupeKey: cleanDedupe || null,
    dayKey: todayKey(),
    createdAt: nowMs,
    updatedAt: nowMs,
    note: '',
  };

  try {
    writeLedgerStrict(ledger);
  } catch (err) {
    return {
      allowed: false,
      status: 503,
      failClosed: true,
      error: isFamilyWorld
        ? '🎄 Santa’s studio elves are taking a quick breather — try again in a moment! Exploring the village, games, and Picture Book stay open.'
        : 'Budget ledger could not be updated — paid action aborted safely before dispatch.',
    };
  }

  return {
    allowed: true,
    vip: tier === 'vip',
    tier,
    reservationId,
    bucket: resolvedBucket,
    estCostUsd: resolvedCost,
  };
}

function commitReservation(reservationId, actualCostUsd = null, note = '') {
  if (!reservationId) return null;
  const ledger = readLedgerStrict();
  const r = ledger.reservations?.[reservationId];
  if (!r || (r.status !== 'pending' && r.status !== 'uncertain')) return null;

  const finalCost = roundUsd(actualCostUsd !== null && actualCostUsd !== undefined ? actualCostUsd : r.estCostUsd);
  r.status = 'committed';
  r.actualCostUsd = finalCost;
  r.updatedAt = Date.now();
  if (note) r.note = String(note).slice(0, 140);

  if (finalCost > 0) {
    const t = ledger.tierSpendUsd[r.tier] ? r.tier : 'deluxe';
    const b = ['media', 'elevenlabs', 'otherAi'].includes(r.bucket) ? r.bucket : 'media';
    ledger.tierSpendUsd[t][b] = roundUsd(ledger.tierSpendUsd[t][b] + finalCost);
    ledger.tierSpendUsd[t].total = roundUsd(ledger.tierSpendUsd[t].total + finalCost);

    const key = r.dayKey || todayKey();
    recordFamilyLedgerSpend(ledger, r, finalCost);
    ledger.dailySpendUsd[key] = roundUsd((ledger.dailySpendUsd[key] || 0) + finalCost);
    if (t !== 'vip' && r.code) {
      ledger.codeSpendUsd[r.code] = roundUsd((ledger.codeSpendUsd[r.code] || 0) + finalCost);
    }
  }

  writeLedgerStrict(ledger);
  return r;
}

function getFamilyWorldBudgetSummary(village, ledgerOverride = null) {
  if (!village || !village.slug) return null;
  const ledger = ledgerOverride || readLedger();
  const active = summarizeActiveReservations(ledger);
  const fam = computeFamilyBudgetState(village, ledger, active);

  const inFlightByAction = {};
  const remainingByAction = {};
  for (const [act, lim] of Object.entries(fam.cfg.perActionLimits || {})) {
    const inFlight = active.bySlugAction[`${village.slug}::${act}`] || 0;
    inFlightByAction[act] = inFlight;
    const used = act === 'characters' ? fam.charCounts.totalUsedAndInFlight : (fam.usage[act] || 0) + inFlight;
    remainingByAction[act] = fam.cfg.enforcePerActionLimits ? Math.max(0, Number(lim || 0) - used) : null;
  }

  return {
    enabled: fam.cfg.enabled,
    enforcePerActionLimits: Boolean(fam.cfg.enforcePerActionLimits),
    dailyCapUsd: fam.cfg.dailyCapUsd,
    totalCapUsd: fam.cfg.totalCapUsd,
    characterReserveUsd: fam.configuredReserveUsd,
    protectedCharReserveUsd: fam.protectedCharReserveUsd,
    todaySpentUsd: fam.todaySpentUsd,
    todayReservedUsd: fam.todayReservedUsd,
    todayPendingUsd: fam.todayPendingUsd,
    todayUncertainUsd: fam.todayUncertainUsd,
    todayRemainingUsd: fam.todayRemainingUsd,
    totalSpentUsd: fam.totalSpentUsd,
    totalReservedUsd: fam.totalReservedUsd,
    totalPendingUsd: fam.totalPendingUsd,
    totalUncertainUsd: fam.totalUncertainUsd,
    totalRemainingUsd: fam.totalRemainingUsd ?? 0,
    characterTotalSpentUsd: fam.charSpentTotalUsd,
    characterTotalReservedUsd: fam.charReservedTotalUsd,
    characterTodaySpentUsd: fam.charSpentTodayUsd,
    nonCharTotalRemainingUsd: fam.nonCharTotalRemainingUsd ?? 0,
    nonCharTodayRemainingUsd: fam.nonCharTodayRemainingUsd,
    characterCapacity: {
      existingCharacters: fam.charCounts.existingCharsCount,
      createdCount: fam.charCounts.createdCount,
      inFlightCount: fam.charCounts.inFlightCount,
      usedTotal: fam.charCounts.totalUsedAndInFlight,
      limit: fam.charLimit,
      remainingSlots: fam.remainingCharSlots,
      estCostPerCharacterUsd: ACTION_COST_USD.characters,
    },
    perActionLimits: fam.cfg.perActionLimits,
    usage: fam.usage,
    inFlightByAction,
    remainingByAction,
    byActionSpentUsd: fam.rawRec.byActionUsd || {},
    activeReservations: active.bySlugActiveList[village.slug] || [],
    santaLiveState: getSantaLiveState(village, ledger),
  };
}

// Guest-safe capability flags for password-protected Family Worlds (strictly ZERO dollar figures or billing terms!)
function getFamilyGuestCapabilities(village, ledgerOverride = null) {
  if (!village || !village.slug || !familyGate.isFamilyGateEnabled(village)) return null;
  const ledger = ledgerOverride || readLedger();
  const active = summarizeActiveReservations(ledger);
  const fam = computeFamilyBudgetState(village, ledger, active);
  const out = {};
  const enforceLimits = Boolean(fam.cfg.enforcePerActionLimits);
  for (const [act, lim] of Object.entries(fam.cfg.perActionLimits || {})) {
    const limitNum = Math.max(0, Number(lim || 0));
    const disabled = enforceLimits ? limitNum <= 0 : false;
    const inFlight = active.bySlugAction[`${village.slug}::${act}`] || 0;
    const used = act === 'characters' ? fam.charCounts.totalUsedAndInFlight : (fam.usage[act] || 0) + inFlight;
    const remainingSlots = enforceLimits ? Math.max(0, limitNum - used) : null;
    const estCost = ACTION_COST_USD[act] || 0;
    const withinTotal = fam.cfg.totalCapUsd <= 0 || roundUsd(fam.totalCommittedUsd + estCost) <= fam.cfg.totalCapUsd;
    const withinDaily = fam.cfg.dailyCapUsd <= 0 || roundUsd(fam.todayCommittedUsd + estCost) <= fam.cfg.dailyCapUsd;
    let withinReserve = true;
    if (act !== 'characters' && fam.protectedCharReserveUsd > 0) {
      if (fam.nonCharTotalCeilingUsd !== null && roundUsd(fam.totalCommittedUsd + estCost) > fam.nonCharTotalCeilingUsd) {
        withinReserve = false;
      }
      if (fam.nonCharDailyCeilingUsd !== null && roundUsd(fam.todayCommittedUsd + estCost) > fam.nonCharDailyCeilingUsd) {
        withinReserve = false;
      }
    }
    const withinSlots = remainingSlots === null || remainingSlots > 0;
    const allowed = !disabled && withinSlots && withinTotal && withinDaily && withinReserve;
    out[act] = {
      allowed,
      disabled,
      paused: !disabled && !allowed,
      remainingSlots,
    };
  }
  return out;
}

// Call ONLY when confirmed pre-dispatch failure or explicit non-billable rejection before work began
function releaseReservation(reservationId, reason = '') {
  if (!reservationId) return null;
  try {
    const ledger = readLedgerStrict();
    const r = ledger.reservations?.[reservationId];
    if (!r || r.status !== 'pending') return null;
    r.status = 'released';
    r.actualCostUsd = 0;
    r.updatedAt = Date.now();
    r.note = String(reason || 'released pre-dispatch').slice(0, 140);
    writeLedgerStrict(ledger);
    return r;
  } catch (_) {
    return null;
  }
}

// Call on timeout, network drop, or 5xx where provider MAY have charged — keeps cost & quota held conservatively!
function markReservationUncertain(reservationId, reason = '') {
  if (!reservationId) return null;
  try {
    const ledger = readLedgerStrict();
    const r = ledger.reservations?.[reservationId];
    if (!r || r.status !== 'pending') return null;
    r.status = 'uncertain';
    r.updatedAt = Date.now();
    r.note = String(reason || 'provider outcome uncertain — held conservatively').slice(0, 140);
    writeLedgerStrict(ledger);
    return r;
  } catch (_) {
    return null;
  }
}

// Admin reconciliation tool for uncertain reservations once provider billing is checked
function reconcileReservation(reservationId, outcome = 'commit', actualCostUsd = null, note = '') {
  if (outcome === 'release') {
    const ledger = readLedgerStrict();
    const r = ledger.reservations?.[reservationId];
    if (!r || (r.status !== 'uncertain' && r.status !== 'pending')) return null;
    r.status = 'released';
    r.actualCostUsd = 0;
    r.updatedAt = Date.now();
    r.note = String(note || 'reconciled as unbilled').slice(0, 140);
    writeLedgerStrict(ledger);
    return r;
  }
  return commitReservation(reservationId, actualCostUsd, note || 'reconciled as billed');
}

// Classify whether an error from an upstream call is provably unbilled vs uncertain
function isLikelyUncertainProviderError(err) {
  const msg = String(err?.message || '').toLowerCase();
  const status = Number(err?.status || err?.statusCode || 0);
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) return false;
  if (msg.includes('is required') || msg.includes('not configured') || msg.includes('missing')) return false;
  return true;
}

// Legacy helper kept for backward compatibility (routes now prefer reserveAction/commitReservation)
function recordDailySpend(usd, rawCode = '', { tier = 'deluxe', bucket = 'media' } = {}) {
  const amt = roundUsd(usd);
  if (amt <= 0) return;
  try {
    const ledger = readLedgerStrict();
    const t = ledger.tierSpendUsd[tier] ? tier : 'deluxe';
    const b = ['media', 'elevenlabs', 'otherAi'].includes(bucket) ? bucket : 'media';
    ledger.tierSpendUsd[t][b] = roundUsd(ledger.tierSpendUsd[t][b] + amt);
    ledger.tierSpendUsd[t].total = roundUsd(ledger.tierSpendUsd[t].total + amt);
    const key = todayKey();
    ledger.dailySpendUsd[key] = roundUsd((ledger.dailySpendUsd[key] || 0) + amt);
    if (t !== 'vip') {
      const code = String(rawCode || '').trim().toUpperCase();
      if (code) {
        ledger.codeSpendUsd[code] = roundUsd((ledger.codeSpendUsd[code] || 0) + amt);
      }
    }
    writeLedgerStrict(ledger);
  } catch (_) {}
}

function recordVillageCreation(rawCode = '') {
  const ledger = readLedgerStrict();
  const key = todayKey();
  ledger.dailyVillagesCreated[key] = (Number(ledger.dailyVillagesCreated[key]) || 0) + 1;
  const code = String(rawCode || '').trim().toUpperCase();
  if (code) {
    ledger.codeRedemptions[code] = (Number(ledger.codeRedemptions[code]) || 0) + 1;
  }
  writeLedgerStrict(ledger);
}

function getCodeRedemptionCount(rawCode, existingVillageCountForCode = 0, ledgerOverride = null) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return 0;
  const ledger = ledgerOverride || readLedger();
  const ledgerCount = Number(ledger.codeRedemptions?.[code] || 0);
  return Math.max(ledgerCount, Number(existingVillageCountForCode) || 0);
}

function buildSoldOutPayload(cfg, redeemed) {
  const isPaused = cfg.maxVillages === 0;
  const msg = isPaused
    ? '🎄 This complimentary gift wave is currently paused for new worlds. Already invited to a friend’s world? Your host invite link still works! You can also explore Alchemy Agentic or self-host the free open-source edition on GitHub.'
    : `🎄 All ${cfg.maxVillages} complimentary Christmas Worlds for this gift wave have been claimed! Already invited to a friend’s world? Your host invite link still works! Want to build your own or explore Alchemy? Visit Alchemy Agentic or grab the free MIT open-source edition on GitHub.`;
  return {
    allowed: false,
    status: 403,
    codeLimitReached: true,
    soldOut: true,
    config: cfg,
    redeemed,
    remainingVillages: 0,
    contactUrl: ALCHEMY_CONTACT_URL,
    githubUrl: PUBLIC_REPO_URL,
    error: msg,
  };
}

const UNCONFIGURED_GIFT_SETUP_MESSAGE =
  'Gift redemption is enabled, but no GIFT_CODE is configured on this server. Set GIFT_CODE in .env (or set REQUIRE_GIFT_CODE=false for open self-hosted creation, or run `npm run demo` for the zero-key sample village).';

function checkCodeRedemption(rawCode, existingVillageCountForCode = 0) {
  if (!isGiftCodeRequired()) {
    const explicitCfg = rawCode ? getGiftCodeConfig(rawCode) : null;
    const cfg = explicitCfg || {
      code: 'OPEN-SELF-HOSTED',
      maxVillages: null,
      tier: 'deluxe',
      tierLabel: TIER_LABELS.deluxe,
      isPrimary: false,
    };
    return {
      allowed: true,
      config: cfg,
      redeemed: 0,
      remainingVillages: null,
      contactUrl: ALCHEMY_CONTACT_URL,
      githubUrl: PUBLIC_REPO_URL,
    };
  }

  if (!hasConfiguredGiftCodes()) {
    return {
      allowed: false,
      status: 503,
      failClosed: true,
      unconfigured: true,
      needsGiftCode: true,
      contactUrl: ALCHEMY_CONTACT_URL,
      githubUrl: PUBLIC_REPO_URL,
      error: UNCONFIGURED_GIFT_SETUP_MESSAGE,
    };
  }

  const cfg = getGiftCodeConfig(rawCode);
  if (!cfg) {
    return {
      allowed: false,
      status: 403,
      needsGiftCode: true,
      invalidCode: Boolean(String(rawCode || '').trim()),
      contactUrl: ALCHEMY_CONTACT_URL,
      githubUrl: PUBLIC_REPO_URL,
      error: 'That gift code isn’t recognized. Check your holiday card, message, or email — or if a friend invited you to their world, open their invite link instead (no gift code needed!).',
    };
  }

  let ledger;
  try {
    ledger = readLedgerStrict();
  } catch (_) {
    return {
      allowed: false,
      status: 503,
      failClosed: true,
      contactUrl: ALCHEMY_CONTACT_URL,
      githubUrl: PUBLIC_REPO_URL,
      error: 'Gift pass availability cannot be verified right now — please try again shortly.',
    };
  }

  const redeemed = getCodeRedemptionCount(cfg.code, existingVillageCountForCode, ledger);
  if (cfg.maxVillages !== null && redeemed >= cfg.maxVillages) {
    return buildSoldOutPayload(cfg, redeemed);
  }

  return {
    allowed: true,
    config: cfg,
    redeemed,
    remainingVillages: cfg.maxVillages === null ? null : Math.max(0, cfg.maxVillages - redeemed),
    contactUrl: ALCHEMY_CONTACT_URL,
    githubUrl: PUBLIC_REPO_URL,
  };
}

// Atomically claim 1 village slot for a gift code BEFORE writing the village (prevents #25/#26 race!)
function reserveVillageRedemption(rawCode, existingVillageCountForCode = 0) {
  if (!isGiftCodeRequired()) {
    const check = checkCodeRedemption(rawCode, existingVillageCountForCode);
    return check;
  }
  if (!hasConfiguredGiftCodes()) {
    return checkCodeRedemption(rawCode, existingVillageCountForCode);
  }
  const cfg = getGiftCodeConfig(rawCode);
  if (!cfg) return checkCodeRedemption(rawCode, existingVillageCountForCode);

  let ledger;
  try {
    ledger = readLedgerStrict();
  } catch (_) {
    return {
      allowed: false,
      status: 503,
      failClosed: true,
      contactUrl: ALCHEMY_CONTACT_URL,
      githubUrl: PUBLIC_REPO_URL,
      error: 'Gift pass limits cannot be verified right now — new worlds are paused safely.',
    };
  }

  const redeemed = getCodeRedemptionCount(cfg.code, existingVillageCountForCode, ledger);
  if (cfg.maxVillages !== null && redeemed >= cfg.maxVillages) {
    return buildSoldOutPayload(cfg, redeemed);
  }

  const key = todayKey();
  ledger.dailyVillagesCreated[key] = (Number(ledger.dailyVillagesCreated[key]) || 0) + 1;
  ledger.codeRedemptions[cfg.code] = redeemed + 1;

  try {
    writeLedgerStrict(ledger);
  } catch (_) {
    return {
      allowed: false,
      status: 503,
      failClosed: true,
      error: 'Could not lock gift pass slot — please try again.',
    };
  }

  return {
    allowed: true,
    config: cfg,
    redeemed: redeemed + 1,
    remainingVillages: cfg.maxVillages === null ? null : Math.max(0, cfg.maxVillages - (redeemed + 1)),
    contactUrl: ALCHEMY_CONTACT_URL,
    githubUrl: PUBLIC_REPO_URL,
  };
}

function rollbackVillageRedemption(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return;
  try {
    const ledger = readLedgerStrict();
    if (ledger.codeRedemptions[code] > 0) ledger.codeRedemptions[code] -= 1;
    const key = todayKey();
    if (ledger.dailyVillagesCreated[key] > 0) ledger.dailyVillagesCreated[key] -= 1;
    writeLedgerStrict(ledger);
  } catch (_) {}
}

// =========================================================================
// Live Santa Cumulative 2-Minute (120s) Cap, Concurrency Lock & Reconnect Accounting
// =========================================================================
function reapStaleSantaLease(ledger, slug, nowMs = Date.now()) {
  const rec = ledger.santaUsageBySlug?.[slug];
  if (!rec || !rec.activeLease) return false;
  const lease = rec.activeLease;
  const elapsedTotalSecs = Math.max(0, Math.round((nowMs - lease.startedAt) / 1000));
  const lastTouch = lease.lastHeartbeatAt || lease.startedAt;
  const isStale = nowMs - lastTouch > SANTA_LEASE_STALE_MS || elapsedTotalSecs >= lease.maxDurationSeconds + 5;
  if (!isStale) return false;

  const billedSecs = Math.min(lease.maxDurationSeconds, Math.max(SANTA_RECONNECT_OVERHEAD_SECS, elapsedTotalSecs));
  rec.usedSeconds = (Number(rec.usedSeconds) || 0) + billedSecs;
  const actualCost = roundUsd((billedSecs / 60) * ELEVENLABS_SANTA_COMMIT_PER_MIN_USD);
  rec.activeLease = null;
  if (lease.reservationId && ledger.reservations?.[lease.reservationId]?.status === 'pending') {
    const r = ledger.reservations[lease.reservationId];
    r.status = 'committed';
    r.actualCostUsd = actualCost;
    r.updatedAt = nowMs;
    r.note = `reaped stale Santa lease (${billedSecs}s)`;
    const t = ledger.tierSpendUsd[r.tier] ? r.tier : 'social';
    ledger.tierSpendUsd[t].elevenlabs = roundUsd(ledger.tierSpendUsd[t].elevenlabs + actualCost);
    ledger.tierSpendUsd[t].total = roundUsd(ledger.tierSpendUsd[t].total + actualCost);
    recordFamilyLedgerSpend(ledger, r, actualCost);
    const dk = r.dayKey || todayKey();
    ledger.dailySpendUsd[dk] = roundUsd((ledger.dailySpendUsd[dk] || 0) + actualCost);
    if (t !== 'vip' && r.code) {
      ledger.codeSpendUsd[r.code] = roundUsd((ledger.codeSpendUsd[r.code] || 0) + actualCost);
    }
  }
  return true;
}

function getSantaUsageSummary(village, ledgerOverride = null, nowMs = Date.now()) {
  const tier = getVillageTier(village);
  const maxSeconds = tier === 'social' ? compliance.getSocialSantaMaxSeconds() : null;
  const ledger = ledgerOverride || readLedger();
  const rec = ledger.santaUsageBySlug?.[village?.slug] || { usedSeconds: 0, sessionsStarted: 0, activeLease: null };
  let liveElapsed = 0;
  if (rec.activeLease) {
    liveElapsed = Math.min(
      rec.activeLease.maxDurationSeconds || 0,
      Math.max(0, Math.round((nowMs - rec.activeLease.startedAt) / 1000))
    );
  }
  const usedSeconds = Math.round((Number(rec.usedSeconds) || 0) + liveElapsed);
  const remainingSeconds = maxSeconds === null ? null : Math.max(0, maxSeconds - usedSeconds);
  return {
    tier,
    maxSeconds,
    usedSeconds,
    remainingSeconds,
    sessionsStarted: Number(rec.sessionsStarted) || 0,
    activeSession: Boolean(rec.activeLease),
  };
}

function getSantaLiveState(village, ledgerOverride = null, nowMs = Date.now()) {
  const slug = village?.slug;
  if (!slug) return { active: false };
  const ledger = ledgerOverride || readLedger();
  const rec = ledger.santaUsageBySlug?.[slug];
  const lease = rec?.activeLease;
  if (!lease) return { active: false };
  const idleForMs = nowMs - (lease.lastHeartbeatAt || lease.startedAt || nowMs);
  const elapsed = Math.max(0, Math.round((nowMs - lease.startedAt) / 1000));
  if (idleForMs > SANTA_LEASE_STALE_MS || elapsed >= (lease.maxDurationSeconds || 600) + 15) {
    return { active: false };
  }
  return {
    active: true,
    speakerName: lease.speakerName || null,
    deviceType: lease.deviceType || 'tv',
    startedAt: lease.startedAt,
    elapsedSeconds: elapsed,
    remainingSeconds: Math.max(0, (lease.maxDurationSeconds || 600) - elapsed),
    maxDurationSeconds: lease.maxDurationSeconds || 600,
  };
}

function startSantaSessionLease(village, { nowMs = Date.now(), speakerName = '', deviceType = 'tv' } = {}) {
  if (!village || !village.slug) {
    return { allowed: false, status: 400, error: 'Village context is required' };
  }
  const slug = village.slug;
  const tier = getVillageTier(village);
  const cleanSpeaker = String(speakerName || '').trim().slice(0, 48) || null;
  const cleanDevice = deviceType === 'phone' ? 'phone' : 'tv';
  const maxSeconds = tier === 'social' ? compliance.getSocialSantaMaxSeconds() : 600;

  let ledger;
  try {
    ledger = readLedgerStrict();
  } catch (_) {
    return {
      allowed: false,
      status: 503,
      failClosed: true,
      error: 'Live Santa safety limits cannot be verified right now — use Ask Santa Guide instead!',
    };
  }

  if (!ledger.santaUsageBySlug[slug]) {
    ledger.santaUsageBySlug[slug] = { usedSeconds: 0, sessionsStarted: 0, activeLease: null };
  }
  reapStaleSantaLease(ledger, slug, nowMs);

  const rec = ledger.santaUsageBySlug[slug];
  if (rec.activeLease) {
    const who = rec.activeLease.speakerName ? ` with ${rec.activeLease.speakerName}` : '';
    const activeState = getSantaLiveState(village, ledger, nowMs);
    return {
      allowed: false,
      status: 409,
      concurrentSession: true,
      activeSession: activeState,
      error: `Santa is already chatting live${who} on another screen — watch the village or try again in a moment!`,
    };
  }

  const usedSeconds = Number(rec.usedSeconds) || 0;
  // Account for reconnect overhead on repeat connects so rapid reconnect loops cannot exceed cap
  const reconnectOverhead = rec.sessionsStarted > 0 ? SANTA_RECONNECT_OVERHEAD_SECS : 0;
  const effectiveUsed = usedSeconds + reconnectOverhead;
  let remainingSeconds = tier === 'social' ? Math.max(0, maxSeconds - effectiveUsed) : maxSeconds;

  if (tier === 'social' && remainingSeconds < 10) {
    return {
      allowed: false,
      status: 402,
      santaLimitReached: true,
      usedSeconds,
      maxSeconds,
      remainingSeconds: 0,
      farewell:
        '🎅 Ho Ho Ho! Santa’s 2-minute live visit wrapped up so the reindeer can stay on schedule — you can still tap Ask Santa Guide, play Holiday Feud, and enjoy all village magic anytime!',
      error: 'Santa’s 2-minute live voice allowance for this complimentary world is complete.',
    };
  }

  let sessionMaxSeconds = Math.max(10, Math.min(remainingSeconds, 600));

  // On Family Worlds, draw freely from the single overall family budget (no per-feature Santa sub-cap).
  // If less than a full 10-minute reservation remains under the overall cap, auto-trim the session
  // duration cleanly so family members can still enjoy a visit instead of hitting an abrupt failure.
  if (tier !== 'social' && familyGate.isFamilyGateEnabled(village) && village.familyGate?.budget?.enabled !== false) {
    const active = summarizeActiveReservations(ledger);
    const fam = computeFamilyBudgetState(village, ledger, active);
    const candidateRem = [];
    if (fam.cfg.totalCapUsd > 0 && fam.nonCharTotalRemainingUsd !== null) {
      candidateRem.push(fam.nonCharTotalRemainingUsd);
    }
    if (fam.cfg.dailyCapUsd > 0 && fam.nonCharTodayRemainingUsd !== null) {
      candidateRem.push(fam.nonCharTodayRemainingUsd);
    }
    if (candidateRem.length > 0) {
      const effectiveRemUsd = Math.max(0, Math.min(...candidateRem));
      const maxAffordableSecs = Math.floor((effectiveRemUsd / ELEVENLABS_SANTA_RESERVE_PER_MIN_USD) * 60);
      if (maxAffordableSecs < 10) {
        return {
          allowed: false,
          status: 402,
          familyBudgetReached: true,
          santaLimitReached: true,
          farewell: buildFriendlyFamilyLimitMessage('santaLive'),
          error: buildFriendlyFamilyLimitMessage('santaLive'),
        };
      }
      if (maxAffordableSecs < sessionMaxSeconds) {
        sessionMaxSeconds = Math.max(10, maxAffordableSecs);
      }
    }
  }

  const estCostUsd = roundUsd((sessionMaxSeconds / 60) * ELEVENLABS_SANTA_RESERVE_PER_MIN_USD);

  // Persist any reaped state first before reserving
  writeLedgerStrict(ledger);

  const reservation = reserveAction({
    village,
    action: 'santaLive',
    bucket: 'elevenlabs',
    estCostUsd,
    dedupeKey: `santa-live:${slug}`,
    countAgainstQuota: false,
    nowMs,
  });
  if (!reservation.allowed) return reservation;

  // Reload ledger cleanly after reservation write and attach active lease
  const freshLedger = readLedgerStrict();
  if (!freshLedger.santaUsageBySlug[slug]) {
    freshLedger.santaUsageBySlug[slug] = { usedSeconds: 0, sessionsStarted: 0, activeLease: null };
  }
  const freshRec = freshLedger.santaUsageBySlug[slug];
  const sessionId = `santa_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  if (reconnectOverhead > 0 && tier === 'social') {
    freshRec.usedSeconds = (Number(freshRec.usedSeconds) || 0) + reconnectOverhead;
  }
  freshRec.sessionsStarted = (Number(freshRec.sessionsStarted) || 0) + 1;
  freshRec.activeLease = {
    sessionId,
    startedAt: nowMs,
    lastHeartbeatAt: nowMs,
    maxDurationSeconds: sessionMaxSeconds,
    reservationId: reservation.reservationId,
    speakerName: cleanSpeaker,
    deviceType: cleanDevice,
  };
  writeLedgerStrict(freshLedger);

  return {
    allowed: true,
    sessionId,
    reservationId: reservation.reservationId,
    maxDurationSeconds: sessionMaxSeconds,
    remainingSeconds: sessionMaxSeconds,
    usedSeconds: freshRec.usedSeconds,
    maxSeconds: tier === 'social' ? maxSeconds : null,
    estimatedMaxCostUsd: estCostUsd,
    speakerName: cleanSpeaker,
    deviceType: cleanDevice,
  };
}

function heartbeatSantaSession(village, sessionId, { nowMs = Date.now() } = {}) {
  const slug = village?.slug;
  if (!slug || !sessionId) return { active: false, shouldEnd: true, remainingSeconds: 0 };
  const ledger = readLedgerStrict();
  const rec = ledger.santaUsageBySlug?.[slug];
  if (!rec || !rec.activeLease || rec.activeLease.sessionId !== sessionId) {
    return { active: false, shouldEnd: true, remainingSeconds: 0 };
  }
  rec.activeLease.lastHeartbeatAt = nowMs;
  const elapsed = Math.max(0, Math.round((nowMs - rec.activeLease.startedAt) / 1000));
  const remaining = Math.max(0, rec.activeLease.maxDurationSeconds - elapsed);
  writeLedgerStrict(ledger);
  const isSocial = getVillageTier(village) === 'social';
  return {
    active: true,
    elapsedSeconds: elapsed,
    remainingSeconds: remaining,
    shouldEnd: remaining <= 0,
    farewell:
      remaining <= 0
        ? (isSocial
            ? '🎅 Ho Ho Ho! That wraps up our 2-minute live visit — Dasher is double-parked! Tap Ask Santa anytime for instant tips!'
            : '🎅 Ho Ho Ho! That wraps up this live visit so the reindeer can stay on schedule — start another live visit anytime!')
        : null,
  };
}

function endSantaSessionLease(village, sessionId, { nowMs = Date.now(), elapsedSecondsOverride = null, failedPreConnect = false } = {}) {
  const slug = village?.slug;
  if (!slug) return { ended: false };
  const ledger = readLedgerStrict();
  const rec = ledger.santaUsageBySlug?.[slug];
  if (!rec || !rec.activeLease) return { ended: false, usedSeconds: rec?.usedSeconds || 0 };
  if (sessionId && rec.activeLease.sessionId !== sessionId) {
    return { ended: false, usedSeconds: rec.usedSeconds || 0 };
  }

  const lease = rec.activeLease;
  rec.activeLease = null;

  if (failedPreConnect) {
    writeLedgerStrict(ledger);
    releaseReservation(lease.reservationId, 'Santa session failed before connect');
    return { ended: true, billedSeconds: 0, usedSeconds: rec.usedSeconds || 0 };
  }

  const computedElapsed =
    elapsedSecondsOverride !== null && elapsedSecondsOverride !== undefined
      ? Math.max(0, Math.round(Number(elapsedSecondsOverride) || 0))
      : Math.max(1, Math.round((nowMs - lease.startedAt) / 1000));
  const billedSeconds = Math.min(lease.maxDurationSeconds, computedElapsed);
  rec.usedSeconds = (Number(rec.usedSeconds) || 0) + billedSeconds;
  writeLedgerStrict(ledger);

  const actualCostUsd = roundUsd((billedSeconds / 60) * ELEVENLABS_SANTA_COMMIT_PER_MIN_USD);
  commitReservation(lease.reservationId, actualCostUsd, `Santa live session (${billedSeconds}s + separate LLM est)`);

  const tier = getVillageTier(village);
  const maxSeconds = tier === 'social' ? compliance.getSocialSantaMaxSeconds() : null;
  const remainingSeconds = maxSeconds === null ? null : Math.max(0, maxSeconds - rec.usedSeconds);
  return {
    ended: true,
    billedSeconds,
    usedSeconds: rec.usedSeconds,
    remainingSeconds,
    actualCostUsd,
  };
}

function getCampaignSummary(villages = []) {
  const ledger = readLedger();
  const configs = parseGiftCodeConfigs();
  return configs.map((cfg) => {
    const matchingVillages = villages.filter((v) => String(v.giftCodeUsed || '').toUpperCase() === cfg.code);
    const redeemedVillages = Math.max(Number(ledger.codeRedemptions?.[cfg.code] || 0), matchingVillages.length);
    const liveSpend = matchingVillages.reduce((acc, v) => acc + (Number(v.giftUsage?.estimatedSpendUsd) || 0), 0);
    const estimatedSpendUsd = roundUsd(Math.max(Number(ledger.codeSpendUsd?.[cfg.code] || 0), liveSpend));
    const remainingVillages = cfg.maxVillages === null ? null : Math.max(0, cfg.maxVillages - redeemedVillages);
    return {
      code: cfg.code,
      tier: cfg.tier,
      tierLabel: cfg.tierLabel,
      isPrimary: cfg.isPrimary,
      maxVillages: cfg.maxVillages,
      redeemedVillages,
      remainingVillages,
      paused: cfg.maxVillages === 0,
      soldOut: cfg.maxVillages !== null && redeemedVillages >= cfg.maxVillages,
      estimatedSpendUsd,
      limits: getLimitsForTier(cfg.tier),
    };
  });
}

function getBudgetStatusSummary() {
  const ledger = readLedger();
  const active = summarizeActiveReservations(ledger);
  const socialCfg = getSocialCampaignBudgetConfig();
  const capCfg = getDailySpendCapConfig();
  return {
    dailySpendUsd: roundUsd(ledger.dailySpendUsd?.[todayKey()] || 0),
    dailyReservedUsd: active.todayReservedUsd,
    dailySpendCapUsd: capCfg.capUsd,
    dailySpendCapValid: capCfg.valid,
    dailySpendCapSource: capCfg.source,
    dailySpendCapError: capCfg.error,
    pendingReservations: active.pendingCount,
    uncertainReservations: active.uncertainCount,
    tierSpendUsd: ledger.tierSpendUsd,
    tierReservedUsd: active.byTierBucketUsd,
    socialBudget: socialCfg,
  };
}

function getGiftPassSummary(village, ledgerOverride = null) {
  const vip = isVipVillage(village);
  const tier = getVillageTier(village);
  const usage = normalizeGiftUsage(village?.giftUsage);
  const tierLimits = getLimitsForTier(tier);
  const limits = vip ? null : { ...tierLimits };

  const ledger = ledgerOverride || readLedger();
  const active = summarizeActiveReservations(ledger);
  const remaining = vip
    ? null
    : Object.fromEntries(
        Object.keys(tierLimits).map((k) => {
          const inflight = active.bySlugAction[`${village?.slug}::${k}`] || 0;
          return [k, Math.max(0, tierLimits[k] - (usage[k] || 0) - inflight)];
        })
      );

  return {
    tier,
    tierLabel: getTierLabel(tier),
    unlimited: vip,
    giftedBy: village?.giftMeta?.giftedBy || 'Holiday World Host',
    limits,
    usage,
    remaining,
    santaUsage: getSantaUsageSummary(village, ledger),
    expiresAt: village?.expiresAt || null,
    expired: compliance.isVillageExpired(village),
    contactUrl: ALCHEMY_CONTACT_URL,
    githubUrl: PUBLIC_REPO_URL,
  };
}

// Backward-compatible synchronous quota check (routes now use reserveAction before dispatch!)
function checkQuota(village, action) {
  if (compliance.isVillageExpired(village)) {
    return { allowed: false, status: 410, expired: true, error: 'This Holiday World has expired.' };
  }

  const capCfg = getDailySpendCapConfig();
  if (!capCfg.valid) {
    return { allowed: false, status: 503, failClosed: true, invalidSpendCap: true, error: capCfg.error };
  }

  let ledger;
  try {
    ledger = readLedgerStrict();
  } catch (_) {
    return { allowed: false, status: 503, failClosed: true, error: 'Budget ledger unavailable.' };
  }

  const active = summarizeActiveReservations(ledger);
  const estCost = ACTION_COST_USD[action] || 0;
  const todaySpend = roundUsd((ledger.dailySpendUsd?.[todayKey()] || 0) + active.todayReservedUsd);
  if (estCost > 0 && (capCfg.capUsd <= 0 || roundUsd(todaySpend + estCost) > capCfg.capUsd)) {
    return {
      allowed: false,
      status: 429,
      giftLimitReached: true,
      dailyCapReached: true,
      dailyCapUsd: capCfg.capUsd,
      todaySpendUsd: todaySpend,
      action,
      error:
        capCfg.capUsd <= 0
          ? '🎄 Paid AI generation is paused because DAILY_SPEND_CAP_USD is set to $0.'
          : `🎄 Today’s daily AI spending cap ($${capCfg.capUsd.toFixed(2)}) has been reached! Existing characters, portraits, and Picture Book remain open.`,
      contactUrl: ALCHEMY_CONTACT_URL,
      githubUrl: PUBLIC_REPO_URL,
      giftPass: getGiftPassSummary(village, ledger),
    };
  }

  if (isVipVillage(village)) return { allowed: true, vip: true };

  const tier = getVillageTier(village);
  const tierLimits = getLimitsForTier(tier);
  const limit = tierLimits[action];
  if (limit === undefined) return { allowed: true };

  const usage = normalizeGiftUsage(village?.giftUsage);
  const used = (usage[action] || 0) + (active.bySlugAction[`${village?.slug}::${action}`] || 0);
  if (used >= limit) {
    const label = ACTION_LABELS[action] || action;
    const passName = getTierLabel(tier);
    return {
      allowed: false,
      status: 402,
      giftLimitReached: true,
      action,
      error: `✨ You’ve used all ${limit} ${label} in your ${passName}! Everything you’ve made stays ready to download in your Picture Book.`,
      contactUrl: ALCHEMY_CONTACT_URL,
      githubUrl: PUBLIC_REPO_URL,
      giftPass: getGiftPassSummary(village, ledger),
    };
  }

  return { allowed: true, vip: false };
}

function isFamilyWelcomeHost(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(':')[0]
    .trim()
    .toLowerCase();
  if (!host) return false;
  const explicit = String(process.env.FAMILY_WELCOME_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (explicit.includes(host)) return true;
  return false;
}

function isGiftLandingHost(req) {
  if (isFamilyWelcomeHost(req)) return false;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(':')[0]
    .trim()
    .toLowerCase();
  if (!host) return false;
  const explicit = String(process.env.GIFT_LANDING_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (explicit.includes(host)) return true;
  return false;
}

module.exports = {
  DEFAULT_DAILY_SPEND_CAP_USD,
  DELUXE_LIMITS,
  SOCIAL_LIMITS,
  TEST_LIMITS,
  TIER_LIMITS,
  TIER_LABELS,
  ACTION_COST_USD,
  ACTION_BUCKET,
  ALCHEMY_CONTACT_URL,
  PUBLIC_REPO_URL,
  ELEVENLABS_SANTA_RESERVE_PER_MIN_USD,
  ELEVENLABS_SANTA_COMMIT_PER_MIN_USD,
  getDailySpendCapConfig,
  getDailySpendCapUsd,
  getSocialCampaignBudgetConfig,
  getLedgerFile,
  getLimitsForTier,
  getTierLabel,
  isGiftCodeRequired,
  hasConfiguredGiftCodes,
  parseGiftCodeConfigs,
  getAcceptedGiftCodes,
  getGiftCodeConfig,
  validateGiftCode,
  isAdminConfigured,
  validateAdminCode,
  LedgerUnavailableError,
  readLedgerStrict,
  writeLedgerStrict,
  readLedger,
  getTodaySpendUsd,
  recordDailySpend,
  recordVillageCreation,
  getCodeRedemptionCount,
  checkCodeRedemption,
  reserveVillageRedemption,
  rollbackVillageRedemption,
  reserveAction,
  commitReservation,
  releaseReservation,
  markReservationUncertain,
  reconcileReservation,
  isLikelyUncertainProviderError,
  getSantaUsageSummary,
  getSantaLiveState,
  startSantaSessionLease,
  heartbeatSantaSession,
  endSantaSessionLease,
  getCampaignSummary,
  getBudgetStatusSummary,
  getFamilyWorldBudgetSummary,
  getFamilyGuestCapabilities,
  buildFriendlyFamilyLimitMessage,
  isVipVillage,
  getVillageTier,
  normalizeGiftUsage,
  getGiftPassSummary,
  checkQuota,
  isFamilyWelcomeHost,
  isGiftLandingHost,
};
