#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TARGETS = ['server.js', 'lib', 'public/js', 'scripts', 'test'];

const jsFiles = [];
function collect(entry) {
  const full = path.join(ROOT, entry);
  if (!fs.existsSync(full)) return;
  const st = fs.statSync(full);
  if (st.isDirectory()) {
    for (const name of fs.readdirSync(full).sort()) {
      collect(path.join(entry, name));
    }
  } else if (entry.endsWith('.js')) {
    jsFiles.push(entry);
  }
}

TARGETS.forEach(collect);

let failed = 0;
for (const rel of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', path.join(ROOT, rel)], { stdio: 'pipe' });
  } catch (err) {
    failed += 1;
    console.error(`SYNTAX ERROR in ${rel}:`);
    console.error(err.stderr?.toString() || err.message);
  }
}

if (failed > 0) {
  console.error(`\n❌ ${failed} file(s) failed syntax verification.`);
  process.exit(1);
}

console.log(`✅ Syntax check passed for all ${jsFiles.length} JavaScript files.`);
