const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { fal } = require('@fal-ai/client');
const { getOutfit, getProp, getStyle, getReelVibe } = require('./catalog');

const runtimeKeys = {
  fal: process.env.FAL_KEY || '',
  gemini: process.env.GEMINI_API_KEY || '',
};

function syncFalConfig() {
  if (runtimeKeys.fal) {
    fal.config({ credentials: runtimeKeys.fal });
  }
}
syncFalConfig();

function getEngineStatus() {
  return {
    ready: Boolean(runtimeKeys.fal || runtimeKeys.gemini),
    falEnabled: Boolean(runtimeKeys.fal),
    geminiEnabled: Boolean(runtimeKeys.gemini),
    supportsVideo: Boolean(runtimeKeys.fal),
    supportsLipSync: Boolean(runtimeKeys.fal),
    supportsSocialReels: Boolean(runtimeKeys.fal),
    supports3d: Boolean(runtimeKeys.fal),
    supportsExpandWorld: Boolean(runtimeKeys.fal),
    supportsGroupPoster: Boolean(runtimeKeys.fal),
    modelName: runtimeKeys.fal ? 'Nano Banana 3 + fal.ai' : runtimeKeys.gemini ? 'Gemini Nano Banana 3' : null,
  };
}

function setRuntimeKey(provider, key) {
  const clean = typeof key === 'string' ? key.trim() : '';
  if (provider === 'fal') {
    runtimeKeys.fal = clean;
    syncFalConfig();
  } else if (provider === 'gemini') {
    runtimeKeys.gemini = clean;
  }
  return getEngineStatus();
}

let cachedGridUrl = null;
async function getAlignmentGridUrl() {
  if (cachedGridUrl) return cachedGridUrl;
  const gridSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">
    <rect width="1024" height="1024" fill="none"/>
    <line x1="512" y1="0" x2="512" y2="1024" stroke="#888888" stroke-width="4"/>
    <line x1="0" y1="512" x2="1024" y2="512" stroke="#888888" stroke-width="4"/>
  </svg>`;
  const gridBuf = await sharp(Buffer.from(gridSvg)).png().toBuffer();
  cachedGridUrl = await fal.storage.upload(new Blob([gridBuf], { type: 'image/png' }));
  return cachedGridUrl;
}

async function uploadBufferToFal(buf, mimeType = 'image/png') {
  syncFalConfig();
  return fal.storage.upload(new Blob([buf], { type: mimeType }));
}

async function fetchBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

async function normalizeTransparentSprite(pngBuf, targetW = 640, targetH = 820) {
  const trimmed = await sharp(pngBuf)
    .ensureAlpha()
    .trim({ threshold: 16 })
    .resize({
      width: Math.round(targetW * 0.9),
      height: Math.round(targetH * 0.92),
      fit: 'inside',
      withoutEnlargement: false,
    })
    .png()
    .toBuffer({ resolveWithObject: true });

  const left = Math.max(0, Math.round((targetW - trimmed.info.width) / 2));
  const top = Math.max(0, targetH - trimmed.info.height - 14);

  return sharp({
    create: {
      width: targetW,
      height: targetH,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: trimmed.data, left, top }])
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer();
}

function makeContactShadowSvg(width, height) {
  const rx = Math.round(width * 0.42);
  const ry = Math.round(height * 0.42);
  const cx = Math.round(width / 2);
  const cy = Math.round(height / 2);
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <defs>
        <radialGradient id="s" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="rgba(12,8,6,0.52)" />
          <stop offset="55%" stop-color="rgba(12,8,6,0.24)" />
          <stop offset="100%" stop-color="rgba(12,8,6,0)" />
        </radialGradient>
      </defs>
      <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#s)" />
    </svg>`
  );
}

async function composeCharacterOnBackdrop(heroPngBuf, backdropPath, subjectType = 'person') {
  const width = 1920;
  const height = 1080;
  const bg = await sharp(backdropPath)
    .resize(width, height, { fit: 'cover' })
    .blur(4)
    .modulate({ brightness: 0.9 })
    .toBuffer();

  const charResized = await sharp(heroPngBuf)
    .ensureAlpha()
    .trim({ threshold: 16 })
    .resize({
      width: subjectType === 'pet' ? 840 : 780,
      height: subjectType === 'pet' ? 840 : 940,
      fit: 'inside',
    })
    .png()
    .toBuffer({ resolveWithObject: true });

  const left = Math.round((width - charResized.info.width) / 2);
  const top = Math.max(32, height - charResized.info.height - 44);
  const shadowW = Math.round(charResized.info.width * 0.78);
  const shadowH = 54;
  const shadowBuf = makeContactShadowSvg(shadowW, shadowH);

  return sharp(bg)
    .composite([
      { input: shadowBuf, left: Math.round((width - shadowW) / 2), top: Math.min(height - shadowH, top + charResized.info.height - 28) },
      { input: charResized.data, left, top },
    ])
    .jpeg({ quality: 94 })
    .toBuffer();
}

