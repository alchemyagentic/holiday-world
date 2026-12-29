const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

// ============================================================================
// Deterministic Character Height, Sprite Alpha-Bounds & Environmental Scale
// - Zero AI regeneration / $0 cost
// - Normalizes transparent PNG padding, foot contact line & headgear allowance
// - Calibrates realistic adult/child/pet relative heights & per-scene perspective
// ============================================================================

const STANDARD_ADULT_INCHES = 67; // 5'7" baseline reference adult

const PERSON_HEIGHT_PRESETS = [
  { id: 'toddler', label: 'Toddler (~3 ft)', approxInches: 36, group: 'child' },
  { id: 'child', label: 'Child (~4 ft)', approxInches: 48, group: 'child' },
  { id: 'preteen', label: 'Pre-Teen (~4 ft 9 in)', approxInches: 57, group: 'child' },
  { id: 'teen', label: 'Teen / Petite (~5 ft 3 in)', approxInches: 63, group: 'adult' },
  { id: 'typical_adult', label: 'Typical Adult (~5 ft 7 in)', approxInches: 67, group: 'adult' },
  { id: 'tall_adult', label: 'Tall Adult (~6 ft 1 in)', approxInches: 73, group: 'adult' },
];

const PET_SIZE_PRESETS = [
  { id: 'tiny', label: 'Tiny', desc: 'Teacup / Chihuahua / Toy', approxInches: 11 },
  { id: 'small', label: 'Small', desc: 'Dachshund / Pug / Frenchie / Cat', approxInches: 16 },
  { id: 'medium', label: 'Medium', desc: 'Beagle / Corgi / Doodle / Spaniel', approxInches: 23 },
  { id: 'large', label: 'Large', desc: 'Retriever / Lab / Shepherd / Husky', approxInches: 30 },
  { id: 'xlarge', label: 'Extra Large', desc: 'Bernese / Great Dane / Newfie', approxInches: 37 },
];

// Optional name-based height defaults (empty in open-source build; characters save explicit heightMeta)
const KNOWN_CHARACTER_HEIGHT_INCHES = {};

// Outfits / props that add vertical headgear above the person/pet's natural head crown
// so hats, antlers, and tall hair don't shrink the character's actual body height!
const HEADGEAR_OUTFIT_ALLOWANCE = {
  'nashville-cowboy': 0.11,
  snowman: 0.14,
  elf: 0.11,
  'pet-rudolph': 0.16,
  'pet-nashville': 0.12,
  'pet-santa': 0.13,
  'pet-elf': 0.12,
};

const HEADGEAR_PROP_ALLOWANCE = {
  'santa-hat': 0.12,
  rudolph: 0.16,
  'frosty-hat': 0.15,
  crown: 0.1,
  beanie: 0.08,
  'pet-antlers': 0.16,
  'pet-santa': 0.13,
};

