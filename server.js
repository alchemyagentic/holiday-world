const http = require('http');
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
const giftPass = require('./lib/gift-pass');

function enforceGiftQuota(res, village, action) {
  const check = giftPass.checkQuota(village, action);
  if (!check.allowed) {
    res.status(check.status || 402).json({
      error: check.error,
      giftLimitReached: true,
      dailyCapReached: Boolean(check.dailyCapReached),
      action,
      contactUrl: check.contactUrl,
      giftPass: check.giftPass,
    });
    return false;
  }
  return true;
}

function getAiStatus() {
  return {
    ...engine.getEngineStatus(),
    elevenLabsEnabled: elevenlabs.isEnabled(),
    santaVoiceEnabled: elevenlabs.isEnabled(),
    geminiVisionEnabled: Boolean((process.env.GEMINI_API_KEY || '').trim()),
  };
}

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.set('trust proxy', true);

app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Smart Host Routing at "/":
// - Any host listed in GIFT_LANDING_HOSTS serves the multi-family /christmas launcher at "/"!
// - Default host serves the flagship Holiday World Big-Screen Village at "/".
// - "/christmas" ALWAYS serves the Create Your Own Family World launcher.
app.get('/', (req, res) => {
  if (giftPass.isGiftLandingHost(req)) {
    return res.sendFile(path.join(__dirname, 'public', 'christmas.html'));
  }
  return res.sendFile(path.join(__dirname, 'public', 'index.html'));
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
const PRIVATE_SLUGS_ON_GIFT_HOST = new Set([store.DEFAULT_SLUG]);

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
  message: 'Too many village creation attempts from this connection — please wait a few minutes and try again!',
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
      error: 'Village not found — create a family holiday world at /christmas first!',
    };
  }
  return { ok: true, slug };
}

