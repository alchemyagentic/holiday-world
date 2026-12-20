// North Pole Nashville Holiday Feud — Big Screen TV Theater Controller
// Integrates seamlessly into Gingerbread Lane / Holiday World TV Stage!

window.HolidayFeudStage = (function () {
  let ctx = {
    villageSlug: 'holiday-world',
    isEmbed: false,
    openQrModal: () => {},
    spawnSparkles: () => {},
    getCharacters: () => [],
    restoreVillageMusic: () => {},
    isSantaLiveActive: () => false,
  };

  const HOST_VOICES = [
    { id: 'star', label: '🎙️ Opry Host', greet: "Howdy y'all! 1964 Vintage Holiday Holiday Feud!" },
    { id: 'santa', label: '🎅 Santa Host', greet: "Ho Ho Ho! Santa's on the mic for Holiday Feud!" },
    { id: 'cowboy', label: '🤠 Cowboy Host', greet: "Yeehaw! Saddle up for North Pole Holiday Feud!" },
    { id: 'off', label: '🔇 Voice Off', greet: '' },
  ];
  const VOICE_STORAGE_KEY = 'holiday_feud_host_voice';

  let state = null;
  let lastEventId = null;
  let strikeTimer = null;
  let captionTimer = null;
  let fmClockInterval = null;
  let lastTickSec = null;
  let speechSeq = 0;
  let hostVoiceId = 'star';
  let musicManuallyStopped = false;
  let prevFmStage = null;
  let prevFmActiveIndex = null;

  try {
    const saved = localStorage.getItem(VOICE_STORAGE_KEY);
    if (saved && HOST_VOICES.some((v) => v.id === saved)) hostVoiceId = saved;
  } catch (_) {}

  // DOM Elements (initialized in init)
  let els = {};

  function esc(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function currentFeudTrack() {
    return state?.phase === 'fast-money' ? 'feud-fast-money' : 'feud-theme';
  }

  function getVoiceMeta(id = hostVoiceId) {
    return HOST_VOICES.find((v) => v.id === id) || HOST_VOICES[0];
  }

  function updateVoiceButton() {
    if (!els.dockVoice) return;
    const meta = getVoiceMeta();
    els.dockVoice.textContent = meta.label;
    els.dockVoice.classList.toggle('is-active', meta.id !== 'off');
  }

  function updateMusicButton(playing) {
    if (!els.dockMusic) return;
    const isPlaying = typeof playing === 'boolean' ? playing : Boolean(window.HolidayAudio?.musicPlaying);
    els.dockMusic.classList.toggle('is-active', isPlaying);
    els.dockMusic.textContent = isPlaying ? '🔊 Theme On' : '🎵 Music';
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
    const barsHtml = speaking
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

  function speakHost(line, { forceCaption = true, isAlert = false } = {}) {
    const clean = String(line || '').trim();
    if (!clean) return;
    const seq = ++speechSeq;
    const audio = window.HolidayAudio;
    const santaBusy = Boolean(ctx.isSantaLiveActive && ctx.isSantaLiveActive());

    if (hostVoiceId === 'off' || santaBusy || !audio || typeof audio.playFeudVoice !== 'function') {
      if (forceCaption) showCaption(clean, { isAlert, speaking: false, ms: 4400 });
      return;
    }

    if (forceCaption) showCaption(clean, { isAlert, speaking: true, ms: 11000 });
    audio.playFeudVoice(clean, hostVoiceId, {
      onStart: () => {
        if (seq !== speechSeq) return;
        if (forceCaption) showCaption(clean, { isAlert, speaking: true, ms: 12000 });
      },
      onEnd: () => {
        if (seq !== speechSeq) return;
        if (forceCaption) {
          if (captionTimer) clearTimeout(captionTimer);
          captionTimer = setTimeout(() => {
            if (seq === speechSeq) hideCaption();
          }, 1100);
        }
      },
    });
  }

  function readCurrentQuestion() {
    if (!state?.active) return;
    if (state.phase === 'fast-money' && state.fastMoney) {
      const fm = state.fastMoney;
      const activeQ = fm.questions?.[fm.activeIndex];
      if (activeQ && (fm.stage === 'p1-running' || fm.stage === 'p2-running')) {
        speakHost(`Question ${fm.activeIndex + 1}: ${activeQ.prompt}`);
      } else {
        speakHost(`Fast Money! ${fm.teamName}, get 200 points for the Grand Holiday Trophy!`);
      }
      return;
    }
    if (state.currentQuestion?.prompt) {
      const m = state.multiplier || 1;
      const prefix = m === 3 ? 'Triple points! ' : m === 2 ? 'Double points! ' : '';
      speakHost(`${prefix}We asked 100 people: ${state.currentQuestion.prompt}`);
    }
  }

  function cycleHostVoice() {
    const idx = HOST_VOICES.findIndex((v) => v.id === hostVoiceId);
    const next = HOST_VOICES[(idx + 1) % HOST_VOICES.length];
    hostVoiceId = next.id;
    try { localStorage.setItem(VOICE_STORAGE_KEY, hostVoiceId); } catch (_) {}
    updateVoiceButton();
    if (hostVoiceId === 'off') {
      if (window.HolidayAudio?.stopFeudVoice) window.HolidayAudio.stopFeudVoice();
      showCaption('🔇 AI Game Show Host voice muted', { ms: 2400 });
    } else {
      speakHost(next.greet);
    }
  }

  async function api(path, body = {}) {
    const res = await fetch(`/api/feud/${path}?village=${encodeURIComponent(ctx.villageSlug)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ village: ctx.villageSlug, ...body }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Action failed');
    if (data.feud) onSync(data.feud);
    return data;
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

    // Don't replay stale events on a fresh TV page reload
    if (evt.at && Date.now() - evt.at > 15000) return;

    const audio = window.HolidayAudio;
    const k = evt.kind;

    if (k === 'stage-open') {
      if (audio) audio.playFeudApplause();
      speakHost("Welcome y'all to North Pole Nashville Holiday Feud! Grab your phones and join a team!");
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
      speakHost(evt.answerIndex === 0 ? `Number one answer! ${evt.answerText}!` : `Survey says: ${evt.answerText}!`);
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
    } else if (k === 'strike') {
      if (audio) audio.playFeudStrike();
      showStrikeFlash(evt.strikeCount || 1);
      if (evt.teamId) shakeTeam(evt.teamId);
      if (evt.faceoffDecided && evt.winnerTeamName) {
        speakHost(`Not up there! ${evt.winnerTeamName} wins the face-off! Play or pass?`);
      } else if (evt.nextTeamName) {
        speakHost(`Not up there! ${evt.nextTeamName}, any answer on the board wins!`);
      } else if (evt.reopenedBuzzers) {
        speakHost("Still not up there! Buzzers are back open!");
      } else {
        speakHost(`Strike ${evt.strikeCount || 1}!${evt.strikeCount === 2 ? ' One more and they can steal!' : ''}`, { isAlert: true });
      }
    } else if (k === 'strike-three') {
      if (audio) audio.playFeudStrike();
      showStrikeFlash(3);
      if (evt.teamId) shakeTeam(evt.teamId);
      speakHost(`Three strikes! ${evt.stealingTeamName || 'Challengers'}, huddle up for the ${evt.roundPot || 0}-point steal!`, { isAlert: true });
    } else if (k === 'steal-failed') {
      if (audio) audio.playFeudStrike();
      showStrikeFlash(1);
      if (evt.teamId) shakeTeam(evt.teamId);
      speakHost(`Not on the board! ${evt.winnerTeamName || 'The defending team'} keeps ${evt.points || 0} points!`);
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
          : `Give it up for your North Pole Nashville Holiday Feud champions, ${evt.teamName || 'our winners'}!`
      );
    }
  }

  function renderCastLineup(container, team, isBuzzedTeam) {
    if (!container || !team) return;
    const villageChars = ctx.getCharacters() || [];
    const members = team.members || [];
    const buzzedCharId = state?.faceoff?.buzzedPlayer?.charId;
    const buzzedName = state?.faceoff?.buzzedPlayer?.name;

    container.innerHTML = '';
    if (!members.length) {
      const placeholder = document.createElement('div');
      placeholder.className = 'feud-cast-member';
      placeholder.innerHTML = `
        <div class="feud-cast-avatar-fallback">${esc(team.emoji)}</div>
        <div class="feud-cast-tag">Sculpt to Join!</div>
      `;
      container.appendChild(placeholder);
      return;
    }

    const maxTeam = state?.maxTeamSize || 5;
    const isLobby = state?.phase === 'lobby';
    members.slice(0, maxTeam).forEach((m) => {
      const liveChar = m.charId ? villageChars.find((c) => c.id === m.charId) : null;
      const imgUrl = (liveChar?.frames && liveChar.frames.idle) || liveChar?.heroUrl || m.heroUrl;
      const isBuzzed =
        state?.phase === 'faceoff' &&
        isBuzzedTeam &&
        ((buzzedCharId && m.charId === buzzedCharId) || (buzzedName && m.name === buzzedName));

      const node = document.createElement('div');
      node.className = `feud-cast-member${isBuzzed ? ' is-buzzed' : ''}${isLobby ? ' is-removable' : ''}`;
      node.dataset.charId = m.charId || '';
      node.dataset.playerName = m.name || '';
      if (isLobby && m.charId) {
        node.title = `Click to remove ${m.name} from ${team.name}`;
        node.onclick = () => api('leave-team', { charId: m.charId }).catch(() => {});
      }
      if (imgUrl) {
        node.innerHTML = `<img src="${esc(imgUrl)}" alt="${esc(m.name)}" /><div class="feud-cast-tag">${esc(m.name)}${isLobby ? ' ×' : ''}</div>`;
      } else {
        node.innerHTML = `<div class="feud-cast-avatar-fallback">${m.subjectType === 'pet' ? '🐾' : esc(team.emoji)}</div><div class="feud-cast-tag">${esc(m.name)}${isLobby ? ' ×' : ''}</div>`;
      }
      container.appendChild(node);
    });
  }

  function renderTopBar() {
    const [t1, t2] = state.teams;
    const maxTeam = state.maxTeamSize || 5;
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
    const t1Names = (t1.members || []).map((m) => m.name.split(/\s+/)[0]).join(', ');
    const t2Names = (t2.members || []).map((m) => m.name.split(/\s+/)[0]).join(', ');
    els.t1Sub.textContent = t1Names ? `${t1.members.length}/${maxTeam}: ${t1Names}` : `0/${maxTeam} players`;
    els.t2Sub.textContent = t2Names ? `${t2.members.length}/${maxTeam}: ${t2Names}` : `0/${maxTeam} players`;
    els.t1Score.textContent = String(t1.score);
    els.t2Score.textContent = String(t2.score);

    // Center Round / Pot Pill
    if (state.phase === 'lobby') {
      els.roundPill.className = 'feud-round-pill';
      els.roundPill.textContent = '★ STUDIO LOBBY ★';
      els.potValue.textContent = 'FEUD';
      els.potLabel.textContent = 'North Pole Opry';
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
      els.potLabel.textContent = isTie ? 'Sudden Death?' : 'Holiday Trophy';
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
    const maxTeam = state.maxTeamSize || 5;
    const cats = state.availableCategories || [];
    const selectedCats = new Set(state.categories || ['all']);
    const lb = state.leaderboard || null;
    const topPlayers = (lb?.players || []).slice(0, 3);
    const medals = ['🥇', '🥈', '🥉'];
    const villageChars = ctx.getCharacters() || [];
    const t1Ids = new Set((t1.members || []).map((m) => m.charId));
    const t2Ids = new Set((t2.members || []).map((m) => m.charId));

    // Preserve focused team-name input value/caret across background WebSocket syncs
    const activeEl = document.activeElement;
    const savedInput =
      activeEl && (activeEl.id === 'feud-edit-t1' || activeEl.id === 'feud-edit-t2')
        ? {
            id: activeEl.id,
            value: activeEl.value,
            start: activeEl.selectionStart,
            end: activeEl.selectionEnd,
          }
        : null;

    els.boardFrame.innerHTML = `
      <div class="feud-lobby-title" style="margin-bottom:6px">
        <h2 style="font-size:clamp(19px,2.1vw,28px)">★ North Pole Nashville Holiday Feud ★</h2>
      </div>

      <div class="feud-lobby-teams-edit" style="margin-bottom:7px">
        <input id="feud-edit-t1" class="feud-team-input" value="${esc(savedInput?.id === 'feud-edit-t1' ? savedInput.value : t1.name)}" maxlength="22" placeholder="Team 1 Name" aria-label="Team 1 Name" />
        <input id="feud-edit-t2" class="feud-team-input" value="${esc(savedInput?.id === 'feud-edit-t2' ? savedInput.value : t2.name)}" maxlength="22" placeholder="Team 2 Name" aria-label="Team 2 Name" />
      </div>

      ${
        villageChars.length
          ? `<div class="feud-roster-box">
              <div class="feud-roster-head">
                <span>👥 Pick Your Teams — tap ${t1.emoji} or ${t2.emoji} (max ${maxTeam}/side) or join on phones!</span>
                <span>${t1.emoji} ${t1.members.length}/${maxTeam} · ${t2.emoji} ${t2.members.length}/${maxTeam}</span>
              </div>
              <div class="feud-roster-grid">
                ${villageChars
                  .map((c) => {
                    const img = (c.frames && c.frames.idle) || c.heroUrl;
                    const on1 = t1Ids.has(c.id);
                    const on2 = t2Ids.has(c.id);
                    return `
                      <div class="feud-roster-chip${on1 ? ' on-t1' : on2 ? ' on-t2' : ''}">
                        ${img ? `<img src="${esc(img)}" alt="${esc(c.name)}" />` : `<span>${c.subjectType === 'pet' ? '🐾' : '🧸'}</span>`}
                        <span class="feud-roster-name" title="${esc(c.name)}">${esc(c.name)}</span>
                        <button type="button" class="feud-pick-btn${on1 ? ' is-t1-on' : ''}" data-pick-char="${esc(c.id)}" data-pick-team="team-1" title="${on1 ? 'Remove from ' + esc(t1.name) : 'Add to ' + esc(t1.name)}">${t1.emoji}</button>
                        <button type="button" class="feud-pick-btn${on2 ? ' is-t2-on' : ''}" data-pick-char="${esc(c.id)}" data-pick-team="team-2" title="${on2 ? 'Remove from ' + esc(t2.name) : 'Add to ' + esc(t2.name)}">${t2.emoji}</button>
                      </div>`;
                  })
                  .join('')}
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
          <option value="3"${state.totalRounds === 3 ? ' selected' : ''}>3 Rounds</option>
          <option value="4"${state.totalRounds === 4 ? ' selected' : ''}>4 Rounds (2X &amp; 3X)</option>
          <option value="5"${state.totalRounds === 5 ? ' selected' : ''}>5 Rounds</option>
        </select>
        <select id="feud-opt-judge" class="feud-opt-select" aria-label="Judging mode">
          <option value="hybrid"${state.judgeMode === 'hybrid' ? ' selected' : ''}>🤖 Smart Auto-Judge</option>
          <option value="host"${state.judgeMode === 'host' ? ' selected' : ''}>🎤 Live Host MC</option>
        </select>
        <button id="feud-btn-draft" type="button" class="btn-festive btn-pine" style="padding:6px 11px;font-size:12px">
          🎲 Auto-Draft
        </button>
        <button id="feud-btn-clear-teams" type="button" class="btn-festive btn-cream" style="padding:6px 11px;font-size:12px">
          🧹 Clear
        </button>
      </div>

      <div style="display:flex;justify-content:center;gap:10px;flex-wrap:wrap">
        <button id="feud-btn-start" type="button" class="btn-festive btn-brass" style="padding:9px 26px;font-size:15.5px;${t1.members.length && t2.members.length ? '' : 'opacity:0.55;cursor:not-allowed'}"${t1.members.length && t2.members.length ? '' : ' disabled'}>
          ${t1.members.length && t2.members.length ? '🎬 Start Holiday Feud!' : '👥 Add 1+ Player to Both Teams to Start'}
        </button>
      </div>

      ${
        lb && (lb.gamesPlayed > 0 || topPlayers.length > 0)
          ? `<div class="feud-lobby-stats" style="margin-top:7px;padding:4px 10px">
              ${lb.gamesPlayed > 0 ? `<span>🏆 <strong>${lb.gamesPlayed}</strong> ${lb.gamesPlayed === 1 ? 'Match' : 'Matches'}</span>` : ''}
              ${lb.highTeamScore ? `<span>🔥 Record: <strong>${esc(lb.highTeamScore.teamName)} (${lb.highTeamScore.score})</strong></span>` : ''}
              ${topPlayers.map((p, idx) => `<span>${medals[idx] || '⭐'} <strong>${esc(p.name)}</strong> ${p.pointsContributed || 0} pts</span>`).join('')}
            </div>`
          : ''
      }
    `;

    if (savedInput) {
      const restored = document.getElementById(savedInput.id);
      if (restored) {
        restored.focus();
        try { restored.setSelectionRange(savedInput.start, savedInput.end); } catch (_) {}
      }
    }

    // Wire manual roster picker buttons
    els.boardFrame.querySelectorAll('[data-pick-char]').forEach((btn) => {
      btn.onclick = async () => {
        const charId = btn.dataset.pickChar;
        const teamId = btn.dataset.pickTeam;
        const alreadyOn =
          (teamId === 'team-1' && t1Ids.has(charId)) || (teamId === 'team-2' && t2Ids.has(charId));
        try {
          if (alreadyOn) {
            await api('leave-team', { charId });
          } else {
            await api('join-team', { teamId, charId });
          }
        } catch (err) {
          if (window.HolidayAudio) window.HolidayAudio.playFeudDuplicate();
          showCaption(`⚠️ ${err.message}`, { isAlert: true, ms: 3200 });
        }
      };
    });

    // Wire lobby controls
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
        api('config', { categories: next }).catch(() => {});
      };
    });

    const saveNames = () => {
      const team1Name = document.getElementById('feud-edit-t1')?.value.trim();
      const team2Name = document.getElementById('feud-edit-t2')?.value.trim();
      api('config', { team1Name, team2Name }).catch(() => {});
    };
    document.getElementById('feud-edit-t1').onchange = saveNames;
    document.getElementById('feud-edit-t2').onchange = saveNames;

    document.getElementById('feud-opt-rounds').onchange = (e) => {
      api('config', { totalRounds: Number(e.target.value) }).catch(() => {});
    };
    document.getElementById('feud-opt-judge').onchange = (e) => {
      api('config', { judgeMode: e.target.value }).catch(() => {});
    };
    document.getElementById('feud-btn-draft').onclick = () => api('auto-draft').catch(() => {});
    document.getElementById('feud-btn-clear-teams').onclick = () => api('clear-teams').catch(() => {});
    document.getElementById('feud-btn-start').onclick = async () => {
      if (!musicManuallyStopped && window.HolidayAudio && !window.HolidayAudio.musicPlaying) {
        window.HolidayAudio.startMusic('feud-theme');
      }
      const team1Name = document.getElementById('feud-edit-t1')?.value.trim();
      const team2Name = document.getElementById('feud-edit-t2')?.value.trim();
      try {
        await api('start', { team1Name, team2Name });
      } catch (err) {
        if (window.HolidayAudio) window.HolidayAudio.playFeudDuplicate();
        showCaption(`⚠️ ${err.message}`, { isAlert: true, ms: 3600 });
      }
    };
  }

  function renderSurveyBoard() {
    const q = state.currentQuestion;
    if (!q) return;

    const catMeta = q.categoryMeta || { emoji: '🎯', name: 'Survey' };
    const answers = q.answers || [];

    // Order in classic 2-column top-to-bottom layout: [0,4], [1,5], [2,6], [3,7]
    const half = Math.ceil(answers.length / 2);
    const ordered = [];
    for (let r = 0; r < half; r++) {
      if (answers[r]) ordered.push(answers[r]);
      if (answers[r + half]) ordered.push(answers[r + half]);
    }

    const statusLine =
      state.phase === 'faceoff'
        ? state.faceoff.buzzerOpen
          ? '🔔 Buzzers OPEN on phones!'
          : state.faceoff.awaitingRebuttal
            ? `⚡ Rebuttal shot for ${teamName(state.faceoff.rebuttalTeamId)}!`
            : `⚡ ${state.faceoff.buzzedPlayer?.name || teamName(state.faceoff.buzzedTeamId)} has the floor!`
        : state.phase === 'play-or-pass'
          ? `🎯 ${teamName(state.faceoff.winnerTeamId)} won the Face-Off!`
          : state.phase === 'steal'
            ? `🔥 ${teamName(state.stealingTeamId)} STEAL ATTEMPT!`
            : state.phase === 'round-end'
              ? state.roundSummaryText || 'Round Complete!'
              : `🔥 ${teamName(state.controllingTeamId)} controls the board!`;

    const isAiCat = q.category === 'ai-custom' || /ai custom/i.test(catMeta.name || '');

    els.boardFrame.innerHTML = `
      <div class="feud-board-header">
        <div class="feud-cat-badge">${catMeta.emoji} ${esc(catMeta.name)}${q.aiGenerated && !isAiCat ? ' • ✨ AI Custom' : ''}</div>
        <h2 class="feud-question-prompt">${esc(q.prompt)}</h2>
        ${q.hostQuip ? `<div class="feud-host-quip">“${esc(q.hostQuip)}”</div>` : ''}
      </div>

      <div class="feud-answers-grid" id="feud-answers-grid">
        ${ordered
          .map(
            (a) => `
          <button type="button" class="feud-tile${a.revealed ? ' is-revealed' : ''}" data-slot="${a.index}" title="Click to flip answer #${a.index + 1}">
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

    // Clicking a hidden tile flips it directly (handy for TV host clicks or end-of-round reveals!)
    els.boardFrame.querySelectorAll('.feud-tile').forEach((tile) => {
      tile.onclick = () => {
        const idx = Number(tile.dataset.slot);
        if (!tile.classList.contains('is-revealed')) {
          api('reveal', { answerIndex: idx }).catch(() => {});
        }
      };
    });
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
    const fm = state?.fastMoney;
    if (!fm || !fm.timerStartedAt || (fm.stage !== 'p1-running' && fm.stage !== 'p2-running')) return;

    lastTickSec = null;
    const tick = () => {
      const el = document.getElementById('fm-clock-display');
      if (!el || !state?.fastMoney?.timerStartedAt) {
        clearInterval(fmClockInterval);
        return;
      }
      const elapsed = (Date.now() - state.fastMoney.timerStartedAt) / 1000;
      const rem = Math.max(0, Math.ceil(state.fastMoney.timerDuration - elapsed));
      el.textContent = String(rem).padStart(2, '0');
      el.classList.toggle('is-urgent', rem <= 5 && rem > 0);

      if (rem !== lastTickSec && rem > 0 && rem <= 10) {
        lastTickSec = rem;
        if (window.HolidayAudio) window.HolidayAudio.playFeudTick(rem <= 5);
      }
      if (rem <= 0) {
        clearInterval(fmClockInterval);
        fmClockInterval = null;
        if (window.HolidayAudio) window.HolidayAudio.playFeudStrike();
        api('fast-money/finish-turn').catch(() => {});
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
                        <div class="feud-vic-leaders-title">📊 Party Leaderboard</div>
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
          ${isTie ? '<button id="feud-vic-tiebreaker" type="button" class="btn-festive btn-pine">⚡ Sudden Death Tiebreaker!</button>' : ''}
          <button id="feud-vic-again" type="button" class="btn-festive btn-brass">🔄 Play Another Game</button>
          <button id="feud-vic-exit" type="button" class="btn-festive btn-cream">🎄 Back to Village</button>
        </div>
      </div>
    `;

    const tieBtn = document.getElementById('feud-vic-tiebreaker');
    if (tieBtn) tieBtn.onclick = () => api('tiebreaker').catch(() => {});
    document.getElementById('feud-vic-again').onclick = () => api('reset').catch(() => {});
    document.getElementById('feud-vic-exit').onclick = () => close();
  }

  function renderPodiumBanner() {
    const p = state.phase;
    els.podiumBanner.innerHTML = '';

    if (p === 'lobby') {
      els.podiumBanner.innerHTML = `
        <div class="feud-callout-pill is-gold">📱 Scan the QR code (top-right) on phones, OR tap 🎄 / 🎸 above to pick your teams!</div>
      `;
      return;
    }

    if (p === 'faceoff') {
      const fo = state.faceoff;
      if (fo.buzzerOpen) {
        els.podiumBanner.innerHTML = `
          <div class="feud-callout-pill is-gold">${state.suddenDeath ? '⚡ SUDDEN DEATH TIEBREAKER! Slam the Buzzer!' : '🔔 FACE-OFF! Slam the Red Buzzer on your phone!'}</div>
          <div class="feud-action-row">
            <button class="btn-festive" style="padding:7px 14px;font-size:13px" id="podium-buzz-t1">🔔 ${esc(state.teams[0].name)} Buzzed</button>
            <button class="btn-festive btn-pine" style="padding:7px 14px;font-size:13px" id="podium-buzz-t2">🔔 ${esc(state.teams[1].name)} Buzzed</button>
          </div>
        `;
        document.getElementById('podium-buzz-t1').onclick = () =>
          api('buzz', { teamId: 'team-1', playerName: state.teams[0].name, isHostOverride: true }).catch(() => {});
        document.getElementById('podium-buzz-t2').onclick = () =>
          api('buzz', { teamId: 'team-2', playerName: state.teams[1].name, isHostOverride: true }).catch(() => {});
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
        <div class="feud-action-row">
          <button id="feud-btn-play" type="button" class="btn-festive btn-pine">🔥 PLAY THE BOARD</button>
          <button id="feud-btn-pass" type="button" class="btn-festive btn-brass">🎁 PASS</button>
        </div>
      `;
      document.getElementById('feud-btn-play').onclick = () => api('play-or-pass', { decision: 'play', isHostOverride: true }).catch(() => {});
      document.getElementById('feud-btn-pass').onclick = () => api('play-or-pass', { decision: 'pass', isHostOverride: true }).catch(() => {});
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
        <div class="feud-action-row">
          ${!state.allRevealed ? '<button id="feud-btn-revall" type="button" class="btn-festive btn-cream">👀 Reveal Remaining</button>' : ''}
          <button id="feud-btn-next" type="button" class="btn-festive btn-brass">${nextLabel}</button>
        </div>
      `;
      const revBtn = document.getElementById('feud-btn-revall');
      if (revBtn) revBtn.onclick = () => api('reveal-all').catch(() => {});
      document.getElementById('feud-btn-next').onclick = () => api('next-round').catch(() => {});
      return;
    }

    if (p === 'fast-money' && state.fastMoney) {
      const fm = state.fastMoney;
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
        document.getElementById('fm-go-p1').onclick = () => api('fast-money/begin-turn', { playerNum: 1 }).catch(() => {});
        document.getElementById('fm-skip-vic').onclick = () => api('finish').catch(() => {});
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
          try {
            await api('fast-money/answer', { text: val, isHostOverride: true });
          } catch (err) {
            showCaption(`⚠️ ${err.message}`, { isAlert: true, ms: 3200 });
          }
        };
        document.getElementById('fm-tv-stop').onclick = () => api('fast-money/finish-turn').catch(() => {});
      } else if (fm.stage === 'p1-reveal' || fm.stage === 'p2-reveal') {
        els.podiumBanner.innerHTML = `
          <div class="feud-action-row">
            <button id="fm-rev-one" type="button" class="btn-festive btn-brass">✨ Reveal Next Score</button>
            <button id="fm-rev-all" type="button" class="btn-festive btn-cream">Reveal All</button>
          </div>
        `;
        document.getElementById('fm-rev-one').onclick = () => api('fast-money/reveal', { revealAll: false }).catch(() => {});
        document.getElementById('fm-rev-all').onclick = () => api('fast-money/reveal', { revealAll: true }).catch(() => {});
      } else if (fm.stage === 'p2-ready') {
        els.podiumBanner.innerHTML = `
          <div class="feud-action-row">
            <button id="fm-go-p2" type="button" class="btn-festive btn-brass">⏱️ Start ${esc(fm.player2Name)} (25s!)</button>
          </div>
        `;
        document.getElementById('fm-go-p2').onclick = () => api('fast-money/begin-turn', { playerNum: 2 }).catch(() => {});
      } else if (fm.stage === 'complete') {
        els.podiumBanner.innerHTML = `
          <div class="feud-action-row">
            <button id="fm-to-vic" type="button" class="btn-festive btn-brass">🏆 Present Holiday Trophy!</button>
          </div>
        `;
        document.getElementById('fm-to-vic').onclick = () => api('finish').catch(() => {});
      }
    } else {
      prevFmStage = null;
      prevFmActiveIndex = null;
    }
  }

  function renderDock() {
    const inRound = ['faceoff', 'play-or-pass', 'playing', 'steal'].includes(state.phase);
    const hasReadableQ = Boolean(state.currentQuestion) || (state.phase === 'fast-money' && Boolean(state.fastMoney));
    els.dockGuessForm.style.display = inRound ? 'inline-flex' : 'none';
    els.dockStrike.style.display = inRound ? 'inline-flex' : 'none';
    els.dockResetBuzz.style.display = state.phase === 'faceoff' ? 'inline-flex' : 'none';
    if (els.dockReadQ) els.dockReadQ.style.display = hasReadableQ ? 'inline-flex' : 'none';
    els.dockSkip.style.display = inRound || state.phase === 'round-end' ? 'inline-flex' : 'none';
    els.dockRevealAll.style.display = (inRound || state.phase === 'round-end') && !state.allRevealed ? 'inline-flex' : 'none';
    els.dockAiTopic.style.display = state.aiQuestionEnabled ? 'inline-flex' : 'none';
    if (els.dockLobby) els.dockLobby.style.display = state.phase !== 'lobby' ? 'inline-flex' : 'none';
    updateMusicButton();
    updateVoiceButton();
  }

  function teamName(teamId) {
    return state?.teams?.find((t) => t.id === teamId)?.name || 'Team';
  }

  function renderAll() {
    if (!state) return;
    const isActive = Boolean(state.active);
    els.theater.classList.toggle('is-active', isActive);
    els.viewport.classList.toggle('mode-feud', isActive);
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
  function onSync(feudState) {
    if (!feudState) return;
    state = feudState;
    const isActive = Boolean(state.active);
    const audio = window.HolidayAudio;

    if (isActive !== prevFeudActive) {
      prevFeudActive = isActive;
      if (isActive) {
        const track = currentFeudTrack();
        prevFeudTrack = track;
        if (audio && typeof audio.setDistrictTrack === 'function') {
          audio.setDistrictTrack(track);
        }
      } else {
        prevFeudTrack = null;
        if (audio && typeof audio.stopFeudVoice === 'function') {
          audio.stopFeudVoice();
        }
        hideCaption();
        if (ctx.restoreVillageMusic) ctx.restoreVillageMusic();
      }
    } else if (isActive) {
      const nextTrack = currentFeudTrack();
      if (nextTrack !== prevFeudTrack) {
        prevFeudTrack = nextTrack;
        if (audio && typeof audio.setDistrictTrack === 'function') {
          audio.setDistrictTrack(nextTrack);
        }
      }
    }

    renderAll();
    if (isActive) {
      handleEventEffects(state.lastEvent);
    }
  }

  function onCue(msg) {
    if (!state?.active || !msg) return;
    if (msg.cue === 'read-question') {
      readCurrentQuestion();
    } else if (msg.cue === 'applause') {
      if (window.HolidayAudio) window.HolidayAudio.playFeudApplause();
      ctx.spawnSparkles(50, 42, 32, ['#ffe291', '#fff7e8', '#8de8b0', '#ff8c7a']);
      showCaption('👏 Studio Audience Applause!', { ms: 2800 });
    } else if (msg.cue === 'speak' && msg.text) {
      speakHost(msg.text);
    }
  }

  function onReaction(msg) {
    if (!state?.active) return;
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
    if (!musicManuallyStopped && window.HolidayAudio && !window.HolidayAudio.musicPlaying) {
      window.HolidayAudio.startMusic('feud-theme');
    }
    await api('open');
  }

  async function close() {
    await api('close');
  }

  function wireControls() {
    els.dockExit.onclick = () => close().catch(() => {});
    els.dockQr.onclick = () => ctx.openQrModal('feud');
    if (els.qrBadge) els.qrBadge.onclick = () => ctx.openQrModal('feud');
    els.dockStrike.onclick = () => api('strike').catch(() => {});
    els.dockResetBuzz.onclick = () => api('reset-buzzer').catch(() => {});
    els.dockSkip.onclick = () => api('skip-question').catch(() => {});
    els.dockRevealAll.onclick = () => api('reveal-all').catch(() => {});
    els.dockLobby.onclick = () => api('reset').catch(() => {});
    if (els.dockReadQ) els.dockReadQ.onclick = () => readCurrentQuestion();
    if (els.dockMusic) {
      els.dockMusic.onclick = () => {
        if (!window.HolidayAudio) return;
        const playing = window.HolidayAudio.toggleMusic(currentFeudTrack());
        musicManuallyStopped = !playing;
        updateMusicButton(playing);
      };
    }
    if (els.dockVoice) {
      els.dockVoice.onclick = () => cycleHostVoice();
    }

    els.dockGuessForm.onsubmit = async (e) => {
      e.preventDefault();
      const text = els.dockGuessInput.value.trim();
      if (!text) return;
      els.dockGuessInput.value = '';
      try {
        await api('guess', { text, playerName: 'Stage', isHostOverride: true });
      } catch (err) {
        if (window.HolidayAudio) window.HolidayAudio.playFeudDuplicate();
        showCaption(`⚠️ ${err.message}`, { isAlert: true, ms: 3400 });
      }
    };

    // AI Custom Question Modal
    els.dockAiTopic.onclick = () => {
      document.getElementById('feud-ai-status').textContent = '';
      document.getElementById('modal-feud-ai').classList.remove('is-hidden');
      document.getElementById('input-feud-ai-topic').focus();
    };

    document.getElementById('btn-feud-ai-generate').onclick = async () => {
      const topic = document.getElementById('input-feud-ai-topic').value.trim();
      const statusEl = document.getElementById('feud-ai-status');
      const btn = document.getElementById('btn-feud-ai-generate');
      if (!topic) {
        statusEl.textContent = 'Type a topic first (e.g. "Nashville Predators" or "Our Family Road Trips")!';
        return;
      }
      btn.disabled = true;
      statusEl.textContent = '✨ Gemini is surveying 100 elves & crafting your custom board (~3s)...';
      try {
        await api('custom-question', { topic });
        document.getElementById('input-feud-ai-topic').value = '';
        document.getElementById('modal-feud-ai').classList.add('is-hidden');
      } catch (err) {
        statusEl.textContent = `⚠️ ${err.message}`;
      } finally {
        btn.disabled = false;
      }
    };

    // TV Host Keyboard Shortcuts (when not typing in an input!)
    window.addEventListener('keydown', (e) => {
      if (!state?.active) return;
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const lower = e.key.toLowerCase();
      if (e.key >= '1' && e.key <= '8' && state.currentQuestion) {
        const idx = Number(e.key) - 1;
        if (idx < state.currentQuestion.answers.length) {
          api('reveal', { answerIndex: idx }).catch(() => {});
        }
      } else if (lower === 'x') {
        api('strike').catch(() => {});
      } else if (lower === 'r' && state.phase === 'faceoff') {
        api('reset-buzzer').catch(() => {});
      } else if (lower === 'a' && state.currentQuestion) {
        api('reveal-all').catch(() => {});
      } else if (lower === 'n' && state.phase === 'round-end') {
        api('next-round').catch(() => {});
      } else if (lower === 'q') {
        readCurrentQuestion();
      } else if (lower === 'm' && window.HolidayAudio) {
        const playing = window.HolidayAudio.toggleMusic(currentFeudTrack());
        musicManuallyStopped = !playing;
        updateMusicButton(playing);
      } else if (lower === 'v') {
        cycleHostVoice();
      }
    });
  }

  function init(options) {
    ctx = { ...ctx, ...options };
    els = {
      viewport: document.getElementById('stage-viewport'),
      theater: document.getElementById('feud-theater'),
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
      dockGuessForm: document.getElementById('feud-dock-guess-form'),
      dockGuessInput: document.getElementById('feud-dock-guess-input'),
      dockStrike: document.getElementById('feud-dock-strike'),
      dockResetBuzz: document.getElementById('feud-dock-reset-buzz'),
      dockReadQ: document.getElementById('feud-dock-read-q'),
      dockSkip: document.getElementById('feud-dock-skip'),
      dockRevealAll: document.getElementById('feud-dock-reveal-all'),
      dockAiTopic: document.getElementById('feud-dock-ai-topic'),
      dockMusic: document.getElementById('feud-dock-music'),
      dockVoice: document.getElementById('feud-dock-voice'),
      dockLobby: document.getElementById('feud-dock-lobby'),
      dockQr: document.getElementById('feud-dock-qr'),
      dockExit: document.getElementById('feud-dock-exit'),
    };
    if (els.qrImg) {
      els.qrImg.src = `/api/qr?village=${encodeURIComponent(ctx.villageSlug)}&tab=feud`;
    }
    if (window.HolidayAudio && typeof window.HolidayAudio.onMusicChange === 'function') {
      window.HolidayAudio.onMusicChange((playing) => updateMusicButton(playing));
    }
    updateMusicButton();
    updateVoiceButton();
    wireControls();

    // Bulletproof 3s fallback sync while Feud is open (in case WebSocket ever hiccups during AirPlay!)
    setInterval(async () => {
      if (!state?.active) return;
      try {
        const res = await fetch(`/api/feud?village=${encodeURIComponent(ctx.villageSlug)}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (data.feud && data.feud.updatedAt !== state.updatedAt) {
          onSync(data.feud);
        }
      } catch (_) {}
    }, 3000);
  }

  function refreshCast() {
    if (!state?.active) return;
    renderCastLineup(els.castLeft, state.teams[0], state.faceoff?.buzzedTeamId === 'team-1');
    renderCastLineup(els.castRight, state.teams[1], state.faceoff?.buzzedTeamId === 'team-2');
    if (state.phase === 'lobby') renderLobbyBoard();
  }

  return { init, onSync, onCue, onReaction, refreshCast, open, close, isActive: () => Boolean(state?.active) };
})();
