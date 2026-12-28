(function () {
  function getVillageSlug() {
    const m = location.pathname.match(/^\/v\/([^/]+)/);
    if (m) return decodeURIComponent(m[1]);
    return new URLSearchParams(location.search).get('village') || 'holiday-village';
  }

  const villageSlug = getVillageSlug();
  const STORAGE_KEY = `holiday_world_kids_${villageSlug}`;
  const CREATOR_KEY = `hw_creator_${villageSlug}`;
  const WELCOMED_KEY = `hw_welcomed_chars_v1_${villageSlug}`;
  const PENDING_CLAIM_KEY = `hw_pending_claims_v1_${villageSlug}`;
  const SOUND_PREF_KEY = 'hw_sound_muted_v1';

  let catalog = null;
  let allCharacters = [];
  let myKidIds = loadSavedKidIds();
  let creatorToken = loadCreatorToken();
  let latestRole = 'guest';
  let latestIsHost = false;
  let latestFeudAccess = null;
  let latestPolicy = null;
  let latestFamilyGateEnabled = false;
  let latestFamilyCapabilities = null;
  let latestWelcomeUrl = '';
  let activeCharId = null;
  let activeWs = null;
  let activeTab = 'studio';
  let worldFrameLoaded = false;
  let snowballTargetId = ''; // empty = random
  let selectedReelVibe = 'nashville-dance';
  let activeReelIdx = 0;
  let selectedAiVoice = 'cowboy';
  let aiVoiceTouched = false;
  let galleryOpen = false;
  let latestPresence = null;
  let latestFamilySpot = null;
  let latestSharedControl = { hostOnlyTravel: false };
  let claimModalCharId = null;
  let claimModalRelation = 'self';
  let welcomeCelebrationCharId = null;
  let welcomeWaveTimer = null;

  // Guided camera & voice handles
  let camStream = null;
  let camFacing = 'user';
  let activeStudioRec = null;
  let activePlayRec = null;
  let activeReelRec = null;
  let reelVoiceBlob = null;

  let currentPartyTitle = 'Holiday World';
  let currentGiftPass = null;
  let latestDemoMode = false;
  let latestAiStatus = null;

  function loadCreatorToken() {
    try {
      return (
        String(localStorage.getItem(CREATOR_KEY) || '').trim() ||
        String(localStorage.getItem(`gl_creator_token_${villageSlug}`) || '').trim()
      );
    } catch (_) {
      return '';
    }
  }

  function saveCreatorToken(tok) {
    if (!tok) return;
    creatorToken = String(tok).trim();
    try {
      localStorage.setItem(CREATOR_KEY, creatorToken);
      localStorage.setItem(`gl_creator_token_${villageSlug}`, creatorToken);
    } catch (_) {}
  }

  function makeIdempotencyKey(prefix = 'op') {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return `${prefix}-${window.crypto.randomUUID()}`;
    }
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function authHeaders(extra = {}, { idempotencyPrefix = null } = {}) {
    const h = { ...extra };
    if (creatorToken) h['X-Creator-Token'] = creatorToken;
    if (idempotencyPrefix) h['Idempotency-Key'] = makeIdempotencyKey(idempotencyPrefix);
    return h;
  }

  function escHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[m]));
  }

  let studioStep = 1; // 1 = Who, 2 = Christmas Look, 3 = Review & Create

  const draft = {
    whoMode: 'me', // 'me' | 'family' | 'pet'
    subjectType: 'person', // 'person' | 'pet'
    name: '',
    customNotes: '',
    personStyleId: 'mix',
    petStyleId: 'mix',
    personOutfitId: 'ugly-sweater',
    petOutfitId: 'pet-natural',
    personPropId: 'auto',
    petPropId: 'auto',
    zone: 'gingerbread-lane',
    heightMode: 'preset', // 'preset' | 'ftin' | 'cm'
    heightPreset: 'skip',
    petSize: 'medium',
    inMemoryHalo: false,
    photoItems: [], // { file, url }
    videoFile: null,
    posterBlob: null,
    voiceBlob: null,
    voicePreviewUrl: null,
    get styleId() {
      return this.subjectType === 'pet' ? this.petStyleId : this.personStyleId;
    },
    set styleId(v) {
      if (this.subjectType === 'pet') this.petStyleId = v;
      else this.personStyleId = v;
    },
    get outfitId() {
      return this.subjectType === 'pet' ? this.petOutfitId : this.personOutfitId;
    },
    set outfitId(v) {
      if (this.subjectType === 'pet') this.petOutfitId = v;
      else this.personOutfitId = v;
    },
    get propId() {
      return this.subjectType === 'pet' ? this.petPropId : this.personPropId;
    },
    set propId(v) {
      if (this.subjectType === 'pet') this.petPropId = v;
      else this.personPropId = v;
    },
  };

  // Back-button overlay/detail stack: lets browser Back close open modals/lightboxes/details before leaving the screen!
  const overlayStack = [];
  let handlingPopOverlay = false;

  function pushOverlay(id, closeFn) {
    if (!id || typeof closeFn !== 'function') return;
    const existingIdx = overlayStack.findIndex((o) => o.id === id);
    if (existingIdx >= 0) overlayStack.splice(existingIdx, 1);
    overlayStack.push({ id, closeFn });
    try {
      history.pushState({ hwOverlay: id, ts: Date.now() }, '', location.href);
    } catch (_) {}
  }

  function removeOverlay(id) {
    const idx = overlayStack.findIndex((o) => o.id === id);
    if (idx >= 0) overlayStack.splice(idx, 1);
  }

  function closeTopOverlay({ fromPopstate = false } = {}) {
    if (!overlayStack.length) return false;
    const top = overlayStack.pop();
    try {
      handlingPopOverlay = fromPopstate;
      top.closeFn();
    } finally {
      handlingPopOverlay = false;
    }
    return true;
  }

  window.addEventListener('popstate', () => {
    if (overlayStack.length) {
      closeTopOverlay({ fromPopstate: true });
    }
  });

  function loadSavedKidIds() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveKidId(id) {
    if (!id) return;
    myKidIds = myKidIds.filter((x) => x !== id);
    myKidIds.push(id);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(myKidIds));
    } catch (_) {}
  }

  function loadIdList(key) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(parsed) ? parsed.map((x) => String(x || '')).filter(Boolean) : [];
    } catch (_) {
      return [];
    }
  }

  function saveIdList(key, ids) {
    try {
      const unique = [...new Set((ids || []).map((x) => String(x || '')).filter(Boolean))].slice(-60);
      localStorage.setItem(key, JSON.stringify(unique));
    } catch (_) {}
  }

  function hasBeenWelcomed(charId) {
    if (!charId) return false;
    return loadIdList(WELCOMED_KEY).includes(String(charId));
  }

  function markCharWelcomed(charId) {
    if (!charId) return;
    const list = loadIdList(WELCOMED_KEY);
    if (!list.includes(String(charId))) {
      list.push(String(charId));
      saveIdList(WELCOMED_KEY, list);
    }
  }

  function addPendingClaimId(charId) {
    if (!charId) return;
    const list = loadIdList(PENDING_CLAIM_KEY);
    if (!list.includes(String(charId))) {
      list.push(String(charId));
      saveIdList(PENDING_CLAIM_KEY, list);
    }
  }

  function removePendingClaimId(charId) {
    if (!charId) return;
    const next = loadIdList(PENDING_CLAIM_KEY).filter((x) => x !== String(charId));
    saveIdList(PENDING_CLAIM_KEY, next);
  }

  function isSoundPrefMuted() {
    try {
      return localStorage.getItem(SOUND_PREF_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function syncWelcomeSoundButton() {
    const btn = document.getElementById('btn-wc-sound');
    if (!btn) return;
    const muted = isSoundPrefMuted() || Boolean(window.HolidayAudio?.muted || window.HolidayAudio?.sfxMuted);
    btn.textContent = muted ? '🔇' : '🔊';
    btn.classList.toggle('is-muted', muted);
    btn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    btn.title = muted ? 'Sound muted — tap to enable festive chime' : 'Festive sound on — tap to mute';
  }

  function setSoundPrefMuted(muted) {
    const next = Boolean(muted);
    try {
      localStorage.setItem(SOUND_PREF_KEY, next ? '1' : '0');
    } catch (_) {}
    if (window.HolidayAudio) {
      window.HolidayAudio.setSfxMuted?.(next);
      if (next) window.HolidayAudio.stopMusic?.();
    }
    syncWelcomeSoundButton();
  }

  function extractWelcomeFirstName(fullName) {
    const clean = String(fullName || '').trim();
    if (!clean) return 'Friend';
    const parts = clean.split(/\s+/);
    if (parts.length >= 2 && /^(aunt|auntie|uncle|grandpa|grandma|grampa|gramma|nana|papa|cousin|mama|papa|sister|brother)$/i.test(parts[0])) {
      return `${parts[0]} ${parts[1]}`;
    }
    return parts[0];
  }

  function prefersReducedMotion() {
    try {
      return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_) {
      return false;
    }
  }

  function stopWelcomeWaveLoop() {
    if (welcomeWaveTimer) {
      clearInterval(welcomeWaveTimer);
      welcomeWaveTimer = null;
    }
  }

  function updateWelcomeCelebrationVisual(char) {
    if (!char) return;
    const imgEl = document.getElementById('wc-char-img');
    const haloEl = document.getElementById('wc-char-halo');
    const waveUrl = (char.frames && char.frames.wave) || '';
    const idleUrl = (char.frames && char.frames.idle) || char.heroUrl || char.baseHeroUrl || '';
    const primaryUrl = waveUrl || idleUrl;
    if (imgEl && primaryUrl) {
      imgEl.src = primaryUrl;
      imgEl.alt = `${char.name} waving in the Christmas village`;
    }
    if (haloEl) {
      haloEl.classList.toggle('is-hidden', !char.inMemoryHalo);
    }

    stopWelcomeWaveLoop();
    if (imgEl && waveUrl && idleUrl && waveUrl !== idleUrl && !prefersReducedMotion()) {
      let showingWave = true;
      welcomeWaveTimer = setInterval(() => {
        if (!welcomeCelebrationCharId) {
          stopWelcomeWaveLoop();
          return;
        }
        showingWave = !showingWave;
        imgEl.src = showingWave ? waveUrl : idleUrl;
      }, 1150);
    }
  }

  function showCharacterWelcomeCelebration(char, { source = 'created' } = {}) {
    if (!char || !char.id) return false;
    const modal = document.getElementById('welcome-celebration-modal');
    if (!modal) return false;

    welcomeCelebrationCharId = char.id;
    markCharWelcomed(char.id);
    removePendingClaimId(char.id);

    // Ensure their character is selected, remembered & ready to play behind the celebration
    activeCharId = char.id;
    saveKidId(char.id);
    try {
      const u = new URL(location.href);
      if (u.searchParams.has('find') || u.searchParams.get('tab') === 'studio') {
        u.searchParams.delete('find');
        u.searchParams.set('tab', 'play');
        history.replaceState(null, '', `${u.pathname}${u.search}`);
      }
    } catch (_) {}
    showCharGallery(false);
    renderPlayView(char);
    renderKidSwitcher();
    notifyWsPresence();

    const firstName = extractWelcomeFirstName(char.name);
    const badgeEl = document.getElementById('wc-badge');
    const headingEl = document.getElementById('wc-heading');
    const leadEl = document.getElementById('wc-lead');
    const missionEl = document.getElementById('wc-copy-mission');
    const playEl = document.getElementById('wc-copy-play');
    const homeLink = document.getElementById('btn-wc-welcome-home');

    if (badgeEl) {
      badgeEl.textContent = char.subjectType === 'pet'
        ? '🐾 Official Village Pet!'
        : source === 'claimed'
          ? '👑 Character Claim Confirmed!'
          : '✨ You’re In the Village!';
    }
    if (headingEl) {
      headingEl.textContent = `🎄 Welcome to the village, ${firstName}!`;
    }
    if (leadEl) {
      leadEl.textContent = 'You’re officially part of the holiday village!';
    }
    if (missionEl) {
      missionEl.textContent =
        'Once everyone’s here, you’ll be ready to gather together for one big holiday picture with the whole crew.';
    }
    if (playEl) {
      playEl.textContent =
        'In the meantime, have some fun — explore the village, decorate the tree, play games, or throw a snowball at someone!';
    }
    if (homeLink) {
      const homeHref = latestWelcomeUrl || '';
      if (homeHref) {
        homeLink.href = homeHref;
        homeLink.style.display = 'inline-block';
      } else {
        homeLink.style.display = 'none';
      }
    }

    updateWelcomeCelebrationVisual(char);
    syncWelcomeSoundButton();

    modal.classList.remove('is-hidden');
    modal.scrollTop = 0;

    // Short festive opening instrumental excerpt of our signature family song (with arrival fallback)
    // Respects mute, active voice channels, and never restarts/clashes with already-playing music
    const soundAllowed = !isSoundPrefMuted() && window.HolidayAudio && !window.HolidayAudio.muted && !window.HolidayAudio.sfxMuted;
    if (soundAllowed && !window.HolidayAudio.isSantaLiveActive?.() && !window.HolidayAudio.isFeudActive?.()) {
      window.HolidayAudio.unlockAudio?.();
      if (typeof window.HolidayAudio.playWelcomeFlourish === 'function') {
        window.HolidayAudio.playWelcomeFlourish();
      } else {
        window.HolidayAudio.playArrival?.();
      }
    }
    return true;
  }

  function closeCharacterWelcomeCelebration() {
    stopWelcomeWaveLoop();
    window.HolidayAudio?.stopWelcomeFlourish?.();
    welcomeCelebrationCharId = null;
    document.getElementById('welcome-celebration-modal')?.classList.add('is-hidden');
  }

  function showStatus(elId, msg, isError = false) {
    const el = document.getElementById(elId);
    if (!el) return;
    if (!msg) {
      el.className = 'status-banner';
      el.textContent = '';
      return;
    }
    el.className = `status-banner is-show ${isError ? 'is-error' : 'is-ok'}`;
    el.textContent = msg;
  }

  function upsertChar(ch) {
    const idx = allCharacters.findIndex((c) => c.id === ch.id);
    if (idx >= 0) allCharacters[idx] = ch;
    else allCharacters.push(ch);
  }

  function getOutfitsFor(subjectType) {
    if (!catalog) return [];
    if (subjectType === 'pet') {
      const list = Array.isArray(catalog.petOutfits) ? catalog.petOutfits.slice() : [];
      // Put Natural Coat FIRST so pet owners see it right away!
      list.sort((a, b) => (a.id === 'pet-natural' ? -1 : b.id === 'pet-natural' ? 1 : 0));
      return list;
    }
    return catalog.outfits || [];
  }

  function getPropsFor(subjectType) {
    if (!catalog) return [];
    return subjectType === 'pet' ? catalog.petProps || [] : catalog.props || [];
  }

  function getOwnedCharacters() {
    return allCharacters.filter((c) => c && c.isOwner);
  }

  function notifyWsPresence() {
    try {
      if (joinWs && joinWs.readyState === WebSocket.OPEN) {
        joinWs.send(JSON.stringify({ type: 'presence:identify', charId: activeCharId || '' }));
      }
    } catch (_) {}
  }

  // =========================================================================
  // 3-Step Character Creation Stepper, Subject Switching & Duplicate Check
  // =========================================================================
  function setStudioStep(step, { scrollTop = true, fromBack = false } = {}) {
    const target = Math.max(1, Math.min(3, Number(step) || 1));
    const prev = studioStep;
    studioStep = target;

    for (let s = 1; s <= 3; s++) {
      document.getElementById(`studio-step-${s}`)?.classList.toggle('is-hidden', s !== studioStep);
    }
    document.querySelectorAll('#studio-stepper .studio-step-pill').forEach((btn) => {
      const n = Number(btn.dataset.studioStep || 1);
      btn.classList.toggle('is-active', n === studioStep);
      btn.classList.toggle('is-done', n < studioStep);
      btn.setAttribute('aria-selected', n === studioStep ? 'true' : 'false');
    });

    if (studioStep === 2) {
      renderStudioPickers();
    } else if (studioStep === 3) {
      renderStudioReviewCard();
      renderStudioSelectionSummary();
    } else {
      renderNameMatchCheck();
    }

    if (!fromBack && studioStep > prev) {
      const backTarget = prev;
      pushOverlay(`studio-step-${studioStep}`, () => {
        if (activeTab === 'studio' && studioStep > 1) {
          setStudioStep(backTarget, { fromBack: true, scrollTop: true });
        }
      });
    } else if (!fromBack && studioStep === 1) {
      removeOverlay('studio-step-2');
      removeOverlay('studio-step-3');
    }

    if (scrollTop) {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
      } catch (_) {}
      focusActiveTabHeading('studio');
    }
  }

  function renderNameMatchCheck() {
    const box = document.getElementById('studio-name-match-box');
    const bar = document.getElementById('studio-already-here-bar');
    if (bar) {
      bar.style.display = allCharacters.length > 0 ? '' : 'none';
    }
    if (!box) return;
    const typed = (document.getElementById('kid-name')?.value || '').trim().toLowerCase();
    if (typed.length < 2 || !allCharacters.length) {
      box.classList.add('is-hidden');
      box.innerHTML = '';
      return;
    }
    const match = allCharacters.find((c) => {
      const n = String(c.name || '').trim().toLowerCase();
      return n === typed || (typed.length >= 3 && (n.startsWith(typed) || typed.startsWith(n)));
    });
    if (!match) {
      box.classList.add('is-hidden');
      box.innerHTML = '';
      return;
    }
    const img = (match.frames && match.frames.idle) || match.heroUrl || '';
    const actionLabel = match.isOwner
      ? '🎮 Play as ' + match.name
      : match.isClaimed
        ? '📱 Reconnect ' + match.name
        : '🙋 Claim ' + match.name;
    box.innerHTML = `
      ${img ? `<img src="${escHtml(img)}" alt="${escHtml(match.name)}" />` : ''}
      <div class="studio-name-match-copy">
        <strong>${escHtml(match.name)} is already in our village!</strong><br/>
        <span>Want to use or claim this miniature instead of making a duplicate?</span>
      </div>
      <button type="button" class="btn-festive btn-pine" id="btn-studio-name-match-go" style="padding:6px 10px;font-size:11.8px;white-space:nowrap">${escHtml(actionLabel)}</button>
    `;
    box.classList.remove('is-hidden');
    box.querySelector('#btn-studio-name-match-go')?.addEventListener('click', () => {
      if (match.isOwner) {
        activeCharId = match.id;
        switchTab('play');
      } else {
        openClaimModal(match);
      }
    });
  }

  function setWhoMode(who) {
    const mode = who === 'pet' ? 'pet' : who === 'family' ? 'family' : 'me';
    draft.whoMode = mode;
    setSubjectType(mode === 'pet' ? 'pet' : 'person', { preserveWhoMode: true });
  }

  function setSubjectType(type, { preserveWhoMode = false } = {}) {
    draft.subjectType = type === 'pet' ? 'pet' : 'person';
    if (!preserveWhoMode) {
      draft.whoMode = draft.subjectType === 'pet' ? 'pet' : draft.whoMode === 'family' ? 'family' : 'me';
    }
    document.getElementById('btn-type-person')?.classList.toggle('is-selected', draft.whoMode === 'me');
    document.getElementById('btn-who-family')?.classList.toggle('is-selected', draft.whoMode === 'family');
    document.getElementById('btn-type-pet')?.classList.toggle('is-selected', draft.whoMode === 'pet');

    const personHeightWrap = document.getElementById('studio-person-height-wrap');
    const petSizeWrap = document.getElementById('studio-pet-size-wrap');
    const heightTitle = document.getElementById('height-step-title');
    const heightCopy = document.getElementById('height-helper-copy');
    const photoGuideImg = document.getElementById('studio-photo-guide-img');
    const photoGuideTitle = document.getElementById('studio-photo-guide-title');
    const photoGuideList = document.getElementById('studio-photo-guide-list');
    const step2WhoLbl = document.getElementById('studio-step2-who-label');
    const step2SwapBtn = document.getElementById('btn-studio-step2-swap');

    if (draft.subjectType === 'pet') {
      if (!draft.petOutfitId) draft.petOutfitId = 'pet-natural';
      if (!draft.petPropId) draft.petPropId = 'auto';
      camFacing = 'environment';
      if (document.getElementById('label-kid-name')) {
        document.getElementById('label-kid-name').innerHTML = 'Your dog or pet’s name <small>Shown on their village ribbon</small>';
      }
      if (document.getElementById('kid-name')) {
        document.getElementById('kid-name').placeholder = 'e.g. Barnaby, Maple, Biscuit, Pippin...';
      }
      if (document.getElementById('kid-notes')) {
        document.getElementById('kid-notes').placeholder = 'e.g. floppy golden ears, white paws, curly tail...';
      }
      if (document.getElementById('studio-voice-prompt')) {
        document.getElementById('studio-voice-prompt').textContent = '🐾 Hold your phone near your pup for a happy bark (or record a fun dog line later)!';
      }
      if (document.getElementById('btn-dog-squeak')) {
        document.getElementById('btn-dog-squeak').style.display = 'inline-flex';
      }
      if (photoGuideImg) photoGuideImg.src = '/assets/studio-previews/style-mix-pet.jpg';
      if (photoGuideTitle) photoGuideTitle.textContent = '🐾 What makes a great pet photo?';
      if (photoGuideList) {
        photoGuideList.innerHTML =
          '<li>Face, ears &amp; coat markings clearly visible</li>' +
          '<li>Bright, natural light so fur colors shine</li>' +
          '<li>Sitting or standing front-facing works best!</li>';
      }
      if (step2WhoLbl) step2WhoLbl.innerHTML = '🐾 Browsing <strong>Pet</strong> styles &amp; outfits';
      if (step2SwapBtn) step2SwapBtn.textContent = '🧑 Switch to Person Looks';
      document.getElementById('camera-stage')?.classList.add('is-pet-guide');
      personHeightWrap?.classList.add('is-hidden');
      petSizeWrap?.classList.remove('is-hidden');
      if (heightTitle) heightTitle.textContent = '🐾 Optional: About how big is your pet?';
      if (heightCopy) heightCopy.textContent = 'Keeps tiny pups, Labs, and big dogs realistically scaled next to everyone!';
    } else {
      if (!draft.personOutfitId) draft.personOutfitId = 'ugly-sweater';
      if (!draft.personPropId) draft.personPropId = 'auto';
      camFacing = 'user';
      if (document.getElementById('label-kid-name')) {
        document.getElementById('label-kid-name').innerHTML =
          draft.whoMode === 'family'
            ? 'Guest’s first name or nickname <small>Shown on their village ribbon</small>'
            : 'Your first name or nickname <small>Shown on your village ribbon</small>';
      }
      if (document.getElementById('kid-name')) {
        document.getElementById('kid-name').placeholder = 'e.g. Clara, Mateo, Grandma, Sam...';
      }
      if (document.getElementById('kid-notes')) {
        document.getElementById('kid-notes').placeholder = 'e.g. curly hair, wearing glasses, warm smile...';
      }
      const vp = catalog?.voicePrompts?.[Math.floor(Math.random() * 4)] || '“Happy Holidays from our village to yours!”';
      if (document.getElementById('studio-voice-prompt')) {
        document.getElementById('studio-voice-prompt').textContent = vp;
      }
      if (document.getElementById('btn-dog-squeak')) {
        document.getElementById('btn-dog-squeak').style.display = 'none';
      }
      if (photoGuideImg) photoGuideImg.src = '/assets/studio-previews/style-mix-person.jpg';
      if (photoGuideTitle) photoGuideTitle.textContent = '💡 What makes a great photo?';
      if (photoGuideList) {
        photoGuideList.innerHTML =
          '<li>Face looking forward with a natural smile</li>' +
          '<li>Good, even light (no dark shadows over the face)</li>' +
          '<li>Just 1 clear camera-roll photo works wonderfully!</li>';
      }
      if (step2WhoLbl) step2WhoLbl.innerHTML = '🧑 Browsing <strong>Person</strong> styles &amp; outfits';
      if (step2SwapBtn) step2SwapBtn.textContent = '🐾 Switch to Pet Looks';
      document.getElementById('camera-stage')?.classList.remove('is-pet-guide');
      personHeightWrap?.classList.remove('is-hidden');
      petSizeWrap?.classList.add('is-hidden');
      if (heightTitle) heightTitle.textContent = '📏 Optional: About how tall?';
      if (heightCopy) heightCopy.textContent = 'Kept private — just helps scale kids, tall relatives, and pets naturally beside each other!';
    }
    updateCameraCoach();
    renderStudioPickers();
    renderStudioReviewCard();
  }

  function showCharGallery(open, { fromBack = false } = {}) {
    const wasOpen = galleryOpen;
    galleryOpen = Boolean(open);
    const galleryEl = document.getElementById('play-character-gallery');
    const ctrlEl = document.getElementById('play-active-controller');
    const closeBtn = document.getElementById('btn-gallery-close');
    if (galleryEl) galleryEl.classList.toggle('is-hidden', !galleryOpen);
    if (ctrlEl) ctrlEl.classList.toggle('is-hidden', galleryOpen);
    if (closeBtn) closeBtn.classList.toggle('is-hidden', !activeCharId);
    if (galleryOpen) {
      renderCharacterGallery();
      if (!wasOpen && activeCharId) {
        pushOverlay('char-gallery', () => {
          if (galleryOpen && activeCharId) showCharGallery(false, { fromBack: true });
        });
      }
    } else if (!fromBack) {
      removeOverlay('char-gallery');
    }
  }

  function focusActiveTabHeading(tab) {
    const applyFocus = () => {
      let target = null;
      if (tab === 'studio') target = document.getElementById('studio-view-heading');
      else if (tab === 'play') {
        const galleryEl = document.getElementById('play-character-gallery');
        const galleryShowing = Boolean(galleryEl && !galleryEl.classList.contains('is-hidden'));
        target = galleryShowing
          ? document.getElementById('char-gallery-title')
          : document.getElementById('play-view-heading') || document.getElementById('char-gallery-title');
      } else if (tab === 'cards') target = document.getElementById('cards-view-heading');
      else if (tab === 'world') target = document.getElementById('world-view-heading');
      else if (tab === 'feud') {
        target =
          document.getElementById('fp-feud-heading') ||
          document.querySelector('#feud-phone-root h2, #feud-phone-root .feud-phone-top strong');
      }
      if (target) {
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        try {
          target.focus({ preventScroll: true });
        } catch (_) {}
      }
    };
    applyFocus();
    setTimeout(applyFocus, 0);
  }

  function switchTab(tab, opts = {}) {
    activeTab = tab;
    stopGuidedCamera();
    document.body.classList.toggle('feud-tab-active', tab === 'feud');
    document.getElementById('view-studio')?.classList.toggle('is-hidden', tab !== 'studio');
    document.getElementById('view-play')?.classList.toggle('is-hidden', tab !== 'play');
    document.getElementById('view-cards')?.classList.toggle('is-hidden', tab !== 'cards');
    document.getElementById('view-world')?.classList.toggle('is-hidden', tab !== 'world');
    document.getElementById('view-feud')?.classList.toggle('is-hidden', tab !== 'feud');

    document.querySelectorAll('.pocket-tab').forEach((btn) =>
      btn.classList.toggle('is-active', btn.dataset.tab === tab)
    );

    if (tab === 'cards') {
      if (window._renderJoinFamilyChips) window._renderJoinFamilyChips();
      populateCardLocationOptions();
    }

    if (tab === 'world') {
      renderFamilyHereNowCard();
      renderMobileDestinations();
      renderSharedSpotStatus();
      renderRecentRooms();
      renderPhoneFamilyMusic();
    }

    if (window.FamilyHelp) {
      window.FamilyHelp.setScreen(tab === 'world' ? 'map' : tab);
    }
    if (typeof sendPresenceLocation === 'function') {
      sendPresenceLocation({ activity: tab === 'feud' ? 'feud' : tab === 'world' ? 'village' : tab });
    }

    if (tab === 'studio') {
      renderStudioSelectionSummary();
    }

    if (tab === 'play') {
      if (opts.openGallery) {
        showCharGallery(true);
      } else {
        const owned = getOwnedCharacters();
        const ch =
          allCharacters.find((c) => c.id === activeCharId) ||
          (owned.length ? owned[owned.length - 1] : null) ||
          (!latestFamilyGateEnabled
            ? myKidIds.map((id) => allCharacters.find((c) => c.id === id)).filter(Boolean).pop()
            : null);
        if (ch) {
          activeCharId = ch.id;
          showCharGallery(false);
          renderPlayView(ch);
          notifyWsPresence();
          if (opts.focusSnowball) {
            setTimeout(() => {
              document.getElementById('play-snowball-card')?.scrollIntoView({
                behavior: prefersReducedMotion() ? 'auto' : 'smooth',
                block: 'center',
              });
            }, 90);
          }
        } else {
          // Never silently default an unclaimed visitor to another person's character;
          // show the visual Character Gallery so they can pick or claim themselves.
          showCharGallery(true);
        }
      }
    }

    if (window.HolidayFeudPhone) window.HolidayFeudPhone.render();
    renderKidSwitcher();

    // Always start newly selected tabs cleanly at the top heading and move focus there (preserving draft!)
    if (!opts.preserveScroll && !opts.focusSnowball) {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
      } catch (_) {}
      focusActiveTabHeading(tab);
    }
  }

  function renderKidSwitcher() {
    const el = document.getElementById('kid-switcher');
    if (!el) return;
    const ownedIds = new Set(getOwnedCharacters().map((c) => c.id));
    const quickList = [];
    for (const c of allCharacters) {
      if (ownedIds.has(c.id) || c.id === activeCharId) quickList.push(c);
    }

    el.innerHTML = '';
    if (!allCharacters.length) return;

    for (const k of quickList) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `kid-chip${activeTab === 'play' && !galleryOpen && activeCharId === k.id ? ' is-active' : ''}`;
      const badge = k.isOwner ? '👑 ' : k.subjectType === 'pet' ? '🐾 ' : '🎄 ';
      chip.textContent = `${badge}${k.name}`;
      chip.onclick = () => {
        activeCharId = k.id;
        aiVoiceTouched = false;
        switchTab('play');
      };
      el.appendChild(chip);
    }

    const findChip = document.createElement('button');
    findChip.type = 'button';
    findChip.className = `kid-chip${activeTab === 'play' && galleryOpen ? ' is-active' : ''}`;
    findChip.textContent = quickList.length ? '🎭 Switch / Find' : '🎭 Find My Character';
    findChip.onclick = () => switchTab('play', { openGallery: true });
    el.appendChild(findChip);

    const addChip = document.createElement('button');
    addChip.type = 'button';
    addChip.className = `kid-chip${activeTab === 'studio' ? ' is-active' : ''}`;
    addChip.textContent = '➕ New';
    addChip.onclick = () => switchTab('studio');
    el.appendChild(addChip);
  }

  // =========================================================================
  // Guided Live Camera Booth + Room Lighting Quality Coach!
  // =========================================================================
  function updateCameraCoach() {
    const coach = document.getElementById('camera-coach');
    const count = draft.photoItems.length;
    if (draft.subjectType === 'pet') {
      coach.textContent =
        count === 0
          ? '🐾 Shot 1/2: Tap 🔔 Squeak! & get your pup looking right at the lens!'
          : '🐾 Shot 2/2 (Bonus!): Snap a full-body shot showing their coat & ears — or tap Done!';
    } else {
      coach.textContent =
        count === 0
          ? '😄 Shot 1/2: Center your face inside the golden oval & give a BIG smile!'
          : '✨ Shot 2/2 (Bonus!): Slight head turn for uncanny likeness — or tap Done!';
    }
  }

  async function openGuidedCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      document.getElementById('input-photo').click();
      return;
    }
    try {
      stopGuidedCamera();
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: camFacing, width: { ideal: 960 }, height: { ideal: 1200 } },
        audio: false,
      });
      const vid = document.getElementById('camera-live-video');
      vid.srcObject = camStream;
      const stage = document.getElementById('camera-stage');
      stage.classList.toggle('is-mirrored', camFacing === 'user');
      stage.classList.toggle('is-pet-guide', draft.subjectType === 'pet');
      document.getElementById('guided-camera-box').classList.remove('is-hidden');
      updateCameraCoach();
    } catch (_) {
      stopGuidedCamera();
      showStatus('studio-status', 'Camera permission denied — pick any photo from your Photo Library instead!', false);
      document.getElementById('input-photo').click();
    }
  }

  function stopGuidedCamera() {
    if (camStream) {
      camStream.getTracks().forEach((t) => t.stop());
      camStream = null;
    }
    document.getElementById('guided-camera-box').classList.add('is-hidden');
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopGuidedCamera();
  });
  window.addEventListener('pagehide', stopGuidedCamera);

  function analyzeImageBrightness(canvas) {
    try {
      const ctx = canvas.getContext('2d');
      const data = ctx.getImageData(
        Math.floor(canvas.width * 0.25),
        Math.floor(canvas.height * 0.2),
        Math.floor(canvas.width * 0.5),
        Math.floor(canvas.height * 0.5)
      ).data;
      let sum = 0;
      let samples = 0;
      for (let i = 0; i < data.length; i += 16) {
        sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        samples++;
      }
      const avg = sum / Math.max(1, samples);
      const tip = document.getElementById('light-tip');
      if (avg < 68) {
        tip.className = 'light-tip is-warn';
        tip.innerHTML = '💡 <strong>Heads up — looks a little dim!</strong> Step closer to a lamp or pick a bright camera-roll photo for the sharpest likeness (or continue as-is!).';
      } else {
        tip.className = 'light-tip is-good';
        tip.innerHTML = '✨ <strong>Awesome lighting!</strong> Nano Banana 3 is going to nail this likeness!';
      }
    } catch (_) {}
  }

  function snapGuidedPhoto() {
    if (!camStream || draft.photoItems.length >= 3) return;
    const btn = document.getElementById('btn-snap-guided');
    const cd = document.getElementById('camera-countdown');
    const vid = document.getElementById('camera-live-video');
    btn.disabled = true;

    let n = 3;
    cd.textContent = String(n);
    const t = setInterval(() => {
      n--;
      if (n > 0) {
        cd.textContent = String(n);
      } else {
        clearInterval(t);
        cd.textContent = '📸';
        const c = document.createElement('canvas');
        c.width = vid.videoWidth || 720;
        c.height = vid.videoHeight || 900;
        const g = c.getContext('2d');
        if (camFacing === 'user') {
          g.translate(c.width, 0);
          g.scale(-1, 1);
        }
        g.drawImage(vid, 0, 0, c.width, c.height);
        analyzeImageBrightness(c);

        c.toBlob((blob) => {
          if (blob) {
            const file = new File([blob], `guided-${Date.now()}.jpg`, { type: 'image/jpeg' });
            draft.photoItems.push({ file, url: URL.createObjectURL(blob) });
            renderPhotoThumbs();
            updateCameraCoach();
            if (draft.photoItems.length >= 2) stopGuidedCamera();
          }
          setTimeout(() => {
            cd.textContent = '';
            btn.disabled = false;
          }, 350);
        }, 'image/jpeg', 0.92);
      }
    }, 650);
  }

  // =========================================================================
  // Guided 5-Second Voice / Dog Bark Recorder (Studio + Remote!)
  // =========================================================================
  async function toggleStudioVoiceRecord() {
    const btn = document.getElementById('btn-studio-voice');
    const fill = document.getElementById('studio-voice-fill');
    if (activeStudioRec) {
      activeStudioRec.stop();
      return;
    }

    try {
      window.HolidayAudio?.stopMusic?.();
      btn.textContent = '⏹️ Recording... Tap to Stop (5s)';
      activeStudioRec = await window.HolidayVoiceRecorder.recordVoice({
        maxSeconds: 5.8,
        onTick: (elapsed, max) => {
          btn.textContent = `🔴 Recording ${elapsed.toFixed(1)}s / ${Math.round(max)}s (Tap to Stop)`;
        },
        onLevel: (lvl) => {
          fill.style.width = `${Math.round(lvl * 100)}%`;
        },
      });
      const wavBlob = await activeStudioRec.done;
      activeStudioRec = null;
      fill.style.width = '0%';
      btn.textContent = '🎤 Re-Record 5-Sec Greeting';

      if (draft.voicePreviewUrl) URL.revokeObjectURL(draft.voicePreviewUrl);
      draft.voiceBlob = wavBlob;
      draft.voicePreviewUrl = URL.createObjectURL(wavBlob);

      const audioEl = document.getElementById('studio-voice-audio');
      audioEl.src = draft.voicePreviewUrl;
      audioEl.style.display = 'block';
      document.getElementById('btn-studio-voice-clear').style.display = 'inline-flex';
    } catch (err) {
      activeStudioRec = null;
      btn.textContent = '🎤 Record 5-Sec Greeting';
      showStatus('studio-status', err.message, true);
    }
  }

  async function togglePlayVoiceTalk() {
    if (!activeCharId) return;
    const btn = document.getElementById('btn-play-record-talk');
    const fill = document.getElementById('play-voice-fill');
    if (activePlayRec) {
      activePlayRec.stop();
      return;
    }

    try {
      window.HolidayAudio?.stopMusic?.();
      activePlayRec = await window.HolidayVoiceRecorder.recordVoice({
        maxSeconds: 5.8,
        onTick: (elapsed, max) => {
          btn.textContent = `🔴 Recording ${elapsed.toFixed(1)}s / ${Math.round(max)}s (Tap to Send!)`;
        },
        onLevel: (lvl) => {
          fill.style.width = `${Math.round(lvl * 100)}%`;
        },
      });
      const wavBlob = await activePlayRec.done;
      activePlayRec = null;
      fill.style.width = '0%';
      btn.disabled = true;
      btn.textContent = '✨ Lip-syncing your clay character (~11s)...';
      showStatus('play-status', '🎤 Animating your Rankin/Bass character to your real voice — watch the Big TV!', false);

      const form = new FormData();
      form.append('village', villageSlug);
      form.append('audio', wavBlob, 'greeting.wav');

      const res = await fetch(`/api/characters/${encodeURIComponent(activeCharId)}/talking-video?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: authHeaders({}, { idempotencyPrefix: 'talk' }),
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Talking video failed');
      upsertChar(data.character);
      renderPlayView(data.character);
      showStatus('play-status', '🎬 PREMIERING NOW on the Big TV! Check out your talking claymation clip!', false);
    } catch (err) {
      activePlayRec = null;
      showStatus('play-status', err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = '🎤 Record Voice & Premiere on TV (~11s)!';
    }
  }

  // =========================================================================
  // Studio Pickers (Height, Pet Size, Outfits, Styles, Props) & Card Locations
  // =========================================================================
  function getHeightPresets() {
    if (Array.isArray(catalog?.heightPresets) && catalog.heightPresets.length) return catalog.heightPresets;
    return [
      { id: 'skip', label: 'Skip / Typical Adult', sub: 'Default scale', inches: null },
      { id: 'toddler', label: 'Toddler', sub: '~3 ft (90 cm)', inches: 36 },
      { id: 'child', label: 'Young Child', sub: '~4 ft (122 cm)', inches: 48 },
      { id: 'older-kid', label: 'Older Kid / Pre-Teen', sub: '~4\'10" (147 cm)', inches: 58 },
      { id: 'short-adult', label: 'Shorter Adult', sub: '~5\'2" (157 cm)', inches: 62 },
      { id: 'avg-adult', label: 'Average Adult', sub: '~5\'8" (173 cm)', inches: 68 },
      { id: 'tall-adult', label: 'Tall Adult', sub: '~6\'2" (188 cm)', inches: 74 },
    ];
  }

  function getPetSizePresets() {
    if (Array.isArray(catalog?.petSizes) && catalog.petSizes.length) return catalog.petSizes;
    return [
      { id: 'tiny', label: 'Tiny Pet', sub: 'Chihuahua / Cat' },
      { id: 'small', label: 'Small Dog', sub: 'Beagle / Terrier' },
      { id: 'medium', label: 'Medium Dog', sub: 'Aussie / Spaniel' },
      { id: 'large', label: 'Large Dog', sub: 'Lab / Retriever' },
      { id: 'xlarge', label: 'Extra Large Dog', sub: 'Great Dane / Bernese' },
    ];
  }

  function renderHeightPickers() {
    const presetGrid = document.getElementById('studio-height-presets');
    const ftinRow = document.getElementById('studio-height-ftin');
    const cmWrap = document.getElementById('studio-height-cm-wrap');

    document.querySelectorAll('.height-mode-btn').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.hmode === draft.heightMode);
    });
    if (presetGrid) presetGrid.classList.toggle('is-hidden', draft.heightMode !== 'preset');
    if (ftinRow) ftinRow.classList.toggle('is-hidden', draft.heightMode !== 'ftin');
    if (cmWrap) cmWrap.classList.toggle('is-hidden', draft.heightMode !== 'cm');

    if (presetGrid) {
      presetGrid.innerHTML = '';
      for (const p of getHeightPresets()) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `height-preset-pill${draft.heightPreset === p.id ? ' is-selected' : ''}`;
        b.innerHTML = `${escHtml(p.label)}${p.sub ? `<small>${escHtml(p.sub)}</small>` : ''}`;
        b.onclick = () => {
          draft.heightPreset = p.id;
          renderHeightPickers();
        };
        presetGrid.appendChild(b);
      }
    }

    const petGrid = document.getElementById('studio-pet-sizes');
    if (petGrid) {
      petGrid.innerHTML = '';
      for (const p of getPetSizePresets()) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `height-preset-pill${draft.petSize === p.id ? ' is-selected' : ''}`;
        b.innerHTML = `${escHtml(p.label)}${p.sub ? `<small>${escHtml(p.sub)}</small>` : ''}`;
        b.onclick = () => {
          draft.petSize = p.id;
          renderHeightPickers();
        };
        petGrid.appendChild(b);
      }
    }
  }

  function buildDraftHeightPayload() {
    if (draft.subjectType === 'pet') {
      return { mode: 'pet', petSize: draft.petSize || 'medium' };
    }
    if (draft.heightMode === 'ftin') {
      const ft = Number(document.getElementById('studio-height-ft')?.value || 5);
      const inc = Number(document.getElementById('studio-height-in')?.value || 8);
      return { mode: 'imperial', feet: ft, inches: inc };
    }
    if (draft.heightMode === 'cm') {
      const cm = Number(document.getElementById('studio-height-cm')?.value || 0);
      if (cm >= 70 && cm <= 220) return { mode: 'metric', cm };
      return { mode: 'skip' };
    }
    if (!draft.heightPreset || draft.heightPreset === 'skip') {
      return { mode: 'skip' };
    }
    return { mode: 'preset', preset: draft.heightPreset };
  }

  function getAllCardLocations() {
    const locs = [];
    const dists = Array.isArray(catalog?.districts) ? catalog.districts : [];
    for (const d of dists) {
      locs.push({
        value: String(d.index),
        label: `${d.emoji || '🎄'} ${d.name}`,
        img: d.image || d.imageUrl || d.bgUrl || '/assets/scenes/village.jpg',
        isInterior: false,
        districtIndex: d.index,
        interiorId: null,
        shortName: d.shortName || d.name,
      });
      const seenInteriors = new Set();
      const interiors = Array.isArray(d.interiors) ? d.interiors : [];
      for (const room of interiors) {
        if (!room || !room.id || seenInteriors.has(room.id)) continue;
        seenInteriors.add(room.id);
        locs.push({
          value: `interior:${room.id}`,
          label: `↳ ${room.emoji || '🚪'} ${room.name || room.id}`,
          img: room.image || d.image || '/assets/scenes/interior.jpg',
          isInterior: true,
          districtIndex: d.index,
          interiorId: room.id,
          shortName: room.name || room.id,
        });
      }
      if (Array.isArray(d.cardEras) && d.cardEras.length) {
        for (const era of d.cardEras) {
          locs.push({
            value: era.id,
            label: era.label,
            img: era.image || d.image || '/assets/scenes/village.jpg',
            isInterior: false,
            districtIndex: d.index,
            interiorId: null,
            shortName: era.label,
          });
        }
      }
      if (Array.isArray(d.doors)) {
        for (const door of d.doors) {
          const rid = door && (door.interiorId || door.id);
          if (!rid || seenInteriors.has(rid)) continue;
          seenInteriors.add(rid);
          locs.push({
            value: `interior:${rid}`,
            label: `↳ ${door.emoji || '🚪'} ${door.title || door.label || rid}`,
            img: door.interiorImage || d.image || '/assets/scenes/interior.jpg',
            isInterior: true,
            districtIndex: d.index,
            interiorId: rid,
            shortName: door.title || door.label || rid,
          });
        }
      }
    }
    if (!locs.some((l) => l.value === 'interior' || l.value === 'interior:cozy-hearth')) {
      locs.push({
        value: 'interior',
        label: '🔥 Cozy Fireside Hearth',
        img: '/assets/scenes/interior.jpg',
        isInterior: true,
        districtIndex: 0,
        interiorId: 'cozy-hearth',
        shortName: 'Cozy Hearth',
      });
    }
    return locs;
  }

  function populateCardLocationOptions() {
    const famLoc = document.getElementById('join-fam-loc');
    if (!famLoc || !catalog) return;
    const prevVal = famLoc.value;
    const locs = getAllCardLocations();
    famLoc.innerHTML = '';
    for (const loc of locs) {
      const opt = document.createElement('option');
      opt.value = loc.value;
      opt.textContent = loc.label;
      famLoc.appendChild(opt);
    }
    if (prevVal && [...famLoc.options].some((o) => o.value === prevVal)) {
      famLoc.value = prevVal;
    }
  }

  // Cleared local sample thumbnails (100% populated — zero "Preview Pending" placeholders!)
  const CLEARED_OUTFIT_SAMPLES = {
    'ugly-sweater': {
      img: '/assets/outfits/ugly-sweater.png',
      styleId: 'mix',
      desc: 'Cozy knitted reindeer holiday sweater, dark jeans & festive sneakers.',
    },
    'keep-original': {
      img: '/assets/studio-previews/outfit-keep-original.jpg',
      styleId: 'mix',
      isKeepOriginal: true,
      desc: 'Keeps the exact everyday clothes & colors from your uploaded photo, tailored in handcrafted miniature fabric.',
    },
    'fancy-tux': {
      img: '/assets/outfits/fancy-tux.png',
      styleId: 'mix',
      desc: 'Emerald green velvet jacket, crimson trim, gold bow tie & dress shoes.',
    },
    'fancy-gown': {
      img: '/assets/outfits/fancy-gown.png',
      styleId: 'mix',
      desc: 'Floor-length cranberry holiday velvet gown with warm gold trim.',
    },
    elf: {
      img: '/assets/outfits/elf.png',
      styleId: 'mix',
      desc: 'Classic North Pole forest-green wool felt tunic, jingle bells & elf boots.',
    },
    gingerbread: {
      img: '/assets/outfits/gingerbread.png',
      styleId: 'mix',
      desc: 'Festive gingerbread baker apron, cozy knit sweater & frosting details.',
    },
    'cozy-pjs': {
      img: '/assets/outfits/cozy-pjs.png',
      styleId: 'mix',
      desc: 'Warm plaid holiday pajamas, fuzzy slippers & hot-cocoa comfort.',
    },
    snowman: {
      img: '/assets/outfits/snowman.png',
      styleId: 'mix',
      desc: 'Playful Frosty snowman winter scarf, mittens & snowy village charm.',
    },
    'nashville-cowboy': {
      img: '/assets/outfits/nashville-cowboy.png',
      styleId: 'mix',
      desc: 'Festive winter western shirt, fringe vest, boots, guitar & holiday cowboy hat.',
    },
    'opry-star': {
      img: '/assets/outfits/opry-star.png',
      styleId: 'mix',
      desc: 'Sparkling Opry rhinestone country-star holiday stage jacket & boots.',
    },
    'pet-natural': {
      img: '/assets/studio-previews/pet-outfit-pet-natural.jpg',
      styleId: 'mix',
      desc: 'Natural coat with zero clothing — sculpted wool fibers matching their real markings.',
    },
    'pet-ugly-sweater': {
      img: '/assets/studio-previews/pet-outfit-pet-ugly-sweater.jpg',
      styleId: 'mix',
      desc: 'Chunky knitted red-and-green holiday sweater with pompoms & cozy collar scarf.',
    },
    'pet-nashville': {
      img: '/assets/studio-previews/pet-outfit-pet-nashville.jpg',
      styleId: 'mix',
      desc: 'Festive holly paisley bandana, mini felt cowboy hat & jingle-bell collar.',
    },
    'pet-rudolph': {
      img: '/assets/studio-previews/pet-outfit-pet-rudolph.jpg',
      styleId: 'mix',
      desc: 'Soft plush reindeer antlers with jingle bells, rosy nose & knitted holiday scarf.',
    },
    'pet-santa': {
      img: '/assets/studio-previews/pet-outfit-pet-santa.jpg',
      styleId: 'mix',
      desc: 'Crimson velvet Santa Claus pet coat with fluffy white trim & mini Santa hat.',
    },
    'pet-fancy': {
      img: '/assets/studio-previews/pet-outfit-pet-fancy.jpg',
      styleId: 'mix',
      desc: 'Emerald green velvet waistcoat with shimmering gold gala bow tie & holly pin.',
    },
    'pet-elf': {
      img: '/assets/studio-previews/pet-outfit-pet-elf.jpg',
      styleId: 'mix',
      desc: 'North Pole forest-green felt vest with jingle-bell collar & jaunty elf cap.',
    },
    'pet-gingerbread': {
      img: '/assets/studio-previews/pet-outfit-pet-gingerbread.jpg',
      styleId: 'mix',
      desc: 'Warm cinnamon gingerbread felt sweater with piped white icing & gumdrop buttons.',
    },
  };

  const CLEARED_STYLE_SAMPLES = {
    mix: {
      personImg: '/assets/studio-previews/style-mix-person.jpg',
      petImg: '/assets/studio-previews/style-mix-pet.jpg',
      shortDesc: 'Classic 1964 Rankin/Bass stop-motion felt blended with 1969 storybook warmth.',
    },
    'pixar-3d': {
      personImg: '/assets/studio-previews/style-pixar-3d-person.jpg',
      petImg: '/assets/studio-previews/style-pixar-3d-pet.jpg',
      shortDesc: 'Modern 3D animated holiday feature-film character with luminous rim lighting.',
    },
    'plush-toy': {
      personImg: '/assets/studio-previews/style-plush-toy-person.jpg',
      petImg: '/assets/studio-previews/style-plush-toy-pet.jpg',
      shortDesc: 'Soft stitched felt & yarn handmade cozy holiday plushie with button warmth.',
    },
    'ghibli-storybook': {
      personImg: '/assets/studio-previews/style-ghibli-storybook-person.jpg',
      petImg: '/assets/studio-previews/style-ghibli-storybook-pet.jpg',
      shortDesc: 'Hand-inked watercolor & gouache storybook winter illustration.',
    },
    rudolph: {
      personImg: '/assets/studio-previews/style-rudolph-person.jpg',
      petImg: '/assets/studio-previews/style-rudolph-pet.jpg',
      shortDesc: 'Authentic 1964 stop-motion clay & wool-felt television special figurine.',
    },
    frosty: {
      personImg: '/assets/studio-previews/style-frosty-person.jpg',
      petImg: '/assets/studio-previews/style-frosty-pet.jpg',
      shortDesc: 'Nostalgic 1969 hand-painted cel-animation holiday cartoon style.',
    },
  };

  let lookLightboxItem = null;
  let lookLightboxTriggerEl = null;

  function getActiveStyleObj() {
    const list = catalog?.styles || [];
    return list.find((s) => s.id === draft.styleId) || list[0] || { id: 'mix', name: 'Storybook Classic', emoji: '✨', desc: '' };
  }

  function getActiveOutfitObj() {
    const list = getOutfitsFor(draft.subjectType);
    return list.find((o) => o.id === draft.outfitId) || list[0] || { id: 'ugly-sweater', name: 'Holiday Look', emoji: '🎄', badge: '' };
  }

  function getOutfitPreviewInfo(outfitObj, styleObj) {
    const sample = CLEARED_OUTFIT_SAMPLES[outfitObj.id] || { img: null, styleId: null, desc: outfitObj.badge || '' };
    const hasImg = Boolean(sample.img);
    const exactStyleMatch = hasImg && sample.styleId === styleObj.id;
    let badge = 'Sample';
    let caveat = 'Sample reference only — your finished miniature will be sculpted from your own photo.';
    if (sample.isKeepOriginal) {
      badge = 'Sample • Your Own Clothes';
      caveat = `Example of everyday clothes in ${styleObj.name} — your figure will keep the exact outfit seen in your uploaded photo.`;
    } else if (hasImg && exactStyleMatch) {
      badge = `Sample • ${styleObj.name}`;
      caveat = `Sample ${outfitObj.name} preview. Your finished miniature will match your own photo.`;
    } else if (hasImg && !exactStyleMatch) {
      badge = 'Sample Outfit Ref';
      caveat = `Outfit silhouette sample — your figure will be sculpted in ${styleObj.name} from your own photo.`;
    }
    return {
      img: sample.img,
      desc: sample.desc || outfitObj.badge || 'Festive Christmas look.',
      badge,
      caveat,
      exactStyleMatch,
      isFeatured: Boolean(styleObj?.featured),
    };
  }

  function getStylePreviewInfo(styleObj, subjectType) {
    const sample = CLEARED_STYLE_SAMPLES[styleObj.id] || { personImg: null, petImg: null, shortDesc: styleObj.desc || '' };
    const img = subjectType === 'pet' ? sample.petImg : sample.personImg;
    return {
      img,
      desc: sample.shortDesc || styleObj.desc || '',
      badge: 'Sample',
      caveat: `Sample ${subjectType === 'pet' ? 'pet' : 'person'} example in ${styleObj.name}. Your miniature will match your own photo.`,
    };
  }

  function openLookLightbox(item, triggerEl = null) {
    const modal = document.getElementById('look-lightbox-modal');
    if (!modal || !item) return;
    lookLightboxItem = item;
    lookLightboxTriggerEl = triggerEl || document.activeElement;

    const badgeEl = document.getElementById('look-lightbox-badge');
    const stageEl = document.getElementById('look-lightbox-stage');
    const titleEl = document.getElementById('look-lightbox-title');
    const descEl = document.getElementById('look-lightbox-desc');
    const discEl = document.getElementById('look-lightbox-disclaimer');
    const selectBtn = document.getElementById('btn-look-lightbox-select');

    if (badgeEl) badgeEl.textContent = item.badge || 'Sample';
    if (titleEl) titleEl.textContent = `${item.emoji || '✨'} ${item.title || 'Sample Look'}`;
    if (descEl) descEl.textContent = item.desc || '';
    if (discEl) discEl.textContent = item.caveat || 'Sample reference only — never your likeness until you create your character.';
    if (stageEl) {
      if (item.img) {
        stageEl.innerHTML = `<img src="${escHtml(item.img)}" alt="${escHtml(item.title)} (Sample)" />`;
      } else {
        stageEl.innerHTML = `
          <div style="text-align:center;color:#fff6e2;padding:24px 14px">
            <div style="font-size:62px;line-height:1;margin-bottom:10px">${item.emoji || '✨'}</div>
            <div style="font-family:var(--font-display);font-size:18px;color:#ffe49c;margin-bottom:4px">${escHtml(item.title)}</div>
            <div style="font-size:12px;opacity:0.86">Sample reference art pending — style &amp; outfit description shown below</div>
          </div>
        `;
      }
    }
    if (selectBtn) {
      selectBtn.style.display = item.onSelect ? '' : 'none';
      selectBtn.textContent = item.selectLabel || '✓ Use This Look';
    }

    modal.classList.remove('is-hidden');
    pushOverlay('look-lightbox', () => closeLookLightbox({ fromBack: true }));
    document.getElementById('btn-look-lightbox-close')?.focus();
  }

  function closeLookLightbox({ fromBack = false } = {}) {
    const modal = document.getElementById('look-lightbox-modal');
    if (modal) modal.classList.add('is-hidden');
    lookLightboxItem = null;
    if (!fromBack) removeOverlay('look-lightbox');
    if (lookLightboxTriggerEl && typeof lookLightboxTriggerEl.focus === 'function') {
      try {
        lookLightboxTriggerEl.focus();
      } catch (_) {}
    }
    lookLightboxTriggerEl = null;
  }

  function renderStudioFeaturedPreview() {
    const wrap = document.getElementById('studio-featured-preview');
    if (!wrap || !catalog) return;
    const styleObj = getActiveStyleObj();
    const outfitObj = getActiveOutfitObj();
    const info = getOutfitPreviewInfo(outfitObj, styleObj);
    const styleInfo = getStylePreviewInfo(styleObj, draft.subjectType);
    const displayImg = info.img || styleInfo.img || null;
    const imgCaption = info.img
      ? info.caveat
      : displayImg
        ? `Sample ${styleObj.name} ${draft.subjectType === 'pet' ? 'pet' : 'person'} example.`
        : info.caveat;

    wrap.innerHTML = `
      <button type="button" class="studio-featured-thumb-btn" id="btn-featured-look-zoom" aria-label="Enlarge sample look preview">
        <span class="studio-thumb-sample-tag">Sample</span>
        ${
          displayImg
            ? `<img src="${escHtml(displayImg)}" alt="${escHtml(outfitObj.name)} sample" />`
            : `<div class="studio-featured-placeholder"><span class="ph-emoji">${outfitObj.emoji || styleObj.emoji || '✨'}</span><span class="ph-label">Preview Pending</span></div>`
        }
        <span class="studio-thumb-zoom-tag">🔍</span>
      </button>
      <div class="studio-featured-copy">
        <div class="studio-featured-title">${outfitObj.emoji || '✨'} ${escHtml(outfitObj.name)} · ${escHtml(styleObj.name)}</div>
        <p class="studio-featured-desc">${escHtml(info.desc)}</p>
        <div class="studio-featured-caveat">${escHtml(imgCaption)}</div>
        <div class="studio-featured-actions">
          <button type="button" class="studio-mini-action is-gold" id="btn-featured-enlarge">🔍 Enlarge Sample</button>
          <button type="button" class="studio-mini-action" id="btn-featured-jump-looks">🎨 Browse Styles &amp; Outfits</button>
        </div>
      </div>
    `;

    const openFeatured = (ev) => {
      openLookLightbox(
        {
          title: `${outfitObj.name} (${styleObj.name})`,
          emoji: outfitObj.emoji || styleObj.emoji || '✨',
          img: displayImg,
          badge: info.badge,
          desc: `${info.desc} Style: ${styleObj.name} — ${styleInfo.desc}`,
          caveat: imgCaption,
          onSelect: null,
        },
        ev.currentTarget
      );
    };
    document.getElementById('btn-featured-look-zoom')?.addEventListener('click', openFeatured);
    document.getElementById('btn-featured-enlarge')?.addEventListener('click', openFeatured);
    document.getElementById('btn-featured-jump-looks')?.addEventListener('click', () => {
      document.getElementById('label-outfit-step')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
    });
  }

  function getHeightSummaryText() {
    if (draft.subjectType === 'pet') {
      const ps = getPetSizePresets().find((p) => p.id === draft.petSize);
      return ps ? ps.label : 'Medium Dog';
    }
    if (draft.heightMode === 'ftin') {
      const ft = document.getElementById('studio-height-ft')?.value || '5';
      const inc = document.getElementById('studio-height-in')?.value || '8';
      return `${ft}'${inc}"`;
    }
    if (draft.heightMode === 'cm') {
      const cm = document.getElementById('studio-height-cm')?.value || '';
      return cm ? `${cm} cm` : 'Typical / Skip';
    }
    if (draft.heightPreset && draft.heightPreset !== 'skip') {
      const hp = getHeightPresets().find((p) => p.id === draft.heightPreset);
      return hp ? hp.label : 'Typical / Skip';
    }
    return 'Typical / Skip';
  }

  function renderStudioReviewCard() {
    const cardEl = document.getElementById('studio-review-card');
    if (!cardEl || !catalog) return;
    const styleObj = getActiveStyleObj();
    const outfitObj = getActiveOutfitObj();
    const styleInfo = getStylePreviewInfo(styleObj, draft.subjectType);
    const outfitInfo = getOutfitPreviewInfo(outfitObj, styleObj);
    const propObj = getPropsFor(draft.subjectType).find((p) => p.id === draft.propId);
    const nameVal = (document.getElementById('kid-name')?.value || '').trim();
    const photoItem = draft.photoItems[0] || null;
    const photoCount = draft.photoItems.length + (draft.posterBlob ? 1 : 0);
    const haloOn = Boolean(document.getElementById('studio-memorial-halo')?.checked);
    const whoLabel =
      draft.whoMode === 'pet'
        ? '🐾 Family Pet'
        : draft.whoMode === 'family'
          ? '👨‍👩‍👧 Family Member'
          : '🙋 Myself';
    const heightLabel = getHeightSummaryText();

    const missingParts = [];
    if (!nameVal) missingParts.push('a name');
    if (photoCount === 0) missingParts.push('at least 1 photo');

    cardEl.innerHTML = `
      <div class="studio-review-head">
        <h3>✨ Review Your Miniature</h3>
        <span class="sample-pill-badge" style="background:#1b2f4b;color:#ffe8a3">Ready to Sculpt</span>
      </div>

      <div class="studio-review-visuals">
        <div class="studio-review-tile">
          <div class="studio-review-tile-media${photoItem ? ' is-photo' : ''}">
            ${
              photoItem
                ? `<img src="${escHtml(photoItem.url)}" alt="Your uploaded photo" />`
                : draft.videoFile
                  ? '<span style="font-size:26px">🎥</span><span style="font-size:9.5px;font-weight:800">Video Ready</span>'
                  : '<span style="font-size:26px">📷</span><span style="font-size:9.5px;font-weight:800">No Photo Yet</span>'
            }
          </div>
          <div class="studio-review-tile-k">Your Photo</div>
          <div class="studio-review-tile-v">${photoCount > 0 ? `${photoCount} ${photoCount === 1 ? 'photo' : 'photos'} ready` : 'Add in Step 1'}</div>
        </div>

        <div class="studio-review-tile">
          <div class="studio-review-tile-media">
            <span class="studio-thumb-sample-tag" style="font-size:7.5px">Sample</span>
            ${
              styleInfo.img
                ? `<img src="${escHtml(styleInfo.img)}" alt="${escHtml(styleObj.name)} sample" />`
                : `<span style="font-size:28px">${styleObj.emoji || '🎨'}</span>`
            }
          </div>
          <div class="studio-review-tile-k">Art Style</div>
          <div class="studio-review-tile-v">${escHtml(styleObj.name)}</div>
        </div>

        <div class="studio-review-tile">
          <div class="studio-review-tile-media">
            <span class="studio-thumb-sample-tag" style="font-size:7.5px">${outfitInfo.img && !outfitInfo.exactStyleMatch ? 'Sample Ref' : 'Sample'}</span>
            ${
              outfitInfo.img
                ? `<img src="${escHtml(outfitInfo.img)}" alt="${escHtml(outfitObj.name)} sample" />`
                : `<span style="font-size:28px">${outfitObj.emoji || '👕'}</span>`
            }
          </div>
          <div class="studio-review-tile-k">${draft.subjectType === 'pet' ? 'Pet Look' : 'Outfit'}</div>
          <div class="studio-review-tile-v">${escHtml(outfitObj.name)}</div>
        </div>
      </div>

      <div class="studio-review-rows">
        <div class="studio-review-row">
          <span><strong>Who &amp; Name:</strong> ${whoLabel}${nameVal ? ` — <strong>${escHtml(nameVal)}</strong>` : ' — <em>Name not typed yet</em>'}</span>
          <button type="button" class="studio-review-edit-btn" data-edit-step="1">✏️ Edit</button>
        </div>
        <div class="studio-review-row">
          <span><strong>Look:</strong> ${escHtml(styleObj.name)} • ${escHtml(outfitObj.name)}</span>
          <button type="button" class="studio-review-edit-btn" data-edit-step="2">✏️ Edit</button>
        </div>
        <div class="studio-review-row">
          <span><strong>${draft.subjectType === 'pet' ? 'Pet Size' : 'Height'}:</strong> ${escHtml(heightLabel)}${haloOn ? ' • 😇 Golden Halo' : ''}${propObj && propObj.id !== 'auto' && propObj.id !== 'none' ? ` • ${propObj.emoji} ${escHtml(propObj.name)}` : ''}</span>
          <button type="button" class="studio-review-edit-btn" data-edit-step="1">✏️ Size</button>
        </div>
      </div>

      ${
        missingParts.length
          ? `<div class="studio-review-missing-alert">
               <span>Almost ready! Add <strong>${missingParts.join(' and ')}</strong> on Step 1 before tapping Create.</span>
               <button type="button" class="btn-festive btn-pine" id="btn-review-fix-step1" style="padding:5px 10px;font-size:11.5px;white-space:nowrap">← Step 1</button>
             </div>`
          : ''
      }
    `;

    cardEl.querySelectorAll('[data-edit-step]').forEach((b) => {
      b.addEventListener('click', () => setStudioStep(Number(b.dataset.editStep || 1)));
    });
    cardEl.querySelector('#btn-review-fix-step1')?.addEventListener('click', () => setStudioStep(1));
  }

  function renderStudioSelectionSummary() {
    const pillEl = document.getElementById('studio-height-summary-pill');
    if (pillEl) pillEl.textContent = getHeightSummaryText();
    renderStudioReviewCard();

    const el = document.getElementById('studio-selection-summary');
    if (!el || !catalog) return;
    const styleObj = getActiveStyleObj();
    const outfitObj = getActiveOutfitObj();
    const propObj = getPropsFor(draft.subjectType).find((p) => p.id === draft.propId);
    const nameVal = (document.getElementById('kid-name')?.value || '').trim();
    const photoCount = draft.photoItems.length + (draft.posterBlob ? 1 : 0);
    const haloOn = Boolean(document.getElementById('studio-memorial-halo')?.checked);
    const isPet = draft.subjectType === 'pet';
    const sizePill = getHeightSummaryText();

    const pills = [
      `${isPet ? '🐾 Pet' : '🧑 Person'}${nameVal ? `: ${nameVal}` : ''}`,
      `${styleObj.emoji || '🎨'} ${styleObj.name}`,
      `${outfitObj.emoji || '👕'} ${outfitObj.name}`,
      photoCount > 0 ? `🖼️ ${photoCount} ${photoCount === 1 ? 'photo' : 'photos'} ready` : '🖼️ Photo not picked yet',
    ];
    if (sizePill && sizePill !== 'Typical / Skip') pills.push(`${isPet ? '🐾' : '📏'} ${sizePill}`);
    if (propObj && propObj.id !== 'auto' && propObj.id !== 'none') pills.push(`${propObj.emoji || '🎁'} ${propObj.name}`);
    if (haloOn) pills.push('😇 Golden Halo');

    el.innerHTML = `
      <strong>✨ Your Miniature Summary (Zero charges until you tap Create)</strong>
      <div class="studio-summary-pills">
        ${pills.map((p) => `<span class="studio-summary-pill">${escHtml(p)}</span>`).join('')}
      </div>
    `;
  }

  function renderStudioPickers() {
    if (!catalog) return;

    renderHeightPickers();

    const styleObj = getActiveStyleObj();
    const outfitTitleEl = document.getElementById('studio-outfit-title');
    const outfitSubEl = document.getElementById('studio-outfit-style-sub');
    const activeStyleNameEl = document.getElementById('studio-active-style-name');

    if (outfitTitleEl) {
      outfitTitleEl.textContent =
        draft.subjectType === 'pet' ? '🐾 2. Choose a Pet Look' : '👕 2. Choose an Outfit';
    }
    if (outfitSubEl) {
      outfitSubEl.textContent = `Styled in ${styleObj.name} • Tap 🔍 to enlarge`;
    }
    if (activeStyleNameEl) {
      activeStyleNameEl.textContent = `${styleObj.emoji || '🎨'} ${styleObj.name}`;
    }

    const stylesEl = document.getElementById('studio-styles');
    if (stylesEl) {
      stylesEl.innerHTML = '';
      for (const s of catalog.styles || []) {
        const isFeaturedStyle = Boolean(s.featured);
        const sInfo = getStylePreviewInfo(s, draft.subjectType);
        const card = document.createElement('div');
        card.className = `style-gallery-card${isFeaturedStyle ? ' is-alchemy' : ''}${draft.styleId === s.id ? ' is-selected' : ''}`;
        card.setAttribute('role', 'button');
        card.setAttribute('tabindex', '0');
        card.setAttribute('aria-pressed', draft.styleId === s.id ? 'true' : 'false');
        card.dataset.styleId = s.id;
        card.innerHTML = `
          <div class="style-gallery-media">
            <span class="studio-thumb-sample-tag" style="font-size:8px">Sample</span>
            ${
              sInfo.img
                ? `<img src="${escHtml(sInfo.img)}" alt="${escHtml(s.name)} sample" loading="lazy" />`
                : `<span class="st-ph-ico">${s.emoji || '✨'}</span><span class="st-ph-sub">Preview Pending</span>`
            }
            <button type="button" class="studio-tile-zoom-btn" style="width:22px;height:22px;font-size:10px" aria-label="Enlarge ${escHtml(s.name)} sample" title="Enlarge sample">🔍</button>
          </div>
          <div class="style-pill-badge">${isFeaturedStyle ? '⭐ Recommended' : escHtml(s.badge || 'Classic')}</div>
          <strong>${s.emoji || '✨'} ${escHtml(s.name)}</strong>
          <span class="style-card-desc">${escHtml(sInfo.desc)}</span>
        `;
        const selectStyle = () => {
          draft.styleId = s.id;
          renderStudioPickers();
        };
        card.onclick = (ev) => {
          if (ev.target.closest('.studio-tile-zoom-btn')) return;
          selectStyle();
        };
        card.onkeydown = (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            selectStyle();
          }
        };
        card.querySelector('.studio-tile-zoom-btn')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          openLookLightbox(
            {
              title: s.name,
              emoji: s.emoji || '🎨',
              img: sInfo.img,
              badge: sInfo.badge,
              desc: sInfo.desc,
              caveat: sInfo.caveat,
              selectLabel: `✓ Use ${s.name}`,
              onSelect: () => {
                draft.styleId = s.id;
                renderStudioPickers();
              },
            },
            ev.currentTarget
          );
        });
        stylesEl.appendChild(card);
      }
    }

    const outfitsEl = document.getElementById('studio-outfits');
    if (outfitsEl) {
      outfitsEl.innerHTML = '';
      for (const o of getOutfitsFor(draft.subjectType)) {
        const info = getOutfitPreviewInfo(o, styleObj);
        const isKeepOrig = o.id === 'keep-original';
        const card = document.createElement('div');
        card.className = `studio-visual-tile${draft.outfitId === o.id ? ' is-selected' : ''}`;
        card.setAttribute('role', 'button');
        card.setAttribute('tabindex', '0');
        card.setAttribute('aria-pressed', draft.outfitId === o.id ? 'true' : 'false');
        card.dataset.outfitId = o.id;
        card.innerHTML = `
          <div class="studio-tile-media${info.img ? '' : ' is-swatch'}">
            <span class="studio-thumb-sample-tag">${isKeepOrig ? 'From Photo' : info.img && !info.exactStyleMatch ? 'Sample Ref' : 'Sample'}</span>
            ${
              info.img
                ? `<img src="${escHtml(info.img)}" alt="${escHtml(o.name)} sample" loading="lazy" />`
                : `<span class="swatch-emoji">${o.emoji}</span><span class="swatch-note">${isKeepOrig ? 'Uses Your Clothes' : 'Preview Pending'}</span>`
            }
            <button type="button" class="studio-tile-zoom-btn" aria-label="Enlarge ${escHtml(o.name)} sample" title="Tap to enlarge sample">🔍</button>
          </div>
          <div class="studio-tile-title">${o.emoji} ${escHtml(o.name)}</div>
          <div class="studio-tile-desc">${escHtml(info.desc)}</div>
        `;
        const selectOutfit = () => {
          draft.outfitId = o.id;
          renderStudioPickers();
        };
        card.onclick = (ev) => {
          if (ev.target.closest('.studio-tile-zoom-btn')) return;
          selectOutfit();
        };
        card.onkeydown = (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            selectOutfit();
          }
        };
        card.querySelector('.studio-tile-zoom-btn')?.addEventListener('click', (ev) => {
          ev.stopPropagation();
          openLookLightbox(
            {
              title: `${o.name} · ${styleObj.name}`,
              emoji: o.emoji,
              img: info.img,
              badge: isKeepOrig ? 'Your Photo Outfit' : info.badge,
              desc: info.desc,
              caveat: isKeepOrig
                ? `Your miniature will wear the exact clothing from your uploaded photo, sculpted in ${styleObj.name}.`
                : info.caveat,
              selectLabel: `✓ Choose ${o.name}`,
              onSelect: () => {
                draft.outfitId = o.id;
                renderStudioPickers();
              },
            },
            ev.currentTarget
          );
        });
        outfitsEl.appendChild(card);
      }
    }

    const propsEl = document.getElementById('studio-props');
    if (propsEl) {
      propsEl.innerHTML = '';
      for (const p of getPropsFor(draft.subjectType)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `picker-tile${draft.propId === p.id ? ' is-selected' : ''}`;
        b.innerHTML = `<span class="tile-emoji">${p.emoji}</span><span class="tile-name">${escHtml(p.name)}</span>`;
        b.onclick = () => {
          draft.propId = p.id;
          renderStudioPickers();
        };
        propsEl.appendChild(b);
      }
    }

    renderZoneRow('studio-zones', draft.zone, (zoneId) => {
      draft.zone = zoneId;
      renderStudioPickers();
    });

    renderStudioFeaturedPreview();
    renderStudioSelectionSummary();
    populateCardLocationOptions();
  }

  function renderZoneRow(containerId, selectedId, onSelect) {
    const el = document.getElementById(containerId);
    if (!el || !catalog) return;
    el.innerHTML = '';
    for (const z of catalog.zones || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `zone-pill${z.id === selectedId ? ' is-selected' : ''}`;
      btn.textContent = `${z.emoji} ${z.name}`;
      btn.onclick = () => onSelect(z.id);
      el.appendChild(btn);
    }
  }

  function renderPhotoThumbs() {
    const wrap = document.getElementById('photo-thumbs');
    if (!wrap) return;
    wrap.innerHTML = '';
    draft.photoItems.forEach((item, idx) => {
      const box = document.createElement('div');
      box.className = 'photo-thumb-item';
      box.innerHTML = `<img src="${item.url}" alt="Reference photo ${idx + 1}" />`;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'photo-thumb-del';
      del.textContent = '×';
      del.onclick = () => {
        URL.revokeObjectURL(item.url);
        draft.photoItems.splice(idx, 1);
        renderPhotoThumbs();
      };
      box.appendChild(del);
      wrap.appendChild(box);
    });

    if (draft.videoFile) {
      const box = document.createElement('div');
      box.className = 'photo-thumb-item';
      box.style.cssText = 'display:flex;align-items:center;justify-content:center;color:#ffe291;font-size:12px;font-weight:700';
      box.textContent = '🎥 Video';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'photo-thumb-del';
      del.textContent = '×';
      del.onclick = () => {
        draft.videoFile = null;
        draft.posterBlob = null;
        renderPhotoThumbs();
      };
      box.appendChild(del);
      wrap.appendChild(box);
    }
  }

  function extractVideoPoster(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const v = document.createElement('video');
      v.src = url;
      v.muted = true;
      v.playsInline = true;
      const done = () => {
        try {
          const c = document.createElement('canvas');
          c.width = v.videoWidth || 640;
          c.height = v.videoHeight || 640;
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          c.toBlob((blob) => {
            URL.revokeObjectURL(url);
            resolve(blob);
          }, 'image/jpeg', 0.88);
        } catch (_) {
          URL.revokeObjectURL(url);
          resolve(null);
        }
      };
      v.addEventListener('seeked', done, { once: true });
      v.addEventListener('loadeddata', () => {
        try {
          v.currentTime = Math.min(0.4, (v.duration || 1) / 3);
        } catch (_) {
          done();
        }
      });
      v.addEventListener('error', () => {
        URL.revokeObjectURL(url);
        resolve(null);
      }, { once: true });
      setTimeout(() => resolve(null), 4000);
    });
  }

  async function forgeNewCharacter() {
    stopGuidedCamera();
    const name = document.getElementById('kid-name').value.trim();
    if (!name) {
      setStudioStep(1, { scrollTop: true });
      showStatus('studio-status', 'Type a name first on Step 1!', true);
      document.getElementById('kid-name').focus();
      return;
    }
    if (!draft.photoItems.length && !draft.posterBlob) {
      setStudioStep(1, { scrollTop: true });
      showStatus('studio-status', 'Pick at least 1 favorite photo first on Step 1!', true);
      return;
    }

    const btn = document.getElementById('btn-forge-char');
    const prog = document.getElementById('forge-progress');
    const progText = document.getElementById('forge-progress-text');
    btn.disabled = true;
    prog.classList.remove('is-hidden');
    showStatus('studio-status', '');

    const messages =
      draft.subjectType === 'pet'
        ? [
            'Handcrafting your adorable Christmas pet miniature...',
            'Finishing their tiny festive details & winter glow...',
            'Dropping them into our Christmas Village...',
          ]
        : [
            'Handcrafting your 1:12 Christmas miniature...',
            'Tailoring your festive winter look & cozy boots...',
            'Stepping into our Christmas Village...',
          ];
    let mIdx = 0;
    const msgTimer = setInterval(() => {
      mIdx = (mIdx + 1) % messages.length;
      progText.textContent = messages[mIdx];
    }, 3400);

    try {
      const form = new FormData();
      form.append('village', villageSlug);
      form.append('subjectType', draft.subjectType);
      form.append('name', name);
      form.append('customNotes', document.getElementById('kid-notes')?.value.trim() || '');
      form.append('styleId', draft.styleId);
      form.append('outfitId', draft.outfitId);
      form.append('propId', draft.propId);
      form.append('zone', draft.zone);
      form.append('heightMeta', JSON.stringify(buildDraftHeightPayload()));
      form.append('inMemoryHalo', document.getElementById('studio-memorial-halo')?.checked ? 'true' : 'false');

      draft.photoItems.slice(0, 3).forEach((item, i) => {
        form.append('photos', item.file, `photo-${i}.jpg`);
      });
      if (draft.videoFile) form.append('video', draft.videoFile, draft.videoFile.name || 'clip.mp4');
      if (draft.posterBlob) form.append('poster', draft.posterBlob, 'poster.jpg');
      if (draft.voiceBlob) form.append('voice', draft.voiceBlob, 'greeting.wav');

      const res = await fetch(`/api/characters?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: authHeaders({}, { idempotencyPrefix: 'char' }),
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not sculpt character');

      const prevTok = creatorToken;
      if (data.creatorToken) saveCreatorToken(data.creatorToken);
      if (data.creatorToken && data.creatorToken !== prevTok) reconnectWsFresh();
      upsertChar(data.character);
      saveKidId(data.character.id);
      activeCharId = data.character.id;

      // Reset draft
      draft.photoItems.forEach((p) => URL.revokeObjectURL(p.url));
      draft.photoItems = [];
      draft.videoFile = null;
      draft.posterBlob = null;
      draft.voiceBlob = null;
      draft.inMemoryHalo = false;
      if (draft.voicePreviewUrl) URL.revokeObjectURL(draft.voicePreviewUrl);
      draft.voicePreviewUrl = null;
      if (document.getElementById('studio-voice-audio')) document.getElementById('studio-voice-audio').style.display = 'none';
      if (document.getElementById('btn-studio-voice-clear')) document.getElementById('btn-studio-voice-clear').style.display = 'none';
      if (document.getElementById('kid-name')) document.getElementById('kid-name').value = '';
      if (document.getElementById('kid-notes')) document.getElementById('kid-notes').value = '';
      if (document.getElementById('studio-memorial-halo')) document.getElementById('studio-memorial-halo').checked = false;
      renderPhotoThumbs();

      switchTab('play');
      showStatus(
        'play-status',
        data.character.voiceAudioUrl
          ? `🎉 ${data.character.name} is LIVE! Animated poses + Talking Greeting are finishing right now!`
          : `🎉 ${data.character.name} is LIVE in our Family Village! Your 4 animated poses are finishing now...`,
        false
      );
      showCharacterWelcomeCelebration(data.character, { source: 'created' });
    } catch (err) {
      showStatus('studio-status', err.message, true);
    } finally {
      clearInterval(msgTimer);
      prog.classList.add('is-hidden');
      btn.disabled = false;
    }
  }

  // =========================================================================
  // Visual Family Character Gallery, Claiming ("That's me!") & Reconnect Codes
  // =========================================================================
  function formatCanonicalHeightLabel(hm, isPet = false) {
    if (!hm || typeof hm !== 'object') return isPet ? 'Medium pet' : 'Typical height';
    if (isPet || hm.mode === 'pet') {
      const sz = hm.petSize || 'medium';
      const found = getPetSizePresets().find((p) => p.id === sz);
      return found ? found.label : sz;
    }
    if (hm.mode === 'metric' && Number.isFinite(Number(hm.cm))) {
      return `${Math.round(Number(hm.cm))} cm`;
    }
    if (hm.mode === 'imperial' || (hm.feet !== undefined && hm.feet !== null && hm.feet !== '')) {
      const ft = Math.floor(Number(hm.feet) || 0);
      const inc = Math.round(Number(hm.inches) || 0);
      if (ft >= 2 && ft <= 7 && inc >= 0 && inc <= 11) {
        return `${ft}'${inc}"`;
      }
    }
    if (hm.mode === 'preset' && hm.preset && hm.preset !== 'skip') {
      const found = getHeightPresets().find((p) => p.id === hm.preset);
      return found ? found.label : hm.preset;
    }
    if (hm.mode !== 'skip' && Number.isFinite(Number(hm.heightInches)) && Number(hm.heightInches) >= 28) {
      const rounded = Math.round(Number(hm.heightInches));
      return `${Math.floor(rounded / 12)}'${rounded % 12}"`;
    }
    return 'Typical height';
  }

  function findDuplicateCharacterGroups(list = []) {
    const groups = new Map();
    for (const c of list || []) {
      const key = String(c?.name || '').trim().toLowerCase();
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(c);
    }
    return [...groups.values()]
      .filter((arr) => arr.length > 1)
      .map((arr) => arr.slice().sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0)));
  }

  function renderGalleryDuplicatesPanel() {
    const box = document.getElementById('char-gallery-dupes');
    if (!box) return;
    if (!latestIsHost) {
      box.innerHTML = '';
      box.classList.add('is-hidden');
      return;
    }
    const dupeGroups = findDuplicateCharacterGroups(allCharacters);
    if (!dupeGroups.length) {
      box.innerHTML = '';
      box.classList.add('is-hidden');
      return;
    }
    box.classList.remove('is-hidden');
    box.innerHTML = `
      <div class="dupe-cleanup-title">👯 Duplicate Characters Found (${dupeGroups.length} ${dupeGroups.length === 1 ? 'name' : 'names'})</div>
      <p class="dupe-cleanup-sub">Compare creation times, outfits &amp; heights below before removing an extra copy. Shared family cards and keepsakes stay safe.</p>
    `;
    for (const group of dupeGroups) {
      const gEl = document.createElement('div');
      gEl.className = 'dupe-group-box';
      const head = document.createElement('div');
      head.style.cssText = 'font-size:12px;font-weight:900;color:var(--pine-dark);margin-bottom:4px';
      head.textContent = `${group[0].name} (${group.length} copies)`;
      gEl.appendChild(head);

      group.forEach((c, idx) => {
        const row = document.createElement('div');
        row.className = 'dupe-row';
        const img = document.createElement('img');
        img.src = (c.frames && c.frames.idle) || c.heroUrl || '';
        img.alt = c.name;

        const meta = document.createElement('div');
        meta.className = 'dupe-row-meta';
        const created = c.createdAt ? new Date(c.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Unknown time';
        const hLabel = c.heightMeta ? formatCanonicalHeightLabel(c.heightMeta, c.subjectType === 'pet') : '';
        const stObj = (catalog?.styles || []).find((s) => s.id === (c.styleId || 'mix'));
        const outObj = getOutfitsFor(c.subjectType || 'person').find((o) => o.id === c.outfitId);
        const lookCount = new Set(Object.values(c.wardrobe || {}).map((w) => w?.heroUrl).filter(Boolean)).size || 1;
        meta.innerHTML = `
          <strong>Copy #${idx + 1}: ${escHtml(c.name)}</strong> ${c.isClaimed ? '· ✓ Claimed' : '· Unclaimed'}<br/>
          <span>Added ${escHtml(created)}${hLabel ? ` · ${escHtml(hLabel)}` : ''}</span><br/>
          <span>${escHtml(stObj?.name || c.styleId || '')} · ${escHtml(outObj?.name || c.outfitId || '')} · ${lookCount} saved ${lookCount === 1 ? 'look' : 'looks'}</span>
        `;

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'btn-festive';
        delBtn.style.cssText = 'padding:6px 10px;font-size:11.5px;background:#9f252b;color:#fff;white-space:nowrap';
        delBtn.textContent = '🗑️ Remove';
        delBtn.onclick = async () => {
          if (!window.confirm(`Remove duplicate "${c.name}" (Copy #${idx + 1}, added ${created})?\n\nThe other "${c.name}" and all shared family cards stay untouched.`)) return;
          delBtn.disabled = true;
          delBtn.textContent = 'Removing...';
          try {
            const res = await fetch(`/api/characters/${encodeURIComponent(c.id)}?village=${encodeURIComponent(villageSlug)}`, {
              method: 'DELETE',
              headers: authHeaders(),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Could not remove duplicate');
            allCharacters = allCharacters.filter((x) => x.id !== c.id);
            if (activeCharId === c.id) activeCharId = allCharacters[0]?.id || null;
            renderCharacterGallery();
            renderKidSwitcher();
            showLivePartyToast(`🗑️ Removed duplicate ${c.name}. Shared keepsakes preserved!`, { ms: 4500 });
          } catch (err) {
            delBtn.disabled = false;
            delBtn.textContent = '🗑️ Remove';
            window.alert(err.message || 'Could not remove duplicate');
          }
        };

        row.append(img, meta, delBtn);
        gEl.appendChild(row);
      });
      box.appendChild(gEl);
    }
  }

  function renderCharacterGallery() {
    const grid = document.getElementById('char-gallery-grid');
    const emptyEl = document.getElementById('char-gallery-empty');
    const returningBar = document.getElementById('char-gallery-returning-bar');
    const titleEl = document.getElementById('char-gallery-title');
    const subEl = document.getElementById('char-gallery-sub');
    if (!grid) return;

    if (titleEl) titleEl.textContent = 'Are you already here? 🎄';
    if (subEl) {
      subEl.innerHTML =
        'See yourself or your character below? Tap <strong>‘That’s me!’</strong> to claim your character, or jump right in and play.';
    }

    if (!allCharacters.length) {
      grid.innerHTML = '';
      if (returningBar) returningBar.classList.add('is-hidden');
      renderGalleryDuplicatesPanel();
      if (emptyEl) emptyEl.classList.remove('is-hidden');
      return;
    }
    if (emptyEl) emptyEl.classList.add('is-hidden');
    renderGalleryDuplicatesPanel();

    const enterPlayForChar = (ch) => {
      activeCharId = ch.id;
      aiVoiceTouched = false;
      showCharGallery(false);
      renderPlayView(ch);
      renderKidSwitcher();
      notifyWsPresence();
    };

    // Returning owners get a 1-tap Welcome Back resume bar right at the top
    const ownedChars = getOwnedCharacters();
    if (returningBar) {
      if (ownedChars.length > 0) {
        const primaryOwned = ownedChars.find((c) => c.id === activeCharId) || ownedChars[0];
        returningBar.innerHTML = `
          <div class="char-returning-copy">
            <strong>👑 Welcome back!</strong> Your character <strong>${escHtml(primaryOwned.name)}</strong> is ready to jump right in.
          </div>
          <button type="button" class="btn-festive btn-pine char-returning-btn" id="btn-gal-quick-resume">
            🎮 Resume as ${escHtml(primaryOwned.name)}
          </button>
        `;
        returningBar.classList.remove('is-hidden');
        returningBar.querySelector('#btn-gal-quick-resume')?.addEventListener('click', () => enterPlayForChar(primaryOwned));
      } else {
        returningBar.innerHTML = '';
        returningBar.classList.add('is-hidden');
      }
    }

    // Sort: Your owned characters first, then pending claims, then unclaimed ready-to-claim, then already-claimed others
    const rank = (c) => (c.isOwner ? 0 : c.claimPendingByMe ? 1 : !c.isClaimed ? 2 : 3);
    const sorted = allCharacters.slice().sort((a, b) => rank(a) - rank(b));

    grid.innerHTML = '';
    for (const c of sorted) {
      const isUnclaimed = !c.isOwner && !c.claimPendingByMe && !c.isClaimed;
      const isClaimedByOther = !c.isOwner && !c.claimPendingByMe && Boolean(c.isClaimed);
      const card = document.createElement('div');
      card.className = `char-gallery-card${
        c.isOwner
          ? ' is-owned'
          : c.claimPendingByMe
            ? ' is-pending'
            : isUnclaimed
              ? ' is-unclaimed'
              : ' is-claimed-other'
      }`;
      const imgSrc = (c.frames && c.frames.idle) || c.heroUrl || '';
      const badgeLabel = c.isOwner
        ? '👑 Your Character'
        : c.claimPendingByMe
          ? '⏳ Claim Pending'
          : isClaimedByOther
            ? '✓ Claimed'
            : '✨ Ready to Claim';
      const badgeClass = c.isOwner
        ? 'is-owned'
        : c.claimPendingByMe
          ? 'is-pending'
          : isUnclaimed
            ? 'is-unclaimed'
            : 'is-claimed-other';
      const haloHtml = c.inMemoryHalo ? '<span class="char-gallery-halo" aria-label="In loving memory"></span>' : '';

      let btnsHtml = '';
      if (c.isOwner) {
        btnsHtml = `
          <button type="button" class="btn-festive btn-pine btn-gal-primary btn-gal-play">🎮 Resume Playing</button>
        `;
      } else if (c.claimPendingByMe) {
        btnsHtml = `
          <button type="button" class="btn-festive btn-pine btn-gal-primary btn-gal-play">🎮 Play While Waiting</button>
        `;
      } else if (isUnclaimed) {
        btnsHtml = `
          <button type="button" class="btn-festive btn-gal-primary btn-gal-claim">🙋 That’s me!</button>
          <button type="button" class="btn-gal-secondary btn-gal-play">Play for now</button>
        `;
      } else {
        btnsHtml = `
          <button type="button" class="btn-gal-secondary btn-gal-play">Play for now</button>
          <button type="button" class="btn-gal-link btn-gal-claim">📱 New phone? Reconnect</button>
        `;
      }

      card.innerHTML = `
        <div class="char-gallery-thumb">
          ${haloHtml}
          <img src="${escHtml(imgSrc)}" alt="${escHtml(c.name)}" loading="lazy" />
        </div>
        <div class="char-gallery-name">${c.subjectType === 'pet' ? '🐾 ' : ''}${escHtml(c.name)}</div>
        <span class="char-gallery-badge ${badgeClass}">${badgeLabel}</span>
        <div class="char-gallery-btns">${btnsHtml}</div>
      `;

      const playBtn = card.querySelector('.btn-gal-play');
      if (playBtn) {
        playBtn.onclick = () => enterPlayForChar(c);
      }

      const claimBtn = card.querySelector('.btn-gal-claim');
      if (claimBtn) {
        claimBtn.onclick = () => openClaimModal(c);
      }

      grid.appendChild(card);
    }
  }

  function openClaimModal(char) {
    if (!char) return;
    claimModalCharId = char.id;
    claimModalRelation = char.isClaimed ? 'reconnect' : char.subjectType === 'pet' ? 'pet' : 'self';
    const modal = document.getElementById('claim-confirm-modal');
    const img = document.getElementById('claim-modal-img');
    const halo = document.getElementById('claim-modal-halo');
    const title = document.getElementById('claim-modal-title');
    const sub = document.getElementById('claim-modal-sub');
    const noteInp = document.getElementById('claim-modal-note');
    if (img) {
      img.src = (char.frames && char.frames.idle) || char.heroUrl || '';
      img.alt = char.name;
    }
    if (halo) halo.classList.toggle('is-hidden', !char.inMemoryHalo);
    if (title) {
      title.textContent = char.isClaimed
        ? `Reconnect ${char.name} on this phone?`
        : char.subjectType === 'pet'
          ? `Is ${char.name} your pet?`
          : `Is this you, ${char.name}?`;
    }
    if (sub) {
      sub.textContent = char.isClaimed
        ? `${char.name} is already claimed on another device. Tap below to ask the village host to approve this phone or transfer ownership — you can still play while you wait!`
        : `Tap below to claim ${char.name} on this phone. You can jump right in and play immediately while the host approves!`;
    }
    const yesBtn = document.getElementById('btn-claim-confirm-yes');
    if (yesBtn) {
      yesBtn.textContent = char.isClaimed ? '📱 Yes, request access on this phone' : '✅ Yes, that’s me!';
    }
    if (noteInp) noteInp.value = '';
    showStatus('claim-modal-status', '');
    document.querySelectorAll('.claim-rel-pill').forEach((b) => {
      b.classList.toggle('is-selected', b.dataset.rel === claimModalRelation);
    });
    modal?.classList.remove('is-hidden');
    pushOverlay('claim-modal', () => closeClaimModal({ fromBack: true }));
  }

  function closeClaimModal({ fromBack = false } = {}) {
    claimModalCharId = null;
    document.getElementById('claim-confirm-modal')?.classList.add('is-hidden');
    if (!fromBack) removeOverlay('claim-modal');
  }

  async function submitCharacterClaim() {
    if (!claimModalCharId) return;
    const ch = allCharacters.find((c) => c.id === claimModalCharId);
    const btn = document.getElementById('btn-claim-confirm-yes');
    const note = document.getElementById('claim-modal-note')?.value.trim() || '';
    if (btn) btn.disabled = true;
    showStatus('claim-modal-status', 'Sending your request to the host…');

    try {
      const res = await fetch(
        `/api/characters/${encodeURIComponent(claimModalCharId)}/claim?village=${encodeURIComponent(villageSlug)}`,
        {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            village: villageSlug,
            requesterName: ch?.name || '',
            relation: claimModalRelation,
            note,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit request');

      const prevTok = creatorToken;
      if (data.creatorToken) saveCreatorToken(data.creatorToken);
      if (data.creatorToken && data.creatorToken !== prevTok) reconnectWsFresh();
      if (data.character) upsertChar(data.character);
      activeCharId = claimModalCharId;
      saveKidId(activeCharId);
      closeClaimModal();
      showCharGallery(false);
      const updated = allCharacters.find((c) => c.id === activeCharId);
      if (updated) renderPlayView(updated);
      renderKidSwitcher();
      notifyWsPresence();

      if (data.alreadyOwned) {
        removePendingClaimId(activeCharId);
        const msg = `👑 You already own ${ch?.name || 'this character'} on this phone — outfits, height & greetings are unlocked!`;
        showStatus('play-status', msg, false);
        showLivePartyToast(msg, { ms: 7500 });
        if (updated && !hasBeenWelcomed(updated.id)) {
          showCharacterWelcomeCelebration(updated, { source: 'claimed' });
        }
      } else {
        addPendingClaimId(activeCharId);
        const msg = `🎉 Claim sent to the host for ${ch?.name || 'your character'}! You can wave, throw snowballs, explore the village & play right now while the host approves!`;
        showStatus('play-status', msg, false);
        showLivePartyToast(msg, { ms: 7500 });
      }
    } catch (err) {
      showStatus('claim-modal-status', err.message, true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function redeemRecoveryCode() {
    const inp = document.getElementById('recover-code-input');
    const btn = document.getElementById('btn-recover-code');
    const code = (inp?.value || '').trim().toUpperCase();
    if (!code) {
      showStatus('recover-code-status', 'Enter the 6-character recovery code from your host first!', true);
      return;
    }
    if (btn) btn.disabled = true;
    showStatus('recover-code-status', 'Checking code…');
    try {
      const res = await fetch(`/api/claims/recover?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ village: villageSlug, code }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'That code didn’t work');
      const prevTok = creatorToken;
      if (data.creatorToken) saveCreatorToken(data.creatorToken);
      if (data.creatorToken && data.creatorToken !== prevTok) reconnectWsFresh();
      const recovered = Array.isArray(data.characters) && data.characters.length
        ? data.characters
        : data.character
          ? [data.character]
          : [];
      for (const ch of recovered) {
        upsertChar(ch);
        saveKidId(ch.id);
        removePendingClaimId(ch.id);
      }
      const primaryChar = recovered[0] || null;
      if (primaryChar) {
        activeCharId = primaryChar.id;
      }
      if (inp) inp.value = '';
      showStatus('recover-code-status', '');
      showCharGallery(false);
      if (primaryChar) renderPlayView(primaryChar);
      renderKidSwitcher();
      notifyWsPresence();
      showStatus('play-status', `🎉 Welcome back! ${primaryChar?.name || 'Your character'} is unlocked on this phone!`, false);
      if (primaryChar && !hasBeenWelcomed(primaryChar.id)) {
        switchTab('play');
        showCharacterWelcomeCelebration(primaryChar, { source: 'claimed' });
      }
    } catch (err) {
      showStatus('recover-code-status', err.message, true);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // =========================================================================
  // Online Presence Strip, Shared Spot & Mobile-Native Map Destinations
  // =========================================================================
  function renderPresenceStrip() {
    const strip = document.getElementById('join-presence-strip');
    const txt = document.getElementById('join-presence-text');
    const rejoinBtn = document.getElementById('btn-join-rejoin-family');
    if (!strip || !txt) return;

    const p = latestPresence;
    const spot = latestFamilySpot;
    const tvs = Number(p?.tvs || 0);
    const phones = Number(p?.phones || 0);
    const total = Number(p?.total || 0);
    const names = Array.isArray(p?.onlineNames) ? p.onlineNames : [];
    const spotLabel = spot?.label ? ` • Village at ${spot.label}` : '';

    strip.classList.remove('is-hidden');
    if (total > 1 || tvs > 0) {
      const devParts = [];
      if (tvs > 0) devParts.push(`${tvs} TV${tvs === 1 ? '' : 's'}`);
      if (phones > 0) devParts.push(`${phones} phone${phones === 1 ? '' : 's'}`);
      const who = names.length ? ` (${names.slice(0, 4).join(', ')}${names.length > 4 ? ` +${names.length - 4}` : ''})` : '';
      txt.textContent = `🟢 Live together: ${devParts.join(' · ') || `${total} online`}${who}${spotLabel}`;
    } else {
      txt.textContent = `🌙 Exploring anytime — snowballs, games, cards & greetings work solo or live!${spotLabel}`;
    }

    if (rejoinBtn) {
      rejoinBtn.classList.toggle('is-hidden', !(spot && spot.label && activeTab === 'world'));
    }
    renderPhoneFamilyMusic();
  }

  function renderPhoneFamilyMusic() {
    const card = document.getElementById('phone-family-music-card');
    const listEl = document.getElementById('phone-music-featured-rows') || document.getElementById('phone-music-more-list');
    const moreEl = document.getElementById('phone-music-more-list');
    const noteEl = document.getElementById('phone-music-tv-note');
    const stopBtn = document.getElementById('btn-phone-music-stop');
    const audio = window.HolidayAudio;
    if (!card || !listEl || !audio || typeof audio.getJukeboxTracks !== 'function') return;

    const allTracks = audio.getJukeboxTracks();
    if (!allTracks.length) {
      card.classList.add('is-hidden');
      return;
    }
    card.classList.remove('is-hidden');

    const playing = Boolean(audio.musicPlaying);
    const activeKey = audio.currentTrackKey;
    const tvs = Number(latestPresence?.tvs || 0);

    if (stopBtn) {
      stopBtn.classList.toggle('is-hidden', !playing);
    }
    if (noteEl) {
      noteEl.textContent =
        tvs > 0
          ? `📺 ${tvs} Big Screen TV${tvs === 1 ? ' is' : 's are'} live — best with headphones or solo listening (playing here stays private to your phone and won’t interrupt the TV).`
          : '🎧 Exploring on your phone — tap any instrumental soundtrack below!';
    }

    const buildRow = (t) => {
      const isCur = playing && activeKey === t.key;
      const row = document.createElement('div');
      row.className = `phone-music-row${isCur ? ' is-playing' : ''}`;
      const name = `${t.emoji || '🎵'} ${t.label}`;
      row.innerHTML = `
        <div class="phone-music-row-meta">
          <div class="phone-music-row-name">${escHtml(name)}${t.durationLabel ? ` <small style="opacity:0.7">(${escHtml(t.durationLabel)})</small>` : ''}</div>
          <div class="phone-music-row-sub">${escHtml(t.subtitle || '')}</div>
        </div>
        <button type="button" class="phone-music-play-btn">${isCur ? '⏸ Pause' : '▶ Play'}</button>
      `;
      row.querySelector('.phone-music-play-btn').addEventListener('click', () => {
        if (audio.musicPlaying && audio.currentTrackKey === t.key) {
          audio.stopMusic();
        } else {
          if (isSoundPrefMuted()) setSoundPrefMuted(false);
          audio.unlockAudio?.();
          audio.playTrack(t.key, { manual: true, crossfadeMs: 450 });
        }
        renderPhoneFamilyMusic();
      });
      return row;
    };

    listEl.innerHTML = '';
    for (const t of allTracks.slice(0, 3)) {
      listEl.appendChild(buildRow(t));
    }
    if (moreEl && moreEl !== listEl) {
      moreEl.innerHTML = '';
      for (const t of allTracks.slice(3)) {
        moreEl.appendChild(buildRow(t));
      }
    }
  }

  let activeMapGroup = 'all'; // 'all' | 'village' | 'nashville' | 'other'
  let activeLocalPreviewLoc = null;
  const RECENT_ROOMS_KEY = `hw_recent_rooms_${villageSlug}`;

  function loadRecentRooms() {
    try {
      const parsed = JSON.parse(localStorage.getItem(RECENT_ROOMS_KEY) || '[]');
      return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
    } catch (_) {
      return [];
    }
  }

  function recordRecentRoom(loc) {
    if (!loc || !loc.value) return;
    const list = loadRecentRooms().filter((x) => x.value !== loc.value);
    list.unshift({
      value: loc.value,
      shortName: loc.shortName || loc.label || 'Place',
      emoji: loc.emoji || (loc.isInterior ? '🚪' : '🎄'),
      districtIndex: loc.districtIndex,
      interiorId: loc.interiorId || null,
      img: loc.img || '',
      isInterior: Boolean(loc.isInterior),
    });
    try {
      localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(list.slice(0, 6)));
    } catch (_) {}
    renderRecentRooms();
  }

  function classifyDistrictGroup(d) {
    const id = String(d?.id || '').toLowerCase();
    const name = `${id} ${String(d?.name || '')} ${String(d?.shortName || '')}`.toLowerCase();
    if (/nashville|opry|tennessee|honky/.test(name)) return 'nashville';
    if (/gingerbread|ranch|reindeer|workshop|express|rink|chalet|north pole/.test(name)) return 'village';
    return 'other';
  }

  function openIllustratedMapModal() {
    const modal = document.getElementById('map-illustrated-modal');
    const imgEl = document.getElementById('map-illustrated-img');
    const titleEl = document.getElementById('map-illustrated-title');
    const vBtn = document.getElementById('btn-imap-village');
    const jumpsEl = document.getElementById('map-illustrated-jumps');
    const liveLink = document.getElementById('link-imap-live-village');
    if (!modal) return;

    if (imgEl) {
      imgEl.src = '/assets/maps/postcard-village-v2.jpg';
    }
    if (titleEl) {
      titleEl.textContent = '🎄 Storybook Holiday Village Map';
    }
    vBtn?.classList.add('is-active');
    if (liveLink) {
      liveLink.href =
        villageSlug === 'holiday-village'
          ? '/?view=village&open=map'
          : `/v/${encodeURIComponent(villageSlug)}?view=village&open=map`;
    }
    if (jumpsEl) {
      const groups = buildGroupedDestinations();
      const jumpDefs = [
        { key: 'village', label: '🎄 Holiday Village' },
        { key: 'nashville', label: '🎸 Opry Square' },
        { key: 'other', label: '🗽 Hoboken & More' },
      ];
      jumpsEl.innerHTML = '';
      for (const jd of jumpDefs) {
        if (!(groups[jd.key] || []).length) continue;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'map-recent-pill';
        b.textContent = `${jd.label} (${groups[jd.key].length})`;
        b.onclick = () => {
          activeMapGroup = jd.key;
          closeIllustratedMapModal();
          renderMobileDestinations();
        };
        jumpsEl.appendChild(b);
      }
    }

    modal.classList.remove('is-hidden');
    pushOverlay('map-illustrated-modal', () => closeIllustratedMapModal({ fromBack: true }));
  }

  function closeIllustratedMapModal({ fromBack = false } = {}) {
    document.getElementById('map-illustrated-modal')?.classList.add('is-hidden');
    if (!fromBack) removeOverlay('map-illustrated-modal');
  }

  function openCardForLocation(loc) {
    if (!loc) return;
    recordRecentRoom(loc);
    populateCardLocationOptions();
    const sel = document.getElementById('join-fam-loc');
    if (sel && [...sel.options].some((o) => o.value === loc.value)) {
      sel.value = loc.value;
    }
    switchTab('cards');
  }

  function openMapLocalPreview(loc) {
    if (!loc) return;
    activeLocalPreviewLoc = loc;
    recordRecentRoom(loc);
    const box = document.getElementById('map-local-preview-box');
    const titleEl = document.getElementById('map-local-preview-title');
    const imgEl = document.getElementById('map-local-preview-img');
    if (titleEl) {
      titleEl.textContent = `📍 You’re visiting: ${loc.shortName || loc.label} (on your phone)`;
    }
    if (imgEl) {
      imgEl.src = loc.img || '/assets/scenes/village.jpg';
      imgEl.alt = loc.shortName || loc.label || 'Local preview';
    }
    if (box) {
      box.classList.remove('is-hidden');
      box.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
    }
    if (typeof sendPresenceLocation === 'function') {
      const distObj = (catalog?.districts || [])[Number(loc.districtIndex) || 0];
      sendPresenceLocation({
        districtId: loc.districtId || distObj?.id || loc.id || 'gingerbread',
        interiorId: loc.interiorId || '',
        activity: 'village',
        followingShared: false,
      });
    }
    renderMobileDestinations();
    pushOverlay('map-local-preview', () => closeMapLocalPreview({ fromBack: true }));
  }

  function closeMapLocalPreview({ fromBack = false } = {}) {
    activeLocalPreviewLoc = null;
    document.getElementById('map-local-preview-box')?.classList.add('is-hidden');
    if (!fromBack) removeOverlay('map-local-preview');
    renderMobileDestinations();
  }

  function renderFamilyHereNowCard() {
    const bodyEl = document.getElementById('map-family-here-body');
    if (!bodyEl) return;
    const p = latestPresence || window.FamilySocial?.getPresence?.() || null;
    const pg = p?.primaryGathering || null;
    if (!pg) {
      bodyEl.innerHTML = '🎄 Nobody else is online at this moment — explore any spot below or invite family over!';
      return;
    }
    const avatars = window.FamilySocial?.renderAvatarStackHtml?.(pg.participants || [], 5) || '';
    const extraCount = Array.isArray(p?.otherGatherings) ? p.otherGatherings.length : 0;
    const extraNote =
      extraCount > 0
        ? `<div style="font-size:13px;color:#f7dfa3;margin-top:4px">+ ${extraCount} other active ${extraCount === 1 ? 'spot' : 'spots'} — tap Take Me to Everyone to see all</div>`
        : '';
    bodyEl.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        ${avatars}
        <span>${escHtml(pg.emoji || '🎄')} ${escHtml(pg.headline)}</span>
      </div>
      ${extraNote}
    `;
  }

  function renderActivePresenceBarHtml(people, { spectatorCount = 0, tvCount = 0, savedCount = 0, youAreHere = false, expandKey = '' } = {}) {
    const active = Array.isArray(people) ? people : [];
    const totalLive = active.length + spectatorCount;
    const youBadge = youAreHere ? '<span class="fux-you-are-here-pill">📍 You are here</span>' : '';
    if (totalLive > 0 || tvCount > 0) {
      const avatars = window.FamilySocial?.renderAvatarStackHtml?.(active, 3) || '';
      const namesShort = window.FamilySocial?.formatNamesShort?.(active, 2) || '';
      const parts = [];
      if (namesShort) parts.push(namesShort);
      else if (spectatorCount > 0) parts.push(`${spectatorCount} family ${spectatorCount === 1 ? 'guest' : 'guests'}`);
      if (tvCount > 0) parts.push(`${tvCount} TV`);
      const canExpand = active.length > 2;
      const expandBtn = canExpand
        ? `<button type="button" class="fux-expand-people-btn" data-expand-key="${escHtml(expandKey)}" aria-expanded="false">See all ${active.length}</button>`
        : '';
      const hiddenAll = canExpand
        ? `<div class="fux-expanded-names is-hidden" data-expanded-for="${escHtml(expandKey)}">Online here: ${escHtml(active.map((x) => x.name).join(', '))}</div>`
        : '';
      return `
        <div class="fux-place-presence-strip">
          <span class="fux-live-dot" aria-hidden="true"></span>
          ${avatars}
          <span>${escHtml(parts.join(' · '))}</span>
          ${youBadge}
          ${expandBtn}
          ${hiddenAll}
        </div>
      `;
    }
    const savedNote = savedCount > 0 ? ` · ${savedCount} saved ${savedCount === 1 ? 'miniature' : 'miniatures'} parked here` : '';
    return `
      <div class="fux-place-presence-strip is-quiet">
        <span>Nobody online here yet${escHtml(savedNote)}</span>
        ${youBadge}
      </div>
    `;
  }

  function openInviteForLocation(loc) {
    if (!window.FamilySocial || !loc) return;
    const distObj = (catalog?.districts || [])[Number(loc.districtIndex) || 0];
    window.FamilySocial.openInviteModal({
      districtId: loc.districtId || distObj?.id || loc.id || 'gingerbread',
      districtName: distObj?.shortName || distObj?.name || loc.shortName || loc.label,
      interiorId: loc.interiorId || '',
      interiorName: loc.interiorId ? loc.shortName || loc.label : '',
      activity: 'village',
    });
  }

  function renderRecentRooms() {
    const strip = document.getElementById('mobile-recent-rooms');
    if (!strip) return;
    const recent = loadRecentRooms();
    if (!recent.length) {
      strip.classList.add('is-hidden');
      strip.innerHTML = '';
      return;
    }
    strip.classList.remove('is-hidden');
    strip.innerHTML = '<span class="map-recent-label">🕒 Recent:</span>';
    for (const item of recent) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'map-recent-pill';
      b.textContent = `${item.emoji || '📍'} ${item.shortName}`;
      b.onclick = () => openMapLocalPreview(item);
      strip.appendChild(b);
    }
  }

  function buildGroupedDestinations() {
    const dists = Array.isArray(catalog?.districts) ? catalog.districts : [];
    const groups = {
      village: [],
      nashville: [],
      other: [],
    };
    for (const d of dists) {
      const groupKey = classifyDistrictGroup(d);
      const seenRooms = new Set();
      const rooms = [];
      const addRoom = (rid, rName, rEmoji, rImg, valueOverride = null) => {
        if (!rid || seenRooms.has(rid)) return;
        seenRooms.add(rid);
        rooms.push({
          value: valueOverride || `interior:${rid}`,
          label: `↳ ${rEmoji || '🚪'} ${rName || rid}`,
          shortName: rName || rid,
          emoji: rEmoji || '🚪',
          img: rImg || d.image || d.imageUrl || '/assets/scenes/interior.jpg',
          isInterior: true,
          districtIndex: d.index,
          interiorId: rid,
        });
      };

      if (d.id === 'gingerbread') {
        addRoom('cozy-hearth', 'Cozy Hearth', '🔥', '/assets/scenes/interior.jpg', 'interior');
      }
      for (const rm of Array.isArray(d.interiors) ? d.interiors : []) {
        if (!rm || !rm.id) continue;
        addRoom(rm.id, rm.name || rm.shortName || rm.id, rm.emoji || '🚪', rm.image);
      }
      for (const door of Array.isArray(d.doors) ? d.doors : []) {
        const rid = door && (door.interiorId || door.id);
        if (!rid) continue;
        addRoom(rid, door.title || door.label || rid, door.emoji || '🚪', door.interiorImage);
      }

      groups[groupKey].push({
        value: String(d.index),
        id: d.id,
        label: `${d.emoji || '🎄'} ${d.name}`,
        shortName: d.shortName || d.name,
        subtitle: d.subtitle || '',
        emoji: d.emoji || '🎄',
        img: d.image || d.imageUrl || d.bgUrl || '/assets/scenes/village.jpg',
        isInterior: false,
        districtIndex: d.index,
        interiorId: null,
        rooms,
      });
    }
    return groups;
  }

  function renderSharedSpotStatus() {
    const copy = document.getElementById('mobile-shared-spot-copy');
    if (!copy) return;
    const label = latestFamilySpot?.label || catalog?.districts?.[0]?.name || 'Gingerbread Lane';
    const lockNote = latestSharedControl?.hostOnlyTravel ? ' • 🔒 Host tour' : '';
    copy.innerHTML = `📍 <strong>Where everyone is:</strong> ${escHtml(label)}${escHtml(lockNote)}`;
    renderPresenceStrip();
  }

  async function moveSharedFamilySpot(loc) {
    const activeChar = allCharacters.find((c) => c.id === activeCharId);
    recordRecentRoom(loc);
    try {
      const res = await fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          village: villageSlug,
          event: 'follow-spot',
          payload: {
            districtIndex: loc.districtIndex,
            interiorId: loc.interiorId || null,
            label: loc.shortName || loc.label,
            byName: activeChar?.name || '',
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showLivePartyToast(data.error || 'Could not move shared spot right now', { ms: 4200 });
        return;
      }
      if (data.familySpot) {
        latestFamilySpot = data.familySpot;
        renderSharedSpotStatus();
        renderMobileDestinations();
      }
      showLivePartyToast(`📍 Moved the shared village to ${loc.shortName}!`, { ms: 4000 });
    } catch (_) {}
  }

  function renderMobileDestinations() {
    const grid = document.getElementById('mobile-destinations-grid');
    if (!grid || !catalog) return;
    renderFamilyHereNowCard();
    const groups = buildGroupedDestinations();
    const curSpot = latestFamilySpot;
    const byLoc = latestPresence?.byLocation || {};
    const myDistrictId = activeLocalPreviewLoc
      ? activeLocalPreviewLoc.districtId || (catalog.districts || [])[Number(activeLocalPreviewLoc.districtIndex) || 0]?.id || ''
      : (catalog.districts || [])[Number(curSpot?.districtIndex) || 0]?.id || 'gingerbread';
    const myInteriorId = activeLocalPreviewLoc ? String(activeLocalPreviewLoc.interiorId || '') : String(curSpot?.interiorId || '');
    grid.innerHTML = '';

    const groupMeta = [
      { key: 'village', title: '🎄 Holiday Village', sub: 'Gingerbread Lane, Workshop, Express & cozy rooms' },
      { key: 'nashville', title: '🎸 Opry Square', sub: 'North Pole Opry, dance parties & Holiday Feud' },
      { key: 'other', title: '🗽 Hoboken & Custom Stops', sub: 'Hoboken Waterfront, Bakery & custom hometowns' },
    ];

    let totalPlaces = 0;
    let totalRooms = 0;
    for (const gm of groupMeta) {
      for (const p of groups[gm.key] || []) {
        totalPlaces++;
        totalRooms += p.rooms.length;
      }
    }
    const badgeEl = document.getElementById('map-total-badge');
    if (badgeEl) {
      badgeEl.textContent = `${totalPlaces} places • ${totalRooms} cozy rooms`;
    }

    // Update filter pills visibility & counts
    document.querySelectorAll('#mobile-map-group-tabs .map-group-tab').forEach((tabBtn) => {
      const gKey = tabBtn.dataset.mapGroup || 'all';
      const active = gKey === activeMapGroup;
      tabBtn.classList.toggle('is-active', active);
      tabBtn.setAttribute('aria-selected', active ? 'true' : 'false');
      if (gKey !== 'all') {
        const count = (groups[gKey] || []).length;
        tabBtn.style.display = count > 0 ? '' : 'none';
      }
    });

    const isSpotMatch = (loc) =>
      Boolean(
        curSpot &&
          Number(curSpot.districtIndex) === Number(loc.districtIndex) &&
          String(curSpot.interiorId || '') === String(loc.interiorId || '')
      );

    const visibleGroups = activeMapGroup === 'all' ? groupMeta : groupMeta.filter((gm) => gm.key === activeMapGroup);

    visibleGroups.forEach((gm, gIdx) => {
      const items = groups[gm.key] || [];
      if (!items.length) return;

      const groupOnlineTotal = items.reduce((sum, parent) => {
        const lp = byLoc[parent.id];
        return sum + (lp ? Number(lp.activeCount || 0) : 0);
      }, 0);
      const groupHasCurrent = items.some(
        (parent) => isSpotMatch(parent) || parent.rooms.some((r) => isSpotMatch(r)) || parent.id === myDistrictId
      );
      const roomTotal = items.reduce((acc, p) => acc + p.rooms.length, 0);
      const shouldOpen = activeMapGroup !== 'all' || groupOnlineTotal > 0 || groupHasCurrent || gIdx === 0;

      const sec = document.createElement('details');
      sec.className = 'map-cat-accordion';
      sec.dataset.regionGroup = gm.key;
      if (shouldOpen) sec.open = true;

      sec.innerHTML = `
        <summary>
          <div class="map-cat-summary-left">
            <span class="map-cat-summary-title">${gm.title}</span>
            <span class="map-cat-summary-sub">${escHtml(gm.sub)}</span>
          </div>
          <div class="map-cat-summary-right">
            ${groupOnlineTotal > 0 ? `<span class="map-cat-here-pill">🟢 ${groupOnlineTotal} live</span>` : groupHasCurrent ? '<span class="map-cat-here-pill">You’re Here</span>' : ''}
            <span class="map-cat-count-pill">${items.length}${roomTotal ? ` + ${roomTotal} rooms` : ''}</span>
            <span class="map-cat-chevron" aria-hidden="true">▾</span>
          </div>
        </summary>
        <div class="map-grouped-list"></div>
      `;
      const listEl = sec.querySelector('.map-grouped-list');

      for (const parent of items) {
        const parentCurrent = isSpotMatch(parent);
        const anyRoomCurrent = parent.rooms.some((r) => isSpotMatch(r));
        const youHere = parent.id === myDistrictId && !myInteriorId;
        const locPresence = byLoc[parent.id] || null;
        const livePeople = locPresence?.activePeople || [];
        const liveTotal = Number(locPresence?.activeCount || 0) + Number(locPresence?.spectatorCount || 0);
        const tvCount = Number(locPresence?.tvCount || 0);
        const savedHere =
          locPresence && typeof locPresence.savedCharCount === 'number'
            ? locPresence.savedCharCount
            : allCharacters.filter((c) => Math.max(0, Math.floor((Number(c.x) || 0) / 100)) === Number(parent.districtIndex)).length;

        const card = document.createElement('article');
        card.className = `map-parent-card${liveTotal > 0 || youHere || parentCurrent || anyRoomCurrent ? ' is-current' : ''}`;
        card.dataset.districtId = parent.id || '';
        card.dataset.districtIndex = String(parent.districtIndex);

        const isNashville = parent.id === 'nashville';
        const hasLivePeople = liveTotal > 0 || tvCount > 0;
        const primaryVisitLabel = hasLivePeople ? '👋 Join Them' : '🎄 Visit';

        card.innerHTML = `
          <div class="map-parent-hero">
            <img src="${escHtml(parent.img)}" alt="${escHtml(parent.shortName)}" loading="lazy" />
            <span class="mobile-dest-tag">${parent.emoji} ${liveTotal > 0 ? `🟢 ${liveTotal} online here` : youHere ? '📍 You are here' : anyRoomCurrent ? 'Family inside' : 'Outdoors'}</span>
          </div>
          <div class="map-parent-body">
            <div class="map-parent-title-row">
              <div class="map-parent-name">${parent.emoji} ${escHtml(parent.shortName)}</div>
            </div>
            ${parent.subtitle ? `<div style="font-size:12.5px;color:var(--ink-soft);margin:-2px 0 6px">${escHtml(parent.subtitle)}</div>` : ''}
            ${renderActivePresenceBarHtml(livePeople, {
              spectatorCount: Number(locPresence?.spectatorCount || 0),
              tvCount,
              savedCount: savedHere,
              youAreHere: youHere,
              expandKey: `dist-${parent.id}`,
            })}
            <div class="map-action-split">
              <div class="map-action-row">
                <button type="button" class="btn-festive ${hasLivePeople ? 'btn-pine' : 'btn-cream'} btn-dest-browse" style="flex:1;min-height:44px;font-size:13.5px">${primaryVisitLabel}</button>
                <button type="button" class="btn-festive btn-brass btn-dest-invite" style="flex:1;min-height:44px;font-size:13.5px">📣 Invite Family</button>
              </div>
              <div class="map-action-row">
                <button type="button" class="btn-festive btn-cream btn-dest-card" style="flex:1;min-height:40px;font-size:12.5px">📸 Card Here</button>
                ${
                  isNashville
                    ? '<button type="button" class="btn-festive btn-pine btn-dest-feud" style="min-height:40px;font-size:12.5px">🎯 Feud</button>'
                    : ''
                }
                <button type="button" class="btn-festive btn-cream btn-dest-move-group" style="flex:1;min-height:40px;font-size:12px" title="Show this spot on the living room TV">📺 Show on TV</button>
              </div>
            </div>
            ${
              parent.rooms.length
                ? `<div class="map-nested-rooms">
                     <div class="map-nested-label">🚪 Cozy Rooms Inside (${parent.rooms.length} ${parent.rooms.length === 1 ? 'room' : 'rooms'})</div>
                     <div class="map-nested-room-list"></div>
                   </div>`
                : ''
            }
          </div>
        `;

        card.querySelectorAll('.fux-expand-people-btn').forEach((btn) => {
          btn.onclick = () => {
            const target = card.querySelector(`[data-expanded-for="${btn.dataset.expandKey}"]`);
            if (!target) return;
            const opening = target.classList.contains('is-hidden');
            target.classList.toggle('is-hidden', !opening);
            btn.setAttribute('aria-expanded', opening ? 'true' : 'false');
          };
        });

        card.querySelector('.btn-dest-browse').onclick = () => openMapLocalPreview(parent);
        card.querySelector('.btn-dest-invite').onclick = () => openInviteForLocation(parent);
        card.querySelector('.btn-dest-card').onclick = () => openCardForLocation(parent);
        card.querySelector('.btn-dest-move-group').onclick = () => moveSharedFamilySpot(parent);
        const feudBtn = card.querySelector('.btn-dest-feud');
        if (feudBtn) feudBtn.onclick = () => switchTab('feud');

        const roomsWrap = card.querySelector('.map-nested-room-list');
        if (roomsWrap) {
          for (const rm of parent.rooms) {
            const rmCur = isSpotMatch(rm);
            const rmYou = myInteriorId && myInteriorId === rm.interiorId;
            const rmPresence = locPresence?.rooms?.[rm.interiorId] || null;
            const rmLive = rmPresence?.activePeople || [];
            const rmCount = Number(rmPresence?.activeCount || 0) + Number(rmPresence?.spectatorCount || 0);
            const rmAvatars = rmLive.length ? window.FamilySocial?.renderAvatarStackHtml?.(rmLive, 3) || '' : '';
            const rmSubText =
              rmLive.length > 0
                ? `🟢 ${window.FamilySocial?.formatNamesShort?.(rmLive, 2) || `${rmLive.length} here`}`
                : rmYou
                  ? '📍 You are inside'
                  : 'Cozy room';
            const row = document.createElement('div');
            row.className = `map-nested-room-row${rmCount > 0 || rmCur || rmYou ? ' is-current' : ''}`;
            row.innerHTML = `
              <div class="map-nested-room-info">
                <img class="map-nested-room-thumb" src="${escHtml(rm.img)}" alt="${escHtml(rm.shortName)}" loading="lazy" />
                <div style="min-width:0">
                  <span class="map-nested-room-name">${rm.emoji} ${escHtml(rm.shortName)}</span>
                  <div style="display:flex;align-items:center;gap:5px;font-size:11.5px;color:${rmCount > 0 ? '#145232' : 'var(--ink-soft)'};font-weight:${rmCount > 0 ? '800' : '600'}">
                    ${rmAvatars}
                    <span>${escHtml(rmSubText)}</span>
                  </div>
                </div>
              </div>
              <div class="map-nested-room-btns">
                <button type="button" class="map-room-mini-btn ${rmCount > 0 ? 'is-move' : ''} btn-room-browse" style="min-height:38px" title="${rmCount > 0 ? 'Join family in this room' : 'Visit this room'}">${rmCount > 0 ? '👋 Join' : '🎄 Visit'}</button>
                <button type="button" class="map-room-mini-btn btn-room-invite" style="min-height:38px" title="Invite family to this room">📣</button>
                <button type="button" class="map-room-mini-btn btn-room-card" style="min-height:38px" title="Make a Christmas card in this room">📸</button>
              </div>
            `;
            row.querySelector('.btn-room-browse').onclick = () => openMapLocalPreview(rm);
            row.querySelector('.btn-room-invite').onclick = () => openInviteForLocation(rm);
            row.querySelector('.btn-room-card').onclick = () => openCardForLocation(rm);
            roomsWrap.appendChild(row);
          }
        }

        listEl.appendChild(card);
      }

      grid.appendChild(sec);
    });
  }

  // =========================================================================
  // Play, Targeted Snowballs, Talking Video, 3D Toy & Wardrobe Closet
  // =========================================================================
  const seenSnowballEventIds = new Set();
  let pendingFailedSnowball = null;
  let snowballInFlight = false;

  function markSnowballSeen(eventId) {
    if (!eventId) return false;
    if (seenSnowballEventIds.has(eventId)) return true;
    seenSnowballEventIds.add(eventId);
    if (seenSnowballEventIds.size > 80) {
      const first = seenSnowballEventIds.values().next().value;
      if (first) seenSnowballEventIds.delete(first);
    }
    return false;
  }

  function getOnlineCharIdSet() {
    const list = Array.isArray(latestPresence?.onlineChars) ? latestPresence.onlineChars : [];
    return new Set(list.map((c) => c.id || c.charId).filter(Boolean));
  }

  function clearSnowballRetryBanner() {
    pendingFailedSnowball = null;
    const row = document.getElementById('snowball-retry-row');
    if (row) row.classList.add('is-hidden');
  }

  function showSnowballRetryBanner(message, retryCtx) {
    pendingFailedSnowball = retryCtx || null;
    const row = document.getElementById('snowball-retry-row');
    const msgEl = document.getElementById('snowball-retry-msg');
    const btn = document.getElementById('btn-snowball-retry');
    if (msgEl) msgEl.textContent = message || 'Snowball could not be delivered.';
    if (btn) btn.style.display = retryCtx ? '' : 'none';
    if (row) row.classList.remove('is-hidden');
  }

  function renderSnowballTargets() {
    const wrap = document.getElementById('snowball-targets');
    if (!wrap) return;
    wrap.innerHTML = '';

    const onlineSet = getOnlineCharIdSet();
    const sender = allCharacters.find((c) => c.id === activeCharId) || null;

    const peopleOptions = [];
    for (const c of allCharacters) {
      if (c.id === activeCharId) continue;
      const isOnline = onlineSet.has(c.id);
      peopleOptions.push({
        id: c.id,
        name: c.name,
        short: c.name,
        isPet: c.subjectType === 'pet',
        isOnline,
        kind: 'char',
      });
    }
    // Sort online family members first so live opponents are unmistakable!
    peopleOptions.sort((a, b) => Number(b.isOnline) - Number(a.isOnline));

    const options = [
      { id: '', name: 'Anyone', short: 'Anyone', isOnline: false, kind: 'random' },
      ...peopleOptions,
      { id: 'frosty', name: 'Frosty', short: 'Frosty', isOnline: false, kind: 'npc' },
    ];

    // Never silently rewrite an explicit target if it is still valid; only reset if removed
    if (snowballTargetId && !options.some((o) => o.id === snowballTargetId)) {
      snowballTargetId = '';
    }
    const chosen = options.find((o) => o.id === snowballTargetId) || options[0];

    const fireBtn = document.getElementById('btn-targeted-snowball');
    const hintEl = document.getElementById('snowball-delivery-hint');

    if (fireBtn && !snowballInFlight) {
      if (!sender) {
        fireBtn.textContent = '🙋 Pick Your Character First to Throw!';
      } else {
        fireBtn.textContent = `❄️ Throw Snowball at ${chosen.short}!`;
      }
    }

    if (hintEl) {
      hintEl.className = 'snowball-delivery-hint';
      if (!sender) {
        hintEl.classList.add('is-offline');
        hintEl.textContent = '⚠️ Select or claim your character first so everyone knows who threw the snowball!';
      } else if (chosen.kind === 'npc') {
        hintEl.classList.add('is-live');
        hintEl.textContent = '⛄ Target practice with Frosty the Snowman (works anytime!).';
      } else if (chosen.kind === 'random') {
        const onlineOthers = peopleOptions.filter((o) => o.isOnline).length;
        hintEl.textContent =
          onlineOthers > 0
            ? `🎲 Surprise target! (${onlineOthers} family ${onlineOthers === 1 ? 'member is' : 'members are'} online live right now.)`
            : '🎲 Surprise target in the village! (Or pick someone specific above.)';
      } else if (chosen.isOnline) {
        hintEl.classList.add('is-live');
        hintEl.textContent = `🟢 ${chosen.name} is online right now — live snowball showdown on both phones!`;
      } else {
        hintEl.classList.add('is-offline');
        hintEl.textContent = `🏠 ${chosen.name} is offline right now — you’ll toss a snowball at ${chosen.name}’s miniature in the village!`;
      }
    }

    for (const opt of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `target-pill${snowballTargetId === opt.id ? ' is-selected' : ''}`;
      b.dataset.targetId = opt.id;
      if (opt.kind === 'char') {
        const dot = document.createElement('span');
        dot.className = `online-dot ${opt.isOnline ? 'is-online' : 'is-offline'}`;
        dot.setAttribute('aria-hidden', 'true');
        b.title = `${opt.name} (${opt.isOnline ? 'Online' : 'Offline'})`;
        b.appendChild(dot);
        b.appendChild(document.createTextNode(`${opt.isPet ? '🐾 ' : ''}${opt.name}`));
        if (!opt.isOnline) {
          const off = document.createElement('small');
          off.style.opacity = '0.72';
          off.textContent = ' (offline)';
          b.appendChild(off);
        }
      } else if (opt.kind === 'npc') {
        b.textContent = '⛄ Frosty';
      } else {
        b.textContent = '🎲 Anyone';
      }
      b.onclick = () => {
        snowballTargetId = opt.id;
        clearSnowballRetryBanner();
        renderSnowballTargets();
      };
      wrap.appendChild(b);
    }
  }

  function renderPlayView(char) {
    if (!char || !catalog) return;
    const isPet = char.subjectType === 'pet';
    const nameEl = document.getElementById('play-kid-name');
    if (nameEl) nameEl.textContent = `${isPet ? '🐾 ' : ''}${char.name}`;

    const heroStage = document.getElementById('play-hero-stage');
    if (heroStage) {
      heroStage.style.backgroundImage = `linear-gradient(180deg, rgba(16, 28, 48, 0.22) 0%, rgba(16, 28, 48, 0.08) 65%, rgba(255, 250, 242, 0.12) 100%), url('/assets/scenes/village.jpg')`;
    }
    const heroImg = document.getElementById('play-hero-img');
    if (heroImg) heroImg.src = (char.frames && char.frames.idle) || char.heroUrl || '';

    const heroHalo = document.getElementById('play-hero-halo');
    if (heroHalo) heroHalo.classList.toggle('is-hidden', !char.inMemoryHalo);

    const badge = document.getElementById('play-status-badge');
    if (badge) {
      badge.textContent =
        char.sheetStatus === 'generating'
          ? '✨ Finishing 4 animated poses (~12s)...'
          : char.inMemoryHalo
            ? '😇 Remembered with Love • Live in Village'
            : char.sheetStatus === 'ready'
              ? '✨ Animated & Live Across Every Screen'
              : '🎄 Live in Holiday World';
    }

    // 4-pose LOCAL PREVIEW thumbnail strip (explicitly distinct from live actions!)
    const strip = document.getElementById('play-pose-strip');
    const poseHeader = document.getElementById('play-pose-header');
    if (strip) {
      strip.innerHTML = '';
      const poses = isPet
        ? [['idle', 'Sit Look'], ['wave', 'Paw Look'], ['dance', 'Hop Look'], ['snowball', 'Fetch Look']]
        : [['idle', 'Smile'], ['wave', 'Wave Look'], ['dance', 'Dance Look'], ['snowball', 'Throw Look']];

      const hasMultiPoses = Boolean(char.frames && Object.keys(char.frames).length > 1);
      if (poseHeader) poseHeader.classList.toggle('is-hidden', !hasMultiPoses);

      if (hasMultiPoses) {
        poses.forEach(([key, label], idx) => {
          if (!char.frames[key]) return;
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `pose-btn${idx === 0 ? ' is-active' : ''}`;
          b.title = key === 'snowball'
            ? 'Preview throwing pose locally (tap “Throw Snowball” below to actually throw!)'
            : `Preview ${label} locally`;
          b.innerHTML = `<img src="${char.frames[key]}" alt="${label}" /><span>${label}</span>`;
          b.onclick = () => {
            if (heroImg) heroImg.src = char.frames[key];
            strip.querySelectorAll('.pose-btn').forEach((x) => x.classList.toggle('is-active', x === b));
            if (key === 'snowball') {
              showStatus('play-status', '👀 That’s a pose preview! Tap “❄️ Throw Snowball” right below to throw one live.', false);
            }
          };
          strip.appendChild(b);
        });
      }
    }

    renderSnowballTargets();

    const safeFileName = String(char.name || 'holiday').replace(/[^a-z0-9-_]+/gi, '_');
    const saveHeroBtn = document.getElementById('btn-save-hero-png');
    if (saveHeroBtn) {
      const pngSrc = char.hiResHeroUrl || char.heroUrl || '';
      saveHeroBtn.href = pngSrc;
      saveHeroBtn.download = `${safeFileName}-2k.png`;
      saveHeroBtn.style.display = pngSrc ? 'flex' : 'none';
    }
    const playKeepsakeLink = document.getElementById('link-play-keepsake');
    if (playKeepsakeLink) {
      playKeepsakeLink.href =
        villageSlug === 'holiday-village' ? '/book' : `/v/${encodeURIComponent(villageSlug)}/book`;
    }

    const privWrap = document.getElementById('play-privacy-controls');
    if (privWrap) {
      const canManage = Boolean(latestIsHost || char.canDelete || char.isOwner);
      privWrap.style.display = canManage ? 'block' : 'none';
      const purgeBtn = document.getElementById('btn-purge-sources');
      if (purgeBtn) {
        purgeBtn.style.display = char.sourcePhotosPurgedAt ? 'none' : 'inline-flex';
      }
    }

    // Talking / Living Movie Slot
    const vidSlot = document.getElementById('slot-living-video');
    const vidBtn = document.getElementById('btn-forge-video');
    const saveVidLink = document.getElementById('link-save-living-video');
    if (vidSlot && vidBtn) {
      vidSlot.innerHTML = '';
      const bestVideo = char.talkingVideoUrl || char.livingVideoUrl;
      if (bestVideo) {
        const v = document.createElement('video');
        v.src = bestVideo;
        v.controls = true;
        v.loop = true;
        v.playsInline = true;
        vidSlot.appendChild(v);
        vidBtn.disabled = false;
        vidBtn.textContent = '🎬 Premiere on TV!';
        vidBtn.onclick = () => sendAction('spotlight-video');
        if (saveVidLink) {
          saveVidLink.href = bestVideo;
          saveVidLink.download = `${safeFileName}-1080p-movie.mp4`;
          saveVidLink.style.display = 'inline-flex';
        }
      } else if (char.livingVideoStatus === 'generating' || char.talkingVideoStatus === 'generating') {
        vidSlot.innerHTML = '<div style="padding:18px 8px;font-size:12px">✨ Creating 1080p stop-motion clip w/ audio...</div>';
        vidBtn.disabled = true;
        vidBtn.textContent = '✨ Generating...';
        if (saveVidLink) saveVidLink.style.display = 'none';
      } else {
        vidSlot.innerHTML = '<div style="padding:14px 8px;font-size:11.5px;opacity:0.85">Auto 5s 1080p HD clip w/ festive music!</div>';
        vidBtn.disabled = false;
        vidBtn.textContent = '🎬 Auto Holiday Movie';
        vidBtn.onclick = triggerLivingVideo;
        if (saveVidLink) saveVidLink.style.display = 'none';
      }
    }

    // 3D Clay Toy Slot (hide creation cleanly when 3D sculpting is off, while preserving any existing 3D keepsake!)
    const m3dSlot = document.getElementById('slot-model-3d');
    const m3dBtn = document.getElementById('btn-forge-3d');
    const save3dLink = document.getElementById('link-save-model-3d');
    const m3dBox = document.getElementById('box-model-3d') || (m3dSlot ? m3dSlot.closest('.magic-box') : null);
    const m3dCap = latestFamilyCapabilities?.models3d || null;
    const hide3dCreation = Boolean(m3dCap && !m3dCap.allowed && !char.model3dUrl);
    if (m3dBox) m3dBox.style.display = hide3dCreation ? 'none' : '';
    if (m3dSlot && m3dBtn) {
      m3dSlot.innerHTML = '';
      if (char.model3dUrl) {
        if (!window.__hwModelViewerRequested && !customElements.get('model-viewer')) {
          window.__hwModelViewerRequested = true;
          const s = document.createElement('script');
          s.type = 'module';
          s.src = 'https://unpkg.com/@google/model-viewer/dist/model-viewer.min.js';
          document.head.appendChild(s);
        }
        const mv = document.createElement('model-viewer');
        mv.setAttribute('src', char.model3dUrl);
        mv.setAttribute('camera-controls', '');
        mv.setAttribute('auto-rotate', '');
        mv.setAttribute('shadow-intensity', '1');
        m3dSlot.appendChild(mv);
        m3dBtn.disabled = false;
        m3dBtn.textContent = '🧊 Show 3D on TV!';
        m3dBtn.onclick = () => sendAction('spotlight-3d');
        if (save3dLink) {
          save3dLink.href = char.model3dUrl;
          save3dLink.download = `${safeFileName}-3d.glb`;
          save3dLink.style.display = 'inline-flex';
        }
      } else if (char.model3dStatus === 'generating') {
        m3dSlot.innerHTML = '<div style="padding:18px 8px;font-size:12px">✨ Sculpting 360° 3D figurine (~30s)...</div>';
        m3dBtn.disabled = true;
        m3dBtn.textContent = '✨ Sculpting...';
        if (save3dLink) save3dLink.style.display = 'none';
      } else if (!hide3dCreation) {
        m3dSlot.innerHTML = '<div style="padding:14px 8px;font-size:11.5px;opacity:0.85">Real 3D figurine you can spin &amp; download (.glb)!</div>';
        m3dBtn.disabled = false;
        m3dBtn.textContent = '🧊 Sculpt 3D Toy!';
        m3dBtn.onclick = trigger3dModel;
        if (save3dLink) save3dLink.style.display = 'none';
      }
    }

    // Owner Height & Independent Memorial Halo Settings (canonical scale-metrics.js schema!)
    renderOwnerHeightEditor(char);
    const haloToggle = document.getElementById('owner-halo-toggle');
    if (haloToggle) haloToggle.checked = Boolean(char.inMemoryHalo);

    renderReelStudio(char);
    renderAiVoiceStudio(char);
    renderSavedWardrobe(char);
    renderPlayLookComposer(char);

    renderPhrases(isPet);

    renderZoneRow('play-zones', char.zone, async (zoneId) => {
      const res = await fetch(`/api/characters/${encodeURIComponent(char.id)}?village=${encodeURIComponent(villageSlug)}`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ village: villageSlug, zone: zoneId }),
      });
      const data = await res.json();
      if (data.character) {
        upsertChar(data.character);
        renderPlayView(data.character);
      }
    });

    applyFamilyOwnershipUi(char);
  }

  // Per-character draft caches so live WebSocket updates NEVER wipe user edits!
  const ownerHeightDrafts = {};
  const playLookDrafts = {};

  function setInlineEditStatus(elId, msg, tone = '') {
    const el = document.getElementById(elId);
    if (!el) return;
    el.textContent = msg || '';
    el.classList.remove('is-error', 'is-busy', 'is-success');
    if (msg && tone) el.classList.add(`is-${tone}`);
  }

  function getOrSyncOwnerHeightDraft(char) {
    const isPet = char.subjectType === 'pet';
    const hm = char.heightMeta || null;
    const sig = JSON.stringify(hm || null);
    const existing = ownerHeightDrafts[char.id];
    if (existing && existing.serverSig === sig && existing.dirty) {
      return existing;
    }
    if (existing && existing.serverSig === sig) {
      return existing;
    }
    let mode = 'preset';
    let preset = 'typical_adult';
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

    const rec = { mode, preset, feet, inches, cm, petSize, serverSig: sig, dirty: false };
    ownerHeightDrafts[char.id] = rec;
    return rec;
  }

  function renderOwnerHeightEditor(char) {
    const isPet = char.subjectType === 'pet';
    const hDraft = getOrSyncOwnerHeightDraft(char);

    const savedPill = document.getElementById('owner-height-saved-pill');
    if (savedPill) {
      savedPill.textContent = `Saved: ${formatCanonicalHeightLabel(char.heightMeta, isPet)}`;
    }

    const personWrap = document.getElementById('owner-person-height-wrap');
    const petWrap = document.getElementById('owner-pet-size-wrap');
    if (personWrap) personWrap.classList.toggle('is-hidden', isPet);
    if (petWrap) petWrap.classList.toggle('is-hidden', !isPet);

    if (isPet) {
      const petGrid = document.getElementById('owner-pet-sizes');
      if (petGrid) {
        petGrid.innerHTML = '';
        for (const p of getPetSizePresets()) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `height-preset-pill${hDraft.petSize === p.id ? ' is-selected' : ''}`;
          b.innerHTML = `${escHtml(p.label)}${p.sub ? `<small>${escHtml(p.sub)}</small>` : ''}`;
          b.onclick = () => {
            hDraft.petSize = p.id;
            hDraft.dirty = true;
            renderOwnerHeightEditor(char);
          };
          petGrid.appendChild(b);
        }
      }
      const saveBtn = document.getElementById('btn-owner-save-height');
      if (saveBtn) saveBtn.textContent = '🐾 Save Pet Size Live';
      return;
    }

    const saveBtn = document.getElementById('btn-owner-save-height');
    if (saveBtn) saveBtn.textContent = '📏 Save Height Live';

    document.querySelectorAll('.owner-height-mode-btn').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.ownerHmode === hDraft.mode);
    });

    const presetGrid = document.getElementById('owner-height-presets');
    const ftinRow = document.getElementById('owner-height-ftin');
    const cmWrap = document.getElementById('owner-height-cm-wrap');
    if (presetGrid) presetGrid.classList.toggle('is-hidden', hDraft.mode !== 'preset');
    if (ftinRow) ftinRow.classList.toggle('is-hidden', hDraft.mode !== 'ftin');
    if (cmWrap) cmWrap.classList.toggle('is-hidden', hDraft.mode !== 'cm');

    if (presetGrid) {
      presetGrid.innerHTML = '';
      for (const p of getHeightPresets()) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `height-preset-pill${hDraft.preset === p.id ? ' is-selected' : ''}`;
        b.innerHTML = `${escHtml(p.label)}${p.sub ? `<small>${escHtml(p.sub)}</small>` : ''}`;
        b.onclick = () => {
          hDraft.preset = p.id;
          hDraft.dirty = true;
          renderOwnerHeightEditor(char);
        };
        presetGrid.appendChild(b);
      }
    }

    const ftSel = document.getElementById('owner-height-ft');
    const inSel = document.getElementById('owner-height-in');
    const cmInp = document.getElementById('owner-height-cm');
    if (ftSel && document.activeElement !== ftSel) ftSel.value = String(hDraft.feet);
    if (inSel && document.activeElement !== inSel) inSel.value = String(hDraft.inches);
    if (cmInp && document.activeElement !== cmInp) cmInp.value = String(hDraft.cm || '');
  }

  function buildOwnerHeightPayload(char) {
    const isPet = char.subjectType === 'pet';
    const hDraft = getOrSyncOwnerHeightDraft(char);
    if (isPet) {
      return { mode: 'pet', petSize: hDraft.petSize || 'medium' };
    }
    if (hDraft.mode === 'ftin') {
      const ft = Number(document.getElementById('owner-height-ft')?.value ?? hDraft.feet);
      const inc = Number(document.getElementById('owner-height-in')?.value ?? hDraft.inches);
      return { mode: 'imperial', feet: ft, inches: inc };
    }
    if (hDraft.mode === 'cm') {
      const cm = Number(document.getElementById('owner-height-cm')?.value ?? hDraft.cm);
      if (!Number.isFinite(cm) || cm < 70 || cm > 220) {
        throw new Error('Please enter a height between 70 and 220 cm.');
      }
      return { mode: 'metric', cm: Math.round(cm) };
    }
    if (!hDraft.preset || hDraft.preset === 'skip') {
      return { mode: 'skip' };
    }
    return { mode: 'preset', preset: hDraft.preset };
  }

  async function saveOwnerHeight() {
    if (!activeCharId) return;
    const ch = allCharacters.find((c) => c.id === activeCharId);
    if (!ch) return;
    const btn = document.getElementById('btn-owner-save-height');
    let heightMeta;
    try {
      heightMeta = buildOwnerHeightPayload(ch);
    } catch (valErr) {
      setInlineEditStatus('owner-height-status', `⚠️ ${valErr.message}`, 'error');
      return;
    }
    if (btn) btn.disabled = true;
    setInlineEditStatus('owner-height-status', `Saving ${ch.name}’s height live...`, 'busy');
    try {
      // Send ONLY heightMeta — NEVER overwrite or touch inMemoryHalo!
      const res = await fetch(`/api/characters/${encodeURIComponent(activeCharId)}?village=${encodeURIComponent(villageSlug)}`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ village: villageSlug, heightMeta }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save height');
      if (data.character) {
        delete ownerHeightDrafts[data.character.id];
        upsertChar(data.character);
        renderPlayView(data.character);
      }
      const label = formatCanonicalHeightLabel(data.character?.heightMeta || heightMeta, ch.subjectType === 'pet');
      setInlineEditStatus('owner-height-status', `✅ Saved! ${ch.name} is set to ${label} live across the village.`, 'success');
    } catch (err) {
      setInlineEditStatus('owner-height-status', `⚠️ ${err.message}`, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function saveOwnerHalo() {
    if (!activeCharId) return;
    const ch = allCharacters.find((c) => c.id === activeCharId);
    if (!ch) return;
    const toggle = document.getElementById('owner-halo-toggle');
    const inMemoryHalo = Boolean(toggle?.checked);
    if (toggle) toggle.disabled = true;
    setInlineEditStatus('owner-height-status', `Updating memorial halo for ${ch.name}...`, 'busy');
    try {
      // Send ONLY inMemoryHalo — NEVER touch or overwrite heightMeta!
      const res = await fetch(`/api/characters/${encodeURIComponent(activeCharId)}?village=${encodeURIComponent(villageSlug)}`, {
        method: 'PATCH',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ village: villageSlug, inMemoryHalo }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update memorial halo');
      if (data.character) {
        upsertChar(data.character);
        renderPlayView(data.character);
      }
      setInlineEditStatus(
        'owner-height-status',
        inMemoryHalo
          ? `😇 Gentle golden halo added for ${ch.name} (height unchanged).`
          : `✨ Memorial halo turned off for ${ch.name} (height unchanged).`,
        'success'
      );
    } catch (err) {
      if (toggle) toggle.checked = Boolean(ch.inMemoryHalo);
      setInlineEditStatus('owner-height-status', `⚠️ ${err.message}`, 'error');
    } finally {
      if (toggle) toggle.disabled = false;
    }
  }

  function getOrCreatePlayLookDraft(char) {
    let d = playLookDrafts[char.id];
    if (!d) {
      d = {
        styleId: char.styleId || 'mix',
        outfitId: char.outfitId,
        customNotes: char.customNotes || '',
        pendingPreview: null,
        busy: false,
        statusMsg: '',
        statusTone: '',
        notesDirty: false,
      };
      playLookDrafts[char.id] = d;
    }
    return d;
  }

  function collectUniqueWardrobeLooks(char) {
    const byHero = new Map();
    const entries = Object.entries(char.wardrobe || {});
    for (const [key, val] of entries) {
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

  function renderSavedWardrobe(char) {
    const strip = document.getElementById('play-saved-wardrobe');
    if (!strip) return;
    const looks = collectUniqueWardrobeLooks(char);
    const outfits = getOutfitsFor(char.subjectType || 'person');
    const lookDraft = getOrCreatePlayLookDraft(char);
    strip.innerHTML = '';
    for (const lk of looks) {
      const isActive = lk.heroUrl === char.heroUrl;
      const stObj = (catalog?.styles || []).find((s) => s.id === lk.styleId);
      const outObj = outfits.find((o) => o.id === lk.outfitId);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `saved-look-card${isActive ? ' is-active' : ''}`;
      card.disabled = Boolean(lookDraft.busy || isActive);
      card.innerHTML = `
        <span class="saved-look-pill">${isActive ? '✓ Active' : 'Instant Switch'}</span>
        <img class="saved-look-thumb" src="${escHtml(lk.heroUrl)}" alt="${escHtml(outObj?.name || lk.outfitId)}" />
        <span class="saved-look-label">${escHtml(outObj?.name || lk.outfitId)}</span>
        <span class="saved-look-notes">${escHtml(stObj?.name || lk.styleId)}${lk.customNotes ? ` · "${escHtml(lk.customNotes)}"` : ''}</span>
      `;
      if (!isActive) {
        card.onclick = () => restoreSavedWardrobeLook(char.id, lk.lookKey, lk.heroUrl, outObj?.name || lk.outfitId);
      }
      strip.appendChild(card);
    }
  }

  function renderPlayLookComposer(char) {
    const isPet = char.subjectType === 'pet';
    const lookDraft = getOrCreatePlayLookDraft(char);
    const outfits = getOutfitsFor(char.subjectType || 'person');
    const curStyleObj = (catalog?.styles || []).find((s) => s.id === (char.styleId || 'mix'));
    const curOutObj = outfits.find((o) => o.id === char.outfitId);

    const curBar = document.getElementById('play-look-current-bar');
    if (curBar) {
      curBar.innerHTML = `
        <img src="${escHtml((char.frames && char.frames.idle) || char.heroUrl || '')}" alt="${escHtml(char.name)}" />
        <div class="look-current-summary-text">
          <strong>Current Look:</strong> ${escHtml(curStyleObj?.name || char.styleId || '')} · ${escHtml(curOutObj?.name || char.outfitId || '')}
          ${char.customNotes ? `<br/><span style="color:var(--ink-soft)">Custom details: “${escHtml(char.customNotes)}”</span>` : ''}
        </div>
      `;
    }

    // 1. Style selector (draft selection — does NOT immediately overwrite character!)
    renderPlayStyles(char);

    // 2. Outfit selector (draft selection — does NOT immediately overwrite character!)
    const outfitsEl = document.getElementById('play-outfits');
    if (outfitsEl) {
      outfitsEl.innerHTML = '';
      for (const o of outfits) {
        const b = document.createElement('button');
        b.type = 'button';
        b.disabled = Boolean(lookDraft.busy);
        b.className = `picker-tile${lookDraft.outfitId === o.id ? ' is-selected' : ''}`;
        b.innerHTML = `
          <span class="tile-emoji">${o.emoji}</span>
          <span class="tile-name">${escHtml(o.name)}</span>
        `;
        b.onclick = () => {
          lookDraft.outfitId = o.id;
          renderPlayLookComposer(char);
        };
        outfitsEl.appendChild(b);
      }
    }

    // 3. Multiline Custom Tailor textarea (preserves draft across live WS updates!)
    const customNotesInput = document.getElementById('play-custom-notes');
    const notesCount = document.getElementById('play-custom-notes-count');
    if (customNotesInput) {
      if (document.activeElement !== customNotesInput && customNotesInput.value !== lookDraft.customNotes) {
        customNotesInput.value = lookDraft.customNotes;
      }
      customNotesInput.disabled = Boolean(lookDraft.busy);
      customNotesInput.placeholder = isPet
        ? 'Add fun pet details — e.g. red plaid bandana, tiny brass bell collar, favorite tennis ball, natural coat...'
        : 'Add fun custom details — e.g. blue scarf, round glasses, striped mittens, knit beanie, acoustic guitar...';
      if (notesCount) notesCount.textContent = `${customNotesInput.value.length} / 500`;
    }

    const previewBtn = document.getElementById('btn-preview-new-look');
    if (previewBtn) {
      previewBtn.disabled = Boolean(lookDraft.busy);
      previewBtn.textContent = lookDraft.busy ? '✨ Creating Your Preview...' : '✨ Preview New Look';
    }

    setInlineEditStatus('play-look-status', lookDraft.statusMsg, lookDraft.statusTone);

    // 4. Before & After Review Card
    const reviewEl = document.getElementById('play-look-review');
    if (reviewEl) {
      if (lookDraft.pendingPreview && lookDraft.pendingPreview.heroUrl) {
        const p = lookDraft.pendingPreview;
        reviewEl.classList.remove('is-hidden');
        const beforeImg = document.getElementById('play-compare-before-img');
        const afterImg = document.getElementById('play-compare-after-img');
        const beforeCap = document.getElementById('play-compare-before-cap');
        const afterCap = document.getElementById('play-compare-after-cap');
        if (beforeImg) beforeImg.src = (char.frames && char.frames.idle) || char.heroUrl || '';
        if (afterImg) afterImg.src = p.heroUrl;
        if (beforeCap) beforeCap.textContent = `${curStyleObj?.name || char.styleId || ''} · ${curOutObj?.name || char.outfitId || ''}`;
        if (afterCap) afterCap.textContent = `${p.styleName || p.styleId} · ${p.outfitName || p.outfitId}${p.customNotes ? ` · “${p.customNotes.slice(0, 60)}${p.customNotes.length > 60 ? '…' : ''}”` : ''}`;
        ['btn-keep-look', 'btn-try-again-look', 'btn-cancel-look'].forEach((id) => {
          const btn = document.getElementById(id);
          if (btn) btn.disabled = Boolean(lookDraft.busy);
        });
      } else {
        reviewEl.classList.add('is-hidden');
      }
    }
  }

  function applyFamilyOwnershipUi(char) {
    const canEdit = !latestFamilyGateEnabled || Boolean(latestIsHost || char.isOwner);
    const pill = document.getElementById('play-owner-state-pill');
    const claimTopBtn = document.getElementById('btn-claim-this-char');
    const ownerStudio = document.getElementById('play-owner-studio');
    const upsellCard = document.getElementById('play-claim-upsell-card');
    const upsellText = document.getElementById('play-claim-upsell-text');
    const upsellBtn = document.getElementById('btn-claim-upsell');

    if (pill) {
      pill.classList.remove('is-owned', 'is-pending');
      if (char.isOwner || latestIsHost) {
        pill.textContent = char.isOwner ? '👑 Your Character' : '👑 Host Access';
        pill.classList.add('is-owned');
      } else if (char.claimPendingByMe) {
        pill.textContent = '⏳ Claim Sent to Host';
        pill.classList.add('is-pending');
      } else {
        pill.textContent = '🎭 Guest Play Mode';
      }
    }

    const showClaimCta = Boolean(latestFamilyGateEnabled && !canEdit && !char.claimPendingByMe);
    if (claimTopBtn) claimTopBtn.classList.toggle('is-hidden', !showClaimCta);

    // CLEAN SEPARATION: HIDE unavailable owner-only controls instead of showing disabled greyed-out buttons!
    if (ownerStudio) ownerStudio.classList.toggle('is-hidden', !canEdit);
    if (upsellCard) {
      upsellCard.classList.toggle('is-hidden', canEdit);
      if (!canEdit && upsellText) {
        const safeName = escHtml(char.name || 'this character');
        if (char.claimPendingByMe) {
          upsellText.innerHTML = `⏳ <strong>Claim sent to the host for ${safeName}!</strong> You can wave, dance, throw snowballs, explore the village, play Holiday Feud, and make holiday cards right now. As soon as the host approves, this phone will automatically unlock outfit changes, height, golden halos, and voice greetings!`;
          if (upsellBtn) upsellBtn.classList.add('is-hidden');
        } else {
          upsellText.innerHTML = `🎭 <strong>Playing as ${safeName}:</strong> You can wave, dance, throw snowballs, explore the village, play Holiday Feud, and make holiday cards right now! Is this you (or your child / pet)? Tap below so the host can unlock outfits, height, halos, and voice greetings on your phone.`;
          if (upsellBtn) upsellBtn.classList.remove('is-hidden');
        }
      }
    }
  }

  function renderAiVoiceStudio(char) {
    const section = document.getElementById('ai-voice-section');
    const pillsEl = document.getElementById('ai-voice-pills');
    const inputEl = document.getElementById('ai-voice-text');
    if (!section || !pillsEl) return;

    const voices = catalog?.aiVoices || [];
    if (!voices.length || (latestPolicy && !latestPolicy.allowElevenLabsTts)) {
      section.style.display = 'none';
      return;
    }
    section.style.display = '';

    if (!aiVoiceTouched) {
      selectedAiVoice = char.subjectType === 'pet' ? 'pup' : 'cowboy';
    }
    if (inputEl) {
      inputEl.placeholder =
        char.subjectType === 'pet'
          ? `e.g. Merry Christmas! I'm ${char.name} — pass the holiday dog treats!`
          : `e.g. Merry Christmas from ${char.name} in our Holiday World!`;
    }

    pillsEl.innerHTML = '';
    for (const v of voices) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ai-voice-pill${selectedAiVoice === v.id ? ' is-selected' : ''}`;
      b.textContent = `${v.emoji} ${v.name}`;
      b.title = v.desc || v.name;
      b.onclick = () => {
        selectedAiVoice = v.id;
        aiVoiceTouched = true;
        renderAiVoiceStudio(char);
      };
      pillsEl.appendChild(b);
    }
  }

  async function generateAiVoiceTalk(format = 'reel') {
    if (!activeCharId) return;
    const ch = allCharacters.find((c) => c.id === activeCharId);
    const inputEl = document.getElementById('ai-voice-text');
    let text = (inputEl?.value || '').trim();
    if (!text) {
      text =
        ch?.subjectType === 'pet'
          ? `Merry Christmas! I'm ${ch.name}, and I'm on Santa's very good pup list tonight!`
          : `Merry Christmas from ${ch?.name || 'us'} at ${currentPartyTitle}!`;
      if (inputEl) inputEl.value = text;
    }

    const btnReel = document.getElementById('btn-ai-voice-reel');
    const btnTv = document.getElementById('btn-ai-voice-tv');
    const origReel = btnReel.textContent;
    const origTv = btnTv.textContent;
    btnReel.disabled = true;
    btnTv.disabled = true;
    if (format === 'tv') btnTv.textContent = '✨ Voicing & Syncing...';
    else btnReel.textContent = '✨ Voicing & Syncing...';

    showStatus(
      'play-status',
      format === 'tv'
        ? '🗣️ ElevenLabs is voicing your character & syncing a Big TV Premiere (~12s)...'
        : '🗣️ ElevenLabs is voicing your character & crafting a 9:16 TikTok / IG Reel (~12s)...',
      false
    );

    try {
      const res = await fetch(
        `/api/characters/${encodeURIComponent(activeCharId)}/ai-voice-talk?village=${encodeURIComponent(villageSlug)}`,
        {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }, { idempotencyPrefix: 'aivoice' }),
          body: JSON.stringify({
            village: villageSlug,
            text,
            voiceKey: selectedAiVoice,
            format,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create AI talking video');

      if (format === 'reel') activeReelIdx = 0;
      upsertChar(data.character);
      renderPlayView(data.character);
      showStatus(
        'play-status',
        format === 'tv'
          ? `🎬 PREMIERING NOW on the Big TV with ${data.voice?.emoji || '🗣️'} ${data.voice?.name || 'ElevenLabs'} voice!`
          : `🎉 Your 9:16 AI Talking Reel (${data.voice?.emoji || '🗣️'} ${data.voice?.name || 'ElevenLabs'}) is READY above — tap Share to TikTok / IG!`,
        false
      );
      if (format === 'reel') {
        document.getElementById('reel-preview-wrap')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch (err) {
      showStatus('play-status', err.message, true);
    } finally {
      btnReel.disabled = false;
      btnTv.disabled = false;
      btnReel.textContent = origReel;
      btnTv.textContent = origTv;
    }
  }

  function renderReelStudio(char) {
    const vibes = catalog?.reelVibes || [];
    const vibesEl = document.getElementById('reel-vibes');
    vibesEl.innerHTML = '';

    for (const v of vibes) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `reel-vibe-btn${v.featured ? ' is-featured' : ''}${selectedReelVibe === v.id ? ' is-selected' : ''}`;
      b.innerHTML = `<strong>${v.emoji} ${v.name}</strong><small>${v.desc}</small>`;
      b.onclick = () => {
        selectedReelVibe = v.id;
        renderReelStudio(char);
      };
      vibesEl.appendChild(b);
    }

    const activeVibe = vibes.find((v) => v.id === selectedReelVibe) || vibes[0];
    const voiceBar = document.getElementById('reel-voice-bar');
    const voiceStatus = document.getElementById('reel-voice-status');
    if (activeVibe && activeVibe.requiresVoice) {
      voiceBar.classList.remove('is-hidden');
      if (reelVoiceBlob) {
        voiceStatus.textContent = '✅ Fresh 5-sec voice/bark ready for your 9:16 Talking Story!';
      } else if (char.voiceAudioUrl) {
        voiceStatus.textContent = '✅ Saved voice clip ready — or record a fresh 5-sec greeting below!';
      } else {
        voiceStatus.textContent = char.subjectType === 'pet'
          ? '🐾 Tap below to record a 5-sec bark (or silly dog voice) for your vertical Reel!'
          : '🎤 Tap below to record a 5-sec holiday greeting for your vertical Talking Story!';
      }
    } else {
      voiceBar.classList.add('is-hidden');
    }

    const makeBtn = document.getElementById('btn-make-reel');
    if (char.socialReelStatus === 'generating') {
      makeBtn.disabled = true;
      makeBtn.textContent = '✨ Creating 9:16 TikTok / IG Reel (~8s)...';
    } else {
      makeBtn.disabled = false;
      makeBtn.textContent = `📱 Create ${activeVibe ? activeVibe.name : '9:16 Reel'} (~8s)`;
    }

    const reels = Array.isArray(char.socialReels) ? char.socialReels : [];
    const wrap = document.getElementById('reel-preview-wrap');
    if (!reels.length) {
      wrap.classList.add('is-hidden');
      return;
    }

    wrap.classList.remove('is-hidden');
    if (activeReelIdx >= reels.length) activeReelIdx = 0;
    const currentReel = reels[activeReelIdx];
    const player = document.getElementById('reel-video-player');
    if (player.getAttribute('src') !== currentReel.url) {
      player.setAttribute('src', currentReel.url);
    }

    const safeName = String(char.name || 'holiday').replace(/[^a-z0-9-_]+/gi, '_');
    const dlLink = document.getElementById('link-download-reel');
    dlLink.href = currentReel.url;
    dlLink.download = `${safeName}-${currentReel.vibeId || 'reel'}-9x16.mp4`;

    const histEl = document.getElementById('reel-history-row');
    histEl.innerHTML = '';
    if (reels.length > 1) {
      reels.forEach((r, idx) => {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `reel-hist-pill${idx === activeReelIdx ? ' is-active' : ''}`;
        pill.textContent = `${r.emoji || '📱'} ${r.vibeName || 'Reel ' + (idx + 1)}`;
        pill.onclick = () => {
          activeReelIdx = idx;
          renderReelStudio(char);
        };
        histEl.appendChild(pill);
      });
    }
  }

  function renderPlayStyles(char) {
    const el = document.getElementById('play-styles');
    if (!el) return;
    el.innerHTML = '';
    const lookDraft = getOrCreatePlayLookDraft(char);
    const selectedStyle = lookDraft.styleId || char.styleId || 'mix';
    for (const s of catalog.styles) {
      const isFresh = Boolean(s.badge && s.badge.includes('Fresh'));
      const isFeaturedStyle = Boolean(s.featured);
      const b = document.createElement('button');
      b.type = 'button';
      b.disabled = Boolean(lookDraft.busy);
      b.className = `style-tile${isFeaturedStyle ? ' is-alchemy' : isFresh ? ' is-fresh' : ''}${selectedStyle === s.id ? ' is-selected' : ''}`;
      b.innerHTML = `
        <div class="style-pill-badge">${escHtml(s.badge || 'Classic')}</div>
        <strong>${escHtml(s.emoji || '✨')} ${escHtml(s.name)}</strong>
      `;
      b.onclick = () => {
        lookDraft.styleId = s.id;
        renderPlayLookComposer(char);
      };
      el.appendChild(b);
    }
  }

  async function toggleReelVoiceRecord() {
    const btn = document.getElementById('btn-reel-record-voice');
    const fill = document.getElementById('reel-voice-fill');
    if (activeReelRec) {
      activeReelRec.stop();
      return;
    }
    try {
      activeReelRec = await window.HolidayVoiceRecorder.recordVoice({
        maxSeconds: 5.8,
        onTick: (elapsed, max) => {
          btn.textContent = `🔴 Recording ${elapsed.toFixed(1)}s / ${Math.round(max)}s (Tap to Stop)`;
        },
        onLevel: (lvl) => {
          fill.style.width = `${Math.round(lvl * 100)}%`;
        },
      });
      const wavBlob = await activeReelRec.done;
      activeReelRec = null;
      fill.style.width = '0%';
      reelVoiceBlob = wavBlob;
      btn.textContent = '🎤 Re-Record 5-Sec Voice / Bark';
      const ch = allCharacters.find((c) => c.id === activeCharId);
      if (ch) renderReelStudio(ch);
    } catch (err) {
      activeReelRec = null;
      btn.textContent = '🎤 Record Fresh 5-Sec Voice / Bark';
      showStatus('play-status', err.message, true);
    }
  }

  async function generateSocialReel() {
    if (!activeCharId) return;
    const ch = allCharacters.find((c) => c.id === activeCharId);
    const vibe = (catalog?.reelVibes || []).find((v) => v.id === selectedReelVibe);

    if (vibe?.requiresVoice && !reelVoiceBlob && !ch?.voiceAudioUrl) {
      showStatus('play-status', '🎤 Tap "Record Fresh 5-Sec Voice / Bark" right above first for a vertical Talking Story!', true);
      return;
    }

    const btn = document.getElementById('btn-make-reel');
    btn.disabled = true;
    btn.textContent = '✨ Creating 9:16 TikTok / IG Reel (~8-11s)...';
    showStatus('play-status', `📱 Generating your vertical 9:16 ${vibe?.name || 'Holiday Reel'} with synced audio...`, false);

    try {
      const form = new FormData();
      form.append('village', villageSlug);
      form.append('vibeId', selectedReelVibe);
      if (reelVoiceBlob) {
        form.append('audio', reelVoiceBlob, 'reel-voice.wav');
      }

      const res = await fetch(`/api/characters/${encodeURIComponent(activeCharId)}/social-reel?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: authHeaders({}, { idempotencyPrefix: 'reel' }),
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create 9:16 Reel');
      reelVoiceBlob = null;
      activeReelIdx = 0;
      upsertChar(data.character);
      renderPlayView(data.character);
      showStatus('play-status', '🎉 Your 9:16 TikTok / Instagram Reel is READY! Tap "📤 Share to TikTok / IG" below!', false);
    } catch (err) {
      showStatus('play-status', err.message, true);
    } finally {
      const updated = allCharacters.find((c) => c.id === activeCharId);
      if (updated) renderReelStudio(updated);
    }
  }

  async function shareActiveReel() {
    const ch = allCharacters.find((c) => c.id === activeCharId);
    const reels = Array.isArray(ch?.socialReels) ? ch.socialReels : [];
    const reel = reels[activeReelIdx] || reels[0];
    if (!reel) return;

    const btn = document.getElementById('btn-share-reel');
    const safeName = String(ch.name || 'holiday').replace(/[^a-z0-9-_]+/gi, '_');
    const filename = `${safeName}-${reel.vibeId || 'reel'}-9x16.mp4`;
    btn.disabled = true;
    btn.textContent = '⏳ Preparing video...';

    try {
      if (navigator.share && navigator.canShare) {
        const resp = await fetch(reel.url);
        const blob = await resp.blob();
        const file = new File([blob], filename, { type: 'video/mp4' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: `${ch.name} — ${currentPartyTitle} Holiday Reel`,
            text: `Merry Christmas from ${ch.name} at ${currentPartyTitle}! 🎄`,
          });
          showStatus('play-status', '✨ Shared! Post it to TikTok, Instagram Reels/Stories, or group texts!', false);
          return;
        }
      }
      // Graceful fallback for desktop / unsupported browsers: download directly!
      const a = document.createElement('a');
      a.href = reel.url;
      a.download = filename;
      a.click();
      showStatus('play-status', '⬇️ Saved vertical 9:16 MP4 — ready to upload to TikTok or Instagram!', false);
    } catch (err) {
      if (err && err.name !== 'AbortError') {
        const a = document.createElement('a');
        a.href = reel.url;
        a.download = filename;
        a.click();
      }
    } finally {
      btn.disabled = false;
      btn.textContent = '📤 Share to TikTok / IG';
    }
  }

  async function switchOrRerollStyle(styleId, styleName, force = false) {
    if (!activeCharId) return;
    showStatus(
      'play-status',
      force
        ? `🎲 Re-rolling a fresh flattering look in ${styleName} (~12s)...`
        : `🎨 Transforming into ${styleName} (~12s) — keeping your best-day glow!`,
      false
    );
    try {
      const res = await fetch(`/api/characters/${encodeURIComponent(activeCharId)}/style?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }, { idempotencyPrefix: 'style' }),
        body: JSON.stringify({ village: villageSlug, styleId, force }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not switch art style');
      upsertChar(data.character);
      renderPlayView(data.character);
      showStatus('play-status', `✨ Looking amazing in ${styleName}! Updated live on the Big TV!`, false);
    } catch (err) {
      showStatus('play-status', err.message, true);
    }
  }

  function renderPhrases(isPet = false) {
    const el = document.getElementById('play-phrases');
    el.innerHTML = '';
    const list = isPet ? catalog.petPhrases : catalog.phrases;
    for (const phrase of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'phrase-btn';
      b.textContent = phrase;
      b.onclick = () => sendAction('say', phrase);
      el.appendChild(b);
    }
  }

  async function restoreSavedWardrobeLook(charId, lookKey, heroUrl, outfitLabel) {
    const ch = allCharacters.find((c) => c.id === charId);
    if (!ch) return;
    const lookDraft = getOrCreatePlayLookDraft(ch);
    if (lookDraft.busy) return;
    lookDraft.busy = true;
    lookDraft.statusMsg = `👕 Switching to saved ${outfitLabel} look...`;
    lookDraft.statusTone = 'busy';
    renderSavedWardrobe(ch);
    renderPlayLookComposer(ch);
    try {
      const res = await fetch(`/api/characters/${encodeURIComponent(charId)}/look/restore?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ village: villageSlug, lookKey, heroUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not restore saved look');
      if (data.character) {
        lookDraft.styleId = data.character.styleId || lookDraft.styleId;
        lookDraft.outfitId = data.character.outfitId || lookDraft.outfitId;
        lookDraft.customNotes = data.character.customNotes || '';
        lookDraft.statusMsg = `✅ Restored ${outfitLabel} from your wardrobe — live in the village!`;
        lookDraft.statusTone = 'success';
        upsertChar(data.character);
      }
    } catch (err) {
      lookDraft.statusMsg = `⚠️ ${err.message || 'Could not switch wardrobe look'}`;
      lookDraft.statusTone = 'error';
    } finally {
      lookDraft.busy = false;
      const latest = allCharacters.find((c) => c.id === charId);
      if (latest && activeCharId === charId) renderPlayView(latest);
    }
  }

  async function requestLookPreview({ isRetry = false } = {}) {
    if (!activeCharId) return;
    const charId = activeCharId;
    const ch = allCharacters.find((c) => c.id === charId);
    if (!ch) return;
    const lookDraft = getOrCreatePlayLookDraft(ch);
    if (lookDraft.busy) return;

    const inp = document.getElementById('play-custom-notes');
    const customNotes = String(inp ? inp.value : lookDraft.customNotes || '').trim().slice(0, 500);
    lookDraft.customNotes = customNotes;
    const replacePreviewId = isRetry && lookDraft.pendingPreview ? lookDraft.pendingPreview.previewId : '';

    lookDraft.busy = true;
    lookDraft.statusMsg = isRetry
      ? `🔄 Trying a fresh look for ${ch.name} — your current look stays safe until you approve (~15s)...`
      : `✨ Crafting a preview for ${ch.name} — your current look stays safe until you click Keep (~15s)...`;
    lookDraft.statusTone = 'busy';
    renderSavedWardrobe(ch);
    renderPlayLookComposer(ch);

    try {
      const res = await fetch(`/api/characters/${encodeURIComponent(charId)}/look/preview?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }, { idempotencyPrefix: 'lookpreview' }),
        body: JSON.stringify({
          village: villageSlug,
          styleId: lookDraft.styleId || ch.styleId || 'mix',
          outfitId: lookDraft.outfitId || ch.outfitId,
          customNotes,
          force: true,
          replacePreviewId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create look preview');
      if (data.character) upsertChar(data.character);
      lookDraft.pendingPreview = data.preview || null;
      lookDraft.statusMsg = '👀 Preview ready! Compare Before & After below, then choose Keep This Look, Try Again, or Cancel.';
      lookDraft.statusTone = 'success';
    } catch (err) {
      lookDraft.statusMsg = `⚠️ ${err.message || 'Could not create look preview — please try again.'}`;
      lookDraft.statusTone = 'error';
    } finally {
      lookDraft.busy = false;
      const latest = allCharacters.find((c) => c.id === charId);
      if (latest && activeCharId === charId) {
        renderSavedWardrobe(latest);
        renderPlayLookComposer(latest);
        if (lookDraft.pendingPreview) {
          document.getElementById('play-look-review')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    }
  }

  async function applyStagedLookPreview() {
    if (!activeCharId) return;
    const charId = activeCharId;
    const ch = allCharacters.find((c) => c.id === charId);
    if (!ch) return;
    const lookDraft = getOrCreatePlayLookDraft(ch);
    if (lookDraft.busy || !lookDraft.pendingPreview?.previewId) return;

    lookDraft.busy = true;
    lookDraft.statusMsg = `✨ Updating ${ch.name} live across the village & saving your previous look to the wardrobe...`;
    lookDraft.statusTone = 'busy';
    renderPlayLookComposer(ch);

    try {
      const res = await fetch(`/api/characters/${encodeURIComponent(charId)}/look/apply?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          village: villageSlug,
          previewId: lookDraft.pendingPreview.previewId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not apply this look');
      lookDraft.pendingPreview = null;
      if (data.character) {
        lookDraft.styleId = data.character.styleId || lookDraft.styleId;
        lookDraft.outfitId = data.character.outfitId || lookDraft.outfitId;
        lookDraft.customNotes = data.character.customNotes || '';
        upsertChar(data.character);
      }
      lookDraft.statusMsg = `✅ ${ch.name}’s new look is live! Your previous look is saved safely in the Wardrobe above.`;
      lookDraft.statusTone = 'success';
    } catch (err) {
      lookDraft.statusMsg = `⚠️ ${err.message || 'Could not keep this look'}`;
      lookDraft.statusTone = 'error';
    } finally {
      lookDraft.busy = false;
      const latest = allCharacters.find((c) => c.id === charId);
      if (latest && activeCharId === charId) renderPlayView(latest);
    }
  }

  async function cancelStagedLookPreview() {
    if (!activeCharId) return;
    const charId = activeCharId;
    const ch = allCharacters.find((c) => c.id === charId);
    if (!ch) return;
    const lookDraft = getOrCreatePlayLookDraft(ch);
    const previewId = lookDraft.pendingPreview?.previewId || '';
    lookDraft.pendingPreview = null;
    lookDraft.statusMsg = `Cancelled preview — ${ch.name}’s current look was not changed.`;
    lookDraft.statusTone = '';
    renderPlayLookComposer(ch);
    if (previewId) {
      fetch(`/api/characters/${encodeURIComponent(charId)}/look/cancel?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ village: villageSlug, previewId }),
      }).catch(() => {});
    }
  }

  async function triggerLivingVideo() {
    if (!activeCharId) return;
    showStatus('play-status', '🎬 Generating 5-sec Rankin/Bass stop-motion movie (~10s)...', false);
    try {
      const res = await fetch(`/api/characters/${encodeURIComponent(activeCharId)}/living-video?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }, { idempotencyPrefix: 'video' }),
        body: JSON.stringify({ village: villageSlug }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Video failed');
      upsertChar(data.character);
      renderPlayView(data.character);
      showStatus('play-status', '🎬 Movie ready & premiering on TV!', false);
    } catch (err) {
      showStatus('play-status', err.message, true);
    }
  }

  async function trigger3dModel() {
    if (!activeCharId) return;
    showStatus('play-status', '🧊 Sculpting your 360° 3D clay figurine (~30s)...', false);
    try {
      const res = await fetch(`/api/characters/${encodeURIComponent(activeCharId)}/model-3d?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }, { idempotencyPrefix: 'model3d' }),
        body: JSON.stringify({ village: villageSlug }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '3D sculpting failed');
      upsertChar(data.character);
      renderPlayView(data.character);
      showStatus('play-status', '🧊 Your 3D Clay Toy is ready! Drag it with your finger to spin!', false);
    } catch (err) {
      showStatus('play-status', err.message, true);
    }
  }

  async function expandWorldDistrict() {
    const title = document.getElementById('expand-title').value.trim();
    const prompt = document.getElementById('expand-prompt').value.trim() || title;
    const emoji = document.getElementById('expand-emoji').value.trim() || '✨';
    if (!title) {
      showStatus('expand-status', 'Give your new holiday place a name first!', true);
      return;
    }

    const btn = document.getElementById('btn-expand-world');
    btn.disabled = true;
    btn.textContent = '✨ Painting your new 1960s holiday district (~14s)...';
    showStatus('expand-status', 'Nano Banana 3 is expanding the panoramic world...', false);

    try {
      const res = await fetch(`/api/districts/expand?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }, { idempotencyPrefix: 'district' }),
        body: JSON.stringify({ village: villageSlug, title, prompt, emoji }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not expand world');
      catalog.districts = data.districts;
      catalog.zones = data.zones;
      document.getElementById('expand-title').value = '';
      document.getElementById('expand-prompt').value = '';
      renderStudioPickers();
      showStatus('expand-status', `🌍 "${data.district.name}" just joined the world! Swipe right in Live World above to visit it!`, false);
    } catch (err) {
      showStatus('expand-status', err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = '✨ Paint & Add New District (~12s)';
    }
  }

  function generateActionRequestId() {
    return `act-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  async function sendAction(action, text, targetId, opts = {}) {
    if (!activeCharId) {
      return {
        ok: false,
        status: 0,
        code: 'NO_SENDER',
        retryable: false,
        error: 'Pick or claim your character first before playing!',
      };
    }
    const sender = allCharacters.find((c) => c.id === activeCharId);
    if (!sender) {
      return {
        ok: false,
        status: 0,
        code: 'SENDER_MISSING',
        retryable: false,
        error: 'We couldn’t find your selected character — please pick yourself in “Find Myself” first.',
      };
    }

    const clientRequestId = opts.clientRequestId || generateActionRequestId();
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 9000) : null;

    try {
      const res = await fetch(
        `/api/characters/${encodeURIComponent(activeCharId)}/action?village=${encodeURIComponent(villageSlug)}`,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Idempotency-Key': clientRequestId,
          },
          body: JSON.stringify({
            village: villageSlug,
            action,
            text,
            targetId,
            clientRequestId,
          }),
          signal: controller ? controller.signal : undefined,
        }
      );
      if (timeoutId) clearTimeout(timeoutId);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        const msg =
          res.status === 401
            ? 'Your family session expired — please re-enter the family password and try again.'
            : data.error || `Could not complete action (error ${res.status}). Please try again.`;
        return {
          ok: false,
          status: res.status,
          code: data.code || (res.status === 401 ? 'UNAUTHORIZED' : 'HTTP_ERROR'),
          retryable: res.status >= 500 || res.status === 429,
          clientRequestId,
          error: msg,
        };
      }
      return {
        ok: true,
        status: res.status,
        deduplicated: Boolean(data.deduplicated),
        clientRequestId,
        event: data.event || null,
        delivery: data.delivery || data.event?.delivery || null,
      };
    } catch (err) {
      if (timeoutId) clearTimeout(timeoutId);
      const isTimeout = err && err.name === 'AbortError';
      return {
        ok: false,
        status: 0,
        code: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
        retryable: true,
        clientRequestId,
        error: isTimeout
          ? 'Connection timed out — tap Retry to send your snowball (no duplicates!).'
          : 'Connection hiccup — check your signal and tap Retry (no duplicates!).',
      };
    }
  }

  async function throwSnowballAt(explicitTargetId, { retryRequestId = '', isThrowBack = false } = {}) {
    if (snowballInFlight) return { ok: false, code: 'IN_FLIGHT' };

    const sender = allCharacters.find((c) => c.id === activeCharId) || null;
    if (!sender) {
      const msg = '🙋 Pick or claim your character first so we know who’s throwing the snowball!';
      showStatus('play-status', msg, true);
      showSnowballRetryBanner(msg, null);
      renderSnowballTargets();
      return { ok: false, code: 'NO_SENDER', error: msg };
    }

    const wantedTargetId = explicitTargetId !== undefined ? String(explicitTargetId || '').trim() : String(snowballTargetId || '').trim();
    if (wantedTargetId && wantedTargetId !== 'frosty') {
      if (wantedTargetId === sender.id) {
        const msg = 'Pick someone else (or Frosty!) to throw a snowball at!';
        showStatus('play-status', msg, true);
        return { ok: false, code: 'SELF_TARGET', error: msg };
      }
      const targetExists = allCharacters.some((c) => c.id === wantedTargetId);
      if (!targetExists) {
        const msg = 'That target is no longer in the village — please pick another family member.';
        showStatus('play-status', msg, true);
        showSnowballRetryBanner(msg, null);
        renderSnowballTargets();
        return { ok: false, code: 'TARGET_NOT_FOUND', error: msg };
      }
    }

    snowballInFlight = true;
    clearSnowballRetryBanner();
    const fireBtn = document.getElementById('btn-targeted-snowball');
    if (fireBtn) {
      fireBtn.disabled = true;
      fireBtn.textContent = '❄️ Launching Snowball…';
    }

    const clientRequestId = retryRequestId || generateActionRequestId();
    const res = await sendAction('snowball', undefined, wantedTargetId || undefined, { clientRequestId });

    snowballInFlight = false;
    if (fireBtn) fireBtn.disabled = false;
    renderSnowballTargets();

    if (!res.ok) {
      showStatus('play-status', `⚠️ ${res.error}`, true);
      showSnowballRetryBanner(
        res.error,
        res.retryable ? { targetId: wantedTargetId, clientRequestId, isThrowBack } : null
      );
      return res;
    }

    const ev = res.event || {};
    const delivery = res.delivery || ev.delivery || {};
    if (ev.eventId) markSnowballSeen(ev.eventId);

    const resolvedId = ev.targetId || wantedTargetId || 'frosty';
    const targetObj =
      resolvedId === 'frosty'
        ? { id: 'frosty', name: 'Frosty' }
        : allCharacters.find((c) => c.id === resolvedId) || { id: resolvedId, name: delivery.targetName || 'Village Friend' };

    // Honest delivery status line!
    if (resolvedId === 'frosty') {
      showStatus('play-status', '⛄ Direct hit on Frosty the Snowman!', false);
    } else if (delivery.deliveryMode === 'live-recipient' || delivery.targetOnline) {
      const prefix = isThrowBack ? '❄️ Boom! Fired right back at' : '❄️ Direct hit! Delivered live to';
      showStatus('play-status', `${prefix} ${targetObj.name}’s phone!`, false);
    } else {
      showStatus(
        'play-status',
        `❄️ Hit ${targetObj.name}’s miniature in the village! (${targetObj.name} is offline right now.)`,
        false
      );
    }

    // Play delightful self-contained miniature snowball animation right on sender's phone!
    if (window.SnowballArena) {
      window.SnowballArena.show({
        actor: sender,
        target: targetObj,
        perspective: 'sender',
        delivery,
        onPrimaryAction: () => throwSnowballAt(resolvedId),
      });
    }
    return res;
  }

  function handleIncomingSnowballEvent(msg, { replayedOnReconnect = false } = {}) {
    if (!msg || msg.action !== 'snowball') return;
    if (msg.eventId && markSnowballSeen(msg.eventId)) return;

    const actor = allCharacters.find((c) => c.id === msg.id) || (msg.actorName ? { id: msg.id, name: msg.actorName } : null);
    if (!actor) return;
    const target =
      msg.targetId === 'frosty'
        ? { id: 'frosty', name: 'Frosty' }
        : msg.targetId
          ? allCharacters.find((c) => c.id === msg.targetId) || (msg.targetName ? { id: msg.targetId, name: msg.targetName } : null)
          : null;

    if (activeCharId && msg.targetId === activeCharId && msg.id !== activeCharId) {
      const me = allCharacters.find((c) => c.id === activeCharId) || target;
      if (window.SnowballArena && me) {
        window.SnowballArena.show({
          actor,
          target: me,
          perspective: 'recipient',
          delivery: msg.delivery || {},
          replayedOnReconnect: Boolean(replayedOnReconnect || msg.replayedOnReconnect),
          onPrimaryAction: async () => {
            snowballTargetId = actor.id;
            if (activeTab === 'play') renderSnowballTargets();
            await throwSnowballAt(actor.id, { isThrowBack: true });
          },
        });
      }
      showLivePartyToast(`❄️ ${actor.name} just hit you with a snowball!`, {
        isSnowball: true,
        ctaLabel: '❄️ Throw Back!',
        ms: 10000,
        onCta: async () => {
          snowballTargetId = actor.id;
          if (activeTab === 'play') renderSnowballTargets();
          await throwSnowballAt(actor.id, { isThrowBack: true });
        },
      });
    } else if (activeCharId && msg.id === activeCharId && target) {
      // Thrown by another device using this same character — still animate cleanly!
      if (window.SnowballArena) {
        window.SnowballArena.show({
          actor,
          target,
          perspective: 'sender',
          delivery: msg.delivery || {},
          onPrimaryAction: () => throwSnowballAt(target.id),
        });
      }
    } else if (msg.id !== activeCharId && target) {
      showLivePartyToast(`❄️ ${actor.name} hit ${target.name} with a snowball!`, { ms: 4200 });
    }
  }

  // =========================================================================
  // WebSockets, Live Phone Party Toasts & Reconnect Recovery
  // =========================================================================
  let joinWs = null;
  let joinWsTimer = null;
  let joinWsListenersWired = false;
  let joinToastTimer = null;
  let joinToastAction = null;

  function sendPresenceIdentify() {
    const sock = joinWs || activeWs;
    if (sock && sock.readyState === 1 && activeCharId) {
      try {
        sock.send(JSON.stringify({ type: 'presence:identify', charId: activeCharId }));
      } catch (_) {}
    }
  }

  function sendPresenceLocation(overrides = {}) {
    const sock = joinWs || activeWs;
    if (!sock || sock.readyState !== 1) return;
    const dists = catalog?.districts || [];
    const curSpotIdx = Number(latestFamilySpot?.districtIndex) || 0;
    const fallbackDistId = dists[curSpotIdx]?.id || dists[0]?.id || 'gingerbread';
    const localDistId = activeLocalPreviewLoc
      ? activeLocalPreviewLoc.districtId || dists[Number(activeLocalPreviewLoc.districtIndex) || 0]?.id || fallbackDistId
      : fallbackDistId;
    const localIntId = activeLocalPreviewLoc ? String(activeLocalPreviewLoc.interiorId || '') : String(latestFamilySpot?.interiorId || '');
    try {
      sock.send(
        JSON.stringify({
          type: 'presence:location',
          charId: activeCharId || '',
          districtId: overrides.districtId !== undefined ? overrides.districtId : localDistId,
          interiorId: overrides.interiorId !== undefined ? overrides.interiorId : localIntId,
          activity: overrides.activity || (activeTab === 'feud' ? 'feud' : activeTab === 'world' ? 'village' : activeTab || 'village'),
          followingShared: overrides.followingShared !== undefined ? Boolean(overrides.followingShared) : !activeLocalPreviewLoc,
        })
      );
    } catch (_) {}
  }

  function hideLivePartyToast() {
    const toast = document.getElementById('join-live-toast');
    if (toast) toast.classList.add('is-hidden');
    if (joinToastTimer) {
      clearTimeout(joinToastTimer);
      joinToastTimer = null;
    }
    joinToastAction = null;
  }

  function showLivePartyToast(text, { ctaLabel = '', onCta = null, isSnowball = false, ms = 7500 } = {}) {
    const toast = document.getElementById('join-live-toast');
    const txt = document.getElementById('join-live-toast-text');
    const cta = document.getElementById('join-live-toast-cta');
    if (!toast || !txt) return;
    txt.textContent = text;
    toast.classList.toggle('is-snowball', Boolean(isSnowball));
    joinToastAction = typeof onCta === 'function' ? onCta : null;
    if (cta) {
      if (ctaLabel && joinToastAction) {
        cta.textContent = ctaLabel;
        cta.classList.remove('is-hidden');
      } else {
        cta.classList.add('is-hidden');
      }
    }
    toast.classList.remove('is-hidden');
    if (joinToastTimer) clearTimeout(joinToastTimer);
    joinToastTimer = setTimeout(hideLivePartyToast, ms);
  }

  function wireJoinToastControls() {
    const dismissBtn = document.getElementById('join-live-toast-dismiss');
    const ctaBtn = document.getElementById('join-live-toast-cta');
    if (dismissBtn && !dismissBtn.dataset.wired) {
      dismissBtn.dataset.wired = '1';
      dismissBtn.addEventListener('click', hideLivePartyToast);
    }
    if (ctaBtn && !ctaBtn.dataset.wired) {
      ctaBtn.dataset.wired = '1';
      ctaBtn.addEventListener('click', () => {
        const fn = joinToastAction;
        hideLivePartyToast();
        if (fn) fn();
      });
    }
  }

  function scheduleJoinWsReconnect() {
    if (joinWsTimer) return;
    joinWsTimer = setTimeout(() => {
      joinWsTimer = null;
      connectWs();
    }, 2200);
  }

  function reconnectWsFresh() {
    if (joinWsTimer) {
      clearTimeout(joinWsTimer);
      joinWsTimer = null;
    }
    const prev = joinWs;
    joinWs = null;
    if (activeWs === prev) activeWs = null;
    if (prev) {
      try {
        prev.onclose = null;
        prev.close();
      } catch (_) {}
    }
    connectWs();
  }

  function connectWs() {
    wireJoinToastControls();
    if (joinWs && (joinWs.readyState === WebSocket.OPEN || joinWs.readyState === WebSocket.CONNECTING)) return;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const charQ = activeCharId ? `&charId=${encodeURIComponent(activeCharId)}` : '';
    const sid = window.FamilySocial?.getSessionId?.() || '';
    const sidQ = sid ? `&sid=${encodeURIComponent(sid)}` : '';
    const actQ = `&activity=${encodeURIComponent(activeTab === 'feud' ? 'feud' : activeTab || 'village')}`;
    const sock = new WebSocket(`${proto}//${location.host}/ws?village=${encodeURIComponent(villageSlug)}&client=phone${charQ}${sidQ}${actQ}`);
    joinWs = sock;
    activeWs = sock;
    sock.onopen = () => {
      sendPresenceIdentify();
      notifyWsPresence();
      sendPresenceLocation();
    };
    sock.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.feudAccess) latestFeudAccess = msg.feudAccess;
        if (msg.type === 'state:sync') {
          if (msg.presence) {
            latestPresence = msg.presence;
            window.FamilySocial?.updatePresence?.(msg.presence);
          }
          if (msg.familySpot) latestFamilySpot = msg.familySpot;
          if (msg.sharedControl) latestSharedControl = msg.sharedControl;
          if (msg.state && Array.isArray(msg.state.characters)) {
            const prevById = new Map(allCharacters.map((c) => [c.id, c]));
            const pendingSet = new Set(loadIdList(PENDING_CLAIM_KEY));
            allCharacters = msg.state.characters;
            const newlyConfirmed = [];
            for (const c of allCharacters) {
              const prev = prevById.get(c.id);
              const flippedToOwner = Boolean(prev && !prev.isOwner && c.isOwner);
              const pendingNowOwned = Boolean(pendingSet.has(c.id) && c.isOwner);
              if (flippedToOwner || pendingNowOwned) {
                removePendingClaimId(c.id);
                saveKidId(c.id);
                newlyConfirmed.push(c);
              }
            }
            if (welcomeCelebrationCharId) {
              const openChar = allCharacters.find((c) => c.id === welcomeCelebrationCharId);
              if (openChar) updateWelcomeCelebrationVisual(openChar);
            }
            renderKidSwitcher();
            if (activeTab === 'play') {
              if (galleryOpen) {
                renderCharacterGallery();
              } else {
                const ch = allCharacters.find((c) => c.id === activeCharId);
                if (ch) {
                  const prev = prevById.get(ch.id);
                  if (prev && !prev.isOwner && ch.isOwner) {
                    showLivePartyToast(`🎉 ${ch.name} is now unlocked on your phone — outfits, height, halos & greetings are ready!`, { ms: 8500 });
                  }
                  renderPlayView(ch);
                } else {
                  renderSnowballTargets();
                }
              }
            }
            if (newlyConfirmed.length) {
              const celebTarget = newlyConfirmed.find((c) => !hasBeenWelcomed(c.id));
              if (celebTarget) {
                activeCharId = celebTarget.id;
                switchTab('play');
                showCharacterWelcomeCelebration(celebTarget, { source: 'claimed' });
              }
            }
            if (window._renderJoinFamilyChips) window._renderJoinFamilyChips();
          }
          renderPresenceStrip();
          if (activeTab === 'world') {
            renderSharedSpotStatus();
            renderMobileDestinations();
          }
          if (msg.feud && window.HolidayFeudPhone) {
            window.HolidayFeudPhone.onSync(msg.feud, msg.feudAccess || latestFeudAccess);
          }
          if (Array.isArray(msg.pendingInvites) && window.FamilySocial) {
            msg.pendingInvites.forEach((inv) => window.FamilySocial.handleIncomingInvite(inv));
          }
          if (Array.isArray(msg.pendingSnowballs) && msg.pendingSnowballs.length) {
            msg.pendingSnowballs.forEach((ev) => handleIncomingSnowballEvent(ev, { replayedOnReconnect: true }));
          }
          return;
        }
        if (msg.type === 'presence:update' && msg.presence) {
          latestPresence = msg.presence;
          window.FamilySocial?.updatePresence?.(msg.presence);
          renderPresenceStrip();
          if (activeTab === 'play' && !galleryOpen) {
            renderSnowballTargets();
            window._refreshGamesRoom?.();
          }
          if (activeTab === 'world') {
            renderMobileDestinations();
          }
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
            latestPresence = msg.presence;
            window.FamilySocial?.updatePresence?.(msg.presence);
          }
          renderPresenceStrip();
          if (activeTab === 'play' && !galleryOpen) renderSnowballTargets();
          if (activeTab === 'world') renderMobileDestinations();
          if (msg.charId && msg.charId !== activeCharId) {
            showLivePartyToast(`👋 ${msg.name} just joined the live family village!`, { ms: 4200 });
          }
          return;
        }
        if (msg.type === 'character:added' && msg.character) {
          upsertChar(msg.character);
          if (activeTab === 'play') {
            if (galleryOpen) renderCharacterGallery();
            else renderSnowballTargets();
          }
          if (window._renderJoinFamilyChips) window._renderJoinFamilyChips();
          if (window.HolidayFeudPhone) window.HolidayFeudPhone.render();
          if (msg.character.id !== activeCharId) {
            showLivePartyToast(`✨ ${msg.character.name} just arrived in our family village!`, { ms: 4800 });
          }
        }
        if (msg.type === 'character:updated' && msg.character) {
          const prev = allCharacters.find((c) => c.id === msg.character.id);
          upsertChar(msg.character);
          if (welcomeCelebrationCharId === msg.character.id) {
            updateWelcomeCelebrationVisual(msg.character);
          }
          if (prev && !prev.isOwner && msg.character.isOwner) {
            removePendingClaimId(msg.character.id);
            saveKidId(msg.character.id);
            activeCharId = msg.character.id;
            showLivePartyToast(`🎉 Host approved your claim for ${msg.character.name}! Outfits, height & greetings are now unlocked!`, { ms: 9000 });
            if (!hasBeenWelcomed(msg.character.id)) {
              switchTab('play');
              showCharacterWelcomeCelebration(msg.character, { source: 'claimed' });
            }
          }
          renderKidSwitcher();
          if (activeTab === 'play') {
            if (galleryOpen) renderCharacterGallery();
            else if (activeCharId === msg.character.id) renderPlayView(msg.character);
          }
        }
        if (msg.type === 'character:removed') {
          allCharacters = allCharacters.filter((c) => c.id !== msg.id);
          if (activeCharId === msg.id) {
            activeCharId = null;
            showCharGallery(true);
          } else {
            renderKidSwitcher();
            if (activeTab === 'play') {
              if (galleryOpen) renderCharacterGallery();
              else renderSnowballTargets();
            }
          }
          if (window._renderJoinFamilyChips) window._renderJoinFamilyChips();
        }
        if (msg.type === 'poster:created' && msg.poster) {
          showLivePartyToast(`📸 New Holiday Card created (${msg.poster.districtName || 'Village'})!`, {
            ctaLabel: '📖 Book',
            ms: 5800,
            onCta: () => {
              location.href = villageSlug === 'holiday-village' ? '/book' : `/v/${encodeURIComponent(villageSlug)}/book`;
            },
          });
        }
        if (msg.type === 'guestbook:added' && msg.entry) {
          showLivePartyToast(`💌 ${msg.entry.author || 'Family'} signed our Holiday Guestbook!`, { ms: 4600 });
        }
        if (msg.type === 'character:action') {
          if (msg.action === 'snowball') {
            handleIncomingSnowballEvent(msg);
          }
        }
        if (msg.type === 'stage:event') {
          if (msg.event === 'shared-travel-lock' && msg.payload) {
            latestSharedControl = { hostOnlyTravel: Boolean(msg.payload.hostOnlyTravel) };
            renderSharedSpotStatus();
          } else if (msg.event === 'opry-jam' || msg.event === 'dance-party') {
            if (msg.payload?.familySpot) latestFamilySpot = msg.payload.familySpot;
            renderSharedSpotStatus();
            const isCeili = msg.payload?.danceStyle === 'irish-ceili';
            showLivePartyToast(
              isCeili
                ? '☘️ Irish Céilí Dance Party live across the village!'
                : '🤠 Honky-Tonk Sleigh Stomp live at the North Pole Opry!',
              {
                ctaLabel: '🌍 Map',
                ms: 6500,
                onCta: () => switchTab('world'),
              }
            );
          } else if (msg.event === 'gift-drop') {
            showLivePartyToast('🎅 Santa’s sleigh just dropped presents in the village!', {
              ctaLabel: '🌍 Map',
              ms: 6500,
              onCta: () => switchTab('world'),
            });
          } else if (msg.event === 'follow-spot' && msg.payload?.label) {
            latestFamilySpot = msg.payload;
            renderSharedSpotStatus();
            if (activeTab === 'world') renderMobileDestinations();
            showLivePartyToast(`🌎 Family gathered at ${msg.payload.label}!`, { ms: 4500 });
          }
        }
        if (msg.type === 'santa:live-state' && msg.santaLiveState) {
          if (window.SantaLiveVoice?.onRemoteLiveState) {
            window.SantaLiveVoice.onRemoteLiveState(msg.santaLiveState);
          }
          if (msg.santaLiveState.active && !(window.SantaLiveVoice?.isActive?.())) {
            const who = msg.santaLiveState.speakerName ? ` with ${msg.santaLiveState.speakerName}` : '';
            showLivePartyToast(`🎅 Santa is live${who} right now!`, { ms: 4200 });
          }
        }
        if (msg.type === 'policy:updated' && msg.policy) {
          latestPolicy = msg.policy;
          if (window.HolidayAudio) window.HolidayAudio.ttsEnabled = Boolean(latestPolicy?.allowElevenLabsTts);
          window.SantaLiveVoice?.refreshPolicy?.();
          window.SantaGuide?.refreshPolicy?.(latestPolicy);
        }
        if (msg.type === 'feud:sync' && msg.feud && window.HolidayFeudPhone) {
          window.HolidayFeudPhone.onSync(msg.feud, msg.feudAccess || latestFeudAccess);
        }
        if (msg.type === 'district:added' && msg.zones) {
          catalog.districts = msg.districts;
          catalog.zones = msg.zones;
          renderStudioPickers();
          if (activeTab === 'world') renderMobileDestinations();
          if (activeCharId && activeTab === 'play' && !galleryOpen) {
            const ch = allCharacters.find((c) => c.id === activeCharId);
            if (ch) renderPlayView(ch);
          }
        }
      } catch (_) {}
    };
    sock.onerror = () => {
      try { sock.close(); } catch (_) {}
    };
    sock.onclose = () => {
      if (joinWs === sock) joinWs = null;
      if (activeWs === sock) activeWs = null;
      scheduleJoinWsReconnect();
    };
    if (!joinWsListenersWired) {
      joinWsListenersWired = true;
      window.addEventListener('online', connectWs);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) connectWs();
      });
    }
  }

  function wireEvents() {
    document.getElementById('btn-type-person')?.addEventListener('click', () => setWhoMode('me'));
    document.getElementById('btn-who-family')?.addEventListener('click', () => setWhoMode('family'));
    document.getElementById('btn-type-pet')?.addEventListener('click', () => setWhoMode('pet'));

    // 3-Step Character Creation Stepper & Navigation
    document.querySelectorAll('#studio-stepper .studio-step-pill').forEach((btn) => {
      btn.addEventListener('click', () => setStudioStep(Number(btn.dataset.studioStep || 1)));
    });
    document.getElementById('btn-studio-next-1')?.addEventListener('click', () => setStudioStep(2));
    document.getElementById('btn-studio-prev-2')?.addEventListener('click', () => setStudioStep(1));
    document.getElementById('btn-studio-next-2')?.addEventListener('click', () => setStudioStep(3));
    document.getElementById('btn-studio-prev-3')?.addEventListener('click', () => setStudioStep(2));
    document.getElementById('btn-studio-find-existing')?.addEventListener('click', () => {
      switchTab('play', { openGallery: true });
    });
    document.getElementById('btn-studio-step2-swap')?.addEventListener('click', () => {
      setWhoMode(draft.subjectType === 'pet' ? 'me' : 'pet');
    });

    document.getElementById('kid-name')?.addEventListener('input', () => {
      renderNameMatchCheck();
      renderStudioSelectionSummary();
    });
    document.getElementById('studio-height-cm')?.addEventListener('input', renderStudioSelectionSummary);
    ['studio-height-ft', 'studio-height-in', 'studio-memorial-halo'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', renderStudioSelectionSummary);
    });

    // Sample Look tap-to-enlarge lightbox wiring
    document.getElementById('btn-look-lightbox-close')?.addEventListener('click', () => closeLookLightbox());
    document.getElementById('btn-look-lightbox-dismiss')?.addEventListener('click', () => closeLookLightbox());
    document.getElementById('btn-look-lightbox-select')?.addEventListener('click', () => {
      const fn = lookLightboxItem?.onSelect;
      closeLookLightbox();
      if (typeof fn === 'function') fn();
    });
    document.getElementById('look-lightbox-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'look-lightbox-modal') closeLookLightbox();
    });

    document.querySelectorAll('.height-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.heightMode = btn.dataset.hmode || 'preset';
        renderHeightPickers();
        renderStudioSelectionSummary();
      });
    });

    document.querySelectorAll('.pocket-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('feud-live-banner')?.addEventListener('click', () => switchTab('feud'));

    document.getElementById('btn-open-camera')?.addEventListener('click', openGuidedCamera);
    document.getElementById('btn-snap-guided')?.addEventListener('click', snapGuidedPhoto);
    document.getElementById('btn-close-camera')?.addEventListener('click', stopGuidedCamera);
    document.getElementById('btn-dog-squeak')?.addEventListener('click', () => window.HolidayVoiceRecorder.playDogSqueaker());
    document.getElementById('btn-flip-camera')?.addEventListener('click', () => {
      camFacing = camFacing === 'user' ? 'environment' : 'user';
      openGuidedCamera();
    });

    document.getElementById('btn-pick-photo')?.addEventListener('click', () => {
      stopGuidedCamera();
      document.getElementById('input-photo')?.click();
    });
    document.getElementById('btn-pick-video')?.addEventListener('click', () => {
      stopGuidedCamera();
      document.getElementById('input-video')?.click();
    });

    document.getElementById('input-photo')?.addEventListener('change', (e) => {
      for (const f of [...(e.target.files || [])]) {
        if (draft.photoItems.length >= 3) break;
        draft.photoItems.push({ file: f, url: URL.createObjectURL(f) });
      }
      e.target.value = '';
      renderPhotoThumbs();
      renderStudioSelectionSummary();
      showStatus('studio-status', '');
    });

    document.getElementById('input-video')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      draft.videoFile = file;
      draft.posterBlob = await extractVideoPoster(file);
      e.target.value = '';
      renderPhotoThumbs();
      renderStudioSelectionSummary();
      showStatus('studio-status', '🎥 Video added! Ready to craft your Christmas miniature!', false);
    });

    document.getElementById('btn-studio-voice')?.addEventListener('click', toggleStudioVoiceRecord);
    document.getElementById('btn-studio-voice-clear')?.addEventListener('click', () => {
      draft.voiceBlob = null;
      if (draft.voicePreviewUrl) URL.revokeObjectURL(draft.voicePreviewUrl);
      draft.voicePreviewUrl = null;
      const au = document.getElementById('studio-voice-audio');
      if (au) au.style.display = 'none';
      const cl = document.getElementById('btn-studio-voice-clear');
      if (cl) cl.style.display = 'none';
    });

    // Character Gallery & Claim Modal wiring
    document.getElementById('btn-open-char-gallery')?.addEventListener('click', () => showCharGallery(true));
    document.getElementById('btn-gallery-close')?.addEventListener('click', () => {
      if (activeCharId) showCharGallery(false);
    });
    document.getElementById('btn-gallery-look-around')?.addEventListener('click', () => switchTab('world'));
    document.getElementById('btn-gallery-new-char')?.addEventListener('click', () => switchTab('studio'));
    document.getElementById('btn-gallery-create-first')?.addEventListener('click', () => switchTab('studio'));
    document.getElementById('btn-recover-code')?.addEventListener('click', redeemRecoveryCode);

    document.getElementById('btn-claim-this-char')?.addEventListener('click', () => {
      const ch = allCharacters.find((c) => c.id === activeCharId);
      if (ch) openClaimModal(ch);
    });
    document.getElementById('btn-claim-upsell')?.addEventListener('click', () => {
      const ch = allCharacters.find((c) => c.id === activeCharId);
      if (ch) openClaimModal(ch);
    });
    document.querySelectorAll('.claim-rel-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        claimModalRelation = btn.dataset.rel || 'self';
        document.querySelectorAll('.claim-rel-pill').forEach((b) => {
          b.classList.toggle('is-selected', b === btn);
        });
      });
    });
    document.getElementById('btn-claim-confirm-yes')?.addEventListener('click', submitCharacterClaim);
    document.getElementById('btn-claim-confirm-no')?.addEventListener('click', closeClaimModal);
    document.getElementById('claim-confirm-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'claim-confirm-modal') closeClaimModal();
    });

    // Celebratory Post-Create / Post-Claim Welcome Modal controls
    const scrollTopBehavior = () => (prefersReducedMotion() ? 'auto' : 'smooth');
    document.getElementById('btn-wc-close')?.addEventListener('click', closeCharacterWelcomeCelebration);
    document.getElementById('welcome-celebration-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'welcome-celebration-modal') closeCharacterWelcomeCelebration();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (overlayStack.length) closeTopOverlay();
        else if (welcomeCelebrationCharId) closeCharacterWelcomeCelebration();
        else if (claimModalCharId) closeClaimModal();
      }
    });
    document.getElementById('btn-wc-sound')?.addEventListener('click', () => {
      const nextMuted = !isSoundPrefMuted();
      setSoundPrefMuted(nextMuted);
      if (!nextMuted && window.HolidayAudio) {
        window.HolidayAudio.unlockAudio?.();
        window.HolidayAudio.playTreeSparkle?.();
      }
    });
    document.getElementById('btn-wc-tree')?.addEventListener('click', () => {
      closeCharacterWelcomeCelebration();
      const treeUrl = villageSlug === 'holiday-village' ? '/tree?make=1' : `/v/${encodeURIComponent(villageSlug)}/tree?make=1`;
      window.location.href = treeUrl;
    });
    document.getElementById('btn-wc-explore')?.addEventListener('click', () => {
      closeCharacterWelcomeCelebration();
      switchTab('world');
      window.scrollTo({ top: 0, behavior: scrollTopBehavior() });
    });
    document.getElementById('btn-wc-snowball')?.addEventListener('click', () => {
      closeCharacterWelcomeCelebration();
      switchTab('play', { focusSnowball: true });
    });
    document.getElementById('btn-wc-picture')?.addEventListener('click', () => {
      closeCharacterWelcomeCelebration();
      switchTab('cards');
      window.scrollTo({ top: 0, behavior: scrollTopBehavior() });
    });
    document.getElementById('btn-wc-feud')?.addEventListener('click', () => {
      closeCharacterWelcomeCelebration();
      switchTab('feud');
      window.scrollTo({ top: 0, behavior: scrollTopBehavior() });
    });
    document.getElementById('btn-wc-santa')?.addEventListener('click', () => {
      closeCharacterWelcomeCelebration();
      switchTab('play');
      if (!isSoundPrefMuted()) window.HolidayAudio?.unlockAudio?.();
      if (window.SantaGuide && typeof window.SantaGuide.open === 'function') {
        window.SantaGuide.open();
      } else if (window.SantaLiveVoice && typeof window.SantaLiveVoice.toggle === 'function') {
        window.SantaLiveVoice.toggle();
      }
    });
    document.getElementById('btn-wc-add-more')?.addEventListener('click', () => {
      closeCharacterWelcomeCelebration();
      switchTab('studio');
      window.scrollTo({ top: 0, behavior: scrollTopBehavior() });
    });

    // Owner Height & Independent Memorial Halo Controls
    document.querySelectorAll('.owner-height-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = allCharacters.find((c) => c.id === activeCharId);
        if (!ch) return;
        const hDraft = getOrSyncOwnerHeightDraft(ch);
        hDraft.mode = btn.dataset.ownerHmode || 'preset';
        hDraft.dirty = true;
        renderOwnerHeightEditor(ch);
      });
    });
    document.getElementById('owner-height-ft')?.addEventListener('change', (e) => {
      const ch = allCharacters.find((c) => c.id === activeCharId);
      if (!ch) return;
      const hDraft = getOrSyncOwnerHeightDraft(ch);
      hDraft.feet = Number(e.target.value || 5);
      hDraft.mode = 'ftin';
      hDraft.dirty = true;
    });
    document.getElementById('owner-height-in')?.addEventListener('change', (e) => {
      const ch = allCharacters.find((c) => c.id === activeCharId);
      if (!ch) return;
      const hDraft = getOrSyncOwnerHeightDraft(ch);
      hDraft.inches = Number(e.target.value || 0);
      hDraft.mode = 'ftin';
      hDraft.dirty = true;
    });
    document.getElementById('owner-height-cm')?.addEventListener('input', (e) => {
      const ch = allCharacters.find((c) => c.id === activeCharId);
      if (!ch) return;
      const hDraft = getOrSyncOwnerHeightDraft(ch);
      hDraft.cm = e.target.value;
      hDraft.mode = 'cm';
      hDraft.dirty = true;
    });
    document.getElementById('btn-owner-save-height')?.addEventListener('click', saveOwnerHeight);
    document.getElementById('owner-halo-toggle')?.addEventListener('change', saveOwnerHalo);

    document.getElementById('btn-forge-char')?.addEventListener('click', forgeNewCharacter);
    document.getElementById('btn-play-record-talk')?.addEventListener('click', togglePlayVoiceTalk);
    document.getElementById('btn-ai-voice-reel')?.addEventListener('click', () => generateAiVoiceTalk('reel'));
    document.getElementById('btn-ai-voice-tv')?.addEventListener('click', () => generateAiVoiceTalk('tv'));
    document.getElementById('btn-make-reel')?.addEventListener('click', generateSocialReel);
    document.getElementById('btn-reel-record-voice')?.addEventListener('click', toggleReelVoiceRecord);
    document.getElementById('btn-share-reel')?.addEventListener('click', shareActiveReel);
    document.getElementById('btn-reel-on-tv')?.addEventListener('click', () => sendAction('spotlight-reel'));

    // Unified Change Look (Multiline Custom Tailor + Preview / Keep / Try Again / Cancel)
    document.getElementById('play-custom-notes')?.addEventListener('input', (e) => {
      const ch = allCharacters.find((c) => c.id === activeCharId);
      if (ch) {
        const d = getOrCreatePlayLookDraft(ch);
        d.customNotes = e.target.value;
        d.notesDirty = true;
      }
      const cnt = document.getElementById('play-custom-notes-count');
      if (cnt) cnt.textContent = `${e.target.value.length} / 500`;
    });
    document.getElementById('btn-preview-new-look')?.addEventListener('click', () => requestLookPreview({ isRetry: false }));
    document.getElementById('btn-keep-look')?.addEventListener('click', applyStagedLookPreview);
    document.getElementById('btn-try-again-look')?.addEventListener('click', () => requestLookPreview({ isRetry: true }));
    document.getElementById('btn-cancel-look')?.addEventListener('click', cancelStagedLookPreview);
    document.getElementById('btn-expand-world')?.addEventListener('click', expandWorldDistrict);

    document.querySelectorAll('.remote-action-btn[data-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const label = btn.textContent.trim();
        const res = await sendAction(btn.dataset.action);
        if (!res.ok) {
          showStatus('play-status', `⚠️ ${res.error}`, true);
          return;
        }
        showStatus('play-status', `✨ ${label} sent live to the village!`, false);
      });
    });

    document.getElementById('btn-targeted-snowball')?.addEventListener('click', () => {
      throwSnowballAt(snowballTargetId);
    });

    document.getElementById('btn-snowball-retry')?.addEventListener('click', () => {
      if (!pendingFailedSnowball) return;
      const { targetId, clientRequestId, isThrowBack } = pendingFailedSnowball;
      throwSnowballAt(targetId, { retryRequestId: clientRequestId, isThrowBack });
    });

    document.getElementById('btn-play-santa-drop')?.addEventListener('click', () => {
      fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ village: villageSlug, event: 'gift-drop' }),
      }).catch(() => {});
      showStatus('play-status', '🎅 Santa’s sleigh is flying over the village right now!', false);
    });
    document.getElementById('btn-join-santa-live')?.addEventListener('click', () => {
      window.HolidayAudio?.unlockAudio?.();
      if (window.SantaLiveVoice) window.SantaLiveVoice.toggle();
      else if (window.SantaGuide) window.SantaGuide.open();
    });
    document.getElementById('btn-play-open-map')?.addEventListener('click', () => switchTab('world'));
    document.getElementById('btn-play-open-feud')?.addEventListener('click', () => switchTab('feud'));
    document.getElementById('btn-open-family-studio')?.addEventListener('click', () => switchTab('cards'));

    document.getElementById('btn-send-phrase')?.addEventListener('click', () => {
      const inp = document.getElementById('custom-phrase');
      const text = inp?.value.trim() || '';
      if (!text) return;
      sendAction('say', text);
      inp.value = '';
    });

    document.getElementById('btn-add-another')?.addEventListener('click', () => switchTab('studio'));
    document.getElementById('btn-add-another-top')?.addEventListener('click', () => switchTab('studio'));

    // Lazy-load live village iframe ONLY when user opens the collapsible peek panel!
    document.getElementById('mobile-live-peek')?.addEventListener('toggle', (e) => {
      if (e.target.open && !worldFrameLoaded) {
        const frame = document.getElementById('world-embed-frame');
        if (frame) {
          frame.src =
            villageSlug === 'holiday-village'
              ? '/?embed=1'
              : `/v/${encodeURIComponent(villageSlug)}?embed=1`;
          worldFrameLoaded = true;
        }
      }
    });

    // Grouped Map region filter tabs + Where everyone is ("Join family") + Local preview buttons
    document.querySelectorAll('#mobile-map-group-tabs .map-group-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeMapGroup = btn.dataset.mapGroup || 'all';
        renderMobileDestinations();
      });
    });

    document.getElementById('btn-world-join-family')?.addEventListener('click', () => {
      activeMapGroup = 'all';
      renderMobileDestinations();
      const curCard = document.querySelector('#mobile-destinations-grid .map-parent-card.is-current');
      if (curCard) {
        curCard.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
      }
      const spotLoc = getAllCardLocations().find(
        (l) =>
          latestFamilySpot &&
          Number(l.districtIndex) === Number(latestFamilySpot.districtIndex) &&
          String(l.interiorId || '') === String(latestFamilySpot.interiorId || '')
      );
      if (spotLoc) openMapLocalPreview(spotLoc);
      showLivePartyToast(`🌎 Joined everyone at ${latestFamilySpot?.label || 'Gingerbread Lane'}!`, { ms: 3200 });
    });

    document.getElementById('btn-map-local-close')?.addEventListener('click', () => closeMapLocalPreview());
    document.getElementById('btn-map-local-card')?.addEventListener('click', () => {
      if (activeLocalPreviewLoc) openCardForLocation(activeLocalPreviewLoc);
    });
    document.getElementById('btn-map-local-move')?.addEventListener('click', () => {
      if (activeLocalPreviewLoc) moveSharedFamilySpot(activeLocalPreviewLoc);
    });

    document.getElementById('btn-join-rejoin-family')?.addEventListener('click', () => {
      renderSharedSpotStatus();
      renderMobileDestinations();
      showLivePartyToast(`🌎 Rejoined everyone at ${latestFamilySpot?.label || 'Gingerbread Lane'}!`, { ms: 3500 });
    });

    document.getElementById('btn-open-illustrated-map')?.addEventListener('click', () => openIllustratedMapModal());
    document.getElementById('btn-imap-village')?.addEventListener('click', () => openIllustratedMapModal());
    document.getElementById('btn-map-illustrated-close')?.addEventListener('click', () => closeIllustratedMapModal());
    document.getElementById('btn-map-illustrated-dismiss')?.addEventListener('click', () => closeIllustratedMapModal());
    document.getElementById('map-illustrated-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'map-illustrated-modal') closeIllustratedMapModal();
    });
    document.getElementById('btn-world-open-feud')?.addEventListener('click', () => switchTab('feud'));

    document.getElementById('btn-world-gifts')?.addEventListener('click', () => {
      fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ village: villageSlug, event: 'gift-drop' }),
      }).catch(() => {});
    });

    const triggerHonkyTonk = () => {
      fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          village: villageSlug,
          event: 'opry-jam',
          payload: { danceStyle: 'honky-tonk' },
        }),
      }).catch(() => {});
      showLivePartyToast('🎸 Dance party started at the North Pole Opry!', { ms: 3600 });
    };

    const worldJamBtn = document.getElementById('btn-world-jam');
    const worldCeiliBtn = document.getElementById('btn-world-ceili');
    const playDanceWrap = document.getElementById('play-dance-shortcuts');
    if (playDanceWrap) playDanceWrap.classList.add('is-hidden');
    if (worldCeiliBtn) worldCeiliBtn.classList.add('is-hidden');
    worldJamBtn?.addEventListener('click', triggerHonkyTonk);
    document.getElementById('btn-play-honky-tonk')?.addEventListener('click', triggerHonkyTonk);

    // 👨‍👩‍👧‍👦 Dedicated Christmas Card & Group Photo Studio!
    const joinFamSelected = new Set();
    let joinFamUserTouched = false;
    let lastJoinPoster = null;

    function renderJoinFamilyChips() {
      const box = document.getElementById('join-fam-chips');
      const countLbl = document.getElementById('join-fam-count-label');
      if (!box) return;
      // Default to ALL characters when <= 12 (NEVER silently dropping 2 of 8!)
      if (!joinFamUserTouched && !joinFamSelected.size && allCharacters.length) {
        const initialCount = Math.min(allCharacters.length, 12);
        for (const c of allCharacters.slice(0, initialCount)) {
          joinFamSelected.add(c.id);
        }
      }
      // Prune removed IDs
      for (const id of [...joinFamSelected]) {
        if (!allCharacters.some((c) => c.id === id)) joinFamSelected.delete(id);
      }

      if (countLbl) {
        countLbl.textContent = `1. Who’s in the picture? (${joinFamSelected.size} of ${allCharacters.length} selected • max 26)`;
      }

      box.innerHTML = '';
      for (const c of allCharacters) {
        const picked = joinFamSelected.has(c.id);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn-festive ${picked ? 'btn-pine' : 'btn-cream'}`;
        b.style.cssText = 'padding:5px 10px;font-size:12px';
        b.textContent = `${picked ? '✓ ' : ''}${c.inMemoryHalo ? '😇 ' : ''}${c.subjectType === 'pet' ? '🐾 ' : ''}${c.name}`;
        b.onclick = () => {
          joinFamUserTouched = true;
          if (joinFamSelected.has(c.id)) joinFamSelected.delete(c.id);
          else if (joinFamSelected.size < 26) joinFamSelected.add(c.id);
          renderJoinFamilyChips();
        };
        box.appendChild(b);
      }
    }
    window._renderJoinFamilyChips = renderJoinFamilyChips;

    document.getElementById('btn-join-fam-all')?.addEventListener('click', () => {
      joinFamUserTouched = true;
      joinFamSelected.clear();
      allCharacters.slice(0, 26).forEach((c) => joinFamSelected.add(c.id));
      renderJoinFamilyChips();
    });

    document.getElementById('btn-join-fam-clear')?.addEventListener('click', () => {
      joinFamUserTouched = true;
      joinFamSelected.clear();
      renderJoinFamilyChips();
    });

    document.querySelectorAll('.join-fam-preset').forEach((pb) => {
      pb.addEventListener('click', () => {
        const inp = document.getElementById('join-fam-scene');
        if (inp) inp.value = pb.dataset.scene || '';
      });
    });

    document.getElementById('btn-purge-sources')?.addEventListener('click', async () => {
      if (!activeCharId) return;
      if (!window.confirm('Remove your original uploaded reference photos from the server right now? Your finished 2K miniature stays ready for outfits & movies.')) {
        return;
      }
      try {
        const res = await fetch(`/api/characters/${encodeURIComponent(activeCharId)}/purge-sources?village=${encodeURIComponent(villageSlug)}`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ village: villageSlug }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not purge source photos');
        if (data.character) {
          upsertChar(data.character);
          renderPlayView(data.character);
        }
        showStatus('play-status', `🧹 Removed ${data.removedFiles?.length || 0} original source file(s)! Your 2K character & remixes still work.`, false);
      } catch (err) {
        showStatus('play-status', err.message, true);
      }
    });

    document.getElementById('btn-delete-my-char')?.addEventListener('click', async () => {
      if (!activeCharId) return;
      const ch = allCharacters.find((c) => c.id === activeCharId);
      if (!window.confirm(`Remove ${ch?.name || 'this character'} and delete all of its personal photos, poses, and solo videos? Shared family cards are preserved.`)) {
        return;
      }
      try {
        const res = await fetch(`/api/characters/${encodeURIComponent(activeCharId)}?village=${encodeURIComponent(villageSlug)}`, {
          method: 'DELETE',
          headers: authHeaders({}),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not remove character');
        allCharacters = allCharacters.filter((c) => c.id !== activeCharId);
        myKidIds = myKidIds.filter((id) => id !== activeCharId);
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(myKidIds)); } catch (_) {}
        const ownedNext = getOwnedCharacters()[0];
        activeCharId = ownedNext ? ownedNext.id : null;
        renderKidSwitcher();
        if (activeCharId) switchTab('play');
        else switchTab('play', { openGallery: true });
        showStatus('play-status', '🗑️ Character and personal files removed.', false);
      } catch (err) {
        showStatus('play-status', err.message, true);
      }
    });

    document.getElementById('btn-join-fam-paint')?.addEventListener('click', async () => {
      const ids = [...joinFamSelected];
      if (!ids.length) {
        showStatus('join-fam-status', 'Tap at least 1 person or dog above first!', true);
        return;
      }
      const btn = document.getElementById('btn-join-fam-paint');
      btn.disabled = true;
      btn.textContent = '🎨 Creating 2K Christmas Card (~15s)...';
      showStatus('join-fam-status', `✨ Painting ${ids.length} family member(s) together in 2K...`);
      try {
        const res = await fetch(`/api/village/poster?village=${encodeURIComponent(villageSlug)}`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }, { idempotencyPrefix: 'poster' }),
          body: JSON.stringify({
            village: villageSlug,
            characterIds: ids,
            districtIndex: document.getElementById('join-fam-loc')?.value || '0',
            styleMode: document.getElementById('join-fam-style')?.value || 'alchemy',
            scenePrompt: document.getElementById('join-fam-scene')?.value.trim() || '',
            title: document.getElementById('join-fam-title')?.value.trim() || '',
            hideText: Boolean(document.getElementById('join-fam-notext')?.checked),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not create family card');
        lastJoinPoster = data.poster;
        const wrap = document.getElementById('join-fam-result');
        const img = document.getElementById('join-fam-img');
        const vid = document.getElementById('join-fam-vid');
        const linkImg = document.getElementById('link-join-fam-img');
        const linkVid = document.getElementById('link-join-fam-vid');
        const animBtn = document.getElementById('btn-join-fam-animate');
        if (wrap) wrap.style.display = 'block';
        if (img) img.src = data.poster.url;
        if (vid) { vid.style.display = 'none'; vid.src = ''; }
        if (linkImg) linkImg.href = data.poster.url;
        if (linkVid) linkVid.style.display = 'none';
        if (animBtn) {
          animBtn.disabled = false;
          animBtn.textContent = '🎬 Animate Into 1080p Movie (~40s)!';
        }
        showStatus('join-fam-status', '🎉 2K Family Christmas Card ready & saved to our Picture Book! Tap Animate below to bring it to life!');
      } catch (err) {
        showStatus('join-fam-status', err.message || 'Could not create family card', true);
      } finally {
        btn.disabled = false;
        btn.textContent = '✨ Create 2K Family Christmas Card (~15s)';
      }
    });

    document.getElementById('btn-join-fam-animate')?.addEventListener('click', async () => {
      if (!lastJoinPoster) return;
      const btn = document.getElementById('btn-join-fam-animate');
      btn.disabled = true;
      btn.textContent = '🎬 Animating 1080p Movie (~40s)...';
      showStatus('join-fam-status', '🎬 Animating everyone together in 1080p HD with sound...');
      try {
        const res = await fetch(`/api/village/poster/${encodeURIComponent(lastJoinPoster.id)}/video?village=${encodeURIComponent(villageSlug)}`, {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }, { idempotencyPrefix: 'poster-vid' }),
          body: JSON.stringify({ village: villageSlug }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not animate 1080p movie');
        lastJoinPoster = data.poster;
        const vid = document.getElementById('join-fam-vid');
        const linkVid = document.getElementById('link-join-fam-vid');
        if (vid && data.poster.videoUrl) {
          vid.src = data.poster.videoUrl;
          vid.style.display = 'block';
          vid.play().catch(() => {});
        }
        if (linkVid && data.poster.videoUrl) {
          linkVid.href = data.poster.videoUrl;
          linkVid.style.display = 'inline-flex';
        }
        btn.textContent = '✅ 1080p Family Movie Ready!';
        showStatus('join-fam-status', '🎉 1080p Family Movie ready & premiering live — saved in our Picture Book!');
      } catch (err) {
        showStatus('join-fam-status', err.message || 'Could not animate movie', true);
        btn.disabled = false;
        btn.textContent = '🎬 Animate Into 1080p Movie (~40s)!';
      }
    });

    document.getElementById('btn-new-family')?.addEventListener('click', () => {
      location.href = '/christmas';
    });
  }

  function renderGiftPassBar(gp) {
    if (!gp) return;
    currentGiftPass = gp;
    const bar = document.getElementById('gift-pass-bar');
    const crest = document.getElementById('join-alchemy-crest');
    if (crest) crest.style.display = 'none';
    if (!bar) return;
    if (gp.unlimited || !gp.remaining || !gp.limits || latestFamilyGateEnabled || latestDemoMode) {
      bar.style.display = 'none';
      return;
    }
    const r = gp.remaining;
    const l = gp.limits;
    const label = gp.tierLabel || 'Village Pass';
    bar.style.display = 'block';
    bar.textContent = `🎁 ${label}: ${r.characters}/${l.characters} Miniatures • ${r.videos}/${l.videos} 1080P Videos • ${r.posters}/${l.posters} Holiday Cards`;
  }

  function applyDemoModeNotices() {
    const aiDisabled = latestDemoMode || !latestAiStatus?.falConfigured;
    if (!aiDisabled) return;

    const noteText = latestDemoMode
      ? '🧪 Zero-Cost Demo Mode is active — all village gameplay, snowballs, dancing, Games Room, Holiday Feud, Sketch & Guess, Scavenger Hunt, and the Community Tree work with $0 spend. To unlock AI character creation, outfit remixing, talking videos, and group portraits, add FAL_KEY in .env and run npm start (with DEMO_MODE=false).'
      : '🔑 Add FAL_KEY in your .env file to unlock AI character generation, outfit remixing, and group portraits. All gameplay, games, map exploration, and tree ornaments work without API keys.';

    const injectBanner = (panelId, bannerId) => {
      const panel = document.getElementById(panelId);
      if (!panel || document.getElementById(bannerId)) return;
      const div = document.createElement('div');
      div.id = bannerId;
      div.setAttribute('role', 'status');
      div.style.cssText =
        'margin:0 0 12px;padding:11px 14px;border-radius:14px;background:rgba(246,196,83,0.16);border:1.5px solid rgba(201,150,43,0.55);color:#3a260a;font-size:12.5px;line-height:1.45;font-weight:700';
      div.textContent = noteText;
      panel.prepend(div);
    };

    injectBanner('panel-studio', 'demo-notice-studio');
    injectBanner('panel-cards', 'demo-notice-cards');

    const forgeBtn = document.getElementById('btn-forge-char');
    if (forgeBtn) {
      forgeBtn.disabled = true;
      forgeBtn.textContent = latestDemoMode
        ? '🧪 AI Character Creation Paused in Demo Mode (Add FAL_KEY)'
        : '🔑 Add FAL_KEY in .env to Generate AI Characters';
    }
    const famBtn = document.getElementById('btn-join-fam-poster');
    if (famBtn) {
      famBtn.disabled = true;
      famBtn.textContent = latestDemoMode
        ? '🧪 AI Group Portraits Paused in Demo Mode (Add FAL_KEY)'
        : '🔑 Add FAL_KEY in .env to Paint AI Group Cards';
    }
  }

  async function init() {
    wireEvents();
    const res = await fetch(`/api/state?village=${encodeURIComponent(villageSlug)}`, {
      headers: authHeaders({}),
    });
    const data = await res.json();
    catalog = data.catalog;
    allCharacters = data.state.characters || [];
    currentPartyTitle = data.state.partyTitle || 'Holiday World';
    latestRole = data.role || 'guest';
    latestIsHost = Boolean(data.isHost);
    latestPolicy = data.policy || null;
    latestDemoMode = Boolean(data.demoMode || data.ai?.demoMode);
    latestAiStatus = data.ai || null;
    latestFamilyGateEnabled = Boolean(data.familyGateEnabled);
    latestFamilyCapabilities = data.familyCapabilities || null;
    latestWelcomeUrl = data.welcomeUrl || '';
    latestPresence = data.presence || null;
    latestFamilySpot = data.familySpot || null;
    latestSharedControl = data.sharedControl || { hostOnlyTravel: false };

    if (latestFamilyCapabilities) {
      const expandCard = document.getElementById('join-expand-district-card');
      if (expandCard && latestFamilyCapabilities.districts && !latestFamilyCapabilities.districts.allowed) {
        expandCard.style.display = 'none';
      }
      const famAnimateBtn = document.getElementById('btn-join-fam-animate');
      if (famAnimateBtn && latestFamilyCapabilities.groupMovies && !latestFamilyCapabilities.groupMovies.allowed) {
        famAnimateBtn.disabled = true;
        famAnimateBtn.textContent = '🎬 Group Movie Reel Unavailable';
      }
    }

    if (latestFamilyGateEnabled) {
      const promo = document.querySelector('.family-promo');
      if (promo) promo.style.display = 'none';
      const crest = document.getElementById('join-alchemy-crest');
      if (crest) crest.style.display = 'none';
      const retEl = document.getElementById('studio-retention-line');
      if (retEl) {
        retEl.innerHTML = 'Private password-protected village — you can remove your own character anytime.';
      }
      const topHome = document.getElementById('join-top-home');
      if (topHome && latestWelcomeUrl) {
        topHome.href = latestWelcomeUrl;
        topHome.classList.remove('is-hidden');
      }
    } else if (latestPolicy?.expiresAt && !latestPolicy?.isProtected) {
      const retEl = document.getElementById('studio-retention-line');
      if (retEl) {
        retEl.innerHTML = `Self-hosted Holiday World — you can remove your own character anytime.`;
      }
    }

    document.title = `${currentPartyTitle} — Studio & Play`;
    if (document.getElementById('booth-party-title')) {
      document.getElementById('booth-party-title').textContent = `🎄 ${currentPartyTitle}`;
    }
    if (document.getElementById('booth-party-sub')) {
      document.getElementById('booth-party-sub').textContent = `${data.state.partySubtitle} • People & Pets Welcome!`;
    }
    renderGiftPassBar(data.giftPass);
    const fullTvUrl = villageSlug === 'holiday-village' ? '/?view=village' : `/v/${encodeURIComponent(villageSlug)}?view=village`;
    const bookUrl = villageSlug === 'holiday-village' ? '/book' : `/v/${encodeURIComponent(villageSlug)}/book`;
    const treeUrl = villageSlug === 'holiday-village' ? '/tree' : `/v/${encodeURIComponent(villageSlug)}/tree`;
    if (document.getElementById('join-top-village')) document.getElementById('join-top-village').href = fullTvUrl;
    if (document.getElementById('join-top-book')) document.getElementById('join-top-book').href = bookUrl;
    if (document.getElementById('link-gallery-full-village')) document.getElementById('link-gallery-full-village').href = fullTvUrl;
    if (document.getElementById('link-full-tv')) document.getElementById('link-full-tv').href = fullTvUrl;
    if (document.getElementById('link-keepsake')) document.getElementById('link-keepsake').href = bookUrl;
    if (document.getElementById('link-cards-book')) document.getElementById('link-cards-book').href = bookUrl;
    if (document.getElementById('link-world-tree')) document.getElementById('link-world-tree').href = treeUrl;

    renderStudioPickers();
    renderNameMatchCheck();
    setStudioStep(1, { scrollTop: false });
    applyDemoModeNotices();
    renderPresenceStrip();
    if (window._renderJoinFamilyChips) window._renderJoinFamilyChips();

    const params = new URLSearchParams(location.search);
    const urlCharId = params.get('char');
    const urlChar = urlCharId ? allCharacters.find((c) => c.id === urlCharId) : null;
    const ownedChars = getOwnedCharacters();
    const existingMine = myKidIds.filter((id) => allCharacters.some((c) => c.id === id));

    if (urlChar) {
      activeCharId = urlChar.id;
    } else if (ownedChars.length) {
      // Automatically recognize this returning device's last-used owned character!
      const lastSelectedOwned = existingMine.slice().reverse().find((id) => ownedChars.some((c) => c.id === id));
      activeCharId = lastSelectedOwned || ownedChars[ownedChars.length - 1].id;
    } else if (!latestFamilyGateEnabled && existingMine.length) {
      activeCharId = existingMine[existingMine.length - 1];
    }

    if (data.feudAccess) latestFeudAccess = data.feudAccess;
    if (window.HolidayFeudPhone) {
      window.HolidayFeudPhone.init({
        villageSlug,
        initialFeud: data.feud,
        initialFeudAccess: latestFeudAccess,
        isHost: () => latestIsHost,
        isFamilyGate: () => latestFamilyGateEnabled,
        isFamilyWorld: () => latestFamilyGateEnabled,
        getFeudAccess: () => latestFeudAccess,
        setFeudAccess: (acc) => {
          if (acc) latestFeudAccess = acc;
        },
        getActiveChar: () => allCharacters.find((c) => c.id === activeCharId) || null,
        getAllChars: () => allCharacters,
        openStudioTab: () => switchTab('studio'),
        leaveFeudToVillage: () => switchTab('play'),
        selectChar: (id) => {
          if (!allCharacters.some((c) => c.id === id)) return;
          activeCharId = id;
          sendPresenceIdentify();
          renderKidSwitcher();
          notifyWsPresence();
          if (window.HolidayFeudPhone) window.HolidayFeudPhone.render();
        },
      });
    }

    if (window.HolidayAudio) {
      window.HolidayAudio.setVillageSlug?.(villageSlug);
      window.HolidayAudio.ttsEnabled = Boolean(latestPolicy?.allowElevenLabsTts);
      if (isSoundPrefMuted()) {
        window.HolidayAudio.setSfxMuted?.(true);
      }
      window.HolidayAudio.onMusicChange?.(() => renderPhoneFamilyMusic());
      document.getElementById('btn-phone-music-stop')?.addEventListener('click', () => {
        window.HolidayAudio.stopMusic?.();
        renderPhoneFamilyMusic();
      });
      // Pause phone background music automatically whenever a user plays a talking video, reel, or voice preview on their phone
      document.addEventListener(
        'play',
        (ev) => {
          const tag = ev.target?.tagName;
          if ((tag === 'VIDEO' || tag === 'AUDIO') && window.HolidayAudio?.musicPlaying) {
            window.HolidayAudio.stopMusic?.();
          }
        },
        true
      );
      renderPhoneFamilyMusic();
    }

    if (window.SantaLiveVoice) {
      window.SantaLiveVoice.init({
        getSlug: () => villageSlug,
        getPolicy: () => latestPolicy,
        isHost: () => latestIsHost,
        getDeviceType: () => 'phone',
        getSpeakerName: () => {
          const c = allCharacters.find((x) => x.id === activeCharId);
          return c ? c.name : 'Family Phone';
        },
        getCharacters: () => allCharacters,
        getDistricts: () => catalog?.districts || [],
        getPartyTitle: () => currentPartyTitle || 'Holiday World',
        getCurrentDistrictName: () => latestFamilySpot?.label || 'Gingerbread Lane',
        goToInterior: (roomId, districtIdx) => {
          const distList = catalog?.districts || [];
          let foundRoom = null;
          let foundIdx = Number.isFinite(Number(districtIdx)) ? Number(districtIdx) : 0;
          for (let i = 0; i < distList.length; i++) {
            const match = (distList[i].interiors || []).find((r) => r.id === roomId);
            if (match) {
              foundRoom = match;
              foundIdx = i;
              break;
            }
          }
          const byName = allCharacters.find((x) => x.id === activeCharId)?.name || 'Santa Claus';
          fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              village: villageSlug,
              event: 'follow-spot',
              payload: {
                districtIndex: foundIdx,
                interiorId: roomId,
                label: foundRoom?.name || 'Cozy Room',
                byName,
              },
            }),
          }).catch(() => {});
        },
        goToDistrict: (target) => {
          const distList = catalog?.districts || [];
          const byName = allCharacters.find((x) => x.id === activeCharId)?.name || 'Santa Claus';
          let payload = { districtIndex: 0, interiorId: null, label: distList[0]?.name || 'Gingerbread Lane', byName };
          if (target === 'interior') {
            payload = { districtIndex: 0, interiorId: 'gingerbread-hearth', label: 'Cozy Gingerbread Hearth', byName };
          } else if (typeof target === 'number' && distList[target]) {
            payload = { districtIndex: target, interiorId: null, label: distList[target].name, byName };
          }
          fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ village: villageSlug, event: 'follow-spot', payload }),
          }).catch(() => {});
        },
        triggerMagic: (effect) => {
          fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ village: villageSlug, event: effect }),
          }).catch(() => {});
        },
        triggerCharAction: (id, action, text, targetId) => {
          fetch(`/api/characters/${encodeURIComponent(id)}/action?village=${encodeURIComponent(villageSlug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ village: villageSlug, action, text, targetId }),
          }).catch(() => {});
        },
        setSnowLevel: (level) => {
          fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ village: villageSlug, event: 'settings', payload: { snowLevel: level } }),
          }).catch(() => {});
        },
        setFeudOpen: async (open) => {
          await fetch(`/api/feud/${open ? 'open' : 'close'}?village=${encodeURIComponent(villageSlug)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
          }).catch(() => {});
          if (open) switchTab('feud');
        },
        showBanner: (msg, ms = 4200) => showLivePartyToast(msg, { ms }),
      });
      if (data.santaLiveState) {
        window.SantaLiveVoice.onRemoteLiveState(data.santaLiveState);
      }
    }

    window._santaGuideHooks = {
      switchTab: (tab) => switchTab(tab),
      openStudioPet: () => {
        switchTab('studio');
        document.getElementById('btn-type-pet')?.click();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      openStudioPerson: () => {
        switchTab('studio');
        document.getElementById('btn-type-person')?.click();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      openGroupStudio: () => {
        switchTab('cards');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      getActiveTab: () => document.querySelector('.pocket-tab.is-active')?.dataset.tab || 'studio',
      getActiveCharName: () => {
        const c = allCharacters.find((x) => x.id === activeCharId);
        return c ? c.name : '';
      },
    };

    // Initialize Illustrated Family Games Room inside Play (5-tab mobile nav preserved!)
    let gamesRoomCtrl = null;
    if (window.FamilyGamesRoom && document.getElementById('play-games-room-mount')) {
      gamesRoomCtrl = window.FamilyGamesRoom.createController({
        container: '#play-games-room-mount',
        slug: villageSlug,
        layout: 'compact',
        onStatus: (msg) => showStatus('play-status', msg, false),
        onSummaryUpdate: (gData) => {
          const sub = document.getElementById('play-games-jump-sub');
          if (sub && gData) {
            sub.textContent =
              gData.activeNowCount > 0
                ? `${gData.activeNowCount} live right now • ${gData.liveCount} playable now`
                : `${gData.liveCount} games ready solo or across households`;
          }
        },
        onAction: async (actionName, game) => {
          if (actionName === 'open-feud') {
            switchTab('feud');
            return true;
          }
          if (actionName === 'open-snowball') {
            document.getElementById('play-snowball-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            document.getElementById('btn-targeted-snowball')?.focus?.({ preventScroll: true });
            return true;
          }
          if (actionName === 'start-dance' || actionName === 'start-ceili') {
            const style = actionName === 'start-ceili' ? 'ceili' : 'honky-tonk';
            try {
              await fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ village: villageSlug, event: 'dance-party', danceStyle: style }),
              });
              showStatus(
                'play-status',
                style === 'ceili'
                  ? '☘️ Irish Céilí Dance Party launched across the whole village!'
                  : '🎸 Honky-Tonk Dance Party launched across the whole village!',
                false
              );
              gamesRoomCtrl?.refresh();
            } catch (_) {}
            return true;
          }
          if (actionName === 'invite') {
            window.FamilySocial?.openInviteModal?.({ defaultReason: game?.inviteReason || 'games' });
            return true;
          }
          return false;
        },
      });
      window._refreshGamesRoom = () => gamesRoomCtrl?.refresh();
    }

    function openGamesSectionInPlay() {
      switchTab('play');
      setTimeout(() => {
        document.getElementById('play-games-room-mount')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 90);
    }

    document.getElementById('btn-jump-to-games')?.addEventListener('click', () => {
      document.getElementById('play-games-room-mount')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // Universal Game Navigation inside Phone Feud Tab (personal leave — NEVER ends game for everyone!)
    document.getElementById('btn-feud-back-games')?.addEventListener('click', () => {
      openGamesSectionInPlay();
      showLivePartyToast('🎲 Returned to Games Room on your phone — tap Feud anytime to jump back in!', { ms: 3400 });
    });
    document.getElementById('btn-feud-back-village')?.addEventListener('click', () => {
      switchTab('play');
      showLivePartyToast('🎄 Returned to your Village controls — the Feud game stays open for everyone else!', { ms: 3400 });
    });
    document.getElementById('btn-feud-howto')?.addEventListener('click', () => {
      const feudGame = gamesRoomCtrl?.getData?.()?.games?.find((g) => g.id === 'feud') || {
        id: 'feud',
        emoji: '🎯',
        title: 'Holiday Family Feud',
        playersLabel: '1–20+ Players (or Solo Practice)',
        soloLabel: '✅ Play solo or with teams',
        tvRequirement: '📱 Phone Only or Optional Big Screen TV',
        multiHouseholdLabel: '🌎 Same room or across miles',
        available: true,
        actions: { primary: 'Back to Board', primaryAction: 'open-feud' },
        howToPlay: [
          'Pick Team Gingerbread or Team Peppermint — or tap Solo Practice to play on your own.',
          'Buzz in and type or dictate your best holiday survey answers!',
          'Leaving with ← Games or ← Village only leaves on YOUR phone — it never ends the game for everyone else.',
        ],
      };
      window.FamilyGamesRoom?.openHowTo?.(feudGame, () => {});
    });
    document.getElementById('btn-feud-invite')?.addEventListener('click', () => {
      window.FamilySocial?.openInviteModal?.({ defaultReason: 'feud' });
    });

    const wantedTab = params.get('tab');
    const wantedType = params.get('type');
    const wantFind = params.get('find') === '1';
    const wantSnowball = params.get('focus') === 'snowball';
    const wantGamesSection = params.get('section') === 'games';

    if (wantedTab === 'feud') {
      switchTab('feud');
    } else if (wantedTab === 'cards') {
      switchTab('cards');
    } else if (wantedTab === 'world') {
      switchTab('world');
    } else if (wantedTab === 'play') {
      if (wantFind) {
        switchTab('play', { openGallery: true });
      } else if (wantGamesSection) {
        openGamesSectionInPlay();
      } else if (activeCharId) {
        switchTab('play', { focusSnowball: wantSnowball });
      } else {
        // Never silently default to another character; show the visual Character Gallery!
        switchTab('play', { openGallery: true });
      }
    } else if (wantedTab === 'studio') {
      switchTab('studio');
      if (wantedType === 'pet') document.getElementById('btn-type-pet')?.click();
    } else if (activeCharId) {
      switchTab('play');
    } else {
      renderKidSwitcher();
      if (wantedType === 'pet') document.getElementById('btn-type-pet')?.click();
    }

    // Celebrate once if a pending character claim was approved by the host while this phone was away
    const pendingClaimIds = loadIdList(PENDING_CLAIM_KEY);
    if (pendingClaimIds.length) {
      const newlyApproved = pendingClaimIds
        .map((pid) => allCharacters.find((c) => c.id === pid && c.isOwner))
        .filter(Boolean);
      if (newlyApproved.length) {
        newlyApproved.forEach((c) => {
          removePendingClaimId(c.id);
          saveKidId(c.id);
        });
        const celebTarget = newlyApproved.slice().reverse().find((c) => !hasBeenWelcomed(c.id));
        if (celebTarget) {
          activeCharId = celebTarget.id;
          switchTab('play');
          showCharacterWelcomeCelebration(celebTarget, { source: 'claimed' });
        }
      }
    }

    // Wire unified FamilySocial (Take Me to Everyone + Invite Family), Show Me Around Tour & Need Help Drawer
    if (window.FamilySocial) {
      window.FamilySocial.init({
        slug: villageSlug,
        getPresence: () => latestPresence,
        getActiveChar: () => allCharacters.find((x) => x.id === activeCharId) || null,
        getCurrentPlace: () => {
          const dists = catalog?.districts || [];
          const dIdx = activeLocalPreviewLoc ? Number(activeLocalPreviewLoc.districtIndex) || 0 : Number(latestFamilySpot?.districtIndex) || 0;
          const distObj = dists[dIdx] || dists[0] || { id: 'gingerbread', shortName: 'Gingerbread Lane' };
          return {
            districtId: activeLocalPreviewLoc?.districtId || distObj.id || 'gingerbread',
            districtName: distObj.shortName || distObj.name || 'Gingerbread Lane',
            interiorId: activeLocalPreviewLoc?.interiorId || latestFamilySpot?.interiorId || '',
            interiorName: activeLocalPreviewLoc?.interiorId ? activeLocalPreviewLoc.shortName || '' : '',
          };
        },
        isBusyOrEditing: () => {
          const inStudioWithDraft =
            activeTab === 'studio' &&
            Boolean(String(document.getElementById('kid-name')?.value || '').trim() || selectedFile);
          const inFeud = activeTab === 'feud';
          return inStudioWithDraft || inFeud;
        },
        isCleanTvPresentation: () => false,
        onToastMessage: (msg) => showLivePartyToast(msg, { ms: 6500 }),
        onOpenVillage: () => {
          location.href = `/v/${encodeURIComponent(villageSlug)}?view=village`;
        },
        onJoinGathering: (g) => {
          if (g.kind === 'feud' || g.activity === 'feud') {
            switchTab('feud');
            return;
          }
          // Jump smoothly into the Live Map local view for that exact destination/room (never moving anyone else!)
          switchTab('world');
          const groups = buildGroupedDestinations();
          const allParents = Object.values(groups).flat();
          let match = null;
          if (g.interiorId) {
            for (const p of allParents) {
              const rm = (p.rooms || []).find((r) => r.interiorId === g.interiorId);
              if (rm) {
                match = rm;
                break;
              }
            }
          }
          if (!match && g.districtId) {
            match = allParents.find((p) => p.id === g.districtId || p.districtId === g.districtId) || null;
          }
          if (match) {
            openMapLocalPreview(match);
            showLivePartyToast(`👋 Joined family at ${match.shortName || g.label || 'the village'}!`, {
              ctaLabel: '📺 Full Scene',
              onCta: () => {
                const q = new URLSearchParams({ view: 'village' });
                if (g.districtId) q.set('district', g.districtId);
                if (g.interiorId) q.set('room', g.interiorId);
                location.href = `/v/${encodeURIComponent(villageSlug)}?${q.toString()}`;
              },
              ms: 7000,
            });
          } else {
            const q = new URLSearchParams({ view: 'village' });
            if (g.districtId) q.set('district', g.districtId);
            if (g.interiorId) q.set('room', g.interiorId);
            location.href = `/v/${encodeURIComponent(villageSlug)}?${q.toString()}`;
          }
        },
      });
    }

    if (window.FamilyTour) {
      let tourReturnTab = null;
      window.FamilyTour.init({
        screen: 'join',
        hasCharacter: () => Boolean(activeCharId),
        getCharName: () => allCharacters.find((x) => x.id === activeCharId)?.name || '',
        onPrepareStep: (idx) => {
          if (tourReturnTab === null) tourReturnTab = activeTab;
          if (idx === 1 && activeTab !== 'studio' && !activeCharId) switchTab('studio', { skipScroll: false });
          else if (idx === 2 && activeTab !== 'world') switchTab('world', { skipScroll: false });
          else if (idx === 3 && activeTab !== 'play') switchTab('play', { skipScroll: false });
          else if (idx === 4 && activeTab !== 'cards') switchTab('cards', { skipScroll: false });
        },
        onExitRestore: () => {
          if (tourReturnTab && tourReturnTab !== activeTab) {
            switchTab(tourReturnTab);
          }
          tourReturnTab = null;
        },
        onTakeMeToEveryone: () => window.FamilySocial?.openTakeMeToEveryone?.(),
      });
    }

    if (window.FamilyHelp) {
      window.FamilyHelp.init({
        slug: villageSlug,
        screen: activeTab === 'world' ? 'map' : activeTab,
        onAction: (act) => {
          if (act.type === 'find') {
            switchTab('play', { openGallery: true });
            return true;
          }
          if (act.type === 'studio-pet') {
            switchTab('studio');
            document.getElementById('btn-type-pet')?.click();
            return true;
          }
          if (act.type === 'play') {
            switchTab('play');
            return true;
          }
          if (act.type === 'cards') {
            switchTab('cards');
            return true;
          }
          if (act.type === 'map') {
            switchTab('world');
            return true;
          }
          return false;
        },
      });
    }

    document.getElementById('join-top-help')?.addEventListener('click', () => {
      window.FamilyHelp?.open?.(activeTab === 'world' ? 'map' : activeTab);
    });
    document.getElementById('btn-play-take-everyone')?.addEventListener('click', () => {
      window.FamilySocial?.openTakeMeToEveryone?.();
    });
    document.getElementById('btn-play-invite-family')?.addEventListener('click', () => {
      window.FamilySocial?.openInviteModal?.();
    });
    document.getElementById('btn-map-take-everyone')?.addEventListener('click', () => {
      window.FamilySocial?.openTakeMeToEveryone?.();
    });
    document.getElementById('btn-map-invite-family')?.addEventListener('click', () => {
      window.FamilySocial?.openInviteModal?.();
    });
    document.getElementById('btn-map-local-invite')?.addEventListener('click', () => {
      if (activeLocalPreviewLoc) openInviteForLocation(activeLocalPreviewLoc);
      else window.FamilySocial?.openInviteModal?.();
    });

    if (params.get('pet') === '1') {
      switchTab('studio');
      document.getElementById('btn-type-pet')?.click();
    }

    connectWs();
  }

  init().catch((err) => console.error('Studio init failed:', err));
})();