async function composeVerticalReelFrame(heroPngBuf, backdropPath, subjectType = 'person') {
  const width = 1080;
  const height = 1920;
  const bg = await sharp(backdropPath)
    .resize(width, height, { fit: 'cover', position: 'center' })
    .blur(3)
    .modulate({ brightness: 0.92 })
    .toBuffer();

  const charResized = await sharp(heroPngBuf)
    .ensureAlpha()
    .trim({ threshold: 16 })
    .resize({
      width: subjectType === 'pet' ? 860 : 840,
      height: subjectType === 'pet' ? 1080 : 1260,
      fit: 'inside',
    })
    .png()
    .toBuffer({ resolveWithObject: true });

  const left = Math.round((width - charResized.info.width) / 2);
  const top = Math.max(300, height - charResized.info.height - 285);
  const shadowW = Math.round(charResized.info.width * 0.78);
  const shadowH = 62;
  const shadowBuf = makeContactShadowSvg(shadowW, shadowH);

  return sharp(bg)
    .composite([
      { input: shadowBuf, left: Math.round((width - shadowW) / 2), top: top + charResized.info.height - 30 },
      { input: charResized.data, left, top },
    ])
    .jpeg({ quality: 94 })
    .toBuffer();
}

const FLATTERING_PERSON_GLOW =
  'Always give the person an irresistibly flattering, radiant best-day holiday glow: warm studio key lighting, rested bright sparkling eyes, neat flattering hair, genuine joyful smile, and smooth pleasant storybook shading — NEVER harsh shadows, tired angles, blemishes, or unflattering caricature.';

const FLATTERING_PET_GLOW =
  'Always make the pet look irresistibly adorable, bright-eyed, happy, and photogenic with warm flattering holiday lighting and crisp charming coat details.';

/**
 * 1. Forge Master Character in any of the 7 Holiday Art Styles!
 */
async function forgeHeroCharacter({
  refPhotoBuffers,
  baseHeroBuf = null,
  subjectType = 'person',
  outfitId = 'ugly-sweater',
  propId = 'auto',
  styleId = 'mix',
  customNotes = '',
}) {
  if (!runtimeKeys.fal) throw new Error('FAL_KEY is required to sculpt Nano Banana 3 characters.');
  syncFalConfig();

  const outfit = getOutfit(outfitId, subjectType);
  const prop = getProp(propId, subjectType);
  const style = getStyle(styleId);
  const isWoodcraft = style.id === 'artisan-woodcraft';
  const styleDesc = subjectType === 'pet' ? style.petPrompt || style.prompt : style.personPrompt || style.prompt;

  const refUrls = [];
  for (const rawBuf of (refPhotoBuffers || []).slice(0, 3)) {
    const cleanJpg = await sharp(rawBuf)
      .rotate()
      .resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 92 })
      .toBuffer();
    refUrls.push(await uploadBufferToFal(cleanJpg, 'image/jpeg'));
  }

  if (baseHeroBuf) {
    refUrls.push(await uploadBufferToFal(baseHeroBuf, 'image/png'));
  }

  const propClause = prop.prompt ? `, and ${prop.prompt}` : '';
  const extraClause = customNotes ? ` Additional fun personal touch: ${customNotes}.` : '';
  const proportionHint = isWoodcraft
    ? 'Natural balanced miniature figurine proportions (NOT oversized bobblehead).'
    : 'Full body visible from head to boots/shoes, charming balanced proportions.';

  let prompt = '';
  if (subjectType === 'pet') {
    prompt = baseHeroBuf
      ? [
          `Re-dress the exact same adorable pet character shown in the last reference image, rendered in this exact art style: ${styleDesc} (preserving its EXACT breed, coat colors, markings, ear shape, snout, eyes, and cute joyful expression from the photo reference) into a brand new holiday outfit:`,
          `${outfit.prompt}${propClause}.${extraClause}`,
          FLATTERING_PET_GLOW,
          `Full body visible head-to-paws, sitting or standing cheerfully front-facing looking happily toward the camera.`,
          `Clean native transparent background, zero floor, zero shadows, zero text, zero borders.`,
        ].join(' ')
      : [
          `Transform the beloved dog or pet in the reference photo(s) into an irresistibly cute full-body character in this exact art style: ${styleDesc}.`,
          `Faithfully preserve its EXACT breed, coat colors, markings, ear shape, snout, tail, and joyful personality.`,
          FLATTERING_PET_GLOW,
          `Full body visible head-to-paws sitting or standing happily front-facing, ${outfit.prompt}${propClause}.${extraClause}`,
          `Clean native transparent background, zero floor, zero ground shadows, zero text, zero borders.`,
        ].join(' ');
  } else {
    prompt = baseHeroBuf
      ? [
          `Re-dress the exact same holiday character shown in the last reference image, rendered in this exact art style: ${styleDesc} (preserving their EXACT recognizable facial likeness from the photo reference, hair, eyes, warm smile, and proportions) into a brand new holiday outfit:`,
          `${outfit.prompt}${propClause}.${extraClause}`,
          FLATTERING_PERSON_GLOW,
          `Full body visible head-to-toe including boots or shoes, fully dressed, standing cheerfully front-facing in a warm joyful holiday pose.`,
          `Clean native transparent background, zero floor, zero shadows, zero text, zero borders.`,
        ].join(' ')
      : [
          `Transform the person in the reference photo(s) into an adorable, iconic full-body character in this exact art style: ${styleDesc}.`,
          `Faithfully preserve their recognizable facial likeness, hair color, hairstyle, glasses if worn, and warm joyful personality.`,
          FLATTERING_PERSON_GLOW,
          `They are fully dressed standing cheerfully front-facing head-to-toe, ${outfit.prompt}${propClause}.${extraClause}`,
          proportionHint,
          `Clean native transparent background, zero floor, zero ground shadows, zero text, zero borders.`,
        ].join(' ');
  }

  const res = await fal.subscribe('google/nano-banana-3/edit', {
    input: {
      prompt,
      image_urls: refUrls,
      background: 'transparent',
      output_format: 'png',
      aspect_ratio: subjectType === 'pet' ? '1:1' : '3:4',
      resolution: '2K',
      thinking_level: isWoodcraft ? 'medium' : 'minimal',
    },
  });

  const url = res?.data?.images?.[0]?.url;
  if (!url) throw new Error('Nano Banana 3 returned no character image');
  const rawPng = await fetchBuffer(url);
  const normalizedPng = await normalizeTransparentSprite(rawPng, 1024, subjectType === 'pet' ? 1080 : 1320);
  return { rawPng, normalizedPng, falUrl: url };
}

