// Flagship Family Feud Broadcast Audio Engine (ElevenLabs v4 + Persistent /data LRU Cache)
// - Server-authoritative generation: 1 clip per game event broadcast to ALL connected TVs in sync
// - Persistent atomic disk cache at /data/feud-audio-cache/<voice>/<hash>.mp3 (250 MB LRU cap)
// - In-flight Promise deduplication prevents duplicate API calls from concurrent triggers or reconnects
// - Exact character-based ledger metering ONLY on true cache misses (cache hits = $0.00)
// - Graceful silent degradation (captions + studio SFX) if TTS flag is off or budget is exhausted

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const compliance = require('./compliance');

const MODEL_RATE_PER_1K_CHARS = {
  eleven_v4: 0.08,
  eleven_v4_turbo: 0.04,
  eleven_flash_v2_5: 0.04,
};

const DEFAULT_PRIMARY_MODEL = 'eleven_v4';
const DEFAULT_CACHE_MAX_MB = 250;

// Dedicated Feud-only feature flags so enabling Family Feud AI/Voice NEVER turns on
// unrelated paid features (Live Santa, Ask Santa AI, Santa Voice STT, Santa Camera,
// Village TV announcements, or Type-to-Talk AI voices) and NEVER bypasses Social/Gift Edition walls!
function parseOptionalEnvBool(name) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  return ['1', 'true', 'yes', 'on'].includes(String(raw).trim().toLowerCase());
}

function isFeudPaidBlockedVillage(village) {
  if (compliance.isDemoMode()) return true;
  if (!village || compliance.isVillageExpired(village)) return true;
  if (compliance.isSocialVillage(village)) return true; // Hard wall: Gift Edition / Social stays off
  if (String(village.slug || '').toLowerCase() === 'gingerbread-lane') return true;
  return false;
}

function isFeudTtsAllowedForVillage(village) {
  if (isFeudPaidBlockedVillage(village)) return false;
  if (!getApiKey()) return false;
  const explicit = parseOptionalEnvBool('ENABLE_FEUD_ELEVENLABS_TTS');
  if (explicit !== null) return explicit;
  return compliance.isElevenLabsTtsAllowedForVillage(village);
}

function isFeudGeminiJudgeAllowedForVillage(village) {
  if (isFeudPaidBlockedVillage(village)) return false;
  if (!(process.env.GEMINI_API_KEY || '').trim()) return false;
  const explicit = parseOptionalEnvBool('ENABLE_FEUD_GEMINI_JUDGE');
  if (explicit !== null) return explicit;
  return compliance.isDirectGeminiAllowedForVillage(village);
}

function isFeudGeminiBoardsAllowedForVillage(village) {
  if (isFeudPaidBlockedVillage(village)) return false;
  if (!(process.env.GEMINI_API_KEY || '').trim()) return false;
  const explicit = parseOptionalEnvBool('ENABLE_FEUD_GEMINI_BOARDS');
  if (explicit !== null) return explicit;
  return compliance.isDirectGeminiAllowedForVillage(village);
}

// Verified stock ElevenLabs voices from lib/elevenlabs.js + optional custom voice override
// (Original holiday game-show host personas — zero celebrity voice imitation or voice cloning)
const BASE_HOST_VOICES = [
  {
    id: 'star',
    voiceId: 'TX3LPaxmHKxFdv7VOQHJ', // Liam
    emoji: '🎙️',
    name: 'Studio Host',
    desc: 'Warm, lively original game-show announcer',
    settings: { stability: 0.42, similarity_boost: 0.78, style: 0.35, use_speaker_boost: true },
  },
  {
    id: 'santa',
    voiceId: 'JBFqnCBsd6RMkjVDRZzb', // George
    emoji: '🎅',
    name: 'Jolly Santa',
    desc: 'Warm, booming holiday storyteller & MC',
    settings: { stability: 0.48, similarity_boost: 0.8, style: 0.25, use_speaker_boost: true },
  },
  {
    id: 'cowboy',
    voiceId: 'CwhRBWXzGAHq8TQ4Fs17', // Roger
    emoji: '🤠',
    name: 'Nashville Opry',
    desc: 'Laid-back Southern charm & friendly wit',
    settings: { stability: 0.46, similarity_boost: 0.78, style: 0.3, use_speaker_boost: true },
  },
  {
    id: 'elf',
    voiceId: 'FGY2WhTYpPnrIDTdsKH5', // Laura
    emoji: '✨',
    name: 'Holiday Sparkle',
    desc: 'Upbeat, playful party game host',
    settings: { stability: 0.4, similarity_boost: 0.78, style: 0.38, use_speaker_boost: true },
  },
];