// Serve per-village uploaded & AI-generated media (PNGs, JPGs, MP4s, WAVs, GLBs)
app.get('/media/:slug/:filename', (req, res) => {
  const access = checkVillageAccess(req, req.params.slug, { explicitRequiredOnGiftHost: true });
  if (!access.ok) return res.status(404).end();
  const { uploads } = store.getVillageDir(access.slug);
  const safeName = path.basename(req.params.filename);
  const fullPath = path.join(uploads, safeName);
  if (!fs.existsSync(fullPath)) return res.status(404).end();
  if (safeName.endsWith('.glb')) res.setHeader('Content-Type', 'model/gltf-binary');
  res.setHeader('Cache-Control', 'public, max-age=604800');
  res.sendFile(fullPath);
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 35 * 1024 * 1024 },
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcastToVillage(rawSlug, payload) {
  const slug = store.sanitizeSlug(rawSlug);
  const msg = JSON.stringify(payload);
  for (const client of wss.clients) {
    if (client.readyState === 1 && client.villageSlug === slug) {
      client.send(msg);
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
  ws.villageSlug = slug;
  ws.isAlive = true;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  const village = store.getVillage(slug);
  ws.send(
    JSON.stringify({
      type: 'state:sync',
      state: village,
      districts: catalog.getDistrictsForVillage(village),
      zones: catalog.getAllZonesForVillage(village),
      feud: feud.getPublicState(slug),
      ai: getAiStatus(),
      giftPass: giftPass.getGiftPassSummary(village),
    })
  );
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
wss.on('close', () => clearInterval(pingInterval));

function getBaseUrl(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto']?.split(',')[0] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host']?.split(',')[0] || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function resolveSlug(req) {
  return store.sanitizeSlug(req.params.slug || req.query.village || req.body?.village || store.DEFAULT_SLUG);
}

app.get('/health', (_req, res) => {
  const flagship = store.getVillage(store.DEFAULT_SLUG);
  res.json({
    ok: true,
    villages: store.listVillages().length,
    flagshipGuests: flagship.characters.length,
    flagshipDistricts: catalog.getDistrictsForVillage(flagship).length,
    ai: getAiStatus(),
  });
});

// Shareable Village Page Routes (Strict existence + host isolation checks — never auto-creates arbitrary villages!)
function serveVillagePage(fileName) {
  return (req, res) => {
    const access = checkVillageAccess(req, req.params.slug, { explicitRequiredOnGiftHost: true });
    if (!access.ok) {
      return res.redirect(302, giftPass.isGiftLandingHost(req) ? '/' : '/christmas');
    }
    return res.sendFile(path.join(__dirname, 'public', fileName));
  };
}

function serveFlagshipPage(fileName) {
  return (req, res) => {
    if (giftPass.isGiftLandingHost(req)) {
      return res.redirect(302, '/');
    }
    return res.sendFile(path.join(__dirname, 'public', fileName));
  };
}

app.get('/v/:slug', serveVillagePage('index.html'));
app.get('/v/:slug/feud', serveVillagePage('index.html'));
app.get('/v/:slug/join', serveVillagePage('join.html'));
app.get('/v/:slug/keepsake', serveVillagePage('keepsake.html'));
app.get('/v/:slug/book', serveVillagePage('keepsake.html'));
app.get('/feud', serveFlagshipPage('index.html'));
app.get('/join', serveFlagshipPage('join.html'));
app.get('/keepsake', serveFlagshipPage('keepsake.html'));
app.get('/book', serveFlagshipPage('keepsake.html'));

// Public Gift Pass Config (never exposes secret codes!)
// Optional ?code=... previews that code's tier & remaining slots if valid, otherwise shows default Deluxe info.
app.get('/api/gift/config', (req, res) => {
  const rawCode = String(req.query.code || '').trim();
  if (rawCode) {
    const existingCount = store
      .listVillages()
      .filter((v) => String(v.giftCodeUsed || '').toUpperCase() === rawCode.toUpperCase()).length;
    const check = giftPass.checkCodeRedemption(rawCode, existingCount);
    if (check.config) {
      return res.json({
        giftCodeRequired: giftPass.REQUIRE_GIFT_CODE,
        tier: check.config.tier,
        tierLabel: check.config.tierLabel,
        limits: giftPass.getLimitsForTier(check.config.tier),
        remainingVillages: check.remainingVillages,
        soldOut: !check.allowed && Boolean(check.codeLimitReached),
        contactUrl: giftPass.ALCHEMY_CONTACT_URL,
      });
    }
  }
  res.json({
    giftCodeRequired: giftPass.REQUIRE_GIFT_CODE,
    tier: 'deluxe',
    tierLabel: giftPass.getTierLabel('deluxe'),
    limits: giftPass.DELUXE_LIMITS,
    contactUrl: giftPass.ALCHEMY_CONTACT_URL,
  });
});

// Admin Overview of All Gifted Family Villages, Per-Code Campaigns & Spend
// Protected strictly by ADMIN_KEY (or primary GIFT_CODE — never secondary campaign codes!)
app.get('/api/admin/gifts', (req, res) => {
  const code = req.query.code || req.headers['x-admin-code'] || '';
  if (!giftPass.validateAdminCode(code)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  const villages = store.listVillages();
  const ledger = giftPass.readLedger();
  const campaigns = giftPass.getCampaignSummary(villages);
  const totalEstimatedSpendUsd =
    Math.round(villages.reduce((acc, v) => acc + (v.giftUsage?.estimatedSpendUsd || 0), 0) * 100) / 100;
  res.json({
    todaySpendUsd: giftPass.getTodaySpendUsd(),
    dailySpendCapUsd: giftPass.DAILY_SPEND_CAP_USD,
    totalVillages: villages.length,
    giftedVillagesCount: villages.filter((v) => v.slug !== store.DEFAULT_SLUG).length,
    totalEstimatedSpendUsd,
    campaigns,
    tierLimits: giftPass.TIER_LIMITS,
    limits: giftPass.DELUXE_LIMITS,
    ledger,
    villages,
  });
});

// Admin-Only Village Cleanup
app.delete('/api/admin/villages/:slug', (req, res) => {
  const code = req.query.code || req.headers['x-admin-code'] || '';
  if (!giftPass.validateAdminCode(code)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  const result = store.deleteVillage(req.params.slug);
  if (!result.deleted) return res.status(400).json(result);
  res.json({ ok: true, ...result });
});

// Multi-Family Villages Directory (Admin-Only so gifted families stay 100% private!)
app.get('/api/villages', (req, res) => {
  const code = req.query.code || req.headers['x-admin-code'] || '';
  if (!giftPass.validateAdminCode(code)) {
    return res.status(401).json({ error: 'Valid admin code required' });
  }
  res.json({
    villages: store.listVillages().map((v) => ({
      slug: v.slug,
      partyTitle: v.partyTitle,
      partySubtitle: v.partySubtitle,
      guestCount: v.guestCount,
      districtCount: v.districtCount,
    })),
    defaultSlug: store.DEFAULT_SLUG,
  });
});

app.post('/api/villages', villageCreateLimiter, (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Give your family’s holiday world a name!' });

  const giftCode = String(req.body?.giftCode || '').trim();
  const existingForCode = store
    .listVillages()
    .filter((v) => String(v.giftCodeUsed || '').toUpperCase() === giftCode.toUpperCase()).length;
  const codeCheck = giftPass.checkCodeRedemption(giftCode, existingForCode);
  if (!codeCheck.allowed) {
    return res.status(codeCheck.status || 403).json({
      error: codeCheck.error,
      needsGiftCode: Boolean(codeCheck.needsGiftCode),
      codeLimitReached: Boolean(codeCheck.codeLimitReached),
      contactUrl: codeCheck.contactUrl || giftPass.ALCHEMY_CONTACT_URL,
    });
  }

  if (giftPass.getTodaySpendUsd() >= giftPass.DAILY_SPEND_CAP_USD) {
    return res.status(429).json({
      error: '🎄 Santa’s Workshop reached today’s holiday capacity! Please try unwrapping your gift tomorrow morning.',
      dailyCapReached: true,
    });
  }

  const subtitle = String(req.body?.subtitle || 'Interactive Family Holiday World • 2026').trim();
  const email = String(req.body?.email || '').trim().slice(0, 120);
  const village = store.createVillage({
    name,
    subtitle,
    slug: req.body?.slug,
    email,
    giftCode: codeCheck.config.code,
    tier: codeCheck.config.tier,
    ensureUnique: true,
    addRandomSuffix: true,
  });
  const base = getBaseUrl(req);
  res.status(201).json({
    village,
    giftPass: giftPass.getGiftPassSummary(village),
    tvUrl: `${base}/v/${village.slug}`,
    feudUrl: `${base}/v/${village.slug}/feud`,
    joinUrl: `${base}/v/${village.slug}/join`,
    bookUrl: `${base}/v/${village.slug}/book`,
    keepsakeUrl: `${base}/v/${village.slug}/book`,
    qrUrl: `${base}/api/qr?village=${encodeURIComponent(village.slug)}`,
  });
});

// Global Village-Scope Guard for all remaining /api/* routes:
// Prevents unauthenticated auto-creation of arbitrary villages & isolates custom landing hosts!
const STANDALONE_API_PATHS = new Set(['/tts/announce', '/santa/session', '/santa/see', '/host/ai-key']);
app.use('/api', (req, res, next) => {
  if (STANDALONE_API_PATHS.has(req.path)) return next();
  const rawSlug = req.query.village || req.body?.village || '';
  const access = checkVillageAccess(req, rawSlug, { explicitRequiredOnGiftHost: true });
  if (!access.ok) {
    return res.status(access.status || 404).json({ error: access.error });
  }
  req.verifiedSlug = access.slug;
  return next();
});

// Per-IP Rate Limits on AI & Voice Generation Routes
app.use('/api/tts/announce', aiChatLimiter);
app.use('/api/santa/session', santaSessionLimiter);
app.use('/api/santa/see', aiChatLimiter);
app.use('/api/santa/ask', aiChatLimiter);
app.use('/api/santa/voice-ask', aiChatLimiter);
app.use('/api/feud/custom-question', aiChatLimiter);
app.post('/api/characters', aiForgeLimiter);
app.post('/api/characters/:id/style', aiForgeLimiter);
app.post('/api/characters/:id/outfit', aiForgeLimiter);
app.post('/api/characters/:id/social-reel', aiForgeLimiter);
app.post('/api/characters/:id/talking-video', aiForgeLimiter);
app.post('/api/characters/:id/ai-voice-talk', aiForgeLimiter);
app.post('/api/characters/:id/living-video', aiForgeLimiter);
app.post('/api/characters/:id/model-3d', aiForgeLimiter);
app.post('/api/districts/expand', aiForgeLimiter);
app.post('/api/village/poster', aiForgeLimiter);
app.post('/api/village/poster/:posterId/video', aiForgeLimiter);

// Full Village State + Dynamic Districts + Pet & Person Catalog + Live Holiday Feud State + Gift Pass
app.get('/api/state', (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const baseUrl = getBaseUrl(req);
  const isDefault = slug === store.DEFAULT_SLUG;

  res.json({
    state: village,
    feud: feud.getPublicState(slug),
    ai: getAiStatus(),
    giftPass: giftPass.getGiftPassSummary(village),
    tvUrl: isDefault ? baseUrl : `${baseUrl}/v/${slug}`,
    feudUrl: isDefault ? `${baseUrl}/feud` : `${baseUrl}/v/${slug}/feud`,
    joinUrl: isDefault ? `${baseUrl}/join` : `${baseUrl}/v/${slug}/join`,
    bookUrl: isDefault ? `${baseUrl}/book` : `${baseUrl}/v/${slug}/book`,
    keepsakeUrl: isDefault ? `${baseUrl}/book` : `${baseUrl}/v/${slug}/book`,
    catalog: {
      outfits: catalog.OUTFITS,
      petOutfits: catalog.PET_OUTFITS,
      props: catalog.PROPS,
      petProps: catalog.PET_PROPS,
      styles: catalog.STYLES,
      reelVibes: catalog.REEL_VIBES,
      aiVoices: elevenlabs.AI_VOICES,
      districts: catalog.getDistrictsForVillage(village),
      zones: catalog.getAllZonesForVillage(village),
      phrases: catalog.QUICK_PHRASES,
      petPhrases: catalog.PET_PHRASES,
      voicePrompts: catalog.VOICE_PROMPTS,
      feudCategories: feudQuestions.CATEGORIES,
    },
  });
});

// Live QR Code SVG (supports ?tab=feud to jump phones straight into Holiday Feud!)
app.get('/api/qr', async (req, res) => {
  try {
    const slug = resolveSlug(req);
    const baseUrl = getBaseUrl(req);
    const tab = req.query.tab === 'feud' ? '?tab=feud' : '';
    const joinUrl =
      (slug === store.DEFAULT_SLUG ? `${baseUrl}/join` : `${baseUrl}/v/${slug}/join`) + tab;
    const svg = await QRCode.toString(joinUrl, {
      type: 'svg',
      margin: 1,
      width: 240,
      color: { dark: '#231812', light: '#FFF7E8' },
    });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Cache-Control', 'no-cache');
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

    try {
      const subjectType = req.body.subjectType === 'pet' ? 'pet' : 'person';
      const name =
        String(req.body.name || (subjectType === 'pet' ? 'Good Pup' : 'Holiday Friend')).trim().slice(0, 28) ||
        'Holiday Friend';
      const tagline = String(req.body.tagline || '').trim().slice(0, 48);
      const customNotes = String(req.body.customNotes || '').trim().slice(0, 120);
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
      if (!enforceGiftQuota(res, village, 'characters')) return;

      const id = uuidv4().slice(0, 10);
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

      // Stage 1: Forge real full-body RGBA Rankin/Bass x Frosty Character (2K Master + HD Stage Sprite)!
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

      const pos = catalog.pickPositionInZone(zone, village, village.characters);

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

      const character = {
        id,
        subjectType,
        name,
        tagline,
        customNotes,
        styleId,
        outfitId,
        propId,
        refPhotoUrls,
        guestVideoUrl,
        voiceAudioUrl,
        baseHeroUrl: heroUrl,
        heroUrl,
        hiResHeroUrl: hiResHeroUrl || heroUrl,
        frames: heroUrl ? { idle: heroUrl } : null,
        wardrobe,
        livingVideoUrl: null,
        livingVideoStatus: voiceFile && heroPngBuf ? 'generating' : 'idle',
        talkingVideoUrl: null,
        talkingVideoStatus: voiceFile && heroPngBuf ? 'generating' : 'idle',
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

      const canAutoTalk = Boolean(heroPngBuf && voiceFile && engine.getEngineStatus().falEnabled && giftPass.checkQuota(village, 'videos').allowed);
      if (!canAutoTalk) {
        character.livingVideoStatus = 'idle';
        character.talkingVideoStatus = 'idle';
      }

      store.addCharacter(slug, character);
      store.recordGiftUsage(slug, 'characters');
      const latestVillage = store.getVillage(slug);
      broadcastToVillage(slug, { type: 'character:added', character });

      res.status(201).json({ character, giftPass: giftPass.getGiftPassSummary(latestVillage) });

      // Background Stage 2: 4-Pose Animated Action Sprite Sheet!
      if (heroPngBuf && engine.getEngineStatus().falEnabled) {
        generateSpriteSheetInBackground({ slug, charId: id, subjectType, outfitId, heroPngBuf, heroFalUrl, styleId });
      }

      // Background Stage 3 (if they recorded their voice/bark right in Studio!): Talking Lip-Sync Movie!
      if (canAutoTalk) {
        generateTalkingVideoInBackground({
          slug,
          charId: id,
          subjectType,
          styleId,
          heroPngBuf,
          audioBuf: voiceFile.buffer,
          audioMime: voiceFile.mimetype || 'audio/wav',
        });
      }
    } catch (err) {
      console.error('Character creation error:', err);
      res.status(500).json({ error: err.message || 'Could not sculpt your character — try again!' });
    }
  }
);

async function generateSpriteSheetInBackground({ slug, charId, subjectType, outfitId, heroPngBuf, heroFalUrl, styleId }) {
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  const sheetStamp = Date.now().toString(36);
  try {
    const { frames } = await engine.forgeActionSpriteSheet({
      heroBuffer: heroPngBuf,
      heroFalUrl,
      subjectType,
      styleId,
    });

    const frameUrls = {};
    for (const [poseKey, buf] of Object.entries(frames)) {
      const fname = `pose-${charId}-${styleId}-${outfitId}-${sheetStamp}-${poseKey}.png`;
      fs.writeFileSync(path.join(uploads, fname), buf);
      frameUrls[poseKey] = `${mediaPrefix}/${fname}`;
    }

    const current = store.getCharacter(slug, charId);
    if (!current) return;

    const wardrobe = { ...(current.wardrobe || {}) };
    const styleKey = `${styleId}__${outfitId}`;
    const fullKey = `${styleId}__${outfitId}__${current.propId || 'auto'}`;
    const updatedEntry = {
      ...(wardrobe[styleKey] || wardrobe[outfitId] || { styleId, outfitId, heroUrl: current.heroUrl }),
      frames: frameUrls,
      sheetStatus: 'ready',
    };
    wardrobe[styleKey] = updatedEntry;
    wardrobe[fullKey] = updatedEntry;
    if ((current.styleId || 'mix') === styleId) {
      wardrobe[outfitId] = updatedEntry;
    }

    const patch = { wardrobe };
    if (current.outfitId === outfitId && (current.styleId || 'mix') === styleId) {
      patch.frames = frameUrls;
      patch.sheetStatus = 'ready';
    }

    const updated = store.updateCharacter(slug, charId, patch);
    broadcastToVillage(slug, { type: 'character:updated', character: updated, sheetReady: true });
  } catch (err) {
    console.error(`Sprite sheet failed for ${charId}:`, err.message);
    const current = store.getCharacter(slug, charId);
    if (current && (current.styleId || 'mix') === styleId && current.outfitId === outfitId) {
      const updated = store.updateCharacter(slug, charId, { sheetStatus: 'error' });
      broadcastToVillage(slug, { type: 'character:updated', character: updated });
    }
  }
}

async function generateTalkingVideoInBackground({ slug, charId, subjectType, styleId = 'mix', heroPngBuf, audioBuf, audioMime }) {
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  try {
    const { mp4Buf } = await engine.forgeTalkingVideo({
      heroBuffer: heroPngBuf,
      audioBuffer: audioBuf,
      audioMime,
      subjectType,
      styleId,
    });
    const vName = `talking-${charId}-${Date.now().toString(36)}.mp4`;
    fs.writeFileSync(path.join(uploads, vName), mp4Buf);
    const talkingVideoUrl = `${mediaPrefix}/${vName}`;

    const updated = store.updateCharacter(slug, charId, {
      talkingVideoUrl,
      talkingVideoStatus: 'ready',
      livingVideoUrl: talkingVideoUrl,
      livingVideoStatus: 'ready',
    });
    if (updated) {
      store.recordGiftUsage(slug, 'videos');
    broadcastToVillage(slug, { type: 'character:updated', character: updated, videoReady: true, premiereVideo: true });
    }
  } catch (err) {
    console.error(`Talking lip-sync failed for ${charId}:`, err.message);
    const failed = store.updateCharacter(slug, charId, { talkingVideoStatus: 'error', livingVideoStatus: 'idle' });
    if (failed) broadcastToVillage(slug, { type: 'character:updated', character: failed });
  }
}

// ONE-TAP SWITCH ART STYLE OR RE-ROLL FRESH LOOK (Zero re-upload — always love your character!)
app.post('/api/characters/:id/style', async (req, res) => {
  const slug = resolveSlug(req);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;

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

    // Instant switch if we already sculpted this exact style + outfit (unless user explicitly tapped Re-Roll!)
    const cached = !forceReroll && (char.wardrobe?.[cacheKey] || char.wardrobe?.[styleKey]);
    if (cached && cached.heroUrl) {
      const updated = store.updateCharacter(slug, char.id, {
        styleId,
        baseHeroUrl: cached.heroUrl,
        heroUrl: cached.heroUrl,
        frames: cached.frames || { idle: cached.heroUrl },
        sheetStatus: cached.sheetStatus || 'ready',
      });
      broadcastToVillage(slug, { type: 'character:updated', character: updated, styleChanged: true, styleName: styleObj.name });
      return res.json({ character: updated, cached: true });
    }
    if (!enforceGiftQuota(res, store.getVillage(slug), 'remixes')) return;

    const refPhotoBuffers = [];
    for (const u of (char.refPhotoUrls || []).slice(0, 3)) {
      const p = path.join(uploads, path.basename(u));
      if (fs.existsSync(p)) refPhotoBuffers.push(fs.readFileSync(p));
    }
    if (!refPhotoBuffers.length && char.heroUrl) {
      const hp = path.join(uploads, path.basename(char.heroUrl));
      if (fs.existsSync(hp)) refPhotoBuffers.push(fs.readFileSync(hp));
    }
    if (!refPhotoBuffers.length) {
      return res.status(400).json({ error: 'Original reference photos not found for re-styling' });
    }

    // Notice: NO baseHeroBuf lock when switching art styles or re-rolling so the new art style shines 100%!
    const forged = await engine.forgeHeroCharacter({
      refPhotoBuffers,
      baseHeroBuf: null,
      subjectType,
      outfitId,
      propId,
      styleId,
      customNotes: char.customNotes || '',
    });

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

    const wardrobe = { ...(char.wardrobe || {}) };
    const entry = { styleId, outfitId, propId, heroUrl, hiResHeroUrl, frames: { idle: heroUrl }, sheetStatus: 'generating' };
    wardrobe[cacheKey] = entry;
    wardrobe[styleKey] = entry;
    wardrobe[outfitId] = entry;

    const updated = store.updateCharacter(slug, char.id, {
      styleId,
      baseHeroUrl: heroUrl,
      heroUrl,
      hiResHeroUrl,
      frames: { idle: heroUrl },
      wardrobe,
      sheetStatus: 'generating',
    });

    store.recordGiftUsage(slug, 'remixes');
    broadcastToVillage(slug, { type: 'character:updated', character: updated, styleChanged: true, styleName: styleObj.name });
    res.json({ character: updated, cached: false, giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)) });

    generateSpriteSheetInBackground({
      slug,
      charId: char.id,
      subjectType,
      outfitId,
      heroPngBuf: forged.normalizedPng,
      heroFalUrl: forged.falUrl,
      styleId,
    });
  } catch (err) {
    console.error('Style switch / remix error:', err);
    res.status(500).json({ error: err.message || 'Could not switch character style' });
  }
});

// TRUE WARDROBE CHANGE (Person OR Pet, respects active art style!)
app.post('/api/characters/:id/outfit', async (req, res) => {
  const slug = resolveSlug(req);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;

  try {
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });

    const subjectType = char.subjectType || 'person';
    const styleId = char.styleId || 'mix';
    const outfitId = catalog.getOutfit(req.body.outfitId || char.outfitId, subjectType).id;
    const propId = req.body.propId !== undefined ? catalog.getProp(req.body.propId, subjectType).id : char.propId;
    const hasCustomNotes = req.body.customNotes !== undefined;
    const customNotes = hasCustomNotes
      ? String(req.body.customNotes || '').trim().slice(0, 160)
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
      const updated = store.updateCharacter(slug, char.id, {
        outfitId,
        propId,
        heroUrl: existingLook.heroUrl,
        hiResHeroUrl: existingLook.hiResHeroUrl || existingLook.heroUrl,
        frames: existingLook.frames || { idle: existingLook.heroUrl },
        sheetStatus: existingLook.sheetStatus || 'ready',
      });
      broadcastToVillage(slug, { type: 'character:updated', character: updated, outfitChanged: true });
      return res.json({ character: updated, cached: true });
    }
    if (!enforceGiftQuota(res, store.getVillage(slug), 'remixes')) return;

    const refPhotoBuffers = [];
    for (const u of (char.refPhotoUrls || []).slice(0, 3)) {
      const p = path.join(uploads, path.basename(u));
      if (fs.existsSync(p)) refPhotoBuffers.push(fs.readFileSync(p));
    }
    let baseHeroBuf = null;
    // Skip old hero lock when explicitly changing custom wardrobe details (e.g. removing hat, switching to jeans & sneakers!)
    if (!notesChanged && !req.body.force && char.baseHeroUrl) {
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

    const wardrobe = { ...(char.wardrobe || {}) };
    const entry = { styleId, outfitId, propId, heroUrl, hiResHeroUrl, frames: { idle: heroUrl }, sheetStatus: 'generating' };
    wardrobe[cacheKey] = entry;
    wardrobe[styleKey] = entry;
    wardrobe[outfitId] = entry;

    const patch = {
      outfitId,
      propId,
      customNotes,
      heroUrl,
      hiResHeroUrl,
      frames: { idle: heroUrl },
      wardrobe,
      sheetStatus: 'generating',
    };
    if (notesChanged || req.body.force) patch.baseHeroUrl = heroUrl;

    const updated = store.updateCharacter(slug, char.id, patch);

    store.recordGiftUsage(slug, 'remixes');
    broadcastToVillage(slug, { type: 'character:updated', character: updated, outfitChanged: true });
    res.json({ character: updated, cached: false, giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)) });

    generateSpriteSheetInBackground({
      slug,
      charId: char.id,
      subjectType,
      outfitId,
      heroPngBuf: forged.normalizedPng,
      heroFalUrl: forged.falUrl,
      styleId,
    });
  } catch (err) {
    console.error('Outfit swap error:', err);
    res.status(500).json({ error: err.message || 'Could not change outfit' });
  }
});

// NATIVE 9:16 VERTICAL TIKTOK / INSTAGRAM REELS / STORIES VIDEO CREATOR!
app.post('/api/characters/:id/social-reel', upload.single('audio'), async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;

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
      return res.status(400).json({ error: 'Record a quick 5-second voice greeting or dog bark first for a Talking Story Reel!' });
    }
    if (!enforceGiftQuota(res, village, 'videos')) return;

    store.updateCharacter(slug, char.id, { voiceAudioUrl, socialReelStatus: 'generating' });
    broadcastToVillage(slug, { type: 'character:updated', character: store.getCharacter(slug, char.id) });

    // Pick backdrop (Cozy Hearth Macro & Artisan Woodcarving default to cozy gingerbread hearth)
    const defaultSceneName =
      vibe.id === 'talking-story' && (char.styleId || 'mix') === 'artisan-woodcraft'
        ? 'interior'
        : vibe.backdrop || 'nashville';
    let backdropPath = path.join(__dirname, 'public', 'assets', 'scenes', `${defaultSceneName}.jpg`);
    const districts = catalog.getDistrictsForVillage(village);
    const charDistrict = districts.find((d) => d.id === char.districtId);
    if (vibe.id !== 'hearth-closeup' && charDistrict && !charDistrict.builtin && charDistrict.image.startsWith(`/media/${slug}/`)) {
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
    });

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

    store.recordGiftUsage(slug, 'videos');
    broadcastToVillage(slug, { type: 'character:updated', character: updated, reelReady: true });
    res.status(201).json({ character: updated, reel, giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)) });
  } catch (err) {
    console.error('Social reel error:', err);
    const failed = store.updateCharacter(slug, req.params.id, { socialReelStatus: 'error' });
    if (failed) broadcastToVillage(slug, { type: 'character:updated', character: failed });
    res.status(500).json({ error: err.message || 'Could not generate 9:16 social reel' });
  }
});

