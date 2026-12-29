// Santa's Sketch & Guess (Holiday Pictionary) — Authoritative Multiplayer Game Engine
// Complies with Holiday World V2 — Santa's Sketch & Guess Integration Contract:
// - Auto-detection contract: getGame(slug) & getPublicState(slug) expose
//   { phase: 'idle'|'lobby'|'drawing'|'reveal'|'finished', players: [{ id, charId, name, score }], mode, drawerName }
// - All 5 modes: 'kids', 'chaos', 'all-ages', 'beat-santa', 'coop-vs-santa'
// - Zero-AI $0.00 fallback for drawing, live strokes, countdown, fuzzy guessing, scoring & keepsake export
// - Strict AI caps: max 4 Vision snapshots/round, max 2 TTS clips/round (disk-cached + single-flight),
//   explicit opt-in Magic Glow-Up (~$0.12) preserving untouched original drawing.

const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const sharp = require('sharp');
const { fal } = require('@fal-ai/client');
const store = require('./store');
const sPrompts = require('./sketch-prompts');
const sketchAudio = require('./sketch-audio');

const FESTIVE_COLORS = [
  { id: 'ink', hex: '#1d2738', name: 'Midnight Ink' },
  { id: 'crimson', hex: '#c81d25', name: 'Santa Red' },
  { id: 'pine', hex: '#147a44', name: 'Evergreen' },
  { id: 'gold', hex: '#e8a317', name: 'Star Gold' },
  { id: 'frost', hex: '#1e88e5', name: 'Frost Blue' },
  { id: 'cocoa', hex: '#7a441e', name: 'Gingerbread' },
  { id: 'berry', hex: '#9c27b0', name: 'Sugar Plum' },
  { id: 'snow', hex: '#ffffff', name: 'Snow Eraser' },
];

const BRUSH_SIZES = [
  { id: 'sm', label: 'Fine', px: 6 },
  { id: 'md', label: 'Medium', px: 13 },
  { id: 'lg', label: 'Chunky', px: 24 },
];

const VALID_COLORS = new Set(FESTIVE_COLORS.map((c) => c.hex.toLowerCase()));
const MAX_STROKES = 220;
const MAX_POINTS_PER_STROKE = 600;
const MAX_VISION_CALLS_PER_ROUND = 4; // Contract: max 3-4 downscaled snapshots/round

const FAL_LIFECYCLE_SECONDS = Math.max(60, Number(process.env.FAL_OBJECT_TTL_SECONDS || 3600));
const FAL_PRIVACY_HEADERS = {
  'X-Fal-Store-IO': '0',
  'X-Fal-Object-Lifecycle-Preference': JSON.stringify({ expiration_duration_seconds: FAL_LIFECYCLE_SECONDS }),
};

const games = new Map(); // slug -> state
const timers = new Map(); // slug -> timeout handle
let broadcastCb = null;
let testFalClient = null;
let testFetchOverride = null;

function setBroadcastCallback(fn) {
  broadcastCb = typeof fn === 'function' ? fn : null;
}

function __setFalClientForTesting(client) {
  testFalClient = client || null;
}

function __setFetchImplForTesting(fn) {
  testFetchOverride = typeof fn === 'function' ? fn : null;
}

function emitBroadcast(slug, payload) {
  if (broadcastCb) {
    try {
      broadcastCb(slug, payload);
    } catch (_) {}
  }
}

function clearRoundTimer(slug) {
  const key = store.sanitizeSlug(slug);
  const t = timers.get(key);
  if (t) {
    clearTimeout(t);
    timers.delete(key);
  }
}

function createInitialGame(slug) {
  return {
    slug,
    active: false,
    phase: 'idle', // STRICT contract enum: 'idle' | 'lobby' | 'drawing' | 'reveal' | 'finished'
    roundStage: 'idle', // 'idle' | 'ready' (word preview / skip allowed) | 'active' (timer ticking)
    mode: 'kids', // STRICT contract enum: 'kids' | 'chaos' | 'all-ages' | 'beat-santa' | 'coop-vs-santa'
    deck: 'kids', // 'kids' | 'chaos' | 'all-ages' | 'custom'
    roundSeconds: 60,
    totalRounds: 6,
    roundNumber: 0,
    players: [], // [{ id, charId, name, heroUrl, score, roundsDrawn, correctGuesses, santaWins }]
    drawerIndex: -1,
    currentDrawer: null, // { id, charId, name, heroUrl }
    drawerName: '', // Top-level auto-detection contract field
    currentPrompt: null, // { id, deck, word, emoji, hint, aliases }
    usedPromptIds: [],
    customPackTitle: null,
    customQueue: [],
    roundStartedAt: null,
    roundEndsAt: null,
    roundEndedAt: null,
    strokes: [],
    strokeVersion: 0,
    guesses: [], // [{ id, playerId, charId, playerName, text, correct, close, points, at }]
    solvedBy: [], // [{ playerId, charId, playerName, points, at, secondsLeft }]
    roundPoints: {},
    coopScore: { family: 0, santa: 0 }, // Used in 'coop-vs-santa' mode
    santaComment: null, // { id, text, guesses, isWin, isHint, aiPowered, audioUrl, at }
    santaGuesses: [],
    lastVisionAt: 0,
    lastVisionStrokeVersion: -1,
    visionInFlight: false,
    roundVisionCount: 0,
    roundTtsCount: 0,
    roundOutcome: null,
    roundSummaryText: '',
    magicGlowUp: {
      status: 'idle', // 'idle' | 'generating' | 'ready' | 'error'
      roundNumber: 0,
      originalDrawingDataUrl: null,
      glowUpDataUrl: null,
      doodleUrl: null,
      magicUrl: null,
      error: null,
      estCostUsd: 0.12,
      at: null,
    },
    lastEvent: null,
    updatedAt: Date.now(),
  };
}

function getGame(rawSlug) {
  const slug = store.sanitizeSlug(rawSlug);
  if (!games.has(slug)) {
    games.set(slug, createInitialGame(slug));
  }
  return games.get(slug);
}

function resetGameInstanceForTesting(rawSlug) {
  const slug = store.sanitizeSlug(rawSlug);
  clearRoundTimer(slug);
  games.delete(slug);
}

function setEvent(g, type, message, extra = {}) {
  g.lastEvent = {
    id: uuidv4().slice(0, 8),
    type,
    message,
    at: Date.now(),
    ...extra,
  };
  g.updatedAt = Date.now();
}

function getSecondsLeft(g) {
  if (g.phase !== 'drawing') return 0;
  if (g.roundStage !== 'active' || !g.roundEndsAt) return g.roundSeconds;
  return Math.max(0, Math.ceil((g.roundEndsAt - Date.now()) / 1000));
}

function sanitizeColor(hex) {
  const c = String(hex || '').trim().toLowerCase();
  if (VALID_COLORS.has(c)) return c;
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  return '#1d2738';
}

function sanitizeBrushSize(px) {
  const n = Number(px);
  if (!Number.isFinite(n)) return 13;
  return Math.max(3, Math.min(36, Math.round(n)));
}