/**
 * 2. Forge 2x2 Transparent 4-Pose Action Sheet (Person OR Pet, matches any of the 7 Art Styles!)
 */
async function forgeActionSpriteSheet({ heroBuffer, heroFalUrl = null, subjectType = 'person', styleId = 'mix' }) {
  if (!runtimeKeys.fal) throw new Error('FAL_KEY is required for action sprite sheets');
  syncFalConfig();

  const heroUrl = heroFalUrl || (await uploadBufferToFal(heroBuffer, 'image/png'));
  const gridUrl = await getAlignmentGridUrl();
  const style = getStyle(styleId);
  const isWoodcraft = style.id === 'artisan-woodcraft';
  const styleDesc = subjectType === 'pet' ? style.petPrompt || style.prompt : style.personPrompt || style.prompt;

  const poseInstructions =
    subjectType === 'pet'
      ? [
          `TOP-LEFT: alert attentive sitting/standing portrait pose facing front;`,
          `TOP-RIGHT: friendly greeting pose lifting one front paw gently to wave hello with slight inquisitive head tilt;`,
          `BOTTOM-LEFT: playful joyful holiday bounce shifting weight eagerly with wagging tail;`,
          `BOTTOM-RIGHT: playful snowball catch pose reaching a paw toward a small wool-felted white snowball.`,
        ].join(' ')
      : isWoodcraft
        ? [
            `TOP-LEFT: relaxed poised front-facing portrait stance with warm smile;`,
            `TOP-RIGHT: warm friendly greeting raising one hand gracefully in a welcoming wave;`,
            `BOTTOM-LEFT: lively rhythmic holiday step with natural weight shift and joyful smile;`,
            `BOTTOM-RIGHT: playful winter pose holding a small wool-felted snowball ready to toss.`,
          ].join(' ')
        : [
            `TOP-LEFT: cheerful smiling idle pose facing front;`,
            `TOP-RIGHT: big joyful greeting wave hello with right arm raised high and wide smile;`,
            `BOTTOM-LEFT: exuberant holiday dance boogie with knees bent, feet stepping, and festive energy;`,
            `BOTTOM-RIGHT: playful snowball-fight pose raising a snowy white snowball high ready to toss with a cheeky grin.`,
          ].join(' ');

  const prompt = [
    `Using the EXACT same ${subjectType === 'pet' ? 'pet character' : 'character'} from the first image rendered in ${styleDesc} (identical face, proportions, fur/hair, woven outfit, colors, and accessories) and the 2x2 cell alignment layout from the second image (REMOVE all grid lines completely in the output!),`,
    `create a clean 2x2 transparent 4-pose stop-motion action sheet where each full-body pose is neatly centered inside its own quadrant with matching height:`,
    poseInstructions,
    `Zero grid lines, zero text labels, zero ground shadows, clean native transparent background.`,
  ].filter(Boolean).join(' ');

  const res = await fal.subscribe('google/nano-banana-3/edit', {
    input: {
      prompt,
      image_urls: [heroUrl, gridUrl],
      background: 'transparent',
      output_format: 'png',
      aspect_ratio: '1:1',
      resolution: '2K',
      thinking_level: 'minimal',
    },
  });

  const sheetUrl = res?.data?.images?.[0]?.url;
  if (!sheetUrl) throw new Error('Nano Banana 3 returned no sprite sheet');

  const sheetBuf = await fetchBuffer(sheetUrl);
  const meta = await sharp(sheetBuf).metadata();
  const halfW = Math.floor(meta.width / 2);
  const halfH = Math.floor(meta.height / 2);
  const inset = 10;

  const quadrants = [
    { key: 'idle', left: inset, top: inset, width: halfW - inset * 2, height: halfH - inset * 2 },
    { key: 'wave', left: halfW + inset, top: inset, width: halfW - inset * 2, height: halfH - inset * 2 },
    { key: 'dance', left: inset, top: halfH + inset, width: halfW - inset * 2, height: halfH - inset * 2 },
    { key: 'snowball', left: halfW + inset, top: halfH + inset, width: halfW - inset * 2, height: halfH - inset * 2 },
  ];

  const targetH = subjectType === 'pet' ? 960 : 1150;
  const frames = {};
  for (const q of quadrants) {
    const cropped = await sharp(sheetBuf)
      .extract({ left: q.left, top: q.top, width: q.width, height: q.height })
      .png()
      .toBuffer();
    frames[q.key] = await normalizeTransparentSprite(cropped, 900, targetH);
  }

  return { sheetBuf, frames };
}

