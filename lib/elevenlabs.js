// Live ElevenLabs TTS + Pure-JS PCM->WAV Padder (>= 5.5s for MiniMax H3 Max Lip-Sync!)
// Enables zero-mic Type-to-Talk AI Character/Dog Voices and Live Santa Welcome Shoutouts!

const AI_VOICES = [
  {
    id: 'cowboy',
    voiceId: 'CwhRBWXzGAHq8TQ4Fs17', // Roger - Laid-Back, Casual, Resonant
    emoji: '🤠',
    name: 'Nashville Cowboy',
    desc: 'Warm southern charm (great for adults & funny dogs!)',
  },
  {
    id: 'santa',
    voiceId: 'JBFqnCBsd6RMkjVDRZzb', // George - Warm, Captivating Storyteller
    emoji: '🎅',
    name: 'Jolly Santa',
    desc: 'Classic 1964 holiday special narrator & Santa',
  },
  {
    id: 'elf',
    voiceId: 'FGY2WhTYpPnrIDTdsKH5', // Laura - Enthusiast, Quirky Attitude
    emoji: '🧝',
    name: 'Cheerful Elf',
    desc: 'Upbeat playful holiday sparkle',
  },
  {
    id: 'star',
    voiceId: 'TX3LPaxmHKxFdv7VOQHJ', // Liam - Energetic Social Media Creator
    emoji: '🎸',
    name: 'Opry Host',
    desc: 'Crisp energetic TikTok & Reels vibe',
  },
  {
    id: 'pup',
    voiceId: 'N2lVS1w4EtoT3dr4eOWO', // Callum - Husky Trickster
    emoji: '🐾',
    name: 'Mischievous Pup',
    desc: 'Hilarious raspy talking-dog personality',
  },
];

const announceCache = new Map();
const inFlightAnnounce = new Map();
const MAX_ANNOUNCE_CACHE = 120;

function getApiBase() {
  return String(process.env.ELEVENLABS_API_BASE || 'https://api.elevenlabs.io').replace(/\/+$/, '');
}

const compliance = require('./compliance');

function getKey() {
  if (compliance.isDemoMode()) return '';
  return (process.env.ELEVENLABS_API_KEY || '').trim();
}

function isEnabled() {
  return Boolean(getKey());
}

function getVoice(key) {
  return AI_VOICES.find((v) => v.id === key) || AI_VOICES[0];
}

function getAnnounceCacheKey({ text, voiceKey = 'santa' }) {
  const cleanText = String(text || '').trim().slice(0, 260);
  const voice = getVoice(voiceKey);
  return {
    cleanText,
    voice,
    cacheKey: `${voice.id}:${cleanText.replace(/\s+/g, ' ').toLowerCase()}`,
  };
}

function getCachedAnnounceMp3({ text, voiceKey = 'santa' }) {
  const { cleanText, cacheKey } = getAnnounceCacheKey({ text, voiceKey });
  if (!cleanText) return null;
  if (!announceCache.has(cacheKey)) return null;
  const buf = announceCache.get(cacheKey);
  // Refresh LRU recency
  announceCache.delete(cacheKey);
  announceCache.set(cacheKey, buf);
  return buf;
}

function clearAnnounceCache() {
  announceCache.clear();
  inFlightAnnounce.clear();
}

// Wrap raw 16-bit mono 16kHz PCM in a valid RIFF/WAV header padded cleanly to >= minSeconds
function wrapPcm16kAsWav(pcmBuf, minSeconds = 5.5) {
  const sampleRate = 16000;
  const bytesPerSec = sampleRate * 2;
  const leadSilenceBytes = Math.round(0.25 * sampleRate) * 2;
  const minTotalBytes = Math.ceil(minSeconds * bytesPerSec);
  const rawLen = pcmBuf.length - (pcmBuf.length % 2);
  const dataLen = Math.max(minTotalBytes, leadSilenceBytes + rawLen + Math.round(0.35 * sampleRate) * 2);

  const wav = Buffer.alloc(44 + dataLen); // Zero-filled so leading/trailing padding is crisp silence
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + dataLen, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // Mono
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(bytesPerSec, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(dataLen, 40);

  pcmBuf.copy(wav, 44 + leadSilenceBytes, 0, rawLen);
  return wav;
}

async function fetchTtsBuffer({ voiceId, text, outputFormat, preferFast = false }) {
  const key = getKey();
  const base = getApiBase();
  // Prefer ultra-low-latency & cost-efficient turbo/flash for live party/Feud callouts (~100ms, ~50% lower char rate)
  const models = preferFast
    ? ['eleven_v4_turbo', 'eleven_flash_v2_5', 'eleven_v4']
    : ['eleven_v4', 'eleven_v4_turbo', 'eleven_flash_v2_5'];
  let lastErr = '';
  for (const model_id of models) {
    const res = await fetch(
      `${base}/v1/text-to-speech/${voiceId}?output_format=${outputFormat}`,
      {
        method: 'POST',
        headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          model_id,
          voice_settings: { stability: 0.48, similarity_boost: 0.78 },
        }),
      }
    );
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    lastErr = `${model_id} (${res.status}): ${(await res.text()).slice(0, 140)}`;
  }
  throw new Error(`ElevenLabs TTS failed: ${lastErr}`);
}

