'use strict';

/**
 * Holiday World V2 — Zero-Key Fictional Demo Village Seeder
 *
 * Seeds a rich, self-contained fictional sample village using ONLY cleared,
 * MIT-licensed original artwork bundled in public/assets/demo/ and public/assets/scenes/.
 * Zero personal data, zero family references, zero external API calls, zero spend.
 */

const fs = require('fs');
const path = require('path');
const store = require('./store');
const ornamentStore = require('./ornament-store');
const scavengerStore = require('./scavenger-store');

const DEMO_CAST_SPEC = [
  {
    id: 'demo-barnaby',
    name: 'Barnaby',
    subjectType: 'person',
    outfitId: 'gingerbread',
    propId: 'cocoa',
    styleId: 'mix',
    zoneId: 'courtyard',
    x: 28,
    y: 84,
    heightMeta: { mode: 'exact', feet: 5, inches: 10, totalInches: 70, approxPreset: 'typical_adult' },
    greeting: 'Welcome to Gingerbread Lane! Ready for a snowball fight? ❄️',
  },
  {
    id: 'demo-clara',
    name: 'Clara',
    subjectType: 'person',
    outfitId: 'fancy-gown',
    propId: 'auto',
    styleId: 'ghibli-storybook',
    zoneId: 'porch',
    x: 56,
    y: 78,
    heightMeta: { mode: 'exact', feet: 5, inches: 5, totalInches: 65, approxPreset: 'typical_adult' },
    greeting: 'Come sing by the Opry marquee or decorate the Community Tree! 🎄',
  },
  {
    id: 'demo-pip',
    name: 'Pip',
    subjectType: 'person',
    outfitId: 'elf',
    propId: 'auto',
    styleId: 'rudolph',
    zoneId: 'workshop-steps',
    x: 348,
    y: 83,
    heightMeta: { mode: 'exact', feet: 4, inches: 2, totalInches: 50, approxPreset: 'child' },
    greeting: 'Fresh wooden toys rolling off the workshop bench! 🧸',
  },
  {
    id: 'demo-mabel',
    name: 'Mabel',
    subjectType: 'person',
    outfitId: 'cozy-pjs',
    propId: 'cocoa',
    styleId: 'plush-toy',
    zoneId: 'chalet-porch',
    x: 650,
    y: 82,
    heightMeta: { mode: 'exact', feet: 5, inches: 7, totalInches: 67, approxPreset: 'typical_adult' },
    greeting: 'Extra marshmallows waiting inside the Alpine Cocoa Lounge! ☕',
  },
  {
    id: 'demo-finn',
    name: 'Finn',
    subjectType: 'person',
    outfitId: 'ugly-sweater',
    propId: 'beanie',
    styleId: 'pixar-3d',
    zoneId: 'frozen-rink',
    x: 552,
    y: 83,
    heightMeta: { mode: 'exact', feet: 5, inches: 9, totalInches: 69, approxPreset: 'typical_adult' },
    greeting: 'Spinning figure-eights on Starlight Frozen Pond! ⛸️',
  },
  {
    id: 'demo-wally',
    name: 'Wally',
    subjectType: 'person',
    outfitId: 'fancy-tux',
    propId: 'frosty-hat',
    styleId: 'frosty',
    zoneId: 'express-tracks',
    x: 454,
    y: 83,
    heightMeta: { mode: 'exact', feet: 6, inches: 0, totalInches: 72, approxPreset: 'tall_adult' },
    greeting: 'All aboard the North Pole Express Cocoa Car! 🚂',
  },
  {
    id: 'demo-biscuit',
    name: 'Biscuit',
    subjectType: 'pet',
    outfitId: 'pet-gingerbread',
    propId: 'pet-bone',
    styleId: 'mix',
    zoneId: 'lane',
    x: 18,
    y: 86,
    heightMeta: { mode: 'pet', petSize: 'small', totalInches: 16 },
    greeting: 'WOOF! Did somebody drop a gingerbread cookie?! 🍪🐾',
  },
  {
    id: 'demo-mochi',
    name: 'Mochi',
    subjectType: 'pet',
    outfitId: 'pet-santa',
    propId: 'pet-bells',
    styleId: 'plush-toy',
    zoneId: 'pond',
    x: 72,
    y: 85,
    heightMeta: { mode: 'pet', petSize: 'medium', totalInches: 23 },
    greeting: 'Snowball fetch champion of Starlight Village! ❄️🐾',
  },
];

