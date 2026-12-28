'use strict';

/**
 * Holiday World — Optional Signed External Game Launch & Presence Adapter (Disabled by Default)
 *
 * Aligned byte-for-byte with Toybox `feat/phase-1-play-together` (a4ffec8 `lib/guardrails.js` & `server.js`):
 * - Signed Launch URL:  `${TOYBOX_APP_URL}/launch?token=${bodyB64Url}.${sigB64Url}`
 *   - 2-part compact HMAC-SHA256 token signed over `bodyB64Url` using `TOYBOX_INTEGRATION_SECRET`
 *     (also accepts `TOYBOX_LAUNCH_SECRET` as alias).
 *   - Exact claims: `iss: 'christmas-world'`, `aud: 'toybox-stunt-lab'`, `jti` (single-use),
 *     `iat`, `exp` (<= 600s; default 300s), `familyWorldId`, `roomCode`, `role` ('driver'|'chaos'|'spectator'|'coop'),
 *     `displayName`, `characterId`, `characterName`, `avatarEmoji`, `familyMemberId`, `collectionHint`,
 *     `familySlug`, `inviteReason`, `invitedBy`, `arenaHint`, `returnUrl`, `returnLabel`,
 *     optional `vehicleAssetUrl`, `vehicleAssetTitle`, `drawingId`.
 *   - NEVER includes family passwords, session cookies, admin keys, email addresses, or raw private photos.
 * - Server-to-Server Integration Requests (HMAC-SHA256 hex of `${METHOD}:${ORIGINAL_URL}:${ts}`):
 *   - Headers: `X-Integration-Timestamp` (epoch sec) + `X-Integration-Signature` (hex) + `X-Family-World-Id`
 *   - `POST /api/integration/rooms` (pre-create family-scoped room; handles 409 collision with fresh code retry)
 *   - `GET /api/integration/rooms/:code/status?familyWorldId=<slug>` (family-scoped room status ONLY!)
 *   - `GET /api/integration/presence?familyWorldId=<slug>` (strictly scoped to this exact familyWorldId!)
 * - Family Isolation Guarantee:
 *   - Persists a per-village registry of Toybox rooms owned by THIS family (`<DATA_DIR>/villages/<slug>/toybox-rooms.json`).
 *   - NEVER exposes rooms belonging to other families or standalone Toybox visitors.
 * - Disabled & hidden from family visitors by default until `TOYBOX_LAUNCH_ENABLED=true`, valid `TOYBOX_APP_URL`,
 *   and strong `TOYBOX_INTEGRATION_SECRET` (>= 24 chars) are configured.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');

const ISSUER = 'christmas-world';
const AUDIENCE = 'toybox-stunt-lab';
const ASSET_AUDIENCE = 'reusable-drawing-transfer';
const DEFAULT_LAUNCH_TTL_SEC = 300; // 5 minutes (Toybox max is 600s)
const DEFAULT_ASSET_TTL_SEC = 90;   // 90 seconds, single-use
const FAMILY_ROOM_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const PRESENCE_CACHE_TTL_MS = 4000; // 4s server-side cache per village

const VALID_ROLES = new Set(['driver', 'chaos', 'spectator', 'coop']);
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Single-use consumed asset token JTIs (jti -> expMs)
const consumedAssetJtis = new Map();
// Short TTL cache for family-scoped Toybox presence (slug -> { at, data })
const presenceCache = new Map();

function base64UrlEncode(bufOrStr) {
  const buf = Buffer.isBuffer(bufOrStr) ? bufOrStr : Buffer.from(String(bufOrStr), 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(str) {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  return Buffer.from(s + pad, 'base64');
}

function getToyboxConfig(env = process.env) {
  const enabledFlag = String(env.TOYBOX_LAUNCH_ENABLED || '').trim().toLowerCase() === 'true';
  const rawUrl = String(env.TOYBOX_APP_URL || '').trim().replace(/\/+$/, '');
  const secret = String(env.TOYBOX_INTEGRATION_SECRET || env.TOYBOX_LAUNCH_SECRET || '').trim();

  let validUrl = false;
  if (rawUrl) {
    try {
      const u = new URL(rawUrl);
      validUrl = u.protocol === 'https:' || u.hostname === '127.0.0.1' || u.hostname === 'localhost';
    } catch (_) {
      validUrl = false;
    }
  }
  const hasStrongSecret = secret.length >= 24;
  const enabled = Boolean(enabledFlag && validUrl && hasStrongSecret);

  return {
    enabled,
    appUrl: enabled ? rawUrl : '',
    secret: enabled ? secret : '',
    missing: [
      !enabledFlag ? 'TOYBOX_LAUNCH_ENABLED=true' : null,
      !validUrl ? 'TOYBOX_APP_URL' : null,
      !hasStrongSecret ? 'TOYBOX_INTEGRATION_SECRET (>=24 chars)' : null,
    ].filter(Boolean),
  };
}

function isToyboxLaunchEnabled(env = process.env) {
  return getToyboxConfig(env).enabled;
}

function sanitizeRoomCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

function generateFamilyRoomCode(prefix = 'LF') {
  const cleanPrefix = sanitizeRoomCode(prefix).slice(0, 2) || 'LF';
  let out = cleanPrefix;
  const bytes = crypto.randomBytes(6);
  for (let i = 0; out.length < 6 && i < bytes.length; i++) {
    out += ROOM_CHARS[bytes[i] % ROOM_CHARS.length];
  }
  return out;
}

function buildAllowedReturnUrl(origin, slug, surface = 'games') {
  const safeSlug = String(slug || store.DEFAULT_SLUG).replace(/[^a-z0-9-]/gi, '').slice(0, 64) || store.DEFAULT_SLUG;
  const safeOrigin = String(origin || 'http://localhost:3000').replace(/\/+$/, '');
  let parsedOrigin;
  try {
    parsedOrigin = new URL(safeOrigin);
    if (!['https:', 'http:'].includes(parsedOrigin.protocol)) {
      throw new Error('Invalid origin protocol');
    }
  } catch (_) {
    parsedOrigin = new URL('http://localhost:3000');
  }
  let suffix = `/v/${encodeURIComponent(safeSlug)}/games`;
  if (surface === 'village') {
    suffix = `/v/${encodeURIComponent(safeSlug)}`;
  } else if (surface === 'sketch') {
    suffix = `/v/${encodeURIComponent(safeSlug)}/sketch`;
  }
  return `${parsedOrigin.origin}${suffix}`;
}

/**
 * Toybox a4ffec8 compact 2-part HMAC token: `${bodyB64Url}.${sigB64Url}`
 */
