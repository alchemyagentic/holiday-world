// Santa's Sketch & Guess (Holiday Pictionary) — Self-Contained Express Routes & WebSocket Handler
// Designed for clean, zero-conflict mounting in server.js by the Holiday World V2:
//   const sketchEngine = require('./lib/sketch-engine');
//   const sketchRoutes = require('./lib/sketch-routes');
//   sketchRoutes.mountSketchPageRoutes(app, { giftPass, serveVillagePage, serveFlagshipPage });
//   sketchRoutes.mountSketchApiRoutes(app, { store, giftPass, resolveSlug, broadcastToVillage, markCharOnline, aiChatLimiter, aiForgeLimiter });
//   // inside wss.on('message'): if (sketchRoutes.handleSketchWsMessage(ws, slug, msg, { broadcastToVillage, store })) return;

const crypto = require('crypto');
const QRCode = require('qrcode');
const sketchEngine = require('./sketch-engine');
const sketchPrompts = require('./sketch-prompts');
const sketchAudio = require('./sketch-audio');

const SKETCH_SID_COOKIE = 'hw_sketch_sid';

function readSketchSessionCookie(req) {
  const raw = String(req.headers?.cookie || '');
  if (!raw) return '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === SKETCH_SID_COOKIE) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return '';
}

function ensureSketchSessionCookie(req, res) {
  const existing = readSketchSessionCookie(req);
  if (existing && existing.length >= 24) return existing;
  const fresh = crypto.randomBytes(24).toString('hex');
  const isSecure = req.secure || String(req.headers['x-forwarded-proto'] || '').toLowerCase() === 'https';
  const cookieParts = [
    `${SKETCH_SID_COOKIE}=${fresh}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=86400',
  ];
  if (isSecure) cookieParts.push('Secure');
  res.append('Set-Cookie', cookieParts.join('; '));
  return fresh;
}

function sanitizePublicPlayer(player) {
  if (!player) return null;
  const { sessionToken: _hidden, ...rest } = player;
  return rest;
}

function mountSketchPageRoutes(app, { giftPass, serveVillagePage, serveFlagshipPage }) {
  const blockGiftHost = (req, res, next) => {
    if (giftPass && typeof giftPass.isGiftLandingHost === 'function' && giftPass.isGiftLandingHost(req)) {
      return res.status(404).send('Not found');
    }
    return next();
  };

  // Dedicated phone-first responsive page (mounted behind the optional village password gate password auth, 404 on Gift Host)
  app.get('/v/:slug/sketch', blockGiftHost, serveVillagePage('sketch.html', 'guest'));
  if (typeof serveFlagshipPage === 'function') {
    app.get('/sketch', blockGiftHost, serveFlagshipPage('sketch.html'));
  }
}

function mountSketchApiRoutes(
  app,
  {
    store,
    giftPass,
    resolveSlug,
    broadcastToVillage,
    markCharOnline = null,
    aiChatLimiter = null,
    aiForgeLimiter = null,
  }
) {
  sketchEngine.setBroadcastCallback((slug, payload) => {
    broadcastToVillage(slug, payload);
  });

  function broadcastSketch(slug, { includeStrokes = false, village = null } = {}) {
    const resolvedVillage = village || (store.villageExists(slug) ? store.getVillage(slug) : null);
    const state = sketchEngine.getPublicState(slug, { includeStrokes, village: resolvedVillage });
    broadcastToVillage(slug, { type: 'sketch:state', sketch: state });
    return state;
  }

  function findChar(slug, charId) {
    if (!charId || !store.villageExists(slug)) return null;
    const v = store.getVillage(slug);
    return (v.characters || []).find((c) => c.id === charId) || null;
  }

  // Hard 404 wall on Gift Edition host
  app.use('/api/sketch', (req, res, next) => {
    if (giftPass && typeof giftPass.isGiftLandingHost === 'function' && giftPass.isGiftLandingHost(req)) {
      return res.status(404).json({ error: 'Not found' });
    }
    const slug = resolveSlug(req);
    if (markCharOnline && req.body?.charId) {
      try {
        markCharOnline(slug, req.body.charId);
      } catch (_) {}
    }
    return next();
  });

  if (aiChatLimiter) {
    app.use('/api/sketch/santa-peek', aiChatLimiter);
    app.use('/api/sketch/custom-topic', aiChatLimiter);
  }
  if (aiForgeLimiter) {
    app.use('/api/sketch/magic-glowup', aiForgeLimiter);
  }

  // Serve persistently disk-cached Santa commentary MP3 clips (auth-gated by /api middleware)
  app.get('/api/sketch/audio/:hashFile', (req, res) => {
    const hashFile = String(req.params.hashFile || '').trim();
    if (!hashFile.endsWith('.mp3')) {
      return res.status(400).json({ error: 'Invalid audio clip path' });
    }
    const hash = hashFile.slice(0, -4);
    const clipPath = sketchAudio.getCachedClipPath(hash);
    if (!clipPath) {
      return res.status(404).json({ error: 'Audio clip not found in cache' });
    }
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    return res.sendFile(clipPath);
  });

  // Dedicated SVG QR code pointing directly to /v/:slug/sketch for ?tv=1 Watch Mode
  app.get('/api/sketch/qr', async (req, res) => {
    try {
      const slug = resolveSlug(req);
      const proto = req.headers['x-forwarded-proto']?.split(',')[0] || req.protocol || 'http';
      const host = req.headers['x-forwarded-host']?.split(',')[0] || req.get('host') || 'localhost:3000';
      const base = (process.env.PUBLIC_URL || `${proto}://${host}`).replace(/\/$/, '');
      const sketchUrl = `${base}/v/${encodeURIComponent(slug)}/sketch`;
      const svg = await QRCode.toString(sketchUrl, {
        type: 'svg',
        margin: 1,
        width: 220,
        color: { dark: '#1d2738', light: '#fffdf7' },
      });
      res.setHeader('Content-Type', 'image/svg+xml');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Holiday-World-QR-Target', sketchUrl);
      try {
        const h = new URL(sketchUrl).hostname.toLowerCase();
        if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]' || h === '0.0.0.0') {
          res.setHeader('X-Holiday-World-QR-Warning', 'localhost-unreachable-from-phones');
        }
      } catch (_) {}
      return res.send(svg);
    } catch (err) {
      return res.status(500).json({ error: err.message || 'QR failed' });
    }
  });

  // Full live state (includes strokes for instant mid-round hydration across households)
  app.get('/api/sketch/state', (req, res) => {
    const slug = resolveSlug(req);
    const village = store.villageExists(slug) ? store.getVillage(slug) : null;
    const playerId = String(req.query.playerId || req.query.charId || '').trim();
    const sessionToken = readSketchSessionCookie(req);
    res.json({
      sketch: sketchEngine.getPublicState(slug, { includeStrokes: true, village }),
      secret: playerId ? sketchEngine.getDrawerSecret(slug, playerId, { sessionToken }) : null,
    });
  });

  // Drawer-only secret prompt endpoint (never leaks word to non-drawers or spoofed playerIds!)
  app.get('/api/sketch/drawer-word', (req, res) => {
    const slug = resolveSlug(req);
    const playerId = String(req.query.playerId || req.query.charId || '').trim();
    const sessionToken = readSketchSessionCookie(req);
    const secret = sketchEngine.getDrawerSecret(slug, playerId, { sessionToken });
    if (!secret) {
      return res.status(403).json({ error: 'Only the authorized current artist can view the secret prompt.' });
    }
    return res.json({ secret });
  });

  // $0.00 Server-authoritative crisp PNG export of original drawing for keepsake/ornament saving
  app.get('/api/sketch/export-original', async (req, res) => {
    const slug = resolveSlug(req);
    try {
      const g = sketchEngine.getGame(slug);
      const originalDrawingDataUrl = await sketchEngine.exportOriginalDrawingDataUrl(slug);
      return res.json({
        ok: true,
        aiSpendUsd: 0,
        originalDrawingDataUrl,
        roundWord: g.currentPrompt?.word || 'Holiday Doodle',
        artistName: g.currentDrawer?.name || 'Family Artist',
        charId: g.currentDrawer?.charId || g.currentDrawer?.id || '',
        strokeCount: g.strokes.length,
      });
    } catch (err) {
      return res.status(500).json({ error: err.message || 'Could not export drawing' });
    }
  });

  app.post('/api/sketch/open', (req, res) => {
    const slug = resolveSlug(req);
    sketchEngine.openGame(slug, {
      mode: req.body?.mode,
      deck: req.body?.deck,
      roundSeconds: req.body?.roundSeconds,
      totalRounds: req.body?.totalRounds,
    });
    return res.json({ sketch: broadcastSketch(slug, { includeStrokes: true }) });
  });

  // Explicit Host End-For-Everyone (NEVER triggered by personal navigation away!)
  app.post('/api/sketch/close', (req, res) => {
    const slug = resolveSlug(req);
    if (req.body?.confirmEndForAll !== true) {
      return res.status(400).json({
        error: 'Explicit host confirmation (confirmEndForAll: true) is required to end the game for everyone.',
      });
    }
    sketchEngine.closeGame(slug);
    return res.json({ sketch: broadcastSketch(slug, { includeStrokes: true }) });
  });

  app.post('/api/sketch/reset', (req, res) => {
    const slug = resolveSlug(req);
    sketchEngine.resetToLobby(slug);
    return res.json({ sketch: broadcastSketch(slug, { includeStrokes: true }) });
  });

  app.post('/api/sketch/config', (req, res) => {
    const slug = resolveSlug(req);
    sketchEngine.updateConfig(slug, {
      mode: req.body?.mode,
      deck: req.body?.deck,
      roundSeconds: req.body?.roundSeconds,
      totalRounds: req.body?.totalRounds,
    });
    return res.json({ sketch: broadcastSketch(slug) });
  });

  app.post('/api/sketch/join', (req, res) => {
    const slug = resolveSlug(req);
    try {
      const sessionToken = ensureSketchSessionCookie(req, res);
      const charId = String(req.body?.charId || req.body?.id || '').trim();
      const ch = findChar(slug, charId);
      const name = String(req.body?.name || ch?.name || '').trim();
      const heroUrl = req.body?.heroUrl || ch?.heroUrl || null;
      const { player } = sketchEngine.joinPlayer(slug, {
        id: charId || undefined,
        charId: charId || undefined,
        name,
        heroUrl,
        sessionToken,
      });
      return res.json({
        player: sanitizePublicPlayer(player),
        sketch: broadcastSketch(slug, { includeStrokes: true }),
        secret: sketchEngine.getDrawerSecret(slug, player.id, { sessionToken }),
      });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  // Personal leave ONLY — never ends the shared round for other households!
  app.post('/api/sketch/leave', (req, res) => {
    const slug = resolveSlug(req);
    const playerId = String(req.body?.playerId || req.body?.charId || '').trim();
    if (playerId) {
      sketchEngine.leavePlayer(slug, playerId);
    }
    return res.json({ ok: true, sketch: broadcastSketch(slug) });
  });

  app.post('/api/sketch/add-cast', (req, res) => {
    const slug = resolveSlug(req);
    const village = store.villageExists(slug) ? store.getVillage(slug) : null;
    sketchEngine.addAllVillageCast(slug, village?.characters || []);
    return res.json({ sketch: broadcastSketch(slug) });
  });

  app.post('/api/sketch/start', (req, res) => {
    const slug = resolveSlug(req);
    try {
      const g = sketchEngine.getGame(slug);
      const callerId = String(req.body?.playerId || req.body?.charId || '').trim();
      let sessionToken = readSketchSessionCookie(req);
      // Auto-join caller if nobody joined yet so a solo kid or family can tap Play in 1 click!
      if (!g.players.length) {
        sessionToken = ensureSketchSessionCookie(req, res);
        const charId = String(req.body?.charId || '').trim();
        const ch = findChar(slug, charId);
        const name = String(req.body?.playerName || ch?.name || 'Artist').trim();
        sketchEngine.joinPlayer(slug, {
          id: charId || undefined,
          charId: charId || undefined,
          name,
          heroUrl: ch?.heroUrl || null,
          sessionToken,
        });
      } else if (callerId) {
        const existingCaller = g.players.find((p) => p.id === callerId || p.charId === callerId);
        if (existingCaller && !existingCaller.sessionToken) {
          sessionToken = ensureSketchSessionCookie(req, res);
          existingCaller.sessionToken = sessionToken;
        }
      }
      sketchEngine.startGame(slug, {
        mode: req.body?.mode,
        deck: req.body?.deck,
        roundSeconds: req.body?.roundSeconds,
        totalRounds: req.body?.totalRounds,
      });
      return res.json({
        sketch: broadcastSketch(slug, { includeStrokes: true }),
        secret: callerId ? sketchEngine.getDrawerSecret(slug, callerId, { sessionToken }) : null,
      });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/sketch/next-round', (req, res) => {
    const slug = resolveSlug(req);
    try {
      sketchEngine.startNextRound(slug, {
        preferredDrawerId: req.body?.preferredDrawerId || null,
      });
      const callerId = String(req.body?.playerId || req.body?.charId || '').trim();
      const sessionToken = readSketchSessionCookie(req);
      return res.json({
        sketch: broadcastSketch(slug, { includeStrokes: true }),
        secret: callerId ? sketchEngine.getDrawerSecret(slug, callerId, { sessionToken }) : null,
      });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/sketch/skip-word', (req, res) => {
    const slug = resolveSlug(req);
    try {
      const playerId = String(req.body?.playerId || req.body?.charId || '').trim() || null;
      const sessionToken = readSketchSessionCookie(req);
      if (!playerId || !sketchEngine.getDrawerSecret(slug, playerId, { sessionToken })) {
        return res.status(403).json({ error: 'Only the authorized current artist can skip the word.' });
      }
      sketchEngine.skipWord(slug, playerId);
      return res.json({
        sketch: broadcastSketch(slug),
        secret: sketchEngine.getDrawerSecret(slug, playerId, { sessionToken }),
      });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/sketch/end-round', (req, res) => {
    const slug = resolveSlug(req);
    sketchEngine.endRound(slug, 'host-revealed');
    return res.json({ sketch: broadcastSketch(slug) });
  });

  app.post('/api/sketch/finish', (req, res) => {
    const slug = resolveSlug(req);
    if (req.body?.confirmEndForAll !== true) {
      return res.status(400).json({
        error: 'Explicit host confirmation (confirmEndForAll: true) is required to finish the game for everyone.',
      });
    }
    sketchEngine.finishGame(slug);
    return res.json({ sketch: broadcastSketch(slug) });
  });

  app.post('/api/sketch/guess', (req, res) => {
    const slug = resolveSlug(req);
    try {
      const charId = String(req.body?.charId || req.body?.playerId || '').trim();
      const ch = findChar(slug, charId);
      const result = sketchEngine.submitGuess(slug, {
        playerId: charId || undefined,
        charId: charId || undefined,
        playerName: req.body?.playerName || ch?.name || 'Guest',
        guessText: req.body?.guess || req.body?.text || '',
      });
      return res.json({
        matched: Boolean(result.matched),
        close: Boolean(result.close),
        alreadySolved: Boolean(result.alreadySolved),
        points: result.points || 0,
        roundEnded: Boolean(result.roundEnded),
        entry: result.entry || null,
        sketch: broadcastSketch(slug),
      });
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  });

  // Single room-level Gemini Vision Santa peek (max 4/round, budgeted via sketchVision, $0.00 fallback!)
  app.post('/api/sketch/santa-peek', async (req, res) => {
    const slug = resolveSlug(req);
    const village = store.villageExists(slug) ? store.getVillage(slug) : null;
    try {
      const result = await sketchEngine.analyzeCanvasWithSanta(slug, {
        imageBase64: req.body?.imageBase64 || null,
        force: Boolean(req.body?.force),
        village,
        giftPass,
      });
      if (!result.skipped) {
        broadcastSketch(slug, { village });
      }
      return res.json({
        skipped: Boolean(result.skipped),
        reason: result.reason || null,
        matched: Boolean(result.matched),
        capped: Boolean(result.capped),
        fallback: Boolean(result.fallback),
        budgetPaused: Boolean(result.budgetPaused),
        santaComment: result.santaComment || null,
        sketch: sketchEngine.getPublicState(slug, { includeStrokes: false, village }),
      });
    } catch (err) {
      return res.status(500).json({ error: err.message || 'Santa peek failed' });
    }
  });

  // Explicit Host-only Custom AI Topic Pack ($0.01/pack via sketchPrompts; built-in decks are $0.00)
  app.post('/api/sketch/custom-topic', async (req, res) => {
    const slug = resolveSlug(req);
    const village = store.villageExists(slug) ? store.getVillage(slug) : null;
    const topic = String(req.body?.topic || '').trim().slice(0, 100);
    if (!topic) {
      return res.status(400).json({ error: 'Enter a topic first (e.g. "Winter Sports", "Our Pets", "Nashville")!' });
    }
    if (!sketchAudio.isSketchPromptsAllowedForVillage(village)) {
      return res.status(403).json({
        error: 'Custom topic packs are resting right now — all 60 built-in holiday prompts are ready to play!',
        fallbackAvailable: true,
      });
    }

    const deck = String(req.body?.deck || sketchEngine.getGame(slug).deck || 'kids');
    const resv = sketchAudio.reserveSketchBudget(giftPass, {
      village,
      action: 'sketchPrompts',
      dedupeKey: `sketch-prompts:${slug}:${topic.toLowerCase()}`,
    });
    if (!resv || !resv.allowed) {
      return res.status(resv?.status || 429).json({
        error: 'Santa’s workshop elves are taking a quick breather — all 60 built-in holiday prompts are ready to play!',
        budgetPaused: true,
      });
    }
    const reservationId = resv.reservationId || null;

    try {
      const pack = await sketchPrompts.generateCustomSketchPromptsWithAI({ topic, deck });
      if (reservationId) {
        sketchAudio.reconcileSketchBudget(giftPass, reservationId, 'commit', 0.01, `sketch-prompts:${pack.packTitle}`);
      }
      sketchEngine.applyCustomTopicPack(slug, pack);
      const callerId = String(req.body?.playerId || req.body?.charId || '').trim();
      const sessionToken = readSketchSessionCookie(req);
      return res.json({
        ok: true,
        packTitle: pack.packTitle,
        promptCount: pack.prompts.length,
        sketch: broadcastSketch(slug, { village }),
        secret: callerId ? sketchEngine.getDrawerSecret(slug, callerId, { sessionToken }) : null,
      });
    } catch (err) {
      if (reservationId) {
        const outcome = err?.hadUncertainAttempt ? 'uncertain' : 'release';
        sketchAudio.reconcileSketchBudget(giftPass, reservationId, outcome, null, err.message || 'custom topic failed');
      }
      return res.status(err.status || 502).json({ error: err.message || 'Could not create custom topic pack.' });
    }
  });

  // Explicit Opt-In Santa's Magic Paintbrush (~$0.12 via sketchGlowUp — NEVER automatic!)
  app.post('/api/sketch/magic-glowup', async (req, res) => {
    const slug = resolveSlug(req);
    const village = store.villageExists(slug) ? store.getVillage(slug) : null;
    try {
      const result = await sketchEngine.generateMagicGlowUp(slug, {
        confirmedOptIn: req.body?.confirmedOptIn === true,
        village,
        giftPass,
      });
      return res.json({
        ...result,
        sketch: sketchEngine.getPublicState(slug, { includeStrokes: false, village }),
      });
    } catch (err) {
      return res.status(err.status || 500).json({
        error: err.message || 'Santa’s Magic Paintbrush hit a snag — your original drawing is completely safe!',
        budgetReached: Boolean(err.budgetReached),
      });
    }
  });
}

/**
 * WebSocket message handler for real-time cross-household stroke streaming & reconnect hydration.
 * Returns true if the message belonged to Sketch & was handled.
 */
function handleSketchWsMessage(ws, slug, msg, { broadcastToVillage, store }) {
  if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string' || !msg.type.startsWith('sketch:')) {
    return false;
  }

  const playerId = String(msg.playerId || msg.charId || ws.activeCharId || '').trim() || null;

  if (msg.type === 'sketch:sync:request') {
    const village = store && store.villageExists(slug) ? store.getVillage(slug) : null;
    try {
      ws.send(
        JSON.stringify({
          type: 'sketch:state',
          sketch: sketchEngine.getPublicState(slug, { includeStrokes: true, village }),
        })
      );
    } catch (_) {}
    return true;
  }

  if (msg.type === 'sketch:stroke:start') {
    const out = sketchEngine.startStroke(slug, {
      playerId,
      strokeId: msg.strokeId,
      color: msg.color,
      size: msg.size,
      points: msg.points,
    });
    if (out) {
      broadcastToVillage(slug, {
        type: 'sketch:stroke:start',
        stroke: out.stroke,
        strokeVersion: out.strokeVersion,
      });
      if (out.startedClock) {
        const village = store && store.villageExists(slug) ? store.getVillage(slug) : null;
        broadcastToVillage(slug, {
          type: 'sketch:state',
          sketch: sketchEngine.getPublicState(slug, { includeStrokes: false, village }),
        });
      }
    }
    return true;
  }

  if (msg.type === 'sketch:stroke:points') {
    const out = sketchEngine.appendStrokePoints(slug, {
      playerId,
      strokeId: msg.strokeId,
      points: msg.points,
    });
    if (out) {
      broadcastToVillage(slug, {
        type: 'sketch:stroke:points',
        strokeId: out.strokeId,
        points: out.points,
        strokeVersion: out.strokeVersion,
      });
    }
    return true;
  }

  if (msg.type === 'sketch:stroke:undo') {
    const out = sketchEngine.undoStroke(slug, { playerId });
    if (out) {
      broadcastToVillage(slug, {
        type: 'sketch:stroke:undo',
        removedId: out.removedId,
        strokeVersion: out.strokeVersion,
      });
    }
    return true;
  }

  if (msg.type === 'sketch:canvas:clear') {
    const out = sketchEngine.clearCanvas(slug, { playerId });
    if (out) {
      broadcastToVillage(slug, {
        type: 'sketch:canvas:clear',
        strokeVersion: out.strokeVersion,
      });
    }
    return true;
  }

  return true;
}

module.exports = {
  mountSketchPageRoutes,
  mountSketchApiRoutes,
  handleSketchWsMessage,
};
