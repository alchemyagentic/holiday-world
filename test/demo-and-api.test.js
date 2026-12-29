'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, jsonReq } = require('./helpers');
const toyboxLaunch = require('../lib/toybox-launch');

test('Zero-Key Demo Mode boot, state seeding, paid-AI blocking, height editing, reset & Toybox adapter', async (t) => {
  const adminKey = 'test-admin-key-at-least-24-chars-long';
  const srv = await startTestServer({ ADMIN_KEY: adminKey });
  t.after(() => srv.stop());

  await t.test('GET /health responds ok', async () => {
    const res = await jsonReq(srv.baseUrl, '/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.ok, true);
  });

  await t.test('GET /api/state returns seeded fictional demo cast, badged sample keepsakes, and demoMode=true', async () => {
    const res = await jsonReq(srv.baseUrl, '/api/state');
    assert.equal(res.status, 200);
    assert.equal(res.data.demoMode, true);
    assert.equal(res.data.state?.slug, 'holiday-village');
    assert.equal(res.data.ai?.ready, false);

    const names = (res.data.state?.characters || []).map((c) => c.name).sort();
    assert.deepEqual(names, ['Barnaby', 'Biscuit', 'Clara', 'Finn', 'Mabel', 'Mochi', 'Pip', 'Wally']);

    const posters = res.data.state?.posters || [];
    assert.ok(posters.length >= 3, 'Expected at least 3 bundled sample keepsake cards');
    for (const p of posters) {
      assert.equal(p.isDemoSample, true, 'Every seeded demo card must carry isDemoSample=true');
    }

    // Verify all catalog Studio previews point to cleared /assets/studio-previews/ or /assets/outfits/
    const catalog = res.data.catalog || {};
    const allVisualItems = [
      ...(catalog.outfits || []),
      ...(catalog.petOutfits || []),
      ...(catalog.styles || []),
    ];
    assert.ok(allVisualItems.length > 0);
    for (const item of allVisualItems) {
      if (item.previewImage) {
        assert.ok(
          item.previewImage.startsWith('/assets/studio-previews/') ||
            item.previewImage.startsWith('/assets/outfits/'),
          `Expected cleared Studio preview asset path, got: ${item.previewImage}`
        );
      }
    }
  });

  await t.test('Paid AI endpoints are hard-blocked (403/503) in DEMO_MODE without external calls', async () => {
    const res = await jsonReq(srv.baseUrl, '/api/state');
    const barnaby = (res.data.state?.characters || []).find((c) => c.name === 'Barnaby');
    assert.ok(barnaby);

    const paidChecks = [
      { path: '/api/characters', body: { name: 'Test' } },
      { path: '/api/village/poster', body: { districtId: 'gingerbread-lane', characterIds: [barnaby.id] } },
      { path: `/api/characters/${barnaby.id}/outfit`, body: { outfitId: 'elf' } },
      { path: `/api/characters/${barnaby.id}/living-video`, body: {} },
      { path: `/api/characters/${barnaby.id}/model-3d`, body: {} },
      { path: '/api/districts/expand', body: { name: 'Snowy Lighthouse', prompt: 'A quiet snowy lighthouse' } },
      { path: '/api/tts/announce', body: { text: 'Hello village!' } },
    ];

    for (const check of paidChecks) {
      const r = await jsonReq(srv.baseUrl, check.path, { method: 'POST', body: check.body });
      assert.equal(
        r.status,
        403,
        `Expected 403 block on ${check.path} in Demo Mode, got ${r.status}: ${JSON.stringify(r.data)}`
      );
      assert.equal(r.data.demoMode, true);
    }

    // /api/santa/ask degrades gracefully to local non-AI FAQ help in Demo Mode
    const ask = await jsonReq(srv.baseUrl, '/api/santa/ask', {
      method: 'POST',
      body: { question: 'Where is Rudolph?' },
    });
    assert.equal(ask.status, 200);
    assert.equal(ask.data.aiPowered, false);
  });

  await t.test('Claiming a character + host approval + PATCH /api/characters/:id preserves canonical exact height and memorial halo independently', async () => {
    const res = await jsonReq(srv.baseUrl, '/api/state');
    const barnaby = (res.data.state?.characters || []).find((c) => c.name === 'Barnaby');

    // Claim Barnaby on this device -> creates pending claim + sets device cookie
    const claim = await jsonReq(srv.baseUrl, `/api/characters/${barnaby.id}/claim`, {
      method: 'POST',
      body: { displayName: 'Barnaby' },
    });
    assert.ok(claim.status === 200 || claim.status === 201, `Expected 200/201 on claim, got ${claim.status}`);
    const cookie = (claim.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie, 'Claiming a character should set a device ownership cookie');
    const reqId = claim.data.request?.id;
    assert.ok(reqId, 'Expected claim request id');

    // Host signs in with ADMIN_KEY and approves the claim
    const adminLogin = await jsonReq(srv.baseUrl, '/api/admin/session', {
      method: 'POST',
      body: { code: adminKey },
    });
    assert.equal(adminLogin.status, 200);
    const adminCookies = adminLogin.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');

    const approved = await jsonReq(
      srv.baseUrl,
      `/api/admin/villages/holiday-village/claims/${encodeURIComponent(reqId)}/resolve`,
      {
        method: 'POST',
        headers: { Cookie: adminCookies },
        body: { decision: 'approve' },
      }
    );
    assert.equal(approved.status, 200);

    // Owner updates exact height to 5'11" (71 inches)
    const hRes = await jsonReq(srv.baseUrl, `/api/characters/${barnaby.id}`, {
      method: 'PATCH',
      headers: { Cookie: cookie },
      body: { heightMeta: { mode: 'imperial', feet: 5, inches: 11 } },
    });
    assert.equal(hRes.status, 200);
    assert.equal(hRes.data.character?.isOwner, true);
    assert.equal(hRes.data.character?.heightMeta?.feet, 5);
    assert.equal(hRes.data.character?.heightMeta?.inches, 11);
    assert.equal(hRes.data.character?.heightMeta?.heightInches, 71);

    // Owner toggles memorial halo WITHOUT passing heightMeta — exact height must stay 5'11"!
    const haloRes = await jsonReq(srv.baseUrl, `/api/characters/${barnaby.id}`, {
      method: 'PATCH',
      headers: { Cookie: cookie },
      body: { inMemoryHalo: true },
    });
    assert.equal(haloRes.status, 200);
    assert.equal(haloRes.data.character?.inMemoryHalo, true);
    assert.equal(haloRes.data.character?.heightMeta?.feet, 5);
    assert.equal(haloRes.data.character?.heightMeta?.inches, 11);
    assert.equal(haloRes.data.character?.heightMeta?.heightInches, 71);
  });

  await t.test('POST /api/demo/reset restores clean fictional demo cast & clears edits', async () => {
    const resetRes = await jsonReq(srv.baseUrl, '/api/demo/reset', { method: 'POST' });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.data.ok, true);

    const res = await jsonReq(srv.baseUrl, '/api/state');
    const barnaby = (res.data.state?.characters || []).find((c) => c.name === 'Barnaby');
    assert.equal(Boolean(barnaby.inMemoryHalo), false);
    assert.equal(Boolean(barnaby.isClaimed), false);
  });

  await t.test('Modular external game adapter (lib/toybox-launch.js) is disabled by default and enforces HMAC signing', async () => {
    assert.equal(toyboxLaunch.isToyboxLaunchEnabled({}), false);
    const launchApi = await jsonReq(srv.baseUrl, '/api/games/toybox/launch', {
      method: 'POST',
      body: { displayName: 'Barnaby', role: 'driver' },
    });
    assert.ok(launchApi.status === 503 || launchApi.status === 404, `Expected 503/404 when Toybox disabled, got ${launchApi.status}`);

    // Unit-verify compact HMAC launch token + single-use drawing transfer token
    const testSecret = 'test-signing-secret-at-least-32-chars-long!!';
    const { token, payload } = toyboxLaunch.mintLaunchToken(
      {
        slug: 'holiday-village',
        displayName: 'Barnaby',
        characterId: 'demo-barnaby',
        role: 'driver',
        origin: 'https://village.example',
      },
      testSecret
    );
    const ok = toyboxLaunch.verifyLaunchToken(token, testSecret);
    assert.equal(ok.valid, true);
    assert.equal(ok.payload.familyWorldId, 'holiday-village');
    assert.equal(ok.payload.displayName, 'Barnaby');
    assert.equal(ok.payload.returnUrl, 'https://village.example/v/holiday-village/games');
    assert.equal(payload.password, undefined);
    assert.equal(payload.adminKey, undefined);

    // Tampered token fails verification
    const bad = toyboxLaunch.verifyLaunchToken(`${token}x`, testSecret);
    assert.equal(bad.valid, false);

    // Single-use drawing transfer token cannot be replayed
    const art = toyboxLaunch.mintDrawingTransferToken(
      { slug: 'holiday-village', assetId: 'draw-123', artistName: 'Pip', roundWord: 'Snowman' },
      testSecret
    );
    const first = toyboxLaunch.consumeDrawingTransferToken(art.token, testSecret);
    assert.equal(first.valid, true);
    const replay = toyboxLaunch.consumeDrawingTransferToken(art.token, testSecret);
    assert.equal(replay.valid, false);
    assert.equal(replay.reason, 'already_consumed');
  });
});
