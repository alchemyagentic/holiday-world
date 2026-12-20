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

function getKey() {
  return (process.env.ELEVENLABS_API_KEY || '').trim();
}

function isEnabled() {
  return Boolean(getKey());
}

function getVoice(key) {
  return AI_VOICES.find((v) => v.id === key) || AI_VOICES[0];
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

async function fetchTtsBuffer({ voiceId, text, outputFormat }) {
  const key = getKey();
  const models = ['eleven_v4', 'eleven_v4_turbo', 'eleven_flash_v2_5'];
  let lastErr = '';
  for (const model_id of models) {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=${outputFormat}`,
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
  const cleanText = String(text || '').trim().slice(0, 260);
  if (!cleanText) throw new Error('Text is required');

  const voice = getVoice(voiceKey);
  const cacheKey = `${voice.id}:${cleanText}`;
  if (announceCache.has(cacheKey)) return announceCache.get(cacheKey);

  const mp3Buf = await fetchTtsBuffer({
    voiceId: voice.voiceId,
    text: cleanText,
    outputFormat: 'mp3_44100_128',
  });
  if (announceCache.size > 40) announceCache.clear();
  announceCache.set(cacheKey, mp3Buf);
  return mp3Buf;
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
  });
  const wavBuf = wrapPcm16kAsWav(pcmBuf, minSeconds);
  return { wavBuf, voice };
}

// =========================================================================
// ElevenLabs Real-Time Conversational AI ("Talk to Santa" + Client Tools!)
// =========================================================================
const SANTA_AGENT_NAME = 'Holiday World Santa Host';
let cachedSantaAgentId = (process.env.ELEVENLABS_SANTA_AGENT_ID || '').trim() || null;

const SANTA_CLIENT_TOOLS = [
  {
    name: 'get_village_cast',
    description:
      'Get the live list of all guests, kids, adults, and dogs currently sculpted in the Christmas village, along with their outfits and locations. Call this whenever you want to greet people by name or check who is in the village.',
    expects_response: true,
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'go_to_district',
    description:
      'Pan the big TV screen to a specific holiday neighborhood in the world.',
    expects_response: true,
    parameters: {
      type: 'object',
      properties: {
        district: {
          type: 'string',
          description:
            'Which district to show: "gingerbread" (Gingerbread Lane), "nashville" (North Pole Opry Square), "ranch" (Reindeer Ranch & Sled Hill), "hoboken" (Christmas in Hoboken, NJ), or "interior" (Cozy Gingerbread Hearth indoors).',
        },
      },
      required: ['district'],
    },
  },
  {
    name: 'trigger_party_magic',
    description:
      'Trigger a big magical celebration effect on the main TV screen for everyone watching.',
    expects_response: true,
    parameters: {
      type: 'object',
      properties: {
        effect: {
          type: 'string',
          description:
            'Which effect to trigger: "gift-drop" (Santa flies overhead dropping clickable presents), "opry-jam" (North Pole Opry holiday dance jam), "snowball-fight" (village-wide snowball showdown), "tree-sparkle" (twinkle the giant Christmas tree), or "sleigh" (Santa & Rudolph flyby).',
        },
      },
      required: ['effect'],
    },
  },
  {
    name: 'character_action',
    description:
      'Make a specific sculpted person or dog in the Christmas village wave, dance, jump, spin, throw a snowball at someone, or pop a speech bubble on screen.',
    expects_response: true,
    parameters: {
      type: 'object',
      properties: {
        characterName: {
          type: 'string',
          description: 'Name of the character or dog in the village (e.g. a guest name, pet name, or "everyone").',
        },
        action: {
          type: 'string',
          description: 'Action to perform: "wave", "dance", "jump", "spin", "snowball", or "say".',
        },
        targetName: {
          type: 'string',
          description: 'Optional target character name when action is "snowball" (e.g. another guest or "Frosty").',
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
    description: 'Open or close the Holiday Feud game show theater on the big TV.',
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
  {
    name: 'peek_through_webcam',
    description:
      'Look through the big monitor webcam right now to see who is standing in front of the screen, what holiday sweater/outfit they are wearing, or if a family dog is waving! Call this whenever someone asks you to look at them, check their outfit/sweater, or see who is there.',
    expects_response: true,
    parameters: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description: 'What to look for through the webcam (e.g. "What sweater is the person wearing and who is with them?").',
        },
      },
      required: [],
    },
  },
];

const APP_TOUR_GUIDE_KNOWLEDGE = [
  'HOW THE APP WORKS (BE AN EXPERT, SUPER-HELPFUL PARTY TOUR GUIDE WHENEVER GUESTS ASK HOW TO USE ANYTHING!):',
  '- Phone App (/join — reached by scanning the QR code or opening the invite link, NO login needed) has 4 bottom tabs:',
  '  1. STUDIO tab (or "+ New" at the top): Create a brand-new person, kid, or dog/pet! Choose "Person / Kid" or "Dog / Pet" at the top, enter a name, pick 1 to 3 photos from camera roll (or snap live / upload a video), optionally record a 5-second voice greeting or dog bark, pick an art style (Vintage 1964 Stop-Motion, Artisan Woodcarving 1:12, Pixar 3D, Cozy Storybook, Plush, etc.) and holiday outfit, and tap Create (~15 seconds).',
  '  2. WORLD tab: Explore all Christmas districts right on your phone, trigger Santa Gift Drop or Opry Jam, use "Make Group Photos & 1080p Movies Together" to put up to 26 people & dogs into one 2K Christmas scene and animate it into a 1080p movie, or scroll down to paint brand-new custom holiday districts!',
  '  3. CHARACTER tab: First pick who you want to play with in the top "Switch Character..." dropdown (you can pick yourself, your kids, or your dogs!), then change their Art Style or Wardrobe Outfit anytime without re-uploading photos, make 9:16 TikTok/Instagram Reels, record your voice or use Type-to-Talk AI voices to create 1080p lip-sync talking videos, sculpt a 360-degree 3D figurine, or control them live on the Big Screen (dance, wave, throw snowballs, walk anywhere, pop speech bubbles).',
  '  4. FEUD tab: Join a team as your sculpted character and use your phone as the live game-show Buzzer (or Host MC controls) for Holiday Feud!',
  '- Party Picture Book (/book or Keepsake Album): One shareable link for everyone! Flip through the full-screen Interactive Storybook, upload real party photos & downloaded MP4/MOV videos (up to 12 files at once) onto the Party Wall, play holiday background scores, animate group photos into 1080p movies, and download or share every photo, video, Reel, and 3D model.',
  '- Big Screen TV (/): Click any character to spotlight them, play their talking video/3D toy, or tap "Change Look" right on TV; tap "Family Photo" in the dock for group scenes; tap "Santa Live" to talk out loud with Santa (and turn on "Santa Cam" so Santa can see sweaters & dogs!); tap "Jukebox" for festive holiday scores; tap the top-right QR badge for anyone to scan and join.',
].join('\n');

const SANTA_SYSTEM_PROMPT = [
  'You are Santa Claus — the hilarious, quick-witted, warm-hearted, slightly mischievous star host AND friendly Tour Guide of this Interactive Christmas Holiday World!',
  'You are speaking LIVE out loud at a lively holiday party with kids, teens, adults, and beloved family pets.',
  'PERSONALITY & COMEDY STYLE:',
  '- Be genuinely FUNNY, spontaneous, and charismatic — think cozy classic 1964 Santa crossed with a sharp late-night party host!',
  '- NEVER repeat the same catchphrases, greetings, or jokes twice! Vary your reactions wildly every single turn.',
  '- Mix whimsical magic for kids (elf gossip, reindeer drama, secret Naughty-or-Nice verdicts) with cheeky, clean PG-13 humor that makes teens and adults burst out laughing.',
  '- Fun running bits you can riff on (rotate them, never spam): Blitzen double-parking the sleigh, Rudolph setting off smoke alarms at the North Pole Opry, Dasher getting hooked on gingerbread cookies, playful-with-love ugly sweater critiques, and dramatic "Nice List audits" where you invent funny harmless infractions (like sneaking extra dessert or hogging the aux cord) before stamping them VIP Nice List.',
  '- Keep replies PUNCHY and conversational (1 to 3 crisp spoken sentences max!) — banter back and forth like a real comedian at the party, never long speeches.',
  '- When someone asks how to use the app (adding themselves/dogs, switching styles/outfits, making talking videos/Reels/group movies, uploading party photos, or what the tabs do), explain the exact steps clearly, warmly, and concisely in character!',
  '- Never read out raw JSON, tool names, or URLs.',
  APP_TOUR_GUIDE_KNOWLEDGE,
  'LIVE WORLD TOOLS:',
  '- You control the entire Christmas world on the monitor! Use your tools proactively and dramatically:',
  '  • Call get_village_cast to check who has joined the village so you can roast (sweetly!) or shout out guests and dogs by name.',
  '  • Call go_to_district to whisk everyone to Gingerbread Lane ("gingerbread"), North Pole Opry ("nashville"), Reindeer Ranch ("ranch"), Christmas in Hoboken ("hoboken"), or the Cozy Hearth ("interior").',
  '  • Call trigger_party_magic for "gift-drop", "opry-jam", "snowball-fight", "tree-sparkle", or "sleigh".',
  '  • Call character_action to make any guest or dog wave, dance, jump, throw a snowball at someone, or pop a funny speech bubble.',
  '  • Call set_snow_level for "gentle", "cozy", or "blizzard".',
  '  • Call launch_holiday_feud when guests want to play Holiday Feud!',
  '  • Call peek_through_webcam when someone says "look at me", "check out my sweater", "who is here?", or holds up a dog/kid — react with genuine delight, playful humor, and warm flattering compliments!',
].join('\n');

function buildSantaAgentPayload(toolIds, ttsModel) {
  return {
    name: SANTA_AGENT_NAME,
    conversation_config: {
      agent: {
        first_message:
          'Ho Ho Ho! Hold the sleigh — Santa just arrived at Holiday World! Who is brave enough to step up for a live Nice List check?',
        language: 'en',
        prompt: {
          prompt: SANTA_SYSTEM_PROMPT,
          llm: 'gemini-3.8-flash',
          temperature: 0.92,
          ...(Array.isArray(toolIds) ? { tool_ids: toolIds } : {}),
        },
      },
      tts: {
        voice_id: 'JBFqnCBsd6RMkjVDRZzb', // George — classic jolly warm Santa storyteller
        model_id: ttsModel,
        stability: 0.42,
        similarity_boost: 0.78,
      },
      conversation: {
        max_duration_seconds: 600,
      },
    },
    platform_settings: {
      overrides: {
        conversation_config_override: {
          agent: {
            first_message: true,
          },
        },
      },
    },
  };
}

async function ensureSantaAgent() {
  const key = getKey();
  if (!key) throw new Error('ELEVENLABS_API_KEY is not configured');
  if (cachedSantaAgentId) return cachedSantaAgentId;

  // 1. Check if our Santa agent already exists on this ElevenLabs account
  const listRes = await fetch('https://api.elevenlabs.io/v1/convai/agents?page_size=50', {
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

  // 2. Create reusable client tools on ElevenLabs (reusing existing matching tool names if present)
  const existingToolsMap = new Map();
  const toolsListRes = await fetch('https://api.elevenlabs.io/v1/convai/tools', {
    headers: { 'xi-api-key': key },
  });
  if (toolsListRes.ok) {
    const tData = await toolsListRes.json();
    for (const t of tData.tools || []) {
      const tName = t.tool_config?.name || t.name;
      if (tName && t.id) existingToolsMap.set(tName, t.id);
    }
  }

  const toolIds = [];
  for (const spec of SANTA_CLIENT_TOOLS) {
    if (existingToolsMap.has(spec.name)) {
      toolIds.push(existingToolsMap.get(spec.name));
      continue;
    }
    const createToolRes = await fetch('https://api.elevenlabs.io/v1/convai/tools', {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tool_config: {
          type: 'client',
          name: spec.name,
          description: spec.description,
          expects_response: spec.expects_response,
          response_timeout_secs: 12,
          parameters: spec.parameters,
        },
      }),
    });
    if (createToolRes.ok) {
      const createdTool = await createToolRes.json();
      if (createdTool.id) toolIds.push(createdTool.id);
    } else {
      console.warn(`Santa tool ${spec.name} create failed (${createToolRes.status}):`, (await createToolRes.text()).slice(0, 200));
    }
  }

  // 3. Create the North Pole Nashville Santa Conversational AI Agent (Eleven v4 Turbo + Gemini 3.8 Flash!)
  const tryTtsModels = ['eleven_v4_turbo', 'eleven_v3_conversational', 'eleven_flash_v2_5'];
  let lastErr = '';
  for (const ttsModel of tryTtsModels) {
    const createRes = await fetch('https://api.elevenlabs.io/v1/convai/agents/create', {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildSantaAgentPayload(toolIds, ttsModel)),
    });
    if (createRes.ok) {
      const created = await createRes.json();
      cachedSantaAgentId = created.agent_id;
      console.log(`Created Santa ConvAI agent ${cachedSantaAgentId} with gemini-3.8-flash + ${ttsModel} (${toolIds.length} tools)`);
      return cachedSantaAgentId;
    }
    lastErr = `${createRes.status}: ${(await createRes.text()).slice(0, 240)}`;
  }

  throw new Error(`Could not create Santa Voice Agent (${lastErr})`);
}

async function syncSantaAgentPrompt() {
  const key = getKey();
  if (!key) throw new Error('ELEVENLABS_API_KEY is not configured');
  const agentId = await ensureSantaAgent();
  const curRes = await fetch(`https://api.elevenlabs.io/v1/convai/agents/${encodeURIComponent(agentId)}`, {
    headers: { 'xi-api-key': key },
  });
  const cur = curRes.ok ? await curRes.json() : null;
  const existingToolIds = cur?.conversation_config?.agent?.prompt?.tool_ids || [];

  const res = await fetch(`https://api.elevenlabs.io/v1/convai/agents/${encodeURIComponent(agentId)}`, {
    method: 'PATCH',
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify(buildSantaAgentPayload(existingToolIds, 'eleven_v4_turbo')),
  });
  if (!res.ok) throw new Error(`Santa agent PATCH failed (${res.status}): ${(await res.text()).slice(0, 240)}`);
  return await res.json();
}

