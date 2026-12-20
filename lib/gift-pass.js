// Holiday World Multi-Family Gift Pass & Spend Guardrail Engine (Open-Source Edition)
// Primary village ("holiday-world") is VIP / Unlimited for self-hosters.
// Optional multi-family Gift Pass codes via GIFT_CODE (or ALCHEMY_GIFT_CODE):
//   - Plain code:        HOLIDAY2026             -> deluxe tier, unlimited family villages
//   - Capped code:       FRIENDS2026:25          -> deluxe tier, capped at 25 villages
//   - Capped + tiered:   SOCIAL2026:25:social    -> social tier, capped at 25 villages
//   - Open self-host:    REQUIRE_GIFT_CODE=false -> anyone can create a village without a code

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const LEDGER_FILE = path.join(DATA_DIR, 'gift-ledger.json');

const ALCHEMY_CONTACT_URL = (process.env.HOST_URL || process.env.ALCHEMY_CONTACT_URL || 'https://alchemyagentic.ai').trim();
const DAILY_SPEND_CAP_USD = Math.max(10, Number(process.env.DAILY_SPEND_CAP_USD || 250));
const REQUIRE_GIFT_CODE = String(process.env.REQUIRE_GIFT_CODE || 'true').toLowerCase() !== 'false';

const DELUXE_LIMITS = {
  characters: 10,
  remixes: 15,
  videos: 6,
  posters: 5,
  groupMovies: 2,
  models3d: 2,
  districts: 2,
};

const SOCIAL_LIMITS = {
  characters: 5,
  remixes: 6,
  videos: 2,
  posters: 2,
  groupMovies: 1,
  models3d: 1,
  districts: 1,
};

const TIER_LIMITS = {
  deluxe: DELUXE_LIMITS,
  social: SOCIAL_LIMITS,
};

const TIER_LABELS = {
  vip: 'Host VIP Pass',
  deluxe: 'Deluxe Holiday Pass',
  social: 'Holiday Guest Pass',
};

// Conservative unit cost estimates for the daily spend circuit breaker
const ACTION_COST_USD = {
  characters: 0.15,
  remixes: 0.15,
  videos: 0.90,
  posters: 0.08,
  groupMovies: 0.80,
  models3d: 1.20,
  districts: 0.08,
};

const ACTION_LABELS = {
  characters: 'sculpted characters & pets',
  remixes: 'style & outfit remixes',
  videos: '1080P talking movies & Reels',
  posters: '2K family & group portraits',
  groupMovies: '1080P animated group movies',
  models3d: '360° 3D figurines',
  districts: 'custom AI holiday districts',
};

function getLimitsForTier(tier) {
  return TIER_LIMITS[String(tier || 'deluxe').toLowerCase()] || DELUXE_LIMITS;
}

function getTierLabel(tier) {
  return TIER_LABELS[String(tier || 'deluxe').toLowerCase()] || TIER_LABELS.deluxe;
}

function parseGiftCodeConfigs() {
  const raw = String(process.env.GIFT_CODE || process.env.ALCHEMY_GIFT_CODE || 'HOLIDAY2026');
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

  if (!configs.length) {
    configs.push({
      code: 'HOLIDAY2026',
      maxVillages: null,
      tier: 'deluxe',
      tierLabel: TIER_LABELS.deluxe,
      isPrimary: true,
    });
  }

  return configs;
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
  if (!REQUIRE_GIFT_CODE) return true;
  return Boolean(getGiftCodeConfig(rawCode));
}

function validateAdminCode(rawCode) {
  const clean = String(rawCode || '').trim();
  if (!clean) return false;
  const adminKey = String(process.env.ADMIN_KEY || process.env.ALCHEMY_ADMIN_KEY || '').trim();
  if (adminKey) return clean === adminKey;
  const primary = parseGiftCodeConfigs().find((c) => c.isPrimary);
  return Boolean(primary && clean.toUpperCase() === primary.code);
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function readLedger() {
  try {
    if (fs.existsSync(LEDGER_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LEDGER_FILE, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        return {
          dailySpendUsd: parsed.dailySpendUsd || {},
          dailyVillagesCreated: parsed.dailyVillagesCreated || {},
          codeRedemptions: parsed.codeRedemptions || {},
          codeSpendUsd: parsed.codeSpendUsd || {},
        };
      }
    }
  } catch (_) {}
  return { dailySpendUsd: {}, dailyVillagesCreated: {}, codeRedemptions: {}, codeSpendUsd: {} };
}

function writeLedger(ledger) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${LEDGER_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(ledger, null, 2), 'utf8');
    fs.renameSync(tmp, LEDGER_FILE);
  } catch (err) {
    console.error('Failed saving gift ledger:', err.message);
  }
}

