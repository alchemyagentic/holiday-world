/* =========================================================================
   HOLIDAY WORLD GAMES ROOM — Shared Live Games Room Controller
   Works inside Play tab (5-tab mobile nav preserved!) AND dedicated /games!
   Uses actual server state & capabilities — never fakes unfinished games.
   ========================================================================= */
(function () {
  'use strict';

  function esc(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));
  }

  let howToModalEl = null;

  function ensureHowToModal() {
    if (howToModalEl) return howToModalEl;
    const el = document.createElement('div');
    el.id = 'gr-howto-backdrop';
    el.className = 'gr-howto-backdrop is-hidden';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'gr-howto-title');
    el.innerHTML = `
      <div class="gr-howto-card">
        <div class="gr-howto-head">
          <h3 id="gr-howto-title">How to Play</h3>
          <button id="gr-howto-close" class="gr-howto-close" type="button" aria-label="Close instructions">✕</button>
        </div>
        <div id="gr-howto-meta" class="gr-meta-list"></div>
        <ol id="gr-howto-steps" class="gr-howto-steps"></ol>
        <p id="gr-howto-note" class="gr-note"></p>
        <div id="gr-howto-foot" class="gr-howto-foot"></div>
      </div>
    `;
    document.body.appendChild(el);
    el.addEventListener('click', (e) => {
      if (e.target === el) closeHowTo();
    });
    el.querySelector('#gr-howto-close').addEventListener('click', closeHowTo);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !el.classList.contains('is-hidden')) closeHowTo();
    });
    howToModalEl = el;
    return el;
  }

  function closeHowTo() {
    if (howToModalEl) howToModalEl.classList.add('is-hidden');
  }

  function openHowTo(game, onAction) {
    const el = ensureHowToModal();
    el.querySelector('#gr-howto-title').textContent = `${game.emoji || '🎲'} ${game.title}`;
    const meta = el.querySelector('#gr-howto-meta');
    meta.innerHTML = [
      `<span class="gr-meta-chip">👥 ${esc(game.playersLabel)}</span>`,
      `<span class="gr-meta-chip">${esc(game.soloLabel)}</span>`,
      `<span class="gr-meta-chip">${esc(game.tvRequirement)}</span>`,
      `<span class="gr-meta-chip">${esc(game.multiHouseholdLabel)}</span>`,
    ].join('');

    const stepsEl = el.querySelector('#gr-howto-steps');
    stepsEl.innerHTML = (game.howToPlay || []).map((s) => `<li>${esc(s)}</li>`).join('');
    el.querySelector('#gr-howto-note').textContent = game.notes || '';

    const foot = el.querySelector('#gr-howto-foot');
    foot.innerHTML = '';
    if (game.available && game.actions?.primaryAction) {
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'gr-btn gr-btn-primary';
      playBtn.textContent = `${game.emoji || '▶'} ${game.actions.primary || 'Play Now'}`;
      playBtn.addEventListener('click', () => {
        closeHowTo();
        onAction(game.actions.primaryAction, game);
      });
      foot.appendChild(playBtn);
    }
    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'gr-btn gr-btn-sub';
    doneBtn.textContent = 'Got It';
    doneBtn.addEventListener('click', closeHowTo);
    foot.appendChild(doneBtn);

    el.classList.remove('is-hidden');
  }

  function createController(opts = {}) {
    const container = typeof opts.container === 'string' ? document.querySelector(opts.container) : opts.container;
    if (!container) return null;

    const slug = opts.slug || 'holiday-village';
    const layout = opts.layout || 'compact'; // 'compact' (inside mobile Play tab) | 'wide' (dedicated /games page)
    let latestData = null;
    let loading = false;

    async function handleAction(actionName, game) {
      if (typeof opts.onAction === 'function') {
        const handled = await opts.onAction(actionName, game);
        if (handled !== false) return;
      }
      const slugEnc = encodeURIComponent(slug);
      const isPhone = window.innerWidth < 760;
      if (actionName === 'open-feud') {
        location.href = isPhone ? `/v/${slugEnc}/join?tab=feud` : `/v/${slugEnc}/feud`;
      } else if (actionName === 'watch-feud') {
        location.href = `/v/${slugEnc}/feud`;
      } else if (actionName === 'open-snowball') {
        location.href = `/v/${slugEnc}/join?tab=play&focus=snowball`;
      } else if (actionName === 'open-scavenger') {
        location.href = `/v/${slugEnc}?open=passport`;
      } else if (actionName === 'open-tree') {
        location.href = `/v/${slugEnc}/tree`;
      } else if (actionName === 'open-sketch') {
        location.href = `/v/${slugEnc}/sketch`;
      } else if (actionName === 'watch-sketch') {
        location.href = `/v/${slugEnc}/sketch?tv=1`;
      } else if (actionName === 'open-toybox' || actionName === 'join-toybox' || actionName === 'watch-toybox') {
        try {
          const activeChar =
            (typeof opts.getActiveChar === 'function' ? opts.getActiveChar() : null) ||
            (window.FamilySocial && typeof window.FamilySocial.getActiveChar === 'function'
              ? window.FamilySocial.getActiveChar()
              : null);
          const storedCharId =
            activeChar?.id ||
            localStorage.getItem(`gl_active_char_${slug}`) ||
            localStorage.getItem(`hw_my_char_${slug}`) ||
            '';
          const storedName =
            activeChar?.name ||
            localStorage.getItem(`hw_my_char_name_${slug}`) ||
            'Family Driver';
          let role = 'driver';
          if (actionName === 'watch-toybox') {
            role = 'spectator';
          } else if (actionName === 'join-toybox') {
            role = isPhone ? 'chaos' : 'driver';
          } else {
            role = isPhone ? 'driver' : 'driver';
          }
          const res = await fetch(`/api/games/toybox/launch?village=${slugEnc}`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              role,
              joinExisting: actionName === 'join-toybox' || actionName === 'watch-toybox',
              roomCode: game?.roomCode || '',
              displayName: storedName,
              characterId: storedCharId,
              characterName: storedName,
              returnSurface: 'games',
            }),
          });
          const payload = await res.json();
          if (res.ok && payload?.launchUrl) {
            location.href = payload.launchUrl;
          } else if (typeof opts.onStatus === 'function') {
            opts.onStatus(payload?.error || 'Magical Toy Garage is getting ready — check back soon!');
          }
        } catch (_) {}
      } else if (actionName === 'watch-village') {
        location.href = `/v/${slugEnc}`;
      } else if (actionName === 'start-dance' || actionName === 'start-ceili') {
        const style = actionName === 'start-ceili' ? 'ceili' : 'honky-tonk';
        try {
          await fetch(`/api/stage/event?village=${slugEnc}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ village: slug, event: 'dance-party', danceStyle: style }),
          });
          if (typeof opts.onStatus === 'function') {
            opts.onStatus(
              style === 'ceili'
                ? '☘️ Irish Céilí Dance Party started across the whole family village!'
                : '🎸 Honky-Tonk Dance Party started across the whole family village!'
            );
          }
          refresh();
        } catch (_) {}
      } else if (actionName === 'invite') {
        if (window.FamilySocial && typeof window.FamilySocial.openInviteModal === 'function') {
          window.FamilySocial.openInviteModal({ defaultReason: game?.inviteReason || 'games' });
        }
      }
    }

    function render(data) {
      if (!data || !Array.isArray(data.games)) return;
      latestData = data;

      const wrap = document.createElement('section');
      wrap.className = 'gr-section';
      wrap.setAttribute('aria-label', 'Holiday World Games Room');

      const onlineText =
        data.totalOnline > 0
          ? `🟢 ${data.totalOnline} ${data.totalOnline === 1 ? 'relative' : 'relatives'} online`
          : '🎄 Ready anytime';
      const liveGamesText = `${data.liveCount} playable now`;

      const liveItems = Array.isArray(data.whatsPlayingNow) ? data.whatsPlayingNow.slice(0, 6) : [];
      const liveStripHtml = liveItems.length
        ? `
          <div class="gr-live-strip" id="gr-whats-playing" aria-label="Who is playing right now">
            <div class="gr-live-strip-label">✨ Happening Across the Family Right Now</div>
            <div class="gr-live-pills">
              ${liveItems
                .map(
                  (item) => `
                <div class="gr-live-pill">
                  <span class="gr-live-pill-text">${esc(item.emoji)} <strong>${esc(item.name)}</strong> ${esc(item.activityLabel)}</span>
                  ${
                    item.joinAction && item.joinAction !== 'stay-games'
                      ? `<button type="button" class="gr-live-join-btn" data-live-join="${esc(item.joinAction)}" data-live-room="${esc(item.roomCode || '')}">${esc(item.joinLabel || 'Join')} →</button>`
                      : ''
                  }
                </div>`
                )
                .join('')}
            </div>
          </div>`
        : '';

      wrap.innerHTML = `
        <div class="gr-head">
          <div class="gr-title-wrap">
            <span class="gr-kicker">🎄 Christmas Parlor • Multi-Household Play</span>
            <h2 class="gr-title">🎲 Family Games Room</h2>
            <p class="gr-sub">Play together across rooms or miles, or jump in solo right on your phone.</p>
          </div>
          <div class="gr-head-pills">
            <span class="gr-summary-pill is-live">${esc(onlineText)}</span>
            <span class="gr-summary-pill">${esc(liveGamesText)}</span>
          </div>
        </div>
        ${liveStripHtml}
        <div class="gr-grid${layout === 'wide' ? ' is-wide' : ''}" id="gr-cards-grid"></div>
      `;

      wrap.querySelectorAll('[data-live-join]').forEach((btn) => {
        btn.addEventListener('click', () =>
          handleAction(btn.dataset.liveJoin, btn.dataset.liveRoom ? { roomCode: btn.dataset.liveRoom } : null)
        );
      });

      const grid = wrap.querySelector('#gr-cards-grid');

      for (const game of data.games) {
        const card = document.createElement('article');
        card.className = `gr-card${game.isActiveNow ? ' is-live-now' : ''}${!game.available ? ' is-upcoming' : ''}`;
        card.dataset.gameId = game.id;
        card.dataset.gameStatus = game.status;

        const statusClass = !game.available ? 'is-soon' : game.isActiveNow ? 'is-active' : 'is-ready';
        const artUrl = game.artwork || game.fallbackArtwork || '/assets/scenes/village.jpg';

        const modesHtml =
          Array.isArray(game.modesPreview) && game.modesPreview.length
            ? `<div class="gr-modes-row">${game.modesPreview.map((m) => `<span class="gr-mode-tag">${esc(m)}</span>`).join('')}</div>`
            : '';

        card.innerHTML = `
          <div class="gr-art-banner" style="background-image:url('${esc(artUrl)}')">
            <div class="gr-art-top">
              <span class="gr-status-pill ${statusClass}">${esc(game.activeBadge)}</span>
            </div>
            <div class="gr-art-title-row">
              <span class="gr-art-emoji" aria-hidden="true">${esc(game.emoji || '🎲')}</span>
              <div class="gr-art-title-wrap">
                <h3>${esc(game.title)}</h3>
              </div>
            </div>
          </div>
          <div class="gr-card-body">
            <p class="gr-desc">${esc(game.subtitle)}</p>
            <div class="gr-meta-list">
              <span class="gr-meta-chip">👥 ${esc(game.playersLabel)}</span>
              <span class="gr-meta-chip">${esc(game.soloLabel)}</span>
              <span class="gr-meta-chip">${esc(game.tvRequirement)}</span>
              <span class="gr-meta-chip">${esc(game.multiHouseholdLabel)}</span>
            </div>
            ${modesHtml}
            <p class="gr-note">${esc(game.notes || '')}</p>
            <div class="gr-actions">
              <div class="gr-actions-primary-row"></div>
              <div class="gr-actions-sub-row"></div>
            </div>
          </div>
        `;

        const primRow = card.querySelector('.gr-actions-primary-row');
        const subRow = card.querySelector('.gr-actions-sub-row');

        if (game.available && game.actions?.primaryAction) {
          const pBtn = document.createElement('button');
          pBtn.type = 'button';
          pBtn.className = 'gr-btn gr-btn-primary';
          pBtn.dataset.grAction = game.actions.primaryAction;
          pBtn.textContent = `${game.emoji || '▶'} ${game.actions.primary}`;
          pBtn.addEventListener('click', () => handleAction(game.actions.primaryAction, game));
          primRow.appendChild(pBtn);

          if (game.actions.secondaryAction && game.actions.secondaryLabel) {
            const sBtn = document.createElement('button');
            sBtn.type = 'button';
            sBtn.className = 'gr-btn gr-btn-pine';
            sBtn.dataset.grAction = game.actions.secondaryAction;
            sBtn.textContent = game.actions.secondaryLabel;
            sBtn.addEventListener('click', () => handleAction(game.actions.secondaryAction, game));
            primRow.appendChild(sBtn);
          }
        }

        if (game.available && game.actions?.canWatch && game.actions?.watchAction) {
          const wBtn = document.createElement('button');
          wBtn.type = 'button';
          wBtn.className = 'gr-btn gr-btn-sub';
          wBtn.dataset.grAction = game.actions.watchAction;
          wBtn.textContent = `👀 ${game.actions.watchLabel || 'Watch Game'}`;
          wBtn.addEventListener('click', () => handleAction(game.actions.watchAction, game));
          subRow.appendChild(wBtn);
        }

        const howBtn = document.createElement('button');
        howBtn.type = 'button';
        howBtn.className = 'gr-btn gr-btn-sub';
        howBtn.dataset.grAction = 'how-to-play';
        howBtn.textContent = game.available ? '❓ How to Play' : '📖 How It Works';
        howBtn.addEventListener('click', () => openHowTo(game, handleAction));
        subRow.appendChild(howBtn);

        if (game.available && game.actions?.canInvite) {
          const invBtn = document.createElement('button');
          invBtn.type = 'button';
          invBtn.className = 'gr-btn gr-btn-sub';
          invBtn.dataset.grAction = 'invite';
          invBtn.textContent = '📣 Invite Family';
          invBtn.addEventListener('click', () => handleAction('invite', game));
          subRow.appendChild(invBtn);
        }

        grid.appendChild(card);
      }

      container.innerHTML = '';
      container.appendChild(wrap);

      if (typeof opts.onSummaryUpdate === 'function') {
        opts.onSummaryUpdate(data);
      }
    }

    async function refresh() {
      if (loading) return latestData;
      loading = true;
      try {
        const res = await fetch(`/api/games/summary?village=${encodeURIComponent(slug)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!res.ok) return latestData;
        const data = await res.json();
        if (data && data.ok) render(data);
        return data;
      } catch (_) {
        return latestData;
      } finally {
        loading = false;
      }
    }

    refresh();

    return {
      refresh,
      getData: () => latestData,
    };
  }

  window.FamilyGamesRoom = {
    createController,
    openHowTo,
    closeHowTo,
  };
})();
