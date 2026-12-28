/**
 * Atmospheric Canvas 2D renderer for Lantern Run.
 * Pure drawing layer: never mutates the snapshot passed to render().
 */

import { WORLD } from './constants.js';

const LR_DEFAULT_THEME = {
  skyTop: '#242246',
  skyMid: '#583f69',
  skyBottom: '#d98a6c',
  horizonGlow: '#ffd4a3',
  mountainFar: '#3d3054',
  mountainNear: '#27203a',
  cloudColor: '#f5ccb0',
  sunColor: '#ffe7be',
  sunX: 0.72,
  sunY: 0.34,
  groundTop: '#d7a96d',
  groundFill: '#221c33',
  groundEdge: '#473a5e',
  accent: '#ffcf6b',
  starAlpha: 0.45,
};

function lrClamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}

function lrHash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function lrParseHex(color) {
  if (typeof color !== 'string') return null;
  const trimmed = color.trim();
  if (!trimmed.startsWith('#')) return null;
  const hex = trimmed.slice(1);
  if (hex.length === 3) {
    const r = parseInt(hex[0] + hex[0], 16);
    const g = parseInt(hex[1] + hex[1], 16);
    const b = parseInt(hex[2] + hex[2], 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return [r, g, b];
  }
  if (hex.length === 6) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
    return [r, g, b];
  }
  return null;
}

