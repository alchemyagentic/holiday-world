'use strict';

/**
 * Zero-dependency .env loader for Holiday World (`npm start` & CLI scripts).
 * - Compatible with all Node.js >= 20.9.0 without adding external dependencies.
 * - Never overrides environment variables already defined in the shell, Docker, or CI.
 * - Skipped automatically when `HOLIDAY_WORLD_SKIP_DOTENV=1` (used by `npm run demo` and tests).
 */

const fs = require('fs');
const path = require('path');

function parseDotEnv(content) {
  const parsed = {};
  const lines = String(content || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const withoutExport = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIdx = withoutExport.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = withoutExport.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = withoutExport.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') {
        value = value
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\t/g, '\t')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
      }
    } else {
      // Strip trailing inline comment preceded by whitespace
      const hashIdx = value.search(/\s+#/);
      if (hashIdx !== -1) value = value.slice(0, hashIdx).trim();
    }
    parsed[key] = value;
  }
  return parsed;
}

function loadEnvFile(filePath = null) {
  if (process.env.HOLIDAY_WORLD_SKIP_DOTENV === '1') {
    return { loaded: false, skipped: true, keys: [] };
  }
  const resolved = path.resolve(filePath || process.env.ENV_FILE || path.join(__dirname, '..', '.env'));
  if (!fs.existsSync(resolved)) {
    return { loaded: false, path: resolved, keys: [] };
  }
  try {
    const content = fs.readFileSync(resolved, 'utf8');
    const parsed = parseDotEnv(content);
    const loadedKeys = [];
    for (const [k, v] of Object.entries(parsed)) {
      if (process.env[k] === undefined) {
        process.env[k] = v;
        loadedKeys.push(k);
      }
    }
    return { loaded: true, path: resolved, keys: loadedKeys };
  } catch (err) {
    console.warn(`Warning: could not read ${resolved}:`, err.message);
    return { loaded: false, path: resolved, error: err.message, keys: [] };
  }
}

module.exports = { parseDotEnv, loadEnvFile };
