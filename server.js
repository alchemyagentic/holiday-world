// Load local .env automatically on `npm start` (never overrides shell/Docker env vars; skipped by `npm run demo`)
require('./lib/load-env').loadEnvFile();

const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');
const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const QRCode = require('qrcode');
const { v4: uuidv4 } = require('uuid');
const { WebSocketServer } = require('ws');

const catalog = require('./lib/catalog');
const store = require('./lib/store');
const engine = require('./lib/character-engine');
const elevenlabs = require('./lib/elevenlabs');
const feud = require('./lib/feud-engine');
const feudQuestions = require('./lib/feud-questions');
const feudAudio = require('./lib/feud-audio');
const giftPass = require('./lib/gift-pass');
const compliance = require('./lib/compliance');
const familyGate = require('./lib/family-gate');
const scaleMetrics = require('./lib/scale-metrics');
const zipUtil = require('./lib/zip');
const familyPresence = require('./lib/family-presence');
const ornamentStore = require('./lib/ornament-store');
const gamesRegistry = require('./lib/games-registry');
const sketchBridge = require('./lib/sketch-bridge');
const scavengerStore = require('./lib/scavenger-store');
const toyboxLaunch = require('./lib/toybox-launch');
const sketchEngine = require('./lib/sketch-engine');
const sketchRoutes = require('./lib/sketch-routes');
const demoSeed = require('./lib/demo-seed');

const RAW_PRIVATE_FILE_PREFIXES = ['ref-', 'guestvid-', 'voice-'];
function isRawPrivateInputFilename(fname) {
  const base = path.basename(String(fname || ''));
  return RAW_PRIVATE_FILE_PREFIXES.some((p) => base.startsWith(p));
}

function parseCookies(req) {
  const out = {};
  const raw = String(req?.headers?.cookie || '');
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch (_) {
        out[k] = v;
      }
    }
  }
  return out;
}

function authCookieName(slug) {
  return `hw_auth_${store.sanitizeSlug(slug).replace(/[^a-z0-9_-]/g, '_')}`;
}

const crypto = require('crypto');
const ADMIN_COOKIE_NAME = 'hw_super_admin';
const ADMIN_PREVIEW_COOKIE_NAME = 'hw_admin_preview';
const ADMIN_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const FALLBACK_ADMIN_SIGNING_KEY = crypto.randomBytes(32).toString('hex');

function isHttpsRequest(req) {
  return (
    Boolean(req.secure) ||
    String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase() === 'https'
  );
}

function getAdminSigningSecret() {
  const explicit = String(process.env.ADMIN_KEY || process.env.ALCHEMY_ADMIN_KEY || '').trim();
  if (explicit) return `hw-admin-v1:${explicit}`;
  const primary = giftPass.getAcceptedGiftCodes().find((c) => c.isPrimary);
  if (primary?.code) return `hw-admin-v1:${primary.code}`;
  return `hw-admin-v1:${FALLBACK_ADMIN_SIGNING_KEY}`;
}

function createSignedAdminCookieValue() {
  const exp = Date.now() + ADMIN_SESSION_TTL_MS;
  const payload = `v1.${exp}`;
  const sig = crypto.createHmac('sha256', getAdminSigningSecret()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function hasValidAdminCookie(req) {
  const cookies = parseCookies(req);
  const raw = String(cookies[ADMIN_COOKIE_NAME] || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp <= Date.now()) return false;
  const expected = crypto
    .createHmac('sha256', getAdminSigningSecret())
    .update(`v1.${parts[1]}`)
    .digest('hex');
  return store.timingSafeTokenEqual(parts[2], expected);
}

function isAdminGuestPreview(req) {
  const cookies = parseCookies(req);
  return cookies[ADMIN_PREVIEW_COOKIE_NAME] === 'guest';
}

function isAdminRequest(req) {
  const directCode = String(req.headers?.['x-admin-code'] || req.query?.code || req.body?.adminCode || '').trim();
  if (directCode && giftPass.validateAdminCode(directCode)) return true;
  return hasValidAdminCookie(req);
}

function setAdminSessionCookie(res, req) {
  const parts = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(createSignedAdminCookieValue())}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(ADMIN_SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttpsRequest(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function setAdminPreviewCookie(res, req, enabled) {
  const parts = [
    `${ADMIN_PREVIEW_COOKIE_NAME}=${enabled ? 'guest' : ''}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    enabled ? 'Max-Age=86400' : 'Max-Age=0',
  ];
  if (isHttpsRequest(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function clearAdminSessionCookies(res, req) {
  const sec = isHttpsRequest(req) ? '; Secure' : '';
  res.append('Set-Cookie', `${ADMIN_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${sec}`);
  res.append('Set-Cookie', `${ADMIN_PREVIEW_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${sec}`);
}

const FEUD_CLIENT_COOKIE_NAME = 'hw_fcid';

function createSignedFeudClientCookie(clientId) {
  const payload = `v1.${clientId}`;
  const sig = crypto.createHmac('sha256', getAdminSigningSecret()).update(`fcid:${payload}`).digest('hex').slice(0, 32);
  return `${payload}.${sig}`;
}

function getFeudClientIdFromReq(req) {
  if (req && req.feudClientId) return req.feudClientId;
  const cookies = parseCookies(req);
  const raw = String(cookies[FEUD_CLIENT_COOKIE_NAME] || '').trim();
  const parts = raw.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1' || !/^[a-f0-9]{16,40}$/i.test(parts[1])) return null;
  const expected = crypto
    .createHmac('sha256', getAdminSigningSecret())
    .update(`fcid:v1.${parts[1]}`)
    .digest('hex')
    .slice(0, 32);
  if (!store.timingSafeTokenEqual(parts[2], expected)) return null;
  if (req) req.feudClientId = parts[1];
  return parts[1];
}

function ensureFeudClientId(req, res) {
  const existing = getFeudClientIdFromReq(req);
  if (existing) return existing;
  const clientId = crypto.randomBytes(12).toString('hex');
  if (req) req.feudClientId = clientId;
  if (res && typeof res.append === 'function') {
    const parts = [
      `${FEUD_CLIENT_COOKIE_NAME}=${encodeURIComponent(createSignedFeudClientCookie(clientId))}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=2592000',
    ];
    if (isHttpsRequest(req)) parts.push('Secure');
    res.append('Set-Cookie', parts.join('; '));
  }
  return clientId;
}

function setAuthCookie(res, req, slug, token) {
  if (!token) return;
  const parts = [
    `${authCookieName(slug)}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=2592000',
  ];
  if (isHttpsRequest(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function setFamilySessionCookie(res, req, slug, sessionVersion, { remember = true } = {}) {
  const value = familyGate.createSignedFamilySession(slug, sessionVersion, { remember });
  const parts = [
    `${familyGate.familyCookieName(slug)}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (remember) {
    parts.push(`Max-Age=${Math.floor(familyGate.SESSION_TTL_REMEMBER_MS / 1000)}`);
  }
  if (isHttpsRequest(req)) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function clearFamilySessionCookie(res, req, slug) {
  const sec = isHttpsRequest(req) ? '; Secure' : '';
  res.append('Set-Cookie', `${familyGate.familyCookieName(slug)}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${sec}`);
}

function hasValidFamilySession(req, village) {
  if (!village) return false;
  const cookies = parseCookies(req);
  const raw = String(cookies[familyGate.familyCookieName(village.slug)] || '').trim();
  if (!raw) return false;
  return familyGate.verifySignedFamilySession(raw, village);
}

function extractTokenFromReq(req, slug) {
  const adminHeader = req.headers?.['x-admin-code'] || '';
  if (adminHeader && giftPass.validateAdminCode(adminHeader)) {
    return { token: '', isAdmin: true, isRealAdmin: true, adminGuestPreview: false, fromQuery: false };
  }
  const realAdminCookie = hasValidAdminCookie(req);
  const previewGuest = realAdminCookie && isAdminGuestPreview(req);
  if (realAdminCookie && !previewGuest) {
    return { token: '', isAdmin: true, isRealAdmin: true, adminGuestPreview: false, fromQuery: false };
  }
  const q = req.query || {};
  const queryToken = String(q.h || q.g || q.b || q.t || q.token || '').trim();
  if (queryToken) {
    return { token: queryToken, isAdmin: false, isRealAdmin: realAdminCookie, adminGuestPreview: previewGuest, fromQuery: true };
  }
  const headerToken = String(
    req.headers?.['x-host-token'] ||
      req.headers?.['x-guest-token'] ||
      req.headers?.['x-book-token'] ||
      req.headers?.['x-access-token'] ||
      ''
  ).trim();
  if (headerToken) {
    return { token: headerToken, isAdmin: false, isRealAdmin: realAdminCookie, adminGuestPreview: previewGuest, fromQuery: false };
  }
  const cookies = parseCookies(req);
  const cookieToken = String(cookies[authCookieName(slug)] || '').trim();
  return { token: cookieToken, isAdmin: false, isRealAdmin: realAdminCookie, adminGuestPreview: previewGuest, fromQuery: false };
}

function deviceCookieName(slug) {
  return `hw_dev_${store.sanitizeSlug(slug).replace(/[^a-z0-9_]/gi, '_')}`;
}

function setDeviceTokenCookie(req, res, slug, token) {
  if (!token) return;
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${deviceCookieName(slug)}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=15552000', // 180 days so returning relatives keep their claimed characters automatically!
  ];
  if (secure) parts.push('Secure');
  res.append('Set-Cookie', parts.join('; '));
}

function extractCreatorToken(req, slug = '') {
  const explicit = String(req.headers?.['x-creator-token'] || req.body?.creatorToken || '').trim().slice(0, 80);
  if (explicit) return explicit;
  if (slug) {
    const cookies = parseCookies(req);
    const devTok = String(cookies[deviceCookieName(slug)] || '').trim().slice(0, 80);
    if (devTok) return devTok;
  }
  return '';
}

// Legacy tokenless worlds default to guest privileges; admins unlock full Super-Admin via /admin HttpOnly cookie.
const ROLE_LEVEL = { none: 0, book: 1, guest: 2, legacy: 2, host: 3, admin: 4 };
function hasMinRole(role, minRole) {
  return (ROLE_LEVEL[role] || 0) >= (ROLE_LEVEL[minRole] || 0);
}

function resolveVillageAuth(req, slug) {
  const village = store.getVillage(slug);
  const { token, isAdmin, isRealAdmin, adminGuestPreview, fromQuery } = extractTokenFromReq(req, slug);
  if (isAdmin) {
    return { ok: true, role: 'admin', isRealAdmin: true, adminGuestPreview: false, token: '', fromQuery: false, village };
  }
  if (isRealAdmin && adminGuestPreview) {
    // Super-Admin intentionally previewing the exact Guest experience
    return { ok: true, role: 'guest', isRealAdmin: true, adminGuestPreview: true, token: '', fromQuery: false, village };
  }

  // Server-enforced shared family password gate (blocks legacy/guest/book bypass across pages, API, media & WebSockets!)
  if (familyGate.isFamilyGateEnabled(village)) {
    // Host capability token (if explicitly configured) still grants host access
    if (token && village.accessTokens?.hostToken && store.timingSafeTokenEqual(token, village.accessTokens.hostToken)) {
      return { ok: true, role: 'host', isRealAdmin, adminGuestPreview, token, fromQuery, village };
    }
    if (hasValidFamilySession(req, village)) {
      return { ok: true, role: 'guest', viaFamilyGate: true, isRealAdmin, adminGuestPreview, token: '', fromQuery: false, village };
    }
    return {
      ok: false,
      role: 'none',
      familyGateRequired: true,
      isRealAdmin,
      adminGuestPreview,
      token: '',
      fromQuery,
      village,
    };
  }

  const role = store.resolveAccessRole(village, token);
  if (!role) {
    return { ok: false, role: 'none', isRealAdmin, adminGuestPreview, token: '', fromQuery, village };
  }
  return { ok: true, role, isRealAdmin, adminGuestPreview, token, fromQuery, village };
}

function requireRole(req, res, minRole) {
  const role = req.villageRole || 'none';
  if (!hasMinRole(role, minRole)) {
    const msg =
      minRole === 'admin'
        ? 'Super-Admin access is required for this control.'
        : minRole === 'host'
          ? 'Host access is required for this setting. Open your Host link or sign in as Super-Admin to manage world controls.'
          : minRole === 'guest'
            ? 'This Picture Book link is view & download only. Open the host’s Guest Invite link to create or play!'
            : 'A valid private invite link is required to view this Christmas World.';
    res.status(403).json({ error: msg, roleRequired: minRole, currentRole: role });
    return false;
  }
  return true;
}

// On password-protected family worlds, protect each character's personal appearance, outfits, height, halo, voice recordings, and details
// so only approved owner device(s) or Host/Admin can edit them — while keeping play, snowballs, group pictures & moving open to everyone!
function requireCharacterOwnerForEdit(req, res, village, char) {
  if (!familyGate.isFamilyGateEnabled(village)) return true;
  if (hasMinRole(req.villageRole, 'host')) return true;
  const isOwner = store.isCharacterOwnedByToken(char, req.creatorToken);
  if (isOwner) return true;
  res.status(403).json({
    error: `You can play, explore, throw snowballs, and join group pictures as ${char?.name || 'this character'} anytime — editing outfits, height, or voice recordings stays protected for ${char?.name || 'their'} approved device or your village host. Tap "That's me!" to claim this character!`,
    ownerRequired: true,
  });
  return false;
}

function getRequestIdempotencyKey(req, fallbackSuffix = '') {
  const explicit = String(req.headers?.['idempotency-key'] || req.headers?.['x-idempotency-key'] || '').trim().slice(0, 96);
  if (explicit) return explicit;
  return fallbackSuffix;
}

function beginPaidReservation(res, { village, action, bucket = null, estCostUsd = null, dedupeKey = '', countAgainstQuota = true }) {
  if (compliance.isDemoMode()) {
    res.status(403).json({
      error:
        'Demo Mode is active ($0.00 AI spend). Add your own FAL_KEY (and optional GEMINI_API_KEY / ELEVENLABS_API_KEY) in .env and run "npm start" to unlock AI generation!',
      demoMode: true,
      featureDisabled: true,
      action,
    });
    return null;
  }
  const check = giftPass.reserveAction({
    village,
    action,
    bucket,
    estCostUsd,
    dedupeKey,
    countAgainstQuota,
  });
  if (!check.allowed) {
    const isFam = Boolean(familyGate.isFamilyGateEnabled(village));
    res.status(check.status || 402).json({
      error: check.error,
      giftLimitReached: Boolean(check.giftLimitReached),
      familyBudgetReached: Boolean(check.familyBudgetReached),
      featureDisabled: Boolean(check.featureDisabled),
      characterReserveProtected: Boolean(check.characterReserveProtected),
      dailyCapReached: Boolean(check.dailyCapReached),
      campaignBudgetReached: Boolean(check.campaignBudgetReached),
      duplicateInFlight: Boolean(check.duplicateInFlight),
      failClosed: Boolean(check.failClosed),
      expired: Boolean(check.expired),
      action,
      ...(isFam
        ? {}
        : {
            contactUrl: check.contactUrl || giftPass.ALCHEMY_CONTACT_URL,
            githubUrl: check.githubUrl || giftPass.PUBLIC_REPO_URL,
            giftPass: check.giftPass,
          }),
    });
    return null;
  }
  return check;
}

function handleReservationFailure(reservationId, err) {
  if (!reservationId) return;
  if (err?.hadUncertainAttempt || giftPass.isLikelyUncertainProviderError(err)) {
    giftPass.markReservationUncertain(reservationId, err?.message || 'provider error');
  } else {
    giftPass.releaseReservation(reservationId, err?.message || 'pre-dispatch validation failure');
  }
}

function getAiStatus(village = null) {
  const base = engine.getEngineStatus();
  const demoMode = compliance.isDemoMode();
  if (!village || demoMode) {
    return {
      ...base,
      demoMode,
      elevenLabsEnabled: false,
      santaVoiceEnabled: false,
      geminiVisionEnabled: false,
      directGeminiEnabled: false,
      feudAiEnabled: false,
      feudTtsEnabled: false,
      feudJudgeEnabled: false,
    };
  }
  const policy = compliance.getVillageFeaturePolicy(village);
  return {
    ...base,
    demoMode: false,
    elevenLabsEnabled: policy.allowElevenLabsTts,
    santaVoiceEnabled: policy.allowLiveSanta,
    geminiVisionEnabled: policy.allowWebcamVision,
    directGeminiEnabled: policy.allowDirectGemini,
    feudAiEnabled: feudAudio.isFeudGeminiBoardsAllowedForVillage(village),
    feudTtsEnabled: feudAudio.isFeudTtsAllowedForVillage(village),
    feudJudgeEnabled: feudAudio.isFeudGeminiJudgeAllowedForVillage(village),
  };
}

function buildVillageLinks(req, village) {
  const base = getBaseUrl(req);
  const slug = village.slug;
  const isDefault = slug === store.DEFAULT_SLUG && !village.accessTokens;
  const t = village.accessTokens || null;
  const hq = t?.hostToken ? `?h=${encodeURIComponent(t.hostToken)}` : '';
  const gq = t?.guestToken ? `?g=${encodeURIComponent(t.guestToken)}` : '';
  const bq = t?.bookToken ? `?b=${encodeURIComponent(t.bookToken)}` : '';
  const qrTokenParam = t?.guestToken ? `&g=${encodeURIComponent(t.guestToken)}` : '';

  return {
    tvUrl: isDefault ? base : `${base}/v/${slug}${hq}`,
    hostTvUrl: isDefault ? base : `${base}/v/${slug}${hq}`,
    bigScreenUrl: isDefault ? `${base}/tv` : `${base}/v/${slug}/tv${hq}`,
    guestBigScreenUrl: isDefault ? `${base}/tv` : `${base}/v/${slug}/tv${gq}`,
    hostStudioUrl: isDefault ? `${base}/join` : `${base}/v/${slug}/join${hq}`,
    feudUrl: isDefault ? `${base}/feud` : `${base}/v/${slug}/feud${hq}`,
    joinUrl: isDefault ? `${base}/join` : `${base}/v/${slug}/join${gq}`,
    guestInviteUrl: isDefault ? `${base}/join` : `${base}/v/${slug}/join${gq}`,
    bookUrl: isDefault ? `${base}/book` : `${base}/v/${slug}/book${bq}`,
    keepsakeUrl: isDefault ? `${base}/book` : `${base}/v/${slug}/book${bq}`,
    bookShareUrl: isDefault ? `${base}/book` : `${base}/v/${slug}/book${bq}`,
    qrUrl: `${base}/api/qr?village=${encodeURIComponent(slug)}${qrTokenParam}`,
    feudQrUrl: `${base}/api/qr?village=${encodeURIComponent(slug)}&tab=feud${qrTokenParam}`,
  };
}

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.set('trust proxy', true);

// Global privacy & referrer protection headers (prevents gift codes and invite tokens leaking in Referer/logs/indexes)
app.use((req, res, next) => {
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (
    req.path.startsWith('/v/') ||
    req.path.startsWith('/api/') ||
    req.path.startsWith('/media/') ||
    ['/join', '/keepsake', '/book', '/feud', '/tv', '/tree', '/games', '/sketch', '/family'].includes(req.path) ||
    Boolean(req.query && req.query.code)
  ) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    if (req.query && req.query.code) {
      res.setHeader('Cache-Control', 'private, no-store');
    }
  }
  next();
});

app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Smart Host Routing at "/":
// - Any host listed in GIFT_LANDING_HOSTS serves the gift-code landing page at "/".
// - A host listed in FAMILY_WELCOME_HOSTS (or a DEFAULT_VILLAGE_SLUG with familyGate enabled)
//   serves the optional password-protected Family Welcome Card at "/" and "/family".
// - Otherwise "/" serves the live Holiday World village stage directly (ideal for local dev & Demo Mode).
// - "/christmas" ALWAYS serves the gift landing page on any host.
const ROOT_REDIRECT_SLUG = String(process.env.DEFAULT_VILLAGE_SLUG || '').trim();

function resolveDefaultFamilySlug() {
  if (ROOT_REDIRECT_SLUG && ROOT_REDIRECT_SLUG !== store.DEFAULT_SLUG && store.villageExists(ROOT_REDIRECT_SLUG)) {
    return ROOT_REDIRECT_SLUG;
  }
  return ROOT_REDIRECT_SLUG || store.DEFAULT_SLUG;
}

function sendFamilyWelcomePage(res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  return res.sendFile(path.join(__dirname, 'public', 'family-welcome.html'));
}

function getFamilyWelcomeRedirectUrl(slug, originalUrl) {
  const isDefaultRoot = Boolean(ROOT_REDIRECT_SLUG && ROOT_REDIRECT_SLUG === slug);
  const base = isDefaultRoot ? '/' : `/v/${encodeURIComponent(slug)}/welcome`;
  const safeNext = familyGate.sanitizeNextPath(originalUrl, '');
  return safeNext && safeNext !== base ? `${base}?next=${encodeURIComponent(safeNext)}` : base;
}

function maybeRedirectToDefaultFamily(req, res, suffix = '') {
  if (!ROOT_REDIRECT_SLUG || ROOT_REDIRECT_SLUG === store.DEFAULT_SLUG) return false;
  if (giftPass.isGiftLandingHost(req)) return false;
  const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
  res.redirect(302, `/v/${encodeURIComponent(ROOT_REDIRECT_SLUG)}${suffix}${qs}`);
  return true;
}

app.get('/', (req, res) => {
  if (giftPass.isGiftLandingHost(req)) {
    return res.sendFile(path.join(__dirname, 'public', 'christmas.html'));
  }
  if (ROOT_REDIRECT_SLUG && store.villageExists(ROOT_REDIRECT_SLUG)) {
    const rootVillage = store.getVillage(ROOT_REDIRECT_SLUG);
    if (familyGate.isFamilyGateEnabled(rootVillage) || giftPass.isFamilyWelcomeHost(req)) {
      return sendFamilyWelcomePage(res);
    }
  }
  if (maybeRedirectToDefaultFamily(req, res, '')) return;
  return res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
app.get('/family', (req, res) => {
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).send('Not found');
  }
  return sendFamilyWelcomePage(res);
});
app.get('/v/:slug/welcome', (req, res) => {
  const access = checkVillageAccess(req, req.params.slug, { explicitRequiredOnGiftHost: true });
  if (!access.ok) {
    return res.status(404).send('Village not found');
  }
  return sendFamilyWelcomePage(res);
});
app.get('/book', (req, res, next) => {
  if (maybeRedirectToDefaultFamily(req, res, '/book')) return;
  return next();
});
app.get('/keepsake', (req, res, next) => {
  if (maybeRedirectToDefaultFamily(req, res, '/book')) return;
  return next();
});
app.get('/join', (req, res, next) => {
  if (maybeRedirectToDefaultFamily(req, res, '/join')) return;
  return next();
});
app.get('/feud', (req, res, next) => {
  if (maybeRedirectToDefaultFamily(req, res, '/feud')) return;
  return next();
});
app.get('/tv', (req, res, next) => {
  if (maybeRedirectToDefaultFamily(req, res, '/tv')) return;
  return next();
});
app.get('/tree', (req, res, next) => {
  if (maybeRedirectToDefaultFamily(req, res, '/tree')) return;
  return next();
});
app.get('/games', (req, res, next) => {
  if (maybeRedirectToDefaultFamily(req, res, '/games')) return;
  return next();
});
app.get('/sketch', (req, res, next) => {
  if (maybeRedirectToDefaultFamily(req, res, '/sketch')) return;
  return next();
});
app.get('/christmas', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'christmas.html')));

// Static assets — images cached long-term, HTML/CSS/JS always fresh (index: false so smart "/" handler wins)
app.use('/assets', express.static(path.join(__dirname, 'public', 'assets'), { maxAge: '7d' }));
app.use(
  express.static(path.join(__dirname, 'public'), {
    index: false,
    maxAge: 0,
    etag: true,
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    },
  })
);

// =========================================================================
// Security Hardening: Rate Limiting + Strict Host & Village Isolation
// =========================================================================
const PRIVATE_SLUGS_ON_GIFT_HOST = new Set([
  store.DEFAULT_SLUG,
  'dress-rehearsal',
  'qa-guest-test',
]);

function getClientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.ip || req.socket?.remoteAddress || 'unknown';
}

function createRateLimiter({ windowMs = 60000, max = 30, message = 'Slow down a moment and try again!' } = {}) {
  const buckets = new Map();
  const cleanup = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [k, times] of buckets.entries()) {
      const fresh = times.filter((t) => t > cutoff);
      if (fresh.length) buckets.set(k, fresh);
      else buckets.delete(k);
    }
  }, Math.max(30000, windowMs));
  if (cleanup.unref) cleanup.unref();

  return (req, res, next) => {
    if (process.env.DISABLE_RATE_LIMIT === 'true') return next();
    const key = getClientIp(req);
    const now = Date.now();
    const cutoff = now - windowMs;
    const prev = (buckets.get(key) || []).filter((t) => t > cutoff);
    if (prev.length >= max) {
      return res.status(429).json({ error: message, rateLimited: true });
    }
    prev.push(now);
    buckets.set(key, prev);
    next();
  };
}

const villageCreateLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 10,
  message: 'Too many unwrap attempts from this connection — please wait a few minutes and try again!',
});
const familyUnlockLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 12,
  message: 'Too many password tries — please wait a few minutes or check with your village host!',
});
const santaSessionLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 8,
  message: 'Santa’s live line is busy — please wait a moment before reconnecting!',
});
const aiChatLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Santa is catching his breath — try again in a few seconds!',
});
const aiForgeLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message: 'Too many workshop creations at once — please pause a few seconds!',
});

function checkVillageAccess(req, rawSlug, { explicitRequiredOnGiftHost = false } = {}) {
  const isGiftHost = giftPass.isGiftLandingHost(req);
  const hasExplicit = Boolean(rawSlug && String(rawSlug).trim());
  if (isGiftHost && explicitRequiredOnGiftHost && !hasExplicit) {
    return { ok: false, status: 404, error: 'Village not found' };
  }
  const slug = store.sanitizeSlug(hasExplicit ? rawSlug : store.DEFAULT_SLUG);
  if (isGiftHost && PRIVATE_SLUGS_ON_GIFT_HOST.has(slug)) {
    return { ok: false, status: 404, error: 'Village not found' };
  }
  if (slug !== store.DEFAULT_SLUG && !store.villageExists(slug)) {
    return {
      ok: false,
      status: 404,
      error: 'Village not found — unwrap a Holiday Gift Pass at /christmas first!',
    };
  }
  return { ok: true, slug };
}

// Serve per-village uploaded & AI-generated media (PNGs, JPGs, MP4s, WAVs, GLBs)
// Protected by family password gate + capability tokens + ALWAYS blocks raw sculpting inputs for guests/book!
app.get('/media/:slug/:filename', (req, res) => {
  const access = checkVillageAccess(req, req.params.slug, { explicitRequiredOnGiftHost: true });
  if (!access.ok) return res.status(404).end();
  const auth = resolveVillageAuth(req, access.slug);
  if (!auth.ok) {
    res.setHeader('Cache-Control', 'private, no-store');
    return res
      .status(auth.familyGateRequired ? 401 : 403)
      .json({
        error: auth.familyGateRequired
          ? 'Family password required to view private family media.'
          : 'Private media requires a valid village invite link.',
        familyGateRequired: Boolean(auth.familyGateRequired),
      });
  }

  const safeName = path.basename(req.params.filename);
  if (isRawPrivateInputFilename(safeName) && auth.role !== 'admin') {
    return res.status(403).json({ error: 'Original sculpting photos and raw voice recordings are strictly private and never downloadable via village or Picture Book links.' });
  }

  const { uploads } = store.getVillageDir(access.slug);
  const fullPath = path.join(uploads, safeName);
  if (!fs.existsSync(fullPath)) return res.status(404).end();
  if (safeName.endsWith('.glb')) res.setHeader('Content-Type', 'model/gltf-binary');
  if (isRawPrivateInputFilename(safeName) || auth.village?.accessTokens || familyGate.isFamilyGateEnabled(auth.village)) {
    res.setHeader('Cache-Control', 'private, no-store');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=604800');
  }
  res.sendFile(fullPath);
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 35 * 1024 * 1024 },
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

// Lightweight active/online presence tracker (WS + recent 5m HTTP activity) so Feud lobby highlights online relatives!
const ONLINE_CHAR_TTL_MS = 5 * 60 * 1000;
const recentCharActivityByVillage = new Map();

function markCharOnline(rawSlug, charId) {
  if (!charId) return;
  const slug = store.sanitizeSlug(rawSlug);
  if (!recentCharActivityByVillage.has(slug)) {
    recentCharActivityByVillage.set(slug, new Map());
  }
  recentCharActivityByVillage.get(slug).set(String(charId), Date.now());
}

function getOnlineCharIds(rawSlug) {
  const slug = store.sanitizeSlug(rawSlug);
  const now = Date.now();
  const active = new Set();
  for (const client of wss.clients) {
    if (client.readyState === 1 && client.villageSlug === slug && client.activeCharId) {
      active.add(client.activeCharId);
    }
  }
  const map = recentCharActivityByVillage.get(slug);
  if (map) {
    for (const [cid, ts] of map.entries()) {
      if (now - ts <= ONLINE_CHAR_TTL_MS) active.add(cid);
      else map.delete(cid);
    }
  }
  return [...active];
}

// =========================================================================
// RELIABLE SNOWBALL & ACTION DELIVERY (Idempotency + Brief-Reconnect Buffer)
// =========================================================================
const ACTION_IDEMPOTENCY_TTL_MS = 2 * 60 * 1000;
const SNOWBALL_RECONNECT_TTL_MS = 45 * 1000;
const recentActionRequests = new Map(); // "<slug>:<clientRequestId>" -> { event, delivery, at }
const recentPendingSnowballs = new Map(); // "<slug>:<targetCharId>" -> [event, ...]

function pruneActionCaches() {
  const now = Date.now();
  if (recentActionRequests.size > 400) {
    for (const [k, rec] of recentActionRequests.entries()) {
      if (now - rec.at > ACTION_IDEMPOTENCY_TTL_MS) recentActionRequests.delete(k);
    }
  }
  for (const [k, list] of recentPendingSnowballs.entries()) {
    const fresh = list.filter((ev) => now - (ev.at || 0) <= SNOWBALL_RECONNECT_TTL_MS);
    if (fresh.length) recentPendingSnowballs.set(k, fresh);
    else recentPendingSnowballs.delete(k);
  }
}

function getLiveSnowballDeliveryCounts(rawSlug, targetCharId) {
  const slug = store.sanitizeSlug(rawSlug);
  let liveRecipientSockets = 0;
  let liveStageSockets = 0;
  for (const client of wss.clients) {
    if (client.readyState !== 1 || client.villageSlug !== slug) continue;
    if (client.clientType === 'tv' || client.clientType === 'stage') {
      liveStageSockets += 1;
    }
    if (targetCharId && targetCharId !== 'frosty' && client.activeCharId === targetCharId) {
      liveRecipientSockets += 1;
    }
  }
  return {
    liveRecipientSockets,
    liveStageSockets,
    targetOnline: liveRecipientSockets > 0,
  };
}

function queueSnowballForBriefReconnect(rawSlug, targetCharId, event) {
  if (!targetCharId || targetCharId === 'frosty') return;
  const slug = store.sanitizeSlug(rawSlug);
  const key = `${slug}:${targetCharId}`;
  const now = Date.now();
  const prev = (recentPendingSnowballs.get(key) || []).filter(
    (ev) => now - (ev.at || 0) <= SNOWBALL_RECONNECT_TTL_MS && ev.eventId !== event.eventId
  );
  prev.push(event);
  recentPendingSnowballs.set(key, prev.slice(-3));
}

function consumePendingSnowballsForChar(rawSlug, charId) {
  if (!charId) return [];
  const slug = store.sanitizeSlug(rawSlug);
  const key = `${slug}:${charId}`;
  const now = Date.now();
  const fresh = (recentPendingSnowballs.get(key) || []).filter(
    (ev) => now - (ev.at || 0) <= SNOWBALL_RECONNECT_TTL_MS
  );
  recentPendingSnowballs.delete(key);
  return fresh.slice(-2);
}

function getFeudAccessForClient(slug, role, clientId) {
  const g = feud.getGame(slug);
  const hc = g.hostControl || {};
  const isSuperAdmin = role === 'admin';
  const isWorldHost = hasMinRole(role, 'host'); // 'host' or 'admin'
  const hasMicClaimed = Boolean(hc.holderId);
  const isMicHolder = Boolean(hc.holderId && clientId && hc.holderId === clientId);
  const micMode = hasMicClaimed ? hc.mode : null;
  const hostDisconnected = Boolean(hasMicClaimed && !isMicHolder && feud.isHostDisconnected(slug));
  const isSelfDirector = isMicHolder && hc.mode === 'director';
  const canDirect = isMicHolder || isWorldHost;
  // Active Live MC gets cue card; World Host/Super-Admin gets cue card UNLESS they explicitly chose Director (No Spoilers) mode!
  const canMc = (isMicHolder && hc.mode === 'mc') || (isWorldHost && !isSelfDirector);
  const canTakeMic =
    role !== 'book' && role !== 'none' && (!hasMicClaimed || isMicHolder || isWorldHost || hostDisconnected);
  const canAdvanceCasual =
    role !== 'book' &&
    role !== 'none' &&
    !hasMicClaimed &&
    g.judgeMode !== 'host' &&
    (g.phase === 'round-end' || g.phase === 'victory');

  return {
    isSuperAdmin,
    isWorldHost,
    isMicHolder,
    hasMicClaimed,
    hostDisconnected,
    micHolderName: hc.holderName || null,
    micHolderCharId: hc.holderCharId || null,
    micMode,
    canDirect,
    canMc,
    canReclaimMic: isWorldHost || hostDisconnected,
    canTakeMic,
    canAdvanceCasual,
    effectiveRole: canMc
      ? isMicHolder && hc.mode === 'mc'
        ? 'mc'
        : 'admin'
      : canDirect
        ? 'director'
        : 'player',
  };
}

function getFeudAccess(req, slug) {
  const clientId = getFeudClientIdFromReq(req);
  return getFeudAccessForClient(slug, req.villageRole || 'guest', clientId);
}

feud.setOnlineCharIdsProvider(getOnlineCharIds);
feud.setHostOnlineProvider((rawSlug, holderId) => {
  if (!holderId) return false;
  const slug = store.sanitizeSlug(rawSlug);
  for (const client of wss.clients) {
    if (client.readyState === 1 && client.villageSlug === slug && client.feudClientId === holderId) {
      return true;
    }
  }
  return false;
});

function sanitizeWsPayloadForClient(payload, { role = 'guest', creatorToken = '', claimRequests = null, client = null } = {}) {
  if (!payload || typeof payload !== 'object') return payload;
  const copy = { ...payload };
  if (copy.state && typeof copy.state === 'object') {
    copy.state = store.sanitizeVillageForRole(copy.state, { role, creatorToken });
  }
  if (copy.character && typeof copy.character === 'object') {
    copy.character = store.sanitizeCharacterForRole(copy.character, { role, creatorToken, claimRequests });
  }
  if (copy.feud && client && client.villageSlug) {
    copy.feudAccess = getFeudAccessForClient(client.villageSlug, role, client.feudClientId || null);
  }
  if (copy.ornament && typeof copy.ornament === 'object') {
    const ownerTok = copy._ownerToken || '';
    const isHostOrAdmin = hasMinRole(role, 'host');
    const isMine = Boolean(ownerTok && creatorToken && store.timingSafeTokenEqual(String(ownerTok), String(creatorToken)));
    copy.ornament = {
      ...copy.ornament,
      isMine,
      canEdit: isHostOrAdmin || isMine,
    };
  }
  delete copy._ownerToken;
  return copy;
}

const villageFamilySpots = new Map();
const villageSharedControls = new Map();
const villageEventDedupe = new Map();
const recentPresenceJoins = new Map();
const recentVillageActivities = new Map();
const inviteManager = familyPresence.createInviteManager();

function getSharedControl(rawSlug) {
  const slug = store.sanitizeSlug(rawSlug);
  if (!villageSharedControls.has(slug)) {
    villageSharedControls.set(slug, {
      hostOnlyTravel: false,
      lastGuestMoveAt: 0,
      updatedAt: Date.now(),
    });
  }
  return villageSharedControls.get(slug);
}

function resolveSpotWithDistrictId(spot, districts) {
  if (!spot) return null;
  if (spot.districtId) return spot;
  const list = Array.isArray(districts) ? districts : [];
  const idx = Number.isInteger(spot.districtIndex) ? spot.districtIndex : 0;
  const d = list[Math.max(0, Math.min(Math.max(0, list.length - 1), idx))] || list[0];
  return {
    ...spot,
    districtId: d?.id || 'gingerbread',
  };
}

function getVillagePresence(rawSlug) {
  const slug = store.sanitizeSlug(rawSlug);
  const village = store.villageExists(slug) ? store.getVillage(slug) : null;
  const districts = village ? catalog.getDistrictsForVillage(village) : [];
  const rawSpot = villageFamilySpots.get(slug) || null;
  const familySpot = resolveSpotWithDistrictId(rawSpot, districts);
  const feudState = feud.getPublicState(slug);
  const recentActivityEvent = recentVillageActivities.get(slug) || null;
  return familyPresence.buildVillagePresence({
    slug,
    village,
    districts,
    clients: wss.clients,
    familySpot,
    feudState,
    recentActivityEvent,
  });
}

function sendInviteToTargets(rawSlug, invite) {
  const slug = store.sanitizeSlug(rawSlug);
  const targetSet = new Set(invite.targetCharIds || []);
  for (const client of wss.clients) {
    if (client.readyState !== 1 || client.villageSlug !== slug) continue;
    // Never interrupt clean Big Screen TV presentation displays with personal invite popups!
    if (client.clientType === 'tv' || client.isPresentation) continue;
    if (invite.fromSessionId && client.presenceSessionId === invite.fromSessionId) continue;
    if (invite.fromCharId && client.activeCharId === invite.fromCharId) continue;
    if (client.activeCharId && targetSet.has(client.activeCharId)) {
      try {
        client.send(JSON.stringify({ type: 'invite:received', invite }));
      } catch (_) {}
    }
  }
}

function notifyInviteResponse(rawSlug, result) {
  const slug = store.sanitizeSlug(rawSlug);
  const inv = result?.invite;
  if (!inv) return;
  const payload = {
    type: 'invite:response',
    inviteId: inv.id,
    response: result.response,
    responderName: inv.responses ? Object.values(inv.responses).slice(-1)[0]?.name || 'Family Member' : 'Family Member',
    placeName: inv.placeName,
    districtId: inv.districtId,
    interiorId: inv.interiorId || '',
    at: Date.now(),
  };
  for (const client of wss.clients) {
    if (client.readyState !== 1 || client.villageSlug !== slug) continue;
    if (client.clientType === 'tv' || client.isPresentation) continue;
    const isSender =
      (inv.fromCharId && client.activeCharId === inv.fromCharId) ||
      (inv.fromSessionId && client.presenceSessionId === inv.fromSessionId);
    if (isSender) {
      try {
        client.send(JSON.stringify(payload));
      } catch (_) {}
    }
  }
}

function broadcastToVillage(rawSlug, payload) {
  const slug = store.sanitizeSlug(rawSlug);
  const village = store.villageExists(slug) ? store.getVillage(slug) : null;
  const claimRequests = village?.claimRequests || null;
  for (const client of wss.clients) {
    if (client.readyState === 1 && client.villageSlug === slug) {
      const safe = sanitizeWsPayloadForClient(payload, {
        role: client.villageRole || 'guest',
        creatorToken: client.creatorToken || '',
        claimRequests,
        client,
      });
      client.send(JSON.stringify(safe));
    }
  }
}

wss.on('connection', (ws, req) => {
  const u = new URL(req.url || '/ws', 'http://localhost');
  const rawSlug = u.searchParams.get('village');
  const access = checkVillageAccess(req, rawSlug, { explicitRequiredOnGiftHost: true });
  if (!access.ok) {
    ws.close(1008, 'Village not found');
    return;
  }
  const slug = access.slug;
  const fakeReq = {
    headers: req.headers,
    query: {
      h: u.searchParams.get('h') || '',
      g: u.searchParams.get('g') || '',
      b: u.searchParams.get('b') || '',
      token: u.searchParams.get('token') || '',
    },
  };
  const auth = resolveVillageAuth(fakeReq, slug);
  if (!auth.ok) {
    ws.close(1008, auth.familyGateRequired ? 'Family password required' : 'Unauthorized');
    return;
  }

  const rawClient = String(u.searchParams.get('client') || '').trim().toLowerCase();
  const initialCharId = String(u.searchParams.get('charId') || '').trim().slice(0, 64);
  const rawSessionId = String(u.searchParams.get('sid') || '').trim().slice(0, 64);
  const initialDistrictId = String(u.searchParams.get('districtId') || '').trim().slice(0, 64);
  const initialInteriorId = String(u.searchParams.get('interiorId') || '').trim().slice(0, 64);
  const initialActivity = String(u.searchParams.get('activity') || '').trim().slice(0, 32);

  ws.villageSlug = slug;
  ws.villageRole = auth.role;
  ws.feudClientId = getFeudClientIdFromReq(fakeReq);
  if (ws.feudClientId) {
    feud.touchHostActivity(slug, ws.feudClientId);
  }
  ws.creatorToken = extractCreatorToken(req, slug);
  ws.clientType = ['tv', 'phone', 'stage', 'welcome'].includes(rawClient) ? rawClient : 'viewer';
  ws.isPresentation = ws.clientType === 'tv' || u.searchParams.get('presentation') === '1';
  ws.presenceSessionId = rawSessionId || ws.feudClientId || `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  ws.activeCharId = '';
  ws.connectedAt = Date.now();
  ws.lastLocAt = Date.now();
  ws.followingShared = !initialDistrictId;
  ws.isAlive = true;

  const village = store.getVillage(slug);
  const initDistricts = catalog.getDistrictsForVillage(village);
  const curSpot = resolveSpotWithDistrictId(villageFamilySpots.get(slug) || null, initDistricts);
  ws.locDistrictId = initialDistrictId || curSpot?.districtId || initDistricts[0]?.id || 'gingerbread';
  ws.locInteriorId = initialInteriorId || (initialDistrictId ? '' : curSpot?.interiorId || '');
  ws.locActivity = initialActivity || (ws.clientType === 'welcome' ? 'welcome' : 'village');

  if (initialCharId && (village.characters || []).some((c) => c.id === initialCharId)) {
    ws.activeCharId = initialCharId;
    markCharOnline(slug, initialCharId);
  } else if (ws.creatorToken) {
    const owned = (village.characters || []).find((c) => store.isCharacterOwnedByToken(c, ws.creatorToken));
    if (owned) {
      ws.activeCharId = owned.id;
      markCharOnline(slug, owned.id);
    }
  }

  ws.on('pong', () => {
    ws.isAlive = true;
    if (ws.feudClientId) {
      feud.touchHostActivity(slug, ws.feudClientId);
    }
  });

  ws.on('message', (raw) => {
    if (ws.feudClientId) {
      feud.touchHostActivity(slug, ws.feudClientId);
    }
    try {
      const msg = JSON.parse(String(raw || ''));
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'presence:identify' || msg.type === 'presence:location') {
        const curVillage = store.getVillage(slug);
        let changed = false;

        if (msg.charId !== undefined) {
          const nextCharId = String(msg.charId || '').trim().slice(0, 80);
          const matched = nextCharId ? (curVillage.characters || []).find((c) => c.id === nextCharId) : null;
          const prevCharId = ws.activeCharId;
          ws.activeCharId = matched ? matched.id : '';
          if (ws.activeCharId) markCharOnline(slug, ws.activeCharId);
          if (ws.activeCharId !== prevCharId) {
            changed = true;
            if (matched) {
              const joinKey = `${slug}:${matched.id}`;
              const lastAt = recentPresenceJoins.get(joinKey) || 0;
              if (Date.now() - lastAt > 45_000) {
                recentPresenceJoins.set(joinKey, Date.now());
                const joinPresence = getVillagePresence(slug);
                broadcastToVillage(slug, {
                  type: 'presence:joined',
                  eventId: `join-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                  charId: matched.id,
                  name: matched.name,
                  clientType: ws.clientType,
                  presence: joinPresence,
                  at: Date.now(),
                });
              }
            }
          }
        }

        if (msg.districtId !== undefined || msg.interiorId !== undefined || msg.activity !== undefined || msg.isPresentation !== undefined || msg.followingShared !== undefined) {
          const curDists = catalog.getDistrictsForVillage(curVillage);
          const nextDistId = msg.districtId !== undefined ? String(msg.districtId || '').trim().slice(0, 64) : ws.locDistrictId;
          const nextIntId = msg.interiorId !== undefined ? String(msg.interiorId || '').trim().slice(0, 64) : ws.locInteriorId;
          const nextAct = msg.activity !== undefined ? String(msg.activity || 'village').trim().slice(0, 32) : ws.locActivity;
          const validDist = curDists.some((d) => d.id === nextDistId) ? nextDistId : ws.locDistrictId;

          if (validDist !== ws.locDistrictId || nextIntId !== ws.locInteriorId || nextAct !== ws.locActivity) {
            ws.locDistrictId = validDist;
            ws.locInteriorId = nextIntId;
            ws.locActivity = nextAct;
            ws.lastLocAt = Date.now();
            changed = true;
          }
          if (typeof msg.isPresentation === 'boolean') {
            ws.isPresentation = msg.isPresentation;
          }
          if (typeof msg.followingShared === 'boolean') {
            ws.followingShared = msg.followingShared;
          }
        }

        if (changed) {
          broadcastToVillage(slug, { type: 'presence:update', presence: getVillagePresence(slug) });
        }
        if (ws.activeCharId && ws.clientType !== 'tv' && !ws.isPresentation) {
          const missed = consumePendingSnowballsForChar(slug, ws.activeCharId);
          for (const ev of missed) {
            try {
              ws.send(JSON.stringify({ ...ev, replayedOnReconnect: true }));
            } catch (_) {}
          }
        }
        return;
      }
      if (sketchRoutes.handleSketchWsMessage(ws, slug, msg, { broadcastToVillage, store })) {
        return;
      }
    } catch (_) {}
  });

  ws.on('close', () => {
    broadcastToVillage(slug, { type: 'presence:update', presence: getVillagePresence(slug) });
  });

  const safeState = store.sanitizeVillageForRole(village, { role: auth.role, creatorToken: ws.creatorToken });
  const presence = getVillagePresence(slug);
  const ctrl = getSharedControl(slug);
  const pendingInvites = ws.activeCharId ? inviteManager.listActiveInvitesForChar(slug, ws.activeCharId) : [];
  const pendingSnowballs =
    ws.activeCharId && ws.clientType !== 'tv' && !ws.isPresentation
      ? consumePendingSnowballsForChar(slug, ws.activeCharId)
      : [];
  ws.send(
    JSON.stringify({
      type: 'state:sync',
      state: safeState,
      role: auth.role,
      policy: compliance.getVillageFeaturePolicy(village),
      districts: initDistricts,
      zones: catalog.getAllZonesForVillage(village),
      feud: feud.getPublicState(slug),
      feudAccess: getFeudAccessForClient(slug, auth.role, ws.feudClientId),
      sketch: sketchEngine.getPublicState(slug, { includeStrokes: true, village }),
      ai: getAiStatus(village),
      giftPass: giftPass.getGiftPassSummary(village),
      presence,
      pendingInvites,
      pendingSnowballs,
      inviteReasons: familyPresence.getInviteReasons({
        sketchInstalled: sketchBridge.detectInstalledSketchEngine().installed,
        toyboxEnabled: toyboxLaunch.isToyboxLaunchEnabled(),
      }),
      familySpot: villageFamilySpots.get(slug) || null,
      sharedControl: { hostOnlyTravel: Boolean(ctrl.hostOnlyTravel) },
      santaLiveState: giftPass.getSantaLiveState(village),
      treeSummary: ornamentStore.getTreeSummary(slug),
      scavengerSummary: scavengerStore.getScavengerSummary(slug),
    })
  );
  broadcastToVillage(slug, { type: 'presence:update', presence });
  if (ws.activeCharId) {
    const ch = (village.characters || []).find((c) => c.id === ws.activeCharId);
    if (ch) {
      const joinKey = `${slug}:${ch.id}`;
      const lastAt = recentPresenceJoins.get(joinKey) || 0;
      if (Date.now() - lastAt > 45_000) {
        recentPresenceJoins.set(joinKey, Date.now());
        broadcastToVillage(slug, {
          type: 'presence:joined',
          eventId: `join-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          charId: ch.id,
          name: ch.name,
          clientType: ws.clientType,
          presence,
          at: Date.now(),
        });
      }
    }
  }
});

const pingInterval = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 25000);
if (pingInterval.unref) pingInterval.unref();
wss.on('close', () => clearInterval(pingInterval));

function detectLanIpv4Addresses() {
  try {
    const nets = os.networkInterfaces();
    const preferred = [];
    const fallback = [];
    for (const [iface, addrs] of Object.entries(nets || {})) {
      for (const info of addrs || []) {
        if (!info || info.internal || info.family !== 'IPv4' || !info.address) continue;
        // Prefer typical home/office Wi-Fi LAN ranges over container bridge interfaces
        if (/^(192\.168\.|10\.)/.test(info.address) && !/docker|br-|veth/i.test(iface)) {
          preferred.push(info.address);
        } else {
          fallback.push(info.address);
        }
      }
    }
    return [...preferred, ...fallback];
  } catch (_) {
    return [];
  }
}

function isLoopbackUrl(urlStr) {
  try {
    const u = new URL(String(urlStr || ''));
    const h = u.hostname.toLowerCase();
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]' || h === '0.0.0.0';
  } catch (_) {
    return false;
  }
}

function getBaseUrl(req) {
  const configured = String(process.env.PUBLIC_URL || '').trim();
  if (configured) return configured.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto']?.split(',')[0] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host']?.split(',')[0] || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function buildNetworkHint(req) {
  const baseUrl = getBaseUrl(req);
  const usingPublicUrl = Boolean(String(process.env.PUBLIC_URL || '').trim());
  const loopback = isLoopbackUrl(baseUrl);
  const lanIps = loopback ? detectLanIpv4Addresses() : [];
  const suggestedLanUrl = lanIps[0] ? `http://${lanIps[0]}:${PORT}` : null;
  const skipsDotenv = process.env.HOLIDAY_WORLD_SKIP_DOTENV === '1';
  let warning = null;
  if (loopback) {
    if (skipsDotenv) {
      warning = suggestedLanUrl
        ? `This QR code points to ${baseUrl}, which only works on this computer. To connect phones on the same Wi-Fi, open ${suggestedLanUrl}/tv (or ${suggestedLanUrl}) on this device, or restart with PUBLIC_URL=${suggestedLanUrl} in your shell (npm run demo skips .env).`
        : `This QR code points to ${baseUrl}, which only works on this computer. To connect phones on the same Wi-Fi, open Holiday World using your computer’s LAN IP, or pass PUBLIC_URL=http://<your-lan-ip>:${PORT} in your shell when starting npm run demo (npm run demo skips .env).`;
    } else {
      warning = suggestedLanUrl
        ? `This QR code points to ${baseUrl}, which only works on this computer. To connect phones on the same Wi-Fi, open ${suggestedLanUrl}/tv (or ${suggestedLanUrl}) on this device, or set PUBLIC_URL=${suggestedLanUrl} in .env (or your shell/Docker env) and restart.`
        : `This QR code points to ${baseUrl}, which only works on this computer. To connect phones on the same Wi-Fi, open Holiday World using your computer’s LAN IP, or set PUBLIC_URL=http://<your-lan-ip>:${PORT} in .env (or your shell/Docker env) and restart.`;
    }
  }
  return {
    baseUrl,
    usingPublicUrl,
    isLocalhost: loopback,
    suggestedLanUrl,
    warning,
  };
}

function resolveSlug(req) {
  return req.verifiedSlug || store.sanitizeSlug(req.params.slug || req.query.village || req.body?.village || store.DEFAULT_SLUG);
}

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    demoMode: compliance.isDemoMode(),
    villages: store.listVillages().length,
    retentionCleanupEnabled: compliance.isRetentionCleanupEnabled(),
    ai: getAiStatus(),
  });
});