function getTodaySpendUsd() {
  const ledger = readLedger();
  return Number(ledger.dailySpendUsd?.[todayKey()] || 0);
}

function recordDailySpend(usd, rawCode = '') {
  const amt = Number(usd) || 0;
  if (amt <= 0) return;
  const ledger = readLedger();
  const key = todayKey();
  ledger.dailySpendUsd = ledger.dailySpendUsd || {};
  ledger.dailySpendUsd[key] = Math.round(((Number(ledger.dailySpendUsd[key]) || 0) + amt) * 100) / 100;
  const code = String(rawCode || '').trim().toUpperCase();
  if (code) {
    ledger.codeSpendUsd = ledger.codeSpendUsd || {};
    ledger.codeSpendUsd[code] = Math.round(((Number(ledger.codeSpendUsd[code]) || 0) + amt) * 100) / 100;
  }
  writeLedger(ledger);
}

function recordVillageCreation(rawCode = '') {
  const ledger = readLedger();
  const key = todayKey();
  ledger.dailyVillagesCreated = ledger.dailyVillagesCreated || {};
  ledger.dailyVillagesCreated[key] = (Number(ledger.dailyVillagesCreated[key]) || 0) + 1;
  const code = String(rawCode || '').trim().toUpperCase();
  if (code) {
    ledger.codeRedemptions = ledger.codeRedemptions || {};
    ledger.codeRedemptions[code] = (Number(ledger.codeRedemptions[code]) || 0) + 1;
  }
  writeLedger(ledger);
}

function getCodeRedemptionCount(rawCode, existingVillageCountForCode = 0) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return 0;
  const ledger = readLedger();
  const ledgerCount = Number(ledger.codeRedemptions?.[code] || 0);
  return Math.max(ledgerCount, Number(existingVillageCountForCode) || 0);
}

function checkCodeRedemption(rawCode, existingVillageCountForCode = 0) {
  if (!REQUIRE_GIFT_CODE && !String(rawCode || '').trim()) {
    return {
      allowed: true,
      config: { code: 'OPEN', maxVillages: null, tier: 'deluxe', tierLabel: TIER_LABELS.deluxe, isPrimary: false },
      redeemed: 0,
      remainingVillages: null,
    };
  }

  const cfg = getGiftCodeConfig(rawCode);
  if (!cfg) {
    return {
      allowed: false,
      status: 403,
      needsGiftCode: true,
      error: 'Enter your Holiday Gift Code to create your family’s Christmas World!',
    };
  }

  const redeemed = getCodeRedemptionCount(cfg.code, existingVillageCountForCode);
  if (cfg.maxVillages !== null && redeemed >= cfg.maxVillages) {
    const capMsg =
      cfg.maxVillages === 0
        ? `🎄 Code ${cfg.code} is currently paused for new villages.`
        : `🎄 All ${cfg.maxVillages} holiday passes for code ${cfg.code} have been claimed!`;
    return {
      allowed: false,
      status: 403,
      codeLimitReached: true,
      config: cfg,
      redeemed,
      remainingVillages: 0,
      contactUrl: ALCHEMY_CONTACT_URL,
      error: capMsg,
    };
  }

  return {
    allowed: true,
    config: cfg,
    redeemed,
    remainingVillages: cfg.maxVillages === null ? null : Math.max(0, cfg.maxVillages - redeemed),
  };
}

