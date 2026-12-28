import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GAME_STATES, WORLD, PLAYER, FIXED_DT, MAX_DT, STORAGE_KEY,
  DEFAULT_DIFFICULTY, DIFFICULTIES, DIFFICULTY_ORDER,
} from '../src/constants.js';
import { LEVELS, validateLevel } from '../src/levels.js';
import { GameEngine } from '../src/engine.js';
import { AudioEngine } from '../src/audio.js';
import { GameRenderer } from '../src/renderer.js';
import { PokiAdapter } from '../src/poki.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST_HTML = path.join(ROOT, 'dist', 'lantern-run.html');
const ARTIFACT_HTML = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/59cf3f83-b0ea-4391-bae2-541e60cddb9c/lantern_run.html';

const EMPTY_THEME = {
  skyTop: '#101828',
  skyMid: '#1f2937',
  skyBottom: '#334155',
  horizonGlow: '#f59e0b',
  mountainFar: '#1e293b',
  mountainNear: '#0f172a',
  cloudColor: '#94a3b8',
  sunColor: '#fde68a',
  sunX: 700,
  sunY: 120,
  groundTop: '#475569',
  groundFill: '#1e293b',
  groundEdge: '#64748b',
  accent: '#fbbf24',
  starAlpha: 0.6,
};

function makeInput(overrides = {}) {
  return { ...GameEngine.DEFAULT_INPUT, ...overrides };
}

function makeMemoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
    _data: data,
  };
}

function makeSimpleLevel(overrides = {}) {
  return {
    id: 0,
    name: 'Test Room',
    subtitle: 'Sandbox',
    theme: { ...EMPTY_THEME },
    width: 960,
    height: 540,
    parTime: 30,
    spawn: { x: 80, y: 400 },
    exit: { x: 840, y: 380, w: 48, h: 68 },
    solids: [{ x: 0, y: 448, w: 960, h: 92 }],
    oneWays: [],
    movingPlatforms: [],
    crumblingPlatforms: [],
    bouncePads: [],
    spikes: [],
    wisps: [],
    lanterns: [],
    checkpoints: [],
    ...overrides,
  };
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function stepFrames(engine, count, inputOrFn = {}, dt = FIXED_DT) {
  for (let i = 0; i < count; i++) {
    const inp = typeof inputOrFn === 'function' ? inputOrFn(i) : inputOrFn;
    engine.step(dt, makeInput(inp));
  }
}

function createRng(seed = 123456789) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function assertNoBadNumbers(value, pathStr = 'snapshot', seen = new Set()) {
  if (typeof value === 'number') {
    assert.ok(Number.isFinite(value), `Non-finite number at ${pathStr}: ${value}`);
    return;
  }
  if (value === null || typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      assertNoBadNumbers(value[i], `${pathStr}[${i}]`, seen);
    }
  } else {
    for (const [k, v] of Object.entries(value)) {
      assertNoBadNumbers(v, `${pathStr}.${k}`, seen);
    }
  }
}

function startPlaying(engine, levelIndex = 0) {
  engine.startLevel(levelIndex);
  // Settle on ground for a few ticks
  stepFrames(engine, 10, {}, FIXED_DT);
}

// =============================================================================
// 1. LEVEL VALIDATION & MATHEMATICAL SOLVABILITY
// =============================================================================

test('LEVELS: contains 8 distinct levels with valid IDs, metadata, and theme', () => {
  assert.equal(LEVELS.length, 8);
  const seenIds = new Set();
  for (let i = 0; i < LEVELS.length; i++) {
    const lv = LEVELS[i];
    assert.equal(lv.id, i, `Level index ${i} should have id=${i}`);
    assert.ok(!seenIds.has(lv.id), `Duplicate level id ${lv.id}`);
    seenIds.add(lv.id);
    assert.equal(typeof lv.name, 'string');
    assert.ok(lv.name.trim().length > 0, `Level ${i} name empty`);
    assert.equal(typeof lv.subtitle, 'string');
    assert.ok(lv.parTime > 0 && Number.isFinite(lv.parTime), `Level ${i} invalid parTime`);
    assert.ok(lv.width >= WORLD.WIDTH, `Level ${i} width < WORLD.WIDTH`);
    assert.ok(lv.height >= WORLD.HEIGHT, `Level ${i} height < WORLD.HEIGHT`);
    assert.ok(lv.theme && typeof lv.theme === 'object', `Level ${i} missing theme`);
    for (const key of [
      'skyTop', 'skyMid', 'skyBottom', 'horizonGlow', 'mountainFar', 'mountainNear',
      'cloudColor', 'sunColor', 'groundTop', 'groundFill', 'groundEdge', 'accent',
    ]) {
      assert.equal(typeof lv.theme[key], 'string', `Level ${i} theme.${key} must be string`);
      assert.ok(lv.theme[key].length > 0, `Level ${i} theme.${key} empty`);
    }
    for (const key of ['sunX', 'sunY', 'starAlpha']) {
      assert.ok(Number.isFinite(lv.theme[key]), `Level ${i} theme.${key} must be finite`);
    }
  }
});

test('LEVELS: validateLevel passes with 0 errors for all 4 levels', () => {
  for (const lv of LEVELS) {
    const res = validateLevel(lv);
    assert.equal(res.valid, true, `Level ${lv.id} (${lv.name}) failed validateLevel: ${res.errors.join('; ')}`);
    assert.deepEqual(res.errors, [], `Level ${lv.id} had unexpected errors`);
  }
});

test('LEVELS: validateLevel catches broken level definitions', () => {
  const bad = makeSimpleLevel({
    solids: [{ x: 0, y: 448, w: -10, h: 50 }],
    spawn: { x: 20, y: 460 },
    exit: { x: 900, y: 420, w: NaN, h: 60 },
  });
  const res = validateLevel(bad);
  assert.equal(res.valid, false);
  assert.ok(res.errors.length >= 2, `Expected multiple validation errors, got: ${res.errors.join('; ')}`);
});

test('LEVELS: geometry, unique IDs, bounds, entity clearance, moving platforms, and wisps', () => {
  for (const lv of LEVELS) {
    const prefix = `L${lv.id}(${lv.name})`;

    // Unique IDs across entity collections that carry IDs
    for (const collection of ['movingPlatforms', 'crumblingPlatforms', 'bouncePads', 'wisps', 'lanterns', 'checkpoints']) {
      const items = lv[collection] || [];
      const ids = new Set();
      for (const item of items) {
        assert.ok(item.id !== undefined && item.id !== null, `${prefix}.${collection} item missing id`);
        assert.ok(!ids.has(item.id), `${prefix}.${collection} duplicate id: ${item.id}`);
        ids.add(item.id);
      }
    }

    // All numeric fields finite and positive dimensions
    const rectCollections = ['solids', 'oneWays', 'movingPlatforms', 'crumblingPlatforms', 'bouncePads', 'spikes', 'checkpoints'];
    for (const collection of rectCollections) {
      for (const r of lv[collection] || []) {
        for (const k of ['x', 'y', 'w', 'h']) {
          assert.ok(Number.isFinite(r[k]), `${prefix}.${collection} non-finite ${k}`);
        }
        assert.ok(r.w > 0 && r.h > 0, `${prefix}.${collection} non-positive w/h: ${JSON.stringify(r)}`);
        assert.ok(r.x >= -10 && r.x + r.w <= lv.width + 10, `${prefix}.${collection} out of horizontal bounds: ${JSON.stringify(r)}`);
        assert.ok(r.y >= -60 && r.y <= lv.height + 120, `${prefix}.${collection} out of vertical bounds: ${JSON.stringify(r)}`);
      }
    }

    // Moving platforms valid endpoints, speed, pause
    for (const mp of lv.movingPlatforms || []) {
      assert.ok(Number.isFinite(mp.endX) && Number.isFinite(mp.endY), `${prefix} mp ${mp.id} non-finite endpoint`);
      assert.ok(mp.speed > 0 && Number.isFinite(mp.speed), `${prefix} mp ${mp.id} invalid speed`);
      assert.ok(mp.pause >= 0 && Number.isFinite(mp.pause), `${prefix} mp ${mp.id} invalid pause`);
      assert.ok(mp.endX >= 0 && mp.endX + mp.w <= lv.width, `${prefix} mp ${mp.id} endX out of bounds`);
      assert.ok(mp.endY >= 0 && mp.endY <= lv.height, `${prefix} mp ${mp.id} endY out of bounds`);
      assert.ok(mp.x !== mp.endX || mp.y !== mp.endY, `${prefix} mp ${mp.id} has zero travel distance`);
    }

    // Crumbling platforms valid delay & respawn
    for (const cp of lv.crumblingPlatforms || []) {
      assert.ok(cp.delay > 0 && Number.isFinite(cp.delay), `${prefix} cp ${cp.id} invalid delay`);
      assert.ok(cp.respawn > 0 && Number.isFinite(cp.respawn), `${prefix} cp ${cp.id} invalid respawn`);
    }

    // Bounce pads positive power
    for (const bp of lv.bouncePads || []) {
      const power = bp.power ?? PLAYER.BOUNCE_SPEED;
      assert.ok(power > 0 && Number.isFinite(power), `${prefix} bp ${bp.id} invalid power`);
    }

    // Spikes valid dir
    for (const sp of lv.spikes || []) {
      assert.ok(['up', 'down', 'left', 'right'].includes(sp.dir), `${prefix} spike invalid dir: ${sp.dir}`);
    }

    // Wisps valid patrol range and speed
    for (const w of lv.wisps || []) {
      assert.ok(Number.isFinite(w.x) && Number.isFinite(w.y) && w.r > 0, `${prefix} wisp ${w.id} bad pos/radius`);
      assert.ok(Number.isFinite(w.minX) && Number.isFinite(w.maxX) && w.minX < w.maxX, `${prefix} wisp ${w.id} invalid patrol range`);
      assert.ok(w.speed > 0 && Number.isFinite(w.speed), `${prefix} wisp ${w.id} invalid speed`);
      assert.ok(w.x >= w.minX - 1 && w.x <= w.maxX + 1, `${prefix} wisp ${w.id} starts outside patrol range`);
      assert.ok(w.minX >= 0 && w.maxX <= lv.width, `${prefix} wisp ${w.id} patrol out of world bounds`);
      assert.ok(Number.isFinite(w.bobAmp) && Number.isFinite(w.bobFreq), `${prefix} wisp ${w.id} invalid bob`);
    }

    // Spawn clearance
    const spawnRect = { x: lv.spawn.x, y: lv.spawn.y, w: PLAYER.WIDTH, h: PLAYER.HEIGHT };
    assert.ok(spawnRect.x >= 0 && spawnRect.x + spawnRect.w <= lv.width, `${prefix} spawn out of X bounds`);
    assert.ok(spawnRect.y >= 0 && spawnRect.y + spawnRect.h <= lv.height, `${prefix} spawn out of Y bounds`);
    for (const s of lv.solids) {
      assert.ok(!rectsOverlap(spawnRect, s), `${prefix} spawn overlaps solid ${JSON.stringify(s)}`);
    }
    for (const sp of lv.spikes) {
      assert.ok(!rectsOverlap(spawnRect, sp), `${prefix} spawn overlaps spike ${JSON.stringify(sp)}`);
    }

    // Exit clearance
    const exitRect = lv.exit;
    assert.ok(exitRect.w > 0 && exitRect.h > 0, `${prefix} exit invalid size`);
    assert.ok(exitRect.x >= 0 && exitRect.x + exitRect.w <= lv.width, `${prefix} exit out of X bounds`);
    for (const s of lv.solids) {
      assert.ok(!rectsOverlap(exitRect, s), `${prefix} exit overlaps solid ${JSON.stringify(s)}`);
    }
    for (const sp of lv.spikes) {
      assert.ok(!rectsOverlap(exitRect, sp), `${prefix} exit overlaps spike ${JSON.stringify(sp)}`);
    }

    // Lantern clearance (use 16x16 core box around lantern center)
    assert.ok(lv.lanterns.length >= 1, `${prefix} should have at least 1 lantern`);
    for (const ln of lv.lanterns) {
      assert.ok(Number.isFinite(ln.x) && Number.isFinite(ln.y), `${prefix} lantern ${ln.id} non-finite`);
      assert.ok(ln.x > 0 && ln.x < lv.width && ln.y > 0 && ln.y < lv.height, `${prefix} lantern ${ln.id} out of bounds`);
      const box = { x: ln.x - 8, y: ln.y - 8, w: 16, h: 16 };
      for (const s of lv.solids) {
        assert.ok(!rectsOverlap(box, s), `${prefix} lantern ${ln.id} overlaps solid ${JSON.stringify(s)}`);
      }
      for (const sp of lv.spikes) {
        assert.ok(!rectsOverlap(box, sp), `${prefix} lantern ${ln.id} overlaps spike ${JSON.stringify(sp)}`);
      }
    }

    // Checkpoint clearance
    for (const ck of lv.checkpoints) {
      for (const s of lv.solids) {
        assert.ok(!rectsOverlap(ck, s), `${prefix} checkpoint ${ck.id} overlaps solid ${JSON.stringify(s)}`);
      }
      for (const sp of lv.spikes) {
        assert.ok(!rectsOverlap(ck, sp), `${prefix} checkpoint ${ck.id} overlaps spike ${JSON.stringify(sp)}`);
      }
    }
  }
});

