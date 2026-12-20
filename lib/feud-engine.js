// North Pole Nashville Holiday Feud — Authoritative Multiplayer Game Engine
// Supports Hybrid (Auto-Judge + Host Override) and Pure Live Host MC modes,
// real-time millisecond phone Face-Off Buzzers, Steals, Fast Money 200-pt Finale,
// Crowd Cheer Speech Bubbles, and Live AI Custom Survey Boards!

const { v4: uuidv4 } = require('uuid');
const qBank = require('./feud-questions');
const store = require('./store');

const DEFAULT_MAX_TEAM_SIZE = 5;
const gamesByVillage = new Map();

function createInitialGame(slug) {
  return {
    slug,
    active: false, // true when Feud stage is live on TV
    phase: 'lobby', // lobby | faceoff | play-or-pass | playing | steal | round-end | fast-money | victory
    judgeMode: 'hybrid', // 'hybrid' (smart auto-judge + host controls) | 'host' (manual MC)
    categories: ['all'],
    totalRounds: 4,
    maxTeamSize: DEFAULT_MAX_TEAM_SIZE,
    fastMoneyEnabled: true,
    hostPlayerName: null,
    teams: [
      { id: 'team-1', name: 'Team Holly', emoji: '🎄', color: '#c4322d', score: 0, members: [] },
      { id: 'team-2', name: 'Team Nashville', emoji: '🎸', color: '#1d5938', score: 0, members: [] },
    ],
    roundNumber: 0,
    multiplier: 1,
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
    pendingGuess: null, // { id, teamId, playerName, charId, text, suggestedIndex, suggestedText, confidence, at }
    lastEvent: null, // { id, kind, message, teamId, playerName, answerIndex, points, strikeCount, at }
    fastMoney: null,
    matchStats: {}, // keyed by charId -> per-match stats for Game MVP spotlight!
    statsFinalized: false,
    updatedAt: Date.now(),
  };
}

function getGame(slug) {
  if (!gamesByVillage.has(slug)) {
    gamesByVillage.set(slug, createInitialGame(slug));
  }
  return gamesByVillage.get(slug);
}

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

function setEvent(game, kind, message, extra = {}) {
  game.lastEvent = {
    id: uuidv4().slice(0, 8),
    kind,
    message,
    at: Date.now(),
    ...extra,
  };
  game.updatedAt = Date.now();
}

/**
 * Sanitized PUBLIC game state safe to broadcast to TV & all player phones.
 * Unrevealed survey answers NEVER include answer text or points!
 */