// Shareable Village Page Routes (Strict existence, family password gate redirect, capability-token cookie exchange + URL scrubbing!)
function serveVillagePage(fileName, minRole = 'guest') {
  return (req, res) => {
    const access = checkVillageAccess(req, req.params.slug, { explicitRequiredOnGiftHost: true });
    if (!access.ok) {
      return res.redirect(302, giftPass.isGiftLandingHost(req) ? '/' : '/christmas');
    }
    const auth = resolveVillageAuth(req, access.slug);
    if (!auth.ok && auth.familyGateRequired) {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.redirect(302, getFamilyWelcomeRedirectUrl(access.slug, req.originalUrl));
    }
    if (!auth.ok || !hasMinRole(auth.role, minRole)) {
      return res
        .status(403)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Private Christmas World</title><style>body{font-family:system-ui,sans-serif;background:#101d2e;color:#fff8eb;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center}.card{max-width:460px;padding:28px;border-radius:20px;background:#192c46;border:2px solid #e8bd5a}a{color:#fae1a3;font-weight:700}</style></head><body><div class="card"><h1>🎄 Private Holiday World</h1><p>${
            auth.ok
              ? 'This link is for the Family Picture Book only. Ask your host for the Guest Invite link or scan their TV QR code to join the studio and play!'
              : 'This Christmas World is private. Ask your host to resend their invite link or scan their TV QR code.'
          }</p><p><a href="/christmas">← Back to Christmas World</a></p></div></body></html>`
        );
    }

    // Exchange query token (?h=, ?g=, ?b=) into HttpOnly cookie and scrub token from browser URL bar!
    if (auth.fromQuery && auth.token) {
      setAuthCookie(res, req, access.slug, auth.token);
      const cleanParams = new URLSearchParams();
      for (const [k, v] of Object.entries(req.query || {})) {
        if (['h', 'g', 'b', 't', 'token', 'code'].includes(k)) continue;
        cleanParams.set(k, String(v));
      }
      const qs = cleanParams.toString();
      return res.redirect(302, qs ? `${req.path}?${qs}` : req.path);
    }

    ensureFeudClientId(req, res);
    if (familyGate.isFamilyGateEnabled(auth.village)) {
      res.setHeader('Cache-Control', 'private, no-store');
    }
    return res.sendFile(path.join(__dirname, 'public', fileName));
  };
}

function serveFlagshipPage(fileName) {
  return (req, res) => {
    if (giftPass.isGiftLandingHost(req)) {
      return res.redirect(302, '/');
    }
    const auth = resolveVillageAuth(req, store.DEFAULT_SLUG);
    if (!auth.ok && auth.familyGateRequired) {
      res.setHeader('Cache-Control', 'private, no-store');
      return res.redirect(302, getFamilyWelcomeRedirectUrl(store.DEFAULT_SLUG, req.originalUrl));
    }
    ensureFeudClientId(req, res);
    return res.sendFile(path.join(__dirname, 'public', fileName));
  };
}

app.get('/v/:slug', serveVillagePage('index.html', 'guest'));
app.get('/v/:slug/tv', serveVillagePage('index.html', 'guest'));
app.get('/v/:slug/feud', serveVillagePage('index.html', 'guest'));
app.get('/v/:slug/join', serveVillagePage('join.html', 'guest'));
app.get('/v/:slug/tree', serveVillagePage('family-tree.html', 'guest'));
app.get('/v/:slug/games', serveVillagePage('games.html', 'guest'));
app.get('/v/:slug/keepsake', serveVillagePage('keepsake.html', 'book'));
app.get('/v/:slug/book', serveVillagePage('keepsake.html', 'book'));
app.get('/tv', serveFlagshipPage('index.html'));
app.get('/feud', serveFlagshipPage('index.html'));
app.get('/join', serveFlagshipPage('join.html'));
app.get('/tree', serveFlagshipPage('family-tree.html'));
app.get('/games', serveFlagshipPage('games.html'));
app.get('/keepsake', serveFlagshipPage('keepsake.html'));
app.get('/book', serveFlagshipPage('keepsake.html'));
sketchRoutes.mountSketchPageRoutes(app, { giftPass, serveVillagePage, serveFlagshipPage });

// =========================================================================
// Family Password Gate Public Status / Unlock / Lock APIs
// (Strictly zero private family photos, names, or secrets leaked before unlock!)
// =========================================================================
app.get('/api/family/status', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  const wantedSlug = String(req.query.village || '').trim() || resolveDefaultFamilySlug();
  const access = checkVillageAccess(req, wantedSlug, { explicitRequiredOnGiftHost: true });
  if (!access.ok) {
    return res.status(404).json({ error: 'Family world not found' });
  }
  const auth = resolveVillageAuth(req, access.slug);
  const gatePreview = familyGate.getPublicGatePreview(auth.village);
  const slugEnc = encodeURIComponent(access.slug);

  const pendingClaimsCount =
    auth.ok && auth.role === 'admin'
      ? (auth.village.claimRequests || []).filter((r) => r && r.status === 'pending').length
      : 0;
  const treeSummary = auth.ok ? ornamentStore.getTreeSummary(access.slug) : null;
  const scavengerSummary = auth.ok ? scavengerStore.getScavengerSummary(access.slug) : null;

  return res.json({
    slug: access.slug,
    gate: gatePreview,
    unlocked: Boolean(auth.ok),
    role: auth.ok ? auth.role : 'none',
    isAdmin: auth.ok && auth.role === 'admin',
    isRealAdmin: Boolean(auth.isRealAdmin),
    adminGuestPreview: Boolean(auth.adminGuestPreview),
    pendingClaimsCount,
    treeSummary,
    scavengerSummary,
    routes: {
      welcomeUrl: ROOT_REDIRECT_SLUG === access.slug ? '/' : `/v/${slugEnc}/welcome`,
      villageUrl: `/v/${slugEnc}`,
      tvBigScreenUrl: `/v/${slugEnc}/tv`,
      treeUrl: `/v/${slugEnc}/tree`,
      treeTvUrl: `/v/${slugEnc}/tree?tv=1`,
      gamesUrl: `/v/${slugEnc}/games`,
      gamesPhoneUrl: `/v/${slugEnc}/join?tab=play&section=games`,
      studioUrl: `/v/${slugEnc}/join?tab=studio`,
      findCharacterUrl: `/v/${slugEnc}/join?tab=play&find=1`,
      playPhoneUrl: `/v/${slugEnc}/join?tab=play`,
      worldPhoneUrl: `/v/${slugEnc}/join?tab=world`,
      mobileCardUrl: `/v/${slugEnc}/join?tab=cards`,
      snowballPhoneUrl: `/v/${slugEnc}/join?tab=play&focus=snowball`,
      mapUrl: `/v/${slugEnc}?open=map`,
      portraitUrl: `/v/${slugEnc}?open=poster`,
      feudUrl: `/v/${slugEnc}/feud`,
      feudPhoneUrl: `/v/${slugEnc}/join?tab=feud`,
      guestbookUrl: `/v/${slugEnc}/book#guestbook-section`,
      bookUrl: `/v/${slugEnc}/book`,
    },
  });
});

app.post('/api/family/unlock', familyUnlockLimiter, (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  const wantedSlug = String(req.body?.village || req.query?.village || '').trim() || resolveDefaultFamilySlug();
  const access = checkVillageAccess(req, wantedSlug, { explicitRequiredOnGiftHost: true });
  if (!access.ok) {
    return res.status(404).json({ error: 'Family world not found' });
  }
  const village = store.getVillage(access.slug);
  if (!familyGate.isFamilyGateEnabled(village)) {
    return res.json({ ok: true, unlocked: true, slug: access.slug, gateEnabled: false });
  }

  const password = String(req.body?.password || '');
  if (!familyGate.verifyVillagePassword(village, password)) {
    return res.status(401).json({
      error: 'That password doesn’t match — please check the invite note from your village host!',
      invalidPassword: true,
    });
  }

  const remember = req.body?.remember !== false;
  const gate = familyGate.normalizeFamilyGate(village.familyGate, access.slug);
  setFamilySessionCookie(res, req, access.slug, gate.sessionVersion, { remember });

  const fallback = ROOT_REDIRECT_SLUG === access.slug ? '/' : `/v/${encodeURIComponent(access.slug)}/welcome`;
  const nextUrl = familyGate.sanitizeNextPath(req.body?.next, fallback);
  return res.json({
    ok: true,
    unlocked: true,
    slug: access.slug,
    remember,
    nextUrl,
  });
});

app.post('/api/family/lock', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const wantedSlug = String(req.body?.village || req.query?.village || '').trim() || resolveDefaultFamilySlug();
  const cleanSlug = store.sanitizeSlug(wantedSlug);
  clearFamilySessionCookie(res, req, cleanSlug);
  return res.json({ ok: true, locked: true, slug: cleanSlug });
});

// Single-use 60-second HMAC-signed transfer endpoint for explicitly chosen reusable original drawings
// (used only when optional external Toybox integration is configured via TOYBOX_APP_URL + TOYBOX_LAUNCH_SECRET).
app.get('/api/games/reusable-art/:token', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  const cfg = toyboxLaunch.getToyboxConfig();
  if (!cfg.enabled) {
    return res.status(503).json({ ok: false, error: 'External Toybox asset handoff is not enabled.' });
  }
  const verified = toyboxLaunch.consumeDrawingTransferToken(req.params.token, cfg.secret);
  if (!verified.valid) {
    return res.status(403).json({ ok: false, error: 'Invalid, expired, or already used drawing transfer token.' });
  }
  const loaded = sketchBridge.readReusableDrawingBuffer(verified.payload.slug, verified.payload.assetId, {
    variant: 'original',
  });
  if (!loaded || !loaded.buffer) {
    return res.status(404).json({ ok: false, error: 'Original drawing asset not found.' });
  }
  res.setHeader('Content-Type', loaded.mime || 'image/png');
  return res.send(loaded.buffer);
});

// Zero-Cost Demo Mode Reset (restores ONLY the bundled fictional sample village when DEMO_MODE=true)
app.post('/api/demo/reset', async (req, res) => {
  if (!compliance.isDemoMode()) {
    return res.status(403).json({
      ok: false,
      error: 'Demo reset is disabled outside Zero-Key Demo Mode (DEMO_MODE=true).',
    });
  }
  try {
    const requested = req.body?.village || req.query?.village;
    const slug = store.sanitizeSlug(requested || store.DEFAULT_SLUG);
    if (slug !== store.DEFAULT_SLUG) {
      return res.status(403).json({
        ok: false,
        error: 'Demo reset can only reset the configured default fictional demo village.',
      });
    }
    // Underlying seeder inspects disk state directly and refuses non-demo or ambiguous state even with force=true
    await demoSeed.seedDemoVillage(slug, { force: true });
    const refreshed = store.getVillage(slug);
    feud.closeGame(slug);
    feud.resetToLobby(slug, refreshed.characters || []);
    sketchEngine.closeGame(slug);
    sketchEngine.resetToLobby(slug);
    villageFamilySpots.delete(slug);
    const districts = catalog.getDistrictsForVillage(refreshed);
    const zones = catalog.getAllZonesForVillage(refreshed);
    broadcastToVillage(slug, { type: 'state:sync', state: refreshed, districts, zones });
    broadcastFeud(slug);
    return res.json({
      ok: true,
      demoMode: true,
      slug,
      characters: (refreshed.characters || []).length,
      posters: (refreshed.posters || []).length,
    });
  } catch (err) {
    const status = err?.name === 'DemoIsolationError' ? (err.status || 403) : 500;
    return res.status(status).json({
      ok: false,
      code: err?.code || undefined,
      error: err.message || 'Could not reset demo village',
    });
  }
});

// Public Takedown & Privacy Info
app.get('/api/takedown-info', (_req, res) => {
  const contact = compliance.getTakedownContact();
  res.json({
    takedownContact: contact,
    socialExpiresAt: compliance.getSocialExpiresAt(),
    socialExpiresLabel: compliance.DEFAULT_SOCIAL_EXPIRES_LABEL,
    sourcePhotoTtlHours: compliance.getSourcePhotoTtlHours(),
    retentionCleanupEnabled: compliance.isRetentionCleanupEnabled(),
    selfService: [
      'Creators can remove their own character (and all files belonging solely to it) from the Character tab.',
      'Hosts can delete any character, memory, or delete their entire Christmas World early from Host Settings.',
      'Creators and hosts can purge original sculpting photos early without losing sculpted characters.',
    ],
    limitations: [
      'Copies already downloaded by guests onto their own devices cannot be recalled remotely.',
      'Shared group portraits or group movies that include multiple guests are not silently deleted when one guest removes their character; hosts or takedown requests can remove shared creations explicitly.',
      'Upstream AI providers receive inputs strictly to generate requested outputs (fal.ai requests include X-Fal-Store-IO: 0 and 1-hour media expiration headers); provider infrastructure logs/backups follow provider policies.',
    ],
  });
});

// Public Gift Pass Config (never exposes secret codes; fails closed when gift redemption is unconfigured!)
app.get('/api/gift/config', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const rawCode = String(req.query.code || '').trim();
  const giftCodeRequired = giftPass.isGiftCodeRequired();
  const giftCodeConfigured = giftPass.hasConfiguredGiftCodes();
  const baseInfo = {
    giftCodeRequired,
    giftCodeConfigured,
    demoMode: compliance.isDemoMode(),
    contactUrl: giftPass.ALCHEMY_CONTACT_URL,
    githubUrl: giftPass.PUBLIC_REPO_URL,
    socialExpiresAt: compliance.getSocialExpiresAt(),
    socialExpiresLabel: compliance.DEFAULT_SOCIAL_EXPIRES_LABEL,
    sourcePhotoTtlHours: compliance.getSourcePhotoTtlHours(),
  };

  if (giftCodeRequired && !giftCodeConfigured) {
    const check = giftPass.checkCodeRedemption(rawCode, 0);
    return res.status(503).json({
      ...baseInfo,
      valid: false,
      failClosed: true,
      unconfigured: true,
      error: check.error,
    });
  }

  if (!rawCode) {
    return res.json({
      ...baseInfo,
      neutral: true,
      valid: giftCodeRequired ? null : true,
      tier: giftCodeRequired ? null : 'deluxe',
      tierLabel: 'Holiday World Gift Pass',
      limits: null,
      soldOut: false,
      santaMaxSeconds: compliance.getSocialSantaMaxSeconds(),
    });
  }

  const existingCount = store
    .listVillages()
    .filter((v) => String(v.giftCodeUsed || '').toUpperCase() === rawCode.toUpperCase()).length;
  const check = giftPass.checkCodeRedemption(rawCode, existingCount);

  if (check.failClosed) {
    return res.status(503).json({
      ...baseInfo,
      valid: false,
      failClosed: true,
      unconfigured: Boolean(check.unconfigured),
      error: check.error,
    });
  }

  if (check.config) {
    const isSocial = check.config.tier === 'social';
    return res.json({
      ...baseInfo,
      neutral: false,
      valid: true,
      tier: check.config.tier,
      tierLabel: check.config.tierLabel,
      limits: giftPass.getLimitsForTier(check.config.tier),
      maxVillages: check.config.maxVillages,
      remainingVillages: check.remainingVillages,
      soldOut: !check.allowed && Boolean(check.codeLimitReached),
      expiresLabel: isSocial ? compliance.DEFAULT_SOCIAL_EXPIRES_LABEL : null,
      santaMaxSeconds: isSocial ? compliance.getSocialSantaMaxSeconds() : null,
      message: !check.allowed ? check.error : null,
    });
  }

  return res.json({
    ...baseInfo,
    neutral: false,
    valid: false,
    invalidCode: true,
    tier: null,
    tierLabel: 'Holiday World Gift Pass',
    limits: null,
    soldOut: false,
    message: check.error,
  });
});

// Private Super-Admin Console & Signed HttpOnly Cookie Auth (never leaks credentials in URLs!)
const adminAuthLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Too many admin sign-in attempts — please wait a few minutes and try again.',
});

app.get('/admin', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('/api/admin/session', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const realAdmin = isAdminRequest(req);
  const guestPreview = realAdmin && isAdminGuestPreview(req);
  res.json({
    configured: giftPass.isAdminConfigured(),
    isAdmin: realAdmin && !guestPreview,
    isRealAdmin: realAdmin,
    adminGuestPreview: guestPreview,
  });
});

app.post('/api/admin/session', adminAuthLimiter, (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!giftPass.isAdminConfigured()) {
    return res.status(503).json({
      error: 'Host admin authentication is not configured. Set a strong ADMIN_KEY in .env to enable /admin.',
      unconfigured: true,
    });
  }
  const code = String(req.body?.code || req.headers['x-admin-code'] || '').trim();
  if (!giftPass.validateAdminCode(code)) {
    return res.status(401).json({ error: 'Invalid admin key.' });
  }
  setAdminSessionCookie(res, req);
  setAdminPreviewCookie(res, req, false);
  res.json({ ok: true, isAdmin: true, isRealAdmin: true, adminGuestPreview: false });
});

app.post('/api/admin/preview', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Super-Admin sign-in required.' });
  }
  const enableGuestPreview = Boolean(req.body?.guestPreview);
  setAdminPreviewCookie(res, req, enableGuestPreview);
  res.json({
    ok: true,
    isAdmin: !enableGuestPreview,
    isRealAdmin: true,
    adminGuestPreview: enableGuestPreview,
  });
});

app.post('/api/admin/logout', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  clearAdminSessionCookies(res, req);
  res.json({ ok: true, isAdmin: false, isRealAdmin: false, adminGuestPreview: false });
});

// Admin Overview of All Gifted Family Villages, Per-Code Campaigns & Spend
// Protected strictly by ALCHEMY_ADMIN_KEY (header/query or signed HttpOnly admin cookie — never secondary/Social/Test codes!)
app.get('/api/admin/gifts', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  const ledger = giftPass.readLedger();
  const villages = store.listVillages().map((v) => ({
    ...v,
    familyBudget: v.familyGateEnabled ? giftPass.getFamilyWorldBudgetSummary(store.getVillage(v.slug), ledger) : null,
  }));
  const campaigns = giftPass.getCampaignSummary(villages);
  const budget = giftPass.getBudgetStatusSummary();
  const totalEstimatedSpendUsd =
    Math.round(villages.reduce((acc, v) => acc + (v.giftUsage?.estimatedSpendUsd || 0), 0) * 100) / 100;
  res.json({
    todaySpendUsd: budget.dailySpendUsd,
    dailySpendCapUsd: budget.dailySpendCapUsd,
    budget,
    totalVillages: villages.length,
    giftedVillagesCount: villages.filter((v) => v.slug !== store.DEFAULT_SLUG).length,
    totalEstimatedSpendUsd,
    campaigns,
    tierLimits: giftPass.TIER_LIMITS,
    limits: giftPass.SOCIAL_LIMITS,
    retentionCleanupEnabled: compliance.isRetentionCleanupEnabled(),
    ledger,
    villages,
  });
});

// Admin-Only Reconciliation for Uncertain Provider Jobs
app.post('/api/admin/reservations/:id/reconcile', (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  const outcome = req.body?.outcome === 'release' ? 'release' : 'commit';
  const actualCostUsd = req.body?.actualCostUsd !== undefined ? Number(req.body.actualCostUsd) : null;
  const note = String(req.body?.note || '').slice(0, 140);
  const rec = giftPass.reconcileReservation(req.params.id, outcome, actualCostUsd, note);
  if (!rec) return res.status(404).json({ error: 'Reservation not found or already finalized' });
  res.json({ ok: true, reservation: rec });
});

