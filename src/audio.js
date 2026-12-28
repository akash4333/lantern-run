/**
 * Procedural Web Audio synthesizer & tactile foley engine for Lantern Run.
 * Features a twilight echo send bus, volume control, per-event throttling,
 * subtle organic pitch variation, and safe fallback when Web Audio is absent.
 */

const AUDIO_PENTATONIC_HZ = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0,  // A5
  1046.5, // C6
  1174.66, // D6
  1318.51, // E6
];

const AUDIO_MAX_VOICES = 28;
const AUDIO_DEFAULT_VOLUME = 0.75;

function audioClamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function audioJitter(amount = 0.04) {
  return 1 + (Math.random() * 2 - 1) * amount;
}

export class AudioEngine {
  /**
   * @param {{ muted?: boolean, volume?: number }} [options]
   */
  constructor({ muted = false, volume = AUDIO_DEFAULT_VOLUME } = {}) {
    this._muted = Boolean(muted);
    this._adMuted = false;
    this._volume = Number.isFinite(volume)
      ? audioClamp(volume, 0, 1)
      : AUDIO_DEFAULT_VOLUME;
    this._ctx = null;
    this._masterGain = null;
    this._compressor = null;
    this._echoSend = null;
    this._echoNodes = [];
    this._noiseBuffer = null;
    this._disposed = false;
    this._activeVoices = 0;
    this._lastPlayed = new Map();
  }