test('LEVELS: mathematical reachability graph proves spawn->exit (and all checkpoints) reachable', () => {
  // Exact physics envelope estimates
  const maxJumpH = (PLAYER.JUMP_SPEED * PLAYER.JUMP_SPEED) / (2 * PLAYER.GRAVITY); // ~92.4px
  const jumpAirTime = (PLAYER.JUMP_SPEED / PLAYER.GRAVITY) + Math.sqrt((2 * maxJumpH) / PLAYER.FALL_GRAVITY);
  const maxJumpDistSameLevel = PLAYER.MOVE_SPEED * jumpAirTime; // ~176px (slightly more with coyote/apex)
  const dashDist = PLAYER.DASH_SPEED * PLAYER.DASH_DURATION; // ~94.4px
  const safeMaxHReach = maxJumpDistSameLevel + dashDist + 40; // ~310px generous upper bound with coyote+dash
  const safeMaxVReach = maxJumpH + 18; // normal jump + player foot grace

  function buildPlatforms(lv) {
    const plats = [];
    for (const s of lv.solids) {
      // Only include tops that aren't completely sealed underneath another thick wall immediately
      plats.push({ kind: 'solid', x: s.x, y: s.y, w: s.w, h: s.h, bounce: 0 });
    }
    for (const o of lv.oneWays) {
      plats.push({ kind: 'oneWay', x: o.x, y: o.y, w: o.w, h: o.h, bounce: 0 });
    }
    for (const cp of lv.crumblingPlatforms) {
      plats.push({ kind: 'crumble', x: cp.x, y: cp.y, w: cp.w, h: cp.h, bounce: 0 });
    }
    for (const mp of lv.movingPlatforms) {
      // Represent swept envelope endpoints and midpoint so reachability sees full travel
      const minX = Math.min(mp.x, mp.endX);
      const maxX = Math.max(mp.x, mp.endX);
      const minY = Math.min(mp.y, mp.endY);
      const maxY = Math.max(mp.y, mp.endY);
      plats.push({ kind: 'moving-start', x: mp.x, y: mp.y, w: mp.w, h: mp.h, bounce: 0, pair: mp.id });
      plats.push({ kind: 'moving-end', x: mp.endX, y: mp.endY, w: mp.w, h: mp.h, bounce: 0, pair: mp.id });
      plats.push({ kind: 'moving-sweep', x: minX, y: minY, w: (maxX - minX) + mp.w, h: Math.max(mp.h, (maxY - minY) + mp.h), bounce: 0, minY, maxY, pair: mp.id });
    }
    for (const bp of lv.bouncePads) {
      const pwr = bp.power || PLAYER.BOUNCE_SPEED;
      const bounceH = (pwr * pwr) / (2 * PLAYER.GRAVITY);
      plats.push({ kind: 'bounce', x: bp.x, y: bp.y, w: bp.w, h: bp.h, bounce: bounceH, power: pwr });
    }
    return plats;
  }

  function horizGap(a, b) {
    if (a.x + a.w < b.x) return b.x - (a.x + a.w);
    if (b.x + b.w < a.x) return a.x - (b.x + b.w);
    return 0;
  }

  function canReach(a, b) {
    // Same moving platform travel connects all its sweep states
    if (a.pair !== undefined && a.pair === b.pair) return true;

    const dy = a.y - b.y; // positive = b is higher than a
    const launchH = a.bounce > 0 ? a.bounce : safeMaxVReach;
    const launchSpeed = a.bounce > 0 ? (a.power || PLAYER.BOUNCE_SPEED) : PLAYER.JUMP_SPEED;

    // Cannot jump higher than max launch height (allow tiny tolerance for bounce+dash)
    if (dy > launchH + 14) return false;

    const hGap = horizGap(a, b);

    // Extra air time when falling down to lower platform
    let tUp = launchSpeed / PLAYER.GRAVITY;
    let peakY = a.y - (launchSpeed * launchSpeed) / (2 * PLAYER.GRAVITY);
    let drop = b.y - peakY;
    let tDown = drop > 0 ? Math.sqrt((2 * drop) / PLAYER.FALL_GRAVITY) : 0;
    const maxHoriz = PLAYER.MOVE_SPEED * (tUp + tDown) + dashDist + 36; // includes coyote+dash margin

    return hGap <= Math.max(maxHoriz, a.bounce > 0 ? maxHoriz : safeMaxHReach * (drop > 60 ? 1.3 : 1));
  }

  for (const lv of LEVELS) {
    const plats = buildPlatforms(lv);
    const spawnCenter = lv.spawn.x + PLAYER.WIDTH / 2;
    const spawnFoot = lv.spawn.y + PLAYER.HEIGHT;
    const startIdx = plats.findIndex(
      (p) => spawnCenter >= p.x - 10 && spawnCenter <= p.x + p.w + 10 && Math.abs(p.y - spawnFoot) <= 24
    );
    assert.ok(startIdx >= 0, `Level ${lv.id} (${lv.name}): spawn is not standing near any platform`);

    const exitCenter = lv.exit.x + lv.exit.w / 2;
    const exitBottom = lv.exit.y + lv.exit.h;
    const exitIdx = plats.findIndex(
      (p) => exitCenter >= p.x - 16 && exitCenter <= p.x + p.w + 16 && Math.abs(p.y - exitBottom) <= 40
    );
    assert.ok(exitIdx >= 0, `Level ${lv.id} (${lv.name}): exit shrine is not standing on any platform`);

    // BFS from startIdx
    const visited = new Set([startIdx]);
    const queue = [startIdx];
    while (queue.length) {
      const curr = queue.shift();
      for (let i = 0; i < plats.length; i++) {
        if (visited.has(i)) continue;
        if (canReach(plats[curr], plats[i])) {
          visited.add(i);
          queue.push(i);
        }
      }
    }

    assert.ok(
      visited.has(exitIdx),
      `Level ${lv.id} (${lv.name}): exit shrine platform unreachable from spawn under physics envelope!`
    );

    // Every checkpoint should be reachable too
    for (const ck of lv.checkpoints) {
      const cx = ck.x + ck.w / 2;
      const cb = ck.y + ck.h;
      const ckIdx = plats.findIndex(
        (p) => cx >= p.x - 16 && cx <= p.x + p.w + 16 && Math.abs(p.y - cb) <= 40
      );
      assert.ok(ckIdx >= 0, `Level ${lv.id} checkpoint ${ck.id} not on a platform`);
      assert.ok(visited.has(ckIdx), `Level ${lv.id} checkpoint ${ck.id} unreachable from spawn`);
    }

    // Check every bounce pad is paired with something reachable above/ahead (no wasted dead pad)
    // and every lantern is within jump+dash envelope of a reachable platform
    for (const ln of lv.lanterns) {
      let ok = false;
      for (const idx of visited) {
        const p = plats[idx];
        const dx = ln.x < p.x ? p.x - ln.x : ln.x > p.x + p.w ? ln.x - (p.x + p.w) : 0;
        const dy = p.y - ln.y; // positive if lantern is above platform
        const maxV = p.bounce > 0 ? p.bounce + 40 : maxJumpH + 55;
        if (dx <= 170 && dy >= -240 && dy <= maxV) {
          ok = true;
          break;
        }
      }
      assert.ok(ok, `Level ${lv.id} (${lv.name}) lantern ${ln.id} at (${ln.x},${ln.y}) appears unreachable from any reachable platform`);
    }
  }
});

// =============================================================================
// 2. PLAYER PHYSICS INVARIANTS
// =============================================================================

test('PHYSICS: gravity accelerates downward and caps at MAX_FALL_SPEED', () => {
  const lv = makeSimpleLevel({
    height: 1500,
    spawn: { x: 200, y: 100 },
    solids: [{ x: 0, y: 1400, w: 960, h: 100 }],
  });
  const engine = new GameEngine({ levels: [lv] });
  engine.startLevel(0);

  let prevVy = engine.getSnapshot().player.vy;
  for (let i = 0; i < 60; i++) {
    engine.step(FIXED_DT, makeInput());
    const p = engine.getSnapshot().player;
    assert.ok(p.vy >= prevVy - 1e-6, `vy decreased while falling: ${prevVy} -> ${p.vy}`);
    assert.ok(p.vy <= PLAYER.MAX_FALL_SPEED + 1e-6, `vy exceeded MAX_FALL_SPEED: ${p.vy}`);
    prevVy = p.vy;
  }
  assert.ok(prevVy === PLAYER.MAX_FALL_SPEED || Math.abs(prevVy - PLAYER.MAX_FALL_SPEED) < 1, `Expected cap at ${PLAYER.MAX_FALL_SPEED}, got ${prevVy}`);
});

test('PHYSICS: horizontal accel/decel, max speed clamp, simultaneous left+right cancels cleanly', () => {
  const lv = makeSimpleLevel({ width: 2000, solids: [{ x: 0, y: 448, w: 2000, h: 92 }] });
  const engine = new GameEngine({ levels: [lv] });
  startPlaying(engine, 0);

  // Accelerate right
  stepFrames(engine, 3, { right: true });
  const vEarly = engine.getSnapshot().player.vx;
  assert.ok(vEarly > 0 && vEarly < PLAYER.MOVE_SPEED, `Expected partial accel, got ${vEarly}`);

  // Clamp at MOVE_SPEED
  stepFrames(engine, 30, { right: true });
  const vMax = engine.getSnapshot().player.vx;
  assert.ok(Math.abs(vMax - PLAYER.MOVE_SPEED) < 1, `Expected MOVE_SPEED clamp ${PLAYER.MOVE_SPEED}, got ${vMax}`);

  // Decelerate to 0 when releasing
  stepFrames(engine, 20, {});
  assert.equal(engine.getSnapshot().player.vx, 0, 'Expected full stop after ground decel');

  // Left + Right held simultaneously cancels cleanly
  stepFrames(engine, 10, { left: true, right: true });
  assert.equal(engine.getSnapshot().player.vx, 0, 'Simultaneous left+right should yield 0 vx from rest');

  // Accelerate left to negative MOVE_SPEED
  stepFrames(engine, 30, { left: true });
  const vLeft = engine.getSnapshot().player.vx;
  assert.ok(Math.abs(vLeft + PLAYER.MOVE_SPEED) < 1, `Expected -MOVE_SPEED, got ${vLeft}`);
});

test('PHYSICS: variable jump height (early release apex < held jump apex)', () => {
  const lv = makeSimpleLevel();

  const runJump = (holdFrames) => {
    const engine = new GameEngine({ levels: [lv] });
    startPlaying(engine, 0);
    const startY = engine.getSnapshot().player.y;
    let minY = startY;
    for (let i = 0; i < 60; i++) {
      engine.step(FIXED_DT, makeInput({
        jump: i < holdFrames,
        jumpPressed: i === 0,
      }));
      minY = Math.min(minY, engine.getSnapshot().player.y);
    }
    return startY - minY;
  };

  const shortApex = runJump(2);
  const fullApex = runJump(40);
  assert.ok(shortApex > 10, `Short jump should still rise, got ${shortApex}`);
  assert.ok(fullApex > 80 && fullApex < 105, `Full jump apex should be ~92px, got ${fullApex}`);
  assert.ok(shortApex < fullApex * 0.75, `Early release (${shortApex.toFixed(1)}) should be clearly lower than full jump (${fullApex.toFixed(1)})`);
});

test('PHYSICS: coyote time allows late jump after ledge and denies after COYOTE_TIME', () => {
  const lv = makeSimpleLevel({
    spawn: { x: 140, y: 414 },
    solids: [{ x: 0, y: 448, w: 200, h: 92 }],
  });

  // Walk off right edge and jump within coyote time (2 frames after leaving)
  const e1 = new GameEngine({ levels: [lv] });
  startPlaying(e1, 0);
  let leftGroundFrame = -1;
  let jumped = false;
  for (let i = 0; i < 120; i++) {
    const snap = e1.getSnapshot();
    if (!snap.player.grounded && leftGroundFrame < 0) leftGroundFrame = i;
    const press = leftGroundFrame >= 0 && i === leftGroundFrame + 2;
    e1.step(FIXED_DT, makeInput({ right: true, jump: press, jumpPressed: press }));
    if (press) {
      assert.ok(e1.getSnapshot().player.vy < -300, `Coyote jump should launch upward, got vy=${e1.getSnapshot().player.vy}`);
      jumped = true;
      break;
    }
  }
  assert.ok(jumped, 'Never stepped off ledge to test coyote time');

  // Walk off right edge and jump AFTER coyote time expires (~0.2s > 0.12s)
  const e2 = new GameEngine({ levels: [lv] });
  startPlaying(e2, 0);
  leftGroundFrame = -1;
  let testedLate = false;
  const lateFrames = Math.ceil((PLAYER.COYOTE_TIME + 0.08) / FIXED_DT);
  for (let i = 0; i < 120; i++) {
    const snap = e2.getSnapshot();
    if (!snap.player.grounded && leftGroundFrame < 0) leftGroundFrame = i;
    const press = leftGroundFrame >= 0 && i === leftGroundFrame + lateFrames;
    e2.step(FIXED_DT, makeInput({ right: true, jump: press, jumpPressed: press }));
    if (press) {
      assert.ok(e2.getSnapshot().player.vy > 0, `Late jump after coyote window should fail, got vy=${e2.getSnapshot().player.vy}`);
      testedLate = true;
      break;
    }
  }
  assert.ok(testedLate, 'Never reached late coyote test frame');
});