const DEMO_SAMPLE_POSTERS = [
  {
    id: 'demo-poster-gingerbread',
    title: 'Greetings from Gingerbread Lane',
    subtitle: 'Sample Keepsake — Bundled Demo',
    districtName: 'Gingerbread Lane',
    url: '/assets/demo/keepsakes/sample-card-gingerbread-lane.jpg',
    imageUrl: '/assets/demo/keepsakes/sample-card-gingerbread-lane.jpg',
    castNames: ['Barnaby', 'Clara', 'Pip', 'Biscuit', 'Mochi'],
    isDemoSample: true,
    sampleLabel: 'Bundled Sample Keepsake',
    createdAt: Date.UTC(2026, 11, 20, 18, 0, 0),
  },
  {
    id: 'demo-poster-chalet',
    title: 'Fireside Cocoa at Alpine Chalet',
    subtitle: 'Sample Keepsake — Bundled Demo',
    districtName: 'Alpine Cocoa Chalet',
    url: '/assets/demo/keepsakes/sample-card-alpine-chalet.jpg',
    imageUrl: '/assets/demo/keepsakes/sample-card-alpine-chalet.jpg',
    castNames: ['Mabel', 'Wally', 'Clara', 'Mochi'],
    isDemoSample: true,
    sampleLabel: 'Bundled Sample Keepsake',
    createdAt: Date.UTC(2026, 11, 21, 19, 30, 0),
  },
  {
    id: 'demo-poster-rink',
    title: 'Winter Night on Starlight Pond',
    subtitle: 'Sample Keepsake — Bundled Demo',
    districtName: 'Starlight Frozen Pond',
    url: '/assets/demo/keepsakes/sample-card-starlight-rink.jpg',
    imageUrl: '/assets/demo/keepsakes/sample-card-starlight-rink.jpg',
    castNames: ['Finn', 'Pip', 'Barnaby', 'Biscuit'],
    isDemoSample: true,
    sampleLabel: 'Bundled Sample Keepsake',
    createdAt: Date.UTC(2026, 11, 22, 20, 15, 0),
  },
];

const DEMO_GUESTBOOK = [
  {
    id: 'demo-gb-1',
    author: 'Barnaby',
    note: 'Welcome to the Holiday World zero-key demo! Try throwing a snowball at Clara or launching Holiday Feud and Santa’s Sketch & Guess.',
    emoji: '🍪',
    createdAt: Date.UTC(2026, 11, 20, 17, 0, 0),
  },
  {
    id: 'demo-gb-2',
    author: 'Clara',
    note: 'Open the Village Map to step inside cozy rooms like the Gingerbread Hearth, Workshop Floor, Express Cocoa Car, and Fireside Cocoa Lounge!',
    emoji: '🎄',
    createdAt: Date.UTC(2026, 11, 21, 18, 0, 0),
  },
  {
    id: 'demo-gb-3',
    author: 'Wally',
    note: 'Tip: Scan the Big Screen QR code with your phone on the same Wi-Fi (or open /join in a second browser tab) to watch real-time Phone-to-TV sync!',
    emoji: '🚂',
    createdAt: Date.UTC(2026, 11, 22, 19, 0, 0),
  },
];

const DEMO_ORNAMENTS = [
  {
    templateId: 'gingerbread',
    title: 'Fresh From the Oven',
    message: 'Warm gingerbread wishes to every developer and holiday host!',
    creatorName: 'Barnaby',
    colorHex: '#a86430',
    accentHex: '#fff6e6',
    pattern: 'icing',
    side: 'front',
    xPct: 42,
    yPct: 48,
  },
  {
    templateId: 'glass-ball',
    title: 'Carolers’ Lantern',
    message: 'May your winter nights glow bright with music and laughter.',
    creatorName: 'Clara',
    colorHex: '#b91c2c',
    accentHex: '#e8bd5a',
    pattern: 'sparkle',
    side: 'front',
    xPct: 58,
    yPct: 42,
  },
  {
    templateId: 'wooden-carved',
    title: 'Workshop Star',
    message: 'Hand-carved in Santa’s Toy Workshop — zero AI keys required!',
    creatorName: 'Pip',
    colorHex: '#8a5228',
    accentHex: '#e8bd5a',
    pattern: 'holly',
    side: 'front',
    xPct: 49,
    yPct: 62,
  },
  {
    templateId: 'snow-globe',
    title: 'Starlight Cocoa Toast',
    message: 'Pull up a chair by the Alpine Chalet fire anytime.',
    creatorName: 'Mabel',
    colorHex: '#1e4e6e',
    accentHex: '#f0c869',
    pattern: 'snowflakes',
    side: 'fireside',
    xPct: 46,
    yPct: 52,
  },
  {
    templateId: 'paw-print',
    title: 'Goodest Gingerbread Pup',
    message: 'Woof! Leave extra cookies by the hearth!',
    creatorName: 'Biscuit',
    colorHex: '#1d6b47',
    accentHex: '#f2c96b',
    pattern: 'sparkle',
    side: 'starlight',
    xPct: 54,
    yPct: 56,
  },
];