// Per-scene environmental calibration profiles (outdoor districts + enterable interiors).
// adultFarPct / adultNearPct represent the visible BODY height of a standard 5'7" (67") adult
// as a fraction of viewport height at walkYMin (far) and walkYMax (near).
const SCENE_SCALE_PROFILES = {
  // Built-in outdoor districts
  gingerbread: {
    kind: 'outdoor',
    walkXMin: 8,
    walkXMax: 92,
    walkYMin: 69,
    walkYMax: 90,
    adultFarPct: 0.145,
    adultNearPct: 0.245,
    note: 'Calibrated to gingerbread cottage doorway and snowy courtyard lane',
  },
  nashville: {
    kind: 'outdoor',
    walkXMin: 10,
    walkXMax: 90,
    walkYMin: 72,
    walkYMax: 91,
    adultFarPct: 0.145,
    adultNearPct: 0.245,
    note: 'Calibrated to Opry marquee, wooden stage deck, and cobblestone Broadway',
  },
  ranch: {
    kind: 'outdoor',
    walkXMin: 10,
    walkXMax: 90,
    walkYMin: 72,
    walkYMax: 90,
    adultFarPct: 0.135,
    adultNearPct: 0.23,
    note: 'Calibrated to Reindeer Barn doors, sledding hill, and cocoa wagon',
  },
  workshop: {
    kind: 'outdoor',
    walkXMin: 10,
    walkXMax: 90,
    walkYMin: 74,
    walkYMax: 91,
    adultFarPct: 0.148,
    adultNearPct: 0.245,
    note: 'Calibrated to Santa Workshop entrance door and cobblestone front',
  },
  express: {
    kind: 'outdoor',
    walkXMin: 10,
    walkXMax: 90,
    walkYMin: 75,
    walkYMax: 91,
    adultFarPct: 0.14,
    adultNearPct: 0.235,
    note: 'Calibrated to station platform and steam locomotive scale',
  },
  rink: {
    kind: 'outdoor',
    walkXMin: 10,
    walkXMax: 90,
    walkYMin: 73,
    walkYMax: 91,
    adultFarPct: 0.135,
    adultNearPct: 0.235,
    note: 'Calibrated to frozen pond expanse, cocoa booth, and footbridge',
  },
  chalet: {
    kind: 'outdoor',
    walkXMin: 10,
    walkXMax: 90,
    walkYMin: 74,
    walkYMax: 91,
    adultFarPct: 0.14,
    adultNearPct: 0.235,
    note: 'Calibrated to Alpine Chalet doorway and snow path',
  },
  hoboken: {
    kind: 'outdoor',
    walkXMin: 11,
    walkXMax: 88,
    walkYMin: 74,
    walkYMax: 91,
    adultFarPct: 0.135,
    adultNearPct: 0.235,
    blockedRects: [{ xMin: 68, xMax: 100, yMin: 64, yMax: 82 }],
    note: 'Calibrated to Washington St brownstone stoops, bakery corner, and foreground pier snow',
  },

  // Enterable indoor rooms (closer camera; proportional to doors, stools, tables & hearth)
  interior: {
    kind: 'interior',
    walkXMin: 16,
    walkXMax: 84,
    walkYMin: 76,
    walkYMax: 91,
    adultFarPct: 0.225,
    adultNearPct: 0.315,
    note: 'Cozy Gingerbread Hearth interior floor & fireplace scale',
  },
  'cozy-hearth': {
    kind: 'interior',
    walkXMin: 16,
    walkXMax: 84,
    walkYMin: 76,
    walkYMax: 91,
    adultFarPct: 0.225,
    adultNearPct: 0.315,
  },
  'chalet-lounge': {
    kind: 'interior',
    walkXMin: 18,
    walkXMax: 82,
    walkYMin: 76,
    walkYMax: 92,
    adultFarPct: 0.23,
    adultNearPct: 0.32,
  },
  'hoboken-bakery-interior': {
    kind: 'interior',
    walkXMin: 18,
    walkXMax: 86,
    walkYMin: 74,
    walkYMax: 92,
    adultFarPct: 0.245,
    adultNearPct: 0.335,
    blockedRects: [{ xMin: 0, xMax: 44, yMin: 50, yMax: 84 }],
    note: 'Keeps guests cleanly on the checkered tile floor and clear of left pastry cases',
  },
  'express-railcar-interior': {
    kind: 'interior',
    walkXMin: 36,
    walkXMax: 64,
    walkYMin: 74,
    walkYMax: 92,
    adultFarPct: 0.22,
    adultNearPct: 0.34,
    note: 'Centers passengers along the red velvet carpet aisle between booths',
  },
  'reindeer-barn-interior': {
    kind: 'interior',
    walkXMin: 18,
    walkXMax: 82,
    walkYMin: 76,
    walkYMax: 92,
    adultFarPct: 0.23,
    adultNearPct: 0.315,
  },
  'workshop-floor': {
    kind: 'interior',
    walkXMin: 18,
    walkXMax: 82,
    walkYMin: 76,
    walkYMax: 92,
    adultFarPct: 0.23,
    adultNearPct: 0.32,
  },
};

const DEFAULT_OUTDOOR_PROFILE = {
  kind: 'outdoor',
  walkXMin: 10,
  walkXMax: 90,
  walkYMin: 74,
  walkYMax: 91,
  adultFarPct: 0.142,
  adultNearPct: 0.238,
};