function getPublicState(slug) {
  const g = getGame(slug);
  const revealedSet = new Set(g.revealedIndices);

  let publicQuestion = null;
  if (g.currentQuestion) {
    publicQuestion = {
      id: g.currentQuestion.id,
      category: g.currentQuestion.category,
      categoryMeta: qBank.CATEGORIES.find((c) => c.id === g.currentQuestion.category) || {
        id: 'custom',
        name: 'AI Custom',
        emoji: '✨',
      },
      prompt: g.currentQuestion.prompt,
      hostQuip: g.currentQuestion.hostQuip || '',
      aiGenerated: Boolean(g.currentQuestion.aiGenerated),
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
    publicFastMoney = {
      teamId: fm.teamId,
      teamName: fm.teamName,
      stage: fm.stage, // intro | p1-running | p1-reveal | p2-ready | p2-running | p2-reveal | complete
      player1Name: fm.player1Name,
      player2Name: fm.player2Name,
      p1Seconds: fm.p1Seconds,
      p2Seconds: fm.p2Seconds,
      timerStartedAt: fm.timerStartedAt,
      timerDuration: fm.timerDuration,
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

  return {
    slug: g.slug,
    active: g.active,
    phase: g.phase,
    judgeMode: g.judgeMode,
    categories: g.categories,
    totalRounds: g.totalRounds,
    maxTeamSize: g.maxTeamSize || DEFAULT_MAX_TEAM_SIZE,
    requireCharacter: true,
    fastMoneyEnabled: g.fastMoneyEnabled,
    hostPlayerName: g.hostPlayerName,
    teams: g.teams,
    roundNumber: g.roundNumber,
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
    faceoff: { ...g.faceoff },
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
    fastMoney: publicFastMoney,
    matchMvp: computeMatchMvp(g),
    leaderboard: store.getFeudLeaderboard(slug),
    allRevealed: Boolean(g.currentQuestion && g.revealedIndices.length >= g.currentQuestion.answers.length),
    availableCategories: qBank.CATEGORIES,
    aiQuestionEnabled: Boolean(process.env.GEMINI_API_KEY),
    updatedAt: g.updatedAt,
  };
}

/**
 * Host Cue-Card Sheet — includes ALL hidden answers & point values + pending guess match suggestions!
 */
function getHostSheet(slug) {
  const g = getGame(slug);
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
  g.active = true;
  setEvent(g, 'stage-open', '🎬 Welcome to North Pole Nashville Holiday Feud! Scan the QR code & pick your teams!');
  return g;
}

function closeGame(slug) {
  const g = getGame(slug);
  g.active = false;
  g.updatedAt = Date.now();
  return g;
}

function resetToLobby(slug, villageCharacters = []) {
  const prev = getGame(slug);
  const next = createInitialGame(slug);
  next.active = true;
  next.categories = prev.categories;
  next.totalRounds = prev.totalRounds;
  next.maxTeamSize = prev.maxTeamSize || DEFAULT_MAX_TEAM_SIZE;
  next.judgeMode = prev.judgeMode;
  next.fastMoneyEnabled = prev.fastMoneyEnabled;
  next.teams[0].name = prev.teams[0].name;
  next.teams[1].name = prev.teams[1].name;
  // Keep only real sculpted characters still present in the village (up to maxTeamSize per team)
  const validIds = new Set((villageCharacters || []).map((c) => c.id));
  next.teams[0].members = prev.teams[0].members
    .filter((m) => m.charId && (!validIds.size || validIds.has(m.charId)))
    .slice(0, next.maxTeamSize);
  next.teams[1].members = prev.teams[1].members
    .filter((m) => m.charId && (!validIds.size || validIds.has(m.charId)))
    .slice(0, next.maxTeamSize);
  gamesByVillage.set(slug, next);
  setEvent(next, 'lobby-reset', '🎄 Fresh game ready in the North Pole Feud Studio!');
  return next;
}

function updateConfig(slug, patch = {}) {
  const g = getGame(slug);
  if (Array.isArray(patch.categories) && patch.categories.length) {
    const validIds = new Set(qBank.CATEGORIES.map((c) => c.id));
    const filtered = patch.categories.filter((c) => validIds.has(c));
    if (filtered.length) g.categories = filtered;
  }
  if (patch.totalRounds !== undefined) {
    g.totalRounds = Math.max(2, Math.min(6, Number(patch.totalRounds) || 4));
  }
  if (patch.maxTeamSize !== undefined) {
    g.maxTeamSize = Math.max(1, Math.min(5, Number(patch.maxTeamSize) || DEFAULT_MAX_TEAM_SIZE));
  }
  if (patch.judgeMode === 'hybrid' || patch.judgeMode === 'host') {
    g.judgeMode = patch.judgeMode;
  }
  if (patch.fastMoneyEnabled !== undefined) {
    g.fastMoneyEnabled = Boolean(patch.fastMoneyEnabled);
  }
  if (patch.team1Name !== undefined) {
    const t1 = String(patch.team1Name).trim().slice(0, 22);
    if (t1) g.teams[0].name = t1;
  }
  if (patch.team2Name !== undefined) {
    const t2 = String(patch.team2Name).trim().slice(0, 22);
    if (t2) g.teams[1].name = t2;
  }
  if (patch.hostPlayerName !== undefined) {
    g.hostPlayerName = patch.hostPlayerName ? String(patch.hostPlayerName).trim().slice(0, 28) : null;
  }
  g.updatedAt = Date.now();
  return g;
}

function renameTeam(slug, { teamId, name, byPlayerName = null }) {
  const g = getGame(slug);
  const team = getTeam(g, teamId);
  if (!team) throw new Error('Pick Team 1 or Team 2!');
  const cleanName = String(name || '').trim().slice(0, 22);
  if (!cleanName) throw new Error('Type a team name first!');
  team.name = cleanName;
  setEvent(
    g,
    'team-renamed',
    `${team.emoji} ${byPlayerName ? `${byPlayerName} named their team` : 'Team renamed to'} “${cleanName}”!`,
    { teamId: team.id, teamName: cleanName }
  );
  return g;
}

function joinTeam(slug, { teamId, playerId, name, charId = null, heroUrl = null, subjectType = 'person' }) {
  const g = getGame(slug);
  const target = getTeam(g, teamId);
  if (!target) throw new Error('Pick Team 1 or Team 2!');
  if (!charId) {
    throw new Error('Sculpt your holiday character in the Studio first to join a team & play!');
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
  return g;
}

function leaveTeam(slug, playerId) {
  const g = getGame(slug);
  for (const t of g.teams) {
    t.members = t.members.filter((m) => m.id !== playerId && m.charId !== playerId);
  }
  g.updatedAt = Date.now();
  return g;
}

function clearTeams(slug) {
  const g = getGame(slug);
  g.teams[0].members = [];
  g.teams[1].members = [];
  setEvent(g, 'teams-cleared', '🧹 Teams cleared — pick your own squads on the TV or phones!');
  return g;
}

function autoDraftCharacters(slug, villageCharacters = []) {
  const g = getGame(slug);
  if (!villageCharacters.length) return g;
  const maxSize = g.maxTeamSize || DEFAULT_MAX_TEAM_SIZE;
  const shuffled = [...villageCharacters].sort(() => Math.random() - 0.5).slice(0, maxSize * 2);
  g.teams[0].members = [];
  g.teams[1].members = [];
  shuffled.forEach((ch, idx) => {
    const team = g.teams[idx % 2];
    if (team.members.length < maxSize) {
      team.members.push({
        id: ch.id,
        name: ch.name,
        charId: ch.id,
        heroUrl: (ch.frames && ch.frames.idle) || ch.heroUrl || null,
        subjectType: ch.subjectType || 'person',
      });
    }
  });
  const benched = Math.max(0, villageCharacters.length - maxSize * 2);
  setEvent(
    g,
    'teams-drafted',
    benched > 0
      ? `🎲 Drafted ${maxSize} vs ${maxSize} onto the podiums! (${benched} cheering in the studio audience!)`
      : '🎲 Village cast drafted onto both Holiday Feud teams!'
  );
  return g;
}

// =========================================================================
// STARTING GAME & ROUND LIFECYCLE
// =========================================================================
function startGame(slug, options = {}) {
  const g = getGame(slug);
  updateConfig(slug, options);
  if (!g.teams[0].members.length || !g.teams[1].members.length) {
    throw new Error(
      `Add at least 1 character to BOTH ${g.teams[0].name} and ${g.teams[1].name} before starting!`
    );
  }
  g.active = true;
  g.teams[0].score = 0;
  g.teams[1].score = 0;
  g.roundNumber = 0;
  g.fastMoney = null;
  g.roundWinnerTeamId = null;
  g.matchStats = {};
  g.statsFinalized = false;

  const excludeSet = new Set(g.usedQuestionIds);
  g.questionQueue = qBank.getQuestionsByCategories(g.categories, excludeSet, g.totalRounds + 3);
  return startNextRound(slug);
}

function startNextRound(slug, customQuestion = null, { suddenDeath = false } = {}) {
  const g = getGame(slug);

  let q = customQuestion;
  if (!q) {
    if (!g.questionQueue.length) {
      g.questionQueue = qBank.getQuestionsByCategories(g.categories, new Set(g.usedQuestionIds), 5);
    }
    q = g.questionQueue.shift();
  }
  if (!q) throw new Error('No survey questions left!');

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
  return g;
}

function skipQuestion(slug) {
  const g = getGame(slug);
  if (!g.questionQueue.length) {
    g.questionQueue = qBank.getQuestionsByCategories(g.categories, new Set(g.usedQuestionIds), 5);
  }
  const q = g.questionQueue.shift();
  if (!q) return g;
  g.currentQuestion = q;
  if (!g.usedQuestionIds.includes(q.id)) g.usedQuestionIds.push(q.id);
  g.revealedIndices = [];
  g.roundPot = 0;
  g.strikes = 0;
  g.controllingTeamId = null;
  g.stealingTeamId = null;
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
  return g;
}

function injectCustomQuestion(slug, questionObj) {
  const g = getGame(slug);
  if (g.phase === 'lobby' || g.phase === 'victory') {
    g.active = true;
    g.teams[0].score = g.phase === 'lobby' ? 0 : g.teams[0].score;
    g.teams[1].score = g.phase === 'lobby' ? 0 : g.teams[1].score;
  }
  // If we're mid-faceoff with nothing revealed yet, replace current question cleanly; otherwise start a bonus round!
  if (g.phase === 'faceoff' && g.revealedIndices.length === 0) {
    g.currentQuestion = questionObj;
    g.pendingGuess = null;
    g.faceoff.buzzerOpen = true;
    g.faceoff.buzzedTeamId = null;
    g.faceoff.buzzedPlayer = null;
    setEvent(g, 'custom-question', `✨ AI Custom Survey Board loaded: "${questionObj.prompt}"`, {
      prompt: questionObj.prompt,
    });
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

  // If waiting on a specific rebuttal team, enforce that team only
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
  return g;
}

function choosePlayOrPass(slug, decision, overrideTeamId = null) {
  const g = getGame(slug);
  const winnerId = overrideTeamId || g.faceoff.winnerTeamId || g.faceoff.buzzedTeamId || g.teams[0].id;
  const winner = getTeam(g, winnerId);
  const other = getOtherTeam(g, winnerId);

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
  return g;
}

// =========================================================================
// REVEALING ANSWERS, STRIKES, STEALS & SMART AUTO-JUDGE
// =========================================================================
function revealAnswer(slug, answerIndex, { actorName = null, actorCharId = null, teamId = null, force = false } = {}) {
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
      });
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
        }
      );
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
      });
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
      }
    );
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
    });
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
    });
  } else {
    setEvent(g, 'answer-hit', `✨ SURVEY SAYS: "${ans.text}" — +${earned} pts!`, {
      teamId: controller.id,
      teamName: controller.name,
      answerIndex: idx,
      answerText: ans.text,
      points: earned,
      playerName: creditName,
    });
  }
  return { revealed: true, answer: ans, game: g };
}