const inFlightClips = new Map();
const runtimeStats = {
  hits: 0,
  misses: 0,
  deduped: 0,
  fallbacks: 0,
  generatedChars: 0,
  estimatedSpendUsd: 0,
};

let fetchImplOverride = null;

function __setFetchImplForTesting(fn) {
  fetchImplOverride = typeof fn === 'function' ? fn : null;
}

function getFetch() {
  return fetchImplOverride || global.fetch;
}

function roundUsd(n) {
  return Math.round((Number(n) || 0) * 10000) / 10000;
}

function getDataDir() {
  return compliance.getDefaultDataDir();
}

function getCacheRootDir() {
  return path.join(getDataDir(), 'feud-audio-cache');
}

function getCacheMaxBytes() {
  const mb = Number(process.env.FEUD_AUDIO_CACHE_MAX_MB);
  const resolvedMb = Number.isFinite(mb) && mb >= 10 ? mb : DEFAULT_CACHE_MAX_MB;
  return Math.floor(resolvedMb * 1024 * 1024);
}

function getPrimaryModel() {
  const raw = String(process.env.FEUD_TTS_MODEL || DEFAULT_PRIMARY_MODEL).trim();
  return MODEL_RATE_PER_1K_CHARS[raw] ? raw : DEFAULT_PRIMARY_MODEL;
}

function getModelCascade(preferFast = false) {
  const primary = getPrimaryModel();
  if (preferFast && primary === 'eleven_v4') {
    return ['eleven_v4_turbo', 'eleven_v4', 'eleven_flash_v2_5'];
  }
  const rest = ['eleven_v4', 'eleven_v4_turbo', 'eleven_flash_v2_5'].filter((m) => m !== primary);
  return [primary, ...rest];
}

function getApiKey() {
  return (process.env.ELEVENLABS_API_KEY || '').trim();
}

function getHostVoices() {
  const list = BASE_HOST_VOICES.map((v) => ({ ...v }));
  const customVoiceId = String(process.env.FEUD_CUSTOM_HOST_VOICE_ID || '').trim();
  if (customVoiceId && /^[A-Za-z0-9_-]{8,64}$/.test(customVoiceId)) {
    list.push({
      id: 'custom',
      voiceId: customVoiceId,
      emoji: String(process.env.FEUD_CUSTOM_HOST_EMOJI || '☘️').trim().slice(0, 8) || '☘️',
      name: String(process.env.FEUD_CUSTOM_HOST_NAME || 'Irish Quizmaster').trim().slice(0, 32) || 'Irish Quizmaster',
      desc: 'Custom featured family broadcast host voice',
      settings: { stability: 0.44, similarity_boost: 0.8, style: 0.32, use_speaker_boost: true },
    });
  }
  return list;
}

function getPublicHostVoices() {
  return [
    ...getHostVoices().map(({ id, emoji, name, desc }) => ({ id, emoji, name, desc })),
    { id: 'off', emoji: '🔇', name: 'Voice Off', desc: 'Captions & studio SFX only' },
  ];
}

