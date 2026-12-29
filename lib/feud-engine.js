// Holiday / Family Feud — Authoritative Multiplayer Game Engine
// Supports Three Clean Roles (Player, Game Director [No Spoilers], Live MC [Secret Cue Card]),
// 1-step Undo stack, human-first Auto-Split & Fast Money P1/P2 selection, server-authoritative Fast Money timer,
// host disconnect recovery, stale-AI guards, localized family branding, and disk persistence across restarts.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const qBank = require('./feud-questions');
const feudAudio = require('./feud-audio');
const store = require('./store');
const compliance = require('./compliance');
const familyGate = require('./family-gate');

const DEFAULT_MAX_TEAM_SIZE = 25;
const MAX_UNDO_STACK = 10;
const STALE_MATCH_MS = 6 * 60 * 60 * 1000; // 6 hours
const gamesByVillage = new Map();
const fmTimersByVillage = new Map();
const persistTimersByVillage = new Map();

let onAutoUpdateCallback = null;
let onlineCharIdsProvider = null;
let hostOnlineProvider = null;

function setOnAutoUpdate(fn) {
  onAutoUpdateCallback = typeof fn === 'function' ? fn : null;
}

function setOnlineCharIdsProvider(fn) {
  onlineCharIdsProvider = typeof fn === 'function' ? fn : null;
}

function setHostOnlineProvider(fn) {
  hostOnlineProvider = typeof fn === 'function' ? fn : null;
}

function getHostStaleMs() {
  const n = Number(process.env.FEUD_HOST_STALE_MS);
  return Number.isFinite(n) && n >= 50 ? n : 15000;
}

function getBrandingForSlug(slug) {
  const village = store.getVillage(slug);
  const title =
    village?.partyTitle && village.partyTitle !== 'Holiday World'
      ? `${village.partyTitle} Feud`
      : 'Holiday Feud';

  return {
    isFamilyLocalized: false,
    brandingTitle: title,
    brandingSubtitle: 'North Pole Game Show Studio',
    defaultCategories: ['all'],
    defaultTeams: [
      { id: 'team-1', name: 'Team North Pole', emoji: '🎄', color: '#c4322d', score: 0, members: [] },
      { id: 'team-2', name: 'Team Wonderland', emoji: '❄️', color: '#1d5938', score: 0, members: [] },
    ],
  };
}

function defaultHostControl() {
  return {
    holderId: null,
    holderName: null,
    holderCharId: null,
    holderIsAdmin: false,
    mode: 'director', // 'director' (No Spoilers — Play Along) | 'mc' (Live MC Secret Cue Card)
    claimedAt: null,
    lastSeenAt: null,
  };
}