// TALKING / BARKING CLAYMATION LIP-SYNC ENDPOINT (Record Voice Anytime!)
app.post('/api/characters/:id/talking-video', upload.single('audio'), async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;

  try {
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    if (!char.heroUrl) return res.status(400).json({ error: 'Character not sculpted yet' });
    if (!req.file) return res.status(400).json({ error: 'Please record a voice greeting first!' });
    if (!enforceGiftQuota(res, village, 'videos')) return;

    const heroPath = path.join(uploads, path.basename(char.heroUrl));
    if (!fs.existsSync(heroPath)) return res.status(404).json({ error: 'Character file missing' });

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
    });

    const vName = `talking-${char.id}-${Date.now().toString(36)}.mp4`;
    fs.writeFileSync(path.join(uploads, vName), mp4Buf);
    const talkingVideoUrl = `${mediaPrefix}/${vName}`;

    const updated = store.updateCharacter(slug, char.id, {
      talkingVideoUrl,
      talkingVideoStatus: 'ready',
      livingVideoUrl: talkingVideoUrl,
      livingVideoStatus: 'ready',
    });

    store.recordGiftUsage(slug, 'videos');
    broadcastToVillage(slug, { type: 'character:updated', character: updated, videoReady: true, premiereVideo: true });
    res.json({ character: updated, giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)) });
  } catch (err) {
    console.error('Talking lip-sync error:', err);
    const failed = store.updateCharacter(slug, req.params.id, { talkingVideoStatus: 'error', livingVideoStatus: 'idle' });
    if (failed) broadcastToVillage(slug, { type: 'character:updated', character: failed });
    res.status(500).json({ error: err.message || 'Could not generate talking video' });
  }
});