function resolveHostVoice(voiceKey) {
  const clean = String(voiceKey || 'star').trim().toLowerCase();
  if (clean === 'off' || clean === 'none' || clean === 'mute') {
    return { id: 'off', voiceId: null, emoji: '🔇', name: 'Voice Off', desc: 'Captions & studio SFX only' };
  }
  const voices = getHostVoices();
  return voices.find((v) => v.id === clean) || voices[0];
}

function normalizeScriptText(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 340);
}

// Remove ElevenLabs v4 expressive performance tags ([laughs], [excited], [gasps], etc.)
// for clean on-screen captions or fallback models that do not interpret audio tags.
function stripAudioTags(text) {
  return String(text || '')
    .replace(/\[[a-z][a-z\s_-]{0,24}\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function computeClipHash(voice, primaryModel, normalizedScript) {
  return crypto
    .createHash('sha256')
    .update(`v2|${voice.id}|${voice.voiceId}|${primaryModel}|${normalizedScript}`)
    .digest('hex')
    .slice(0, 32);
}

function isValidVoiceSegment(seg) {
  return typeof seg === 'string' && /^[a-z0-9_-]{1,24}$/.test(seg);
}

function isValidHashSegment(seg) {
  return typeof seg === 'string' && /^[a-f0-9]{16,64}$/.test(seg);
}

function getClipFilePath(voiceKey, hash) {
  if (!isValidVoiceSegment(voiceKey) || !isValidHashSegment(hash)) return null;
  const root = getCacheRootDir();
  const full = path.resolve(root, voiceKey, `${hash}.mp3`);
  if (!full.startsWith(root + path.sep)) return null;
  return full;
}

function getCachedClipPath(voiceKey, hash) {
  const full = getClipFilePath(voiceKey, hash);
  if (!full) return null;
  try {
    const st = fs.statSync(full);
    if (st.isFile() && st.size > 64) {
      try {
        const now = new Date();
        fs.utimesSync(full, now, now);
      } catch (_) {}
      return full;
    }
  } catch (_) {}
  return null;
}

function writeClipAtomic(filePath, mp3Buf) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmpPath, mp3Buf);
  fs.renameSync(tmpPath, filePath);
}

function pruneCacheLru() {
  const root = getCacheRootDir();
  const maxBytes = getCacheMaxBytes();
  try {
    if (!fs.existsSync(root)) return;
    const files = [];
    let totalBytes = 0;
    const voiceDirs = fs.readdirSync(root, { withFileTypes: true });
    for (const d of voiceDirs) {
      if (!d.isDirectory()) continue;
      const dirPath = path.join(root, d.name);
      for (const f of fs.readdirSync(dirPath, { withFileTypes: true })) {
        if (!f.isFile() || !f.name.endsWith('.mp3')) continue;
        const fp = path.join(dirPath, f.name);
        try {
          const st = fs.statSync(fp);
          totalBytes += st.size;
          files.push({ fp, size: st.size, mtimeMs: st.mtimeMs });
        } catch (_) {}
      }
    }
    if (totalBytes <= maxBytes) return;
    files.sort((a, b) => a.mtimeMs - b.mtimeMs); // oldest first
    const targetBytes = Math.floor(maxBytes * 0.85);
    for (const item of files) {
      if (totalBytes <= targetBytes) break;
      try {
        fs.unlinkSync(item.fp);
        totalBytes -= item.size;
      } catch (_) {}
    }
  } catch (_) {}
}

async function fetchElevenLabsMp3({ voice, text, preferFast = false }) {
  const key = getApiKey();
  if (!key) throw new Error('ELEVENLABS_API_KEY is not configured');

  const cascade = getModelCascade(preferFast);
  const fetchFn = getFetch();
  let lastErr = '';
  let abortedCostUsd = 0;
  let hadUncertainAttempt = false;

  for (const modelId of cascade) {
    const supportsTags = modelId === 'eleven_v4' || modelId === 'eleven_v4_turbo';
    const sendText = supportsTags ? text : stripAudioTags(text);
    if (!sendText) continue;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9500);
    try {
      const res = await fetchFn(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice.voiceId)}?output_format=mp3_44100_128`,
        {
          method: 'POST',
          headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            text: sendText,
            model_id: modelId,
            voice_settings: voice.settings || { stability: 0.45, similarity_boost: 0.78 },
          }),
        }
      );
      clearTimeout(timer);
      if (res.ok) {
        const arr = await res.arrayBuffer();
        const mp3Buf = Buffer.from(arr);
        if (mp3Buf.length > 64) {
          return { mp3Buf, modelId, charCount: sendText.length, abortedCostUsd, hadUncertainAttempt };
        }
        lastErr = `${modelId}: empty audio payload`;
        continue;
      }
      const errText = await res.text().catch(() => '');
      lastErr = `${modelId} (${res.status}): ${errText.slice(0, 140)}`;
    } catch (err) {
      clearTimeout(timer);
      // Timeout / aborted network request may still have been billed by provider — account for it conservatively!
      const isUncertain = err?.name === 'AbortError' || /abort|timeout|econnreset|socket|network/i.test(String(err?.message || ''));
      if (isUncertain) {
        hadUncertainAttempt = true;
        const rate = MODEL_RATE_PER_1K_CHARS[modelId] || 0.08;
        abortedCostUsd = roundUsd(abortedCostUsd + Math.max(0.0005, (sendText.length / 1000) * rate));
      }
      lastErr = `${modelId}: ${err.message || 'request failed'}`;
    }
  }
  const failErr = new Error(`ElevenLabs Feud TTS failed: ${lastErr || 'unknown error'}`);
  failErr.hadUncertainAttempt = hadUncertainAttempt;
  failErr.abortedCostUsd = abortedCostUsd;
  throw failErr;
}

/**
 * Generates or loads from persistent /data cache a single synchronized Feud host audio clip.
 * - Never charges the ledger on cache hits ($0.00).
 * - Deduplicates concurrent in-flight calls for the same clip.
 * - Accounts for primary cost, retries, fallbacks, and uncertain timeout attempts.
 * - Gracefully degrades to { ok: false, audioUrl: null, caption } when TTS is off or budget is reached.
 */
async function ensureHostClip({
  village,
  text,
  voiceKey = 'star',
  category = 'commentary',
  allowElevenLabsTts = false,
  preferFast = false,
  giftPass = null,
}) {
  const normalizedScript = normalizeScriptText(text);
  const caption = stripAudioTags(normalizedScript);
  const voice = resolveHostVoice(voiceKey);

  if (!normalizedScript || !caption) {
    return {
      ok: false,
      audioUrl: null,
      caption: '',
      voiceKey: voice.id,
      hostName: voice.name,
      hostEmoji: voice.emoji,
      category,
      cached: false,
      fallback: true,
      skippedReason: 'empty-text',
    };
  }

  if (voice.id === 'off' || !allowElevenLabsTts || !getApiKey()) {
    runtimeStats.fallbacks += 1;
    return {
      ok: false,
      audioUrl: null,
      caption,
      voiceKey: voice.id,
      hostName: voice.name,
      hostEmoji: voice.emoji,
      category,
      cached: false,
      fallback: true,
      skippedReason: voice.id === 'off' ? 'voice-off' : !allowElevenLabsTts ? 'tts-disabled' : 'no-api-key',
    };
  }

  const primaryModel = preferFast ? 'eleven_v4_turbo' : getPrimaryModel();
  const hash = computeClipHash(voice, primaryModel, normalizedScript);
  const clipPath = getClipFilePath(voice.id, hash);
  const audioUrl = `/api/feud/audio/${encodeURIComponent(voice.id)}/${encodeURIComponent(hash)}.mp3`;

  // 1. Check persistent disk cache FIRST — zero API call, zero ledger spend!
  if (clipPath && getCachedClipPath(voice.id, hash)) {
    runtimeStats.hits += 1;
    return {
      ok: true,
      audioUrl,
      clipId: `${voice.id}:${hash}`,
      hash,
      caption,
      voiceKey: voice.id,
      hostName: voice.name,
      hostEmoji: voice.emoji,
      category,
      modelId: primaryModel,
      cached: true,
      costUsd: 0,
    };
  }

  // 2. Single-flight deduplication across simultaneous requests / reconnects
  const flightKey = `${voice.id}:${hash}`;
  if (inFlightClips.has(flightKey)) {
    runtimeStats.deduped += 1;
    const shared = await inFlightClips.get(flightKey);
    return { ...shared, category, deduped: true };
  }

  const jobPromise = (async () => {
    let reservationId = null;
    try {
      const charCountEst = normalizedScript.length;
      const worstRatePer1K = Math.max(MODEL_RATE_PER_1K_CHARS[primaryModel] || 0.08, 0.08);
      // Conservative pre-dispatch reserve (1.25x flagship rate) protects caps during concurrent bursts & retries
      const estCostUsd = Math.max(0.0005, roundUsd((charCountEst / 1000) * worstRatePer1K * 1.25));

      if (giftPass && village && village.slug) {
        const resv = giftPass.reserveAction({
          village,
          action: 'feudTts',
          bucket: 'elevenlabs',
          estCostUsd,
          countAgainstQuota: false,
          dedupeKey: `feud-tts:${voice.id}:${hash}`,
        });
        if (!resv || !resv.allowed) {
          runtimeStats.fallbacks += 1;
          return {
            ok: false,
            audioUrl: null,
            caption,
            voiceKey: voice.id,
            hostName: voice.name,
            hostEmoji: voice.emoji,
            category,
            cached: false,
            fallback: true,
            budgetExhausted: Boolean(resv?.familyBudgetReached || resv?.campaignBudgetReached || resv?.dailyCapReached),
            skippedReason: resv?.duplicateInFlight ? 'duplicate-in-flight' : 'budget-paused',
          };
        }
        reservationId = resv.reservationId;
      }

      const { mp3Buf, modelId, charCount, abortedCostUsd } = await fetchElevenLabsMp3({
        voice,
        text: normalizedScript,
        preferFast,
      });

      if (clipPath) {
        writeClipAtomic(clipPath, mp3Buf);
        pruneCacheLru();
      }

      const actualRate = MODEL_RATE_PER_1K_CHARS[modelId] || 0.08;
      // Include any conservatively estimated aborted-attempt cost alongside the succeeded clip cost
      const actualCostUsd = Math.max(0.0001, roundUsd((charCount / 1000) * actualRate + (abortedCostUsd || 0)));

      if (giftPass && reservationId) {
        giftPass.commitReservation(reservationId, actualCostUsd, `feud-tts:${modelId}:${charCount}c`);
        reservationId = null;
      }

      runtimeStats.misses += 1;
      runtimeStats.generatedChars += charCount;
      runtimeStats.estimatedSpendUsd = roundUsd(runtimeStats.estimatedSpendUsd + actualCostUsd);

      return {
        ok: true,
        audioUrl,
        clipId: `${voice.id}:${hash}`,
        hash,
        caption,
        voiceKey: voice.id,
        hostName: voice.name,
        hostEmoji: voice.emoji,
        category,
        modelId,
        charCount,
        cached: false,
        costUsd: actualCostUsd,
      };
    } catch (err) {
      if (giftPass && reservationId) {
        try {
          if (err?.hadUncertainAttempt && typeof giftPass.markReservationUncertain === 'function') {
            giftPass.markReservationUncertain(reservationId, err.message || 'Feud TTS uncertain timeout');
          } else {
            giftPass.releaseReservation(reservationId, err.message || 'Feud TTS failed');
          }
        } catch (_) {}
      }
      runtimeStats.fallbacks += 1;
      return {
        ok: false,
        audioUrl: null,
        caption,
        voiceKey: voice.id,
        hostName: voice.name,
        hostEmoji: voice.emoji,
        category,
        cached: false,
        fallback: true,
        error: err.message || 'TTS unavailable',
      };
    } finally {
      inFlightClips.delete(flightKey);
    }
  })();

  inFlightClips.set(flightKey, jobPromise);
  return jobPromise;
}

// =========================================================================
// Broadcast Script Builder — Warm, Original Game-Show Host Lines (All Ages!)
// =========================================================================
const CLASSIC_MISS_QUIPS = [
  "[chuckles] Ooh, great holiday swing — let's see if the survey had it... not this time!",
  "[warmly] Love the creativity on that guess, but the crowd went another way!",
  "[chuckles] Good answer, good answer — the survey just had a different idea!",
  "[gasps] Bold call! That one's a wild card — not up on the board today!",
  "[warmly] Fun guess! Points for imagination, just not on the board this round!",
  "[chuckles] Ooh, so close in spirit — let's keep the rally going!",
];

function pickDeterministicQuip(seedStr, list = CLASSIC_MISS_QUIPS) {
  let h = 0;
  const s = String(seedStr || 'feud');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return list[h % list.length];
}

function cleanTeamName(name, fallback = 'the team') {
  const cleaned = String(name || fallback)
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  if (cleaned.length <= 32) return cleaned;
  const trimmed = cleaned.slice(0, 32).replace(/\s+\S*$/, '').trim();
  return trimmed || cleaned.slice(0, 32).trim();
}

function buildBroadcastScript(kind, ctx = {}) {
  const player = String(ctx.playerName || 'Player').trim().slice(0, 36);
  const team = cleanTeamName(ctx.teamName, 'Team One');
  const otherTeam = cleanTeamName(ctx.otherTeamName, 'the other team');
  const answerText = String(ctx.answerText || '').trim().slice(0, 64);
  const pts = Number(ctx.points) || 0;
  const rank = Number(ctx.rank) || 0;
  const pot = Number(ctx.pot) || 0;
  const strikes = Number(ctx.strikes) || 0;
  const roundNum = Number(ctx.roundNumber) || 1;
  const mult = Number(ctx.multiplier) || 1;
  const aiReaction = String(ctx.hostReaction || '').trim().slice(0, 150);

  switch (kind) {
    case 'round-start': {
      const multNote = mult === 3 ? 'Triple points! ' : mult === 2 ? 'Double points! ' : '';
      const count = Number(ctx.answerCount) || 6;
      const prompt = String(ctx.prompt || '').trim();
      const quip = String(ctx.hostQuip || '').trim();
      const quipBit = quip ? ` ${quip}` : '';
      return {
        text: `[excited] Round ${roundNum}! ${multNote}Top ${count} answers on the board! ${prompt}${quipBit}`,
        category: 'round-start',
        reusable: true,
      };
    }
    case 'read-question': {
      const prompt = String(ctx.prompt || '').trim();
      const quip = String(ctx.hostQuip || '').trim();
      return {
        text: quip ? `${prompt} ${quip}` : prompt,
        category: 'read-question',
        reusable: true,
      };
    }
    case 'buzz': {
      return {
        text: `[excited] ${player} buzzes in for ${team}! What do you say?`,
        category: 'buzz',
        reusable: false,
      };
    }
    case 'faceoff-hit-top': {
      const line = aiReaction
        ? `[excited] ${aiReaction} Number one answer on the board! ${answerText}! ${team}, play or pass?`
        : `[excited] Boom! Number one answer on the board! ${answerText} for ${pts} points! ${team}, play or pass?`;
      return { text: line, category: 'hit', reusable: false };
    }
    case 'faceoff-rebuttal': {
      const line = aiReaction
        ? `[excited] ${aiReaction} ${answerText} is number ${rank} on the board! ${otherTeam}, beat number ${rank} to take control!`
        : `[excited] Survey says... ${answerText}! Number ${rank} on the board! ${otherTeam}, beat number ${rank} to win the face-off!`;
      return { text: line, category: 'hit', reusable: false };
    }
    case 'faceoff-win': {
      const line = aiReaction
        ? `[excited] ${aiReaction} ${answerText} wins the face-off for ${team}! Play or pass?`
        : `[excited] Survey says... ${answerText}! ${team} wins the face-off! Do you want to play or pass?`;
      return { text: line, category: 'hit', reusable: false };
    }
    case 'faceoff-miss': {
      const quip = aiReaction
        ? `[warmly] ${aiReaction}`
        : pickDeterministicQuip(`${player}:${ctx.guess || ''}`);
      return {
        text: `${quip} Over to ${otherTeam}!`,
        category: 'strike',
        reusable: false,
      };
    }
    case 'play-or-pass': {
      if (ctx.decision === 'pass') {
        return {
          text: `[chuckles] ${team} is passing! ${otherTeam}, the board is yours — let's see what you've got!`,
          category: 'play-or-pass',
          reusable: false,
        };
      }
      return {
        text: `[excited] ${team} is playing! Let's clear this board!`,
        category: 'play-or-pass',
        reusable: false,
      };
    }
    case 'hit': {
      if (aiReaction) {
        return {
          text: `[excited] ${aiReaction} Survey says... ${answerText}! ${pts} points!`,
          category: 'hit',
          reusable: false,
        };
      }
      if (rank === 1) {
        return {
          text: `[excited] Number one answer! ${answerText} for ${pts} points!`,
          category: 'hit',
          reusable: true,
        };
      }
      return {
        text: `[excited] Survey says... ${answerText}! ${pts} points!`,
        category: 'hit',
        reusable: true,
      };
    }
    case 'board-cleared': {
      return {
        text: `[excited] ${answerText}! ${team} cleared the entire board and banks ${pot} points!`,
        category: 'round-end',
        reusable: false,
      };
    }
    case 'strike': {
      const quip = aiReaction
        ? `[chuckles] ${aiReaction}`
        : pickDeterministicQuip(`${player}:${ctx.guess || ''}:${strikes}`);
      if (strikes >= 3) {
        return {
          text: `${quip} [gasps] That's strike three! ${otherTeam}, huddle up — one answer steals ${pot} points!`,
          category: 'steal-setup',
          reusable: false,
        };
      }
      return {
        text: `${quip} Strike ${strikes}!`,
        category: 'strike',
        reusable: false,
      };
    }
    case 'steal-win': {
      const intro = aiReaction ? `[excited] ${aiReaction} ` : '[excited] ';
      return {
        text: `${intro}Survey says... ${answerText}! THEY STOLE IT! ${team} takes ${pot} points!`,
        category: 'round-end',
        reusable: false,
      };
    }
    case 'steal-fail': {
      const quip = aiReaction ? `[warmly] ${aiReaction} ` : '[chuckles] Ooh, so close, just not up there! ';
      return {
        text: `${quip}${otherTeam} holds on and banks ${pot} points!`,
        category: 'round-end',
        reusable: false,
      };
    }
    case 'fm-intro': {
      return {
        text: `[excited] Welcome to Fast Money! ${team}, two hundred points wins the championship! Five rapid-fire questions coming up!`,
        category: 'fast-money',
        reusable: false,
      };
    }
    case 'fm-go': {
      const secs = Number(ctx.seconds) || 20;
      return {
        text: `[excited] ${player}, ${secs} seconds on the clock! Let's play Fast Money!`,
        category: 'fast-money',
        reusable: false,
      };
    }
    case 'fm-dup': {
      return {
        text: `[chuckles] Try again! That answer was already used!`,
        category: 'fast-money',
        reusable: true,
        preferFast: true,
      };
    }
    case 'fm-victory': {
      return {
        text: `[excited] Two hundred points! ${team} wins Fast Money and the Family Feud championship!`,
        category: 'victory',
        reusable: false,
      };
    }
    case 'fm-finish': {
      const total = Number(ctx.total) || 0;
      return {
        text: `[warmly] What a run! ${team} finished Fast Money with ${total} points!`,
        category: 'victory',
        reusable: false,
      };
    }
    case 'victory': {
      if (ctx.isTie) {
        return {
          text: `[gasps] It is a dead tie! Sudden death tiebreaker time!`,
          category: 'victory',
          reusable: true,
        };
      }
      return {
        text: `[excited] What a game! ${team} takes home the Family Feud championship trophy!`,
        category: 'victory',
        reusable: false,
      };
    }
    case 'custom':
    default: {
      return {
        text: normalizeScriptText(ctx.text || ''),
        category: ctx.category || 'commentary',
        reusable: Boolean(ctx.reusable),
      };
    }
  }
}