function recordStrike(slug, { actorName = null, actorCharId = null, guessText = null } = {}) {
  const g = getGame(slug);
  const creditCharId = actorCharId || g.pendingGuess?.charId || null;
  const creditName = actorName || g.pendingGuess?.playerName || null;
  g.pendingGuess = null;

  if (creditCharId) {
    recordPlayerActionStat(g, creditCharId, creditName, { strikes: 1 });
  }

  // FACE-OFF STRIKE
  if (g.phase === 'faceoff') {
    const activeTeamId = g.faceoff.buzzedTeamId || g.faceoff.rebuttalTeamId;
    const activeTeam = getTeam(g, activeTeamId);
    const otherTeam = activeTeam ? getOtherTeam(g, activeTeam.id) : null;

    // Rebuttal team missed -> first team wins Face-Off!
    if (g.faceoff.awaitingRebuttal && g.faceoff.firstTeamId) {
      const winner = getTeam(g, g.faceoff.firstTeamId);
      g.faceoff.winnerTeamId = winner.id;
      g.phase = 'play-or-pass';
      setEvent(g, 'strike', `❌ Not on the board! ${winner.name} wins the Face-Off — PLAY or PASS?`, {
        teamId: activeTeam?.id,
        winnerTeamName: winner.name,
        faceoffDecided: true,
        strikeCount: 1,
        guessText,
      });
      return g;
    }

    // First team missed -> give other team their shot!
    if (!g.faceoff.firstTeamMissed && activeTeam && otherTeam) {
      g.faceoff.firstTeamMissed = true;
      g.faceoff.firstTeamId = activeTeam.id;
      g.faceoff.buzzedTeamId = otherTeam.id;
      g.faceoff.buzzedPlayer = { name: otherTeam.name, charId: null };
      g.faceoff.buzzerOpen = false;
      setEvent(g, 'strike', `❌ Not up there! Over to ${otherTeam.name} — ANY answer on the board wins!`, {
        teamId: activeTeam.id,
        nextTeamName: otherTeam.name,
        strikeCount: 1,
        guessText,
      });
      return g;
    }

    // Both missed -> re-open buzzers for a fresh Face-Off!
    g.faceoff.firstTeamMissed = false;
    g.faceoff.firstTeamId = null;
    g.faceoff.buzzedTeamId = null;
    g.faceoff.buzzedPlayer = null;
    g.faceoff.buzzerOpen = true;
    setEvent(g, 'strike', `❌ Still nada! Buzzers are BACK OPEN — let's try again!`, {
      teamId: activeTeam?.id,
      reopenedBuzzers: true,
      strikeCount: 1,
      guessText,
    });
    return g;
  }

  // STEAL FAILED!
  if (g.phase === 'steal') {
    const controller = getTeam(g, g.controllingTeamId) || g.teams[0];
    const stealer = getTeam(g, g.stealingTeamId);
    controller.score += g.roundPot;
    g.roundWinnerTeamId = controller.id;
    g.phase = 'round-end';
    g.roundSummaryText = `❌ STEAL FAILED! ${controller.name} keeps the bank of ${g.roundPot} points!`;
    setEvent(g, 'steal-failed', g.roundSummaryText, {
      teamId: stealer?.id,
      winnerTeamId: controller.id,
      winnerTeamName: controller.name,
      strikeCount: 1,
      points: g.roundPot,
      guessText,
    });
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
        `❌❌❌ THREE STRIKES! ${stealer.name} — HUDDLE UP FOR THE ${g.roundPot}-POINT STEAL! 🔥`,
        {
          teamId: controller?.id,
          stealingTeamId: stealer.id,
          stealingTeamName: stealer.name,
          roundPot: g.roundPot,
          strikeCount: 3,
          guessText,
        }
      );
    } else {
      setEvent(g, 'strike', `❌ STRIKE ${g.strikes}!${guessText ? ` ("${guessText}" wasn't up there!)` : ''}`, {
        teamId: controller?.id,
        teamName: controller?.name,
        strikeCount: g.strikes,
        guessText,
        playerName: actorName,
      });
    }
  }
  return g;
}

