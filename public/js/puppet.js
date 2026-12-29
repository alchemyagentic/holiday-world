// Shared Multi-Pose Miniature Character Renderer (TV Stage + Phone Explorer + Studio)
// Uses deterministic alpha-bounds spriteMetrics so feet ALWAYS kiss the ground line,
// body height reflects true relative heights across all poses, and optional Golden Memorial Halos shine cleanly.

window.PuppetRenderer = (function () {
  function findById(list, id) {
    return (list || []).find((item) => item.id === id) || (list || [])[0];
  }

  function getPoseUrl(char, pose = 'idle') {
    if (char?.frames && char.frames[pose]) return char.frames[pose];
    if (char?.frames && char.frames.idle) return char.frames.idle;
    return char?.heroUrl || char?.baseHeroUrl || '';
  }

  function getMetricsForPose(char, poseKey = 'idle') {
    const sm = char?.spriteMetrics || null;
    const frameMap = sm?.frames || null;
    const picked = (frameMap && frameMap[poseKey]) || (frameMap && frameMap.idle) || sm?.hero || null;
    const isPet = char?.subjectType === 'pet';
    if (picked && Number.isFinite(Number(picked.bodyHeightRatio)) && Number(picked.bodyHeightRatio) > 0.2) {
      return {
        bodyHeightRatio: Math.max(0.28, Math.min(1, Number(picked.bodyHeightRatio))),
        visibleHeightRatio: Math.max(0.28, Math.min(1, Number(picked.visibleHeightRatio || picked.bodyHeightRatio))),
        footPadBottomRatio: Math.max(0, Math.min(0.42, Number(picked.footPadBottomRatio || 0))),
        topRatio: Math.max(0, Math.min(0.45, Number(picked.topRatio || 0.06))),
        aspectRatio: Math.max(0.4, Math.min(1.6, Number(picked.aspectRatio || (isPet ? 0.92 : 0.72)))),
        headgearFactor: Math.max(0.95, Math.min(1.25, Number(sm?.headgearFactor || 1))),
      };
    }
    return {
      bodyHeightRatio: 0.86,
      visibleHeightRatio: 0.86,
      footPadBottomRatio: 0.05,
      topRatio: 0.09,
      aspectRatio: isPet ? 0.94 : 0.72,
      headgearFactor: Math.max(0.95, Math.min(1.25, Number(sm?.headgearFactor || 1))),
    };
  }

  function buildPuppetElement(char, catalog, options = {}) {
    const {
      showName = true,
      size = 175,
      bodyHeightPx = null,
      interactive = true,
      showBadges = true,
    } = options;

    const isPet = char?.subjectType === 'pet';
    let currentBodyHeightPx = Math.max(28, Number(bodyHeightPx) || Number(size) || 140);
    let currentPose = 'idle';

    const root = document.createElement('div');
    root.className = `puppet-root${isPet ? ' is-pet' : ''}${char?.inMemoryHalo ? ' has-memorial-halo' : ''}`;
    if (!interactive) root.style.pointerEvents = 'none';

    const shadow = document.createElement('div');
    shadow.className = 'puppet-shadow';
    root.appendChild(shadow);

    const rig = document.createElement('div');
    rig.className = 'puppet-rig is-idle';
    root.appendChild(rig);

    let haloEl = null;
    if (char?.inMemoryHalo) {
      haloEl = document.createElement('div');
      haloEl.className = 'puppet-memorial-halo';
      haloEl.setAttribute('aria-label', 'In loving memory');
      rig.appendChild(haloEl);
    }

    const wrap = document.createElement('div');
    wrap.className = 'puppet-ai-wrap is-normalized';

    const img = document.createElement('img');
    img.className = 'puppet-ai-img';
    img.src = getPoseUrl(char, 'idle');
    img.alt = `${char.name} holiday character`;
    img.draggable = false;
    wrap.appendChild(img);
    rig.appendChild(wrap);

    function applyGeometry(poseKey = currentPose, targetBodyH = currentBodyHeightPx) {
      currentPose = poseKey || 'idle';
      currentBodyHeightPx = Math.max(28, Number(targetBodyH) || 140);
      const m = getMetricsForPose(char, currentPose);

      // Visible character height (head-to-feet) honors true relative height;
      // headgear allowance lets Santa hats / antlers extend ABOVE crown without shrinking the body!
      const visibleContentH = currentBodyHeightPx * m.headgearFactor;
      const imgRenderH = visibleContentH / m.bodyHeightRatio;
      const imgRenderW = imgRenderH * m.aspectRatio;
      const footPadPx = m.footPadBottomRatio * imgRenderH;
      const actualVisiblePx = imgRenderH * (m.visibleHeightRatio || m.bodyHeightRatio);

      const rootW = Math.max(46, Math.round(visibleContentH * Math.min(1.18, m.aspectRatio * 0.92)));
      const rootH = Math.round(visibleContentH);

      root.style.width = `${rootW}px`;
      root.style.height = `${rootH}px`;
      root.dataset.bodyHeightPx = String(Math.round(currentBodyHeightPx));
      root.dataset.visibleHeightPx = String(Math.round(actualVisiblePx));

      img.style.height = `${Math.round(imgRenderH)}px`;
      img.style.width = `${Math.round(imgRenderW)}px`;
      img.style.bottom = `${Math.round(-footPadPx)}px`;

      // Proportionally grounded contact shadow directly under the feet/paws
      const shadowW = Math.max(28, Math.round(visibleContentH * (isPet ? 0.66 : 0.44)));
      const shadowH = Math.max(8, Math.round(shadowW * 0.22));
      shadow.style.width = `${shadowW}px`;
      shadow.style.height = `${shadowH}px`;

      // Subtle glowing golden Memorial Halo floating just above the actual crown/headgear
      if (haloEl) {
        const haloW = Math.max(22, Math.round(currentBodyHeightPx * (isPet ? 0.34 : 0.24)));
        const haloH = Math.max(7, Math.round(haloW * 0.28));
        const topOffset = Math.round(rootH - actualVisiblePx - Math.max(8, haloH * 1.05));
        haloEl.style.width = `${haloW}px`;
        haloEl.style.height = `${haloH}px`;
        haloEl.style.top = `${topOffset}px`;
      }
    }

    applyGeometry('idle', currentBodyHeightPx);

    // Preload all 4 animation poses cleanly so pose switching is 0ms crisp!
    if (char.frames) {
      for (const poseUrl of Object.values(char.frames)) {
        if (poseUrl) {
          const preload = new Image();
          preload.src = poseUrl;
        }
      }
    }

    // Pose switcher preserves exact foot ground contact & body height across every pose!
    root.setPose = (poseKey) => {
      const nextSrc = getPoseUrl(char, poseKey);
      if (nextSrc && img.getAttribute('src') !== nextSrc) {
        img.src = nextSrc;
      }
      applyGeometry(poseKey, currentBodyHeightPx);
    };

    // Dynamic perspective scaler when strolling between far & near ground depths!
    root.setBodyHeightPx = (nextBodyH) => {
      if (!Number.isFinite(Number(nextBodyH))) return;
      if (Math.abs(Number(nextBodyH) - currentBodyHeightPx) < 0.8) return;
      applyGeometry(currentPose, Number(nextBodyH));
    };

    if (showBadges) {
      const badges = [];
      if (char.sheetStatus === 'generating') badges.push('✨ Animating');
      if (char.livingVideoUrl) badges.push('🎬');
      if (char.model3dUrl) badges.push('🧊');

      if (badges.length) {
        const badgeBar = document.createElement('div');
        badgeBar.className = 'puppet-ai-sparkle';
        badgeBar.textContent = badges.join(' ');
        rig.appendChild(badgeBar);
      }
    }

    // NEVER display private height numbers on public character nameplates!
    if (showName && char.name) {
      const plate = document.createElement('div');
      plate.className = 'puppet-nameplate';
      plate.textContent = char.name;
      root.appendChild(plate);
    }

    return root;
  }

  return { buildPuppetElement, findById, getPoseUrl, getMetricsForPose };
})();
