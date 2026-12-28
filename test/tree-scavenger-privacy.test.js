'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');
const WebSocket = require('ws');
const { startTestServer, jsonReq } = require('./helpers');

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

test('Community Tree permissions, Scavenger Hunt, Multi-Client Snowball Sync & Repo Privacy Checks', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.stop());

  await t.test('Community Christmas Tree ornament creation, creator edit protection, and deletion', async () => {
    const tree = await jsonReq(srv.baseUrl, '/api/family/tree');
    assert.equal(tree.status, 200);
    assert.ok((tree.data.ornaments || []).length >= 5, 'Expected starter ornaments seeded on Community Tree');

    // Create a new ornament and capture the device creator cookie
    const created = await jsonReq(srv.baseUrl, '/api/family/ornaments', {
      method: 'POST',
      body: {
        title: 'Starlight Bell',
        creatorName: 'Clara',
        message: 'Warm holiday wishes from across the miles!',
        templateId: 'glass-ball',
        slotIndex: 18,
      },
    });
    assert.equal(created.status, 201);
    const ornamentId = created.data.ornament?.id;
    assert.ok(ornamentId);

    const setCookie = created.headers.get('set-cookie') || '';
    const creatorCookie = setCookie.split(';')[0];
    assert.ok(creatorCookie, 'Creating an ornament should issue a creator device cookie');

    // Another visitor WITHOUT the creator cookie must NOT be allowed to edit or delete it
    const strangerEdit = await jsonReq(srv.baseUrl, `/api/family/ornaments/${ornamentId}`, {
      method: 'PATCH',
      body: { title: 'Hijacked Title' },
    });
    assert.equal(strangerEdit.status, 403);

    const strangerDelete = await jsonReq(srv.baseUrl, `/api/family/ornaments/${ornamentId}`, {
      method: 'DELETE',
    });
    assert.equal(strangerDelete.status, 403);

    // Original creator WITH cookie CAN edit and delete their ornament
    const ownerEdit = await jsonReq(srv.baseUrl, `/api/family/ornaments/${ornamentId}`, {
      method: 'PATCH',
      headers: { Cookie: creatorCookie },
      body: { title: 'Golden Starlight Bell' },
    });
    assert.equal(ownerEdit.status, 200);
    assert.equal(ownerEdit.data.ornament?.title, 'Golden Starlight Bell');

    const ownerDelete = await jsonReq(srv.baseUrl, `/api/family/ornaments/${ornamentId}`, {
      method: 'DELETE',
      headers: { Cookie: creatorCookie },
    });
    assert.equal(ownerDelete.status, 200);
  });

  await t.test('Village Scavenger Hunt tracks discoveries across generic scenes', async () => {
    const initial = await jsonReq(srv.baseUrl, '/api/family/scavenger');
    assert.equal(initial.status, 200);
    const discoveries = initial.data.discoveries || [];
    assert.ok(discoveries.length >= 26, `Expected 26 built-in scavenger hunt discoveries, got ${discoveries.length}`);

    const unfound = discoveries.find((d) => !d.found) || discoveries[0];
    const disc = await jsonReq(srv.baseUrl, '/api/family/scavenger/discover', {
      method: 'POST',
      body: {
        discoveryId: unfound.id,
        finderName: 'Pip',
        finderKey: 'demo-pip',
      },
    });
    assert.equal(disc.status, 200);
    assert.equal(disc.data.ok, true);
  });

  await t.test('Validated snowball throwing rejects missing/self targets and broadcasts explicit target to multiple WS clients', async () => {
    const state = await jsonReq(srv.baseUrl, '/api/state');
    const chars = state.data.state?.characters || [];
    const barnaby = chars.find((c) => c.name === 'Barnaby');
    const clara = chars.find((c) => c.name === 'Clara');
    assert.ok(barnaby && clara);

    // Invalid target must return 404 (never silently substitute a random character!)
    const missing = await jsonReq(srv.baseUrl, `/api/characters/${barnaby.id}/action`, {
      method: 'POST',
      body: { action: 'snowball', targetId: 'does-not-exist-999' },
    });
    assert.equal(missing.status, 404);
    assert.equal(missing.data.code, 'TARGET_NOT_FOUND');

    // Self target must return 400
    const selfRes = await jsonReq(srv.baseUrl, `/api/characters/${barnaby.id}/action`, {
      method: 'POST',
      body: { action: 'snowball', targetId: barnaby.id },
    });
    assert.equal(selfRes.status, 400);
    assert.equal(selfRes.data.code, 'SELF_TARGET');

    // Two connected clients (simulating living-room TV + remote phone) both receive exact targetId
    const ws1 = await connectWs(`${srv.wsUrl}/ws?village=holiday-village`);
    const ws2 = await connectWs(`${srv.wsUrl}/ws?village=holiday-village`);
    t.after(() => {
      ws1.close();
      ws2.close();
    });

    const waitForSnowball = (ws) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for snowball WS event')), 3000);
        ws.on('message', (raw) => {
          try {
            const msg = JSON.parse(raw.toString());
            if (msg.type === 'character:action' && msg.action === 'snowball') {
              clearTimeout(timer);
              resolve(msg);
            }
          } catch (_) {}
        });
      });

    const p1 = waitForSnowball(ws1);
    const p2 = waitForSnowball(ws2);

    const throwRes = await jsonReq(srv.baseUrl, `/api/characters/${barnaby.id}/action`, {
      method: 'POST',
      body: { action: 'snowball', targetId: clara.id, clientRequestId: 'test-sb-001' },
    });
    assert.equal(throwRes.status, 200);
    assert.equal(throwRes.data.ok, true);

    const [ev1, ev2] = await Promise.all([p1, p2]);
    assert.equal(ev1.id, barnaby.id);
    assert.equal(ev1.targetId, clara.id);
    assert.equal(ev2.id, barnaby.id);
    assert.equal(ev2.targetId, clara.id);

    // Duplicate idempotency key deduplicates cleanly
    const dupRes = await jsonReq(srv.baseUrl, `/api/characters/${barnaby.id}/action`, {
      method: 'POST',
      body: { action: 'snowball', targetId: clara.id, clientRequestId: 'test-sb-001' },
    });
    assert.equal(dupRes.status, 200);
    assert.equal(dupRes.data.deduplicated, true);
  });

  await t.test('Repository syntax-check and privacy-check scripts pass cleanly', () => {
    const rootDir = path.resolve(__dirname, '..');
    execFileSync(process.execPath, [path.join(rootDir, 'scripts', 'syntax-check.js')], { stdio: 'pipe' });
    execFileSync(process.execPath, [path.join(rootDir, 'scripts', 'privacy-check.js')], { stdio: 'pipe' });
  });
});