function signCompactToken(payloadObj, secret) {
  if (!secret || String(secret).length < 24) {
    throw new Error('Strong HMAC signing secret (>= 24 chars) is required.');
  }
  const body = base64UrlEncode(JSON.stringify(payloadObj));
  const sig = base64UrlEncode(crypto.createHmac('sha256', String(secret)).update(body).digest());
  return `${body}.${sig}`;
}

function verifyCompactToken(token, secret, { expectedAudience = AUDIENCE, nowMs = Date.now() } = {}) {
  if (!secret || String(secret).length < 24) {
    return { valid: false, reason: 'missing_secret' };
  }
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'malformed_token' };
  }
  const [body, sig] = parts;
  const expectedSig = base64UrlEncode(crypto.createHmac('sha256', String(secret)).update(body).digest());
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, reason: 'invalid_signature' };
    }
  } catch (_) {
    return { valid: false, reason: 'invalid_signature' };
  }
  let payload;
  try {
    payload = JSON.parse(base64UrlDecode(body).toString('utf8'));
  } catch (_) {
    return { valid: false, reason: 'invalid_payload_json' };
  }
  if (!payload || payload.iss !== ISSUER || payload.aud !== expectedAudience) {
    return { valid: false, reason: 'invalid_claims' };
  }
  const nowSec = Math.floor(nowMs / 1000);
  if (!Number.isFinite(payload.exp) || payload.exp <= nowSec) {
    return { valid: false, reason: 'expired' };
  }
  if (Number.isFinite(payload.iat) && payload.iat > nowSec + 60) {
    return { valid: false, reason: 'issued_in_future' };
  }
  if (payload.exp - (payload.iat || nowSec) > 600) {
    return { valid: false, reason: 'ttl_too_long' };
  }
  return { valid: true, payload };
}

