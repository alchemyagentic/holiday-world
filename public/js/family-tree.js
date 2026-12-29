/* ============================================================================
   Holiday World Community Christmas Tree — Interactive Living Tree & Studio
   - Shared across phones, laptops & Big Screen TVs (?tv=1)
   - Zero AI spend ($0.00), real-time WS sync & persistent server storage
   - Cross-browser MediaRecorder (prefers audio/mp4 -> audio/webm + server AAC copy)
   - Smooth background music ducking via HolidayAudio.duckMusic('ornament-voice')
   ============================================================================ */
(function () {
  const OWNER_TOKEN_PREFIX = 'hw_owner_token_';
  const MY_CHAR_PREFIX = 'hw_my_char_';
  const MAX_REC_SEC = 60;

  function detectSlug() {
    const m = location.pathname.match(/^\/v\/([^/]+)\/tree\/?$/i);
    if (m) return decodeURIComponent(m[1]);
    const qp = new URLSearchParams(location.search).get('village');
    return (qp && qp.trim()) || 'holiday-village';
  }

  const slug = detectSlug();
  const slugEnc = encodeURIComponent(slug);
  const urlParams = new URLSearchParams(location.search);
  const isInitialTv = urlParams.get('tv') === '1';

  const state = {
    year: Number.parseInt(urlParams.get('year') || '2026', 10) || 2026,
    years: [2026],
    side: 'front',
    lightsMode: 'multicolor', // 'multicolor' | 'warm' | 'gentle'
    zoom: 1,
    panX: 0,
    panY: 0,
    ornaments: [],
    templates: [],
    colors: [],
    patterns: [],
    characters: [],
    isHost: false,
    isAdmin: false,
    familyTitle: 'Holiday World',
    qrUrl: '',
    filter: 'all',
    search: '',
    selectedId: null,
    spotlightId: null,
    justHungId: null,
    tvMode: isInitialTv,
    memoriesActive: false,
    memoriesIdx: 0,
    memoriesTimer: null,
    ws: null,
    audioPlaying: false,
  };

  // Wizard draft state (strictly local in browser until explicit Save & Hang!)
  const wizard = {
    open: false,
    editId: null,
    step: 1,
    category: 'festive',
    templateId: 'glass-ball',
    title: '',
    household: '',
    dedication: '',
    yearsLabel: '',
    colorHex: '#b91c2c',
    accentHex: '#e8bd5a',
    pattern: 'sparkle',
    charId: '',
    subjectType: 'person',
    photoSourceType: 'none',
    photoRefUrl: '',
    photoFile: null,
    photoPreviewUrl: '',
    photoDataUrl: '',
    originalArtworkDataUrl: '',
    sourceKind: 'ornament',
    sourceRoundWord: '',
    sourceArtistName: '',
    msgMode: 'write', // 'write' | 'record' | 'skip'
    message: '',
    audioBlob: null,
    audioMime: '',
    audioDurationSec: 0,
    audioPreviewUrl: '',
    audioPromptUsed: '',
    removeExistingAudio: false,
    hadExistingAudio: false,
    placeSide: 'auto',
    clientRequestId: '',
    submitting: false,
    recorder: null,
    recStream: null,
    recChunks: [],
    recStartMs: 0,
    recTimerInterval: null,
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) =>
    String(s || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));

  function getOwnerToken() {
    try {
      let tok = localStorage.getItem(OWNER_TOKEN_PREFIX + slug);
      if (!tok) {
        tok = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
        localStorage.setItem(OWNER_TOKEN_PREFIX + slug, tok);
      }
      return tok;
    } catch (_) {
      return '';
    }
  }

  function getMyCharId() {
    try {
      return localStorage.getItem(MY_CHAR_PREFIX + slug) || '';
    } catch (_) {
      return '';
    }
  }

  function formatSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? '0' : ''}${r}`;
  }

  let toastTimer = null;
  function showToast(text, { isMemorial = false, durationMs = 5000 } = {}) {
    const el = $('ft-live-toast');
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-memorial', Boolean(isMemorial));
    el.classList.remove('is-hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('is-hidden'), durationMs);
  }

  // Gentle ambient snowfall (respects prefers-reduced-motion)
  function startSnowfall() {
    const canvas = $('ft-snow-canvas');
    if (!canvas) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = 0;
    let h = 0;
    function resize() {
      w = canvas.width = window.innerWidth;
      h = canvas.height = window.innerHeight;
    }
    resize();
    window.addEventListener('resize', resize);

    const flakes = Array.from({ length: 42 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 1.0 + Math.random() * 2.2,
      vy: 0.3 + Math.random() * 0.65,
      vx: -0.2 + Math.random() * 0.4,
      a: 0.2 + Math.random() * 0.48,
    }));

    function tick() {
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.vy;
        f.x += f.vx + Math.sin(f.y * 0.012) * 0.22;
        if (f.y > h + 6) {
          f.y = -6;
          f.x = Math.random() * w;
        }
        if (f.x < -6) f.x = w + 6;
        if (f.x > w + 6) f.x = -6;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,250,242,${f.a})`;
        ctx.fill();
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  // Populate twinkling fairy lights cleanly across the 6 evergreen SVG tiers
  function populateTreeLights() {
    const g = $('ft-svg-lights');
    if (!g) return;
    g.innerHTML = '';
    const palette = ['#ffe89e', '#ff6e63', '#66dcff', '#7bf0a5', '#ffd166', '#fff5d6'];
    const rows = [
      { y: 245, x1: 430, x2: 570, n: 6 },
      { y: 342, x1: 382, x2: 618, n: 9 },
      { y: 454, x1: 332, x2: 668, n: 12 },
      { y: 576, x1: 278, x2: 722, n: 15 },
      { y: 696, x1: 224, x2: 776, n: 17 },
      { y: 816, x1: 185, x2: 815, n: 19 },
    ];
    let idx = 0;
    const ns = 'http://www.w3.org/2000/svg';
    for (const row of rows) {
      for (let i = 0; i < row.n; i++) {
        const frac = row.n === 1 ? 0.5 : i / (row.n - 1);
        const x = row.x1 + (row.x2 - row.x1) * frac;
        const sag = Math.sin(frac * Math.PI) * 34;
        const y = row.y + sag + (i % 2 === 0 ? -4 : 5);
        const c = document.createElementNS(ns, 'circle');
        c.setAttribute('class', 'ft-bulb');
        c.setAttribute('cx', x.toFixed(1));
        c.setAttribute('cy', y.toFixed(1));
        c.setAttribute('r', (5.4 + (idx % 3) * 0.7).toFixed(1));
        c.setAttribute('fill', palette[idx % palette.length]);
        g.appendChild(c);
        idx += 1;
      }
    }
  }

  // ===========================================================================
  // UNIVERSAL NAVIGATION, MUSIC & BIG SCREEN TV MODE
  // ===========================================================================
  function wireNavLinks(welcomeUrl) {
    const home = $('ft-nav-home');
    const village = $('ft-nav-village');
    const book = $('ft-nav-book');
    if (home) home.href = welcomeUrl || `/v/${slugEnc}/welcome`;
    if (village) village.href = `/v/${slugEnc}?view=village`;
    if (book) book.href = `/v/${slugEnc}/book`;
  }

  let tvHideTimer = null;
  function pokeTvControls() {
    if (!state.tvMode) return;
    document.body.classList.remove('tv-controls-hidden');
    clearTimeout(tvHideTimer);
    tvHideTimer = setTimeout(() => {
      if (state.tvMode && !wizard.open && !state.selectedId) {
        document.body.classList.add('tv-controls-hidden');
      }
    }, 5200);
  }

  function applyTvMode(enabled) {
    state.tvMode = Boolean(enabled);
    document.body.classList.toggle('is-tv-mode', state.tvMode);
    const btn = $('ft-nav-tv');
    if (btn) btn.textContent = state.tvMode ? '📱 Standard View' : '📺 TV Mode';
    if (state.tvMode) {
      pokeTvControls();
      if (state.qrUrl && $('ft-tv-qr-img')) {
        $('ft-tv-qr-img').src = state.qrUrl;
      }
    } else {
      clearTimeout(tvHideTimer);
      document.body.classList.remove('tv-controls-hidden');
    }
  }

  function toggleBackgroundMusic() {
    const btn = $('ft-nav-music');
    if (!window.HolidayAudio) return;
    window.HolidayAudio.unlockAudio?.();
    if (window.HolidayAudio.musicPlaying && !window.HolidayAudio.muted) {
      window.HolidayAudio.setMuted?.(true);
      if (btn) {
        btn.textContent = '🔇 Muted';
        btn.setAttribute('aria-pressed', 'false');
      }
    } else {
      window.HolidayAudio.setMuted?.(false);
      window.HolidayAudio.playTrack?.('cozy-hearth-lullaby', { crossfadeMs: 450, manual: true });
      if (btn) {
        btn.textContent = '🔊 Music On';
        btn.setAttribute('aria-pressed', 'true');
      }
    }
  }

  // ===========================================================================
  // ZOOM & PAN INTERACTION (Mobile Pinch/Drag + Desktop Buttons/Wheel)
  // ===========================================================================
  function applyTreeTransform() {
    const world = $('ft-tree-world');
    if (!world) return;
    const maxPan = Math.max(0, (state.zoom - 1) * 260);
    state.panX = Math.max(-maxPan, Math.min(maxPan, state.panX));
    state.panY = Math.max(-maxPan, Math.min(maxPan, state.panY));
    world.style.transform = `translate3d(${state.panX}px, ${state.panY}px, 0) scale(${state.zoom})`;
    const zBtn = $('btn-zoom-reset');
    if (zBtn) zBtn.textContent = `${Math.round(state.zoom * 100)}%`;
  }

  function setZoom(nextZoom) {
    state.zoom = Math.max(1, Math.min(2.2, Number(nextZoom) || 1));
    if (state.zoom <= 1.02) {
      state.panX = 0;
      state.panY = 0;
    }
    applyTreeTransform();
  }

  function wirePanZoom() {
    const vp = $('ft-tree-viewport');
    const world = $('ft-tree-world');
    if (!vp || !world) return;

    let dragging = false;
    let startX = 0;
    let startY = 0;
    let basePanX = 0;
    let basePanY = 0;

    vp.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.ft-orn-btn') || e.target.closest('button')) return;
      if (state.zoom <= 1.01) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      basePanX = state.panX;
      basePanY = state.panY;
      world.classList.add('is-dragging');
      vp.setPointerCapture?.(e.pointerId);
    });

    vp.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      state.panX = basePanX + (e.clientX - startX);
      state.panY = basePanY + (e.clientY - startY);
      applyTreeTransform();
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      world.classList.remove('is-dragging');
    };
    vp.addEventListener('pointerup', endDrag);
    vp.addEventListener('pointercancel', endDrag);

    $('btn-zoom-in')?.addEventListener('click', () => setZoom(state.zoom + 0.3));
    $('btn-zoom-out')?.addEventListener('click', () => setZoom(state.zoom - 0.3));
    $('btn-zoom-reset')?.addEventListener('click', () => {
      state.panX = 0;
      state.panY = 0;
      setZoom(1);
    });
  }

  // ===========================================================================
  // RENDER TREE ORNAMENTS, COUNTS & ACCESSIBLE GALLERY
  // ===========================================================================
  function getFilteredOrnaments() {
    const q = state.search.trim().toLowerCase();
    let list = state.ornaments.slice();
    if (state.filter === 'audio') list = list.filter((o) => o.hasAudio);
    else if (state.filter === 'memorial') list = list.filter((o) => o.isMemorial);
    else if (state.filter === 'mine') list = list.filter((o) => o.isMine || o.canEdit);
    else if (state.filter === 'new') list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    if (q) {
      list = list.filter((o) => {
        const hay = `${o.title || ''} ${o.creatorName || ''} ${o.household || ''} ${o.message || ''} ${o.dedication || ''} ${o.templateName || ''}`.toLowerCase();
        return hay.includes(q);
      });
    }
    return list;
  }

  function updateSummaryBadges() {
    const total = state.ornaments.length;
    const voices = state.ornaments.filter((o) => o.hasAudio).length;
    const oEl = $('ft-stat-ornaments');
    const vEl = $('ft-stat-voices');
    if (oEl) oEl.textContent = `🎄 ${total} ${total === 1 ? 'ornament' : 'ornaments'}`;
    if (vEl) vEl.textContent = `🎙️ ${voices} ${voices === 1 ? 'voice message' : 'voice messages'}`;
    const tvTitle = $('ft-tv-title');
    const tvYear = $('ft-tv-year');
    const tvCounts = $('ft-tv-counts');
    const plaqueYear = $('ft-plaque-year');
    if (tvTitle) tvTitle.textContent = `🎄 ${state.familyTitle} Christmas Tree`;
    if (tvYear) tvYear.textContent = `Christmas ${state.year} • Decorated together, near and far.`;
    if (plaqueYear) plaqueYear.textContent = `Christmas ${state.year}`;
    if (tvCounts) tvCounts.textContent = `${total} ${total === 1 ? 'ornament' : 'ornaments'} • ${voices} Christmas voice ${voices === 1 ? 'message' : 'messages'}`;

    ['front', 'fireside', 'starlight'].forEach((sId) => {
      const cnt = state.ornaments.filter((o) => (o.side || 'front') === sId).length;
      const el = document.querySelector(`[data-side-count="${sId}"]`);
      if (el) el.textContent = `(${cnt})`;
    });
  }

  function renderYearOptions() {
    const sel = $('ft-year-select');
    if (!sel) return;
    sel.innerHTML = '';
    const years = state.years.length ? state.years : [state.year];
    for (const y of years) {
      const opt = document.createElement('option');
      opt.value = String(y);
      opt.textContent = `Christmas ${y}`;
      if (y === state.year) opt.selected = true;
      sel.appendChild(opt);
    }
  }

  function renderTreeOrnaments() {
    const layer = $('ft-ornaments-layer');
    const emptyPrompt = $('ft-empty-prompt');
    if (!layer) return;
    layer.innerHTML = '';

    const onThisSide = state.ornaments.filter((o) => (o.side || 'front') === state.side);
    const filteredIds = new Set(getFilteredOrnaments().map((o) => o.id));
    const filteringActive = state.filter !== 'all' || Boolean(state.search.trim());

    if (emptyPrompt) {
      if (onThisSide.length === 0) {
        const textEl = $('ft-empty-text');
        if (textEl) {
          textEl.textContent =
            state.ornaments.length === 0
              ? 'Our 2026 Family Christmas Tree is glowing and ready! Hang our very first family ornament.'
              : 'This side of the tree has plenty of open evergreen boughs ready for more ornaments!';
        }
        emptyPrompt.classList.remove('is-hidden');
      } else {
        emptyPrompt.classList.add('is-hidden');
      }
    }

    for (const orn of onThisSide) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ft-orn-btn';
      btn.dataset.ornId = orn.id;
      btn.style.left = `${orn.x}%`;
      btn.style.top = `${orn.y}%`;
      btn.style.zIndex = String(10 + (orn.tier || 3));
      btn.setAttribute(
        'aria-label',
        `${orn.title}${orn.isMemorial ? ' — In Loving Memory' : ''}${orn.hasAudio ? ' — includes recorded Christmas voice message' : ''}`
      );
      if (orn.id === state.spotlightId) btn.classList.add('is-spotlight');
      if (orn.id === state.justHungId) btn.classList.add('is-just-hung');
      if (filteringActive && !filteredIds.has(orn.id)) btn.classList.add('is-dimmed');

      const cv = document.createElement('canvas');
      btn.appendChild(cv);

      if (orn.hasAudio) {
        const badge = document.createElement('span');
        badge.className = 'ft-orn-badge-audio';
        badge.title = 'Includes recorded Christmas message';
        badge.textContent = '🎙️';
        btn.appendChild(badge);
      } else if (orn.isMemorial) {
        const badge = document.createElement('span');
        badge.className = 'ft-orn-badge-memorial';
        badge.title = 'In Loving Memory';
        badge.textContent = '🕯️';
        btn.appendChild(badge);
      }

      const tag = document.createElement('span');
      tag.className = 'ft-orn-name-tag';
      tag.textContent = orn.title || orn.creatorName || '';
      btn.appendChild(tag);

      btn.addEventListener('click', () => openOrnamentDetail(orn.id));
      layer.appendChild(btn);

      window.OrnamentRenderer?.renderOrnamentToCanvas(cv, orn, {
        width: 120,
        height: 142,
        dpr: 1.5,
        showLabel: false,
      });
    }
  }

  function renderGallery() {
    const grid = $('ft-gallery-grid');
    const countEl = $('ft-gallery-count');
    if (!grid) return;

    const list = getFilteredOrnaments();
    if (countEl) {
      countEl.textContent = `Showing ${list.length} of ${state.ornaments.length} ${state.ornaments.length === 1 ? 'ornament' : 'ornaments'}`;
    }

    grid.innerHTML = '';
    if (!list.length) {
      grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:24px;color:var(--ft-muted)">
        ${state.ornaments.length === 0 ? 'No ornaments hung yet — tap <strong>🎄 Make My Christmas Ornament</strong> above to hang the first one!' : 'No ornaments match that search or filter.'}
      </div>`;
      return;
    }

    for (const orn of list) {
      const card = document.createElement('div');
      card.className = `ft-gal-card${orn.isMemorial ? ' is-memorial' : ''}`;
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');

      const cv = document.createElement('canvas');
      cv.className = 'ft-gal-canvas';
      card.appendChild(cv);

      const metaBits = [];
      if (orn.household) metaBits.push(orn.household);
      metaBits.push(String(orn.year || state.year));

      const info = document.createElement('div');
      info.innerHTML = `
        <div class="ft-gal-title">${esc(orn.title)}</div>
        <div class="ft-gal-meta">${esc(metaBits.join(' • '))}</div>
        ${orn.message ? `<div class="ft-gal-msg">“${esc(orn.message)}”</div>` : ''}
        <div class="ft-gal-badges">
          ${orn.hasAudio ? `<span class="ft-gal-pill">🎙️ Voice Message</span>` : ''}
          ${orn.isMemorial ? `<span class="ft-gal-pill">🕯️ In Loving Memory</span>` : ''}
          ${orn.isMine ? `<span class="ft-gal-pill">⭐ Yours</span>` : ''}
        </div>
      `;
      card.appendChild(info);

      card.addEventListener('click', () => openOrnamentDetail(orn.id));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openOrnamentDetail(orn.id);
        }
      });

      grid.appendChild(card);
      window.OrnamentRenderer?.renderOrnamentToCanvas(cv, orn, {
        width: 140,
        height: 165,
        dpr: 1.5,
        showLabel: false,
      });
    }
  }

  function renderEarnedKeepsakesAndLighting() {
    const grid = $('ft-earned-grid');
    const countEl = $('ft-earned-count');
    const subEl = $('ft-lighting-sub');
    const lightBtn = $('btn-tree-lighting-celebrate');
    if (!grid) return;

    const catalog = Array.isArray(state.allEarnedCatalog) ? state.allEarnedCatalog : [];
    const unlockedCount = catalog.filter((o) => o.unlocked).length;
    if (countEl) countEl.textContent = String(unlockedCount);

    const sum = state.scavengerSummary || { foundCount: 0, totalCount: 62, regionsCompleted: 0, totalRegions: 6 };
    const tl = state.treeLighting || { unlocked: false, discoveryThreshold: 12, litCount: 0 };

    if (subEl) {
      subEl.textContent = tl.unlocked
        ? `🎉 ${sum.foundCount} of ${sum.totalCount} treasures found together! Everyone can trigger our Collaborative Family Tree Lighting celebration.`
        : `${sum.foundCount} of ${sum.totalCount} hidden treasures discovered across our 23 places (${Math.max(0, (tl.discoveryThreshold || 12) - sum.foundCount)} more to unlock Tree Lighting!).`;
    }
    if (lightBtn) {
      lightBtn.disabled = !tl.unlocked;
      lightBtn.textContent = tl.unlocked
        ? `✨ Light Our Family Tree Together!${tl.litCount ? ` (${tl.litCount}×)` : ''}`
        : `🎄 Tree Lighting (${Math.max(0, (tl.discoveryThreshold || 12) - sum.foundCount)} more to unlock)`;
    }

    grid.innerHTML = '';
    for (const item of catalog) {
      const card = document.createElement('div');
      card.className = `scav-earned-card${item.unlocked ? ' is-unlocked' : ''}`;
      card.dataset.sourceKind = 'earned-scavenger';
      card.innerHTML = `
        <div style="display:flex;align-items:center;gap:12px">
          <canvas width="110" height="126" style="width:56px;height:64px;flex-shrink:0;opacity:${item.unlocked ? '1' : '0.35'}"></canvas>
          <div>
            <span class="scav-earned-tag">${item.unlocked ? '🏆 EARNED KEEPSAKE' : '🔒 REGION KEEPSAKE'}</span>
            <div style="font-weight:800;font-size:15px;color:#fae3a2;margin-top:4px">${item.emoji} ${item.title}</div>
            <div style="font-size:12px;color:#9ed4ba;font-weight:700">${item.regionName}</div>
          </div>
        </div>
        <div style="font-size:12.5px;line-height:1.4;color:#d6e4dc;margin-top:4px">${item.blurb}</div>
      `;
      const cv = card.querySelector('canvas');
      if (cv && window.OrnamentRenderer && typeof window.OrnamentRenderer.renderOrnamentToCanvas === 'function') {
        window.OrnamentRenderer.renderOrnamentToCanvas(cv, item, { size: 110 });
      }
      grid.appendChild(card);
    }
  }

  function renderAll() {
    updateSummaryBadges();
    renderYearOptions();
    renderTreeOrnaments();
    renderGallery();
    renderEarnedKeepsakesAndLighting();
  }

  // ===========================================================================
  // ORNAMENT MEMORY DETAIL MODAL & AUDIO DUCKING PLAYBACK
  // ===========================================================================
  function stopDetailAudio() {
    const audioEl = $('ft-voice-audio');
    const playBtn = $('btn-voice-play');
    if (audioEl) {
      try {
        audioEl.pause();
        audioEl.currentTime = 0;
      } catch (_) {}
    }
    if (state.audioPlaying) {
      state.audioPlaying = false;
      window.HolidayAudio?.duckMusic?.(false, 'ornament-voice', 650);
    }
    if (playBtn) playBtn.textContent = '▶ Listen to My Christmas Message';
    const fill = $('ft-voice-bar-fill');
    if (fill) fill.style.width = '0%';
  }

  function closeOrnamentDetail() {
    stopDetailAudio();
    state.selectedId = null;
    $('ft-detail-modal')?.classList.add('is-hidden');
  }

  function openOrnamentDetail(ornamentId) {
    const orn = state.ornaments.find((o) => o.id === ornamentId);
    if (!orn) return;
    stopDetailAudio();
    state.selectedId = orn.id;

    const modal = $('ft-detail-modal');
    const dialog = $('ft-detail-dialog');
    if (!modal || !dialog) return;

    dialog.classList.toggle('is-memorial', Boolean(orn.isMemorial));
    $('ft-detail-heading').textContent = orn.isMemorial ? '🕯️ Loving Remembrance Ornament' : '🎄 Family Ornament Memory';
    $('ft-detail-mem-tag')?.classList.toggle('is-hidden', !orn.isMemorial);
    $('ft-detail-title').textContent = orn.title || orn.creatorName || 'Family Ornament';

    const metaBits = [];
    if (orn.sourceKind === 'sketch-drawing' || orn.sourceKind === 'sketch-glowup') {
      metaBits.push(orn.sourceRoundWord ? `🎨 Drawn: “${orn.sourceRoundWord}”` : '🎨 Santa’s Sketch & Guess');
    }
    if (orn.dedication) metaBits.push(orn.dedication);
    if (orn.yearsLabel) metaBits.push(orn.yearsLabel);
    if (orn.household) metaBits.push(orn.household);
    metaBits.push(`Christmas ${orn.year || state.year}`);
    $('ft-detail-meta').textContent = metaBits.join(' • ');

    const sideNames = { front: '🎄 Village Front', fireside: '🔥 Fireside Side', starlight: '✨ Starlight Side' };
    $('ft-detail-side-pill').textContent = sideNames[orn.side] || '🎄 Village Front';

    const origBtn = $('btn-detail-orig-drawing');
    const hasDualArt = Boolean(orn.originalArtworkUrl && orn.photoUrl && orn.originalArtworkUrl !== orn.photoUrl);
    if (origBtn) {
      origBtn.classList.toggle('is-hidden', !hasDualArt);
      let showingOriginal = false;
      origBtn.textContent = '🎨 View Original Drawing';
      origBtn.onclick = () => {
        showingOriginal = !showingOriginal;
        origBtn.textContent = showingOriginal ? '✨ View Magic Glow-Up' : '🎨 View Original Drawing';
        window.OrnamentRenderer?.renderOrnamentToCanvas(
          $('ft-detail-canvas'),
          showingOriginal ? { ...orn, photoUrl: orn.originalArtworkUrl } : orn,
          { width: 240, height: 280, dpr: 2, showLabel: false }
        );
      };
    }

    const quoteEl = $('ft-detail-quote');
    if (orn.message) {
      quoteEl.textContent = `“${orn.message}”`;
      quoteEl.classList.remove('is-hidden');
    } else {
      quoteEl.classList.add('is-hidden');
    }

    // Voice message player (NEVER auto-plays unless user taps Play!)
    const voiceBox = $('ft-voice-player');
    const audioEl = $('ft-voice-audio');
    const timeEl = $('ft-voice-time');
    if (orn.hasAudio && orn.audioUrl) {
      voiceBox.classList.remove('is-hidden');
      audioEl.src = orn.audioUrl;
      audioEl.load();
      timeEl.textContent = `0:00 / ${formatSec(orn.audioDurationSec || 0)}`;
    } else {
      voiceBox.classList.add('is-hidden');
      audioEl.removeAttribute('src');
    }

    $('ft-mem-candle-wrap')?.classList.toggle('is-hidden', !orn.isMemorial);
    $('ft-detail-owner-bar')?.classList.toggle('is-hidden', !orn.canEdit);

    modal.classList.remove('is-hidden');
    window.OrnamentRenderer?.renderOrnamentToCanvas($('ft-detail-canvas'), orn, {
      width: 240,
      height: 280,
      dpr: 2,
      showLabel: false,
    });
  }

  function wireDetailModal() {
    const audioEl = $('ft-voice-audio');
    const playBtn = $('btn-voice-play');
    const fill = $('ft-voice-bar-fill');
    const timeEl = $('ft-voice-time');

    playBtn?.addEventListener('click', async () => {
      if (!audioEl || !audioEl.src) return;
      if (!audioEl.paused) {
        audioEl.pause();
        state.audioPlaying = false;
        window.HolidayAudio?.duckMusic?.(false, 'ornament-voice', 650);
        playBtn.textContent = '▶ Resume Christmas Message';
        return;
      }
      window.HolidayAudio?.duckMusic?.(true, 'ornament-voice', 400);
      try {
        await audioEl.play();
        state.audioPlaying = true;
        playBtn.textContent = '⏸ Pause Message';
      } catch (_) {
        window.HolidayAudio?.duckMusic?.(false, 'ornament-voice', 500);
        showToast('Tap again to allow audio playback on your device.');
      }
    });

    audioEl?.addEventListener('timeupdate', () => {
      const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : 1;
      const pct = Math.min(100, (audioEl.currentTime / dur) * 100);
      if (fill) fill.style.width = `${pct}%`;
      if (timeEl) timeEl.textContent = `${formatSec(audioEl.currentTime)} / ${formatSec(dur)}`;
    });

    audioEl?.addEventListener('ended', () => {
      state.audioPlaying = false;
      window.HolidayAudio?.duckMusic?.(false, 'ornament-voice', 750);
      if (playBtn) playBtn.textContent = '↺ Listen Again';
      if (fill) fill.style.width = '100%';
    });

    $('btn-mem-light-candle')?.addEventListener('click', () => {
      window.HolidayAudio?.unlockAudio?.();
      window.HolidayAudio?.playCandleMoment?.();
      showToast('🕯️ A quiet candle is glowing in loving remembrance.', { isMemorial: true });
    });

    $('ft-detail-close')?.addEventListener('click', closeOrnamentDetail);
    $('ft-detail-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'ft-detail-modal') closeOrnamentDetail();
    });

    $('btn-detail-prev')?.addEventListener('click', () => {
      const idx = state.ornaments.findIndex((o) => o.id === state.selectedId);
      if (idx === -1 || state.ornaments.length < 2) return;
      const prev = state.ornaments[(idx - 1 + state.ornaments.length) % state.ornaments.length];
      openOrnamentDetail(prev.id);
    });

    $('btn-detail-next')?.addEventListener('click', () => {
      const idx = state.ornaments.findIndex((o) => o.id === state.selectedId);
      if (idx === -1 || state.ornaments.length < 2) return;
      const next = state.ornaments[(idx + 1) % state.ornaments.length];
      openOrnamentDetail(next.id);
    });

    $('btn-detail-locate')?.addEventListener('click', () => {
      const orn = state.ornaments.find((o) => o.id === state.selectedId);
      if (!orn) return;
      closeOrnamentDetail();
      locateOrnamentOnTree(orn.id);
    });

    $('btn-detail-download')?.addEventListener('click', async () => {
      const orn = state.ornaments.find((o) => o.id === state.selectedId);
      if (!orn || !window.OrnamentRenderer) return;
      const off = document.createElement('canvas');
      await window.OrnamentRenderer.renderOrnamentKeepsakeCard(off, orn, state.familyTitle);
      const a = document.createElement('a');
      a.href = off.toDataURL('image/png');
      a.download = `${(orn.title || 'ornament').replace(/[^a-z0-9]+/gi, '-')}-${orn.year || state.year}.png`;
      a.click();
    });

    $('btn-detail-edit')?.addEventListener('click', () => {
      const orn = state.ornaments.find((o) => o.id === state.selectedId);
      if (!orn) return;
      closeOrnamentDetail();
      openStudioModal(orn);
    });

    $('btn-detail-delete')?.addEventListener('click', async () => {
      const orn = state.ornaments.find((o) => o.id === state.selectedId);
      if (!orn) return;
      if (!window.confirm(`Remove “${orn.title}” from our ${orn.year} Family Christmas Tree?`)) return;
      try {
        const res = await fetch(
          `/api/family/ornaments/${encodeURIComponent(orn.id)}?village=${slugEnc}&year=${orn.year}`,
          {
            method: 'DELETE',
            headers: { 'X-Creator-Token': getOwnerToken() },
          }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not remove ornament.');
        state.ornaments = state.ornaments.filter((o) => o.id !== orn.id);
        closeOrnamentDetail();
        renderAll();
        showToast(`Removed “${orn.title}” from the tree.`);
      } catch (err) {
        showToast(err.message || 'Could not remove ornament.');
      }
    });
  }

  function switchSide(sideId) {
    if (!['front', 'fireside', 'starlight'].includes(sideId)) return;
    state.side = sideId;
    document.querySelectorAll('.ft-side-tab').forEach((b) => {
      const active = b.dataset.side === sideId;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    renderTreeOrnaments();
  }

  function locateOrnamentOnTree(ornamentId) {
    const orn = state.ornaments.find((o) => o.id === ornamentId);
    if (!orn) return;
    switchSide(orn.side || 'front');
    state.spotlightId = orn.id;
    renderTreeOrnaments();
    setZoom(1.55);
    state.panX = (50 - orn.x) * 4.2;
    state.panY = (50 - orn.y) * 4.2;
    applyTreeTransform();
    $('ft-tree-viewport')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      if (state.spotlightId === orn.id) {
        state.spotlightId = null;
        renderTreeOrnaments();
      }
    }, 5200);
  }

  // ===========================================================================
  // CHRISTMAS MEMORIES SHOWCASE MODE (Explicit Start Only!)
  // ===========================================================================
  function stopMemoriesMode() {
    state.memoriesActive = false;
    clearTimeout(state.memoriesTimer);
    stopDetailAudio();
    state.spotlightId = null;
    $('ft-memories-bar')?.classList.add('is-hidden');
    const btn = $('btn-memories-mode');
    if (btn) btn.textContent = '🎬 Christmas Memories';
    renderTreeOrnaments();
  }

  function showMemoriesSlide(idx) {
    if (!state.memoriesActive || !state.ornaments.length) return stopMemoriesMode();
    clearTimeout(state.memoriesTimer);
    stopDetailAudio();

    const list = state.ornaments;
    state.memoriesIdx = ((idx % list.length) + list.length) % list.length;
    const orn = list[state.memoriesIdx];
    switchSide(orn.side || 'front');
    state.spotlightId = orn.id;
    renderTreeOrnaments();

    const statusEl = $('ft-memories-status');
    if (statusEl) {
      const snippet = orn.message ? ` — “${orn.message.slice(0, 72)}${orn.message.length > 72 ? '…' : ''}”` : '';
      statusEl.textContent = `${orn.isMemorial ? '🕯️' : '🎄'} ${orn.title} (${orn.year})${snippet}`;
    }

    // Play voice message cleanly during explicit Memories Mode if sound is enabled
    const audioEl = $('ft-voice-audio');
    if (orn.hasAudio && orn.audioUrl && audioEl && !window.HolidayAudio?.muted) {
      audioEl.src = orn.audioUrl;
      window.HolidayAudio?.duckMusic?.(true, 'ornament-voice', 400);
      audioEl
        .play()
        .then(() => {
          state.audioPlaying = true;
          audioEl.onended = () => {
            state.audioPlaying = false;
            window.HolidayAudio?.duckMusic?.(false, 'ornament-voice', 700);
            if (state.memoriesActive) {
              state.memoriesTimer = setTimeout(() => showMemoriesSlide(state.memoriesIdx + 1), 2200);
            }
          };
        })
        .catch(() => {
          window.HolidayAudio?.duckMusic?.(false, 'ornament-voice', 500);
          state.memoriesTimer = setTimeout(() => showMemoriesSlide(state.memoriesIdx + 1), 5200);
        });
    } else {
      state.memoriesTimer = setTimeout(() => showMemoriesSlide(state.memoriesIdx + 1), 5200);
    }
  }

  function toggleMemoriesMode() {
    if (state.memoriesActive) {
      stopMemoriesMode();
      return;
    }
    if (!state.ornaments.length) {
      showToast('Hang a few family ornaments first to start Christmas Memories!');
      return;
    }
    state.memoriesActive = true;
    $('ft-memories-bar')?.classList.remove('is-hidden');
    const btn = $('btn-memories-mode');
    if (btn) btn.textContent = '⏹ Stop Memories';
    showMemoriesSlide(0);
  }

  // ===========================================================================
  // 4-STEP ORNAMENT CREATOR STUDIO + VOICE RECORDING
  // ===========================================================================
  function stopActiveRecorder(discard = false) {
    clearInterval(wizard.recTimerInterval);
    wizard.recTimerInterval = null;
    if (wizard.recorder && wizard.recorder.state !== 'inactive') {
      try {
        if (discard) wizard.recorder.ondataavailable = null;
        wizard.recorder.stop();
      } catch (_) {}
    }
    if (wizard.recStream) {
      wizard.recStream.getTracks().forEach((t) => t.stop());
      wizard.recStream = null;
    }
    wizard.recorder = null;
    $('ft-rec-timer')?.classList.remove('is-recording');
    $('btn-rec-start')?.classList.remove('is-hidden');
    $('btn-rec-stop')?.classList.add('is-hidden');
  }

  function closeStudioModal() {
    stopActiveRecorder(true);
    wizard.open = false;
    $('ft-studio-modal')?.classList.add('is-hidden');
  }

  function getSelectedTemplate() {
    return state.templates.find((t) => t.id === wizard.templateId) || state.templates[0] || {
      id: 'glass-ball',
      name: 'Traditional Glass Ball',
      isMemorial: false,
      defaultColor: '#b91c2c',
      defaultAccent: '#e8bd5a',
      defaultPattern: 'sparkle',
    };
  }

  function renderTemplateGallery() {
    const grid = $('ft-template-grid');
    if (!grid) return;
    grid.innerHTML = '';
    const isMemTab = wizard.category === 'memorial';
    const items = state.templates.filter((t) => Boolean(t.isMemorial) === isMemTab);

    const hint = $('ft-step1-hint');
    if (hint) {
      hint.textContent = isMemTab
        ? 'A quiet, loving way to remember family members & pets who are with us in spirit at Christmas.'
        : 'Pick a handcrafted ornament style — add a photo, miniature, or just your name and Christmas wish!';
    }

    for (const tpl of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `ft-tpl-card${wizard.templateId === tpl.id ? ' is-selected' : ''}`;
      btn.dataset.tplId = tpl.id;
      const cv = document.createElement('canvas');
      btn.appendChild(cv);
      const lbl = document.createElement('span');
      lbl.className = 'ft-tpl-name';
      lbl.textContent = tpl.name;
      btn.appendChild(lbl);

      btn.addEventListener('click', () => {
        wizard.templateId = tpl.id;
        wizard.colorHex = tpl.defaultColor;
        wizard.accentHex = tpl.defaultAccent;
        wizard.pattern = tpl.defaultPattern;
        document.querySelectorAll('.ft-tpl-card').forEach((c) => c.classList.toggle('is-selected', c.dataset.tplId === tpl.id));
        syncStep2Controls();
      });

      grid.appendChild(btn);
      window.OrnamentRenderer?.renderOrnamentToCanvas(cv, {
        templateId: tpl.id,
        isMemorial: tpl.isMemorial,
        colorHex: tpl.defaultColor,
        accentHex: tpl.defaultAccent,
        pattern: tpl.defaultPattern,
        title: tpl.isMemorial ? 'In Spirit' : '2026',
        year: state.year,
      }, { width: 110, height: 128, dpr: 1.5, showLabel: false });
    }
  }

  function syncStep2Controls() {
    const tpl = getSelectedTemplate();
    $('ft-memorial-fields')?.classList.toggle('is-hidden', !tpl.isMemorial);

    const swRow = $('ft-color-swatches');
    if (swRow && state.colors.length) {
      swRow.innerHTML = '';
      for (const col of state.colors) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `ft-swatch${wizard.colorHex.toLowerCase() === col.hex.toLowerCase() ? ' is-selected' : ''}`;
        b.style.background = col.hex;
        b.title = col.label;
        b.setAttribute('aria-label', col.label);
        b.addEventListener('click', () => {
          wizard.colorHex = col.hex;
          swRow.querySelectorAll('.ft-swatch').forEach((s) => s.classList.remove('is-selected'));
          b.classList.add('is-selected');
        });
        swRow.appendChild(b);
      }
    }

    const patSel = $('ft-inp-pattern');
    if (patSel && state.patterns.length) {
      patSel.innerHTML = '';
      for (const p of state.patterns) {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.label;
        if (p.id === wizard.pattern) opt.selected = true;
        patSel.appendChild(opt);
      }
    }

    // Character miniature picker row (optional — never required!)
    const charRow = $('ft-char-picker-row');
    if (charRow) {
      charRow.innerHTML = '';
      for (const ch of state.characters) {
        const imgUrl = ch.heroUrl || ch.frames?.idle || '';
        if (!imgUrl) continue;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `ft-char-pick-btn${wizard.charId === ch.id && wizard.photoSourceType === 'character' ? ' is-selected' : ''}`;
        b.innerHTML = `<img src="${esc(imgUrl)}" alt="" loading="lazy" /><span>${esc(ch.name)}</span>`;
        b.addEventListener('click', () => {
          wizard.charId = ch.id;
          wizard.subjectType = ch.subjectType === 'pet' ? 'pet' : 'person';
          wizard.photoSourceType = 'character';
          wizard.photoRefUrl = imgUrl;
          wizard.photoFile = null;
          wizard.photoPreviewUrl = imgUrl;
          if (!$('ft-inp-title').value.trim()) {
            $('ft-inp-title').value = ch.name;
            wizard.title = ch.name;
          }
          $('ft-photo-status').textContent = `Using ${ch.name}’s miniature`;
          syncStep2Controls();
        });
        charRow.appendChild(b);
      }
    }
  }

  function syncStep3UI() {
    const tpl = getSelectedTemplate();
    const recHead = $('ft-rec-heading');
    const recSub = $('ft-rec-sub');
    if (tpl.isMemorial) {
      if (recHead) recHead.textContent = '🎙️ Record a Loving Spoken Tribute in Your Own Voice';
      if (recSub) {
        recSub.textContent =
          'Optional: share a favorite memory or loving Christmas tribute in your own voice (15–30 seconds, up to 60 seconds).';
      }
    } else {
      if (recHead) recHead.textContent = '🎙️ Record a Christmas Message in Your Own Voice';
      if (recSub) {
        recSub.textContent =
          'Aim for 15–30 seconds (up to 60 seconds). Imagine your family opening this ornament ten years from now!';
      }
    }

    document.querySelectorAll('.ft-msg-choice').forEach((b) => {
      b.classList.toggle('is-selected', b.dataset.msgMode === wizard.msgMode);
    });
    $('ft-pane-write')?.classList.toggle('is-hidden', wizard.msgMode !== 'write');
    $('ft-pane-record')?.classList.toggle('is-hidden', wizard.msgMode !== 'record');
  }

  function renderStep4Preview() {
    const tpl = getSelectedTemplate();
    wizard.title = ($('ft-inp-title')?.value || '').trim();
    wizard.household = ($('ft-inp-household')?.value || '').trim();
    wizard.dedication = ($('ft-inp-dedication')?.value || '').trim();
    wizard.yearsLabel = ($('ft-inp-years')?.value || '').trim();
    wizard.pattern = $('ft-inp-pattern')?.value || wizard.pattern;
    wizard.message = ($('ft-inp-message')?.value || '').trim();

    const previewOrn = {
      templateId: tpl.id,
      isMemorial: tpl.isMemorial,
      title: wizard.title || 'Your Name',
      creatorName: wizard.title || 'Your Name',
      year: state.year,
      colorHex: wizard.colorHex,
      accentHex: wizard.accentHex,
      pattern: wizard.pattern,
      photoSourceType: wizard.photoSourceType,
      photoUrl: wizard.photoPreviewUrl || wizard.photoRefUrl || '',
    };

    window.OrnamentRenderer?.renderOrnamentToCanvas($('ft-preview-canvas'), previewOrn, {
      width: 220,
      height: 260,
      dpr: 2,
      showLabel: true,
    });

    $('ft-preview-badge').textContent = `${tpl.name} • ${state.year}`;
    $('ft-preview-title').textContent = wizard.title || 'Family Ornament';

    const bits = [];
    if (wizard.household) bits.push(`From ${wizard.household}`);
    if (wizard.message) bits.push(`Written note included`);
    if (wizard.audioBlob) bits.push(`🎙️ ${Math.max(1, Math.round(wizard.audioDurationSec))}s recorded Christmas voice message`);
    else if (wizard.hadExistingAudio && !wizard.removeExistingAudio) bits.push('🎙️ Existing recorded voice message preserved');
    if (!wizard.message && !wizard.audioBlob && !(wizard.hadExistingAudio && !wizard.removeExistingAudio)) {
      bits.push('Classic decorative ornament (you can always add a message later!)');
    }
    $('ft-preview-summary').textContent = bits.join(' • ');

    const hangBtn = $('btn-wiz-hang');
    if (hangBtn) {
      hangBtn.textContent = wizard.editId
        ? '💾 Save Ornament Changes'
        : tpl.isMemorial
          ? '🕯️ Place on Our Family Tree'
          : '✨ Hang It on Our Family Tree';
    }
  }

  function showWizardStep(stepNum) {
    wizard.step = Math.max(1, Math.min(4, stepNum));
    for (let s = 1; s <= 4; s++) {
      $(`ft-step-${s}`)?.classList.toggle('is-hidden', s !== wizard.step);
      const pill = document.querySelector(`[data-step-pill="${s}"]`);
      if (pill) {
        pill.classList.toggle('is-active', s === wizard.step);
        pill.classList.toggle('is-done', s < wizard.step);
      }
    }
    $('btn-wiz-back').textContent = wizard.step === 1 ? 'Cancel' : '← Back';
    $('btn-wiz-next')?.classList.toggle('is-hidden', wizard.step === 4);
    $('btn-wiz-hang')?.classList.toggle('is-hidden', wizard.step !== 4);
    $('ft-submit-error').textContent = '';

    if (wizard.step === 1) renderTemplateGallery();
    if (wizard.step === 2) syncStep2Controls();
    if (wizard.step === 3) syncStep3UI();
    if (wizard.step === 4) renderStep4Preview();
  }

  function openStudioModal(editOrnament = null) {
    stopDetailAudio();
    stopActiveRecorder(true);

    wizard.open = true;
    wizard.editId = editOrnament ? editOrnament.id : null;
    wizard.clientRequestId = `ornreq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
    wizard.submitting = false;
    wizard.photoFile = null;
    wizard.photoDataUrl = '';
    wizard.originalArtworkDataUrl = '';
    wizard.sourceKind = 'ornament';
    wizard.sourceRoundWord = '';
    wizard.sourceArtistName = '';
    wizard.audioBlob = null;
    wizard.audioMime = '';
    wizard.audioDurationSec = 0;
    wizard.audioPreviewUrl = '';
    wizard.removeExistingAudio = false;
    wizard.hadExistingAudio = Boolean(editOrnament?.hasAudio);

    if (editOrnament) {
      wizard.category = editOrnament.isMemorial ? 'memorial' : 'festive';
      wizard.templateId = editOrnament.templateId || 'glass-ball';
      wizard.title = editOrnament.title || '';
      wizard.household = editOrnament.household || '';
      wizard.dedication = editOrnament.dedication || '';
      wizard.yearsLabel = editOrnament.yearsLabel || '';
      wizard.colorHex = editOrnament.colorHex || '#b91c2c';
      wizard.accentHex = editOrnament.accentHex || '#e8bd5a';
      wizard.pattern = editOrnament.pattern || 'sparkle';
      wizard.charId = editOrnament.charId || '';
      wizard.photoSourceType = editOrnament.photoSourceType || 'none';
      wizard.photoRefUrl = editOrnament.photoUrl || '';
      wizard.photoPreviewUrl = editOrnament.photoUrl || '';
      wizard.message = editOrnament.message || '';
      wizard.msgMode = editOrnament.hasAudio ? 'record' : editOrnament.message ? 'write' : 'skip';
      wizard.placeSide = editOrnament.side || 'auto';
    } else {
      const myChar = state.characters.find((c) => c.id === getMyCharId()) || null;
      wizard.category = 'festive';
      wizard.templateId = 'glass-ball';
      wizard.title = myChar?.name || '';
      wizard.household = '';
      wizard.dedication = '';
      wizard.yearsLabel = '';
      wizard.colorHex = '#b91c2c';
      wizard.accentHex = '#e8bd5a';
      wizard.pattern = 'sparkle';
      wizard.charId = myChar?.id || '';
      wizard.subjectType = myChar?.subjectType === 'pet' ? 'pet' : 'person';
      wizard.photoSourceType = myChar ? 'character' : 'none';
      wizard.photoRefUrl = myChar ? myChar.heroUrl || myChar.frames?.idle || '' : '';
      wizard.photoPreviewUrl = wizard.photoRefUrl;
      wizard.message = '';
      wizard.msgMode = 'write';
      wizard.placeSide = 'auto';
    }

    $('ft-studio-heading').textContent = editOrnament ? '✏️ Edit My Ornament' : '🎄 Make My Christmas Ornament';
    $('ft-cat-festive')?.classList.toggle('is-active', wizard.category === 'festive');
    $('ft-cat-memorial')?.classList.toggle('is-active', wizard.category === 'memorial');
    $('ft-inp-title').value = wizard.title;
    $('ft-inp-household').value = wizard.household;
    $('ft-inp-dedication').value = wizard.dedication;
    $('ft-inp-years').value = wizard.yearsLabel;
    $('ft-inp-message').value = wizard.message;
    $('ft-photo-status').textContent = wizard.photoPreviewUrl
      ? wizard.photoSourceType === 'character'
        ? 'Miniature selected'
        : 'Photo attached'
      : '';
    $('ft-rec-preview-wrap')?.classList.add('is-hidden');
    $('btn-rec-retry')?.classList.add('is-hidden');
    $('btn-rec-remove')?.classList.toggle('is-hidden', !wizard.hadExistingAudio);
    $('ft-rec-timer').textContent = '0:00 / 1:00';
    $('ft-rec-status').textContent = wizard.hadExistingAudio
      ? 'Your existing voice recording is saved — tap Start Recording to replace it.'
      : 'Tap Start Recording whenever you’re ready.';

    document.querySelectorAll('[data-place-side]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.placeSide === wizard.placeSide);
    });

    $('ft-studio-modal')?.classList.remove('is-hidden');
    showWizardStep(editOrnament ? 2 : 1);
  }

  async function startVoiceRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      $('ft-rec-status').textContent =
        'Microphone recording isn’t supported in this browser — you can still write a lovely Christmas message!';
      return;
    }

    // Gently duck background music while recording!
    window.HolidayAudio?.duckMusic?.(true, 'ornament-voice', 300);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      wizard.recStream = stream;

      // Prefer MP4/AAC when supported (Safari 14.3+ & modern Chrome!) for universal Apple/Android/TV playback
      const preferredTypes = [
        'audio/mp4;codecs=mp4a.40.2',
        'audio/mp4',
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
      ];
      let chosenMime = '';
      for (const mime of preferredTypes) {
        if (MediaRecorder.isTypeSupported?.(mime)) {
          chosenMime = mime;
          break;
        }
      }

      const rec = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);
      wizard.recorder = rec;
      wizard.recChunks = [];
      wizard.recStartMs = Date.now();

      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) wizard.recChunks.push(ev.data);
      };

      rec.onstop = () => {
        window.HolidayAudio?.duckMusic?.(false, 'ornament-voice', 600);
        if (!wizard.recChunks.length) return;
        const mime = rec.mimeType || chosenMime || 'audio/webm';
        const blob = new Blob(wizard.recChunks, { type: mime });
        wizard.audioBlob = blob;
        wizard.audioMime = mime;
        wizard.audioDurationSec = Math.max(1, Math.min(MAX_REC_SEC, (Date.now() - wizard.recStartMs) / 1000));
        wizard.removeExistingAudio = false;
        if (wizard.audioPreviewUrl) {
          try {
            URL.revokeObjectURL(wizard.audioPreviewUrl);
          } catch (_) {}
        }
        wizard.audioPreviewUrl = URL.createObjectURL(blob);
        const prevAudio = $('ft-rec-preview-audio');
        if (prevAudio) prevAudio.src = wizard.audioPreviewUrl;
        $('ft-rec-preview-wrap')?.classList.remove('is-hidden');
        $('btn-rec-retry')?.classList.remove('is-hidden');
        $('btn-rec-remove')?.classList.remove('is-hidden');
        $('ft-rec-status').textContent = `Recorded ${Math.round(wizard.audioDurationSec)} seconds — tap Play below to listen!`;
      };

      rec.start(250);
      $('btn-rec-start')?.classList.add('is-hidden');
      $('btn-rec-stop')?.classList.remove('is-hidden');
      $('ft-rec-timer')?.classList.add('is-recording');
      $('ft-rec-status').textContent = '🔴 Recording… speak warmly and naturally!';

      wizard.recTimerInterval = setInterval(() => {
        const elapsed = (Date.now() - wizard.recStartMs) / 1000;
        $('ft-rec-timer').textContent = `${formatSec(elapsed)} / 1:00`;
        if (elapsed >= MAX_REC_SEC) {
          stopActiveRecorder(false);
        }
      }, 200);
    } catch (err) {
      window.HolidayAudio?.duckMusic?.(false, 'ornament-voice', 400);
      const denied = err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
      $('ft-rec-status').textContent = denied
        ? 'Microphone access was blocked — you can enable it in browser settings, or write a Christmas message instead!'
        : 'Couldn’t reach a microphone on this device — you can still write a Christmas message or hang your ornament right away!';
    }
  }

  async function submitOrnament() {
    if (wizard.submitting) return;
    wizard.title = ($('ft-inp-title')?.value || '').trim();
    if (!wizard.title) {
      $('ft-submit-error').textContent = 'Please add a name for your ornament in Step 2!';
      showWizardStep(2);
      return;
    }

    wizard.submitting = true;
    const hangBtn = $('btn-wiz-hang');
    if (hangBtn) {
      hangBtn.disabled = true;
      hangBtn.textContent = '✨ Hanging on Our Family Tree…';
    }
    $('ft-submit-error').textContent = '';

    try {
      const tpl = getSelectedTemplate();
      const fd = new FormData();
      fd.append('village', slug);
      fd.append('year', String(state.year));
      fd.append('clientRequestId', wizard.clientRequestId);
      fd.append('templateId', tpl.id);
      fd.append('isMemorial', tpl.isMemorial ? 'true' : 'false');
      fd.append('title', wizard.title);
      fd.append('creatorName', wizard.title);
      fd.append('household', wizard.household);
      fd.append('dedication', wizard.dedication);
      fd.append('yearsLabel', wizard.yearsLabel);
      fd.append('charId', wizard.charId);
      fd.append('subjectType', wizard.subjectType);
      fd.append('colorHex', wizard.colorHex);
      fd.append('accentHex', wizard.accentHex);
      fd.append('pattern', wizard.pattern);
      fd.append('message', wizard.msgMode === 'skip' ? '' : wizard.message);
      if (wizard.placeSide && wizard.placeSide !== 'auto') {
        fd.append('side', wizard.placeSide);
      } else if (!wizard.editId) {
        fd.append('side', state.side);
      }
      if (wizard.photoFile) {
        fd.append('photo', wizard.photoFile, wizard.photoFile.name || 'ornament-photo.jpg');
      } else if (wizard.photoDataUrl) {
        fd.append('photoDataUrl', wizard.photoDataUrl);
        fd.append('photoSourceType', wizard.sourceKind || 'sketch-drawing');
      } else if (wizard.photoRefUrl && wizard.photoSourceType !== 'none') {
        fd.append('photoRefUrl', wizard.photoRefUrl);
        fd.append('photoSourceType', wizard.photoSourceType);
      }
      if (wizard.originalArtworkDataUrl) {
        fd.append('originalArtworkDataUrl', wizard.originalArtworkDataUrl);
      }
      if (wizard.sourceKind && wizard.sourceKind !== 'ornament') {
        fd.append('sourceKind', wizard.sourceKind);
      }
      if (wizard.sourceRoundWord) fd.append('sourceRoundWord', wizard.sourceRoundWord);
      if (wizard.sourceArtistName) fd.append('sourceArtistName', wizard.sourceArtistName);
      if (wizard.audioBlob) {
        const ext = wizard.audioMime.includes('mp4') ? 'm4a' : wizard.audioMime.includes('ogg') ? 'ogg' : 'webm';
        fd.append('audio', wizard.audioBlob, `christmas-message.${ext}`);
        fd.append('audioDurationSec', String(Math.round(wizard.audioDurationSec)));
        if (wizard.audioPromptUsed) fd.append('audioPromptUsed', wizard.audioPromptUsed);
      } else if (wizard.removeExistingAudio) {
        fd.append('removeAudio', 'true');
      }

      const url = wizard.editId
        ? `/api/family/ornaments/${encodeURIComponent(wizard.editId)}?village=${slugEnc}`
        : `/api/family/ornaments?village=${slugEnc}`;
      const res = await fetch(url, {
        method: wizard.editId ? 'PATCH' : 'POST',
        headers: { 'X-Creator-Token': getOwnerToken() },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not hang your ornament.');

      const saved = data.ornament;
      const existingIdx = state.ornaments.findIndex((o) => o.id === saved.id);
      if (existingIdx >= 0) state.ornaments[existingIdx] = saved;
      else state.ornaments.push(saved);

      closeStudioModal();
      switchSide(saved.side || 'front');
      state.justHungId = saved.id;
      renderAll();

      // Gentle celebration: warm chime for festive, hushed serenity for memorial (NEVER confetti for memorials!)
      if (saved.isMemorial) {
        showToast(`🕯️ “${saved.title}” has been gently placed on our Family Christmas Tree.`, { isMemorial: true });
      } else {
        window.HolidayAudio?.playJingle?.();
        showToast(`🎄 “${saved.title}” is now hanging on our Family Christmas Tree!`);
      }

      setTimeout(() => {
        if (state.justHungId === saved.id) {
          state.justHungId = null;
          renderTreeOrnaments();
        }
      }, 2400);
    } catch (err) {
      $('ft-submit-error').textContent = err.message || 'Could not save ornament — please try again.';
    } finally {
      wizard.submitting = false;
      if (hangBtn) hangBtn.disabled = false;
      if (wizard.step === 4) renderStep4Preview();
    }
  }

  function wireStudioModal() {
    $('ft-studio-close')?.addEventListener('click', closeStudioModal);
    $('ft-studio-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'ft-studio-modal') closeStudioModal();
    });

    $('ft-cat-festive')?.addEventListener('click', () => {
      wizard.category = 'festive';
      $('ft-cat-festive').classList.add('is-active');
      $('ft-cat-memorial').classList.remove('is-active');
      const first = state.templates.find((t) => !t.isMemorial);
      if (first) {
        wizard.templateId = first.id;
        wizard.colorHex = first.defaultColor;
        wizard.accentHex = first.defaultAccent;
        wizard.pattern = first.defaultPattern;
      }
      renderTemplateGallery();
    });

    $('ft-cat-memorial')?.addEventListener('click', () => {
      wizard.category = 'memorial';
      $('ft-cat-memorial').classList.add('is-active');
      $('ft-cat-festive').classList.remove('is-active');
      const first = state.templates.find((t) => t.isMemorial);
      if (first) {
        wizard.templateId = first.id;
        wizard.colorHex = first.defaultColor;
        wizard.accentHex = first.defaultAccent;
        wizard.pattern = first.defaultPattern;
      }
      renderTemplateGallery();
    });

    $('ft-inp-photo')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      wizard.photoFile = file;
      wizard.photoSourceType = 'upload';
      wizard.photoRefUrl = '';
      if (wizard.photoPreviewUrl && wizard.photoPreviewUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(wizard.photoPreviewUrl);
        } catch (_) {}
      }
      wizard.photoPreviewUrl = URL.createObjectURL(file);
      $('ft-photo-status').textContent = `Photo ready: ${file.name.slice(0, 24)}`;
      syncStep2Controls();
    });

    $('btn-clear-photo')?.addEventListener('click', () => {
      wizard.photoFile = null;
      wizard.photoRefUrl = '';
      wizard.photoPreviewUrl = '';
      wizard.photoSourceType = 'none';
      $('ft-photo-status').textContent = 'Name & heirloom design only';
      syncStep2Controls();
    });

    document.querySelectorAll('.ft-msg-choice').forEach((b) => {
      b.addEventListener('click', () => {
        wizard.msgMode = b.dataset.msgMode || 'write';
        syncStep3UI();
      });
    });

    document.querySelectorAll('.ft-prompt-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        wizard.audioPromptUsed = chip.textContent.trim();
        $('ft-rec-status').textContent = `Idea picked: ${wizard.audioPromptUsed}`;
      });
    });

    $('btn-rec-start')?.addEventListener('click', startVoiceRecording);
    $('btn-rec-stop')?.addEventListener('click', () => stopActiveRecorder(false));
    $('btn-rec-retry')?.addEventListener('click', () => {
      wizard.audioBlob = null;
      $('ft-rec-preview-wrap')?.classList.add('is-hidden');
      startVoiceRecording();
    });
    $('btn-rec-remove')?.addEventListener('click', () => {
      wizard.audioBlob = null;
      wizard.removeExistingAudio = true;
      $('ft-rec-preview-wrap')?.classList.add('is-hidden');
      $('btn-rec-retry')?.classList.add('is-hidden');
      $('btn-rec-remove')?.classList.add('is-hidden');
      $('ft-rec-status').textContent = 'Voice recording removed — you can record a new one or keep a written note.';
    });

    document.querySelectorAll('[data-place-side]').forEach((b) => {
      b.addEventListener('click', () => {
        wizard.placeSide = b.dataset.placeSide || 'auto';
        document.querySelectorAll('[data-place-side]').forEach((x) => x.classList.toggle('is-active', x === b));
      });
    });

    $('btn-wiz-back')?.addEventListener('click', () => {
      if (wizard.step <= 1) closeStudioModal();
      else showWizardStep(wizard.step - 1);
    });

    $('btn-wiz-next')?.addEventListener('click', () => {
      if (wizard.step === 2 && !($('ft-inp-title')?.value || '').trim()) {
        $('ft-inp-title')?.focus();
        showToast('Add a name for your ornament first!');
        return;
      }
      stopActiveRecorder(false);
      showWizardStep(wizard.step + 1);
    });

    $('btn-wiz-hang')?.addEventListener('click', submitOrnament);
  }

  // ===========================================================================
  // LIVE WEBSOCKET REAL-TIME SYNCHRONIZATION ACROSS HOUSEHOLDS & TVs
  // ===========================================================================
  function connectWebSocket() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const clientType = state.tvMode ? 'tv' : 'phone';
    const myCharId = getMyCharId();
    const qs = new URLSearchParams({
      village: slug,
      client: clientType,
      activity: 'tree',
      districtId: 'gingerbread',
    });
    if (myCharId) qs.set('charId', myCharId);
    const ws = new WebSocket(`${proto}//${location.host}/ws?${qs.toString()}`);
    state.ws = ws;

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'presence:update' && msg.presence) {
          window.FamilySocial?.updatePresence?.(msg.presence);
        } else if (msg.type === 'invite:received' && msg.invite) {
          window.FamilySocial?.handleIncomingInvite?.(msg.invite);
        } else if (msg.type === 'tree:ornament-added' && msg.ornament) {
          if (Number(msg.year) !== state.year) return;
          if (!state.ornaments.some((o) => o.id === msg.ornament.id)) {
            state.ornaments.push(msg.ornament);
            state.justHungId = msg.ornament.id;
            renderAll();
            // Gentle arrival notice without interrupting someone mid-recording or reading a memory!
            if (!wizard.open && !state.selectedId) {
              const fromPart = msg.ornament.household ? ` from ${msg.ornament.household}` : '';
              showToast(
                msg.ornament.isMemorial
                  ? `🕯️ A loving remembrance ornament for ${msg.ornament.title} was placed on our tree.`
                  : `🎄 ${msg.ornament.title}${fromPart} just hung a new Christmas ornament!`,
                { isMemorial: msg.ornament.isMemorial }
              );
            }
          }
        } else if (msg.type === 'tree:ornament-updated' && msg.ornament) {
          if (Number(msg.year) !== state.year) return;
          const idx = state.ornaments.findIndex((o) => o.id === msg.ornament.id);
          if (idx >= 0) state.ornaments[idx] = msg.ornament;
          renderAll();
        } else if (msg.type === 'tree:ornament-deleted' && msg.deletedId) {
          if (Number(msg.year) !== state.year) return;
          state.ornaments = state.ornaments.filter((o) => o.id !== msg.deletedId);
          if (state.selectedId === msg.deletedId) closeOrnamentDetail();
          renderAll();
        } else if (msg.type === 'scavenger:progress' || msg.type === 'tree:lighting-celebration') {
          window.FamilyScavenger?.handleWsEvent?.(msg);
          loadTreeYear(state.year);
        }
      } catch (_) {}
    };

    ws.onclose = () => {
      setTimeout(() => {
        if (state.ws === ws) connectWebSocket();
      }, 3500);
    };
  }

  // ===========================================================================
  // BOOTSTRAP DATA LOADING
  // ===========================================================================
  async function loadTreeYear(year) {
    state.year = Number(year) || 2026;
    const res = await fetch(`/api/family/tree?village=${slugEnc}&year=${state.year}`, {
      headers: { 'X-Creator-Token': getOwnerToken() },
      cache: 'no-store',
    });
    if (res.status === 401) {
      location.href = `/?next=${encodeURIComponent(location.pathname + location.search)}`;
      return;
    }
    const data = await res.json();
    if (!res.ok) return;
    state.years = Array.isArray(data.years) && data.years.length ? data.years : [state.year];
    state.ornaments = Array.isArray(data.ornaments) ? data.ornaments : [];
    state.templates = Array.isArray(data.templates) ? data.templates : [];
    state.colors = Array.isArray(data.colors) ? data.colors : [];
    state.patterns = Array.isArray(data.patterns) ? data.patterns : [];
    state.earnedOrnaments = Array.isArray(data.earnedOrnaments) ? data.earnedOrnaments : [];
    state.allEarnedCatalog = Array.isArray(data.allEarnedCatalog) ? data.allEarnedCatalog : [];
    state.treeLighting = data.treeLighting || null;
    state.scavengerSummary = data.scavengerSummary || null;
    renderAll();
  }

  async function init() {
    startSnowfall();
    populateTreeLights();
    wirePanZoom();
    wireDetailModal();
    wireStudioModal();

    // Fetch village state for characters, QR URL, host status, and navigation links
    try {
      const stRes = await fetch(`/api/state?village=${slugEnc}`, { cache: 'no-store' });
      if (stRes.status === 401) {
        location.href = `/?next=${encodeURIComponent(location.pathname + location.search)}`;
        return;
      }
      if (stRes.ok) {
        const stData = await stRes.json();
        state.characters = Array.isArray(stData.state?.characters) ? stData.state.characters : [];
        state.isHost = Boolean(stData.isHost || stData.isAdmin);
        state.isAdmin = Boolean(stData.isAdmin);
        state.familyTitle = stData.state?.partyTitle || 'Holiday World';
        state.qrUrl = stData.qrUrl || `/api/qr?village=${slugEnc}&url=${encodeURIComponent(location.origin + '/v/' + slugEnc + '/tree')}`;
        wireNavLinks(stData.welcomeUrl);
        if (state.isHost) {
          const bk = $('btn-admin-backup');
          if (bk) {
            bk.href = `/api/admin/ornaments/backup.zip?village=${slugEnc}`;
            bk.classList.remove('is-hidden');
          }
        }
        window.FamilySocial?.init?.({
          slug,
          getActiveChar: () => state.characters.find((c) => c.id === getMyCharId()) || null,
          getCurrentPlace: () => ({ districtId: 'gingerbread', districtName: 'Family Christmas Tree', interiorId: '' }),
          isBusyOrEditing: () => wizard.open,
          isCleanTvPresentation: () => state.tvMode,
        });
        window.FamilySocial?.updatePresence?.(stData.presence);
        window.FamilyHelp?.init?.({ slug, screen: 'tree' });
      }
    } catch (_) {
      wireNavLinks('/');
    }

    if (window.FamilyScavenger) {
      window.FamilyScavenger.init({
        slug,
        navigateToScene: (sceneKey, sceneType) => {
          const q = sceneType === 'interior' ? `?room=${encodeURIComponent(sceneKey)}` : `?district=${encodeURIComponent(sceneKey)}`;
          location.href = `/v/${slugEnc}${q}`;
        },
      });
    }

    $('ft-nav-passport')?.addEventListener('click', () => window.FamilyScavenger?.openPassport?.('regions'));
    $('btn-open-tree-passport')?.addEventListener('click', () => window.FamilyScavenger?.openPassport?.('regions'));
    $('btn-tree-lighting-celebrate')?.addEventListener('click', async () => {
      await window.FamilyScavenger?.triggerTreeLighting?.(false);
      await loadTreeYear(state.year);
    });

    await loadTreeYear(state.year);
    applyTvMode(state.tvMode);
    connectWebSocket();

    // Wire primary buttons & controls
    $('btn-make-ornament')?.addEventListener('click', () => openStudioModal(null));
    $('btn-empty-make')?.addEventListener('click', () => openStudioModal(null));
    $('btn-memories-mode')?.addEventListener('click', toggleMemoriesMode);
    $('btn-mem-prev')?.addEventListener('click', () => showMemoriesSlide(state.memoriesIdx - 1));
    $('btn-mem-next')?.addEventListener('click', () => showMemoriesSlide(state.memoriesIdx + 1));
    $('btn-mem-stop')?.addEventListener('click', stopMemoriesMode);
    $('btn-jump-gallery')?.addEventListener('click', () => {
      $('ft-browse-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    $('btn-find-my-ornament')?.addEventListener('click', () => {
      const myCharId = getMyCharId();
      const mine = state.ornaments.find((o) => o.isMine || (myCharId && o.charId === myCharId));
      if (mine) {
        locateOrnamentOnTree(mine.id);
        showToast(`✨ Found your ornament: “${mine.title}”! Tap it to open.`);
      } else {
        showToast('You haven’t hung an ornament yet — let’s make yours now!');
        openStudioModal(null);
      }
    });

    $('btn-save-tree-photo')?.addEventListener('click', async () => {
      if (!window.OrnamentRenderer) return;
      const sideLabels = { front: 'Village Front', fireside: 'Fireside Side', starlight: 'Starlight Side' };
      const onSide = state.ornaments.filter((o) => (o.side || 'front') === state.side);
      const off = document.createElement('canvas');
      await window.OrnamentRenderer.renderTreeKeepsakePhoto(off, {
        ornaments: onSide,
        year: state.year,
        sideLabel: sideLabels[state.side] || 'Village Front',
        familyTitle: state.familyTitle,
      });
      const a = document.createElement('a');
      a.href = off.toDataURL('image/png');
      a.download = `Holiday-World-Christmas-Tree-${state.year}-${state.side}.png`;
      a.click();
      showToast('📸 Saved your high-resolution Community Christmas Tree keepsake photo!');
    });

    // Side tabs
    document.querySelectorAll('.ft-side-tab').forEach((b) => {
      b.addEventListener('click', () => switchSide(b.dataset.side));
    });

    // Lights switcher
    $('btn-lights-mode')?.addEventListener('click', () => {
      const order = ['multicolor', 'warm', 'gentle'];
      state.lightsMode = order[(order.indexOf(state.lightsMode) + 1) % order.length];
      const vp = $('ft-tree-viewport');
      vp.classList.toggle('lights-warm', state.lightsMode === 'warm');
      vp.classList.toggle('lights-gentle', state.lightsMode === 'gentle');
      const labels = {
        multicolor: '✨ Multicolor Lights',
        warm: '🕯️ Warm White Lights',
        gentle: '🌙 Gentle Glow',
      };
      $('btn-lights-mode').textContent = labels[state.lightsMode];
    });

    // Year switcher
    $('ft-year-select')?.addEventListener('change', (e) => loadTreeYear(e.target.value));

    // Search & filter chips
    $('ft-search-input')?.addEventListener('input', (e) => {
      state.search = e.target.value || '';
      renderTreeOrnaments();
      renderGallery();
    });
    document.querySelectorAll('.ft-chip[data-filter]').forEach((chip) => {
      chip.addEventListener('click', () => {
        state.filter = chip.dataset.filter || 'all';
        document.querySelectorAll('.ft-chip[data-filter]').forEach((c) => c.classList.toggle('is-active', c === chip));
        renderTreeOrnaments();
        renderGallery();
      });
    });

    // Topbar actions
    $('ft-nav-everyone')?.addEventListener('click', () => window.FamilySocial?.openTakeMeToEveryone?.());
    $('ft-nav-invite')?.addEventListener('click', () =>
      window.FamilySocial?.openInviteModal?.({
        districtId: 'gingerbread',
        districtName: 'Our Family Christmas Tree',
        activity: 'tree',
        defaultReasonId: 'tree',
      })
    );
    $('ft-nav-music')?.addEventListener('click', toggleBackgroundMusic);
    $('ft-nav-tv')?.addEventListener('click', () => applyTvMode(!state.tvMode));
    $('ft-nav-help')?.addEventListener('click', () => window.FamilyHelp?.open?.());
    $('btn-tv-hide-qr')?.addEventListener('click', () => $('ft-tv-qr-card')?.classList.add('is-hidden'));

    // Auto-reveal TV controls on pointer/key activity
    ['mousemove', 'touchstart', 'keydown'].forEach((ev) => {
      window.addEventListener(ev, pokeTvControls, { passive: true });
    });

    // Deep link ?fromDrawing=<draftId> opens Ornament Studio pre-filled with a Sketch & Guess drawing ($0.00 local rendering!)
    const fromDrawingId = urlParams.get('fromDrawing');
    if (fromDrawingId) {
      try {
        const drRes = await fetch(`/api/games/sketch/draft/${encodeURIComponent(fromDrawingId)}?village=${slugEnc}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (drRes.ok) {
          const drJson = await drRes.json();
          const d = drJson?.draft;
          if (d && d.previewDataUrl) {
            openStudioModal(null);
            wizard.templateId = 'picture-frame';
            wizard.title = `${d.artistName || 'My'}’s ${d.roundWord || 'Drawing'}`.slice(0, 64);
            wizard.household = d.household || '';
            wizard.charId = d.charId || wizard.charId;
            wizard.message = d.message || `Drawn by ${d.artistName || 'me'} in Santa’s Sketch & Guess!`;
            wizard.photoDataUrl = d.previewDataUrl;
            wizard.photoPreviewUrl = d.previewDataUrl;
            wizard.originalArtworkDataUrl = d.originalArtworkDataUrl || d.previewDataUrl;
            wizard.photoSourceType = d.useGlowUpAsOrnament ? 'sketch-glowup' : 'sketch-drawing';
            wizard.sourceKind = d.useGlowUpAsOrnament ? 'sketch-glowup' : 'sketch-drawing';
            wizard.sourceRoundWord = d.roundWord || '';
            wizard.sourceArtistName = d.artistName || '';
            if ($('ft-inp-title')) $('ft-inp-title').value = wizard.title;
            if ($('ft-inp-message')) $('ft-inp-message').value = wizard.message;
            showWizardStep(2);
            showToast(`🎨 Loaded ${d.artistName || 'your'}’s “${d.roundWord || 'Christmas'}” drawing — pick a frame & add a Christmas message!`);
          }
        }
      } catch (_) {}
    } else if (urlParams.get('make') === '1') {
      openStudioModal(null);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
