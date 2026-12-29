const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const compliance = require('./compliance');
const giftPass = require('./gift-pass');
const familyGate = require('./family-gate');
const scaleMetrics = require('./scale-metrics');

const DATA_DIR = compliance.getDefaultDataDir();
const VILLAGES_DIR = path.join(DATA_DIR, 'villages');
const DEFAULT_SLUG = compliance.getDefaultVillageSlug();

fs.mkdirSync(VILLAGES_DIR, { recursive: true });

const cache = new Map();
const deletedVillageTombstones = new Set();

function generateCapabilityToken() {
  return crypto.randomBytes(18).toString('base64url'); // 144 bits of entropy
}

function timingSafeTokenEqual(a, b) {
  if (!a || !b || typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sanitizeSlug(raw) {
  const clean = String(raw || DEFAULT_SLUG)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return clean || DEFAULT_SLUG;
}

function getVillageDir(slug) {
  const s = sanitizeSlug(slug);
  const dir = path.join(VILLAGES_DIR, s);
  const uploads = path.join(dir, 'uploads');
  fs.mkdirSync(uploads, { recursive: true });
  return { slug: s, dir, uploads, stateFile: path.join(dir, 'state.json') };
}

function formatSlugTitle(slug) {
  return slug
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function defaultFeudStats() {
  return {
    gamesPlayed: 0,
    highTeamScore: null,
    players: {},
    teams: {},
  };
}

function normalizeFeudStats(raw) {
  const base = defaultFeudStats();
  if (!raw || typeof raw !== 'object') return base;
  return {
    gamesPlayed: Number(raw.gamesPlayed) || 0,
    highTeamScore: raw.highTeamScore && typeof raw.highTeamScore === 'object' ? raw.highTeamScore : null,
    players: raw.players && typeof raw.players === 'object' ? raw.players : {},
    teams: raw.teams && typeof raw.teams === 'object' ? raw.teams : {},
  };
}

function normalizeSantaCamera(raw, tier) {
  const isSocial = String(tier || '').toLowerCase() === 'social';
  if (isSocial) {
    return { eligible: false, enabled: false, updatedAt: null };
  }
  const src = raw && typeof raw === 'object' ? raw : {};
  const eligible = Boolean(src.eligible);
  return {
    eligible,
    enabled: eligible ? Boolean(src.enabled) : false,
    updatedAt: src.updatedAt || null,
  };
}

function defaultWelcomeNoteFor() {
  return 'Welcome to Holiday World! Pick a character or create your own, explore the winter village, throw snowballs across phones and TVs, decorate the Community Christmas Tree, and play Holiday Feud or Santa’s Sketch & Guess!';
}

function defaultStateFor(slug, customTitle, customSubtitle, giftMeta = null, options = {}) {
  const isFlagship = slug === DEFAULT_SLUG;
  const resolvedTier = isFlagship ? 'vip' : String(giftMeta?.tier || 'deluxe').toLowerCase();
  const isSocial = resolvedTier === 'social';
  const isProtected =
    options.protected === true ||
    isFlagship ||
    resolvedTier === 'vip';

  const expiresAt =
    options.expiresAt !== undefined
      ? options.expiresAt
      : isSocial && !isProtected
        ? compliance.getSocialExpiresAt()
        : null;

  return {
    slug,
    partyTitle: customTitle || (isFlagship ? 'Holiday World' : formatSlugTitle(slug)),
    partySubtitle: customSubtitle || (isFlagship ? 'Interactive Christmas Village • 2026' : 'Interactive Holiday Village • 2026'),
    welcomeNote: options.welcomeNote !== undefined ? String(options.welcomeNote || '').trim().slice(0, 360) : defaultWelcomeNoteFor(slug),
    activeScene: 'panorama',
    focusDistrict: 0,
    autoDirector: false,
    snowLevel: 'cozy',
    vintageGrain: true,
    createdAt: Date.now(),
    protected: isProtected,
    expiresAt,
    sourcePhotoTtlHours: isSocial ? compliance.getSourcePhotoTtlHours() : null,
    accessTokens: options.accessTokens || null,
    familyGate: familyGate.normalizeFamilyGate(options.familyGate, slug),
    santaCamera: normalizeSantaCamera(options.santaCamera, resolvedTier),
    deletedCharacters: {},
    giftMeta: giftMeta || {
      tier: resolvedTier,
      giftedBy: 'Holiday World Host',
      recipientEmail: '',
      giftCodeUsed: '',
      createdAt: Date.now(),
    },
    giftUsage: giftPass.normalizeGiftUsage(null),
    customDistricts: [],
    posters: [],
    memories: [],
    guestbook: [],
    heirlooms: [],
    crystalKeepsakes: [],
    claimRequests: [],
    recoveryCodes: [],
    snowballStats: { totalThrown: 0, hitsByChar: {}, thrownByChar: {} },
    feudWinners: [],
    feudStats: defaultFeudStats(),
    characters: [],
  };
}

function getVillage(rawSlug) {
  const slug = sanitizeSlug(rawSlug);
  if (cache.has(slug)) return cache.get(slug);

  const { stateFile } = getVillageDir(slug);
  let state;
  try {
    if (fs.existsSync(stateFile)) {
      const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      const isFlagship = slug === DEFAULT_SLUG;
      const tier = isFlagship ? 'vip' : String(parsed.giftMeta?.tier || 'deluxe').toLowerCase();
      const isProtected =
        parsed.protected === true ||
        isFlagship ||
        tier === 'vip';
      state = {
        ...defaultStateFor(slug),
        ...parsed,
        slug,
        welcomeNote:
          parsed.welcomeNote !== undefined
            ? String(parsed.welcomeNote || '').trim().slice(0, 360)
            : defaultWelcomeNoteFor(slug),
        protected: isProtected,
        expiresAt: isProtected ? null : parsed.expiresAt || null,
        sourcePhotoTtlHours:
          parsed.sourcePhotoTtlHours !== undefined
            ? parsed.sourcePhotoTtlHours
            : tier === 'social'
              ? compliance.getSourcePhotoTtlHours()
              : null,
        accessTokens: parsed.accessTokens && typeof parsed.accessTokens === 'object' ? parsed.accessTokens : null,
        familyGate: familyGate.normalizeFamilyGate(parsed.familyGate, slug),
        santaCamera: normalizeSantaCamera(parsed.santaCamera, tier),
        deletedCharacters:
          parsed.deletedCharacters && typeof parsed.deletedCharacters === 'object' ? parsed.deletedCharacters : {},
        giftMeta: {
          tier,
          giftedBy: parsed.giftMeta?.giftedBy || 'Holiday World',
          recipientEmail: parsed.giftMeta?.recipientEmail || '',
          giftCodeUsed: parsed.giftMeta?.giftCodeUsed || '',
          createdAt: parsed.giftMeta?.createdAt || parsed.createdAt || Date.now(),
        },
        giftUsage: giftPass.normalizeGiftUsage(parsed.giftUsage),
        customDistricts: Array.isArray(parsed.customDistricts) ? parsed.customDistricts : [],
        posters: Array.isArray(parsed.posters) ? parsed.posters : [],
        memories: Array.isArray(parsed.memories) ? parsed.memories : [],
        guestbook: Array.isArray(parsed.guestbook) ? parsed.guestbook : [],
        heirlooms: Array.isArray(parsed.heirlooms) ? parsed.heirlooms : [],
        crystalKeepsakes: Array.isArray(parsed.crystalKeepsakes) ? parsed.crystalKeepsakes : [],
        claimRequests: Array.isArray(parsed.claimRequests) ? parsed.claimRequests : [],
        recoveryCodes: Array.isArray(parsed.recoveryCodes) ? parsed.recoveryCodes : [],
        snowballStats: parsed.snowballStats || { totalThrown: 0, hitsByChar: {}, thrownByChar: {} },
        feudWinners: Array.isArray(parsed.feudWinners) ? parsed.feudWinners : [],
        feudStats: normalizeFeudStats(parsed.feudStats),
        characters: Array.isArray(parsed.characters) ? parsed.characters : [],
      };
    } else {
      state = defaultStateFor(slug);
      saveVillageState(slug, state);
    }
  } catch (err) {
    console.error(`Failed loading village ${slug}:`, err.message);
    state = defaultStateFor(slug);
  }

  cache.set(slug, state);
  return state;
}

function villageExists(rawSlug) {
  const slug = sanitizeSlug(rawSlug);
  if (deletedVillageTombstones.has(slug)) return false;
  const stateFile = path.join(VILLAGES_DIR, slug, 'state.json');
  return fs.existsSync(stateFile);
}

function isVillageDeleted(rawSlug) {
  const slug = sanitizeSlug(rawSlug);
  return deletedVillageTombstones.has(slug) || !villageExists(slug);
}

function isCharacterAlive(rawSlug, charId) {
  const slug = sanitizeSlug(rawSlug);
  if (!charId || deletedVillageTombstones.has(slug) || !villageExists(slug)) return false;
  const state = getVillage(slug);
  if (state.deletedCharacters && state.deletedCharacters[charId]) return false;
  return state.characters.some((c) => c.id === charId);
}

function resolveAccessRole(village, token) {
  if (!village) return null;
  const tokens = village.accessTokens;
  if (!tokens || typeof tokens !== 'object') {
    // Legacy pre-token private/flagship village: keep existing links working cleanly!
    return 'legacy';
  }
  const clean = String(token || '').trim();
  if (!clean) return null;
  if (tokens.hostToken && timingSafeTokenEqual(clean, tokens.hostToken)) return 'host';
  if (tokens.guestToken && timingSafeTokenEqual(clean, tokens.guestToken)) return 'guest';
  if (tokens.bookToken && timingSafeTokenEqual(clean, tokens.bookToken)) return 'book';
  return null;
}

function getCharacterOwnerTokens(c) {
  const out = [];
  if (c && typeof c.creatorToken === 'string' && c.creatorToken.trim()) {
    out.push(c.creatorToken.trim());
  }
  if (c && Array.isArray(c.ownerTokens)) {
    for (const t of c.ownerTokens) {
      const clean = typeof t === 'string' ? t.trim() : '';
      if (clean && !out.includes(clean)) out.push(clean);
    }
  }
  return out;
}

function isCharacterOwnedByToken(c, token) {
  const clean = typeof token === 'string' ? token.trim() : '';
  if (!clean || !c) return false;
  return getCharacterOwnerTokens(c).some((t) => timingSafeTokenEqual(clean, t));
}

function sanitizeCharacterForRole(c, { role = 'guest', creatorToken = '', claimRequests = null } = {}) {
  if (!c || typeof c !== 'object') return c;
  const isAdmin = role === 'admin';
  const isHost = role === 'host' || role === 'admin';
  const ownerTokens = getCharacterOwnerTokens(c);
  const isOwner = isCharacterOwnedByToken(c, creatorToken);
  const isClaimed = ownerTokens.length > 0;
  const pendingReq =
    creatorToken && Array.isArray(claimRequests)
      ? claimRequests.find(
          (r) =>
            r &&
            r.charId === c.id &&
            r.status === 'pending' &&
            r.deviceToken &&
            timingSafeTokenEqual(creatorToken, r.deviceToken)
        )
      : null;

  const copy = { ...c };
  // Never leak device/creator tokens to clients
  delete copy.creatorToken;
  delete copy.ownerTokens;

  const hasSources = Boolean((Array.isArray(c.refPhotoUrls) && c.refPhotoUrls.length > 0) || c.guestVideoUrl);
  copy.hasSourcePhotos = hasSources;
  copy.sourcePhotosPurged = Boolean(c.sourcePhotosPurgedAt || !hasSources);
  copy.hasVoiceAudio = Boolean(c.voiceAudioUrl);
  copy.isOwner = isOwner;
  copy.canEdit = Boolean(isHost || isOwner);
  copy.canDelete = Boolean(isHost || isOwner);
  copy.isClaimed = isClaimed;
  copy.claimedDeviceCount = ownerTokens.length;
  copy.claimPendingByMe = Boolean(pendingReq);
  copy.pendingClaimId = pendingReq ? pendingReq.id : null;
  copy.claimStatusForMe = isOwner
    ? 'owned'
    : pendingReq
      ? 'pending'
      : isClaimed
        ? 'claimed-other'
        : 'unclaimed';
  copy.inMemoryHalo = Boolean(c.inMemoryHalo);
  copy.relativeHeightFactor = scaleMetrics.computeRelativeHeightFactor(c);
  copy.scaleAdjust = Number.isFinite(Number(c.scaleAdjust)) ? Number(c.scaleAdjust) : 1;

  // Height details stay private for owner/host editing only — never shown publicly on nameplates!
  if (isHost || isOwner) {
    copy.heightMeta = scaleMetrics.normalizeHeightMeta(c.heightMeta, {
      subjectType: c.subjectType,
      name: c.name,
    });
  } else {
    delete copy.heightMeta;
  }

  // Strip raw private sculpting inputs from ALL non-admin views (host, guest, book, legacy)!
  if (!isAdmin) {
    copy.refPhotoUrls = [];
    copy.guestVideoUrl = null;
    copy.voiceAudioUrl = null;
  }
  return copy;
}

function sanitizeVillageForRole(village, { role = 'guest', creatorToken = '' } = {}) {
  if (!village || typeof village !== 'object') return village;
  const isHost = role === 'host' || role === 'admin';
  const claims = Array.isArray(village.claimRequests) ? village.claimRequests : [];
  const pendingClaimsCount = claims.filter((r) => r && r.status === 'pending').length;

  const out = {
    ...village,
    characters: (village.characters || []).map((c) =>
      sanitizeCharacterForRole(c, { role, creatorToken, claimRequests: claims })
    ),
    memories: (village.memories || []).map((m) => {
      const mc = { ...m };
      const isMemOwner = Boolean(creatorToken && m.creatorToken && timingSafeTokenEqual(creatorToken, m.creatorToken));
      delete mc.creatorToken;
      mc.canDelete = Boolean(isHost || isMemOwner);
      return mc;
    }),
    guestbook: (village.guestbook || []).map((g) => {
      const gc = { ...g };
      const isNoteOwner = Boolean(creatorToken && g.creatorToken && timingSafeTokenEqual(creatorToken, g.creatorToken));
      delete gc.creatorToken;
      gc.canDelete = Boolean(isHost || isNoteOwner);
      return gc;
    }),
    heirlooms: (village.heirlooms || []).map((h) => {
      const hc = { ...h };
      const isHeirloomOwner = Boolean(creatorToken && h.creatorToken && timingSafeTokenEqual(creatorToken, h.creatorToken));
      delete hc.creatorToken;
      hc.canDelete = Boolean(isHost || isHeirloomOwner);
      hc.canReplacePhoto = Boolean(isHost || isHeirloomOwner || (role !== 'book' && h.replaceable && !h.imageUrl));
      hc.inMemoryHalo = Boolean(h.inMemoryHalo);
      return hc;
    }),
    crystalKeepsakes: (village.crystalKeepsakes || []).map((ck) => {
      const kc = { ...ck };
      const isCrystalOwner = Boolean(creatorToken && ck.creatorToken && timingSafeTokenEqual(creatorToken, ck.creatorToken));
      delete kc.creatorToken;
      kc.canDelete = Boolean(isHost || isCrystalOwner);
      return kc;
    }),
    pendingClaimsCount: isHost ? pendingClaimsCount : undefined,
    giftMeta: {
      tier: village.giftMeta?.tier || 'deluxe',
      giftedBy: village.giftMeta?.giftedBy || 'Holiday World',
      createdAt: village.giftMeta?.createdAt || village.createdAt || null,
    },
    familyGate: familyGate.sanitizeFamilyGateForClient(village, { isAdmin: role === 'admin' }),
  };
  if (role !== 'admin' && familyGate.isFamilyGateEnabled(village) && out.giftUsage && typeof out.giftUsage === 'object') {
    const cleanUsage = { ...out.giftUsage };
    delete cleanUsage.estimatedSpendUsd;
    out.giftUsage = cleanUsage;
  }
  // Never leak accessTokens, claim device tokens, recovery codes, email, giftCodeUsed, passwordHash, or tombstone internals in general state/WS payloads
  delete out.accessTokens;
  delete out.deletedCharacters;
  delete out.claimRequests;
  delete out.recoveryCodes;
  return out;
}

function deleteVillageComplete(rawSlug, { allowProtected = false } = {}) {
  const slug = sanitizeSlug(rawSlug);
  if (!slug || slug === DEFAULT_SLUG) return { deleted: false, reason: 'Cannot delete flagship village' };
  const dir = path.join(VILLAGES_DIR, slug);
  if (!fs.existsSync(dir)) return { deleted: false, reason: 'Village not found' };

  const current = getVillage(slug);
  if (!allowProtected && compliance.isProtectedVillage(current)) {
    return { deleted: false, protected: true, reason: 'Village is protected from deletion' };
  }

  let filesDeleted = 0;
  try {
    const uploads = path.join(dir, 'uploads');
    if (fs.existsSync(uploads)) {
      filesDeleted = fs.readdirSync(uploads).length;
    }
  } catch (_) {}

  deletedVillageTombstones.add(slug);
  cache.delete(slug);
  fs.rmSync(dir, { recursive: true, force: true });
  return { deleted: true, slug, filesDeleted };
}

// Backward-compatible alias
function deleteVillage(rawSlug, opts = {}) {
  return deleteVillageComplete(rawSlug, opts);
}

function createVillage({
  name,
  subtitle,
  slug: requestedSlug,
  email = '',
  giftCode = '',
  tier = 'social',
  ensureUnique = true,
  addRandomSuffix = false,
  skipLedgerRecord = false,
  protected: isProtectedOverride = false,
  expiresAt = undefined,
  cameraEligible = false,
}) {
  let baseSlug = sanitizeSlug(requestedSlug || name);
  if (baseSlug === DEFAULT_SLUG && ensureUnique) {
    baseSlug = `${baseSlug}-family`;
  }
  let slug = baseSlug;
  if (addRandomSuffix && !requestedSlug) {
    const token = crypto.randomBytes(3).toString('hex');
    slug = `${baseSlug.slice(0, 32)}-${token}`;
  }
  if (ensureUnique && villageExists(slug)) {
    let suffix = 2;
    while (villageExists(`${slug}-${suffix}`) && suffix < 999) suffix++;
    slug = `${slug}-${suffix}`;
  } else if (!ensureUnique && villageExists(slug)) {
    return getVillage(slug);
  }

  deletedVillageTombstones.delete(slug);
  getVillageDir(slug);
  const resolvedTier = slug === DEFAULT_SLUG ? 'vip' : String(tier || 'social').toLowerCase();
  const giftMeta = {
    tier: resolvedTier,
    giftedBy: 'Holiday World',
    recipientEmail: String(email || '').trim().slice(0, 120),
    giftCodeUsed: String(giftCode || '').trim().toUpperCase().slice(0, 32),
    createdAt: Date.now(),
  };

  const accessTokens = {
    hostToken: generateCapabilityToken(),
    guestToken: generateCapabilityToken(),
    bookToken: generateCapabilityToken(),
  };

  const state = defaultStateFor(
    slug,
    String(name || '').trim().slice(0, 48),
    String(subtitle || '').trim().slice(0, 60),
    giftMeta,
    {
      accessTokens,
      protected: Boolean(isProtectedOverride || resolvedTier === 'vip'),
      expiresAt,
      santaCamera: { eligible: Boolean(cameraEligible && resolvedTier !== 'social'), enabled: false },
    }
  );
  cache.set(slug, state);
  saveVillageState(slug, state);
  if (!skipLedgerRecord && slug !== DEFAULT_SLUG && giftMeta.tier !== 'vip') {
    giftPass.recordVillageCreation(giftMeta.giftCodeUsed);
  }
  return state;
}

function recordGiftUsage(slug, action, count = 1, { skipLedgerSpend = false, customCostUsd = null } = {}) {
  const state = getVillage(slug);
  if (giftPass.isVipVillage(state)) return state.giftUsage;
  state.giftUsage = giftPass.normalizeGiftUsage(state.giftUsage);
  const inc = Math.max(1, Number(count) || 1);
  if (state.giftUsage[action] !== undefined) {
    state.giftUsage[action] += inc;
  }
  const unitCost = customCostUsd !== null ? Number(customCostUsd) || 0 : giftPass.ACTION_COST_USD[action] || 0;
  const deltaUsd = Math.round(unitCost * inc * 10000) / 10000;
  state.giftUsage.estimatedSpendUsd = Math.round((state.giftUsage.estimatedSpendUsd + deltaUsd) * 10000) / 10000;
  saveVillageState(state.slug, state);
  if (!skipLedgerSpend) {
    giftPass.recordDailySpend(deltaUsd, state.giftMeta?.giftCodeUsed || '', {
      tier: giftPass.getVillageTier(state),
      bucket: giftPass.ACTION_BUCKET[action] || 'media',
    });
  }
  return state.giftUsage;
}

function setVillageCameraEligibility(rawSlug, eligible) {
  const state = getVillage(rawSlug);
  const tier = giftPass.getVillageTier(state);
  if (tier === 'social') {
    throw new Error('Santa camera is unavailable on public Social worlds.');
  }
  const nextEligible = Boolean(eligible);
  state.santaCamera = {
    eligible: nextEligible,
    enabled: nextEligible ? Boolean(state.santaCamera?.enabled) : false,
    updatedAt: Date.now(),
  };
  saveVillageState(state.slug, state);
  return state.santaCamera;
}

function setVillageCameraEnabled(rawSlug, enabled) {
  const state = getVillage(rawSlug);
  const tier = giftPass.getVillageTier(state);
  if (tier === 'social') {
    throw new Error('Santa camera is unavailable on public Social worlds.');
  }
  if (!state.santaCamera?.eligible) {
    throw new Error('Santa camera is not enabled for this village.');
  }
  state.santaCamera = {
    eligible: true,
    enabled: Boolean(enabled),
    updatedAt: Date.now(),
  };
  saveVillageState(state.slug, state);
  return state.santaCamera;
}

function listVillages() {
  if (!fs.existsSync(VILLAGES_DIR)) fs.mkdirSync(VILLAGES_DIR, { recursive: true });
  const slugs = fs
    .readdirSync(VILLAGES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((name) => fs.existsSync(path.join(VILLAGES_DIR, name, 'state.json')));

  if (!slugs.includes(DEFAULT_SLUG)) {
    getVillage(DEFAULT_SLUG);
    slugs.unshift(DEFAULT_SLUG);
  }

  return slugs.map((s) => {
    const v = getVillage(s);
    return {
      slug: v.slug,
      partyTitle: v.partyTitle,
      partySubtitle: v.partySubtitle,
      tier: v.giftMeta?.tier || (v.slug === DEFAULT_SLUG ? 'vip' : 'deluxe'),
      protected: compliance.isProtectedVillage(v),
      expiresAt: v.expiresAt || null,
      expired: compliance.isVillageExpired(v),
      hasAccessTokens: Boolean(v.accessTokens),
      familyGateEnabled: familyGate.isFamilyGateEnabled(v),
      familyGate: familyGate.sanitizeFamilyGateForClient(v, { isAdmin: true }),
      santaCamera: v.santaCamera || { eligible: false, enabled: false },
      recipientEmail: v.giftMeta?.recipientEmail || '',
      giftCodeUsed: v.giftMeta?.giftCodeUsed || '',
      guestCount: v.characters.length,
      posterCount: (v.posters || []).length,
      memoryCount: (v.memories || []).length,
      districtCount: 4 + (v.customDistricts?.length || 0),
      giftUsage: giftPass.normalizeGiftUsage(v.giftUsage),
      createdAt: v.createdAt || null,
    };
  });
}

function updateFamilyGate(rawSlug, patch = {}) {
  const slug = sanitizeSlug(rawSlug);
  const state = getVillage(slug);
  const current = familyGate.normalizeFamilyGate(state.familyGate, slug);
  const mergedBudgetInput = patch.budget
    ? {
        ...current.budget,
        ...patch.budget,
        perActionLimits: {
          ...(current.budget?.perActionLimits || {}),
          ...(patch.budget?.perActionLimits || {}),
        },
      }
    : current.budget;
  const next = {
    ...current,
    budget: familyGate.normalizeFamilyBudget(mergedBudgetInput),
    updatedAt: Date.now(),
  };

  let bumpSessionVersion = false;
  if (patch.enabled !== undefined) {
    next.enabled = Boolean(patch.enabled);
    if (!next.enabled) bumpSessionVersion = true;
  }
  if (patch.newPassword !== undefined && String(patch.newPassword).trim() !== '') {
    next.passwordHash = familyGate.hashPassword(patch.newPassword);
    next.usesEnvPassword = false;
    bumpSessionVersion = true;
  }
  if (patch.revokeAllSessions === true) {
    bumpSessionVersion = true;
  }
  if (bumpSessionVersion) {
    next.sessionVersion = (Number(current.sessionVersion) || 1) + 1;
  }
  if (patch.passwordHint !== undefined) {
    next.passwordHint = String(patch.passwordHint || '').trim().slice(0, 120);
  }
  if (patch.welcomeTitle !== undefined) {
    const t = String(patch.welcomeTitle || '').trim().slice(0, 80);
    if (t) next.welcomeTitle = t;
  }
  if (patch.welcomeSignedBy !== undefined) {
    const s = String(patch.welcomeSignedBy || '').trim().slice(0, 48);
    if (s) next.welcomeSignedBy = s;
  }
  if (patch.featuredCard !== undefined) {
    next.featuredCard =
      patch.featuredCard && typeof patch.featuredCard === 'object'
        ? {
            videoUrl: String(patch.featuredCard.videoUrl || '').trim().slice(0, 320),
            posterUrl: String(patch.featuredCard.posterUrl || '').trim().slice(0, 320),
            title: String(patch.featuredCard.title || '').trim().slice(0, 120),
            subtitle: String(patch.featuredCard.subtitle || '').trim().slice(0, 160),
          }
        : null;
  }

  state.familyGate = next;
  saveVillageState(slug, state);
  return familyGate.sanitizeFamilyGateForClient(state, { isAdmin: true });
}

function saveVillageState(slug, state) {
  const cleanSlug = sanitizeSlug(slug);
  if (deletedVillageTombstones.has(cleanSlug)) return;
  const { stateFile } = getVillageDir(cleanSlug);
  try {
    const tmp = `${stateFile}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, stateFile);
  } catch (err) {
    console.error(`Failed saving village ${cleanSlug}:`, err.message);
  }
}

function replaceVillageState(rawSlug, nextState) {
  const slug = sanitizeSlug(rawSlug);
  deletedVillageTombstones.delete(slug);
  getVillageDir(slug);
  const full = { ...defaultStateFor(slug), ...nextState, slug };
  cache.set(slug, full);
  saveVillageState(slug, full);
  return full;
}

function updateStageSettings(slug, patch) {
  const state = getVillage(slug);
  const allowed = ['partyTitle', 'partySubtitle', 'welcomeNote', 'activeScene', 'focusDistrict', 'autoDirector', 'snowLevel', 'vintageGrain'];
  for (const key of allowed) {
    if (patch[key] !== undefined) {
      state[key] = key === 'welcomeNote' ? String(patch[key] || '').trim().slice(0, 360) : patch[key];
    }
  }
  saveVillageState(state.slug, state);
  return state;
}

function addCustomDistrict(slug, district) {
  const state = getVillage(slug);
  state.customDistricts.push(district);
  saveVillageState(state.slug, state);
  return district;
}

function updateCustomDistrict(slug, districtId, patch) {
  const state = getVillage(slug);
  const idx = (state.customDistricts || []).findIndex((d) => d.id === districtId);
  if (idx === -1) return null;
  state.customDistricts[idx] = { ...state.customDistricts[idx], ...patch, updatedAt: Date.now() };
  saveVillageState(state.slug, state);
  return state.customDistricts[idx];
}

function addPoster(slug, poster) {
  const state = getVillage(slug);
  state.posters.unshift(poster);
  if (state.posters.length > 20) state.posters.length = 20;
  saveVillageState(state.slug, state);
  return poster;
}

function updatePoster(slug, posterId, patch) {
  const state = getVillage(slug);
  const idx = (state.posters || []).findIndex((p) => p.id === posterId);
  if (idx === -1) return null;
  state.posters[idx] = { ...state.posters[idx], ...patch, updatedAt: Date.now() };
  saveVillageState(state.slug, state);
  return state.posters[idx];
}

function removePoster(slug, posterId) {
  const state = getVillage(slug);
  const target = (state.posters || []).find((p) => p.id === posterId);
  if (!target) return null;
  state.posters = (state.posters || []).filter((p) => p.id !== posterId);
  saveVillageState(state.slug, state);
  return target;
}

function addMemory(slug, memory) {
  const state = getVillage(slug);
  if (!Array.isArray(state.memories)) state.memories = [];
  state.memories.unshift(memory);
  if (state.memories.length > 120) state.memories.length = 120;
  saveVillageState(state.slug, state);
  return memory;
}

function getMemory(slug, memoryId) {
  const state = getVillage(slug);
  return (state.memories || []).find((m) => m.id === memoryId) || null;
}

function removeMemory(slug, memoryId) {
  const state = getVillage(slug);
  if (!Array.isArray(state.memories)) return null;
  const target = state.memories.find((m) => m.id === memoryId);
  if (!target) return null;
  state.memories = state.memories.filter((m) => m.id !== memoryId);
  saveVillageState(state.slug, state);
  return target;
}

function addGuestbookEntry(slug, entry) {
  const state = getVillage(slug);
  if (!Array.isArray(state.guestbook)) state.guestbook = [];
  state.guestbook.unshift(entry);
  if (state.guestbook.length > 150) state.guestbook.length = 150;
  saveVillageState(state.slug, state);
  return entry;
}

function getGuestbookEntry(slug, entryId) {
  const state = getVillage(slug);
  return (state.guestbook || []).find((g) => g.id === entryId) || null;
}

function removeGuestbookEntry(slug, entryId) {
  const state = getVillage(slug);
  if (!Array.isArray(state.guestbook)) return null;
  const target = state.guestbook.find((g) => g.id === entryId);
  if (!target) return null;
  state.guestbook = state.guestbook.filter((g) => g.id !== entryId);
  saveVillageState(state.slug, state);
  return target;
}

function addHeirloom(slug, entry) {
  const state = getVillage(slug);
  if (!Array.isArray(state.heirlooms)) state.heirlooms = [];
  const existingIdx = state.heirlooms.findIndex((h) => h.id === entry.id);
  if (existingIdx !== -1) {
    state.heirlooms[existingIdx] = { ...state.heirlooms[existingIdx], ...entry, updatedAt: Date.now() };
  } else {
    state.heirlooms.unshift(entry);
    if (state.heirlooms.length > 80) state.heirlooms.length = 80;
  }
  saveVillageState(state.slug, state);
  return existingIdx !== -1 ? state.heirlooms[existingIdx] : entry;
}

function getHeirloom(slug, heirloomId) {
  const state = getVillage(slug);
  return (state.heirlooms || []).find((h) => h.id === heirloomId) || null;
}

function updateHeirloom(slug, heirloomId, patch) {
  const state = getVillage(slug);
  if (!Array.isArray(state.heirlooms)) return null;
  const idx = state.heirlooms.findIndex((h) => h.id === heirloomId);
  if (idx === -1) return null;
  state.heirlooms[idx] = { ...state.heirlooms[idx], ...patch, updatedAt: Date.now() };
  saveVillageState(state.slug, state);
  return state.heirlooms[idx];
}

function lightHeirloomCandle(slug, heirloomId) {
  const state = getVillage(slug);
  if (!Array.isArray(state.heirlooms)) return null;
  const idx = state.heirlooms.findIndex((h) => h.id === heirloomId);
  if (idx === -1) return null;
  state.heirlooms[idx].candles = (Number(state.heirlooms[idx].candles) || 0) + 1;
  state.heirlooms[idx].lastCandleAt = Date.now();
  saveVillageState(state.slug, state);
  return state.heirlooms[idx];
}

function removeHeirloom(slug, heirloomId) {
  const state = getVillage(slug);
  if (!Array.isArray(state.heirlooms)) return null;
  const target = state.heirlooms.find((h) => h.id === heirloomId);
  if (!target) return null;
  state.heirlooms = state.heirlooms.filter((h) => h.id !== heirloomId);
  saveVillageState(state.slug, state);
  return target;
}

function addCrystalKeepsake(slug, entry) {
  const state = getVillage(slug);
  if (!Array.isArray(state.crystalKeepsakes)) state.crystalKeepsakes = [];
  state.crystalKeepsakes.unshift(entry);
  if (state.crystalKeepsakes.length > 60) state.crystalKeepsakes.length = 60;
  saveVillageState(state.slug, state);
  return entry;
}

function getCrystalKeepsake(slug, crystalId) {
  const state = getVillage(slug);
  return (state.crystalKeepsakes || []).find((c) => c.id === crystalId) || null;
}

function removeCrystalKeepsake(slug, crystalId) {
  const state = getVillage(slug);
  if (!Array.isArray(state.crystalKeepsakes)) return null;
  const target = state.crystalKeepsakes.find((c) => c.id === crystalId);
  if (!target) return null;
  state.crystalKeepsakes = state.crystalKeepsakes.filter((c) => c.id !== crystalId);
  saveVillageState(state.slug, state);
  return target;
}

function recordSnowball(slug, fromId, targetId) {
  const state = getVillage(slug);
  if (!state.snowballStats || typeof state.snowballStats !== 'object') {
    state.snowballStats = { totalThrown: 0, thrownByChar: {}, hitsByChar: {} };
  }
  if (!state.snowballStats.thrownByChar || typeof state.snowballStats.thrownByChar !== 'object') {
    state.snowballStats.thrownByChar = {};
  }
  if (!state.snowballStats.hitsByChar || typeof state.snowballStats.hitsByChar !== 'object') {
    state.snowballStats.hitsByChar = {};
  }
  state.snowballStats.totalThrown = (state.snowballStats.totalThrown || 0) + 1;
  if (fromId) {
    state.snowballStats.thrownByChar[fromId] = (state.snowballStats.thrownByChar[fromId] || 0) + 1;
  }
  if (targetId) {
    state.snowballStats.hitsByChar[targetId] = (state.snowballStats.hitsByChar[targetId] || 0) + 1;
  }
  saveVillageState(state.slug, state);
  return state.snowballStats;
}

function addCharacter(slug, character) {
  const state = getVillage(slug);
  state.characters.push(character);
  saveVillageState(state.slug, state);
  return character;
}

function getCharacter(slug, id) {
  if (!villageExists(slug)) return null;
  return getVillage(slug).characters.find((c) => c.id === id) || null;
}

function updateCharacter(slug, id, patch) {
  if (!isCharacterAlive(slug, id)) return null;
  const state = getVillage(slug);
  const char = state.characters.find((c) => c.id === id);
  if (!char) return null;
  Object.assign(char, patch, { updatedAt: Date.now() });
  saveVillageState(state.slug, state);
  return char;
}

// Collect ONLY upload filenames belonging strictly to one character (never shared group posters/movies/districts!)
const CHARACTER_OWNED_PREFIXES = ['ref-', 'guestvid-', 'voice-', 'aivoice-', 'char-', 'pose-', 'talking-', 'living-', 'reel-', 'toy3d-', 'model-'];

function collectCharacterFilenames(char, slug) {
  const mediaPrefix = `/media/${sanitizeSlug(slug)}/`;
  const files = new Set();

  function addUrl(u) {
    if (typeof u !== 'string' || !u.startsWith(mediaPrefix)) return;
    const fname = path.basename(u);
    if (CHARACTER_OWNED_PREFIXES.some((p) => fname.startsWith(p))) {
      files.add(fname);
    }
  }

  for (const u of char.refPhotoUrls || []) addUrl(u);
  addUrl(char.guestVideoUrl);
  addUrl(char.voiceAudioUrl);
  addUrl(char.baseHeroUrl);
  addUrl(char.heroUrl);
  addUrl(char.hiResHeroUrl);
  addUrl(char.talkingVideoUrl);
  addUrl(char.livingVideoUrl);
  addUrl(char.model3dUrl);

  for (const v of Object.values(char.frames || {})) addUrl(v);
  for (const r of char.socialReels || []) addUrl(r?.url);
  for (const w of Object.values(char.wardrobe || {})) {
    if (!w || typeof w !== 'object') continue;
    addUrl(w.heroUrl);
    addUrl(w.hiResHeroUrl);
    for (const fv of Object.values(w.frames || {})) addUrl(fv);
  }

  return Array.from(files);
}

function removeCharacter(slug, id) {
  const result = removeCharacterWithFiles(slug, id);
  return result ? result.removed : null;
}

function removeCharacterWithFiles(rawSlug, id) {
  const slug = sanitizeSlug(rawSlug);
  const state = getVillage(slug);
  const idx = state.characters.findIndex((c) => c.id === id);
  if (idx === -1) return null;
  const [removed] = state.characters.splice(idx, 1);
  if (Array.isArray(state.claimRequests)) {
    state.claimRequests = state.claimRequests.filter((r) => r && r.charId !== id);
  }
  if (!state.deletedCharacters || typeof state.deletedCharacters !== 'object') {
    state.deletedCharacters = {};
  }
  state.deletedCharacters[id] = Date.now();
  saveVillageState(slug, state);

  // Unlink all character-owned files on disk while preserving shared group posters/movies!
  const { uploads } = getVillageDir(slug);
  const candidates = collectCharacterFilenames(removed, slug);
  // Also catch any orphaned prefix files for this charId (e.g. pose-<id>-*, ref-<id>-*)
  try {
    if (fs.existsSync(uploads)) {
      for (const f of fs.readdirSync(uploads)) {
        if (CHARACTER_OWNED_PREFIXES.some((p) => f.startsWith(`${p}${id}-`) || f.startsWith(`${p}${id}.`))) {
          if (!candidates.includes(f)) candidates.push(f);
        }
      }
    }
  } catch (_) {}

  const deletedFiles = [];
  for (const fname of candidates) {
    const full = path.join(uploads, path.basename(fname));
    try {
      if (fs.existsSync(full)) {
        fs.unlinkSync(full);
        deletedFiles.push(fname);
      }
    } catch (_) {}
  }

  return { removed, deletedFiles };
}

/**
 * Purge raw source sculpting photos/videos (ref-*, guestvid-*) for a character while preserving
 * all sculpted miniatures (2K hiResHeroUrl/heroUrl, poses, wardrobe, videos, Reels, 3D models).
 * Remixes continue working cleanly by falling back to hiResHeroUrl/heroUrl!
 */
function purgeSourcePhotosForCharacter(rawSlug, charId) {
  const slug = sanitizeSlug(rawSlug);
  if (!villageExists(slug)) return null;
  const state = getVillage(slug);
  const char = state.characters.find((c) => c.id === charId);
  if (!char) return null;

  const { uploads } = getVillageDir(slug);
  const mediaPrefix = `/media/${slug}/`;
  const toDelete = new Set();

  for (const u of char.refPhotoUrls || []) {
    if (typeof u === 'string' && u.startsWith(mediaPrefix)) {
      const f = path.basename(u);
      if (f.startsWith('ref-')) toDelete.add(f);
    }
  }
  if (typeof char.guestVideoUrl === 'string' && char.guestVideoUrl.startsWith(mediaPrefix)) {
    const f = path.basename(char.guestVideoUrl);
    if (f.startsWith('guestvid-')) toDelete.add(f);
  }
  // Sweep any matching ref-<charId>-* or guestvid-<charId>.* files on disk
  try {
    if (fs.existsSync(uploads)) {
      for (const f of fs.readdirSync(uploads)) {
        if (f.startsWith(`ref-${charId}-`) || f.startsWith(`guestvid-${charId}.`)) {
          toDelete.add(f);
        }
      }
    }
  } catch (_) {}

  const deletedFiles = [];
  for (const fname of toDelete) {
    const full = path.join(uploads, path.basename(fname));
    try {
      if (fs.existsSync(full)) {
        fs.unlinkSync(full);
        deletedFiles.push(fname);
      }
    } catch (_) {}
  }

  char.refPhotoUrls = [];
  char.guestVideoUrl = null;
  char.sourcePhotosPurgedAt = Date.now();
  char.updatedAt = Date.now();
  saveVillageState(slug, state);
  return { character: char, deletedFiles };
}

function purgeExpiredSourcePhotos({ nowMs = Date.now(), slugFilter = null, dryRun = false } = {}) {
  const purgedCharacters = [];
  let filesDeleted = 0;

  if (!fs.existsSync(VILLAGES_DIR)) return { purgedCharacters, filesDeleted };
  const slugs = slugFilter
    ? [sanitizeSlug(slugFilter)]
    : fs.readdirSync(VILLAGES_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

  for (const s of slugs) {
    if (!villageExists(s)) continue;
    const v = getVillage(s);
    // Protect existing family / flagship / VIP worlds from automated source-photo purges!
    if (compliance.isProtectedVillage(v)) continue;
    const ttlHours = Number(v.sourcePhotoTtlHours || compliance.getSourcePhotoTtlHours());
    const ttlMs = ttlHours * 60 * 60 * 1000;

    for (const c of v.characters || []) {
      const hasRaw = (c.refPhotoUrls && c.refPhotoUrls.length > 0) || Boolean(c.guestVideoUrl);
      if (!hasRaw) continue;
      const ageMs = nowMs - (Number(c.createdAt) || 0);
      if (ageMs >= ttlMs) {
        if (dryRun) {
          purgedCharacters.push({ slug: s, charId: c.id, wouldPurge: (c.refPhotoUrls || []).length + (c.guestVideoUrl ? 1 : 0) });
        } else {
          const res = purgeSourcePhotosForCharacter(s, c.id);
          if (res) {
            purgedCharacters.push({ slug: s, charId: c.id, deletedFiles: res.deletedFiles });
            filesDeleted += res.deletedFiles.length;
          }
        }
      }
    }
  }
  return { purgedCharacters, filesDeleted };
}

/**
 * Retention & Expiry Cleanup Runner:
 * - Strictly DISABLED by default (`ENABLE_RETENTION_CLEANUP=false`).
 * - Pass `forceRun: true` ONLY in tests against disposable local fixtures!
 * - NEVER deletes or modifies `protected` / `vip` / `deluxe` / flagship villages!
 */
function runRetentionCleanup({ nowMs = Date.now(), forceRun = false, dryRun = false } = {}) {
  if (!forceRun && !compliance.isRetentionCleanupEnabled()) {
    return {
      skipped: true,
      reason: 'ENABLE_RETENTION_CLEANUP is false (production cleanup disabled)',
      expiredVillagesDeleted: [],
      protectedVillagesSkipped: [],
      sourcePhotoCharactersPurged: [],
      filesDeleted: 0,
    };
  }

  const expiredVillagesDeleted = [];
  const protectedVillagesSkipped = [];
  let filesDeleted = 0;

  if (fs.existsSync(VILLAGES_DIR)) {
    const dirs = fs.readdirSync(VILLAGES_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    for (const s of dirs) {
      if (!villageExists(s)) continue;
      const v = getVillage(s);
      if (compliance.isProtectedVillage(v)) {
        protectedVillagesSkipped.push(s);
        continue;
      }
      if (compliance.isVillageExpired(v, nowMs)) {
        if (dryRun) {
          expiredVillagesDeleted.push({ slug: s, expiresAt: v.expiresAt, dryRun: true });
        } else {
          const del = deleteVillageComplete(s, { allowProtected: false });
          if (del.deleted) {
            expiredVillagesDeleted.push({ slug: s, expiresAt: v.expiresAt, filesDeleted: del.filesDeleted });
            filesDeleted += del.filesDeleted || 0;
          }
        }
      }
    }
  }

  const sourceRes = purgeExpiredSourcePhotos({ nowMs, dryRun });
  filesDeleted += sourceRes.filesDeleted;

  return {
    skipped: false,
    dryRun: Boolean(dryRun),
    expiredVillagesDeleted,
    protectedVillagesSkipped,
    sourcePhotoCharactersPurged: sourceRes.purgedCharacters,
    filesDeleted,
  };
}

function recordFeudWinner(slug, entry) {
  const state = getVillage(slug);
  if (!Array.isArray(state.feudWinners)) state.feudWinners = [];
  state.feudWinners.unshift({ ...entry, at: Date.now() });
  if (state.feudWinners.length > 20) state.feudWinners.length = 20;
  saveVillageState(state.slug, state);
  return state.feudWinners;
}

function ensurePlayerStatRecord(stats, player) {
  const key = player?.charId || player?.id;
  if (!key) return null;
  if (!stats.players[key]) {
    stats.players[key] = {
      charId: key,
      name: String(player.name || 'Player').slice(0, 28),
      heroUrl: player.heroUrl || null,
      subjectType: player.subjectType || 'person',
      gamesPlayed: 0,
      gamesWon: 0,
      buzzesWon: 0,
      answersHit: 0,
      topAnswers: 0,
      steals: 0,
      strikes: 0,
      pointsContributed: 0,
      fastMoneyBest: 0,
      lastPlayedAt: Date.now(),
    };
  }
  const rec = stats.players[key];
  if (player.name) rec.name = String(player.name).slice(0, 28);
  if (player.heroUrl) rec.heroUrl = player.heroUrl;
  if (player.subjectType) rec.subjectType = player.subjectType;
  rec.lastPlayedAt = Date.now();
  return rec;
}

function recordFeudPlayerStat(slug, player, deltas = {}) {
  const state = getVillage(slug);
  state.feudStats = normalizeFeudStats(state.feudStats);
  const rec = ensurePlayerStatRecord(state.feudStats, player);
  if (!rec) return null;

  const incKeys = ['gamesPlayed', 'gamesWon', 'buzzesWon', 'answersHit', 'topAnswers', 'steals', 'strikes', 'pointsContributed'];
  for (const k of incKeys) {
    if (deltas[k]) rec[k] = (rec[k] || 0) + Number(deltas[k]);
  }
  if (deltas.fastMoneyScore !== undefined && deltas.fastMoneyScore !== null) {
    const fmPts = Math.max(0, Number(deltas.fastMoneyScore) || 0);
    if (fmPts > (rec.fastMoneyBest || 0)) rec.fastMoneyBest = fmPts;
  }
  saveVillageState(state.slug, state);
  return rec;
}

function recordFeudMatchComplete(slug, { teams = [], winnerId = null, fastMoneyScore = null, wonGrandPrize = false, mvp = null }) {
  const state = getVillage(slug);
  state.feudStats = normalizeFeudStats(state.feudStats);
  const stats = state.feudStats;
  stats.gamesPlayed = (stats.gamesPlayed || 0) + 1;

  for (const t of teams) {
    const isWin = t.id === winnerId;
    const teamKey = String(t.name || t.id).trim().toLowerCase().replace(/\s+/g, ' ');
    if (!stats.teams[teamKey]) {
      stats.teams[teamKey] = {
        name: t.name,
        emoji: t.emoji || '🎯',
        gamesPlayed: 0,
        wins: 0,
        bestScore: 0,
        totalPoints: 0,
        lastPlayedAt: Date.now(),
      };
    }
    const trec = stats.teams[teamKey];
    trec.name = t.name;
    trec.emoji = t.emoji || trec.emoji;
    trec.gamesPlayed += 1;
    if (isWin) trec.wins += 1;
    trec.totalPoints += Number(t.score) || 0;
    if ((Number(t.score) || 0) > trec.bestScore) trec.bestScore = Number(t.score) || 0;
    trec.lastPlayedAt = Date.now();

    if (!stats.highTeamScore || (Number(t.score) || 0) > (stats.highTeamScore.score || 0)) {
      stats.highTeamScore = { teamName: t.name, score: Number(t.score) || 0, at: Date.now() };
    }

    for (const m of t.members || []) {
      if (!m.charId) continue;
      const liveChar = state.characters.find((c) => c.id === m.charId);
      const rec = ensurePlayerStatRecord(stats, {
        charId: m.charId,
        name: liveChar?.name || m.name,
        heroUrl: (liveChar?.frames && liveChar.frames.idle) || liveChar?.heroUrl || m.heroUrl || null,
        subjectType: liveChar?.subjectType || m.subjectType || 'person',
      });
      if (rec) {
        rec.gamesPlayed += 1;
        if (isWin) rec.gamesWon += 1;
      }
    }
  }

  const isTie = !winnerId;
  const winner = isTie ? null : teams.find((t) => t.id === winnerId) || null;
  const loser = winner ? teams.find((t) => t.id !== winner.id) || null : null;
  if (winner) {
    if (!Array.isArray(state.feudWinners)) state.feudWinners = [];
    state.feudWinners.unshift({
      teamName: winner.name,
      score: Number(winner.score) || 0,
      opponentName: loser?.name || null,
      opponentScore: loser ? Number(loser.score) || 0 : null,
      fastMoneyScore,
      wonGrandPrize: Boolean(wonGrandPrize),
      members: (winner.members || []).map((m) => m.name),
      mvp: mvp ? { charId: mvp.charId, name: mvp.name, points: mvp.pointsContributed, hits: mvp.answersHit, steals: mvp.steals } : null,
      at: Date.now(),
    });
    if (state.feudWinners.length > 20) state.feudWinners.length = 20;
  }

  saveVillageState(state.slug, state);
  return getFeudLeaderboard(slug);
}

function getFeudLeaderboard(slug) {
  const state = getVillage(slug);
  const stats = normalizeFeudStats(state.feudStats);

  const players = Object.values(stats.players || {})
    .map((p) => {
      const live = state.characters.find((c) => c.id === p.charId);
      return {
        ...p,
        name: live?.name || p.name,
        heroUrl: (live?.frames && live.frames.idle) || live?.heroUrl || p.heroUrl || null,
        subjectType: live?.subjectType || p.subjectType || 'person',
      };
    })
    .sort((a, b) => {
      if ((b.pointsContributed || 0) !== (a.pointsContributed || 0)) {
        return (b.pointsContributed || 0) - (a.pointsContributed || 0);
      }
      if ((b.gamesWon || 0) !== (a.gamesWon || 0)) return (b.gamesWon || 0) - (a.gamesWon || 0);
      if ((b.answersHit || 0) !== (a.answersHit || 0)) return (b.answersHit || 0) - (a.answersHit || 0);
      return (b.buzzesWon || 0) - (a.buzzesWon || 0);
    });

  const teams = Object.values(stats.teams || {})
    .map((t) => ({
      ...t,
      losses: Math.max(0, (t.gamesPlayed || 0) - (t.wins || 0)),
    }))
    .sort((a, b) => {
      if ((b.wins || 0) !== (a.wins || 0)) return (b.wins || 0) - (a.wins || 0);
      return (b.bestScore || 0) - (a.bestScore || 0);
    });

  return {
    gamesPlayed: stats.gamesPlayed || 0,
    highTeamScore: stats.highTeamScore || null,
    players: players.slice(0, 12),
    teams: teams.slice(0, 8),
    recentWinners: (state.feudWinners || []).slice(0, 6),
  };
}

function cloneFamilyVillage({
  sourceSlug = DEFAULT_SLUG,
  targetSlug = 'holiday-village-copy',
  partyTitle = 'Holiday Village',
  partySubtitle = 'Interactive Holiday Village • 2026',
  characterNames = [],
  posterIds = null,
  overwrite = false,
}) {
  const srcSlug = sanitizeSlug(sourceSlug);
  const dstSlug = sanitizeSlug(targetSlug);
  if (dstSlug === DEFAULT_SLUG) throw new Error('Cannot overwrite flagship village');
  if (!villageExists(srcSlug) && srcSlug !== DEFAULT_SLUG) throw new Error(`Source village ${srcSlug} not found`);

  if (overwrite && villageExists(dstSlug)) {
    deleteVillageComplete(dstSlug, { allowProtected: true });
  }

  deletedVillageTombstones.delete(dstSlug);
  const src = getVillage(srcSlug);
  const srcUploads = getVillageDir(srcSlug).uploads;
  const { uploads: dstUploads } = getVillageDir(dstSlug);

  const srcPrefix = `/media/${srcSlug}/`;
  const dstPrefix = `/media/${dstSlug}/`;
  const copiedFiles = new Set();

  function copyAndRewriteUrl(val) {
    if (typeof val !== 'string' || !val.startsWith(srcPrefix)) return val;
    const fname = path.basename(val);
    if (!copiedFiles.has(fname)) {
      const from = path.join(srcUploads, fname);
      const to = path.join(dstUploads, fname);
      if (fs.existsSync(from)) {
        fs.copyFileSync(from, to);
        copiedFiles.add(fname);
      }
    }
    return `${dstPrefix}${fname}`;
  }

  function deepRewrite(node) {
    if (typeof node === 'string') return copyAndRewriteUrl(node);
    if (Array.isArray(node)) return node.map(deepRewrite);
    if (node && typeof node === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(node)) out[k] = deepRewrite(v);
      return out;
    }
    return node;
  }

  const wantedNames = new Set((characterNames || []).map((n) => String(n).trim().toLowerCase()).filter(Boolean));
  const selectedChars = (src.characters || []).filter((c) =>
    wantedNames.size ? wantedNames.has(String(c.name || '').trim().toLowerCase()) : true
  );

  const clonedChars = selectedChars.map((orig) => deepRewrite(orig));

  const allowedNames = new Set(clonedChars.map((c) => String(c.name || '').trim().toLowerCase()));
  const wantedPosterIds = Array.isArray(posterIds) && posterIds.length ? new Set(posterIds) : null;
  const selectedPosters = (src.posters || []).filter((p) => {
    if (wantedPosterIds) return wantedPosterIds.has(p.id);
    const cast = Array.isArray(p.castNames) ? p.castNames : [];
    return cast.length > 0 && cast.every((n) => allowedNames.has(String(n).trim().toLowerCase()));
  });
  const clonedPosters = selectedPosters.map((p) => deepRewrite(p));

  const state = defaultStateFor(
    dstSlug,
    partyTitle,
    partySubtitle,
    {
      tier: 'vip',
      giftedBy: 'Holiday World Host',
      recipientEmail: '',
      giftCodeUsed: 'HOST-VIP',
      createdAt: Date.now(),
    },
    { protected: true, expiresAt: null }
  );
  state.characters = clonedChars;
  state.posters = clonedPosters;
  cache.set(dstSlug, state);
  saveVillageState(dstSlug, state);
  return {
    state,
    copiedCharacters: clonedChars.length,
    copiedPosters: clonedPosters.length,
    copiedFiles: copiedFiles.size,
  };
}

// =========================================================================
// Character Claiming, Multi-Device Ownership & Device Recovery (Persistent)
// =========================================================================
function sanitizeClaimRequestForHost(reqObj) {
  if (!reqObj || typeof reqObj !== 'object') return null;
  const copy = { ...reqObj };
  // Keep an opaque 6-char device fingerprint for host visibility; never expose raw secret token!
  copy.deviceTag = reqObj.deviceToken
    ? crypto.createHash('sha256').update(reqObj.deviceToken).digest('hex').slice(0, 6).toUpperCase()
    : 'UNKNOWN';
  delete copy.deviceToken;
  return copy;
}

function submitCharacterClaim(rawSlug, { charId, deviceToken, requesterLabel = '', relation = 'self' }) {
  const slug = sanitizeSlug(rawSlug);
  const state = getVillage(slug);
  const char = state.characters.find((c) => c.id === charId);
  if (!char) return { ok: false, status: 404, error: 'Character not found.' };
  const cleanToken = String(deviceToken || '').trim();
  if (!cleanToken) return { ok: false, status: 400, error: 'Missing device token.' };

  if (isCharacterOwnedByToken(char, cleanToken)) {
    return { ok: true, alreadyOwned: true, char };
  }

  if (!Array.isArray(state.claimRequests)) state.claimRequests = [];
  const existingPending = state.claimRequests.find(
    (r) => r && r.charId === charId && r.status === 'pending' && r.deviceToken && timingSafeTokenEqual(r.deviceToken, cleanToken)
  );
  if (existingPending) {
    return {
      ok: true,
      duplicate: true,
      request: sanitizeClaimRequestForHost(existingPending),
      alreadyClaimedByOther: getCharacterOwnerTokens(char).length > 0,
    };
  }

  const allowedRelations = new Set(['self', 'child', 'pet', 'device-recovery']);
  const rel = allowedRelations.has(String(relation)) ? String(relation) : 'self';
  const reqRecord = {
    id: `clm-${crypto.randomBytes(5).toString('hex')}`,
    charId: char.id,
    charName: char.name,
    subjectType: char.subjectType || 'person',
    heroUrl: (char.frames && char.frames.idle) || char.heroUrl || null,
    deviceToken: cleanToken,
    requesterLabel: String(requesterLabel || '').trim().slice(0, 48),
    relation: rel,
    alreadyClaimedByOther: getCharacterOwnerTokens(char).length > 0,
    status: 'pending',
    createdAt: Date.now(),
    resolvedAt: null,
    resolvedBy: null,
  };
  state.claimRequests.unshift(reqRecord);
  if (state.claimRequests.length > 160) state.claimRequests.length = 160;
  saveVillageState(slug, state);
  return {
    ok: true,
    alreadyOwned: false,
    alreadyClaimedByOther: reqRecord.alreadyClaimedByOther,
    request: sanitizeClaimRequestForHost(reqRecord),
  };
}

function resolveCharacterClaim(rawSlug, requestId, { action = 'approve', resolvedBy = 'Host', claimedByLabel = '' } = {}) {
  const slug = sanitizeSlug(rawSlug);
  const state = getVillage(slug);
  if (!Array.isArray(state.claimRequests)) state.claimRequests = [];
  const rec = state.claimRequests.find((r) => r && r.id === requestId);
  if (!rec) return { ok: false, status: 404, error: 'Claim request not found.' };

  const char = state.characters.find((c) => c.id === rec.charId);
  if (!char && action !== 'decline') {
    rec.status = 'declined';
    rec.resolvedAt = Date.now();
    saveVillageState(slug, state);
    return { ok: false, status: 404, error: 'Character no longer exists in this village.' };
  }

  const cleanAction = ['approve', 'transfer', 'decline'].includes(action) ? action : 'approve';
  if (cleanAction === 'decline') {
    rec.status = 'declined';
    rec.resolvedAt = Date.now();
    rec.resolvedBy = String(resolvedBy || 'Host').slice(0, 40);
    saveVillageState(slug, state);
    return { ok: true, action: 'decline', request: sanitizeClaimRequestForHost(rec), character: char || null };
  }

  const existingTokens = getCharacterOwnerTokens(char);
  if (cleanAction === 'transfer') {
    char.creatorToken = rec.deviceToken;
    char.ownerTokens = [rec.deviceToken];
  } else {
    if (!char.creatorToken) char.creatorToken = rec.deviceToken;
    const nextTokens = existingTokens.slice();
    if (!nextTokens.some((t) => timingSafeTokenEqual(t, rec.deviceToken))) {
      nextTokens.push(rec.deviceToken);
    }
    char.ownerTokens = nextTokens;
  }

  const label = String(claimedByLabel || rec.requesterLabel || char.claimedByLabel || char.name).trim().slice(0, 48);
  if (label) char.claimedByLabel = label;
  char.claimedAt = Date.now();
  char.updatedAt = Date.now();

  rec.status = 'approved';
  rec.resolutionMode = cleanAction;
  rec.resolvedAt = Date.now();
  rec.resolvedBy = String(resolvedBy || 'Host').slice(0, 40);

  saveVillageState(slug, state);
  return {
    ok: true,
    action: cleanAction,
    request: sanitizeClaimRequestForHost(rec),
    character: char,
  };
}

function revokeCharacterOwnership(rawSlug, charId) {
  const slug = sanitizeSlug(rawSlug);
  const state = getVillage(slug);
  const char = state.characters.find((c) => c.id === charId);
  if (!char) return null;
  delete char.creatorToken;
  char.ownerTokens = [];
  delete char.claimedByLabel;
  char.updatedAt = Date.now();
  saveVillageState(slug, state);
  return char;
}

function createRecoveryCode(rawSlug, { charIds = [], label = '', ttlHours = 72 } = {}) {
  const slug = sanitizeSlug(rawSlug);
  const state = getVillage(slug);
  const validIds = [...new Set((Array.isArray(charIds) ? charIds : []).map((x) => String(x)))].filter((id) =>
    state.characters.some((c) => c.id === id)
  );
  if (!validIds.length) return { ok: false, error: 'Select at least one character to link.' };

  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part = '';
  const bytes = crypto.randomBytes(6);
  for (let i = 0; i < 6; i++) part += alphabet[bytes[i] % alphabet.length];
  const code = `${part.slice(0, 3)}-${part.slice(3)}`;

  if (!Array.isArray(state.recoveryCodes)) state.recoveryCodes = [];
  const now = Date.now();
  const rec = {
    id: `rec-${crypto.randomBytes(4).toString('hex')}`,
    code,
    charIds: validIds,
    charNames: validIds.map((id) => state.characters.find((c) => c.id === id)?.name || id),
    label: String(label || '').trim().slice(0, 48),
    createdAt: now,
    expiresAt: now + Math.max(1, Math.min(336, Number(ttlHours) || 72)) * 3600 * 1000,
    usedAt: null,
  };
  state.recoveryCodes.unshift(rec);
  if (state.recoveryCodes.length > 60) state.recoveryCodes.length = 60;
  saveVillageState(slug, state);
  return { ok: true, recovery: rec };
}

function redeemRecoveryCode(rawSlug, { code = '', deviceToken = '' } = {}) {
  const slug = sanitizeSlug(rawSlug);
  const state = getVillage(slug);
  const cleanCode = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const cleanToken = String(deviceToken || '').trim();
  if (!cleanCode || !cleanToken) {
    return { ok: false, status: 400, error: 'Enter your reconnect code first.' };
  }
  if (!Array.isArray(state.recoveryCodes)) state.recoveryCodes = [];
  const now = Date.now();
  const rec = state.recoveryCodes.find((r) => {
    if (!r || r.usedAt || (r.expiresAt && r.expiresAt < now)) return false;
    const stored = String(r.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return stored && timingSafeTokenEqual(cleanCode, stored);
  });
  if (!rec) {
    return { ok: false, status: 404, error: 'That reconnect code is invalid or expired. Ask the village host for a fresh one!' };
  }

  const linked = [];
  for (const cid of rec.charIds || []) {
    const ch = state.characters.find((c) => c.id === cid);
    if (!ch) continue;
    const tokens = getCharacterOwnerTokens(ch);
    if (!ch.creatorToken) ch.creatorToken = cleanToken;
    if (!tokens.some((t) => timingSafeTokenEqual(t, cleanToken))) {
      tokens.push(cleanToken);
    }
    ch.ownerTokens = tokens;
    if (rec.label && !ch.claimedByLabel) ch.claimedByLabel = rec.label;
    ch.updatedAt = now;
    linked.push(ch);
  }
  rec.usedAt = now;
  saveVillageState(slug, state);
  return { ok: true, characters: linked, codeLabel: rec.label || '' };
}

function listCharacterClaims(rawSlug) {
  const slug = sanitizeSlug(rawSlug);
  const state = getVillage(slug);
  const requests = (state.claimRequests || []).map(sanitizeClaimRequestForHost).filter(Boolean);
  const now = Date.now();
  const recoveryCodes = (state.recoveryCodes || [])
    .filter((r) => r && !r.usedAt && (!r.expiresAt || r.expiresAt > now))
    .slice(0, 20);
  const roster = (state.characters || []).map((c) => {
    const owners = getCharacterOwnerTokens(c);
    return {
      id: c.id,
      name: c.name,
      subjectType: c.subjectType || 'person',
      heroUrl: (c.frames && c.frames.idle) || c.heroUrl || null,
      isClaimed: owners.length > 0,
      ownerDeviceCount: owners.length,
      claimedByLabel: c.claimedByLabel || '',
      inMemoryHalo: Boolean(c.inMemoryHalo),
      heightMeta: scaleMetrics.normalizeHeightMeta(c.heightMeta, { subjectType: c.subjectType, name: c.name }),
      relativeHeightFactor: scaleMetrics.computeRelativeHeightFactor(c),
      scaleAdjust: Number.isFinite(Number(c.scaleAdjust)) ? Number(c.scaleAdjust) : 1,
      pendingRequestsCount: requests.filter((r) => r.charId === c.id && r.status === 'pending').length,
    };
  });
  return {
    pending: requests.filter((r) => r.status === 'pending'),
    recent: requests.filter((r) => r.status !== 'pending').slice(0, 25),
    roster,
    unclaimedCount: roster.filter((c) => !c.isClaimed).length,
    recoveryCodes,
  };
}

// Note: Do not eagerly call getVillage(DEFAULT_SLUG) at module load time so CLI tools
// and Demo Mode isolation checks can inspect raw disk state before any file is written.

module.exports = {
  DATA_DIR,
  VILLAGES_DIR,
  DEFAULT_SLUG,
  generateCapabilityToken,
  timingSafeTokenEqual,
  getCharacterOwnerTokens,
  isCharacterOwnedByToken,
  sanitizeSlug,
  getVillageDir,
  getVillage,
  villageExists,
  isVillageDeleted,
  isCharacterAlive,
  resolveAccessRole,
  sanitizeCharacterForRole,
  sanitizeVillageForRole,
  submitCharacterClaim,
  resolveCharacterClaim,
  revokeCharacterOwnership,
  createRecoveryCode,
  redeemRecoveryCode,
  listCharacterClaims,
  deleteVillage,
  deleteVillageComplete,
  createVillage,
  cloneFamilyVillage,
  replaceVillageState,
  recordGiftUsage,
  setVillageCameraEligibility,
  setVillageCameraEnabled,
  updateFamilyGate,
  listVillages,
  updateStageSettings,
  addCustomDistrict,
  updateCustomDistrict,
  addPoster,
  updatePoster,
  removePoster,
  addMemory,
  getMemory,
  removeMemory,
  addGuestbookEntry,
  getGuestbookEntry,
  removeGuestbookEntry,
  addHeirloom,
  getHeirloom,
  updateHeirloom,
  lightHeirloomCandle,
  removeHeirloom,
  addCrystalKeepsake,
  getCrystalKeepsake,
  removeCrystalKeepsake,
  recordSnowball,
  addCharacter,
  getCharacter,
  updateCharacter,
  removeCharacter,
  removeCharacterWithFiles,
  collectCharacterFilenames,
  purgeSourcePhotosForCharacter,
  purgeExpiredSourcePhotos,
  runRetentionCleanup,
  recordFeudWinner,
  recordFeudPlayerStat,
  recordFeudMatchComplete,
  getFeudLeaderboard,
};
