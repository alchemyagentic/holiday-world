'use strict';

/**
 * Holiday World — Christmas Village Scavenger Hunt & Passport Store
 *
 * Features:
 * - Covers all 13 built-in Christmas Village scenes (8 outdoor districts + 5 cozy interiors)
 *   organized into 4 festive village regions with 26 playful, zero-cost hidden discoveries.
 * - Tracks BOTH individual explorer progress and shared village progress together.
 * - Completing a region unlocks a handcrafted Earned Location Ornament for the Community Tree.
 * - Reaching the village milestone unlocks the Community Tree Lighting Celebration.
 * - Atomic serialized persistence inside <DATA_DIR>/villages/<slug>/scavenger/<year>/progress.json.
 */

const fs = require('fs');
const path = require('path');
const store = require('./store');

const DEFAULT_YEAR = 2026;
const MIN_YEAR = 2020;
const MAX_YEAR = 2099;
const TREE_LIGHTING_DISCOVERY_THRESHOLD = 10;
const TREE_LIGHTING_REGION_THRESHOLD = 2;

const SCAVENGER_REGIONS = Object.freeze([
  {
    id: 'village-hearth',
    name: 'Gingerbread Lane & Cozy Hearth',
    emoji: '🏠',
    subtitle: 'Gingerbread Lane, Cozy Hearth & Honky-Tonk Holiday Square',
    sceneKeys: ['gingerbread', 'gingerbread-hearth', 'nashville'],
    earnedOrnament: {
      id: 'earned-gingerbread-hearth',
      sourceKind: 'earned-scavenger',
      regionId: 'village-hearth',
      title: 'Frosted Gingerbread Crest',
      subtitle: 'Earned Keepsake • Gingerbread Lane & Opry',
      templateId: 'gingerbread',
      colorHex: '#a86430',
      accentHex: '#fff6e6',
      pattern: 'icing',
      emoji: '🍪',
      blurb: 'Unlocked together by discovering every sweet surprise in Gingerbread Lane, the Cozy Hearth, and Opry Square.',
    },
  },
  {
    id: 'north-pole-craft',
    name: 'Toy Workshop & Reindeer Barn',
    emoji: '🎅',
    subtitle: 'Starlight Reindeer Barn, Reindeer Stalls, Toy Workshop & Floor',
    sceneKeys: ['ranch', 'reindeer-barn-interior', 'workshop', 'workshop-floor'],
    earnedOrnament: {
      id: 'earned-workshop-star',
      sourceKind: 'earned-scavenger',
      regionId: 'north-pole-craft',
      title: 'Toymaker’s Brass Star',
      subtitle: 'Earned Keepsake • Workshop & Reindeer Barn',
      templateId: 'wooden-carved',
      colorHex: '#8a5228',
      accentHex: '#e8bd5a',
      pattern: 'holly',
      emoji: '🧸',
      blurb: 'Unlocked together by finding every handcrafted detail in Santa’s Toy Workshop and the Reindeer Barn.',
    },
  },
  {
    id: 'alpine-rink',
    name: 'Starlight Rink & Alpine Chalet',
    emoji: '🏔️',
    subtitle: 'Starlight Frozen Pond, Alpine Cocoa Chalet & Fireside Lounge',
    sceneKeys: ['rink', 'chalet', 'chalet-lounge'],
    earnedOrnament: {
      id: 'earned-alpine-crystal',
      sourceKind: 'earned-scavenger',
      regionId: 'alpine-rink',
      title: 'Starlight Pond Snowflake',
      subtitle: 'Earned Keepsake • Skating Rink & Alpine Chalet',
      templateId: 'snowflake',
      colorHex: '#285e8c',
      accentHex: '#eef8ff',
      pattern: 'snowflakes',
      emoji: '❄️',
      blurb: 'Unlocked together across Starlight Frozen Pond and the warm Alpine Cocoa Chalet.',
    },
  },
  {
    id: 'express-waterfront',
    name: 'North Pole Express & Winter Waterfront',
    emoji: '🚂',
    subtitle: 'Express Depot, Cocoa Railcar, Hoboken Street & Corner Bakery',
    sceneKeys: ['express', 'express-railcar-interior', 'hoboken', 'hoboken-bakery-interior'],
    earnedOrnament: {
      id: 'earned-express-globe',
      sourceKind: 'earned-scavenger',
      regionId: 'express-waterfront',
      title: 'Midnight Express Snow Globe',
      subtitle: 'Earned Keepsake • Express & Waterfront Bakery',
      templateId: 'snow-globe',
      colorHex: '#1e4e6e',
      accentHex: '#f0c869',
      pattern: 'snowflakes',
      emoji: '🚂',
      blurb: 'Unlocked together along the North Pole Express and snowy winter waterfront bakery.',
    },
  },
]);

