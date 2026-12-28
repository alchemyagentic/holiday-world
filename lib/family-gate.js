// Server-Side Family Password Gate, Revocable Signed Sessions & Separate Family Budget Helpers
// Keeps private family worlds completely isolated from public Alchemy gift flows and budgets.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const compliance = require('./compliance');

const SESSION_TTL_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000; // 30 days when "Remember this device" is checked
const SESSION_TTL_EPHEMERAL_MS = 12 * 60 * 60 * 1000;     // 12 hours max validity for session-only cookies

const DEFAULT_FAMILY_BUDGET = {
  enabled: true,
  dailyCapUsd: 0,                // 0 = no separate daily throttle inside the $100 overall budget
  totalCapUsd: 100,              // Default cumulative budget ceiling (configurable by host in /admin)
  characterReserveUsd: 0,        // 0 = no separate reserve blocking videos, Santa, Feud, or 3D
  enforcePerActionLimits: false, // No individual feature count limits or disabled features!
  perActionLimits: {
    characters: 0,
    posters: 0,
    groupMovies: 0,
    videos: 0,
    remixes: 0,
    models3d: 0,
    districts: 0,
  },
};

function getDataDir() {
  return compliance.getDefaultDataDir();
}

let cachedFallbackSecret = null;
function getSigningSecret() {
  const explicit = String(
    process.env.FAMILY_GATE_SECRET || process.env.ADMIN_KEY || process.env.ALCHEMY_ADMIN_KEY || ''
  ).trim();
  if (explicit) return `hw-family-gate-v1:${explicit}`;

  // Persist a local random signing key inside DATA_DIR so sessions survive restarts without weakening security
  const secretFile = path.join(getDataDir(), '.family-gate-secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return `hw-family-gate-v1:${existing}`;
    }
    fs.mkdirSync(getDataDir(), { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return `hw-family-gate-v1:${generated}`;
  } catch (_) {
    if (!cachedFallbackSecret) cachedFallbackSecret = crypto.randomBytes(32).toString('hex');
    return `hw-family-gate-v1:${cachedFallbackSecret}`;
  }
}

function timingSafeEqualStr(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || !sb) return false;
  const ba = Buffer.from(sa, 'utf8');
  const bb = Buffer.from(sb, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function hashPassword(plain) {
  const clean = String(plain || '').trim();
  if (clean.length < 4) {
    throw new Error('Family password must be at least 4 characters long.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(clean, salt, 32).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPasswordHash(plain, storedHash) {
  const clean = String(plain || '').trim();
  const hash = String(storedHash || '').trim();
  if (!clean || !hash) return false;
  const parts = hash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(clean, salt, 32).toString('hex');
    return timingSafeEqualStr(derived, expectedHex);
  } catch (_) {
    return false;
  }
}

function normalizeFamilyBudget(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const srcLimits = src.perActionLimits && typeof src.perActionLimits === 'object' ? src.perActionLimits : {};
  const unrestrictedEnv = ['1', 'true', 'yes', 'on'].includes(
    String(process.env.FAMILY_WORLD_UNRESTRICTED_FEATURES || '').trim().toLowerCase()
  );
  const envDailyRaw = process.env.FAMILY_WORLD_DAILY_CAP_USD;
  const envTotalRaw = process.env.FAMILY_WORLD_TOTAL_CAP_USD;
  const envReserveRaw = process.env.FAMILY_WORLD_CHARACTER_RESERVE_USD;
  const envDaily = envDailyRaw !== undefined && String(envDailyRaw).trim() !== '' ? Number(envDailyRaw) : NaN;
  const envTotal = envTotalRaw !== undefined && String(envTotalRaw).trim() !== '' ? Number(envTotalRaw) : NaN;
  const envReserve = envReserveRaw !== undefined && String(envReserveRaw).trim() !== '' ? Number(envReserveRaw) : NaN;

  const hasSrcDaily = src.dailyCapUsd !== undefined && src.dailyCapUsd !== null && Number.isFinite(Number(src.dailyCapUsd)) && Number(src.dailyCapUsd) >= 0;
  const hasSrcTotal = src.totalCapUsd !== undefined && src.totalCapUsd !== null && Number.isFinite(Number(src.totalCapUsd)) && Number(src.totalCapUsd) >= 0;
  const hasSrcReserve =
    src.characterReserveUsd !== undefined &&
    src.characterReserveUsd !== null &&
    Number.isFinite(Number(src.characterReserveUsd)) &&
    Number(src.characterReserveUsd) >= 0;

  const dailyCapUsd =
    unrestrictedEnv && Number.isFinite(envDaily) && envDaily === 0
      ? 0
      : hasSrcDaily
        ? Number(src.dailyCapUsd)
        : Number.isFinite(envDaily) && envDaily >= 0
          ? envDaily
          : DEFAULT_FAMILY_BUDGET.dailyCapUsd;

  const totalCapUsd = hasSrcTotal
    ? Number(src.totalCapUsd)
    : Number.isFinite(envTotal) && envTotal >= 0
      ? envTotal
      : DEFAULT_FAMILY_BUDGET.totalCapUsd;

  const rawReserve =
    unrestrictedEnv && Number.isFinite(envReserve) && envReserve === 0
      ? 0
      : hasSrcReserve
        ? Number(src.characterReserveUsd)
        : Number.isFinite(envReserve) && envReserve >= 0
          ? envReserve
          : DEFAULT_FAMILY_BUDGET.characterReserveUsd;
  const maxAllowedReserve = totalCapUsd > 0 ? totalCapUsd : rawReserve;
  const characterReserveUsd = Math.min(rawReserve, maxAllowedReserve);

  // Per-action limits stay OFF by default on personal family worlds unless explicitly opted in.
  // When FAMILY_WORLD_UNRESTRICTED_FEATURES=true, legacy persisted per-action caps are never enforced.
  const enforcePerActionLimits = unrestrictedEnv ? false : src.enforcePerActionLimits === true;

  const perActionLimits = {};
  for (const [k, defVal] of Object.entries(DEFAULT_FAMILY_BUDGET.perActionLimits)) {
    const n = Number(srcLimits[k]);
    perActionLimits[k] = Number.isFinite(n) && n >= 0 ? Math.floor(n) : defVal;
  }

  return {
    enabled: src.enabled !== false,
    dailyCapUsd: Math.round(dailyCapUsd * 100) / 100,
    totalCapUsd: Math.round(totalCapUsd * 100) / 100,
    characterReserveUsd: Math.round(characterReserveUsd * 100) / 100,
    enforcePerActionLimits,
    perActionLimits,
  };
}

function normalizeFamilyGate(raw, slug = '') {
  const src = raw && typeof raw === 'object' ? raw : {};
  const envSlug = String(process.env.FAMILY_GATE_SLUG || '').trim().toLowerCase();
  const envPass = String(process.env.FAMILY_GATE_PASSWORD || '').trim();
  const envMatches = Boolean(envSlug && slug && envSlug === String(slug).trim().toLowerCase() && envPass);

  const enabled = src.enabled === true || (src.enabled === undefined && envMatches);
  const sessionVersion = Math.max(1, Math.floor(Number(src.sessionVersion) || 1));

  return {
    enabled,
    passwordHash: String(src.passwordHash || '').trim(),
    usesEnvPassword: Boolean(!src.passwordHash && envMatches),
    sessionVersion,
    passwordHint: String(src.passwordHint || '').trim().slice(0, 120),
    welcomeTitle: String(src.welcomeTitle || 'Welcome to Holiday World!').trim().slice(0, 80),
    welcomeSignedBy: String(src.welcomeSignedBy || 'Your Village Host').trim().slice(0, 48),
    featuredCard:
      src.featuredCard && typeof src.featuredCard === 'object'
        ? {
            videoUrl: String(src.featuredCard.videoUrl || '').trim().slice(0, 320),
            posterUrl: String(src.featuredCard.posterUrl || '').trim().slice(0, 320),
            title: String(src.featuredCard.title || '').trim().slice(0, 120),
            subtitle: String(src.featuredCard.subtitle || '').trim().slice(0, 160),
          }
        : null,
    updatedAt: src.updatedAt || null,
    budget: normalizeFamilyBudget(src.budget),
  };
}

function isFamilyGateEnabled(village) {
  if (!village) return false;
  const gate = normalizeFamilyGate(village.familyGate, village.slug);
  return Boolean(gate.enabled && (gate.passwordHash || gate.usesEnvPassword));
}

function verifyVillagePassword(village, candidatePassword) {
  if (!village) return false;
  const gate = normalizeFamilyGate(village.familyGate, village.slug);
  if (!gate.enabled) return false;
  const clean = String(candidatePassword || '').trim();
  if (!clean) return false;

  if (gate.passwordHash) {
    return verifyPasswordHash(clean, gate.passwordHash);
  }
  const envSlug = String(process.env.FAMILY_GATE_SLUG || '').trim().toLowerCase();
  const envPass = String(process.env.FAMILY_GATE_PASSWORD || '').trim();
  if (envSlug && envPass && envSlug === String(village.slug || '').trim().toLowerCase()) {
    return timingSafeEqualStr(clean, envPass);
  }
  return false;
}

function familyCookieName(slug) {
  const safe = String(slug || 'family').toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return `hw_fam_${safe}`;
}

function createSignedFamilySession(slug, sessionVersion = 1, { remember = true } = {}) {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  const ver = Math.max(1, Math.floor(Number(sessionVersion) || 1));
  const ttl = remember ? SESSION_TTL_REMEMBER_MS : SESSION_TTL_EPHEMERAL_MS;
  const exp = Date.now() + ttl;
  const payload = `v1.${cleanSlug}.${ver}.${exp}`;
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifySignedFamilySession(rawCookie, village) {
  if (!rawCookie || !village) return false;
  const gate = normalizeFamilyGate(village.familyGate, village.slug);
  if (!gate.enabled) return false;

  const parts = String(rawCookie).trim().split('.');
  if (parts.length !== 5 || parts[0] !== 'v1') return false;
  const [, cookieSlug, verStr, expStr, sig] = parts;
  const expectedSlug = String(village.slug || '').trim().toLowerCase();
  if (cookieSlug !== expectedSlug) return false;

  const ver = Number(verStr);
  const exp = Number(expStr);
  if (!Number.isFinite(ver) || ver !== gate.sessionVersion) return false;
  if (!Number.isFinite(exp) || exp <= Date.now()) return false;

  const payload = `v1.${cookieSlug}.${verStr}.${expStr}`;
  const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(payload).digest('hex');
  return timingSafeEqualStr(sig, expectedSig);
}

// Public-safe metadata exposed BEFORE unlock (strictly zero private photos, names, or secrets!)
function getPublicGatePreview(village) {
  const gate = normalizeFamilyGate(village?.familyGate, village?.slug);
  return {
    enabled: isFamilyGateEnabled(village),
    hasPassword: Boolean(gate.passwordHash || gate.usesEnvPassword),
    passwordHint: gate.passwordHint || '',
    welcomeTitle: gate.welcomeTitle || 'Welcome to Holiday World!',
    welcomeSignedBy: gate.welcomeSignedBy || 'Your Village Host',
  };
}

// Safe client-facing summary AFTER unlock (never leaks passwordHash or USD budget caps to guests!)
function sanitizeFamilyGateForClient(village, { isAdmin = false } = {}) {
  const gate = normalizeFamilyGate(village?.familyGate, village?.slug);
  const out = {
    enabled: isFamilyGateEnabled(village),
    welcomeTitle: gate.welcomeTitle,
    welcomeSignedBy: gate.welcomeSignedBy,
    passwordHint: gate.passwordHint,
    featuredCard: gate.featuredCard || null,
  };
  if (isAdmin) {
    out.budget = gate.budget;
    out.sessionVersion = gate.sessionVersion;
    out.hasPassword = Boolean(gate.passwordHash || gate.usesEnvPassword);
    out.usesEnvPassword = gate.usesEnvPassword;
    out.updatedAt = gate.updatedAt;
  }
  return out;
}

function sanitizeNextPath(rawNext, fallbackPath) {
  const clean = String(rawNext || '').trim();
  if (!clean || !clean.startsWith('/') || clean.startsWith('//') || clean.includes('\\')) {
    return fallbackPath;
  }
  // Never bounce back into login/API/admin loops
  if (clean.startsWith('/api/') || clean.startsWith('/admin')) {
    return fallbackPath;
  }
  return clean;
}

module.exports = {
  SESSION_TTL_REMEMBER_MS,
  SESSION_TTL_EPHEMERAL_MS,
  DEFAULT_FAMILY_BUDGET,
  hashPassword,
  verifyPasswordHash,
  normalizeFamilyBudget,
  normalizeFamilyGate,
  isFamilyGateEnabled,
  verifyVillagePassword,
  familyCookieName,
  createSignedFamilySession,
  verifySignedFamilySession,
  getPublicGatePreview,
  sanitizeFamilyGateForClient,
  sanitizeNextPath,
};
