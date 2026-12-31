/**
 * StarlightCanvas — 莫斯科冬夜星光粒子、飘雪、心动上升粒子与终幕心形烟花引擎
 * 支持浏览器 <script> 全局挂载与 Node.js (module.exports) 双兼容。
 */
(function (root) {
  'use strict';

  const GOLD_COLORS = ['#f5d59c', '#ffe8bc', '#f8c97b'];
  const ROSE_COLORS = ['#ff7aa8', '#ff9ec2', '#ffd1e3'];
  const STAR_COLORS = ['#faf6ef', '#f5d59c', '#cfd9ff'];

  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function pick(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  class StarlightCanvas {
    /**
     * @param {HTMLCanvasElement} canvas
     * @param {object} [opts]
     * @param {Window} [opts.win]
     */
    constructor(canvas, opts = {}) {
      this.canvas = canvas || null;
      this.win = opts.win || (typeof window !== 'undefined' ? window : globalThis);
      this.ctx = this.canvas && typeof this.canvas.getContext === 'function'
        ? this.canvas.getContext('2d')
        : null;

      this.dpr = 1;
      this.width = 390;
      this.height = 844;
      this.running = false;
      this.rafId = null;
      this.finaleActive = false;
      this._lastFrameTime = 0;
      this._nextFireworkAt = 0;

      this.stars = [];
      this.snowflakes = [];
      this.burstParticles = [];
      this.fireworkParticles = [];

      this.reducedMotion = this._detectReducedMotion();
      this._boundResize = () => this.resize();
      this._resizeBound = false;

      this.resize();
    }

    _detectReducedMotion() {
      if (!this.win || typeof this.win.matchMedia !== 'function') {
        return false;
      }
      try {
        return Boolean(this.win.matchMedia('(prefers-reduced-motion: reduce)').matches);
      } catch (_err) {
        return false;
      }
    }

    resize() {
      if (!this.canvas) return;

      const rect = typeof this.canvas.getBoundingClientRect === 'function'
        ? this.canvas.getBoundingClientRect()
        : null;
      const width = this.canvas.clientWidth || (rect && rect.width) || (this.win && this.win.innerWidth) || 390;
      const height = this.canvas.clientHeight || (rect && rect.height) || (this.win && this.win.innerHeight) || 844;

      const rawDpr = (this.win && Number(this.win.devicePixelRatio)) || 1;
      this.dpr = Math.min(Math.max(rawDpr, 1), 2);
      this.width = Math.max(1, width);
      this.height = Math.max(1, height);

      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);

      if (this.ctx && typeof this.ctx.setTransform === 'function') {
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      }

      this._initBackdrop();
      if (this.reducedMotion && this.running) {
        this._renderFrame(0, true);
      }
    }

    _initBackdrop() {
      const area = this.width * this.height;
      const starCount = Math.min(95, Math.max(42, Math.round(area / 5200)));
      const snowCount = Math.min(34, Math.max(14, Math.round(area / 16000)));

      this.stars = [];
      for (let i = 0; i < starCount; i += 1) {
        this.stars.push({
          x: rand(0, this.width),
          y: rand(0, this.height * 0.88),
          radius: rand(0.7, 2.1),
          baseAlpha: rand(0.28, 0.85),
          phase: rand(0, Math.PI * 2),
          speed: rand(0.8, 2.4),
          color: pick(STAR_COLORS),
          isCross: Math.random() < 0.16,
        });
      }

      this.snowflakes = [];
      for (let i = 0; i < snowCount; i += 1) {
        this.snowflakes.push({
          x: rand(0, this.width),
          y: rand(0, this.height),
          radius: rand(0.9, 2.4),
          vx: rand(-8, 8),
          vy: rand(10, 26),
          alpha: rand(0.14, 0.42),
          swayPhase: rand(0, Math.PI * 2),
        });
      }
    }

    start() {
      if (!this.ctx) return;

      if (!this._resizeBound && this.win && typeof this.win.addEventListener === 'function') {
        this.win.addEventListener('resize', this._boundResize);
        this._resizeBound = true;
      }

      this.running = true;

      if (this.reducedMotion) {
        this._renderFrame(0, true);
        return;
      }

      if (this.rafId !== null) return;
      this._lastFrameTime = 0;
      const tick = (timestamp) => {
        if (!this.running) return;
        this._renderFrame(timestamp, false);
        if (this.running && this.win && typeof this.win.requestAnimationFrame === 'function') {
          this.rafId = this.win.requestAnimationFrame(tick);
        }
      };

      if (this.win && typeof this.win.requestAnimationFrame === 'function') {
        this.rafId = this.win.requestAnimationFrame(tick);
      } else {
        this._renderFrame(0, true);
      }
    }

    stop() {
      this.running = false;
      this.finaleActive = false;

      if (this.rafId !== null && this.win && typeof this.win.cancelAnimationFrame === 'function') {
        this.win.cancelAnimationFrame(this.rafId);
      }
      this.rafId = null;

      if (this._resizeBound && this.win && typeof this.win.removeEventListener === 'function') {
        this.win.removeEventListener('resize', this._boundResize);
        this._resizeBound = false;
      }
    }

    burstHearts(x, y, count = 14) {
      const cx = typeof x === 'number' && Number.isFinite(x) ? x : this.width / 2;
      const cy = typeof y === 'number' && Number.isFinite(y) ? y : this.height / 2;
      const total = Math.max(1, Math.round(count));

      for (let i = 0; i < total; i += 1) {
        const isHeart = i % 3 !== 2;
        this.burstParticles.push({
          kind: isHeart ? 'heart' : 'sparkle',
          x: cx + rand(-18, 18),
          y: cy + rand(-10, 12),
          vx: rand(-52, 52),
          vy: rand(-140, -55),
          size: isHeart ? rand(5.5, 10.5) : rand(3, 6),
          rotation: rand(-0.35, 0.35),
          vr: rand(-0.9, 0.9),
          life: 0,
          maxLife: rand(1.0, 1.7),
          color: isHeart ? pick(ROSE_COLORS) : pick(GOLD_COLORS),
        });
      }

      if (this.reducedMotion && this.ctx) {
        this._renderFrame(0, true);
      }
    }

    startFinaleFireworks() {
      this.finaleActive = true;
      this._nextFireworkAt = 0;

      // 立即在上方夜空绽放一组心形 + 香槟金烟花
      this._spawnHeartFirework(this.width * 0.5, this.height * 0.3);
      this._spawnGoldFirework(this.width * 0.28, this.height * 0.24);

      if (this.reducedMotion && this.ctx) {
        this._renderFrame(0, true);
      }
    }

    stopFinaleFireworks() {
      this.finaleActive = false;
      this.fireworkParticles = [];
      if (this.reducedMotion && this.ctx) {
        this._renderFrame(0, true);
      }
    }

    _spawnHeartFirework(cx, cy) {
      const points = 28;
      for (let i = 0; i < points; i += 1) {
        const t = (Math.PI * 2 * i) / points;
        const hx = 16 * Math.pow(Math.sin(t), 3);
        const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
        const scale = rand(4.8, 6.2);
        this.fireworkParticles.push({
          kind: i % 4 === 0 ? 'heart' : 'sparkle',
          x: cx,
          y: cy,
          vx: hx * scale,
          vy: hy * scale,
          gravity: 34,
          drag: 0.965,
          size: i % 4 === 0 ? rand(4.5, 7) : rand(2.2, 4.2),
          life: 0,
          maxLife: rand(1.3, 1.9),
          color: i % 3 === 0 ? pick(GOLD_COLORS) : pick(ROSE_COLORS),
        });
      }
    }

    _spawnGoldFirework(cx, cy) {
      const count = 24;
      for (let i = 0; i < count; i += 1) {
        const angle = (Math.PI * 2 * i) / count + rand(-0.08, 0.08);
        const speed = rand(50, 125);
        this.fireworkParticles.push({
          kind: 'sparkle',
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          gravity: 42,
          drag: 0.96,
          size: rand(2.2, 4.5),
          life: 0,
          maxLife: rand(1.1, 1.65),
          color: pick(GOLD_COLORS),
        });
      }
    }

    _renderFrame(timestamp, isStatic) {
      const ctx = this.ctx;
      if (!ctx) return;

      const dt = !isStatic && this._lastFrameTime
        ? Math.min(0.05, Math.max(0.001, (timestamp - this._lastFrameTime) / 1000))
        : 0.016;
      this._lastFrameTime = timestamp;
      const elapsed = timestamp / 1000;

      ctx.clearRect(0, 0, this.width, this.height);

      // 1. 星空闪烁
      for (let i = 0; i < this.stars.length; i += 1) {
        const s = this.stars[i];
        const twinkle = isStatic
          ? s.baseAlpha
          : s.baseAlpha * (0.6 + 0.4 * Math.sin(elapsed * s.speed + s.phase));

        ctx.save();
        ctx.globalAlpha = twinkle;
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
        ctx.fill();

        if (s.isCross) {
          this._drawSparkle(ctx, s.x, s.y, s.radius * 2.4, s.color, twinkle * 0.85);
        }
        ctx.restore();
      }

      // 2. 莫斯科冬夜轻雪微尘
      for (let i = 0; i < this.snowflakes.length; i += 1) {
        const flake = this.snowflakes[i];
        if (!isStatic) {
          flake.y += flake.vy * dt;
          flake.x += (flake.vx + Math.sin(elapsed * 1.1 + flake.swayPhase) * 10) * dt;
          if (flake.y > this.height + 6) {
            flake.y = -6;
            flake.x = rand(0, this.width);
          }
          if (flake.x < -8) flake.x = this.width + 8;
          if (flake.x > this.width + 8) flake.x = -8;
        }

        ctx.save();
        ctx.globalAlpha = flake.alpha;
        ctx.fillStyle = '#faf6ef';
        ctx.beginPath();
        ctx.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 3. 终幕连续烟花调度
      if (this.finaleActive && !isStatic) {
        if (this._nextFireworkAt <= 0 || timestamp >= this._nextFireworkAt) {
          const cx = rand(this.width * 0.2, this.width * 0.8);
          const cy = rand(this.height * 0.16, this.height * 0.44);
          if (Math.random() < 0.6) {
            this._spawnHeartFirework(cx, cy);
          } else {
            this._spawnGoldFirework(cx, cy);
          }
          this._nextFireworkAt = timestamp + rand(680, 1050);
        }
      }

      // 4. 上升心形粒子
      this._stepAndDrawParticles(ctx, this.burstParticles, dt, isStatic, 18);

      // 5. 烟花粒子
      this._stepAndDrawParticles(ctx, this.fireworkParticles, dt, isStatic, null);
    }

    _stepAndDrawParticles(ctx, list, dt, isStatic, defaultGravity) {
      for (let i = list.length - 1; i >= 0; i -= 1) {
        const p = list[i];
        if (!isStatic) {
          p.life += dt;
          if (p.life >= p.maxLife) {
            list.splice(i, 1);
            continue;
          }
          const drag = p.drag || 0.99;
          const gravity = p.gravity != null ? p.gravity : (defaultGravity || 0);
          p.vx *= drag;
          p.vy = p.vy * drag + gravity * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.vr) p.rotation = (p.rotation || 0) + p.vr * dt;
        }

        const progress = p.life / p.maxLife;
        const alpha = isStatic ? 0.78 : Math.max(0, 1 - Math.pow(progress, 1.45));
        if (p.kind === 'heart') {
          this._drawHeart(ctx, p.x, p.y, p.size, p.rotation || 0, p.color, alpha);
        } else {
          this._drawSparkle(ctx, p.x, p.y, p.size, p.color, alpha);
        }
      }
    }

    _drawHeart(ctx, x, y, size, rotation, color, alpha) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rotation);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;

      const s = size * 0.55;
      ctx.beginPath();
      ctx.moveTo(0, s * 0.65);
      ctx.bezierCurveTo(-s * 1.4, -s * 0.35, -s * 0.75, -s * 1.55, 0, -s * 0.65);
      ctx.bezierCurveTo(s * 0.75, -s * 1.55, s * 1.4, -s * 0.35, 0, s * 0.65);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    _drawSparkle(ctx, x, y, size, color, alpha) {
      ctx.save();
      ctx.translate(x, y);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 8;

      ctx.beginPath();
      ctx.moveTo(0, -size);
      ctx.lineTo(size * 0.28, -size * 0.28);
      ctx.lineTo(size, 0);
      ctx.lineTo(size * 0.28, size * 0.28);
      ctx.lineTo(0, size);
      ctx.lineTo(-size * 0.28, size * 0.28);
      ctx.lineTo(-size, 0);
      ctx.lineTo(-size * 0.28, -size * 0.28);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  root.StarlightCanvas = StarlightCanvas;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { StarlightCanvas };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