function lrRoundRect(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export class GameRenderer {
  /**
   * @param {HTMLCanvasElement} canvas
   */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.viewWidth = WORLD.WIDTH;
    this.viewHeight = WORLD.HEIGHT;
    this.cssWidth = WORLD.WIDTH;
    this.cssHeight = WORLD.HEIGHT;
    this.dpr = 1;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    this._rgbaCache = new Map();
    this._stars = this._buildStars(72);
    this._clouds = this._buildClouds(9);
    this._motes = this._buildMotes(34);
    this._farRidge = this._buildRidge(28, 17, 0.34, 0.54);
    this._nearRidge = this._buildRidge(24, 53, 0.22, 0.39);
  }

  /**
   * Resize backing store and compute crisp uniform scale + centering offsets.
   * @param {number} cssWidth
   * @param {number} cssHeight
   * @param {number} [dpr=1]
   */
  resize(cssWidth, cssHeight, dpr = 1) {
    const safeW = Number.isFinite(cssWidth) && cssWidth > 0 ? cssWidth : this.viewWidth;
    const safeH = Number.isFinite(cssHeight) && cssHeight > 0 ? cssHeight : this.viewHeight;
    const safeDpr = Number.isFinite(dpr) && dpr > 0 ? lrClamp(dpr, 1, 2) : 1;

    this.cssWidth = safeW;
    this.cssHeight = safeH;
    this.dpr = safeDpr;

    if (this.canvas) {
      const targetW = Math.max(1, Math.round(safeW * safeDpr));
      const targetH = Math.max(1, Math.round(safeH * safeDpr));
      if (this.canvas.width !== targetW) this.canvas.width = targetW;
      if (this.canvas.height !== targetH) this.canvas.height = targetH;
    }

    const scaleX = safeW / this.viewWidth;
    const scaleY = safeH / this.viewHeight;
    this.scale = Math.min(scaleX, scaleY);
    this.offsetX = (safeW - this.viewWidth * this.scale) * 0.5;
    this.offsetY = (safeH - this.viewHeight * this.scale) * 0.5;
  }

  /**
   * Release cached resources.
   */
  dispose() {
    this._rgbaCache.clear();
    this.ctx = null;
    this.canvas = null;
  }

  /**
   * Pure read-only render pass.
   * @param {Record<string, any> | null} snapshot
   */
  render(snapshot) {
    const ctx = this.ctx;
    if (!ctx) return;

    const theme = { ...LR_DEFAULT_THEME, ...(snapshot?.theme || {}) };
    const t = Number.isFinite(snapshot?.time) ? snapshot.time : 0;

    ctx.save();
    // Map drawing coords to CSS pixels
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // 1. Full-bleed atmospheric sky across entire viewport (never black bars!)
    this._drawFullBleedSky(ctx, theme, t);

    if (!snapshot) {
      this._drawFallbackMountains(ctx, theme, t);
      this._drawVignette(ctx, 0.3);
      ctx.restore();
      return;
    }

    const cam = snapshot.camera || { x: 0, y: 0, shakeX: 0, shakeY: 0 };
    const camX = (Number.isFinite(cam.x) ? cam.x : 0) + (Number.isFinite(cam.shakeX) ? cam.shakeX : 0);
    const camY = (Number.isFinite(cam.y) ? cam.y : 0) + (Number.isFinite(cam.shakeY) ? cam.shakeY : 0);
    const worldW = Number.isFinite(snapshot.worldWidth) ? snapshot.worldWidth : this.viewWidth;
    const worldH = Number.isFinite(snapshot.worldHeight) ? snapshot.worldHeight : this.viewHeight;

    // 2. Full-width parallax clouds & distant mountain silhouettes anchored nicely to virtual horizon
    this._drawParallaxLayers(ctx, theme, t, camX, camY);

    // 3. Enter virtual 960x540 camera space (unclipped horizontally so wide screens feel expansive!)
    ctx.save();
    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);

    // Subtle soft atmospheric mist below virtual bottom if viewport is taller than 16:9
    if (this.offsetY > 1) {
      const bottomExtend = this.cssHeight / this.scale - this.viewHeight;
      const mistGrad = ctx.createLinearGradient(0, this.viewHeight - 40, 0, this.viewHeight + bottomExtend);
      mistGrad.addColorStop(0, this._rgba(theme.mountainNear, 0));
      mistGrad.addColorStop(0.28, this._rgba(theme.mountainNear, 0.7));
      mistGrad.addColorStop(1, this._rgba(theme.groundFill, 0.96));
      ctx.fillStyle = mistGrad;
      ctx.fillRect(-this.offsetX / this.scale, this.viewHeight - 40, this.cssWidth / this.scale, bottomExtend + 60);
    }

    ctx.translate(-camX, -camY);

    // 4. World-space subtle ambient light & dust motes behind entities
    this._drawAmbientMotes(ctx, theme, t, camX, camY);

    // 5. Moving platform guide rails (behind platforms)
    const movingPlatforms = Array.isArray(snapshot.movingPlatforms) ? snapshot.movingPlatforms : [];
    for (let i = 0; i < movingPlatforms.length; i++) {
      this._drawMovingPlatformRail(ctx, movingPlatforms[i], theme, t);
    }

    // 6. Spikes (drawn before solid lips slightly recessed so bases seat cleanly)
    const spikes = Array.isArray(snapshot.spikes) ? snapshot.spikes : [];
    for (let i = 0; i < spikes.length; i++) {
      this._drawSpike(ctx, spikes[i], theme, t);
    }

    // 7. Ground solids
    const solids = Array.isArray(snapshot.solids) ? snapshot.solids : [];
    for (let i = 0; i < solids.length; i++) {
      this._drawSolid(ctx, solids[i], theme, t);
    }

    // 8. One-way pass-through ledges
    const oneWays = Array.isArray(snapshot.oneWays) ? snapshot.oneWays : [];
    for (let i = 0; i < oneWays.length; i++) {
      this._drawOneWay(ctx, oneWays[i], theme);
    }

    // 9. Crumbling platforms
    const crumbling = Array.isArray(snapshot.crumblingPlatforms) ? snapshot.crumblingPlatforms : [];
    for (let i = 0; i < crumbling.length; i++) {
      this._drawCrumblingPlatform(ctx, crumbling[i], theme, t);
    }

    // 10. Moving platforms
    for (let i = 0; i < movingPlatforms.length; i++) {
      this._drawMovingPlatform(ctx, movingPlatforms[i], theme, t);
    }

    // 11. Bounce pads
    const bouncePads = Array.isArray(snapshot.bouncePads) ? snapshot.bouncePads : [];
    for (let i = 0; i < bouncePads.length; i++) {
      this._drawBouncePad(ctx, bouncePads[i], theme, t);
    }

    // 12. Checkpoints & Exit shrine
    const checkpointsEnabled = snapshot.checkpointsEnabled !== false;
    const checkpoints = Array.isArray(snapshot.checkpoints) ? snapshot.checkpoints : [];
    for (let i = 0; i < checkpoints.length; i++) {
      this._drawCheckpoint(ctx, checkpoints[i], theme, t, checkpointsEnabled);
    }

    if (snapshot.exit) {
      this._drawExitShrine(ctx, snapshot.exit, theme, t, Boolean(snapshot.allLanternsCollected));
    }

    // 13. Collectible paper lanterns
    const lanterns = Array.isArray(snapshot.lanterns) ? snapshot.lanterns : [];
    for (let i = 0; i < lanterns.length; i++) {
      this._drawLantern(ctx, lanterns[i], theme, t, i);
    }

    // 14. Patrolling ember wisps
    const wisps = Array.isArray(snapshot.wisps) ? snapshot.wisps : [];
    for (let i = 0; i < wisps.length; i++) {
      this._drawWisp(ctx, wisps[i], theme, t, i);
    }

    // 15. Player traveler (trail -> scarf -> body -> optional shield aura)
    if (snapshot.player) {
      this._drawPlayer(
        ctx,
        snapshot.player,
        theme,
        t,
        solids,
        oneWays,
        movingPlatforms,
        crumbling,
        snapshot.shields
      );
    }

    // 16. Particles
    const particles = Array.isArray(snapshot.particles) ? snapshot.particles : [];
    this._drawParticles(ctx, particles);

    // 17. Floating popups
    const popups = Array.isArray(snapshot.popups) ? snapshot.popups : [];
    this._drawPopups(ctx, popups);

    // 18. Gentle boundary mist walls on very far edges of world
    this._drawWorldEdgeGlow(ctx, worldW, worldH, theme);

    ctx.restore(); // Exit virtual world space

    // 19. Subtle warm atmospheric screen vignette
    this._drawVignette(ctx, 0.28);

    // 20. Impact flash & scene transition fades
    const flashAlpha = Number.isFinite(snapshot.flashAlpha) ? lrClamp(snapshot.flashAlpha, 0, 1) : 0;
    if (flashAlpha > 0.002) {
      ctx.fillStyle = this._rgba(theme.horizonGlow, flashAlpha * 0.48);
      ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
    }

    const transitionAlpha = Number.isFinite(snapshot.transitionAlpha)
      ? lrClamp(snapshot.transitionAlpha, 0, 1)
      : 0;
    if (transitionAlpha > 0.002) {
      ctx.fillStyle = this._rgba(theme.skyTop, transitionAlpha * 0.94);
      ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
    }

    ctx.restore();
  }

  _rgba(color, alpha) {
    const a = lrClamp(alpha, 0, 1);
    const key = `${color}|${Math.round(a * 100)}`;
    const cached = this._rgbaCache.get(key);
    if (cached) return cached;

    const rgb = lrParseHex(color);
    const out = rgb ? `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a.toFixed(3)})` : color;
    if (this._rgbaCache.size < 400) {
      this._rgbaCache.set(key, out);
    }
    return out;
  }

  _buildStars(count) {
    const stars = [];
    for (let i = 0; i < count; i++) {
      stars.push({
        x: lrHash(i * 3.1 + 1),
        y: lrHash(i * 5.7 + 2) * 0.64,
        r: 0.7 + lrHash(i * 7.3 + 3) * 1.65,
        phase: lrHash(i * 11.1 + 4) * Math.PI * 2,
        speed: 0.8 + lrHash(i * 13.9 + 5) * 1.8,
        warm: lrHash(i * 17.3 + 6) > 0.68,
      });
    }
    return stars;
  }

  _buildClouds(count) {
    const clouds = [];
    for (let i = 0; i < count; i++) {
      const puffs = 3 + Math.floor(lrHash(i * 4.7) * 3);
      const puffData = [];
      for (let p = 0; p < puffs; p++) {
        const frac = puffs === 1 ? 0 : (p / (puffs - 1)) - 0.5;
        puffData.push({
          ox: frac * (85 + lrHash(i * 11 + p) * 32),
          oy: (1 - Math.abs(frac) * 1.6) * -10 + (lrHash(i * 17 + p) - 0.5) * 6,
          rx: 34 + (1 - Math.abs(frac)) * 28 + lrHash(i * 23 + p) * 14,
          ry: 13 + (1 - Math.abs(frac)) * 11,
        });
      }
      clouds.push({
        x: lrHash(i * 9.3) * 1.4,
        y: 0.14 + lrHash(i * 15.7) * 0.34,
        speed: 6 + lrHash(i * 21.1) * 10,
        alpha: 0.14 + lrHash(i * 27.3) * 0.18,
        scale: 0.7 + lrHash(i * 31.7) * 0.75,
        puffs: puffData,
      });
    }
    return clouds;
  }

  _buildMotes(count) {
    const motes = [];
    for (let i = 0; i < count; i++) {
      motes.push({
        x: lrHash(i * 8.1 + 101) * 1600,
        y: lrHash(i * 12.7 + 202) * 540,
        r: 1.0 + lrHash(i * 6.3 + 303) * 2.0,
        speedX: 4 + lrHash(i * 19.1 + 404) * 10,
        bobAmp: 8 + lrHash(i * 23.7 + 505) * 18,
        bobFreq: 0.4 + lrHash(i * 29.3 + 606) * 0.8,
        phase: lrHash(i * 37.9 + 707) * Math.PI * 2,
      });
    }
    return motes;
  }

  _buildRidge(segments, seed, minH, maxH) {
    const pts = [];
    for (let i = 0; i <= segments; i++) {
      const h1 = lrHash(seed + i * 1.73);
      const h2 = lrHash(seed * 2 + i * 0.61);
      const val = minH + (maxH - minH) * (h1 * 0.62 + h2 * 0.38);
      pts.push(val);
    }
    return pts;
  }

  _drawFullBleedSky(ctx, theme, t) {
    const w = this.cssWidth;
    const h = this.cssHeight;

    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    skyGrad.addColorStop(0, theme.skyTop);
    skyGrad.addColorStop(0.52, theme.skyMid);
    skyGrad.addColorStop(1, theme.skyBottom);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // Horizon warm wash anchored around virtual canvas bottom-center
    const horizonY = this.offsetY + this.viewHeight * this.scale * 0.82;
    const hGlow = ctx.createRadialGradient(w * 0.5, horizonY, 20, w * 0.5, horizonY, Math.max(w, h) * 0.68);
    hGlow.addColorStop(0, this._rgba(theme.horizonGlow, 0.34));
    hGlow.addColorStop(0.55, this._rgba(theme.horizonGlow, 0.1));
    hGlow.addColorStop(1, this._rgba(theme.horizonGlow, 0));
    ctx.fillStyle = hGlow;
    ctx.fillRect(0, 0, w, h);

    // Twinkling stars
    const starAlpha = Number.isFinite(theme.starAlpha) ? lrClamp(theme.starAlpha, 0, 1) : 0;
    if (starAlpha > 0.01) {
      for (let i = 0; i < this._stars.length; i++) {
        const s = this._stars[i];
        const twinkle = 0.45 + 0.55 * Math.sin(t * s.speed + s.phase);
        const a = starAlpha * twinkle;
        if (a <= 0.02) continue;
        const sx = s.x * w;
        const sy = s.y * h;
        ctx.fillStyle = s.warm ? this._rgba(theme.sunColor, a) : `rgba(244,247,255,${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ctx.fill();

        if (s.r > 1.8 && twinkle > 0.78) {
          ctx.strokeStyle = this._rgba(theme.sunColor, a * 0.55);
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(sx - s.r * 2.1, sy);
          ctx.lineTo(sx + s.r * 2.1, sy);
          ctx.moveTo(sx, sy - s.r * 2.1);
          ctx.lineTo(sx, sy + s.r * 2.1);
          ctx.stroke();
        }
      }
    }

    // Glowing sun / moon disc positioned in virtual frame mapped to screen
    const sunX = this.offsetX + (Number.isFinite(theme.sunX) ? theme.sunX : 0.72) * this.viewWidth * this.scale;
    const sunY = this.offsetY + (Number.isFinite(theme.sunY) ? theme.sunY : 0.34) * this.viewHeight * this.scale;
    const sunR = Math.max(24, 42 * this.scale);
    const pulse = 1 + Math.sin(t * 0.55) * 0.03;

    const haloOuter = ctx.createRadialGradient(sunX, sunY, sunR * 0.6, sunX, sunY, sunR * 5.2 * pulse);
    haloOuter.addColorStop(0, this._rgba(theme.sunColor, 0.42));
    haloOuter.addColorStop(0.32, this._rgba(theme.horizonGlow, 0.16));
    haloOuter.addColorStop(1, this._rgba(theme.horizonGlow, 0));
    ctx.fillStyle = haloOuter;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 5.2 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Inner luminous ring
    const discGrad = ctx.createRadialGradient(sunX - sunR * 0.18, sunY - sunR * 0.18, sunR * 0.1, sunX, sunY, sunR);
    discGrad.addColorStop(0, '#fffaf0');
    discGrad.addColorStop(0.65, theme.sunColor);
    discGrad.addColorStop(1, this._rgba(theme.horizonGlow, 0.92));
    ctx.fillStyle = discGrad;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawFallbackMountains(ctx, theme, t) {
    this._drawParallaxLayers(ctx, theme, t, 0, 0);
  }

  _drawParallaxLayers(ctx, theme, t, camX, camY) {
    const w = this.cssWidth;
    const h = this.cssHeight;
    const vScale = Math.max(0.65, this.scale);

    // Slow drifting layered clouds (single unified path per cloud: no overlapping oval seams)
    for (let i = 0; i < this._clouds.length; i++) {
      const c = this._clouds[i];
      const span = w + 380 * vScale;
      const rawX = c.x * span + t * c.speed * vScale - camX * 0.06 * vScale;
      const cx = ((rawX % span) + span) % span - 190 * vScale;
      const cy = this.offsetY + c.y * this.viewHeight * this.scale - camY * 0.03 * vScale;

      const s = c.scale * vScale;
      const cloudTop = cy - 30 * s;
      const cloudBot = cy + 20 * s;
      const grad = ctx.createLinearGradient(0, cloudTop, 0, cloudBot);
      grad.addColorStop(0, this._rgba(theme.cloudColor, c.alpha * 0.92));
      grad.addColorStop(0.68, this._rgba(theme.cloudColor, c.alpha * 0.56));
      grad.addColorStop(1, this._rgba(theme.cloudColor, c.alpha * 0.08));

      ctx.fillStyle = grad;
      ctx.beginPath();
      for (let p = 0; p < c.puffs.length; p++) {
        const pf = c.puffs[p];
        const px = cx + pf.ox * s;
        const py = cy + pf.oy * s;
        const rx = pf.rx * s;
        const ry = pf.ry * s;
        ctx.moveTo(px + rx, py);
        ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
      }
      ctx.fill('nonzero');
    }

    // Far parallax mountain ridge
    const baseY = Math.min(h, this.offsetY + this.viewHeight * this.scale);
    this._drawMountainRidge(ctx, this._farRidge, theme.mountainFar, baseY, 0.09, camX, 240 * vScale, 0.85, theme.horizonGlow, 0.16);

    // Atmospheric haze veil between mountain ridges
    const hazeGrad = ctx.createLinearGradient(0, baseY - 220 * vScale, 0, baseY + 30 * vScale);
    hazeGrad.addColorStop(0, this._rgba(theme.horizonGlow, 0));
    hazeGrad.addColorStop(0.75, this._rgba(theme.horizonGlow, 0.13));
    hazeGrad.addColorStop(1, this._rgba(theme.mountainNear, 0.25));
    ctx.fillStyle = hazeGrad;
    ctx.fillRect(0, baseY - 220 * vScale, w, 250 * vScale);

    // Near parallax mountain ridge
    this._drawMountainRidge(ctx, this._nearRidge, theme.mountainNear, baseY, 0.19, camX, 175 * vScale, 0.94, theme.horizonGlow, 0.07);
  }

  _drawMountainRidge(ctx, ridge, color, baseY, parallax, camX, heightScale, alpha, rimColor, rimAlpha) {
    const w = this.cssWidth;
    const h = this.cssHeight;
    const count = ridge.length - 1;
    const tileW = Math.max(w * 1.4, 1500 * this.scale);
    const stepW = tileW / count;
    const scroll = ((camX * parallax * this.scale) % tileW + tileW) % tileW;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, h + 10);

    const startX = -scroll - stepW;
    for (let repeat = 0; repeat < 3; repeat++) {
      const originX = startX + repeat * tileW;
      for (let i = 0; i <= count; i++) {
        const px = originX + i * stepW;
        const py = baseY - ridge[i] * heightScale;
        if (repeat === 0 && i === 0) {
          ctx.lineTo(px, py);
        } else {
          ctx.lineTo(px, py);
        }
      }
    }

    ctx.lineTo(w + tileW, h + 10);
    ctx.closePath();
    ctx.fillStyle = this._rgba(color, alpha);
    ctx.fill();

    // Soft atmospheric ridge rim highlight
    ctx.strokeStyle = this._rgba(rimColor, rimAlpha);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let repeat = 0; repeat < 3; repeat++) {
      const originX = startX + repeat * tileW;
      for (let i = 0; i <= count; i++) {
        const px = originX + i * stepW;
        const py = baseY - ridge[i] * heightScale;
        if (repeat === 0 && i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawAmbientMotes(ctx, theme, t, camX, camY) {
    for (let i = 0; i < this._motes.length; i++) {
      const m = this._motes[i];
      const worldX = m.x + t * m.speedX;
      const mx = camX + (((worldX - camX * 0.45) % 1080) + 1080) % 1080 - 60;
      const my = camY + (((m.y + Math.sin(t * m.bobFreq + m.phase) * m.bobAmp) % 540) + 540) % 540;
      const pulse = 0.28 + 0.52 * Math.sin(t * 1.4 + m.phase);
      if (pulse <= 0.12) continue;

      ctx.fillStyle = this._rgba(theme.horizonGlow, pulse * 0.42);
      ctx.beginPath();
      ctx.arc(mx, my, m.r * 1.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = this._rgba('#fff7e6', pulse * 0.65);
      ctx.beginPath();
      ctx.arc(mx, my, m.r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawSolid(ctx, s, theme, t) {
    if (!s || !(s.w > 0) || !(s.h > 0)) return;
    const x = s.x;
    const y = s.y;
    const w = s.w;
    const h = s.h;

    ctx.save();
    lrRoundRect(ctx, x, y, w, h, 3);
    ctx.clip();

    // Base rich stone body gradient
    const fillGrad = ctx.createLinearGradient(0, y, 0, y + Math.min(h, 240));
    fillGrad.addColorStop(0, this._rgba(theme.groundEdge, 1));
    fillGrad.addColorStop(0.24, theme.groundFill);
    fillGrad.addColorStop(1, '#120f1c');
    ctx.fillStyle = fillGrad;
    ctx.fillRect(x, y, w, h);

    // Subtle world-space stone masonry pattern (seamless across touching blocks)
    const rowH = 26;
    const startRow = Math.floor(y / rowH);
    const endRow = Math.ceil((y + h) / rowH);
    ctx.lineWidth = 1;
    for (let r = startRow; r < endRow; r++) {
      const ry = r * rowH;
      const offset = (r % 2 === 0) ? 0 : 22;
      const colW = 44;
      const startCol = Math.floor((x - offset) / colW);
      const endCol = Math.ceil((x + w - offset) / colW);
      for (let c = startCol; c < endCol; c++) {
        const bx = c * colW + offset;
        const hash = lrHash(r * 31.7 + c * 17.3);
        if (hash > 0.35) {
          ctx.fillStyle = hash > 0.72
            ? this._rgba(theme.groundEdge, 0.22)
            : 'rgba(10, 8, 18, 0.22)';
          ctx.fillRect(bx + 2, ry + 2, colW - 4, rowH - 4);
        }
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.24)';
        ctx.strokeRect(bx + 0.5, ry + 0.5, colW, rowH);
      }
    }

    // Lush glowing top turf/stone cap
    const capH = Math.min(h, 11);
    const capGrad = ctx.createLinearGradient(0, y, 0, y + capH);
    capGrad.addColorStop(0, theme.groundTop);
    capGrad.addColorStop(1, this._rgba(theme.groundEdge, 0.92));
    ctx.fillStyle = capGrad;
    ctx.fillRect(x, y, w, capH);

    // Bright specular rim highlight along very top edge
    ctx.fillStyle = this._rgba(theme.horizonGlow, 0.58);
    ctx.fillRect(x + 2, y, Math.max(0, w - 4), 2.4);

    // Subtle side edge bevels
    ctx.fillStyle = this._rgba(theme.groundTop, 0.16);
    ctx.fillRect(x, y + capH, 2.5, Math.max(0, h - capH));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fillRect(x + w - 2.5, y + capH, 2.5, Math.max(0, h - capH));

    // Tiny decorative bottom trim if thin floating stone block
    if (h <= 96) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      ctx.fillRect(x, y + h - 4, w, 4);
    }

    ctx.restore();

    // Subtle crisp outer border for figure-ground clarity
    ctx.strokeStyle = this._rgba(theme.groundEdge, 0.65);
    ctx.lineWidth = 1;
    lrRoundRect(ctx, x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1), 3);
    ctx.stroke();

    // Delicate swaying grass tufts / moss accents along exposed top edge
    if (w >= 48) {
      const tuftStep = 34;
      const start = Math.floor(x / tuftStep) * tuftStep + 14;
      ctx.strokeStyle = this._rgba(theme.groundTop, 0.85);
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      for (let gx = start; gx < x + w - 10; gx += tuftStep) {
        if (gx < x + 10) continue;
        const hVal = lrHash(gx * 0.37 + y * 0.19);
        if (hVal < 0.38) continue;
        const sway = Math.sin(t * 2.1 + gx * 0.08) * 1.4;
        const bladeH = 4 + hVal * 5;
        ctx.beginPath();
        ctx.moveTo(gx, y + 1);
        ctx.quadraticCurveTo(gx + sway, y - bladeH * 0.6, gx + sway * 1.4 - 1.5, y - bladeH);
        ctx.moveTo(gx + 3, y + 1);
        ctx.quadraticCurveTo(gx + 3 + sway * 0.8, y - bladeH * 0.5, gx + 4.5 + sway, y - bladeH * 0.78);
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
    }
  }

  _drawOneWay(ctx, plat, theme) {
    if (!plat || !(plat.w > 0)) return;
    const x = plat.x;
    const y = plat.y;
    const w = plat.w;
    const deckH = Math.min(Math.max(10, plat.h || 12), 14);

    // Subtle wooden support brackets underneath
    ctx.strokeStyle = this._rgba(theme.groundEdge, 0.9);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    if (w >= 44) {
      ctx.moveTo(x + 10, y + deckH - 1);
      ctx.lineTo(x + 18, y + deckH + 9);
      ctx.moveTo(x + w - 10, y + deckH - 1);
      ctx.lineTo(x + w - 18, y + deckH + 9);
    } else {
      ctx.moveTo(x + w * 0.5, y + deckH - 1);
      ctx.lineTo(x + w * 0.5, y + deckH + 7);
    }
    ctx.stroke();

    // Soft drop shadow
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    lrRoundRect(ctx, x + 2, y + 4, w - 4, deckH, 3);
    ctx.fill();

    // Plank deck body
    const deckGrad = ctx.createLinearGradient(0, y, 0, y + deckH);
    deckGrad.addColorStop(0, theme.groundTop);
    deckGrad.addColorStop(0.55, this._rgba(theme.groundEdge, 0.95));
    deckGrad.addColorStop(1, '#20182d');
    ctx.fillStyle = deckGrad;
    lrRoundRect(ctx, x, y, w, deckH, 3);
    ctx.fill();

    // Top highlight line to signal solid top surface
    ctx.fillStyle = this._rgba(theme.horizonGlow, 0.72);
    ctx.fillRect(x + 3, y + 1, Math.max(0, w - 6), 2);

    // Subtle plank joints & brass rivets
    ctx.fillStyle = this._rgba(theme.accent, 0.75);
    ctx.beginPath();
    ctx.arc(x + 6, y + deckH * 0.55, 1.5, 0, Math.PI * 2);
    ctx.arc(x + w - 6, y + deckH * 0.55, 1.5, 0, Math.PI * 2);
    ctx.fill();

    if (w > 70) {
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      ctx.lineWidth = 1;
      for (let px = x + 36; px < x + w - 20; px += 36) {
        ctx.beginPath();
        ctx.moveTo(px, y + 2);
        ctx.lineTo(px, y + deckH - 1);
        ctx.stroke();
      }
    }
  }

  _drawMovingPlatformRail(ctx, mp, theme, t) {
    if (!mp) return;
    const w = mp.w || 64;
    const h = mp.h || 18;
    const sx = Number.isFinite(mp.startX)
      ? mp.startX
      : Number.isFinite(mp.origX)
      ? mp.origX
      : Number.isFinite(mp.ax)
      ? mp.ax
      : null;
    const sy = Number.isFinite(mp.startY)
      ? mp.startY
      : Number.isFinite(mp.origY)
      ? mp.origY
      : Number.isFinite(mp.ay)
      ? mp.ay
      : null;
    const ex = Number.isFinite(mp.endX) ? mp.endX : null;
    const ey = Number.isFinite(mp.endY) ? mp.endY : null;

    if (sx === null || sy === null || ex === null || ey === null) return;
    const x1 = sx + w * 0.5;
    const y1 = sy + h * 0.5;
    const x2 = ex + w * 0.5;
    const y2 = ey + h * 0.5;
    if (Math.hypot(x2 - x1, y2 - y1) < 2) return;

    ctx.save();
    ctx.strokeStyle = this._rgba(theme.accent, 0.28);
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 7]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Endpoint diamond ticks
    const pulse = 0.7 + 0.3 * Math.sin(t * 2.5);
    const drawTick = (tx, ty) => {
      ctx.fillStyle = this._rgba(theme.accent, 0.55 * pulse);
      ctx.beginPath();
      ctx.moveTo(tx, ty - 4.5);
      ctx.lineTo(tx + 4.5, ty);
      ctx.lineTo(tx, ty + 4.5);
      ctx.lineTo(tx - 4.5, ty);
      ctx.closePath();
      ctx.fill();
    };
    drawTick(x1, y1);
    drawTick(x2, y2);
    ctx.restore();
  }

  _drawMovingPlatform(ctx, mp, theme, t) {
    if (!mp || !(mp.w > 0) || !(mp.h > 0)) return;
    const { x, y, w, h } = mp;

    // Soft glowing aura underneath
    const glowGrad = ctx.createRadialGradient(x + w * 0.5, y + h, 4, x + w * 0.5, y + h, w * 0.55);
    glowGrad.addColorStop(0, this._rgba(theme.accent, 0.26));
    glowGrad.addColorStop(1, this._rgba(theme.accent, 0));
    ctx.fillStyle = glowGrad;
    ctx.fillRect(x - 16, y + h - 4, w + 32, 26);

    // Metallic/stone chassis
    const bodyGrad = ctx.createLinearGradient(0, y, 0, y + h);
    bodyGrad.addColorStop(0, '#4a4368');
    bodyGrad.addColorStop(0.45, '#2b243f');
    bodyGrad.addColorStop(1, '#181427');
    ctx.fillStyle = bodyGrad;
    lrRoundRect(ctx, x, y, w, h, 4);
    ctx.fill();

    // Top landing rim
    ctx.fillStyle = this._rgba(theme.horizonGlow, 0.85);
    ctx.fillRect(x + 4, y + 1, Math.max(0, w - 8), 2.5);

    // Warm glowing energy core bar
    const pulse = 0.72 + 0.28 * Math.sin(t * 4.2);
    ctx.fillStyle = this._rgba(theme.accent, 0.88 * pulse);
    lrRoundRect(ctx, x + 10, y + h * 0.5 - 2, Math.max(0, w - 20), 4, 2);
    ctx.fill();

    // Directional chevron indicator if velocity or per-frame displacement known
    const vx = Number.isFinite(mp.vx) ? mp.vx : Number.isFinite(mp.dx) ? mp.dx * 60 : 0;
    const vy = Number.isFinite(mp.vy) ? mp.vy : Number.isFinite(mp.dy) ? mp.dy * 60 : 0;
    if (Math.hypot(vx, vy) > 4) {
      const cx = x + w * 0.5;
      const cy = y + h * 0.5;
      const angle = Math.atan2(vy, vx);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.strokeStyle = '#fff9ec';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-2, -3.5);
      ctx.lineTo(2.5, 0);
      ctx.lineTo(-2, 3.5);
      ctx.stroke();
      ctx.restore();
    }

    // Crisp outline & brass end caps
    ctx.strokeStyle = this._rgba(theme.accent, 0.65);
    ctx.lineWidth = 1.2;
    lrRoundRect(ctx, x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1), 4);
    ctx.stroke();

    ctx.fillStyle = theme.accent;
    ctx.beginPath();
    ctx.arc(x + 6, y + h * 0.5, 2, 0, Math.PI * 2);
    ctx.arc(x + w - 6, y + h * 0.5, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawCrumblingPlatform(ctx, cp, theme, t) {
    if (!cp || !(cp.w > 0) || !(cp.h > 0)) return;
    const state = cp.state || 'idle';
    const { x, y, w, h } = cp;

    if (state === 'gone') {
      // Dashed ghost outline so player knows where it reforms
      ctx.save();
      ctx.strokeStyle = this._rgba(theme.horizonGlow, 0.34);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 5]);
      lrRoundRect(ctx, x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h - 2), 3);
      ctx.stroke();
      ctx.setLineDash([]);

      // Optional subtle respawn progress bar if timer & respawn present
      if (Number.isFinite(cp.timer) && Number.isFinite(cp.respawn) && cp.respawn > 0) {
        const progress = lrClamp(1 - cp.timer / cp.respawn, 0, 1);
        ctx.fillStyle = this._rgba(theme.accent, 0.25);
        ctx.fillRect(x + 4, y + h * 0.5 - 1.5, Math.max(0, (w - 8) * progress), 3);
      }
      ctx.restore();
      return;
    }

    const shaking = state === 'shaking' || state === 'cracking';
    const jx = shaking
      ? (Number.isFinite(cp.shakeX) ? cp.shakeX : Math.sin(t * 72 + x) * 2.4)
      : 0;
    const jy = shaking
      ? (Number.isFinite(cp.shakeY) ? cp.shakeY : Math.cos(t * 64 + y) * 1.1)
      : 0;
    const dx = x + jx;
    const dy = y + jy;

    ctx.save();
    // Cracked sandstone/amber block
    const grad = ctx.createLinearGradient(0, dy, 0, dy + h);
    grad.addColorStop(0, shaking ? '#e8a268' : '#b88565');
    grad.addColorStop(0.45, '#593d3f');
    grad.addColorStop(1, '#2a1d24');
    ctx.fillStyle = grad;
    lrRoundRect(ctx, dx, dy, w, h, 3);
    ctx.fill();

    // Top brittle edge
    ctx.fillStyle = this._rgba(shaking ? '#ffe09e' : theme.horizonGlow, shaking ? 0.85 : 0.48);
    ctx.fillRect(dx + 2, dy + 1, Math.max(0, w - 4), 2.5);

    // Distinct jagged crack fissures
    ctx.strokeStyle = shaking ? '#ffd27a' : '#1b1116';
    ctx.lineWidth = shaking ? 1.8 : 1.5;
    const cracks = Math.max(2, Math.floor(w / 24));
    for (let i = 1; i <= cracks; i++) {
      const cx = dx + (w * i) / (cracks + 1);
      ctx.beginPath();
      ctx.moveTo(cx - 2, dy + 1);
      ctx.lineTo(cx + 3, dy + h * 0.42);
      ctx.lineTo(cx - 3, dy + h * 0.78);
      ctx.lineTo(cx + 1, dy + h - 1);
      ctx.stroke();
    }

    ctx.strokeStyle = shaking ? this._rgba('#ffcf75', 0.9) : 'rgba(20, 12, 18, 0.7)';
    ctx.lineWidth = shaking ? 1.6 : 1;
    lrRoundRect(ctx, dx + 0.5, dy + 0.5, Math.max(0, w - 1), Math.max(0, h - 1), 3);
    ctx.stroke();
    ctx.restore();
  }

  _drawBouncePad(ctx, bp, theme, t) {
    if (!bp || !(bp.w > 0) || !(bp.h > 0)) return;
    const { x, y, w, h } = bp;
    const comp = Number.isFinite(bp.compression) ? lrClamp(bp.compression, 0, 1) : 0;
    const squash = comp * 6;
    const capY = y + squash;
    const pulse = 0.75 + 0.25 * Math.sin(t * 4.5);

    ctx.save();
    // Rising upward glow ripple
    const rippleY = ((t * 28) % 24);
    const rippleAlpha = (1 - rippleY / 24) * 0.34;
    ctx.strokeStyle = this._rgba(theme.accent, rippleAlpha);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(x + w * 0.5, y - rippleY, w * 0.42, 4, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Spring coils
    ctx.strokeStyle = '#c9b79c';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    const baseLine = y + h - 3;
    const sx = x + w * 0.3;
    const ex = x + w * 0.7;
    ctx.moveTo(sx, baseLine);
    ctx.lineTo(ex, (baseLine + capY + 6) * 0.5);
    ctx.lineTo(sx, capY + 6);
    ctx.stroke();

    // Recessed bronze base plate
    ctx.fillStyle = '#33283d';
    lrRoundRect(ctx, x + 2, y + h - 5, Math.max(0, w - 4), 5, 2);
    ctx.fill();

    // Glowing cushion/mushroom cap
    const capGlow = ctx.createRadialGradient(x + w * 0.5, capY + 4, 2, x + w * 0.5, capY + 4, w * 0.75);
    capGlow.addColorStop(0, this._rgba(theme.accent, 0.42 * pulse));
    capGlow.addColorStop(1, this._rgba(theme.accent, 0));
    ctx.fillStyle = capGlow;
    ctx.beginPath();
    ctx.arc(x + w * 0.5, capY + 4, w * 0.75, 0, Math.PI * 2);
    ctx.fill();

    const capW = w + comp * 6;
    const capX = x - comp * 3;
    const capGrad = ctx.createLinearGradient(0, capY, 0, capY + 9);
    capGrad.addColorStop(0, '#fff2c2');
    capGrad.addColorStop(0.5, theme.accent);
    capGrad.addColorStop(1, '#c96f32');
    ctx.fillStyle = capGrad;
    lrRoundRect(ctx, capX, capY, capW, 9, 5);
    ctx.fill();

    // Crisp specular arc
    ctx.strokeStyle = 'rgba(255,255,255,0.72)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(capX + 6, capY + 2.5);
    ctx.lineTo(capX + capW - 6, capY + 2.5);
    ctx.stroke();
    ctx.restore();
  }

  _drawSpike(ctx, sp, theme, t) {
    if (!sp || !(sp.w > 0) || !(sp.h > 0)) return;
    const { x, y, w, h } = sp;
    const dir = sp.dir || 'up';
    const shimmer = 0.8 + 0.2 * Math.sin(t * 5.0 + x * 0.1 + y * 0.1);

    ctx.save();
    if (dir === 'up' || dir === 'down') {
      const toothW = 12;
      const count = Math.max(1, Math.round(w / toothW));
      const actualW = w / count;

      // Subtle danger warning glow
      ctx.fillStyle = this._rgba('#ff5a5f', 0.14 * shimmer);
      ctx.fillRect(x, y, w, h);

      for (let i = 0; i < count; i++) {
        const tx = x + i * actualW;
        const midX = tx + actualW * 0.5;
        const tipY = dir === 'up' ? y : y + h;
        const baseY = dir === 'up' ? y + h : y;

        const g = ctx.createLinearGradient(0, tipY, 0, baseY);
        g.addColorStop(0, '#ffd4c7');
        g.addColorStop(0.28, '#e85b68');
        g.addColorStop(1, '#3b1e2e');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(tx + 0.8, baseY);
        ctx.lineTo(midX, tipY);
        ctx.lineTo(tx + actualW - 0.8, baseY);
        ctx.closePath();
        ctx.fill();

        // Crisp specular left edge
        ctx.strokeStyle = this._rgba('#fff0eb', 0.78);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(tx + 1.4, baseY);
        ctx.lineTo(midX, tipY + (dir === 'up' ? 0.8 : -0.8));
        ctx.stroke();
      }
      // Solid base rim
      ctx.fillStyle = '#241422';
      ctx.fillRect(x, dir === 'up' ? y + h - 3 : y, w, 3);
    } else {
      const toothH = 12;
      const count = Math.max(1, Math.round(h / toothH));
      const actualH = h / count;

      ctx.fillStyle = this._rgba('#ff5a5f', 0.14 * shimmer);
      ctx.fillRect(x, y, w, h);

      for (let i = 0; i < count; i++) {
        const ty = y + i * actualH;
        const midY = ty + actualH * 0.5;
        const tipX = dir === 'left' ? x : x + w;
        const baseX = dir === 'left' ? x + w : x;

        const g = ctx.createLinearGradient(tipX, 0, baseX, 0);
        g.addColorStop(0, '#ffd4c7');
        g.addColorStop(0.28, '#e85b68');
        g.addColorStop(1, '#3b1e2e');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(baseX, ty + 0.8);
        ctx.lineTo(tipX, midY);
        ctx.lineTo(baseX, ty + actualH - 0.8);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = this._rgba('#fff0eb', 0.78);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(baseX, ty + 1.4);
        ctx.lineTo(tipX + (dir === 'left' ? 0.8 : -0.8), midY);
        ctx.stroke();
      }
      ctx.fillStyle = '#241422';
      ctx.fillRect(dir === 'left' ? x + w - 3 : x, y, 3, h);
    }
    ctx.restore();
  }

  _drawWisp(ctx, wisp, theme, t, index) {
    if (!wisp) return;
    const r = Number.isFinite(wisp.r) ? wisp.r : 13;
    const x = wisp.x;
    const y = wisp.y;
    const pulse = 0.88 + 0.14 * Math.sin(t * 7.5 + index * 1.7);
    const dir = Number.isFinite(wisp.vx) ? (wisp.vx < 0 ? -1 : 1) : 1;

    ctx.save();
    // Trailing flame wisps behind movement direction
    for (let k = 1; k <= 3; k++) {
      const tx = x - dir * k * (r * 0.58) + Math.sin(t * 11 + k + index) * 2.2;
      const ty = y + Math.cos(t * 9 + k * 2 + index) * 2.4 - k * 1.8;
      const tr = r * (0.62 - k * 0.14);
      ctx.fillStyle = this._rgba(k === 1 ? '#ff7d54' : '#ffb861', 0.38 - k * 0.09);
      ctx.beginPath();
      ctx.arc(tx, ty, tr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Outer fiery halo
    const halo = ctx.createRadialGradient(x, y, r * 0.3, x, y, r * 2.7 * pulse);
    halo.addColorStop(0, 'rgba(255, 118, 74, 0.55)');
    halo.addColorStop(0.45, 'rgba(232, 62, 74, 0.22)');
    halo.addColorStop(1, 'rgba(232, 62, 74, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(x, y, r * 2.7 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Bright flame corona
    ctx.fillStyle = '#ff6b4a';
    ctx.beginPath();
    ctx.arc(x, y, r * 1.08 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Flame crest licks
    ctx.beginPath();
    ctx.moveTo(x - r * 0.72, y - r * 0.2);
    ctx.quadraticCurveTo(x - dir * r * 0.4, y - r * 1.75 * pulse, x + r * 0.2, y - r * 1.15);
    ctx.quadraticCurveTo(x + r * 0.7, y - r * 0.7, x + r * 0.75, y);
    ctx.closePath();
    ctx.fillStyle = '#ffb347';
    ctx.fill();

    // Dark smoky ember core
    const coreGrad = ctx.createRadialGradient(x - r * 0.2, y - r * 0.2, 1, x, y, r * 0.85);
    coreGrad.addColorStop(0, '#4f1e2e');
    coreGrad.addColorStop(1, '#1d0d17');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.82, 0, Math.PI * 2);
    ctx.fill();

    // Expressive glowing eyes facing vx
    const eyeOffX = dir * r * 0.26;
    const eyeY = y - r * 0.06;
    ctx.fillStyle = '#ffe599';
    ctx.beginPath();
    ctx.ellipse(x + eyeOffX - r * 0.2, eyeY, 2.2, 2.7, 0, 0, Math.PI * 2);
    ctx.ellipse(x + eyeOffX + r * 0.22, eyeY, 2.2, 2.7, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawLantern(ctx, lantern, theme, t, index) {
    if (!lantern) return;
    const bob = Number.isFinite(lantern.baseY) ? 0 : Math.sin(t * 2.8 + index * 1.3) * 4.5;
    const x = lantern.x;
    const y = lantern.y + bob;

    ctx.save();
    if (lantern.collected) {
      // Subtle translucent ghost ring so players see collected spots clearly
      ctx.strokeStyle = this._rgba(theme.accent, 0.26);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = this._rgba(theme.horizonGlow, 0.24);
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    const pulse = 0.92 + 0.1 * Math.sin(t * 4.6 + index);

    // Wide warm ambient radial glow
    const glow = ctx.createRadialGradient(x, y, 2, x, y, 42 * pulse);
    glow.addColorStop(0, this._rgba('#fff1be', 0.52));
    glow.addColorStop(0.35, this._rgba(theme.accent, 0.28));
    glow.addColorStop(1, this._rgba(theme.accent, 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, 42 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Hanging cord
    ctx.strokeStyle = this._rgba(theme.horizonGlow, 0.72);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(x, y - 16);
    ctx.lineTo(x, y - 10);
    ctx.stroke();

    // Swaying silk tassel
    const sway = Math.sin(t * 3.4 + index * 1.1) * 2.6;
    ctx.strokeStyle = '#ff7b54';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y + 10);
    ctx.quadraticCurveTo(x + sway * 0.5, y + 15, x + sway, y + 20);
    ctx.stroke();
    ctx.lineCap = 'butt';

    // Lantern paper body
    const bodyGrad = ctx.createRadialGradient(x - 2, y - 2, 1, x, y, 12);
    bodyGrad.addColorStop(0, '#ffffff');
    bodyGrad.addColorStop(0.45, '#ffdf88');
    bodyGrad.addColorStop(1, '#f28b42');
    ctx.fillStyle = bodyGrad;
    lrRoundRect(ctx, x - 9, y - 9.5, 18, 19, 6);
    ctx.fill();

    // Subtle vertical paper ribs
    ctx.strokeStyle = this._rgba('#a64d24', 0.34);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(x, y, 4.5, 9.2, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Gold top & bottom frame caps
    ctx.fillStyle = '#3d252b';
    lrRoundRect(ctx, x - 7, y - 11.5, 14, 3.2, 1.4);
    ctx.fill();
    lrRoundRect(ctx, x - 6.5, y + 8.5, 13, 3, 1.4);
    ctx.fill();

    ctx.strokeStyle = '#ffe59c';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 10);
    ctx.lineTo(x + 6, y - 10);
    ctx.stroke();

    // Orbiting tiny sparkle
    const sa = t * 2.2 + index * 2;
    const sx = x + Math.cos(sa) * 16;
    const sy = y + Math.sin(sa * 1.3) * 10;
    ctx.fillStyle = 'rgba(255, 250, 230, 0.85)';
    ctx.beginPath();
    ctx.arc(sx, sy, 1.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawCheckpoint(ctx, cp, theme, t, enabled = true) {
    if (!cp) return;
    const w = cp.w || 28;
    const h = cp.h || 42;
    const cx = cp.x + w * 0.5;
    const bottomY = cp.y + h;
    const lit = enabled && Boolean(cp.activated);

    ctx.save();
    if (!enabled) {
      ctx.globalAlpha = 0.58;
    }

    if (lit) {
      const pulse = 0.9 + 0.12 * Math.sin(t * 5.2);
      // Warm glowing light pool behind lit brazier
      const glow = ctx.createRadialGradient(cx, bottomY - 34, 4, cx, bottomY - 34, 58 * pulse);
      glow.addColorStop(0, this._rgba('#ffefc2', 0.5));
      glow.addColorStop(0.45, this._rgba(theme.accent, 0.24));
      glow.addColorStop(1, this._rgba(theme.accent, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, bottomY - 34, 58 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }

    // Stepped stone pedestal base
    ctx.fillStyle = enabled ? '#312942' : '#2a2d36';
    lrRoundRect(ctx, cx - 12, bottomY - 7, 24, 7, 2);
    ctx.fill();

    // Tapered column shaft
    const shaftGrad = ctx.createLinearGradient(cx - 5, 0, cx + 5, 0);
    shaftGrad.addColorStop(0, !enabled ? '#3e424e' : lit ? '#5f4d6d' : '#433856');
    shaftGrad.addColorStop(1, enabled ? '#241c33' : '#1f222a');
    ctx.fillStyle = shaftGrad;
    ctx.beginPath();
    ctx.moveTo(cx - 6, bottomY - 7);
    ctx.lineTo(cx - 4.2, bottomY - 28);
    ctx.lineTo(cx + 4.2, bottomY - 28);
    ctx.lineTo(cx + 6, bottomY - 7);
    ctx.closePath();
    ctx.fill();

    // Glowing rune band on pillar when lit; cold muted slot otherwise
    ctx.fillStyle = lit ? theme.accent : enabled ? '#2c253a' : '#232730';
    ctx.fillRect(cx - 3, bottomY - 19, 6, 2.5);

    // Brazier bowl
    ctx.fillStyle = enabled ? '#2d243b' : '#282c34';
    ctx.beginPath();
    ctx.moveTo(cx - 11, bottomY - 32);
    ctx.lineTo(cx + 11, bottomY - 32);
    ctx.lineTo(cx + 6.5, bottomY - 26);
    ctx.lineTo(cx - 6.5, bottomY - 26);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = !enabled
      ? 'rgba(138, 146, 164, 0.42)'
      : lit
      ? theme.accent
      : this._rgba(theme.groundEdge, 0.8);
    ctx.lineWidth = 1.2;
    ctx.stroke();

    if (!enabled) {
      // Dormant iron seal cap & subtle dim ring (no flame or embers on Hard mode)
      ctx.fillStyle = '#323742';
      lrRoundRect(ctx, cx - 10, bottomY - 35, 20, 4, 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(138, 146, 164, 0.5)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, bottomY - 36.5, 4.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 3, bottomY - 39.5);
      ctx.lineTo(cx + 3, bottomY - 33.5);
      ctx.stroke();
    } else if (lit) {
      const f1 = Math.sin(t * 10 + cx) * 2.2;
      const f2 = Math.cos(t * 13 + cx) * 1.8;
      // Outer orange flame
      ctx.fillStyle = '#ff8b4a';
      ctx.beginPath();
      ctx.moveTo(cx - 8, bottomY - 31);
      ctx.quadraticCurveTo(cx - 9, bottomY - 43, cx + f1, bottomY - 52);
      ctx.quadraticCurveTo(cx + 9, bottomY - 43, cx + 8, bottomY - 31);
      ctx.closePath();
      ctx.fill();
      // Inner radiant white-gold tongue
      ctx.fillStyle = '#fff3c4';
      ctx.beginPath();
      ctx.moveTo(cx - 4.5, bottomY - 31);
      ctx.quadraticCurveTo(cx - 4, bottomY - 40, cx + f2, bottomY - 45);
      ctx.quadraticCurveTo(cx + 4, bottomY - 40, cx + 4.5, bottomY - 31);
      ctx.closePath();
      ctx.fill();
    } else {
      // Unlit tiny cold ember hint
      ctx.fillStyle = this._rgba(theme.horizonGlow, 0.3);
      ctx.beginPath();
      ctx.ellipse(cx, bottomY - 32, 4.5, 2, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawExitShrine(ctx, exit, theme, t, allCollected) {
    const w = exit.w || 46;
    const h = exit.h || 68;
    const cx = exit.x + w * 0.5;
    const bottomY = exit.y + h;
    const topY = exit.y;
    const pulse = 0.88 + 0.12 * Math.sin(t * 3.1);
    const active = exit.active !== false;

    ctx.save();
    // Grand radiant archway halo
    const auraR = (allCollected ? 108 : 88) * pulse;
    const aura = ctx.createRadialGradient(cx, topY + h * 0.52, 8, cx, topY + h * 0.52, auraR);
    aura.addColorStop(0, this._rgba(allCollected ? '#fff8d4' : theme.horizonGlow, active ? 0.56 : 0.25));
    aura.addColorStop(0.4, this._rgba(theme.accent, active ? 0.28 : 0.12));
    aura.addColorStop(1, this._rgba(theme.accent, 0));
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, topY + h * 0.52, auraR, 0, Math.PI * 2);
    ctx.fill();

    // Inner shimmering portal veil
    const veilW = w * 0.72;
    const veilGrad = ctx.createLinearGradient(0, topY + 12, 0, bottomY - 4);
    veilGrad.addColorStop(0, this._rgba('#fffaf0', active ? 0.76 : 0.25));
    veilGrad.addColorStop(0.55, this._rgba(theme.accent, active ? 0.48 : 0.16));
    veilGrad.addColorStop(1, this._rgba(theme.horizonGlow, active ? 0.16 : 0.04));
    ctx.fillStyle = veilGrad;
    lrRoundRect(ctx, cx - veilW * 0.5, topY + 12, veilW, h - 16, 4);
    ctx.fill();

    // Rising gentle veil shimmer lines
    if (active) {
      ctx.save();
      lrRoundRect(ctx, cx - veilW * 0.5, topY + 12, veilW, h - 16, 4);
      ctx.clip();
      ctx.strokeStyle = 'rgba(255, 252, 236, 0.42)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 3; i++) {
        const sy = bottomY - ((t * 28 + i * 24) % (h + 12));
        ctx.beginPath();
        ctx.moveTo(cx - veilW * 0.5, sy);
        ctx.lineTo(cx + veilW * 0.5, sy - 6);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Stepped stone plinth
    ctx.fillStyle = '#332944';
    lrRoundRect(ctx, cx - w * 0.68, bottomY - 6, w * 1.36, 6, 2);
    ctx.fill();

    // Twin lacquered torii pillars
    const pOff = w * 0.42;
    const pillarGrad = ctx.createLinearGradient(cx - pOff - 4, 0, cx - pOff + 4, 0);
    pillarGrad.addColorStop(0, '#c45147');
    pillarGrad.addColorStop(0.5, '#9e3633');
    pillarGrad.addColorStop(1, '#5d1d24');

    const drawPillar = (px) => {
      ctx.fillStyle = pillarGrad;
      ctx.beginPath();
      ctx.moveTo(px - 4.8, bottomY - 5);
      ctx.lineTo(px - 3.6, topY + 6);
      ctx.lineTo(px + 3.6, topY + 6);
      ctx.lineTo(px + 4.8, bottomY - 5);
      ctx.closePath();
      ctx.fill();
      // Stone collar at base
      ctx.fillStyle = '#241c30';
      ctx.fillRect(px - 5.4, bottomY - 12, 10.8, 7);
    };
    drawPillar(cx - pOff);
    drawPillar(cx + pOff);

    // Secondary lower crossbeam (nuki)
    ctx.fillStyle = '#8b2f2d';
    lrRoundRect(ctx, cx - w * 0.66, topY + 14, w * 1.32, 5.5, 2);
    ctx.fill();

    // Sweeping top lintel (kasagi) with graceful upward curves
    ctx.fillStyle = '#a83c36';
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.88, topY + 2);
    ctx.quadraticCurveTo(cx, topY + 9, cx + w * 0.88, topY + 2);
    ctx.lineTo(cx + w * 0.8, topY + 10.5);
    ctx.quadraticCurveTo(cx, topY + 14, cx - w * 0.8, topY + 10.5);
    ctx.closePath();
    ctx.fill();

    // Dark ornate roof ridge cap
    ctx.fillStyle = '#261d30';
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.92, topY);
    ctx.quadraticCurveTo(cx, topY + 7, cx + w * 0.92, topY);
    ctx.lineTo(cx + w * 0.88, topY + 4.5);
    ctx.quadraticCurveTo(cx, topY + 10.5, cx - w * 0.88, topY + 4.5);
    ctx.closePath();
    ctx.fill();

    // Center golden tablet emblem
    ctx.fillStyle = '#261d30';
    lrRoundRect(ctx, cx - 5, topY + 10, 10, 11, 2);
    ctx.fill();
    ctx.fillStyle = allCollected ? '#fff4be' : theme.accent;
    ctx.beginPath();
    ctx.arc(cx, topY + 15.5, 2.6, 0, Math.PI * 2);
    ctx.fill();

    // Tiny floating spirit runes around active shrine
    if (active) {
      for (let i = 0; i < (allCollected ? 6 : 4); i++) {
        const ang = t * 1.2 + (i * Math.PI * 2) / (allCollected ? 6 : 4);
        const rx = cx + Math.cos(ang) * (w * 0.65);
        const ry = topY + h * 0.45 + Math.sin(ang * 1.5) * 18;
        ctx.fillStyle = this._rgba(allCollected ? '#fff7cf' : theme.accent, 0.78);
        ctx.beginPath();
        ctx.arc(rx, ry, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  _drawPlayer(ctx, p, theme, t, solids, oneWays, movingPlatforms, crumbling, snapshotShields = 0) {
    // 1. Dash afterimage trail (always draw if present so fade persists briefly)
    const trail = Array.isArray(p.trail) ? p.trail : [];
    for (let i = 0; i < trail.length; i++) {
      const tr = trail[i];
      if (!tr) continue;
      const a = Number.isFinite(tr.alpha) ? lrClamp(tr.alpha, 0, 1) : 0.35;
      if (a <= 0.02) continue;
      const tw = tr.w || p.w || 24;
      const th = tr.h || p.h || 34;
      const tx = tr.x + tw * 0.5;
      const ty = tr.y + th;
      const sx = Number.isFinite(tr.squashX) ? tr.squashX : 1;
      const sy = Number.isFinite(tr.squashY) ? tr.squashY : 1;

      ctx.save();
      ctx.translate(tx, ty);
      ctx.scale(sx, sy);
      ctx.fillStyle = this._rgba(tr.color || '#7ae8ff', a * 0.48);
      ctx.beginPath();
      ctx.moveTo(-tw * 0.42, -4);
      ctx.quadraticCurveTo(-tw * 0.46, -th * 0.6, 0, -th * 0.96);
      ctx.quadraticCurveTo(tw * 0.46, -th * 0.6, tw * 0.42, -4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    if (p.dead) return;

    const w = p.w || 24;
    const h = p.h || 34;
    const facing = p.facing < 0 ? -1 : 1;
    const canDash = p.canDash !== false;
    const dashing = Boolean(p.dashing);
    const dashColor = dashing ? '#fff4c2' : canDash ? theme.accent : '#6d7591';
    const invuln = Number.isFinite(p.invulnTimer) && p.invulnTimer > 0;
    const blinkAlpha = invuln ? (Math.sin(t * 36) > -0.15 ? 0.95 : 0.42) : 1;

    // 2. Ground contact shadow directly beneath traveler
    const footCX = p.x + w * 0.5;
    const footY = p.y + h;
    let shadowDist = 999;
    const checkFloor = (arr) => {
      for (let i = 0; i < arr.length; i++) {
        const pl = arr[i];
        if (!pl || pl.state === 'gone') continue;
        if (footCX >= pl.x && footCX <= pl.x + pl.w && pl.y >= footY - 4) {
          const d = pl.y - footY;
          if (d < shadowDist) shadowDist = d;
        }
      }
    };
    checkFloor(solids);
    checkFloor(oneWays);
    checkFloor(movingPlatforms);
    checkFloor(crumbling);
    if (shadowDist < 76) {
      const sf = 1 - Math.max(0, shadowDist) / 76;
      ctx.fillStyle = `rgba(10, 6, 18, ${(0.34 * sf).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(footCX, footY + Math.max(0, shadowDist) + 1, w * 0.56 * sf + 2, 3.2 * sf, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.globalAlpha = blinkAlpha;

    // 3. Soft warm local hero glow
    const glowR = dashing ? 46 : canDash ? 34 : 24;
    const heroGlow = ctx.createRadialGradient(footCX, p.y + h * 0.45, 2, footCX, p.y + h * 0.45, glowR);
    heroGlow.addColorStop(0, this._rgba(dashColor, dashing ? 0.45 : canDash ? 0.24 : 0.12));
    heroGlow.addColorStop(1, this._rgba(dashColor, 0));
    ctx.fillStyle = heroGlow;
    ctx.beginPath();
    ctx.arc(footCX, p.y + h * 0.45, glowR, 0, Math.PI * 2);
    ctx.fill();

    // 4. Flowing multi-segment scarf
    const scarf = Array.isArray(p.scarf) ? p.scarf : [];
    if (scarf.length >= 2) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < scarf.length - 1; i++) {
        const a = scarf[i];
        const b = scarf[i + 1];
        const ax = Array.isArray(a) ? a[0] : a?.x;
        const ay = Array.isArray(a) ? a[1] : a?.y;
        const bx = Array.isArray(b) ? b[0] : b?.x;
        const by = Array.isArray(b) ? b[1] : b?.y;
        if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(bx) || !Number.isFinite(by)) continue;
        const frac = i / (scarf.length - 1);
        ctx.strokeStyle = canDash ? (i < 2 ? '#e85f54' : theme.accent) : '#59617a';
        ctx.lineWidth = Math.max(1.8, (1 - frac * 0.65) * 6.4);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 5. Character body anchored at feet bottom-center with squash & stretch
    const sqX = Number.isFinite(p.squashX) ? p.squashX : 1;
    const sqY = Number.isFinite(p.squashY) ? p.squashY : 1;
    const speedRatio = Math.min(1, Math.abs(p.vx || 0) / 220);
    const lean = dashing ? facing * 0.24 : facing * speedRatio * 0.08;
    const runCycle = Number.isFinite(p.runCycle) ? p.runCycle : 0;

    ctx.translate(footCX, footY);
    ctx.scale(sqX, sqY);
    ctx.rotate(lean);

    // Legs / little boots animation
    const stride = p.grounded ? Math.sin(runCycle) * 5.2 * speedRatio : (p.vy < 0 ? -3 : 2.5);
    ctx.fillStyle = '#1b1426';
    ctx.beginPath();
    ctx.ellipse(-4 + stride, -3, 3.6, 3.2, 0, 0, Math.PI * 2);
    ctx.ellipse(4 - stride, -3, 3.6, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cloak silhouette (warm teal-indigo indie traveler cloak)
    const cloakGrad = ctx.createLinearGradient(0, -h, 0, -3);
    cloakGrad.addColorStop(0, canDash ? '#f5efe6' : '#a8b0c4');
    cloakGrad.addColorStop(0.32, dashing ? '#ffd77d' : canDash ? '#436e82' : '#3a4259');
    cloakGrad.addColorStop(1, '#1d243b');
    ctx.fillStyle = cloakGrad;

    ctx.beginPath();
    ctx.moveTo(-w * 0.46, -4);
    ctx.quadraticCurveTo(-w * 0.48, -h * 0.48, -w * 0.34, -h * 0.72);
    ctx.lineTo(w * 0.34, -h * 0.72);
    ctx.quadraticCurveTo(w * 0.48, -h * 0.48, w * 0.46, -4);
    ctx.quadraticCurveTo(0, -1, -w * 0.46, -4);
    ctx.closePath();
    ctx.fill();

    // Hem accent trim
    ctx.strokeStyle = this._rgba(dashColor, 0.85);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-w * 0.41, -6.5);
    ctx.quadraticCurveTo(0, -4, w * 0.41, -6.5);
    ctx.stroke();

    // Hooded head shape
    ctx.fillStyle = canDash ? '#f0e7db' : '#9ca6bd';
    ctx.beginPath();
    ctx.arc(0, -h * 0.72, w * 0.48, 0, Math.PI * 2);
    ctx.fill();

    // Cute hood tail point behind facing direction
    ctx.beginPath();
    ctx.moveTo(-facing * w * 0.2, -h * 0.92);
    ctx.quadraticCurveTo(-facing * w * 0.78, -h * 0.82, -facing * w * 0.62, -h * 0.6);
    ctx.lineTo(-facing * w * 0.16, -h * 0.62);
    ctx.closePath();
    ctx.fill();

    // Dash readiness crown/gem glow rim
    ctx.strokeStyle = this._rgba(dashColor, dashing ? 1 : canDash ? 0.9 : 0.4);
    ctx.lineWidth = dashing ? 2 : 1.3;
    ctx.beginPath();
    ctx.arc(0, -h * 0.72, w * 0.48 + 0.5, -Math.PI * 0.92, -Math.PI * 0.08);
    ctx.stroke();

    // Dark recessed hood face opening
    ctx.fillStyle = '#181122';
    ctx.beginPath();
    ctx.ellipse(facing * 2.8, -h * 0.71, w * 0.31, w * 0.27, 0, 0, Math.PI * 2);
    ctx.fill();

    // Expressive glowing lantern-eyes
    const blinking = (t % 4.3) > 4.18 && !dashing;
    ctx.fillStyle = dashing ? '#ffffff' : canDash ? '#ffe399' : '#b7c4e0';
    if (blinking) {
      ctx.fillRect(facing * 2.8 - 4.2, -h * 0.71, 3.2, 1.3);
      ctx.fillRect(facing * 2.8 + 1.4, -h * 0.71, 3.2, 1.3);
    } else {
      const eyeH = dashing ? 3.2 : 2.6;
      ctx.beginPath();
      ctx.ellipse(facing * 2.8 - 2.4, -h * 0.72, 1.7, eyeH, 0, 0, Math.PI * 2);
      ctx.ellipse(facing * 2.8 + 2.6, -h * 0.72, 1.7, eyeH, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Little warm scarf collar knot
    ctx.fillStyle = canDash ? '#e85f54' : '#59617a';
    lrRoundRect(ctx, -w * 0.38, -h * 0.54, w * 0.76, 5.2, 2.6);
    ctx.fill();

    // Tiny carried lantern charm at side
    const lx = facing * (w * 0.44);
    const ly = -h * 0.36 + Math.sin(t * 5) * 1.1;
    ctx.fillStyle = this._rgba(dashColor, 0.92);
    ctx.beginPath();
    ctx.arc(lx, ly, 3.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff9eb';
    ctx.beginPath();
    ctx.arc(lx, ly, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // 6. Optional Lantern Shield ward aura (rendered un-squashed so it stays serene & crisp)
    const activeShields = Number.isFinite(p.shields)
      ? p.shields
      : Number.isFinite(snapshotShields)
      ? snapshotShields
      : 0;
    if (activeShields > 0) {
      const scx = footCX;
      const scy = p.y + h * 0.48;
      const pulse = 1 + Math.sin(t * 4.2) * 0.055;
      const baseR = Math.max(w, h) * 0.72 * pulse;

      ctx.save();
      // Soft radial translucent ward dome
      const dome = ctx.createRadialGradient(scx, scy, baseR * 0.35, scx, scy, baseR * 1.15);
      dome.addColorStop(0, 'rgba(130, 238, 255, 0)');
      dome.addColorStop(0.7, 'rgba(130, 238, 255, 0.14)');
      dome.addColorStop(0.92, 'rgba(255, 224, 138, 0.28)');
      dome.addColorStop(1, 'rgba(255, 224, 138, 0)');
      ctx.fillStyle = dome;
      ctx.beginPath();
      ctx.arc(scx, scy, baseR * 1.15, 0, Math.PI * 2);
      ctx.fill();

      // Crisp outer golden-cyan aura ring
      ctx.strokeStyle = 'rgba(148, 240, 255, 0.78)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(scx, scy, baseR, 0, Math.PI * 2);
      ctx.stroke();

      // Delicate rotating warm gold arc accent
      ctx.strokeStyle = 'rgba(255, 226, 130, 0.85)';
      ctx.lineWidth = 2.0;
      const arcStart = t * 1.6;
      ctx.beginPath();
      ctx.arc(scx, scy, baseR + 2.2, arcStart, arcStart + Math.PI * 0.45);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(scx, scy, baseR + 2.2, arcStart + Math.PI, arcStart + Math.PI * 1.45);
      ctx.stroke();

      // Two tiny orbiting glint sparks
      for (let i = 0; i < 2; i++) {
        const ang = t * 2.1 + i * Math.PI;
        const gx = scx + Math.cos(ang) * (baseR + 2.2);
        const gy = scy + Math.sin(ang) * (baseR + 2.2);
        ctx.fillStyle = i === 0 ? '#fff7d6' : '#baf6ff';
        ctx.beginPath();
        ctx.arc(gx, gy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawParticles(ctx, particles) {
    for (let i = 0; i < particles.length; i++) {
      const pt = particles[i];
      if (!pt) continue;
      const lifeRatio = Number.isFinite(pt.maxLife) && pt.maxLife > 0
        ? lrClamp((pt.life ?? 0) / pt.maxLife, 0, 1)
        : 1;
      const alpha = Number.isFinite(pt.alpha) ? lrClamp(pt.alpha * lifeRatio, 0, 1) : lifeRatio;
      if (alpha <= 0.02) continue;

      const size = Number.isFinite(pt.size) ? Math.max(0.6, pt.size * (0.45 + 0.55 * lifeRatio)) : 3;
      const color = pt.color || '#ffd98e';

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      if (pt.shape === 'square') {
        ctx.fillRect(pt.x - size * 0.5, pt.y - size * 0.5, size, size);
      } else {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawPopups(ctx, popups) {
    if (popups.length === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 13px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

    for (let i = 0; i < popups.length; i++) {
      const pop = popups[i];
      if (!pop || !pop.text) continue;
      const ratio = Number.isFinite(pop.maxLife) && pop.maxLife > 0
        ? lrClamp((pop.life ?? 0) / pop.maxLife, 0, 1)
        : 1;
      const alpha = ratio < 0.35 ? ratio / 0.35 : 1;
      if (alpha <= 0.02) continue;

      const popScale = ratio > 0.85 ? 0.82 + ((1 - ratio) / 0.15) * 0.25 : 1;
      ctx.save();
      ctx.translate(pop.x, pop.y);
      ctx.scale(popScale, popScale);
      ctx.globalAlpha = alpha;

      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(18, 12, 28, 0.8)';
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color || '#ffe9a8';
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  _drawWorldEdgeGlow() {
    // Intentionally empty: keep parallax sky seamless edge-to-edge on ultrawide and landscape viewports.
  }

  _drawVignette(ctx, strength) {
    const w = this.cssWidth;
    const h = this.cssHeight;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const outerR = Math.hypot(cx, cy);
    const vig = ctx.createRadialGradient(cx, cy, outerR * 0.45, cx, cy, outerR);
    vig.addColorStop(0, 'rgba(10, 6, 18, 0)');
    vig.addColorStop(1, `rgba(10, 6, 18, ${strength.toFixed(3)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }
}
