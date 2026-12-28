// Holiday World Sound Engine
// Plays bundled instrumental holiday scores (auto-crossfading by district!) and crisp sound effects,
// with optional ElevenLabs announcer TTS when configured and graceful WebAudio fallback.

class HolidayAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.sfxMuted = false;
    this.musicPlaying = false;
    this.ducked = false;
    this.duckSources = new Set();
    this.baseMusicVolume = 0.48;
    const slugMatch = typeof location !== 'undefined' ? location.pathname.match(/^\/v\/([^/]+)/) : null;
    const pathSlug = slugMatch ? decodeURIComponent(slugMatch[1]) : '';
    this.villageSlug = pathSlug || 'holiday-village';
    this.isFlagshipVillage = false;
    this.currentTrackKey = 'vintage-1964';
    this.lastVillageTrackKey = 'vintage-1964';
    this.autoDistrictMusic = true;
    this.inFeudTrack = false;
    this.activeDistrictRotation = null;
    this.activeDistrictKey = '';
    this.recentTrackHistory = [];
    this.loopCrossfadeLeadSec = 1.35;
    this.musicEl = null;
    this.welcomeFlourishEl = null;
    this.candleMomentEl = null;
    this.dancePartyEl = null;
    this.dancePartyStyle = null;
    this.feudSfxDuckTimer = null;
    this.fadeInterval = null;
    this.announcerEl = null;
    this.announcerAbort = null;
    this.guideVoiceEl = null;
    this.guideVoiceAbort = null;
    this.santaSfxEl = null;
    this.ttsEnabled = false;
    this.feudVoiceEl = null;
    this.feudVoiceAbort = null;
    this.ttsCache = new Map();
    this.feudVoiceCache = this.ttsCache;
    this.musicListeners = new Set();

    this.jukeboxOrder = this.buildJukeboxOrder();

    this.tracks = {
      'vintage-1964': {
        url: '/assets/audio/music/vintage-1964.mp3',
        downloadUrl: '/assets/audio/music/vintage-1964.mp3',
        emoji: '🎹',
        label: '1964 Vintage Holiday (Instrumental)',
        shortLabel: '1964 Vintage Holiday',
        subtitle: 'Cozy Background Score • Gingerbread Lane & Main Village',
        isCustom: false,
        isVocal: false,
        isSeamlessLoop: true,
      },
      'cozy-hearth-lullaby': {
        url: '/assets/audio/music/cozy-hearth-lullaby.mp3',
        downloadUrl: '/assets/audio/music/cozy-hearth-lullaby.mp3',
        emoji: '🔥',
        label: 'Cozy Gingerbread Hearth (Instrumental)',
        shortLabel: 'Cozy Hearth Lullaby',
        subtitle: 'Warm Fireside Acoustic & Felt Piano • Gingerbread Hearth & Picture Book',
        isCustom: false,
        isVocal: false,
        isSeamlessLoop: true,
      },
      'workshop-clockwork': {
        url: '/assets/audio/music/workshop-clockwork.mp3',
        downloadUrl: '/assets/audio/music/workshop-clockwork.mp3',
        emoji: '🧸',
        label: 'Clockwork & Tin Soldiers (Instrumental)',
        shortLabel: 'Clockwork & Tin Soldiers',
        subtitle: 'Stop-Motion Toyshop Waltz • Santa’s Toy Workshop',
        isCustom: false,
        isVocal: false,
        isSeamlessLoop: true,
      },
      'starlight-ice-waltz': {
        url: '/assets/audio/music/starlight-ice-waltz.mp3',
        downloadUrl: '/assets/audio/music/starlight-ice-waltz.mp3',
        emoji: '⛸️',
        label: 'Waltz on the Starlight Ice (Instrumental)',
        shortLabel: 'Starlight Ice Waltz',
        subtitle: 'Sweeping Winter Skating Waltz • Starlight Frozen Pond',
        isCustom: false,
        isVocal: false,
        isSeamlessLoop: true,
      },
      'alpine-cocoa-lounge': {
        url: '/assets/audio/music/alpine-cocoa-lounge.mp3',
        downloadUrl: '/assets/audio/music/alpine-cocoa-lounge.mp3',
        emoji: '🏔️',
        label: 'Fireside Cocoa in the Alps (Instrumental)',
        shortLabel: 'Alpine Cocoa Lounge',
        subtitle: 'Cozy Mountain Chalet Folk-Jazz • Alpine Cocoa Chalet',
        isCustom: false,
        isVocal: false,
        isSeamlessLoop: true,
      },
      'nashville-christmas': {
        url: '/assets/audio/music/nashville-christmas.mp3',
        downloadUrl: '/assets/audio/music/nashville-christmas.mp3',
        emoji: '🎸',
        label: 'North Pole Opry Picking (Instrumental)',
        shortLabel: 'North Pole Opry',
        subtitle: 'Acoustic Holiday Picking • North Pole Opry & Reindeer Barn',
        isCustom: false,
        isVocal: false,
        isSeamlessLoop: true,
      },
      'hoboken-cozy': {
        url: '/assets/audio/music/hoboken-cozy.mp3',
        downloadUrl: '/assets/audio/music/hoboken-cozy.mp3',
        emoji: '🎷',
        label: 'Winter Street Cozy Jazz (Instrumental)',
        shortLabel: 'Winter Street Jazz',
        subtitle: 'Mellow Fireside Jazz • Winter Bakery & Cocoa Car',
        isCustom: false,
        isVocal: false,
        isSeamlessLoop: true,
      },
      'feud-theme': {
        url: '/assets/audio/music/feud-theme.mp3',
        downloadUrl: '/assets/audio/music/feud-theme.mp3',
        emoji: '🎯',
        label: 'Holiday Feud Theme',
        shortLabel: 'Holiday Feud Theme',
        subtitle: 'Game Show Instrumental',
        isCustom: false,
        isVocal: false,
        isSeamlessLoop: true,
        volumeScale: 0.72,
      },
      'feud-instrumental': {
        url: '/assets/audio/music/feud-theme.mp3',
        downloadUrl: '/assets/audio/music/feud-theme.mp3',
        emoji: '🎺',
        label: 'Holiday Feud (Instrumental)',
        shortLabel: 'Holiday Feud',
        subtitle: 'Game Show Instrumental',
        isCustom: false,
        isVocal: false,
        isSeamlessLoop: true,
        volumeScale: 0.65,
      },
      'feud-fast-money': {
        url: '/assets/audio/music/feud-fast-money.mp3',
        downloadUrl: '/assets/audio/music/feud-fast-money.mp3',
        emoji: '⏱️',
        label: 'Fast Money Countdown',
        shortLabel: 'Fast Money Countdown',
        subtitle: 'Fast Money Timer Score',
        excludeFromJukebox: true,
        isCustom: false,
        isVocal: false,
        isSeamlessLoop: true,
        volumeScale: 0.72,
      },
    };

    this.sfxUrls = {
      arrival: '/assets/audio/sfx/arrival.mp3',
      sleigh: '/assets/audio/sfx/sleigh-flyby.mp3',
      santa: '/assets/audio/sfx/santa-hohoho.mp3',
      snowball: '/assets/audio/sfx/snowball-pop.mp3',
      gift: '/assets/audio/sfx/gift-open.mp3',
      opry: '/assets/audio/sfx/opry-jam.mp3',
      door: '/assets/audio/sfx/door-knock.mp3',
      tree: '/assets/audio/sfx/tree-sparkle.mp3',
      dogSqueak: '/assets/audio/sfx/dog-squeak.mp3',
      trainWhistle: '/assets/audio/sfx/train-whistle.mp3',
      churchBell: '/assets/audio/sfx/church-bell.mp3',
      crystalChime: '/assets/audio/sfx/crystal-chime.mp3',
      cocoaPour: '/assets/audio/sfx/cocoa-pour.mp3',
      fireCrackle: '/assets/audio/sfx/fire-crackle.mp3',
      feudDing: '/assets/audio/sfx/feud-ding.mp3',
      feudTopAnswer: '/assets/audio/sfx/feud-top-answer.mp3',
      feudStrike: '/assets/audio/sfx/feud-strike.mp3',
      feudBuzz: '/assets/audio/sfx/feud-buzz.mp3',
      feudDuplicate: '/assets/audio/sfx/feud-duplicate.mp3',
      feudRoundWin: '/assets/audio/sfx/feud-round-win.mp3',
      feudVictory: '/assets/audio/sfx/feud-victory.mp3',
      feudApplause: '/assets/audio/sfx/feud-applause.mp3',
      feudTick: '/assets/audio/sfx/feud-tick.mp3',
    };

    this.sfxCache = {};
    this.preloadSfx();
  }

  buildJukeboxOrder() {
    return [
      'vintage-1964',
      'cozy-hearth-lullaby',
      'workshop-clockwork',
      'starlight-ice-waltz',
      'alpine-cocoa-lounge',
      'nashville-christmas',
      'hoboken-cozy',
      'feud-instrumental',
    ];
  }

  preloadSfx() {
    if (typeof Audio === 'undefined') return;
    for (const [key, url] of Object.entries(this.sfxUrls)) {
      const a = new Audio(url);
      a.preload = 'auto';
      this.sfxCache[key] = a;
    }
  }

  ensureContext() {
    if (this.muted || this.sfxMuted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setVillageSlug(slug) {
    const clean = String(slug || '').trim();
    if (!clean) return;
    this.villageSlug = clean;
    this.isFlagshipVillage = false;
    this.jukeboxOrder = this.buildJukeboxOrder();
  }

  unlockAudio() {
    if (this.muted) return;
    this.ensureContext();
  }

  isSantaLiveActive() {
    try {
      return Boolean(
        window.SantaLiveVoice &&
          typeof window.SantaLiveVoice.isActive === 'function' &&
          window.SantaLiveVoice.isActive()
      );
    } catch (_) {
      return false;
    }
  }

  isFeudActive() {
    try {
      if (this.inFeudTrack) return true;
      if (typeof document !== 'undefined' && document.querySelector('#feud-theater.is-active, .mode-feud')) {
        return true;
      }
    } catch (_) {}
    return false;
  }

  getActiveVoiceChannel() {
    if (this.isSantaLiveActive()) return 'santa-live';
    if (this.feudVoiceEl) return 'feud-host';
    if (this.guideVoiceEl) return 'santa-guide';
    if (this.announcerEl) return 'santa-announce';
    if (this.santaSfxEl) return 'santa-hohoho';
    return null;
  }

  getAudioBusState() {
    return {
      muted: this.muted,
      sfxMuted: this.sfxMuted,
      musicPlaying: this.musicPlaying,
      currentTrackKey: this.currentTrackKey,
      ducked: this.ducked,
      duckSources: Array.from(this.duckSources),
      activeVoice: this.getActiveVoiceChannel(),
      santaLiveActive: this.isSantaLiveActive(),
      feudActive: this.isFeudActive(),
      villageSlug: this.villageSlug || null,
      ttsEnabled: this.ttsEnabled,
      ttsCacheSize: this.ttsCache.size,
    };
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) {
      this.stopMusic();
      this.stopAllSpeech();
    }
  }

  setSfxMuted(muted) {
    this.sfxMuted = Boolean(muted);
    return !this.sfxMuted;
  }

  toggleSfx() {
    this.sfxMuted = !this.sfxMuted;
    return !this.sfxMuted;
  }

  playSfx(key, volume = 0.65, fallbackFn = null) {
    if (this.muted || this.sfxMuted) return;
    const base = this.sfxCache[key];
    if (base) {
      try {
        const clone = base.cloneNode();
        clone.volume = Math.max(0, Math.min(1, volume));
        const p = clone.play();
        if (p && p.catch) {
          p.catch(() => {
            if (fallbackFn) fallbackFn();
          });
        }
        return;
      } catch (_) {}
    }
    if (fallbackFn) fallbackFn();
  }

  playTone(freq, duration = 0.3, startOffset = 0, gainPeak = 0.1, type = 'triangle') {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playArrival() {
    this.playSfx('arrival', 0.68, () => {
      [523.25, 659.25, 783.99, 1046.5].forEach((n, i) => this.playTone(n, 0.45, i * 0.08, 0.1));
    });
  }

  stopWelcomeFlourish() {
    if (this.welcomeFlourishEl) {
      try {
        this.welcomeFlourishEl.pause();
        this.welcomeFlourishEl.currentTime = 0;
      } catch (_) {}
      this.welcomeFlourishEl = null;
    }
  }

  playWelcomeFlourish() {
    if (this.muted || this.sfxMuted || this.isSantaLiveActive() || this.isFeudActive()) return;
    if (this.musicPlaying) {
      this.playSfx('tree', 0.42);
      return;
    }
    this.playArrival();
  }

  stopMemorialCandleMoment({ restoreDuck = true } = {}) {
    if (this.candleMomentEl) {
      try {
        this.candleMomentEl.pause();
        this.candleMomentEl.currentTime = 0;
      } catch (_) {}
      this.candleMomentEl = null;
    }
    if (restoreDuck) {
      this.duckMusic(false, 'memorial-candle', 900);
    }
  }

  playMemorialCandleMoment() {
    if (this.muted || this.isSantaLiveActive() || this.isFeudActive()) {
      return { playing: false, skipped: true };
    }
    this.playCrystalChime();
    return { playing: true, fallback: true };
  }

  resolveDancePartyStyle(style = 'auto') {
    const s = String(style || 'auto').trim().toLowerCase();
    if (s === 'folk' || s === 'jig') return 'folk';
    return 'opry';
  }

  stopDancePartyTrack({ restoreDuck = true } = {}) {
    if (this.dancePartyEl) {
      try {
        this.dancePartyEl.pause();
        this.dancePartyEl.currentTime = 0;
      } catch (_) {}
      this.dancePartyEl = null;
    }
    this.dancePartyStyle = null;
    if (restoreDuck) {
      this.duckMusic(false, 'dance-party', 800);
    }
  }

  playDancePartyTrack(style = 'auto') {
    const resolved = this.resolveDancePartyStyle(style);
    if (this.muted || this.sfxMuted || this.isSantaLiveActive()) {
      return { style: resolved, playing: false };
    }
    this.playOpryJam();
    return { style: resolved, playing: true };
  }

  playSleighBells(delaySec = 0) {
    const trigger = () => {
      this.playSfx('sleigh', 0.62, () => {
        [2637, 3136, 3520, 4186].forEach((n, i) => this.playTone(n, 0.2, i * 0.11, 0.04, 'sine'));
      });
    };
    if (delaySec > 0) setTimeout(trigger, Math.round(delaySec * 1000));
    else trigger();
  }

  stopSantaHoHoHo() {
    if (this.santaSfxEl) {
      try {
        this.santaSfxEl.pause();
        this.santaSfxEl.currentTime = 0;
      } catch (_) {}
      this.santaSfxEl = null;
    }
    this.duckMusic(false, 'santa-hohoho');
  }

  playSantaHoHoHo() {
    if (this.muted || this.isSantaLiveActive()) return;
    this.stopSantaHoHoHo();
    this.duckMusic(true, 'santa-hohoho');
    try {
      const a = new Audio(this.sfxUrls.santa);
      this.santaSfxEl = a;
      a.volume = 0.85;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (this.santaSfxEl === a) this.santaSfxEl = null;
        this.duckMusic(false, 'santa-hohoho');
      };
      a.onended = done;
      a.onerror = done;
      a.play().catch(done);
    } catch (_) {
      this.duckMusic(false, 'santa-hohoho');
    }
  }

  playGiftOpen() {
    this.playSfx('gift', 0.72, () => this.playTreeSparkle());
  }

  playOpryJam() {
    this.playSfx('opry', 0.68, () => this.playArrival());
  }

  playTreeSparkle() {
    this.playSfx('tree', 0.62, () => {
      [659.25, 783.99, 987.77, 1318.5].forEach((n, i) => this.playTone(n, 0.35, i * 0.06, 0.08));
    });
  }

  playDoorKnock() {
    this.playSfx('door', 0.68, () => {
      this.playTone(170, 0.09, 0, 0.14, 'sine');
      this.playTone(155, 0.09, 0.13, 0.14, 'sine');
    });
  }

  playSnowballPop() {
    this.playSfx('snowball', 0.56, () => {
      this.playTone(340, 0.12, 0, 0.09, 'sine');
    });
  }

  playGiggleChime() {
    this.playSfx('gift', 0.48, () => {
      [783.99, 987.77, 1174.66].forEach((n, i) => this.playTone(n, 0.22, i * 0.06, 0.07));
    });
  }

  playTrainWhistle() {
    this.playSfx('trainWhistle', 0.72, () => {
      this.playTone(440, 0.5, 0, 0.09, 'triangle');
      this.playTone(554.37, 0.5, 0.04, 0.08, 'triangle');
    });
  }

  playChurchBell() {
    this.playSfx('churchBell', 0.7, () => {
      this.playTone(392, 0.9, 0, 0.11, 'sine');
      this.playTone(784, 0.7, 0.02, 0.05, 'sine');
    });
  }

  playCrystalChime() {
    this.playSfx('crystalChime', 0.72, () => {
      [1046.5, 1318.5, 1567.98, 2093].forEach((n, i) => this.playTone(n, 0.5, i * 0.07, 0.06, 'sine'));
    });
  }

  playCocoaPour() {
    this.playSfx('cocoaPour', 0.68, () => this.playGiggleChime());
  }

  playFireCrackle() {
    this.playSfx('fireCrackle', 0.68, () => this.playTreeSparkle());
  }

  async fetchTtsUrl(text, voiceKey = 'santa', signal = null) {
    const cleanText = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 260);
    if (!cleanText) return null;
    const cacheKey = `${voiceKey}:${cleanText.toLowerCase()}`;
    const existing = this.ttsCache.get(cacheKey);
    if (existing) {
      this.ttsCache.delete(cacheKey);
      this.ttsCache.set(cacheKey, existing);
      return existing;
    }

    const qs = this.villageSlug ? `?village=${encodeURIComponent(this.villageSlug)}` : '';
    const res = await fetch(`/api/tts/announce${qs}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: signal || undefined,
      body: JSON.stringify({
        text: cleanText,
        voiceKey,
        village: this.villageSlug || undefined,
      }),
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (signal && signal.aborted) return null;
    const url = URL.createObjectURL(blob);
    if (this.ttsCache.size >= 60) {
      const oldest = this.ttsCache.keys().next().value;
      const oldUrl = this.ttsCache.get(oldest);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      this.ttsCache.delete(oldest);
    }
    this.ttsCache.set(cacheKey, url);
    return url;
  }

  stopAnnouncement() {
    if (this.announcerAbort) {
      try { this.announcerAbort.abort(); } catch (_) {}
      this.announcerAbort = null;
    }
    if (this.announcerEl) {
      try {
        this.announcerEl.pause();
        this.announcerEl.currentTime = 0;
      } catch (_) {}
      this.announcerEl = null;
    }
    this.duckMusic(false, 'santa-announce');
  }

  stopGuideVoice() {
    if (this.guideVoiceAbort) {
      try { this.guideVoiceAbort.abort(); } catch (_) {}
      this.guideVoiceAbort = null;
    }
    if (this.guideVoiceEl) {
      try {
        this.guideVoiceEl.pause();
        this.guideVoiceEl.currentTime = 0;
      } catch (_) {}
      this.guideVoiceEl = null;
    }
    this.duckMusic(false, 'santa-guide');
  }

  stopAllSpeech({ except = null } = {}) {
    if (except !== 'santa-announce') this.stopAnnouncement();
    if (except !== 'feud-host') this.stopFeudVoice();
    if (except !== 'santa-guide') this.stopGuideVoice();
    if (except !== 'santa-hohoho') this.stopSantaHoHoHo();
  }

  async playGuideVoice(text, { voiceKey = 'santa', onStart = null, onEnd = null } = {}) {
    if (this.muted || !text || !this.ttsEnabled) {
      if (onEnd) onEnd();
      return false;
    }
    if (this.isSantaLiveActive()) {
      if (onEnd) onEnd();
      return false;
    }
    this.stopAnnouncement();
    this.stopGuideVoice();
    const controller = new AbortController();
    this.guideVoiceAbort = controller;
    try {
      const url = await this.fetchTtsUrl(text, voiceKey, controller.signal);
      if (!url || controller.signal.aborted || this.isSantaLiveActive()) {
        if (onEnd) onEnd();
        return false;
      }
      this.duckMusic(true, 'santa-guide');
      const a = new Audio(url);
      this.guideVoiceEl = a;
      a.volume = 0.9;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (this.guideVoiceEl === a) this.guideVoiceEl = null;
        this.duckMusic(false, 'santa-guide');
        if (onEnd) onEnd();
      };
      a.onended = done;
      a.onerror = done;
      if (onStart) onStart();
      await a.play().catch(done);
      return true;
    } catch (_) {
      this.duckMusic(false, 'santa-guide');
      if (onEnd) onEnd();
      return false;
    }
  }

  async playAnnouncement(
    text,
    { allowWhenMusicOff = false, fallbackFn = null, voiceKey = 'santa', localOnly = false, forceDuringFeud = false } = {}
  ) {
    if (this.muted || !text) return;
    if (this.isSantaLiveActive()) return;
    if (!forceDuringFeud && (this.isFeudActive() || this.feudVoiceEl || this.guideVoiceEl)) {
      return;
    }
    if (localOnly || !this.ttsEnabled) {
      if (typeof fallbackFn === 'function') fallbackFn();
      return;
    }
    if (!allowWhenMusicOff && !this.musicPlaying) return;

    this.stopAnnouncement();
    const controller = new AbortController();
    this.announcerAbort = controller;
    try {
      const url = await this.fetchTtsUrl(text, voiceKey, controller.signal);
      if (!url || controller.signal.aborted) {
        if (!controller.signal.aborted && typeof fallbackFn === 'function') fallbackFn();
        return;
      }
      if (this.isSantaLiveActive() || (!forceDuringFeud && (this.isFeudActive() || this.feudVoiceEl))) {
        return;
      }
      this.duckMusic(true, 'santa-announce');
      const a = new Audio(url);
      this.announcerEl = a;
      a.volume = 0.88;
      let finished = false;
      const cleanup = () => {
        if (finished) return;
        finished = true;
        if (this.announcerEl === a) this.announcerEl = null;
        this.duckMusic(false, 'santa-announce');
      };
      a.onended = cleanup;
      a.onerror = () => {
        cleanup();
        if (typeof fallbackFn === 'function') fallbackFn();
      };
      a.play().catch(cleanup);
    } catch (_) {
      this.duckMusic(false, 'santa-announce');
      if (typeof fallbackFn === 'function') fallbackFn();
    }
  }

  defaultTrackKey() {
    return 'vintage-1964';
  }

  pictureBookDefaultTrackKey() {
    return 'cozy-hearth-lullaby';
  }

  getDistrictRotation(districtId, meta = {}) {
    const rawId = String(districtId || '').trim();
    const id = rawId.toLowerCase();
    const roomId = String(meta?.roomId || '').trim().toLowerCase();

    if (id === 'feud-live' || id === 'feud-gameplay' || id === 'feud-live-loop') {
      return ['feud-instrumental'];
    }
    if (id === 'feud' || id === 'feud-theme' || id === 'feud-lobby') {
      return ['feud-theme'];
    }
    if (id === 'feud-fast-money') return ['feud-fast-money'];

    if (roomId === 'gingerbread-hearth' || id === 'gingerbread-hearth' || id === 'interior') return ['cozy-hearth-lullaby'];
    if (id === 'gingerbread') return ['vintage-1964'];
    if (id === 'nashville') return ['nashville-christmas'];
    if (id === 'ranch' || roomId === 'reindeer-barn-interior' || id === 'reindeer-barn-interior') return ['nashville-christmas'];
    if (id === 'workshop' || roomId === 'workshop-floor' || id === 'workshop-floor') return ['workshop-clockwork'];
    if (id === 'express' || roomId === 'express-railcar-interior' || id === 'express-railcar-interior') return ['hoboken-cozy'];
    if (id === 'rink') return ['starlight-ice-waltz'];
    if (id === 'chalet' || roomId === 'chalet-lounge' || id === 'chalet-lounge') return ['alpine-cocoa-lounge'];
    if (roomId === 'hoboken-bakery-interior' || id === 'hoboken-bakery-interior' || id === 'hoboken') return ['hoboken-cozy'];

    if (rawId && this.tracks[rawId]) return [rawId];
    return [this.defaultTrackKey()];
  }

  trackKeyForDistrict(districtId, meta = {}) {
    const rot = this.getDistrictRotation(districtId, meta);
    return rot[0] || this.defaultTrackKey();
  }

  pickNextAutoTrack(currentKey) {
    const rot = Array.isArray(this.activeDistrictRotation) && this.activeDistrictRotation.length
      ? this.activeDistrictRotation.filter((k) => this.tracks[k])
      : null;
    if (rot && rot.length > 1) {
      const idx = rot.indexOf(currentKey);
      return rot[(idx + 1) % rot.length];
    }
    const pool = this.jukeboxOrder.filter((k) => this.tracks[k] && !this.tracks[k].excludeFromJukebox && k !== currentKey);
    if (pool.length) {
      const curIdx = this.jukeboxOrder.indexOf(currentKey);
      const candidate = this.jukeboxOrder[(curIdx + 1) % this.jukeboxOrder.length];
      if (candidate && candidate !== currentKey && this.tracks[candidate] && !this.tracks[candidate].excludeFromJukebox) return candidate;
      return pool[0];
    }
    return currentKey;
  }

  getCurrentTrack() {
    const fallback = this.defaultTrackKey();
    const key = this.currentTrackKey || fallback;
    const t = this.tracks[key] || this.tracks[fallback];
    return { key, ...t };
  }

  getJukeboxTracks() {
    return this.jukeboxOrder
      .filter((k) => this.tracks[k] && !this.tracks[k].excludeFromJukebox)
      .map((k, idx) => ({ key: k, index: idx + 1, ...this.tracks[k] }));
  }

  getInstrumentalTracks() {
    return this.getJukeboxTracks();
  }

  onMusicChange(listener) {
    if (typeof listener === 'function') this.musicListeners.add(listener);
  }

  notifyMusicState() {
    for (const fn of this.musicListeners) {
      try { fn(this.musicPlaying, this.currentTrackKey, this.getCurrentTrack()); } catch (_) {}
    }
  }

  setVolume(vol) {
    const v = Math.max(0.05, Math.min(1, Number(vol) || 0.48));
    this.baseMusicVolume = v;
    if (this.musicEl && this.musicPlaying) {
      this.musicEl.volume = this.targetMusicVolume(this.musicEl.__volOverride, this.currentTrackKey);
    }
  }

  targetMusicVolume(volumeOverride = null, trackKey = this.currentTrackKey) {
    const tr = this.tracks[trackKey];
    const scale = Number.isFinite(Number(tr?.volumeScale)) ? Math.max(0.2, Math.min(1, Number(tr.volumeScale))) : 1;
    const hasOverride = volumeOverride !== null && volumeOverride !== undefined && Number.isFinite(Number(volumeOverride));
    const base = hasOverride
      ? Math.max(0.05, Math.min(1, Number(volumeOverride)))
      : Math.max(0.05, Math.min(1, this.baseMusicVolume * scale));
    if (!this.ducked) return base;
    if (this.duckSources.size === 1 && this.duckSources.has('feud-sfx')) {
      return Math.max(0.05, Math.min(base * 0.44, 0.14));
    }
    return Math.min(0.055, base * 0.18);
  }

  fadeToVolume(el, targetVol, ms = 650) {
    if (!el) return;
    if (el.__fadeTimer) {
      clearInterval(el.__fadeTimer);
      el.__fadeTimer = null;
    }
    const startVol = el.volume;
    const steps = 14;
    let step = 0;
    const timer = setInterval(() => {
      step++;
      const t = Math.min(1, step / steps);
      el.volume = Math.max(0, Math.min(1, startVol + (targetVol - startVol) * t));
      if (t >= 1) {
        clearInterval(timer);
        if (el.__fadeTimer === timer) el.__fadeTimer = null;
      }
    }, Math.max(20, Math.round(ms / steps)));
    el.__fadeTimer = timer;
  }

  duckMusic(shouldDuck, source = 'default', fadeMs = 320) {
    const key = String(source || 'default');
    if (shouldDuck) {
      this.duckSources.add(key);
    } else {
      this.duckSources.delete(key);
    }
    this.ducked = this.duckSources.size > 0;
    if (this.musicEl && this.musicPlaying) {
      const ms = Number.isFinite(Number(fadeMs)) ? Math.max(80, Number(fadeMs)) : 320;
      this.fadeToVolume(this.musicEl, this.targetMusicVolume(this.musicEl.__volOverride, this.currentTrackKey), ms);
    }
  }

  pulseFeudSfxPriority(durationMs = 700) {
    if (!this.inFeudTrack || !this.musicPlaying) return;
    if (this.feudSfxDuckTimer) {
      clearTimeout(this.feudSfxDuckTimer);
      this.feudSfxDuckTimer = null;
    }
    this.duckMusic(true, 'feud-sfx', 110);
    this.feudSfxDuckTimer = setTimeout(() => {
      this.feudSfxDuckTimer = null;
      this.duckMusic(false, 'feud-sfx', 380);
    }, Math.max(250, Number(durationMs) || 700));
  }

  setAutoDistrictMusic(enabled, currentDistrictId = null, meta = {}) {
    this.autoDistrictMusic = Boolean(enabled);
    if (this.autoDistrictMusic && currentDistrictId) {
      this.setDistrictTrack(currentDistrictId, meta);
    } else {
      this.notifyMusicState();
    }
  }

  isFeudTrackKey(trackKey) {
    return (
      trackKey === 'feud' ||
      trackKey === 'feud-theme' ||
      trackKey === 'feud-lobby' ||
      trackKey === 'feud-live' ||
      trackKey === 'feud-gameplay' ||
      trackKey === 'feud-live-loop' ||
      trackKey === 'feud-fast-money'
    );
  }

  playTrack(
    trackKey,
    {
      crossfadeMs = 650,
      rememberAsVillage = true,
      manual = false,
      startTime = null,
      volumeOverride = null,
      forceRestart = false,
      preserveRotation = false,
      loopSingle = false,
    } = {}
  ) {
    const fallback = this.defaultTrackKey();
    const resolvedKey = this.tracks[trackKey] ? trackKey : fallback;
    const nextTrack = this.tracks[resolvedKey];

    if (
      this.musicPlaying &&
      this.musicEl &&
      this.currentTrackKey === resolvedKey &&
      startTime === null &&
      !forceRestart
    ) {
      if (manual) {
        this.autoDistrictMusic = false;
        this.stopMemorialCandleMoment();
      }
      if (volumeOverride !== null) {
        this.musicEl.__volOverride = volumeOverride;
        this.fadeToVolume(this.musicEl, this.targetMusicVolume(volumeOverride, resolvedKey), 350);
      }
      this.notifyMusicState();
      return true;
    }

    this.stopWelcomeFlourish();
    if (manual) this.stopMemorialCandleMoment();
    this.muted = false;
    if (manual) {
      this.autoDistrictMusic = false;
      if (!preserveRotation) this.activeDistrictRotation = null;
    }
    this.currentTrackKey = resolvedKey;
    this.recentTrackHistory = [...this.recentTrackHistory.filter((k) => k !== resolvedKey), resolvedKey].slice(-6);
    if (rememberAsVillage && !this.isFeudTrackKey(resolvedKey)) {
      this.lastVillageTrackKey = resolvedKey;
      this.inFeudTrack = false;
    }
    this.musicPlaying = true;

    const oldEl = this.musicEl;
    const nextEl = new Audio(nextTrack.url);
    nextEl.preload = 'auto';
    nextEl.__volOverride = volumeOverride;

    const isSingleTrackLoop =
      Boolean(loopSingle) ||
      (Boolean(nextTrack.isSeamlessLoop) &&
        (!this.activeDistrictRotation || this.activeDistrictRotation.length <= 1) &&
        (!manual || !this.jukeboxOrder.includes(resolvedKey)));

    nextEl.loop = false;
    nextEl.volume = 0.02;
    this.musicEl = nextEl;

    let loopCrossfaded = false;
    if (isSingleTrackLoop) {
      nextEl.ontimeupdate = () => {
        if (loopCrossfaded || this.musicEl !== nextEl || !this.musicPlaying) return;
        const dur = nextEl.duration;
        if (Number.isFinite(dur) && dur > 8 && dur - nextEl.currentTime <= this.loopCrossfadeLeadSec) {
          loopCrossfaded = true;
          this.playTrack(resolvedKey, {
            crossfadeMs: 1100,
            rememberAsVillage,
            manual,
            volumeOverride,
            forceRestart: true,
            preserveRotation: true,
          });
        }
      };
    }

    nextEl.onended = () => {
      if (this.musicEl !== nextEl || !this.musicPlaying) return;
      if (isSingleTrackLoop) {
        this.playTrack(resolvedKey, {
          crossfadeMs: 850,
          rememberAsVillage,
          manual,
          volumeOverride,
          forceRestart: true,
          preserveRotation: true,
        });
        return;
      }
      if (this.autoDistrictMusic && !manual) {
        const nextKey = this.pickNextAutoTrack(resolvedKey);
        this.playTrack(nextKey, {
          crossfadeMs: 900,
          rememberAsVillage,
          manual: false,
          volumeOverride,
          forceRestart: true,
          preserveRotation: true,
        });
      } else {
        this.nextTrack({ crossfadeMs: 700, volumeOverride });
      }
    };

    const startPlayback = () => {
      if (this.musicEl !== nextEl) return;
      if (Number.isFinite(Number(startTime)) && Number(startTime) > 0) {
        try {
          nextEl.currentTime = Number(startTime);
        } catch (_) {}
      }
      nextEl
        .play()
        .then(() => {
          this.fadeToVolume(nextEl, this.targetMusicVolume(volumeOverride, resolvedKey), crossfadeMs);
          if (oldEl && oldEl !== nextEl) {
            oldEl.ontimeupdate = null;
            oldEl.onended = null;
            this.fadeToVolume(oldEl, 0, Math.min(850, crossfadeMs));
            setTimeout(() => {
              try { oldEl.pause(); } catch (_) {}
            }, Math.min(900, crossfadeMs + 60));
          }
        })
        .catch(() => {
          if (this.musicEl === nextEl) {
            this.musicPlaying = false;
            this.notifyMusicState();
          }
        });
    };

    if (Number.isFinite(Number(startTime)) && Number(startTime) > 0) {
      let started = false;
      const runOnce = () => {
        if (started) return;
        started = true;
        startPlayback();
      };
      nextEl.addEventListener('loadedmetadata', runOnce, { once: true });
      nextEl.addEventListener('canplay', runOnce, { once: true });
      setTimeout(runOnce, 350);
    } else {
      startPlayback();
    }

    this.notifyMusicState();
    return true;
  }

  playTrackAt(trackKey, startSec = 0, opts = {}) {
    return this.playTrack(trackKey, {
      ...opts,
      startTime: Math.max(0, Number(startSec) || 0),
      forceRestart: true,
    });
  }

  nextTrack(opts = {}) {
    const order = this.jukeboxOrder.filter((k) => this.tracks[k] && !this.tracks[k].excludeFromJukebox);
    if (!order.length) return false;
    const curIdx = order.indexOf(this.currentTrackKey);
    const nextIdx = curIdx >= 0 ? (curIdx + 1) % order.length : 0;
    return this.playTrack(order[nextIdx], {
      crossfadeMs: opts.crossfadeMs || 550,
      manual: true,
      volumeOverride: opts.volumeOverride ?? null,
      forceRestart: true,
    });
  }

  prevTrack(opts = {}) {
    const order = this.jukeboxOrder.filter((k) => this.tracks[k] && !this.tracks[k].excludeFromJukebox);
    if (!order.length) return false;
    const curIdx = order.indexOf(this.currentTrackKey);
    const prevIdx = curIdx >= 0 ? (curIdx - 1 + order.length) % order.length : order.length - 1;
    return this.playTrack(order[prevIdx], {
      crossfadeMs: opts.crossfadeMs || 550,
      manual: true,
      volumeOverride: opts.volumeOverride ?? null,
      forceRestart: true,
    });
  }

  stopFeudMusic({ fadeMs = 650 } = {}) {
    if (this.feudSfxDuckTimer) {
      clearTimeout(this.feudSfxDuckTimer);
      this.feudSfxDuckTimer = null;
    }
    this.duckSources.delete('feud-sfx');
    this.ducked = this.duckSources.size > 0;
    const oldEl = this.musicEl;
    this.musicPlaying = false;
    this.musicEl = null;
    if (oldEl) {
      try {
        oldEl.ontimeupdate = null;
        oldEl.onended = null;
        this.fadeToVolume(oldEl, 0, fadeMs);
        setTimeout(() => {
          try {
            oldEl.pause();
            oldEl.currentTime = 0;
          } catch (_) {}
        }, fadeMs + 60);
      } catch (_) {}
    }
    this.notifyMusicState();
  }

  setDistrictTrack(districtId, meta = {}) {
    if (this.isFeudTrackKey(districtId)) {
      const feudKey = this.trackKeyForDistrict(districtId, meta);
      this.inFeudTrack = true;
      this.activeDistrictRotation = [feudKey];
      if (feudKey === this.currentTrackKey && this.musicPlaying) return;
      if (this.musicPlaying && !this.muted) {
        this.playTrack(feudKey, { crossfadeMs: 650, rememberAsVillage: false, preserveRotation: true });
      } else {
        this.currentTrackKey = feudKey;
        this.notifyMusicState();
      }
      return;
    }

    const rotation = this.getDistrictRotation(districtId, meta);
    const districtKey = String(meta?.roomId || districtId || '').toLowerCase();

    if (this.inFeudTrack) {
      this.inFeudTrack = false;
      this.activeDistrictKey = districtKey;
      this.activeDistrictRotation = rotation;
      const resumeKey = this.autoDistrictMusic
        ? rotation[0] || this.defaultTrackKey()
        : this.lastVillageTrackKey || this.defaultTrackKey();
      const shouldResume = (this.musicPlaying || Boolean(meta?.resumeIfAllowed)) && !this.muted;
      if (shouldResume) {
        this.playTrack(resumeKey, { crossfadeMs: 750, preserveRotation: true });
      } else {
        this.currentTrackKey = resumeKey;
        this.notifyMusicState();
      }
      return;
    }

    if (!this.autoDistrictMusic) return;

    this.activeDistrictKey = districtKey;
    this.activeDistrictRotation = rotation;
    if (this.musicPlaying && rotation.includes(this.currentTrackKey)) {
      return;
    }
    const nextKey = rotation[0] || this.defaultTrackKey();
    if (nextKey === this.currentTrackKey) return;
    if (!this.musicPlaying || this.muted) {
      this.currentTrackKey = nextKey;
      this.lastVillageTrackKey = nextKey;
      this.notifyMusicState();
      return;
    }
    this.playTrack(nextKey, { crossfadeMs: 900, preserveRotation: true });
  }

  startMusic(districtId = null, meta = {}) {
    if (this.musicPlaying) {
      if (districtId) this.setDistrictTrack(districtId, meta);
      return true;
    }
    if (this.isFeudTrackKey(districtId)) {
      const feudKey = this.trackKeyForDistrict(districtId, meta);
      this.inFeudTrack = true;
      this.activeDistrictRotation = [feudKey];
      return this.playTrack(feudKey, { crossfadeMs: 650, rememberAsVillage: false, preserveRotation: true });
    }
    if (districtId && this.autoDistrictMusic) {
      const rotation = this.getDistrictRotation(districtId, meta);
      this.activeDistrictKey = String(meta?.roomId || districtId).toLowerCase();
      this.activeDistrictRotation = rotation;
      return this.playTrack(rotation[0] || this.defaultTrackKey(), { crossfadeMs: 650, preserveRotation: true });
    }
    const targetKey = this.lastVillageTrackKey || this.defaultTrackKey();
    return this.playTrack(targetKey, { crossfadeMs: 650 });
  }

  toggleMusic(districtId = null, meta = {}) {
    if (this.musicPlaying) {
      this.stopMusic();
      return false;
    }
    return this.startMusic(districtId, meta);
  }

  stopMusic() {
    this.musicPlaying = false;
    this.stopWelcomeFlourish();
    this.stopMemorialCandleMoment();
    this.stopDancePartyTrack();
    if (this.feudSfxDuckTimer) {
      clearTimeout(this.feudSfxDuckTimer);
      this.feudSfxDuckTimer = null;
    }
    this.duckSources.delete('feud-sfx');
    this.ducked = this.duckSources.size > 0;
    if (this.musicEl) {
      try {
        this.musicEl.ontimeupdate = null;
        this.musicEl.onended = null;
        if (this.musicEl.__fadeTimer) {
          clearInterval(this.musicEl.__fadeTimer);
          this.musicEl.__fadeTimer = null;
        }
        this.musicEl.pause();
        this.musicEl.currentTime = 0;
      } catch (_) {}
      this.musicEl = null;
    }
    this.notifyMusicState();
  }

  stopFeudVoice() {
    if (this.feudVoiceTimer) {
      clearTimeout(this.feudVoiceTimer);
      this.feudVoiceTimer = null;
    }
    if (this.feudVoiceAbort) {
      try { this.feudVoiceAbort.abort(); } catch (_) {}
      this.feudVoiceAbort = null;
    }
    if (this.feudVoiceEl) {
      try {
        this.feudVoiceEl.pause();
        this.feudVoiceEl.currentTime = 0;
      } catch (_) {}
      this.feudVoiceEl = null;
    }
    this.duckMusic(false, 'feud-host');
  }

  playSyncedFeudAudio(audioEvt, { serverOffsetMs = 0, onStart = null, onEnd = null } = {}) {
    if (!audioEvt || !audioEvt.audioUrl || !audioEvt.eventId) return false;
    if (this.muted || this.isSantaLiveActive()) return false;

    if (!this.playedFeudAudioIds) this.playedFeudAudioIds = new Set();
    if (this.playedFeudAudioIds.has(audioEvt.eventId)) return false;

    const estServerNow = Date.now() - (Number(serverOffsetMs) || 0);
    if (audioEvt.createdAt && estServerNow - audioEvt.createdAt > 8500) {
      this.playedFeudAudioIds.add(audioEvt.eventId);
      return false;
    }

    this.playedFeudAudioIds.add(audioEvt.eventId);
    if (this.playedFeudAudioIds.size > 120) {
      const oldest = this.playedFeudAudioIds.values().next().value;
      if (oldest) this.playedFeudAudioIds.delete(oldest);
    }

    this.stopAnnouncement();
    this.stopGuideVoice();
    this.stopFeudVoice();

    const a = new Audio(audioEvt.audioUrl);
    a.preload = 'auto';
    a.volume = 0.94;
    this.feudVoiceEl = a;

    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      if (this.feudVoiceEl === a) this.feudVoiceEl = null;
      this.duckMusic(false, 'feud-host', 550);
      if (onEnd) onEnd(audioEvt);
    };
    a.onended = done;
    a.onerror = done;

    const startPlayback = () => {
      if (this.feudVoiceEl !== a || finished || this.isSantaLiveActive()) {
        done();
        return;
      }
      this.duckMusic(true, 'feud-host', 220);
      a.play()
        .then(() => {
          if (!finished && onStart) onStart(audioEvt);
        })
        .catch(() => {
          done();
        });
    };

    const targetServerMs = Number(audioEvt.startAtServerMs) || 0;
    const delayMs = targetServerMs > 0 ? Math.max(0, Math.min(600, targetServerMs - estServerNow)) : 0;
    if (delayMs > 25) {
      this.feudVoiceTimer = setTimeout(() => {
        this.feudVoiceTimer = null;
        startPlayback();
      }, delayMs);
    } else {
      startPlayback();
    }
    return true;
  }

  async playFeudVoice(text, voiceKey = 'star', { onStart = null, onEnd = null } = {}) {
    if (this.muted || !text) return;
    if (!this.ttsEnabled) return;
    if (this.isSantaLiveActive()) return;
    const cleanText = String(text).trim().slice(0, 260);
    if (!cleanText) return;

    this.stopAnnouncement();
    this.stopGuideVoice();
    this.stopFeudVoice();

    const controller = new AbortController();
    this.feudVoiceAbort = controller;

    try {
      const url = await this.fetchTtsUrl(cleanText, voiceKey, controller.signal);
      if (!url || controller.signal.aborted || this.isSantaLiveActive()) {
        if (onEnd) onEnd();
        return;
      }

      this.duckMusic(true, 'feud-host', 220);
      const a = new Audio(url);
      this.feudVoiceEl = a;
      a.volume = 0.92;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (this.feudVoiceEl === a) this.feudVoiceEl = null;
        this.duckMusic(false, 'feud-host', 550);
        if (onEnd) onEnd();
      };
      a.onended = done;
      a.onerror = done;
      if (onStart) onStart(cleanText);
      await a.play().catch(done);
    } catch (_) {
      this.duckMusic(false, 'feud-host', 550);
      if (onEnd) onEnd();
    }
  }

  playFeudDing(isTopAnswer = false) {
    this.pulseFeudSfxPriority(isTopAnswer ? 1100 : 750);
    const key = isTopAnswer ? 'feudTopAnswer' : 'feudDing';
    this.playSfx(key, isTopAnswer ? 0.9 : 0.84, () => {
      this.playTone(987.77, 0.42, 0, 0.16, 'triangle');
      this.playTone(1318.51, 0.55, 0.055, 0.18, 'triangle');
      if (isTopAnswer) {
        this.playTone(1567.98, 0.65, 0.11, 0.16, 'triangle');
        this.playTone(1975.53, 0.75, 0.165, 0.14, 'sine');
      }
    });
  }

  playFeudStrike() {
    this.pulseFeudSfxPriority(850);
    this.playSfx('feudStrike', 0.9, () => {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [116, 123, 174].forEach((f) => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, now);
        osc.frequency.linearRampToValueAtTime(f * 0.94, now + 0.52);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(920, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.095, now + 0.02);
        gain.gain.setValueAtTime(0.09, now + 0.42);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.58);
      });
    });
  }

  playFeudBuzz() {
    this.pulseFeudSfxPriority(750);
    this.playSfx('feudBuzz', 0.9, () => {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [587.33, 880, 1174.66].forEach((f, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = i === 0 ? 'square' : 'triangle';
        osc.frequency.setValueAtTime(f, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(i === 0 ? 0.08 : 0.12, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.48);
      });
    });
  }

  playFeudDuplicate() {
    this.pulseFeudSfxPriority(700);
    this.playSfx('feudDuplicate', 0.88, () => {
      const ctx = this.ensureContext();
      if (!ctx) return;
      [0, 0.2].forEach((offset, step) => {
        const now = ctx.currentTime + offset;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(step === 0 ? 185 : 152, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.11, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.17);
      });
    });
  }

  playFeudTick(urgent = false) {
    this.playSfx('feudTick', urgent ? 0.72 : 0.48, () => {
      this.playTone(urgent ? 1046.5 : 740, 0.06, 0, urgent ? 0.1 : 0.06, 'sine');
    });
  }

  playFeudApplause() {
    this.pulseFeudSfxPriority(1200);
    this.playSfx('feudApplause', 0.76, () => {
      this.playGiggleChime();
    });
  }

  playFeudRoundWin() {
    this.pulseFeudSfxPriority(1800);
    this.playSfx('feudRoundWin', 0.9, () => {
      const chord = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
      chord.forEach((n, i) => this.playTone(n, 0.52, i * 0.075, 0.13, 'triangle'));
      this.playSleighBells(0.25);
    });
  }

  playFeudVictory() {
    this.pulseFeudSfxPriority(2400);
    this.playSfx('feudVictory', 0.92, () => {
      const fanfare = [
        [523.25, 0], [659.25, 0.1], [783.99, 0.2], [1046.5, 0.32],
        [783.99, 0.48], [1046.5, 0.6], [1318.51, 0.72], [1567.98, 0.86],
      ];
      fanfare.forEach(([f, off]) => this.playTone(f, 0.65, off, 0.14, 'triangle'));
      this.playSleighBells(0.35);
    });
  }
}

window.HolidayAudio = new HolidayAudio();
