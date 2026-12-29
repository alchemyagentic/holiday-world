/* =========================================================================
   VILLAGE SCAVENGER HUNT & PERSONAL HOLIDAY PASSPORT
   26 Discoveries across 13 built-in scenes • 4 Earned Keepsakes • $0.00 AI
   ========================================================================= */
(function () {
  'use strict';

  const FINDER_KEY_STORAGE = 'hw_scavenger_finder_key_v1';
  const PERSONAL_LOCAL_PREFIX = 'hw_scavenger_personal_v1_';
  const SPARKLES_HIDDEN_KEY = 'hw_scavenger_sparkles_hidden_v1';

  let state = null;
  let villageSlug = 'holiday-village';
  let onNavigateScene = null;
  let activeTab = 'regions';
  let toastTimer = null;
  let sparklesVisible = true;
  let mountedTargets = []; // { el, sceneKey, isInterior }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getOrCreateFinderKey() {
    try {
      let k = localStorage.getItem(FINDER_KEY_STORAGE);
      if (!k) {
        k = 'exp_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
        localStorage.setItem(FINDER_KEY_STORAGE, k);
      }
      return k;
    } catch {
      return 'exp_guest';
    }
  }

  function getCurrentFinderName() {
    try {
      const saved =
        localStorage.getItem(`hw_my_char_name_${villageSlug}`) ||
        localStorage.getItem('hw_last_author_name') ||
        '';
      if (saved && saved.trim()) return saved.trim().slice(0, 48);
    } catch {
      // ignore
    }
    return 'Family Explorer';
  }

  function getLocalPersonalSet() {
    try {
      const raw = JSON.parse(localStorage.getItem(PERSONAL_LOCAL_PREFIX + villageSlug) || '[]');
      return new Set(Array.isArray(raw) ? raw : []);
    } catch {
      return new Set();
    }
  }

  function saveLocalPersonalIds(ids) {
    try {
      const set = getLocalPersonalSet();
      for (const id of ids || []) set.add(id);
      localStorage.setItem(PERSONAL_LOCAL_PREFIX + villageSlug, JSON.stringify([...set]));
    } catch {
      // ignore
    }
  }

  function resolveCanonicalSceneKey(sceneId, sceneName, isInterior) {
    const id = String(sceneId || '').toLowerCase().trim();
    const name = String(sceneName || '').toLowerCase().trim();
    const both = `${id} ${name}`;

    if (isInterior) {
      if (id === 'gingerbread-hearth' || id === 'interior' || both.includes('cozy hearth') || both.includes('gingerbread hearth')) {
        return 'gingerbread-hearth';
      }
      if (id === 'reindeer-barn-interior' || both.includes('reindeer stall')) return 'reindeer-barn-interior';
      if (id === 'workshop-floor' || both.includes('workshop floor')) return 'workshop-floor';
      if (id === 'express-railcar-interior' || both.includes('cocoa car') || both.includes('railcar')) return 'express-railcar-interior';
      if (id === 'chalet-lounge' || both.includes('cocoa lounge')) return 'chalet-lounge';
      if (id === 'hoboken-bakery-interior' || both.includes('bakery')) return 'hoboken-bakery-interior';
      return id;
    }

    if (id === 'gingerbread' || both.includes('gingerbread')) return 'gingerbread';
    if (id === 'nashville' || both.includes('opry') || both.includes('honky')) return 'nashville';
    if (id === 'ranch' || both.includes('reindeer barn')) return 'ranch';
    if (id === 'workshop' || both.includes('toy workshop')) return 'workshop';
    if (id === 'express' || both.includes('express depot')) return 'express';
    if (id === 'rink' || both.includes('frozen pond') || both.includes('skating')) return 'rink';
    if (id === 'chalet' || both.includes('alpine')) return 'chalet';
    if (id === 'hoboken' || both.includes('hoboken')) return 'hoboken';
    return id;
  }

  function isQuietActivityBlockingSound() {
    // Respect active voice recording, voice playback, Family Feud stage, or quiet memorial candle moment!
    if (document.body.classList.contains('mode-feud')) return true;
    const voiceAudio = document.getElementById('ft-voice-audio');
    if (voiceAudio && !voiceAudio.paused) return true;
    const recBtn = document.querySelector('[data-recording="true"], .is-recording');
    if (recBtn) return true;
    return false;
  }

  function playGentleChime() {
    if (isQuietActivityBlockingSound()) return;
    if (window.HolidayAudio && typeof window.HolidayAudio.playTreeSparkle === 'function') {
      try {
        window.HolidayAudio.playTreeSparkle();
      } catch {
        // ignore
      }
    }
  }

  function ensureToastEl() {
    let el = document.getElementById('scav-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'scav-toast';
      el.className = 'scav-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    return el;
  }

  function showToast(emoji, title, story, ms = 4800) {
    const el = ensureToastEl();
    el.innerHTML = `
      <div class="scav-toast-icon" aria-hidden="true">${escapeHtml(emoji || '✨')}</div>
      <div>
        <div class="scav-toast-title">${escapeHtml(title)}</div>
        <div class="scav-toast-story">${escapeHtml(story)}</div>
      </div>
    `;
    el.classList.add('is-open');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-open'), ms);
  }

  async function fetchState() {
    const slugEnc = encodeURIComponent(villageSlug);
    const finder = encodeURIComponent(getOrCreateFinderKey());
    const res = await fetch(`/api/family/scavenger?village=${slugEnc}&year=2026&finder=${finder}`, {
      credentials: 'same-origin',
    });
    if (!res.ok) return null;
    const data = await res.json();
    state = data;
    if (Array.isArray(data.personalFoundIds)) {
      saveLocalPersonalIds(data.personalFoundIds);
    }
    updateBadgesAndSparkles();
    return data;
  }

  async function recordDiscoveries({ discoveryIds = [], silent = false } = {}) {
    const slugEnc = encodeURIComponent(villageSlug);
    const res = await fetch(`/api/family/scavenger/discover?village=${slugEnc}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        discoveryIds,
        finderName: getCurrentFinderName(),
        finderKey: getOrCreateFinderKey(),
        year: 2026,
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.state) {
      state = data.state;
      if (Array.isArray(data.state.personalFoundIds)) {
        saveLocalPersonalIds(data.state.personalFoundIds);
      }
    }
    updateBadgesAndSparkles();
    renderModalIfOpen();

    if (!silent) {
      const primary =
        (data.newlyFoundGlobal && data.newlyFoundGlobal[0]) ||
        (data.newlyFoundPersonal && data.newlyFoundPersonal[0]) ||
        (state && state.discoveries && state.discoveries.find((d) => discoveryIds.includes(d.id)));
      if (primary) {
        playGentleChime();
        const prog = state ? ` (${state.foundCount} of ${state.totalCount} village treasures found!)` : '';
        showToast(primary.emoji, `✨ Discovered: ${primary.title}`, `${primary.story}${prog}`, 5400);
      }
      if (Array.isArray(data.newlyUnlockedOrnaments) && data.newlyUnlockedOrnaments.length > 0) {
        const orn = data.newlyUnlockedOrnaments[0];
        setTimeout(() => {
          showToast(
            '🏆',
            `Earned Location Keepsake Unlocked: ${orn.title}!`,
            `Visit the Community Christmas Tree to see your newly earned ${orn.regionName} keepsake ornament!`,
            6500
          );
        }, 1200);
      }
      if (data.newlyUnlockedTreeLighting) {
        setTimeout(() => {
          showToast(
            '✨',
            'Collaborative Tree Lighting Unlocked!',
            'You found 10+ treasures together! Tap “Light the Village Tree” in the Passport or Tree view!',
            6800
          );
        }, 2000);
      }
    }
    return data;
  }

  async function triggerTreeLighting(hostPreview = false) {
    const slugEnc = encodeURIComponent(villageSlug);
    const res = await fetch(`/api/family/scavenger/tree-lighting?village=${slugEnc}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        triggeredBy: getCurrentFinderName(),
        year: 2026,
        hostPreview: Boolean(hostPreview),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showToast('🎄', 'Keep Exploring Together!', data.error || 'Find more treasures together to unlock Tree Lighting!', 4500);
      return null;
    }
    if (data.state) state = data.state;
    updateBadgesAndSparkles();
    renderModalIfOpen();
    celebrateTreeLightingLocally(data.celebration);
    return data;
  }

  function celebrateTreeLightingLocally(celebration) {
    if (!celebration) return;
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced) {
      document.body.classList.add('ft-tree-lighting-active');
      setTimeout(() => document.body.classList.remove('ft-tree-lighting-active'), 5600);
    }
    playGentleChime();
    const who = celebration.triggeredBy || 'The Village';
    const headline = celebration.grand
      ? '✨ Grand Village Tree Illumination! ✨'
      : '🎄 Community Christmas Tree Lighting Celebration!';
    showToast(
      '✨',
      headline,
      `${who} lit up the Community Christmas Tree (${celebration.foundCount}/${celebration.totalCount} treasures discovered across the village)!`,
      6200
    );
    window.dispatchEvent(new CustomEvent('hw:tree-lighting', { detail: celebration }));
  }

  function updateBadgesAndSparkles() {
    const found = state ? state.foundCount : 0;
    const total = state ? state.totalCount : 26;
    document.querySelectorAll('[data-scav-count]').forEach((el) => {
      el.textContent = `${found}/${total}`;
    });
    document.body.classList.toggle('scav-sparkles-hidden', !sparklesVisible);

    // Refresh all mounted scene sparkle layers
    mountedTargets = mountedTargets.filter((t) => t.el && t.el.isConnected);
    for (const t of mountedTargets) {
      renderSparklesInto(t.el, t.sceneKey);
    }

    window.dispatchEvent(new CustomEvent('hw:scavenger-updated', { detail: state }));
  }

  function renderSparklesInto(containerEl, sceneKey) {
    if (!containerEl || !state || !Array.isArray(state.discoveries)) return;

    let layer = containerEl.querySelector(':scope > .scav-sparkle-layer');
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'scav-sparkle-layer';
      layer.setAttribute('aria-label', 'Scavenger hunt discoveries');
      containerEl.appendChild(layer);
    }
    const items = state.discoveries.filter((d) => d.sceneKey === sceneKey);
    layer.innerHTML = '';
    const personalLocal = getLocalPersonalSet();

    for (const item of items) {
      const isFound = Boolean(item.found || personalLocal.has(item.id));
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `scav-sparkle-btn${isFound ? ' is-found' : ''}`;
      btn.style.left = `${item.x}%`;
      btn.style.top = `${item.y}%`;
      btn.dataset.discoveryId = item.id;
      btn.setAttribute(
        'aria-label',
        isFound ? `${item.title} (Already discovered)` : `Discover hidden Christmas treasure: ${item.title}`
      );
      btn.innerHTML = `
        <span aria-hidden="true">${isFound ? '✓' : '✦'}</span>
        <span class="scav-sparkle-tip">${isFound ? `✓ ${escapeHtml(item.title)}` : `${escapeHtml(item.emoji)} Hidden Treasure!`}</span>
      `;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (isFound && item.personalFound) {
          showToast(item.emoji, `✓ ${item.title} (Stamped in Your Passport)`, item.story, 4000);
        } else {
          recordDiscoveries({ discoveryIds: [item.id] });
        }
      });
      layer.appendChild(btn);
    }
  }

  function mountSceneSparkles(containerEl, sceneId, sceneName, isInterior = false) {
    if (!containerEl) return;
    const sceneKey = resolveCanonicalSceneKey(sceneId, sceneName, isInterior);
    const existing = mountedTargets.find((t) => t.el === containerEl);
    if (existing) {
      existing.sceneKey = sceneKey;
      existing.isInterior = Boolean(isInterior);
    } else {
      mountedTargets.push({ el: containerEl, sceneKey, isInterior: Boolean(isInterior) });
    }
    if (state) {
      renderSparklesInto(containerEl, sceneKey);
    }
  }

  function ensureModal() {
    let modal = document.getElementById('scav-passport-modal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'scav-passport-modal';
    modal.className = 'scav-modal is-hidden';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'scav-passport-title');
    modal.innerHTML = `
      <div class="scav-dialog">
        <div class="scav-head">
          <div>
            <h2 id="scav-passport-title">📘 Village Holiday Passport &amp; Scavenger Hunt</h2>
            <p class="scav-head-sub">Explore all 13 built-in scenes across Gingerbread Lane, Starlight Rink, Santa’s Workshop &amp; more to uncover 26 hidden holiday treasures together!</p>
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
              <a id="scav-nav-games" href="/v/${encodeURIComponent(villageSlug || 'holiday-village')}/games" style="text-decoration:none;padding:5px 11px;border-radius:999px;background:rgba(218,165,32,0.18);border:1px solid rgba(250,227,162,0.42);color:#fae3a2;font-size:12px;font-weight:800">🎲 ← Games</a>
              <button id="scav-nav-village" type="button" style="cursor:pointer;padding:5px 11px;border-radius:999px;background:rgba(36,112,72,0.45);border:1px solid rgba(158,212,186,0.4);color:#e8fff2;font-size:12px;font-weight:800">🎄 ← Village</button>
              <a id="scav-nav-tree" href="/v/${encodeURIComponent(villageSlug || 'holiday-village')}/tree" style="text-decoration:none;padding:5px 11px;border-radius:999px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.22);color:#fff7e6;font-size:12px;font-weight:800">🎄 Community Tree</a>
              <button id="scav-nav-invite" type="button" style="cursor:pointer;padding:5px 11px;border-radius:999px;background:rgba(255,255,255,0.1);border:1px solid rgba(255,255,255,0.22);color:#fff7e6;font-size:12px;font-weight:800">📣 Invite</button>
            </div>
          </div>
          <button id="scav-modal-close" class="scav-close" type="button" aria-label="Close Holiday Passport">✕</button>
        </div>
        <div class="scav-summary-strip" id="scav-summary-strip"></div>
        <div class="scav-tabs" role="tablist" aria-label="Holiday Passport Views">
          <button type="button" class="scav-tab is-active" data-scav-tab="regions" role="tab">🗺️ World Passport (26)</button>
          <button type="button" class="scav-tab" data-scav-tab="personal" role="tab">📘 My Stamps</button>
          <button type="button" class="scav-tab" data-scav-tab="earned" role="tab">🏆 Earned Keepsakes (4)</button>
          <button type="button" class="scav-tab" id="scav-toggle-sparkles-btn" style="margin-left:auto">✨ Hide Hints on Map</button>
        </div>
        <div class="scav-body" id="scav-modal-body"></div>
      </div>
    `;
    document.body.appendChild(modal);

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closePassport();
    });
    modal.querySelector('#scav-modal-close').addEventListener('click', closePassport);
    modal.querySelector('#scav-nav-village')?.addEventListener('click', closePassport);
    modal.querySelector('#scav-nav-invite')?.addEventListener('click', () => {
      if (window.FamilySocial?.openInviteModal) {
        window.FamilySocial.openInviteModal({ defaultReason: 'scavenger' });
      }
    });
    modal.querySelectorAll('[data-scav-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.scavTab;
        renderModalContent();
      });
    });
    modal.querySelector('#scav-toggle-sparkles-btn').addEventListener('click', () => {
      sparklesVisible = !sparklesVisible;
      try {
        localStorage.setItem(SPARKLES_HIDDEN_KEY, sparklesVisible ? '0' : '1');
      } catch {
        // ignore
      }
      updateBadgesAndSparkles();
      renderModalContent();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.classList.contains('is-hidden')) {
        closePassport();
      }
    });
    return modal;
  }

  function renderModalIfOpen() {
    const modal = document.getElementById('scav-passport-modal');
    if (modal && !modal.classList.contains('is-hidden')) {
      renderModalContent();
    }
  }

  function renderModalContent() {
    const modal = ensureModal();
    const strip = modal.querySelector('#scav-summary-strip');
    const body = modal.querySelector('#scav-modal-body');
    const toggleBtn = modal.querySelector('#scav-toggle-sparkles-btn');

    modal.querySelectorAll('[data-scav-tab]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.scavTab === activeTab);
    });
    if (toggleBtn) {
      toggleBtn.textContent = sparklesVisible ? '✨ Sparkles: ON' : '✨ Sparkles: OFF';
    }

    if (!state) {
      body.innerHTML = `<p style="padding:18px;text-align:center">Loading your Holiday Passport…</p>`;
      return;
    }

    const pct = Math.min(100, Math.round((state.foundCount / Math.max(1, state.totalCount)) * 100));
    const personalSet = new Set([...(state.personalFoundIds || []), ...getLocalPersonalSet()]);
    const tl = state.treeLighting || {};
    const remainingToLight = Math.max(0, (tl.discoveryThreshold || 10) - state.foundCount);

    strip.innerHTML = `
      <div class="scav-progress-wrap">
        <div class="scav-progress-labels">
          <span>👨‍👩‍👧‍👦 Collective Village Progress: ${state.foundCount} / ${state.totalCount} Treasures (${pct}%)</span>
          <span>📘 Your Stamps: ${personalSet.size} • 🏆 Keepsakes: ${(state.earnedOrnaments || []).length}/${state.totalRegions}</span>
        </div>
        <div class="scav-progress-track">
          <div class="scav-progress-fill" style="width:${pct}%"></div>
        </div>
      </div>
      <button type="button" id="scav-btn-light-tree" class="scav-lighting-btn" ${tl.unlocked ? '' : 'disabled'}>
        ${
          tl.unlocked
            ? `✨ Light the Village Tree!${tl.litCount ? ` (${tl.litCount}×)` : ''}`
            : `🎄 Tree Lighting (${remainingToLight} more to unlock)`
        }
      </button>
    `;
    const lightBtn = strip.querySelector('#scav-btn-light-tree');
    if (lightBtn && tl.unlocked) {
      lightBtn.addEventListener('click', () => triggerTreeLighting(false));
    }

    if (activeTab === 'earned') {
      const catalog = state.allEarnedCatalog || [];
      body.innerHTML = `
        <div class="scav-earned-notice">
          <strong>🏆 Earned Location Keepsakes vs. Personal Ornaments:</strong>
          Completing any region together unlocks an official <em>Earned Discovery Keepsake</em> on the Community Christmas Tree!
          These earned keepsakes live on their own shelf so your personal ornaments, photos, and recorded voice messages always shine front and center.
        </div>
        <div class="scav-earned-grid">
          ${catalog
            .map(
              (orn) => `
            <div class="scav-earned-card ${orn.unlocked ? 'is-unlocked' : ''}">
              <span class="scav-earned-tag">${orn.unlocked ? '✓ UNLOCKED KEEPSAKE' : '🔒 REGION KEEPSAKE'}</span>
              <div style="font-size:24px;margin-top:2px">${escapeHtml(orn.emoji)} <strong style="font-size:16px;color:#fae3a2">${escapeHtml(orn.title)}</strong></div>
              <div style="font-size:12.5px;color:#9ed4ba;font-weight:700">${escapeHtml(orn.regionName)}</div>
              <div style="font-size:13px;line-height:1.4;color:#dce8e1">${escapeHtml(orn.blurb)}</div>
            </div>
          `
            )
            .join('')}
        </div>
      `;
      return;
    }

    if (activeTab === 'personal') {
      const mine = (state.discoveries || []).filter((d) => personalSet.has(d.id));
      if (!mine.length) {
        body.innerHTML = `
          <div class="scav-earned-notice" style="text-align:center;padding:24px">
            <div style="font-size:32px;margin-bottom:8px">📘✨</div>
            <strong>Your Personal Holiday Passport is ready for its first stamp!</strong><br/>
            Tap any glowing golden <strong>✦</strong> star across Gingerbread Lane, Starlight Rink, Santa’s Toy Workshop, or the Alpine Chalet to earn your first stamp — zero pressure and completely optional.
          </div>
        `;
        return;
      }
      body.innerHTML = `
        <div class="scav-earned-notice">
          📘 <strong>My Personal Holiday Stamps (${mine.length} of ${state.totalCount}):</strong>
          Every treasure you’ve personally spotted across Holiday World!
        </div>
        <div class="scav-items-grid">
          ${mine
            .map(
              (d) => `
            <div class="scav-item is-found">
              <div class="scav-item-head"><span>${escapeHtml(d.emoji)} ${escapeHtml(d.title)}</span><span>✅</span></div>
              <div class="scav-item-scene">📍 ${escapeHtml(d.sceneName)}</div>
              <div class="scav-item-clue">${escapeHtml(d.story)}</div>
            </div>
          `
            )
            .join('')}
        </div>
      `;
      return;
    }

    // Default tab: All 4 Regions & 26 Treasures
    const regions = state.regions || [];
    const byRegion = new Map();
    for (const d of state.discoveries || []) {
      if (!byRegion.has(d.regionId)) byRegion.set(d.regionId, []);
      byRegion.get(d.regionId).push(d);
    }

    body.innerHTML = regions
      .map((reg) => {
        const items = byRegion.get(reg.id) || [];
        return `
          <section class="scav-region-card ${reg.complete ? 'is-complete' : ''}">
            <div class="scav-region-top">
              <div>
                <div class="scav-region-title">${escapeHtml(reg.emoji)} ${escapeHtml(reg.name)}</div>
                <div style="font-size:12.5px;color:#cde0d6;margin-top:2px">${escapeHtml(reg.subtitle)}</div>
              </div>
              <span class="scav-region-badge">
                ${reg.complete ? `🏆 Complete! Earned: ${escapeHtml(reg.earnedOrnament.title)}` : `${reg.foundCount} / ${reg.totalCount} Found`}
              </span>
            </div>
            <div class="scav-items-grid">
              ${items
                .map((d) => {
                  const found = Boolean(d.found);
                  return `
                    <div class="scav-item ${found ? 'is-found' : ''}">
                      <div class="scav-item-head">
                        <span>${escapeHtml(d.emoji)} ${escapeHtml(d.title)}</span>
                        <span>${found ? '✅' : '✦'}</span>
                      </div>
                      <div class="scav-item-scene">📍 ${escapeHtml(d.sceneName)}</div>
                      <div class="scav-item-clue">${found ? escapeHtml(d.story) : `<em>Hint:</em> ${escapeHtml(d.clue)}`}</div>
                      <div class="scav-item-foot">
                        <span>${found ? `Found by ${escapeHtml(d.firstFoundBy || 'Explorer')}` : 'Waiting to be found'}</span>
                        ${
                          typeof onNavigateScene === 'function'
                            ? `<button type="button" class="scav-visit-btn" data-jump-scene="${escapeHtml(d.sceneKey)}" data-jump-type="${escapeHtml(d.sceneType)}">Visit →</button>`
                            : ''
                        }
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          </section>
        `;
      })
      .join('');

    body.querySelectorAll('[data-jump-scene]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.jumpScene;
        const type = btn.dataset.jumpType;
        closePassport();
        if (typeof onNavigateScene === 'function') {
          onNavigateScene(key, type);
        }
      });
    });
  }

  async function openPassport(initialTab = 'regions') {
    activeTab = initialTab;
    const modal = ensureModal();
    modal.classList.remove('is-hidden');
    if (!state) {
      await fetchState();
    }
    renderModalContent();
    updateBadgesAndSparkles();
    modal.querySelector('#scav-modal-close')?.focus();
  }

  function closePassport() {
    const modal = document.getElementById('scav-passport-modal');
    if (modal) modal.classList.add('is-hidden');
    updateBadgesAndSparkles();
  }

  function handleWsEvent(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'scavenger:progress') {
      fetchState().then(() => renderModalIfOpen());
    } else if (msg.type === 'tree:lighting-celebration' && msg.celebration) {
      celebrateTreeLightingLocally(msg.celebration);
      fetchState().then(() => renderModalIfOpen());
    }
  }

  async function init({ slug, navigateToScene } = {}) {
    if (slug) villageSlug = slug;
    if (typeof navigateToScene === 'function') onNavigateScene = navigateToScene;
    try {
      sparklesVisible = localStorage.getItem(SPARKLES_HIDDEN_KEY) !== '1';
    } catch {
      sparklesVisible = true;
    }

    await fetchState();
  }

  window.FamilyScavenger = {
    init,
    fetchState,
    openPassport,
    closePassport,
    mountSceneSparkles,
    recordDiscoveries,
    triggerTreeLighting,
    handleWsEvent,
    resolveCanonicalSceneKey,
    getState: () => state,
  };
})();