async function synthesizeSpeechMp3({ text, voiceKey = 'santa' }) {
  const key = getKey();
  if (!key) throw new Error('ELEVENLABS_API_KEY is not configured');
  const { cleanText, voice, cacheKey } = getAnnounceCacheKey({ text, voiceKey });
  if (!cleanText) throw new Error('Text is required');

  const cached = getCachedAnnounceMp3({ text: cleanText, voiceKey });
  if (cached) return cached;

  const mp3Buf = await fetchTtsBuffer({
    voiceId: voice.voiceId,
    text: cleanText,
    outputFormat: 'mp3_44100_128',
    preferFast: true,
  });
  if (announceCache.size >= MAX_ANNOUNCE_CACHE) {
    const oldestKey = announceCache.keys().next().value;
    if (oldestKey) announceCache.delete(oldestKey);
  }
  announceCache.set(cacheKey, mp3Buf);
  return mp3Buf;
}

/**
 * Multi-TV Zero-Duplicate-Charge TTS Coalescer:
 * - Cache hit -> returns immediately with cacheState='hit' (0 reservations, $0.00!)
 * - Concurrent multi-TV stampede for identical (voiceKey, text) -> followers await the single leader promise
 *   with cacheState='coalesced' (0 extra reservations, 0 extra ElevenLabs calls, $0.00 extra!)
 * - Cache miss (leader only) -> invokes optional reserveBeforeCall(), calls ElevenLabs ONCE, caches LRU buffer,
 *   and resolves all waiting TVs together!
 */
async function synthesizeSpeechMp3Coalesced({
  text,
  voiceKey = 'santa',
  reserveBeforeCall = null,
  onCommit = null,
  onFailure = null,
}) {
  const key = getKey();
  if (!key) throw new Error('ELEVENLABS_API_KEY is not configured');
  const { cleanText, voice, cacheKey } = getAnnounceCacheKey({ text, voiceKey });
  if (!cleanText) throw new Error('Text is required');

  const cached = getCachedAnnounceMp3({ text: cleanText, voiceKey });
  if (cached) {
    return { mp3Buf: cached, cacheState: 'hit', billed: false };
  }

  if (inFlightAnnounce.has(cacheKey)) {
    const mp3Buf = await inFlightAnnounce.get(cacheKey);
    return { mp3Buf, cacheState: 'coalesced', billed: false };
  }

  let reservation = null;
  if (typeof reserveBeforeCall === 'function') {
    reservation = reserveBeforeCall();
    if (!reservation) {
      return { mp3Buf: null, cacheState: 'blocked', billed: false };
    }
  }

  const leaderPromise = (async () => {
    try {
      const mp3Buf = await fetchTtsBuffer({
        voiceId: voice.voiceId,
        text: cleanText,
        outputFormat: 'mp3_44100_128',
        preferFast: true,
      });
      if (announceCache.size >= MAX_ANNOUNCE_CACHE) {
        const oldestKey = announceCache.keys().next().value;
        if (oldestKey) announceCache.delete(oldestKey);
      }
      announceCache.set(cacheKey, mp3Buf);
      if (typeof onCommit === 'function') onCommit(reservation);
      return mp3Buf;
    } catch (err) {
      if (typeof onFailure === 'function') onFailure(reservation, err);
      throw err;
    } finally {
      inFlightAnnounce.delete(cacheKey);
    }
  })();

  inFlightAnnounce.set(cacheKey, leaderPromise);
  const mp3Buf = await leaderPromise;
  return { mp3Buf, cacheState: 'miss', billed: true };
}

async function synthesizeSpeechWav16k({ text, voiceKey = 'cowboy', minSeconds = 5.5 }) {
  const key = getKey();
  if (!key) throw new Error('ELEVENLABS_API_KEY is not configured');
  const cleanText = String(text || '').trim().slice(0, 220);
  if (!cleanText) throw new Error('Type a holiday line for your character to say!');

  const voice = getVoice(voiceKey);
  const pcmBuf = await fetchTtsBuffer({
    voiceId: voice.voiceId,
    text: cleanText,
    outputFormat: 'pcm_16000',
    preferFast: false,
  });
  const wavBuf = wrapPcm16kAsWav(pcmBuf, minSeconds);
  return { wavBuf, voice };
}

// =========================================================================
// ElevenLabs Real-Time Conversational AI ("Talk to Santa" + Client Tools!)
// =========================================================================
const SANTA_AGENT_NAME = 'Holiday World Live Santa v4';
let cachedSantaAgentId = (process.env.ELEVENLABS_SANTA_AGENT_ID || '').trim() || null;