function buildDemoCharacters() {
  const now = Date.now();
  return DEMO_CAST_SPEC.map((spec, idx) => {
    const base = `/assets/demo/cast/${spec.id.replace(/^demo-/, '')}`;
    const frames = {
      idle: `${base}/idle.png`,
      wave: `${base}/wave.png`,
      dance: `${base}/dance.png`,
      snowball: `${base}/snowball.png`,
    };
    const wardrobeKey = `${spec.styleId}__${spec.outfitId}__${spec.propId}`;
    return {
      id: spec.id,
      name: spec.name,
      subjectType: spec.subjectType,
      outfitId: spec.outfitId,
      propId: spec.propId,
      styleId: spec.styleId,
      zoneId: spec.zoneId,
      x: spec.x,
      y: spec.y,
      heightMeta: spec.heightMeta,
      heroUrl: frames.idle,
      hiResHeroUrl: frames.idle,
      frames,
      activePose: 'idle',
      demoSample: true,
      greeting: spec.greeting,
      wardrobe: {
        [wardrobeKey]: {
          label: 'Bundled Classic Look',
          outfitId: spec.outfitId,
          propId: spec.propId,
          styleId: spec.styleId,
          heroUrl: frames.idle,
          hiResHeroUrl: frames.idle,
          frames,
          createdAt: now - (8 - idx) * 60000,
        },
      },
      savedLooks: [
        {
          id: `look-${spec.id}-default`,
          label: 'Signature Holiday Look',
          outfitId: spec.outfitId,
          propId: spec.propId,
          styleId: spec.styleId,
          heroUrl: frames.idle,
          frames,
          isDefault: true,
          createdAt: now - (8 - idx) * 60000,
        },
      ],
      createdAt: now - (8 - idx) * 60000,
      updatedAt: now,
    };
  });
}

class DemoIsolationError extends Error {
  constructor(message, { code = 'NON_DEMO_VILLAGE_PROTECTED', status = 403, slug = '' } = {}) {
    super(message);
    this.name = 'DemoIsolationError';
    this.code = code;
    this.status = status;
    this.slug = slug;
  }
}

/**
 * Inspect `<DATA_DIR>/villages/<slug>` directly on disk BEFORE calling store.getVillage()
 * or store.getVillageDir() (which create folders/files as a side effect).
 *
 * Safety invariants:
 * - Absent or completely empty village folder -> safe to seed fresh demo village.
 * - Existing `state.json` with explicit `isDemoVillage === true` -> safe to inspect or reset.
 * - Existing `state.json` where `isDemoVillage !== true` (populated OR empty!) -> HARD REFUSE (403).
 * - Unreadable/corrupt/malformed `state.json`, non-directory path, or existing files without
 *   a verified demo `state.json` -> HARD REFUSE (409 AMBIGUOUS_VILLAGE_STATE).
 */
