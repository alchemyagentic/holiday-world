/* ============================================================================
   Santa's Sketch & Guess (Holiday Pictionary) — Phone-First & ?tv=1 Watch Client
   Holiday World V2 Integration Contract:
   - Universal Game Nav bar (0px horizontal overflow at 360px/390px)
   - Personal leave on <- Games / <- Village NEVER ends shared round for others
   - Active char from gl_active_char_<slug> || hw_my_char_<slug>
   - Live presence: { type: 'presence:location', districtId: 'gingerbread', interiorId: '', activity: 'sketch', charId }
   - All 5 modes + $0.00 zero-AI fallback
   - 4 keepsake buttons calling POST /api/games/sketch/save-keepsake?village=<slug>
   - Explicit opt-in Santa's Magic Paintbrush preserving original drawing
   ============================================================================ */
(function () {
  const qs = new URLSearchParams(location.search);

  function resolveSlugFromUrl() {
    const m = location.pathname.match(/^\/v\/([^/]+)/i);
    if (m && m[1]) return decodeURIComponent(m[1]);
    return (qs.get('village') || 'holiday-village').trim();
  }

  const SLUG = resolveSlugFromUrl();
  const SLUG_ENC = encodeURIComponent(SLUG);
  let tvMode =
    qs.get('tv') === '1' ||
    qs.get('watch') === '1' ||
    qs.get('view') === 'tv' ||
    qs.get('view') === 'watch';

  const state = {
    village: null,
    characters: [],
    sketch: null,
    secret: null,
    strokes: [],
    myCharId: '',
    myName: '',
    myHeroUrl: null,
    selectedColor: '#1d2738',
    selectedBrushPx: 13,
    soundOn: true,
    ws: null,
    wsReconnectTimer: null,
    presenceTimer: null,
    countdownTimer: null,
    visionTimer: null,
    lastVisionStrokeVersion: -1,
    lastPlayedAudioUrl: null,
    lastOriginalDataUrl: null,
    lastGlowUpDataUrl: null,
    lastRevealRoundKey: '',
    isDrawingPointer: false,
    activePointerId: null,
    activeStroke: null,
    pendingPoints: [],
    flushPointsTimer: null,
    savingKeepsake: false,
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));
  }

  function getCreatorToken() {
    try {
      return (
        localStorage.getItem(`gl_creator_token_${SLUG}`) ||
        localStorage.getItem(`hw_creator_token_${SLUG}`) ||
        ''
      ).trim();
    } catch (_) {
      return '';
    }
  }

  function loadSavedIdentity() {
    try {
      const charId = (
        localStorage.getItem(`gl_active_char_${SLUG}`) ||
        localStorage.getItem(`hw_my_char_${SLUG}`) ||
        ''
      ).trim();
      const guestName = (localStorage.getItem(`gl_sketch_guest_name_${SLUG}`) || '').trim();
      if (charId) {
        state.myCharId = charId;
      } else {
        let fallbackId = localStorage.getItem(`gl_sketch_guest_id_${SLUG}`) || '';
        if (!fallbackId) {
          fallbackId = `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
          localStorage.setItem(`gl_sketch_guest_id_${SLUG}`, fallbackId);
        }
        state.myCharId = fallbackId;
      }
      if (guestName && !state.myName) {
        state.myName = guestName;
      }
    } catch (_) {
      state.myCharId = `guest-${Date.now().toString(36)}`;
    }
  }

  function syncIdentityFromCharacters() {
    if (!state.characters.length) return;
    const matched = state.characters.find((c) => c.id === state.myCharId);
    if (matched) {
      state.myName = matched.name;
      state.myHeroUrl = matched.heroUrl || null;
      return;
    }
    // If no saved character matched and no custom guest name was set, preselect first character nicely
    if (!state.myName && state.characters[0]) {
      state.myCharId = state.characters[0].id;
      state.myName = state.characters[0].name;
      state.myHeroUrl = state.characters[0].heroUrl || null;
    }
  }

  function selectCharacter(charObj) {
    if (!charObj) return;
    state.myCharId = charObj.id;
    state.myName = charObj.name;
    state.myHeroUrl = charObj.heroUrl || null;
    try {
      localStorage.setItem(`gl_active_char_${SLUG}`, charObj.id);
      localStorage.setItem(`hw_my_char_${SLUG}`, charObj.id);
    } catch (_) {}
    renderAll();
    sendPresenceLocation();
    refreshSecretIfDrawer();
  }

  function selectGuestName(name) {
    const clean = String(name || '').trim().slice(0, 28);
    if (!clean) return;
    const gid = `guest-${clean.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'p'}-${Math.random().toString(36).slice(2, 5)}`;
    state.myCharId = gid;
    state.myName = clean;
    state.myHeroUrl = null;
    try {
      localStorage.setItem(`gl_sketch_guest_id_${SLUG}`, gid);
      localStorage.setItem(`gl_sketch_guest_name_${SLUG}`, clean);
    } catch (_) {}
    renderAll();
    sendPresenceLocation();
    refreshSecretIfDrawer();
  }

  let toastTimer = null;
  function showToast(msg, { isError = false, duration = 3600 } = {}) {
    const el = $('sk-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('is-error', Boolean(isError));
    el.classList.remove('is-hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('is-hidden'), duration);
  }

  // ==========================================================================
  // API HELPERS
  // ==========================================================================
  async function apiJson(endpoint, { method = 'GET', body = null, includeCreatorToken = false } = {}) {
    const sep = endpoint.includes('?') ? '&' : '?';
    const url = `${endpoint}${sep}village=${SLUG_ENC}`;
    const headers = {};
    if (body !== null) headers['Content-Type'] = 'application/json';
    if (includeCreatorToken) {
      const tok = getCreatorToken();
      if (tok) headers['X-Creator-Token'] = tok;
    }
    const res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  // ==========================================================================
  // UNIVERSAL GAME NAVIGATION & PERSONAL LEAVE (NEVER ENDS SHARED GAME!)
  // ==========================================================================
  function updateUniversalNavLinks() {
    const isDesktop = window.innerWidth >= 860;
    const gamesHref = isDesktop
      ? `/v/${SLUG_ENC}/games`
      : `/v/${SLUG_ENC}/join?tab=play&section=games`;
    const villageHref = `/v/${SLUG_ENC}`;
    const gamesLink = $('sk-nav-games');
    const villageLink = $('sk-nav-village');
    if (gamesLink) gamesLink.href = gamesHref;
    if (villageLink) villageLink.href = villageHref;
  }

  function leavePersonallyOnly() {
    if (!state.myCharId) return;
    const payload = JSON.stringify({ village: SLUG, playerId: state.myCharId, charId: state.myCharId });
    try {
      if (navigator.sendBeacon) {
        const blob = new Blob([payload], { type: 'application/json' });
        navigator.sendBeacon(`/api/sketch/leave?village=${SLUG_ENC}`, blob);
        return;
      }
    } catch (_) {}
    try {
      fetch(`/api/sketch/leave?village=${SLUG_ENC}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      });
    } catch (_) {}
  }

  function openInviteDialog() {
    if (window.FamilySocial && typeof window.FamilySocial.openInviteModal === 'function') {
      window.FamilySocial.openInviteModal({
        defaultReason: 'sketch',
        defaultReasonId: 'sketch',
        activity: 'sketch',
        districtId: 'gingerbread',
        districtName: "Santa's Sketch & Guess",
        interiorId: '',
      });
      return;
    }
    const shareUrl = `${location.origin}/v/${SLUG_ENC}/sketch`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(shareUrl).then(
        () => showToast('📣 Invite link copied! Send it to family so they can draw & guess with you!'),
        () => showToast(`📣 Share this link with family: ${shareUrl}`)
      );
    } else {
      showToast(`📣 Share this link with family: ${shareUrl}`);
    }
  }

  // ==========================================================================
  // TV WATCH MODE (?tv=1)
  // ==========================================================================
  function applyTvMode() {
    document.body.classList.toggle('is-tv-mode', tvMode);
    const exitBtn = $('sk-tv-exit-btn');
    if (exitBtn) exitBtn.classList.toggle('is-hidden', !tvMode);
    const qrCard = $('sk-tv-qr-card');
    const qrImg = $('sk-tv-qr-img');
    if (tvMode && qrImg && !qrImg.getAttribute('src')) {
      qrImg.src = `/api/sketch/qr?village=${SLUG_ENC}`;
    }
    if (qrCard) qrCard.classList.toggle('is-hidden', !tvMode);
    renderAll();
  }

  // ==========================================================================
  // LIVE WEBSOCKET & PRESENCE
  // ==========================================================================
  function sendWs(obj) {
    if (state.ws && state.ws.readyState === 1) {
      try {
        state.ws.send(JSON.stringify(obj));
        return true;
      } catch (_) {}
    }
    return false;
  }

  function sendPresenceLocation() {
    sendWs({
      type: 'presence:location',
      districtId: 'gingerbread',
      interiorId: '',
      activity: 'sketch',
      charId: state.myCharId || '',
      isPresentation: tvMode,
    });
  }

  function connectWebSocket() {
    clearTimeout(state.wsReconnectTimer);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const params = new URLSearchParams({
      village: SLUG,
      client: tvMode ? 'tv' : 'phone',
      activity: 'sketch',
      districtId: 'gingerbread',
    });
    if (state.myCharId) params.set('charId', state.myCharId);
    if (tvMode) params.set('presentation', '1');

    const ws = new WebSocket(`${proto}//${location.host}/ws?${params.toString()}`);
    state.ws = ws;

    ws.addEventListener('open', () => {
      sendPresenceLocation();
      sendWs({ type: 'sketch:sync:request' });
      clearInterval(state.presenceTimer);
      state.presenceTimer = setInterval(sendPresenceLocation, 25000);
    });

    ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch (_) {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'state:sync') {
        if (msg.state) {
          state.village = msg.state;
          state.characters = Array.isArray(msg.state.characters) ? msg.state.characters : [];
          syncIdentityFromCharacters();
          renderMyIdentity();
        }
        if (msg.presence && window.FamilySocial) {
          window.FamilySocial.updatePresence(msg.presence);
        }
        if (msg.sketch) {
          applySketchState(msg.sketch, { hydrateStrokes: true });
        }
        return;
      }

      if (msg.type === 'presence:update' && msg.presence && window.FamilySocial) {
        window.FamilySocial.updatePresence(msg.presence);
        return;
      }
      if (msg.type === 'invite:received' && msg.invite && window.FamilySocial) {
        window.FamilySocial.handleIncomingInvite(msg.invite);
        return;
      }
      if (msg.type === 'invite:response' && window.FamilySocial) {
        window.FamilySocial.handleInviteResponse(msg);
        return;
      }

      if (msg.type === 'sketch:state' && msg.sketch) {
        applySketchState(msg.sketch, { hydrateStrokes: Array.isArray(msg.sketch.strokes) });
        return;
      }

      if (msg.type === 'sketch:stroke:start' && msg.stroke) {
        if (!state.strokes.some((s) => s.id === msg.stroke.id)) {
          state.strokes.push(msg.stroke);
          redrawCanvas();
        }
        if (state.sketch && msg.strokeVersion) state.sketch.strokeVersion = msg.strokeVersion;
        return;
      }

      if (msg.type === 'sketch:stroke:points' && msg.strokeId && Array.isArray(msg.points)) {
        const s = state.strokes.find((st) => st.id === msg.strokeId);
        if (s) {
          // Avoid duplicating points we already appended locally while drawing
          if (!state.isDrawingPointer || !state.activeStroke || state.activeStroke.id !== msg.strokeId) {
            s.points.push(...msg.points);
            redrawCanvas();
          }
        }
        if (state.sketch && msg.strokeVersion) state.sketch.strokeVersion = msg.strokeVersion;
        return;
      }

      if (msg.type === 'sketch:stroke:undo' && msg.removedId) {
        const idx = state.strokes.findIndex((s) => s.id === msg.removedId);
        if (idx >= 0) {
          state.strokes.splice(idx, 1);
          redrawCanvas();
        }
        return;
      }

      if (msg.type === 'sketch:canvas:clear') {
        state.strokes = [];
        redrawCanvas();
        return;
      }
    });

    ws.addEventListener('close', () => {
      clearInterval(state.presenceTimer);
      state.wsReconnectTimer = setTimeout(connectWebSocket, 2200);
    });
  }

  // ==========================================================================
  // STATE APPLICATION & SECRET SYNC
  // ==========================================================================
  function isMyTurn() {
    const sk = state.sketch;
    if (!sk || !sk.currentDrawer || tvMode) return false;
    return (
      sk.currentDrawer.id === state.myCharId ||
      sk.currentDrawer.charId === state.myCharId
    );
  }

  function applySketchState(nextSketch, { hydrateStrokes = false } = {}) {
    const prevPhase = state.sketch?.phase;
    const prevRound = state.sketch?.roundNumber;
    const prevDrawer = state.sketch?.currentDrawer?.id;

    state.sketch = nextSketch;

    if (hydrateStrokes && Array.isArray(nextSketch.strokes)) {
      state.strokes = nextSketch.strokes.map((s) => ({
        ...s,
        points: Array.isArray(s.points) ? s.points.map((p) => [...p]) : [],
      }));
    } else if (nextSketch.roundNumber !== prevRound || nextSketch.phase === 'lobby' || nextSketch.phase === 'idle') {
      if (Array.isArray(nextSketch.strokes)) {
        state.strokes = nextSketch.strokes.map((s) => ({ ...s, points: s.points.map((p) => [...p]) }));
      } else if (nextSketch.strokeCount === 0) {
        state.strokes = [];
      }
    }

    if (nextSketch.magicGlowUp?.glowUpDataUrl) {
      state.lastGlowUpDataUrl = nextSketch.magicGlowUp.glowUpDataUrl;
    } else if (nextSketch.roundNumber !== prevRound) {
      state.lastGlowUpDataUrl = null;
      state.lastOriginalDataUrl = null;
    }

    // Play synced Santa audio clip (single-flight server-cached MP3, max 1-2/round!)
    const audioUrl = nextSketch.santaComment?.audioUrl;
    if (audioUrl && audioUrl !== state.lastPlayedAudioUrl) {
      state.lastPlayedAudioUrl = audioUrl;
      playSantaClip(audioUrl);
    }

    if (
      nextSketch.phase === 'drawing' &&
      (prevPhase !== 'drawing' || prevRound !== nextSketch.roundNumber || prevDrawer !== nextSketch.currentDrawer?.id)
    ) {
      state.lastVisionStrokeVersion = -1;
      const fb = $('sk-guess-feedback');
      if (fb) fb.classList.add('is-hidden');
      refreshSecretIfDrawer();
    }

    if ((nextSketch.phase === 'reveal' || nextSketch.phase === 'finished') && prevPhase !== nextSketch.phase) {
      prepareRevealOriginalImage();
    }

    renderAll();
    redrawCanvas();
  }

  async function refreshSecretIfDrawer() {
    if (!isMyTurn() || state.sketch?.phase !== 'drawing') {
      state.secret = null;
      renderWordBanner();
      return;
    }
    try {
      const data = await apiJson(
        `/api/sketch/drawer-word?playerId=${encodeURIComponent(state.myCharId)}`
      );
      if (data.secret) {
        state.secret = data.secret;
        renderWordBanner();
      }
    } catch (_) {}
  }

  function playSantaClip(url) {
    if (!state.soundOn || !url) return;
    const audio = $('sk-santa-audio');
    if (!audio) return;
    try {
      audio.src = `${url}${url.includes('?') ? '&' : '?'}village=${SLUG_ENC}`;
      audio.play().catch(() => {});
    } catch (_) {}
  }

  // ==========================================================================
  // CANVAS DRAWING & STREAMING (4:3 Logical 1024x768)
  // ==========================================================================
  const canvas = $('sk-canvas');
  const ctx = canvas ? canvas.getContext('2d') : null;

  function drawStrokeOnCtx(targetCtx, s, w, h) {
    const pts = s?.points || [];
    if (!pts.length) return;
    const strokeW = Math.max(2, (s.size || 13) * (w / 1000));
    targetCtx.save();
    targetCtx.lineCap = 'round';
    targetCtx.lineJoin = 'round';
    targetCtx.strokeStyle = s.color || '#1d2738';
    targetCtx.fillStyle = s.color || '#1d2738';
    targetCtx.lineWidth = strokeW;

    if (pts.length === 1) {
      targetCtx.beginPath();
      targetCtx.arc(pts[0][0] * w, pts[0][1] * h, strokeW / 2, 0, Math.PI * 2);
      targetCtx.fill();
    } else {
      targetCtx.beginPath();
      targetCtx.moveTo(pts[0][0] * w, pts[0][1] * h);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = ((pts[i][0] + pts[i + 1][0]) / 2) * w;
        const my = ((pts[i][1] + pts[i + 1][1]) / 2) * h;
        targetCtx.quadraticCurveTo(pts[i][0] * w, pts[i][1] * h, mx, my);
      }
      const last = pts[pts.length - 1];
      targetCtx.lineTo(last[0] * w, last[1] * h);
      targetCtx.stroke();
    }
    targetCtx.restore();
  }

  function redrawCanvas() {
    if (!canvas || !ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#fffdf7';
    ctx.fillRect(0, 0, w, h);
    for (const s of state.strokes) {
      drawStrokeOnCtx(ctx, s, w, h);
    }
  }

  function renderLocalStrokesToDataUrl() {
    const off = document.createElement('canvas');
    off.width = 1024;
    off.height = 768;
    const octx = off.getContext('2d');
    octx.fillStyle = '#fffdf7';
    octx.fillRect(0, 0, 1024, 768);
    for (const s of state.strokes) {
      drawStrokeOnCtx(octx, s, 1024, 768);
    }
    return off.toDataURL('image/png');
  }

  function getNormPointFromPointer(e) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return [+x.toFixed(4), +y.toFixed(4)];
  }

  function flushPendingPoints() {
    clearTimeout(state.flushPointsTimer);
    state.flushPointsTimer = null;
    if (!state.activeStroke || !state.pendingPoints.length) return;
    const batch = state.pendingPoints.splice(0, 48);
    sendWs({
      type: 'sketch:stroke:points',
      playerId: state.myCharId,
      strokeId: state.activeStroke.id,
      points: batch,
    });
  }

  function setupCanvasPointers() {
    if (!canvas) return;
    canvas.addEventListener('pointerdown', (e) => {
      if (!isMyTurn() || state.sketch?.phase !== 'drawing') return;
      e.preventDefault();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (_) {}
      const pt = getNormPointFromPointer(e);
      const strokeId = `st-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const stroke = {
        id: strokeId,
        color: state.selectedColor,
        size: state.selectedBrushPx,
        points: [pt],
      };
      state.isDrawingPointer = true;
      state.activePointerId = e.pointerId;
      state.activeStroke = stroke;
      state.pendingPoints = [];
      state.strokes.push(stroke);
      redrawCanvas();
      sendWs({
        type: 'sketch:stroke:start',
        playerId: state.myCharId,
        strokeId: stroke.id,
        color: stroke.color,
        size: stroke.size,
        points: [pt],
      });
      // Hide skip button once drawing begins
      const skipBtn = $('sk-btn-skip-word');
      if (skipBtn) skipBtn.classList.add('is-hidden');
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!state.isDrawingPointer || e.pointerId !== state.activePointerId || !state.activeStroke) return;
      e.preventDefault();
      const pt = getNormPointFromPointer(e);
      const pts = state.activeStroke.points;
      const last = pts[pts.length - 1];
      if (last && Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 0.003) return;
      pts.push(pt);
      state.pendingPoints.push(pt);
      redrawCanvas();
      if (!state.flushPointsTimer) {
        state.flushPointsTimer = setTimeout(flushPendingPoints, 45);
      }
    });

    function finishPointer(e) {
      if (!state.isDrawingPointer || e.pointerId !== state.activePointerId) return;
      flushPendingPoints();
      state.isDrawingPointer = false;
      state.activePointerId = null;
      state.activeStroke = null;
      scheduleVisionPeek();
    }

    canvas.addEventListener('pointerup', finishPointer);
    canvas.addEventListener('pointercancel', finishPointer);
  }

  // Single room-level debounced Vision peek (ONLY drawer triggers, ONLY if enabled & under 4-call cap!)
  function scheduleVisionPeek() {
    clearTimeout(state.visionTimer);
    const sk = state.sketch;
    if (!sk || sk.phase !== 'drawing' || !isMyTurn()) return;
    if (!sk.capabilities?.visionEnabled) return;
    if ((sk.roundVisionCount || 0) >= (sk.maxVisionCallsPerRound || 4)) return;
    const delayMs = sk.mode === 'beat-santa' || sk.mode === 'coop-vs-santa' ? 5000 : 8500;
    state.visionTimer = setTimeout(() => {
      if (!state.sketch || state.sketch.phase !== 'drawing' || !isMyTurn()) return;
      if (state.sketch.strokeVersion <= state.lastVisionStrokeVersion) return;
      state.lastVisionStrokeVersion = state.sketch.strokeVersion;
      triggerSantaPeek({ force: false });
    }, delayMs);
  }

  async function triggerSantaPeek({ force = false } = {}) {
    if (!state.sketch || state.sketch.phase !== 'drawing') return;
    if (!state.strokes.length) {
      if (force) showToast('Draw a couple lines first so Santa has something to see!');
      return;
    }
    try {
      await apiJson('/api/sketch/santa-peek', {
        method: 'POST',
        body: { village: SLUG, force },
      });
    } catch (_) {}
  }

  // ==========================================================================
  // RENDERING
  // ==========================================================================
  function renderMyIdentity() {
    const nameEl = $('sk-me-name');
    const avEl = $('sk-me-avatar');
    if (nameEl) nameEl.textContent = state.myName || 'Choose your character';
    if (avEl) {
      if (state.myHeroUrl) {
        avEl.innerHTML = `<img src="${esc(state.myHeroUrl)}" alt="${esc(state.myName)}" />`;
      } else {
        avEl.textContent = state.myName ? state.myName.charAt(0).toUpperCase() : '🎨';
      }
    }
    const joinBtn = $('sk-btn-join-me');
    if (joinBtn && state.sketch) {
      const joined = (state.sketch.players || []).some(
        (p) => p.id === state.myCharId || p.charId === state.myCharId
      );
      joinBtn.textContent = joined ? '✓ In Game' : '✋ Join Game';
    }
  }

  function renderLobby() {
    const sk = state.sketch;
    if (!sk) return;

    // 5 Mode cards
    const grid = $('sk-mode-grid');
    if (grid) {
      grid.innerHTML = (sk.modes || [])
        .map(
          (m) => `
          <button type="button" class="sk-mode-card${sk.mode === m.id ? ' is-selected' : ''}" data-mode="${esc(m.id)}" role="radio" aria-checked="${sk.mode === m.id ? 'true' : 'false'}">
            <div class="sk-mode-top">
              <span class="sk-mode-name">${esc(m.emoji)} ${esc(m.name)}</span>
              <span class="sk-mode-badge">${esc(m.badge)}</span>
            </div>
            <p class="sk-mode-desc">${esc(m.desc)}</p>
          </button>
        `
        )
        .join('');
    }

    // Timer & Rounds pills
    document.querySelectorAll('#sk-timer-pills [data-seconds]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.seconds) === Number(sk.roundSeconds));
    });
    document.querySelectorAll('#sk-rounds-pills [data-rounds]').forEach((btn) => {
      btn.classList.toggle('is-active', Number(btn.dataset.rounds) === Number(sk.totalRounds));
    });

    // Roster
    const players = sk.players || [];
    const countEl = $('sk-roster-count');
    if (countEl) countEl.textContent = String(players.length);
    const listEl = $('sk-roster-list');
    if (listEl) {
      if (!players.length) {
        listEl.innerHTML = '<p class="sk-empty-note">Tap “Join Game” or “Start Sketch &amp; Guess” to jump right in!</p>';
      } else {
        listEl.innerHTML = players
          .map((p) => {
            const av = p.heroUrl
              ? `<span class="sk-mini-avatar"><img src="${esc(p.heroUrl)}" alt="" /></span>`
              : `<span class="sk-mini-avatar">${esc((p.name || '?')[0].toUpperCase())}</span>`;
            return `<span class="sk-roster-chip">${av}<span>${esc(p.name)}</span></span>`;
          })
          .join('');
      }
    }

    // Custom holiday topic button availability note
    const topicBtn = $('sk-btn-custom-topic');
    const topicStatus = $('sk-custom-topic-status');
    if (topicBtn) {
      const enabled = Boolean(sk.capabilities?.customTopicsEnabled);
      topicBtn.disabled = !enabled;
      if (!enabled && topicStatus && !topicStatus.textContent) {
        topicStatus.textContent = 'All 60 built-in holiday prompts are ready to play!';
      }
    }
  }

  function renderWordBanner() {
    const sk = state.sketch;
    if (!sk || sk.phase !== 'drawing') return;
    const mine = isMyTurn();
    const eyebrow = $('sk-word-eyebrow');
    const wordText = $('sk-word-text');
    const hintEl = $('sk-word-hint');
    const skipBtn = $('sk-btn-skip-word');
    const doneBtn = $('sk-btn-reveal-now');

    if (mine && state.secret) {
      if (eyebrow) eyebrow.textContent = '✏️ YOUR SECRET WORD TO DRAW (KEEP IT HIDDEN!)';
      if (wordText) wordText.textContent = `${state.secret.emoji || '🎨'} ${state.secret.word}`;
      if (hintEl) {
        hintEl.textContent = state.secret.hint ? `Tip: ${state.secret.hint}` : '';
        hintEl.classList.toggle('is-hidden', !state.secret.hint);
      }
      if (skipBtn) {
        const canSkip = sk.roundStage === 'ready' && state.strokes.length === 0;
        skipBtn.classList.toggle('is-hidden', !canSkip);
      }
      if (doneBtn) doneBtn.classList.remove('is-hidden');
    } else if (mine) {
      if (eyebrow) eyebrow.textContent = '✏️ LOADING YOUR SECRET WORD…';
      if (wordText) wordText.textContent = 'Get your finger ready!';
      if (hintEl) hintEl.classList.add('is-hidden');
      if (skipBtn) skipBtn.classList.add('is-hidden');
      if (doneBtn) doneBtn.classList.remove('is-hidden');
    } else {
      if (eyebrow) eyebrow.textContent = `👀 GUESS WHAT ${String(sk.drawerName || 'ARTIST').toUpperCase()} IS DRAWING`;
      if (wordText) wordText.textContent = sk.promptInfo?.wordMask || '_ _ _ _ _';
      if (hintEl) {
        const wc = sk.promptInfo?.wordCount || 1;
        const wl = sk.promptInfo?.wordLength || 0;
        hintEl.textContent = `${wc} ${wc === 1 ? 'word' : 'words'} • ${wl} letters`;
        hintEl.classList.remove('is-hidden');
      }
      if (skipBtn) skipBtn.classList.add('is-hidden');
      if (doneBtn) doneBtn.classList.add('is-hidden');
    }
  }

  function renderDrawToolbar() {
    const sk = state.sketch;
    const mine = isMyTurn() && sk?.phase === 'drawing';
    const bar = $('sk-draw-toolbar');
    if (bar) bar.classList.toggle('is-hidden', !mine);
    if (canvas) canvas.classList.toggle('is-readonly', !mine);

    const overlay = $('sk-canvas-overlay');
    if (overlay) {
      const showPrompt = mine && state.strokes.length === 0;
      overlay.classList.toggle('is-hidden', !showPrompt);
    }

    const swatches = $('sk-color-swatches');
    if (swatches && !swatches.children.length && sk?.colors) {
      swatches.innerHTML = sk.colors
        .map(
          (c) => `
          <button
            type="button"
            class="sk-swatch${state.selectedColor === c.hex ? ' is-active' : ''}"
            data-color="${esc(c.hex)}"
            style="background:${esc(c.hex)}"
            title="${esc(c.name)}"
            aria-label="${esc(c.name)}"
          ></button>
        `
        )
        .join('');
    } else if (swatches) {
      swatches.querySelectorAll('[data-color]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.color === state.selectedColor);
      });
    }

    const sizes = $('sk-size-pills');
    if (sizes && !sizes.children.length && sk?.brushSizes) {
      sizes.innerHTML = sk.brushSizes
        .map(
          (sz) => `
          <button
            type="button"
            class="sk-seg-btn${state.selectedBrushPx === sz.px ? ' is-active' : ''}"
            data-brush="${sz.px}"
          >${esc(sz.label)}</button>
        `
        )
        .join('');
    } else if (sizes) {
      sizes.querySelectorAll('[data-brush]').forEach((b) => {
        b.classList.toggle('is-active', Number(b.dataset.brush) === Number(state.selectedBrushPx));
      });
    }
  }

  function renderScoreboardInto(el, players = []) {
    if (!el) return;
    if (!players.length) {
      el.innerHTML = '<li class="sk-feed-empty">No players on the board yet.</li>';
      return;
    }
    el.innerHTML = players
      .map((p, idx) => {
        const medal = idx === 0 && p.score > 0 ? '👑 ' : `${idx + 1}. `;
        const av = p.heroUrl
          ? `<span class="sk-mini-avatar"><img src="${esc(p.heroUrl)}" alt="" /></span>`
          : `<span class="sk-mini-avatar">${esc((p.name || '?')[0].toUpperCase())}</span>`;
        return `
          <li class="sk-score-row${idx === 0 && p.score > 0 ? ' is-leader' : ''}">
            <span class="sk-score-left">${av}<span class="sk-score-name">${medal}${esc(p.name)}</span></span>
            <span class="sk-score-pts">${Number(p.score) || 0} pts</span>
          </li>
        `;
      })
      .join('');
  }

  function renderStage() {
    const sk = state.sketch;
    if (!sk || sk.phase !== 'drawing') return;

    const roundEl = $('sk-hud-round');
    if (roundEl) roundEl.textContent = `Round ${sk.roundNumber}/${sk.totalRounds}`;

    const modeEl = $('sk-hud-mode');
    if (modeEl && sk.modeMeta) modeEl.textContent = `${sk.modeMeta.emoji} ${sk.modeMeta.name}`;

    const coopEl = $('sk-hud-coop');
    if (coopEl) {
      const isCoop = sk.mode === 'coop-vs-santa';
      coopEl.classList.toggle('is-hidden', !isCoop);
      if (isCoop) {
        coopEl.textContent = `🤝 Family ${sk.coopScore?.family || 0} – ${sk.coopScore?.santa || 0} Santa`;
      }
    }

    const dName = $('sk-drawer-name');
    const dAv = $('sk-drawer-avatar');
    if (dName) dName.textContent = sk.drawerName || 'Artist';
    if (dAv) {
      if (sk.currentDrawer?.heroUrl) {
        dAv.innerHTML = `<img src="${esc(sk.currentDrawer.heroUrl)}" alt="${esc(sk.drawerName)}" />`;
      } else {
        dAv.textContent = sk.drawerName ? sk.drawerName.charAt(0).toUpperCase() : '🎨';
      }
    }

    updateCountdownDisplay();
    renderWordBanner();
    renderDrawToolbar();

    const santaText = $('sk-santa-text');
    if (santaText) {
      santaText.textContent =
        sk.santaComment?.text || 'Ho Ho Ho! Watch the easel and guess fast!';
    }

    // Guess bar: visible ONLY to non-drawers when NOT in TV Watch mode!
    const mine = isMyTurn();
    const alreadySolved = (sk.solvedBy || []).some(
      (s) => s.playerId === state.myCharId || s.charId === state.myCharId
    );
    const guessForm = $('sk-guess-form');
    if (guessForm) {
      const hideGuess = mine || tvMode || alreadySolved || sk.mode === 'beat-santa';
      guessForm.classList.toggle('is-hidden', hideGuess);
    }

    // Live family guess feed
    const feedEl = $('sk-guess-feed');
    if (feedEl) {
      const guesses = sk.guesses || [];
      if (!guesses.length) {
        feedEl.innerHTML = '<li class="sk-feed-empty">Waiting for the first holiday guess…</li>';
      } else {
        feedEl.innerHTML = [...guesses]
          .reverse()
          .map((g) => {
            const cls = g.correct ? 'is-correct' : g.close ? 'is-close' : '';
            return `<li class="${cls}"><strong>${esc(g.playerName)}:</strong> ${esc(g.text)}</li>`;
          })
          .join('');
      }
    }

    renderScoreboardInto($('sk-scoreboard'), sk.players || []);
  }

  function updateCountdownDisplay() {
    const sk = state.sketch;
    const pill = $('sk-timer-pill');
    if (!pill || !sk || sk.phase !== 'drawing') return;
    let secs = sk.roundSeconds || 60;
    if (sk.roundStage === 'active' && sk.roundEndsAt) {
      secs = Math.max(0, Math.ceil((sk.roundEndsAt - Date.now()) / 1000));
    }
    pill.textContent = sk.roundStage === 'ready' ? `⏱️ ${secs}s (ready)` : `⏱️ ${secs}s`;
    pill.classList.toggle('is-urgent', sk.roundStage === 'active' && secs <= 15);
  }

  async function prepareRevealOriginalImage() {
    const sk = state.sketch;
    if (!sk) return;
    const key = `${sk.roundNumber}:${sk.strokeVersion}`;
    if (state.lastRevealRoundKey === key && state.lastOriginalDataUrl) return;
    state.lastRevealRoundKey = key;

    // Local fast render first so reveal feels instant
    if (state.strokes.length > 0) {
      state.lastOriginalDataUrl = renderLocalStrokesToDataUrl();
      const origImg = $('sk-reveal-original-img');
      if (origImg) origImg.src = state.lastOriginalDataUrl;
      return;
    }

    // Fallback to server rasterizer if strokes weren't hydrated yet
    try {
      const exp = await apiJson('/api/sketch/export-original');
      if (exp.originalDrawingDataUrl) {
        state.lastOriginalDataUrl = exp.originalDrawingDataUrl;
        const origImg = $('sk-reveal-original-img');
        if (origImg) origImg.src = state.lastOriginalDataUrl;
      }
    } catch (_) {}
  }

  function renderReveal() {
    const sk = state.sketch;
    if (!sk || (sk.phase !== 'reveal' && sk.phase !== 'finished')) return;

    const isFinished = sk.phase === 'finished';
    const eyebrow = $('sk-reveal-eyebrow');
    if (eyebrow) {
      eyebrow.textContent = isFinished
        ? '🏆 Final Podium!'
        : `🎉 Round ${sk.roundNumber}/${sk.totalRounds} Complete!`;
    }

    const wordEl = $('sk-reveal-word');
    if (wordEl) {
      const emoji = sk.promptInfo?.emoji || '🎨';
      const word = sk.promptInfo?.word || 'Holiday Masterpiece';
      wordEl.textContent = `${emoji} ${word}`;
    }

    const sumEl = $('sk-reveal-summary');
    if (sumEl) {
      sumEl.textContent = isFinished
        ? sk.lastEvent?.message || sk.roundSummaryText || 'What a joyful game!'
        : sk.roundSummaryText || '';
    }

    if (!state.lastOriginalDataUrl) {
      prepareRevealOriginalImage();
    } else {
      const origImg = $('sk-reveal-original-img');
      if (origImg && origImg.src !== state.lastOriginalDataUrl) {
        origImg.src = state.lastOriginalDataUrl;
      }
    }

    // Optional Magic Paintbrush side-by-side preview (original NEVER overwritten!)
    const glowUrl = state.lastGlowUpDataUrl || sk.magicGlowUp?.glowUpDataUrl || null;
    const magicCard = $('sk-magic-card');
    const magicImg = $('sk-reveal-magic-img');
    const useGlowWrap = $('sk-use-glowup-wrap');
    if (glowUrl && magicCard && magicImg) {
      magicImg.src = glowUrl;
      magicCard.classList.remove('is-hidden');
      if (useGlowWrap) useGlowWrap.classList.remove('is-hidden');
    } else {
      if (magicCard) magicCard.classList.add('is-hidden');
      if (useGlowWrap) useGlowWrap.classList.add('is-hidden');
    }

    const magicBtn = $('sk-btn-magic-preview');
    const magicStatus = $('sk-magic-status');
    if (magicBtn) {
      const enabled = Boolean(sk.capabilities?.magicGlowUpEnabled);
      const generating = sk.magicGlowUp?.status === 'generating';
      magicBtn.disabled = !enabled || generating || Boolean(glowUrl);
      if (generating) {
        magicBtn.textContent = '✨ Painting Magic Glow-Up…';
      } else if (glowUrl) {
        magicBtn.textContent = '✨ Magic Paintbrush Ready!';
      } else if (!enabled) {
        magicBtn.textContent = '✨ Magic Paintbrush Resting';
      } else {
        magicBtn.textContent = '✨ Paint a Storybook Glow-Up';
      }
      if (magicStatus) {
        if (sk.magicGlowUp?.status === 'error' && sk.magicGlowUp?.error) {
          magicStatus.textContent = sk.magicGlowUp.error;
        } else if (!enabled) {
          magicStatus.textContent = 'Your original drawing is ready to save, hang on our tree, or add to the Picture Book!';
        } else if (glowUrl) {
          magicStatus.textContent = 'Both your untouched original drawing AND Santa’s Magic Glow-Up are ready!';
        }
      }
    }

    // Show "Bring to Life in Toybox" button only when Magical Toy Garage integration is enabled!
    const toyboxBtn = $('sk-keep-toybox');
    if (toyboxBtn) {
      toyboxBtn.classList.toggle('is-hidden', !Boolean(sk.capabilities?.toyboxEnabled));
    }

    const scoresTitle = $('sk-reveal-scores-title');
    if (scoresTitle) {
      scoresTitle.textContent =
        sk.mode === 'coop-vs-santa'
          ? `🤝 Team Family ${sk.coopScore?.family || 0} – ${sk.coopScore?.santa || 0} Santa`
          : isFinished
            ? '🏆 Final Standings'
            : '🏆 Standings';
    }
    renderScoreboardInto($('sk-reveal-scoreboard'), sk.players || []);

    const nextBtn = $('sk-btn-next-round');
    const playAgainBtn = $('sk-btn-play-again');
    const finishBtn = $('sk-btn-finish-game');
    if (nextBtn) {
      nextBtn.classList.toggle('is-hidden', isFinished);
      nextBtn.textContent =
        sk.roundNumber >= sk.totalRounds ? '🏆 See Final Podium' : '➡️ Next Round';
    }
    if (playAgainBtn) playAgainBtn.classList.toggle('is-hidden', !isFinished);
    if (finishBtn) finishBtn.classList.toggle('is-hidden', isFinished);
  }

  function renderAll() {
    renderMyIdentity();
    const sk = state.sketch;
    const phase = sk?.phase || 'lobby';
    const isLobby = phase === 'idle' || phase === 'lobby';
    const isDrawing = phase === 'drawing';
    const isReveal = phase === 'reveal' || phase === 'finished';

    $('sk-view-lobby')?.classList.toggle('is-hidden', !isLobby);
    $('sk-view-stage')?.classList.toggle('is-hidden', !isDrawing);
    $('sk-view-reveal')?.classList.toggle('is-hidden', !isReveal);

    if (isLobby) renderLobby();
    if (isDrawing) renderStage();
    if (isReveal) renderReveal();
  }

  // ==========================================================================
  // KEEPSAKE & TOYBOX BUTTONS -> POST /api/games/sketch/save-keepsake & toybox/launch
  // ==========================================================================
  async function handleKeepsakeAction(kind) {
    if (state.savingKeepsake) return;
    const sk = state.sketch;
    const statusEl = $('sk-keepsake-status');
    const setStatus = (html, isError = false) => {
      if (!statusEl) return;
      statusEl.innerHTML = html;
      statusEl.classList.toggle('is-error', isError);
      statusEl.classList.remove('is-hidden');
    };

    state.savingKeepsake = true;
    document.querySelectorAll('[data-keepsake]').forEach((b) => (b.disabled = true));
    setStatus(kind === 'toybox' ? '🚗 Packing your original drawing for the Magical Toy Garage…' : '🎄 Saving your holiday drawing…');

    try {
      let originalDrawingDataUrl = state.lastOriginalDataUrl;
      if (!originalDrawingDataUrl && state.strokes.length > 0) {
        originalDrawingDataUrl = renderLocalStrokesToDataUrl();
      }
      if (!originalDrawingDataUrl) {
        const exp = await apiJson('/api/sketch/export-original');
        originalDrawingDataUrl = exp.originalDrawingDataUrl;
      }

      const glowUpDataUrl = state.lastGlowUpDataUrl || sk?.magicGlowUp?.glowUpDataUrl || null;
      const useGlowUpAsOrnament = Boolean(glowUpDataUrl && $('sk-use-glowup-check')?.checked);
      const message = String($('sk-keepsake-message')?.value || '').trim();
      const household = String($('sk-keepsake-household')?.value || '').trim();
      const artistName = sk?.currentDrawer?.name || state.myName || 'Family Artist';
      const roundWord = sk?.promptInfo?.word || 'Holiday Drawing';
      const charId = sk?.currentDrawer?.charId || state.myCharId || '';

      const body = {
        artistName,
        roundWord,
        charId,
        household,
        message,
        originalDrawingDataUrl,
        ...(glowUpDataUrl ? { glowUpDataUrl } : {}),
        useGlowUpAsOrnament,
        addToPictureBook: kind === 'book',
        hangImmediately: kind === 'hang',
        createTreeDraft: kind === 'ornament',
      };

      const resp = await apiJson('/api/games/sketch/save-keepsake', {
        method: 'POST',
        body,
        includeCreatorToken: true,
      });

      if (kind === 'toybox') {
        const assetId = resp?.reusableAsset?.assetId || '';
        if (!assetId) {
          throw new Error('Could not prepare your original drawing for the Magical Toy Garage.');
        }
        setStatus('🚗 Starting your engine in the Magical Toy Garage…');
        const launch = await apiJson('/api/games/toybox/launch', {
          method: 'POST',
          body: {
            role: 'driver',
            displayName: state.myName || artistName,
            characterId: state.myCharId || charId,
            characterName: state.myName || artistName,
            drawingAssetId: assetId,
            vehicleAssetTitle: roundWord,
            returnSurface: 'sketch',
            returnLabel: 'Return to Sketch & Guess',
          },
        });
        if (!launch?.launchUrl) {
          throw new Error('Magical Toy Garage is not ready to launch right now.');
        }
        location.href = launch.launchUrl;
        return;
      }

      if (kind === 'ornament' && resp?.draft?.treeUrl) {
        setStatus('🎄 Opening the Family Tree Ornament Studio…');
        location.href = resp.draft.treeUrl;
        return;
      }
      if (kind === 'hang') {
        setStatus(
          `✨ Hung on our Family Christmas Tree! <a href="/v/${SLUG_ENC}/tree" style="color:#fae3a2;text-decoration:underline;margin-left:6px">See It on the Tree →</a>`
        );
      } else if (kind === 'book') {
        setStatus(
          `📖 Added to our Family Picture Book! <a href="/v/${SLUG_ENC}/book" style="color:#fae3a2;text-decoration:underline;margin-left:6px">Open Picture Book →</a>`
        );
      } else {
        const dlHref = resp?.drawingUrl || originalDrawingDataUrl;
        setStatus(
          `💾 Drawing saved! <a href="${esc(dlHref)}" download="holiday-drawing.png" style="color:#fae3a2;text-decoration:underline;margin-left:6px">Download PNG</a>`
        );
      }
    } catch (err) {
      if (err.status === 404 && state.lastOriginalDataUrl && kind === 'save') {
        setStatus(
          `💾 Ready to download locally! <a href="${esc(state.lastOriginalDataUrl)}" download="holiday-drawing.png" style="color:#fae3a2;text-decoration:underline;margin-left:6px">Download PNG</a>`
        );
      } else {
        setStatus(esc(err.message || 'Could not save drawing right now — please try again.'), true);
      }
    } finally {
      state.savingKeepsake = false;
      document.querySelectorAll('[data-keepsake]').forEach((b) => (b.disabled = false));
    }
  }

  // ==========================================================================
  // MODALS & EVENT LISTENERS
  // ==========================================================================
  function openModal(id) {
    $(id)?.classList.remove('is-hidden');
  }
  function closeModal(id) {
    $(id)?.classList.add('is-hidden');
  }

  function renderCharacterModal() {
    const grid = $('sk-char-grid');
    if (!grid) return;
    if (!state.characters.length) {
      grid.innerHTML = '<p class="sk-empty-note" style="color:#523b2a">No sculpted village characters loaded yet — type your name below!</p>';
    } else {
      grid.innerHTML = state.characters
        .map((c) => {
          const isSel = c.id === state.myCharId;
          const img = c.heroUrl
            ? `<img src="${esc(c.heroUrl)}" alt="${esc(c.name)}" loading="lazy" />`
            : `<span class="sk-me-avatar">${esc((c.name || '?')[0].toUpperCase())}</span>`;
          return `
            <button type="button" class="sk-char-card${isSel ? ' is-selected' : ''}" data-pick-char="${esc(c.id)}">
              ${img}
              <span>${esc(c.name)}</span>
            </button>
          `;
        })
        .join('');
    }
    openModal('sk-char-modal');
  }

  function wireEvents() {
    updateUniversalNavLinks();
    window.addEventListener('resize', updateUniversalNavLinks);

    // Leaving via <- Games or <- Village leaves ONLY this device (never ends shared round!)
    $('sk-nav-games')?.addEventListener('click', () => leavePersonallyOnly());
    $('sk-nav-village')?.addEventListener('click', () => leavePersonallyOnly());
    $('sk-nav-help')?.addEventListener('click', () => openModal('sk-help-modal'));
    $('sk-nav-invite')?.addEventListener('click', openInviteDialog);

    // Sound & TV Watch View
    $('sk-btn-sound')?.addEventListener('click', (e) => {
      state.soundOn = !state.soundOn;
      e.currentTarget.setAttribute('aria-pressed', String(state.soundOn));
      e.currentTarget.textContent = state.soundOn ? '🔊 Sound On' : '🔇 Muted';
    });
    $('sk-btn-tv-mode')?.addEventListener('click', () => {
      tvMode = true;
      applyTvMode();
      sendPresenceLocation();
    });
    $('sk-tv-exit-btn')?.addEventListener('click', () => {
      tvMode = false;
      applyTvMode();
      sendPresenceLocation();
    });

    // Identity & Roster
    $('sk-btn-switch-char')?.addEventListener('click', renderCharacterModal);
    $('sk-btn-host-menu')?.addEventListener('click', () => openModal('sk-host-modal'));

    $('sk-btn-join-me')?.addEventListener('click', async () => {
      if (!state.myName) {
        renderCharacterModal();
        return;
      }
      try {
        const data = await apiJson('/api/sketch/join', {
          method: 'POST',
          body: { village: SLUG, charId: state.myCharId, name: state.myName, heroUrl: state.myHeroUrl },
        });
        if (data.sketch) applySketchState(data.sketch, { hydrateStrokes: true });
        if (data.secret) {
          state.secret = data.secret;
          renderWordBanner();
        }
        showToast(`🎨 ${state.myName} joined Santa’s Sketch & Guess!`);
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });

    $('sk-btn-add-cast')?.addEventListener('click', async () => {
      try {
        const data = await apiJson('/api/sketch/add-cast', { method: 'POST', body: { village: SLUG } });
        if (data.sketch) applySketchState(data.sketch);
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });

    // Lobby Mode Cards
    $('sk-mode-grid')?.addEventListener('click', async (e) => {
      const card = e.target.closest('[data-mode]');
      if (!card) return;
      try {
        const data = await apiJson('/api/sketch/config', {
          method: 'POST',
          body: { village: SLUG, mode: card.dataset.mode },
        });
        if (data.sketch) applySketchState(data.sketch);
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });

    $('sk-timer-pills')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-seconds]');
      if (!btn) return;
      try {
        const data = await apiJson('/api/sketch/config', {
          method: 'POST',
          body: { village: SLUG, roundSeconds: Number(btn.dataset.seconds) },
        });
        if (data.sketch) applySketchState(data.sketch);
      } catch (_) {}
    });

    $('sk-rounds-pills')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-rounds]');
      if (!btn) return;
      try {
        const data = await apiJson('/api/sketch/config', {
          method: 'POST',
          body: { village: SLUG, totalRounds: Number(btn.dataset.rounds) },
        });
        if (data.sketch) applySketchState(data.sketch);
      } catch (_) {}
    });

    // Optional Host Custom Holiday Topic Pack
    $('sk-btn-custom-topic')?.addEventListener('click', async () => {
      const input = $('sk-custom-topic-input');
      const status = $('sk-custom-topic-status');
      const btn = $('sk-btn-custom-topic');
      const topic = String(input?.value || '').trim();
      if (!topic) {
        if (status) status.textContent = 'Type a holiday topic first!';
        return;
      }
      btn.disabled = true;
      if (status) status.textContent = '✨ Creating 8 custom holiday prompts…';
      try {
        const data = await apiJson('/api/sketch/custom-topic', {
          method: 'POST',
          body: { village: SLUG, topic, charId: state.myCharId },
        });
        if (data.sketch) applySketchState(data.sketch);
        if (data.secret) state.secret = data.secret;
        if (status) status.textContent = `🎉 Loaded "${data.packTitle}" (${data.promptCount} prompts)!`;
      } catch (err) {
        if (status) status.textContent = err.message;
      } finally {
        btn.disabled = false;
      }
    });

    // Start Game
    $('sk-btn-start-game')?.addEventListener('click', async () => {
      try {
        const data = await apiJson('/api/sketch/start', {
          method: 'POST',
          body: {
            village: SLUG,
            charId: state.myCharId,
            playerId: state.myCharId,
            playerName: state.myName || 'Artist',
          },
        });
        if (data.secret) state.secret = data.secret;
        if (data.sketch) applySketchState(data.sketch, { hydrateStrokes: true });
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });

    // Drawing controls
    $('sk-color-swatches')?.addEventListener('click', (e) => {
      const sw = e.target.closest('[data-color]');
      if (!sw) return;
      state.selectedColor = sw.dataset.color;
      renderDrawToolbar();
    });

    $('sk-size-pills')?.addEventListener('click', (e) => {
      const sz = e.target.closest('[data-brush]');
      if (!sz) return;
      state.selectedBrushPx = Number(sz.dataset.brush) || 13;
      renderDrawToolbar();
    });

    $('sk-btn-undo')?.addEventListener('click', () => {
      if (!isMyTurn() || !state.strokes.length) return;
      state.strokes.pop();
      redrawCanvas();
      sendWs({ type: 'sketch:stroke:undo', playerId: state.myCharId });
    });

    $('sk-btn-clear')?.addEventListener('click', () => {
      if (!isMyTurn()) return;
      state.strokes = [];
      redrawCanvas();
      sendWs({ type: 'sketch:canvas:clear', playerId: state.myCharId });
    });

    $('sk-btn-skip-word')?.addEventListener('click', async () => {
      try {
        const data = await apiJson('/api/sketch/skip-word', {
          method: 'POST',
          body: { village: SLUG, playerId: state.myCharId },
        });
        if (data.secret) state.secret = data.secret;
        if (data.sketch) applySketchState(data.sketch);
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });

    $('sk-btn-reveal-now')?.addEventListener('click', async () => {
      try {
        const data = await apiJson('/api/sketch/end-round', { method: 'POST', body: { village: SLUG } });
        if (data.sketch) applySketchState(data.sketch);
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });

    $('sk-btn-santa-peek')?.addEventListener('click', () => triggerSantaPeek({ force: true }));

    // Family Guess Submit
    $('sk-guess-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('sk-guess-input');
      const fb = $('sk-guess-feedback');
      const guess = String(input?.value || '').trim();
      if (!guess) return;
      input.value = '';
      try {
        const data = await apiJson('/api/sketch/guess', {
          method: 'POST',
          body: {
            village: SLUG,
            charId: state.myCharId,
            playerId: state.myCharId,
            playerName: state.myName || 'Guest',
            guess,
          },
        });
        if (fb) {
          fb.classList.remove('is-hidden', 'is-win');
          if (data.matched) {
            fb.classList.add('is-win');
            fb.textContent = `🎉 YOU NAILED IT! (+${data.points} pts!)`;
          } else if (data.close) {
            fb.textContent = '🔥 Ooh, SO close!! Try one tiny tweak!';
          } else {
            fb.textContent = `Not "${guess}" — keep guessing!`;
          }
        }
        if (data.sketch) applySketchState(data.sketch);
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });

    // Explicit Opt-In Santa's Magic Paintbrush (~$0.12)
    $('sk-btn-magic-preview')?.addEventListener('click', () => {
      $('sk-magic-confirm-row')?.classList.remove('is-hidden');
    });
    $('sk-btn-magic-cancel')?.addEventListener('click', () => {
      $('sk-magic-confirm-row')?.classList.add('is-hidden');
    });
    $('sk-btn-magic-confirm')?.addEventListener('click', async () => {
      $('sk-magic-confirm-row')?.classList.add('is-hidden');
      const status = $('sk-magic-status');
      if (status) status.textContent = '✨ Painting Santa’s Magic Glow-Up… your original drawing stays 100% untouched!';
      try {
        const data = await apiJson('/api/sketch/magic-glowup', {
          method: 'POST',
          body: { village: SLUG, confirmedOptIn: true },
        });
        if (data.originalDrawingDataUrl) state.lastOriginalDataUrl = data.originalDrawingDataUrl;
        if (data.glowUpDataUrl) state.lastGlowUpDataUrl = data.glowUpDataUrl;
        if (data.sketch) applySketchState(data.sketch);
      } catch (err) {
        if (status) status.textContent = err.message;
      }
    });

    // 4 Keepsake Buttons
    document.querySelectorAll('[data-keepsake]').forEach((btn) => {
      btn.addEventListener('click', () => handleKeepsakeAction(btn.dataset.keepsake));
    });

    // Reveal Navigation
    $('sk-btn-next-round')?.addEventListener('click', async () => {
      try {
        const data = await apiJson('/api/sketch/next-round', {
          method: 'POST',
          body: { village: SLUG, playerId: state.myCharId },
        });
        if (data.secret) state.secret = data.secret;
        if (data.sketch) applySketchState(data.sketch, { hydrateStrokes: true });
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });

    $('sk-btn-play-again')?.addEventListener('click', async () => {
      try {
        const data = await apiJson('/api/sketch/reset', { method: 'POST', body: { village: SLUG } });
        if (data.sketch) applySketchState(data.sketch, { hydrateStrokes: true });
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });

    $('sk-btn-finish-game')?.addEventListener('click', async () => {
      try {
        const data = await apiJson('/api/sketch/finish', {
          method: 'POST',
          body: { village: SLUG, confirmEndForAll: true },
        });
        if (data.sketch) applySketchState(data.sketch);
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });

    // Character Modal
    $('sk-char-grid')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pick-char]');
      if (!btn) return;
      const ch = state.characters.find((c) => c.id === btn.dataset.pickChar);
      if (ch) {
        selectCharacter(ch);
        closeModal('sk-char-modal');
      }
    });
    $('sk-btn-save-guest')?.addEventListener('click', () => {
      const val = String($('sk-guest-name-input')?.value || '').trim();
      if (!val) return;
      selectGuestName(val);
      closeModal('sk-char-modal');
    });

    // Host Controls Modal (explicit Host actions!)
    $('sk-host-reveal')?.addEventListener('click', async () => {
      closeModal('sk-host-modal');
      try {
        const data = await apiJson('/api/sketch/end-round', { method: 'POST', body: { village: SLUG } });
        if (data.sketch) applySketchState(data.sketch);
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });
    $('sk-host-next')?.addEventListener('click', async () => {
      closeModal('sk-host-modal');
      try {
        const data = await apiJson('/api/sketch/next-round', {
          method: 'POST',
          body: { village: SLUG, playerId: state.myCharId },
        });
        if (data.secret) state.secret = data.secret;
        if (data.sketch) applySketchState(data.sketch, { hydrateStrokes: true });
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });
    $('sk-host-reset')?.addEventListener('click', async () => {
      closeModal('sk-host-modal');
      try {
        const data = await apiJson('/api/sketch/reset', { method: 'POST', body: { village: SLUG } });
        if (data.sketch) applySketchState(data.sketch, { hydrateStrokes: true });
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });
    $('sk-host-end-all')?.addEventListener('click', async () => {
      closeModal('sk-host-modal');
      try {
        const data = await apiJson('/api/sketch/close', {
          method: 'POST',
          body: { village: SLUG, confirmEndForAll: true },
        });
        if (data.sketch) applySketchState(data.sketch, { hydrateStrokes: true });
        showToast('🏁 Game ended for everyone by Host.');
      } catch (err) {
        showToast(err.message, { isError: true });
      }
    });

    // Modal closers + Escape
    document.querySelectorAll('[data-sk-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.skClose));
    });
    document.querySelectorAll('.fux-backdrop').forEach((bg) => {
      bg.addEventListener('click', (e) => {
        if (e.target === bg) closeModal(bg.id);
      });
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        ['sk-help-modal', 'sk-char-modal', 'sk-host-modal'].forEach(closeModal);
      }
    });
  }

  // ==========================================================================
  // BOOTSTRAP
  // ==========================================================================
  async function init() {
    loadSavedIdentity();
    wireEvents();
    setupCanvasPointers();

    if (window.FamilySocial && typeof window.FamilySocial.init === 'function') {
      window.FamilySocial.init({
        slug: SLUG,
        getActiveChar: () =>
          state.characters.find((c) => c.id === state.myCharId) ||
          (state.myName ? { id: state.myCharId, name: state.myName } : null),
        getCurrentPlace: () => ({
          districtId: 'gingerbread',
          districtName: "Santa's Sketch & Guess",
          interiorId: '',
        }),
        isCleanTvPresentation: () => tvMode,
        onToastMessage: (m) => showToast(m),
      });
    }

    try {
      const [vState, skState] = await Promise.all([
        apiJson('/api/state').catch(() => null),
        apiJson(`/api/sketch/state?playerId=${encodeURIComponent(state.myCharId)}`).catch(() => null),
      ]);
      if (vState?.state) {
        state.village = vState.state;
        state.characters = Array.isArray(vState.state.characters) ? vState.state.characters : [];
        syncIdentityFromCharacters();
      }
      if (skState?.secret) state.secret = skState.secret;
      if (skState?.sketch) {
        applySketchState(skState.sketch, { hydrateStrokes: true });
      }
    } catch (_) {}

    applyTvMode();
    connectWebSocket();

    state.countdownTimer = setInterval(updateCountdownDisplay, 500);
  }

  init();
})();
