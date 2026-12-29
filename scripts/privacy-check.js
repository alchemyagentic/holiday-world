#!/usr/bin/env node
'use strict';

/**
 * Automated Open-Source Hygiene, Secret, Asset-Link & Metadata Audit
 * Run via: npm run check:privacy
 *
 * Ensures the public repository contains:
 *   1. Zero hardcoded API keys, tokens, private passwords, or fallback production gift codes
 *   2. Zero broken /assets/... references across server, lib, public HTML/CSS/JS, or scripts
 *   3. Zero forbidden environment, data, or private asset directories
 *   4. Zero stray EXIF/XMP/IPTC/PNG text chunks on bundled images
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const TEXT_EXTENSIONS = new Set(['.js', '.json', '.html', '.css', '.md', '.yml', '.yaml', '.env', '.example', '.txt']);
const SKIP_DIRS = new Set(['.git', 'node_modules', 'data', 'data-demo']);
const SKIP_FILES = new Set(['package-lock.json', 'scripts/privacy-check.js']);

const FORBIDDEN_PATTERNS = [
  {
    label: 'Hardcoded API key or OAuth token literal',
    re: /(sk_live_|sk-[a-zA-Z0-9]{20,}|AIza[0-9A-Za-z_-]{35}|fal_key_[a-zA-Z0-9]{16,}|ghp_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{20,}|xox[baprs]-[0-9a-zA-Z-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/,
  },
  {
    label: 'Hardcoded non-empty GIFT_CODE or ADMIN_KEY default in template',
    re: /^(?:GIFT_CODE|ADMIN_KEY|FAL_KEY|GEMINI_API_KEY|ELEVENLABS_API_KEY)=[^\s#]+/m,
  },
  {
    label: 'Unscrubbed private asset or audio route reference',
    re: /(studio-samples|style-refs\/|\/api\/family\/music)/i,
  },
];

const FORBIDDEN_PATHS = [
  '.env',
  '.env.local',
  '.env.production',
  'public/assets/studio-samples',
  'public/assets/style-refs',
];

const findings = [];

// 1. Check forbidden paths
for (const rel of FORBIDDEN_PATHS) {
  if (fs.existsSync(path.join(ROOT, rel))) {
    findings.push(`FORBIDDEN PATH EXISTS: ${rel}`);
  }
}

// 2. Walk text files for secret/hygiene patterns + broken /assets/ references
const assetRefs = new Set();
const checkedFiles = [];
const imageFiles = [];

function walk(dirRel) {
  const full = path.join(ROOT, dirRel);
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const rel = dirRel ? path.join(dirRel, entry.name) : entry.name;
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(rel);
      continue;
    }
    const posixRel = rel.split(path.sep).join('/');
    if (SKIP_FILES.has(posixRel)) continue;
    const ext = path.extname(entry.name).toLowerCase();

    if (['.png', '.jpg', '.jpeg'].includes(ext) && (posixRel.startsWith('public/assets/') || posixRel.startsWith('docs/screenshots/'))) {
      imageFiles.push(posixRel);
      continue;
    }

    const isSpecialText = entry.name === '.env.example' || entry.name === 'Dockerfile' || entry.name === 'LICENSE';
    if (!TEXT_EXTENSIONS.has(ext) && !isSpecialText) continue;

    checkedFiles.push(posixRel);
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const lines = content.split(/\r?\n/);

    lines.forEach((line, idx) => {
      for (const pat of FORBIDDEN_PATTERNS) {
        if (pat.re.test(line)) {
          findings.push(`${pat.label} in ${posixRel}:${idx + 1} -> ${line.trim().slice(0, 120)}`);
        }
      }
    });

    // Check /assets/... references in source code
    if (/\.(js|html|css)$/.test(posixRel)) {
      const matches = content.match(/\/assets\/[a-zA-Z0-9_.\-/]+\.(?:png|jpg|jpeg|webp|svg|mp3|m4a|wav|gif|glb)/g) || [];
      for (const m of matches) {
        assetRefs.add(m);
        const onDisk = path.join(ROOT, 'public', m);
        if (!fs.existsSync(onDisk)) {
          findings.push(`BROKEN ASSET LINK in ${posixRel} -> ${m}`);
        }
      }
    }
  }
}

walk('');

// 3. Check raw binary metadata chunks on all bundled images & screenshots
for (const posixRel of imageFiles) {
  const buf = fs.readFileSync(path.join(ROOT, posixRel));
  const ext = path.extname(posixRel).toLowerCase();
  if (ext === '.png') {
    let off = 8;
    while (off + 12 <= buf.length) {
      const len = buf.readUInt32BE(off);
      const type = buf.toString('ascii', off + 4, off + 8);
      if (['tEXt', 'iTXt', 'zTXt', 'eXIf'].includes(type)) {
        findings.push(`PNG METADATA CHUNK (${type}) in ${posixRel}`);
      }
      off += 12 + len;
    }
  } else if (ext === '.jpg' || ext === '.jpeg') {
    let off = 2;
    while (off + 4 <= buf.length && buf[off] === 0xff) {
      const marker = buf[off + 1];
      if (marker === 0xda || marker === 0xd9) break;
      const len = buf.readUInt16BE(off + 2);
      if (marker === 0xfe || (marker >= 0xe1 && marker <= 0xef && marker !== 0xe2)) {
        findings.push(`JPEG METADATA SEGMENT (0x${marker.toString(16)}) in ${posixRel}`);
      }
      off += 2 + len;
    }
  }
}

if (findings.length > 0) {
  console.error(`❌ Privacy & hygiene audit FAILED with ${findings.length} finding(s):`);
  for (const f of findings) console.error('  -', f);
  process.exit(1);
}

console.log(
  `✅ Privacy, secret, metadata & asset-link audit passed (${checkedFiles.length} text files, ${imageFiles.length} images, ${assetRefs.size} unique /assets/ links verified, 0 findings).`
);