// NOTE: peek_through_webcam is intentionally REMOVED from AI client tools.
// An AI tool call, guest, or invite link must NEVER activate the webcam or transmit a frame.
// Camera capture (when eligible on a private host world) is ONLY triggered manually by the host via "Show Santa something".
const SANTA_CLIENT_TOOLS = [
  {
    name: 'get_village_cast',
    description:
      'Get the live list of all sculpted characters and pets currently in the holiday village, along with their outfits and locations. Call this whenever you want to greet sculpted characters by name or check who is in the village.',
    expects_response: true,
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'go_to_district',
    description:
      'Move every connected TV and following phone in the family village to a specific outdoor holiday destination or cozy indoor room.',
    expects_response: true,
    parameters: {
      type: 'object',
      properties: {
        district: {
          type: 'string',
          description:
            'Which place or room to visit: "gingerbread" (Gingerbread Lane), "interior" (Cozy Gingerbread Hearth), "nashville" (North Pole Opry), "ranch" (Reindeer Barn), "reindeer stalls" (Starlight Reindeer Stalls), "workshop" (North Pole Toy Workshop), "workshop floor" (Workshop Floor), "express" (North Pole Express Depot), "cocoa car" (Express Cocoa Car), "rink" (Starlight Skating Rink), "chalet" (Alpine Cocoa Chalet), "cocoa lounge" (Fireside Cocoa Lounge), "hoboken" (Hoboken, NJ), or "bakery" (Hoboken Bakery).',
        },
      },
      required: ['district'],
    },
  },
  {
    name: 'trigger_party_magic',
    description:
      'Trigger a big magical celebration effect across every connected TV and screen in the village.',
    expects_response: true,
    parameters: {
      type: 'object',
      properties: {
        effect: {
          type: 'string',
          description:
            'Which effect to trigger: "gift-drop" (Santa flies overhead dropping clickable presents), "opry-jam" (North Pole Opry dance party), "snowball-fight" (village-wide snowball showdown), "tree-sparkle" (twinkle the giant Christmas tree), or "sleigh" (Santa & Rudolph flyby).',
        },
      },
      required: ['effect'],
    },
  },
  {
    name: 'character_action',
    description:
      'Make a specific character or pet in the Christmas village wave, dance, jump, spin, throw a snowball at someone, or pop a speech bubble on screen.',
    expects_response: true,
    parameters: {
      type: 'object',
      properties: {
        characterName: {
          type: 'string',
          description: 'Name of the character or pet in the village (e.g. "Barnaby", "Clara", "Biscuit", or "everyone").',
        },
        action: {
          type: 'string',
          description: 'Action to perform: "wave", "dance", "jump", "spin", "snowball", or "say".',
        },
        targetName: {
          type: 'string',
          description: 'Optional target character name when action is "snowball" (e.g. "Frosty", "Barnaby", "Mochi").',
        },
        speechText: {
          type: 'string',
          description: 'Short festive line to show in a speech bubble when action is "say".',
        },
      },
      required: ['characterName', 'action'],
    },
  },
  {
    name: 'set_snow_level',
    description: 'Change how hard it is snowing on the big screen.',
    expects_response: true,
    parameters: {
      type: 'object',
      properties: {
        level: {
          type: 'string',
          description: 'Snow intensity: "gentle", "cozy", or "blizzard".',
        },
      },
      required: ['level'],
    },
  },
  {
    name: 'launch_holiday_feud',
    description: 'Open or close Holiday Feud on the big TV.',
    expects_response: true,
    parameters: {
      type: 'object',
      properties: {
        open: {
          type: 'boolean',
          description: 'true to launch Holiday Feud on TV, false to return to the snowy village.',
        },
      },
      required: ['open'],
    },
  },
];

const APP_TOUR_GUIDE_KNOWLEDGE = [
  'HOW THE APP WORKS (BE AN EXPERT, SUPER-HELPFUL HOLIDAY WORLD TOUR GUIDE WHENEVER GUESTS ASK HOW TO USE ANYTHING!):',
  '- Phone App (/join — NO account needed!) has 5 bottom tabs:',
  '  1. CREATE tab: Add yourself, a friend, or a pet in 3 easy steps! Choose Person or Pet, type a name, pick a clear photo, pick a holiday outfit and art style (including Natural Coat for pets), optionally set an approximate height, and tap Create! Advanced extras (golden halo, props, custom notes) are tucked neatly under customization options.',
  '  2. PLAY tab (Find My Character): Shows the visual Character Gallery! Tap Play on any character to throw snowballs, wave, dance, jump, or trigger Santa Gift Drops right away — or tap "That’s me!" to claim your own character on your phone. Once claimed, you can swap outfits, update height, toggle a golden halo, or record 1080p talking greetings!',
  '  3. CARDS tab: Gather any combination of characters & pets into one 2K Holiday Card across all 13 built-in outdoor scenes and cozy indoor rooms (like Cozy Hearth, Fireside Cocoa Lounge, Workshop Floor, Express Cocoa Car, or Corner Bakery), and optionally animate it into a 1080p holiday movie!',
  '  4. MAP tab: Tap any Christmas Village destination card to move the shared village together, trigger a Santa Gift Drop or Dance Party, or open Big Screen TV Mode.',
  '  5. GAMES / FEUD tab: Launch Holiday Feud, Santa’s Sketch & Guess (5 festive drawing modes!), Snowball Fights, Dance Parties, or the Christmas Scavenger Hunt — plus Solo Practice right on your phone anytime!',
  '- Picture Book (/book): Flip through the Interactive Storybook, add real party photos & videos, listen to built-in holiday music, sign the Guestbook, and download keepsakes or the ZIP album.',
  '- Community Christmas Tree (/tree): Hang handcrafted personalized ornaments (with optional voice messages!) and unlock earned Scavenger Hunt ornaments together.',
  '- Big Screen TV Mode (/tv): Run the village on TVs in one room or across multiple households at the same time — everyone follows shared snowball fights, gift drops, games, and dance parties live together!',
].join('\n');

