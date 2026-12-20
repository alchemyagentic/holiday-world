// ElevenLabs Music v2.5 + SFX v3 + Live Santa Announcer Holiday Sound Engine
// Plays real studio MP3 soundtracks (auto-crossfading by district!) and crisp ElevenLabs SFX,
// with graceful WebAudio fallback if files are loading or offline.

class HolidayAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.musicPlaying = false;
    this.ducked = false;
    this.baseMusicVolume = 0.48;
    this.currentTrackKey = 'vintage-1964';
    this.lastVillageTrackKey = 'vintage-1964';
    this.musicEl = null;
    this.fadeInterval = null;
    this.announcerEl = null;
    this.feudVoiceEl = null;
    this.feudVoiceAbort = null;
    this.feudVoiceCache = new Map();
    this.musicListeners = new Set();

    // Included royalty-free holiday scores in jukebox play order
    this.jukeboxOrder = [
      'vintage-1964',
      'nashville-christmas',
      'hoboken-cozy',
      'feud-theme',
    ];

    this.tracks = {
      'vintage-1964': {
        url: '/assets/audio/music/vintage-1964.mp3',
        emoji: '🎹',
        label: '1964 Vintage Holiday',
        subtitle: 'Cozy Classic Holiday Score',
        isCustom: false,
      },
      'nashville-christmas': {
        url: '/assets/audio/music/nashville-christmas.mp3',
        emoji: '🎸',
        label: 'North Pole Acoustic Picking',
        subtitle: 'Warm Acoustic Holiday Score',
        isCustom: false,
      },
      'hoboken-cozy': {
        url: '/assets/audio/music/hoboken-cozy.mp3',
        emoji: '🎷',
        label: 'Cozy Fireside Jazz',
        subtitle: 'Mellow Winter Lounge Jazz',
        isCustom: false,
      },
      'feud-theme': {
        url: '/assets/audio/music/feud-theme.mp3',
        emoji: '🎺',
        label: 'Holiday Feud Theme',
        subtitle: 'Game Show Band Score',
        isCustom: false,
      },
      'feud-instrumental': {
        url: '/assets/audio/music/feud-theme.mp3',
        emoji: '🎺',
        label: 'Holiday Feud (Instrumental)',
        subtitle: 'Game Show Instrumental',
        isCustom: false,
      },
      'feud-fast-money': {
        url: '/assets/audio/music/feud-fast-money.mp3',
        emoji: '⏱️',
        label: 'Fast Money Countdown',
        subtitle: 'Fast Money Timer Score',
        isCustom: false,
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

  preloadSfx() {
    if (typeof Audio === 'undefined') return;
    for (const [key, url] of Object.entries(this.sfxUrls)) {
      const a = new Audio(url);
      a.preload = 'auto';
      this.sfxCache[key] = a;
    }
  }

  ensureContext() {
    if (this.muted) return null;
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

  setMuted(muted) {
    this.muted = muted;
    if (muted) this.stopMusic();
  }

  playSfx(key, volume = 0.65, fallbackFn = null) {
    if (this.muted) return;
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

  playSleighBells(delaySec = 0) {
    const trigger = () => {
      this.playSfx('sleigh', 0.62, () => {
        [2637, 3136, 3520, 4186].forEach((n, i) => this.playTone(n, 0.2, i * 0.11, 0.04, 'sine'));
      });
    };
    if (delaySec > 0) setTimeout(trigger, Math.round(delaySec * 1000));
    else trigger();
  }

  playSantaHoHoHo() {
    this.duckMusic(true);
    if (this.muted) return;
    try {
      const a = new Audio(this.sfxUrls.santa);
      a.volume = 0.85;
      a.onended = () => this.duckMusic(false);
      a.onerror = () => this.duckMusic(false);
      a.play().catch(() => this.duckMusic(false));
    } catch (_) {
      this.duckMusic(false);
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

  // Live ElevenLabs Santa Welcome & Gift-Drop Announcement on Big TV!
  async playAnnouncement(text, { allowWhenMusicOff = false, fallbackFn = null } = {}) {
    if (this.muted || !text) return;
    if (!allowWhenMusicOff && !this.musicPlaying) return;
    if (window.SantaLiveVoice && typeof window.SantaLiveVoice.isActive === 'function' && window.SantaLiveVoice.isActive()) {
      return;
    }
    try {
      const res = await fetch('/api/tts/announce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) {
        if (typeof fallbackFn === 'function') fallbackFn();
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (this.announcerEl) {
        try { this.announcerEl.pause(); } catch (_) {}
      }
      this.duckMusic(true);
      const a = new Audio(url);
      this.announcerEl = a;
      a.volume = 0.88;
      const cleanup = () => {
        URL.revokeObjectURL(url);
        this.duckMusic(false);
      };
      a.onended = cleanup;
      a.onerror = () => {
        cleanup();
        if (typeof fallbackFn === 'function') fallbackFn();
      };
      a.play().catch(cleanup);
    } catch (_) {
      if (typeof fallbackFn === 'function') fallbackFn();
    }
  }

  trackKeyForDistrict(districtId) {
    if (districtId === 'feud' || districtId === 'feud-theme') return 'feud-theme';
    if (districtId === 'feud-fast-money') return 'feud-fast-money';
    if (districtId === 'nashville') return 'nashville-christmas';
    if (districtId === 'hoboken') return 'hoboken-cozy';
    return 'vintage-1964';
  }

  getCurrentTrack() {
    const key = this.currentTrackKey || 'vintage-1964';
    const t = this.tracks[key] || this.tracks['vintage-1964'];
    return { key, ...t };
  }

  getJukeboxTracks() {
    return this.jukeboxOrder
      .filter((k) => this.tracks[k])
      .map((k, idx) => ({ key: k, index: idx + 1, ...this.tracks[k] }));
  }

  getInstrumentalTracks() {
    return ['vintage-1964', 'nashville-christmas', 'hoboken-cozy', 'feud-instrumental']
      .filter((k) => this.tracks[k])
      .map((k) => ({ key: k, ...this.tracks[k] }));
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
    if (this.musicEl && this.musicPlaying && !this.ducked) {
      this.musicEl.volume = v;
    }
  }

  targetMusicVolume() {
    return this.ducked ? Math.min(0.06, this.baseMusicVolume * 0.2) : this.baseMusicVolume;
  }

  fadeToVolume(el, targetVol, ms = 650) {
    if (!el) return;
    const startVol = el.volume;
    const steps = 14;
    let step = 0;
    const timer = setInterval(() => {
      step++;
      const t = Math.min(1, step / steps);
      el.volume = Math.max(0, Math.min(1, startVol + (targetVol - startVol) * t));
      if (t >= 1) clearInterval(timer);
    }, Math.max(20, Math.round(ms / steps)));
  }

  duckMusic(shouldDuck) {
    this.ducked = Boolean(shouldDuck);
    if (this.musicEl && this.musicPlaying) {
      this.fadeToVolume(this.musicEl, this.targetMusicVolume(), 320);
    }
  }

  playTrack(trackKey, { crossfadeMs = 650, rememberAsVillage = true } = {}) {
    const resolvedKey = this.tracks[trackKey] ? trackKey : 'vintage-1964';
    const nextTrack = this.tracks[resolvedKey];
    this.muted = false;
    this.currentTrackKey = resolvedKey;
    if (rememberAsVillage && resolvedKey !== 'feud-fast-money' && resolvedKey !== 'feud-theme') {
      this.lastVillageTrackKey = resolvedKey;
      this.inFeudTrack = false;
    }
    this.musicPlaying = true;

    const oldEl = this.musicEl;
    const nextEl = new Audio(nextTrack.url);
    const inJukebox = this.jukeboxOrder.includes(resolvedKey);
    nextEl.loop = !inJukebox;
    nextEl.volume = 0.02;
    this.musicEl = nextEl;

    if (inJukebox) {
      nextEl.onended = () => {
        if (this.musicEl !== nextEl || !this.musicPlaying) return;
        this.nextTrack();
      };
    }

    nextEl
      .play()
      .then(() => {
        this.fadeToVolume(nextEl, this.targetMusicVolume(), crossfadeMs);
        if (oldEl && oldEl !== nextEl) {
          this.fadeToVolume(oldEl, 0, Math.min(600, crossfadeMs));
          setTimeout(() => {
            try { oldEl.pause(); } catch (_) {}
          }, Math.min(650, crossfadeMs + 50));
        }
      })
      .catch(() => {
        if (this.musicEl === nextEl) {
          this.musicPlaying = false;
          this.notifyMusicState();
        }
      });
    this.notifyMusicState();
    return true;
  }

  nextTrack() {
    const curIdx = this.jukeboxOrder.indexOf(this.currentTrackKey);
    const nextIdx = curIdx >= 0 ? (curIdx + 1) % this.jukeboxOrder.length : 0;
    return this.playTrack(this.jukeboxOrder[nextIdx], { crossfadeMs: 500 });
  }

  prevTrack() {
    const curIdx = this.jukeboxOrder.indexOf(this.currentTrackKey);
    const prevIdx =
      curIdx >= 0
        ? (curIdx - 1 + this.jukeboxOrder.length) % this.jukeboxOrder.length
        : this.jukeboxOrder.length - 1;
    return this.playTrack(this.jukeboxOrder[prevIdx], { crossfadeMs: 500 });
  }

  setDistrictTrack(districtId) {
    // Holiday Feud explicitly switches to Survey Says: Christmas! or Fast Money countdown
    if (districtId === 'feud' || districtId === 'feud-theme' || districtId === 'feud-fast-money') {
      const feudKey = this.trackKeyForDistrict(districtId);
      this.inFeudTrack = true;
      if (feudKey === this.currentTrackKey && this.musicPlaying) return;
      if (this.musicPlaying && !this.muted) {
        this.playTrack(feudKey, { crossfadeMs: 750, rememberAsVillage: false });
      } else {
        this.currentTrackKey = feudKey;
        this.notifyMusicState();
      }
      return;
    }

    // Returning from Holiday Feud restores the previous holiday score!
    if (this.inFeudTrack) {
      this.inFeudTrack = false;
      const resumeKey = this.lastVillageTrackKey || 'vintage-1964';
      if (this.musicPlaying && !this.muted) {
        this.playTrack(resumeKey, { crossfadeMs: 750 });
      } else {
        this.currentTrackKey = resumeKey;
        this.notifyMusicState();
      }
      return;
    }

    // Never cut off a custom vocal song mid-verse when Auto-TV pans districts!
    const active = this.tracks[this.currentTrackKey];
    if (active && active.isCustom) return;

    const nextKey = this.trackKeyForDistrict(districtId);
    if (nextKey === this.currentTrackKey) return;
    if (!this.musicPlaying || this.muted) {
      this.currentTrackKey = nextKey;
      this.notifyMusicState();
      return;
    }
    this.playTrack(nextKey, { crossfadeMs: 850 });
  }

  startMusic(districtId = null) {
    if (this.musicPlaying) {
      if (districtId) this.setDistrictTrack(districtId);
      return true;
    }
    if (districtId === 'feud' || districtId === 'feud-theme' || districtId === 'feud-fast-money') {
      return this.playTrack(this.trackKeyForDistrict(districtId), { crossfadeMs: 650 });
    }
    return this.playTrack(this.lastVillageTrackKey || 'vintage-1964', { crossfadeMs: 650 });
  }

  toggleMusic(districtId = null) {
    if (this.musicPlaying) {
      this.stopMusic();
      return false;
    }
    if (districtId === 'feud' || districtId === 'feud-theme' || districtId === 'feud-fast-money') {
      return this.playTrack(this.trackKeyForDistrict(districtId), { crossfadeMs: 650 });
    }
    return this.playTrack(this.lastVillageTrackKey || 'vintage-1964', { crossfadeMs: 650 });
  }

  stopMusic() {
    this.musicPlaying = false;
    if (this.musicEl) {
      try {
        this.musicEl.onended = null;
        this.musicEl.pause();
        this.musicEl.currentTime = 0;
      } catch (_) {}
      this.musicEl = null;
    }
    this.notifyMusicState();
  }

  // =========================================================================
  // North Pole Holiday Feud — ElevenLabs Studio SFX v3 + Live AI Game Show Host!
  // =========================================================================

  stopFeudVoice() {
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
    this.duckMusic(false);
  }

  /**
   * Speak a punchy Holiday Feud Host line via ElevenLabs TTS (independent of music toggle!),
   * with automatic music ducking, in-memory Blob URL caching, and clean interrupt on newer lines.
   */
  async playFeudVoice(text, voiceKey = 'star', { onStart = null, onEnd = null } = {}) {
    if (this.muted || !text) return;
    const cleanText = String(text).trim().slice(0, 260);
    if (!cleanText) return;

    this.stopFeudVoice();

    const cacheKey = `${voiceKey}:${cleanText}`;
    const controller = new AbortController();
    this.feudVoiceAbort = controller;

    try {
      let url = this.feudVoiceCache.get(cacheKey);
      if (!url) {
        const res = await fetch('/api/tts/announce', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ text: cleanText, voiceKey }),
        });
        if (!res.ok) return;
        const blob = await res.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        if (this.feudVoiceCache.size >= 50) {
          const oldest = this.feudVoiceCache.keys().next().value;
          const oldUrl = this.feudVoiceCache.get(oldest);
          if (oldUrl) URL.revokeObjectURL(oldUrl);
          this.feudVoiceCache.delete(oldest);
        }
        this.feudVoiceCache.set(cacheKey, url);
      }

      if (controller.signal.aborted) return;
      this.duckMusic(true);
      const a = new Audio(url);
      this.feudVoiceEl = a;
      a.volume = 0.92;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (this.feudVoiceEl === a) this.feudVoiceEl = null;
        this.duckMusic(false);
        if (onEnd) onEnd();
      };
      a.onended = done;
      a.onerror = done;
      if (onStart) onStart(cleanText);
      await a.play().catch(done);
    } catch (_) {
      this.duckMusic(false);
      if (onEnd) onEnd();
    }
  }

  // Iconic bright "DING!" (or #1 Top Answer jackpot chime!) via ElevenLabs SFX v3
  playFeudDing(isTopAnswer = false) {
    const key = isTopAnswer ? 'feudTopAnswer' : 'feudDing';
    this.playSfx(key, isTopAnswer ? 0.84 : 0.78, () => {
      this.playTone(987.77, 0.42, 0, 0.16, 'triangle');
      this.playTone(1318.51, 0.55, 0.055, 0.18, 'triangle');
      if (isTopAnswer) {
        this.playTone(1567.98, 0.65, 0.11, 0.16, 'triangle');
        this.playTone(1975.53, 0.75, 0.165, 0.14, 'sine');
      }
    });
  }

  // Classic harsh TV game-show "BZZZT!" red-X strike horn
  playFeudStrike() {
    this.playSfx('feudStrike', 0.84, () => {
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

  // Dramatic Face-Off podium buzzer slam!
  playFeudBuzz() {
    this.playSfx('feudBuzz', 0.84, () => {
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

  // Fast Money duplicate answer "UH-UH!" double-honk
  playFeudDuplicate() {
    this.playSfx('feudDuplicate', 0.84, () => {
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

  // Fast Money studio countdown clock tick
  playFeudTick(urgent = false) {
    this.playSfx('feudTick', urgent ? 0.65 : 0.42, () => {
      this.playTone(urgent ? 1046.5 : 740, 0.06, 0, urgent ? 0.1 : 0.06, 'sine');
    });
  }

  // Warm 1960s studio audience applause & cheer burst!
  playFeudApplause() {
    this.playSfx('feudApplause', 0.66, () => {
      this.playGiggleChime();
    });
  }

  // Steal / Board Cleared / Round Win brass fanfare + crowd applause!
  playFeudRoundWin() {
    this.playSfx('feudRoundWin', 0.84, () => {
      const chord = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
      chord.forEach((n, i) => this.playTone(n, 0.52, i * 0.075, 0.13, 'triangle'));
      this.playSleighBells(0.25);
    });
  }

  // Grand Championship Trophy Fanfare!
  playFeudVictory() {
    this.playSfx('feudVictory', 0.88, () => {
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
