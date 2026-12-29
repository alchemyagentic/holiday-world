// Floating "Ask Santa" Interactive Party Concierge & Tour Guide (v2 — Miniature Santa Avatar + Tap-to-Talk Mic!)
// Works across Mobile Studio (/join), Party Picture Book (/book & /keepsake), and Big Screen TV (/)
// Features sculpted Alchemy Santa portrait medallion, 1-tap Voice Question (Web Speech + MediaRecorder Gemini fallback),
// automatic ElevenLabs Santa spoken replies, and 1-tap "Take Me There" navigation actions!

(function () {
  if (
    document.body.classList.contains('is-embed') ||
    new URLSearchParams(location.search).get('embed') === '1'
  ) {
    return;
  }

  const m = location.pathname.match(/^\/v\/([^/]+)/);
  const slug = m
    ? decodeURIComponent(m[1])
    : new URLSearchParams(location.search).get('village') || 'holiday-village';
  const isDef = slug === 'holiday-village';

  const pageType = document.body.classList.contains('join-page')
    ? 'join'
    : document.body.classList.contains('keepsake-page')
      ? 'book'
      : 'tv';

  const baseUrls = {
    tv: isDef ? '/' : `/v/${encodeURIComponent(slug)}`,
    join: isDef ? '/join' : `/v/${encodeURIComponent(slug)}/join`,
    book: isDef ? '/book' : `/v/${encodeURIComponent(slug)}/book`,
    feud: isDef ? '/feud' : `/v/${encodeURIComponent(slug)}/feud`,
  };

  const SANTA_AVATAR_URL = '/assets/santa-avatar.jpg?v=1';

  let voiceAuto = false;
  let currentAudio = null;
  let isBusy = false;
  let isListening = false;
  let activeRecognition = null;
  let activeRecorder = null;
  let activeStream = null;
  let recorderTimer = null;

  const QUICK_PROMPTS = [
    { label: '🧭 Create vs Play vs Cards vs Map vs Feud', q: 'What is the difference between Create, Play, Cards, Map, and Feud?' },
    { label: '🎭 Claim or find my existing character', q: 'How do I claim my existing character in the family village?' },
    { label: '🐾 Add myself or my dog', q: 'How do I add myself and my dog to the Christmas world?' },
    { label: '🎨 Change my outfit or style', q: 'How do I change my character outfit or art style?' },
    { label: '📸 Make a Christmas card or video', q: 'How do I make a family Christmas card or holiday video?' },
    { label: '📖 Upload pics & download keepsakes', q: 'How do I upload family photos and download keepsakes from the Picture Book?' },
  ];

  // Inject crisp festive styles cleanly without touching page CSS files
  const style = document.createElement('style');
  style.textContent = `
    .santa-fab {
      position: fixed;
      right: ${pageType === 'book' ? '18px' : '14px'};
      bottom: ${pageType === 'book' ? '20px' : pageType === 'tv' ? '12px' : '82px'};
      z-index: ${pageType === 'tv' ? '58' : '2350'};
      display: inline-flex;
      align-items: center;
      gap: 9px;
      padding: 5px 15px 5px 5px;
      border-radius: 999px;
      border: 2.5px solid #f4cf6a;
      background: linear-gradient(135deg, #b8212b 0%, #7d121a 100%);
      color: #fff9ec;
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 900;
      cursor: pointer;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.52), 0 0 20px rgba(244, 207, 106, 0.36);
      transition: transform 0.16s ease, box-shadow 0.16s ease;
    }
    .santa-fab:hover {
      transform: translateY(-2px) scale(1.03);
      box-shadow: 0 16px 36px rgba(0, 0, 0, 0.58), 0 0 26px rgba(244, 207, 106, 0.58);
    }
    body.presentation-mode .santa-fab {
      display: none !important;
    }
    body.presentation-mode .santa-guide-panel.is-open {
      bottom: 78px;
      z-index: 10040;
    }
    .santa-fab-avatar {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      object-fit: cover;
      border: 2px solid #ffe49b;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
      flex-shrink: 0;
    }
    .santa-fab-text {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      line-height: 1.1;
    }
    .santa-fab-text span {
      font-size: 13.5px;
      font-weight: 900;
    }
    .santa-fab-text small {
      font-size: 10px;
      font-weight: 700;
      color: #ffe49b;
      letter-spacing: 0.02em;
    }

    @media (max-width: 1120px) {
      .santa-fab {
        bottom: ${pageType === 'book' ? '18px' : 'calc(76px + env(safe-area-inset-bottom, 0px))'};
      }
    }

    @media (max-width: 680px) {
      .santa-fab {
        right: 10px;
        bottom: ${pageType === 'book' ? '14px' : 'calc(76px + env(safe-area-inset-bottom, 0px))'};
        padding: 2px;
        gap: 0;
        width: 44px;
        height: 44px;
        justify-content: center;
        border-width: 2px;
        box-shadow: 0 6px 18px rgba(0, 0, 0, 0.42);
      }
      .santa-fab-avatar {
        width: 36px;
        height: 36px;
        border-width: 1.5px;
      }
      .santa-fab-text {
        display: none;
      }
    }

    .santa-guide-panel {
      position: fixed;
      right: 14px;
      bottom: ${pageType === 'book' ? '78px' : '132px'};
      z-index: 2450;
      width: min(404px, calc(100vw - 28px));
      max-height: min(600px, calc(100vh - 156px));
      border-radius: 26px;
      background: linear-gradient(180deg, #fffaf0 0%, #f5e6c8 100%);
      border: 3px solid #d4a030;
      box-shadow: 0 24px 66px rgba(0, 0, 0, 0.68);
      color: #2b1d14;
      display: none;
      flex-direction: column;
      overflow: hidden;
    }
    .santa-guide-panel.is-open {
      display: flex;
      animation: sgPop 0.2s ease;
    }
    @keyframes sgPop {
      from { opacity: 0; transform: translateY(10px) scale(0.97); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    .sg-head {
      background: linear-gradient(135deg, #9d1c24 0%, #650f16 100%);
      color: #fff8ea;
      padding: 11px 13px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      border-bottom: 2.5px solid #d4a030;
    }
    .sg-head-title {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .sg-head-avatar {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      object-fit: cover;
      border: 2.5px solid #ffe291;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
      flex-shrink: 0;
      transition: box-shadow 0.2s ease, transform 0.2s ease;
    }
    .sg-head-avatar.is-alive {
      box-shadow: 0 0 0 4px rgba(255, 226, 145, 0.55), 0 0 20px rgba(255, 210, 80, 0.85);
      animation: sgPulseRing 1.2s ease-in-out infinite;
    }
    @keyframes sgPulseRing {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.06); }
    }
    .sg-head-title strong {
      display: block;
      font-size: 15.5px;
      color: #ffe291;
      line-height: 1.15;
    }
    .sg-head-title small {
      display: block;
      font-size: 11.5px;
      opacity: 0.92;
    }
    .sg-head-btns {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .sg-mini-btn {
      border: 1.5px solid rgba(255, 226, 145, 0.58);
      background: rgba(0, 0, 0, 0.24);
      color: #fff8ea;
      border-radius: 999px;
      padding: 4px 9px;
      font-size: 11.5px;
      font-weight: 800;
      cursor: pointer;
    }
    .sg-mini-btn.is-on {
      background: #f0c452;
      color: #201308;
    }
    .sg-close {
      border: none;
      background: rgba(0, 0, 0, 0.28);
      color: #fff;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      font-size: 17px;
      font-weight: 900;
      cursor: pointer;
      line-height: 1;
    }

    .sg-voice-banner {
      display: none;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 13px;
      background: linear-gradient(90deg, #1d5c3a, #246c46);
      color: #fffaf0;
      font-size: 12.5px;
      font-weight: 800;
      border-bottom: 1.5px solid rgba(255, 226, 145, 0.45);
    }
    .sg-voice-banner.is-visible {
      display: flex;
    }
    .sg-voice-dot {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #ff5b5b;
      margin-right: 6px;
      animation: sgBlink 0.9s ease-in-out infinite;
    }
    @keyframes sgBlink {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.35; transform: scale(1.25); }
    }

    .sg-messages {
      flex: 1;
      min-height: 148px;
      overflow-y: auto;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .sg-row {
      display: flex;
      align-items: flex-start;
      gap: 8px;
    }
    .sg-row.is-user {
      justify-content: flex-end;
    }
    .sg-msg-avatar {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      object-fit: cover;
      border: 1.5px solid #d4a030;
      flex-shrink: 0;
      margin-top: 2px;
    }
    .sg-msg {
      padding: 10px 12px;
      border-radius: 16px;
      font-size: 13.5px;
      line-height: 1.44;
      max-width: 88%;
    }
    .sg-msg.is-santa {
      background: #ffffff;
      border: 1.5px solid rgba(180, 128, 42, 0.36);
      box-shadow: 0 3px 10px rgba(45, 28, 12, 0.08);
    }
    .sg-msg.is-user {
      background: linear-gradient(135deg, #1e5638, #153e28);
      color: #fffaf0;
      font-weight: 700;
    }
    .sg-msg-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }
    .sg-act-btn {
      border: 1.5px solid #b57e1f;
      background: linear-gradient(180deg, #fff6db 0%, #f5d888 100%);
      color: #2c1a0a;
      border-radius: 999px;
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
    }
    .sg-act-btn:hover {
      filter: brightness(1.04);
    }
    .sg-hear-btn {
      border: 1.5px solid rgba(30, 86, 56, 0.35);
      background: rgba(30, 86, 56, 0.1);
      color: #16442c;
      border-radius: 999px;
      padding: 4px 9px;
      font-size: 11.5px;
      font-weight: 800;
      cursor: pointer;
    }

    .sg-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      padding: 8px 12px;
      border-top: 1px solid rgba(138, 92, 32, 0.18);
      background: rgba(255, 250, 240, 0.78);
      max-height: 104px;
      overflow-y: auto;
    }
    .sg-chip {
      border: 1.5px solid rgba(157, 28, 36, 0.28);
      background: #fff;
      color: #5b181d;
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 11.8px;
      font-weight: 700;
      cursor: pointer;
      text-align: left;
    }
    .sg-chip:hover {
      background: #fff2d6;
      border-color: #d4a030;
    }

    .sg-form {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 10px 11px 12px;
      border-top: 1.5px solid rgba(138, 92, 32, 0.22);
      background: #fffaf0;
    }
    .sg-mic-btn {
      border: 2px solid #d4a030;
      background: linear-gradient(135deg, #b8212b 0%, #83141c 100%);
      color: #fff9ec;
      border-radius: 999px;
      padding: 8px 11px;
      font-size: 13px;
      font-weight: 900;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      transition: transform 0.15s ease, box-shadow 0.15s ease;
    }
    .sg-mic-btn:hover {
      transform: scale(1.04);
    }
    .sg-mic-btn.is-listening {
      background: linear-gradient(135deg, #d9363e 0%, #ff5a36 100%);
      box-shadow: 0 0 0 4px rgba(255, 90, 54, 0.35);
      animation: sgPulseRing 1s ease-in-out infinite;
    }
    .sg-input {
      flex: 1;
      min-width: 0;
      border: 2px solid rgba(122, 82, 34, 0.32);
      border-radius: 999px;
      padding: 8px 12px;
      font-size: 13.5px;
      font-family: inherit;
      color: #2b1d14;
      background: #fff;
    }
    .sg-send {
      border: none;
      border-radius: 999px;
      padding: 8px 13px;
      background: linear-gradient(135deg, #1d5c3a, #144128);
      color: #fff;
      font-weight: 800;
      font-size: 13px;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .sg-send:disabled,
    .sg-mic-btn:disabled {
      opacity: 0.58;
      cursor: default;
      transform: none;
    }
  `;
  document.head.appendChild(style);

  // Build floating sculpted Alchemy Santa button + drawer
  const fab = document.createElement('button');
  fab.type = 'button';
  fab.id = 'santa-guide-fab';
  fab.className = 'santa-fab';
  fab.setAttribute('aria-label', 'Ask Santa how to use the app');
  fab.innerHTML = `
    <img class="santa-fab-avatar" src="${SANTA_AVATAR_URL}" alt="Santa Claus" />
    <span class="santa-fab-text">
      <span>Ask Santa</span>
      <small>🎤 Talk or Tap</small>
    </span>
  `;

  const panel = document.createElement('div');
  panel.id = 'santa-guide-panel';
  panel.className = 'santa-guide-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Ask Santa Party Guide');
  panel.innerHTML = `
    <div class="sg-head">
      <div class="sg-head-title">
        <img id="sg-head-avatar" class="sg-head-avatar" src="${SANTA_AVATAR_URL}" alt="Santa Claus" />
        <div>
          <strong>Santa’s Party Guide</strong>
          <small id="sg-head-sub">Tap 🎤 to ask out loud or pick a topic!</small>
        </div>
      </div>
      <div class="sg-head-btns">
        <button type="button" id="sg-live-call-btn" class="sg-mini-btn is-on" style="display:none" title="Talk live with Santa Claus">📞 Live</button>
        <button type="button" id="sg-voice-toggle" class="sg-mini-btn" title="Auto-read Santa's replies out loud">🔇 Voice</button>
        <button type="button" id="sg-close-btn" class="sg-close" aria-label="Close">×</button>
      </div>
    </div>
    <div id="sg-voice-banner" class="sg-voice-banner">
      <span><span class="sg-voice-dot"></span><span id="sg-voice-status">Listening — ask Santa anything!</span></span>
      <button type="button" id="sg-stop-mic" class="sg-mini-btn is-on">Send ↗</button>
    </div>
    <div id="sg-messages" class="sg-messages"></div>
    <div id="sg-chips" class="sg-chips"></div>
    <form id="sg-form" class="sg-form">
      <button id="sg-mic" class="sg-mic-btn" type="button" title="Tap to ask Santa out loud">🎤 Talk</button>
      <input id="sg-input" class="sg-input" type="text" maxlength="260" placeholder="Or type a question..." />
      <button id="sg-send" class="sg-send" type="submit">Ask</button>
    </form>
  `;

  document.body.appendChild(fab);
  document.body.appendChild(panel);

  const headAvatarEl = panel.querySelector('#sg-head-avatar');
  const headSubEl = panel.querySelector('#sg-head-sub');
  const voiceBannerEl = panel.querySelector('#sg-voice-banner');
  const voiceStatusEl = panel.querySelector('#sg-voice-status');
  const stopMicBtn = panel.querySelector('#sg-stop-mic');
  const messagesEl = panel.querySelector('#sg-messages');
  const chipsEl = panel.querySelector('#sg-chips');
  const formEl = panel.querySelector('#sg-form');
  const micBtn = panel.querySelector('#sg-mic');
  const inputEl = panel.querySelector('#sg-input');
  const sendBtn = panel.querySelector('#sg-send');
  const liveCallBtn = panel.querySelector('#sg-live-call-btn');
  const voiceToggleBtn = panel.querySelector('#sg-voice-toggle');
  const closeBtn = panel.querySelector('#sg-close-btn');

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function setAvatarAlive(alive, statusLine = null) {
    headAvatarEl?.classList.toggle('is-alive', Boolean(alive));
    if (headSubEl) {
      headSubEl.textContent = statusLine || 'Tap 🎤 to ask out loud or pick a topic!';
    }
  }

  function stopSantaVoice() {
    if (window.HolidayAudio && typeof window.HolidayAudio.stopGuideVoice === 'function') {
      window.HolidayAudio.stopGuideVoice();
    }
    if (currentAudio) {
      try {
        currentAudio.pause();
      } catch (_) {}
      currentAudio = null;
    }
    if (!isListening) setAvatarAlive(false);
  }

  async function speakAsSanta(text, triggerBtn = null) {
    stopSantaVoice();
    if (!text) return;
    if (window.HolidayAudio && typeof window.HolidayAudio.playGuideVoice === 'function') {
      if (slug) window.HolidayAudio.setVillageSlug?.(slug);
      setAvatarAlive(true, '🎅 Santa is speaking...');
      if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.textContent = '🎅 Speaking...';
      }
      await window.HolidayAudio.playGuideVoice(text.slice(0, 260), {
        voiceKey: 'santa',
        onEnd: () => {
          setAvatarAlive(false);
          if (triggerBtn) {
            triggerBtn.disabled = false;
            triggerBtn.textContent = '🔊 Hear Santa';
          }
        },
      });
      return;
    }

    if (window.HolidayAudio && window.HolidayAudio.musicPlaying) {
      window.HolidayAudio.duckMusic(true, 'santa-guide');
    }
    setAvatarAlive(true, '🎅 Santa is speaking...');
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = '🎅 Speaking...';
    }
    try {
      const qs = slug ? `?village=${encodeURIComponent(slug)}` : '';
      const res = await fetch(`/api/tts/announce${qs}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text.slice(0, 260), voiceKey: 'santa', village: slug || undefined }),
      });
      if (!res.ok) throw new Error('Voice unavailable');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = new Audio(url);
      currentAudio = a;
      const done = () => {
        URL.revokeObjectURL(url);
        if (currentAudio === a) currentAudio = null;
        if (window.HolidayAudio) window.HolidayAudio.duckMusic(false, 'santa-guide');
        setAvatarAlive(false);
        if (triggerBtn) {
          triggerBtn.disabled = false;
          triggerBtn.textContent = '🔊 Hear Santa';
        }
      };
      a.onended = done;
      a.onerror = done;
      await a.play();
    } catch (_) {
      if (window.HolidayAudio) window.HolidayAudio.duckMusic(false, 'santa-guide');
      setAvatarAlive(false);
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = '🔊 Hear Santa';
      }
    }
  }

  function runAction(target) {
    closePanel();
    const hooks = window._santaGuideHooks || null;

    if (target === 'live-santa') {
      if (window.SantaLiveVoice && typeof window.SantaLiveVoice.start === 'function') {
        window.SantaLiveVoice.start();
        return;
      }
      const liveBtn = document.getElementById('btn-santa-voice') || document.getElementById('btn-join-santa-live');
      if (liveBtn) {
        liveBtn.click();
        return;
      }
      location.href = baseUrls.tv;
      return;
    }

    if (pageType === 'join' && hooks) {
      if (target === 'studio') return hooks.openStudioPerson();
      if (target === 'studio-pet') return hooks.openStudioPet();
      if (target === 'world-group') return hooks.openGroupStudio();
      if (target === 'world-explore') {
        hooks.switchTab('world');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (target === 'character') {
        hooks.switchTab('play');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (target === 'feud') {
        hooks.switchTab('feud');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
    }

    if (pageType === 'book') {
      if (target === 'book-upload') {
        document.getElementById('memory-upload-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (target === 'book') {
        document.getElementById('ks-open-storybook')?.click();
        return;
      }
    }

    if (pageType === 'tv') {
      if (target === 'world-group') {
        const btn = document.getElementById('btn-family-photo');
        if (btn) {
          btn.click();
          return;
        }
      }
      if (target === 'feud') {
        const btn = document.getElementById('btn-mode-feud');
        if (btn) {
          btn.click();
          return;
        }
      }
    }

    // Cross-page navigation fallback
    if (target === 'studio') location.href = `${baseUrls.join}?tab=studio`;
    else if (target === 'studio-pet') location.href = `${baseUrls.join}?tab=studio&type=pet`;
    else if (target === 'world-group') location.href = `${baseUrls.join}?tab=world`;
    else if (target === 'world-explore') location.href = `${baseUrls.join}?tab=world`;
    else if (target === 'character') location.href = baseUrls.join;
    else if (target === 'feud') location.href = `${baseUrls.join}?tab=feud`;
    else if (target === 'book' || target === 'book-upload') location.href = baseUrls.book;
    else if (target === 'tv') location.href = baseUrls.tv;
  }

  function appendSantaMessage(text, actions = [], { allowVoice = true, forceSpeak = false } = {}) {
    const row = document.createElement('div');
    row.className = 'sg-row';

    const avatar = document.createElement('img');
    avatar.className = 'sg-msg-avatar';
    avatar.src = SANTA_AVATAR_URL;
    avatar.alt = 'Santa';
    row.appendChild(avatar);

    const div = document.createElement('div');
    div.className = 'sg-msg is-santa';
    div.innerHTML = `<div>${esc(text)}</div>`;

    const actRow = document.createElement('div');
    actRow.className = 'sg-msg-actions';

    for (const act of actions || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sg-act-btn';
      btn.textContent = act.label;
      btn.addEventListener('click', () => runAction(act.target));
      actRow.appendChild(btn);
    }

    if (allowVoice) {
      const hearBtn = document.createElement('button');
      hearBtn.type = 'button';
      hearBtn.className = 'sg-hear-btn';
      hearBtn.textContent = '🔊 Hear Santa';
      hearBtn.addEventListener('click', () => speakAsSanta(text, hearBtn));
      actRow.appendChild(hearBtn);
      if (voiceAuto || forceSpeak) {
        speakAsSanta(text, hearBtn);
      }
    }

    if (actRow.children.length) div.appendChild(actRow);
    row.appendChild(div);
    messagesEl.appendChild(row);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function appendUserMessage(text) {
    const row = document.createElement('div');
    row.className = 'sg-row is-user';
    const div = document.createElement('div');
    div.className = 'sg-msg is-user';
    div.textContent = text;
    row.appendChild(div);
    messagesEl.appendChild(row);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function appendThinking(msg = 'Checking the Nice List & Workshop Guide...') {
    const row = document.createElement('div');
    row.className = 'sg-row';
    row.innerHTML = `
      <img class="sg-msg-avatar" src="${SANTA_AVATAR_URL}" alt="Santa" />
      <div class="sg-msg is-santa">${esc(msg)}</div>
    `;
    messagesEl.appendChild(row);
    messagesEl.scrollTop = messagesEl.scrollHeight;
    return row;
  }

  async function askSanta(question, { fromVoice = false } = {}) {
    const q = String(question || '').trim();
    if (!q || isBusy) return;
    isBusy = true;
    sendBtn.disabled = true;
    micBtn.disabled = true;
    appendUserMessage(fromVoice ? `🎤 “${q}”` : q);

    const thinking = appendThinking();

    try {
      const hooks = window._santaGuideHooks || null;
      const res = await fetch(`/api/santa/ask?village=${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          village: slug,
          question: q,
          page: pageType,
          activeTab: hooks?.getActiveTab ? hooks.getActiveTab() : '',
          characterName: hooks?.getActiveCharName ? hooks.getActiveCharName() : '',
        }),
      });
      const data = await res.json();
      thinking.remove();
      if (!res.ok) throw new Error(data.error || 'Santa could not answer right now');
      appendSantaMessage(data.reply, data.actions || [], {
        allowVoice: data.voiceEnabled !== false,
        forceSpeak: fromVoice,
      });
    } catch (_) {
      thinking.remove();
      appendSantaMessage(
        'Ho Ho Ho! Tap Studio to add yourself or a dog, Character to switch outfits & make videos, World for Group Movies, or Picture Book to share & download everything!',
        [
          { label: '✨ Open Studio', target: 'studio' },
          { label: '📖 Picture Book', target: 'book' },
        ],
        { allowVoice: false }
      );
    } finally {
      isBusy = false;
      sendBtn.disabled = false;
      micBtn.disabled = false;
    }
  }

  // =========================================================================
  // 🎤 TAP-TO-TALK VOICE INPUT (Web Speech API + MediaRecorder Gemini Fallback!)
  // =========================================================================
  function setListeningUI(active, statusText = 'Listening — ask Santa anything!') {
    isListening = Boolean(active);
    micBtn.classList.toggle('is-listening', isListening);
    micBtn.textContent = isListening ? '⏹ Stop' : '🎤 Talk';
    voiceBannerEl.classList.toggle('is-visible', isListening);
    if (voiceStatusEl) voiceStatusEl.textContent = statusText;
    setAvatarAlive(isListening, isListening ? '🎤 Santa is listening...' : null);
  }

  function stopVoiceCapture(submitIfRecording = false) {
    if (recorderTimer) {
      clearTimeout(recorderTimer);
      recorderTimer = null;
    }
    if (activeRecognition) {
      const rec = activeRecognition;
      activeRecognition = null;
      try {
        if (submitIfRecording) rec.stop();
        else rec.abort();
      } catch (_) {}
    }
    if (activeRecorder) {
      const mr = activeRecorder;
      activeRecorder = null;
      if (!submitIfRecording) {
        mr.onstop = null;
      }
      try {
        if (mr.state !== 'inactive') mr.stop();
      } catch (_) {}
    }
    if (activeStream) {
      activeStream.getTracks().forEach((t) => t.stop());
      activeStream = null;
    }
    setListeningUI(false);
  }

  async function startMediaRecorderVoice() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      appendSantaMessage(
        'Your browser does not allow microphone recording here — just type your question below or tap any quick button!',
        [],
        { allowVoice: false }
      );
      return;
    }
    try {
      stopSantaVoice();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      activeStream = stream;
      const mime = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const chunks = [];
      const mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      activeRecorder = mr;

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      mr.onstop = async () => {
        if (activeStream) {
          activeStream.getTracks().forEach((t) => t.stop());
          activeStream = null;
        }
        setListeningUI(false);
        const blob = new Blob(chunks, { type: mime || 'audio/webm' });
        if (blob.size < 600) return;

        isBusy = true;
        sendBtn.disabled = true;
        micBtn.disabled = true;
        const thinking = appendThinking('🎅 Listening to your voice question...');
        try {
          const hooks = window._santaGuideHooks || null;
          const fd = new FormData();
          fd.append('audio', blob, 'question.webm');
          fd.append('village', slug);
          fd.append('page', pageType);
          fd.append('activeTab', hooks?.getActiveTab ? hooks.getActiveTab() : '');
          fd.append('characterName', hooks?.getActiveCharName ? hooks.getActiveCharName() : '');

          const res = await fetch(`/api/santa/voice-ask?village=${encodeURIComponent(slug)}`, {
            method: 'POST',
            body: fd,
          });
          const data = await res.json();
          thinking.remove();
          if (!res.ok) throw new Error(data.error || 'Could not understand audio');
          if (data.transcript) appendUserMessage(`🎤 “${data.transcript}”`);
          appendSantaMessage(data.reply, data.actions || [], {
            allowVoice: data.voiceEnabled !== false,
            forceSpeak: true,
          });
        } catch (err) {
          thinking.remove();
          appendSantaMessage(
            err.message || 'Ho Ho Ho! I missed that — tap 🎤 Talk again or type your question below!',
            [],
            { allowVoice: false }
          );
        } finally {
          isBusy = false;
          sendBtn.disabled = false;
          micBtn.disabled = false;
        }
      };

      mr.start();
      setListeningUI(true, 'Recording — ask Santa, then tap Send ↗');
      recorderTimer = setTimeout(() => stopVoiceCapture(true), 8000);
    } catch (err) {
      setListeningUI(false);
      appendSantaMessage(
        'Microphone permission was blocked — enable mic access or just tap any quick button below!',
        [],
        { allowVoice: false }
      );
    }
  }

  let guidePolicy = { allowElevenLabsTts: false, allowSantaVoiceAskStt: false, allowLiveSanta: false };
  function applyGuidePolicy(nextPolicy) {
    if (!nextPolicy || typeof nextPolicy !== 'object') return;
    guidePolicy = { ...guidePolicy, ...nextPolicy };
    const hasBrowserSpeech = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
    if (micBtn) {
      micBtn.style.display = !guidePolicy.allowSantaVoiceAskStt && !hasBrowserSpeech ? 'none' : '';
    }
    if (voiceToggleBtn) {
      if (!guidePolicy.allowElevenLabsTts) {
        voiceAuto = false;
        voiceToggleBtn.classList.remove('is-on');
        voiceToggleBtn.textContent = '🔇 Voice';
        voiceToggleBtn.style.display = 'none';
      } else {
        voiceToggleBtn.style.display = '';
      }
    }
    if (liveCallBtn) {
      const canLive = Boolean(guidePolicy.allowLiveSanta && window.SantaLiveVoice && typeof window.SantaLiveVoice.start === 'function');
      liveCallBtn.style.display = canLive ? '' : 'none';
    }
  }

  fetch(`/api/state?village=${encodeURIComponent(slug)}`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (d && d.policy) applyGuidePolicy(d.policy);
    })
    .catch(() => {});

  function toggleVoiceAsk() {
    if (isBusy) return;
    if (isListening) {
      stopVoiceCapture(true);
      return;
    }
    stopSantaVoice();

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.lang = 'en-US';
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        rec.continuous = false;
        activeRecognition = rec;
        let finalTranscript = '';

        setListeningUI(true, 'Listening — ask Santa anything!');
        rec.onresult = (ev) => {
          let interim = '';
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const t = ev.results[i][0]?.transcript || '';
            if (ev.results[i].isFinal) finalTranscript += t;
            else interim += t;
          }
          const preview = (finalTranscript || interim).trim();
          if (preview && voiceStatusEl) {
            voiceStatusEl.textContent = `“${preview.slice(0, 60)}”`;
          }
        };
        rec.onerror = (ev) => {
          activeRecognition = null;
          setListeningUI(false);
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            appendSantaMessage(
              'Microphone access is off — allow mic permission or type your question below!',
              [],
              { allowVoice: false }
            );
          } else if (ev.error === 'no-speech') {
            appendSantaMessage(
              'Ho Ho Ho! I didn’t quite catch that over the sleigh bells — tap 🎤 Talk again or type your question below!',
              [],
              { allowVoice: false }
            );
          } else if (ev.error !== 'aborted' && guidePolicy.allowSantaVoiceAskStt) {
            startMediaRecorderVoice();
          }
        };
        rec.onend = () => {
          activeRecognition = null;
          setListeningUI(false);
          const spoken = finalTranscript.trim();
          if (spoken) {
            askSanta(spoken, { fromVoice: true });
          }
        };
        rec.start();
        return;
      } catch (_) {
        activeRecognition = null;
        setListeningUI(false);
      }
    }

    if (guidePolicy.allowSantaVoiceAskStt) {
      startMediaRecorderVoice();
    } else {
      appendSantaMessage(
        'Voice transcription is turned off for this world — type your question below or tap any quick button!',
        [],
        { allowVoice: false }
      );
    }
  }

  let sgPushedHistory = false;
  function openPanel() {
    const wasOpen = panel.classList.contains('is-open');
    panel.classList.add('is-open');
    if (!wasOpen) {
      try {
        history.pushState({ hwSantaGuide: true, ts: Date.now() }, '', location.href);
        sgPushedHistory = true;
      } catch (_) {}
    }
    applyGuidePolicy(guidePolicy);
    if (!messagesEl.children.length) {
      const introActions =
        pageType === 'tv'
          ? [
              { label: '👨‍👩‍👧‍👦 Family Photo Studio', target: 'world-group' },
              { label: '📖 Party Picture Book', target: 'book' },
            ]
          : pageType === 'book'
            ? [
                { label: '🎄 Live Village', target: 'tv' },
                { label: '📸 Upload Pics & Videos', target: 'book-upload' },
                { label: '✨ Add Character / Dog', target: 'studio' },
              ]
            : [
                { label: '🎄 Live Village', target: 'tv' },
                { label: '🐾 Add a Dog / Pet', target: 'studio-pet' },
                { label: '📸 Make a Card', target: 'world-group' },
                { label: '📖 Picture Book', target: 'book' },
              ];
      if (guidePolicy.allowLiveSanta && window.SantaLiveVoice && typeof window.SantaLiveVoice.start === 'function') {
        introActions.unshift({ label: '📞 Call Santa Live', target: 'live-santa' });
      }
      const dynamicTitle =
        document.getElementById('booth-party-title')?.textContent?.replace(/^[^\w]+/, '').trim() ||
        document.getElementById('ks-title')?.textContent?.replace(/^[^\w]+/, '').split('—')[0].trim() ||
        'your Holiday World';
      appendSantaMessage(
        `Ho Ho Ho! Welcome to ${dynamicTitle}! Tap any quick question below or type what you want to do — I’ll point you right to the exact button!`,
        introActions,
        { allowVoice: Boolean(guidePolicy.allowElevenLabsTts) }
      );
    }
  }

  function closePanel() {
    stopVoiceCapture(false);
    panel.classList.remove('is-open');
    sgPushedHistory = false;
    stopSantaVoice();
  }

  window.addEventListener('popstate', () => {
    if (panel.classList.contains('is-open')) {
      closePanel();
    }
  });

  // Render quick question chips
  for (const item of QUICK_PROMPTS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sg-chip';
    b.textContent = item.label;
    b.addEventListener('click', () => askSanta(item.q));
    chipsEl.appendChild(b);
  }

  fab.addEventListener('click', () => {
    if (panel.classList.contains('is-open')) closePanel();
    else openPanel();
  });
  closeBtn.addEventListener('click', closePanel);
  if (liveCallBtn) {
    liveCallBtn.addEventListener('click', () => runAction('live-santa'));
  }
  micBtn.addEventListener('click', toggleVoiceAsk);
  stopMicBtn.addEventListener('click', () => stopVoiceCapture(true));
  voiceToggleBtn.addEventListener('click', () => {
    voiceAuto = !voiceAuto;
    voiceToggleBtn.classList.toggle('is-on', voiceAuto);
    voiceToggleBtn.textContent = voiceAuto ? '🔊 Voice On' : '🔇 Voice';
    if (!voiceAuto) stopSantaVoice();
  });

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = inputEl.value.trim();
    if (!val) return;
    inputEl.value = '';
    askSanta(val);
  });

  window.SantaGuide = {
    open: openPanel,
    close: closePanel,
    ask: askSanta,
    talk: toggleVoiceAsk,
    runAction,
    refreshPolicy: applyGuidePolicy,
  };
})();
