'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { startTestServer, jsonReq } = require('./helpers');

const ROOT = path.resolve(__dirname, '..');

function snapshotTreeHashes(dir) {
  const out = {};
  function walk(cur) {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(cur, ent.name);
      const rel = path.relative(dir, full).split(path.sep).join('/');
      if (ent.isDirectory()) {
        walk(full);
      } else {
        const buf = fs.readFileSync(full);
        out[rel] = { size: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
      }
    }
  }
  if (fs.existsSync(dir)) walk(dir);
  return out;
}

function runNodeScript(scriptRel, args = [], extraEnv = {}) {
  const env = {
    ...process.env,
    HOLIDAY_WORLD_SKIP_DOTENV: '1',
    ...extraEnv,
  };
  return spawnSync(process.execPath, [path.join(ROOT, scriptRel), ...args], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    timeout: 15000,
  });
}

test('Demo data isolation, global $15 spend cap (VIP + concurrent + denied dispatch), and Developer Quickstart (.env + PUBLIC_URL + LAN QR)', async (t) => {
  await t.test('Demo Mode defaults to isolated data-demo directory separate from real village data', () => {
    const res = spawnSync(
      process.execPath,
      [
        '-e',
        `
        const compliance = require('./lib/compliance');
        console.log(JSON.stringify({ dir: compliance.getDefaultDataDir(), demo: compliance.isDemoMode() }));
      `,
      ],
      {
        cwd: ROOT,
        env: { PATH: process.env.PATH, HOME: process.env.HOME, DEMO_MODE: 'true' },
        encoding: 'utf8',
      }
    );
    assert.equal(res.status, 0, res.stderr);
    const demoInfo = JSON.parse(res.stdout.trim());
    assert.equal(demoInfo.demo, true);
    assert.equal(path.basename(demoInfo.dir), 'data-demo');

    const resProd = spawnSync(
      process.execPath,
      [
        '-e',
        `
        const compliance = require('./lib/compliance');
        console.log(JSON.stringify({ dir: compliance.getDefaultDataDir(), demo: compliance.isDemoMode() }));
      `,
      ],
      {
        cwd: ROOT,
        env: { PATH: process.env.PATH, HOME: process.env.HOME, DEMO_MODE: 'false' },
        encoding: 'utf8',
      }
    );
    assert.equal(resProd.status, 0, resProd.stderr);
    const prodInfo = JSON.parse(resProd.stdout.trim());
    assert.equal(prodInfo.demo, false);
    assert.equal(path.basename(prodInfo.dir), 'data');
    assert.notEqual(demoInfo.dir, prodInfo.dir);
  });

  await t.test('Populated non-demo village is preserved byte-for-byte across CLI, --reset, and Demo Mode server startup', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-nondemo-populated-'));
    t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const vDir = path.join(tmpDir, 'villages', 'holiday-village');
    fs.mkdirSync(path.join(vDir, 'uploads'), { recursive: true });
    fs.mkdirSync(path.join(vDir, 'ornaments', '2026'), { recursive: true });
    fs.writeFileSync(
      path.join(vDir, 'state.json'),
      JSON.stringify(
        {
          slug: 'holiday-village',
          partyTitle: 'Synthetic Real Village',
          characters: [{ id: 'real-1', name: 'Alex' }],
          posters: [{ id: 'real-card-1', title: 'Keep This Real Card', url: '/media/holiday-village/card.jpg' }],
          guestbook: [{ id: 'gb-1', author: 'Alex', message: 'Do not delete me!' }],
        },
        null,
        2
      ),
      'utf8'
    );
    fs.writeFileSync(path.join(vDir, 'uploads', 'real-photo.bin'), Buffer.from('REAL_PHOTO_BYTES_001'));
    fs.writeFileSync(
      path.join(vDir, 'ornaments', '2026', 'ornaments.json'),
      JSON.stringify({ ornaments: [{ id: 'real-orn-1', title: 'Heirloom Star' }] }),
      'utf8'
    );

    const before = snapshotTreeHashes(tmpDir);

    // 1. CLI normal seed must refuse
    const cliNormal = runNodeScript('scripts/seed-demo.js', [], { DATA_DIR: tmpDir });
    assert.notEqual(cliNormal.status, 0, 'CLI seed must refuse populated non-demo village');
    assert.match(cliNormal.stderr, /Refusing to overwrite non-demo village/i);

    // 2. CLI forced --reset must ALSO refuse
    const cliForce = runNodeScript('scripts/seed-demo.js', ['--reset'], { DATA_DIR: tmpDir });
    assert.notEqual(cliForce.status, 0, 'CLI --reset must refuse populated non-demo village even with force');
    assert.match(cliForce.stderr, /Refusing to overwrite non-demo village/i);

    // 3. Demo Mode server startup pointed at the same DATA_DIR must refuse and exit cleanly without modifying data
    const demoBoot = runNodeScript('server.js', [], {
      DATA_DIR: tmpDir,
      DEMO_MODE: 'true',
      PORT: '0',
    });
    assert.notEqual(demoBoot.status, 0, 'Demo Mode startup must refuse to overwrite existing non-demo village');
    assert.match(demoBoot.stderr, /Refusing to overwrite non-demo village/i);

    const after = snapshotTreeHashes(tmpDir);
    assert.deepEqual(after, before, 'Every file in populated non-demo village must remain identical byte-for-byte');
  });

  await t.test('Empty non-demo village (0 characters, existing cards) is preserved byte-for-byte on Demo startup and --reset', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-nondemo-empty-'));
    t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const vDir = path.join(tmpDir, 'villages', 'holiday-village');
    fs.mkdirSync(vDir, { recursive: true });
    fs.writeFileSync(
      path.join(vDir, 'state.json'),
      JSON.stringify(
        {
          slug: 'holiday-village',
          partyTitle: 'Brand New Empty Self-Hosted Village',
          characters: [],
          posters: [{ id: 'custom-card-only', title: 'Saved Card Before Any Characters', url: '/media/holiday-village/c.jpg' }],
        },
        null,
        2
      ),
      'utf8'
    );

    const before = snapshotTreeHashes(tmpDir);

    const cliNormal = runNodeScript('scripts/seed-demo.js', [], { DATA_DIR: tmpDir });
    assert.notEqual(cliNormal.status, 0, 'Normal demo seed must refuse empty non-demo village');

    const cliReset = runNodeScript('scripts/seed-demo.js', ['--reset'], { DATA_DIR: tmpDir });
    assert.notEqual(cliReset.status, 0, 'Forced demo reset must refuse empty non-demo village');

    const demoBoot = runNodeScript('server.js', [], { DATA_DIR: tmpDir, DEMO_MODE: 'true', PORT: '0' });
    assert.notEqual(demoBoot.status, 0, 'Demo server startup must refuse empty non-demo village');

    const after = snapshotTreeHashes(tmpDir);
    assert.deepEqual(after, before, 'Empty non-demo village state.json must be preserved byte-for-byte');
  });

  await t.test('Ambiguous or unreadable village state (corrupt JSON or orphan files without state.json) is refused byte-for-byte', () => {
    // Case A: Corrupt JSON state.json
    const tmpCorrupt = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-ambiguous-corrupt-'));
    t.after(() => fs.rmSync(tmpCorrupt, { recursive: true, force: true }));
    const vCorrupt = path.join(tmpCorrupt, 'villages', 'holiday-village');
    fs.mkdirSync(vCorrupt, { recursive: true });
    fs.writeFileSync(path.join(vCorrupt, 'state.json'), '{not-valid-json', 'utf8');
    const beforeCorrupt = snapshotTreeHashes(tmpCorrupt);

    const r1 = runNodeScript('scripts/seed-demo.js', ['--reset'], { DATA_DIR: tmpCorrupt });
    assert.notEqual(r1.status, 0);
    assert.match(r1.stderr, /unreadable or corrupt/i);
    assert.deepEqual(snapshotTreeHashes(tmpCorrupt), beforeCorrupt);

    // Case B: Non-empty folder with uploads but no state.json
    const tmpOrphan = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-ambiguous-orphan-'));
    t.after(() => fs.rmSync(tmpOrphan, { recursive: true, force: true }));
    const vOrphan = path.join(tmpOrphan, 'villages', 'holiday-village', 'uploads');
    fs.mkdirSync(vOrphan, { recursive: true });
    fs.writeFileSync(path.join(vOrphan, 'keepsake.bin'), Buffer.from('ORPHAN_MEDIA_BYTES'));
    const beforeOrphan = snapshotTreeHashes(tmpOrphan);

    const r2 = runNodeScript('scripts/seed-demo.js', ['--reset'], { DATA_DIR: tmpOrphan });
    assert.notEqual(r2.status, 0);
    assert.match(r2.stderr, /without a verified demo state\.json/i);
    assert.deepEqual(snapshotTreeHashes(tmpOrphan), beforeOrphan);
  });

  await t.test('Global $15 daily spend cap applies to ALL villages (including VIP), handles 0/invalid values, and blocks concurrent overflows', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-spend-cap-'));
    t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const prevDataDir = process.env.DATA_DIR;
    const prevCap = process.env.DAILY_SPEND_CAP_USD;
    const prevDemo = process.env.DEMO_MODE;
    t.after(() => {
      if (prevDataDir === undefined) delete process.env.DATA_DIR;
      else process.env.DATA_DIR = prevDataDir;
      if (prevCap === undefined) delete process.env.DAILY_SPEND_CAP_USD;
      else process.env.DAILY_SPEND_CAP_USD = prevCap;
      if (prevDemo === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = prevDemo;
    });

    process.env.DATA_DIR = tmpDir;
    process.env.DEMO_MODE = 'false';
    const giftPass = require('../lib/gift-pass');

    const vipVillage = { slug: 'holiday-village', protected: true, giftMeta: { tier: 'vip' }, giftUsage: {} };
    const deluxeVillage = { slug: 'friends-village', protected: false, giftMeta: { tier: 'deluxe' }, giftUsage: {} };

    // 1. Default cap when unset is strictly $15
    delete process.env.DAILY_SPEND_CAP_USD;
    const defCfg = giftPass.getDailySpendCapConfig();
    assert.equal(defCfg.capUsd, 15);
    assert.equal(defCfg.valid, true);
    assert.equal(defCfg.source, 'default');
    assert.equal(giftPass.getDailySpendCapUsd(), 15);

    // 2. Invalid values fail closed with 503 on BOTH VIP and Deluxe
    for (const bad of ['abc', '-5', 'NaN', 'Infinity']) {
      process.env.DAILY_SPEND_CAP_USD = bad;
      const badCfg = giftPass.getDailySpendCapConfig();
      assert.equal(badCfg.valid, false, `Expected invalid config for "${bad}"`);
      assert.equal(badCfg.capUsd, 0);
      const deniedVip = giftPass.reserveAction({ village: vipVillage, action: 'posters', estCostUsd: 0.12 });
      assert.equal(deniedVip.allowed, false);
      assert.equal(deniedVip.status, 503);
      assert.equal(deniedVip.failClosed, true);
      assert.equal(deniedVip.invalidSpendCap, true);
    }

    // 3. Explicit 0 pauses all paid AI with 429
    process.env.DAILY_SPEND_CAP_USD = '0';
    const zeroCfg = giftPass.getDailySpendCapConfig();
    assert.equal(zeroCfg.valid, true);
    assert.equal(zeroCfg.zeroCap, true);
    const deniedZero = giftPass.reserveAction({ village: vipVillage, action: 'posters', estCostUsd: 0.01 });
    assert.equal(deniedZero.allowed, false);
    assert.equal(deniedZero.status, 429);
    assert.equal(deniedZero.dailyCapReached, true);

    // 4. $0.25 reservation against $0.10 cap MUST be rejected on BOTH Deluxe AND default VIP village!
    process.env.DAILY_SPEND_CAP_USD = '0.10';
    const deluxeDenied = giftPass.reserveAction({ village: deluxeVillage, action: 'characters', estCostUsd: 0.25 });
    assert.equal(deluxeDenied.allowed, false);
    assert.equal(deluxeDenied.status, 429);
    assert.equal(deluxeDenied.dailyCapReached, true);

    const vipDenied = giftPass.reserveAction({ village: vipVillage, action: 'characters', estCostUsd: 0.25 });
    assert.equal(vipDenied.allowed, false, 'Default VIP village MUST respect DAILY_SPEND_CAP_USD');
    assert.equal(vipDenied.status, 429);
    assert.equal(vipDenied.dailyCapReached, true);

    const quotaDeniedVip = giftPass.checkQuota(vipVillage, 'characters');
    assert.equal(quotaDeniedVip.allowed, false, 'checkQuota on VIP village must also obey global DAILY_SPEND_CAP_USD');
    assert.equal(quotaDeniedVip.status, 429);

    // 5. Concurrent reservations against a $0.30 cap: 4 parallel $0.12 reservations -> strictly 2 allowed, 2 denied
    process.env.DAILY_SPEND_CAP_USD = '0.30';
    const concurrentResults = await Promise.all(
      [1, 2, 3, 4].map((i) =>
        Promise.resolve().then(() =>
          giftPass.reserveAction({
            village: vipVillage,
            action: 'posters',
            estCostUsd: 0.12,
            dedupeKey: `concurrent-poster-${i}`,
          })
        )
      )
    );
    const allowed = concurrentResults.filter((r) => r.allowed);
    const rejected = concurrentResults.filter((r) => !r.allowed);
    assert.equal(allowed.length, 2, `Expected exactly 2 reservations under $0.30 cap, got ${allowed.length}`);
    assert.equal(rejected.length, 2, `Expected 2 rejected reservations over $0.30 cap, got ${rejected.length}`);
    for (const r of rejected) {
      assert.equal(r.status, 429);
      assert.equal(r.dailyCapReached, true);
    }

    // Releasing one reservation frees room for one more $0.12 reservation; committing keeps it counted globally!
    giftPass.commitReservation(allowed[0].reservationId, 0.12, 'test-commit');
    giftPass.releaseReservation(allowed[1].reservationId, 'test-release');
    const afterRelease = giftPass.reserveAction({
      village: vipVillage,
      action: 'posters',
      estCostUsd: 0.12,
      dedupeKey: 'after-release-ok',
    });
    assert.equal(afterRelease.allowed, true);
    const overAfterCommit = giftPass.reserveAction({
      village: deluxeVillage,
      action: 'posters',
      estCostUsd: 0.12,
      dedupeKey: 'cross-village-over-cap',
    });
    assert.equal(overAfterCommit.allowed, false, 'Committed VIP spend + pending reservation must count globally across all villages');
    assert.equal(overAfterCommit.status, 429);
  });

  await t.test('Provider dispatch is strictly prevented when global DAILY_SPEND_CAP_USD rejects a VIP village request', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-denied-dispatch-'));
    t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // Run in isolated child process with stubbed fal/fetch spies to prove ZERO provider calls happen over HTTP
    const script = `
      const assert = require('node:assert/strict');
      const http = require('node:http');
      let providerCalls = 0;
      const origFetch = global.fetch;
      global.fetch = async (url, opts) => {
        const u = String(url || '');
        if (!u.startsWith('http://127.0.0.1:')) {
          providerCalls++;
          throw new Error('External provider should never be called when spend cap rejects: ' + u);
        }
        return origFetch(url, opts);
      };

      const engine = require('./lib/character-engine');
      engine.forgeCustomDistrict = async () => {
        providerCalls++;
        throw new Error('forgeCustomDistrict should never be invoked when over spend cap');
      };

      const { app } = require('./server');
      (async () => {
        const srv = http.createServer(app);
        await new Promise((r) => srv.listen(0, '127.0.0.1', r));
        const port = srv.address().port;
        try {
          // 1. Custom district ($0.12) on default VIP village against $0.10 cap -> 429, 0 provider calls
          const dRes = await origFetch('http://127.0.0.1:' + port + '/api/districts/expand', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: 'Frosty Square', prompt: 'Cozy snowy square' }),
          });
          const dJson = await dRes.json();
          assert.equal(dRes.status, 429, 'Expected 429 on VIP custom district above $0.10 cap, got ' + dRes.status + ': ' + JSON.stringify(dJson));
          assert.equal(dJson.dailyCapReached, true);

          // 2. Zero cap blocks Ask Santa / AI endpoints too with 0 provider calls
          process.env.DAILY_SPEND_CAP_USD = '0';
          const dResZero = await origFetch('http://127.0.0.1:' + port + '/api/districts/expand', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: 'Zero Cap Square', prompt: 'Snowy square' }),
          });
          const dZeroJson = await dResZero.json();
          assert.equal(dResZero.status, 429);
          assert.equal(dZeroJson.dailyCapReached, true);
          assert.equal(providerCalls, 0, 'Expected 0 provider dispatches when blocked by cap, got ' + providerCalls);
          process.stdout.write(JSON.stringify({ ok: true, districtStatus: dRes.status, zeroCapStatus: dResZero.status, providerCalls }) + '\\n');
        } finally {
          if (typeof srv.closeIdleConnections === 'function') srv.closeIdleConnections();
          await new Promise((resolve) => srv.close(resolve));
        }
      })().catch((err) => {
        console.error(err);
        process.exitCode = 1;
      });
    `;

    const res = spawnSync(process.execPath, ['-e', script], {
      cwd: ROOT,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        DATA_DIR: tmpDir,
        DEMO_MODE: 'false',
        HOLIDAY_WORLD_SKIP_DOTENV: '1',
        FAL_KEY: 'synthetic-test-key-never-dispatched',
        GEMINI_API_KEY: 'synthetic-test-key-never-dispatched',
        DAILY_SPEND_CAP_USD: '0.10',
      },
      encoding: 'utf8',
      timeout: 15000,
    });
    assert.equal(res.status, 0, `Denied dispatch subtest failed:\nSTDOUT: ${res.stdout}\nSTDERR: ${res.stderr}`);
    const lastLine = res.stdout.trim().split('\n').pop();
    const parsed = JSON.parse(lastLine);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.districtStatus, 429);
    assert.equal(parsed.zeroCapStatus, 429);
    assert.equal(parsed.providerCalls, 0);
  });

  await t.test('Developer Quickstart: .env auto-loads on server start, PUBLIC_URL controls QR links, and localhost QR emits LAN warning', async () => {
    const net = require('net');
    const { spawn } = require('child_process');
    const tmpEnvDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-dotenv-test-'));
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-dotenv-data-'));
    t.after(() => {
      fs.rmSync(tmpEnvDir, { recursive: true, force: true });
      fs.rmSync(dataDir, { recursive: true, force: true });
    });

    const envFile = path.join(tmpEnvDir, '.env');
    fs.writeFileSync(
      envFile,
      [
        '# Synthetic .env test fixture',
        'DEMO_MODE=false',
        'PUBLIC_URL=https://holiday-lan.example:8443',
        'ADMIN_KEY=test-admin-secret-from-dotenv-2026',
        'DAILY_SPEND_CAP_USD=12.5',
      ].join('\n'),
      'utf8'
    );

    // 1. Verify lib/load-env.js loads values without overriding explicit shell vars
    const { loadEnvFile } = require('../lib/load-env');
    const prevSkip = process.env.HOLIDAY_WORLD_SKIP_DOTENV;
    const prevTestVar = process.env.HW_DOTENV_TEST_KEY;
    const prevPreSet = process.env.HW_DOTENV_PRESET_KEY;
    t.after(() => {
      if (prevSkip === undefined) delete process.env.HOLIDAY_WORLD_SKIP_DOTENV;
      else process.env.HOLIDAY_WORLD_SKIP_DOTENV = prevSkip;
      if (prevTestVar === undefined) delete process.env.HW_DOTENV_TEST_KEY;
      else process.env.HW_DOTENV_TEST_KEY = prevTestVar;
      if (prevPreSet === undefined) delete process.env.HW_DOTENV_PRESET_KEY;
      else process.env.HW_DOTENV_PRESET_KEY = prevPreSet;
    });
    const envFile2 = path.join(tmpEnvDir, 'second.env');
    fs.writeFileSync(envFile2, 'HW_DOTENV_TEST_KEY="loaded-value"\nHW_DOTENV_PRESET_KEY=from-file\n', 'utf8');
    delete process.env.HOLIDAY_WORLD_SKIP_DOTENV;
    delete process.env.HW_DOTENV_TEST_KEY;
    process.env.HW_DOTENV_PRESET_KEY = 'from-shell';
    const loaded = loadEnvFile(envFile2);
    assert.equal(loaded.loaded, true);
    assert.equal(process.env.HW_DOTENV_TEST_KEY, 'loaded-value');
    assert.equal(process.env.HW_DOTENV_PRESET_KEY, 'from-shell', 'Explicit shell env must never be overridden by .env');

    // 2. Spawn real server.js with ONLY PATH, HOME, PORT, DATA_DIR, ENV_FILE — ZERO shell PUBLIC_URL/ADMIN_KEY/DEMO_MODE/DAILY_SPEND_CAP_USD!
    const port = await new Promise((resolve, reject) => {
      const s = net.createServer();
      s.listen(0, '127.0.0.1', () => {
        const p = s.address().port;
        s.close(() => resolve(p));
      });
      s.on('error', reject);
    });
    const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
      cwd: ROOT,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        PORT: String(port),
        DATA_DIR: dataDir,
        ENV_FILE: envFile,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let logs = '';
    child.stdout.on('data', (d) => { logs += d.toString(); });
    child.stderr.on('data', (d) => { logs += d.toString(); });
    t.after(async () => {
      if (child.exitCode === null) {
        child.kill('SIGTERM');
        await new Promise((r) => child.once('exit', r));
      }
    });

    const baseUrl = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 12000;
    let healthy = false;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) throw new Error(`dotenv server exited early:\n${logs}`);
      try {
        const h = await fetch(`${baseUrl}/health`);
        await h.text();
        if (h.ok) {
          healthy = true;
          break;
        }
      } catch (_) {}
      await new Promise((r) => setTimeout(r, 120));
    }
    assert.equal(healthy, true, `Server failed to boot with .env:\n${logs}`);

    // Verify DEMO_MODE=false came from .env
    const health = await jsonReq(baseUrl, '/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.demoMode, false, 'DEMO_MODE=false must be loaded directly from .env');

    // Verify PUBLIC_URL from .env controls /api/qr and /api/state with zero localhost warning
    const qrWithPublic = await fetch(`${baseUrl}/api/qr`);
    await qrWithPublic.arrayBuffer();
    assert.equal(qrWithPublic.status, 200);
    assert.equal(qrWithPublic.headers.get('x-holiday-world-qr-target'), 'https://holiday-lan.example:8443/join');
    assert.equal(qrWithPublic.headers.get('x-holiday-world-qr-warning'), null);

    const stateWithPublic = await jsonReq(baseUrl, '/api/state');
    assert.equal(stateWithPublic.status, 200);
    assert.equal(stateWithPublic.data.joinUrl, 'https://holiday-lan.example:8443/join');
    assert.equal(stateWithPublic.data.networkInfo?.usingPublicUrl, true);
    assert.equal(stateWithPublic.data.networkInfo?.isLocalhost, false);

    // Verify ADMIN_KEY from .env unlocks /api/admin/session AND DAILY_SPEND_CAP_USD=12.5 was loaded!
    const adminLogin = await jsonReq(baseUrl, '/api/admin/session', {
      method: 'POST',
      body: { code: 'test-admin-secret-from-dotenv-2026' },
    });
    assert.equal(adminLogin.status, 200, 'ADMIN_KEY loaded from .env must authenticate admin session');
    const adminCookie = (adminLogin.headers.get('set-cookie') || '').split(';')[0];
    const overview = await jsonReq(baseUrl, '/api/admin/gifts', { headers: { Cookie: adminCookie } });
    assert.equal(overview.status, 200);
    assert.equal(overview.data.budget?.dailySpendCapUsd, 12.5, 'DAILY_SPEND_CAP_USD=12.5 must load from .env');

    // 3. Without PUBLIC_URL, accessing via 127.0.0.1 triggers localhost QR warning + accurate demo-mode guidance
    const srvLocal = await startTestServer({ DEMO_MODE: 'true' });
    t.after(() => srvLocal.stop());

    const qrLocal = await fetch(`${srvLocal.baseUrl}/api/qr`);
    await qrLocal.arrayBuffer();
    assert.equal(qrLocal.status, 200);
    assert.equal(qrLocal.headers.get('x-holiday-world-qr-warning'), 'localhost-unreachable-from-phones');
    assert.match(qrLocal.headers.get('x-holiday-world-qr-target') || '', /^http:\/\/127\.0\.0\.1:\d+\/join$/);

    const stateLocal = await jsonReq(srvLocal.baseUrl, '/api/state');
    assert.equal(stateLocal.status, 200);
    assert.equal(stateLocal.data.networkInfo?.isLocalhost, true);
    assert.match(String(stateLocal.data.networkInfo?.warning || ''), /PUBLIC_URL/);
    assert.match(String(stateLocal.data.networkInfo?.warning || ''), /npm run demo skips \.env/);

    // 4. Verify .env.example leaves DATA_DIR blank so Docker volumes (/data & /data-demo) are never overridden
    const { parseDotEnv } = require('../lib/load-env');
    const envExample = parseDotEnv(fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8'));
    assert.equal(envExample.DATA_DIR, '', '.env.example must leave DATA_DIR blank by default so Docker volumes persist');
    assert.equal(envExample.DAILY_SPEND_CAP_USD, '15', '.env.example must default DAILY_SPEND_CAP_USD to 15');

    const prevVars = {
      DATA_DIR: process.env.DATA_DIR,
      DEMO_MODE: process.env.DEMO_MODE,
      DEFAULT_DATA_DIR: process.env.DEFAULT_DATA_DIR,
      DEMO_DATA_DIR: process.env.DEMO_DATA_DIR,
    };
    t.after(() => {
      for (const [k, v] of Object.entries(prevVars)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    });
    const compliance = require('../lib/compliance');
    process.env.DATA_DIR = envExample.DATA_DIR; // '' (blank, simulating `cp .env.example .env`)
    process.env.DEFAULT_DATA_DIR = '/data';
    process.env.DEMO_DATA_DIR = '/data-demo';
    process.env.DEMO_MODE = 'true';
    assert.equal(compliance.getDefaultDataDir(), path.resolve('/data-demo'), 'Docker demo mode must resolve to /data-demo even with copied .env');
    process.env.DEMO_MODE = 'false';
    assert.equal(compliance.getDefaultDataDir(), path.resolve('/data'), 'Docker normal mode must resolve to /data even with copied .env');
    process.env.DATA_DIR = '/custom-holiday-storage';
    assert.equal(compliance.getDefaultDataDir(), path.resolve('/custom-holiday-storage'), 'Intentional custom DATA_DIR override must still win');
  });
});