// Admin-Only Per-Village Private Santa Camera Eligibility (NEVER allowed on Social worlds!)
app.post('/api/admin/villages/:slug/camera-eligibility', (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  if (!store.villageExists(req.params.slug) && req.params.slug !== store.DEFAULT_SLUG) {
    return res.status(404).json({ error: 'Village not found' });
  }
  try {
    const santaCamera = store.setVillageCameraEligibility(req.params.slug, Boolean(req.body?.eligible));
    const v = store.getVillage(req.params.slug);
    res.json({ ok: true, slug: v.slug, santaCamera, policy: compliance.getVillageFeaturePolicy(v) });
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

// Admin-Only Family Password Gate, Session Revocation & Separate Family World Budget Controls
app.get('/api/admin/villages/:slug/family-gate', (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  if (!store.villageExists(req.params.slug) && req.params.slug !== store.DEFAULT_SLUG) {
    return res.status(404).json({ error: 'Village not found' });
  }
  const v = store.getVillage(req.params.slug);
  return res.json({
    ok: true,
    slug: v.slug,
    familyGate: familyGate.sanitizeFamilyGateForClient(v, { isAdmin: true }),
    familyBudget: giftPass.getFamilyWorldBudgetSummary(v),
    welcomeUrl: ROOT_REDIRECT_SLUG === v.slug ? '/' : `/v/${encodeURIComponent(v.slug)}/welcome`,
  });
});

app.post('/api/admin/villages/:slug/family-gate', (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  if (!store.villageExists(req.params.slug) && req.params.slug !== store.DEFAULT_SLUG) {
    return res.status(404).json({ error: 'Village not found' });
  }
  try {
    const body = req.body || {};
    const updatedGate = store.updateFamilyGate(req.params.slug, {
      enabled: body.enabled,
      newPassword: body.newPassword !== undefined ? body.newPassword : body.password,
      revokeAllSessions: Boolean(body.revokeAllSessions),
      passwordHint: body.passwordHint,
      welcomeTitle: body.welcomeTitle,
      welcomeSignedBy: body.welcomeSignedBy,
      featuredCard: body.featuredCard,
      budget: body.budget,
    });
    const v = store.getVillage(req.params.slug);
    return res.json({
      ok: true,
      slug: v.slug,
      familyGate: updatedGate,
      familyBudget: giftPass.getFamilyWorldBudgetSummary(v),
      welcomeUrl: ROOT_REDIRECT_SLUG === v.slug ? '/' : `/v/${encodeURIComponent(v.slug)}/welcome`,
    });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Could not update family password gate' });
  }
});

// ADMIN-ONLY: Sync upgraded Holiday World Live Santa v4 prompt + room tools to ElevenLabs
app.post('/api/admin/santa/sync-agent', async (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  if (!elevenlabs.isEnabled()) {
    return res.status(503).json({ error: 'ElevenLabs API key is not configured on this server' });
  }
  try {
    const synced = await elevenlabs.syncSantaAgentPrompt();
    return res.json({ ok: true, ...synced });
  } catch (err) {
    console.error('Admin Santa agent sync error:', err.message);
    return res.status(502).json({ error: err.message || 'Could not sync Santa agent' });
  }
});

// Admin-Only Retention Cleanup Trigger (still guarded by ENABLE_RETENTION_CLEANUP=true unless dryRun=true!)
app.post('/api/admin/retention/run', (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  const dryRun = req.body?.dryRun !== false;
  const report = store.runRetentionCleanup({ dryRun, forceRun: dryRun });
  res.json({ ok: true, report });
});

// Admin-Only Village Cleanup (protects flagship & protected villages by default)
app.delete('/api/admin/villages/:slug', (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  const allowProtected = req.query.forceProtected === '1';
  const result = store.deleteVillageComplete(req.params.slug, { allowProtected });
  if (!result.deleted) return res.status(result.protected ? 403 : 400).json(result);
  res.json({ ok: true, ...result });
});

// Admin-Only Family Village Cloner
app.post('/api/admin/villages/clone-family', (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  try {
    const result = store.cloneFamilyVillage({
      sourceSlug: req.body?.sourceSlug || store.DEFAULT_SLUG,
      targetSlug: req.body?.targetSlug || `${store.DEFAULT_SLUG}-clone`,
      partyTitle: req.body?.partyTitle || 'Holiday World Village',
      partySubtitle: req.body?.partySubtitle || 'Season’s Greetings • Holiday World',
      characterNames: Array.isArray(req.body?.characterNames) ? req.body.characterNames : [],
      posterIds: Array.isArray(req.body?.posterIds) ? req.body.posterIds : null,
      preferAlchemyStyle: false,
      overwrite: Boolean(req.body?.overwrite),
    });
    const links = buildVillageLinks(req, result.state);
    res.status(201).json({
      ok: true,
      slug: result.state.slug,
      copiedCharacters: result.copiedCharacters,
      copiedPosters: result.copiedPosters,
      copiedFiles: result.copiedFiles,
      ...links,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Admin-Only Remote Village Hydrator (mirrors an existing village + media into this service's volume)
app.post('/api/admin/villages/sync-from-url', async (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  try {
    const sourceBaseUrl = String(req.body?.sourceBaseUrl || '').trim().replace(/\/+$/, '');
    const sourceSlug = store.sanitizeSlug(req.body?.sourceSlug || store.DEFAULT_SLUG);
    const targetSlug = store.sanitizeSlug(req.body?.targetSlug || sourceSlug);
    if (!sourceBaseUrl || !/^https?:\/\//i.test(sourceBaseUrl)) {
      return res.status(400).json({ error: 'Valid sourceBaseUrl is required' });
    }

    const stResp = await fetch(`${sourceBaseUrl}/api/state?village=${encodeURIComponent(sourceSlug)}`);
    if (!stResp.ok) {
      return res.status(502).json({ error: `Upstream state returned HTTP ${stResp.status}` });
    }
    const stJson = await stResp.json();
    const srcState = stJson?.state;
    if (!srcState || typeof srcState !== 'object') {
      return res.status(502).json({ error: 'Upstream returned invalid village state' });
    }

    const { uploads } = store.getVillageDir(targetSlug);
    const srcPrefix = `/media/${sourceSlug}/`;
    const dstPrefix = `/media/${targetSlug}/`;
    const mediaFiles = new Set();

    function collectMedia(node) {
      if (typeof node === 'string' && node.startsWith(srcPrefix)) {
        mediaFiles.add(path.basename(node));
        return `${dstPrefix}${path.basename(node)}`;
      }
      if (Array.isArray(node)) return node.map(collectMedia);
      if (node && typeof node === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(node)) out[k] = collectMedia(v);
        return out;
      }
      return node;
    }

    const cloned = collectMedia(srcState);
    let downloaded = 0;
    let failed = 0;
    for (const fname of mediaFiles) {
      const destPath = path.join(uploads, fname);
      if (fs.existsSync(destPath) && fs.statSync(destPath).size > 0) {
        downloaded++;
        continue;
      }
      try {
        const mr = await fetch(`${sourceBaseUrl}${srcPrefix}${encodeURIComponent(fname)}`);
        if (mr.ok) {
          const buf = Buffer.from(await mr.arrayBuffer());
          fs.writeFileSync(destPath, buf);
          downloaded++;
        } else {
          failed++;
        }
      } catch (_) {
        failed++;
      }
    }

    for (const c of cloned.characters || []) {
      if (c.talkingVideoStatus === 'error') c.talkingVideoStatus = 'idle';
      if (c.livingVideoStatus === 'error') c.livingVideoStatus = 'idle';
    }

    const nextState = store.replaceVillageState(targetSlug, {
      ...cloned,
      slug: targetSlug,
      protected: true,
      expiresAt: null,
      accessTokens: null,
      giftMeta: {
        ...(cloned.giftMeta || {}),
        tier: 'vip',
        giftedBy: cloned.giftMeta?.giftedBy || 'Holiday World Host',
      },
      welcomeNote:
        req.body?.welcomeNote !== undefined
          ? String(req.body.welcomeNote || '').trim().slice(0, 360)
          : cloned.welcomeNote ||
            'Welcome to our Holiday World! Explore the village, throw snowballs, play Holiday Feud or Sketch & Guess, hang an ornament on our Christmas Tree, or create your own holiday miniature!',
    });

    const links = buildVillageLinks(req, nextState);
    res.status(201).json({
      ok: true,
      slug: targetSlug,
      characters: (nextState.characters || []).length,
      posters: (nextState.posters || []).length,
      customDistricts: (nextState.customDistricts || []).length,
      memories: (nextState.memories || []).length,
      downloadedFiles: downloaded,
      failedFiles: failed,
      ...links,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Sync failed' });
  }
});

// Admin-Only In-Place District Upgrade (update name, emoji, prompt, and/or upload new 2K JPEG backdrop)
app.patch('/api/admin/villages/:slug/districts/:districtId', async (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  try {
    const slug = store.sanitizeSlug(req.params.slug);
    const districtId = String(req.params.districtId || '').trim();
    const village = store.getVillage(slug);
    const existing = (village.customDistricts || []).find((d) => d.id === districtId);
    if (!existing) return res.status(404).json({ error: 'Custom district not found' });

    const { uploads } = store.getVillageDir(slug);
    const mediaPrefix = `/media/${slug}`;
    const patch = {};

    if (req.body?.name) {
      patch.name = String(req.body.name).trim().slice(0, 48);
      patch.shortName = String(req.body.shortName || patch.name).trim().slice(0, 48);
    } else if (req.body?.shortName) {
      patch.shortName = String(req.body.shortName).trim().slice(0, 48);
    }
    if (req.body?.emoji) patch.emoji = String(req.body.emoji).trim().slice(0, 6);
    if (req.body?.prompt !== undefined) patch.prompt = String(req.body.prompt || '').trim().slice(0, 800);

    if (req.body?.imageBase64) {
      const raw = String(req.body.imageBase64).replace(/^data:image\/\w+;base64,/, '');
      const buf = Buffer.from(raw, 'base64');
      if (!buf.length) return res.status(400).json({ error: 'Empty imageBase64 payload' });
      const stamp = Date.now().toString(36);
      const fname = `district-${districtId}-${stamp}.jpg`;
      fs.writeFileSync(path.join(uploads, fname), buf);
      patch.image = `${mediaPrefix}/${fname}`;
    }

    if (Array.isArray(req.body?.interiors)) {
      const nextInteriors = [];
      for (const rawInt of req.body.interiors) {
        if (!rawInt || typeof rawInt !== 'object') continue;
        const intId = String(rawInt.id || `int-${uuidv4().slice(0, 6)}`).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 40);
        let imgUrl = String(rawInt.image || '').trim();
        if (rawInt.imageBase64) {
          const rawB64 = String(rawInt.imageBase64).replace(/^data:image\/\w+;base64,/, '');
          const buf = Buffer.from(rawB64, 'base64');
          if (buf.length) {
            const stamp = Date.now().toString(36);
            const fname = `interior-${intId}-${stamp}.jpg`;
            fs.writeFileSync(path.join(uploads, fname), buf);
            imgUrl = `${mediaPrefix}/${fname}`;
          }
        }
        nextInteriors.push({
          id: intId,
          name: String(rawInt.name || 'Cozy Room').trim().slice(0, 56),
          shortName: String(rawInt.shortName || rawInt.name || 'Room').trim().slice(0, 32),
          emoji: String(rawInt.emoji || '🚪').trim().slice(0, 6),
          image: imgUrl,
          doorLabel: String(rawInt.doorLabel || `🚪 Step Inside ${rawInt.name || ''}`).trim().slice(0, 80),
          doorX: Number(rawInt.doorX ?? 44),
          doorY: Number(rawInt.doorY ?? 48),
          doorW: Number(rawInt.doorW ?? 12),
          doorH: Number(rawInt.doorH ?? 24),
          exitLabel: String(rawInt.exitLabel || '❄️ Step Back Outside!').trim().slice(0, 64),
          ambientKind: String(rawInt.ambientKind || 'hearth').trim().slice(0, 24),
          trackKey: rawInt.trackKey ? String(rawInt.trackKey).trim().slice(0, 48) : undefined,
          hasCrystalWorkbench: Boolean(rawInt.hasCrystalWorkbench),
          hasMemoryWall: rawInt.hasMemoryWall !== false,
          workbenchSpot: rawInt.workbenchSpot && typeof rawInt.workbenchSpot === 'object' ? rawInt.workbenchSpot : null,
          hotspots: Array.isArray(rawInt.hotspots) ? rawInt.hotspots : [],
        });
      }
      patch.interiors = nextInteriors;
    }

    if (Array.isArray(req.body?.hotspots)) {
      patch.hotspots = req.body.hotspots;
    }
    if (req.body?.trackKey !== undefined) {
      patch.trackKey = req.body.trackKey ? String(req.body.trackKey).trim().slice(0, 48) : null;
    }

    const nextName = patch.name || existing.name;
    const nextEmoji = patch.emoji || existing.emoji;
    patch.zones = catalog.buildDefaultZonesForDistrict(districtId, nextName, nextEmoji, existing.index);

    const updated = store.updateCustomDistrict(slug, districtId, patch);
    const updatedState = store.getVillage(slug);
    const districts = catalog.getDistrictsForVillage(updatedState);
    const zones = catalog.getAllZonesForVillage(updatedState);
    broadcastToVillage(slug, { type: 'state:sync', state: updatedState, districts, zones });
    res.json({ ok: true, district: updated, districts });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not update district' });
  }
});

// Admin-Only Family Heirloom / Easter Egg Upsert
app.post('/api/admin/villages/:slug/heirlooms', async (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  try {
    const slug = store.sanitizeSlug(req.params.slug);
    const { uploads } = store.getVillageDir(slug);
    const mediaPrefix = `/media/${slug}`;
    const id = String(req.body?.id || `hl-${uuidv4().slice(0, 8)}`).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 48);
    let imageUrl = String(req.body?.imageUrl || '').trim();
    if (req.body?.imageBase64) {
      const raw = String(req.body.imageBase64).replace(/^data:image\/\w+;base64,/, '');
      const buf = Buffer.from(raw, 'base64');
      if (buf.length) {
        const cleanJpg = await sharp(buf).rotate().resize({ width: 1600, withoutEnlargement: true }).jpeg({ quality: 92, mozjpeg: true }).toBuffer();
        const fname = `heirloom-${id}-${Date.now().toString(36)}.jpg`;
        fs.writeFileSync(path.join(uploads, fname), cleanJpg);
        imageUrl = `${mediaPrefix}/${fname}`;
      }
    }
    const existing = store.getHeirloom(slug, id);
    const entry = {
      id,
      title: String(req.body?.title || 'Family Heirloom').trim().slice(0, 80),
      subtitle: String(req.body?.subtitle || '').trim().slice(0, 90),
      story: String(req.body?.story || '').trim().slice(0, 480),
      imageUrl: imageUrl || existing?.imageUrl || '',
      roomId: String(req.body?.roomId || 'interior').trim().slice(0, 48),
      kind: req.body?.kind === 'easter-egg' ? 'easter-egg' : 'memorial',
      spotX: req.body?.spotX !== undefined ? Number(req.body.spotX) : existing?.spotX ?? null,
      spotY: req.body?.spotY !== undefined ? Number(req.body.spotY) : existing?.spotY ?? null,
      spotW: req.body?.spotW !== undefined ? Number(req.body.spotW) : existing?.spotW ?? null,
      spotH: req.body?.spotH !== undefined ? Number(req.body.spotH) : existing?.spotH ?? null,
      candles: existing?.candles ?? Number(req.body?.candles || 1),
      author: String(req.body?.author || 'Village Host').trim().slice(0, 48),
      replaceable: req.body?.replaceable !== undefined ? Boolean(req.body.replaceable) : true,
      inMemoryHalo: req.body?.inMemoryHalo !== undefined ? Boolean(req.body.inMemoryHalo) : Boolean(existing?.inMemoryHalo),
      createdAt: existing?.createdAt || Date.now(),
    };
    const saved = store.addHeirloom(slug, entry);
    const updatedState = store.getVillage(slug);
    broadcastToVillage(slug, { type: 'state:sync', state: updatedState });
    res.status(201).json({ ok: true, heirloom: saved });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not save heirloom' });
  }
});

// Admin/Host: List Pending Character Claim Requests, Unclaimed Roster, Heights, Halos & Active Recovery Codes
app.get('/api/admin/villages/:slug/claims', (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin session required' });
  }
  const slug = store.sanitizeSlug(req.params.slug);
  if (!store.villageExists(slug)) return res.status(404).json({ error: 'Village not found' });
  res.json({
    ok: true,
    slug,
    ...store.listCharacterClaims(slug),
    heightPresets: scaleMetrics.PERSON_HEIGHT_PRESETS,
    petSizes: scaleMetrics.PET_SIZE_PRESETS,
  });
});

// Admin/Host: Approve, Transfer, or Decline a Family Character Claim (Persistent across sessions/deploys, $0 AI cost)
app.post('/api/admin/villages/:slug/claims/:requestId/resolve', (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin session required' });
  }
  const slug = store.sanitizeSlug(req.params.slug);
  const action = String(req.body?.action || 'approve').trim().toLowerCase();
  const claimedByLabel = String(req.body?.claimedByLabel || '').trim().slice(0, 48);
  const result = store.resolveCharacterClaim(slug, req.params.requestId, {
    action,
    resolvedBy: 'Host',
    claimedByLabel,
  });
  if (!result.ok) return res.status(result.status || 400).json({ error: result.error });
  if (result.character) {
    broadcastToVillage(slug, { type: 'character:updated', character: result.character });
  }
  broadcastToVillage(slug, { type: 'claims:updated', pendingCount: store.listCharacterClaims(slug).pending.length });
  res.json({
    ok: true,
    action: result.action,
    request: result.request,
    claims: store.listCharacterClaims(slug),
  });
});

// Admin/Host: Revoke ownership, generate 1-tap device recovery code, or calibrate height / memorial halo ($0 AI cost)
app.post('/api/admin/villages/:slug/characters/:id/ownership', async (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin session required' });
  }
  const slug = store.sanitizeSlug(req.params.slug);
  const char = store.getCharacter(slug, req.params.id);
  if (!char) return res.status(404).json({ error: 'Character not found' });
  const action = String(req.body?.action || '').trim().toLowerCase();

  if (action === 'revoke') {
    const updated = store.revokeCharacterOwnership(slug, char.id);
    broadcastToVillage(slug, { type: 'character:updated', character: updated });
    broadcastToVillage(slug, { type: 'claims:updated', pendingCount: store.listCharacterClaims(slug).pending.length });
    return res.json({ ok: true, claims: store.listCharacterClaims(slug) });
  }

  if (action === 'assign-code') {
    const charIds = Array.isArray(req.body?.charIds) && req.body.charIds.length ? req.body.charIds : [char.id];
    const label = String(req.body?.label || char.name || '').trim().slice(0, 48);
    const created = store.createRecoveryCode(slug, { charIds, label, ttlHours: Number(req.body?.ttlHours) || 72 });
    if (!created.ok) return res.status(400).json({ error: created.error });
    return res.status(201).json({ ok: true, recovery: created.recovery, claims: store.listCharacterClaims(slug) });
  }

  if (action === 'update-meta') {
    const patch = {};
    if (req.body?.heightMeta !== undefined) {
      patch.heightMeta = scaleMetrics.normalizeHeightMeta(req.body.heightMeta, {
        subjectType: char.subjectType,
        name: char.name,
      });
    }
    if (req.body?.scaleAdjust !== undefined && Number.isFinite(Number(req.body.scaleAdjust))) {
      patch.scaleAdjust = Math.max(0.72, Math.min(1.35, Number(req.body.scaleAdjust)));
    }
    if (req.body?.inMemoryHalo !== undefined) {
      patch.inMemoryHalo = Boolean(req.body.inMemoryHalo);
    }
    if (req.body?.claimedByLabel !== undefined) {
      patch.claimedByLabel = String(req.body.claimedByLabel || '').trim().slice(0, 48);
    }
    const updated = store.updateCharacter(slug, char.id, patch);
    const { uploads } = store.getVillageDir(slug);
    await scaleMetrics.ensureCharacterSpriteMetrics(updated, { slug, uploadsDir: uploads });
    broadcastToVillage(slug, { type: 'character:updated', character: updated });
    return res.json({
      ok: true,
      character: store.sanitizeCharacterForRole(updated, { role: 'admin' }),
      claims: store.listCharacterClaims(slug),
    });
  }

  return res.status(400).json({ error: 'Unknown ownership action (use revoke, assign-code, or update-meta).' });
});

// Admin/Host: Export normalized height, sprite alpha-bounds & halo metadata for future large family Christmas portrait assembly
app.get('/api/admin/villages/:slug/portrait-export-manifest', async (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin session required' });
  }
  const slug = store.sanitizeSlug(req.params.slug);
  if (!store.villageExists(slug)) return res.status(404).json({ error: 'Village not found' });
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const items = [];
  for (const c of village.characters || []) {
    const metrics = await scaleMetrics.ensureCharacterSpriteMetrics(c, { slug, uploadsDir: uploads });
    items.push({
      id: c.id,
      name: c.name,
      subjectType: c.subjectType || 'person',
      styleId: c.styleId || 'mix',
      outfitId: c.outfitId || null,
      propId: c.propId || null,
      inMemoryHalo: Boolean(c.inMemoryHalo),
      heightMeta: scaleMetrics.normalizeHeightMeta(c.heightMeta, { subjectType: c.subjectType, name: c.name }),
      relativeHeightFactor: scaleMetrics.computeRelativeHeightFactor(c),
      scaleAdjust: Number.isFinite(Number(c.scaleAdjust)) ? Number(c.scaleAdjust) : 1,
      spriteMetrics: metrics,
      hiResHeroUrl: c.hiResHeroUrl || c.heroUrl || null,
      heroUrl: c.heroUrl || null,
      frames: c.frames || {},
    });
  }
  res.json({
    ok: true,
    slug,
    partyTitle: village.partyTitle,
    exportedAt: new Date().toISOString(),
    standardAdultInches: scaleMetrics.STANDARD_ADULT_INCHES,
    sceneScaleProfiles: scaleMetrics.SCENE_SCALE_PROFILES,
    characters: items,
  });
});

// Admin-Only Poster Removal (removes superseded family poster + its image/video files)
app.delete('/api/admin/villages/:slug/posters/:posterId', (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  const slug = store.sanitizeSlug(req.params.slug);
  const posterId = String(req.params.posterId || '').trim();
  const removed = store.removePoster(slug, posterId);
  if (!removed) return res.status(404).json({ error: 'Poster not found' });

  const { uploads } = store.getVillageDir(slug);
  for (const mediaUrl of [removed.url, removed.videoUrl]) {
    if (mediaUrl && mediaUrl.startsWith(`/media/${slug}/`)) {
      const fp = path.join(uploads, path.basename(mediaUrl));
      try { if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch (_) {}
    }
  }
  const updatedState = store.getVillage(slug);
  broadcastToVillage(slug, { type: 'state:sync', state: updatedState });
  res.json({ ok: true, removedId: posterId, remainingPosters: (updatedState.posters || []).length });
});

// Admin-Only Non-Destructive Wardrobe Asset Import (adds an approved look + optional 4-pose frames to a character's closet at $0 provider cost)
app.post(
  '/api/admin/villages/:slug/characters/:id/wardrobe-asset',
  upload.fields([
    { name: 'hero', maxCount: 1 },
    { name: 'hiResHero', maxCount: 1 },
    { name: 'idle', maxCount: 1 },
    { name: 'wave', maxCount: 1 },
    { name: 'dance', maxCount: 1 },
    { name: 'snowball', maxCount: 1 },
  ]),
  (req, res) => {
    try {
      if (!isAdminRequest(req)) {
        return res.status(401).json({ error: 'Valid admin code required' });
      }
      const slug = store.sanitizeSlug(req.params.slug);
      const char = store.getCharacter(slug, req.params.id);
      if (!char) return res.status(404).json({ error: 'Character not found' });

      const outfitId = String(req.body?.outfitId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
      const styleId = String(req.body?.styleId || char.styleId || 'mix').trim().replace(/[^a-zA-Z0-9_-]/g, '');
      const propId = String(req.body?.propId || char.propId || 'auto').trim().replace(/[^a-zA-Z0-9_-]/g, '');
      const setActive = String(req.body?.setActive ?? 'true') !== 'false';
      const heroFile = req.files?.hero?.[0];
      if (!outfitId || !heroFile?.buffer) {
        return res.status(400).json({ error: 'outfitId and hero PNG file are required' });
      }

      const { uploads } = store.getVillageDir(slug);
      const mediaPrefix = `/media/${slug}`;
      const ts = Date.now();
      const saveSlot = (file, slot) => {
        if (!file?.buffer) return null;
        const fname = `${char.id}-${outfitId}-${slot}-${ts}.png`;
        fs.writeFileSync(path.join(uploads, fname), file.buffer);
        return `${mediaPrefix}/${fname}`;
      };

      const heroUrl = saveSlot(heroFile, 'hero');
      const hiResHeroUrl = saveSlot(req.files?.hiResHero?.[0], 'hires') || heroUrl;
      const idleUrl = saveSlot(req.files?.idle?.[0], 'idle') || heroUrl;
      const waveUrl = saveSlot(req.files?.wave?.[0], 'wave');
      const danceUrl = saveSlot(req.files?.dance?.[0], 'dance');
      const snowballUrl = saveSlot(req.files?.snowball?.[0], 'snowball');

      const frames = { idle: idleUrl };
      if (waveUrl) frames.wave = waveUrl;
      if (danceUrl) frames.dance = danceUrl;
      if (snowballUrl) frames.snowball = snowballUrl;
      const hasAllPoses = Boolean(frames.idle && frames.wave && frames.dance && frames.snowball);

      // Preserve existing active look in wardrobe before activating a new one
      const wardrobe = { ...(char.wardrobe || {}) };
      if (char.outfitId && char.heroUrl) {
        const curStyle = char.styleId || 'mix';
        const curProp = char.propId || 'auto';
        const curFullKey = `${curStyle}__${char.outfitId}__${curProp}`;
        const curStyleKey = `${curStyle}__${char.outfitId}`;
        const existingCur = wardrobe[curFullKey] || wardrobe[curStyleKey] || wardrobe[char.outfitId] || {
          styleId: curStyle,
          outfitId: char.outfitId,
          propId: curProp,
          heroUrl: char.heroUrl,
          hiResHeroUrl: char.hiResHeroUrl || char.heroUrl,
          frames: char.frames || { idle: char.heroUrl },
          sheetStatus: char.sheetStatus || 'ready',
        };
        if (!wardrobe[curFullKey]) wardrobe[curFullKey] = existingCur;
        if (!wardrobe[curStyleKey]) wardrobe[curStyleKey] = existingCur;
        if (!wardrobe[char.outfitId]) wardrobe[char.outfitId] = existingCur;
      }

      const newEntry = {
        styleId,
        outfitId,
        propId,
        heroUrl,
        hiResHeroUrl,
        frames,
        sheetStatus: hasAllPoses ? 'ready' : 'none',
        importedAt: new Date().toISOString(),
      };
      wardrobe[`${styleId}__${outfitId}__${propId}`] = newEntry;
      wardrobe[`${styleId}__${outfitId}`] = newEntry;
      wardrobe[outfitId] = newEntry;

      const patch = { wardrobe };
      if (setActive) {
        patch.styleId = styleId;
        patch.outfitId = outfitId;
        patch.propId = propId;
        patch.heroUrl = heroUrl;
        patch.hiResHeroUrl = hiResHeroUrl;
        patch.frames = frames;
        patch.sheetStatus = hasAllPoses ? 'ready' : (char.sheetStatus || 'none');
      }
      if (req.body?.scale !== undefined && req.body?.scale !== '') {
        const parsedScale = Number(req.body.scale);
        if (Number.isFinite(parsedScale) && parsedScale >= 0.4 && parsedScale <= 1.6) {
          patch.scale = parsedScale;
        }
      }

      const updated = store.updateCharacter(slug, char.id, patch);
      broadcastToVillage(slug, { type: 'character:updated', character: updated, outfitChanged: setActive });
      res.json({
        ok: true,
        slug,
        characterId: updated.id,
        outfitId: updated.outfitId,
        scale: updated.scale,
        sheetStatus: updated.sheetStatus,
        wardrobeKeys: Object.keys(updated.wardrobe || {}),
        frames: updated.frames,
        heroUrl: updated.heroUrl,
        hiResHeroUrl: updated.hiResHeroUrl,
      });
    } catch (err) {
      res.status(500).json({ error: err.message || 'Could not import wardrobe asset' });
    }
  }
);

// Multi-Family Villages Directory (Admin-Only so gifted families stay 100% private!)
app.get('/api/villages', (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  res.json({
    villages: store.listVillages().map((v) => ({
      slug: v.slug,
      partyTitle: v.partyTitle,
      partySubtitle: v.partySubtitle,
      tier: v.tier,
      protected: v.protected,
      expiresAt: v.expiresAt,
      guestCount: v.guestCount,
      districtCount: v.districtCount,
    })),
    defaultSlug: store.DEFAULT_SLUG,
  });
});

app.post('/api/villages', villageCreateLimiter, (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (compliance.isDemoMode()) {
    return res.status(403).json({
      ok: false,
      demoMode: true,
      error:
        'Creating additional villages is disabled in Zero-Key Demo Mode. Explore the bundled sample village at "/" or configure .env with DEMO_MODE=false and npm start.',
    });
  }
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Give your family’s holiday world a name!' });

  const giftCode = String(req.body?.giftCode || '').trim();
  const existingForCode = store
    .listVillages()
    .filter((v) => String(v.giftCodeUsed || '').toUpperCase() === giftCode.toUpperCase()).length;

  // Atomic redemption reservation BEFORE village creation prevents concurrent race!
  const codeCheck = giftPass.reserveVillageRedemption(giftCode, existingForCode);
  if (!codeCheck.allowed) {
    return res.status(codeCheck.status || 403).json({
      error: codeCheck.error,
      needsGiftCode: Boolean(codeCheck.needsGiftCode),
      invalidCode: Boolean(codeCheck.invalidCode),
      codeLimitReached: Boolean(codeCheck.codeLimitReached),
      soldOut: Boolean(codeCheck.soldOut),
      failClosed: Boolean(codeCheck.failClosed),
      unconfigured: Boolean(codeCheck.unconfigured),
      contactUrl: codeCheck.contactUrl || giftPass.ALCHEMY_CONTACT_URL,
      githubUrl: codeCheck.githubUrl || giftPass.PUBLIC_REPO_URL,
    });
  }

  if (giftPass.getTodaySpendUsd() >= giftPass.getDailySpendCapUsd()) {
    if (giftPass.isGiftCodeRequired()) giftPass.rollbackVillageRedemption(codeCheck.config.code);
    return res.status(429).json({
      error: '🎄 Santa’s Workshop reached today’s holiday capacity! Please try unwrapping your gift tomorrow morning.',
      dailyCapReached: true,
      contactUrl: giftPass.ALCHEMY_CONTACT_URL,
      githubUrl: giftPass.PUBLIC_REPO_URL,
    });
  }

  const subtitle = String(req.body?.subtitle || 'Holiday World • 2026').trim();
  const email = String(req.body?.email || '').trim().slice(0, 120);
  let village;
  try {
    village = store.createVillage({
      name,
      subtitle,
      slug: req.body?.slug,
      email,
      giftCode: codeCheck.config.code,
      tier: codeCheck.config.tier,
      ensureUnique: true,
      addRandomSuffix: true,
      skipLedgerRecord: true,
    });
  } catch (err) {
    if (giftPass.isGiftCodeRequired()) giftPass.rollbackVillageRedemption(codeCheck.config.code);
    return res.status(500).json({ error: 'Could not create village right now — please try again.' });
  }

  // Authenticate the creating host immediately via HttpOnly cookie
  if (village.accessTokens?.hostToken) {
    setAuthCookie(res, req, village.slug, village.accessTokens.hostToken);
  }

  const links = buildVillageLinks(req, village);
  res.status(201).json({
    village: store.sanitizeVillageForRole(village, { role: 'host' }),
    role: 'host',
    policy: compliance.getVillageFeaturePolicy(village),
    giftPass: giftPass.getGiftPassSummary(village),
    accessTokens: village.accessTokens, // Returned ONCE to the unwrapping host
    ...links,
  });
});

// Global Village-Scope & Capability-Token Auth Guard for all remaining /api/* routes:
// Every village-bound route (including Santa, TTS, camera vision, Feud, media) MUST verify village access & role!
const STANDALONE_API_PATHS = new Set(['/host/ai-key', '/takedown-info']);
const BOOK_ALLOWED_READ_PATHS = new Set([
  '/state',
  '/village/keepsakes.zip',
  '/village/guestbook',
  '/village/heirlooms',
  '/village/crystal',
  '/feud',
  '/feud/stats',
  '/qr',
  '/santa/ask',
]);

app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (STANDALONE_API_PATHS.has(req.path)) return next();

  const rawSlug = req.query.village || req.body?.village || '';
  const access = checkVillageAccess(req, rawSlug, { explicitRequiredOnGiftHost: true });
  if (!access.ok) {
    return res.status(access.status || 404).json({ error: access.error });
  }
  req.verifiedSlug = access.slug;

  const auth = resolveVillageAuth(req, access.slug);
  if (!auth.ok) {
    return res.status(auth.familyGateRequired ? 401 : 403).json({
      error: auth.familyGateRequired
        ? 'Please enter the family password to open this Christmas World.'
        : 'A valid private invite link is required to access this Christmas World.',
      unauthorized: true,
      familyGateRequired: Boolean(auth.familyGateRequired),
    });
  }

  req.villageRole = auth.role;
  req.isRealAdmin = Boolean(auth.isRealAdmin);
  req.adminGuestPreview = Boolean(auth.adminGuestPreview);
  req.creatorToken = extractCreatorToken(req, access.slug);

  // Enforce Picture Book read-only boundary (book role cannot mutate, generate, or play Feud!)
  if (auth.role === 'book') {
    const isAllowedBookRead =
      (req.method === 'GET' && BOOK_ALLOWED_READ_PATHS.has(req.path)) ||
      (req.method === 'POST' && req.path === '/santa/ask');
    if (!isAllowedBookRead) {
      return res.status(403).json({
        error: 'This Picture Book link is view & download only. Open the host’s Guest Invite link to create characters, upload memories, or play!',
        roleRequired: 'guest',
        currentRole: 'book',
      });
    }
  }

  // Expired complimentary Social worlds remain readable for takedown/error clarity, but block all new writes/AI calls
  if (req.method !== 'GET' && req.method !== 'DELETE' && compliance.isVillageExpired(auth.village)) {
    return res.status(410).json({
      error: 'This complimentary Christmas World has reached its end date and is closed for new creations.',
      expired: true,
    });
  }

  return next();
});

// Zero-Key Demo Mode hard wall: block all paid AI routes immediately with a clear, friendly 403 message
const blockPaidInDemoMode = (req, res, next) => {
  if (compliance.isDemoMode()) {
    return res.status(403).json({
      ok: false,
      demoMode: true,
      error:
        'AI generation is disabled in Zero-Key Demo Mode ($0.00). Add your own API keys in .env and start with npm start to unlock AI creation.',
    });
  }
  return next();
};

// Per-IP Rate Limits & Demo-Mode Guards on AI & Voice Generation Routes
app.use('/api/tts/announce', blockPaidInDemoMode, aiChatLimiter);
app.use('/api/santa/session', blockPaidInDemoMode, santaSessionLimiter);
app.use('/api/santa/see', blockPaidInDemoMode, aiChatLimiter);
app.use('/api/santa/ask', aiChatLimiter);
app.use('/api/santa/voice-ask', blockPaidInDemoMode, aiChatLimiter);
app.use('/api/feud/custom-question', blockPaidInDemoMode, aiChatLimiter);
app.use('/api/feud/speak', blockPaidInDemoMode, aiChatLimiter);
app.post('/api/characters', blockPaidInDemoMode, aiForgeLimiter);
app.post('/api/characters/:id/style', blockPaidInDemoMode, aiForgeLimiter);
app.post('/api/characters/:id/outfit', blockPaidInDemoMode, aiForgeLimiter);
app.post('/api/characters/:id/look/preview', blockPaidInDemoMode, aiForgeLimiter);
app.post('/api/characters/:id/social-reel', blockPaidInDemoMode, aiForgeLimiter);
app.post('/api/characters/:id/talking-video', blockPaidInDemoMode, aiForgeLimiter);
app.post('/api/characters/:id/ai-voice-talk', blockPaidInDemoMode, aiForgeLimiter);
app.post('/api/characters/:id/living-video', blockPaidInDemoMode, aiForgeLimiter);
app.post('/api/characters/:id/model-3d', blockPaidInDemoMode, aiForgeLimiter);
app.post('/api/districts/expand', blockPaidInDemoMode, aiForgeLimiter);
app.post('/api/village/poster', blockPaidInDemoMode, aiForgeLimiter);
app.post('/api/village/poster/:posterId/video', blockPaidInDemoMode, aiForgeLimiter);

// On password-protected family worlds, protect personal character edits (style, outfits, staged look edits, voice recordings, videos, 3D, purge)
// for the creating device (creatorToken) or Host/Admin, while keeping snowballs, waving, dancing & exploring open to everyone!
const CHARACTER_OWNER_EDIT_PATHS = new Set([
  'style',
  'outfit',
  'social-reel',
  'talking-video',
  'ai-voice-talk',
  'living-video',
  'model-3d',
  'purge-sources',
]);
function enforceCharacterOwnerEditMiddleware(req, res, next) {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  if (!familyGate.isFamilyGateEnabled(village)) return next();
  const char = store.getCharacter(slug, req.params.id);
  if (!char) return next();
  if (!requireCharacterOwnerForEdit(req, res, village, char)) return;
  return next();
}
app.use('/api/characters/:id/:sub', (req, res, next) => {
  if (req.method !== 'POST' || !CHARACTER_OWNER_EDIT_PATHS.has(req.params.sub)) return next();
  return enforceCharacterOwnerEditMiddleware(req, res, next);
});
app.use('/api/characters/:id/look/:action', (req, res, next) => {
  if (req.method !== 'POST') return next();
  return enforceCharacterOwnerEditMiddleware(req, res, next);
});

// Host-Only Village Links Retrieval (so host can re-copy guest invite & Picture Book links safely without leaking host token to guests!)
app.get('/api/village/links', (req, res) => {
  if (!requireRole(req, res, 'host')) return;
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  res.json({
    slug,
    role: req.villageRole,
    ...buildVillageLinks(req, village),
  });
});

// Full Village State + Dynamic Districts + Pet & Person Catalog + Live Holiday Feud State + Gift Pass + Policy
app.get('/api/state', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  await Promise.all(
    (village.characters || []).map((c) => scaleMetrics.ensureCharacterSpriteMetrics(c, { slug, uploadsDir: uploads }))
  );
  const role = req.villageRole || 'guest';
  const policy = compliance.getVillageFeaturePolicy(village);
  const links = buildVillageLinks(req, village);
  const isHost = hasMinRole(role, 'host');
  const famGateOn = familyGate.isFamilyGateEnabled(village);
  const safeState = store.sanitizeVillageForRole(village, { role, creatorToken: req.creatorToken });
  if (req.creatorToken && req.headers?.['x-creator-token']) {
    const existingDevTok = String(parseCookies(req)[deviceCookieName(slug)] || '').trim();
    if (existingDevTok !== req.creatorToken) {
      setDeviceTokenCookie(req, res, slug, req.creatorToken);
    }
  }
  ensureFeudClientId(req, res);

  const rawGiftPass = giftPass.getGiftPassSummary(village);
  const safeGiftPass =
    famGateOn && role !== 'admin' && rawGiftPass && rawGiftPass.usage
      ? { ...rawGiftPass, usage: { ...rawGiftPass.usage, estimatedSpendUsd: undefined } }
      : rawGiftPass;

  res.json({
    state: safeState,
    demoMode: compliance.isDemoMode(),
    role,
    isHost,
    isAdmin: role === 'admin',
    isRealAdmin: Boolean(req.isRealAdmin),
    adminGuestPreview: Boolean(req.adminGuestPreview),
    familyGateEnabled: famGateOn,
    welcomeUrl: famGateOn ? (ROOT_REDIRECT_SLUG === slug ? '/' : `/v/${encodeURIComponent(slug)}/welcome`) : null,
    familyCapabilities: famGateOn ? giftPass.getFamilyGuestCapabilities(village) : null,
    familyBudget: famGateOn && role === 'admin' ? giftPass.getFamilyWorldBudgetSummary(village) : null,
    policy,
    feud: feud.getPublicState(slug),
    feudAccess: getFeudAccess(req, slug),
    ai: getAiStatus(village),
    giftPass: safeGiftPass,
    presence: getVillagePresence(slug),
    treeSummary: ornamentStore.getTreeSummary(slug),
    scavengerSummary: scavengerStore.getScavengerSummary(slug),
    treeUrl: `${getBaseUrl(req)}/v/${slug}/tree`,
    familySpot: villageFamilySpots.get(slug) || null,
    sharedControl: { hostOnlyTravel: Boolean(getSharedControl(slug).hostOnlyTravel) },
    santaLiveState: giftPass.getSantaLiveState(village),
    // Never expose hostToken URLs to non-host callers!
    tvUrl: isHost ? links.tvUrl : `${getBaseUrl(req)}/v/${slug}`,
    bigScreenUrl: isHost ? links.bigScreenUrl : `${getBaseUrl(req)}/v/${slug}/tv`,
    feudUrl: isHost ? links.feudUrl : `${getBaseUrl(req)}/v/${slug}/feud`,
    joinUrl: role === 'book' ? null : links.guestInviteUrl,
    bookUrl: links.bookShareUrl,
    keepsakeUrl: links.bookShareUrl,
    qrUrl: role === 'book' ? null : links.qrUrl,
    networkInfo: buildNetworkHint(req),
    catalog: {
      outfits: catalog.OUTFITS,
      petOutfits: catalog.PET_OUTFITS,
      props: catalog.PROPS,
      petProps: catalog.PET_PROPS,
      styles: catalog.STYLES,
      reelVibes: catalog.REEL_VIBES,
      aiVoices: policy.allowElevenLabsTts ? elevenlabs.AI_VOICES : [],
      districts: catalog.getDistrictsForVillage(village),
      zones: catalog.getAllZonesForVillage(village),
      phrases: catalog.QUICK_PHRASES,
      petPhrases: catalog.PET_PHRASES,
      voicePrompts: catalog.VOICE_PROMPTS,
      feudCategories: feudQuestions.CATEGORIES,
      heightPresets: scaleMetrics.PERSON_HEIGHT_PRESETS,
      petSizes: scaleMetrics.PET_SIZE_PRESETS,
      sceneScaleProfiles: scaleMetrics.SCENE_SCALE_PROFILES,
    },
  });
});

// Live QR Code SVG (ALWAYS encodes Guest Invite token — NEVER host token!)
app.get('/api/qr', async (req, res) => {
  try {
    const slug = resolveSlug(req);
    const village = store.getVillage(slug);
    const baseUrl = getBaseUrl(req);
    const params = new URLSearchParams();
    if (req.query.tab === 'feud') params.set('tab', 'feud');
    if (village.accessTokens?.guestToken) params.set('g', village.accessTokens.guestToken);
    const qs = params.toString();
    const baseJoin = slug === store.DEFAULT_SLUG && !village.accessTokens ? `${baseUrl}/join` : `${baseUrl}/v/${slug}/join`;
    const joinUrl = qs ? `${baseJoin}?${qs}` : baseJoin;
    const svg = await QRCode.toString(joinUrl, {
      type: 'svg',
      margin: 1,
      width: 240,
      color: { dark: '#231812', light: '#FFF7E8' },
    });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Holiday-World-QR-Target', joinUrl);
    if (isLoopbackUrl(joinUrl)) {
      res.setHeader('X-Holiday-World-QR-Warning', 'localhost-unreachable-from-phones');
    }
    res.send(svg);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * CREATE A REAL CHARACTER (Person OR Dog/Pet!) + Optional Voice Greeting -> Auto Talking Lip-Sync!
 */
app.post(
  '/api/characters',
  upload.fields([
    { name: 'photos', maxCount: 3 },
    { name: 'video', maxCount: 1 },
    { name: 'poster', maxCount: 1 },
    { name: 'voice', maxCount: 1 },
  ]),
  async (req, res) => {
    const slug = resolveSlug(req);
    const village = store.getVillage(slug);
    const { uploads } = store.getVillageDir(slug);
    const mediaPrefix = `/media/${slug}`;
    let reservationId = null;

    try {
      const subjectType = req.body.subjectType === 'pet' ? 'pet' : 'person';
      const name =
        String(req.body.name || (subjectType === 'pet' ? 'Good Pup' : 'Holiday Friend')).trim().slice(0, 28) ||
        'Holiday Friend';
      const tagline = String(req.body.tagline || '').trim().slice(0, 48);
      const customNotes = String(req.body.customNotes || '').trim().slice(0, 500);
      const outfitId = catalog.getOutfit(req.body.outfitId, subjectType).id;
      const propId = catalog.getProp(req.body.propId, subjectType).id;
      const styleId = catalog.getStyle(req.body.styleId).id;
      const zone = catalog.getZone(req.body.zone, village).id;

      const photoFiles = req.files?.photos || [];
      const videoFile = req.files?.video?.[0] || null;
      const posterFile = req.files?.poster?.[0] || null;
      const voiceFile = req.files?.voice?.[0] || null;

      if (!photoFiles.length && !posterFile) {
        return res.status(400).json({ error: 'Please snap or upload at least one photo (or video clip) first!' });
      }

      const idempotencyKey = getRequestIdempotencyKey(req, '');
      const reservation = beginPaidReservation(res, {
        village,
        action: 'characters',
        dedupeKey: idempotencyKey ? `char:${idempotencyKey}` : '',
      });
      if (!reservation) return;
      reservationId = reservation.reservationId;

      const id = uuidv4().slice(0, 10);
      const creatorToken = req.creatorToken || store.generateCapabilityToken();
      const refPhotoUrls = [];
      const refPhotoBuffers = [];

      const sourceImages = photoFiles.length ? photoFiles : [posterFile];
      for (let i = 0; i < sourceImages.length; i++) {
        const cleanJpg = await sharp(sourceImages[i].buffer)
          .rotate()
          .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 94, mozjpeg: true })
          .toBuffer();
        const fname = `ref-${id}-${i}.jpg`;
        fs.writeFileSync(path.join(uploads, fname), cleanJpg);
        refPhotoUrls.push(`${mediaPrefix}/${fname}`);
        refPhotoBuffers.push(cleanJpg);
      }

      let guestVideoUrl = null;
      if (videoFile) {
        const ext = videoFile.mimetype.includes('mp4') ? '.mp4' : videoFile.mimetype.includes('quicktime') ? '.mov' : '.webm';
        const vName = `guestvid-${id}${ext}`;
        fs.writeFileSync(path.join(uploads, vName), videoFile.buffer);
        guestVideoUrl = `${mediaPrefix}/${vName}`;
      }

      let voiceAudioUrl = null;
      if (voiceFile) {
        const aName = `voice-${id}.wav`;
        fs.writeFileSync(path.join(uploads, aName), voiceFile.buffer);
        voiceAudioUrl = `${mediaPrefix}/${aName}`;
      }

      // Stage 1: Forge full-body RGBA character (2K Master + HD Stage Sprite)
      let heroUrl = null;
      let hiResHeroUrl = null;
      let heroFalUrl = null;
      let heroPngBuf = null;

      if (engine.getEngineStatus().falEnabled) {
        const forged = await engine.forgeHeroCharacter({
          refPhotoBuffers,
          subjectType,
          outfitId,
          propId,
          styleId,
          customNotes,
        });
        heroPngBuf = forged.normalizedPng;
        heroFalUrl = forged.falUrl;
        const heroFname = `char-${id}-${outfitId}.png`;
        fs.writeFileSync(path.join(uploads, heroFname), heroPngBuf);
        heroUrl = `${mediaPrefix}/${heroFname}`;
        if (forged.rawPng) {
          const hiFname = `char-${id}-${outfitId}-2k.png`;
          fs.writeFileSync(path.join(uploads, hiFname), forged.rawPng);
          hiResHeroUrl = `${mediaPrefix}/${hiFname}`;
        }
      }

      // If village was deleted while sculpting was in-flight, discard cleanly!
      if (store.isVillageDeleted(slug)) {
        giftPass.commitReservation(reservationId, reservation.estCostUsd, 'village deleted during character forge');
        return res.status(410).json({ error: 'This Christmas World was deleted while sculpting.' });
      }

      const freshVillage = store.getVillage(slug);
      const pos = catalog.pickPositionInZone(zone, freshVillage, freshVillage.characters);

      const wardrobe = {};
      if (heroUrl) {
        const entry = {
          styleId,
          outfitId,
          propId,
          heroUrl,
          hiResHeroUrl: hiResHeroUrl || heroUrl,
          frames: { idle: heroUrl },
          sheetStatus: heroPngBuf ? 'generating' : 'none',
        };
        wardrobe[`${styleId}__${outfitId}__${propId}`] = entry;
        wardrobe[`${styleId}__${outfitId}`] = entry;
        wardrobe[outfitId] = entry;
      }

      let rawHeightMeta = null;
      if (req.body.heightMeta) {
        try {
          rawHeightMeta = typeof req.body.heightMeta === 'string' ? JSON.parse(req.body.heightMeta) : req.body.heightMeta;
        } catch (_) {
          rawHeightMeta = null;
        }
      } else if (req.body.heightMode || req.body.heightFeet || req.body.heightCm || req.body.heightPreset || req.body.petSize) {
        rawHeightMeta = {
          mode: req.body.heightMode || (subjectType === 'pet' ? 'pet' : 'skip'),
          feet: req.body.heightFeet,
          inches: req.body.heightInches,
          cm: req.body.heightCm,
          preset: req.body.heightPreset,
          petSize: req.body.petSize,
          shoulderInches: req.body.shoulderInches,
          shoulderCm: req.body.shoulderCm,
        };
      }
      const heightMeta = scaleMetrics.normalizeHeightMeta(rawHeightMeta, { subjectType, name });
      const inMemoryHalo = req.body.inMemoryHalo === true || String(req.body.inMemoryHalo || '').toLowerCase() === 'true';

      const initialLookKey = `look-${Date.now().toString(36)}-init`;
      if (heroUrl) {
        wardrobe[initialLookKey] = {
          lookKey: initialLookKey,
          styleId,
          outfitId,
          propId,
          customNotes,
          heroUrl,
          hiResHeroUrl: hiResHeroUrl || heroUrl,
          frames: { idle: heroUrl },
          sheetStatus: heroPngBuf ? 'generating' : 'none',
          createdAt: Date.now(),
        };
      }

      const character = {
        id,
        creatorToken,
        ownerTokens: [creatorToken],
        claimedByLabel: name,
        subjectType,
        name,
        tagline,
        customNotes,
        styleId,
        outfitId,
        propId,
        heightMeta,
        inMemoryHalo,
        scaleAdjust: 1,
        lookVersion: 1,
        activeLookKey: heroUrl ? initialLookKey : null,
        refPhotoUrls,
        guestVideoUrl,
        voiceAudioUrl,
        baseHeroUrl: heroUrl,
        heroUrl,
        hiResHeroUrl: hiResHeroUrl || heroUrl,
        frames: heroUrl ? { idle: heroUrl } : null,
        wardrobe,
        livingVideoUrl: null,
        livingVideoStatus: 'idle',
        talkingVideoUrl: null,
        talkingVideoStatus: 'idle',
        socialReels: [],
        socialReelStatus: 'idle',
        model3dUrl: null,
        model3dStatus: 'idle',
        sheetStatus: heroPngBuf ? 'generating' : 'none',
        zone,
        districtId: pos.districtId,
        x: pos.x,
        y: pos.y,
        scale: subjectType === 'pet' ? 0.78 : 1,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await scaleMetrics.ensureCharacterSpriteMetrics(character, { slug, uploadsDir: uploads });

      // Reserve auto-talking video atomically BEFORE dispatching background job!
      let autoTalkReservation = null;
      if (heroPngBuf && voiceFile && engine.getEngineStatus().falEnabled) {
        const vidRes = giftPass.reserveAction({
          village: freshVillage,
          action: 'videos',
          dedupeKey: `autotalk:${id}`,
        });
        if (vidRes.allowed) {
          autoTalkReservation = vidRes;
          character.livingVideoStatus = 'generating';
          character.talkingVideoStatus = 'generating';
        }
      }

      store.addCharacter(slug, character);
      giftPass.commitReservation(reservationId, reservation.estCostUsd, 'character forged');
      store.recordGiftUsage(slug, 'characters', 1, { skipLedgerSpend: true });
      setDeviceTokenCookie(req, res, slug, creatorToken);
      const latestVillage = store.getVillage(slug);
      const safeCharForCreator = store.sanitizeCharacterForRole(character, { role: req.villageRole, creatorToken });
      broadcastToVillage(slug, { type: 'character:added', character });

      res.status(201).json({
        character: safeCharForCreator,
        creatorToken,
        giftPass: giftPass.getGiftPassSummary(latestVillage),
      });

      // Background Stage 2: 4-Pose Animated Action Sprite Sheet (tombstone & lookVersion anti-stale safe!)
      if (heroPngBuf && engine.getEngineStatus().falEnabled) {
        generateSpriteSheetInBackground({
          slug,
          charId: id,
          subjectType,
          outfitId,
          heroPngBuf,
          heroFalUrl,
          styleId,
          expectedLookVersion: 1,
          expectedHeroUrl: heroUrl,
          expectedLookKey: initialLookKey,
        });
      }

      // Background Stage 3: Auto Talking Lip-Sync Movie (pre-reserved + tombstone-safe!)
      if (autoTalkReservation) {
        generateTalkingVideoInBackground({
          slug,
          charId: id,
          subjectType,
          styleId,
          heroPngBuf,
          audioBuf: voiceFile.buffer,
          audioMime: voiceFile.mimetype || 'audio/wav',
          reservationId: autoTalkReservation.reservationId,
          estCostUsd: autoTalkReservation.estCostUsd,
        });
      }
    } catch (err) {
      handleReservationFailure(reservationId, err);
      console.error('Character creation error:', err.message);
      res.status(500).json({ error: err.message || 'Could not sculpt your character — try again!' });
    }
  }
);

// =========================================================================
// Character Look Editing Safeguards:
// - Per-character in-flight generation lock (prevents duplicate submissions & races)
// - Staged Before/After previews (30-min TTL, disk-cleaned on cancel/apply/delete)
// - Non-clobbering wardrobe history (every previous look stays 1-tap restorable!)
// =========================================================================
const MAX_CUSTOM_NOTES_LEN = 500;
const LOOK_PREVIEW_TTL_MS = 30 * 60 * 1000;
const inFlightCharacterLookJobs = new Map(); // `${slug}:${charId}` -> { startedAt, label }
const pendingLookPreviews = new Map(); // `${slug}:${charId}:${previewId}` -> preview record

function unlinkUploadedMediaUrls(uploadsDir, mediaPrefix, urls = []) {
  for (const u of urls) {
    if (!u || typeof u !== 'string' || !u.startsWith(`${mediaPrefix}/`)) continue;
    const full = path.join(uploadsDir, path.basename(u.split('?')[0]));
    try {
      if (fs.existsSync(full)) fs.unlinkSync(full);
    } catch (_) {}
  }
}

function pruneExpiredLookPreviews(nowMs = Date.now()) {
  for (const [key, rec] of pendingLookPreviews.entries()) {
    if (!rec || nowMs - Number(rec.createdAt || 0) > LOOK_PREVIEW_TTL_MS) {
      if (rec?.uploadsDir && rec?.mediaPrefix) {
        unlinkUploadedMediaUrls(rec.uploadsDir, rec.mediaPrefix, [rec.heroUrl, rec.hiResHeroUrl]);
      }
      pendingLookPreviews.delete(key);
    }
  }
}

function clearPendingLookPreviewsForChar(slug, charId) {
  const prefix = `${slug}:${charId}:`;
  for (const [key, rec] of pendingLookPreviews.entries()) {
    if (key.startsWith(prefix)) {
      if (rec?.uploadsDir && rec?.mediaPrefix) {
        unlinkUploadedMediaUrls(rec.uploadsDir, rec.mediaPrefix, [rec.heroUrl, rec.hiResHeroUrl]);
      }
      pendingLookPreviews.delete(key);
    }
  }
}

/**
 * Ensures the character's currently active look is safely preserved in `wardrobe` under a unique,
 * non-clobbering key so repeated outfit/style/custom-tailor edits NEVER erase previous looks!
 */
function preserveCurrentLookInWardrobe(char) {
  const wardrobe = { ...(char.wardrobe || {}) };
  // First ensure every pre-existing legacy wardrobe heroUrl has an immutable `look-*` anchor
  // so updating style__outfit aliases NEVER clobbers an earlier version of the same outfit!
  const immutableHeroSet = new Set();
  for (const [k, v] of Object.entries(wardrobe)) {
    if (k.startsWith('look-') && v && typeof v === 'object' && v.heroUrl) {
      immutableHeroSet.add(v.heroUrl);
    }
  }
  let legacyIdx = 0;
  for (const [k, v] of Object.entries(wardrobe)) {
    if (!k.startsWith('look-') && v && typeof v === 'object' && v.heroUrl && !immutableHeroSet.has(v.heroUrl)) {
      const anchorKey = `look-legacy-${legacyIdx++}-${Date.now().toString(36)}`;
      wardrobe[anchorKey] = {
        ...v,
        lookKey: anchorKey,
        createdAt: v.createdAt || char.createdAt || Date.now() - 1000,
      };
      immutableHeroSet.add(v.heroUrl);
    }
  }

  if (!char?.heroUrl) return wardrobe;
  const existingImmutable = Object.entries(wardrobe).find(
    ([k, v]) => k.startsWith('look-') && v && typeof v === 'object' && v.heroUrl === char.heroUrl
  );
  if (existingImmutable) {
    const [existingKey, existingVal] = existingImmutable;
    wardrobe[existingKey] = {
      ...existingVal,
      lookKey: existingKey,
      styleId: existingVal.styleId || char.styleId || 'mix',
      outfitId: existingVal.outfitId || char.outfitId,
      propId: existingVal.propId || char.propId || 'auto',
      customNotes: existingVal.customNotes !== undefined ? existingVal.customNotes : (char.customNotes || ''),
      heroUrl: char.heroUrl,
      hiResHeroUrl: char.hiResHeroUrl || existingVal.hiResHeroUrl || char.heroUrl,
      frames: (char.frames && Object.keys(char.frames).length >= Object.keys(existingVal.frames || {}).length)
        ? char.frames
        : (existingVal.frames || { idle: char.heroUrl }),
      sheetStatus: char.sheetStatus || existingVal.sheetStatus || 'ready',
      createdAt: existingVal.createdAt || char.updatedAt || char.createdAt || Date.now(),
    };
    return wardrobe;
  }
  const snapKey =
    char.activeLookKey && String(char.activeLookKey).startsWith('look-')
      ? char.activeLookKey
      : `look-prev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  wardrobe[snapKey] = {
    lookKey: snapKey,
    styleId: char.styleId || 'mix',
    outfitId: char.outfitId,
    propId: char.propId || 'auto',
    customNotes: char.customNotes || '',
    heroUrl: char.heroUrl,
    hiResHeroUrl: char.hiResHeroUrl || char.heroUrl,
    frames: char.frames || { idle: char.heroUrl },
    sheetStatus: char.sheetStatus || 'ready',
    createdAt: char.updatedAt || char.createdAt || Date.now(),
  };
  return wardrobe;
}

function resolveCharacterRefBuffers(char, uploadsDir) {
  const refPhotoBuffers = [];
  for (const u of (char.refPhotoUrls || []).slice(0, 3)) {
    const p = path.join(uploadsDir, path.basename(u));
    if (fs.existsSync(p)) refPhotoBuffers.push(fs.readFileSync(p));
  }
  // Seamless fallback to sculpted 2K hiResHeroUrl / heroUrl if raw source photos were purged after 24h!
  if (!refPhotoBuffers.length) {
    const fallbackUrl = char.hiResHeroUrl || char.heroUrl;
    if (fallbackUrl) {
      const hp = path.join(uploadsDir, path.basename(fallbackUrl));
      if (fs.existsSync(hp)) refPhotoBuffers.push(fs.readFileSync(hp));
    }
  }
  return refPhotoBuffers;
}

async function generateSpriteSheetInBackground({
  slug,
  charId,
  subjectType,
  outfitId,
  heroPngBuf,
  heroFalUrl,
  styleId,
  expectedLookVersion = null,
  expectedHeroUrl = null,
  expectedLookKey = null,
}) {
  const mediaPrefix = `/media/${slug}`;
  const sheetStamp = Date.now().toString(36);
  const writtenFiles = [];
  const cleanupWrittenFiles = () => {
    for (const f of writtenFiles) {
      try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {}
    }
  };
  const isStaleForCurrent = (cur) => {
    if (!cur) return true;
    if (expectedLookVersion !== null && Number(cur.lookVersion || 0) !== Number(expectedLookVersion)) return true;
    if (expectedHeroUrl && cur.heroUrl !== expectedHeroUrl) return true;
    return false;
  };

  try {
    if (!store.isCharacterAlive(slug, charId)) return;
    const before = store.getCharacter(slug, charId);
    if (isStaleForCurrent(before)) return;

    const { frames } = await engine.forgeActionSpriteSheet({
      heroBuffer: heroPngBuf,
      heroFalUrl,
      subjectType,
      styleId,
    });

    // Late-job tombstone & stale-look guard: if character was deleted OR a newer look was applied/restored while forging, discard cleanly!
    if (!store.isCharacterAlive(slug, charId)) return;
    const afterForge = store.getCharacter(slug, charId);
    if (isStaleForCurrent(afterForge)) return;

    const { uploads } = store.getVillageDir(slug);
    const frameUrls = {};
    for (const [poseKey, buf] of Object.entries(frames)) {
      const fname = `pose-${charId}-${styleId}-${outfitId}-${sheetStamp}-${poseKey}.png`;
      const full = path.join(uploads, fname);
      fs.writeFileSync(full, buf);
      writtenFiles.push(full);
      frameUrls[poseKey] = `${mediaPrefix}/${fname}`;
    }
    // Preserve the crisp approved hero PNG as resting idle frame so fine personal details (pins/patches/glasses) stay razor sharp!
    if (expectedHeroUrl) {
      frameUrls.idle = expectedHeroUrl;
    }

    // Re-verify after disk write in case deletion or a newer look happened concurrently
    if (!store.isCharacterAlive(slug, charId)) {
      cleanupWrittenFiles();
      return;
    }
    const current = store.getCharacter(slug, charId);
    if (isStaleForCurrent(current)) {
      cleanupWrittenFiles();
      return;
    }

    const wardrobe = { ...(current.wardrobe || {}) };
    const styleKey = `${styleId}__${outfitId}`;
    const fullKey = `${styleId}__${outfitId}__${current.propId || 'auto'}`;
    // Update ONLY wardrobe entries whose heroUrl matches this exact generated hero (never clobber a newer look!)
    const targetKeys = new Set();
    if (expectedLookKey && wardrobe[expectedLookKey]) targetKeys.add(expectedLookKey);
    for (const [k, v] of Object.entries(wardrobe)) {
      if (v && typeof v === 'object' && (!expectedHeroUrl || v.heroUrl === expectedHeroUrl)) {
        targetKeys.add(k);
      }
    }
    if (!targetKeys.size) {
      targetKeys.add(expectedLookKey || styleKey);
      targetKeys.add(fullKey);
    }
    for (const k of targetKeys) {
      const prevEntry = wardrobe[k] && typeof wardrobe[k] === 'object' ? wardrobe[k] : { styleId, outfitId, heroUrl: current.heroUrl };
      wardrobe[k] = {
        ...prevEntry,
        frames: frameUrls,
        sheetStatus: 'ready',
      };
    }

    const patch = {
      wardrobe,
      frames: frameUrls,
      sheetStatus: 'ready',
    };

    const updated = store.updateCharacter(slug, charId, patch);
    if (updated) {
      await scaleMetrics.ensureCharacterSpriteMetrics(updated, { slug, uploadsDir: uploads });
      broadcastToVillage(slug, { type: 'character:updated', character: updated, sheetReady: true });
    }
  } catch (err) {
    cleanupWrittenFiles();
    console.error(`Sprite sheet failed for ${charId}:`, err.message);
    if (!store.isCharacterAlive(slug, charId)) return;
    const current = store.getCharacter(slug, charId);
    if (current && !isStaleForCurrent(current)) {
      const updated = store.updateCharacter(slug, charId, { sheetStatus: 'error' });
      if (updated) broadcastToVillage(slug, { type: 'character:updated', character: updated });
    }
  }
}

async function generateTalkingVideoInBackground({
  slug,
  charId,
  subjectType,
  styleId = 'mix',
  heroPngBuf,
  audioBuf,
  audioMime,
  reservationId = null,
  estCostUsd = null,
}) {
  const mediaPrefix = `/media/${slug}`;
  try {
    if (!store.isCharacterAlive(slug, charId)) {
      giftPass.releaseReservation(reservationId, 'character deleted before talking video dispatch');
      return;
    }

    const bgVillage = store.getVillage(slug);
    const { mp4Buf } = await engine.forgeTalkingVideo({
      heroBuffer: heroPngBuf,
      audioBuffer: audioBuf,
      audioMime,
      subjectType,
      styleId,
      maxVoiceSeconds: null,
    });

    // Late-job tombstone guard: if character or village was deleted during generation, discard file!
    if (!store.isCharacterAlive(slug, charId)) {
      giftPass.commitReservation(reservationId, estCostUsd, 'character deleted during talking video job');
      return;
    }

    const { uploads } = store.getVillageDir(slug);
    const vName = `talking-${charId}-${Date.now().toString(36)}.mp4`;
    const full = path.join(uploads, vName);
    fs.writeFileSync(full, mp4Buf);

    if (!store.isCharacterAlive(slug, charId)) {
      try { if (fs.existsSync(full)) fs.unlinkSync(full); } catch (_) {}
      giftPass.commitReservation(reservationId, estCostUsd, 'character deleted concurrently');
      return;
    }

    const talkingVideoUrl = `${mediaPrefix}/${vName}`;
    const updated = store.updateCharacter(slug, charId, {
      talkingVideoUrl,
      talkingVideoStatus: 'ready',
      livingVideoUrl: talkingVideoUrl,
      livingVideoStatus: 'ready',
    });
    if (updated) {
      giftPass.commitReservation(reservationId, estCostUsd, 'background talking video ready');
      store.recordGiftUsage(slug, 'videos', 1, { skipLedgerSpend: true });
      broadcastToVillage(slug, { type: 'character:updated', character: updated, videoReady: true, premiereVideo: true });
    }
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error(`Talking lip-sync failed for ${charId}:`, err.message);
    if (!store.isCharacterAlive(slug, charId)) return;
    const failed = store.updateCharacter(slug, charId, { talkingVideoStatus: 'error', livingVideoStatus: 'idle' });
    if (failed) broadcastToVillage(slug, { type: 'character:updated', character: failed });
  }
}

// EARLY SOURCE-PHOTO PURGE (Creator or Host can wipe raw ref-* / guestvid-* immediately while keeping sculpted keepsakes!)
app.post('/api/characters/:id/purge-sources', (req, res) => {
  const slug = resolveSlug(req);
  const char = store.getCharacter(slug, req.params.id);
  if (!char) return res.status(404).json({ error: 'Character not found' });
  const isOwner = store.isCharacterOwnedByToken(char, req.creatorToken);
  if (!hasMinRole(req.villageRole, 'host') && !isOwner) {
    return res.status(403).json({ error: 'Only the character’s creator or the host can purge original source photos.' });
  }
  const result = store.purgeSourcePhotosForCharacter(slug, char.id);
  if (!result) return res.status(404).json({ error: 'Character not found' });
  const safeChar = store.sanitizeCharacterForRole(result.character, { role: req.villageRole, creatorToken: req.creatorToken });
  broadcastToVillage(slug, { type: 'character:updated', character: result.character });
  res.json({ ok: true, deletedFiles: result.deletedFiles, character: safeChar });
});

// ONE-TAP SWITCH ART STYLE OR RE-ROLL FRESH LOOK (Supports post-24h source-photo purge via 2K hero fallback!)
app.post('/api/characters/:id/style', async (req, res) => {
  const slug = resolveSlug(req);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  const lockKey = `${slug}:${req.params.id}`;
  let reservationId = null;
  let lockHeld = false;

  try {
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });

    const subjectType = char.subjectType || 'person';
    const styleObj = catalog.getStyle(req.body?.styleId || char.styleId);
    const styleId = styleObj.id;
    const forceReroll = Boolean(req.body?.force) || styleId === (char.styleId || 'mix');
    const outfitId = char.outfitId;
    const propId = char.propId || 'auto';
    const cacheKey = `${styleId}__${outfitId}__${propId}`;
    const styleKey = `${styleId}__${outfitId}`;

    const cached = !forceReroll && (char.wardrobe?.[cacheKey] || char.wardrobe?.[styleKey]);
    if (cached && cached.heroUrl) {
      const wardrobe = preserveCurrentLookInWardrobe(char);
      const nextLookVersion = (Number(char.lookVersion) || 1) + 1;
      const updated = store.updateCharacter(slug, char.id, {
        styleId,
        outfitId: cached.outfitId || outfitId,
        propId: cached.propId || propId,
        customNotes: cached.customNotes !== undefined ? cached.customNotes : (char.customNotes || ''),
        baseHeroUrl: cached.heroUrl,
        heroUrl: cached.heroUrl,
        hiResHeroUrl: cached.hiResHeroUrl || cached.heroUrl,
        frames: cached.frames || { idle: cached.heroUrl },
        wardrobe,
        lookVersion: nextLookVersion,
        activeLookKey: cached.lookKey || cacheKey,
        sheetStatus: cached.sheetStatus || 'ready',
      });
      await scaleMetrics.ensureCharacterSpriteMetrics(updated, { slug, uploadsDir: uploads });
      broadcastToVillage(slug, { type: 'character:updated', character: updated, styleChanged: true, styleName: styleObj.name });
      return res.json({
        character: store.sanitizeCharacterForRole(updated, { role: req.villageRole, creatorToken: req.creatorToken }),
        cached: true,
      });
    }

    if (inFlightCharacterLookJobs.has(lockKey)) {
      return res.status(409).json({
        error: `Already updating ${char.name}'s look — hang tight a few seconds!`,
        inProgress: true,
      });
    }

    const refPhotoBuffers = resolveCharacterRefBuffers(char, uploads);
    if (!refPhotoBuffers.length) {
      return res.status(400).json({ error: 'No character image found on disk for re-styling' });
    }

    const dedupeKey = getRequestIdempotencyKey(req, `style:${char.id}:${styleId}:${outfitId}`);
    const reservation = beginPaidReservation(res, {
      village: store.getVillage(slug),
      action: 'remixes',
      dedupeKey,
    });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    inFlightCharacterLookJobs.set(lockKey, { startedAt: Date.now(), label: 'style' });
    lockHeld = true;

    const forged = await engine.forgeHeroCharacter({
      refPhotoBuffers,
      baseHeroBuf: null,
      subjectType,
      outfitId,
      propId,
      styleId,
      customNotes: char.customNotes || '',
    });

    if (!store.isCharacterAlive(slug, char.id)) {
      giftPass.commitReservation(reservationId, reservation.estCostUsd, 'character deleted during style remix');
      return res.status(410).json({ error: 'Character was deleted while re-styling.' });
    }

    const freshChar = store.getCharacter(slug, char.id) || char;
    const stamp = Date.now().toString(36);
    const fname = `char-${char.id}-${styleId}-${outfitId}-${stamp}.png`;
    fs.writeFileSync(path.join(uploads, fname), forged.normalizedPng);
    const heroUrl = `${mediaPrefix}/${fname}`;
    let hiResHeroUrl = heroUrl;
    if (forged.rawPng) {
      const hiName = `char-${char.id}-${styleId}-${outfitId}-${stamp}-2k.png`;
      fs.writeFileSync(path.join(uploads, hiName), forged.rawPng);
      hiResHeroUrl = `${mediaPrefix}/${hiName}`;
    }

    const wardrobe = preserveCurrentLookInWardrobe(freshChar);
    const lookKey = `look-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
    const entry = {
      lookKey,
      styleId,
      outfitId,
      propId,
      customNotes: freshChar.customNotes || '',
      heroUrl,
      hiResHeroUrl,
      frames: { idle: heroUrl },
      sheetStatus: 'generating',
      createdAt: Date.now(),
    };
    wardrobe[lookKey] = entry;
    wardrobe[cacheKey] = entry;
    wardrobe[styleKey] = entry;
    wardrobe[outfitId] = entry;

    const nextLookVersion = (Number(freshChar.lookVersion) || 1) + 1;
    const updated = store.updateCharacter(slug, char.id, {
      styleId,
      baseHeroUrl: heroUrl,
      heroUrl,
      hiResHeroUrl,
      frames: { idle: heroUrl },
      wardrobe,
      lookVersion: nextLookVersion,
      activeLookKey: lookKey,
      sheetStatus: 'generating',
    });
    await scaleMetrics.ensureCharacterSpriteMetrics(updated, { slug, uploadsDir: uploads });

    giftPass.commitReservation(reservationId, reservation.estCostUsd, 'style remix ready');
    store.recordGiftUsage(slug, 'remixes', 1, { skipLedgerSpend: true });
    broadcastToVillage(slug, { type: 'character:updated', character: updated, styleChanged: true, styleName: styleObj.name });
    res.json({
      character: store.sanitizeCharacterForRole(updated, { role: req.villageRole, creatorToken: req.creatorToken }),
      cached: false,
      giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)),
    });

    generateSpriteSheetInBackground({
      slug,
      charId: char.id,
      subjectType,
      outfitId,
      heroPngBuf: forged.normalizedPng,
      heroFalUrl: forged.falUrl,
      styleId,
      expectedLookVersion: nextLookVersion,
      expectedHeroUrl: heroUrl,
      expectedLookKey: lookKey,
    });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error('Style switch / remix error:', err.message);
    res.status(500).json({ error: err.message || 'Could not switch character style' });
  } finally {
    if (lockHeld) inFlightCharacterLookJobs.delete(lockKey);
  }
});

// TRUE WARDROBE CHANGE (Person OR Pet, respects active art style + works after 24h source-photo purge!)
app.post('/api/characters/:id/outfit', async (req, res) => {
  const slug = resolveSlug(req);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  const lockKey = `${slug}:${req.params.id}`;
  let reservationId = null;
  let lockHeld = false;

  try {
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });

    const subjectType = char.subjectType || 'person';
    const styleId = req.body?.styleId ? catalog.getStyle(req.body.styleId).id : (char.styleId || 'mix');
    const outfitId = catalog.getOutfit(req.body.outfitId || char.outfitId, subjectType).id;
    const propId = req.body.propId !== undefined ? catalog.getProp(req.body.propId, subjectType).id : char.propId;
    const hasCustomNotes = req.body.customNotes !== undefined;
    const customNotes = hasCustomNotes
      ? String(req.body.customNotes || '').trim().slice(0, MAX_CUSTOM_NOTES_LEN)
      : (char.customNotes || '');
    const notesChanged = hasCustomNotes && customNotes !== (char.customNotes || '');
    const forceRegen = Boolean(req.body.force) || notesChanged;
    const cacheKey = `${styleId}__${outfitId}__${propId}`;
    const styleKey = `${styleId}__${outfitId}`;

    const legacyLook = propId === char.propId && char.wardrobe?.[outfitId] && (!char.wardrobe[outfitId].styleId || char.wardrobe[outfitId].styleId === styleId)
      ? char.wardrobe[outfitId]
      : null;
    const existingLook = !forceRegen && (char.wardrobe?.[cacheKey] || char.wardrobe?.[styleKey] || legacyLook);
    if (existingLook && existingLook.heroUrl) {
      const wardrobe = preserveCurrentLookInWardrobe(char);
      const nextLookVersion = (Number(char.lookVersion) || 1) + 1;
      const updated = store.updateCharacter(slug, char.id, {
        styleId: existingLook.styleId || styleId,
        outfitId,
        propId,
        customNotes: existingLook.customNotes !== undefined ? existingLook.customNotes : customNotes,
        heroUrl: existingLook.heroUrl,
        hiResHeroUrl: existingLook.hiResHeroUrl || existingLook.heroUrl,
        frames: existingLook.frames || { idle: existingLook.heroUrl },
        wardrobe,
        lookVersion: nextLookVersion,
        activeLookKey: existingLook.lookKey || cacheKey,
        sheetStatus: existingLook.sheetStatus || 'ready',
      });
      await scaleMetrics.ensureCharacterSpriteMetrics(updated, { slug, uploadsDir: uploads });
      broadcastToVillage(slug, { type: 'character:updated', character: updated, outfitChanged: true });
      return res.json({
        character: store.sanitizeCharacterForRole(updated, { role: req.villageRole, creatorToken: req.creatorToken }),
        cached: true,
      });
    }

    if (inFlightCharacterLookJobs.has(lockKey)) {
      return res.status(409).json({
        error: `Already tailoring ${char.name}'s look — hang tight a few seconds!`,
        inProgress: true,
      });
    }

    const refPhotoBuffers = resolveCharacterRefBuffers(char, uploads);
    if (!refPhotoBuffers.length) {
      return res.status(400).json({ error: 'No character image found on disk for outfit change' });
    }

    const dedupeKey = getRequestIdempotencyKey(req, `outfit:${char.id}:${styleId}:${outfitId}:${propId}`);
    const reservation = beginPaidReservation(res, {
      village: store.getVillage(slug),
      action: 'remixes',
      dedupeKey,
    });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    inFlightCharacterLookJobs.set(lockKey, { startedAt: Date.now(), label: 'outfit' });
    lockHeld = true;

    let baseHeroBuf = null;
    if (!notesChanged && !req.body.force && styleId === (char.styleId || 'mix') && char.baseHeroUrl) {
      const bp = path.join(uploads, path.basename(char.baseHeroUrl));
      if (fs.existsSync(bp)) baseHeroBuf = fs.readFileSync(bp);
    }

    const forged = await engine.forgeHeroCharacter({
      refPhotoBuffers,
      baseHeroBuf,
      subjectType,
      outfitId,
      propId,
      styleId,
      customNotes,
    });

    if (!store.isCharacterAlive(slug, char.id)) {
      giftPass.commitReservation(reservationId, reservation.estCostUsd, 'character deleted during outfit swap');
      return res.status(410).json({ error: 'Character was deleted while changing outfit.' });
    }

    const freshChar = store.getCharacter(slug, char.id) || char;
    const stamp = Date.now().toString(36);
    const fname = `char-${char.id}-${styleId}-${outfitId}-${stamp}.png`;
    fs.writeFileSync(path.join(uploads, fname), forged.normalizedPng);
    const heroUrl = `${mediaPrefix}/${fname}`;
    let hiResHeroUrl = heroUrl;
    if (forged.rawPng) {
      const hiName = `char-${char.id}-${styleId}-${outfitId}-${stamp}-2k.png`;
      fs.writeFileSync(path.join(uploads, hiName), forged.rawPng);
      hiResHeroUrl = `${mediaPrefix}/${hiName}`;
    }

    const wardrobe = preserveCurrentLookInWardrobe(freshChar);
    const lookKey = `look-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
    const entry = {
      lookKey,
      styleId,
      outfitId,
      propId,
      customNotes,
      heroUrl,
      hiResHeroUrl,
      frames: { idle: heroUrl },
      sheetStatus: 'generating',
      createdAt: Date.now(),
    };
    wardrobe[lookKey] = entry;
    wardrobe[cacheKey] = entry;
    wardrobe[styleKey] = entry;
    wardrobe[outfitId] = entry;

    const nextLookVersion = (Number(freshChar.lookVersion) || 1) + 1;
    const patch = {
      styleId,
      outfitId,
      propId,
      customNotes,
      heroUrl,
      hiResHeroUrl,
      frames: { idle: heroUrl },
      wardrobe,
      lookVersion: nextLookVersion,
      activeLookKey: lookKey,
      sheetStatus: 'generating',
    };
    if (notesChanged || req.body.force || styleId !== (freshChar.styleId || 'mix')) patch.baseHeroUrl = heroUrl;

    const updated = store.updateCharacter(slug, char.id, patch);
    await scaleMetrics.ensureCharacterSpriteMetrics(updated, { slug, uploadsDir: uploads });

    giftPass.commitReservation(reservationId, reservation.estCostUsd, 'outfit remix ready');
    store.recordGiftUsage(slug, 'remixes', 1, { skipLedgerSpend: true });
    broadcastToVillage(slug, { type: 'character:updated', character: updated, outfitChanged: true });
    res.json({
      character: store.sanitizeCharacterForRole(updated, { role: req.villageRole, creatorToken: req.creatorToken }),
      cached: false,
      giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)),
    });

    generateSpriteSheetInBackground({
      slug,
      charId: char.id,
      subjectType,
      outfitId,
      heroPngBuf: forged.normalizedPng,
      heroFalUrl: forged.falUrl,
      styleId,
      expectedLookVersion: nextLookVersion,
      expectedHeroUrl: heroUrl,
      expectedLookKey: lookKey,
    });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error('Outfit swap error:', err.message);
    res.status(500).json({ error: err.message || 'Could not change outfit' });
  } finally {
    if (lockHeld) inFlightCharacterLookJobs.delete(lockKey);
  }
});

// =========================================================================
// STAGED "CHANGE LOOK" WORKFLOW (Before & After -> Keep This Look / Try Again / Cancel + Wardrobe Restore)
// - Lets family pick Art Style + Outfit + Detailed Multiline Custom Tailor together, generate ONCE,
//   review side-by-side Before & After, and approve before replacing the active character!
// - Preserves identity, height, memorial halo, voice recordings, keepsakes & every previous wardrobe look!
// =========================================================================
app.post('/api/characters/:id/look/preview', async (req, res) => {
  pruneExpiredLookPreviews();
  const slug = resolveSlug(req);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  const lockKey = `${slug}:${req.params.id}`;
  let reservationId = null;
  let lockHeld = false;

  try {
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });

    if (inFlightCharacterLookJobs.has(lockKey)) {
      return res.status(409).json({
        error: `Already creating a new look preview for ${char.name} — hang tight a few seconds!`,
        inProgress: true,
      });
    }

    const subjectType = char.subjectType || 'person';
    const styleObj = catalog.getStyle(req.body?.styleId || char.styleId);
    const styleId = styleObj.id;
    const outfitObj = catalog.getOutfit(req.body?.outfitId || char.outfitId, subjectType);
    const outfitId = outfitObj.id;
    const propId = req.body?.propId !== undefined ? catalog.getProp(req.body.propId, subjectType).id : (char.propId || 'auto');
    const customNotes = req.body?.customNotes !== undefined
      ? String(req.body.customNotes || '').trim().slice(0, MAX_CUSTOM_NOTES_LEN)
      : (char.customNotes || '');

    const refPhotoBuffers = resolveCharacterRefBuffers(char, uploads);
    if (!refPhotoBuffers.length) {
      return res.status(400).json({ error: 'No reference image found on disk for creating a new look.' });
    }

    const dedupeKey = getRequestIdempotencyKey(req, '');
    const reservation = beginPaidReservation(res, {
      village: store.getVillage(slug),
      action: 'remixes',
      dedupeKey: dedupeKey ? `lookpreview:${dedupeKey}` : '',
    });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    inFlightCharacterLookJobs.set(lockKey, { startedAt: Date.now(), label: 'preview' });
    lockHeld = true;

    let baseHeroBuf = null;
    const sameStyle = styleId === (char.styleId || 'mix');
    if (sameStyle && !customNotes && !req.body?.force && char.baseHeroUrl) {
      const bp = path.join(uploads, path.basename(char.baseHeroUrl));
      if (fs.existsSync(bp)) baseHeroBuf = fs.readFileSync(bp);
    }

    const forged = await engine.forgeHeroCharacter({
      refPhotoBuffers,
      baseHeroBuf,
      subjectType,
      outfitId,
      propId,
      styleId,
      customNotes,
    });

    if (!store.isCharacterAlive(slug, char.id)) {
      giftPass.commitReservation(reservationId, reservation.estCostUsd, 'character deleted during look preview');
      return res.status(410).json({ error: 'Character was deleted while creating this look.' });
    }

    // Discard any superseded staged preview file for this character only AFTER the new preview succeeds!
    const replacePreviewId = String(req.body?.replacePreviewId || '').trim();
    if (replacePreviewId) {
      const oldKey = `${slug}:${char.id}:${replacePreviewId}`;
      const oldRec = pendingLookPreviews.get(oldKey);
      if (oldRec) {
        unlinkUploadedMediaUrls(oldRec.uploadsDir, oldRec.mediaPrefix, [oldRec.heroUrl, oldRec.hiResHeroUrl]);
        pendingLookPreviews.delete(oldKey);
      }
    }

    const previewId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const fname = `preview-${char.id}-${previewId}.png`;
    fs.writeFileSync(path.join(uploads, fname), forged.normalizedPng);
    const heroUrl = `${mediaPrefix}/${fname}`;
    let hiResHeroUrl = heroUrl;
    if (forged.rawPng) {
      const hiName = `preview-${char.id}-${previewId}-2k.png`;
      fs.writeFileSync(path.join(uploads, hiName), forged.rawPng);
      hiResHeroUrl = `${mediaPrefix}/${hiName}`;
    }

    const record = {
      previewId,
      slug,
      charId: char.id,
      subjectType,
      styleId,
      styleName: styleObj.name,
      outfitId,
      outfitName: outfitObj.name,
      propId,
      customNotes,
      heroUrl,
      hiResHeroUrl,
      heroFalUrl: forged.falUrl || null,
      uploadsDir: uploads,
      mediaPrefix,
      createdAt: Date.now(),
    };
    pendingLookPreviews.set(`${slug}:${char.id}:${previewId}`, record);

    giftPass.commitReservation(reservationId, reservation.estCostUsd, 'staged look preview ready');
    store.recordGiftUsage(slug, 'remixes', 1, { skipLedgerSpend: true });

    const latestChar = store.getCharacter(slug, char.id) || char;
    res.json({
      ok: true,
      preview: {
        previewId,
        heroUrl,
        hiResHeroUrl,
        styleId,
        styleName: styleObj.name,
        outfitId,
        outfitName: outfitObj.name,
        propId,
        customNotes,
      },
      current: {
        heroUrl: latestChar.heroUrl,
        styleId: latestChar.styleId || 'mix',
        outfitId: latestChar.outfitId,
        customNotes: latestChar.customNotes || '',
      },
      character: store.sanitizeCharacterForRole(latestChar, {
        role: req.villageRole,
        creatorToken: req.creatorToken,
        claimRequests: store.getVillage(slug)?.claimRequests,
      }),
    });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error('Staged look preview error:', err.message);
    res.status(500).json({ error: err.message || 'Could not create look preview — please try again.' });
  } finally {
    if (lockHeld) inFlightCharacterLookJobs.delete(lockKey);
  }
});

app.post('/api/characters/:id/look/apply', async (req, res) => {
  pruneExpiredLookPreviews();
  const slug = resolveSlug(req);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  try {
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });

    const previewId = String(req.body?.previewId || '').trim();
    const recKey = `${slug}:${char.id}:${previewId}`;
    const rec = pendingLookPreviews.get(recKey);
    if (!rec) {
      return res.status(404).json({ error: 'That preview expired or was already applied. Try creating a fresh preview!' });
    }

    const previewPath = path.join(uploads, path.basename(rec.heroUrl));
    if (!fs.existsSync(previewPath)) {
      pendingLookPreviews.delete(recKey);
      return res.status(404).json({ error: 'Preview artwork is no longer on disk. Please try again.' });
    }
    const heroPngBuf = fs.readFileSync(previewPath);

    // Promote preview files to permanent char-* filenames so character cleanup & keepsakes track them cleanly
    const stamp = Date.now().toString(36);
    const permName = `char-${char.id}-${rec.styleId}-${rec.outfitId}-${stamp}.png`;
    fs.renameSync(previewPath, path.join(uploads, permName));
    const heroUrl = `${mediaPrefix}/${permName}`;

    let hiResHeroUrl = heroUrl;
    if (rec.hiResHeroUrl && rec.hiResHeroUrl !== rec.heroUrl) {
      const hiPreviewPath = path.join(uploads, path.basename(rec.hiResHeroUrl));
      if (fs.existsSync(hiPreviewPath)) {
        const hiPermName = `char-${char.id}-${rec.styleId}-${rec.outfitId}-${stamp}-2k.png`;
        fs.renameSync(hiPreviewPath, path.join(uploads, hiPermName));
        hiResHeroUrl = `${mediaPrefix}/${hiPermName}`;
      }
    }
    pendingLookPreviews.delete(recKey);

    // Preserve previous active look in wardrobe before activating the new look!
    const wardrobe = preserveCurrentLookInWardrobe(char);
    const lookKey = `look-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
    const cacheKey = `${rec.styleId}__${rec.outfitId}__${rec.propId}`;
    const styleKey = `${rec.styleId}__${rec.outfitId}`;
    const entry = {
      lookKey,
      styleId: rec.styleId,
      outfitId: rec.outfitId,
      propId: rec.propId,
      customNotes: rec.customNotes || '',
      heroUrl,
      hiResHeroUrl,
      frames: { idle: heroUrl },
      sheetStatus: engine.getEngineStatus().falEnabled ? 'generating' : 'ready',
      createdAt: Date.now(),
    };
    wardrobe[lookKey] = entry;
    // Update quick-lookup aliases only if no distinct customNotes conflict; unique lookKey preserves all history!
    wardrobe[cacheKey] = entry;
    wardrobe[styleKey] = entry;
    wardrobe[rec.outfitId] = entry;

    const nextLookVersion = (Number(char.lookVersion) || 1) + 1;
    const updated = store.updateCharacter(slug, char.id, {
      styleId: rec.styleId,
      outfitId: rec.outfitId,
      propId: rec.propId,
      customNotes: rec.customNotes || '',
      baseHeroUrl: heroUrl,
      heroUrl,
      hiResHeroUrl,
      frames: { idle: heroUrl },
      wardrobe,
      lookVersion: nextLookVersion,
      activeLookKey: lookKey,
      sheetStatus: engine.getEngineStatus().falEnabled ? 'generating' : 'ready',
    });
    await scaleMetrics.ensureCharacterSpriteMetrics(updated, { slug, uploadsDir: uploads });

    broadcastToVillage(slug, {
      type: 'character:updated',
      character: updated,
      outfitChanged: true,
      styleChanged: rec.styleId !== (char.styleId || 'mix'),
      styleName: rec.styleName,
    });
    res.json({
      ok: true,
      character: store.sanitizeCharacterForRole(updated, {
        role: req.villageRole,
        creatorToken: req.creatorToken,
        claimRequests: store.getVillage(slug)?.claimRequests,
      }),
    });

    if (engine.getEngineStatus().falEnabled) {
      generateSpriteSheetInBackground({
        slug,
        charId: char.id,
        subjectType: rec.subjectType,
        outfitId: rec.outfitId,
        heroPngBuf,
        heroFalUrl: rec.heroFalUrl,
        styleId: rec.styleId,
        expectedLookVersion: nextLookVersion,
        expectedHeroUrl: heroUrl,
        expectedLookKey: lookKey,
      });
    }
  } catch (err) {
    console.error('Apply look preview error:', err.message);
    res.status(500).json({ error: err.message || 'Could not apply this look.' });
  }
});

