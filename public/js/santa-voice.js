(function () {
  const ELEVEN_SDK_URL = 'https://esm.sh/@elevenlabs/client@1.44.0';
  const IDLE_TIMEOUT_MS = 75000;

  let hooks = null;
  let sdkModulePromise = null;
  let conversation = null;
  let state = 'idle'; // idle | connecting | listening | speaking
  let isMuted = false;
  let visionEnabled = false;
  let visionStream = null;
  let idleTimer = null;
  let lastCaption = '';

  const hudEl = () => document.getElementById('santa-voice-hud');
  const dockBtnEl = () => document.getElementById('btn-santa-voice');

  function loadSdk() {
    if (!sdkModulePromise) {
      sdkModulePromise = import(ELEVEN_SDK_URL);
    }
    return sdkModulePromise;
  }

  function resetIdleTimer() {
    if (idleTimer) clearTimeout(idleTimer);
    if (!conversation) return;
    idleTimer = setTimeout(() => {
      if (conversation) {
        stop('🎅 Santa popped back to check on the reindeer — tap Santa Live anytime!');
      }
    }, IDLE_TIMEOUT_MS);
  }

  function clearIdleTimer() {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  }

  function updateHud({ statusText, caption } = {}) {
    const hud = hudEl();
    const btn = dockBtnEl();
    const active = state !== 'idle';

    if (btn) {
      btn.classList.toggle('is-active', active);
      btn.textContent =
        state === 'connecting'
          ? '🎅 Calling...'
          : active
            ? '🎅 Santa On Air'
            : '🎅 Santa Live';
    }

    if (!hud) return;
    hud.classList.toggle('is-active', active);
    hud.dataset.mode = state;

    const statusEl = hud.querySelector('.santa-hud-status');
    const captionEl = hud.querySelector('.santa-hud-caption');
    const muteBtn = hud.querySelector('#btn-santa-mute');
    const visionBtn = hud.querySelector('#btn-santa-vision');
    const pipWrap = hud.querySelector('.santa-vision-pip');

    if (statusEl) {
      statusEl.textContent =
        statusText ||
        (state === 'connecting'
          ? 'Calling the North Pole...'
          : state === 'speaking'
            ? 'Santa is speaking...'
            : 'Listening — ask Santa anything!');
    }
    if (caption !== undefined) lastCaption = caption;
    if (captionEl) {
      captionEl.textContent = lastCaption || 'Try: "Take us to Hoboken!", "Make everyone dance!", or "Look at my sweater!"';
    }
    if (muteBtn) {
      muteBtn.classList.toggle('is-muted', isMuted);
      muteBtn.textContent = isMuted ? '🔇 Muted' : '🎤 Mic';
    }
    if (visionBtn) {
      visionBtn.classList.toggle('is-on', visionEnabled);
      visionBtn.textContent = visionEnabled ? '👀 Cam On' : '📷 Santa Cam';
    }
    if (pipWrap) {
      pipWrap.classList.toggle('is-visible', Boolean(visionEnabled && visionStream));
    }
  }

  async function ensureWebcamStream() {
    if (visionStream && visionStream.getVideoTracks().some((t) => t.readyState === 'live')) {
      return visionStream;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Webcam is not available in this browser');
    }
    visionStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false,
    });
    visionEnabled = true;
    const videoEl = document.getElementById('santa-vision-video');
    if (videoEl) {
      videoEl.srcObject = visionStream;
      await videoEl.play().catch(() => {});
    }
    updateHud();
    return visionStream;
  }

  function stopWebcamStream() {
    visionEnabled = false;
    if (visionStream) {
      visionStream.getTracks().forEach((t) => t.stop());
      visionStream = null;
    }
    const videoEl = document.getElementById('santa-vision-video');
    if (videoEl) videoEl.srcObject = null;
    updateHud();
  }

  async function toggleVision() {
    if (visionEnabled && visionStream) {
      stopWebcamStream();
      hooks?.showBanner?.('📷 Santa Vision webcam turned off', 2200);
      return;
    }
    try {
      await ensureWebcamStream();
      hooks?.showBanner?.('👀 Santa Vision ON — ask Santa "Look at my sweater!" or hold up a pup!', 3400);
    } catch (err) {
      stopWebcamStream();
      hooks?.showBanner?.(`📷 Could not enable webcam: ${err.message || 'Permission denied'}`, 3500);
    }
  }

  async function captureWebcamFrameBase64() {
    await ensureWebcamStream();
    const videoEl = document.getElementById('santa-vision-video');
    if (!videoEl) throw new Error('Webcam preview element missing');

    // Wait briefly until video has valid dimensions
    for (let i = 0; i < 15 && (!videoEl.videoWidth || videoEl.readyState < 2); i++) {
      await new Promise((r) => setTimeout(r, 120));
    }
    const w = videoEl.videoWidth || 640;
    const h = videoEl.videoHeight || 480;
    const canvas = document.createElement('canvas');
    const maxW = 640;
    const scale = Math.min(1, maxW / w);
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  }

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

  function buildClientTools() {
    return {
      get_village_cast: async () => {
        resetIdleTimer();
        const chars = hooks?.getCharacters?.() || [];
        const districts = hooks?.getDistricts?.() || [];
        const summary = {
          partyTitle: hooks?.getPartyTitle?.() || 'Holiday World',
          currentDistrict: hooks?.getCurrentDistrictName?.() || 'Gingerbread Lane',
          availableDistricts: districts.map((d) => ({ id: d.id, name: d.name })),
          castCount: chars.length,
          characters: chars.map((c) => ({
            name: c.name,
            type: c.subjectType === 'pet' ? 'dog/pet' : 'person',
            outfit: c.outfitId,
            style: c.styleId,
            district: c.districtId,
          })),
        };
        return JSON.stringify(summary);
      },

      go_to_district: async ({ district } = {}) => {
        resetIdleTimer();
        const raw = String(district || '').trim().toLowerCase();
        if (!raw) return 'Please tell me which district to visit.';
        if (raw === 'interior' || raw.includes('hearth') || raw.includes('inside') || raw.includes('fire')) {
          hooks?.goToDistrict?.('interior');
          return 'Stepped inside the cozy Gingerbread Hearth!';
        }
        const districts = hooks?.getDistricts?.() || [];
        let idx = districts.findIndex((d) => d.id.toLowerCase() === raw);
        if (idx < 0) {
          idx = districts.findIndex(
            (d) =>
              (d.name || '').toLowerCase().includes(raw) ||
              (d.shortName || '').toLowerCase().includes(raw) ||
              (raw.includes('opry') && d.id === 'nashville') ||
              (raw.includes('new jersey') && d.id === 'hoboken') ||
              (raw.includes('sled') && d.id === 'ranch')
          );
        }
        if (idx >= 0) {
          hooks?.goToDistrict?.(idx);
          return `Panned the big screen to ${districts[idx].name}!`;
        }
        hooks?.goToDistrict?.(0);
        return 'Panned to Gingerbread Lane!';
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
        return `Triggered ${normalized} on the big monitor!`;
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
        return open ? 'Opened North Pole Nashville Holiday Feud on the big screen!' : 'Closed Holiday Feud and returned to the village!';
      },

      peek_through_webcam: async ({ question } = {}) => {
        resetIdleTimer();
        updateHud({ statusText: '👀 Santa is peeking through the monitor camera...' });
        try {
          const imageBase64 = await captureWebcamFrameBase64();
          const res = await fetch('/api/santa/see', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ imageBase64, question: question || '' }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Vision check failed');
          updateHud();
          return data.description || 'I see happy party guests smiling at the monitor!';
        } catch (err) {
          updateHud();
          return `I couldn't peek through the webcam right now (${err.message || 'camera unavailable'}). Ask the host to enable camera access or describe what you're wearing!`;
        }
      },
    };
  }

  const SANTA_OPENERS = [
    'Ho Ho Ho! Hold everything — Blitzen just double-parked my sleigh on Washington Street in Hoboken! Who is talking to Santa?',
    'Psst! Don’t tell Mrs. Claus I snuck into this holiday party early for the snacks! Who’s stepping up to the mic?',
    'Well howdy y’all! Santa just got off the North Pole Opry stage and my boots are still smoking — who wants a Nice List audit?',
    'Ho Ho Ho! Somebody keep an eye on the gingerbread cookies, I think the reindeer are plotting a heist! Who am I talking to?',
    'Emergency broadcast from the North Pole! Rudolph’s nose just set off the smoke alarm — quick, tell Santa who’s at the screen!',
    'Ho Ho Ho! I’ve got my Nice List right here, and honestly, somebody in this room is on thin ice... step on up and plead your case!',
    'Merry Christmas, y’all! Dasher just discovered Nashville hot chicken and now he refuses to fly — who wants to hang out with Santa?',
    'Ho Ho Ho! The elves said this is the coolest Christmas party in town — prove it! Who’s standing in front of the monitor?',
    'Breaking news from Gingerbread Lane! Frosty is challenging somebody in this room to a snowball showdown — who’s brave enough?',
    'Ho Ho Ho! I can smell cookies from all the way at the North Pole! Tell Santa your name — and whether you brought snacks!',
    'Howdy, Holiday World! Santa’s got 30 seconds before Comet eats the tinsel — what holiday mischief should we start?',
    'Ho Ho Ho! Turn on my camera if you dare — Santa’s ready to judge the ugly sweaters in this room with zero mercy and maximum love!',
    'Jingle bells, y’all! I just flew in from Hoboken to Nashville and boy are my reindeer tired — who’s ready to talk to Santa?',
    'Ho Ho Ho! Put down the eggnog and step up to the screen — Santa’s taking requests for snowstorms, dance jams, and Nice List bribes!',
  ];
  let lastOpenerIdx = -1;

  function pickFreshSantaOpener() {
    let idx = Math.floor(Math.random() * SANTA_OPENERS.length);
    if (idx === lastOpenerIdx) idx = (idx + 1) % SANTA_OPENERS.length;
    lastOpenerIdx = idx;
    return SANTA_OPENERS[idx];
  }

  async function start() {
    if (state !== 'idle') return;
    state = 'connecting';
    isMuted = false;
    lastCaption = 'Connecting to Santa at the North Pole...';
    updateHud({ statusText: 'Calling North Pole Nashville...' });

    try {
      // Request microphone with echo cancellation so big monitor speakers + mic work seamlessly
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Microphone requires HTTPS or localhost');
      }
      const micTest = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      micTest.getTracks().forEach((t) => t.stop());

      // Load ElevenLabs browser SDK + mint session token in parallel
      const [{ Conversation }, sessRes] = await Promise.all([
        loadSdk(),
        fetch('/api/santa/session', { method: 'POST', headers: { 'Content-Type': 'application/json' } }),
      ]);
      const creds = await sessRes.json();
      if (!sessRes.ok) throw new Error(creds.error || 'Santa Live Voice unavailable');

      // Duck ambient music so Santa's voice shines clearly
      window.HolidayAudio?.duckMusic?.(true);

      const clientTools = buildClientTools();
      const freshOpener = pickFreshSantaOpener();
      const callbacks = {
        clientTools,
        overrides: {
          agent: {
            firstMessage: freshOpener,
          },
        },
        onConnect: () => {
          state = 'listening';
          resetIdleTimer();
          updateHud({ statusText: 'Santa is live — say Ho Ho Ho!' });
          hooks?.showBanner?.('🎅 Santa Claus is LIVE on the Big Screen! Speak right to the monitor!', 4200);
        },
        onDisconnect: () => {
          cleanupSession();
        },
        onError: (err) => {
          console.error('Santa ConvAI error:', err);
          hooks?.showBanner?.(`🎅 Santa connection hiccup: ${typeof err === 'string' ? err : err?.message || 'Try tapping Santa Live again'}`, 4000);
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

      // Prefer WebRTC (conversationToken) for native Acoustic Echo Cancellation; fallback to WebSocket signedUrl
      if (creds.conversationToken) {
        try {
          conversation = await Conversation.startSession({
            conversationToken: creds.conversationToken,
            connectionType: 'webrtc',
            ...callbacks,
          });
        } catch (rtcErr) {
          console.warn('WebRTC Santa fallback to WebSocket:', rtcErr);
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

      resetIdleTimer();
    } catch (err) {
      console.error('Santa Live start failed:', err);
      cleanupSession();
      hooks?.showBanner?.(`🎅 Could not connect to Santa: ${err.message || 'Check mic permission'}`, 4500);
    }
  }

  function cleanupSession() {
    clearIdleTimer();
    conversation = null;
    state = 'idle';
    isMuted = false;
    lastCaption = '';
    stopWebcamStream();
    window.HolidayAudio?.duckMusic?.(false);
    updateHud();
  }

  async function stop(bannerMsg) {
    const activeConv = conversation;
    cleanupSession();
    if (activeConv) {
      try {
        await activeConv.endSession();
      } catch (_) {}
    }
    if (bannerMsg) hooks?.showBanner?.(bannerMsg, 3600);
  }

  function toggleMute() {
    if (!conversation) return;
    isMuted = !isMuted;
    try {
      conversation.setMicMuted?.(isMuted);
    } catch (_) {}
    updateHud();
  }

  function toggle() {
    if (state === 'idle') return start();
    return stop('🎅 Santa waved goodbye! Tap Santa Live anytime to talk again!');
  }

  function wireHudButtons() {
    const hud = hudEl();
    if (!hud) return;
    const muteBtn = hud.querySelector('#btn-santa-mute');
    const visionBtn = hud.querySelector('#btn-santa-vision');
    const endBtn = hud.querySelector('#btn-santa-end');
    if (muteBtn) muteBtn.addEventListener('click', toggleMute);
    if (visionBtn) visionBtn.addEventListener('click', toggleVision);
    if (endBtn) endBtn.addEventListener('click', () => stop('🎅 Santa waved goodbye! Tap Santa Live anytime!'));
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
    toggleVision,
    isActive: () => state !== 'idle',
  };
})();