// LIVE ELEVENLABS SANTA WELCOME ANNOUNCER (Streams crisp MP3 for the Big TV!)
app.post('/api/tts/announce', async (req, res) => {
  try {
    if (!elevenlabs.isEnabled()) {
      return res.status(503).json({ error: 'ElevenLabs voice announcer is not configured yet' });
    }
    const text = String(req.body?.text || '').trim().slice(0, 260);
    if (!text) return res.status(400).json({ error: 'Announcement text is required' });
    const voiceKey = String(req.body?.voiceKey || 'santa');
    const mp3Buf = await elevenlabs.synthesizeSpeechMp3({ text, voiceKey });
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(mp3Buf);
  } catch (err) {
    console.error('TTS announce error:', err.message);
    res.status(500).json({ error: err.message || 'Could not synthesize announcement' });
  }
});

// LIVE REAL-TIME CONVERSATIONAL SANTA VOICE (ElevenLabs ConvAI WebRTC + Gemini 3.8 Flash!)
app.post('/api/santa/session', async (_req, res) => {
  try {
    if (!elevenlabs.isEnabled()) {
      return res.status(503).json({ error: 'ElevenLabs Live Voice is not configured on this server yet' });
    }
    const creds = await elevenlabs.getSantaSessionCredentials();
    res.json(creds);
  } catch (err) {
    console.error('Santa session error:', err.message);
    res.status(500).json({ error: err.message || 'Could not start Talk to Santa voice session' });
  }
});

