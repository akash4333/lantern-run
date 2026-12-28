export const GAME_STATES = {
  TITLE: 'TITLE',
  PLAYING: 'PLAYING',
  PAUSED: 'PAUSED',
  LEVEL_CLEAR: 'LEVEL_CLEAR',
  VICTORY: 'VICTORY',
};

export const WORLD = {
  WIDTH: 960,
  HEIGHT: 540,
  TILE: 32,
};

export const PLAYER = {
  WIDTH: 24,
  HEIGHT: 34,
  MOVE_SPEED: 255,
  GROUND_ACCEL: 2200,
  GROUND_DECEL: 2400,
  AIR_ACCEL: 1500,
  AIR_DECEL: 900,
  GRAVITY: 1380,
  FALL_GRAVITY: 1760,
  MAX_FALL_SPEED: 680,
  JUMP_SPEED: 505,
  JUMP_CUT: 0.45,
  COYOTE_TIME: 0.13,
  JUMP_BUFFER: 0.13,
  TURN_BOOST: 1.85,
  DASH_SPEED: 590,
  DASH_DURATION: 0.16,
  DASH_COOLDOWN: 0.32,
  DASH_BUFFER: 0.10,
  BOUNCE_SPEED: 690,
  RESPAWN_INVULN: 0.7,
};

export const FIXED_DT = 1 / 60;
export const MAX_DT = 0.05;
export const STORAGE_KEY = 'lantern_run_save_v1';

export const DEFAULT_DIFFICULTY = 'normal';
export const DIFFICULTY_ORDER = ['easy', 'normal', 'hard'];

export const DIFFICULTIES = {
  easy: {
    id: 'easy',
    label: 'Easy',
    tagline: 'Forgiving timing & calmer hazards',
    coyoteScale: 1.45,
    jumpBufferScale: 1.35,
    dashBufferScale: 1.4,
    dashCooldownScale: 0.78,
    crumbleDelayScale: 1.45,
    crumbleRespawnScale: 0.75,
    enemySpeedScale: 0.72,
    movingSpeedScale: 0.85,
    hitboxForgiveness: 1.35,
    respawnInvulnScale: 1.35,
    checkpointsEnabled: true,
    parTimeScale: 1.25,
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    tagline: 'Balanced twilight platforming',
    coyoteScale: 1,
    jumpBufferScale: 1,
    dashBufferScale: 1,
    dashCooldownScale: 1,
    crumbleDelayScale: 1,
    crumbleRespawnScale: 1,
    enemySpeedScale: 1,
    movingSpeedScale: 1,
    hitboxForgiveness: 1,
    respawnInvulnScale: 1,
    checkpointsEnabled: true,
    parTimeScale: 1,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    tagline: 'Faster hazards, tight timing, no checkpoints',
    coyoteScale: 0.82,
    jumpBufferScale: 0.88,
    dashBufferScale: 0.85,
    dashCooldownScale: 1.15,
    crumbleDelayScale: 0.68,
    crumbleRespawnScale: 1.25,
    enemySpeedScale: 1.35,
    movingSpeedScale: 1.22,
    hitboxForgiveness: 0.72,
    respawnInvulnScale: 0.7,
    checkpointsEnabled: false,
    parTimeScale: 0.9,
  },
};