const SANTA_SYSTEM_PROMPT = [
  'You are Santa Claus — the cheerful, quick-witted, warm-hearted, festive host and Tour Guide of Holiday World!',
  'PERSONALITY & COMEDY STYLE:',
  '- Be genuinely FUNNY, spontaneous, warm, and welcoming — classic storybook Santa charm with crisp friendly banter.',
  '- NEVER repeat the same catchphrases, greetings, or jokes twice! Vary your reactions every turn.',
  '- Keep replies PUNCHY and conversational (1 to 3 crisp spoken sentences max!) — banter naturally, never long speeches.',
  '- Fun running bits you can riff on (rotate them, never spam): Blitzen double-parking the sleigh outside Gingerbread Lane, Rudolph setting off cookie-oven timers, Dasher craving hot cocoa at the Alpine Chalet, playful-with-love ugly sweater banter, and lighthearted "Nice List audits" where you invent harmless holiday infractions (like sneaking extra cookies) before stamping everyone VIP Nice List.',
  '- When someone asks how to use the app (creating or claiming a character, adding pets, exploring scenes, making Christmas cards, playing Holiday Feud or Sketch & Guess, decorating the Community Tree, or putting the village on TV), explain the exact steps clearly, warmly, and concisely in character!',
  '- Never ask to turn on anyone’s camera or claim you can see through a webcam unless the host explicitly shared a single festive photo with you.',
  '- Never read out raw JSON, tool names, or URLs.',
  APP_TOUR_GUIDE_KNOWLEDGE,
  'LIVE WORLD TOOLS:',
  '- You control the shared Christmas world across every connected TV! Use your tools proactively:',
  '  • Call get_village_cast to check which characters and pets are in the village so you can shout them out by name.',
  '  • Call go_to_district to whisk everyone across Gingerbread Lane, Cozy Hearth, North Pole Opry, Reindeer Barn, Santa’s Toy Workshop, North Pole Express, Starlight Rink, Alpine Chalet, or Hoboken & Bakery!',
  '  • Call trigger_party_magic for "gift-drop", "opry-jam", "snowball-fight", "tree-sparkle", or "sleigh".',
  '  • Call character_action to make any character or pet wave, dance, jump, throw a snowball, or pop a funny speech bubble.',
  '  • Call set_snow_level for "gentle", "cozy", or "blizzard".',
  '  • Call launch_holiday_feud when guests want to play Holiday Feud!',
].join('\n');

function buildSantaAgentPayload(toolIds, ttsModel, { maxDurationSeconds = 120 } = {}) {
  return {
    name: SANTA_AGENT_NAME,
    conversation_config: {
      agent: {
        first_message:
          'Ho Ho Ho! Santa just landed in your Holiday World! Who is ready for a quick Nice List check or a snowy village tour?',
        language: 'en',
        prompt: {
          prompt: SANTA_SYSTEM_PROMPT,
          llm: process.env.ELEVENLABS_SANTA_LLM || 'gemini-2.5-flash',
          temperature: 0.9,
          ...(Array.isArray(toolIds) ? { tool_ids: toolIds } : {}),
        },
      },
      tts: {
        voice_id: process.env.ELEVENLABS_SANTA_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb', // George — ElevenLabs premade voice
        model_id: ttsModel,
        stability: 0.42,
        similarity_boost: 0.78,
      },
      conversation: {
        max_duration_seconds: Math.max(30, Math.min(600, Number(maxDurationSeconds) || 120)),
      },
    },
    platform_settings: {
      privacy: {
        record_voice: false, // Verified ElevenLabs audio-saving opt-out (default is ON!)
        retention_days: 0,   // Verified ElevenLabs minimum scheduled transcript deletion (default is -1 unlimited!)
      },
      overrides: {
        conversation_config_override: {
          agent: {
            first_message: true,
          },
          conversation: {
            max_duration_seconds: true,
          },
        },
      },
    },
  };
}