/**
 * Toybox a4ffec8 HMAC signing: covers `<METHOD>:<ORIGINAL_URL>:<TIMESTAMP>`
 * (full path + query string when ?familyWorldId= is passed; plain path when no query string is used).
 */
function signIntegrationHeaders(method, reqOriginalUrl, secret, nowMs = Date.now()) {
  const ts = String(Math.floor(nowMs / 1000));
  const cleanMethod = String(method || 'GET').toUpperCase();
  const target = String(reqOriginalUrl || '/').startsWith('/') ? String(reqOriginalUrl || '/') : `/${String(reqOriginalUrl || '')}`;
  const sig = crypto.createHmac('sha256', String(secret)).update(`${cleanMethod}:${target}:${ts}`).digest('hex');
  return {
    'X-Integration-Timestamp': ts,
    'X-Integration-Signature': sig,
  };
}

function mintLaunchToken(
  {
    slug = store.DEFAULT_SLUG,
    roomCode = '',
    role = 'driver',
    displayName = 'Village Player',
    characterId = '',
    characterName = '',
    avatarEmoji = '🎄',
    familyMemberId = '',
    inviteReason = '',
    invitedBy = '',
    arenaHint = 'toyland',
    origin = 'http://localhost:3000',
    returnSurface = 'games',
    returnLabel = '',
    vehicleAssetUrl = '',
    vehicleAssetTitle = '',
    drawingId = '',
    ttlSec = DEFAULT_LAUNCH_TTL_SEC,
    nowMs = Date.now(),
  } = {},
  secret
) {
  const iat = Math.floor(nowMs / 1000);
  const clampedTtl = Math.max(30, Math.min(540, Number(ttlSec) || DEFAULT_LAUNCH_TTL_SEC));
  const cleanSlug = store.sanitizeSlug(slug);
  const cleanCharId = String(characterId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 40);
  const cleanDisplay = String(displayName || characterName || 'Family Driver').trim().slice(0, 24) || 'Family Driver';
  const cleanMemberId = String(familyMemberId || (cleanCharId ? `${cleanSlug.slice(0, 14)}_${cleanCharId}` : ''))
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 40);

  const defaultReturnLabel = returnSurface === 'sketch' ? 'Return to Sketch & Guess' : 'Return to Christmas World';
  const payload = {
    iss: ISSUER,
    aud: AUDIENCE,
    jti: `cw-${crypto.randomBytes(12).toString('hex')}`,
    iat,
    exp: iat + clampedTtl,
    familyWorldId: cleanSlug,
    roomCode: sanitizeRoomCode(roomCode) || generateFamilyRoomCode('LF'),
    role: VALID_ROLES.has(role) ? role : 'driver',
    displayName: cleanDisplay,
    characterId: cleanCharId,
    characterName: String(characterName || cleanDisplay).trim().slice(0, 28),
    avatarEmoji: String(avatarEmoji || '🎄').trim().slice(0, 4),
    familyMemberId: cleanMemberId,
    collectionHint: cleanMemberId,
    familySlug: cleanSlug,
    villageSlug: cleanSlug,
    inviteReason: String(inviteReason || '').trim().slice(0, 60),
    invitedBy: String(invitedBy || '').trim().slice(0, 24),
    arenaHint: String(arenaHint || 'toyland').trim().slice(0, 24) || 'toyland',
    returnUrl: buildAllowedReturnUrl(origin, cleanSlug, returnSurface),
    returnLabel: String(returnLabel || defaultReturnLabel).trim().slice(0, 36),
  };

  if (vehicleAssetUrl) {
    payload.vehicleAssetUrl = String(vehicleAssetUrl).trim();
    if (vehicleAssetTitle) {
      payload.vehicleAssetTitle = String(vehicleAssetTitle).trim().slice(0, 48);
    }
    if (drawingId) {
      payload.drawingId = String(drawingId)
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 64);
    }
  }

  const token = signCompactToken(payload, secret);
  return { token, payload, expiresAt: payload.exp * 1000 };
}