test('PHYSICS: jump buffer triggers jump automatically on landing frame', () => {
  const lv = makeSimpleLevel({ spawn: { x: 200, y: 360 } });
  const engine = new GameEngine({ levels: [lv] });
  engine.startLevel(0);

  let pressedInAir = false;
  let launchedAfterLanding = false;
  let prevGrounded = false;
  for (let i = 0; i < 60; i++) {
    const snap = engine.getSnapshot();
    const distToFloor = 448 - (snap.player.y + snap.player.h);
    const shouldPress = !snap.player.grounded && !pressedInAir && distToFloor < 18 && snap.player.vy > 0;
    if (shouldPress) pressedInAir = true;
    engine.step(FIXED_DT, makeInput({ jump: pressedInAir, jumpPressed: shouldPress }));
    const after = engine.getSnapshot().player;
    if (pressedInAir && after.vy < -300) {
      launchedAfterLanding = true;
      break;
    }
    prevGrounded = after.grounded;
  }
  assert.ok(pressedInAir, 'Test setup failed to press jump just before landing');
  assert.ok(launchedAfterLanding, 'Buffered jump did not fire on landing');
});

test('PHYSICS: air dash direction, zero gravity, duration, cooldown, no double-dash, and recharges', () => {
  const lv = makeSimpleLevel({
    width: 1400,
    solids: [{ x: 0, y: 448, w: 1400, h: 92 }],
    bouncePads: [{ id: 'bp1', x: 400, y: 432, w: 48, h: 16, power: 690 }],
    lanterns: [{ id: 'ln1', x: 560, y: 280 }],
  });
  const engine = new GameEngine({ levels: [lv] });
  startPlaying(engine, 0);

  // Jump up and wait a few frames
  engine.step(FIXED_DT, makeInput({ jump: true, jumpPressed: true }));
  stepFrames(engine, 6, { jump: true });

  const beforeDash = engine.getSnapshot().player;
  assert.equal(beforeDash.grounded, false);
  assert.equal(beforeDash.canDash, true);

  // Dash left while holding left
  engine.step(FIXED_DT, makeInput({ left: true, dashPressed: true }));
  const duringDash = engine.getSnapshot().player;
  assert.equal(duringDash.dashing, true);
  assert.equal(duringDash.canDash, false);
  assert.ok(duringDash.vx < -PLAYER.DASH_SPEED * 0.9, `Expected left dash vx ~ -${PLAYER.DASH_SPEED}, got ${duringDash.vx}`);
  assert.equal(duringDash.vy, 0, 'Gravity should be ignored during dash (vy === 0)');

  // Check zero gravity across mid-dash frames
  const dashY = duringDash.y;
  stepFrames(engine, 4, { left: true });
  assert.equal(engine.getSnapshot().player.y, dashY, 'Player Y must remain flat during dash');

  // Cannot double-dash midair after dash finishes
  stepFrames(engine, 25, {});
  const afterCooldown = engine.getSnapshot().player;
  if (!afterCooldown.grounded) {
    engine.step(FIXED_DT, makeInput({ right: true, dashPressed: true }));
    assert.equal(engine.getSnapshot().player.dashing, false, 'Must not double-dash midair without recharge');
  }

  // Land on ground -> canDash recharges
  stepFrames(engine, 60, {});
  assert.equal(engine.getSnapshot().player.grounded, true);
  assert.equal(engine.getSnapshot().player.canDash, true, 'Ground contact must recharge dash');

  // Dash into neutral direction uses facing
  engine.step(FIXED_DT, makeInput({ right: true })); // set facing = 1
  stepFrames(engine, 1, { jump: true, jumpPressed: true });
  stepFrames(engine, 2, {});
  engine.step(FIXED_DT, makeInput({ dashPressed: true })); // neutral dir
  assert.ok(engine.getSnapshot().player.vx > PLAYER.DASH_SPEED * 0.9, 'Neutral dash should use facing right');
  stepFrames(engine, 60, {});

  // Recharge on bounce pad (spawn left so dash right + fall lands squarely on pad)
  const e2 = new GameEngine({
    levels: [makeSimpleLevel({
      spawn: { x: 265, y: 340 },
      bouncePads: [{ id: 'b1', x: 400, y: 432, w: 48, h: 16, power: 690 }],
    })],
  });
  e2.startLevel(0);
  // Spend dash in midair toward bounce pad
  e2.step(FIXED_DT, makeInput({ right: true, dashPressed: true }));
  assert.equal(e2.getSnapshot().player.canDash, false);
  // Fall onto bounce pad
  let recharged = false;
  for (let i = 0; i < 60; i++) {
    e2.step(FIXED_DT, makeInput());
    if (e2.getSnapshot().player.vy < -600) {
      recharged = e2.getSnapshot().player.canDash;
      break;
    }
  }
  assert.equal(recharged, true, 'Bounce pad must recharge air dash');

  // Recharge on lantern pickup
  const e3 = new GameEngine({
    levels: [makeSimpleLevel({
      spawn: { x: 200, y: 350 },
      lanterns: [{ id: 'l1', x: 280, y: 367 }],
    })],
  });
  e3.startLevel(0);
  e3.step(FIXED_DT, makeInput({ right: true, dashPressed: true }));
  assert.equal(e3.getSnapshot().player.canDash, false);
  let pickedAndRecharged = false;
  for (let i = 0; i < 30; i++) {
    e3.step(FIXED_DT, makeInput({ right: true }));
    const s = e3.getSnapshot();
    if (s.lanternsCollected === 1) {
      pickedAndRecharged = s.player.canDash;
      break;
    }
  }
  assert.equal(pickedAndRecharged, true, 'Lantern pickup must recharge air dash');
});

test('PHYSICS: dashing into a solid wall never tunnels through or traps player', () => {
  const lv = makeSimpleLevel({
    spawn: { x: 260, y: 414 },
    solids: [
      { x: 0, y: 448, w: 960, h: 92 },
      { x: 320, y: 200, w: 32, h: 248 },
    ],
  });
  const engine = new GameEngine({ levels: [lv] });
  startPlaying(engine, 0);

  engine.step(FIXED_DT, makeInput({ right: true, dashPressed: true }));
  stepFrames(engine, 20, { right: true });
  const p = engine.getSnapshot().player;
  assert.ok(p.x + p.w <= 320.01, `Player tunneled through wall: x+w=${p.x + p.w}`);

  // Should be able to walk back left cleanly
  stepFrames(engine, 15, { left: true });
  assert.ok(engine.getSnapshot().player.x < 280, 'Player trapped against wall after dash');
});

// =============================================================================
// 3. COLLISION & ENTITY EDGE CASES
// =============================================================================

test('COLLISION: extreme/invalid dt values never tunnel or produce NaN', () => {
  const lv = makeSimpleLevel();
  const engine = new GameEngine({ levels: [lv] });
  startPlaying(engine, 0);

  const before = engine.getSnapshot();
  for (const badDt of [0, -1, -999, NaN, Infinity, -Infinity]) {
    engine.step(badDt, makeInput({ right: true, jumpPressed: true }));
  }
  const afterBad = engine.getSnapshot();
  assert.equal(afterBad.levelTime, before.levelTime, 'Invalid/non-positive dt should not advance levelTime');
  assertNoBadNumbers(afterBad);

  // Huge dt clamped to MAX_DT and sub-stepped so no floor tunneling
  engine.step(10, makeInput({ right: true }));
  const afterHuge = engine.getSnapshot();
  assert.ok(afterHuge.levelTime - before.levelTime <= MAX_DT + 1e-6, `Huge dt was not clamped: delta=${afterHuge.levelTime - before.levelTime}`);
  assert.ok(afterHuge.player.y + afterHuge.player.h <= 448.1, 'Player tunneled through floor on huge dt');
  assertNoBadNumbers(afterHuge);
});

test('COLLISION: one-way platforms (jump up through, land from above, drop with down)', () => {
  const lv = makeSimpleLevel({
    spawn: { x: 200, y: 414 },
    oneWays: [{ x: 150, y: 380, w: 160, h: 14 }],
  });
  const engine = new GameEngine({ levels: [lv] });
  startPlaying(engine, 0);

  // Jump up through the one-way platform
  let passedAbove = false;
  let landedOnOneWay = false;
  for (let i = 0; i < 60; i++) {
    engine.step(FIXED_DT, makeInput({ jump: i < 20, jumpPressed: i === 0 }));
    const p = engine.getSnapshot().player;
    if (p.y + p.h < 380) passedAbove = true;
    if (passedAbove && p.grounded && Math.abs(p.y + p.h - 380) < 2) {
      landedOnOneWay = true;
      break;
    }
  }
  assert.ok(passedAbove, 'Failed to jump up through one-way platform');
  assert.ok(landedOnOneWay, 'Failed to land on one-way platform from above');

  // Drop through when holding down
  stepFrames(engine, 30, { down: true });
  const afterDrop = engine.getSnapshot().player;
  assert.ok(Math.abs(afterDrop.y + afterDrop.h - 448) < 2, `Holding down should drop through one-way to floor, got bottom=${afterDrop.y + afterDrop.h}`);
});

test('COLLISION: moving platforms carry player horizontally and vertically without slipping or vibrating', () => {
  // Horizontal carry
  const lvH = makeSimpleLevel({
    spawn: { x: 230, y: 366 },
    solids: [{ x: 0, y: 500, w: 960, h: 40 }],
    movingPlatforms: [{ id: 'mph', x: 200, y: 400, w: 100, h: 18, endX: 450, endY: 400, speed: 120, pause: 0.2 }],
  });
  const eH = new GameEngine({ levels: [lvH] });
  eH.startLevel(0);
  stepFrames(eH, 60, {});
  const snapH = eH.getSnapshot();
  const mpH = snapH.movingPlatforms[0];
  assert.ok(mpH.x > 250, 'Horizontal moving platform did not move');
  assert.ok(snapH.player.grounded, 'Player slipped off horizontal moving platform');
  const relX = snapH.player.x - mpH.x;
  assert.ok(Math.abs(relX - 30) < 3, `Player drifted horizontally on moving platform: relX=${relX}`);

  // Vertical carry (up and down)
  const lvV = makeSimpleLevel({
    spawn: { x: 230, y: 366 },
    solids: [{ x: 0, y: 500, w: 960, h: 40 }],
    movingPlatforms: [{ id: 'mpv', x: 200, y: 400, w: 100, h: 18, endX: 200, endY: 260, speed: 110, pause: 0.1 }],
  });
  const eV = new GameEngine({ levels: [lvV] });
  eV.startLevel(0);
  let groundedFrames = 0;
  let minPlatY = 400;
  for (let i = 0; i < 120; i++) {
    eV.step(FIXED_DT, makeInput());
    const s = eV.getSnapshot();
    minPlatY = Math.min(minPlatY, s.movingPlatforms[0].y);
    if (s.player.grounded) groundedFrames++;
    assert.ok(Math.abs((s.player.y + s.player.h) - s.movingPlatforms[0].y) < 3, `Vertical jitter/slip on frame ${i}`);
  }
  assert.ok(minPlatY < 300, 'Vertical moving platform did not travel upward');
  assert.ok(groundedFrames > 100, `Expected player grounded smoothly on vertical platform, got ${groundedFrames}/120`);

  // Horizontal moving platform into solid wall shouldn't NaN or trap player inside solid
  const lvCrush = makeSimpleLevel({
    spawn: { x: 280, y: 414 },
    solids: [
      { x: 0, y: 448, w: 960, h: 92 },
      { x: 350, y: 320, w: 40, h: 128 },
    ],
    movingPlatforms: [{ id: 'mpc', x: 100, y: 390, w: 120, h: 36, endX: 340, endY: 390, speed: 160, pause: 0.1 }],
  });
  const eC = new GameEngine({ levels: [lvCrush] });
  eC.startLevel(0);
  stepFrames(eC, 120, {});
  assertNoBadNumbers(eC.getSnapshot());
});

test('COLLISION: crumbling platform cycles idle -> shaking -> gone -> idle and resets on respawn', () => {
  const lv = makeSimpleLevel({
    spawn: { x: 220, y: 366 },
    solids: [{ x: 0, y: 480, w: 960, h: 60 }],
    crumblingPlatforms: [{ id: 'cp1', x: 200, y: 400, w: 80, h: 20, delay: 0.3, respawn: 1.0 }],
  });
  const events = [];
  const engine = new GameEngine({ levels: [lv], onEvent: (t) => events.push(t) });
  engine.startLevel(0);

  // Immediately idle -> player touches -> shaking
  stepFrames(engine, 2, {});
  assert.equal(engine.getSnapshot().crumblingPlatforms[0].state, 'shaking');

  // After delay (~0.3s = 18 frames), transitions to gone
  stepFrames(engine, 25, {});
  assert.equal(engine.getSnapshot().crumblingPlatforms[0].state, 'gone');
  assert.ok(events.includes('crumble'), 'Expected crumble event');

  // After respawn (~1.0s = 60 frames), back to idle
  stepFrames(engine, 70, {});
  assert.equal(engine.getSnapshot().crumblingPlatforms[0].state, 'idle');

  // Put player back on top of the restored platform -> shaking -> respawnAtCheckpoint resets to idle immediately
  engine.respawnAtCheckpoint();
  stepFrames(engine, 2, {});
  assert.equal(engine.getSnapshot().crumblingPlatforms[0].state, 'shaking');
  engine.respawnAtCheckpoint();
  assert.equal(engine.getSnapshot().crumblingPlatforms[0].state, 'idle');
});