const SCAVENGER_DISCOVERIES = Object.freeze([
  // Region 1: Gingerbread Lane, Cozy Hearth & Opry Square (6)
  { id: 'gl-candy-door', regionId: 'village-hearth', sceneKey: 'gingerbread', sceneType: 'district', sceneName: 'Gingerbread Lane', title: 'Peppermint Archway Door', emoji: '🚪', x: 54, y: 58, clue: 'Look at the arched front door of the main gingerbread cottage.', story: 'A warm cinnamon-spiced welcome to every traveler arriving in the village.' },
  { id: 'gl-pond-lantern', regionId: 'village-hearth', sceneKey: 'gingerbread', sceneType: 'district', sceneName: 'Gingerbread Lane', title: 'Lantern by the Skating Pond', emoji: '🏮', x: 74, y: 66, clue: 'Spot the glowing brass lantern beside the frozen village pond.', story: 'Reflecting golden candlelight onto the freshly swept ice.' },
  { id: 'hearth-stockings', regionId: 'village-hearth', sceneKey: 'gingerbread-hearth', sceneType: 'interior', sceneName: 'Cozy Gingerbread Hearth', title: 'Knitted Hearth Stockings', emoji: '🧦', x: 26, y: 52, clue: 'Step inside the Cozy Hearth and inspect the stone fireplace mantle.', story: 'Hung with care and waiting for peppermint canes and cocoa packets.' },
  { id: 'hearth-cookie-tray', regionId: 'village-hearth', sceneKey: 'gingerbread-hearth', sceneType: 'interior', sceneName: 'Cozy Gingerbread Hearth', title: 'Fresh Gingerbread Cookie Plate', emoji: '🍪', x: 54, y: 66, clue: 'Check the rustic wooden table in the center of the cottage.', story: 'Still warm from the oven — nobody tell the reindeer!' },
  { id: 'opry-marquee', regionId: 'village-hearth', sceneKey: 'nashville', sceneType: 'district', sceneName: 'Honky-Tonk Holiday Square', title: 'Glowing Opry Marquee', emoji: '✨', x: 48, y: 34, clue: 'Look up above the festive square for the sparkling marquee lights.', story: 'Every Holiday Feud showdown and dance party shines under these bulbs!' },
  { id: 'opry-guitar', regionId: 'village-hearth', sceneKey: 'nashville', sceneType: 'district', sceneName: 'Honky-Tonk Holiday Square', title: 'Porch Stage Acoustic Guitar', emoji: '🎸', x: 82, y: 62, clue: 'Check the illuminated wooden bandstand on the right side of the square.', story: 'Tuned and ready for a snowy holiday sing-along.' },

  // Region 2: Reindeer Barn & Toy Workshop (8)
  { id: 'ranch-sled', regionId: 'north-pole-craft', sceneKey: 'ranch', sceneType: 'district', sceneName: 'Starlight Reindeer Barn', title: 'Red Wooden Sled on the Hill', emoji: '🛷', x: 22, y: 74, clue: 'Spot the bright wooden sled parked along the snowy slope on the left.', story: 'Freshly waxed for the fastest sled run in the North Pole.' },
  { id: 'ranch-cocoa-wagon', regionId: 'north-pole-craft', sceneKey: 'ranch', sceneType: 'district', sceneName: 'Starlight Reindeer Barn', title: 'Warm Spiced Cider Wagon', emoji: '☕', x: 44, y: 62, clue: 'Check the steaming wooden wagon parked beside the snowy fence.', story: 'Serving cinnamon cider and hot cocoa to chilly skaters and sledders.' },
  { id: 'barn-sleigh', regionId: 'north-pole-craft', sceneKey: 'reindeer-barn-interior', sceneType: 'interior', sceneName: 'Starlight Reindeer Stalls', title: 'Santa’s Polished Crimson Sleigh', emoji: '🎅', x: 52, y: 48, clue: 'Step inside the Reindeer Barn and look straight toward the center stalls.', story: 'Polished brass runners gleaming and ready for Christmas Eve flight!' },
  { id: 'barn-carrots', regionId: 'north-pole-craft', sceneKey: 'reindeer-barn-interior', sceneType: 'interior', sceneName: 'Starlight Reindeer Stalls', title: 'Basket of Crisp Reindeer Carrots', emoji: '🥕', x: 18, y: 68, clue: 'Check the wooden crates near the hay stalls on the left.', story: 'Dasher and Rudolph never miss their pre-flight crunch.' },
  { id: 'wk-sign', regionId: 'north-pole-craft', sceneKey: 'workshop', sceneType: 'district', sceneName: "Santa's Toy Workshop", title: 'Snow-Capped Toy Shop Gable', emoji: '🏠', x: 50, y: 34, clue: 'Look up at the glowing half-timbered eaves above the workshop door.', story: 'Warm workshop lamps burn late into December crafting wooden toys.' },
  { id: 'wk-train-window', regionId: 'north-pole-craft', sceneKey: 'workshop', sceneType: 'district', sceneName: "Santa's Toy Workshop", title: 'Glowing Toy Window Display', emoji: '🎁', x: 74, y: 58, clue: 'Peek into the warm lit shop window to the right of the front steps.', story: 'Packed with hand-painted trains, drums, and red ribbons.' },
  { id: 'wkint-stove', regionId: 'north-pole-craft', sceneKey: 'workshop-floor', sceneType: 'interior', sceneName: "Santa's Toy Workshop Floor", title: 'Crackling Cast-Iron Stove', emoji: '🔥', x: 12, y: 66, clue: 'Step inside the Workshop Floor and check the cozy corner on the far left.', story: 'Keeping the toymakers’ fingers nimble while snow falls outside.' },
  { id: 'wkint-bench', regionId: 'north-pole-craft', sceneKey: 'workshop-floor', sceneType: 'interior', sceneName: "Santa's Toy Workshop Floor", title: 'Master Toymaker’s Workbench', emoji: '🔨', x: 36, y: 60, clue: 'Look at the oak crafting bench stacked with miniature hand tools.', story: 'Every wooden rocking horse and nutcracker begins right here.' },

  // Region 3: Starlight Rink & Alpine Chalet (6)
  { id: 'rink-booth', regionId: 'alpine-rink', sceneKey: 'rink', sceneType: 'district', sceneName: 'Starlight Frozen Pond', title: 'Lakeside Hot Cocoa Hut', emoji: '☕', x: 20, y: 56, clue: 'Spot the timber skate hut glowing warmly on the left bank of the pond.', story: 'Warm mittens and extra marshmallows for every skater on the ice.' },
  { id: 'rink-bridge', regionId: 'alpine-rink', sceneKey: 'rink', sceneType: 'district', sceneName: 'Starlight Frozen Pond', title: 'Lantern-Lit Stone Footbridge', emoji: '🌉', x: 78, y: 54, clue: 'Look across the frozen ice toward the arched stone bridge on the right.', story: 'The prettiest vantage point to watch winter twilight twirls.' },
  { id: 'chalet-balcony', regionId: 'alpine-rink', sceneKey: 'chalet', sceneType: 'district', sceneName: 'Alpine Cocoa Chalet', title: 'Garlanded Alpine Timber Porch', emoji: '🏔️', x: 50, y: 46, clue: 'Look at the glowing evergreens draped across the chalet’s balcony.', story: 'High in the snowy peaks where the mountain air smells like pine.' },
  { id: 'chalet-skis', regionId: 'alpine-rink', sceneKey: 'chalet', sceneType: 'district', sceneName: 'Alpine Cocoa Chalet', title: 'Vintage Wooden Skis Rack', emoji: '⛷️', x: 74, y: 64, clue: 'Check the snowy yard to the right of the chalet porch steps.', story: 'Fresh powder tracks leading straight down to the cocoa fire.' },
  { id: 'chalet-fire', regionId: 'alpine-rink', sceneKey: 'chalet-lounge', sceneType: 'interior', sceneName: 'Fireside Cocoa Lounge', title: 'Roaring River-Stone Hearth', emoji: '🔥', x: 24, y: 52, clue: 'Step inside the Alpine Chalet and warm up by the stone fireplace.', story: 'Crackle, pop, and golden ember glow on a frosty night.' },
  { id: 'chalet-tree', regionId: 'alpine-rink', sceneKey: 'chalet-lounge', sceneType: 'interior', sceneName: 'Fireside Cocoa Lounge', title: 'Twinkling Alpine Evergreen', emoji: '🎄', x: 66, y: 46, clue: 'Admire the tall decorated Christmas tree glowing on the right side of the lounge.', story: 'Every bauble reflects the golden mountain hearth.' },

  // Region 4: North Pole Express & Winter Waterfront (6)
  { id: 'exp-engine', regionId: 'express-waterfront', sceneKey: 'express', sceneType: 'district', sceneName: 'North Pole Express Depot', title: 'Golden Headlamp Locomotive', emoji: '🚂', x: 64, y: 54, clue: 'Spot the brass headlamp shining from the crimson steam engine.', story: 'Ready to whisk the whole village through starry winter pines.' },
  { id: 'exp-ticket', regionId: 'express-waterfront', sceneKey: 'express', sceneType: 'district', sceneName: 'North Pole Express Depot', title: 'Snowy Station Platform Clock', emoji: '🕰️', x: 28, y: 44, clue: 'Look under the snow-trimmed depot canopy on the left.', story: 'Always five minutes to midnight magic!' },
  { id: 'expcar-trolley', regionId: 'express-waterfront', sceneKey: 'express-railcar-interior', sceneType: 'interior', sceneName: 'North Pole Express Cocoa Car', title: 'Brass Hot Cocoa Trolley', emoji: '☕', x: 52, y: 56, clue: 'Step aboard the Express Cocoa Car and look straight down the red velvet aisle.', story: 'Steaming porcelain mugs gliding smoothly along the tracks.' },
  { id: 'expcar-window', regionId: 'express-waterfront', sceneKey: 'express-railcar-interior', sceneType: 'interior', sceneName: 'North Pole Express Cocoa Car', title: 'Starry Midnight Pine Window', emoji: '🌲', x: 14, y: 44, clue: 'Look out the frosted Pullman window on the left side of the dining car.', story: 'Snow-dusted evergreens rushing past under a silver crescent moon.' },
  { id: 'hob-skyline', regionId: 'express-waterfront', sceneKey: 'hoboken', sceneType: 'district', sceneName: 'Christmas in Hoboken, NJ', title: 'Glowing Riverfront Skyline', emoji: '🗽', x: 82, y: 42, clue: 'Look across the snowy winter river toward the lit holiday towers.', story: 'Red and green holiday lights reflecting across the water.' },
  { id: 'hobbak-pastry', regionId: 'express-waterfront', sceneKey: 'hoboken-bakery-interior', sceneType: 'interior', sceneName: 'Washington Street Christmas Bakery', title: 'Cannoli & Rainbow Cookie Case', emoji: '🥐', x: 22, y: 62, clue: 'Step inside the Corner Bakery and inspect the gleaming glass pastry counter.', story: 'Tied up in classic red-and-white baker’s twine for holiday guests!' },
]);