/**
 * Optional one-time cache pre-warmer for reusable prompts & stingers.
 * Only runs when explicitly triggered by an admin/host endpoint.
 */
async function prewarmReusableClips({
  village,
  voiceKey = 'star',
  scripts = [],
  allowElevenLabsTts = false,
  giftPass = null,
}) {
  const unique = [...new Set((scripts || []).map((s) => normalizeScriptText(s)).filter(Boolean))];
  const summary = {
    voiceKey: resolveHostVoice(voiceKey).id,
    total: unique.length,
    cached: 0,
    generated: 0,
    failed: 0,
    costUsd: 0,
    stoppedEarly: false,
  };
  for (const script of unique) {
    const res = await ensureHostClip({
      village,
      text: script,
      voiceKey,
      category: 'prewarm',
      allowElevenLabsTts,
      giftPass,
    });
    if (res.ok) {
      if (res.cached) summary.cached += 1;
      else {
        summary.generated += 1;
        summary.costUsd = roundUsd(summary.costUsd + (res.costUsd || 0));
      }
    } else {
      summary.failed += 1;
      if (res.budgetExhausted || res.skippedReason === 'tts-disabled' || res.skippedReason === 'no-api-key') {
        summary.stoppedEarly = true;
        break;
      }
    }
  }
  return summary;
}