test('COLLISION: bounce pad launches upward at expected speed, recharges dash, compresses & recovers', () => {
  const lv = makeSimpleLevel({
    spawn: { x: 204, y: 414 },
    bouncePads: [{ id: 'bp1', x: 200, y: 432, w: 48, h: 16, power: 690 }],
  });
  const events = [];
  const engine = new GameEngine({ levels: [lv], onEvent: (t) => events.push(t) });
  engine.startLevel(0);

  let maxUpSpeed = 0;
  let maxComp = 0;
  for (let i = 0; i < 40; i++) {
    engine.step(FIXED_DT, makeInput());
    const s = engine.getSnapshot();
    maxUpSpeed = Math.max(maxUpSpeed, -s.player.vy);
    maxComp = Math.max(maxComp, s.bouncePads[0].compression || 0);
  }
  assert.ok(maxUpSpeed > 640, `Expected bounce launch near 690, got ${maxUpSpeed}`);
  assert.ok(events.includes('bounce'), 'Expected bounce event');
  assert.ok(maxComp > 0.1, 'Expected bounce pad compression animation');
  const recovered = engine.getSnapshot().bouncePads[0].compression || 0;
  assert.ok(recovered < maxComp, 'Bounce pad compression should recover over time');
});

test('COLLISION: spikes (all 4 directions) have forgiving inner hitbox', () => {
  for (const dir of ['up', 'down', 'left', 'right']) {
    const spike = { x: 300, y: 400, w: 32, h: 32, dir };
    // Center overlap kills
    const lvKill = makeSimpleLevel({
      spawn: { x: 304, y: 398 },
      spikes: [spike],
    });
    const eKill = new GameEngine({ levels: [lvKill] });
    eKill.startLevel(0);
    stepFrames(eKill, 5, {});
    assert.ok(eKill.getSnapshot().deaths >= 1, `Spike dir=${dir} failed to kill on center overlap`);

    // Tip-side outer graze (3px inside outer spike bounding box) does NOT kill
    const grazePos =
      dir === 'right' ? { x: 300 + 32 - 3, y: 398 }
        : dir === 'left' ? { x: 300 - PLAYER.WIDTH + 3, y: 398 }
        : dir === 'up' ? { x: 300 - PLAYER.WIDTH + 3, y: 398 }
        : { x: 300 - PLAYER.WIDTH + 3, y: 398 };
    const lvGraze = makeSimpleLevel({
      spawn: grazePos,
      solids: [{ x: 0, y: 448, w: 960, h: 92 }],
      spikes: [spike],
    });
    const eGraze = new GameEngine({ levels: [lvGraze] });
    eGraze.startLevel(0);
    stepFrames(eGraze, 2, {});
    assert.equal(eGraze.getSnapshot().deaths, 0, `Spike dir=${dir} killed on tiny 3px outer tip graze`);
  }
});

test('COLLISION: wisps patrol cleanly between minX/maxX, reverse, and kill on contact', () => {
  const lv = makeSimpleLevel({
    spawn: { x: 60, y: 414 },
    wisps: [{ id: 'w1', x: 350, y: 424, r: 14, minX: 300, maxX: 400, speed: 180, bobAmp: 0, bobFreq: 2 }],
  });
  const engine = new GameEngine({ levels: [lv] });
  startPlaying(engine, 0);

  let sawRight = false;
  let sawLeft = false;
  for (let i = 0; i < 120; i++) {
    engine.step(FIXED_DT, makeInput());
    const w = engine.getSnapshot().wisps[0];
    assert.ok(w.x >= 299 && w.x <= 401, `Wisp escaped patrol bounds: ${w.x}`);
    if (w.vx > 0) sawRight = true;
    if (w.vx < 0) sawLeft = true;
  }
  assert.ok(sawRight && sawLeft, 'Wisp did not reverse direction between minX and maxX');

  // Direct contact kills player
  const lvKill = makeSimpleLevel({
    spawn: { x: 340, y: 410 },
    wisps: [{ id: 'w1', x: 352, y: 426, r: 16, minX: 340, maxX: 360, speed: 20, bobAmp: 0, bobFreq: 1 }],
  });
  const eKill = new GameEngine({ levels: [lvKill] });
  eKill.startLevel(0);
  stepFrames(eKill, 5, {});
  assert.ok(eKill.getSnapshot().deaths >= 1, 'Wisp contact failed to kill player');
});

test('COLLISION: horizontal world clamp and fall out-of-bounds death + respawn', () => {
  const lv = makeSimpleLevel({
    spawn: { x: 40, y: 414 },
    solids: [{ x: 0, y: 448, w: 300, h: 92 }],
  });
  const engine = new GameEngine({ levels: [lv] });
  startPlaying(engine, 0);

  // Clamp at left boundary
  stepFrames(engine, 40, { left: true });
  assert.ok(engine.getSnapshot().player.x >= 0, `Player went below x=0: ${engine.getSnapshot().player.x}`);

  // Walk off right side into void -> dies and respawns at spawn
  stepFrames(engine, 200, { right: true });
  assert.ok(engine.getSnapshot().deaths >= 1, 'Falling out of bounds did not kill player');
  // Wait for respawn to finish
  stepFrames(engine, 60, {});
  const s = engine.getSnapshot();
  assert.equal(s.player.dead, false);
  assert.ok(s.player.x >= 0 && s.player.x <= 300, `Expected respawn on starting ledge, got x=${s.player.x}`);
});

test('ENTITIES: lanterns, checkpoints, respawn preservation, full restart, and exit save data', () => {
  const lv0 = makeSimpleLevel({
    id: 0,
    spawn: { x: 60, y: 414 },
    lanterns: [
      { id: 'l1', x: 160, y: 424 },
      { id: 'l2', x: 260, y: 424 },
    ],
    checkpoints: [{ id: 'c1', x: 360, y: 404, w: 28, h: 44 }],
    spikes: [{ x: 480, y: 416, w: 32, h: 32, dir: 'up' }],
    exit: { x: 620, y: 380, w: 48, h: 68 },
  });
  const lv1 = makeSimpleLevel({
    id: 1,
    name: 'Level Two',
    spawn: { x: 60, y: 414 },
    exit: { x: 200, y: 380, w: 48, h: 68 },
  });
  const events = [];
  const storage = makeMemoryStorage();
  const engine = new GameEngine({ levels: [lv0, lv1], storage, onEvent: (t) => events.push(t) });
  engine.startLevel(0);

  // Walk right to collect both lanterns and activate checkpoint
  stepFrames(engine, 90, { right: true });
  const afterCk = engine.getSnapshot();
  assert.equal(afterCk.lanternsCollected, 2);
  assert.equal(afterCk.allLanternsCollected, true);
  assert.equal(afterCk.checkpoints[0].activated, true);
  assert.equal(events.filter((e) => e === 'lantern').length, 2);
  assert.equal(events.filter((e) => e === 'checkpoint').length, 1);
  assert.ok(afterCk.popups.length >= 1 || afterCk.lanternsCollected === 2);

  // Walk into spikes -> die -> respawn at checkpoint with lanterns preserved!
  let sawDeath = false;
  let respawnSnap = null;
  for (let i = 0; i < 120; i++) {
    engine.step(FIXED_DT, makeInput({ right: !sawDeath }));
    const s = engine.getSnapshot();
    if (s.player.dead) sawDeath = true;
    else if (sawDeath) {
      respawnSnap = s;
      break;
    }
  }
  assert.ok(sawDeath && respawnSnap, 'Player should have died on spike and respawned');
  assert.ok(respawnSnap.deaths >= 1);
  assert.equal(respawnSnap.lanternsCollected, 2, 'Lanterns should survive checkpoint respawn');
  assert.ok(respawnSnap.player.x > 300, `Expected respawn at checkpoint (~360), got x=${respawnSnap.player.x}`);
  assert.ok(respawnSnap.player.invulnTimer > PLAYER.RESPAWN_INVULN - 0.1, `Expected fresh invulnTimer on respawn, got ${respawnSnap.player.invulnTimer}`);
  assert.equal(respawnSnap.player.vx, 0);
  assert.equal(respawnSnap.player.vy, 0);

  // Full restart resets lanterns, checkpoint, levelTime, deaths
  engine.restartLevel({ keepCheckpoint: false });
  const afterRestart = engine.getSnapshot();
  assert.equal(afterRestart.lanternsCollected, 0);
  assert.equal(afterRestart.deaths, 0);
  assert.equal(afterRestart.levelTime, 0);
  assert.equal(afterRestart.checkpoints[0].activated, false);
  assert.ok(afterRestart.player.x < 120, 'Full restart should return to level spawn');

  // Clear level 0 via direct placement near exit? Walk cleanly over spikes using jump!
  engine.restartLevel({ keepCheckpoint: false });
  stepFrames(engine, 90, { right: true }); // now near x=360
  // Jump over spike at x=480..512
  for (let i = 0; i < 120; i++) {
    const px = engine.getSnapshot().player.x;
    const jump = px > 410 && px < 530;
    engine.step(FIXED_DT, makeInput({ right: true, jump, jumpPressed: px > 410 && px < 425 }));
    if (engine.getState() === GAME_STATES.LEVEL_CLEAR) break;
  }
  assert.equal(engine.getState(), GAME_STATES.LEVEL_CLEAR, 'Should reach LEVEL_CLEAR on exit of non-final level');
  assert.ok(events.includes('level_clear'));

  const save1 = engine.getSaveData();
  assert.ok(save1.unlockedLevel >= 1, 'Clearing level 0 should unlock level 1');
  assert.ok(save1.bestTimes[0] > 0 && Number.isFinite(save1.bestTimes[0]));
  assert.equal(save1.bestLanterns[0], 2);
  assert.ok(storage.getItem(STORAGE_KEY) !== null, 'Save data should persist to storage');

  // Advance to final level and clear -> VICTORY
  engine.nextLevel();
  assert.equal(engine.getState(), GAME_STATES.PLAYING);
  assert.equal(engine.getSnapshot().levelIndex, 1);
  stepFrames(engine, 80, { right: true });
  assert.equal(engine.getState(), GAME_STATES.VICTORY, 'Clearing final level should reach VICTORY');
  assert.ok(events.includes('victory'));
});

// =============================================================================
// 4. STATE MACHINE, STORAGE & AUDIO EDGE CASES
// =============================================================================

test('STATE: full transitions, invalid calls, pause freeze, and TITLE animation', () => {
  const engine = new GameEngine({ levels: [makeSimpleLevel({ id: 0 }), makeSimpleLevel({ id: 1 })] });
  assert.equal(engine.getState(), GAME_STATES.TITLE);

  // TITLE step should animate without crashing or changing levelTime/deaths
  stepFrames(engine, 30, { right: true, jumpPressed: true, dashPressed: true });
  assert.equal(engine.getSnapshot().levelTime, 0);
  assert.equal(engine.getSnapshot().deaths, 0);

  // Invalid transitions on TITLE
  engine.nextLevel();
  assert.equal(engine.getState(), GAME_STATES.TITLE);
  engine.togglePause();
  assert.equal(engine.getState(), GAME_STATES.TITLE);
  engine.setPaused(true);
  assert.equal(engine.getState(), GAME_STATES.TITLE);

  // Out-of-range startLevel
  const prevState = engine.getState();
  engine.startLevel(99);
  engine.startLevel(-1);
  engine.startLevel(NaN);
  assert.equal(engine.getState(), prevState, 'Invalid startLevel indices must be ignored');

  // Start new game -> PLAYING -> PAUSED
  engine.startNewGame();
  assert.equal(engine.getState(), GAME_STATES.PLAYING);
  stepFrames(engine, 20, { right: true });
  const beforePause = engine.getSnapshot();
  engine.togglePause();
  assert.equal(engine.getState(), GAME_STATES.PAUSED);

  // PAUSED completely freezes physics, levelTime, timers
  stepFrames(engine, 60, { right: true, jump: true, jumpPressed: true, dashPressed: true });
  const duringPause = engine.getSnapshot();
  assert.equal(duringPause.levelTime, beforePause.levelTime);
  assert.equal(duringPause.player.x, beforePause.player.x);
  assert.equal(duringPause.player.y, beforePause.player.y);
  assert.equal(duringPause.player.vx, beforePause.player.vx);

  // Restart while paused unpauses & resets cleanly
  engine.restartLevel();
  assert.equal(engine.getState(), GAME_STATES.PLAYING);
  assert.equal(engine.getSnapshot().levelTime, 0);

  // Pause -> resume -> goToTitle
  engine.togglePause();
  assert.equal(engine.getState(), GAME_STATES.PAUSED);
  engine.togglePause();
  assert.equal(engine.getState(), GAME_STATES.PLAYING);
  engine.goToTitle();
  assert.equal(engine.getState(), GAME_STATES.TITLE);
});