const REGION_MAP = new Map(SCAVENGER_REGIONS.map((r) => [r.id, r]));
const DISCOVERY_MAP = new Map(SCAVENGER_DISCOVERIES.map((d) => [d.id, d]));
const TOTAL_SCENES_COUNT = new Set(SCAVENGER_DISCOVERIES.map((d) => d.sceneKey)).size;

const villageLocks = new Map();

function withVillageLock(rawSlug, fn) {
  const slug = store.sanitizeSlug(rawSlug);
  const prev = villageLocks.get(slug) || Promise.resolve();
  const next = prev.then(
    () => fn(),
    () => fn()
  );
  const cleanup = () => {
    if (villageLocks.get(slug) === tracked) {
      villageLocks.delete(slug);
    }
  };
  const tracked = next.then(cleanup, cleanup);
  villageLocks.set(slug, tracked);
  return next;
}

function normalizeYear(rawYear) {
  const parsed = Number.parseInt(String(rawYear ?? DEFAULT_YEAR), 10);
  if (Number.isFinite(parsed) && parsed >= MIN_YEAR && parsed <= MAX_YEAR) return parsed;
  return DEFAULT_YEAR;
}

function getScavengerPaths(rawSlug, rawYear) {
  const year = normalizeYear(rawYear);
  const { dir } = store.getVillageDir(rawSlug);
  const yearDir = path.join(dir, 'scavenger', String(year));
  fs.mkdirSync(yearDir, { recursive: true });
  return {
    year,
    yearDir,
    dataFile: path.join(yearDir, 'progress.json'),
    backupFile: path.join(yearDir, 'progress.backup.json'),
  };
}