const DEFAULT_INTERIOR_PROFILE = {
  kind: 'interior',
  walkXMin: 16,
  walkXMax: 84,
  walkYMin: 76,
  walkYMax: 92,
  adultFarPct: 0.21,
  adultNearPct: 0.3,
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function getKnownDefaultInches(name, subjectType) {
  if (subjectType === 'pet') return 23; // Medium pet default
  const clean = String(name || '').trim().toLowerCase();
  if (KNOWN_CHARACTER_HEIGHT_INCHES[clean]) return KNOWN_CHARACTER_HEIGHT_INCHES[clean];
  return STANDARD_ADULT_INCHES;
}

/**
 * Normalizes optional height / pet-size input into a canonical heightMeta object.
 * Stored privately for accurate visual scale; never displayed on public character labels.
 */
function normalizeHeightMeta(raw, { subjectType = 'person', name = '' } = {}) {
  const isPet = subjectType === 'pet';
  if (!raw || typeof raw !== 'object') {
    const fallbackIn = getKnownDefaultInches(name, subjectType);
    if (isPet) {
      return { mode: 'pet', petSize: 'medium', heightInches: fallbackIn, inferred: true };
    }
    const clean = String(name || '').trim().toLowerCase();
    if (KNOWN_CHARACTER_HEIGHT_INCHES[clean]) {
      const feet = Math.floor(fallbackIn / 12);
      const inches = Math.round(fallbackIn % 12);
      return { mode: 'imperial', feet, inches, heightInches: fallbackIn, canonical: true };
    }
    return { mode: 'skip', preset: 'typical_adult', heightInches: STANDARD_ADULT_INCHES, inferred: true };
  }

  const rawMode = String(raw.mode || raw.unit || '').trim().toLowerCase();
  const mode =
    rawMode === 'ftin' || rawMode === 'ft_in' || rawMode === 'feet'
      ? 'imperial'
      : rawMode === 'cm' || rawMode === 'centimeters'
        ? 'metric'
        : rawMode || (isPet ? 'pet' : raw.preset && raw.preset !== 'skip' ? 'preset' : 'skip');

  if (isPet || mode === 'pet') {
    const sizeKey = String(raw.petSize || raw.size || 'medium').trim().toLowerCase();
    const preset = PET_SIZE_PRESETS.find((p) => p.id === sizeKey) || PET_SIZE_PRESETS[2];
    let shoulderIn = null;
    if (raw.shoulderInches !== undefined && raw.shoulderInches !== '' && Number.isFinite(Number(raw.shoulderInches))) {
      shoulderIn = clamp(Number(raw.shoulderInches), 6, 44);
    } else if (raw.shoulderCm !== undefined && raw.shoulderCm !== '' && Number.isFinite(Number(raw.shoulderCm))) {
      shoulderIn = clamp(Number(raw.shoulderCm) / 2.54, 6, 44);
    } else if (raw.heightInches !== undefined && Number.isFinite(Number(raw.heightInches)) && !raw.petSize) {
      shoulderIn = clamp(Number(raw.heightInches), 6, 44);
    }
    const heightInches = +(shoulderIn !== null ? shoulderIn : preset.approxInches).toFixed(1);
    return {
      mode: 'pet',
      petSize: preset.id,
      ...(shoulderIn !== null ? { shoulderInches: +shoulderIn.toFixed(1) } : {}),
      heightInches,
    };
  }

  if (mode === 'imperial' || (raw.feet !== undefined && raw.feet !== '' && raw.feet !== null)) {
    const parsedFeet = Number(raw.feet);
    const parsedInches = Number(raw.inches);
    const hasFeet = raw.feet !== undefined && raw.feet !== '' && raw.feet !== null && Number.isFinite(parsedFeet);
    const ft = clamp(Math.floor(hasFeet ? parsedFeet : 5), 2, 7);
    const inc = clamp(Math.round(Number.isFinite(parsedInches) ? parsedInches : 0), 0, 11);
    const total = clamp(ft * 12 + inc, 28, 86);
    return {
      mode: 'imperial',
      feet: Math.floor(total / 12),
      inches: total % 12,
      heightInches: total,
    };
  }

  if (mode === 'metric' || (raw.cm !== undefined && raw.cm !== '' && raw.cm !== null)) {
    const cm = clamp(Math.round(Number(raw.cm) || 170), 70, 220);
    const total = +clamp(cm / 2.54, 28, 86).toFixed(1);
    return {
      mode: 'metric',
      cm,
      heightInches: total,
    };
  }

  if ((mode === 'preset' || raw.preset) && raw.preset && String(raw.preset).trim().toLowerCase() !== 'skip') {
    const found = PERSON_HEIGHT_PRESETS.find((p) => p.id === String(raw.preset).trim().toLowerCase());
    if (found) {
      return {
        mode: 'preset',
        preset: found.id,
        heightInches: found.approxInches,
      };
    }
  }

  if (raw.heightInches !== undefined && raw.heightInches !== '' && Number.isFinite(Number(raw.heightInches))) {
    const total = +clamp(Number(raw.heightInches), 28, 86).toFixed(1);
    const rounded = Math.round(total);
    return {
      mode: 'imperial',
      feet: Math.floor(rounded / 12),
      inches: rounded % 12,
      heightInches: total,
    };
  }

  // Legacy total-inches payload safety: only accept raw.inches as total height if plausibly >= 28"
  // (never mistake a 0–11 remainder inch value for a whole person's height!)
  if (
    rawMode === 'inches' &&
    raw.feet === undefined &&
    raw.inches !== undefined &&
    Number.isFinite(Number(raw.inches)) &&
    Number(raw.inches) >= 28
  ) {
    const total = +clamp(Number(raw.inches), 28, 86).toFixed(1);
    const rounded = Math.round(total);
    return {
      mode: 'imperial',
      feet: Math.floor(rounded / 12),
      inches: rounded % 12,
      heightInches: total,
    };
  }

  const fallback = getKnownDefaultInches(name, 'person');
  return { mode: 'skip', preset: 'typical_adult', heightInches: fallback };
}

/**
 * Computes deterministic relative body height multiplier relative to a 5'7" (67") adult (= 1.0).
 */
function computeRelativeHeightFactor(char) {
  const isPet = char?.subjectType === 'pet';
  const meta = normalizeHeightMeta(char?.heightMeta, { subjectType: char?.subjectType, name: char?.name });
  const hIn = Number(meta.heightInches) || (isPet ? 23 : STANDARD_ADULT_INCHES);
  const adjust = Number.isFinite(Number(char?.scaleAdjust)) ? clamp(Number(char.scaleAdjust), 0.72, 1.35) : 1.0;

  if (isPet) {
    // Realistic miniature dog/pet proportions beside adults (Tiny ~0.26, Small ~0.33, Med ~0.41, Large ~0.50, XL ~0.58)
    const petFactor = clamp(0.16 + (hIn / STANDARD_ADULT_INCHES) * 0.74, 0.23, 0.62);
    return +(petFactor * adjust).toFixed(4);
  }

  // Linear human height ratio so 6'4" > 6'1" > 5'7" > 5'4" > 4'0" child > 3'0" toddler clearly & naturally!
  const personFactor = clamp(hIn / STANDARD_ADULT_INCHES, 0.5, 1.26);
  return +(personFactor * adjust).toFixed(4);
}

function getHeadgearAllowance(outfitId, propId, subjectType) {
  const o = HEADGEAR_OUTFIT_ALLOWANCE[String(outfitId || '').toLowerCase()] || 0;
  const p = HEADGEAR_PROP_ALLOWANCE[String(propId || '').toLowerCase()] || 0;
  const base = Math.max(o, p);
  return subjectType === 'pet' ? Math.min(0.18, base) : Math.min(0.16, base);
}

// In-memory LRU-ish cache keyed by `${filePath}:${mtimeMs}:${headgear}`
const metricsCache = new Map();

/**
 * Deterministic PNG alpha-bounds measurement using sharp (~2-4ms per sprite, cached by mtime).
 * Measures exact opaque foot contact line, visible body bounds, and crown position for halos.
 */
async function measureSpriteFile(filePath, { outfitId = '', propId = '', subjectType = 'person' } = {}) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const stat = fs.statSync(filePath);
  const headgearRatio = getHeadgearAllowance(outfitId, propId, subjectType);
  const cacheKey = `${filePath}:${stat.mtimeMs}:${headgearRatio}`;
  if (metricsCache.has(cacheKey)) return metricsCache.get(cacheKey);

  try {
    const meta = await sharp(filePath).metadata();
    const natW = meta.width || 512;
    const natH = meta.height || 640;

    // Sample on a crisp max-240px canvas for sub-5ms deterministic alpha scan
    const { data, info } = await sharp(filePath)
      .ensureAlpha()
      .resize({ width: 240, height: 240, fit: 'inside', withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true });

    const w = info.width;
    const h = info.height;
    let minX = w;
    let maxX = -1;
    let minY = h;
    let maxY = -1;

    for (let y = 0; y < h; y++) {
      const rowOff = y * w * 4;
      for (let x = 0; x < w; x++) {
        const alpha = data[rowOff + x * 4 + 3];
        if (alpha > 24) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxY < minY || maxX < minX) {
      return null;
    }

    const topRatio = +(minY / h).toFixed(4);
    const bottomRatio = +((maxY + 1) / h).toFixed(4);
    const leftRatio = +(minX / w).toFixed(4);
    const rightRatio = +((maxX + 1) / w).toFixed(4);
    const visibleHeightRatio = +clamp(bottomRatio - topRatio, 0.25, 1.0).toFixed(4);
    const visibleWidthRatio = +clamp(rightRatio - leftRatio, 0.15, 1.0).toFixed(4);
    const footPadBottomRatio = +clamp(1 - bottomRatio, 0, 0.55).toFixed(4);
    const bodyHeightRatio = +clamp(visibleHeightRatio / (1 + headgearRatio), 0.22, 1.0).toFixed(4);
    const crownRatio = +clamp(topRatio + visibleHeightRatio * (headgearRatio / (1 + headgearRatio)), 0.01, 0.55).toFixed(4);
    const centerXRatio = +((leftRatio + rightRatio) / 2).toFixed(4);

    const result = {
      natWidth: natW,
      natHeight: natH,
      aspectRatio: +(natW / Math.max(1, natH)).toFixed(4),
      topRatio,
      bottomRatio,
      leftRatio,
      rightRatio,
      visibleHeightRatio,
      visibleWidthRatio,
      footPadBottomRatio,
      headgearRatio,
      bodyHeightRatio,
      crownRatio,
      centerXRatio,
    };

    if (metricsCache.size > 600) metricsCache.clear();
    metricsCache.set(cacheKey, result);
    return result;
  } catch (_) {
    return null;
  }
}

function resolveLocalMediaPath(mediaUrl, slug, uploadsDir) {
  if (!mediaUrl || typeof mediaUrl !== 'string') return null;
  const prefix = `/media/${slug}/`;
  if (mediaUrl.startsWith(prefix)) {
    return path.join(uploadsDir, path.basename(mediaUrl.split('?')[0]));
  }
  if (mediaUrl.startsWith('/assets/')) {
    return path.join(__dirname, '..', 'public', mediaUrl.split('?')[0]);
  }
  return null;
}

/**
 * Ensures character has fresh deterministic spriteMetrics (hero + every frame) without any AI calls.
 */
async function ensureCharacterSpriteMetrics(char, { slug, uploadsDir }) {
  if (!char || typeof char !== 'object') return null;
  const opts = {
    outfitId: char.outfitId,
    propId: char.propId,
    subjectType: char.subjectType || 'person',
  };
  const heroPath = resolveLocalMediaPath(char.heroUrl || char.frames?.idle, slug, uploadsDir);
  const hero = heroPath ? await measureSpriteFile(heroPath, opts) : null;
  const frames = {};
  if (char.frames && typeof char.frames === 'object') {
    for (const [poseKey, url] of Object.entries(char.frames)) {
      const p = resolveLocalMediaPath(url, slug, uploadsDir);
      if (p) {
        const m = await measureSpriteFile(p, opts);
        if (m) frames[poseKey] = m;
      }
    }
  }
  if (!hero && !Object.keys(frames).length) return char.spriteMetrics || null;
  const metrics = {
    hero: hero || frames.idle || Object.values(frames)[0] || null,
    frames,
    measuredAt: Date.now(),
  };
  char.spriteMetrics = metrics;
  return metrics;
}

function getSceneScaleProfile(sceneId, isInterior = false, sceneName = '') {
  const key = String(sceneId || '').trim().toLowerCase();
  if (SCENE_SCALE_PROFILES[key]) return SCENE_SCALE_PROFILES[key];
  const combined = `${key} ${String(sceneName || '').trim().toLowerCase()}`;
  if (combined.includes('bakery') && isInterior) return SCENE_SCALE_PROFILES['hoboken-bakery-interior'];
  if ((combined.includes('railcar') || combined.includes('cocoa car')) && isInterior) return SCENE_SCALE_PROFILES['express-railcar-interior'];
  if ((combined.includes('reindeer') || combined.includes('barn')) && isInterior) return SCENE_SCALE_PROFILES['reindeer-barn-interior'];
  if (combined.includes('workshop') && isInterior) return SCENE_SCALE_PROFILES['workshop-floor'];
  if ((combined.includes('chalet') || combined.includes('cottage') || combined.includes('lounge')) && isInterior) return SCENE_SCALE_PROFILES['chalet-lounge'];
  if (combined.includes('hoboken') && !isInterior) return SCENE_SCALE_PROFILES.hoboken;
  return isInterior ? DEFAULT_INTERIOR_PROFILE : DEFAULT_OUTDOOR_PROFILE;
}

/**
 * Generates concise relative-height prompt guidance for AI Group Portraits (without exposing private exact numbers
 * in public UI — used strictly as visual proportion guidance for the image model!).
 */
function buildGroupPortraitHeightGuidance(characters = []) {
  if (!Array.isArray(characters) || characters.length < 2) return '';
  const items = characters.map((c) => ({
    name: c.name,
    isPet: c.subjectType === 'pet',
    factor: computeRelativeHeightFactor(c),
    meta: normalizeHeightMeta(c.heightMeta, { subjectType: c.subjectType, name: c.name }),
    halo: Boolean(c.inMemoryHalo),
  }));
  const people = items.filter((i) => !i.isPet).sort((a, b) => b.factor - a.factor);
  const pets = items.filter((i) => i.isPet).sort((a, b) => b.factor - a.factor);

  const notes = [];
  if (people.length >= 2) {
    const tallest = people[0];
    const shortest = people[people.length - 1];
    if (tallest.factor - shortest.factor >= 0.05) {
      const orderStr = people
        .map((p) => {
          const tag = p.factor >= 1.11 ? 'very tall adult' : p.factor >= 1.05 ? 'tall adult' : p.factor <= 0.78 ? 'child' : p.factor <= 0.96 ? 'shorter adult' : 'average-height adult';
          return `${p.name} (${tag})`;
        })
        .join(' > ');
      notes.push(`PRESERVE NATURAL RELATIVE HEIGHTS from tallest to shortest: ${orderStr}. Place taller adults naturally toward the back and children/shorter family members clearly visible in front.`);
    }
  }
  if (pets.length) {
    const petStr = pets
      .map((p) => `${p.name} (${p.meta.petSize || 'medium'} pet, proportional beside the adults' legs/knees)`)
      .join(', ');
    notes.push(`Keep pets naturally proportioned in the foreground: ${petStr}.`);
  }
  const haloed = items.filter((i) => i.halo);
  if (haloed.length) {
    notes.push(`Include a delicate, warm subtle handcrafted golden miniature halo floating softly above ${haloed.map((h) => h.name).join(' and ')} to honor loved ones remembered in spirit.`);
  }
  return notes.join(' ');
}

module.exports = {
  STANDARD_ADULT_INCHES,
  PERSON_HEIGHT_PRESETS,
  PET_SIZE_PRESETS,
  SCENE_SCALE_PROFILES,
  DEFAULT_OUTDOOR_PROFILE,
  DEFAULT_INTERIOR_PROFILE,
  normalizeHeightMeta,
  computeRelativeHeightFactor,
  getHeadgearAllowance,
  measureSpriteFile,
  ensureCharacterSpriteMetrics,
  getSceneScaleProfile,
  buildGroupPortraitHeightGuidance,
};
