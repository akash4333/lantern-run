import {
  GAME_STATES,
  WORLD,
  FIXED_DT,
  MAX_DT,
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  DEFAULT_DIFFICULTY,
} from './constants.js';
import { LEVELS } from './levels.js';
import { GameEngine } from './engine.js';
import { GameRenderer } from './renderer.js';
import { AudioEngine } from './audio.js';
import { PokiAdapter } from './poki.js';

const AUDIO_STORAGE_KEY = 'lantern_run_audio_v1';
const DEFAULT_VOLUME = 0.75;
const GAMEPAD_DEADZONE = 0.28;
const LOCK_ICON_SVG = `<svg class="level-card-lock" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`;

function getSafeStorage() {
  try {
    const s = window.localStorage;
    const probeKey = '__lantern_run_probe__';
    s.setItem(probeKey, '1');
    s.removeItem(probeKey);
    return s;
  } catch {
    return null;
  }
}

function loadAudioPrefs(storage) {
  const fallback = { muted: false, volume: DEFAULT_VOLUME };
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(AUDIO_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    const muted = typeof parsed.muted === 'boolean' ? parsed.muted : false;
    const volume =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.min(1, Math.max(0, parsed.volume))
        : DEFAULT_VOLUME;
    return { muted, volume };
  } catch {
    return fallback;
  }
}

function saveAudioPrefs(storage, prefs) {
  if (!storage) return;
  try {
    storage.setItem(
      AUDIO_STORAGE_KEY,
      JSON.stringify({
        muted: Boolean(prefs.muted),
        volume: Math.min(1, Math.max(0, Number.isFinite(prefs.volume) ? prefs.volume : DEFAULT_VOLUME)),
      })
    );
  } catch {
    // Ignore quota or storage errors
  }
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const clamped = Math.max(0, seconds);
  const totalTenths = Math.round(clamped * 10);
  const mins = Math.floor(totalTenths / 600);
  const secs = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function clampDt(rawDt) {
  if (!Number.isFinite(rawDt) || rawDt <= 0) return 0;
  return Math.min(rawDt, MAX_DT);
}

function getDifficultyMeta(diffId) {
  return DIFFICULTIES?.[diffId] || DIFFICULTIES?.[DEFAULT_DIFFICULTY] || {
    id: 'normal',
    label: 'Normal',
    tagline: 'Balanced twilight platforming',
    parTimeScale: 1,
    checkpointsEnabled: true,
  };
}

function readSaveEntry(map, idx) {
  if (!map || typeof map !== 'object') return undefined;
  return map[String(idx)] ?? map[idx];
}

function getDifficultyRecords(saveData, diffId) {
  const bucket = saveData?.byDifficulty?.[diffId];
  if (bucket && typeof bucket === 'object') {
    return {
      bestTimes: bucket.bestTimes && typeof bucket.bestTimes === 'object' ? bucket.bestTimes : {},
      bestLanterns: bucket.bestLanterns && typeof bucket.bestLanterns === 'object' ? bucket.bestLanterns : {},
    };
  }
  return {
    bestTimes: saveData?.bestTimes && typeof saveData.bestTimes === 'object' ? saveData.bestTimes : {},
    bestLanterns: saveData?.bestLanterns && typeof saveData.bestLanterns === 'object' ? saveData.bestLanterns : {},
  };
}

function isDebugMode() {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('debug') === '1';
  } catch {
    return false;
  }
}

function detectTouchCapable() {
  try {
    return (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) || 'ontouchstart' in window;
  } catch {
    return false;
  }
}