function makeSessionId() {
  return `feud-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function createInitialGame(slug) {
  const brand = getBrandingForSlug(slug);
  return {
    slug,
    sessionId: makeSessionId(),
    active: false, // true when Feud stage is live
    phase: 'lobby', // lobby | faceoff | play-or-pass | playing | steal | round-end | fast-money | victory
    judgeMode: 'hybrid', // 'hybrid' (smart auto-judge) | 'host' (manual MC)
    hostVoiceId: 'star', // synced broadcast ElevenLabs host persona ('star' | 'santa' | 'cowboy' | 'elf' | 'custom' | 'off')
    categories: [...brand.defaultCategories],
    totalRounds: 4,
    maxTeamSize: DEFAULT_MAX_TEAM_SIZE,
    fastMoneyEnabled: true,
    hostPlayerName: null,
    hostControl: defaultHostControl(),
    teams: brand.defaultTeams.map((t) => ({ ...t, members: [] })),
    teamNameSuggestionSeed: 0,
    roundNumber: 0,
    roundEpoch: 0, // increments on every round/question/phase transition to discard stale async AI/audio results
    turnEpoch: 0, // increments on every reveal/strike/undo/play-or-pass to prevent stale AI guess mutations
    multiplier: 1,
    suddenDeath: false,
    questionQueue: [],
    usedQuestionIds: [],
    currentQuestion: null, // full internal question object (NEVER leak unrevealed to public!)
    revealedIndices: [],
    roundPot: 0,
    strikes: 0,
    controllingTeamId: null,
    stealingTeamId: null,
    roundWinnerTeamId: null,
    roundSummaryText: '',
    faceoff: {
      buzzerOpen: false,
      buzzedTeamId: null,
      buzzedPlayer: null,
      buzzedAt: null,
      firstTeamId: null,
      firstRank: null, // 0-indexed answer rank found by first team (0 = #1!)
      firstTeamMissed: false,
      awaitingRebuttal: false,
      rebuttalTeamId: null,
      winnerTeamId: null,
    },
    pendingGuess: null, // { id, teamId, playerName, charId, text, suggestedIndex, suggestedText, confidence, alreadyRevealed, at }
    lastEvent: null, // { id, kind, message, teamId, playerName, answerIndex, points, strikeCount, hostReaction, at }
    lastAudioEvent: null, // { eventId, clipId, audioUrl, caption, voiceId, hostName, hostEmoji, category, startAtServerMs, createdAt }
    lastAudioTriggeredEventId: null,
    fastMoney: null,
    matchStats: {}, // keyed by charId -> per-match stats for Game MVP spotlight!
    statsFinalized: false,
    undoStack: [],
    isStaleMatch: false,
    updatedAt: Date.now(),
  };
}

// =========================================================================
// DISK PERSISTENCE ACROSS SERVER RESTARTS (Debounced Atomic JSON per Village)
// =========================================================================
function getPersistPath(slug) {
  const { dir } = store.getVillageDir(slug);
  return path.join(dir, 'feud-active.json');
}

function serializeGameForDisk(g) {
  return {
    version: 3,
    savedAt: Date.now(),
    slug: g.slug,
    sessionId: g.sessionId || makeSessionId(),
    active: Boolean(g.active),
    phase: g.phase,
    judgeMode: g.judgeMode,
    hostVoiceId: g.hostVoiceId || 'star',
    categories: g.categories,
    totalRounds: g.totalRounds,
    maxTeamSize: g.maxTeamSize,
    fastMoneyEnabled: g.fastMoneyEnabled,
    hostPlayerName: g.hostPlayerName,
    hostControl: g.hostControl ? { ...g.hostControl } : defaultHostControl(),
    teams: g.teams,
    roundNumber: g.roundNumber,
    multiplier: g.multiplier,
    suddenDeath: Boolean(g.suddenDeath),
    questionQueue: g.questionQueue,
    usedQuestionIds: g.usedQuestionIds,
    currentQuestion: g.currentQuestion,
    revealedIndices: g.revealedIndices,
    roundPot: g.roundPot,
    strikes: g.strikes,
    controllingTeamId: g.controllingTeamId,
    stealingTeamId: g.stealingTeamId,
    roundWinnerTeamId: g.roundWinnerTeamId,
    roundSummaryText: g.roundSummaryText,
    faceoff: g.faceoff,
    pendingGuess: g.pendingGuess,
    lastEvent: g.lastEvent,
    fastMoney: g.fastMoney,
    matchStats: g.matchStats,
    statsFinalized: Boolean(g.statsFinalized),
    updatedAt: g.updatedAt,
  };
}

function writePersistSync(slug) {
  const g = gamesByVillage.get(slug);
  if (!g) return;
  if (store.isVillageDeleted(slug)) return;
  try {
    const filePath = getPersistPath(slug);
    if (!g.active && g.phase === 'lobby' && !g.teams[0].members.length && !g.teams[1].members.length) {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      return;
    }
    const tmp = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(serializeGameForDisk(g), null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    console.error(`Failed persisting Feud match for ${slug}:`, err.message);
  }
}

function schedulePersist(slug) {
  if (persistTimersByVillage.has(slug)) {
    clearTimeout(persistTimersByVillage.get(slug));
  }
  const timer = setTimeout(() => {
    persistTimersByVillage.delete(slug);
    writePersistSync(slug);
  }, 120);
  if (timer.unref) timer.unref();
  persistTimersByVillage.set(slug, timer);
}

function flushPersist(slug) {
  if (persistTimersByVillage.has(slug)) {
    clearTimeout(persistTimersByVillage.get(slug));
    persistTimersByVillage.delete(slug);
  }
  writePersistSync(slug);
}

function removePersistedMatch(slug) {
  if (persistTimersByVillage.has(slug)) {
    clearTimeout(persistTimersByVillage.get(slug));
    persistTimersByVillage.delete(slug);
  }
  try {
    const filePath = getPersistPath(slug);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (_) {}
}

function tryLoadPersistedGame(slug) {
  if (store.isVillageDeleted(slug) || !store.villageExists(slug)) return null;
  try {
    const filePath = getPersistPath(slug);
    if (!fs.existsSync(filePath)) return null;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.teams) || raw.teams.length < 2) {
      return null;
    }
    const base = createInitialGame(slug);
    const restored = {
      ...base,
      ...raw,
      slug,
      hostControl: { ...defaultHostControl(), ...(raw.hostControl || {}) },
      faceoff: { ...base.faceoff, ...(raw.faceoff || {}) },
      teams: raw.teams.slice(0, 2).map((t, idx) => ({
        ...base.teams[idx],
        ...t,
        score: Number(t.score) || 0,
        members: Array.isArray(t.members) ? t.members : [],
      })),
      revealedIndices: Array.isArray(raw.revealedIndices) ? raw.revealedIndices : [],
      questionQueue: Array.isArray(raw.questionQueue) ? raw.questionQueue : [],
      usedQuestionIds: Array.isArray(raw.usedQuestionIds) ? raw.usedQuestionIds : [],
      matchStats: raw.matchStats && typeof raw.matchStats === 'object' ? raw.matchStats : {},
      undoStack: [],
      isStaleMatch: Boolean(raw.active && raw.savedAt && Date.now() - raw.savedAt > STALE_MATCH_MS),
    };
    return restored;
  } catch (err) {
    console.warn(`Ignoring corrupt Feud snapshot for ${slug}:`, err.message);
    return null;
  }
}

const CUSTOM_FAMILY_CATEGORY_META = {
  id: 'custom-family',
  name: 'Family Custom',
  emoji: '✨',
  desc: 'Your imported family & Grok boards',
};
const customBoardsByVillage = new Map(); // slug -> { mainQuestions: [], fastMoney: [] }
const topicRequestsByVillage = new Map(); // slug -> [ { id, topic, requestedBy, charId, voterIds, status, createdAt } ]

function customBoardsPath(slug) {
  try {
    const { dir } = store.getVillageDir(slug);
    return dir ? path.join(dir, 'feud-custom-boards.json') : null;
  } catch (_) {
    return null;
  }
}

function topicRequestsPath(slug) {
  try {
    const { dir } = store.getVillageDir(slug);
    return dir ? path.join(dir, 'feud-topics.json') : null;
  } catch (_) {
    return null;
  }
}

function atomicWriteJson(filePath, payload) {
  if (!filePath) return;
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2));
  fs.renameSync(tmp, filePath);
}

function getCustomBoards(slug) {
  if (customBoardsByVillage.has(slug)) return customBoardsByVillage.get(slug);
  let loaded = { mainQuestions: [], fastMoney: [] };
  try {
    const p = customBoardsPath(slug);
    if (p && fs.existsSync(p)) {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (raw && typeof raw === 'object') {
        loaded = {
          mainQuestions: Array.isArray(raw.mainQuestions) ? raw.mainQuestions.slice(0, 50) : [],
          fastMoney: Array.isArray(raw.fastMoney) ? raw.fastMoney.slice(0, 30) : [],
        };
      }
    }
  } catch (_) {}
  customBoardsByVillage.set(slug, loaded);
  return loaded;
}

function saveCustomBoards(slug, data) {
  customBoardsByVillage.set(slug, data);
  try {
    atomicWriteJson(customBoardsPath(slug), data);
  } catch (err) {
    console.warn(`Failed to save custom Feud boards for ${slug}:`, err.message);
  }
}

function importCustomBoards(slug, rawJson, { author = 'Family Host' } = {}) {
  const parsed = qBank.parseAndNormalizeCustomBoards(rawJson, { author });
  const existing = getCustomBoards(slug);
  const existingPrompts = new Set(existing.mainQuestions.map((b) => qBank.normalizeText(b.prompt)));
  const existingFmPrompts = new Set(existing.fastMoney.map((b) => qBank.normalizeText(b.prompt)));

  const freshMain = parsed.mainQuestions.filter((b) => !existingPrompts.has(qBank.normalizeText(b.prompt)));
  const freshFm = parsed.fastMoney.filter((b) => !existingFmPrompts.has(qBank.normalizeText(b.prompt)));

  const next = {
    mainQuestions: [...freshMain, ...existing.mainQuestions].slice(0, 50),
    fastMoney: [...freshFm, ...existing.fastMoney].slice(0, 30),
  };
  saveCustomBoards(slug, next);

  const g = getGame(slug);
  setEvent(
    g,
    'custom-boards-imported',
    `📥 Imported ${freshMain.length} board${freshMain.length === 1 ? '' : 's'}${freshFm.length ? ` + ${freshFm.length} Fast Money` : ''}!`
  );
  schedulePersist(slug);
  return {
    addedMain: freshMain.length,
    addedFastMoney: freshFm.length,
    totalMain: next.mainQuestions.length,
    totalFastMoney: next.fastMoney.length,
    boards: next.mainQuestions.map((b) => ({
      id: b.id,
      prompt: b.prompt,
      category: b.category,
      answerCount: b.answers.length,
      addedBy: b.addedBy || 'Family Host',
    })),
  };
}

function saveAiCustomBoard(slug, board, { author = 'AI Studio' } = {}) {
  if (!board || !board.prompt || !Array.isArray(board.answers) || board.answers.length < 3) {
    return null;
  }
  const existing = getCustomBoards(slug);
  const normPrompt = qBank.normalizeText(board.prompt);
  const duplicate = existing.mainQuestions.find((b) => qBank.normalizeText(b.prompt) === normPrompt);
  if (duplicate) return duplicate;

  const saved = {
    id: board.id || `ai-${Date.now().toString(36)}`,
    category: 'custom-family',
    prompt: String(board.prompt).trim().slice(0, 140),
    hostQuip: String(board.hostQuip || 'Survey says…!').trim().slice(0, 160),
    answers: board.answers,
    aiGenerated: true,
    customImported: true,
    topic: board.topic ? String(board.topic).slice(0, 120) : undefined,
    addedBy: String(author || 'AI Studio').slice(0, 28),
    addedAt: Date.now(),
  };
  const next = {
    mainQuestions: [saved, ...existing.mainQuestions].slice(0, 50),
    fastMoney: existing.fastMoney,
  };
  saveCustomBoards(slug, next);
  return saved;
}

function deleteCustomBoard(slug, boardId) {
  const existing = getCustomBoards(slug);
  const before = existing.mainQuestions.length + existing.fastMoney.length;
  const next = {
    mainQuestions: existing.mainQuestions.filter((b) => b.id !== boardId),
    fastMoney: existing.fastMoney.filter((b) => b.id !== boardId),
  };
  saveCustomBoards(slug, next);
  return { removed: next.mainQuestions.length + next.fastMoney.length < before, totalMain: next.mainQuestions.length };
}

function findBoardById(slug, boardId) {
  if (!boardId) return null;
  const custom = getCustomBoards(slug);
  return (
    custom.mainQuestions.find((b) => b.id === boardId) ||
    qBank.MAIN_QUESTIONS.find((b) => b.id === boardId) ||
    null
  );
}

function getTopicRequests(slug) {
  if (topicRequestsByVillage.has(slug)) return topicRequestsByVillage.get(slug);
  let loaded = [];
  try {
    const p = topicRequestsPath(slug);
    if (p && fs.existsSync(p)) {
      const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (Array.isArray(raw)) loaded = raw.slice(0, 30);
    }
  } catch (_) {}
  topicRequestsByVillage.set(slug, loaded);
  return loaded;
}

function saveTopicRequests(slug, list) {
  const trimmed = list.slice(0, 30);
  topicRequestsByVillage.set(slug, trimmed);
  try {
    atomicWriteJson(topicRequestsPath(slug), trimmed);
  } catch (err) {
    console.warn(`Failed to save Feud topic requests for ${slug}:`, err.message);
  }
}

function getPublicTopicRequests(slug) {
  const list = getTopicRequests(slug);
  const extraBoards = getCustomBoards(slug).mainQuestions;
  return list
    .filter((r) => r && r.status !== 'dismissed')
    .sort((a, b) => (b.voterIds?.length || 1) - (a.voterIds?.length || 1) || (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 15)
    .map((r) => ({
      id: r.id,
      topic: r.topic,
      requestedBy: r.requestedBy || 'Family',
      votes: Array.isArray(r.voterIds) ? Math.max(1, r.voterIds.length) : 1,
      status: r.status || 'open',
      createdAt: r.createdAt || 0,
      matches: qBank.searchBoardsByTopic(r.topic, extraBoards, 3),
    }));
}

function submitTopicRequest(slug, { topic, requestedBy = 'Family', charId = null, clientId = null } = {}) {
  const clean = String(topic || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (clean.length < 2) {
    const err = new Error('Type a topic idea (at least 2 characters)!');
    err.status = 400;
    throw err;
  }
  const list = [...getTopicRequests(slug)];
  const norm = qBank.normalizeText(clean);
  const voterKey = String(clientId || charId || requestedBy || 'anon');
  const existing = list.find((r) => r.status !== 'dismissed' && qBank.normalizeText(r.topic) === norm);
  if (existing) {
    if (!Array.isArray(existing.voterIds)) existing.voterIds = [];
    if (!existing.voterIds.includes(voterKey)) existing.voterIds.push(voterKey);
    saveTopicRequests(slug, list);
    return { request: existing, deduplicated: true };
  }
  const reqObj = {
    id: `tr-${uuidv4().slice(0, 8)}`,
    topic: clean,
    requestedBy: String(requestedBy || 'Family').trim().slice(0, 24) || 'Family',
    charId: charId || null,
    voterIds: [voterKey],
    status: 'open',
    createdAt: Date.now(),
  };
  list.unshift(reqObj);
  saveTopicRequests(slug, list);
  const g = getGame(slug);
  g.updatedAt = Date.now();
  return { request: reqObj, deduplicated: false };
}

function voteTopicRequest(slug, { requestId, voterId } = {}) {
  const list = [...getTopicRequests(slug)];
  const target = list.find((r) => r.id === requestId && r.status !== 'dismissed');
  if (!target) {
    const err = new Error('Topic request not found.');
    err.status = 404;
    throw err;
  }
  if (!Array.isArray(target.voterIds)) target.voterIds = [];
  const key = String(voterId || 'anon');
  const idx = target.voterIds.indexOf(key);
  let voted = true;
  if (idx >= 0 && target.voterIds.length > 1) {
    target.voterIds.splice(idx, 1);
    voted = false;
  } else if (idx < 0) {
    target.voterIds.push(key);
    voted = true;
  }
  saveTopicRequests(slug, list);
  const g = getGame(slug);
  g.updatedAt = Date.now();
  return { voted, votes: target.voterIds.length };
}

function dismissTopicRequest(slug, requestId) {
  const list = getTopicRequests(slug).filter((r) => r.id !== requestId);
  saveTopicRequests(slug, list);
  const g = getGame(slug);
  g.updatedAt = Date.now();
  return { dismissed: true };
}

function queueBoardForNextRound(slug, { boardId, requestId = null, playNow = false } = {}) {
  const g = getGame(slug);
  const board = findBoardById(slug, boardId);
  if (!board) {
    const err = new Error('Selected survey board not found.');
    err.status = 404;
    throw err;
  }
  if (requestId) {
    const list = [...getTopicRequests(slug)];
    const reqItem = list.find((r) => r.id === requestId);
    if (reqItem) {
      reqItem.status = playNow ? 'played' : 'queued';
      saveTopicRequests(slug, list);
    }
  }
  if (playNow && ['faceoff', 'play-or-pass', 'playing', 'steal', 'round-end'].includes(g.phase)) {
    return injectCustomQuestion(slug, board);
  }
  // Put at the front of the upcoming question queue so the very next round plays this board!
  g.questionQueue = [board, ...(g.questionQueue || []).filter((q) => q.id !== board.id)];
  g.queuedBoardPrompt = board.prompt;
  setEvent(g, 'board-queued', `📋 Queued next round: "${board.prompt}"`);
  schedulePersist(slug);
  return g;
}

function clearMemoryCacheForTesting(slug = null) {
  if (slug) {
    clearFastMoneyTimer(slug);
    if (persistTimersByVillage.has(slug)) {
      clearTimeout(persistTimersByVillage.get(slug));
      persistTimersByVillage.delete(slug);
    }
    gamesByVillage.delete(slug);
    customBoardsByVillage.delete(slug);
    topicRequestsByVillage.delete(slug);
  } else {
    for (const k of [...fmTimersByVillage.keys()]) clearFastMoneyTimer(k);
    for (const t of persistTimersByVillage.values()) clearTimeout(t);
    persistTimersByVillage.clear();
    gamesByVillage.clear();
    customBoardsByVillage.clear();
    topicRequestsByVillage.clear();
  }
}

function getGame(slug) {
  if (!gamesByVillage.has(slug)) {
    const restored = tryLoadPersistedGame(slug);
    const g = restored || createInitialGame(slug);
    gamesByVillage.set(slug, g);
    if (restored && g.phase === 'fast-money' && g.fastMoney) {
      checkFastMoneyExpiry(slug, { broadcast: false });
      armFastMoneyTimer(slug);
    }
  }
  return gamesByVillage.get(slug);
}

// =========================================================================
// UNDO SNAPSHOT STACK
// =========================================================================
function cloneValue(val) {
  if (val === null || val === undefined) return val;
  return JSON.parse(JSON.stringify(val));
}

function pushUndoSnapshot(g, label) {
  if (!Array.isArray(g.undoStack)) g.undoStack = [];
  const snapshot = cloneValue({
    phase: g.phase,
    roundNumber: g.roundNumber,
    multiplier: g.multiplier,
    suddenDeath: g.suddenDeath,
    currentQuestion: g.currentQuestion,
    revealedIndices: g.revealedIndices,
    roundPot: g.roundPot,
    strikes: g.strikes,
    controllingTeamId: g.controllingTeamId,
    stealingTeamId: g.stealingTeamId,
    roundWinnerTeamId: g.roundWinnerTeamId,
    roundSummaryText: g.roundSummaryText,
    faceoff: g.faceoff,
    pendingGuess: g.pendingGuess,
    teams: g.teams,
    fastMoney: g.fastMoney,
    matchStats: g.matchStats,
    statsFinalized: g.statsFinalized,
  });
  g.undoStack.push({ label: String(label || 'Last action').slice(0, 60), snapshot, at: Date.now() });
  if (g.undoStack.length > MAX_UNDO_STACK) {
    g.undoStack.shift();
  }
}

function undoLastAction(slug) {
  const g = getGame(slug);
  if (!Array.isArray(g.undoStack) || !g.undoStack.length) {
    throw new Error('Nothing to undo right now!');
  }
  const entry = g.undoStack.pop();
  const s = entry.snapshot;
  g.phase = s.phase;
  g.roundNumber = s.roundNumber;
  g.multiplier = s.multiplier;
  g.suddenDeath = s.suddenDeath;
  g.currentQuestion = s.currentQuestion;
  g.revealedIndices = s.revealedIndices;
  g.roundPot = s.roundPot;
  g.strikes = s.strikes;
  g.controllingTeamId = s.controllingTeamId;
  g.stealingTeamId = s.stealingTeamId;
  g.roundWinnerTeamId = s.roundWinnerTeamId;
  g.roundSummaryText = s.roundSummaryText;
  g.faceoff = s.faceoff;
  g.pendingGuess = s.pendingGuess;
  g.teams = s.teams;
  g.fastMoney = s.fastMoney;
  g.matchStats = s.matchStats;
  g.statsFinalized = s.statsFinalized;
  g.isStaleMatch = false;

  clearFastMoneyTimer(slug);
  if (g.phase === 'fast-money' && g.fastMoney && (g.fastMoney.stage === 'p1-running' || g.fastMoney.stage === 'p2-running')) {
    armFastMoneyTimer(slug);
  }

  setEvent(g, 'undo', `↩️ Undid: ${entry.label}`);
  schedulePersist(slug);
  return { undone: entry.label, game: g };
}

// =========================================================================
// HELPERS & STATS
// =========================================================================
function getTeam(game, teamId) {
  return game.teams.find((t) => t.id === teamId) || null;
}

function getOtherTeam(game, teamId) {
  return game.teams.find((t) => t.id !== teamId) || null;
}

function findMemberByChar(game, charId) {
  if (!charId) return null;
  for (const t of game.teams) {
    const m = t.members.find((x) => x.charId === charId || x.id === charId);
    if (m) return { team: t, member: m };
  }
  return null;
}

function sortHumansFirst(list = []) {
  const humans = [];
  const pets = [];
  for (const item of list) {
    if (!item) continue;
    if (item.subjectType === 'pet') pets.push(item);
    else humans.push(item);
  }
  return [...humans, ...pets];
}

function recordPlayerActionStat(game, charId, fallbackName, deltas = {}) {
  if (!charId) return;
  const found = findMemberByChar(game, charId);
  const liveChar = store.getCharacter(game.slug, charId);
  const name = liveChar?.name || found?.member?.name || fallbackName || 'Player';
  const heroUrl =
    (liveChar?.frames && liveChar.frames.idle) ||
    liveChar?.heroUrl ||
    found?.member?.heroUrl ||
    null;
  const subjectType = liveChar?.subjectType || found?.member?.subjectType || 'person';

  if (!game.matchStats) game.matchStats = {};
  if (!game.matchStats[charId]) {
    game.matchStats[charId] = {
      charId,
      name,
      heroUrl,
      subjectType,
      buzzesWon: 0,
      answersHit: 0,
      topAnswers: 0,
      steals: 0,
      strikes: 0,
      pointsContributed: 0,
      fastMoneyScore: 0,
    };
  }
  const ms = game.matchStats[charId];
  ms.name = name;
  if (heroUrl) ms.heroUrl = heroUrl;
  for (const k of ['buzzesWon', 'answersHit', 'topAnswers', 'steals', 'strikes', 'pointsContributed']) {
    if (deltas[k]) ms[k] += Number(deltas[k]);
  }
  if (deltas.fastMoneyScore) {
    ms.fastMoneyScore = Math.max(ms.fastMoneyScore || 0, Number(deltas.fastMoneyScore) || 0);
  }

  store.recordFeudPlayerStat(game.slug, { charId, name, heroUrl, subjectType }, deltas);
}

function computeMatchMvp(game) {
  const entries = Object.values(game.matchStats || {}).filter(
    (s) => s.pointsContributed > 0 || s.answersHit > 0 || s.buzzesWon > 0 || s.steals > 0
  );
  if (!entries.length) return null;
  entries.sort((a, b) => {
    if (b.pointsContributed !== a.pointsContributed) return b.pointsContributed - a.pointsContributed;
    const scoreA = a.answersHit * 3 + a.steals * 4 + a.topAnswers * 2 + a.buzzesWon;
    const scoreB = b.answersHit * 3 + b.steals * 4 + b.topAnswers * 2 + b.buzzesWon;
    return scoreB - scoreA;
  });
  return entries[0];
}

function multiplierForRound(roundNum, totalRounds) {
  if (totalRounds <= 2) return roundNum === totalRounds ? 2 : 1;
  if (roundNum === totalRounds) return 3; // Final regular round = TRIPLE!
  if (roundNum === totalRounds - 1) return 2; // Second-to-last = DOUBLE!
  return 1;
}

const ROUND_EPOCH_EVENTS = new Set([
  'round-start',
  'question-skipped',
  'custom-question',
  'lobby-reset',
  'fm-intro',
  'fm-start-p1',
  'fm-start-p2',
  'fm-p1-done',
  'fm-p2-done',
  'fm-grand-win',
  'fm-complete',
  'victory',
  'steal-success',
  'steal-failed',
  'board-cleared',
  'reveal-all',
  'round-awarded',
  'undo',
]);

const TURN_EPOCH_EVENTS = new Set([
  'answer-hit',
  'faceoff-top',
  'faceoff-win',
  'faceoff-rebuttal',
  'play',
  'pass',
  'strike',
  'strike-three',
  'buzzer-reset',
  'duplicate-guess',
  'guess-dismissed',
  'undo',
]);

function setEvent(game, kind, message, extra = {}) {
  if (ROUND_EPOCH_EVENTS.has(kind)) {
    game.roundEpoch = (game.roundEpoch || 0) + 1;
    game.turnEpoch = (game.turnEpoch || 0) + 1;
  } else if (TURN_EPOCH_EVENTS.has(kind)) {
    game.turnEpoch = (game.turnEpoch || 0) + 1;
  }
  game.lastEvent = {
    id: uuidv4().slice(0, 8),
    kind,
    message,
    at: Date.now(),
    ...extra,
  };
  game.updatedAt = Date.now();
}

// =========================================================================
// HOST MIC & SUB-MODE MANAGEMENT (Game Director vs Live MC + Disconnect Recovery)
// =========================================================================
function touchHostActivity(slug, holderId) {
  const g = gamesByVillage.get(slug);
  if (!g || !g.hostControl?.holderId || !holderId) return;
  if (g.hostControl.holderId === holderId) {
    g.hostControl.lastSeenAt = Date.now();
  }
}

function getHostDisconnectState(slug) {
  const g = getGame(slug);
  const cur = g.hostControl || defaultHostControl();
  if (!cur.holderId) return { disconnected: false, offlineSeconds: 0 };
  const onlineNow = hostOnlineProvider ? Boolean(hostOnlineProvider(slug, cur.holderId)) : false;
  if (onlineNow) {
    cur.lastSeenAt = Date.now();
    return { disconnected: false, offlineSeconds: 0 };
  }
  const refTs = cur.lastSeenAt || cur.claimedAt || 0;
  const elapsedMs = refTs ? Math.max(0, Date.now() - refTs) : 0;
  const disconnected = elapsedMs >= getHostStaleMs();
  return { disconnected, offlineSeconds: Math.floor(elapsedMs / 1000) };
}

function isHostDisconnected(slug) {
  return getHostDisconnectState(slug).disconnected;
}

function takeHostMic(slug, { holderId, holderName = null, holderCharId = null, mode = 'director', isAdmin = false, force = false } = {}) {
  const g = getGame(slug);
  if (!holderId) {
    const err = new Error('Missing client session ID for Host Mic');
    err.status = 400;
    throw err;
  }
  const cleanMode = mode === 'mc' ? 'mc' : 'director';
  const cur = g.hostControl || defaultHostControl();
  const hostDropped = Boolean(cur.holderId && cur.holderId !== holderId && isHostDisconnected(slug));

  if (cur.holderId && cur.holderId !== holderId && !isAdmin && !force && !hostDropped) {
    const err = new Error(
      `${cur.holderName || 'Another host'} currently holds the Host Mic! Ask them to tap "Pass the Mic", or wait 15s if they disconnected to take over.`
    );
    err.status = 409;
    throw err;
  }

  const liveChar = holderCharId ? store.getCharacter(slug, holderCharId) : null;
  const resolvedName =
    String(holderName || liveChar?.name || (isAdmin ? 'Family Host' : 'Host')).trim().slice(0, 28) || 'Host';
  const now = Date.now();

  g.hostControl = {
    holderId,
    holderName: resolvedName,
    holderCharId: liveChar?.id || holderCharId || null,
    holderIsAdmin: Boolean(isAdmin),
    mode: cleanMode,
    claimedAt: now,
    lastSeenAt: now,
  };
  g.hostPlayerName = resolvedName;

  let benchedFromTeam = false;
  if (cleanMode === 'mc' && g.hostControl.holderCharId) {
    const beforeCount = g.teams[0].members.length + g.teams[1].members.length;
    for (const t of g.teams) {
      t.members = t.members.filter(
        (m) => m.charId !== g.hostControl.holderCharId && m.id !== g.hostControl.holderCharId
      );
    }
    benchedFromTeam = g.teams[0].members.length + g.teams[1].members.length < beforeCount;
  }

  setEvent(
    g,
    'mic-claimed',
    cleanMode === 'mc'
      ? `🎤 ${resolvedName} took the Host Mic in Live MC Mode (Secret Cue Card)!${benchedFromTeam ? ' (Benched from teams — no spoilers!)' : ''}`
      : `🎮 ${resolvedName} took the Host Mic in Game Director Mode (No Spoilers — Playing Along!)`,
    { hostMode: cleanMode, holderName: resolvedName, recoveredFromDisconnect: hostDropped }
  );
  schedulePersist(slug);
  return { game: g, benchedFromTeam, recoveredFromDisconnect: hostDropped };
}

function setHostMode(slug, { holderId, holderName = null, holderCharId = undefined, mode, isAdmin = false } = {}) {
  const g = getGame(slug);
  if (mode !== 'director' && mode !== 'mc') {
    const err = new Error('Host mode must be "director" or "mc".');
    err.status = 400;
    throw err;
  }
  const cur = g.hostControl || defaultHostControl();
  if (!cur.holderId) {
    return takeHostMic(slug, { holderId, holderName, holderCharId: holderCharId || null, mode, isAdmin, force: true });
  }
  if (cur.holderId !== holderId && !isAdmin) {
    const err = new Error(`Only ${cur.holderName || 'the current Host'} can switch Host Mode.`);
    err.status = 403;
    throw err;
  }
  const preservedCharId =
    holderCharId !== undefined && holderCharId !== null
      ? holderCharId
      : cur.holderId === holderId
        ? cur.holderCharId
        : null;
  return takeHostMic(slug, {
    holderId,
    holderName: holderName || (cur.holderId === holderId ? cur.holderName : null),
    holderCharId: preservedCharId,
    mode,
    isAdmin,
    force: true,
  });
}

function releaseHostMic(slug, { holderId = null, isAdmin = false } = {}) {
  const g = getGame(slug);
  const cur = g.hostControl || defaultHostControl();
  if (cur.holderId && cur.holderId !== holderId && !isAdmin && !isHostDisconnected(slug)) {
    const err = new Error(`Only ${cur.holderName || 'the current Host'} or the world host can release the mic.`);
    err.status = 403;
    throw err;
  }
  const prevName = cur.holderName || 'Host';
  g.hostControl = defaultHostControl();
  g.hostPlayerName = null;
  setEvent(g, 'mic-released', `🎤 ${prevName} passed the Host Mic — anyone can take over now!`);
  schedulePersist(slug);
  return g;
}

// =========================================================================
// SERVER-AUTHORITATIVE FAST MONEY TIMER
// =========================================================================
function clearFastMoneyTimer(slug) {
  const existing = fmTimersByVillage.get(slug);
  if (existing) {
    clearTimeout(existing);
    fmTimersByVillage.delete(slug);
  }
}

function checkFastMoneyExpiry(slug, { broadcast = false } = {}) {
  const g = gamesByVillage.get(slug);
  if (!g || g.phase !== 'fast-money' || !g.fastMoney) return false;
  const fm = g.fastMoney;
  if ((fm.stage !== 'p1-running' && fm.stage !== 'p2-running') || !fm.timerStartedAt) {
    return false;
  }
  const endsAt = fm.timerStartedAt + Number(fm.timerDuration || 20) * 1000;
  if (Date.now() < endsAt) return false;

  clearFastMoneyTimer(slug);
  finishFastMoneyTurn(slug, { fromTimer: true });
  if (broadcast && onAutoUpdateCallback) {
    try {
      onAutoUpdateCallback(slug);
    } catch (err) {
      console.error(`Fast Money timer broadcast failed for ${slug}:`, err.message);
    }
  }
  return true;
}

function armFastMoneyTimer(slug) {
  clearFastMoneyTimer(slug);
  const g = gamesByVillage.get(slug);
  if (!g || g.phase !== 'fast-money' || !g.fastMoney) return;
  const fm = g.fastMoney;
  if ((fm.stage !== 'p1-running' && fm.stage !== 'p2-running') || !fm.timerStartedAt) return;
  const endsAt = fm.timerStartedAt + Number(fm.timerDuration || 20) * 1000;
  const delayMs = Math.max(0, endsAt - Date.now()) + 25;
  const timer = setTimeout(() => {
    fmTimersByVillage.delete(slug);
    checkFastMoneyExpiry(slug, { broadcast: true });
  }, delayMs);
  if (timer.unref) timer.unref();
  fmTimersByVillage.set(slug, timer);
}

// =========================================================================
// SANITIZED PUBLIC STATE & STRICTLY-GATED HOST SHEET
// =========================================================================
function getPublicState(slug) {
  const g = getGame(slug);
  // Idempotent server-authoritative Fast Money expiry check on every sync
  checkFastMoneyExpiry(slug, { broadcast: false });

  const village = store.getVillage(slug);
  const brand = getBrandingForSlug(slug);
  const revealedSet = new Set(g.revealedIndices);

  const customBoards = getCustomBoards(slug);
  const availCats =
    customBoards.mainQuestions.length > 0
      ? [...qBank.CATEGORIES, CUSTOM_FAMILY_CATEGORY_META]
      : qBank.CATEGORIES;

  let publicQuestion = null;
  if (g.currentQuestion) {
    publicQuestion = {
      id: g.currentQuestion.id,
      category: g.currentQuestion.category,
      categoryMeta:
        availCats.find((c) => c.id === g.currentQuestion.category) ||
        (g.currentQuestion.category === 'custom-family'
          ? CUSTOM_FAMILY_CATEGORY_META
          : {
              id: 'custom',
              name: g.currentQuestion.customImported ? 'Family Custom' : 'Custom Round',
              emoji: '✨',
            }),
      prompt: g.currentQuestion.prompt,
      hostQuip: g.currentQuestion.hostQuip || '',
      aiGenerated: Boolean(g.currentQuestion.aiGenerated),
      customImported: Boolean(g.currentQuestion.customImported),
      totalAnswers: g.currentQuestion.answers.length,
      answers: g.currentQuestion.answers.map((ans, idx) =>
        revealedSet.has(idx)
          ? { index: idx, revealed: true, text: ans.text, points: ans.points }
          : { index: idx, revealed: false }
      ),
    };
  }

  let publicFastMoney = null;
  if (g.fastMoney) {
    const fm = g.fastMoney;
    const hideP1DuringP2 = fm.stage === 'p2-running' || fm.stage === 'p2-ready';
    const winTeam = getTeam(g, fm.teamId);
    const winningTeamMembers = sortHumansFirst(winTeam?.members || []).map((m) => ({
      charId: m.charId,
      name: m.name,
      heroUrl: m.heroUrl || null,
      subjectType: m.subjectType || 'person',
    }));
    const timerEndsAt =
      fm.timerStartedAt && (fm.stage === 'p1-running' || fm.stage === 'p2-running')
        ? fm.timerStartedAt + Number(fm.timerDuration || 20) * 1000
        : null;

    publicFastMoney = {
      teamId: fm.teamId,
      teamName: fm.teamName,
      stage: fm.stage, // intro | p1-running | p1-reveal | p2-ready | p2-running | p2-reveal | complete
      player1Name: fm.player1Name,
      player1CharId: fm.player1CharId || null,
      player2Name: fm.player2Name,
      player2CharId: fm.player2CharId || null,
      singlePlayerTeam: winningTeamMembers.length <= 1,
      winningTeamMembers,
      p1Seconds: fm.p1Seconds,
      p2Seconds: fm.p2Seconds,
      timerStartedAt: fm.timerStartedAt,
      timerDuration: fm.timerDuration,
      timerEndsAt,
      serverNow: Date.now(),
      activeIndex: fm.activeIndex,
      targetScore: 200,
      p1Score: fm.p1Entries.reduce((s, e) => s + (e.revealed ? e.points : 0), 0),
      p2Score: fm.p2Entries.reduce((s, e) => s + (e.revealed ? e.points : 0), 0),
      totalScore:
        fm.p1Entries.reduce((s, e) => s + (e.revealed ? e.points : 0), 0) +
        fm.p2Entries.reduce((s, e) => s + (e.revealed ? e.points : 0), 0),
      wonGrandPrize: fm.wonGrandPrize,
      questions: fm.questions.map((q, idx) => ({
        index: idx,
        prompt: q.prompt,
      })),
      p1Entries: fm.p1Entries.map((e, idx) => ({
        index: idx,
        text: hideP1DuringP2 ? (e.text ? '••••••' : '') : e.text,
        points: !hideP1DuringP2 && e.revealed ? e.points : null,
        revealed: !hideP1DuringP2 && e.revealed,
        answered: Boolean(e.text),
      })),
      p2Entries: fm.p2Entries.map((e, idx) => ({
        index: idx,
        text: e.text,
        points: e.revealed ? e.points : null,
        revealed: e.revealed,
        answered: Boolean(e.text),
      })),
    };
  }

  const hc = g.hostControl || defaultHostControl();
  const hostDisc = getHostDisconnectState(slug);
  const onlineCharIds = onlineCharIdsProvider ? onlineCharIdsProvider(slug) : [];

  return {
    slug: g.slug,
    sessionId: g.sessionId || 'active',
    brandingTitle: brand.brandingTitle,
    brandingSubtitle: brand.brandingSubtitle,
    isFamilyLocalized: brand.isFamilyLocalized,
    active: g.active,
    phase: g.phase,
    teamNamesLocked: g.phase !== 'lobby',
    suggestedTeamNames: suggestTeamNames(g.teams[0]?.members || [], g.teams[1]?.members || [], {
      seed: g.teamNameSuggestionSeed || 0,
    }),
    judgeMode: g.judgeMode,
    hostVoiceId: feudAudio.resolveHostVoice(g.hostVoiceId || 'star').id,
    hostVoices: feudAudio.getPublicHostVoices(),
    categories: g.categories,
    totalRounds: g.totalRounds,
    maxTeamSize: g.maxTeamSize || DEFAULT_MAX_TEAM_SIZE,
    requireCharacter: true,
    fastMoneyEnabled: g.fastMoneyEnabled,
    hostPlayerName: hc.holderName || g.hostPlayerName,
    hostControl: {
      active: Boolean(hc.holderId),
      holderName: hc.holderName || null,
      holderCharId: hc.holderCharId || null,
      mode: hc.holderId ? hc.mode : null,
      claimedAt: hc.claimedAt || null,
      disconnected: Boolean(hostDisc.disconnected),
      offlineSeconds: hostDisc.offlineSeconds,
    },
    teams: g.teams,
    roundNumber: g.roundNumber,
    roundEpoch: g.roundEpoch || 0,
    multiplier: g.multiplier,
    suddenDeath: Boolean(g.suddenDeath),
    isTie: g.teams[0].score === g.teams[1].score,
    currentQuestion: publicQuestion,
    roundPot: g.roundPot,
    strikes: g.strikes,
    controllingTeamId: g.controllingTeamId,
    stealingTeamId: g.stealingTeamId,
    roundWinnerTeamId: g.roundWinnerTeamId,
    roundSummaryText: g.roundSummaryText,
    faceoff: {
      ...g.faceoff,
      firstAnswerIndex: g.faceoff.firstRank,
      firstAnswerPoints:
        g.faceoff.firstRank !== null && g.faceoff.firstRank !== undefined && g.currentQuestion?.answers?.[g.faceoff.firstRank]
          ? g.currentQuestion.answers[g.faceoff.firstRank].points
          : null,
    },
    pendingGuess: g.pendingGuess
      ? {
          id: g.pendingGuess.id,
          teamId: g.pendingGuess.teamId,
          playerName: g.pendingGuess.playerName,
          charId: g.pendingGuess.charId,
          text: g.pendingGuess.text,
          at: g.pendingGuess.at,
        }
      : null,
    lastEvent: g.lastEvent,
    lastAudioEvent:
      g.lastAudioEvent && Date.now() - (g.lastAudioEvent.createdAt || 0) < 12000
        ? g.lastAudioEvent
        : null,
    fastMoney: publicFastMoney,
    matchMvp: computeMatchMvp(g),
    leaderboard: store.getFeudLeaderboard(slug),
    allRevealed: Boolean(g.currentQuestion && g.revealedIndices.length >= g.currentQuestion.answers.length),
    canUndo: Boolean(g.undoStack && g.undoStack.length > 0),
    lastUndoLabel: g.undoStack?.length ? g.undoStack[g.undoStack.length - 1].label : null,
    isStaleMatch: Boolean(g.isStaleMatch),
    onlineCharIds: Array.isArray(onlineCharIds) ? onlineCharIds : [],
    availableCategories: availCats,
    topicRequests: getPublicTopicRequests(slug),
    customBoardsCount: {
      main: customBoards.mainQuestions.length,
      fastMoney: customBoards.fastMoney.length,
    },
    queuedBoardPrompt: g.queuedBoardPrompt || null,
    aiQuestionEnabled: feudAudio.isFeudGeminiBoardsAllowedForVillage(village),
    aiJudgeEnabled: feudAudio.isFeudGeminiJudgeAllowedForVillage(village),
    ttsEnabled: feudAudio.isFeudTtsAllowedForVillage(village),
    feudAudioStats: feudAudio.getCacheStats(),
    serverNow: Date.now(),
    updatedAt: g.updatedAt,
  };
}

// =========================================================================
// ZERO-AI DETERMINISTIC ROSTER TEAM NAME SUGGESTIONS
// =========================================================================
const MAX_TEAM_NAME_LENGTH = 26;

const FESTIVE_TEAM_NOUNS_HUMAN = [
  'Snowball Squad',
  'Cocoa Crew',
  'Tinsel Troopers',
  'Jingle Bells',
  'Fireside Crew',
  'Sleigh Riders',
  'Mistletoe Mob',
  'Holly Rollers',
  'Gingerbread Gang',
  'North Pole Stars',
  'Candy Cane Crew',
  'Yuletide Legends',
];

const FESTIVE_TEAM_NOUNS_PET = [
  'Reindeer',
  'Snow Paws',
  'Jingle Pups',
  'Sleigh Pack',
  'Elf Hounds',
  'Cocoa Paws',
  'Tinsel Tails',
  'North Pole Pack',
];

const NEUTRAL_TEAM_FALLBACKS = [
  ['Snowball Squad', 'Cocoa Crew'],
  ['Jingle Bells', 'Sleigh Riders'],
  ['Gingerbread Gang', 'Tinsel Troopers'],
  ['Holly Rollers', 'Fireside Crew'],
  ['North Pole Stars', 'Candy Cane Crew'],
  ['Mistletoe Mob', 'Yuletide Legends'],
];

function extractRosterShortName(member) {
  const raw = String(member?.name || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) return '';
  const parts = raw.split(/\s+/);
  if (
    parts.length >= 2 &&
    /^(aunt|auntie|uncle|grandpa|grandma|grampa|gramma|nana|papa|cousin)$/i.test(parts[0])
  ) {
    const combo = `${parts[0]} ${parts[1]}`;
    return combo.length <= 13 ? combo : parts[1].slice(0, 12);
  }
  return parts[0].slice(0, 12);
}

function makePossessive(name) {
  const clean = String(name || '').trim();
  if (!clean) return '';
  return /s$/i.test(clean) ? `${clean}’` : `${clean}’s`;
}

function normalizeTeamNameForCompare(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function fitTeamName(prefix, noun, maxLen = MAX_TEAM_NAME_LENGTH) {
  const full = `${prefix} ${noun}`.trim();
  if (full.length <= maxLen) return full;
  const shortNouns = ['Squad', 'Crew', 'Reindeer', 'Stars', 'Bells', 'Pack', 'Elves', 'Gang'];
  for (const sn of shortNouns) {
    const cand = `${prefix} ${sn}`.trim();
    if (cand.length <= maxLen) return cand;
  }
  return full.slice(0, maxLen).trim();
}

/**
 * Deterministic, zero-AI playful holiday team name suggestions from actual roster members (including pets!).
 * Strictly guarantees team1Name !== team2Name and stays comfortably legible on TV, phones & spoken intros.
 */
function suggestTeamNames(team1Members = [], team2Members = [], { seed = 0 } = {}) {
  const s = Math.abs(Number(seed) || 0);
  const pickOne = (members, sideOffset, avoidNorm = '', avoidNoun = '') => {
    const list = Array.isArray(members) ? members.filter((m) => extractRosterShortName(m)) : [];
    if (!list.length) {
      const pair = NEUTRAL_TEAM_FALLBACKS[s % NEUTRAL_TEAM_FALLBACKS.length];
      let cand = pair[sideOffset % 2];
      if (normalizeTeamNameForCompare(cand) === avoidNorm) {
        const altPair = NEUTRAL_TEAM_FALLBACKS[(s + 1) % NEUTRAL_TEAM_FALLBACKS.length];
        cand = altPair[sideOffset % 2];
      }
      return { name: cand, noun: cand };
    }
    const chosen = list[(s + sideOffset) % list.length];
    const shortName = extractRosterShortName(chosen);
    const isPet = chosen.subjectType === 'pet';
    const nouns = isPet ? FESTIVE_TEAM_NOUNS_PET : FESTIVE_TEAM_NOUNS_HUMAN;
    const poss = makePossessive(shortName);

    for (let attempt = 0; attempt < nouns.length; attempt++) {
      const noun = nouns[(s * 2 + sideOffset * 3 + attempt) % nouns.length];
      if (avoidNoun && noun.toLowerCase() === avoidNoun.toLowerCase()) continue;
      const cand = fitTeamName(poss, noun);
      if (!avoidNorm || normalizeTeamNameForCompare(cand) !== avoidNorm) {
        return { name: cand, noun };
      }
    }
    const fallback = fitTeamName(poss, sideOffset === 0 ? 'Stars' : 'Crew');
    return { name: fallback, noun: sideOffset === 0 ? 'Stars' : 'Crew' };
  };

  const first = pickOne(team1Members, 0);
  let second = pickOne(team2Members, 1, normalizeTeamNameForCompare(first.name), first.noun);

  // Final ironclad distinctness guarantee
  if (normalizeTeamNameForCompare(first.name) === normalizeTeamNameForCompare(second.name)) {
    const alt = NEUTRAL_TEAM_FALLBACKS[(s + 2) % NEUTRAL_TEAM_FALLBACKS.length][1];
    second = {
      name: normalizeTeamNameForCompare(alt) !== normalizeTeamNameForCompare(first.name) ? alt : `${second.name.slice(0, MAX_TEAM_NAME_LENGTH - 2)} 2`,
      noun: alt,
    };
  }

  return {
    team1Name: first.name,
    team2Name: second.name,
    seed: s,
  };
}

function getSuggestedTeamNamesForSlug(slug, { seed = null, advanceSeed = false } = {}) {
  const g = getGame(slug);
  if (advanceSeed) {
    g.teamNameSuggestionSeed = (g.teamNameSuggestionSeed || 0) + 1;
  }
  const useSeed = seed !== null && seed !== undefined ? Number(seed) || 0 : g.teamNameSuggestionSeed || 0;
  return suggestTeamNames(g.teams[0]?.members || [], g.teams[1]?.members || [], { seed: useSeed });
}

function applyTeamNamePreset(slug, { preset = 'suggest', seed = null } = {}) {
  const g = getGame(slug);
  if (g.phase !== 'lobby') {
    const err = new Error('Team names are locked once Round 1 starts!');
    err.status = 409;
    throw err;
  }
  let nextT1 = '';
  let nextT2 = '';
  if (preset === 'classic') {
    nextT1 = 'Team Gingerbread';
    nextT2 = 'Team Peppermint';
  } else {
    const sug = getSuggestedTeamNamesForSlug(slug, { seed, advanceSeed: seed === null || seed === undefined });
    nextT1 = sug.team1Name;
    nextT2 = sug.team2Name;
  }
  g.teams[0].name = nextT1;
  g.teams[1].name = nextT2;
  setEvent(g, 'team-renamed', `✨ Teams set to “${nextT1}” vs “${nextT2}”!`);
  schedulePersist(slug);
  return { game: g, team1Name: nextT1, team2Name: nextT2, seed: g.teamNameSuggestionSeed || 0 };
}

/**
 * Host Cue-Card Sheet — includes ALL hidden answers & point values + pending guess match suggestions!
 * Strictly locked to active Live MC / Super-Admin (NOT Players, NOT Game Director mode!).
 */
function getHostSheet(slug) {
  const g = getGame(slug);
  checkFastMoneyExpiry(slug, { broadcast: false });
  const revealedSet = new Set(g.revealedIndices);
  return {
    slug: g.slug,
    phase: g.phase,
    roundNumber: g.roundNumber,
    multiplier: g.multiplier,
    currentQuestion: g.currentQuestion
      ? {
          id: g.currentQuestion.id,
          prompt: g.currentQuestion.prompt,
          hostQuip: g.currentQuestion.hostQuip || '',
          answers: g.currentQuestion.answers.map((ans, idx) => ({
            index: idx,
            text: ans.text,
            points: ans.points,
            revealed: revealedSet.has(idx),
          })),
        }
      : null,
    pendingGuess: g.pendingGuess,
    fastMoneyAnswers: g.fastMoney
      ? g.fastMoney.questions.map((q, idx) => ({
          index: idx,
          prompt: q.prompt,
          answers: q.answers.map((a) => ({ text: a.text, points: a.points })),
        }))
      : null,
  };
}

// =========================================================================
// LOBBY & TEAM MANAGEMENT
// =========================================================================
function openGame(slug) {
  const g = getGame(slug);
  const brand = getBrandingForSlug(slug);
  if (!g.active || !g.sessionId) {
    g.sessionId = makeSessionId();
  }
  g.active = true;
  g.isStaleMatch = false;
  setEvent(g, 'stage-open', `🎬 Welcome to ${brand.brandingTitle}! Pick your teams or tap Quick Start!`);
  schedulePersist(slug);
  return g;
}

function closeGame(slug) {
  const g = getGame(slug);
  clearFastMoneyTimer(slug);
  g.roundEpoch = (g.roundEpoch || 0) + 1;
  g.turnEpoch = (g.turnEpoch || 0) + 1;
  g.active = false;
  g.isStaleMatch = false;
  g.updatedAt = Date.now();
  removePersistedMatch(slug);
  return g;
}

function resetToLobby(slug, villageCharacters = []) {
  clearFastMoneyTimer(slug);
  const prev = getGame(slug);
  const brand = getBrandingForSlug(slug);
  const next = createInitialGame(slug);
  next.sessionId = prev.sessionId || makeSessionId();
  next.active = true;
  next.categories = prev.categories;
  next.totalRounds = prev.totalRounds;
  next.maxTeamSize = prev.maxTeamSize || DEFAULT_MAX_TEAM_SIZE;
  next.judgeMode = prev.judgeMode;
  next.hostVoiceId = prev.hostVoiceId || 'star';
  next.fastMoneyEnabled = prev.fastMoneyEnabled;
  next.hostControl = prev.hostControl ? { ...prev.hostControl } : defaultHostControl();
  next.hostPlayerName = prev.hostPlayerName;
  next.teams[0].name = prev.teams[0].name;
  next.teams[1].name = prev.teams[1].name;
  next.teams[0].emoji = prev.teams[0].emoji;
  next.teams[1].emoji = prev.teams[1].emoji;
  // Keep only real sculpted characters still present in the village (excluding active MC char!)
  const validIds = new Set((villageCharacters || []).map((c) => c.id));
  const mcCharId = next.hostControl?.mode === 'mc' ? next.hostControl.holderCharId : null;
  next.teams[0].members = prev.teams[0].members
    .filter((m) => m.charId && m.charId !== mcCharId && (!validIds.size || validIds.has(m.charId)))
    .slice(0, next.maxTeamSize);
  next.teams[1].members = prev.teams[1].members
    .filter((m) => m.charId && m.charId !== mcCharId && (!validIds.size || validIds.has(m.charId)))
    .slice(0, next.maxTeamSize);
  gamesByVillage.set(slug, next);
  setEvent(next, 'lobby-reset', `🎄 Fresh game ready for ${brand.brandingTitle}!`);
  schedulePersist(slug);
  return next;
}

function updateConfig(slug, patch = {}) {
  const g = getGame(slug);
  if (Array.isArray(patch.categories) && patch.categories.length) {
    const validIds = new Set([...qBank.CATEGORIES.map((c) => c.id), 'custom-family']);
    const filtered = patch.categories.filter((c) => validIds.has(c));
    if (filtered.length) g.categories = filtered;
  }
  if (patch.totalRounds !== undefined) {
    g.totalRounds = Math.max(2, Math.min(6, Number(patch.totalRounds) || 4));
  }
  if (patch.maxTeamSize !== undefined) {
    g.maxTeamSize = Math.max(1, Math.min(30, Number(patch.maxTeamSize) || DEFAULT_MAX_TEAM_SIZE));
  }
  if (patch.judgeMode === 'hybrid' || patch.judgeMode === 'host') {
    g.judgeMode = patch.judgeMode;
  }
  if (patch.hostVoiceId !== undefined) {
    g.hostVoiceId = feudAudio.resolveHostVoice(patch.hostVoiceId).id;
  }
  if (patch.fastMoneyEnabled !== undefined) {
    g.fastMoneyEnabled = Boolean(patch.fastMoneyEnabled);
  }
  // Freeze team names once a round has started (only editable while in lobby!)
  if (g.phase === 'lobby') {
    const nextT1 = patch.team1Name !== undefined ? String(patch.team1Name).trim().slice(0, MAX_TEAM_NAME_LENGTH) : '';
    const nextT2 = patch.team2Name !== undefined ? String(patch.team2Name).trim().slice(0, MAX_TEAM_NAME_LENGTH) : '';
    const finalT1 = nextT1 || g.teams[0].name;
    let finalT2 = nextT2 || g.teams[1].name;
    if (finalT1 && finalT2 && normalizeTeamNameForCompare(finalT1) === normalizeTeamNameForCompare(finalT2)) {
      finalT2 = `${finalT2.slice(0, MAX_TEAM_NAME_LENGTH - 2)} 2`.trim();
    }
    if (nextT1) g.teams[0].name = finalT1;
    if (nextT2 || normalizeTeamNameForCompare(g.teams[0].name) === normalizeTeamNameForCompare(g.teams[1].name)) {
      g.teams[1].name = finalT2;
    }
  }
  if (patch.hostPlayerName !== undefined) {
    g.hostPlayerName = patch.hostPlayerName ? String(patch.hostPlayerName).trim().slice(0, 28) : null;
  }
  g.isStaleMatch = false;
  g.updatedAt = Date.now();
  schedulePersist(slug);
  return g;
}

function setHostVoice(slug, voiceId) {
  const g = getGame(slug);
  const resolved = feudAudio.resolveHostVoice(voiceId);
  g.hostVoiceId = resolved.id;
  setEvent(g, 'host-voice-changed', `${resolved.emoji} Broadcast Host Voice set to ${resolved.name}!`, {
    hostVoiceId: resolved.id,
  });
  schedulePersist(slug);
  return { game: g, voice: resolved };
}

function setLastAudioEvent(slug, audioPayload) {
  const g = getGame(slug);
  g.lastAudioEvent = audioPayload || null;
  g.updatedAt = Date.now();
  return g;
}

/**
 * Maps the latest Feud game event to an expressive broadcast script (once per event ID).
 * Returns null if the event is silent or already triggered.
 */
function buildAudioCueForLastEvent(slug, { force = false } = {}) {
  const g = getGame(slug);
  const ev = g.lastEvent;
  if (!ev || !ev.id) return null;
  if (!force && g.lastAudioTriggeredEventId === ev.id) return null;
  g.lastAudioTriggeredEventId = ev.id;

  const q = g.currentQuestion;
  const rank = Number.isInteger(ev.answerIndex) ? ev.answerIndex + 1 : 0;

  switch (ev.kind) {
    case 'round-start':
    case 'question-skipped':
    case 'custom-question':
      if (!q?.prompt) return null;
      return feudAudio.buildBroadcastScript('round-start', {
        roundNumber: g.roundNumber || 1,
        multiplier: g.multiplier || 1,
        answerCount: q.answers?.length || 6,
        prompt: q.prompt,
        hostQuip: q.hostQuip || '',
      });
    case 'buzz':
      return feudAudio.buildBroadcastScript('buzz', {
        playerName: ev.playerName,
        teamName: ev.teamName,
      });
    case 'faceoff-top':
      return feudAudio.buildBroadcastScript('faceoff-hit-top', {
        answerText: ev.answerText,
        points: ev.points,
        teamName: ev.teamName,
        hostReaction: ev.hostReaction,
      });
    case 'faceoff-rebuttal':
      return feudAudio.buildBroadcastScript('faceoff-rebuttal', {
        answerText: ev.answerText,
        rank,
        otherTeamName: ev.otherTeamName,
        hostReaction: ev.hostReaction,
      });
    case 'faceoff-win':
      return feudAudio.buildBroadcastScript('faceoff-win', {
        answerText: ev.answerText,
        teamName: ev.teamName,
        hostReaction: ev.hostReaction,
      });
    case 'play':
      return feudAudio.buildBroadcastScript('play-or-pass', {
        decision: 'play',
        teamName: ev.teamName,
        otherTeamName: ev.otherTeamName,
      });
    case 'pass':
      return feudAudio.buildBroadcastScript('play-or-pass', {
        decision: 'pass',
        teamName: ev.otherTeamName,
        otherTeamName: ev.teamName,
      });
    case 'answer-hit':
      return feudAudio.buildBroadcastScript('hit', {
        answerText: ev.answerText,
        points: ev.points,
        rank,
        hostReaction: ev.hostReaction,
      });
    case 'board-cleared':
      return feudAudio.buildBroadcastScript('board-cleared', {
        answerText: ev.answerText,
        teamName: ev.teamName,
        pot: ev.points || g.roundPot,
      });
    case 'strike':
      if (ev.faceoffDecided) {
        return feudAudio.buildBroadcastScript('faceoff-win', {
          answerText: 'that miss',
          teamName: ev.winnerTeamName,
          hostReaction: ev.hostReaction || `Not on the board!`,
        });
      }
      if (ev.nextTeamName) {
        return feudAudio.buildBroadcastScript('faceoff-miss', {
          playerName: ev.playerName,
          guess: ev.guessText,
          otherTeamName: ev.nextTeamName,
          hostReaction: ev.hostReaction,
        });
      }
      return feudAudio.buildBroadcastScript('strike', {
        playerName: ev.playerName,
        guess: ev.guessText,
        strikes: ev.strikeCount || g.strikes || 1,
        hostReaction: ev.hostReaction,
      });
    case 'strike-three':
      return feudAudio.buildBroadcastScript('strike', {
        playerName: ev.playerName,
        guess: ev.guessText,
        strikes: 3,
        otherTeamName: ev.stealingTeamName,
        pot: ev.roundPot || g.roundPot,
        hostReaction: ev.hostReaction,
      });
    case 'steal-success':
      return feudAudio.buildBroadcastScript('steal-win', {
        answerText: ev.answerText,
        teamName: ev.teamName,
        pot: ev.points || g.roundPot,
        hostReaction: ev.hostReaction,
      });
    case 'steal-failed':
      return feudAudio.buildBroadcastScript('steal-fail', {
        otherTeamName: ev.winnerTeamName,
        pot: ev.points || g.roundPot,
        hostReaction: ev.hostReaction,
      });
    case 'fm-intro':
      return feudAudio.buildBroadcastScript('fm-intro', {
        teamName: g.fastMoney?.teamName || 'our winners',
      });
    case 'fm-start-p1':
      return feudAudio.buildBroadcastScript('fm-go', {
        playerName: g.fastMoney?.player1Name || 'Player 1',
        seconds: Math.round(g.fastMoney?.p1Seconds || 20),
      });
    case 'fm-start-p2':
      return feudAudio.buildBroadcastScript('fm-go', {
        playerName: g.fastMoney?.player2Name || 'Player 2',
        seconds: Math.round(g.fastMoney?.p2Seconds || 25),
      });
    case 'fm-duplicate':
      return feudAudio.buildBroadcastScript('fm-dup', {});
    case 'fm-grand-win':
      return feudAudio.buildBroadcastScript('fm-victory', {
        teamName: ev.teamName || g.fastMoney?.teamName,
      });
    case 'fm-complete':
      return feudAudio.buildBroadcastScript('fm-finish', {
        teamName: ev.teamName || g.fastMoney?.teamName,
        total: ev.points || 0,
      });
    case 'victory':
      return feudAudio.buildBroadcastScript('victory', {
        isTie: Boolean(ev.isTie),
        teamName: ev.teamName,
      });
    default:
      return null;
  }
}

function renameTeam(slug, { teamId, name, byPlayerName = null }) {
  const g = getGame(slug);
  if (g.phase !== 'lobby') {
    const err = new Error('Team names are locked once Round 1 starts!');
    err.status = 409;
    throw err;
  }
  const team = getTeam(g, teamId);
  if (!team) throw new Error('Pick Team 1 or Team 2!');
  const cleanName = String(name || '').trim().slice(0, MAX_TEAM_NAME_LENGTH);
  if (!cleanName) throw new Error('Type a team name first!');
  const other = g.teams.find((t) => t.id !== team.id);
  if (other && normalizeTeamNameForCompare(other.name) === normalizeTeamNameForCompare(cleanName)) {
    throw new Error('Pick a different name from the other team!');
  }
  team.name = cleanName;
  setEvent(
    g,
    'team-renamed',
    `${team.emoji} ${byPlayerName ? `${byPlayerName} named their team` : 'Team renamed to'} “${cleanName}”!`,
    { teamId: team.id, teamName: cleanName }
  );
  schedulePersist(slug);
  return g;
}

function joinTeam(slug, { teamId, playerId, name, charId = null, heroUrl = null, subjectType = 'person' }) {
  const g = getGame(slug);
  const target = getTeam(g, teamId);
  if (!target) throw new Error('Pick Team 1 or Team 2!');
  if (!charId) {
    throw new Error('Sculpt your holiday character in the Studio first to join a team & play!');
  }

  // Prevent active Live MC from joining a team while viewing spoilers!
  if (g.hostControl?.holderId && g.hostControl.mode === 'mc' && g.hostControl.holderCharId === charId) {
    const err = new Error(
      'You are currently hosting in Live MC Mode (secret answers visible). Switch to Game Director (No Spoilers) or Pass the Mic to join a team!'
    );
    err.status = 409;
    throw err;
  }

  const maxSize = g.maxTeamSize || DEFAULT_MAX_TEAM_SIZE;
  const cleanName = String(name || 'Player').trim().slice(0, 24) || 'Player';
  const pid = String(charId || playerId);

  const alreadyOnTarget = target.members.find((m) => m.charId === charId || m.id === pid);
  if (alreadyOnTarget) {
    alreadyOnTarget.name = cleanName;
    if (heroUrl) alreadyOnTarget.heroUrl = heroUrl;
    alreadyOnTarget.subjectType = subjectType === 'pet' ? 'pet' : 'person';
    g.updatedAt = Date.now();
    schedulePersist(slug);
    return g;
  }

  // Enforce max team size BEFORE removing from any other team!
  if (target.members.length >= maxSize) {
    throw new Error(`${target.name} is full (${maxSize}/${maxSize} players)! Join the other team or wait for a spot!`);
  }

  // Remove from the other team cleanly so a player is only on one podium
  for (const t of g.teams) {
    t.members = t.members.filter((m) => m.id !== pid && m.charId !== charId);
  }

  target.members.push({
    id: pid,
    name: cleanName,
    charId,
    heroUrl: heroUrl || null,
    subjectType: subjectType === 'pet' ? 'pet' : 'person',
  });

  setEvent(g, 'team-join', `${target.emoji} ${cleanName} joined ${target.name} (${target.members.length}/${maxSize})!`, {
    teamId: target.id,
    playerName: cleanName,
  });
  schedulePersist(slug);
  return g;
}

function leaveTeam(slug, playerId) {
  const g = getGame(slug);
  for (const t of g.teams) {
    t.members = t.members.filter((m) => m.id !== playerId && m.charId !== playerId);
  }
  g.updatedAt = Date.now();
  schedulePersist(slug);
  return g;
}

function clearTeams(slug) {
  const g = getGame(slug);
  g.teams[0].members = [];
  g.teams[1].members = [];
  setEvent(g, 'teams-cleared', '🧹 Teams cleared — pick your own squads on the TV or phones!');
  schedulePersist(slug);
  return g;
}

function shuffleList(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function autoDraftCharacters(slug, villageCharacters = [], { includePets = false, onlineCharIds = [], keepExisting = false } = {}) {
  const g = getGame(slug);
  if (!villageCharacters.length) return g;

  const maxSize = g.maxTeamSize || DEFAULT_MAX_TEAM_SIZE;
  const mcCharId = g.hostControl?.mode === 'mc' ? g.hostControl.holderCharId : null;
  const onlineSet = new Set(onlineCharIds || []);

  // Exclude active Live MC so they stay benched!
  const eligible = villageCharacters.filter((c) => c && c.id && c.id !== mcCharId);
  const existingIds = new Set();
  if (keepExisting) {
    for (const t of g.teams) {
      for (const m of t.members) existingIds.add(m.charId);
    }
  } else {
    g.teams[0].members = [];
    g.teams[1].members = [];
  }

  const remaining = eligible.filter((c) => !existingIds.has(c.id));
  const humansOnline = shuffleList(remaining.filter((c) => c.subjectType !== 'pet' && onlineSet.has(c.id)));
  const humansOffline = shuffleList(remaining.filter((c) => c.subjectType !== 'pet' && !onlineSet.has(c.id)));
  const pets = shuffleList(remaining.filter((c) => c.subjectType === 'pet'));

  const totalHumansAvailable = eligible.filter((c) => c.subjectType !== 'pet').length;
  // Prefer humans over pets! Only pull in pets if explicitly requested or fewer than 2 humans exist in village.
  const orderedPool =
    includePets || totalHumansAvailable < 2
      ? [...humansOnline, ...humansOffline, ...pets]
      : [...humansOnline, ...humansOffline];

  const slotsLeft = maxSize * 2 - (g.teams[0].members.length + g.teams[1].members.length);
  const toPlace = orderedPool.slice(0, Math.max(0, slotsLeft));

  for (const ch of toPlace) {
    // Always balance onto the smaller team first
    const t0Len = g.teams[0].members.length;
    const t1Len = g.teams[1].members.length;
    const target = t0Len <= t1Len ? (t0Len < maxSize ? g.teams[0] : g.teams[1]) : t1Len < maxSize ? g.teams[1] : g.teams[0];
    if (target && target.members.length < maxSize) {
      target.members.push({
        id: ch.id,
        name: ch.name,
        charId: ch.id,
        heroUrl: (ch.frames && ch.frames.idle) || ch.heroUrl || null,
        subjectType: ch.subjectType || 'person',
      });
    }
  }

  const placedTotal = g.teams[0].members.length + g.teams[1].members.length;
  const benched = Math.max(0, eligible.length - placedTotal);
  setEvent(
    g,
    'teams-drafted',
    benched > 0
      ? `🎲 Split ${g.teams[0].members.length} vs ${g.teams[1].members.length} onto the podiums! (${benched} cheering in the audience!)`
      : '🎲 Family cast split evenly onto both teams!'
  );
  schedulePersist(slug);
  return g;
}

function quickStartGame(slug, villageCharacters = [], options = {}) {
  const g = getGame(slug);
  g.active = true;
  g.isStaleMatch = false;
  updateConfig(slug, options);
  if (!g.teams[0].members.length || !g.teams[1].members.length) {
    const keepExisting = g.teams[0].members.length > 0 || g.teams[1].members.length > 0;
    autoDraftCharacters(slug, villageCharacters, {
      includePets: Boolean(options.includePets),
      onlineCharIds: options.onlineCharIds || (onlineCharIdsProvider ? onlineCharIdsProvider(slug) : []),
      keepExisting,
    });
  }
  return startGame(slug, options);
}

// =========================================================================
// STARTING GAME & ROUND LIFECYCLE
// =========================================================================
function startGame(slug, options = {}) {
  const g = getGame(slug);
  clearFastMoneyTimer(slug);
  updateConfig(slug, options);
  if (!g.teams[0].members.length || !g.teams[1].members.length) {
    throw new Error(
      `Add at least 1 character to BOTH ${g.teams[0].name} and ${g.teams[1].name} before starting!`
    );
  }
  g.active = true;
  g.isStaleMatch = false;
  g.teams[0].score = 0;
  g.teams[1].score = 0;
  g.roundNumber = 0;
  g.fastMoney = null;
  g.roundWinnerTeamId = null;
  g.matchStats = {};
  g.statsFinalized = false;
  g.undoStack = [];

  const extraBoards = getCustomBoards(slug).mainQuestions;
  const excludeSet = new Set(g.usedQuestionIds);
  const preservedQueued = g.queuedBoardPrompt && g.questionQueue?.length ? g.questionQueue[0] : null;
  if (preservedQueued) excludeSet.add(preservedQueued.id);
  const freshQueue = qBank.getQuestionsByCategories(g.categories, excludeSet, g.totalRounds + 4, extraBoards);
  g.questionQueue = preservedQueued ? [preservedQueued, ...freshQueue] : freshQueue;
  return startNextRound(slug);
}

function startNextRound(slug, customQuestion = null, { suddenDeath = false } = {}) {
  const g = getGame(slug);
  clearFastMoneyTimer(slug);

  let q = customQuestion;
  if (!q) {
    if (!g.questionQueue.length) {
      const extraBoards = getCustomBoards(slug).mainQuestions;
      g.questionQueue = qBank.getQuestionsByCategories(g.categories, new Set(g.usedQuestionIds), 5, extraBoards);
    }
    q = g.questionQueue.shift();
  }
  if (!q) throw new Error('No survey questions left!');
  if (g.queuedBoardPrompt && q.prompt === g.queuedBoardPrompt) {
    g.queuedBoardPrompt = null;
  }

  g.suddenDeath = Boolean(suddenDeath);
  if (!g.suddenDeath) {
    g.roundNumber = (g.roundNumber || 0) + 1;
    if (g.roundNumber > g.totalRounds && customQuestion) {
      g.totalRounds = g.roundNumber;
    }
    g.multiplier = multiplierForRound(g.roundNumber, g.totalRounds);
  } else {
    g.multiplier = 3; // Sudden Death Tiebreaker is 3X!
  }
  g.currentQuestion = q;
  if (!g.usedQuestionIds.includes(q.id)) g.usedQuestionIds.push(q.id);
  g.revealedIndices = [];
  g.roundPot = 0;
  g.strikes = 0;
  g.controllingTeamId = null;
  g.stealingTeamId = null;
  g.roundWinnerTeamId = null;
  g.roundSummaryText = '';
  g.pendingGuess = null;
  g.isStaleMatch = false;
  g.phase = 'faceoff';
  g.faceoff = {
    buzzerOpen: true,
    buzzedTeamId: null,
    buzzedPlayer: null,
    buzzedAt: null,
    firstTeamId: null,
    firstRank: null,
    firstTeamMissed: false,
    awaitingRebuttal: false,
    rebuttalTeamId: null,
    winnerTeamId: null,
  };

  const multLabel = g.suddenDeath
    ? '⚡ SUDDEN DEATH TIEBREAKER (3X)!!'
    : g.multiplier === 3
      ? 'TRIPLE POINTS! 🔥'
      : g.multiplier === 2
        ? 'DOUBLE POINTS! ⚡'
        : 'FACE-OFF!';
  setEvent(
    g,
    'round-start',
    g.suddenDeath
      ? `⚡ SUDDEN DEATH TIEBREAKER! Scores are tied — winner of this round takes it all! Hands on buzzers!`
      : `Round ${g.roundNumber}: ${multLabel} Hands on buzzers!`,
    {
      roundNumber: g.roundNumber,
      multiplier: g.multiplier,
      suddenDeath: g.suddenDeath,
      prompt: q.prompt,
    }
  );
  schedulePersist(slug);
  return g;
}

function skipQuestion(slug) {
  const g = getGame(slug);
  pushUndoSnapshot(g, 'Skip Question');
  if (!g.questionQueue.length) {
    const extraBoards = getCustomBoards(slug).mainQuestions;
    g.questionQueue = qBank.getQuestionsByCategories(g.categories, new Set(g.usedQuestionIds), 5, extraBoards);
  }
  const q = g.questionQueue.shift();
  if (!q) return g;
  if (g.queuedBoardPrompt && q.prompt === g.queuedBoardPrompt) {
    g.queuedBoardPrompt = null;
  }
  g.currentQuestion = q;
  if (!g.usedQuestionIds.includes(q.id)) g.usedQuestionIds.push(q.id);
  g.revealedIndices = [];
  g.roundPot = 0;
  g.strikes = 0;
  g.controllingTeamId = null;
  g.stealingTeamId = null;
  g.roundWinnerTeamId = null;
  g.roundSummaryText = '';
  g.pendingGuess = null;
  g.phase = 'faceoff';
  g.faceoff = {
    buzzerOpen: true,
    buzzedTeamId: null,
    buzzedPlayer: null,
    buzzedAt: null,
    firstTeamId: null,
    firstRank: null,
    firstTeamMissed: false,
    awaitingRebuttal: false,
    rebuttalTeamId: null,
    winnerTeamId: null,
  };
  setEvent(g, 'question-skipped', '🔀 Fresh survey question loaded! Hands on buzzers!', {
    prompt: q.prompt,
  });
  schedulePersist(slug);
  return g;
}

function injectCustomQuestion(slug, questionObj) {
  const g = getGame(slug);
  if (g.phase === 'lobby' || g.phase === 'victory') {
    g.active = true;
    g.teams[0].score = g.phase === 'lobby' ? 0 : g.teams[0].score;
    g.teams[1].score = g.phase === 'lobby' ? 0 : g.teams[1].score;
  }
  if (g.phase === 'faceoff' && g.revealedIndices.length === 0) {
    g.currentQuestion = questionObj;
    g.pendingGuess = null;
    g.faceoff.buzzerOpen = true;
    g.faceoff.buzzedTeamId = null;
    g.faceoff.buzzedPlayer = null;
    setEvent(g, 'custom-question', `✨ Custom Survey Board loaded: "${questionObj.prompt}"`, {
      prompt: questionObj.prompt,
    });
    schedulePersist(slug);
    return g;
  }
  return startNextRound(slug, questionObj);
}

// =========================================================================
// FACE-OFF BUZZER & PLAY-OR-PASS
// =========================================================================
function buzzIn(slug, { teamId, playerName, charId = null }) {
  const g = getGame(slug);
  if (g.phase !== 'faceoff') {
    throw new Error('Buzzers are only active during the Face-Off!');
  }
  if (!g.faceoff.buzzerOpen) {
    return { accepted: false, game: g };
  }
  const team = getTeam(g, teamId);
  if (!team) throw new Error('Join a team before buzzing in!');

  if (g.faceoff.awaitingRebuttal && g.faceoff.rebuttalTeamId && g.faceoff.rebuttalTeamId !== teamId) {
    return { accepted: false, game: g };
  }

  g.faceoff.buzzerOpen = false;
  g.faceoff.buzzedTeamId = team.id;
  g.faceoff.buzzedPlayer = {
    name: String(playerName || team.name).trim().slice(0, 24),
    charId: charId || null,
  };
  g.faceoff.buzzedAt = Date.now();

  if (charId) {
    recordPlayerActionStat(g, charId, g.faceoff.buzzedPlayer.name, { buzzesWon: 1 });
  }

  setEvent(g, 'buzz', `🔔 ${g.faceoff.buzzedPlayer.name} (${team.name}) BUZZED IN FIRST!`, {
    teamId: team.id,
    teamName: team.name,
    playerName: g.faceoff.buzzedPlayer.name,
  });
  schedulePersist(slug);
  return { accepted: true, game: g };
}

function resetBuzzer(slug) {
  const g = getGame(slug);
  if (g.phase !== 'faceoff') return g;
  g.faceoff.buzzerOpen = true;
  g.faceoff.buzzedTeamId = null;
  g.faceoff.buzzedPlayer = null;
  g.faceoff.buzzedAt = null;
  g.pendingGuess = null;
  setEvent(g, 'buzzer-reset', '🔔 Buzzers reset! Ready… SET… BUZZ!');
  schedulePersist(slug);
  return g;
}

function choosePlayOrPass(slug, decision, overrideTeamId = null) {
  const g = getGame(slug);
  if (!['play-or-pass', 'faceoff'].includes(g.phase)) {
    throw new Error('Play or Pass can only be called right after the Face-Off!');
  }
  const winnerId = overrideTeamId || g.faceoff.winnerTeamId || g.faceoff.buzzedTeamId || g.teams[0].id;
  const winner = getTeam(g, winnerId);
  const other = getOtherTeam(g, winnerId);
  if (!winner) throw new Error('Team not found');

  pushUndoSnapshot(g, decision === 'pass' ? `${winner.name} Pass` : `${winner.name} Play`);

  if (decision === 'pass' && other) {
    g.controllingTeamId = other.id;
    g.stealingTeamId = winner.id;
    g.phase = 'playing';
    g.strikes = 0;
    setEvent(g, 'pass', `${winner.name} PASSED! ${other.name} is playing the board!`, {
      teamId: other.id,
      teamName: other.name,
      otherTeamName: winner.name,
    });
  } else {
    g.controllingTeamId = winner.id;
    g.stealingTeamId = other ? other.id : null;
    g.phase = 'playing';
    g.strikes = 0;
    setEvent(g, 'play', `${winner.name} chose to PLAY the board! 🔥`, {
      teamId: winner.id,
      teamName: winner.name,
      otherTeamName: other ? other.name : null,
    });
  }
  g.pendingGuess = null;
  schedulePersist(slug);
  return g;
}

// =========================================================================
// REVEALING ANSWERS, STRIKES, STEALS, DISMISS & SMART AUTO-JUDGE
// =========================================================================
function dismissPendingGuess(slug, { asDuplicate = false } = {}) {
  const g = getGame(slug);
  if (!g.pendingGuess) return g;
  const pg = g.pendingGuess;
  pushUndoSnapshot(g, asDuplicate ? `Duplicate "${pg.text}"` : `Dismiss "${pg.text}"`);
  g.pendingGuess = null;
  if (asDuplicate) {
    setEvent(g, 'duplicate-guess', `🔁 "${pg.text}" is already on the board — no strike! Try another!`, {
      teamId: pg.teamId,
      playerName: pg.playerName,
    });
  } else {
    setEvent(g, 'guess-dismissed', `🎤 Host dismissed "${pg.text}" (no strike) — try again!`, {
      teamId: pg.teamId,
      playerName: pg.playerName,
    });
  }
  schedulePersist(slug);
  return g;
}

function revealAnswer(
  slug,
  answerIndex,
  { actorName = null, actorCharId = null, teamId = null, force = false, hostReaction = '' } = {}
) {
  const g = getGame(slug);
  if (!g.currentQuestion) throw new Error('No active question!');
  const idx = Number(answerIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= g.currentQuestion.answers.length) {
    throw new Error('Invalid answer slot');
  }
  if (g.revealedIndices.includes(idx)) {
    return { alreadyRevealed: true, game: g };
  }

  const ans = g.currentQuestion.answers[idx];
  const cleanReaction = String(hostReaction || '').trim().slice(0, 140);
  pushUndoSnapshot(g, `Flip #${idx + 1} (${ans.text})`);

  const earned = ans.points * g.multiplier;
  const pendingCharId = g.pendingGuess?.charId || null;
  const pendingName = g.pendingGuess?.playerName || null;
  const creditCharId = actorCharId || pendingCharId || (g.phase === 'faceoff' ? g.faceoff.buzzedPlayer?.charId : null);
  const creditName = actorName || pendingName || (g.phase === 'faceoff' ? g.faceoff.buzzedPlayer?.name : null);

  g.revealedIndices.push(idx);
  g.pendingGuess = null;

  // Round-end peek reveal doesn't change score
  if (g.phase === 'round-end') {
    setEvent(g, 'reveal-missed', `Board #${idx + 1}: ${ans.text} (${ans.points})`, {
      answerIndex: idx,
      answerText: ans.text,
      points: ans.points,
    });
    schedulePersist(slug);
    return { revealed: true, answer: ans, game: g };
  }

  g.roundPot += earned;

  if (creditCharId) {
    recordPlayerActionStat(g, creditCharId, creditName, {
      answersHit: 1,
      topAnswers: idx === 0 ? 1 : 0,
      steals: g.phase === 'steal' ? 1 : 0,
      pointsContributed: g.phase === 'steal' ? g.roundPot : earned,
    });
  }

  // FACE-OFF LOGIC!
  if (g.phase === 'faceoff') {
    const activeTeamId = teamId || g.faceoff.buzzedTeamId || (g.faceoff.awaitingRebuttal ? g.faceoff.rebuttalTeamId : g.teams[0].id);
    const activeTeam = getTeam(g, activeTeamId);
    const otherTeam = getOtherTeam(g, activeTeamId);

    // If first team already missed and this is the second team hitting ANY answer -> instant Face-Off win!
    if (g.faceoff.firstTeamMissed && activeTeam) {
      g.faceoff.winnerTeamId = activeTeam.id;
      g.phase = 'play-or-pass';
      setEvent(g, 'faceoff-win', `✨ SURVEY SAYS: "${ans.text}" (${ans.points})! ${activeTeam.name} wins the Face-Off — PLAY or PASS?`, {
        teamId: activeTeam.id,
        teamName: activeTeam.name,
        answerIndex: idx,
        answerText: ans.text,
        points: earned,
        playerName: creditName,
        hostReaction: cleanReaction || undefined,
      });
      schedulePersist(slug);
      return { revealed: true, answer: ans, game: g };
    }

    // If awaiting rebuttal from the second team: compare ranks (lower index = higher rank!)
    if (g.faceoff.awaitingRebuttal && g.faceoff.firstTeamId) {
      const winnerId = idx < g.faceoff.firstRank ? activeTeam.id : g.faceoff.firstTeamId;
      const winner = getTeam(g, winnerId);
      g.faceoff.winnerTeamId = winner.id;
      g.phase = 'play-or-pass';
      setEvent(
        g,
        'faceoff-win',
        `✨ "${ans.text}" (#${idx + 1}, ${ans.points} pts)! ${winner.name} wins the Face-Off — PLAY or PASS?`,
        {
          teamId: winner.id,
          teamName: winner.name,
          answerIndex: idx,
          answerText: ans.text,
          points: earned,
          playerName: creditName,
          hostReaction: cleanReaction || undefined,
        }
      );
      schedulePersist(slug);
      return { revealed: true, answer: ans, game: g };
    }

    // First team hit #1 answer -> automatic Face-Off win!
    if (idx === 0) {
      g.faceoff.firstTeamId = activeTeam.id;
      g.faceoff.firstRank = 0;
      g.faceoff.winnerTeamId = activeTeam.id;
      g.phase = 'play-or-pass';
      setEvent(g, 'faceoff-top', `💥 #1 ANSWER! "${ans.text}" (${ans.points} pts)! ${activeTeam.name} — PLAY or PASS?`, {
        teamId: activeTeam.id,
        teamName: activeTeam.name,
        answerIndex: idx,
        answerText: ans.text,
        points: earned,
        playerName: creditName,
        hostReaction: cleanReaction || undefined,
      });
      schedulePersist(slug);
      return { revealed: true, answer: ans, game: g };
    }

    // First team hit #2..#N -> give other team rebuttal chance to beat it!
    g.faceoff.firstTeamId = activeTeam.id;
    g.faceoff.firstRank = idx;
    g.faceoff.awaitingRebuttal = true;
    g.faceoff.rebuttalTeamId = otherTeam ? otherTeam.id : null;
    g.faceoff.buzzedTeamId = otherTeam ? otherTeam.id : null;
    g.faceoff.buzzedPlayer = otherTeam ? { name: otherTeam.name, charId: null } : null;
    g.faceoff.buzzerOpen = false;
    setEvent(
      g,
      'faceoff-rebuttal',
      `✨ "${ans.text}" (#${idx + 1}, ${ans.points} pts)! ${otherTeam ? otherTeam.name : 'Other team'} — can you beat #${idx + 1}?`,
      {
        teamId: activeTeam.id,
        teamName: activeTeam.name,
        otherTeamName: otherTeam ? otherTeam.name : 'Other team',
        answerIndex: idx,
        answerText: ans.text,
        points: earned,
        playerName: creditName,
        hostReaction: cleanReaction || undefined,
      }
    );
    schedulePersist(slug);
    return { revealed: true, answer: ans, game: g };
  }

  // STEAL PHASE LOGIC!
  if (g.phase === 'steal') {
    const stealer = getTeam(g, g.stealingTeamId) || getOtherTeam(g, g.controllingTeamId);
    stealer.score += g.roundPot;
    g.roundWinnerTeamId = stealer.id;
    g.phase = 'round-end';
    g.roundSummaryText = `🔥 STEAL! "${ans.text}" was on the board! ${stealer.name} steals ${g.roundPot} points!`;
    setEvent(g, 'steal-success', g.roundSummaryText, {
      teamId: stealer.id,
      teamName: stealer.name,
      answerIndex: idx,
      answerText: ans.text,
      points: g.roundPot,
      playerName: creditName,
      hostReaction: cleanReaction || undefined,
    });
    schedulePersist(slug);
    return { revealed: true, answer: ans, stolen: true, game: g };
  }

  // MAIN PLAYING PHASE!
  const controller = getTeam(g, g.controllingTeamId) || g.teams[0];
  const boardCleared = g.revealedIndices.length >= g.currentQuestion.answers.length;
  if (boardCleared) {
    controller.score += g.roundPot;
    g.roundWinnerTeamId = controller.id;
    g.phase = 'round-end';
    g.roundSummaryText = `🎉 BOARD CLEARED! ${controller.name} sweeps the round for ${g.roundPot} points!`;
    setEvent(g, 'board-cleared', g.roundSummaryText, {
      teamId: controller.id,
      teamName: controller.name,
      answerIndex: idx,
      answerText: ans.text,
      points: g.roundPot,
      playerName: creditName,
      hostReaction: cleanReaction || undefined,
    });
  } else {
    setEvent(g, 'answer-hit', `✨ SURVEY SAYS: "${ans.text}" — +${earned} pts!`, {
      teamId: controller.id,
      teamName: controller.name,
      answerIndex: idx,
      answerText: ans.text,
      points: earned,
      playerName: creditName,
      hostReaction: cleanReaction || undefined,
    });
  }
  schedulePersist(slug);
  return { revealed: true, answer: ans, game: g };
}