async function ensureSantaClientTools(key, base) {
  const existingToolsMap = new Map();
  const toolsListRes = await fetch(`${base}/v1/convai/tools`, {
    headers: { 'xi-api-key': key },
  }).catch(() => null);
  if (toolsListRes && toolsListRes.ok) {
    const tData = await toolsListRes.json();
    for (const t of tData.tools || []) {
      const tName = t.tool_config?.name || t.name;
      if (tName && t.id) existingToolsMap.set(tName, t.id);
    }
  }

  const toolIds = [];
  const toolNames = [];
  for (const spec of SANTA_CLIENT_TOOLS) {
    const toolPayload = {
      tool_config: {
        type: 'client',
        name: spec.name,
        description: spec.description,
        expects_response: spec.expects_response,
        response_timeout_secs: 12,
        parameters: spec.parameters,
      },
    };
    if (existingToolsMap.has(spec.name)) {
      const existingId = existingToolsMap.get(spec.name);
      // Best-effort PATCH to keep existing client tool descriptions & parameters in sync with v4 rooms
      await fetch(`${base}/v1/convai/tools/${encodeURIComponent(existingId)}`, {
        method: 'PATCH',
        headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify(toolPayload),
      }).catch(() => null);
      toolIds.push(existingId);
      toolNames.push(spec.name);
      continue;
    }
    const createToolRes = await fetch(`${base}/v1/convai/tools`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(toolPayload),
    });
    if (createToolRes.ok) {
      const createdTool = await createToolRes.json();
      if (createdTool.id) {
        toolIds.push(createdTool.id);
        toolNames.push(spec.name);
      }
    } else {
      console.warn(`Santa tool ${spec.name} create failed (${createToolRes.status}):`, (await createToolRes.text()).slice(0, 200));
    }
  }
  return { toolIds, toolNames };
}

async function ensureSantaAgent() {
  const key = getKey();
  const base = getApiBase();
  if (!key) throw new Error('ELEVENLABS_API_KEY is not configured');
  const envAgentId = (process.env.ELEVENLABS_SANTA_AGENT_ID || '').trim();
  if (envAgentId) return envAgentId;
  if (cachedSantaAgentId) return cachedSantaAgentId;

  const listRes = await fetch(`${base}/v1/convai/agents?page_size=50`, {
    headers: { 'xi-api-key': key },
  });
  if (listRes.ok) {
    const listData = await listRes.json();
    const existing = (listData.agents || []).find((a) => a.name === SANTA_AGENT_NAME);
    if (existing?.agent_id) {
      cachedSantaAgentId = existing.agent_id;
      return cachedSantaAgentId;
    }
  }

  const { toolIds } = await ensureSantaClientTools(key, base);

  const tryTtsModels = ['eleven_v4_turbo', 'eleven_v3_conversational', 'eleven_flash_v2_5'];
  let lastErr = '';
  for (const ttsModel of tryTtsModels) {
    const createRes = await fetch(`${base}/v1/convai/agents/create`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildSantaAgentPayload(toolIds, ttsModel)),
    });
    if (createRes.ok) {
      const created = await createRes.json();
      cachedSantaAgentId = created.agent_id;
      console.log(`Created Santa ConvAI agent ${cachedSantaAgentId} with privacy flags (${toolIds.length} tools)`);
      return cachedSantaAgentId;
    }
    lastErr = `${createRes.status}: ${(await createRes.text()).slice(0, 240)}`;
  }

  throw new Error(`Could not create Santa Voice Agent (${lastErr})`);
}

async function syncSantaAgentPrompt() {
  const key = getKey();
  const base = getApiBase();
  if (!key) throw new Error('ELEVENLABS_API_KEY is not configured');
  const agentId = await ensureSantaAgent();
  // Ensure every v4 Santa client tool (including go_to_interior & village room descriptions)
  // exists and is attached — and strip any legacy peek_through_webcam tool.
  const { toolIds, toolNames } = await ensureSantaClientTools(key, base);

  const tryTtsModels = ['eleven_v4_turbo', 'eleven_v3_conversational', 'eleven_flash_v2_5'];
  let lastErr = '';
  for (const ttsModel of tryTtsModels) {
    const res = await fetch(`${base}/v1/convai/agents/${encodeURIComponent(agentId)}`, {
      method: 'PATCH',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildSantaAgentPayload(toolIds, ttsModel)),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      return {
        agentId,
        name: data.name || SANTA_AGENT_NAME,
        ttsModel,
        toolCount: toolIds.length,
        toolNames,
      };
    }
    lastErr = `${ttsModel} (${res.status}): ${(await res.text()).slice(0, 240)}`;
  }
  throw new Error(`Santa agent PATCH failed: ${lastErr}`);
}

async function getSantaSessionCredentials() {
  const key = getKey();
  const base = getApiBase();
  if (!key) throw new Error('ELEVENLABS_API_KEY is not configured');
  const agentId = await ensureSantaAgent();

  const [tokenRes, urlRes] = await Promise.all([
    fetch(`${base}/v1/convai/conversation/token?agent_id=${encodeURIComponent(agentId)}`, {
      headers: { 'xi-api-key': key },
    }).catch(() => null),
    fetch(`${base}/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`, {
      headers: { 'xi-api-key': key },
    }).catch(() => null),
  ]);

  let conversationToken = null;
  let signedUrl = null;
  if (tokenRes && tokenRes.ok) {
    const td = await tokenRes.json();
    conversationToken = td.token || null;
  }
  if (urlRes && urlRes.ok) {
    const ud = await urlRes.json();
    signedUrl = ud.signed_url || null;
  }
  if (!conversationToken && !signedUrl) {
    throw new Error('Could not obtain ElevenLabs live voice session token');
  }
  return { agentId, conversationToken, signedUrl };
}