// OPTIONAL LIVE MONITOR WEBCAM VISION FOR SANTA (Gemini 3.8 Flash — zero frames saved!)
app.post('/api/santa/see', async (req, res) => {
  try {
    const imageBase64 = req.body?.imageBase64;
    if (!imageBase64) return res.status(400).json({ error: 'Webcam frame is required' });
    const description = await elevenlabs.analyzeWebcamFrameWithGemini({
      imageBase64,
      question: req.body?.question || '',
    });
    res.json({ description });
  } catch (err) {
    console.error('Santa Vision error:', err.message);
    res.status(500).json({ error: err.message || 'Santa could not peek through the webcam right now' });
  }
});

// INTERACTIVE "ASK SANTA" APP CONCIERGE GUIDE (Phone, Picture Book & TV!)
app.post('/api/santa/ask', async (req, res) => {
  try {
    const slug = resolveSlug(req);
    const village = store.getVillage(slug);
    const question = String(req.body?.question || '').trim().slice(0, 400);
    const result = await elevenlabs.askSantaConcierge({
      question,
      page: String(req.body?.page || 'join').slice(0, 24),
      activeTab: String(req.body?.activeTab || '').slice(0, 24),
      characterName: String(req.body?.characterName || '').slice(0, 40),
      partyTitle: village.partyTitle || 'Holiday World',
      castCount: (village.characters || []).length,
      postersCount: (village.posters || []).length,
      memoriesCount: (village.memories || []).length,
    });
    res.json({ ...result, voiceEnabled: elevenlabs.isEnabled() });
  } catch (err) {
    console.error('Ask Santa error:', err.message);
    res.status(500).json({ error: err.message || 'Santa is checking on the reindeer — try again!' });
  }
});

// TAP-TO-TALK VOICE FALLBACK FOR "ASK SANTA" (Works on every phone/browser!)
app.post('/api/santa/voice-ask', upload.single('audio'), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer?.length) {
      return res.status(400).json({ error: 'No voice clip received — tap the mic and ask Santa a question!' });
    }
    const slug = resolveSlug(req);
    const village = store.getVillage(slug);
    const transcript = await elevenlabs.transcribeSantaAudioWithGemini({
      audioBuf: req.file.buffer,
      mimeType: req.file.mimetype || 'audio/webm',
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
    });
    res.json({ transcript, ...result, voiceEnabled: elevenlabs.isEnabled() });
  } catch (err) {
    console.error('Ask Santa voice error:', err.message);
    res.status(500).json({ error: err.message || 'Santa could not hear that — try again!' });
  }
});

// FULL POST-PARTY PRODUCTION ASSET MANIFEST (All original photos, sculptures, poses, reels & audio!)
app.get('/api/village/export', (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const baseUrl = getBaseUrl(req);
  const abs = (u) => (!u ? null : /^https?:\/\//i.test(u) ? u : `${baseUrl}${u.startsWith('/') ? u : '/' + u}`);

  const manifest = {
    exportedAt: new Date().toISOString(),
    village: {
      slug: village.slug,
      partyTitle: village.partyTitle,
      partySubtitle: village.partySubtitle,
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
      return {
        id: c.id,
        name: c.name,
        subjectType: c.subjectType || 'person',
        styleId: c.styleId,
        outfitId: c.outfitId,
        propId: c.propId,
        customNotes: c.customNotes || '',
        zone: c.zone,
        districtId: c.districtId,
        refPhotoUrls: (c.refPhotoUrls || []).map(abs),
        guestVideoUrl: abs(c.guestVideoUrl),
        voiceAudioUrl: abs(c.voiceAudioUrl),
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
    }),
    posters: (village.posters || []).map((p) => ({ ...p, url: abs(p.url), videoUrl: abs(p.videoUrl) })),
    memories: (village.memories || []).map((m) => ({ ...m, url: abs(m.url) })),
    customDistricts: (village.customDistricts || []).map((d) => ({ ...d, image: abs(d.image) })),
    feudWinners: village.feudWinners || [],
    feudStats: village.feudStats || null,
  };

  if (req.query.download === '1') {
    res.setHeader('Content-Disposition', `attachment; filename="${slug}-party-assets.json"`);
  }
  res.json(manifest);
});

// TYPE-TO-TALK ELEVENLABS AI CHARACTER / DOG VOICE -> 9:16 REEL OR 16:9 TV PREMIERE!
app.post('/api/characters/:id/ai-voice-talk', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;
  const format = req.body?.format === 'tv' ? 'tv' : 'reel';

  try {
    if (!elevenlabs.isEnabled()) {
      return res.status(503).json({ error: 'ElevenLabs AI Voices are not configured on this server yet' });
    }
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    if (!char.heroUrl) return res.status(400).json({ error: 'Character not sculpted yet' });
    if (!enforceGiftQuota(res, village, 'videos')) return;

    const hiPath = char.hiResHeroUrl ? path.join(uploads, path.basename(char.hiResHeroUrl)) : null;
    const heroPath = hiPath && fs.existsSync(hiPath) ? hiPath : path.join(uploads, path.basename(char.heroUrl));
    if (!fs.existsSync(heroPath)) return res.status(404).json({ error: 'Character image file missing' });

    const text = String(req.body?.text || '').trim().slice(0, 220);
    if (!text) return res.status(400).json({ error: 'Type a holiday line for your character to say!' });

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
      });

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
      store.recordGiftUsage(slug, 'videos');
      broadcastToVillage(slug, { type: 'character:updated', character: updated, videoReady: true, premiereVideo: true });
      return res.json({ character: updated, voice, giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)) });
    }

    // Default: Vertical 9:16 TikTok / Instagram AI Talking Reel!
    const defaultSceneName = (char.styleId || 'mix') === 'artisan-woodcraft' ? 'interior' : 'nashville';
    let backdropPath = path.join(__dirname, 'public', 'assets', 'scenes', `${defaultSceneName}.jpg`);
    const districts = catalog.getDistrictsForVillage(village);
    const charDistrict = districts.find((d) => d.id === char.districtId);
    if ((char.styleId || 'mix') !== 'artisan-woodcraft' && charDistrict && !charDistrict.builtin && charDistrict.image.startsWith(`/media/${slug}/`)) {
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
    });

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
    store.recordGiftUsage(slug, 'videos');
    broadcastToVillage(slug, { type: 'character:updated', character: updated, reelReady: true });
    res.status(201).json({ character: updated, reel, voice, giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)) });
  } catch (err) {
    console.error('AI voice talk error:', err);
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

  try {
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    if (!char.heroUrl) return res.status(400).json({ error: 'Character figurine not forged yet' });
    if (!enforceGiftQuota(res, village, 'videos')) return;

    const hiPath = char.hiResHeroUrl ? path.join(uploads, path.basename(char.hiResHeroUrl)) : null;
    const heroPath = hiPath && fs.existsSync(hiPath) ? hiPath : path.join(uploads, path.basename(char.heroUrl));
    if (!fs.existsSync(heroPath)) return res.status(404).json({ error: 'Character image file missing' });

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

    const vName = `living-${char.id}-${Date.now().toString(36)}.mp4`;
    fs.writeFileSync(path.join(uploads, vName), mp4Buf);
    const livingVideoUrl = `${mediaPrefix}/${vName}`;

    const updated = store.updateCharacter(slug, char.id, { livingVideoUrl, livingVideoStatus: 'ready' });
    store.recordGiftUsage(slug, 'videos');
    broadcastToVillage(slug, { type: 'character:updated', character: updated, videoReady: true, premiereVideo: true });
    res.json({ character: updated, giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)) });
  } catch (err) {
    console.error('Living video error:', err);
    const failed = store.updateCharacter(slug, req.params.id, { livingVideoStatus: 'error' });
    if (failed) broadcastToVillage(slug, { type: 'character:updated', character: failed });
    res.status(500).json({ error: err.message || 'Could not generate living video' });
  }
});