/**
 * 3. Forge 5-Second Living Holiday Movie WITH SOUND (MiniMax H3 Max Image-to-Video, 1080p 16:9 TV)
 */
async function forgeLivingVideo({
  heroBuffer,
  subjectType = 'person',
  styleId = 'mix',
  districtName = 'Gingerbread Lane',
  outfitId = 'ugly-sweater',
}) {
  if (!runtimeKeys.fal) throw new Error('FAL_KEY is required for Living Holiday Video');
  syncFalConfig();

  const isWoodcraft = styleId === 'artisan-woodcraft';
  const bgFile = isWoodcraft ? 'interior.jpg' : 'nashville.jpg';
  const bgPath = path.join(__dirname, '..', 'public', 'assets', 'scenes', bgFile);
  const composedStart = await composeCharacterOnBackdrop(heroBuffer, bgPath, subjectType);
  const startUrl = await uploadBufferToFal(composedStart, 'image/jpeg');

  const outfit = getOutfit(outfitId, subjectType);
  const style = getStyle(styleId);
  const cue = style.videoStyleCue || '1964 Rankin/Bass stop-motion Christmas special';

  const prompt =
    subjectType === 'pet'
      ? `Charming ${cue} shot in ${districtName}: this adorable holiday pet (${outfit.name}) comes alive — tilting its head cutely, wagging its tail happily, doing a joyful little paw wave and playful holiday bark/bounce as gentle snowflakes drift down and warm golden C9 Christmas bulbs twinkle behind it. Cozy synchronized soundtrack of happy puppy woofs, jingling sleigh bells, and warm acoustic holiday music.`
      : `Charming ${cue} shot in ${districtName}: this radiant holiday character (${outfit.name}) comes alive — smiling warmly, blinking their sparkling eyes, happily waving to the camera, doing a cheerful little holiday dance bounce as gentle snowflakes drift down and warm golden C9 Christmas bulbs twinkle behind them. Cozy synchronized soundtrack of cheerful jingling sleigh bells, soft warm acoustic holiday guitar chime, and joyful holiday cheer.`;

  const res = await fal.subscribe('minimax/h3-max/image-to-video', {
    input: {
      prompt,
      image_url: startUrl,
      duration: 5,
      resolution: '1080P',
    },
  });

  const videoUrl = res?.data?.video?.url;
  if (!videoUrl) throw new Error('MiniMax H3 Max returned no video');
  const mp4Buf = await fetchBuffer(videoUrl);
  return { mp4Buf, remoteUrl: videoUrl };
}

