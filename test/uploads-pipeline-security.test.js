'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const { startTestServer, jsonReq } = require('./helpers');
const characterEngine = require('../lib/character-engine');
const chroma = require('../lib/chroma');
const scaleMetrics = require('../lib/scale-metrics');

/**
 * Generates a valid synthetic PNG image buffer (solid figure on chroma-green #00FF00 background)
 * using Sharp 0.35.x so we test real image processing & Multer 2.5 uploads at $0.00 AI spend.
 */
async function makeSyntheticChromaPng(width = 512, height = 512, bg = 'transparent') {
  const bgRect = bg === 'transparent' ? '' : `<rect width="100%" height="100%" fill="${bg}"/>`;
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      ${bgRect}
      <circle cx="${width / 2}" cy="${Math.round(height * 0.3)}" r="${Math.round(width * 0.14)}" fill="#f2c4a2"/>
      <rect x="${Math.round(width * 0.34)}" y="${Math.round(height * 0.44)}" width="${Math.round(width * 0.32)}" height="${Math.round(height * 0.38)}" rx="18" fill="#b9242d"/>
      <rect x="${Math.round(width * 0.38)}" y="${Math.round(height * 0.82)}" width="${Math.round(width * 0.1)}" height="${Math.round(height * 0.14)}" fill="#2b3a55"/>
      <rect x="${Math.round(width * 0.52)}" y="${Math.round(height * 0.82)}" width="${Math.round(width * 0.1)}" height="${Math.round(height * 0.14)}" fill="#2b3a55"/>
    </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function makeSynthetic2x2SheetPng(size = 1024) {
  const half = size / 2;
  const q = await makeSyntheticChromaPng(half, half, 'transparent');
  return sharp({
    create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([
      { input: q, left: 0, top: 0 },
      { input: q, left: half, top: 0 },
      { input: q, left: 0, top: half },
      { input: q, left: half, top: half },
    ])
    .png()
    .toBuffer();
}

test('Multer 2.5 uploads, Sharp 0.35.6 + mocked character forge pipeline, fail-closed credentials & demo reset isolation', async (t) => {
  await t.test('Sharp 0.35.6 chroma-keying, 2x2 sprite slicing, and mocked fal.ai character creation pipeline ($0.00)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-forge-mock-'));
    t.after(() => {
      characterEngine.setTestFalClient(null);
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    const magentaPng = await makeSyntheticChromaPng(512, 512, '#ff00ff');
    const heroPng = await makeSyntheticChromaPng(512, 512, 'transparent');
    const sheetPng = await makeSynthetic2x2SheetPng(1024);

    // 1. Direct chroma-key check with Sharp 0.35.6
    const keyedHero = await chroma.removeMagentaBackground(magentaPng);
    const heroMeta = await sharp(keyedHero).metadata();
    assert.equal(heroMeta.format, 'png');
    assert.equal(heroMeta.channels, 4);
    assert.ok(heroMeta.width > 50 && heroMeta.height > 100);

    // 2. Full mocked fal.ai client through forgeHeroCharacter + forgeActionSpriteSheet + Sharp 0.35.6 normalization
    const mockFetchOriginal = global.fetch;
    global.fetch = async (url, init) => {
      if (String(url) === 'https://mock-fal.local/hero.png') {
        return new Response(heroPng, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      if (String(url) === 'https://mock-fal.local/sheet.png') {
        return new Response(sheetPng, { status: 200, headers: { 'Content-Type': 'image/png' } });
      }
      return mockFetchOriginal(url, init);
    };
    t.after(() => {
      global.fetch = mockFetchOriginal;
    });

    const calls = [];
    characterEngine.setTestFalClient({
      storage: {
        upload: async () => 'https://mock-fal.local/uploaded-ref.png',
      },
      subscribe: async (endpoint, opts) => {
        calls.push({
          endpoint,
          hasPrivacyHeaders: opts?.headers?.['X-Fal-Store-IO'] === '0',
        });
        const isSheet = String(opts?.input?.prompt || '').toLowerCase().includes('2x2');
        return {
          data: {
            images: [{ url: isSheet ? 'https://mock-fal.local/sheet.png' : 'https://mock-fal.local/hero.png' }],
          },
        };
      },
    });

    const heroOut = await characterEngine.forgeHeroCharacter({
      refPhotoBuffers: [heroPng],
      subjectType: 'person',
      outfitId: 'gingerbread',
      styleId: 'mix',
    });
    assert.ok(Buffer.isBuffer(heroOut.rawPng) && Buffer.isBuffer(heroOut.normalizedPng));
    const normMeta = await sharp(heroOut.normalizedPng).metadata();
    assert.equal(normMeta.format, 'png');
    assert.equal(normMeta.channels, 4);

    const sheetOut = await characterEngine.forgeActionSpriteSheet({
      heroBuffer: heroOut.normalizedPng,
      heroFalUrl: heroOut.falUrl,
      subjectType: 'person',
      styleId: 'mix',
    });
    for (const pose of ['idle', 'wave', 'dance', 'snowball']) {
      const frameBuf = sheetOut.frames?.[pose];
      assert.ok(Buffer.isBuffer(frameBuf), `Expected sliced PNG buffer for pose ${pose}`);
      const framePath = path.join(tmpDir, `mock-${pose}.png`);
      fs.writeFileSync(framePath, frameBuf);
      const metrics = await scaleMetrics.measureSpriteFile(framePath);
      assert.ok(metrics && metrics.visibleHeightRatio > 0.2, `Expected non-empty sprite bounds for ${pose}`);
    }
    assert.equal(calls.length, 2, 'Expected exactly 2 mocked fal calls (hero + 2x2 sheet)');
    assert.ok(calls.every((c) => c.hasPrivacyHeaders), 'Expected X-Fal-Store-IO: 0 privacy headers on every fal call');
  });

  await t.test('Multer 2.5 real multipart uploads & error handling (ornament photo, memory upload, bad field/MIME rejection)', async () => {
    const srv = await startTestServer();
    t.after(() => srv.stop());

    const pngBuf = await makeSyntheticChromaPng(256, 256);

    // 1. Valid multipart ornament upload with real PNG processed by Sharp 0.35.6
    const form = new FormData();
    form.append('title', 'Upload Verified Bauble');
    form.append('creatorName', 'Barnaby');
    form.append('templateId', 'picture-frame');
    form.append('photo', new Blob([pngBuf], { type: 'image/png' }), 'holiday-test.png');

    const ornRes = await fetch(`${srv.baseUrl}/api/family/ornaments`, { method: 'POST', body: form });
    const ornData = await ornRes.json();
    assert.equal(ornRes.status, 201, `Expected 201 on multipart ornament upload, got ${ornRes.status}: ${JSON.stringify(ornData)}`);
    assert.ok(ornData.ornament?.photoUrl, 'Uploaded ornament photo should be persisted and returned');

    // Fetch back the persisted uploaded photo to prove end-to-end storage + serving
    const photoFetch = await fetch(`${srv.baseUrl}${ornData.ornament.photoUrl}`);
    assert.equal(photoFetch.status, 200);
    const servedBytes = Buffer.from(await photoFetch.arrayBuffer());
    const servedMeta = await sharp(servedBytes).metadata();
    assert.ok(servedMeta.width > 0 && servedMeta.height > 0);

    // 2. Valid multipart party memory upload via Multer 2.5 array('files', 12)
    const memForm = new FormData();
    memForm.append('caption', 'Snowy Demo Moment');
    memForm.append('uploaderName', 'Clara');
    memForm.append('files', new Blob([pngBuf], { type: 'image/png' }), 'memory.png');
    const memRes = await fetch(`${srv.baseUrl}/api/village/memories`, { method: 'POST', body: memForm });
    const memData = await memRes.json();
    assert.ok(memRes.status === 200 || memRes.status === 201, `Expected 200/201 on memory upload, got ${memRes.status}: ${JSON.stringify(memData)}`);

    // 3. Invalid MIME / corrupt file upload rejected cleanly with JSON 400 (never crashes server!)
    const badForm = new FormData();
    badForm.append('title', 'Bad File Test');
    badForm.append('creatorName', 'Barnaby');
    badForm.append('photo', new Blob([Buffer.from('not-an-image-at-all')], { type: 'text/plain' }), 'bad.txt');
    const badRes = await fetch(`${srv.baseUrl}/api/family/ornaments`, { method: 'POST', body: badForm });
    assert.equal(badRes.status, 400);
    const badJson = await badRes.json();
    assert.ok(badJson.error, 'Invalid upload must return structured JSON error');

    // 4. Unexpected Multer field name handled cleanly with JSON 400 (not HTML 500 stack trace!)
    const wrongField = new FormData();
    wrongField.append('unexpected_field_name', new Blob([pngBuf], { type: 'image/png' }), 'oops.png');
    const wfRes = await fetch(`${srv.baseUrl}/api/family/ornaments`, { method: 'POST', body: wrongField });
    assert.equal(wfRes.status, 400);
    const wfJson = await wfRes.json();
    assert.ok(wfJson.error);
  });

  await t.test('Fail-closed gift redemption, fail-closed admin auth & non-demo village reset protection (DEMO_MODE=false)', async () => {
    // Launch server with DEMO_MODE=false, REQUIRE_GIFT_CODE=true, NO GIFT_CODE, NO ADMIN_KEY
    const srv = await startTestServer({
      DEMO_MODE: 'false',
      REQUIRE_GIFT_CODE: 'true',
      GIFT_CODE: '',
      ALCHEMY_GIFT_CODE: '',
      ADMIN_KEY: '',
      ALCHEMY_ADMIN_KEY: '',
    });
    t.after(() => srv.stop());

    // 1. /api/gift/config MUST fail closed with 503 + clear setup message
    const cfg = await jsonReq(srv.baseUrl, '/api/gift/config');
    assert.equal(cfg.status, 503);
    assert.equal(cfg.data.failClosed, true);
    assert.equal(cfg.data.unconfigured, true);
    assert.match(String(cfg.data.error || ''), /GIFT_CODE/i);

    // 2. POST /api/villages MUST reject synthetic/example codes and fail closed (503) when unconfigured
    for (const candidate of ['', 'SYNTHETIC-SAMPLE-CODE', 'UNCONFIGURED-TEST-CODE']) {
      const redeem = await jsonReq(srv.baseUrl, '/api/villages', {
        method: 'POST',
        body: { name: 'Should Not Create', giftCode: candidate },
      });
      assert.equal(redeem.status, 503, `Expected 503 fail-closed on unconfigured gift redemption for "${candidate}"`);
      assert.equal(redeem.data.failClosed, true);
      assert.equal(redeem.data.unconfigured, true);
    }

    // 3. Admin session login MUST fail closed (503) when ADMIN_KEY is unset (no fallback to any gift code!)
    const adminSess = await jsonReq(srv.baseUrl, '/api/admin/session', {
      method: 'POST',
      body: { code: 'SYNTHETIC-SAMPLE-CODE' },
    });
    assert.equal(adminSess.status, 503);
    assert.equal(adminSess.data.unconfigured, true);
    assert.match(String(adminSess.data.error || ''), /ADMIN_KEY/i);

    // 4. POST /api/demo/reset MUST be rejected (403) outside DEMO_MODE=true!
    const rst = await jsonReq(srv.baseUrl, '/api/demo/reset', { method: 'POST' });
    assert.equal(rst.status, 403);
  });

  await t.test('POST /api/demo/reset rejects arbitrary non-demo slugs even when DEMO_MODE=true', async () => {
    const srv = await startTestServer({ DEMO_MODE: 'true' });
    t.after(() => srv.stop());

    const otherSlug = await jsonReq(srv.baseUrl, '/api/demo/reset', {
      method: 'POST',
      body: { village: 'some-real-family-village' },
    });
    assert.equal(otherSlug.status, 403);

    // Also verify POST /api/villages is blocked in DEMO_MODE=true
    const newV = await jsonReq(srv.baseUrl, '/api/villages', {
      method: 'POST',
      body: { name: 'Extra Village' },
    });
    assert.equal(newV.status, 403);
    assert.equal(newV.data.demoMode, true);
  });
});
