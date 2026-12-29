'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { startTestServer, jsonReq } = require('./helpers');

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

test('Games Room summary, Holiday Family Feud, and Santa’s Sketch & Guess with secret-word privacy', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.stop());

  await t.test('GET /api/games/summary exposes built-in games and hides disabled Toybox', async () => {
    const res = await jsonReq(srv.baseUrl, '/api/games/summary');
    assert.equal(res.status, 200);
    const ids = (res.data.games || []).map((g) => g.id);
    assert.ok(ids.includes('feud'), 'Games Room should include Holiday Feud');
    assert.ok(ids.includes('sketch'), 'Games Room should include Santa Sketch & Guess');
    assert.ok(ids.includes('snowball'), 'Games Room should include Snowball Fights');
    assert.ok(ids.includes('scavenger'), 'Games Room should include Village Scavenger Hunt');
    assert.ok(!ids.includes('toybox'), 'Disabled external Toybox adapter must stay hidden by default');
  });

  await t.test('Holiday Feud lobby, host mic handoff, generic team presets, match start, solo practice & close', async () => {
    const mic = await jsonReq(srv.baseUrl, '/api/feud/take-mic', {
      method: 'POST',
      body: { playerName: 'Barnaby', charId: 'demo-barnaby', mode: 'director' },
    });
    assert.equal(mic.status, 200);
    const hostCookie = (mic.headers.get('set-cookie') || '').split(';')[0];
    const hostHeaders = hostCookie ? { Cookie: hostCookie } : {};

    const open = await jsonReq(srv.baseUrl, '/api/feud/open', { method: 'POST', headers: hostHeaders, body: {} });
    assert.equal(open.status, 200);
    assert.equal(open.data.feud?.active, true);

    const names = await jsonReq(srv.baseUrl, '/api/feud/suggest-names', {
      method: 'POST',
      headers: hostHeaders,
      body: { preset: 'classic' },
    });
    assert.equal(names.status, 200);
    const teamA = names.data.feud?.teams?.[0]?.name || '';
    const teamB = names.data.feud?.teams?.[1]?.name || '';
    assert.ok(teamA.length > 0 && teamB.length > 0, `Expected classic team names, got: ${JSON.stringify(names.data.feud?.teams)}`);
    assert.notEqual(teamA.toLowerCase(), teamB.toLowerCase(), 'Suggested classic team names should be distinct');

    const draft = await jsonReq(srv.baseUrl, '/api/feud/auto-draft', { method: 'POST', headers: hostHeaders, body: {} });
    assert.equal(draft.status, 200);

    const started = await jsonReq(srv.baseUrl, '/api/feud/start', { method: 'POST', headers: hostHeaders, body: {} });
    assert.equal(started.status, 200);
    assert.ok(started.data.feud?.currentQuestion?.prompt, 'Started Feud round should load a survey question');

    // Solo practice mode works independently without AI keys
    const practice = await jsonReq(srv.baseUrl, '/api/feud/practice');
    assert.equal(practice.status, 200);
    assert.ok(practice.data.board?.id, 'Expected practice board id');
    const guess = await jsonReq(srv.baseUrl, '/api/feud/practice/guess', {
      method: 'POST',
      body: { questionId: practice.data.board.id, text: 'Santa Claus', revealedIndices: [] },
    });
    assert.equal(guess.status, 200);
    assert.equal(typeof guess.data.matched, 'boolean');

    const closed = await jsonReq(srv.baseUrl, '/api/feud/close', { method: 'POST', headers: hostHeaders, body: {} });
    assert.equal(closed.status, 200);
    assert.equal(closed.data.feud?.active, false);
  });

  await t.test('Santa’s Sketch & Guess enforces secret-word privacy, syncs live strokes over WS, scores guesses, and saves keepsakes at $0', async () => {
    const wsTv = await connectWs(`${srv.wsUrl}/ws?village=holiday-village`);
    const wsDrawer = await connectWs(`${srv.wsUrl}/ws?village=holiday-village`);
    t.after(() => {
      wsTv.close();
      wsDrawer.close();
    });

    const receivedStrokes = [];
    const leakedWords = [];
    wsTv.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'sketch:stroke:start' || msg.type === 'sketch:stroke:points') {
          receivedStrokes.push(msg);
        }
        if (msg.sketch?.promptInfo?.word || msg.sketch?.currentPrompt?.word) {
          leakedWords.push(msg.sketch?.promptInfo?.word || msg.sketch?.currentPrompt?.word);
        }
      } catch (_) {}
    });

    const opened = await jsonReq(srv.baseUrl, '/api/sketch/open', { method: 'POST', body: {} });
    assert.equal(opened.status, 200);

    const p1 = await jsonReq(srv.baseUrl, '/api/sketch/join', {
      method: 'POST',
      body: { charId: 'demo-barnaby', name: 'Barnaby' },
    });
    const p2 = await jsonReq(srv.baseUrl, '/api/sketch/join', {
      method: 'POST',
      body: { charId: 'demo-clara', name: 'Clara' },
    });
    assert.equal(p1.status, 200);
    assert.equal(p2.status, 200);
    assert.equal(p1.data.player?.sessionToken, undefined, 'Player JSON must never expose private sessionToken');
    assert.equal(p2.data.player?.sessionToken, undefined, 'Player JSON must never expose private sessionToken');

    const p1SetCookie = p1.headers.get('set-cookie') || '';
    const p2SetCookie = p2.headers.get('set-cookie') || '';
    assert.match(p1SetCookie, /hw_sketch_sid=/, 'Joining Sketch must set HttpOnly hw_sketch_sid cookie');
    assert.match(p1SetCookie, /HttpOnly/i, 'hw_sketch_sid cookie must be HttpOnly');
    const p1Cookie = p1SetCookie.split(';')[0];
    const p2Cookie = p2SetCookie.split(';')[0];

    const p1Id = p1.data.player?.id || 'demo-barnaby';
    const p2Id = p2.data.player?.id || 'demo-clara';

    const started = await jsonReq(srv.baseUrl, '/api/sketch/start', {
      method: 'POST',
      headers: { Cookie: p1Cookie },
      body: { mode: 'classic', deck: 'classic', totalRounds: 2, playerId: p1Id },
    });
    assert.equal(started.status, 200);
    const drawerId = started.data.sketch?.currentDrawer?.id;
    assert.ok(drawerId, 'Active round must assign a drawer');
    const guesserId = drawerId === p1Id ? p2Id : p1Id;
    const drawerCookie = drawerId === p1Id ? p1Cookie : p2Cookie;
    const guesserCookie = drawerId === p1Id ? p2Cookie : p1Cookie;

    // Public state MUST NOT reveal secret word during drawing
    const pub = await jsonReq(srv.baseUrl, '/api/sketch/state');
    assert.equal(pub.status, 200);
    assert.equal(pub.data.secret, null, 'Public state without drawer session must return secret=null');
    assert.equal(Boolean(pub.data.sketch?.promptInfo?.word), false, 'Public state must hide secret word while drawing');
    assert.equal(leakedWords.length, 0, 'WebSocket broadcasts must never leak the secret word during drawing');

    // Non-drawer asking for drawer-word MUST be rejected (403)
    const forbiddenGuesser = await jsonReq(
      srv.baseUrl,
      `/api/sketch/drawer-word?playerId=${encodeURIComponent(guesserId)}`,
      { headers: { Cookie: guesserCookie } }
    );
    assert.equal(forbiddenGuesser.status, 403);

    // Unauthenticated caller spoofing drawer's public playerId MUST be rejected (403)
    const unauthSpoof = await jsonReq(
      srv.baseUrl,
      `/api/sketch/drawer-word?playerId=${encodeURIComponent(drawerId)}`
    );
    assert.equal(unauthSpoof.status, 403, 'Unauthenticated request with drawer playerId must be rejected');

    // Guesser spoofing drawer's public playerId with guesser's cookie MUST be rejected (403)
    const guesserSpoof = await jsonReq(
      srv.baseUrl,
      `/api/sketch/drawer-word?playerId=${encodeURIComponent(drawerId)}`,
      { headers: { Cookie: guesserCookie } }
    );
    assert.equal(guesserSpoof.status, 403, 'Guesser spoofing drawer playerId must be rejected');

    // Guesser spoofing drawer's playerId on /api/sketch/state MUST get secret=null
    const spoofedState = await jsonReq(
      srv.baseUrl,
      `/api/sketch/state?playerId=${encodeURIComponent(drawerId)}`,
      { headers: { Cookie: guesserCookie } }
    );
    assert.equal(spoofedState.status, 200);
    assert.equal(spoofedState.data.secret, null, 'Spoofed /api/sketch/state must never return drawer secret');

    // Guesser attempting mid-round drawer hijack via /api/sketch/join MUST NOT obtain secret
    const hijackJoin = await jsonReq(srv.baseUrl, '/api/sketch/join', {
      method: 'POST',
      headers: { Cookie: guesserCookie },
      body: { charId: drawerId, name: 'Hijacker' },
    });
    assert.equal(hijackJoin.status, 200);
    assert.equal(hijackJoin.data.secret, null, 'Mid-round /api/sketch/join hijack must never leak drawer secret');

    // Guesser attempting to skip drawer's word MUST be rejected (403)
    const spoofSkip = await jsonReq(srv.baseUrl, '/api/sketch/skip-word', {
      method: 'POST',
      headers: { Cookie: guesserCookie },
      body: { playerId: drawerId },
    });
    assert.equal(spoofSkip.status, 403, 'Non-drawer must not be able to skip drawer word');

    // Authorized drawer with matching HttpOnly hw_sketch_sid cookie receives the secret word
    const allowed = await jsonReq(
      srv.baseUrl,
      `/api/sketch/drawer-word?playerId=${encodeURIComponent(drawerId)}`,
      { headers: { Cookie: drawerCookie } }
    );
    assert.equal(allowed.status, 200);
    const secretWord = allowed.data.secret?.word;
    assert.ok(secretWord && secretWord.length >= 2, `Expected secret word, got ${JSON.stringify(allowed.data)}`);

    // Send a live drawing stroke over WebSocket and confirm TV receives it
    wsDrawer.send(
      JSON.stringify({
        type: 'sketch:stroke:start',
        playerId: drawerId,
        strokeId: 'st-1',
        color: '#c92a2a',
        size: 8,
        points: [
          [0.2, 0.3],
          [0.5, 0.6],
          [0.7, 0.4],
        ],
      })
    );
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(receivedStrokes.length >= 1, 'Expected live stroke broadcast to connected TV');

    // Paid Magic Glow-Up MUST be blocked in Demo Mode
    const glow = await jsonReq(srv.baseUrl, '/api/sketch/magic-glowup', {
      method: 'POST',
      body: { confirmedOptIn: true },
    });
    assert.equal(glow.status, 403);

    // Exact guess from guesser wins the round and reveals the word
    const winGuess = await jsonReq(srv.baseUrl, '/api/sketch/guess', {
      method: 'POST',
      body: { playerId: guesserId, charId: guesserId, name: 'Guesser', text: secretWord },
    });
    assert.equal(winGuess.status, 200);
    assert.equal(winGuess.data.matched, true);

    // Free save of untouched drawing to Picture Book ($0.00)
    const tinyPngDataUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const saved = await jsonReq(srv.baseUrl, '/api/games/sketch/save-keepsake', {
      method: 'POST',
      body: {
        originalDrawingDataUrl: tinyPngDataUrl,
        word: secretWord,
        artistName: 'Barnaby',
        addToPictureBook: true,
      },
    });
    assert.ok(saved.status === 200 || saved.status === 201, `Expected 200/201 saving drawing keepsake, got ${saved.status}: ${JSON.stringify(saved.data)}`);
    assert.equal(saved.data.ok, true);
  });
});
