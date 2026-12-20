const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const VILLAGES_DIR = path.join(DATA_DIR, 'villages');
const DEFAULT_SLUG = 'holiday-world';

fs.mkdirSync(VILLAGES_DIR, { recursive: true });

const cache = new Map();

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

const giftPass = require('./gift-pass');

function defaultStateFor(slug, customTitle, customSubtitle, giftMeta = null) {
  const isFlagship = slug === DEFAULT_SLUG;
  return {
    slug,
    partyTitle: customTitle || (isFlagship ? 'Holiday World' : formatSlugTitle(slug)),
    partySubtitle: customSubtitle || (isFlagship ? 'Interactive Christmas Village • 2026' : 'Interactive Family Holiday World • 2026'),
    activeScene: 'panorama',
    focusDistrict: 0,
    autoDirector: false,
    snowLevel: 'cozy',
    vintageGrain: true,
    createdAt: Date.now(),
    giftMeta: giftMeta || {
      tier: isFlagship ? 'vip' : 'deluxe',
      giftedBy: 'Holiday World',
      recipientEmail: '',
      giftCodeUsed: '',
      createdAt: Date.now(),
    },
    giftUsage: giftPass.normalizeGiftUsage(null),
    customDistricts: [], // Dynamically forged Nano Banana 3 panoramic districts!
    posters: [], // AI-generated Group Christmas Movie Posters & 1080p Family Movies!
    memories: [], // Real party photos & uploaded videos for the Shareable Party Picture Book!
    snowballStats: { totalThrown: 0, hitsByChar: {}, thrownByChar: {} },
    feudWinners: [], // Hall of Fame champions from North Pole Holiday Feud!
    feudStats: defaultFeudStats(), // Career player & team stats for Holiday Feud!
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
      state = {
        ...defaultStateFor(slug),
        ...parsed,
        slug,
        giftMeta: {
          tier: isFlagship ? 'vip' : parsed.giftMeta?.tier || 'deluxe',
          giftedBy: parsed.giftMeta?.giftedBy || 'Holiday World',
          recipientEmail: parsed.giftMeta?.recipientEmail || '',
          giftCodeUsed: parsed.giftMeta?.giftCodeUsed || '',
          createdAt: parsed.giftMeta?.createdAt || parsed.createdAt || Date.now(),
        },
        giftUsage: giftPass.normalizeGiftUsage(parsed.giftUsage),
        customDistricts: Array.isArray(parsed.customDistricts) ? parsed.customDistricts : [],
        posters: Array.isArray(parsed.posters) ? parsed.posters : [],
        memories: Array.isArray(parsed.memories) ? parsed.memories : [],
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
  const stateFile = path.join(VILLAGES_DIR, slug, 'state.json');
  return fs.existsSync(stateFile);
}

function deleteVillage(rawSlug) {
  const slug = sanitizeSlug(rawSlug);
  if (!slug || slug === DEFAULT_SLUG) return { deleted: false, reason: 'Cannot delete flagship village' };
  cache.delete(slug);
  const dir = path.join(VILLAGES_DIR, slug);
  if (!fs.existsSync(dir)) return { deleted: false, reason: 'Village not found' };
  fs.rmSync(dir, { recursive: true, force: true });
  return { deleted: true, slug };
}

function createVillage({
  name,
  subtitle,
  slug: requestedSlug,
  email = '',
  giftCode = '',
  tier = 'deluxe',
  ensureUnique = true,
  addRandomSuffix = false,
}) {
  let baseSlug = sanitizeSlug(requestedSlug || name);
  if (baseSlug === DEFAULT_SLUG && ensureUnique) {
    baseSlug = `${baseSlug}-family`;
  }
  let slug = baseSlug;
  if (addRandomSuffix && !requestedSlug) {
    const token = crypto.randomBytes(2).toString('hex');
    slug = `${baseSlug.slice(0, 34)}-${token}`;
  }
  if (ensureUnique && villageExists(slug)) {
    let suffix = 2;
    while (villageExists(`${slug}-${suffix}`) && suffix < 999) suffix++;
    slug = `${slug}-${suffix}`;
  } else if (!ensureUnique && villageExists(slug)) {
    return getVillage(slug);
  }

  getVillageDir(slug);
  const giftMeta = {
    tier: slug === DEFAULT_SLUG ? 'vip' : tier || 'deluxe',
    giftedBy: 'Holiday World',
    recipientEmail: String(email || '').trim().slice(0, 120),
    giftCodeUsed: String(giftCode || '').trim().toUpperCase().slice(0, 32),
    createdAt: Date.now(),
  };
  const state = defaultStateFor(
    slug,
    String(name || '').trim().slice(0, 48),
    String(subtitle || '').trim().slice(0, 60),
    giftMeta
  );
  cache.set(slug, state);
  saveVillageState(slug, state);
  if (slug !== DEFAULT_SLUG && giftMeta.tier !== 'vip') {
    giftPass.recordVillageCreation(giftMeta.giftCodeUsed);
  }
  return state;
}

function recordGiftUsage(slug, action, count = 1) {
  const state = getVillage(slug);
  if (giftPass.isVipVillage(state)) return state.giftUsage;
  state.giftUsage = giftPass.normalizeGiftUsage(state.giftUsage);
  const inc = Math.max(1, Number(count) || 1);
  if (state.giftUsage[action] !== undefined) {
    state.giftUsage[action] += inc;
  }
  const unitCost = giftPass.ACTION_COST_USD[action] || 0;
  const deltaUsd = Math.round(unitCost * inc * 100) / 100;
  state.giftUsage.estimatedSpendUsd = Math.round((state.giftUsage.estimatedSpendUsd + deltaUsd) * 100) / 100;
  saveVillageState(state.slug, state);
  giftPass.recordDailySpend(deltaUsd, state.giftMeta?.giftCodeUsed || '');
  return state.giftUsage;
}

function listVillages() {
  const slugs = fs
    .readdirSync(VILLAGES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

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
      recipientEmail: v.giftMeta?.recipientEmail || '',
      giftCodeUsed: v.giftMeta?.giftCodeUsed || '',
      guestCount: v.characters.length,
      posterCount: (v.posters || []).length,
      memoryCount: (v.memories || []).length,
      districtCount: 3 + (v.customDistricts?.length || 0),
      giftUsage: giftPass.normalizeGiftUsage(v.giftUsage),
      createdAt: v.createdAt || null,
    };
  });
}