function buildLaunchUrl(appUrl, token) {
  const base = String(appUrl || '').replace(/\/+$/, '');
  const u = new URL(`${base}/launch`);
  u.searchParams.set('token', token);
  return u.toString();
}

// =========================================================================
// Single-Use Signed Transfer Token for Untouched Original Drawings
// =========================================================================
function pruneConsumedAssetJtis(nowMs = Date.now()) {
  for (const [jti, expMs] of consumedAssetJtis.entries()) {
    if (expMs <= nowMs) consumedAssetJtis.delete(jti);
  }
}

function mintDrawingTransferToken(
  { slug, assetId, artistName = '', roundWord = '', ttlSec = DEFAULT_ASSET_TTL_SEC, nowMs = Date.now() } = {},
  secret
) {
  const iat = Math.floor(nowMs / 1000);
  const clampedTtl = Math.max(15, Math.min(180, Number(ttlSec) || DEFAULT_ASSET_TTL_SEC));
  const payload = {
    iss: ISSUER,
    aud: ASSET_AUDIENCE,
    jti: `art-${crypto.randomBytes(12).toString('hex')}`,
    iat,
    exp: iat + clampedTtl,
    slug: store.sanitizeSlug(slug),
    assetId: String(assetId || '').trim().slice(0, 80),
    artistName: String(artistName || '').trim().slice(0, 48),
    roundWord: String(roundWord || '').trim().slice(0, 64),
  };
  const token = signCompactToken(payload, secret);
  return { token, payload, expiresAt: payload.exp * 1000 };
}

function consumeDrawingTransferToken(token, secret, { nowMs = Date.now() } = {}) {
  pruneConsumedAssetJtis(nowMs);
  const checked = verifyCompactToken(token, secret, {
    expectedAudience: ASSET_AUDIENCE,
    nowMs,
  });
  if (!checked.valid) return checked;
  const jti = String(checked.payload.jti || '');
  if (!jti || consumedAssetJtis.has(jti)) {
    return { valid: false, reason: 'already_consumed' };
  }
  consumedAssetJtis.set(jti, checked.payload.exp * 1000 + 60_000);
  return checked;
}

// =========================================================================
// Family-Scoped Toybox Room Registry & Presence (ZERO cross-family leakage!)
// =========================================================================
function getFamilyRoomsFilePath(rawSlug) {
  const { dir } = store.getVillageDir(rawSlug);
  return path.join(dir, 'toybox-rooms.json');
}

function readFamilyRooms(rawSlug, nowMs = Date.now()) {
  if (!store.villageExists(rawSlug)) return [];
  const filePath = getFamilyRoomsFilePath(rawSlug);
  if (!fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r) => r && sanitizeRoomCode(r.roomCode) && nowMs - Number(r.lastUsedAt || r.createdAt || 0) <= FAMILY_ROOM_TTL_MS)
      .slice(0, 12);
  } catch (_) {
    return [];
  }
}

function writeFamilyRooms(rawSlug, list) {
  if (!store.villageExists(rawSlug)) return;
  const filePath = getFamilyRoomsFilePath(rawSlug);
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list.slice(0, 12), null, 2));
  fs.renameSync(tmp, filePath);
}

function registerFamilyRoom(rawSlug, rawCode, { createdBy = '', arenaHint = 'toyland', nowMs = Date.now() } = {}) {
  const roomCode = sanitizeRoomCode(rawCode);
  if (!roomCode) return null;
  const existing = readFamilyRooms(rawSlug, nowMs);
  const filtered = existing.filter((r) => r.roomCode !== roomCode);
  const entry = {
    roomCode,
    familySlug: store.sanitizeSlug(rawSlug),
    createdBy: String(createdBy || '').trim().slice(0, 40),
    arenaHint: String(arenaHint || 'toyland').trim().slice(0, 24),
    createdAt: existing.find((r) => r.roomCode === roomCode)?.createdAt || nowMs,
    lastUsedAt: nowMs,
  };
  filtered.unshift(entry);
  writeFamilyRooms(rawSlug, filtered);
  presenceCache.delete(store.sanitizeSlug(rawSlug));
  return entry;
}

