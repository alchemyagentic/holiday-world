// North Pole Nashville Holiday Feud — Mobile Phone Buzzer, Player Controller & Secret Host MC Console

window.HolidayFeudPhone = (function () {
  let ctx = {
    villageSlug: 'holiday-world',
    getActiveChar: () => null,
    getAllChars: () => [],
    openStudioTab: () => {},
    selectChar: () => {},
  };

  let feudState = null;
  let hostSheet = null;
  let hostMode = false;
  let myTeamId = null;
  let statusMsg = '';
  let statusErr = false;
  let showCharPicker = false;
  let prevFmSlotKey = null;
  let skipRestoreInputId = null;

  const PHONE_SFX = {};
  let phoneAudioCtx = null;

  const TEAM_STORAGE_KEY = () => `holiday_feud_team_${ctx.villageSlug}`;

  const REACTIONS = [
    '👏 Good Answer!',
    '😬 Oof!',
    '🔥 Steal It!',
    '🎸 Yeehaw!',
    '😂 No Way!',
    '❄️ Brutal!',
  ];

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

  function esc(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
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

  async function api(path, body = {}) {
    const res = await fetch(`/api/feud/${path}?village=${encodeURIComponent(ctx.villageSlug)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ village: ctx.villageSlug, ...body }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Action failed');
    if (data.feud) {
      feudState = data.feud;
      if (hostMode) await fetchHostSheet();
      render();
    }
    return data;
  }

  async function fetchHostSheet() {
    try {
      const res = await fetch(`/api/feud/host-sheet?village=${encodeURIComponent(ctx.villageSlug)}`);
      const data = await res.json();
      if (data.hostSheet) hostSheet = data.hostSheet;
    } catch (_) {}
  }

  function setStatus(msg, isErr = false) {
    statusMsg = msg;
    statusErr = isErr;
    const el = document.getElementById('feud-phone-status');
    if (el) {
      el.className = msg ? `status-banner is-show ${isErr ? 'is-error' : 'is-ok'}` : 'status-banner';
      el.textContent = msg || '';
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

  function renderStatsCardHtml() {
    const lb = feudState?.leaderboard;
    if (!lb || (!lb.players?.length && !lb.teams?.length && !lb.gamesPlayed)) return '';

    let html = `<div class="fp-card">`;
    html += `
      <div class="fp-row-between" style="margin-bottom:8px">
        <strong style="font-size:13.5px;color:var(--holly-red-dark)">🏆 Tonight's Feud Stats &amp; Leaders</strong>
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
    return html;
  }

  function render() {
    updateTabBadge();
    const root = document.getElementById('feud-phone-root');
    if (!root) return;

    if (!feudState) {
      root.innerHTML = '<div style="text-align:center;padding:24px;font-weight:700">Loading North Pole Holiday Feud…</div>';
      return;
    }

    // Preserve active phone text input value/caret across background WebSocket syncs
    const curFmSlotKey =
      feudState.phase === 'fast-money' && feudState.fastMoney
        ? `${feudState.fastMoney.stage}:${feudState.fastMoney.activeIndex}`
        : null;
    const fmSlotChanged = curFmSlotKey !== prevFmSlotKey;
    prevFmSlotKey = curFmSlotKey;

    const PRESERVED_IDS = new Set([
      'fp-guess-input',
      'fp-fm-input',
      'fp-team-name-input',
      'fh-rename-t1',
      'fh-rename-t2',
      'fh-ai-topic',
    ]);
    const activeEl = document.activeElement;
    let savedInput = null;
    if (activeEl && PRESERVED_IDS.has(activeEl.id) && activeEl.id !== skipRestoreInputId) {
      if (!(activeEl.id === 'fp-fm-input' && fmSlotChanged)) {
        savedInput = {
          id: activeEl.id,
          value: activeEl.value,
          start: activeEl.selectionStart,
          end: activeEl.selectionEnd,
        };
      }
    }
    skipRestoreInputId = null;

    syncMyTeamFromState();
    const ident = getActiveCharacter();
    const [t1, t2] = feudState.teams;
    const myTeam = feudState.teams.find((t) => t.id === myTeamId) || null;

    let html = `
      <div class="feud-phone-top">
        <div>
          <strong style="font-family:var(--font-display);font-size:18px;color:var(--holly-red-dark)">🎯 North Pole Holiday Feud</strong>
          <div style="font-size:12px;color:var(--ink-soft);font-weight:600">
            ${feudState.active ? '📡 LIVE on the Big TV!' : 'Teens & Adults • Up to 5 per Team • Character Required'}
          </div>
        </div>
        <button id="fp-toggle-host" type="button" class="btn-festive ${hostMode ? 'btn-brass' : 'btn-cream'}" style="padding:6px 12px;font-size:12px">
          ${hostMode ? '🎤 Host ON' : '🎤 Host MC'}
        </button>
      </div>
    `;

    // Scoreboard Strip
    html += `
      <div class="fp-scoreboard">
        <div class="fp-score-box team-1${feudState.controllingTeamId === t1.id ? ' is-active' : ''}">
          <span class="fp-score-name">${t1.emoji} ${esc(t1.name)}</span>
          <strong class="fp-score-num">${t1.score}</strong>
        </div>
        <div class="fp-pot-chip">
          <small>${feudState.phase === 'fast-money' ? 'FAST $' : feudState.roundNumber ? `RD ${feudState.roundNumber}` : 'LOBBY'}</small>
          <strong>${feudState.phase === 'fast-money' ? feudState.fastMoney?.totalScore || 0 : feudState.roundPot || 0}</strong>
        </div>
        <div class="fp-score-box team-2${feudState.controllingTeamId === t2.id ? ' is-active' : ''}">
          <span class="fp-score-name">${t2.emoji} ${esc(t2.name)}</span>
          <strong class="fp-score-num">${t2.score}</strong>
        </div>
      </div>
    `;

    if (!feudState.active) {
      html += `
        <div class="fp-card" style="text-align:center">
          <div style="font-size:38px;margin-bottom:4px">🎸🎄🏈</div>
          <h3 style="margin:0 0 6px;font-family:var(--font-display);color:var(--holly-red-dark)">Ready for Family Feud?</h3>
          <p style="margin:0 0 12px;font-size:13px;color:var(--ink-soft)">
            Launch the 1960s North Pole Opry Game Show right onto the Big TV! Sculpted village characters (up to ${feudState.maxTeamSize || 5} per team) step right up to the podiums!
          </p>
          <button id="fp-launch-tv" type="button" class="btn-festive btn-brass" style="width:100%;padding:13px;font-size:16px">
            🎬 Launch Holiday Feud on TV!
          </button>
        </div>
      `;
      html += renderStatsCardHtml();
    } else if (hostMode) {
      html += renderHostConsoleHtml();
    } else if (!ident) {
      html += renderCharacterGateHtml();
      html += renderStatsCardHtml();
    } else {
      html += renderPlayerControllerHtml(ident, t1, t2, myTeam);
      html += renderStatsCardHtml();
    }

    html += `<div id="feud-phone-status" class="status-banner${statusMsg ? ` is-show ${statusErr ? 'is-error' : 'is-ok'}` : ''}">${esc(statusMsg)}</div>`;
    root.innerHTML = html;
    wireRenderedEvents(ident);

    if (savedInput) {
      const restored = document.getElementById(savedInput.id);
      if (restored) {
        restored.value = savedInput.value;
        restored.focus();
        try { restored.setSelectionRange(savedInput.start, savedInput.end); } catch (_) {}
      }
    }
  }

  function renderCharacterGateHtml() {
    const allChars = ctx.getAllChars() || [];
    let out = `
      <div id="fp-char-gate" class="fp-char-gate">
        <div style="font-size:44px;line-height:1">🧸🎯</div>
        <h3>Sculpt Your Character to Play!</h3>
        <p style="margin:0 0 12px;font-size:13px;color:var(--ink-soft)">
          Only sculpted North Pole Nashville characters can step onto the Holiday Feud podiums, slam the buzzer, name their team, and earn Hall of Fame stats!
        </p>
        <button id="fp-go-studio" type="button" class="btn-festive btn-brass" style="width:100%;padding:13px;font-size:15.5px">
          ✨ Sculpt My Holiday Character →
        </button>
    `;

    if (allChars.length) {
      out += `
        <div style="margin-top:12px;padding-top:10px;border-top:1.5px dashed rgba(180,145,95,0.5)">
          <div style="font-size:12px;font-weight:800;color:var(--pine-dark)">Already sculpted on another phone? Tap your character:</div>
          <div class="fp-claim-row">
            ${allChars
              .map((c) => {
                const img = (c.frames && c.frames.idle) || c.heroUrl;
                return `
                  <button type="button" class="fp-claim-chip" data-claim-char="${esc(c.id)}">
                    ${img ? `<img src="${esc(img)}" alt="${esc(c.name)}" />` : '<span>🧸</span>'}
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

  function renderPlayerControllerHtml(ident, t1, t2, myTeam) {
    const maxTeam = feudState.maxTeamSize || 5;
    const t1Full = t1.members.length >= maxTeam && myTeamId !== t1.id;
    const t2Full = t2.members.length >= maxTeam && myTeamId !== t2.id;
    const allChars = ctx.getAllChars() || [];
    const myStats = (feudState.leaderboard?.players || []).find((p) => p.charId === ident.charId) || null;
    const t1Names = (t1.members || []).map((m) => m.name.split(/\s+/)[0]).join(', ');
    const t2Names = (t2.members || []).map((m) => m.name.split(/\s+/)[0]).join(', ');
    let out = '';

    // Identity + Character Switcher + Team Picker + Team Rename Card
    out += `
      <div class="fp-card">
        <div class="fp-row-between" style="margin-bottom:8px;gap:6px">
          <span style="display:inline-flex;align-items:center;gap:7px;font-size:13px;font-weight:700;color:var(--pine-dark);min-width:0">
            ${ident.heroUrl ? `<img class="fp-lb-avatar" src="${esc(ident.heroUrl)}" alt="${esc(ident.name)}" />` : '🧸'}
            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">Playing as <strong>${esc(ident.name)}</strong></span>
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
                           ${img ? `<img src="${esc(img)}" alt="${esc(c.name)}" />` : '<span>🧸</span>'}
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
                 <span class="fp-stat-pill">🎯 ${myStats.answersHit || 0} hits</span>
                 <span class="fp-stat-pill">⚡ ${myStats.buzzesWon || 0} buzz</span>
                 ${myStats.steals ? `<span class="fp-stat-pill">🔥 ${myStats.steals} steal</span>` : ''}
                 <span class="fp-stat-pill">⭐ ${myStats.pointsContributed || 0} pts</span>
               </div>`
            : ''
        }
        <div class="fp-team-grid">
          <button type="button" class="fp-team-btn t1${myTeamId === t1.id ? ' is-selected' : ''}" data-join-team="${t1.id}"${t1Full ? ' disabled' : ''}>
            <strong>${t1.emoji} ${esc(t1.name)}</strong>
            <small>${t1Full ? `🔒 Full (${maxTeam}/${maxTeam})` : `${t1.members.length}/${maxTeam} on podium`}</small>
            ${t1Names ? `<small style="opacity:0.85;font-size:10.5px;margin-top:2px">${esc(t1Names)}</small>` : ''}
          </button>
          <button type="button" class="fp-team-btn t2${myTeamId === t2.id ? ' is-selected' : ''}" data-join-team="${t2.id}"${t2Full ? ' disabled' : ''}>
            <strong>${t2.emoji} ${esc(t2.name)}</strong>
            <small>${t2Full ? `🔒 Full (${maxTeam}/${maxTeam})` : `${t2.members.length}/${maxTeam} on podium`}</small>
            ${t2Names ? `<small style="opacity:0.85;font-size:10.5px;margin-top:2px">${esc(t2Names)}</small>` : ''}
          </button>
        </div>
        ${
          myTeam
            ? `<form id="fp-rename-form" class="fp-rename-row">
                 <input id="fp-team-name-input" class="field-input" maxlength="22" placeholder="Name your team..." value="${esc(myTeam.name)}" />
                 <button type="submit" class="btn-festive btn-brass" style="padding:7px 11px;font-size:12px">✏️ Rename</button>
                 <button id="fp-leave-team" type="button" class="btn-festive btn-cream" style="padding:7px 9px;font-size:11.5px" title="Free up your podium spot">Leave</button>
               </form>`
            : ''
        }
      </div>
    `;

    // Lobby Waiting Screen
    if (feudState.phase === 'lobby') {
      const teamsReady = t1.members.length > 0 && t2.members.length > 0;
      out += `
        <div class="fp-card" style="text-align:center">
          <div style="font-weight:800;font-size:15px;color:var(--holly-red-dark);margin-bottom:6px">
            ✨ Waiting in the Green Room!
          </div>
          <p style="margin:0 0 10px;font-size:13px;color:var(--ink-soft)">
            Pick your team &amp; name it above (up to ${maxTeam} per side)! Once both teams have at least 1 player, hit Start!
          </p>
          <button id="fp-player-start" type="button" class="btn-festive btn-brass" style="width:100%;${teamsReady ? '' : 'opacity:0.55'}"${teamsReady ? '' : ' disabled'}>
            ${teamsReady ? '🎬 Start Round 1 Face-Off!' : '👥 Need 1+ Player on Both Teams'}
          </button>
        </div>
      `;
      return out;
    }

    // Current Survey Question Prompt
    if (feudState.currentQuestion) {
      const q = feudState.currentQuestion;
      out += `
        <div class="fp-question-card">
          <div class="fp-q-cat">${q.categoryMeta?.emoji || '🎯'} ${esc(q.categoryMeta?.name || 'Survey')} • ${feudState.multiplier > 1 ? `${feudState.multiplier}X POINTS!` : `Round ${feudState.roundNumber}`}</div>
          <div class="fp-q-prompt">${esc(q.prompt)}</div>
          <div class="fp-mini-strikes">
            ${[1, 2, 3].map((n) => `<span class="fp-x${feudState.strikes >= n ? ' is-lit' : ''}">✕</span>`).join('')}
          </div>
        </div>
      `;
    }

    // FACE-OFF: GIANT BUZZER!
    if (feudState.phase === 'faceoff') {
      const fo = feudState.faceoff;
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
              Slam first to steal the Face-Off floor!
            </div>
          </div>
        `;
      } else if (myTeamBuzzed) {
        out += `
          <div class="fp-card fp-highlight-gold">
            <div style="font-weight:800;font-size:15px;color:var(--holly-red-dark);margin-bottom:6px">
              ⚡ YOUR TEAM HAS THE FLOOR!
            </div>
            <p style="margin:0 0 8px;font-size:12.5px;color:var(--ink-soft)">
              Shout your answer out loud OR type it below!
            </p>
            <form id="fp-guess-form" class="fp-guess-row">
              <input id="fp-guess-input" class="field-input" placeholder="Type your guess..." autocomplete="off" />
              <button type="submit" class="btn-festive btn-brass">Send 🎯</button>
            </form>
          </div>
        `;
      } else {
        out += `
          <div class="fp-card" style="text-align:center">
            <strong style="color:var(--holly-red-dark)">⚡ ${esc(fo.buzzedPlayer?.name || 'Other team')} buzzed in first!</strong>
            <div style="font-size:12.5px;color:var(--ink-soft);margin-top:4px">Watch the Big TV — you may get a rebuttal shot!</div>
          </div>
        `;
      }
    }

    // PLAY OR PASS!
    if (feudState.phase === 'play-or-pass') {
      const wonFaceoff = myTeamId && feudState.faceoff.winnerTeamId === myTeamId;
      out += `
        <div class="fp-card fp-highlight-gold" style="text-align:center">
          <strong style="font-size:15px;color:var(--holly-red-dark)">
            ${wonFaceoff ? '🎯 YOU WON THE FACE-OFF!' : '🎯 Face-Off Decided!'}
          </strong>
          ${
            wonFaceoff
              ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px">
                   <button id="fp-btn-play" type="button" class="btn-festive btn-pine">🔥 PLAY</button>
                   <button id="fp-btn-pass" type="button" class="btn-festive btn-brass">🎁 PASS</button>
                 </div>`
              : `<div style="font-size:13px;color:var(--ink-soft);margin-top:4px">Waiting on Play or Pass decision…</div>`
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
              🔥 Your Team Controls the Board! (${feudState.roundPot} pts in bank)
            </div>
            <form id="fp-guess-form" class="fp-guess-row">
              <input id="fp-guess-input" class="field-input" placeholder="Type your guess..." autocomplete="off" />
              <button type="submit" class="btn-festive btn-brass">Guess 🎯</button>
            </form>
          </div>
        `;
      } else {
        out += `
          <div class="fp-card" style="text-align:center">
            <strong style="color:var(--ink-brown)">🤫 Huddle Up &amp; Prep Your Steal!</strong>
            <div style="font-size:12.5px;color:var(--ink-soft);margin-top:4px">
              If they hit 3 strikes, your team gets ONE shot to steal <strong>${feudState.roundPot} points</strong>!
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
              🔥 ONE SHOT TO STEAL ${feudState.roundPot} POINTS!!
            </div>
            <p style="margin:0 0 9px;font-size:12.5px;color:rgba(255,247,232,0.92)">
              Agree on ONE answer with your team and lock it in!
            </p>
            <form id="fp-guess-form" class="fp-guess-row">
              <input id="fp-guess-input" class="field-input" placeholder="Your team's STEAL answer..." autocomplete="off" />
              <button type="submit" class="btn-festive btn-brass">STEAL! 🔥</button>
            </form>
          </div>
        `;
      } else {
        out += `
          <div class="fp-card" style="text-align:center">
            <strong style="color:var(--holly-red-dark)">😬 Hold Your Breath!</strong>
            <div style="font-size:13px;color:var(--ink-soft);margin-top:4px">The other team is attempting a steal!</div>
          </div>
        `;
      }
    }

    // ROUND END!
    if (feudState.phase === 'round-end') {
      out += `
        <div class="fp-card" style="text-align:center">
          <strong style="font-size:15px;color:var(--pine-dark)">${esc(feudState.roundSummaryText || 'Round Complete!')}</strong>
          <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:10px">
            ${!feudState.allRevealed ? '<button id="fp-rev-all" type="button" class="btn-festive btn-cream" style="font-size:13px">👀 Reveal All</button>' : ''}
            <button id="fp-next-rd" type="button" class="btn-festive btn-brass" style="font-size:13.5px">
              ${feudState.roundNumber >= feudState.totalRounds ? '⚡ Finale!' : '➡️ Next Round'}
            </button>
          </div>
        </div>
      `;
    }

    // FAST MONEY PHONE KEYPAD!
    if (feudState.phase === 'fast-money' && feudState.fastMoney) {
      const fm = feudState.fastMoney;
      const isRunning = fm.stage === 'p1-running' || fm.stage === 'p2-running';
      const activeQ = fm.questions[fm.activeIndex];
      out += `
        <div class="fp-card fp-highlight-gold">
          <div style="font-weight:900;font-size:15px;color:var(--holly-red-dark);margin-bottom:4px">
            ⚡ FAST MONEY — ${esc(fm.teamName)} (${fm.totalScore} / 200)
          </div>
          ${
            isRunning && activeQ
              ? `<div style="font-weight:700;font-size:14px;margin-bottom:8px">Q${fm.activeIndex + 1}/5: ${esc(activeQ.prompt)}</div>
                 <form id="fp-fm-form" class="fp-guess-row">
                   <input id="fp-fm-input" class="field-input" placeholder="Fast answer (or 'pass')..." autocomplete="off" />
                   <button type="submit" class="btn-festive btn-brass">Lock ↵</button>
                 </form>`
              : `<div style="font-size:13px;color:var(--ink-soft)">Watch the Big TV for Fast Money reveals!</div>`
          }
        </div>
      `;
    }

    // VICTORY!
    if (feudState.phase === 'victory') {
      const mvp = feudState.matchMvp;
      const isTie = t1.score === t2.score;
      out += `
        <div class="fp-card" style="text-align:center">
          <div style="font-size:40px">${isTie ? '🤝' : '🏆'}</div>
          <strong style="font-size:16px;color:var(--holly-red-dark)">${esc(feudState.lastEvent?.message || (isTie ? "It's a Tie!" : 'Champions Crowned!'))}</strong>
          ${
            mvp
              ? `<div style="margin-top:8px;padding:7px 10px;border-radius:12px;background:#fff8e2;border:1.5px solid var(--brass-gold);font-size:12.5px;font-weight:800;color:var(--ink-brown)">
                   🌟 Game MVP: ${esc(mvp.name)} (${mvp.pointsContributed} pts • ${mvp.answersHit} hits${mvp.steals ? ` • ${mvp.steals} steal` : ''})
                 </div>`
              : ''
          }
          <div style="margin-top:10px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
            ${isTie ? '<button id="fp-tiebreaker" type="button" class="btn-festive btn-pine">⚡ Sudden Death!</button>' : ''}
            <button id="fp-play-again" type="button" class="btn-festive btn-brass">🔄 Play Again!</button>
          </div>
        </div>
      `;
    }

    // Live Crowd Cheer / Heckle Reaction Bubbles (Pop right above your character on TV!)
    if (feudState.phase !== 'lobby') {
      out += `
        <div class="fp-card">
          <div style="font-size:12px;font-weight:800;color:var(--pine-dark);margin-bottom:7px">
            💬 Pop a Reaction Bubble Above Your Character on TV!
          </div>
          <div class="fp-react-grid">
            ${REACTIONS.map((r) => `<button type="button" class="fp-react-btn" data-react="${esc(r)}">${esc(r)}</button>`).join('')}
          </div>
        </div>
      `;
    }

    return out;
  }

  // =========================================================================
  // SECRET STEVE HARVEY HOST / MC CUE-CARD CONSOLE (Phone Only!)
  // =========================================================================
  function renderHostConsoleHtml() {
    const [t1, t2] = feudState.teams;
    const hasReadableQ = Boolean(feudState.currentQuestion) || (feudState.phase === 'fast-money' && Boolean(feudState.fastMoney));
    let out = `
      <div class="fp-host-banner">
        <strong>🎤 HOST MC CUE CARD — KEEP SCREEN HIDDEN FROM PLAYERS!</strong>
      </div>
      <div class="fp-card" style="display:flex;gap:7px;flex-wrap:wrap;justify-content:center;padding:8px 10px">
        ${hasReadableQ ? '<button id="fh-cue-read" type="button" class="btn-festive btn-brass" style="flex:1;min-width:130px;font-size:12.5px;padding:7px 10px">🔊 Read Q on TV</button>' : ''}
        <button id="fh-cue-applause" type="button" class="btn-festive btn-pine" style="flex:1;min-width:110px;font-size:12.5px;padding:7px 10px">👏 Applause</button>
      </div>
    `;

    // Pending Phone Guess Suggestion (in Live Host MC Mode!)
    if (hostSheet?.pendingGuess) {
      const pg = hostSheet.pendingGuess;
      out += `
        <div class="fp-card fp-highlight-gold">
          <div style="font-size:12px;font-weight:800;color:var(--holly-red-dark)">INCOMING PLAYER GUESS:</div>
          <div style="font-size:16px;font-weight:900;margin:3px 0">${esc(pg.playerName)}: “${esc(pg.text)}”</div>
          ${
            pg.suggestedIndex >= 0
              ? `<div style="font-size:12.5px;color:var(--pine-dark);font-weight:700;margin-bottom:7px">
                   ✨ Suggested Match: #${pg.suggestedIndex + 1} ${esc(pg.suggestedText)}
                 </div>
                 <div style="display:flex;gap:7px">
                   <button type="button" class="btn-festive btn-pine" style="flex:1;padding:8px" data-host-reveal="${pg.suggestedIndex}">✅ Flip #${pg.suggestedIndex + 1}!</button>
                   <button type="button" class="btn-festive" style="flex:1;padding:8px" id="fh-reject-strike">❌ Strike!</button>
                 </div>`
              : `<button type="button" class="btn-festive" style="width:100%;padding:8px;margin-top:6px" id="fh-reject-strike">❌ Not on Board — STRIKE!</button>`
          }
        </div>
      `;
    }

    if (feudState.phase === 'lobby') {
      const maxTeam = feudState.maxTeamSize || 5;
      const allChars = ctx.getAllChars() || [];
      const t1Ids = new Set((t1.members || []).map((m) => m.charId));
      const t2Ids = new Set((t2.members || []).map((m) => m.charId));
      const t1Names = (t1.members || []).map((m) => m.name.split(/\s+/)[0]).join(', ');
      const t2Names = (t2.members || []).map((m) => m.name.split(/\s+/)[0]).join(', ');
      out += `
        <div class="fp-card">
          <div style="font-weight:900;font-size:14px;color:var(--holly-red-dark);margin-bottom:4px">🎤 You’re the Host! Next Steps:</div>
          <div style="font-size:12px;color:var(--ink-soft);margin-bottom:10px;line-height:1.35">
            <strong>1.</strong> Assign 1+ player to BOTH teams below (or let them join on phones).<br/>
            <strong>2.</strong> Tap <strong>🎬 Start Round 1 Face-Off!</strong> — your secret answer cue card appears here automatically!
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;font-size:11.5px">
            <div style="padding:7px 8px;border-radius:10px;background:#fff1ef;border:1.5px solid #e5a09c">
              <strong style="color:var(--holly-red-dark)">${t1.emoji} ${esc(t1.name)} (${t1.members.length}/${maxTeam})</strong>
              <div style="color:var(--ink-soft);margin-top:2px">${t1Names ? esc(t1Names) : 'Empty — tap 🎄 below!'}</div>
            </div>
            <div style="padding:7px 8px;border-radius:10px;background:#eef9f2;border:1.5px solid #96d1b0">
              <strong style="color:var(--pine-dark)">${t2.emoji} ${esc(t2.name)} (${t2.members.length}/${maxTeam})</strong>
              <div style="color:var(--ink-soft);margin-top:2px">${t2Names ? esc(t2Names) : 'Empty — tap 🎸 below!'}</div>
            </div>
          </div>

          ${
            allChars.length
              ? `<div style="margin-bottom:10px;padding:7px;border-radius:12px;background:#fff8e6;border:1.5px solid var(--brass-gold)">
                   <div style="font-size:11.5px;font-weight:800;color:var(--pine-dark);margin-bottom:5px">👥 Tap ${t1.emoji} or ${t2.emoji} to put players on teams:</div>
                   <div style="display:flex;flex-wrap:wrap;gap:5px">
                     ${allChars
                       .map((c) => {
                         const on1 = t1Ids.has(c.id);
                         const on2 = t2Ids.has(c.id);
                         return `
                           <span style="display:inline-flex;align-items:center;gap:4px;padding:3px 6px;border-radius:999px;background:${on1 ? '#ffd8d4' : on2 ? '#d4f3e0' : '#fff'};border:1.5px solid ${on1 ? '#c0392b' : on2 ? '#1e7e4f' : '#d5c29c'};font-size:11.5px;font-weight:700">
                             <span>${esc(c.name.split(/\s+/)[0])}</span>
                             <button type="button" data-fh-pick-char="${esc(c.id)}" data-fh-pick-team="team-1" style="border:none;border-radius:999px;padding:2px 6px;cursor:pointer;background:${on1 ? '#c0392b' : '#f1e5cc'};color:${on1 ? '#fff' : '#222'};font-size:11px">${t1.emoji}</button>
                             <button type="button" data-fh-pick-char="${esc(c.id)}" data-fh-pick-team="team-2" style="border:none;border-radius:999px;padding:2px 6px;cursor:pointer;background:${on2 ? '#1e7e4f' : '#f1e5cc'};color:${on2 ? '#fff' : '#222'};font-size:11px">${t2.emoji}</button>
                           </span>`;
                       })
                       .join('')}
                   </div>
                 </div>`
              : ''
          }

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px">
            <input id="fh-rename-t1" class="field-input" style="font-size:12.5px;padding:7px 9px" maxlength="22" value="${esc(t1.name)}" placeholder="Team 1 Name" />
            <input id="fh-rename-t2" class="field-input" style="font-size:12.5px;padding:7px 9px" maxlength="22" value="${esc(t2.name)}" placeholder="Team 2 Name" />
          </div>
          <button id="fh-save-names" type="button" class="btn-festive btn-cream" style="width:100%;margin-bottom:8px;padding:7px;font-size:12.5px">
            ✏️ Save Team Names
          </button>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
            <button id="fh-draft" type="button" class="btn-festive btn-pine" style="font-size:12.5px">🎲 Auto-Draft</button>
            <button id="fh-clear-teams" type="button" class="btn-festive btn-cream" style="font-size:12.5px">🧹 Clear Teams</button>
          </div>
          <button id="fh-mode-toggle" type="button" class="btn-festive btn-cream" style="width:100%;margin-bottom:8px;font-size:12.5px">
            Mode: ${feudState.judgeMode === 'host' ? '🎤 Manual MC (You Flip Answers)' : '🤖 Auto-Judge'}
          </button>
          <button id="fh-start" type="button" class="btn-festive btn-brass" style="width:100%;padding:13px;${t1.members.length && t2.members.length ? '' : 'opacity:0.55'}"${t1.members.length && t2.members.length ? '' : ' disabled'}>
            ${t1.members.length && t2.members.length ? '🎬 Start Round 1 Face-Off!' : '👥 Add 1+ Player to Both Teams First'}
          </button>
        </div>
      `;
    } else if (feudState.phase === 'fast-money' && feudState.fastMoney) {
      const fm = feudState.fastMoney;
      out += `
        <div class="fp-card">
          <div style="font-weight:900;color:var(--holly-red-dark);margin-bottom:8px">⚡ Fast Money Host Controls (${fm.totalScore}/200)</div>
          <div style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:10px">
            ${fm.stage === 'intro' ? `<button id="fh-fm-p1" type="button" class="btn-festive btn-brass">⏱️ Start ${esc(fm.player1Name)} (20s)</button><button id="fh-finish" type="button" class="btn-festive btn-cream">🏆 Skip to Trophy</button>` : ''}
            ${fm.stage === 'p2-ready' ? `<button id="fh-fm-p2" type="button" class="btn-festive btn-brass">⏱️ Start ${esc(fm.player2Name)} (25s)</button>` : ''}
            ${fm.stage === 'p1-running' || fm.stage === 'p2-running' ? `<button id="fh-fm-stop" type="button" class="btn-festive">⏹ End Clock</button>` : ''}
            ${fm.stage === 'p1-reveal' || fm.stage === 'p2-reveal' ? `<button id="fh-fm-rev1" type="button" class="btn-festive btn-brass">✨ Reveal Next</button><button id="fh-fm-revall" type="button" class="btn-festive btn-cream">Reveal All</button>` : ''}
            ${fm.stage === 'complete' ? `<button id="fh-finish" type="button" class="btn-festive btn-brass">🏆 Trophy Ceremony!</button>` : ''}
          </div>
          ${
            fm.stage === 'p1-running' || fm.stage === 'p2-running'
              ? `<div style="font-weight:700;font-size:13px;margin-bottom:6px">Q${fm.activeIndex + 1}: ${esc(fm.questions[fm.activeIndex]?.prompt)}</div>
                 <form id="fp-fm-form" class="fp-guess-row">
                   <input id="fp-fm-input" class="field-input" placeholder="Enter spoken answer..." autocomplete="off" />
                   <button type="submit" class="btn-festive btn-brass">Lock</button>
                 </form>`
              : ''
          }
          ${
            hostSheet?.fastMoneyAnswers
              ? `<div style="margin-top:10px;font-size:12px">
                  ${hostSheet.fastMoneyAnswers
                    .map(
                      (q) =>
                        `<div style="margin-bottom:6px;padding:6px 8px;border-radius:10px;background:rgba(255,255,255,0.65)">
                          <strong>Q${q.index + 1}: ${esc(q.prompt)}</strong><br/>
                          <span style="color:var(--ink-soft)">${q.answers.map((a) => `${esc(a.text)} (${a.points})`).join(' • ')}</span>
                        </div>`
                    )
                    .join('')}
                 </div>`
              : ''
          }
        </div>
      `;
    } else if (feudState.phase === 'victory') {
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
    } else if (hostSheet?.currentQuestion) {
      const q = hostSheet.currentQuestion;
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
          <div style="font-weight:900;font-size:15px;color:var(--holly-red-dark);margin-bottom:3px">${feudState.suddenDeath ? '⚡ SUDDEN DEATH: ' : ''}${esc(q.prompt)}</div>
          ${q.hostQuip ? `<div style="font-size:12px;font-style:italic;color:var(--ink-soft);margin-bottom:8px">“${esc(q.hostQuip)}”</div>` : ''}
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
            <button id="fh-strike" type="button" class="btn-festive" style="grid-column:span 2;padding:12px;font-size:16px">❌ STRIKE! (${feudState.strikes}/3)</button>
            ${
              feudState.phase === 'faceoff' && feudState.faceoff?.buzzerOpen
                ? `<button id="fh-buzz-t1" type="button" class="btn-festive btn-brass" style="font-size:12px">🔔 ${esc(t1.name)} Buzzed</button>
                   <button id="fh-buzz-t2" type="button" class="btn-festive btn-brass" style="font-size:12px">🔔 ${esc(t2.name)} Buzzed</button>`
                : ''
            }
            ${feudState.phase === 'faceoff' ? '<button id="fh-reset-buzz" type="button" class="btn-festive btn-cream" style="font-size:12.5px">🔔 Re-Open Buzzer</button>' : ''}
            ${
              feudState.phase === 'play-or-pass' || feudState.phase === 'faceoff'
                ? `<button id="fh-give-t1" type="button" class="btn-festive btn-pine" style="font-size:12px">▶ ${esc(t1.name)} Plays</button>
                   <button id="fh-give-t2" type="button" class="btn-festive btn-pine" style="font-size:12px">▶ ${esc(t2.name)} Plays</button>`
                : ''
            }
            ${
              feudState.phase !== 'round-end' && feudState.roundPot > 0
                ? `<button id="fh-award-t1" type="button" class="btn-festive btn-pine" style="font-size:11.5px">🏆 Give ${feudState.roundPot} → ${esc(t1.name)}</button>
                   <button id="fh-award-t2" type="button" class="btn-festive btn-pine" style="font-size:11.5px">🏆 Give ${feudState.roundPot} → ${esc(t2.name)}</button>`
                : ''
            }
            <button id="fh-reveal-all" type="button" class="btn-festive btn-cream" style="font-size:12.5px">👀 Reveal All</button>
            <button id="fh-skip" type="button" class="btn-festive btn-cream" style="font-size:12.5px">🔀 Skip Q</button>
            ${feudState.phase === 'round-end' ? `<button id="fh-next-rd" type="button" class="btn-festive btn-brass" style="grid-column:span 2;padding:12px">${nextLabel}</button>` : ''}
          </div>
        </div>
      `;
    }

    // AI Custom Topic Creator right on Host's phone!
    if (feudState.aiQuestionEnabled) {
      out += `
        <div class="fp-card">
          <div style="font-weight:800;font-size:13.5px;color:var(--pine-dark);margin-bottom:6px">✨ AI Custom Survey Board (Live!)</div>
          <div class="fp-guess-row">
            <input id="fh-ai-topic" class="field-input" style="font-size:13px;padding:8px 10px" placeholder="e.g. Our Family, Preds, 2026..." />
            <button id="fh-ai-create" type="button" class="btn-festive btn-brass" style="font-size:12.5px;padding:8px 12px">Create ✨</button>
          </div>
        </div>
      `;
    }

    // Quick Host Score & Stage Reset Footer
    out += `
      <div class="fp-card" style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center">
        <button id="fh-fast-money" type="button" class="btn-festive btn-cream" style="font-size:12px;padding:6px 10px">⚡ Fast Money</button>
        <button id="fh-reset-lobby2" type="button" class="btn-festive btn-brass" style="font-size:12px;padding:6px 10px">🔄 Start Over / New Game</button>
        <button id="fh-close-tv" type="button" class="btn-festive btn-cream" style="font-size:12px;padding:6px 10px">🎄 Exit to Village</button>
      </div>
    `;

    return out;
  }

  function wireRenderedEvents(ident) {
    const hostToggle = document.getElementById('fp-toggle-host');
    if (hostToggle) {
      hostToggle.onclick = async () => {
        if (!hostMode) {
          hostMode = true;
          await fetchHostSheet();
        } else {
          hostMode = false;
        }
        render();
      };
    }

    const launchBtn = document.getElementById('fp-launch-tv');
    if (launchBtn) {
      launchBtn.onclick = () => api('open').catch((e) => setStatus(e.message, true));
    }

    // Character Gate & Quick Switcher Controls
    const goStudio = document.getElementById('fp-go-studio');
    if (goStudio) {
      goStudio.onclick = () => ctx.openStudioTab();
    }
    const togglePicker = document.getElementById('fp-toggle-char-picker');
    if (togglePicker) {
      togglePicker.onclick = () => {
        showCharPicker = !showCharPicker;
        render();
      };
    }
    document.querySelectorAll('[data-claim-char]').forEach((btn) => {
      btn.onclick = () => {
        showCharPicker = false;
        ctx.selectChar(btn.dataset.claimChar);
        setStatus('');
      };
    });

    document.querySelectorAll('[data-join-team]').forEach((btn) => {
      btn.onclick = async () => {
        const teamId = btn.dataset.joinTeam;
        const id = getActiveCharacter();
        if (!id) return setStatus('Sculpt your character in the Studio first!', true);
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

    // Player Team Rename Form
    const renameForm = document.getElementById('fp-rename-form');
    if (renameForm) {
      renameForm.onsubmit = async (e) => {
        e.preventDefault();
        const inp = document.getElementById('fp-team-name-input');
        const name = inp?.value.trim();
        const id = getActiveCharacter();
        if (!name || !myTeamId || !id) return;
        skipRestoreInputId = 'fp-team-name-input';
        try {
          await api('rename-team', { teamId: myTeamId, charId: id.charId, name });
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

    const pStart = document.getElementById('fp-player-start');
    if (pStart) pStart.onclick = () => api('start').catch((e) => setStatus(e.message, true));

    // Giant Red Face-Off Buzzer!
    const bigBuzz = document.getElementById('fp-big-buzzer');
    if (bigBuzz) {
      bigBuzz.onclick = async () => {
        const id = getActiveCharacter();
        if (!id) return setStatus('Sculpt your character first to buzz in!', true);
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

    const guessForm = document.getElementById('fp-guess-form');
    if (guessForm) {
      guessForm.onsubmit = async (e) => {
        e.preventDefault();
        const inp = document.getElementById('fp-guess-input');
        const text = inp.value.trim();
        if (!text) return;
        const id = getActiveCharacter();
        if (!id) return setStatus('Sculpt your character first to guess!', true);
        inp.value = '';
        skipRestoreInputId = 'fp-guess-input';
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
            setStatus('🎤 Sent to the Host!', false);
          }
        } catch (err) {
          playPhoneSfx('feud-duplicate');
          setStatus(err.message, true);
        }
      };
    }

    const fmForm = document.getElementById('fp-fm-form');
    if (fmForm) {
      fmForm.onsubmit = async (e) => {
        e.preventDefault();
        const inp = document.getElementById('fp-fm-input');
        const text = inp.value.trim();
        if (!text) return;
        const id = getActiveCharacter();
        if (!hostMode && !id) return setStatus('Sculpt your character first to play Fast Money!', true);
        inp.value = '';
        skipRestoreInputId = 'fp-fm-input';
        try {
          const res = await api('fast-money/answer', {
            text,
            charId: id?.charId || null,
            isHostOverride: hostMode,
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

    const revAll = document.getElementById('fp-rev-all');
    if (revAll) revAll.onclick = () => api('reveal-all').catch((e) => setStatus(e.message, true));
    const nextRd = document.getElementById('fp-next-rd');
    if (nextRd) nextRd.onclick = () => api('next-round').catch((e) => setStatus(e.message, true));
    const tieBtn = document.getElementById('fp-tiebreaker');
    if (tieBtn) tieBtn.onclick = () => api('tiebreaker').catch((e) => setStatus(e.message, true));
    const playAgain = document.getElementById('fp-play-again');
    if (playAgain) {
      playAgain.onclick = () =>
        api('reset')
          .then(() => setStatus('🔄 Ready for a brand-new game!', false))
          .catch((e) => setStatus(e.message, true));
    }

    // Live Crowd Reactions
    document.querySelectorAll('[data-react]').forEach((btn) => {
      btn.onclick = () => {
        const id = getActiveCharacter();
        if (!id) return;
        api('react', {
          teamId: myTeamId || 'team-1',
          charId: id.charId,
          playerName: id.name,
          text: btn.dataset.react,
        }).catch(() => {});
      };
    });

    // Host Audio Cues -> TV
    const fhCueRead = document.getElementById('fh-cue-read');
    if (fhCueRead) {
      fhCueRead.onclick = async () => {
        try {
          await api('cue', { cue: 'read-question' });
          setStatus('🔊 Reading question aloud on the Big TV!', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    const fhCueApplause = document.getElementById('fh-cue-applause');
    if (fhCueApplause) {
      fhCueApplause.onclick = async () => {
        try {
          await api('cue', { cue: 'applause' });
          setStatus('👏 Cueing studio applause on TV!', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }

    // Host Console Controls
    const fhSaveNames = document.getElementById('fh-save-names');
    if (fhSaveNames) {
      fhSaveNames.onclick = async () => {
        const team1Name = document.getElementById('fh-rename-t1')?.value.trim();
        const team2Name = document.getElementById('fh-rename-t2')?.value.trim();
        try {
          await api('config', { team1Name, team2Name });
          setStatus('✏️ Team names updated on TV!', false);
        } catch (err) {
          setStatus(err.message, true);
        }
      };
    }
    document.querySelectorAll('[data-host-reveal]').forEach((btn) => {
      btn.onclick = () => {
        playPhoneSfx('feud-ding');
        api('reveal', { answerIndex: Number(btn.dataset.hostReveal) }).catch((e) => setStatus(e.message, true));
      };
    });
    const fhStrike = document.getElementById('fh-strike');
    if (fhStrike) {
      fhStrike.onclick = () => {
        playPhoneSfx('feud-strike');
        api('strike').catch(() => {});
      };
    }
    const fhReject = document.getElementById('fh-reject-strike');
    if (fhReject) {
      fhReject.onclick = () => {
        playPhoneSfx('feud-strike');
        api('strike', { guessText: hostSheet?.pendingGuess?.text }).catch(() => {});
      };
    }
    const fhBuzzT1 = document.getElementById('fh-buzz-t1');
    if (fhBuzzT1) {
      fhBuzzT1.onclick = () => {
        playPhoneSfx('feud-buzz');
        api('buzz', { teamId: 'team-1', playerName: feudState.teams[0]?.name || 'Team 1', isHostOverride: true }).catch(() => {});
      };
    }
    const fhBuzzT2 = document.getElementById('fh-buzz-t2');
    if (fhBuzzT2) {
      fhBuzzT2.onclick = () => {
        playPhoneSfx('feud-buzz');
        api('buzz', { teamId: 'team-2', playerName: feudState.teams[1]?.name || 'Team 2', isHostOverride: true }).catch(() => {});
      };
    }
    const fhResetBuzz = document.getElementById('fh-reset-buzz');
    if (fhResetBuzz) fhResetBuzz.onclick = () => api('reset-buzzer').catch(() => {});
    const fhGiveT1 = document.getElementById('fh-give-t1');
    if (fhGiveT1) fhGiveT1.onclick = () => api('play-or-pass', { decision: 'play', teamId: 'team-1', isHostOverride: true }).catch(() => {});
    const fhGiveT2 = document.getElementById('fh-give-t2');
    if (fhGiveT2) fhGiveT2.onclick = () => api('play-or-pass', { decision: 'play', teamId: 'team-2', isHostOverride: true }).catch(() => {});
    const fhRevAll = document.getElementById('fh-reveal-all');
    if (fhRevAll) fhRevAll.onclick = () => api('reveal-all').catch(() => {});
    const fhSkip = document.getElementById('fh-skip');
    if (fhSkip) fhSkip.onclick = () => api('skip-question').catch((e) => setStatus(e.message, true));
    const fhAwardT1 = document.getElementById('fh-award-t1');
    if (fhAwardT1) fhAwardT1.onclick = () => api('award-round', { teamId: 'team-1' }).catch((e) => setStatus(e.message, true));
    const fhAwardT2 = document.getElementById('fh-award-t2');
    if (fhAwardT2) fhAwardT2.onclick = () => api('award-round', { teamId: 'team-2' }).catch((e) => setStatus(e.message, true));
    const fhNextRd = document.getElementById('fh-next-rd');
    if (fhNextRd) fhNextRd.onclick = () => api('next-round').catch((e) => setStatus(e.message, true));
    const fhTie = document.getElementById('fh-tiebreaker');
    if (fhTie) fhTie.onclick = () => api('tiebreaker').catch((e) => setStatus(e.message, true));
    const fhDraft = document.getElementById('fh-draft');
    if (fhDraft) fhDraft.onclick = () => api('auto-draft').catch((e) => setStatus(e.message, true));
    const fhClear = document.getElementById('fh-clear-teams');
    if (fhClear) fhClear.onclick = () => api('clear-teams').catch((e) => setStatus(e.message, true));
    document.querySelectorAll('[data-fh-pick-char]').forEach((btn) => {
      btn.onclick = async () => {
        const charId = btn.dataset.fhPickChar;
        const teamId = btn.dataset.fhPickTeam;
        const team = feudState.teams.find((t) => t.id === teamId);
        const alreadyOn = Boolean(team?.members?.some((m) => m.charId === charId));
        try {
          if (alreadyOn) {
            await api('leave-team', { charId });
          } else {
            await api('join-team', { teamId, charId });
          }
          setStatus('');
        } catch (err) {
          playPhoneSfx('feud-duplicate');
          setStatus(err.message, true);
        }
      };
    });
    const fhStart = document.getElementById('fh-start');
    if (fhStart) {
      fhStart.onclick = () => {
        const team1Name = document.getElementById('fh-rename-t1')?.value.trim();
        const team2Name = document.getElementById('fh-rename-t2')?.value.trim();
        api('start', { team1Name, team2Name }).catch((e) => setStatus(e.message, true));
      };
    }
    const fhMode = document.getElementById('fh-mode-toggle');
    if (fhMode) {
      fhMode.onclick = () =>
        api('config', { judgeMode: feudState.judgeMode === 'host' ? 'hybrid' : 'host' }).catch((e) => setStatus(e.message, true));
    }
    const fhFm = document.getElementById('fh-fast-money');
    if (fhFm) fhFm.onclick = () => api('fast-money/start').catch((e) => setStatus(e.message, true));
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

    for (const id of ['fh-reset-lobby', 'fh-reset-lobby2']) {
      const el = document.getElementById(id);
      if (el) {
        el.onclick = () =>
          api('reset')
            .then(() => setStatus('🔄 Back in Lobby — edit teams or tap Start Round 1!', false))
            .catch((e) => setStatus(e.message, true));
      }
    }
    const fhClose = document.getElementById('fh-close-tv');
    if (fhClose) fhClose.onclick = () => api('close').catch((e) => setStatus(e.message, true));

    const fhAiBtn = document.getElementById('fh-ai-create');
    if (fhAiBtn) {
      fhAiBtn.onclick = async () => {
        const inp = document.getElementById('fh-ai-topic');
        const topic = inp?.value.trim();
        if (!topic) return setStatus('Type a topic first!', true);
        if (inp) inp.value = '';
        skipRestoreInputId = 'fh-ai-topic';
        fhAiBtn.disabled = true;
        setStatus('✨ Gemini is crafting your custom Family Feud board (~3s)...', false);
        try {
          await api('custom-question', { topic });
          setStatus('✨ Custom AI Survey Board is LIVE on the TV!', false);
        } catch (err) {
          setStatus(err.message, true);
        } finally {
          fhAiBtn.disabled = false;
        }
      };
    }
  }

  async function onSync(nextFeud) {
    if (!nextFeud) return;
    feudState = nextFeud;
    if (hostMode) await fetchHostSheet();
    render();
  }

  async function pullLatestFeud() {
    try {
      const res = await fetch(`/api/feud?village=${encodeURIComponent(ctx.villageSlug)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data.feud && (!feudState || data.feud.updatedAt !== feudState.updatedAt)) {
        await onSync(data.feud);
      }
    } catch (_) {}
  }

  function init(options) {
    ctx = { ...ctx, ...options };
    try {
      myTeamId = localStorage.getItem(TEAM_STORAGE_KEY()) || null;
    } catch (_) {}
    if (options.initialFeud) {
      feudState = options.initialFeud;
      render();
    }
    // Bulletproof 3s fallback poll + instant resync when iPhone wakes up from sleep!
    setInterval(pullLatestFeud, 3000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) pullLatestFeud();
    });
  }

  return { init, onSync, render };
})();