function defaultProgress(year) {
  return {
    schemaVersion: 1,
    year,
    foundById: {},
    earnedOrnaments: {},
    treeLighting: {
      unlockedAt: null,
      litCount: 0,
      lastLitAt: null,
      lastLitBy: '',
    },
    updatedAt: Date.now(),
  };
}

function readProgress(rawSlug, rawYear) {
  const { year, dataFile, backupFile } = getScavengerPaths(rawSlug, rawYear);
  for (const file of [dataFile, backupFile]) {
    if (!fs.existsSync(file)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.foundById && typeof parsed.foundById === 'object') {
        if (!parsed.earnedOrnaments || typeof parsed.earnedOrnaments !== 'object') parsed.earnedOrnaments = {};
        if (!parsed.treeLighting || typeof parsed.treeLighting !== 'object') {
          parsed.treeLighting = defaultProgress(year).treeLighting;
        }
        return parsed;
      }
    } catch {
      // Fall back to backup file
    }
  }
  return defaultProgress(year);
}

function writeProgressAtomic(rawSlug, rawYear, data) {
  const { dataFile, backupFile } = getScavengerPaths(rawSlug, rawYear);
  data.updatedAt = Date.now();
  const json = JSON.stringify(data, null, 2);
  const tmpFile = `${dataFile}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, json, 'utf8');
  if (fs.existsSync(dataFile)) {
    try {
      fs.copyFileSync(dataFile, backupFile);
    } catch {
      // Non-fatal backup copy issue
    }
  }
  fs.renameSync(tmpFile, dataFile);
  return data;
}

function resolveCanonicalSceneKey(sceneId, sceneName, isInterior = false) {
  const id = String(sceneId || '').toLowerCase().trim();
  const name = String(sceneName || '').toLowerCase().trim();
  const both = `${id} ${name}`;

  if (isInterior) {
    if (id === 'gingerbread-hearth' || id === 'interior' || both.includes('cozy hearth') || both.includes('gingerbread hearth')) {
      return 'gingerbread-hearth';
    }
    if (id === 'reindeer-barn-interior' || both.includes('reindeer stall')) return 'reindeer-barn-interior';
    if (id === 'workshop-floor' || both.includes('workshop floor')) return 'workshop-floor';
    if (id === 'express-railcar-interior' || both.includes('cocoa car') || both.includes('railcar')) return 'express-railcar-interior';
    if (id === 'chalet-lounge' || both.includes('cocoa lounge')) return 'chalet-lounge';
    if (id === 'hoboken-bakery-interior' || both.includes('bakery')) return 'hoboken-bakery-interior';
    return id;
  }

  if (id === 'gingerbread' || both.includes('gingerbread')) return 'gingerbread';
  if (id === 'nashville' || both.includes('opry') || both.includes('honky')) return 'nashville';
  if (id === 'ranch' || both.includes('reindeer barn')) return 'ranch';
  if (id === 'workshop' || both.includes('toy workshop')) return 'workshop';
  if (id === 'express' || both.includes('express depot')) return 'express';
  if (id === 'rink' || both.includes('frozen pond') || both.includes('skating')) return 'rink';
  if (id === 'chalet' || both.includes('alpine')) return 'chalet';
  if (id === 'hoboken' || both.includes('hoboken')) return 'hoboken';
  return id;
}

function sanitizeFinderName(raw) {
  return String(raw || '')
    .replace(/[\r\n\t<>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
}

function sanitizeFinderKey(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 48);
}

function computeRegionAndMilestoneState(progress) {
  const foundIds = new Set(Object.keys(progress.foundById || {}).filter((id) => DISCOVERY_MAP.has(id)));
  const regions = SCAVENGER_REGIONS.map((reg) => {
    const items = SCAVENGER_DISCOVERIES.filter((d) => d.regionId === reg.id);
    const foundItems = items.filter((d) => foundIds.has(d.id));
    const complete = items.length > 0 && foundItems.length === items.length;
    const earnedMeta = progress.earnedOrnaments?.[reg.earnedOrnament.id] || null;
    return {
      ...reg,
      totalCount: items.length,
      foundCount: foundItems.length,
      complete,
      earnedUnlocked: Boolean(complete || earnedMeta),
      earnedUnlockedAt: earnedMeta?.unlockedAt || null,
      earnedUnlockedBy: earnedMeta?.unlockedBy || '',
    };
  });

  const earnedOrnaments = regions
    .filter((r) => r.earnedUnlocked)
    .map((r) => ({
      ...r.earnedOrnament,
      regionName: r.name,
      unlockedAt: r.earnedUnlockedAt || Date.now(),
      unlockedBy: r.earnedUnlockedBy || 'Village Explorers',
    }));

  const totalFound = foundIds.size;
  const totalCount = SCAVENGER_DISCOVERIES.length;
  const regionsCompleted = regions.filter((r) => r.complete).length;
  const treeLightingUnlocked =
    totalFound >= TREE_LIGHTING_DISCOVERY_THRESHOLD || regionsCompleted >= TREE_LIGHTING_REGION_THRESHOLD;
  const grandIlluminationUnlocked = totalCount > 0 && totalFound >= totalCount;

  return {
    totalFound,
    totalCount,
    regionsCompleted,
    totalRegions: regions.length,
    regions,
    earnedOrnaments,
    treeLighting: {
      unlocked: treeLightingUnlocked,
      grandUnlocked: grandIlluminationUnlocked,
      discoveryThreshold: TREE_LIGHTING_DISCOVERY_THRESHOLD,
      regionThreshold: TREE_LIGHTING_REGION_THRESHOLD,
      unlockedAt: progress.treeLighting?.unlockedAt || null,
      litCount: Number(progress.treeLighting?.litCount) || 0,
      lastLitAt: progress.treeLighting?.lastLitAt || null,
      lastLitBy: progress.treeLighting?.lastLitBy || '',
    },
  };
}

function getScavengerSummary(rawSlug, rawYear = DEFAULT_YEAR) {
  const progress = readProgress(rawSlug, rawYear);
  const computed = computeRegionAndMilestoneState(progress);
  return {
    year: normalizeYear(rawYear),
    foundCount: computed.totalFound,
    totalCount: computed.totalCount,
    scenesCount: TOTAL_SCENES_COUNT,
    regionsCompleted: computed.regionsCompleted,
    totalRegions: computed.totalRegions,
    earnedOrnamentsCount: computed.earnedOrnaments.length,
    treeLightingUnlocked: computed.treeLighting.unlocked,
    grandIlluminationUnlocked: computed.treeLighting.grandUnlocked,
    litCount: computed.treeLighting.litCount,
  };
}

function getScavengerState(rawSlug, { year = DEFAULT_YEAR, finderKey = '' } = {}) {
  const y = normalizeYear(year);
  const cleanFinderKey = sanitizeFinderKey(finderKey);
  const progress = readProgress(rawSlug, y);
  const computed = computeRegionAndMilestoneState(progress);

  const personalFoundIds = [];
  if (cleanFinderKey) {
    for (const [discId, rec] of Object.entries(progress.foundById || {})) {
      if (!DISCOVERY_MAP.has(discId)) continue;
      if (Array.isArray(rec.finderKeys) && rec.finderKeys.includes(cleanFinderKey)) {
        personalFoundIds.push(discId);
      }
    }
  }

  return {
    year: y,
    scenesCount: TOTAL_SCENES_COUNT,
    totalCount: computed.totalCount,
    foundCount: computed.totalFound,
    personalFoundCount: personalFoundIds.length,
    personalFoundIds,
    regionsCompleted: computed.regionsCompleted,
    totalRegions: computed.totalRegions,
    regions: computed.regions,
    discoveries: SCAVENGER_DISCOVERIES.map((d) => {
      const rec = progress.foundById[d.id] || null;
      return {
        ...d,
        found: Boolean(rec),
        firstFoundBy: rec?.firstFoundBy || '',
        firstFoundAt: rec?.firstFoundAt || null,
        findersCount: Array.isArray(rec?.finders) ? rec.finders.length : 0,
        personalFound: cleanFinderKey ? personalFoundIds.includes(d.id) : false,
      };
    }),
    earnedOrnaments: computed.earnedOrnaments,
    allEarnedCatalog: SCAVENGER_REGIONS.map((r) => ({
      ...r.earnedOrnament,
      regionName: r.name,
      unlocked: computed.earnedOrnaments.some((e) => e.id === r.earnedOrnament.id),
    })),
    treeLighting: computed.treeLighting,
    updatedAt: progress.updatedAt,
  };
}

function recordDiscoveries(rawSlug, { discoveryIds = [], finderName = '', finderKey = '', year = DEFAULT_YEAR } = {}) {
  return withVillageLock(rawSlug, () => {
    const y = normalizeYear(year);
    const progress = readProgress(rawSlug, y);
    const cleanName = sanitizeFinderName(finderName) || 'Village Explorer';
    const cleanKey = sanitizeFinderKey(finderKey);
    const now = Date.now();

    const targetIds = new Set();
    for (const rawId of Array.isArray(discoveryIds) ? discoveryIds : [discoveryIds]) {
      const id = String(rawId || '').trim();
      if (DISCOVERY_MAP.has(id)) targetIds.add(id);
    }

    const newlyFoundGlobal = [];
    const newlyFoundPersonal = [];
    let mutated = false;

    for (const id of targetIds) {
      let rec = progress.foundById[id];
      if (!rec) {
        rec = {
          firstFoundBy: cleanName,
          firstFoundAt: now,
          finders: [cleanName],
          finderKeys: cleanKey ? [cleanKey] : [],
        };
        progress.foundById[id] = rec;
        newlyFoundGlobal.push(DISCOVERY_MAP.get(id));
        if (cleanKey) newlyFoundPersonal.push(DISCOVERY_MAP.get(id));
        mutated = true;
      } else {
        if (!Array.isArray(rec.finders)) rec.finders = [];
        if (!Array.isArray(rec.finderKeys)) rec.finderKeys = [];
        if (cleanName && !rec.finders.includes(cleanName) && rec.finders.length < 60) {
          rec.finders.push(cleanName);
          mutated = true;
        }
        if (cleanKey && !rec.finderKeys.includes(cleanKey) && rec.finderKeys.length < 80) {
          rec.finderKeys.push(cleanKey);
          newlyFoundPersonal.push(DISCOVERY_MAP.get(id));
          mutated = true;
        }
      }
    }

    const newlyUnlockedOrnaments = [];
    const foundSet = new Set(Object.keys(progress.foundById));
    for (const reg of SCAVENGER_REGIONS) {
      const regItems = SCAVENGER_DISCOVERIES.filter((d) => d.regionId === reg.id);
      const complete = regItems.every((d) => foundSet.has(d.id));
      if (complete && !progress.earnedOrnaments[reg.earnedOrnament.id]) {
        progress.earnedOrnaments[reg.earnedOrnament.id] = {
          id: reg.earnedOrnament.id,
          regionId: reg.id,
          unlockedAt: now,
          unlockedBy: cleanName,
        };
        newlyUnlockedOrnaments.push({ ...reg.earnedOrnament, regionName: reg.name, unlockedAt: now });
        mutated = true;
      }
    }

    const computedBeforeSave = computeRegionAndMilestoneState(progress);
    let newlyUnlockedTreeLighting = false;
    if (computedBeforeSave.treeLighting.unlocked && !progress.treeLighting.unlockedAt) {
      progress.treeLighting.unlockedAt = now;
      newlyUnlockedTreeLighting = true;
      mutated = true;
    }

    if (mutated) {
      writeProgressAtomic(rawSlug, y, progress);
    }

    return {
      ok: true,
      mutated,
      newlyFoundGlobal,
      newlyFoundPersonal,
      newlyUnlockedOrnaments,
      newlyUnlockedTreeLighting,
      state: getScavengerState(rawSlug, { year: y, finderKey: cleanKey }),
    };
  });
}

function triggerTreeLightingCelebration(rawSlug, { triggeredBy = '', year = DEFAULT_YEAR, force = false } = {}) {
  return withVillageLock(rawSlug, () => {
    const y = normalizeYear(year);
    const progress = readProgress(rawSlug, y);
    const computed = computeRegionAndMilestoneState(progress);
    if (!computed.treeLighting.unlocked && !force) {
      const err = new Error(
        `Discover ${TREE_LIGHTING_DISCOVERY_THRESHOLD} village treasures (or complete ${TREE_LIGHTING_REGION_THRESHOLD} regions) together to unlock the Tree Lighting Celebration!`
      );
      err.statusCode = 409;
      throw err;
    }
    const now = Date.now();
    const cleanName = sanitizeFinderName(triggeredBy) || 'The Village';
    if (!progress.treeLighting.unlockedAt) {
      progress.treeLighting.unlockedAt = now;
    }
    progress.treeLighting.litCount = (Number(progress.treeLighting.litCount) || 0) + 1;
    progress.treeLighting.lastLitAt = now;
    progress.treeLighting.lastLitBy = cleanName;
    writeProgressAtomic(rawSlug, y, progress);

    return {
      ok: true,
      celebration: {
        year: y,
        triggeredBy: cleanName,
        triggeredAt: now,
        litCount: progress.treeLighting.litCount,
        grand: computed.treeLighting.grandUnlocked,
        foundCount: computed.totalFound,
        totalCount: computed.totalCount,
      },
      state: getScavengerState(rawSlug, { year: y }),
    };
  });
}

module.exports = {
  DEFAULT_YEAR,
  TREE_LIGHTING_DISCOVERY_THRESHOLD,
  TREE_LIGHTING_REGION_THRESHOLD,
  SCAVENGER_REGIONS,
  SCAVENGER_DISCOVERIES,
  resolveCanonicalSceneKey,
  getScavengerSummary,
  getScavengerState,
  recordDiscoveries,
  triggerTreeLightingCelebration,
};
