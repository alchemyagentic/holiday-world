/* ============================================================================
   Shared Family Social Engine — Live Presence Helpers, "Take Me to Everyone",
   "Invite Family", and Warm Incoming Invitation Toast Cards.
   Works across Welcome Hub, Phone Studio/Play/Map, Village Stage, Picture Book.
   Zero external messaging, zero GPS, zero paid AI calls ($0.00).
   ============================================================================ */
(function () {
  const INVITE_REASONS_DEFAULT = [
    { id: 'join', emoji: '👋', label: 'Come join me!' },
    { id: 'games', emoji: '🎲', label: "Let's play in the Games Room!" },
    { id: 'feud', emoji: '🎯', label: "Let's play Family Feud!" },
    { id: 'scavenger', emoji: '🧭', label: "Let's hunt for Christmas treasures!" },
    { id: 'snowball', emoji: '❄️', label: 'Snowball fight!' },
    { id: 'dance', emoji: '💃', label: 'Come dance!' },
    { id: 'picture', emoji: '📸', label: "Let's take a picture!" },
    { id: 'santa', emoji: '🎅', label: 'Come see Santa!' },
    { id: 'tree', emoji: '🎄', label: 'Come decorate the family tree with me!' },
    { id: 'explore', emoji: '🗺️', label: 'Come see this place!' },
    { id: 'celebrate', emoji: '🥂', label: 'Come celebrate!' },
  ];

  const cfg = {
    slug: '',
    getPresence: () => cachedPresence,
    getActiveChar: () => null,
    getCurrentPlace: () => ({ districtId: 'gingerbread', districtName: 'Gingerbread Lane', interiorId: '' }),
    isBusyOrEditing: () => false,
    isCleanTvPresentation: () => false,
    onJoinGathering: null,
    onNavigatePlace: null,
    onOpenBook: null,
    onOpenGuestbook: null,
    onOpenVillage: null,
    onToastMessage: null,
    sessionId: '',
  };

  let cachedPresence = null;
  let inviteReasons = INVITE_REASONS_DEFAULT.slice();
  let activeInviteToast = null;
  let inviteToastTimer = null;
  let inviteQueue = [];
  const seenInviteIds = new Set();

  function esc(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));
  }

  function getSessionId() {
    if (cfg.sessionId) return cfg.sessionId;
    try {
      let sid = sessionStorage.getItem('hw_presence_sid_v1');
      if (!sid) {
        sid = `sid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        sessionStorage.setItem('hw_presence_sid_v1', sid);
      }
      cfg.sessionId = sid;
      return sid;
    } catch (_) {
      cfg.sessionId = `sid-${Date.now().toString(36)}`;
      return cfg.sessionId;
    }
  }

  function renderAvatarStackHtml(people, maxShow = 4) {
    const list = Array.isArray(people) ? people : [];
    if (!list.length) return '';
    const shown = list.slice(0, maxShow);
    const extra = list.length - shown.length;
    let html = '<span class="fux-avatar-stack" aria-hidden="true">';
    for (const p of shown) {
      const initial = esc((p.name || '?').trim().charAt(0).toUpperCase());
      if (p.avatarUrl) {
        html += `<span class="fux-avatar-dot" title="${esc(p.name)}"><img src="${esc(p.avatarUrl)}" alt="" loading="lazy" /></span>`;
      } else {
        html += `<span class="fux-avatar-dot" title="${esc(p.name)}">${initial}</span>`;
      }
    }
    if (extra > 0) {
      html += `<span class="fux-avatar-dot fux-avatar-more">+${extra}</span>`;
    }
    html += '</span>';
    return html;
  }

  function formatNamesShort(people, maxNames = 2) {
    const names = (people || []).map((p) => p.name).filter(Boolean);
    if (!names.length) return '';
    if (names.length === 1) return names[0];
    if (names.length === 2) return `${names[0]} and ${names[1]}`;
    const head = names.slice(0, maxNames);
    const rest = names.length - head.length;
    return `${head.join(', ')} and ${rest} ${rest === 1 ? 'other' : 'others'}`;
  }

  async function fetchFreshPresence() {
    if (!cfg.slug) return cachedPresence;
    const ch = cfg.getActiveChar?.();
    const q = new URLSearchParams({ village: cfg.slug });
    if (ch?.id) q.set('charId', ch.id);
    try {
      const res = await fetch(`/api/family/presence?${q.toString()}`, { cache: 'no-store' });
      if (!res.ok) return cachedPresence;
      const data = await res.json();
      if (data.presence) cachedPresence = data.presence;
      if (Array.isArray(data.inviteReasons) && data.inviteReasons.length) {
        inviteReasons = data.inviteReasons;
      }
      if (Array.isArray(data.pendingInvites)) {
        data.pendingInvites.forEach((inv) => handleIncomingInvite(inv));
      }
      return cachedPresence;
    } catch (_) {
      return cachedPresence;
    }
  }

  function updatePresence(presence) {
    if (presence && typeof presence === 'object') {
      cachedPresence = presence;
    }
  }

  function defaultNavigate(target) {
    const slug = cfg.slug || 'holiday-village';
    if (target.kind === 'feud' || target.activity === 'feud') {
      location.href = `/v/${encodeURIComponent(slug)}/join?tab=feud`;
      return;
    }
    if (target.kind === 'scavenger' || target.activity === 'scavenger') {
      location.href = `/v/${encodeURIComponent(slug)}?open=passport`;
      return;
    }
    if (target.kind === 'games' || target.activity === 'games') {
      location.href = `/v/${encodeURIComponent(slug)}/games`;
      return;
    }
    if (target.kind === 'sketch' || target.activity === 'sketch') {
      location.href = `/v/${encodeURIComponent(slug)}/sketch`;
      return;
    }
    if (target.kind === 'toybox' || target.activity === 'toybox') {
      location.href = `/v/${encodeURIComponent(slug)}/games?launchToybox=join`;
      return;
    }
    if (target.kind === 'tree' || target.activity === 'tree') {
      location.href = `/v/${encodeURIComponent(slug)}/tree`;
      return;
    }
    const q = new URLSearchParams({ view: 'village' });
    if (target.districtId) q.set('district', target.districtId);
    if (target.interiorId) q.set('room', target.interiorId);
    location.href = `/v/${encodeURIComponent(slug)}?${q.toString()}`;
  }

  function joinGathering(gathering) {
    closeModal('fux-everyone-modal');
    if (typeof cfg.onJoinGathering === 'function') {
      cfg.onJoinGathering(gathering);
      return;
    }
    if (
      gathering.kind === 'tree' ||
      gathering.activity === 'tree' ||
      gathering.kind === 'scavenger' ||
      gathering.activity === 'scavenger' ||
      gathering.kind === 'games' ||
      gathering.activity === 'games' ||
      gathering.kind === 'sketch' ||
      gathering.activity === 'sketch' ||
      gathering.kind === 'toybox' ||
      gathering.activity === 'toybox'
    ) {
      defaultNavigate(gathering);
      return;
    }
    if (typeof cfg.onNavigatePlace === 'function' && gathering.kind !== 'feud') {
      cfg.onNavigatePlace({
        districtId: gathering.districtId,
        districtName: gathering.districtName || gathering.label,
        interiorId: gathering.interiorId || '',
        interiorName: gathering.interiorName || '',
      });
      return;
    }
    defaultNavigate(gathering);
  }

  // Modal lifecycle with Escape + Browser Back support
  const openModalIds = [];
  function ensureModalRoot(id) {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('div');
      el.id = id;
      el.className = 'fux-backdrop is-hidden';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      el.addEventListener('click', (e) => {
        if (e.target === el) closeModal(id);
      });
      document.body.appendChild(el);
    }
    return el;
  }

  function showModal(id) {
    const el = ensureModalRoot(id);
    const wasHidden = el.classList.contains('is-hidden');
    el.classList.remove('is-hidden');
    if (wasHidden) {
      if (!openModalIds.includes(id)) openModalIds.push(id);
      try {
        history.pushState({ fuxModal: id, ts: Date.now() }, '', location.href);
      } catch (_) {}
    }
    const firstBtn = el.querySelector('button, a[href], [tabindex="0"]');
    if (firstBtn) setTimeout(() => firstBtn.focus?.(), 40);
    return el;
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('is-hidden');
    const idx = openModalIds.indexOf(id);
    if (idx >= 0) openModalIds.splice(idx, 1);
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openModalIds.length) {
      closeModal(openModalIds[openModalIds.length - 1]);
    }
  });

  window.addEventListener('popstate', () => {
    if (openModalIds.length) {
      closeModal(openModalIds[openModalIds.length - 1]);
    }
  });

  // =========================================================================
  // 1. TAKE ME TO EVERYONE MODAL
  // =========================================================================
  async function openTakeMeToEveryone() {
    const modal = showModal('fux-everyone-modal');
    modal.setAttribute('aria-label', 'Take Me to Everyone');
    modal.innerHTML = `
      <div class="fux-dialog">
        <div class="fux-dialog-head">
          <div>
            <h2 class="fux-dialog-title">👨‍👩‍👧‍👦 Take Me to Everyone</h2>
            <p class="fux-dialog-sub">Checking where our family is gathered right now…</p>
          </div>
          <button type="button" class="fux-close-btn" data-fux-close="fux-everyone-modal">✕ Close</button>
        </div>
      </div>
    `;
    modal.querySelector('[data-fux-close]')?.addEventListener('click', () => closeModal('fux-everyone-modal'));

    const p = (await fetchFreshPresence()) || cfg.getPresence?.() || {};
    const primary = p.primaryGathering || null;
    const others = Array.isArray(p.otherGatherings) ? p.otherGatherings : [];
    const slug = cfg.slug || 'holiday-village';
    const myChar = cfg.getActiveChar?.();

    // Check if the only person online is literally just me!
    const onlyMe =
      primary &&
      primary.kind === 'location' &&
      primary.activeCount === 1 &&
      primary.spectatorCount === 0 &&
      primary.tvCount === 0 &&
      myChar?.id &&
      primary.participants?.[0]?.id === myChar.id &&
      others.length === 0;

    let bodyHtml = '';
    if (!primary || onlyMe) {
      bodyHtml = `
        <div class="fux-solo-card">
          <h3>🎄 Have a look around while everyone’s away</h3>
          <p>
            Nobody else is online at this exact moment — feel free to explore the village, step inside cozy rooms, enjoy
            the instrumental holiday music, or browse the Picture Book!
          </p>
          <div class="fux-solo-actions">
            <button type="button" id="fux-solo-explore" class="fux-btn fux-btn-pine fux-btn-block">
              🏘️ Explore the Village
            </button>
            <a id="fux-solo-book" class="fux-btn fux-btn-gold fux-btn-block" href="/v/${encodeURIComponent(slug)}/book">
              📖 See Our Family Pictures
            </a>
            <a id="fux-solo-guestbook" class="fux-btn fux-btn-cream fux-btn-block" href="/v/${encodeURIComponent(slug)}/book#guestbook-section">
              💌 Leave a Christmas Message
            </a>
          </div>
        </div>
      `;
    } else {
      bodyHtml = `
        <div class="fux-gathering-hero">
          <div class="fux-gathering-eyebrow">
            <span class="fux-live-dot"></span>
            <span>Main Family Gathering Right Now</span>
          </div>
          <h3 class="fux-gathering-headline">${esc(primary.emoji || '🎄')} ${esc(primary.headline)}</h3>
          <p class="fux-gathering-sub">${esc(primary.subline || 'Tap below to join right in — nobody else gets moved.')}</p>
          ${
            primary.participants?.length
              ? `<div class="fux-gathering-people">
                  ${renderAvatarStackHtml(primary.participants, 6)}
                  <span style="font-size:14.5px;font-weight:700;color:#ffeab5">${esc(formatNamesShort(primary.participants, 3))}</span>
                </div>`
              : ''
          }
          <button type="button" id="fux-join-primary" class="fux-btn fux-btn-gold fux-btn-block">
            ${primary.kind === 'feud' ? '🎯' : '👋'} ${esc(primary.cta || 'Join Them')} →
          </button>
        </div>
      `;

      if (others.length > 0) {
        bodyHtml += `<span class="fux-section-lbl">Other Active Spots</span><div class="fux-gathering-list">`;
        others.forEach((g, idx) => {
          bodyHtml += `
            <div class="fux-gathering-row">
              <div class="fux-gathering-row-copy">
                <strong>${esc(g.emoji || '🎄')} ${esc(g.label)}</strong>
                <small>${esc(g.headline)}</small>
                ${g.participants?.length ? `<div style="margin-top:6px">${renderAvatarStackHtml(g.participants, 4)}</div>` : ''}
              </div>
              <button type="button" class="fux-btn fux-btn-pine" data-fux-other-idx="${idx}" style="min-width:118px">
                ${esc(g.cta || 'Join Them')}
              </button>
            </div>
          `;
        });
        bodyHtml += `</div>`;
      }
    }

    modal.innerHTML = `
      <div class="fux-dialog">
        <div class="fux-dialog-head">
          <div>
            <h2 class="fux-dialog-title">👨‍👩‍👧‍👦 Take Me to Everyone</h2>
            <p class="fux-dialog-sub">Jump right to where our family is gathered — safely, without moving anyone else.</p>
          </div>
          <button type="button" class="fux-close-btn" data-fux-close="fux-everyone-modal">✕ Close</button>
        </div>
        ${bodyHtml}
      </div>
    `;

    modal.querySelector('[data-fux-close]')?.addEventListener('click', () => closeModal('fux-everyone-modal'));
    modal.querySelector('#fux-join-primary')?.addEventListener('click', () => joinGathering(primary));
    modal.querySelectorAll('[data-fux-other-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = others[Number(btn.dataset.fuxOtherIdx)];
        if (g) joinGathering(g);
      });
    });
    modal.querySelector('#fux-solo-explore')?.addEventListener('click', () => {
      closeModal('fux-everyone-modal');
      if (typeof cfg.onOpenVillage === 'function') cfg.onOpenVillage();
      else location.href = `/v/${encodeURIComponent(slug)}?view=village`;
    });
  }

  // =========================================================================
  // 2. INVITE FAMILY — SEND MODAL
  // =========================================================================
  async function openInviteModal(placeOpts = {}) {
    const modal = showModal('fux-invite-modal');
    modal.setAttribute('aria-label', 'Invite Family');

    const p = (await fetchFreshPresence()) || cfg.getPresence?.() || {};
    const myChar = cfg.getActiveChar?.();
    const curPlace = cfg.getCurrentPlace?.() || {};
    const targetDistrictId = placeOpts.districtId || curPlace.districtId || 'gingerbread';
    const targetDistrictName = placeOpts.districtName || curPlace.districtName || 'Gingerbread Lane';
    const targetInteriorId = placeOpts.interiorId !== undefined ? placeOpts.interiorId : curPlace.interiorId || '';
    const targetInteriorName = placeOpts.interiorName !== undefined ? placeOpts.interiorName : curPlace.interiorName || '';
    const displayPlace = targetInteriorName || targetDistrictName;
    const activity = placeOpts.activity || 'village';

    const onlineOthers = (p.onlineChars || []).filter((c) => !myChar?.id || c.id !== myChar.id);
    let toEveryone = onlineOthers.length > 0;
    const selectedIds = new Set(onlineOthers.map((c) => c.id));
    let selectedReasonId = placeOpts.defaultReasonId || (activity === 'feud' ? 'feud' : activity === 'tree' ? 'tree' : 'join');

    function render() {
      const hasRecipients = onlineOthers.length > 0;
      const recipientCards = hasRecipients
        ? `
          <button type="button" class="fux-recipient-btn${toEveryone ? ' is-selected' : ''}" id="fux-inv-everyone" style="grid-column:1/-1">
            <span style="font-size:22px">👨‍👩‍👧‍👦</span>
            <span>Everyone Online (${onlineOthers.length})</span>
            <span class="fux-check-mark">${toEveryone ? '✓' : ''}</span>
          </button>
          ${onlineOthers
            .map((c) => {
              const isSel = !toEveryone && selectedIds.has(c.id);
              const av = c.avatarUrl
                ? `<span class="fux-avatar-dot" style="margin-left:0"><img src="${esc(c.avatarUrl)}" alt="" /></span>`
                : `<span class="fux-avatar-dot" style="margin-left:0">${esc((c.name || '?')[0])}</span>`;
              return `
                <button type="button" class="fux-recipient-btn${isSel ? ' is-selected' : ''}" data-inv-char="${esc(c.id)}">
                  ${av}
                  <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c.name)}</span>
                  <span class="fux-check-mark">${isSel ? '✓' : ''}</span>
                </button>
              `;
            })
            .join('')}
        `
        : `
          <div class="fux-solo-card" style="grid-column:1/-1;text-align:left">
            <h3 style="font-size:17px">Nobody else is online right now</h3>
            <p style="margin-bottom:0;font-size:14.5px">
              As soon as family members open the link on their phones, their miniature portraits will appear right here so you can invite them over in one tap!
            </p>
          </div>
        `;

      const reasonCards = inviteReasons
        .map(
          (r) => `
          <button type="button" class="fux-reason-btn${selectedReasonId === r.id ? ' is-selected' : ''}" data-inv-reason="${esc(r.id)}">
            <span>${esc(r.emoji)}</span>
            <span>${esc(r.label)}</span>
          </button>
        `
        )
        .join('');

      const targetCount = toEveryone ? onlineOthers.length : selectedIds.size;

      modal.innerHTML = `
        <div class="fux-dialog">
          <div class="fux-dialog-head">
            <div>
              <h2 class="fux-dialog-title">📣 Invite Family</h2>
              <p class="fux-dialog-sub">Invite family to join you at <strong>${esc(displayPlace)}</strong>. Nobody gets moved unless they tap Join!</p>
            </div>
            <button type="button" class="fux-close-btn" data-fux-close="fux-invite-modal">✕ Close</button>
          </div>

          <span class="fux-section-lbl">1. Who would you like to invite?</span>
          <div class="fux-recipient-grid">${recipientCards}</div>

          <span class="fux-section-lbl">2. Pick a message</span>
          <div class="fux-reason-grid">${reasonCards}</div>

          <div id="fux-invite-status" class="fux-invite-status" role="status" aria-live="polite"></div>

          <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
            <button type="button" id="fux-send-invite-btn" class="fux-btn fux-btn-primary" style="flex:1 1 200px" ${!hasRecipients || targetCount === 0 ? 'disabled' : ''}>
              📣 Send Invitation${targetCount > 0 ? ` (${targetCount})` : ''}
            </button>
            <button type="button" class="fux-btn fux-btn-cream" data-fux-close="fux-invite-modal">Cancel</button>
          </div>
        </div>
      `;

      modal.querySelectorAll('[data-fux-close]').forEach((b) =>
        b.addEventListener('click', () => closeModal('fux-invite-modal'))
      );

      modal.querySelector('#fux-inv-everyone')?.addEventListener('click', () => {
        toEveryone = !toEveryone;
        if (toEveryone) {
          onlineOthers.forEach((c) => selectedIds.add(c.id));
        } else {
          selectedIds.clear();
        }
        render();
      });

      modal.querySelectorAll('[data-inv-char]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cid = btn.dataset.invChar;
          if (toEveryone) {
            toEveryone = false;
            selectedIds.clear();
            selectedIds.add(cid);
          } else if (selectedIds.has(cid)) {
            selectedIds.delete(cid);
          } else {
            selectedIds.add(cid);
          }
          render();
        });
      });

      modal.querySelectorAll('[data-inv-reason]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedReasonId = btn.dataset.invReason;
          render();
        });
      });

      modal.querySelector('#fux-send-invite-btn')?.addEventListener('click', async () => {
        const statusEl = modal.querySelector('#fux-invite-status');
        const sendBtn = modal.querySelector('#fux-send-invite-btn');
        if (sendBtn) sendBtn.disabled = true;
        if (statusEl) {
          statusEl.classList.remove('is-error');
          statusEl.textContent = 'Sending your invitation…';
        }
        try {
          const res = await fetch(`/api/family/invite?village=${encodeURIComponent(cfg.slug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              village: cfg.slug,
              fromCharId: myChar?.id || '',
              fromName: myChar?.name || 'Family Member',
              fromSessionId: getSessionId(),
              toEveryone,
              targetCharIds: [...selectedIds],
              districtId: targetDistrictId,
              interiorId: targetInteriorId,
              activity,
              reasonId: selectedReasonId,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            if (statusEl) {
              statusEl.classList.add('is-error');
              statusEl.textContent = data.error || 'Could not send invitation.';
            }
            if (sendBtn) sendBtn.disabled = false;
            return;
          }
          if (statusEl) {
            statusEl.classList.remove('is-error');
            statusEl.textContent = `✨ Invitation sent to ${toEveryone ? 'everyone online' : `${data.invite.targetCharIds.length} family ${data.invite.targetCharIds.length === 1 ? 'member' : 'members'}`}!`;
          }
          setTimeout(() => closeModal('fux-invite-modal'), 1100);
        } catch (err) {
          if (statusEl) {
            statusEl.classList.add('is-error');
            statusEl.textContent = 'Network hiccup — please try again.';
          }
          if (sendBtn) sendBtn.disabled = false;
        }
      });
    }

    render();
  }

  // =========================================================================
  // 3. RECEIVING AN INVITATION (Warm Toast Card — never interrupts TVs/drafts!)
  // =========================================================================
  function ensureInviteToastEl() {
    let el = document.getElementById('fux-invite-toast');
    if (!el) {
      el = document.createElement('aside');
      el.id = 'fux-invite-toast';
      el.className = 'fux-invite-toast is-hidden';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    return el;
  }

  function dismissInviteToast() {
    clearTimeout(inviteToastTimer);
    activeInviteToast = null;
    const el = document.getElementById('fux-invite-toast');
    if (el) el.classList.add('is-hidden');
    if (inviteQueue.length > 0) {
      const next = inviteQueue.shift();
      setTimeout(() => showInviteToast(next), 300);
    }
  }

  function showInviteToast(invite) {
    if (!invite || !invite.id) return;
    if (cfg.isCleanTvPresentation?.()) return; // Never clutter Big Screen TV presentation mode!
    if (invite.expiresAt && Date.now() >= invite.expiresAt) return;

    activeInviteToast = invite;
    const el = ensureInviteToastEl();
    const busy = Boolean(cfg.isBusyOrEditing?.());
    const avatarHtml = invite.fromAvatarUrl
      ? `<img src="${esc(invite.fromAvatarUrl)}" alt="${esc(invite.fromName)}" />`
      : esc((invite.fromName || '?')[0].toUpperCase());

    el.innerHTML = `
      <div class="fux-invite-toast-top">
        <div class="fux-invite-toast-avatar">${avatarHtml}</div>
        <div class="fux-invite-toast-copy">
          <p class="fux-invite-toast-headline">
            🎄 ${esc(invite.fromName)} wants you to join them at <span>${esc(invite.placeName)}</span>!
          </p>
          <p class="fux-invite-toast-reason">${esc(invite.reasonEmoji || '👋')} “${esc(invite.reasonLabel || 'Come join me!')}”</p>
        </div>
        ${invite.placeImage ? `<img class="fux-invite-toast-thumb" src="${esc(invite.placeImage)}" alt="" />` : ''}
      </div>
      ${
        busy
          ? `<div class="fux-invite-toast-note">💾 Your work in progress is saved — tap Join whenever you’re ready, or Maybe Later to stay right here.</div>`
          : ''
      }
      <div class="fux-invite-toast-actions">
        <button type="button" id="fux-inv-accept" class="fux-btn fux-btn-pine">
          👋 Join ${esc(invite.fromName)}
        </button>
        <button type="button" id="fux-inv-decline" class="fux-btn fux-btn-cream">
          Maybe Later
        </button>
      </div>
    `;
    el.classList.remove('is-hidden');

    el.querySelector('#fux-inv-decline')?.addEventListener('click', () => {
      respondInvite(invite, 'decline');
      dismissInviteToast();
    });

    el.querySelector('#fux-inv-accept')?.addEventListener('click', async () => {
      const btn = el.querySelector('#fux-inv-accept');
      if (btn) btn.disabled = true;
      const resp = await respondInvite(invite, 'accept');
      if (!resp || !resp.ok) {
        if (typeof cfg.onToastMessage === 'function') {
          cfg.onToastMessage('That invitation has expired — check Take Me to Everyone to see where family is now!');
        }
        dismissInviteToast();
        return;
      }

      // Gracefully handle inviter moving or disconnecting before acceptance!
      if (resp.inviterMoved && resp.inviterCurrentPlace) {
        const cur = resp.inviterCurrentPlace;
        el.innerHTML = `
          <div class="fux-invite-toast-top">
            <div class="fux-invite-toast-avatar">${avatarHtml}</div>
            <div class="fux-invite-toast-copy">
              <p class="fux-invite-toast-headline">${esc(invite.fromName)} just headed over to ${esc(cur.displayName)}!</p>
              <p class="fux-invite-toast-reason">Where would you like to go?</p>
            </div>
          </div>
          <div class="fux-invite-toast-actions">
            <button type="button" id="fux-inv-go-new" class="fux-btn fux-btn-pine">Join at ${esc(cur.displayName)}</button>
            <button type="button" id="fux-inv-go-orig" class="fux-btn fux-btn-cream">Visit ${esc(invite.placeName)}</button>
          </div>
        `;
        el.querySelector('#fux-inv-go-new')?.addEventListener('click', () => {
          dismissInviteToast();
          joinGathering({
            kind: 'location',
            districtId: cur.districtId,
            districtName: cur.districtName,
            interiorId: cur.interiorId || '',
            interiorName: cur.interiorName || '',
          });
        });
        el.querySelector('#fux-inv-go-orig')?.addEventListener('click', () => {
          dismissInviteToast();
          joinGathering({
            kind: invite.activity === 'feud' ? 'feud' : invite.activity === 'tree' ? 'tree' : 'location',
            activity: invite.activity,
            districtId: invite.districtId,
            districtName: invite.districtName,
            interiorId: invite.interiorId || '',
            interiorName: invite.interiorName || '',
          });
        });
        return;
      }

      if (resp.inviterOffline) {
        el.innerHTML = `
          <div class="fux-invite-toast-top">
            <div class="fux-invite-toast-avatar">${avatarHtml}</div>
            <div class="fux-invite-toast-copy">
              <p class="fux-invite-toast-headline">${esc(invite.fromName)} stepped away for a moment</p>
              <p class="fux-invite-toast-reason">Would you still like to visit ${esc(invite.placeName)}?</p>
            </div>
          </div>
          <div class="fux-invite-toast-actions">
            <button type="button" id="fux-inv-go-still" class="fux-btn fux-btn-pine">Visit ${esc(invite.placeName)}</button>
            <button type="button" id="fux-inv-stay" class="fux-btn fux-btn-cream">Stay Here</button>
          </div>
        `;
        el.querySelector('#fux-inv-go-still')?.addEventListener('click', () => {
          dismissInviteToast();
          joinGathering({
            kind: invite.activity === 'feud' ? 'feud' : invite.activity === 'tree' ? 'tree' : 'location',
            activity: invite.activity,
            districtId: invite.districtId,
            districtName: invite.districtName,
            interiorId: invite.interiorId || '',
            interiorName: invite.interiorName || '',
          });
        });
        el.querySelector('#fux-inv-stay')?.addEventListener('click', dismissInviteToast);
        return;
      }

      dismissInviteToast();
      joinGathering({
        kind: invite.activity === 'feud' ? 'feud' : invite.activity === 'tree' ? 'tree' : 'location',
        activity: invite.activity,
        districtId: invite.districtId,
        districtName: invite.districtName,
        interiorId: invite.interiorId || '',
        interiorName: invite.interiorName || '',
      });
    });

    clearTimeout(inviteToastTimer);
    const msLeft = invite.expiresAt ? Math.max(15000, Math.min(60000, invite.expiresAt - Date.now())) : 45000;
    inviteToastTimer = setTimeout(dismissInviteToast, msLeft);
  }

  async function respondInvite(invite, response) {
    const myChar = cfg.getActiveChar?.();
    try {
      const res = await fetch(`/api/family/invite/${encodeURIComponent(invite.id)}/respond?village=${encodeURIComponent(cfg.slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          village: cfg.slug,
          charId: myChar?.id || '',
          responderName: myChar?.name || 'Family Member',
          response,
        }),
      });
      return await res.json();
    } catch (_) {
      return { ok: false };
    }
  }

  function handleIncomingInvite(invite) {
    if (!invite || !invite.id || seenInviteIds.has(invite.id)) return;
    if (cfg.isCleanTvPresentation?.()) return;
    const myChar = cfg.getActiveChar?.();
    if (myChar?.id && invite.fromCharId === myChar.id) return;
    seenInviteIds.add(invite.id);
    if (activeInviteToast) {
      inviteQueue.push(invite);
    } else {
      showInviteToast(invite);
    }
  }

  function handleInviteResponse(msg) {
    if (!msg || cfg.isCleanTvPresentation?.()) return;
    if (msg.response === 'accepted' && typeof cfg.onToastMessage === 'function') {
      cfg.onToastMessage(`🎉 ${msg.responderName || 'A family member'} is on their way to ${msg.placeName || 'join you'}!`);
    }
  }

  window.FamilySocial = {
    init(options = {}) {
      Object.assign(cfg, options || {});
      getSessionId();
    },
    getSessionId,
    updatePresence,
    fetchFreshPresence,
    getPresence: () => cachedPresence,
    openTakeMeToEveryone,
    openInviteModal,
    handleIncomingInvite,
    handleInviteResponse,
    renderAvatarStackHtml,
    formatNamesShort,
    closeAll() {
      [...openModalIds].forEach((id) => closeModal(id));
    },
  };
})();