/**
 * 4. TALKING / BARKING LIP-SYNC with the guest's OWN REAL VOICE (1080p 16:9 TV)
 */
async function forgeTalkingVideo({ heroBuffer, audioBuffer, audioMime = 'audio/wav', subjectType = 'person', styleId = 'mix' }) {
  if (!runtimeKeys.fal) throw new Error('FAL_KEY is required for Talking Lip-Sync');
  syncFalConfig();

  const bgFile = styleId === 'artisan-woodcraft' ? 'interior.jpg' : 'nashville.jpg';
  const bgPath = path.join(__dirname, '..', 'public', 'assets', 'scenes', bgFile);
  const composedStart = await composeCharacterOnBackdrop(heroBuffer, bgPath, subjectType);
  const imgUrl = await uploadBufferToFal(composedStart, 'image/jpeg');
  const audioUrl = await uploadBufferToFal(audioBuffer, audioMime);

  const res = await fal.subscribe('minimax/h3-max/lip-sync/image-to-video', {
    input: {
      image_url: imgUrl,
      audio_url: audioUrl,
      resolution: '1080P',
      enable_transcription: subjectType !== 'pet',
    },
  });

  const videoUrl = res?.data?.video?.url;
  if (!videoUrl) throw new Error('MiniMax H3 Max Lip-Sync returned no video');
  const mp4Buf = await fetchBuffer(videoUrl);
  return { mp4Buf, duration: res?.data?.duration || 5 };
}

/**
 * 4B. NATIVE 9:16 1080P FULL HD VERTICAL TIKTOK / INSTAGRAM REELS / STORIES VIDEO STUDIO!
 */
async function forgeSocialReel({
  heroBuffer,
  subjectType = 'person',
  styleId = 'mix',
  outfitId = 'ugly-sweater',
  vibeId = 'nashville-dance',
  backdropPath = null,
  audioBuffer = null,
  audioMime = 'audio/wav',
}) {
  if (!runtimeKeys.fal) throw new Error('FAL_KEY is required for 9:16 Social Reels');
  syncFalConfig();

  const vibe = getReelVibe(vibeId);
  const style = getStyle(styleId);
  const outfit = getOutfit(outfitId, subjectType);

  const fallbackBgName = vibe.id === 'talking-story' && styleId === 'artisan-woodcraft'
    ? 'interior'
    : vibe.backdrop || 'nashville';
  const defaultBg = path.join(__dirname, '..', 'public', 'assets', 'scenes', `${fallbackBgName}.jpg`);
  const chosenBg = backdropPath && fs.existsSync(backdropPath) ? backdropPath : defaultBg;
  const verticalFrame = await composeVerticalReelFrame(heroBuffer, chosenBg, subjectType);
  const imgUrl = await uploadBufferToFal(verticalFrame, 'image/jpeg');

  if (vibe.id === 'talking-story') {
    if (!audioBuffer) {
      throw new Error('Record a quick 5-second voice greeting or dog bark first for a Talking / Barking Story Reel!');
    }
    const audioUrl = await uploadBufferToFal(audioBuffer, audioMime);
    const res = await fal.subscribe('minimax/h3-max/lip-sync/image-to-video', {
      input: {
        image_url: imgUrl,
        audio_url: audioUrl,
        resolution: '1080P',
        enable_transcription: subjectType !== 'pet',
      },
    });
    const videoUrl = res?.data?.video?.url;
    if (!videoUrl) throw new Error('MiniMax H3 Max returned no vertical talking reel');
    const mp4Buf = await fetchBuffer(videoUrl);
    return { mp4Buf, aspectRatio: '9:16', vibe };
  }

  const vibePrompt = subjectType === 'pet' ? vibe.petPrompt : vibe.personPrompt;
  const cue = style.videoStyleCue || 'festive holiday animated film';
  const prompt = `${cue} — ${vibePrompt} Keep the character's exact ${outfit.name} outfit and charming appearance consistent throughout the shot.`;

  const res = await fal.subscribe('minimax/h3-max/image-to-video', {
    input: {
      prompt,
      image_url: imgUrl,
      duration: 5,
      resolution: '1080P',
    },
  });

  const videoUrl = res?.data?.video?.url;
  if (!videoUrl) throw new Error('MiniMax H3 Max returned no vertical social reel');
  const mp4Buf = await fetchBuffer(videoUrl);
  return { mp4Buf, aspectRatio: '9:16', vibe };
}

/**
 * 5. Sculpt Detailed 360-Degree 3D Claymation Figurine (.glb) via Tripo3D P2
 */