// 360° 3D CLAYMATION FIGURINE (.glb)
app.post('/api/characters/:id/model-3d', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;

  try {
    const char = store.getCharacter(slug, req.params.id);
    if (!char) return res.status(404).json({ error: 'Character not found' });
    if (!char.heroUrl) return res.status(400).json({ error: 'Character figurine not forged yet' });
    if (!enforceGiftQuota(res, village, 'models3d')) return;

    const hiPath = char.hiResHeroUrl ? path.join(uploads, path.basename(char.hiResHeroUrl)) : null;
    const heroPath = hiPath && fs.existsSync(hiPath) ? hiPath : path.join(uploads, path.basename(char.heroUrl));
    if (!fs.existsSync(heroPath)) return res.status(404).json({ error: 'Character image file missing' });

    store.updateCharacter(slug, char.id, { model3dStatus: 'generating' });
    broadcastToVillage(slug, { type: 'character:updated', character: store.getCharacter(slug, char.id) });

    const { glbBuf } = await engine.forge3dModel({ heroBuffer: fs.readFileSync(heroPath) });
    const gName = `toy3d-${char.id}-${Date.now().toString(36)}.glb`;
    fs.writeFileSync(path.join(uploads, gName), glbBuf);
    const model3dUrl = `${mediaPrefix}/${gName}`;

    const updated = store.updateCharacter(slug, char.id, { model3dUrl, model3dStatus: 'ready' });
    store.recordGiftUsage(slug, 'models3d');
    broadcastToVillage(slug, { type: 'character:updated', character: updated, model3dReady: true });
    res.json({ character: updated, giftPass: giftPass.getGiftPassSummary(store.getVillage(slug)) });
  } catch (err) {
    console.error('3D model error:', err);
    const failed = store.updateCharacter(slug, req.params.id, { model3dStatus: 'error' });
    if (failed) broadcastToVillage(slug, { type: 'character:updated', character: failed });
    res.status(500).json({ error: err.message || 'Could not sculpt 3D figurine' });
  }
});

/**
 * INFINITE EXPANDING WORLD: Generate a brand-new matching 1960s holiday panoramic district!
 */
app.post('/api/districts/expand', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;

  try {
    if (!enforceGiftQuota(res, village, 'districts')) return;
    const title = String(req.body?.title || '').trim().slice(0, 32);
    const userPrompt = String(req.body?.prompt || title).trim().slice(0, 220);
    const emoji = String(req.body?.emoji || '✨').trim().slice(0, 4) || '✨';
    if (!title) return res.status(400).json({ error: 'Give your new holiday district a name!' });

    const { jpgBuf } = await engine.forgeCustomDistrict({ title, userPrompt });
    const id = `custom-${uuidv4().slice(0, 6)}`;
    const fname = `district-${id}.jpg`;
    fs.writeFileSync(path.join(uploads, fname), jpgBuf);

    const newIndex = catalog.getDistrictsForVillage(village).length;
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
    store.recordGiftUsage(slug, 'districts');
    const updatedState = store.getVillage(slug);
    const districts = catalog.getDistrictsForVillage(updatedState);
    const zones = catalog.getAllZonesForVillage(updatedState);

    broadcastToVillage(slug, { type: 'district:added', district, state: updatedState, districts, zones });
    res.status(201).json({ district, districts, zones, giftPass: giftPass.getGiftPassSummary(updatedState) });
  } catch (err) {
    console.error('Expand world error:', err);
    res.status(500).json({ error: err.message || 'Could not generate new district' });
  }
});

/**
 * AI FAMILY & GROUP SCENE / CHRISTMAS MOVIE POSTER: Paint selected family/friends together in one seamless 2K scene!
 */
app.post('/api/village/poster', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;

  try {
    if (!enforceGiftQuota(res, village, 'posters')) return;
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

    const rawDist = req.body?.districtIndex;
    const districts = catalog.getDistrictsForVillage(village);
    let chosenDistrict = districts[Number(rawDist)] || districts[0];
    let backdropPath = path.join(__dirname, 'public', 'assets', 'scenes', 'village.jpg');
    let districtName = chosenDistrict?.name || 'Gingerbread Lane';

    if (rawDist === 'interior') {
      backdropPath = path.join(__dirname, 'public', 'assets', 'scenes', 'interior.jpg');
      districtName = 'Cozy Gingerbread Hearth';
    } else if (chosenDistrict?.image?.startsWith('/assets/')) {
      backdropPath = path.join(__dirname, 'public', chosenDistrict.image);
    } else if (chosenDistrict?.image?.startsWith(`/media/${slug}/`)) {
      backdropPath = path.join(uploads, path.basename(chosenDistrict.image));
    }

    const scenePrompt = String(req.body?.scenePrompt || '').trim().slice(0, 220);
    const customTitle = String(req.body?.title || '').trim().slice(0, 70);
    const hideText = Boolean(req.body?.hideText);
    const styleMode = ['match', 'woodcraft', 'pixar', 'vintage'].includes(req.body?.styleMode)
      ? req.body.styleMode
      : 'match';

    const { jpgBuf } = await engine.forgeGroupPoster({
      partyTitle: village.partyTitle,
      partySubtitle: village.partySubtitle,
      characterEntries,
      backdropPath,
      scenePrompt,
      customTitle,
      hideText,
      styleMode,
    });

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
    store.recordGiftUsage(slug, 'posters');
    const updatedState = store.getVillage(slug);
    broadcastToVillage(slug, { type: 'poster:created', poster, state: updatedState });
    res.status(201).json({ poster, giftPass: giftPass.getGiftPassSummary(updatedState) });
  } catch (err) {
    console.error('Group poster error:', err);
    res.status(500).json({ error: err.message || 'Could not paint Family Scene' });
  }
});