function recordStrike(slug, { actorName = null, actorCharId = null, guessText = null, hostReaction = '' } = {}) {
  const g = getGame(slug);
  if (!['faceoff', 'playing', 'steal'].includes(g.phase)) {
    throw new Error('Strikes only apply during Face-Off, Playing, or Steal!');
  }

  pushUndoSnapshot(g, g.phase === 'steal' ? 'Steal Strike' : `Strike${guessText ? ` (${guessText})` : ''}`);

  const creditCharId = actorCharId || g.pendingGuess?.charId || null;
  const creditName = actorName || g.pendingGuess?.playerName || null;
  const missText = guessText || g.pendingGuess?.text || null;
  const cleanReaction = String(hostReaction || '').trim().slice(0, 140);
  const missLead = missText ? `${creditName ? `${creditName}: ` : ''}"${missText}" — ` : '';
  const reactionTail = cleanReaction ? ` 🎙️ ${cleanReaction}` : '';
  g.pendingGuess = null;

  if (creditCharId) {
    recordPlayerActionStat(g, creditCharId, creditName, { strikes: 1 });
  }

  // FACE-OFF STRIKE
  if (g.phase === 'faceoff') {
    const activeTeamId = g.faceoff.buzzedTeamId || g.faceoff.rebuttalTeamId;
    const activeTeam = getTeam(g, activeTeamId);
    const otherTeam = activeTeam ? getOtherTeam(g, activeTeam.id) : null;

    if (g.faceoff.awaitingRebuttal && g.faceoff.firstTeamId) {
      const winner = getTeam(g, g.faceoff.firstTeamId);
      g.faceoff.winnerTeamId = winner.id;
      g.phase = 'play-or-pass';
      setEvent(g, 'strike', `❌ ${missLead}Not on the board! ${winner.name} wins the Face-Off — PLAY or PASS?${reactionTail}`, {
        teamId: activeTeam?.id,
        winnerTeamName: winner.name,
        faceoffDecided: true,
        strikeCount: 1,
        guessText: missText,
        playerName: creditName,
        hostReaction: cleanReaction || undefined,
      });
      schedulePersist(slug);
      return g;
    }

    if (!g.faceoff.firstTeamMissed && activeTeam && otherTeam) {
      g.faceoff.firstTeamMissed = true;
      g.faceoff.firstTeamId = activeTeam.id;
      g.faceoff.buzzedTeamId = otherTeam.id;
      g.faceoff.buzzedPlayer = { name: otherTeam.name, charId: null };
      g.faceoff.buzzerOpen = false;
      setEvent(g, 'strike', `❌ ${missLead}Not up there! Over to ${otherTeam.name} — ANY answer on the board wins!${reactionTail}`, {
        teamId: activeTeam.id,
        nextTeamName: otherTeam.name,
        strikeCount: 1,
        guessText: missText,
        playerName: creditName,
        hostReaction: cleanReaction || undefined,
      });
      schedulePersist(slug);
      return g;
    }

    g.faceoff.firstTeamMissed = false;
    g.faceoff.firstTeamId = null;
    g.faceoff.buzzedTeamId = null;
    g.faceoff.buzzedPlayer = null;
    g.faceoff.buzzerOpen = true;
    setEvent(g, 'strike', `❌ ${missLead}Still nada! Buzzers are BACK OPEN — let's try again!${reactionTail}`, {
      teamId: activeTeam?.id,
      reopenedBuzzers: true,
      strikeCount: 1,
      guessText: missText,
      playerName: creditName,
      hostReaction: cleanReaction || undefined,
    });
    schedulePersist(slug);
    return g;
  }

  // STEAL FAILED!
  if (g.phase === 'steal') {
    const controller = getTeam(g, g.controllingTeamId) || g.teams[0];
    const stealer = getTeam(g, g.stealingTeamId);
    controller.score += g.roundPot;
    g.roundWinnerTeamId = controller.id;
    g.phase = 'round-end';
    g.roundSummaryText = `❌ ${missLead}STEAL FAILED! ${controller.name} keeps the bank of ${g.roundPot} points!${reactionTail}`;
    setEvent(g, 'steal-failed', g.roundSummaryText, {
      teamId: stealer?.id,
      winnerTeamId: controller.id,
      winnerTeamName: controller.name,
      strikeCount: 1,
      points: g.roundPot,
      guessText: missText,
      playerName: creditName,
      hostReaction: cleanReaction || undefined,
    });
    schedulePersist(slug);
    return g;
  }

  // MAIN PLAYING PHASE STRIKE (1, 2, 3 -> STEAL!)
  if (g.phase === 'playing') {
    g.strikes = Math.min(3, g.strikes + 1);
    const controller = getTeam(g, g.controllingTeamId);
    const stealer = getOtherTeam(g, g.controllingTeamId);

    if (g.strikes >= 3 && stealer) {
      g.stealingTeamId = stealer.id;
      g.phase = 'steal';
      setEvent(
        g,
        'strike-three',
        `❌❌❌ ${missLead}THREE STRIKES! ${stealer.name} — HUDDLE UP FOR THE ${g.roundPot}-POINT STEAL! 🔥${reactionTail}`,
        {
          teamId: controller?.id,
          stealingTeamId: stealer.id,
          stealingTeamName: stealer.name,
          roundPot: g.roundPot,
          strikeCount: 3,
          guessText: missText,
          playerName: creditName,
          hostReaction: cleanReaction || undefined,
        }
      );
    } else {
      setEvent(g, 'strike', `❌ ${missLead}STRIKE ${g.strikes}!${reactionTail}`, {
        teamId: controller?.id,
        teamName: controller?.name,
        strikeCount: g.strikes,
        guessText: missText,
        playerName: creditName,
        hostReaction: cleanReaction || undefined,
      });
    }
  }
  schedulePersist(slug);
  return g;
}