function getCampaignSummary(villages = []) {
  const ledger = readLedger();
  const configs = parseGiftCodeConfigs();
  return configs.map((cfg) => {
    const matchingVillages = villages.filter((v) => String(v.giftCodeUsed || '').toUpperCase() === cfg.code);
    const redeemedVillages = Math.max(Number(ledger.codeRedemptions?.[cfg.code] || 0), matchingVillages.length);
    const liveSpend = matchingVillages.reduce((acc, v) => acc + (Number(v.giftUsage?.estimatedSpendUsd) || 0), 0);
    const estimatedSpendUsd = Math.round(Math.max(Number(ledger.codeSpendUsd?.[cfg.code] || 0), liveSpend) * 100) / 100;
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

function isVipVillage(village) {
  if (!village) return false;
  if (village.slug === 'holiday-world') return true;
  return village.giftMeta?.tier === 'vip';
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
    estimatedSpendUsd: Number(r.estimatedSpendUsd) || 0,
  };
}

function getGiftPassSummary(village) {
  const vip = isVipVillage(village);
  const tier = vip ? 'vip' : TIER_LIMITS[village?.giftMeta?.tier] ? village.giftMeta.tier : 'deluxe';
  const usage = normalizeGiftUsage(village?.giftUsage);
  const tierLimits = getLimitsForTier(tier);
  const limits = vip ? null : { ...tierLimits };
  const remaining = vip
    ? null
    : Object.fromEntries(
        Object.keys(tierLimits).map((k) => [k, Math.max(0, tierLimits[k] - (usage[k] || 0))])
      );

  return {
    tier,
    tierLabel: getTierLabel(tier),
    unlimited: vip,
    giftedBy: village?.giftMeta?.giftedBy || 'Holiday World',
    limits,
    usage,
    remaining,
    contactUrl: ALCHEMY_CONTACT_URL,
  };
}

function checkQuota(village, action) {
  if (isVipVillage(village)) return { allowed: true, vip: true };

  const tier = TIER_LIMITS[village?.giftMeta?.tier] ? village.giftMeta.tier : 'deluxe';
  const tierLimits = getLimitsForTier(tier);
  const limit = tierLimits[action];
  if (limit === undefined) return { allowed: true };

  const usage = normalizeGiftUsage(village?.giftUsage);
  const used = usage[action] || 0;
  if (used >= limit) {
    const label = ACTION_LABELS[action] || action;
    const passName = getTierLabel(tier);
    return {
      allowed: false,
      status: 402,
      giftLimitReached: true,
      action,
      error: `✨ You’ve used all ${limit} complimentary ${label} in your ${passName}! Everything you’ve created stays in your Family Picture Book.`,
      contactUrl: ALCHEMY_CONTACT_URL,
      giftPass: getGiftPassSummary(village),
    };
  }

  const estCost = ACTION_COST_USD[action] || 0;
  const todaySpend = getTodaySpendUsd();
  if (todaySpend + estCost > DAILY_SPEND_CAP_USD) {
    return {
      allowed: false,
      status: 429,
      giftLimitReached: true,
      dailyCapReached: true,
      action,
      error: `🎄 Santa’s Workshop hit today’s magic capacity! Come back tomorrow morning (UTC) — your existing characters, portraits, and Picture Book are always open.`,
      contactUrl: ALCHEMY_CONTACT_URL,
      giftPass: getGiftPassSummary(village),
    };
  }

  return { allowed: true, vip: false };
}

function isGiftLandingHost(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(':')[0]
    .trim()
    .toLowerCase();
  if (!host) return false;
  const explicit = String(process.env.GIFT_LANDING_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return explicit.includes(host);
}

module.exports = {
  DELUXE_LIMITS,
  SOCIAL_LIMITS,
  TIER_LIMITS,
  TIER_LABELS,
  ACTION_COST_USD,
  ALCHEMY_CONTACT_URL,
  DAILY_SPEND_CAP_USD,
  REQUIRE_GIFT_CODE,
  getLimitsForTier,
  getTierLabel,
  parseGiftCodeConfigs,
  getAcceptedGiftCodes,
  getGiftCodeConfig,
  validateGiftCode,
  validateAdminCode,
  getTodaySpendUsd,
  recordDailySpend,
  recordVillageCreation,
  getCodeRedemptionCount,
  checkCodeRedemption,
  getCampaignSummary,
  isVipVillage,
  normalizeGiftUsage,
  getGiftPassSummary,
  checkQuota,
  isGiftLandingHost,
  readLedger,
};