/**
 * ANIMATE ANY FAMILY GROUP SCENE INTO A 1080P FULL HD MOVIE WITH SOUND (MiniMax H3 Max!)
 */
app.post('/api/village/poster/:posterId/video', async (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const { uploads } = store.getVillageDir(slug);
  const mediaPrefix = `/media/${slug}`;

  try {
    const poster = (village.posters || []).find((p) => p.id === req.params.posterId);
    if (!poster) return res.status(404).json({ error: 'Family scene not found' });
    if (poster.videoUrl && !req.body?.force) {
      return res.json({ poster, cached: true });
    }
    if (!enforceGiftQuota(res, village, 'groupMovies')) return;

    const imgPath = path.join(uploads, path.basename(poster.url));
    if (!fs.existsSync(imgPath)) {
      return res.status(404).json({ error: 'Poster image file not found on disk' });
    }

    store.updatePoster(slug, poster.id, { videoStatus: 'generating' });
    const posterBuffer = fs.readFileSync(imgPath);
    const { mp4Buf } = await engine.forgeGroupVideo({
      posterBuffer,
      castNames: poster.castNames || [],
      scenePrompt: String(req.body?.motionPrompt || poster.scenePrompt || '').trim().slice(0, 220),
      districtName: poster.districtName || 'North Pole Nashville',
    });

    const vname = `group-movie-${poster.id}.mp4`;
    fs.writeFileSync(path.join(uploads, vname), mp4Buf);
    const updatedPoster = store.updatePoster(slug, poster.id, {
      videoUrl: `${mediaPrefix}/${vname}`,
      videoStatus: 'ready',
    });
    store.recordGiftUsage(slug, 'groupMovies');
    const updatedState = store.getVillage(slug);
    broadcastToVillage(slug, { type: 'poster:updated', poster: updatedPoster, state: updatedState, premiereVideo: true });
    res.json({ poster: updatedPoster, giftPass: giftPass.getGiftPassSummary(updatedState) });
  } catch (err) {
    store.updatePoster(slug, req.params.posterId, { videoStatus: 'error' });
    console.error('Group movie error:', err);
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
        kind,
        url: `${mediaPrefix}/${fname}`,
        caption: caption || (files.length === 1 ? path.basename(file.originalname || '', origExt).replace(/[_-]+/g, ' ').slice(0, 90) : ''),
        author,
        createdAt: Date.now(),
      };
      store.addMemory(slug, mem);
      created.push(mem);
    }

    if (!created.length) {
      return res.status(400).json({ error: 'Please upload standard photos (JPG/PNG/WebP) or videos (MP4/MOV/WebM).' });
    }

    const updatedState = store.getVillage(slug);
    broadcastToVillage(slug, { type: 'memory:added', memories: created, state: updatedState });
    res.status(201).json({ memories: created });
  } catch (err) {
    console.error('Memory upload error:', err);
    res.status(500).json({ error: err.message || 'Could not upload party memory' });
  }
});