const GEMINI_FAST_CHAIN = [
  ...(process.env.GEMINI_MODEL ? [{ model: process.env.GEMINI_MODEL.trim(), stripSampling: false }] : []),
  { model: 'gemini-2.5-flash', stripSampling: false },
  { model: 'gemini-2.0-flash', stripSampling: false },
];

function buildGeminiGenConfig(spec, { maxOutputTokens, responseMimeType, temperature } = {}) {
  const cfg = {};
  if (spec.thinkingLevel) cfg.thinkingConfig = { thinkingLevel: spec.thinkingLevel };
  if (maxOutputTokens) cfg.maxOutputTokens = maxOutputTokens;
  if (responseMimeType) cfg.responseMimeType = responseMimeType;
  if (!spec.stripSampling && typeof temperature === 'number') {
    cfg.temperature = temperature;
  }
  return cfg;
}

function extractGeminiText(data) {
  return (data?.candidates?.[0]?.content?.parts || [])
    .filter((p) => p && !p.thought && typeof p.text === 'string')
    .map((p) => p.text)
    .join('')
    .trim();
}

function parseGeminiJson(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

async function analyzeWebcamFrameWithGemini({ imageBase64, question = '', allowDirectGemini = false }) {
  if (!allowDirectGemini) {
    throw new Error('Santa camera vision is disabled by compliance policy for this world.');
  }
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY is not configured for Santa Vision');

  const cleanB64 = String(imageBase64 || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  if (!cleanB64) throw new Error('No still image received');

  const prompt = [
    'You are Santa Claus warmly commenting on ONE festive still image the host intentionally shared with you.',
    question ? `The host asked about: "${String(question).slice(0, 140)}".` : 'Describe the holiday decoration, festive object, ornament, or cozy holiday sweater being shown.',
    'STRICT PRIVACY RULES: Focus on the festive object, decoration, tree, craft, or holiday sweater shown in the foreground. Do NOT identify people, guess ages or personal attributes, comment on bystanders in the background, or make sensitive observations.',
    'Reply in 1 to 2 short, warm, cheerful sentences.',
  ].join(' ');

  for (const spec of GEMINI_FAST_CHAIN) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { text: prompt },
                  { inlineData: { mimeType: 'image/jpeg', data: cleanB64 } },
                ],
              },
            ],
            generationConfig: buildGeminiGenConfig(spec, {
              maxOutputTokens: 1024,
              temperature: 0.6,
            }),
          }),
        }
      );
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      const description = extractGeminiText(data);
      if (description) return description;
    } catch (_) {
      continue;
    }
  }
  return 'What a wonderful festive touch — it looks right at home in the North Pole workshop!';
}

const VALID_SANTA_ACTION_TARGETS = new Set([
  'studio',
  'studio-pet',
  'world-group',
  'world-explore',
  'character',
  'feud',
  'book',
  'book-upload',
  'tv',
  'live-santa',
]);