function revealAllRemaining(slug) {
  const g = getGame(slug);
  if (!g.currentQuestion) return g;
  pushUndoSnapshot(g, 'Reveal All Remaining');
  const newlyRevealed = [];
  g.currentQuestion.answers.forEach((_, idx) => {
    if (!g.revealedIndices.includes(idx)) {
      g.revealedIndices.push(idx);
      newlyRevealed.push(idx);
    }
  });
  g.pendingGuess = null;

  if (['faceoff', 'play-or-pass', 'playing', 'steal'].includes(g.phase)) {
    const controller = g.controllingTeamId ? getTeam(g, g.controllingTeamId) : null;
    if (controller && g.roundPot > 0) {
      controller.score += g.roundPot;
      g.roundWinnerTeamId = controller.id;
      g.roundSummaryText = `👀 Board revealed! ${controller.name} takes the ${g.roundPot}-point bank!`;
    } else {
      g.roundSummaryText = '👀 All survey answers revealed — ready for the next round!';
    }
    g.phase = 'round-end';
    setEvent(g, 'reveal-all', g.roundSummaryText, {
      newlyRevealed,
      teamId: controller?.id || null,
      points: g.roundPot,
    });
    schedulePersist(slug);
    return g;
  }

  setEvent(g, 'reveal-all', '👀 Here’s everything left on the survey board!', { newlyRevealed });
  schedulePersist(slug);
  return g;
}