function revealAllRemaining(slug) {
  const g = getGame(slug);
  if (!g.currentQuestion) return g;
  const newlyRevealed = [];
  g.currentQuestion.answers.forEach((_, idx) => {
    if (!g.revealedIndices.includes(idx)) {
      g.revealedIndices.push(idx);
      newlyRevealed.push(idx);
    }
  });
  g.pendingGuess = null;

  // If called mid-round (faceoff/play-or-pass/playing/steal), cleanly close out the round so Next Round appears!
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
    return g;
  }

  setEvent(g, 'reveal-all', '👀 Here’s everything left on the survey board!', { newlyRevealed });
  return g;
}

function awardRoundToTeam(slug, teamId) {
  const g = getGame(slug);
  const team = getTeam(g, teamId);
  if (!team) throw new Error('Team not found');
  if (g.phase !== 'round-end') {
    team.score += g.roundPot;
    g.roundWinnerTeamId = team.id;
    g.phase = 'round-end';
    g.roundSummaryText = `🏆 ${team.name} takes the round for ${g.roundPot} points!`;
    setEvent(g, 'round-awarded', g.roundSummaryText, { teamId: team.id, points: g.roundPot });
  }
  return g;
}

function adjustScore(slug, teamId, delta) {
  const g = getGame(slug);
  const team = getTeam(g, teamId);
  if (!team) throw new Error('Team not found');
  team.score = Math.max(0, team.score + Math.round(Number(delta) || 0));
  g.updatedAt = Date.now();
  return g;
}