app.post('/api/characters/:id/look/cancel', (req, res) => {
  const slug = resolveSlug(req);
  const char = store.getCharacter(slug, req.params.id);
  if (!char) return res.status(404).json({ error: 'Character not found' });
  const previewId = String(req.body?.previewId || '').trim();
  if (previewId) {
    const recKey = `${slug}:${char.id}:${previewId}`;
    const rec = pendingLookPreviews.get(recKey);
    if (rec) {
      unlinkUploadedMediaUrls(rec.uploadsDir, rec.mediaPrefix, [rec.heroUrl, rec.hiResHeroUrl]);
      pendingLookPreviews.delete(recKey);
    }
  }
  res.json({ ok: true, cancelled: true });
});

app.post('/api/characters/:id/look/restore', async (req, res) => {
  const slug = resolveSlug(req);
  const { uploads } = store.getVillageDir(slug);
  try {
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });

    const requestedKey = String(req.body?.lookKey || '').trim();
    const requestedHero = String(req.body?.heroUrl || '').trim();
    const wardrobe = preserveCurrentLookInWardrobe(char);

    let chosenKey = null;
    let chosenEntry = null;
    if (requestedKey && wardrobe[requestedKey] && wardrobe[requestedKey].heroUrl) {
      chosenKey = requestedKey;
      chosenEntry = wardrobe[requestedKey];
    } else if (requestedHero) {
      const found = Object.entries(wardrobe).find(
        ([, v]) => v && typeof v === 'object' && v.heroUrl === requestedHero
      );
      if (found) {
        chosenKey = found[0];
        chosenEntry = found[1];
      }
    }
    if (!chosenEntry || !chosenEntry.heroUrl) {
      return res.status(404).json({ error: 'Saved wardrobe look not found.' });
    }

    const nextLookVersion = (Number(char.lookVersion) || 1) + 1;
    const restoredFrames =
      chosenEntry.frames && typeof chosenEntry.frames === 'object' && Object.keys(chosenEntry.frames).length
        ? { ...chosenEntry.frames, idle: chosenEntry.heroUrl }
        : { idle: chosenEntry.heroUrl };

    const updated = store.updateCharacter(slug, char.id, {
      styleId: chosenEntry.styleId || char.styleId || 'mix',
      outfitId: chosenEntry.outfitId || char.outfitId,
      propId: chosenEntry.propId || char.propId || 'auto',
      customNotes: chosenEntry.customNotes !== undefined ? chosenEntry.customNotes : '',
      heroUrl: chosenEntry.heroUrl,
      hiResHeroUrl: chosenEntry.hiResHeroUrl || chosenEntry.heroUrl,
      baseHeroUrl: chosenEntry.heroUrl,
      frames: restoredFrames,
      wardrobe,
      lookVersion: nextLookVersion,
      activeLookKey: chosenEntry.lookKey || chosenKey,
      sheetStatus: chosenEntry.sheetStatus || 'ready',
    });
    await scaleMetrics.ensureCharacterSpriteMetrics(updated, { slug, uploadsDir: uploads });

    broadcastToVillage(slug, { type: 'character:updated', character: updated, outfitChanged: true });
    res.json({
      ok: true,
      restored: true,
      character: store.sanitizeCharacterForRole(updated, {
        role: req.villageRole,
        creatorToken: req.creatorToken,
        claimRequests: store.getVillage(slug)?.claimRequests,
      }),
    });
  } catch (err) {
    console.error('Restore wardrobe look error:', err.message);
    res.status(500).json({ error: err.message || 'Could not restore wardrobe look.' });
  }
});

