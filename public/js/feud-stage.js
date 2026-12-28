// Holiday / Family Feud — Big Screen TV Theater Controller
// Clean spectator display (zero spoilers, zero 403s) + optional collapsible Host Controls drawer for Directors/MCs.

window.HolidayFeudStage = (function () {
  let ctx = {
    villageSlug: 'holiday-village',
    isEmbed: false,
    isHost: () => false,
    isAdmin: () => false,
    initialFeudAccess: null,
    getFeudAccess: () => null,
    setFeudAccess: () => {},
    getPolicy: () => null,
    getPartyTitle: () => 'Holiday World',
    isFamilyGate: () => false,
    joinFeudUrl: '/join?tab=feud',
    villageUrl: '/',
    openQrModal: () => {},
    spawnSparkles: () => {},
    getCharacters: () => [],
    restoreVillageMusic: () => {},
    isSantaLiveActive: () => false,
  };

  const DEFAULT_HOST_VOICES = [
    { id: 'star', emoji: '🎙️', name: 'Studio Host' },
    { id: 'santa', emoji: '🎅', name: 'Jolly Santa' },
    { id: 'cowboy', emoji: '🤠', name: 'Nashville Opry' },
    { id: 'elf', emoji: '✨', name: 'Holiday Sparkle' },
    { id: 'off', emoji: '🔇', name: 'Voice Off' },
  ];

  let state = null;
  let feudAccess = null;
  let serverOffsetMs = 0;
  let lastEventId = null;
  let strikeTimer = null;
  let captionTimer = null;
  let fmClockInterval = null;
  let fmFallbackTimer = null;
  let lastTickSec = null;
  let expiredTurnKey = null;
  let speechSeq = 0;
  let hostVoiceId = 'star';
  let localVoiceMuted = false;
  let musicManuallyStopped = false;
  let prevFmStage = null;
  let prevFmActiveIndex = null;
  let hostDrawerOpen = false;
  let shortcutsOpen = false;
  let rosterFilter = '';
  let localSpectatorHidden = false;
  let confirmTimers = {};
  let confirmArmed = {};

  let els = {};

  function esc(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function brandTitle() {
    if (state?.brandingTitle) return state.brandingTitle;
    return 'Holiday Feud';
  }

  function brandSubtitle() {
    if (state?.brandingSubtitle) return state.brandingSubtitle;
    return 'Holiday Game Show';
  }

  function effectiveAccess() {
    return feudAccess || ctx.getFeudAccess?.() || null;
  }

  function canDirect() {
    const acc = effectiveAccess();
    if (acc && typeof acc.canDirect === 'boolean') return acc.canDirect;
    return Boolean(ctx.isHost?.() || ctx.isAdmin?.());
  }

  function canMc() {
    const acc = effectiveAccess();
    if (acc && typeof acc.canMc === 'boolean') return acc.canMc;
    return false;
  }

  function canRevealTile() {
    if (!state) return false;
    return state.phase === 'round-end' ? canDirect() : canMc();
  }

  function isTtsAvailable() {
    return Boolean(state?.ttsEnabled);
  }

  function currentFeudTrack() {
    const phase = state?.phase;
    if (phase === 'fast-money') return 'feud-fast-money';
    if (phase === 'victory') return null;
    if (phase === 'faceoff' || phase === 'play-or-pass' || phase === 'playing' || phase === 'steal' || phase === 'round-end') {
      return 'feud-live';
    }
    return 'feud-theme';
  }

  function getHostVoicesList() {
    if (Array.isArray(state?.hostVoices) && state.hostVoices.length) return state.hostVoices;
    return DEFAULT_HOST_VOICES;
  }

  function getVoiceMeta(id = hostVoiceId) {
    const list = getHostVoicesList();
    return list.find((v) => v.id === id) || list[0];
  }

  function updateVoiceButton() {
    if (!els.dockVoice) return;
    if (!isTtsAvailable()) {
      els.dockVoice.style.display = 'none';
      return;
    }
    els.dockVoice.style.display = 'inline-flex';
    const meta = getVoiceMeta();
    if (localVoiceMuted && !canDirect()) {
      els.dockVoice.textContent = '🔇 Voice Muted';
      els.dockVoice.classList.remove('is-active');
      els.dockVoice.title = 'Unmute TV host narration on this screen';
      return;
    }
    els.dockVoice.textContent = `${meta.emoji || '🎙️'} ${meta.name || 'Studio Host'}`;
    els.dockVoice.classList.toggle('is-active', meta.id !== 'off' && !localVoiceMuted);
    els.dockVoice.title = canDirect()
      ? 'Switch synced Broadcast Host Voice across all TVs (V)'
      : 'Mute or unmute TV host narration on this screen (V)';
  }

  function updateSfxButton() {
    if (!els.dockSfx) return;
    const muted = Boolean(window.HolidayAudio?.sfxMuted);
    els.dockSfx.textContent = muted ? '🔇 SFX Off' : '🔊 SFX On';
    els.dockSfx.classList.toggle('is-active', !muted);
  }

  function updateMusicButton(playing) {
    if (!els.dockMusic) return;
    const isPlaying = typeof playing === 'boolean' ? playing : Boolean(window.HolidayAudio?.musicPlaying);
    els.dockMusic.classList.toggle('is-active', isPlaying);
    els.dockMusic.textContent = isPlaying ? '🎵 Music On' : '🎵 Music';
  }

  function hideCaption() {
    if (captionTimer) {
      clearTimeout(captionTimer);
      captionTimer = null;
    }
    if (els.voiceCaption) {
      els.voiceCaption.classList.remove('is-visible', 'is-alert');
    }
  }

  function showCaption(text, { isAlert = false, speaking = false, ms = 4800 } = {}) {
    const el = els.voiceCaption;
    if (!el || !text) return;
    if (captionTimer) clearTimeout(captionTimer);
    // Only show animated speaking bars when real broadcast TTS audio is actively playing
    const showBars = Boolean(speaking && isTtsAvailable() && !localVoiceMuted && hostVoiceId !== 'off');
    const barsHtml = showBars
      ? '<span class="feud-voice-bars" aria-hidden="true"><span></span><span></span><span></span><span></span></span>'
      : '';
    el.innerHTML = `${barsHtml}<span>${esc(text)}</span>`;
    el.classList.toggle('is-alert', Boolean(isAlert));
    el.classList.add('is-visible');
    captionTimer = setTimeout(() => {
      el.classList.remove('is-visible', 'is-alert');
      captionTimer = null;
    }, ms);
  }

  // Visual broadcast caption helper — NEVER makes per-TV client POSTs to /api/tts/announce!
  // Real ElevenLabs v4 audio arrives once from the server via onAudio(feud:audio) in tight multi-TV sync.
  function speakHost(line, { forceCaption = true, isAlert = false } = {}) {
    const clean = String(line || '').trim();
    if (!clean) return;
    if (forceCaption) showCaption(clean, { isAlert, speaking: false, ms: 5200 });
  }

  function onAudio(audioEvt) {
    if (!state?.active || localSpectatorHidden || !audioEvt || !audioEvt.audioUrl) return;
    if (
      audioEvt.roundEpoch !== undefined &&
      state.roundEpoch !== undefined &&
      Number(audioEvt.roundEpoch) < Number(state.roundEpoch)
    ) {
      return;
    }
    const caption = String(audioEvt.caption || '').trim();
    const isAlert = audioEvt.category === 'strike' || audioEvt.category === 'steal-setup';
    const audio = window.HolidayAudio;
    const santaBusy = Boolean(ctx.isSantaLiveActive && ctx.isSantaLiveActive());

    if (localVoiceMuted || hostVoiceId === 'off' || santaBusy || !audio || typeof audio.playSyncedFeudAudio !== 'function') {
      if (caption) showCaption(caption, { isAlert, speaking: false, ms: 5200 });
      return;
    }

    const seq = ++speechSeq;
    const started = audio.playSyncedFeudAudio(audioEvt, {
      serverOffsetMs,
      onStart: () => {
        if (seq !== speechSeq) return;
        if (caption) showCaption(caption, { isAlert, speaking: true, ms: 14000 });
      },
      onEnd: () => {
        if (seq !== speechSeq) return;
        if (captionTimer) clearTimeout(captionTimer);
        captionTimer = setTimeout(() => {
          if (seq === speechSeq) hideCaption();
        }, 1200);
      },
    });
    if (started && caption) {
      // Show caption immediately while waiting up to ~220ms for synchronized playback start
      showCaption(caption, { isAlert, speaking: false, ms: 7000 });
    }
  }

  function readCurrentQuestion() {
    if (!state?.active) return;
    if (canDirect() && isTtsAvailable() && state.currentQuestion?.prompt) {
      runApi('speak', { kind: 'read-question', includeQuip: true });
      return;
    }
    if (state.phase === 'fast-money' && state.fastMoney) {
      const fm = state.fastMoney;
      const activeQ = fm.questions?.[fm.activeIndex];
      if (activeQ && (fm.stage === 'p1-running' || fm.stage === 'p2-running')) {
        if (canDirect() && isTtsAvailable()) {
          runApi('speak', { kind: 'fast-money', text: `Question ${fm.activeIndex + 1}: ${activeQ.prompt}` });
        } else {
          showCaption(`Question ${fm.activeIndex + 1}: ${activeQ.prompt}`, { ms: 4600 });
        }
      }
      return;
    }
    if (state.currentQuestion?.prompt) {
      showCaption(state.currentQuestion.prompt, { ms: 5000 });
    }
  }

  function cycleHostVoice() {
    if (!isTtsAvailable()) return;
    if (!canDirect()) {
      localVoiceMuted = !localVoiceMuted;
      if (localVoiceMuted && window.HolidayAudio?.stopFeudVoice) {
        window.HolidayAudio.stopFeudVoice();
      }
      updateVoiceButton();
      showCaption(localVoiceMuted ? '🔇 Host voice muted on this TV' : '🎙️ Host voice unmuted on this TV', { ms: 2400 });
      return;
    }
    localVoiceMuted = false;
    const list = getHostVoicesList();
    const idx = list.findIndex((v) => v.id === hostVoiceId);
    const next = list[(idx + 1) % list.length];
    hostVoiceId = next.id;
    updateVoiceButton();
    runApi('host-voice', { voiceId: next.id }).then(() => {
      if (next.id === 'off') {
        if (window.HolidayAudio?.stopFeudVoice) window.HolidayAudio.stopFeudVoice();
        showCaption('🔇 Broadcast Host Voice turned off for all TVs', { ms: 2600 });
      } else {
        showCaption(`${next.emoji || '🎙️'} Broadcast Host Voice: ${next.name}`, { ms: 2800 });
      }
    });
  }

  async function api(path, body = {}) {
    const res = await fetch(`/api/feud/${path}?village=${encodeURIComponent(ctx.villageSlug)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ village: ctx.villageSlug, ...body }),
    });
    let data = {};
    try {
      data = await res.json();
    } catch (_) {
      data = {};
    }
    if (!res.ok) throw new Error(data.error || `Action failed (${res.status})`);
    if (data.feudAccess) {
      feudAccess = data.feudAccess;
      ctx.setFeudAccess?.(data.feudAccess);
    }
    if (data.feud) onSync(data.feud, data.feudAccess || feudAccess);
    return data;
  }

  async function runApi(path, body = {}) {
    try {
      return await api(path, body);
    } catch (err) {
      if (window.HolidayAudio) window.HolidayAudio.playFeudDuplicate();
      showCaption(`⚠️ ${err?.message || 'Action failed'}`, { isAlert: true, ms: 3800 });
      return null;
    }
  }

  function disarmConfirm(key, btn, defaultLabel) {
    confirmArmed[key] = false;
    if (confirmTimers[key]) {
      clearTimeout(confirmTimers[key]);
      delete confirmTimers[key];
    }
    if (btn) {
      btn.classList.remove('is-confirm-armed');
      if (defaultLabel) btn.textContent = defaultLabel;
    }
  }

  function handleTwoTapConfirm(key, btn, defaultLabel, armedLabel, onConfirm) {
    if (confirmArmed[key]) {
      disarmConfirm(key, btn, defaultLabel);
      onConfirm();
      return;
    }
    confirmArmed[key] = true;
    if (btn) {
      btn.classList.add('is-confirm-armed');
      btn.textContent = armedLabel;
    }
    showCaption(`Tap "${armedLabel}" again within 4s to confirm.`, { isAlert: true, ms: 3800 });
    if (confirmTimers[key]) clearTimeout(confirmTimers[key]);
    confirmTimers[key] = setTimeout(() => {
      disarmConfirm(key, btn, defaultLabel);
    }, 4000);
  }

  function showStrikeFlash(count = 1) {
    const el = els.strikeFlash;
    if (!el) return;
    const n = Math.max(1, Math.min(3, Number(count) || 1));
    el.innerHTML = Array.from({ length: n }, () => '<div class="feud-big-x">✕</div>').join('');
    el.classList.add('is-showing');
    if (strikeTimer) clearTimeout(strikeTimer);
    strikeTimer = setTimeout(() => el.classList.remove('is-showing'), 1250);
  }

  function cheerTeam(teamId) {
    const wrap = teamId === 'team-1' ? els.castLeft : els.castRight;
    if (!wrap) return;
    wrap.querySelectorAll('.feud-cast-member').forEach((m) => {
      m.classList.remove('is-cheering');
      void m.offsetWidth;
      m.classList.add('is-cheering');
      setTimeout(() => m.classList.remove('is-cheering'), 2400);
    });
  }

  function shakeTeam(teamId) {
    const wrap = teamId === 'team-1' ? els.castLeft : els.castRight;
    if (!wrap) return;
    wrap.querySelectorAll('.feud-cast-member').forEach((m) => {
      m.classList.remove('is-struck');
      void m.offsetWidth;
      m.classList.add('is-struck');
      setTimeout(() => m.classList.remove('is-struck'), 600);
    });
  }

  function handleEventEffects(evt) {
    if (!evt || !evt.id || evt.id === lastEventId) return;
    lastEventId = evt.id;

    if (evt.at && Date.now() - serverOffsetMs - evt.at > 15000) return;

    const audio = window.HolidayAudio;
    const k = evt.kind;

    if (k === 'stage-open') {
      if (audio) audio.playFeudApplause();
      speakHost(`Welcome to ${brandTitle()}! Grab your phones and join a team!`);
    } else if (k === 'round-start') {
      if (audio) audio.playFeudApplause();
      const mult = evt.multiplier === 3 ? 'Triple points! ' : evt.multiplier === 2 ? 'Double points! ' : `Round ${evt.roundNumber || 1}! `;
      speakHost(`${mult}We asked 100 people: ${evt.prompt || state.currentQuestion?.prompt || ''}`);
    } else if (k === 'question-skipped') {
      speakHost(`Fresh board! ${evt.prompt || state.currentQuestion?.prompt || ''}`);
    } else if (k === 'custom-question') {
      if (audio) audio.playFeudApplause();
      speakHost(`Custom holiday board! ${evt.prompt || state.currentQuestion?.prompt || ''}`);
    } else if (k === 'buzz') {
      if (audio) audio.playFeudBuzz();
      ctx.spawnSparkles(50, 74, 24, ['#ffe291', '#fff7e8', '#ff6961']);
      speakHost(`${evt.playerName || evt.teamName || 'Team'} buzzed in! What's your answer?`);
    } else if (k === 'buzzer-reset') {
      showCaption('🔔 Buzzers reset! Ready… SET… BUZZ!', { ms: 2600 });
    } else if (k === 'team-renamed') {
      if (audio) audio.playGiggleChime();
      showCaption(evt.message || '✏️ Team renamed!', { ms: 3400 });
    } else if (k === 'undo') {
      if (audio) audio.playGiggleChime();
      showCaption(evt.message || '↩️ Undid last action', { ms: 3000 });
    } else if (k === 'score-adjust') {
      if (audio) audio.playGiggleChime();
      showCaption(evt.message || '📊 Score adjusted', { ms: 3000 });
    } else if (k === 'host-mic') {
      if (audio) audio.playGiggleChime();
      showCaption(evt.message || '🎤 Host mic updated', { ms: 3000 });
    } else if (k === 'faceoff-top') {
      if (audio) audio.playFeudDing(true);
      if (evt.teamId) cheerTeam(evt.teamId);
      ctx.spawnSparkles(50, 38, 36, ['#ffe291', '#fffaf0', '#8de8b0']);
      speakHost(`Number one answer! ${evt.answerText}! ${evt.teamName}, play or pass?`);
    } else if (k === 'faceoff-win') {
      if (audio) audio.playFeudDing(evt.answerIndex === 0);
      if (evt.teamId) cheerTeam(evt.teamId);
      ctx.spawnSparkles(50, 38, evt.answerIndex === 0 ? 34 : 22, ['#ffe291', '#fffaf0', '#8de8b0']);
      speakHost(`Survey says ${evt.answerText}! ${evt.teamName} wins the face-off! Play or pass?`);
    } else if (k === 'faceoff-rebuttal') {
      if (audio) audio.playFeudDing(false);
      if (evt.teamId) cheerTeam(evt.teamId);
      ctx.spawnSparkles(50, 38, 22, ['#ffe291', '#fffaf0', '#8de8b0']);
      speakHost(`${evt.answerText} is number ${(evt.answerIndex ?? 1) + 1}! ${evt.otherTeamName || 'Other team'}, can you top it?`);
    } else if (k === 'play') {
      if (audio) audio.playFeudApplause();
      speakHost(`${evt.teamName || 'Team'} is playing the board!`);
    } else if (k === 'pass') {
      if (audio) audio.playFeudApplause();
      speakHost(`${evt.otherTeamName || 'They'} passed! ${evt.teamName || 'Team'}, the board is yours!`);
    } else if (k === 'answer-hit') {
      if (audio) audio.playFeudDing(evt.answerIndex === 0);
      if (evt.teamId) cheerTeam(evt.teamId);
      ctx.spawnSparkles(50, 38, evt.answerIndex === 0 ? 34 : 20, ['#ffe291', '#fffaf0', '#8de8b0']);
      const baseHit = evt.answerIndex === 0 ? `Number one answer! ${evt.answerText}!` : `Survey says: ${evt.answerText}!`;
      speakHost(evt.hostReaction ? `${evt.hostReaction} ${baseHit}` : baseHit);
    } else if (k === 'reveal-missed') {
      if (audio) audio.playFeudDing(evt.answerIndex === 0);
      ctx.spawnSparkles(50, 38, 16, ['#ffe291', '#fffaf0']);
      showCaption(`Board #${(evt.answerIndex ?? 0) + 1}: ${evt.answerText || ''} (${evt.points ?? ''})`, { ms: 2800 });
    } else if (k === 'reveal-all') {
      if (audio) audio.playFeudDing(false);
      showCaption('👀 All remaining survey answers revealed!', { ms: 3000 });
    } else if (k === 'duplicate-guess') {
      if (audio) audio.playFeudDuplicate();
      showCaption(evt.message || 'Already up on the board — try another!', { isAlert: true, ms: 3200 });
    } else if (k === 'board-queued') {
      if (audio) audio.playGiggleChime();
      showCaption(evt.message || '📋 Custom topic queued for next round!', { ms: 3400 });
    } else if (k === 'host-voice-changed') {
      if (audio) audio.playGiggleChime();
      showCaption(evt.message || '🎙️ Broadcast host voice updated!', { ms: 2800 });
    } else if (k === 'strike') {
      if (audio) audio.playFeudStrike();
      showStrikeFlash(evt.strikeCount || 1);
      if (evt.teamId) shakeTeam(evt.teamId);
      const missPrefix = evt.guessText
        ? `${evt.playerName ? `${evt.playerName} guessed ` : ''}"${evt.guessText}" — `
        : '';
      const commentBit = evt.hostReaction ? ` 🎙️ ${evt.hostReaction}` : '';
      if (evt.faceoffDecided && evt.winnerTeamName) {
        speakHost(`${missPrefix}Not up there! ${evt.winnerTeamName} wins the face-off!${commentBit}`);
      } else if (evt.nextTeamName) {
        speakHost(`${missPrefix}Not up there! Over to ${evt.nextTeamName}!${commentBit}`);
      } else if (evt.reopenedBuzzers) {
        speakHost(`${missPrefix}Still not up there! Buzzers are back open!${commentBit}`);
      } else {
        speakHost(`${missPrefix}Strike ${evt.strikeCount || 1}!${commentBit || (evt.strikeCount === 2 ? ' One more and they can steal!' : '')}`, { isAlert: true });
      }
    } else if (k === 'strike-three') {
      if (audio) audio.playFeudStrike();
      showStrikeFlash(3);
      if (evt.teamId) shakeTeam(evt.teamId);
      const missPrefix = evt.guessText
        ? `${evt.playerName ? `${evt.playerName} guessed ` : ''}"${evt.guessText}" — `
        : '';
      const commentBit = evt.hostReaction ? ` 🎙️ ${evt.hostReaction}` : '';
      speakHost(`${missPrefix}Three strikes! ${evt.stealingTeamName || 'Challengers'}, huddle up for the ${evt.roundPot || 0}-point steal!${commentBit}`, { isAlert: true });
    } else if (k === 'steal-failed') {
      if (audio) audio.playFeudStrike();
      showStrikeFlash(1);
      if (evt.teamId) shakeTeam(evt.teamId);
      const missPrefix = evt.guessText
        ? `${evt.playerName ? `${evt.playerName} guessed ` : ''}"${evt.guessText}" — `
        : '';
      const commentBit = evt.hostReaction ? ` 🎙️ ${evt.hostReaction}` : '';
      speakHost(`${missPrefix}Not on the board! ${evt.winnerTeamName || 'The defending team'} keeps ${evt.points || 0} points!${commentBit}`);
    } else if (k === 'steal-success') {
      if (audio) audio.playFeudRoundWin();
      if (evt.teamId) cheerTeam(evt.teamId);
      ctx.spawnSparkles(evt.teamId === 'team-1' ? 20 : 80, 52, 44, ['#ffe291', '#ff7b72', '#7de0a6', '#ffffff']);
      speakHost(`Steal! ${evt.answerText} is up there! ${evt.teamName} steals ${evt.points} points!`);
    } else if (k === 'board-cleared') {
      if (audio) audio.playFeudRoundWin();
      if (evt.teamId) cheerTeam(evt.teamId);
      ctx.spawnSparkles(evt.teamId === 'team-1' ? 20 : 80, 52, 44, ['#ffe291', '#ff7b72', '#7de0a6', '#ffffff']);
      speakHost(`Board cleared! ${evt.teamName} sweeps the round for ${evt.points} points!`);
    } else if (k === 'round-awarded') {
      if (audio) audio.playFeudRoundWin();
      if (evt.teamId) cheerTeam(evt.teamId);
      ctx.spawnSparkles(evt.teamId === 'team-1' ? 20 : 80, 52, 40, ['#ffe291', '#ff7b72', '#7de0a6', '#ffffff']);
      speakHost(`${evt.teamName || 'Team'} takes the round for ${evt.points || 0} points!`);
    } else if (k === 'fm-intro') {
      if (audio) audio.playFeudApplause();
      speakHost(`It's Fast Money time! ${state.fastMoney?.teamName || 'Champions'}, hit 200 points for the Grand Holiday Trophy!`);
    } else if (k === 'fm-start-p1') {
      if (audio) audio.playFeudBuzz();
      speakHost(`20 seconds on the clock! Go ${state.fastMoney?.player1Name || 'Player 1'}!`);
    } else if (k === 'fm-start-p2') {
      if (audio) audio.playFeudBuzz();
      speakHost(`25 seconds! Don't repeat a single answer! Go ${state.fastMoney?.player2Name || 'Player 2'}!`);
    } else if (k === 'fm-duplicate') {
      if (audio) audio.playFeudDuplicate();
      showStrikeFlash(1);
      showCaption(evt.message || '🚨 UH-UH! Already said — try another!', { isAlert: true, ms: 3400 });
      speakHost('Uh-uh! Already said that! Try another!', { forceCaption: false });
    } else if (k === 'fm-point-hit') {
      if (audio) audio.playFeudDing((evt.points || 0) >= 30);
      showCaption(evt.message || `+${evt.points} pts!`, { ms: 2600 });
    } else if (k === 'fm-point-zero') {
      if (audio) audio.playFeudStrike();
      showCaption(evt.message || 'Zero points!', { isAlert: true, ms: 2600 });
    } else if (k === 'fm-p1-scored') {
      if (audio) audio.playFeudApplause();
      speakHost(`${state.fastMoney?.player1Name || 'Player 1'} puts up ${evt.points || 0} points!`);
    } else if (k === 'fm-complete') {
      if (audio) audio.playFeudRoundWin();
      speakHost(`${evt.teamName || 'Team'} finishes Fast Money with ${evt.points || 0} points! What a thriller!`);
    } else if (k === 'fm-grand-win') {
      if (audio) audio.playFeudVictory();
      cheerTeam(evt.teamId || 'team-1');
      for (let i = 0; i < 4; i++) {
        setTimeout(() => ctx.spawnSparkles(20 + i * 20, 30 + (i % 2) * 18, 36), i * 320);
      }
      speakHost(`${evt.points} points! ${evt.teamName} wins the Grand Holiday Feud Trophy!`);
    } else if (k === 'victory') {
      if (audio) audio.playFeudVictory();
      if (evt.teamId) cheerTeam(evt.teamId);
      for (let i = 0; i < 4; i++) {
        setTimeout(() => ctx.spawnSparkles(20 + i * 20, 30 + (i % 2) * 18, 36), i * 320);
      }
      speakHost(
        evt.isTie
          ? "We've got a tie game! Ready for a Sudden Death Tiebreaker?"
          : `Give it up for your ${brandTitle()} champions, ${evt.teamName || 'our winners'}!`
      );
    }
  }

  function renderCastLineup(container, team, isBuzzedTeam) {
    if (!container || !team) return;
    const villageChars = ctx.getCharacters() || [];
    const members = team.members || [];
    const buzzedCharId = state?.faceoff?.buzzedPlayer?.charId;
    const buzzedName = state?.faceoff?.buzzedPlayer?.name;
    const isEditableLobby = state?.phase === 'lobby' && canDirect();

    container.innerHTML = '';
    if (!members.length) {
      const placeholder = document.createElement('div');
      placeholder.className = 'feud-cast-member';
      placeholder.innerHTML = `
        <div class="feud-cast-avatar-fallback">${esc(team.emoji)}</div>
        <div class="feud-cast-tag">Join on Phone!</div>
      `;
      container.appendChild(placeholder);
      return;
    }

    // Keep up to 5 podium miniatures visible cleanly on TV (ensuring buzzed-in player always appears) + "+N more" badge for large family teams!
    const PODIUM_VISIBLE = 5;
    let shown = members.slice(0, PODIUM_VISIBLE);
    const buzzedMember = members.find(
      (m) => (buzzedCharId && m.charId === buzzedCharId) || (buzzedName && m.name === buzzedName)
    );
    if (buzzedMember && !shown.includes(buzzedMember)) {
      shown = [...members.slice(0, PODIUM_VISIBLE - 1), buzzedMember];
    }
    const overflowMembers = members.filter((m) => !shown.includes(m));

    shown.forEach((m) => {
      const liveChar = m.charId ? villageChars.find((c) => c.id === m.charId) : null;
      const imgUrl = (liveChar?.frames && liveChar.frames.idle) || liveChar?.heroUrl || m.heroUrl;
      const isBuzzed =
        state?.phase === 'faceoff' &&
        isBuzzedTeam &&
        ((buzzedCharId && m.charId === buzzedCharId) || (buzzedName && m.name === buzzedName));

      const node = document.createElement('div');
      node.className = `feud-cast-member${isBuzzed ? ' is-buzzed' : ''}${isEditableLobby ? ' is-removable' : ''}`;
      node.dataset.charId = m.charId || '';
      node.dataset.playerName = m.name || '';
      if (isEditableLobby && m.charId) {
        node.title = `Click to remove ${m.name} from ${team.name}`;
        node.onclick = () => runApi('leave-team', { charId: m.charId });
      }
      if (imgUrl) {
        node.innerHTML = `<img src="${esc(imgUrl)}" alt="${esc(m.name)}" /><div class="feud-cast-tag">${esc(m.name)}${isEditableLobby ? ' ×' : ''}</div>`;
      } else {
        node.innerHTML = `<div class="feud-cast-avatar-fallback">${m.subjectType === 'pet' ? '🐾' : esc(team.emoji)}</div><div class="feud-cast-tag">${esc(m.name)}${isEditableLobby ? ' ×' : ''}</div>`;
      }
      container.appendChild(node);
    });

    if (overflowMembers.length > 0) {
      const more = document.createElement('div');
      more.className = 'feud-cast-member feud-cast-overflow';
      more.title = overflowMembers.map((m) => m.name).join(', ');
      more.innerHTML = `
        <div class="feud-cast-avatar-fallback" style="font-size:15px;font-weight:900">+${overflowMembers.length}</div>
        <div class="feud-cast-tag">More Family</div>
      `;
      container.appendChild(more);
    }
  }

  function renderTopBar() {
    const [t1, t2] = state.teams;
    const maxTeam = state.maxTeamSize || 25;
    const activeTeamId =
      state.phase === 'playing'
        ? state.controllingTeamId
        : state.phase === 'steal'
          ? state.stealingTeamId
          : state.phase === 'faceoff'
            ? state.faceoff.buzzedTeamId
            : state.phase === 'play-or-pass'
              ? state.faceoff.winnerTeamId
              : null;

    els.t1Card.classList.toggle('is-turn', activeTeamId === t1.id);
    els.t2Card.classList.toggle('is-turn', activeTeamId === t2.id);
    els.t1Name.textContent = `${t1.emoji} ${t1.name}`;
    els.t2Name.textContent = `${t2.name} ${t2.emoji}`;
    const fmtRoster = (list) => {
      const arr = list || [];
      if (!arr.length) return `0/${maxTeam} players`;
      const names = arr.slice(0, 4).map((m) => m.name.split(/\s+/)[0]).join(', ');
      const extra = arr.length > 4 ? ` +${arr.length - 4}` : '';
      return `${arr.length}/${maxTeam}: ${names}${extra}`;
    };
    els.t1Sub.textContent = fmtRoster(t1.members);
    els.t2Sub.textContent = fmtRoster(t2.members);
    els.t1Score.textContent = String(t1.score);
    els.t2Score.textContent = String(t2.score);

    if (state.phase === 'lobby') {
      els.roundPill.className = 'feud-round-pill';
      els.roundPill.textContent = '★ STUDIO LOBBY ★';
      els.potValue.textContent = 'FEUD';
      els.potLabel.textContent = brandSubtitle();
    } else if (state.phase === 'fast-money') {
      els.roundPill.className = 'feud-round-pill is-triple';
      els.roundPill.textContent = '⚡ FAST MONEY';
      els.potValue.textContent = String(state.fastMoney?.totalScore || 0);
      els.potLabel.textContent = 'Goal: 200 pts';
    } else if (state.phase === 'victory') {
      const isTie = t1.score === t2.score;
      els.roundPill.className = 'feud-round-pill is-triple';
      els.roundPill.textContent = isTie ? '🤝 TIE GAME' : '🏆 CHAMPIONS';
      els.potValue.textContent = isTie ? 'TIE!' : 'GG!';
      els.potLabel.textContent = isTie ? 'Sudden Death?' : 'Family Trophy';
    } else if (state.suddenDeath) {
      els.roundPill.className = 'feud-round-pill is-triple';
      els.roundPill.textContent = '⚡ SUDDEN DEATH • 3X';
      els.potValue.textContent = String(state.roundPot || 0);
      els.potLabel.textContent = 'Tiebreaker Bank';
    } else {
      const m = state.multiplier || 1;
      els.roundPill.className = `feud-round-pill${m === 3 ? ' is-triple' : m === 2 ? ' is-double' : ''}`;
      els.roundPill.textContent = `RD ${state.roundNumber}/${state.totalRounds}${m === 3 ? ' • 3X' : m === 2 ? ' • 2X' : ''}`;
      els.potValue.textContent = String(state.roundPot || 0);
      els.potLabel.textContent = 'Round Bank';
    }
  }

  function renderLobbyBoard() {
    const [t1, t2] = state.teams;
    const maxTeam = state.maxTeamSize || 25;
    const cats = state.availableCategories || [];
    const selectedCats = new Set(state.categories || ['all']);
    const lb = state.leaderboard || null;
    const topPlayers = (lb?.players || []).slice(0, 3);
    const medals = ['🥇', '🥈', '🥉'];
    const villageChars = ctx.getCharacters() || [];
    const onlineSet = new Set(state.onlineCharIds || []);
    const t1Ids = new Set((t1.members || []).map((m) => m.charId));
    const t2Ids = new Set((t2.members || []).map((m) => m.charId));
    const hc = state.hostControl || null;
    const hostBadgeHtml = hc?.active
      ? hc.disconnected
        ? `<div class="feud-host-badge">⚠️ Host (${esc(hc.holderName || 'Host')}) disconnected — any phone can tap Take Over Host Mic!</div>`
        : `<div class="feud-host-badge">${hc.mode === 'mc' ? '🎤 Live MC' : '🎮 Game Director'}: ${esc(hc.holderName || 'Host')}</div>`
      : `<div class="feud-host-badge">📱 Join on your phone &amp; tap “Take the Host Mic” or Quick Start!</div>`;

    const statsHtml =
      lb && (lb.gamesPlayed > 0 || topPlayers.length > 0)
        ? `<div class="feud-lobby-stats" style="margin-top:7px;padding:4px 10px">
            ${lb.gamesPlayed > 0 ? `<span>🏆 <strong>${lb.gamesPlayed}</strong> ${lb.gamesPlayed === 1 ? 'Match' : 'Matches'}</span>` : ''}
            ${lb.highTeamScore ? `<span>🔥 Record: <strong>${esc(lb.highTeamScore.teamName)} (${lb.highTeamScore.score})</strong></span>` : ''}
            ${topPlayers.map((p, idx) => `<span>${medals[idx] || '⭐'} <strong>${esc(p.name)}</strong> ${p.pointsContributed || 0} pts</span>`).join('')}
          </div>`
        : '';

    // CLEAN SPECTATOR TV LOBBY (No host-only buttons that would 403!)
    if (!canDirect()) {
      const catNames = cats
        .filter((c) => selectedCats.has(c.id))
        .map((c) => `${c.emoji} ${c.name}`);
      const canClaimTvDirector = !hc?.active && Boolean(effectiveAccess()?.canTakeMic);
      els.boardFrame.innerHTML = `
        <div class="feud-lobby-title" style="margin-bottom:6px">
          <h2 style="font-size:clamp(20px,2.2vw,30px)">★ ${esc(brandTitle())} ★</h2>
          <p>${esc(brandSubtitle())}</p>
          ${hostBadgeHtml}
        </div>

        <div class="feud-spectator-teams">
          <div class="feud-spectator-team-box">
            <strong>${esc(t1.emoji)} ${esc(t1.name)} (${t1.members.length}/${maxTeam})</strong>
            <div class="feud-spectator-members">
              ${t1.members.length ? t1.members.map((m) => esc(m.name)).join(' · ') : 'Waiting for players on phones…'}
            </div>
          </div>
          <div class="feud-spectator-team-box">
            <strong>${esc(t2.emoji)} ${esc(t2.name)} (${t2.members.length}/${maxTeam})</strong>
            <div class="feud-spectator-members">
              ${t2.members.length ? t2.members.map((m) => esc(m.name)).join(' · ') : 'Waiting for players on phones…'}
            </div>
          </div>
        </div>

        <div class="feud-spectator-meta">
          ${catNames.map((n) => `<span class="feud-spectator-pill">${esc(n)}</span>`).join('')}
          <span class="feud-spectator-pill">🎯 ${state.totalRounds} Rounds</span>
          <span class="feud-spectator-pill">${state.judgeMode === 'host' ? '🎤 Live Host MC' : '🤖 Smart Auto-Judge'}</span>
          <span class="feud-spectator-pill">${state.fastMoneyEnabled ? '⚡ Fast Money ON' : '⚡ Fast Money OFF'}</span>
          ${state.queuedBoardPrompt ? `<span class="feud-spectator-pill" style="border-color:var(--brass-light)">📋 Up Next: Requested Topic</span>` : ''}
        </div>

        ${
          canClaimTvDirector
            ? `<div style="display:flex;justify-content:center;margin-top:8px">
                 <button id="feud-tv-claim-director" type="button" class="btn-festive btn-cream" style="padding:6px 14px;font-size:12px">
                   🎮 Host from This Screen (No Spoilers)
                 </button>
               </div>`
            : ''
        }

        ${statsHtml}
      `;
      const claimBtn = document.getElementById('feud-tv-claim-director');
      if (claimBtn) {
        claimBtn.onclick = () => runApi('take-mic', { mode: 'director', playerName: 'TV Host' });
      }
      return;
    }

    // DIRECTOR / HOST TV LOBBY
    const activeEl = document.activeElement;
    const savedInput =
      activeEl && (activeEl.id === 'feud-edit-t1' || activeEl.id === 'feud-edit-t2' || activeEl.id === 'feud-roster-filter')
        ? {
            id: activeEl.id,
            value: activeEl.value,
            start: activeEl.selectionStart,
            end: activeEl.selectionEnd,
          }
        : null;

    const filterTerm = (savedInput?.id === 'feud-roster-filter' ? savedInput.value : rosterFilter).trim().toLowerCase();
    const filteredChars = filterTerm
      ? villageChars.filter((c) => (c.name || '').toLowerCase().includes(filterTerm))
      : villageChars;
    const people = filteredChars.filter((c) => c.subjectType !== 'pet');
    const pets = filteredChars.filter((c) => c.subjectType === 'pet');

    const renderChip = (c) => {
      const img = (c.frames && c.frames.idle) || c.heroUrl;
      const on1 = t1Ids.has(c.id);
      const on2 = t2Ids.has(c.id);
      const isOnline = onlineSet.has(c.id);
      const isMcChar = hc?.mode === 'mc' && hc?.holderCharId && hc.holderCharId === c.id;
      return `
        <div class="feud-roster-chip${on1 ? ' on-t1' : on2 ? ' on-t2' : ''}">
          ${isOnline ? '<span class="feud-online-dot" title="Online now"></span>' : ''}
          ${img ? `<img src="${esc(img)}" alt="${esc(c.name)}" />` : `<span>${c.subjectType === 'pet' ? '🐾' : '🧸'}</span>`}
          <span class="feud-roster-name" title="${esc(c.name)}">${esc(c.name)}${isMcChar ? ' 🎤' : ''}</span>
          ${
            isMcChar
              ? '<span style="font-size:10px;opacity:0.8;padding:0 4px">MC</span>'
              : `<button type="button" class="feud-pick-btn${on1 ? ' is-t1-on' : ''}" data-pick-char="${esc(c.id)}" data-pick-team="team-1" title="${on1 ? 'Remove from ' + esc(t1.name) : 'Add to ' + esc(t1.name)}">${esc(t1.emoji)}</button>
                 <button type="button" class="feud-pick-btn${on2 ? ' is-t2-on' : ''}" data-pick-char="${esc(c.id)}" data-pick-team="team-2" title="${on2 ? 'Remove from ' + esc(t2.name) : 'Add to ' + esc(t2.name)}">${esc(t2.emoji)}</button>`
          }
        </div>`;
    };

    els.boardFrame.innerHTML = `
      <div class="feud-lobby-title" style="margin-bottom:6px">
        <h2 style="font-size:clamp(19px,2.1vw,28px)">★ ${esc(brandTitle())} ★</h2>
        ${hostBadgeHtml}
      </div>

      ${
        state.isStaleMatch
          ? `<div class="feud-stale-banner">
               <span>🕒 Restored an older match from before server restart.</span>
               <button id="feud-stale-reset" type="button" class="btn-festive btn-cream" style="padding:3px 9px;font-size:11px">Start Fresh</button>
             </div>`
          : ''
      }

      <div class="feud-lobby-teams-edit" style="margin-bottom:5px;flex-wrap:wrap;gap:6px">
        <input id="feud-edit-t1" class="feud-team-input" value="${esc(savedInput?.id === 'feud-edit-t1' ? savedInput.value : t1.name)}" maxlength="26" placeholder="Team 1 Name" aria-label="Team 1 Name" />
        <input id="feud-edit-t2" class="feud-team-input" value="${esc(savedInput?.id === 'feud-edit-t2' ? savedInput.value : t2.name)}" maxlength="26" placeholder="Team 2 Name" aria-label="Team 2 Name" />
        <button id="feud-btn-suggest-names" type="button" class="btn-festive btn-brass" style="padding:5px 10px;font-size:11.5px;white-space:nowrap" title="Generate playful holiday team names from the current roster (zero AI)">
          ✨ Suggest team names
        </button>
        <button id="feud-btn-preset-classic" type="button" class="btn-festive btn-cream" style="padding:5px 10px;font-size:11.5px;white-space:nowrap" title="Set teams to Team Gingerbread vs Team Peppermint">
          🍪 Gingerbread vs 🍬 Peppermint
        </button>
      </div>
      ${
        (t1.members.length || t2.members.length) && state.suggestedTeamNames
          ? `<div class="feud-name-idea-bar" style="display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;font-size:11px;color:rgba(255,244,214,0.92)">
               <span>💡 Roster idea: <strong>${esc(state.suggestedTeamNames.team1Name)}</strong> vs <strong>${esc(state.suggestedTeamNames.team2Name)}</strong></span>
               <button id="feud-btn-apply-idea" type="button" class="btn-festive btn-cream" style="padding:2px 8px;font-size:10.5px">Use</button>
             </div>`
          : ''
      }

      ${
        villageChars.length
          ? `<div class="feud-roster-box">
              <div class="feud-roster-head">
                <span>👥 Teams (${t1.emoji} ${t1.members.length}/${maxTeam} · ${t2.emoji} ${t2.members.length}/${maxTeam})</span>
                ${
                  villageChars.length > 10
                    ? `<input id="feud-roster-filter" class="feud-roster-search" type="search" value="${esc(savedInput?.id === 'feud-roster-filter' ? savedInput.value : rosterFilter)}" placeholder="Filter names…" aria-label="Filter characters" />`
                    : ''
                }
              </div>
              <div class="feud-roster-grid">
                ${people.length ? `<div class="feud-roster-sublabel">People (${people.length})</div>${people.map(renderChip).join('')}` : ''}
                ${pets.length ? `<div class="feud-roster-sublabel">Pets (${pets.length})</div>${pets.map(renderChip).join('')}` : ''}
                ${!people.length && !pets.length ? '<span style="font-size:11.5px;opacity:0.75">No matching characters</span>' : ''}
              </div>
            </div>`
          : `<div class="feud-roster-box" style="text-align:center;font-size:12px;color:rgba(255,247,232,0.88)">
               📱 Scan the QR code on the right to sculpt your character &amp; join a team!
             </div>`
      }

      <div class="feud-cat-grid" id="feud-lobby-cats" style="margin:6px 0">
        ${cats
          .map(
            (c) => `
          <button type="button" class="feud-cat-pill${selectedCats.has(c.id) ? ' is-selected' : ''}" data-cat="${esc(c.id)}" style="padding:4px 9px;font-size:11.5px">
            ${c.emoji} ${esc(c.name)}
          </button>`
          )
          .join('')}
      </div>

      <div class="feud-lobby-options" style="margin:6px 0 8px">
        <select id="feud-opt-rounds" class="feud-opt-select" aria-label="Number of rounds">
          <option value="2"${state.totalRounds === 2 ? ' selected' : ''}>2 Rounds</option>
          <option value="3"${state.totalRounds === 3 ? ' selected' : ''}>3 Rounds</option>
          <option value="4"${state.totalRounds === 4 ? ' selected' : ''}>4 Rounds (2X &amp; 3X)</option>
          <option value="5"${state.totalRounds === 5 ? ' selected' : ''}>5 Rounds</option>
          <option value="6"${state.totalRounds === 6 ? ' selected' : ''}>6 Rounds</option>
        </select>
        <select id="feud-opt-judge" class="feud-opt-select" aria-label="Judging mode">
          <option value="hybrid"${state.judgeMode === 'hybrid' ? ' selected' : ''}>🤖 Smart Auto-Judge</option>
          <option value="host"${state.judgeMode === 'host' ? ' selected' : ''}>🎤 Live Host MC</option>
        </select>
        <button id="feud-opt-fm" type="button" class="feud-opt-select" aria-pressed="${state.fastMoneyEnabled ? 'true' : 'false'}">
          ⚡ Fast Money: ${state.fastMoneyEnabled ? 'ON' : 'OFF'}
        </button>
        <button id="feud-btn-draft" type="button" class="btn-festive btn-pine" style="padding:6px 11px;font-size:12px">
          🎲 Auto-Split
        </button>
        <button id="feud-btn-clear-teams" type="button" class="btn-festive btn-cream" style="padding:6px 11px;font-size:12px">
          🧹 Clear
        </button>
      </div>

      <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap">
        <button id="feud-btn-quickstart" type="button" class="btn-festive btn-pine" style="padding:8px 18px;font-size:14px">
          ⚡ Quick Start (Auto-Split &amp; Go)
        </button>
        <button id="feud-btn-start" type="button" class="btn-festive btn-brass" style="padding:8px 22px;font-size:15px;${t1.members.length && t2.members.length ? '' : 'opacity:0.55;cursor:not-allowed'}"${t1.members.length && t2.members.length ? '' : ' disabled'}>
          ${t1.members.length && t2.members.length ? '🎬 Start Game!' : '👥 Add 1+ Per Side'}
        </button>
      </div>

      ${statsHtml}
    `;

    if (savedInput) {
      const restored = document.getElementById(savedInput.id);
      if (restored) {
        restored.focus();
        try { restored.setSelectionRange(savedInput.start, savedInput.end); } catch (_) {}
      }
    }

    const staleReset = document.getElementById('feud-stale-reset');
    if (staleReset) staleReset.onclick = () => runApi('reset');

    const filterInput = document.getElementById('feud-roster-filter');
    if (filterInput) {
      filterInput.oninput = (e) => {
        rosterFilter = e.target.value;
        renderLobbyBoard();
      };
    }

    els.boardFrame.querySelectorAll('[data-pick-char]').forEach((btn) => {
      btn.onclick = () => {
        const charId = btn.dataset.pickChar;
        const teamId = btn.dataset.pickTeam;
        const alreadyOn =
          (teamId === 'team-1' && t1Ids.has(charId)) || (teamId === 'team-2' && t2Ids.has(charId));
        if (alreadyOn) runApi('leave-team', { charId });
        else runApi('join-team', { teamId, charId });
      };
    });

    els.boardFrame.querySelectorAll('[data-cat]').forEach((btn) => {
      btn.onclick = () => {
        const cid = btn.dataset.cat;
        let next;
        if (cid === 'all') {
          next = ['all'];
        } else {
          const cur = new Set((state.categories || []).filter((x) => x !== 'all'));
          if (cur.has(cid)) cur.delete(cid);
          else cur.add(cid);
          next = cur.size ? [...cur] : ['all'];
        }
        runApi('config', { categories: next });
      };
    });

    const saveNames = () => {
      const team1Name = document.getElementById('feud-edit-t1')?.value.trim();
      const team2Name = document.getElementById('feud-edit-t2')?.value.trim();
      runApi('config', { team1Name, team2Name });
    };
    const editT1 = document.getElementById('feud-edit-t1');
    const editT2 = document.getElementById('feud-edit-t2');
    if (editT1) editT1.onchange = saveNames;
    if (editT2) editT2.onchange = saveNames;
    const btnSuggest = document.getElementById('feud-btn-suggest-names');
    if (btnSuggest) btnSuggest.onclick = () => runApi('suggest-names', { preset: 'suggest', apply: true });
    const btnPresetClassic = document.getElementById('feud-btn-preset-classic');
    if (btnPresetClassic) btnPresetClassic.onclick = () => runApi('suggest-names', { preset: 'classic', apply: true });
    const btnApplyIdea = document.getElementById('feud-btn-apply-idea');
    if (btnApplyIdea && state.suggestedTeamNames) {
      btnApplyIdea.onclick = () =>
        runApi('config', {
          team1Name: state.suggestedTeamNames.team1Name,
          team2Name: state.suggestedTeamNames.team2Name,
        });
    }

    const optRounds = document.getElementById('feud-opt-rounds');
    if (optRounds) optRounds.onchange = (e) => runApi('config', { totalRounds: Number(e.target.value) });
    const optJudge = document.getElementById('feud-opt-judge');
    if (optJudge) optJudge.onchange = (e) => runApi('config', { judgeMode: e.target.value });
    const optFm = document.getElementById('feud-opt-fm');
    if (optFm) optFm.onclick = () => runApi('config', { fastMoneyEnabled: !state.fastMoneyEnabled });

    const btnDraft = document.getElementById('feud-btn-draft');
    if (btnDraft) btnDraft.onclick = () => runApi('auto-draft');
    const btnClear = document.getElementById('feud-btn-clear-teams');
    if (btnClear) btnClear.onclick = () => runApi('clear-teams');

    const btnQuick = document.getElementById('feud-btn-quickstart');
    if (btnQuick) {
      btnQuick.onclick = async () => {
        if (!musicManuallyStopped && window.HolidayAudio) {
          window.HolidayAudio.startMusic('feud-live');
        }
        const team1Name = document.getElementById('feud-edit-t1')?.value.trim();
        const team2Name = document.getElementById('feud-edit-t2')?.value.trim();
        await runApi('quick-start', { team1Name, team2Name });
      };
    }

    const btnStart = document.getElementById('feud-btn-start');
    if (btnStart) {
      btnStart.onclick = async () => {
        if (!musicManuallyStopped && window.HolidayAudio) {
          window.HolidayAudio.startMusic('feud-live');
        }
        const team1Name = document.getElementById('feud-edit-t1')?.value.trim();
        const team2Name = document.getElementById('feud-edit-t2')?.value.trim();
        await runApi('start', { team1Name, team2Name });
      };
    }
  }

  function renderSurveyBoard() {
    const q = state.currentQuestion;
    if (!q) return;

    const catMeta = q.categoryMeta || { emoji: '🎯', name: 'Survey' };
    const answers = q.answers || [];
    const allowTileClick = canRevealTile();

    const half = Math.ceil(answers.length / 2);
    const ordered = [];
    for (let r = 0; r < half; r++) {
      if (answers[r]) ordered.push(answers[r]);
      if (answers[r + half]) ordered.push(answers[r + half]);
    }

    const fo = state.faceoff || {};
    const rebuttalHint =
      fo.awaitingRebuttal && typeof fo.firstAnswerIndex === 'number'
        ? `⚡ ${teamName(fo.rebuttalTeamId)} must beat #${fo.firstAnswerIndex + 1} (${fo.firstAnswerPoints || 0} pts)!`
        : fo.awaitingRebuttal
          ? `⚡ Rebuttal shot for ${teamName(fo.rebuttalTeamId)} — any answer on the board wins!`
          : null;

    const statusLine =
      state.phase === 'faceoff'
        ? fo.buzzerOpen
          ? '🔔 Buzzers OPEN on phones!'
          : rebuttalHint || `⚡ ${fo.buzzedPlayer?.name || teamName(fo.buzzedTeamId)} has the floor!`
        : state.phase === 'play-or-pass'
          ? `🎯 ${teamName(fo.winnerTeamId)} won the Face-Off!`
          : state.phase === 'steal'
            ? `🔥 ${teamName(state.stealingTeamId)} STEAL ATTEMPT!`
            : state.phase === 'round-end'
              ? state.roundSummaryText || 'Round Complete!'
              : `🔥 ${teamName(state.controllingTeamId)} controls the board!`;

    const isAiCat = q.category === 'ai-custom' || /ai custom/i.test(catMeta.name || '');

    els.boardFrame.innerHTML = `
      <div class="feud-board-header">
        <div class="feud-cat-badge">${catMeta.emoji} ${esc(catMeta.name)}${q.aiGenerated && !isAiCat ? ' • ✨ Family Custom' : ''}</div>
        <h2 class="feud-question-prompt">${esc(q.prompt)}</h2>
        ${q.hostQuip ? `<div class="feud-host-quip">“${esc(q.hostQuip)}”</div>` : ''}
      </div>

      <div class="feud-answers-grid" id="feud-answers-grid">
        ${ordered
          .map(
            (a) => `
          <button type="button" class="feud-tile${a.revealed ? ' is-revealed' : ''}${allowTileClick ? '' : ' is-spectator'}" data-slot="${a.index}"${allowTileClick ? ` title="Click to flip answer #${a.index + 1}"` : ' tabindex="-1"'}>
            <div class="feud-tile-face feud-tile-front">
              <span class="feud-tile-num">${a.index + 1}</span>
            </div>
            <div class="feud-tile-face feud-tile-back">
              <span class="feud-tile-text">${esc(a.text || '')}</span>
              <span class="feud-tile-pts">${a.points ?? ''}</span>
            </div>
          </button>`
          )
          .join('')}
      </div>

      <div class="feud-board-footer">
        <div class="feud-strikes-row" aria-label="Strikes: ${state.strikes} of 3">
          ${[1, 2, 3]
            .map((n) => `<div class="feud-strike-slot${state.strikes >= n ? ' is-lit' : ''}">✕</div>`)
            .join('')}
        </div>
        <div class="feud-phase-status">${esc(statusLine)}</div>
      </div>
    `;

    if (allowTileClick) {
      els.boardFrame.querySelectorAll('.feud-tile').forEach((tile) => {
        tile.onclick = () => {
          const idx = Number(tile.dataset.slot);
          if (!tile.classList.contains('is-revealed')) {
            runApi('reveal', { answerIndex: idx });
          }
        };
      });
    }
  }

  function renderFastMoneyBoard() {
    const fm = state.fastMoney;
    if (!fm) return;
    const isRunning = fm.stage === 'p1-running' || fm.stage === 'p2-running';
    const activeQ = fm.questions[fm.activeIndex];

    els.boardFrame.innerHTML = `
      <div class="fm-header">
        <div>
          <div class="feud-cat-badge">⚡ FAST MONEY FINALE • ${esc(fm.teamName)}</div>
          <div style="font-size:12px;opacity:0.86">5 Rapid Questions • Hit <strong>200 Points</strong> for the Grand Trophy!</div>
        </div>
        <div id="fm-clock-display" class="fm-clock">${isRunning ? fm.timerDuration : fm.stage === 'intro' ? '20' : fm.stage === 'p2-ready' ? '25' : '00'}</div>
        <div class="fm-total-box"><span>${fm.totalScore}</span><small style="font-size:12px;opacity:0.75">/ 200</small></div>
      </div>

      ${
        isRunning && activeQ
          ? `<div class="fm-prompt-strip">Q${fm.activeIndex + 1}/5: ${esc(activeQ.prompt)}</div>`
          : `<div class="fm-prompt-strip">${esc(state.lastEvent?.message || 'Get ready for Fast Money!')}</div>`
      }

      <div class="fm-columns">
        <div>
          <div class="fm-col-head"><span>1. ${esc(fm.player1Name)}</span><span>${fm.p1Score} pts</span></div>
          ${fm.p1Entries
            .map(
              (e, i) => `
            <div class="fm-row${fm.stage === 'p1-running' && fm.activeIndex === i ? ' is-active' : ''}">
              <span>${i + 1}. ${esc(e.text || '…')}</span>
              <span class="fm-row-pts">${e.revealed ? e.points : '—'}</span>
            </div>`
            )
            .join('')}
        </div>
        <div>
          <div class="fm-col-head"><span>2. ${esc(fm.player2Name)}</span><span>${fm.p2Score} pts</span></div>
          ${fm.p2Entries
            .map(
              (e, i) => `
            <div class="fm-row${fm.stage === 'p2-running' && fm.activeIndex === i ? ' is-active' : ''}">
              <span>${i + 1}. ${esc(e.text || '…')}</span>
              <span class="fm-row-pts">${e.revealed ? e.points : '—'}</span>
            </div>`
            )
            .join('')}
        </div>
      </div>
    `;

    syncFastMoneyClock();
  }

  function syncFastMoneyClock() {
    if (fmClockInterval) {
      clearInterval(fmClockInterval);
      fmClockInterval = null;
    }
    if (fmFallbackTimer) {
      clearTimeout(fmFallbackTimer);
      fmFallbackTimer = null;
    }
    const fm = state?.fastMoney;
    if (!fm || !fm.timerStartedAt || (fm.stage !== 'p1-running' && fm.stage !== 'p2-running')) {
      expiredTurnKey = null;
      return;
    }

    const turnKey = `${fm.stage}:${fm.timerStartedAt}`;
    const endsAt = fm.timerEndsAt || fm.timerStartedAt + fm.timerDuration * 1000;
    lastTickSec = null;

    const tick = () => {
      const el = document.getElementById('fm-clock-display');
      if (!el || !state?.fastMoney?.timerStartedAt) {
        clearInterval(fmClockInterval);
        fmClockInterval = null;
        return;
      }
      const nowServer = Date.now() - serverOffsetMs;
      const rem = Math.max(0, Math.ceil((endsAt - nowServer) / 1000));
      el.textContent = String(rem).padStart(2, '0');
      el.classList.toggle('is-urgent', rem <= 5 && rem > 0);

      if (rem !== lastTickSec && rem > 0 && rem <= 10) {
        lastTickSec = rem;
        if (window.HolidayAudio) window.HolidayAudio.playFeudTick(rem <= 5);
      }
      if (rem <= 0) {
        clearInterval(fmClockInterval);
        fmClockInterval = null;
        if (expiredTurnKey !== turnKey) {
          expiredTurnKey = turnKey;
          if (window.HolidayAudio) window.HolidayAudio.playFeudStrike();
          // Server owns authoritative timer expiry; Director TV only sends a polite fallback if still running after 1.4s
          if (canDirect()) {
            fmFallbackTimer = setTimeout(() => {
              const curFm = state?.fastMoney;
              if (curFm && `${curFm.stage}:${curFm.timerStartedAt}` === turnKey) {
                runApi('fast-money/finish-turn');
              }
            }, 1400);
          }
        }
      }
    };
    tick();
    fmClockInterval = setInterval(tick, 200);
  }

  function renderVictoryBoard() {
    const [t1, t2] = state.teams;
    const isTie = t1.score === t2.score;
    const winner = t1.score >= t2.score ? t1 : t2;
    const fm = state.fastMoney;
    const mvp = state.matchMvp || null;
    const topPlayers = (state.leaderboard?.players || []).slice(0, 3);
    const medals = ['🥇', '🥈', '🥉'];
    const villageChars = ctx.getCharacters() || [];
    const liveMvp = mvp?.charId ? villageChars.find((c) => c.id === mvp.charId) : null;
    const mvpImg = (liveMvp?.frames && liveMvp.frames.idle) || liveMvp?.heroUrl || mvp?.heroUrl;
    const isDirector = canDirect();

    const mvpStatsBits = [];
    if (mvp) {
      if (mvp.pointsContributed) mvpStatsBits.push(`${mvp.pointsContributed} pts`);
      if (mvp.answersHit) mvpStatsBits.push(`${mvp.answersHit} ${mvp.answersHit === 1 ? 'hit' : 'hits'}`);
      if (mvp.steals) mvpStatsBits.push(`${mvp.steals} ${mvp.steals === 1 ? 'steal' : 'steals'}`);
      if (mvp.buzzesWon) mvpStatsBits.push(`${mvp.buzzesWon} ${mvp.buzzesWon === 1 ? 'buzz' : 'buzzes'}`);
    }

    els.boardFrame.innerHTML = `
      <div class="feud-victory-box">
        <div class="feud-trophy">${isTie ? '🤝' : '🏆'}</div>
        <h2>${isTie ? "It's a Tie Game!" : `${winner.emoji} ${esc(winner.name)} Wins!`}</h2>
        <p style="margin:0 0 10px;font-size:16px;color:rgba(255,247,232,0.92)">
          Final Score: <strong>${esc(t1.name)} ${t1.score}</strong> — <strong>${esc(t2.name)} ${t2.score}</strong>
        </p>
        ${
          fm
            ? `<div class="feud-cat-badge" style="font-size:13px;padding:5px 14px;margin-bottom:10px">
                 ⚡ Fast Money: ${fm.totalScore} pts ${fm.wonGrandPrize ? '— GRAND HOLIDAY TROPHY! 🎉' : ''}
               </div>`
            : ''
        }
        ${
          mvp || topPlayers.length
            ? `<div class="feud-vic-stats-grid">
                ${
                  mvp
                    ? `<div class="feud-mvp-card">
                        ${mvpImg ? `<img class="feud-mvp-avatar" src="${esc(mvpImg)}" alt="${esc(mvp.name)}" />` : ''}
                        <div>
                          <div class="feud-mvp-badge">🌟 Game MVP</div>
                          <div class="feud-mvp-name">${esc(mvp.name)}</div>
                          <div class="feud-mvp-meta">${esc(mvpStatsBits.join(' • ') || 'Clutch Performer!')}</div>
                        </div>
                      </div>`
                    : ''
                }
                ${
                  topPlayers.length
                    ? `<div class="feud-vic-leaders">
                        <div class="feud-vic-leaders-title">📊 Family Hall of Fame</div>
                        ${topPlayers
                          .map(
                            (p, idx) => `
                          <div class="feud-vic-leader-row">
                            <span>${medals[idx] || '⭐'} ${esc(p.name)} (${p.gamesWon || 0}W)</span>
                            <span>${p.pointsContributed || 0} pts</span>
                          </div>`
                          )
                          .join('')}
                      </div>`
                    : ''
                }
              </div>`
            : ''
        }
        <div class="feud-action-row">
          ${isDirector && isTie ? '<button id="feud-vic-tiebreaker" type="button" class="btn-festive btn-pine">⚡ Sudden Death Tiebreaker!</button>' : ''}
          ${isDirector ? '<button id="feud-vic-again" type="button" class="btn-festive btn-brass">🔄 Play Another Game</button>' : '<span class="feud-spectator-pill">📱 Host can start a rematch from their phone!</span>'}
          <button id="feud-vic-exit" type="button" class="btn-festive btn-cream">🎄 Back to Village</button>
        </div>
      </div>
    `;

    const tieBtn = document.getElementById('feud-vic-tiebreaker');
    if (tieBtn) tieBtn.onclick = () => runApi('tiebreaker');
    const againBtn = document.getElementById('feud-vic-again');
    if (againBtn) againBtn.onclick = () => runApi('reset');
    const exitBtn = document.getElementById('feud-vic-exit');
    if (exitBtn) exitBtn.onclick = () => handleExitClick(exitBtn);
  }

  function renderPodiumBanner() {
    const p = state.phase;
    const isDirector = canDirect();
    els.podiumBanner.innerHTML = '';

    if (p === 'lobby') {
      els.podiumBanner.innerHTML = `
        <div class="feud-callout-pill is-gold">📱 Scan the QR code (top-right) on any phone to join a team &amp; play!</div>
      `;
      return;
    }

    if (p === 'faceoff') {
      const fo = state.faceoff;
      if (fo.buzzerOpen) {
        els.podiumBanner.innerHTML = `
          <div class="feud-callout-pill is-gold">${state.suddenDeath ? '⚡ SUDDEN DEATH TIEBREAKER! Slam the Buzzer!' : '🔔 FACE-OFF! Slam the Red Buzzer on your phone!'}</div>
          ${
            isDirector
              ? `<div class="feud-action-row">
                   <button class="btn-festive" style="padding:7px 14px;font-size:13px" id="podium-buzz-t1">🔔 ${esc(state.teams[0].name)} Buzzed</button>
                   <button class="btn-festive btn-pine" style="padding:7px 14px;font-size:13px" id="podium-buzz-t2">🔔 ${esc(state.teams[1].name)} Buzzed</button>
                 </div>`
              : ''
          }
        `;
        if (isDirector) {
          document.getElementById('podium-buzz-t1').onclick = () =>
            runApi('buzz', { teamId: 'team-1', playerName: state.teams[0].name, isHostOverride: true });
          document.getElementById('podium-buzz-t2').onclick = () =>
            runApi('buzz', { teamId: 'team-2', playerName: state.teams[1].name, isHostOverride: true });
        }
      } else {
        const who = fo.buzzedPlayer?.name || teamName(fo.buzzedTeamId);
        const pending = state.pendingGuess ? ` • Guessed: “${esc(state.pendingGuess.text)}”` : '';
        els.podiumBanner.innerHTML = `
          <div class="feud-callout-pill">⚡ ${esc(who)} has the floor!${pending}</div>
        `;
      }
      return;
    }

    if (p === 'play-or-pass') {
      const wName = teamName(state.faceoff.winnerTeamId);
      els.podiumBanner.innerHTML = `
        <div class="feud-callout-pill is-gold">🎯 ${esc(wName)} wins the Face-Off! Play or Pass?</div>
        ${
          isDirector
            ? `<div class="feud-action-row">
                 <button id="feud-btn-play" type="button" class="btn-festive btn-pine">🔥 PLAY THE BOARD</button>
                 <button id="feud-btn-pass" type="button" class="btn-festive btn-brass">🎁 PASS</button>
               </div>`
            : ''
        }
      `;
      if (isDirector) {
        document.getElementById('feud-btn-play').onclick = () => runApi('play-or-pass', { decision: 'play', isHostOverride: true });
        document.getElementById('feud-btn-pass').onclick = () => runApi('play-or-pass', { decision: 'pass', isHostOverride: true });
      }
      return;
    }

    if (p === 'steal') {
      const sName = teamName(state.stealingTeamId);
      els.podiumBanner.innerHTML = `
        <div class="feud-callout-pill is-steal">🔥 ${esc(sName)} — ONE SHOT TO STEAL ${state.roundPot} POINTS!!</div>
      `;
      return;
    }

    if (p === 'playing' && state.pendingGuess) {
      els.podiumBanner.innerHTML = `
        <div class="feud-callout-pill">🎤 ${esc(state.pendingGuess.playerName)}: “${esc(state.pendingGuess.text)}” — Survey says…</div>
      `;
      return;
    }

    if (p === 'round-end') {
      const isFinalRegular = state.roundNumber >= state.totalRounds;
      const isTied = state.teams[0].score === state.teams[1].score;
      const nextLabel = isFinalRegular
        ? isTied
          ? '⚡ Start Sudden Death Tiebreaker!'
          : state.fastMoneyEnabled
            ? '⚡ Start Fast Money Finale!'
            : '🏆 Crown Champions!'
        : `➡️ Start Round ${state.roundNumber + 1}`;
      els.podiumBanner.innerHTML = `
        <div class="feud-callout-pill is-gold">${esc(state.roundSummaryText || 'Round Over!')}</div>
        ${
          isDirector
            ? `<div class="feud-action-row">
                 ${!state.allRevealed ? '<button id="feud-btn-revall" type="button" class="btn-festive btn-cream">👀 Reveal Remaining</button>' : ''}
                 <button id="feud-btn-next" type="button" class="btn-festive btn-brass">${nextLabel}</button>
               </div>`
            : ''
        }
      `;
      if (isDirector) {
        const revBtn = document.getElementById('feud-btn-revall');
        if (revBtn) revBtn.onclick = () => runApi('reveal-all');
        document.getElementById('feud-btn-next').onclick = () =>
          runApi('next-round', { expectedRoundNumber: state?.roundNumber });
      }
      return;
    }

    if (p === 'fast-money' && state.fastMoney) {
      const fm = state.fastMoney;
      if (!isDirector) {
        const label =
          fm.stage === 'intro'
            ? `⚡ ${fm.player1Name} is up first for 20 seconds!`
            : fm.stage === 'p1-running'
              ? `⏱️ ${fm.player1Name} is answering on their phone!`
              : fm.stage === 'p2-ready'
                ? `⚡ ${fm.player2Name} is up next for 25 seconds!`
                : fm.stage === 'p2-running'
                  ? `⏱️ ${fm.player2Name} is answering on their phone!`
                  : fm.stage === 'p1-reveal' || fm.stage === 'p2-reveal'
                    ? '✨ Tallying Fast Money scores…'
                    : `🏆 Fast Money Total: ${fm.totalScore} pts!`;
        els.podiumBanner.innerHTML = `<div class="feud-callout-pill is-gold">${esc(label)}</div>`;
        return;
      }

      const activeEl = document.activeElement;
      const sameFmSlot = fm.stage === prevFmStage && fm.activeIndex === prevFmActiveIndex;
      const savedFmInput =
        sameFmSlot && activeEl && activeEl.id === 'fm-tv-input'
          ? { value: activeEl.value, start: activeEl.selectionStart, end: activeEl.selectionEnd }
          : null;
      prevFmStage = fm.stage;
      prevFmActiveIndex = fm.activeIndex;

      if (fm.stage === 'intro') {
        els.podiumBanner.innerHTML = `
          <div class="feud-action-row">
            <button id="fm-go-p1" type="button" class="btn-festive btn-brass">⏱️ Start ${esc(fm.player1Name)} (20s)</button>
            <button id="fm-skip-vic" type="button" class="btn-festive btn-cream">🏆 Skip to Trophy</button>
          </div>
        `;
        document.getElementById('fm-go-p1').onclick = () => runApi('fast-money/begin-turn', { playerNum: 1 });
        const skipBtn = document.getElementById('fm-skip-vic');
        skipBtn.onclick = () =>
          handleTwoTapConfirm('fmSkip', skipBtn, '🏆 Skip to Trophy', '⚠️ Tap to Skip FM', () => runApi('finish'));
      } else if (fm.stage === 'p1-running' || fm.stage === 'p2-running') {
        els.podiumBanner.innerHTML = `
          <form id="fm-tv-form" class="feud-action-row" style="background:rgba(14,20,34,0.9);padding:7px 12px;border-radius:999px;border:2px solid var(--brass-gold)">
            <input id="fm-tv-input" class="feud-tv-guess-input" style="width:240px" value="${esc(savedFmInput ? savedFmInput.value : '')}" placeholder="Type Q${fm.activeIndex + 1} answer (or 'pass')..." autocomplete="off" />
            <button type="submit" class="btn-festive btn-brass" style="padding:7px 14px;font-size:13px">Lock In ↵</button>
            <button type="button" id="fm-tv-stop" class="btn-festive" style="padding:7px 12px;font-size:12px">⏹ End</button>
          </form>
        `;
        const inp = document.getElementById('fm-tv-input');
        if (inp) {
          inp.focus();
          if (savedFmInput) {
            try { inp.setSelectionRange(savedFmInput.start, savedFmInput.end); } catch (_) {}
          }
        }
        document.getElementById('fm-tv-form').onsubmit = async (e) => {
          e.preventDefault();
          const val = inp.value.trim();
          if (!val) return;
          inp.value = '';
          await runApi('fast-money/answer', { text: val, isHostOverride: true });
        };
        document.getElementById('fm-tv-stop').onclick = () => runApi('fast-money/finish-turn');
      } else if (fm.stage === 'p1-reveal' || fm.stage === 'p2-reveal') {
        els.podiumBanner.innerHTML = `
          <div class="feud-action-row">
            <button id="fm-rev-one" type="button" class="btn-festive btn-brass">✨ Reveal Next Score</button>
            <button id="fm-rev-all" type="button" class="btn-festive btn-cream">Reveal All</button>
          </div>
        `;
        document.getElementById('fm-rev-one').onclick = () => runApi('fast-money/reveal', { revealAll: false });
        document.getElementById('fm-rev-all').onclick = () => runApi('fast-money/reveal', { revealAll: true });
      } else if (fm.stage === 'p2-ready') {
        els.podiumBanner.innerHTML = `
          <div class="feud-action-row">
            <button id="fm-go-p2" type="button" class="btn-festive btn-brass">⏱️ Start ${esc(fm.player2Name)} (25s!)</button>
          </div>
        `;
        document.getElementById('fm-go-p2').onclick = () => runApi('fast-money/begin-turn', { playerNum: 2 });
      } else if (fm.stage === 'complete') {
        els.podiumBanner.innerHTML = `
          <div class="feud-action-row">
            <button id="fm-to-vic" type="button" class="btn-festive btn-brass">🏆 Present Holiday Trophy!</button>
          </div>
        `;
        document.getElementById('fm-to-vic').onclick = () => runApi('finish');
      }
    } else {
      prevFmStage = null;
      prevFmActiveIndex = null;
    }
  }

  function renderDock() {
    const isDirector = canDirect();
    const isMc = canMc();
    const inRound = ['faceoff', 'play-or-pass', 'playing', 'steal'].includes(state.phase);
    const hasReadableQ = Boolean(state.currentQuestion) || (state.phase === 'fast-money' && Boolean(state.fastMoney));

    if (!isDirector) {
      hostDrawerOpen = false;
      shortcutsOpen = false;
    }

    if (els.dockHostDrawer) {
      els.dockHostDrawer.style.display = isDirector ? 'inline-flex' : 'none';
      els.dockHostDrawer.classList.toggle('is-active', hostDrawerOpen);
    }
    if (els.dockShortcuts) {
      els.dockShortcuts.style.display = isDirector ? 'inline-flex' : 'none';
      els.dockShortcuts.classList.toggle('is-active', shortcutsOpen);
    }
    if (els.hostDrawer) {
      els.hostDrawer.classList.toggle('is-hidden', !(isDirector && hostDrawerOpen));
    }
    if (els.shortcutsPopover) {
      els.shortcutsPopover.classList.toggle('is-hidden', !(isDirector && shortcutsOpen));
    }

    if (els.dockGuessForm) els.dockGuessForm.style.display = isDirector && inRound ? 'inline-flex' : 'none';
    if (els.dockStrike) els.dockStrike.style.display = isMc && inRound ? 'inline-flex' : 'none';
    if (els.dockResetBuzz) els.dockResetBuzz.style.display = isDirector && state.phase === 'faceoff' ? 'inline-flex' : 'none';
    if (els.dockUndo) {
      els.dockUndo.style.display = isDirector && state.canUndo ? 'inline-flex' : 'none';
      els.dockUndo.title = state.lastUndoLabel ? `Undo: ${state.lastUndoLabel} (Z)` : 'Undo last action (Z)';
    }
    if (els.dockReadQ) els.dockReadQ.style.display = isDirector && isTtsAvailable() && hasReadableQ ? 'inline-flex' : 'none';
    if (els.dockSkip) els.dockSkip.style.display = isDirector && (inRound || state.phase === 'round-end') ? 'inline-flex' : 'none';
    if (els.dockRevealAll) {
      const canRevAll = (isMc && inRound) || (isDirector && state.phase === 'round-end');
      els.dockRevealAll.style.display = canRevAll && !state.allRevealed ? 'inline-flex' : 'none';
    }
    if (els.dockAiTopic) els.dockAiTopic.style.display = isDirector && state.aiQuestionEnabled ? 'inline-flex' : 'none';
    if (els.dockLobby) els.dockLobby.style.display = isDirector && state.phase !== 'lobby' ? 'inline-flex' : 'none';
    if (els.dockEndAll) els.dockEndAll.style.display = isDirector ? 'inline-flex' : 'none';
    if (els.dockHome) {
      const homeHref = ctx.welcomeUrl || (ctx.isFamilyGate?.() ? '/' : '');
      if (homeHref) {
        els.dockHome.href = homeHref;
        els.dockHome.classList.remove('is-hidden');
      } else {
        els.dockHome.classList.add('is-hidden');
      }
    }

    updateMusicButton();
    updateSfxButton();
    updateVoiceButton();
  }

  function teamName(teamId) {
    return state?.teams?.find((t) => t.id === teamId)?.name || 'Team';
  }

  function feudExitStorageKey() {
    return `hw_feud_local_exit_${ctx.villageSlug || 'default'}`;
  }

  function currentFeudSessionKey(st = state) {
    if (!st || !st.active) return '';
    return String(st.sessionId || 'active');
  }

  function readLocalFeudDismissal(st = state) {
    try {
      const raw = sessionStorage.getItem(feudExitStorageKey());
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.dismissed) return false;
      const curKey = currentFeudSessionKey(st);
      if (!curKey) return false;
      if (parsed.sessionKey && curKey && parsed.sessionKey !== curKey) return false;
      return true;
    } catch (_) {
      return false;
    }
  }

  function persistLocalFeudDismissal(dismissed, st = state) {
    localSpectatorHidden = Boolean(dismissed);
    try {
      if (localSpectatorHidden) {
        sessionStorage.setItem(
          feudExitStorageKey(),
          JSON.stringify({ dismissed: true, sessionKey: currentFeudSessionKey(st) || 'active', at: Date.now() })
        );
      } else {
        sessionStorage.removeItem(feudExitStorageKey());
      }
    } catch (_) {}
  }

  function updateRejoinFeudBanner() {
    if (!els.rejoinBanner) return;
    const show = Boolean(state?.active && localSpectatorHidden);
    els.rejoinBanner.classList.toggle('is-hidden', !show);
    if (show && els.rejoinText) {
      const phase = state.phase || 'lobby';
      if (phase === 'lobby') {
        els.rejoinText.textContent = '🎯 Family Feud lobby is open';
      } else if (phase === 'victory') {
        els.rejoinText.textContent = '🏆 Family Feud finale is on';
      } else {
        const rd = state.roundNumber || 1;
        els.rejoinText.textContent = `🎯 Family Feud • Round ${rd} is live`;
      }
    }
  }

  function renderAll() {
    if (!state) return;
    const isActive = Boolean(state.active) && !localSpectatorHidden;
    els.theater.classList.toggle('is-active', isActive);
    els.viewport.classList.toggle('mode-feud', isActive);
    document.body.classList.toggle('feud-active', isActive);
    updateRejoinFeudBanner();
    if (!isActive) {
      if (fmClockInterval) {
        clearInterval(fmClockInterval);
        fmClockInterval = null;
      }
      hideCaption();
      return;
    }

    renderTopBar();
    renderCastLineup(els.castLeft, state.teams[0], state.faceoff?.buzzedTeamId === 'team-1');
    renderCastLineup(els.castRight, state.teams[1], state.faceoff?.buzzedTeamId === 'team-2');

    if (state.phase === 'lobby') renderLobbyBoard();
    else if (state.phase === 'fast-money') renderFastMoneyBoard();
    else if (state.phase === 'victory') renderVictoryBoard();
    else renderSurveyBoard();

    renderPodiumBanner();
    renderDock();
  }

  let prevFeudActive = false;
  let prevFeudTrack = null;
  let musicWasPlayingBeforeFeud = false;
  let initialSyncDone = false;
  function leaveFeudAudio() {
    prevFeudActive = false;
    prevFeudTrack = null;
    const audio = window.HolidayAudio;
    if (audio && typeof audio.stopFeudVoice === 'function') {
      audio.stopFeudVoice();
    }
    hideCaption();
    if (ctx.restoreVillageMusic) {
      ctx.restoreVillageMusic({ resumeIfAllowed: musicWasPlayingBeforeFeud && !musicManuallyStopped });
    }
    musicWasPlayingBeforeFeud = false;
  }

  function onSync(feudState, access) {
    if (access) {
      feudAccess = access;
      ctx.setFeudAccess?.(access);
    }
    if (!feudState) return;
    if (typeof feudState.serverNow === 'number') {
      serverOffsetMs = Date.now() - feudState.serverNow;
    }
    state = feudState;
    if (feudState.hostVoiceId) {
      hostVoiceId = feudState.hostVoiceId;
    }

    const isFeudRoute = /\/feud\/?$/.test(location.pathname);
    const wantsVillage = new URLSearchParams(location.search).get('view') === 'village';

    if (!state.active) {
      // Game ended globally — clear any stale local dismissal so a future game can be joined cleanly
      persistLocalFeudDismissal(false, state);
    } else if (isFeudRoute && !initialSyncDone) {
      // Dedicated /feud route explicitly asks to enter Feud
      persistLocalFeudDismissal(false, state);
    } else if (!initialSyncDone) {
      // Honor explicit local dismissal OR explicit village view OR passive lobby on non-/feud village arrival
      if (readLocalFeudDismissal(state) || wantsVillage || state.phase === 'lobby') {
        persistLocalFeudDismissal(true, state);
      }
    } else if (readLocalFeudDismissal(state)) {
      localSpectatorHidden = true;
    }
    initialSyncDone = true;

    const isActive = Boolean(state.active) && !localSpectatorHidden;
    const audio = window.HolidayAudio;

    if (isActive !== prevFeudActive) {
      if (isActive) {
        prevFeudActive = true;
        musicWasPlayingBeforeFeud = Boolean(audio?.musicPlaying);
        const track = currentFeudTrack();
        prevFeudTrack = track;
        if (audio) {
          if (track === null) {
            if (typeof audio.stopFeudMusic === 'function') audio.stopFeudMusic({ fadeMs: 650 });
          } else if (typeof audio.setDistrictTrack === 'function') {
            audio.setDistrictTrack(track);
          }
        }
      } else {
        leaveFeudAudio();
      }
    } else if (isActive) {
      const nextTrack = currentFeudTrack();
      if (nextTrack !== prevFeudTrack) {
        prevFeudTrack = nextTrack;
        if (audio) {
          if (nextTrack === null) {
            // Stop gameplay loop cleanly when gameplay ends (victory screen)
            if (typeof audio.stopFeudMusic === 'function') audio.stopFeudMusic({ fadeMs: 650 });
            else audio.stopMusic();
          } else if (audio.musicPlaying) {
            audio.setDistrictTrack(nextTrack);
          } else if (!musicManuallyStopped && !audio.muted && (musicWasPlayingBeforeFeud || nextTrack === 'feud-live')) {
            audio.startMusic(nextTrack);
          } else if (typeof audio.setDistrictTrack === 'function') {
            audio.setDistrictTrack(nextTrack);
          }
        }
      }
    }

    renderAll();
    if (isActive) {
      handleEventEffects(state.lastEvent);
      if (state.lastAudioEvent && state.lastAudioEvent.audioUrl) {
        onAudio(state.lastAudioEvent);
      }
    }
  }

  function onCue(msg) {
    if (!state?.active || localSpectatorHidden || !msg) return;
    if (msg.cue === 'read-question') {
      if (state.currentQuestion?.prompt) showCaption(state.currentQuestion.prompt, { ms: 5000 });
    } else if (msg.cue === 'applause') {
      if (window.HolidayAudio) window.HolidayAudio.playFeudApplause();
      ctx.spawnSparkles(50, 42, 32, ['#ffe291', '#fff7e8', '#8de8b0', '#ff8c7a']);
      showCaption('👏 Studio Audience Applause!', { ms: 2800 });
    } else if (msg.cue === 'speak' && msg.text) {
      showCaption(msg.text, { ms: 5000 });
    }
  }

  function onReaction(msg) {
    if (!state?.active || localSpectatorHidden) return;
    const targetWrap = msg.teamId === 'team-2' ? els.castRight : els.castLeft;
    if (!targetWrap) return;

    let memberEl = null;
    if (msg.charId) {
      memberEl = targetWrap.querySelector(`[data-char-id="${CSS.escape(msg.charId)}"]`);
    }
    if (!memberEl && msg.playerName) {
      memberEl = targetWrap.querySelector(`[data-player-name="${CSS.escape(msg.playerName)}"]`);
    }
    if (!memberEl) memberEl = targetWrap.querySelector('.feud-cast-member');
    if (!memberEl) return;

    const existing = memberEl.querySelector('.feud-cast-bubble');
    if (existing) existing.remove();
    const b = document.createElement('div');
    b.className = 'feud-cast-bubble';
    b.textContent = msg.text;
    memberEl.appendChild(b);
    if (window.HolidayAudio) window.HolidayAudio.playGiggleChime();
    setTimeout(() => b.remove(), 3000);
  }

  async function open() {
    persistLocalFeudDismissal(false, state);
    if (!musicManuallyStopped && window.HolidayAudio && !window.HolidayAudio.musicPlaying) {
      window.HolidayAudio.startMusic(currentFeudTrack() || 'feud-theme');
    }
    if (state?.active) {
      renderAll();
      return;
    }
    await api('open');
  }

  function leaveLocally() {
    persistLocalFeudDismissal(true, state);
    hostDrawerOpen = false;
    shortcutsOpen = false;
    leaveFeudAudio();
    renderAll();
    if (/\/feud\/?$/.test(location.pathname) && ctx.villageUrl) {
      location.href = ctx.villageUrl;
    }
  }

  async function close() {
    leaveLocally();
  }

  async function endGameForEveryone() {
    if (!canDirect()) return;
    persistLocalFeudDismissal(false, state);
    hostDrawerOpen = false;
    shortcutsOpen = false;
    await runApi('close');
  }

  function handleExitClick() {
    // Leaving via "← Village" ALWAYS leaves locally without ending the shared game for others!
    // Hosts end the game for everyone explicitly via "🛑 End Game for Everyone" in Host Controls.
    leaveLocally();
  }

  function wireControls() {
    els.dockExit.onclick = () => handleExitClick(els.dockExit);
    if (els.rejoinBtn) {
      els.rejoinBtn.onclick = () => {
        open().catch((err) => showCaption(`⚠️ ${err?.message || 'Could not rejoin Feud'}`, { ms: 3200, isAlert: true }));
      };
    }
    els.dockQr.onclick = () => ctx.openQrModal('feud');
    if (els.qrBadge) els.qrBadge.onclick = () => ctx.openQrModal('feud');
    if (els.dockHostDrawer) {
      els.dockHostDrawer.onclick = () => {
        if (!canDirect()) return;
        hostDrawerOpen = !hostDrawerOpen;
        renderDock();
      };
    }
    if (els.dockShortcuts) {
      els.dockShortcuts.onclick = () => {
        if (!canDirect()) return;
        shortcutsOpen = !shortcutsOpen;
        renderDock();
      };
    }
    if (els.shortcutsClose) {
      els.shortcutsClose.onclick = () => {
        shortcutsOpen = false;
        renderDock();
      };
    }

    if (els.dockStrike) els.dockStrike.onclick = () => runApi('strike');
    if (els.dockResetBuzz) els.dockResetBuzz.onclick = () => runApi('reset-buzzer');
    if (els.dockUndo) els.dockUndo.onclick = () => runApi('undo');
    if (els.dockSkip) els.dockSkip.onclick = () => runApi('skip-question');
    if (els.dockRevealAll) els.dockRevealAll.onclick = () => runApi('reveal-all');
    if (els.dockLobby) {
      els.dockLobby.onclick = () =>
        handleTwoTapConfirm('reset', els.dockLobby, '🔄 Start Over', '⚠️ Confirm Reset', () => runApi('reset'));
    }
    if (els.dockEndAll) {
      els.dockEndAll.onclick = () =>
        handleTwoTapConfirm('endAll', els.dockEndAll, '🛑 End Game for Everyone', '⚠️ Confirm End for All', () => endGameForEveryone());
    }
    if (els.dockReadQ) els.dockReadQ.onclick = () => readCurrentQuestion();
    if (els.dockSfx) {
      els.dockSfx.onclick = () => {
        if (!window.HolidayAudio || typeof window.HolidayAudio.toggleSfx !== 'function') return;
        const muted = window.HolidayAudio.toggleSfx();
        updateSfxButton();
        showCaption(muted ? '🔇 Game Show SFX muted' : '🔊 Game Show SFX enabled', { ms: 2200 });
      };
    }
    if (els.dockMusic) {
      els.dockMusic.onclick = () => {
        if (!window.HolidayAudio) return;
        const playing = window.HolidayAudio.toggleMusic(currentFeudTrack() || 'feud-theme');
        musicManuallyStopped = !playing;
        updateMusicButton(playing);
      };
    }
    if (els.dockVoice) {
      els.dockVoice.onclick = () => cycleHostVoice();
    }

    if (els.dockGuessForm) {
      els.dockGuessForm.onsubmit = async (e) => {
        e.preventDefault();
        const text = els.dockGuessInput.value.trim();
        if (!text) return;
        els.dockGuessInput.value = '';
        await runApi('guess', { text, playerName: 'Stage', isHostOverride: true });
      };
    }

    if (els.dockAiTopic) {
      els.dockAiTopic.onclick = () => {
        const stEl = document.getElementById('feud-ai-status');
        if (stEl) stEl.textContent = '';
        document.getElementById('modal-feud-ai')?.classList.remove('is-hidden');
        document.getElementById('input-feud-ai-topic')?.focus();
      };
    }

    const aiGenBtn = document.getElementById('btn-feud-ai-generate');
    if (aiGenBtn) {
      aiGenBtn.onclick = async () => {
        const topic = document.getElementById('input-feud-ai-topic').value.trim();
        const statusEl = document.getElementById('feud-ai-status');
        if (!topic) {
          statusEl.textContent = 'Type a topic first!';
          return;
        }
        aiGenBtn.disabled = true;
        statusEl.textContent = '✨ Generating custom board...';
        try {
          await api('custom-question', { topic });
          document.getElementById('input-feud-ai-topic').value = '';
          document.getElementById('modal-feud-ai').classList.add('is-hidden');
        } catch (err) {
          statusEl.textContent = `⚠️ ${err.message}`;
        } finally {
          aiGenBtn.disabled = false;
        }
      };
    }

    // Keyboard shortcuts (strictly permission-gated!)
    window.addEventListener('keydown', (e) => {
      if (!state?.active || localSpectatorHidden) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const lower = e.key.toLowerCase();
      if (e.key === 'Escape') {
        if (shortcutsOpen || hostDrawerOpen) {
          shortcutsOpen = false;
          hostDrawerOpen = false;
          renderDock();
        }
        return;
      }
      if (e.key === '?' && canDirect()) {
        shortcutsOpen = !shortcutsOpen;
        renderDock();
        return;
      }
      if (lower === 'm' && window.HolidayAudio) {
        const playing = window.HolidayAudio.toggleMusic(currentFeudTrack() || 'feud-theme');
        musicManuallyStopped = !playing;
        updateMusicButton(playing);
        return;
      }
      if (lower === 'v' && isTtsAvailable()) {
        cycleHostVoice();
        return;
      }

      if (!canDirect()) return;

      if (e.key >= '1' && e.key <= '8' && state.currentQuestion && canRevealTile()) {
        const idx = Number(e.key) - 1;
        if (idx < state.currentQuestion.answers.length) {
          runApi('reveal', { answerIndex: idx });
        }
      } else if (lower === 'x' && canMc() && ['faceoff', 'playing', 'steal'].includes(state.phase)) {
        runApi('strike');
      } else if (lower === 'r' && state.phase === 'faceoff') {
        runApi('reset-buzzer');
      } else if (lower === 'a' && state.currentQuestion && (canMc() || state.phase === 'round-end')) {
        runApi('reveal-all');
      } else if (lower === 'n' && state.phase === 'round-end') {
        runApi('next-round', { expectedRoundNumber: state?.roundNumber });
      } else if (lower === 'z' && state.canUndo) {
        runApi('undo');
      } else if (lower === 'q' && isTtsAvailable()) {
        readCurrentQuestion();
      }
    });
  }

  function init(options) {
    ctx = { ...ctx, ...options };
    if (ctx.initialFeudAccess) feudAccess = ctx.initialFeudAccess;
    els = {
      viewport: document.getElementById('stage-viewport'),
      theater: document.getElementById('feud-theater'),
      mobileControllerLink: document.getElementById('feud-mobile-controller-link'),
      t1Card: document.getElementById('feud-t1-card'),
      t2Card: document.getElementById('feud-t2-card'),
      t1Name: document.getElementById('feud-t1-name'),
      t2Name: document.getElementById('feud-t2-name'),
      t1Sub: document.getElementById('feud-t1-sub'),
      t2Sub: document.getElementById('feud-t2-sub'),
      t1Score: document.getElementById('feud-t1-score'),
      t2Score: document.getElementById('feud-t2-score'),
      roundPill: document.getElementById('feud-round-pill'),
      potValue: document.getElementById('feud-pot-value'),
      potLabel: document.getElementById('feud-pot-label'),
      castLeft: document.getElementById('feud-cast-left'),
      castRight: document.getElementById('feud-cast-right'),
      boardFrame: document.getElementById('feud-board-frame'),
      podiumBanner: document.getElementById('feud-podium-banner'),
      qrBadge: document.getElementById('feud-qr-badge'),
      qrImg: document.getElementById('feud-qr-img'),
      strikeFlash: document.getElementById('feud-strike-flash'),
      voiceCaption: document.getElementById('feud-voice-caption'),
      shortcutsPopover: document.getElementById('feud-shortcuts-popover'),
      shortcutsClose: document.getElementById('feud-shortcuts-close'),
      hostDrawer: document.getElementById('feud-host-drawer'),
      dockHostDrawer: document.getElementById('feud-dock-host-drawer'),
      dockShortcuts: document.getElementById('feud-dock-shortcuts'),
      dockGuessForm: document.getElementById('feud-dock-guess-form'),
      dockGuessInput: document.getElementById('feud-dock-guess-input'),
      dockStrike: document.getElementById('feud-dock-strike'),
      dockResetBuzz: document.getElementById('feud-dock-reset-buzz'),
      dockUndo: document.getElementById('feud-dock-undo'),
      dockReadQ: document.getElementById('feud-dock-read-q'),
      dockSkip: document.getElementById('feud-dock-skip'),
      dockRevealAll: document.getElementById('feud-dock-reveal-all'),
      dockAiTopic: document.getElementById('feud-dock-ai-topic'),
      dockMusic: document.getElementById('feud-dock-music'),
      dockSfx: document.getElementById('feud-dock-sfx'),
      dockVoice: document.getElementById('feud-dock-voice'),
      dockLobby: document.getElementById('feud-dock-lobby'),
      dockEndAll: document.getElementById('feud-dock-end-all'),
      dockQr: document.getElementById('feud-dock-qr'),
      dockExit: document.getElementById('feud-dock-exit'),
      dockHome: document.getElementById('feud-dock-home'),
      rejoinBanner: document.getElementById('rejoin-feud-banner'),
      rejoinText: document.getElementById('rejoin-feud-text'),
      rejoinBtn: document.getElementById('btn-rejoin-feud-now'),
    };
    if (els.dockHome) {
      const homeHref = ctx.welcomeUrl || (ctx.isFamilyGate?.() ? '/' : '');
      if (homeHref) {
        els.dockHome.href = homeHref;
        els.dockHome.classList.remove('is-hidden');
      }
    }
    if (els.qrImg) {
      els.qrImg.src = `/api/qr?village=${encodeURIComponent(ctx.villageSlug)}&tab=feud`;
    }
    if (els.mobileControllerLink && ctx.joinFeudUrl) {
      els.mobileControllerLink.href = ctx.joinFeudUrl;
    }
    if (window.HolidayAudio && typeof window.HolidayAudio.onMusicChange === 'function') {
      window.HolidayAudio.onMusicChange((playing) => updateMusicButton(playing));
    }
    updateMusicButton();
    updateSfxButton();
    updateVoiceButton();
    wireControls();

    // 3s fallback sync while Feud is open (in case WebSocket hiccups during AirPlay!)
    setInterval(async () => {
      if (!state?.active) return;
      try {
        const res = await fetch(`/api/feud?village=${encodeURIComponent(ctx.villageSlug)}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const accessChanged = data.feudAccess && JSON.stringify(data.feudAccess) !== JSON.stringify(feudAccess);
        if (data.feud && (data.feud.updatedAt !== state.updatedAt || accessChanged)) {
          onSync(data.feud, data.feudAccess || feudAccess);
        }
      } catch (_) {}
    }, 3000);
  }

  function refreshCast() {
    if (!state?.active || localSpectatorHidden) return;
    renderCastLineup(els.castLeft, state.teams[0], state.faceoff?.buzzedTeamId === 'team-1');
    renderCastLineup(els.castRight, state.teams[1], state.faceoff?.buzzedTeamId === 'team-2');
    if (state.phase === 'lobby') renderLobbyBoard();
  }

  return {
    init,
    onSync,
    onCue,
    onAudio,
    onReaction,
    refreshCast,
    open,
    rejoin: open,
    close,
    leaveLocally,
    endGameForEveryone,
    isLocallyDismissed: () => Boolean(localSpectatorHidden),
    isActive: () => Boolean(state?.active && !localSpectatorHidden),
  };
})();
