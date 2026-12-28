import {
  DEFAULT_DIFFICULTY,
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  FIXED_DT,
  GAME_STATES,
  MAX_DT,
  PLAYER,
  STORAGE_KEY,
  WORLD,
} from './constants.js';
import { LEVELS } from './levels.js';

const MAX_PARTICLES = 180;
const MAX_POPUPS = 24;
const MAX_TRAIL = 8;
const SCARF_NODES = 6;
const DEATH_RESPAWN_DELAY = 0.55;
const SPIKE_INSET = 5;
const WISP_HITBOX_SCALE = 0.8;
const LANTERN_PICKUP_RADIUS = 22;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function approach(value, target, maxDelta) {
  if (value < target) return Math.min(value + maxDelta, target);
  if (value > target) return Math.max(value - maxDelta, target);
  return target;
}

function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

function circleRectOverlap(cx, cy, r, rect) {
  const nearestX = clamp(cx, rect.x, rect.x + rect.w);
  const nearestY = clamp(cy, rect.y, rect.y + rect.h);
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  return dx * dx + dy * dy <= r * r;
}

function getSpikeHitbox(sp, forgiveness = 1) {
  const scaledInset = SPIKE_INSET * forgiveness;
  const insetX = Math.min(scaledInset, Math.max(0, (sp.w - 2) / 2));
  const insetY = Math.min(scaledInset, Math.max(0, (sp.h - 2) / 2));
  switch (sp.dir) {
    case 'down':
      return { x: sp.x + insetX, y: sp.y, w: sp.w - insetX * 2, h: sp.h - insetY };
    case 'left':
      return { x: sp.x + insetX, y: sp.y + insetY, w: sp.w - insetX, h: sp.h - insetY * 2 };
    case 'right':
      return { x: sp.x, y: sp.y + insetY, w: sp.w - insetX, h: sp.h - insetY * 2 };
    case 'up':
    default:
      return { x: sp.x + insetX, y: sp.y + insetY, w: sp.w - insetX * 2, h: sp.h - insetY };
  }
}

function isValidDifficulty(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(DIFFICULTIES, id);
}

function normalizeRecordMap(raw, levelCount, isInt = false) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return out;
  }
  for (const [key, val] of Object.entries(raw)) {
    const idx = Number(key);
    if (
      Number.isInteger(idx) &&
      idx >= 0 &&
      idx < levelCount &&
      typeof val === 'number' &&
      Number.isFinite(val) &&
      val >= 0
    ) {
      out[String(idx)] = isInt ? Math.floor(val) : val;
    }
  }
  return out;
}

function createEmptyRecords() {
  return { bestTimes: {}, bestLanterns: {} };
}

function createDefaultSave() {
  return {
    unlockedLevel: 0,
    difficulty: DEFAULT_DIFFICULTY,
    byDifficulty: {
      easy: createEmptyRecords(),
      normal: createEmptyRecords(),
      hard: createEmptyRecords(),
    },
    bestTimes: {},
    bestLanterns: {},
  };
}

function normalizeSave(raw, levelCount) {
  const clean = createDefaultSave();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return clean;
  }

  if (typeof raw.unlockedLevel === 'number' && Number.isFinite(raw.unlockedLevel)) {
    clean.unlockedLevel = clamp(Math.floor(raw.unlockedLevel), 0, Math.max(0, levelCount - 1));
  }

  if (isValidDifficulty(raw.difficulty)) {
    clean.difficulty = raw.difficulty;
  }

  if (raw.byDifficulty && typeof raw.byDifficulty === 'object' && !Array.isArray(raw.byDifficulty)) {
    for (const id of DIFFICULTY_ORDER) {
      const bucket = raw.byDifficulty[id];
      if (bucket && typeof bucket === 'object' && !Array.isArray(bucket)) {
        clean.byDifficulty[id] = {
          bestTimes: normalizeRecordMap(bucket.bestTimes, levelCount, false),
          bestLanterns: normalizeRecordMap(bucket.bestLanterns, levelCount, true),
        };
      }
    }
  } else {
    // Hydrate legacy flat records into 'normal'
    clean.byDifficulty.normal = {
      bestTimes: normalizeRecordMap(raw.bestTimes, levelCount, false),
      bestLanterns: normalizeRecordMap(raw.bestLanterns, levelCount, true),
    };
  }

  const active = clean.byDifficulty[clean.difficulty];
  clean.bestTimes = { ...active.bestTimes };
  clean.bestLanterns = { ...active.bestLanterns };
  return clean;
}

export class GameEngine {
  static DEFAULT_INPUT = {
    left: false,
    right: false,
    down: false,
    jump: false,
    jumpPressed: false,
    dashPressed: false,
  };

  constructor({ levels = LEVELS, storage = null, onEvent = null, difficulty = null } = {}) {
    this.levels = Array.isArray(levels) && levels.length > 0 ? levels : LEVELS;
    this.storage = storage;
    this.onEvent = typeof onEvent === 'function' ? onEvent : null;

    this.saveData = this._loadSave();
    this.difficulty = isValidDifficulty(difficulty)
      ? difficulty
      : (isValidDifficulty(this.saveData.difficulty) ? this.saveData.difficulty : DEFAULT_DIFFICULTY);
    this.saveData.difficulty = this.difficulty;
    this._syncActiveRecords();

    this.state = GAME_STATES.TITLE;
    this.time = 0;

    this.levelIndex = 0;
    this.level = null;
    this.levelTime = 0;
    this.deaths = 0;
    this.totalDeaths = 0;
    this.lanternCombo = 0;
    this.lanternComboTimer = 0;

    this.hitstopTimer = 0;
    this.flashAlpha = 0;
    this.transitionAlpha = 0;
    this.shakeMag = 0;

    this.camera = { x: 0, y: 0, shakeX: 0, shakeY: 0 };
    this.particles = [];
    this.popups = [];

    this.activeCheckpoint = null;
    this.movingPlatforms = [];
    this.crumblingPlatforms = [];
    this.bouncePads = [];
    this.wisps = [];
    this.lanterns = [];
    this.checkpoints = [];
    this.exit = { x: 0, y: 0, w: 48, h: 72, active: true, pulse: 0 };

    this.player = null;
    this.standingPlatform = null;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.dashBufferTimer = 0;
    this.dashCooldownActive = false;
    this.turnaroundCooldown = 0;
    this.lastFootstepIndex = 0;
    this.jumpCutApplied = false;
    this.dashDir = 1;
    this.wasGrounded = false;
    this.lastClearWasNewBest = false;
    this.shields = 0;

    this._loadLevel(0, { keepCheckpoint: false, resetDeaths: true, resetTime: true });
    this._snapCamera();
  }

  _emit(type, payload = {}) {
    if (this.onEvent) {
      this.onEvent(type, payload);
    }
  }

  _getDifficultyConfig() {
    return DIFFICULTIES[this.difficulty] || DIFFICULTIES[DEFAULT_DIFFICULTY];
  }

  _getActiveRecords() {
    if (!this.saveData.byDifficulty) {
      this.saveData.byDifficulty = {
        easy: createEmptyRecords(),
        normal: createEmptyRecords(),
        hard: createEmptyRecords(),
      };
    }
    if (!this.saveData.byDifficulty[this.difficulty]) {
      this.saveData.byDifficulty[this.difficulty] = createEmptyRecords();
    }
    return this.saveData.byDifficulty[this.difficulty];
  }

