/* Holiday World Welcome Card & Village Hub Controller
 * Optional password-protected entrance: zero private village data is fetched or rendered until unlocked.
 */
(function () {
  const lockedView = document.getElementById('fam-locked-view');
  const hubView = document.getElementById('fam-hub-view');
  const unlockForm = document.getElementById('fam-unlock-form');
  const pwInput = document.getElementById('fam-password');
  const pwToggle = document.getElementById('fam-pw-toggle');
  const pwHint = document.getElementById('fam-pw-hint');
  const rememberChk = document.getElementById('fam-remember');
  const unlockBtn = document.getElementById('fam-unlock-btn');
  const unlockStatus = document.getElementById('fam-unlock-status');

  const WALKTHROUGH_KEY = 'hw_welcome_walkthrough_dismissed_v1';
  const CHALLENGES_KEY = 'hw_welcome_challenges_local_v1';

  let currentSlug = '';
  let currentRoutes = {};
  let currentStatus = null;

  function detectSlugFromPath() {
    const m = location.pathname.match(/^\/v\/([^/]+)\/welcome\/?$/i);
    if (m) return decodeURIComponent(m[1]);
    const qp = new URLSearchParams(location.search).get('village');
    return qp ? qp.trim() : '';
  }

  function getNextParam() {
    const next = new URLSearchParams(location.search).get('next') || '';
    if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/api/') || next.startsWith('/admin')) {
      return '';
    }
    return next;
  }

  function esc(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));
  }

  // Gentle ambient snowfall (respects prefers-reduced-motion)
  function startSnowfall() {
    const canvas = document.getElementById('fam-snow-canvas');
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

    const flakes = Array.from({ length: 48 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 1.1 + Math.random() * 2.4,
      vy: 0.35 + Math.random() * 0.75,
      vx: -0.25 + Math.random() * 0.5,
      a: 0.25 + Math.random() * 0.5,
    }));

    function tick() {
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.vy;
        f.x += f.vx + Math.sin(f.y * 0.012) * 0.25;
        if (f.y > h + 6) {
          f.y = -6;
          f.x = Math.random() * w;
        }
        if (f.x < -6) f.x = w + 6;
        if (f.x > w + 6) f.x = -6;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 250, 240, ${f.a})`;
        ctx.fill();
      }
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  function loadLocalChallengeChecks() {
    try {
      const parsed = JSON.parse(localStorage.getItem(CHALLENGES_KEY) || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveLocalChallengeChecks(map) {
    try {
      localStorage.setItem(CHALLENGES_KEY, JSON.stringify(map));
    } catch (_) {}
  }

  function renderChallenges(stateData) {
    const listEl = document.getElementById('fam-challenge-list');
    const progEl = document.getElementById('fam-challenge-progress');
    if (!listEl) return;

    const st = stateData?.state || {};
    const chars = Array.isArray(st.characters) ? st.characters : [];
    const snowballs = Number(st.snowballStats?.totalThrown || 0);
    const guestbookCount = Array.isArray(st.guestbook) ? st.guestbook.length : 0;
    const posterCount = Array.isArray(st.posters) ? st.posters.length : 0;
    const localChecks = loadLocalChallengeChecks();

    const items = [
      {
        id: 'everyone-in',
        title: '🎄 Get everyone into the village',
        desc:
          chars.length > 0
            ? `${chars.length} ${chars.length === 1 ? 'villager is' : 'villagers & pets are'} already in — bring the whole crew together!`
            : 'Turn yourself, friends, family, and pets into holiday miniatures!',
        autoDone: chars.length >= 8,
        href: currentRoutes.studioUrl,
        cta: 'Add Character',
      },
      {
        id: 'explore-map',
        title: '🗺️ Explore every district on the map',
        desc: 'Hop across Gingerbread Lane, Cozy Hearth, Starlight Rink, Santa’s Toy Workshop, and the Alpine Chalet.',
        autoDone: false,
        href: currentRoutes.mapUrl || currentRoutes.worldPhoneUrl || currentRoutes.villageUrl,
        cta: 'Open Map',
      },
      {
        id: 'snowball-fight',
        title: '❄️ Start a village snowball fight',
        desc:
          snowballs > 0
            ? `${snowballs} ${snowballs === 1 ? 'snowball' : 'snowballs'} thrown so far — pick a target and fire away!`
            : 'Pick someone in the village and launch the first snowball of the season!',
        autoDone: snowballs > 0,
        href: currentRoutes.snowballPhoneUrl || currentRoutes.playPhoneUrl || currentRoutes.worldPhoneUrl,
        cta: 'Throw Snowball',
      },
      {
        id: 'leave-greeting',
        title: '💌 Leave a holiday greeting',
        desc:
          guestbookCount > 0
            ? `${guestbookCount} ${guestbookCount === 1 ? 'note' : 'notes'} in the Guestbook — add yours!`
            : 'Sign the Holiday Guestbook with a wish or favorite winter memory.',
        autoDone: guestbookCount > 0,
        href: currentRoutes.guestbookUrl,
        cta: 'Sign Book',
      },
      {
        id: 'group-portrait',
        title: '📸 Frame a group holiday portrait',
        desc:
          posterCount > 0
            ? `${posterCount} ${posterCount === 1 ? 'portrait' : 'portraits'} framed so far — gather the crew for a new one!`
            : 'Gather everyone into one framed holiday card portrait.',
        autoDone: posterCount > 0,
        href: currentRoutes.mobileCardUrl || currentRoutes.portraitUrl,
        cta: 'Take Portrait',
      },
      {
        id: 'decorate-tree',
        title: '🎄 Hang an ornament on the Community Tree',
        desc: 'Craft a custom ornament, add a note or voice message, and watch the village tree sparkle!',
        autoDone: false,
        href: currentRoutes.treeUrl || `/v/${encodeURIComponent(currentSlug)}/tree`,
        cta: 'Open Tree',
      },
    ];

    let doneCount = 0;
    listEl.innerHTML = '';
    for (const item of items) {
      const checked = localChecks[item.id] !== undefined ? Boolean(localChecks[item.id]) : Boolean(item.autoDone);
      if (checked) doneCount += 1;

      const row = document.createElement('div');
      row.className = `fam-challenge-item${checked ? ' is-done' : ''}`;
      row.innerHTML = `
        <button type="button" class="fam-challenge-check" aria-pressed="${checked ? 'true' : 'false'}" title="Mark complete">
          ${checked ? '✓' : ''}
        </button>
        <div class="fam-challenge-copy">
          <strong>${esc(item.title)}</strong>
          <span>${esc(item.desc)}</span>
        </div>
        <a class="fam-challenge-link" href="${esc(item.href || '#')}">${esc(item.cta)} →</a>
      `;
      row.querySelector('.fam-challenge-check').addEventListener('click', () => {
        const nextMap = loadLocalChallengeChecks();
        nextMap[item.id] = !checked;
        saveLocalChallengeChecks(nextMap);
        renderChallenges(stateData);
      });
      listEl.appendChild(row);
    }

    if (progEl) {
      progEl.textContent = `${doneCount} / ${items.length} Completed`;
    }
  }

  function withQueryParam(url, key, val) {
    if (!url) return url;
    try {
      const u = new URL(url, window.location.origin);
      u.searchParams.set(key, val);
      return `${u.pathname}${u.search}${u.hash}`;
    } catch (_) {
      return `${url}${url.includes('?') ? '&' : '?'}${encodeURIComponent(key)}=${encodeURIComponent(val)}`;
    }
  }

  function wireActionRoutes(routes) {
    const isPhone = typeof window !== 'undefined' && window.innerWidth <= 767;
    const tvHref = routes.tvBigScreenUrl || routes.villageUrl;
    const desktopVillageHref = withQueryParam(routes.villageUrl, 'view', 'village');
    const playHref = isPhone ? (routes.playPhoneUrl || routes.worldPhoneUrl || desktopVillageHref) : desktopVillageHref;
    const cardHref = routes.mobileCardUrl || routes.portraitUrl;
    const findHref = routes.findCharacterUrl ? `${routes.findCharacterUrl}&find=1` : routes.findCharacterUrl;
    const mapHref = isPhone ? (routes.worldPhoneUrl || routes.mapUrl || desktopVillageHref) : (routes.mapUrl || desktopVillageHref);
    const map = {
      'p5-create': routes.studioUrl,
      'p5-find': findHref,
      'p5-play': playHref,
      'p5-card': cardHref,
      'p5-book': routes.bookUrl,
      'act-join-village': playHref,
      'act-create-char': routes.studioUrl,
      'act-find-char': findHref,
      'act-visit-map': mapHref,
      'act-play-feud': routes.feudPhoneUrl || routes.feudUrl,
      'act-play-games': routes.gamesUrl || `/v/${encodeURIComponent(currentSlug)}/games`,
      'act-family-pic': cardHref,
      'act-guestbook': routes.guestbookUrl,
      'act-picture-book': routes.bookUrl,
      'btn-mission-create': routes.studioUrl,
      'btn-mission-tree': routes.treeUrl || `/v/${encodeURIComponent(currentSlug)}/tree`,
      'btn-mission-find': findHref,
      'act-family-tree': routes.treeUrl || `/v/${encodeURIComponent(currentSlug)}/tree`,
      'fam-cast-see-all': findHref,
      'btn-fam-bigscreen': tvHref,
      'btn-hero-bigscreen': tvHref,
      'btn-howto-bigscreen': tvHref,
      'btn-open-tv-now': tvHref,
      'btn-open-feud-tv': routes.feudUrl,
    };
    for (const [id, url] of Object.entries(map)) {
      const el = document.getElementById(id);
      if (el && url) el.setAttribute('href', url);
    }
  }

  // =========================================================================
  // AUTHENTICATED FAMILY CHRISTMAS CARD PLAYER (PROTECTED BEHIND PASSWORD)
  // =========================================================================
  let cardStillMode = false;
  let cardControlsWired = false;
  let currentFeaturedCard = null;

  function resolveFeaturedFamilyCard(data) {
    const st = data?.state || {};
    const posters = Array.isArray(st.posters) ? st.posters : [];
    const memories = Array.isArray(st.memories) ? st.memories : [];
    const override = data?.familyGate?.featuredCard || st?.familyGate?.featuredCard || null;

    const anyPoster = posters.find((p) => p.url || p.imageUrl);
    const defaultStill =
      (override && override.posterUrl) ||
      (anyPoster && (anyPoster.url || anyPoster.imageUrl)) ||
      '/assets/scenes/village.jpg';

    const widescreenMemVideo = memories.find(
      (m) => m && m.kind === 'video' && m.url && !/9:16|vertical|phone/i.test(String(m.caption || ''))
    );
    const animatedPoster = posters.find((p) => p && p.videoUrl);

    const videoUrl =
      (override && override.videoUrl) ||
      (animatedPoster && animatedPoster.videoUrl) ||
      (widescreenMemVideo && widescreenMemVideo.url) ||
      '';

    const title =
      (override && override.title) ||
      (animatedPoster?.title || anyPoster?.title || 'Holiday Village Greeting Card');

    const subtitle =
      (override && override.subtitle) ||
      (animatedPoster
        ? `${animatedPoster.districtName || 'Holiday World'} • Animated Holiday Card (tap Sound On for audio!).`
        : 'Welcome to Holiday World — explore Gingerbread Lane, decorate the tree, and play together.');

    return { videoUrl, posterUrl: defaultStill, title, subtitle };
  }

  function syncCardControlUi() {
    const video = document.getElementById('fam-card-video');
    const still = document.getElementById('fam-card-still');
    const soundBtn = document.getElementById('btn-card-sound');
    const soundOverlay = document.getElementById('btn-card-sound-overlay');
    const playBtn = document.getElementById('btn-card-playpause');
    const replayBtn = document.getElementById('btn-card-replay');
    const stillBtn = document.getElementById('btn-card-still-toggle');
    if (!video || !still) return;

    const hasVideo = Boolean(currentFeaturedCard && currentFeaturedCard.videoUrl);
    if (!hasVideo) {
      video.classList.add('is-hidden');
      still.classList.remove('is-hidden');
      if (soundBtn) soundBtn.classList.add('is-hidden');
      if (soundOverlay) soundOverlay.classList.add('is-hidden');
      if (playBtn) playBtn.classList.add('is-hidden');
      if (replayBtn) replayBtn.classList.add('is-hidden');
      if (stillBtn) stillBtn.classList.add('is-hidden');
      return;
    }

    if (soundBtn) soundBtn.classList.remove('is-hidden');
    if (playBtn) playBtn.classList.remove('is-hidden');
    if (replayBtn) replayBtn.classList.remove('is-hidden');
    if (stillBtn) stillBtn.classList.remove('is-hidden');

    video.classList.toggle('is-hidden', cardStillMode);
    still.classList.toggle('is-hidden', !cardStillMode);

    if (stillBtn) {
      stillBtn.textContent = cardStillMode ? '🎬 Watch Video' : '🖼️ Still Card';
    }
    if (soundBtn) {
      soundBtn.textContent = video.muted ? '🔊 Sound On' : '🔇 Mute';
      soundBtn.classList.toggle('fam-btn-gold', video.muted);
      soundBtn.classList.toggle('fam-btn-ghost', !video.muted);
    }
    if (soundOverlay) {
      const showChip = !cardStillMode && video.muted;
      soundOverlay.classList.toggle('is-hidden', !showChip);
    }
    if (playBtn) {
      playBtn.textContent = cardStillMode || video.paused ? '▶ Play' : '⏸ Pause';
    }
  }

  function wireFeaturedCardControls() {
    if (cardControlsWired) return;
    cardControlsWired = true;
    const video = document.getElementById('fam-card-video');
    const soundBtn = document.getElementById('btn-card-sound');
    const soundOverlay = document.getElementById('btn-card-sound-overlay');
    const replayBtn = document.getElementById('btn-card-replay');
    const playBtn = document.getElementById('btn-card-playpause');
    const stillBtn = document.getElementById('btn-card-still-toggle');
    if (!video) return;

    const toggleSound = () => {
      if (!currentFeaturedCard?.videoUrl) return;
      if (cardStillMode) {
        cardStillMode = false;
        video.muted = false;
        pauseFamilySongForMovie();
        video.play().catch(() => {});
      } else {
        video.muted = !video.muted;
        if (!video.muted) {
          pauseFamilySongForMovie();
          if (video.paused) video.play().catch(() => {});
        }
      }
      syncCardControlUi();
    };

    soundBtn?.addEventListener('click', toggleSound);
    soundOverlay?.addEventListener('click', () => {
      if (!currentFeaturedCard?.videoUrl) return;
      cardStillMode = false;
      video.muted = false;
      pauseFamilySongForMovie();
      video.play().catch(() => {});
      syncCardControlUi();
    });

    replayBtn?.addEventListener('click', () => {
      if (!currentFeaturedCard?.videoUrl) return;
      cardStillMode = false;
      if (!video.muted) pauseFamilySongForMovie();
      try {
        video.currentTime = 0;
      } catch (_) {}
      video.play().catch(() => {});
      syncCardControlUi();
    });

    playBtn?.addEventListener('click', () => {
      if (!currentFeaturedCard?.videoUrl) return;
      if (cardStillMode || video.paused) {
        cardStillMode = false;
        if (!video.muted) pauseFamilySongForMovie();
        video.play().catch(() => {});
      } else {
        video.pause();
      }
      syncCardControlUi();
    });

    stillBtn?.addEventListener('click', () => {
      if (!currentFeaturedCard?.videoUrl) return;
      cardStillMode = !cardStillMode;
      if (cardStillMode) {
        video.pause();
      } else {
        video.play().catch(() => {});
      }
      syncCardControlUi();
    });

    video.addEventListener('play', syncCardControlUi);
    video.addEventListener('pause', syncCardControlUi);
    video.addEventListener('volumechange', () => {
      if (!video.muted && !video.paused) pauseFamilySongForMovie();
      syncCardControlUi();
    });
    video.addEventListener('error', () => {
      // Graceful fallback to high-res still if a browser cannot decode the video
      cardStillMode = true;
      syncCardControlUi();
    });
  }

  // =========================================================================
  // BUNDLED INSTRUMENTAL SOUNDTRACK PLAYER (Coordinates with Card Video)
  // =========================================================================
  const VILLAGE_SONGS = {
    vintage: {
      id: 'vintage',
      url: '/assets/audio/music/vintage-1964.mp3',
      emoji: '🎹',
      version: '1964 Vintage Holiday',
      subtitle: '1964 Vintage Holiday • Classic Gingerbread Lane Score',
      durationFallback: '0:55',
    },
    hearth: {
      id: 'hearth',
      url: '/assets/audio/music/cozy-hearth-lullaby.mp3',
      emoji: '🔥',
      version: 'Cozy Hearth Lullaby',
      subtitle: 'Cozy Hearth Lullaby • Warm Fireside Instrumental',
      durationFallback: '1:32',
    },
    ice: {
      id: 'ice',
      url: '/assets/audio/music/starlight-ice-waltz.mp3',
      emoji: '⛸️',
      version: 'Starlight Ice Waltz',
      subtitle: 'Starlight Ice Waltz • Sparkling Rink Instrumental',
      durationFallback: '1:28',
    },
  };

  let famSongEl = null;
  let famSongKey = 'vintage';
  let famSongWired = false;

  function fmtSongTime(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? '0' : ''}${r}`;
  }

  function syncFamilySongUi() {
    const meta = VILLAGE_SONGS[famSongKey] || VILLAGE_SONGS.vintage;
    const playing = Boolean(famSongEl && !famSongEl.paused && !famSongEl.ended);
    const btn = document.getElementById('btn-fam-listen-song');
    const disc = document.getElementById('fam-song-disc');
    const titleEl = document.getElementById('fam-song-title');
    const sub = document.getElementById('fam-song-sub');
    const progRow = document.getElementById('fam-song-progress-row');
    const seek = document.getElementById('fam-song-seek');
    const timeEl = document.getElementById('fam-song-time');

    if (disc) {
      disc.textContent = meta.emoji;
      disc.classList.toggle('is-playing', playing);
    }
    if (titleEl) titleEl.textContent = `${meta.version} (Instrumental)`;
    if (sub) sub.textContent = meta.subtitle;
    if (btn) {
      btn.classList.toggle('is-playing', playing);
      btn.textContent = playing
        ? `⏸ Pause — ${meta.version}`
        : famSongEl && famSongEl.currentTime > 0 && !famSongEl.ended
          ? `▶️ Resume — ${meta.version}`
          : '🎵 Listen to Village Soundtrack';
    }
    if (progRow) {
      progRow.classList.toggle('is-hidden', !famSongEl);
    }
    if (famSongEl && seek && timeEl) {
      const dur = Number.isFinite(famSongEl.duration) && famSongEl.duration > 0 ? famSongEl.duration : 0;
      const cur = Number.isFinite(famSongEl.currentTime) ? famSongEl.currentTime : 0;
      seek.value = dur > 0 ? String(Math.round((cur / dur) * 1000)) : '0';
      seek.max = '1000';
      timeEl.textContent = `${fmtSongTime(cur)} / ${dur > 0 ? fmtSongTime(dur) : meta.durationFallback}`;
    }
    document.querySelectorAll('.fam-song-ver-pill').forEach((p) => {
      p.classList.toggle('is-active', p.dataset.songId === famSongKey);
    });
  }

  function muteWelcomeMovieForSong() {
    const video = document.getElementById('fam-card-video');
    if (video && !video.muted) {
      video.muted = true;
      syncCardControlUi();
    }
  }

  function pauseFamilySongForMovie() {
    if (famSongEl && !famSongEl.paused) {
      try {
        famSongEl.pause();
      } catch (_) {}
      syncFamilySongUi();
    }
  }

  function playFamilySong(key, { toggleIfSame = false } = {}) {
    const targetKey = VILLAGE_SONGS[key] ? key : 'vintage';
    const meta = VILLAGE_SONGS[targetKey];
    const sameTrack = famSongEl && famSongKey === targetKey;

    if (sameTrack && toggleIfSame) {
      if (!famSongEl.paused) {
        famSongEl.pause();
        syncFamilySongUi();
        return;
      }
      muteWelcomeMovieForSong();
      famSongEl.play().then(syncFamilySongUi).catch(syncFamilySongUi);
      return;
    }

    if (famSongEl) {
      try {
        famSongEl.pause();
      } catch (_) {}
      famSongEl = null;
    }
    famSongKey = targetKey;
    muteWelcomeMovieForSong();

    const a = new Audio(meta.url);
    a.preload = 'auto';
    a.loop = true;
    a.volume = 0.72;
    famSongEl = a;

    a.addEventListener('timeupdate', syncFamilySongUi);
    a.addEventListener('loadedmetadata', syncFamilySongUi);
    a.addEventListener('play', syncFamilySongUi);
    a.addEventListener('pause', syncFamilySongUi);
    a.addEventListener('ended', () => {
      syncFamilySongUi();
    });
    a.play().then(syncFamilySongUi).catch(syncFamilySongUi);
    syncFamilySongUi();
  }

  function stopFamilySongPlayback() {
    if (famSongEl) {
      try {
        famSongEl.pause();
        famSongEl.removeAttribute('src');
        famSongEl.load();
      } catch (_) {}
      famSongEl = null;
    }
    famSongKey = 'vintage';
    syncFamilySongUi();
  }

  function updateWelcomeSongPresenceNote(presence) {
    const noteEl = document.getElementById('fam-song-room-note');
    if (!noteEl) return;
    const tvs = Number(presence?.tvs || 0);
    const isPhone = typeof window !== 'undefined' && window.innerWidth <= 767;
    if (tvs > 0 && isPhone) {
      noteEl.textContent = `📺 ${tvs} Big Screen TV${tvs === 1 ? ' is' : 's are'} live — best with headphones or solo listening (playing on your phone won’t interrupt the TV).`;
      noteEl.classList.remove('is-hidden');
    } else {
      noteEl.classList.add('is-hidden');
    }
  }

  function wireFamilySongControls() {
    if (famSongWired) return;
    famSongWired = true;
    document.getElementById('btn-fam-listen-song')?.addEventListener('click', () => {
      playFamilySong(famSongKey, { toggleIfSame: true });
    });
    document.querySelectorAll('.fam-song-ver-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        const k = pill.dataset.songId || 'vintage';
        if (famSongEl && famSongKey === k && !famSongEl.paused) {
          famSongEl.pause();
          syncFamilySongUi();
        } else {
          playFamilySong(k, { toggleIfSame: false });
        }
      });
    });
    document.getElementById('fam-song-seek')?.addEventListener('input', (e) => {
      if (!famSongEl || !Number.isFinite(famSongEl.duration) || famSongEl.duration <= 0) return;
      const pct = Number(e.target.value) / 1000;
      try {
        famSongEl.currentTime = Math.max(0, Math.min(famSongEl.duration, pct * famSongEl.duration));
      } catch (_) {}
      syncFamilySongUi();
    });
    syncFamilySongUi();
  }

  function renderFeaturedFamilyCard(data) {
    wireFeaturedCardControls();
    wireFamilySongControls();
    const card = resolveFeaturedFamilyCard(data);
    currentFeaturedCard = card;

    const video = document.getElementById('fam-card-video');
    const still = document.getElementById('fam-card-still');
    const caption = document.getElementById('fam-card-caption');
    const heading = document.getElementById('fam-card-heading');
    if (heading && card.title) heading.textContent = `🎄 ${card.title}`;
    if (caption) caption.textContent = card.subtitle;
    if (still && card.posterUrl) still.src = card.posterUrl;

    if (video) {
      if (card.posterUrl) video.setAttribute('poster', card.posterUrl);
      if (card.videoUrl) {
        if (video.getAttribute('src') !== card.videoUrl) {
          video.src = card.videoUrl;
          video.muted = true;
        }
        const prefersReduced =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        cardStillMode = Boolean(prefersReduced);
        if (!cardStillMode) {
          video.play().catch(() => {
            // Autoplay blocked -> stay cleanly on poster still with Play button ready
            cardStillMode = true;
            syncCardControlUi();
          });
        }
      } else {
        video.removeAttribute('src');
        cardStillMode = true;
      }
    }
    syncCardControlUi();
  }

  function stopFeaturedCardPlayback() {
    stopFamilySongPlayback();
    const video = document.getElementById('fam-card-video');
    const still = document.getElementById('fam-card-still');
    if (video) {
      try {
        video.pause();
      } catch (_) {}
      video.muted = true;
      video.removeAttribute('src');
      video.removeAttribute('poster');
      try {
        video.load();
      } catch (_) {}
    }
    if (still) {
      still.removeAttribute('src');
    }
    currentFeaturedCard = null;
  }

  // =========================================================================
  // LOOK WHO'S HERE FOR CHRISTMAS — DYNAMIC COUNT + LIVING GROWING VILLAGE
  // =========================================================================
  function formatGrowingCountLine(chars) {
    const people = chars.filter((c) => c && c.subjectType !== 'pet').length;
    const pets = chars.filter((c) => c && c.subjectType === 'pet').length;
    if (people > 0 && pets > 0) {
      const pLabel = people === 1 ? 'family member' : 'family members';
      const dLabel = pets === 1 ? 'slightly better-behaved dog' : 'slightly better-behaved dogs';
      return `“${people} ${pLabel} and ${pets} ${dLabel} have joined us so far.”`;
    }
    if (people > 0) {
      return `“${people} family ${people === 1 ? 'member has' : 'members have'} joined us so far — pets welcome too!”`;
    }
    if (pets > 0) {
      return `“${pets} festive ${pets === 1 ? 'pup has' : 'pups have'} arrived first — jump in and join them!”`;
    }
    return '“Our snowy village is lit up and ready for the first family member to join!”';
  }

  function renderLivingVillageScene(chars) {
    const lineEl = document.getElementById('fam-growing-line');
    const castLayer = document.getElementById('fam-living-cast');
    if (lineEl) lineEl.textContent = formatGrowingCountLine(chars);
    if (!castLayer) return;

    if (!chars.length) {
      castLayer.innerHTML = `
        <div class="fam-living-empty">
          <a class="fam-btn fam-btn-gold" href="${esc(currentRoutes.studioUrl)}">✨ Be the First in the Village →</a>
        </div>
      `;
      return;
    }

    const people = chars
      .filter((c) => c && c.subjectType !== 'pet')
      .slice()
      .sort((a, b) => Number(b.relativeHeightFactor || 1) - Number(a.relativeHeightFactor || 1));
    const pets = chars
      .filter((c) => c && c.subjectType === 'pet')
      .slice()
      .sort((a, b) => Number(b.relativeHeightFactor || 0.45) - Number(a.relativeHeightFactor || 0.45));

    // Arrange people in 1, 2, or 3 cleanly staggered rows (tallest in back row, shorter/children in front row!)
    const rowCount = people.length <= 10 ? 1 : people.length <= 24 ? 2 : 3;
    const rows = Array.from({ length: rowCount }, () => []);
    if (rowCount === 1) {
      rows[0] = people;
    } else {
      const perRow = Math.ceil(people.length / rowCount);
      people.forEach((p, idx) => {
        const r = Math.min(rowCount - 1, Math.floor(idx / perRow));
        rows[r].push(p);
      });
    }

    const itemsHtml = [];
    const baseHref = `/v/${encodeURIComponent(currentSlug)}/join?tab=play&char=`;

    rows.forEach((rowChars, rowIdx) => {
      if (!rowChars.length) return;
      const depthFromBack = rowIdx;
      const bottomPct =
        rowCount === 1
          ? 12
          : rowCount === 2
            ? depthFromBack === 0
              ? 24
              : 10
            : [30, 19, 8][depthFromBack];
      const baseHeightPct =
        rowCount === 1
          ? Math.max(44, Math.min(60, 68 - rowChars.length * 1.9))
          : rowCount === 2
            ? depthFromBack === 0
              ? 43
              : 48
            : [35, 39, 43][depthFromBack];

      // True half-step shoulder staggering between back & front rows so zero faces get blocked
      const marginPct = rowChars.length <= 4 ? 17 : rowChars.length <= 8 ? 9 : 6;
      const spanPct = 100 - marginPct * 2;
      const stepPct = rowChars.length > 1 ? spanPct / (rowChars.length - 1) : 0;
      const halfOffset = rowCount > 1 && rowChars.length > 1 ? (depthFromBack % 2 === 0 ? -stepPct * 0.24 : stepPct * 0.24) : 0;

      rowChars.forEach((c, i) => {
        const t = rowChars.length === 1 ? 0.5 : i / (rowChars.length - 1);
        const leftPct = Math.max(6, Math.min(94, marginPct + t * spanPct + halfOffset));
        const relFactor = Number(c.relativeHeightFactor) || (Number(c.scale) >= 0.7 && Number(c.scale) <= 1.15 ? Number(c.scale) : 1);
        const clampedFactor = Math.max(0.55, Math.min(1.16, relFactor));
        const heightPct = Math.round(baseHeightPct * clampedFactor);
        const z = 5 + depthFromBack * 10 + (i % 3);
        const delay = ((i * 0.55 + depthFromBack * 0.9) % 3.8).toFixed(2);
        const imgSrc = c.heroUrl || c.frames?.idle || '';
        if (!imgSrc) return;
        const haloHtml = c.inMemoryHalo ? '<span class="fam-living-halo" aria-label="In loving memory"></span>' : '';
        itemsHtml.push(`
          <a
            class="fam-living-char${c.inMemoryHalo ? ' has-halo' : ''}"
            href="${esc(baseHref + encodeURIComponent(c.id))}"
            style="left:${leftPct.toFixed(1)}%;bottom:${bottomPct}%;height:${heightPct}%;z-index:${z}"
            title="Play as ${esc(c.name)}"
          >
            ${haloHtml}
            <span class="fam-living-shadow" aria-hidden="true"></span>
            <img src="${esc(imgSrc)}" alt="${esc(c.name)}" style="animation-delay:${delay}s" loading="lazy" />
            <span class="fam-living-name">${esc(c.name)}</span>
          </a>
        `);
      });
    });

    // Arrange dogs & pets naturally in the foreground snow row, scaled proportionally by pet size
    if (pets.length) {
      const petMargin = pets.length <= 2 ? 32 : pets.length <= 5 ? 18 : 9;
      const petSpan = 100 - petMargin * 2;
      const petBasePct = Math.max(24, Math.min(34, 37 - pets.length * 1.2));
      pets.forEach((pet, i) => {
        const t = pets.length === 1 ? 0.5 : i / (pets.length - 1);
        const leftPct = petMargin + t * petSpan;
        const delay = ((i * 0.7 + 0.4) % 3.5).toFixed(2);
        const imgSrc = pet.heroUrl || pet.frames?.idle || '';
        if (!imgSrc) return;
        const petFactor = Math.max(0.58, Math.min(1.22, (Number(pet.relativeHeightFactor) || 0.44) / 0.44));
        const petHeightPct = Math.round(petBasePct * petFactor);
        const haloHtml = pet.inMemoryHalo ? '<span class="fam-living-halo" aria-label="In loving memory"></span>' : '';
        itemsHtml.push(`
          <a
            class="fam-living-char is-pet${pet.inMemoryHalo ? ' has-halo' : ''}"
            href="${esc(baseHref + encodeURIComponent(pet.id))}"
            style="left:${leftPct.toFixed(1)}%;bottom:3%;height:${petHeightPct}%;z-index:${32 + i}"
            title="Play as ${esc(pet.name)}"
          >
            ${haloHtml}
            <span class="fam-living-shadow" aria-hidden="true"></span>
            <img src="${esc(imgSrc)}" alt="${esc(pet.name)}" style="animation-delay:${delay}s" loading="lazy" />
            <span class="fam-living-name">🐾 ${esc(pet.name)}</span>
          </a>
        `);
      });
    }

    castLayer.innerHTML = itemsHtml.join('');
  }

  function renderUnlockedVisuals(data) {
    const st = data?.state || {};
    const chars = Array.isArray(st.characters) ? st.characters : [];
    const districts = Array.isArray(data?.catalog?.districts) ? data.catalog.districts : [];
    const posters = Array.isArray(st.posters) ? st.posters : [];
    const guestbook = Array.isArray(st.guestbook) ? st.guestbook : [];

    const titleEl = document.getElementById('fam-hub-title');
    const subEl = document.getElementById('fam-hub-sub');
    if (titleEl && st.partyTitle) {
      const trimmedTitle = String(st.partyTitle).trim();
      titleEl.textContent = /christmas world$/i.test(trimmedTitle)
        ? `🎄 ${trimmedTitle}`
        : `🎄 ${trimmedTitle} Christmas World`;
    }
    if (subEl) {
      subEl.textContent =
        'Celebrate together from one couch or across miles — play right from your phone, or put the village on your living-room TV.';
    }

    // 1. Render featured greeting card (video + still fallback)
    renderFeaturedFamilyCard(data);

    // 2. Render "LOOK WHO'S HERE" dynamic counter & living growing village
    renderLivingVillageScene(chars);

    // 2b. Live Village Progress strip (characters, tree ornaments & scavenger hunt)
    const treeSum = data?.treeSummary || currentStatus?.treeSummary || { ornamentsCount: 0, voiceMessagesCount: 0 };
    const scavSum = data?.scavengerSummary || currentStatus?.scavengerSummary || { foundCount: 0, totalCount: 26, earnedOrnamentsCount: 0 };
    const mCast = document.getElementById('fam-m-cast');
    const mTree = document.getElementById('fam-m-tree');
    const mVoices = document.getElementById('fam-m-voices');
    if (mCast) {
      mCast.textContent = `📸 Group Picture: ${chars.length} ${chars.length === 1 ? 'villager has' : 'villagers & pets have'} joined so far`;
    }
    if (mTree) {
      const oc = Number(treeSum.ornamentsCount || 0);
      mTree.textContent = `🎄 Community Tree: ${oc} ${oc === 1 ? 'ornament' : 'ornaments'} hung on our tree`;
    }
    if (mVoices) {
      const vc = Number(treeSum.voiceMessagesCount || 0);
      const fc = Number(scavSum.foundCount || 0);
      const tc = Number(scavSum.totalCount || 26);
      mVoices.textContent =
        vc > 0
          ? `🎙️ ${vc} voice ${vc === 1 ? 'message' : 'messages'} • 📘 ${fc}/${tc} scavenger treasures found`
          : `📘 Village Scavenger Hunt: ${fc} of ${tc} hidden treasures discovered across 13 scenes`;
    }

    // 3. Live stats pills
    const statsEl = document.getElementById('fam-stats-row');
    if (statsEl) {
      const oc = Number(treeSum.ornamentsCount || 0);
      const fc = Number(scavSum.foundCount || 0);
      const tc = Number(scavSum.totalCount || 26);
      const pills = [
        `🎄 ${oc} Tree ${oc === 1 ? 'Ornament' : 'Ornaments'}`,
        `📘 ${fc}/${tc} Scavenger Treasures`,
        `🗺️ ${districts.length} Places`,
        `📸 ${posters.length} ${posters.length === 1 ? 'Portrait' : 'Portraits'}`,
        `💌 ${guestbook.length} Guestbook ${guestbook.length === 1 ? 'Note' : 'Notes'}`,
      ];
      statsEl.innerHTML = pills.map((p) => `<span class="fam-stat-pill">${esc(p)}</span>`).join('');
    }

    // 4. Real in-world scenic thumbnails
    const placesEl = document.getElementById('fam-places-strip');
    if (placesEl) {
      const getImg = (d) => (d && (d.image || d.imageUrl || d.bgUrl)) || '';
      const mapHref = currentRoutes.mapUrl || currentRoutes.villageUrl;
      const picks = [];
      const gb = districts.find((d) => d.id === 'gingerbread') || districts[0];
      if (gb && getImg(gb)) picks.push({ title: gb.shortName || gb.name, img: getImg(gb), href: currentRoutes.villageUrl });

      if (picks.length < 3 && (posters[0]?.url || posters[0]?.imageUrl)) {
        picks.push({ title: 'Latest Group Portrait', img: posters[0].url || posters[0].imageUrl, href: currentRoutes.bookUrl });
      }
      for (const d of districts) {
        if (picks.length >= 3) break;
        const img = getImg(d);
        if (!img || picks.some((p) => p.img === img)) continue;
        picks.push({ title: d.shortName || d.name, img, href: mapHref });
      }

      placesEl.innerHTML = picks
        .slice(0, 3)
        .map(
          (p) => `
            <a class="fam-place-thumb" href="${esc(p.href || '#')}">
              <img src="${esc(p.img)}" alt="${esc(p.title)}" loading="lazy" />
              <span>${esc(p.title)}</span>
            </a>
          `
        )
        .join('');
    }

    // 5. Live QR code on above-the-fold desktop card & inside Big Screen TV modal (NEVER loaded before unlock!)
    const safeQrUrl = data?.qrUrl || (currentSlug ? `/api/qr?village=${encodeURIComponent(currentSlug)}` : '');
    const heroQrImg = document.getElementById('fam-hero-qr-img');
    if (heroQrImg && safeQrUrl) {
      heroQrImg.src = safeQrUrl;
    }
    const qrImg = document.getElementById('fam-tv-qr-img');
    if (qrImg && safeQrUrl) {
      qrImg.src = safeQrUrl;
    }

    renderChallenges(data);
  }

  let welcomeWs = null;
  let welcomeWsTimer = null;
  let latestWelcomeData = null;

  function updateWelcomePresencePill(presence, familySpot) {
    updateWelcomeSongPresenceNote(presence);
    const statsEl = document.getElementById('fam-stats-row');
    if (!statsEl) return;
    let pill = document.getElementById('fam-online-presence-pill');
    if (!pill) {
      pill = document.createElement('span');
      pill.id = 'fam-online-presence-pill';
      pill.className = 'fam-stat-pill';
      pill.style.cssText = 'background:rgba(22,74,48,0.55);border-color:rgba(154,232,186,0.65);color:#d7ffe8';
      statsEl.prepend(pill);
    }
    const tvs = Number(presence?.tvs || 0);
    const phones = Number(presence?.phones || 0);
    const total = Number(presence?.total || 0);
    const names = Array.isArray(presence?.onlineNames) ? presence.onlineNames : [];
    const spotLabel = familySpot?.label ? ` • Now at ${familySpot.label}` : '';
    if (total > 1 || tvs > 0 || phones > 0) {
      const parts = [];
      if (tvs > 0) parts.push(`${tvs} TV${tvs === 1 ? '' : 's'}`);
      if (phones > 0) parts.push(`${phones} phone${phones === 1 ? '' : 's'}`);
      if (!parts.length) parts.push(`${total} online`);
      const who = names.length ? ` (${names.slice(0, 4).join(', ')}${names.length > 4 ? ` +${names.length - 4}` : ''})` : '';
      pill.textContent = `🟢 Live now: ${parts.join(' · ')}${who}${spotLabel}`;
    } else {
      pill.textContent = `🎄 Quiet right now — jump in anytime!${spotLabel}`;
    }

    // Update "Take Me to Everyone" live subtitle with truthful gathering status
    if (window.FamilySocial && presence) {
      window.FamilySocial.updatePresence(presence);
    }
    const everyoneSub = document.getElementById('p5-everyone-sub');
    if (everyoneSub) {
      const pg = presence?.primaryGathering || null;
      if (pg && pg.headline) {
        everyoneSub.textContent = `🟢 ${pg.headline}`;
      } else {
        everyoneSub.textContent = 'Find where the family is gathered right now.';
      }
    }
  }

  function detectReturningCharacter(chars) {
    const list = Array.isArray(chars) ? chars : [];
    const mine = list.find((c) => c.isMine);
    if (mine) return mine;
    try {
      const savedId =
        localStorage.getItem(`hw_char_${currentSlug}`) ||
        localStorage.getItem('hw_last_char_id') ||
        localStorage.getItem(`gingerbread_kid_${currentSlug}`);
      if (savedId) {
        const found = list.find((c) => c.id === savedId);
        if (found) return found;
      }
    } catch (_) {}
    return null;
  }

  function updateReturningVisitorUi(chars) {
    const bar = document.getElementById('fam-returning-bar');
    if (!bar) return;
    const ch = detectReturningCharacter(chars);
    if (!ch) {
      bar.classList.add('is-hidden');
      return;
    }
    const av = document.getElementById('fam-returning-avatar');
    const title = document.getElementById('fam-returning-title');
    const sub = document.getElementById('fam-returning-sub');
    const playBtn = document.getElementById('btn-returning-play');
    if (av) {
      const src = ch.heroUrl || ch.frames?.idle || '';
      av.innerHTML = src ? `<img src="${esc(src)}" alt="${esc(ch.name)}" />` : '🎄';
    }
    if (title) title.textContent = `Welcome back, ${ch.name}!`;
    if (sub) sub.textContent = 'Your miniature is ready — jump straight back in or see where everyone is.';
    if (playBtn) {
      const isPhone = typeof window !== 'undefined' && window.innerWidth <= 767;
      playBtn.setAttribute(
        'href',
        isPhone
          ? currentRoutes.playPhoneUrl || currentRoutes.worldPhoneUrl || withQueryParam(currentRoutes.villageUrl, 'view', 'village')
          : withQueryParam(currentRoutes.villageUrl, 'view', 'village')
      );
    }
    bar.classList.remove('is-hidden');
  }

  function closeWelcomeWs() {
    if (welcomeWsTimer) {
      clearTimeout(welcomeWsTimer);
      welcomeWsTimer = null;
    }
    if (welcomeWs) {
      try {
        welcomeWs.onclose = null;
        welcomeWs.close();
      } catch (_) {}
      welcomeWs = null;
    }
  }

  function connectWelcomeWs() {
    if (!currentSlug || !currentStatus?.unlocked) return;
    if (welcomeWs && (welcomeWs.readyState === WebSocket.OPEN || welcomeWs.readyState === WebSocket.CONNECTING)) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const retChar = detectReturningCharacter(latestWelcomeData?.state?.characters || []);
    const sid = window.FamilySocial?.getSessionId?.() || '';
    const qs = new URLSearchParams({ village: currentSlug, client: 'welcome', activity: 'welcome' });
    if (retChar?.id) qs.set('charId', retChar.id);
    if (sid) qs.set('sid', sid);
    const sock = new WebSocket(`${proto}//${location.host}/ws?${qs.toString()}`);
    welcomeWs = sock;
    sock.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === 'state:sync' && msg.state) {
          latestWelcomeData = {
            ...(latestWelcomeData || {}),
            state: msg.state,
            catalog: { ...(latestWelcomeData?.catalog || {}), districts: msg.districts || latestWelcomeData?.catalog?.districts || [] },
            presence: msg.presence,
            familySpot: msg.familySpot,
          };
          renderLivingVillageScene(msg.state.characters || []);
          renderChallenges(latestWelcomeData);
          updateReturningVisitorUi(msg.state.characters || []);
          updateWelcomePresencePill(msg.presence, msg.familySpot);
          if (Array.isArray(msg.pendingInvites) && window.FamilySocial) {
            msg.pendingInvites.forEach((inv) => window.FamilySocial.handleIncomingInvite(inv));
          }
          return;
        }
        if (msg.type === 'presence:update' && msg.presence) {
          if (latestWelcomeData) latestWelcomeData.presence = msg.presence;
          updateWelcomePresencePill(msg.presence, latestWelcomeData?.familySpot);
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
        if (msg.type === 'stage:event' && msg.event === 'follow-spot' && msg.payload) {
          if (latestWelcomeData) latestWelcomeData.familySpot = msg.payload;
          updateWelcomePresencePill(latestWelcomeData?.presence, msg.payload);
          return;
        }
        if (
          msg.type === 'character:added' ||
          msg.type === 'character:updated' ||
          msg.type === 'character:removed' ||
          msg.type === 'poster:created' ||
          msg.type === 'guestbook:added'
        ) {
          fetch(`/api/state?village=${encodeURIComponent(currentSlug)}`, { credentials: 'same-origin' })
            .then((r) => (r.ok ? r.json() : null))
            .then((fresh) => {
              if (!fresh) return;
              latestWelcomeData = fresh;
              renderUnlockedVisuals(fresh);
              updateReturningVisitorUi(fresh.state?.characters || []);
              updateWelcomePresencePill(fresh.presence, fresh.familySpot);
            })
            .catch(() => {});
        }
      } catch (_) {}
    };
    sock.onclose = () => {
      if (welcomeWs === sock) welcomeWs = null;
      if (currentStatus?.unlocked && !welcomeWsTimer) {
        welcomeWsTimer = setTimeout(() => {
          welcomeWsTimer = null;
          connectWelcomeWs();
        }, 4000);
      }
    };
  }

  function wireSharedFamilyUx() {
    if (window.FamilySocial) {
      window.FamilySocial.init({
        slug: currentSlug,
        getActiveChar: () => detectReturningCharacter(latestWelcomeData?.state?.characters || []),
        getPresence: () => latestWelcomeData?.presence || null,
        onOpenVillage: () => {
          location.href = withQueryParam(currentRoutes.villageUrl, 'view', 'village');
        },
        onJoinGathering: (g) => {
          const isPhone = typeof window !== 'undefined' && window.innerWidth <= 767;
          if (g.kind === 'feud' || g.activity === 'feud') {
            location.href = isPhone ? (currentRoutes.feudPhoneUrl || currentRoutes.feudUrl) : (currentRoutes.feudUrl || currentRoutes.feudPhoneUrl);
            return;
          }
          const q = new URLSearchParams({ view: 'village' });
          if (g.districtId) q.set('district', g.districtId);
          if (g.interiorId) q.set('room', g.interiorId);
          location.href = `/v/${encodeURIComponent(currentSlug)}?${q.toString()}`;
        },
      });
    }
    if (window.FamilyTour) {
      window.FamilyTour.init({
        screen: 'welcome',
        hasCharacter: () => Boolean(detectReturningCharacter(latestWelcomeData?.state?.characters || [])),
        getCharName: () => detectReturningCharacter(latestWelcomeData?.state?.characters || [])?.name || '',
        onTakeMeToEveryone: () => window.FamilySocial?.openTakeMeToEveryone?.(),
      });
    }
    if (window.FamilyHelp) {
      window.FamilyHelp.init({
        slug: currentSlug,
        screen: 'welcome',
      });
    }
  }

  async function enterUnlockedHub() {
    lockedView.classList.add('is-hidden');
    hubView.classList.remove('is-hidden');
    window.scrollTo({ top: 0, behavior: 'instant' });
    wireActionRoutes(currentRoutes);
    wireSharedFamilyUx();

    const adminBtn = document.getElementById('btn-fam-admin');
    if (adminBtn) {
      adminBtn.classList.toggle('is-hidden', !currentStatus?.isRealAdmin);
      const pendingClaims = Number(currentStatus?.pendingClaimsCount || 0);
      adminBtn.textContent = pendingClaims > 0 ? `👑 Host Controls (${pendingClaims} claim${pendingClaims === 1 ? '' : 's'})` : '👑 Host Controls';
    }

    const walkEl = document.getElementById('fam-walkthrough');
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(WALKTHROUGH_KEY) === '1';
    } catch (_) {}
    if (walkEl) walkEl.classList.toggle('is-hidden', dismissed);

    try {
      const res = await fetch(`/api/state?village=${encodeURIComponent(currentSlug)}`, {
        credentials: 'same-origin',
      });
      if (res.status === 401 || res.status === 403) {
        showLockedView();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        latestWelcomeData = data;
        renderUnlockedVisuals(data);
        updateReturningVisitorUi(data.state?.characters || []);
        updateWelcomePresencePill(data.presence, data.familySpot);
        connectWelcomeWs();
      }
    } catch (_) {}
  }

  function showLockedView() {
    closeWelcomeWs();
    stopFeaturedCardPlayback();
    document.getElementById('fam-hero-qr-img')?.removeAttribute('src');
    document.getElementById('fam-tv-qr-img')?.removeAttribute('src');
    hubView.classList.add('is-hidden');
    lockedView.classList.remove('is-hidden');
  }

  async function init() {
    startSnowfall();
    const detected = detectSlugFromPath();
    const qs = detected ? `?village=${encodeURIComponent(detected)}` : '';

    try {
      const res = await fetch(`/api/family/status${qs}`, { credentials: 'same-origin' });
      if (!res.ok) {
        unlockStatus.textContent = 'Could not reach the family village right now — please refresh.';
        return;
      }
      const status = await res.json();
      currentStatus = status;
      currentSlug = status.slug;
      currentRoutes = status.routes || {};

      if (status.gate?.welcomeTitle) {
        const t = document.getElementById('fam-card-title');
        if (t) t.textContent = status.gate.welcomeTitle;
      }
      if (status.gate?.welcomeSignedBy) {
        const s = document.getElementById('fam-card-signed');
        if (s) s.textContent = status.gate.welcomeSignedBy;
      }
      if (status.gate?.passwordHint && pwHint) {
        pwHint.textContent = `💡 Hint: ${status.gate.passwordHint}`;
        pwHint.classList.remove('is-hidden');
      }

      if (status.unlocked) {
        await enterUnlockedHub();
      } else {
        showLockedView();
      }
    } catch (_) {
      unlockStatus.textContent = 'Could not connect right now — please refresh and try again.';
    }
  }

  // Mobile/stacked "Enter Our Christmas World" jump button -> smooth scroll to single existing password form & focus
  const enterJumpBtn = document.getElementById('btn-fam-enter-jump');
  const unlockCard = document.getElementById('fam-unlock-card');
  if (enterJumpBtn && unlockCard) {
    enterJumpBtn.addEventListener('click', () => {
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (pwInput) {
        try {
          pwInput.focus({ preventScroll: true });
        } catch (_) {}
      }
      unlockCard.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      unlockCard.classList.add('is-spotlight');
      setTimeout(() => unlockCard.classList.remove('is-spotlight'), 1350);
      if (pwInput) {
        setTimeout(() => {
          try {
            pwInput.focus({ preventScroll: true });
          } catch (_) {
            pwInput.focus();
          }
        }, reduced ? 20 : 420);
      }
    });
  }

  // Password show/hide toggle
  if (pwToggle && pwInput) {
    pwToggle.addEventListener('click', () => {
      const showing = pwInput.type === 'text';
      pwInput.type = showing ? 'password' : 'text';
      pwToggle.textContent = showing ? '👁️' : '🙈';
      pwToggle.title = showing ? 'Show password' : 'Hide password';
    });
  }

  // Unlock form submit
  if (unlockForm) {
    unlockForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const password = String(pwInput?.value || '').trim();
      if (!password) {
        unlockStatus.textContent = 'Please enter the family password.';
        return;
      }
      unlockBtn.disabled = true;
      unlockStatus.classList.remove('is-ok');
      unlockStatus.textContent = 'Opening the door…';

      try {
        const nextParam = getNextParam();
        const res = await fetch('/api/family/unlock', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            village: currentSlug,
            password,
            remember: Boolean(rememberChk?.checked),
            next: nextParam,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          unlockStatus.textContent = data.error || 'That password didn’t match — try again!';
          unlockBtn.disabled = false;
          pwInput.focus();
          pwInput.select();
          return;
        }
        pwInput.value = '';
        unlockStatus.classList.add('is-ok');
        unlockStatus.textContent = '🎄 Welcome in!';

        if (nextParam && data.nextUrl && data.nextUrl !== location.pathname) {
          location.href = data.nextUrl;
          return;
        }
        currentStatus = { ...(currentStatus || {}), unlocked: true };
        await enterUnlockedHub();
      } catch (_) {
        unlockStatus.textContent = 'Could not unlock right now — please try again.';
      } finally {
        unlockBtn.disabled = false;
      }
    });
  }

  // Lock this device (sign out family session cookie)
  document.getElementById('btn-fam-lock')?.addEventListener('click', async () => {
    try {
      await fetch('/api/family/lock', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ village: currentSlug }),
      });
    } catch (_) {}
    unlockStatus.textContent = '';
    showLockedView();
    if (pwInput) pwInput.focus();
  });

  // Dismiss / reopen walkthrough
  document.getElementById('btn-dismiss-walk')?.addEventListener('click', () => {
    document.getElementById('fam-walkthrough')?.classList.add('is-hidden');
    try {
      localStorage.setItem(WALKTHROUGH_KEY, '1');
    } catch (_) {}
  });

  // Need Help? contextual drawer (falls back to legacy howtoModal if FamilyHelp unavailable)
  const howtoModal = document.getElementById('modal-howto');
  function openHowto() {
    if (window.FamilyHelp) {
      window.FamilyHelp.open('welcome');
      return;
    }
    howtoModal?.classList.remove('is-hidden');
  }
  function closeHowto() {
    howtoModal?.classList.add('is-hidden');
  }
  document.getElementById('btn-fam-howto')?.addEventListener('click', openHowto);
  document.getElementById('p5-everyone')?.addEventListener('click', () => {
    if (window.FamilySocial) window.FamilySocial.openTakeMeToEveryone();
  });
  document.getElementById('btn-returning-everyone')?.addEventListener('click', () => {
    if (window.FamilySocial) window.FamilySocial.openTakeMeToEveryone();
  });
  document.getElementById('p5-tour')?.addEventListener('click', () => {
    if (window.FamilyTour) window.FamilyTour.start(0);
  });
  document.getElementById('btn-close-howto')?.addEventListener('click', closeHowto);
  document.getElementById('btn-close-howto-2')?.addEventListener('click', closeHowto);
  document.getElementById('btn-reopen-walk')?.addEventListener('click', () => {
    try {
      localStorage.removeItem(WALKTHROUGH_KEY);
    } catch (_) {}
    document.getElementById('fam-walkthrough')?.classList.remove('is-hidden');
    closeHowto();
  });
  howtoModal?.addEventListener('click', (e) => {
    if (e.target === howtoModal) closeHowto();
  });

  // Big Screen TV Guide modal
  const tvModal = document.getElementById('modal-tv');
  function openTvModal() {
    tvModal?.classList.remove('is-hidden');
  }
  function closeTvModal() {
    tvModal?.classList.add('is-hidden');
  }
  document.getElementById('act-big-screen')?.addEventListener('click', openTvModal);
  document.getElementById('btn-fam-tv-setup')?.addEventListener('click', openTvModal);
  document.getElementById('btn-hero-qr-zoom')?.addEventListener('click', openTvModal);
  document.getElementById('btn-hero-tv-help')?.addEventListener('click', openTvModal);
  document.getElementById('btn-close-tv')?.addEventListener('click', closeTvModal);
  tvModal?.addEventListener('click', (e) => {
    if (e.target === tvModal) closeTvModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeHowto();
      closeTvModal();
    }
  });

  init();
})();