function awardRoundToTeam(slug, teamId) {
  const g = getGame(slug);
  const team = getTeam(g, teamId);
  if (!team) throw new Error('Team not found');
  if (g.phase !== 'round-end') {
    pushUndoSnapshot(g, `Award Round to ${team.name}`);
    team.score += g.roundPot;
    g.roundWinnerTeamId = team.id;
    g.phase = 'round-end';
    g.roundSummaryText = `🏆 ${team.name} takes the round for ${g.roundPot} points!`;
    setEvent(g, 'round-awarded', g.roundSummaryText, { teamId: team.id, points: g.roundPot });
    schedulePersist(slug);
  }
  return g;
}

function adjustScore(slug, teamId, delta) {
  const g = getGame(slug);
  const team = getTeam(g, teamId);
  if (!team) throw new Error('Team not found');
  const d = Math.round(Number(delta) || 0);
  if (!d) return g;
  pushUndoSnapshot(g, `Score ${team.name} ${d > 0 ? `+${d}` : d}`);
  team.score = Math.max(0, team.score + d);
  setEvent(g, 'score-adjusted', `🎛️ Score adjusted: ${team.name} ${d > 0 ? `+${d}` : d} (now ${team.score})`, {
    teamId: team.id,
    delta: d,
  });
  schedulePersist(slug);
  return g;
}

