// Holiday / Family Feud — Mobile Phone Controller, Live Survey Board & Effortless Host Console
// Supports 3 clean roles (Player, Game Director [No Spoilers], Live MC [Secret Cue Card]),
// in-place DOM patching so iOS/mobile keyboards never drop on sync, live compact Survey Board,
// guided phase-aware Host Cue Card, Undo, Score Adjust, two-tap destructive confirms, and smooth Fast Money!

window.HolidayFeudPhone = (function () {
  let ctx = {
    villageSlug: 'holiday-village',
    isHost: () => false,
    isFamilyGate: () => false,
    getFeudAccess: () => null,
    setFeudAccess: () => {},
    getActiveChar: () => null,
    getAllChars: () => [],
    openStudioTab: () => {},
    selectChar: () => {},
  };

  let feudState = null;
  let feudAccess = null;
  let hostSheet = null;
  let preferredAdminMode = 'director'; // Super-Admin starts spoiler-free in Director mode until choosing MC!
  let myTeamId = null;
  let statusMsg = '';
  let statusErr = false;

  // Lightweight local UI state
  let showCharPicker = false;
  let showMicChooser = false;
  let showHostTools = false;
  let showSwapTeams = false;
  let showTopicsDrawer = false;
  let showJsonImport = false;
  let customBoardsList = null;
  let customBoardTemplate = '';
  let rosterSearchQuery = '';
  let openFmOverrideKey = null; // e.g. '1:2' (playerNum:index)
  let armedConfirm = null; // { id, expiresAt }
  let armedConfirmTimer = null;
  let activeSpeechRec = null;

  // Tracking for zero-flicker DOM patching & flip animations
  let shellMounted = false;
  let lastInteractiveKey = null;
  let lastTopicsKey = null;
  let lastRevealedQuestionId = null;
  let lastRevealedSet = new Set();
  let fmClockInterval = null;
  let fmServerOffsetMs = 0;

  const PHONE_SFX = {};
  let phoneAudioCtx = null;

  const TEAM_STORAGE_KEY = () => `holiday_feud_team_${ctx.villageSlug}`;

  const REACTIONS = [
    '👏 Good Answer!',
    '😬 Oof!',
    '🔥 Steal It!',
    '☘️ Sláinte!',
    '😂 No Way!',
    '❄️ Brutal!',
  ];

  function supportsVoiceInput() {
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  function startVoiceDictation(inputId, btnEl) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return setStatus('Voice dictation is not supported on this browser — type your answer!', true);
    if (activeSpeechRec) {
      try { activeSpeechRec.stop(); } catch (_) {}
      activeSpeechRec = null;
    }
    try {
      const rec = new SR();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      activeSpeechRec = rec;
      if (btnEl) {
        btnEl.classList.add('is-listening');
        btnEl.textContent = '🔴';
      }
      setStatus('🎤 Listening — say your answer now!', false);
      rec.onresult = (ev) => {
        const spoken = ev.results?.[0]?.[0]?.transcript || '';
        const inp = document.getElementById(inputId);
        if (inp && spoken.trim()) {
          inp.value = spoken.trim();
          inp.focus();
          setStatus(`🎤 Heard "${spoken.trim()}" — tap Send!`, false);
        }
      };
      rec.onerror = (ev) => {
        if (ev?.error && ev.error !== 'aborted') {
          setStatus(`🎤 Mic didn't catch that (${ev.error}) — type or tap mic again!`, true);
        }
      };
      rec.onend = () => {
        if (activeSpeechRec === rec) activeSpeechRec = null;
        if (btnEl) {
          btnEl.classList.remove('is-listening');
          btnEl.textContent = '🎤';
        }
      };
      rec.start();
    } catch (_) {
      setStatus('🎤 Could not start microphone — type your answer instead!', true);
    }
  }

  function esc(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function playPhoneBeep(name) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!phoneAudioCtx) phoneAudioCtx = new AC();
      if (phoneAudioCtx.state === 'suspended') phoneAudioCtx.resume().catch(() => {});
      const now = phoneAudioCtx.currentTime;
      const osc = phoneAudioCtx.createOscillator();
      const gain = phoneAudioCtx.createGain();
      osc.type = name === 'feud-strike' || name === 'feud-duplicate' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(
        name === 'feud-strike' ? 140 : name === 'feud-duplicate' ? 185 : name === 'feud-buzz' ? 880 : 1046.5,
        now
      );
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
      osc.connect(gain);
      gain.connect(phoneAudioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.28);
    } catch (_) {}
  }

  function playPhoneSfx(name) {
    try {
      let base = PHONE_SFX[name];
      if (!base) {
        base = new Audio(`/assets/audio/sfx/${name}.mp3`);
        base.preload = 'auto';
        PHONE_SFX[name] = base;
      }
      const clone = base.cloneNode();
      clone.volume = 0.72;
      const p = clone.play();
      if (p && p.catch) p.catch(() => playPhoneBeep(name));
    } catch (_) {
      playPhoneBeep(name);
    }
  }

  function getActiveCharacter() {
    const ch = ctx.getActiveChar();
    if (!ch || !ch.id) return null;
    return {
      playerId: ch.id,
      charId: ch.id,
      name: ch.name,
      heroUrl: (ch.frames && ch.frames.idle) || ch.heroUrl || null,
      subjectType: ch.subjectType || 'person',
    };
  }

  function getAccess() {
    const acc = feudAccess || (typeof ctx.getFeudAccess === 'function' ? ctx.getFeudAccess() : null);
    if (acc) return acc;
    const isH = typeof ctx.isHost === 'function' ? Boolean(ctx.isHost()) : false;
    const hostDisc = Boolean(feudState?.hostControl?.active && feudState?.hostControl?.disconnected);
    return {
      isSuperAdmin: false,
      isWorldHost: isH,
      isMicHolder: false,
      hasMicClaimed: Boolean(feudState?.hostControl?.active),
      hostDisconnected: hostDisc,
      micHolderName: feudState?.hostControl?.holderName || null,
      micMode: feudState?.hostControl?.mode || null,
      canDirect: isH,
      canMc: isH,
      canReclaimMic: isH || hostDisc,
      canTakeMic: !feudState?.hostControl?.active || isH || hostDisc,
      effectiveRole: isH ? 'admin' : 'player',
    };
  }

  function getEffectiveViewMode() {
    const acc = getAccess();
    if (acc.isMicHolder) {
      return acc.micMode === 'mc' && acc.canMc ? 'mc' : 'director';
    }
    if (acc.isWorldHost && !acc.hasMicClaimed) {
      return preferredAdminMode === 'mc' && acc.canMc ? 'mc' : 'director';
    }
    return 'player';
  }

  function syncMyTeamFromState() {
    myTeamId = null;
    if (!feudState) return;
    const id = getActiveCharacter();
    if (!id) return;
    for (const t of feudState.teams || []) {
      if (t.members.some((m) => m.charId === id.charId || m.id === id.charId)) {
        myTeamId = t.id;
        return;
      }
    }
  }

  function teamName(teamId) {
    return feudState?.teams?.find((t) => t.id === teamId)?.name || 'Team';
  }

  function setStatus(msg, isErr = false) {
    statusMsg = msg || '';
    statusErr = Boolean(isErr);
    const el = document.getElementById('feud-phone-status');
    if (el) {
      el.className = statusMsg ? `status-banner is-show ${statusErr ? 'is-error' : 'is-ok'}` : 'status-banner';
      el.textContent = statusMsg;
    }
  }

  function isArmed(id) {
    return Boolean(armedConfirm && armedConfirm.id === id && Date.now() < armedConfirm.expiresAt);
  }

  function armTwoTap(id, promptMsg) {
    if (armedConfirmTimer) clearTimeout(armedConfirmTimer);
    armedConfirm = { id, expiresAt: Date.now() + 4500 };
    if (promptMsg) setStatus(promptMsg, false);
    armedConfirmTimer = setTimeout(() => {
      if (armedConfirm && armedConfirm.id === id) {
        armedConfirm = null;
        render({ forceInteractive: true });
      }
    }, 4600);
    render({ forceInteractive: true });
  }

  function clearArmed() {
    if (armedConfirmTimer) clearTimeout(armedConfirmTimer);
    armedConfirmTimer = null;
    armedConfirm = null;
  }

  async function api(path, body = {}) {
    const res = await fetch(`/api/feud/${path}?village=${encodeURIComponent(ctx.villageSlug)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ village: ctx.villageSlug, ...body }),
    });
    let data = {};
    try {
      data = await res.json();
    } catch (_) {}
    if (data.feudAccess) {
      feudAccess = data.feudAccess;
      if (ctx.setFeudAccess) ctx.setFeudAccess(data.feudAccess);
    }
    if (!res.ok) {
      if (data.feud) {
        feudState = data.feud;
        render();
      }
      throw new Error(data.error || `Action failed (${res.status})`);
    }
    if (data.feud) {
      feudState = data.feud;
      if (feudState.fastMoney?.serverNow) {
        fmServerOffsetMs = feudState.fastMoney.serverNow - Date.now();
      }
      if (getEffectiveViewMode() === 'mc' && getAccess().canMc) {
        await fetchHostSheet();
      } else {
        hostSheet = null;
      }
      render();
    }
    return data;
  }

  async function fetchHostSheet() {
    const acc = getAccess();
    if (!acc.canMc || getEffectiveViewMode() !== 'mc') {
      hostSheet = null;
      return;
    }
    try {
      const res = await fetch(`/api/feud/host-sheet?village=${encodeURIComponent(ctx.villageSlug)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) {
        hostSheet = null;
        return;
      }
      const data = await res.json();
      if (data.feudAccess) {
        feudAccess = data.feudAccess;
        if (ctx.setFeudAccess) ctx.setFeudAccess(data.feudAccess);
      }
      if (data.hostSheet) hostSheet = data.hostSheet;
    } catch (err) {
      setStatus(`Could not load MC cue card: ${err.message}`, true);
    }
  }

  function updateTabBadge() {
    const dot = document.getElementById('feud-tab-live-dot');
    if (dot) dot.classList.toggle('is-live', Boolean(feudState?.active));
    const banner = document.getElementById('feud-live-banner');
    if (banner) {
      const activeTabEl = document.querySelector('.pocket-tab.is-active');
      const onFeudTab = activeTabEl && activeTabEl.dataset.tab === 'feud';
      banner.classList.toggle('is-hidden', !feudState?.active || onFeudTab);
    }
  }

  // =========================================================================
  // LIVE SYNCHRONIZED FAST MONEY COUNTDOWN CLOCK (HOST + PLAYER PHONES)
  // =========================================================================
  function getFastMoneyRemainingSeconds() {
    const fm = feudState?.fastMoney;
    if (!fm) return 0;
    if ((fm.stage === 'p1-running' || fm.stage === 'p2-running') && fm.timerEndsAt) {
      const approxServerNow = Date.now() + fmServerOffsetMs;
      return Math.max(0, Math.ceil((fm.timerEndsAt - approxServerNow) / 1000));
    }
    if (fm.stage === 'intro') return Math.round(fm.p1Seconds || 20);
    if (fm.stage === 'p2-ready') return Math.round(fm.p2Seconds || 25);
    return 0;
  }

  function syncFastMoneyClock() {
    if (fmClockInterval) {
      clearInterval(fmClockInterval);
      fmClockInterval = null;
    }
    const fm = feudState?.fastMoney;
    if (!fm || (fm.stage !== 'p1-running' && fm.stage !== 'p2-running') || !fm.timerEndsAt) {
      return;
    }
    const update = () => {
      const rem = getFastMoneyRemainingSeconds();
      document.querySelectorAll('[data-fp-fm-clock]').forEach((el) => {
        el.textContent = String(rem).padStart(2, '0');
        el.classList.toggle('is-urgent', rem <= 5 && rem > 0);
      });
      if (rem <= 0) {
        clearInterval(fmClockInterval);
        fmClockInterval = null;
        // Pull once from server so phone immediately reflects server-authoritative expiry!
        setTimeout(() => pullLatestFeud(), 160);
      }
    };
    update();
    fmClockInterval = setInterval(update, 200);
  }

  // =========================================================================
  // GUIDED LIVE PHASE & TURN BANNER ("One Clear Next Step")
  // =========================================================================
  function getGuidedPhaseBanner() {
    if (!feudState || !feudState.active) return null;
    const p = feudState.phase;
    const [t1, t2] = feudState.teams;
    const fo = feudState.faceoff || {};

    if (p === 'lobby') {
      const ready = t1.members.length > 0 && t2.members.length > 0;
      return {
        tone: ready ? 'gold' : 'navy',
        text: ready
          ? '🎬 LOBBY READY — Tap Start Round 1 Face-Off whenever everyone is set!'
          : '🎬 LOBBY SETUP — Pick categories & assign 1+ player to each team (or tap Quick Start!)',
      };
    }
    if (p === 'faceoff') {
      if (fo.awaitingRebuttal && fo.firstTeamId) {
        const firstAns = feudState.currentQuestion?.answers?.[fo.firstRank];
        const ptsText = firstAns?.points ? ` (${firstAns.points} pts)` : '';
        return {
          tone: 'gold',
          text: `⚡ REBUTTAL: ${teamName(fo.firstTeamId)} got #${(fo.firstRank ?? 1) + 1}${ptsText} — ${teamName(fo.rebuttalTeamId)} must beat #${(fo.firstRank ?? 1) + 1}!`,
        };
      }
      if (fo.firstTeamMissed && fo.buzzedTeamId) {
        return {
          tone: 'gold',
          text: `⚡ FACE-OFF: ${teamName(fo.firstTeamId)} missed — ${teamName(fo.buzzedTeamId)} wins with ANY answer on the board!`,
        };
      }
      if (fo.buzzerOpen) {
        return {
          tone: 'navy',
          text: feudState.suddenDeath
            ? '⚡ SUDDEN DEATH FACE-OFF: Buzzers OPEN — read the question!'
            : '🔔 FACE-OFF: Buzzers OPEN — read the question!',
        };
      }
      return {
        tone: 'gold',
        text: `⚡ FACE-OFF: ${fo.buzzedPlayer?.name || teamName(fo.buzzedTeamId)} (${teamName(fo.buzzedTeamId)}) buzzed in — awaiting answer!`,
      };
    }
    if (p === 'play-or-pass') {
      return {
        tone: 'gold',
        text: `🎯 PLAY OR PASS: ${teamName(fo.winnerTeamId)} won the Face-Off — Play or Pass?`,
      };
    }
    if (p === 'playing') {
      return {
        tone: 'pine',
        text: `🔥 ${teamName(feudState.controllingTeamId).toUpperCase()} PLAYING — ${feudState.strikes}/3 strikes, ${feudState.roundPot} pts in bank`,
      };
    }
    if (p === 'steal') {
      return {
        tone: 'steal',
        text: `🚨 STEAL ATTEMPT: ${teamName(feudState.stealingTeamId)} gets ONE guess for ${feudState.roundPot} pts!`,
      };
    }
    if (p === 'round-end') {
      return {
        tone: 'gold',
        text: `🏁 ROUND COMPLETE — ${feudState.allRevealed ? 'tap Next Round' : 'tap Reveal Remaining or Next Round'}`,
      };
    }
    if (p === 'fast-money' && feudState.fastMoney) {
      const fm = feudState.fastMoney;
      if (fm.stage === 'intro') {
        return { tone: 'gold', text: `⚡ FAST MONEY: Pick Player 1 & Player 2 for ${fm.teamName}, then start the 20s clock!` };
      }
      if (fm.stage === 'p1-running') {
        return { tone: 'steal', text: `⏱️ ${fm.player1Name.toUpperCase()} ON THE CLOCK — Q${fm.activeIndex + 1}/5!` };
      }
      if (fm.stage === 'p1-reveal') {
        return { tone: 'gold', text: `✨ REVEAL ${fm.player1Name}'s points (tap Pts to override any score)` };
      }
      if (fm.stage === 'p2-ready') {
        return { tone: 'gold', text: `🎯 ${fm.player2Name} needs ${Math.max(0, 200 - fm.p1Score)} more pts — start 25s clock!` };
      }
      if (fm.stage === 'p2-running') {
        return { tone: 'steal', text: `⏱️ ${fm.player2Name.toUpperCase()} ON THE CLOCK — Q${fm.activeIndex + 1}/5 (no repeats!)` };
      }
      if (fm.stage === 'p2-reveal') {
        return { tone: 'gold', text: `✨ REVEAL ${fm.player2Name}'s points — ${fm.totalScore}/200 so far!` };
      }
      return { tone: 'pine', text: `🏆 FAST MONEY COMPLETE (${fm.totalScore}/200) — present the Trophy!` };
    }
    if (p === 'victory') {
      const isTie = t1.score === t2.score;
      const win = t1.score >= t2.score ? t1 : t2;
      return {
        tone: 'gold',
        text: isTie
          ? `🤝 TIE GAME (${t1.score}–${t2.score}) — Sudden Death Tiebreaker or Play Again!`
          : `🏆 ${win.name.toUpperCase()} WINS ${t1.score}–${t2.score}!`,
      };
    }
    return null;
  }

  // =========================================================================
  // REGION 1: HEADER + HOST MIC BAR + SCOREBOARD + PHASE BANNER + LIVE BOARD
  // =========================================================================
  function renderHeaderRegion() {
    const el = document.getElementById('fp-header-region');
    if (!el) return;
    const title = feudState?.brandingTitle || 'Holiday Feud';
    const sub = feudState?.active
      ? feudState.hostControl?.active
        ? `📡 LIVE • Hosted by ${feudState.hostControl.holderName} (${feudState.hostControl.mode === 'mc' ? 'Live MC' : 'Director'})`
        : feudState.aiJudgeEnabled
          ? '📡 LIVE • Smart Auto-Judge Mode'
          : '📡 LIVE • Auto-Judge Mode'
      : `${feudState?.brandingSubtitle || 'Holiday Game Show'} • Play on Phones or TV`;

    el.innerHTML = `
      <div class="feud-phone-top" style="display:flex;align-items:center;justify-content:space-between;gap:8px">
        <div style="min-width:0;flex:1">
          <strong id="fp-feud-heading" tabindex="-1" style="font-family:var(--font-display);font-size:18px;color:var(--holly-red-dark);display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;outline:none">
            🎯 ${esc(title)}
          </strong>
          <div style="font-size:11.5px;color:var(--ink-soft);font-weight:700">${esc(sub)}</div>
        </div>
        <button id="fp-leave-to-village" type="button" class="fp-mini-btn" style="flex-shrink:0;white-space:nowrap" title="Step back to the village on this phone without ending anyone's game">
          ← Village
        </button>
      </div>
    `;
    const leaveBtn = document.getElementById('fp-leave-to-village');
    if (leaveBtn) {
      leaveBtn.onclick = () => {
        if (typeof ctx.leaveFeudToVillage === 'function') {
          ctx.leaveFeudToVillage();
        } else {
          window.location.href = `/v/${encodeURIComponent(ctx.villageSlug)}?view=village`;
        }
      };
    }
  }

  function renderMicBarRegion() {
    const el = document.getElementById('fp-micbar-region');
    if (!el) return;
    const acc = getAccess();
    const mode = getEffectiveViewMode();
    const hc = feudState?.hostControl || {};
    const hostDropped = Boolean(hc.active && (hc.disconnected || acc.hostDisconnected));
    let html = '';

    if (acc.isMicHolder || (acc.isWorldHost && !acc.hasMicClaimed)) {
      const isMc = mode === 'mc';
      const switchArmed = isArmed('switch-to-mc');
      html = `
        <div class="fp-mic-bar is-mine">
          <div class="fp-mic-row">
            <span class="fp-role-pill ${isMc ? 'is-mc' : 'is-director'}">
              ${isMc ? '🎤 Live MC (Cue Card)' : '🎮 Game Director (No Spoilers)'}
            </span>
            <div class="fp-mic-btns">
              ${
                isMc
                  ? `<button id="fp-mode-director" type="button" class="fp-mini-btn">🎮 Play Along</button>`
                  : `<button id="fp-mode-mc" type="button" class="fp-mini-btn${switchArmed ? ' is-danger' : ''}">${switchArmed ? '⚠️ Confirm Spoilers + Bench' : '🎤 Secret Cue Card'}</button>`
              }
              ${
                acc.isMicHolder
                  ? `<button id="fp-release-mic" type="button" class="fp-mini-btn">Pass Mic</button>`
                  : ''
              }
            </div>
          </div>
          ${
            switchArmed
              ? `<div class="fp-mic-warn">Switching to Live MC Mode reveals hidden answers and benches you from playing on a team. Tap again to confirm!</div>`
              : ''
          }
        </div>
      `;
    } else if (hc.active) {
      html = `
        <div class="fp-mic-bar">
          <div class="fp-mic-row">
            <span style="font-size:12px;font-weight:800;color:var(--ink-brown)">
              ${
                hostDropped
                  ? `⚠️ Host <strong>${esc(hc.holderName || 'Family Host')}</strong> disconnected`
                  : `${hc.mode === 'mc' ? '🎤' : '🎮'} Host: <strong>${esc(hc.holderName || 'Family Host')}</strong>`
              }
            </span>
            ${
              hostDropped
                ? `<button id="fp-reclaim-mic" type="button" class="fp-mini-btn is-gold">🎤 Take Over Host Mic</button>`
                : acc.canReclaimMic
                  ? `<button id="fp-reclaim-mic" type="button" class="fp-mini-btn is-gold">👑 Reclaim Mic</button>`
                  : `<span style="font-size:11px;font-weight:700;color:var(--pine-dark)">Player View</span>`
            }
          </div>
          ${
            hostDropped
              ? `<div class="fp-mic-warn">The host phone went offline — tap Take Over Host Mic to keep the game rolling without losing scores or teams!</div>`
              : ''
          }
        </div>
      `;
    } else {
      html = `
        <div class="fp-mic-bar">
          <div class="fp-mic-row">
            <span style="font-size:12px;font-weight:700;color:var(--ink-soft)">No Host Mic active • Anyone can host!</span>
            <button id="fp-open-mic-chooser" type="button" class="fp-mini-btn is-gold">
              ${showMicChooser ? 'Close ✕' : '🎤 Take Host Mic'}
            </button>
          </div>
          ${
            showMicChooser
              ? `<div class="fp-mic-chooser">
                   <button id="fp-claim-director" type="button" class="fp-mic-choice">
                     <strong>🎮 Game Director (No Spoilers — Play Along!)</strong>
                     <small>Control categories, teams, Quick Start, Next Round, Undo &amp; Score Fix without seeing hidden answers.</small>
                   </button>
                   <button id="fp-claim-mc" type="button" class="fp-mic-choice is-mc">
                     <strong>🎤 Live MC Mode (Secret Cue Card — Not Playing)</strong>
                     <small>See all hidden answers, host quips &amp; 1-tap Flip/Strike. Auto-benches you from teams so there are zero spoilers.</small>
                   </button>
                 </div>`
              : ''
          }
        </div>
      `;
    }

    el.innerHTML = html;

    const openChooser = document.getElementById('fp-open-mic-chooser');
    if (openChooser) {
      openChooser.onclick = () => {
        showMicChooser = !showMicChooser;
        renderMicBarRegion();
      };
    }
    const claimDir = document.getElementById('fp-claim-director');
    if (claimDir) {
      claimDir.onclick = async () => {
        const id = getActiveCharacter();
        showMicChooser = false;
        try {
          await api('take-mic', { mode: 'director', charId: id?.charId || null, playerName: id?.name || null });
          setStatus('🎮 You have the Host Mic in Game Director Mode (No Spoilers — Play Along!)', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const claimMc = document.getElementById('fp-claim-mc');
    if (claimMc) {
      claimMc.onclick = async () => {
        const id = getActiveCharacter();
        showMicChooser = false;
        try {
          const res = await api('take-mic', { mode: 'mc', charId: id?.charId || null, playerName: id?.name || null });
          setStatus(
            res.benchedFromTeam
              ? '🎤 Live MC Mode active! You were auto-benched from your team to prevent spoilers.'
              : '🎤 Live MC Mode active! Keep your secret cue card hidden from players!',
            false
          );
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const toDir = document.getElementById('fp-mode-director');
    if (toDir) {
      toDir.onclick = async () => {
        clearArmed();
        preferredAdminMode = 'director';
        hostSheet = null;
        const id = getActiveCharacter();
        try {
          await api('set-host-mode', { mode: 'director', charId: id?.charId || null, playerName: id?.name || null });
          setStatus('🎮 Switched to Game Director Mode (No Spoilers — you can join a team & play!)', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const toMc = document.getElementById('fp-mode-mc');
    if (toMc) {
      toMc.onclick = async () => {
        if (!isArmed('switch-to-mc')) {
          armTwoTap('switch-to-mc', '⚠️ Switching to MC Mode shows hidden answers & benches you from playing. Tap again to confirm!');
          return;
        }
        clearArmed();
        preferredAdminMode = 'mc';
        const id = getActiveCharacter();
        try {
          const res = await api('set-host-mode', { mode: 'mc', charId: id?.charId || null, playerName: id?.name || null });
          setStatus(
            res.benchedFromTeam
              ? '🎤 Live MC Mode ON! Auto-benched from your team to keep it fair.'
              : '🎤 Live MC Mode ON! Secret cue card loaded below.',
            false
          );
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const relBtn = document.getElementById('fp-release-mic');
    if (relBtn) {
      relBtn.onclick = async () => {
        clearArmed();
        hostSheet = null;
        try {
          await api('release-mic');
          setStatus('🎤 Mic passed! Any family member can tap Take Host Mic now.', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const reclaimBtn = document.getElementById('fp-reclaim-mic');
    if (reclaimBtn) {
      reclaimBtn.onclick = async () => {
        const id = getActiveCharacter();
        try {
          const res = await api('take-mic', {
            mode: 'director',
            charId: id?.charId || null,
            playerName: id?.name || 'Family Host',
            force: Boolean(acc.isWorldHost),
          });
          setStatus(
            res.recoveredFromDisconnect
              ? '🎤 Host Mic recovered (previous host disconnected) in Director Mode (No Spoilers).'
              : '👑 Host Mic reclaimed in Director Mode (No Spoilers).',
            false
          );
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
  }

  function renderScoreboardRegion() {
    const el = document.getElementById('fp-scoreboard-region');
    if (!el || !feudState) return;
    const [t1, t2] = feudState.teams;
    const activeTeamId =
      feudState.phase === 'playing'
        ? feudState.controllingTeamId
        : feudState.phase === 'steal'
          ? feudState.stealingTeamId
          : feudState.phase === 'faceoff'
            ? feudState.faceoff?.buzzedTeamId
            : feudState.phase === 'play-or-pass'
              ? feudState.faceoff?.winnerTeamId
              : null;

    const potLabel =
      feudState.phase === 'fast-money'
        ? 'FAST $'
        : feudState.suddenDeath
          ? '3X TIE'
          : feudState.roundNumber
            ? `RD ${feudState.roundNumber}${feudState.multiplier > 1 ? ` • ${feudState.multiplier}X` : ''}`
            : 'LOBBY';
    const potNum = feudState.phase === 'fast-money' ? feudState.fastMoney?.totalScore || 0 : feudState.roundPot || 0;

    el.innerHTML = `
      <div class="fp-scoreboard">
        <div class="fp-score-box team-1${activeTeamId === t1.id ? ' is-active' : ''}">
          <span class="fp-score-name">${t1.emoji} ${esc(t1.name)}</span>
          <strong class="fp-score-num">${t1.score}</strong>
        </div>
        <div class="fp-pot-chip">
          <small>${esc(potLabel)}</small>
          <strong>${potNum}</strong>
        </div>
        <div class="fp-score-box team-2${activeTeamId === t2.id ? ' is-active' : ''}">
          <span class="fp-score-name">${t2.emoji} ${esc(t2.name)}</span>
          <strong class="fp-score-num">${t2.score}</strong>
        </div>
      </div>
    `;
  }

  function renderPhaseBannerRegion() {
    const el = document.getElementById('fp-phasebanner-region');
    if (!el) return;
    const mode = getEffectiveViewMode();
    if (!feudState?.active) {
      el.innerHTML = '';
      return;
    }
    const banner = getGuidedPhaseBanner();
    if (!banner) {
      el.innerHTML = '';
      return;
    }
    // Sticky guidance banner for Hosts (Director & MC), plus crisp status ribbon for Players during active rounds
    if (mode === 'player' && feudState.phase === 'lobby') {
      el.innerHTML = '';
      return;
    }
    el.innerHTML = `
      <div class="fp-phase-banner is-${banner.tone}${mode !== 'player' ? ' is-sticky' : ''}" role="status">
        ${esc(banner.text)}
      </div>
    `;
  }

  // LIVE COMPACT SURVEY BOARD ON EVERY PLAYER (& DIRECTOR) PHONE!
  function renderBoardRegion() {
    const el = document.getElementById('fp-board-region');
    if (!el) return;
    const mode = getEffectiveViewMode();
    // MC mode renders its own interactive Secret Cue Card below, so skip duplicate board in MC mode
    if (!feudState?.active || !feudState.currentQuestion || mode === 'mc') {
      el.innerHTML = '';
      lastRevealedQuestionId = null;
      lastRevealedSet = new Set();
      return;
    }

    const q = feudState.currentQuestion;
    const answers = q.answers || [];
    const fo = feudState.faceoff || {};
    const sameQ = lastRevealedQuestionId === q.id;
    const newlyRevealed = new Set();
    const curRevealed = new Set();
    for (const a of answers) {
      if (a.revealed) {
        curRevealed.add(a.index);
        if (sameQ && !lastRevealedSet.has(a.index)) {
          newlyRevealed.add(a.index);
        }
      }
    }
    lastRevealedQuestionId = q.id;
    lastRevealedSet = curRevealed;

    const remainingCount = answers.filter((a) => !a.revealed).length;
    const rebuttalNote =
      feudState.phase === 'faceoff' && fo.awaitingRebuttal && fo.firstRank !== null && fo.firstRank !== undefined
        ? `<div class="fp-rebuttal-pill">⚡ Beat <strong>#${fo.firstRank + 1}</strong> to win the Face-Off! (${esc(teamName(fo.rebuttalTeamId))}'s shot)</div>`
        : feudState.phase === 'faceoff' && fo.firstTeamMissed && fo.buzzedTeamId
          ? `<div class="fp-rebuttal-pill">⚡ ANY answer on the board wins for <strong>${esc(teamName(fo.buzzedTeamId))}</strong>!</div>`
          : '';

    el.innerHTML = `
      <div class="fp-survey-board" id="fp-live-survey-board" aria-label="Live Survey Board">
        <div class="fp-survey-head">
          <span class="fp-q-cat">${q.categoryMeta?.emoji || '🎯'} ${esc(q.categoryMeta?.name || 'Survey')} • ${
            feudState.suddenDeath
              ? 'SUDDEN DEATH 3X'
              : feudState.multiplier > 1
                ? `RD ${feudState.roundNumber} • ${feudState.multiplier}X`
                : `RD ${feudState.roundNumber}/${feudState.totalRounds}`
          }</span>
          <span class="fp-survey-pot">Pot: ${feudState.roundPot || 0}</span>
        </div>
        <div class="fp-q-prompt">${esc(q.prompt)}</div>
        ${rebuttalNote}
        <div class="fp-board-grid">
          ${answers
            .map(
              (a) => `
            <div class="fp-board-tile${a.revealed ? ' is-revealed' : ''}${newlyRevealed.has(a.index) ? ' is-just-revealed' : ''}" data-fp-slot="${a.index}">
              ${
                a.revealed
                  ? `<span class="fp-tile-rank">#${a.index + 1}</span>
                     <span class="fp-tile-label">${esc(a.text)}</span>
                     <span class="fp-tile-score">${a.points}</span>`
                  : `<span class="fp-tile-hidden-num">${a.index + 1}</span>`
              }
            </div>`
            )
            .join('')}
        </div>
        <div class="fp-survey-foot">
          <div class="fp-mini-strikes" aria-label="Strikes ${feudState.strikes} of 3">
            ${[1, 2, 3].map((n) => `<span class="fp-x${feudState.strikes >= n ? ' is-lit' : ''}">✕</span>`).join('')}
          </div>
          <span class="fp-survey-left">${remainingCount} ${remainingCount === 1 ? 'answer' : 'answers'} left</span>
        </div>
      </div>
    `;
  }

  function renderStatsRegion() {
    const el = document.getElementById('fp-stats-region');
    if (!el) return;
    const lb = feudState?.leaderboard;
    if (!lb || (!lb.players?.length && !lb.teams?.length && !lb.gamesPlayed)) {
      el.innerHTML = '';
      return;
    }

    let html = `<div class="fp-card">`;
    html += `
      <div class="fp-row-between" style="margin-bottom:8px">
        <strong style="font-size:13.5px;color:var(--holly-red-dark)">🏆 Family Feud Hall of Fame</strong>
        <span style="font-size:11px;font-weight:800;color:var(--pine-dark)">${lb.gamesPlayed || 0} ${lb.gamesPlayed === 1 ? 'game' : 'games'}</span>
      </div>
    `;
    if (lb.players?.length) {
      html += `<div class="fp-lb-list" style="margin-bottom:${lb.teams?.length ? '10px' : '0'}">`;
      lb.players.slice(0, 5).forEach((p, idx) => {
        const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
        html += `
          <div class="fp-lb-row">
            <div class="fp-lb-left">
              <span style="font-weight:900;width:22px;text-align:center">${medal}</span>
              ${p.heroUrl ? `<img class="fp-lb-avatar" src="${esc(p.heroUrl)}" alt="${esc(p.name)}" />` : ''}
              <div style="min-width:0">
                <div style="font-weight:800;color:var(--ink-brown);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.name)}</div>
                <div class="fp-lb-meta">
                  ${p.gamesWon || 0}W • ${p.answersHit || 0} hits • ${p.buzzesWon || 0} buzz${p.steals ? ` • ${p.steals} steal` : ''}${p.fastMoneyBest ? ` • ⚡${p.fastMoneyBest}` : ''}
                </div>
              </div>
            </div>
            <span class="fp-lb-pts">${p.pointsContributed || 0} pts</span>
          </div>
        `;
      });
      html += `</div>`;
    }
    if (lb.teams?.length) {
      html += `<div style="font-size:11.5px;font-weight:800;color:var(--pine-dark);margin-bottom:5px">Team Records</div>`;
      html += `<div class="fp-lb-list">`;
      lb.teams.slice(0, 4).forEach((t) => {
        const losses = Math.max(0, (t.gamesPlayed || 0) - (t.wins || 0));
        html += `
          <div class="fp-lb-row">
            <span style="font-weight:800">${t.emoji || '🎯'} ${esc(t.name)}</span>
            <span style="font-size:11.5px;font-weight:800;color:var(--pine-dark)">${t.wins || 0}W-${losses}L • Best ${t.bestScore || 0}</span>
          </div>
        `;
      });
      html += `</div>`;
    }
    html += `</div>`;
    el.innerHTML = html;
  }

  async function fetchCustomBoards({ forceRender = false } = {}) {
    if (!getAccess().canDirect) return;
    try {
      const res = await fetch(`/api/feud/custom-boards?village=${encodeURIComponent(ctx.villageSlug)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      customBoardsList = {
        mainQuestions: Array.isArray(data.mainQuestions) ? data.mainQuestions : [],
        fastMoney: Array.isArray(data.fastMoney) ? data.fastMoney : [],
      };
      if (data.template) customBoardTemplate = data.template;
      const hasDraftJson = Boolean(document.getElementById('fh-import-json')?.value?.trim());
      if (forceRender || (!hasFocusedInputInTopics() && !hasDraftJson)) {
        renderTopicsRegion({ force: true });
      }
    } catch (_) {}
  }

  function hasFocusedInputInTopics() {
    const container = document.getElementById('fp-topics-region');
    const active = document.activeElement;
    if (!container || !active) return false;
    const tag = active.tagName;
    return (tag === 'INPUT' || tag === 'TEXTAREA') && container.contains(active);
  }

  function renderTopicsRegion({ force = false } = {}) {
    const el = document.getElementById('fp-topics-region');
    if (!el || !feudState) return;
    if (!force && (hasFocusedInputInTopics() || Boolean(document.getElementById('fh-import-json')?.value?.trim()))) return;

    const acc = getAccess();
    const canDirect = Boolean(acc.canDirect);
    const topics = Array.isArray(feudState.topicRequests) ? feudState.topicRequests : [];
    const customMainCount = feudState.customBoardsCount?.main || 0;
    const customFmCount = feudState.customBoardsCount?.fastMoney || 0;
    const queuedPrompt = feudState.queuedBoardPrompt || '';
    const inActiveRound = ['faceoff', 'play-or-pass', 'playing', 'steal', 'round-end'].includes(feudState.phase);

    const nextKey = JSON.stringify({
      open: showTopicsDrawer,
      jsonOpen: showJsonImport,
      canDirect,
      inActiveRound,
      queuedPrompt,
      customMainCount,
      customFmCount,
      customLoadedLen: customBoardsList?.mainQuestions?.length ?? -1,
      topics: topics.map((t) => [t.id, t.votes, t.status, (t.matches || []).map((m) => m.id)]),
    });
    if (!force && nextKey === lastTopicsKey) return;
    lastTopicsKey = nextKey;

    if (showTopicsDrawer && showJsonImport && canDirect && customBoardsList === null) {
      fetchCustomBoards();
    }

    const totalCustom = customMainCount + customFmCount;
    let html = `
      <div class="fp-card fp-topics-card">
        <button id="fp-toggle-topics" type="button" class="fp-topics-toggle">
          <span>💡 Family Topic Requests${topics.length ? ` (${topics.length})` : ''}</span>
          <span class="fp-topics-badges">
            ${queuedPrompt ? '<span class="fp-topic-pill is-gold">📋 Up Next</span>' : ''}
            ${canDirect && totalCustom ? `<span class="fp-topic-pill">✨ ${totalCustom} Custom</span>` : ''}
            <span>${showTopicsDrawer ? '▾' : '▸'}</span>
          </span>
        </button>
    `;

    if (showTopicsDrawer) {
      html += `<div class="fp-topics-body">`;
      if (queuedPrompt) {
        html += `
          <div class="fp-queued-banner">
            <strong>📋 Queued Next Round:</strong> ${esc(queuedPrompt)}
          </div>
        `;
      }
      html += `
        <form id="fp-topic-form" class="fp-guess-row" style="margin-bottom:9px">
          <input id="fp-topic-input" class="field-input" maxlength="80" placeholder="Request a topic (e.g. Olympics, Road Trips, Harry Potter)..." autocomplete="off" />
          <button type="submit" class="btn-festive btn-brass" style="padding:8px 12px;font-size:12.5px">Suggest 💡</button>
        </form>
      `;

      if (topics.length) {
        html += `<div class="fp-topic-list">`;
        topics.forEach((r) => {
          const matches = Array.isArray(r.matches) ? r.matches : [];
          html += `
            <div class="fp-topic-item${r.status === 'queued' ? ' is-queued' : ''}">
              <div class="fp-row-between">
                <div style="min-width:0">
                  <div class="fp-topic-title">
                    ${esc(r.topic)}
                    ${r.status === 'queued' ? '<span class="fp-topic-pill is-gold">📋 Queued</span>' : ''}
                  </div>
                  <div class="fp-topic-meta">Suggested by ${esc(r.requestedBy || 'Family')}</div>
                </div>
                <div style="display:flex;align-items:center;gap:5px;flex-shrink:0">
                  <button type="button" class="fp-mini-btn" data-topic-vote="${esc(r.id)}" title="Upvote this topic">👍 ${r.votes || 1}</button>
                  ${canDirect ? `<button type="button" class="fp-mini-btn" data-topic-dismiss="${esc(r.id)}" title="Dismiss topic">✕</button>` : ''}
                </div>
              </div>
              ${
                canDirect
                  ? matches.length
                    ? `<div class="fp-topic-matches">
                         ${matches
                           .map(
                             (m) => `
                           <div class="fp-topic-match-row">
                             <span class="fp-topic-match-prompt">🎯 ${esc(m.prompt)}</span>
                             <span class="fp-topic-match-btns">
                               <button type="button" class="fp-mini-btn is-gold" data-queue-board="${esc(m.id)}" data-queue-req="${esc(r.id)}">📋 Queue Next</button>
                               ${inActiveRound ? `<button type="button" class="fp-mini-btn" data-queue-board="${esc(m.id)}" data-queue-req="${esc(r.id)}" data-play-now="1">▶ Now</button>` : ''}
                             </span>
                           </div>`
                           )
                           .join('')}
                         ${
                           feudState.aiQuestionEnabled
                             ? `<div style="margin-top:4px;display:flex;gap:5px;flex-wrap:wrap">
                                  <button type="button" class="fp-mini-btn is-gold" data-ai-forge-topic="${esc(r.topic)}" data-ai-forge-req="${esc(r.id)}" data-ai-forge-mode="queue">✨ Create &amp; Queue</button>
                                  ${inActiveRound ? `<button type="button" class="fp-mini-btn" data-ai-forge-topic="${esc(r.topic)}" data-ai-forge-req="${esc(r.id)}" data-ai-forge-mode="play-now">✨ Create &amp; Play Now</button>` : ''}
                                </div>`
                             : ''
                         }
                       </div>`
                    : feudState.aiQuestionEnabled
                      ? `<div class="fp-topic-nomatch" style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap">
                           <span>No built-in board yet — let Santa’s workshop create one live!</span>
                           <span style="display:flex;gap:4px">
                             <button type="button" class="fp-mini-btn is-gold" data-ai-forge-topic="${esc(r.topic)}" data-ai-forge-req="${esc(r.id)}" data-ai-forge-mode="queue">✨ Create &amp; Queue</button>
                             ${inActiveRound ? `<button type="button" class="fp-mini-btn" data-ai-forge-topic="${esc(r.topic)}" data-ai-forge-req="${esc(r.id)}" data-ai-forge-mode="play-now">▶ Now</button>` : ''}
                           </span>
                         </div>`
                      : `<div class="fp-topic-nomatch">No built-in board matches yet — paste a custom board below!</div>`
                  : ''
              }
            </div>
          `;
        });
        html += `</div>`;
      } else {
        html += `<div style="font-size:12px;color:var(--ink-soft);margin-bottom:8px">No topic requests yet! Anyone in the family can suggest &amp; upvote ideas for upcoming rounds.</div>`;
      }

      if (canDirect && feudState.aiQuestionEnabled) {
        html += `
          <form id="fh-ai-forge-form" style="margin:8px 0;padding:9px;border-radius:11px;background:rgba(246,196,83,0.12);border:1.5px solid rgba(201,150,43,0.45)">
            <div style="font-size:11.5px;font-weight:800;color:var(--pine-dark);margin-bottom:5px">✨ Custom Survey Board Maker (Auto-Saved Forever)</div>
            <div class="fp-guess-row">
              <input id="fh-ai-forge-input" class="field-input" maxlength="100" placeholder="Any holiday topic (e.g. Snow Day Traditions, Holiday Movies)..." autocomplete="off" />
              <button id="fh-ai-forge-btn" type="submit" class="btn-festive btn-brass" style="padding:8px 11px;font-size:12px">✨ Create</button>
            </div>
          </form>
        `;
      }

      if (canDirect) {
        html += `
          <div class="fp-json-section">
            <button id="fh-toggle-json-import" type="button" class="fp-mini-btn fp-json-toggle">
              <span>📥 Custom JSON Boards (Grok / ChatGPT)</span>
              <span>${showJsonImport ? '▾' : '▸'}</span>
            </button>
        `;
        if (showJsonImport) {
          const importedMain = customBoardsList?.mainQuestions || [];
          const importedFm = customBoardsList?.fastMoney || [];
          html += `
            <div class="fp-json-box">
              <div style="font-size:11.5px;color:var(--ink-soft);line-height:1.35;margin-bottom:6px">
                Paste 1 board, an array, or <code>{ mainQuestions, fastMoney }</code> JSON. Weights auto-balance to 100 and stay saved for your family world!
              </div>
              <div style="display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap">
                <button id="fh-copy-template" type="button" class="fp-mini-btn is-gold">📋 Copy JSON Format for Grok</button>
              </div>
              <textarea id="fh-import-json" class="field-input fp-json-textarea" rows="5" placeholder='Paste JSON here — tap "Copy JSON Format for Grok" for the exact schema...'></textarea>
              <button id="fh-import-submit" type="button" class="btn-festive btn-pine" style="width:100%;padding:9px;font-size:13px;margin-top:6px">
                📥 Import Custom Boards
              </button>
              ${
                importedMain.length || importedFm.length
                  ? `<div class="fp-custom-list">
                       <div style="font-size:11px;font-weight:800;color:var(--pine-dark);margin-bottom:4px">
                         Saved Family Custom Boards (${importedMain.length} main${importedFm.length ? `, ${importedFm.length} Fast Money` : ''}):
                       </div>
                       ${importedMain
                         .map(
                           (b) => `
                         <div class="fp-topic-match-row">
                           <span class="fp-topic-match-prompt">✨ ${esc(b.prompt)}</span>
                           <span class="fp-topic-match-btns">
                             <button type="button" class="fp-mini-btn is-gold" data-queue-board="${esc(b.id)}">📋 Queue</button>
                             <button type="button" class="fp-mini-btn" data-del-custom-board="${esc(b.id)}" title="Delete board">🗑️</button>
                           </span>
                         </div>`
                         )
                         .join('')}
                     </div>`
                  : ''
              }
            </div>
          `;
        }
        html += `</div>`;
      }

      html += `</div>`;
    }

    html += `</div>`;
    el.innerHTML = html;
    wireTopicsEvents();
  }

  function wireTopicsEvents() {
    const scope = document.getElementById('fp-topics-region');
    if (!scope) return;

    const toggleBtn = document.getElementById('fp-toggle-topics');
    if (toggleBtn) {
      toggleBtn.onclick = () => {
        showTopicsDrawer = !showTopicsDrawer;
        renderTopicsRegion({ force: true });
      };
    }

    const topicForm = document.getElementById('fp-topic-form');
    if (topicForm) {
      topicForm.onsubmit = async (e) => {
        e.preventDefault();
        const inp = document.getElementById('fp-topic-input');
        const topic = inp?.value.trim();
        if (!topic) return;
        const id = getActiveCharacter();
        inp.value = '';
        inp.blur();
        try {
          const res = await api('topics/request', {
            topic,
            charId: id?.charId || null,
            playerName: id?.name || 'Family',
          });
          setStatus(res.deduplicated ? `👍 Upvoted existing topic "${topic}"!` : `💡 Topic requested: "${topic}"!`, false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }

    scope.querySelectorAll('[data-topic-vote]').forEach((btn) => {
      btn.onclick = () => {
        const id = getActiveCharacter();
        api('topics/vote', { requestId: btn.dataset.topicVote, charId: id?.charId || null })
          .then(() => setStatus('👍 Topic vote updated!', false))
          .catch((e) => setStatus(e.message, true));
      };
    });

    scope.querySelectorAll('[data-topic-dismiss]').forEach((btn) => {
      btn.onclick = () =>
        api('topics/dismiss', { requestId: btn.dataset.topicDismiss })
          .then(() => setStatus('Dismissed topic request.', false))
          .catch((e) => setStatus(e.message, true));
    });

    scope.querySelectorAll('[data-queue-board]').forEach((btn) => {
      btn.onclick = async () => {
        const boardId = btn.dataset.queueBoard;
        const requestId = btn.dataset.queueReq || null;
        const playNow = btn.dataset.playNow === '1';
        try {
          await api('queue-board', { boardId, requestId, playNow });
          setStatus(playNow ? '🎯 Switched live board to requested topic!' : '📋 Queued board for the next round!', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    });

    scope.querySelectorAll('[data-ai-forge-topic]').forEach((btn) => {
      btn.onclick = async () => {
        const topic = btn.dataset.aiForgeTopic;
        const topicRequestId = btn.dataset.aiForgeReq || null;
        const mode = btn.dataset.aiForgeMode === 'play-now' ? 'play-now' : 'queue';
        btn.disabled = true;
        setStatus(`✨ Crafting a custom family board for "${topic}"...`, false);
        try {
          const res = await api('custom-question', { topic, mode, topicRequestId });
          setStatus(
            res.queued
              ? `✨ Custom family board queued for next round (saved forever!): "${res.question?.prompt || topic}"`
              : `✨ Live custom family board loaded (saved forever!): "${res.question?.prompt || topic}"`,
            false
          );
          if (showJsonImport) fetchCustomBoards();
        } catch (err) {
          setStatus(err.message, true);
        } finally {
          btn.disabled = false;
        }
      };
    });

    const aiForgeForm = document.getElementById('fh-ai-forge-form');
    if (aiForgeForm) {
      aiForgeForm.onsubmit = async (e) => {
        e.preventDefault();
        const inp = document.getElementById('fh-ai-forge-input');
        const btn = document.getElementById('fh-ai-forge-btn');
        const topic = inp?.value.trim();
        if (!topic) return setStatus('Type a custom family topic first!', true);
        if (btn) btn.disabled = true;
        setStatus(`✨ Crafting a custom family board for "${topic}"...`, false);
        try {
          const mode = feudState?.phase && ['playing', 'steal', 'fast-money'].includes(feudState.phase) ? 'queue' : 'play-now';
          const res = await api('custom-question', { topic, mode });
          if (inp) {
            inp.value = '';
            inp.blur();
          }
          setStatus(
            res.queued
              ? `✨ Custom family board queued for next round: "${res.question?.prompt || topic}"`
              : `✨ Live custom family board ready: "${res.question?.prompt || topic}"`,
            false
          );
          if (showJsonImport) fetchCustomBoards();
        } catch (err) {
          setStatus(err.message, true);
        } finally {
          if (btn) btn.disabled = false;
        }
      };
    }

    const toggleJson = document.getElementById('fh-toggle-json-import');
    if (toggleJson) {
      toggleJson.onclick = () => {
        showJsonImport = !showJsonImport;
        renderTopicsRegion({ force: true });
        if (showJsonImport) fetchCustomBoards();
      };
    }

    const copyTpl = document.getElementById('fh-copy-template');
    if (copyTpl) {
      copyTpl.onclick = async () => {
        if (!customBoardTemplate) await fetchCustomBoards();
        const tpl =
          customBoardTemplate ||
          JSON.stringify(
            {
              mainQuestions: [
                {
                  category: 'christmas',
                  prompt: 'Name something...',
                  hostQuip: 'Optional cheerful host quip',
                  tags: ['family', 'holiday'],
                  answers: [
                    { text: 'Answer 1', points: 35, aliases: ['alt 1'] },
                    { text: 'Answer 2', points: 25 },
                    { text: 'Answer 3', points: 20 },
                    { text: 'Answer 4', points: 20 },
                  ],
                },
              ],
              fastMoney: [
                {
                  prompt: 'Name a word before tree.',
                  answers: [
                    { text: 'Christmas', points: 48 },
                    { text: 'Family', points: 20 },
                    { text: 'Oak', points: 12 },
                  ],
                },
              ],
            },
            null,
            2
          );
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(tpl);
            setStatus('📋 Copied JSON format! Paste it to Grok / ChatGPT to generate custom boards.', false);
            return;
          }
        } catch (_) {}
        const area = document.getElementById('fh-import-json');
        if (area) {
          area.value = tpl;
          area.focus();
          area.select();
          setStatus('📋 Loaded JSON template in box — copy & paste it to Grok / ChatGPT!', false);
        }
      };
    }

    const importSubmit = document.getElementById('fh-import-submit');
    if (importSubmit) {
      importSubmit.onclick = async () => {
        const area = document.getElementById('fh-import-json');
        const raw = area?.value.trim();
        if (!raw) return setStatus('Paste JSON boards first!', true);
        const id = getActiveCharacter();
        importSubmit.disabled = true;
        try {
          const res = await api('custom-boards/import', { json: raw, charId: id?.charId || null });
          if (area) {
            area.value = '';
            area.blur();
          }
          await fetchCustomBoards({ forceRender: true });
          const parts = [];
          if (res.addedMain) parts.push(`${res.addedMain} main board${res.addedMain === 1 ? '' : 's'}`);
          if (res.addedFastMoney) parts.push(`${res.addedFastMoney} Fast Money`);
          setStatus(
            parts.length
              ? `✨ Imported ${parts.join(' + ')}! Now available in ✨ Family Custom & Queue.`
              : 'ℹ️ Those boards were already imported — nothing new to add!',
            false
          );
        } catch (err) {
          setStatus(err.message, true);
        } finally {
          importSubmit.disabled = false;
        }
      };
    }

    scope.querySelectorAll('[data-del-custom-board]').forEach((btn) => {
      btn.onclick = async () => {
        const boardId = btn.dataset.delCustomBoard;
        try {
          const res = await fetch(
            `/api/feud/custom-boards/${encodeURIComponent(boardId)}?village=${encodeURIComponent(ctx.villageSlug)}`,
            { method: 'DELETE', credentials: 'same-origin' }
          );
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || `Delete failed (${res.status})`);
          if (data.feud) feudState = data.feud;
          await fetchCustomBoards({ forceRender: true });
          setStatus('🗑️ Removed custom board.', false);
          render();
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    });
  }

  // =========================================================================
  // ROSTER CHIP BUILDER (Separated People vs Pets + Online Badges + Search!)
  // =========================================================================
  function renderRosterChipsInnerHtml(t1, t2, query = '') {
    const allChars = ctx.getAllChars() || [];
    const t1Ids = new Set((t1.members || []).map((m) => m.charId));
    const t2Ids = new Set((t2.members || []).map((m) => m.charId));
    const onlineSet = new Set(feudState?.onlineCharIds || []);
    const mcCharId = feudState?.hostControl?.mode === 'mc' ? feudState.hostControl.holderCharId : null;
    const q = String(query || '').trim().toLowerCase();

    const filtered = q ? allChars.filter((c) => String(c.name || '').toLowerCase().includes(q)) : allChars;
    const people = filtered.filter((c) => c.subjectType !== 'pet');
    const pets = filtered.filter((c) => c.subjectType === 'pet');

    // Sort online people first
    people.sort((a, b) => (onlineSet.has(b.id) ? 1 : 0) - (onlineSet.has(a.id) ? 1 : 0));

    const chipHtml = (c) => {
      const on1 = t1Ids.has(c.id);
      const on2 = t2Ids.has(c.id);
      const isOnline = onlineSet.has(c.id);
      const isMcBenched = mcCharId && c.id === mcCharId;
      return `
        <span class="fh-roster-chip${on1 ? ' on-t1' : on2 ? ' on-t2' : ''}${isMcBenched ? ' is-benched' : ''}">
          ${isOnline ? '<span class="fp-online-dot" title="Online now"></span>' : ''}
          <span>${esc(c.name.split(/\s+/)[0])}${isMcBenched ? ' (MC)' : ''}</span>
          ${
            isMcBenched
              ? ''
              : `<button type="button" data-fh-pick-char="${esc(c.id)}" data-fh-pick-team="team-1" class="fh-pick-btn${on1 ? ' is-t1' : ''}" title="${on1 ? 'Remove from ' : 'Add to '}${esc(t1.name)}">${t1.emoji}</button>
                 <button type="button" data-fh-pick-char="${esc(c.id)}" data-fh-pick-team="team-2" class="fh-pick-btn${on2 ? ' is-t2' : ''}" title="${on2 ? 'Remove from ' : 'Add to '}${esc(t2.name)}">${t2.emoji}</button>`
          }
        </span>
      `;
    };

    if (!filtered.length) {
      return `<div style="font-size:12px;color:var(--ink-soft);padding:4px 0">No matching characters found.</div>`;
    }

    let html = '';
    if (people.length) {
      html += `<div class="fh-roster-group-label">👥 People (${people.length})</div>`;
      html += `<div class="fh-roster-wrap">${people.map(chipHtml).join('')}</div>`;
    }
    if (pets.length) {
      html += `<div class="fh-roster-group-label" style="margin-top:7px">🐾 Family Pets (${pets.length})</div>`;
      html += `<div class="fh-roster-wrap">${pets.map(chipHtml).join('')}</div>`;
    }
    return html;
  }

  // =========================================================================
  // COLLAPSIBLE HOST TOOLS DRAWER (Undo, Score Adjust, Swap Teams, 2-Tap Reset)
  // =========================================================================
  function renderHostToolsDrawerHtml(t1, t2) {
    const canUndo = Boolean(feudState.canUndo);
    const undoLabel = feudState.lastUndoLabel ? `Undo: ${feudState.lastUndoLabel}` : 'Undo Last Action';
    const resetArmed = isArmed('reset-game');
    const fmArmed = isArmed('skip-fm');
    const exitArmed = isArmed('exit-village');

    return `
      <div class="fp-card fp-tools-card">
        <div class="fp-row-between" style="gap:6px;flex-wrap:wrap">
          <button id="fh-undo-btn" type="button" class="btn-festive btn-cream" style="flex:1;padding:8px 10px;font-size:12.5px;${canUndo ? '' : 'opacity:0.5'}"${canUndo ? '' : ' disabled'} data-patch="undo-btn">
            ↩️ ${esc(undoLabel)}
          </button>
          <button id="fh-toggle-tools" type="button" class="btn-festive ${showHostTools ? 'btn-brass' : 'btn-cream'}" style="padding:8px 12px;font-size:12.5px">
            🛠️ Host Tools ${showHostTools ? '▴' : '▾'}
          </button>
        </div>
        ${
          showHostTools
            ? `<div class="fp-tools-body">
                 <div class="fp-tools-section">
                   <div class="fp-tools-label">🎛️ Score Adjustment</div>
                   <div class="fp-score-adj-grid">
                     <div class="fp-score-adj-row">
                       <span class="fp-adj-name">${t1.emoji} ${esc(t1.name)} (<strong data-patch="adj-t1">${t1.score}</strong>)</span>
                       <div class="fp-adj-btns">
                         <button type="button" class="fp-mini-btn" data-adj-team="team-1" data-adj-delta="-10">-10</button>
                         <button type="button" class="fp-mini-btn is-gold" data-adj-team="team-1" data-adj-delta="10">+10</button>
                       </div>
                     </div>
                     <div class="fp-score-adj-row">
                       <span class="fp-adj-name">${t2.emoji} ${esc(t2.name)} (<strong data-patch="adj-t2">${t2.score}</strong>)</span>
                       <div class="fp-adj-btns">
                         <button type="button" class="fp-mini-btn" data-adj-team="team-2" data-adj-delta="-10">-10</button>
                         <button type="button" class="fp-mini-btn is-gold" data-adj-team="team-2" data-adj-delta="10">+10</button>
                       </div>
                     </div>
                   </div>
                   <form id="fh-custom-score-form" class="fp-guess-row" style="margin-top:6px">
                     <select id="fh-score-team" class="field-input" style="max-width:125px;font-size:12px;padding:6px">
                       <option value="team-1">${esc(t1.name)}</option>
                       <option value="team-2">${esc(t2.name)}</option>
                     </select>
                     <input id="fh-score-custom" type="number" class="field-input" style="font-size:12.5px;padding:6px 8px" placeholder="+25 or -15" />
                     <button type="submit" class="btn-festive btn-cream" style="padding:6px 10px;font-size:12px">Apply</button>
                   </form>
                 </div>

                 <div class="fp-tools-section">
                   <div class="fp-row-between">
                     <span class="fp-tools-label" style="margin:0">👥 Swap / Edit Teams Mid-Game</span>
                     <button id="fh-toggle-swap" type="button" class="fp-mini-btn">${showSwapTeams ? 'Hide' : 'Edit Teams'}</button>
                   </div>
                   ${
                     showSwapTeams
                       ? `<div id="fh-swap-roster-list" style="margin-top:7px">${renderRosterChipsInnerHtml(t1, t2, '')}</div>`
                       : ''
                   }
                 </div>

                 <div class="fp-tools-section">
                   <div class="fp-tools-label">🎬 Stage Cues &amp; Match Controls</div>
                   ${
                     feudState.ttsEnabled && Array.isArray(feudState.hostVoices) && feudState.hostVoices.length
                       ? `<div style="margin-bottom:7px;display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                            <span style="font-size:11.5px;font-weight:800;color:var(--pine-dark)">🎙️ TV Host Voice:</span>
                            <select id="fh-tools-voice" class="field-input" style="flex:1;min-width:150px;font-size:12px;padding:5px 8px" aria-label="Broadcast Host Voice">
                              ${feudState.hostVoices
                                .map(
                                  (v) =>
                                    `<option value="${esc(v.id)}"${(feudState.hostVoiceId || 'star') === v.id ? ' selected' : ''}>${v.emoji || '🎙️'} ${esc(v.name)}</option>`
                                )
                                .join('')}
                            </select>
                          </div>`
                       : ''
                   }
                   <div style="display:flex;gap:6px;flex-wrap:wrap">
                     ${
                       feudState.ttsEnabled && (feudState.currentQuestion || feudState.fastMoney)
                         ? '<button id="fh-cue-read" type="button" class="fp-mini-btn is-gold">🔊 Read Q on TV</button>'
                         : ''
                     }
                     <button id="fh-cue-applause" type="button" class="fp-mini-btn">👏 Applause</button>
                     ${
                       feudState.phase === 'faceoff'
                         ? '<button id="fh-reset-buzz-tool" type="button" class="fp-mini-btn">🔔 Re-Open Buzzer</button>'
                         : ''
                     }
                     ${
                       feudState.phase !== 'fast-money' && feudState.phase !== 'lobby'
                         ? `<button id="fh-fast-money" type="button" class="fp-mini-btn${fmArmed ? ' is-danger' : ''}">${fmArmed ? '⚠️ Tap Again: Fast Money' : '⚡ Skip to Fast Money'}</button>`
                         : ''
                     }
                     <button id="fh-reset-lobby2" type="button" class="fp-mini-btn${resetArmed ? ' is-danger' : ' is-gold'}">
                       ${resetArmed ? '⚠️ Tap Again to Confirm Reset' : '🔄 Start Over / New Game'}
                     </button>
                     <button id="fh-close-tv" type="button" class="fp-mini-btn${exitArmed ? ' is-danger' : ''}">
                       ${exitArmed ? '⚠️ Tap Again: End for Everyone' : '🛑 End Game for Everyone'}
                     </button>
                   </div>
                 </div>
               </div>`
            : ''
        }
      </div>
    `;
  }

  // =========================================================================
  // HOST SETUP LOBBY (Categories, Rounds, Fast Money, Judge Mode, Quick Start, Roster!)
  // =========================================================================
  function renderHostLobbyHtml(t1, t2) {
    const maxTeam = feudState.maxTeamSize || 25;
    const allChars = ctx.getAllChars() || [];
    const cats = feudState.availableCategories || [];
    const selectedCats = new Set(feudState.categories || ['all']);
    const t1Names = (t1.members || []).map((m) => m.name.split(/\s+/)[0]).join(', ');
    const t2Names = (t2.members || []).map((m) => m.name.split(/\s+/)[0]).join(', ');
    const teamsReady = t1.members.length > 0 && t2.members.length > 0;
    const showSearch = allChars.length > 10;

    return `
      ${
        feudState.isStaleMatch
          ? `<div class="fp-card fp-highlight-gold" style="text-align:center;font-size:12.5px">
               <strong>⏳ Resumed a saved match from earlier.</strong> Keep playing or tap Start Over below!
             </div>`
          : ''
      }
      <div class="fp-card fp-highlight-gold">
        <button id="fh-quick-start" type="button" class="btn-festive btn-brass" style="width:100%;padding:13px;font-size:15.5px;margin-bottom:10px">
          ⚡ Quick Start (Auto-Split &amp; Go!)
        </button>

        <div class="fp-setup-label">📚 Category Pack(s)</div>
        <div class="fp-cat-pills" id="fh-cat-pills">
          ${cats
            .map(
              (c) => `
            <button type="button" class="fp-cat-pill${selectedCats.has(c.id) ? ' is-selected' : ''}" data-fh-cat="${esc(c.id)}">
              ${c.emoji} ${esc(c.name)}
            </button>`
            )
            .join('')}
        </div>

        <div class="fp-setup-options">
          <label class="fp-opt-chip">
            <span>Rounds</span>
            <select id="fh-opt-rounds" aria-label="Number of rounds">
              ${[2, 3, 4, 5, 6]
                .map((n) => `<option value="${n}"${feudState.totalRounds === n ? ' selected' : ''}>${n} Rds</option>`)
                .join('')}
            </select>
          </label>
          <button id="fh-opt-fm" type="button" class="fp-opt-toggle${feudState.fastMoneyEnabled ? ' is-on' : ''}">
            ⚡ Fast Money: ${feudState.fastMoneyEnabled ? 'ON' : 'OFF'}
          </button>
          <button id="fh-mode-toggle" type="button" class="fp-opt-toggle${feudState.judgeMode === 'host' ? ' is-mc' : ' is-on'}">
            ${feudState.judgeMode === 'host' ? '🎤 Live Host MC' : '🤖 Auto-Judge'}
          </button>
          ${
            feudState.ttsEnabled && Array.isArray(feudState.hostVoices) && feudState.hostVoices.length
              ? `<label class="fp-opt-chip">
                   <span>🎙️ TV Host</span>
                   <select id="fh-opt-voice" aria-label="Broadcast Host Voice">
                     ${feudState.hostVoices
                       .map(
                         (v) =>
                           `<option value="${esc(v.id)}"${(feudState.hostVoiceId || 'star') === v.id ? ' selected' : ''}>${v.emoji || '🎙️'} ${esc(v.name)}</option>`
                       )
                       .join('')}
                   </select>
                 </label>`
              : ''
          }
        </div>

        <div class="fp-setup-label" style="margin-top:10px">✏️ Team Names <small style="font-weight:600;opacity:0.8">(locks once Round 1 starts)</small></div>
        <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:6px;margin-bottom:6px">
          <input id="fh-rename-t1" class="field-input" style="font-size:12.5px;padding:7px 9px" maxlength="26" value="${esc(t1.name)}" placeholder="Team 1" />
          <input id="fh-rename-t2" class="field-input" style="font-size:12.5px;padding:7px 9px" maxlength="26" value="${esc(t2.name)}" placeholder="Team 2" />
          <button id="fh-save-names" type="button" class="btn-festive btn-cream" style="padding:7px 10px;font-size:12px">Save</button>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
          <button id="fh-suggest-names" type="button" class="fp-mini-btn is-gold">✨ Suggest team names</button>
          <button id="fh-preset-classic" type="button" class="fp-mini-btn">🍪 Gingerbread vs 🍬 Peppermint</button>
        </div>
        ${
          (t1.members.length || t2.members.length) && feudState.suggestedTeamNames
            ? `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;padding:6px 8px;margin-bottom:8px;border-radius:10px;background:#fff8e6;border:1px solid #d9bc7a;font-size:11.2px;color:var(--ink-brown)">
                 <span>💡 Idea: <strong>${esc(feudState.suggestedTeamNames.team1Name)}</strong> vs <strong>${esc(feudState.suggestedTeamNames.team2Name)}</strong></span>
                 <button id="fh-apply-idea" type="button" class="fp-mini-btn is-gold" style="padding:3px 8px;font-size:11px">Use</button>
               </div>`
            : ''
        }

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;font-size:11.5px">
          <div style="padding:7px 8px;border-radius:10px;background:#fff1ef;border:1.5px solid #e5a09c;min-width:0">
            <strong style="color:var(--holly-red-dark);display:block;overflow-wrap:anywhere">${t1.emoji} ${esc(t1.name)} (<span data-patch="t1-count">${t1.members.length}</span>/${maxTeam})</strong>
            <div style="color:var(--ink-soft);margin-top:2px" data-patch="t1-names">${t1Names ? esc(t1Names) : `Tap ${t1.emoji} below`}</div>
          </div>
          <div style="padding:7px 8px;border-radius:10px;background:#eef9f2;border:1.5px solid #96d1b0;min-width:0">
            <strong style="color:var(--pine-dark);display:block;overflow-wrap:anywhere">${t2.emoji} ${esc(t2.name)} (<span data-patch="t2-count">${t2.members.length}</span>/${maxTeam})</strong>
            <div style="color:var(--ink-soft);margin-top:2px" data-patch="t2-names">${t2Names ? esc(t2Names) : `Tap ${t2.emoji} below`}</div>
          </div>
        </div>

        ${
          allChars.length
            ? `<div class="fh-roster-box">
                 <div class="fp-row-between" style="margin-bottom:6px">
                   <span style="font-size:11.5px;font-weight:800;color:var(--pine-dark)">👥 Assign Players (● = online)</span>
                   <div style="display:flex;gap:4px">
                     <button id="fh-draft" type="button" class="fp-mini-btn is-gold">🎲 Auto-Split</button>
                     <button id="fh-clear-teams" type="button" class="fp-mini-btn">🧹 Clear</button>
                   </div>
                 </div>
                 ${
                   showSearch
                     ? `<input id="fh-char-search" class="field-input" style="width:100%;box-sizing:border-box;font-size:12.5px;padding:6px 10px;margin-bottom:7px" placeholder="🔍 Filter family members..." value="${esc(rosterSearchQuery)}" />`
                     : ''
                 }
                 <div id="fh-roster-list">${renderRosterChipsInnerHtml(t1, t2, rosterSearchQuery)}</div>
               </div>`
            : `<div style="font-size:12.5px;color:var(--ink-soft);text-align:center;margin-bottom:8px">Sculpt characters in the Studio tab to join teams!</div>`
        }

        <button id="fh-start" type="button" class="btn-festive btn-pine" style="width:100%;padding:12px;font-size:15px;${teamsReady ? '' : 'opacity:0.55'}"${teamsReady ? '' : ' disabled'}>
          ${teamsReady ? '🎬 Start Round 1 Face-Off!' : '👥 Assign 1+ Player to Both Teams'}
        </button>
      </div>
    `;
  }

  // =========================================================================
  // SMOOTH FAST MONEY HOST CONSOLE (P1/P2 Picker, Live Timer, 1-Tap Quick-Pick, Override Pts)
  // =========================================================================
  function renderHostFastMoneyHtml(isMc) {
    const fm = feudState.fastMoney;
    const rem = getFastMoneyRemainingSeconds();
    const isRunning = fm.stage === 'p1-running' || fm.stage === 'p2-running';
    const isReveal = fm.stage === 'p1-reveal' || fm.stage === 'p2-reveal';
    const members = fm.winningTeamMembers || [];
    const activeQ = fm.questions[fm.activeIndex];
    const activeHostQ = isMc && hostSheet?.fastMoneyAnswers ? hostSheet.fastMoneyAnswers[fm.activeIndex] : null;
    const skipArmed = isArmed('fm-skip-trophy');

    let html = `<div class="fp-card fp-highlight-gold">`;
    html += `
      <div class="fp-row-between" style="margin-bottom:8px">
        <div>
          <strong style="font-size:15px;color:var(--holly-red-dark)">⚡ Fast Money — ${esc(fm.teamName)}</strong>
          <div style="font-size:11.5px;font-weight:700;color:var(--ink-soft)">Score: <strong>${fm.totalScore} / 200</strong></div>
        </div>
        <div class="fp-fm-clock${rem <= 5 && isRunning ? ' is-urgent' : ''}" data-fp-fm-clock>${String(rem).padStart(2, '0')}s</div>
      </div>
    `;

    // INTRO: Pick Player 1 & Player 2 (human-first defaulted!)
    if (fm.stage === 'intro') {
      html += `
        <div class="fp-fm-pickers">
          <label class="fp-fm-pick-field">
            <span>Player 1 (20s)</span>
            <select id="fh-fm-select-p1" class="field-input" style="font-size:13px;padding:7px">
              ${
                members.length
                  ? members
                      .map(
                        (m) =>
                          `<option value="${esc(m.charId)}"${m.charId === fm.player1CharId ? ' selected' : ''}>${m.subjectType === 'pet' ? '🐾 ' : ''}${esc(m.name)}</option>`
                      )
                      .join('')
                  : `<option value="">${esc(fm.player1Name)}</option>`
              }
            </select>
          </label>
          <label class="fp-fm-pick-field">
            <span>Player 2 (25s)</span>
            <select id="fh-fm-select-p2" class="field-input" style="font-size:13px;padding:7px">
              ${
                members.length
                  ? members
                      .map(
                        (m) =>
                          `<option value="${esc(m.charId)}"${m.charId === fm.player2CharId ? ' selected' : ''}>${m.subjectType === 'pet' ? '🐾 ' : ''}${esc(m.name)}</option>`
                      )
                      .join('')
                  : `<option value="">${esc(fm.player2Name)}</option>`
              }
            </select>
          </label>
        </div>
        ${
          fm.singlePlayerTeam
            ? `<div style="font-size:11.5px;color:var(--pine-dark);font-weight:700;margin-bottom:8px">ℹ️ 1-player team — ${esc(fm.player1Name)} plays both rounds!</div>`
            : ''
        }
        <div style="display:flex;gap:7px;flex-wrap:wrap">
          <button id="fh-fm-p1" type="button" class="btn-festive btn-brass" style="flex:1;padding:12px">
            ⏱️ Start ${esc(fm.player1Name)} (${Math.round(fm.p1Seconds || 20)}s)
          </button>
          <button id="fh-fm-skip-trophy" type="button" class="btn-festive btn-cream" style="padding:10px 12px;font-size:12px">
            ${skipArmed ? '⚠️ Confirm Skip' : '🏆 Skip'}
          </button>
        </div>
      `;
    }

    // P2 READY
    if (fm.stage === 'p2-ready') {
      html += `
        <div style="margin-bottom:8px">
          <label class="fp-fm-pick-field">
            <span>Player 2 (${Math.round(fm.p2Seconds || 25)}s)</span>
            <select id="fh-fm-select-p2" class="field-input" style="font-size:13px;padding:7px">
              ${
                members.length
                  ? members
                      .map(
                        (m) =>
                          `<option value="${esc(m.charId)}"${m.charId === fm.player2CharId ? ' selected' : ''}>${m.subjectType === 'pet' ? '🐾 ' : ''}${esc(m.name)}</option>`
                      )
                      .join('')
                  : `<option value="">${esc(fm.player2Name)}</option>`
              }
            </select>
          </label>
        </div>
        <button id="fh-fm-p2" type="button" class="btn-festive btn-brass" style="width:100%;padding:12px">
          ⏱️ Start ${esc(fm.player2Name)} (${Math.round(fm.p2Seconds || 25)}s — Needs ${Math.max(0, 200 - fm.p1Score)}!)
        </button>
      `;
    }

    // RUNNING: Live Spoken Answer Entry + 1-Tap Quick-Pick Survey Buttons (MC Mode)
    if (isRunning && activeQ) {
      html += `
        <div style="font-weight:800;font-size:14px;color:var(--ink-brown);margin-bottom:7px">
          Q${fm.activeIndex + 1}/5: ${esc(activeQ.prompt)}
        </div>
        <form id="fp-fm-form" class="fp-guess-row" style="margin-bottom:8px">
          <input id="fp-fm-input" class="field-input" placeholder="Enter spoken answer..." autocomplete="off" />
          ${supportsVoiceInput() ? '<button type="button" class="fp-voice-btn" data-voice-target="fp-fm-input" title="Optional voice typing (uses your browser/device speech service — fills box to edit; typing always works)" aria-label="Optional voice typing">🎤</button>' : ''}
          <button type="submit" class="btn-festive btn-brass">Lock</button>
          <button id="fh-fm-pass" type="button" class="btn-festive btn-cream" style="padding:8px 10px;font-size:12px">Pass</button>
        </form>
        ${
          activeHostQ
            ? `<div style="margin-bottom:8px">
                 <div style="font-size:11px;font-weight:800;color:var(--pine-dark);margin-bottom:5px">⚡ 1-Tap Quick Pick (Spoken Answer):</div>
                 <div class="fp-fm-quickpicks">
                   ${activeHostQ.answers
                     .map(
                       (a) =>
                         `<button type="button" class="fp-fm-qp-btn" data-fm-qp="${esc(a.text)}">${esc(a.text)} <span>${a.points}</span></button>`
                     )
                     .join('')}
                   <button type="button" class="fp-fm-qp-btn is-zero" data-fm-qp="Other (0 pts)">0 pts / Other</button>
                 </div>
               </div>`
            : ''
        }
        <button id="fh-fm-stop" type="button" class="btn-festive" style="width:100%;padding:9px;font-size:13px">⏹ End Clock Early</button>
      `;
    }

    // REVEAL: Reveal Next + Reveal All + 1-Tap Point Override on EVERY row!
    if (isReveal) {
      const pNum = fm.stage === 'p1-reveal' ? 1 : 2;
      const entries = pNum === 1 ? fm.p1Entries : fm.p2Entries;
      html += `
        <div style="display:flex;gap:7px;margin-bottom:10px">
          <button id="fh-fm-rev1" type="button" class="btn-festive btn-brass" style="flex:1;padding:11px">✨ Reveal Next Score</button>
          <button id="fh-fm-revall" type="button" class="btn-festive btn-cream" style="padding:11px 14px">Reveal All</button>
        </div>
        <div class="fp-fm-rev-list">
          ${entries
            .map((e, i) => {
              const rowKey = `${pNum}:${i}`;
              const isOpen = openFmOverrideKey === rowKey;
              const qAnswers = isMc && hostSheet?.fastMoneyAnswers?.[i]?.answers ? hostSheet.fastMoneyAnswers[i].answers : [];
              return `
                <div class="fp-fm-rev-row">
                  <div class="fp-row-between">
                    <div style="min-width:0">
                      <div style="font-size:11px;color:var(--ink-soft);font-weight:700">Q${i + 1}: ${esc(fm.questions[i]?.prompt || '')}</div>
                      <div style="font-size:13px;font-weight:800;color:var(--ink-brown)">${esc(e.text || '—')}</div>
                    </div>
                    <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
                      <span class="fh-pts">${e.revealed ? e.points : '—'}</span>
                      <button type="button" class="fp-mini-btn" data-fm-ovr-toggle="${rowKey}" title="Override points">✏️ Pts</button>
                    </div>
                  </div>
                  ${
                    isOpen
                      ? `<div class="fp-fm-ovr-box">
                           <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:5px">
                             <button type="button" class="fp-mini-btn" data-fm-ovr-set="${rowKey}" data-fm-ovr-val="0">0 pts</button>
                             ${qAnswers
                               .map(
                                 (a) =>
                                   `<button type="button" class="fp-mini-btn is-gold" data-fm-ovr-set="${rowKey}" data-fm-ovr-val="${a.points}">${esc(a.text.split('/')[0].trim())} (${a.points})</button>`
                               )
                               .join('')}
                           </div>
                           <form class="fp-guess-row" data-fm-ovr-form="${rowKey}">
                             <input type="number" min="0" max="100" class="field-input" style="font-size:12px;padding:5px 8px" placeholder="Custom 0-100" value="${e.revealed && e.points !== null ? e.points : ''}" />
                             <button type="submit" class="btn-festive btn-brass" style="padding:5px 10px;font-size:12px">Set</button>
                           </form>
                         </div>`
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>
      `;
    }

    if (fm.stage === 'complete') {
      html += `
        <button id="fh-finish" type="button" class="btn-festive btn-brass" style="width:100%;padding:13px;font-size:15.5px">
          🏆 Present Holiday Trophy!
        </button>
      `;
    }

    html += `</div>`;
    return html;
  }

  // =========================================================================
  // LIVE MC SECRET CUE CARD (Phase-Aware, Zero Clutter!)
  // =========================================================================
  function renderMcConsoleHtml(t1, t2) {
    const isHostJudge = feudState.judgeMode === 'host';
    let out = `
      <div class="fp-host-banner">
        <strong>🎤 LIVE MC CUE CARD — KEEP SCREEN HIDDEN FROM PLAYERS!</strong>
        <div style="font-size:10.5px;opacity:0.86;margin-top:2px">You're hosting (auto-benched from teams to prevent spoilers).</div>
        <div style="margin-top:6px;display:flex;justify-content:center;gap:6px;flex-wrap:wrap">
          <button id="fh-mc-judge-toggle" type="button" class="fp-mini-btn ${isHostJudge ? 'is-gold' : ''}" style="font-size:11px;padding:4px 10px">
            ${isHostJudge ? '🎤 Phone Guesses: Review First (Tap for Auto-Score)' : '🤖 Phone Guesses: Auto-Score (Tap to Review First)'}
          </button>
        </div>
      </div>
    `;

    // Incoming Player Guess Approval Card (Live MC Mode)
    if (hostSheet?.pendingGuess) {
      const pg = hostSheet.pendingGuess;
      const canFlipSuggested = pg.suggestedIndex >= 0 && !pg.alreadyRevealed;
      out += `
        <div class="fp-card fp-highlight-gold">
          <div style="font-size:11.5px;font-weight:800;color:var(--holly-red-dark)">🎤 INCOMING PHONE GUESS:</div>
          <div style="font-size:16px;font-weight:900;margin:3px 0">${esc(pg.playerName)}: “${esc(pg.text)}”</div>
          ${
            pg.alreadyRevealed
              ? `<div style="font-size:12px;color:var(--pine-dark);font-weight:800;margin-bottom:7px">🔁 Matches already-revealed #${pg.suggestedIndex + 1} (${esc(pg.suggestedText)})</div>`
              : canFlipSuggested
                ? `<div style="font-size:12px;color:var(--pine-dark);font-weight:800;margin-bottom:7px">✨ Suggested Match: #${pg.suggestedIndex + 1} ${esc(pg.suggestedText)}</div>`
                : `<div style="font-size:12px;color:var(--ink-soft);font-weight:700;margin-bottom:7px">No auto-match — tap any answer below to flip, or Strike/Dismiss:</div>`
          }
          <div class="fh-actions-grid">
            ${
              canFlipSuggested
                ? `<button type="button" class="btn-festive btn-pine" style="padding:9px;grid-column:span 2" data-host-reveal="${pg.suggestedIndex}">✅ Flip #${pg.suggestedIndex + 1}: ${esc(pg.suggestedText)}</button>`
                : ''
            }
            <button id="fh-dup-dismiss" type="button" class="btn-festive btn-cream" style="padding:8px;font-size:12px">🔁 Already on Board (No Strike)</button>
            <button id="fh-plain-dismiss" type="button" class="btn-festive btn-cream" style="padding:8px;font-size:12px">✕ Dismiss</button>
            <button id="fh-reject-strike" type="button" class="btn-festive" style="padding:9px;grid-column:span 2;font-size:13.5px">❌ Not on Board — STRIKE!</button>
          </div>
        </div>
      `;
    }

    if (feudState.phase === 'lobby') {
      out += renderHostLobbyHtml(t1, t2);
      out += renderHostToolsDrawerHtml(t1, t2);
      return out;
    }

    if (feudState.phase === 'fast-money' && feudState.fastMoney) {
      out += renderHostFastMoneyHtml(true);
      out += renderHostToolsDrawerHtml(t1, t2);
      return out;
    }

    if (feudState.phase === 'victory') {
      const isTie = t1.score === t2.score;
      out += `
        <div class="fp-card" style="text-align:center">
          <div style="font-size:38px;margin-bottom:4px">${isTie ? '🤝' : '🏆'}</div>
          <strong style="font-size:15.5px;color:var(--holly-red-dark);display:block;margin-bottom:10px">
            ${esc(feudState.lastEvent?.message || (isTie ? "It's a Tie!" : 'Champions Crowned!'))}
          </strong>
          ${
            isTie
              ? '<button id="fh-tiebreaker" type="button" class="btn-festive btn-pine" style="width:100%;margin-bottom:8px;padding:12px">⚡ Play Sudden Death Tiebreaker!</button>'
              : ''
          }
          <button id="fh-reset-lobby" type="button" class="btn-festive btn-brass" style="width:100%;padding:12px">🔄 Start Fresh Game</button>
        </div>
      `;
      out += renderHostToolsDrawerHtml(t1, t2);
      return out;
    }

    // ACTIVE SURVEY ROUND (Phase-Aware MC Cue Card!)
    if (hostSheet?.currentQuestion) {
      const q = hostSheet.currentQuestion;
      const p = feudState.phase;
      const isFinalRegular = feudState.roundNumber >= feudState.totalRounds;
      const isTied = t1.score === t2.score;
      const nextLabel = isFinalRegular
        ? isTied
          ? '⚡ Start Sudden Death Tiebreaker!'
          : feudState.fastMoneyEnabled
            ? '⚡ Start Fast Money Finale!'
            : '🏆 Crown Champions!'
        : `➡️ Start Round ${feudState.roundNumber + 1}`;

      out += `
        <div class="fp-card">
          <div style="font-weight:900;font-size:15px;color:var(--holly-red-dark);margin-bottom:3px">
            ${feudState.suddenDeath ? '⚡ SUDDEN DEATH: ' : ''}${esc(q.prompt)}
          </div>
          ${q.hostQuip ? `<div style="font-size:12px;font-style:italic;color:var(--ink-soft);margin-bottom:8px">💬 Host Quip: “${esc(q.hostQuip)}”</div>` : ''}
          <div style="font-size:11px;font-weight:800;color:var(--pine-dark);margin-bottom:5px">
            ${p === 'round-end' ? 'Tap any unflipped answer to peek on TV:' : 'Tap any hidden answer to FLIP immediately (spoken or typed):'}
          </div>
          <div class="fh-answer-list">
            ${q.answers
              .map(
                (a) => `
              <button type="button" class="fh-answer-btn${a.revealed ? ' is-revealed' : ''}" data-host-reveal="${a.index}"${a.revealed ? ' disabled' : ''}>
                <span><strong>#${a.index + 1}</strong> ${esc(a.text)}</span>
                <span class="fh-pts">${a.revealed ? '✓ ' : ''}${a.points}</span>
              </button>`
              )
              .join('')}
          </div>

          <div class="fh-actions-grid" style="margin-top:10px">
            ${
              p === 'faceoff'
                ? `
                  ${
                    feudState.faceoff?.buzzerOpen
                      ? `<button id="fh-buzz-t1" type="button" class="btn-festive btn-brass" style="font-size:12.5px">🔔 ${esc(t1.name)} Buzzed</button>
                         <button id="fh-buzz-t2" type="button" class="btn-festive btn-brass" style="font-size:12.5px">🔔 ${esc(t2.name)} Buzzed</button>`
                      : `<button id="fh-strike" type="button" class="btn-festive" style="grid-column:span 2;padding:12px;font-size:15.5px">❌ Not on Board (Miss)</button>
                         <button id="fh-reset-buzz" type="button" class="btn-festive btn-cream" style="font-size:12.5px">🔔 Re-Open Buzzer</button>`
                  }
                  <button id="fh-skip" type="button" class="btn-festive btn-cream" style="font-size:12.5px">🔀 Skip Q</button>
                `
                : p === 'play-or-pass'
                  ? (() => {
                      const winId = feudState.faceoff?.winnerTeamId || t1.id;
                      const winTeam = winId === t1.id ? t1 : t2;
                      return `
                        <button id="fh-call-play" type="button" class="btn-festive btn-brass" style="padding:12px;font-size:14.5px">🔥 ${esc(winTeam.name)} PLAYS</button>
                        <button id="fh-call-pass" type="button" class="btn-festive btn-pine" style="padding:12px;font-size:14.5px">🎁 ${esc(winTeam.name)} PASSES</button>
                      `;
                    })()
                  : p === 'playing'
                    ? `
                      <button id="fh-strike" type="button" class="btn-festive" style="grid-column:span 2;padding:13px;font-size:16px">❌ STRIKE! (${feudState.strikes}/3)</button>
                      <button id="fh-skip" type="button" class="btn-festive btn-cream" style="font-size:12.5px">🔀 Skip Q</button>
                      <button id="fh-reveal-all" type="button" class="btn-festive btn-cream" style="font-size:12.5px">👀 End &amp; Reveal All</button>
                    `
                    : p === 'steal'
                      ? `
                        <button id="fh-strike" type="button" class="btn-festive" style="grid-column:span 2;padding:13px;font-size:16px">❌ STEAL MISSED!</button>
                        <button id="fh-award-t1" type="button" class="btn-festive btn-cream" style="font-size:11.5px">🏆 Award → ${esc(t1.name)}</button>
                        <button id="fh-award-t2" type="button" class="btn-festive btn-cream" style="font-size:11.5px">🏆 Award → ${esc(t2.name)}</button>
                      `
                      : `
                        ${!feudState.allRevealed ? '<button id="fh-reveal-all" type="button" class="btn-festive btn-cream" style="grid-column:span 2;padding:10px;font-size:13.5px">👀 Reveal Remaining Answers</button>' : ''}
                        <button id="fh-next-rd" type="button" class="btn-festive btn-brass" style="grid-column:span 2;padding:13px;font-size:15.5px">${nextLabel}</button>
                      `
            }
          </div>
        </div>
      `;
    } else {
      out += `<div class="fp-card" style="text-align:center;font-size:13px;font-weight:700">Loading secret cue card…</div>`;
    }

    if (feudState.aiQuestionEnabled) {
      out += `
        <div class="fp-card">
          <div style="font-weight:800;font-size:13px;color:var(--pine-dark);margin-bottom:6px">✨ Custom Family Survey Board</div>
          <div class="fp-guess-row">
            <input id="fh-ai-topic" class="field-input" style="font-size:13px;padding:8px 10px" placeholder="Topic..." />
            <button id="fh-ai-create" type="button" class="btn-festive btn-brass" style="font-size:12.5px;padding:8px 12px">Create ✨</button>
          </div>
        </div>
      `;
    }

    out += renderHostToolsDrawerHtml(t1, t2);
    return out;
  }

  // =========================================================================
  // GAME DIRECTOR CONTROLS STRIP (No Spoilers — Play Along!)
  // =========================================================================
  function renderDirectorControlsHtml(t1, t2) {
    const p = feudState.phase;
    if (p === 'lobby') {
      return renderHostLobbyHtml(t1, t2) + renderHostToolsDrawerHtml(t1, t2);
    }
    if (p === 'fast-money' && feudState.fastMoney) {
      return renderHostFastMoneyHtml(false) + renderHostToolsDrawerHtml(t1, t2);
    }

    const isFinalRegular = feudState.roundNumber >= feudState.totalRounds;
    const isTied = t1.score === t2.score;
    const nextLabel = isFinalRegular
      ? isTied
        ? '⚡ Start Sudden Death Tiebreaker!'
        : feudState.fastMoneyEnabled
          ? '⚡ Start Fast Money Finale!'
          : '🏆 Crown Champions!'
      : `➡️ Start Round ${feudState.roundNumber + 1}`;

    let primaryHtml = '';
    if (p === 'round-end') {
      primaryHtml = `
        <div class="fp-card fp-highlight-gold" style="text-align:center">
          <strong style="font-size:14.5px;color:var(--pine-dark);display:block;margin-bottom:9px">${esc(feudState.roundSummaryText || 'Round Complete!')}</strong>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${!feudState.allRevealed ? '<button id="fh-reveal-all" type="button" class="btn-festive btn-cream" style="flex:1;padding:10px;font-size:13px">👀 Reveal Remaining</button>' : ''}
            <button id="fh-next-rd" type="button" class="btn-festive btn-brass" style="flex:1;padding:11px;font-size:14.5px">${nextLabel}</button>
          </div>
        </div>
      `;
    } else if (p === 'victory') {
      primaryHtml = `
        <div class="fp-card fp-highlight-gold" style="text-align:center">
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${isTied ? '<button id="fh-tiebreaker" type="button" class="btn-festive btn-pine" style="flex:1;padding:11px">⚡ Sudden Death!</button>' : ''}
            <button id="fh-reset-lobby" type="button" class="btn-festive btn-brass" style="flex:1;padding:11px">🔄 Play Again!</button>
          </div>
        </div>
      `;
    } else {
      primaryHtml = `
        <div class="fp-card" style="padding:9px 11px;display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:space-between">
          <span style="font-size:11.5px;font-weight:800;color:var(--pine-dark)">🎮 Director (No Spoilers)</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${p === 'faceoff' ? '<button id="fh-reset-buzz" type="button" class="fp-mini-btn">🔔 Re-Buzz</button>' : ''}
            <button id="fh-skip" type="button" class="fp-mini-btn">🔀 Skip Q</button>
          </div>
        </div>
      `;
    }

    return primaryHtml + renderHostToolsDrawerHtml(t1, t2);
  }

  // =========================================================================
  // PLAYER CONTROLLER (Sculpted Character Gate + Team Card + Buzzer/Guess + Locked Fast Money)
  // =========================================================================
  function renderCharacterGateHtml() {
    const allChars = ctx.getAllChars() || [];
    let out = `
      <div id="fp-char-gate" class="fp-char-gate">
        <div style="font-size:42px;line-height:1">🧸🎯</div>
        <h3>Pick or Sculpt Your Character to Play!</h3>
        <p style="margin:0 0 12px;font-size:13px;color:var(--ink-soft)">
          Every player needs a character from our village to join a team, slam the buzzer, and earn Hall of Fame stats!
        </p>
        <button id="fp-go-studio" type="button" class="btn-festive btn-brass" style="width:100%;padding:13px;font-size:15px">
          ✨ Sculpt My Holiday Character →
        </button>
    `;
    if (allChars.length) {
      out += `
        <div style="margin-top:12px;padding-top:10px;border-top:1.5px dashed rgba(180,145,95,0.5)">
          <div style="font-size:12px;font-weight:800;color:var(--pine-dark)">Already in the village? Tap your character:</div>
          <div class="fp-claim-row">
            ${allChars
              .map((c) => {
                const img = (c.frames && c.frames.idle) || c.heroUrl;
                return `
                  <button type="button" class="fp-claim-chip" data-claim-char="${esc(c.id)}">
                    ${img ? `<img src="${esc(img)}" alt="${esc(c.name)}" />` : `<span>${c.subjectType === 'pet' ? '🐾' : '🧸'}</span>`}
                    <span>${esc(c.name)}</span>
                  </button>`;
              })
              .join('')}
          </div>
        </div>
      `;
    }
    out += `</div>`;
    return out;
  }

  function renderPlayerControllerHtml(ident, t1, t2, myTeam, { isDirectorAlso = false } = {}) {
    const maxTeam = feudState.maxTeamSize || 25;
    const t1Full = t1.members.length >= maxTeam && myTeamId !== t1.id;
    const t2Full = t2.members.length >= maxTeam && myTeamId !== t2.id;
    const allChars = ctx.getAllChars() || [];
    const myStats = (feudState.leaderboard?.players || []).find((p) => p.charId === ident.charId) || null;
    const t1Names = (t1.members || []).map((m) => m.name.split(/\s+/)[0]).join(', ');
    const t2Names = (t2.members || []).map((m) => m.name.split(/\s+/)[0]).join(', ');
    const acc = getAccess();
    let out = '';

    // Identity + Team Join/Rename Card
    out += `
      <div class="fp-card">
        <div class="fp-row-between" style="margin-bottom:8px;gap:6px;flex-wrap:wrap">
          <span style="display:inline-flex;align-items:center;gap:6px;font-size:13.5px;font-weight:800;color:var(--pine-dark);min-width:0">
            ${ident.heroUrl ? `<img class="fp-lb-avatar" src="${esc(ident.heroUrl)}" alt="${esc(ident.name)}" />` : '🧸'}
            <span><strong>${esc(ident.name)}</strong></span>
          </span>
          <span style="display:inline-flex;align-items:center;gap:5px;flex-shrink:0">
            ${
              allChars.length > 1
                ? `<button id="fp-toggle-char-picker" type="button" class="btn-festive btn-cream" style="padding:4px 8px;font-size:11px">${showCharPicker ? 'Done' : 'Switch ▾'}</button>`
                : ''
            }
            ${
              myTeam
                ? `<span class="fp-team-badge">${myTeam.emoji} ${esc(myTeam.name)}</span>`
                : `<span style="font-size:11px;font-weight:800;color:var(--holly-red)">Pick team!</span>`
            }
          </span>
        </div>
        ${
          showCharPicker && allChars.length > 1
            ? `<div style="margin-bottom:10px;padding:8px;border-radius:12px;background:#fff8e6;border:1.5px solid var(--brass-gold)">
                 <div style="font-size:11.5px;font-weight:800;color:var(--pine-dark);margin-bottom:5px">Tap who you're playing as:</div>
                 <div class="fp-claim-row" style="justify-content:flex-start">
                   ${allChars
                     .map((c) => {
                       const img = (c.frames && c.frames.idle) || c.heroUrl;
                       const isMe = c.id === ident.charId;
                       return `
                         <button type="button" class="fp-claim-chip" data-claim-char="${esc(c.id)}" style="${isMe ? 'background:var(--brass-light);border-color:var(--holly-red-dark)' : ''}">
                           ${img ? `<img src="${esc(img)}" alt="${esc(c.name)}" />` : `<span>${c.subjectType === 'pet' ? '🐾' : '🧸'}</span>`}
                           <span>${esc(c.name)}</span>
                         </button>`;
                     })
                     .join('')}
                 </div>
               </div>`
            : ''
        }
        ${
          myStats
            ? `<div class="fp-stats-pills" style="margin-bottom:9px">
                 <span class="fp-stat-pill">🏆 ${myStats.gamesWon || 0}W</span>
                 <span class="fp-stat-pill">🎯 ${myStats.answersHit || 0} ${(myStats.answersHit || 0) === 1 ? 'hit' : 'hits'}</span>
                 <span class="fp-stat-pill">⚡ ${myStats.buzzesWon || 0} buzz</span>
                 ${myStats.steals ? `<span class="fp-stat-pill">🔥 ${myStats.steals} ${myStats.steals === 1 ? 'steal' : 'steals'}</span>` : ''}
                 <span class="fp-stat-pill">⭐ ${myStats.pointsContributed || 0} pts</span>
               </div>`
            : ''
        }
        <div class="fp-team-grid">
          <button type="button" class="fp-team-btn t1${myTeamId === t1.id ? ' is-selected' : ''}" data-join-team="${t1.id}"${t1Full ? ' disabled' : ''}>
            <strong>${t1.emoji} ${esc(t1.name)}</strong>
            <small data-patch="p-t1-sub">${t1Full ? `🔒 Full (${maxTeam}/${maxTeam})` : `${t1.members.length}/${maxTeam} on podium`}</small>
            ${t1Names ? `<small style="opacity:0.85;font-size:10.5px;margin-top:2px" data-patch="p-t1-names">${esc(t1Names)}</small>` : ''}
          </button>
          <button type="button" class="fp-team-btn t2${myTeamId === t2.id ? ' is-selected' : ''}" data-join-team="${t2.id}"${t2Full ? ' disabled' : ''}>
            <strong>${t2.emoji} ${esc(t2.name)}</strong>
            <small data-patch="p-t2-sub">${t2Full ? `🔒 Full (${maxTeam}/${maxTeam})` : `${t2.members.length}/${maxTeam} on podium`}</small>
            ${t2Names ? `<small style="opacity:0.85;font-size:10.5px;margin-top:2px" data-patch="p-t2-names">${esc(t2Names)}</small>` : ''}
          </button>
        </div>
        ${
          myTeam
            ? feudState.phase === 'lobby'
              ? `<form id="fp-rename-form" class="fp-rename-row">
                   <input id="fp-team-name-input" class="field-input" maxlength="26" placeholder="Name your team..." value="${esc(myTeam.name)}" />
                   <button type="submit" class="btn-festive btn-brass" style="padding:7px 11px;font-size:12px">✏️ Rename</button>
                   <button id="fp-leave-team" type="button" class="btn-festive btn-cream" style="padding:7px 9px;font-size:11.5px" title="Leave team">Leave</button>
                 </form>`
              : `<div class="fp-rename-row" style="justify-content:space-between;align-items:center;padding:5px 8px;border-radius:10px;background:#f8f1e2;border:1px solid #d9c298;font-size:11.5px;color:var(--ink-soft)">
                   <span>🔒 Team name locked: <strong>${esc(myTeam.name)}</strong></span>
                   <button id="fp-leave-team" type="button" class="btn-festive btn-cream" style="padding:5px 9px;font-size:11px" title="Leave team">Leave</button>
                 </div>`
            : ''
        }
      </div>
    `;

    // LOBBY (Player View — NO 403 start button if another Host holds mic!)
    if (feudState.phase === 'lobby' && !isDirectorAlso) {
      const canQuickStart = !acc.hasMicClaimed;
      out += `
        <div class="fp-card" style="text-align:center">
          <div style="font-weight:800;font-size:15px;color:var(--holly-red-dark);margin-bottom:5px">
            ✨ Ready in the Green Room!
          </div>
          <p style="margin:0 0 10px;font-size:12.5px;color:var(--ink-soft)">
            ${
              canQuickStart
                ? 'Pick your team above! Tap Quick Start to auto-split & launch an Auto-Judge match, or tap Take Host Mic above to customize categories.'
                : `Waiting for ${esc(acc.micHolderName || 'the Host')} to start Round 1!`
            }
          </p>
          ${
            canQuickStart
              ? `<button id="fp-player-quickstart" type="button" class="btn-festive btn-brass" style="width:100%;padding:12px;font-size:15px">
                   ⚡ Quick Start Auto-Judge Match!
                 </button>`
              : ''
          }
        </div>
      `;
      return out;
    }

    // FACE-OFF: GIANT BUZZER OR ANSWER BOX!
    if (feudState.phase === 'faceoff') {
      const fo = feudState.faceoff || {};
      const myTeamBuzzed = myTeamId && fo.buzzedTeamId === myTeamId;
      const canBuzz =
        Boolean(myTeamId) &&
        fo.buzzerOpen &&
        (!fo.awaitingRebuttal || fo.rebuttalTeamId === myTeamId);

      if (fo.buzzerOpen) {
        out += `
          <div class="fp-buzzer-stage">
            <button id="fp-big-buzzer" type="button" class="fp-big-buzzer"${canBuzz ? '' : ' disabled'}>
              <span class="fp-buzzer-icon">🔔</span>
              <span class="fp-buzzer-label">${myTeamId ? 'BUZZ IN!' : 'PICK TEAM FIRST'}</span>
            </button>
            <div style="font-size:12px;color:var(--ink-soft);margin-top:8px;font-weight:700">
              Slam first to claim the Face-Off floor!
            </div>
          </div>
        `;
      } else if (myTeamBuzzed) {
        const rebuttalHint = fo.awaitingRebuttal
          ? `Beat #${(fo.firstRank ?? 1) + 1} to win the Face-Off!`
          : fo.firstTeamMissed
            ? 'Hit ANY answer on the board to win the Face-Off!'
            : 'Shout your answer out loud OR type it below!';
        out += `
          <div class="fp-card fp-highlight-gold">
            <div style="font-weight:800;font-size:15px;color:var(--holly-red-dark);margin-bottom:5px">
              ⚡ YOUR TEAM HAS THE FLOOR!
            </div>
            <p style="margin:0 0 8px;font-size:12.5px;color:var(--ink-soft)">${esc(rebuttalHint)}</p>
            <form id="fp-guess-form" class="fp-guess-row">
              <input id="fp-guess-input" class="field-input" placeholder="Type your guess..." autocomplete="off" />
              ${supportsVoiceInput() ? '<button type="button" class="fp-voice-btn" data-voice-target="fp-guess-input" title="Optional voice typing (uses your browser/device speech service — fills box to edit; typing always works)" aria-label="Optional voice typing">🎤</button>' : ''}
              <button type="submit" class="btn-festive btn-brass">Send 🎯</button>
            </form>
          </div>
        `;
      } else {
        out += `
          <div class="fp-card" style="text-align:center">
            <strong style="color:var(--holly-red-dark)">⚡ ${esc(fo.buzzedPlayer?.name || teamName(fo.buzzedTeamId))} has the floor!</strong>
            <div style="font-size:12.5px;color:var(--ink-soft);margin-top:4px">Watch the live board above — you may get a rebuttal shot!</div>
          </div>
        `;
      }
    }

    // PLAY OR PASS! (Strictly ONLY the winning team sees clickable buttons!)
    if (feudState.phase === 'play-or-pass') {
      const wonFaceoff = myTeamId && feudState.faceoff?.winnerTeamId === myTeamId;
      out += `
        <div class="fp-card fp-highlight-gold" style="text-align:center">
          <strong style="font-size:15px;color:var(--holly-red-dark)">
            ${wonFaceoff ? '🎯 YOU WON THE FACE-OFF!' : `🎯 ${esc(teamName(feudState.faceoff?.winnerTeamId))} won the Face-Off!`}
          </strong>
          ${
            wonFaceoff
              ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
                   <button id="fp-btn-play" type="button" class="btn-festive btn-pine">🔥 PLAY</button>
                   <button id="fp-btn-pass" type="button" class="btn-festive btn-brass">🎁 PASS</button>
                 </div>`
              : `<div style="font-size:12.5px;color:var(--ink-soft);margin-top:4px">Waiting on ${esc(teamName(feudState.faceoff?.winnerTeamId))} to call Play or Pass…</div>`
          }
        </div>
      `;
    }

    // MAIN PLAYING PHASE!
    if (feudState.phase === 'playing') {
      const myTurn = myTeamId && feudState.controllingTeamId === myTeamId;
      if (myTurn) {
        out += `
          <div class="fp-card fp-highlight-gold">
            <div style="font-weight:800;font-size:14.5px;color:var(--pine-dark);margin-bottom:6px">
              🔥 Your Team Controls the Board! (<span data-patch="pot">${feudState.roundPot}</span> pts in bank)
            </div>
            <form id="fp-guess-form" class="fp-guess-row">
              <input id="fp-guess-input" class="field-input" placeholder="Type your guess..." autocomplete="off" />
              ${supportsVoiceInput() ? '<button type="button" class="fp-voice-btn" data-voice-target="fp-guess-input" title="Optional voice typing (uses your browser/device speech service — fills box to edit; typing always works)" aria-label="Optional voice typing">🎤</button>' : ''}
              <button type="submit" class="btn-festive btn-brass">Guess 🎯</button>
            </form>
          </div>
        `;
      } else {
        out += `
          <div class="fp-card" style="text-align:center">
            <strong style="color:var(--ink-brown)">🤫 Huddle Up &amp; Prep Your Steal!</strong>
            <div style="font-size:12.5px;color:var(--ink-soft);margin-top:4px">
              If they hit 3 strikes, your team gets ONE shot to steal <strong data-patch="pot">${feudState.roundPot}</strong> points!
            </div>
          </div>
        `;
      }
    }

    // STEAL PHASE!
    if (feudState.phase === 'steal') {
      const isStealer = myTeamId && feudState.stealingTeamId === myTeamId;
      if (isStealer) {
        out += `
          <div class="fp-card fp-highlight-steal">
            <div style="font-weight:900;font-size:16px;color:#fff;margin-bottom:5px">
              🔥 ONE SHOT TO STEAL <span data-patch="pot">${feudState.roundPot}</span> POINTS!!
            </div>
            <p style="margin:0 0 9px;font-size:12.5px;color:rgba(255,247,232,0.92)">
              Agree on ONE answer with your team and lock it in!
            </p>
            <form id="fp-guess-form" class="fp-guess-row">
              <input id="fp-guess-input" class="field-input" placeholder="Your team's STEAL answer..." autocomplete="off" />
              ${supportsVoiceInput() ? '<button type="button" class="fp-voice-btn" data-voice-target="fp-guess-input" title="Optional voice typing (uses your browser/device speech service — fills box to edit; typing always works)" aria-label="Optional voice typing">🎤</button>' : ''}
              <button type="submit" class="btn-festive btn-brass">STEAL! 🔥</button>
            </form>
          </div>
        `;
      } else {
        out += `
          <div class="fp-card" style="text-align:center">
            <strong style="color:var(--holly-red-dark)">😬 Hold Your Breath!</strong>
            <div style="font-size:13px;color:var(--ink-soft);margin-top:4px">${esc(teamName(feudState.stealingTeamId))} is attempting a steal!</div>
          </div>
        `;
      }
    }

    // ROUND END (Casual Auto-Judge players can advance when no Host holds the mic; otherwise clean waiting message — ZERO 403 buttons!)
    if (feudState.phase === 'round-end' && !isDirectorAlso) {
      const isFinalRegular = feudState.roundNumber >= feudState.totalRounds;
      const isTied = t1.score === t2.score;
      const casualNextLabel = isFinalRegular
        ? isTied
          ? '⚡ Start Sudden Death Tiebreaker!'
          : feudState.fastMoneyEnabled
            ? '⚡ Start Fast Money Finale!'
            : '🏆 Crown Champions!'
        : `➡️ Start Round ${feudState.roundNumber + 1}`;
      out += `
        <div class="fp-card${acc.canAdvanceCasual ? ' fp-highlight-gold' : ''}" style="text-align:center">
          <strong style="font-size:15px;color:var(--pine-dark)">${esc(feudState.roundSummaryText || 'Round Complete!')}</strong>
          ${
            acc.canAdvanceCasual
              ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
                   ${!feudState.allRevealed ? '<button id="fp-casual-revall" type="button" class="btn-festive btn-cream" style="flex:1;padding:10px;font-size:13px">👀 Reveal Remaining</button>' : ''}
                   <button id="fp-casual-next" type="button" class="btn-festive btn-brass" style="flex:1;padding:11px;font-size:14px">${casualNextLabel}</button>
                 </div>`
              : `<div style="font-size:12.5px;color:var(--ink-soft);margin-top:6px">
                   ${
                     acc.hasMicClaimed
                       ? `Waiting for ${esc(acc.micHolderName || 'the Host')} to start the next round…`
                       : 'Waiting for the next round…'
                   }
                 </div>`
          }
        </div>
      `;
    }

    // FAST MONEY PLAYER VIEW (Strictly locked to active winning-team player; spectators see live board + clock!)
    if (feudState.phase === 'fast-money' && feudState.fastMoney && !isDirectorAlso) {
      const fm = feudState.fastMoney;
      const isRunning = fm.stage === 'p1-running' || fm.stage === 'p2-running';
      const activeCharId = fm.stage === 'p1-running' ? fm.player1CharId : fm.stage === 'p2-running' ? fm.player2CharId : null;
      const activePlayerName = fm.stage === 'p1-running' ? fm.player1Name : fm.stage === 'p2-running' ? fm.player2Name : '';
      const isMyFmTurn =
        isRunning &&
        (activeCharId ? ident.charId === activeCharId : myTeamId === fm.teamId);
      const activeQ = fm.questions[fm.activeIndex];
      const rem = getFastMoneyRemainingSeconds();

      out += `
        <div class="fp-card ${isMyFmTurn ? 'fp-highlight-gold' : ''}">
          <div class="fp-row-between" style="margin-bottom:8px">
            <div>
              <strong style="font-size:15px;color:var(--holly-red-dark)">⚡ FAST MONEY — ${esc(fm.teamName)}</strong>
              <div style="font-size:11.5px;font-weight:700;color:var(--ink-soft)">Total: <strong>${fm.totalScore} / 200</strong></div>
            </div>
            <div class="fp-fm-clock${rem <= 5 && isRunning ? ' is-urgent' : ''}" data-fp-fm-clock>${String(rem).padStart(2, '0')}s</div>
          </div>
          ${
            isMyFmTurn && activeQ
              ? `<div style="font-weight:800;font-size:14.5px;color:var(--ink-brown);margin-bottom:8px">
                   Q${fm.activeIndex + 1}/5: ${esc(activeQ.prompt)}
                 </div>
                 <form id="fp-fm-form" class="fp-guess-row">
                   <input id="fp-fm-input" class="field-input" placeholder="Fast answer (or 'pass')..." autocomplete="off" />
                   ${supportsVoiceInput() ? '<button type="button" class="fp-voice-btn" data-voice-target="fp-fm-input" title="Optional voice typing (uses your browser/device speech service — fills box to edit; typing always works)" aria-label="Optional voice typing">🎤</button>' : ''}
                   <button type="submit" class="btn-festive btn-brass">Lock ↵</button>
                 </form>`
              : `<div style="font-size:12.5px;color:var(--ink-soft);margin-bottom:8px;font-weight:700">
                   ${
                     isRunning
                       ? `👀 Live Spectator View — <strong>${esc(activePlayerName)}</strong> is on the clock! (Q${fm.activeIndex + 1}/5)`
                       : esc(feudState.lastEvent?.message || 'Watch the live Fast Money reveals!')
                   }
                 </div>
                 <div class="fp-fm-spec-grid">
                   <div>
                     <div class="fp-fm-spec-head">1. ${esc(fm.player1Name)} (${fm.p1Score})</div>
                     ${fm.p1Entries.map((e, i) => `<div class="fp-fm-spec-row"><span>${i + 1}. ${esc(e.text || '…')}</span><strong>${e.revealed ? e.points : '—'}</strong></div>`).join('')}
                   </div>
                   <div>
                     <div class="fp-fm-spec-head">2. ${esc(fm.player2Name)} (${fm.p2Score})</div>
                     ${fm.p2Entries.map((e, i) => `<div class="fp-fm-spec-row"><span>${i + 1}. ${esc(e.text || '…')}</span><strong>${e.revealed ? e.points : '—'}</strong></div>`).join('')}
                   </div>
                 </div>`
          }
        </div>
      `;
    }

    // VICTORY (Casual Auto-Judge players can launch Rematch / Sudden Death when no Host holds mic — ZERO 403 buttons!)
    if (feudState.phase === 'victory' && !isDirectorAlso) {
      const mvp = feudState.matchMvp;
      const isTie = t1.score === t2.score;
      out += `
        <div class="fp-card${acc.canAdvanceCasual ? ' fp-highlight-gold' : ''}" style="text-align:center">
          <div style="font-size:40px">${isTie ? '🤝' : '🏆'}</div>
          <strong style="font-size:16px;color:var(--holly-red-dark)">${esc(feudState.lastEvent?.message || (isTie ? "It's a Tie!" : 'Champions Crowned!'))}</strong>
          ${
            mvp
              ? `<div style="margin-top:8px;padding:7px 10px;border-radius:12px;background:#fff8e2;border:1.5px solid var(--brass-gold);font-size:12.5px;font-weight:800;color:var(--ink-brown)">
                   🌟 Game MVP: ${esc(mvp.name)} (${mvp.pointsContributed} pts • ${mvp.answersHit} hits${mvp.steals ? ` • ${mvp.steals} steal` : ''})
                 </div>`
              : ''
          }
          ${
            acc.canAdvanceCasual
              ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:11px">
                   ${isTie ? '<button id="fp-casual-tie" type="button" class="btn-festive btn-pine" style="flex:1;padding:11px">⚡ Sudden Death Tiebreaker!</button>' : ''}
                   <button id="fp-casual-again" type="button" class="btn-festive btn-brass" style="flex:1;padding:11px">🔄 Play Another Game!</button>
                 </div>`
              : `<div style="margin-top:10px;font-size:12.5px;color:var(--ink-soft)">
                   ${
                     acc.hasMicClaimed
                       ? `Waiting for ${esc(acc.micHolderName || 'the Host')} to start a new game!`
                       : 'Tap 🎤 Take Host Mic above to start a rematch or Sudden Death!'
                   }
                 </div>`
          }
        </div>
      `;
    }

    // Live Crowd Cheer / Heckle Reaction Bubbles!
    if (feudState.phase !== 'lobby') {
      out += `
        <div class="fp-card">
          <div style="font-size:12px;font-weight:800;color:var(--pine-dark);margin-bottom:7px">
            💬 Pop a Reaction Bubble Above Your Character!
          </div>
          <div class="fp-react-grid">
            ${REACTIONS.map((r) => `<button type="button" class="fp-react-btn" data-react="${esc(r)}">${esc(r)}</button>`).join('')}
          </div>
        </div>
      `;
    }

    return out;
  }

  // Independent Solo Practice state (works anytime without interrupting TVs!)
  let practiceMode = false;
  let practiceBoard = null;
  let practiceScore = 0;
  let practiceStrikes = 0;
  let practiceFeedback = '';
  let practiceSeenIds = [];

  async function loadPracticeBoard() {
    const excl = practiceSeenIds.slice(-18).join(',');
    const res = await fetch(
      `/api/feud/practice?village=${encodeURIComponent(ctx.villageSlug)}&category=all&exclude=${encodeURIComponent(excl)}`,
      { credentials: 'same-origin', cache: 'no-store' }
    );
    const data = await res.json();
    if (!res.ok || !data.board) throw new Error(data.error || 'Could not load practice survey');
    practiceBoard = data.board;
    practiceStrikes = 0;
    practiceFeedback = '';
    if (practiceBoard.id && !practiceSeenIds.includes(practiceBoard.id)) {
      practiceSeenIds.push(practiceBoard.id);
    }
    practiceMode = true;
    renderInteractiveRegion(true);
  }

  function renderPracticeCardHtml() {
    if (!practiceBoard) return '';
    const answers = practiceBoard.answers || [];
    const allRevealed = answers.length > 0 && answers.every((a) => a.revealed);
    return `
      <div class="fp-card fp-highlight-gold" id="fp-practice-card">
        <div class="fp-row-between" style="margin-bottom:8px;gap:6px">
          <strong style="font-size:14px;color:var(--holly-red-dark)">🎮 Solo Practice Board</strong>
          <span style="font-size:12px;font-weight:800;color:var(--pine-dark)">⭐ ${practiceScore} pts • ✕ ${practiceStrikes}/3</span>
        </div>
        <div style="font-size:11.5px;font-weight:800;color:var(--pine-dark);margin-bottom:4px">
          ${practiceBoard.categoryMeta?.emoji || '🎯'} ${esc(practiceBoard.categoryMeta?.name || 'Holiday Survey')} • Plays right on your phone
        </div>
        <div style="font-size:15px;font-weight:800;color:var(--ink-brown);margin-bottom:10px;line-height:1.35">
          ${esc(practiceBoard.prompt)}
        </div>
        <div style="display:grid;grid-template-columns:1fr;gap:6px;margin-bottom:10px">
          ${answers
            .map((a) =>
              a.revealed
                ? `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 11px;border-radius:10px;background:#eef9f2;border:1.5px solid #2b8a57;font-size:13px;font-weight:800;color:#143e28">
                     <span>#${a.index + 1} ${esc(a.text)}</span>
                     <span style="background:#1c6e42;color:#fff;padding:2px 8px;border-radius:999px;font-size:12px">${a.points}</span>
                   </div>`
                : `<div style="display:flex;justify-content:space-between;align-items:center;padding:8px 11px;border-radius:10px;background:#fff8eb;border:1.5px dashed rgba(160,120,60,0.45);font-size:12.5px;font-weight:700;color:var(--ink-soft)">
                     <span>Answer #${a.index + 1}</span>
                     <span>? pts</span>
                   </div>`
            )
            .join('')}
        </div>
        ${
          practiceFeedback
            ? `<div style="font-size:12.5px;font-weight:800;margin-bottom:8px;color:${practiceFeedback.startsWith('✕') ? 'var(--holly-red-dark)' : 'var(--pine-dark)'}">${esc(practiceFeedback)}</div>`
            : ''
        }
        ${
          !allRevealed
            ? `<form id="fp-practice-form" class="fp-guess-row" style="margin-bottom:8px">
                 <input id="fp-practice-input" class="field-input" placeholder="Type a holiday survey guess..." autocomplete="off" />
                 <button type="submit" class="btn-festive btn-brass">Guess 🎯</button>
               </form>`
            : ''
        }
        <div style="display:flex;gap:7px;flex-wrap:wrap">
          ${!allRevealed ? '<button id="fp-practice-reveal" type="button" class="btn-festive btn-cream" style="flex:1;font-size:12px;padding:7px 10px">👀 Reveal Answers</button>' : ''}
          <button id="fp-practice-next" type="button" class="btn-festive btn-pine" style="flex:1;font-size:12px;padding:7px 10px">➡️ Next Question</button>
          <button id="fp-practice-exit" type="button" class="btn-festive btn-cream" style="font-size:12px;padding:7px 10px">Back</button>
        </div>
      </div>
    `;
  }

  // =========================================================================
  // IDLE SCREEN (ZERO DEAD-ENDS — ANY FAMILY MEMBER CAN LAUNCH OR PRACTICE!)
  // =========================================================================
  function renderIdleHtml(ident) {
    if (practiceMode && practiceBoard) return renderPracticeCardHtml();
    const title = feudState?.brandingTitle || 'Holiday Feud';
    return `
      <div class="fp-card fp-highlight-gold" style="text-align:center">
        <div style="font-size:40px;margin-bottom:4px">🎄✨🎯</div>
        <h3 style="margin:0 0 6px;font-family:var(--font-display);color:var(--holly-red-dark)">Ready for ${esc(title)}?</h3>
        <p style="margin:0 0 12px;font-size:13px;color:var(--ink-soft);line-height:1.4">
          Play live on the living-room TV or remotely on phones anywhere — complete with classic Holiday Feud survey boards!
        </p>
        <button id="fp-idle-quickstart" type="button" class="btn-festive btn-brass" style="width:100%;padding:13px;font-size:15.5px;margin-bottom:8px">
          ⚡ Quick Start Game (Auto-Split &amp; Play!)
        </button>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
          <button id="fp-idle-open" type="button" class="btn-festive btn-pine" style="padding:10px;font-size:13px">
            🎬 Open Lobby
          </button>
          <button id="fp-idle-host" type="button" class="btn-festive btn-cream" style="padding:10px;font-size:13px">
            🎤 Host as MC
          </button>
        </div>
        <button id="fp-idle-practice" type="button" class="btn-festive btn-cream" style="width:100%;padding:9px;font-size:13px">
          🎮 Solo Practice Round (Play Alone on Phone)
        </button>
        ${
          !ident
            ? `<div style="margin-top:9px;font-size:11.5px;color:var(--ink-soft)">Tip: You can pick or sculpt your character right after opening!</div>`
            : ''
        }
      </div>
    `;
  }

  // =========================================================================
  // IN-PLACE PATCHING VS STRUCTURAL RE-RENDER OF #fp-interactive-region
  // =========================================================================
  function computeInteractiveKey(ident, mode) {
    if (!feudState) return 'loading';
    if (!feudState.active) {
      return `idle:${ident?.charId || ''}:${mode}:${practiceMode ? `p:${practiceBoard?.id || ''}:${practiceScore}:${practiceStrikes}:${(practiceBoard?.answers || []).filter((a) => a.revealed).length}` : '0'}`;
    }
    const acc = getAccess();
    const fo = feudState.faceoff || {};
    const fm = feudState.fastMoney || {};
    const pg = hostSheet?.pendingGuess || null;
    const [t1, t2] = feudState.teams;
    const t1Ready = t1.members.length > 0 ? 1 : 0;
    const t2Ready = t2.members.length > 0 ? 1 : 0;
    // Notice: intentionally EXCLUDES roundPot, scores, strikes, revealedIndices, lastEvent so typing NEVER drops!
    return [
      mode,
      feudState.phase,
      ident?.charId || '',
      myTeamId || '',
      acc.canDirect ? 1 : 0,
      acc.canMc ? 1 : 0,
      acc.hasMicClaimed ? 1 : 0,
      acc.canAdvanceCasual ? 1 : 0,
      feudState.judgeMode,
      feudState.totalRounds,
      feudState.fastMoneyEnabled ? 1 : 0,
      (feudState.categories || []).join(','),
      (feudState.availableCategories || []).length,
      t1Ready,
      t2Ready,
      feudState.currentQuestion?.id || '',
      feudState.allRevealed ? 1 : 0,
      fo.buzzerOpen ? 1 : 0,
      fo.buzzedTeamId || '',
      fo.awaitingRebuttal ? 1 : 0,
      fo.firstTeamMissed ? 1 : 0,
      fo.winnerTeamId || '',
      feudState.controllingTeamId || '',
      feudState.stealingTeamId || '',
      fm.stage || '',
      fm.activeIndex ?? '',
      fm.player1CharId || '',
      fm.player2CharId || '',
      pg?.id || '',
      showCharPicker ? 1 : 0,
      showHostTools ? 1 : 0,
      showSwapTeams ? 1 : 0,
      openFmOverrideKey || '',
      armedConfirm?.id || '',
      // In MC mode, re-render cue card list when tiles flip so flipped buttons disable cleanly
      mode === 'mc' ? (feudState.currentQuestion?.answers || []).map((a) => (a.revealed ? '1' : '0')).join('') : '',
      // In FM reveal, re-render when reveal count or points change
      fm.stage === 'p1-reveal' || fm.stage === 'p2-reveal'
        ? `${fm.p1Entries?.map((e) => `${e.revealed ? 1 : 0}:${e.points}`).join(',')}|${fm.p2Entries?.map((e) => `${e.revealed ? 1 : 0}:${e.points}`).join(',')}`
        : '',
    ].join('|');
  }

  function hasFocusedInputInInteractive() {
    const container = document.getElementById('fp-interactive-region');
    const active = document.activeElement;
    if (!container || !active) return false;
    const tag = active.tagName;
    return (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') && container.contains(active);
  }

  function patchInteractiveInPlace(t1, t2) {
    const container = document.getElementById('fp-interactive-region');
    if (!container || !feudState) return;
    const maxTeam = feudState.maxTeamSize || 25;
    const t1Names = (t1.members || []).map((m) => m.name.split(/\s+/)[0]).join(', ');
    const t2Names = (t2.members || []).map((m) => m.name.split(/\s+/)[0]).join(', ');

    container.querySelectorAll('[data-patch="pot"]').forEach((n) => {
      n.textContent = String(feudState.roundPot || 0);
    });
    container.querySelectorAll('[data-patch="t1-count"]').forEach((n) => {
      n.textContent = String(t1.members.length);
    });
    container.querySelectorAll('[data-patch="t2-count"]').forEach((n) => {
      n.textContent = String(t2.members.length);
    });
    container.querySelectorAll('[data-patch="t1-names"]').forEach((n) => {
      n.textContent = t1Names || `Tap ${t1.emoji} below`;
    });
    container.querySelectorAll('[data-patch="t2-names"]').forEach((n) => {
      n.textContent = t2Names || `Tap ${t2.emoji} below`;
    });
    container.querySelectorAll('[data-patch="adj-t1"]').forEach((n) => {
      n.textContent = String(t1.score);
    });
    container.querySelectorAll('[data-patch="adj-t2"]').forEach((n) => {
      n.textContent = String(t2.score);
    });
    const undoBtn = container.querySelector('[data-patch="undo-btn"]');
    if (undoBtn) {
      undoBtn.disabled = !feudState.canUndo;
      undoBtn.style.opacity = feudState.canUndo ? '' : '0.5';
      undoBtn.textContent = `↩️ ${feudState.lastUndoLabel ? `Undo: ${feudState.lastUndoLabel}` : 'Undo Last Action'}`;
    }
    // Patch lobby/swap roster list without touching #fh-char-search input!
    const rosterList = document.getElementById('fh-roster-list');
    if (rosterList) {
      rosterList.innerHTML = renderRosterChipsInnerHtml(t1, t2, rosterSearchQuery);
      wireRosterPickButtons(rosterList);
    }
    const swapList = document.getElementById('fh-swap-roster-list');
    if (swapList) {
      swapList.innerHTML = renderRosterChipsInnerHtml(t1, t2, '');
      wireRosterPickButtons(swapList);
    }
    const startBtn = document.getElementById('fh-start');
    if (startBtn) {
      const ready = t1.members.length > 0 && t2.members.length > 0;
      startBtn.disabled = !ready;
      startBtn.style.opacity = ready ? '' : '0.55';
      startBtn.textContent = ready ? '🎬 Start Round 1 Face-Off!' : '👥 Assign 1+ Player to Both Teams';
    }
    // Update player team button counts
    const t1Sub = container.querySelector('[data-patch="p-t1-sub"]');
    if (t1Sub) t1Sub.textContent = `${t1.members.length}/${maxTeam} on podium`;
    const t2Sub = container.querySelector('[data-patch="p-t2-sub"]');
    if (t2Sub) t2Sub.textContent = `${t2.members.length}/${maxTeam} on podium`;
  }

  function ensureShell() {
    const root = document.getElementById('feud-phone-root');
    if (!root) return false;
    if (shellMounted && document.getElementById('fp-interactive-region')) return true;
    root.innerHTML = `
      <div id="fp-shell" class="fp-shell">
        <div id="fp-header-region"></div>
        <div id="fp-micbar-region"></div>
        <div id="fp-scoreboard-region"></div>
        <div id="fp-phasebanner-region"></div>
        <div id="fp-board-region"></div>
        <div id="fp-interactive-region"></div>
        <div id="fp-topics-region"></div>
        <div id="fp-stats-region"></div>
        <div id="feud-phone-status" class="status-banner" role="status" aria-live="polite"></div>
      </div>
    `;
    shellMounted = true;
    lastInteractiveKey = null;
    lastTopicsKey = null;
    return true;
  }

  function render({ forceInteractive = false } = {}) {
    updateTabBadge();
    if (!ensureShell()) return;

    if (!feudState) {
      document.getElementById('fp-interactive-region').innerHTML =
        '<div style="text-align:center;padding:24px;font-weight:700">Loading Family Feud…</div>';
      return;
    }

    syncMyTeamFromState();
    const ident = getActiveCharacter();
    const [t1, t2] = feudState.teams;
    const myTeam = feudState.teams.find((t) => t.id === myTeamId) || null;
    const mode = getEffectiveViewMode();

    // Always patch non-input regions live!
    renderHeaderRegion();
    renderMicBarRegion();
    renderScoreboardRegion();
    renderPhaseBannerRegion();
    renderBoardRegion();
    renderTopicsRegion();
    renderStatsRegion();

    const interactiveEl = document.getElementById('fp-interactive-region');
    const nextKey = computeInteractiveKey(ident, mode);

    // Protect focused mobile inputs from unnecessary teardown!
    if (!forceInteractive && nextKey === lastInteractiveKey) {
      patchInteractiveInPlace(t1, t2);
      syncFastMoneyClock();
      return;
    }

    // Also protect active team-name or lobby inputs if user is typing and phase didn't leave lobby
    const focused = hasFocusedInputInInteractive() ? document.activeElement : null;
    if (
      !forceInteractive &&
      focused &&
      (focused.id === 'fh-char-search' ||
        focused.id === 'fh-rename-t1' ||
        focused.id === 'fh-rename-t2' ||
        focused.id === 'fp-team-name-input' ||
        focused.id === 'fh-score-custom') &&
      lastInteractiveKey &&
      lastInteractiveKey.split('|')[1] === feudState.phase
    ) {
      patchInteractiveInPlace(t1, t2);
      syncFastMoneyClock();
      return;
    }

    let html = '';
    if (!feudState.active) {
      html = renderIdleHtml(ident);
    } else if (mode === 'mc') {
      html = renderMcConsoleHtml(t1, t2);
    } else if (mode === 'director') {
      if (feudState.phase === 'lobby' || feudState.phase === 'fast-money') {
        html = renderDirectorControlsHtml(t1, t2);
      } else {
        // Director plays along seamlessly AND keeps spoiler-free director controls right at hand!
        html =
          renderDirectorControlsHtml(t1, t2) +
          (ident ? renderPlayerControllerHtml(ident, t1, t2, myTeam, { isDirectorAlso: true }) : renderCharacterGateHtml());
      }
    } else if (!ident) {
      html = renderCharacterGateHtml();
    } else {
      html = renderPlayerControllerHtml(ident, t1, t2, myTeam);
    }

    interactiveEl.innerHTML = html;
    lastInteractiveKey = nextKey;
    wireInteractiveEvents(ident, t1, t2);
    syncFastMoneyClock();

    // Restore status banner text
    const stEl = document.getElementById('feud-phone-status');
    if (stEl) {
      stEl.className = statusMsg ? `status-banner is-show ${statusErr ? 'is-error' : 'is-ok'}` : 'status-banner';
      stEl.textContent = statusMsg;
    }
  }

  // =========================================================================
  // EVENT WIRING FOR #fp-interactive-region (ZERO SWALLOWED ERRORS!)
  // =========================================================================
  function wireRosterPickButtons(scopeEl) {
    if (!scopeEl) return;
    scopeEl.querySelectorAll('[data-fh-pick-char]').forEach((btn) => {
      btn.onclick = async () => {
        const charId = btn.dataset.fhPickChar;
        const teamId = btn.dataset.fhPickTeam;
        const team = feudState.teams.find((t) => t.id === teamId);
        const alreadyOn = Boolean(team?.members?.some((m) => m.charId === charId));
        try {
          if (alreadyOn) await api('leave-team', { charId });
          else await api('join-team', { teamId, charId });
          setStatus('');
        } catch (err) {
          playPhoneSfx('feud-duplicate');
          setStatus(err.message, true);
        }
      };
    });
  }

  function wireInteractiveEvents(ident, t1, t2) {
    const scope = document.getElementById('fp-interactive-region');
    if (!scope) return;

    // Idle launch buttons
    const idleQuick = document.getElementById('fp-idle-quickstart');
    if (idleQuick) {
      idleQuick.onclick = async () => {
        const id = getActiveCharacter();
        try {
          await api('quick-start', { claimDirector: true, charId: id?.charId || null, playerName: id?.name || null });
          setStatus('⚡ Game LIVE! Slam the buzzer for Round 1!', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const idleOpen = document.getElementById('fp-idle-open');
    if (idleOpen) {
      idleOpen.onclick = () => api('open').then(() => setStatus('🎬 Lobby open! Pick teams & categories!', false)).catch((e) => setStatus(e.message, true));
    }
    const idleHost = document.getElementById('fp-idle-host');
    if (idleHost) {
      idleHost.onclick = async () => {
        const id = getActiveCharacter();
        try {
          await api('take-mic', { mode: 'mc', charId: id?.charId || null, playerName: id?.name || null });
          await api('open');
          setStatus('🎤 Opened Lobby in Live MC Mode!', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const idlePractice = document.getElementById('fp-idle-practice');
    if (idlePractice) {
      idlePractice.onclick = () => loadPracticeBoard().catch((e) => setStatus(e.message, true));
    }
    const practiceForm = document.getElementById('fp-practice-form');
    if (practiceForm) {
      practiceForm.onsubmit = async (e) => {
        e.preventDefault();
        const inp = document.getElementById('fp-practice-input');
        const guess = inp?.value.trim();
        if (!guess || !practiceBoard) return;
        const revealedIndices = (practiceBoard.answers || []).filter((a) => a.revealed).map((a) => a.index);
        try {
          const res = await fetch(`/api/feud/practice/guess?village=${encodeURIComponent(ctx.villageSlug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ questionId: practiceBoard.id, text: guess, revealedIndices }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Guess failed');
          if (inp) inp.value = '';
          if (data.matched && Number.isInteger(data.index)) {
            practiceBoard.answers[data.index] = { index: data.index, revealed: true, text: data.text, points: data.points };
            practiceScore += Number(data.points || 0);
            playPhoneSfx('feud-ding');
          } else if (!data.duplicate) {
            practiceStrikes = Math.min(3, practiceStrikes + 1);
            playPhoneSfx('feud-strike');
          }
          practiceFeedback = data.message || '';
          renderInteractiveRegion(true);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const practiceRev = document.getElementById('fp-practice-reveal');
    if (practiceRev) {
      practiceRev.onclick = async () => {
        if (!practiceBoard) return;
        try {
          const res = await fetch(`/api/feud/practice/guess?village=${encodeURIComponent(ctx.villageSlug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ questionId: practiceBoard.id, revealAll: true }),
          });
          const data = await res.json();
          if (res.ok && Array.isArray(data.answers)) {
            practiceBoard.answers = data.answers;
            practiceFeedback = '👀 Full board revealed! Try another question!';
            renderInteractiveRegion(true);
          }
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const practiceNext = document.getElementById('fp-practice-next');
    if (practiceNext) {
      practiceNext.onclick = () => loadPracticeBoard().catch((e) => setStatus(e.message, true));
    }
    const practiceExit = document.getElementById('fp-practice-exit');
    if (practiceExit) {
      practiceExit.onclick = () => {
        practiceMode = false;
        renderInteractiveRegion(true);
      };
    }

    // Character Gate & Switcher
    const goStudio = document.getElementById('fp-go-studio');
    if (goStudio) goStudio.onclick = () => ctx.openStudioTab();
    const togglePicker = document.getElementById('fp-toggle-char-picker');
    if (togglePicker) {
      togglePicker.onclick = () => {
        showCharPicker = !showCharPicker;
        render({ forceInteractive: true });
      };
    }
    scope.querySelectorAll('[data-claim-char]').forEach((btn) => {
      btn.onclick = () => {
        showCharPicker = false;
        ctx.selectChar(btn.dataset.claimChar);
        setStatus('');
      };
    });

    // Team Join / Rename / Leave
    scope.querySelectorAll('[data-join-team]').forEach((btn) => {
      btn.onclick = async () => {
        const teamId = btn.dataset.joinTeam;
        const id = getActiveCharacter();
        if (!id) return setStatus('Pick or sculpt your character first!', true);
        try {
          await api('join-team', {
            teamId,
            playerId: id.playerId,
            charId: id.charId,
            name: id.name,
            heroUrl: id.heroUrl,
            subjectType: id.subjectType,
          });
          myTeamId = teamId;
          try { localStorage.setItem(TEAM_STORAGE_KEY(), teamId); } catch (_) {}
          setStatus('');
        } catch (err) {
          playPhoneSfx('feud-duplicate');
          setStatus(err.message, true);
        }
      };
    });

    const renameForm = document.getElementById('fp-rename-form');
    if (renameForm) {
      renameForm.onsubmit = async (e) => {
        e.preventDefault();
        const inp = document.getElementById('fp-team-name-input');
        const name = inp?.value.trim();
        const id = getActiveCharacter();
        if (!name || !myTeamId || !id) return;
        try {
          await api('rename-team', { teamId: myTeamId, charId: id.charId, name });
          if (inp) inp.blur();
          setStatus(`✏️ Team renamed to “${name}”!`, false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }

    const leaveBtn = document.getElementById('fp-leave-team');
    if (leaveBtn) {
      leaveBtn.onclick = async () => {
        const id = getActiveCharacter();
        if (!id) return;
        try {
          await api('leave-team', { charId: id.charId });
          myTeamId = null;
          setStatus('Stepped off the podium — your spot is open!', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }

    const playerQuickStart = document.getElementById('fp-player-quickstart');
    if (playerQuickStart) {
      playerQuickStart.onclick = async () => {
        const id = getActiveCharacter();
        try {
          await api('quick-start', { claimDirector: true, charId: id?.charId || null, playerName: id?.name || null });
          setStatus('⚡ Match started in Auto-Judge Mode! Hands on buzzers!', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }

    // Face-Off Buzzer
    const bigBuzz = document.getElementById('fp-big-buzzer');
    if (bigBuzz) {
      bigBuzz.onclick = async () => {
        const id = getActiveCharacter();
        if (!id) return setStatus('Pick your character first to buzz in!', true);
        if (navigator.vibrate) navigator.vibrate(65);
        playPhoneSfx('feud-buzz');
        try {
          const res = await api('buzz', { teamId: myTeamId, playerName: id.name, charId: id.charId });
          if (res.accepted) setStatus('⚡ YOU BUZZED IN FIRST! Shout or type your guess!', false);
          else setStatus('Too slow — someone beat you to the buzzer!', true);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }

    // Play or Pass (Winning team)
    const playBtn = document.getElementById('fp-btn-play');
    if (playBtn) {
      playBtn.onclick = () => {
        const id = getActiveCharacter();
        api('play-or-pass', { decision: 'play', charId: id?.charId }).catch((e) => setStatus(e.message, true));
      };
    }
    const passBtn = document.getElementById('fp-btn-pass');
    if (passBtn) {
      passBtn.onclick = () => {
        const id = getActiveCharacter();
        api('play-or-pass', { decision: 'pass', charId: id?.charId }).catch((e) => setStatus(e.message, true));
      };
    }

    // Player Guess Form
    const guessForm = document.getElementById('fp-guess-form');
    if (guessForm) {
      guessForm.onsubmit = async (e) => {
        e.preventDefault();
        const inp = document.getElementById('fp-guess-input');
        const text = inp?.value.trim();
        if (!text) return;
        const id = getActiveCharacter();
        if (!id) return setStatus('Pick your character first to guess!', true);
        inp.value = '';
        try {
          const res = await api('guess', { teamId: myTeamId, playerName: id.name, charId: id.charId, text });
          if (res.outcome === 'hit') {
            playPhoneSfx('feud-ding');
            setStatus('🎉 ON THE BOARD!!', false);
          } else if (res.outcome === 'strike') {
            playPhoneSfx('feud-strike');
            setStatus('❌ Not on the board!', true);
          } else if (res.outcome === 'duplicate') {
            playPhoneSfx('feud-duplicate');
            setStatus('🔁 Already up there — try another!', true);
          } else {
            setStatus('🎤 Sent to the Host MC!', false);
          }
        } catch (err) {
          playPhoneSfx('feud-duplicate');
          setStatus(err.message, true);
        }
      };
    }

    // Fast Money Answer Form (Host or Active Player)
    const fmForm = document.getElementById('fp-fm-form');
    if (fmForm) {
      fmForm.onsubmit = async (e) => {
        e.preventDefault();
        const inp = document.getElementById('fp-fm-input');
        const text = inp?.value.trim();
        if (!text) return;
        const id = getActiveCharacter();
        const isHostView = getEffectiveViewMode() !== 'player';
        if (!isHostView && !id) return setStatus('Pick your character first to play Fast Money!', true);
        inp.value = '';
        try {
          const res = await api('fast-money/answer', {
            text,
            charId: id?.charId || null,
            isHostOverride: isHostView,
          });
          if (res.duplicate) {
            playPhoneSfx('feud-duplicate');
            setStatus('🚨 UH-UH! Player 1 already said that — try another!', true);
          } else {
            setStatus('');
          }
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }

    const fmPassBtn = document.getElementById('fh-fm-pass');
    if (fmPassBtn) {
      fmPassBtn.onclick = () =>
        api('fast-money/answer', { text: 'pass', isHostOverride: true }).catch((e) => setStatus(e.message, true));
    }

    // 1-Tap Quick-Pick Fast Money Buttons (Host MC Mode!)
    scope.querySelectorAll('[data-fm-qp]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const res = await api('fast-money/answer', { text: btn.dataset.fmQp, isHostOverride: true });
          if (res.duplicate) {
            playPhoneSfx('feud-duplicate');
            setStatus('🚨 UH-UH! Player 1 already said that — pick another!', true);
          } else {
            setStatus('');
          }
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    });

    // Fast Money P1/P2 Pickers
    const selP1 = document.getElementById('fh-fm-select-p1');
    if (selP1) {
      selP1.onchange = () =>
        api('fast-money/select-players', { player1CharId: selP1.value }).catch((e) => setStatus(e.message, true));
    }
    const selP2 = document.getElementById('fh-fm-select-p2');
    if (selP2) {
      selP2.onchange = () =>
        api('fast-money/select-players', { player2CharId: selP2.value }).catch((e) => setStatus(e.message, true));
    }

    // Fast Money 1-Tap Point Override Controls
    scope.querySelectorAll('[data-fm-ovr-toggle]').forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.fmOvrToggle;
        openFmOverrideKey = openFmOverrideKey === key ? null : key;
        render({ forceInteractive: true });
      };
    });
    scope.querySelectorAll('[data-fm-ovr-set]').forEach((btn) => {
      btn.onclick = async () => {
        const [pNum, idx] = btn.dataset.fmOvrSet.split(':').map(Number);
        const pts = Number(btn.dataset.fmOvrVal);
        openFmOverrideKey = null;
        try {
          await api('fast-money/reveal', { playerNum: pNum, index: idx, overridePoints: pts });
          setStatus(`✏️ Set P${pNum} Q${idx + 1} to ${pts} pts!`, false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    });
    scope.querySelectorAll('[data-fm-ovr-form]').forEach((form) => {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const [pNum, idx] = form.dataset.fmOvrForm.split(':').map(Number);
        const inp = form.querySelector('input');
        const pts = Number(inp?.value);
        if (!Number.isFinite(pts) || pts < 0 || pts > 100) return setStatus('Enter points between 0 and 100.', true);
        openFmOverrideKey = null;
        try {
          await api('fast-money/reveal', { playerNum: pNum, index: idx, overridePoints: pts });
          setStatus(`✏️ Set P${pNum} Q${idx + 1} to ${pts} pts!`, false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    });

    // Live Crowd Reactions
    scope.querySelectorAll('[data-react]').forEach((btn) => {
      btn.onclick = () => {
        const id = getActiveCharacter();
        if (!id) return setStatus('Pick your character first to react!', true);
        api('react', {
          teamId: myTeamId || 'team-1',
          charId: id.charId,
          playerName: id.name,
          text: btn.dataset.react,
        }).catch((e) => setStatus(e.message, true));
      };
    });

    // Host Lobby Controls
    const fhQuick = document.getElementById('fh-quick-start');
    if (fhQuick) {
      fhQuick.onclick = () => {
        const team1Name = document.getElementById('fh-rename-t1')?.value.trim();
        const team2Name = document.getElementById('fh-rename-t2')?.value.trim();
        api('quick-start', { team1Name, team2Name })
          .then(() => setStatus('⚡ Game ON! Hands on buzzers!', false))
          .catch((e) => setStatus(e.message, true));
      };
    }
    scope.querySelectorAll('[data-fh-cat]').forEach((btn) => {
      btn.onclick = () => {
        const cid = btn.dataset.fhCat;
        let next;
        if (cid === 'all') {
          next = ['all'];
        } else {
          const cur = new Set((feudState.categories || []).filter((x) => x !== 'all'));
          if (cur.has(cid)) cur.delete(cid);
          else cur.add(cid);
          next = cur.size ? [...cur] : ['all'];
        }
        api('config', { categories: next }).catch((e) => setStatus(e.message, true));
      };
    });
    const fhRounds = document.getElementById('fh-opt-rounds');
    if (fhRounds) {
      fhRounds.onchange = () =>
        api('config', { totalRounds: Number(fhRounds.value) }).catch((e) => setStatus(e.message, true));
    }
    const fhOptFm = document.getElementById('fh-opt-fm');
    if (fhOptFm) {
      fhOptFm.onclick = () =>
        api('config', { fastMoneyEnabled: !feudState.fastMoneyEnabled }).catch((e) => setStatus(e.message, true));
    }
    const fhMode = document.getElementById('fh-mode-toggle');
    if (fhMode) {
      fhMode.onclick = () =>
        api('config', { judgeMode: feudState.judgeMode === 'host' ? 'hybrid' : 'host' }).catch((e) => setStatus(e.message, true));
    }
    const fhMcJudge = document.getElementById('fh-mc-judge-toggle');
    if (fhMcJudge) {
      fhMcJudge.onclick = () => {
        const nextMode = feudState.judgeMode === 'host' ? 'hybrid' : 'host';
        api('config', { judgeMode: nextMode })
          .then(() =>
            setStatus(
              nextMode === 'host'
                ? '🎤 Phone guesses now come to your MC Cue Card for review first!'
                : '🤖 Phone guesses now Auto-Score instantly (you can still tap answers/Strike anytime)!',
              false
            )
          )
          .catch((e) => setStatus(e.message, true));
      };
    }

    // Optional Browser Voice Dictation (uses browser/device speech service; typing always available)
    scope.querySelectorAll('[data-voice-target]').forEach((btn) => {
      btn.onclick = () => startVoiceDictation(btn.dataset.voiceTarget, btn);
    });

    // Casual Unhosted Round-End & Victory Advance Controls
    const casualRevAll = document.getElementById('fp-casual-revall');
    if (casualRevAll) casualRevAll.onclick = () => api('reveal-all').catch((e) => setStatus(e.message, true));
    const casualNext = document.getElementById('fp-casual-next');
    if (casualNext) {
      casualNext.onclick = () =>
        api('next-round', { expectedRoundNumber: feudState?.roundNumber }).catch((e) => setStatus(e.message, true));
    }
    const casualTie = document.getElementById('fp-casual-tie');
    if (casualTie) casualTie.onclick = () => api('tiebreaker').catch((e) => setStatus(e.message, true));
    const casualAgain = document.getElementById('fp-casual-again');
    if (casualAgain) {
      casualAgain.onclick = () =>
        api('reset')
          .then(() => setStatus('🔄 Fresh game ready in the Lobby!', false))
          .catch((e) => setStatus(e.message, true));
    }
    const fhSaveNames = document.getElementById('fh-save-names');
    if (fhSaveNames) {
      fhSaveNames.onclick = async () => {
        const team1Name = document.getElementById('fh-rename-t1')?.value.trim();
        const team2Name = document.getElementById('fh-rename-t2')?.value.trim();
        try {
          await api('config', { team1Name, team2Name });
          setStatus('✏️ Team names saved!', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const fhSuggest = document.getElementById('fh-suggest-names');
    if (fhSuggest) {
      fhSuggest.onclick = async () => {
        try {
          const data = await api('suggest-names', { preset: 'suggest', apply: true });
          const s = data?.suggestions;
          setStatus(s ? `✨ Suggested: ${s.team1Name} vs ${s.team2Name}!` : '✨ Team names updated!', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const fhPresetClassic = document.getElementById('fh-preset-classic');
    if (fhPresetClassic) {
      fhPresetClassic.onclick = async () => {
        try {
          await api('suggest-names', { preset: 'classic', apply: true });
          setStatus('🍪 Set to Team Gingerbread vs 🍬 Team Peppermint!', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const fhApplyIdea = document.getElementById('fh-apply-idea');
    if (fhApplyIdea && feudState?.suggestedTeamNames) {
      fhApplyIdea.onclick = async () => {
        try {
          await api('config', {
            team1Name: feudState.suggestedTeamNames.team1Name,
            team2Name: feudState.suggestedTeamNames.team2Name,
          });
          setStatus('✨ Roster team names applied!', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const fhSearch = document.getElementById('fh-char-search');
    if (fhSearch) {
      fhSearch.oninput = () => {
        rosterSearchQuery = fhSearch.value;
        const list = document.getElementById('fh-roster-list');
        if (list) {
          list.innerHTML = renderRosterChipsInnerHtml(t1, t2, rosterSearchQuery);
          wireRosterPickButtons(list);
        }
      };
    }
    wireRosterPickButtons(document.getElementById('fh-roster-list'));
    wireRosterPickButtons(document.getElementById('fh-swap-roster-list'));

    const fhDraft = document.getElementById('fh-draft');
    if (fhDraft) fhDraft.onclick = () => api('auto-draft').catch((e) => setStatus(e.message, true));
    const fhClear = document.getElementById('fh-clear-teams');
    if (fhClear) fhClear.onclick = () => api('clear-teams').catch((e) => setStatus(e.message, true));
    const fhStart = document.getElementById('fh-start');
    if (fhStart) {
      fhStart.onclick = () => {
        const team1Name = document.getElementById('fh-rename-t1')?.value.trim();
        const team2Name = document.getElementById('fh-rename-t2')?.value.trim();
        api('start', { team1Name, team2Name }).catch((e) => setStatus(e.message, true));
      };
    }

    // MC Reveal / Strike / Dismiss / Buzz / Play-Pass
    scope.querySelectorAll('[data-host-reveal]').forEach((btn) => {
      btn.onclick = () => {
        playPhoneSfx('feud-ding');
        api('reveal', { answerIndex: Number(btn.dataset.hostReveal) }).catch((e) => setStatus(e.message, true));
      };
    });
    const fhStrike = document.getElementById('fh-strike');
    if (fhStrike) {
      fhStrike.onclick = () => {
        playPhoneSfx('feud-strike');
        api('strike').catch((e) => setStatus(e.message, true));
      };
    }
    const fhReject = document.getElementById('fh-reject-strike');
    if (fhReject) {
      fhReject.onclick = () => {
        playPhoneSfx('feud-strike');
        api('strike', { guessText: hostSheet?.pendingGuess?.text }).catch((e) => setStatus(e.message, true));
      };
    }
    const fhDupDismiss = document.getElementById('fh-dup-dismiss');
    if (fhDupDismiss) {
      fhDupDismiss.onclick = () => {
        playPhoneSfx('feud-duplicate');
        api('dismiss-guess', { asDuplicate: true })
          .then(() => setStatus('🔁 Marked Already on Board (no strike).', false))
          .catch((e) => setStatus(e.message, true));
      };
    }
    const fhPlainDismiss = document.getElementById('fh-plain-dismiss');
    if (fhPlainDismiss) {
      fhPlainDismiss.onclick = () =>
        api('dismiss-guess', { asDuplicate: false })
          .then(() => setStatus('Dismissed guess (no strike).', false))
          .catch((e) => setStatus(e.message, true));
    }
    const fhBuzzT1 = document.getElementById('fh-buzz-t1');
    if (fhBuzzT1) {
      fhBuzzT1.onclick = () => {
        playPhoneSfx('feud-buzz');
        api('buzz', { teamId: 'team-1', playerName: t1.name, isHostOverride: true }).catch((e) => setStatus(e.message, true));
      };
    }
    const fhBuzzT2 = document.getElementById('fh-buzz-t2');
    if (fhBuzzT2) {
      fhBuzzT2.onclick = () => {
        playPhoneSfx('feud-buzz');
        api('buzz', { teamId: 'team-2', playerName: t2.name, isHostOverride: true }).catch((e) => setStatus(e.message, true));
      };
    }
    for (const rid of ['fh-reset-buzz', 'fh-reset-buzz-tool']) {
      const el = document.getElementById(rid);
      if (el) el.onclick = () => api('reset-buzzer').catch((e) => setStatus(e.message, true));
    }
    const fhCallPlay = document.getElementById('fh-call-play');
    if (fhCallPlay) {
      fhCallPlay.onclick = () => api('play-or-pass', { decision: 'play', isHostOverride: true }).catch((e) => setStatus(e.message, true));
    }
    const fhCallPass = document.getElementById('fh-call-pass');
    if (fhCallPass) {
      fhCallPass.onclick = () => api('play-or-pass', { decision: 'pass', isHostOverride: true }).catch((e) => setStatus(e.message, true));
    }
    const fhRevAll = document.getElementById('fh-reveal-all');
    if (fhRevAll) fhRevAll.onclick = () => api('reveal-all').catch((e) => setStatus(e.message, true));
    const fhSkip = document.getElementById('fh-skip');
    if (fhSkip) fhSkip.onclick = () => api('skip-question').catch((e) => setStatus(e.message, true));
    const fhAwardT1 = document.getElementById('fh-award-t1');
    if (fhAwardT1) fhAwardT1.onclick = () => api('award-round', { teamId: 'team-1' }).catch((e) => setStatus(e.message, true));
    const fhAwardT2 = document.getElementById('fh-award-t2');
    if (fhAwardT2) fhAwardT2.onclick = () => api('award-round', { teamId: 'team-2' }).catch((e) => setStatus(e.message, true));
    const fhNextRd = document.getElementById('fh-next-rd');
    if (fhNextRd) {
      fhNextRd.onclick = () =>
        api('next-round', { expectedRoundNumber: feudState?.roundNumber }).catch((e) => setStatus(e.message, true));
    }
    const fhTie = document.getElementById('fh-tiebreaker');
    if (fhTie) fhTie.onclick = () => api('tiebreaker').catch((e) => setStatus(e.message, true));

    // Fast Money Host Buttons
    const fhFmP1 = document.getElementById('fh-fm-p1');
    if (fhFmP1) fhFmP1.onclick = () => api('fast-money/begin-turn', { playerNum: 1 }).catch((e) => setStatus(e.message, true));
    const fhFmP2 = document.getElementById('fh-fm-p2');
    if (fhFmP2) fhFmP2.onclick = () => api('fast-money/begin-turn', { playerNum: 2 }).catch((e) => setStatus(e.message, true));
    const fhFmStop = document.getElementById('fh-fm-stop');
    if (fhFmStop) fhFmStop.onclick = () => api('fast-money/finish-turn').catch((e) => setStatus(e.message, true));
    const fhFmRev1 = document.getElementById('fh-fm-rev1');
    if (fhFmRev1) fhFmRev1.onclick = () => api('fast-money/reveal', { revealAll: false }).catch((e) => setStatus(e.message, true));
    const fhFmRevAll = document.getElementById('fh-fm-revall');
    if (fhFmRevAll) fhFmRevAll.onclick = () => api('fast-money/reveal', { revealAll: true }).catch((e) => setStatus(e.message, true));
    const fhFinish = document.getElementById('fh-finish');
    if (fhFinish) fhFinish.onclick = () => api('finish').catch((e) => setStatus(e.message, true));
    const fhFmSkipTrophy = document.getElementById('fh-fm-skip-trophy');
    if (fhFmSkipTrophy) {
      fhFmSkipTrophy.onclick = () => {
        if (!isArmed('fm-skip-trophy')) return armTwoTap('fm-skip-trophy', '⚠️ Tap Skip again to jump straight to the Trophy Ceremony.');
        clearArmed();
        api('finish').catch((e) => setStatus(e.message, true));
      };
    }

    // Host Tools Drawer (Undo, Score Fix, Swap Teams, Cues, Two-Tap Destructive Confirmations!)
    const undoBtn = document.getElementById('fh-undo-btn');
    if (undoBtn) {
      undoBtn.onclick = async () => {
        try {
          const res = await api('undo');
          setStatus(`↩️ Undid: ${res.undone}`, false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const toggleTools = document.getElementById('fh-toggle-tools');
    if (toggleTools) {
      toggleTools.onclick = () => {
        showHostTools = !showHostTools;
        render({ forceInteractive: true });
      };
    }
    const toggleSwap = document.getElementById('fh-toggle-swap');
    if (toggleSwap) {
      toggleSwap.onclick = () => {
        showSwapTeams = !showSwapTeams;
        render({ forceInteractive: true });
      };
    }
    scope.querySelectorAll('[data-adj-team]').forEach((btn) => {
      btn.onclick = () =>
        api('adjust-score', { teamId: btn.dataset.adjTeam, delta: Number(btn.dataset.adjDelta) })
          .then(() => setStatus('🎛️ Score updated!', false))
          .catch((e) => setStatus(e.message, true));
    });
    const customScoreForm = document.getElementById('fh-custom-score-form');
    if (customScoreForm) {
      customScoreForm.onsubmit = async (e) => {
        e.preventDefault();
        const tid = document.getElementById('fh-score-team')?.value;
        const inp = document.getElementById('fh-score-custom');
        const delta = Number(inp?.value);
        if (!Number.isFinite(delta) || delta === 0) return setStatus('Enter a non-zero point delta (e.g. 25 or -10).', true);
        if (inp) inp.value = '';
        try {
          await api('adjust-score', { teamId: tid, delta });
          setStatus(`🎛️ Score adjusted by ${delta > 0 ? `+${delta}` : delta}!`, false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }

    const wireVoiceSelect = (el) => {
      if (!el) return;
      el.onchange = () => {
        const voiceId = el.value;
        api('host-voice', { voiceId })
          .then((res) => {
            const v = res?.voice;
            setStatus(v ? `${v.emoji || '🎙️'} TV Host Voice set to ${v.name} (synced across all TVs)!` : '🎙️ TV Host Voice updated!', false);
          })
          .catch((e) => setStatus(e.message, true));
      };
    };
    wireVoiceSelect(document.getElementById('fh-opt-voice'));
    wireVoiceSelect(document.getElementById('fh-tools-voice'));

    const fhCueRead = document.getElementById('fh-cue-read');
    if (fhCueRead) {
      fhCueRead.onclick = () =>
        api('speak', { kind: 'read-question', includeQuip: true })
          .then(() => setStatus('🔊 Broadcast host reading question across all TVs!', false))
          .catch((e) => setStatus(e.message, true));
    }
    const fhCueApplause = document.getElementById('fh-cue-applause');
    if (fhCueApplause) {
      fhCueApplause.onclick = () =>
        api('cue', { cue: 'applause' })
          .then(() => setStatus('👏 Studio applause cued!', false))
          .catch((e) => setStatus(e.message, true));
    }

    // Two-tap confirmations for destructive controls
    const fhFm = document.getElementById('fh-fast-money');
    if (fhFm) {
      fhFm.onclick = () => {
        if (!isArmed('skip-fm')) return armTwoTap('skip-fm', '⚠️ Tap again to skip straight to Fast Money.');
        clearArmed();
        api('fast-money/start').catch((e) => setStatus(e.message, true));
      };
    }
    const fhResetDirect = document.getElementById('fh-reset-lobby');
    if (fhResetDirect) {
      fhResetDirect.onclick = () =>
        api('reset')
          .then(() => setStatus('🔄 Ready for a fresh game in the Lobby!', false))
          .catch((e) => setStatus(e.message, true));
    }
    const fhReset2 = document.getElementById('fh-reset-lobby2');
    if (fhReset2) {
      fhReset2.onclick = () => {
        if (!isArmed('reset-game')) return armTwoTap('reset-game', '⚠️ Tap again to confirm Reset & return to Lobby.');
        clearArmed();
        api('reset')
          .then(() => setStatus('🔄 Back in Lobby — edit teams or tap Start Round 1!', false))
          .catch((e) => setStatus(e.message, true));
      };
    }
    const fhClose = document.getElementById('fh-close-tv');
    if (fhClose) {
      fhClose.onclick = () => {
        if (!isArmed('exit-village')) return armTwoTap('exit-village', '⚠️ Tap again to confirm Exit back to Village.');
        clearArmed();
        api('close')
          .then(() => setStatus('🎄 Exited back to the Village!', false))
          .catch((e) => setStatus(e.message, true));
      };
    }

    // Optional AI Custom Topic (strictly hidden when ENABLE_DIRECT_GEMINI_API=false!)
    const fhAiBtn = document.getElementById('fh-ai-create');
    if (fhAiBtn) {
      fhAiBtn.onclick = async () => {
        const inp = document.getElementById('fh-ai-topic');
        const topic = inp?.value.trim();
        if (!topic) return setStatus('Type a topic first!', true);
        if (inp) inp.value = '';
        fhAiBtn.disabled = true;
        setStatus('✨ Crafting custom Family Feud board…', false);
        try {
          await api('custom-question', { topic });
          setStatus('✨ Custom Survey Board is LIVE!', false);
        } catch (err) {
          setStatus(err.message, true);
        } finally {
          fhAiBtn.disabled = false;
        }
      };
    }
  }

  // =========================================================================
  // SYNC & LIFECYCLE
  // =========================================================================
  async function onSync(nextFeud, nextAccess = null) {
    if (!nextFeud) return;
    feudState = nextFeud;
    if (nextAccess) {
      feudAccess = nextAccess;
      if (ctx.setFeudAccess) ctx.setFeudAccess(nextAccess);
    }
    if (feudState.fastMoney?.serverNow) {
      fmServerOffsetMs = feudState.fastMoney.serverNow - Date.now();
    }
    if (getEffectiveViewMode() === 'mc' && getAccess().canMc) {
      await fetchHostSheet();
    } else {
      hostSheet = null;
    }
    render();
  }

  async function pullLatestFeud() {
    try {
      const res = await fetch(`/api/feud?village=${encodeURIComponent(ctx.villageSlug)}`, {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!res.ok) return;
      const data = await res.json();
      const accessChanged = JSON.stringify(data.feudAccess || null) !== JSON.stringify(feudAccess || null);
      if (data.feud && (!feudState || data.feud.updatedAt !== feudState.updatedAt || accessChanged)) {
        await onSync(data.feud, data.feudAccess || null);
      }
    } catch (_) {}
  }

  function init(options) {
    ctx = { ...ctx, ...options };
    if (options.initialFeudAccess) feudAccess = options.initialFeudAccess;
    try {
      myTeamId = localStorage.getItem(TEAM_STORAGE_KEY()) || null;
    } catch (_) {}
    if (options.initialFeud) {
      feudState = options.initialFeud;
      if (feudState.fastMoney?.serverNow) {
        fmServerOffsetMs = feudState.fastMoney.serverNow - Date.now();
      }
      render();
    }
    setInterval(pullLatestFeud, 3000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) pullLatestFeud();
    });
  }

  return { init, onSync, render };
})();