async function forge3dModel({ heroBuffer }) {
  if (!runtimeKeys.fal) throw new Error('FAL_KEY is required for 3D Clay Figurines');
  syncFalConfig();

  const cleanWhite = await sharp({
    create: { width: 1280, height: 1280, channels: 4, background: { r: 245, g: 245, b: 245, alpha: 1 } },
  })
    .composite([
      {
        input: await sharp(heroBuffer)
          .ensureAlpha()
          .trim({ threshold: 16 })
          .resize({ width: 1100, height: 1100, fit: 'inside' })
          .png()
          .toBuffer(),
        gravity: 'center',
      },
    ])
    .png()
    .toBuffer();

  const imgUrl = await uploadBufferToFal(cleanWhite, 'image/png');
  const res = await fal.subscribe('tripo3d/p2/image-to-3d', {
    input: {
      image_url: imgUrl,
      texture_quality: 'detailed',
      pbr: true,
    },
  });

  const glbUrl = res?.data?.model_mesh?.url || res?.data?.model_urls?.glb?.url;
  if (!glbUrl) throw new Error('Tripo3D returned no GLB model');
  const glbBuf = await fetchBuffer(glbUrl);
  return { glbBuf, remoteUrl: glbUrl };
}

/**
 * 6. INFINITE EXPANDING WORLD: Forge a brand-new matching 1964 Rankin/Bass x 1969 Frosty
 *    16:9 panoramic holiday district stitched seamlessly onto the scrolling world!
 */
async function forgeCustomDistrict({ title, userPrompt }) {
  if (!runtimeKeys.fal) throw new Error('FAL_KEY is required to expand the world');
  syncFalConfig();

  const styleRefPath = path.join(__dirname, '..', 'public', 'assets', 'scenes', 'village.jpg');
  const refBuf = await sharp(styleRefPath).resize({ width: 1280 }).jpeg({ quality: 86 }).toBuffer();
  const refUrl = await uploadBufferToFal(refBuf, 'image/jpeg');

  const prompt = [
    `Using the EXACT same artistic style, color palette, 1969 Frosty the Snowman twilight indigo watercolor starry sky, warm tungsten lighting, horizon height, and 1964 Rankin/Bass tactile miniature felt-and-clay craft as this reference village scene, paint a BRAND-NEW connected Christmas village district depicting: "${title} — ${userPrompt || title}".`,
    `Keep the bottom 35% of the frame a wide, inviting, uncluttered snowy foreground courtyard/meadow at the exact same ground level as the reference scene so miniature characters can stand and walk cleanly across the snow.`,
    `Decorated with warm glowing vintage C9 holiday bulbs, dusted bottle-brush pine trees, and cozy snowdrifts.`,
    `Strictly NO people, NO animals, NO characters, NO watermark.`,
  ].join(' ');

  const res = await fal.subscribe('google/nano-banana-3/edit', {
    input: {
      prompt,
      image_urls: [refUrl],
      background: 'opaque',
      output_format: 'jpeg',
      aspect_ratio: '16:9',
      resolution: '2K',
      thinking_level: 'minimal',
    },
  });

  const url = res?.data?.images?.[0]?.url;
  if (!url) throw new Error('Nano Banana 3 returned no district scene');
  const rawBuf = await fetchBuffer(url);
  const jpgBuf = await sharp(rawBuf).resize({ width: 2560, withoutEnlargement: true }).jpeg({ quality: 92, mozjpeg: true }).toBuffer();
  return { jpgBuf };
}

/**
 * 7. AI FAMILY CHRISTMAS MOVIE POSTER: Compose ALL sculpted village characters (people + pets!)
 *    together into ONE cohesive 1960s Rankin/Bass Holiday Special group portrait / poster!
 */
async function packReferencePlate(items) {
  const cols = items.length;
  const cellW = cols === 2 ? 760 : 540;
  const cellH = 920;
  const pad = 28;
  const W = cols * cellW + (cols + 1) * pad;
  const H = cellH + pad * 2;
  const composites = [];
  for (let i = 0; i < cols; i++) {
    const resized = await sharp(items[i].buffer)
      .resize({ width: cellW, height: cellH, fit: 'contain', background: { r: 245, g: 245, b: 245, alpha: 1 } })
      .png()
      .toBuffer();
    composites.push({ input: resized, left: pad + i * (cellW + pad), top: pad });
  }
  return sharp({
    create: { width: W, height: H, channels: 4, background: { r: 245, g: 245, b: 245, alpha: 1 } },
  })
    .composite(composites)
    .jpeg({ quality: 92 })
    .toBuffer();
}