// NATIVE 9:16 VERTICAL SOCIAL REELS VIDEO CREATOR!
app.post('/api/characters/:id/social-reel', upload.single('audio'), async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  let reservationId = null;

  try {
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    if (!char.heroUrl) return res.status(400).json({ error: 'Character not sculpted yet' });

    const heroPath = path.join(uploads, path.basename(char.heroUrl));
    if (!fs.existsSync(heroPath)) return res.status(404).json({ error: 'Character image file missing' });

    const vibe = catalog.getReelVibe(req.body?.vibeId);
    let audioBuffer = null;
    let audioMime = 'audio/wav';
    let voiceAudioUrl = char.voiceAudioUrl || null;

    if (req.file) {
      const aName = `voice-${char.id}-${Date.now().toString(36)}.wav`;
      fs.writeFileSync(path.join(uploads, aName), req.file.buffer);
      voiceAudioUrl = `${mediaPrefix}/${aName}`;
      audioBuffer = req.file.buffer;
      audioMime = req.file.mimetype || 'audio/wav';
    } else if (vibe.requiresVoice && voiceAudioUrl) {
      const ap = path.join(uploads, path.basename(voiceAudioUrl));
      if (fs.existsSync(ap)) audioBuffer = fs.readFileSync(ap);
    }

    if (vibe.requiresVoice && !audioBuffer) {
      return res.status(400).json({ error: 'Record a quick 5-second voice greeting or pet bark first for a Talking Story Reel!' });
    }

    const dedupeKey = getRequestIdempotencyKey(req, `reel:${char.id}:${vibe.id}`);
    const reservation = beginPaidReservation(res, { village, action: 'videos', dedupeKey });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    store.updateCharacter(slug, char.id, { voiceAudioUrl, socialReelStatus: 'generating' });
    broadcastToVillage(slug, { type: 'character:updated', character: store.getCharacter(slug, char.id) });

    const defaultSceneName = vibe.backdrop || 'village';
    let backdropPath = path.join(__dirname, 'public', 'assets', 'scenes', `${defaultSceneName}.jpg`);
    const districts = catalog.getDistrictsForVillage(village);
    const charDistrict = districts.find((d) => d.id === char.districtId);
    if (charDistrict && !charDistrict.builtin && charDistrict.image.startsWith(`/media/${slug}/`)) {
      const customBg = path.join(uploads, path.basename(charDistrict.image));
      if (fs.existsSync(customBg)) backdropPath = customBg;
    }

    const { mp4Buf } = await engine.forgeSocialReel({
      heroBuffer: fs.readFileSync(heroPath),
      subjectType: char.subjectType || 'person',
      styleId: char.styleId || 'mix',
      outfitId: char.outfitId,
      vibeId: vibe.id,
      backdropPath,
      audioBuffer,
      audioMime,
      maxVoiceSeconds: req.villageRole === 'admin' || familyGate.isFamilyGateEnabled(village) ? null : 6.2,
    });

    if (!store.isCharacterAlive(slug, char.id)) {
      giftPass.commitReservation(reservationId, reservation.estCostUsd, 'character deleted during reel generation');
      return res.status(410).json({ error: 'Character was deleted while generating the reel.' });
    }

    const reelId = uuidv4().slice(0, 8);
    const vName = `reel-${char.id}-${vibe.id}-${Date.now().toString(36)}.mp4`;
    fs.writeFileSync(path.join(uploads, vName), mp4Buf);
    const reel = {
      id: reelId,
      vibeId: vibe.id,
      vibeName: vibe.name,
      emoji: vibe.emoji,
      aspectRatio: '9:16',
      url: `${mediaPrefix}/${vName}`,
      createdAt: Date.now(),
    };

    const existingReels = Array.isArray(char.socialReels) ? char.socialReels : [];
    const socialReels = [reel, ...existingReels].slice(0, 12);

    const updated = store.updateCharacter(slug, char.id, {
      socialReels,
      socialReelStatus: 'ready',
    });

    giftPass.commitReservation(reservationId, reservation.estCostUsd, 'social reel ready');
    store.recordGiftUsage(slug, 'videos', 1, { skipLedgerSpend: true });
    broadcastToVillage(slug, { type: 'character:updated', character: updated, reelReady: true });
    res.status(201).json({
      character: store.sanitizeCharacterForRole(updated, { role: req.villageRole, creatorToken: req.creatorToken }),
      reel,
      giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)),
    });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error('Social reel error:', err.message);
    const failed = store.updateCharacter(slug, req.params.id, { socialReelStatus: 'error' });
    if (failed) broadcastToVillage(slug, { type: 'character:updated', character: failed });
    res.status(err.statusCode || 500).json({ error: err.message || 'Could not generate 9:16 social reel' });
  }
});

// TALKING / BARKING LIP-SYNC ENDPOINT (Record Voice Anytime!)
app.post('/api/characters/:id/talking-video', upload.single('audio'), async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  let reservationId = null;

  try {
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    if (!char.heroUrl) return res.status(400).json({ error: 'Character not sculpted yet' });
    if (!req.file) return res.status(400).json({ error: 'Please record a voice greeting first!' });

    const heroPath = path.join(uploads, path.basename(char.heroUrl));
    if (!fs.existsSync(heroPath)) return res.status(404).json({ error: 'Character file missing' });

    const dedupeKey = getRequestIdempotencyKey(req, `talk:${char.id}`);
    const reservation = beginPaidReservation(res, { village, action: 'videos', dedupeKey });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    const aName = `voice-${char.id}-${Date.now().toString(36)}.wav`;
    fs.writeFileSync(path.join(uploads, aName), req.file.buffer);
    const voiceAudioUrl = `${mediaPrefix}/${aName}`;

    store.updateCharacter(slug, char.id, {
      voiceAudioUrl,
      talkingVideoStatus: 'generating',
      livingVideoStatus: 'generating',
    });
    broadcastToVillage(slug, { type: 'character:updated', character: store.getCharacter(slug, char.id) });

    const { mp4Buf } = await engine.forgeTalkingVideo({
      heroBuffer: fs.readFileSync(heroPath),
      audioBuffer: req.file.buffer,
      audioMime: req.file.mimetype || 'audio/wav',
      subjectType: char.subjectType || 'person',
      styleId: char.styleId || 'mix',
      maxVoiceSeconds: req.villageRole === 'admin' || familyGate.isFamilyGateEnabled(village) ? null : 6.2,
    });

    if (!store.isCharacterAlive(slug, char.id)) {
      giftPass.commitReservation(reservationId, reservation.estCostUsd, 'character deleted during talking video');
      return res.status(410).json({ error: 'Character was deleted while generating the talking video.' });
    }

    const vName = `talking-${char.id}-${Date.now().toString(36)}.mp4`;
    fs.writeFileSync(path.join(uploads, vName), mp4Buf);
    const talkingVideoUrl = `${mediaPrefix}/${vName}`;

    const updated = store.updateCharacter(slug, char.id, {
      talkingVideoUrl,
      talkingVideoStatus: 'ready',
      livingVideoUrl: talkingVideoUrl,
      livingVideoStatus: 'ready',
    });

    giftPass.commitReservation(reservationId, reservation.estCostUsd, 'talking video ready');
    store.recordGiftUsage(slug, 'videos', 1, { skipLedgerSpend: true });
    broadcastToVillage(slug, { type: 'character:updated', character: updated, videoReady: true, premiereVideo: true });
    res.json({
      character: store.sanitizeCharacterForRole(updated, { role: req.villageRole, creatorToken: req.creatorToken }),
      giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)),
    });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error('Talking lip-sync error:', err.message);
    const failed = store.updateCharacter(slug, req.params.id, { talkingVideoStatus: 'error', livingVideoStatus: 'idle' });
    if (failed) broadcastToVillage(slug, { type: 'character:updated', character: failed });
    res.status(500).json({ error: err.message || 'Could not generate talking video' });
  }
});

// LIVE ELEVENLABS SANTA WELCOME ANNOUNCER (Compliance-gated + cache-first + multi-TV in-flight coalescing!)
app.post('/api/tts/announce', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const policy = compliance.getVillageFeaturePolicy(village);
  try {
    if (!policy.allowElevenLabsTts) {
      return res.status(403).json({
        error: 'Live ElevenLabs voice announcements are turned off for this family world — pre-rendered local sound effects remain active!',
        complianceGated: true,
      });
    }
    if (!elevenlabs.isEnabled()) {
      return res.status(503).json({ error: 'ElevenLabs voice announcer is not configured yet' });
    }
    const text = String(req.body?.text || '').trim().slice(0, 260);
    if (!text) return res.status(400).json({ error: 'Announcement text is required' });
    const voiceKey = String(req.body?.voiceKey || 'santa');

    // Cache hits & concurrent multi-TV coalesced followers cost $0.00 and trigger ZERO extra reservations!
    const result = await elevenlabs.synthesizeSpeechMp3Coalesced({
      text,
      voiceKey,
      reserveBeforeCall: () =>
        beginPaidReservation(res, {
          village,
          action: 'ttsAnnounce',
          bucket: 'elevenlabs',
          countAgainstQuota: false,
        }),
      onCommit: (reservation) => {
        if (reservation?.reservationId) {
          giftPass.commitReservation(reservation.reservationId, reservation.estCostUsd, 'tts announce synthesized');
        }
      },
      onFailure: (reservation, err) => {
        if (reservation?.reservationId) {
          handleReservationFailure(reservation.reservationId, err);
        }
      },
    });

    if (result.cacheState === 'blocked' || res.headersSent) return;

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-TTS-Cache', result.cacheState || 'miss');
    res.send(result.mp3Buf);
  } catch (err) {
    console.error('TTS announce error:', err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message || 'Could not synthesize announcement' });
    }
  }
});

// LIVE REAL-TIME CONVERSATIONAL SANTA VOICE (Compliance-gated + concurrency lock + multi-TV live broadcast!)
app.post('/api/santa/session', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const policy = compliance.getVillageFeaturePolicy(village);
  let lease = null;

  try {
    if (!policy.allowLiveSanta) {
      return res.status(403).json({
        error: 'Live conversational Santa is turned off for this family world — tap Ask Santa Guide anytime for instant free help!',
        complianceGated: true,
        fallbackAvailable: true,
      });
    }
    if (!elevenlabs.isEnabled()) {
      return res.status(503).json({ error: 'ElevenLabs Live Voice is not configured on this server yet' });
    }

    const speakerName = String(req.body?.speakerName || '').trim().slice(0, 32);
    const deviceType = String(req.body?.deviceType || 'tv').toLowerCase() === 'phone' ? 'phone' : 'tv';
    lease = giftPass.startSantaSessionLease(village, { speakerName, deviceType });
    if (!lease.allowed) {
      return res.status(lease.status || 402).json({
        error: lease.error,
        farewell: lease.farewell || null,
        santaLimitReached: Boolean(lease.santaLimitReached),
        familyBudgetReached: Boolean(lease.familyBudgetReached),
        concurrentSession: Boolean(lease.concurrentSession),
        activeSession: lease.activeSession || null,
        campaignBudgetReached: Boolean(lease.campaignBudgetReached),
        failClosed: Boolean(lease.failClosed),
        usedSeconds: lease.usedSeconds,
        remainingSeconds: lease.remainingSeconds ?? 0,
        fallbackAvailable: true,
      });
    }

    const creds = await elevenlabs.getSantaSessionCredentials();
    const liveState = giftPass.getSantaLiveState(village);
    broadcastToVillage(slug, { type: 'santa:live-state', santaLiveState: liveState });
    res.json({
      ...creds,
      sessionId: lease.sessionId,
      speakerName: lease.speakerName || '',
      deviceType: lease.deviceType || deviceType,
      maxDurationSeconds: lease.maxDurationSeconds,
      remainingSeconds: lease.remainingSeconds,
      usedSeconds: lease.usedSeconds,
      maxSeconds: lease.maxSeconds,
      santaLiveState: liveState,
    });
  } catch (err) {
    if (lease?.sessionId) {
      try {
        giftPass.endSantaSessionLease(village, lease.sessionId, { failedPreConnect: true });
        broadcastToVillage(slug, { type: 'santa:live-state', santaLiveState: giftPass.getSantaLiveState(village) });
      } catch (_) {}
    }
    console.error('Santa session error:', err.message);
    res.status(500).json({ error: err.message || 'Could not start Talk to Santa voice session' });
  }
});

app.post('/api/santa/session/heartbeat', (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const sessionId = String(req.body?.sessionId || '').trim();
  if (!sessionId) return res.status(400).json({ error: 'sessionId is required' });
  try {
    const status = giftPass.heartbeatSantaSession(village, sessionId);
    if (status.shouldEnd) {
      broadcastToVillage(slug, { type: 'santa:live-state', santaLiveState: giftPass.getSantaLiveState(village) });
    }
    res.json(status);
  } catch (err) {
    res.status(503).json({ error: 'Could not verify Santa session timer', shouldEnd: true });
  }
});

app.post('/api/santa/session/end', (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const sessionId = String(req.body?.sessionId || '').trim();
  const elapsedOverride = req.body?.elapsedSeconds !== undefined ? Number(req.body.elapsedSeconds) : null;
  const failedPreConnect = Boolean(req.body?.failedPreConnect);
  try {
    const result = giftPass.endSantaSessionLease(village, sessionId, {
      elapsedSecondsOverride: Number.isFinite(elapsedOverride) ? elapsedOverride : null,
      failedPreConnect,
    });
    const liveState = giftPass.getSantaLiveState(village);
    broadcastToVillage(slug, { type: 'santa:live-state', santaLiveState: liveState });
    res.json({ ok: true, ...result, santaLiveState: liveState });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not end Santa session' });
  }
});

// HOST-CONTROLLED OPTIONAL PRIVATE SANTA CAMERA TOGGLE (Hard-blocked on Social worlds & non-eligible worlds!)
app.post('/api/village/camera', (req, res) => {
  if (!requireRole(req, res, 'host')) return;
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const policy = compliance.getVillageFeaturePolicy(village);
  if (policy.isSocial) {
    return res.status(403).json({ error: 'Santa camera is unavailable on public Social worlds.' });
  }
  if (!policy.cameraEligible) {
    return res.status(403).json({ error: 'Santa camera is not enabled for this private village.' });
  }
  try {
    const enabled = Boolean(req.body?.enabled);
    const santaCamera = store.setVillageCameraEnabled(slug, enabled);
    const updatedVillage = store.getVillage(slug);
    const updatedPolicy = compliance.getVillageFeaturePolicy(updatedVillage);
    broadcastToVillage(slug, { type: 'policy:updated', policy: updatedPolicy });
    res.json({ ok: true, santaCamera, policy: updatedPolicy });
  } catch (err) {
    res.status(403).json({ error: err.message });
  }
});

// OPTIONAL PRIVATE-HOST SINGLE-STILL "SHOW SANTA SOMETHING" (Zero frames saved! Host + Eligible + Enabled + Explicit Confirmation required!)
app.post('/api/santa/see', async (req, res) => {
  if (!requireRole(req, res, 'host')) return;
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const policy = compliance.getVillageFeaturePolicy(village);
  let reservationId = null;

  try {
    if (policy.isSocial) {
      return res.status(403).json({ error: 'Santa camera is unavailable on public Social worlds.' });
    }
    if (!policy.cameraEligible || !policy.cameraEnabled || !policy.allowWebcamVision) {
      return res.status(403).json({ error: 'Santa camera is OFF for this world. Only an eligible private host can enable it in Host Settings.' });
    }
    if (req.body?.confirmSingleStill !== true) {
      return res.status(400).json({
        error: 'Separate confirmation is required to send ONE single still photo to Santa.',
        confirmationRequired: true,
      });
    }
    const imageBase64 = req.body?.imageBase64;
    if (!imageBase64) return res.status(400).json({ error: 'Still image is required' });

    const reservation = beginPaidReservation(res, {
      village,
      action: 'santaVision',
      bucket: 'otherAi',
      countAgainstQuota: false,
    });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    const description = await elevenlabs.analyzeWebcamFrameWithGemini({
      imageBase64,
      question: req.body?.question || '',
      allowDirectGemini: true,
    });
    giftPass.commitReservation(reservationId, reservation.estCostUsd, 'private host single-still vision');
    res.json({ description, stored: false });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error('Santa Vision error:', err.message);
    res.status(500).json({ error: err.message || 'Santa could not view that still right now' });
  }
});

// INTERACTIVE "ASK SANTA" APP CONCIERGE GUIDE (Free local scripted fallback when direct Gemini is gated off!)
app.post('/api/santa/ask', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const policy = compliance.getVillageFeaturePolicy(village);
  let reservationId = null;

  try {
    const question = String(req.body?.question || '').trim().slice(0, 400);
    if (policy.allowAskSantaAi && question) {
      const reservation = beginPaidReservation(res, {
        village,
        action: 'santaAskAi',
        bucket: 'otherAi',
        countAgainstQuota: false,
      });
      if (!reservation) return;
      reservationId = reservation.reservationId;
    }

    const result = await elevenlabs.askSantaConcierge({
      question,
      page: String(req.body?.page || 'join').slice(0, 24),
      activeTab: String(req.body?.activeTab || '').slice(0, 24),
      characterName: String(req.body?.characterName || '').slice(0, 40),
      partyTitle: village.partyTitle || 'Holiday World',
      castCount: (village.characters || []).length,
      postersCount: (village.posters || []).length,
      memoriesCount: (village.memories || []).length,
      allowDirectGemini: Boolean(policy.allowAskSantaAi && reservationId),
    });

    if (reservationId) {
      if (result.aiPowered) {
        giftPass.commitReservation(reservationId, giftPass.ACTION_COST_USD.santaAskAi, 'ask santa ai');
      } else {
        giftPass.releaseReservation(reservationId, 'fell back to local guide');
      }
    }

    res.json({
      ...result,
      voiceEnabled: policy.allowElevenLabsTts,
      voiceAskEnabled: policy.allowSantaVoiceAskStt,
    });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error('Ask Santa error:', err.message);
    res.status(500).json({ error: err.message || 'Santa is checking on the reindeer — try again!' });
  }
});

// TAP-TO-TALK VOICE FALLBACK FOR "ASK SANTA" (Compliance-gated; offline typed Ask Santa always works!)
app.post('/api/santa/voice-ask', upload.single('audio'), async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const policy = compliance.getVillageFeaturePolicy(village);
  let reservationId = null;

  try {
    if (!policy.allowSantaVoiceAskStt) {
      return res.status(403).json({
        error: 'Voice-to-text Ask Santa is turned off for this family world — type your question or tap any quick button below!',
        complianceGated: true,
      });
    }
    if (!req.file || !req.file.buffer?.length) {
      return res.status(400).json({ error: 'No voice clip received — tap the mic and ask Santa a question!' });
    }

    const reservation = beginPaidReservation(res, {
      village,
      action: 'santaVoiceAsk',
      bucket: 'otherAi',
      countAgainstQuota: false,
    });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    const transcript = await elevenlabs.transcribeSantaAudioWithGemini({
      audioBuf: req.file.buffer,
      mimeType: req.file.mimetype || 'audio/webm',
      allowDirectGemini: true,
    });
    const result = await elevenlabs.askSantaConcierge({
      question: transcript,
      page: String(req.body?.page || 'join').slice(0, 24),
      activeTab: String(req.body?.activeTab || '').slice(0, 24),
      characterName: String(req.body?.characterName || '').slice(0, 40),
      partyTitle: village.partyTitle || 'Holiday World',
      castCount: (village.characters || []).length,
      postersCount: (village.posters || []).length,
      memoriesCount: (village.memories || []).length,
      allowDirectGemini: true,
    });
    giftPass.commitReservation(reservationId, reservation.estCostUsd, 'santa voice ask');
    res.json({ transcript, ...result, voiceEnabled: policy.allowElevenLabsTts });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error('Ask Santa voice error:', err.message);
    res.status(500).json({ error: err.message || 'Santa could not hear that — try again!' });
  }
});