/**
 * Submit a typed guess from a phone (or TV input):
 * - In 'hybrid' mode: runs fast deterministic fuzzy/synonym matcher first,
 *   then optional Gemini Flash AI judge if needed, and AUTOMATICALLY flips or strikes!
 * - In 'host' mode: computes a suggested match and sends it to the Host Cue-Card Console
 *   so the live MC decides with 1 tap!
 */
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
    throw new Error(`Hold on! It's ${getTeam(g, allowedTeam)?.name || 'the other team'}'s turn to answer!`);
  }

  const revealedSet = new Set(g.revealedIndices);
  let match = qBank.matchAnswer(cleanText, g.currentQuestion, revealedSet);

  // If pure Host mode, queue for MC confirmation with our smart suggestion!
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
    return { mode: 'host-review', pendingGuess: g.pendingGuess, game: g };
  }

  // Hybrid Auto-Judge Mode: if deterministic matcher missed, ask Gemini Flash (if key set)!
  if (!match.matched && !match.alreadyRevealed && process.env.GEMINI_API_KEY) {
    const aiMatch = await qBank.judgeGuessWithAI(cleanText, g.currentQuestion, g.revealedIndices);
    if (aiMatch && (aiMatch.matched || aiMatch.alreadyRevealed)) {
      match = aiMatch;
    }
  }

  if (match.alreadyRevealed) {
    setEvent(g, 'duplicate-guess', `🔁 "${cleanText}" is already up on the board! Try another!`, {
      teamId: teamId || allowedTeam,
      playerName,
    });
    return { mode: 'auto', outcome: 'duplicate', game: g };
  }

  if (match.matched && match.index >= 0) {
    revealAnswer(slug, match.index, { actorName: playerName, actorCharId: charId, teamId: teamId || allowedTeam });
    return { mode: 'auto', outcome: 'hit', answerIndex: match.index, game: g };
  }

  recordStrike(slug, { actorName: playerName, actorCharId: charId, guessText: cleanText });
  return { mode: 'auto', outcome: 'strike', game: g };
}