async function submitGuess(slug, { teamId, playerName, charId = null, text }) {
  const g = getGame(slug);
  const cleanText = String(text || '').trim().slice(0, 90);
  if (!cleanText) throw new Error('Type your answer first!');
  if (!g.currentQuestion) throw new Error('No active question right now!');

  if (!['faceoff', 'playing', 'steal'].includes(g.phase)) {
    throw new Error('Wait for the next round to submit an answer!');
  }

  // In faceoff, if nobody has buzzed yet, auto-buzz this player in if buzzer is open!
  if (g.phase === 'faceoff' && g.faceoff.buzzerOpen && teamId) {
    buzzIn(slug, { teamId, playerName, charId });
  }

  // Enforce turn ownership so the wrong team can't sabotage strikes
  const allowedTeam =
    g.phase === 'faceoff'
      ? g.faceoff.buzzedTeamId || g.faceoff.rebuttalTeamId
      : g.phase === 'playing'
        ? g.controllingTeamId
        : g.stealingTeamId;

  if (allowedTeam && teamId && teamId !== allowedTeam) {
    const err = new Error(`Hold on! It's ${getTeam(g, allowedTeam)?.name || 'the other team'}'s turn to answer!`);
    err.status = 403;
    throw err;
  }

  const revealedSet = new Set(g.revealedIndices);
  let match = qBank.matchAnswer(cleanText, g.currentQuestion, revealedSet);
  let hostReaction = '';

  // Pure Live Host MC mode: queue for MC confirmation with smart suggestion!
  if (g.judgeMode === 'host') {
    g.pendingGuess = {
      id: uuidv4().slice(0, 8),
      teamId: teamId || allowedTeam,
      playerName: String(playerName || 'Player').slice(0, 24),
      charId,
      text: cleanText,
      suggestedIndex: match.index,
      suggestedText: match.answer?.text || null,
      alreadyRevealed: match.alreadyRevealed,
      confidence: match.confidence,
      at: Date.now(),
    };
    setEvent(g, 'guess-submitted', `🎤 ${g.pendingGuess.playerName} guessed: "${cleanText}" — Survey says…`, {
      teamId: g.pendingGuess.teamId,
      playerName: g.pendingGuess.playerName,
      guessText: cleanText,
    });
    schedulePersist(slug);
    return { mode: 'host-review', pendingGuess: g.pendingGuess, game: g };
  }

  // Hybrid Auto-Judge Mode: Gemini semantic judge + warm, family-friendly game-show host reaction!
  // Strictly gated by Feud-specific flag (ENABLE_FEUD_GEMINI_JUDGE); reserves conservative $0.0045 ceiling and commits actual token cost!
  const feudVillage = store.getVillage(slug);
  const allowFeudAi = feudAudio.isFeudGeminiJudgeAllowedForVillage(feudVillage);
  if (!match.matched && !match.alreadyRevealed && allowFeudAi) {
    const giftPass = require('./gift-pass');
    const activeTeamName = getTeam(g, teamId || allowedTeam)?.name || '';
    const snapRoundEpoch = g.roundEpoch || 0;
    const snapTurnEpoch = g.turnEpoch || 0;
    const snapQuestionId = g.currentQuestion?.id || null;
    const snapPhase = g.phase;

    const resv = giftPass.reserveAction({
      village: feudVillage,
      action: 'feudAiJudge',
      bucket: 'otherAi',
      estCostUsd: 0.0045,
      countAgainstQuota: false,
    });
    if (resv.allowed) {
      try {
        const aiMatch = await qBank.judgeGuessWithAI(cleanText, g.currentQuestion, g.revealedIndices, {
          allowDirectGemini: true,
          playerName,
          teamName: activeTeamName,
          phase: g.phase,
          strikes: g.strikes,
          includeReaction: true,
        });
        if (aiMatch) {
          giftPass.commitReservation(
            resv.reservationId,
            aiMatch.actualCostUsd || resv.estCostUsd,
            `feud ai judge (${aiMatch.model || 'gemini'})`
          );
          if (aiMatch.hostReaction) hostReaction = aiMatch.hostReaction;
          if (aiMatch.matched || aiMatch.alreadyRevealed) {
            match = aiMatch;
          }
        } else {
          giftPass.releaseReservation(resv.reservationId, 'feud judge returned empty');
        }
      } catch (err) {
        if (err?.hadUncertainAttempt || giftPass.isLikelyUncertainProviderError(err)) {
          giftPass.markReservationUncertain(resv.reservationId, err?.message || 'feud judge error');
        } else {
          giftPass.releaseReservation(resv.reservationId, err?.message || 'feud judge pre-dispatch failure');
        }
      }

      // Drop late/stale AI judge result if the round, turn, phase, or active match moved on while Gemini was responding!
      const liveGame = gamesByVillage.get(slug);
      if (
        liveGame !== g ||
        !liveGame.active ||
        (liveGame.roundEpoch || 0) !== snapRoundEpoch ||
        (liveGame.turnEpoch || 0) !== snapTurnEpoch ||
        liveGame.currentQuestion?.id !== snapQuestionId ||
        liveGame.phase !== snapPhase
      ) {
        return { mode: 'auto', outcome: 'stale-ignored', stale: true, game: liveGame || g };
      }
    }
  }

  if (match.alreadyRevealed) {
    setEvent(g, 'duplicate-guess', `🔁 "${cleanText}" is already up on the board! Try another!`, {
      teamId: teamId || allowedTeam,
      playerName,
      hostReaction: hostReaction || undefined,
    });
    schedulePersist(slug);
    return { mode: 'auto', outcome: 'duplicate', hostReaction, game: g };
  }

  if (match.matched && match.index >= 0) {
    revealAnswer(slug, match.index, {
      actorName: playerName,
      actorCharId: charId,
      teamId: teamId || allowedTeam,
      hostReaction,
    });
    return { mode: 'auto', outcome: 'hit', answerIndex: match.index, hostReaction, game: g };
  }

  recordStrike(slug, {
    actorName: playerName,
    actorCharId: charId,
    guessText: cleanText,
    hostReaction,
  });
  return { mode: 'auto', outcome: 'strike', hostReaction, game: g };
}