// SANITIZED KEEPSAKE ASSET MANIFEST (Excludes raw private sculpting inputs from guest & Picture Book exports!)
app.get('/api/village/export', (req, res) => {
  if (!requireRole(req, res, 'admin')) return;
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const baseUrl = getBaseUrl(req);
  const isHost = hasMinRole(req.villageRole, 'host');
  const includePrivateInputs = isHost && req.query.includeSources === '1';
  const abs = (u) => (!u ? null : /^https?:\/\//i.test(u) ? u : `${baseUrl}${u.startsWith('/') ? u : '/' + u}`);

  const manifest = {
    exportedAt: new Date().toISOString(),
    role: req.villageRole,
    privateInputsIncluded: includePrivateInputs,
    village: {
      slug: village.slug,
      partyTitle: village.partyTitle,
      partySubtitle: village.partySubtitle,
      expiresAt: village.expiresAt || null,
    },
    characters: (village.characters || []).map((c) => {
      const frames = {};
      for (const [k, v] of Object.entries(c.frames || {})) frames[k] = abs(v);
      const wardrobe = {};
      for (const [k, w] of Object.entries(c.wardrobe || {})) {
        const wf = {};
        for (const [fk, fv] of Object.entries(w.frames || {})) wf[fk] = abs(fv);
        wardrobe[k] = {
          styleId: w.styleId,
          outfitId: w.outfitId,
          propId: w.propId,
          heroUrl: abs(w.heroUrl),
          hiResHeroUrl: abs(w.hiResHeroUrl || w.heroUrl),
          frames: wf,
        };
      }
      const row = {
        id: c.id,
        name: c.name,
        subjectType: c.subjectType || 'person',
        styleId: c.styleId,
        outfitId: c.outfitId,
        propId: c.propId,
        customNotes: c.customNotes || '',
        zone: c.zone,
        districtId: c.districtId,
        heroUrl: abs(c.heroUrl),
        hiResHeroUrl: abs(c.hiResHeroUrl || c.heroUrl),
        frames,
        wardrobe,
        talkingVideoUrl: abs(c.talkingVideoUrl),
        livingVideoUrl: abs(c.livingVideoUrl),
        socialReels: (c.socialReels || []).map((r) => ({ ...r, url: abs(r.url) })),
        model3dUrl: abs(c.model3dUrl),
        createdAt: c.createdAt,
      };
      if (includePrivateInputs) {
        row.refPhotoUrls = (c.refPhotoUrls || []).map(abs);
        row.guestVideoUrl = abs(c.guestVideoUrl);
        row.voiceAudioUrl = abs(c.voiceAudioUrl);
      }
      return row;
    }),
    posters: (village.posters || []).map((p) => ({ ...p, url: abs(p.url), videoUrl: abs(p.videoUrl) })),
    memories: (village.memories || []).map((m) => {
      const copy = { ...m, url: abs(m.url) };
      delete copy.creatorToken;
      return copy;
    }),
    customDistricts: (village.customDistricts || []).map((d) => ({
      ...d,
      image: abs(d.image),
      interiors: (d.interiors || []).map((i) => ({ ...i, image: abs(i.image) })),
    })),
    heirlooms: (village.heirlooms || []).map((h) => {
      const copy = { ...h, imageUrl: abs(h.imageUrl) };
      delete copy.creatorToken;
      return copy;
    }),
    crystalKeepsakes: (village.crystalKeepsakes || []).map((ck) => {
      const copy = { ...ck, imageUrl: abs(ck.imageUrl) };
      delete copy.creatorToken;
      return copy;
    }),
    feudWinners: village.feudWinners || [],
    feudStats: village.feudStats || null,
  };

  if (req.query.download === '1') {
    res.setHeader('Content-Disposition', `attachment; filename="${slug}-keepsakes-manifest.json"`);
  }
  res.json(manifest);
});

// BULK DOWNLOAD OF PERMITTED FINISHED KEEPSAKES (.zip) — STRICTLY EXCLUDES RAW SCULPTING INPUTS!
app.get('/api/village/keepsakes.zip', (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}/`;
  const entries = [];
  const addedPaths = new Set();

  function addMediaFile(url, zipName) {
    if (typeof url !== 'string' || !url.startsWith(mediaPrefix)) return;
    const fname = path.basename(url);
    // Security invariant: NEVER include raw source photos, videos, or voice recordings in keepsake ZIP!
    if (isRawPrivateInputFilename(fname) || fname.startsWith('aivoice-')) return;
    const full = path.join(uploads, fname);
    if (!fs.existsSync(full) || addedPaths.has(full)) return;
    addedPaths.add(full);
    try {
      const stat = fs.statSync(full);
      entries.push({
        name: zipName,
        buffer: fs.readFileSync(full),
        mtime: stat.mtime,
      });
    } catch (_) {}
  }

  for (const c of village.characters || []) {
    const safeChar = String(c.name || c.id).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 28) || c.id;
    addMediaFile(c.hiResHeroUrl || c.heroUrl, `characters/${safeChar}-portrait.png`);
    if (c.talkingVideoUrl) addMediaFile(c.talkingVideoUrl, `characters/${safeChar}-talking.mp4`);
    if (c.livingVideoUrl && c.livingVideoUrl !== c.talkingVideoUrl) {
      addMediaFile(c.livingVideoUrl, `characters/${safeChar}-living.mp4`);
    }
    for (const r of c.socialReels || []) {
      addMediaFile(r.url, `reels/${safeChar}-${r.vibeId || r.id}.mp4`);
    }
    if (c.model3dUrl) addMediaFile(c.model3dUrl, `3d-figurines/${safeChar}.glb`);
  }

  for (const p of village.posters || []) {
    const safeTitle = String(p.title || p.id).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 32) || p.id;
    addMediaFile(p.url, `group-scenes/${safeTitle}-${p.id}.jpg`);
    if (p.videoUrl) addMediaFile(p.videoUrl, `group-scenes/${safeTitle}-${p.id}-movie.mp4`);
  }

  for (const m of village.memories || []) {
    const ext = path.extname(String(m.url || '')) || (m.kind === 'video' ? '.mp4' : '.jpg');
    addMediaFile(m.url, `party-memories/memory-${m.id}${ext}`);
  }

  for (const d of village.customDistricts || []) {
    const safeD = String(d.name || d.id).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 28) || d.id;
    addMediaFile(d.image, `custom-districts/${safeD}.jpg`);
    for (const room of d.interiors || []) {
      const safeR = String(room.name || room.id).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 28) || room.id;
      addMediaFile(room.image, `custom-districts/${safeD}-${safeR}.jpg`);
    }
  }

  if (Array.isArray(village.heirlooms) && village.heirlooms.length > 0) {
    const hlLines = [
      `${village.partyTitle || 'Holiday World'} — With Us in Spirit & Family Heirlooms`,
      '========================================================================',
      '',
    ];
    for (const h of village.heirlooms) {
      const safeH = String(h.title || h.id).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 32) || h.id;
      if (h.imageUrl) addMediaFile(h.imageUrl, `with-us-in-spirit/${safeH}-${h.id}.jpg`);
      hlLines.push(`🕯️ ${h.title}${h.subtitle ? ` — ${h.subtitle}` : ''} (${h.candles || 0} candles lit)`);
      if (h.story) hlLines.push(`   ${h.story}`);
      hlLines.push('');
    }
    entries.push({
      name: 'with-us-in-spirit.txt',
      buffer: Buffer.from(hlLines.join('\n'), 'utf8'),
      mtime: new Date(),
    });
  }

  if (Array.isArray(village.guestbook) && village.guestbook.length > 0) {
    const gbLines = [
      `${village.partyTitle || 'Holiday World'} — Holiday Guestbook`,
      '======================================================',
      '',
    ];
    for (const g of village.guestbook) {
      const loc = g.location ? ` (${g.location})` : '';
      const when = g.createdAt ? new Date(g.createdAt).toLocaleString('en-US') : '';
      gbLines.push(`${g.emoji || '🎄'} ${g.author || 'Family & Friends'}${loc}${when ? ` — ${when}` : ''}`);
      gbLines.push(`   ${g.message}`);
      gbLines.push('');
    }
    entries.push({
      name: 'guestbook.txt',
      buffer: Buffer.from(gbLines.join('\n'), 'utf8'),
      mtime: new Date(),
    });
  }

  // Always include a readable summary note inside the archive
  const readmeText = [
    `${village.partyTitle || 'Holiday World'} — Finished Keepsakes Archive`,
    `Exported: ${new Date().toISOString()}`,
    `Included finished files: ${entries.length}`,
    ...(village.welcomeNote ? ['', `Host Welcome Note: ${village.welcomeNote}`] : []),
    '',
    'Privacy note: Original source sculpting photos and raw voice recordings are intentionally excluded from keepsake archives.',
  ].join('\n');
  entries.unshift({ name: 'README.txt', buffer: Buffer.from(readmeText, 'utf8'), mtime: new Date() });

  const zipBuf = zipUtil.buildZipBuffer(entries);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${slug}-keepsakes.zip"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(zipBuf);
});

// HOST-ONLY EARLY FULL WORLD DELETION (Deletes entire village & files; refuses protected flagship/VIP worlds!)
app.delete('/api/village/self', (req, res) => {
  if (!requireRole(req, res, 'host')) return;
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  if (compliance.isProtectedVillage(village)) {
    return res.status(403).json({
      error: 'This private flagship world is protected from self-service deletion.',
      protected: true,
    });
  }
  const result = store.deleteVillageComplete(slug, { allowProtected: false });
  if (!result.deleted) return res.status(result.protected ? 403 : 400).json(result);
  // Disconnect any open WebSockets for this village cleanly
  for (const client of wss.clients) {
    if (client.villageSlug === slug) {
      try { client.close(1000, 'Village deleted by host'); } catch (_) {}
    }
  }
  res.json({ ok: true, ...result });
});

// TYPE-TO-TALK ELEVENLABS AI CHARACTER / PET VOICE -> 9:16 REEL OR 16:9 TV PREMIERE (Compliance-gated + reserved!)
app.post('/api/characters/:id/ai-voice-talk', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const policy = compliance.getVillageFeaturePolicy(village);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  const format = req.body?.format === 'tv' ? 'tv' : 'reel';
  let reservationId = null;

  try {
    if (!policy.allowElevenLabsTts) {
      return res.status(403).json({
        error: 'Type-to-Talk ElevenLabs AI Voices are turned off for this family world — record your own 5-second voice greeting or pet bark instead!',
        complianceGated: true,
      });
    }
    if (!elevenlabs.isEnabled()) {
      return res.status(503).json({ error: 'ElevenLabs AI Voices are not configured on this server yet' });
    }
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    if (!char.heroUrl) return res.status(400).json({ error: 'Character not sculpted yet' });

    const hiPath = char.hiResHeroUrl ? path.join(uploads, path.basename(char.hiResHeroUrl)) : null;
    const heroPath = hiPath && fs.existsSync(hiPath) ? hiPath : path.join(uploads, path.basename(char.heroUrl));
    if (!fs.existsSync(heroPath)) return res.status(404).json({ error: 'Character image file missing' });

    const text = String(req.body?.text || '').trim().slice(0, 220);
    if (!text) return res.status(400).json({ error: 'Type a holiday line for your character to say!' });

    const dedupeKey = getRequestIdempotencyKey(req, `aivoice:${char.id}:${format}`);
    const combinedEstCost =
      (giftPass.ACTION_COST_USD.videos || 0.9) + (giftPass.ACTION_COST_USD.ttsAnnounce || 0.03);
    const reservation = beginPaidReservation(res, {
      village,
      action: 'videos',
      estCostUsd: combinedEstCost,
      dedupeKey,
    });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    const defaultVoice = char.subjectType === 'pet' ? 'pup' : 'cowboy';
    const voiceKey = String(req.body?.voiceKey || defaultVoice);

    if (format === 'tv') {
      store.updateCharacter(slug, char.id, { talkingVideoStatus: 'generating', livingVideoStatus: 'generating' });
    } else {
      store.updateCharacter(slug, char.id, { socialReelStatus: 'generating' });
    }
    broadcastToVillage(slug, { type: 'character:updated', character: store.getCharacter(slug, char.id) });

    const { wavBuf, voice } = await elevenlabs.synthesizeSpeechWav16k({
      text,
      voiceKey,
      minSeconds: 5.5,
    });

    const stamp = Date.now().toString(36);
    const wavName = `aivoice-${char.id}-${voice.id}-${stamp}.wav`;
    fs.writeFileSync(path.join(uploads, wavName), wavBuf);
    const voiceAudioUrl = `${mediaPrefix}/${wavName}`;

    if (format === 'tv') {
      const { mp4Buf } = await engine.forgeTalkingVideo({
        heroBuffer: fs.readFileSync(heroPath),
        audioBuffer: wavBuf,
        audioMime: 'audio/wav',
        subjectType: char.subjectType || 'person',
        styleId: char.styleId || 'mix',
        maxVoiceSeconds: null,
      });

      if (!store.isCharacterAlive(slug, char.id)) {
        giftPass.commitReservation(reservationId, reservation.estCostUsd, 'character deleted during ai-voice tv');
        return res.status(410).json({ error: 'Character was deleted during video creation.' });
      }

      const vName = `talking-ai-${char.id}-${stamp}.mp4`;
      fs.writeFileSync(path.join(uploads, vName), mp4Buf);
      const talkingVideoUrl = `${mediaPrefix}/${vName}`;

      const updated = store.updateCharacter(slug, char.id, {
        voiceAudioUrl,
        talkingVideoUrl,
        talkingVideoStatus: 'ready',
        livingVideoUrl: talkingVideoUrl,
        livingVideoStatus: 'ready',
      });
      giftPass.commitReservation(reservationId, reservation.estCostUsd, 'ai-voice tv video ready');
      store.recordGiftUsage(slug, 'videos', 1, { skipLedgerSpend: true });
      broadcastToVillage(slug, { type: 'character:updated', character: updated, videoReady: true, premiereVideo: true });
      return res.json({
        character: store.sanitizeCharacterForRole(updated, { role: req.villageRole, creatorToken: req.creatorToken }),
        voice,
        giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)),
      });
    }

    let backdropPath = path.join(__dirname, 'public', 'assets', 'scenes', 'village.jpg');
    const districts = catalog.getDistrictsForVillage(village);
    const charDistrict = districts.find((d) => d.id === char.districtId);
    if (charDistrict && !charDistrict.builtin && charDistrict.image.startsWith(`/media/${slug}/`)) {
      const customBg = path.join(uploads, path.basename(charDistrict.image));
      if (fs.existsSync(customBg)) backdropPath = customBg;
    }

    const { mp4Buf } = await engine.forgeSocialReel({
      heroBuffer: fs.readFileSync(heroPath),
      subjectType: char.subjectType || 'person',
      styleId: char.styleId || 'mix',
      outfitId: char.outfitId,
      vibeId: 'talking-story',
      backdropPath,
      audioBuffer: wavBuf,
      audioMime: 'audio/wav',
      maxVoiceSeconds: null,
    });

    if (!store.isCharacterAlive(slug, char.id)) {
      giftPass.commitReservation(reservationId, reservation.estCostUsd, 'character deleted during ai-voice reel');
      return res.status(410).json({ error: 'Character was deleted during video creation.' });
    }

    const reelId = uuidv4().slice(0, 8);
    const vName = `reel-${char.id}-ai-${voice.id}-${stamp}.mp4`;
    fs.writeFileSync(path.join(uploads, vName), mp4Buf);
    const reel = {
      id: reelId,
      vibeId: 'talking-story',
      vibeName: `${voice.name} AI Voice`,
      emoji: voice.emoji,
      aspectRatio: '9:16',
      url: `${mediaPrefix}/${vName}`,
      createdAt: Date.now(),
    };

    const existingReels = Array.isArray(char.socialReels) ? char.socialReels : [];
    const socialReels = [reel, ...existingReels].slice(0, 12);

    const updated = store.updateCharacter(slug, char.id, {
      voiceAudioUrl,
      socialReels,
      socialReelStatus: 'ready',
    });
    giftPass.commitReservation(reservationId, reservation.estCostUsd, 'ai-voice reel ready');
    store.recordGiftUsage(slug, 'videos', 1, { skipLedgerSpend: true });
    broadcastToVillage(slug, { type: 'character:updated', character: updated, reelReady: true });
    res.status(201).json({
      character: store.sanitizeCharacterForRole(updated, { role: req.villageRole, creatorToken: req.creatorToken }),
      reel,
      voice,
      giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)),
    });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error('AI voice talk error:', err.message);
    const patch = format === 'tv' ? { talkingVideoStatus: 'error', livingVideoStatus: 'idle' } : { socialReelStatus: 'error' };
    const failed = store.updateCharacter(slug, req.params.id, patch);
    if (failed) broadcastToVillage(slug, { type: 'character:updated', character: failed });
    res.status(500).json({ error: err.message || 'Could not generate AI talking video' });
  }
});

// 5-SECOND LIVING HOLIDAY MOVIE (Generated Holiday Sound!)
app.post('/api/characters/:id/living-video', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  let reservationId = null;

  try {
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    if (!char.heroUrl) return res.status(400).json({ error: 'Character figurine not forged yet' });

    const hiPath = char.hiResHeroUrl ? path.join(uploads, path.basename(char.hiResHeroUrl)) : null;
    const heroPath = hiPath && fs.existsSync(hiPath) ? hiPath : path.join(uploads, path.basename(char.heroUrl));
    if (!fs.existsSync(heroPath)) return res.status(404).json({ error: 'Character image file missing' });

    const dedupeKey = getRequestIdempotencyKey(req, `living:${char.id}`);
    const reservation = beginPaidReservation(res, { village, action: 'videos', dedupeKey });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    store.updateCharacter(slug, char.id, { livingVideoStatus: 'generating' });
    broadcastToVillage(slug, { type: 'character:updated', character: store.getCharacter(slug, char.id) });

    const districts = catalog.getDistrictsForVillage(village);
    const district = districts.find((d) => d.id === char.districtId) || districts[1];
    const { mp4Buf } = await engine.forgeLivingVideo({
      heroBuffer: fs.readFileSync(heroPath),
      subjectType: char.subjectType || 'person',
      styleId: char.styleId || 'mix',
      districtName: district.name,
      outfitId: char.outfitId,
    });

    if (!store.isCharacterAlive(slug, char.id)) {
      giftPass.commitReservation(reservationId, reservation.estCostUsd, 'character deleted during living video');
      return res.status(410).json({ error: 'Character was deleted while generating the movie.' });
    }

    const vName = `living-${char.id}-${Date.now().toString(36)}.mp4`;
    fs.writeFileSync(path.join(uploads, vName), mp4Buf);
    const livingVideoUrl = `${mediaPrefix}/${vName}`;

    const updated = store.updateCharacter(slug, char.id, { livingVideoUrl, livingVideoStatus: 'ready' });
    giftPass.commitReservation(reservationId, reservation.estCostUsd, 'living video ready');
    store.recordGiftUsage(slug, 'videos', 1, { skipLedgerSpend: true });
    broadcastToVillage(slug, { type: 'character:updated', character: updated, videoReady: true, premiereVideo: true });
    res.json({
      character: store.sanitizeCharacterForRole(updated, { role: req.villageRole, creatorToken: req.creatorToken }),
      giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)),
    });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error('Living video error:', err.message);
    const failed = store.updateCharacter(slug, req.params.id, { livingVideoStatus: 'error' });
    if (failed) broadcastToVillage(slug, { type: 'character:updated', character: failed });
    res.status(500).json({ error: err.message || 'Could not generate living video' });
  }
});

// 360° 3D FIGURINE (.glb)
app.post('/api/characters/:id/model-3d', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  let reservationId = null;

  try {
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    if (!char.heroUrl) return res.status(400).json({ error: 'Character figurine not forged yet' });

    const hiPath = char.hiResHeroUrl ? path.join(uploads, path.basename(char.hiResHeroUrl)) : null;
    const heroPath = hiPath && fs.existsSync(hiPath) ? hiPath : path.join(uploads, path.basename(char.heroUrl));
    if (!fs.existsSync(heroPath)) return res.status(404).json({ error: 'Character image file missing' });

    const dedupeKey = getRequestIdempotencyKey(req, `model3d:${char.id}`);
    const reservation = beginPaidReservation(res, { village, action: 'models3d', dedupeKey });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    store.updateCharacter(slug, char.id, { model3dStatus: 'generating' });
    broadcastToVillage(slug, { type: 'character:updated', character: store.getCharacter(slug, char.id) });

    const { glbBuf } = await engine.forge3dModel({ heroBuffer: fs.readFileSync(heroPath) });
    if (!store.isCharacterAlive(slug, char.id)) {
      giftPass.commitReservation(reservationId, reservation.estCostUsd, 'character deleted during 3d model');
      return res.status(410).json({ error: 'Character was deleted while sculpting the 3D figurine.' });
    }

    const gName = `toy3d-${char.id}-${Date.now().toString(36)}.glb`;
    fs.writeFileSync(path.join(uploads, gName), glbBuf);
    const model3dUrl = `${mediaPrefix}/${gName}`;

    const updated = store.updateCharacter(slug, char.id, { model3dUrl, model3dStatus: 'ready' });
    giftPass.commitReservation(reservationId, reservation.estCostUsd, '3d figurine ready');
    store.recordGiftUsage(slug, 'models3d', 1, { skipLedgerSpend: true });
    broadcastToVillage(slug, { type: 'character:updated', character: updated, model3dReady: true });
    res.json({
      character: store.sanitizeCharacterForRole(updated, { role: req.villageRole, creatorToken: req.creatorToken }),
      giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)),
    });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error('3D model error:', err.message);
    const failed = store.updateCharacter(slug, req.params.id, { model3dStatus: 'error' });
    if (failed) broadcastToVillage(slug, { type: 'character:updated', character: failed });
    res.status(500).json({ error: err.message || 'Could not sculpt 3D figurine' });
  }
});

// INFINITE EXPANDING WORLD: Generate a brand-new matching 1960s holiday panoramic district!
app.post('/api/districts/expand', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  let reservationId = null;

  try {
    const title = String(req.body?.title || '').trim().slice(0, 42);
    const userPrompt = String(req.body?.prompt || title).trim().slice(0, 800);
    const emoji = String(req.body?.emoji || '✨').trim().slice(0, 4) || '✨';
    const isInterior = typeof req.body?.isInterior === 'boolean' ? req.body.isInterior : null;
    const styleMode = 'classic';
    if (!title) return res.status(400).json({ error: 'Give your new holiday district a name!' });

    const dedupeKey = getRequestIdempotencyKey(req, `district:${title.toLowerCase()}`);
    const reservation = beginPaidReservation(res, { village, action: 'districts', dedupeKey });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    const { jpgBuf } = await engine.forgeCustomDistrict({ title, userPrompt, isInterior, styleMode });
    if (store.isVillageDeleted(slug)) {
      giftPass.commitReservation(reservationId, reservation.estCostUsd, 'village deleted during district');
      return res.status(410).json({ error: 'Village was deleted while creating district.' });
    }

    const id = `custom-${uuidv4().slice(0, 6)}`;
    const fname = `district-${id}.jpg`;
    fs.writeFileSync(path.join(uploads, fname), jpgBuf);

    const newIndex = catalog.getDistrictsForVillage(store.getVillage(slug)).length;
    const district = {
      id,
      index: newIndex,
      name: title,
      shortName: title,
      emoji,
      image: `${mediaPrefix}/${fname}`,
      prompt: userPrompt,
      builtin: false,
      zones: catalog.buildDefaultZonesForDistrict(id, title, emoji, newIndex),
      createdAt: Date.now(),
    };

    store.addCustomDistrict(slug, district);
    giftPass.commitReservation(reservationId, reservation.estCostUsd, 'custom district ready');
    store.recordGiftUsage(slug, 'districts', 1, { skipLedgerSpend: true });
    const updatedState = store.getVillage(slug);
    const districts = catalog.getDistrictsForVillage(updatedState);
    const zones = catalog.getAllZonesForVillage(updatedState);

    broadcastToVillage(slug, { type: 'district:added', district, state: updatedState, districts, zones });
    res.status(201).json({ district, districts, zones, giftPass: giftPass.getGiftPassSummary(updatedState) });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error('Expand world error:', err.message);
    res.status(500).json({ error: err.message || 'Could not generate new district' });
  }
});

// AI FAMILY & GROUP SCENE / CHRISTMAS MOVIE POSTER
app.post('/api/village/poster', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  let reservationId = null;

  try {
    const withSprites = village.characters.filter((c) => c.heroUrl);
    if (!withSprites.length) {
      return res.status(400).json({ error: 'Add at least 1 sculpted character first before creating a Family Scene!' });
    }

    const requestedIds = Array.isArray(req.body?.characterIds)
      ? req.body.characterIds.map((id) => String(id))
      : [];
    let chosenChars = withSprites;
    if (requestedIds.length) {
      const byId = new Map(withSprites.map((c) => [c.id, c]));
      chosenChars = requestedIds.map((id) => byId.get(id)).filter(Boolean);
      if (!chosenChars.length) {
        return res.status(400).json({ error: 'Pick at least 1 character from the village!' });
      }
    }

    const characterEntries = [];
    for (const c of chosenChars.slice(0, 26)) {
      const p = path.join(uploads, path.basename(c.heroUrl));
      if (fs.existsSync(p)) characterEntries.push({ char: c, buffer: fs.readFileSync(p) });
    }
    if (!characterEntries.length) {
      return res.status(400).json({ error: 'No character sprite files found on disk' });
    }

    const dedupeKey = getRequestIdempotencyKey(req, '');
    const reservation = beginPaidReservation(res, {
      village,
      action: 'posters',
      dedupeKey: dedupeKey ? `poster:${dedupeKey}` : '',
    });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    const rawDist = req.body?.districtIndex;
    const districts = catalog.getDistrictsForVillage(village);
    let chosenDistrict = districts[Number(rawDist)] || districts[0];
    let backdropPath = path.join(__dirname, 'public', 'assets', 'scenes', 'village.jpg');
    let districtName = chosenDistrict?.name || 'Gingerbread Lane';

    if (typeof rawDist === 'string' && rawDist.startsWith('interior:')) {
      const targetRoomId = rawDist.slice('interior:'.length);
      let foundRoom = null;
      for (const d of districts) {
        const hit = (d.interiors || []).find((r) => r.id === targetRoomId);
        if (hit) { foundRoom = hit; break; }
      }
      if (foundRoom?.image?.startsWith(`/media/${slug}/`)) {
        backdropPath = path.join(uploads, path.basename(foundRoom.image));
        districtName = foundRoom.name || 'Cozy Interior';
      } else if (foundRoom?.image?.startsWith('/assets/')) {
        backdropPath = path.join(__dirname, 'public', foundRoom.image);
        districtName = foundRoom.name || 'Cozy Interior';
      }
    } else if (rawDist === 'interior') {
      backdropPath = path.join(__dirname, 'public', 'assets', 'scenes', 'interior.jpg');
      districtName = 'Cozy Gingerbread Hearth';
    } else if (chosenDistrict?.image?.startsWith('/assets/')) {
      backdropPath = path.join(__dirname, 'public', chosenDistrict.image);
    } else if (chosenDistrict?.image?.startsWith(`/media/${slug}/`)) {
      backdropPath = path.join(uploads, path.basename(chosenDistrict.image));
    }

    const scenePrompt = String(req.body?.scenePrompt || '').trim().slice(0, 800);
    const customTitle = String(req.body?.title || '').trim().slice(0, 70);
    const hideText = Boolean(req.body?.hideText);
    const styleMode = ['match', 'pixar', 'vintage'].includes(req.body?.styleMode)
      ? req.body.styleMode
      : 'match';

    const { jpgBuf } = await engine.forgeGroupPoster({
      partyTitle: village.partyTitle,
      partySubtitle: village.partySubtitle,
      characterEntries,
      backdropPath,
      districtName,
      scenePrompt,
      customTitle,
      hideText,
      styleMode,
    });

    if (store.isVillageDeleted(slug)) {
      giftPass.commitReservation(reservationId, reservation.estCostUsd, 'village deleted during group poster');
      return res.status(410).json({ error: 'Village was deleted while creating group portrait.' });
    }

    const id = uuidv4().slice(0, 8);
    const fname = `group-poster-${id}.jpg`;
    fs.writeFileSync(path.join(uploads, fname), jpgBuf);

    const poster = {
      id,
      url: `${mediaPrefix}/${fname}`,
      title: customTitle || (hideText ? `${characterEntries.map((e) => e.char.name).slice(0, 3).join(', ')} Holiday Scene` : village.partyTitle),
      scenePrompt,
      styleMode,
      castIds: characterEntries.map((e) => e.char.id),
      castNames: characterEntries.map((e) => e.char.name),
      districtName,
      videoUrl: null,
      videoStatus: 'none',
      createdAt: Date.now(),
    };

    store.addPoster(slug, poster);
    giftPass.commitReservation(reservationId, reservation.estCostUsd, 'group poster ready');
    store.recordGiftUsage(slug, 'posters', 1, { skipLedgerSpend: true });
    const updatedState = store.getVillage(slug);
    broadcastToVillage(slug, { type: 'poster:created', poster, state: updatedState });
    res.status(201).json({ poster, giftPass: giftPass.getGiftPassSummary(updatedState) });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    console.error('Group poster error:', err.message);
    res.status(500).json({ error: err.message || 'Could not paint Family Scene' });
  }
});

// ANIMATE ANY FAMILY GROUP SCENE INTO A 1080P FULL HD MOVIE WITH SOUND (MiniMax H3 Max!)
app.post('/api/village/poster/:posterId/video', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  let reservationId = null;

  try {
    const poster = (village.posters || []).find((p) => p.id === req.params.posterId);
    if (!poster) return res.status(404).json({ error: 'Family scene not found' });
    if (poster.videoUrl && !req.body?.force) {
      return res.json({ poster, cached: true });
    }

    const imgPath = path.join(uploads, path.basename(poster.url));
    if (!fs.existsSync(imgPath)) {
      return res.status(404).json({ error: 'Poster image file not found on disk' });
    }

    const dedupeKey = getRequestIdempotencyKey(req, `groupmovie:${poster.id}`);
    const reservation = beginPaidReservation(res, { village, action: 'groupMovies', dedupeKey });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    store.updatePoster(slug, poster.id, { videoStatus: 'generating' });
    const posterBuffer = fs.readFileSync(imgPath);
    const { mp4Buf } = await engine.forgeGroupVideo({
      posterBuffer,
      castNames: poster.castNames || [],
      scenePrompt: String(req.body?.motionPrompt || poster.scenePrompt || '').trim().slice(0, 800),
      districtName: poster.districtName || 'Gingerbread Lane',
    });

    if (store.isVillageDeleted(slug)) {
      giftPass.commitReservation(reservationId, reservation.estCostUsd, 'village deleted during group movie');
      return res.status(410).json({ error: 'Village was deleted while animating group movie.' });
    }

    const vname = `group-movie-${poster.id}.mp4`;
    fs.writeFileSync(path.join(uploads, vname), mp4Buf);
    const updatedPoster = store.updatePoster(slug, poster.id, {
      videoUrl: `${mediaPrefix}/${vname}`,
      videoStatus: 'ready',
    });
    giftPass.commitReservation(reservationId, reservation.estCostUsd, 'group movie ready');
    store.recordGiftUsage(slug, 'groupMovies', 1, { skipLedgerSpend: true });
    const updatedState = store.getVillage(slug);
    broadcastToVillage(slug, { type: 'poster:updated', poster: updatedPoster, state: updatedState, premiereVideo: true });
    res.json({ poster: updatedPoster, giftPass: giftPass.getGiftPassSummary(updatedState) });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    store.updatePoster(slug, req.params.posterId, { videoStatus: 'error' });
    console.error('Group movie error:', err.message);
    res.status(500).json({ error: err.message || 'Could not animate Family Movie' });
  }
});

// =========================================================================
// PARTY PICTURE BOOK: Upload & Share Real Party Photos + Downloaded Videos!
// =========================================================================
const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 80 * 1024 * 1024, files: 12 },
});

app.post('/api/village/memories', memoryUpload.array('files', 12), async (req, res) => {
  const slug = resolveSlug(req);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;

  try {
    const files = req.files || [];
    if (!files.length) {
      return res.status(400).json({ error: 'Choose at least one photo or video to add to the Party Book!' });
    }

    const creatorToken = req.creatorToken || store.generateCapabilityToken();
    const caption = String(req.body?.caption || '').trim().slice(0, 140);
    const author = String(req.body?.author || 'Party Guest').trim().slice(0, 40) || 'Party Guest';
    const created = [];

    for (const file of files) {
      const mime = String(file.mimetype || '').toLowerCase();
      const origExt = path.extname(file.originalname || '').toLowerCase();
      const isVideo =
        mime.startsWith('video/') || ['.mp4', '.mov', '.webm', '.m4v'].includes(origExt);
      const isImage =
        mime.startsWith('image/') || ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic'].includes(origExt);
      if (!isVideo && !isImage) continue;

      const id = uuidv4().slice(0, 10);
      let fname;
      let kind;

      if (isVideo) {
        const ext = ['.mp4', '.mov', '.webm', '.m4v'].includes(origExt) ? origExt : '.mp4';
        fname = `memory-${id}${ext}`;
        fs.writeFileSync(path.join(uploads, fname), file.buffer);
        kind = 'video';
      } else {
        try {
          const cleanJpg = await sharp(file.buffer)
            .rotate()
            .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality: 92, mozjpeg: true })
            .toBuffer();
          fname = `memory-${id}.jpg`;
          fs.writeFileSync(path.join(uploads, fname), cleanJpg);
        } catch (_) {
          const ext = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(origExt) ? origExt : '.jpg';
          fname = `memory-${id}${ext}`;
          fs.writeFileSync(path.join(uploads, fname), file.buffer);
        }
        kind = 'image';
      }

      const mem = {
        id,
        creatorToken,
        kind,
        url: `${mediaPrefix}/${fname}`,
        caption: caption || (files.length === 1 ? path.basename(file.originalname || '', origExt).replace(/[_-]+/g, ' ').slice(0, 90) : ''),
        author,
        createdAt: Date.now(),
      };
      store.addMemory(slug, mem);
      created.push({ ...mem, creatorToken: undefined, canDelete: true });
    }

    if (!created.length) {
      return res.status(400).json({ error: 'Please upload standard photos (JPG/PNG/WebP) or videos (MP4/MOV/WebM).' });
    }

    const updatedState = store.getVillage(slug);
    broadcastToVillage(slug, { type: 'memory:added', memories: created, state: updatedState });
    res.status(201).json({ memories: created, creatorToken });
  } catch (err) {
    console.error('Memory upload error:', err.message);
    res.status(500).json({ error: err.message || 'Could not upload party memory' });
  }
});

app.delete('/api/village/memories/:id', (req, res) => {
  const slug = resolveSlug(req);
  const existing = store.getMemory(slug, req.params.id);
  if (!existing) return res.status(404).json({ error: 'Memory not found' });

  const isOwner = Boolean(req.creatorToken && existing.creatorToken && store.timingSafeTokenEqual(req.creatorToken, existing.creatorToken));
  if (!hasMinRole(req.villageRole, 'host') && !isOwner) {
    return res.status(403).json({ error: 'You can only remove memories you uploaded. Ask your host to remove another guest’s upload.' });
  }

  const removed = store.removeMemory(slug, req.params.id);
  if (!removed) return res.status(404).json({ error: 'Memory not found' });
  try {
    if (removed.url) {
      const { uploads } = store.getVillageDir(slug);
      const fname = path.basename(String(removed.url));
      const fullPath = path.join(uploads, fname);
      if (fname.startsWith('memory-') && fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    }
  } catch (_) {}
  const updatedState = store.getVillage(slug);
  broadcastToVillage(slug, { type: 'memory:removed', id: req.params.id, state: updatedState });
  res.json({ ok: true });
});

// =========================================================================
// EXTENDED-FAMILY HOLIDAY GUESTBOOK (Zero AI Cost • Creator-Protected)
// =========================================================================
app.get('/api/village/guestbook', (req, res) => {
  const slug = resolveSlug(req);
  const safeVillage = store.sanitizeVillageForRole(store.getVillage(slug), {
    role: req.villageRole,
    creatorToken: req.creatorToken,
  });
  res.json({ guestbook: safeVillage.guestbook || [] });
});

app.post('/api/village/guestbook', (req, res) => {
  if (!requireRole(req, res, 'guest')) return;
  const slug = resolveSlug(req);
  const message = String(req.body?.message || '').trim().slice(0, 280);
  if (!message) {
    return res.status(400).json({ error: 'Write a quick holiday wish before posting!' });
  }
  const author = String(req.body?.author || 'Family & Friends').trim().slice(0, 40) || 'Family & Friends';
  const location = String(req.body?.location || '').trim().slice(0, 48);
  const allowedEmojis = new Set(['🎄', '☘️', '🥂', '❄️', '🐾', '❤️', '✨', '🎶']);
  const rawEmoji = String(req.body?.emoji || '🎄').trim();
  const emoji = allowedEmojis.has(rawEmoji) ? rawEmoji : '🎄';
  const creatorToken = req.creatorToken || store.generateCapabilityToken();

  const entry = {
    id: `gb-${uuidv4().slice(0, 8)}`,
    creatorToken,
    author,
    location,
    message,
    emoji,
    createdAt: Date.now(),
  };
  store.addGuestbookEntry(slug, entry);
  const publicEntry = { ...entry, canDelete: true };
  delete publicEntry.creatorToken;

  broadcastToVillage(slug, {
    type: 'guestbook:added',
    entry: { ...publicEntry, canDelete: false },
  });
  res.status(201).json({ entry: publicEntry, creatorToken });
});

app.delete('/api/village/guestbook/:id', (req, res) => {
  const slug = resolveSlug(req);
  const existing = store.getGuestbookEntry(slug, req.params.id);
  if (!existing) return res.status(404).json({ error: 'Guestbook note not found' });

  const isOwner = Boolean(
    req.creatorToken && existing.creatorToken && store.timingSafeTokenEqual(req.creatorToken, existing.creatorToken)
  );
  if (!hasMinRole(req.villageRole, 'host') && !isOwner) {
    return res.status(403).json({ error: 'You can only remove holiday notes you posted.' });
  }

  store.removeGuestbookEntry(slug, req.params.id);
  broadcastToVillage(slug, { type: 'guestbook:removed', id: req.params.id });
  res.json({ ok: true });
});

// =========================================================================
// 🕯️ WITH US IN SPIRIT — FAMILY HEIRLOOMS & MEMORIAL FRAMES (Authentic Real Photos)
// =========================================================================
app.get('/api/village/heirlooms', (req, res) => {
  const slug = resolveSlug(req);
  const safeVillage = store.sanitizeVillageForRole(store.getVillage(slug), {
    role: req.villageRole,
    creatorToken: req.creatorToken,
  });
  res.json({ heirlooms: safeVillage.heirlooms || [] });
});

app.post('/api/village/heirlooms', upload.single('photo'), async (req, res) => {
  if (!requireRole(req, res, 'guest')) return;
  const slug = resolveSlug(req);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  try {
    const title = String(req.body?.title || '').trim().slice(0, 80);
    if (!title) return res.status(400).json({ error: 'Add a name or title for this family memory!' });
    const subtitle = String(req.body?.subtitle || '').trim().slice(0, 90);
    const story = String(req.body?.story || '').trim().slice(0, 480);
    const roomId = String(req.body?.roomId || 'interior').trim().slice(0, 48);
    const author = String(req.body?.author || 'Family Member').trim().slice(0, 48) || 'Family Member';
    const creatorToken = req.creatorToken || store.generateCapabilityToken();
    const id = `hl-${uuidv4().slice(0, 8)}`;

    let imageUrl = '';
    if (req.file && req.file.buffer && req.file.buffer.length) {
      const cleanJpg = await sharp(req.file.buffer)
        .rotate()
        .resize({ width: 1600, withoutEnlargement: true })
        .jpeg({ quality: 92, mozjpeg: true })
        .toBuffer();
      const fname = `heirloom-${id}-${Date.now().toString(36)}.jpg`;
      fs.writeFileSync(path.join(uploads, fname), cleanJpg);
      imageUrl = `${mediaPrefix}/${fname}`;
    }

    const inMemoryHalo = req.body?.inMemoryHalo === true || String(req.body?.inMemoryHalo || '').toLowerCase() === 'true';

    const entry = {
      id,
      creatorToken,
      title,
      subtitle,
      story,
      imageUrl,
      roomId,
      kind: 'memorial',
      candles: 1,
      author,
      replaceable: true,
      inMemoryHalo,
      createdAt: Date.now(),
    };
    store.addHeirloom(slug, entry);
    const publicEntry = { ...entry, canDelete: true, canReplacePhoto: true };
    delete publicEntry.creatorToken;

    broadcastToVillage(slug, {
      type: 'heirloom:added',
      heirloom: { ...publicEntry, canDelete: false, canReplacePhoto: false },
    });
    res.status(201).json({ heirloom: publicEntry, creatorToken });
  } catch (err) {
    console.error('Heirloom upload error:', err.message);
    res.status(500).json({ error: err.message || 'Could not save family memory' });
  }
});

app.post('/api/village/heirlooms/:id/photo', upload.single('photo'), async (req, res) => {
  const slug = resolveSlug(req);
  const existing = store.getHeirloom(slug, req.params.id);
  if (!existing) return res.status(404).json({ error: 'Family heirloom not found' });

  const adminOk = isAdminRequest(req);
  const isOwner = Boolean(
    req.creatorToken && existing.creatorToken && store.timingSafeTokenEqual(req.creatorToken, existing.creatorToken)
  );
  const canFillEmpty = hasMinRole(req.villageRole, 'guest') && Boolean(existing.replaceable && !existing.imageUrl);
  if (!adminOk && !hasMinRole(req.villageRole, 'host') && !isOwner && !canFillEmpty) {
    return res.status(403).json({ error: 'Only the host or original uploader can update this framed photo.' });
  }
  if (!req.file || !req.file.buffer || !req.file.buffer.length) {
    return res.status(400).json({ error: 'Please select a photo to frame.' });
  }

  try {
    const { uploads } = store.getVillageDir(slug);
    const mediaPrefix = `/media/${slug}`;
    const cleanJpg = await sharp(req.file.buffer)
      .rotate()
      .resize({ width: 1600, withoutEnlargement: true })
      .jpeg({ quality: 92, mozjpeg: true })
      .toBuffer();
    const fname = `heirloom-${existing.id}-${Date.now().toString(36)}.jpg`;
    fs.writeFileSync(path.join(uploads, fname), cleanJpg);

    const creatorToken = existing.creatorToken || req.creatorToken || store.generateCapabilityToken();
    const patch = { imageUrl: `${mediaPrefix}/${fname}` };
    if (!existing.creatorToken && !adminOk) patch.creatorToken = creatorToken;
    if (req.body?.title) patch.title = String(req.body.title).trim().slice(0, 80);
    if (req.body?.subtitle !== undefined) patch.subtitle = String(req.body.subtitle).trim().slice(0, 90);
    if (req.body?.story !== undefined) patch.story = String(req.body.story).trim().slice(0, 480);

    const updated = store.updateHeirloom(slug, existing.id, patch);
    const publicEntry = { ...updated, canDelete: true, canReplacePhoto: true };
    delete publicEntry.creatorToken;
    broadcastToVillage(slug, { type: 'heirloom:updated', heirloom: { ...publicEntry, canDelete: false, canReplacePhoto: false } });
    res.json({ heirloom: publicEntry, creatorToken: !existing.creatorToken && !adminOk ? creatorToken : undefined });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not update heirloom photo' });
  }
});

app.post('/api/village/heirlooms/:id/candle', (req, res) => {
  if (!requireRole(req, res, 'guest')) return;
  const slug = resolveSlug(req);
  const updated = store.lightHeirloomCandle(slug, req.params.id);
  if (!updated) return res.status(404).json({ error: 'Family memory not found' });
  const publicEntry = { ...updated };
  delete publicEntry.creatorToken;
  broadcastToVillage(slug, { type: 'heirloom:updated', heirloom: publicEntry });
  res.json({ ok: true, heirloom: publicEntry });
});

app.delete('/api/village/heirlooms/:id', (req, res) => {
  const slug = resolveSlug(req);
  const existing = store.getHeirloom(slug, req.params.id);
  if (!existing) return res.status(404).json({ error: 'Family memory not found' });
  const isOwner = Boolean(
    req.creatorToken && existing.creatorToken && store.timingSafeTokenEqual(req.creatorToken, existing.creatorToken)
  );
  if (!hasMinRole(req.villageRole, 'host') && !isOwner) {
    return res.status(403).json({ error: 'You can only remove memories you added.' });
  }
  const removed = store.removeHeirloom(slug, req.params.id);
  if (removed?.imageUrl && removed.imageUrl.startsWith(`/media/${slug}/`)) {
    const fp = path.join(store.getVillageDir(slug).uploads, path.basename(removed.imageUrl));
    try { if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch (_) {}
  }
  broadcastToVillage(slug, { type: 'heirloom:removed', id: req.params.id });
  res.json({ ok: true });
});

// Update position, zone, name, scale, heightMeta, scaleAdjust, or memorial halo ($0 AI cost!)
app.patch('/api/characters/:id', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const existing = store.getCharacter(slug, req.params.id);
  if (!existing) return res.status(404).json({ error: 'Character not found' });

  const hasFlatHeight =
    req.body.heightMode !== undefined ||
    req.body.heightFeet !== undefined ||
    req.body.heightInches !== undefined ||
    req.body.heightCm !== undefined ||
    req.body.heightPreset !== undefined ||
    req.body.petSize !== undefined;
  const editsIdentity =
    req.body.name !== undefined ||
    req.body.tagline !== undefined ||
    req.body.scale !== undefined ||
    req.body.heightMeta !== undefined ||
    hasFlatHeight ||
    req.body.scaleAdjust !== undefined ||
    req.body.inMemoryHalo !== undefined;
  if (editsIdentity && !requireCharacterOwnerForEdit(req, res, village, existing)) return;

  const totalDistricts = catalog.getDistrictsForVillage(village).length;
  const maxWorldX = totalDistricts * 100 - 4;

  const patch = {};
  if (req.body.name !== undefined) patch.name = String(req.body.name).trim().slice(0, 28) || existing.name;
  if (req.body.tagline !== undefined) patch.tagline = String(req.body.tagline).trim().slice(0, 48);
  if (req.body.zone !== undefined && req.body.zone !== existing.zone) {
    const z = catalog.getZone(req.body.zone, village);
    patch.zone = z.id;
    const pos = catalog.pickPositionInZone(
      z.id,
      village,
      village.characters.filter((c) => c.id !== existing.id)
    );
    patch.x = pos.x;
    patch.y = pos.y;
    patch.districtId = pos.districtId;
  }
  if (req.body.x !== undefined) patch.x = Math.max(4, Math.min(maxWorldX, Number(req.body.x)));
  if (req.body.y !== undefined) patch.y = Math.max(58, Math.min(94, Number(req.body.y)));
  if (req.body.districtId !== undefined) patch.districtId = req.body.districtId;
  if (req.body.scale !== undefined) patch.scale = Math.max(0.6, Math.min(1.5, Number(req.body.scale)));
  if (req.body.scaleAdjust !== undefined && Number.isFinite(Number(req.body.scaleAdjust))) {
    patch.scaleAdjust = Math.max(0.72, Math.min(1.35, Number(req.body.scaleAdjust)));
  }
  if (req.body.heightMeta !== undefined || hasFlatHeight) {
    const rawHm =
      req.body.heightMeta !== undefined
        ? req.body.heightMeta
        : {
            mode:
              req.body.heightMode ||
              (req.body.petSize
                ? 'pet'
                : req.body.heightCm !== undefined
                  ? 'cm'
                  : req.body.heightFeet !== undefined
                    ? 'imperial'
                    : req.body.heightPreset
                      ? 'preset'
                      : 'skip'),
            feet: req.body.heightFeet,
            inches: req.body.heightInches,
            cm: req.body.heightCm,
            preset: req.body.heightPreset,
            petSize: req.body.petSize,
          };
    patch.heightMeta = scaleMetrics.normalizeHeightMeta(rawHm, {
      subjectType: existing.subjectType,
      name: patch.name || existing.name,
    });
  }
  if (req.body.inMemoryHalo !== undefined) {
    patch.inMemoryHalo = Boolean(req.body.inMemoryHalo);
  }

  const updated = store.updateCharacter(slug, req.params.id, patch);
  const { uploads } = store.getVillageDir(slug);
  await scaleMetrics.ensureCharacterSpriteMetrics(updated, { slug, uploadsDir: uploads });
  broadcastToVillage(slug, { type: 'character:updated', character: updated });
  res.json({
    character: store.sanitizeCharacterForRole(updated, {
      role: req.villageRole,
      creatorToken: req.creatorToken,
      claimRequests: village.claimRequests,
    }),
  });
});

// FAMILY CHARACTER CLAIMING ("That's me!" — $0 AI cost, persistent across time zones & deployments!)
app.post('/api/characters/:id/claim', (req, res) => {
  if (!requireRole(req, res, 'guest')) return;
  const slug = resolveSlug(req);
  const deviceToken = req.creatorToken || store.generateCapabilityToken();
  const requesterLabel = String(req.body?.requesterLabel || '').trim().slice(0, 48);
  const relation = String(req.body?.relation || 'self').trim().toLowerCase();

  const result = store.submitCharacterClaim(slug, {
    charId: req.params.id,
    deviceToken,
    requesterLabel,
    relation,
  });
  if (!result.ok) return res.status(result.status || 400).json({ error: result.error });

  setDeviceTokenCookie(req, res, slug, deviceToken);
  if (!result.alreadyOwned) {
    broadcastToVillage(slug, {
      type: 'claims:updated',
      pendingCount: store.listCharacterClaims(slug).pending.length,
    });
  }
  const village = store.getVillage(slug);
  const char = store.getCharacter(slug, req.params.id);
  res.status(result.alreadyOwned ? 200 : 201).json({
    ok: true,
    alreadyOwned: Boolean(result.alreadyOwned),
    duplicate: Boolean(result.duplicate),
    alreadyClaimedByOther: Boolean(result.alreadyClaimedByOther),
    request: result.request || null,
    creatorToken: deviceToken,
    character: char
      ? store.sanitizeCharacterForRole(char, {
          role: req.villageRole,
          creatorToken: deviceToken,
          claimRequests: village.claimRequests,
        })
      : null,
  });
});

// DEVICE RECOVERY / HOST-ASSISTED HANDOFF CODE ($0 AI cost)
app.post('/api/claims/recover', (req, res) => {
  if (!requireRole(req, res, 'guest')) return;
  const slug = resolveSlug(req);
  const deviceToken = req.creatorToken || store.generateCapabilityToken();
  const code = String(req.body?.code || '').trim();
  const result = store.redeemRecoveryCode(slug, { code, deviceToken });
  if (!result.ok) return res.status(result.status || 400).json({ error: result.error });

  setDeviceTokenCookie(req, res, slug, deviceToken);
  const village = store.getVillage(slug);
  for (const ch of result.characters || []) {
    broadcastToVillage(slug, { type: 'character:updated', character: ch });
  }
  res.json({
    ok: true,
    creatorToken: deviceToken,
    characters: (result.characters || []).map((c) =>
      store.sanitizeCharacterForRole(c, {
        role: req.villageRole,
        creatorToken: deviceToken,
        claimRequests: village.claimRequests,
      })
    ),
  });
});

// DELETE CHARACTER + REAL DISK CLEANUP (Host OR approved owner device ONLY — never silently deletes another guest's character!)
app.delete('/api/characters/:id', (req, res) => {
  const slug = resolveSlug(req);
  const existing = store.getCharacter(slug, req.params.id);
  if (!existing) return res.status(404).json({ error: 'Character not found' });

  const isOwner = store.isCharacterOwnedByToken(existing, req.creatorToken);
  if (!hasMinRole(req.villageRole, 'host') && !isOwner) {
    return res.status(403).json({
      error: 'You can only remove characters owned by this device. Ask your village host if another character needs to be removed.',
    });
  }

  clearPendingLookPreviewsForChar(slug, req.params.id);
  inFlightCharacterLookJobs.delete(`${slug}:${req.params.id}`);
  const result = store.removeCharacterWithFiles(slug, req.params.id);
  if (!result) return res.status(404).json({ error: 'Character not found' });
  feud.leaveTeam(slug, req.params.id);
  broadcastFeud(slug);
  broadcastToVillage(slug, {
    type: 'claims:updated',
    pendingCount: store.listCharacterClaims(slug).pending.length,
  });
  broadcastToVillage(slug, { type: 'character:removed', id: req.params.id, name: existing.name });
  res.json({
    ok: true,
    removedId: req.params.id,
    removedName: existing.name,
    deletedFilesCount: result.deletedFiles.length,
    sharedPostersPreserved: true,
  });
});

// Trigger live action (supports targetId for Targeted Snowball Showdown with strict validation & idempotency!)
app.post('/api/characters/:id/action', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  const slug = resolveSlug(req);
  const char = store.getCharacter(slug, req.params.id);
  if (!char) {
    return res.status(404).json({
      ok: false,
      code: 'SENDER_NOT_FOUND',
      error: 'Please pick or claim your character first before playing!',
    });
  }

  pruneActionCaches();
  markCharOnline(slug, char.id);

  const clientRequestId = String(
    req.body?.clientRequestId || req.get('x-idempotency-key') || ''
  )
    .trim()
    .slice(0, 80);
  if (clientRequestId) {
    const cacheKey = `${slug}:${clientRequestId}`;
    const existing = recentActionRequests.get(cacheKey);
    if (existing && Date.now() - existing.at <= ACTION_IDEMPOTENCY_TTL_MS) {
      return res.json({
        ok: true,
        deduplicated: true,
        event: existing.event,
        delivery: existing.delivery,
      });
    }
  }

  const action = String(req.body?.action || 'wave').trim().slice(0, 32);
  const text = req.body?.text ? String(req.body.text).trim().slice(0, 64) : undefined;
  const rawTargetId = req.body?.targetId !== undefined && req.body?.targetId !== null ? String(req.body.targetId).trim() : '';
  const explicitTarget = Boolean(rawTargetId && rawTargetId !== 'random');

  let resolvedTargetId = rawTargetId || undefined;
  let targetChar = null;
  let targetName = '';
  let delivery = null;
  let snowballStats = null;

  if (action === 'snowball') {
    const village = store.getVillage(slug);
    const deletedMap = village.deletedCharacters || {};
    const allChars = (village.characters || []).filter((c) => c && c.id && !deletedMap[c.id]);

    if (explicitTarget) {
      if (rawTargetId === 'frosty') {
        resolvedTargetId = 'frosty';
        targetName = 'Frosty';
      } else if (rawTargetId === char.id) {
        return res.status(400).json({
          ok: false,
          code: 'SELF_TARGET',
          error: 'Pick someone else (or Frosty!) to throw a snowball at!',
        });
      } else {
        targetChar = allChars.find((c) => c.id === rawTargetId) || null;
        if (!targetChar) {
          return res.status(404).json({
            ok: false,
            code: 'TARGET_NOT_FOUND',
            error: 'That family member could not be found in the village right now. Please refresh and pick a target.',
          });
        }
        resolvedTargetId = targetChar.id;
        targetName = targetChar.name;
      }
    } else {
      // Explicit "Anyone" mode — resolve once on the server so every phone & TV agrees on the exact target!
      const others = allChars.filter((c) => c.id !== char.id);
      if (others.length) {
        targetChar = others[Math.floor(Math.random() * others.length)];
        resolvedTargetId = targetChar.id;
        targetName = targetChar.name;
      } else {
        resolvedTargetId = 'frosty';
        targetName = 'Frosty';
      }
    }

    snowballStats = store.recordSnowball(slug, char.id, resolvedTargetId);
    const liveCounts = getLiveSnowballDeliveryCounts(slug, resolvedTargetId);
    const deliveryMode =
      resolvedTargetId === 'frosty'
        ? 'npc'
        : liveCounts.targetOnline
          ? 'live-recipient'
          : 'miniature-offline';
    delivery = {
      deliveryMode,
      targetId: resolvedTargetId,
      targetName,
      targetOnline: liveCounts.targetOnline,
      liveRecipientSockets: liveCounts.liveRecipientSockets,
      liveStageSockets: liveCounts.liveStageSockets,
      explicitTarget,
    };
  }

  const now = Date.now();
  const event = {
    type: 'character:action',
    eventId: `act-${now}-${Math.random().toString(36).slice(2, 7)}`,
    clientRequestId: clientRequestId || undefined,
    id: char.id,
    actorName: char.name,
    action,
    text,
    targetId: resolvedTargetId,
    targetName: targetName || undefined,
    explicitTarget: action === 'snowball' ? explicitTarget : undefined,
    delivery: delivery || undefined,
    snowballStats,
    at: now,
  };

  if (action === 'snowball') {
    recentVillageActivities.set(slug, { type: 'snowball', at: now });
  } else if (action === 'dance') {
    recentVillageActivities.set(slug, { type: 'dance', at: now });
  }

  if (action === 'snowball' && delivery && delivery.deliveryMode === 'miniature-offline') {
    queueSnowballForBriefReconnect(slug, resolvedTargetId, event);
  }

  if (clientRequestId) {
    recentActionRequests.set(`${slug}:${clientRequestId}`, { event, delivery, at: now });
  }

  broadcastToVillage(slug, event);
  res.json({ ok: true, deduplicated: false, event, delivery });
});

// Global stage events & settings (settings mutation requires Host role!)
app.post('/api/stage/event', (req, res) => {
  const slug = resolveSlug(req);
  const { event, payload = {} } = req.body || {};
  const ctrl = getSharedControl(slug);
  const now = Date.now();

  if (event === 'settings') {
    if (!requireRole(req, res, 'host')) return;
    const state = store.updateStageSettings(slug, payload);
    broadcastToVillage(slug, { type: 'stage:settings', state });
    return res.json({ ok: true, state: store.sanitizeVillageForRole(state, { role: req.villageRole }) });
  }

  if (event === 'shared-travel-lock') {
    if (!requireRole(req, res, 'host')) return;
    ctrl.hostOnlyTravel = Boolean(payload?.hostOnlyTravel);
    ctrl.updatedAt = now;
    broadcastToVillage(slug, {
      type: 'stage:event',
      eventId: `ev-${now}-${Math.random().toString(36).slice(2, 7)}`,
      event: 'shared-travel-lock',
      payload: { hostOnlyTravel: ctrl.hostOnlyTravel },
      at: now,
    });
    return res.json({ ok: true, sharedControl: { hostOnlyTravel: ctrl.hostOnlyTravel } });
  }

  if (event === 'follow-spot') {
    const village = store.getVillage(slug);
    const districts = catalog.getDistrictsForVillage(village);
    const rawIdx = Number(payload?.districtIndex);
    const districtIndex = Number.isFinite(rawIdx)
      ? Math.max(0, Math.min(Math.max(0, districts.length - 1), Math.floor(rawIdx)))
      : 0;
    const interiorId = payload?.interiorId ? String(payload.interiorId).trim().slice(0, 64) : null;
    const fallbackLabel = districts[districtIndex]?.name || 'Gingerbread Lane';
    const label = String(payload?.label || fallbackLabel).trim().slice(0, 72) || fallbackLabel;
    const byName = String(payload?.byName || '').trim().slice(0, 32);

    const existingSpot = villageFamilySpots.get(slug) || null;
    if (
      existingSpot &&
      existingSpot.districtIndex === districtIndex &&
      (existingSpot.interiorId || null) === (interiorId || null)
    ) {
      return res.json({ ok: true, familySpot: existingSpot, deduped: true });
    }

    const isHost = hasMinRole(req.villageRole, 'host');
    if (ctrl.hostOnlyTravel && !isHost) {
      return res.status(423).json({
        error: 'The host is currently leading the shared family tour — tap Explore Solo to look around on your own!',
        hostOnlyTravel: true,
        familySpot: existingSpot,
      });
    }
    const GUEST_NAV_COOLDOWN_MS = 3500;
    if (!isHost && now - ctrl.lastGuestMoveAt < GUEST_NAV_COOLDOWN_MS) {
      return res.status(429).json({
        error: 'Just a second — everyone is still arriving at the current spot!',
        retryAfterMs: GUEST_NAV_COOLDOWN_MS - (now - ctrl.lastGuestMoveAt),
        familySpot: existingSpot,
      });
    }
    if (!isHost) ctrl.lastGuestMoveAt = now;

    const villageForSpot = store.getVillage(slug);
    const spotDistricts = catalog.getDistrictsForVillage(villageForSpot);
    const spotDistrict = spotDistricts[districtIndex] || spotDistricts[0];
    const spot = {
      districtIndex,
      districtId: spotDistrict?.id || 'gingerbread',
      interiorId,
      label,
      byName,
      byHost: isHost,
      at: now,
    };
    villageFamilySpots.set(slug, spot);
    for (const client of wss.clients) {
      if (client.readyState === 1 && client.villageSlug === slug && client.followingShared !== false) {
        client.locDistrictId = spot.districtId;
        client.locInteriorId = interiorId || '';
        client.lastLocAt = now;
      }
    }
    broadcastToVillage(slug, {
      type: 'stage:event',
      eventId: `ev-${now}-${Math.random().toString(36).slice(2, 7)}`,
      event: 'follow-spot',
      payload: spot,
      at: spot.at,
    });
    broadcastToVillage(slug, { type: 'presence:update', presence: getVillagePresence(slug) });
    return res.json({ ok: true, familySpot: spot });
  }

  // Dedupe rapid double-taps on major shared events (gift-drop, dance-party, opry-jam)
  if (event === 'gift-drop' || event === 'opry-jam' || event === 'dance-party') {
    const dedupeKey = `${slug}:${event}`;
    const lastFired = villageEventDedupe.get(dedupeKey) || 0;
    if (now - lastFired < 2500) {
      return res.json({ ok: true, deduped: true });
    }
    villageEventDedupe.set(dedupeKey, now);
  }

  let outgoingPayload = payload && typeof payload === 'object' ? { ...payload } : {};
  if (event === 'gift-drop') {
    outgoingPayload.seed = Number.isFinite(Number(outgoingPayload.seed))
      ? Number(outgoingPayload.seed)
      : Math.floor(Math.random() * 100000);
    outgoingPayload.lineSeed = Number.isFinite(Number(outgoingPayload.lineSeed))
      ? Number(outgoingPayload.lineSeed)
      : Math.floor(Math.random() * 100000);
  } else if (event === 'opry-jam' || event === 'dance-party') {
    const rawStyle = String(outgoingPayload.danceStyle || '').trim().toLowerCase();
    const danceStyle =
      rawStyle === 'irish-ceili' || rawStyle === 'irish' || rawStyle === 'ceili'
        ? 'irish-ceili'
        : rawStyle === 'honky-tonk' || rawStyle === 'nashville' || rawStyle === 'stomp'
          ? 'honky-tonk'
          : event === 'opry-jam'
            ? 'honky-tonk'
            : 'auto';
    outgoingPayload.danceStyle = danceStyle;
    const stayInPlace = Boolean(outgoingPayload.stayInPlace) || danceStyle === 'irish-ceili';
    const village = store.getVillage(slug);
    const districts = catalog.getDistrictsForVillage(village);
    if (stayInPlace) {
      outgoingPayload.stayInPlace = true;
      const curSpot = resolveSpotWithDistrictId(villageFamilySpots.get(slug) || null, districts);
      recentVillageActivities.set(slug, {
        type: 'dance',
        districtId: curSpot?.districtId || districts[0]?.id || 'gingerbread',
        at: now,
      });
    } else {
      const opryIdx = districts.findIndex((d) => d.id === 'nashville');
      const targetIdx = opryIdx >= 0 ? opryIdx : Math.min(1, Math.max(0, districts.length - 1));
      const opryDist = districts[targetIdx];
      const opryLabel = opryDist?.name || 'North Pole Opry';
      const spot = {
        districtIndex: targetIdx,
        districtId: opryDist?.id || 'nashville',
        interiorId: null,
        label: opryLabel,
        byName: String(outgoingPayload.byName || '').trim().slice(0, 32),
        at: now,
      };
      villageFamilySpots.set(slug, spot);
      outgoingPayload.familySpot = spot;
      recentVillageActivities.set(slug, { type: 'dance', districtId: spot.districtId, at: now });
      for (const client of wss.clients) {
        if (client.readyState === 1 && client.villageSlug === slug && client.followingShared !== false) {
          client.locDistrictId = spot.districtId;
          client.locInteriorId = '';
          client.lastLocAt = now;
        }
      }
    }
  }

  broadcastToVillage(slug, {
    type: 'stage:event',
    eventId: `ev-${now}-${Math.random().toString(36).slice(2, 7)}`,
    event,
    payload: outgoingPayload,
    at: now,
  });
  if (event === 'opry-jam' || event === 'dance-party') {
    broadcastToVillage(slug, { type: 'presence:update', presence: getVillagePresence(slug) });
  }
  res.json({ ok: true, payload: outgoingPayload });
});

// =========================================================================
// Live Family Map Presence, "Take Me to Everyone" & Authenticated Invitations
// (Strictly behind village auth / family password gate — $0.00 AI spend!)
// =========================================================================
app.get('/api/family/presence', (req, res) => {
  const slug = resolveSlug(req);
  const charId = String(req.query.charId || '').trim().slice(0, 80);
  const presence = getVillagePresence(slug);
  const pendingInvites = charId ? inviteManager.listActiveInvitesForChar(slug, charId) : [];
  res.json({
    ok: true,
    presence,
    pendingInvites,
    inviteReasons: familyPresence.getInviteReasons({
      sketchInstalled: sketchBridge.detectInstalledSketchEngine().installed,
      toyboxEnabled: toyboxLaunch.isToyboxLaunchEnabled(),
    }),
  });
});

app.post('/api/family/invite', (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const districts = catalog.getDistrictsForVillage(village);
  const presence = getVillagePresence(slug);
  const body = req.body || {};

  const fromCharId = String(body.fromCharId || '').trim().slice(0, 80);
  const fromSessionId = String(body.fromSessionId || '').trim().slice(0, 80);
  let fromChar = fromCharId ? (village.characters || []).find((c) => c.id === fromCharId) || null : null;
  if (!fromChar && req.creatorToken) {
    fromChar = (village.characters || []).find((c) => store.isCharacterOwnedByToken(c, req.creatorToken)) || null;
  }

  const place = familyPresence.resolvePlaceInfo(
    districts,
    body.districtId,
    body.interiorId,
    resolveSpotWithDistrictId(villageFamilySpots.get(slug) || null, districts)
  );
  const toEveryone = Boolean(body.toEveryone);
  const targetCharIds = Array.isArray(body.targetCharIds) ? body.targetCharIds : [];
  const reasonId = String(body.reasonId || 'join').trim();
  const activity = String(
    body.activity || (reasonId === 'feud' ? 'feud' : reasonId === 'tree' ? 'tree' : 'village')
  )
    .trim()
    .slice(0, 32);

  const result = inviteManager.createInvite({
    slug,
    fromChar: fromChar || { id: '', name: String(body.fromName || 'Family Member').trim().slice(0, 32) || 'Family Member' },
    fromSessionId,
    targetCharIds,
    toEveryone,
    place,
    reasonId,
    activity,
    onlineChars: presence.onlineChars || [],
  });

  if (!result.ok) {
    return res.status(result.status || 400).json({ error: result.error, code: result.code || 'INVITE_ERROR' });
  }

  sendInviteToTargets(slug, result.invite);
  res.json({ ok: true, invite: result.invite });
});

app.post('/api/family/invite/:inviteId/respond', (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const presence = getVillagePresence(slug);
  const body = req.body || {};

  const responderCharId = String(body.charId || '').trim().slice(0, 80);
  const responderChar = responderCharId
    ? (village.characters || []).find((c) => c.id === responderCharId) || null
    : null;
  const responderName = responderChar?.name || String(body.responderName || 'Family Member').trim().slice(0, 32);
  const response = body.response === 'accept' ? 'accept' : 'decline';

  const result = inviteManager.respondToInvite({
    slug,
    inviteId: req.params.inviteId,
    responderCharId: responderChar?.id || responderCharId || '',
    responderName,
    response,
    presence,
  });

  if (!result.ok) {
    return res.status(result.status || 400).json({ error: result.error, code: result.code || 'INVITE_EXPIRED' });
  }

  notifyInviteResponse(slug, result);
  res.json({
    ok: true,
    response: result.response,
    invite: result.invite,
    inviterOffline: result.inviterOffline,
    inviterMoved: result.inviterMoved,
    inviterCurrentPlace: result.inviterCurrentPlace,
  });
});

// =========================================================================
// Shared Family Christmas Tree, Personalized Ornaments & Recorded Memories
// Strictly behind village auth / family password gate (401 locked, 404 Gift Host).
// Durable private year-based storage under /data/villages/<slug>/ornaments/<year>/.
// Zero paid AI generation ($0.00).
// =========================================================================
const ornamentUpload = upload.fields([
  { name: 'photo', maxCount: 1 },
  { name: 'audio', maxCount: 1 },
]);

function handleOrnamentUploadMiddleware(req, res, next) {
  const ct = String(req.headers['content-type'] || '').toLowerCase();
  if (!ct.includes('multipart/form-data')) return next();
  return ornamentUpload(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Could not read uploaded ornament photo or audio.' });
    }
    return next();
  });
}

app.get('/api/family/tree', (req, res) => {
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  const slug = resolveSlug(req);
  const year = ornamentStore.normalizeYear(req.query.year);
  const isHostOrAdmin = hasMinRole(req.villageRole, 'host');
  const data = ornamentStore.getTreeData(slug, year, {
    callerToken: req.creatorToken || '',
    isHostOrAdmin,
  });
  const scavengerState = scavengerStore.getScavengerState(slug, { year });
  return res.json({
    ok: true,
    ...data,
    earnedOrnaments: scavengerState.earnedOrnaments,
    allEarnedCatalog: scavengerState.allEarnedCatalog,
    treeLighting: scavengerState.treeLighting,
    scavengerSummary: scavengerStore.getScavengerSummary(slug, year),
  });
});

app.post('/api/family/ornaments', handleOrnamentUploadMiddleware, async (req, res) => {
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  if (!requireRole(req, res, 'guest')) return;
  const slug = resolveSlug(req);
  const isHostOrAdmin = hasMinRole(req.villageRole, 'host');
  let callerToken = req.creatorToken || '';
  if (!callerToken) {
    callerToken = store.generateCapabilityToken();
    setDeviceTokenCookie(req, res, slug, callerToken);
  }

  const photoFile = req.files?.photo?.[0] || null;
  const audioFile = req.files?.audio?.[0] || null;
  const body = req.body || {};

  try {
    const result = await ornamentStore.createOrnament(
      slug,
      {
        ...body,
        clientRequestId: body.clientRequestId || getRequestIdempotencyKey(req, ''),
        photoBuffer: photoFile?.buffer || null,
        photoMime: photoFile?.mimetype || '',
        audioBuffer: audioFile?.buffer || null,
        audioMime: audioFile?.mimetype || '',
      },
      { callerToken, isHostOrAdmin }
    );

    if (!result.deduped) {
      broadcastToVillage(slug, {
        type: 'tree:ornament-added',
        year: result.ornament.year,
        ornament: result.ornament,
        summary: result.summary,
        _ownerToken: callerToken,
      });
    }

    return res.status(result.deduped ? 200 : 201).json({
      ok: true,
      deduped: result.deduped,
      ornament: result.ornament,
      summary: result.summary,
    });
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message || 'Could not hang your ornament.' });
  }
});

app.patch('/api/family/ornaments/:id', handleOrnamentUploadMiddleware, async (req, res) => {
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  if (!requireRole(req, res, 'guest')) return;
  const slug = resolveSlug(req);
  const isHostOrAdmin = hasMinRole(req.villageRole, 'host');
  const body = req.body || {};
  const year = ornamentStore.normalizeYear(body.year || req.query.year);
  const photoFile = req.files?.photo?.[0] || null;
  const audioFile = req.files?.audio?.[0] || null;

  try {
    const result = await ornamentStore.updateOrnament(
      slug,
      year,
      req.params.id,
      {
        ...body,
        photoBuffer: photoFile?.buffer || null,
        photoMime: photoFile?.mimetype || '',
        audioBuffer: audioFile?.buffer || null,
        audioMime: audioFile?.mimetype || '',
      },
      { callerToken: req.creatorToken || '', isHostOrAdmin }
    );

    broadcastToVillage(slug, {
      type: 'tree:ornament-updated',
      year: result.ornament.year,
      ornament: result.ornament,
      summary: result.summary,
      _ownerToken: req.creatorToken || '',
    });

    return res.json({
      ok: true,
      ornament: result.ornament,
      summary: result.summary,
    });
  } catch (err) {
    return res.status(err.status || 400).json({
      error: err.message || 'Could not update ornament.',
      ownerRequired: Boolean(err.ownerRequired),
    });
  }
});

app.delete('/api/family/ornaments/:id', async (req, res) => {
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  if (!requireRole(req, res, 'guest')) return;
  const slug = resolveSlug(req);
  const isHostOrAdmin = hasMinRole(req.villageRole, 'host');
  const year = ornamentStore.normalizeYear(req.query.year || req.body?.year);

  try {
    const result = await ornamentStore.deleteOrnament(slug, year, req.params.id, {
      callerToken: req.creatorToken || '',
      isHostOrAdmin,
    });

    broadcastToVillage(slug, {
      type: 'tree:ornament-deleted',
      year: result.year,
      deletedId: result.deletedId,
      summary: result.summary,
    });

    return res.json({
      ok: true,
      deletedId: result.deletedId,
      year: result.year,
      summary: result.summary,
    });
  } catch (err) {
    return res.status(err.status || 400).json({
      error: err.message || 'Could not remove ornament.',
      ownerRequired: Boolean(err.ownerRequired),
    });
  }
});

// Password-protected private ornament photo & voice recording streaming with full HTTP 206 Range support for iOS Safari
app.get('/api/family/ornaments/media/:year/:filename', (req, res) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).end();
  }
  const slug = resolveSlug(req);
  const resolved = ornamentStore.resolveMediaFile(slug, req.params.year, req.params.filename);
  if (!resolved) {
    return res.status(404).end();
  }

  const stat = fs.statSync(resolved.fullPath);
  const totalSize = stat.size;
  res.setHeader('Content-Type', resolved.mime);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Vary', 'Cookie');

  const rangeHeader = String(req.headers.range || '').trim();
  if (rangeHeader && rangeHeader.startsWith('bytes=')) {
    const [startStr, endStr] = rangeHeader.replace(/^bytes=/, '').split('-');
    let start = startStr ? Number.parseInt(startStr, 10) : 0;
    let end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1;
    if (!Number.isFinite(start) || start < 0) start = 0;
    if (!Number.isFinite(end) || end >= totalSize) end = totalSize - 1;
    if (start > end || start >= totalSize) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.status(416).end();
    }
    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(chunkSize));
    return fs.createReadStream(resolved.fullPath, { start, end }).pipe(res);
  }

  res.setHeader('Content-Length', String(totalSize));
  return fs.createReadStream(resolved.fullPath).pipe(res);
});

// Complete private Host/Super-Admin backup archive ZIP (all years, metadata, original photos & raw voice recordings)
app.get('/api/admin/ornaments/backup.zip', (req, res) => {
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  if (!requireRole(req, res, 'host')) return;
  const slug = resolveSlug(req);
  const specificYear = req.query.year ? ornamentStore.normalizeYear(req.query.year) : null;
  const archive = ornamentStore.buildBackupZip(slug, specificYear);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${archive.filename}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  return res.send(archive.buffer);
});

// =========================================================================
// FAMILY GAMES ROOM, SKETCH & GUESS & MAGICAL TOY GARAGE BRIDGE
// =========================================================================
app.get('/api/games/summary', async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  const slug = resolveSlug(req);
  const presence = getVillagePresence(slug);
  const feudState = feud.getGame(slug);
  const recentActivityEvent = recentVillageActivities.get(slug) || null;
  const isHostOrAdmin = hasMinRole(req.villageRole, 'host');
  const scavengerSummary = scavengerStore.getScavengerSummary(slug, ornamentStore.DEFAULT_TREE_YEAR);
  const toyboxPresence = toyboxLaunch.isToyboxLaunchEnabled()
    ? await toyboxLaunch.fetchFamilyScopedToyboxPresence(slug).catch(() => null)
    : null;
  const summary = gamesRegistry.buildGamesRoomSummary({
    slug,
    presence,
    feudState,
    recentActivityEvent,
    scavengerSummary,
    toyboxPresence,
    isHostOrAdmin,
  });
  return res.json({ ok: true, ...summary });
});

app.post('/api/games/sketch/save-keepsake', handleOrnamentUploadMiddleware, async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  if (!requireRole(req, res, 'guest')) return;
  const slug = resolveSlug(req);
  const isHostOrAdmin = hasMinRole(req.villageRole, 'host');
  let callerToken = req.creatorToken || '';
  if (!callerToken) {
    callerToken = store.generateCapabilityToken();
    setDeviceTokenCookie(req, res, slug, callerToken);
  }
  const body = req.body || {};
  const photoFile = req.files?.photo?.[0] || null;
  const audioFile = req.files?.audio?.[0] || null;

  try {
    const result = await sketchBridge.saveDrawingKeepsake(
      slug,
      {
        ...body,
        originalDrawingBuffer: photoFile?.buffer || null,
        audioBuffer: audioFile?.buffer || null,
        audioMime: audioFile?.mimetype || '',
        clientRequestId: body.clientRequestId || getRequestIdempotencyKey(req, ''),
      },
      { callerToken, isHostOrAdmin }
    );

    if (result.pictureBookEntry) {
      broadcastToVillage(slug, { type: 'poster:added', poster: result.pictureBookEntry });
    }
    if (result.ornament) {
      broadcastToVillage(slug, {
        type: 'tree:ornament-added',
        year: result.ornament.year,
        ornament: result.ornament,
        summary: result.treeSummary,
        _ownerToken: callerToken,
      });
    }

    return res.status(201).json(result);
  } catch (err) {
    return res.status(err.status || 400).json({ ok: false, error: err.message || 'Could not save drawing keepsake.' });
  }
});

app.get('/api/games/sketch/draft/:draftId', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  const slug = resolveSlug(req);
  const draft = sketchBridge.getDrawingDraft(slug, req.params.draftId);
  if (!draft) {
    return res.status(404).json({ ok: false, error: 'Drawing ornament draft not found or expired.' });
  }
  return res.json({ ok: true, draft });
});

app.get('/api/games/drawings', (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  const slug = resolveSlug(req);
  const drawings = sketchBridge.listReusableDrawings(slug, { limit: Number(req.query.limit) || 60 });
  return res.json({ ok: true, slug, count: drawings.length, drawings });
});

app.post('/api/games/toybox/launch', async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  if (!requireRole(req, res, 'guest')) return;
  const cfg = toyboxLaunch.getToyboxConfig();
  if (!cfg.enabled) {
    return res.status(503).json({
      ok: false,
      enabled: false,
      error: 'Magical Toy Garage is getting ready and not open yet.',
    });
  }
  const slug = resolveSlug(req);
  const body = req.body || {};
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || `localhost:${PORT}`).split(',')[0].trim();
  const origin = `${proto}://${host}`;
  const rawRole = String(body.role || (body.mode === 'remote' ? 'chaos' : 'driver')).trim().toLowerCase();
  const role = toyboxLaunch.VALID_ROLES.has(rawRole) ? rawRole : 'driver';
  const returnSurface = ['village', 'sketch', 'games'].includes(body.returnSurface) ? body.returnSurface : 'games';
  const displayName = String(body.displayName || body.characterName || '').trim().slice(0, 24) || 'Family Driver';
  const characterId = String(body.characterId || '').trim().slice(0, 40);
  const characterName = String(body.characterName || displayName).trim().slice(0, 28);
  const arenaHint = String(body.arenaHint || 'toyland').trim().slice(0, 24) || 'toyland';

  // Resolve a strictly family-scoped Toybox room code!
  let roomCode = toyboxLaunch.sanitizeRoomCode(body.roomCode || body.roomHint || '');
  if (roomCode) {
    toyboxLaunch.registerFamilyRoom(slug, roomCode, { createdBy: displayName, arenaHint });
  } else if (body.joinExisting || role === 'spectator') {
    const pres = await toyboxLaunch.fetchFamilyScopedToyboxPresence(slug, { bypassCache: true }).catch(() => null);
    if (pres && pres.joinableRoomCode) {
      roomCode = pres.joinableRoomCode;
      toyboxLaunch.registerFamilyRoom(slug, roomCode, { createdBy: displayName, arenaHint });
    }
  }
  if (!roomCode) {
    roomCode = await toyboxLaunch.precreateFamilyRoomOnToybox(slug, {
      arenaHint,
      createdBy: displayName,
    });
  }

  let vehicleAssetUrl = '';
  let vehicleAssetTitle = '';
  let drawingId = '';
  const drawingAssetId = String(body.drawingAssetId || '').trim();
  if (drawingAssetId) {
    const drawing = sketchBridge.getReusableDrawing(slug, drawingAssetId);
    if (!drawing) {
      return res.status(404).json({ ok: false, error: 'Selected drawing was not found in this family village.' });
    }
    const mintedAsset = toyboxLaunch.mintDrawingTransferToken(
      {
        slug,
        assetId: drawing.assetId,
        artistName: drawing.artistName,
        roundWord: drawing.roundWord,
      },
      cfg.secret
    );
    vehicleAssetUrl = `${origin}/api/games/reusable-art/${encodeURIComponent(mintedAsset.token)}`;
    vehicleAssetTitle = String(body.vehicleAssetTitle || drawing.roundWord || `${drawing.artistName}'s Drawing`).slice(0, 48);
    drawingId = drawing.assetId;
  }

  const minted = toyboxLaunch.mintLaunchToken(
    {
      slug,
      roomCode,
      role,
      displayName,
      characterId,
      characterName,
      avatarEmoji: String(body.avatarEmoji || '🎄').slice(0, 4),
      inviteReason: String(body.inviteReason || '').slice(0, 60),
      invitedBy: String(body.invitedBy || '').slice(0, 24),
      arenaHint,
      origin,
      returnSurface,
      returnLabel: String(body.returnLabel || '').slice(0, 36),
      vehicleAssetUrl,
      vehicleAssetTitle,
      drawingId,
    },
    cfg.secret
  );

  const launchUrl = toyboxLaunch.buildLaunchUrl(cfg.appUrl, minted.token);

  return res.json({
    ok: true,
    enabled: true,
    launchUrl,
    roomCode: minted.payload.roomCode,
    role: minted.payload.role,
    expiresAt: minted.expiresAt,
    returnUrl: minted.payload.returnUrl,
    returnLabel: minted.payload.returnLabel,
    hasVehicleAsset: Boolean(vehicleAssetUrl),
  });
});