function saveVillageState(slug, state) {
  const { stateFile } = getVillageDir(slug);
  try {
    const tmp = `${stateFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, stateFile);
  } catch (err) {
    console.error(`Failed saving village ${slug}:`, err.message);
  }
}

function updateStageSettings(slug, patch) {
  const state = getVillage(slug);
  const allowed = ['partyTitle', 'partySubtitle', 'activeScene', 'focusDistrict', 'autoDirector', 'snowLevel', 'vintageGrain'];
  for (const key of allowed) {
    if (patch[key] !== undefined) state[key] = patch[key];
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

function addMemory(slug, memory) {
  const state = getVillage(slug);
  if (!Array.isArray(state.memories)) state.memories = [];
  state.memories.unshift(memory);
  if (state.memories.length > 120) state.memories.length = 120;
  saveVillageState(state.slug, state);
  return memory;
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

function recordSnowball(slug, fromId, targetId) {
  const state = getVillage(slug);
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
  return getVillage(slug).characters.find((c) => c.id === id) || null;
}

function updateCharacter(slug, id, patch) {
  const state = getVillage(slug);
  const char = state.characters.find((c) => c.id === id);
  if (!char) return null;
  Object.assign(char, patch, { updatedAt: Date.now() });
  saveVillageState(state.slug, state);
  return char;
}

function removeCharacter(slug, id) {
  const state = getVillage(slug);
  const idx = state.characters.findIndex((c) => c.id === id);
  if (idx === -1) return null;
  const [removed] = state.characters.splice(idx, 1);
  saveVillageState(state.slug, state);
  return removed;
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

getVillage(DEFAULT_SLUG);

module.exports = {
  DATA_DIR,
  VILLAGES_DIR,
  DEFAULT_SLUG,
  sanitizeSlug,
  getVillageDir,
  getVillage,
  villageExists,
  deleteVillage,
  createVillage,
  recordGiftUsage,
  listVillages,
  updateStageSettings,
  addCustomDistrict,
  addPoster,
  updatePoster,
  addMemory,
  removeMemory,
  recordSnowball,
  addCharacter,
  getCharacter,
  updateCharacter,
  removeCharacter,
  recordFeudWinner,
  recordFeudPlayerStat,
  recordFeudMatchComplete,
  getFeudLeaderboard,
};
