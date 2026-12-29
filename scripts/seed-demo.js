#!/usr/bin/env node
'use strict';

/**
 * Standalone CLI to seed or reset the fictional demo village on disk (`npm run seed:demo`).
 */

const path = require('path');

// Always operate in Demo Mode on the isolated demo data directory unless caller explicitly sets DATA_DIR
process.env.DEMO_MODE = 'true';
if (!process.env.DATA_DIR) {
  process.env.DATA_DIR = path.resolve(process.env.DEMO_DATA_DIR || path.join(__dirname, '..', 'data-demo'));
}

const { seedDemoVillage, DemoIsolationError } = require('../lib/demo-seed');
const store = require('../lib/store');

const force = process.argv.includes('--force') || process.argv.includes('--reset');
const slugArg = process.argv.find((a) => a.startsWith('--slug='));
const slug = slugArg ? slugArg.split('=')[1] : store.DEFAULT_SLUG;

seedDemoVillage(slug, { force })
  .then((res) => {
    console.log(
      res.seeded
        ? `✅ Seeded zero-key demo village "${res.slug}" in ${res.dataDir} (${res.characterCount} fictional characters, ${res.posterCount} sample cards, ${res.ornamentCount} tree ornaments).`
        : `ℹ️ Demo village "${res.slug}" in ${res.dataDir} already has ${res.characterCount} characters (pass --reset to reset this demo village).`
    );
  })
  .catch((err) => {
    if (err instanceof DemoIsolationError || err?.name === 'DemoIsolationError') {
      console.error(`🛡️ ${err.message}`);
    } else {
      console.error('Failed to seed demo village:', err);
    }
    process.exit(1);
  });
