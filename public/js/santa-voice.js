(function () {
  const ELEVEN_SDK_URL = 'https://esm.sh/@elevenlabs/client@1.44.0';
  const IDLE_TIMEOUT_MS = 75000;
  const HEARTBEAT_INTERVAL_MS = 15000;

  let hooks = null;
  let sdkModulePromise = null;
  let conversation = null;
  let activeSessionId = null;
  let sessionStartedAt = 0;
  let hasConnected = false;
  let warnedLowTime = false;
  let maxDurationSeconds = 600;
  let heartbeatTimer = null;
  let countdownTimer = null;
  let remoteLiveState = null;
  let state = 'idle'; // idle | connecting | listening | speaking
  let isMuted = false;
  let lastCaption = '';

  // Single-still "Show Santa Something" camera state (NEVER auto-started, NEVER AI-triggered!)
  let previewStream = null;
  let stillCapturePending = false;

  const hudEl = () => document.getElementById('santa-voice-hud');
  const getTriggerButtons = () =>
    [
      document.getElementById('btn-santa-voice'),
      document.getElementById('btn-tv-santa'),
      document.getElementById('btn-join-santa-live'),
    ].filter(Boolean);

  function getVillageQuery() {
    const slug = hooks?.getSlug?.() || '';
    return slug ? `?village=${encodeURIComponent(slug)}` : '';
  }

  function getPolicy() {
    return hooks?.getPolicy?.() || {};
  }

  function isHostUser() {
    return Boolean(hooks?.isHost?.());
  }

  function isCameraActionAllowed() {
    const p = getPolicy();
    return Boolean(isHostUser() && !p.isSocial && p.cameraEligible && p.cameraEnabled && p.allowWebcamVision);
  }

  function loadSdk() {
    if (typeof window.__SANTA_CONVAI_SDK_LOADER__ === 'function') {
      return Promise.resolve(window.__SANTA_CONVAI_SDK_LOADER__());
    }
    if (!sdkModulePromise) {
      sdkModulePromise = import(ELEVEN_SDK_URL);
    }
    return sdkModulePromise;
  }

  function openFallbackGuide() {
    if (window.SantaGuide && typeof window.SantaGuide.open === 'function') {
      window.SantaGuide.open();
      return true;
    }
    return false;
  }

  function classifyMicError(err) {
    const name = String(err?.name || '');
    const msg = String(err?.message || '');
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || /denied|not allowed/i.test(msg)) {
      return 'Microphone access is blocked — allow mic permission in your browser settings to talk with Santa, or tap Ask Santa Guide anytime!';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || /no.*microphone|requested device not found/i.test(msg)) {
      return 'No microphone was found on this screen — connect a mic or talk to Santa right from your phone!';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
      return 'Your microphone is currently in use by another app or browser tab — close that mic and try again!';
    }
    if (name === 'SecurityError' || /https|secure/i.test(msg)) {
      return 'Microphone access requires a secure HTTPS connection — open this world over HTTPS or use Ask Santa Guide!';
    }
    return msg || 'Could not access microphone — check mic permission or tap Ask Santa Guide!';
  }

  function resetIdleTimer() {
    if (idleTimer) clearTimeout(idleTimer);
    if (!conversation) return;
    idleTimer = setTimeout(() => {
      if (conversation) {
        stop('🎅 Santa popped back to check on the reindeer — tap Ask Santa anytime!');
      }
    }, IDLE_TIMEOUT_MS);
  }

  let idleTimer = null;
  function clearTimers() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
  }

  function formatRemaining(secs) {
    const s = Math.max(0, Math.floor(Number(secs) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function updateHud({ statusText, caption } = {}) {
    const hud = hudEl();
    const buttons = getTriggerButtons();
    const active = state !== 'idle';
    const remoteActive = Boolean(!active && remoteLiveState && remoteLiveState.active && remoteLiveState.sessionId !== activeSessionId);
    const policy = getPolicy();

    for (const btn of buttons) {
      btn.classList.toggle('is-active', active);
      btn.classList.toggle('is-remote-live', remoteActive);
      const isCompactTv = btn.id === 'btn-tv-santa';
      const isMobileTile = btn.id === 'btn-join-santa-live';
      const setBtnLabel = (fullText, shortLabel) => {
        if (isMobileTile) {
          const spans = btn.querySelectorAll('span');
          if (spans.length >= 2) {
            spans[1].textContent = shortLabel;
            return;
          }
        }
        btn.textContent = fullText;
      };
      if (policy && policy.allowLiveSanta === false) {
        setBtnLabel(isCompactTv ? '🎅 Santa' : '🎅 Ask Santa', 'Ask Santa');
        btn.title = 'Ask Santa Guide (instant free holiday tips!)';
      } else if (active) {
        const lbl = state === 'connecting' ? 'Calling...' : 'Santa On Air';
        setBtnLabel(
          state === 'connecting' ? '🎅 Calling...' : isCompactTv ? '🎅 On Air' : '🎅 Santa On Air',
          lbl
        );
        btn.title = 'Tap to end Live Santa call';
      } else if (remoteActive) {
        const who = remoteLiveState.speakerName ? ` w/ ${remoteLiveState.speakerName}` : '';
        setBtnLabel(isCompactTv ? '🎅 Live' : `🎅 Live${who}`, 'Santa Live!');
        btn.title = `Santa is live${who} right now — enjoy the show!`;
      } else {
        setBtnLabel(isCompactTv ? '🎅 Santa' : '🎅 Santa Live', 'Santa Live');
        btn.title = 'Talk live with Santa Claus!';
      }
    }

    if (!hud) return;
    hud.classList.toggle('is-active', active || remoteActive);
    hud.classList.toggle('is-remote-only', remoteActive);
    document.body.classList.toggle('santa-hud-visible', active || remoteActive);
    hud.dataset.mode = active ? state : remoteActive ? 'remote' : 'idle';

    const statusEl = hud.querySelector('.santa-hud-status');
    const captionEl = hud.querySelector('.santa-hud-caption');
    const muteBtn = hud.querySelector('#btn-santa-mute');
    const visionBtn = hud.querySelector('#btn-santa-vision');
    const endBtn = hud.querySelector('#btn-santa-end');

    if (remoteActive) {
      const who = remoteLiveState.speakerName ? ` with ${remoteLiveState.speakerName}` : ' with family';
      const via = remoteLiveState.deviceType === 'phone' ? ' on their phone' : ' on the big screen';
      if (statusEl) statusEl.textContent = `Santa is live${who}${via}!`;
      if (captionEl) captionEl.textContent = 'Watch the village — Santa can trigger snowballs, gift drops, and village tours live!';
      if (muteBtn) muteBtn.style.display = 'none';
      if (visionBtn) visionBtn.style.display = 'none';
      if (endBtn) endBtn.style.display = 'none';
      return;
    }

    if (muteBtn) muteBtn.style.display = '';
    if (endBtn) endBtn.style.display = '';

    if (statusEl) {
      let timerSuffix = '';
      if (active && sessionStartedAt && maxDurationSeconds) {
        const elapsed = Math.floor((Date.now() - sessionStartedAt) / 1000);
        const rem = Math.max(0, maxDurationSeconds - elapsed);
        if (policy.isSocial || rem <= 60) {
          timerSuffix = ` (${formatRemaining(rem)} left)`;
        }
      }
      statusEl.textContent =
        (statusText ||
          (state === 'connecting'
            ? 'Calling the North Pole...'
            : state === 'speaking'
              ? 'Santa is speaking...'
              : 'Listening — ask Santa anything!')) + timerSuffix;
    }
    if (caption !== undefined) lastCaption = caption;
    if (captionEl) {
      captionEl.textContent =
        lastCaption || 'Try: "Visit the Toy Workshop!", "Start a snowball fight!", "Drop gifts!", or "Open Holiday Feud!"';
    }
    if (muteBtn) {
      muteBtn.classList.toggle('is-muted', isMuted);
      muteBtn.textContent = isMuted ? '🔇 Muted' : '🎤 Mic';
    }
    if (visionBtn) {
      // Strictly hidden unless eligible private host has explicitly enabled camera in Host Settings!
      const canShowCam = isCameraActionAllowed();
      visionBtn.style.display = canShowCam ? '' : 'none';
      visionBtn.textContent = '📷 Show Santa Something';
    }
  }

  // =========================================================================
  // HOST-ONLY EXPLICIT SINGLE-STILL "SHOW SANTA SOMETHING" CAMERA FLOW
  // - Never activated by AI tool calls, invite links, guests, or remembered permission.
  // - Always shows local preview + explanation + separate confirmation for ONE still.
  // - Immediately stops all camera tracks on capture, cancel, exit, backgrounding, disconnect, or error.
  // - Never auto-resumes. Independent of microphone permission!
  // =========================================================================
  function releasePreviewCamera() {
    if (previewStream) {
      try {
        previewStream.getTracks().forEach((t) => t.stop());
      } catch (_) {}
      previewStream = null;
    }
    const videoEl = document.getElementById('santa-still-video');
    if (videoEl) {
      try { videoEl.pause(); } catch (_) {}
      videoEl.srcObject = null;
    }
    const legacyVideo = document.getElementById('santa-vision-video');
    if (legacyVideo) legacyVideo.srcObject = null;
  }

  function closeShowSantaModal(bannerMsg) {
    releasePreviewCamera();
    stillCapturePending = false;
    const modal = document.getElementById('modal-santa-still');
    if (modal) modal.classList.add('is-hidden');
    if (bannerMsg) hooks?.showBanner?.(bannerMsg, 2600);
  }

  async function openShowSantaModal() {
    if (!isCameraActionAllowed()) {
      hooks?.showBanner?.('📷 Santa camera is off or unavailable for this world.', 3000);
      return;
    }
    const modal = document.getElementById('modal-santa-still');
    const videoEl = document.getElementById('santa-still-video');
    const statusEl = document.getElementById('santa-still-status');
    const sendBtn = document.getElementById('btn-santa-still-send');
    if (!modal || !videoEl) return;

    releasePreviewCamera();
    modal.classList.remove('is-hidden');
    if (statusEl) statusEl.textContent = 'Starting local camera preview (nothing is sent yet)...';
    if (sendBtn) sendBtn.disabled = true;

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Camera is not available in this browser');
      }
      // Video ONLY — keeps microphone permission strictly independent!
      previewStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      });
      videoEl.srcObject = previewStream;
      await videoEl.play().catch(() => {});
      if (statusEl) {
        statusEl.textContent =
          'Local preview active. Hold up a decoration, ornament, or festive sweater, then tap "Confirm & Send This One Still".';
      }
      if (sendBtn) sendBtn.disabled = false;
    } catch (err) {
      releasePreviewCamera();
      if (statusEl) {
        statusEl.textContent = `Camera unavailable (${err.message || 'permission denied'}). You can still enjoy Santa without camera!`;
      }
    }
  }

  async function confirmAndSendSingleStill() {
    if (stillCapturePending) return;
    if (!isCameraActionAllowed() || !previewStream) {
      closeShowSantaModal('📷 Camera stopped — nothing was sent.');
      return;
    }
    stillCapturePending = true;
    const videoEl = document.getElementById('santa-still-video');
    const statusEl = document.getElementById('santa-still-status');
    const sendBtn = document.getElementById('btn-santa-still-send');
    const qInput = document.getElementById('santa-still-question');
    if (sendBtn) sendBtn.disabled = true;
    if (statusEl) statusEl.textContent = 'Capturing ONE still and turning camera off...';

    let imageBase64 = '';
    try {
      const w = videoEl?.videoWidth || 640;
      const h = videoEl?.videoHeight || 480;
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 640 / w);
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      imageBase64 = canvas.toDataURL('image/jpeg', 0.8);
    } finally {
      // ALWAYS release the camera hardware IMMEDIATELY after grabbing the single still!
      releasePreviewCamera();
    }

    try {
      const res = await fetch(`/api/santa/see${getVillageQuery()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          question: String(qInput?.value || '').trim().slice(0, 140),
          confirmSingleStill: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not share still with Santa');

      const desc = data.description || 'What a festive touch!';
      closeShowSantaModal();
      updateHud({ caption: `🎅 ${desc}` });
      hooks?.showBanner?.(`🎅 Santa says: "${desc}" (camera turned off, photo not saved)`, 6500);
    } catch (err) {
      stillCapturePending = false;
      if (statusEl) statusEl.textContent = `⚠️ ${err.message || 'Could not send still'} (camera is off).`;
    }
  }

  // Release camera immediately if tab is backgrounded, hidden, or unloaded — never auto-resume!
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && previewStream) {
      closeShowSantaModal('📷 Camera stopped because this tab moved to the background.');
    }
  });
  window.addEventListener('pagehide', () => {
    releasePreviewCamera();
    if (activeSessionId) {
      try {
        navigator.sendBeacon?.(
          `/api/santa/session/end${getVillageQuery()}`,
          new Blob([JSON.stringify({ sessionId: activeSessionId, failedPreConnect: !hasConnected })], { type: 'application/json' })
        );
      } catch (_) {}
    }
  });

  function findCharacterByName(rawName) {
    const list = hooks?.getCharacters?.() || [];
    const q = String(rawName || '').trim().toLowerCase();
    if (!q) return null;
    return (
      list.find((c) => c.name.toLowerCase() === q) ||
      list.find((c) => c.name.toLowerCase().includes(q) || q.includes(c.name.toLowerCase())) ||
      null
    );
  }

  function resolveInteriorMatch(raw, districts) {
    const allInteriors = [];
    for (let i = 0; i < districts.length; i++) {
      const d = districts[i];
      for (const room of d.interiors || []) {
        allInteriors.push({ districtIdx: i, district: d, room });
      }
    }
    const wantExterior = /\b(outside|exterior|street|front|viaduct)\b/.test(raw);
    if (wantExterior) return null;

    const direct = allInteriors.find(
      ({ room }) =>
        (room.id || '').toLowerCase() === raw ||
        (room.name || '').toLowerCase().includes(raw) ||
        (room.shortName || '').toLowerCase().includes(raw)
    );
    if (direct) return direct;

    const aliasMap = [
      { re: /hearth|gingerbread.*inside|fireplace/, id: 'gingerbread-hearth' },
      { re: /bakery|cannoli|pastry/, id: 'hoboken-bakery-interior' },
      { re: /reindeer.*(inside|stalls|barn inside)|stalls/, id: 'reindeer-barn-interior' },
      { re: /cocoa car|railcar|train.*inside/, id: 'express-railcar-interior' },
      { re: /workshop floor|toy.*inside|elf bench/, id: 'workshop-floor' },
      { re: /cocoa lounge|chalet.*inside|lodge.*inside/, id: 'chalet-lounge' },
    ];
    for (const rule of aliasMap) {
      if (rule.re.test(raw)) {
        const hit = allInteriors.find(({ room }) => room.id === rule.id);
        if (hit) return hit;
      }
    }
    return null;
  }

  // NOTE: peek_through_webcam is intentionally ABSENT from clientTools.
  // AI tool calls can NEVER access the webcam or capture images.
  function buildClientTools() {
    return {
      get_village_cast: async () => {
        resetIdleTimer();
        const chars = hooks?.getCharacters?.() || [];
        const districts = hooks?.getDistricts?.() || [];
        return JSON.stringify({
          partyTitle: hooks?.getPartyTitle?.() || 'Holiday World',
          currentDistrict: hooks?.getCurrentDistrictName?.() || 'Gingerbread Lane',
          availableDistricts: districts.map((d) => ({
            id: d.id,
            name: d.name,
            interiors: (d.interiors || []).map((r) => ({ id: r.id, name: r.name })),
          })),
          castCount: chars.length,
          characters: chars.map((c) => ({
            name: c.name,
            type: c.subjectType === 'pet' ? 'pet' : 'person',
            outfit: c.outfitId,
            style: c.styleId,
            district: c.districtId,
          })),
        });
      },

      go_to_district: async ({ district } = {}) => {
        resetIdleTimer();
        const raw = String(district || '').trim().toLowerCase();
        if (!raw) return 'Please tell me which place or room to visit.';
        const districts = hooks?.getDistricts?.() || [];

        const interiorHit = resolveInteriorMatch(raw, districts);
        if (interiorHit) {
          if (typeof hooks?.goToInterior === 'function') {
            hooks.goToInterior(interiorHit.room.id, interiorHit.districtIdx);
          } else {
            hooks?.goToDistrict?.(interiorHit.room.id);
          }
          return `Stepped inside ${interiorHit.room.name}!`;
        }

        if (raw === 'interior' || raw.includes('hearth') || raw.includes('inside')) {
          hooks?.goToDistrict?.('interior');
          return 'Stepped inside the cozy Gingerbread Hearth!';
        }

        let idx = districts.findIndex((d) => (d.id || '').toLowerCase() === raw);
        if (idx < 0) {
          idx = districts.findIndex(
            (d) =>
              (d.name || '').toLowerCase().includes(raw) ||
              (d.shortName || '').toLowerCase().includes(raw) ||
              (raw.includes('opry') && d.id === 'nashville') ||
              ((raw.includes('new jersey') || raw.includes('hoboken') || raw.includes('washington')) && d.id === 'hoboken') ||
              ((raw.includes('sled') || raw.includes('reindeer') || raw.includes('barn')) && d.id === 'ranch') ||
              ((raw.includes('workshop') || raw.includes('toy')) && d.id === 'workshop') ||
              ((raw.includes('train') || raw.includes('express') || raw.includes('depot') || raw.includes('station')) && d.id === 'express') ||
              ((raw.includes('rink') || raw.includes('skate') || raw.includes('skating') || raw.includes('pond')) && d.id === 'rink') ||
              ((raw.includes('chalet') || raw.includes('ski') || raw.includes('alpine') || raw.includes('lodge')) && d.id === 'chalet')
          );
        }
        if (idx >= 0) {
          hooks?.goToDistrict?.(idx);
          return `Brought everyone to ${districts[idx].name}!`;
        }
        hooks?.goToDistrict?.(0);
        return 'Brought everyone to Gingerbread Lane!';
      },

      trigger_party_magic: async ({ effect } = {}) => {
        resetIdleTimer();
        const e = String(effect || 'gift-drop').trim().toLowerCase();
        const normalized = e.includes('gift')
          ? 'gift-drop'
          : e.includes('opry') || e.includes('jam') || e.includes('dance')
            ? 'opry-jam'
            : e.includes('snow')
              ? 'snowball-fight'
              : e.includes('tree') || e.includes('sparkle')
                ? 'tree-sparkle'
                : 'sleigh';
        hooks?.triggerMagic?.(normalized);
        return `Triggered ${normalized} across every connected TV!`;
      },

      character_action: async ({ characterName, action, targetName, speechText } = {}) => {
        resetIdleTimer();
        const chars = hooks?.getCharacters?.() || [];
        const act = String(action || 'wave').trim().toLowerCase();
        const who = String(characterName || '').trim().toLowerCase();

        if (!chars.length) {
          return 'No characters are sculpted in the village yet — invite someone to scan the QR code!';
        }

        if (who === 'everyone' || who === 'all' || who === 'everybody') {
          chars.forEach((c, i) => {
            setTimeout(() => hooks?.triggerCharAction?.(c.id, act, speechText), i * 160);
          });
          return `Everyone in the village is doing ${act}!`;
        }

        const ch = findCharacterByName(who);
        if (!ch) {
          return `I couldn't find ${characterName} in the village yet. Currently here: ${chars.map((c) => c.name).join(', ')}.`;
        }

        let targetId;
        if (act === 'snowball' && targetName) {
          if (String(targetName).toLowerCase().includes('frosty')) {
            targetId = 'frosty';
          } else {
            const tgt = findCharacterByName(targetName);
            if (tgt) targetId = tgt.id;
          }
        }
        hooks?.triggerCharAction?.(ch.id, act, speechText, targetId);
        return `${ch.name} just performed ${act}${targetName ? ` toward ${targetName}` : ''}!`;
      },

      set_snow_level: async ({ level } = {}) => {
        resetIdleTimer();
        const raw = String(level || 'cozy').trim().toLowerCase();
        const clean = raw.includes('blizz') || raw.includes('heavy')
          ? 'blizzard'
          : raw.includes('gent') || raw.includes('light')
            ? 'gentle'
            : 'cozy';
        hooks?.setSnowLevel?.(clean);
        return `Set snowfall level to ${clean}!`;
      },

      launch_holiday_feud: async ({ open = true } = {}) => {
        resetIdleTimer();
        await hooks?.setFeudOpen?.(Boolean(open));
        return open ? 'Opened Holiday Feud on the big screen!' : 'Closed Holiday Feud and returned to the village!';
      },
    };
  }

  const NEUTRAL_SANTA_OPENERS = [
    'Ho Ho Ho! Hold everything — Blitzen just double-parked the sleigh in the snow! Who is talking to Santa?',
    'Well hello there! Santa just stepped off the North Pole stage — who wants a quick Nice List check?',
    'Emergency broadcast from the North Pole! Rudolph’s nose just lit up the gingerbread bakery — who’s calling in?',
    'Ho Ho Ho! I’ve got my Nice List right here — tell Santa what holiday magic we should trigger!',
    'Breaking news from Gingerbread Lane! Frosty is challenging somebody to a snowball showdown — who’s brave enough?',
    'Ho Ho Ho! I can smell cookies from all the way at the North Pole! Tell Santa your name — and whether you brought snacks!',
    'Jingle bells! Santa’s got a quick minute before Comet eats the tinsel — want to explore the village, drop gifts, or play Holiday Feud?',
  ];
  let lastOpenerIdx = -1;

  function pickFreshSantaOpener() {
    let idx = Math.floor(Math.random() * NEUTRAL_SANTA_OPENERS.length);
    if (idx === lastOpenerIdx) idx = (idx + 1) % NEUTRAL_SANTA_OPENERS.length;
    lastOpenerIdx = idx;
    return NEUTRAL_SANTA_OPENERS[idx];
  }

  async function notifyServerSessionEnd(sessionId, { failedPreConnect = false } = {}) {
    if (!sessionId) return;
    try {
      await fetch(`/api/santa/session/end${getVillageQuery()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, failedPreConnect }),
      });
    } catch (_) {}
  }

  function startSessionTimers() {
    clearTimers();
    resetIdleTimer();
    warnedLowTime = false;
    countdownTimer = setInterval(() => {
      if (!sessionStartedAt || state === 'idle') return;
      const elapsed = Math.floor((Date.now() - sessionStartedAt) / 1000);
      const rem = Math.max(0, maxDurationSeconds - elapsed);
      if (rem <= 25 && rem > 0 && !warnedLowTime) {
        warnedLowTime = true;
        updateHud({ caption: `🎅 About ${rem} seconds left in this live visit — wrap up your wish!` });
      }
      if (elapsed >= maxDurationSeconds) {
        stop('🎅 Ho Ho Ho! That wraps up Santa’s live visit — tap Ask Santa anytime for free holiday tips!');
        return;
      }
      updateHud();
    }, 1000);

    heartbeatTimer = setInterval(async () => {
      if (!activeSessionId || state === 'idle') return;
      try {
        const res = await fetch(`/api/santa/session/heartbeat${getVillageQuery()}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: activeSessionId }),
        });
        const hb = await res.json();
        if (hb.shouldEnd) {
          stop(hb.farewell || '🎅 Ho Ho Ho! Santa’s live visit wrapped up — tap Ask Santa anytime for free tips!');
        }
      } catch (_) {}
    }, HEARTBEAT_INTERVAL_MS);
  }

  async function requestMicPermissionIfNeeded() {
    if (typeof window !== 'undefined' && window.isSecureContext === false && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      const secErr = new Error('Microphone requires HTTPS');
      secErr.name = 'SecurityError';
      throw secErr;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const noDev = new Error('Microphone requires HTTPS or localhost');
      noDev.name = 'NotFoundError';
      throw noDev;
    }

    // Avoid a redundant double getUserMedia prompt on Safari/Chrome when permission is already known!
    let permState = 'prompt';
    try {
      if (navigator.permissions && typeof navigator.permissions.query === 'function') {
        const perm = await navigator.permissions.query({ name: 'microphone' });
        permState = perm?.state || 'prompt';
      }
    } catch (_) {}

    if (permState === 'denied') {
      const denied = new Error('Microphone permission denied');
      denied.name = 'NotAllowedError';
      throw denied;
    }

    if (permState === 'granted') {
      return;
    }

    const micTest = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    micTest.getTracks().forEach((t) => t.stop());
  }

  async function start() {
    if (state !== 'idle') return;
    const policy = getPolicy();

    // Unlock WebAudio synchronously inside the tap gesture (critical for iOS Safari!)
    window.HolidayAudio?.unlockAudio?.();

    // Free local fallback when Live Santa is compliance-gated OFF!
    if (policy && policy.allowLiveSanta === false) {
      if (!openFallbackGuide()) {
        hooks?.showBanner?.('🎅 Live voice Santa is off right now — tap Ask Santa Guide or launch a Sleigh Gift Drop!', 4200);
      }
      return;
    }

    // If another household screen is already live, let the user know gracefully without wasting a session request
    if (remoteLiveState && remoteLiveState.active) {
      const who = remoteLiveState.speakerName ? ` with ${remoteLiveState.speakerName}` : ' on another screen';
      hooks?.showBanner?.(`🎅 Santa is already live${who} right now! Enjoy the show or try again in a moment.`, 4200);
      return;
    }

    state = 'connecting';
    hasConnected = false;
    isMuted = false;
    lastCaption = 'Connecting to Santa at the North Pole...';
    window.HolidayAudio?.stopAllSpeech?.({ except: 'santa-live' });
    window.HolidayAudio?.duckMusic?.(true, 'santa-live');
    updateHud({ statusText: 'Calling the North Pole...' });

    try {
      // Request microphone ONLY (never touches camera!)
      await requestMicPermissionIfNeeded();

      const speakerName = String(hooks?.getSpeakerName?.() || '').trim().slice(0, 32);
      const deviceType = String(hooks?.getDeviceType?.() || 'tv');

      const [{ Conversation }, sessRes] = await Promise.all([
        loadSdk(),
        fetch(`/api/santa/session${getVillageQuery()}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ speakerName, deviceType }),
        }),
      ]);
      const creds = await sessRes.json();
      if (!sessRes.ok) {
        if (creds.activeSession) {
          remoteLiveState = creds.activeSession;
        }
        if (creds.farewell) {
          hooks?.showBanner?.(creds.farewell, 5500);
          cleanupSession({ failedPreConnect: true });
          openFallbackGuide();
          return;
        }
        throw new Error(creds.error || 'Santa Live Voice unavailable');
      }

      activeSessionId = creds.sessionId || null;
      maxDurationSeconds = Number(creds.maxDurationSeconds || 600);
      sessionStartedAt = Date.now();

      const clientTools = buildClientTools();
      const freshOpener = pickFreshSantaOpener();
      const callbacks = {
        clientTools,
        overrides: {
          agent: { firstMessage: freshOpener },
          conversation: { maxDurationSeconds },
        },
        onConnect: () => {
          hasConnected = true;
          state = 'listening';
          sessionStartedAt = Date.now();
          startSessionTimers();
          updateHud({ statusText: 'Santa is live — say Ho Ho Ho!' });
          const targetDesc = deviceType === 'phone' ? 'Speak into your phone!' : 'Speak right to the screen!';
          hooks?.showBanner?.(`🎅 Santa Claus is LIVE! ${targetDesc}`, 4000);
        },
        onDisconnect: () => {
          cleanupSession();
        },
        onError: (err) => {
          console.error('Santa ConvAI error:', err);
          hooks?.showBanner?.(`🎅 Santa connection hiccup: ${typeof err === 'string' ? err : err?.message || 'Try Ask Santa instead'}`, 4000);
        },
        onModeChange: ({ mode } = {}) => {
          resetIdleTimer();
          state = mode === 'speaking' ? 'speaking' : 'listening';
          updateHud();
        },
        onMessage: (msg) => {
          resetIdleTimer();
          if (msg && msg.message) {
            const prefix = msg.source === 'ai' ? '🎅 ' : '🎙️ ';
            updateHud({ caption: prefix + String(msg.message).slice(0, 140) });
          }
        },
      };

      if (creds.conversationToken) {
        try {
          conversation = await Conversation.startSession({
            conversationToken: creds.conversationToken,
            connectionType: 'webrtc',
            ...callbacks,
          });
        } catch (rtcErr) {
          if (!creds.signedUrl) throw rtcErr;
          conversation = await Conversation.startSession({
            signedUrl: creds.signedUrl,
            connectionType: 'websocket',
            ...callbacks,
          });
        }
      } else if (creds.signedUrl) {
        conversation = await Conversation.startSession({
          signedUrl: creds.signedUrl,
          connectionType: 'websocket',
          ...callbacks,
        });
      } else {
        throw new Error('No ElevenLabs voice session credentials returned');
      }

      hasConnected = true;
      startSessionTimers();
    } catch (err) {
      console.error('Santa Live start failed:', err);
      const friendly = classifyMicError(err);
      cleanupSession({ failedPreConnect: !hasConnected });
      hooks?.showBanner?.(`🎅 ${friendly}`, 5200);
    }
  }

  function cleanupSession({ failedPreConnect = false } = {}) {
    clearTimers();
    const sid = activeSessionId;
    const wasConnected = hasConnected;
    activeSessionId = null;
    sessionStartedAt = 0;
    hasConnected = false;
    warnedLowTime = false;
    conversation = null;
    state = 'idle';
    isMuted = false;
    lastCaption = '';
    releasePreviewCamera();
    window.HolidayAudio?.duckMusic?.(false, 'santa-live');
    updateHud();
    if (sid) notifyServerSessionEnd(sid, { failedPreConnect: failedPreConnect || !wasConnected });
  }

  async function stop(bannerMsg) {
    const activeConv = conversation;
    cleanupSession();
    if (activeConv) {
      try { await activeConv.endSession(); } catch (_) {}
    }
    if (bannerMsg) hooks?.showBanner?.(bannerMsg, 4000);
  }

  function toggleMute() {
    if (!conversation) return;
    isMuted = !isMuted;
    try { conversation.setMicMuted?.(isMuted); } catch (_) {}
    updateHud();
  }

  function toggle() {
    if (state === 'idle') return start();
    return stop('🎅 Santa waved goodbye! Tap Ask Santa anytime for free holiday tips!');
  }

  function onRemoteLiveState(liveState) {
    remoteLiveState = liveState && liveState.active ? liveState : null;
    updateHud();
  }

  function wireHudButtons() {
    const hud = hudEl();
    if (hud && !hud.dataset.wired) {
      hud.dataset.wired = '1';
      const muteBtn = hud.querySelector('#btn-santa-mute');
      const visionBtn = hud.querySelector('#btn-santa-vision');
      const endBtn = hud.querySelector('#btn-santa-end');
      if (muteBtn) muteBtn.addEventListener('click', toggleMute);
      if (visionBtn) visionBtn.addEventListener('click', openShowSantaModal);
      if (endBtn) endBtn.addEventListener('click', () => stop('🎅 Santa waved goodbye!'));
    }
    const sendBtn = document.getElementById('btn-santa-still-send');
    const cancelBtn = document.getElementById('btn-santa-still-cancel');
    const closeBtn = document.getElementById('btn-santa-still-close');
    if (sendBtn && !sendBtn.dataset.wired) {
      sendBtn.dataset.wired = '1';
      sendBtn.addEventListener('click', confirmAndSendSingleStill);
    }
    if (cancelBtn && !cancelBtn.dataset.wired) {
      cancelBtn.dataset.wired = '1';
      cancelBtn.addEventListener('click', () => closeShowSantaModal('📷 Camera stopped — nothing was sent.'));
    }
    if (closeBtn && !closeBtn.dataset.wired) {
      closeBtn.dataset.wired = '1';
      closeBtn.addEventListener('click', () => closeShowSantaModal());
    }
  }

  function init(stageHooks) {
    hooks = stageHooks || {};
    wireHudButtons();
    updateHud();
  }

  window.SantaLiveVoice = {
    init,
    start,
    stop,
    toggle,
    openShowSantaModal,
    closeShowSantaModal,
    onRemoteLiveState,
    refreshPolicy: () => updateHud(),
    isActive: () => state !== 'idle',
    getState: () => ({ state, activeSessionId, remoteLiveState, maxDurationSeconds }),
  };
})();