// =========================================================================
// FAST MONEY 200-POINT CHAMPIONSHIP FINALE!
// =========================================================================
function startFastMoney(slug, { teamId = null, player1Name = null, player2Name = null } = {}) {
  const g = getGame(slug);
  const winningTeam =
    (teamId && getTeam(g, teamId)) ||
    (g.teams[0].score >= g.teams[1].score ? g.teams[0] : g.teams[1]);

  const p1Member = winningTeam.members[0] || null;
  const p2Member = winningTeam.members[1] || winningTeam.members[0] || null;
  const p1 = player1Name || p1Member?.name || `${winningTeam.name} Player 1`;
  const p2 = player2Name || p2Member?.name || `${winningTeam.name} Player 2`;
  const questions = qBank.getFastMoneyQuestions(new Set(), 5);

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
    player2CharId: winningTeam.members[1]?.charId || null,
    p1Seconds: 20,
    p2Seconds: 25,
    timerStartedAt: null,
    timerDuration: 20,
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
  return g;
}

function beginFastMoneyTurn(slug, playerNum, { playerName = null } = {}) {
  const g = getGame(slug);
  if (g.phase !== 'fast-money' || !g.fastMoney) throw new Error('Fast Money is not active!');
  const fm = g.fastMoney;

  if (playerNum === 1) {
    if (playerName) fm.player1Name = String(playerName).trim().slice(0, 24);
    fm.stage = 'p1-running';
    fm.activeIndex = 0;
    fm.timerDuration = fm.p1Seconds;
    fm.timerStartedAt = Date.now();
    setEvent(g, 'fm-start-p1', `⏱️ GO ${fm.player1Name}! 20 seconds on the clock — 5 rapid-fire questions!`);
  } else {
    if (playerName) fm.player2Name = String(playerName).trim().slice(0, 24);
    fm.stage = 'p2-running';
    fm.activeIndex = 0;
    fm.timerDuration = fm.p2Seconds;
    fm.timerStartedAt = Date.now();
    setEvent(g, 'fm-start-p2', `⏱️ GO ${fm.player2Name}! 25 seconds — DON'T repeat ${fm.player1Name}'s answers!`);
  }
  return g;
}