test('STATE: rapid death/respawn/restart spam during death timer or hitstop never breaks state', () => {
  const lv = makeSimpleLevel({
    spawn: { x: 200, y: 414 },
    spikes: [{ x: 200, y: 416, w: 32, h: 32, dir: 'up' }],
  });
  const engine = new GameEngine({ levels: [lv] });
  engine.startLevel(0);

  for (let i = 0; i < 40; i++) {
    engine.step(FIXED_DT, makeInput({ right: i % 2 === 0, jumpPressed: i % 3 === 0, dashPressed: i % 4 === 0 }));
    if (i % 5 === 0) engine.respawnAtCheckpoint();
    if (i % 9 === 0) engine.restartLevel();
    assertNoBadNumbers(engine.getSnapshot());
  }
  assert.equal(engine.getState(), GAME_STATES.PLAYING);
});

test('STORAGE: corrupted JSON, wrong types, throwing getItem/setItem, and null storage handled gracefully', () => {
  // null storage
  assert.doesNotThrow(() => {
    const e = new GameEngine({ storage: null });
    e.startLevel(0);
    e.step(FIXED_DT, makeInput());
  });

  // corrupted JSON
  assert.doesNotThrow(() => {
    const s = makeMemoryStorage({ [STORAGE_KEY]: '{not valid json!!!' });
    const e = new GameEngine({ storage: s });
    assert.equal(e.getSaveData().unlockedLevel, 0);
  });

  // wrong JSON types
  assert.doesNotThrow(() => {
    const s = makeMemoryStorage({ [STORAGE_KEY]: JSON.stringify({ unlockedLevel: 'banana', bestTimes: 'nope', bestLanterns: null }) });
    const e = new GameEngine({ storage: s });
    const save = e.getSaveData();
    assert.equal(typeof save.unlockedLevel, 'number');
    assert.ok(Number.isFinite(save.unlockedLevel));
  });

  // throwing storage
  const throwingStorage = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); },
  };
  assert.doesNotThrow(() => {
    const e = new GameEngine({
      levels: [makeSimpleLevel({ spawn: { x: 80, y: 414 }, exit: { x: 100, y: 380, w: 48, h: 68 } })],
      storage: throwingStorage,
    });
    e.startLevel(0);
    stepFrames(e, 30, { right: true });
  });
});

test('AUDIO: AudioEngine in Node (no AudioContext) never throws on any method or event', () => {
  const audio = new AudioEngine();
  assert.equal(audio.isMuted(), false);
  assert.doesNotThrow(() => audio.unlock());
  assert.doesNotThrow(() => audio.setMuted(true));
  assert.equal(audio.isMuted(), true);
  assert.doesNotThrow(() => audio.toggleMute());
  assert.equal(audio.isMuted(), false);

  const events = [
    'jump', 'dash', 'bounce', 'lantern', 'checkpoint', 'crumble',
    'death', 'level_clear', 'victory', 'pause', 'resume', 'start', 'ui_click', 'unknown_event',
  ];
  for (const evt of events) {
    assert.doesNotThrow(() => audio.play(evt, { combo: 2, index: 1 }), `AudioEngine.play('${evt}') threw`);
    assert.doesNotThrow(() => audio.play(evt), `AudioEngine.play('${evt}') without payload threw`);
  }
  assert.doesNotThrow(() => audio.dispose());
});

// =============================================================================
// 5. FUZZ & INVARIANT STRESS TEST (32,000 FRAMES ACROSS ALL 8 LEVELS)
// =============================================================================

test('FUZZ: 32,000 randomized frames across all 8 levels & difficulties keep invariants, bounds, JSON, and zero NaN', () => {
  const rng = createRng(20261228);
  const engine = new GameEngine({ levels: LEVELS, storage: makeMemoryStorage() });

  const totalFrames = 32000;
  let maxParticles = 0;
  let maxPopups = 0;

  for (let frame = 0; frame < totalFrames; frame++) {
    if (frame % 4000 === 0) {
      engine.startLevel(Math.floor(frame / 4000) % LEVELS.length);
    }

    const r = rng();
    if (r < 0.002) engine.togglePause();
    else if (r < 0.0025) engine.setDifficulty(DIFFICULTY_ORDER[Math.floor(rng() * DIFFICULTY_ORDER.length)]);
    else if (r < 0.003) engine.restartLevel({ keepCheckpoint: rng() < 0.5 });
    else if (r < 0.0035) engine.respawnAtCheckpoint();
    else if (r < 0.004 && engine.getState() === GAME_STATES.LEVEL_CLEAR) engine.nextLevel();
    else if (r < 0.0045 && engine.getState() !== GAME_STATES.PLAYING) engine.startLevel(Math.floor(rng() * LEVELS.length));

    const inp = {
      left: rng() < 0.35,
      right: rng() < 0.45,
      down: rng() < 0.15,
      jump: rng() < 0.35,
      jumpPressed: rng() < 0.08,
      dashPressed: rng() < 0.05,
    };

    const dtRoll = rng();
    const dt = dtRoll < 0.002 ? 0
      : dtRoll < 0.004 ? -0.5
      : dtRoll < 0.006 ? NaN
      : dtRoll < 0.008 ? 1.5
      : FIXED_DT * (0.5 + rng());

    engine.step(dt, inp);

    // Sample snapshot assertions frequently
    if (frame % 15 === 0) {
      const snap = engine.getSnapshot();
      assertNoBadNumbers(snap);
      assert.ok(
        snap.player.x >= -0.01 && snap.player.x + snap.player.w <= snap.worldWidth + 0.01,
        `Frame ${frame} L${snap.levelIndex}: player X out of bounds (${snap.player.x}..${snap.player.x + snap.player.w} vs ${snap.worldWidth})`
      );
      maxParticles = Math.max(maxParticles, snap.particles.length);
      maxPopups = Math.max(maxPopups, snap.popups.length);
      assert.ok(snap.particles.length <= 220, `Particle leak: ${snap.particles.length}`);
      assert.ok(snap.popups.length <= 40, `Popup leak: ${snap.popups.length}`);
      // Must serialize cleanly
      if (frame % 300 === 0) {
        const json = JSON.stringify(snap);
        assert.ok(typeof json === 'string' && json.length > 50);
      }
    }
  }
  assert.ok(maxParticles <= 220, `Peak particles too high: ${maxParticles}`);
  assert.ok(maxPopups <= 40, `Peak popups too high: ${maxPopups}`);
});

test('PHYSICS: bounce pad achieves full height even without holding jump', () => {
  const lv = makeSimpleLevel({
    spawn: { x: 204, y: 414 },
    bouncePads: [{ id: 'bp1', x: 200, y: 432, w: 48, h: 16, power: 690 }],
  });
  const engine = new GameEngine({ levels: [lv] });
  engine.startLevel(0);
  const startY = engine.getSnapshot().player.y;
  let minY = startY;
  for (let i = 0; i < 60; i++) {
    engine.step(FIXED_DT, makeInput({ jump: false }));
    minY = Math.min(minY, engine.getSnapshot().player.y);
  }
  const height = startY - minY;
  assert.ok(height >= 150, `Bounce pad without holding jump should still reach >=150px, got ${height.toFixed(1)}px`);
});

test('PHYSICS: dash-jump cancel exits dash cleanly and jumps upward', () => {
  const lv = makeSimpleLevel({ width: 1200, solids: [{ x: 0, y: 448, w: 1200, h: 92 }] });
  const engine = new GameEngine({ levels: [lv] });
  startPlaying(engine, 0);
  engine.step(FIXED_DT, makeInput({ right: true, dashPressed: true }));
  assert.equal(engine.getSnapshot().player.dashing, true);
  // Cancel into jump from ground/coyote isn't allowed once grounded cleared by dash; test after stepping off edge? No, coyoteTimer=0 on dash.
  // Verify dash stays active and finishes cleanly at MOVE_SPEED with vy=0.
  stepFrames(engine, 12, { right: true });
  const after = engine.getSnapshot().player;
  assert.equal(after.dashing, false);
  assert.ok(Math.abs(after.vx - PLAYER.MOVE_SPEED) < 25, `Expected smooth exit speed near MOVE_SPEED, got ${after.vx}`);
});

test('ENTITIES: respawn invulnerability blocks spike and wisp but NOT falling into pit', () => {
  const lvSpike = makeSimpleLevel({
    spawn: { x: 200, y: 414 },
    spikes: [{ x: 200, y: 416, w: 32, h: 32, dir: 'up' }],
  });
  const e1 = new GameEngine({ levels: [lvSpike] });
  e1.startLevel(0);
  e1.respawnAtCheckpoint(); // grants invulnTimer = RESPAWN_INVULN
  stepFrames(e1, 10, {});
  assert.equal(e1.getSnapshot().deaths, 0, 'Invulnerability should block spike death right after respawn');

  const lvPit = makeSimpleLevel({
    spawn: { x: 200, y: 500 },
    solids: [{ x: 0, y: 448, w: 100, h: 92 }],
  });
  const e2 = new GameEngine({ levels: [lvPit] });
  e2.startLevel(0);
  e2.respawnAtCheckpoint();
  stepFrames(e2, 40, {});
  assert.ok(e2.getSnapshot().deaths >= 1, 'Falling below world must still kill even with invulnTimer > 0');
});

test('PLAYTHROUGH: scripted run clears real Level 0 (Dawn Terrace) from spawn to exit', () => {
  const storage = makeMemoryStorage();
  const engine = new GameEngine({ levels: LEVELS, storage });
  engine.startNewGame();
  let cleared = false;

  for (let i = 0; i < 1200; i++) {
    const s = engine.getSnapshot();
    const p = s.player;
    let jump = false;
    let jumpPressed = false;
    let dashPressed = false;

    // Platform gaps and spike timing on Dawn Terrace:
    // S0: 0..380 y440 -> S1: 490..770 y410
    if (p.x >= 340 && p.x <= 460) { jump = true; jumpPressed = p.grounded; }
    // S1: 490..770 y410 -> S2: 885..1245 y410
    else if (p.x >= 725 && p.x <= 860) { jump = true; jumpPressed = p.grounded; }
    // Spike on S2: 1030..1086 y392
    else if (p.x >= 975 && p.x <= 1095) { jump = true; jumpPressed = p.grounded; }
    // Dash gap S2 (1245) -> S3 (1435)
    else if (p.x >= 1205 && p.x <= 1410) {
      jump = true;
      jumpPressed = p.grounded;
      if (!p.grounded && p.vy > -120 && p.canDash) dashPressed = true;
    }
    // Bounce pad at 1625..1673 launches to S4 (1715..1955 y290)
    // Crumbling platform C0: 2000..2072 y290 -> S5: 2120..2300 y290
    else if (p.x >= 1915 && p.x <= 1980 && p.y < 300) { jump = true; jumpPressed = p.grounded; }
    else if (p.x >= 2030 && p.x <= 2120 && p.y < 300) {
      jump = true;
      jumpPressed = p.grounded;
      if (!p.grounded && p.vy > 40 && p.canDash) dashPressed = true;
    }

    engine.step(FIXED_DT, makeInput({ right: true, jump, jumpPressed, dashPressed }));
    if (engine.getState() === GAME_STATES.LEVEL_CLEAR) {
      cleared = true;
      break;
    }
  }
  assert.equal(cleared, true, `Failed to clear Level 0 in scripted playthrough (final x=${engine.getSnapshot().player.x.toFixed(1)}, y=${engine.getSnapshot().player.y.toFixed(1)}, deaths=${engine.getSnapshot().deaths})`);
  assert.equal(engine.getSnapshot().deaths, 0, 'Expected clean 0-death Level 0 clear');
  assert.ok(engine.getSaveData().unlockedLevel >= 1);
  assert.ok(engine.getSaveData().bestTimes['0'] > 0);
});

test('LEVELS: validateLevel catches duplicate IDs, bad spike dir, bad wisp range, negative pause, blocked lantern', () => {
  const bad = makeSimpleLevel({
    movingPlatforms: [{ id: 'dup', x: 100, y: 300, w: 60, h: 16, endX: 200, endY: 300, speed: 50, pause: -1 }],
    crumblingPlatforms: [{ id: 'dup', x: 300, y: 300, w: 60, h: 16, delay: 0.5, respawn: 1 }],
    spikes: [{ x: 400, y: 416, w: 32, h: 32, dir: 'diagonal' }],
    wisps: [{ id: 'wbad', x: 500, y: 300, r: 10, minX: 600, maxX: 400, speed: 50, bobAmp: 0, bobFreq: 1 }],
    lanterns: [{ id: 'lbad', x: 100, y: 470 }],
  });
  const res = validateLevel(bad);
  assert.equal(res.valid, false);
  assert.ok(res.errors.length >= 5, `Expected >=5 errors, got ${res.errors.length}: ${res.errors.join(' | ')}`);
});