// =========================================================================
// PHASE 2 — WORLD-WIDE FAMILY SCAVENGER HUNT, CHRISTMAS PASSPORT & TREE LIGHTING
// Strictly private (401 behind family password gate, 404 on public Gift host, $0.00 AI)
// =========================================================================
app.get('/api/family/scavenger', (req, res) => {
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  const slug = resolveSlug(req);
  const year = ornamentStore.normalizeYear(req.query.year);
  const finderKey = String(req.query.finder || req.creatorToken || '').trim();
  const state = scavengerStore.getScavengerState(slug, { year, finderKey });
  res.setHeader('Cache-Control', 'private, no-store');
  return res.json({ ok: true, ...state });
});

app.post('/api/family/scavenger/discover', async (req, res) => {
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  if (!requireRole(req, res, 'guest')) return;
  const slug = resolveSlug(req);
  const body = req.body || {};
  const year = ornamentStore.normalizeYear(body.year || req.query.year);
  const discoveryIds = Array.isArray(body.discoveryIds)
    ? body.discoveryIds
    : body.discoveryId
      ? [body.discoveryId]
      : [];
  if (!discoveryIds.length) {
    return res.status(400).json({ error: 'Please specify a discovery to record.' });
  }
  const finderKey = String(body.finderKey || req.creatorToken || '').trim();
  const finderName = String(body.finderName || '').trim();
  try {
    const result = await scavengerStore.recordDiscoveries(slug, {
      discoveryIds,
      finderName,
      finderKey,
      year,
    });
    if (result.mutated) {
      const summary = scavengerStore.getScavengerSummary(slug, year);
      recentVillageActivities.set(slug, { type: 'scavenger', at: Date.now() });
      broadcastToVillage(slug, {
        type: 'scavenger:progress',
        year,
        summary,
        newlyFoundGlobal: result.newlyFoundGlobal.map((d) => ({
          id: d.id,
          title: d.title,
          emoji: d.emoji,
          sceneName: d.sceneName,
        })),
        newlyUnlockedOrnaments: result.newlyUnlockedOrnaments,
        newlyUnlockedTreeLighting: result.newlyUnlockedTreeLighting,
        finderName: finderName || 'Family Explorer',
      });
    }
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message || 'Could not record discovery.' });
  }
});

app.post('/api/family/scavenger/tree-lighting', async (req, res) => {
  if (giftPass.isGiftLandingHost(req)) {
    return res.status(404).json({ error: 'Not found' });
  }
  if (!requireRole(req, res, 'guest')) return;
  const slug = resolveSlug(req);
  const body = req.body || {};
  const year = ornamentStore.normalizeYear(body.year || req.query.year);
  const isHostOrAdmin = hasMinRole(req.villageRole, 'host');
  const triggeredBy = String(body.triggeredBy || body.finderName || '').trim();
  try {
    const result = await scavengerStore.triggerTreeLightingCelebration(slug, {
      triggeredBy,
      year,
      force: Boolean(isHostOrAdmin && body.hostPreview),
    });
    broadcastToVillage(slug, {
      type: 'tree:lighting-celebration',
      year,
      celebration: result.celebration,
      summary: scavengerStore.getScavengerSummary(slug, year),
    });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 400).json({ error: err.message || 'Tree lighting not unlocked yet.' });
  }
});