  /**
   * Safely create or resume the AudioContext on a user gesture.
   * Never throws in environments without Web Audio.
   * @returns {boolean}
   */
  unlock() {
    if (this._disposed) return false;
    try {
      const AudioCtx =
        typeof globalThis !== 'undefined'
          ? globalThis.AudioContext || globalThis.webkitAudioContext
          : null;
      if (!AudioCtx) return false;

      if (!this._ctx) {
        const ctx = new AudioCtx();
        const master = ctx.createGain();
        master.gain.value = (this._muted || this._adMuted) ? 0 : this._volume;

        let outputNode = master;
        if (typeof ctx.createDynamicsCompressor === 'function') {
          const compressor = ctx.createDynamicsCompressor();
          compressor.threshold.value = -14;
          compressor.knee.value = 18;
          compressor.ratio.value = 4;
          compressor.attack.value = 0.004;
          compressor.release.value = 0.14;
          master.connect(compressor);
          compressor.connect(ctx.destination);
          this._compressor = compressor;
          outputNode = compressor;
        } else {
          master.connect(ctx.destination);
        }

        this._ctx = ctx;
        this._masterGain = master;
        this._echoSend = this._buildEchoBus(ctx, master);
        this._noiseBuffer = this._createNoiseBuffer(ctx);
        void outputNode;
      }

      if (this._ctx.state === 'suspended' && typeof this._ctx.resume === 'function') {
        const maybePromise = this._ctx.resume();
        if (maybePromise && typeof maybePromise.catch === 'function') {
          maybePromise.catch(() => {});
        }
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * @param {boolean} muted
   */
  setMuted(muted) {
    this._muted = Boolean(muted);
    this._applyMasterGain();
  }

  /**
   * @returns {boolean} New muted state.
   */
  toggleMute() {
    this.setMuted(!this._muted);
    return this._muted;
  }

  /**
   * @returns {boolean}
   */
  isMuted() {
    return this._muted;
  }

  /**
   * Separate mute channel used during ad breaks so the player's own
   * mute toggle and volume preference are preserved when the ad ends.
   * @param {boolean} adMuted
   */
  setAdMuted(adMuted) {
    this._adMuted = Boolean(adMuted);
    this._applyMasterGain();
  }

  /**
   * @returns {boolean}
   */
  isAdMuted() {
    return this._adMuted;
  }

  /**
   * Set master SFX volume in [0, 1].
   * @param {number} volume
   */
  setVolume(volume) {
    if (!Number.isFinite(volume)) return;
    this._volume = audioClamp(volume, 0, 1);
    this._applyMasterGain();
  }

  /**
   * @returns {number} Current master SFX volume in [0, 1].
   */
  getVolume() {
    return this._volume;
  }

  /**
   * Play a synthesized sound effect or tactile foley event by name.
   * @param {string} eventName
   * @param {Record<string, any>} [payload]
   */
  play(eventName, payload = {}) {
    if (this._muted || this._adMuted || this._disposed || !this._ctx || !this._masterGain) return;
    if (this._ctx.state !== 'running') return;
    if (this._activeVoices >= AUDIO_MAX_VOICES) return;

    try {
      const now = this._ctx.currentTime;
      switch (eventName) {
        case 'jump':
          this._playJump(now);
          break;
        case 'dash':
          this._playDash(now);
          break;
        case 'dash_ready':
          if (!this._canPlay('dash_ready', now, 0.14)) return;
          this._playDashReady(now);
          break;
        case 'land':
          if (!this._canPlay('land', now, 0.06)) return;
          this._playLand(now, payload);
          break;
        case 'footstep':
          if (!this._canPlay('footstep', now, 0.12)) return;
          this._playFootstep(now);
          break;
        case 'turnaround':
          if (!this._canPlay('turnaround', now, 0.15)) return;
          this._playTurnaround(now);
          break;
        case 'bounce':
          this._playBounce(now);
          break;
        case 'lantern':
          this._playLantern(now, payload);
          break;
        case 'checkpoint':
          this._playCheckpoint(now);
          break;
        case 'crumble':
          this._playCrumble(now, payload);
          break;
        case 'death':
          this._playDeath(now);
          break;
        case 'shield_break':
          this._playShieldBreak(now);
          break;
        case 'reward':
          this._playReward(now);
          break;
        case 'level_clear':
          this._playLevelClear(now);
          break;
        case 'victory':
          this._playVictory(now);
          break;
        case 'pause':
          this._playPause(now, true);
          break;
        case 'resume':
          this._playPause(now, false);
          break;
        case 'start':
          this._playStart(now);
          break;
        case 'ui_click':
          if (!this._canPlay('ui_click', now, 0.04)) return;
          this._playUiClick(now);
          break;
        default:
          break;
      }
    } catch {
      // Never propagate audio errors to gameplay loop.
    }
  }

  /**
   * Close the AudioContext and release resources.
   */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    const ctx = this._ctx;
    const echoNodes = this._echoNodes;
    this._ctx = null;
    this._masterGain = null;
    this._compressor = null;
    this._echoSend = null;
    this._echoNodes = [];
    this._noiseBuffer = null;
    this._activeVoices = 0;
    this._lastPlayed.clear();

    for (let i = 0; i < echoNodes.length; i++) {
      try {
        echoNodes[i].disconnect();
      } catch {
        // ignore disconnect errors
      }
    }

    if (ctx && typeof ctx.close === 'function') {
      try {
        const p = ctx.close();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        // Ignore close errors.
      }
    }
  }

  _applyMasterGain() {
    if (!this._ctx || !this._masterGain) return;
    try {
      const now = this._ctx.currentTime;
      const target = (this._muted || this._adMuted) ? 0 : this._volume;
      if (typeof this._masterGain.gain.setTargetAtTime === 'function') {
        this._masterGain.gain.setTargetAtTime(target, now, 0.018);
      } else {
        this._masterGain.gain.value = target;
      }
    } catch {
      // Ignore scheduling errors in restricted states.
    }
  }

  _canPlay(key, now, minInterval) {
    const prev = this._lastPlayed.get(key);
    if (prev !== undefined && now >= prev && now - prev < minInterval) {
      return false;
    }
    this._lastPlayed.set(key, now);
    return true;
  }

  /**
   * Build a gentle procedural stereo-feeling feedback delay send bus damped by
   * lowpass filters so bells and chimes bloom warmly in twilight space.
   * Connects into masterGain so mute/volume cleanly control both dry & wet tails.
   */
  _buildEchoBus(ctx, masterGain) {
    if (typeof ctx.createDelay !== 'function' || typeof ctx.createBiquadFilter !== 'function') {
      return null;
    }
    try {
      const send = ctx.createGain();
      send.gain.value = 0.5;

      const returnGain = ctx.createGain();
      returnGain.gain.value = 0.44;
      returnGain.connect(masterGain);

      const dampFilter = ctx.createBiquadFilter();
      dampFilter.type = 'lowpass';
      dampFilter.frequency.value = 2200;
      dampFilter.Q.value = 0.6;

      const delayL = ctx.createDelay(1.0);
      delayL.delayTime.value = 0.19;
      const delayR = ctx.createDelay(1.0);
      delayR.delayTime.value = 0.29;

      const fbL = ctx.createGain();
      fbL.gain.value = 0.3;
      const fbR = ctx.createGain();
      fbR.gain.value = 0.24;

      send.connect(dampFilter);
      dampFilter.connect(delayL);
      dampFilter.connect(delayR);

      // Gentle ping-pong cross-feedback
      delayL.connect(fbL);
      fbL.connect(delayR);
      delayR.connect(fbR);
      fbR.connect(delayL);

      const nodes = [send, returnGain, dampFilter, delayL, delayR, fbL, fbR];

      if (typeof ctx.createStereoPanner === 'function') {
        const panL = ctx.createStereoPanner();
        panL.pan.value = -0.45;
        const panR = ctx.createStereoPanner();
        panR.pan.value = 0.45;
        delayL.connect(panL);
        delayR.connect(panR);
        panL.connect(returnGain);
        panR.connect(returnGain);
        nodes.push(panL, panR);
      } else {
        delayL.connect(returnGain);
        delayR.connect(returnGain);
      }

      this._echoNodes = nodes;
      return send;
    } catch {
      return null;
    }
  }

  _createNoiseBuffer(ctx) {
    if (typeof ctx.createBuffer !== 'function') return null;
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.8));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Warm-tinted soft noise
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.38 + white * 0.62;
      data[i] = last;
    }
    return buffer;
  }

  _registerVoice(node, extras = []) {
    this._activeVoices += 1;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      this._activeVoices = Math.max(0, this._activeVoices - 1);
      try {
        node.disconnect();
      } catch {
        // already disconnected
      }
      for (let i = 0; i < extras.length; i++) {
        try {
          extras[i].disconnect();
        } catch {
          // already disconnected
        }
      }
    };
    node.onended = cleanup;
  }

  _connectWet(sourceNode, wetLevel) {
    if (!this._echoSend || !(wetLevel > 0.005)) return null;
    const wet = this._ctx.createGain();
    wet.gain.value = audioClamp(wetLevel, 0, 1);
    sourceNode.connect(wet);
    wet.connect(this._echoSend);
    return wet;
  }

  _tone({
    type = 'sine',
    freq = 440,
    endFreq = null,
    startTime = 0,
    duration = 0.2,
    attack = 0.008,
    volume = 0.16,
    detune = 0,
    expFreq = true,
    wet = 0,
  }) {
    if (!this._ctx || !this._masterGain || this._activeVoices >= AUDIO_MAX_VOICES) return;
    const ctx = this._ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.detune.value = detune;
    const startFreq = Math.max(20, freq);
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== null && endFreq !== undefined) {
      const targetFreq = Math.max(20, endFreq);
      if (expFreq && typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
        osc.frequency.exponentialRampToValueAtTime(targetFreq, startTime + duration);
      } else {
        osc.frequency.linearRampToValueAtTime(targetFreq, startTime + duration);
      }
    }

    const safeAttack = Math.min(attack, duration * 0.45);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + safeAttack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(this._masterGain);

    const extras = [gain];
    const wetNode = this._connectWet(gain, wet);
    if (wetNode) extras.push(wetNode);

    this._registerVoice(osc, extras);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.025);
  }

  _noiseBurst({
    startTime = 0,
    duration = 0.15,
    filterType = 'bandpass',
    freq = 1000,
    endFreq = null,
    q = 1.4,
    volume = 0.12,
    attack = 0.01,
    wet = 0,
  }) {
    if (
      !this._ctx ||
      !this._masterGain ||
      !this._noiseBuffer ||
      this._activeVoices >= AUDIO_MAX_VOICES ||
      typeof this._ctx.createBufferSource !== 'function'
    ) {
      return;
    }
    const ctx = this._ctx;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    const startF = Math.max(40, freq);
    filter.frequency.setValueAtTime(startF, startTime);
    if (endFreq !== null && endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startTime + duration);
    }

    const gain = ctx.createGain();
    const safeAttack = Math.min(attack, duration * 0.4);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + safeAttack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this._masterGain);

    const extras = [filter, gain];
    const wetNode = this._connectWet(gain, wet);
    if (wetNode) extras.push(wetNode);

    this._registerVoice(src, extras);
    src.start(startTime);
    src.stop(startTime + duration + 0.03);
  }

  _playJump(now) {
    // Organic ±4% pitch variation so repeated jumps stay lively
    const j = audioJitter(0.04);
    this._tone({
      type: 'sine',
      freq: 230 * j,
      endFreq: 520 * j,
      startTime: now,
      duration: 0.14,
      attack: 0.006,
      volume: 0.175,
    });
    this._tone({
      type: 'triangle',
      freq: 330 * j,
      endFreq: 660 * j,
      startTime: now + 0.005,
      duration: 0.095,
      attack: 0.006,
      volume: 0.072,
    });
    this._noiseBurst({
      startTime: now,
      duration: 0.065,
      filterType: 'bandpass',
      freq: 1450 * j,
      endFreq: 2800 * j,
      q: 1.8,
      volume: 0.05,
      attack: 0.004,
    });
  }

  _playDash(now) {
    const j = audioJitter(0.035);
    // Crisp sub punch transient
    this._tone({
      type: 'sine',
      freq: 185 * j,
      endFreq: 66,
      startTime: now,
      duration: 0.095,
      attack: 0.003,
      volume: 0.21,
    });
    // Sweeping bandpass wind whoosh
    this._noiseBurst({
      startTime: now,
      duration: 0.22,
      filterType: 'bandpass',
      freq: 480 * j,
      endFreq: 2650 * j,
      q: 1.15,
      volume: 0.23,
      attack: 0.01,
    });
    // Shimmering airy tail
    this._noiseBurst({
      startTime: now + 0.04,
      duration: 0.2,
      filterType: 'highpass',
      freq: 2200,
      endFreq: 680,
      q: 0.7,
      volume: 0.095,
      attack: 0.012,
      wet: 0.22,
    });
    // Crystalline impulse harmonic
    this._tone({
      type: 'triangle',
      freq: 640 * j,
      endFreq: 250 * j,
      startTime: now,
      duration: 0.14,
      attack: 0.004,
      volume: 0.115,
    });
  }

  _playDashReady(now) {
    // Delicate high crystalline ping signaling dash recharge
    this._tone({
      type: 'sine',
      freq: 987.77, // B5
      startTime: now,
      duration: 0.19,
      attack: 0.004,
      volume: 0.068,
      wet: 0.48,
    });
    this._tone({
      type: 'sine',
      freq: 1318.51, // E6
      startTime: now + 0.032,
      duration: 0.26,
      attack: 0.004,
      volume: 0.058,
      wet: 0.56,
    });
  }

  _playLand(now, payload = {}) {
    const impact = Number.isFinite(payload?.impact)
      ? audioClamp(payload.impact, 0.15, 1)
      : 0.45;
    const j = audioJitter(0.05);

    // Soft cushioned thud scaled by landing impact
    this._tone({
      type: 'sine',
      freq: (108 + impact * 28) * j,
      endFreq: 46,
      startTime: now,
      duration: 0.075 + impact * 0.055,
      attack: 0.004,
      volume: 0.085 + impact * 0.14,
    });
    // Subtle moss/stone grit brush
    this._noiseBurst({
      startTime: now,
      duration: 0.05 + impact * 0.055,
      filterType: 'lowpass',
      freq: (420 + impact * 340) * j,
      endFreq: 140,
      q: 0.9,
      volume: 0.045 + impact * 0.085,
      attack: 0.004,
    });
    if (impact > 0.55) {
      // Extra tiny pebble settling tick on heavier drops
      this._tone({
        type: 'triangle',
        freq: 280 * j,
        endFreq: 130,
        startTime: now + 0.025,
        duration: 0.045,
        attack: 0.003,
        volume: 0.035 * impact,
      });
    }
  }

  _playFootstep(now) {
    // Ultra-subtle organic moss/stone tap so movement feels grounded without fatigue
    const j = audioJitter(0.11);
    this._noiseBurst({
      startTime: now,
      duration: 0.034,
      filterType: 'bandpass',
      freq: 1120 * j,
      endFreq: 720 * j,
      q: 1.5,
      volume: 0.038,
      attack: 0.003,
    });
    this._tone({
      type: 'sine',
      freq: 148 * j,
      endFreq: 72,
      startTime: now,
      duration: 0.028,
      attack: 0.003,
      volume: 0.03,
    });
  }

  _playTurnaround(now) {
    // Faint airy skid scuff when snapping direction at speed
    const j = audioJitter(0.07);
    this._noiseBurst({
      startTime: now,
      duration: 0.072,
      filterType: 'bandpass',
      freq: 1550 * j,
      endFreq: 680 * j,
      q: 1.35,
      volume: 0.058,
      attack: 0.005,
    });
    this._tone({
      type: 'triangle',
      freq: 235 * j,
      endFreq: 140,
      startTime: now,
      duration: 0.038,
      attack: 0.003,
      volume: 0.026,
    });
  }

  _playBounce(now) {
    const j = audioJitter(0.03);
    // Elastic spring launch with paired harmonic wobble
    this._tone({
      type: 'sine',
      freq: 162 * j,
      endFreq: 595 * j,
      startTime: now,
      duration: 0.21,
      attack: 0.005,
      volume: 0.23,
    });
    this._tone({
      type: 'triangle',
      freq: 318 * j,
      endFreq: 890 * j,
      startTime: now + 0.015,
      duration: 0.18,
      attack: 0.007,
      volume: 0.11,
      detune: 7,
      wet: 0.2,
    });
    // Upward celesta sparkle
    this._tone({
      type: 'sine',
      freq: 523.25 * j,
      endFreq: 1046.5 * j,
      startTime: now + 0.038,
      duration: 0.25,
      attack: 0.006,
      volume: 0.085,
      wet: 0.35,
    });
  }

  _playLantern(now, payload) {
    // Rich dual-harmonic celesta/bell chime climbing a warm pentatonic scale
    const rawIdx = Number.isFinite(payload?.combo)
      ? payload.combo
      : Number.isFinite(payload?.index)
      ? payload.index
      : Number.isFinite(payload?.collected)
      ? payload.collected - 1
      : 0;
    const idx = Math.max(0, Math.floor(rawIdx)) % AUDIO_PENTATONIC_HZ.length;
    const root = AUDIO_PENTATONIC_HZ[idx];

    // Fundamental singing bell
    this._tone({
      type: 'sine',
      freq: root,
      startTime: now,
      duration: 0.72,
      attack: 0.005,
      volume: 0.2,
      wet: 0.62,
    });
    // Warm fifth shimmer
    this._tone({
      type: 'triangle',
      freq: root * 1.498,
      startTime: now + 0.04,
      duration: 0.44,
      attack: 0.006,
      volume: 0.078,
      wet: 0.52,
    });
    // Octave celesta glint
    this._tone({
      type: 'sine',
      freq: root * 2,
      startTime: now,
      duration: 0.48,
      attack: 0.004,
      volume: 0.082,
      detune: 4,
      wet: 0.68,
    });
    // Tiny high sparkle harmonic
    this._tone({
      type: 'sine',
      freq: root * 3,
      startTime: now + 0.018,
      duration: 0.24,
      attack: 0.003,
      volume: 0.028,
      wet: 0.4,
    });
  }

  _playCheckpoint(now) {
    // Igniting flame whoosh
    this._noiseBurst({
      startTime: now,
      duration: 0.24,
      filterType: 'bandpass',
      freq: 680,
      endFreq: 2300,
      q: 1.25,
      volume: 0.095,
      attack: 0.02,
      wet: 0.25,
    });
    // Warm golden fifth / Dmaj9 chord bloom with echo
    const notes = [293.66, 440.0, 587.33, 739.99, 880.0];
    for (let i = 0; i < notes.length; i++) {
      const t = now + i * 0.055;
      this._tone({
        type: 'sine',
        freq: notes[i],
        startTime: t,
        duration: 0.82 - i * 0.06,
        attack: 0.012,
        volume: 0.125,
        wet: 0.58,
      });
      this._tone({
        type: 'triangle',
        freq: notes[i] * 2,
        startTime: t,
        duration: 0.36,
        attack: 0.008,
        volume: 0.028,
        wet: 0.45,
      });
    }
  }

  _playCrumble(now, payload = {}) {
    if (payload && payload.phase === 'start') {
      // Staggered stone crackle warning grains
      const j = audioJitter(0.08);
      this._noiseBurst({
        startTime: now,
        duration: 0.068,
        filterType: 'bandpass',
        freq: 980 * j,
        endFreq: 460,
        q: 2.2,
        volume: 0.1,
        attack: 0.003,
      });
      this._tone({
        type: 'triangle',
        freq: 325 * j,
        endFreq: 170,
        startTime: now,
        duration: 0.058,
        attack: 0.003,
        volume: 0.072,
      });
      this._tone({
        type: 'triangle',
        freq: 410 * j,
        endFreq: 210,
        startTime: now + 0.042,
        duration: 0.045,
        attack: 0.002,
        volume: 0.048,
      });
      return;
    }

    // Tumbling rubble collapse + staggered falling pebbles
    this._noiseBurst({
      startTime: now,
      duration: 0.31,
      filterType: 'lowpass',
      freq: 540,
      endFreq: 120,
      q: 1.15,
      volume: 0.21,
      attack: 0.008,
    });
    this._tone({
      type: 'triangle',
      freq: 190,
      endFreq: 80,
      startTime: now + 0.01,
      duration: 0.11,
      attack: 0.003,
      volume: 0.105,
    });
    this._tone({
      type: 'triangle',
      freq: 270,
      endFreq: 118,
      startTime: now + 0.068,
      duration: 0.085,
      attack: 0.003,
      volume: 0.072,
    });
    this._tone({
      type: 'triangle',
      freq: 220,
      endFreq: 96,
      startTime: now + 0.13,
      duration: 0.07,
      attack: 0.003,
      volume: 0.05,
    });
  }

  _playDeath(now) {
    // Soft muted sub drop + cushioned breeze sigh
    this._tone({
      type: 'sine',
      freq: 165,
      endFreq: 42,
      startTime: now,
      duration: 0.34,
      attack: 0.007,
      volume: 0.24,
    });
    this._noiseBurst({
      startTime: now,
      duration: 0.27,
      filterType: 'lowpass',
      freq: 640,
      endFreq: 130,
      q: 0.9,
      volume: 0.12,
      attack: 0.012,
    });
    // Brief delicate glassy descending shimmer (dramatic, never harsh)
    const fall = [523.25, 392.0, 293.66];
    for (let i = 0; i < fall.length; i++) {
      this._tone({
        type: 'sine',
        freq: fall[i],
        endFreq: fall[i] * 0.92,
        startTime: now + 0.03 + i * 0.055,
        duration: 0.28,
        attack: 0.01,
        volume: 0.075 - i * 0.012,
        wet: 0.45,
      });
    }
  }

  _playLevelClear(now) {
    // Warm anchor root + radiant rising Dmaj9 twilight harp arpeggio
    this._tone({
      type: 'sine',
      freq: 146.83, // D3
      startTime: now,
      duration: 1.25,
      attack: 0.03,
      volume: 0.13,
      wet: 0.35,
    });
    const notes = [293.66, 369.99, 440.0, 554.37, 659.25, 880.0];
    for (let i = 0; i < notes.length; i++) {
      const t = now + i * 0.068;
      this._tone({
        type: 'sine',
        freq: notes[i],
        startTime: t,
        duration: 1.0 - i * 0.04,
        attack: 0.012,
        volume: 0.14,
        wet: 0.65,
      });
      this._tone({
        type: 'triangle',
        freq: notes[i] * 2,
        startTime: t,
        duration: 0.48,
        attack: 0.008,
        volume: 0.035,
        detune: 5,
        wet: 0.55,
      });
    }
  }

  _playVictory(now) {
    // Lush celebratory two-chord resolution: Gmaj9 -> Dmaj9 drifting through echo bus
    const chord1 = [392.0, 493.88, 587.33, 739.99, 880.0];
    const chord2 = [293.66, 440.0, 587.33, 739.99, 880.0, 1174.66];
    this._tone({
      type: 'sine',
      freq: 196.0, // G3
      startTime: now,
      duration: 0.9,
      attack: 0.03,
      volume: 0.11,
      wet: 0.35,
    });
    for (let i = 0; i < chord1.length; i++) {
      this._tone({
        type: 'sine',
        freq: chord1[i],
        startTime: now + i * 0.065,
        duration: 0.9,
        attack: 0.016,
        volume: 0.115,
        wet: 0.62,
      });
    }
    const base2 = now + 0.42;
    this._tone({
      type: 'sine',
      freq: 146.83, // D3
      startTime: base2,
      duration: 1.5,
      attack: 0.03,
      volume: 0.125,
      wet: 0.4,
    });
    for (let i = 0; i < chord2.length; i++) {
      this._tone({
        type: 'sine',
        freq: chord2[i],
        startTime: base2 + i * 0.058,
        duration: 1.4,
        attack: 0.018,
        volume: 0.12,
        detune: i % 2 === 0 ? -3 : 3,
        wet: 0.72,
      });
    }
  }

  _playPause(now, pausing) {
    // Silky wooden marimba intervals
    const f1 = pausing ? 659.25 : 440.0;
    const f2 = pausing ? 440.0 : 659.25;
    this._tone({
      type: 'sine',
      freq: f1,
      startTime: now,
      duration: 0.09,
      attack: 0.005,
      volume: 0.09,
    });
    this._tone({
      type: 'triangle',
      freq: f1 * 2,
      startTime: now,
      duration: 0.04,
      attack: 0.003,
      volume: 0.025,
    });
    this._tone({
      type: 'sine',
      freq: f2,
      startTime: now + 0.052,
      duration: 0.13,
      attack: 0.005,
      volume: 0.09,
    });
  }

  _playStart(now) {
    // Warm inviting twilight swell chord
    const notes = [293.66, 440.0, 587.33, 659.25];
    for (let i = 0; i < notes.length; i++) {
      this._tone({
        type: 'sine',
        freq: notes[i],
        startTime: now + i * 0.052,
        duration: 0.82,
        attack: 0.022,
        volume: 0.12,
        wet: 0.56,
      });
    }
  }

  _playUiClick(now) {
    // Silky wooden tap with subtle organic warmth
    const j = audioJitter(0.03);
    this._tone({
      type: 'sine',
      freq: 740 * j,
      endFreq: 490 * j,
      startTime: now,
      duration: 0.052,
      attack: 0.003,
      volume: 0.088,
    });
    this._tone({
      type: 'triangle',
      freq: 1480 * j,
      endFreq: 980 * j,
      startTime: now,
      duration: 0.024,
      attack: 0.002,
      volume: 0.022,
    });
  }

  _playShieldBreak(now) {
    // Crystalline glassy ward shatter + reassuring warm low chime
    this._noiseBurst({
      startTime: now,
      duration: 0.19,
      filterType: 'highpass',
      freq: 2600,
      endFreq: 1200,
      q: 1.4,
      volume: 0.14,
      attack: 0.004,
      wet: 0.35,
    });
    const shards = [1567.98, 1318.51, 1046.5, 880.0];
    for (let i = 0; i < shards.length; i++) {
      this._tone({
        type: 'sine',
        freq: shards[i] * audioJitter(0.025),
        endFreq: shards[i] * 0.88,
        startTime: now + i * 0.022,
        duration: 0.22 - i * 0.02,
        attack: 0.003,
        volume: 0.075 - i * 0.008,
        wet: 0.48,
      });
    }
    // Warm reassuring foundation bell
    this._tone({
      type: 'sine',
      freq: 293.66, // D4
      startTime: now + 0.02,
      duration: 0.56,
      attack: 0.01,
      volume: 0.16,
      wet: 0.55,
    });
    this._tone({
      type: 'triangle',
      freq: 440.0, // A4
      startTime: now + 0.055,
      duration: 0.48,
      attack: 0.012,
      volume: 0.095,
      wet: 0.5,
    });
  }

  _playReward(now) {
    // Uplifting golden ascending triad celesta/harp shimmer through echo bus
    const notes = [587.33, 739.99, 880.0, 1174.66]; // D5, F#5, A5, D6
    for (let i = 0; i < notes.length; i++) {
      const t = now + i * 0.052;
      this._tone({
        type: 'sine',
        freq: notes[i],
        startTime: t,
        duration: 0.72 - i * 0.05,
        attack: 0.006,
        volume: 0.145,
        wet: 0.62,
      });
      this._tone({
        type: 'triangle',
        freq: notes[i] * 2,
        startTime: t,
        duration: 0.34,
        attack: 0.005,
        volume: 0.036,
        detune: 4,
        wet: 0.52,
      });
    }
  }
}