  _syncActiveRecords() {
    const active = this._getActiveRecords();
    this.saveData.bestTimes = { ...active.bestTimes };
    this.saveData.bestLanterns = { ...active.bestLanterns };
  }

  _applyDifficultyToEntities() {
    const cfg = this._getDifficultyConfig();
    for (const m of this.movingPlatforms) {
      if (typeof m.baseSpeed === 'number') {
        m.speed = m.baseSpeed * cfg.movingSpeedScale;
      }
    }
    for (const c of this.crumblingPlatforms) {
      if (typeof c.baseDelay === 'number') {
        c.delay = c.baseDelay * cfg.crumbleDelayScale;
      }
      if (typeof c.baseRespawn === 'number') {
        c.respawn = c.baseRespawn * cfg.crumbleRespawnScale;
      }
    }
    for (const w of this.wisps) {
      if (typeof w.baseSpeed === 'number') {
        const sign = w.vx < 0 ? -1 : 1;
        w.speed = w.baseSpeed * cfg.enemySpeedScale;
        w.vx = sign * w.speed;
      }
    }
  }

  getDifficulty() {
    return this.difficulty;
  }

  setDifficulty(id, { restart = false } = {}) {
    if (!isValidDifficulty(id)) {
      return false;
    }
    const prev = this.difficulty;
    this.difficulty = id;
    this.saveData.difficulty = id;
    this._syncActiveRecords();
    this._persistSave();

    const cfg = this._getDifficultyConfig();
    if (!cfg.checkpointsEnabled) {
      this.activeCheckpoint = null;
      for (const cp of this.checkpoints) {
        cp.activated = false;
        cp.pulse = 0;
      }
    }

    if (restart && this.state !== GAME_STATES.TITLE) {
      this._loadLevel(this.levelIndex, { keepCheckpoint: false, resetDeaths: true, resetTime: true });
      this.state = GAME_STATES.PLAYING;
    } else {
      this._applyDifficultyToEntities();
    }

    if (prev !== id) {
      this._emit('ui_click', { action: 'difficulty', difficulty: id });
    }
    return true;
  }

  grantShield(count = 1) {
    if (this.state !== GAME_STATES.PLAYING && this.state !== GAME_STATES.PAUSED) {
      return false;
    }
    if (typeof count !== 'number' || !Number.isFinite(count) || count <= 0) {
      return false;
    }
    const prev = this.shields;
    this.shields = Math.min(1, prev + Math.floor(count));
    if (this.shields === prev) {
      return false;
    }
    this._emit('reward', { type: 'shield', shields: this.shields });
    if (this.player) {
      const cx = this.player.x + this.player.w / 2;
      const cy = this.player.y + this.player.h / 2;
      this._spawnPopup(cx, this.player.y - 10, 'SHIELD!', '#ffe599');
      this._spawnParticles(cx, cy, 18, {
        color: '#82ffd9',
        speedMin: 45,
        speedMax: 155,
        sizeMin: 2,
        sizeMax: 4.5,
        lifeMin: 0.28,
        lifeMax: 0.62,
        gravity: -20,
      });
    }
    return true;
  }

  unlockNextLevel() {
    const maxIdx = this.levels.length - 1;
    if (this.saveData.unlockedLevel < maxIdx) {
      this.saveData.unlockedLevel += 1;
      this._persistSave();
      this._emit('reward', { type: 'unlock', unlockedLevel: this.saveData.unlockedLevel });
      return { unlocked: true, unlockedLevel: this.saveData.unlockedLevel };
    }
    return { unlocked: false, unlockedLevel: this.saveData.unlockedLevel };
  }

  skipLevel() {
    if (this.state === GAME_STATES.TITLE || this.levelIndex >= this.levels.length - 1) {
      return false;
    }
    const toLevel = this.levelIndex + 1;
    if (this.saveData.unlockedLevel < toLevel) {
      this.saveData.unlockedLevel = toLevel;
      this._persistSave();
    }
    this._emit('reward', { type: 'skip', toLevel });
    this.startLevel(toLevel);
    return true;
  }

  _loadSave() {
    if (!this.storage || typeof this.storage.getItem !== 'function') {
      return createDefaultSave();
    }
    try {
      const text = this.storage.getItem(STORAGE_KEY);
      if (!text) return createDefaultSave();
      const parsed = JSON.parse(text);
      return normalizeSave(parsed, this.levels.length);
    } catch {
      return createDefaultSave();
    }
  }

