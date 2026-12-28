#!/usr/bin/env node
'use strict';

/**
 * Cross-platform zero-key Demo Mode launcher (`npm run demo`).
 * Works identically on Linux, macOS, Windows PowerShell/CMD, and Docker.
 */

const path = require('path');

process.env.DEMO_MODE = 'true';
process.env.HOLIDAY_WORLD_SKIP_DOTENV = '1';
if (!process.env.PORT) process.env.PORT = '3000';
if (!process.env.DATA_DIR) {
  process.env.DATA_DIR = path.resolve(process.env.DEMO_DATA_DIR || path.join(__dirname, '..', 'data-demo'));
}
if (!process.env.DEFAULT_VILLAGE_SLUG) process.env.DEFAULT_VILLAGE_SLUG = 'holiday-village';
if (!process.env.REQUIRE_GIFT_CODE) process.env.REQUIRE_GIFT_CODE = 'false';

// Ensure no inherited shell keys accidentally trigger paid calls during demo mode
delete process.env.FAL_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.ELEVENLABS_API_KEY;

const { startServer } = require('../server');
startServer();
