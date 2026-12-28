const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { getOutfit, getHat } = require('./catalog');
const { removeMagentaBackground } = require('./chroma');

// Optional runtime overrides (e.g. if host configures an API key live in-app)
const runtimeKeys = {
  gemini: process.env.GEMINI_API_KEY || '',
  openai: process.env.OPENAI_API_KEY || '',
};

function getAiStatus() {
  if (runtimeKeys.gemini) return { enabled: true, provider: 'gemini' };
  if (runtimeKeys.openai) return { enabled: true, provider: 'openai' };
  return { enabled: false, provider: null };
}

function setRuntimeApiKey(provider, key) {
  const clean = typeof key === 'string' ? key.trim() : '';
  if (provider === 'gemini') runtimeKeys.gemini = clean;
  if (provider === 'openai') runtimeKeys.openai = clean;
  return getAiStatus();
}

function buildMakeoverPrompt(outfitId, hatId, styleMix = 'mix') {
  const outfit = getOutfit(outfitId);
  const hat = getHat(hatId);

  const styleDesc =
    styleMix === 'frosty'
      ? 'classic 1969 Frosty the Snowman hand-painted storybook cel-animation holiday cartoon character with warm ink-and-gouache charm'
      : styleMix === 'rudolph'
        ? 'classic 1964 Rankin/Bass stop-motion miniature wool-felt and handcrafted clay puppet figurine like Rudolph the Red-Nosed Reindeer'
        : 'charming 1960s holiday TV special character blending 1964 Rankin/Bass stop-motion handcrafted wool-felt and clay puppet texture with warm 1969 Frosty the Snowman storybook cartoon charm';

  return [
    `Transform the child or person in this photo into an adorable full-body ${styleDesc}.`,
    `Faithfully keep their recognizable face, smile, hair color, hairstyle, skin tone, and joyful personality with rosy winter cheeks and expressive cartoon eyes.`,
    `They are standing cheerfully front-facing, smiling warmly with arms happily out, ${outfit.aiPrompt} ${hat.aiPrompt}.`,
    `Full body visible head-to-toe including boots/shoes.`,
    `Strictly isolated centered on a completely flat, solid uniform neon magenta #FF00FF background with zero gradients, zero ground, zero shadows, zero snow particles, zero props, zero text.`,
  ].join(' ');
}

async function generateWithGemini(imageBuffer, prompt) {
  const compliance = require('./compliance');
  if (!compliance.envBool('ENABLE_DIRECT_GEMINI_API', false)) {
    throw new Error('Direct Gemini API makeover is disabled by compliance policy (ENABLE_DIRECT_GEMINI_API=false).');
  }
  const apiKey = runtimeKeys.gemini;
  if (!apiKey) throw new Error('Missing GEMINI_API_KEY');

  const resized = await sharp(imageBuffer)
    .rotate()
    .resize({ width: 768, height: 768, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();

  const b64 = resized.toString('base64');
  const models = [
    process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image',
    'gemini-2.0-flash-exp-image-generation',
  ];

  let lastError = null;
  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { inlineData: { mimeType: 'image/jpeg', data: b64 } },
              { text: prompt },
            ],
          },
        ],
        generationConfig: {
          responseModalities: ['IMAGE', 'TEXT'],
        },
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      lastError = new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
      continue;
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find((p) => p.inlineData && p.inlineData.data);
    if (imgPart) {
      const rawBuf = Buffer.from(imgPart.inlineData.data, 'base64');
      // Chroma-key out the #FF00FF studio background into a clean transparent sprite
      return removeMagentaBackground(rawBuf, { maxDimension: 720, trimPadding: 10 });
    }
    lastError = new Error('Gemini returned no image in response');
  }

  throw lastError || new Error('Gemini image makeover failed');
}

async function generateWithOpenAI(imageBuffer, prompt) {
  const apiKey = runtimeKeys.openai;
  if (!apiKey) throw new Error('Missing OPENAI_API_KEY');

  const pngBuf = await sharp(imageBuffer)
    .rotate()
    .resize({ width: 768, height: 768, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();

  // OpenAI gpt-image-1 natively supports transparent backgrounds!
  const cleanPrompt = prompt.replace(
    /Strictly isolated centered on a completely flat, solid uniform neon magenta #FF00FF background.*/i,
    'Strictly isolated full-body character centered on a fully transparent background with zero ground, zero shadows, zero text.'
  );

  const form = new FormData();
  form.append('model', process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1');
  form.append('prompt', cleanPrompt);
  form.append('size', '1024x1024');
  form.append('background', 'transparent');
  form.append('quality', 'medium');
  form.append('image', new Blob([pngBuf], { type: 'image/png' }), 'kid.png');

  const res = await fetch('https://api.openai.com/v1/images/edits', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `OpenAI HTTP ${res.status}`);
  }

  const b64 = data?.data?.[0]?.b64_json;
  if (!b64) throw new Error('OpenAI returned no image');
  const rawBuf = Buffer.from(b64, 'base64');
  return sharp(rawBuf)
    .trim()
    .resize({ width: 720, height: 720, fit: 'inside', withoutEnlargement: true })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

async function createAiFigurine({ sourceFilePath, outfitId, hatId, styleMix = 'mix' }) {
  const status = getAiStatus();
  if (!status.enabled) {
    throw new Error('AI Magic Makeover is not connected yet — add a GEMINI_API_KEY or OPENAI_API_KEY in Host Settings or Railway Variables.');
  }

  if (!sourceFilePath || !fs.existsSync(sourceFilePath)) {
    throw new Error('Source photo not found for AI makeover');
  }

  const inputBuf = fs.readFileSync(sourceFilePath);
  const prompt = buildMakeoverPrompt(outfitId, hatId, styleMix);

  if (status.provider === 'gemini') {
    return generateWithGemini(inputBuf, prompt);
  }
  return generateWithOpenAI(inputBuf, prompt);
}

module.exports = {
  getAiStatus,
  setRuntimeApiKey,
  createAiFigurine,
};
