(function () {
  function getVillageSlug() {
    const m = location.pathname.match(/^\/v\/([^/]+)/);
    if (m) return decodeURIComponent(m[1]);
    return new URLSearchParams(location.search).get('village') || 'holiday-world';
  }

  const villageSlug = getVillageSlug();
  const STORAGE_KEY = `holiday_world_kids_${villageSlug}`;

  let catalog = null;
  let allCharacters = [];
  let myKidIds = loadSavedKidIds();
  let activeCharId = null;
  let activeTab = 'studio';
  let worldFrameLoaded = false;
  let snowballTargetId = ''; // empty = random
  let selectedReelVibe = 'nashville-dance';
  let activeReelIdx = 0;
  let selectedAiVoice = 'cowboy';
  let aiVoiceTouched = false;

  // Guided camera & voice handles
  let camStream = null;
  let camFacing = 'user';
  let activeStudioRec = null;
  let activePlayRec = null;
  let activeReelRec = null;
  let reelVoiceBlob = null;

  let currentPartyTitle = 'Holiday World';
  let currentGiftPass = null;

  const draft = {
    subjectType: 'person', // 'person' | 'pet'
    name: '',
    customNotes: '',
    styleId: 'mix',
    outfitId: 'ugly-sweater',
    propId: 'auto',
    zone: 'opry-stage',
    photoItems: [], // { file, url }
    videoFile: null,
    posterBlob: null,
    voiceBlob: null,
    voicePreviewUrl: null,
  };

  function loadSavedKidIds() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveKidId(id) {
    if (!myKidIds.includes(id)) {
      myKidIds.push(id);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(myKidIds));
      } catch (_) {}
    }
  }

  function showStatus(elId, msg, isError = false) {
    const el = document.getElementById(elId);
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
    return subjectType === 'pet' ? catalog.petOutfits : catalog.outfits;
  }

  function getPropsFor(subjectType) {
    return subjectType === 'pet' ? catalog.petProps : catalog.props;
  }

  // =========================================================================
  // Tab & Subject Switching (Person vs Dog/Pet!)
  // =========================================================================
  function setSubjectType(type) {
    draft.subjectType = type === 'pet' ? 'pet' : 'person';
    document.getElementById('btn-type-person').classList.toggle('is-selected', draft.subjectType === 'person');
    document.getElementById('btn-type-pet').classList.toggle('is-selected', draft.subjectType === 'pet');

    if (draft.subjectType === 'pet') {
      draft.outfitId = 'pet-nashville';
      draft.propId = 'auto';
      camFacing = 'environment'; // Rear camera is way easier for snapping dogs!
      document.getElementById('label-kid-name').innerHTML = '1. What is your dog / pet\'s name? <small>Shown on their ribbon</small>';
      document.getElementById('kid-name').placeholder = 'e.g. Biscuit, Dolly, Scout, Milo...';
      document.getElementById('kid-notes').placeholder = 'e.g. floppy golden ears, white paws, curly tail...';
      document.getElementById('studio-voice-prompt').textContent = '🐾 Hold the phone near your pup to record a happy bark (or say a fun dog line for them)!';
      document.getElementById('btn-dog-squeak').style.display = 'inline-flex';
      document.getElementById('camera-stage').classList.add('is-pet-guide');
    } else {
      draft.outfitId = 'nashville-cowboy';
      draft.propId = 'auto';
      camFacing = 'user';
      document.getElementById('label-kid-name').innerHTML = '1. Who\'s joining the world? <small>Shown on your ribbon</small>';
      document.getElementById('kid-name').placeholder = 'e.g. Maya, Leo, Dad, Grandpa...';
      document.getElementById('kid-notes').placeholder = 'e.g. curly hair, wearing glasses, big smile...';
      const vp = catalog?.voicePrompts?.[Math.floor(Math.random() * 4)] || '“Merry Christmas, y’all!”';
      document.getElementById('studio-voice-prompt').textContent = vp;
      document.getElementById('btn-dog-squeak').style.display = 'none';
      document.getElementById('camera-stage').classList.remove('is-pet-guide');
    }
    updateCameraCoach();
    renderStudioPickers();
  }

  function switchTab(tab) {
    activeTab = tab;
    stopGuidedCamera();
    document.getElementById('view-studio').classList.toggle('is-hidden', tab !== 'studio');
    document.getElementById('view-world').classList.toggle('is-hidden', tab !== 'world');
    document.getElementById('view-play').classList.toggle('is-hidden', tab !== 'play');
    const feudView = document.getElementById('view-feud');
    if (feudView) feudView.classList.toggle('is-hidden', tab !== 'feud');

    document.querySelectorAll('.pocket-tab').forEach((btn) =>
      btn.classList.toggle('is-active', btn.dataset.tab === tab)
    );

    if (tab === 'world') {
      if (window._renderJoinFamilyChips) window._renderJoinFamilyChips();
      if (!worldFrameLoaded) {
        const embedSrc =
          villageSlug === 'holiday-world'
            ? '/?embed=1'
            : `/v/${encodeURIComponent(villageSlug)}?embed=1`;
        document.getElementById('world-embed-frame').src = embedSrc;
        worldFrameLoaded = true;
      }
    }

    if (tab === 'play') {
      const ch = allCharacters.find((c) => c.id === activeCharId) ||
        myKidIds.map((id) => allCharacters.find((c) => c.id === id)).filter(Boolean).pop();
      if (ch) {
        activeCharId = ch.id;
        renderPlayView(ch);
      } else {
        switchTab('studio');
      }
    }

    if (window.HolidayFeudPhone) window.HolidayFeudPhone.render();
    renderKidSwitcher();
  }

  function renderKidSwitcher() {
    const el = document.getElementById('kid-switcher');
    const mine = myKidIds.map((id) => allCharacters.find((c) => c.id === id)).filter(Boolean);
    const others = allCharacters.filter((c) => !myKidIds.includes(c.id));

    el.innerHTML = '';
    if (!mine.length && !others.length) return;

    for (const k of mine) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `kid-chip${activeTab === 'play' && activeCharId === k.id ? ' is-active' : ''}`;
      chip.textContent = `${k.subjectType === 'pet' ? '🐾' : '🎄'} ${k.name}`;
      chip.onclick = () => {
        activeCharId = k.id;
        aiVoiceTouched = false;
        switchTab('play');
      };
      el.appendChild(chip);
    }

    if (others.length) {
      const sel = document.createElement('select');
      sel.className = 'kid-chip';
      sel.style.cssText = 'cursor:pointer; max-width:210px; appearance:auto;';
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = mine.length ? '🎭 Switch Character...' : '🎭 Already in village? Pick yours...';
      sel.appendChild(placeholder);
      for (const c of others) {
        const opt = document.createElement('option');
        opt.value = c.id;
        opt.textContent = `${c.subjectType === 'pet' ? '🐾' : '🎄'} ${c.name}`;
        sel.appendChild(opt);
      }
      sel.onchange = () => {
        if (!sel.value) return;
        saveKidId(sel.value);
        activeCharId = sel.value;
        aiVoiceTouched = false;
        switchTab('play');
      };
      el.appendChild(sel);
    }

    if (mine.length) {
      const addChip = document.createElement('button');
      addChip.type = 'button';
      addChip.className = `kid-chip${activeTab === 'studio' ? ' is-active' : ''}`;
      addChip.textContent = '➕ New';
      addChip.onclick = () => switchTab('studio');
      el.appendChild(addChip);
    }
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
  // Studio Pickers & Character Forge Submission
  // =========================================================================
  function renderStudioPickers() {
    if (!catalog) return;

    const stylesEl = document.getElementById('studio-styles');
    stylesEl.innerHTML = '';
    for (const s of catalog.styles) {
      const isFresh = Boolean(s.badge && s.badge.includes('Fresh'));
      const isAlchemy = Boolean(s.featured || s.id === 'artisan-woodcraft');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `style-tile${isAlchemy ? ' is-alchemy' : isFresh ? ' is-fresh' : ''}${draft.styleId === s.id ? ' is-selected' : ''}`;
      b.innerHTML = `
        <div class="style-pill-badge">${s.badge || 'Classic'}</div>
        <strong>${s.emoji || '✨'} ${s.name}</strong>
        <span>${s.desc}</span>
      `;
      b.onclick = () => {
        draft.styleId = s.id;
        renderStudioPickers();
      };
      stylesEl.appendChild(b);
    }

    const outfitsEl = document.getElementById('studio-outfits');
    outfitsEl.innerHTML = '';
    for (const o of getOutfitsFor(draft.subjectType)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `picker-tile${draft.outfitId === o.id ? ' is-selected' : ''}`;
      b.innerHTML = `<span class="tile-emoji">${o.emoji}</span><span class="tile-name">${o.name}</span><span class="tile-badge">${o.badge}</span>`;
      b.onclick = () => {
        draft.outfitId = o.id;
        renderStudioPickers();
      };
      outfitsEl.appendChild(b);
    }

    const propsEl = document.getElementById('studio-props');
    propsEl.innerHTML = '';
    for (const p of getPropsFor(draft.subjectType)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `picker-tile${draft.propId === p.id ? ' is-selected' : ''}`;
      b.innerHTML = `<span class="tile-emoji">${p.emoji}</span><span class="tile-name">${p.name}</span>`;
      b.onclick = () => {
        draft.propId = p.id;
        renderStudioPickers();
      };
      propsEl.appendChild(b);
    }

    renderZoneRow('studio-zones', draft.zone, (zoneId) => {
      draft.zone = zoneId;
      renderStudioPickers();
    });

    // Sync any newly painted custom districts into the Group Photo scene selector
    const famLoc = document.getElementById('join-fam-loc');
    if (famLoc && Array.isArray(catalog.districts)) {
      const prevVal = famLoc.value;
      famLoc.querySelectorAll('option[data-custom-district="1"]').forEach((o) => o.remove());
      const customDists = catalog.districts.filter((d) => !d.builtin);
      const insertBeforeEl = famLoc.querySelector('option[value="interior"]') || null;
      for (const d of customDists) {
        const opt = document.createElement('option');
        opt.value = String(d.index);
        opt.dataset.customDistrict = '1';
        opt.textContent = `${d.emoji || '✨'} ${d.name}`;
        famLoc.insertBefore(opt, insertBeforeEl);
      }
      if (prevVal && [...famLoc.options].some((o) => o.value === prevVal)) {
        famLoc.value = prevVal;
      }
    }
  }

  function renderZoneRow(containerId, selectedId, onSelect) {
    const el = document.getElementById(containerId);
    el.innerHTML = '';
    for (const z of catalog.zones) {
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
      showStatus('studio-status', 'Type a name first!', true);
      document.getElementById('kid-name').focus();
      return;
    }
    if (!draft.photoItems.length && !draft.posterBlob) {
      showStatus('studio-status', 'Add at least 1 photo (or video clip) so Nano Banana 3 can sculpt your character!', true);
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
            'Needle-felting your adorable Rankin/Bass holiday pup with Nano Banana 3...',
            'Stitching their tiny holiday costume & jingle collar...',
            'Dropping them into North Pole Nashville...',
          ]
        : [
            'Sculpting your Rankin/Bass clay & felt figurine with Nano Banana 3...',
            'Tailoring your festive holiday outfit & boots...',
            'Dropping you right into North Pole Nashville...',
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
      form.append('customNotes', document.getElementById('kid-notes').value.trim());
      form.append('styleId', draft.styleId);
      form.append('outfitId', draft.outfitId);
      form.append('propId', draft.propId);
      form.append('zone', draft.zone);

      draft.photoItems.slice(0, 3).forEach((item, i) => {
        form.append('photos', item.file, `photo-${i}.jpg`);
      });
      if (draft.videoFile) form.append('video', draft.videoFile, draft.videoFile.name || 'clip.mp4');
      if (draft.posterBlob) form.append('poster', draft.posterBlob, 'poster.jpg');
      if (draft.voiceBlob) form.append('voice', draft.voiceBlob, 'greeting.wav');

      const res = await fetch(`/api/characters?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not sculpt character');

      upsertChar(data.character);
      saveKidId(data.character.id);
      activeCharId = data.character.id;

      // Reset draft
      draft.photoItems.forEach((p) => URL.revokeObjectURL(p.url));
      draft.photoItems = [];
      draft.videoFile = null;
      draft.posterBlob = null;
      draft.voiceBlob = null;
      if (draft.voicePreviewUrl) URL.revokeObjectURL(draft.voicePreviewUrl);
      draft.voicePreviewUrl = null;
      document.getElementById('studio-voice-audio').style.display = 'none';
      document.getElementById('btn-studio-voice-clear').style.display = 'none';
      document.getElementById('kid-name').value = '';
      document.getElementById('kid-notes').value = '';
      renderPhotoThumbs();

      switchTab('play');
      showStatus(
        'play-status',
        data.character.voiceAudioUrl
          ? `🎉 ${data.character.name} is LIVE! Animated poses + Talking Claymation Premiere are finishing right now!`
          : `🎉 ${data.character.name} is LIVE on the Big Screen! Your 4 stop-motion poses are finishing now...`,
        false
      );
    } catch (err) {
      showStatus('studio-status', err.message, true);
    } finally {
      clearInterval(msgTimer);
      prog.classList.add('is-hidden');
      btn.disabled = false;
    }
  }

  // =========================================================================
  // Play, Targeted Snowballs, Talking Video, 3D Toy & Wardrobe Closet
  // =========================================================================
  function renderSnowballTargets() {
    const wrap = document.getElementById('snowball-targets');
    wrap.innerHTML = '';

    const options = [{ id: '', label: '🎲 Anyone' }];
    for (const c of allCharacters) {
      if (c.id === activeCharId) continue;
      options.push({ id: c.id, label: `${c.subjectType === 'pet' ? '🐾' : '🎯'} ${c.name}` });
    }
    options.push({ id: 'frosty', label: '⛄ Frosty' });

    for (const opt of options) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `target-pill${snowballTargetId === opt.id ? ' is-selected' : ''}`;
      b.textContent = opt.label;
      b.onclick = () => {
        snowballTargetId = opt.id;
        renderSnowballTargets();
      };
      wrap.appendChild(b);
    }
  }

  function renderPlayView(char) {
    if (!char || !catalog) return;
    const isPet = char.subjectType === 'pet';
    document.getElementById('play-kid-name').textContent = `${isPet ? '🐾 ' : ''}${char.name}`;
    const heroStage = document.getElementById('play-hero-stage');
    if (heroStage) {
      const stageImg = char.styleId === 'artisan-woodcraft' ? '/assets/scenes/interior.jpg' : '/assets/scenes/nashville.jpg';
      heroStage.style.backgroundImage = `linear-gradient(180deg, rgba(16, 28, 48, 0.22) 0%, rgba(16, 28, 48, 0.08) 65%, rgba(255, 250, 242, 0.12) 100%), url('${stageImg}')`;
    }
    const heroImg = document.getElementById('play-hero-img');
    heroImg.src = (char.frames && char.frames.idle) || char.heroUrl;

    const badge = document.getElementById('play-status-badge');
    badge.textContent =
      char.sheetStatus === 'generating'
        ? '✨ Forging 4 animated stop-motion poses (~12s)...'
        : char.sheetStatus === 'ready'
          ? '✨ 4-Pose Stop-Motion Active • Live on TV!'
          : '📡 Live in North Pole Nashville!';

    // 4-pose thumbnail strip
    const strip = document.getElementById('play-pose-strip');
    strip.innerHTML = '';
    const poses = isPet
      ? [['idle', 'Sit'], ['wave', 'Paw'], ['dance', 'Hop'], ['snowball', 'Fetch']]
      : [['idle', 'Smile'], ['wave', 'Wave'], ['dance', 'Jam'], ['snowball', 'Snowball']];

    if (char.frames && Object.keys(char.frames).length > 1) {
      poses.forEach(([key, label], idx) => {
        if (!char.frames[key]) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `pose-btn${idx === 0 ? ' is-active' : ''}`;
        b.innerHTML = `<img src="${char.frames[key]}" alt="${label}" /><span>${label}</span>`;
        b.onclick = () => {
          heroImg.src = char.frames[key];
          strip.querySelectorAll('.pose-btn').forEach((x) => x.classList.toggle('is-active', x === b));
        };
        strip.appendChild(b);
      });
    }

    renderSnowballTargets();

    const safeFileName = String(char.name || 'holiday').replace(/[^a-z0-9-_]+/gi, '_');
    const saveHeroBtn = document.getElementById('btn-save-hero-png');
    if (saveHeroBtn) {
      const pngSrc = char.hiResHeroUrl || char.heroUrl || '';
      saveHeroBtn.href = pngSrc;
      saveHeroBtn.download = `${safeFileName}-2k.png`;
      saveHeroBtn.style.display = pngSrc ? 'inline-flex' : 'none';
    }
    const playKeepsakeLink = document.getElementById('link-play-keepsake');
    if (playKeepsakeLink) {
      playKeepsakeLink.href =
        villageSlug === 'holiday-world' ? '/keepsake' : `/v/${encodeURIComponent(villageSlug)}/keepsake`;
    }

    // Talking / Living Movie Slot
    const vidSlot = document.getElementById('slot-living-video');
    const vidBtn = document.getElementById('btn-forge-video');
    const saveVidLink = document.getElementById('link-save-living-video');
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

    // 3D Clay Toy Slot
    const m3dSlot = document.getElementById('slot-model-3d');
    const m3dBtn = document.getElementById('btn-forge-3d');
    const save3dLink = document.getElementById('link-save-model-3d');
    m3dSlot.innerHTML = '';
    if (char.model3dUrl) {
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
      m3dSlot.innerHTML = '<div style="padding:18px 8px;font-size:12px">✨ Sculpting detailed 360° 3D toy (~30s)...</div>';
      m3dBtn.disabled = true;
      m3dBtn.textContent = '✨ Sculpting...';
      if (save3dLink) save3dLink.style.display = 'none';
    } else {
      m3dSlot.innerHTML = '<div style="padding:14px 8px;font-size:11.5px;opacity:0.85">Real 3D toy you can spin &amp; download (.glb)!</div>';
      m3dBtn.disabled = false;
      m3dBtn.textContent = '🧊 Sculpt 3D Toy!';
      m3dBtn.onclick = trigger3dModel;
      if (save3dLink) save3dLink.style.display = 'none';
    }

    // 9:16 Vertical TikTok / Instagram Reel Studio!
    renderReelStudio(char);

    // Type-to-Talk ElevenLabs AI Voice Studio!
    renderAiVoiceStudio(char);

    // 1-Tap Art Style Switcher / Re-Roll Look!
    renderPlayStyles(char);

    // Wardrobe Closet (automatically matches Person vs Pet & active Art Style!)
    const outfitsEl = document.getElementById('play-outfits');
    outfitsEl.innerHTML = '';
    const activeStyleId = char.styleId || 'mix';
    for (const o of getOutfitsFor(char.subjectType || 'person')) {
      const styleKey = `${activeStyleId}__${o.id}`;
      const legacy = char.wardrobe?.[o.id] && (!char.wardrobe[o.id].styleId || char.wardrobe[o.id].styleId === activeStyleId);
      const inCloset = Boolean(char.wardrobe && (char.wardrobe[styleKey] || legacy));
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `picker-tile${char.outfitId === o.id ? ' is-selected' : ''}`;
      b.innerHTML = `
        ${inCloset ? '<span class="closet-tag">✓ Instant</span>' : ''}
        <span class="tile-emoji">${o.emoji}</span>
        <span class="tile-name">${o.name}</span>
      `;
      b.onclick = () => swapWardrobeOutfit(o.id, o.name, inCloset);
      outfitsEl.appendChild(b);
    }

    const customNotesInput = document.getElementById('play-custom-notes');
    if (customNotesInput && document.activeElement !== customNotesInput) {
      customNotesInput.value = char.customNotes || '';
      customNotesInput.placeholder = isPet
        ? 'e.g. red plaid bandana, tiny gold bells, no hat'
        : 'e.g. ugly sweater, dark jeans, sneakers, no hat';
    }

    // Phrases (matches Person vs Pet!)
    renderPhrases(isPet);

    // Dynamic Zones across ALL districts (including newly expanded custom districts!)
    renderZoneRow('play-zones', char.zone, async (zoneId) => {
      const res = await fetch(`/api/characters/${encodeURIComponent(char.id)}?village=${encodeURIComponent(villageSlug)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ village: villageSlug, zone: zoneId }),
      });
      const data = await res.json();
      if (data.character) {
        upsertChar(data.character);
        renderPlayView(data.character);
      }
    });
  }

  function renderAiVoiceStudio(char) {
    const section = document.getElementById('ai-voice-section');
    const pillsEl = document.getElementById('ai-voice-pills');
    const inputEl = document.getElementById('ai-voice-text');
    if (!section || !pillsEl) return;

    const voices = catalog?.aiVoices || [];
    if (!voices.length) {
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
          ? `e.g. Howdy y'all, I'm ${char.name}! Pass the gingerbread dog treats!`
          : `e.g. Howdy y'all, Merry Christmas from ${char.name} in North Pole Nashville!`;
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
          ? `Howdy y'all! I'm ${ch.name}, and I'm on Santa's very good pup list tonight!`
          : `Howdy y'all! Merry Christmas from ${ch?.name || 'us'} at ${currentPartyTitle}!`;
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
          headers: { 'Content-Type': 'application/json' },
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
    el.innerHTML = '';
    const activeStyle = char.styleId || 'mix';
    for (const s of catalog.styles) {
      const isFresh = Boolean(s.badge && s.badge.includes('Fresh'));
      const isAlchemy = Boolean(s.featured || s.id === 'artisan-woodcraft');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `style-tile${isAlchemy ? ' is-alchemy' : isFresh ? ' is-fresh' : ''}${activeStyle === s.id ? ' is-selected' : ''}`;
      b.innerHTML = `
        <div class="style-pill-badge">${s.badge || 'Classic'}</div>
        <strong>${s.emoji || '✨'} ${s.name}</strong>
      `;
      b.onclick = () => switchOrRerollStyle(s.id, s.name, false);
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
            title: `${ch.name} — North Pole Nashville Holiday Reel`,
            text: `Merry Christmas from ${ch.name} at Holiday World! 🎄🎸`,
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
        headers: { 'Content-Type': 'application/json' },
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

  async function swapWardrobeOutfit(outfitId, outfitName, inCloset) {
    if (!activeCharId) return;
    showStatus(
      'play-status',
      inCloset ? `👕 Switching to ${outfitName}...` : `✨ Nano Banana 3 is tailoring ${outfitName} (~12s)...`,
      false
    );
    try {
      const res = await fetch(`/api/characters/${encodeURIComponent(activeCharId)}/outfit?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ village: villageSlug, outfitId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Outfit change failed');
      upsertChar(data.character);
      renderPlayView(data.character);
      showStatus('play-status', `✨ Looking festive in ${outfitName}! Check the big TV!`, false);
    } catch (err) {
      showStatus('play-status', err.message, true);
    }
  }

  async function applyCustomWardrobeNotes() {
    if (!activeCharId) return;
    const ch = allCharacters.find((c) => c.id === activeCharId);
    const inp = document.getElementById('play-custom-notes');
    const btn = document.getElementById('btn-apply-custom-notes');
    const customNotes = (inp?.value || '').trim();
    if (!ch) return;

    const origLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = '✨ Tailoring...';
    showStatus(
      'play-status',
      customNotes
        ? `✨ Nano Banana 3 is tailoring your custom look ("${customNotes}") (~12s)...`
        : '✨ Re-sculpting your clean classic look (~12s)...',
      false
    );
    try {
      const res = await fetch(`/api/characters/${encodeURIComponent(activeCharId)}/outfit?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          village: villageSlug,
          outfitId: ch.outfitId,
          customNotes,
          force: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update custom look');
      upsertChar(data.character);
      renderPlayView(data.character);
      showStatus('play-status', '✨ Custom look tailored & updated live on the Big Screen!', false);
    } catch (err) {
      showStatus('play-status', err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = origLabel;
    }
  }

  async function triggerLivingVideo() {
    if (!activeCharId) return;
    showStatus('play-status', '🎬 Generating 5-sec Rankin/Bass stop-motion movie (~10s)...', false);
    try {
      const res = await fetch(`/api/characters/${encodeURIComponent(activeCharId)}/living-video?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
        headers: { 'Content-Type': 'application/json' },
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
        headers: { 'Content-Type': 'application/json' },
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

  function sendAction(action, text, targetId) {
    if (!activeCharId) return;
    fetch(`/api/characters/${encodeURIComponent(activeCharId)}/action?village=${encodeURIComponent(villageSlug)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ village: villageSlug, action, text, targetId }),
    }).catch(() => {});
  }

  // =========================================================================
  // WebSockets & Event Wiring
  // =========================================================================
  function connectWs() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws?village=${encodeURIComponent(villageSlug)}`);
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        if (msg.type === 'character:added' && msg.character) {
          upsertChar(msg.character);
          if (activeTab === 'play') renderSnowballTargets();
        }
        if (msg.type === 'character:updated' && msg.character) {
          upsertChar(msg.character);
          if (activeCharId === msg.character.id && activeTab === 'play') {
            renderPlayView(msg.character);
          }
        }
        if (msg.type === 'character:removed') {
          allCharacters = allCharacters.filter((c) => c.id !== msg.id);
          if (activeCharId === msg.id) {
            activeCharId = null;
            switchTab('studio');
          } else {
            renderKidSwitcher();
            if (activeTab === 'play') renderSnowballTargets();
          }
        }
        if (msg.type === 'state:sync' && msg.feud && window.HolidayFeudPhone) {
          window.HolidayFeudPhone.onSync(msg.feud);
        }
        if (msg.type === 'feud:sync' && msg.feud && window.HolidayFeudPhone) {
          window.HolidayFeudPhone.onSync(msg.feud);
        }
        if (msg.type === 'district:added' && msg.zones) {
          catalog.districts = msg.districts;
          catalog.zones = msg.zones;
          renderStudioPickers();
          if (activeCharId && activeTab === 'play') {
            const ch = allCharacters.find((c) => c.id === activeCharId);
            if (ch) renderPlayView(ch);
          }
        }
      } catch (_) {}
    };
    ws.onclose = () => setTimeout(connectWs, 3000);
  }

  function wireEvents() {
    document.getElementById('btn-type-person').addEventListener('click', () => setSubjectType('person'));
    document.getElementById('btn-type-pet').addEventListener('click', () => setSubjectType('pet'));

    document.querySelectorAll('.pocket-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    const feudBanner = document.getElementById('feud-live-banner');
    if (feudBanner) {
      feudBanner.addEventListener('click', () => switchTab('feud'));
    }

    document.getElementById('btn-open-camera').addEventListener('click', openGuidedCamera);
    document.getElementById('btn-snap-guided').addEventListener('click', snapGuidedPhoto);
    document.getElementById('btn-close-camera').addEventListener('click', stopGuidedCamera);
    document.getElementById('btn-dog-squeak').addEventListener('click', () => window.HolidayVoiceRecorder.playDogSqueaker());
    document.getElementById('btn-flip-camera').addEventListener('click', () => {
      camFacing = camFacing === 'user' ? 'environment' : 'user';
      openGuidedCamera();
    });

    document.getElementById('btn-pick-photo').addEventListener('click', () => {
      stopGuidedCamera();
      document.getElementById('input-photo').click();
    });
    document.getElementById('btn-pick-video').addEventListener('click', () => {
      stopGuidedCamera();
      document.getElementById('input-video').click();
    });

    document.getElementById('input-photo').addEventListener('change', (e) => {
      for (const f of [...(e.target.files || [])]) {
        if (draft.photoItems.length >= 3) break;
        draft.photoItems.push({ file: f, url: URL.createObjectURL(f) });
      }
      e.target.value = '';
      renderPhotoThumbs();
      showStatus('studio-status', '');
    });

    document.getElementById('input-video').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      draft.videoFile = file;
      draft.posterBlob = await extractVideoPoster(file);
      e.target.value = '';
      renderPhotoThumbs();
      showStatus('studio-status', '🎥 Video added! Nano Banana 3 will sculpt your character from it!', false);
    });

    document.getElementById('btn-studio-voice').addEventListener('click', toggleStudioVoiceRecord);
    document.getElementById('btn-studio-voice-clear').addEventListener('click', () => {
      draft.voiceBlob = null;
      if (draft.voicePreviewUrl) URL.revokeObjectURL(draft.voicePreviewUrl);
      draft.voicePreviewUrl = null;
      document.getElementById('studio-voice-audio').style.display = 'none';
      document.getElementById('btn-studio-voice-clear').style.display = 'none';
    });

    document.getElementById('btn-forge-char').addEventListener('click', forgeNewCharacter);
    document.getElementById('btn-play-record-talk').addEventListener('click', togglePlayVoiceTalk);
    document.getElementById('btn-ai-voice-reel').addEventListener('click', () => generateAiVoiceTalk('reel'));
    document.getElementById('btn-ai-voice-tv').addEventListener('click', () => generateAiVoiceTalk('tv'));
    document.getElementById('btn-make-reel').addEventListener('click', generateSocialReel);
    document.getElementById('btn-reel-record-voice').addEventListener('click', toggleReelVoiceRecord);
    document.getElementById('btn-share-reel').addEventListener('click', shareActiveReel);
    document.getElementById('btn-reel-on-tv').addEventListener('click', () => sendAction('spotlight-reel'));
    document.getElementById('btn-reroll-look').addEventListener('click', () => {
      const ch = allCharacters.find((c) => c.id === activeCharId);
      if (!ch) return;
      const stObj = (catalog?.styles || []).find((s) => s.id === (ch.styleId || 'mix')) || { id: 'mix', name: 'Current Style' };
      switchOrRerollStyle(stObj.id, stObj.name, true);
    });
    const applyCustomBtn = document.getElementById('btn-apply-custom-notes');
    if (applyCustomBtn) applyCustomBtn.addEventListener('click', applyCustomWardrobeNotes);
    const customNotesInput = document.getElementById('play-custom-notes');
    if (customNotesInput) {
      customNotesInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          applyCustomWardrobeNotes();
        }
      });
    }
    document.getElementById('btn-expand-world').addEventListener('click', expandWorldDistrict);

    document.querySelectorAll('.remote-action-btn[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => sendAction(btn.dataset.action));
    });

    document.getElementById('btn-targeted-snowball').addEventListener('click', () => {
      sendAction('snowball', undefined, snowballTargetId || undefined);
    });

    document.getElementById('btn-send-phrase').addEventListener('click', () => {
      const inp = document.getElementById('custom-phrase');
      const text = inp.value.trim();
      if (!text) return;
      sendAction('say', text);
      inp.value = '';
    });

    document.getElementById('btn-add-another').addEventListener('click', () => switchTab('studio'));

    document.getElementById('btn-world-gifts').addEventListener('click', () => {
      fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ village: villageSlug, event: 'gift-drop' }),
      });
    });

    document.getElementById('btn-world-jam').addEventListener('click', () => {
      fetch(`/api/stage/event?village=${encodeURIComponent(villageSlug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ village: villageSlug, event: 'opry-jam' }),
      });
    });

    // 👨‍👩‍👧‍👦 Family & Group Photo + 1080p Movie Studio!
    const joinFamSelected = new Set();
    let lastJoinPoster = null;

    function renderJoinFamilyChips() {
      const box = document.getElementById('join-fam-chips');
      if (!box) return;
      if (!joinFamSelected.size && allCharacters.length) {
        if (activeCharId && allCharacters.some((c) => c.id === activeCharId)) joinFamSelected.add(activeCharId);
        for (const c of allCharacters) {
          if (joinFamSelected.size >= 5) break;
          joinFamSelected.add(c.id);
        }
      }
      box.innerHTML = '';
      for (const c of allCharacters) {
        const picked = joinFamSelected.has(c.id);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn-festive ${picked ? 'btn-pine' : 'btn-cream'}`;
        b.style.cssText = 'padding:4px 9px;font-size:12px';
        b.textContent = `${picked ? '✓ ' : ''}${c.subjectType === 'pet' ? '🐾 ' : ''}${c.name}`;
        b.onclick = () => {
          if (joinFamSelected.has(c.id)) joinFamSelected.delete(c.id);
          else if (joinFamSelected.size < 26) joinFamSelected.add(c.id);
          renderJoinFamilyChips();
        };
        box.appendChild(b);
      }
    }
    window._renderJoinFamilyChips = renderJoinFamilyChips;

    document.getElementById('btn-open-family-studio')?.addEventListener('click', () => {
      switchTab('world');
      renderJoinFamilyChips();
      setTimeout(() => {
        document.getElementById('join-family-studio')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    });

    document.getElementById('btn-join-fam-all')?.addEventListener('click', () => {
      joinFamSelected.clear();
      allCharacters.slice(0, 26).forEach((c) => joinFamSelected.add(c.id));
      renderJoinFamilyChips();
    });

    document.getElementById('btn-join-fam-clear')?.addEventListener('click', () => {
      joinFamSelected.clear();
      renderJoinFamilyChips();
    });

    document.querySelectorAll('.join-fam-preset').forEach((pb) => {
      pb.addEventListener('click', () => {
        const inp = document.getElementById('join-fam-scene');
        if (inp) inp.value = pb.dataset.scene || '';
      });
    });

    document.getElementById('btn-join-fam-paint')?.addEventListener('click', async () => {
      const ids = [...joinFamSelected];
      if (!ids.length) {
        showStatus('join-fam-status', 'Tap at least 1 person or dog above first!', true);
        return;
      }
      const btn = document.getElementById('btn-join-fam-paint');
      btn.disabled = true;
      btn.textContent = '🎨 Painting 2K Group Photo (~15s)...';
      showStatus('join-fam-status', `✨ Painting ${ids.length} character(s) together seamlessly in 2K...`);
      try {
        const res = await fetch(`/api/village/poster?village=${encodeURIComponent(villageSlug)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            village: villageSlug,
            characterIds: ids,
            districtIndex: document.getElementById('join-fam-loc')?.value || '0',
            styleMode: document.getElementById('join-fam-style')?.value || 'match',
            scenePrompt: document.getElementById('join-fam-scene')?.value.trim() || '',
            title: document.getElementById('join-fam-title')?.value.trim() || '',
            hideText: Boolean(document.getElementById('join-fam-notext')?.checked),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not create group photo');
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
        showStatus('join-fam-status', '🎉 2K Group Photo ready & revealed on the Big TV! Tap Animate below to turn it into a 1080p movie!');
      } catch (err) {
        showStatus('join-fam-status', err.message || 'Could not create group photo', true);
      } finally {
        btn.disabled = false;
        btn.textContent = '✨ Create 2K Group Photo (~15s)';
      }
    });

    document.getElementById('btn-join-fam-animate')?.addEventListener('click', async () => {
      if (!lastJoinPoster) return;
      const btn = document.getElementById('btn-join-fam-animate');
      btn.disabled = true;
      btn.textContent = '🎬 Animating 1080p Movie (~40s)...';
      showStatus('join-fam-status', '🎬 MiniMax H3 Max is animating everyone together in 1080p HD with sound...');
      try {
        const res = await fetch(`/api/village/poster/${encodeURIComponent(lastJoinPoster.id)}/video?village=${encodeURIComponent(villageSlug)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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
        showStatus('join-fam-status', '🎉 1080p Family Movie ready & premiering on the Big TV — saved in Keepsakes!');
      } catch (err) {
        showStatus('join-fam-status', err.message || 'Could not animate movie', true);
        btn.disabled = false;
        btn.textContent = '🎬 Animate Into 1080p Movie (~40s)!';
      }
    });

    const newFamBtn = document.getElementById('btn-new-family');
    if (newFamBtn) {
      newFamBtn.addEventListener('click', () => {
        location.href = '/christmas';
      });
    }
  }

  function renderGiftPassBar(gp) {
    if (!gp) return;
    currentGiftPass = gp;
    const bar = document.getElementById('gift-pass-bar');
    const crest = document.getElementById('join-alchemy-crest');
    if (crest) crest.style.display = villageSlug === 'holiday-world' ? 'none' : 'block';
    if (!bar) return;
    if (gp.unlimited || !gp.remaining || !gp.limits) {
      bar.style.display = 'none';
      return;
    }
    const r = gp.remaining;
    const l = gp.limits;
    const label = gp.tierLabel || 'Holiday Gift Pass';
    bar.style.display = 'block';
    bar.textContent = `🎁 ${label}: ${r.characters}/${l.characters} Miniatures • ${r.videos}/${l.videos} 1080P Videos • ${r.posters}/${l.posters} Family Cards`;
  }

  async function init() {
    wireEvents();
    const res = await fetch(`/api/state?village=${encodeURIComponent(villageSlug)}`);
    const data = await res.json();
    catalog = data.catalog;
    allCharacters = data.state.characters || [];
    currentPartyTitle = data.state.partyTitle || 'Holiday World';

    document.title = `${currentPartyTitle} — Holiday Character Studio`;
    document.getElementById('booth-party-title').textContent = `${villageSlug === 'holiday-world' ? '🎸' : '🎄'} ${currentPartyTitle}`;
    document.getElementById('booth-party-sub').textContent = `${data.state.partySubtitle} • People & Pets Welcome!`;
    renderGiftPassBar(data.giftPass);
    document.getElementById('link-full-tv').href =
      villageSlug === 'holiday-world' ? '/' : `/v/${encodeURIComponent(villageSlug)}`;
    document.getElementById('link-keepsake').href =
      villageSlug === 'holiday-world' ? '/book' : `/v/${encodeURIComponent(villageSlug)}/book`;

    renderStudioPickers();
    if (window._renderJoinFamilyChips) window._renderJoinFamilyChips();

    const urlCharId = new URLSearchParams(location.search).get('char');
    const urlChar = urlCharId ? allCharacters.find((c) => c.id === urlCharId) : null;
    const existingMine = myKidIds.filter((id) => allCharacters.some((c) => c.id === id));

    if (urlChar) {
      saveKidId(urlChar.id);
      activeCharId = urlChar.id;
    } else if (existingMine.length) {
      activeCharId = existingMine[existingMine.length - 1];
    }

    if (window.HolidayFeudPhone) {
      window.HolidayFeudPhone.init({
        villageSlug,
        initialFeud: data.feud,
        getActiveChar: () => allCharacters.find((c) => c.id === activeCharId) || null,
        getAllChars: () => allCharacters,
        openStudioTab: () => switchTab('studio'),
        selectChar: (id) => {
          if (!allCharacters.some((c) => c.id === id)) return;
          saveKidId(id);
          activeCharId = id;
          renderKidSwitcher();
          if (window.HolidayFeudPhone) window.HolidayFeudPhone.render();
        },
      });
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
        switchTab('world');
        if (window._renderJoinFamilyChips) window._renderJoinFamilyChips();
        setTimeout(() => {
          document.getElementById('join-family-studio')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      },
      getActiveTab: () => document.querySelector('.pocket-tab.is-active')?.dataset.tab || 'studio',
      getActiveCharName: () => {
        const c = allCharacters.find((x) => x.id === activeCharId);
        return c ? c.name : '';
      },
    };

    const params = new URLSearchParams(location.search);
    const wantedTab = params.get('tab');
    const wantedType = params.get('type');
    if (wantedTab === 'feud') {
      switchTab('feud');
    } else if (wantedTab === 'world') {
      switchTab('world');
      if (window._renderJoinFamilyChips) window._renderJoinFamilyChips();
      setTimeout(() => {
        document.getElementById('join-family-studio')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 150);
    } else if (wantedTab === 'studio') {
      switchTab('studio');
      if (wantedType === 'pet') {
        document.getElementById('btn-type-pet')?.click();
      }
    } else if (activeCharId) {
      switchTab('play');
    } else {
      renderKidSwitcher();
      if (wantedType === 'pet') {
        document.getElementById('btn-type-pet')?.click();
      }
    }

    connectWs();
  }

  init().catch((err) => console.error('Studio init failed:', err));
})();