// =========================================================================
// FAST MONEY 200-POINT CHAMPIONSHIP FINALE! (Human-First + Server Timer)
// =========================================================================
function defaultFmSeconds(which, explicitVal) {
  const num = Number(explicitVal);
  if (Number.isFinite(num) && num >= 0.2 && num <= 120) return num;
  const envVal = Number(process.env[which === 1 ? 'FEUD_FM_P1_SECONDS' : 'FEUD_FM_P2_SECONDS']);
  if (Number.isFinite(envVal) && envVal >= 0.2 && envVal <= 120) return envVal;
  return which === 1 ? 20 : 25;
}

function startFastMoney(
  slug,
  { teamId = null, player1CharId = null, player2CharId = null, player1Name = null, player2Name = null, p1Seconds = null, p2Seconds = null } = {}
) {
  const g = getGame(slug);
  clearFastMoneyTimer(slug);
  const winningTeam =
    (teamId && getTeam(g, teamId)) ||
    (g.teams[0].score >= g.teams[1].score ? g.teams[0] : g.teams[1]);

  // Human-first ordering — NEVER auto-pick a family dog as P1 or P2 if humans are on the team!
  const orderedMembers = sortHumansFirst(winningTeam.members || []);
  const p1Member =
    (player1CharId && orderedMembers.find((m) => m.charId === player1CharId)) ||
    orderedMembers[0] ||
    null;
  const p2Member =
    (player2CharId && orderedMembers.find((m) => m.charId === player2CharId)) ||
    orderedMembers.find((m) => m.charId !== p1Member?.charId) ||
    p1Member ||
    null;

  const p1 = player1Name || p1Member?.name || `${winningTeam.name} Player 1`;
  const p2 = player2Name || p2Member?.name || `${winningTeam.name} Player 2`;
  const extraFm = getCustomBoards(slug).fastMoney;
  const questions = qBank.getFastMoneyQuestions(new Set(), 5, extraFm);
  const s1 = defaultFmSeconds(1, p1Seconds);
  const s2 = defaultFmSeconds(2, p2Seconds);

  g.phase = 'fast-money';
  g.currentQuestion = null;
  g.pendingGuess = null;
  g.fastMoney = {
    teamId: winningTeam.id,
    teamName: winningTeam.name,
    stage: 'intro', // intro | p1-running | p1-reveal | p2-ready | p2-running | p2-reveal | complete
    player1Name: String(p1).slice(0, 24),
    player1CharId: p1Member?.charId || null,
    player2Name: String(p2).slice(0, 24),
    player2CharId: p2Member?.charId || null,
    p1Seconds: s1,
    p2Seconds: s2,
    timerStartedAt: null,
    timerDuration: s1,
    activeIndex: 0,
    questions,
    p1Entries: questions.map(() => ({ text: '', points: 0, matchIndex: -1, revealed: false })),
    p2Entries: questions.map(() => ({ text: '', points: 0, matchIndex: -1, revealed: false })),
    p1StatsRecorded: false,
    p2StatsRecorded: false,
    wonGrandPrize: false,
  };

  setEvent(g, 'fm-intro', `⚡ FAST MONEY! ${winningTeam.name} needs 200 points for the Grand Holiday Trophy!`, {
    teamId: winningTeam.id,
  });
  schedulePersist(slug);
  return g;
}

function selectFastMoneyPlayers(slug, { player1CharId = undefined, player2CharId = undefined, player1Name = undefined, player2Name = undefined } = {}) {
  const g = getGame(slug);
  if (g.phase !== 'fast-money' || !g.fastMoney) throw new Error('Fast Money is not active!');
  const fm = g.fastMoney;
  if (!['intro', 'p2-ready'].includes(fm.stage)) {
    throw new Error('Pick Fast Money players before starting the clock!');
  }
  const winTeam = getTeam(g, fm.teamId);
  const findChar = (cid) =>
    winTeam?.members?.find((m) => m.charId === cid) || store.getCharacter(slug, cid) || null;

  if (fm.stage === 'intro' && (player1CharId !== undefined || player1Name !== undefined)) {
    const m1 = player1CharId ? findChar(player1CharId) : null;
    if (m1) {
      fm.player1CharId = m1.charId || m1.id;
      fm.player1Name = String(m1.name).slice(0, 24);
    } else if (player1Name) {
      fm.player1Name = String(player1Name).trim().slice(0, 24);
    }
  }
  if (player2CharId !== undefined || player2Name !== undefined) {
    const m2 = player2CharId ? findChar(player2CharId) : null;
    if (m2) {
      fm.player2CharId = m2.charId || m2.id;
      fm.player2Name = String(m2.name).slice(0, 24);
    } else if (player2Name) {
      fm.player2Name = String(player2Name).trim().slice(0, 24);
    }
  }
  g.updatedAt = Date.now();
  schedulePersist(slug);
  return g;
}

function beginFastMoneyTurn(slug, playerNum, { playerName = null, playerCharId = null, seconds = null } = {}) {
  const g = getGame(slug);
  if (g.phase !== 'fast-money' || !g.fastMoney) throw new Error('Fast Money is not active!');
  const fm = g.fastMoney;

  if (playerNum === 1) {
    if (playerCharId) selectFastMoneyPlayers(slug, { player1CharId: playerCharId });
    if (playerName) fm.player1Name = String(playerName).trim().slice(0, 24);
    const dur = seconds ? defaultFmSeconds(1, seconds) : fm.p1Seconds;
    fm.p1Seconds = dur;
    fm.stage = 'p1-running';
    fm.activeIndex = 0;
    fm.timerDuration = dur;
    fm.timerStartedAt = Date.now();
    setEvent(g, 'fm-start-p1', `⏱️ GO ${fm.player1Name}! ${Math.round(dur)} seconds on the clock — 5 rapid-fire questions!`);
  } else {
    if (playerCharId) selectFastMoneyPlayers(slug, { player2CharId: playerCharId });
    if (playerName) fm.player2Name = String(playerName).trim().slice(0, 24);
    const dur = seconds ? defaultFmSeconds(2, seconds) : fm.p2Seconds;
    fm.p2Seconds = dur;
    fm.stage = 'p2-running';
    fm.activeIndex = 0;
    fm.timerDuration = dur;
    fm.timerStartedAt = Date.now();
    setEvent(g, 'fm-start-p2', `⏱️ GO ${fm.player2Name}! ${Math.round(dur)} seconds — DON'T repeat ${fm.player1Name}'s answers!`);
  }
  armFastMoneyTimer(slug);
  schedulePersist(slug);
  return g;
}