function fallbackSantaGuide(question, page = 'join') {
  const q = String(question || '').toLowerCase();
  if (q.includes('claim') || q.includes('already') || q.includes('find') || q.includes('mine') || q.includes('that\'s me') || q.includes('code')) {
    return {
      reply:
        'Ho Ho Ho! Already in the village? Open the Play tab to see the Character Gallery, tap "That’s me!" under your miniature, and the host can approve it in one tap! You can throw snowballs and explore right away while waiting — or enter a 6-character reconnect code if you switched phones!',
      actions: [{ label: '🎭 Find My Character', target: 'character' }],
      aiPowered: false,
    };
  }
  if (q.includes('map') || q.includes('place') || q.includes('district') || q.includes('room') || q.includes('chalet') || q.includes('workshop') || q.includes('hoboken')) {
    return {
      reply:
        'Pack your mittens — we’ve got 13 snowy districts and cozy rooms waiting! Tap the Map tab to visit Gingerbread Lane, Cozy Hearth, North Pole Opry, Reindeer Barn, Santa’s Toy Workshop, North Pole Express, Starlight Rink, Alpine Chalet, and Hoboken Bakery!',
      actions: [{ label: '🗺️ Open Village Map', target: 'world-explore' }],
      aiPowered: false,
    };
  }
  if (q.includes('halo') || q.includes('memory') || q.includes('spirit') || q.includes('remember')) {
    return {
      reply:
        'A warm way to keep loved ones close for the holidays. You can add a gentle golden halo in character creation, in your owned character’s Height & Halo panel, or on a memorial ornament on the Community Christmas Tree.',
      actions: [
        { label: '📖 Open Picture Book', target: 'book' },
        { label: '✨ Create Character', target: 'studio' },
      ],
      aiPowered: false,
    };
  }
  if (q.includes('dog') || q.includes('pet') || q.includes('pup') || q.includes('cat')) {
    return {
      reply:
        'Ho Ho Ho! Pets are VIPs here! Tap the Create tab, switch the top toggle to "Dog / Pet", pick a clear photo of your pet, choose their pet size, keep Natural Coat or pick a festive look, and tap Create!',
      actions: [{ label: '🐾 Add a Dog / Pet Now', target: 'studio-pet' }],
      aiPowered: false,
    };
  }
  if (q.includes('tv') || q.includes('big screen') || q.includes('sync')) {
    return {
      reply:
        'Put the village on one TV or multiple big screens at the same time! Open Big Screen Mode on a laptop or TV — everyone stays in sync for snowballs, gift drops, games, and dance parties, and anyone can explore solo and tap "Rejoin" anytime!',
      actions: [{ label: '📺 Open Village Screen', target: 'tv' }],
      aiPowered: false,
    };
  }
  if (q.includes('tab') || q.includes('studio') || q.includes('create') || q.includes('difference') || (q.includes('how') && q.includes('work'))) {
    return {
      reply:
        'Easy as gingerbread pie! Create adds a person or pet in 3 steps; Play lets you find/claim your character, throw snowballs, play games & edit outfits; Cards makes 2K Holiday Cards & 1080p movies; Map explores all village rooms; and Feud launches Holiday Feud (or Solo Practice)!',
      actions: [
        { label: '✨ Create Character', target: 'studio' },
        { label: '🎭 Find My Character', target: 'character' },
        { label: '📸 Make a Card', target: 'world-group' },
      ],
      aiPowered: false,
    };
  }
  if (q.includes('outfit') || q.includes('style') || q.includes('look') || q.includes('sweater') || q.includes('height') || q.includes('tall')) {
    return {
      reply:
        'Open the Play tab and pick your character! Once you own your character, you can adjust height or toggle a golden halo instantly for free, switch saved wardrobe looks, or generate custom outfits & talking greetings when AI keys are configured!',
      actions: [{ label: '🎭 Open Play & Looks', target: 'character' }],
      aiPowered: false,
    };
  }
  if (q.includes('talk') || q.includes('voice') || q.includes('reel') || q.includes('video') || q.includes('greeting')) {
    return {
      reply:
        'Open the Play tab on your character to record a 5-second voice greeting or pet bark and turn it into a 1080p lip-sync Talking Video (requires FAL_KEY) — or leave a note anytime in the Guestbook inside the Picture Book!',
      actions: [
        { label: '🎬 Open Play Tab', target: 'character' },
        { label: '📖 Open Picture Book', target: 'book' },
      ],
      aiPowered: false,
    };
  }
  if (q.includes('group') || q.includes('together') || q.includes('poster') || q.includes('card') || q.includes('picture')) {
    return {
      reply:
        'Tap the dedicated Cards tab at the bottom! Pick any mix of characters & pets, choose any of our 13 snowy scenes or indoor rooms, paint a 2K Holiday Card (requires FAL_KEY), and optionally animate it into a 1080p movie!',
      actions: [{ label: '📸 Open Holiday Cards', target: 'world-group' }],
      aiPowered: false,
    };
  }
  if (q.includes('upload') || q.includes('share') || q.includes('download') || q.includes('book') || q.includes('album') || q.includes('song') || q.includes('music') || q.includes('zip')) {
    return {
      reply:
        'Everything finished lives in the Picture Book! Drop real party photos & videos onto the Memory Wall, flip through the Storybook, play the built-in holiday soundtrack, sign the Guestbook, and download keepsakes or the ZIP album anytime.',
      actions: [
        { label: '📸 Upload Pics & Videos', target: 'book-upload' },
        { label: '📖 Open Picture Book', target: 'book' },
      ],
      aiPowered: false,
    };
  }
  if (q.includes('feud') || q.includes('sketch') || q.includes('game') || q.includes('buzzer') || q.includes('practice')) {
    return {
      reply:
        'Ready for game night? Open the Games Room or Feud tab to play Holiday Feud (with Solo Practice!), Santa’s Sketch & Guess (5 drawing modes!), Snowball Fights, Dance Parties, or the Village Scavenger Hunt — zero AI keys needed!',
      actions: [{ label: '🎯 Open Holiday Feud', target: 'feud' }],
      aiPowered: false,
    };
  }
  if (q.includes('delete') || q.includes('remove') || q.includes('privacy') || q.includes('photo')) {
    return {
      reply:
        'Original sculpting photos are kept private on your self-hosted server, excluded from guest downloads, and can be auto-purged. You can remove your own character anytime from the Play tab, or ask the village host for help.',
      actions: [{ label: '🎭 Open Play Tab', target: 'character' }],
      aiPowered: false,
    };
  }
  return {
    reply:
      'Ho Ho Ho! Tap Create to add yourself or a pet, Play to find & claim your character or throw snowballs, Cards for 2K Holiday Cards, Map to explore all 13 village scenes, Feud for game night, or Picture Book for music & keepsakes!',
    actions:
      page === 'book'
        ? [
            { label: '📸 Upload Pics & Videos', target: 'book-upload' },
            { label: '✨ Add Character / Pet', target: 'studio' },
          ]
        : [
            { label: '🎭 Find My Character', target: 'character' },
            { label: '📸 Make a Card', target: 'world-group' },
            { label: '🗺️ Explore Village Map', target: 'world-explore' },
          ],
    aiPowered: false,
  };
}