  _persistSave() {
    if (!this.storage || typeof this.storage.setItem !== 'function') {
      return;
    }
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.saveData));
    } catch {
      // Ignore storage quota or security errors
    }
  }

  _createScarf(x, y, facing) {
    const nodes = [];
    for (let i = 0; i < SCARF_NODES; i++) {
      nodes.push({ x: x - facing * i * 4, y });
    }
    return nodes;
  }

  _loadLevel(index, { keepCheckpoint = false, resetDeaths = true, resetTime = true } = {}) {
    const level = this.levels[index];
    this.levelIndex = index;
    this.level = level;

    if (resetTime) this.levelTime = 0;
    if (resetDeaths) this.deaths = 0;

    this.lanternCombo = 0;
    this.lanternComboTimer = 0;
    this.hitstopTimer = 0;
    this.flashAlpha = 0;
    this.shakeMag = 0;
    this.transitionAlpha = 0.45;
    this.lastClearWasNewBest = false;
    if (!keepCheckpoint) {
      this.shields = 0;
    }
    this.particles = [];
    this.popups = [];

    const diffCfg = this._getDifficultyConfig();

    this.movingPlatforms = (level.movingPlatforms || []).map((m) => ({
      id: m.id,
      startX: m.x,
      startY: m.y,
      endX: m.endX,
      endY: m.endY,
      x: m.x,
      y: m.y,
      w: m.w,
      h: m.h,
      baseSpeed: m.speed,
      speed: m.speed * diffCfg.movingSpeedScale,
      pause: m.pause || 0,
      dx: 0,
      dy: 0,
      t: 0,
      dir: 1,
      pauseTimer: 0,
    }));

    this.crumblingPlatforms = (level.crumblingPlatforms || []).map((c) => ({
      id: c.id,
      x: c.x,
      y: c.y,
      w: c.w,
      h: c.h,
      baseDelay: c.delay,
      baseRespawn: c.respawn,
      delay: c.delay * diffCfg.crumbleDelayScale,
      respawn: c.respawn * diffCfg.crumbleRespawnScale,
      state: 'idle',
      timer: 0,
      shakeX: 0,
      shakeY: 0,
    }));

    this.bouncePads = (level.bouncePads || []).map((b) => ({
      id: b.id,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      power: b.power || PLAYER.BOUNCE_SPEED,
      compression: 0,
    }));

    this.wisps = (level.wisps || []).map((w, i) => {
      const scaledSpeed = w.speed * diffCfg.enemySpeedScale;
      return {
        id: w.id,
        x: w.x,
        y: w.y,
        baseY: w.y,
        r: w.r,
        minX: w.minX,
        maxX: w.maxX,
        baseSpeed: w.speed,
        speed: scaledSpeed,
        vx: scaledSpeed,
        bobAmp: w.bobAmp || 0,
        bobFreq: w.bobFreq || 0,
        phase: i * 1.37,
      };
    });

    if (!keepCheckpoint) {
      this.activeCheckpoint = null;
      this.lanterns = (level.lanterns || []).map((l, i) => ({
        id: l.id,
        x: l.x,
        baseY: l.y,
        y: l.y,
        collected: false,
        bobPhase: i * 0.85,
      }));
      this.checkpoints = (level.checkpoints || []).map((cp) => ({
        id: cp.id,
        x: cp.x,
        y: cp.y,
        w: cp.w,
        h: cp.h,
        activated: false,
        pulse: 0,
      }));
    }

    this.exit = {
      x: level.exit.x,
      y: level.exit.y,
      w: level.exit.w,
      h: level.exit.h,
      active: true,
      pulse: 0,
    };

    this._resetPlayerAtSpawn(false);
    this._snapCamera();
  }

  _resetPlayerAtSpawn(withInvuln = true) {
    const pos = this.activeCheckpoint
      ? { x: this.activeCheckpoint.x, y: this.activeCheckpoint.y }
      : { x: this.level.spawn.x, y: this.level.spawn.y };

    const clampedX = clamp(pos.x, 0, Math.max(0, this.level.width - PLAYER.WIDTH));
    const clampedY = clamp(pos.y, 0, Math.max(0, this.level.height - PLAYER.HEIGHT));

    this.player = {
      x: clampedX,
      y: clampedY,
      w: PLAYER.WIDTH,
      h: PLAYER.HEIGHT,
      vx: 0,
      vy: 0,
      facing: 1,
      grounded: false,
      dashing: false,
      dashTimer: 0,
      canDash: true,
      dashCooldown: 0,
      invulnTimer: withInvuln ? PLAYER.RESPAWN_INVULN * this._getDifficultyConfig().respawnInvulnScale : 0,
      squashX: 1,
      squashY: 1,
      runCycle: 0,
      dead: false,
      deathTimer: 0,
      trail: [],
      scarf: this._createScarf(clampedX + PLAYER.WIDTH / 2 - 4, clampedY + 14, 1),
    };

    this.standingPlatform = null;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.dashBufferTimer = 0;
    this.dashCooldownActive = false;
    this.turnaroundCooldown = 0;
    this.lastFootstepIndex = 0;
    this.jumpCutApplied = false;
    this.dashDir = 1;
    this.wasGrounded = false;
  }

  _snapCamera() {
    if (!this.level || !this.player) return;
    const maxCamX = Math.max(0, this.level.width - WORLD.WIDTH);
    const maxCamY = Math.max(0, this.level.height - WORLD.HEIGHT);
    const targetX = this.player.x + this.player.w / 2 + this.player.facing * 70 - WORLD.WIDTH / 2;
    const targetY = this.player.y + this.player.h / 2 - WORLD.HEIGHT / 2 - 18;
    this.camera.x = clamp(targetX, 0, maxCamX);
    this.camera.y = clamp(targetY, 0, maxCamY);
    this.camera.shakeX = 0;
    this.camera.shakeY = 0;
  }

  _spawnParticles(x, y, count, opts = {}) {
    const {
      color = '#ffd580',
      speedMin = 40,
      speedMax = 140,
      sizeMin = 2,
      sizeMax = 4.5,
      lifeMin = 0.25,
      lifeMax = 0.55,
      gravity = 220,
      angleMin = 0,
      angleMax = Math.PI * 2,
      drag = 0.96,
    } = opts;

    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) {
        this.particles.shift();
      }
      const angle = angleMin + Math.random() * (angleMax - angleMin);
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      const maxLife = lifeMin + Math.random() * (lifeMax - lifeMin);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: sizeMin + Math.random() * (sizeMax - sizeMin),
        color,
        life: maxLife,
        maxLife,
        gravity,
        drag,
      });
    }
  }

  _spawnPopup(x, y, text, color = '#ffe299') {
    if (this.popups.length >= MAX_POPUPS) {
      this.popups.shift();
    }
    this.popups.push({
      x,
      y,
      text,
      color,
      vy: -38,
      life: 0.95,
      maxLife: 0.95,
    });
  }

  _addShake(amount) {
    this.shakeMag = Math.max(this.shakeMag, amount);
  }

  startNewGame() {
    this.totalDeaths = 0;
    this._loadLevel(0, { keepCheckpoint: false, resetDeaths: true, resetTime: true });
    this.state = GAME_STATES.PLAYING;
    this._emit('start', { levelIndex: 0 });
    return true;
  }

  startLevel(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.levels.length) {
      return false;
    }
    this._loadLevel(index, { keepCheckpoint: false, resetDeaths: true, resetTime: true });
    this.state = GAME_STATES.PLAYING;
    this._emit('start', { levelIndex: index });
    return true;
  }

  nextLevel() {
    if (this.state !== GAME_STATES.LEVEL_CLEAR) {
      return false;
    }
    const nextIdx = this.levelIndex + 1;
    if (nextIdx >= this.levels.length) {
      this.state = GAME_STATES.VICTORY;
      this._emit('victory', { levelIndex: this.levelIndex, totalDeaths: this.totalDeaths });
      return true;
    }
    this._loadLevel(nextIdx, { keepCheckpoint: false, resetDeaths: true, resetTime: true });
    this.state = GAME_STATES.PLAYING;
    this._emit('start', { levelIndex: nextIdx });
    return true;
  }

  restartLevel({ keepCheckpoint = false } = {}) {
    if (this.state === GAME_STATES.TITLE) {
      return false;
    }
    if (keepCheckpoint) {
      this.respawnAtCheckpoint();
      this.state = GAME_STATES.PLAYING;
      return true;
    }
    this._loadLevel(this.levelIndex, { keepCheckpoint: false, resetDeaths: true, resetTime: true });
    this.state = GAME_STATES.PLAYING;
    this._emit('start', { levelIndex: this.levelIndex, restart: true });
    return true;
  }

  respawnAtCheckpoint() {
    // Reset crumbling platforms cleanly so the player is never stranded
    for (const c of this.crumblingPlatforms) {
      c.state = 'idle';
      c.timer = 0;
      c.shakeX = 0;
      c.shakeY = 0;
    }
    for (const b of this.bouncePads) {
      b.compression = 0;
    }
    this.hitstopTimer = 0;
    this.flashAlpha = 0.18;
    this._resetPlayerAtSpawn(true);
    this._snapCamera();
  }

  togglePause() {
    if (this.state === GAME_STATES.PLAYING) {
      this.state = GAME_STATES.PAUSED;
      this._emit('pause', { levelIndex: this.levelIndex });
      return true;
    }
    if (this.state === GAME_STATES.PAUSED) {
      this.state = GAME_STATES.PLAYING;
      this._emit('resume', { levelIndex: this.levelIndex });
      return true;
    }
    return false;
  }

  setPaused(paused) {
    if (paused && this.state === GAME_STATES.PLAYING) {
      this.state = GAME_STATES.PAUSED;
      this._emit('pause', { levelIndex: this.levelIndex });
      return true;
    }
    if (!paused && this.state === GAME_STATES.PAUSED) {
      this.state = GAME_STATES.PLAYING;
      this._emit('resume', { levelIndex: this.levelIndex });
      return true;
    }
    return false;
  }

  goToTitle() {
    this.state = GAME_STATES.TITLE;
    this._loadLevel(0, { keepCheckpoint: false, resetDeaths: true, resetTime: true });
    this.transitionAlpha = 0;
    this._emit('ui_click', { action: 'title' });
    return true;
  }

  getState() {
    return this.state;
  }

  getSaveData() {
    const active = this._getActiveRecords();
    const byDifficulty = {};
    for (const id of DIFFICULTY_ORDER) {
      const bucket = this.saveData.byDifficulty[id] || createEmptyRecords();
      byDifficulty[id] = {
        bestTimes: { ...bucket.bestTimes },
        bestLanterns: { ...bucket.bestLanterns },
      };
    }
    return {
      unlockedLevel: this.saveData.unlockedLevel,
      difficulty: this.difficulty,
      byDifficulty,
      bestTimes: { ...active.bestTimes },
      bestLanterns: { ...active.bestLanterns },
    };
  }

  step(dt, input = GameEngine.DEFAULT_INPUT) {
    if (typeof dt !== 'number' || !Number.isFinite(dt) || dt <= 0) {
      return;
    }

    if (this.state === GAME_STATES.PAUSED) {
      return;
    }

    const clampedDt = Math.min(dt, MAX_DT);
    const hasMoveDir = typeof input?.moveDir === 'number' && Number.isFinite(input.moveDir);
    const normInput = {
      left: Boolean(input?.left),
      right: Boolean(input?.right),
      down: Boolean(input?.down),
      jump: Boolean(input?.jump),
      jumpPressed: Boolean(input?.jumpPressed),
      dashPressed: Boolean(input?.dashPressed),
      moveDir: hasMoveDir
        ? (input.moveDir > 0 ? 1 : input.moveDir < 0 ? -1 : 0)
        : null,
    };

    if (this.state === GAME_STATES.TITLE) {
      this._stepAmbient(clampedDt, true);
      return;
    }

    if (this.state === GAME_STATES.LEVEL_CLEAR || this.state === GAME_STATES.VICTORY) {
      this._stepAmbient(clampedDt, false);
      return;
    }

    // PLAYING: fixed-step substepping to prevent tunneling
    let remaining = clampedDt;
    let firstSubstep = true;
    while (remaining > 1e-6) {
      const subDt = Math.min(remaining, FIXED_DT);
      const stepInput = firstSubstep
        ? normInput
        : {
            ...normInput,
            jumpPressed: false,
            dashPressed: false,
          };
      this._stepPlaying(subDt, stepInput);
      remaining -= subDt;
      firstSubstep = false;
      if (this.state !== GAME_STATES.PLAYING) {
        break;
      }
    }
  }

  _stepAmbient(dt, gentleBreeze) {
    this.time += dt;
    this.transitionAlpha = Math.max(0, this.transitionAlpha - dt * 1.4);
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.8);
    this.exit.pulse = (Math.sin(this.time * 3.2) + 1) * 0.5;

    for (const l of this.lanterns) {
      l.y = l.baseY + Math.sin(this.time * 2.6 + l.bobPhase) * 4.5;
    }
    for (const w of this.wisps) {
      this._updateWisp(w, dt);
    }
    for (const cp of this.checkpoints) {
      if (cp.activated) {
        cp.pulse = Math.max(0.2, cp.pulse - dt * 0.4);
      }
    }

    this._updateParticles(dt);
    this._updatePopups(dt);

    if (gentleBreeze && this.player) {
      this._updateScarf(dt, 18);
    } else if (this.player) {
      this._updateScarf(dt, 8);
    }

    this._updateShake(dt);
  }

  _stepPlaying(dt, input) {
    this.time += dt;
    this.levelTime += dt;
    this.transitionAlpha = Math.max(0, this.transitionAlpha - dt * 1.8);
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 2.4);
    this.exit.pulse = (Math.sin(this.time * 3.2) + 1) * 0.5;

    if (this.lanternComboTimer > 0) {
      this.lanternComboTimer = Math.max(0, this.lanternComboTimer - dt);
      if (this.lanternComboTimer === 0) {
        this.lanternCombo = 0;
      }
    }

    this._updateShake(dt);
    this._updateParticles(dt);
    this._updatePopups(dt);

    for (const l of this.lanterns) {
      l.y = l.baseY + Math.sin(this.time * 2.6 + l.bobPhase) * 4.5;
    }
    for (const cp of this.checkpoints) {
      if (cp.pulse > 0) {
        cp.pulse = Math.max(0, cp.pulse - dt * 1.4);
      }
    }
    for (const b of this.bouncePads) {
      if (b.compression > 0) {
        b.compression = Math.max(0, b.compression - dt * 4.8);
      }
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    const p = this.player;
    if (p.dead) {
      p.deathTimer -= dt;
      this._updateWisps(dt);
      this._updateMovingPlatforms(dt);
      this._updateCamera(dt);
      if (p.deathTimer <= 0) {
        this.respawnAtCheckpoint();
      }
      return;
    }

    // Update world hazards & platforms
    this._updateMovingPlatforms(dt);
    this._updateCrumblingPlatforms(dt);
    this._updateWisps(dt);

    // Carry player smoothly if standing on a moving platform
    if (this.standingPlatform && this.standingPlatform.type === 'moving') {
      const mp = this.movingPlatforms.find((m) => m.id === this.standingPlatform.id);
      if (mp) {
        this._carryPlayerByPlatform(mp.dx, mp.dy);
      }
    }

    // Cooldowns & timers
    if (p.invulnTimer > 0) {
      p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    }
    if (p.dashCooldown > 0) {
      p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    }
    if (this.dashCooldownActive && p.dashCooldown === 0 && p.canDash) {
      this.dashCooldownActive = false;
      this._emit('dash_ready', { grounded: p.grounded, canDash: true });
    }
    if (this.turnaroundCooldown > 0) {
      this.turnaroundCooldown = Math.max(0, this.turnaroundCooldown - dt);
    }

    const diffCfg = this._getDifficultyConfig();

    if (p.grounded) {
      this.coyoteTimer = PLAYER.COYOTE_TIME * diffCfg.coyoteScale;
      p.canDash = true;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (input.jumpPressed) {
      this.jumpBufferTimer = PLAYER.JUMP_BUFFER * diffCfg.jumpBufferScale;
    } else {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }

    if (input.dashPressed) {
      this.dashBufferTimer = PLAYER.DASH_BUFFER * diffCfg.dashBufferScale;
    } else {
      this.dashBufferTimer = Math.max(0, this.dashBufferTimer - dt);
    }

    const moveDir = input.moveDir !== null
      ? input.moveDir
      : (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (moveDir !== 0 && !p.dashing) {
      p.facing = moveDir;
    }

    // Start buffered dash
    if (this.dashBufferTimer > 0 && p.canDash && !p.dashing && p.dashCooldown <= 0) {
      this.dashDir = moveDir !== 0 ? moveDir : p.facing;
      p.facing = this.dashDir;
      p.dashing = true;
      p.canDash = false;
      p.dashTimer = PLAYER.DASH_DURATION;
      p.dashCooldown = PLAYER.DASH_COOLDOWN * diffCfg.dashCooldownScale;
      this.dashCooldownActive = true;
      this.dashBufferTimer = 0;
      p.vx = this.dashDir * PLAYER.DASH_SPEED;
      p.vy = 0;
      p.grounded = false;
      this.coyoteTimer = 0;
      this.jumpCutApplied = false;
      p.squashX = 1.32;
      p.squashY = 0.74;
      this._addShake(3.2);
      this._emit('dash', { dir: this.dashDir });
      this._spawnParticles(p.x + p.w / 2, p.y + p.h / 2, 12, {
        color: this.level.theme.accent || '#82ffd9',
        speedMin: 40,
        speedMax: 160,
        sizeMin: 2,
        sizeMax: 4,
        lifeMin: 0.18,
        lifeMax: 0.36,
        gravity: 40,
        angleMin: this.dashDir > 0 ? Math.PI * 0.65 : -Math.PI * 0.35,
        angleMax: this.dashDir > 0 ? Math.PI * 1.35 : Math.PI * 0.35,
      });
    }

    // Execute buffered jump (works with coyote time)
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      p.vy = -PLAYER.JUMP_SPEED;
      p.grounded = false;
      p.dashing = false;
      p.dashTimer = 0;
      this.standingPlatform = null;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.jumpCutApplied = false;
      p.squashX = 0.78;
      p.squashY = 1.24;
      this._emit('jump', { x: p.x + p.w / 2, y: p.y + p.h });
      this._spawnParticles(p.x + p.w / 2, p.y + p.h, 7, {
        color: '#f2e8d5',
        speedMin: 25,
        speedMax: 90,
        sizeMin: 2,
        sizeMax: 4,
        lifeMin: 0.18,
        lifeMax: 0.35,
        gravity: -15,
        angleMin: Math.PI * 1.05,
        angleMax: Math.PI * 1.95,
      });
    }

    // Movement integration
    if (p.dashing) {
      p.dashTimer -= dt;
      p.vx = this.dashDir * PLAYER.DASH_SPEED;
      p.vy = 0;

      // Record dash afterimage trail
      if (p.trail.length === 0 || p.trail[p.trail.length - 1].alpha < 0.72) {
        p.trail.push({
          x: p.x,
          y: p.y,
          w: p.w,
          h: p.h,
          facing: p.facing,
          alpha: 0.85,
        });
        if (p.trail.length > MAX_TRAIL) {
          p.trail.shift();
        }
      }

      if (p.dashTimer <= 0) {
        p.dashing = false;
        p.dashTimer = 0;
        p.vx = this.dashDir * PLAYER.MOVE_SPEED;
        p.vy = 0;
      }
    } else {
      const baseAccel = p.grounded ? PLAYER.GROUND_ACCEL : PLAYER.AIR_ACCEL;
      const decel = p.grounded ? PLAYER.GROUND_DECEL : PLAYER.AIR_DECEL;
      if (moveDir !== 0) {
        const reversing = p.vx !== 0 && Math.sign(p.vx) !== moveDir;
        const accel = reversing ? baseAccel * (PLAYER.TURN_BOOST || 1.85) : baseAccel;
        if (reversing && p.grounded && Math.abs(p.vx) > 130 && this.turnaroundCooldown <= 0) {
          this.turnaroundCooldown = 0.18;
          this._emit('turnaround', { dir: moveDir, speed: Math.abs(p.vx) });
          this._spawnParticles(p.x + p.w / 2, p.y + p.h, 4, {
            color: '#e8dec8',
            speedMin: 20,
            speedMax: 70,
            sizeMin: 1.5,
            sizeMax: 3.2,
            lifeMin: 0.14,
            lifeMax: 0.28,
            gravity: 20,
            angleMin: moveDir > 0 ? Math.PI * 0.75 : Math.PI * 0.05,
            angleMax: moveDir > 0 ? Math.PI * 1.15 : Math.PI * 0.35,
          });
        }
        const targetVx = moveDir * PLAYER.MOVE_SPEED;
        p.vx = approach(p.vx, targetVx, accel * dt);
      } else {
        p.vx = approach(p.vx, 0, decel * dt);
      }

      // Variable jump height cut when releasing jump early while rising
      if (!input.jump && p.vy < 0 && !this.jumpCutApplied) {
        p.vy *= PLAYER.JUMP_CUT;
        this.jumpCutApplied = true;
      }

      // Apply gravity (snappier when falling, gentle hang-time at jump apex)
      let g = p.vy < 0 ? PLAYER.GRAVITY : PLAYER.FALL_GRAVITY;
      if (!this.jumpCutApplied && input.jump && Math.abs(p.vy) < 75) {
        g *= 0.62;
      }
      p.vy = Math.min(PLAYER.MAX_FALL_SPEED, p.vy + g * dt);
    }

    // Decay trail afterimages
    for (let i = p.trail.length - 1; i >= 0; i--) {
      p.trail[i].alpha -= dt * 3.8;
      if (p.trail[i].alpha <= 0) {
        p.trail.splice(i, 1);
      }
    }

    // Horizontal displacement & solid resolution
    this._moveHorizontal(p.vx * dt);

    // Vertical displacement & landing resolution
    const prevGrounded = p.grounded;
    const prevBottom = p.y + p.h;
    const preLandVy = p.vy;
    this._moveVertical(p.vy * dt, prevBottom, input.down);

    // Landing feel scaled by impact velocity
    if (!prevGrounded && p.grounded) {
      const impact = clamp((preLandVy - 90) / 520, 0.15, 1);
      p.squashX = 1 + 0.14 + 0.2 * impact;
      p.squashY = 1 - 0.11 - 0.18 * impact;
      p.canDash = true;
      this.lastFootstepIndex = 0;
      if (preLandVy > 95) {
        this._emit('land', { impact, vy: preLandVy });
      }
      const dustCount = Math.round(4 + 6 * impact);
      this._spawnParticles(p.x + p.w / 2, p.y + p.h, dustCount, {
        color: '#e8dec8',
        speedMin: 20 + 25 * impact,
        speedMax: 65 + 65 * impact,
        sizeMin: 1.8,
        sizeMax: 3.0 + 1.8 * impact,
        lifeMin: 0.16,
        lifeMax: 0.26 + 0.12 * impact,
        gravity: 30,
        angleMin: Math.PI * 1.1,
        angleMax: Math.PI * 1.9,
      });
    }

    // Trigger crumbling platform when standing on it
    if (this.standingPlatform && this.standingPlatform.type === 'crumble') {
      const cp = this.crumblingPlatforms.find((c) => c.id === this.standingPlatform.id);
      if (cp && cp.state === 'idle') {
        cp.state = 'shaking';
        cp.timer = cp.delay;
        this._emit('crumble', { id: cp.id, phase: 'start' });
      }
    }

    // Run cycle animation & synced footstep audio events
    if (p.grounded && Math.abs(p.vx) > 15) {
      p.runCycle += (Math.abs(p.vx) / PLAYER.MOVE_SPEED) * dt * 13;
      if (Math.abs(p.vx) > 90) {
        const strideIdx = Math.floor(p.runCycle / Math.PI);
        if (strideIdx > this.lastFootstepIndex) {
          this.lastFootstepIndex = strideIdx;
          this._emit('footstep', {
            speed: Math.abs(p.vx) / PLAYER.MOVE_SPEED,
            side: strideIdx % 2 === 0 ? 'left' : 'right',
          });
        }
      } else {
        this.lastFootstepIndex = 0;
      }
    } else if (p.grounded) {
      p.runCycle = 0;
      this.lastFootstepIndex = 0;
    } else {
      this.lastFootstepIndex = 0;
    }

    // Recover squash & stretch smoothly
    const sqRate = 1 - Math.exp(-14 * dt);
    p.squashX += (1 - p.squashX) * sqRate;
    p.squashY += (1 - p.squashY) * sqRate;

    // Entity interactions
    this._checkBouncePads();
    this._checkCheckpoints();
    this._checkLanterns();
    this._checkExit();

    if (this.state === GAME_STATES.PLAYING && !p.dead) {
      this._checkHazards();
    }

    this._updateScarf(dt, 0);
    this._updateCamera(dt);
  }

  _carryPlayerByPlatform(dx, dy) {
    const p = this.player;
    const solids = this.level.solids || [];

    if (dx !== 0) {
      p.x += dx;
      for (const s of solids) {
        if (rectsOverlap(p, s)) {
          if (dx > 0) p.x = s.x - p.w;
          else p.x = s.x + s.w;
        }
      }
      p.x = clamp(p.x, 0, Math.max(0, this.level.width - p.w));
    }

    if (dy !== 0) {
      p.y += dy;
      for (const s of solids) {
        if (rectsOverlap(p, s)) {
          if (dy > 0) p.y = s.y - p.h;
          else p.y = s.y + s.h;
        }
      }
    }
  }

  _moveHorizontal(dx) {
    const p = this.player;
    p.x += dx;

    const solids = this.level.solids || [];
    for (const s of solids) {
      if (rectsOverlap(p, s)) {
        // Horizontal dash ledge nudge: if feet are within 6px of solid top, snap cleanly up
        if (p.dashing) {
          const feetBelowTop = p.y + p.h - s.y;
          if (feetBelowTop > 0 && feetBelowTop <= 6 && s.y - p.h >= 0) {
            const candidate = { x: p.x, y: s.y - p.h, w: p.w, h: p.h };
            const blocked = solids.some((other) => rectsOverlap(candidate, other));
            if (!blocked) {
              p.y = candidate.y;
              continue;
            }
          }
        }
        if (dx > 0) {
          p.x = s.x - p.w;
          p.vx = 0;
        } else if (dx < 0) {
          p.x = s.x + s.w;
          p.vx = 0;
        }
      }
    }

    const maxX = Math.max(0, this.level.width - p.w);
    if (p.x < 0) {
      p.x = 0;
      p.vx = 0;
    } else if (p.x > maxX) {
      p.x = maxX;
      p.vx = 0;
    }
  }

  _moveVertical(dy, prevBottom, dropThrough) {
    const p = this.player;
    p.y += dy;
    p.grounded = false;
    this.standingPlatform = null;

    // 1. Solid blocks (full 4-sided blocking)
    const solids = this.level.solids || [];
    for (const s of solids) {
      if (rectsOverlap(p, s)) {
        if (dy > 0) {
          p.y = s.y - p.h;
          p.vy = 0;
          p.grounded = true;
          this.standingPlatform = { type: 'solid' };
        } else if (dy < 0) {
          // Ceiling corner correction: gently nudge sideways up to 6px around overhang corners
          const hitFromLeft = p.x + p.w - s.x;
          const hitFromRight = s.x + s.w - p.x;
          let nudged = false;
          if (hitFromLeft > 0 && hitFromLeft <= 6 && hitFromRight > 6 && s.x - p.w >= 0) {
            const candidate = { x: s.x - p.w, y: p.y, w: p.w, h: p.h };
            if (!solids.some((other) => rectsOverlap(candidate, other))) {
              p.x = candidate.x;
              nudged = true;
            }
          } else if (hitFromRight > 0 && hitFromRight <= 6 && hitFromLeft > 6 && s.x + s.w + p.w <= this.level.width) {
            const candidate = { x: s.x + s.w, y: p.y, w: p.w, h: p.h };
            if (!solids.some((other) => rectsOverlap(candidate, other))) {
              p.x = candidate.x;
              nudged = true;
            }
          }
          if (!nudged) {
            p.y = s.y + s.h;
            p.vy = 0;
          }
        } else if (prevBottom <= s.y + 4) {
          p.y = s.y - p.h;
          p.vy = 0;
          p.grounded = true;
          this.standingPlatform = { type: 'solid' };
        }
      }
    }

    const nextBottom = p.y + p.h;

    // 2. One-way ledges (pass up through, drop when holding down)
    if (p.vy >= 0 && !dropThrough) {
      const oneWays = this.level.oneWays || [];
      for (const plat of oneWays) {
        if (
          p.x + p.w > plat.x &&
          p.x < plat.x + plat.w &&
          prevBottom <= plat.y + 4 &&
          nextBottom >= plat.y
        ) {
          p.y = plat.y - p.h;
          p.vy = 0;
          p.grounded = true;
          this.standingPlatform = { type: 'oneWay' };
        }
      }
    }

    // 3. Moving platforms (semi-solid top so player rides cleanly without crushing)
    if (p.vy >= 0) {
      for (const mp of this.movingPlatforms) {
        const horizOverlap = p.x + p.w > mp.x && p.x < mp.x + mp.w;
        const tolerance = Math.max(5, Math.abs(mp.dy) + 5);
        if (horizOverlap && prevBottom <= mp.y + tolerance && p.y + p.h >= mp.y) {
          p.y = mp.y - p.h;
          p.vy = 0;
          p.grounded = true;
          this.standingPlatform = { type: 'moving', id: mp.id };
        }
      }
    }

    // 4. Crumbling platforms (active in 'idle' or 'shaking')
    if (p.vy >= 0) {
      for (const cp of this.crumblingPlatforms) {
        if (cp.state === 'gone') continue;
        const horizOverlap = p.x + p.w > cp.x && p.x < cp.x + cp.w;
        if (horizOverlap && prevBottom <= cp.y + 5 && p.y + p.h >= cp.y) {
          p.y = cp.y - p.h;
          p.vy = 0;
          p.grounded = true;
          this.standingPlatform = { type: 'crumble', id: cp.id };
        }
      }
    }
  }

  _updateMovingPlatforms(dt) {
    for (const mp of this.movingPlatforms) {
      const prevX = mp.x;
      const prevY = mp.y;

      if (mp.pauseTimer > 0) {
        mp.pauseTimer = Math.max(0, mp.pauseTimer - dt);
        mp.dx = 0;
        mp.dy = 0;
        continue;
      }

      const spanX = mp.endX - mp.startX;
      const spanY = mp.endY - mp.startY;
      const dist = Math.hypot(spanX, spanY);
      if (dist <= 0.001) {
        mp.dx = 0;
        mp.dy = 0;
        continue;
      }

      const dtT = (mp.speed * dt) / dist;
      mp.t += mp.dir * dtT;
      if (mp.t >= 1) {
        mp.t = 1;
        mp.dir = -1;
        mp.pauseTimer = mp.pause;
      } else if (mp.t <= 0) {
        mp.t = 0;
        mp.dir = 1;
        mp.pauseTimer = mp.pause;
      }

      mp.x = mp.startX + spanX * mp.t;
      mp.y = mp.startY + spanY * mp.t;
      mp.dx = mp.x - prevX;
      mp.dy = mp.y - prevY;
    }
  }

  _updateCrumblingPlatforms(dt) {
    for (const cp of this.crumblingPlatforms) {
      if (cp.state === 'shaking') {
        cp.timer -= dt;
        const intensity = 2.6;
        cp.shakeX = (Math.random() * 2 - 1) * intensity;
        cp.shakeY = (Math.random() * 2 - 1) * (intensity * 0.6);
        if (cp.timer <= 0) {
          cp.state = 'gone';
          cp.timer = cp.respawn;
          cp.shakeX = 0;
          cp.shakeY = 0;
          this._emit('crumble', { id: cp.id, phase: 'collapse' });
          this._spawnParticles(cp.x + cp.w / 2, cp.y + cp.h / 2, 12, {
            color: '#c9b8a3',
            speedMin: 30,
            speedMax: 120,
            sizeMin: 2.5,
            sizeMax: 5.5,
            lifeMin: 0.35,
            lifeMax: 0.7,
            gravity: 340,
          });
        }
      } else if (cp.state === 'gone') {
        cp.timer -= dt;
        if (cp.timer <= 0) {
          cp.state = 'idle';
          cp.timer = 0;
          cp.shakeX = 0;
          cp.shakeY = 0;
        }
      } else {
        cp.shakeX = 0;
        cp.shakeY = 0;
      }
    }
  }

  _updateWisp(w, dt) {
    w.x += w.vx * dt;
    if (w.x >= w.maxX) {
      w.x = w.maxX;
      w.vx = -Math.abs(w.speed);
    } else if (w.x <= w.minX) {
      w.x = w.minX;
      w.vx = Math.abs(w.speed);
    }
    w.phase += dt * w.bobFreq;
    w.y = w.baseY + Math.sin(w.phase) * w.bobAmp;
  }

  _updateWisps(dt) {
    for (const w of this.wisps) {
      this._updateWisp(w, dt);
    }
  }

  _checkBouncePads() {
    const p = this.player;
    for (const b of this.bouncePads) {
      const triggerRect = { x: b.x, y: b.y - 3, w: b.w, h: b.h + 3 };
      if (rectsOverlap(p, triggerRect) && p.vy >= -40) {
        const power = b.power || PLAYER.BOUNCE_SPEED;
        p.y = b.y - p.h;
        p.vy = -power;
        p.grounded = false;
        p.dashing = false;
        p.dashTimer = 0;
        p.canDash = true;
        p.dashCooldown = 0;
        this.dashCooldownActive = false;
        this.coyoteTimer = 0;
        this.jumpCutApplied = true;
        this.standingPlatform = null;
        b.compression = 1;
        p.squashX = 0.68;
        p.squashY = 1.38;
        this.hitstopTimer = 0.03;
        this._addShake(3.8);
        this._emit('bounce', { id: b.id, power });
        this._spawnParticles(b.x + b.w / 2, b.y, 12, {
          color: this.level.theme.accent || '#ffbe63',
          speedMin: 60,
          speedMax: 185,
          sizeMin: 2,
          sizeMax: 4.5,
          lifeMin: 0.25,
          lifeMax: 0.5,
          gravity: 150,
          angleMin: Math.PI * 1.15,
          angleMax: Math.PI * 1.85,
        });
        break;
      }
    }
  }

  _checkCheckpoints() {
    if (!this._getDifficultyConfig().checkpointsEnabled) {
      return;
    }
    const p = this.player;
    for (const cp of this.checkpoints) {
      if (!cp.activated && rectsOverlap(p, cp)) {
        cp.activated = true;
        cp.pulse = 1;
        this.activeCheckpoint = {
          id: cp.id,
          x: cp.x + (cp.w - PLAYER.WIDTH) / 2,
          y: cp.y + cp.h - PLAYER.HEIGHT,
        };
        this._emit('checkpoint', { id: cp.id });
        this._spawnPopup(cp.x + cp.w / 2, cp.y - 8, 'Checkpoint', '#ffe599');
        this._spawnParticles(cp.x + cp.w / 2, cp.y + 12, 18, {
          color: '#ffcb6b',
          speedMin: 40,
          speedMax: 150,
          sizeMin: 2,
          sizeMax: 5,
          lifeMin: 0.35,
          lifeMax: 0.75,
          gravity: -40,
        });
      }
    }
  }

  _checkLanterns() {
    const p = this.player;
    let collectedCount = 0;
    for (const l of this.lanterns) {
      if (l.collected) collectedCount += 1;
    }

    for (let i = 0; i < this.lanterns.length; i++) {
      const l = this.lanterns[i];
      if (!l.collected && circleRectOverlap(l.x, l.y, LANTERN_PICKUP_RADIUS, p)) {
        l.collected = true;
        collectedCount += 1;
        this.lanternCombo += 1;
        this.lanternComboTimer = 2.6;

        // Recharge air dash on lantern pickup!
        p.canDash = true;
        p.dashCooldown = 0;
        this.dashCooldownActive = false;

        const allCollected = collectedCount === this.lanterns.length;
        this._emit('lantern', {
          id: l.id,
          index: i,
          combo: this.lanternCombo,
          collected: collectedCount,
          total: this.lanterns.length,
          allCollected,
        });
        this._spawnPopup(
          l.x,
          l.y - 14,
          allCollected ? 'All Lanterns!' : `+1`,
          allCollected ? '#82ffd9' : '#ffd580'
        );
        this._spawnParticles(l.x, l.y, allCollected ? 22 : 14, {
          color: allCollected ? '#9effdf' : '#ffcf70',
          speedMin: 45,
          speedMax: 165,
          sizeMin: 2,
          sizeMax: 4.5,
          lifeMin: 0.3,
          lifeMax: 0.65,
          gravity: -25,
        });
      }
    }
  }

  _checkHazards() {
    const p = this.player;

    // Falling below world always kills (even if invuln)
    if (p.y > this.level.height + 60) {
      this._killPlayer('pit');
      return;
    }

    if (p.invulnTimer > 0) {
      return;
    }

    const forgiveness = this._getDifficultyConfig().hitboxForgiveness;
    const spikes = this.level.spikes || [];
    for (const sp of spikes) {
      if (rectsOverlap(p, getSpikeHitbox(sp, forgiveness))) {
        if (this.shields > 0) {
          this._consumeShield('spike');
        } else {
          this._killPlayer('spike');
        }
        return;
      }
    }

    const wispScale = clamp(WISP_HITBOX_SCALE / forgiveness, 0.5, 0.96);
    for (const w of this.wisps) {
      if (circleRectOverlap(w.x, w.y, w.r * wispScale, p)) {
        if (this.shields > 0) {
          this._consumeShield('wisp');
        } else {
          this._killPlayer('wisp');
        }
        return;
      }
    }
  }

  _consumeShield(cause) {
    const p = this.player;
    this.shields = Math.max(0, this.shields - 1);
    p.invulnTimer = Math.max(p.invulnTimer, 1.2);
    this.hitstopTimer = 0.06;
    this.flashAlpha = 0.25;
    this._addShake(5.5);
    this._emit('shield_break', { cause, shields: this.shields });
    this._spawnPopup(p.x + p.w / 2, p.y - 10, 'SAVED!', '#82ffd9');
    this._spawnParticles(p.x + p.w / 2, p.y + p.h / 2, 20, {
      color: '#82ffd9',
      speedMin: 60,
      speedMax: 185,
      sizeMin: 2.2,
      sizeMax: 4.8,
      lifeMin: 0.28,
      lifeMax: 0.58,
      gravity: 40,
    });
  }

  _killPlayer(cause) {
    const p = this.player;
    if (p.dead) return;
    p.dead = true;
    p.deathTimer = DEATH_RESPAWN_DELAY;
    p.vx = 0;
    p.vy = 0;
    p.dashing = false;
    p.dashTimer = 0;
    this.deaths += 1;
    this.totalDeaths += 1;
    this.hitstopTimer = 0.06;
    this.flashAlpha = 0.35;
    this._addShake(9.5);
    this._emit('death', { cause, deaths: this.deaths, totalDeaths: this.totalDeaths });
    this._spawnParticles(p.x + p.w / 2, p.y + p.h / 2, 24, {
      color: '#ff9671',
      speedMin: 70,
      speedMax: 240,
      sizeMin: 2.5,
      sizeMax: 5.5,
      lifeMin: 0.3,
      lifeMax: 0.7,
      gravity: 160,
    });
  }

  _checkExit() {
    const p = this.player;
    if (p.dead || !this.exit.active) return;
    if (!rectsOverlap(p, this.exit)) return;

    const key = String(this.levelIndex);
    const lanternsCollected = this.lanterns.filter((l) => l.collected).length;
    const active = this._getActiveRecords();

    const prevBestTime = active.bestTimes[key];
    this.lastClearWasNewBest = prevBestTime === undefined || this.levelTime < prevBestTime;
    if (this.lastClearWasNewBest) {
      active.bestTimes[key] = this.levelTime;
    }

    const prevBestLanterns = active.bestLanterns[key] ?? -1;
    if (lanternsCollected > prevBestLanterns) {
      active.bestLanterns[key] = lanternsCollected;
    }

    this._syncActiveRecords();

    if (this.levelIndex + 1 < this.levels.length) {
      this.saveData.unlockedLevel = Math.max(this.saveData.unlockedLevel, this.levelIndex + 1);
    }

    this._persistSave();
    this.flashAlpha = 0.4;
    this._addShake(5);

    this._spawnParticles(this.exit.x + this.exit.w / 2, this.exit.y + this.exit.h / 2, 32, {
      color: '#ffe8a3',
      speedMin: 60,
      speedMax: 240,
      sizeMin: 2.5,
      sizeMax: 5.5,
      lifeMin: 0.45,
      lifeMax: 1.0,
      gravity: 70,
    });

    const isFinal = this.levelIndex >= this.levels.length - 1;
    if (isFinal) {
      this.state = GAME_STATES.VICTORY;
      this._emit('victory', {
        levelIndex: this.levelIndex,
        levelTime: this.levelTime,
        lanternsCollected,
        lanternsTotal: this.lanterns.length,
        deaths: this.deaths,
        totalDeaths: this.totalDeaths,
      });
    } else {
      this.state = GAME_STATES.LEVEL_CLEAR;
      this._emit('level_clear', {
        levelIndex: this.levelIndex,
        levelTime: this.levelTime,
        lanternsCollected,
        lanternsTotal: this.lanterns.length,
        deaths: this.deaths,
        newBest: this.lastClearWasNewBest,
      });
    }
  }

  _updateScarf(dt, windX) {
    const p = this.player;
    if (!p || !p.scarf || p.scarf.length === 0) return;

    const anchorX = p.x + p.w / 2 - p.facing * 4;
    const anchorY = p.y + 13;
    p.scarf[0].x = anchorX;
    p.scarf[0].y = anchorY;

    const segLen = 5.2;
    const wave = Math.sin(this.time * 8.5) * 18;
    for (let i = 1; i < p.scarf.length; i++) {
      const prev = p.scarf[i - 1];
      const curr = p.scarf[i];
      const targetWind = windX !== 0 ? -windX : -p.facing * 32;
      curr.x += targetWind * dt;
      curr.y += (wave * (i / p.scarf.length) + 12) * dt;

      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const d = Math.hypot(dx, dy);
      if (d > segLen) {
        curr.x = prev.x + (dx / d) * segLen;
        curr.y = prev.y + (dy / d) * segLen;
      }
    }
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy += pt.gravity * dt;
      const damp = Math.pow(pt.drag, dt * 60);
      pt.vx *= damp;
      pt.vy *= damp;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
    }
  }

  _updatePopups(dt) {
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.life -= dt;
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      pop.y += pop.vy * dt;
      pop.vy *= Math.pow(0.94, dt * 60);
    }
  }

  _updateShake(dt) {
    if (this.shakeMag > 0.05) {
      this.camera.shakeX = (Math.random() * 2 - 1) * this.shakeMag;
      this.camera.shakeY = (Math.random() * 2 - 1) * this.shakeMag;
      this.shakeMag = Math.max(0, this.shakeMag - dt * 28);
    } else {
      this.shakeMag = 0;
      this.camera.shakeX = 0;
      this.camera.shakeY = 0;
    }
  }

  _updateCamera(dt) {
    const p = this.player;
    const maxCamX = Math.max(0, this.level.width - WORLD.WIDTH);
    const maxCamY = Math.max(0, this.level.height - WORLD.HEIGHT);
    const targetX = clamp(p.x + p.w / 2 + p.facing * 75 - WORLD.WIDTH / 2, 0, maxCamX);
    const targetY = clamp(p.y + p.h / 2 - WORLD.HEIGHT / 2 - 18, 0, maxCamY);
    const smooth = 1 - Math.exp(-8 * dt);
    this.camera.x += (targetX - this.camera.x) * smooth;
    this.camera.y += (targetY - this.camera.y) * smooth;
  }

  getSnapshot() {
    const key = String(this.levelIndex);
    const cfg = this._getDifficultyConfig();
    const active = this._getActiveRecords();
    const lanternsCollected = this.lanterns.filter((l) => l.collected).length;
    const lanternsTotal = this.lanterns.length;

    return {
      state: this.state,
      time: this.time,
      difficulty: this.difficulty,
      difficultyLabel: cfg.label,
      checkpointsEnabled: cfg.checkpointsEnabled,
      levelIndex: this.levelIndex,
      levelCount: this.levels.length,
      levelName: this.level.name,
      levelSubtitle: this.level.subtitle,
      theme: { ...this.level.theme },
      worldWidth: this.level.width,
      worldHeight: this.level.height,
      parTime: Math.round(this.level.parTime * cfg.parTimeScale * 10) / 10,
      levelTime: this.levelTime,
      deaths: this.deaths,
      totalDeaths: this.totalDeaths,
      lanternsCollected,
      lanternsTotal,
      allLanternsCollected: lanternsTotal > 0 && lanternsCollected === lanternsTotal,
      bestTime: active.bestTimes[key] ?? null,
      bestLanterns: active.bestLanterns[key] ?? 0,
      unlockedLevel: this.saveData.unlockedLevel,
      shields: this.shields,
      camera: { ...this.camera },
      player: {
        ...this.player,
        shields: this.shields,
        trail: this.player.trail.map((t) => ({ ...t })),
        scarf: this.player.scarf.map((n) => ({ ...n })),
      },
      solids: (this.level.solids || []).map((s) => ({ ...s })),
      oneWays: (this.level.oneWays || []).map((o) => ({ ...o })),
      movingPlatforms: this.movingPlatforms.map((m) => ({ ...m })),
      crumblingPlatforms: this.crumblingPlatforms.map((c) => ({ ...c })),
      bouncePads: this.bouncePads.map((b) => ({ ...b })),
      spikes: (this.level.spikes || []).map((sp) => ({ ...sp })),
      wisps: this.wisps.map((w) => ({ ...w })),
      lanterns: this.lanterns.map((l) => ({ ...l })),
      checkpoints: this.checkpoints.map((cp) => ({ ...cp })),
      exit: { ...this.exit },
      particles: this.particles.map((pt) => ({ ...pt })),
      popups: this.popups.map((pop) => ({ ...pop })),
      hitstopTimer: this.hitstopTimer,
      flashAlpha: this.flashAlpha,
      transitionAlpha: this.transitionAlpha,
    };
  }
}