async function submitFastMoneyAnswer(slug, { questionIndex = null, text }) {
  const g = getGame(slug);
  if (g.phase !== 'fast-money' || !g.fastMoney) throw new Error('Fast Money is not active!');
  // Enforce server-authoritative expiry BEFORE accepting a late answer!
  if (checkFastMoneyExpiry(slug, { broadcast: false })) {
    return { duplicate: false, expired: true, game: g };
  }

  const fm = g.fastMoney;
  const isP1 = fm.stage === 'p1-running';
  const isP2 = fm.stage === 'p2-running';
  if (!isP1 && !isP2) throw new Error('Start the Fast Money clock first!');

  const idx = questionIndex !== null && questionIndex !== undefined ? Number(questionIndex) : fm.activeIndex;
  if (idx < 0 || idx >= fm.questions.length) throw new Error('Invalid Fast Money question index');

  const cleanText = String(text || '').trim().slice(0, 60);
  if (!cleanText) throw new Error('Enter an answer (or type "pass")!');

  const q = fm.questions[idx];
  const isPass = cleanText.toLowerCase() === 'pass' || cleanText === '-';
  let match = isPass ? { matched: false, index: -1 } : qBank.matchAnswer(cleanText, q, new Set());
  const feudVillage = store.getVillage(slug);
  const allowFeudAi = feudAudio.isFeudGeminiJudgeAllowedForVillage(feudVillage);
  if (!isPass && !match.matched && allowFeudAi) {
    const giftPass = require('./gift-pass');
    const snapStage = fm.stage;
    const snapStartedAt = fm.timerStartedAt;
    const snapRoundEpoch = g.roundEpoch || 0;

    const resv = giftPass.reserveAction({
      village: feudVillage,
      action: 'feudAiJudge',
      bucket: 'otherAi',
      estCostUsd: 0.0045,
      countAgainstQuota: false,
    });
    if (resv.allowed) {
      try {
        const aiMatch = await qBank.judgeGuessWithAI(cleanText, q, [], {
          allowDirectGemini: true,
          phase: 'fast-money',
          includeReaction: false,
        });
        if (aiMatch) {
          giftPass.commitReservation(
            resv.reservationId,
            aiMatch.actualCostUsd || resv.estCostUsd,
            `feud fm ai judge (${aiMatch.model || 'gemini'})`
          );
          if (aiMatch.matched) match = aiMatch;
        } else {
          giftPass.releaseReservation(resv.reservationId, 'feud fm judge returned empty');
        }
      } catch (err) {
        if (err?.hadUncertainAttempt || giftPass.isLikelyUncertainProviderError(err)) {
          giftPass.markReservationUncertain(resv.reservationId, err?.message || 'feud fm judge error');
        } else {
          giftPass.releaseReservation(resv.reservationId, err?.message || 'feud fm judge pre-dispatch failure');
        }
      }

      // Check expiry + stale turn/slot after awaiting Gemini so a slow response never writes into an expired or overwritten slot!
      checkFastMoneyExpiry(slug, { broadcast: false });
      const liveGame = gamesByVillage.get(slug);
      const liveFm = liveGame?.fastMoney;
      const liveEntries = liveFm ? (isP1 ? liveFm.p1Entries : liveFm.p2Entries) : null;
      if (
        liveGame !== g ||
        !liveGame.active ||
        liveGame.phase !== 'fast-money' ||
        !liveFm ||
        (liveGame.roundEpoch || 0) !== snapRoundEpoch ||
        liveFm.stage !== snapStage ||
        liveFm.timerStartedAt !== snapStartedAt ||
        Boolean(liveEntries?.[idx]?.text)
      ) {
        return {
          duplicate: false,
          expired: Boolean(liveFm && liveFm.stage !== snapStage),
          stale: true,
          game: liveGame || g,
        };
      }
    }
  }

  // Duplicate check for Player 2!
  if (isP2 && !isPass) {
    const p1 = fm.p1Entries[idx];
    const sameMatchedSlot = match.matched && p1.matchIndex >= 0 && match.index === p1.matchIndex;
    const sameRawText =
      p1.text &&
      qBank.normalizeText(p1.text) === qBank.normalizeText(cleanText) &&
      qBank.normalizeText(cleanText).length >= 2;

    if (sameMatchedSlot || sameRawText) {
      setEvent(g, 'fm-duplicate', `🚨 UH-UH! ${fm.player1Name} already said "${p1.text}"! Try another answer!`, {
        questionIndex: idx,
      });
      schedulePersist(slug);
      return { duplicate: true, expired: false, game: g };
    }
  }

  const entry = {
    text: isPass ? '(Passed)' : cleanText,
    points: match.matched && match.answer ? match.answer.points : 0,
    matchIndex: match.matched ? match.index : -1,
    revealed: false,
  };

  if (isP1) {
    fm.p1Entries[idx] = entry;
    const nextUnanswered = fm.p1Entries.findIndex((e, i) => i > idx && !e.text);
    const anyUnanswered = nextUnanswered >= 0 ? nextUnanswered : fm.p1Entries.findIndex((e) => !e.text);
    if (anyUnanswered >= 0) {
      fm.activeIndex = anyUnanswered;
    } else {
      clearFastMoneyTimer(slug);
      fm.stage = 'p1-reveal';
      fm.timerStartedAt = null;
      setEvent(g, 'fm-p1-done', `👏 Time's up for ${fm.player1Name}! Let's reveal the survey points!`);
    }
  } else {
    fm.p2Entries[idx] = entry;
    const nextUnanswered = fm.p2Entries.findIndex((e, i) => i > idx && !e.text);
    const anyUnanswered = nextUnanswered >= 0 ? nextUnanswered : fm.p2Entries.findIndex((e) => !e.text);
    if (anyUnanswered >= 0) {
      fm.activeIndex = anyUnanswered;
    } else {
      clearFastMoneyTimer(slug);
      fm.stage = 'p2-reveal';
      fm.timerStartedAt = null;
      setEvent(g, 'fm-p2-done', `🔥 ${fm.player2Name} is locked in! Time to reveal if they hit 200 POINTS!`);
    }
  }
  g.updatedAt = Date.now();
  schedulePersist(slug);
  return { duplicate: false, expired: false, entry, game: g };
}

function finishFastMoneyTurn(slug, { fromTimer = false } = {}) {
  const g = getGame(slug);
  if (g.phase !== 'fast-money' || !g.fastMoney) return g;
  const fm = g.fastMoney;
  // Idempotent! Never double-fire if already transitioned out of running!
  if (fm.stage !== 'p1-running' && fm.stage !== 'p2-running') return g;

  if (!fromTimer) pushUndoSnapshot(g, 'End Fast Money Clock');
  clearFastMoneyTimer(slug);

  if (fm.stage === 'p1-running') {
    fm.p1Entries.forEach((e) => {
      if (!e.text) e.text = '—';
    });
    fm.stage = 'p1-reveal';
    fm.timerStartedAt = null;
    setEvent(g, 'fm-p1-done', `⏱️ Time's up! Let's see how ${fm.player1Name} scored!`);
  } else if (fm.stage === 'p2-running') {
    fm.p2Entries.forEach((e) => {
      if (!e.text) e.text = '—';
    });
    fm.stage = 'p2-reveal';
    fm.timerStartedAt = null;
    setEvent(g, 'fm-p2-done', `⏱️ Time's up! Time to reveal ${fm.player2Name}'s points!`);
  }
  schedulePersist(slug);
  return g;
}

function revealFastMoneyNext(slug, { revealAll = false, overridePoints = null, playerNum = null, index = null } = {}) {
  const g = getGame(slug);
  if (g.phase !== 'fast-money' || !g.fastMoney) return g;
  const fm = g.fastMoney;

  // Optional Host 1-tap point override of a specific Fast Money cell!
  if (overridePoints !== null && playerNum && index !== null) {
    const arr = playerNum === 1 ? fm.p1Entries : fm.p2Entries;
    if (arr[index]) {
      pushUndoSnapshot(g, `Override FM Q${index + 1} Points`);
      const pts = Math.max(0, Math.min(100, Math.round(Number(overridePoints) || 0)));
      arr[index].points = pts;
      arr[index].revealed = true;
      const total =
        fm.p1Entries.reduce((s, e) => s + (e.revealed ? e.points : 0), 0) +
        fm.p2Entries.reduce((s, e) => s + (e.revealed ? e.points : 0), 0);
      if (fm.stage === 'p2-reveal' || fm.stage === 'complete') {
        fm.wonGrandPrize = total >= 200;
      }
      setEvent(g, 'fm-override', `✏️ Host set P${playerNum} Q${index + 1} to ${pts} pts (Total: ${total}/200)`, {
        points: pts,
        questionIndex: index,
      });
    }
    schedulePersist(slug);
    return g;
  }

  if (fm.stage === 'p1-reveal') {
    const targets = revealAll
      ? fm.p1Entries.map((e, i) => ({ e, i })).filter((x) => !x.e.revealed)
      : (() => {
          const nextIdx = fm.p1Entries.findIndex((e) => !e.revealed);
          return nextIdx >= 0 ? [{ e: fm.p1Entries[nextIdx], i: nextIdx }] : [];
        })();
    if (targets.length) pushUndoSnapshot(g, 'Reveal Fast Money P1');

    if (!revealAll && overridePoints !== null && overridePoints !== undefined && targets.length === 1) {
      targets[0].e.points = Math.max(0, Math.min(100, Math.round(Number(overridePoints) || 0)));
    }
    for (const t of targets) t.e.revealed = true;
    const allDone = fm.p1Entries.every((e) => e.revealed);
    const p1Total = fm.p1Entries.reduce((s, e) => s + e.points, 0);
    if (allDone) {
      fm.stage = 'p2-ready';
      if (!fm.p1StatsRecorded && fm.player1CharId) {
        fm.p1StatsRecorded = true;
        recordPlayerActionStat(g, fm.player1CharId, fm.player1Name, {
          fastMoneyScore: p1Total,
          pointsContributed: p1Total,
        });
      }
      setEvent(
        g,
        'fm-p1-scored',
        `🎯 ${fm.player1Name} scored ${p1Total} pts! ${fm.player2Name} needs ${Math.max(0, 200 - p1Total)} more!`,
        { points: p1Total }
      );
    } else if (targets[0]) {
      setEvent(
        g,
        targets[0].e.points > 0 ? 'fm-point-hit' : 'fm-point-zero',
        `Q${targets[0].i + 1}: "${targets[0].e.text}" → ${targets[0].e.points} pts!`,
        { points: targets[0].e.points }
      );
    }
    schedulePersist(slug);
    return g;
  }

  if (fm.stage === 'p2-reveal') {
    const targets = revealAll
      ? fm.p2Entries.map((e, i) => ({ e, i })).filter((x) => !x.e.revealed)
      : (() => {
          const nextIdx = fm.p2Entries.findIndex((e) => !e.revealed);
          return nextIdx >= 0 ? [{ e: fm.p2Entries[nextIdx], i: nextIdx }] : [];
        })();
    if (targets.length) pushUndoSnapshot(g, 'Reveal Fast Money P2');

    if (!revealAll && overridePoints !== null && overridePoints !== undefined && targets.length === 1) {
      targets[0].e.points = Math.max(0, Math.min(100, Math.round(Number(overridePoints) || 0)));
    }
    for (const t of targets) t.e.revealed = true;
    const p2Total = fm.p2Entries.reduce((s, e) => s + (e.revealed ? e.points : 0), 0);
    const total =
      fm.p1Entries.reduce((s, e) => s + (e.revealed ? e.points : 0), 0) +
      p2Total;

    const allDone = fm.p2Entries.every((e) => e.revealed);
    if (total >= 200) {
      fm.p2Entries.forEach((e) => (e.revealed = true));
      fm.wonGrandPrize = true;
      fm.stage = 'complete';
      const p2Full = fm.p2Entries.reduce((s, e) => s + e.points, 0);
      if (!fm.p2StatsRecorded && fm.player2CharId) {
        fm.p2StatsRecorded = true;
        recordPlayerActionStat(g, fm.player2CharId, fm.player2Name, {
          fastMoneyScore: p2Full,
          pointsContributed: p2Full,
        });
      }
      setEvent(g, 'fm-grand-win', `🏆 ${total} POINTS!! ${fm.teamName} WINS THE GRAND HOLIDAY FEUD TROPHY!! 🎉`, {
        teamId: fm.teamId,
        teamName: fm.teamName,
        points: total,
      });
    } else if (allDone) {
      fm.wonGrandPrize = false;
      fm.stage = 'complete';
      if (!fm.p2StatsRecorded && fm.player2CharId) {
        fm.p2StatsRecorded = true;
        recordPlayerActionStat(g, fm.player2CharId, fm.player2Name, {
          fastMoneyScore: p2Total,
          pointsContributed: p2Total,
        });
      }
      setEvent(g, 'fm-complete', `👏 ${fm.teamName} finished Fast Money with ${total} points! What a thriller!`, {
        teamId: fm.teamId,
        teamName: fm.teamName,
        points: total,
      });
    } else if (targets[0]) {
      setEvent(
        g,
        targets[0].e.points > 0 ? 'fm-point-hit' : 'fm-point-zero',
        `Q${targets[0].i + 1}: "${targets[0].e.text}" → ${targets[0].e.points} pts!`,
        { points: targets[0].e.points }
      );
    }
    schedulePersist(slug);
    return g;
  }
  return g;
}

function finishGameToVictory(slug) {
  const g = getGame(slug);
  const brand = getBrandingForSlug(slug);
  clearFastMoneyTimer(slug);
  g.phase = 'victory';
  g.currentQuestion = null;
  g.pendingGuess = null;
  g.suddenDeath = false;
  const isTie = g.teams[0].score === g.teams[1].score;
  const winner = isTie ? null : g.teams[0].score > g.teams[1].score ? g.teams[0] : g.teams[1];

  if (!g.statsFinalized) {
    g.statsFinalized = true;
    const fmScore = g.fastMoney
      ? g.fastMoney.p1Entries.reduce((s, e) => s + e.points, 0) + g.fastMoney.p2Entries.reduce((s, e) => s + e.points, 0)
      : null;
    store.recordFeudMatchComplete(slug, {
      teams: g.teams,
      winnerId: winner ? winner.id : null,
      fastMoneyScore: fmScore,
      wonGrandPrize: Boolean(g.fastMoney?.wonGrandPrize),
      mvp: computeMatchMvp(g),
    });
  }

  setEvent(
    g,
    'victory',
    isTie
      ? `🤝 IT'S A TIE (${g.teams[0].score} — ${g.teams[1].score})! Play Sudden Death Tiebreaker or Start a New Game!`
      : `🏆 ${winner.name} wins ${brand.brandingTitle}! 🎉`,
    {
      isTie,
      teamId: winner?.id || null,
      teamName: winner?.name || null,
    }
  );
  schedulePersist(slug);
  return g;
}

// =========================================================================
// Independent Zero-AI Solo / Practice Round (For Relatives Exploring Alone!)
// Does NOT touch the shared live multiplayer game room or spend any AI budget.
// =========================================================================
function getSoloPracticeBoard({ categories = ['all'], excludeIds = [] } = {}) {
  const cats = Array.isArray(categories) && categories.length ? categories : ['all'];
  const exSet = new Set(Array.isArray(excludeIds) ? excludeIds.map(String) : []);
  const list = qBank.getQuestionsByCategories(cats, exSet, 1);
  const q = list[0] || qBank.MAIN_QUESTIONS[0];
  if (!q) return null;
  const catMeta = qBank.CATEGORIES.find((c) => c.id === q.category) || { id: q.category, name: 'Holiday Feud', emoji: '🎯' };
  return {
    id: q.id,
    category: q.category,
    categoryMeta: catMeta,
    prompt: q.prompt,
    totalAnswers: q.answers.length,
    answers: q.answers.map((_, idx) => ({ index: idx, revealed: false })),
  };
}

function evaluateSoloPracticeGuess({ questionId, text = '', revealedIndices = [], revealAll = false } = {}) {
  const q = qBank.MAIN_QUESTIONS.find((item) => item.id === questionId);
  if (!q) return { ok: false, error: 'Practice question not found.' };
  const revSet = new Set((Array.isArray(revealedIndices) ? revealedIndices : []).map(Number).filter(Number.isFinite));

  if (revealAll) {
    return {
      ok: true,
      revealedAll: true,
      answers: q.answers.map((a, idx) => ({ index: idx, revealed: true, text: a.text, points: a.points })),
    };
  }

  const clean = String(text || '').trim().slice(0, 80);
  if (!clean) return { ok: false, error: 'Type your guess first!' };

  const match = qBank.matchAnswer(clean, q, revSet);
  if (match && (match.duplicate || match.alreadyRevealed)) {
    return { ok: true, duplicate: true, message: 'Already on the board — try another answer!' };
  }
  if (match && match.matched && match.index >= 0) {
    const ans = q.answers[match.index];
    return {
      ok: true,
      matched: true,
      index: match.index,
      text: ans.text,
      points: ans.points,
      message: `🎉 Survey says #${match.index + 1}: ${ans.text} (+${ans.points} pts)!`,
    };
  }
  return {
    ok: true,
    matched: false,
    message: `✕ Not on the board — keep guessing!`,
  };
}

module.exports = {
  DEFAULT_MAX_TEAM_SIZE,
  setOnAutoUpdate,
  setOnlineCharIdsProvider,
  setHostOnlineProvider,
  touchHostActivity,
  getHostDisconnectState,
  isHostDisconnected,
  getBrandingForSlug,
  getGame,
  getPublicState,
  getHostSheet,
  takeHostMic,
  setHostMode,
  releaseHostMic,
  undoLastAction,
  dismissPendingGuess,
  openGame,
  closeGame,
  resetToLobby,
  updateConfig,
  setHostVoice,
  setLastAudioEvent,
  buildAudioCueForLastEvent,
  renameTeam,
  suggestTeamNames,
  getSuggestedTeamNamesForSlug,
  applyTeamNamePreset,
  joinTeam,
  leaveTeam,
  clearTeams,
  autoDraftCharacters,
  quickStartGame,
  startGame,
  startNextRound,
  skipQuestion,
  injectCustomQuestion,
  buzzIn,
  resetBuzzer,
  choosePlayOrPass,
  revealAnswer,
  recordStrike,
  revealAllRemaining,
  awardRoundToTeam,
  adjustScore,
  submitGuess,
  startFastMoney,
  selectFastMoneyPlayers,
  beginFastMoneyTurn,
  submitFastMoneyAnswer,
  finishFastMoneyTurn,
  revealFastMoneyNext,
  finishGameToVictory,
  checkFastMoneyExpiry,
  getCustomBoards,
  importCustomBoards,
  saveAiCustomBoard,
  deleteCustomBoard,
  getPublicTopicRequests,
  submitTopicRequest,
  voteTopicRequest,
  dismissTopicRequest,
  queueBoardForNextRound,
  flushPersist,
  clearMemoryCacheForTesting,
  getSoloPracticeBoard,
  evaluateSoloPracticeGuess,
};
