// Shared Multi-Pose Rankin/Bass & Frosty Character Renderer (TV Stage + Phone Explorer + Studio)

window.PuppetRenderer = (function () {
  function findById(list, id) {
    return (list || []).find((item) => item.id === id) || (list || [])[0];
  }

  function getPoseUrl(char, pose = 'idle') {
    if (char?.frames && char.frames[pose]) return char.frames[pose];
    if (char?.frames && char.frames.idle) return char.frames.idle;
    return char?.heroUrl || char?.baseHeroUrl || '';
  }

  function buildPuppetElement(char, catalog, options = {}) {
    const { showName = true, size = 175, interactive = true, showBadges = true } = options;

    const root = document.createElement('div');
    root.className = 'puppet-root';
    root.style.width = `${size}px`;
    root.style.height = `${Math.round(size * 1.28)}px`;
    if (!interactive) root.style.pointerEvents = 'none';

    const shadow = document.createElement('div');
    shadow.className = 'puppet-shadow';
    root.appendChild(shadow);

    const rig = document.createElement('div');
    rig.className = 'puppet-rig is-idle';
    root.appendChild(rig);

    const wrap = document.createElement('div');
    wrap.className = 'puppet-ai-wrap';

    const img = document.createElement('img');
    img.className = 'puppet-ai-img';
    img.src = getPoseUrl(char, 'idle');
    img.alt = `${char.name} holiday character`;
    img.draggable = false;
    wrap.appendChild(img);
    rig.appendChild(wrap);

    // Preload all 4 animation poses cleanly so pose switching is 0ms crisp!
    if (char.frames) {
      for (const poseUrl of Object.values(char.frames)) {
        if (poseUrl) {
          const preload = new Image();
          preload.src = poseUrl;
        }
      }
    }

    // Store pose switcher helper right on root DOM element
    root.setPose = (poseKey) => {
      const nextSrc = getPoseUrl(char, poseKey);
      if (nextSrc && img.getAttribute('src') !== nextSrc) {
        img.src = nextSrc;
      }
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

    if (showName && char.name) {
      const plate = document.createElement('div');
      plate.className = 'puppet-nameplate';
      plate.textContent = char.name;
      root.appendChild(plate);
    }

    return root;
  }

  return { buildPuppetElement, findById, getPoseUrl };
})();
