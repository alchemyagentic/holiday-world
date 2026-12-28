(function () {
  function getVillageSlug() {
    const m = location.pathname.match(/^\/v\/([^/]+)/);
    if (m) return decodeURIComponent(m[1]);
    return new URLSearchParams(location.search).get('village') || 'holiday-village';
  }

  const villageSlug = getVillageSlug();
  const urlParams = new URLSearchParams(location.search);
  const isEmbed = urlParams.get('embed') === '1';
  const isTvRoute =
    !isEmbed &&
    (/\/tv\/?$/i.test(location.pathname) ||
      urlParams.get('tv') === '1' ||
      urlParams.get('bigscreen') === '1');
  if (isEmbed) document.body.classList.add('is-embed');

  let appState = null;
  let catalog = null;
  let districts = [];
  let aiStatus = { ready: false };
  let latestRole = 'guest';
  let latestIsHost = false;
  let latestIsAdmin = false;
  let latestFeudAccess = null;
  let latestPolicy = null;
  let latestGiftPass = null;
  let latestFamilyCapabilities = null;
  let latestWelcomeUrl = '';
  let presentationMode = false;
  let tvQrHidden = false;
  let followFamily = true;
  let latestFamilySpot = null;
  let livePresence = { tvs: 0, phones: 0, total: 0 };
  let tvIdleTimer = null;
  let tvReconnectNoticeTimer = null;
  let wsWasDisconnected = false;
  let wsRetryAttempt = 0;
  let joinUrl = `${location.origin}/join`;
  let ws = null;

  let activeDistrict = 0;
  let isInterior = false;
  let activeInterior = null;
  let returnDistrictIdx = 0;
  let activeHeirloomId = null;
  let selectedCrystalShape = 'shamrock';
  let autoDirector = false;
  let directorTimer = null;

  window.__hwSyncLog = [];
  function recordSyncEvent(kind, detail = {}) {
    try {
      window.__hwSyncLog.push({ kind, at: Date.now(), ...detail });
      if (window.__hwSyncLog.length > 40) window.__hwSyncLog.shift();
    } catch (_) {}
  }

  function hasOpenModal() {
    return Boolean(document.querySelector('.modal-backdrop:not(.is-hidden)'));
  }

  function clearTvIdle() {
    document.body.classList.remove('tv-idle');
    if (tvIdleTimer) {
      clearTimeout(tvIdleTimer);
      tvIdleTimer = null;
    }
  }

  function resetTvIdleTimer() {
    clearTvIdle();
    if (!presentationMode || isEmbed) return;
    tvIdleTimer = setTimeout(() => {
      if (presentationMode && !hasOpenModal()) {
        document.body.classList.add('tv-idle');
      }
    }, 4000);
  }

  let latestSharedControl = { hostOnlyTravel: false };
  const seenSyncEventIds = new Set();
  function isDuplicateSyncEvent(eventId) {
    if (!eventId) return false;
    if (seenSyncEventIds.has(eventId)) return true;
    seenSyncEventIds.add(eventId);
    if (seenSyncEventIds.size > 80) {
      const first = seenSyncEventIds.values().next().value;
      if (first) seenSyncEventIds.delete(first);
    }
    return false;
  }

  function updateHostLockUi() {
    const tvSyncBtn = document.getElementById('btn-tv-bring-family');
    if (tvSyncBtn) tvSyncBtn.classList.toggle('is-hidden', !latestIsHost);
    const btn = document.getElementById('btn-tv-host-lock');
    if (!btn) return;
    btn.classList.toggle('is-hidden', !latestIsHost);
    const locked = Boolean(latestSharedControl?.hostOnlyTravel);
    btn.classList.toggle('is-active', locked);
    btn.textContent = locked ? '🔒 Host Leads Tour' : '🔓 Open Travel';
  }

  function updateFollowFamilyUi() {
    const btn = document.getElementById('btn-tv-follow');
    if (btn) {
      btn.classList.toggle('is-active', followFamily);
      btn.classList.toggle('is-solo', !followFamily);
      btn.textContent = followFamily ? '🌎 Follow Family: ON' : '🧭 Exploring Solo (Rejoin)';
    }
    const banner = document.getElementById('rejoin-family-banner');
    const txt = document.getElementById('rejoin-family-text');
    const bringBtn = document.getElementById('btn-bring-family-here');
    if (banner && !isEmbed) {
      const showRejoin = !followFamily && Boolean(latestFamilySpot || livePresence.total > 1);
      banner.classList.toggle('is-hidden', !showRejoin);
      if (showRejoin && txt) {
        const where = latestFamilySpot?.label ? `Family is at ${latestFamilySpot.label}` : 'Exploring on your own';
        txt.textContent = `🧭 ${where}`;
      }
      if (bringBtn) {
        const canBring = latestIsHost || !latestSharedControl?.hostOnlyTravel;
        bringBtn.classList.toggle('is-hidden', !canBring);
      }
    }
  }

  function updatePresenceUi(p = livePresence) {
    const tvs = Number(p?.tvs || 0);
    const phones = Number(p?.phones || 0);
    const total = Number(p?.total || 0);
    const names = Array.isArray(p?.onlineNames) ? p.onlineNames : [];
    const who = names.length ? ` • ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3}` : ''}` : '';

    let label = '🌎 Live Village';
    if (tvs > 0 || phones > 0) {
      const parts = [];
      if (tvs > 0) parts.push(`${tvs} ${tvs === 1 ? 'TV' : 'TVs'}`);
      if (phones > 0) parts.push(`${phones} ${phones === 1 ? 'Phone' : 'Phones'}`);
      label = `🟢 ${parts.join(' · ')}${who}`;
    } else if (total > 1) {
      label = `🟢 ${total} Screens Live${who}`;
    }

    const pill = document.getElementById('tv-presence-pill');
    if (pill) pill.textContent = label;

    const deskPill = document.getElementById('desktop-presence-pill');
    if (deskPill && !isEmbed) {
      const showDesk = total > 1 || names.length > 0;
      deskPill.classList.toggle('is-hidden', !showDesk);
      if (showDesk) deskPill.textContent = label;
    }
  }

  function setTvQrHidden(hidden) {
    tvQrHidden = Boolean(hidden);
    document.body.classList.toggle('tv-qr-hidden', tvQrHidden);
    const btn = document.getElementById('btn-tv-qr-toggle');
    if (btn) btn.textContent = tvQrHidden ? '📱 Show QR' : '👁️ Hide QR';
  }

  function updateFullscreenBtnUi() {
    const btn = document.getElementById('btn-tv-fullscreen');
    if (!btn) return;
    const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    btn.textContent = isFs ? '🗗 Exit Fullscreen' : '⛶ Fullscreen';
    btn.classList.toggle('is-active', isFs);
  }

  function toggleBrowserFullscreen() {
    const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    if (isFs) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) exit.call(document).catch?.(() => {});
    } else {
      const el = document.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) req.call(el).catch?.(() => {});
    }
  }

  function setReconnectingIndicator(show, text = 'Reconnecting to the family village…') {
    const pill = document.getElementById('tv-reconnecting-pill');
    const lbl = document.getElementById('tv-reconnecting-text');
    if (!pill) return;
    if (lbl) lbl.textContent = text;
    pill.classList.toggle('is-hidden', !show);
  }

  function canPinCustomHometown() {
    if (latestFamilyCapabilities?.districts && !latestFamilyCapabilities.districts.allowed) return false;
    const lim = latestGiftPass?.limits?.districts;
    const rem = latestGiftPass?.remaining?.districts;
    if (lim !== undefined && lim !== null && lim <= 0) return false;
    if (rem !== undefined && rem !== null && rem <= 0) return false;
    return true;
  }

  function setPresentationMode(on, { quiet = false } = {}) {
    presentationMode = Boolean(on);
    document.body.classList.toggle('presentation-mode', presentationMode);
    document.body.classList.toggle('big-screen-mode', presentationMode);
    const btn = document.getElementById('btn-presentation-mode');
    if (btn) btn.classList.toggle('is-active', presentationMode);
    if (presentationMode) {
      const moreMenuEl = document.getElementById('stage-more-menu');
      const moreBtnEl = document.getElementById('btn-stage-more');
      if (moreMenuEl) moreMenuEl.classList.add('is-hidden');
      if (moreBtnEl) {
        moreBtnEl.classList.remove('is-active');
        moreBtnEl.setAttribute('aria-expanded', 'false');
      }
      resetTvIdleTimer();
      updateFollowFamilyUi();
      updatePresenceUi();
      updateFullscreenBtnUi();
      if (!quiet) {
        showBanner('📺 Big Screen Mode active — move mouse or tap anytime for TV controls, or scan the QR on your phone!', 3400);
      }
    } else {
      clearTvIdle();
      if (document.fullscreenElement) {
        document.exitFullscreen().catch?.(() => {});
      }
    }
    if (charDomMap.size > 0) {
      if (isInterior) arrangeInteriorCast();
      else {
        gatherCastToDistrict(activeDistrict, { force: false });
        for (const entry of charDomMap.values()) positionCharNodes(entry, { instant: true });
      }
      if (typeof scheduleNameplateDecollision === 'function') scheduleNameplateDecollision();
    }
  }
  const DEFAULT_HEARTH_INTERIOR = {
    id: 'gingerbread-hearth',
    name: 'Cozy Gingerbread Hearth',
    shortName: 'Cozy Hearth',
    emoji: '🔥',
    image: '/assets/scenes/interior.jpg',
    exitLabel: '❄️ Step Back Outside to Gingerbread Lane',
    ambientKind: 'hearth',
    trackKey: 'cozy-hearth-lullaby',
    hasCrystalWorkbench: false,
    hasMemoryWall: true,
    hotspots: [
      {
        x: 13,
        y: 38,
        w: 22,
        h: 34,
        sfx: 'fire-crackle',
        label: '🔥 Warm Up by the Gingerbread Hearth',
        banner: '🔥 Crackling logs and cozy knitted stockings glowing inside Gingerbread House! ✨',
      },
      {
        x: 40,
        y: 56,
        w: 21,
        h: 20,
        sfx: 'cocoa-pour',
        label: '🍪 Cookies & Marshmallow Cocoa',
        banner: '🍪 Freshly iced Christmas cookies and steaming marshmallow cocoa on the table! ☕',
      },
      {
        x: 59,
        y: 20,
        w: 18,
        h: 48,
        sfx: 'tree',
        label: '🎄 Twinkle the Gumdrop Tree',
        banner: '🎄 The gingerbread house tree sparkles with warm golden starlight! ✨',
      },
    ],
  };

  const charDomMap = new Map();
  let spotlightCharId = null;
  let spotlightTab = 'poses';
  let bannerTimer = null;
  let premiereCloseTimer = null;

  // DOM refs
  const stageViewport = document.getElementById('stage-viewport');
  const panoramaTrack = document.getElementById('panorama-track');
  const districtsContainer = document.getElementById('districts-container');
  const districtNav = document.getElementById('district-nav');
  const panoLayer = document.getElementById('characters-layer-panorama');
  const intLayer = document.getElementById('characters-layer-interior');
  const sceneInteriorWrap = document.getElementById('scene-interior-wrap');
  const interiorHotspotsLayer = document.getElementById('interior-hotspots-layer');
  const giftDropLayer = document.getElementById('gift-drop-layer');
  const partyTitleEl = document.getElementById('party-title');
  const partySubtitleEl = document.getElementById('party-subtitle');
  const guestCountEl = document.getElementById('guest-count');
  const emptyInviteEl = document.getElementById('empty-invite');
  const eventBannerEl = document.getElementById('event-banner');
  const santaSleighEl = document.getElementById('santa-sleigh');
  const btnDirector = document.getElementById('btn-director');
  const btnMusic = document.getElementById('btn-music');
  const btnPanLeft = document.getElementById('btn-pan-left');
  const btnPanRight = document.getElementById('btn-pan-right');
  const canvas = document.getElementById('fx-canvas');
  const ctx = canvas.getContext('2d');

  // Village-scoped links
  const qrSrc = `/api/qr?village=${encodeURIComponent(villageSlug)}`;
  document.getElementById('qr-thumb-img').src = qrSrc;
  document.getElementById('qr-big-img').src = qrSrc;
  const localJoinHref = villageSlug === 'holiday-village' ? '/join' : `/v/${encodeURIComponent(villageSlug)}/join`;
  const localKeepsakeHref = villageSlug === 'holiday-village' ? '/keepsake' : `/v/${encodeURIComponent(villageSlug)}/keepsake`;
  const localTreeHref = villageSlug === 'holiday-village' ? '/tree' : `/v/${encodeURIComponent(villageSlug)}/tree`;
  const localGamesHref = villageSlug === 'holiday-village' ? '/games' : `/v/${encodeURIComponent(villageSlug)}/games`;
  document.getElementById('link-add-kid').href = localJoinHref;
  document.getElementById('link-first-kid').href = localJoinHref;
  document.getElementById('link-host-keepsake').href = localKeepsakeHref;
  const stageBookLink = document.getElementById('link-stage-book');
  if (stageBookLink) stageBookLink.href = localKeepsakeHref;
  const stageTreeLink = document.getElementById('link-family-tree');
  if (stageTreeLink) stageTreeLink.href = localTreeHref;
  const tvTreeLink = document.getElementById('btn-tv-tree');
  if (tvTreeLink) tvTreeLink.href = `${localTreeHref}?tv=1`;
  const stageGamesLink = document.getElementById('link-stage-games');
  if (stageGamesLink) stageGamesLink.href = localGamesHref;
  const tvGamesLink = document.getElementById('btn-tv-games');
  if (tvGamesLink) tvGamesLink.href = localGamesHref;
  const feudGamesLink = document.getElementById('feud-dock-games');
  if (feudGamesLink) feudGamesLink.href = localGamesHref;
  const mapTreeLink = document.getElementById('btn-map-family-tree');
  if (mapTreeLink) mapTreeLink.href = localTreeHref;
  const hostZipLink = document.getElementById('link-host-zip');
  if (hostZipLink) hostZipLink.href = `/api/village/keepsakes.zip?village=${encodeURIComponent(villageSlug)}`;
  const hostExportLink = document.getElementById('link-host-export');
  if (hostExportLink) hostExportLink.href = `/api/village/export?village=${encodeURIComponent(villageSlug)}&download=1`;

  // =========================================================================
  // 1. 60fps Snowfall, Musical Notes, Sparkles & Targeted Snowballs
  // =========================================================================
  const snowflakes = [];
  const sparkles = [];
  const notes = [];
  const snowballs = [];

  function resizeCanvas() {
    const rect = stageViewport.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function targetFlakeCount() {
    const lvl = appState?.snowLevel || 'cozy';
    if (lvl === 'gentle') return 55;
    if (lvl === 'blizzard') return 220;
    return 115;
  }

  function makeFlake(randomY = false) {
    const w = stageViewport.clientWidth || 1280;
    const h = stageViewport.clientHeight || 720;
    const depth = 0.4 + Math.random() * 0.9;
    return {
      x: Math.random() * w,
      y: randomY ? Math.random() * h : -12,
      r: (1.8 + Math.random() * 3.1) * depth,
      vy: (0.45 + Math.random() * 0.95) * depth,
      vx: -0.35 + Math.random() * 0.7,
      wobble: Math.random() * Math.PI * 2,
      alpha: 0.45 + depth * 0.42,
    };
  }

  function worldXToViewportPercent(worldX) {
    if (isInterior) return 14 + (((worldX % 100) + 100) % 100 / 100) * 72;
    return worldX - activeDistrict * 100;
  }

  function spawnSparkleBurst(viewX, viewY, count = 24, palette = ['#ffe291', '#fff7e8', '#ff8c7a', '#8de8b0']) {
    if (viewX < -10 || viewX > 110) return;
    const w = stageViewport.clientWidth || 1280;
    const h = stageViewport.clientHeight || 720;
    const cx = (viewX / 100) * w;
    const cy = (viewY / 100) * h;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 1.6 + Math.random() * 4.2;
      sparkles.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 1.2,
        life: 1,
        decay: 0.018 + Math.random() * 0.018,
        size: 3 + Math.random() * 5,
        color: palette[i % palette.length],
      });
    }
  }

  function spawnMusicalNotes(viewX, viewY, count = 8) {
    const w = stageViewport.clientWidth || 1280;
    const h = stageViewport.clientHeight || 720;
    const glyphs = ['♪', '♫', '🎸', '✨'];
    for (let i = 0; i < count; i++) {
      notes.push({
        x: ((viewX + (Math.random() - 0.5) * 16) / 100) * w,
        y: ((viewY - Math.random() * 8) / 100) * h,
        vy: -1.1 - Math.random() * 1.1,
        vx: (Math.random() - 0.5) * 0.9,
        life: 1,
        glyph: glyphs[i % glyphs.length],
      });
    }
  }

  function launchSnowball(fromViewX, fromViewY, toViewX, toViewY, onHit) {
    const w = stageViewport.clientWidth || 1280;
    const h = stageViewport.clientHeight || 720;
    const sb = {
      sx: (Math.max(5, Math.min(95, fromViewX)) / 100) * w,
      sy: ((fromViewY - 12) / 100) * h,
      tx: (Math.max(5, Math.min(95, toViewX)) / 100) * w,
      ty: ((toViewY - 10) / 100) * h,
      t: 0,
      startAt: performance.now(),
      durationMs: 560,
      arc: 70 + Math.random() * 70,
      hitFired: false,
      onHit,
    };
    const finishHit = () => {
      if (sb.hitFired) return;
      sb.hitFired = true;
      window.HolidayAudio.playSnowballPop();
      spawnSparkleBurst((sb.tx / w) * 100, (sb.ty / h) * 100, 14, ['#ffffff', '#e6f3ff', '#fff7e8']);
      if (sb.onHit) sb.onHit();
    };
    sb.finishHit = finishHit;
    snowballs.push(sb);
    // Safety timer guarantees impact reaction even if browser rAF is throttled on a Smart TV or background tab
    setTimeout(() => {
      if (!sb.hitFired) {
        finishHit();
        const idx = snowballs.indexOf(sb);
        if (idx >= 0) snowballs.splice(idx, 1);
      }
    }, sb.durationMs + 140);
  }

  function tickFx() {
    const w = stageViewport.clientWidth || 1280;
    const h = stageViewport.clientHeight || 720;
    ctx.clearRect(0, 0, w, h);

    const indoorNow = isInterior || /\b(pub|tavern|fireside|hearth|interior|snug|parlor)\b/i.test(districts[activeDistrict]?.name || '');
    const desired = indoorNow ? 14 : targetFlakeCount();
    while (snowflakes.length < desired) snowflakes.push(makeFlake(true));
    if (snowflakes.length > desired) snowflakes.length = desired;

    const windBoost = appState?.snowLevel === 'blizzard' ? 1.8 : 0.35;

    for (const f of snowflakes) {
      f.wobble += 0.025;
      f.x += f.vx + Math.sin(f.wobble) * 0.55 + (indoorNow ? 0.08 : windBoost * 0.4);
      f.y += f.vy * (indoorNow ? 0.35 : appState?.snowLevel === 'blizzard' ? 1.7 : 1);
      if (f.y > h + 14) { f.y = -10; f.x = Math.random() * w; }
      if (f.x > w + 14) f.x = -10;
      if (f.x < -14) f.x = w + 10;

      ctx.beginPath();
      ctx.fillStyle = indoorNow
        ? `rgba(255, 224, 155, ${f.alpha * 0.22})`
        : `rgba(255, 252, 245, ${f.alpha})`;
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }

    for (let i = sparkles.length - 1; i >= 0; i--) {
      const s = sparkles[i];
      s.x += s.vx; s.y += s.vy; s.vy += 0.07; s.life -= s.decay;
      if (s.life <= 0) { sparkles.splice(i, 1); continue; }
      ctx.save();
      ctx.globalAlpha = Math.max(0, s.life);
      ctx.fillStyle = s.color;
      ctx.translate(s.x, s.y);
      ctx.rotate(s.life * 4);
      const r = s.size;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.quadraticCurveTo(0, 0, r, 0);
      ctx.quadraticCurveTo(0, 0, 0, r);
      ctx.quadraticCurveTo(0, 0, -r, 0);
      ctx.quadraticCurveTo(0, 0, 0, -r);
      ctx.fill();
      ctx.restore();
    }

    for (let i = notes.length - 1; i >= 0; i--) {
      const n = notes[i];
      n.x += n.vx; n.y += n.vy; n.life -= 0.012;
      if (n.life <= 0) { notes.splice(i, 1); continue; }
      ctx.save();
      ctx.globalAlpha = Math.max(0, n.life);
      ctx.font = '700 24px Fredoka, sans-serif';
      ctx.fillStyle = '#ffe291';
      ctx.fillText(n.glyph, n.x, n.y);
      ctx.restore();
    }

    const nowMs = performance.now();
    for (let i = snowballs.length - 1; i >= 0; i--) {
      const sb = snowballs[i];
      sb.t = Math.min(1, (nowMs - sb.startAt) / (sb.durationMs || 560));
      if (sb.t >= 1) {
        if (sb.finishHit) sb.finishHit();
        snowballs.splice(i, 1);
        continue;
      }
      const x = sb.sx + (sb.tx - sb.sx) * sb.t;
      const y = sb.sy + (sb.ty - sb.sy) * sb.t - Math.sin(sb.t * Math.PI) * sb.arc;
      ctx.beginPath();
      ctx.fillStyle = '#fffdf9';
      ctx.shadowColor = 'rgba(20, 35, 65, 0.35)';
      ctx.shadowBlur = 8;
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    requestAnimationFrame(tickFx);
  }

  function playHotspotSfx(sfxKey) {
    const a = window.HolidayAudio;
    if (!a) return;
    if (sfxKey === 'train-whistle' && a.playTrainWhistle) return a.playTrainWhistle();
    if (sfxKey === 'irish-fiddle' && a.playIrishFiddle) return a.playIrishFiddle();
    if (sfxKey === 'church-bell' && a.playChurchBell) return a.playChurchBell();
    if (sfxKey === 'crystal-chime' && a.playCrystalChime) return a.playCrystalChime();
    if (sfxKey === 'cocoa-pour' && a.playCocoaPour) return a.playCocoaPour();
    if (sfxKey === 'horse-whinny' && a.playHorseWhinny) return a.playHorseWhinny();
    if (sfxKey === 'fire-crackle' && a.playFireCrackle) return a.playFireCrackle();
    if (sfxKey === 'sleigh') return a.playSleighBells();
    if (sfxKey === 'gift') return a.playGiftOpen();
    if (sfxKey === 'arrival') return a.playArrival();
    if (sfxKey === 'opry') return a.playOpryJam();
    if (sfxKey === 'door') return a.playDoorKnock();
    return a.playTreeSparkle();
  }

  function appendDistrictDoors(panel, d, idx) {
    if (!Array.isArray(d.interiors) || d.interiors.length === 0) return;
    d.interiors.forEach((room, rIdx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hotspot door-hotspot';
      btn.dataset.roomIdx = String(rIdx);
      btn.style.cssText = `left:${Number(room.doorX ?? 44)}%;top:${Number(room.doorY ?? 48)}%;width:${Number(room.doorW ?? 12)}%;height:${Number(room.doorH ?? 26)}%`;
      btn.setAttribute('aria-label', room.doorLabel || `Step inside ${room.name}`);
      btn.innerHTML = `
        <span class="hotspot-tip">${escapeHtml(room.doorLabel || `🚪 Step Inside ${room.name}!`)}</span>
        <span class="door-badge">${escapeHtml(room.emoji || '🚪')} ${escapeHtml(room.shortName || room.name)} ↗</span>
      `;
      btn.addEventListener('click', () => {
        setAutoDirector(false);
        window.HolidayAudio.playDoorKnock();
        enterInterior(room, idx);
      });
      panel.appendChild(btn);
    });
    if (d.id === 'gingerbread') {
      const treeBtn = document.createElement('button');
      treeBtn.type = 'button';
      treeBtn.className = 'hotspot door-hotspot';
      treeBtn.style.cssText = 'left:66%;top:30%;width:15%;height:42%';
      treeBtn.setAttribute('aria-label', 'Step up to Our Shared Family Christmas Tree');
      treeBtn.innerHTML = `
        <span class="hotspot-tip">🎄 Step up to Our Family Christmas Tree &amp; Ornaments!</span>
        <span class="door-badge">🎄 Family Tree ↗</span>
      `;
      treeBtn.addEventListener('click', () => {
        window.HolidayAudio?.playTreeSparkle?.();
        window.location.href = localTreeHref;
      });
      panel.appendChild(treeBtn);
    }
  }

  function appendCustomDistrictHotspots(panel, d) {
    if (!Array.isArray(d.hotspots) || d.hotspots.length === 0) return;
    for (const hs of d.hotspots) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hotspot';
      btn.style.cssText = `left:${Number(hs.x ?? 25)}%;top:${Number(hs.y ?? 35)}%;width:${Number(hs.w ?? 20)}%;height:${Number(hs.h ?? 22)}%`;
      btn.innerHTML = `<span class="hotspot-tip">${escapeHtml(hs.label || '✨ Explore!')}</span>`;
      btn.addEventListener('click', () => {
        spawnSparkleBurst(
          Number(hs.x ?? 50) + Number(hs.w ?? 10) / 2,
          Number(hs.y ?? 50) + Number(hs.h ?? 10) / 2,
          28,
          ['#ffe291', '#fff7e8', '#80d8ff', '#a8f0c6']
        );
        if (hs.action === 'spin') {
          playHotspotSfx(hs.sfx || 'tree');
          for (const entry of charDomMap.values()) {
            if (districtIndexForX(getVisiblePos(entry).x) === activeDistrict) {
              triggerCharacterAction(entry.char.id, 'spin');
            }
          }
        } else if (hs.action === 'dance') {
          const districtHint = `${d?.id || ''} ${d?.name || ''}`;
          const danceRes = window.HolidayAudio.playDancePartyTrack('auto', { districtHint });
          const isIrishStyle = danceRes?.style === 'irish-ceili';
          danceRoundCounter++;
          activatePartyDanceLights(8300);
          const visible = [...charDomMap.values()].filter((entry) => districtIndexForX(getVisiblePos(entry).x) === activeDistrict);
          visible.forEach((entry, idx) => {
            const forcedStyle =
              entry.char?.subjectType === 'pet'
                ? 'dance-zoomies'
                : isIrishStyle
                  ? idx % 3 === 0 ? 'dance-twirl' : 'dance-jig'
                  : idx % 3 === 0 ? 'dance-boogie' : 'dance-twostep';
            triggerCharacterAction(entry.char.id, 'dance', null, null, {
              partyMode: true,
              orderIdx: idx,
              staggerMs: (idx % 6) * 75,
              durationMs: 7800,
              styleOverride: forcedStyle,
            });
          });
        } else {
          playHotspotSfx(hs.sfx || 'tree');
        }
        showBanner(hs.banner || hs.label || `✨ Exploring ${d.name}!`, 3400);
      });
      panel.appendChild(btn);
    }
  }

  // =========================================================================
  // 2. Dynamic Infinitely Expanding Panoramic Districts Builder!
  // =========================================================================
  function renderDistricts() {
    const count = Math.max(1, districts.length);
    panoramaTrack.style.width = `${count * 100}%`;
    districtsContainer.innerHTML = '';
    districtNav.innerHTML = '';

    districts.forEach((d, idx) => {
      const panel = document.createElement('section');
      panel.className = 'district-panel';
      panel.style.width = `${100 / count}%`;
      panel.style.flex = `0 0 ${100 / count}%`;
      panel.style.backgroundImage = `url('${d.image}')`;
      panel.setAttribute('aria-label', d.name);

      // Add bespoke interactive hotspots for built-in flagship districts
      if (d.id === 'gingerbread') {
        panel.innerHTML = `
          <div class="glow-spot glow-windows"></div>
          <div class="glow-spot glow-tree"></div>
          <div class="chimney-smoke" aria-hidden="true">
            <span class="smoke-puff"></span><span class="smoke-puff"></span><span class="smoke-puff"></span>
          </div>
          <button id="hotspot-door" class="hotspot" type="button"><span class="hotspot-tip">🚪 Knock &amp; Step Inside!</span></button>
          <button id="hotspot-tree" class="hotspot" type="button"><span class="hotspot-tip">🎄 Twinkle the Tree!</span></button>
          <button id="hotspot-pond" class="hotspot" type="button"><span class="hotspot-tip">⛸️ Skating Pond Twirl!</span></button>
          <div id="frosty-npc" class="frosty-npc" role="button" tabindex="0" title="Click Frosty!">
            <img src="/assets/props/npc-frosty.png" alt="Frosty the Snowman village buddy" draggable="false" />
          </div>
        `;
      } else if (d.id === 'nashville') {
        panel.innerHTML = `
          <div class="glow-spot glow-marquee"></div>
          <div class="glow-spot glow-opry-stage"></div>
          <button id="hotspot-marquee" class="hotspot" type="button"><span class="hotspot-tip">🎯 Step Inside for Holiday Feud!</span></button>
          <button id="hotspot-opry" class="hotspot" type="button"><span class="hotspot-tip">🎸 Start Nashville Opry Jam!</span></button>
        `;
      } else if (d.id === 'ranch') {
        panel.innerHTML = `
          <div class="glow-spot glow-barn-star"></div>
          <button id="hotspot-sled" class="hotspot" type="button"><span class="hotspot-tip">🛷 Snow Sledding Whoosh!</span></button>
          <button class="hotspot" style="left:34%;top:42%;width:16%;height:20%" type="button"><span class="hotspot-tip">☕ Grab Hot Cider at the Wagon!</span></button>
          <button id="hotspot-barn" class="hotspot" style="left:60%;top:22%;width:16%;height:20%" type="button"><span class="hotspot-tip">🦌 Ring the Reindeer Barn Star!</span></button>
        `;
        const ciderSpot = panel.querySelectorAll('.hotspot')[1];
        if (ciderSpot) {
          ciderSpot.addEventListener('click', () => {
            playHotspotSfx('cocoa-pour');
            spawnSparkleBurst(42, 52, 24, ['#ffe291', '#f4a261', '#fff7e8']);
            showBanner('☕ Warm spiced cider & cocoa steaming from the Starlight Wagon! ✨', 3200);
          });
        }
      } else if (d.id === 'express') {
        panel.innerHTML = `
          <div class="glow-spot" style="left:54%;top:36%;width:30%;height:34%;background:radial-gradient(circle, rgba(255,220,140,0.34) 0%, rgba(255,180,80,0) 72%);animation:warmPulse 2.4s ease-in-out infinite alternate;"></div>
          <button class="hotspot" style="left:12%;top:30%;width:38%;height:38%" type="button">
            <span class="hotspot-tip">🎟️ Punch Golden Tickets at the Depot!</span>
          </button>
          <button class="hotspot" style="left:53%;top:34%;width:28%;height:38%" type="button">
            <span class="hotspot-tip">🚂 Blow the North Pole Express Whistle!</span>
          </button>
        `;
        const spots = panel.querySelectorAll('.hotspot');
        spots[0].addEventListener('click', () => {
          window.HolidayAudio.playArrival();
          spawnSparkleBurst(32, 48, 24, ['#ffe291', '#ff6961', '#fff7e8']);
          showBanner('🎟️ Golden tickets punched at the North Pole Express Depot! ✨', 3200);
        });
        spots[1].addEventListener('click', () => {
          playHotspotSfx('train-whistle');
          spawnSparkleBurst(66, 42, 34, ['#ffe291', '#fff7e8', '#ffd27d', '#a6d8ff']);
          showBanner('🚂 WHOO-WHOO!! ALL ABOARD the North Pole Express! Next stop: Christmas magic! ❄️✨', 3400);
        });
      } else if (d.id === 'rink') {
        panel.innerHTML = `
          <div class="glow-spot" style="left:36%;top:50%;width:36%;height:30%;background:radial-gradient(circle, rgba(160,224,255,0.28) 0%, rgba(255,224,150,0) 72%);animation:warmPulse 2.6s ease-in-out infinite alternate;"></div>
          <button class="hotspot" style="left:8%;top:34%;width:24%;height:36%" type="button">
            <span class="hotspot-tip">☕ Pour Steaming Hot Cocoa!</span>
          </button>
          <button class="hotspot" style="left:34%;top:48%;width:38%;height:32%" type="button">
            <span class="hotspot-tip">⛸️ Spin Everyone on the Starlight Ice!</span>
          </button>
          <button class="hotspot" style="left:74%;top:40%;width:22%;height:26%" type="button">
            <span class="hotspot-tip">🌉 Twinkle the Lantern Stone Bridge!</span>
          </button>
        `;
        const spots = panel.querySelectorAll('.hotspot');
        spots[0].addEventListener('click', () => {
          playHotspotSfx('cocoa-pour');
          spawnSparkleBurst(20, 52, 24, ['#ffe291', '#f4a261', '#fff7e8']);
          showBanner('☕ Fresh hot cocoa & marshmallows served by the Starlight Rink! ✨', 3200);
        });
        spots[1].addEventListener('click', () => {
          window.HolidayAudio.playTreeSparkle();
          spawnSparkleBurst(52, 62, 36, ['#b8e8ff', '#ffe291', '#ffffff', '#80d8ff']);
          for (const entry of charDomMap.values()) {
            if (districtIndexForX(getVisiblePos(entry).x) === idx) {
              triggerCharacterAction(entry.char.id, 'spin');
            }
          }
          showBanner('⛸️ Gliding & twirling across the Starlight Frozen Pond! ❄️✨', 3200);
        });
        spots[2].addEventListener('click', () => {
          window.HolidayAudio.playArrival();
          spawnSparkleBurst(84, 52, 26, ['#ffe291', '#fff7e8', '#b8e8ff']);
          showBanner('🌉 Golden lanterns twinkle along the snowy Starlight Footbridge! ✨', 3000);
        });
      } else if (d.id === 'hoboken') {
        panel.innerHTML = `
          <div class="glow-spot" style="left:62%;top:22%;width:32%;height:34%;background:radial-gradient(circle, rgba(255,210,120,0.28) 0%, rgba(120,210,160,0) 72%);animation:warmPulse 2.8s ease-in-out infinite alternate;"></div>
          <button class="hotspot" style="left:9%;top:32%;width:28%;height:34%" type="button">
            <span class="hotspot-tip">🏘️ Washington Street Holiday Lights!</span>
          </button>
          <button class="hotspot" style="left:60%;top:26%;width:34%;height:36%" type="button">
            <span class="hotspot-tip">🗽 Twinkle the Hudson River Skyline!</span>
          </button>
        `;
        const spots = panel.querySelectorAll('.hotspot');
        spots[0].addEventListener('click', () => {
          window.HolidayAudio.playArrival();
          spawnSparkleBurst(24, 48, 26, ['#ffe291', '#ff6961', '#77dd77', '#fff7e8']);
          showBanner('🏘️ Merry Christmas from Washington Street, Hoboken NJ! 🥐🎄', 3400);
        });
        spots[1].addEventListener('click', () => {
          window.HolidayAudio.playTreeSparkle();
          spawnSparkleBurst(76, 42, 30, ['#ffe291', '#77dd77', '#ff6961', '#80d8ff']);
          showBanner('🗽 The Empire State Building & Hudson Skyline are sparkling across from Hoboken! ✨', 3400);
        });
      } else {
        // Custom districts (AI-forged hometowns or custom scenes)
        const hasHotspots = Array.isArray(d.hotspots) && d.hotspots.length > 0;
        const hasDoors = Array.isArray(d.interiors) && d.interiors.length > 0;
        if (hasHotspots) {
          appendCustomDistrictHotspots(panel, d);
        } else if (!hasDoors) {
          panel.innerHTML = `
            <button class="hotspot" style="left:25%;top:35%;width:50%;height:35%" type="button">
              <span class="hotspot-tip">${d.emoji || '✨'} ${escapeHtml(d.name)}!</span>
            </button>
          `;
          panel.querySelector('.hotspot').addEventListener('click', () => {
            window.HolidayAudio.playTreeSparkle();
            spawnSparkleBurst(50, 48, 30);
            showBanner(`${d.emoji || '✨'} Exploring ${d.name}! ✨`, 2600);
          });
        }
      }

      // Always attach clickable enterable building doors on ANY district that has interiors!
      appendDistrictDoors(panel, d, idx);

      // Phase 2: Mount optional World-Wide Scavenger Hunt sparkles on this district panel
      if (window.FamilyScavenger) {
        window.FamilyScavenger.mountSceneSparkles(panel, d.id, d.name, false);
      }

      districtsContainer.appendChild(panel);
    });

    // Build compact centered place-switcher trigger + grouped dropdown menu (zero overlap even with 10+ places!)
    const triggerBtn = document.createElement('button');
    triggerBtn.type = 'button';
    triggerBtn.id = 'btn-place-picker';
    triggerBtn.className = 'district-picker-trigger';
    triggerBtn.setAttribute('aria-haspopup', 'true');
    triggerBtn.setAttribute('aria-expanded', 'false');
    triggerBtn.innerHTML = `<span class="district-picker-label" id="place-picker-label">🏠 Gingerbread Lane</span><span class="district-picker-caret" aria-hidden="true">▾</span>`;

    const invitePill = document.createElement('button');
    invitePill.type = 'button';
    invitePill.className = 'district-pill';
    invitePill.id = 'btn-invite-family';
    invitePill.title = 'Invite online family members to join you here!';
    invitePill.textContent = '📣 Invite Family';
    invitePill.addEventListener('click', () => {
      districtNav.classList.remove('is-open');
      triggerBtn.setAttribute('aria-expanded', 'false');
      const curD = districts[activeDistrict] || districts[0];
      if (window.FamilySocial) {
        window.FamilySocial.openInviteModal({
          districtId: curD?.id || 'gingerbread',
          districtName: curD?.shortName || curD?.name || 'Gingerbread Lane',
          interiorId: isInterior ? activeInterior?.id || '' : '',
          interiorName: isInterior ? activeInterior?.name || '' : '',
          activity: 'village',
        });
      }
    });

    const gatherPill = document.createElement('button');
    gatherPill.type = 'button';
    gatherPill.className = 'district-pill is-host-gather';
    gatherPill.id = 'btn-gather-cast';
    gatherPill.style.display = latestIsHost ? '' : 'none';
    gatherPill.title = 'Host control: relocate all miniatures in the village to this spot';
    gatherPill.textContent = '📍 Gather Cast (Host)';
    gatherPill.addEventListener('click', () => {
      districtNav.classList.remove('is-open');
      triggerBtn.setAttribute('aria-expanded', 'false');
      if (isInterior) return showBanner('🔥 Everyone is already cozy inside!', 2200);
      const placeName = districts[activeDistrict]?.name || 'this place';
      if (!window.confirm(`Bring all village miniatures over to ${placeName} for everyone? (Tip: Use "Invite Family" to ask relatives without moving anyone.)`)) {
        return;
      }
      gatherCastToDistrict(activeDistrict, { force: true });
      window.HolidayAudio.playArrival();
      spawnSparkleBurst(50, 74, 28);
      showBanner(`🎉 Host gathered everyone at ${placeName}! ✨`, 2800);
    });

    const menu = document.createElement('div');
    menu.id = 'district-picker-menu';
    menu.className = 'district-picker-menu';
    menu.setAttribute('role', 'menu');

    const closeMenu = () => {
      districtNav.classList.remove('is-open');
      triggerBtn.setAttribute('aria-expanded', 'false');
    };

    const villageIds = new Set(['gingerbread', 'nashville', 'ranch', 'workshop', 'express', 'rink', 'chalet']);
    const villageEntries = [];
    const placeEntries = [];
    districts.forEach((d, idx) => {
      if (d.isVillage === true || villageIds.has(d.id)) villageEntries.push({ d, idx });
      else placeEntries.push({ d, idx });
    });

    const appendGroup = (headingText, items, includeHearth = false) => {
      if (!items.length && !includeHearth) return;
      const group = document.createElement('div');
      group.className = 'district-menu-group';
      const head = document.createElement('div');
      head.className = 'district-menu-heading';
      head.textContent = headingText;
      group.appendChild(head);

      const list = document.createElement('div');
      list.className = 'district-menu-list';

      const makeRow = (label, key, onPick) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'district-menu-item';
        btn.dataset.district = key;
        btn.textContent = label;
        btn.addEventListener('click', () => {
          closeMenu();
          setAutoDirector(false);
          onPick();
        });
        list.appendChild(btn);
      };

      for (const { d, idx } of items) {
        makeRow(`${d.emoji || '✨'} ${d.shortName || d.name}`, String(idx), () => goToDistrict(idx));
        if (includeHearth && d.id === 'gingerbread') {
          makeRow('🔥 Cozy Hearth', 'interior', () => goToDistrict('interior'));
        }
        if (Array.isArray(d.interiors) && d.interiors.length > 0) {
          const subWrap = document.createElement('div');
          subWrap.className = 'district-menu-subrooms';
          for (const room of d.interiors) {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'district-menu-subchip';
            chip.dataset.district = `interior:${room.id}`;
            chip.textContent = `${room.emoji || '🚪'} ${room.name}`;
            chip.addEventListener('click', () => {
              closeMenu();
              setAutoDirector(false);
              window.HolidayAudio.playDoorKnock();
              enterInterior(room, idx);
            });
            subWrap.appendChild(chip);
          }
          list.appendChild(subWrap);
        }
      }
      if (includeHearth && !items.some((x) => x.d.id === 'gingerbread')) {
        makeRow('🔥 Cozy Hearth', 'interior', () => goToDistrict('interior'));
      }
      group.appendChild(list);
      menu.appendChild(group);
    };

    appendGroup('🎄 Christmas Village', villageEntries, true);
    if (placeEntries.length > 0 || canPinCustomHometown()) {
      const placeGroup = document.createElement('div');
      placeGroup.className = 'district-menu-group';
      const head = document.createElement('div');
      head.className = 'district-menu-heading';
      head.textContent = '🗺️ Places';
      placeGroup.appendChild(head);

      const list = document.createElement('div');
      list.className = 'district-menu-list';
      for (const { d, idx } of placeEntries) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'district-menu-item';
        btn.dataset.district = String(idx);
        btn.textContent = `${d.emoji || '✨'} ${d.shortName || d.name}`;
        btn.addEventListener('click', () => {
          closeMenu();
          setAutoDirector(false);
          goToDistrict(idx);
        });
        list.appendChild(btn);
        if (Array.isArray(d.interiors) && d.interiors.length > 0) {
          const subWrap = document.createElement('div');
          subWrap.className = 'district-menu-subrooms';
          for (const room of d.interiors) {
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = 'district-menu-subchip';
            chip.dataset.district = `interior:${room.id}`;
            chip.textContent = `${room.emoji || '🚪'} ${room.name}`;
            chip.addEventListener('click', () => {
              closeMenu();
              setAutoDirector(false);
              window.HolidayAudio.playDoorKnock();
              enterInterior(room, idx);
            });
            subWrap.appendChild(chip);
          }
          list.appendChild(subWrap);
        }
      }
      if (canPinCustomHometown()) {
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'district-menu-item is-add-place';
        addBtn.textContent = '✨ + Add Your Own Place / Hometown';
        addBtn.addEventListener('click', () => {
          closeMenu();
          if (typeof window.__openPostcardMapForPin === 'function') {
            window.__openPostcardMapForPin();
          } else {
            document.getElementById('btn-world-map')?.click();
          }
        });
        list.appendChild(addBtn);
      }
      placeGroup.appendChild(list);
      menu.appendChild(placeGroup);
    }

    const footer = document.createElement('div');
    footer.className = 'district-menu-footer';
    const footGather = document.createElement('button');
    footGather.type = 'button';
    footGather.textContent = '📣 Gather All';
    footGather.addEventListener('click', () => gatherPill.click());
    footer.appendChild(footGather);

    const mapBtnRef = document.getElementById('btn-world-map');
    if (mapBtnRef) {
      const footMap = document.createElement('button');
      footMap.type = 'button';
      footMap.textContent = '🗺️ Postcard Map';
      footMap.addEventListener('click', () => {
        closeMenu();
        mapBtnRef.click();
      });
      footer.appendChild(footMap);
    }
    menu.appendChild(footer);

    triggerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !districtNav.classList.contains('is-open');
      districtNav.classList.toggle('is-open', willOpen);
      triggerBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });

    if (!districtNav.dataset.pickerOutsideBound) {
      districtNav.dataset.pickerOutsideBound = '1';
      document.addEventListener('click', (e) => {
        if (!districtNav.contains(e.target)) {
          districtNav.classList.remove('is-open');
          const tb = document.getElementById('btn-place-picker');
          if (tb) tb.setAttribute('aria-expanded', 'false');
        }
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && districtNav.classList.contains('is-open')) {
          districtNav.classList.remove('is-open');
          const tb = document.getElementById('btn-place-picker');
          if (tb) tb.setAttribute('aria-expanded', 'false');
        }
      });
    }

    const passportPill = document.createElement('button');
    passportPill.type = 'button';
    passportPill.className = 'district-pill scav-pill-btn';
    passportPill.id = 'btn-open-passport';
    passportPill.title = 'Open our Family Christmas Passport & 62-Treasure Scavenger Hunt!';
    const liveScav = window.FamilyScavenger?.getState?.();
    const liveFound = Number(liveScav?.foundCount || 0);
    const liveTotal = Number(liveScav?.totalCount || 62);
    passportPill.innerHTML = `📘 Passport <span class="scav-pill-count" data-scav-count>${liveFound}/${liveTotal}</span>`;
    passportPill.addEventListener('click', () => {
      districtNav.classList.remove('is-open');
      triggerBtn.setAttribute('aria-expanded', 'false');
      window.FamilyScavenger?.openPassport?.('regions');
    });

    districtNav.appendChild(triggerBtn);
    districtNav.appendChild(passportPill);
    districtNav.appendChild(invitePill);
    districtNav.appendChild(gatherPill);
    districtNav.appendChild(menu);

    wireDistrictHotspots();

    // Reposition all characters to match updated panorama track width!
    for (const entry of charDomMap.values()) positionCharNodes(entry);
    const keepTarget = isInterior
      ? activeInterior?.id
        ? `interior:${activeInterior.id}`
        : 'interior'
      : activeDistrict;
    goToDistrict(keepTarget, { quiet: true, keepFollow: true });
  }

  function syncDistrictNavUi() {
    const labelEl = document.getElementById('place-picker-label');
    if (isInterior && activeInterior) {
      if (labelEl) labelEl.textContent = `${activeInterior.emoji || '🔥'} ${activeInterior.name}`;
      const activeKey = activeInterior.id === 'gingerbread-hearth' ? 'interior' : `interior:${activeInterior.id}`;
      districtNav.querySelectorAll('[data-district]').forEach((el) => {
        el.classList.toggle('is-active', el.dataset.district === activeKey);
      });
    } else {
      const d = districts[activeDistrict];
      if (labelEl && d) labelEl.textContent = `${d.emoji || '✨'} ${d.shortName || d.name}`;
      districtNav.querySelectorAll('[data-district]').forEach((el) => {
        el.classList.toggle('is-active', el.dataset.district === String(activeDistrict));
      });
    }
  }

  function wireDistrictHotspots() {
    const door = document.getElementById('hotspot-door');
    if (door) door.onclick = () => { window.HolidayAudio.playDoorKnock(); goToDistrict('interior'); };

    const tree = document.getElementById('hotspot-tree');
    if (tree) tree.onclick = () => fireStageEvent('tree-sparkle', triggerTreeSparkle);

    const pond = document.getElementById('hotspot-pond');
    if (pond) {
      pond.onclick = () => {
        window.HolidayAudio.playGiggleChime();
        spawnSparkleBurst(74, 78, 22, ['#cceeff', '#ffffff', '#ffe291']);
        for (const entry of charDomMap.values()) {
          const p = getVisiblePos(entry);
          if (districtIndexForX(p.x) === 0 && p.x > 55) triggerCharacterAction(entry.char.id, 'spin');
        }
        showBanner('⛸️ Twirling on the Skating Pond!', 2400);
      };
    }

    const marquee = document.getElementById('hotspot-marquee');
    if (marquee) {
      marquee.onclick = () => {
        window.HolidayAudio.playArrival();
        spawnSparkleBurst(49, 48, 28);
        if (!isEmbed && window.HolidayFeudStage) {
          window.HolidayFeudStage.open().catch((err) => {
            showBanner(`⚠️ ${err?.message || 'Could not open Family Feud'}`, 3400);
          });
        } else {
          showBanner(`🎸 Welcome to ${appState?.partyTitle || 'Holiday World'} at the North Pole Opry! ✨`, 3400);
        }
      };
    }

    const opry = document.getElementById('hotspot-opry');
    if (opry) opry.onclick = () => fireStageEvent('opry-jam', triggerOpryJam);

    const sled = document.getElementById('hotspot-sled');
    if (sled) {
      sled.onclick = () => {
        window.HolidayAudio.playSleighBells(0, 1.0);
        spawnSparkleBurst(22, 68, 26, ['#ffffff', '#cceeff', '#ffe291']);
        showBanner('🛷 Wheeeee! Sledding down Starlight Hill! ❄️', 2800);
      };
    }

    const barn = document.getElementById('hotspot-barn');
    if (barn) {
      barn.onclick = () => {
        window.HolidayAudio.playSleighBells(0, 1.4);
        spawnSparkleBurst(69, 45, 24);
        showBanner('🦌 The Reindeer Barn bells are jingling! 🔔', 2800);
      };
    }

    const frosty = document.getElementById('frosty-npc');
    if (frosty) {
      const frostyLines = [
        'Happy Birthday, y’all! 🎩❄️',
        'Thumpety thump thump! ⛄',
        'Who brought the good dogs?! 🐾',
        'Catch me at the North Pole Opry! 🎸',
        'Who wants a snowball fight?! ❄️',
      ];
      let fi = 0;
      frosty.onclick = () => {
        frosty.classList.remove('is-hopping');
        void frosty.offsetWidth;
        frosty.classList.add('is-hopping');
        window.HolidayAudio.playGiggleChime();
        spawnSparkleBurst(89, 72, 20);
        showSpeechBubble(frosty, frostyLines[fi++ % frostyLines.length], 3200);
      };
    }
  }

  function getVisiblePos(entry) {
    if (entry?.overridePos) return entry.overridePos;
    return { x: entry.char.x, y: entry.char.y };
  }

  function clearCastOverrides({ instant = true } = {}) {
    for (const entry of charDomMap.values()) {
      if (entry.overridePos) {
        entry.overridePos = null;
        entry.overrideZone = null;
        positionCharNodes(entry, { instant });
      }
    }
  }

  function getEffectiveMaxYCap() {
    if (document.body.classList.contains('presentation-mode') || isEmbed) return 88.8;
    if (window.innerWidth <= 680) return 84.4;
    return 85.6;
  }

  function getSceneScaleProfile(sceneKey, interiorFlag = false, sceneName = '') {
    const profiles = catalog?.sceneScaleProfiles || {};
    const key = String(sceneKey || '').trim().toLowerCase();
    if (key && profiles[key]) return profiles[key];

    const hint = `${key} ${String(sceneName || '').trim().toLowerCase()}`;
    if (interiorFlag) {
      if (hint.includes('bakery') && profiles['hoboken-bakery-interior']) return profiles['hoboken-bakery-interior'];
      if ((hint.includes('railcar') || hint.includes('cocoa car') || hint.includes('express')) && profiles['express-railcar-interior']) {
        return profiles['express-railcar-interior'];
      }
      if ((hint.includes('reindeer') || hint.includes('barn')) && profiles['reindeer-barn-interior']) return profiles['reindeer-barn-interior'];
      if ((hint.includes('chalet') || hint.includes('lounge')) && profiles['chalet-lounge']) return profiles['chalet-lounge'];
      if (hint.includes('workshop') && profiles['workshop-floor']) return profiles['workshop-floor'];
      if (profiles.interior) return profiles.interior;
      return { walkXMin: 16, walkXMax: 84, walkYMin: 76, walkYMax: 92, adultFarPct: 0.22, adultNearPct: 0.315 };
    }

    if (hint.includes('hoboken') && profiles.hoboken) return profiles.hoboken;
    if ((hint.includes('nashville') || hint.includes('opry')) && profiles.nashville) return profiles.nashville;
    if ((hint.includes('ranch') || hint.includes('reindeer')) && profiles.ranch) return profiles.ranch;
    if (hint.includes('workshop') && profiles.workshop) return profiles.workshop;
    if ((hint.includes('express') || hint.includes('train')) && profiles.express) return profiles.express;
    if ((hint.includes('rink') || hint.includes('skating')) && profiles.rink) return profiles.rink;
    if ((hint.includes('chalet') || hint.includes('alpine')) && profiles.chalet) return profiles.chalet;
    if (profiles.gingerbread) return profiles.gingerbread;
    return { walkXMin: 10, walkXMax: 90, walkYMin: 74, walkYMax: 91, adultFarPct: 0.145, adultNearPct: 0.24 };
  }

  function isPointBlockedByProfile(x, y, profile, pad = 0) {
    const blocked = Array.isArray(profile?.blockedRects) ? profile.blockedRects : [];
    for (const r of blocked) {
      if (x >= r.xMin - pad && x <= r.xMax + pad && y >= r.yMin - pad && y <= r.yMax + pad) return true;
    }
    return false;
  }

  function clampPointToProfile(localX, y, profile, { maxYCap = null } = {}) {
    const xMin = Number(profile?.walkXMin ?? 10);
    const xMax = Number(profile?.walkXMax ?? 90);
    const yMin = Number(profile?.walkYMin ?? 74);
    const yMaxRaw = Number(profile?.walkYMax ?? 91);
    const yMax = Number.isFinite(Number(maxYCap)) ? Math.max(yMin, Math.min(yMaxRaw, Number(maxYCap))) : yMaxRaw;

    let x = Math.max(xMin, Math.min(xMax, Number.isFinite(Number(localX)) ? Number(localX) : (xMin + xMax) / 2));
    let py = Math.max(yMin, Math.min(yMax, Number.isFinite(Number(y)) ? Number(y) : (yMin + yMax) / 2));

    const isPortraitDensePhone =
      typeof window !== 'undefined' &&
      window.innerWidth <= 680 &&
      window.innerHeight > window.innerWidth &&
      charDomMap.size >= 10;
    const blocked = !isPortraitDensePhone && Array.isArray(profile?.blockedRects) ? profile.blockedRects : [];
    if (!blocked.length || !isPointBlockedByProfile(x, py, profile, 0)) {
      return { x: +x.toFixed(2), y: +py.toFixed(2) };
    }

    const candidates = [];
    const pushCand = (cx, cy) => {
      const rx = Math.max(xMin, Math.min(xMax, cx));
      const ry = Math.max(yMin, Math.min(yMax, cy));
      if (!isPointBlockedByProfile(rx, ry, profile, 0)) {
        candidates.push({ x: rx, y: ry });
      }
    };

    const margin = 1.25;
    for (const r of blocked) {
      pushCand(r.xMin - margin, py);
      pushCand(r.xMax + margin, py);
      pushCand(x, r.yMin - margin);
      pushCand(x, r.yMax + margin);
      pushCand(r.xMin - margin, r.yMin - margin);
      pushCand(r.xMax + margin, r.yMin - margin);
      pushCand(r.xMin - margin, r.yMax + margin);
      pushCand(r.xMax + margin, r.yMax + margin);
    }

    const prefZones = Array.isArray(profile?.preferredZones) ? profile.preferredZones : [];
    for (const z of prefZones) {
      if (z.yMin > yMax) continue;
      const zyMax = Math.min(z.yMax, yMax);
      const zx = Math.max(z.xMin, Math.min(z.xMax, x));
      const zy = Math.max(z.yMin, Math.min(zyMax, py));
      pushCand(zx, zy);
      pushCand((z.xMin + z.xMax) / 2, (z.yMin + zyMax) / 2);
    }

    // Also probe horizontal/vertical rays in case two blocked rects touch
    for (let gx = xMin; gx <= xMax; gx += 4) {
      pushCand(gx, py);
      pushCand(gx, yMin + 0.8);
      pushCand(gx, yMax - 0.5);
    }

    if (candidates.length) {
      candidates.sort((a, b) => Math.hypot(a.x - x, (a.y - py) * 1.45) - Math.hypot(b.x - x, (b.y - py) * 1.45));
      x = candidates[0].x;
      py = candidates[0].y;
    }

    return { x: +x.toFixed(2), y: +py.toFixed(2) };
  }

  function getOpenIntervalsAtY(y, profile, margin = 1.4) {
    const xMin = Number(profile?.walkXMin ?? 10);
    const xMax = Number(profile?.walkXMax ?? 90);
    let intervals = [[xMin, xMax]];
    const isPortraitDensePhone =
      typeof window !== 'undefined' &&
      window.innerWidth <= 680 &&
      window.innerHeight > window.innerWidth &&
      charDomMap.size >= 10;
    const blocked = !isPortraitDensePhone && Array.isArray(profile?.blockedRects) ? profile.blockedRects : [];
    for (const r of blocked) {
      if (y < r.yMin - 0.5 || y > r.yMax + 0.5) continue;
      const bx0 = r.xMin - margin;
      const bx1 = r.xMax + margin;
      const next = [];
      for (const [a, b] of intervals) {
        if (bx1 <= a || bx0 >= b) {
          next.push([a, b]);
        } else {
          if (bx0 > a + 2) next.push([a, bx0]);
          if (bx1 < b - 2) next.push([bx1, b]);
        }
      }
      intervals = next;
    }
    return intervals.filter(([a, b]) => b - a >= 4);
  }

  function spreadAcrossIntervals(count, intervals, staggerRatio = 0, { innerGaps = false } = {}) {
    if (!count || !intervals.length) return [];
    const widths = intervals.map(([a, b]) => Math.max(0, b - a));
    const totalW = widths.reduce((sum, w) => sum + w, 0);
    if (totalW <= 0) return Array.from({ length: count }, () => intervals[0][0]);
    const xs = [];
    for (let i = 0; i < count; i++) {
      const baseFrac = innerGaps ? (i + 1) / (count + 1) : count === 1 ? 0.5 : (i + 0.5) / count;
      const shifted = Math.max(0.04, Math.min(0.96, baseFrac + staggerRatio));
      let dist = shifted * totalW;
      let picked = intervals[intervals.length - 1][1];
      for (let k = 0; k < intervals.length; k++) {
        if (dist <= widths[k] || k === intervals.length - 1) {
          const [a, b] = intervals[k];
          picked = Math.max(a + 1, Math.min(b - 1, a + Math.min(widths[k], dist)));
          break;
        }
        dist -= widths[k];
      }
      xs.push(+picked.toFixed(2));
    }
    return xs;
  }

  function computeCastSlotsForProfile(entries, profile, { maxYCap = getEffectiveMaxYCap() } = {}) {
    const xMin = Number(profile?.walkXMin ?? 12);
    const xMax = Number(profile?.walkXMax ?? 88);
    const yMin = Number(profile?.walkYMin ?? 74);
    const yMax = Math.max(yMin + 1, Math.min(Number(profile?.walkYMax ?? 88), maxYCap));

    // Sort cast naturally: tallest adults in back, shorter adults/kids in front, pets in foreground
    const people = entries
      .filter((e) => e.char.subjectType !== 'pet')
      .sort((a, b) => Number(b.char.relativeHeightFactor || 1) - Number(a.char.relativeHeightFactor || 1));
    const pets = entries
      .filter((e) => e.char.subjectType === 'pet')
      .sort((a, b) => Number(b.char.relativeHeightFactor || 0.45) - Number(a.char.relativeHeightFactor || 0.45));

    const slots = new Map();
    const isPortraitDensePhone = window.innerWidth <= 680 && window.innerHeight > window.innerWidth && entries.length >= 10;
    const usablePref =
      !isPortraitDensePhone && Array.isArray(profile?.preferredZones)
        ? profile.preferredZones
            .filter((z) => z.yMin <= yMax - 0.3)
            .map((z) => ({
              xMin: Math.max(xMin, z.xMin),
              xMax: Math.min(xMax, z.xMax),
              yMin: Math.max(yMin, z.yMin),
              yMax: Math.min(yMax, z.yMax),
            }))
            .filter((z) => z.xMax - z.xMin >= 6 && z.yMax >= z.yMin)
        : [];

    if (usablePref.length) {
      // Distribute people proportionally across all clean preferred walkable zones (e.g., courtyard + snowy lane)
      const weights = usablePref.map((z) => (z.xMax - z.xMin) * (1 + Math.min(0.85, (z.yMax - z.yMin) / 10)));
      const totalW = weights.reduce((s, w) => s + w, 0) || 1;
      const buckets = usablePref.map(() => []);
      if (people.length) {
        const quotas = weights.map((w) => Math.floor((w / totalW) * people.length));
        let assigned = quotas.reduce((s, q) => s + q, 0);
        const order = weights
          .map((w, idx) => ({ idx, rem: (w / totalW) * people.length - quotas[idx] }))
          .sort((a, b) => b.rem - a.rem);
        for (let k = 0; assigned < people.length; k++) {
          quotas[order[k % order.length].idx]++;
          assigned++;
        }
        let cursor = 0;
        quotas.forEach((q, zIdx) => {
          for (let i = 0; i < q && cursor < people.length; i++) {
            buckets[zIdx].push(people[cursor++]);
          }
        });
      }

      // Place foreground pets ONLY in true foreground zones (never crammed in front of back-row people in shallow courtyard strips!)
      const petZoneIndices = [];
      usablePref.forEach((z, idx) => {
        if (z.yMax >= yMax - 3.5) petZoneIndices.push(idx);
      });
      if (!petZoneIndices.length) {
        let deepestIdx = 0;
        usablePref.forEach((z, idx) => {
          if (z.yMax > usablePref[deepestIdx].yMax) deepestIdx = idx;
        });
        petZoneIndices.push(deepestIdx);
      }
      const petZoneSet = new Set(petZoneIndices);
      const zonePersonXs = usablePref.map(() => []);

      buckets.forEach((bucket, zIdx) => {
        if (!bucket.length) return;
        const z = usablePref[zIdx];
        const zDepth = z.yMax - z.yMin;
        const hostsPets = pets.length > 0 && petZoneSet.has(zIdx);
        const zMaxPeopleY = hostsPets
          ? zDepth >= 6.5
            ? Math.max(z.yMin + 1.2, z.yMax - 4.8)
            : Math.max(z.yMin, z.yMax - 3.2)
          : z.yMax;
        const effectiveDepth = Math.max(0, zMaxPeopleY - z.yMin);
        const rowsInZone = effectiveDepth >= 5.5 && bucket.length >= 4 ? (effectiveDepth >= 11 && bucket.length >= 9 ? 3 : 2) : 1;

        // Partition bucket into stadium-staggered rows (taller in back, shorter in front)
        const zoneRows = Array.from({ length: rowsInZone }, () => []);
        const basePerRow = Math.floor(bucket.length / rowsInZone);
        const extra = bucket.length - basePerRow * rowsInZone;
        let cur = 0;
        for (let r = 0; r < rowsInZone; r++) {
          const take = basePerRow + (r < extra ? 1 : 0);
          for (let k = 0; k < take && cur < bucket.length; k++) zoneRows[r].push(bucket[cur++]);
        }

        const prevCounts = zoneRows.map((arr) => arr.length);
        zoneRows.forEach((rowEntries, rIdx) => {
          const colCount = rowEntries.length;
          if (!colCount) return;
          const useInnerGaps = rIdx > 0 && colCount < prevCounts[rIdx - 1];
          const sameAsPrev = rIdx > 0 && colCount === prevCounts[rIdx - 1];
          const rowFrac = rowsInZone === 1 ? (hostsPets ? 0.25 : 0.46) : rIdx / (rowsInZone - 1);
          const baseRowY = z.yMin + effectiveDepth * rowFrac;
          const altStepY = rowsInZone === 1 && colCount >= 4 && effectiveDepth >= 2.5 ? 1.15 : 0.35;

          rowEntries.forEach((entry, colIdx) => {
            let frac;
            if (useInnerGaps) {
              frac = (colIdx + 1) / (colCount + 1);
            } else if (sameAsPrev && rowsInZone > 1) {
              const offset = rIdx % 2 === 1 ? 0.66 : 0.34;
              frac = (colIdx + offset) / colCount;
            } else if (rowsInZone > 1 && rIdx === 0 && colCount === prevCounts[1]) {
              frac = (colIdx + 0.34) / colCount;
            } else {
              frac = colCount === 1 ? 0.5 : (colIdx + 0.5) / colCount;
            }
            const rawX = z.xMin + (z.xMax - z.xMin) * Math.max(0.05, Math.min(0.95, frac));
            const rawY = Math.min(zMaxPeopleY, Math.max(z.yMin, baseRowY + (colIdx % 2 === 0 ? -altStepY : altStepY)));
            const pt = clampPointToProfile(rawX, rawY, profile, { maxYCap });
            zonePersonXs[zIdx].push(pt.x);
            slots.set(entry.char.id, {
              x: pt.x,
              y: pt.y,
              zone: {
                xMin: Math.max(z.xMin, pt.x - 3.5),
                xMax: Math.min(z.xMax, pt.x + 3.5),
                yMin: Math.max(z.yMin, pt.y - 1.2),
                yMax: Math.min(zMaxPeopleY, pt.y + 1.2),
              },
            });
          });
        });
      });

      if (pets.length) {
        // Proportionally spread pets across foreground-friendly zones & into gaps between standing adults!
        const pWeights = petZoneIndices.map((zIdx) => {
          const z = usablePref[zIdx];
          return Math.max(1, z.xMax - z.xMin);
        });
        const pTotalW = pWeights.reduce((s, w) => s + w, 0) || 1;
        const pQuotas = pWeights.map((w) => Math.floor((w / pTotalW) * pets.length));
        let pAssigned = pQuotas.reduce((s, q) => s + q, 0);
        const pOrder = pWeights
          .map((w, idx) => ({ idx, rem: (w / pTotalW) * pets.length - pQuotas[idx] }))
          .sort((a, b) => b.rem - a.rem);
        for (let k = 0; pAssigned < pets.length; k++) {
          pQuotas[pOrder[k % pOrder.length].idx]++;
          pAssigned++;
        }

        let pCursor = 0;
        pQuotas.forEach((q, qIdx) => {
          if (!q) return;
          const zIdx = petZoneIndices[qIdx];
          const z = usablePref[zIdx];
          const petY = +Math.min(yMax, z.yMax - 0.15).toFixed(2);
          const sortedPX = [...zonePersonXs[zIdx]].sort((a, b) => a - b);
          const gapSlots = [];
          if (sortedPX.length) {
            if (sortedPX[0] - z.xMin >= 3.2) gapSlots.push(+((z.xMin + sortedPX[0]) / 2).toFixed(2));
            for (let i = 0; i < sortedPX.length - 1; i++) {
              const mid = +((sortedPX[i] + sortedPX[i + 1]) / 2).toFixed(2);
              if (!isPointBlockedByProfile(mid, petY, profile, 0.7)) gapSlots.push(mid);
            }
            if (z.xMax - sortedPX[sortedPX.length - 1] >= 3.2) {
              gapSlots.push(+((sortedPX[sortedPX.length - 1] + z.xMax) / 2).toFixed(2));
            }
          }
          for (let i = 0; i < q && pCursor < pets.length; i++) {
            const entry = pets[pCursor++];
            let rawX;
            if (gapSlots.length >= q) {
              const gi = Math.min(gapSlots.length - 1, Math.floor(((i + 0.5) * gapSlots.length) / q));
              rawX = gapSlots[gi];
            } else {
              const frac = q === 1 ? 0.5 : (i + 0.5) / q;
              rawX = z.xMin + (z.xMax - z.xMin) * frac;
            }
            const pt = clampPointToProfile(rawX, petY, profile, { maxYCap });
            slots.set(entry.char.id, {
              x: pt.x,
              y: pt.y,
              zone: {
                xMin: Math.max(z.xMin, pt.x - 3.5),
                xMax: Math.min(z.xMax, pt.x + 3.5),
                yMin: Math.max(z.yMin, pt.y - 1.2),
                yMax: Math.min(yMax, z.yMax),
              },
            });
          }
        });
      }
      return slots;
    }

    // Standard open-interval placement (automatically routes cleanly around railings, bakery cases, furniture, and props)
    const maxRows = people.length <= 6 ? 1 : people.length <= 15 ? 2 : 3;
    const rows = Array.from({ length: maxRows }, () => []);
    const basePerRow = Math.floor(people.length / maxRows);
    const extraPeople = people.length - basePerRow * maxRows;
    let pCur = 0;
    for (let r = 0; r < maxRows; r++) {
      const take = basePerRow + (r < extraPeople ? 1 : 0);
      for (let k = 0; k < take && pCur < people.length; k++) rows[r].push(people[pCur++]);
    }

    const peopleMaxY = pets.length ? Math.max(yMin + 2.2, yMax - 4.8) : yMax;
    const ySpan = Math.max(1.8, peopleMaxY - yMin);
    const frontRowXs = [];
    const allPersonXs = [];

    rows.forEach((rowEntries, rIdx) => {
      if (!rowEntries.length) return;
      const n = rowEntries.length;
      const rowT = maxRows === 1 ? 0.36 : rIdx / (maxRows - 1);
      let rowY = +(yMin + rowT * ySpan).toFixed(2);
      let openInts = getOpenIntervalsAtY(rowY, profile, 1.4);
      let openW = openInts.reduce((s, [a, b]) => s + (b - a), 0);

      // If this depth band is pinched by scene obstacles, nudge forward slightly to wider open space
      if (openW < Math.min(34, n * 6.5)) {
        for (let probeY = rowY + 1; probeY <= peopleMaxY + 1.5; probeY += 1.2) {
          const cappedProbe = Math.min(yMax - (pets.length ? 3.2 : 0), probeY);
          const probeInts = getOpenIntervalsAtY(cappedProbe, profile, 1.4);
          const probeW = probeInts.reduce((s, [a, b]) => s + (b - a), 0);
          if (probeW > openW + 8) {
            rowY = +cappedProbe.toFixed(2);
            openInts = probeInts;
            openW = probeW;
            if (openW >= Math.min(48, n * 8)) break;
          }
        }
      }
      if (!openInts.length) openInts = [[xMin, xMax]];

      // True stadium checkerboard interleaving so front-row heads sit squarely between back-row shoulders!
      const prevN = rIdx > 0 ? rows[rIdx - 1].length : 0;
      const useInnerGaps = rIdx > 0 && n < prevN;
      const staggerRatio =
        maxRows > 1 && n > 1 && !useInnerGaps
          ? rIdx % 2 === 0
            ? -0.22 / n
            : 0.22 / n
          : 0;
      const xs = spreadAcrossIntervals(n, openInts, staggerRatio, { innerGaps: useInnerGaps });
      rowEntries.forEach((entry, i) => {
        const rawY = Math.min(yMax, Math.max(yMin, rowY + (i % 2 === 0 ? -0.35 : 0.35)));
        const pt = clampPointToProfile(xs[i], rawY, profile, { maxYCap });
        allPersonXs.push(pt.x);
        if (rIdx === rows.length - 1) frontRowXs.push(pt.x);
        slots.set(entry.char.id, {
          x: pt.x,
          y: pt.y,
          zone: {
            xMin: Math.max(xMin, pt.x - 4.2),
            xMax: Math.min(xMax, pt.x + 4.2),
            yMin: Math.max(yMin, pt.y - 1.2),
            yMax: Math.min(peopleMaxY, pt.y + 1.2),
          },
        });
      });
    });

    if (pets.length) {
      const petY = +Math.min(yMax, Math.max(yMin + 4.2, yMax - 0.2)).toFixed(2);
      const petInts = getOpenIntervalsAtY(petY, profile, 1.4);
      const openPetInts = petInts.length ? petInts : [[xMin, xMax]];
      const refXs = (frontRowXs.length ? frontRowXs : allPersonXs).slice().sort((a, b) => a - b);
      const gapSlots = [];
      for (let i = 0; i < refXs.length - 1; i++) {
        const mid = +((refXs[i] + refXs[i + 1]) / 2).toFixed(2);
        if (!isPointBlockedByProfile(mid, petY, profile, 0.8)) gapSlots.push(mid);
      }

      if (gapSlots.length >= pets.length) {
        pets.forEach((entry, i) => {
          const idx = Math.min(gapSlots.length - 1, Math.floor(((i + 0.5) * gapSlots.length) / pets.length));
          const pt = clampPointToProfile(gapSlots[idx], petY, profile, { maxYCap });
          slots.set(entry.char.id, {
            x: pt.x,
            y: pt.y,
            zone: { xMin: Math.max(xMin, pt.x - 4.5), xMax: Math.min(xMax, pt.x + 4.5), yMin: Math.max(yMin, pt.y - 1.4), yMax },
          });
        });
      } else {
        const petXs = spreadAcrossIntervals(pets.length, openPetInts, 0);
        pets.forEach((entry, i) => {
          const pt = clampPointToProfile(petXs[i], petY, profile, { maxYCap });
          slots.set(entry.char.id, {
            x: pt.x,
            y: pt.y,
            zone: { xMin: Math.max(xMin, pt.x - 4.5), xMax: Math.min(xMax, pt.x + 4.5), yMin: Math.max(yMin, pt.y - 1.4), yMax },
          });
        });
      }
    }

    return slots;
  }

  function areEntriesCrowded(entries) {
    if (entries.length >= 6) return true;
    for (let i = 0; i < entries.length; i++) {
      for (let j = i + 1; j < entries.length; j++) {
        const ax = ((Number(entries[i].char.x) % 100) + 100) % 100;
        const bx = ((Number(entries[j].char.x) % 100) + 100) % 100;
        const ay = Number(entries[i].char.y) || 80;
        const by = Number(entries[j].char.y) || 80;
        if (Math.abs(ax - bx) < 7.5 && Math.abs(ay - by) < 4.5) return true;
      }
    }
    return false;
  }

  function gatherCastToDistrict(distIdx, { force = false } = {}) {
    const d = districts[distIdx];
    const entries = [...charDomMap.values()];
    if (!d || !entries.length) return false;

    const nativeEntries = entries.filter((e) => districtIndexForX(e.char.x) === distIdx);
    const profile = getSceneScaleProfile(d.id, false, d.name);
    const maxYCap = getEffectiveMaxYCap();

    if (!force && nativeEntries.length > 0) {
      // Clear temporary travel overrides for non-native cast, and auto-space crowded native districts cleanly!
      for (const entry of entries) {
        if (districtIndexForX(entry.char.x) !== distIdx && entry.overridePos) {
          entry.overridePos = null;
          entry.overrideZone = null;
          positionCharNodes(entry, { instant: true });
        }
      }
      const autoNative = nativeEntries.filter((e) => !e.manuallyPlaced);
      if (autoNative.length > 1 && areEntriesCrowded(autoNative)) {
        const slots = computeCastSlotsForProfile(autoNative, profile, { maxYCap });
        for (const entry of autoNative) {
          const slot = slots.get(entry.char.id);
          if (!slot) continue;
          entry.overridePos = { x: +(distIdx * 100 + slot.x).toFixed(2), y: slot.y };
          entry.overrideZone = {
            xMin: +(distIdx * 100 + slot.zone.xMin).toFixed(2),
            xMax: +(distIdx * 100 + slot.zone.xMax).toFixed(2),
            yMin: slot.zone.yMin,
            yMax: slot.zone.yMax,
          };
          positionCharNodes(entry, { instant: true });
        }
      } else {
        for (const entry of autoNative) {
          if (entry.overridePos) {
            entry.overridePos = null;
            entry.overrideZone = null;
            positionCharNodes(entry, { instant: true });
          }
        }
      }
      scheduleNameplateDecollision();
      return false;
    }

    const slots = computeCastSlotsForProfile(entries, profile, { maxYCap });

    for (const entry of entries) {
      const slot = slots.get(entry.char.id);
      if (!slot) continue;
      entry.overridePos = { x: +(distIdx * 100 + slot.x).toFixed(2), y: slot.y };
      entry.overrideZone = {
        xMin: +(distIdx * 100 + slot.zone.xMin).toFixed(2),
        xMax: +(distIdx * 100 + slot.zone.xMax).toFixed(2),
        yMin: slot.zone.yMin,
        yMax: slot.zone.yMax,
      };
      positionCharNodes(entry, { instant: true });
    }
    scheduleNameplateDecollision();
    return true;
  }

  function arrangeInteriorCast() {
    const entries = [...charDomMap.values()];
    if (!entries.length) return;
    const roomKey = activeInterior?.id || 'interior';
    const profile = getSceneScaleProfile(roomKey, true, activeInterior?.name || '');
    const maxYCap = getEffectiveMaxYCap();
    const slots = computeCastSlotsForProfile(entries, profile, { maxYCap });

    for (const entry of entries) {
      const slot = slots.get(entry.char.id);
      if (!slot) continue;
      entry.interiorSlot = { x: slot.x, y: slot.y };
      positionCharNodes(entry, { instant: true });
    }
    scheduleNameplateDecollision();
  }

  function getActiveVisibleEntries() {
    const all = [...charDomMap.values()];
    if (isInterior) return all;
    return all.filter((entry) => districtIndexForX(getVisiblePos(entry).x) === activeDistrict);
  }

  let nameplateDecollideRaf = null;
  let nameplateDecollideTimer = null;
  let nameplatePostPanTimer = null;

  function decollideVisibleNameplates() {
    if (!stageViewport) return;
    const visibleEntries = getActiveVisibleEntries();
    stageViewport.classList.toggle('is-dense-crowd', visibleEntries.length >= 10);
    if (presentationMode || visibleEntries.length < 2) return;

    const stageRect = stageViewport.getBoundingClientRect();
    if (stageRect.width < 120 || stageRect.height < 120) return;

    const dockEl = document.getElementById('stage-dock');
    const dockRect = dockEl ? dockEl.getBoundingClientRect() : null;
    const safeBottom =
      dockRect && dockRect.height > 0 && dockRect.top > stageRect.top + 120
        ? Math.min(stageRect.bottom - 6, dockRect.top - 6)
        : stageRect.bottom - 70;
    const safeTop = stageRect.top + 56;
    const safeLeft = stageRect.left + 4;
    const safeRight = stageRect.right - 4;

    const plates = [];
    const faceRects = [];

    for (const entry of visibleEntries) {
      const host = isInterior ? entry.intEl : entry.panoEl;
      if (!host) continue;
      const plate = host.querySelector('.puppet-nameplate');
      if (plate) {
        plate.style.transition = 'none';
        plate.style.setProperty('--np-dx', '0px');
        plate.style.setProperty('--np-dy', '0px');
      }
      const imgOrRig = host.querySelector('.puppet-ai-img') || host.querySelector('.puppet-rig');
      if (imgOrRig) {
        const r = imgOrRig.getBoundingClientRect();
        if (r.width > 6 && r.height > 6 && r.right > stageRect.left + 2 && r.left < stageRect.right - 2) {
          const insetX = r.width * 0.24;
          faceRects.push({
            id: entry.char.id,
            left: r.left + insetX,
            right: r.right - insetX,
            top: r.top + r.height * 0.02,
            bottom: r.top + r.height * 0.36,
          });
        }
      }
    }
    void stageViewport.offsetWidth;

    for (const entry of visibleEntries) {
      const host = isInterior ? entry.intEl : entry.panoEl;
      const plate = host?.querySelector('.puppet-nameplate');
      if (!plate) continue;
      const r = plate.getBoundingClientRect();
      // Skip off-screen characters while panoramaTrack is still mid-pan!
      if (r.width <= 0 || r.height <= 0 || r.right <= stageRect.left + 2 || r.left >= stageRect.right - 2) {
        plate.style.transition = '';
        continue;
      }
      plates.push({
        id: entry.char.id,
        el: plate,
        baseCx: r.left + r.width / 2,
        baseCy: r.top + r.height / 2,
        cx: r.left + r.width / 2,
        cy: r.top + r.height / 2,
        hw: r.width / 2,
        hh: r.height / 2,
      });
    }

    if (!plates.length) return;

    const maxDx = window.innerWidth <= 680 ? 54 : 68;
    const maxDyUp = 42;
    const maxDyDown = 48;

    // Enforce viewport bounds first, then strict tether to character's anchor so plates NEVER fly off-screen!
    const clampPlate = (p) => {
      p.cx = Math.max(safeLeft + p.hw, Math.min(safeRight - p.hw, p.cx));
      p.cy = Math.max(safeTop + p.hh, Math.min(safeBottom - p.hh, p.cy));
      p.cx = Math.max(p.baseCx - maxDx, Math.min(p.baseCx + maxDx, p.cx));
      p.cy = Math.max(p.baseCy - maxDyUp, Math.min(p.baseCy + maxDyDown, p.cy));
      p.cx = Math.max(safeLeft + p.hw, Math.min(safeRight - p.hw, p.cx));
      p.cy = Math.max(safeTop + p.hh, Math.min(safeBottom - p.hh, p.cy));
    };

    plates.forEach(clampPlate);

    const padX = window.innerWidth <= 680 ? 2 : 3;
    const padY = 2;

    for (let iter = 0; iter < 60; iter++) {
      let moved = false;

      // 1. Separate any overlapping nameplate pairs cleanly!
      for (let i = 0; i < plates.length; i++) {
        for (let j = i + 1; j < plates.length; j++) {
          const a = plates[i];
          const b = plates[j];
          const dx = b.cx - a.cx;
          const dy = b.cy - a.cy;
          const ox = a.hw + b.hw + padX - Math.abs(dx);
          const oy = a.hh + b.hh + padY - Math.abs(dy);
          if (ox > 0 && oy > 0) {
            moved = true;
            if (oy <= ox * 1.05) {
              const dir = dy === 0 ? (a.baseCy <= b.baseCy ? 1 : -1) : dy > 0 ? 1 : -1;
              const push = oy / 2 + 1;
              a.cy -= push * dir;
              b.cy += push * dir;
            } else {
              const dir = dx === 0 ? (i < j ? 1 : -1) : dx > 0 ? 1 : -1;
              const push = ox / 2 + 1;
              a.cx -= push * dir;
              b.cx += push * dir;
            }
            clampPlate(a);
            clampPlate(b);
          }
        }
      }

      // 2. Keep every nameplate completely off ANY character's face/head region!
      for (const p of plates) {
        for (const f of faceRects) {
          const fCx = (f.left + f.right) / 2;
          const fCy = (f.top + f.bottom) / 2;
          const fHw = (f.right - f.left) / 2;
          const fHh = (f.bottom - f.top) / 2;
          const ox = p.hw + fHw + 4 - Math.abs(p.cx - fCx);
          const oy = p.hh + fHh + 4 - Math.abs(p.cy - fCy);
          if (ox > 0 && oy > 0) {
            moved = true;
            if (oy <= ox * 1.45) {
              const dirY = p.cy < fCy ? -1 : 1;
              p.cy += (oy + 1.5) * dirY;
            } else {
              p.cx += (ox + 1.5) * (p.cx >= fCx ? 1 : -1);
            }
            clampPlate(p);
          }
        }
      }
      if (!moved) break;
    }

    for (const p of plates) {
      const dx = Math.round(p.cx - p.baseCx);
      const dy = Math.round(p.cy - p.baseCy);
      p.el.style.setProperty('--np-dx', `${dx}px`);
      p.el.style.setProperty('--np-dy', `${dy}px`);
    }
    void stageViewport.offsetWidth;
    for (const p of plates) {
      p.el.style.transition = '';
    }
  }

  function scheduleNameplateDecollision() {
    if (nameplateDecollideRaf) cancelAnimationFrame(nameplateDecollideRaf);
    nameplateDecollideRaf = requestAnimationFrame(() => {
      nameplateDecollideRaf = null;
      decollideVisibleNameplates();
    });
    if (nameplateDecollideTimer) clearTimeout(nameplateDecollideTimer);
    nameplateDecollideTimer = setTimeout(() => {
      nameplateDecollideTimer = null;
      decollideVisibleNameplates();
    }, 220);
    if (nameplatePostPanTimer) clearTimeout(nameplatePostPanTimer);
    nameplatePostPanTimer = setTimeout(() => {
      nameplatePostPanTimer = null;
      decollideVisibleNameplates();
    }, 1300);
  }
  if (panoramaTrack) {
    panoramaTrack.addEventListener('transitionend', (ev) => {
      if (ev.target === panoramaTrack && ev.propertyName === 'transform') {
        decollideVisibleNameplates();
      }
    });
  }
  window.__decollideVisibleNameplates = decollideVisibleNameplates;

  function getAllEnterableInteriors() {
    const list = [];
    districts.forEach((d, idx) => {
      if (Array.isArray(d.interiors)) {
        for (const room of d.interiors) {
          list.push({ ...room, parentDistrictIdx: idx, parentDistrictName: d.name });
        }
      }
    });
    list.push({ ...DEFAULT_HEARTH_INTERIOR, parentDistrictIdx: 0, parentDistrictName: 'Gingerbread Lane' });
    return list;
  }

  function renderInteriorHotspots() {
    if (!interiorHotspotsLayer) return;
    interiorHotspotsLayer.innerHTML = '';
    if (!isInterior || !activeInterior) return;

    const roomId = activeInterior.id;

    function edgeAlignClass(x, w) {
      const left = Number(x) || 0;
      const right = left + (Number(w) || 0);
      if (right >= 80) return ' align-right';
      if (left <= 16) return ' align-left';
      return '';
    }

    // 1. Room-specific flavor hotspots (e.g. crackling hearth, festive props)
    for (const hs of activeInterior.hotspots || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `interior-hotspot${edgeAlignClass(hs.x, hs.w)}`;
      btn.style.cssText = `left:${hs.x}%;top:${hs.y}%;width:${hs.w}%;height:${hs.h}%`;
      btn.innerHTML = `<span class="interior-hotspot-tag">${escapeHtml(hs.label || '✨ Explore')}</span>`;
      btn.addEventListener('click', () => {
        window.scrollTo(0, 0);
        btn.blur();
        spawnSparkleBurst((hs.x || 50) + (hs.w || 10) / 2, (hs.y || 50) + (hs.h || 10) / 2, 26, ['#ffe291', '#ffb74d', '#fff8e1']);
        if (hs.action === 'dance') {
          const districtHint = `${activeInterior?.id || ''} ${activeInterior?.name || ''} ${districts[returnDistrictIdx]?.id || ''} ${districts[returnDistrictIdx]?.name || ''}`;
          const danceRes = window.HolidayAudio.playDancePartyTrack('auto', { districtHint });
          const isIrishStyle = danceRes?.style === 'irish-ceili';
          danceRoundCounter++;
          activatePartyDanceLights(8300);
          [...charDomMap.values()].forEach((entry, idx) => {
            const forcedStyle =
              entry.char?.subjectType === 'pet'
                ? 'dance-zoomies'
                : isIrishStyle
                  ? idx % 3 === 0 ? 'dance-twirl' : 'dance-jig'
                  : idx % 3 === 0 ? 'dance-boogie' : 'dance-twostep';
            triggerCharacterAction(entry.char.id, 'dance', null, null, {
              partyMode: true,
              orderIdx: idx,
              staggerMs: (idx % 6) * 75,
              durationMs: 7800,
              styleOverride: forcedStyle,
            });
          });
        } else if (hs.action === 'spin') {
          playHotspotSfx(hs.sfx || 'tree');
          for (const entry of charDomMap.values()) triggerCharacterAction(entry.char.id, 'spin');
        } else {
          playHotspotSfx(hs.sfx || 'tree');
        }
        showBanner(hs.banner || hs.label || '✨ Holiday magic!', 3400);
      });
      interiorHotspotsLayer.appendChild(btn);
    }

    // 3. Clickable Family Heirloom / Easter Egg spots inside this room!
    const roomHeirlooms = (appState?.heirlooms || []).filter(
      (h) => h.roomId === roomId && h.spotX !== null && h.spotX !== undefined && h.spotY !== null && h.spotY !== undefined
    );
    for (const hl of roomHeirlooms) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `interior-hotspot is-heirloom${edgeAlignClass(hl.spotX, hl.spotW || 8)}`;
      btn.dataset.heirloomId = hl.id;
      btn.style.cssText = `left:${hl.spotX}%;top:${hl.spotY}%;width:${hl.spotW || 8}%;height:${hl.spotH || 9}%`;
      btn.innerHTML = `<span class="interior-hotspot-tag">${hl.inMemoryHalo ? '😇' : hl.kind === 'easter-egg' ? '✨' : '🕯️'} ${escapeHtml(hl.title)}</span>`;
      btn.addEventListener('click', () => {
        window.scrollTo(0, 0);
        openHeirloomModal(hl.id);
      });
      interiorHotspotsLayer.appendChild(btn);
    }

    // Phase 2: Mount optional World-Wide Scavenger Hunt sparkles inside this cozy room
    if (window.FamilyScavenger && activeInterior) {
      window.FamilyScavenger.mountSceneSparkles(interiorHotspotsLayer, activeInterior.id, activeInterior.name, true);
    }
  }

  function currentLocationTrackTarget() {
    if (isInterior && activeInterior) {
      return activeInterior.trackKey || activeInterior.id || 'interior';
    }
    const d = districts[activeDistrict];
    return d?.trackKey || d?.id || 'gingerbread';
  }

  function currentLocationTrackMeta() {
    if (isInterior && activeInterior) {
      return {
        roomId: activeInterior.id || '',
        name: activeInterior.name || '',
        parentId: districts[returnDistrictIdx]?.id || '',
        isInterior: true,
      };
    }
    const d = districts[activeDistrict];
    return {
      roomId: '',
      name: d?.name || '',
      parentId: d?.id || '',
      isInterior: false,
    };
  }

  function enterInterior(roomObj, fromDistrictIdx = activeDistrict, { quiet = false, fromSync = false, keepFollow = false } = {}) {
    activeInterior = roomObj || DEFAULT_HEARTH_INTERIOR;
    returnDistrictIdx = Number.isFinite(Number(fromDistrictIdx)) ? Number(fromDistrictIdx) : activeDistrict;
    isInterior = true;

    const shouldBroadcastHostMove = Boolean(!fromSync && !isEmbed && latestIsHost && followFamily);
    if (!fromSync && !keepFollow && !shouldBroadcastHostMove && (livePresence.total > 1 || latestFamilySpot)) {
      followFamily = false;
    }
    updateFollowFamilyUi();

    if (sceneInteriorWrap) {
      sceneInteriorWrap.style.backgroundImage = `url('${activeInterior.image || '/assets/scenes/interior.jpg'}')`;
    }
    const titleEl = document.getElementById('interior-room-title');
    if (titleEl) titleEl.textContent = `${activeInterior.emoji || '🚪'} ${activeInterior.name}`;

    const exitBtn = document.getElementById('btn-interior-exit');
    if (exitBtn) exitBtn.textContent = activeInterior.exitLabel || '❄️ Step Back Outside';

    const crystalBtn = document.getElementById('btn-interior-crystal');
    if (crystalBtn) crystalBtn.classList.toggle('is-hidden', !activeInterior.hasCrystalWorkbench);

    const memBtn = document.getElementById('btn-interior-memories');
    if (memBtn) memBtn.classList.toggle('is-hidden', activeInterior.hasMemoryWall === false);

    // Only keep the invisible center window exit hotspot for classic Gingerbread Hearth
    const hotspotExit = document.getElementById('hotspot-exit');
    if (hotspotExit) {
      hotspotExit.style.display = activeInterior.id === 'gingerbread-hearth' ? '' : 'none';
    }

    stageViewport.classList.add('mode-interior');
    renderInteriorHotspots();
    arrangeInteriorCast();
    syncDistrictNavUi();

    btnPanLeft.classList.add('is-hidden');
    btnPanRight.classList.add('is-hidden');
    window.HolidayAudio.setDistrictTrack(activeInterior.trackKey || activeInterior.id || 'interior', {
      roomId: activeInterior.id || '',
      name: activeInterior.name,
      parentId: districts[returnDistrictIdx]?.id || '',
      isInterior: true,
    });

    if (shouldBroadcastHostMove) {
      fireStageEvent('follow-spot', null, {
        districtIndex: returnDistrictIdx,
        interiorId: activeInterior.id,
        label: activeInterior.name,
      });
    }

    if (!quiet) {
      showBanner(`${activeInterior.emoji || '🚪'} Welcome inside ${activeInterior.name}! ✨`, 2800);
    }
    sendStagePresenceLocation({
      districtId: districts[returnDistrictIdx]?.id || 'gingerbread',
      interiorId: activeInterior?.id || '',
      activity: 'village',
    });
  }

  function goToDistrict(target, { quiet = false, fromSync = false, keepFollow = false, fromAutoDirector = false } = {}) {
    if (!fromAutoDirector) {
      noteLiveFamilyActivity(fromSync ? 'family-travel' : 'manual-travel');
    }
    const count = Math.max(1, districts.length);
    let castFollowed = false;
    if (target === 'interior') {
      enterInterior(DEFAULT_HEARTH_INTERIOR, activeDistrict, { quiet, fromSync, keepFollow });
      return;
    }
    if (typeof target === 'string' && target.startsWith('interior:')) {
      const targetId = target.slice('interior:'.length);
      const found = getAllEnterableInteriors().find((r) => r.id === targetId);
      enterInterior(found || DEFAULT_HEARTH_INTERIOR, found?.parentDistrictIdx ?? activeDistrict, { quiet, fromSync, keepFollow });
      return;
    }
    const shouldBroadcastHostMove = Boolean(!fromSync && !keepFollow && !isEmbed && latestIsHost && followFamily);
    if (!fromSync && !keepFollow && !shouldBroadcastHostMove && (livePresence.total > 1 || latestFamilySpot)) {
      followFamily = false;
    }
    updateFollowFamilyUi();

    isInterior = false;
    activeInterior = null;
    if (interiorHotspotsLayer) interiorHotspotsLayer.innerHTML = '';
    activeDistrict = Math.max(0, Math.min(count - 1, Number(target) || 0));
    stageViewport.classList.remove('mode-interior');
    panoramaTrack.style.transform = `translate3d(-${(activeDistrict * 100) / count}%, 0, 0)`;
    castFollowed = gatherCastToDistrict(activeDistrict, { force: false });
    // Ensure characters native to this district also re-calibrate to this district's perspective scale!
    for (const entry of charDomMap.values()) positionCharNodes(entry, { instant: true });

    syncDistrictNavUi();

    btnPanLeft.classList.toggle('is-hidden', activeDistrict === 0);
    btnPanRight.classList.toggle('is-hidden', activeDistrict >= count - 1);

    const activeD = districts[activeDistrict];
    window.HolidayAudio.setDistrictTrack(activeD?.trackKey || activeD?.id || 'gingerbread', {
      roomId: '',
      name: activeD?.name || '',
      parentId: activeD?.id || '',
      isInterior: false,
    });

    if (shouldBroadcastHostMove && activeD) {
      fireStageEvent('follow-spot', null, {
        districtIndex: activeDistrict,
        interiorId: null,
        label: activeD.name,
      });
    }

    if (!quiet && activeD) {
      showBanner(
        castFollowed
          ? `${activeD.emoji || '✨'} ${activeD.name} — the crew tagged along! ✨`
          : `${activeD.emoji || '✨'} ${activeD.name}`,
        2400
      );
    }
    sendStagePresenceLocation({
      districtId: activeD?.id || 'gingerbread',
      interiorId: '',
      activity: 'village',
    });
  }

  function applyFamilySpot(spot, { quiet = false } = {}) {
    if (!spot || typeof spot !== 'object') return;
    if (spot.interiorId) {
      goToDistrict(`interior:${spot.interiorId}`, { quiet, fromSync: true });
    } else if (Number.isFinite(Number(spot.districtIndex))) {
      goToDistrict(Number(spot.districtIndex), { quiet, fromSync: true });
    }
  }

  function shareCurrentSpotWithFamily() {
    const label = isInterior && activeInterior
      ? activeInterior.name
      : districts[activeDistrict]?.name || 'Gingerbread Lane';
    fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        village: villageSlug,
        event: 'follow-spot',
        payload: {
          districtIndex: isInterior ? returnDistrictIdx : activeDistrict,
          interiorId: isInterior && activeInterior ? activeInterior.id : null,
          label,
        },
      }),
    })
      .then((r) => r.json().then((d) => ({ ok: r.ok, data: d })))
      .then(({ ok, data }) => {
        if (!ok) {
          showBanner(`ℹ️ ${data.error || 'Wait a moment before moving everyone again!'}`, 3400);
          return;
        }
        followFamily = true;
        if (data.familySpot) latestFamilySpot = data.familySpot;
        updateFollowFamilyUi();
        showBanner(`📍 Gathered everyone together at ${label}!`, 3000);
      })
      .catch(() => {});
  }

  function districtIndexForX(worldX) {
    return Math.max(0, Math.min(Math.max(0, districts.length - 1), Math.floor(worldX / 100)));
  }

  // Hands-free Activity-Aware TV Auto-Director
  // Tours districts quietly when the room is idle, and pauses for 60s whenever anyone plays!
  const AUTO_DIRECTOR_PAUSE_MS = 60000;
  const AUTO_DIRECTOR_INTERVAL_MS = 10500;
  let directorCycles = 0;
  let autoDirectorPausedUntil = 0;
  let autoDirectorResumeTimer = null;
  let autoDirectorLastActivityReason = '';

  function getAutoDirectorPauseMs(fallbackMs = AUTO_DIRECTOR_PAUSE_MS) {
    const override = Number(window.__HW_AUTO_DIRECTOR_PAUSE_MS);
    return Number.isFinite(override) && override > 0 ? override : fallbackMs;
  }

  function getAutoDirectorIntervalMs() {
    const override = Number(window.__HW_AUTO_DIRECTOR_INTERVAL_MS);
    return Number.isFinite(override) && override >= 200 ? override : AUTO_DIRECTOR_INTERVAL_MS;
  }

  function isAutoDirectorPausedByActivity() {
    return Boolean(autoDirector && Date.now() < autoDirectorPausedUntil);
  }

  function updateAutoDirectorUi() {
    const paused = isAutoDirectorPausedByActivity();
    const label = !autoDirector
      ? '🎬 Auto-TV'
      : paused
        ? '🎬 Auto-TV (Paused)'
        : '🎬 Auto-TV On';
    const title = !autoDirector
      ? 'Hands-free village tour — auto-pauses whenever anyone plays (A)'
      : paused
        ? 'Paused while family is playing — resumes touring automatically once quiet'
        : 'Hands-free village tour active — pauses automatically whenever anyone interacts (A)';
    [btnDirector, document.getElementById('btn-tv-director')].forEach((btn) => {
      if (!btn) return;
      btn.classList.toggle('is-active', autoDirector && !paused);
      btn.classList.toggle('is-paused', paused);
      btn.textContent = label;
      btn.title = title;
    });
  }

  function noteLiveFamilyActivity(reason = 'interaction', pauseMs = AUTO_DIRECTOR_PAUSE_MS) {
    const dur = getAutoDirectorPauseMs(pauseMs);
    autoDirectorLastActivityReason = String(reason || 'interaction');
    autoDirectorPausedUntil = Math.max(autoDirectorPausedUntil, Date.now() + dur);
    if (autoDirectorResumeTimer) clearTimeout(autoDirectorResumeTimer);
    if (autoDirector) {
      updateAutoDirectorUi();
      const remaining = Math.max(50, autoDirectorPausedUntil - Date.now() + 40);
      autoDirectorResumeTimer = setTimeout(() => {
        autoDirectorResumeTimer = null;
        updateAutoDirectorUi();
      }, remaining);
    }
  }

  window.__HolidayAutoDirector = {
    isEnabled: () => autoDirector,
    isPaused: () => isAutoDirectorPausedByActivity(),
    pausedUntil: () => autoDirectorPausedUntil,
    lastReason: () => autoDirectorLastActivityReason,
    setEnabled: (v) => setAutoDirector(Boolean(v)),
  };

  function setAutoDirector(enabled) {
    autoDirector = Boolean(enabled);
    if (directorTimer) clearInterval(directorTimer);
    if (autoDirectorResumeTimer) clearTimeout(autoDirectorResumeTimer);
    autoDirectorResumeTimer = null;
    autoDirectorPausedUntil = 0;
    updateAutoDirectorUi();
    if (autoDirector) {
      showBanner('🎬 Auto-TV On — pauses automatically whenever anyone plays!', 3200);
      directorTimer = setInterval(() => {
        const santaBusy = Boolean(
          window.SantaLiveVoice &&
          ((typeof window.SantaLiveVoice.isActive === 'function' && window.SantaLiveVoice.isActive()) ||
            (typeof window.SantaLiveVoice.isRemoteActive === 'function' && window.SantaLiveVoice.isRemoteActive()))
        );
        if (santaBusy) {
          noteLiveFamilyActivity('santa-live');
          return;
        }
        if (
          isInterior ||
          hasOpenModal() ||
          (window.HolidayFeudStage && window.HolidayFeudStage.isActive()) ||
          Date.now() < autoDirectorPausedUntil
        ) {
          updateAutoDirectorUi();
          return;
        }
        updateAutoDirectorUi();
        directorCycles++;
        goToDistrict((activeDistrict + 1) % Math.max(1, districts.length), {
          quiet: true,
          keepFollow: true,
          fromAutoDirector: true,
        });
        if (directorCycles % 10 === 0 && !santaBusy && livePresence.tvs <= 1) {
          triggerGiftDrop({ localOnly: true, fromAutoDirector: true });
        } else if (directorCycles % 6 === 0) {
          const cast = [...charDomMap.values()];
          if (cast.length) {
            const pick = cast[Math.floor(Math.random() * cast.length)];
            const moves = ['wave', 'dance'];
            triggerCharacterAction(pick.char.id, moves[Math.floor(Math.random() * moves.length)], null, null, {
              fromAutoDirector: true,
            });
          } else {
            triggerTreeSparkle({ fromAutoDirector: true });
          }
        }
      }, getAutoDirectorIntervalMs());
    } else {
      showBanner('🎬 Auto-TV Off', 2000);
    }
  }

  // Touch swipe left/right on phones
  let swipeStartX = null;
  stageViewport.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1 && !e.target.closest('.stage-char') && !e.target.closest('.dropped-gift')) {
      swipeStartX = e.touches[0].clientX;
    }
  }, { passive: true });
  stageViewport.addEventListener('touchend', (e) => {
    if (swipeStartX === null || isInterior) return;
    const dx = e.changedTouches[0].clientX - swipeStartX;
    swipeStartX = null;
    if (Math.abs(dx) > 55) {
      setAutoDirector(false);
      if (dx < 0 && activeDistrict < districts.length - 1) goToDistrict(activeDistrict + 1);
      if (dx > 0 && activeDistrict > 0) goToDistrict(activeDistrict - 1);
    }
  }, { passive: true });

  // =========================================================================
  // 3. Characters, Targeted Snowball Reactions & Santa Present Drop!
  // =========================================================================
  function showBanner(text, ms = 3600) {
    eventBannerEl.textContent = text;
    eventBannerEl.classList.add('is-visible');
    if (bannerTimer) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => eventBannerEl.classList.remove('is-visible'), ms);
  }

  function applyStageSettings() {
    if (!appState) return;
    partyTitleEl.textContent = appState.partyTitle || 'Holiday World';
    partySubtitleEl.textContent = appState.partySubtitle || 'Holiday Celebration • 2026';
    document.getElementById('qr-modal-title').textContent = `Join ${appState.partyTitle}! 🎄`;
    stageViewport.classList.toggle('no-grain', appState.vintageGrain === false);
    document.getElementById('input-party-title').value = appState.partyTitle || '';
  }

  function updateGuestCounters() {
    const count = appState?.characters?.length || 0;
    guestCountEl.textContent = `${count} ${count === 1 ? 'character' : 'characters'}`;
    document.getElementById('host-guest-count').textContent = String(count);
    emptyInviteEl.classList.toggle('is-hidden', count > 0);
    renderHostGuestList();
  }

  function getCalibratedBodyHeightPx(char, yPercent, { sceneId = '', sceneName = '', interiorFlag = false, crowdCount = 0 } = {}) {
    const stageW = stageViewport.clientWidth || 1280;
    const stageH = stageViewport.clientHeight || 720;
    // Aspect-aware scale height: unchanged on 16:9 desktops/TVs, proportionate on portrait phones so 18-person crowds never stack!
    const effectiveStageH = Math.min(stageH, Math.max(300, stageW * 0.66));
    const profile = getSceneScaleProfile(sceneId, interiorFlag, sceneName);
    const yMin = Number(profile.walkYMin ?? (interiorFlag ? 76 : 74));
    const yMax = Number(profile.walkYMax ?? (interiorFlag ? 92 : 91));
    const clampedY = Math.max(yMin, Math.min(yMax, Number(yPercent) || (yMin + yMax) / 2));
    const depthT = yMax > yMin ? (clampedY - yMin) / (yMax - yMin) : 0.5;

    const farRatio = Number(profile.adultFarPct ?? profile.farHeightRatio ?? (interiorFlag ? 0.22 : 0.145));
    const nearRatio = Number(profile.adultNearPct ?? profile.nearHeightRatio ?? (interiorFlag ? 0.315 : 0.24));
    const adultHeightPx = effectiveStageH * (farRatio + depthT * (nearRatio - farRatio));

    // Adaptive crowd density factor for larger family gatherings so faces & outfits remain cleanly legible
    const activeCount = crowdCount || (charDomMap.size ? getActiveVisibleEntries().length : 0) || (appState?.characters?.length || 1);
    const crowdFactor =
      activeCount <= 8
        ? 1
        : activeCount <= 14
          ? 0.91
          : activeCount <= 22
            ? interiorFlag
              ? 0.76
              : 0.8
            : activeCount <= 36
              ? 0.7
              : 0.62;

    const relFactor = Number(char?.relativeHeightFactor) || (char?.subjectType === 'pet' ? 0.44 : 1);
    const fineAdjust = Number(char?.scaleAdjust) && Number(char.scaleAdjust) >= 0.7 && Number(char.scaleAdjust) <= 1.25
      ? Number(char.scaleAdjust)
      : 1;

    return Math.round(Math.max(24, Math.min(effectiveStageH * 0.44, adultHeightPx * relFactor * fineAdjust * crowdFactor)));
  }

  function getDepthSize(yPercent, customScale = 1) {
    const dist = districts[activeDistrict] || districts[0];
    return getCalibratedBodyHeightPx(
      { subjectType: 'person', relativeHeightFactor: customScale || 1 },
      yPercent,
      { sceneId: dist?.id || 'gingerbread', sceneName: dist?.name || '', interiorFlag: false }
    );
  }

  function positionCharNodes(entry, { instant = false } = {}) {
    const pos = getVisiblePos(entry);
    const count = Math.max(1, districts.length);
    const distIdx = districtIndexForX(pos.x);
    const dist = districts[distIdx] || districts[0];
    const outdoorProfile = getSceneScaleProfile(dist?.id || 'gingerbread', false, dist?.name || '');
    const maxYCap = getEffectiveMaxYCap();
    const stepDx = Number(entry.danceOffset?.dx || 0);
    const stepDy = Number(entry.danceOffset?.dy || 0);

    // Clamp outdoor placement cleanly to the scene's walkable ground/path (never standing on piers/hedges/walls!)
    const localXRaw = ((pos.x % 100) + 100) % 100;
    const clampedOut = clampPointToProfile(localXRaw + stepDx, (Number(pos.y) || 82) + stepDy, outdoorProfile, { maxYCap });
    const clampedWorldX = distIdx * 100 + clampedOut.x;
    const clampedY = clampedOut.y;

    if (instant) entry.panoEl.style.transition = 'none';
    entry.panoEl.style.left = `${(clampedWorldX / count).toFixed(3)}%`;
    entry.panoEl.style.top = `${clampedY.toFixed(2)}%`;
    entry.panoEl.style.zIndex = String(Math.max(10, Math.min(950, Math.round(clampedY * 10))));
    const panoPuppet = entry.panoEl.querySelector('.puppet-root');
    if (panoPuppet && typeof panoPuppet.setBodyHeightPx === 'function') {
      const outBodyH = getCalibratedBodyHeightPx(entry.char, clampedY, {
        sceneId: dist?.id || 'gingerbread',
        sceneName: dist?.name || '',
        interiorFlag: false,
      });
      panoPuppet.setBodyHeightPx(outBodyH);
    }
    if (instant) {
      void entry.panoEl.offsetWidth;
      entry.panoEl.style.transition = '';
    }

    const roomKey = activeInterior?.id || 'interior';
    const roomName = activeInterior?.name || '';
    const intProfile = getSceneScaleProfile(roomKey, true, roomName);
    let rawIx;
    let rawIy;
    if (entry.interiorSlot) {
      rawIx = entry.interiorSlot.x + stepDx;
      rawIy = entry.interiorSlot.y + stepDy;
    } else {
      const ixMin = intProfile.walkXMin || 16;
      const ixMax = intProfile.walkXMax || 84;
      const iyMin = intProfile.walkYMin || 76;
      const iyMax = intProfile.walkYMax || 91;
      rawIx = ixMin + (clampedOut.x / 100) * (ixMax - ixMin) + stepDx;
      const yFrac = Math.max(0, Math.min(1, (clampedY - 68) / 24));
      rawIy = iyMin + yFrac * (iyMax - iyMin) + stepDy;
    }
    const clampedInt = clampPointToProfile(rawIx, rawIy, intProfile, { maxYCap });
    const ix = clampedInt.x;
    const iy = clampedInt.y;
    if (instant) entry.intEl.style.transition = 'none';
    entry.intEl.style.left = `${ix.toFixed(2)}%`;
    entry.intEl.style.top = `${iy.toFixed(2)}%`;
    entry.intEl.style.zIndex = String(Math.max(10, Math.min(950, Math.round(iy * 10))));
    const intPuppet = entry.intEl.querySelector('.puppet-root');
    if (intPuppet && typeof intPuppet.setBodyHeightPx === 'function') {
      const inBodyH = getCalibratedBodyHeightPx(entry.char, iy, {
        sceneId: roomKey,
        sceneName: roomName,
        interiorFlag: true,
      });
      intPuppet.setBodyHeightPx(inBodyH);
    }
    if (instant) {
      void entry.intEl.offsetWidth;
      entry.intEl.style.transition = '';
    }
  }

  function renderCharacter(char, { isNew = false, celebrateText = null } = {}) {
    if (!catalog) return;

    let entry = charDomMap.get(char.id);
    const distIdx = districtIndexForX(char.x);
    const dist = districts[distIdx] || districts[0];
    const outdoorBodyH = getCalibratedBodyHeightPx(char, char.y, {
      sceneId: dist?.id || 'gingerbread',
      sceneName: dist?.name || '',
      interiorFlag: false,
    });
    const interiorBodyH = getCalibratedBodyHeightPx(char, 84, {
      sceneId: activeInterior?.id || 'interior',
      sceneName: activeInterior?.name || '',
      interiorFlag: true,
    });

    if (!entry) {
      const panoEl = document.createElement('div');
      panoEl.className = `stage-char${isNew ? ' is-entering' : ''}`;
      panoEl.dataset.id = char.id;
      attachCharInteractions(panoEl, char.id, false);
      panoLayer.appendChild(panoEl);

      const intEl = document.createElement('div');
      intEl.className = `stage-char${isNew ? ' is-entering' : ''}`;
      intEl.dataset.id = char.id;
      attachCharInteractions(intEl, char.id, true);
      intLayer.appendChild(intEl);

      entry = {
        panoEl,
        intEl,
        char,
        overridePos: null,
        overrideZone: null,
        interiorSlot: null,
        danceOffset: null,
        isDancing: false,
        strollTimer: null,
        animTimers: [],
      };
      charDomMap.set(char.id, entry);
      scheduleGentleStroll(char.id);
    } else {
      entry.char = char;
    }

    entry.panoEl.innerHTML = '';
    entry.panoEl.appendChild(
      window.PuppetRenderer.buildPuppetElement(char, catalog, { showName: true, bodyHeightPx: outdoorBodyH })
    );
    entry.intEl.innerHTML = '';
    entry.intEl.appendChild(
      window.PuppetRenderer.buildPuppetElement(char, catalog, { showName: true, bodyHeightPx: interiorBodyH })
    );

    positionCharNodes(entry, { instant: true });

    if (isNew) {
      recordSyncEvent('character:added', { id: char.id, name: char.name });
      const targetDist = districtIndexForX(char.x);
      if (followFamily && !isInterior && targetDist !== activeDistrict) {
        clearCastOverrides({ instant: true });
        goToDistrict(targetDist, { quiet: true, fromSync: true });
      }
      spawnSparkleBurst(worldXToViewportPercent(char.x), char.y - 12, 30);
      window.HolidayAudio.playArrival();
      const personIntros = [
        (n, p) => `Ho Ho Ho! Stop the sleigh — ${n} just rolled into ${p}!`,
        (n) => `Well howdy, ${n}! Santa just bumped you right to the top of the Nice List!`,
        (n) => `Ring the sleigh bells! ${n} has officially entered our holiday village!`,
        (n) => `Ho Ho Ho! Hide the gingerbread cookies — ${n} just arrived looking festive!`,
        (n) => `Strike up the fiddles and Opry guitars! ${n} is in the house!`,
        (n) => `Breaking news from Gingerbread Lane — ${n} just stole the whole spotlight!`,
        (n) => `Ho Ho Ho! Frosty, move over — ${n} is here to run the snowball fight!`,
        (n) => `Merry Christmas, ${n}! The elves spent extra overtime carving that smile!`,
        (n) => `Hold onto your hot cocoa — ${n} just dropped straight out of the holiday sky!`,
        (n) => `Ho Ho Ho! Give it up for ${n}, certified V.I.P. of tonight’s holiday celebration!`,
      ];
      const petIntros = [
        (n) => `Ho Ho Ho! Best pup alert! ${n} just trotted into the village — somebody grab the treats!`,
        (n) => `Stop everything! ${n} is officially the cutest dog on Santa’s Nice List tonight!`,
        (n) => `Who let the good dog out?! Welcome to our holiday village, ${n}!`,
        (n) => `Ho Ho Ho! Hide the gingerbread bones — ${n} just arrived ready to party!`,
        (n) => `Give a big paw-some cheer for ${n}! Rudolph is already jealous!`,
        (n) => `Woof! ${n} just landed in the snow and immediately demanded belly rubs!`,
      ];
      const pool = char.subjectType === 'pet' ? petIntros : personIntros;
      // Deterministic index from char.id so multiple connected TVs request the exact same line (1 coalesced TTS call!)
      let charHash = 0;
      const hashSrc = String(char.id || char.name || '');
      for (let hi = 0; hi < hashSrc.length; hi++) charHash = (charHash * 31 + hashSrc.charCodeAt(hi)) >>> 0;
      const pickedLine = pool[charHash % pool.length](char.name, appState?.partyTitle || 'Holiday World');
      window.HolidayAudio.playAnnouncement(pickedLine);
      showBanner(
        char.subjectType === 'pet'
          ? `🐾 Welcome ${char.name} the Good Pup to ${appState.partyTitle}! 🎄`
          : `✨ Welcome to ${appState.partyTitle}, ${char.name}! ✨`,
        4200
      );
      setTimeout(() => {
        entry.panoEl.classList.remove('is-entering');
        entry.intEl.classList.remove('is-entering');
      }, 1100);
    } else if (celebrateText) {
      const pos = getVisiblePos(entry);
      spawnSparkleBurst(worldXToViewportPercent(pos.x), pos.y - 12, 24);
      window.HolidayAudio.playGiggleChime();
      showBanner(celebrateText, 3600);
    }

    if (spotlightCharId === char.id) {
      syncSpotlightOnLiveUpdate(char);
    }
  }

  function removeCharacterDom(id) {
    const entry = charDomMap.get(id);
    if (!entry) return;
    if (entry.strollTimer) clearTimeout(entry.strollTimer);
    entry.animTimers.forEach((t) => clearTimeout(t));
    entry.panoEl.remove();
    entry.intEl.remove();
    charDomMap.delete(id);
    if (spotlightCharId === id) closeModal('modal-spotlight');
  }

  function scheduleGentleStroll(id) {
    const entry = charDomMap.get(id);
    if (!entry) return;
    const delay = 6000 + Math.random() * 8000;
    entry.strollTimer = setTimeout(() => {
      const current = charDomMap.get(id);
      if (!current || current.panoEl.classList.contains('is-dragging') || current.isDancing) {
        scheduleGentleStroll(id);
        return;
      }
      const maxYCap = getEffectiveMaxYCap();
      const denseCrowd = getActiveVisibleEntries().length >= 10;
      const stepX = denseCrowd ? 1.8 : 5;
      const stepY = denseCrowd ? 0.9 : 2.4;
      if (current.overridePos && current.overrideZone) {
        const z = current.overrideZone;
        const dIdx = districtIndexForX(current.overridePos.x);
        const dist = districts[dIdx] || districts[0];
        const prof = getSceneScaleProfile(dist?.id || 'gingerbread', false, dist?.name || '');
        const candWorldX = Math.max(z.xMin, Math.min(z.xMax, current.overridePos.x + (Math.random() - 0.5) * stepX));
        const candY = Math.max(z.yMin, Math.min(z.yMax, current.overridePos.y + (Math.random() - 0.5) * stepY));
        const clamped = clampPointToProfile(((candWorldX % 100) + 100) % 100, candY, prof, { maxYCap });
        current.overridePos.x = +(dIdx * 100 + clamped.x).toFixed(2);
        current.overridePos.y = clamped.y;
      } else {
        const zone = window.PuppetRenderer.findById(catalog.zones, current.char.zone);
        if (zone) {
          const dIdx = districtIndexForX(current.char.x);
          const dist = districts[dIdx] || districts[0];
          const prof = getSceneScaleProfile(dist?.id || 'gingerbread', false, dist?.name || '');
          const candWorldX = Math.max(zone.xMin, Math.min(zone.xMax, current.char.x + (Math.random() - 0.5) * (denseCrowd ? 2.0 : 6)));
          const candY = Math.max(zone.yMin, Math.min(zone.yMax, current.char.y + (Math.random() - 0.5) * (denseCrowd ? 1.0 : 3)));
          const clamped = clampPointToProfile(((candWorldX % 100) + 100) % 100, candY, prof, { maxYCap });
          current.char.x = +(dIdx * 100 + clamped.x).toFixed(2);
          current.char.y = clamped.y;
        }
      }
      for (const el of [current.panoEl, current.intEl]) {
        const rig = el.querySelector('.puppet-rig');
        if (rig && rig.classList.contains('is-idle')) {
          rig.classList.remove('is-idle');
          rig.classList.add('is-walking');
          setTimeout(() => {
            rig.classList.remove('is-walking');
            if (!current.isDancing) rig.classList.add('is-idle');
          }, 2200);
        }
      }
      positionCharNodes(current);
      scheduleNameplateDecollision();
      scheduleGentleStroll(id);
    }, delay);
  }

  const alphaCache = new Map();
  function getAlphaMap(img) {
    if (!img || !img.complete || !img.naturalWidth || !img.naturalHeight) return null;
    const key = img.currentSrc || img.src;
    if (!key) return null;
    if (alphaCache.has(key)) return alphaCache.get(key);
    try {
      const w = 64;
      const h = Math.max(32, Math.round((img.naturalHeight / img.naturalWidth) * w));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const cctx = c.getContext('2d', { willReadFrequently: true });
      cctx.drawImage(img, 0, 0, w, h);
      const data = cctx.getImageData(0, 0, w, h).data;
      const entry = { w, h, data };
      alphaCache.set(key, entry);
      return entry;
    } catch (_) {
      alphaCache.set(key, null);
      return null;
    }
  }

  function isOpaqueAtPoint(charEl, clientX, clientY) {
    const img = charEl.querySelector('.puppet-ai-img');
    if (!img) return false;
    const rect = img.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const map = getAlphaMap(img);
    if (!map) return false;
    const natRatio = img.naturalWidth / img.naturalHeight;
    const boxRatio = rect.width / rect.height;
    let drawW = rect.width;
    let drawH = rect.height;
    if (natRatio > boxRatio) {
      drawH = rect.width / natRatio;
    } else {
      drawW = rect.height * natRatio;
    }
    // object-position: center bottom
    const drawLeft = rect.left + (rect.width - drawW) / 2;
    const drawTop = rect.bottom - drawH;
    const u = (clientX - drawLeft) / drawW;
    const v = (clientY - drawTop) / drawH;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
    const px = Math.min(map.w - 1, Math.max(0, Math.floor(u * map.w)));
    const py = Math.min(map.h - 1, Math.max(0, Math.floor(v * map.h)));
    // Check a small 3x3 neighborhood so thin fingers/edges still feel crisp & forgiving
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = px + dx;
        const ny = py + dy;
        if (nx >= 0 && nx < map.w && ny >= 0 && ny < map.h) {
          if (map.data[(ny * map.w + nx) * 4 + 3] > 24) return true;
        }
      }
    }
    return false;
  }

  function resolveHitCharId(clientX, clientY, fallbackId) {
    const stack = document.elementsFromPoint ? document.elementsFromPoint(clientX, clientY) : [];
    // 1. Direct click on a character's nameplate ALWAYS wins!
    for (const el of stack) {
      if (el.classList && el.classList.contains('puppet-nameplate')) {
        const host = el.closest('.stage-char');
        if (host?.dataset?.id) return host.dataset.id;
      }
    }
    // 2. Gather unique stacked .stage-char elements in exact visual front-to-back order
    const seen = new Set();
    const candidates = [];
    for (const el of stack) {
      const host = el.classList && el.classList.contains('stage-char') ? el : el.closest?.('.stage-char');
      if (host?.dataset?.id && !seen.has(host.dataset.id)) {
        seen.add(host.dataset.id);
        candidates.push(host);
      }
    }
    // 3. First candidate with an actual opaque painted pixel under the cursor wins!
    for (const host of candidates) {
      if (isOpaqueAtPoint(host, clientX, clientY)) {
        return host.dataset.id;
      }
    }
    // 4. Fallback: closest character body center among stacked candidates
    let bestId = fallbackId;
    let bestDist = Infinity;
    for (const host of candidates) {
      const r = host.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height * 0.56;
      const d = Math.hypot(clientX - cx, clientY - cy);
      if (d < bestDist) {
        bestDist = d;
        bestId = host.dataset.id;
      }
    }
    return bestId;
  }

  function attachCharInteractions(wrapper, id, inInterior) {
    let dragging = false, moved = false, startX = 0, startY = 0;
    let activeId = id;
    let activeWrapper = wrapper;

    wrapper.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      activeId = resolveHitCharId(e.clientX, e.clientY, id);
      const targetEntry = charDomMap.get(activeId);
      activeWrapper = targetEntry ? (inInterior ? targetEntry.intEl : targetEntry.panoEl) : wrapper;
      dragging = true; moved = false; startX = e.clientX; startY = e.clientY;
      wrapper.setPointerCapture(e.pointerId);
    });
    wrapper.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 6) {
        moved = true;
        activeWrapper.classList.add('is-dragging');
      }
      if (!moved || inInterior) return;
      const rect = stageViewport.getBoundingClientRect();
      const dist = districts[activeDistrict] || districts[0];
      const prof = getSceneScaleProfile(dist?.id || 'gingerbread', false, dist?.name || '');
      const rawViewX = ((e.clientX - rect.left) / rect.width) * 100;
      const rawY = ((e.clientY - rect.top) / rect.height) * 100;
      const clamped = clampPointToProfile(rawViewX, rawY, prof, { maxYCap: getEffectiveMaxYCap() });
      const worldX = activeDistrict * 100 + clamped.x;
      activeWrapper.style.left = `${(worldX / Math.max(1, districts.length)).toFixed(3)}%`;
      activeWrapper.style.top = `${clamped.y}%`;
      const entry = charDomMap.get(activeId);
      const puppet = activeWrapper.querySelector('.puppet-root');
      if (entry && puppet && typeof puppet.setBodyHeightPx === 'function') {
        puppet.setBodyHeightPx(getCalibratedBodyHeightPx(entry.char, clamped.y, {
          sceneId: dist?.id || 'gingerbread',
          sceneName: dist?.name || '',
          interiorFlag: false,
        }));
      }
    });
    wrapper.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      activeWrapper.classList.remove('is-dragging');
      if (moved && !inInterior) {
        const rect = stageViewport.getBoundingClientRect();
        const dist = districts[activeDistrict] || districts[0];
        const prof = getSceneScaleProfile(dist?.id || 'gingerbread', false, dist?.name || '');
        const rawViewX = ((e.clientX - rect.left) / rect.width) * 100;
        const rawY = ((e.clientY - rect.top) / rect.height) * 100;
        const clamped = clampPointToProfile(rawViewX, rawY, prof, { maxYCap: getEffectiveMaxYCap() });
        const x = +(activeDistrict * 100 + clamped.x).toFixed(2);
        const y = clamped.y;
        const entry = charDomMap.get(activeId);
        if (entry) {
          entry.manuallyPlaced = true;
          entry.overridePos = null;
          entry.overrideZone = null;
          entry.char.x = x;
          entry.char.y = y;
          positionCharNodes(entry);
          scheduleNameplateDecollision();
        }
        fetch(`/api/characters/${encodeURIComponent(activeId)}?village=${encodeURIComponent(villageSlug)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ x, y, village: villageSlug }),
        }).catch(() => {});
      } else {
        openSpotlight(activeId, 'poses');
      }
    });
  }

  function showSpeechBubble(parentEl, text, ms = 3600) {
    if (!parentEl) return;
    const existing = parentEl.querySelector('.puppet-speech');
    if (existing) existing.remove();
    const bubble = document.createElement('div');
    bubble.className = 'puppet-speech';
    bubble.textContent = text;
    parentEl.appendChild(bubble);
    setTimeout(() => bubble.remove(), ms);
  }

  function getStageViewportCoords(entry) {
    const pos = getVisiblePos(entry);
    if (isInterior) {
      if (entry?.interiorSlot) {
        return {
          vx: Number(entry.interiorSlot.x) + Number(entry.danceOffset?.dx || 0),
          vy: Number(entry.interiorSlot.y) + Number(entry.danceOffset?.dy || 0),
        };
      }
      const localX = ((pos.x % 100) + 100) % 100;
      const ix = 16 + (localX / 100) * 68;
      const iy = 78 + (((pos.y - 65) / 30) * 10);
      return { vx: ix, vy: iy };
    }
    return { vx: worldXToViewportPercent(pos.x), vy: pos.y };
  }

  function placeTemporarilyInDistrict(entry, distIdx, preferredLocalX = 72, durationMs = 3800) {
    if (!entry) return;
    if (!entry._savedBeforeTempMove) {
      entry._savedBeforeTempMove = {
        overridePos: entry.overridePos ? { ...entry.overridePos } : null,
        overrideZone: entry.overrideZone ? { ...entry.overrideZone } : null,
      };
    }
    if (entry._tempMoveRevertTimer) {
      clearTimeout(entry._tempMoveRevertTimer);
      entry._tempMoveRevertTimer = null;
    }
    const dist = districts[distIdx] || districts[0];
    const prof = getSceneScaleProfile(dist?.id || 'gingerbread', false, dist?.name || '');
    const clamped = clampPointToProfile(preferredLocalX, Number(entry?.char?.y) || 78, prof, { maxYCap: getEffectiveMaxYCap() });
    const x = +(distIdx * 100 + clamped.x).toFixed(2);
    entry.overridePos = { x, y: clamped.y };
    entry.overrideZone = {
      xMin: distIdx * 100 + (prof.walkXMin || 10),
      xMax: distIdx * 100 + (prof.walkXMax || 90),
      yMin: prof.walkYMin || 72,
      yMax: Math.min(prof.walkYMax || 88, getEffectiveMaxYCap()),
    };
    positionCharNodes(entry, { instant: true });
    entry._tempMoveRevertTimer = setTimeout(() => {
      entry._tempMoveRevertTimer = null;
      const saved = entry._savedBeforeTempMove;
      entry._savedBeforeTempMove = null;
      if (saved) {
        entry.overridePos = saved.overridePos;
        entry.overrideZone = saved.overrideZone;
        positionCharNodes(entry, { instant: true });
      }
    }, durationMs);
  }

  const DANCE_CLASSES = ['act-dance', 'dance-jig', 'dance-twostep', 'dance-boogie', 'dance-twirl', 'dance-zoomies'];
  const DANCE_SHADOW_DUR = {
    'dance-jig': '0.48s',
    'dance-twostep': '0.68s',
    'dance-boogie': '0.60s',
    'dance-twirl': '0.69s',
    'dance-zoomies': '0.42s',
    'act-dance': '0.60s',
  };
  let danceRoundCounter = 0;
  let partyLightsTimer = null;

  function activatePartyDanceLights(durationMs = 8200) {
    if (!stageViewport) return;
    stageViewport.classList.add('is-party-dancing');
    if (partyLightsTimer) clearTimeout(partyLightsTimer);
    partyLightsTimer = setTimeout(() => {
      partyLightsTimer = null;
      stageViewport.classList.remove('is-party-dancing');
    }, durationMs);
  }

  function pickDanceStyle(char, orderIdx = 0) {
    if (char?.subjectType === 'pet') return 'dance-zoomies';
    const activeSceneId = isInterior ? (activeInterior?.id || '') : (districts[activeDistrict]?.id || '');
    const activeSceneName = isInterior ? (activeInterior?.name || '') : (districts[activeDistrict]?.name || '');
    const hint = `${activeSceneId} ${activeSceneName}`.toLowerCase();

    let pool = ['dance-boogie', 'dance-twirl', 'dance-jig', 'dance-twostep'];
    if (hint.includes('pub') || hint.includes('tavern') || hint.includes('chalet')) {
      pool = ['dance-jig', 'dance-twirl', 'dance-jig', 'dance-boogie'];
    } else if (hint.includes('nashville') || hint.includes('opry')) {
      pool = ['dance-twostep', 'dance-boogie', 'dance-twirl', 'dance-twostep'];
    }

    let hash = orderIdx + danceRoundCounter;
    const src = String(char?.id || char?.name || '');
    for (let i = 0; i < src.length; i++) hash = (hash * 31 + src.charCodeAt(i)) >>> 0;
    return pool[hash % pool.length];
  }

  function clearDanceVisualState(entry) {
    if (!entry) return;
    entry.isDancing = false;
    entry.danceOffset = null;
    for (const host of [entry.panoEl, entry.intEl]) {
      if (!host) continue;
      host.classList.remove('is-dance-stepping');
      const root = host.querySelector('.puppet-root');
      if (root) {
        root.classList.remove('is-dancing');
        root.style.removeProperty('--dance-shadow-dur');
        root.style.removeProperty('--dance-delay');
      }
      const rig = host.querySelector('.puppet-rig');
      if (rig) rig.classList.remove(...DANCE_CLASSES);
      const wrap = host.querySelector('.puppet-ai-wrap');
      if (wrap) wrap.classList.remove('is-flipped');
    }
  }

  function triggerCharacterAction(id, action, text, targetId, opts = {}) {
    const entry = charDomMap.get(id);
    if (!entry) return;
    if (!opts.fromAutoDirector) {
      noteLiveFamilyActivity(`action:${action || 'play'}`);
    }

    if (action === 'spotlight') return openSpotlight(id, 'poses');
    if (action === 'spotlight-reel') {
      const reel = (entry.char.socialReels && entry.char.socialReels[0]) || null;
      if (reel && reel.url) return openPremiereVideo(entry.char, reel.url, `${reel.emoji || '📱'} ${reel.vibeName || '9:16 Holiday Reel'}`);
      return openSpotlight(id, 'video');
    }
    if (action === 'spotlight-video') {
      const vidUrl = entry.char.talkingVideoUrl || entry.char.livingVideoUrl || (entry.char.socialReels && entry.char.socialReels[0]?.url);
      if (vidUrl) return openPremiereVideo(entry.char, vidUrl);
      return openSpotlight(id, 'video');
    }
    if (action === 'spotlight-3d') return openSpotlight(id, '3d');

    entry.animTimers.forEach((t) => clearTimeout(t));
    entry.animTimers = [];
    if (entry.isDancing || entry.danceOffset) {
      clearDanceVisualState(entry);
      positionCharNodes(entry, { instant: true });
    }

    const pos = getVisiblePos(entry);
    const distIdx = districtIndexForX(pos.x);
    if (followFamily && !isInterior && distIdx !== activeDistrict && !opts.fromAutoDirector && action !== 'snowball' && !opts.partyMode) {
      goToDistrict(distIdx, { quiet: true, fromSync: true });
    }

    const roots = [entry.panoEl.querySelector('.puppet-root'), entry.intEl.querySelector('.puppet-root')].filter(Boolean);
    const rigs = [entry.panoEl.querySelector('.puppet-rig'), entry.intEl.querySelector('.puppet-rig')].filter(Boolean);
    const wraps = [entry.panoEl.querySelector('.puppet-ai-wrap'), entry.intEl.querySelector('.puppet-ai-wrap')].filter(Boolean);

    if (action === 'say' && text) {
      roots.forEach((r) => showSpeechBubble(r, text, 4200));
      window.HolidayAudio.playGiggleChime();
      recordSyncEvent('character:say', { id, name: entry.char.name, text });
    }

    if (action === 'snowball') {
      const hasExplicitTarget = Boolean(targetId && targetId !== 'random');
      let targetEntry = targetId && targetId !== 'frosty' ? charDomMap.get(targetId) : null;

      // CRITICAL: NEVER silently substitute a random bystander when an explicit targetId could not be resolved!
      if (hasExplicitTarget && targetId !== 'frosty' && !targetEntry) {
        const fallbackTarget = { id: targetId, name: opts.targetName || 'Family Member' };
        if (window.SnowballArena) {
          window.SnowballArena.show({
            actor: entry.char,
            target: fallbackTarget,
            perspective: 'cameo',
            delivery: opts.delivery || {},
          });
        } else {
          showBanner(`❄️ ${entry.char.name} tossed a snowball at ${fallbackTarget.name}!`, 2600);
        }
        recordSyncEvent('snowball', {
          fromId: id,
          fromName: entry.char.name,
          targetId,
          targetName: fallbackTarget.name,
          unresolvedTargetCameo: true,
        });
        return;
      }

      if (!hasExplicitTarget && !targetEntry) {
        const others = [...charDomMap.values()].filter((e) => e.char.id !== id);
        if (others.length) targetEntry = others[Math.floor(Math.random() * others.length)];
      }

      const targetObjForCameo =
        targetEntry ? targetEntry.char : targetId === 'frosty' ? { id: 'frosty', name: 'Frosty' } : null;

      if (isInterior) {
        // Check if this interior actually hosts both characters (e.g. shared room) — never hijack someone out of a different interior!
        const parentDistIdx = Number.isFinite(Number(returnDistrictIdx)) ? Number(returnDistrictIdx) : activeDistrict;
        const throwerDist = districtIndexForX(getVisiblePos(entry).x);
        const targetDist = targetEntry ? districtIndexForX(getVisiblePos(targetEntry).x) : throwerDist;
        const bothInRoomArea = throwerDist === parentDistIdx && (!targetEntry || targetDist === parentDistIdx);
        if (!bothInRoomArea && targetObjForCameo && window.SnowballArena) {
          window.SnowballArena.show({
            actor: entry.char,
            target: targetObjForCameo,
            perspective: 'cameo',
            delivery: opts.delivery || {},
          });
          recordSyncEvent('snowball', {
            fromId: id,
            fromName: entry.char.name,
            targetId: targetObjForCameo.id,
            targetName: targetObjForCameo.name,
            interiorCameo: true,
          });
          return;
        }
      } else {
        const throwerDist = districtIndexForX(getVisiblePos(entry).x);
        const targetDist = targetEntry ? districtIndexForX(getVisiblePos(targetEntry).x) : throwerDist;
        const throwerOnScreen = throwerDist === activeDistrict;
        const targetOnScreen = targetEntry ? targetDist === activeDistrict : throwerOnScreen;

        if (!throwerOnScreen && !targetOnScreen) {
          if (followFamily) {
            goToDistrict(throwerDist, { quiet: true, fromSync: true });
          } else {
            // Follow Family is OFF: never hijack the viewer's district AND never degrade to a plain banner!
            const targetLabel = targetEntry ? targetEntry.char.name : 'Frosty';
            if (targetObjForCameo && window.SnowballArena) {
              window.SnowballArena.show({
                actor: entry.char,
                target: targetObjForCameo,
                perspective: 'cameo',
                delivery: opts.delivery || {},
              });
            } else {
              showBanner(`❄️ ${entry.char.name} tossed a snowball at ${targetLabel}!`, 2600);
            }
            recordSyncEvent('snowball', {
              fromId: id,
              fromName: entry.char.name,
              targetId: targetEntry?.char?.id || targetId || '',
              targetName: targetLabel,
              offscreenCameo: true,
            });
            return;
          }
        }

        // Temporarily bring an off-screen participant onto the active lane for cross-district throws (auto-reverts after 3.8s!)
        const curThrowerPos = getVisiblePos(entry);
        const curTargetPos = targetEntry ? getVisiblePos(targetEntry) : null;
        if (districtIndexForX(curThrowerPos.x) !== activeDistrict) {
          const targetLocal = curTargetPos ? ((curTargetPos.x % 100) + 100) % 100 : 72;
          placeTemporarilyInDistrict(entry, activeDistrict, targetLocal > 50 ? 24 : 76, 3800);
        }
        if (targetEntry && districtIndexForX(getVisiblePos(targetEntry).x) !== activeDistrict) {
          const throwerLocal = ((getVisiblePos(entry).x % 100) + 100) % 100;
          placeTemporarilyInDistrict(targetEntry, activeDistrict, throwerLocal > 50 ? 24 : 76, 3800);
        }
      }

      const fromCoords = getStageViewportCoords(entry);
      const targetCoords = targetEntry ? getStageViewportCoords(targetEntry) : null;
      const targetVx = targetCoords
        ? targetCoords.vx
        : targetId === 'frosty'
          ? 89
          : fromCoords.vx > 50 ? 22 : 78;
      const targetY = targetCoords ? targetCoords.vy : 74;

      recordSyncEvent('snowball', {
        fromId: id,
        fromName: entry.char.name,
        targetId: targetEntry?.char?.id || targetId || '',
        targetName: targetEntry?.char?.name || (targetId === 'frosty' ? 'Frosty' : ''),
        districtIndex: activeDistrict,
      });

      launchSnowball(fromCoords.vx, fromCoords.vy, targetVx, targetY, () => {
        // Playful target reaction on snowball hit!!
        if (targetEntry) {
          const tRoots = [targetEntry.panoEl.querySelector('.puppet-root'), targetEntry.intEl.querySelector('.puppet-root')].filter(Boolean);
          const hitLines = targetEntry.char.subjectType === 'pet'
            ? ['WOOF! Snowball! 🐾', 'BARK! Got me! ❄️']
            : ['Hey!! Got me! ❄️', 'Snowball war!! 😆', 'Brrr! Nice shot! ⛄'];
          const line = hitLines[Math.floor(Math.random() * hitLines.length)];
          tRoots.forEach((r) => showSpeechBubble(r, line, 2400));
          recordSyncEvent('snowball:impact', {
            fromId: id,
            targetId: targetEntry.char.id,
            targetName: targetEntry.char.name,
            line,
          });
        } else if (targetId === 'frosty') {
          const frosty = document.getElementById('frosty-npc');
          if (frosty) showSpeechBubble(frosty, 'Hey! Watch the top hat! 🎩❄️', 2500);
        }
      });

      roots.forEach((r) => {
        if (r.setPose) r.setPose('snowball');
        showSpeechBubble(r, targetEntry ? `❄️ Take that, ${targetEntry.char.name}!` : '❄️ Snowball!', 1800);
      });
    } else if (action === 'wave') {
      roots.forEach((r) => r.setPose && r.setPose('wave'));
      window.HolidayAudio.playGiggleChime();
      recordSyncEvent('character:wave', { id, name: entry.char.name });
    } else if (action === 'dance') {
      const partyMode = Boolean(opts.partyMode);
      const staggerMs = Math.max(0, Math.min(480, Number(opts.staggerMs) || 0));
      const orderIdx = Number(opts.orderIdx) || 0;
      const danceStyle = opts.styleOverride || pickDanceStyle(entry.char, orderIdx);
      const shadowDur = DANCE_SHADOW_DUR[danceStyle] || '0.60s';
      const durationMs = Number(opts.durationMs) || (partyMode ? 7800 : 5400);
      const beatMs = danceStyle === 'dance-zoomies' ? 440 : danceStyle === 'dance-jig' ? 500 : 600;
      const phaseDir = orderIdx % 2 === 0 ? 1 : -1;

      entry.isDancing = true;
      entry.danceOffset = { dx: 0, dy: 0 };

      const startDance = () => {
        const cur = charDomMap.get(id);
        if (!cur || !cur.isDancing) return;
        const danceCoords = getStageViewportCoords(cur);
        spawnMusicalNotes(danceCoords.vx, danceCoords.vy - 18, partyMode ? 5 : 8);
        spawnSparkleBurst(danceCoords.vx, danceCoords.vy - 10, partyMode ? 10 : 16, ['#ffe291', '#fff7e8', '#80d8ff', '#a8f0c6']);

        cur.panoEl.classList.add('is-dance-stepping');
        cur.intEl.classList.add('is-dance-stepping');
        roots.forEach((root) => {
          root.classList.add('is-dancing');
          root.style.setProperty('--dance-shadow-dur', shadowDur);
          root.style.setProperty('--dance-delay', `${staggerMs % 180}ms`);
          if (root.setPose) root.setPose('dance');
        });
        rigs.forEach((rig) => {
          rig.classList.remove('is-idle', 'is-walking', 'act-wave', 'act-jump', 'act-spin', 'act-snowball', ...DANCE_CLASSES);
          void rig.offsetWidth;
          rig.classList.add('act-dance', danceStyle);
        });

        // Beat-synced pose changes, left/right facing turns, clamped footwork glides & celebratory snow/sparkle puffs!
        const poseSeq = danceStyle === 'dance-zoomies'
          ? ['dance', 'wave', 'dance', 'dance', 'wave', 'dance']
          : ['dance', 'wave', 'dance', 'idle', 'dance', 'wave', 'dance'];
        const stepOffsets = [
          { dx: 1.9 * phaseDir, dy: -0.45 },
          { dx: -1.6 * phaseDir, dy: 0.45 },
          { dx: 2.2 * phaseDir, dy: 0.25 },
          { dx: -2.0 * phaseDir, dy: -0.4 },
          { dx: 1.3 * phaseDir, dy: 0.35 },
          { dx: 0, dy: 0 },
        ];
        const totalBeats = Math.max(4, Math.floor((durationMs - 550) / beatMs));
        for (let b = 1; b <= totalBeats; b++) {
          cur.animTimers.push(
            setTimeout(() => {
              const live = charDomMap.get(id);
              if (!live || !live.isDancing) return;
              const nextPose = poseSeq[b % poseSeq.length];
              roots.forEach((r) => r.setPose && r.setPose(nextPose));

              // Flip facing on alternate musical phrases (skip for twirl which already spins 360deg!)
              if (danceStyle !== 'dance-twirl' && b % 2 === 1) {
                wraps.forEach((w) => w.classList.toggle('is-flipped'));
              }

              // Subtle floor footwork step (automatically clamped inside walkable ground & away from obstacles!)
              if (b % 2 === 0) {
                const step = stepOffsets[Math.floor(b / 2 - 1) % stepOffsets.length];
                live.danceOffset = { dx: step.dx, dy: step.dy };
                positionCharNodes(live);
              }

              // Periodic floor sparkle puffs & rising music notes
              if (b % 3 === 0) {
                const c = getStageViewportCoords(live);
                spawnSparkleBurst(c.vx, c.vy - 2, 6, ['#ffffff', '#ffe799', '#d8f1ff']);
                if (!partyMode || b % 6 === 0) spawnMusicalNotes(c.vx, c.vy - 18, 3);
              }
            }, b * beatMs)
          );
        }

        // Smooth finale settle back to home spot
        cur.animTimers.push(
          setTimeout(() => {
            const live = charDomMap.get(id);
            if (!live) return;
            live.danceOffset = { dx: 0, dy: 0 };
            positionCharNodes(live);
          }, Math.max(beatMs, durationMs - 460))
        );

        cur.animTimers.push(
          setTimeout(() => {
            const live = charDomMap.get(id);
            if (!live) return;
            clearDanceVisualState(live);
            rigs.forEach((rig) => rig.classList.add('is-idle'));
            roots.forEach((r) => r.setPose && r.setPose('idle'));
            positionCharNodes(live);
          }, durationMs)
        );
      };

      if (staggerMs > 0) {
        entry.animTimers.push(setTimeout(startDance, staggerMs));
      } else {
        startDance();
      }

      if (!partyMode) {
        danceRoundCounter++;
      }
      recordSyncEvent('character:dance', { id, name: entry.char.name, style: danceStyle, partyMode });
      return;
    }

    const animMap = { wave: 'act-wave', jump: 'act-jump', spin: 'act-spin', snowball: 'act-snowball' };
    const cls = animMap[action];
    if (cls) {
      const fxCoords = getStageViewportCoords(entry);
      rigs.forEach((rig) => {
        rig.classList.remove('is-idle', 'is-walking', 'act-wave', 'act-jump', 'act-spin', 'act-snowball', ...DANCE_CLASSES);
        void rig.offsetWidth;
        rig.classList.add(cls);
      });
      spawnSparkleBurst(fxCoords.vx, fxCoords.vy - 12, 16);
      entry.animTimers.push(
        setTimeout(() => {
          rigs.forEach((rig) => { rig.classList.remove(cls); rig.classList.add('is-idle'); });
          roots.forEach((r) => r.setPose && r.setPose('idle'));
        }, 2200)
      );
    }
  }

  // =========================================================================
  // 4. Santa Gift Drop, Opry Jam, CBS 1964 Premiere & AI Group Movie Poster!
  // =========================================================================
  function triggerSantaFlyby() {
    santaSleighEl.classList.remove('is-flying');
    void santaSleighEl.offsetWidth;
    santaSleighEl.classList.add('is-flying');
    window.HolidayAudio.playSleighBells(0, 2.2);
    recordSyncEvent('santa:flyby', {});
    let step = 0;
    const trail = setInterval(() => {
      step++;
      spawnSparkleBurst(100 - step * 9, 10 + Math.sin(step * 0.7) * 4, 8);
      if (step >= 11) clearInterval(trail);
    }, 520);
  }

  let giftDropDeck = [];
  function pickSantaGiftDropLine(lineSeed = null) {
    const chars = appState?.characters || [];
    const people = chars.filter((c) => c.subjectType !== 'pet');
    const pets = chars.filter((c) => c.subjectType === 'pet');
    const seedNum = Number.isFinite(Number(lineSeed)) ? Math.abs(Math.floor(Number(lineSeed))) : null;
    const guest = people.length
      ? people[seedNum !== null ? seedNum % people.length : Math.floor(Math.random() * people.length)].name
      : 'y’all';
    const pet = pets.length
      ? pets[seedNum !== null ? seedNum % pets.length : Math.floor(Math.random() * pets.length)].name
      : 'the pups';
    const party = appState?.partyTitle || 'Holiday World';
    const templates = [
      () => `Ho Ho Ho! Incoming presents for ${party} — watch your heads down there, ${guest}!`,
      () => `Special North Pole airmail! Somebody tell ${pet} those glowing boxes are NOT chew toys!`,
      () => `Ho Ho Ho! Rudolph just tried Nashville hot chicken and went supersonic — catch those gifts, y’all!`,
      () => `Santa’s judging the ugly sweaters from twenty thousand feet — honestly, ${guest}, ten out of ten!`,
      () => `Ho Ho Ho! Dasher accidentally bumped the gift chute over Gingerbread Lane — finders keepers!`,
      () => `Express delivery straight from Hoboken to the North Pole! Tap those presents before ${pet} steals the ribbons!`,
      () => `Ho Ho Ho! Put down the eggnog and grab a glowing gift — Santa’s feeling extra generous tonight!`,
      () => `Breaking sleigh news! Blitzen tried to eat the gingerbread roof, so I’m dropping extra presents as a peace offering!`,
      () => `Ho Ho Ho! Hey ${guest}, the elves wrapped these twice because somebody’s been peeking under the tree!`,
      () => `Watch out below, ${party}! Santa’s dropping mystery treats — and yes, extra biscuits for ${pet}!`,
      () => `Ho Ho Ho! If anybody catches a fruitcake, don’t blame Santa — blame Frosty!`,
      () => `Special Nashville Opry gift drop! Tap a box in the snow to see what mischief the elves packed tonight!`,
      () => `Ho Ho Ho! Comet just double-parked the sleigh on the chimney — quick, grab the presents while we’re hovering!`,
      () => `Merry Christmas, ${guest}! I checked the Nice List twice, squinted real hard, and dropped you a bonus gift anyway!`,
      () => `Ho Ho Ho! Somebody ask ${pet} who’s a good dog — because Santa just dropped extra holiday magic in the snow!`,
      () => `Heads up, Gingerbread Lane! I’ve got a sleigh full of surprises and zero patience for boring Christmas parties!`,
      () => `Ho Ho Ho! The elves bet me ten candy canes that ${guest} can’t tap all five glowing presents in time!`,
      () => `Incoming joy bomb for ${party}! Don’t just stare at the screen — tap those gifts or hit Santa Live and chat with me!`,
    ];
    if (seedNum !== null) {
      return templates[seedNum % templates.length]();
    }
    if (!giftDropDeck.length) {
      giftDropDeck = templates.map((_, idx) => idx);
      for (let i = giftDropDeck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [giftDropDeck[i], giftDropDeck[j]] = [giftDropDeck[j], giftDropDeck[i]];
      }
    }
    const idx = giftDropDeck.pop();
    return templates[idx]();
  }

  function triggerGiftDrop(payload = {}) {
    if (!payload?.fromAutoDirector) {
      noteLiveFamilyActivity('gift-drop');
    }
    triggerSantaFlyby();
    const dropLine = pickSantaGiftDropLine(payload?.lineSeed ?? null);
    window.HolidayAudio.playAnnouncement(dropLine, {
      allowWhenMusicOff: true,
      localOnly: Boolean(payload?.localOnly),
      fallbackFn: () => window.HolidayAudio.playSantaHoHoHo(),
    });
    showBanner(`🎅 ${dropLine}`, 5200);
    recordSyncEvent('gift-drop', { seed: payload?.seed ?? null, line: dropLine });

    const surprises = [
      { msg: '🍪 Giant Gingerbread Cookie Delivery!', fx: () => window.HolidayAudio.playArrival() },
      { msg: '🎸 Surprise Nashville Encore — Everybody Jam!', fx: () => fireStageEvent('opry-jam', triggerOpryJam) },
      { msg: '🦴 Extra Christmas Dog Treats for the Pups! 🐾', fx: () => window.HolidayAudio.playGiggleChime() },
      { msg: '❄️ Magical Snowball Flurry!', fx: () => fireStageEvent('snowball-fight', triggerSnowballFight) },
      { msg: '⭐ Golden North Pole Star Wishes!', fx: () => window.HolidayAudio.playTreeSparkle() },
    ];

    const baseSeed = Number.isFinite(Number(payload?.seed)) ? Number(payload.seed) : Math.floor(Math.random() * 10000);
    const seededFrac = (k) => {
      const x = Math.sin(baseSeed * 12.9898 + k * 78.233) * 43758.5453;
      return x - Math.floor(x);
    };

    giftDropLayer.innerHTML = '';
    for (let i = 0; i < 5; i++) {
      setTimeout(() => {
        const g = document.createElement('button');
        g.type = 'button';
        g.className = 'dropped-gift';
        const gx = 16 + i * 17 + (seededFrac(i * 2 + 1) - 0.5) * 6;
        const gy = 74 + seededFrac(i * 2 + 2) * 14;
        g.style.left = `${gx}%`;
        g.style.top = `${gy}%`;
        g.textContent = '🎁';
        g.onclick = () => {
          noteLiveFamilyActivity('gift-opened');
          const s = surprises[Math.floor(Math.random() * surprises.length)];
          window.HolidayAudio.playGiftOpen();
          spawnSparkleBurst(gx, gy, 32, ['#ffe291', '#ff6961', '#77dd77', '#ffffff']);
          showBanner(s.msg, 3400);
          s.fx();
          g.remove();
        };
        giftDropLayer.appendChild(g);
        setTimeout(() => g.remove(), 22000);
      }, 900 + i * 750);
    }
  }

  function triggerOpryJam(payload = {}) {
    noteLiveFamilyActivity('dance-party');
    const districtHint = isInterior && activeInterior
      ? `${activeInterior.id || ''} ${activeInterior.name || ''} ${districts[returnDistrictIdx]?.id || ''} ${districts[returnDistrictIdx]?.name || ''}`
      : `${districts[activeDistrict]?.id || ''} ${districts[activeDistrict]?.name || ''}`;
    const resolvedStyle = window.HolidayAudio.resolveDancePartyStyle(
      payload?.danceStyle || (payload?.stayInPlace ? 'auto' : 'honky-tonk'),
      { districtHint }
    );
    const isIrishStyle = resolvedStyle === 'irish-ceili';
    const stayInCurrentScene = Boolean(payload?.stayInPlace) || isIrishStyle;
    const opryIdx = districts.findIndex((d) => d.id === 'nashville');
    const targetIdx = opryIdx >= 0 ? opryIdx : Math.min(1, Math.max(0, districts.length - 1));
    if (!stayInCurrentScene) {
      if (followFamily) {
        if (isInterior || activeDistrict !== targetIdx) {
          goToDistrict(targetIdx, { quiet: true, fromSync: true });
        }
        if (!isInterior) gatherCastToDistrict(targetIdx, { force: true });
        showBanner('🤠 HONKY-TONK SLEIGH STOMP at the North Pole Opry! 🎸✨', 4800);
      } else {
        showBanner('🤠 Honky-Tonk Sleigh Stomp live at North Pole Opry! (Tap Follow Family to join)', 4200);
      }
    } else if (isIrishStyle) {
      showBanner('☘️ IRISH CÉILÍ DANCE PARTY! Everybody up on the floor! 🎻✨', 4800);
    } else {
      showBanner('🤠 HONKY-TONK SLEIGH STOMP! Everybody dance! 🎸✨', 4800);
    }
    danceRoundCounter++;
    activatePartyDanceLights(8300);
    window.HolidayAudio.playDancePartyTrack(resolvedStyle, { districtHint });
    spawnMusicalNotes(30, 50, 10);
    spawnMusicalNotes(72, 50, 12);
    spawnSparkleBurst(
      50,
      52,
      34,
      isIrishStyle ? ['#ffe291', '#77dd77', '#a8f0c6', '#fff8e8'] : ['#ffe291', '#ff7b7b', '#8cf0b4', '#fff8e8']
    );
    recordSyncEvent(isIrishStyle ? 'dance-party' : 'opry-jam', {
      districtIndex: activeDistrict,
      followed: followFamily,
      stayInPlace: stayInCurrentScene,
      danceStyle: resolvedStyle,
    });
    const allEntries = [...charDomMap.values()];
    allEntries.forEach((entry, idx) => {
      const forcedStyle =
        entry.char?.subjectType === 'pet'
          ? 'dance-zoomies'
          : isIrishStyle
            ? idx % 3 === 0 ? 'dance-twirl' : 'dance-jig'
            : idx % 3 === 0 ? 'dance-boogie' : 'dance-twostep';
      triggerCharacterAction(entry.char.id, 'dance', null, null, {
        partyMode: true,
        orderIdx: idx,
        staggerMs: (idx % 6) * 75,
        durationMs: 7800,
        styleOverride: forcedStyle,
      });
    });
  }

  function triggerSnowballFight() {
    noteLiveFamilyActivity('snowball-fight');
    showBanner('❄️ SNOWBALL SHOWDOWN ACROSS NORTH POLE NASHVILLE! ❄️', 3800);
    recordSyncEvent('snowball-fight', { districtIndex: activeDistrict });
    const all = [...charDomMap.values()];
    if (!all.length) {
      for (let i = 0; i < 6; i++) {
        setTimeout(() => launchSnowball(15 + Math.random() * 70, 82, 15 + Math.random() * 70, 68), i * 180);
      }
      return;
    }
    all.forEach((entry, idx) => setTimeout(() => triggerCharacterAction(entry.char.id, 'snowball'), idx * 220));
  }

  function triggerTreeSparkle(opts = {}) {
    if (!opts?.fromAutoDirector) {
      noteLiveFamilyActivity('tree-sparkle');
    }
    window.HolidayAudio.playTreeSparkle();
    spawnSparkleBurst(78, 44, 34, ['#ffe291', '#ff6961', '#77dd77', '#80d8ff', '#fff7e8']);
    showBanner('🎄 The Gingerbread Lane Tree is twinkling! ✨', 2800);
  }

  // Dramatic Holiday Special Video Premiere on TV (supports both 16:9 TV & 9:16 Vertical Reels!)
  function openPremiereVideo(char, customUrl = null, customBadge = null) {
    const vidUrl = customUrl || char.talkingVideoUrl || char.livingVideoUrl;
    if (!vidUrl) return;
    if (premiereCloseTimer) clearTimeout(premiereCloseTimer);

    document.getElementById('premiere-badge').textContent =
      customBadge ||
      (char.subjectType === 'pet' ? '🐾 Special Guest Bark Premiere 🐾' : '★ Holiday Special Premiere ★');
    document.getElementById('premiere-title').textContent = `${char.name} Live from North Pole Nashville!`;
    const frame = document.getElementById('premiere-frame');
    frame.innerHTML = '';

    const vid = document.createElement('video');
    vid.src = vidUrl;
    vid.autoplay = true;
    vid.controls = true;
    vid.playsInline = true;
    vid.loop = true;
    vid.style.cssText = 'max-height: 62vh; width: 100%; object-fit: contain; background: #090e1a;';
    frame.appendChild(vid);

    const dl = document.getElementById('premiere-download');
    dl.href = vidUrl;
    dl.style.display = 'inline-flex';
    dl.textContent = '⬇️ Download Video';
    const animBtn = document.getElementById('premiere-animate-btn');
    if (animBtn) animBtn.style.display = 'none';
    const pStat = document.getElementById('premiere-status');
    if (pStat) pStat.textContent = '';

    window.HolidayAudio.duckMusic(true);
    window.HolidayAudio.playArrival();
    openModal('modal-premiere');

    // Auto-close after 16 seconds when Auto-Director is running so TV stays hands-free
    if (autoDirector) {
      premiereCloseTimer = setTimeout(() => closeModal('modal-premiere'), 16000);
    }
  }

  // Reveal AI Family / Group Scene (or 1080p Family Movie!) on TV!
  let activePosterObj = null;
  function openPosterReveal(poster, { showVideo = false } = {}) {
    if (!poster) return;
    activePosterObj = poster;
    if (premiereCloseTimer) clearTimeout(premiereCloseTimer);
    const frame = document.getElementById('premiere-frame');
    const dl = document.getElementById('premiere-download');
    const animBtn = document.getElementById('premiere-animate-btn');
    const statusEl = document.getElementById('premiere-status');
    if (statusEl) statusEl.textContent = '';

    const playVid = Boolean(showVideo && poster.videoUrl);
    document.getElementById('premiere-badge').textContent = playVid
      ? '🎬 1080p Family Christmas Movie Premiere 🎬'
      : '★ 2K Family & Friends Holiday Scene ★';
    document.getElementById('premiere-title').textContent = `${poster.title} — Starring ${(poster.castNames || []).join(', ')}`;

    if (playVid) {
      frame.innerHTML = '';
      const vid = document.createElement('video');
      vid.src = poster.videoUrl;
      vid.autoplay = true;
      vid.controls = true;
      vid.playsInline = true;
      vid.loop = true;
      frame.appendChild(vid);
      dl.href = poster.videoUrl;
      dl.style.display = 'inline-flex';
      dl.textContent = '⬇️ Download 1080p Family MP4';
      if (animBtn) {
        animBtn.style.display = 'inline-flex';
        animBtn.disabled = false;
        animBtn.textContent = '🖼️ View 2K Still Photo';
        animBtn.onclick = () => openPosterReveal(poster, { showVideo: false });
      }
      window.HolidayAudio.duckMusic(true);
    } else {
      frame.innerHTML = `<img src="${poster.url}" alt="${escapeHtml(poster.title)} Family Holiday Scene" />`;
      dl.href = poster.url;
      dl.style.display = 'inline-flex';
      dl.textContent = '⬇️ Download 2K Photo';
      if (animBtn) {
        animBtn.style.display = 'inline-flex';
        animBtn.disabled = false;
        if (poster.videoUrl) {
          animBtn.textContent = '🎬 Play 1080p Family Movie!';
          animBtn.onclick = () => openPosterReveal(poster, { showVideo: true });
        } else {
          animBtn.textContent = '🎬 Animate Into 1080p Movie (~40s)!';
          animBtn.onclick = async () => {
            animBtn.disabled = true;
            animBtn.textContent = '🎬 Animating Family Movie (~40s)...';
            if (statusEl) statusEl.textContent = '✨ MiniMax H3 Max is animating everyone together in 1080p HD with sound...';
            try {
              const res = await fetch(`/api/village/poster/${encodeURIComponent(poster.id)}/video?village=${encodeURIComponent(villageSlug)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ village: villageSlug }),
              });
              const data = await res.json();
              if (!res.ok) throw new Error(data.error || 'Could not animate Family Movie');
              openPosterReveal(data.poster, { showVideo: true });
            } catch (err) {
              if (statusEl) statusEl.textContent = `⚠️ ${err.message}`;
              animBtn.disabled = false;
              animBtn.textContent = '🎬 Animate Into 1080p Movie (~40s)!';
            }
          };
        }
      }
    }

    window.HolidayAudio.playArrival();
    openModal('modal-premiere');
  }

  let famSelectedIds = new Set();
  function openFamilyStudioModal() {
    const chars = appState?.characters || [];
    if (!chars.length) {
      showBanner('Add at least 1 character first to create a Family Scene!', 3200);
      return;
    }
    const chipsEl = document.getElementById('fam-cast-chips');
    const locEl = document.getElementById('fam-location');
    const statusEl = document.getElementById('fam-status');
    if (statusEl) statusEl.textContent = '';

    // Pre-select up to 6 characters on first open
    if (!famSelectedIds.size) {
      const validIds = new Set(chars.map((c) => c.id));
      for (const c of chars.slice(0, 6)) {
        if (validIds.has(c.id)) famSelectedIds.add(c.id);
      }
    }
    if (locEl) {
      locEl.innerHTML = '';
      districts.forEach((d, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = `${d.emoji || '✨'} ${d.name}`;
        locEl.appendChild(opt);
        for (const room of d.interiors || []) {
          const iOpt = document.createElement('option');
          iOpt.value = `interior:${room.id}`;
          iOpt.textContent = `  └ ${room.emoji || '🚪'} Inside ${room.name}`;
          locEl.appendChild(iOpt);
        }
      });
      const hOpt = document.createElement('option');
      hOpt.value = 'interior';
      hOpt.textContent = '🔥 Cozy Gingerbread Fireside Hearth';
      locEl.appendChild(hOpt);
      const aOpt = document.createElement('option');
      aOpt.value = 'alchemy';
      aOpt.textContent = '🎨 Lakeside Artisan Workshop';
      locEl.appendChild(aOpt);

      if (isInterior && activeInterior) {
        const desiredVal = activeInterior.id === 'gingerbread-hearth' ? 'interior' : `interior:${activeInterior.id}`;
        if ([...locEl.options].some((o) => o.value === desiredVal)) locEl.value = desiredVal;
      } else if (districts[activeDistrict]) {
        locEl.value = String(activeDistrict);
      }
    }

    const renderChips = () => {
      chipsEl.innerHTML = '';
      for (const c of chars) {
        const picked = famSelectedIds.has(c.id);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn-festive ${picked ? 'btn-pine' : 'btn-cream'}`;
        b.style.cssText = 'padding:5px 10px;font-size:12.5px';
        b.textContent = `${picked ? '✓ ' : ''}${c.subjectType === 'pet' ? '🐾 ' : ''}${c.name}`;
        b.onclick = () => {
          if (famSelectedIds.has(c.id)) famSelectedIds.delete(c.id);
          else if (famSelectedIds.size < 26) famSelectedIds.add(c.id);
          renderChips();
        };
        chipsEl.appendChild(b);
      }
    };
    renderChips();

    document.getElementById('btn-fam-all').onclick = () => {
      famSelectedIds = new Set(chars.slice(0, 26).map((c) => c.id));
      renderChips();
    };
    document.getElementById('btn-fam-clear').onclick = () => {
      famSelectedIds.clear();
      renderChips();
    };

    document.querySelectorAll('.fam-preset-btn').forEach((pb) => {
      pb.onclick = () => {
        document.getElementById('fam-scene-prompt').value = pb.dataset.scene || '';
      };
    });

    const createBtn = document.getElementById('btn-fam-create');
    createBtn.disabled = false;
    createBtn.onclick = async () => {
      const ids = [...famSelectedIds];
      if (!ids.length) {
        statusEl.textContent = '⚠️ Tap at least 1 person or dog above first!';
        return;
      }
      createBtn.disabled = true;
      createBtn.textContent = '🎨 Painting 2K Family Scene (~15s)...';
      statusEl.textContent = `✨ Nano Banana 3 is seamlessly painting ${ids.length} character(s) together in 2K...`;
      try {
        const res = await fetch(`/api/village/poster?village=${encodeURIComponent(villageSlug)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            village: villageSlug,
            characterIds: ids,
            districtIndex: document.getElementById('fam-location').value,
            styleMode: document.getElementById('fam-style').value,
            scenePrompt: document.getElementById('fam-scene-prompt').value.trim(),
            title: document.getElementById('fam-title').value.trim(),
            hideText: document.getElementById('fam-hide-text').checked,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not paint Family Scene');
        closeModal('modal-family-studio');
        openPosterReveal(data.poster, { showVideo: false });
      } catch (err) {
        statusEl.textContent = `⚠️ ${err.message}`;
      } finally {
        createBtn.disabled = false;
        createBtn.textContent = '✨ Paint 2K Family Scene (~15s) — Then Animate to 1080p Movie!';
      }
    };

    openModal('modal-family-studio');
  }

  function triggerAiGroupPoster() {
    openFamilyStudioModal();
  }

  // =========================================================================
  // 5. Snowglobe Spotlight, Host Controls & Quick Canvas Postcard
  // =========================================================================
  const stageModalStack = [];

  function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    const wasHidden = el.classList.contains('is-hidden');
    el.classList.remove('is-hidden');
    if (wasHidden) {
      const idx = stageModalStack.indexOf(id);
      if (idx >= 0) stageModalStack.splice(idx, 1);
      stageModalStack.push(id);
      try {
        history.pushState({ hwStageModal: id, ts: Date.now() }, '', location.href);
      } catch (_) {}
    }
    noteLiveFamilyActivity(`modal:${id}`);
  }
  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('is-hidden');
    const idx = stageModalStack.indexOf(id);
    if (idx >= 0) stageModalStack.splice(idx, 1);
    if (id === 'modal-spotlight') {
      spotlightCharId = null;
      document.getElementById('snowglobe-content').innerHTML = '';
      window.HolidayAudio?.duckMusic?.(false, 'spotlight-video');
    }
    if (id === 'modal-premiere') {
      document.getElementById('premiere-frame').innerHTML = '';
      window.HolidayAudio.duckMusic(false);
    }
    noteLiveFamilyActivity(`modal-closed:${id}`, 25000);
  }

  window.addEventListener('popstate', () => {
    if (stageModalStack.length) {
      const topId = stageModalStack[stageModalStack.length - 1];
      closeModal(topId);
      return;
    }
    if (isInterior) {
      exitInterior();
      return;
    }
    const feudTheater = document.getElementById('feud-theater');
    if (feudTheater && feudTheater.classList.contains('is-active')) {
      document.getElementById('feud-dock-exit')?.click();
    }
  });

  const spotlightLookDrafts = {};
  const spotlightHeightDrafts = {};

  function stageAuthHeaders(extra = {}, { idempotencyPrefix = '' } = {}) {
    const headers = { ...(extra || {}) };
    const tok = typeof getStageCreatorToken === 'function' ? getStageCreatorToken() : '';
    if (tok) headers['X-Creator-Token'] = tok;
    if (idempotencyPrefix) {
      headers['Idempotency-Key'] = `${idempotencyPrefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    }
    return headers;
  }

  function applyCharacterStateUpdate(updatedChar, { celebrateText = null } = {}) {
    if (!updatedChar || !updatedChar.id) return;
    if (!appState) appState = { characters: [] };
    if (!Array.isArray(appState.characters)) appState.characters = [];
    const idx = appState.characters.findIndex((c) => c.id === updatedChar.id);
    if (idx >= 0) appState.characters[idx] = updatedChar;
    else appState.characters.push(updatedChar);
    renderCharacter(updatedChar, { celebrateText });
    if (isInterior) arrangeInteriorCast();
    updateGuestCounters();
    renderHostGuestList();
  }

  function getStageHeightPresets() {
    if (Array.isArray(catalog?.heightPresets) && catalog.heightPresets.length) return catalog.heightPresets;
    return [
      { id: 'skip', label: 'Typical / Skip', sub: '' },
      { id: 'toddler', label: 'Toddler', sub: '~3 ft' },
      { id: 'child', label: 'Child', sub: '~4 ft' },
      { id: 'preteen', label: 'Pre-Teen', sub: '~4\'9"' },
      { id: 'teen', label: 'Petite / Teen', sub: '~5\'3"' },
      { id: 'typical_adult', label: 'Average Adult', sub: '~5\'7"' },
      { id: 'tall_adult', label: 'Tall Adult', sub: '~6\'1"' },
    ];
  }

  function getStagePetSizes() {
    if (Array.isArray(catalog?.petSizes) && catalog.petSizes.length) return catalog.petSizes;
    return [
      { id: 'tiny', label: 'Tiny Pet', sub: 'Chihuahua / Cat' },
      { id: 'small', label: 'Small Dog', sub: 'Beagle / Terrier' },
      { id: 'medium', label: 'Medium Dog', sub: 'Aussie / Spaniel' },
      { id: 'large', label: 'Large Dog', sub: 'Lab / Retriever' },
      { id: 'xlarge', label: 'Extra Large', sub: 'Great Dane / Bernese' },
    ];
  }

  function formatStageHeightLabel(hm, isPet = false) {
    if (!hm || typeof hm !== 'object') return isPet ? 'Medium pet' : 'Typical height';
    if (isPet || hm.mode === 'pet') {
      const sz = hm.petSize || 'medium';
      const found = getStagePetSizes().find((p) => p.id === sz);
      return found ? found.label : sz;
    }
    if (hm.mode === 'metric' && Number.isFinite(Number(hm.cm))) {
      return `${Math.round(Number(hm.cm))} cm`;
    }
    if (hm.mode === 'imperial' || (hm.feet !== undefined && hm.feet !== null && hm.feet !== '')) {
      const ft = Math.floor(Number(hm.feet) || 0);
      const inc = Math.round(Number(hm.inches) || 0);
      if (ft >= 2 && ft <= 7 && inc >= 0 && inc <= 11) return `${ft}'${inc}"`;
    }
    if (hm.mode === 'preset' && hm.preset && hm.preset !== 'skip') {
      const found = getStageHeightPresets().find((p) => p.id === hm.preset);
      return found ? found.label : hm.preset;
    }
    if (hm.mode !== 'skip' && Number.isFinite(Number(hm.heightInches)) && Number(hm.heightInches) >= 28) {
      const rounded = Math.round(Number(hm.heightInches));
      return `${Math.floor(rounded / 12)}'${rounded % 12}"`;
    }
    return 'Typical height';
  }

  function getOrSyncStageHeightDraft(char) {
    const isPet = char.subjectType === 'pet';
    const hm = char.heightMeta || null;
    const sig = JSON.stringify(hm || null);
    const existing = spotlightHeightDrafts[char.id];
    if (existing && existing.serverSig === sig) return existing;

    let mode = 'preset';
    let preset = 'skip';
    let feet = 5;
    let inches = 8;
    let cm = 173;
    let petSize = 'medium';

    if (isPet || hm?.mode === 'pet') {
      mode = 'pet';
      petSize = hm?.petSize || 'medium';
    } else if (hm?.mode === 'metric' && Number.isFinite(Number(hm.cm))) {
      mode = 'cm';
      cm = Math.round(Number(hm.cm));
    } else if (hm?.mode === 'imperial' || (hm?.feet !== undefined && hm?.feet !== null && hm?.feet !== '')) {
      mode = 'ftin';
      feet = Math.max(2, Math.min(7, Math.floor(Number(hm.feet) || 5)));
      inches = Math.max(0, Math.min(11, Math.round(Number(hm.inches) || 0)));
    } else if (hm?.mode === 'preset' && hm?.preset) {
      mode = 'preset';
      preset = hm.preset;
    } else if (hm?.mode !== 'skip' && Number.isFinite(Number(hm?.heightInches)) && Number(hm.heightInches) >= 28) {
      mode = 'ftin';
      const rounded = Math.round(Number(hm.heightInches));
      feet = Math.max(2, Math.min(7, Math.floor(rounded / 12)));
      inches = Math.max(0, Math.min(11, rounded % 12));
    } else {
      mode = 'preset';
      preset = hm?.preset || 'skip';
    }

    const rec = { mode, preset, feet, inches, cm, petSize, serverSig: sig, statusMsg: '', statusTone: '', busy: false };
    spotlightHeightDrafts[char.id] = rec;
    return rec;
  }

  function getOrCreateStageLookDraft(char) {
    let d = spotlightLookDrafts[char.id];
    if (!d) {
      d = {
        styleId: char.styleId || 'mix',
        outfitId: char.outfitId,
        customNotes: char.customNotes || '',
        pendingPreview: null,
        busy: false,
        statusMsg: '',
        statusTone: '',
      };
      spotlightLookDrafts[char.id] = d;
    }
    return d;
  }

  function collectStageWardrobeLooks(char) {
    const byHero = new Map();
    for (const [key, val] of Object.entries(char.wardrobe || {})) {
      if (!val || typeof val !== 'object' || !val.heroUrl) continue;
      const existing = byHero.get(val.heroUrl);
      const isRichKey = key.startsWith('look-') || Boolean(val.lookKey);
      if (!existing || (isRichKey && !existing.isRichKey) || (val.customNotes && !existing.customNotes)) {
        byHero.set(val.heroUrl, {
          lookKey: val.lookKey || key,
          isRichKey,
          styleId: val.styleId || char.styleId || 'mix',
          outfitId: val.outfitId || char.outfitId,
          customNotes: val.customNotes || '',
          heroUrl: val.heroUrl,
          createdAt: Number(val.createdAt || 0),
        });
      }
    }
    if (char.heroUrl && !byHero.has(char.heroUrl)) {
      byHero.set(char.heroUrl, {
        lookKey: char.activeLookKey || `${char.styleId || 'mix'}__${char.outfitId}`,
        isRichKey: true,
        styleId: char.styleId || 'mix',
        outfitId: char.outfitId,
        customNotes: char.customNotes || '',
        heroUrl: char.heroUrl,
        createdAt: Number(char.updatedAt || char.createdAt || 0),
      });
    }
    return [...byHero.values()].sort((a, b) => {
      if (a.heroUrl === char.heroUrl) return -1;
      if (b.heroUrl === char.heroUrl) return 1;
      return b.createdAt - a.createdAt;
    });
  }

  function syncSpotlightOnLiveUpdate(char) {
    if (!char || spotlightCharId !== char.id) return;
    const modal = document.getElementById('modal-spotlight');
    if (!modal || modal.classList.contains('is-hidden')) return;
    if (spotlightTab === 'look') {
      // NEVER blow away the user's multiline Tailor draft, selected options, or active Before/After preview!
      const outfitList = char.subjectType === 'pet' ? catalog.petOutfits : catalog.outfits;
      const outfit = window.PuppetRenderer.findById(outfitList, char.outfitId);
      const nameEl = document.getElementById('spotlight-name');
      const tagEl = document.getElementById('spotlight-tagline');
      if (nameEl) nameEl.textContent = `${char.subjectType === 'pet' ? '🐾 ' : ''}${char.name}`;
      if (tagEl) tagEl.textContent = `${outfit.emoji} ${outfit.name}`;
      const curImg = document.getElementById('spot-current-thumb-img');
      if (curImg) curImg.src = window.PuppetRenderer.getPoseUrl(char, 'idle');
      const curBefore = document.getElementById('spot-before-thumb-img');
      if (curBefore) curBefore.src = window.PuppetRenderer.getPoseUrl(char, 'idle');
      return;
    }
    renderSpotlightBody();
  }

  function openSpotlight(id, initialTab = 'poses') {
    const char = (appState?.characters || []).find((c) => c.id === id);
    if (!char) return;
    spotlightCharId = id;
    spotlightTab = initialTab;
    const manageDetails = document.getElementById('spot-manage-details');
    if (manageDetails) manageDetails.open = false;
    const remSt = document.getElementById('spot-remove-status');
    if (remSt) remSt.textContent = '';
    renderSpotlightBody();
    openModal('modal-spotlight');
  }

  function renderSpotlightBody() {
    const char = (appState?.characters || []).find((c) => c.id === spotlightCharId);
    if (!char) return;

    const tab3d = document.querySelector('.spot-tab[data-spot-tab="3d"]');
    const hide3dSpot = Boolean(latestFamilyCapabilities?.models3d && !latestFamilyCapabilities.models3d.allowed && !char.model3dUrl);
    if (tab3d) tab3d.style.display = hide3dSpot ? 'none' : '';
    if (spotlightTab === '3d' && hide3dSpot) spotlightTab = 'poses';

    document.querySelectorAll('.spot-tab').forEach((t) => t.classList.toggle('is-active', t.dataset.spotTab === spotlightTab));
    const outfitList = char.subjectType === 'pet' ? catalog.petOutfits : catalog.outfits;
    const outfit = window.PuppetRenderer.findById(outfitList, char.outfitId);
    document.getElementById('spotlight-name').textContent = `${char.subjectType === 'pet' ? '🐾 ' : ''}${char.name}`;
    document.getElementById('spotlight-tagline').textContent = `${outfit.emoji} ${outfit.name}`;

    const canManageChar = Boolean(latestIsHost || char.canDelete || char.isOwner);
    const manageDetails = document.getElementById('spot-manage-details');
    if (manageDetails) {
      manageDetails.classList.toggle('is-hidden', !canManageChar);
    }

    const modalCard = document.getElementById('snowglobe-modal-card');
    const orb = document.getElementById('snowglobe-orb');
    const content = document.getElementById('snowglobe-content');
    const poseStrip = document.getElementById('pose-strip');
    content.innerHTML = '';
    poseStrip.innerHTML = '';
    orb.classList.toggle('is-video-mode', spotlightTab === 'video');
    orb.classList.toggle('is-look-mode', spotlightTab === 'look');
    if (modalCard) {
      modalCard.classList.toggle('is-video-mode', spotlightTab === 'video');
      modalCard.classList.toggle('is-look-mode', spotlightTab === 'look');
    }

    if (spotlightTab === 'look') {
      const wrap = document.createElement('div');
      const isPet = char.subjectType === 'pet';
      const lookDraft = getOrCreateStageLookDraft(char);
      const curStyleObj = (catalog?.styles || []).find((s) => s.id === (char.styleId || 'mix')) || { id: 'mix', name: 'Classic' };

      // 0. Current Look Banner
      const curBox = document.createElement('div');
      curBox.className = 'spot-look-current';
      curBox.innerHTML = `
        <img id="spot-current-thumb-img" src="${escapeHtml(window.PuppetRenderer.getPoseUrl(char, 'idle'))}" alt="${escapeHtml(char.name)}" />
        <div class="spot-look-current-meta">
          <strong>Current Look:</strong> ${escapeHtml(curStyleObj.name)} · ${escapeHtml(outfit.name)}
          ${char.customNotes ? `<br/><span style="opacity:0.84">Custom details: “${escapeHtml(char.customNotes)}”</span>` : ''}
        </div>
      `;
      wrap.appendChild(curBox);

      // 1. Saved Wardrobe Closet (Instant Switch — Previous Looks Preserved!)
      const savedSec = document.createElement('div');
      savedSec.className = 'spot-look-section';
      savedSec.innerHTML = `
        <div class="spot-look-label">
          <span>👕 Saved in Wardrobe</span>
          <span class="spot-look-sub">Instant switch — previous looks stay saved</span>
        </div>
      `;
      const savedStrip = document.createElement('div');
      savedStrip.className = 'spot-wardrobe-strip';
      const savedLooks = collectStageWardrobeLooks(char);
      for (const lk of savedLooks) {
        const isActive = lk.heroUrl === char.heroUrl;
        const stObj = (catalog?.styles || []).find((s) => s.id === lk.styleId);
        const outObj = window.PuppetRenderer.findById(outfitList, lk.outfitId);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `spot-wardrobe-card${isActive ? ' is-active' : ''}`;
        card.disabled = Boolean(lookDraft.busy || isActive);
        card.innerHTML = `
          <span class="spot-wardrobe-pill">${isActive ? '✓ Active' : 'Instant Switch'}</span>
          <img src="${escapeHtml(lk.heroUrl)}" alt="${escapeHtml(outObj.name)}" />
          <span class="spot-wardrobe-name">${escapeHtml(outObj.name)}</span>
          <span class="spot-wardrobe-note">${escapeHtml(stObj?.name || lk.styleId)}${lk.customNotes ? ` · “${escapeHtml(lk.customNotes)}”` : ''}</span>
        `;
        if (!isActive) {
          card.onclick = async () => {
            if (lookDraft.busy) return;
            lookDraft.busy = true;
            lookDraft.statusMsg = `👕 Switching ${char.name} to saved ${outObj.name} look...`;
            lookDraft.statusTone = 'busy';
            renderSpotlightBody();
            try {
              const res = await fetch(`/api/characters/${encodeURIComponent(char.id)}/look/restore?village=${encodeURIComponent(villageSlug)}`, {
                method: 'POST',
                headers: stageAuthHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({ village: villageSlug, lookKey: lk.lookKey, heroUrl: lk.heroUrl }),
              });
              const data = await res.json();
              if (!res.ok) throw new Error(data.error || 'Could not switch wardrobe look');
              if (data.character) {
                lookDraft.styleId = data.character.styleId || lookDraft.styleId;
                lookDraft.outfitId = data.character.outfitId || lookDraft.outfitId;
                lookDraft.customNotes = data.character.customNotes || '';
                lookDraft.statusMsg = `✅ Restored ${outObj.name} from ${char.name}’s wardrobe!`;
                lookDraft.statusTone = 'success';
                applyCharacterStateUpdate(data.character, { celebrateText: `👕 ${data.character.name} switched into ${outObj.name}!` });
              }
            } catch (err) {
              lookDraft.statusMsg = `⚠️ ${err.message || 'Could not switch wardrobe look'}`;
              lookDraft.statusTone = 'error';
            } finally {
              lookDraft.busy = false;
              renderSpotlightBody();
            }
          };
        }
        savedStrip.appendChild(card);
      }
      savedSec.appendChild(savedStrip);
      wrap.appendChild(savedSec);

      // 2. Create a New Look Composer (Style + Outfit + Multiline Custom Tailor -> Preview Before Replacing!)
      const createSec = document.createElement('div');
      createSec.className = 'spot-look-section';
      createSec.innerHTML = `
        <div class="spot-look-label">
          <span>✨ Create a New Look</span>
          <span class="spot-look-sub">Preview Before &amp; After before keeping</span>
        </div>
      `;

      // 2a. Art Style
      const stTitle = document.createElement('div');
      stTitle.className = 'spot-look-label';
      stTitle.style.marginTop = '4px';
      stTitle.innerHTML = '<span>1. Art Style</span>';
      const styleGrid = document.createElement('div');
      styleGrid.className = 'spot-look-grid';
      for (const st of catalog?.styles || []) {
        const b = document.createElement('button');
        b.type = 'button';
        b.disabled = Boolean(lookDraft.busy);
        b.className = `spot-look-pill${st.id === (lookDraft.styleId || 'mix') ? ' is-active' : ''}`;
        b.textContent = `${st.emoji || '🎨'} ${st.name}`;
        b.onclick = () => {
          lookDraft.styleId = st.id;
          renderSpotlightBody();
        };
        styleGrid.appendChild(b);
      }
      createSec.append(stTitle, styleGrid);

      // 2b. Outfit
      const outTitle = document.createElement('div');
      outTitle.className = 'spot-look-label';
      outTitle.style.marginTop = '10px';
      outTitle.innerHTML = '<span>2. Outfit</span>';
      const outfitGrid = document.createElement('div');
      outfitGrid.className = 'spot-look-grid';
      for (const o of outfitList || []) {
        const b = document.createElement('button');
        b.type = 'button';
        b.disabled = Boolean(lookDraft.busy);
        b.className = `spot-look-pill${o.id === lookDraft.outfitId ? ' is-active' : ''}`;
        b.textContent = `${o.emoji || '👕'} ${o.name}`;
        b.onclick = () => {
          lookDraft.outfitId = o.id;
          renderSpotlightBody();
        };
        outfitGrid.appendChild(b);
      }
      createSec.append(outTitle, outfitGrid);

      // 2c. Multiline Custom Tailor (500 chars)
      const tailorTitle = document.createElement('div');
      tailorTitle.className = 'spot-look-label';
      tailorTitle.style.marginTop = '10px';
      const cntSpan = document.createElement('span');
      cntSpan.className = 'spot-look-sub';
      cntSpan.textContent = `${(lookDraft.customNotes || '').length} / 500`;
      const lblSpan = document.createElement('span');
      lblSpan.textContent = '3. Custom Tailor Details';
      tailorTitle.append(lblSpan, cntSpan);

      const textarea = document.createElement('textarea');
      textarea.className = 'spot-tailor-textarea';
      textarea.rows = 3;
      textarea.maxLength = 500;
      textarea.disabled = Boolean(lookDraft.busy);
      textarea.value = lookDraft.customNotes || '';
      textarea.placeholder = isPet
        ? 'Add fun pet details — e.g. red plaid bandana, brass bell collar, favorite toy, natural coat...'
        : 'Add fun custom details — e.g. blue scarf, round glasses, striped mittens, knit beanie, acoustic guitar...';
      textarea.addEventListener('input', () => {
        lookDraft.customNotes = textarea.value;
        cntSpan.textContent = `${textarea.value.length} / 500`;
      });

      const primaryRow = document.createElement('div');
      primaryRow.className = 'spot-look-primary-row';
      const previewBtn = document.createElement('button');
      previewBtn.type = 'button';
      previewBtn.id = 'spot-btn-preview-look';
      previewBtn.className = 'btn-festive btn-brass';
      previewBtn.style.cssText = 'flex:1;padding:10px 14px;font-size:13.5px';
      previewBtn.disabled = Boolean(lookDraft.busy);
      previewBtn.textContent = lookDraft.busy ? '✨ Creating Preview...' : '✨ Preview New Look';

      const runStagePreview = async ({ isRetry = false } = {}) => {
        if (lookDraft.busy) return;
        const customNotes = String(textarea.value || '').trim().slice(0, 500);
        lookDraft.customNotes = customNotes;
        const replacePreviewId = isRetry && lookDraft.pendingPreview ? lookDraft.pendingPreview.previewId : '';
        lookDraft.busy = true;
        lookDraft.statusMsg = isRetry
          ? `🔄 Trying a fresh look for ${char.name} — current look stays safe until you click Keep (~15s)...`
          : `✨ Crafting a preview for ${char.name} — current look stays safe until you click Keep (~15s)...`;
        lookDraft.statusTone = 'busy';
        renderSpotlightBody();
        try {
          const res = await fetch(`/api/characters/${encodeURIComponent(char.id)}/look/preview?village=${encodeURIComponent(villageSlug)}`, {
            method: 'POST',
            headers: stageAuthHeaders({ 'Content-Type': 'application/json' }, { idempotencyPrefix: 'lookpreview' }),
            body: JSON.stringify({
              village: villageSlug,
              styleId: lookDraft.styleId || char.styleId || 'mix',
              outfitId: lookDraft.outfitId || char.outfitId,
              customNotes,
              force: true,
              replacePreviewId,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Could not create look preview');
          if (data.character) applyCharacterStateUpdate(data.character);
          lookDraft.pendingPreview = data.preview || null;
          lookDraft.scrollToCompare = true;
          lookDraft.statusMsg = '👀 Preview ready! Compare Before & After below, then choose Keep This Look, Try Again, or Cancel.';
          lookDraft.statusTone = 'success';
        } catch (err) {
          lookDraft.statusMsg = `⚠️ ${err.message || 'Could not create look preview — please try again.'}`;
          lookDraft.statusTone = 'error';
        } finally {
          lookDraft.busy = false;
          renderSpotlightBody();
        }
      };

      previewBtn.onclick = () => runStagePreview({ isRetry: false });
      primaryRow.appendChild(previewBtn);

      const statusEl = document.createElement('div');
      statusEl.id = 'spot-look-status';
      statusEl.className = `spot-look-status${lookDraft.statusMsg && lookDraft.statusTone ? ` is-${lookDraft.statusTone}` : ''}`;
      statusEl.setAttribute('aria-live', 'polite');
      statusEl.textContent = lookDraft.statusMsg || '';

      createSec.append(tailorTitle, textarea, primaryRow, statusEl);

      // 2d. Before & After Comparison Card
      if (lookDraft.pendingPreview && lookDraft.pendingPreview.heroUrl) {
        const p = lookDraft.pendingPreview;
        const cmpCard = document.createElement('div');
        cmpCard.id = 'spot-compare-card';
        cmpCard.className = 'spot-compare-card';
        cmpCard.innerHTML = `
          <div style="font-size:13px;font-weight:900;color:#ffe7a8;text-align:center">👀 Compare Before &amp; After</div>
          <div class="spot-compare-grid">
            <div class="spot-compare-col">
              <span class="spot-compare-badge">Current</span>
              <img id="spot-before-thumb-img" src="${escapeHtml(window.PuppetRenderer.getPoseUrl(char, 'idle'))}" alt="Current look" />
              <div class="spot-compare-cap">${escapeHtml(curStyleObj.name)} · ${escapeHtml(outfit.name)}</div>
            </div>
            <div class="spot-compare-col is-new">
              <span class="spot-compare-badge">New Look</span>
              <img id="spot-after-thumb-img" src="${escapeHtml(p.heroUrl)}" alt="Proposed new look" />
              <div class="spot-compare-cap">${escapeHtml(p.styleName || p.styleId)} · ${escapeHtml(p.outfitName || p.outfitId)}${p.customNotes ? ` · “${escapeHtml(p.customNotes.slice(0, 60))}${p.customNotes.length > 60 ? '…' : ''}”` : ''}</div>
            </div>
          </div>
        `;
        const btnRow = document.createElement('div');
        btnRow.className = 'spot-compare-btns';

        const keepBtn = document.createElement('button');
        keepBtn.type = 'button';
        keepBtn.id = 'spot-btn-keep-look';
        keepBtn.className = 'btn-festive btn-pine';
        keepBtn.style.cssText = 'flex:1.3;padding:9px 12px;font-size:13px';
        keepBtn.disabled = Boolean(lookDraft.busy);
        keepBtn.textContent = '✅ Keep This Look';
        keepBtn.onclick = async () => {
          if (lookDraft.busy || !lookDraft.pendingPreview?.previewId) return;
          lookDraft.busy = true;
          lookDraft.statusMsg = `✨ Updating ${char.name} live & saving previous look to wardrobe...`;
          lookDraft.statusTone = 'busy';
          renderSpotlightBody();
          try {
            const res = await fetch(`/api/characters/${encodeURIComponent(char.id)}/look/apply?village=${encodeURIComponent(villageSlug)}`, {
              method: 'POST',
              headers: stageAuthHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ village: villageSlug, previewId: lookDraft.pendingPreview.previewId }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not keep this look');
            lookDraft.pendingPreview = null;
            if (data.character) {
              lookDraft.styleId = data.character.styleId || lookDraft.styleId;
              lookDraft.outfitId = data.character.outfitId || lookDraft.outfitId;
              lookDraft.customNotes = data.character.customNotes || '';
              applyCharacterStateUpdate(data.character, { celebrateText: `✨ ${data.character.name} debuted a brand-new look!` });
            }
            lookDraft.statusMsg = `✅ ${char.name}’s new look is live! Previous look is preserved in Saved Wardrobe above.`;
            lookDraft.statusTone = 'success';
          } catch (err) {
            lookDraft.statusMsg = `⚠️ ${err.message || 'Could not apply this look'}`;
            lookDraft.statusTone = 'error';
          } finally {
            lookDraft.busy = false;
            renderSpotlightBody();
          }
        };

        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.id = 'spot-btn-retry-look';
        retryBtn.className = 'btn-festive btn-brass';
        retryBtn.style.cssText = 'flex:1;padding:9px 10px;font-size:12.5px';
        retryBtn.disabled = Boolean(lookDraft.busy);
        retryBtn.textContent = '🔄 Try Again';
        retryBtn.onclick = () => runStagePreview({ isRetry: true });

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.id = 'spot-btn-cancel-look';
        cancelBtn.className = 'btn-festive btn-cream';
        cancelBtn.style.cssText = 'padding:9px 10px;font-size:12.5px';
        cancelBtn.disabled = Boolean(lookDraft.busy);
        cancelBtn.textContent = 'Cancel';
        cancelBtn.onclick = () => {
          const oldId = lookDraft.pendingPreview?.previewId || '';
          lookDraft.pendingPreview = null;
          lookDraft.statusMsg = `Cancelled preview — ${char.name}’s current look was not changed.`;
          lookDraft.statusTone = '';
          renderSpotlightBody();
          if (oldId) {
            fetch(`/api/characters/${encodeURIComponent(char.id)}/look/cancel?village=${encodeURIComponent(villageSlug)}`, {
              method: 'POST',
              headers: stageAuthHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ village: villageSlug, previewId: oldId }),
            }).catch(() => {});
          }
        };

        btnRow.append(keepBtn, retryBtn, cancelBtn);
        cmpCard.appendChild(btnRow);
        createSec.appendChild(cmpCard);
        if (lookDraft.scrollToCompare) {
          lookDraft.scrollToCompare = false;
          requestAnimationFrame(() => cmpCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
        }
      }

      wrap.appendChild(createSec);

      // 3. Height & Independent Memorial Halo Editor (Shown for owner/host — updates live without regenerating art!)
      if (latestIsHost || char.canEdit || char.isOwner) {
        const hDraft = getOrSyncStageHeightDraft(char);
        const metaSec = document.createElement('div');
        metaSec.className = 'spot-look-section';
        metaSec.innerHTML = `
          <div class="spot-look-label">
            <span>📏 Height &amp; 😇 Memorial Halo</span>
            <span class="spot-look-sub">Saved: ${escapeHtml(formatStageHeightLabel(char.heightMeta, isPet))}</span>
          </div>
        `;

        if (isPet) {
          const petGrid = document.createElement('div');
          petGrid.className = 'spot-look-grid';
          for (const p of getStagePetSizes()) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `spot-look-pill${hDraft.petSize === p.id ? ' is-active' : ''}`;
            b.textContent = `🐾 ${p.label}`;
            b.onclick = () => { hDraft.petSize = p.id; renderSpotlightBody(); };
            petGrid.appendChild(b);
          }
          metaSec.appendChild(petGrid);
        } else {
          const modeRow = document.createElement('div');
          modeRow.className = 'spot-look-grid';
          for (const [mId, mLbl] of [['preset', 'Presets'], ['ftin', 'Feet & in'], ['cm', 'cm']]) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `spot-look-pill${hDraft.mode === mId ? ' is-active' : ''}`;
            b.textContent = mLbl;
            b.onclick = () => { hDraft.mode = mId; renderSpotlightBody(); };
            modeRow.appendChild(b);
          }
          metaSec.appendChild(modeRow);

          const hRow = document.createElement('div');
          hRow.className = 'spot-height-row';
          if (hDraft.mode === 'ftin') {
            const ftSel = document.createElement('select');
            ftSel.id = 'spot-height-ft';
            ftSel.className = 'spot-height-select';
            for (let f = 2; f <= 7; f++) {
              const opt = document.createElement('option');
              opt.value = String(f);
              opt.textContent = `${f} ft`;
              ftSel.appendChild(opt);
            }
            ftSel.value = String(hDraft.feet);
            ftSel.onchange = () => { hDraft.feet = Number(ftSel.value); };

            const inSel = document.createElement('select');
            inSel.id = 'spot-height-in';
            inSel.className = 'spot-height-select';
            for (let inc = 0; inc <= 11; inc++) {
              const opt = document.createElement('option');
              opt.value = String(inc);
              opt.textContent = `${inc} in`;
              inSel.appendChild(opt);
            }
            inSel.value = String(hDraft.inches);
            inSel.onchange = () => { hDraft.inches = Number(inSel.value); };
            hRow.append(ftSel, inSel);
          } else if (hDraft.mode === 'cm') {
            const cmInp = document.createElement('input');
            cmInp.id = 'spot-height-cm';
            cmInp.type = 'number';
            cmInp.min = '70';
            cmInp.max = '220';
            cmInp.className = 'spot-height-select';
            cmInp.style.width = '110px';
            cmInp.value = String(hDraft.cm || '');
            cmInp.placeholder = 'e.g. 178';
            cmInp.oninput = () => { hDraft.cm = cmInp.value; };
            const cmUnit = document.createElement('span');
            cmUnit.style.cssText = 'font-size:12px;color:#fff7e8;font-weight:700';
            cmUnit.textContent = 'cm';
            hRow.append(cmInp, cmUnit);
          } else {
            const pSel = document.createElement('select');
            pSel.id = 'spot-height-preset';
            pSel.className = 'spot-height-select';
            for (const p of getStageHeightPresets()) {
              const opt = document.createElement('option');
              opt.value = p.id;
              opt.textContent = `${p.label}${p.sub ? ` (${p.sub})` : ''}`;
              pSel.appendChild(opt);
            }
            pSel.value = hDraft.preset || 'skip';
            pSel.onchange = () => { hDraft.preset = pSel.value; };
            hRow.appendChild(pSel);
          }
          metaSec.appendChild(hRow);
        }

        const saveHBtn = document.createElement('button');
        saveHBtn.type = 'button';
        saveHBtn.id = 'spot-btn-save-height';
        saveHBtn.className = 'btn-festive btn-pine';
        saveHBtn.style.cssText = 'margin-top:8px;padding:7px 12px;font-size:12px';
        saveHBtn.disabled = Boolean(hDraft.busy);
        saveHBtn.textContent = isPet ? '🐾 Save Pet Size Live' : '📏 Save Height Live';
        saveHBtn.onclick = async () => {
          let heightMeta;
          if (isPet) {
            heightMeta = { mode: 'pet', petSize: hDraft.petSize || 'medium' };
          } else if (hDraft.mode === 'ftin') {
            heightMeta = { mode: 'imperial', feet: Number(hDraft.feet), inches: Number(hDraft.inches) };
          } else if (hDraft.mode === 'cm') {
            const cmNum = Number(hDraft.cm);
            if (!Number.isFinite(cmNum) || cmNum < 70 || cmNum > 220) {
              hDraft.statusMsg = '⚠️ Enter a height between 70 and 220 cm.';
              hDraft.statusTone = 'error';
              renderSpotlightBody();
              return;
            }
            heightMeta = { mode: 'metric', cm: Math.round(cmNum) };
          } else if (hDraft.preset && hDraft.preset !== 'skip') {
            heightMeta = { mode: 'preset', preset: hDraft.preset };
          } else {
            heightMeta = { mode: 'skip' };
          }

          hDraft.busy = true;
          hDraft.statusMsg = `Saving ${char.name}’s height live...`;
          hDraft.statusTone = 'busy';
          renderSpotlightBody();
          try {
            // Send ONLY heightMeta — NEVER touches inMemoryHalo!
            const res = await fetch(`/api/characters/${encodeURIComponent(char.id)}?village=${encodeURIComponent(villageSlug)}`, {
              method: 'PATCH',
              headers: stageAuthHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ village: villageSlug, heightMeta }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not save height');
            if (data.character) {
              delete spotlightHeightDrafts[char.id];
              applyCharacterStateUpdate(data.character);
              const refreshed = getOrSyncStageHeightDraft(data.character);
              refreshed.statusMsg = `✅ Saved ${formatStageHeightLabel(data.character.heightMeta, isPet)} live!`;
              refreshed.statusTone = 'success';
            }
          } catch (err) {
            hDraft.statusMsg = `⚠️ ${err.message || 'Could not save height'}`;
            hDraft.statusTone = 'error';
          } finally {
            hDraft.busy = false;
            renderSpotlightBody();
          }
        };
        metaSec.appendChild(saveHBtn);

        const haloLbl = document.createElement('label');
        haloLbl.className = 'spot-halo-label';
        const haloChk = document.createElement('input');
        haloChk.type = 'checkbox';
        haloChk.id = 'spot-halo-toggle';
        haloChk.checked = Boolean(char.inMemoryHalo);
        haloChk.onchange = async () => {
          const nextHalo = Boolean(haloChk.checked);
          haloChk.disabled = true;
          try {
            // Send ONLY inMemoryHalo — NEVER touches heightMeta!
            const res = await fetch(`/api/characters/${encodeURIComponent(char.id)}?village=${encodeURIComponent(villageSlug)}`, {
              method: 'PATCH',
              headers: stageAuthHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ village: villageSlug, inMemoryHalo: nextHalo }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not update halo');
            if (data.character) {
              applyCharacterStateUpdate(data.character);
              hDraft.statusMsg = nextHalo
                ? `😇 Gentle golden halo added for ${char.name} (height unchanged).`
                : `✨ Memorial halo turned off for ${char.name} (height unchanged).`;
              hDraft.statusTone = 'success';
            }
          } catch (err) {
            haloChk.checked = Boolean(char.inMemoryHalo);
            hDraft.statusMsg = `⚠️ ${err.message || 'Could not update halo'}`;
            hDraft.statusTone = 'error';
          } finally {
            haloChk.disabled = false;
            renderSpotlightBody();
          }
        };
        const haloText = document.createElement('span');
        haloText.innerHTML = '<strong>😇 Show gentle golden halo</strong> (saved independently of height)';
        haloLbl.append(haloChk, haloText);
        metaSec.appendChild(haloLbl);

        if (hDraft.statusMsg) {
          const hSt = document.createElement('div');
          hSt.className = `spot-look-status${hDraft.statusTone ? ` is-${hDraft.statusTone}` : ''}`;
          hSt.textContent = hDraft.statusMsg;
          metaSec.appendChild(hSt);
        }
        wrap.appendChild(metaSec);
      }

      // Direct Phone Studio shortcut
      const phoneLink = document.createElement('a');
      phoneLink.href = `${localJoinHref}?char=${encodeURIComponent(char.id)}`;
      phoneLink.target = '_blank';
      phoneLink.rel = 'noopener';
      phoneLink.style.cssText = 'display:inline-block;margin-top:2px;font-size:11.5px;color:#f6d38b;text-decoration:underline';
      phoneLink.textContent = `📱 Open ${char.name}'s Full Mobile Studio ↗`;
      wrap.appendChild(phoneLink);
      content.appendChild(wrap);
      return;
    }

    if (spotlightTab === 'poses') {
      const hero = document.createElement('img');
      hero.src = window.PuppetRenderer.getPoseUrl(char, 'idle');
      hero.alt = char.name;
      hero.style.cssText = 'max-height:84%;max-width:84%;object-fit:contain;filter:drop-shadow(0 8px 14px rgba(0,0,0,0.45))';
      content.appendChild(hero);

      const poses = char.subjectType === 'pet'
        ? [['idle', 'Sit'], ['wave', 'Paw'], ['dance', 'Hop'], ['snowball', 'Fetch']]
        : [['idle', 'Smile'], ['wave', 'Wave'], ['dance', 'Jam'], ['snowball', 'Snowball']];
      if (char.frames && Object.keys(char.frames).length > 1) {
        poses.forEach(([key, label], idx) => {
          if (!char.frames[key]) return;
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `pose-thumb${idx === 0 ? ' is-active' : ''}`;
          b.title = label;
          b.innerHTML = `<img src="${char.frames[key]}" alt="${label}" />`;
          b.onclick = () => {
            hero.src = char.frames[key];
            poseStrip.querySelectorAll('.pose-thumb').forEach((x) => x.classList.toggle('is-active', x === b));
          };
          poseStrip.appendChild(b);
        });
      }
      return;
    }

    if (spotlightTab === 'video') {
      const vidUrl = char.talkingVideoUrl || char.livingVideoUrl || char.guestVideoUrl;
      if (vidUrl) {
        const vid = document.createElement('video');
        vid.className = 'snowglobe-video';
        vid.src = vidUrl;
        vid.autoplay = true;
        vid.loop = true;
        vid.controls = true;
        vid.playsInline = true;
        vid.addEventListener('play', () => window.HolidayAudio?.duckMusic?.(true, 'spotlight-video'));
        vid.addEventListener('pause', () => window.HolidayAudio?.duckMusic?.(false, 'spotlight-video'));
        vid.addEventListener('ended', () => window.HolidayAudio?.duckMusic?.(false, 'spotlight-video'));
        content.appendChild(vid);
      } else {
        const box = document.createElement('div');
        box.style.cssText = 'padding:20px;color:#fff7e8';
        const isGen = char.livingVideoStatus === 'generating' || char.talkingVideoStatus === 'generating';
        box.innerHTML = `<p style="margin:0 0 12px;font-weight:700;font-size:15px">${isGen ? '🎬 Creating 5s stop-motion movie...' : 'Turn this character into a 5-second Rankin/Bass movie with sound!'}</p>`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-festive btn-brass';
        btn.disabled = isGen;
        btn.textContent = isGen ? '✨ Generating (~10s)...' : '🎬 Bring Character to Life!';
        btn.onclick = () => {
          btn.disabled = true;
          btn.textContent = '✨ Generating (~10s)...';
          fetch(`/api/characters/${encodeURIComponent(char.id)}/living-video?village=${encodeURIComponent(villageSlug)}`, {
            method: 'POST',
            headers: stageAuthHeaders({ 'Content-Type': 'application/json' }, { idempotencyPrefix: 'video' }),
            body: JSON.stringify({ village: villageSlug }),
          }).catch(() => {});
        };
        box.appendChild(btn);
        content.appendChild(box);
      }
      return;
    }

    if (spotlightTab === '3d') {
      if (char.model3dUrl) {
        if (!window.__hwModelViewerRequested && !customElements.get('model-viewer')) {
          window.__hwModelViewerRequested = true;
          const s = document.createElement('script');
          s.type = 'module';
          s.src = 'https://unpkg.com/@google/model-viewer/dist/model-viewer.min.js';
          document.head.appendChild(s);
        }
        const mv = document.createElement('model-viewer');
        mv.className = 'snowglobe-3d';
        mv.setAttribute('src', char.model3dUrl);
        mv.setAttribute('camera-controls', '');
        mv.setAttribute('auto-rotate', '');
        mv.setAttribute('rotation-per-second', '32deg');
        mv.setAttribute('shadow-intensity', '1');
        content.appendChild(mv);
      } else {
        const box = document.createElement('div');
        box.style.cssText = 'padding:20px;color:#fff7e8';
        const isGen = char.model3dStatus === 'generating';
        box.innerHTML = `<p style="margin:0 0 12px;font-weight:700;font-size:15px">${isGen ? '🧊 Sculpting 360° 3D clay figurine (~30s)...' : 'Sculpt a 360° spin-around 3D clay toy!'}</p>`;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-festive btn-brass';
        btn.disabled = isGen;
        btn.textContent = isGen ? '✨ Sculpting 3D Toy...' : '🧊 Sculpt 3D Spin-Me Toy!';
        btn.onclick = () => {
          btn.disabled = true;
          btn.textContent = '✨ Sculpting 3D Toy...';
          fetch(`/api/characters/${encodeURIComponent(char.id)}/model-3d?village=${encodeURIComponent(villageSlug)}`, {
            method: 'POST',
            headers: stageAuthHeaders({ 'Content-Type': 'application/json' }, { idempotencyPrefix: 'model3d' }),
            body: JSON.stringify({ village: villageSlug }),
          }).catch(() => {});
        };
        box.appendChild(btn);
        content.appendChild(box);
      }
    }
  }

  function updateAiStatusUi() {
    const chip = document.getElementById('ai-status-chip');
    if (!chip) return;
    if (aiStatus?.demoMode) {
      chip.classList.add('is-off');
      chip.textContent = '🧪 Zero-Cost Demo Mode • Add API keys in .env for AI Studio';
    } else if (aiStatus?.ready) {
      chip.classList.remove('is-off');
      const parts = [aiStatus.modelName || 'fal.ai Media'];
      if (aiStatus.directGeminiEnabled) parts.push('Gemini');
      if (aiStatus.santaVoiceEnabled) parts.push('ElevenLabs Santa Live');
      chip.textContent = `✨ Active: ${parts.join(' + ')}`;
    } else {
      chip.classList.add('is-off');
      chip.textContent = 'Connect FAL_KEY to enable AI Character Studio';
    }
  }

  function updateHostControlsUi() {
    const jbTitle = document.getElementById('jukebox-modal-title');
    if (jbTitle) {
      jbTitle.textContent = '🎶 Holiday World Jukebox';
    }

    // Host Settings dock button is strictly Host / Super-Admin ONLY (invisible to guests!)
    const hostDockBtn = document.getElementById('btn-host');
    if (hostDockBtn) {
      hostDockBtn.style.display = latestIsHost ? '' : 'none';
    }

    // Manifest JSON technical export is strictly Super-Admin ONLY
    const exportLink = document.getElementById('link-host-export');
    if (exportLink) {
      exportLink.style.display = latestIsAdmin ? '' : 'none';
    }

    // Custom Hometown section visibility (only when gift pass allows districts)
    const expandSec = document.getElementById('host-expand-section');
    if (expandSec) {
      expandSec.style.display = canPinCustomHometown() ? '' : 'none';
    }

    // Populate Heirloom room selector strictly from rooms available in THIS world
    const hlRoomSel = document.getElementById('hl-new-room');
    if (hlRoomSel) {
      const rooms = getAllEnterableInteriors();
      const prevVal = hlRoomSel.value;
      hlRoomSel.innerHTML = '';
      for (const rm of rooms) {
        const opt = document.createElement('option');
        opt.value = rm.id;
        opt.textContent = `${rm.emoji || '🚪'} ${rm.name}`;
        hlRoomSel.appendChild(opt);
      }
      if ([...hlRoomSel.options].some((o) => o.value === prevVal)) hlRoomSel.value = prevVal;
    }

    const summaryEl = document.getElementById('host-policy-summary');
    if (summaryEl) {
      const parts = [];
      if (latestPolicy?.expiresAt && !latestPolicy?.isProtected) {
        parts.push(`Gift world closes ${new Date(latestPolicy.expiresAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}.`);
      } else if (latestPolicy?.isProtected) {
        parts.push('Protected private world (excluded from automated Social expiry cleanup).');
      }
      parts.push('Raw sculpting photos stay private to the host and are excluded from Picture Book exports.');
      if (!latestPolicy?.allowSantaLive) {
        parts.push('Live AI Santa is paused by default for family compliance; scripted Ask Santa & Holiday Feud stay active.');
      }
      summaryEl.textContent = parts.join(' ');
    }

    const camRow = document.getElementById('host-camera-row');
    const camLabel = document.getElementById('host-camera-label');
    const camBtn = document.getElementById('btn-toggle-santa-camera');
    if (camRow) {
      const eligible = Boolean(latestIsHost && latestPolicy?.cameraEligible);
      camRow.style.display = eligible ? 'flex' : 'none';
      if (eligible && camLabel && camBtn) {
        const isOn = Boolean(latestPolicy?.cameraEnabled);
        camLabel.textContent = `📷 Optional Private Santa Camera: ${isOn ? 'ON (Single-Still Only)' : 'OFF'}`;
        camBtn.textContent = isOn ? 'Turn Camera OFF' : 'Turn Camera ON';
      }
    }

    const delRow = document.getElementById('host-delete-row');
    if (delRow) {
      delRow.style.display = latestIsHost && !latestPolicy?.isProtected ? 'flex' : 'none';
    }

    const copyGuestBtn = document.getElementById('btn-copy-guest-link');
    const copyBookBtn = document.getElementById('btn-copy-book-link');
    if (copyGuestBtn) copyGuestBtn.style.display = latestIsHost ? 'inline-flex' : 'none';
    if (copyBookBtn) copyBookBtn.style.display = latestIsHost ? 'inline-flex' : 'none';

    if (window.HolidayAudio) {
      window.HolidayAudio.ttsEnabled = Boolean(latestPolicy?.allowElevenLabsTts);
    }
    if (window.SantaLiveVoice && typeof window.SantaLiveVoice.refreshPolicy === 'function') {
      window.SantaLiveVoice.refreshPolicy();
    }
    if (window.SantaGuide && typeof window.SantaGuide.refreshPolicy === 'function') {
      window.SantaGuide.refreshPolicy(latestPolicy);
    }
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  async function deleteCharacterFromStage(char, { confirmMessage = '' } = {}) {
    if (!char || !char.id) return { ok: false, cancelled: true };
    const msg =
      confirmMessage ||
      `Remove ${char.name} and delete their personal files? Shared family cards and keepsakes will stay safe.`;
    if (!window.confirm(msg)) return { ok: false, cancelled: true };
    try {
      const res = await fetch(`/api/characters/${encodeURIComponent(char.id)}?village=${encodeURIComponent(villageSlug)}`, {
        method: 'DELETE',
        headers: stageAuthHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not remove character');
      if (appState && Array.isArray(appState.characters)) {
        appState.characters = appState.characters.filter((c) => c.id !== char.id);
      }
      delete spotlightLookDrafts[char.id];
      delete spotlightHeightDrafts[char.id];
      removeCharacterDom(char.id);
      if (isInterior) arrangeInteriorCast();
      updateGuestCounters();
      renderHostGuestList();
      if (!isEmbed && window.HolidayFeudStage) window.HolidayFeudStage.refreshCast();
      showBanner(`🗑️ Removed ${char.name}. Shared family keepsakes stay safe!`, 3200);
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: err.message || 'Could not remove character' };
    }
  }

  function findStageDuplicateGroups(chars = []) {
    const map = new Map();
    for (const c of chars || []) {
      const key = String(c?.name || '').trim().toLowerCase();
      if (!key) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(c);
    }
    return [...map.values()]
      .filter((arr) => arr.length > 1)
      .map((arr) => arr.slice().sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0)));
  }

  function renderHostGuestList() {
    const list = document.getElementById('host-guest-list');
    if (!list) return;
    const chars = appState?.characters || [];
    if (!chars.length) {
      list.innerHTML = '<div style="font-size:13px; color:var(--ink-soft)">No characters created yet.</div>';
      return;
    }
    list.innerHTML = '';

    // Highlight duplicate character names right at the top for safe 1-click cleanup!
    const dupeGroups = findStageDuplicateGroups(chars);
    if (latestIsHost && dupeGroups.length) {
      const dupeBox = document.createElement('div');
      dupeBox.id = 'host-duplicates-panel';
      dupeBox.className = 'host-dupe-panel';
      dupeBox.innerHTML = `
        <div class="host-dupe-title">👯 Duplicate Characters Found (${dupeGroups.length} ${dupeGroups.length === 1 ? 'name' : 'names'})</div>
        <div style="font-size:11.5px;color:#5f4520;margin-bottom:6px;line-height:1.35">
          Compare creation time, saved height &amp; outfit below before removing an extra copy. Your keeper character and all shared family cards stay safe.
        </div>
      `;
      for (const group of dupeGroups) {
        const gTitle = document.createElement('div');
        gTitle.style.cssText = 'font-size:12px;font-weight:900;color:var(--pine-dark);margin-top:6px';
        gTitle.textContent = `${group[0].name} (${group.length} copies)`;
        dupeBox.appendChild(gTitle);

        group.forEach((c, idx) => {
          const row = document.createElement('div');
          row.className = 'host-dupe-row';
          const img = document.createElement('img');
          img.src = window.PuppetRenderer.getPoseUrl(c, 'idle');
          img.alt = c.name;
          const created = c.createdAt
            ? new Date(c.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
            : 'Unknown';
          const hLabel = c.heightMeta ? formatStageHeightLabel(c.heightMeta, c.subjectType === 'pet') : '';
          const lookCount = collectStageWardrobeLooks(c).length;
          const info = document.createElement('div');
          info.style.cssText = 'flex:1;min-width:0;font-size:11.5px;line-height:1.32;color:var(--ink-brown)';
          info.innerHTML = `
            <strong>Copy #${idx + 1}: ${escapeHtml(c.name)}</strong> ${c.isClaimed ? '· ✓ Claimed' : '· Unclaimed'}<br/>
            <span>Added ${escapeHtml(created)}${hLabel ? ` · ${escapeHtml(hLabel)}` : ''} · ${lookCount} saved ${lookCount === 1 ? 'look' : 'looks'}</span>
          `;
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn-festive spot-remove-btn';
          delBtn.textContent = '🗑️ Remove Duplicate';
          delBtn.onclick = async () => {
            delBtn.disabled = true;
            const res = await deleteCharacterFromStage(c, {
              confirmMessage: `Remove duplicate "${c.name}" (Copy #${idx + 1}, added ${created})?\n\nYour other "${c.name}" and all shared family cards stay untouched.`,
            });
            if (!res.ok) {
              delBtn.disabled = false;
              if (res.error) window.alert(res.error);
            }
          };
          row.append(img, info, delBtn);
          dupeBox.appendChild(row);
        });
      }
      list.appendChild(dupeBox);
    }

    for (const c of chars) {
      const row = document.createElement('div');
      row.className = 'guest-row';
      const tags = [];
      if (c.subjectType === 'pet') tags.push('🐾');
      if (c.sheetStatus === 'ready') tags.push('4-pose');
      if (c.talkingVideoUrl) tags.push('🎤');
      else if (c.livingVideoUrl) tags.push('🎬');
      if (c.model3dUrl) tags.push('🧊');
      const label = document.createElement('span');
      label.innerHTML = `<strong>${escapeHtml(c.name)}</strong> <small style="color:var(--ink-soft)">${tags.join(' ')}</small>`;
      const actions = document.createElement('div');
      actions.style.cssText = 'display:flex;gap:6px';

      const lookBtn = document.createElement('button');
      lookBtn.className = 'btn-festive btn-brass';
      lookBtn.style.cssText = 'padding:4px 9px;font-size:12px';
      lookBtn.textContent = '🎨 Look';
      lookBtn.onclick = () => { closeModal('modal-host'); openSpotlight(c.id, 'look'); };

      const spotBtn = document.createElement('button');
      spotBtn.className = 'btn-festive btn-cream';
      spotBtn.style.cssText = 'padding:4px 10px;font-size:12px';
      spotBtn.textContent = '🔮';
      spotBtn.onclick = () => { closeModal('modal-host'); openSpotlight(c.id, 'poses'); };

      actions.append(lookBtn, spotBtn);
      if (latestIsHost || c.canDelete) {
        const delBtn = document.createElement('button');
        delBtn.className = 'btn-festive';
        delBtn.style.cssText = 'padding:4px 10px;font-size:12px';
        delBtn.textContent = 'Remove';
        delBtn.onclick = async () => {
          delBtn.disabled = true;
          const res = await deleteCharacterFromStage(c);
          if (!res.ok) {
            delBtn.disabled = false;
            if (res.error) window.alert(res.error);
          }
        };
        actions.append(delBtn);
      }

      row.append(label, actions);
      list.appendChild(row);
    }
  }

  function loadImage(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function capturePostcard() {
    showBanner('📸 Saving quick holiday snapshot...', 2500);
    const c = document.createElement('canvas');
    c.width = 1920; c.height = 1080;
    const g = c.getContext('2d');
    g.fillStyle = '#fff7e8';
    g.fillRect(0, 0, 1920, 1080);

    const pad = 28, sw = 1920 - pad * 2, sh = 1080 - pad * 2;
    const bgSrc = isInterior
      ? activeInterior?.image || '/assets/scenes/interior.jpg'
      : districts[activeDistrict]?.image || '/assets/scenes/village.jpg';
    const bg = await loadImage(bgSrc);
    if (bg) g.drawImage(bg, pad, pad, sw, sh);

    const visibleChars = [...(appState?.characters || [])]
      .map((ch) => {
        const e = charDomMap.get(ch.id);
        const p = e ? getVisiblePos(e) : { x: ch.x, y: ch.y };
        return { ch, x: p.x, y: p.y };
      })
      .filter((item) => isInterior || districtIndexForX(item.x) === activeDistrict)
      .sort((a, b) => a.y - b.y);

    for (const { ch, x, y } of visibleChars) {
      const vx = isInterior ? 14 + (((x % 100) + 100) % 100 / 100) * 72 : x - activeDistrict * 100;
      const vy = isInterior ? (vx > 34 && vx < 66 ? 83 + (((y - 60) / 35) * 6) : 77 + (((y - 60) / 35) * 10)) : y;
      const px = pad + (vx / 100) * sw;
      const py = pad + (vy / 100) * sh;
      const depthFactor = 0.72 + ((Math.max(60, Math.min(94, vy)) - 60) / 34) * 0.42;
      const boxW = Math.round(235 * depthFactor * (ch.scale || 1));
      const boxH = Math.round(boxW * 1.28);

      const img = await loadImage(window.PuppetRenderer.getPoseUrl(ch, 'idle'));
      if (img) {
        const s = Math.min(boxW / img.width, boxH / img.height);
        g.drawImage(img, px - (img.width * s) / 2, py - img.height * s, img.width * s, img.height * s);
      }
    }

    const a = document.createElement('a');
    a.href = c.toDataURL('image/png');
    a.download = `${villageSlug}-snapshot-${Date.now()}.png`;
    a.click();
  }

  // =========================================================================
  // 6. WebSockets & Event Wiring
  // =========================================================================
  let wsReconnectTimer = null;
  let stateWatchdogTimer = null;

  async function syncLatestStateQuietly() {
    if (!appState) return;
    try {
      const res = await fetch(`/api/state?village=${encodeURIComponent(villageSlug)}`, {
        cache: 'no-store',
        headers: stageAuthHeaders(),
      });
      if (!res.ok) return;
      const data = await res.json();
      const nextState = data.state;
      if (!nextState) return;
      if (data.policy) {
        latestPolicy = data.policy;
        updateHostControlsUi();
      }
      if (data.sharedControl) {
        latestSharedControl = data.sharedControl;
        updateHostLockUi();
        updateFollowFamilyUi();
      }
      if (data.presence) {
        livePresence = data.presence;
        updatePresenceUi(livePresence);
      }
      if (data.familySpot) {
        const spotChanged =
          !latestFamilySpot ||
          latestFamilySpot.districtId !== data.familySpot.districtId ||
          latestFamilySpot.interiorId !== data.familySpot.interiorId ||
          latestFamilySpot.updatedAt !== data.familySpot.updatedAt;
        latestFamilySpot = data.familySpot;
        if (
          spotChanged &&
          followFamily &&
          !isEmbed &&
          !(window.HolidayFeudStage && window.HolidayFeudStage.isActive())
        ) {
          applyFamilySpot(latestFamilySpot, { quiet: true });
        } else {
          updateFollowFamilyUi();
        }
      }

      const nextDistricts = data.catalog?.districts || data.districts;
      const nextZones = data.catalog?.zones || data.zones;
      if (nextDistricts && nextDistricts.length !== districts.length) {
        districts = nextDistricts;
        if (nextZones && catalog) catalog.zones = nextZones;
        renderDistricts();
      }

      const prevById = new Map((appState.characters || []).map((c) => [c.id, c]));
      const nextIds = new Set((nextState.characters || []).map((c) => c.id));
      let changed = false;

      for (const id of [...charDomMap.keys()]) {
        if (!nextIds.has(id)) {
          removeCharacterDom(id);
          changed = true;
        }
      }

      for (const ch of nextState.characters || []) {
        const prev = prevById.get(ch.id);
        if (!prev) {
          renderCharacter(ch, { isNew: true });
          changed = true;
        } else if (
          prev.updatedAt !== ch.updatedAt ||
          prev.heroUrl !== ch.heroUrl ||
          prev.sheetStatus !== ch.sheetStatus ||
          prev.scale !== ch.scale ||
          prev.inMemoryHalo !== ch.inMemoryHalo ||
          prev.heightMeta?.heightInches !== ch.heightMeta?.heightInches ||
          prev.x !== ch.x ||
          prev.y !== ch.y ||
          prev.zone !== ch.zone
        ) {
          renderCharacter(ch);
          changed = true;
        }
      }

      if (changed) {
        appState = nextState;
        updateGuestCounters();
        if (isInterior) arrangeInteriorCast();
        if (!isEmbed && window.HolidayFeudStage) window.HolidayFeudStage.refreshCast();
      }
      if (data.feudAccess) latestFeudAccess = data.feudAccess;
      if (data.feud && !isEmbed && window.HolidayFeudStage) {
        window.HolidayFeudStage.onSync(data.feud, data.feudAccess || latestFeudAccess);
      }
    } catch (_) {}
  }

  function scheduleWsReconnect() {
    if (wsReconnectTimer) return;
    const delays = [1200, 2000, 3200, 5000];
    const delay = delays[Math.min(wsRetryAttempt, delays.length - 1)];
    wsRetryAttempt += 1;
    wsReconnectTimer = setTimeout(() => {
      wsReconnectTimer = null;
      connectWs();
    }, delay);
  }

  function getStageSavedCharId() {
    if (presentationMode || isTvRoute) return '';
    try {
      return (
        window.FamilySocial?.getActiveCharId?.() ||
        localStorage.getItem(`hw_char_${villageSlug}`) ||
        ''
      );
    } catch (_) {
      return '';
    }
  }

  function sendStagePresenceLocation(overrides = {}) {
    if (!ws || ws.readyState !== 1) return;
    const curD = districts[activeDistrict] || districts[0];
    const isFeudOpen = Boolean(document.getElementById('feud-theater')?.classList.contains('is-active'));
    const savedCharId = overrides.charId !== undefined ? overrides.charId : getStageSavedCharId();
    try {
      ws.send(
        JSON.stringify({
          type: 'presence:location',
          charId: savedCharId,
          districtId: overrides.districtId !== undefined ? overrides.districtId : curD?.id || 'gingerbread',
          interiorId: overrides.interiorId !== undefined ? overrides.interiorId : isInterior ? activeInterior?.id || '' : '',
          activity: overrides.activity || (isFeudOpen ? 'feud' : 'village'),
          isPresentation: Boolean(document.body.classList.contains('presentation-mode') || presentationMode || isTvRoute),
          followingShared: overrides.followingShared !== undefined ? Boolean(overrides.followingShared) : Boolean(followFamily),
        })
      );
    } catch (_) {}
  }

  function connectWs() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const clientRole = presentationMode || isTvRoute ? 'tv' : 'stage';
    const sid = window.FamilySocial?.getSessionId?.() || '';
    const savedCharId = getStageSavedCharId();
    const qs = new URLSearchParams({ village: villageSlug, client: clientRole });
    if (sid) qs.set('sid', sid);
    if (savedCharId) qs.set('charId', savedCharId);
    if (presentationMode || isTvRoute) qs.set('presentation', '1');
    const curD = districts[activeDistrict] || districts[0];
    if (curD?.id) qs.set('districtId', curD.id);
    if (isInterior && activeInterior?.id) qs.set('interiorId', activeInterior.id);
    const sock = new WebSocket(`${proto}//${location.host}/ws?${qs.toString()}`);
    ws = sock;
    sock.onopen = () => {
      wsRetryAttempt = 0;
      if (tvReconnectNoticeTimer) {
        clearTimeout(tvReconnectNoticeTimer);
        tvReconnectNoticeTimer = null;
      }
      setReconnectingIndicator(false);
      sendStagePresenceLocation();
      if (wsWasDisconnected) {
        wsWasDisconnected = false;
        showBanner('✅ Reconnected to the family village!', 2600);
        recordSyncEvent('ws:reconnected', {});
      }
    };
    sock.onmessage = (evt) => {
      try { handleServerMessage(JSON.parse(evt.data)); } catch (_) {}
    };
    sock.onerror = () => {
      try { sock.close(); } catch (_) {}
    };
    sock.onclose = () => {
      if (ws === sock) ws = null;
      wsWasDisconnected = true;
      if (!tvReconnectNoticeTimer) {
        tvReconnectNoticeTimer = setTimeout(() => {
          tvReconnectNoticeTimer = null;
          if (!ws || ws.readyState !== WebSocket.OPEN) {
            setReconnectingIndicator(true, 'Reconnecting to the family village…');
          }
        }, 1800);
      }
      scheduleWsReconnect();
    };
    if (!stateWatchdogTimer) {
      stateWatchdogTimer = setInterval(() => {
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          connectWs();
        }
        syncLatestStateQuietly();
      }, 15000);
      window.addEventListener('offline', () => {
        wsWasDisconnected = true;
        setReconnectingIndicator(true, 'Connection paused — waiting to reconnect…');
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.close(); } catch (_) {}
        }
      });
      window.addEventListener('online', () => {
        wsRetryAttempt = 0;
        connectWs();
        syncLatestStateQuietly();
      });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
          connectWs();
          syncLatestStateQuietly();
        }
      });
    }
  }

  function handleServerMessage(msg) {
    if (msg.type === 'state:sync') {
      appState = msg.state;
      aiStatus = msg.ai || aiStatus;
      if (msg.policy) latestPolicy = msg.policy;
      if (msg.feudAccess) latestFeudAccess = msg.feudAccess;
      if (msg.districts) districts = msg.districts;
      if (msg.zones && catalog) catalog.zones = msg.zones;
      if (msg.sharedControl) {
        latestSharedControl = msg.sharedControl;
      }
      if (msg.presence) {
        livePresence = msg.presence;
        window.FamilySocial?.updatePresence?.(msg.presence);
        updatePresenceUi(livePresence);
      }
      if (Array.isArray(msg.pendingInvites) && window.FamilySocial) {
        msg.pendingInvites.forEach((inv) => window.FamilySocial.handleIncomingInvite(inv));
      }
      if (msg.familySpot) {
        latestFamilySpot = msg.familySpot;
      }
      renderDistricts();
      applyStageSettings();
      updateAiStatusUi();
      updateHostControlsUi();
      updateHostLockUi();
      updateFollowFamilyUi();
      const validIds = new Set(appState.characters.map((c) => c.id));
      for (const id of [...charDomMap.keys()]) if (!validIds.has(id)) removeCharacterDom(id);
      for (const ch of appState.characters) renderCharacter(ch);
      if (isInterior) arrangeInteriorCast();
      else gatherCastToDistrict(activeDistrict, { force: false });
      updateGuestCounters();
      if (msg.feudAccess) latestFeudAccess = msg.feudAccess;
      if (msg.feud && !isEmbed && window.HolidayFeudStage) {
        window.HolidayFeudStage.onSync(msg.feud, msg.feudAccess || latestFeudAccess);
      }
      if (msg.santaLiveState && !isEmbed && window.SantaLiveVoice?.onRemoteLiveState) {
        window.SantaLiveVoice.onRemoteLiveState(msg.santaLiveState);
      }
      if (
        followFamily &&
        latestFamilySpot &&
        !isEmbed &&
        !(window.HolidayFeudStage && window.HolidayFeudStage.isActive())
      ) {
        applyFamilySpot(latestFamilySpot, { quiet: true });
      }
      recordSyncEvent('state:sync', {
        characters: (appState?.characters || []).length,
        feudActive: Boolean(msg.feud?.active),
        familySpot: latestFamilySpot?.label || null,
        hostOnlyTravel: Boolean(latestSharedControl?.hostOnlyTravel),
      });
      return;
    }

    if (msg.type === 'santa:live-state' && msg.santaLiveState) {
      if (!isEmbed && window.SantaLiveVoice?.onRemoteLiveState) {
        window.SantaLiveVoice.onRemoteLiveState(msg.santaLiveState);
      }
      noteLiveFamilyActivity(msg.santaLiveState.active ? 'santa-live-active' : 'santa-live-ended');
      recordSyncEvent('santa:live-state', {
        active: Boolean(msg.santaLiveState.active),
        speakerName: msg.santaLiveState.speakerName || '',
      });
      return;
    }

    if (msg.type === 'presence:update' && msg.presence) {
      livePresence = msg.presence;
      window.FamilySocial?.updatePresence?.(msg.presence);
      updatePresenceUi(livePresence);
      updateFollowFamilyUi();
      const mapEl = document.getElementById('modal-world-map');
      if (mapEl && !mapEl.classList.contains('is-hidden')) {
        try { window._refreshStageWorldMap?.(); } catch (_) {}
      }
      recordSyncEvent('presence:update', livePresence);
      return;
    }

    if (msg.type === 'invite:received' && msg.invite && window.FamilySocial) {
      window.FamilySocial.handleIncomingInvite(msg.invite);
      return;
    }

    if (msg.type === 'invite:response' && window.FamilySocial) {
      window.FamilySocial.handleInviteResponse(msg);
      return;
    }

    if (msg.type === 'presence:joined' && msg.name) {
      if (msg.presence) {
        livePresence = msg.presence;
        window.FamilySocial?.updatePresence?.(msg.presence);
        updatePresenceUi(livePresence);
      }
      if (!isEmbed && !isDuplicateSyncEvent(msg.eventId)) {
        showBanner(`👋 ${msg.name} joined our family village!`, 3000);
        recordSyncEvent('presence:joined', { name: msg.name });
      }
      return;
    }

    if (msg.type === 'guestbook:added' && msg.entry) {
      if (!Array.isArray(appState.guestbook)) appState.guestbook = [];
      appState.guestbook = [msg.entry, ...appState.guestbook.filter((g) => g.id !== msg.entry.id)];
      if (!isEmbed && !isDuplicateSyncEvent(msg.eventId)) {
        noteLiveFamilyActivity('guestbook');
        showBanner(`💌 ${msg.entry.author || 'Family'} signed our Holiday Guestbook!`, 3400);
        recordSyncEvent('guestbook:added', { author: msg.entry.author || '' });
      }
      return;
    }

    if (msg.type === 'memory:added' && msg.memory) {
      if (!Array.isArray(appState.memories)) appState.memories = [];
      appState.memories = [msg.memory, ...appState.memories.filter((m) => m.id !== msg.memory.id)];
      if (!isEmbed && !isDuplicateSyncEvent(msg.eventId)) {
        noteLiveFamilyActivity('memory');
        showBanner(`📸 ${msg.memory.author || 'Family'} added a keepsake to our Picture Book!`, 3400);
        recordSyncEvent('memory:added', { id: msg.memory.id });
      }
      return;
    }

    if (msg.type === 'policy:updated' && msg.policy) {
      latestPolicy = msg.policy;
      updateHostControlsUi();
      return;
    }

    if (msg.type === 'feud:sync' && msg.feud) {
      if (msg.feudAccess) latestFeudAccess = msg.feudAccess;
      if (msg.feud.active) noteLiveFamilyActivity('feud');
      if (!isEmbed && window.HolidayFeudStage) {
        window.HolidayFeudStage.onSync(msg.feud, msg.feudAccess || latestFeudAccess);
      }
      recordSyncEvent('feud:sync', { active: Boolean(msg.feud.active), phase: msg.feud.phase });
      return;
    }

    if (msg.type === 'feud:reaction') {
      if (!isEmbed && window.HolidayFeudStage) window.HolidayFeudStage.onReaction(msg);
      return;
    }

    if (msg.type === 'feud:cue') {
      if (!isEmbed && window.HolidayFeudStage && window.HolidayFeudStage.onCue) {
        window.HolidayFeudStage.onCue(msg);
      }
      return;
    }

    if (msg.type === 'feud:audio') {
      if (!isEmbed && window.HolidayFeudStage && window.HolidayFeudStage.onAudio) {
        window.HolidayFeudStage.onAudio(msg);
      }
      return;
    }

    if (msg.type === 'district:added') {
      appState = msg.state;
      districts = msg.districts;
      if (catalog && msg.zones) catalog.zones = msg.zones;
      renderDistricts();
      if (followFamily) goToDistrict(msg.district.index, { quiet: true, fromSync: true });
      window.HolidayAudio.playArrival();
      spawnSparkleBurst(50, 45, 38);
      showBanner(`🌍 THE WORLD JUST GREW! Welcome to ${msg.district.emoji || '✨'} ${msg.district.name}!`, 5200);
      return;
    }

    if (msg.type === 'poster:created' && msg.poster) {
      appState = msg.state || appState;
      noteLiveFamilyActivity('poster-created');
      if (!isEmbed && !isDuplicateSyncEvent(msg.eventId)) openPosterReveal(msg.poster, { showVideo: false });
      return;
    }

    if (msg.type === 'poster:updated' && msg.poster) {
      appState = msg.state || appState;
      noteLiveFamilyActivity('poster-updated');
      if (!isEmbed && msg.premiereVideo && msg.poster.videoUrl && !isDuplicateSyncEvent(msg.eventId)) {
        openPosterReveal(msg.poster, { showVideo: true });
      }
      return;
    }

    if (msg.type === 'character:added') {
      appState.characters = appState.characters.filter((c) => c.id !== msg.character.id);
      appState.characters.push(msg.character);
      noteLiveFamilyActivity('character-added');
      renderCharacter(msg.character, { isNew: true });
      if (isInterior) arrangeInteriorCast();
      updateGuestCounters();
      if (!isEmbed && window.HolidayFeudStage) window.HolidayFeudStage.refreshCast();
      recordSyncEvent('character:added', { id: msg.character.id, name: msg.character.name });
      return;
    }

    if (msg.type === 'character:updated') {
      const prev = appState.characters.find((c) => c.id === msg.character.id);
      const zoneMoved = Boolean(prev && prev.zone !== msg.character.zone);
      if (zoneMoved) {
        const existingEntry = charDomMap.get(msg.character.id);
        if (existingEntry) {
          existingEntry.overridePos = null;
          existingEntry.overrideZone = null;
        }
      }
      const idx = appState.characters.findIndex((c) => c.id === msg.character.id);
      if (idx >= 0) appState.characters[idx] = msg.character;
      else appState.characters.push(msg.character);
      const celebrateText = msg.styleChanged
        ? `🎨 ${msg.character.name} transformed into ${msg.styleName || 'a brand-new art style'}!`
        : msg.outfitChanged
          ? `👕 ${msg.character.name} debuted a brand-new look!`
          : msg.reelReady
            ? `📱 ${msg.character.name}'s 9:16 Holiday Reel is ready!`
            : msg.model3dReady
              ? `🧊 ${msg.character.name}'s 3D Figurine is ready to spin!`
              : msg.sheetReady
                ? `✨ ${msg.character.name} unlocked 4-pose Animated Actions!`
                : null;
      if (celebrateText || msg.premiereVideo || zoneMoved) {
        noteLiveFamilyActivity('character-updated');
      }
      renderCharacter(msg.character, { celebrateText });
      if (isInterior) arrangeInteriorCast();
      updateGuestCounters();
      if (!isEmbed && window.HolidayFeudStage) window.HolidayFeudStage.refreshCast();

      // Auto-Premiere Talking / Living Holiday Movie on the Big TV!
      if (msg.premiereVideo && !isEmbed && !isDuplicateSyncEvent(msg.eventId)) {
        openPremiereVideo(msg.character);
      }
      return;
    }

    if (msg.type === 'character:removed') {
      appState.characters = appState.characters.filter((c) => c.id !== msg.id);
      removeCharacterDom(msg.id);
      updateGuestCounters();
      if (!isEmbed && window.HolidayFeudStage) window.HolidayFeudStage.refreshCast();
      return;
    }

    if (msg.type === 'character:action') {
      if (isDuplicateSyncEvent(msg.eventId)) return;
      triggerCharacterAction(msg.id, msg.action, msg.text, msg.targetId, {
        explicitTarget: msg.explicitTarget,
        targetName: msg.targetName,
        actorName: msg.actorName,
        delivery: msg.delivery,
      });
      recordSyncEvent('character:action', { id: msg.id, action: msg.action, targetId: msg.targetId || null });
      return;
    }

    if (msg.type === 'stage:settings') {
      appState = msg.state;
      applyStageSettings();
      return;
    }

    if (msg.type === 'stage:event') {
      if (isDuplicateSyncEvent(msg.eventId)) return;
      if (msg.event === 'shared-travel-lock' && msg.payload) {
        latestSharedControl = { ...latestSharedControl, ...msg.payload };
        updateHostLockUi();
        updateFollowFamilyUi();
        if (!isEmbed) {
          showBanner(
            latestSharedControl.hostOnlyTravel
              ? '🔒 Host is leading the family tour — tap any place to explore solo anytime!'
              : '🔓 Open family travel is ON — anyone can guide the family to a new spot!',
            3400
          );
        }
        recordSyncEvent('shared-travel-lock', latestSharedControl);
        return;
      }
      if (msg.event === 'follow-spot' && msg.payload) {
        latestFamilySpot = msg.payload;
        recordSyncEvent('follow-spot', { label: msg.payload.label, followed: followFamily });
        if (followFamily && !(window.HolidayFeudStage && window.HolidayFeudStage.isActive())) {
          applyFamilySpot(msg.payload, { quiet: false });
        } else {
          updateFollowFamilyUi();
          showBanner(`🌎 Family gathered at ${msg.payload.label} — tap Rejoin the Family to travel together!`, 3600);
        }
        return;
      }
      if (msg.event === 'sleigh') triggerSantaFlyby();
      if (msg.event === 'gift-drop') triggerGiftDrop(msg.payload || {});
      if (msg.event === 'snowball-fight') triggerSnowballFight();
      if (msg.event === 'dance-party' || msg.event === 'opry-jam') triggerOpryJam(msg.payload || {});
      if (msg.event === 'tree-sparkle') triggerTreeSparkle();
      recordSyncEvent(`stage:${msg.event}`, msg.payload || {});
      return;
    }

    if (msg.type === 'heirloom:added' && msg.heirloom) {
      if (!Array.isArray(appState.heirlooms)) appState.heirlooms = [];
      appState.heirlooms = [msg.heirloom, ...appState.heirlooms.filter((h) => h.id !== msg.heirloom.id)];
      renderInteriorHotspots();
      if (!document.getElementById('modal-heirloom')?.classList.contains('is-hidden')) renderHeirloomModal();
      showBanner(`🕯️ New family memory hung: ${msg.heirloom.title}`, 3400);
      return;
    }

    if (msg.type === 'heirloom:updated' && msg.heirloom) {
      if (!Array.isArray(appState.heirlooms)) appState.heirlooms = [];
      const idx = appState.heirlooms.findIndex((h) => h.id === msg.heirloom.id);
      if (idx >= 0) appState.heirlooms[idx] = { ...appState.heirlooms[idx], ...msg.heirloom };
      else appState.heirlooms.unshift(msg.heirloom);
      renderInteriorHotspots();
      if (!document.getElementById('modal-heirloom')?.classList.contains('is-hidden')) renderHeirloomModal();
      return;
    }

    if (msg.type === 'heirloom:removed' && msg.id) {
      appState.heirlooms = (appState.heirlooms || []).filter((h) => h.id !== msg.id);
      renderInteriorHotspots();
      if (!document.getElementById('modal-heirloom')?.classList.contains('is-hidden')) renderHeirloomModal();
      return;
    }

    if (msg.type === 'scavenger:progress' || msg.type === 'tree:lighting-celebration') {
      window.FamilyScavenger?.handleWsEvent?.(msg);
      if (msg.type === 'tree:lighting-celebration') {
        triggerTreeSparkle();
      }
      return;
    }
  }

  function getStageCreatorToken() {
    try {
      return (
        String(localStorage.getItem(`hw_creator_${villageSlug}`) || '').trim() ||
        String(localStorage.getItem(`gl_creator_token_${villageSlug}`) || '').trim()
      );
    } catch (_) {
      return '';
    }
  }

  function saveStageCreatorToken(tok) {
    const clean = String(tok || '').trim();
    if (!clean) return;
    try {
      localStorage.setItem(`hw_creator_${villageSlug}`, clean);
      localStorage.setItem(`gl_creator_token_${villageSlug}`, clean);
    } catch (_) {}
  }

  function renderHeirloomModal() {
    const all = appState?.heirlooms || [];
    const totalEl = document.getElementById('hl-total-count');
    if (totalEl) totalEl.textContent = String(all.length);

    let current = all.find((h) => h.id === activeHeirloomId) || all[0] || null;
    activeHeirloomId = current ? current.id : null;

    const activeView = document.getElementById('hl-active-view');
    const titleEl = document.getElementById('hl-title');
    const subEl = document.getElementById('hl-subtitle');
    const eyebrowEl = document.getElementById('hl-eyebrow');
    const frameEl = document.getElementById('hl-hero-frame');
    const storyEl = document.getElementById('hl-story');
    const candleCountEl = document.getElementById('hl-candle-count');
    const replaceLabel = document.getElementById('hl-replace-label');
    const stripEl = document.getElementById('hl-strip');

    if (current && activeView) {
      activeView.style.display = 'block';
      if (eyebrowEl) {
        eyebrowEl.textContent =
          current.kind === 'easter-egg'
            ? '☘️ Hidden Family Heirloom Easter Egg'
            : '🕯️ With Us in Spirit — Family Memory Frame';
      }
      if (titleEl) titleEl.textContent = current.title || 'Family Memory';
      if (subEl) subEl.textContent = [current.subtitle, current.author ? `Shared by ${current.author}` : ''].filter(Boolean).join(' • ');
      if (storyEl) storyEl.textContent = current.story || '';
      if (candleCountEl) candleCountEl.textContent = String(current.candles || 0);
      if (replaceLabel) {
        replaceLabel.style.display = latestRole !== 'book' && (latestIsHost || current.canReplacePhoto || current.replaceable) ? 'inline-flex' : 'none';
      }
      if (frameEl) {
        const hasHalo = Boolean(current.inMemoryHalo);
        frameEl.classList.toggle('heirloom-frame-halo', hasHalo);
        const haloMarkup = hasHalo
          ? '<div class="heirloom-halo-crest" aria-label="In Loving Memory">😇 Remembered with Love</div>'
          : '';
        frameEl.innerHTML = current.imageUrl
          ? `${haloMarkup}<img src="${escapeHtml(current.imageUrl)}" alt="${escapeHtml(current.title || 'Family heirloom')}" />`
          : `${haloMarkup}<div class="heirloom-empty-photo">🕯️ <strong>Reserved Heirloom Frame</strong><br/>Tap <strong>"📷 Upload / Swap Real Photo"</strong> below to place your authentic family photograph right inside this walnut &amp; brass frame.</div>`;
      }
    } else if (activeView) {
      activeView.style.display = 'none';
      if (titleEl) titleEl.textContent = '🕯️ With Us in Spirit';
      if (subEl) subEl.textContent = 'Honor loved ones who cannot be here in person with an authentic framed photo & memory.';
      const addForm = document.getElementById('hl-add-form');
      if (addForm) addForm.style.display = 'block';
    }

    if (stripEl) {
      stripEl.innerHTML = '';
      for (const item of all) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `heirloom-thumb-btn${item.id === activeHeirloomId ? ' is-active' : ''}`;
        btn.innerHTML = `
          ${
            item.imageUrl
              ? `<img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title)}" />`
              : `<div style="height:82px;border-radius:7px;background:#2a1b12;color:#f6d99a;display:flex;align-items:center;justify-content:center;font-size:24px">🕯️</div>`
          }
          <strong style="font-size:12px;color:var(--ink-brown);line-height:1.25">${item.inMemoryHalo ? '😇 ' : ''}${escapeHtml(item.title)}</strong>
          <small style="font-size:10.5px;color:var(--ink-soft)">🕯️ ${item.candles || 0} lit</small>
        `;
        btn.addEventListener('click', () => {
          activeHeirloomId = item.id;
          const st = document.getElementById('hl-action-status');
          if (st) st.textContent = '';
          renderHeirloomModal();
        });
        stripEl.appendChild(btn);
      }
    }
  }

  function openHeirloomModal(heirloomId = null, { openAddForm = false } = {}) {
    const all = appState?.heirlooms || [];
    if (heirloomId) {
      activeHeirloomId = heirloomId;
    } else if (isInterior && activeInterior) {
      const inRoom = all.find((h) => h.roomId === activeInterior.id);
      activeHeirloomId = inRoom ? inRoom.id : all[0]?.id || null;
    } else {
      activeHeirloomId = all[0]?.id || null;
    }
    const addForm = document.getElementById('hl-add-form');
    if (addForm) addForm.style.display = openAddForm || !all.length ? 'block' : 'none';
    const roomSel = document.getElementById('hl-new-room');
    if (roomSel && isInterior && activeInterior) {
      if ([...roomSel.options].some((o) => o.value === activeInterior.id)) roomSel.value = activeInterior.id;
    }
    const st = document.getElementById('hl-action-status');
    if (st) st.textContent = '';
    renderHeirloomModal();
    openModal('modal-heirloom');
  }

  function fireStageEvent(event, fallbackFn, payload = {}) {
    fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ village: villageSlug, event, payload }),
    })
      .then((r) => { if (!r.ok && fallbackFn) fallbackFn(); })
      .catch(() => { if (fallbackFn) fallbackFn(); });
  }

  function wireUi() {
    document.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', () => closeModal(btn.dataset.close)));
    document.querySelectorAll('.modal-backdrop').forEach((bg) => bg.addEventListener('click', (e) => { if (e.target === bg) closeModal(bg.id); }));

    const exitCurrentInterior = () => {
      window.HolidayAudio.playDoorKnock();
      goToDistrict(returnDistrictIdx);
    };
    document.getElementById('hotspot-exit')?.addEventListener('click', exitCurrentInterior);
    document.getElementById('btn-interior-exit')?.addEventListener('click', exitCurrentInterior);
    document.getElementById('btn-interior-memories')?.addEventListener('click', () => openHeirloomModal());

    // Heirloom Modal Controls ("With Us in Spirit")
    document.getElementById('btn-hl-toggle-add')?.addEventListener('click', () => {
      const f = document.getElementById('hl-add-form');
      if (f) f.style.display = f.style.display === 'none' ? 'block' : 'none';
    });

    document.getElementById('btn-hl-candle')?.addEventListener('click', async () => {
      if (!activeHeirloomId) return;
      const st = document.getElementById('hl-action-status');
      try {
        const res = await fetch(`/api/village/heirlooms/${encodeURIComponent(activeHeirloomId)}/candle?village=${encodeURIComponent(villageSlug)}`, {
          method: 'POST',
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not light candle');
        const idx = (appState.heirlooms || []).findIndex((h) => h.id === activeHeirloomId);
        if (idx >= 0) appState.heirlooms[idx] = { ...appState.heirlooms[idx], ...data.heirloom };
        window.HolidayAudio.playMemorialCandleMoment();
        renderHeirloomModal();
        if (st) st.textContent = '🕯️ Candle lit in loving memory. ✨';
      } catch (err) {
        if (st) st.textContent = `⚠️ ${err.message}`;
      }
    });

    document.getElementById('hl-replace-input')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !activeHeirloomId) return;
      const st = document.getElementById('hl-action-status');
      if (st) st.textContent = '📷 Framing your photograph...';
      try {
        const fd = new FormData();
        fd.append('photo', file);
        const headers = {};
        const tok = getStageCreatorToken();
        if (tok) headers['X-Creator-Token'] = tok;
        const res = await fetch(`/api/village/heirlooms/${encodeURIComponent(activeHeirloomId)}/photo?village=${encodeURIComponent(villageSlug)}`, {
          method: 'POST',
          headers,
          body: fd,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not update photo');
        const idx = (appState.heirlooms || []).findIndex((h) => h.id === activeHeirloomId);
        if (idx >= 0) appState.heirlooms[idx] = { ...appState.heirlooms[idx], ...data.heirloom };
        renderHeirloomModal();
        if (st) st.textContent = '✨ Photo framed cleanly!';
      } catch (err) {
        if (st) st.textContent = `⚠️ ${err.message}`;
      }
    });

    document.getElementById('hl-add-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('btn-hl-submit');
      const st = document.getElementById('hl-add-status');
      const title = document.getElementById('hl-new-title')?.value?.trim() || '';
      if (!title) return;
      btn.disabled = true;
      if (st) st.textContent = '🕯️ Framing your memory...';
      try {
        const fd = new FormData();
        fd.append('title', title);
        fd.append('subtitle', document.getElementById('hl-new-subtitle')?.value?.trim() || '');
        fd.append('roomId', document.getElementById('hl-new-room')?.value || 'gingerbread-hearth');
        fd.append('author', document.getElementById('hl-new-author')?.value?.trim() || 'Guest');
        fd.append('story', document.getElementById('hl-new-story')?.value?.trim() || '');
        fd.append('inMemoryHalo', document.getElementById('hl-new-halo')?.checked ? 'true' : 'false');
        const f = document.getElementById('hl-new-photo')?.files?.[0];
        if (f) fd.append('photo', f);
        const headers = {};
        const tok = getStageCreatorToken();
        if (tok) headers['X-Creator-Token'] = tok;
        const res = await fetch(`/api/village/heirlooms?village=${encodeURIComponent(villageSlug)}`, {
          method: 'POST',
          headers,
          body: fd,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not save memory');
        if (data.creatorToken) saveStageCreatorToken(data.creatorToken);
        if (!Array.isArray(appState.heirlooms)) appState.heirlooms = [];
        appState.heirlooms = [data.heirloom, ...appState.heirlooms.filter((h) => h.id !== data.heirloom.id)];
        activeHeirloomId = data.heirloom.id;
        e.target.reset();
        e.target.style.display = 'none';
        renderHeirloomModal();
        if (st) st.textContent = '';
        const actSt = document.getElementById('hl-action-status');
        if (actSt) actSt.textContent = '🕯️ Framed & hung in your Memory Wall and Picture Book!';
      } catch (err) {
        if (st) st.textContent = `⚠️ ${err.message}`;
      } finally {
        btn.disabled = false;
      }
    });

    btnPanLeft.addEventListener('click', () => { setAutoDirector(false); if (activeDistrict > 0) goToDistrict(activeDistrict - 1); });
    btnPanRight.addEventListener('click', () => { setAutoDirector(false); if (activeDistrict < districts.length - 1) goToDistrict(activeDistrict + 1); });
    btnDirector.addEventListener('click', () => setAutoDirector(!autoDirector));

    function showQrModal(mode = 'world') {
      const isFeud = mode === 'feud';
      const qrImg = document.getElementById('qr-big-img');
      const qrTitle = document.getElementById('qr-modal-title');
      const qrPill = document.getElementById('join-url-pill');
      const qrSrc = `/api/qr?village=${encodeURIComponent(villageSlug)}${isFeud ? '&tab=feud' : ''}`;
      if (qrImg) qrImg.src = qrSrc;
      if (qrTitle) {
        qrTitle.textContent = isFeud
          ? '🎯 Scan to Join Holiday Feud!'
          : `Join ${appState?.partyTitle || 'Holiday World'}! 🎄`;
      }
      if (qrPill && joinUrl) {
        qrPill.textContent = isFeud
          ? `${joinUrl}${joinUrl.includes('?') ? '&' : '?'}tab=feud`
          : joinUrl;
      }
      openModal('modal-qr');
    }
    window.__showHolidayQrModal = showQrModal;

    document.getElementById('qr-badge').addEventListener('click', () => showQrModal('world'));
    document.getElementById('btn-show-big-qr').addEventListener('click', () => showQrModal('world'));
    const santaBtn = document.getElementById('btn-santa-voice');
    if (santaBtn) {
      santaBtn.addEventListener('click', () => {
        setAutoDirector(false);
        if (window.SantaLiveVoice) window.SantaLiveVoice.toggle();
      });
    }
    document.getElementById('btn-feud').addEventListener('click', () => {
      setAutoDirector(false);
      window.HolidayAudio.playArrival();
      if (window.HolidayFeudStage) {
        window.HolidayFeudStage.open().catch((err) => {
          showBanner(`⚠️ ${err?.message || 'Could not open Holiday Feud'}`, 3400);
        });
      }
    });
    document.getElementById('btn-gifts').addEventListener('click', () => fireStageEvent('gift-drop', triggerGiftDrop));
    document.getElementById('btn-opry-jam').addEventListener('click', () =>
      fireStageEvent('opry-jam', triggerOpryJam, { danceStyle: 'honky-tonk' })
    );
    const ceiliBtn = document.getElementById('btn-ceili-dance');
    if (ceiliBtn) {
      ceiliBtn.classList.add('is-hidden');
    }
    document.getElementById('btn-snowball').addEventListener('click', () => fireStageEvent('snowball-fight', triggerSnowballFight));
    document.getElementById('btn-ai-poster').addEventListener('click', triggerAiGroupPoster);
    document.getElementById('btn-postcard').addEventListener('click', capturePostcard);

    const jukeboxBar = document.getElementById('jukebox-bar');
    const jukeboxNowLabel = document.getElementById('jukebox-now-label');
    const jukeboxLyricsPanel = document.getElementById('jukebox-lyrics-panel');
    const jukeboxLyricsTitle = document.getElementById('jukebox-lyrics-title');
    const jukeboxLyricsBody = document.getElementById('jukebox-lyrics-body');

    function showLyricsForTrack(trackKey) {
      const tracks = window.HolidayAudio.tracks || {};
      const t = tracks[trackKey] || window.HolidayAudio.getCurrentTrack?.();
      if (!t || !t.lyrics || !jukeboxLyricsPanel) return;
      jukeboxLyricsTitle.textContent = `🎤 ${t.emoji || '🎶'} ${t.label}`;
      jukeboxLyricsBody.textContent = t.lyrics;
      jukeboxLyricsPanel.classList.remove('is-hidden');
      jukeboxLyricsPanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    function renderJukeboxModal() {
      const listEl = document.getElementById('jukebox-track-list');
      const instEl = document.getElementById('jukebox-inst-row');
      if (!listEl || !window.HolidayAudio.getJukeboxTracks) return;
      const playing = window.HolidayAudio.musicPlaying;
      const activeKey = window.HolidayAudio.currentTrackKey;

      const buildTrackRow = (t, { featured = false, displayIndex = t.index } = {}) => {
        const isCurrent = playing && activeKey === t.key;
        const row = document.createElement('div');
        row.className = `jukebox-track-row${isCurrent ? ' is-playing' : ''}`;
        const titleText = featured
          ? `${t.emoji || '🎶'} ${t.shortLabel || t.label}`
          : `${displayIndex}. ${t.emoji || '🎶'} ${t.label}`;
        row.innerHTML = `
          <div class="jukebox-track-info">
            <div class="jukebox-track-title">${escapeHtml(titleText)}${t.durationLabel ? ` <small style="opacity:0.7;font-weight:700">(${escapeHtml(t.durationLabel)})</small>` : ''}</div>
            <div class="jukebox-track-sub">${escapeHtml(t.subtitle || '')}</div>
          </div>
        `;
        const acts = document.createElement('div');
        acts.className = 'jukebox-track-actions';

        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.className = `btn-festive ${isCurrent ? 'btn-pine' : 'btn-brass'}`;
        playBtn.style.cssText = 'padding:5px 11px;font-size:12px';
        playBtn.textContent = isCurrent ? '🔊 Playing' : '▶ Play';
        playBtn.onclick = () => {
          window.HolidayAudio.playTrack(t.key, { manual: true });
          syncAutoAreaBtn();
          renderJukeboxModal();
        };
        acts.appendChild(playBtn);

        if (t.lyrics) {
          const lyrBtn = document.createElement('button');
          lyrBtn.type = 'button';
          lyrBtn.className = 'btn-festive btn-cream';
          lyrBtn.style.cssText = 'padding:5px 10px;font-size:12px';
          lyrBtn.textContent = '🎤 Lyrics';
          lyrBtn.onclick = () => {
            if (!playing || activeKey !== t.key) window.HolidayAudio.playTrack(t.key, { manual: true });
            showLyricsForTrack(t.key);
            syncAutoAreaBtn();
            renderJukeboxModal();
          };
          acts.appendChild(lyrBtn);
        }
        row.appendChild(acts);
        return row;
      };

      listEl.innerHTML = '';
      const allTracks = window.HolidayAudio.getJukeboxTracks();
      let seq = 1;
      for (const t of allTracks) {
        listEl.appendChild(buildTrackRow(t, { featured: false, displayIndex: seq++ }));
      }

      if (instEl && window.HolidayAudio.getInstrumentalTracks) {
        instEl.innerHTML = '';
        for (const t of window.HolidayAudio.getInstrumentalTracks()) {
          const isCurrent = playing && activeKey === t.key;
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `btn-festive ${isCurrent ? 'btn-pine' : 'btn-cream'}`;
          b.style.cssText = 'padding:5px 10px;font-size:11.5px';
          b.textContent = `${t.emoji || '🎹'} ${t.label.replace(' (Instrumental)', '')}`;
          b.onclick = () => {
            window.HolidayAudio.playTrack(t.key, { manual: true });
            if (jukeboxLyricsPanel) jukeboxLyricsPanel.classList.add('is-hidden');
            syncAutoAreaBtn();
            renderJukeboxModal();
          };
          instEl.appendChild(b);
        }
      }
    }

    function syncAutoAreaBtn() {
      const autoBtn = document.getElementById('btn-jb-auto-area');
      if (!autoBtn || !window.HolidayAudio) return;
      const isAuto = window.HolidayAudio.autoDistrictMusic !== false;
      autoBtn.className = `btn-festive ${isAuto ? 'btn-pine' : 'btn-cream'}`;
      autoBtn.textContent = isAuto ? '🗺️ Auto by Place: ON' : '🔒 Track Locked';
      autoBtn.title = isAuto
        ? 'Music automatically switches to each location’s song as you explore (click to lock current track)'
        : 'Staying on current song while you explore (click to auto-switch by location)';
    }

    function syncJukeboxUi(playing, _trackKey, trackObj) {
      const t = trackObj || window.HolidayAudio.getCurrentTrack?.();
      btnMusic.classList.toggle('is-active', playing);
      btnMusic.textContent = playing ? '🎶 Jukebox' : '🎵 Music';
      if (jukeboxBar) {
        const feudOn = window.HolidayFeudStage && window.HolidayFeudStage.isActive();
        jukeboxBar.classList.toggle('is-hidden', !playing || isEmbed || feudOn);
      }
      if (jukeboxNowLabel && t) {
        jukeboxNowLabel.textContent = `🎶 ${t.emoji || ''} ${t.label}`;
      }
      const lyrMini = document.getElementById('btn-jb-lyrics');
      if (lyrMini) lyrMini.style.display = t?.lyrics ? '' : 'none';
      syncAutoAreaBtn();
      const modal = document.getElementById('modal-jukebox');
      if (modal && !modal.classList.contains('is-hidden')) {
        renderJukeboxModal();
      }
    }

    if (typeof window.HolidayAudio.onMusicChange === 'function') {
      window.HolidayAudio.onMusicChange((playing, trackKey, trackObj) => {
        syncJukeboxUi(playing, trackKey, trackObj);
      });
    }

    btnMusic.addEventListener('click', () => {
      if (!window.HolidayAudio.musicPlaying) {
        window.HolidayAudio.startMusic(currentLocationTrackTarget(), currentLocationTrackMeta());
        showBanner(`🎶 Now Playing: ${window.HolidayAudio.getCurrentTrack().label}`, 3400);
      } else {
        syncAutoAreaBtn();
        renderJukeboxModal();
        openModal('modal-jukebox');
      }
    });

    document.getElementById('btn-jb-auto-area')?.addEventListener('click', () => {
      if (!window.HolidayAudio || typeof window.HolidayAudio.setAutoDistrictMusic !== 'function') return;
      const next = window.HolidayAudio.autoDistrictMusic === false;
      window.HolidayAudio.setAutoDistrictMusic(next, currentLocationTrackTarget(), currentLocationTrackMeta());
      syncAutoAreaBtn();
      renderJukeboxModal();
      showBanner(
        next
          ? `🗺️ Location Soundtracks ON — now playing ${window.HolidayAudio.getCurrentTrack().label}`
          : '🔒 Staying on this song while you explore!',
        2800
      );
    });

    document.getElementById('btn-jb-prev')?.addEventListener('click', () => {
      window.HolidayAudio.prevTrack();
      showBanner(`⏮ ${window.HolidayAudio.getCurrentTrack().label}`, 2400);
    });
    document.getElementById('btn-jb-next')?.addEventListener('click', () => {
      window.HolidayAudio.nextTrack();
      showBanner(`⏭ ${window.HolidayAudio.getCurrentTrack().label}`, 2400);
    });
    document.getElementById('btn-jb-open')?.addEventListener('click', () => {
      syncAutoAreaBtn();
      renderJukeboxModal();
      openModal('modal-jukebox');
    });
    document.getElementById('btn-jb-lyrics')?.addEventListener('click', () => {
      syncAutoAreaBtn();
      renderJukeboxModal();
      openModal('modal-jukebox');
      showLyricsForTrack(window.HolidayAudio.currentTrackKey);
    });
    document.getElementById('btn-jb-stop')?.addEventListener('click', () => {
      window.HolidayAudio.stopMusic();
    });
    document.getElementById('btn-jb-modal-stop')?.addEventListener('click', () => {
      window.HolidayAudio.stopMusic();
      renderJukeboxModal();
    });
    document.getElementById('btn-jb-modal-next')?.addEventListener('click', () => {
      window.HolidayAudio.nextTrack();
      renderJukeboxModal();
    });
    document.getElementById('btn-jb-close-lyrics')?.addEventListener('click', () => {
      if (jukeboxLyricsPanel) jukeboxLyricsPanel.classList.add('is-hidden');
    });
    const volSlider = document.getElementById('jukebox-volume');
    if (volSlider) {
      volSlider.addEventListener('input', () => {
        window.HolidayAudio.setVolume(Number(volSlider.value) / 100);
      });
    }

    const VILLAGE_MAP_COORDS = {
      gingerbread: { x: 18, y: 37 },
      ranch: { x: 42, y: 29 },
      chalet: { x: 82, y: 36 },
      workshop: { x: 53, y: 55 },
      nashville: { x: 21, y: 74 },
      rink: { x: 53, y: 84 },
      express: { x: 80, y: 69 },
    };
    const VILLAGE_LOOP_ORDER = ['gingerbread', 'ranch', 'chalet', 'express', 'rink', 'nashville', 'workshop'];

    function isVillageDistrict(d) {
      if (!d) return false;
      if (typeof d.isVillage === 'boolean') return d.isVillage;
      return Boolean(VILLAGE_MAP_COORDS[String(d.id || '').toLowerCase()]);
    }

    function buildSleighRouteOverlaySvg(pinPoints) {
      if (!Array.isArray(pinPoints) || pinPoints.length < 2) return '';
      const toSvg = (pt) => ({ x: Math.round(pt.x * 10), y: Math.round(pt.y * 5.62) });
      const pts = pinPoints.map(toSvg);
      let d = `M ${pts[0].x} ${pts[0].y}`;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const mx = Math.round((a.x + b.x) / 2);
        const dx = Math.abs(b.x - a.x);
        const lift = Math.min(34, Math.max(12, Math.round(dx * 0.1)));
        const my = Math.max(36, Math.round((a.y + b.y) / 2 - lift));
        d += ` Q ${mx} ${my} ${b.x} ${b.y}`;
      }
      return `
        <defs>
          <filter id="trailGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="2.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <path d="${d}" fill="none" stroke="rgba(16, 22, 34, 0.36)" stroke-width="5" stroke-dasharray="9 9" stroke-linecap="round" />
        <path d="${d}" fill="none" stroke="#fae1a3" stroke-width="2.3" stroke-dasharray="9 9" stroke-linecap="round" opacity="0.86" filter="url(#trailGlow)" />
      `;
    }

    function openMapPinDrawer() {
      const drawer = document.getElementById('map-pin-drawer');
      if (!drawer) return;
      drawer.classList.remove('is-hidden');
      const statusEl = document.getElementById('map-expand-status');
      if (statusEl) statusEl.textContent = '';
      const inp = document.getElementById('map-expand-title');
      if (inp) setTimeout(() => { inp.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); inp.focus(); }, 100);
    }

    function closeMapPinDrawer() {
      const drawer = document.getElementById('map-pin-drawer');
      if (drawer) drawer.classList.add('is-hidden');
    }

    let preferredMapViewMode = null;

    function applyMapViewMode(mode) {
      const listEl = document.getElementById('postcard-destination-list');
      const artWrap = document.getElementById('postcard-map-art-wrap');
      const interiorsBar = document.getElementById('postcard-map-interiors');
      const hometownsSec = document.getElementById('postcard-hometowns-section');
      const btnList = document.getElementById('btn-map-view-list');
      const btnArt = document.getElementById('btn-map-view-art');
      const useList = mode === 'list';

      if (listEl) listEl.classList.toggle('is-hidden', !useList);
      if (artWrap) artWrap.classList.toggle('is-hidden', useList);
      if (interiorsBar) interiorsBar.style.display = useList ? 'none' : interiorsBar.dataset.hasRooms === '1' ? 'flex' : 'none';
      if (hometownsSec) hometownsSec.style.display = useList ? 'none' : hometownsSec.dataset.hasItems === '1' ? 'block' : 'none';
      if (btnList) {
        btnList.classList.toggle('is-active', useList);
        btnList.setAttribute('aria-selected', useList ? 'true' : 'false');
      }
      if (btnArt) {
        btnArt.classList.toggle('is-active', !useList);
        btnArt.setAttribute('aria-selected', !useList ? 'true' : 'false');
      }
      if (!useList) {
        requestAnimationFrame(() => decollideMapPins());
      }
    }

    function decollideMapPins() {
      const canvas = document.getElementById('postcard-map-canvas');
      const pinsEl = document.getElementById('postcard-map-pins');
      if (!canvas || !pinsEl) return;
      const cRect = canvas.getBoundingClientRect();
      if (cRect.width < 80 || cRect.height < 60) return;
      const pins = [...pinsEl.querySelectorAll('.map-pin')];
      if (!pins.length) return;

      const isCompact = window.innerWidth <= 680;
      const pad = isCompact ? 12 : 10;
      const sepGap = isCompact ? 12 : 8;
      const boxes = pins.map((el) => {
        const cxPct = parseFloat(el.dataset.origX || el.style.left) || 50;
        const cyPct = parseFloat(el.dataset.origY || el.style.top) || 50;
        el.style.left = `${cxPct}%`;
        el.style.top = `${cyPct}%`;
        const r = el.getBoundingClientRect();
        return {
          el,
          cx: (cxPct / 100) * cRect.width,
          cy: (cyPct / 100) * cRect.height,
          hw: Math.max(17, r.width / 2),
          hh: Math.max(17, r.height / 2),
        };
      });

      const clampBox = (b) => {
        b.cx = Math.max(b.hw + pad, Math.min(cRect.width - b.hw - pad, b.cx));
        b.cy = Math.max(b.hh + pad, Math.min(cRect.height - b.hh - pad, b.cy));
      };
      boxes.forEach(clampBox);

      for (let iter = 0; iter < 24; iter++) {
        let moved = false;
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i];
            const b = boxes[j];
            const dx = b.cx - a.cx;
            const dy = b.cy - a.cy;
            const minX = a.hw + b.hw + sepGap;
            const minY = a.hh + b.hh + sepGap;
            const ox = minX - Math.abs(dx);
            const oy = minY - Math.abs(dy);
            if (ox > 0 && oy > 0) {
              moved = true;
              if (ox < oy) {
                const push = (ox / 2 + 1) * (dx >= 0 ? 1 : -1);
                a.cx -= push;
                b.cx += push;
              } else {
                const push = (oy / 2 + 1) * (dy >= 0 ? 1 : -1);
                a.cy -= push;
                b.cy += push;
              }
              clampBox(a);
              clampBox(b);
            }
          }
        }
        if (!moved) break;
      }

      for (const b of boxes) {
        b.el.style.left = `${((b.cx / cRect.width) * 100).toFixed(2)}%`;
        b.el.style.top = `${((b.cy / cRect.height) * 100).toFixed(2)}%`;
      }
    }

    function classifyDestinationRegion(d) {
      if (isVillageDistrict(d)) return 'village';
      const hint = `${d.id || ''} ${d.name || ''} ${d.shortName || ''}`.toLowerCase();
      if (/hoboken|nashville|usa|hudson/.test(hint)) return 'usa';
      return 'custom';
    }

    function renderWorldPostcardMap() {
      const artEl = document.getElementById('postcard-map-art');
      const svgEl = document.getElementById('postcard-map-svg');
      const pinsEl = document.getElementById('postcard-map-pins');
      const legendStripEl = document.getElementById('postcard-mobile-pin-legend');
      const destListEl = document.getElementById('postcard-destination-list');
      const countEl = document.getElementById('map-modal-count');
      const legendEl = document.getElementById('postcard-map-legend');
      const titleEl = document.getElementById('map-modal-title');
      const subEl = document.getElementById('map-modal-sub');
      const interiorsBar = document.getElementById('postcard-map-interiors');
      const hometownsSec = document.getElementById('postcard-hometowns-section');
      const hometownsGrid = document.getElementById('postcard-hometowns-grid');
      const hometownsTitle = document.getElementById('postcard-hometowns-title');
      const hometownsSub = document.getElementById('postcard-hometowns-sub');
      const pinTownBtn = document.getElementById('btn-map-pin-town');
      if (!pinsEl) return;

      const btnList = document.getElementById('btn-map-view-list');
      const btnArt = document.getElementById('btn-map-view-art');
      if (btnList && !btnList.dataset.wired) {
        btnList.dataset.wired = '1';
        btnList.addEventListener('click', () => {
          preferredMapViewMode = 'list';
          applyMapViewMode('list');
        });
      }
      if (btnArt && !btnArt.dataset.wired) {
        btnArt.dataset.wired = '1';
        btnArt.addEventListener('click', () => {
          preferredMapViewMode = 'art';
          applyMapViewMode('art');
        });
      }

      const allRooms = getAllEnterableInteriors();
      const canPinHometown = canPinCustomHometown();
      const chars = appState?.characters || [];

      const villageItems = [];
      const realWorldItems = [];
      districts.forEach((d, idx) => {
        if (isVillageDistrict(d)) villageItems.push({ d, idx });
        else realWorldItems.push({ d, idx });
      });

      // Always render the cohesive 7-landmark Storybook Holiday Village map canvas
      if (artEl) {
        artEl.src = '/assets/maps/postcard-village-v2.jpg';
      }

      if (titleEl) {
        titleEl.textContent = `🗺️ ${appState?.partyTitle || 'Holiday World'} — Destinations & Map`;
      }
      if (countEl) {
        const destWord = districts.length === 1 ? 'destination' : 'destinations';
        const roomWord = allRooms.length === 1 ? 'cozy room' : 'cozy rooms';
        countEl.textContent = `${districts.length} ${destWord} • ${allRooms.length} ${roomWord}`;
      }
      if (subEl) {
        subEl.textContent = 'Pick any town or cozy room from the Destination List or Illustrated Map — green badges show where guests are online now!';
      }
      if (pinTownBtn) {
        pinTownBtn.style.display = canPinHometown ? '' : 'none';
      }
      if (!canPinHometown) closeMapPinDrawer();

      // 0. Render Straightforward Grouped Destination List (Primary default on mobile; 1-tap toggle on desktop!)
      if (destListEl) {
        destListEl.innerHTML = '';
        const groups = [
          { key: 'village', title: '🎄 Holiday Village', items: [] },
          { key: 'usa', title: '🏙️ Featured Stops', items: [] },
          { key: 'custom', title: '✈️ Custom Destinations', items: [] },
        ];
        const byKey = new Map(groups.map((g) => [g.key, g]));
        districts.forEach((d, idx) => {
          const gKey = classifyDestinationRegion(d);
          (byKey.get(gKey) || groups[0]).items.push({ d, idx });
        });

        for (const grp of groups) {
          if (!grp.items.length) continue;
          const sec = document.createElement('div');
          sec.className = 'map-dest-group';
          const h = document.createElement('h3');
          h.className = 'map-dest-group-head';
          h.textContent = `${grp.title} (${grp.items.length})`;
          sec.appendChild(h);

          const grid = document.createElement('div');
          grid.className = 'map-dest-grid';

          for (const { d, idx } of grp.items) {
            const locPres = livePresence?.byLocation?.[d.id] || null;
            const liveTotal = Number(locPres?.activeCount || 0) + Number(locPres?.spectatorCount || 0);
            const liveNames = locPres?.activePeople?.length ? window.FamilySocial?.formatNamesShort?.(locPres.activePeople, 2) || '' : '';
            const charCount = chars.filter((c) => districtIndexForX(c.x) === idx).length;
            const isHere = !isInterior && activeDistrict === idx;
            const rooms = allRooms.filter((rm) => rm.parentDistrictIdx === idx);

            const card = document.createElement('div');
            card.className = `map-dest-card${isHere ? ' is-active' : ''}`;

            const mainRow = document.createElement('div');
            mainRow.className = 'map-dest-main';
            const thumb = d.image
              ? `<img class="map-dest-thumb" src="${escapeHtml(d.image)}" alt="" />`
              : `<div class="map-dest-thumb" style="display:grid;place-items:center;font-size:20px">${escapeHtml(d.emoji || '🎄')}</div>`;
            const metaText =
              liveTotal > 0
                ? `🟢 ${liveNames || `${liveTotal} online here`}`
                : rooms.length > 0
                  ? `🚪 ${rooms.length} cozy ${rooms.length === 1 ? 'room' : 'rooms'}${charCount > 0 ? ` · ${charCount} miniatures` : ''}`
                  : charCount > 0
                    ? `${charCount} ${charCount === 1 ? 'miniature' : 'miniatures'} here`
                    : 'Ready to explore';
            mainRow.innerHTML = `${thumb}<div class="map-dest-info"><div class="map-dest-name">${escapeHtml(d.emoji || '')} ${escapeHtml(d.name || d.shortName)}</div><div class="map-dest-meta${liveTotal > 0 ? ' is-live' : ''}">${escapeHtml(metaText)}</div></div>`;

            const goBtn = document.createElement('button');
            goBtn.type = 'button';
            goBtn.className = 'map-dest-go';
            goBtn.textContent = isHere ? '✓ Here' : 'Go Here →';
            goBtn.addEventListener('click', () => {
              setAutoDirector(false);
              goToDistrict(idx);
              closeModal('modal-world-map');
              showBanner(`🗺️ Arrived in ${d.name || d.shortName}! ✨`, 2800);
            });
            mainRow.appendChild(goBtn);
            card.appendChild(mainRow);

            if (rooms.length) {
              const roomRow = document.createElement('div');
              roomRow.className = 'map-dest-rooms';
              for (const rm of rooms) {
                const rb = document.createElement('button');
                rb.type = 'button';
                const rmActive = isInterior && activeInterior?.id === rm.id;
                rb.className = `map-dest-room-btn${rmActive ? ' is-active' : ''}`;
                rb.textContent = `${rm.emoji || '🚪'} ${rm.shortName || rm.name}`;
                rb.addEventListener('click', () => {
                  setAutoDirector(false);
                  window.HolidayAudio.playDoorKnock();
                  enterInterior(rm, idx);
                  closeModal('modal-world-map');
                });
                roomRow.appendChild(rb);
              }
              card.appendChild(roomRow);
            }
            grid.appendChild(card);
          }
          sec.appendChild(grid);
          destListEl.appendChild(sec);
        }
      }

      // 1. Render Christmas Village pins squarely over their painted storybook landmarks (with automatic mobile/desktop de-collision!)
      pinsEl.innerHTML = '';
      if (legendStripEl) legendStripEl.innerHTML = '';
      const fallbackVillageSlots = [
        { x: 18, y: 34 },
        { x: 46, y: 26 },
        { x: 80, y: 34 },
        { x: 52, y: 54 },
        { x: 20, y: 74 },
        { x: 52, y: 82 },
        { x: 80, y: 72 },
      ];
      let fbSlot = 0;
      const pinCoordById = new Map();
      let pinNum = 0;

      for (const { d, idx } of villageItems) {
        pinNum += 1;
        const key = String(d.id || '').toLowerCase();
        const coords = VILLAGE_MAP_COORDS[key] || fallbackVillageSlots[fbSlot++ % fallbackVillageSlots.length];
        pinCoordById.set(key, coords);
        const charCount = chars.filter((c) => districtIndexForX(c.x) === idx).length;
        const roomCount = (Array.isArray(d.interiors) ? d.interiors.length : 0) + (d.id === 'gingerbread' ? 1 : 0);
        const thumbUrl = d.image || '';

        const pin = document.createElement('button');
        pin.type = 'button';
        const locPres = livePresence?.byLocation?.[d.id] || null;
        const livePeople = locPres?.activePeople || [];
        const liveTotal = Number(locPres?.activeCount || 0) + Number(locPres?.spectatorCount || 0);
        const isPinActive = !isInterior && activeDistrict === idx;
        pin.className = `map-pin${isPinActive ? ' is-active' : ''}`;
        pin.dataset.origX = String(coords.x);
        pin.dataset.origY = String(coords.y);
        pin.style.left = `${coords.x}%`;
        pin.style.top = `${coords.y}%`;
        pin.dataset.districtIndex = String(idx);
        pin.setAttribute('aria-label', `${d.name || d.shortName}${liveTotal > 0 ? ` (${liveTotal} online)` : ''}`);
        const medallionHtml = thumbUrl
          ? `<span class="map-pin-medallion"><img class="map-pin-thumb" src="${escapeHtml(thumbUrl)}" alt="" /></span>`
          : `<span class="map-pin-medallion">${escapeHtml(d.emoji || '📍')}</span>`;
        const liveAvatars = livePeople.length ? window.FamilySocial?.renderAvatarStackHtml?.(livePeople, 2) || '' : '';
        const liveNames = livePeople.length ? window.FamilySocial?.formatNamesShort?.(livePeople, 2) || '' : '';
        const liveColor = isPinActive ? '#114a28' : '#9ef2bc';
        const subHtml =
          liveTotal > 0
            ? `<span class="map-pin-sub" style="color:${liveColor};font-weight:800">🟢 ${escapeHtml(liveNames || `${liveTotal} online`)}</span>`
            : roomCount > 0
              ? `<span class="map-pin-sub">🚪 ${roomCount} ${roomCount === 1 ? 'cozy room' : 'cozy rooms'}</span>`
              : '';
        pin.innerHTML = `<span class="map-pin-num" aria-hidden="true">${pinNum}</span>${medallionHtml}<span class="map-pin-text"><span class="map-pin-name">${escapeHtml(d.shortName || d.name)}</span>${subHtml}</span>${
          liveTotal > 0
            ? `<span class="map-pin-count" style="background:#1c7c4a;color:#fff" title="${liveTotal} family ${liveTotal === 1 ? 'member' : 'members'} online here right now">🟢 ${liveTotal}</span>`
            : charCount > 0
              ? `<span class="map-pin-count" title="${charCount} saved ${charCount === 1 ? 'miniature' : 'miniatures'} parked here">${charCount}</span>`
              : ''
        }${liveAvatars}`;
        const goPin = () => {
          setAutoDirector(false);
          goToDistrict(idx);
          closeModal('modal-world-map');
          showBanner(`🗺️ Arrived in ${d.name || d.shortName}! ✨`, 2800);
        };
        pin.addEventListener('click', goPin);
        pinsEl.appendChild(pin);

        if (legendStripEl) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = `map-legend-chip${isPinActive ? ' is-active' : ''}`;
          chip.innerHTML = `<span class="map-legend-num">${pinNum}</span><span>${escapeHtml(d.shortName || d.name)}</span>${liveTotal > 0 ? `<span style="color:#1b8a4b">●${liveTotal}</span>` : ''}`;
          chip.addEventListener('click', goPin);
          legendStripEl.appendChild(chip);
        }
      }

      // Live "Family Here Now" banner inside Postcard Map
      const mapHereBody = document.getElementById('stage-map-family-here-body');
      if (mapHereBody) {
        const pg = livePresence?.primaryGathering || null;
        if (pg) {
          const avs = window.FamilySocial?.renderAvatarStackHtml?.(pg.participants || [], 5) || '';
          mapHereBody.innerHTML = `<div style="display:flex;align-items:center;gap:9px;flex-wrap:wrap">${avs}<span>${escapeHtml(pg.emoji || '🎄')} ${escapeHtml(pg.headline)}</span></div>`;
        } else {
          mapHereBody.textContent = '🎄 Quiet right now — tap any glowing destination below or invite family over!';
        }
      }
      window._refreshStageWorldMap = renderWorldPostcardMap;

      // Smooth, non-crossing clockwise golden sleigh route connecting only existing village pins
      const orderedRoute = [];
      for (const id of VILLAGE_LOOP_ORDER) {
        if (pinCoordById.has(id)) orderedRoute.push(pinCoordById.get(id));
      }
      if (svgEl) {
        svgEl.innerHTML = buildSleighRouteOverlaySvg(orderedRoute);
      }

      // 2. Cozy Village Rooms quick-enter bar (Gingerbread Hearth, Santa's Workshop Floor, Fireside Cocoa Lounge)
      const villageRooms = allRooms.filter((rm) => {
        const parent = districts[rm.parentDistrictIdx ?? 0];
        return !parent || isVillageDistrict(parent);
      });
      if (interiorsBar) {
        interiorsBar.dataset.hasRooms = villageRooms.length > 0 ? '1' : '0';
        if (villageRooms.length > 0) {
          interiorsBar.style.display = 'flex';
          interiorsBar.innerHTML = '<span class="map-interiors-label">🚪 Step Inside Village Rooms:</span>';
          for (const room of villageRooms) {
            const parentD = districts[room.parentDistrictIdx ?? 0];
            const rmLiveCount = Number(livePresence?.byLocation?.[parentD?.id]?.rooms?.[room.id]?.activeCount || 0);
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `btn-festive ${isInterior && activeInterior?.id === room.id ? 'btn-brass' : 'btn-cream'}`;
            b.style.cssText = 'padding:6px 11px;font-size:12.5px;min-height:38px';
            b.textContent = `${room.emoji || '🚪'} ${room.shortName || room.name}${rmLiveCount > 0 ? ` • 🟢 ${rmLiveCount}` : ''}`;
            b.addEventListener('click', () => {
              setAutoDirector(false);
              window.HolidayAudio.playDoorKnock();
              enterInterior(room, room.parentDistrictIdx ?? activeDistrict);
              closeModal('modal-world-map');
            });
            interiorsBar.appendChild(b);
          }
        } else {
          interiorsBar.style.display = 'none';
        }
      }

      // 3. Dedicated Vintage Real-World Postcards & Family Hometowns Tray (zero geography distortion or pin overlap!)
      if (hometownsSec && hometownsGrid) {
        const showHometowns = realWorldItems.length > 0 || canPinHometown;
        hometownsSec.dataset.hasItems = showHometowns ? '1' : '0';
        if (showHometowns) {
          hometownsSec.style.display = 'block';
          if (hometownsTitle) {
            hometownsTitle.textContent =
              realWorldItems.length > 0
                ? `✈️ Family Hometowns & Real-World Postcards (${realWorldItems.length})`
                : '✈️ Pin Your Family Hometown Postcard';
          }
          if (hometownsSub) {
            hometownsSub.textContent =
              realWorldItems.length > 0
                ? 'Tap any postcard to visit, see who’s online right now, or invite family over'
                : 'Add a meaningful city, cabin, or holiday spot to your keepsake map';
          }
          hometownsGrid.innerHTML = '';

          for (const { d, idx } of realWorldItems) {
            const charCount = chars.filter((c) => districtIndexForX(c.x) === idx).length;
            const locPres = livePresence?.byLocation?.[d.id] || null;
            const livePeople = locPres?.activePeople || [];
            const liveTotal = Number(locPres?.activeCount || 0) + Number(locPres?.spectatorCount || 0);
            const rooms = Array.isArray(d.interiors) ? d.interiors : [];
            const isActiveDist = !isInterior && activeDistrict === idx;

            const card = document.createElement('div');
            card.className = `hometown-postcard${isActiveDist ? ' is-active' : ''}`;
            card.dataset.districtIndex = String(idx);

            const liveAvatarsHtml = livePeople.length ? window.FamilySocial?.renderAvatarStackHtml?.(livePeople, 3) || '' : '';
            const liveTextHtml =
              liveTotal > 0
                ? `<div style="display:flex;align-items:center;gap:6px;margin-top:4px;font-size:12px;font-weight:800;color:#145232">${liveAvatarsHtml}<span>🟢 ${escapeHtml(window.FamilySocial?.formatNamesShort?.(livePeople, 2) || `${liveTotal} online`)}</span></div>`
                : `<div style="margin-top:4px;font-size:11.5px;color:#6c5339">${charCount > 0 ? `${charCount} saved ${charCount === 1 ? 'miniature' : 'miniatures'} · ` : ''}Nobody online yet</div>`;

            const mainBtn = document.createElement('button');
            mainBtn.type = 'button';
            mainBtn.className = 'hometown-postcard-main';
            mainBtn.innerHTML = `
              <div class="hometown-postcard-thumb-wrap">
                ${d.image ? `<img class="hometown-postcard-thumb" src="${escapeHtml(d.image)}" alt="${escapeHtml(d.name || d.shortName)}" loading="lazy" />` : ''}
                <span class="hometown-postcard-stamp">${escapeHtml(d.emoji || '✈️')} ${isActiveDist ? '📍 YOU ARE HERE' : 'POSTCARD'}</span>
                ${liveTotal > 0 ? `<span class="hometown-postcard-count" style="background:#1c7c4a">🟢 ${liveTotal} live</span>` : charCount > 0 ? `<span class="hometown-postcard-count">${charCount} saved</span>` : ''}
              </div>
              <div class="hometown-postcard-body">
                <div class="hometown-postcard-title">${escapeHtml(d.shortName || d.name)}</div>
                ${liveTextHtml}
              </div>
            `;
            mainBtn.addEventListener('click', () => {
              setAutoDirector(false);
              goToDistrict(idx);
              closeModal('modal-world-map');
              showBanner(`✈️ Arrived in ${d.name || d.shortName}! ✨`, 2800);
            });
            card.appendChild(mainBtn);

            const inviteRow = document.createElement('div');
            inviteRow.style.cssText = 'display:flex;gap:6px;padding:0 8px 6px';
            const invBtn = document.createElement('button');
            invBtn.type = 'button';
            invBtn.className = 'hometown-room-pill';
            invBtn.style.cssText = 'flex:1;justify-content:center;font-weight:800;min-height:34px';
            invBtn.textContent = '📣 Invite Family Here';
            invBtn.addEventListener('click', (ev) => {
              ev.stopPropagation();
              closeModal('modal-world-map');
              window.FamilySocial?.openInviteModal?.({
                districtId: d.id,
                districtName: d.shortName || d.name,
                interiorId: '',
                activity: 'village',
              });
            });
            inviteRow.appendChild(invBtn);
            card.appendChild(inviteRow);

            if (rooms.length > 0) {
              const roomsWrap = document.createElement('div');
              roomsWrap.className = 'hometown-postcard-rooms';
              for (const rm of rooms) {
                const rmLive = Number(locPres?.rooms?.[rm.id]?.activeCount || 0);
                const pill = document.createElement('button');
                pill.type = 'button';
                pill.className = `hometown-room-pill${isInterior && activeInterior?.id === rm.id ? ' is-active' : ''}`;
                pill.textContent = `${rm.emoji || '🚪'} ${rm.shortName || rm.name}${rmLive > 0 ? ` • 🟢 ${rmLive}` : ''}`;
                pill.addEventListener('click', (ev) => {
                  ev.stopPropagation();
                  setAutoDirector(false);
                  window.HolidayAudio.playDoorKnock();
                  enterInterior(rm, idx);
                  closeModal('modal-world-map');
                });
                roomsWrap.appendChild(pill);
              }
              card.appendChild(roomsWrap);
            }

            hometownsGrid.appendChild(card);
          }

          if (canPinHometown) {
            const addCard = document.createElement('button');
            addCard.type = 'button';
            addCard.className = 'hometown-postcard is-add-card';
            addCard.innerHTML = `
              <div style="font-size:22px;margin-bottom:4px">🏡✨</div>
              <strong style="font-size:12.5px">+ Pin Your Hometown</strong>
              <span style="font-size:11px;opacity:0.8;margin-top:2px">Paint any city, cabin or memory</span>
            `;
            addCard.addEventListener('click', () => openMapPinDrawer());
            hometownsGrid.appendChild(addCard);
          }
        } else {
          hometownsSec.style.display = 'none';
        }
      }

      if (legendEl) {
        const currentName = isInterior
          ? `Inside ${activeInterior?.name || 'Cozy Fireside Hearth'}`
          : districts[activeDistrict]?.name || 'Gingerbread Lane';
        legendEl.textContent = `Currently visiting: ${currentName}`;
      }

      // Default to straightforward Destination List on phones; Illustrated Map on wider screens (user toggle remembered!)
      const activeView = preferredMapViewMode || (window.innerWidth <= 680 ? 'list' : 'art');
      applyMapViewMode(activeView);
    }

    window.__openPostcardMapForPin = () => {
      renderWorldPostcardMap();
      openModal('modal-world-map');
      requestAnimationFrame(() => decollideMapPins());
      openMapPinDrawer();
    };

    const btnWorldMap = document.getElementById('btn-world-map');
    if (btnWorldMap) {
      btnWorldMap.addEventListener('click', () => {
        closeMapPinDrawer();
        renderWorldPostcardMap();
        openModal('modal-world-map');
        requestAnimationFrame(() => decollideMapPins());
      });
    }

    let mapResizeTimer = null;
    window.addEventListener('resize', () => {
      if (mapResizeTimer) clearTimeout(mapResizeTimer);
      mapResizeTimer = setTimeout(() => {
        const mapModal = document.getElementById('modal-world-map');
        if (mapModal && !mapModal.classList.contains('is-hidden')) {
          decollideMapPins();
        }
        if (charDomMap.size > 0) {
          if (isInterior) arrangeInteriorCast();
          else gatherCastToDistrict(activeDistrict, { force: false });
          scheduleNameplateDecollision();
        }
      }, 120);
    });

    const btnMapHearth = document.getElementById('btn-map-hearth');
    if (btnMapHearth) {
      btnMapHearth.addEventListener('click', () => {
        setAutoDirector(false);
        goToDistrict('interior');
        closeModal('modal-world-map');
        showBanner('🔥 Warmed up inside the Cozy Fireside Hearth!', 2600);
      });
    }

    const btnMapPinTown = document.getElementById('btn-map-pin-town');
    if (btnMapPinTown) {
      btnMapPinTown.addEventListener('click', () => {
        const drawer = document.getElementById('map-pin-drawer');
        if (drawer && !drawer.classList.contains('is-hidden')) {
          closeMapPinDrawer();
        } else {
          openMapPinDrawer();
        }
      });
    }

    document.getElementById('btn-map-drawer-close')?.addEventListener('click', () => closeMapPinDrawer());

    const btnMapExpandGo = document.getElementById('btn-map-expand-go');
    if (btnMapExpandGo) {
      btnMapExpandGo.addEventListener('click', async () => {
        const titleInput = document.getElementById('map-expand-title');
        const emojiInput = document.getElementById('map-expand-emoji');
        const promptInput = document.getElementById('map-expand-prompt');
        const statusEl = document.getElementById('map-expand-status');
        const title = titleInput?.value.trim() || '';
        const emoji = emojiInput?.value.trim() || '🏡';
        const prompt = promptInput?.value.trim() || '';
        if (!title) {
          if (statusEl) statusEl.textContent = 'Type a hometown or place name first!';
          titleInput?.focus();
          return;
        }
        btnMapExpandGo.disabled = true;
        if (statusEl) statusEl.textContent = `🎨 Painting ${title} in handcrafted 1:12 holiday style (~12s)...`;
        try {
          const res = await fetch(`/api/districts/expand?village=${encodeURIComponent(villageSlug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ village: villageSlug, title, emoji, prompt }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Could not paint place');
          if (titleInput) titleInput.value = '';
          if (promptInput) promptInput.value = '';
          if (statusEl) statusEl.textContent = `✨ ${title} is now pinned on your Postcard Map!`;
          closeMapPinDrawer();
          if (Array.isArray(data.districts)) {
            districts = data.districts;
            renderDistricts();
          }
          renderWorldPostcardMap();
          if (typeof data.district?.index === 'number') {
            goToDistrict(data.district.index);
            closeModal('modal-world-map');
          }
        } catch (err) {
          if (statusEl) statusEl.textContent = `⚠️ ${err.message}`;
        } finally {
          btnMapExpandGo.disabled = false;
        }
      });
    }

    document.getElementById('btn-host').addEventListener('click', () => {
      renderHostGuestList();
      updateAiStatusUi();
      updateHostControlsUi();
      const welcomeInput = document.getElementById('input-welcome-note');
      if (welcomeInput) welcomeInput.value = appState?.welcomeNote || '';
      openModal('modal-host');
    });

    async function copyVillageLink(kind) {
      const st = document.getElementById('host-privacy-status');
      try {
        const r = await fetch(`/api/village/links?village=${encodeURIComponent(villageSlug)}`);
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Could not load host links');
        const url = kind === 'book' ? d.bookShareUrl : d.guestInviteUrl;
        try {
          await navigator.clipboard.writeText(url);
          if (st) st.textContent = kind === 'book' ? '✅ Picture Book link copied!' : '✅ Guest Invite link copied!';
        } catch (_) {
          window.prompt('Copy link:', url);
        }
      } catch (err) {
        if (st) st.textContent = `⚠️ ${err.message}`;
      }
    }

    document.getElementById('btn-copy-guest-link')?.addEventListener('click', () => copyVillageLink('guest'));
    document.getElementById('btn-copy-book-link')?.addEventListener('click', () => copyVillageLink('book'));

    document.getElementById('btn-toggle-santa-camera')?.addEventListener('click', async () => {
      const st = document.getElementById('host-privacy-status');
      const nextEnabled = !Boolean(latestPolicy?.cameraEnabled);
      try {
        const r = await fetch(`/api/village/camera?village=${encodeURIComponent(villageSlug)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: nextEnabled }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Could not update Santa camera setting');
        latestPolicy = d.policy || latestPolicy;
        updateHostControlsUi();
        if (st) st.textContent = nextEnabled
          ? '📷 Private Santa single-still camera is ON (still requires separate confirmation per still).'
          : '🔒 Private Santa camera is OFF.';
      } catch (err) {
        if (st) st.textContent = `⚠️ ${err.message}`;
      }
    });

    document.getElementById('btn-delete-world-early')?.addEventListener('click', async () => {
      const st = document.getElementById('host-privacy-status');
      if (!window.confirm('Delete this entire Holiday World and ALL its uploaded photos, characters, videos, and Picture Book files right now? This cannot be undone.')) {
        return;
      }
      try {
        const r = await fetch(`/api/village/self?village=${encodeURIComponent(villageSlug)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirmSlug: villageSlug }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Could not delete world');
        if (st) st.textContent = '🗑️ World deleted! Redirecting...';
        setTimeout(() => { location.href = '/christmas'; }, 1200);
      } catch (err) {
        if (st) st.textContent = `⚠️ ${err.message}`;
      }
    });

    document.querySelectorAll('.spot-tab').forEach((tab) => {
      tab.addEventListener('click', () => { spotlightTab = tab.dataset.spotTab; renderSpotlightBody(); });
    });

    for (const [btnId, act] of [['spot-wave', 'wave'], ['spot-dance', 'dance'], ['spot-snowball', 'snowball']]) {
      document.getElementById(btnId).addEventListener('click', () => {
        if (!spotlightCharId) return;
        const id = spotlightCharId;
        closeModal('modal-spotlight');
        fetch(`/api/characters/${encodeURIComponent(id)}/action?village=${encodeURIComponent(villageSlug)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ village: villageSlug, action: act }),
        });
      });
    }

    document.getElementById('spot-manage-details')?.addEventListener('toggle', (e) => {
      const el = e.currentTarget;
      if (el?.open) {
        requestAnimationFrame(() => el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
      }
    });

    document.getElementById('spot-remove')?.addEventListener('click', async () => {
      if (!spotlightCharId) return;
      const char = appState?.characters?.find((c) => c.id === spotlightCharId);
      if (!char) return;
      const btn = document.getElementById('spot-remove');
      const st = document.getElementById('spot-remove-status');
      if (btn) btn.disabled = true;
      if (st) {
        st.textContent = '';
        st.className = 'spot-remove-status';
      }
      const res = await deleteCharacterFromStage(char);
      if (btn) btn.disabled = false;
      if (res.cancelled) return;
      if (!res.ok) {
        if (st) {
          st.textContent = `⚠️ ${res.error || 'Could not remove character'}`;
          st.className = 'spot-remove-status is-error';
        }
        return;
      }
      closeModal('modal-spotlight');
    });

    document.getElementById('btn-save-title').addEventListener('click', () => {
      const partyTitle = document.getElementById('input-party-title').value.trim() || 'Holiday World';
      fireStageEvent('settings', null, { partyTitle });
    });

    const btnSaveWelcome = document.getElementById('btn-save-welcome');
    if (btnSaveWelcome) {
      btnSaveWelcome.addEventListener('click', () => {
        const welcomeNote = String(document.getElementById('input-welcome-note')?.value || '').trim().slice(0, 360);
        fireStageEvent('settings', null, { welcomeNote });
        showBanner('💌 Family Welcome Note updated in Picture Book!', 2600);
      });
    }

    for (const lvl of ['gentle', 'cozy', 'blizzard']) {
      document.getElementById(`btn-snow-${lvl}`).addEventListener('click', () => fireStageEvent('settings', null, { snowLevel: lvl }));
    }

    document.getElementById('btn-grain-toggle').addEventListener('click', () => {
      fireStageEvent('settings', null, { vintageGrain: !appState.vintageGrain });
    });

    document.getElementById('btn-host-expand').addEventListener('click', async () => {
      const title = document.getElementById('host-expand-title').value.trim();
      const prompt = document.getElementById('host-expand-prompt').value.trim() || title;
      const emoji = document.getElementById('host-expand-emoji').value.trim() || '✨';
      const st = document.getElementById('host-expand-status');
      if (!title) return;
      st.textContent = '✨ Nano Banana 3 is painting your brand-new holiday district (~14s)...';
      try {
        const res = await fetch(`/api/districts/expand?village=${encodeURIComponent(villageSlug)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ village: villageSlug, title, prompt, emoji }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed');
        document.getElementById('host-expand-title').value = '';
        document.getElementById('host-expand-prompt').value = '';
        st.textContent = `🌍 Added "${data.district.name}" to the world!`;
        closeModal('modal-host');
      } catch (err) {
        st.textContent = `⚠️ ${err.message}`;
      }
    });

    document.getElementById('btn-create-village')?.addEventListener('click', async () => {
      const name = document.getElementById('input-new-village')?.value.trim();
      if (!name) return;
      const res = await fetch('/api/villages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (data.tvUrl) {
        const out = document.getElementById('new-village-result');
        if (out) out.innerHTML = `Created! Open <a href="${data.tvUrl}" style="color:var(--holly-red-dark)">${data.tvUrl}</a>`;
      }
    });

    document.getElementById('btn-presentation-mode')?.addEventListener('click', () => {
      setPresentationMode(!presentationMode);
    });
    document.getElementById('btn-exit-presentation')?.addEventListener('click', () => {
      setPresentationMode(false, { quiet: true });
    });
    document.getElementById('btn-qr-corner-hide')?.addEventListener('click', (e) => {
      e.stopPropagation();
      setTvQrHidden(true);
      showBanner('📱 Corner QR hidden — move mouse to TV controls or press Q to bring it back.', 2800);
    });
    document.getElementById('btn-tv-qr-toggle')?.addEventListener('click', () => {
      setTvQrHidden(!tvQrHidden);
      resetTvIdleTimer();
    });
    document.getElementById('btn-tv-qr-big')?.addEventListener('click', () => {
      clearTvIdle();
      if (window.__showHolidayQrModal) window.__showHolidayQrModal('world');
      else openModal('modal-qr');
    });
    document.getElementById('btn-tv-fullscreen')?.addEventListener('click', () => {
      toggleBrowserFullscreen();
      resetTvIdleTimer();
    });
    document.getElementById('btn-tv-follow')?.addEventListener('click', () => {
      followFamily = !followFamily;
      updateFollowFamilyUi();
      if (followFamily) {
        if (latestFamilySpot) {
          applyFamilySpot(latestFamilySpot, { quiet: false });
        } else {
          showBanner('🌎 Follow the Family ON — this TV stays in sync for shared moments!', 2600);
        }
      } else {
        showBanner('🧭 Exploring Solo — browse freely without moving other TVs!', 2800);
      }
      resetTvIdleTimer();
    });
    document.getElementById('btn-tv-bring-family')?.addEventListener('click', () => {
      shareCurrentSpotWithFamily();
      resetTvIdleTimer();
    });
    document.getElementById('btn-rejoin-family-now')?.addEventListener('click', () => {
      followFamily = true;
      updateFollowFamilyUi();
      if (latestFamilySpot) {
        applyFamilySpot(latestFamilySpot, { quiet: false });
      } else {
        showBanner('🌎 Rejoined the family! Staying in sync together.', 2600);
      }
      resetTvIdleTimer();
    });
    document.getElementById('btn-bring-family-here')?.addEventListener('click', () => {
      shareCurrentSpotWithFamily();
      resetTvIdleTimer();
    });
    document.getElementById('btn-tv-host-lock')?.addEventListener('click', async () => {
      if (!latestIsHost) return;
      const nextLocked = !Boolean(latestSharedControl?.hostOnlyTravel);
      try {
        const res = await fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            village: villageSlug,
            event: 'shared-travel-lock',
            payload: { hostOnlyTravel: nextLocked },
          }),
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || 'Could not update travel control');
        latestSharedControl = d.sharedControl || { hostOnlyTravel: nextLocked };
        updateHostLockUi();
        updateFollowFamilyUi();
      } catch (err) {
        showBanner(`⚠️ ${err.message}`, 3000);
      }
      resetTvIdleTimer();
    });
    document.getElementById('btn-tv-map')?.addEventListener('click', () => {
      clearTvIdle();
      document.getElementById('btn-world-map')?.click();
    });
    document.getElementById('btn-tv-santa')?.addEventListener('click', () => {
      clearTvIdle();
      window.HolidayAudio?.unlockAudio?.();
      if (window.SantaLiveVoice) window.SantaLiveVoice.toggle();
      else if (window.SantaGuide) window.SantaGuide.open();
      resetTvIdleTimer();
    });
    document.getElementById('btn-tv-gifts')?.addEventListener('click', () => {
      clearTvIdle();
      window.HolidayAudio?.unlockAudio?.();
      fireStageEvent('gift-drop', triggerGiftDrop);
      resetTvIdleTimer();
    });
    document.getElementById('btn-tv-feud')?.addEventListener('click', () => {
      clearTvIdle();
      document.getElementById('btn-feud')?.click();
    });
    document.getElementById('btn-tv-music')?.addEventListener('click', () => {
      document.getElementById('btn-music')?.click();
      setTimeout(() => {
        const tvMusicBtn = document.getElementById('btn-tv-music');
        if (tvMusicBtn && window.HolidayAudio) {
          const playing = Boolean(window.HolidayAudio.musicPlaying);
          tvMusicBtn.classList.toggle('is-active', playing);
          tvMusicBtn.textContent = playing ? '🔊 Music On' : '🎵 Music';
        }
      }, 60);
      resetTvIdleTimer();
    });
    document.getElementById('btn-tv-director')?.addEventListener('click', () => {
      clearTvIdle();
      setAutoDirector(!autoDirector);
      resetTvIdleTimer();
    });

    document.addEventListener('fullscreenchange', updateFullscreenBtnUi);
    document.addEventListener('webkitfullscreenchange', updateFullscreenBtnUi);

    const onTvActivity = () => {
      if (presentationMode) resetTvIdleTimer();
    };
    window.addEventListener('mousemove', onTvActivity, { passive: true });
    window.addEventListener('pointerdown', onTvActivity, { passive: true });
    window.addEventListener('touchstart', onTvActivity, { passive: true });

    window.addEventListener('keydown', (e) => {
      if (presentationMode) resetTvIdleTimer();
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = String(document.activeElement?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable) return;
      if (e.code === 'KeyC') {
        setPresentationMode(!presentationMode);
      } else if (e.code === 'KeyF' && presentationMode) {
        toggleBrowserFullscreen();
      } else if (e.code === 'KeyQ' && presentationMode) {
        setTvQrHidden(!tvQrHidden);
      } else if (e.code === 'KeyA' && presentationMode && !hasOpenModal()) {
        setAutoDirector(!autoDirector);
      } else if (e.key === 'Escape' && presentationMode && !hasOpenModal()) {
        setPresentationMode(false, { quiet: true });
      }
    });

    let resizeRebalanceTimer = null;
    window.addEventListener('resize', () => {
      resizeCanvas();
      if (resizeRebalanceTimer) clearTimeout(resizeRebalanceTimer);
      resizeRebalanceTimer = setTimeout(() => {
        resizeRebalanceTimer = null;
        if (isInterior) {
          arrangeInteriorCast();
        } else {
          for (const entry of charDomMap.values()) positionCharNodes(entry, { instant: true });
        }
      }, 80);
    });
  }

  async function init() {
    resizeCanvas();
    wireUi();
    requestAnimationFrame(tickFx);

    // Immediately enter Big Screen Mode on /tv or ?tv=1 so no desktop chrome flashes on living-room TVs!
    if (isTvRoute) {
      setPresentationMode(true, { quiet: true });
    }

    const res = await fetch(`/api/state?village=${encodeURIComponent(villageSlug)}`, {
      cache: 'no-store',
      headers: stageAuthHeaders(),
    });
    const data = await res.json();
    appState = data.state;
    catalog = data.catalog;
    districts = catalog.districts || [];
    aiStatus = data.ai;
    const isDemoMode = Boolean(data.demoMode || data.ai?.demoMode);
    const demoPill = document.getElementById('demo-mode-pill');
    if (demoPill) demoPill.classList.toggle('is-hidden', !isDemoMode);
    const demoResetBtn = document.getElementById('btn-demo-reset');
    if (demoResetBtn) {
      demoResetBtn.classList.toggle('is-hidden', !isDemoMode);
      if (isDemoMode && !demoResetBtn.dataset.wired) {
        demoResetBtn.dataset.wired = '1';
        demoResetBtn.addEventListener('click', async () => {
          demoResetBtn.disabled = true;
          try {
            const r = await fetch(`/api/demo/reset?village=${encodeURIComponent(villageSlug)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ village: villageSlug }),
            });
            if (!r.ok) {
              const j = await r.json().catch(() => ({}));
              throw new Error(j.error || 'Could not reset demo');
            }
            showBanner('🔄 Demo village reset to fresh fictional sample state!', 3200);
            setTimeout(() => location.reload(), 650);
          } catch (err) {
            showBanner(`⚠️ ${err.message}`, 3600);
            demoResetBtn.disabled = false;
          }
        });
      }
    }
    latestRole = data.role || 'guest';
    latestIsHost = Boolean(data.isHost);
    latestIsAdmin = Boolean(data.isAdmin || data.role === 'admin');
    if (data.feudAccess) latestFeudAccess = data.feudAccess;
    latestPolicy = data.policy || null;
    latestGiftPass = data.giftPass || null;
    latestFamilyCapabilities = data.familyCapabilities || null;
    latestWelcomeUrl = data.welcomeUrl || '';
    latestSharedControl = data.sharedControl || { hostOnlyTravel: false };
    if (data.presence) {
      livePresence = data.presence;
      updatePresenceUi(livePresence);
    }
    if (data.familySpot) {
      latestFamilySpot = data.familySpot;
    }
    if (window.HolidayAudio) {
      window.HolidayAudio.setVillageSlug?.(villageSlug);
      window.HolidayAudio.ttsEnabled = Boolean(latestPolicy?.allowElevenLabsTts);
    }
    joinUrl = data.joinUrl || joinUrl;

    // Ensure corner QR thumbnail uses the village-scoped safe guest QR URL (never host tokens!)
    const qrThumb = document.getElementById('qr-thumb-img');
    const qrBig = document.getElementById('qr-big-img');
    const safeQrSrc = data.qrUrl || `/api/qr?village=${encodeURIComponent(villageSlug)}`;
    if (qrThumb) qrThumb.src = safeQrSrc;
    if (qrBig) qrBig.src = safeQrSrc;

    document.getElementById('join-url-pill').textContent = joinUrl;
    const lanHintEl = document.getElementById('qr-lan-hint');
    if (lanHintEl) {
      if (data.networkInfo?.isLocalhost && data.networkInfo?.warning) {
        lanHintEl.textContent = `📶 ${data.networkInfo.warning}`;
        lanHintEl.classList.remove('is-hidden');
      } else {
        lanHintEl.textContent = '';
        lanHintEl.classList.add('is-hidden');
      }
    }
    if (data.familyGateEnabled && !isEmbed) {
      const feudDockBtn = document.getElementById('btn-feud');
      if (feudDockBtn) feudDockBtn.textContent = '🎯 Family Feud';
      const qrCopyP = document.querySelector('#modal-qr .big-qr-box > p');
      if (qrCopyP) {
        qrCopyP.textContent =
          'Scan with any phone to jump into our family Christmas world, create your miniature, play Family Feud, and browse our Picture Book!';
      }
      if (data.welcomeUrl) {
        const tvHubBtn = document.getElementById('btn-tv-hub');
        if (tvHubBtn) {
          tvHubBtn.href = data.welcomeUrl;
          tvHubBtn.classList.remove('is-hidden');
        }
        const hubLink = document.getElementById('link-family-hub');
        if (hubLink) {
          hubLink.href = data.welcomeUrl;
          hubLink.classList.remove('is-hidden');
        }
      }
    }
    renderDistricts();
    applyStageSettings();
    updateAiStatusUi();
    updateHostControlsUi();
    updateHostLockUi();
    updateFollowFamilyUi();
    for (const ch of appState.characters) renderCharacter(ch);
    if (isInterior) arrangeInteriorCast();
    else gatherCastToDistrict(activeDistrict, { force: false });
    scheduleNameplateDecollision();
    updateGuestCounters();

    if (followFamily && latestFamilySpot && !isEmbed) {
      applyFamilySpot(latestFamilySpot, { quiet: true });
    }

    if (!isEmbed) {
      const openParam = new URLSearchParams(location.search).get('open');
      if (openParam === 'map') {
        setTimeout(() => document.getElementById('btn-world-map')?.click(), 220);
      } else if (openParam === 'poster') {
        setTimeout(() => document.getElementById('btn-ai-poster')?.click(), 220);
      }
    }

    if (!isEmbed && window.HolidayFeudStage) {
      window.HolidayFeudStage.init({
        villageSlug,
        isEmbed,
        isHost: () => latestIsHost,
        isAdmin: () => latestIsAdmin,
        initialFeudAccess: latestFeudAccess,
        getFeudAccess: () => latestFeudAccess,
        setFeudAccess: (acc) => {
          if (acc) latestFeudAccess = acc;
        },
        getPolicy: () => latestPolicy,
        getPartyTitle: () => appState?.partyTitle || 'Holiday World',
        isFamilyGate: () => Boolean(data.familyGateEnabled),
        welcomeUrl: data.welcomeUrl || (data.familyGateEnabled ? '/' : ''),
        joinFeudUrl: `/v/${encodeURIComponent(villageSlug)}/join?tab=feud`,
        villageUrl: `/v/${encodeURIComponent(villageSlug)}?view=village`,
        openQrModal: (mode = 'feud') =>
          window.__showHolidayQrModal ? window.__showHolidayQrModal(mode) : openModal('modal-qr'),
        spawnSparkles: spawnSparkleBurst,
        getCharacters: () => appState?.characters || [],
        restoreVillageMusic: (opts = {}) =>
          window.HolidayAudio.setDistrictTrack(currentLocationTrackTarget(), {
            ...currentLocationTrackMeta(),
            ...opts,
          }),
        isSantaLiveActive: () =>
          Boolean(
            (window.SantaLiveVoice && typeof window.SantaLiveVoice.isActive === 'function' && window.SantaLiveVoice.isActive()) ||
              document.getElementById('santa-voice-hud')?.classList.contains('is-active')
          ),
      });
      if (data.feud) window.HolidayFeudStage.onSync(data.feud, data.feudAccess || latestFeudAccess);
      if (/\/feud\/?$/.test(location.pathname) && !data.feud?.active) {
        window.HolidayFeudStage.open().catch((err) => {
          showBanner(`⚠️ ${err?.message || 'Could not open Family Feud'}`, 3600);
        });
      }
    }

    if (!isEmbed && window.SantaLiveVoice) {
      window.SantaLiveVoice.init({
        getSlug: () => villageSlug,
        getPolicy: () => latestPolicy,
        isHost: () => latestIsHost,
        getDeviceType: () => 'tv',
        getSpeakerName: () => (latestIsHost ? 'Host TV' : 'Living Room TV'),
        getCharacters: () => appState?.characters || [],
        getDistricts: () => districts,
        getPartyTitle: () => appState?.partyTitle || 'Holiday World',
        getCurrentDistrictName: () =>
          isInterior
            ? activeInterior?.name || 'Cozy Gingerbread Hearth'
            : districts[activeDistrict]?.name || 'Gingerbread Lane',
        goToInterior: (roomId, districtIdx) => {
          setAutoDirector(false);
          const targetIdx = Number.isFinite(Number(districtIdx)) ? Number(districtIdx) : activeDistrict;
          goToDistrict(`interior:${roomId}`, { keepFollow: true });
          const room = getAllEnterableInteriors().find((r) => r.id === roomId);
          fireStageEvent('follow-spot', null, {
            districtIndex: room?.parentDistrictIdx ?? targetIdx,
            interiorId: roomId,
            label: room?.name || 'Cozy Room',
            byName: 'Santa Claus',
          });
        },
        goToDistrict: (target) => {
          setAutoDirector(false);
          goToDistrict(target, { keepFollow: true });
          if (typeof target === 'number' && districts[target]) {
            fireStageEvent('follow-spot', null, {
              districtIndex: target,
              interiorId: null,
              label: districts[target].name,
              byName: 'Santa Claus',
            });
          } else if (target === 'interior') {
            fireStageEvent('follow-spot', null, {
              districtIndex: activeDistrict,
              interiorId: 'gingerbread-hearth',
              label: 'Cozy Gingerbread Hearth',
              byName: 'Santa Claus',
            });
          }
        },
        triggerMagic: (effect) => {
          if (effect === 'gift-drop') return fireStageEvent('gift-drop', triggerGiftDrop);
          if (effect === 'opry-jam') return fireStageEvent('opry-jam', triggerOpryJam);
          if (effect === 'snowball-fight') return fireStageEvent('snowball-fight', triggerSnowballFight);
          if (effect === 'tree-sparkle') return fireStageEvent('tree-sparkle', triggerTreeSparkle);
          return fireStageEvent('sleigh', triggerSantaFlyby);
        },
        triggerCharAction: (id, action, text, targetId) => {
          fetch(`/api/characters/${encodeURIComponent(id)}/action?village=${encodeURIComponent(villageSlug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ village: villageSlug, action, text, targetId }),
          }).catch(() => triggerCharacterAction(id, action, text, targetId));
        },
        setSnowLevel: (level) => fireStageEvent('settings', null, { snowLevel: level }),
        setFeudOpen: async (open) => {
          if (!window.HolidayFeudStage) return;
          if (open) await window.HolidayFeudStage.open();
          else if (window.HolidayFeudStage.close) await window.HolidayFeudStage.close();
          else await fetch(`/api/feud/close?village=${encodeURIComponent(villageSlug)}`, { method: 'POST' });
        },
        showBanner,
      });
      if (data.santaLiveState) {
        window.SantaLiveVoice.onRemoteLiveState(data.santaLiveState);
      }
    }

    // Wire unified FamilySocial (Take Me to Everyone + Invite Family), Show Me Around Tour & Need Help Drawer
    if (window.FamilySocial) {
      window.FamilySocial.init({
        slug: villageSlug,
        getPresence: () => livePresence,
        getActiveChar: () => {
          const chars = appState?.characters || [];
          const mine = chars.find((c) => c.isMine);
          if (mine) return mine;
          try {
            const savedId = localStorage.getItem(`hw_char_${villageSlug}`) || localStorage.getItem('hw_last_char_id');
            if (savedId) return chars.find((c) => c.id === savedId) || null;
          } catch (_) {}
          return null;
        },
        getCurrentPlace: () => {
          const curD = districts[activeDistrict] || districts[0];
          return {
            districtId: curD?.id || 'gingerbread',
            districtName: curD?.shortName || curD?.name || 'Gingerbread Lane',
            interiorId: isInterior ? activeInterior?.id || '' : '',
            interiorName: isInterior ? activeInterior?.name || '' : '',
          };
        },
        isBusyOrEditing: () => Boolean(document.getElementById('feud-theater')?.classList.contains('is-active')),
        isCleanTvPresentation: () => Boolean(document.body.classList.contains('presentation-mode') || presentationMode || isTvRoute),
        onToastMessage: (msg) => showBanner(msg, 3600),
        onJoinGathering: (g) => {
          setAutoDirector(false);
          closeModal('modal-world-map');
          if (g.kind === 'feud' || g.activity === 'feud') {
            if (window.HolidayFeudStage?.open) window.HolidayFeudStage.open().catch(() => {});
            return;
          }
          if (g.interiorId) {
            goToDistrict(`interior:${g.interiorId}`);
            return;
          }
          const idx = districts.findIndex((d) => d.id === g.districtId);
          if (idx >= 0) {
            goToDistrict(idx);
          }
        },
      });
    }

    if (window.FamilyTour) {
      window.FamilyTour.init({
        screen: 'stage',
        hasCharacter: () => Boolean((appState?.characters || []).some((c) => c.isMine)),
        getCharName: () => (appState?.characters || []).find((c) => c.isMine)?.name || '',
        onTakeMeToEveryone: () => window.FamilySocial?.openTakeMeToEveryone?.(),
      });
    }

    if (window.FamilyHelp) {
      window.FamilyHelp.init({
        slug: villageSlug,
        screen: 'stage',
        onAction: (act) => {
          if (act.type === 'map') {
            openModal('modal-world-map');
            window._refreshStageWorldMap?.();
            return true;
          }
          return false;
        },
      });
    }

    const stageMoreBtn = document.getElementById('btn-stage-more');
    const stageMoreMenu = document.getElementById('stage-more-menu');
    function setStageMoreOpen(open) {
      if (!stageMoreMenu || !stageMoreBtn) return;
      const next = Boolean(open);
      stageMoreMenu.classList.toggle('is-hidden', !next);
      stageMoreBtn.setAttribute('aria-expanded', next ? 'true' : 'false');
    }
    stageMoreBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = stageMoreMenu && !stageMoreMenu.classList.contains('is-hidden');
      setStageMoreOpen(!isOpen);
    });
    document.getElementById('btn-stage-more-close')?.addEventListener('click', () => setStageMoreOpen(false));
    stageMoreMenu?.addEventListener('click', (e) => {
      if (e.target.closest('.more-menu-item')) {
        setStageMoreOpen(false);
      }
    });
    document.addEventListener('click', (e) => {
      if (!stageMoreMenu || stageMoreMenu.classList.contains('is-hidden')) return;
      if (stageMoreMenu.contains(e.target) || stageMoreBtn?.contains(e.target)) return;
      setStageMoreOpen(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && stageMoreMenu && !stageMoreMenu.classList.contains('is-hidden')) {
        setStageMoreOpen(false);
      }
    });
    document.getElementById('btn-more-big-qr')?.addEventListener('click', () => {
      openModal('modal-qr');
    });

    document.getElementById('btn-stage-everyone')?.addEventListener('click', () => {
      setStageMoreOpen(false);
      window.FamilySocial?.openTakeMeToEveryone?.();
    });
    document.getElementById('btn-stage-invite')?.addEventListener('click', () => {
      setStageMoreOpen(false);
      window.FamilySocial?.openInviteModal?.();
    });
    document.getElementById('btn-stage-help')?.addEventListener('click', () => {
      setStageMoreOpen(false);
      window.FamilyHelp?.open?.('stage');
    });
    document.getElementById('btn-stage-map-everyone')?.addEventListener('click', () => {
      closeModal('modal-world-map');
      window.FamilySocial?.openTakeMeToEveryone?.();
    });
    document.getElementById('btn-stage-map-invite')?.addEventListener('click', () => {
      closeModal('modal-world-map');
      window.FamilySocial?.openInviteModal?.();
    });

    // Honor deep-link ?district=<id>&room=<interiorId> from Take Me to Everyone or Invite acceptance!
    const deepParams = new URLSearchParams(location.search);
    const deepRoom = deepParams.get('room');
    const deepDist = deepParams.get('district');
    if (deepRoom) {
      followFamily = false;
      goToDistrict(`interior:${deepRoom}`, { quiet: false });
    } else if (deepDist) {
      const idx = districts.findIndex((d) => d.id === deepDist);
      if (idx >= 0) {
        followFamily = false;
        goToDistrict(idx, { quiet: false });
      }
    }

    if (window.FamilyScavenger) {
      window.FamilyScavenger.init({
        slug: villageSlug,
        navigateToScene: (sceneKey, sceneType) => {
          const resolveKey = window.FamilyScavenger.resolveCanonicalSceneKey;
          if (sceneType === 'interior') {
            if (sceneKey === 'gingerbread-hearth') {
              followFamily = false;
              goToDistrict('interior:gingerbread-hearth', { quiet: false });
              return;
            }
            for (let i = 0; i < districts.length; i += 1) {
              const room = (districts[i].interiors || []).find(
                (r) => r.id === sceneKey || resolveKey(r.id, r.name, true) === sceneKey
              );
              if (room) {
                followFamily = false;
                enterInterior(room, i, { quiet: false });
                return;
              }
            }
          } else {
            const idx = districts.findIndex(
              (d) => d.id === sceneKey || resolveKey(d.id, d.name, false) === sceneKey
            );
            if (idx >= 0) {
              followFamily = false;
              goToDistrict(idx, { quiet: false });
            }
          }
        },
      });
      if (deepParams.get('open') === 'passport') {
        setTimeout(() => window.FamilyScavenger.openPassport('regions'), 450);
      }
    }

    connectWs();
  }

  init().catch((err) => console.error('World init failed:', err));
})();