app.delete('/api/village/memories/:id', (req, res) => {
  const slug = resolveSlug(req);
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

// Update position, zone, name, scale
app.patch('/api/characters/:id', (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  const existing = store.getCharacter(slug, req.params.id);
  if (!existing) return res.status(404).json({ error: 'Character not found' });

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

  const updated = store.updateCharacter(slug, req.params.id, patch);
  broadcastToVillage(slug, { type: 'character:updated', character: updated });
  res.json({ character: updated });
});

app.delete('/api/characters/:id', (req, res) => {
  const slug = resolveSlug(req);
  const removed = store.removeCharacter(slug, req.params.id);
  if (!removed) return res.status(404).json({ error: 'Character not found' });
  feud.leaveTeam(slug, req.params.id);
  broadcastFeud(slug);
  broadcastToVillage(slug, { type: 'character:removed', id: req.params.id });
  res.json({ ok: true });
});

// Trigger live action (supports targetId for Targeted Snowball Showdown!)
app.post('/api/characters/:id/action', (req, res) => {
  const slug = resolveSlug(req);
  const char = store.getCharacter(slug, req.params.id);
  if (!char) return res.status(404).json({ error: 'Character not found' });

  const action = String(req.body.action || 'wave');
  const text = req.body.text ? String(req.body.text).trim().slice(0, 64) : undefined;
  const targetId = req.body.targetId ? String(req.body.targetId) : undefined;

  let snowballStats = null;
  if (action === 'snowball') {
    snowballStats = store.recordSnowball(slug, char.id, targetId);
  }

  const event = {
    type: 'character:action',
    id: char.id,
    action,
    text,
    targetId,
    snowballStats,
    at: Date.now(),
  };
  broadcastToVillage(slug, event);
  res.json({ ok: true, event });
});

// Global stage events & settings (including Santa Present Drop!)
app.post('/api/stage/event', (req, res) => {
  const slug = resolveSlug(req);
  const { event, payload = {} } = req.body || {};

  if (event === 'settings') {
    const state = store.updateStageSettings(slug, payload);
    broadcastToVillage(slug, { type: 'stage:settings', state });
    return res.json({ ok: true, state });
  }

  broadcastToVillage(slug, { type: 'stage:event', event, payload, at: Date.now() });
  res.json({ ok: true });
});

app.post('/api/host/ai-key', (req, res) => {
  const code = req.query.code || req.headers['x-admin-code'] || req.body?.adminCode || '';
  if (!giftPass.validateAdminCode(code)) {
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
// NORTH POLE NASHVILLE HOLIDAY FEUD (Teen & Adult Family Feud Game Show!)
// =========================================================================
function broadcastFeud(slug) {
  const pub = feud.getPublicState(slug);
  broadcastToVillage(slug, { type: 'feud:sync', feud: pub });
  return pub;
}

function findVillageCharacter(slug, charId) {
  if (!charId) return null;
  const village = store.getVillage(slug);
  return village.characters.find((c) => c.id === charId) || null;
}

app.get('/api/feud', (req, res) => {
  const slug = resolveSlug(req);
  res.json({ feud: feud.getPublicState(slug) });
});

app.get('/api/feud/stats', (req, res) => {
  const slug = resolveSlug(req);
  res.json({ leaderboard: store.getFeudLeaderboard(slug) });
});

app.get('/api/feud/host-sheet', (req, res) => {
  const slug = resolveSlug(req);
  res.json({ hostSheet: feud.getHostSheet(slug), feud: feud.getPublicState(slug) });
});

app.post('/api/feud/open', (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  feud.openGame(slug, village.characters);
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/close', (req, res) => {
  const slug = resolveSlug(req);
  feud.closeGame(slug);
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/reset', (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  feud.resetToLobby(slug, village.characters);
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/config', (req, res) => {
  const slug = resolveSlug(req);
  feud.updateConfig(slug, req.body || {});
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/join-team', (req, res) => {
  const slug = resolveSlug(req);
  try {
    const ch = findVillageCharacter(slug, req.body?.charId);
    if (!ch) {
      return res.status(403).json({
        error: 'Sculpt your holiday character in the Studio first to join a team & play Holiday Feud!',
      });
    }
    feud.joinTeam(slug, {
      teamId: req.body?.teamId,
      playerId: ch.id,
      name: ch.name,
      charId: ch.id,
      heroUrl: (ch.frames && ch.frames.idle) || ch.heroUrl || null,
      subjectType: ch.subjectType || 'person',
    });
    res.json({ feud: broadcastFeud(slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/rename-team', (req, res) => {
  const slug = resolveSlug(req);
  try {
    const isHostOverride = Boolean(req.body?.isHostOverride);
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
    res.json({ feud: broadcastFeud(slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/leave-team', (req, res) => {
  const slug = resolveSlug(req);
  feud.leaveTeam(slug, req.body?.charId || req.body?.playerId);
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/clear-teams', (req, res) => {
  const slug = resolveSlug(req);
  feud.clearTeams(slug);
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/auto-draft', (req, res) => {
  const slug = resolveSlug(req);
  const village = store.getVillage(slug);
  feud.autoDraftCharacters(slug, village.characters);
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/start', (req, res) => {
  const slug = resolveSlug(req);
  try {
    feud.startGame(slug, req.body || {});
    res.json({ feud: broadcastFeud(slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/next-round', (req, res) => {
  const slug = resolveSlug(req);
  try {
    const g = feud.getGame(slug);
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
    res.json({ feud: broadcastFeud(slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/tiebreaker', (req, res) => {
  const slug = resolveSlug(req);
  try {
    const g = feud.getGame(slug);
    g.statsFinalized = false;
    feud.startNextRound(slug, null, { suddenDeath: true });
    res.json({ feud: broadcastFeud(slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/skip-question', (req, res) => {
  const slug = resolveSlug(req);
  feud.skipQuestion(slug);
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/custom-question', async (req, res) => {
  const slug = resolveSlug(req);
  try {
    const topic = String(req.body?.topic || '').trim();
    const vibe = String(req.body?.vibe || 'funny teen & adult Nashville Christmas party').trim();
    const generated = await feudQuestions.generateCustomQuestionWithAI({ topic, vibe });
    feud.injectCustomQuestion(slug, generated);
    res.status(201).json({ question: generated, feud: broadcastFeud(slug) });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Could not create AI custom survey board' });
  }
});

app.post('/api/feud/buzz', (req, res) => {
  const slug = resolveSlug(req);
  try {
    const isHostOverride = Boolean(req.body?.isHostOverride);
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
      const result = feud.buzzIn(slug, {
        teamId: memberTeam.id,
        playerName: ch.name,
        charId: ch.id,
      });
      return res.json({ accepted: result.accepted, feud: broadcastFeud(slug) });
    }
    const result = feud.buzzIn(slug, {
      teamId: req.body?.teamId,
      playerName: req.body?.playerName,
      charId: ch?.id || null,
    });
    res.json({ accepted: result.accepted, feud: broadcastFeud(slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/reset-buzzer', (req, res) => {
  const slug = resolveSlug(req);
  feud.resetBuzzer(slug);
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/play-or-pass', (req, res) => {
  const slug = resolveSlug(req);
  const isHostOverride = Boolean(req.body?.isHostOverride);
  if (!isHostOverride) {
    const ch = findVillageCharacter(slug, req.body?.charId);
    if (!ch) {
      return res.status(403).json({ error: 'Only sculpted village characters can call Play or Pass!' });
    }
  }
  feud.choosePlayOrPass(slug, req.body?.decision === 'pass' ? 'pass' : 'play', req.body?.teamId || null);
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/guess', async (req, res) => {
  const slug = resolveSlug(req);
  try {
    const isHostOverride = Boolean(req.body?.isHostOverride);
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
      teamId = memberTeam.id;
      playerName = ch.name;
    }

    const result = await feud.submitGuess(slug, {
      teamId,
      playerName,
      charId: ch?.id || null,
      text: req.body?.text,
    });
    res.json({ mode: result.mode, outcome: result.outcome, feud: broadcastFeud(slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/reveal', (req, res) => {
  const slug = resolveSlug(req);
  try {
    const result = feud.revealAnswer(slug, req.body?.answerIndex, {
      actorName: req.body?.actorName || null,
      actorCharId: req.body?.charId || null,
      teamId: req.body?.teamId || null,
    });
    res.json({ revealed: result.revealed, feud: broadcastFeud(slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/strike', (req, res) => {
  const slug = resolveSlug(req);
  feud.recordStrike(slug, {
    actorName: req.body?.actorName || null,
    actorCharId: req.body?.charId || null,
    guessText: req.body?.guessText || null,
  });
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/reveal-all', (req, res) => {
  const slug = resolveSlug(req);
  feud.revealAllRemaining(slug);
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/award-round', (req, res) => {
  const slug = resolveSlug(req);
  try {
    feud.awardRoundToTeam(slug, req.body?.teamId);
    res.json({ feud: broadcastFeud(slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/adjust-score', (req, res) => {
  const slug = resolveSlug(req);
  try {
    feud.adjustScore(slug, req.body?.teamId, req.body?.delta);
    res.json({ feud: broadcastFeud(slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/fast-money/start', (req, res) => {
  const slug = resolveSlug(req);
  feud.startFastMoney(slug, req.body || {});
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/fast-money/begin-turn', (req, res) => {
  const slug = resolveSlug(req);
  try {
    const playerNum = Number(req.body?.playerNum) === 2 ? 2 : 1;
    feud.beginFastMoneyTurn(slug, playerNum, { playerName: req.body?.playerName });
    res.json({ feud: broadcastFeud(slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/fast-money/answer', async (req, res) => {
  const slug = resolveSlug(req);
  try {
    const isHostOverride = Boolean(req.body?.isHostOverride);
    if (!isHostOverride) {
      const ch = findVillageCharacter(slug, req.body?.charId);
      if (!ch) {
        return res.status(403).json({ error: 'Sculpt your character in the Studio first to play Fast Money!' });
      }
    }
    const result = await feud.submitFastMoneyAnswer(slug, {
      questionIndex: req.body?.questionIndex,
      text: req.body?.text,
    });
    res.json({ duplicate: result.duplicate, feud: broadcastFeud(slug) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/feud/fast-money/finish-turn', (req, res) => {
  const slug = resolveSlug(req);
  feud.finishFastMoneyTurn(slug);
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/fast-money/reveal', (req, res) => {
  const slug = resolveSlug(req);
  feud.revealFastMoneyNext(slug, {
    revealAll: Boolean(req.body?.revealAll),
    overridePoints: req.body?.overridePoints !== undefined ? req.body.overridePoints : null,
    playerNum: req.body?.playerNum ? Number(req.body.playerNum) : null,
    index: req.body?.index !== undefined ? Number(req.body.index) : null,
  });
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/finish', (req, res) => {
  const slug = resolveSlug(req);
  feud.finishGameToVictory(slug);
  res.json({ feud: broadcastFeud(slug) });
});

app.post('/api/feud/react', (req, res) => {
  const slug = resolveSlug(req);
  const isHostOverride = Boolean(req.body?.isHostOverride);
  const ch = findVillageCharacter(slug, req.body?.charId);
  if (!isHostOverride && !ch) {
    return res.status(403).json({ error: 'Sculpt your character first to pop reaction bubbles!' });
  }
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

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Holiday World Holiday World listening on http://0.0.0.0:${PORT}`);
  console.log(`AI Character Engine:`, getAiStatus());
  if (elevenlabs.isEnabled()) {
    elevenlabs
      .syncSantaAgentPrompt()
      .then(() => console.log('Santa Live Voice agent prompt synced with Party App Tour Guide!'))
      .catch((err) => console.warn('Santa agent prompt sync skipped:', err.message));
  }
});