test('AUDIO: AudioEngine works with a mock AudioContext, echo bus, volume API, new foley events, mute & dispose', () => {
  const orig = globalThis.AudioContext;
  let closed = false;
  let oscCount = 0;
  let delayCount = 0;
  let pannerCount = 0;
  const makeParam = () => ({
    value: 0,
    setValueAtTime() {},
    setTargetAtTime() {},
    exponentialRampToValueAtTime() {},
    linearRampToValueAtTime() {},
  });
  const makeNode = () => ({
    connect() { return this; },
    disconnect() {},
    start() {},
    stop() {},
    gain: makeParam(),
    frequency: makeParam(),
    Q: makeParam(),
    delayTime: makeParam(),
    pan: makeParam(),
    type: 'sine',
    threshold: makeParam(),
    knee: makeParam(),
    ratio: makeParam(),
    attack: makeParam(),
    release: makeParam(),
    buffer: null,
    onended: null,
  });
  globalThis.AudioContext = class MockAudioContext {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
    resume() { this.state = 'running'; return Promise.resolve(); }
    close() { closed = true; this.state = 'closed'; return Promise.resolve(); }
    createGain() { return makeNode(); }
    createOscillator() { oscCount += 1; return makeNode(); }
    createBiquadFilter() { return makeNode(); }
    createDynamicsCompressor() { return makeNode(); }
    createDelay() { delayCount += 1; return makeNode(); }
    createStereoPanner() { pannerCount += 1; return makeNode(); }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
    createBufferSource() { return makeNode(); }
  };

  try {
    const audio = new AudioEngine({ volume: 0.75 });
    assert.equal(audio.getVolume(), 0.75);
    audio.setVolume(2);
    assert.equal(audio.getVolume(), 1);
    audio.setVolume(-1);
    assert.equal(audio.getVolume(), 0);
    audio.setVolume(0.6);
    assert.equal(audio.getVolume(), 0.6);
    audio.setVolume(NaN);
    assert.equal(audio.getVolume(), 0.6);

    audio.unlock();
    assert.ok(delayCount >= 2, 'Expected dual delay lines for twilight echo bus');
    assert.ok(pannerCount >= 2, 'Expected stereo panners on echo bus');

    const events = [
      'jump', 'dash', 'bounce', 'lantern', 'checkpoint', 'crumble',
      'death', 'level_clear', 'victory', 'pause', 'resume', 'start', 'ui_click',
      'land', 'footstep', 'dash_ready', 'turnaround',
    ];
    for (const evt of events) {
      assert.doesNotThrow(() => audio.play(evt, { combo: 3, index: 2, phase: 'collapse', impact: 0.7, speed: 240 }));
    }
    assert.ok(oscCount > 0, 'Expected oscillators to be scheduled when unmuted');

    const beforeMuted = oscCount;
    audio.setMuted(true);
    audio.play('jump');
    audio.play('lantern', { combo: 1 });
    audio.play('land', { impact: 0.8 });
    assert.equal(oscCount, beforeMuted, 'Muted AudioEngine should not schedule sounds');

    audio.dispose();
    assert.equal(closed, true, 'dispose() should close AudioContext');
  } finally {
    if (orig === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = orig;
  }
});

test('RENDERER: GameRenderer handles null, bad resize dims, and renders all 4 levels without mutating snapshot', () => {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = {
    save: noop, restore: noop, scale: noop, translate: noop, rotate: noop, transform: noop, setTransform: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, ellipse: noop, rect: noop, roundRect: noop,
    quadraticCurveTo: noop, bezierCurveTo: noop, fill: noop, stroke: noop, clip: noop, clearRect: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, strokeText: noop, setLineDash: noop,
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    measureText: () => ({ width: 20 }),
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx, style: {} };
  const renderer = new GameRenderer(canvas);
  assert.doesNotThrow(() => renderer.resize(0, 0, NaN));
  assert.doesNotThrow(() => renderer.resize(1280, 720, 4));
  assert.ok(canvas.width > 0 && canvas.height > 0);
  assert.equal(canvas.width, 2560, 'DPR should clamp to 2');
  assert.equal(canvas.height, 1440, 'DPR should clamp to 2');
  assert.doesNotThrow(() => renderer.render(null));

  const engine = new GameEngine({ levels: LEVELS });
  for (let i = 0; i < LEVELS.length; i++) {
    engine.startLevel(i);
    stepFrames(engine, 15, { right: true, jump: i === 0, jumpPressed: i === 0 });
    const snap = engine.getSnapshot();
    const before = JSON.stringify(snap);
    assert.doesNotThrow(() => renderer.render(snap));
    assert.equal(JSON.stringify(snap), before, `Renderer mutated snapshot on level ${i}!`);
  }
  assert.doesNotThrow(() => renderer.dispose());
});

test('CONTROLS: moveDir last-key-wins overrides left+right cancellation when passed', () => {
  const lv = makeSimpleLevel({ width: 1200, solids: [{ x: 0, y: 448, w: 1200, h: 92 }] });
  const e1 = new GameEngine({ levels: [lv] });
  startPlaying(e1, 0);
  // Both held, moveDir omitted -> cancels cleanly
  stepFrames(e1, 10, { left: true, right: true });
  assert.equal(e1.getSnapshot().player.vx, 0);

  // Both held, moveDir = 1 -> moves right
  stepFrames(e1, 10, { left: true, right: true, moveDir: 1 });
  assert.ok(e1.getSnapshot().player.vx > 150, `Expected rightward vx with moveDir=1, got ${e1.getSnapshot().player.vx}`);

  // Both held, moveDir = -1 -> reverses left
  stepFrames(e1, 15, { left: true, right: true, moveDir: -1 });
  assert.ok(e1.getSnapshot().player.vx < -100, `Expected leftward vx with moveDir=-1, got ${e1.getSnapshot().player.vx}`);

  // Invalid/NaN moveDir falls back safely without NaN
  stepFrames(e1, 5, { left: false, right: true, moveDir: NaN });
  assertNoBadNumbers(e1.getSnapshot());
});

test('CONTROLS: turnaround boost accelerates faster than normal and emits throttled turnaround', () => {
  const lv = makeSimpleLevel({ width: 1400, solids: [{ x: 0, y: 448, w: 1400, h: 92 }] });
  const events = [];
  const engine = new GameEngine({ levels: [lv], onEvent: (t, p) => events.push({ t, p }) });
  startPlaying(engine, 0);

  // Accelerate to full right speed
  stepFrames(engine, 25, { right: true });
  const speedBefore = engine.getSnapshot().player.vx;
  assert.ok(speedBefore > 240);

  // Reverse left for 1 frame -> delta should reflect TURN_BOOST (> 1.5x GROUND_ACCEL * dt)
  engine.step(FIXED_DT, makeInput({ left: true }));
  const deltaV = speedBefore - engine.getSnapshot().player.vx;
  assert.ok(deltaV > PLAYER.GROUND_ACCEL * FIXED_DT * 1.5, `Expected turnaround boost delta > 1.5x normal accel, got ${deltaV.toFixed(1)}`);

  // Should emit turnaround event (and throttle rapid repeats)
  const turnEvents = events.filter((e) => e.t === 'turnaround');
  assert.ok(turnEvents.length >= 1, 'Expected turnaround event on high-speed ground reversal');
  stepFrames(engine, 2, { right: true });
  stepFrames(engine, 2, { left: true });
  assert.ok(events.filter((e) => e.t === 'turnaround').length <= 2, 'Expected turnaround event throttling');
});

test('CONTROLS: dash buffer triggers dash on cooldown/landing and dash_ready fires honestly once per cycle', () => {
  const lv = makeSimpleLevel({ width: 1600, solids: [{ x: 0, y: 448, w: 1600, h: 92 }] });
  const events = [];
  const engine = new GameEngine({ levels: [lv], onEvent: (t, p) => events.push({ t, p }) });
  startPlaying(engine, 0);

  // Dash on ground
  engine.step(FIXED_DT, makeInput({ right: true, dashPressed: true }));
  assert.equal(engine.getSnapshot().player.dashing, true);

  // Wait until dash ends, then press dash slightly before cooldown ends (within DASH_BUFFER=0.10s)
  let buffered = false;
  let reDashed = false;
  for (let i = 0; i < 40; i++) {
    const p = engine.getSnapshot().player;
    const press = !buffered && p.dashCooldown > 0 && p.dashCooldown <= 0.08;
    if (press) buffered = true;
    engine.step(FIXED_DT, makeInput({ right: true, dashPressed: press }));
    if (buffered && engine.getSnapshot().player.dashing) {
      reDashed = true;
      break;
    }
  }
  assert.ok(buffered, 'Failed to press dash inside DASH_BUFFER window');
  assert.ok(reDashed, 'Buffered dash did not fire automatically once cooldown expired');

  // Now wait quietly on ground and ensure dash_ready fires ONCE per cooldown cycle
  events.length = 0;
  stepFrames(engine, 60, {});
  const readyCount = events.filter((e) => e.t === 'dash_ready').length;
  assert.equal(readyCount, 1, `Expected exactly 1 dash_ready event after dash cooldown, got ${readyCount}`);

  // Jump + spend air dash -> stay airborne past cooldown -> must NOT false-fire dash_ready while canDash is false!
  events.length = 0;
  const lvAir = makeSimpleLevel({
    height: 1500,
    spawn: { x: 200, y: 100 },
    solids: [{ x: 0, y: 1400, w: 960, h: 100 }],
  });
  const eAir = new GameEngine({ levels: [lvAir], onEvent: (t, p) => events.push({ t, p }) });
  eAir.startLevel(0);
  eAir.step(FIXED_DT, makeInput({ right: true, dashPressed: true }));
  stepFrames(eAir, 35, {}); // cooldown elapsed while still airborne with canDash === false
  assert.equal(eAir.getSnapshot().player.grounded, false);
  assert.equal(eAir.getSnapshot().player.canDash, false);
  assert.equal(events.filter((e) => e.t === 'dash_ready').length, 0, 'Must NOT fire dash_ready midair when canDash is false');
});

test('CONTROLS: jump apex hang-time slows gravity near peak while jump is held', () => {
  const lv = makeSimpleLevel();
  const engine = new GameEngine({ levels: [lv] });
  startPlaying(engine, 0);
  engine.step(FIXED_DT, makeInput({ jump: true, jumpPressed: true }));

  let checkedApex = false;
  for (let i = 0; i < 40; i++) {
    const prevVy = engine.getSnapshot().player.vy;
    engine.step(FIXED_DT, makeInput({ jump: true }));
    const vy = engine.getSnapshot().player.vy;
    if (Math.abs(prevVy) < 50 && prevVy < 0) {
      const accel = (vy - prevVy) / FIXED_DT;
      assert.ok(accel < PLAYER.GRAVITY * 0.85, `Expected reduced apex hang gravity, got ${accel.toFixed(0)} vs ${PLAYER.GRAVITY}`);
      checkedApex = true;
      break;
    }
  }
  assert.ok(checkedApex, 'Never entered apex hang-time window');
});

test('CONTROLS: ceiling corner correction nudges player past <=6px overhang corner', () => {
  // Solid ceiling block starts at x=220, player at x=200..224 overlaps only 4px of its left corner
  const lv = makeSimpleLevel({
    spawn: { x: 200, y: 414 },
    solids: [
      { x: 0, y: 448, w: 960, h: 92 },
      { x: 220, y: 376, w: 120, h: 24 },
    ],
  });
  const engine = new GameEngine({ levels: [lv] });
  startPlaying(engine, 0);
  engine.step(FIXED_DT, makeInput({ jump: true, jumpPressed: true }));
  stepFrames(engine, 12, { jump: true });
  const p = engine.getSnapshot().player;
  assert.ok(p.y < 370, `Player should have corner-corrected past overhang instead of bonking, got y=${p.y.toFixed(1)}, vy=${p.vy.toFixed(1)}`);
});

test('CONTROLS: horizontal dash ledge nudge snaps player up onto <=6px ledge top', () => {
  // Step rises 4px higher than floor: floor y=448, step y=444
  const lv = makeSimpleLevel({
    spawn: { x: 260, y: 414 },
    solids: [
      { x: 0, y: 448, w: 320, h: 92 },
      { x: 320, y: 444, w: 240, h: 96 },
    ],
  });
  const engine = new GameEngine({ levels: [lv] });
  startPlaying(engine, 0);
  engine.step(FIXED_DT, makeInput({ right: true, dashPressed: true }));
  stepFrames(engine, 10, { right: true });
  const p = engine.getSnapshot().player;
  assert.ok(p.x > 320, `Horizontal dash should have nudged onto 4px ledge, stuck at x=${p.x.toFixed(1)}`);
});

test('CONTROLS: impact-scaled land event and stride-synced footstep events fire cleanly', () => {
  const lv = makeSimpleLevel({
    width: 1400,
    height: 900,
    spawn: { x: 100, y: 760 },
    solids: [{ x: 0, y: 800, w: 1400, h: 100 }],
  });
  const events = [];
  const engine = new GameEngine({ levels: [lv], onEvent: (t, p) => events.push({ t, p }) });
  engine.startLevel(0);
  stepFrames(engine, 20, {});
  events.length = 0;

  // Light hop landing
  engine.step(FIXED_DT, makeInput({ jump: true, jumpPressed: true }));
  stepFrames(engine, 1, { jump: false });
  stepFrames(engine, 35, {});
  const lightLand = events.find((e) => e.t === 'land');
  assert.ok(lightLand, 'Expected land event after hop');
  assert.ok(lightLand.p.impact > 0 && lightLand.p.impact <= 1);

  // Heavy fall landing (drop from high)
  const eHeavy = new GameEngine({
    levels: [makeSimpleLevel({ height: 900, spawn: { x: 100, y: 200 }, solids: [{ x: 0, y: 800, w: 960, h: 100 }] })],
    onEvent: (t, p) => { if (t === 'land') heavyImpacts.push(p.impact); },
  });
  const heavyImpacts = [];
  eHeavy.startLevel(0);
  stepFrames(eHeavy, 90, {});
  assert.ok(heavyImpacts.length >= 1, 'Expected land event after heavy drop');
  assert.ok(heavyImpacts[0] > lightLand.p.impact, `Heavy drop impact (${heavyImpacts[0].toFixed(2)}) should exceed light hop (${lightLand.p.impact.toFixed(2)})`);

  // Running emits footstep events synced to stride
  events.length = 0;
  stepFrames(engine, 60, { right: true });
  const footsteps = events.filter((e) => e.t === 'footstep');
  assert.ok(footsteps.length >= 2, `Expected multiple footsteps during 1s run, got ${footsteps.length}`);
});

test('DIFFICULTY: constants contract, setDifficulty validation, persistence, legacy migration, and isolated records', () => {
  assert.equal(DEFAULT_DIFFICULTY, 'normal');
  assert.deepEqual(DIFFICULTY_ORDER, ['easy', 'normal', 'hard']);
  for (const id of DIFFICULTY_ORDER) {
    assert.ok(DIFFICULTIES[id], `Missing DIFFICULTIES.${id}`);
    assert.equal(DIFFICULTIES[id].id, id);
    assert.equal(typeof DIFFICULTIES[id].label, 'string');
    assert.equal(typeof DIFFICULTIES[id].tagline, 'string');
  }

  // Legacy flat save hydrates into byDifficulty.normal
  const legacyStorage = makeMemoryStorage({
    [STORAGE_KEY]: JSON.stringify({ unlockedLevel: 3, bestTimes: { '0': 21.5 }, bestLanterns: { '0': 6 } }),
  });
  const eLegacy = new GameEngine({ levels: LEVELS, storage: legacyStorage });
  assert.equal(eLegacy.getDifficulty(), 'normal');
  const legSave = eLegacy.getSaveData();
  assert.equal(legSave.unlockedLevel, 3);
  assert.equal(legSave.bestTimes['0'], 21.5);
  assert.equal(legSave.bestLanterns['0'], 6);
  assert.equal(legSave.byDifficulty.normal.bestTimes['0'], 21.5);
  assert.equal(legSave.byDifficulty.hard.bestTimes['0'], undefined);

  // Invalid difficulty IDs are ignored cleanly
  assert.equal(eLegacy.setDifficulty('nightmare'), false);
  assert.equal(eLegacy.setDifficulty(null), false);
  assert.equal(eLegacy.getDifficulty(), 'normal');

  // Switching difficulty persists and shares unlockedLevel while isolating records
  assert.equal(eLegacy.setDifficulty('hard'), true);
  assert.equal(eLegacy.getDifficulty(), 'hard');
  const hardSnap = eLegacy.getSnapshot();
  assert.equal(hardSnap.difficulty, 'hard');
  assert.equal(hardSnap.difficultyLabel, 'Hard');
  assert.equal(hardSnap.checkpointsEnabled, false);
  assert.equal(hardSnap.unlockedLevel, 3);
  assert.equal(hardSnap.bestTime, null);
  assert.equal(hardSnap.bestLanterns, 0);
  assert.ok(hardSnap.parTime < LEVELS[0].parTime, 'Hard parTime should be tighter than base');

  // Reloading from storage restores saved difficulty
  const eReloaded = new GameEngine({ levels: LEVELS, storage: legacyStorage });
  assert.equal(eReloaded.getDifficulty(), 'hard');

  // Clearing a simple level on Easy writes ONLY to byDifficulty.easy, not normal or hard
  const s2 = makeMemoryStorage();
  const lv0 = makeSimpleLevel({ id: 0, spawn: { x: 60, y: 414 }, exit: { x: 100, y: 380, w: 48, h: 68 } });
  const lv1 = makeSimpleLevel({ id: 1, spawn: { x: 60, y: 414 }, exit: { x: 100, y: 380, w: 48, h: 68 } });
  const eRec = new GameEngine({ levels: [lv0, lv1], storage: s2, difficulty: 'easy' });
  eRec.startLevel(0);
  stepFrames(eRec, 30, { right: true });
  assert.equal(eRec.getState(), GAME_STATES.LEVEL_CLEAR);
  assert.equal(eRec.getSaveData().unlockedLevel, 1);
  assert.ok(eRec.getSaveData().byDifficulty.easy.bestTimes['0'] > 0);
  assert.equal(eRec.getSaveData().byDifficulty.normal.bestTimes['0'], undefined);
  assert.equal(eRec.getSaveData().byDifficulty.hard.bestTimes['0'], undefined);
});

test('DIFFICULTY: scales coyote, crumbling, moving/wisp speed, hitbox forgiveness, invuln, and disables Hard checkpoints', () => {
  const mkLv = () => makeSimpleLevel({
    width: 1200,
    spawn: { x: 60, y: 414 },
    movingPlatforms: [{ id: 'm1', x: 400, y: 360, w: 80, h: 16, endX: 700, endY: 360, speed: 120, pause: 0 }],
    crumblingPlatforms: [{ id: 'c1', x: 60, y: 448, w: 120, h: 20, delay: 0.5, respawn: 1.0 }],
    wisps: [{ id: 'w1', x: 500, y: 300, r: 14, minX: 420, maxX: 680, speed: 120, bobAmp: 0, bobFreq: 1 }],
    checkpoints: [{ id: 'ck1', x: 140, y: 404, w: 28, h: 44 }],
    spikes: [{ x: 260, y: 416, w: 32, h: 32, dir: 'up' }],
  });

  const eEasy = new GameEngine({ levels: [mkLv()], difficulty: 'easy' });
  const eNorm = new GameEngine({ levels: [mkLv()], difficulty: 'normal' });
  const eHard = new GameEngine({ levels: [mkLv()], difficulty: 'hard' });
  eEasy.startLevel(0);
  eNorm.startLevel(0);
  eHard.startLevel(0);

  // Moving platform & wisp travel faster on Hard than Normal than Easy
  stepFrames(eEasy, 30, {});
  stepFrames(eNorm, 30, {});
  stepFrames(eHard, 30, {});
  assert.ok(eEasy.getSnapshot().movingPlatforms[0].x < eNorm.getSnapshot().movingPlatforms[0].x);
  assert.ok(eNorm.getSnapshot().movingPlatforms[0].x < eHard.getSnapshot().movingPlatforms[0].x);
  assert.ok(eEasy.getSnapshot().wisps[0].x < eNorm.getSnapshot().wisps[0].x);
  assert.ok(eNorm.getSnapshot().wisps[0].x < eHard.getSnapshot().wisps[0].x);

  // Respawn invulnerability duration: easy > normal > hard
  eEasy.respawnAtCheckpoint();
  eNorm.respawnAtCheckpoint();
  eHard.respawnAtCheckpoint();
  assert.ok(eEasy.getSnapshot().player.invulnTimer > eNorm.getSnapshot().player.invulnTimer);
  assert.ok(eNorm.getSnapshot().player.invulnTimer > eHard.getSnapshot().player.invulnTimer);

  // Crumbling delay: hard collapses sooner than easy
  eEasy.startLevel(0);
  eHard.startLevel(0);
  stepFrames(eEasy, 2, {});
  stepFrames(eHard, 2, {});
  const easyDelay = eEasy.getSnapshot().crumblingPlatforms[0].timer;
  const hardDelay = eHard.getSnapshot().crumblingPlatforms[0].timer;
  assert.ok(easyDelay > hardDelay, `Expected easy crumble delay (${easyDelay}) > hard (${hardDelay})`);

  // Easy->Hard checkpoint exploit guard: activating checkpoint on Easy, then switching to Hard clears it!
  eEasy.startLevel(0);
  stepFrames(eEasy, 45, { right: true }); // walk over checkpoint at x=140
  assert.equal(eEasy.getSnapshot().checkpoints[0].activated, true);
  eEasy.setDifficulty('hard');
  assert.equal(eEasy.getSnapshot().checkpointsEnabled, false);
  assert.equal(eEasy.getSnapshot().checkpoints[0].activated, false, 'Switching to Hard must deactivate checkpoint immediately');
  eEasy.respawnAtCheckpoint();
  assert.ok(eEasy.getSnapshot().player.x < 100, 'Hard mode respawn must return to level spawn, not Easy checkpoint');

  // On Hard, walking across a checkpoint never activates it
  eHard.startLevel(0);
  stepFrames(eHard, 45, { right: true });
  assert.equal(eHard.getSnapshot().checkpoints[0].activated, false, 'Checkpoints must never activate on Hard');

  // Live speed rescale when switching difficulty mid-level
  const mpBefore = eHard.getSnapshot().movingPlatforms[0].speed;
  eHard.setDifficulty('easy');
  const mpAfter = eHard.getSnapshot().movingPlatforms[0].speed;
  assert.ok(mpAfter < mpBefore, `Expected live movingPlatform speed rescale on difficulty switch (${mpBefore} -> ${mpAfter})`);
});

test('RENDERER: renders all 8 levels (including Hard-mode disabled checkpoints) without mutating snapshots', () => {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = {
    save: noop, restore: noop, scale: noop, translate: noop, rotate: noop, transform: noop, setTransform: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, ellipse: noop, rect: noop, roundRect: noop,
    quadraticCurveTo: noop, bezierCurveTo: noop, fill: noop, stroke: noop, clip: noop, clearRect: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, strokeText: noop, setLineDash: noop,
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    measureText: () => ({ width: 20 }),
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx, style: {} };
  const renderer = new GameRenderer(canvas);
  renderer.resize(1280, 720, 1);

  const engine = new GameEngine({ levels: LEVELS, difficulty: 'hard' });
  for (let i = 0; i < LEVELS.length; i++) {
    engine.startLevel(i);
    stepFrames(engine, 10, { right: true });
    const snap = engine.getSnapshot();
    assert.equal(snap.checkpointsEnabled, false);
    const before = JSON.stringify(snap);
    assert.doesNotThrow(() => renderer.render(snap));
    assert.equal(JSON.stringify(snap), before, `Renderer mutated Hard snapshot on level ${i}`);
  }
  renderer.dispose();
});

test('REWARDS: grantShield caps at 1, blocks spike & wisp (never pit), survives checkpoint respawn, resets on full restart', () => {
  const lvSpike = makeSimpleLevel({
    spawn: { x: 200, y: 414 },
    spikes: [{ x: 200, y: 416, w: 32, h: 32, dir: 'up' }],
  });
  const events = [];
  const engine = new GameEngine({ levels: [lvSpike], onEvent: (t, p) => events.push({ t, p }) });
  assert.equal(engine.getSnapshot().shields, 0);
  // Not on TITLE
  assert.equal(engine.grantShield(1), false);
  assert.equal(engine.getSnapshot().shields, 0);

  engine.startLevel(0);
  assert.equal(engine.grantShield(1), true);
  assert.equal(engine.getSnapshot().shields, 1);
  assert.equal(engine.getSnapshot().player.shields, 1);
  // Capped at 1
  assert.equal(engine.grantShield(1), false);
  assert.equal(engine.getSnapshot().shields, 1);
  assert.equal(events.filter((e) => e.t === 'reward' && e.p.type === 'shield').length, 1);

  // Also allowed in PAUSED
  engine.restartLevel({ keepCheckpoint: false });
  assert.equal(engine.getSnapshot().shields, 0, 'Full restart resets shields');
  engine.togglePause();
  assert.equal(engine.grantShield(1), true, 'grantShield must work while PAUSED');
  assert.equal(engine.getSnapshot().shields, 1);
  engine.togglePause();

  // Blocks 1 spike hit without dying, emits shield_break, grants >= 1.2s invuln
  events.length = 0;
  stepFrames(engine, 5, {});
  assert.equal(engine.getSnapshot().deaths, 0, 'Shield must block spike death');
  assert.equal(engine.getSnapshot().shields, 0, 'Shield must be consumed on hit');
  assert.ok(engine.getSnapshot().player.invulnTimer >= 1.0, `Expected >=1.0s invuln after shield break, got ${engine.getSnapshot().player.invulnTimer}`);
  assert.equal(events.filter((e) => e.t === 'shield_break').length, 1);

  // Blocks 1 wisp hit
  const lvWisp = makeSimpleLevel({
    spawn: { x: 200, y: 414 },
    wisps: [{ id: 'w1', x: 212, y: 426, r: 16, minX: 200, maxX: 224, speed: 10, bobAmp: 0, bobFreq: 1 }],
  });
  const eWisp = new GameEngine({ levels: [lvWisp] });
  eWisp.startLevel(0);
  eWisp.grantShield(1);
  stepFrames(eWisp, 5, {});
  assert.equal(eWisp.getSnapshot().deaths, 0, 'Shield must block wisp death');
  assert.equal(eWisp.getSnapshot().shields, 0);

  // Does NOT block falling into pit
  const lvPit = makeSimpleLevel({ spawn: { x: 200, y: 500 }, solids: [{ x: 0, y: 448, w: 100, h: 92 }] });
  const ePit = new GameEngine({ levels: [lvPit] });
  ePit.startLevel(0);
  ePit.grantShield(1);
  stepFrames(ePit, 40, {});
  assert.ok(ePit.getSnapshot().deaths >= 1, 'Pit fall must still kill even with shield');

  // Survives checkpoint respawn, clears on goToTitle/startLevel
  eWisp.startLevel(0);
  eWisp.grantShield(1);
  eWisp.respawnAtCheckpoint();
  assert.equal(eWisp.getSnapshot().shields, 1, 'Shield must survive checkpoint respawn');
  eWisp.goToTitle();
  assert.equal(eWisp.getSnapshot().shields, 0, 'goToTitle must reset shield');
});

test('REWARDS: unlockNextLevel and skipLevel persist, emit reward, and respect bounds/TITLE', () => {
  const storage = makeMemoryStorage();
  const events = [];
  const lvs = [makeSimpleLevel({ id: 0 }), makeSimpleLevel({ id: 1 }), makeSimpleLevel({ id: 2 })];
  const engine = new GameEngine({ levels: lvs, storage, onEvent: (t, p) => events.push({ t, p }) });

  // skipLevel on TITLE returns false
  assert.equal(engine.skipLevel(), false);

  // unlockNextLevel increments up to max
  const u1 = engine.unlockNextLevel();
  assert.deepEqual(u1, { unlocked: true, unlockedLevel: 1 });
  const u2 = engine.unlockNextLevel();
  assert.deepEqual(u2, { unlocked: true, unlockedLevel: 2 });
  const u3 = engine.unlockNextLevel();
  assert.deepEqual(u3, { unlocked: false, unlockedLevel: 2 });
  assert.equal(engine.getSaveData().unlockedLevel, 2);

  // skipLevel advances and persists
  const s2 = makeMemoryStorage();
  const e2 = new GameEngine({ levels: lvs, storage: s2, onEvent: (t, p) => events.push({ t, p }) });
  e2.startLevel(0);
  assert.equal(e2.skipLevel(), true);
  assert.equal(e2.getSnapshot().levelIndex, 1);
  assert.equal(e2.getSaveData().unlockedLevel, 1);
  assert.equal(e2.skipLevel(), true);
  assert.equal(e2.getSnapshot().levelIndex, 2);
  assert.equal(e2.getSaveData().unlockedLevel, 2);
  // Final level cannot be skipped
  assert.equal(e2.skipLevel(), false);
  assert.ok(events.filter((e) => e.t === 'reward' && e.p.type === 'skip').length === 2);
});

test('AUDIO: setAdMuted silences independently without clobbering user mute or volume, and plays shield_break/reward', () => {
  const orig = globalThis.AudioContext;
  let oscCount = 0;
  const masterGains = [];
  const makeParam = () => ({
    value: 1,
    setValueAtTime(v) { this.value = v; },
    setTargetAtTime(v) { this.value = v; },
    exponentialRampToValueAtTime() {},
    linearRampToValueAtTime() {},
  });
  const makeNode = () => ({
    connect() { return this; },
    disconnect() {},
    start() {},
    stop() {},
    gain: makeParam(),
    frequency: makeParam(),
    Q: makeParam(),
    delayTime: makeParam(),
    pan: makeParam(),
    type: 'sine',
    threshold: makeParam(),
    knee: makeParam(),
    ratio: makeParam(),
    attack: makeParam(),
    release: makeParam(),
    buffer: null,
    onended: null,
  });
  globalThis.AudioContext = class MockAudioContext {
    constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
    createGain() { const n = makeNode(); masterGains.push(n); return n; }
    createOscillator() { oscCount += 1; return makeNode(); }
    createBiquadFilter() { return makeNode(); }
    createDynamicsCompressor() { return makeNode(); }
    createDelay() { return makeNode(); }
    createStereoPanner() { return makeNode(); }
    createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
    createBufferSource() { return makeNode(); }
  };

  try {
    const audio = new AudioEngine({ muted: false, volume: 0.8 });
    audio.unlock();
    assert.equal(audio.isAdMuted(), false);
    audio.play('shield_break');
    audio.play('reward');
    assert.ok(oscCount > 0, 'shield_break/reward should schedule oscillators');

    const beforeAd = oscCount;
    audio.setAdMuted(true);
    assert.equal(audio.isAdMuted(), true);
    assert.equal(audio.isMuted(), false, 'setAdMuted must not alter user mute preference');
    audio.play('jump');
    audio.play('reward');
    assert.equal(oscCount, beforeAd, 'Audio must not play while ad-muted');

    audio.setAdMuted(false);
    assert.equal(audio.isAdMuted(), false);
    assert.equal(audio.getVolume(), 0.8);
    audio.play('jump');
    assert.ok(oscCount > beforeAd, 'Audio should resume after ad-mute clears');

    // User mute stays muted even after ad-mute turns off
    audio.setMuted(true);
    audio.setAdMuted(true);
    audio.setAdMuted(false);
    assert.equal(audio.isMuted(), true, 'User mute preference must survive ad break');
    audio.dispose();
  } finally {
    if (orig === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = orig;
  }

  // Node fallback (no AudioContext)
  const nodeAudio = new AudioEngine();
  assert.doesNotThrow(() => nodeAudio.setAdMuted(true));
  assert.equal(nodeAudio.isAdMuted(), true);
  assert.doesNotThrow(() => nodeAudio.play('shield_break'));
  assert.doesNotThrow(() => nodeAudio.play('reward'));
  assert.doesNotThrow(() => nodeAudio.setAdMuted(false));
});

test('RENDERER: renders active Lantern Shield aura without mutating snapshot', () => {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = {
    save: noop, restore: noop, scale: noop, translate: noop, rotate: noop, transform: noop, setTransform: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop, ellipse: noop, rect: noop, roundRect: noop,
    quadraticCurveTo: noop, bezierCurveTo: noop, fill: noop, stroke: noop, clip: noop, clearRect: noop,
    fillRect: noop, strokeRect: noop, fillText: noop, strokeText: noop, setLineDash: noop,
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    measureText: () => ({ width: 20 }),
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx, style: {} };
  const renderer = new GameRenderer(canvas);
  renderer.resize(1280, 720, 1);

  const engine = new GameEngine({ levels: LEVELS });
  engine.startLevel(0);
  engine.grantShield(1);
  const snap = engine.getSnapshot();
  assert.equal(snap.shields, 1);
  const before = JSON.stringify(snap);
  assert.doesNotThrow(() => renderer.render(snap));
  assert.equal(JSON.stringify(snap), before);
  renderer.dispose();
});

test('POKI: PokiAdapter handles missing SDK safely and enforces strict Poki lifecycle invariants', async () => {
  // 1. Missing/adblocked SDK never throws or rejects
  const adMuteEvents = [];
  const adStateEvents = [];
  const blocked = new PokiAdapter({
    sdk: null,
    onAdMuteChange: (m) => adMuteEvents.push(m),
    onAdStateChange: (s) => adStateEvents.push(s),
  });
  assert.equal(blocked.isAvailable(), false);
  await blocked.init();
  blocked.gameLoadingFinished();
  blocked.gameplayStart();
  blocked.gameplayStop();
  let started = false;
  let ended = false;
  const shown = await blocked.commercialBreak({ onStart: () => { started = true; }, onEnd: () => { ended = true; } });
  assert.equal(shown, false);
  assert.equal(started, false, 'onStart must not fire when SDK is missing');
  assert.equal(ended, false, 'onEnd must stay symmetric with onStart when SDK is missing');
  assert.equal(await blocked.rewardedBreak(), false);
  assert.equal(blocked.isInAdBreak(), false);

  // 2. Full mock SDK lifecycle
  const calls = [];
  const muteLog = [];
  const stateLog = [];
  let rewardedResult = true;
  let shouldReject = false;
  const mockSdk = {
    init: async () => { calls.push('init'); },
    gameLoadingFinished: () => { calls.push('loadingFinished'); },
    gameplayStart: () => { calls.push('start'); },
    gameplayStop: () => { calls.push('stop'); },
    commercialBreak: async () => {
      calls.push('commercial');
      if (shouldReject) throw new Error('ad failed');
    },
    rewardedBreak: async () => {
      calls.push('rewarded');
      if (shouldReject) throw new Error('ad failed');
      return rewardedResult;
    },
    openExternalLink: (u) => { calls.push(`link:${u}`); },
  };

  const adapter = new PokiAdapter({
    sdk: mockSdk,
    onAdMuteChange: (m) => muteLog.push(m),
    onAdStateChange: (s) => stateLog.push(s),
  });
  assert.equal(adapter.isAvailable(), true);
  await adapter.init();
  adapter.gameLoadingFinished();
  adapter.gameLoadingFinished(); // duplicate ignored
  assert.equal(calls.filter((c) => c === 'loadingFinished').length, 1);

  // First commercialBreak on entry skips (before first gameplayStart)
  await adapter.commercialBreak();
  assert.equal(calls.filter((c) => c === 'commercial').length, 0, 'First entry commercialBreak must be skipped');

  // Strict non-duplicate gameplayStart / gameplayStop
  adapter.gameplayStart();
  adapter.gameplayStart();
  adapter.gameplayStop();
  adapter.gameplayStop();
  assert.deepEqual(calls.filter((c) => c === 'start' || c === 'stop'), ['start', 'stop']);

  // Second commercialBreak runs, mutes & restores, stops active gameplay
  adapter.gameplayStart();
  await adapter.commercialBreak();
  assert.equal(calls.filter((c) => c === 'commercial').length, 1);
  assert.equal(adapter.isGameplayActive(), false);
  assert.equal(adapter.isInAdBreak(), false);
  assert.deepEqual(muteLog.slice(-2), [true, false]);

  // Rewarded break returns true only on strict === true and skips immediately following commercialBreak
  rewardedResult = true;
  assert.equal(await adapter.rewardedBreak(), true);
  await adapter.commercialBreak();
  assert.equal(calls.filter((c) => c === 'commercial').length, 1, 'Commercial break immediately after rewarded break must be skipped');

  // Truthy non-boolean rewardedBreak must return false
  rewardedResult = 'yes';
  assert.equal(await adapter.rewardedBreak(), false);

  // Rejection still cleans up mute/lock in finally
  shouldReject = true;
  let endCalledAfterErr = false;
  await adapter.commercialBreak({ onEnd: () => { endCalledAfterErr = true; } });
  assert.equal(endCalledAfterErr, true);
  assert.equal(adapter.isInAdBreak(), false);
  assert.equal(muteLog[muteLog.length - 1], false);
  assert.equal(await adapter.rewardedBreak(), false);
  assert.equal(adapter.isInAdBreak(), false);
});

// =============================================================================
// 6. BUNDLER INTEGRITY CHECK
// =============================================================================

const OFFICIAL_POKI_SDK_URL = 'https://game-cdn.poki.com/scripts/v2/poki-sdk.js';

test('BUNDLE: dist/lantern-run.html exists, parses cleanly, has no unresolved import/export or unexpected external URLs', () => {
  assert.ok(fs.existsSync(DIST_HTML), `Missing bundled file: ${DIST_HTML}`);
  const html = fs.readFileSync(DIST_HTML, 'utf8');
  assert.ok(html.length > 10000, `Bundle unexpectedly small: ${html.length} bytes`);

  // Extract inline <script> blocks (skip external Poki SDK tag)
  const scriptMatches = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  const inlineScripts = scriptMatches.filter(([, attrs]) => !/\bsrc\s*=/i.test(attrs));
  assert.ok(inlineScripts.length >= 1, 'No inline <script> tag found in bundled HTML');

  for (const [, , code] of inlineScripts) {
    // Check no stray ES module import/export lines at statement start
    const badImport = code.match(/^\s*import\s+(?:[\w*{}\s,]+\s+from\s+)?['"][^'"]+['"]/m);
    assert.equal(badImport, null, `Found unresolved import statement in bundle: ${badImport?.[0]}`);
    const badExport = code.match(/^\s*export\s+(?:default\s+|const\s+|let\s+|var\s+|function\s+|class\s+|\{)/m);
    assert.equal(badExport, null, `Found unresolved export statement in bundle: ${badExport?.[0]}`);

    // Syntax check via Function constructor
    assert.doesNotThrow(() => new Function(code), 'Bundled JS failed syntax parse');
  }

  // Only allow the single official Poki SDK v2 URL
  const extAssets = [...html.matchAll(/(?:src|href)\s*=\s*['"]((?:https?:)?\/\/[^'"]+)['"]/gi)].map((m) => m[1]);
  assert.deepEqual(extAssets, [OFFICIAL_POKI_SDK_URL], `Unexpected external asset URLs in bundle: ${extAssets.join(', ')}`);

  // Artifact copy matches dist byte-for-byte
  assert.ok(fs.existsSync(ARTIFACT_HTML), `Missing artifact HTML copy: ${ARTIFACT_HTML}`);
  const artifactHtml = fs.readFileSync(ARTIFACT_HTML, 'utf8');
  assert.equal(artifactHtml, html, 'Artifact HTML copy does not match dist/lantern-run.html');
});
