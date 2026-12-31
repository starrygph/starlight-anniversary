/**
 * JourneyLogic & JourneyController — 第一幕密码锁封面与第二幕星光旅途拍立得逻辑
 * 支持浏览器 <script> 全局挂载与 Node.js (module.exports) 双兼容。
 */
(function (root) {
  'use strict';

  const MS_PER_DAY = 86400000;

  /**
   * 按 UTC 日历日计算包含起止日的相伴天数。
   * 例如 '2026-01-01' 至 '2027-01-01' 返回 366。
   */
  function calculateDaysTogether(startDateStr, nowDate = new Date()) {
    const raw = String(startDateStr || '').trim();
    const match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);

    let utcStart;
    if (match) {
      utcStart = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    } else {
      const parsed = new Date(raw);
      if (Number.isNaN(parsed.getTime())) {
        return 1;
      }
      utcStart = Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
    }

    const now = nowDate instanceof Date ? nowDate : new Date(nowDate);
    if (Number.isNaN(now.getTime())) {
      return 1;
    }

    const utcNow = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return Math.max(1, Math.floor((utcNow - utcStart) / MS_PER_DAY) + 1);
  }

  /**
   * 去除首尾空白，并将全角数字（０-９）规范化为半角 ASCII 数字。
   */
  function normalizePasscode(input) {
    if (input === null || input === undefined) {
      return '';
    }
    return String(input)
      .trim()
      .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
  }

  /**
   * 创建支持任意站点数（totalStops >= 1）的旅途状态机。
   */
  function createJourneyState(totalStops) {
    if (!Number.isInteger(totalStops) || totalStops < 1) {
      throw new RangeError('totalStops must be a positive integer >= 1');
    }

    const total = totalStops;
    let currentIndex = 0;
    let maxUnlocked = 0;
    let finished = false;

    return {
      getCurrentIndex() {
        return currentIndex;
      },
      getMaxUnlocked() {
        return maxUnlocked;
      },
      getTotal() {
        return total;
      },
      getProgressRatio() {
        return (currentIndex + 1) / total;
      },
      isAtLastStop() {
        return currentIndex === total - 1;
      },
      isFinished() {
        return finished;
      },
      advance() {
        if (currentIndex < total - 1) {
          currentIndex += 1;
          const newlyUnlocked = currentIndex > maxUnlocked;
          if (newlyUnlocked) {
            maxUnlocked = currentIndex;
          }
          return { index: currentIndex, finished: false, newlyUnlocked };
        }
        finished = true;
        return { index: currentIndex, finished: true, newlyUnlocked: false };
      },
      goTo(index) {
        if (!Number.isInteger(index) || index < 0 || index > maxUnlocked) {
          return false;
        }
        currentIndex = index;
        finished = false;
        return true;
      },
      prev() {
        if (currentIndex > 0) {
          currentIndex -= 1;
          finished = false;
          return true;
        }
        return false;
      },
      reset() {
        currentIndex = 0;
        maxUnlocked = 0;
        finished = false;
      },
    };
  }

  const JourneyLogic = {
    calculateDaysTogether,
    normalizePasscode,
    createJourneyState,
  };

  class JourneyController {
    /**
     * @param {object} opts
     * @param {object} opts.content
     * @param {Document} [opts.rootDoc]
     * @param {object} [opts.particles]
     * @param {object} [opts.bgm]
     * @param {Function} [opts.onEnterFinale]
     * @param {Function} [opts.onActChange]
     */
    constructor({ content, rootDoc, particles, bgm, onEnterFinale, onActChange } = {}) {
      this.content = content || root.ANNIVERSARY_CONTENT || {};
      this.doc = rootDoc || (typeof document !== 'undefined' ? document : null);
      this.particles = particles || null;
      this.bgm = bgm || null;
      this.onEnterFinale = typeof onEnterFinale === 'function' ? onEnterFinale : null;
      this.onActChange = typeof onActChange === 'function' ? onActChange : null;

      this.memories = Array.isArray(this.content.memories) && this.content.memories.length > 0
        ? this.content.memories
        : [];
      this.state = createJourneyState(Math.max(1, this.memories.length));

      this._initialized = false;
      this._unlocking = false;
      this._touchStartX = null;
      this._touchStartY = null;
      this._shakeTimer = null;
      this._unlockTimer = null;
      this._renderToken = 0;
      this._photoCache = new Map();
      this._bgPreloadStarted = false;
      this._el = {};
    }

    _byId(id) {
      return this.doc && typeof this.doc.getElementById === 'function'
        ? this.doc.getElementById(id)
        : null;
    }

    _cacheElements() {
      const ids = [
        'bgm-title',
        'act-cover',
        'demo-notice',
        'cover-route',
        'cover-eyebrow',
        'cover-days',
        'cover-title',
        'cover-subtitle',
        'passcode-form',
        'passcode-input',
        'passcode-dots',
        'passcode-error',
        'passcode-hint',
        'unlock-btn',
        'act-journey',
        'journey-counter',
        'journey-progress-fill',
        'journey-trail',
        'memory-card',
        'memory-photo',
        'memory-date',
        'memory-location',
        'memory-title',
        'memory-caption',
        'memory-prev-btn',
        'memory-next-btn',
        'journey-swipe-hint',
      ];
      for (const id of ids) {
        this._el[id] = this._byId(id);
      }
    }

    init() {
      if (this._initialized || !this.doc) return;
      this._initialized = true;
      this._cacheElements();

      this._populateCover();
      this._ensurePasscodeDots();
      this._bindPasscodeEvents();
      this._buildTrailNodes();
      this._bindJourneyEvents();
      this._renderMemoryStop({ animate: false, scrollTrail: false });
    }

    _populateCover() {
      const meta = this.content.meta || {};
      const lock = this.content.lock || {};
      const bgmCfg = this.content.bgm || {};

      if (meta.pageTitle) {
        this.doc.title = meta.pageTitle;
      }

      if (this._el['bgm-title'] && bgmCfg.title) {
        this._el['bgm-title'].textContent = bgmCfg.title;
      }

      if (this._el['demo-notice']) {
        const notice = String(meta.demoNotice || '').trim();
        this._el['demo-notice'].textContent = notice;
        this._el['demo-notice'].hidden = notice.length === 0;
      }

      if (this._el['cover-route']) {
        const routeParts = [];
        if (meta.originCity && meta.destinationCity) {
          routeParts.push(`${meta.originCity} · ${meta.destinationCity}`);
        }
        if (meta.distanceLabel) {
          routeParts.push(meta.distanceLabel);
        }
        if (meta.timeDiffLabel) {
          routeParts.push(meta.timeDiffLabel);
        }
        if (routeParts.length > 0) {
          this._el['cover-route'].textContent = routeParts.join(' · ');
        }
      }

      if (this._el['cover-eyebrow'] && meta.heroEyebrow) {
        this._el['cover-eyebrow'].textContent = meta.heroEyebrow;
      }

      if (this._el['cover-title'] && meta.heroTitle) {
        this._el['cover-title'].textContent = meta.heroTitle;
      }

      if (this._el['cover-subtitle'] && meta.heroSubtitle) {
        this._el['cover-subtitle'].textContent = meta.heroSubtitle;
      }

      if (this._el['cover-days']) {
        const days = calculateDaysTogether(meta.startDate || '2026-01-01');
        this._el['cover-days'].textContent = `第 ${days} 天`;
      }

      if (this._el['passcode-input']) {
        const expectedLen = normalizePasscode(lock.passcode || '0101').length || 4;
        this._el['passcode-input'].setAttribute('maxlength', String(expectedLen));
        if (lock.placeholder) {
          this._el['passcode-input'].setAttribute('placeholder', lock.placeholder);
          this._el['passcode-input'].setAttribute('aria-label', lock.placeholder);
        }
      }

      if (this._el['unlock-btn'] && lock.buttonText) {
        this._el['unlock-btn'].textContent = lock.buttonText;
      }

      if (this._el['passcode-hint']) {
        const shouldShow = Boolean(lock.showHint && lock.hint);
        this._el['passcode-hint'].textContent = shouldShow ? lock.hint : '';
        this._el['passcode-hint'].hidden = !shouldShow;
      }
    }

    _getExpectedPasscode() {
      const lock = this.content.lock || {};
      return normalizePasscode(lock.passcode !== undefined ? lock.passcode : '0101');
    }

    _ensurePasscodeDots() {
      const dotsWrap = this._el['passcode-dots'];
      if (!dotsWrap) return;

      const count = Math.max(1, this._getExpectedPasscode().length || 4);
      dotsWrap.innerHTML = '';
      for (let i = 0; i < count; i += 1) {
        const dot = this.doc.createElement('span');
        dot.className = 'passcode-dot';
        dot.dataset.index = String(i);
        dotsWrap.appendChild(dot);
      }
    }

    _syncPasscodeDots(length) {
      const dotsWrap = this._el['passcode-dots'];
      if (!dotsWrap) return;

      const dots = dotsWrap.querySelectorAll('.passcode-dot');
      dots.forEach((dot, idx) => {
        dot.classList.toggle('is-filled', idx < length);
      });
    }

    _bindPasscodeEvents() {
      const input = this._el['passcode-input'];
      const form = this._el['passcode-form'];
      const expected = this._getExpectedPasscode();

      if (input) {
        input.addEventListener('input', () => {
          const normalized = normalizePasscode(input.value).slice(0, expected.length);
          if (input.value !== normalized) {
            input.value = normalized;
          }
          this._syncPasscodeDots(normalized.length);
          if (this._el['passcode-error']) {
            this._el['passcode-error'].textContent = '';
          }
          if (normalized.length === expected.length && expected.length > 0) {
            this._attemptUnlock(normalized);
          }
        });
      }

      if (form) {
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const value = input ? normalizePasscode(input.value) : '';
          this._attemptUnlock(value);
        });
      }
    }

    _attemptUnlock(candidate) {
      if (this._unlocking) return;

      const expected = this._getExpectedPasscode();
      const lock = this.content.lock || {};
      const input = this._el['passcode-input'];
      const errorEl = this._el['passcode-error'];
      const card = this._el['passcode-form'];
      const btn = this._el['unlock-btn'];

      if (normalizePasscode(candidate) !== expected) {
        if (errorEl) {
          errorEl.textContent = lock.errorText || '密码不太对哦，再想想我们的纪念日';
        }
        if (card) {
          card.classList.remove('is-shaking');
          void card.offsetWidth;
          card.classList.add('is-shaking');
          if (this._shakeTimer) clearTimeout(this._shakeTimer);
          this._shakeTimer = setTimeout(() => {
            this._shakeTimer = null;
            card.classList.remove('is-shaking');
          }, 480);
        }
        if (input) {
          input.value = '';
          this._syncPasscodeDots(0);
          input.focus();
        }
        return;
      }

      this._unlocking = true;
      if (errorEl) {
        errorEl.textContent = '';
      }
      if (input && typeof input.blur === 'function') {
        input.blur();
      }

      // 在用户交互手势内立即尝试解锁 BGM 播放（兼容 iOS Safari / 微信）
      if (this.bgm && typeof this.bgm.unlockAndPlay === 'function') {
        this.bgm.unlockAndPlay();
      }

      this._burstFromElement(btn || card, 20);

      if (this._unlockTimer) clearTimeout(this._unlockTimer);
      this._unlockTimer = setTimeout(() => {
        this._unlockTimer = null;
        this._switchAct('journey');
        this._renderMemoryStop({ animate: true, scrollTrail: true });
        this._startBackgroundPreload();
        this._unlocking = false;
      }, 260);
    }

    _burstFromElement(el, count) {
      if (!this.particles || typeof this.particles.burstHearts !== 'function') return;

      if (el && typeof el.getBoundingClientRect === 'function') {
        const rect = el.getBoundingClientRect();
        this.particles.burstHearts(rect.left + rect.width / 2, rect.top + rect.height / 2, count);
      } else {
        this.particles.burstHearts(undefined, undefined, count);
      }
    }

    _switchAct(actName) {
      const cover = this._el['act-cover'];
      const journey = this._el['act-journey'];

      if (cover) {
        const active = actName === 'cover';
        cover.hidden = !active;
        cover.classList.toggle('is-active', active);
      }
      if (journey) {
        const active = actName === 'journey';
        journey.hidden = !active;
        journey.classList.toggle('is-active', active);
      }

      if (this.onActChange) {
        this.onActChange(actName);
      }
    }

    _buildTrailNodes() {
      const trail = this._el['journey-trail'];
      if (!trail) return;

      trail.innerHTML = '';
      const total = this.state.getTotal();

      for (let i = 0; i < total; i += 1) {
        const memory = this.memories[i];
        const btn = this.doc.createElement('button');
        btn.type = 'button';
        btn.className = 'trail-node';
        btn.dataset.index = String(i);

        const shortLabel = memory && memory.dateLabel
          ? String(memory.dateLabel).split('.').pop()
          : String(i + 1).padStart(2, '0');
        btn.setAttribute('aria-label', `前往第 ${i + 1} 站${memory && memory.title ? `：${memory.title}` : ''}`);

        const dot = this.doc.createElement('span');
        dot.className = 'trail-dot';
        dot.setAttribute('aria-hidden', 'true');
        dot.textContent = '♥';

        const label = this.doc.createElement('span');
        label.className = 'trail-label';
        label.textContent = shortLabel;

        btn.appendChild(dot);
        btn.appendChild(label);
        btn.addEventListener('click', () => {
          if (this.state.goTo(i)) {
            this._burstFromElement(btn, 8);
            this._renderMemoryStop({ animate: true, scrollTrail: true });
          }
        });

        trail.appendChild(btn);
      }
    }

    _syncTrailNodes(scrollTrail) {
      const trail = this._el['journey-trail'];
      if (!trail) return;

      const current = this.state.getCurrentIndex();
      const maxUnlocked = this.state.getMaxUnlocked();
      const nodes = trail.querySelectorAll('.trail-node');
      let activeNode = null;

      nodes.forEach((node, idx) => {
        const unlocked = idx <= maxUnlocked;
        const active = idx === current;
        node.disabled = !unlocked;
        node.classList.toggle('is-unlocked', unlocked);
        node.classList.toggle('is-active', active);
        if (active) {
          node.setAttribute('aria-current', 'step');
          activeNode = node;
        } else {
          node.removeAttribute('aria-current');
        }
      });

      if (scrollTrail && activeNode) {
        this._scrollActiveTrailNode(true);
      }
    }

    _scrollActiveTrailNode(smooth = true) {
      const trail = this._el['journey-trail'];
      if (!trail) return;
      const activeNode = trail.querySelector('.trail-node.is-active');
      if (!activeNode) return;

      const targetLeft = Math.max(
        0,
        activeNode.offsetLeft - trail.clientWidth / 2 + activeNode.offsetWidth / 2
      );
      if (typeof trail.scrollTo === 'function') {
        trail.scrollTo({ left: targetLeft, behavior: smooth ? 'smooth' : 'auto' });
      } else {
        trail.scrollLeft = targetLeft;
      }
    }

    _bindJourneyEvents() {
      const nextBtn = this._el['memory-next-btn'];
      const prevBtn = this._el['memory-prev-btn'];
      const card = this._el['memory-card'];

      if (nextBtn) {
        nextBtn.addEventListener('click', () => {
          const result = this.state.advance();
          this._burstFromElement(nextBtn, result.finished ? 22 : 12);
          if (result.finished) {
            if (this.onEnterFinale) {
              this.onEnterFinale();
            }
            return;
          }
          this._renderMemoryStop({ animate: true, scrollTrail: true });
        });
      }

      if (prevBtn) {
        prevBtn.addEventListener('click', () => {
          if (this.state.prev()) {
            this._renderMemoryStop({ animate: true, scrollTrail: true });
          }
        });
      }

      if (card) {
        card.addEventListener('touchstart', (event) => {
          if (!event.touches || event.touches.length !== 1) return;
          this._touchStartX = event.touches[0].clientX;
          this._touchStartY = event.touches[0].clientY;
        }, { passive: true });

        card.addEventListener('touchend', (event) => {
          if (this._touchStartX === null || !event.changedTouches || event.changedTouches.length === 0) {
            return;
          }
          const dx = event.changedTouches[0].clientX - this._touchStartX;
          const dy = event.changedTouches[0].clientY - this._touchStartY;
          this._touchStartX = null;
          this._touchStartY = null;

          if (Math.abs(dx) < 42 || Math.abs(dx) <= Math.abs(dy) * 1.25) {
            return;
          }

          if (dx < 0) {
            const result = this.state.advance();
            if (result.finished) {
              this._burstFromElement(this._el['memory-next-btn'] || card, 20);
              if (this.onEnterFinale) {
                this.onEnterFinale();
              }
            } else {
              this._burstFromElement(card, 10);
              this._renderMemoryStop({ animate: true, scrollTrail: true });
            }
          } else if (this.state.prev()) {
            this._renderMemoryStop({ animate: true, scrollTrail: true });
          }
        }, { passive: true });
      }
    }

    _preloadPhoto(url) {
      if (!url || typeof Image === 'undefined') return null;
      const existing = this._photoCache.get(url);
      if (existing) return existing;

      const entry = { loaded: false, img: new Image() };
      this._photoCache.set(url, entry);
      entry.img.onload = () => {
        entry.loaded = true;
      };
      entry.img.onerror = () => {
        entry.loaded = false;
      };
      entry.img.src = url;
      return entry;
    }

    _preloadNextPhoto(currentIndex) {
      for (let offset = 1; offset <= 2; offset += 1) {
        const nextMemory = this.memories[currentIndex + offset];
        if (nextMemory && nextMemory.photo) {
          this._preloadPhoto(nextMemory.photo);
        }
      }
    }

    _startBackgroundPreload() {
      if (this._bgPreloadStarted || typeof Image === 'undefined') return;
      this._bgPreloadStarted = true;
      let cursor = 1;
      const loadNext = () => {
        if (cursor >= this.memories.length) return;
        const mem = this.memories[cursor];
        cursor += 1;
        if (!mem || !mem.photo) {
          loadNext();
          return;
        }
        const entry = this._preloadPhoto(mem.photo);
        if (!entry || entry.loaded) {
          setTimeout(loadNext, 60);
          return;
        }
        const prevOnload = entry.img.onload;
        const prevOnerror = entry.img.onerror;
        entry.img.onload = () => {
          if (prevOnload) prevOnload();
          setTimeout(loadNext, 120);
        };
        entry.img.onerror = () => {
          if (prevOnerror) prevOnerror();
          setTimeout(loadNext, 120);
        };
      };
      setTimeout(loadNext, 350);
    }

    _renderMemoryStop({ animate = true, scrollTrail = true } = {}) {
      const idx = this.state.getCurrentIndex();
      const total = this.state.getTotal();
      const memory = this.memories[idx] || {};
      const token = ++this._renderToken;

      if (this._el['journey-counter']) {
        this._el['journey-counter'].textContent = `第 ${idx + 1} / ${total} 站`;
      }

      if (this._el['journey-progress-fill']) {
        const pct = Math.max(4, Math.min(100, this.state.getProgressRatio() * 100));
        this._el['journey-progress-fill'].style.width = `${pct.toFixed(2)}%`;
      }

      const photoEl = this._el['memory-photo'];
      if (photoEl) {
        const wrap = photoEl.parentElement || null;
        const targetUrl = memory.photo || '';
        const currentAttr = typeof photoEl.getAttribute === 'function'
          ? String(photoEl.getAttribute('src') || '')
          : '';
        const cacheEntry = targetUrl ? this._photoCache.get(targetUrl) : null;
        const alreadyReady = Boolean(
          targetUrl && (
            (cacheEntry && cacheEntry.loaded) ||
            (currentAttr === targetUrl && photoEl.complete && photoEl.naturalWidth > 0)
          )
        );

        photoEl.setAttribute('alt', memory.title || `第 ${idx + 1} 站回忆照片`);

        if (targetUrl) {
          if (alreadyReady) {
            if (wrap && wrap.classList) wrap.classList.remove('is-loading');
            if (currentAttr !== targetUrl) {
              photoEl.setAttribute('src', targetUrl);
              if ('src' in photoEl) photoEl.src = targetUrl;
            }
          } else {
            if (wrap && wrap.classList) wrap.classList.add('is-loading');
            const finishLoad = (succeeded) => {
              if (token !== this._renderToken) return;
              if (succeeded && targetUrl) {
                const existing = this._photoCache.get(targetUrl) || { loaded: true, img: null };
                existing.loaded = true;
                this._photoCache.set(targetUrl, existing);
              }
              if (wrap && wrap.classList) wrap.classList.remove('is-loading');
            };
            photoEl.onload = () => finishLoad(true);
            photoEl.onerror = () => finishLoad(false);
            photoEl.setAttribute('src', targetUrl);
            if ('src' in photoEl) photoEl.src = targetUrl;
            if (photoEl.complete && photoEl.naturalWidth > 0) {
              finishLoad(true);
            }
          }
        }
      }

      if (this._el['memory-date']) {
        this._el['memory-date'].textContent = memory.dateLabel || '';
      }

      if (this._el['memory-location']) {
        const loc = String(memory.location || '').trim();
        this._el['memory-location'].textContent = loc;
        this._el['memory-location'].hidden = loc.length === 0;
      }

      if (this._el['memory-title']) {
        this._el['memory-title'].textContent = memory.title || '';
      }

      if (this._el['memory-caption']) {
        this._el['memory-caption'].textContent = memory.caption || '';
      }

      if (this._el['memory-prev-btn']) {
        this._el['memory-prev-btn'].disabled = idx === 0;
      }

      if (this._el['memory-next-btn']) {
        const atLast = this.state.isAtLastStop();
        this._el['memory-next-btn'].textContent = atLast ? '抵达终点 · 拆开手写信' : '向前走一步';
        this._el['memory-next-btn'].classList.toggle('is-finale', atLast);
      }

      if (this._el['memory-card']) {
        this._el['memory-card'].setAttribute('data-tilt', idx % 2 === 0 ? 'odd' : 'even');
        if (animate) {
          this._el['memory-card'].classList.remove('is-entering');
          void this._el['memory-card'].offsetWidth;
          this._el['memory-card'].classList.add('is-entering');
        }
      }

      this._syncTrailNodes(scrollTrail);
      this._preloadNextPhoto(idx);
    }

    reset(targetAct = 'cover') {
      if (this._shakeTimer) {
        clearTimeout(this._shakeTimer);
        this._shakeTimer = null;
      }
      if (this._unlockTimer) {
        clearTimeout(this._unlockTimer);
        this._unlockTimer = null;
      }
      if (this._el['passcode-form']) {
        this._el['passcode-form'].classList.remove('is-shaking');
      }

      this.state.reset();
      this._unlocking = false;

      if (this._el['passcode-input']) {
        this._el['passcode-input'].value = '';
      }
      if (this._el['passcode-error']) {
        this._el['passcode-error'].textContent = '';
      }
      this._syncPasscodeDots(0);
      this._switchAct(targetAct === 'journey' ? 'journey' : 'cover');
      this._renderMemoryStop({ animate: false, scrollTrail: false });

      const trail = this._el['journey-trail'];
      if (trail) {
        if (typeof trail.scrollTo === 'function') {
          trail.scrollTo({ left: 0, behavior: 'auto' });
        }
        trail.scrollLeft = 0;
        if (targetAct === 'journey' && trail.clientWidth > 0) {
          this._scrollActiveTrailNode(false);
        }
      }
    }
  }

  root.JourneyLogic = JourneyLogic;
  root.JourneyController = JourneyController;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { JourneyLogic, JourneyController };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
