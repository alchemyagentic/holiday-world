(function () {
  function getVillageSlug() {
    const m = location.pathname.match(/^\/v\/([^/]+)/);
    if (m) return decodeURIComponent(m[1]);
    return new URLSearchParams(location.search).get('village') || 'holiday-world';
  }

  const villageSlug = getVillageSlug();
  const isEmbed = new URLSearchParams(location.search).get('embed') === '1';
  if (isEmbed) document.body.classList.add('is-embed');

  let appState = null;
  let catalog = null;
  let districts = [];
  let aiStatus = { ready: false };
  let joinUrl = `${location.origin}/join`;
  let ws = null;

  let activeDistrict = 0;
  let isInterior = false;
  let autoDirector = false;
  let directorTimer = null;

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
  const localJoinHref = villageSlug === 'holiday-world' ? '/join' : `/v/${encodeURIComponent(villageSlug)}/join`;
  const localKeepsakeHref = villageSlug === 'holiday-world' ? '/keepsake' : `/v/${encodeURIComponent(villageSlug)}/keepsake`;
  document.getElementById('link-add-kid').href = localJoinHref;
  document.getElementById('link-first-kid').href = localJoinHref;
  document.getElementById('link-host-keepsake').href = localKeepsakeHref;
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
    snowballs.push({
      sx: (Math.max(5, Math.min(95, fromViewX)) / 100) * w,
      sy: ((fromViewY - 12) / 100) * h,
      tx: (Math.max(5, Math.min(95, toViewX)) / 100) * w,
      ty: ((toViewY - 10) / 100) * h,
      t: 0,
      arc: 70 + Math.random() * 70,
      onHit,
    });
  }

  function tickFx() {
    const w = stageViewport.clientWidth || 1280;
    const h = stageViewport.clientHeight || 720;
    ctx.clearRect(0, 0, w, h);

    const desired = isInterior ? 16 : targetFlakeCount();
    while (snowflakes.length < desired) snowflakes.push(makeFlake(true));
    if (snowflakes.length > desired) snowflakes.length = desired;

    const windBoost = appState?.snowLevel === 'blizzard' ? 1.8 : 0.35;

    for (const f of snowflakes) {
      f.wobble += 0.025;
      f.x += f.vx + Math.sin(f.wobble) * 0.55 + windBoost * 0.4;
      f.y += f.vy * (appState?.snowLevel === 'blizzard' ? 1.7 : 1);
      if (f.y > h + 14) { f.y = -10; f.x = Math.random() * w; }
      if (f.x > w + 14) f.x = -10;
      if (f.x < -14) f.x = w + 10;

      ctx.beginPath();
      ctx.fillStyle = `rgba(255, 252, 245, ${isInterior ? f.alpha * 0.28 : f.alpha})`;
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

    for (let i = snowballs.length - 1; i >= 0; i--) {
      const sb = snowballs[i];
      sb.t += 0.032;
      if (sb.t >= 1) {
        window.HolidayAudio.playSnowballPop();
        spawnSparkleBurst((sb.tx / w) * 100, (sb.ty / h) * 100, 14, ['#ffffff', '#e6f3ff', '#fff7e8']);
        if (sb.onHit) sb.onHit();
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
          <button id="hotspot-barn" class="hotspot" type="button"><span class="hotspot-tip">🦌 Ring the Reindeer Bells!</span></button>
        `;
      } else if (d.id === 'hoboken') {
        panel.innerHTML = `
          <div class="glow-spot" style="left:62%;top:22%;width:32%;height:34%;background:radial-gradient(circle, rgba(255,210,120,0.28) 0%, rgba(120,210,160,0) 72%);animation:warmPulse 2.8s ease-in-out infinite alternate;"></div>
          <button class="hotspot" style="left:16%;top:36%;width:34%;height:32%" type="button">
            <span class="hotspot-tip">🏘️ Washington Street Holiday Lights!</span>
          </button>
          <button class="hotspot" style="left:60%;top:26%;width:34%;height:36%" type="button">
            <span class="hotspot-tip">🗽 Twinkle the Hudson River Skyline!</span>
          </button>
        `;
        const spots = panel.querySelectorAll('.hotspot');
        spots[0].addEventListener('click', () => {
          window.HolidayAudio.playArrival();
          spawnSparkleBurst(34, 52, 26, ['#ffe291', '#ff6961', '#77dd77', '#fff7e8']);
          showBanner('🏘️ Merry Christmas from Washington Street, Hoboken NJ! 🥐🎄', 3400);
        });
        spots[1].addEventListener('click', () => {
          window.HolidayAudio.playTreeSparkle();
          spawnSparkleBurst(76, 42, 30, ['#ffe291', '#77dd77', '#ff6961', '#80d8ff']);
          showBanner('🗽 The Hudson Skyline is sparkling across from Hoboken! ✨', 3400);
        });
      } else {
        // Custom dynamically generated Nano Banana 3 district!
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

      districtsContainer.appendChild(panel);

      // Signpost nav pill
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'district-pill';
      pill.dataset.district = String(idx);
      pill.textContent = `${d.emoji || '✨'} ${d.shortName || d.name}`;
      pill.addEventListener('click', () => {
        setAutoDirector(false);
        goToDistrict(idx);
      });
      districtNav.appendChild(pill);
    });

    // Always append Cozy Hearth indoor button
    const hearthPill = document.createElement('button');
    hearthPill.type = 'button';
    hearthPill.className = 'district-pill';
    hearthPill.dataset.district = 'interior';
    hearthPill.textContent = '🔥 Cozy Hearth';
    hearthPill.addEventListener('click', () => {
      setAutoDirector(false);
      goToDistrict('interior');
    });
    districtNav.appendChild(hearthPill);

    // Quick button to gather the entire cast from all neighborhoods onto the current scene!
    const gatherPill = document.createElement('button');
    gatherPill.type = 'button';
    gatherPill.className = 'district-pill';
    gatherPill.id = 'btn-gather-cast';
    gatherPill.title = 'Bring everyone in the village to this neighborhood!';
    gatherPill.textContent = '📣 Gather All';
    gatherPill.addEventListener('click', () => {
      if (isInterior) return showBanner('🔥 Everyone is already cozy inside the Hearth!', 2200);
      gatherCastToDistrict(activeDistrict, { force: true });
      window.HolidayAudio.playArrival();
      spawnSparkleBurst(50, 74, 28);
      showBanner(`🎉 Everyone gathered at ${districts[activeDistrict]?.name || 'this district'}! ✨`, 2800);
    });
    districtNav.appendChild(gatherPill);

    wireDistrictHotspots();

    // Reposition all characters to match updated panorama track width!
    for (const entry of charDomMap.values()) positionCharNodes(entry);
    goToDistrict(isInterior ? 'interior' : activeDistrict, { quiet: true });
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
          window.HolidayFeudStage.open().catch(() => {});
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

  function gatherCastToDistrict(distIdx, { force = false } = {}) {
    const d = districts[distIdx];
    const entries = [...charDomMap.values()];
    if (!d || !entries.length) return false;

    const nativeCount = entries.filter((e) => districtIndexForX(e.char.x) === distIdx).length;
    if (!force && nativeCount > 0) {
      clearCastOverrides({ instant: true });
      return false;
    }

    const zones = Array.isArray(d.zones) && d.zones.length
      ? d.zones
      : [{ xMin: distIdx * 100 + 16, xMax: distIdx * 100 + 84, yMin: 74, yMax: 88 }];

    // Spread characters evenly across this district's foreground zones with clean spacing!
    const xStart = Math.min(...zones.map((z) => z.xMin));
    const xEnd = Math.max(...zones.map((z) => z.xMax));
    const span = Math.max(24, xEnd - xStart);
    const total = entries.length;

    entries.forEach((entry, i) => {
      if (!force && districtIndexForX(entry.char.x) === distIdx) {
        entry.overridePos = null;
        entry.overrideZone = null;
        positionCharNodes(entry, { instant: true });
        return;
      }
      const zone = zones[i % zones.length];
      const frac = total === 1 ? 0.5 : (i + 0.5) / total;
      const x = +(xStart + span * frac).toFixed(2);
      const y = +Math.min(89, Math.max(73, (zone.yMin + zone.yMax) / 2 + ((i % 2) ? 3.5 : -2))).toFixed(2);
      entry.overridePos = { x, y };
      entry.overrideZone = {
        xMin: Math.max(xStart, x - 9),
        xMax: Math.min(xEnd, x + 9),
        yMin: zone.yMin,
        yMax: zone.yMax,
      };
      positionCharNodes(entry, { instant: true });
    });
    return true;
  }

  function goToDistrict(target, { quiet = false } = {}) {
    const count = Math.max(1, districts.length);
    let castFollowed = false;
    if (target === 'interior') {
      isInterior = true;
      stageViewport.classList.add('mode-interior');
    } else {
      isInterior = false;
      activeDistrict = Math.max(0, Math.min(count - 1, Number(target) || 0));
      stageViewport.classList.remove('mode-interior');
      panoramaTrack.style.transform = `translate3d(-${(activeDistrict * 100) / count}%, 0, 0)`;
      castFollowed = gatherCastToDistrict(activeDistrict, { force: false });
    }

    districtNav.querySelectorAll('.district-pill').forEach((p) => {
      const val = p.dataset.district;
      if (!val) return;
      const active = isInterior ? val === 'interior' : Number(val) === activeDistrict;
      p.classList.toggle('is-active', active);
    });

    btnPanLeft.classList.toggle('is-hidden', isInterior || activeDistrict === 0);
    btnPanRight.classList.toggle('is-hidden', isInterior || activeDistrict >= count - 1);

    window.HolidayAudio.setDistrictTrack(isInterior ? 'interior' : districts[activeDistrict]?.id);

    if (!quiet) {
      if (isInterior) showBanner('🔥 Cozy inside the Gingerbread Hearth!', 2200);
      else if (districts[activeDistrict]) {
        const d = districts[activeDistrict];
        showBanner(
          castFollowed
            ? `${d.emoji || '✨'} ${d.name} — the crew tagged along! ✨`
            : `${d.emoji || '✨'} ${d.name}`,
          2400
        );
      }
    }
  }

  function districtIndexForX(worldX) {
    return Math.max(0, Math.min(Math.max(0, districts.length - 1), Math.floor(worldX / 100)));
  }

  // Hands-free TV Auto-Director (tours districts + periodic Santa Gift Drops!)
  let directorCycles = 0;
  function setAutoDirector(enabled) {
    autoDirector = enabled;
    btnDirector.classList.toggle('is-active', enabled);
    btnDirector.textContent = enabled ? '🎬 Auto-TV On' : '🎬 Auto-TV';
    if (directorTimer) clearInterval(directorTimer);
    if (enabled) {
      showBanner('🎬 Hands-Free TV Auto-Director Active!', 2600);
      directorTimer = setInterval(() => {
        if (
          isInterior ||
          (window.HolidayFeudStage && window.HolidayFeudStage.isActive()) ||
          !document.getElementById('modal-premiere').classList.contains('is-hidden')
        ) return;
        directorCycles++;
        goToDistrict((activeDistrict + 1) % Math.max(1, districts.length), { quiet: true });
        const santaBusy =
          window.SantaLiveVoice && typeof window.SantaLiveVoice.isActive === 'function' && window.SantaLiveVoice.isActive();
        if (directorCycles % 10 === 0 && !santaBusy) {
          triggerGiftDrop();
        } else if (directorCycles % 6 === 0) {
          const cast = [...charDomMap.values()];
          if (cast.length) {
            const pick = cast[Math.floor(Math.random() * cast.length)];
            const moves = ['wave', 'dance'];
            triggerCharacterAction(pick.char.id, moves[Math.floor(Math.random() * moves.length)]);
          } else {
            triggerTreeSparkle();
          }
        }
      }, 10500);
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
    partySubtitleEl.textContent = appState.partySubtitle || 'Nashville Christmas Party • 2026';
    document.getElementById('qr-modal-title').textContent = `Join ${appState.partyTitle}! 🎄🎸`;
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

  function getDepthSize(yPercent, customScale = 1) {
    const stageH = stageViewport.clientHeight || 720;
    const baseSize = Math.max(96, Math.min(205, stageH * 0.24));
    const depthFactor = 0.72 + ((Math.max(60, Math.min(94, yPercent)) - 60) / 34) * 0.42;
    return Math.round(baseSize * depthFactor * (customScale || 1));
  }

  function positionCharNodes(entry, { instant = false } = {}) {
    const pos = getVisiblePos(entry);
    const count = Math.max(1, districts.length);
    if (instant) entry.panoEl.style.transition = 'none';
    entry.panoEl.style.left = `${(pos.x / count).toFixed(3)}%`;
    entry.panoEl.style.top = `${pos.y}%`;
    entry.panoEl.style.zIndex = String(Math.max(10, Math.min(90, Math.round(pos.y))));
    if (instant) {
      void entry.panoEl.offsetWidth;
      entry.panoEl.style.transition = '';
    }

    const localX = ((pos.x % 100) + 100) % 100;
    const ix = 14 + (localX / 100) * 72;
    const iy = ix > 34 && ix < 66 ? 83 + (((pos.y - 60) / 35) * 6) : 77 + (((pos.y - 60) / 35) * 10);
    entry.intEl.style.left = `${ix.toFixed(2)}%`;
    entry.intEl.style.top = `${iy.toFixed(2)}%`;
    entry.intEl.style.zIndex = String(Math.max(10, Math.min(90, Math.round(iy))));
  }

  function renderCharacter(char, { isNew = false, celebrateText = null } = {}) {
    if (!catalog) return;

    let entry = charDomMap.get(char.id);
    const size = getDepthSize(char.y, char.scale);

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

      entry = { panoEl, intEl, char, overridePos: null, overrideZone: null, strollTimer: null, animTimers: [] };
      charDomMap.set(char.id, entry);
      scheduleGentleStroll(char.id);
    } else {
      entry.char = char;
    }

    for (const container of [entry.panoEl, entry.intEl]) {
      container.innerHTML = '';
      const puppet = window.PuppetRenderer.buildPuppetElement(char, catalog, { showName: true, size });
      container.appendChild(puppet);
    }

    positionCharNodes(entry);

    if (isNew) {
      clearCastOverrides({ instant: true });
      const targetDist = districtIndexForX(char.x);
      if (!isInterior && targetDist !== activeDistrict) goToDistrict(targetDist, { quiet: true });
      spawnSparkleBurst(worldXToViewportPercent(char.x), char.y - 12, 30);
      window.HolidayAudio.playArrival();
      const personIntros = [
        (n, p) => `Ho Ho Ho! Stop the sleigh — ${n} just rolled into ${p}!`,
        (n) => `Well howdy, ${n}! Santa just bumped you right to the top of the Nice List!`,
        (n) => `Look out, North Pole Nashville! ${n} has officially entered the snowglobe!`,
        (n) => `Ho Ho Ho! Hide the gingerbread cookies — ${n} just arrived looking festive!`,
        (n) => `Strike up the Opry guitars, y’all! ${n} is in the house!`,
        (n) => `Breaking news from Hoboken to the North Pole — ${n} just stole the whole spotlight!`,
        (n) => `Ho Ho Ho! Frosty, move over — ${n} is here to run the snowball fight!`,
        (n) => `Merry Christmas, ${n}! The elves spent extra overtime carving that smile!`,
        (n) => `Hold onto your hot cocoa — ${n} just dropped straight out of the holiday sky!`,
        (n) => `Ho Ho Ho! Give it up for ${n}, certified V.I.P. of tonight’s Christmas party!`,
      ];
      const petIntros = [
        (n) => `Ho Ho Ho! Best pup alert! ${n} just trotted into North Pole Nashville — somebody grab the treats!`,
        (n) => `Stop everything! ${n} is officially the cutest dog on Santa’s Nice List tonight!`,
        (n) => `Who let the good dog out?! Welcome to the village, ${n}!`,
        (n) => `Ho Ho Ho! Hide the gingerbread bones — ${n} just arrived ready to party!`,
        (n) => `Give a big paw-some cheer for ${n}! Rudolph is already jealous!`,
        (n) => `Woof! ${n} just landed in the snow and immediately demanded belly rubs!`,
      ];
      const pool = char.subjectType === 'pet' ? petIntros : personIntros;
      const pickedLine = pool[Math.floor(Math.random() * pool.length)](char.name, appState?.partyTitle || 'Holiday World');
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

    if (spotlightCharId === char.id) renderSpotlightBody();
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
      if (!current || current.panoEl.classList.contains('is-dragging')) {
        scheduleGentleStroll(id);
        return;
      }
      if (current.overridePos && current.overrideZone) {
        const z = current.overrideZone;
        current.overridePos.x = Math.max(z.xMin, Math.min(z.xMax, current.overridePos.x + (Math.random() - 0.5) * 6));
        current.overridePos.y = Math.max(z.yMin, Math.min(z.yMax, current.overridePos.y + (Math.random() - 0.5) * 3));
      } else {
        const zone = window.PuppetRenderer.findById(catalog.zones, current.char.zone);
        if (zone) {
          current.char.x = Math.max(zone.xMin, Math.min(zone.xMax, current.char.x + (Math.random() - 0.5) * 7));
          current.char.y = Math.max(zone.yMin, Math.min(zone.yMax, current.char.y + (Math.random() - 0.5) * 3.5));
        }
      }
      for (const el of [current.panoEl, current.intEl]) {
        const rig = el.querySelector('.puppet-rig');
        if (rig && rig.classList.contains('is-idle')) {
          rig.classList.remove('is-idle');
          rig.classList.add('is-walking');
          setTimeout(() => {
            rig.classList.remove('is-walking');
            rig.classList.add('is-idle');
          }, 2200);
        }
      }
      positionCharNodes(current);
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
      const viewX = Math.max(4, Math.min(96, ((e.clientX - rect.left) / rect.width) * 100));
      const worldX = activeDistrict * 100 + viewX;
      const y = Math.max(58, Math.min(94, ((e.clientY - rect.top) / rect.height) * 100));
      activeWrapper.style.left = `${(worldX / Math.max(1, districts.length)).toFixed(3)}%`;
      activeWrapper.style.top = `${y}%`;
    });
    wrapper.addEventListener('pointerup', (e) => {
      if (!dragging) return;
      dragging = false;
      activeWrapper.classList.remove('is-dragging');
      if (moved && !inInterior) {
        const rect = stageViewport.getBoundingClientRect();
        const viewX = Math.max(4, Math.min(96, ((e.clientX - rect.left) / rect.width) * 100));
        const x = +(activeDistrict * 100 + viewX).toFixed(2);
        const y = +Math.max(58, Math.min(94, ((e.clientY - rect.top) / rect.height) * 100)).toFixed(2);
        const entry = charDomMap.get(activeId);
        if (entry) {
          entry.overridePos = null;
          entry.overrideZone = null;
          entry.char.x = x;
          entry.char.y = y;
          positionCharNodes(entry);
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

  function triggerCharacterAction(id, action, text, targetId) {
    const entry = charDomMap.get(id);
    if (!entry) return;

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

    const pos = getVisiblePos(entry);
    const distIdx = districtIndexForX(pos.x);
    if (!isInterior && distIdx !== activeDistrict && !autoDirector && action !== 'snowball') {
      goToDistrict(distIdx, { quiet: true });
    }

    const roots = [entry.panoEl.querySelector('.puppet-root'), entry.intEl.querySelector('.puppet-root')].filter(Boolean);
    const rigs = [entry.panoEl.querySelector('.puppet-rig'), entry.intEl.querySelector('.puppet-rig')].filter(Boolean);

    if (action === 'say' && text) {
      roots.forEach((r) => showSpeechBubble(r, text, 4200));
      window.HolidayAudio.playGiggleChime();
    }

    const vx = worldXToViewportPercent(pos.x);

    if (action === 'snowball') {
      let targetEntry = targetId && targetId !== 'frosty' ? charDomMap.get(targetId) : null;
      if (!targetEntry && targetId !== 'frosty') {
        const others = [...charDomMap.values()].filter((e) => e.char.id !== id);
        if (others.length) targetEntry = others[Math.floor(Math.random() * others.length)];
      }

      const targetPos = targetEntry ? getVisiblePos(targetEntry) : null;
      const targetVx = targetPos
        ? worldXToViewportPercent(targetPos.x)
        : targetId === 'frosty'
          ? 89
          : vx > 50 ? 22 : 78;
      const targetY = targetPos ? targetPos.y : 74;

      launchSnowball(vx, pos.y, targetVx, targetY, () => {
        // Playful target reaction on snowball hit!!
        if (targetEntry) {
          const tRoots = [targetEntry.panoEl.querySelector('.puppet-root'), targetEntry.intEl.querySelector('.puppet-root')].filter(Boolean);
          const hitLines = targetEntry.char.subjectType === 'pet'
            ? ['WOOF! Snowball! 🐾', 'BARK! Got me! ❄️']
            : ['Hey!! Got me! ❄️', 'Snowball war!! 😆', 'Brrr! Nice shot! ⛄'];
          const line = hitLines[Math.floor(Math.random() * hitLines.length)];
          tRoots.forEach((r) => showSpeechBubble(r, line, 2400));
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
    } else if (action === 'dance') {
      spawnMusicalNotes(vx, pos.y - 18, 6);
      ['dance', 'idle', 'dance', 'wave', 'dance', 'idle'].forEach((pose, idx) => {
        entry.animTimers.push(setTimeout(() => roots.forEach((r) => r.setPose && r.setPose(pose)), idx * 520));
      });
    }

    const animMap = { wave: 'act-wave', dance: 'act-dance', jump: 'act-jump', spin: 'act-spin', snowball: 'act-snowball' };
    const cls = animMap[action];
    if (cls) {
      rigs.forEach((rig) => {
        rig.classList.remove('is-idle', 'is-walking', 'act-wave', 'act-dance', 'act-jump', 'act-spin', 'act-snowball');
        void rig.offsetWidth;
        rig.classList.add(cls);
      });
      spawnSparkleBurst(vx, pos.y - 12, 16);
      entry.animTimers.push(
        setTimeout(() => {
          rigs.forEach((rig) => { rig.classList.remove(cls); rig.classList.add('is-idle'); });
          roots.forEach((r) => r.setPose && r.setPose('idle'));
        }, action === 'dance' ? 3500 : 2200)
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
    let step = 0;
    const trail = setInterval(() => {
      step++;
      spawnSparkleBurst(100 - step * 9, 10 + Math.sin(step * 0.7) * 4, 8);
      if (step >= 11) clearInterval(trail);
    }, 520);
  }

  let giftDropDeck = [];
  function pickSantaGiftDropLine() {
    const chars = appState?.characters || [];
    const people = chars.filter((c) => c.subjectType !== 'pet');
    const pets = chars.filter((c) => c.subjectType === 'pet');
    const guest = people.length ? people[Math.floor(Math.random() * people.length)].name : 'y’all';
    const pet = pets.length ? pets[Math.floor(Math.random() * pets.length)].name : 'the pups';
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

  function triggerGiftDrop() {
    triggerSantaFlyby();
    const dropLine = pickSantaGiftDropLine();
    window.HolidayAudio.playAnnouncement(dropLine, {
      allowWhenMusicOff: true,
      fallbackFn: () => window.HolidayAudio.playSantaHoHoHo(),
    });
    showBanner(`🎅 ${dropLine}`, 5200);

    const surprises = [
      { msg: '🍪 Giant Gingerbread Cookie Delivery!', fx: () => window.HolidayAudio.playArrival() },
      { msg: '🎸 Surprise Nashville Encore — Everybody Jam!', fx: () => triggerOpryJam() },
      { msg: '🦴 Extra Christmas Dog Treats for the Pups! 🐾', fx: () => window.HolidayAudio.playGiggleChime() },
      { msg: '❄️ Magical Snowball Flurry!', fx: () => triggerSnowballFight() },
      { msg: '⭐ Golden North Pole Star Wishes!', fx: () => window.HolidayAudio.playTreeSparkle() },
    ];

    giftDropLayer.innerHTML = '';
    for (let i = 0; i < 5; i++) {
      setTimeout(() => {
        const g = document.createElement('button');
        g.type = 'button';
        g.className = 'dropped-gift';
        const gx = 16 + i * 17 + (Math.random() - 0.5) * 6;
        const gy = 74 + Math.random() * 14;
        g.style.left = `${gx}%`;
        g.style.top = `${gy}%`;
        g.textContent = '🎁';
        g.onclick = () => {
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

  function triggerOpryJam() {
    if (!isInterior && activeDistrict !== 1) goToDistrict(1, { quiet: true });
    if (!isInterior) gatherCastToDistrict(1, { force: true });
    showBanner('🎸 LIVE AT THE NORTH POLE OPRY! Holiday Jam! 🎶', 4400);
    window.HolidayAudio.playOpryJam();
    spawnMusicalNotes(78, 52, 14);
    spawnSparkleBurst(78, 55, 32);
    for (const entry of charDomMap.values()) triggerCharacterAction(entry.char.id, 'dance');
  }

  function triggerSnowballFight() {
    showBanner('❄️ SNOWBALL SHOWDOWN ACROSS NORTH POLE NASHVILLE! ❄️', 3800);
    const all = [...charDomMap.values()];
    if (!all.length) {
      for (let i = 0; i < 6; i++) {
        setTimeout(() => launchSnowball(15 + Math.random() * 70, 82, 15 + Math.random() * 70, 68), i * 180);
      }
      return;
    }
    all.forEach((entry, idx) => setTimeout(() => triggerCharacterAction(entry.char.id, 'snowball'), idx * 220));
  }

  function triggerTreeSparkle() {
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
    if (locEl && !isInterior && districts[activeDistrict]) {
      const optVal = String(activeDistrict);
      if ([...locEl.options].some((o) => o.value === optVal)) locEl.value = optVal;
    } else if (locEl && isInterior) {
      locEl.value = 'interior';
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
  function openModal(id) { document.getElementById(id).classList.remove('is-hidden'); }
  function closeModal(id) {
    document.getElementById(id).classList.add('is-hidden');
    if (id === 'modal-spotlight') { spotlightCharId = null; document.getElementById('snowglobe-content').innerHTML = ''; }
    if (id === 'modal-premiere') {
      document.getElementById('premiere-frame').innerHTML = '';
      window.HolidayAudio.duckMusic(false);
    }
  }

  function openSpotlight(id, initialTab = 'poses') {
    const char = (appState?.characters || []).find((c) => c.id === id);
    if (!char) return;
    spotlightCharId = id;
    spotlightTab = initialTab;
    renderSpotlightBody();
    openModal('modal-spotlight');
  }

  function renderSpotlightBody() {
    const char = (appState?.characters || []).find((c) => c.id === spotlightCharId);
    if (!char) return;

    document.querySelectorAll('.spot-tab').forEach((t) => t.classList.toggle('is-active', t.dataset.spotTab === spotlightTab));
    const outfitList = char.subjectType === 'pet' ? catalog.petOutfits : catalog.outfits;
    const outfit = window.PuppetRenderer.findById(outfitList, char.outfitId);
    document.getElementById('spotlight-name').textContent = `${char.subjectType === 'pet' ? '🐾 ' : ''}${char.name}`;
    document.getElementById('spotlight-tagline').textContent = `${outfit.emoji} ${outfit.name}`;

    const orb = document.getElementById('snowglobe-orb');
    const content = document.getElementById('snowglobe-content');
    const poseStrip = document.getElementById('pose-strip');
    content.innerHTML = '';
    poseStrip.innerHTML = '';
    orb.classList.toggle('is-video-mode', spotlightTab === 'video');
    orb.classList.toggle('is-look-mode', spotlightTab === 'look');

    if (spotlightTab === 'look') {
      const wrap = document.createElement('div');
      const statusEl = document.createElement('div');
      statusEl.className = 'spot-look-status';

      const setBusy = (msg) => {
        statusEl.style.color = '#ffe291';
        statusEl.textContent = msg;
        wrap.querySelectorAll('button, input').forEach((el) => { el.disabled = true; });
      };
      const clearBusy = (msg, isErr = false) => {
        statusEl.style.color = isErr ? '#ff9b9b' : '#9ff0b8';
        statusEl.textContent = msg;
        wrap.querySelectorAll('button, input').forEach((el) => { el.disabled = false; });
      };

      // 1. Art Style Switcher (1960s Classic, Artisan 1:12, Pixar 3D, Plushie, Ghibli)
      const styleSec = document.createElement('div');
      styleSec.className = 'spot-look-section';
      styleSec.innerHTML = '<div class="spot-look-label">1. Art Style / Aesthetic (Uses saved photo)</div>';
      const styleGrid = document.createElement('div');
      styleGrid.className = 'spot-look-grid';
      const curStyleId = char.styleId || 'mix';
      for (const st of catalog?.styles || []) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `spot-look-pill${st.id === curStyleId ? ' is-active' : ''}`;
        b.textContent = `${st.emoji || '🎨'} ${st.name}`;
        b.onclick = async () => {
          setBusy(`✨ Resculpting ${char.name} in ${st.name} (~14s)...`);
          try {
            const res = await fetch(`/api/characters/${encodeURIComponent(char.id)}/style?village=${encodeURIComponent(villageSlug)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ village: villageSlug, styleId: st.id }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not change style');
            spotlightTab = 'poses';
            renderSpotlightBody();
          } catch (err) {
            clearBusy(err.message || 'Style update failed', true);
          }
        };
        styleGrid.appendChild(b);
      }
      const rerollBtn = document.createElement('button');
      rerollBtn.type = 'button';
      rerollBtn.className = 'spot-look-pill';
      rerollBtn.textContent = '🎲 Re-Roll Fresh Pose';
      rerollBtn.onclick = async () => {
        setBusy(`🎲 Re-rolling a fresh look for ${char.name} (~14s)...`);
        try {
          const res = await fetch(`/api/characters/${encodeURIComponent(char.id)}/style?village=${encodeURIComponent(villageSlug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ village: villageSlug, styleId: curStyleId, force: true }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Could not re-roll');
          spotlightTab = 'poses';
          renderSpotlightBody();
        } catch (err) {
          clearBusy(err.message || 'Re-roll failed', true);
        }
      };
      styleGrid.appendChild(rerollBtn);
      styleSec.appendChild(styleGrid);
      wrap.appendChild(styleSec);

      // 2. Outfit Closet
      const outfitSec = document.createElement('div');
      outfitSec.className = 'spot-look-section';
      outfitSec.innerHTML = '<div class="spot-look-label">2. Switch Outfit</div>';
      const outfitGrid = document.createElement('div');
      outfitGrid.className = 'spot-look-grid';
      for (const o of outfitList || []) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `spot-look-pill${o.id === char.outfitId ? ' is-active' : ''}`;
        b.textContent = `${o.emoji || '👕'} ${o.name}`;
        b.onclick = async () => {
          setBusy(`👕 Tailoring ${char.name} into ${o.name} (~14s)...`);
          try {
            const res = await fetch(`/api/characters/${encodeURIComponent(char.id)}/outfit?village=${encodeURIComponent(villageSlug)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ village: villageSlug, outfitId: o.id }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not change outfit');
            spotlightTab = 'poses';
            renderSpotlightBody();
          } catch (err) {
            clearBusy(err.message || 'Outfit change failed', true);
          }
        };
        outfitGrid.appendChild(b);
      }
      outfitSec.appendChild(outfitGrid);
      wrap.appendChild(outfitSec);

      // 3. Custom Tailor Notes (clothes, shoes, hair, props — no re-upload!)
      const tailorSec = document.createElement('div');
      tailorSec.className = 'spot-look-section';
      tailorSec.innerHTML = '<div class="spot-look-label">3. Custom Tailor (Clothes, Shoes, Hair, Props)</div>';
      const tailorRow = document.createElement('div');
      tailorRow.className = 'spot-tailor-row';
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 150;
      input.className = 'spot-tailor-input';
      input.value = char.customNotes || '';
      input.placeholder = 'e.g. ugly sweater, dark jeans, sneakers, no hat';
      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'btn-festive btn-brass';
      applyBtn.style.cssText = 'padding:6px 12px;font-size:12px;white-space:nowrap';
      applyBtn.textContent = '✨ Tailor';
      applyBtn.onclick = async () => {
        setBusy(`✨ Tailoring ${char.name}'s custom look (~14s)...`);
        try {
          const res = await fetch(`/api/characters/${encodeURIComponent(char.id)}/outfit?village=${encodeURIComponent(villageSlug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              village: villageSlug,
              outfitId: char.outfitId,
              customNotes: input.value.trim(),
              force: true,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || 'Could not tailor look');
          spotlightTab = 'poses';
          renderSpotlightBody();
        } catch (err) {
          clearBusy(err.message || 'Tailor failed', true);
        }
      };
      tailorRow.append(input, applyBtn);
      tailorSec.appendChild(tailorRow);
      wrap.appendChild(tailorSec);

      // Direct Phone Studio shortcut
      const phoneLink = document.createElement('a');
      phoneLink.href = `${localJoinHref}?char=${encodeURIComponent(char.id)}`;
      phoneLink.target = '_blank';
      phoneLink.rel = 'noopener';
      phoneLink.style.cssText = 'display:inline-block;margin-top:4px;font-size:11.5px;color:#f6d38b;text-decoration:underline';
      phoneLink.textContent = `📱 Open ${char.name}'s Full Mobile Studio ↗`;
      wrap.appendChild(phoneLink);
      wrap.appendChild(statusEl);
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
            headers: { 'Content-Type': 'application/json' },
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
            headers: { 'Content-Type': 'application/json' },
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
    if (aiStatus?.ready) {
      chip.classList.remove('is-off');
      chip.textContent = `✨ Active: ${aiStatus.modelName} + Gemini 3.8 Flash${aiStatus.santaVoiceEnabled ? ' + ElevenLabs Santa Live' : ''}`;
    } else {
      chip.classList.add('is-off');
      chip.textContent = 'Connect FAL_KEY in Railway to enable AI Forge';
    }
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  function renderHostGuestList() {
    const list = document.getElementById('host-guest-list');
    const chars = appState?.characters || [];
    if (!chars.length) {
      list.innerHTML = '<div style="font-size:13px; color:var(--ink-soft)">No characters created yet.</div>';
      return;
    }
    list.innerHTML = '';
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

      const delBtn = document.createElement('button');
      delBtn.className = 'btn-festive';
      delBtn.style.cssText = 'padding:4px 10px;font-size:12px';
      delBtn.textContent = 'Remove';
      delBtn.onclick = () => fetch(`/api/characters/${encodeURIComponent(c.id)}?village=${encodeURIComponent(villageSlug)}`, { method: 'DELETE' });

      actions.append(lookBtn, spotBtn, delBtn);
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
    const bgSrc = isInterior ? '/assets/scenes/interior.jpg' : (districts[activeDistrict]?.image || '/assets/scenes/village.jpg');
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
      const res = await fetch(`/api/state?village=${encodeURIComponent(villageSlug)}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const nextState = data.state;
      if (!nextState) return;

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
        if (!isEmbed && window.HolidayFeudStage) window.HolidayFeudStage.refreshCast();
      }
      if (data.feud && !isEmbed && window.HolidayFeudStage) {
        window.HolidayFeudStage.onSync(data.feud);
      }
    } catch (_) {}
  }

  function scheduleWsReconnect() {
    if (wsReconnectTimer) return;
    wsReconnectTimer = setTimeout(() => {
      wsReconnectTimer = null;
      connectWs();
    }, 2500);
  }

  function connectWs() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const sock = new WebSocket(`${proto}//${location.host}/ws?village=${encodeURIComponent(villageSlug)}`);
    ws = sock;
    sock.onmessage = (evt) => {
      try { handleServerMessage(JSON.parse(evt.data)); } catch (_) {}
    };
    sock.onerror = () => {
      try { sock.close(); } catch (_) {}
    };
    sock.onclose = () => {
      if (ws === sock) ws = null;
      scheduleWsReconnect();
    };
    if (!stateWatchdogTimer) {
      stateWatchdogTimer = setInterval(() => {
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          connectWs();
        }
        syncLatestStateQuietly();
      }, 15000);
      window.addEventListener('online', () => {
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
      if (msg.districts) districts = msg.districts;
      if (msg.zones && catalog) catalog.zones = msg.zones;
      renderDistricts();
      applyStageSettings();
      updateAiStatusUi();
      const validIds = new Set(appState.characters.map((c) => c.id));
      for (const id of [...charDomMap.keys()]) if (!validIds.has(id)) removeCharacterDom(id);
      for (const ch of appState.characters) renderCharacter(ch);
      updateGuestCounters();
      if (msg.feud && !isEmbed && window.HolidayFeudStage) window.HolidayFeudStage.onSync(msg.feud);
      return;
    }

    if (msg.type === 'feud:sync' && msg.feud) {
      if (!isEmbed && window.HolidayFeudStage) window.HolidayFeudStage.onSync(msg.feud);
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

    if (msg.type === 'district:added') {
      appState = msg.state;
      districts = msg.districts;
      if (catalog && msg.zones) catalog.zones = msg.zones;
      renderDistricts();
      goToDistrict(msg.district.index, { quiet: true });
      window.HolidayAudio.playArrival();
      spawnSparkleBurst(50, 45, 38);
      showBanner(`🌍 THE WORLD JUST GREW! Welcome to ${msg.district.emoji || '✨'} ${msg.district.name}!`, 5200);
      return;
    }

    if (msg.type === 'poster:created' && msg.poster) {
      appState = msg.state || appState;
      if (!isEmbed) openPosterReveal(msg.poster, { showVideo: false });
      return;
    }

    if (msg.type === 'poster:updated' && msg.poster) {
      appState = msg.state || appState;
      if (!isEmbed && msg.premiereVideo && msg.poster.videoUrl) {
        openPosterReveal(msg.poster, { showVideo: true });
      }
      return;
    }

    if (msg.type === 'character:added') {
      appState.characters = appState.characters.filter((c) => c.id !== msg.character.id);
      appState.characters.push(msg.character);
      renderCharacter(msg.character, { isNew: true });
      updateGuestCounters();
      if (!isEmbed && window.HolidayFeudStage) window.HolidayFeudStage.refreshCast();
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
            ? `📱 ${msg.character.name}'s 9:16 TikTok / IG Holiday Reel is ready!`
            : msg.model3dReady
              ? `🧊 ${msg.character.name}'s 3D Figurine is ready to spin!`
              : msg.sheetReady
                ? `✨ ${msg.character.name} unlocked 4-pose Animated Actions!`
                : null;
      renderCharacter(msg.character, { celebrateText });
      updateGuestCounters();
      if (!isEmbed && window.HolidayFeudStage) window.HolidayFeudStage.refreshCast();

      // Auto-Premiere Talking / Living Holiday Movie on the Big TV!
      if (msg.premiereVideo && !isEmbed) {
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
      triggerCharacterAction(msg.id, msg.action, msg.text, msg.targetId);
      return;
    }

    if (msg.type === 'stage:settings') {
      appState = msg.state;
      applyStageSettings();
      return;
    }

    if (msg.type === 'stage:event') {
      if (msg.event === 'sleigh') triggerSantaFlyby();
      if (msg.event === 'gift-drop') triggerGiftDrop();
      if (msg.event === 'snowball-fight') triggerSnowballFight();
      if (msg.event === 'dance-party' || msg.event === 'opry-jam') triggerOpryJam();
      if (msg.event === 'tree-sparkle') triggerTreeSparkle();
    }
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

    document.getElementById('hotspot-exit').addEventListener('click', () => { window.HolidayAudio.playDoorKnock(); goToDistrict(0); });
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
          : `Join ${appState?.partyTitle || 'Holiday World'}! 🎄🎸`;
      }
      if (qrPill && joinUrl) {
        qrPill.textContent = isFeud ? `${joinUrl}?tab=feud` : joinUrl;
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
      if (window.HolidayFeudStage) window.HolidayFeudStage.open().catch(() => {});
    });
    document.getElementById('btn-gifts').addEventListener('click', () => fireStageEvent('gift-drop', triggerGiftDrop));
    document.getElementById('btn-opry-jam').addEventListener('click', () => fireStageEvent('opry-jam', triggerOpryJam));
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

      listEl.innerHTML = '';
      for (const t of window.HolidayAudio.getJukeboxTracks()) {
        const isCurrent = playing && activeKey === t.key;
        const row = document.createElement('div');
        row.className = `jukebox-track-row${isCurrent ? ' is-playing' : ''}`;
        row.innerHTML = `
          <div class="jukebox-track-info">
            <div class="jukebox-track-title">${t.index}. ${t.emoji || '🎶'} ${escapeHtml(t.label)}</div>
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
          window.HolidayAudio.playTrack(t.key);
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
            if (!playing || activeKey !== t.key) window.HolidayAudio.playTrack(t.key);
            showLyricsForTrack(t.key);
            renderJukeboxModal();
          };
          acts.appendChild(lyrBtn);
        }
        row.appendChild(acts);
        listEl.appendChild(row);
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
            window.HolidayAudio.playTrack(t.key);
            if (jukeboxLyricsPanel) jukeboxLyricsPanel.classList.add('is-hidden');
            renderJukeboxModal();
          };
          instEl.appendChild(b);
        }
      }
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
        window.HolidayAudio.startMusic();
        showBanner(`🎶 Now Playing: ${window.HolidayAudio.getCurrentTrack().label}`, 3400);
      } else {
        renderJukeboxModal();
        openModal('modal-jukebox');
      }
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
      renderJukeboxModal();
      openModal('modal-jukebox');
    });
    document.getElementById('btn-jb-lyrics')?.addEventListener('click', () => {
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

    document.getElementById('btn-host').addEventListener('click', () => {
      renderHostGuestList();
      updateAiStatusUi();
      openModal('modal-host');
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

    document.getElementById('spot-remove').addEventListener('click', () => {
      if (!spotlightCharId) return;
      fetch(`/api/characters/${encodeURIComponent(spotlightCharId)}?village=${encodeURIComponent(villageSlug)}`, { method: 'DELETE' });
      closeModal('modal-spotlight');
    });

    document.getElementById('btn-save-title').addEventListener('click', () => {
      const partyTitle = document.getElementById('input-party-title').value.trim() || 'Holiday World';
      fireStageEvent('settings', null, { partyTitle });
    });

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

    document.getElementById('btn-create-village').addEventListener('click', async () => {
      const name = document.getElementById('input-new-village').value.trim();
      if (!name) return;
      const res = await fetch('/api/villages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (data.tvUrl) {
        document.getElementById('new-village-result').innerHTML = `Created! Open <a href="${data.tvUrl}" style="color:var(--holly-red-dark)">${data.tvUrl}</a>`;
      }
    });

    window.addEventListener('resize', () => {
      resizeCanvas();
      for (const entry of charDomMap.values()) renderCharacter(entry.char);
    });
  }

  async function init() {
    resizeCanvas();
    wireUi();
    requestAnimationFrame(tickFx);

    const res = await fetch(`/api/state?village=${encodeURIComponent(villageSlug)}`);
    const data = await res.json();
    appState = data.state;
    catalog = data.catalog;
    districts = catalog.districts || [];
    aiStatus = data.ai;
    joinUrl = data.joinUrl;

    document.getElementById('join-url-pill').textContent = joinUrl;
    renderDistricts();
    applyStageSettings();
    updateAiStatusUi();
    for (const ch of appState.characters) renderCharacter(ch);
    updateGuestCounters();

    if (!isEmbed && window.HolidayFeudStage) {
      window.HolidayFeudStage.init({
        villageSlug,
        isEmbed,
        openQrModal: (mode = 'feud') =>
          window.__showHolidayQrModal ? window.__showHolidayQrModal(mode) : openModal('modal-qr'),
        spawnSparkles: spawnSparkleBurst,
        getCharacters: () => appState?.characters || [],
        restoreVillageMusic: () => window.HolidayAudio.setDistrictTrack(isInterior ? 'interior' : districts[activeDistrict]?.id),
        isSantaLiveActive: () => Boolean(document.getElementById('santa-voice-hud')?.classList.contains('is-active')),
      });
      if (data.feud) window.HolidayFeudStage.onSync(data.feud);
      if (/\/feud\/?$/.test(location.pathname) && !data.feud?.active) {
        window.HolidayFeudStage.open().catch(() => {});
      }
    }

    if (!isEmbed && window.SantaLiveVoice) {
      window.SantaLiveVoice.init({
        getCharacters: () => appState?.characters || [],
        getDistricts: () => districts,
        getPartyTitle: () => appState?.partyTitle || 'Holiday World',
        getCurrentDistrictName: () => (isInterior ? 'Cozy Gingerbread Hearth' : districts[activeDistrict]?.name || 'Gingerbread Lane'),
        goToDistrict: (target) => {
          setAutoDirector(false);
          goToDistrict(target);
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
    }

    connectWs();
  }

  init().catch((err) => console.error('World init failed:', err));
})();