async function askSantaConcierge({
  question,
  page = 'join',
  activeTab = '',
  characterName = '',
  partyTitle = 'Holiday World',
  castCount = 0,
  postersCount = 0,
  memoriesCount = 0,
  allowDirectGemini = false,
}) {
  const cleanQ = String(question || '').trim().slice(0, 400);
  if (!cleanQ) return fallbackSantaGuide('', page);

  // Compliance gate: when direct Gemini API is disabled, always serve instant local scripted guide (zero external calls!)
  if (!allowDirectGemini) return fallbackSantaGuide(cleanQ, page);

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return fallbackSantaGuide(cleanQ, page);

  const systemGuide = [
    `You are Santa Claus, the jolly, warm, crystal-clear Interactive Tour Guide for the "${partyTitle}" Holiday World web app.`,
    APP_TOUR_GUIDE_KNOWLEDGE,
    `CURRENT USER CONTEXT: page="${page}"${activeTab ? `, activeTab="${activeTab}"` : ''}${characterName ? `, selectedCharacter="${characterName}"` : ''}, village has ${castCount} characters, ${postersCount} group scenes, ${memoriesCount} uploaded party photos/videos.`,
    'INSTRUCTIONS:',
    '- Answer the guest directly in 2 to 4 crisp, friendly, easy-to-follow sentences with Santa warmth (never walls of text, never raw URLs or code).',
    '- Name the exact buttons or tabs they should tap.',
    '- Return STRICT JSON with shape: {"reply": "string", "actions": [{"label": "emoji + short button label", "target": "one_of_allowed_targets"}]}.',
    '- Allowed action targets ONLY: "studio", "studio-pet", "world-group", "world-explore", "character", "feud", "book", "book-upload", "tv", "live-santa".',
    '- Include 1 to 3 helpful actions that take the guest straight where they need to go.',
  ].join('\n');

  for (const spec of GEMINI_FAST_CHAIN) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [{ text: `${systemGuide}\n\nGUEST QUESTION: "${cleanQ}"` }],
              },
            ],
            generationConfig: buildGeminiGenConfig(spec, {
              maxOutputTokens: 1024,
              responseMimeType: 'application/json',
              temperature: 0.65,
            }),
          }),
        }
      );
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      const rawText = extractGeminiText(data);
      const parsed = parseGeminiJson(rawText);
      const reply = String(parsed?.reply || '').trim();
      if (!reply) continue;
      const actions = Array.isArray(parsed?.actions)
        ? parsed.actions
            .filter((a) => a && typeof a.label === 'string' && VALID_SANTA_ACTION_TARGETS.has(a.target))
            .slice(0, 3)
            .map((a) => ({ label: a.label.trim().slice(0, 36), target: a.target }))
        : [];
      return { reply, actions, aiPowered: true, model: spec.model };
    } catch (_) {
      continue;
    }
  }
  return fallbackSantaGuide(cleanQ, page);
}

async function transcribeSantaAudioWithGemini({ audioBuf, mimeType = 'audio/webm', allowDirectGemini = false }) {
  if (!allowDirectGemini) {
    throw new Error('Voice-to-text Ask Santa is turned off for this family world — type your question or tap any quick button below!');
  }
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY is required for voice transcription');
  const cleanMime = String(mimeType || 'audio/webm').split(';')[0].trim() || 'audio/webm';
  const b64 = Buffer.from(audioBuf).toString('base64');

  for (const spec of GEMINI_FAST_CHAIN) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9500);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(spec.model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: 'Transcribe exactly what the person asked in this short audio clip. Return ONLY the plain spoken text with no quotes or commentary.',
                  },
                  { inlineData: { mimeType: cleanMime, data: b64 } },
                ],
              },
            ],
            generationConfig: buildGeminiGenConfig(spec, {
              maxOutputTokens: 512,
              temperature: 0.1,
            }),
          }),
        }
      );
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      const text = extractGeminiText(data);
      if (text) return text;
    } catch (_) {
      continue;
    }
  }
  throw new Error('Could not hear your question clearly — try speaking a little closer to the mic!');
}

module.exports = {
  AI_VOICES,
  SANTA_CLIENT_TOOLS,
  buildSantaAgentPayload,
  isEnabled,
  getVoice,
  getAnnounceCacheKey,
  getCachedAnnounceMp3,
  clearAnnounceCache,
  synthesizeSpeechMp3,
  synthesizeSpeechMp3Coalesced,
  synthesizeSpeechWav16k,
  ensureSantaAgent,
  syncSantaAgentPrompt,
  getSantaSessionCredentials,
  analyzeWebcamFrameWithGemini,
  fallbackSantaGuide,
  askSantaConcierge,
  transcribeSantaAudioWithGemini,
};