app.post('/api/host/ai-key', (req, res) => {
  if (!isAdminRequest(req)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  const { provider, apiKey } = req.body || {};
  if (!['fal', 'gemini'].includes(provider)) {
    return res.status(400).json({ error: 'Provider must be fal or gemini' });
  }
  const status = engine.setRuntimeKey(provider, apiKey);
  res.json({ ai: status });
});

// =========================================================================
// HOLIDAY / FAMILY FEUD (3-Role Host/Director/Player Multiplayer Engine!)
// =========================================================================
const feudAudioEpochBySlug = new Map();

function triggerFeudBroadcastAudio(slug, overrideCue = null) {
  const g = feud.getGame(slug);
  const village = store.getVillage(slug);
  const allowTts = feudAudio.isFeudTtsAllowedForVillage(village);
  const voiceKey = g.hostVoiceId || 'star';
  const cue = overrideCue || feud.buildAudioCueForLastEvent(slug);
  if (!cue || !cue.text) return Promise.resolve(null);

  if (!allowTts || voiceKey === 'off') {
    return Promise.resolve(null);
  }

  const myAudioEpoch = (feudAudioEpochBySlug.get(slug) || 0) + 1;
  feudAudioEpochBySlug.set(slug, myAudioEpoch);
  const myRoundEpoch = g.roundEpoch || 0;
  const myGameRef = g;

  const eventId = `fa_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  return feudAudio
    .ensureHostClip({
      village,
      text: cue.text,
      voiceKey,
      category: cue.category || 'commentary',
      allowElevenLabsTts: allowTts,
      preferFast: Boolean(cue.preferFast),
      giftPass,
    })
    .then((clip) => {
      if (!clip || !clip.ok || !clip.audioUrl) return null;
      // Drop stale/superseded broadcast clip if a newer clip started, the round changed, or the match reset/closed!
      // (MP3 stays cached on disk and spend is already committed.)
      const liveGame = feud.getGame(slug);
      if (
        feudAudioEpochBySlug.get(slug) !== myAudioEpoch ||
        liveGame !== myGameRef ||
        !liveGame.active ||
        (liveGame.roundEpoch || 0) !== myRoundEpoch
      ) {
        return null;
      }
      const now = Date.now();
      const scopedAudioUrl = `${clip.audioUrl}?village=${encodeURIComponent(slug)}`;
      const audioEvt = {
        type: 'feud:audio',
        eventId,
        clipId: clip.clipId,
        audioUrl: scopedAudioUrl,
        caption: clip.caption,
        voiceId: clip.voiceKey,
        hostName: clip.hostName,
        hostEmoji: clip.hostEmoji,
        category: clip.category,
        cached: Boolean(clip.cached),
        modelId: clip.modelId || null,
        roundEpoch: myRoundEpoch,
        startAtServerMs: now + 220,
        createdAt: now,
      };
      feud.setLastAudioEvent(slug, audioEvt);
      broadcastToVillage(slug, audioEvt);
      return audioEvt;
    })
    .catch((err) => {
      console.warn(`Feud broadcast audio skipped for ${slug}:`, err.message);
      return null;
    });
}

function broadcastFeud(slug, { skipAudio = false } = {}) {
  const pub = feud.getPublicState(slug);
  broadcastToVillage(slug, { type: 'feud:sync', feud: pub });
  if (!skipAudio) {
    triggerFeudBroadcastAudio(slug);
  }
  return pub;
}

feud.setOnAutoUpdate((slug) => {
  broadcastFeud(slug);
});

function findVillageCharacter(slug, charId) {
  if (!charId) return null;
  const village = store.getVillage(slug);
  return village.characters.find((c) => c.id === charId) || null;
}

function requireFeudDirector(req, res, slug) {
  const access = getFeudAccess(req, slug);
  if (access.canDirect) return access;
  const msg = access.hasMicClaimed
    ? `Only ${access.micHolderName || 'the current Host'} (or the world admin) can control this right now.`
    : 'Tap "🎤 Take the Host Mic" first to manage game controls!';
  res.status(403).json({ error: msg, feudRoleRequired: 'director', feudAccess: access });
  return null;
}

function requireFeudDirectorOrCasual(req, res, slug, allowedPhases = []) {
  const access = getFeudAccess(req, slug);
  if (access.canDirect) return access;
  const g = feud.getGame(slug);
  if (access.canAdvanceCasual && allowedPhases.includes(g.phase)) {
    return access;
  }
  return requireFeudDirector(req, res, slug);
}

function requireFeudMc(req, res, slug) {
  const access = getFeudAccess(req, slug);
  if (access.canMc) return access;
  const msg =
    access.isMicHolder && access.micMode === 'director'
      ? 'You are in Game Director Mode (No Spoilers). Switch to Live MC Mode to view the secret answer sheet or flip/strike manually.'
      : 'Only the active Live MC (or world admin) can view hidden answers or flip/strike manually.';
  res.status(403).json({ error: msg, feudRoleRequired: 'mc', feudAccess: access });
  return null;
}

// Ensure every Feud caller has a signed HttpOnly client ID cookie for unforgeable Host Mic tracking
app.use('/api/feud', (req, res, next) => {
  ensureFeudClientId(req, res);
  const slug = resolveSlug(req);
  if (req.feudClientId) {
    feud.touchHostActivity(slug, req.feudClientId);
  }
  if (req.body?.charId) {
    markCharOnline(slug, req.body.charId);
  }
  next();
});

// Serve persistently cached Feud host audio MP3 clips (auth-gated by /api middleware, immutable per hash!)
app.get('/api/feud/audio/:voiceKey/:hashFile', (req, res) => {
  const voiceKey = String(req.params.voiceKey || '').trim();
  const hashFile = String(req.params.hashFile || '').trim();
  if (!hashFile.endsWith('.mp3')) {
    return res.status(400).json({ error: 'Invalid audio clip path' });
  }
  const hash = hashFile.slice(0, -4);
  const clipPath = feudAudio.getCachedClipPath(voiceKey, hash);
  if (!clipPath) {
    return res.status(404).json({ error: 'Audio clip not found in cache' });
  }
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  return res.sendFile(clipPath);
});

// Switch synced Broadcast Host Voice across all connected TVs (Director / MC / Admin)
app.post('/api/feud/host-voice', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  const voiceId = String(req.body?.voiceId || 'star').trim();
  const { voice } = feud.setHostVoice(slug, voiceId);
  res.json({ voice, feud: broadcastFeud(slug, { skipAudio: true }), feudAccess: getFeudAccess(req, slug) });
});

// Trigger ONE server-cached, multi-TV synchronized host read (e.g., Read Q on TV / Host Shoutout)
app.post('/api/feud/speak', async (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  const village = store.getVillage(slug);
  if (!feudAudio.isFeudTtsAllowedForVillage(village)) {
    return res.status(403).json({
      error: 'ElevenLabs Host Voice is currently turned off for this world.',
      complianceGated: true,
    });
  }
  const g = feud.getGame(slug);
  const kind = String(req.body?.kind || 'read-question').trim();
  let cue = null;
  if (kind === 'read-question') {
    if (!g.currentQuestion?.prompt) {
      return res.status(400).json({ error: 'No active survey question to read right now!' });
    }
    cue = feudAudio.buildBroadcastScript('read-question', {
      prompt: g.currentQuestion.prompt,
      hostQuip: req.body?.includeQuip !== false ? g.currentQuestion.hostQuip || '' : '',
    });
  } else {
    const customText = String(req.body?.text || '').trim().slice(0, 260);
    if (!customText) return res.status(400).json({ error: 'Text is required for host broadcast.' });
    cue = feudAudio.buildBroadcastScript('custom', { text: customText, category: kind });
  }
  const audioEvent = await triggerFeudBroadcastAudio(slug, cue);
  if (!audioEvent) {
    return res.json({
      ok: false,
      fallback: true,
      caption: feudAudio.stripAudioTags(cue.text),
      feud: feud.getPublicState(slug),
      feudAccess: getFeudAccess(req, slug),
    });
  }
  res.json({ ok: true, audioEvent, feud: feud.getPublicState(slug), feudAccess: getFeudAccess(req, slug) });
});

// Optional explicit admin/director cache pre-warmer (never runs automatically!)
app.post('/api/feud/audio/prewarm', async (req, res) => {
  const slug = resolveSlug(req);
  if (!requireRole(req, res, 'host')) return;
  const village = store.getVillage(slug);
  if (!feudAudio.isFeudTtsAllowedForVillage(village)) {
    return res.status(403).json({ error: 'Enable Feud ElevenLabs TTS first before pre-warming audio cache.' });
  }
  const g = feud.getGame(slug);
  const voiceKey = String(req.body?.voiceId || g.hostVoiceId || 'star').trim();
  const limit = Math.max(1, Math.min(120, Number(req.body?.limit) || 20));
  const scripts = feudQuestions.MAIN_QUESTIONS.slice(0, limit).map((q) =>
    feudAudio.buildBroadcastScript('read-question', { prompt: q.prompt, hostQuip: q.hostQuip || '' }).text
  );
  const summary = await feudAudio.prewarmReusableClips({
    village,
    voiceKey,
    scripts,
    allowElevenLabsTts: true,
    giftPass,
  });
  res.json({ ok: true, summary });
});

app.get('/api/feud', (req, res) => {
  const slug = resolveSlug(req);
  res.json({ feud: feud.getPublicState(slug), feudAccess: getFeudAccess(req, slug) });
});

app.get('/api/feud/stats', (req, res) => {
  const slug = resolveSlug(req);
  res.json({ leaderboard: store.getFeudLeaderboard(slug) });
});

app.get('/api/feud/host-sheet', (req, res) => {
  const slug = resolveSlug(req);
  const access = requireFeudMc(req, res, slug);
  if (!access) return;
  res.json({ hostSheet: feud.getHostSheet(slug), feud: feud.getPublicState(slug), feudAccess: access });
});

// Host Mic Handoff & Sub-Mode Endpoints (Director [No Spoilers] vs Live MC [Secret Cue Card])
app.post('/api/feud/take-mic', (req, res) => {
  const slug = resolveSlug(req);
  if (req.villageRole === 'book' || req.villageRole === 'none') {
    return res.status(403).json({ error: 'Unlock the family world to take the Host Mic!' });
  }
  try {
    const access = getFeudAccess(req, slug);
    const ch = findVillageCharacter(slug, req.body?.charId);
    const mode = req.body?.mode === 'mc' ? 'mc' : 'director';
    const holderName = String(req.body?.playerName || ch?.name || (access.isWorldHost ? 'Family Host' : 'Host')).trim().slice(0, 28);
    const result = feud.takeHostMic(slug, {
      holderId: req.feudClientId,
      holderName,
      holderCharId: ch?.id || null,
      mode,
      isAdmin: access.isWorldHost,
      force: Boolean(req.body?.force) && access.isWorldHost,
    });
    const pub = broadcastFeud(slug);
    res.json({
      feud: pub,
      feudAccess: getFeudAccess(req, slug),
      benchedFromTeam: result.benchedFromTeam,
      recoveredFromDisconnect: Boolean(result.recoveredFromDisconnect),
    });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message, feudAccess: getFeudAccess(req, slug) });
  }
});

app.post('/api/feud/set-host-mode', (req, res) => {
  const slug = resolveSlug(req);
  const access = getFeudAccess(req, slug);
  if (!access.canDirect && access.hasMicClaimed) {
    return res.status(403).json({ error: `Only ${access.micHolderName || 'the current Host'} can switch Host Mode.` });
  }
  if (req.villageRole === 'book' || req.villageRole === 'none') {
    return res.status(403).json({ error: 'Unlock the family world first!' });
  }
  try {
    const ch = findVillageCharacter(slug, req.body?.charId);
    const mode = req.body?.mode;
    const holderName = String(req.body?.playerName || ch?.name || access.micHolderName || (access.isWorldHost ? 'Family Host' : 'Host')).trim().slice(0, 28);
    const result = feud.setHostMode(slug, {
      holderId: req.feudClientId,
      holderName,
      holderCharId: ch?.id || (req.body?.charId === null ? null : undefined),
      mode,
      isAdmin: access.isWorldHost,
    });
    const pub = broadcastFeud(slug);
    res.json({ feud: pub, feudAccess: getFeudAccess(req, slug), benchedFromTeam: result.benchedFromTeam });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message, feudAccess: getFeudAccess(req, slug) });
  }
});

app.post('/api/feud/release-mic', (req, res) => {
  const slug = resolveSlug(req);
  const access = getFeudAccess(req, slug);
  if (!access.isMicHolder && !access.isWorldHost && !access.hostDisconnected) {
    return res.status(403).json({ error: 'Only the current Host Mic holder (or world admin) can pass the mic.' });
  }
  try {
    feud.releaseHostMic(slug, { holderId: req.feudClientId, isAdmin: access.isWorldHost });
    const pub = broadcastFeud(slug);
    res.json({ feud: pub, feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.post('/api/feud/open', (req, res) => {
  const slug = resolveSlug(req);
  const g = feud.getGame(slug);
  const access = getFeudAccess(req, slug);
  // Any unlocked family member can open an idle game; once active, non-hosts receive current state cleanly without clobbering
  if (!g.active) {
    feud.openGame(slug);
    return res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  }
  if (access.canDirect) {
    return res.json({ feud: broadcastFeud(slug), feudAccess: access });
  }
  return res.json({ feud: feud.getPublicState(slug), feudAccess: access });
});

app.post('/api/feud/quick-start', (req, res) => {
  const slug = resolveSlug(req);
  const g = feud.getGame(slug);
  const access = getFeudAccess(req, slug);
  const isIdle = !g.active || g.phase === 'lobby';
  if (!access.canDirect && (!isIdle || access.hasMicClaimed)) {
    return res.status(403).json({
      error: access.hasMicClaimed
        ? `${access.micHolderName || 'The Host'} is running this game right now.`
        : 'A game is already in progress! Take the Host Mic to restart.',
      feudAccess: access,
    });
  }
  try {
    const village = store.getVillage(slug);
    const body = req.body || {};
    // Optional explicit opt-in to claim Director mic when launching from phone while unclaimed
    if (body.claimDirector && !access.hasMicClaimed && !access.isWorldHost) {
      const ch = findVillageCharacter(slug, body.charId);
      feud.takeHostMic(slug, {
        holderId: req.feudClientId,
        holderName: ch?.name || body.playerName || 'Host',
        holderCharId: ch?.id || null,
        mode: 'director',
        isAdmin: false,
      });
    }
    const opts = { ...body };
    // Non-host player quick-starting an idle match always runs in spoiler-free Auto-Judge mode
    if (!access.canDirect) {
      opts.judgeMode = 'hybrid';
    }
    feud.quickStartGame(slug, village.characters, opts);
    res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/close', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  feud.closeGame(slug);
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/reset', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirectorOrCasual(req, res, slug, ['victory'])) return;
  const village = store.getVillage(slug);
  feud.resetToLobby(slug, village.characters);
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/config', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  feud.updateConfig(slug, req.body || {});
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/undo', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  try {
    const result = feud.undoLastAction(slug);
    res.json({ undone: result.undone, feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/join-team', (req, res) => {
  const slug = resolveSlug(req);
  try {
    const ch = findVillageCharacter(slug, req.body?.charId);
    if (!ch) {
      return res.status(403).json({
        error: 'Sculpt your holiday character in the Studio first to join a team & play Family Feud!',
      });
    }
    markCharOnline(slug, ch.id);
    feud.joinTeam(slug, {
      teamId: req.body?.teamId,
      playerId: ch.id,
      name: ch.name,
      charId: ch.id,
      heroUrl: (ch.frames && ch.frames.idle) || ch.heroUrl || null,
      subjectType: ch.subjectType || 'person',
    });
    res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.post('/api/feud/rename-team', (req, res) => {
  const slug = resolveSlug(req);
  try {
    const access = getFeudAccess(req, slug);
    const isHostOverride = Boolean(req.body?.isHostOverride) && access.canDirect;
    const teamId = req.body?.teamId;
    const ch = findVillageCharacter(slug, req.body?.charId);

    if (!isHostOverride) {
      if (!ch) {
        return res.status(403).json({ error: 'Sculpt your character & join a team first to name it!' });
      }
      const g = feud.getGame(slug);
      const team = g.teams.find((t) => t.id === teamId);
      if (!team || !team.members.some((m) => m.charId === ch.id)) {
        return res.status(403).json({ error: 'Join that team first to rename it!' });
      }
    }

    feud.renameTeam(slug, {
      teamId,
      name: req.body?.name,
      byPlayerName: ch ? ch.name : null,
    });
    res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.post('/api/feud/suggest-names', (req, res) => {
  const slug = resolveSlug(req);
  try {
    const preset = req.body?.preset === 'classic' ? 'classic' : 'suggest';
    const apply = req.body?.apply !== false;
    if (apply) {
      if (!requireFeudDirector(req, res, slug)) return;
      const result = feud.applyTeamNamePreset(slug, {
        preset,
        seed: req.body?.seed,
      });
      return res.json({
        suggestions: { team1Name: result.team1Name, team2Name: result.team2Name, seed: result.seed },
        feud: broadcastFeud(slug),
        feudAccess: getFeudAccess(req, slug),
      });
    }
    const suggestions = feud.getSuggestedTeamNamesForSlug(slug, {
      seed: req.body?.seed,
      advanceSeed: Boolean(req.body?.advanceSeed),
    });
    res.json({ suggestions });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.post('/api/feud/leave-team', (req, res) => {
  const slug = resolveSlug(req);
  const cid = req.body?.charId || req.body?.playerId;
  if (!cid) return res.status(400).json({ error: 'Character ID is required.' });
  feud.leaveTeam(slug, cid);
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/clear-teams', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  feud.clearTeams(slug);
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/auto-draft', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  const village = store.getVillage(slug);
  feud.autoDraftCharacters(slug, village.characters, {
    includePets: Boolean(req.body?.includePets),
    onlineCharIds: getOnlineCharIds(slug),
  });
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/start', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  try {
    feud.startGame(slug, req.body || {});
    res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Independent Zero-AI Solo / Practice Family Feud (Great for relatives exploring across time zones!)
app.get('/api/feud/practice', (req, res) => {
  if (!requireRole(req, res, 'guest')) return;
  const rawCats = String(req.query.category || 'all').trim();
  const categories = rawCats ? rawCats.split(',').map((s) => s.trim()).filter(Boolean) : ['all'];
  const excludeIds = String(req.query.exclude || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const board = feud.getSoloPracticeBoard({ categories, excludeIds });
  if (!board) return res.status(404).json({ error: 'No practice board available' });
  res.json({ ok: true, board, categories: feudQuestions.CATEGORIES });
});

app.post('/api/feud/practice/guess', (req, res) => {
  if (!requireRole(req, res, 'guest')) return;
  const result = feud.evaluateSoloPracticeGuess({
    questionId: req.body?.questionId,
    text: req.body?.text,
    revealedIndices: req.body?.revealedIndices,
    revealAll: Boolean(req.body?.revealAll),
  });
  if (!result.ok) return res.status(400).json({ error: result.error });
  res.json(result);
});

app.post('/api/feud/next-round', (req, res) => {
  const slug = resolveSlug(req);
  const g = feud.getGame(slug);
  const access = getFeudAccess(req, slug);
  const expectedRound =
    req.body?.expectedRoundNumber !== undefined && req.body?.expectedRoundNumber !== null
      ? Number(req.body.expectedRoundNumber)
      : null;

  // Idempotent race guard for simultaneous casual player taps on Next Round
  if (
    expectedRound !== null &&
    !access.canDirect &&
    !access.hasMicClaimed &&
    g.judgeMode !== 'host' &&
    req.villageRole !== 'book' &&
    req.villageRole !== 'none' &&
    (g.roundNumber > expectedRound || g.phase === 'fast-money' || g.phase === 'victory')
  ) {
    return res.json({ alreadyAdvanced: true, feud: feud.getPublicState(slug), feudAccess: access });
  }

  if (!requireFeudDirectorOrCasual(req, res, slug, ['round-end'])) return;

  // Idempotent guard for simultaneous Director/Host taps (never skip a round on double-tap!)
  if (
    (expectedRound !== null && expectedRound !== g.roundNumber) ||
    (g.phase !== 'round-end' && !req.body?.force)
  ) {
    return res.json({ alreadyAdvanced: true, feud: feud.getPublicState(slug), feudAccess: access });
  }

  try {
    const isTied = g.teams[0].score === g.teams[1].score;
    if (g.roundNumber >= g.totalRounds) {
      if (isTied) {
        feud.startNextRound(slug, null, { suddenDeath: true });
      } else if (g.fastMoneyEnabled && !g.fastMoney) {
        feud.startFastMoney(slug);
      } else {
        feud.finishGameToVictory(slug);
      }
    } else {
      feud.startNextRound(slug);
    }
    res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/tiebreaker', (req, res) => {
  const slug = resolveSlug(req);
  const g = feud.getGame(slug);
  const access = getFeudAccess(req, slug);
  // Idempotent guard for simultaneous Tiebreaker taps
  if (
    g.suddenDeath &&
    g.phase === 'faceoff' &&
    (access.canDirect || (!access.hasMicClaimed && g.judgeMode !== 'host' && req.villageRole !== 'book' && req.villageRole !== 'none'))
  ) {
    return res.json({ alreadyStarted: true, feud: feud.getPublicState(slug), feudAccess: access });
  }
  if (!requireFeudDirectorOrCasual(req, res, slug, ['victory'])) return;
  try {
    g.statsFinalized = false;
    feud.startNextRound(slug, null, { suddenDeath: true });
    res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/skip-question', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  feud.skipQuestion(slug);
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/custom-question', async (req, res) => {
  const slug = resolveSlug(req);
  const access = requireFeudDirector(req, res, slug);
  if (!access) return;
  const village = store.getVillage(slug);
  let reservationId = null;

  try {
    if (!feudAudio.isFeudGeminiBoardsAllowedForVillage(village)) {
      return res.status(403).json({
        error: 'Live AI board generation is off — enjoy all 88 built-in Family Feud boards, request topics, or paste custom JSON boards!',
        complianceGated: true,
      });
    }
    const topic = String(req.body?.topic || '').trim();
    const vibe = String(req.body?.vibe || 'funny US & Irish family holiday party').trim();
    const mode = req.body?.mode === 'queue' ? 'queue' : 'play-now';
    const topicRequestId = req.body?.topicRequestId ? String(req.body.topicRequestId).trim() : null;

    const reservation = beginPaidReservation(res, {
      village,
      action: 'feudAiTopic',
      bucket: 'otherAi',
      estCostUsd: 0.014,
      countAgainstQuota: false,
    });
    if (!reservation) return;
    reservationId = reservation.reservationId;

    const generated = await feudQuestions.generateCustomQuestionWithAI({
      topic,
      vibe,
      allowDirectGemini: true,
    });
    giftPass.commitReservation(
      reservationId,
      generated.actualCostUsd || reservation.estCostUsd,
      `feud ai board (${generated.model || 'gemini'})`
    );
    reservationId = null;

    // Auto-persist every AI-forged board to disk so it's permanently replayable for $0!
    const savedBoard = feud.saveAiCustomBoard(slug, generated, {
      author: access.micHolderName || 'AI Host',
    }) || generated;

    if (mode === 'queue') {
      feud.queueBoardForNextRound(slug, { boardId: savedBoard.id, requestId: topicRequestId, playNow: false });
      return res.status(201).json({
        question: savedBoard,
        queued: true,
        feud: broadcastFeud(slug, { skipAudio: true }),
        feudAccess: getFeudAccess(req, slug),
      });
    }

    if (topicRequestId) {
      try {
        feud.dismissTopicRequest(slug, topicRequestId);
      } catch (_) {}
    }
    feud.injectCustomQuestion(slug, savedBoard);
    res.status(201).json({ question: savedBoard, queued: false, feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    handleReservationFailure(reservationId, err);
    res.status(400).json({ error: err.message || 'Could not create AI custom survey board' });
  }
});

app.post('/api/feud/buzz', (req, res) => {
  const slug = resolveSlug(req);
  try {
    const access = getFeudAccess(req, slug);
    const isHostOverride = Boolean(req.body?.isHostOverride) && access.canDirect;
    const ch = findVillageCharacter(slug, req.body?.charId);
    if (!isHostOverride) {
      if (!ch) {
        return res.status(403).json({ error: 'Sculpt your character in the Studio first to buzz in!' });
      }
      const g = feud.getGame(slug);
      const memberTeam = g.teams.find((t) => t.members.some((m) => m.charId === ch.id));
      if (!memberTeam) {
        return res.status(403).json({ error: 'Pick a team first before slamming the buzzer!' });
      }
      markCharOnline(slug, ch.id);
      const result = feud.buzzIn(slug, {
        teamId: memberTeam.id,
        playerName: ch.name,
        charId: ch.id,
      });
      return res.json({ accepted: result.accepted, feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
    }
    const result = feud.buzzIn(slug, {
      teamId: req.body?.teamId,
      playerName: req.body?.playerName,
      charId: ch?.id || null,
    });
    res.json({ accepted: result.accepted, feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/reset-buzzer', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  feud.resetBuzzer(slug);
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/play-or-pass', (req, res) => {
  const slug = resolveSlug(req);
  try {
    const access = getFeudAccess(req, slug);
    const g = feud.getGame(slug);
    const isHostOverride = Boolean(req.body?.isHostOverride) && access.canDirect;
    if (!isHostOverride) {
      if (g.phase !== 'play-or-pass') {
        return res.status(400).json({ error: 'Play or Pass is only available right after winning the Face-Off!' });
      }
      const ch = findVillageCharacter(slug, req.body?.charId);
      if (!ch) {
        return res.status(403).json({ error: 'Only sculpted village characters can call Play or Pass!' });
      }
      const winTeam = g.teams.find((t) => t.id === g.faceoff.winnerTeamId);
      if (!winTeam || !winTeam.members.some((m) => m.charId === ch.id)) {
        return res.status(403).json({
          error: `Only ${winTeam ? winTeam.name : 'the Face-Off winning team'} can call Play or Pass!`,
        });
      }
    }
    feud.choosePlayOrPass(
      slug,
      req.body?.decision === 'pass' ? 'pass' : 'play',
      isHostOverride ? req.body?.teamId || null : null
    );
    res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.post('/api/feud/guess', async (req, res) => {
  const slug = resolveSlug(req);
  try {
    const access = getFeudAccess(req, slug);
    const isHostOverride = Boolean(req.body?.isHostOverride) && access.canDirect;
    const ch = findVillageCharacter(slug, req.body?.charId);
    let teamId = req.body?.teamId || null;
    let playerName = req.body?.playerName || 'Stage';

    if (!isHostOverride) {
      if (!ch) {
        return res.status(403).json({ error: 'Sculpt your character in the Studio first to submit answers!' });
      }
      const g = feud.getGame(slug);
      const memberTeam = g.teams.find((t) => t.members.some((m) => m.charId === ch.id));
      if (!memberTeam) {
        return res.status(403).json({ error: 'Join a team first to submit answers!' });
      }
      markCharOnline(slug, ch.id);
      teamId = memberTeam.id;
      playerName = ch.name;
    }

    const result = await feud.submitGuess(slug, {
      teamId,
      playerName,
      charId: ch?.id || null,
      text: req.body?.text,
    });
    if (result.stale) {
      return res.json({
        mode: result.mode,
        outcome: result.outcome,
        stale: true,
        feud: feud.getPublicState(slug),
        feudAccess: getFeudAccess(req, slug),
      });
    }
    res.json({ mode: result.mode, outcome: result.outcome, feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.post('/api/feud/dismiss-guess', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudMc(req, res, slug)) return;
  feud.dismissPendingGuess(slug, { asDuplicate: Boolean(req.body?.asDuplicate) });
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/reveal', (req, res) => {
  const slug = resolveSlug(req);
  const g = feud.getGame(slug);
  // At round-end, a Director can flip missed tiles to show the room; mid-round requires Live MC mode!
  const access = g.phase === 'round-end' ? requireFeudDirector(req, res, slug) : requireFeudMc(req, res, slug);
  if (!access) return;
  try {
    const result = feud.revealAnswer(slug, req.body?.answerIndex, {
      actorName: req.body?.actorName || null,
      actorCharId: req.body?.charId || null,
      teamId: req.body?.teamId || null,
    });
    res.json({ revealed: result.revealed, feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/strike', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudMc(req, res, slug)) return;
  try {
    feud.recordStrike(slug, {
      actorName: req.body?.actorName || null,
      actorCharId: req.body?.charId || null,
      guessText: req.body?.guessText || null,
    });
    res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/reveal-all', (req, res) => {
  const slug = resolveSlug(req);
  const g = feud.getGame(slug);
  const access =
    g.phase === 'round-end' ? requireFeudDirectorOrCasual(req, res, slug, ['round-end']) : requireFeudMc(req, res, slug);
  if (!access) return;
  feud.revealAllRemaining(slug);
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/award-round', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  try {
    feud.awardRoundToTeam(slug, req.body?.teamId);
    res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/adjust-score', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  try {
    feud.adjustScore(slug, req.body?.teamId, req.body?.delta);
    res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/fast-money/start', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  feud.startFastMoney(slug, req.body || {});
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/fast-money/select-players', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  try {
    feud.selectFastMoneyPlayers(slug, req.body || {});
    res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/fast-money/begin-turn', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  try {
    const playerNum = Number(req.body?.playerNum) === 2 ? 2 : 1;
    feud.beginFastMoneyTurn(slug, playerNum, {
      playerName: req.body?.playerName || null,
      playerCharId: req.body?.playerCharId || null,
      seconds: req.body?.seconds || null,
    });
    res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/fast-money/answer', async (req, res) => {
  const slug = resolveSlug(req);
  try {
    const access = getFeudAccess(req, slug);
    const g = feud.getGame(slug);
    // Check server-authoritative clock expiry first
    if (feud.checkFastMoneyExpiry(slug, { broadcast: false })) {
      return res.status(409).json({
        error: "Time's up on the Fast Money clock!",
        expired: true,
        feud: broadcastFeud(slug),
        feudAccess: access,
      });
    }
    if (g.phase !== 'fast-money' || !g.fastMoney) {
      return res.status(400).json({ error: 'Fast Money is not active!' });
    }
    const fm = g.fastMoney;
    if (fm.stage !== 'p1-running' && fm.stage !== 'p2-running') {
      return res.status(409).json({
        error: fm.stage === 'p1-reveal' || fm.stage === 'p2-reveal' ? "Time's up on the Fast Money clock!" : 'Start the Fast Money clock first!',
        expired: fm.stage === 'p1-reveal' || fm.stage === 'p2-reveal',
        feud: feud.getPublicState(slug),
        feudAccess: access,
      });
    }

    const isHostOverride = Boolean(req.body?.isHostOverride) && access.canDirect;
    if (!isHostOverride) {
      const ch = findVillageCharacter(slug, req.body?.charId);
      if (!ch) {
        return res.status(403).json({ error: 'Sculpt your character in the Studio first to play Fast Money!' });
      }
      const activeCharId = fm.stage === 'p1-running' ? fm.player1CharId : fm.player2CharId;
      const activePlayerName = fm.stage === 'p1-running' ? fm.player1Name : fm.player2Name;
      if (activeCharId) {
        if (ch.id !== activeCharId) {
          return res.status(403).json({
            error: `It's ${activePlayerName}'s turn on the Fast Money clock right now!`,
          });
        }
      } else {
        const winTeam = g.teams.find((t) => t.id === fm.teamId);
        if (!winTeam || !winTeam.members.some((m) => m.charId === ch.id)) {
          return res.status(403).json({
            error: `Only ${fm.teamName} can submit Fast Money answers right now!`,
          });
        }
      }
      markCharOnline(slug, ch.id);
    }

    const result = await feud.submitFastMoneyAnswer(slug, {
      questionIndex: req.body?.questionIndex,
      text: req.body?.text,
    });
    if (result.expired) {
      return res.status(409).json({
        error: "Time's up on the Fast Money clock!",
        expired: true,
        stale: Boolean(result.stale),
        feud: broadcastFeud(slug),
        feudAccess: getFeudAccess(req, slug),
      });
    }
    if (result.stale) {
      return res.json({
        duplicate: false,
        stale: true,
        feud: feud.getPublicState(slug),
        feudAccess: getFeudAccess(req, slug),
      });
    }
    res.json({ duplicate: result.duplicate, feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.post('/api/feud/fast-money/finish-turn', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  feud.finishFastMoneyTurn(slug);
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/fast-money/reveal', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  feud.revealFastMoneyNext(slug, {
    revealAll: Boolean(req.body?.revealAll),
    overridePoints: req.body?.overridePoints !== undefined ? req.body.overridePoints : null,
    playerNum: req.body?.playerNum ? Number(req.body.playerNum) : null,
    index: req.body?.index !== undefined ? Number(req.body.index) : null,
  });
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/finish', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  feud.finishGameToVictory(slug);
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/react', (req, res) => {
  const slug = resolveSlug(req);
  const access = getFeudAccess(req, slug);
  const isHostOverride = Boolean(req.body?.isHostOverride) && access.canDirect;
  const ch = findVillageCharacter(slug, req.body?.charId);
  if (!isHostOverride && !ch) {
    return res.status(403).json({ error: 'Sculpt your character first to pop reaction bubbles!' });
  }
  if (ch) markCharOnline(slug, ch.id);
  const text = String(req.body?.text || '👏 Good Answer!').trim().slice(0, 40);
  const teamId = req.body?.teamId || null;
  const charId = ch?.id || null;
  const playerName = ch ? ch.name : String(req.body?.playerName || 'Crowd').trim().slice(0, 24);
  broadcastToVillage(slug, {
    type: 'feud:reaction',
    teamId,
    charId,
    playerName,
    text,
    at: Date.now(),
  });
  res.json({ ok: true });
});

app.post('/api/feud/cue', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  const cue = String(req.body?.cue || 'applause').trim().slice(0, 32);
  const text = req.body?.text ? String(req.body.text).trim().slice(0, 220) : undefined;
  broadcastToVillage(slug, {
    type: 'feud:cue',
    cue,
    text,
    at: Date.now(),
  });
  res.json({ ok: true });
});

// =========================================================================
// FAMILY TOPIC REQUESTS & ZERO-AI CUSTOM JSON BOARD IMPORTER ($0 SPEND)
// =========================================================================
app.post('/api/feud/topics/request', (req, res) => {
  const slug = resolveSlug(req);
  if (req.villageRole === 'book' || req.villageRole === 'none') {
    return res.status(403).json({ error: 'Unlock the family world first to suggest a topic!' });
  }
  try {
    const ch = findVillageCharacter(slug, req.body?.charId);
    const requestedBy = String(ch?.name || req.body?.playerName || 'Family').trim().slice(0, 24);
    const result = feud.submitTopicRequest(slug, {
      topic: req.body?.topic,
      requestedBy,
      charId: ch?.id || null,
      clientId: req.feudClientId,
    });
    res.status(result.deduplicated ? 200 : 201).json({
      ...result,
      feud: broadcastFeud(slug),
      feudAccess: getFeudAccess(req, slug),
    });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.post('/api/feud/topics/vote', (req, res) => {
  const slug = resolveSlug(req);
  if (req.villageRole === 'book' || req.villageRole === 'none') {
    return res.status(403).json({ error: 'Unlock the family world first to vote on topics!' });
  }
  try {
    const result = feud.voteTopicRequest(slug, {
      requestId: req.body?.requestId,
      voterId: req.feudClientId || req.body?.charId,
    });
    res.json({ ...result, feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.post('/api/feud/topics/dismiss', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  feud.dismissTopicRequest(slug, req.body?.requestId);
  res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

app.post('/api/feud/queue-board', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  try {
    feud.queueBoardForNextRound(slug, {
      boardId: req.body?.boardId,
      requestId: req.body?.requestId || null,
      playNow: Boolean(req.body?.playNow),
    });
    res.json({ feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.get('/api/feud/custom-boards', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  const custom = feud.getCustomBoards(slug);
  res.json({
    mainQuestions: custom.mainQuestions.map((b) => ({
      id: b.id,
      prompt: b.prompt,
      category: b.category,
      answerCount: (b.answers || []).length,
      addedBy: b.addedBy || 'Family Host',
      addedAt: b.addedAt || 0,
    })),
    fastMoney: custom.fastMoney.map((q) => ({
      id: q.id,
      prompt: q.prompt,
      answerCount: (q.answers || []).length,
    })),
    template: feudQuestions.CUSTOM_BOARD_JSON_TEMPLATE,
  });
});

app.post('/api/feud/custom-boards/import', (req, res) => {
  const slug = resolveSlug(req);
  const access = requireFeudDirector(req, res, slug);
  if (!access) return;
  try {
    const ch = findVillageCharacter(slug, req.body?.charId);
    const author = String(ch?.name || access.micHolderName || 'Family Host').trim().slice(0, 28);
    const raw = req.body?.json !== undefined ? req.body.json : req.body?.boards;
    const summary = feud.importCustomBoards(slug, raw, { author });
    res.status(201).json({
      ...summary,
      feud: broadcastFeud(slug),
      feudAccess: getFeudAccess(req, slug),
    });
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

app.delete('/api/feud/custom-boards/:id', (req, res) => {
  const slug = resolveSlug(req);
  if (!requireFeudDirector(req, res, slug)) return;
  const result = feud.deleteCustomBoard(slug, req.params.id);
  res.json({ ...result, feud: broadcastFeud(slug), feudAccess: getFeudAccess(req, slug) });
});

sketchRoutes.mountSketchApiRoutes(app, {
  store,
  giftPass,
  resolveSlug,
  broadcastToVillage,
  markCharOnline,
  aiChatLimiter,
  aiForgeLimiter,
});

// Graceful JSON error handling for Multer 2.x upload limits & malformed multipart bodies
app.use((err, req, res, next) => {
  if (!err) return next();
  if (err instanceof multer.MulterError) {
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Uploaded file is too large. Please choose a smaller photo, audio clip, or video.'
        : err.message || 'Invalid file upload.';
    return res.status(status).json({ ok: false, code: err.code, error: message });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ ok: false, error: 'Request payload too large.' });
  }
  if (res.headersSent) return next(err);
  return res.status(err.status || 500).json({ ok: false, error: err.message || 'Internal server error' });
});

async function ensureDemoSeeded(slug = store.DEFAULT_SLUG) {
  if (!compliance.isDemoMode()) return null;
  return demoSeed.seedDemoVillage(slug, { force: false });
}

async function startServer() {
  try {
    const defaultSlug = ROOT_REDIRECT_SLUG || store.DEFAULT_SLUG;
    const seeded = await ensureDemoSeeded(defaultSlug);
    if (!compliance.isDemoMode()) {
      store.getVillage(store.DEFAULT_SLUG);
    }
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(PORT, '0.0.0.0', () => {
        server.off('error', reject);
        console.log(`Holiday World v2 server listening on http://localhost:${PORT} (bound 0.0.0.0:${PORT})`);
        console.log(`Storage directory: ${store.DATA_DIR}`);
        if (
          String(process.env.DEFAULT_DATA_DIR || '').trim() === '/data' &&
          store.DATA_DIR.startsWith('/app/')
        ) {
          console.warn(
            `⚠️  Warning: Storage directory (${store.DATA_DIR}) is inside /app rather than a mounted /data or /data-demo volume. Leave DATA_DIR blank in .env to persist across Docker container replacements.`
          );
        }
        const configuredPublicUrl = String(process.env.PUBLIC_URL || '').trim().replace(/\/$/, '');
        const skipsDotenv = process.env.HOLIDAY_WORLD_SKIP_DOTENV === '1';
        if (configuredPublicUrl) {
          console.log(`QR & invite links base URL (PUBLIC_URL): ${configuredPublicUrl}`);
        } else {
          const lanIps = detectLanIpv4Addresses();
          if (lanIps.length > 0) {
            if (skipsDotenv) {
              console.log(
                `📱 Same Wi-Fi TV + Phones: Open http://${lanIps[0]}:${PORT}/tv on your TV/computer and scan the QR code from phones on the same Wi-Fi (or pass PUBLIC_URL=http://${lanIps[0]}:${PORT} in your shell; npm run demo skips .env).`
              );
            } else {
              console.log(
                `📱 Same Wi-Fi TV + Phones: Open http://${lanIps[0]}:${PORT}/tv on your TV/computer and scan the QR code from phones on the same Wi-Fi (or set PUBLIC_URL=http://${lanIps[0]}:${PORT} in .env).`
              );
            }
          } else {
            if (skipsDotenv) {
              console.log(
                `📱 Same Wi-Fi TV + Phones: Open http://<your-lan-ip>:${PORT}/tv on your TV/computer and scan the QR code (or pass PUBLIC_URL=http://<your-lan-ip>:${PORT} in your shell; npm run demo skips .env).`
              );
            } else {
              console.log(
                `📱 Same Wi-Fi TV + Phones: Open http://<your-lan-ip>:${PORT}/tv on your TV/computer and scan the QR code (or set PUBLIC_URL=http://<your-lan-ip>:${PORT} in .env).`
              );
            }
          }
        }
        if (compliance.isDemoMode()) {
          console.log(
            `🎄 DEMO_MODE=true ($0.00 AI spend) — seeded "${seeded?.slug || store.DEFAULT_SLUG}" (${seeded?.characterCount || 8} fictional characters). Reset anytime via More -> Reset Demo or POST /api/demo/reset.`
          );
        } else {
          const capCfg = giftPass.getDailySpendCapConfig();
          console.log(
            `AI providers: fal=${Boolean(process.env.FAL_KEY)}, gemini=${Boolean(process.env.GEMINI_API_KEY)}, elevenlabs=${Boolean(process.env.ELEVENLABS_API_KEY)}, dailySpendCapUsd=${capCfg.valid ? capCfg.capUsd : 'INVALID (fail-closed)'}, retentionCleanup=${compliance.isRetentionCleanupEnabled()}`
          );
          if (
            compliance.envBool('ENABLE_ELEVENLABS_LIVE_SANTA', false) &&
            compliance.envBool('SYNC_SANTA_AGENT_ON_BOOT', false) &&
            elevenlabs.isEnabled()
          ) {
            elevenlabs
              .syncSantaAgentPrompt()
              .then(() => console.log('Santa Live Voice agent prompt synced.'))
              .catch((err) => console.warn('Santa agent prompt sync skipped:', err.message));
          }
        }
        resolve(server);
      });
    });
    return server;
  } catch (err) {
    if (err?.name === 'DemoIsolationError') {
      console.error(`🛡️ ${err.message}`);
    } else {
      console.error('Failed to start Holiday World server:', err);
    }
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = { app, server, wss, ensureDemoSeeded, startServer };