async function submitFastMoneyAnswer(slug, { questionIndex = null, text }) {
  const g = getGame(slug);
  if (g.phase !== 'fast-money' || !g.fastMoney) throw new Error('Fast Money is not active!');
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
  if (!isPass && !match.matched && process.env.GEMINI_API_KEY) {
    const aiMatch = await qBank.judgeGuessWithAI(cleanText, q, []);
    if (aiMatch && aiMatch.matched) match = aiMatch;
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
      return { duplicate: true, game: g };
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
      fm.stage = 'p2-reveal';
      fm.timerStartedAt = null;
      setEvent(g, 'fm-p2-done', `🔥 ${fm.player2Name} is locked in! Time to reveal if they hit 200 POINTS!`);
    }
  }
  g.updatedAt = Date.now();
  return { duplicate: false, entry, game: g };
}

function finishFastMoneyTurn(slug) {
  const g = getGame(slug);
  if (g.phase !== 'fast-money' || !g.fastMoney) return g;
  const fm = g.fastMoney;
  if (fm.stage === 'p1-running') {
    fm.p1Entries.forEach((e) => {
      if (!e.text) e.text = '—';
    });
    fm.stage = 'p1-reveal';
    fm.timerStartedAt = null;
    setEvent(g, 'fm-p1-done', `⏱️ Buzzer! Let's see how ${fm.player1Name} scored!`);
  } else if (fm.stage === 'p2-running') {
    fm.p2Entries.forEach((e) => {
      if (!e.text) e.text = '—';
    });
    fm.stage = 'p2-reveal';
    fm.timerStartedAt = null;
    setEvent(g, 'fm-p2-done', `⏱️ Buzzer! Time to reveal ${fm.player2Name}'s points!`);
  }
  return g;
}

function revealFastMoneyNext(slug, { revealAll = false, overridePoints = null, playerNum = null, index = null } = {}) {
  const g = getGame(slug);
  if (g.phase !== 'fast-money' || !g.fastMoney) return g;
  const fm = g.fastMoney;

  // Optional Host override of a specific Fast Money cell's points
  if (overridePoints !== null && playerNum && index !== null) {
    const arr = playerNum === 1 ? fm.p1Entries : fm.p2Entries;
    if (arr[index]) {
      arr[index].points = Math.max(0, Math.min(100, Number(overridePoints) || 0));
      arr[index].revealed = true;
    }
    g.updatedAt = Date.now();
    return g;
  }

  if (fm.stage === 'p1-reveal') {
    const targets = revealAll
      ? fm.p1Entries.map((e, i) => ({ e, i })).filter((x) => !x.e.revealed)
      : (() => {
          const nextIdx = fm.p1Entries.findIndex((e) => !e.revealed);
          return nextIdx >= 0 ? [{ e: fm.p1Entries[nextIdx], i: nextIdx }] : [];
        })();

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
    return g;
  }

  if (fm.stage === 'p2-reveal') {
    const targets = revealAll
      ? fm.p2Entries.map((e, i) => ({ e, i })).filter((x) => !x.e.revealed)
      : (() => {
          const nextIdx = fm.p2Entries.findIndex((e) => !e.revealed);
          return nextIdx >= 0 ? [{ e: fm.p2Entries[nextIdx], i: nextIdx }] : [];
        })();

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
    return g;
  }
  return g;
}

function finishGameToVictory(slug) {
  const g = getGame(slug);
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
      : `🏆 ${winner.name} wins North Pole Nashville Holiday Feud! 🎉`,
    {
      isTie,
      teamId: winner?.id || null,
      teamName: winner?.name || null,
    }
  );
  return g;
}

module.exports = {
  DEFAULT_MAX_TEAM_SIZE,
  getGame,
  getPublicState,
  getHostSheet,
  openGame,
  closeGame,
  resetToLobby,
  updateConfig,
  renameTeam,
  joinTeam,
  leaveTeam,
  clearTeams,
  autoDraftCharacters,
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
  beginFastMoneyTurn,
  submitFastMoneyAnswer,
  finishFastMoneyTurn,
  revealFastMoneyNext,
  finishGameToVictory,
};