async function forgeGroupPoster({
  partyTitle,
  partySubtitle,
  characterEntries,
  backdropPath,
  scenePrompt = '',
  customTitle = '',
  hideText = false,
  styleMode = 'match',
}) {
  if (!runtimeKeys.fal) throw new Error('FAL_KEY is required for AI Family Christmas Scenes');
  syncFalConfig();

  // Nano Banana 3 supports up to 14 reference images (1 backdrop + 13 character slots).
  // For <= 13 characters, send 1 per image; for 14-26+ characters, pair 2 (or 3) cleanly per contact plate so ZERO guests are ever dropped!
  const imageUrls = [];
  const bgBuf = await sharp(backdropPath).resize({ width: 1600 }).jpeg({ quality: 90 }).toBuffer();
  imageUrls.push(await uploadBufferToFal(bgBuf, 'image/jpeg'));

  const selected = characterEntries.slice(0, 26);
  const rosterDesc = [];

  const describeChar = (item) => {
    const heightHint =
      item.char.subjectType === 'pet'
        ? 'pet/dog sitting happily right in front in the snow'
        : item.char.scale && item.char.scale < 0.96
          ? 'slightly shorter height'
          : 'full-height';
    return `${item.char.name} (${heightHint}, ${getOutfit(item.char.outfitId, item.char.subjectType).name})`;
  };

  if (selected.length <= 13) {
    for (let i = 0; i < selected.length; i++) {
      const item = selected[i];
      const cleanPng = await sharp(item.buffer).resize({ width: 960, height: 960, fit: 'inside' }).png().toBuffer();
      imageUrls.push(await uploadBufferToFal(cleanPng, 'image/png'));
      rosterDesc.push(`Image ${i + 2}: ${describeChar(item)}`);
    }
  } else {
    const perPlate = selected.length > 26 ? 3 : 2;
    const slots = perPlate === 2 ? ['LEFT', 'RIGHT'] : ['LEFT', 'CENTER', 'RIGHT'];
    let imgNum = 2;
    for (let i = 0; i < selected.length; i += perPlate) {
      const chunk = selected.slice(i, i + perPlate);
      if (chunk.length === 1) {
        const cleanPng = await sharp(chunk[0].buffer).resize({ width: 960, height: 960, fit: 'inside' }).png().toBuffer();
        imageUrls.push(await uploadBufferToFal(cleanPng, 'image/png'));
        rosterDesc.push(`Image ${imgNum}: ${describeChar(chunk[0])}`);
      } else {
        const plateBuf = await packReferencePlate(chunk);
        imageUrls.push(await uploadBufferToFal(plateBuf, 'image/jpeg'));
        const parts = chunk.map((it, idx) => `${slots[idx]}: ${describeChar(it)}`);
        rosterDesc.push(`Image ${imgNum} (${parts.join(' | ')})`);
      }
      imgNum++;
    }
  }

  const styleDirection =
    styleMode === 'woodcraft'
      ? 'Render EVERY character and the entire snowy holiday scene in unified, warm 1:12 handmade folk-art woodcarving & needle-felted miniature stop-motion macro photography — hand-painted carved wooden faces, cozy woven wool fabrics, warm hearth lantern glow, soft snowy bokeh depth of field.'
      : styleMode === 'pixar'
        ? 'Render EVERY character and the entire snowy holiday scene in unified, heartwarming Pixar/Disney 3D animated feature-film quality — lush subsurface lighting, twinkling golden bokeh Christmas bulbs, silky hair and fur, crisp snow, joyful expressive faces.'
        : styleMode === 'vintage'
          ? 'Create a nostalgic 1960s classic Christmas TV Special Holiday Movie Poster blending 1964 Rankin/Bass stop-motion felt-and-clay craft with 1969 Frosty the Snowman storybook magic.'
          : 'Create a seamless, cohesive, cinematic holiday movie still and heirloom family portrait that harmonizes all selected characters together in one physically believable lit environment — ZERO pasted cutout edges, shared golden tungsten holiday lighting, real contact shadows in the snow, and rich festive atmosphere.';

  const crowdLayout =
    selected.length >= 10
      ? `CRITICAL FULL-CAST RULE: There are EXACTLY ${selected.length} characters total. Arrange ALL ${selected.length} characters cleanly in a cozy, well-spaced two-row tiered holiday group portrait (taller adults in the back row, kids & shorter characters in the middle/front row, and all dogs sitting right in front in the snow) so EVERY SINGLE ONE of the ${selected.length} faces is 100% visible, unblocked, and accounted for — DO NOT omit or merge anyone!`
      : `Include ALL ${selected.length} characters clearly with every single face front-lit, smiling, and completely unblocked.`;

  const actionLine = scenePrompt
    ? `SCENE & ACTION (FOLLOW CAREFULLY): ${scenePrompt}.`
    : 'Arrange them naturally together in a warm, joyful holiday group pose — hugging, smiling warmly, laughing together, with kids and pets positioned adorably up front.';

  const resolvedTitle = String(customTitle || '').trim();
  const textLine =
    hideText || resolvedTitle.toLowerCase() === 'none'
      ? 'PURE FRAMELESS CINEMATIC ART: Include ZERO text, ZERO titles, ZERO watermarks, and ZERO borders anywhere in the image.'
      : resolvedTitle
        ? `At the top sky in warm vintage golden embossed holiday lettering, cleanly display ONLY the title: "${resolvedTitle}".`
        : `At the top sky in warm vintage golden embossed holiday lettering, cleanly display the title: "${partyTitle}" with smaller warm cream subtitle "${partySubtitle || 'Christmas 2026'}".`;

  const prompt = [
    styleDirection,
    `Set inside the glowing snowy holiday world from Image 1, include EVERY SINGLE ONE of these exact ${selected.length} characters (and do NOT invent extra strangers): ${rosterDesc.join('; ')}.`,
    crowdLayout,
    actionLine,
    'Faithfully preserve EVERY selected character’s exact recognizable face, hair/fur, outfit, gender, age, and likeness from their reference image, giving everyone their most flattering, radiant holiday smile.',
    textLine,
    'Gentle falling snow, warm glowing tungsten holiday lights, crisp 2K heirloom Christmas card quality.',
  ].join(' ');

  const res = await fal.subscribe('google/nano-banana-3/edit', {
    input: {
      prompt,
      image_urls: imageUrls,
      background: 'opaque',
      output_format: 'jpeg',
      aspect_ratio: '16:9',
      resolution: '2K',
      thinking_level: 'medium',
    },
  });

  const url = res?.data?.images?.[0]?.url;
  if (!url) throw new Error('Nano Banana 3 returned no group scene');
  const rawBuf = await fetchBuffer(url);
  const jpgBuf = await sharp(rawBuf).resize({ width: 2560, withoutEnlargement: true }).jpeg({ quality: 93, mozjpeg: true }).toBuffer();
  return { jpgBuf };
}