async function precreateFamilyRoomOnToybox(rawSlug, { requestedCode = '', arenaHint = 'toyland', createdBy = '', timeoutMs = 2500 } = {}) {
  const cfg = getToyboxConfig();
  const slug = store.sanitizeSlug(rawSlug);
  let candidateCode = sanitizeRoomCode(requestedCode) || generateFamilyRoomCode('LF');
  if (!cfg.enabled) return null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const reqPath = '/api/integration/rooms';
      const headers = {
        'Content-Type': 'application/json',
        'X-Family-World-Id': slug,
        ...signIntegrationHeaders('POST', reqPath, cfg.secret),
      };
      const res = await fetch(`${cfg.appUrl}${reqPath}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          roomCode: candidateCode,
          arenaHint: String(arenaHint || 'toyland').trim().slice(0, 24),
          familyWorldId: slug,
          familySlug: slug,
          villageSlug: slug,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 409 && attempt === 0) {
        // Room code collided with standalone or another familyWorldId — retry with a fresh code!
        candidateCode = generateFamilyRoomCode('LF');
        continue;
      }
      if (res.ok) {
        const data = await res.json();
        const confirmedCode = sanitizeRoomCode(data?.roomCode) || candidateCode;
        registerFamilyRoom(slug, confirmedCode, { createdBy, arenaHint });
        return confirmedCode;
      }
      break;
    } catch (_) {
      break;
    }
  }
  registerFamilyRoom(slug, candidateCode, { createdBy, arenaHint });
  return candidateCode;
}

/**
 * Fetches live Toybox room presence strictly scoped to THIS family village (`rawSlug`).
 * Aligned with Toybox a4ffec8:
 * - Queries `/api/integration/rooms/:code/status?familyWorldId=<slug>` ONLY for rooms registered to `rawSlug`.
 * - Queries `/api/integration/presence?familyWorldId=<slug>` signing full `originalUrl` (path + query).
 * - Rejects any room whose `familyWorldId` / `familySlug` / `villageSlug` does not match `slug`.
 * - NEVER surfaces rooms from other families or standalone Toybox players!
 */
async function fetchFamilyScopedToyboxPresence(rawSlug, { bypassCache = false, timeoutMs = 2000 } = {}) {
  const slug = store.sanitizeSlug(rawSlug);
  const cfg = getToyboxConfig();
  if (!cfg.enabled) {
    return {
      enabled: false,
      familyWorldId: slug,
      familySlug: slug,
      activeRoomCount: 0,
      totalPlayers: 0,
      joinableRoomCode: null,
      rooms: [],
    };
  }

  const nowMs = Date.now();
  const cached = presenceCache.get(slug);
  if (!bypassCache && cached && nowMs - cached.at < PRESENCE_CACHE_TTL_MS) {
    return cached.data;
  }

  const knownRooms = readFamilyRooms(slug, nowMs);
  const roomMap = new Map();
  const slugLower = slug.toLowerCase();

  // 1. Check status of every Toybox room owned by THIS family
  await Promise.all(
    knownRooms.slice(0, 6).map(async (entry) => {
      const code = sanitizeRoomCode(entry.roomCode);
      if (!code) return;
      const reqOriginalUrl = `/api/integration/rooms/${encodeURIComponent(code)}/status?familyWorldId=${encodeURIComponent(slug)}`;
      try {
        const res = await fetch(`${cfg.appUrl}${reqOriginalUrl}`, {
          method: 'GET',
          headers: {
            'X-Family-World-Id': slug,
            ...signIntegrationHeaders('GET', reqOriginalUrl, cfg.secret),
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) return;
        const data = await res.json();
        const respWorld = String(data?.familyWorldId || data?.familySlug || data?.villageSlug || '').trim().toLowerCase();
        if (respWorld && respWorld !== slugLower) return;
        if (data && data.ok && data.active && Number(data.playerCount || 0) > 0) {
          roomMap.set(code, {
            roomCode: code,
            familyWorldId: slug,
            familySlug: slug,
            mode: data.mode || 'stunt',
            arena: data.arena || 'toyland',
            playerCount: Number(data.playerCount || 0),
            hasDriver: Boolean(data.hasDriver),
            players: Array.isArray(data.players)
              ? data.players.slice(0, 12).map((p) => ({
                  name: String(p.name || 'Family Player').slice(0, 24),
                  role: String(p.role || 'chaos'),
                  isDriver: Boolean(p.isDriver),
                }))
              : [],
            joinable: data.joinable !== false,
            lastActivityAt: Number(data.lastActivityAt || nowMs),
          });
        }
      } catch (_) {
        // Offline or unreachable Toybox degrades gracefully
      }
    })
  );

  // 2. Family-scoped presence endpoint (a4ffec8: strictly returns only rooms for ?familyWorldId=<slug>)
  // Still double-verifies room/response scope defensively!
  try {
    const reqOriginalUrl = `/api/integration/presence?familyWorldId=${encodeURIComponent(slug)}`;
    const res = await fetch(`${cfg.appUrl}${reqOriginalUrl}`, {
      method: 'GET',
      headers: {
        'X-Family-World-Id': slug,
        ...signIntegrationHeaders('GET', reqOriginalUrl, cfg.secret),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) {
      const data = await res.json();
      const responseWorld = String(data?.familyWorldId || '').trim().toLowerCase();
      const list = Array.isArray(data?.rooms) ? data.rooms : [];
      for (const r of list) {
        const roomWorld = String(r?.familyWorldId || r?.familySlug || r?.villageSlug || '').trim().toLowerCase();
        // Accept ONLY when room itself is explicitly tagged with slug OR Toybox a4ffec8 response envelope is scoped to slug and room doesn't disagree!
        const matchesExactFamily =
          (roomWorld && roomWorld === slugLower) || (!roomWorld && responseWorld === slugLower);
        if (!matchesExactFamily) continue;
        const code = sanitizeRoomCode(r.roomCode);
        if (!code || Number(r.playerCount || 0) <= 0) continue;
        if (!roomMap.has(code)) {
          roomMap.set(code, {
            roomCode: code,
            familyWorldId: slug,
            familySlug: slug,
            mode: r.mode || 'stunt',
            arena: r.arena || 'toyland',
            playerCount: Number(r.playerCount || 0),
            hasDriver: Boolean(r.hasDriver),
            players: Array.isArray(r.players)
              ? r.players.slice(0, 12).map((p) => ({
                  name: String(p.name || 'Family Player').slice(0, 24),
                  role: String(p.role || 'chaos'),
                  isDriver: Boolean(p.isDriver),
                }))
              : [],
            joinable: r.joinable !== false,
            lastActivityAt: Number(r.lastActivityAt || nowMs),
          });
        }
      }
    }
  } catch (_) {
    // Graceful fallback when Toybox is unavailable
  }

  const rooms = [...roomMap.values()].sort((a, b) => b.lastActivityAt - a.lastActivityAt);
  const totalPlayers = rooms.reduce((sum, r) => sum + Number(r.playerCount || 0), 0);
  const result = {
    enabled: true,
    familyWorldId: slug,
    familySlug: slug,
    activeRoomCount: rooms.length,
    totalPlayers,
    joinableRoomCode: rooms[0]?.roomCode || null,
    rooms,
  };
  presenceCache.set(slug, { at: nowMs, data: result });
  return result;
}

function clearPresenceCache(rawSlug = null) {
  if (rawSlug) presenceCache.delete(store.sanitizeSlug(rawSlug));
  else presenceCache.clear();
}

module.exports = {
  ISSUER,
  AUDIENCE,
  ASSET_AUDIENCE,
  VALID_ROLES,
  getToyboxConfig,
  isToyboxLaunchEnabled,
  sanitizeRoomCode,
  generateFamilyRoomCode,
  buildAllowedReturnUrl,
  signCompactToken,
  verifyLaunchToken: (token, secret, opts = {}) =>
    verifyCompactToken(token, secret, { expectedAudience: AUDIENCE, ...opts }),
  signIntegrationHeaders,
  mintLaunchToken,
  buildLaunchUrl,
  mintDrawingTransferToken,
  consumeDrawingTransferToken,
  registerFamilyRoom,
  listFamilyRooms: readFamilyRooms,
  precreateFamilyRoomOnToybox,
  fetchFamilyScopedToyboxPresence,
  clearPresenceCache,
};