function init() {
  const root = document.getElementById('game-root');
  const canvas = document.getElementById('game-canvas');
  if (!root || !canvas) return;

  // Tablet / touch detection for guaranteed on-screen controls
  root.dataset.touch = detectTouchCapable() ? 'true' : 'false';

  // HUD elements
  const hud = document.getElementById('hud');
  const hudLevelNum = document.getElementById('hud-level-num');
  const hudLevelName = document.getElementById('hud-level-name');
  const hudDifficulty = document.getElementById('hud-difficulty');
  const hudLanterns = document.getElementById('hud-lanterns');
  const hudTimer = document.getElementById('hud-timer');
  const hudDeaths = document.getElementById('hud-deaths');
  const hudShield = document.getElementById('hud-shield');
  const hudDash = document.getElementById('hud-dash');
  const btnHudMute = document.getElementById('btn-hud-mute');
  const btnHudRestart = document.getElementById('btn-hud-restart');
  const btnHudPause = document.getElementById('btn-hud-pause');

  // Overlays
  const overlayTitle = document.getElementById('overlay-title');
  const overlayPaused = document.getElementById('overlay-paused');
  const overlayClear = document.getElementById('overlay-clear');
  const overlayVictory = document.getElementById('overlay-victory');
  const toastEl = document.getElementById('toast');

  // Title controls
  const btnPlay = document.getElementById('btn-play');
  const btnTitleMute = document.getElementById('btn-title-mute');
  const titleMuteLabel = document.getElementById('title-mute-label');
  const btnUnlockNext = document.getElementById('btn-unlock-next');
  const titleDifficultyEl = document.getElementById('title-difficulty');
  const titleDifficultyTagline = document.getElementById('title-difficulty-tagline');
  const levelSelectEl = document.getElementById('level-select');

  // Pause controls
  const pauseLevelLabel = document.getElementById('pause-level-label');
  const inputVolume = document.getElementById('input-volume');
  const volumeValue = document.getElementById('volume-value');
  const pauseDifficultyEl = document.getElementById('pause-difficulty');
  const pauseDifficultyNote = document.getElementById('pause-difficulty-note');
  const btnResume = document.getElementById('btn-resume');
  const btnPauseRestart = document.getElementById('btn-pause-restart');
  const btnRewardShield = document.getElementById('btn-reward-shield');
  const rewardShieldLabel = document.getElementById('reward-shield-label');
  const btnRewardSkip = document.getElementById('btn-reward-skip');
  const btnPauseMute = document.getElementById('btn-pause-mute');
  const btnPauseTitle = document.getElementById('btn-pause-title');

  // Level Clear controls
  const clearLevelName = document.getElementById('clear-level-name');
  const clearBadges = document.getElementById('clear-badges');
  const clearTime = document.getElementById('clear-time');
  const clearPar = document.getElementById('clear-par');
  const clearLanterns = document.getElementById('clear-lanterns');
  const clearBestLanterns = document.getElementById('clear-best-lanterns');
  const clearDeaths = document.getElementById('clear-deaths');
  const clearBestTime = document.getElementById('clear-best-time');
  const btnNextLevel = document.getElementById('btn-next-level');
  const btnReplayLevel = document.getElementById('btn-replay-level');
  const btnClearTitle = document.getElementById('btn-clear-title');

  // Victory controls
  const victoryDiffBadge = document.getElementById('victory-diff-badge');
  const victoryTotalTime = document.getElementById('victory-total-time');
  const victoryTotalLanterns = document.getElementById('victory-total-lanterns');
  const victoryTotalDeaths = document.getElementById('victory-total-deaths');
  const victoryLevelsEl = document.getElementById('victory-levels');
  const btnPlayAgain = document.getElementById('btn-play-again');
  const btnVictoryTitle = document.getElementById('btn-victory-title');

  // Touch clusters
  const touchControlsEl = document.getElementById('touch-controls');
  const touchClusters = Array.from(document.querySelectorAll('.touch-cluster'));
  const touchButtonsByAction = new Map();
  for (const btn of document.querySelectorAll('[data-touch-action]')) {
    const action = btn.dataset.touchAction;
    if (action) touchButtonsByAction.set(action, btn);
  }

  // Suppress context menus on canvas & touch pads
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  if (touchControlsEl) {
    touchControlsEl.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  const storage = getSafeStorage();
  const audioPrefs = loadAudioPrefs(storage);
  const audio = new AudioEngine({ muted: audioPrefs.muted, volume: audioPrefs.volume });
  const renderer = new GameRenderer(canvas);

  let toastTimer = 0;
  function showToast(msg, durationMs = 2400) {
    if (!toastEl || !msg) return;
    window.clearTimeout(toastTimer);
    toastEl.textContent = msg;
    toastEl.hidden = false;
    toastTimer = window.setTimeout(() => {
      toastEl.hidden = true;
    }, durationMs);
  }

  // Poki SDK v2 integration (non-blocking, adblock-safe)
  let adActionBusy = false;
  const poki = new PokiAdapter({
    onAdMuteChange(adMuted) {
      if (typeof audio.setAdMuted === 'function') {
        audio.setAdMuted(adMuted);
      }
    },
    onAdStateChange(inAd) {
      root.dataset.ad = inAd ? 'true' : 'false';
      if (inAd) {
        clearInputs();
      }
    },
  });
  // Fire init non-blocking so game opens immediately even if SDK is blocked
  poki.init();

  // Subtle touch-only haptics (safe no-op on desktop / unsupported browsers)
  let lastPointerWasTouch =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

  function haptic(pattern) {
    if (!lastPointerWasTouch) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // Ignore blocked or unsupported vibrate calls
    }
  }

  // Track previous best time per level for the ACTIVE difficulty so LEVEL_CLEAR detects "NEW BEST".
  let prevBestTimeForAttempt = null;
  let lastLevelIndex = -1;
  let lastRunTimes = [];
  let lastRunLanterns = [];
  let wasPlayerDead = false;

  const engine = new GameEngine({
    levels: LEVELS,
    storage,
    onEvent(type, payload) {
      audio.play(type, payload);
      if (type === 'start') {
        const snap = engine.getSnapshot();
        prevBestTimeForAttempt = Number.isFinite(snap.bestTime) ? snap.bestTime : null;
      } else if (type === 'dash') {
        haptic(10);
      } else if (type === 'bounce') {
        haptic(14);
      } else if (type === 'shield_break') {
        haptic([12, 24, 14]);
        showToast('Shield absorbed the hit!', 1800);
      } else if (type === 'death') {
        haptic(22);
        poki.gameplayStop();
      } else if (type === 'level_clear' || type === 'victory') {
        haptic([16, 36, 22]);
        const snap = engine.getSnapshot();
        if (Number.isInteger(snap.levelIndex)) {
          lastRunTimes[snap.levelIndex] = snap.levelTime;
          lastRunLanterns[snap.levelIndex] = snap.lanternsCollected;
        }
      }
    },
  });

  // Gate read-only debug handle behind ?debug=1 for clean Poki production builds.
  if (isDebugMode()) {
    Object.defineProperty(window, '__LANTERN_RUN__', {
      value: Object.freeze({
        getState: () => engine.getState(),
        getSnapshot: () => engine.getSnapshot(),
        getSaveData: () => engine.getSaveData(),
        getDifficulty: () => (typeof engine.getDifficulty === 'function' ? engine.getDifficulty() : DEFAULT_DIFFICULTY),
        getPokiState: () => ({
          available: poki.isAvailable(),
          inAdBreak: poki.isInAdBreak(),
          gameplayActive: poki.isGameplayActive(),
        }),
      }),
      configurable: false,
      writable: false,
    });
  }

  function activeDifficulty() {
    if (typeof engine.getDifficulty === 'function') {
      return engine.getDifficulty();
    }
    return engine.getSnapshot().difficulty || DEFAULT_DIFFICULTY;
  }

  // ---------- Audio Unlock, Mute & Volume ----------
  function unlockAudio() {
    audio.unlock();
  }

  function currentVolume() {
    if (typeof audio.getVolume === 'function') {
      const v = audio.getVolume();
      if (Number.isFinite(v)) return Math.min(1, Math.max(0, v));
    }
    return audioPrefs.volume;
  }

  function syncVolumeUI() {
    const pct = Math.round(currentVolume() * 100);
    if (inputVolume) {
      inputVolume.value = String(pct);
      inputVolume.style.setProperty('--vol-pct', `${pct}%`);
    }
    if (volumeValue) {
      volumeValue.textContent = `${pct}%`;
    }
  }

  function syncMuteUI() {
    const muted = audio.isMuted();
    root.dataset.muted = muted ? 'true' : 'false';
    btnHudMute.setAttribute('aria-pressed', String(muted));
    btnHudMute.setAttribute('aria-label', muted ? 'Unmute audio' : 'Mute audio');
    btnTitleMute.setAttribute('aria-pressed', String(muted));
    btnTitleMute.setAttribute('aria-label', muted ? 'Unmute audio' : 'Mute audio');
    titleMuteLabel.textContent = muted ? 'Sound Off' : 'Sound On';
    btnPauseMute.setAttribute('aria-pressed', String(muted));
    btnPauseMute.textContent = muted ? 'Sound: Off' : 'Sound: On';
    syncVolumeUI();
  }

  function toggleMute() {
    unlockAudio();
    audio.toggleMute();
    audioPrefs.muted = audio.isMuted();
    saveAudioPrefs(storage, audioPrefs);
    syncMuteUI();
    if (!audio.isMuted()) {
      audio.play('ui_click');
    }
  }

  function setVolumeFromPercent(percent) {
    unlockAudio();
    const clamped = Math.min(1, Math.max(0, percent / 100));
    audioPrefs.volume = clamped;
    if (typeof audio.setVolume === 'function') {
      audio.setVolume(clamped);
    }
    saveAudioPrefs(storage, audioPrefs);
    syncVolumeUI();
  }

  if (inputVolume) {
    inputVolume.addEventListener('input', (e) => {
      setVolumeFromPercent(Number(e.currentTarget.value));
    });
    inputVolume.addEventListener('change', (e) => {
      setVolumeFromPercent(Number(e.currentTarget.value));
      if (!audio.isMuted()) {
        audio.play('ui_click');
      }
      e.currentTarget.blur();
    });
  }

  // ---------- Difficulty Segmented Controls ----------
  const diffOrder = Array.isArray(DIFFICULTY_ORDER) && DIFFICULTY_ORDER.length > 0
    ? DIFFICULTY_ORDER
    : ['easy', 'normal', 'hard'];
  const diffButtons = [];

  function buildDifficultyGroup(container) {
    if (!container) return;
    container.innerHTML = '';
    for (const id of diffOrder) {
      const meta = getDifficultyMeta(id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'diff-btn';
      btn.dataset.diff = id;
      btn.textContent = meta.label;
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('title', meta.tagline);
      btn.addEventListener('click', (e) => {
        e.currentTarget.blur();
        if (poki.isInAdBreak() || adActionBusy) return;
        unlockAudio();
        if (activeDifficulty() !== id) {
          audio.play('ui_click');
          selectDifficulty(id);
        }
      });
      container.appendChild(btn);
      diffButtons.push(btn);
    }
  }

  function syncDifficultyUI(snapOpt) {
    const diffId = activeDifficulty();
    const meta = getDifficultyMeta(diffId);
    root.dataset.difficulty = diffId;

    for (const btn of diffButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.diff === diffId));
    }

    if (titleDifficultyTagline) {
      titleDifficultyTagline.textContent = meta.tagline;
    }
    if (pauseDifficultyNote) {
      const isHard = meta.checkpointsEnabled === false || diffId === 'hard';
      pauseDifficultyNote.textContent = isHard ? 'Checkpoints off on Hard' : meta.tagline;
      pauseDifficultyNote.classList.toggle('is-hard', isHard);
    }
    if (hudDifficulty) {
      hudDifficulty.dataset.difficulty = diffId;
      hudDifficulty.textContent = meta.label;
      hudDifficulty.setAttribute('aria-label', `Difficulty ${meta.label}`);
    }

    const st = snapOpt?.state ?? engine.getState();
    if (st === GAME_STATES.TITLE) {
      renderLevelSelect(engine.getSaveData());
    }
  }

  function selectDifficulty(diffId) {
    if (typeof engine.setDifficulty === 'function') {
      engine.setDifficulty(diffId);
    }
    const snap = engine.getSnapshot();
    captureBestForLevel(snap.levelIndex ?? 0);
    syncDifficultyUI(snap);
    if (snap.state === GAME_STATES.PLAYING || snap.state === GAME_STATES.PAUSED) {
      syncHud(snap);
    }
  }

  buildDifficultyGroup(titleDifficultyEl);
  buildDifficultyGroup(pauseDifficultyEl);

  // ---------- Rewarded UI State ----------
  function syncRewardButtons(snap) {
    const save = engine.getSaveData();
    const unlockedLevel = Number.isFinite(save?.unlockedLevel) ? save.unlockedLevel : 0;
    const allUnlocked = unlockedLevel >= LEVELS.length - 1;
    if (btnUnlockNext) {
      btnUnlockNext.hidden = allUnlocked;
    }

    const shields = Number.isFinite(snap?.shields) ? snap.shields : (snap?.player?.shields ?? 0);
    if (btnRewardShield) {
      const hasShield = shields >= 1;
      btnRewardShield.disabled = hasShield;
      if (rewardShieldLabel) {
        rewardShieldLabel.textContent = hasShield ? 'Shield Active' : 'Lantern Shield';
      }
    }

    if (btnRewardSkip) {
      const isLast = (snap?.levelIndex ?? 0) >= LEVELS.length - 1;
      btnRewardSkip.hidden = isLast;
    }
  }

  // ---------- Input Tracking (Last-Input-Wins Horizontal Priority) ----------
  const heldKeys = new Set();
  const activeTouches = new Map();
  const touchCounts = { left: 0, right: 0, down: 0, jump: 0, dash: 0 };
  let pendingJumpPressed = false;
  let pendingDashPressed = false;
  let pressSeq = 0;
  let lastLeftSeq = 0;
  let lastRightSeq = 0;

  const KEY_LEFT = new Set(['ArrowLeft', 'KeyA']);
  const KEY_RIGHT = new Set(['ArrowRight', 'KeyD']);
  const KEY_DOWN = new Set(['ArrowDown', 'KeyS']);
  const KEY_JUMP = new Set(['Space', 'KeyZ', 'KeyW', 'ArrowUp']);
  const KEY_DASH = new Set(['ShiftLeft', 'ShiftRight', 'KeyX', 'KeyK', 'KeyC']);
  const PREVENT_SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

  const padState = {
    connected: false,
    left: false,
    right: false,
    down: false,
    jump: false,
    dash: false,
    pause: false,
    restart: false,
  };

  function markLeftPressed() { lastLeftSeq = ++pressSeq; }
  function markRightPressed() { lastRightSeq = ++pressSeq; }

  function anyHeld(codeSet) {
    for (const code of codeSet) {
      if (heldKeys.has(code)) return true;
    }
    return false;
  }

  function clearInputs() {
    heldKeys.clear();
    pendingJumpPressed = false;
    pendingDashPressed = false;
    lastLeftSeq = 0;
    lastRightSeq = 0;
    activeTouches.clear();
    touchCounts.left = 0;
    touchCounts.right = 0;
    touchCounts.down = 0;
    touchCounts.jump = 0;
    touchCounts.dash = 0;
    for (const btn of touchButtonsByAction.values()) {
      btn.classList.remove('is-pressed');
    }
  }

  function pollGamepad(state) {
    if (poki.isInAdBreak() || adActionBusy) return;
    let gp = null;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
        const pads = navigator.getGamepads();
        if (pads) {
          for (let i = 0; i < pads.length; i++) {
            if (pads[i] && pads[i].connected) {
              gp = pads[i];
              break;
            }
          }
        }
      }
    } catch {
      gp = null;
    }

    if (!gp) {
      padState.connected = false;
      padState.left = false;
      padState.right = false;
      padState.down = false;
      padState.jump = false;
      padState.dash = false;
      padState.pause = false;
      padState.restart = false;
      return;
    }

    const ax = Number.isFinite(gp.axes?.[0]) ? gp.axes[0] : 0;
    const ay = Number.isFinite(gp.axes?.[1]) ? gp.axes[1] : 0;
    const btn = (idx) => Boolean(gp.buttons?.[idx]?.pressed);

    const nextLeft = ax < -GAMEPAD_DEADZONE || btn(14);
    const nextRight = ax > GAMEPAD_DEADZONE || btn(15);
    const nextDown = ay > 0.5 || btn(13);
    const nextJump = btn(0);
    const nextDash = btn(2) || btn(5) || btn(6) || btn(7);
    const nextPause = btn(9);
    const nextRestart = btn(8);

    const jumpEdge = nextJump && !padState.jump;
    const dashEdge = nextDash && !padState.dash;
    const pauseEdge = nextPause && !padState.pause;
    const restartEdge = nextRestart && !padState.restart;
    const leftEdge = nextLeft && !padState.left;
    const rightEdge = nextRight && !padState.right;

    padState.connected = true;
    padState.left = nextLeft;
    padState.right = nextRight;
    padState.down = nextDown;
    padState.jump = nextJump;
    padState.dash = nextDash;
    padState.pause = nextPause;
    padState.restart = nextRestart;

    if (leftEdge) markLeftPressed();
    if (rightEdge) markRightPressed();

    const elapsedSinceOverlay = performance.now() - overlayEnteredAt;
    if (state === GAME_STATES.PLAYING) {
      if (pauseEdge) {
        engine.togglePause();
        return;
      }
      if (restartEdge) {
        restartLevelWithTracking();
        return;
      }
      if (jumpEdge) pendingJumpPressed = true;
      if (dashEdge) pendingDashPressed = true;
    } else if (state === GAME_STATES.PAUSED) {
      if (pauseEdge || (jumpEdge && elapsedSinceOverlay > 150)) {
        engine.setPaused(false);
      } else if (restartEdge) {
        restartLevelWithTracking();
      }
    } else if (state === GAME_STATES.LEVEL_CLEAR) {
      if (restartEdge) {
        restartLevelWithTracking();
      } else if ((pauseEdge || jumpEdge) && elapsedSinceOverlay > 450) {
        nextLevelWithTracking();
      }
    } else if (state === GAME_STATES.VICTORY) {
      if ((pauseEdge || jumpEdge) && elapsedSinceOverlay > 450) {
        startNewGameWithTracking();
      }
    } else if (state === GAME_STATES.TITLE) {
      if ((pauseEdge || jumpEdge) && elapsedSinceOverlay > 150) {
        startNewGameWithTracking();
      }
    }
  }

  function readInputFrame() {
    if (poki.isInAdBreak() || adActionBusy) {
      pendingJumpPressed = false;
      pendingDashPressed = false;
      return GameEngine.DEFAULT_INPUT;
    }
    const left = anyHeld(KEY_LEFT) || touchCounts.left > 0 || padState.left;
    const right = anyHeld(KEY_RIGHT) || touchCounts.right > 0 || padState.right;
    let moveDir = 0;
    if (left && !right) {
      moveDir = -1;
    } else if (right && !left) {
      moveDir = 1;
    } else if (left && right) {
      moveDir = lastLeftSeq > lastRightSeq ? -1 : 1;
    }
    const down = anyHeld(KEY_DOWN) || touchCounts.down > 0 || padState.down;
    const jump = anyHeld(KEY_JUMP) || touchCounts.jump > 0 || padState.jump;
    const jumpPressed = pendingJumpPressed;
    const dashPressed = pendingDashPressed;
    pendingJumpPressed = false;
    pendingDashPressed = false;
    return { left, right, moveDir, down, jump, jumpPressed, dashPressed };
  }

  function normalizeCode(e) {
    if (e.code) return e.code;
    const k = e.key;
    if (k === ' ') return 'Space';
    if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown' || k === 'Escape' || k === 'Enter') return k;
    if (k && k.length === 1) return `Key${k.toUpperCase()}`;
    return '';
  }

  // ---------- Overlay / UI Rendering ----------
  let currentUiState = null;
  let overlayEnteredAt = performance.now();

  const hudCache = {
    levelNum: '',
    levelName: '',
    difficulty: '',
    lanterns: '',
    timer: '',
    deaths: '',
    dashReady: null,
    shields: null,
  };

  function renderLevelSelect(saveData) {
    const unlockedLevel = Number.isFinite(saveData?.unlockedLevel) ? saveData.unlockedLevel : 0;
    const diffId = activeDifficulty();
    const diffMeta = getDifficultyMeta(diffId);
    const parScale = Number.isFinite(diffMeta.parTimeScale) ? diffMeta.parTimeScale : 1;
    const { bestTimes, bestLanterns } = getDifficultyRecords(saveData, diffId);

    levelSelectEl.innerHTML = '';
    LEVELS.forEach((lvl, idx) => {
      const unlocked = idx <= unlockedLevel;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'level-card';
      card.disabled = !unlocked;
      const bt = readSaveEntry(bestTimes, idx);
      const rawBl = readSaveEntry(bestLanterns, idx);
      const bl = Number.isFinite(rawBl) ? rawBl : 0;
      const totalL = Array.isArray(lvl.lanterns) ? lvl.lanterns.length : 0;
      const scaledPar = Number.isFinite(lvl.parTime) ? lvl.parTime * parScale : NaN;
      const cleared = Number.isFinite(bt);
      const isPar = cleared && Number.isFinite(scaledPar) && bt <= scaledPar;

      const badgeHtml = !unlocked
        ? LOCK_ICON_SVG
        : isPar
          ? '<span class="level-card-badge">Par</span>'
          : cleared
            ? '<span class="level-card-badge">Clear</span>'
            : '';

      card.setAttribute(
        'aria-label',
        unlocked
          ? `Play level ${idx + 1}: ${lvl.name} (${diffMeta.label})`
          : `Level ${idx + 1}: ${lvl.name} (locked)`
      );

      card.innerHTML = `
        <div class="level-card-top">
          <span class="level-card-title">
            <span class="level-card-idx">${idx + 1}</span>
            <span class="level-card-name">${lvl.name}</span>
          </span>
          ${badgeHtml}
        </div>
        <div class="level-card-meta">
          <span>${cleared ? formatTime(bt) : `Par ${formatTime(scaledPar)}`}</span>
          <span>${unlocked ? `${bl}/${totalL}` : 'Locked'}</span>
        </div>
      `;

      if (unlocked) {
        card.addEventListener('click', (e) => {
          e.currentTarget.blur();
          unlockAudio();
          audio.play('ui_click');
          startLevelWithTracking(idx);
        });
      }

      levelSelectEl.appendChild(card);
    });
  }

  function renderClearOverlay(snap) {
    const diffId = snap.difficulty || activeDifficulty();
    const diffMeta = getDifficultyMeta(diffId);

    clearLevelName.textContent = snap.levelName || `Level ${(snap.levelIndex ?? 0) + 1}`;
    clearTime.textContent = formatTime(snap.levelTime);
    clearPar.textContent = `Par ${formatTime(snap.parTime)}`;
    clearLanterns.textContent = `${snap.lanternsCollected ?? 0}/${snap.lanternsTotal ?? 0}`;
    clearBestLanterns.textContent = `Best ${snap.bestLanterns ?? 0}/${snap.lanternsTotal ?? 0}`;
    clearDeaths.textContent = String(snap.deaths ?? 0);
    clearBestTime.textContent = Number.isFinite(snap.bestTime) ? `Best ${formatTime(snap.bestTime)}` : 'Best —';

    clearBadges.innerHTML = '';
    const diffBadge = document.createElement('span');
    diffBadge.className = `award-badge is-diff-${diffId}`;
    diffBadge.textContent = diffMeta.label;
    clearBadges.appendChild(diffBadge);

    const isNewBest =
      Number.isFinite(snap.levelTime) &&
      (prevBestTimeForAttempt === null || snap.levelTime < prevBestTimeForAttempt - 0.0005);
    if (isNewBest) {
      const b = document.createElement('span');
      b.className = 'award-badge';
      b.textContent = 'New Best';
      clearBadges.appendChild(b);
    }
    if (Number.isFinite(snap.parTime) && Number.isFinite(snap.levelTime) && snap.levelTime <= snap.parTime) {
      const b = document.createElement('span');
      b.className = 'award-badge is-par';
      b.textContent = 'Par Time';
      clearBadges.appendChild(b);
    }
    if (snap.allLanternsCollected || (snap.lanternsTotal > 0 && snap.lanternsCollected >= snap.lanternsTotal)) {
      const b = document.createElement('span');
      b.className = 'award-badge';
      b.textContent = 'All Lanterns';
      clearBadges.appendChild(b);
    }
  }

  function renderVictoryOverlay(snap) {
    const save = engine.getSaveData();
    const diffId = snap.difficulty || activeDifficulty();
    const diffMeta = getDifficultyMeta(diffId);
    const { bestTimes, bestLanterns } = getDifficultyRecords(save, diffId);

    if (victoryDiffBadge) {
      victoryDiffBadge.innerHTML = '';
      const diffBadge = document.createElement('span');
      diffBadge.className = `award-badge is-diff-${diffId}`;
      diffBadge.textContent = diffMeta.label;
      victoryDiffBadge.appendChild(diffBadge);
    }

    let totalTime = 0;
    let totalLanterns = 0;
    let totalPossibleLanterns = 0;

    victoryLevelsEl.innerHTML = '';
    LEVELS.forEach((lvl, idx) => {
      const t = Number.isFinite(lastRunTimes[idx]) ? lastRunTimes[idx] : readSaveEntry(bestTimes, idx);
      const l = Number.isFinite(lastRunLanterns[idx]) ? lastRunLanterns[idx] : readSaveEntry(bestLanterns, idx);
      const maxL = Array.isArray(lvl.lanterns) ? lvl.lanterns.length : 0;
      if (Number.isFinite(t)) totalTime += t;
      if (Number.isFinite(l)) totalLanterns += l;
      totalPossibleLanterns += maxL;

      const li = document.createElement('li');
      li.className = 'victory-row';
      li.innerHTML = `
        <span class="victory-row-name">${idx + 1}. ${lvl.name}</span>
        <span class="victory-row-lanterns">${Number.isFinite(l) ? l : 0}/${maxL}</span>
        <span class="victory-row-time">${formatTime(t)}</span>
      `;
      victoryLevelsEl.appendChild(li);
    });

    victoryTotalTime.textContent = formatTime(totalTime);
    victoryTotalLanterns.textContent = `${totalLanterns}/${totalPossibleLanterns}`;
    victoryTotalDeaths.textContent = String(snap.totalDeaths ?? 0);
  }

  function syncHud(snap) {
    const numStr = String((snap.levelIndex ?? 0) + 1);
    const nameStr = snap.levelName || '';
    const diffId = snap.difficulty || activeDifficulty();
    const diffMeta = getDifficultyMeta(diffId);
    const lanternsStr = `${snap.lanternsCollected ?? 0}/${snap.lanternsTotal ?? 0}`;
    const timerStr = formatTime(snap.levelTime ?? 0);
    const deathsStr = String(snap.deaths ?? 0);
    const dashReady = Boolean(snap.player?.canDash);
    const shields = Number.isFinite(snap.shields) ? snap.shields : (snap.player?.shields ?? 0);

    if (hudCache.levelNum !== numStr) {
      hudLevelNum.textContent = numStr;
      hudCache.levelNum = numStr;
    }
    if (hudCache.levelName !== nameStr) {
      hudLevelName.textContent = nameStr;
      hudCache.levelName = nameStr;
    }
    if (hudDifficulty && hudCache.difficulty !== diffId) {
      hudDifficulty.dataset.difficulty = diffId;
      hudDifficulty.textContent = diffMeta.label;
      hudDifficulty.setAttribute('aria-label', `Difficulty ${diffMeta.label}`);
      hudCache.difficulty = diffId;
    }
    if (hudCache.lanterns !== lanternsStr) {
      hudLanterns.textContent = lanternsStr;
      hudCache.lanterns = lanternsStr;
    }
    if (hudCache.timer !== timerStr) {
      hudTimer.textContent = timerStr;
      hudCache.timer = timerStr;
    }
    if (hudCache.deaths !== deathsStr) {
      hudDeaths.textContent = deathsStr;
      hudCache.deaths = deathsStr;
    }
    if (hudCache.dashReady !== dashReady) {
      hudDash.dataset.ready = dashReady ? 'true' : 'false';
      hudDash.setAttribute('aria-label', dashReady ? 'Dash ready' : 'Dash spent');
      hudCache.dashReady = dashReady;
    }
    if (hudShield && hudCache.shields !== shields) {
      hudShield.hidden = shields <= 0;
      hudCache.shields = shields;
    }
  }

  function syncOverlayState(snap) {
    const st = snap.state;
    const playerDead = Boolean(snap.player?.dead);

    // Keep Poki gameplayStart/Stop synced with post-death respawn inside PLAYING
    if (st === GAME_STATES.PLAYING) {
      if (wasPlayerDead && !playerDead && !poki.isInAdBreak()) {
        poki.gameplayStart();
      }
      wasPlayerDead = playerDead;
    } else {
      wasPlayerDead = false;
    }

    if (st === currentUiState && snap.levelIndex === lastLevelIndex) return;

    const prevState = currentUiState;
    currentUiState = st;
    lastLevelIndex = snap.levelIndex;
    root.dataset.state = st;

    if (st !== prevState) {
      overlayEnteredAt = performance.now();
      if (st !== GAME_STATES.PLAYING) {
        pendingJumpPressed = false;
        pendingDashPressed = false;
        poki.gameplayStop();
      } else if (!playerDead && !poki.isInAdBreak()) {
        poki.gameplayStart();
      }
      if (prevState === GAME_STATES.PLAYING && st !== GAME_STATES.PLAYING) {
        clearInputs();
      }
    }

    hud.hidden = st !== GAME_STATES.PLAYING;
    overlayTitle.hidden = st !== GAME_STATES.TITLE;
    overlayPaused.hidden = st !== GAME_STATES.PAUSED;
    overlayClear.hidden = st !== GAME_STATES.LEVEL_CLEAR;
    overlayVictory.hidden = st !== GAME_STATES.VICTORY;

    syncDifficultyUI(snap);
    syncRewardButtons(snap);

    if (st === GAME_STATES.PAUSED) {
      pauseLevelLabel.textContent = `${(snap.levelIndex ?? 0) + 1} · ${snap.levelName || ''}`;
      syncVolumeUI();
    } else if (st === GAME_STATES.LEVEL_CLEAR) {
      renderClearOverlay(snap);
    } else if (st === GAME_STATES.VICTORY) {
      renderVictoryOverlay(snap);
    }

    if (st === GAME_STATES.PLAYING) {
      syncHud(snap);
    }
  }

  // ---------- Actions (with Poki Commercial & Rewarded Breaks) ----------
  function captureBestForLevel(index) {
    const save = engine.getSaveData();
    const { bestTimes } = getDifficultyRecords(save, activeDifficulty());
    const bt = readSaveEntry(bestTimes, index);
    prevBestTimeForAttempt = Number.isFinite(bt) ? bt : null;
  }

  async function runWithCommercialBreak(actionFn) {
    if (adActionBusy || poki.isInAdBreak()) return;
    adActionBusy = true;
    clearInputs();
    try {
      await poki.commercialBreak({
        onStart: () => clearInputs(),
        onEnd: () => clearInputs(),
      });
      actionFn();
    } finally {
      adActionBusy = false;
    }
  }

  function startNewGameWithTracking() {
    runWithCommercialBreak(() => {
      lastRunTimes = [];
      lastRunLanterns = [];
      captureBestForLevel(0);
      clearInputs();
      engine.startNewGame();
    });
  }

  function startLevelWithTracking(index) {
    runWithCommercialBreak(() => {
      captureBestForLevel(index);
      clearInputs();
      engine.startLevel(index);
    });
  }

  function nextLevelWithTracking() {
    runWithCommercialBreak(() => {
      const snap = engine.getSnapshot();
      const nextIdx = (snap.levelIndex ?? 0) + 1;
      captureBestForLevel(nextIdx);
      clearInputs();
      engine.nextLevel();
    });
  }

  function restartLevelWithTracking() {
    runWithCommercialBreak(() => {
      const snap = engine.getSnapshot();
      captureBestForLevel(snap.levelIndex ?? 0);
      pendingJumpPressed = false;
      pendingDashPressed = false;
      engine.restartLevel({ keepCheckpoint: false });
    });
  }

  async function handleRewardUnlockNext() {
    if (adActionBusy || poki.isInAdBreak()) return;
    adActionBusy = true;
    clearInputs();
    try {
      const granted = await poki.rewardedBreak();
      if (granted && typeof engine.unlockNextLevel === 'function') {
        const res = engine.unlockNextLevel();
        if (res?.unlocked) {
          renderLevelSelect(engine.getSaveData());
          syncRewardButtons(engine.getSnapshot());
          showToast(`Level ${res.unlockedLevel + 1} unlocked!`);
        }
      } else {
        showToast('Ad unavailable right now');
      }
    } finally {
      adActionBusy = false;
    }
  }

  async function handleRewardShield() {
    if (adActionBusy || poki.isInAdBreak()) return;
    const beforeSnap = engine.getSnapshot();
    const curShields = Number.isFinite(beforeSnap.shields) ? beforeSnap.shields : (beforeSnap.player?.shields ?? 0);
    if (curShields >= 1) {
      showToast('Shield already active!');
      return;
    }
    adActionBusy = true;
    clearInputs();
    try {
      const granted = await poki.rewardedBreak();
      if (granted && typeof engine.grantShield === 'function') {
        const added = engine.grantShield(1);
        const snap = engine.getSnapshot();
        syncHud(snap);
        syncRewardButtons(snap);
        showToast(added ? 'Lantern Shield active!' : 'Shield already active!');
      } else {
        showToast('Ad unavailable right now');
      }
    } finally {
      adActionBusy = false;
    }
  }

  async function handleRewardSkip() {
    if (adActionBusy || poki.isInAdBreak()) return;
    adActionBusy = true;
    clearInputs();
    try {
      const granted = await poki.rewardedBreak();
      if (granted && typeof engine.skipLevel === 'function') {
        const skipped = engine.skipLevel();
        if (skipped) {
          const snap = engine.getSnapshot();
          captureBestForLevel(snap.levelIndex ?? 0);
          syncOverlayState(snap);
          syncHud(snap);
          showToast(`Skipped to ${snap.levelName}!`);
        }
      } else {
        showToast('Ad unavailable right now');
      }
    } finally {
      adActionBusy = false;
    }
  }

  function wireButton(el, handler) {
    if (!el) return;
    el.addEventListener('click', (e) => {
      e.currentTarget.blur();
      if (poki.isInAdBreak() || adActionBusy) return;
      unlockAudio();
      handler(e);
    });
  }

  wireButton(btnPlay, () => {
    audio.play('ui_click');
    startNewGameWithTracking();
  });
  wireButton(btnTitleMute, toggleMute);
  wireButton(btnUnlockNext, handleRewardUnlockNext);

  wireButton(btnHudMute, toggleMute);
  wireButton(btnHudRestart, () => {
    audio.play('ui_click');
    restartLevelWithTracking();
  });
  wireButton(btnHudPause, () => {
    engine.togglePause();
  });

  wireButton(btnResume, () => {
    engine.setPaused(false);
  });
  wireButton(btnPauseRestart, () => {
    audio.play('ui_click');
    restartLevelWithTracking();
  });
  wireButton(btnRewardShield, handleRewardShield);
  wireButton(btnRewardSkip, handleRewardSkip);
  wireButton(btnPauseMute, toggleMute);
  wireButton(btnPauseTitle, () => {
    audio.play('ui_click');
    clearInputs();
    engine.goToTitle();
  });

  wireButton(btnNextLevel, () => {
    audio.play('ui_click');
    nextLevelWithTracking();
  });
  wireButton(btnReplayLevel, () => {
    audio.play('ui_click');
    restartLevelWithTracking();
  });
  wireButton(btnClearTitle, () => {
    audio.play('ui_click');
    clearInputs();
    engine.goToTitle();
  });

  wireButton(btnPlayAgain, () => {
    audio.play('ui_click');
    startNewGameWithTracking();
  });
  wireButton(btnVictoryTitle, () => {
    audio.play('ui_click');
    clearInputs();
    engine.goToTitle();
  });

  // ---------- Keyboard Events ----------
  function onKeyDown(e) {
    const code = normalizeCode(e);
    if (PREVENT_SCROLL_KEYS.has(code)) {
      e.preventDefault();
    }
    if (poki.isInAdBreak() || adActionBusy) return;

    unlockAudio();
    const state = engine.getState();

    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (code === 'KeyM' && !e.repeat) {
      toggleMute();
      return;
    }

    if (state === GAME_STATES.PLAYING) {
      if ((code === 'KeyP' || code === 'Escape') && !e.repeat) {
        e.preventDefault();
        engine.togglePause();
        return;
      }
      if (code === 'KeyR' && !e.repeat) {
        restartLevelWithTracking();
        return;
      }

      if (!e.repeat) {
        if (KEY_LEFT.has(code)) markLeftPressed();
        if (KEY_RIGHT.has(code)) markRightPressed();
        if (KEY_JUMP.has(code)) pendingJumpPressed = true;
        if (KEY_DASH.has(code)) pendingDashPressed = true;
      }
      heldKeys.add(code);
      return;
    }

    const elapsedSinceOverlay = performance.now() - overlayEnteredAt;
    const isInteractiveFocused =
      document.activeElement &&
      (document.activeElement.tagName === 'BUTTON' || document.activeElement.tagName === 'INPUT');

    if (state === GAME_STATES.PAUSED) {
      if ((code === 'KeyP' || code === 'Escape') && !e.repeat) {
        e.preventDefault();
        engine.setPaused(false);
        return;
      }
      if (code === 'KeyR' && !e.repeat) {
        restartLevelWithTracking();
        return;
      }
      if ((code === 'Enter' || code === 'Space') && !e.repeat && !isInteractiveFocused && elapsedSinceOverlay > 150) {
        engine.setPaused(false);
      }
      return;
    }

    if (state === GAME_STATES.LEVEL_CLEAR) {
      if (code === 'KeyR' && !e.repeat) {
        restartLevelWithTracking();
        return;
      }
      if ((code === 'Enter' || code === 'Space') && !e.repeat && !isInteractiveFocused && elapsedSinceOverlay > 450) {
        nextLevelWithTracking();
      }
      return;
    }

    if (state === GAME_STATES.VICTORY) {
      if ((code === 'Enter' || code === 'Space') && !e.repeat && !isInteractiveFocused && elapsedSinceOverlay > 450) {
        startNewGameWithTracking();
      }
      return;
    }

    if (state === GAME_STATES.TITLE) {
      if ((code === 'Enter' || code === 'Space') && !e.repeat && !isInteractiveFocused && elapsedSinceOverlay > 150) {
        startNewGameWithTracking();
      }
    }
  }

  function onKeyUp(e) {
    const code = normalizeCode(e);
    heldKeys.delete(code);
  }

  // ---------- Touch Controls (Smooth Thumb-Slide + Multi-Touch) ----------
  function findTouchActionAt(clientX, clientY, allowedActions) {
    const el = document.elementFromPoint(clientX, clientY);
    const btn = el && typeof el.closest === 'function' ? el.closest('[data-touch-action]') : null;
    if (btn) {
      const action = btn.dataset.touchAction;
      if (action && allowedActions.has(action)) return action;
    }
    let bestAction = null;
    let bestDist = Infinity;
    for (const action of allowedActions) {
      const targetBtn = touchButtonsByAction.get(action);
      if (!targetBtn) continue;
      const r = targetBtn.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = Math.max(0, Math.abs(clientX - cx) - r.width / 2);
      const dy = Math.max(0, Math.abs(clientY - cy) - r.height / 2);
      const dist = Math.hypot(dx, dy);
      if (dist <= 18 && dist < bestDist) {
        bestDist = dist;
        bestAction = action;
      }
    }
    return bestAction;
  }

  function applyTouchAction(action, isFreshPress) {
    touchCounts[action] += 1;
    const btn = touchButtonsByAction.get(action);
    if (btn) btn.classList.add('is-pressed');
    if (action === 'left') markLeftPressed();
    if (action === 'right') markRightPressed();
    if (isFreshPress) {
      haptic(8);
      if (engine.getState() === GAME_STATES.PLAYING) {
        if (action === 'jump') pendingJumpPressed = true;
        if (action === 'dash') pendingDashPressed = true;
      }
    }
  }

  function removeTouchAction(action) {
    touchCounts[action] = Math.max(0, touchCounts[action] - 1);
    if (touchCounts[action] === 0) {
      const btn = touchButtonsByAction.get(action);
      if (btn) btn.classList.remove('is-pressed');
    }
  }

  function releaseTouchPointer(pointerId) {
    const entry = activeTouches.get(pointerId);
    if (!entry) return;
    activeTouches.delete(pointerId);
    if (entry.action) {
      removeTouchAction(entry.action);
    }
  }

  for (const cluster of touchClusters) {
    const allowedActions = new Set();
    for (const btn of cluster.querySelectorAll('[data-touch-action]')) {
      const action = btn.dataset.touchAction;
      if (action) allowedActions.add(action);
    }
    if (allowedActions.size === 0) continue;

    cluster.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (poki.isInAdBreak() || adActionBusy) return;
      if (e.pointerType === 'touch') lastPointerWasTouch = true;
      unlockAudio();
      if (activeTouches.has(e.pointerId)) return;
      const action = findTouchActionAt(e.clientX, e.clientY, allowedActions);
      try {
        cluster.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture unsupported
      }
      activeTouches.set(e.pointerId, { action, allowedActions });
      if (action) {
        applyTouchAction(action, true);
      }
    });

    cluster.addEventListener('pointermove', (e) => {
      if (poki.isInAdBreak() || adActionBusy) return;
      const entry = activeTouches.get(e.pointerId);
      if (!entry) return;
      const nextAction = findTouchActionAt(e.clientX, e.clientY, entry.allowedActions);
      if (nextAction === entry.action) return;
      if (entry.action) {
        removeTouchAction(entry.action);
      }
      entry.action = nextAction;
      if (nextAction) {
        applyTouchAction(nextAction, true);
      }
    });

    const onUp = (e) => releaseTouchPointer(e.pointerId);
    cluster.addEventListener('pointerup', onUp);
    cluster.addEventListener('pointercancel', onUp);
    cluster.addEventListener('lostpointercapture', onUp);
  }

  // ---------- Lifecycle & Resize ----------
  function handleResize() {
    const rect = root.getBoundingClientRect();
    const width = Math.max(1, rect.width || window.innerWidth || WORLD.WIDTH);
    const height = Math.max(1, rect.height || window.innerHeight || WORLD.HEIGHT);
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    renderer.resize(width, height, dpr);
  }

  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(handleResize) : null;
  if (resizeObserver) {
    resizeObserver.observe(root);
  }

  function onBlur() {
    clearInputs();
    poki.gameplayStop();
    if (engine.getState() === GAME_STATES.PLAYING) {
      engine.setPaused(true);
    }
  }

  function onVisibilityChange() {
    if (document.hidden) {
      clearInputs();
      poki.gameplayStop();
      if (engine.getState() === GAME_STATES.PLAYING) {
        engine.setPaused(true);
      }
    }
  }

  function onFirstPointerDown(e) {
    if (e.pointerType === 'touch') lastPointerWasTouch = true;
    else if (e.pointerType === 'mouse') lastPointerWasTouch = false;
    unlockAudio();
  }

  window.addEventListener('keydown', onKeyDown, { passive: false });
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('resize', handleResize);
  window.addEventListener('blur', onBlur);
  window.addEventListener('pointerdown', onFirstPointerDown, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);

  // ---------- Main Animation Loop ----------
  let rafId = 0;
  let lastTime = performance.now();
  let disposed = false;

  function frame(now) {
    if (disposed) return;
    const rawDt = (now - lastTime) / 1000;
    lastTime = now;
    const dt = poki.isInAdBreak() ? 0 : clampDt(rawDt);

    pollGamepad(engine.getState());
    const input = engine.getState() === GAME_STATES.PLAYING ? readInputFrame() : GameEngine.DEFAULT_INPUT;
    engine.step(dt > 0 ? dt : 0, input);

    const snap = engine.getSnapshot();
    syncOverlayState(snap);
    if (snap.state === GAME_STATES.PLAYING) {
      syncHud(snap);
    }
    renderer.render(snap);

    rafId = window.requestAnimationFrame(frame);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    window.clearTimeout(toastTimer);
    window.cancelAnimationFrame(rafId);
    if (resizeObserver) resizeObserver.disconnect();
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('resize', handleResize);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('pointerdown', onFirstPointerDown);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    poki.gameplayStop();
    renderer.dispose();
    audio.dispose();
  }

  window.addEventListener('pagehide', dispose, { once: true });

  // Initial paint + notify Poki loading finished once first frame renders
  syncMuteUI();
  handleResize();
  engine.step(FIXED_DT * 0, GameEngine.DEFAULT_INPUT);
  const initialSnap = engine.getSnapshot();
  syncOverlayState(initialSnap);
  renderer.render(initialSnap);
  poki.gameLoadingFinished();
  rafId = window.requestAnimationFrame(frame);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