function getCacheStats() {
  const root = getCacheRootDir();
  let fileCount = 0;
  let totalBytes = 0;
  try {
    if (fs.existsSync(root)) {
      for (const d of fs.readdirSync(root, { withFileTypes: true })) {
        if (!d.isDirectory()) continue;
        const dirPath = path.join(root, d.name);
        for (const f of fs.readdirSync(dirPath, { withFileTypes: true })) {
          if (!f.isFile() || !f.name.endsWith('.mp3')) continue;
          try {
            totalBytes += fs.statSync(path.join(dirPath, f.name)).size;
            fileCount += 1;
          } catch (_) {}
        }
      }
    }
  } catch (_) {}
  return {
    primaryModel: getPrimaryModel(),
    fileCount,
    totalBytes,
    maxBytes: getCacheMaxBytes(),
    ...runtimeStats,
  };
}

function clearRuntimeStatsForTesting() {
  inFlightClips.clear();
  runtimeStats.hits = 0;
  runtimeStats.misses = 0;
  runtimeStats.deduped = 0;
  runtimeStats.fallbacks = 0;
  runtimeStats.generatedChars = 0;
  runtimeStats.estimatedSpendUsd = 0;
}

module.exports = {
  MODEL_RATE_PER_1K_CHARS,
  isFeudTtsAllowedForVillage,
  isFeudGeminiJudgeAllowedForVillage,
  isFeudGeminiBoardsAllowedForVillage,
  getPrimaryModel,
  getHostVoices,
  getPublicHostVoices,
  resolveHostVoice,
  normalizeScriptText,
  stripAudioTags,
  computeClipHash,
  getCacheRootDir,
  getCachedClipPath,
  ensureHostClip,
  cleanTeamName,
  buildBroadcastScript,
  prewarmReusableClips,
  getCacheStats,
  __setFetchImplForTesting,
  clearRuntimeStatsForTesting,
};