function sanitizePoints(rawPoints) {
  if (!Array.isArray(rawPoints)) return [];
  const out = [];
  for (const pt of rawPoints) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const x = Number(pt[0]);
    const y = Number(pt[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push([
      +Math.max(0, Math.min(1, x)).toFixed(4),
      +Math.max(0, Math.min(1, y)).toFixed(4),
    ]);
    if (out.length >= 96) break;
  }
  return out;
}

function getPublicState(rawSlug, { includeStrokes = true, village = null } = {}) {
  const g = getGame(rawSlug);
  const revealWord = g.phase === 'reveal' || g.phase === 'finished';
  const sortedPlayers = [...g.players]
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .map((p) => ({
      id: p.id,
      charId: p.charId || p.id,
      name: p.name,
      heroUrl: p.heroUrl || null,
      score: p.score || 0,
      roundsDrawn: p.roundsDrawn || 0,
      correctGuesses: p.correctGuesses || 0,
      santaWins: p.santaWins || 0,
    }));

  const modeMeta = sPrompts.getModeMeta(g.mode);
  const resolvedVillage = village || (store.villageExists(g.slug) ? store.getVillage(g.slug) : null);

  return {
    slug: g.slug,
    active: g.active,
    // Contract-mandated auto-detection top-level fields:
    phase: g.phase,
    players: sortedPlayers,
    mode: g.mode,
    drawerName: g.currentDrawer?.name || '',
    // Extended live game state:
    roundStage: g.roundStage,
    modeMeta,
    deck: g.deck,
    decks: sPrompts.DECKS,
    modes: sPrompts.GAME_MODES,
    colors: FESTIVE_COLORS,
    brushSizes: BRUSH_SIZES,
    roundSeconds: g.roundSeconds,
    totalRounds: g.totalRounds,
    roundNumber: g.roundNumber,
    secondsLeft: getSecondsLeft(g),
    roundStartedAt: g.roundStartedAt,
    roundEndsAt: g.roundEndsAt,
    currentDrawer: g.currentDrawer ? { ...g.currentDrawer } : null,
    promptInfo: g.currentPrompt
      ? {
          id: g.currentPrompt.id,
          deck: g.currentPrompt.deck,
          emoji: revealWord ? g.currentPrompt.emoji : '🎨',
          wordMask: sPrompts.buildWordMask(g.currentPrompt.word),
          wordLength: g.currentPrompt.word.replace(/\s+/g, '').length,
          wordCount: g.currentPrompt.word.trim().split(/\s+/).length,
          word: revealWord ? g.currentPrompt.word : null,
          aiGenerated: Boolean(g.currentPrompt.aiGenerated),
        }
      : null,
    customPackTitle: g.customPackTitle,
    customQueueCount: g.customQueue.length,
    strokes: includeStrokes ? g.strokes : undefined,
    strokeCount: g.strokes.length,
    strokeVersion: g.strokeVersion,
    guesses: g.guesses.slice(-24),
    solvedBy: g.solvedBy,
    roundPoints: g.roundPoints,
    coopScore: { ...g.coopScore },
    santaComment: g.santaComment,
    roundVisionCount: g.roundVisionCount,
    maxVisionCallsPerRound: MAX_VISION_CALLS_PER_ROUND,
    roundTtsCount: g.roundTtsCount,
    maxTtsClipsPerRound: sketchAudio.MAX_TTS_CLIPS_PER_ROUND,
    roundOutcome: g.roundOutcome,
    roundSummaryText: g.roundSummaryText,
    magicGlowUp: {
      status: g.magicGlowUp.status,
      roundNumber: g.magicGlowUp.roundNumber,
      hasGlowUp: Boolean(g.magicGlowUp.glowUpDataUrl || g.magicGlowUp.magicUrl),
      glowUpDataUrl: g.magicGlowUp.glowUpDataUrl || null,
      doodleUrl: g.magicGlowUp.doodleUrl || null,
      magicUrl: g.magicGlowUp.magicUrl || null,
      error: g.magicGlowUp.error || null,
      estCostUsd: 0.12,
      at: g.magicGlowUp.at || null,
    },
    capabilities: {
      visionEnabled: sketchAudio.isSketchVisionAllowedForVillage(resolvedVillage),
      ttsEnabled: sketchAudio.isSketchTtsAllowedForVillage(resolvedVillage),
      customTopicsEnabled: sketchAudio.isSketchPromptsAllowedForVillage(resolvedVillage),
      magicGlowUpEnabled: sketchAudio.isSketchGlowUpAllowedForVillage(resolvedVillage, {
        hasTestFal: Boolean(testFalClient),
      }),
      toyboxEnabled: require('./toybox-launch').isToyboxLaunchEnabled(),
    },
    lastEvent: g.lastEvent,
    updatedAt: g.updatedAt,
  };
}

function timingSafeEqualStr(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  if (!s1 || !s2) return false;
  const b1 = Buffer.from(s1, 'utf8');
  const b2 = Buffer.from(s2, 'utf8');
  if (b1.length !== b2.length) return false;
  return crypto.timingSafeEqual(b1, b2);
}

function getDrawerSecret(rawSlug, playerId, { sessionToken = '' } = {}) {
  const g = getGame(rawSlug);
  const cleanId = String(playerId || '').trim();
  if (!g.currentPrompt || !g.currentDrawer) return null;
  if (g.phase !== 'drawing' && g.phase !== 'reveal') return null;
  if (cleanId !== g.currentDrawer.id && cleanId !== g.currentDrawer.charId) return null;
  // Server-side drawer authorization: ONLY the authenticated HttpOnly session bound to
  // the current drawer can read the secret prompt word (prevents playerId spoofing).
  const drawerRecord = g.players.find(
    (p) => p.id === g.currentDrawer.id || (g.currentDrawer.charId && p.charId === g.currentDrawer.charId)
  );
  if (!drawerRecord || !drawerRecord.sessionToken || !timingSafeEqualStr(sessionToken, drawerRecord.sessionToken)) {
    return null;
  }
  return {
    word: g.currentPrompt.word,
    emoji: g.currentPrompt.emoji || '🎨',
    hint: g.currentPrompt.hint || '',
    deck: g.currentPrompt.deck,
    canSkip: g.phase === 'drawing' && g.roundStage === 'ready' && g.strokes.length === 0,
  };
}

// =========================================================================
// LIFECYCLE, CONFIG & ROSTER
// =========================================================================
function openGame(slug, opts = {}) {
  const g = getGame(slug);
  g.active = true;
  if (opts.mode) {
    g.mode = sPrompts.normalizeMode(opts.mode);
    g.deck = sPrompts.resolveDeckForMode(g.mode, opts.deck);
  } else if (opts.deck) {
    g.deck = sPrompts.resolveDeckForMode(g.mode, opts.deck);
  }
  if (opts.roundSeconds) {
    g.roundSeconds = Math.max(30, Math.min(120, Math.round(Number(opts.roundSeconds) || 60)));
  }
  if (opts.totalRounds) {
    g.totalRounds = Math.max(1, Math.min(18, Math.round(Number(opts.totalRounds) || 6)));
  }
  if (g.phase === 'idle') {
    g.phase = 'lobby';
    g.roundStage = 'idle';
    setEvent(g, 'opened', "🎨 Santa's Sketch & Guess lobby is open! Join on your phone to draw & guess!");
  } else {
    g.updatedAt = Date.now();
  }
  return g;
}

function closeGame(slug) {
  const g = getGame(slug);
  clearRoundTimer(slug);
  g.active = false;
  g.phase = 'idle';
  g.roundStage = 'idle';
  g.currentDrawer = null;
  g.drawerName = '';
  g.currentPrompt = null;
  g.strokes = [];
  g.guesses = [];
  g.solvedBy = [];
  g.roundStartedAt = null;
  g.roundEndsAt = null;
  g.santaComment = null;
  setEvent(g, 'closed', "🎨 Santa's Sketch & Guess ended by host.");
  return g;
}

function resetToLobby(slug) {
  const g = getGame(slug);
  clearRoundTimer(slug);
  g.active = true;
  g.phase = 'lobby';
  g.roundStage = 'idle';
  g.roundNumber = 0;
  g.drawerIndex = -1;
  g.currentDrawer = null;
  g.drawerName = '';
  g.currentPrompt = null;
  g.strokes = [];
  g.strokeVersion += 1;
  g.guesses = [];
  g.solvedBy = [];
  g.roundPoints = {};
  g.coopScore = { family: 0, santa: 0 };
  g.roundStartedAt = null;
  g.roundEndsAt = null;
  g.roundEndedAt = null;
  g.santaComment = null;
  g.santaGuesses = [];
  g.roundVisionCount = 0;
  g.roundTtsCount = 0;
  g.roundOutcome = null;
  g.roundSummaryText = '';
  g.magicGlowUp = {
    status: 'idle',
    roundNumber: 0,
    originalDrawingDataUrl: null,
    glowUpDataUrl: null,
    doodleUrl: null,
    magicUrl: null,
    error: null,
    estCostUsd: 0.12,
    at: null,
  };
  for (const p of g.players) {
    p.score = 0;
    p.roundsDrawn = 0;
    p.correctGuesses = 0;
    p.santaWins = 0;
  }
  setEvent(g, 'reset', "🎨 Scores cleared — ready for a fresh game of Santa's Sketch & Guess!");
  return g;
}

function updateConfig(slug, { mode, deck, roundSeconds, totalRounds } = {}) {
  const g = getGame(slug);
  if (mode !== undefined) {
    g.mode = sPrompts.normalizeMode(mode);
    if (deck === undefined && g.deck !== 'custom') {
      g.deck = sPrompts.resolveDeckForMode(g.mode);
    }
  }
  if (deck !== undefined) {
    const clean = String(deck || '').trim().toLowerCase();
    if (clean === 'all') g.deck = 'all-ages';
    else if (['kids', 'chaos', 'all-ages', 'custom'].includes(clean)) {
      g.deck = clean;
    }
  }
  if (roundSeconds !== undefined) {
    g.roundSeconds = Math.max(30, Math.min(120, Math.round(Number(roundSeconds) || 60)));
  }
  if (totalRounds !== undefined) {
    g.totalRounds = Math.max(1, Math.min(18, Math.round(Number(totalRounds) || 6)));
  }
  const meta = sPrompts.getModeMeta(g.mode);
  setEvent(g, 'config', `${meta.emoji} Mode switched to ${meta.name}!`);
  return g;
}

function joinPlayer(slug, { id, charId, name, heroUrl = null, sessionToken = null } = {}) {
  const g = getGame(slug);
  const cleanName = String(name || '').trim().slice(0, 32);
  if (!cleanName) throw new Error('Player name is required');
  const resolvedCharId = String(charId || id || '').trim().slice(0, 64);
  const playerId = resolvedCharId || `sk-${uuidv4().slice(0, 8)}`;
  const cleanSession = String(sessionToken || '').trim() || null;

  if (!g.active) {
    g.active = true;
    g.phase = 'lobby';
    g.roundStage = 'idle';
  }

  let existing = g.players.find((p) => p.id === playerId || (resolvedCharId && p.charId === resolvedCharId));
  if (!existing) {
    existing = g.players.find((p) => p.name.toLowerCase() === cleanName.toLowerCase());
  }
  if (existing) {
    existing.name = cleanName;
    if (resolvedCharId) existing.charId = resolvedCharId;
    if (heroUrl) existing.heroUrl = heroUrl;
    const isActiveDrawer =
      g.phase === 'drawing' &&
      g.currentDrawer &&
      (existing.id === g.currentDrawer.id || existing.charId === g.currentDrawer.charId);
    // Bind sessionToken if unbound, or update when not hijacking another device's active drawing turn
    if (cleanSession && (!existing.sessionToken || !isActiveDrawer)) {
      if (!existing.sessionToken || timingSafeEqualStr(cleanSession, existing.sessionToken) || !isActiveDrawer) {
        existing.sessionToken = cleanSession;
      }
    }
    g.updatedAt = Date.now();
    return { game: g, player: existing };
  }

  const player = {
    id: playerId,
    charId: resolvedCharId || playerId,
    name: cleanName,
    heroUrl: heroUrl || null,
    sessionToken: cleanSession,
    score: 0,
    roundsDrawn: 0,
    correctGuesses: 0,
    santaWins: 0,
  };
  g.players.push(player);
  setEvent(g, 'player-joined', `🎨 ${cleanName} joined Santa's Sketch & Guess!`);
  return { game: g, player };
}

/**
 * Personal Leave: ONLY removes this player on this device.
 * NEVER closes or terminates the shared game for other households!
 */
function leavePlayer(slug, playerId) {
  const g = getGame(slug);
  const cleanId = String(playerId || '').trim();
  const idx = g.players.findIndex((p) => p.id === cleanId || p.charId === cleanId);
  if (idx < 0) return g;
  const [removed] = g.players.splice(idx, 1);
  if (idx <= g.drawerIndex && g.drawerIndex >= 0) {
    g.drawerIndex = Math.max(-1, g.drawerIndex - 1);
  }
  // If the current drawer stepped away mid-round while others remain, gracefully reveal
  // the round so the rest of the family can tap Next Round without losing the game!
  const wasDrawer =
    g.phase === 'drawing' &&
    g.currentDrawer &&
    (g.currentDrawer.id === removed.id || g.currentDrawer.charId === removed.charId);
  if (wasDrawer && g.players.length > 0) {
    endRound(slug, 'drawer-left', {
      summaryText: `👋 ${removed.name} stepped back to the village! The secret word was "${g.currentPrompt?.word || 'Mystery Doodle'}" — tap Next Round to keep playing!`,
    });
    return g;
  }
  setEvent(g, 'player-left', `👋 ${removed.name} stepped away (game continues for everyone else!).`);
  return g;
}

function addAllVillageCast(slug, characters = []) {
  const g = getGame(slug);
  if (!g.active) {
    g.active = true;
    g.phase = 'lobby';
    g.roundStage = 'idle';
  }
  let added = 0;
  for (const ch of characters || []) {
    if (!ch || !ch.id || !ch.name) continue;
    const exists = g.players.some((p) => p.id === ch.id || p.charId === ch.id);
    if (!exists) {
      g.players.push({
        id: ch.id,
        charId: ch.id,
        name: String(ch.name).slice(0, 32),
        heroUrl: ch.heroUrl || null,
        score: 0,
        roundsDrawn: 0,
        correctGuesses: 0,
        santaWins: 0,
      });
      added += 1;
    }
  }
  if (added > 0) {
    setEvent(g, 'cast-added', `🎄 Added ${added} family ${added === 1 ? 'member' : 'members'} to the Sketch roster!`);
  }
  return g;
}

// =========================================================================
// ROUND FLOW & PROMPT SELECTION
// =========================================================================
function drawPrompt(g) {
  if (g.customQueue.length > 0) {
    const next = g.customQueue.shift();
    if (next) {
      g.usedPromptIds.push(next.id);
      return next;
    }
  }
  const deckToUse = g.deck === 'custom' ? sPrompts.resolveDeckForMode(g.mode) : g.deck;
  const usedSet = new Set(g.usedPromptIds);
  const picks = sPrompts.getPromptsForDeck(deckToUse, usedSet, 1);
  const chosen = picks[0] || sPrompts.PROMPTS[0];
  g.usedPromptIds.push(chosen.id);
  if (g.usedPromptIds.length > 48) {
    g.usedPromptIds = g.usedPromptIds.slice(-30);
  }
  return chosen;
}

function scheduleRoundTimeout(slug, roundNumber, durationMs) {
  clearRoundTimer(slug);
  const key = store.sanitizeSlug(slug);
  const handle = setTimeout(() => {
    const cur = getGame(key);
    if (cur.phase !== 'drawing' || cur.roundStage !== 'active' || cur.roundNumber !== roundNumber) return;
    endRound(key, 'time-up');
    emitBroadcast(key, { type: 'sketch:state', sketch: getPublicState(key) });
  }, Math.max(1000, durationMs));
  if (handle.unref) handle.unref();
  timers.set(key, handle);
}

function startGame(slug, opts = {}) {
  const g = getGame(slug);
  clearRoundTimer(slug);
  g.active = true;
  if (opts.mode) {
    g.mode = sPrompts.normalizeMode(opts.mode);
    g.deck = sPrompts.resolveDeckForMode(g.mode, opts.deck);
  } else if (opts.deck) {
    g.deck = sPrompts.resolveDeckForMode(g.mode, opts.deck);
  }
  if (opts.roundSeconds) {
    g.roundSeconds = Math.max(30, Math.min(120, Math.round(Number(opts.roundSeconds) || 60)));
  }
  if (opts.totalRounds) {
    g.totalRounds = Math.max(1, Math.min(18, Math.round(Number(opts.totalRounds) || 6)));
  }
  if (!g.players.length) {
    throw new Error('Add at least 1 player before starting!');
  }

  g.roundNumber = 0;
  g.drawerIndex = -1;
  g.coopScore = { family: 0, santa: 0 };
  for (const p of g.players) {
    p.score = 0;
    p.roundsDrawn = 0;
    p.correctGuesses = 0;
    p.santaWins = 0;
  }
  return startNextRound(slug);
}

function startNextRound(slug, { preferredDrawerId = null } = {}) {
  const g = getGame(slug);
  clearRoundTimer(slug);
  if (!g.players.length) {
    throw new Error('No players in the Sketch room!');
  }
  if (g.roundNumber >= g.totalRounds && g.phase === 'reveal') {
    return finishGame(slug);
  }

  let nextIdx = (g.drawerIndex + 1) % g.players.length;
  if (preferredDrawerId) {
    const found = g.players.findIndex((p) => p.id === preferredDrawerId || p.charId === preferredDrawerId);
    if (found >= 0) nextIdx = found;
  }

  g.drawerIndex = nextIdx;
  const drawer = g.players[nextIdx];
  drawer.roundsDrawn = (drawer.roundsDrawn || 0) + 1;
  g.currentDrawer = {
    id: drawer.id,
    charId: drawer.charId || drawer.id,
    name: drawer.name,
    heroUrl: drawer.heroUrl || null,
  };
  g.drawerName = drawer.name;

  g.roundNumber += 1;
  g.phase = 'drawing';
  g.roundStage = 'ready'; // Timer starts on first stroke or explicit Start Drawing tap; Skip allowed while 0 strokes
  g.currentPrompt = drawPrompt(g);
  g.strokes = [];
  g.strokeVersion += 1;
  g.guesses = [];
  g.solvedBy = [];
  g.roundPoints = {};
  g.roundStartedAt = null;
  g.roundEndsAt = null;
  g.roundEndedAt = null;
  g.santaGuesses = [];
  g.lastVisionAt = 0;
  g.lastVisionStrokeVersion = -1;
  g.visionInFlight = false;
  g.roundVisionCount = 0;
  g.roundTtsCount = 0;
  g.roundOutcome = null;
  g.roundSummaryText = '';
  g.magicGlowUp = {
    status: 'idle',
    roundNumber: g.roundNumber,
    originalDrawingDataUrl: null,
    glowUpDataUrl: null,
    doodleUrl: null,
    magicUrl: null,
    error: null,
    estCostUsd: 0.12,
    at: null,
  };

  const modeIntro =
    g.mode === 'beat-santa'
      ? `Ho Ho Ho! Ready, ${drawer.name}? Start sketching and see if Santa can guess it!`
      : g.mode === 'coop-vs-santa'
        ? `Ho Ho Ho! Team Family vs. Santa! ${drawer.name}, sketch fast — let's see who guesses first!`
        : `Ho Ho Ho! ${drawer.name} is up at the easel! Family, get your guessing fingers ready!`;

  g.santaComment = {
    id: uuidv4().slice(0, 8),
    text: modeIntro,
    guesses: [],
    isWin: false,
    isHint: false,
    aiPowered: false,
    audioUrl: null,
    at: Date.now(),
  };

  setEvent(g, 'round-ready', `🎨 Round ${g.roundNumber}/${g.totalRounds}: ${drawer.name} is up to draw!`, {
    drawerId: drawer.id,
    drawerName: drawer.name,
  });
  return g;
}

function skipWord(slug, playerId = null) {
  const g = getGame(slug);
  if (g.phase !== 'drawing' || g.roundStage !== 'ready' || g.strokes.length > 0) {
    throw new Error('You can only skip before your first brushstroke!');
  }
  if (playerId && g.currentDrawer && playerId !== g.currentDrawer.id && playerId !== g.currentDrawer.charId) {
    throw new Error('Only the current artist can skip the secret word!');
  }
  g.currentPrompt = drawPrompt(g);
  setEvent(g, 'word-skipped', `🔄 ${g.currentDrawer?.name || 'Artist'} picked a fresh secret word!`);
  return g;
}

function startDrawingPhase(slug) {
  const g = getGame(slug);
  if (g.phase !== 'drawing') return g;
  if (g.roundStage === 'active') return g;
  g.roundStage = 'active';
  g.roundStartedAt = Date.now();
  g.roundEndsAt = g.roundStartedAt + g.roundSeconds * 1000;
  scheduleRoundTimeout(slug, g.roundNumber, g.roundSeconds * 1000);
  setEvent(g, 'drawing-started', `✏️ ${g.currentDrawer?.name || 'Artist'} started sketching — ${g.roundSeconds}s on the clock!`);
  return g;
}

// =========================================================================
// LIVE STROKE STREAMING (Synced over WebSockets across households!)
// =========================================================================
function isAuthorizedDrawer(g, playerId) {
  if (!g.currentDrawer) return false;
  if (!playerId) return true;
  return playerId === g.currentDrawer.id || playerId === g.currentDrawer.charId;
}

function startStroke(slug, { playerId = null, strokeId = null, color = '#1d2738', size = 13, points = [] } = {}) {
  const g = getGame(slug);
  if (g.phase !== 'drawing') return null;
  if (!isAuthorizedDrawer(g, playerId)) return null;

  const pts = sanitizePoints(points);
  if (!pts.length) return null;

  let startedClock = false;
  if (g.roundStage === 'ready') {
    startDrawingPhase(slug);
    startedClock = true;
  }

  if (g.strokes.length >= MAX_STROKES) {
    g.strokes.shift();
  }

  const stroke = {
    id: String(strokeId || uuidv4().slice(0, 8)).slice(0, 24),
    color: sanitizeColor(color),
    size: sanitizeBrushSize(size),
    points: pts,
  };
  g.strokes.push(stroke);
  g.strokeVersion += 1;
  g.updatedAt = Date.now();
  return { stroke, startedClock, strokeVersion: g.strokeVersion, game: g };
}

function appendStrokePoints(slug, { playerId = null, strokeId, points = [] } = {}) {
  const g = getGame(slug);
  if (g.phase !== 'drawing') return null;
  if (!isAuthorizedDrawer(g, playerId)) return null;
  const cleanId = String(strokeId || '').trim();
  const stroke = g.strokes.find((s) => s.id === cleanId);
  if (!stroke) return null;

  const pts = sanitizePoints(points);
  if (!pts.length) return null;

  const roomLeft = Math.max(0, MAX_POINTS_PER_STROKE - stroke.points.length);
  const clipped = pts.slice(0, roomLeft);
  if (!clipped.length) return null;

  stroke.points.push(...clipped);
  g.strokeVersion += 1;
  g.updatedAt = Date.now();
  return { strokeId: stroke.id, points: clipped, strokeVersion: g.strokeVersion, game: g };
}

function undoStroke(slug, { playerId = null } = {}) {
  const g = getGame(slug);
  if (g.phase !== 'drawing') return null;
  if (!isAuthorizedDrawer(g, playerId)) return null;
  const removed = g.strokes.pop();
  if (!removed) return null;
  g.strokeVersion += 1;
  g.updatedAt = Date.now();
  return { removedId: removed.id, strokeVersion: g.strokeVersion, game: g };
}

function clearCanvas(slug, { playerId = null } = {}) {
  const g = getGame(slug);
  if (g.phase !== 'drawing') return null;
  if (!isAuthorizedDrawer(g, playerId)) return null;
  g.strokes = [];
  g.strokeVersion += 1;
  g.updatedAt = Date.now();
  return { strokeVersion: g.strokeVersion, game: g };
}

// =========================================================================
// FAMILY GUESSING (Fuzzy / Close-Match Acceptance + Exact Answer Redaction!)
// =========================================================================
function submitGuess(slug, { playerId, charId, playerName, guessText } = {}) {
  const g = getGame(slug);
  if (g.phase !== 'drawing' || !g.currentPrompt) {
    throw new Error('Wait for the artist to start drawing before guessing!');
  }
  const rawText = String(guessText || '').trim().slice(0, 80);
  if (!rawText) throw new Error('Type a guess first!');

  const cleanPlayerId = String(charId || playerId || '').trim();
  const cleanName = String(playerName || 'Guest').trim().slice(0, 32) || 'Guest';

  if (g.currentDrawer && (cleanPlayerId === g.currentDrawer.id || cleanPlayerId === g.currentDrawer.charId)) {
    throw new Error("You're the artist this round — no spoiling your own doodle!");
  }

  let player = g.players.find((p) => (cleanPlayerId && (p.id === cleanPlayerId || p.charId === cleanPlayerId)) || p.name.toLowerCase() === cleanName.toLowerCase());
  if (!player) {
    const joined = joinPlayer(slug, { id: cleanPlayerId || undefined, charId: cleanPlayerId || undefined, name: cleanName });
    player = joined.player;
  }

  if (g.solvedBy.some((s) => s.playerId === player.id)) {
    return { alreadySolved: true, matched: false, close: false, points: 0, game: g };
  }

  const verdict = sPrompts.matchSketchGuess(rawText, g.currentPrompt);
  const now = Date.now();
  const rem = getSecondsLeft(g);

  if (verdict.matched) {
    const speedBonus = Math.round((rem / Math.max(1, g.roundSeconds)) * 100);
    const firstBonus = g.solvedBy.length === 0 ? 50 : 0;
    const points = 100 + speedBonus + firstBonus;
    const drawerBonus = g.solvedBy.length === 0 ? 75 : 30;

    player.score = (player.score || 0) + points;
    player.correctGuesses = (player.correctGuesses || 0) + 1;
    g.roundPoints[player.id] = (g.roundPoints[player.id] || 0) + points;

    const drawerRec = g.players.find((p) => p.id === g.currentDrawer?.id);
    if (drawerRec) {
      drawerRec.score = (drawerRec.score || 0) + drawerBonus;
      g.roundPoints[drawerRec.id] = (g.roundPoints[drawerRec.id] || 0) + drawerBonus;
    }

    g.solvedBy.push({
      playerId: player.id,
      charId: player.charId || player.id,
      playerName: player.name,
      points,
      at: now,
      secondsLeft: rem,
    });

    // REDACT exact answer in the shared guess feed so other guessers still have fun!
    const feedEntry = {
      id: uuidv4().slice(0, 8),
      playerId: player.id,
      charId: player.charId || player.id,
      playerName: player.name,
      text: `🎉 GUESSED IT! (+${points} pts)`,
      correct: true,
      close: false,
      points,
      at: now,
    };
    g.guesses.push(feedEntry);
    if (g.guesses.length > 40) g.guesses = g.guesses.slice(-40);

    // Cooperative "Family vs. Santa": First family solve wins the round immediately for Team Family!
    if (g.mode === 'coop-vs-santa') {
      g.coopScore.family += 1;
      g.santaComment = {
        id: uuidv4().slice(0, 8),
        text: `Ho Ho Ho! ${player.name} beat me to "${g.currentPrompt.word}"! Point for Team Family!`,
        guesses: [],
        isWin: true,
        isHint: false,
        aiPowered: false,
        audioUrl: null,
        at: now,
      };
      endRound(slug, 'family-beat-santa', {
        summaryText: `🤝 Team Family beats Santa! ${player.name} solved "${g.currentPrompt.word}" with ${rem}s left! (Family ${g.coopScore.family} – ${g.coopScore.santa} Santa)`,
      });
      return { matched: true, close: false, points, drawerBonus, roundEnded: true, entry: feedEntry, game: g };
    }

    setEvent(g, 'guess-correct', `🎉 ${player.name} guessed it! (+${points} pts)`, {
      playerId: player.id,
      playerName: player.name,
      points,
    });

    // End round early once every non-drawing player in the room has solved it!
    const eligibleGuessers = g.players.filter((p) => p.id !== g.currentDrawer?.id);
    const roundEnded = eligibleGuessers.length > 0 && g.solvedBy.length >= eligibleGuessers.length;
    if (roundEnded) {
      endRound(slug, 'all-guessed');
    }

    return { matched: true, close: false, points, drawerBonus, roundEnded, entry: feedEntry, game: g };
  }

  // Redact near-leaks if someone typed a super-close phrase containing the secret
  const containsSecret = sPrompts.containsSecretWord(rawText, g.currentPrompt);
  const safeDisplayText = containsSecret ? '🔥 Ooh, SO close!!' : rawText;

  const feedEntry = {
    id: uuidv4().slice(0, 8),
    playerId: player.id,
    charId: player.charId || player.id,
    playerName: player.name,
    text: safeDisplayText,
    correct: false,
    close: verdict.close || containsSecret,
    points: 0,
    at: now,
  };
  g.guesses.push(feedEntry);
  if (g.guesses.length > 40) g.guesses = g.guesses.slice(-40);
  g.updatedAt = now;

  return {
    matched: false,
    close: verdict.close || containsSecret,
    points: 0,
    entry: feedEntry,
    game: g,
  };
}

// =========================================================================
// SERVER-SIDE SVG -> PNG / JPEG RASTERIZER (1024px Keepsake + <=512px Vision)
// =========================================================================
function renderStrokesToSvg(strokes = [], width = 1024, height = 768) {
  const paths = [];
  for (const s of strokes || []) {
    const pts = Array.isArray(s.points) ? s.points : [];
    if (!pts.length) continue;
    const strokeWidth = Math.max(2, +((s.size || 13) * (width / 1000)).toFixed(2));
    const color = sanitizeColor(s.color);
    if (pts.length === 1) {
      const cx = +(pts[0][0] * width).toFixed(1);
      const cy = +(pts[0][1] * height).toFixed(1);
      const r = +(strokeWidth / 2).toFixed(1);
      paths.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" />`);
    } else {
      const d = pts
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${(p[0] * width).toFixed(1)},${(p[1] * height).toFixed(1)}`)
        .join(' ');
      paths.push(
        `<path d="${d}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" />`
      );
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="100%" height="100%" fill="#fffdf7" />
    ${paths.join('\n')}
  </svg>`;
}

async function renderStrokesToPngBuffer(strokes, { width = 1024, height = 768 } = {}) {
  const svg = renderStrokesToSvg(strokes, width, height);
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function renderStrokesToSnapshotJpeg(strokes, { width = 512, height = 384 } = {}) {
  const svg = renderStrokesToSvg(strokes, width, height);
  return sharp(Buffer.from(svg)).jpeg({ quality: 76 }).toBuffer();
}

async function exportOriginalDrawingDataUrl(slug, { width = 1024, height = 768 } = {}) {
  const g = getGame(slug);
  const pngBuf = await renderStrokesToPngBuffer(g.strokes, { width, height });
  return `data:image/png;base64,${pngBuf.toString('base64')}`;
}

// =========================================================================
// LIVE GEMINI VISION SANTA (Capped <=4 calls/round + GiftPass Budgeted!)
// =========================================================================
async function analyzeCanvasWithSanta(
  slug,
  { imageBase64 = null, force = false, village = null, giftPass = null } = {}
) {
  const g = getGame(slug);
  if (!g.active || g.phase !== 'drawing' || !g.currentPrompt) {
    return { skipped: true, reason: 'not-drawing', game: g };
  }
  if (!g.strokes.length) {
    return { skipped: true, reason: 'empty-canvas', game: g };
  }
  if (g.visionInFlight) {
    return { skipped: true, reason: 'in-flight', game: g };
  }

  const now = Date.now();
  const isGuessingMode = g.mode === 'beat-santa' || g.mode === 'coop-vs-santa';
  const minCooldownMs = isGuessingMode ? 4500 : 7500;
  if (!force && now - g.lastVisionAt < minCooldownMs) {
    return { skipped: true, reason: 'debounced', game: g };
  }
  if (!force && g.strokeVersion <= g.lastVisionStrokeVersion) {
    return { skipped: true, reason: 'no-new-strokes', game: g };
  }

  const resolvedVillage = village || (store.villageExists(g.slug) ? store.getVillage(g.slug) : null);
  const visionAllowed = sketchAudio.isSketchVisionAllowedForVillage(resolvedVillage);

  // Hard cap: max 4 Gemini Vision calls per round! Beyond 4 (or when Vision is off), use $0.00 local quip!
  if (!visionAllowed || g.roundVisionCount >= MAX_VISION_CALLS_PER_ROUND) {
    g.lastVisionAt = now;
    g.lastVisionStrokeVersion = g.strokeVersion;
    const fallbackText = sPrompts.getFallbackSantaQuip(g.mode, g.santaGuesses.length);
    g.santaGuesses.push(fallbackText.slice(0, 60));
    g.santaComment = {
      id: uuidv4().slice(0, 8),
      text: fallbackText,
      guesses: [],
      isWin: false,
      isHint: false,
      aiPowered: false,
      audioUrl: null,
      at: Date.now(),
    };
    setEvent(g, 'santa-comment', `🎅 Santa: "${fallbackText}"`, { santaComment: g.santaComment });
    return {
      skipped: false,
      matched: false,
      capped: g.roundVisionCount >= MAX_VISION_CALLS_PER_ROUND,
      fallback: true,
      santaComment: g.santaComment,
      game: g,
    };
  }

  const targetRound = g.roundNumber;
  const targetPromptId = g.currentPrompt.id;
  const visionSeq = g.roundVisionCount + 1;
  g.visionInFlight = true;
  g.lastVisionAt = now;
  const analyzedVersion = g.strokeVersion;

  let reservationId = null;
  try {
    // 1. Atomic reserve BEFORE calling Gemini Vision (action: 'sketchVision', $0.01)
    const resv = sketchAudio.reserveSketchBudget(giftPass, {
      village: resolvedVillage,
      action: 'sketchVision',
      dedupeKey: `sketch-vision:${g.slug}:r${targetRound}:v${visionSeq}`,
    });
    if (!resv || !resv.allowed) {
      const fallbackText = sPrompts.getFallbackSantaQuip(g.mode, g.santaGuesses.length);
      g.santaComment = {
        id: uuidv4().slice(0, 8),
        text: fallbackText,
        guesses: [],
        isWin: false,
        isHint: false,
        aiPowered: false,
        audioUrl: null,
        at: Date.now(),
      };
      return { skipped: false, matched: false, budgetPaused: true, santaComment: g.santaComment, game: g };
    }
    reservationId = resv.reservationId || null;

    // 2. Downscale snapshot to <=512px JPEG
    let jpegB64 = '';
    if (imageBase64 && typeof imageBase64 === 'string') {
      const clean = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
      if (clean.length > 64) {
        const buf = Buffer.from(clean, 'base64');
        const resized = await sharp(buf)
          .flatten({ background: { r: 255, g: 253, b: 247 } })
          .resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 76 })
          .toBuffer();
        jpegB64 = resized.toString('base64');
      }
    }
    if (!jpegB64) {
      const rendered = await renderStrokesToSnapshotJpeg(g.strokes, { width: 512, height: 384 });
      jpegB64 = rendered.toString('base64');
    }

    const secondsLeft = getSecondsLeft(g);
    const result = await sPrompts.santaInspectDrawingWithGemini({
      imageBase64: jpegB64,
      mimeType: 'image/jpeg',
      mode: g.mode,
      promptObj: g.currentPrompt,
      deck: g.deck,
      previousGuesses: g.santaGuesses,
      secondsLeft,
      drawerName: g.currentDrawer?.name || 'our artist',
    });

    // 3. Reconcile reservation immediately based on actual Gemini result
    if (reservationId) {
      if (result.aiPowered) {
        sketchAudio.reconcileSketchBudget(giftPass, reservationId, 'commit', 0.0025, `sketch-vision:r${targetRound}:v${visionSeq}`);
      } else if (result.hadUncertainAttempt) {
        sketchAudio.reconcileSketchBudget(giftPass, reservationId, 'uncertain', null, result.error || 'vision timeout');
      } else {
        sketchAudio.reconcileSketchBudget(giftPass, reservationId, 'release', 0, result.error || 'vision fallback');
      }
      reservationId = null;
    }

    if (result.aiPowered) {
      g.roundVisionCount += 1;
    }

    if (g.phase !== 'drawing' || g.roundNumber !== targetRound || g.currentPrompt?.id !== targetPromptId) {
      return { skipped: true, reason: 'stale-round', game: g };
    }

    g.lastVisionStrokeVersion = analyzedVersion;
    if (result.guesses?.length) {
      g.santaGuesses.push(...result.guesses);
    } else if (result.commentary) {
      g.santaGuesses.push(result.commentary.slice(0, 60));
    }
    if (g.santaGuesses.length > 10) g.santaGuesses = g.santaGuesses.slice(-10);

    // Optional single-flight disk-cached Santa voice clip (max 2 clips per round!)
    async function maybeSpeakSanta(lineText) {
      if (g.roundTtsCount >= sketchAudio.MAX_TTS_CLIPS_PER_ROUND) return null;
      if (!sketchAudio.isSketchTtsAllowedForVillage(resolvedVillage)) return null;
      const clip = await sketchAudio.ensureSantaClip({
        village: resolvedVillage,
        text: lineText,
        giftPass,
        roundNumber: targetRound,
      });
      if (clip && clip.ok && clip.audioUrl) {
        g.roundTtsCount += 1;
        return clip.audioUrl;
      }
      return null;
    }

    // Beat Santa win!
    if (g.mode === 'beat-santa' && result.matched) {
      const rem = getSecondsLeft(g);
      const earned = 100 + Math.round(rem * 2);
      const drawerRec = g.players.find((p) => p.id === g.currentDrawer?.id);
      if (drawerRec) {
        drawerRec.score = (drawerRec.score || 0) + earned;
        drawerRec.santaWins = (drawerRec.santaWins || 0) + 1;
        g.roundPoints[drawerRec.id] = (g.roundPoints[drawerRec.id] || 0) + earned;
      }
      const winLine = `HO HO HO! YES!! That's ${g.currentPrompt.word}! Amazing sketch, ${g.currentDrawer?.name || 'my friend'}!`;
      const audioUrl = await maybeSpeakSanta(winLine);
      g.santaComment = {
        id: uuidv4().slice(0, 8),
        text: `${winLine} (+${earned} pts!)`,
        guesses: [g.currentPrompt.word],
        isWin: true,
        isHint: false,
        aiPowered: Boolean(result.aiPowered),
        audioUrl,
        at: Date.now(),
      };
      endRound(slug, 'santa-guessed', {
        earned,
        summaryText: `🎅 Santa guessed "${g.currentPrompt.word}" with ${rem}s left! ${g.currentDrawer?.name || 'Artist'} wins +${earned} pts!`,
      });
      return { skipped: false, matched: true, earned, santaComment: g.santaComment, game: g };
    }

    // Cooperative Family vs. Santa: Santa beat the family!
    if (g.mode === 'coop-vs-santa' && result.matched) {
      const rem = getSecondsLeft(g);
      g.coopScore.santa += 1;
      const winLine = `HO HO HO! Santa got it first — it's ${g.currentPrompt.word}! Point for the North Pole!`;
      const audioUrl = await maybeSpeakSanta(winLine);
      g.santaComment = {
        id: uuidv4().slice(0, 8),
        text: winLine,
        guesses: [g.currentPrompt.word],
        isWin: true,
        isHint: false,
        aiPowered: Boolean(result.aiPowered),
        audioUrl,
        at: Date.now(),
      };
      endRound(slug, 'santa-beat-family', {
        summaryText: `🎅 Santa guessed "${g.currentPrompt.word}" before the family (${rem}s left)! (Family ${g.coopScore.family} – ${g.coopScore.santa} Santa)`,
      });
      return { skipped: false, matched: true, santaBeatFamily: true, santaComment: g.santaComment, game: g };
    }

    // Non-winning Santa commentary / heckle (speak up to 2 clips/round max!)
    const audioUrl = await maybeSpeakSanta(result.commentary);
    g.santaComment = {
      id: uuidv4().slice(0, 8),
      text: result.commentary,
      guesses: result.guesses || [],
      isWin: false,
      isHint: !isGuessingMode && secondsLeft <= 22,
      aiPowered: Boolean(result.aiPowered),
      audioUrl,
      at: Date.now(),
    };
    setEvent(g, 'santa-comment', `🎅 Santa: "${result.commentary}"`, {
      santaComment: g.santaComment,
    });

    return { skipped: false, matched: false, santaComment: g.santaComment, game: g };
  } catch (err) {
    if (reservationId) {
      sketchAudio.reconcileSketchBudget(giftPass, reservationId, 'uncertain', null, err.message || 'vision error');
    }
    return { skipped: true, reason: 'error', error: err.message, game: g };
  } finally {
    g.visionInFlight = false;
  }
}

// =========================================================================
// ROUND REVEAL, CUSTOM AI TOPICS, EXPLICIT OPT-IN MAGIC PAINTBRUSH & FINISH
// =========================================================================
function endRound(slug, outcome = 'ended', { earned = 0, summaryText = null } = {}) {
  const g = getGame(slug);
  clearRoundTimer(slug);
  if (g.phase === 'reveal' || g.phase === 'finished') return g;

  g.phase = 'reveal';
  g.roundStage = 'idle';
  g.roundEndedAt = Date.now();
  g.roundOutcome = outcome;

  const word = g.currentPrompt?.word || 'Mystery Doodle';
  const drawerName = g.currentDrawer?.name || 'Our artist';

  if (summaryText) {
    g.roundSummaryText = summaryText;
  } else if (outcome === 'all-guessed') {
    g.roundSummaryText = `🎉 Everyone guessed "${word}"! Brilliant sketching by ${drawerName}!`;
  } else if (outcome === 'time-up') {
    if (g.mode === 'coop-vs-santa') {
      if (g.solvedBy.length === 0) {
        g.coopScore.santa += 1;
        g.roundSummaryText = `⏰ Time's up! Santa takes the round — the word was "${word}"! (Family ${g.coopScore.family} – ${g.coopScore.santa} Santa)`;
      } else {
        g.roundSummaryText = `🎉 Team Family solved "${word}"! (Family ${g.coopScore.family} – ${g.coopScore.santa} Santa)`;
      }
    } else if (g.mode === 'beat-santa') {
      g.roundSummaryText = `⏰ Time's up! Santa was stumped by "${word}" — save your doodle or turn it into an ornament!`;
      g.santaComment = {
        id: uuidv4().slice(0, 8),
        text: `Ho Ho Ho! You stumped old Santa — it was ${word}! What a classic doodle!`,
        guesses: [],
        isWin: false,
        isHint: false,
        aiPowered: false,
        audioUrl: null,
        at: Date.now(),
      };
    } else if (g.solvedBy.length > 0) {
      g.roundSummaryText = `⏰ Time's up! The word was "${word}" — ${g.solvedBy.length} ${g.solvedBy.length === 1 ? 'player' : 'players'} nailed it!`;
    } else {
      g.roundSummaryText = `⏰ Time's up! The secret word was "${word}"!`;
    }
  } else {
    g.roundSummaryText = `🎨 Round Complete! The secret prompt was "${word}"!`;
  }

  setEvent(g, 'round-reveal', g.roundSummaryText, {
    outcome,
    word,
    earned,
    drawerName,
  });
  return g;
}

function applyCustomTopicPack(slug, pack) {
  const g = getGame(slug);
  if (!pack || !Array.isArray(pack.prompts) || !pack.prompts.length) {
    throw new Error('No prompts in custom holiday topic pack');
  }
  g.customPackTitle = pack.packTitle || pack.topic || 'Custom Holiday Topic';
  g.customQueue = [...pack.prompts];
  g.deck = 'custom';

  if (g.phase === 'drawing' && g.roundStage === 'ready' && g.strokes.length === 0) {
    g.currentPrompt = g.customQueue.shift();
    setEvent(g, 'custom-pack', `✨ Custom Holiday Topic "${g.customPackTitle}" loaded! New secret word ready!`);
  } else {
    setEvent(g, 'custom-pack', `✨ Custom Holiday Topic "${g.customPackTitle}" (${pack.prompts.length} prompts) ready for next round!`);
  }
  return g;
}

/**
 * Explicit opt-in Santa's Magic Paintbrush (backend budget enforced via sketchGlowUp).
 * - NEVER called automatically.
 * - Requires explicit confirmedOptIn === true.
 * - Preserves untouched originalDrawingDataUrl alongside glowUpDataUrl.
 * - Metered via giftPass.reserveAction('sketchGlowUp') + reconcileReservation.
 */
async function generateMagicGlowUp(slug, { confirmedOptIn = false, village = null, giftPass = null } = {}) {
  const g = getGame(slug);
  if (!confirmedOptIn) {
    const err = new Error('Please tap Santa’s Magic Paintbrush to confirm before painting this storybook glow-up.');
    err.status = 400;
    throw err;
  }
  if (!g.strokes.length) {
    const err = new Error('Draw something on the canvas first before using Santa’s Magic Paintbrush!');
    err.status = 400;
    throw err;
  }
  const resolvedVillage = village || (store.villageExists(g.slug) ? store.getVillage(g.slug) : null);
  if (!sketchAudio.isSketchGlowUpAllowedForVillage(resolvedVillage, { hasTestFal: Boolean(testFalClient) })) {
    const err = new Error('Santa’s Magic Paintbrush is resting right now — your original drawing is ready to save and hang on our tree!');
    err.status = 403;
    throw err;
  }

  // Idempotent return if this exact round + strokeVersion already has a Glow-Up!
  if (
    g.magicGlowUp.status === 'ready' &&
    g.magicGlowUp.roundNumber === g.roundNumber &&
    g.magicGlowUp.glowUpDataUrl &&
    g.magicGlowUp.strokeVersion === g.strokeVersion
  ) {
    return {
      ok: true,
      cached: true,
      originalDrawingDataUrl: g.magicGlowUp.originalDrawingDataUrl,
      glowUpDataUrl: g.magicGlowUp.glowUpDataUrl,
      word: g.currentPrompt?.word || 'Holiday Doodle',
    };
  }

  const targetRound = g.roundNumber;
  const targetStrokeVer = g.strokeVersion;
  const word = g.currentPrompt?.word || 'Holiday Surprise';
  const drawerName = g.currentDrawer?.name || 'our artist';

  const originalPng = await renderStrokesToPngBuffer(g.strokes, { width: 1024, height: 768 });
  const originalDrawingDataUrl = `data:image/png;base64,${originalPng.toString('base64')}`;

  const resv = sketchAudio.reserveSketchBudget(giftPass, {
    village: resolvedVillage,
    action: 'sketchGlowUp',
    dedupeKey: `sketch-glowup:${g.slug}:r${targetRound}:v${targetStrokeVer}`,
  });
  if (!resv || !resv.allowed) {
    const err = new Error('Santa’s Magic Paintbrush elves are taking a quick breather — your original drawing is safe and ready to hang on our tree!');
    err.status = resv?.status || 429;
    err.budgetReached = true;
    throw err;
  }
  const reservationId = resv.reservationId || null;

  g.magicGlowUp = {
    status: 'generating',
    roundNumber: targetRound,
    strokeVersion: targetStrokeVer,
    originalDrawingDataUrl,
    glowUpDataUrl: null,
    doodleUrl: null,
    magicUrl: null,
    error: null,
    estCostUsd: 0.12,
    at: Date.now(),
  };
  emitBroadcast(g.slug, { type: 'sketch:state', sketch: getPublicState(g.slug, { includeStrokes: false, village: resolvedVillage }) });

  try {
    const activeFal = testFalClient || fal;
    if (!testFalClient) {
      fal.config({
        credentials: (process.env.FAL_KEY || '').trim(),
        requestMiddleware: async (request) => ({
          ...request,
          headers: { ...FAL_PRIVACY_HEADERS, ...(request.headers || {}) },
        }),
      });
    }

    const uploadedUrl = await activeFal.storage.upload(new Blob([originalPng], { type: 'image/png' }));
    const prompt = [
      `Transform this charming finger-drawn holiday doodle of "${word}" by ${drawerName} into a cozy, handcrafted heirloom Christmas storybook illustration / glowing keepsake ornament artwork.`,
      `Faithfully preserve the EXACT joyful shapes, pose, composition, colors, and whimsical charm of the original child/family drawing — elevate the lines into warm hand-painted gouache & golden storybook glow.`,
      `Warm snowy holiday bokeh background, cozy 2700K candlelight, zero text, zero watermarks, family-friendly.`,
    ].join(' ');

    const res = await activeFal.subscribe('google/nano-banana-3/edit', {
      input: {
        prompt,
        image_urls: [uploadedUrl],
        background: 'opaque',
        output_format: 'png',
        aspect_ratio: '4:3',
        resolution: '2K',
        thinking_level: 'minimal',
      },
      storageSettings: { expiresIn: FAL_LIFECYCLE_SECONDS },
      headers: { ...FAL_PRIVACY_HEADERS },
    });

    const outUrl = res?.data?.images?.[0]?.url;
    if (!outUrl) throw new Error('Nano Banana 3 returned no Magic Paintbrush artwork');

    const fetchFn = testFetchOverride || global.fetch;
    const imgRes = await fetchFn(outUrl);
    if (!imgRes.ok) throw new Error(`Failed to download Magic Paintbrush artwork (${imgRes.status})`);
    const rawBuf = Buffer.from(await imgRes.arrayBuffer());
    const finalPng = await sharp(rawBuf)
      .resize({ width: 1200, height: 900, fit: 'inside', withoutEnlargement: true })
      .png({ compressionLevel: 8 })
      .toBuffer();
    const glowUpDataUrl = `data:image/png;base64,${finalPng.toString('base64')}`;

    if (reservationId) {
      sketchAudio.reconcileSketchBudget(giftPass, reservationId, 'commit', 0.12, `sketch-glowup:r${targetRound}`);
    }

    g.magicGlowUp = {
      status: 'ready',
      roundNumber: targetRound,
      strokeVersion: targetStrokeVer,
      originalDrawingDataUrl,
      glowUpDataUrl,
      doodleUrl: null,
      magicUrl: null,
      error: null,
      estCostUsd: 0.12,
      at: Date.now(),
    };
    setEvent(g, 'magic-glowup-ready', `✨ Santa’s Magic Paintbrush transformed "${word}"! Original drawing kept untouched!`);
    emitBroadcast(g.slug, { type: 'sketch:state', sketch: getPublicState(g.slug, { includeStrokes: false, village: resolvedVillage }) });

    return {
      ok: true,
      cached: false,
      originalDrawingDataUrl,
      glowUpDataUrl,
      word,
    };
  } catch (err) {
    if (reservationId) {
      const outcome = err?.status && err.status >= 400 && err.status < 500 ? 'release' : 'uncertain';
      sketchAudio.reconcileSketchBudget(giftPass, reservationId, outcome, null, err.message || 'Magic Glow-Up failed');
    }
    g.magicGlowUp = {
      status: 'error',
      roundNumber: targetRound,
      strokeVersion: targetStrokeVer,
      originalDrawingDataUrl,
      glowUpDataUrl: null,
      doodleUrl: null,
      magicUrl: null,
      error: err.message || 'Magic Paintbrush hiccupped — your original drawing is safe!',
      estCostUsd: 0.12,
      at: Date.now(),
    };
    emitBroadcast(g.slug, { type: 'sketch:state', sketch: getPublicState(g.slug, { includeStrokes: false, village: resolvedVillage }) });
    throw err;
  }
}

function finishGame(slug) {
  const g = getGame(slug);
  clearRoundTimer(slug);
  g.phase = 'finished';
  g.roundStage = 'idle';
  const sorted = [...g.players].sort((a, b) => (b.score || 0) - (a.score || 0));
  const winner = sorted[0] || null;
  let msg = winner
    ? `🏆 ${winner.name} wins Santa's Sketch & Guess with ${winner.score} points!`
    : "🏆 What a Santa's Sketch & Guess finale!";
  if (g.mode === 'coop-vs-santa') {
    if (g.coopScore.family > g.coopScore.santa) {
      msg = `🏆 TEAM FAMILY WINS! Final score: Family ${g.coopScore.family} – ${g.coopScore.santa} Santa!`;
    } else if (g.coopScore.santa > g.coopScore.family) {
      msg = `🎅 Santa snuck away with the trophy (${g.coopScore.santa} – ${g.coopScore.family})! Rematch!`;
    } else {
      msg = `🤝 A holiday tie! Family ${g.coopScore.family} – ${g.coopScore.santa} Santa!`;
    }
  }
  setEvent(g, 'finished', msg, {
    winnerName: winner?.name || null,
    winnerScore: winner?.score || 0,
  });
  return g;
}

module.exports = {
  FESTIVE_COLORS,
  BRUSH_SIZES,
  MAX_VISION_CALLS_PER_ROUND,
  setBroadcastCallback,
  getGame,
  getPublicState,
  getDrawerSecret,
  openGame,
  closeGame,
  resetToLobby,
  updateConfig,
  joinPlayer,
  leavePlayer,
  addAllVillageCast,
  startGame,
  startNextRound,
  skipWord,
  startDrawingPhase,
  startStroke,
  appendStrokePoints,
  undoStroke,
  clearCanvas,
  submitGuess,
  analyzeCanvasWithSanta,
  endRound,
  applyCustomTopicPack,
  generateMagicGlowUp,
  exportOriginalDrawingDataUrl,
  finishGame,
  renderStrokesToSvg,
  renderStrokesToPngBuffer,
  renderStrokesToSnapshotJpeg,
  resetGameInstanceForTesting,
  __setFalClientForTesting,
  __setFetchImplForTesting,
};