function inspectExistingVillageForDemo(slug) {
  const villageDir = path.join(store.DATA_DIR, 'villages', slug);
  const stateFile = path.join(villageDir, 'state.json');

  if (!fs.existsSync(villageDir)) {
    return { status: 'absent', villageDir, stateFile, state: null };
  }

  let stat;
  try {
    stat = fs.lstatSync(villageDir);
  } catch (err) {
    throw new DemoIsolationError(
      `Refusing to seed or reset "${slug}": could not inspect existing village path (${err.message}). Existing data was not modified.`,
      { code: 'AMBIGUOUS_VILLAGE_STATE', status: 409, slug }
    );
  }

  if (!stat.isDirectory()) {
    throw new DemoIsolationError(
      `Refusing to seed or reset "${slug}": existing path is not a directory. Existing data was not modified.`,
      { code: 'AMBIGUOUS_VILLAGE_STATE', status: 409, slug }
    );
  }

  let entries;
  try {
    entries = fs.readdirSync(villageDir);
  } catch (err) {
    throw new DemoIsolationError(
      `Refusing to seed or reset "${slug}": could not read existing directory (${err.message}). Existing data was not modified.`,
      { code: 'AMBIGUOUS_VILLAGE_STATE', status: 409, slug }
    );
  }

  if (!fs.existsSync(stateFile)) {
    const hasExistingData = entries.some((name) => {
      const full = path.join(villageDir, name);
      try {
        const st = fs.lstatSync(full);
        if (!st.isDirectory()) return true;
        return fs.readdirSync(full).length > 0;
      } catch (_) {
        return true;
      }
    });
    if (hasExistingData) {
      throw new DemoIsolationError(
        `Refusing to seed or reset "${slug}": directory already contains files without a verified demo state.json. Point Demo Mode to an isolated DATA_DIR (default ./data-demo).`,
        { code: 'AMBIGUOUS_VILLAGE_STATE', status: 409, slug }
      );
    }
    return { status: 'absent', villageDir, stateFile, state: null };
  }

  let parsed;
  try {
    const raw = fs.readFileSync(stateFile, 'utf8');
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new DemoIsolationError(
      `Refusing to seed or reset "${slug}": existing state.json is unreadable or corrupt (${err.message}). Existing data was not modified.`,
      { code: 'AMBIGUOUS_VILLAGE_STATE', status: 409, slug }
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new DemoIsolationError(
      `Refusing to seed or reset "${slug}": existing state.json is malformed. Existing data was not modified.`,
      { code: 'AMBIGUOUS_VILLAGE_STATE', status: 409, slug }
    );
  }

  if (parsed.isDemoVillage !== true) {
    throw new DemoIsolationError(
      `Refusing to overwrite non-demo village "${slug}" in ${store.DATA_DIR}. Existing village data was left completely untouched — use an isolated DATA_DIR (default ./data-demo) for Demo Mode.`,
      { code: 'NON_DEMO_VILLAGE_PROTECTED', status: 403, slug }
    );
  }

  return { status: 'demo', villageDir, stateFile, state: parsed };
}

async function seedDemoVillage(rawSlug = store.DEFAULT_SLUG, { force = false } = {}) {
  const slug = store.sanitizeSlug(rawSlug);

  // ALWAYS inspect disk state first — even when force=true, NEVER touch a non-demo or ambiguous village!
  const inspected = inspectExistingVillageForDemo(slug);

  if (inspected.status === 'demo' && !force) {
    const existingChars = Array.isArray(inspected.state.characters) ? inspected.state.characters.length : 0;
    if (existingChars > 0) {
      return { seeded: false, slug, characterCount: existingChars, dataDir: store.DATA_DIR };
    }
  }

  // Clear old demo scavenger & ornaments cleanly on force reset (only reached for verified demo or absent dirs)
  if (force && inspected.status === 'demo') {
    for (const sub of ['ornaments', 'scavenger']) {
      const target = path.join(inspected.villageDir, sub);
      if (fs.existsSync(target)) {
        fs.rmSync(target, { recursive: true, force: true });
      }
    }
  }

  const state = store.getVillage(slug);
  state.partyTitle = 'Holiday World — Sample Village';
  state.partySubtitle = 'Zero-Key Interactive Demo • Fictional Cast • $0 AI Required';
  state.welcomeNote =
    'Welcome to the Holiday World V2 sample village! Everything here runs 100% locally with zero API keys — throw snowballs, explore 13 snowy scenes & interiors, play Holiday Feud & Santa’s Sketch & Guess, and decorate the Community Tree.';
  state.isDemoVillage = true;
  state.protected = true;
  state.activeScene = 'panorama';
  state.focusDistrict = 0;
  state.characters = buildDemoCharacters();
  state.posters = DEMO_SAMPLE_POSTERS.map((p) => ({ ...p }));
  state.guestbook = DEMO_GUESTBOOK.map((g) => ({ ...g }));
  state.snowballStats = { totalThrown: 0, hitsByChar: {}, thrownByChar: {} };
  state.claimRequests = [];
  state.deletedCharacters = {};
  store.replaceVillageState(slug, state);

  // Seed Community Christmas Tree ornaments if empty
  const existingTree = ornamentStore.getTreeData(slug, ornamentStore.DEFAULT_TREE_YEAR);
  if (!existingTree || !existingTree.ornaments || existingTree.ornaments.length === 0) {
    for (let i = 0; i < DEMO_ORNAMENTS.length; i++) {
      const o = DEMO_ORNAMENTS[i];
      await ornamentStore.createOrnament(
        slug,
        {
          year: ornamentStore.DEFAULT_TREE_YEAR,
          templateId: o.templateId,
          title: o.title,
          message: o.message,
          creatorName: o.creatorName,
          colorHex: o.colorHex,
          accentHex: o.accentHex,
          pattern: o.pattern,
          side: o.side,
          xPct: o.xPct,
          yPct: o.yPct,
          clientRequestId: `demo-seed-ornament-${i + 1}`,
        },
        { callerToken: 'demo-seed', isHostOrAdmin: true }
      );
    }
  }

  // Seed 2 starter Scavenger Hunt discoveries so the Passport shows live progress
  await scavengerStore.recordDiscoveries(slug, {
    discoveryIds: ['gl-candy-door', 'opry-marquee'],
    finderName: 'Barnaby',
    finderKey: 'demo-barnaby',
  });

  return {
    seeded: true,
    slug,
    dataDir: store.DATA_DIR,
    characterCount: state.characters.length,
    posterCount: state.posters.length,
    ornamentCount: DEMO_ORNAMENTS.length,
  };
}

module.exports = {
  DemoIsolationError,
  DEMO_CAST_SPEC,
  DEMO_SAMPLE_POSTERS,
  DEMO_ORNAMENTS,
  buildDemoCharacters,
  inspectExistingVillageForDemo,
  seedDemoVillage,
};