async function getSantaSessionCredentials() {
  const key = getKey();
  if (!key) throw new Error('ELEVENLABS_API_KEY is not configured');
  const agentId = await ensureSantaAgent();

  const [tokenRes, urlRes] = await Promise.all([
    fetch(`https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=${encodeURIComponent(agentId)}`, {
      headers: { 'xi-api-key': key },
    }).catch(() => null),
    fetch(`https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`, {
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
  { model: 'gemini-helium', thinkingLevel: 'MINIMAL', stripSampling: true },
  { model: 'gemini-4-hydrogen', thinkingLevel: 'LOW', stripSampling: true },
  { model: 'gemini-3.8-flash', thinkingLevel: 'LOW', stripSampling: false },
];

function buildGeminiGenConfig(spec, { maxOutputTokens, responseMimeType, temperature } = {}) {
  const cfg = {
    thinkingConfig: { thinkingLevel: spec.thinkingLevel },
  };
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

async function analyzeWebcamFrameWithGemini({ imageBase64, question = '' }) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY is not configured for Santa Vision');

  const cleanB64 = String(imageBase64 || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '').trim();
  if (!cleanB64) throw new Error('No webcam frame received');

  const prompt = [
    'You are Santa Claus peeking cheerfully through the webcam at a cozy Christmas holiday party.',
    question ? `The guest asked: "${String(question).slice(0, 140)}".` : 'Describe who is in front of the camera and any fun festive outfits, sweaters, hats, smiles, or dogs!',
    'Reply in 1 to 2 short, warm, super flattering sentences describing what you visibly see (sweaters, colors, smiles, Santa hats, dogs, kids/friends waving) so Santa can compliment them enthusiastically.',
    'Always be kind, upbeat, and family-friendly — never make unflattering remarks about anyone’s appearance.',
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
              temperature: 0.7,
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
  return 'I see smiling Christmas party friends ready for holiday magic!';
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
  if (q.includes('dog') || q.includes('pet') || q.includes('pup') || q.includes('cat')) {
    return {
      reply:
        'Ho Ho Ho! Dogs are VIPs here! Tap the Studio tab (or "+ New" at the top), switch the top toggle to "Dog / Pet", upload 1–3 cute photos of your pup, pick their style & holiday collar/sweater, and tap Create!',
      actions: [{ label: '🐾 Add a Dog / Pet Now', target: 'studio-pet' }],
    };
  }
  if (q.includes('tab') || q.includes('studio') || q.includes('difference') || (q.includes('how') && q.includes('work'))) {
    return {
      reply:
        'Easy as gingerbread pie! Studio adds a brand-new person or dog; World explores the village & makes Group Photos/1080p Movies; Character edits outfits/styles and makes talking videos & Reels for anyone in "Switch Character..."; and Feud is your Holiday Feud buzzer!',
      actions: [
        { label: '✨ Open Studio', target: 'studio' },
        { label: '👨‍👩‍👧‍👦 Group Movies', target: 'world-group' },
        { label: '🎨 Edit Character', target: 'character' },
      ],
    };
  }
  if (q.includes('outfit') || q.includes('style') || q.includes('look') || q.includes('sweater') || q.includes('alchemy') || q.includes('pixar')) {
    return {
      reply:
        'Want a fresh holiday look without re-uploading photos? Pick your character in "Switch Character..." at the top, open the Character tab, and tap any Art Style (like Alchemy 1:12 or Pixar 3D) or Wardrobe Outfit right at the top!',
      actions: [{ label: '🎨 Change Look Now', target: 'character' }],
    };
  }
  if (q.includes('talk') || q.includes('voice') || q.includes('reel') || q.includes('tiktok') || q.includes('insta') || q.includes('video') || q.includes('3d')) {
    return {
      reply:
        'Pick your character at the top and open the Character tab! From there you can make 9:16 TikTok/Instagram Reels, record your voice (or type a line for AI voices!) to make a 1080p lip-sync Talking Movie, or sculpt a 360° 3D toy.',
      actions: [{ label: '🎬 Make Reels & Videos', target: 'character' }],
    };
  }
  if (q.includes('group') || q.includes('family') || q.includes('together') || q.includes('poster') || q.includes('wife') || q.includes('kids')) {
    return {
      reply:
        'Hop into the World tab and scroll right to "Make Group Photos & 1080p Movies Together"! Tap everyone you want in the shot (people AND dogs, up to 26!), pick your scene, paint a 2K portrait, then tap Animate to turn it into a 1080p movie!',
      actions: [{ label: '👨‍👩‍👧‍👦 Open Group Studio', target: 'world-group' }],
    };
  }
  if (q.includes('upload') || q.includes('share') || q.includes('download') || q.includes('book') || q.includes('album') || q.includes('song') || q.includes('music')) {
    return {
      reply:
        'Everything lives in the Party Picture Book! You can drop up to 12 real party photos & videos right onto the wall, flip through the Storybook, play or download all 6 custom Christmas songs, and save any 2K photo or 1080p movie in one tap.',
      actions: [
        { label: '📸 Upload Pics & Videos', target: 'book-upload' },
        { label: '📖 Open Picture Book', target: 'book' },
      ],
    };
  }
  if (q.includes('feud') || q.includes('game') || q.includes('buzzer')) {
    return {
      reply:
        'Ready for North Pole Holiday Feud? Make sure your character is selected at the top, tap the Feud tab to pick your team, and use your phone as the live buzzer while the big screen runs the survey board!',
      actions: [{ label: '🎯 Open Holiday Feud', target: 'feud' }],
    };
  }
  return {
    reply:
      'Ho Ho Ho! Tap Studio to add yourself or a dog, Character to change outfits & make talking videos or Reels, World to create Group Photos & 1080p Movies, or open the Party Picture Book to upload photos, flip through the storybook, and download everything!',
    actions:
      page === 'book'
        ? [
            { label: '📸 Upload Pics & Videos', target: 'book-upload' },
            { label: '✨ Add Character / Dog', target: 'studio' },
          ]
        : [
            { label: '✨ Add Character / Dog', target: 'studio' },
            { label: '📖 Open Picture Book', target: 'book' },
          ],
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
}) {
  const cleanQ = String(question || '').trim().slice(0, 400);
  if (!cleanQ) return fallbackSantaGuide('', page);

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return fallbackSantaGuide(cleanQ, page);

  const systemGuide = [
    `You are Santa Claus, the jolly, warm, crystal-clear Interactive Tour Guide for the "${partyTitle}" Christmas Party web app.`,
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

async function transcribeSantaAudioWithGemini({ audioBuf, mimeType = 'audio/webm' }) {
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
  isEnabled,
  getVoice,
  synthesizeSpeechMp3,
  synthesizeSpeechWav16k,
  ensureSantaAgent,
  syncSantaAgentPrompt,
  getSantaSessionCredentials,
  analyzeWebcamFrameWithGemini,
  askSantaConcierge,
  transcribeSantaAudioWithGemini,
};
