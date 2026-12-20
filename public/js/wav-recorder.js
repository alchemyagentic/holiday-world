// Pure-JS 16kHz Mono PCM WAV Voice Recorder with automatic >=5.4s padding
// Guarantees compatibility with fal.ai minimax/h3-max/lip-sync/image-to-video across iPhone, Android, and desktop!

window.HolidayVoiceRecorder = (function () {
  function encodeWav16k(floatSamples, inputSampleRate, minSeconds = 5.4) {
    const targetRate = 16000;
    const ratio = inputSampleRate / targetRate;
    const rawOutLen = Math.floor(floatSamples.length / ratio);
    const minLen = Math.ceil(minSeconds * targetRate);
    const outLen = Math.max(rawOutLen, minLen);

    const buf = new ArrayBuffer(44 + outLen * 2);
    const view = new DataView(buf);

    function writeStr(offset, s) {
      for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
    }

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + outLen * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, outLen * 2, true);

    // Resample with linear interpolation + gentle normalization for clear kid voices!
    let peak = 0.05;
    const resampled = new Float32Array(outLen);
    for (let i = 0; i < rawOutLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const a = floatSamples[idx] || 0;
      const b = floatSamples[idx + 1] || a;
      const val = a + (b - a) * frac;
      resampled[i] = val;
      const abs = Math.abs(val);
      if (abs > peak) peak = abs;
    }

    const gain = Math.min(2.6, 0.88 / peak);
    for (let i = 0; i < outLen; i++) {
      let s = resampled[i] * gain;
      if (s > 1) s = 1;
      if (s < -1) s = -1;
      view.setInt16(44 + i * 2, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
    }

    return new Blob([buf], { type: 'audio/wav' });
  }

  async function recordVoice({ maxSeconds = 6, onTick, onLevel }) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone access requires HTTPS or a supported browser.');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });

    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    if (ctx.state === 'suspended') await ctx.resume();

    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);

    // Direct PCM capture via ScriptProcessorNode (universally supported including iOS Safari!)
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = [];
    let totalSamples = 0;
    let stopped = false;

    processor.onaudioprocess = (e) => {
      if (stopped) return;
      const input = e.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(input));
      totalSamples += input.length;

      if (onLevel) {
        let sum = 0;
        for (let i = 0; i < input.length; i += 8) sum += input[i] * input[i];
        const rms = Math.sqrt(sum / (input.length / 8));
        onLevel(Math.min(1, rms * 5.5));
      }
    };

    const muteGain = ctx.createGain();
    muteGain.gain.value = 0;
    source.connect(processor);
    processor.connect(muteGain);
    muteGain.connect(ctx.destination);

    let resolveFinish;
    const donePromise = new Promise((resolve) => {
      resolveFinish = resolve;
    });

    const startTime = Date.now();
    const tickTimer = setInterval(() => {
      const elapsed = (Date.now() - startTime) / 1000;
      if (onTick) onTick(elapsed, maxSeconds);
      if (elapsed >= maxSeconds) stop();
    }, 100);

    function stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(tickTimer);
      try {
        processor.disconnect();
        muteGain.disconnect();
        source.disconnect();
        stream.getTracks().forEach((t) => t.stop());
      } catch (_) {}

      const merged = new Float32Array(totalSamples);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }

      const wavBlob = encodeWav16k(merged, ctx.sampleRate, 5.4);
      ctx.close().catch(() => {});
      resolveFinish(wavBlob);
    }

    return { stop, done: donePromise };
  }

  // Real ElevenLabs rubber dog squeaker toy sound so dogs look right at the camera lens!
  let squeakAudio = null;
  function playDogSqueaker() {
    try {
      if (!squeakAudio) {
        squeakAudio = new Audio('/assets/audio/sfx/dog-squeak.mp3');
        squeakAudio.preload = 'auto';
      }
      const clone = squeakAudio.cloneNode();
      clone.volume = 0.92;
      const p = clone.play();
      if (p && p.catch) p.catch(() => playSynthSqueaker());
      return;
    } catch (_) {}
    playSynthSqueaker();
  }

  function playSynthSqueaker() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC();
      const now = ctx.currentTime;
      [0, 0.16].forEach((offset) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1950, now + offset);
        osc.frequency.exponentialRampToValueAtTime(3100, now + offset + 0.06);
        osc.frequency.exponentialRampToValueAtTime(1750, now + offset + 0.13);
        g.gain.setValueAtTime(0.001, now + offset);
        g.gain.linearRampToValueAtTime(0.22, now + offset + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.14);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.15);
      });
      setTimeout(() => ctx.close().catch(() => {}), 500);
    } catch (_) {}
  }

  return { recordVoice, playDogSqueaker };
})();