/**
 * AI FAMILY & GROUP 1080P LIVING CHRISTMAS MOVIE (MiniMax H3 Max!)
 * Brings any generated Family Group Scene / Portrait to life with everyone moving together + cozy sound!
 */
async function forgeGroupVideo({ posterBuffer, castNames = [], scenePrompt = '', districtName = 'North Pole Nashville' }) {
  if (!runtimeKeys.fal) throw new Error('FAL_KEY is required for 1080p Family Movies');
  syncFalConfig();

  const cleanStart = await sharp(posterBuffer)
    .resize({ width: 1920, height: 1080, fit: 'cover' })
    .jpeg({ quality: 92 })
    .toBuffer();
  const startUrl = await uploadBufferToFal(cleanStart, 'image/jpeg');

  const namesList = castNames.length ? castNames.join(', ') : 'the whole family';
  const motionHint = scenePrompt
    ? `Bring this exact scene (${scenePrompt}) to joyful life with natural smooth cinematic motion.`
    : 'Everyone comes warmly to life together — smiling, blinking, hugging, waving happily to the camera, kids giggling and dogs wagging their tails cheerfully.';

  const prompt = [
    `Heartwarming 1080p cinematic Christmas holiday movie clip featuring ${namesList} together in ${districtName}.`,
    motionHint,
    'Keep every single person’s and dog’s face, hair, and outfit 100% consistent with the opening frame. Soft snowflakes drift lazily through warm glowing golden Christmas lights with a gentle subtle camera push-in. Cozy synchronized soundtrack of joyful laughter, jingling sleigh bells, and warm acoustic Nashville Christmas holiday music.',
  ].join(' ');

  const res = await fal.subscribe('minimax/h3-max/image-to-video', {
    input: {
      prompt,
      image_url: startUrl,
      duration: 5,
      resolution: '1080P',
    },
  });

  const videoUrl = res?.data?.video?.url;
  if (!videoUrl) throw new Error('MiniMax H3 Max returned no family video');
  const mp4Buf = await fetchBuffer(videoUrl);
  return { mp4Buf, remoteUrl: videoUrl };
}

module.exports = {
  getEngineStatus,
  setRuntimeKey,
  forgeHeroCharacter,
  forgeActionSpriteSheet,
  forgeLivingVideo,
  forgeTalkingVideo,
  forgeSocialReel,
  forge3dModel,
  forgeCustomDistrict,
  forgeGroupPoster,
  forgeGroupVideo,
};
