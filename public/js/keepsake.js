(function () {
  const m = location.pathname.match(/^\/v\/([^/]+)/);
  const slug = m
    ? decodeURIComponent(m[1])
    : new URLSearchParams(location.search).get('village') || 'holiday-village';
  const isDef = slug === 'holiday-village';
  const tvUrl = isDef ? '/?view=village' : `/v/${encodeURIComponent(slug)}?view=village`;
  const feudUrl = isDef ? '/feud' : `/v/${encodeURIComponent(slug)}/feud`;
  const studioUrl = isDef ? '/join' : `/v/${encodeURIComponent(slug)}/join`;
  const phoneVillageUrl = `${studioUrl}?tab=play`;
  const deviceVillageUrl = typeof window !== 'undefined' && window.innerWidth <= 767 ? phoneVillageUrl : tvUrl;
  const groupStudioUrl = `${studioUrl}?tab=cards`;
  const bookShareUrl = `${location.origin}${isDef ? '/book' : `/v/${encodeURIComponent(slug)}/book`}`;

  const topVillageEl = document.getElementById('ks-top-village');
  if (topVillageEl) topVillageEl.href = tvUrl;
  const topStudioEl = document.getElementById('ks-top-studio');
  if (topStudioEl) topStudioEl.href = phoneVillageUrl;
  document.getElementById('ks-top-help')?.addEventListener('click', () => {
    window.FamilyHelp?.open?.('book');
  });
  if (window.FamilySocial) {
    window.FamilySocial.init({ slug, onOpenVillage: () => { location.href = tvUrl; } });
  }
  if (window.FamilyTour) {
    window.FamilyTour.init({ screen: 'book', onTakeMeToEveryone: () => window.FamilySocial?.openTakeMeToEveryone?.() });
  }
  if (window.FamilyHelp) {
    window.FamilyHelp.init({ slug, screen: 'book' });
  }

  document.getElementById('ks-back-tv').href = tvUrl;
  document.getElementById('ks-back-feud').href = feudUrl;
  document.getElementById('ks-back-studio').href = studioUrl;
  document.getElementById('ks-cast-add-btn').href = studioUrl;
  document.getElementById('ks-make-group').href = groupStudioUrl;
  document.getElementById('ks-posters-make-own').href = groupStudioUrl;
  document.getElementById('ks-export-json').href = `/api/village/export?village=${encodeURIComponent(slug)}&download=1`;
  const visitCrystalEl = document.getElementById('ks-visit-crystal-shop');
  if (visitCrystalEl) visitCrystalEl.href = tvUrl;

  let latestData = null;
  let pendingFiles = [];
  let bookPages = [];
  let bookIdx = 0;
  let autoFlipTimer = null;
  let autoFlipActive = false;
  let toastTimer = null;
  let touchStartX = null;

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg) {
    const el = document.getElementById('ks-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-visible'), 2800);
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    if (n >= 1024) return `${Math.round(n / 1024)} KB`;
    return `${n} B`;
  }

  function formatTimeAgo(ts) {
    if (!ts) return '';
    const diff = Math.max(0, Date.now() - Number(ts));
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  // Pause background soundtrack automatically whenever a user plays a video!
  document.addEventListener(
    'play',
    (ev) => {
      if (ev.target && ev.target.tagName === 'VIDEO') {
        if (window.HolidayAudio && window.HolidayAudio.musicPlaying) {
          window.HolidayAudio.stopMusic();
        }
      }
    },
    true
  );

  async function shareMediaFile(url, filename, title, text) {
    try {
      if (navigator.share && navigator.canShare) {
        const resp = await fetch(url);
        const blob = await resp.blob();
        const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title, text });
          return;
        }
      }
      if (navigator.share) {
        await navigator.share({
          title,
          text,
          url: new URL(url, location.origin).href,
        });
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    showToast(`⬇️ Downloading ${filename}`);
  }

  const CREATOR_KEY = `hw_creator_${slug}`;
  function getCreatorToken() {
    try {
      return String(localStorage.getItem(CREATOR_KEY) || '').trim();
    } catch (_) {
      return '';
    }
  }
  function saveCreatorToken(tok) {
    if (!tok) return;
    try {
      localStorage.setItem(CREATOR_KEY, String(tok).trim());
    } catch (_) {}
  }

  async function sharePartyBook() {
    const partyTitle = latestData?.state?.partyTitle || 'Holiday World';
    const shareTitle = `📖 ${partyTitle} — Holiday Party Picture Book`;
    const shareText = `Flip through our holiday photos, 1080p festive movies, soundtrack & miniature keepsakes! 🎄✨`;
    const shareTargetUrl = latestData?.bookUrl || bookShareUrl;
    try {
      if (navigator.share) {
        await navigator.share({ title: shareTitle, text: shareText, url: shareTargetUrl });
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(shareTargetUrl);
      showToast('🔗 Party Picture Book link copied — paste in your group chat!');
    } catch (_) {
      window.prompt('Copy & share this Party Picture Book link:', shareTargetUrl);
    }
  }

  // =========================================================================
  // 🎶 FAMILY SOUNDTRACK PLAYER & GENTLE MEMORIAL PLAYBACK
  // =========================================================================
  function initSoundtrack() {
    const audio = window.HolidayAudio;
    const pillsEl = document.getElementById('st-pills');
    const featuredWrap = document.getElementById('st-featured-collection');
    const featuredGrid = document.getElementById('st-featured-grid');
    const moreLabel = document.getElementById('st-more-label');
    const playBtn = document.getElementById('st-play');
    const prevBtn = document.getElementById('st-prev');
    const nextBtn = document.getElementById('st-next');
    const lyricsBtn = document.getElementById('st-lyrics-btn');
    const lyricsBox = document.getElementById('st-lyrics-box');
    const discEl = document.getElementById('st-disc');
    const titleEl = document.getElementById('st-track-title');
    const subEl = document.getElementById('st-track-sub');
    const dlActiveEl = document.getElementById('st-dl-active');
    const sbMusicBtn = document.getElementById('sb-music-btn');
    const memBar = document.getElementById('ks-memorial-music-bar');
    const memInstrBtn = document.getElementById('btn-mem-play-instrumental');
    const memFullBtn = document.getElementById('btn-mem-play-full');
    const memBridgeBtn = document.getElementById('btn-mem-play-bridge');
    const memPauseBtn = document.getElementById('btn-mem-pause');

    if (!audio || !pillsEl) return;
    audio.setVillageSlug?.(slug);
    const bookDefaultKey = typeof audio.pictureBookDefaultTrackKey === 'function'
      ? audio.pictureBookDefaultTrackKey()
      : 'cozy-hearth';
    if (!audio.musicPlaying && audio.tracks?.[bookDefaultKey]) {
      audio.currentTrackKey = bookDefaultKey;
      audio.lastVillageTrackKey = bookDefaultKey;
    }

    const tracks = typeof audio.getJukeboxTracks === 'function'
      ? audio.getJukeboxTracks()
      : audio.getInstrumentalTracks().map((t, idx) => ({ ...t, index: idx + 1 }));

    function syncSoundtrackUI() {
      const cur = audio.getCurrentTrack();
      const playing = Boolean(audio.musicPlaying);
      discEl.textContent = cur.emoji || '🎶';
      discEl.classList.toggle('is-spinning', playing);
      titleEl.textContent = cur.label || 'Holiday Soundtrack';
      subEl.textContent = cur.subtitle || 'Classic Holiday Village Score';
      playBtn.textContent = playing ? '⏸ Pause Music' : '▶️ Play Soundtrack';
      if (sbMusicBtn) {
        sbMusicBtn.textContent = playing ? `⏸ ${cur.emoji || '🎶'} Pause` : '🎶 Play Music';
      }
      const dlHref = cur.downloadUrl || cur.url;
      if (dlActiveEl && dlHref) {
        dlActiveEl.href = dlHref;
        const safe = (cur.label || 'song').replace(/[^a-z0-9-_]+/gi, '_');
        const ext = dlHref.includes('.mp3') ? '.mp3' : '.m4a';
        dlActiveEl.download = `${safe}${ext}`;
      }
      if (lyricsBtn) {
        lyricsBtn.style.display = cur.lyrics ? 'inline-flex' : 'none';
      }
      if (lyricsBox && lyricsBox.style.display !== 'none') {
        lyricsBox.textContent = cur.lyrics || 'Instrumental holiday track.';
      }
      document.querySelectorAll('#soundtrack-section .track-pill').forEach((pill) => {
        pill.classList.toggle('is-active', pill.dataset.trackKey === cur.key);
      });
      if (memPauseBtn) {
        const memPlaying = playing && cur.key === 'cozy-hearth';
        memPauseBtn.style.display = memPlaying ? 'inline-flex' : 'none';
      }
    }

    function makeTrackPill(t, { featured = false, displayIndex = t.index } = {}) {
      const wrap = document.createElement('div');
      wrap.className = 'track-pill';
      wrap.dataset.trackKey = t.key;
      const dlHref = t.downloadUrl || t.url;
      const safe = (t.label || 'song').replace(/[^a-z0-9-_]+/gi, '_');
      const ext = (dlHref || '').includes('.mp3') ? '.mp3' : '.m4a';
      const pillLabel = featured
        ? `${t.shortLabel || t.label}${t.durationLabel ? ` (${t.durationLabel})` : ''}`
        : `${displayIndex}. ${t.label}`;
      wrap.innerHTML = `
        <button type="button" class="track-pill-main">
          <span>${esc(t.emoji || '🎵')}</span>
          <span>${esc(pillLabel)}</span>
        </button>
        <a class="track-pill-dl" href="${esc(dlHref)}" download="${esc(safe)}${ext}" title="Download audio track">⬇️</a>
      `;
      wrap.querySelector('.track-pill-main').addEventListener('click', () => {
        audio.playTrack(t.key, { crossfadeMs: 450, manual: true });
      });
      return wrap;
    }

    if (featuredWrap) featuredWrap.classList.add('is-hidden');
    if (moreLabel) moreLabel.style.display = 'none';

    pillsEl.innerHTML = '';
    let seq = 1;
    for (const t of tracks) {
      pillsEl.appendChild(makeTrackPill(t, { featured: false, displayIndex: seq++ }));
    }

    // Gentle, optional quiet-browsing soundtrack control (never auto-plays)
    if (memBar) {
      memBar.classList.toggle('is-hidden', !audio.tracks?.['cozy-hearth']);
      memInstrBtn?.addEventListener('click', () => {
        audio.playTrack('cozy-hearth', {
          crossfadeMs: 900,
          manual: true,
          volumeOverride: 0.42,
          loopSingle: true,
        });
      });
      if (memFullBtn) memFullBtn.style.display = 'none';
      if (memBridgeBtn) memBridgeBtn.style.display = 'none';
      memPauseBtn?.addEventListener('click', () => audio.stopMusic());
    }

    playBtn.addEventListener('click', () => {
      if (audio.musicPlaying) {
        audio.stopMusic();
      } else {
        audio.playTrack(audio.currentTrackKey || bookDefaultKey, { crossfadeMs: 500, manual: true });
      }
    });
    prevBtn.addEventListener('click', () => {
      const idx = tracks.findIndex((t) => t.key === audio.currentTrackKey);
      const prev = tracks[(idx - 1 + tracks.length) % tracks.length] || tracks[0];
      if (prev) audio.playTrack(prev.key, { crossfadeMs: 400, manual: true });
    });
    nextBtn.addEventListener('click', () => {
      const idx = tracks.findIndex((t) => t.key === audio.currentTrackKey);
      const next = tracks[(idx + 1) % tracks.length] || tracks[0];
      if (next) audio.playTrack(next.key, { crossfadeMs: 400, manual: true });
    });
    lyricsBtn.addEventListener('click', () => {
      const open = lyricsBox.style.display === 'none';
      lyricsBox.style.display = open ? 'block' : 'none';
      lyricsBtn.textContent = open ? '🎤 Hide Lyrics' : '🎤 Lyrics';
      if (open) {
        lyricsBox.textContent = audio.getCurrentTrack().lyrics || 'Instrumental holiday track.';
      }
    });

    audio.onMusicChange(syncSoundtrackUI);
    syncSoundtrackUI();
  }

  // =========================================================================
  // 📸 PARTY PHOTO & VIDEO UPLOAD DROPZONE (WITH REAL PROGRESS BAR)
  // =========================================================================
  function initMemoryUploader() {
    const dropzone = document.getElementById('memory-dropzone');
    const fileInput = document.getElementById('memory-file-input');
    const listEl = document.getElementById('memory-selected-list');
    const captionEl = document.getElementById('memory-caption');
    const authorEl = document.getElementById('memory-author');
    const uploadBtn = document.getElementById('memory-upload-btn');
    const progWrap = document.getElementById('memory-progress-wrap');
    const progFill = document.getElementById('memory-progress-fill');
    const statusEl = document.getElementById('memory-status');

    const savedAuthor = localStorage.getItem('gl_book_author');
    if (savedAuthor && authorEl) authorEl.value = savedAuthor;

    function renderSelected() {
      listEl.innerHTML = '';
      if (!pendingFiles.length) return;
      pendingFiles.forEach((f, idx) => {
        const chip = document.createElement('span');
        chip.className = 'memory-file-chip';
        const ico = f.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(f.name) ? '🎬' : '📷';
        chip.innerHTML = `${ico} ${esc(f.name.slice(0, 32))} <small style="opacity:0.7">(${formatBytes(f.size)})</small> <button type="button" aria-label="Remove" style="border:none;background:none;cursor:pointer;font-weight:900;color:#a02028">×</button>`;
        chip.querySelector('button').addEventListener('click', () => {
          pendingFiles.splice(idx, 1);
          renderSelected();
        });
        listEl.appendChild(chip);
      });
    }

    function addFiles(fileList) {
      const incoming = Array.from(fileList || []);
      for (const f of incoming) {
        if (pendingFiles.length >= 12) break;
        pendingFiles.push(f);
      }
      renderSelected();
      if (pendingFiles.length) {
        statusEl.textContent = `Ready to upload ${pendingFiles.length} ${pendingFiles.length === 1 ? 'memory' : 'memories'} — tap "Add to Party Book"!`;
      }
    }

    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput.click();
      }
    });
    fileInput.addEventListener('change', () => {
      addFiles(fileInput.files);
      fileInput.value = '';
    });

    ['dragenter', 'dragover'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
      });
    });
    dropzone.addEventListener('drop', (e) => {
      if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
    });

    uploadBtn.addEventListener('click', () => {
      if (!pendingFiles.length) {
        fileInput.click();
        return;
      }
      const author = (authorEl.value || '').trim() || 'Party Guest';
      localStorage.setItem('gl_book_author', author);
      const caption = (captionEl.value || '').trim();

      const fd = new FormData();
      fd.append('village', slug);
      fd.append('author', author);
      fd.append('caption', caption);
      pendingFiles.forEach((f) => fd.append('files', f, f.name));

      uploadBtn.disabled = true;
      progWrap.style.display = 'block';
      progFill.style.width = '4%';
      statusEl.textContent = `⬆️ Uploading ${pendingFiles.length} file${pendingFiles.length === 1 ? '' : 's'} to the Party Picture Book...`;

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/village/memories?village=${encodeURIComponent(slug)}`);
      const cTok = getCreatorToken();
      if (cTok) xhr.setRequestHeader('X-Creator-Token', cTok);
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          const pct = Math.min(98, Math.round((ev.loaded / ev.total) * 100));
          progFill.style.width = `${pct}%`;
          statusEl.textContent =
            pct < 96
              ? `⬆️ Uploading to Party Picture Book... ${pct}%`
              : `✨ Saving & optimizing your photos/videos...`;
        }
      };
      xhr.onload = async () => {
        uploadBtn.disabled = false;
        try {
          const resp = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300) {
            if (resp.creatorToken) saveCreatorToken(resp.creatorToken);
            progFill.style.width = '100%';
            const count = (resp.memories || []).length;
            pendingFiles = [];
            renderSelected();
            captionEl.value = '';
            statusEl.textContent = `🎉 Added ${count} ${count === 1 ? 'memory' : 'memories'} to the Party Picture Book!`;
            showToast(`📸 Added ${count} ${count === 1 ? 'memory' : 'memories'} to the Party Book!`);
            setTimeout(() => {
              progWrap.style.display = 'none';
              progFill.style.width = '0%';
            }, 1400);
            await loadAll();
          } else {
            throw new Error(resp.error || `Upload failed (${xhr.status})`);
          }
        } catch (err) {
          progWrap.style.display = 'none';
          statusEl.textContent = `⚠️ ${err.message}`;
        }
      };
      xhr.onerror = () => {
        uploadBtn.disabled = false;
        progWrap.style.display = 'none';
        statusEl.textContent = '⚠️ Network error while uploading — please try again.';
      };
      xhr.send(fd);
    });
  }

  // =========================================================================
  // 📖 INTERACTIVE FLIP-THROUGH STORYBOOK VIEWER
  // =========================================================================
  function buildBookPages(data) {
    const st = data.state;
    const styles = data.catalog?.styles || [];
    const pages = [];

    const memories = Array.isArray(st.memories) ? st.memories : [];
    const posters = Array.isArray(st.posters) ? st.posters : [];
    const chars = Array.isArray(st.characters) ? st.characters : [];
    const heirlooms = Array.isArray(st.heirlooms) ? st.heirlooms : [];
    const crystals = Array.isArray(st.crystalKeepsakes) ? st.crystalKeepsakes : [];
    const districts = Array.isArray(st.customDistricts) ? st.customDistricts : [];

    // Cover Page
    pages.push({
      id: 'cover',
      chapter: 'Cover',
      type: 'cover',
      title: st.partyTitle || 'Holiday World',
      subtitle: st.partySubtitle || 'Family Christmas Picture Book & Keepsakes',
      counts: {
        memories: memories.length,
        posters: posters.length,
        chars: chars.length,
        heirlooms: heirlooms.length,
        crystals: crystals.length,
      },
      thumbs: chars.slice(0, 8).map((c) => (c.frames && c.frames.idle) || c.heroUrl).filter(Boolean),
    });

    // Chapter 1: Party Photos & Videos
    for (const mem of memories) {
      pages.push({
        id: `mem-${mem.id}`,
        chapter: '📸 Party Wall',
        type: mem.kind === 'video' ? 'video' : 'image',
        url: mem.url,
        title: mem.caption || (mem.kind === 'video' ? 'Party Video Moment' : 'Party Snapshot'),
        subtitle: `Added by ${mem.author || 'Party Guest'}${mem.createdAt ? ` • ${formatTimeAgo(mem.createdAt)}` : ''}`,
        downloadName: `party-${mem.id}${mem.kind === 'video' ? '.mp4' : '.jpg'}`,
      });
    }

    // Chapter 2: Family & Group Scenes + 1080p Movies
    for (const p of posters) {
      pages.push({
        id: `poster-${p.id}`,
        chapter: '👨‍👩‍👧‍👦 Group Scenes',
        type: p.videoUrl ? 'video' : 'image',
        url: p.videoUrl || p.url,
        posterUrl: p.url,
        altUrl: p.videoUrl ? p.url : null,
        title: p.title || 'Holiday Family Portrait',
        subtitle: `Starring: ${(p.castNames || []).join(', ')}`,
        downloadName: `${String(p.title || 'family-scene').replace(/[^a-z0-9-_]+/gi, '_')}${p.videoUrl ? '-1080p.mp4' : '-2k.jpg'}`,
        actionHref: groupStudioUrl,
        actionLabel: '👨‍👩‍👧‍👦 Make Your Own Scene',
      });
    }

    // Chapter 3: The Cast & Holiday Pups
    for (const c of chars) {
      const styleObj = styles.find((s) => s.id === c.styleId);
      const bestPng = c.hiResHeroUrl || c.heroUrl || (c.frames && c.frames.idle);
      const bestVid = (Array.isArray(c.socialReels) && c.socialReels[0]?.url) || c.talkingVideoUrl || c.livingVideoUrl || null;
      const safe = String(c.name || 'character').replace(/[^a-z0-9-_]+/gi, '_');
      pages.push({
        id: `char-${c.id}`,
        chapter: '⭐ The Cast',
        type: bestVid ? 'video-or-image' : 'image',
        url: bestVid || bestPng,
        posterUrl: bestPng,
        imageUrl: bestPng,
        videoUrl: bestVid,
        title: `${c.inMemoryHalo ? '😇 ' : ''}${c.subjectType === 'pet' ? '🐾 ' : ''}${c.name}`,
        subtitle: [styleObj ? `${styleObj.emoji || '✨'} ${styleObj.name}` : 'Holiday Star', c.inMemoryHalo ? 'Remembered with Love' : ''].filter(Boolean).join(' • '),
        downloadName: `${safe}${bestVid ? '-holiday-movie.mp4' : '-2k.png'}`,
        stageBg: '/assets/scenes/nashville.jpg',
        actionHref: `${studioUrl}?char=${encodeURIComponent(c.id)}`,
        actionLabel: '🎨 Open Character Studio',
      });
    }

    // Chapter 4: 🕯️ With Us in Spirit — Framed Keepsakes & Memories
    for (const h of heirlooms) {
      if (!h.imageUrl) continue;
      const safeH = String(h.title || 'holiday-memory').replace(/[^a-z0-9-_]+/gi, '_');
      const subBits = [];
      if (h.plaque) subBits.push(`"${h.plaque}"`);
      if (h.subtitle) subBits.push(h.subtitle);
      if (h.story) subBits.push(h.story);
      subBits.push(`🕯️ ${Number(h.candles) || 0} ${Number(h.candles) === 1 ? 'candle' : 'candles'} lit`);
      pages.push({
        id: `hl-${h.id}`,
        chapter: '🕯️ With Us in Spirit',
        type: 'image',
        url: h.imageUrl,
        title: `🕯️ ${h.title}`,
        subtitle: subBits.join(' • '),
        downloadName: `${safeH}.jpg`,
      });
    }

    // Optional Chapter 5: Custom Districts
    for (const d of districts) {
      pages.push({
        id: `dist-${d.id || d.name}`,
        chapter: '🌍 World Scenes',
        type: 'image',
        url: d.image,
        title: `${d.emoji || '✨'} ${d.name}`,
        subtitle: 'Custom Holiday District Forged Tonight',
        downloadName: `${String(d.name || 'district').replace(/[^a-z0-9-_]+/gi, '_')}.jpg`,
      });
    }

    // Back Cover
    pages.push({
      id: 'back-cover',
      chapter: '✨ Make Your Own',
      type: 'back',
      title: 'Keep the Party Growing!',
      subtitle: 'Add your favorite photos & videos, sculpt your own character or dog, or direct a 1080p family movie!',
    });

    bookPages = pages;
    renderChapterJumps();
  }

  function renderChapterJumps() {
    const jumpsEl = document.getElementById('sb-chapter-jumps');
    if (!jumpsEl) return;
    const seen = new Map();
    bookPages.forEach((p, idx) => {
      if (!seen.has(p.chapter)) seen.set(p.chapter, idx);
    });
    jumpsEl.innerHTML = '';
    for (const [chap, idx] of seen.entries()) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sb-chap-btn';
      btn.dataset.chap = chap;
      btn.textContent = chap;
      btn.addEventListener('click', () => {
        bookIdx = idx;
        renderBookPage();
      });
      jumpsEl.appendChild(btn);
    }
  }

  function stopAutoFlip() {
    autoFlipActive = false;
    if (autoFlipTimer) {
      clearTimeout(autoFlipTimer);
      autoFlipTimer = null;
    }
    const btn = document.getElementById('sb-autoplay-btn');
    if (btn) btn.textContent = '▶ Auto-Flip';
  }

  function scheduleAutoFlip(videoEl = null) {
    if (autoFlipTimer) {
      clearTimeout(autoFlipTimer);
      autoFlipTimer = null;
    }
    if (!autoFlipActive) return;
    if (videoEl) {
      videoEl.onended = () => {
        if (!autoFlipActive) return;
        bookIdx = (bookIdx + 1) % bookPages.length;
        renderBookPage();
      };
      videoEl.play().catch(() => {
        autoFlipTimer = setTimeout(() => {
          if (!autoFlipActive) return;
          bookIdx = (bookIdx + 1) % bookPages.length;
          renderBookPage();
        }, 7000);
      });
    } else {
      autoFlipTimer = setTimeout(() => {
        if (!autoFlipActive) return;
        bookIdx = (bookIdx + 1) % bookPages.length;
        renderBookPage();
      }, 6000);
    }
  }

  function renderBookPage() {
    const modal = document.getElementById('storybook-modal');
    const pageEl = document.getElementById('sb-book-page');
    const tagEl = document.getElementById('sb-chapter-tag');
    const counterEl = document.getElementById('sb-page-counter');
    const prevBtn = document.getElementById('sb-prev');
    const nextBtn = document.getElementById('sb-next');
    if (!modal || !pageEl || !bookPages.length) return;

    bookIdx = Math.max(0, Math.min(bookPages.length - 1, bookIdx));
    const p = bookPages[bookIdx];

    tagEl.textContent = `📖 ${p.chapter}`;
    counterEl.textContent = `Page ${bookIdx + 1} of ${bookPages.length}`;
    prevBtn.disabled = bookIdx === 0;
    nextBtn.disabled = bookIdx === bookPages.length - 1;

    document.querySelectorAll('.sb-chap-btn').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.chap === p.chapter);
    });

    // Re-trigger subtle animation
    pageEl.style.animation = 'none';
    void pageEl.offsetWidth;
    pageEl.style.animation = '';

    if (p.type === 'cover') {
      pageEl.innerHTML = `
        <div class="sb-cover-body">
          <div class="ks-crest">🎄 Official Christmas Party Keepsake</div>
          <h2 class="sb-cover-title">${esc(p.title)}</h2>
          <p style="max-width:560px;opacity:0.9;margin:0;font-size:16px">${esc(p.subtitle)}</p>
          <div class="sb-cover-collage">
            ${p.thumbs.map((u) => `<img class="sb-cover-thumb" src="${esc(u)}" alt="" />`).join('')}
          </div>
          <div class="ks-stats-ribbon" style="margin:4px 0">
            <span class="ks-stat-chip">📸 ${p.counts.memories} Party Uploads</span>
            <span class="ks-stat-chip">👨‍👩‍👧‍👦 ${p.counts.posters} Group Scenes</span>
            <span class="ks-stat-chip">⭐ ${p.counts.chars} Characters</span>
            <span class="ks-stat-chip">🎶 6 Custom Songs</span>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:6px">
            <button type="button" id="sb-start-btn" class="btn-festive btn-brass">Start Flipping →</button>
            <button type="button" id="sb-cover-music-btn" class="btn-festive btn-pine">🎶 Play Party Soundtrack</button>
          </div>
        </div>
      `;
      pageEl.querySelector('#sb-start-btn')?.addEventListener('click', () => {
        if (bookPages.length > 1) {
          bookIdx = 1;
          renderBookPage();
        }
      });
      pageEl.querySelector('#sb-cover-music-btn')?.addEventListener('click', () => {
        if (window.HolidayAudio && !window.HolidayAudio.musicPlaying) window.HolidayAudio.startMusic();
      });
      scheduleAutoFlip(null);
      return;
    }

    if (p.type === 'back') {
      const partyLabel = latestData?.state?.partyTitle || 'our family';
      pageEl.innerHTML = `
        <div class="sb-cover-body">
          <div class="ks-crest">✨ Merry Christmas from ${esc(partyLabel)}</div>
          <h2 class="sb-cover-title">${esc(p.title)}</h2>
          <p style="max-width:560px;opacity:0.9;margin:0;font-size:16px">${esc(p.subtitle)}</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:8px">
            <button type="button" id="sb-back-upload" class="btn-festive btn-brass">📸 Upload Photos &amp; Videos</button>
            <a href="${esc(studioUrl)}" class="btn-festive btn-pine">✨ Make Your Character / Dog</a>
            <a href="${esc(groupStudioUrl)}" class="btn-festive btn-cream">👨‍👩‍👧‍👦 Make Group Photo / Movie</a>
            <button type="button" id="sb-back-share" class="btn-festive btn-cream">📤 Share This Book</button>
          </div>
          <button type="button" id="sb-restart-btn" class="btn-festive btn-cream" style="margin-top:8px;font-size:13px">↩ Back to Cover</button>
        </div>
      `;
      pageEl.querySelector('#sb-back-upload')?.addEventListener('click', () => {
        closeStorybook();
        document.getElementById('memory-upload-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      pageEl.querySelector('#sb-back-share')?.addEventListener('click', sharePartyBook);
      pageEl.querySelector('#sb-restart-btn')?.addEventListener('click', () => {
        bookIdx = 0;
        renderBookPage();
      });
      scheduleAutoFlip(null);
      return;
    }

    const isVideo = p.type === 'video' || (p.type === 'video-or-image' && p.videoUrl);
    const mediaStyle = p.stageBg
      ? `background: linear-gradient(180deg, rgba(14,24,42,0.45), rgba(10,16,28,0.6)), url('${p.stageBg}') center/cover;`
      : '';

    pageEl.innerHTML = `
      <div class="sb-page-media" style="${mediaStyle}">
        ${
          isVideo
            ? `<video id="sb-active-video" src="${esc(p.url)}" ${p.posterUrl ? `poster="${esc(p.posterUrl)}"` : ''} controls playsinline></video>`
            : `<img src="${esc(p.url)}" alt="${esc(p.title)}" />`
        }
      </div>
      <div class="sb-page-caption">
        <div>
          <h3>${esc(p.title)}</h3>
          <p>${esc(p.subtitle)}</p>
        </div>
        <div class="sb-page-actions">
          ${
            p.type === 'video-or-image' && p.imageUrl
              ? `<a href="${esc(p.imageUrl)}" download class="btn-festive btn-cream">⬇️ 2K PNG</a>`
              : ''
          }
          <a href="${esc(p.url)}" download="${esc(p.downloadName || 'party-keepsake')}" class="btn-festive btn-brass">⬇️ Download</a>
          <button type="button" id="sb-share-page" class="btn-festive btn-cream">📤 Share</button>
          ${
            p.actionHref
              ? `<a href="${esc(p.actionHref)}" class="btn-festive btn-pine">${esc(p.actionLabel)}</a>`
              : ''
          }
        </div>
      </div>
    `;

    pageEl.querySelector('#sb-share-page')?.addEventListener('click', () => {
      const partyTitle = latestData?.state?.partyTitle || 'Holiday World';
      shareMediaFile(p.url, p.downloadName || 'party-keepsake', p.title, `${p.title} — ${partyTitle} 🎄`);
    });

    const activeVid = pageEl.querySelector('#sb-active-video');
    scheduleAutoFlip(activeVid || null);
  }

  function openStorybookAt(pageId = null) {
    if (!bookPages.length) return;
    if (pageId) {
      const found = bookPages.findIndex((p) => p.id === pageId);
      bookIdx = found >= 0 ? found : 0;
    } else {
      bookIdx = 0;
    }
    const modal = document.getElementById('storybook-modal');
    const wasOpen = modal.classList.contains('is-open');
    modal.classList.add('is-open');
    document.body.style.overflow = 'hidden';
    if (!wasOpen) {
      try {
        history.pushState({ hwBookOverlay: 'storybook', ts: Date.now() }, '', location.href);
      } catch (_) {}
    }
    renderBookPage();
  }

  function closeStorybook() {
    stopAutoFlip();
    const modal = document.getElementById('storybook-modal');
    const vid = modal.querySelector('video');
    if (vid) {
      try { vid.pause(); } catch (_) {}
    }
    modal.classList.remove('is-open');
    document.body.style.overflow = '';
  }

  window.addEventListener('popstate', () => {
    const modal = document.getElementById('storybook-modal');
    if (modal && modal.classList.contains('is-open')) {
      closeStorybook();
    }
  });

  function wireStorybookControls() {
    const modal = document.getElementById('storybook-modal');
    document.getElementById('ks-open-storybook').addEventListener('click', () => openStorybookAt('cover'));
    document.getElementById('ks-play-memories-book').addEventListener('click', () => {
      const firstMem = bookPages.find((p) => p.id.startsWith('mem-'));
      openStorybookAt(firstMem ? firstMem.id : 'cover');
    });
    const playHlBtn = document.getElementById('ks-play-heirlooms-book');
    if (playHlBtn) {
      playHlBtn.addEventListener('click', () => {
        const firstHl = bookPages.find((p) => p.id.startsWith('hl-'));
        openStorybookAt(firstHl ? firstHl.id : 'cover');
      });
    }
    document.getElementById('sb-close-btn').addEventListener('click', closeStorybook);
    document.getElementById('sb-prev').addEventListener('click', () => {
      if (bookIdx > 0) {
        bookIdx--;
        renderBookPage();
      }
    });
    document.getElementById('sb-next').addEventListener('click', () => {
      if (bookIdx < bookPages.length - 1) {
        bookIdx++;
        renderBookPage();
      }
    });
    document.getElementById('sb-autoplay-btn').addEventListener('click', () => {
      if (autoFlipActive) {
        stopAutoFlip();
      } else {
        autoFlipActive = true;
        document.getElementById('sb-autoplay-btn').textContent = '⏸ Stop Auto-Flip';
        if (bookIdx === 0 && bookPages.length > 1) {
          bookIdx = 1;
          renderBookPage();
        } else {
          scheduleAutoFlip(modal.querySelector('#sb-active-video'));
        }
      }
    });
    document.getElementById('sb-music-btn').addEventListener('click', () => {
      if (window.HolidayAudio) window.HolidayAudio.toggleMusic();
    });
    document.getElementById('sb-next-song-btn').addEventListener('click', () => {
      if (window.HolidayAudio) window.HolidayAudio.nextTrack();
    });

    window.addEventListener('keydown', (e) => {
      if (!modal.classList.contains('is-open')) return;
      if (e.key === 'Escape') closeStorybook();
      else if (e.key === 'ArrowRight') {
        if (bookIdx < bookPages.length - 1) {
          bookIdx++;
          renderBookPage();
        }
      } else if (e.key === 'ArrowLeft') {
        if (bookIdx > 0) {
          bookIdx--;
          renderBookPage();
        }
      }
    });

    modal.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches && e.touches.length === 1) touchStartX = e.touches[0].clientX;
      },
      { passive: true }
    );
    modal.addEventListener(
      'touchend',
      (e) => {
        if (touchStartX === null || !e.changedTouches || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        touchStartX = null;
        if (Math.abs(dx) < 55) return;
        if (dx < 0 && bookIdx < bookPages.length - 1) {
          bookIdx++;
          renderBookPage();
        } else if (dx > 0 && bookIdx > 0) {
          bookIdx--;
          renderBookPage();
        }
      },
      { passive: true }
    );
  }

  // =========================================================================
  // 🔄 RENDER FULL PARTY PICTURE BOOK FROM /api/state
  // =========================================================================
  async function loadAll() {
    const cTok = getCreatorToken();
    const res = await fetch(`/api/state?village=${encodeURIComponent(slug)}`, {
      headers: cTok ? { 'X-Creator-Token': cTok } : {},
    });
    const data = await res.json();
    latestData = data;
    const st = data.state;
    const role = data.role || 'guest';
    const isBookOnly = role === 'book';
    const isHost = Boolean(data.isHost);
    const policy = data.policy || {};
    const styles = data.catalog?.styles || [];
    const memories = Array.isArray(st.memories) ? st.memories : [];
    const posters = Array.isArray(st.posters) ? st.posters : [];
    const chars = Array.isArray(st.characters) ? st.characters : [];
    const heirlooms = Array.isArray(st.heirlooms) ? st.heirlooms : [];
    const crystals = Array.isArray(st.crystalKeepsakes) ? st.crystalKeepsakes : [];
    const hasCrystalShop = (st.customDistricts || []).some(
      (d) => Array.isArray(d.interiors) && d.interiors.some((r) => r.hasCrystalWorkbench)
    );

    document.title = `${st.partyTitle} — Holiday Picture Book`;
    document.getElementById('ks-title').textContent = `📖 ${st.partyTitle} — Holiday Picture Book`;
    const crestEl = document.getElementById('ks-crest');
    if (crestEl) {
      crestEl.textContent = data.familyGateEnabled
        ? '🎄 Private Family Christmas Keepsake'
        : isDef
          ? '✨ Official Interactive Holiday Keepsake'
          : '🎄 Holiday World • Interactive Village';
    }
    if (data.familyGateEnabled) {
      const commercialFooter = document.querySelector('.ks-shell > footer');
      if (commercialFooter) commercialFooter.style.display = 'none';
      const topHomeEl = document.getElementById('ks-top-home');
      if (topHomeEl && data.welcomeUrl) {
        topHomeEl.href = data.welcomeUrl;
        topHomeEl.classList.remove('is-hidden');
      }
      if (data.welcomeUrl && !document.getElementById('ks-family-hub')) {
        const navSec = document.querySelector('.ks-nav-secondary');
        if (navSec) {
          const hubBtn = document.createElement('a');
          hubBtn.id = 'ks-family-hub';
          hubBtn.href = data.welcomeUrl;
          hubBtn.className = 'btn-festive btn-brass';
          hubBtn.textContent = '🏠 Family Home';
          navSec.prepend(hubBtn);
        }
      }
    }
    // Manifest JSON is strictly Super-Admin ONLY (never shown to guests, book viewers, or regular hosts)
    const exportJsonEl = document.getElementById('ks-export-json');
    if (exportJsonEl) {
      const showManifest = Boolean(data.isAdmin || role === 'admin');
      exportJsonEl.style.display = showManifest ? '' : 'none';
    }
    const zipEl = document.getElementById('ks-download-zip');
    if (zipEl) {
      zipEl.href = `/api/village/keepsakes.zip?village=${encodeURIComponent(slug)}`;
    }
    const retBar = document.getElementById('ks-retention-bar');
    if (retBar) {
      const notes = [];
      if (isBookOnly) {
        notes.push('📖 Read & Download Picture Book View — ask your host for a Guest Invite Link if you want to add characters or upload photos.');
      }
      if (data.familyGateEnabled) {
        notes.push('🏡 Private Family Keepsake — our photos, portraits, movies, and guestbook notes stay right here for the family.');
      } else if (policy.expiresAt && !policy.isProtected) {
        notes.push(`⏳ Complimentary gift keepsakes remain downloadable until ${new Date(policy.expiresAt).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' })}.`);
      }
      notes.push('🔒 Raw sculpting source photos are excluded from guest Picture Book downloads.');
      retBar.style.display = 'block';
      retBar.textContent = notes.join(' • ');
    }

    const hideForBook = [
      'memory-upload-card',
      'ks-heirloom-upload-card',
      'guestbook-form-card',
      'ks-jump-upload',
      'ks-make-group',
      'ks-back-studio',
      'ks-posters-make-own',
      'ks-paint-poster',
      'ks-cast-add-btn',
    ];
    for (const id of hideForBook) {
      const el = document.getElementById(id);
      if (el) el.style.display = isBookOnly ? 'none' : '';
    }

    const welcomeCard = document.getElementById('ks-welcome-card');
    const welcomeBody = document.getElementById('ks-welcome-body');
    const welcomeText = String(data.state?.welcomeNote || '').trim();
    if (welcomeCard && welcomeBody) {
      if (welcomeText) {
        welcomeBody.textContent = welcomeText;
        welcomeCard.classList.add('is-visible');
      } else {
        welcomeCard.classList.remove('is-visible');
      }
    }

    const giftBar = document.getElementById('ks-gift-bar');
    if (giftBar && data.giftPass && !data.giftPass.unlimited && data.giftPass.remaining && data.giftPass.limits) {
      const r = data.giftPass.remaining;
      const l = data.giftPass.limits;
      const tierLabel = data.giftPass.tierLabel || 'Holiday Gift Pass';
      giftBar.style.display = 'block';
      giftBar.textContent = `🎁 ${tierLabel}: ${r.characters}/${l.characters} Miniatures • ${r.videos}/${l.videos} 1080P Videos • ${r.posters}/${l.posters} Family Cards • ${r.groupMovies}/${l.groupMovies} Group Movies`;
    } else if (giftBar) {
      giftBar.style.display = 'none';
    }
    if (data.giftPass?.contactUrl) {
      const alcLink = document.getElementById('ks-alchemy-link');
      if (alcLink) alcLink.href = data.giftPass.contactUrl;
    }
    const guestbook = data.state?.guestbook || [];
    document.getElementById('ks-count').textContent = String(chars.length);
    document.getElementById('ks-memories-count').textContent = String(memories.length);
    document.getElementById('ks-posters-count').textContent = String(posters.length);
    const hlCountEl = document.getElementById('ks-heirlooms-count');
    if (hlCountEl) hlCountEl.textContent = String(heirlooms.length);
    const crCountEl = document.getElementById('ks-crystal-count');
    if (crCountEl) crCountEl.textContent = String(crystals.length);
    const gbCountEl = document.getElementById('ks-guestbook-count');
    if (gbCountEl) gbCountEl.textContent = String(guestbook.length);

    // Count total HD videos across memories, posters, character movies & reels
    let totalVideos = memories.filter((m) => m.kind === 'video').length;
    totalVideos += posters.filter((p) => p.videoUrl).length;
    for (const c of chars) {
      if (c.talkingVideoUrl) totalVideos++;
      if (c.livingVideoUrl && c.livingVideoUrl !== c.talkingVideoUrl) totalVideos++;
      if (Array.isArray(c.socialReels)) totalVideos += c.socialReels.length;
    }

    const ribbonEl = document.getElementById('ks-stats-ribbon');
    const ribbonChips = [
      `<span class="ks-stat-chip">📸 ${memories.length} Party Upload${memories.length === 1 ? '' : 's'}</span>`,
      `<span class="ks-stat-chip">👨‍👩‍👧‍👦 ${posters.length} Group Scene${posters.length === 1 ? '' : 's'}</span>`,
      `<span class="ks-stat-chip">⭐ ${chars.length} Character${chars.length === 1 ? '' : 's'}</span>`,
      `<span class="ks-stat-chip">🎥 ${totalVideos} HD Video${totalVideos === 1 ? '' : 's'}</span>`,
    ];
    if (heirlooms.length) {
      ribbonChips.push(`<span class="ks-stat-chip">🕯️ ${heirlooms.length} Family Memor${heirlooms.length === 1 ? 'y' : 'ies'}</span>`);
    }
    if (crystals.length) {
      ribbonChips.push(`<span class="ks-stat-chip">💎 ${crystals.length} Crystal Keepsake${crystals.length === 1 ? '' : 's'}</span>`);
    }
    ribbonChips.push(`<span class="ks-stat-chip">💌 ${guestbook.length} Note${guestbook.length === 1 ? '' : 's'}</span>`);
    ribbonChips.push(`<span class="ks-stat-chip">🎶 Holiday Soundtrack</span>`);
    ribbonEl.innerHTML = ribbonChips.join('');

    renderHeirlooms(heirlooms, { isBookOnly, isHost });
    renderCrystalKeepsakes(crystals, { isBookOnly, isHost, hasCrystalShop });
    renderGuestbook(guestbook, { isBookOnly, isHost });

    // Build Storybook pages right away
    buildBookPages(data);

    // 1. Party Photo & Video Wall
    const memGrid = document.getElementById('memories-grid');
    const flipMemBtn = document.getElementById('ks-play-memories-book');
    memGrid.innerHTML = '';
    flipMemBtn.style.display = memories.length ? 'inline-flex' : 'none';

    if (!memories.length) {
      memGrid.innerHTML = `
        <div class="memories-empty" style="grid-column: 1 / -1">
          🎄 <strong>Your Party Photo &amp; Video Wall is ready!</strong> ${
            isBookOnly
              ? 'Check back as guests share favorite snapshots and videos from the celebration.'
              : 'Drop your downloaded videos and favorite party snapshots above — everyone with this link can watch, flip through them in the Storybook, and download originals.'
          }
        </div>
      `;
    } else {
      for (const mem of memories) {
        const card = document.createElement('div');
        card.className = 'memory-card';
        const isVid = mem.kind === 'video';
        const safeName = `party-${mem.id}${isVid ? '.mp4' : '.jpg'}`;
        const canDel = !isBookOnly && (isHost || Boolean(mem.canDelete));
        card.innerHTML = `
          <div class="memory-media-wrap">
            <span class="memory-kind-badge">${isVid ? '🎬 Video' : '📷 Photo'}</span>
            ${canDel ? '<button type="button" class="memory-del-btn" title="Remove from Party Book">×</button>' : ''}
            ${
              isVid
                ? `<video src="${esc(mem.url)}#t=0.5" controls playsinline preload="metadata"></video>`
                : `<img src="${esc(mem.url)}" alt="${esc(mem.caption || 'Party Memory')}" loading="lazy" />`
            }
          </div>
          <div class="memory-body">
            <div>
              ${mem.caption ? `<div class="memory-caption">${esc(mem.caption)}</div>` : ''}
              <div class="memory-meta">Added by ${esc(mem.author || 'Party Guest')}${mem.createdAt ? ` • ${formatTimeAgo(mem.createdAt)}` : ''}</div>
            </div>
            <div class="memory-actions">
              <button type="button" class="btn-festive btn-brass mem-book-btn">📖 Book View</button>
              <a href="${esc(mem.url)}" download="${esc(safeName)}" class="btn-festive btn-cream">⬇️ Download</a>
              <button type="button" class="btn-festive btn-pine mem-share-btn">📤 Share</button>
            </div>
          </div>
        `;
        const img = card.querySelector('img');
        if (img) img.addEventListener('click', () => openStorybookAt(`mem-${mem.id}`));
        card.querySelector('.mem-book-btn').addEventListener('click', () => openStorybookAt(`mem-${mem.id}`));
        card.querySelector('.mem-share-btn').addEventListener('click', () => {
          shareMediaFile(mem.url, safeName, mem.caption || `${st.partyTitle} Party Memory`, `From ${st.partyTitle} Picture Book 🎄`);
        });
        const delBtn = card.querySelector('.memory-del-btn');
        if (delBtn) {
          delBtn.addEventListener('click', async () => {
            if (!window.confirm('Remove this photo/video from the Party Picture Book?')) return;
            const tok = getCreatorToken();
            const delRes = await fetch(`/api/village/memories/${encodeURIComponent(mem.id)}?village=${encodeURIComponent(slug)}`, {
              method: 'DELETE',
              headers: tok ? { 'X-Creator-Token': tok } : {},
            });
            if (delRes.ok) {
              showToast('Removed from Party Picture Book');
              await loadAll();
            } else {
              const errData = await delRes.json().catch(() => ({}));
              showToast(`⚠️ ${errData.error || 'Could not remove item'}`);
            }
          });
        }
        memGrid.appendChild(card);
      }
    }

    // 2. Group Scenes + 1080p Movies
    const isDemoMode = Boolean(data.demoMode || data.ai?.demoMode);
    const canAnimateAi = !isBookOnly && !isDemoMode && Boolean(data.ai?.ready || data.ai?.falConfigured);
    const pSec = document.getElementById('posters-section');
    const pGrid = document.getElementById('poster-grid');
    pGrid.innerHTML = '';
    if (posters.length || chars.length) {
      pSec.style.display = 'block';
    }
    if (!posters.length && chars.length) {
      pGrid.innerHTML = `
        <div class="memories-empty" style="grid-column: 1 / -1">
          🎬 <strong>No group portraits yet!</strong> ${
            isBookOnly
              ? 'Group scenes created by your host or guests will appear here automatically.'
              : isDemoMode
                ? 'Zero-Cost Demo Mode is active — configure <code>FAL_KEY</code> in <code>.env</code> with <code>DEMO_MODE=false</code> to generate new AI group scenes.'
                : 'Tap <em>Make Your Own Group Scene</em> or <em>Paint Full-Cast Poster</em> above to put your whole crew into a 2K holiday movie scene!'
          }
        </div>
      `;
    }
    if (posters.length) {
      for (const p of posters) {
        const card = document.createElement('div');
        card.className = 'poster-card';
        const safePoster = String(p.title || 'holiday-scene').replace(/[^a-z0-9-_]+/gi, '_');
        const sampleBadge = p.isDemoSample
          ? `<div style="display:inline-flex;align-items:center;gap:5px;padding:3px 9px;margin-bottom:5px;border-radius:999px;background:rgba(218,165,32,0.18);border:1px solid rgba(218,165,32,0.5);color:#7a4e00;font-size:11px;font-weight:800">🧪 Bundled Sample Keepsake (Zero-Cost Demo)</div><br/>`
          : '';
        card.innerHTML = `
          ${
            p.videoUrl
              ? `<video src="${esc(p.videoUrl)}" poster="${esc(p.url)}" controls playsinline preload="metadata" style="width:100%;display:block;background:#111"></video>`
              : `<img src="${esc(p.url)}" alt="${esc(p.title)} Holiday Scene" loading="lazy" />`
          }
          <div class="poster-foot" style="flex-wrap:wrap;gap:8px">
            <div>
              ${sampleBadge}
              <strong>${esc(p.title)}</strong><br/>
              <small style="color:var(--ink-soft)">Starring: ${esc((p.castNames || []).join(', '))}</small>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button type="button" class="btn-festive btn-cream poster-book-btn" style="padding:7px 10px;font-size:12.5px">📖 Book View</button>
              <a href="${esc(p.url)}" download="${esc(safePoster)}-2k.jpg" class="btn-festive btn-cream" style="padding:7px 10px;font-size:12.5px">⬇️ 2K Photo</a>
              ${
                p.videoUrl
                  ? `<a href="${esc(p.videoUrl)}" download="${esc(safePoster)}-1080p.mp4" class="btn-festive btn-brass" style="padding:7px 10px;font-size:12.5px">⬇️ 1080p MP4</a>
                     <button type="button" class="btn-festive btn-pine poster-share-vid" style="padding:7px 10px;font-size:12.5px">📤 Share Video</button>`
                  : canAnimateAi
                    ? `<button type="button" class="btn-festive btn-brass poster-animate-btn" style="padding:7px 10px;font-size:12.5px">🎬 Animate 1080p (~40s)</button>`
                    : !isBookOnly
                      ? `<span title="Add FAL_KEY in .env with DEMO_MODE=false to animate keepsake cards into 1080p movies" style="display:inline-flex;align-items:center;padding:6px 10px;border-radius:10px;background:rgba(15,35,28,0.08);border:1px dashed rgba(15,35,28,0.28);font-size:11.5px;font-weight:700;color:var(--ink-soft)">🔑 Add FAL_KEY for 1080p AI Animation</span>`
                      : ''
              }
            </div>
          </div>
        `;
        const img = card.querySelector('img');
        if (img) img.addEventListener('click', () => openStorybookAt(`poster-${p.id}`));
        card.querySelector('.poster-book-btn').addEventListener('click', () => openStorybookAt(`poster-${p.id}`));

        const shareVidBtn = card.querySelector('.poster-share-vid');
        if (shareVidBtn && p.videoUrl) {
          shareVidBtn.addEventListener('click', () => {
            shareMediaFile(p.videoUrl, `${safePoster}-1080p.mp4`, p.title || 'Holiday Movie', 'Our 1080p Holiday Movie! 🎄🎬');
          });
        }

        const animBtn = card.querySelector('.poster-animate-btn');
        if (animBtn) {
          animBtn.addEventListener('click', async () => {
            animBtn.disabled = true;
            animBtn.textContent = '🎬 Directing 1080p (~40s)...';
            try {
              const r = await fetch(`/api/village/poster/${encodeURIComponent(p.id)}/video?village=${encodeURIComponent(slug)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ village: slug }),
              });
              const j = await r.json();
              if (!r.ok) throw new Error(j.error || 'Animation failed');
              showToast('🎬 New 1080p Holiday Movie ready!');
              await loadAll();
            } catch (err) {
              animBtn.disabled = false;
              animBtn.textContent = '🎬 Animate 1080p (~40s)';
              showToast(`⚠️ ${err.message}`);
            }
          });
        }
        pGrid.appendChild(card);
      }
    }

    // 3. The Cast & Holiday Pups
    const grid = document.getElementById('cast-grid');
    grid.innerHTML = '';
    if (!chars.length) {
      grid.innerHTML = '<p style="opacity:0.85">No characters yet — add friends, family, or pets in the Studio!</p>';
    }
    for (const c of chars) {
      const card = document.createElement('div');
      card.className = 'cast-card';
      const vidUrl = c.talkingVideoUrl || c.livingVideoUrl;
      const reels = Array.isArray(c.socialReels) ? c.socialReels : [];
      const topReel = reels[0] || null;
      const styleObj = styles.find((s) => s.id === c.styleId);
      const safeFile = String(c.name || 'character').replace(/[^a-z0-9-_]+/gi, '_');
      const dlBtns = [];
      const bestPng = c.hiResHeroUrl || c.heroUrl;

      dlBtns.push(`<button type="button" class="btn-festive btn-cream ks-char-book">📖 Book Page</button>`);
      if (!isBookOnly) {
        dlBtns.push(
          `<a href="${esc(studioUrl)}?char=${encodeURIComponent(c.id)}" class="btn-festive btn-pine">🎨 Remix / Studio ↗</a>`
        );
      }
      if (bestPng) {
        dlBtns.push(`<a href="${esc(bestPng)}" download="${esc(safeFile)}-2k.png" class="btn-festive btn-cream">⬇️ 2K PNG</a>`);
      }
      reels.forEach((r, idx) => {
        dlBtns.push(
          `<a href="${esc(r.url)}" download="${esc(safeFile)}-reel-${idx + 1}-1080p.mp4" class="btn-festive btn-brass">📱 1080p Reel${reels.length > 1 ? ' #' + (idx + 1) : ''}</a>`
        );
      });
      if (c.talkingVideoUrl) {
        dlBtns.push(
          `<a href="${esc(c.talkingVideoUrl)}" download="${esc(safeFile)}-talking-1080p.mp4" class="btn-festive btn-pine">⬇️ Talking MP4</a>`
        );
      }
      if (c.livingVideoUrl && c.livingVideoUrl !== c.talkingVideoUrl) {
        dlBtns.push(
          `<a href="${esc(c.livingVideoUrl)}" download="${esc(safeFile)}-living-1080p.mp4" class="btn-festive btn-pine">⬇️ TV Movie</a>`
        );
      }
      if (c.model3dUrl) {
        dlBtns.push(
          `<a href="${esc(c.model3dUrl)}" download="${esc(safeFile)}.glb" class="btn-festive btn-brass">⬇️ 3D (.glb)</a>`
        );
      }

      const stageBg = '/assets/scenes/nashville.jpg';
      card.innerHTML = `
        <div class="cast-stage" style="background-image: linear-gradient(180deg, rgba(16,28,48,0.18), rgba(16,28,48,0.1)), url('${stageBg}')">
          ${c.inMemoryHalo ? '<div class="ks-char-halo" aria-label="In Loving Memory"></div>' : ''}
          <img src="${esc((c.frames && c.frames.idle) || c.heroUrl)}" alt="${esc(c.name)}" loading="lazy" />
        </div>
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <h3 class="cast-name">${c.inMemoryHalo ? '😇 ' : ''}${c.subjectType === 'pet' ? '🐾 ' : ''}${esc(c.name)}</h3>
          ${styleObj ? `<small style="font-weight:700;color:var(--pine-dark)">${esc(styleObj.emoji || '✨')} ${esc(styleObj.name)}</small>` : ''}
        </div>
        ${
          topReel
            ? `
          <div class="cast-reel-wrap">
            <div class="cast-reel-label">📱 9:16 TikTok / IG Reel • ${esc(topReel.emoji || '🎬')} ${esc(topReel.vibeName || 'Holiday Reel')}</div>
            <video class="cast-reel-video" src="${esc(topReel.url)}" controls playsinline loop preload="metadata"></video>
            <button type="button" class="btn-festive btn-brass ks-share-reel" style="padding:6px 14px;font-size:12.5px">📤 Share to TikTok / IG</button>
          </div>
        `
            : ''
        }
        ${vidUrl ? `<video class="cast-video" src="${esc(vidUrl)}" controls playsinline loop preload="metadata"></video>` : ''}
        ${c.model3dUrl ? `<model-viewer class="cast-3d" src="${esc(c.model3dUrl)}" camera-controls auto-rotate shadow-intensity="1"></model-viewer>` : ''}
        <div class="cast-downloads">${dlBtns.join('')}</div>
      `;
      if (c.model3dUrl && !window.__hwModelViewerRequested && !customElements.get('model-viewer')) {
        window.__hwModelViewerRequested = true;
        const mvScript = document.createElement('script');
        mvScript.type = 'module';
        mvScript.src = 'https://unpkg.com/@google/model-viewer/dist/model-viewer.min.js';
        document.head.appendChild(mvScript);
      }
      card.querySelector('.cast-stage').addEventListener('click', () => openStorybookAt(`char-${c.id}`));
      card.querySelector('.ks-char-book').addEventListener('click', () => openStorybookAt(`char-${c.id}`));
      const shareBtn = card.querySelector('.ks-share-reel');
      if (shareBtn && topReel) {
        shareBtn.addEventListener('click', () => {
          shareMediaFile(topReel.url, `${safeFile}-holiday-reel-9x16.mp4`, `${c.name} — Holiday Reel`, `Merry Christmas from ${c.name}! 🎄🎸`);
        });
      }
      grid.appendChild(card);
    }

    // 4. Holiday Feud Hall of Fame, Player Career Stats & Team Records (preserved from PR #3)
    const hofSec = document.getElementById('feud-hof-section');
    const sumEl = document.getElementById('feud-stats-summary');
    const lbEl = document.getElementById('feud-player-lb');
    const teamRecEl = document.getElementById('feud-team-records');
    const hofGrid = document.getElementById('feud-hof-grid');
    sumEl.innerHTML = '';
    lbEl.innerHTML = '';
    teamRecEl.innerHTML = '';
    hofGrid.innerHTML = '';

    const lb = data.feud?.leaderboard || null;
    const lbPlayers = lb?.players || [];
    const lbTeams = lb?.teams || [];
    const winners = st.feudWinners || [];
    const hasFeudData =
      winners.length > 0 || lbPlayers.length > 0 || lbTeams.length > 0 || (lb?.gamesPlayed || 0) > 0;

    if (hasFeudData) {
      hofSec.style.display = 'block';

      const pills = [];
      if (lb?.gamesPlayed) {
        pills.push(
          `<div class="feud-stat-pill">🎮 <strong>${lb.gamesPlayed}</strong> ${lb.gamesPlayed === 1 ? 'Match' : 'Matches'} Played</div>`
        );
      }
      if (lb?.highTeamScore) {
        pills.push(
          `<div class="feud-stat-pill">🔥 High Team Score: <strong>${esc(lb.highTeamScore.teamName)} (${lb.highTeamScore.score} pts)</strong></div>`
        );
      }
      if (lbPlayers[0]) {
        pills.push(
          `<div class="feud-stat-pill">👑 Party MVP Leader: <strong>${esc(lbPlayers[0].name)} (${lbPlayers[0].pointsContributed || 0} pts)</strong></div>`
        );
      }
      sumEl.innerHTML = pills.join('');

      if (lbPlayers.length) {
        const medals = ['🥇', '🥈', '🥉'];
        lbEl.innerHTML = `
          <div class="feud-lb-panel">
            <h3>⭐ Player Career Stats Leaderboard</h3>
            <table class="feud-lb-table">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Pts</th>
                  <th>Wins</th>
                  <th>Hits</th>
                  <th class="hide-sm">#1s</th>
                  <th class="hide-sm">Buzzes</th>
                  <th class="hide-sm">Steals</th>
                  <th class="hide-sm">Fast $ Best</th>
                </tr>
              </thead>
              <tbody>
                ${lbPlayers
                  .map((p, idx) => {
                    const avatar = p.heroUrl
                      ? `<img src="${esc(p.heroUrl)}" alt="${esc(p.name)}" />`
                      : `<span>${p.subjectType === 'pet' ? '🐾' : '⭐'}</span>`;
                    return `
                      <tr>
                        <td>
                          <div class="feud-lb-player">
                            <span>${medals[idx] || `#${idx + 1}`}</span>
                            ${avatar}
                            <span>${esc(p.name)}</span>
                          </div>
                        </td>
                        <td><strong>${p.pointsContributed || 0}</strong></td>
                        <td>${p.gamesWon || 0}/${p.gamesPlayed || 0}</td>
                        <td>${p.answersHit || 0}</td>
                        <td class="hide-sm">${p.topAnswers || 0}</td>
                        <td class="hide-sm">${p.buzzesWon || 0}</td>
                        <td class="hide-sm">${p.steals || 0}</td>
                        <td class="hide-sm">${p.fastMoneyBest ? `${p.fastMoneyBest} pts` : '—'}</td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        `;
      }

      if (lbTeams.length) {
        teamRecEl.innerHTML = lbTeams
          .map((t) => {
            const losses = t.losses !== undefined ? t.losses : Math.max(0, (t.gamesPlayed || 0) - (t.wins || 0));
            return `
          <div class="feud-team-rec-card">
            <strong>${t.emoji || '🏅'} ${esc(t.name)}</strong>
            <span>${t.wins || 0}W–${losses}L • Best Score: ${t.bestScore || 0} pts</span>
          </div>`;
          })
          .join('');
      }

      for (const w of winners) {
        const card = document.createElement('div');
        card.className = 'cast-card';
        card.innerHTML = `
          <h3 class="cast-name">🏆 ${esc(w.teamName)}</h3>
          <div style="font-weight:700;color:var(--pine-dark)">
            Final: ${Number(w.score) || 0}${w.opponentName ? ` vs ${esc(w.opponentName)} (${Number(w.opponentScore) || 0})` : ' pts'}${w.fastMoneyScore !== null && w.fastMoneyScore !== undefined ? ` • Fast Money: ${w.fastMoneyScore} pts` : ''}
          </div>
          ${w.wonGrandPrize ? '<div style="font-weight:800;color:var(--holly-red-dark)">⭐ 200+ Fast Money Grand Trophy Winner!</div>' : ''}
          ${w.mvp ? `<div style="font-size:13px;font-weight:800;color:var(--holly-red-dark)">🌟 Game MVP: ${esc(w.mvp.name)} (${w.mvp.points || 0} pts${w.mvp.hits ? `, ${w.mvp.hits} hits` : ''})</div>` : ''}
          ${w.members && w.members.length ? `<div style="font-size:13px;color:var(--ink-soft)">Team: ${esc(w.members.join(', '))}</div>` : ''}
        `;
        hofGrid.appendChild(card);
      }
    }

    // 5. Custom Districts
    const dSec = document.getElementById('custom-districts-section');
    const dGrid = document.getElementById('districts-grid');
    dGrid.innerHTML = '';
    if (st.customDistricts && st.customDistricts.length) {
      dSec.style.display = 'block';
      for (const d of st.customDistricts) {
        const card = document.createElement('div');
        card.className = 'poster-card';
        card.innerHTML = `
          <img src="${esc(d.image)}" alt="${esc(d.name)}" loading="lazy" />
          <div class="poster-foot">
            <strong>${esc(d.emoji || '✨')} ${esc(d.name)}</strong>
            <a href="${esc(d.image)}" download class="btn-festive btn-cream" style="padding:6px 12px;font-size:12.5px">⬇️ Save Scene</a>
          </div>
        `;
        card.querySelector('img').addEventListener('click', () => openStorybookAt(`dist-${d.id || d.name}`));
        dGrid.appendChild(card);
      }
    }
  }

  // Live WS sync so newly uploaded party memories appear automatically
  function renderGuestbook(entries, { isBookOnly = false, isHost = false } = {}) {
    const grid = document.getElementById('guestbook-grid');
    if (!grid) return;
    grid.innerHTML = '';
    if (!entries || !entries.length) {
      grid.innerHTML = `
        <div class="memories-empty" style="grid-column: 1 / -1">
          💌 <strong>The Holiday Guestbook is open!</strong> ${
            isBookOnly
              ? 'Check back as family and friends sign in from around the world.'
              : 'Be the first to leave a Christmas wish or hometown greeting above.'
          }
        </div>
      `;
      return;
    }
    for (const item of entries) {
      const card = document.createElement('article');
      card.className = 'guestbook-note';
      const canDel = !isBookOnly && (isHost || Boolean(item.canDelete));
      card.innerHTML = `
        <div class="guestbook-note-head">
          <div>
            <div class="guestbook-author">${esc(item.emoji || '🎄')} ${esc(item.author || 'Family & Friends')}</div>
            ${item.location ? `<div class="guestbook-loc">📍 ${esc(item.location)}</div>` : ''}
          </div>
          ${
            canDel
              ? '<button type="button" class="btn-festive btn-cream gb-del-btn" style="padding:3px 9px;font-size:11px" title="Delete note">✕</button>'
              : ''
          }
        </div>
        <p class="guestbook-msg">${esc(item.message)}</p>
        <div class="guestbook-meta">${item.createdAt ? formatTimeAgo(item.createdAt) : ''}</div>
      `;
      const delBtn = card.querySelector('.gb-del-btn');
      if (delBtn) {
        delBtn.addEventListener('click', async () => {
          if (!window.confirm('Remove this holiday note from the Guestbook?')) return;
          const headers = {};
          const tok = getCreatorToken();
          if (tok) headers['X-Creator-Token'] = tok;
          const res = await fetch(`/api/village/guestbook/${encodeURIComponent(item.id)}?village=${encodeURIComponent(slug)}`, {
            method: 'DELETE',
            headers,
          });
          if (res.ok) {
            showToast('🗑️ Note removed from Guestbook');
            loadAll();
          } else {
            const errData = await res.json().catch(() => ({}));
            showToast(`⚠️ ${errData.error || 'Could not remove note'}`);
          }
        });
      }
      grid.appendChild(card);
    }
  }

  function initGuestbookForm() {
    const form = document.getElementById('guestbook-form');
    if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const authorEl = document.getElementById('gb-author');
      const locEl = document.getElementById('gb-location');
      const emojiEl = document.getElementById('gb-emoji');
      const msgEl = document.getElementById('gb-message');
      const btn = document.getElementById('gb-submit');
      const st = document.getElementById('gb-status');

      const message = String(msgEl.value || '').trim();
      if (!message) return;

      btn.disabled = true;
      st.textContent = '💌 Posting to the Family Guestbook...';
      try {
        const headers = { 'Content-Type': 'application/json' };
        const tok = getCreatorToken();
        if (tok) headers['X-Creator-Token'] = tok;
        const res = await fetch(`/api/village/guestbook?village=${encodeURIComponent(slug)}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            village: slug,
            author: authorEl.value.trim(),
            location: locEl.value.trim(),
            emoji: emojiEl.value,
            message,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not post note');
        if (data.creatorToken) saveCreatorToken(data.creatorToken);
        msgEl.value = '';
        st.textContent = '✨ Added to the Holiday Guestbook!';
        showToast('💌 Holiday note added to the Guestbook!');
        await loadAll();
      } catch (err) {
        st.textContent = `⚠️ ${err.message}`;
      } finally {
        btn.disabled = false;
      }
    });
  }

  const HEIRLOOM_ROOM_LABELS = {
    'gingerbread-hearth': '🔥 Cozy Gingerbread Hearth',
    'chalet-lounge': '🏔️ Alpine Cocoa Lounge',
    'hoboken-bakery-interior': '🥐 Holiday Bakery',
    'workshop-floor': '🎁 Toy Workshop Floor',
    'reindeer-barn-interior': '🦌 Reindeer Stalls',
    'express-railcar-interior': '🚂 Express Cocoa Car',
  };
  let pendingReplaceHeirloomId = null;

  function renderHeirlooms(entries, { isBookOnly = false, isHost = false } = {}) {
    const grid = document.getElementById('ks-heirlooms-grid');
    const flipBtn = document.getElementById('ks-play-heirlooms-book');
    if (!grid) return;
    grid.innerHTML = '';

    const hasImageCount = (entries || []).filter((h) => h.imageUrl).length;
    if (flipBtn) flipBtn.style.display = hasImageCount ? 'inline-flex' : 'none';

    if (!entries || !entries.length) {
      grid.innerHTML = `
        <div class="memories-empty" style="grid-column: 1 / -1">
          🕯️ <strong>With Us in Spirit</strong> — ${
            isBookOnly
              ? 'Framed memories shared in this village will appear here.'
              : 'Share a photograph and story above to keep loved ones close inside the village and Picture Book.'
          }
        </div>
      `;
      return;
    }

    for (const h of entries) {
      const card = document.createElement('article');
      card.className = 'heirloom-card';
      const roomLabel = HEIRLOOM_ROOM_LABELS[h.roomId] || (h.roomId ? `🚪 ${h.roomId}` : '🔥 Cozy Hearth');
      const canDel = !isBookOnly && (isHost || Boolean(h.canDelete));
      const canReplace = !isBookOnly && (isHost || Boolean(h.canReplacePhoto));
      const safeFile = String(h.title || 'holiday-memory').replace(/[^a-z0-9-_]+/gi, '_');
      const candles = Number(h.candles) || 0;

      card.innerHTML = `
        <div class="heirloom-frame-mat">
          <div class="heirloom-photo-bezel${h.inMemoryHalo ? ' has-halo' : ''}">
            ${h.inMemoryHalo ? '<div class="ks-halo-crest">😇 Remembered with Love</div>' : ''}
            ${
              h.imageUrl
                ? `<img src="${esc(h.imageUrl)}" alt="${esc(h.title)}" loading="lazy" />`
                : `<div class="heirloom-empty-slot">
                     <strong>🕯️ Ready for a Photograph</strong>
                     <span>${canReplace ? 'Tap “Upload Photo” below to place your photograph into this walnut &amp; brass frame.' : 'Awaiting photograph.'}</span>
                   </div>`
            }
          </div>
          ${h.plaque ? `<div class="heirloom-plaque">“${esc(h.plaque)}”</div>` : ''}
        </div>
        <div class="heirloom-body">
          <div>
            <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
              <h3 class="heirloom-title">${h.inMemoryHalo ? '😇 ' : '🕯️ '}${esc(h.title)}</h3>
              ${
                canDel
                  ? '<button type="button" class="btn-festive btn-cream hl-del-btn" style="padding:3px 8px;font-size:11px" title="Remove frame">✕</button>'
                  : ''
              }
            </div>
            ${h.subtitle ? `<div class="heirloom-sub">${esc(h.subtitle)}</div>` : ''}
            <div style="margin-top:6px"><span class="heirloom-room-tag">${esc(roomLabel)}</span></div>
            ${h.story ? `<p class="heirloom-story">${esc(h.story)}</p>` : ''}
            ${h.author ? `<div style="margin-top:5px;font-size:11.5px;color:rgba(255,234,195,0.72)">Shared by ${esc(h.author)}</div>` : ''}
          </div>
          <div class="heirloom-actions">
            ${
              !isBookOnly
                ? `<button type="button" class="btn-festive btn-brass hl-candle-btn">🕯️ Light a Candle (${candles})</button>`
                : `<span class="ks-stat-chip" style="padding:5px 10px;font-size:12px">🕯️ ${candles} ${candles === 1 ? 'Candle' : 'Candles'}</span>`
            }
            ${
              canReplace
                ? `<button type="button" class="btn-festive btn-pine hl-replace-btn">📷 ${h.imageUrl ? 'Swap Photo' : 'Upload Photo'}</button>`
                : ''
            }
            ${
              h.imageUrl
                ? `<button type="button" class="btn-festive btn-cream hl-book-btn">📖 Book View</button>
                   <a href="${esc(h.imageUrl)}" download="${esc(safeFile)}.jpg" class="btn-festive btn-cream">⬇️ Save</a>`
                : ''
            }
          </div>
        </div>
      `;

      const img = card.querySelector('.heirloom-photo-bezel img');
      if (img) img.addEventListener('click', () => openStorybookAt(`hl-${h.id}`));
      card.querySelector('.hl-book-btn')?.addEventListener('click', () => openStorybookAt(`hl-${h.id}`));

      const candleBtn = card.querySelector('.hl-candle-btn');
      if (candleBtn) {
        candleBtn.addEventListener('click', async () => {
          candleBtn.disabled = true;
          try {
            const r = await fetch(`/api/village/heirlooms/${encodeURIComponent(h.id)}/candle?village=${encodeURIComponent(slug)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ village: slug }),
            });
            const j = await r.json();
            if (!r.ok) throw new Error(j.error || 'Could not light candle');
            const nextCount = Number(j.heirloom?.candles) || candles + 1;
            candleBtn.textContent = `🕯️ Light a Candle (${nextCount})`;
            window.HolidayAudio?.playMemorialCandleMoment?.();
            showToast(`🕯️ Lit a candle in loving memory of ${h.title}`);
          } catch (err) {
            showToast(`⚠️ ${err.message}`);
          } finally {
            candleBtn.disabled = false;
          }
        });
      }

      const repBtn = card.querySelector('.hl-replace-btn');
      if (repBtn) {
        repBtn.addEventListener('click', () => {
          pendingReplaceHeirloomId = h.id;
          const inp = document.getElementById('ks-hl-replace-input');
          if (inp) {
            inp.value = '';
            inp.click();
          }
        });
      }

      const delBtn = card.querySelector('.hl-del-btn');
      if (delBtn) {
        delBtn.addEventListener('click', async () => {
          if (!window.confirm(`Remove "${h.title}" from With Us in Spirit?`)) return;
          const headers = {};
          const tok = getCreatorToken();
          if (tok) headers['X-Creator-Token'] = tok;
          const res = await fetch(`/api/village/heirlooms/${encodeURIComponent(h.id)}?village=${encodeURIComponent(slug)}`, {
            method: 'DELETE',
            headers,
          });
          if (res.ok) {
            showToast('Removed memory frame');
            await loadAll();
          } else {
            const errData = await res.json().catch(() => ({}));
            showToast(`⚠️ ${errData.error || 'Could not remove memory'}`);
          }
        });
      }

      grid.appendChild(card);
    }
  }

  function renderCrystalKeepsakes() {
    const sec = document.getElementById('crystal-section');
    if (sec) sec.style.display = 'none';
  }

  function initHeirloomForm() {
    const form = document.getElementById('ks-heirloom-form');
    const replaceInput = document.getElementById('ks-hl-replace-input');

    if (replaceInput) {
      replaceInput.addEventListener('change', async () => {
        const file = replaceInput.files && replaceInput.files[0];
        const targetId = pendingReplaceHeirloomId;
        pendingReplaceHeirloomId = null;
        replaceInput.value = '';
        if (!file || !targetId) return;

        showToast('📷 Framing photograph...');
        try {
          const fd = new FormData();
          fd.append('village', slug);
          fd.append('photo', file, file.name);
          const headers = {};
          const tok = getCreatorToken();
          if (tok) headers['X-Creator-Token'] = tok;
          const res = await fetch(`/api/village/heirlooms/${encodeURIComponent(targetId)}/photo?village=${encodeURIComponent(slug)}`, {
            method: 'POST',
            headers,
            body: fd,
          });
          const j = await res.json();
          if (!res.ok) throw new Error(j.error || 'Could not frame photo');
          if (j.creatorToken) saveCreatorToken(j.creatorToken);
          showToast('🕯️ Photo placed in its walnut & brass frame!');
          await loadAll();
        } catch (err) {
          showToast(`⚠️ ${err.message}`);
        }
      });
    }

    if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const titleEl = document.getElementById('ks-hl-title');
      const subEl = document.getElementById('ks-hl-subtitle');
      const roomEl = document.getElementById('ks-hl-room');
      const storyEl = document.getElementById('ks-hl-story');
      const authorEl = document.getElementById('ks-hl-author');
      const photoEl = document.getElementById('ks-hl-photo');
      const haloEl = document.getElementById('ks-hl-halo');
      const btn = document.getElementById('ks-hl-submit');
      const st = document.getElementById('ks-hl-status');

      const title = String(titleEl.value || '').trim();
      if (!title) return;

      btn.disabled = true;
      st.textContent = '🕯️ Framing your memory...';
      try {
        const fd = new FormData();
        fd.append('village', slug);
        fd.append('title', title);
        fd.append('subtitle', String(subEl.value || '').trim());
        fd.append('roomId', roomEl.value || 'gingerbread-hearth');
        fd.append('story', String(storyEl.value || '').trim());
        fd.append('author', String(authorEl.value || '').trim() || 'Guest');
        fd.append('inMemoryHalo', haloEl && haloEl.checked ? 'true' : 'false');
        if (photoEl.files && photoEl.files[0]) {
          fd.append('photo', photoEl.files[0], photoEl.files[0].name);
        }
        const headers = {};
        const tok = getCreatorToken();
        if (tok) headers['X-Creator-Token'] = tok;
        const res = await fetch(`/api/village/heirlooms?village=${encodeURIComponent(slug)}`, {
          method: 'POST',
          headers,
          body: fd,
        });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error || 'Could not save memory');
        if (j.creatorToken) saveCreatorToken(j.creatorToken);
        titleEl.value = '';
        subEl.value = '';
        storyEl.value = '';
        photoEl.value = '';
        if (haloEl) haloEl.checked = false;
        window.HolidayAudio?.playMemorialCandleMoment?.();
        st.textContent = '🕯️ Framed & candle lit in the village and Picture Book!';
        showToast(`🕯️ Added "${title}" to With Us in Spirit!`);
        await loadAll();
      } catch (err) {
        st.textContent = `⚠️ ${err.message}`;
      } finally {
        btn.disabled = false;
      }
    });
  }

  function connectLiveSync() {
    try {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${location.host}/ws?village=${encodeURIComponent(slug)}`);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (
            msg.type === 'memory:added' ||
            msg.type === 'memory:removed' ||
            msg.type === 'guestbook:added' ||
            msg.type === 'guestbook:removed' ||
            msg.type === 'heirloom:added' ||
            msg.type === 'heirloom:updated' ||
            msg.type === 'heirloom:removed' ||
            msg.type === 'crystal:created' ||
            msg.type === 'crystal:removed' ||
            msg.type === 'stage:settings' ||
            msg.type === 'poster:added' ||
            msg.type === 'poster:updated' ||
            msg.type === 'character:added'
          ) {
            // Avoid interrupting an actively playing video or open storybook
            const modalOpen = document.getElementById('storybook-modal')?.classList.contains('is-open');
            const anyPlayingVideo = Array.from(document.querySelectorAll('video')).some((v) => !v.paused && !v.ended);
            if (!modalOpen && !anyPlayingVideo) {
              loadAll();
            }
          }
        } catch (_) {}
      };
      ws.onclose = () => setTimeout(connectLiveSync, 6000);
    } catch (_) {}
  }

  // Wire top buttons
  document.getElementById('ks-share-book').addEventListener('click', sharePartyBook);
  document.getElementById('ks-jump-upload').addEventListener('click', () => {
    const el = document.getElementById('memory-upload-card');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const dz = document.getElementById('memory-dropzone');
      if (dz) {
        dz.classList.add('is-dragover');
        setTimeout(() => dz.classList.remove('is-dragover'), 900);
      }
    }
  });

  document.getElementById('ks-paint-poster').addEventListener('click', async () => {
    const btn = document.getElementById('ks-paint-poster');
    const stEl = document.getElementById('ks-poster-status');
    btn.disabled = true;
    stEl.textContent = '🎨 Nano Banana 3 is gathering the whole cast into your 1960s Holiday Movie Poster (~15s)...';
    try {
      const res = await fetch(`/api/village/poster?village=${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ village: slug, districtIndex: 1 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Poster failed');
      stEl.textContent = '✨ New Family Holiday Movie Poster ready below!';
      showToast('🎨 New Full-Cast Movie Poster added!');
      await loadAll();
    } catch (err) {
      stEl.textContent = '⚠️ ' + err.message;
    } finally {
      btn.disabled = false;
    }
  });

  initSoundtrack();
  initMemoryUploader();
  initHeirloomForm();
  initGuestbookForm();
  wireStorybookControls();
  loadAll();
  connectLiveSync();
})();
