/* =========================================================================
   MINIATURE SNOWBALL ARENA — Reusable Phone & Stage Cameo Animation Engine
   Renders actual existing character miniatures, snowball arc, snow powder
   burst, playful reaction, online/offline delivery badge, and Throw Back!
   $0.00 AI cost.
   ========================================================================= */
(function () {
  'use strict';

  const FROSTY_DATA_URL =
    'data:image/svg+xml,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 150">
        <ellipse cx="60" cy="140" rx="34" ry="7" fill="rgba(12,26,44,0.28)"/>
        <circle cx="60" cy="108" r="30" fill="#ffffff" stroke="#c8e1f5" stroke-width="3"/>
        <circle cx="60" cy="68" r="22" fill="#ffffff" stroke="#c8e1f5" stroke-width="3"/>
        <circle cx="60" cy="39" r="15" fill="#ffffff" stroke="#c8e1f5" stroke-width="3"/>
        <rect x="44" y="21" width="32" height="5" rx="2" fill="#1e2430"/>
        <rect x="49" y="6" width="22" height="17" rx="3" fill="#1e2430"/>
        <rect x="49" y="18" width="22" height="4" fill="#c92332"/>
        <path d="M44 51 Q60 58 76 51" fill="none" stroke="#c92332" stroke-width="7" stroke-linecap="round"/>
        <rect x="65" y="51" width="7" height="19" rx="3" fill="#c92332"/>
        <circle cx="55" cy="36" r="2.2" fill="#1e2430"/>
        <circle cx="65" cy="36" r="2.2" fill="#1e2430"/>
        <polygon points="60,39 74,42 60,44" fill="#f07f21"/>
        <circle cx="60" cy="64" r="2.6" fill="#1e2430"/>
        <circle cx="60" cy="75" r="2.6" fill="#1e2430"/>
        <circle cx="60" cy="96" r="2.6" fill="#1e2430"/>
      </svg>`
    );

  let rafId = null;
  let closeTimer = null;
  let impactTimer = null;
  let rallyCount = 0;
  let lastRallyAt = 0;

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getCharSprite(char, preferredPose = 'idle') {
    if (!char || char.id === 'frosty') return FROSTY_DATA_URL;
    const frames = char.frames || {};
    return frames[preferredPose] || frames.idle || char.heroUrl || char.avatarUrl || FROSTY_DATA_URL;
  }

  function pickReactionLine(target) {
    if (!target || target.id === 'frosty') return 'Hey! Watch the top hat! 🎩❄️';
    if (target.subjectType === 'pet') {
      const lines = ['WOOF! Snowball! 🐾', 'BARK! Got me! ❄️', 'Catch me! 🐾⛄'];
      return lines[Math.floor(Math.random() * lines.length)];
    }
    const lines = ['Hey!! Got me! ❄️', 'Snowball war!! 😆', 'Brrr! Nice shot! ⛄', 'Oh, it’s ON! ❄️'];
    return lines[Math.floor(Math.random() * lines.length)];
  }

  function ensureArenaDom() {
    let wrap = document.getElementById('sb-arena-backdrop');
    if (wrap) return wrap;
    wrap = document.createElement('div');
    wrap.id = 'sb-arena-backdrop';
    wrap.className = 'sb-arena-backdrop is-hidden';
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', 'Snowball showdown animation');
    wrap.innerHTML = `
      <div class="sb-arena-card">
        <div class="sb-arena-top">
          <div id="sb-arena-title" class="sb-arena-title">❄️ Snowball Showdown!</div>
          <button id="sb-arena-close" class="sb-arena-close" type="button" aria-label="Close snowball scene">✕</button>
        </div>
        <div id="sb-arena-stage" class="sb-arena-stage">
          <div id="sb-left-fighter" class="sb-fighter is-left">
            <div id="sb-left-bubble" class="sb-bubble"></div>
            <div class="sb-sprite-wrap"><img id="sb-left-img" class="sb-sprite-img" src="" alt="" /></div>
            <div id="sb-left-name" class="sb-name-pill"></div>
          </div>
          <div id="sb-right-fighter" class="sb-fighter is-right">
            <div id="sb-right-bubble" class="sb-bubble"></div>
            <div class="sb-sprite-wrap"><img id="sb-right-img" class="sb-sprite-img" src="" alt="" /></div>
            <div id="sb-right-name" class="sb-name-pill"></div>
          </div>
          <div id="sb-projectile" class="sb-projectile" aria-hidden="true"></div>
        </div>
        <div class="sb-arena-foot">
          <div id="sb-delivery-line" class="sb-delivery-line"></div>
          <div id="sb-arena-actions" class="sb-arena-actions"></div>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);
    wrap.querySelector('#sb-arena-close').addEventListener('click', close);
    return wrap;
  }

  function clearTimers() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    if (impactTimer) {
      clearTimeout(impactTimer);
      impactTimer = null;
    }
  }

  function close() {
    clearTimers();
    const wrap = document.getElementById('sb-arena-backdrop');
    if (wrap) wrap.classList.add('is-hidden');
  }

  function spawnPowderBurst(stageEl, xPx, yPx) {
    if (!stageEl) return;
    stageEl.querySelectorAll('.sb-puff').forEach((n) => n.remove());
    const count = 12;
    for (let i = 0; i < count; i += 1) {
      const puff = document.createElement('div');
      puff.className = 'sb-puff';
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const dist = 22 + Math.random() * 36;
      const sz = 10 + Math.random() * 14;
      puff.style.left = `${xPx}px`;
      puff.style.top = `${yPx}px`;
      puff.style.width = `${sz}px`;
      puff.style.height = `${sz}px`;
      puff.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
      puff.style.setProperty('--dy', `${Math.sin(angle) * dist - 8}px`);
      stageEl.appendChild(puff);
      setTimeout(() => puff.remove(), 720);
    }
  }

  /**
   * Show a self-contained miniature snowball animation!
   * @param {object} opts
   *   actor: character object { id, name, frames, heroUrl, subjectType }
   *   target: character object or { id: 'frosty', name: 'Frosty' }
   *   perspective: 'sender' | 'recipient' | 'cameo'
   *   delivery: server delivery metadata { deliveryMode, targetOnline, liveStageSockets, targetName }
   *   replayedOnReconnect: boolean
   *   onPrimaryAction: async () => void (e.g. Throw Back or Throw Again)
   *   primaryLabel: string
   */
  function show(opts = {}) {
    clearTimers();
    const wrap = ensureArenaDom();
    const isCameo = opts.perspective === 'cameo';
    wrap.classList.toggle('is-cameo', isCameo);
    wrap.classList.remove('is-hidden');

    const now = Date.now();
    if (now - lastRallyAt < 18000) rallyCount += 1;
    else rallyCount = 1;
    lastRallyAt = now;

    const actor = opts.actor || { id: 'actor', name: 'Someone' };
    const target = opts.target || { id: 'frosty', name: 'Frosty' };
    const delivery = opts.delivery || {};

    const titleEl = wrap.querySelector('#sb-arena-title');
    const stageEl = wrap.querySelector('#sb-arena-stage');
    const leftF = wrap.querySelector('#sb-left-fighter');
    const rightF = wrap.querySelector('#sb-right-fighter');
    const leftImg = wrap.querySelector('#sb-left-img');
    const rightImg = wrap.querySelector('#sb-right-img');
    const leftName = wrap.querySelector('#sb-left-name');
    const rightName = wrap.querySelector('#sb-right-name');
    const leftBub = wrap.querySelector('#sb-left-bubble');
    const rightBub = wrap.querySelector('#sb-right-bubble');
    const proj = wrap.querySelector('#sb-projectile');
    const delivEl = wrap.querySelector('#sb-delivery-line');
    const actionsEl = wrap.querySelector('#sb-arena-actions');

    const rallyBadge = rallyCount >= 2 ? `<span class="sb-rally-badge">🔥 ${rallyCount}× Rally!</span>` : '';
    if (opts.perspective === 'recipient') {
      titleEl.innerHTML = `❄️ Incoming Snowball from ${escapeHtml(actor.name)}! ${rallyBadge}`;
    } else if (isCameo) {
      titleEl.innerHTML = `❄️ Live Village Snowball! ${rallyBadge}`;
    } else {
      titleEl.innerHTML = `❄️ Snowball Launched at ${escapeHtml(target.name)}! ${rallyBadge}`;
    }

    // Left = thrower (snowball pose!), Right = target (idle pose!)
    leftImg.src = getCharSprite(actor, 'snowball');
    leftImg.alt = actor.name;
    leftName.textContent = actor.name;

    rightImg.src = getCharSprite(target, 'idle');
    rightImg.alt = target.name;
    rightName.textContent = target.name;

    leftF.classList.remove('is-throwing', 'is-hit');
    rightF.classList.remove('is-throwing', 'is-hit');
    leftBub.classList.remove('is-visible');
    rightBub.classList.remove('is-visible');
    stageEl.querySelectorAll('.sb-puff').forEach((n) => n.remove());

    leftBub.textContent = `❄️ Heads up, ${target.name}!`;
    rightBub.textContent = pickReactionLine(target);

    // Clear, honest delivery messaging
    delivEl.className = 'sb-delivery-line';
    if (opts.perspective === 'recipient') {
      delivEl.classList.add('is-live');
      delivEl.textContent = opts.replayedOnReconnect
        ? `❄️ ${actor.name} tossed this snowball right as you reconnected — fire one back!`
        : `❄️ Direct hit from ${actor.name}! Tap below to throw right back!`;
    } else if (isCameo) {
      delivEl.textContent = `❄️ ${actor.name} tossed a snowball at ${target.name} across the village!`;
    } else if (target.id === 'frosty' || delivery.deliveryMode === 'npc') {
      delivEl.classList.add('is-live');
      delivEl.textContent =
        delivery.liveStageSockets > 0
          ? '⛄ Direct hit on Frosty! Also live on the big screen.'
          : '⛄ Direct hit on Frosty the Snowman!';
    } else if (delivery.deliveryMode === 'live-recipient' || delivery.targetOnline) {
      delivEl.classList.add('is-live');
      const tvPart = delivery.liveStageSockets > 0 ? ' • 📺 Live on TV too!' : '';
      delivEl.textContent = `🟢 Delivered live to ${target.name}’s phone!${tvPart}`;
    } else {
      delivEl.classList.add('is-offline');
      const tvPart = delivery.liveStageSockets > 0 ? ' & visible on TV' : '';
      delivEl.textContent = `🏠 Hit ${target.name}’s miniature in the village${tvPart} (${target.name} is offline right now).`;
    }

    // Action buttons (Recipient Throw Back or Sender Throw Again)
    actionsEl.innerHTML = '';
    if (!isCameo && typeof opts.onPrimaryAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = opts.perspective === 'recipient' ? 'btn-arena-throw-back' : 'btn-arena-throw-again';
      btn.className = `sb-cta-btn${opts.perspective === 'sender' ? ' is-secondary' : ''}`;
      btn.textContent =
        opts.primaryLabel ||
        (opts.perspective === 'recipient' ? `❄️ Throw Back at ${actor.name}!` : `❄️ Throw Again at ${target.name}!`);
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        const prevTxt = btn.textContent;
        btn.textContent = '❄️ Throwing…';
        try {
          await opts.onPrimaryAction();
        } finally {
          if (btn.isConnected) {
            btn.disabled = false;
            btn.textContent = prevTxt;
          }
        }
      });
      actionsEl.appendChild(btn);
    }

    // Trigger sender windup + sound + smooth parabolic snowball flight -> target impact & powder burst!
    void leftF.offsetWidth;
    leftF.classList.add('is-throwing');
    leftBub.classList.add('is-visible');
    try {
      window.HolidayAudio?.playSnowballPop?.();
    } catch (_) {}

    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const rect = stageEl.getBoundingClientRect();
    const w = rect.width || 380;
    const h = rect.height || 200;
    const startX = w * 0.25;
    const startY = h * 0.56;
    const endX = w * 0.77;
    const endY = h * 0.52;
    const peakY = Math.max(18, Math.min(startY, endY) - 68);

    const onImpact = () => {
      proj.style.opacity = '0';
      rightF.classList.add('is-hit');
      rightBub.classList.add('is-visible');
      spawnPowderBurst(stageEl, endX, endY);
      try {
        window.HolidayAudio?.playGiggleChime?.();
      } catch (_) {}
      // Return thrower to idle pose nicely after follow-through
      setTimeout(() => {
        if (leftImg.isConnected) leftImg.src = getCharSprite(actor, 'idle');
      }, 650);
    };

    if (reduced) {
      impactTimer = setTimeout(onImpact, 120);
    } else {
      const durationMs = 520;
      const t0 = performance.now();
      proj.style.opacity = '1';
      const step = (nowTs) => {
        const t = Math.min(1, (nowTs - t0) / durationMs);
        // Quadratic Bezier arc
        const mt = 1 - t;
        const midX = (startX + endX) / 2;
        const x = mt * mt * startX + 2 * mt * t * midX + t * t * endX;
        const y = mt * mt * startY + 2 * mt * t * peakY + t * t * endY;
        const scale = 0.85 + Math.sin(t * Math.PI) * 0.45;
        proj.style.left = `${x}px`;
        proj.style.top = `${y}px`;
        proj.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(2)})`;
        if (t < 1) {
          rafId = requestAnimationFrame(step);
        } else {
          rafId = null;
          onImpact();
        }
      };
      rafId = requestAnimationFrame(step);
    }

    // Auto-close gently (longer for recipient so they have plenty of time to tap Throw Back!)
    const autoMs = opts.perspective === 'recipient' ? 9500 : isCameo ? 3800 : 5200;
    closeTimer = setTimeout(close, autoMs);
  }

  window.SnowballArena = {
    show,
    close,
    getCharSprite,
  };
})();
