/**
 * FinaleLogic & FinaleController — 第三幕火漆手写信（含全屏双指缩放灯箱）与第四幕礼盒揭晓
 * 支持浏览器 <script> 全局挂载与 Node.js (module.exports) 双兼容。
 */
(function (root) {
  'use strict';

  const MIN_LIGHTBOX_SCALE = 1;
  const MAX_LIGHTBOX_SCALE = 3.5;
  const DOUBLE_TAP_SCALE = 2.2;
  const DOUBLE_TAP_MS = 320;
  const DOUBLE_TAP_DIST_PX = 36;

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  /**
   * 创建手写信视图状态机。
   * photoCount > 0 时默认 'photo'；photoCount === 0 时默认 'text' 且禁止切回 'photo'。
   */
  function createLetterViewState(photoCount) {
    const count = Number.isInteger(photoCount) && photoCount > 0 ? photoCount : 0;
    let mode = count > 0 ? 'photo' : 'text';
    let pageIndex = 0;
    let zoomed = false;

    return {
      getMode() {
        return mode;
      },
      getPageIndex() {
        return pageIndex;
      },
      getPhotoCount() {
        return count;
      },
      isZoomed() {
        return zoomed;
      },
      setMode(nextMode) {
        if (nextMode === 'photo') {
          if (count === 0) {
            return false;
          }
          mode = 'photo';
          return true;
        }
        if (nextMode === 'text') {
          mode = 'text';
          zoomed = false;
          return true;
        }
        return false;
      },
      nextPage() {
        if (count === 0) return 0;
        if (pageIndex < count - 1) {
          pageIndex += 1;
        }
        return pageIndex;
      },
      prevPage() {
        if (pageIndex > 0) {
          pageIndex -= 1;
        }
        return pageIndex;
      },
      toggleZoom() {
        zoomed = !zoomed;
        return zoomed;
      },
      setZoom(nextZoom) {
        zoomed = Boolean(nextZoom);
        return zoomed;
      },
      reset() {
        mode = count > 0 ? 'photo' : 'text';
        pageIndex = 0;
        zoomed = false;
      },
    };
  }

  const FinaleLogic = {
    createLetterViewState,
  };

  class FinaleController {
    /**
     * @param {object} opts
     * @param {object} opts.content
     * @param {Document} [opts.rootDoc]
     * @param {object} [opts.particles]
     * @param {Function} [opts.onActChange]
     * @param {Function} [opts.onReplay]
     */
    constructor({ content, rootDoc, particles, onActChange, onReplay } = {}) {
      this.content = content || root.ANNIVERSARY_CONTENT || {};
      this.doc = rootDoc || (typeof document !== 'undefined' ? document : null);
      this.win = (this.doc && this.doc.defaultView) || (typeof window !== 'undefined' ? window : null);
      this.particles = particles || null;
      this.onActChange = typeof onActChange === 'function' ? onActChange : null;
      this.onReplay = typeof onReplay === 'function' ? onReplay : null;

      const letterCfg = this.content.letter || {};
      this.photos = Array.isArray(letterCfg.photos)
        ? letterCfg.photos.filter((src) => typeof src === 'string' && src.trim().length > 0)
        : [];
      this.state = createLetterViewState(this.photos.length);

      this._initialized = false;
      this._el = {};
      this._modeBar = null;
      this._photoToolbar = null;
      this._timers = [];

      this._envelopeOpening = false;
      this._envelopeOpened = false;
      this._giftOpening = false;
      this._giftOpened = false;

      // 全屏灯箱缩放与手势状态
      this._lightboxOpen = false;
      this._letterRenderToken = 0;
      this._lightboxRenderToken = 0;
      this._letterPhotoCache = new Map();
      this._scale = MIN_LIGHTBOX_SCALE;
      this._tx = 0;
      this._ty = 0;
      this._lastFocusedEl = null;
      this._prevBodyOverflow = '';

      this._pinchActive = false;
      this._didPinchInGesture = false;
      this._pinchStartDist = 0;
      this._pinchStartScale = 1;
      this._pinchStartTx = 0;
      this._pinchStartTy = 0;
      this._pinchStartMidX = 0;
      this._pinchStartMidY = 0;

      this._touchDragStartX = 0;
      this._touchDragStartY = 0;
      this._touchDragStartTx = 0;
      this._touchDragStartTy = 0;
      this._touchMoved = false;

      this._lastTapTime = 0;
      this._lastTapX = 0;
      this._lastTapY = 0;
      this._suppressClickUntil = 0;

      this._mouseDragging = false;
      this._mouseDragged = false;
      this._mouseStartX = 0;
      this._mouseStartY = 0;
      this._mouseStartTx = 0;
      this._mouseStartTy = 0;
    }

    _byId(id) {
      return this.doc && typeof this.doc.getElementById === 'function'
        ? this.doc.getElementById(id)
        : null;
    }

    _isReducedMotion() {
      if (!this.win || typeof this.win.matchMedia !== 'function') return false;
      try {
        return Boolean(this.win.matchMedia('(prefers-reduced-motion: reduce)').matches);
      } catch (_err) {
        return false;
      }
    }

    _schedule(fn, delayMs) {
      const id = setTimeout(() => {
        this._timers = this._timers.filter((item) => item !== id);
        fn();
      }, delayMs);
      this._timers.push(id);
      return id;
    }

    _clearTimers() {
      for (const id of this._timers) {
        clearTimeout(id);
      }
      this._timers = [];
    }

    _cacheElements() {
      const ids = [
        'act-letter',
        'envelope-stage',
        'wax-envelope',
        'wax-seal-btn',
        'envelope-title',
        'envelope-subtitle',
        'letter-panel',
        'letter-mode-photo',
        'letter-mode-text',
        'letter-photo-view',
        'letter-photo-img',
        'letter-photo-prev',
        'letter-photo-next',
        'letter-page-indicator',
        'letter-zoom-btn',
        'letter-text-view',
        'letter-text-title',
        'letter-text-salutation',
        'letter-text-body',
        'letter-text-signature',
        'letter-text-date',
        'to-gift-btn',
        'letter-lightbox',
        'lightbox-stage',
        'lightbox-img',
        'lightbox-zoom-toggle',
        'lightbox-close',
        'lightbox-hint',
        'act-gift',
        'gift-box-stage',
        'gift-box-btn',
        'gift-box-hint',
        'gift-reveal-card',
        'gift-badge',
        'gift-title',
        'gift-subtitle',
        'gift-wish',
        'gift-note',
        'replay-btn',
      ];
      for (const id of ids) {
        this._el[id] = this._byId(id);
      }

      const modePhoto = this._el['letter-mode-photo'];
      this._modeBar = modePhoto && modePhoto.parentElement ? modePhoto.parentElement : null;

      const zoomBtn = this._el['letter-zoom-btn'];
      this._photoToolbar = zoomBtn && zoomBtn.parentElement ? zoomBtn.parentElement : null;
    }

    init() {
      if (this._initialized || !this.doc) return;
      this._initialized = true;
      this._cacheElements();

      this._populateLetterCopy();
      this._populateGiftCopy();
      this._initLightboxStyles();
      this._renderLetterView();
      this._bindEnvelopeEvents();
      this._bindLetterEvents();
      this._bindLightboxEvents();
      this._bindGiftEvents();
    }

    _populateLetterCopy() {
      const letter = this.content.letter || {};

      if (this._el['envelope-title'] && letter.envelopeTitle) {
        this._el['envelope-title'].textContent = letter.envelopeTitle;
      }
      if (this._el['envelope-subtitle'] && letter.envelopeSubtitle) {
        this._el['envelope-subtitle'].textContent = letter.envelopeSubtitle;
      }
      if (this._el['wax-seal-btn'] && letter.sealText) {
        this._el['wax-seal-btn'].textContent = letter.sealText;
      }

      if (this._el['letter-text-title'] && letter.textTitle) {
        this._el['letter-text-title'].textContent = letter.textTitle;
      }
      if (this._el['letter-text-salutation'] && letter.textSalutation) {
        this._el['letter-text-salutation'].textContent = letter.textSalutation;
      }

      const body = this._el['letter-text-body'];
      if (body) {
        body.innerHTML = '';
        const paragraphs = Array.isArray(letter.textParagraphs) ? letter.textParagraphs : [];
        for (const text of paragraphs) {
          const p = this.doc.createElement('p');
          p.textContent = String(text || '');
          body.appendChild(p);
        }
      }

      if (this._el['letter-text-signature'] && letter.signature) {
        this._el['letter-text-signature'].textContent = letter.signature;
      }
      if (this._el['letter-text-date'] && letter.dateText) {
        this._el['letter-text-date'].textContent = letter.dateText;
      }
      if (this._el['to-gift-btn'] && letter.nextButtonText) {
        this._el['to-gift-btn'].textContent = letter.nextButtonText;
      }
    }

    _populateGiftCopy() {
      const gift = this.content.gift || {};

      if (this._el['gift-box-hint'] && gift.boxHint) {
        this._el['gift-box-hint'].textContent = gift.boxHint;
      }
      if (this._el['gift-box-btn'] && gift.openButtonText) {
        this._el['gift-box-btn'].setAttribute('aria-label', gift.openButtonText);
      }
      if (this._el['gift-badge'] && gift.badge) {
        this._el['gift-badge'].textContent = gift.badge;
      }
      if (this._el['gift-title'] && gift.title) {
        this._el['gift-title'].textContent = gift.title;
      }
      if (this._el['gift-subtitle'] && gift.subtitle) {
        this._el['gift-subtitle'].textContent = gift.subtitle;
      }
      if (this._el['gift-wish'] && gift.wish) {
        this._el['gift-wish'].textContent = gift.wish;
      }
      if (this._el['gift-note']) {
        const note = String(gift.note || '').trim();
        this._el['gift-note'].textContent = note;
        this._el['gift-note'].hidden = note.length === 0;
      }
      if (this._el['replay-btn'] && gift.replayButtonText) {
        this._el['replay-btn'].textContent = gift.replayButtonText;
      }
    }

    _initLightboxStyles() {
      const stage = this._el['lightbox-stage'];
      const img = this._el['lightbox-img'];

      // 覆盖 CSS 原有 width: 185% 放大方式，改为纯 transform 缩放与平移，避免微信 WebView 双倍缩放
      if (stage && stage.style) {
        stage.style.overflow = 'hidden';
        stage.style.touchAction = 'none';
        stage.style.userSelect = 'none';
        stage.style.webkitUserSelect = 'none';
        stage.style.position = 'relative';
      }

      if (img && img.style) {
        img.style.maxWidth = '100%';
        img.style.maxHeight = '100%';
        img.style.width = 'auto';
        img.style.height = 'auto';
        img.style.transformOrigin = 'center center';
        img.style.willChange = 'transform';
        img.style.touchAction = 'none';
        img.style.userSelect = 'none';
        img.style.webkitUserSelect = 'none';
        img.style.webkitUserDrag = 'none';
      }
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

    _bindEnvelopeEvents() {
      const sealBtn = this._el['wax-seal-btn'];
      const envelope = this._el['wax-envelope'];

      const handleOpen = () => this._openEnvelope();
      if (sealBtn) {
        sealBtn.addEventListener('click', handleOpen);
      }
      if (envelope) {
        envelope.addEventListener('click', handleOpen);
      }
    }

    _openEnvelope() {
      if (this._envelopeOpening || this._envelopeOpened) return;
      this._envelopeOpening = true;

      const envelope = this._el['wax-envelope'];
      const sealBtn = this._el['wax-seal-btn'];
      const envStage = this._el['envelope-stage'];
      const panel = this._el['letter-panel'];

      if (envelope) {
        envelope.classList.add('is-opening');
      }
      this._burstFromElement(sealBtn || envelope, 24);

      const reduced = this._isReducedMotion();
      const foldDelay = reduced ? 80 : 660;
      const revealDelay = reduced ? 40 : 380;

      this._schedule(() => {
        if (envelope) {
          // 保留 is-opening，确保信纸抽出高度在淡出期间不回落
          envelope.classList.add('is-opened');
        }
        this._schedule(() => {
          this._envelopeOpening = false;
          this._envelopeOpened = true;
          if (envStage) envStage.hidden = true;
          if (panel) panel.hidden = false;
          this._renderLetterView();
          this._burstFromElement(panel, 10);
        }, revealDelay);
      }, foldDelay);
    }

    _bindLetterEvents() {
      const modePhoto = this._el['letter-mode-photo'];
      const modeText = this._el['letter-mode-text'];
      const prevBtn = this._el['letter-photo-prev'];
      const nextBtn = this._el['letter-photo-next'];
      const photoImg = this._el['letter-photo-img'];
      const zoomBtn = this._el['letter-zoom-btn'];
      const toGiftBtn = this._el['to-gift-btn'];

      if (modePhoto) {
        modePhoto.addEventListener('click', () => {
          if (this.state.setMode('photo')) {
            this._renderLetterView();
          }
        });
      }

      if (modeText) {
        modeText.addEventListener('click', () => {
          if (this.state.setMode('text')) {
            this._closeLightbox();
            this._renderLetterView();
          }
        });
      }

      if (prevBtn) {
        prevBtn.addEventListener('click', () => {
          const prevIdx = this.state.getPageIndex();
          const nextIdx = this.state.prevPage();
          if (nextIdx !== prevIdx) {
            this._renderLetterView();
            if (this._lightboxOpen) this._syncLightboxPhoto();
          }
        });
      }

      if (nextBtn) {
        nextBtn.addEventListener('click', () => {
          const prevIdx = this.state.getPageIndex();
          const nextIdx = this.state.nextPage();
          if (nextIdx !== prevIdx) {
            this._renderLetterView();
            if (this._lightboxOpen) this._syncLightboxPhoto();
          }
        });
      }

      if (photoImg) {
        photoImg.addEventListener('click', () => this._openLightbox());
      }

      if (zoomBtn) {
        zoomBtn.addEventListener('click', () => this._openLightbox());
      }

      if (toGiftBtn) {
        toGiftBtn.addEventListener('click', () => {
          this._closeLightbox();
          this._burstFromElement(toGiftBtn, 16);
          this.enterGiftAct();
        });
      }
    }

    _renderLetterView() {
      const hasPhotos = this.photos.length > 0;
      const mode = this.state.getMode();
      const pageIndex = this.state.getPageIndex();
      const isPhotoMode = hasPhotos && mode === 'photo';

      const modePhoto = this._el['letter-mode-photo'];
      const modeText = this._el['letter-mode-text'];
      const photoView = this._el['letter-photo-view'];
      const textView = this._el['letter-text-view'];
      const photoImg = this._el['letter-photo-img'];
      const prevBtn = this._el['letter-photo-prev'];
      const nextBtn = this._el['letter-photo-next'];
      const indicator = this._el['letter-page-indicator'];

      if (this._modeBar) {
        this._modeBar.hidden = !hasPhotos;
      }
      if (modePhoto) {
        modePhoto.hidden = !hasPhotos;
        modePhoto.classList.toggle('is-active', isPhotoMode);
        modePhoto.setAttribute('aria-selected', isPhotoMode ? 'true' : 'false');
      }
      if (modeText) {
        modeText.classList.toggle('is-active', !isPhotoMode);
        modeText.setAttribute('aria-selected', !isPhotoMode ? 'true' : 'false');
      }

      if (photoView) photoView.hidden = !isPhotoMode;
      if (textView) textView.hidden = isPhotoMode;

      if (hasPhotos && photoImg) {
        const src = this.photos[pageIndex];
        const frame = photoImg.parentElement || null;
        const token = ++this._letterRenderToken;
        const currentAttr = typeof photoImg.getAttribute === 'function'
          ? String(photoImg.getAttribute('src') || '')
          : '';
        const cacheEntry = src ? this._letterPhotoCache.get(src) : null;
        const alreadyReady = Boolean(
          src && (
            (cacheEntry && cacheEntry.loaded) ||
            (currentAttr === src && photoImg.complete && photoImg.naturalWidth > 0)
          )
        );

        photoImg.setAttribute(
          'alt',
          this.photos.length > 1
            ? `手写信原件 第 ${pageIndex + 1} 页`
            : '手写信原件照片'
        );

        if (alreadyReady) {
          if (frame && frame.classList) frame.classList.remove('is-loading');
          if (currentAttr !== src) {
            photoImg.setAttribute('src', src);
            if ('src' in photoImg) photoImg.src = src;
          }
        } else {
          if (frame && frame.classList) frame.classList.add('is-loading');
          const finishLoad = (ok) => {
            if (token !== this._letterRenderToken) return;
            if (ok && src) {
              const entry = this._letterPhotoCache.get(src) || { loaded: true, img: null };
              entry.loaded = true;
              this._letterPhotoCache.set(src, entry);
            }
            if (frame && frame.classList) frame.classList.remove('is-loading');
          };
          photoImg.onload = () => finishLoad(true);
          photoImg.onerror = () => finishLoad(false);
          photoImg.setAttribute('src', src);
          if ('src' in photoImg) photoImg.src = src;
          if (photoImg.complete && photoImg.naturalWidth > 0) {
            finishLoad(true);
          }
        }
        this._preloadLetterPhotos();
      }

      const multiPage = this.photos.length > 1;
      if (prevBtn) {
        prevBtn.hidden = !multiPage;
        prevBtn.disabled = pageIndex === 0;
      }
      if (nextBtn) {
        nextBtn.hidden = !multiPage;
        nextBtn.disabled = pageIndex >= this.photos.length - 1;
      }
      if (indicator) {
        indicator.hidden = !multiPage;
        indicator.textContent = `${pageIndex + 1} / ${this.photos.length}`;
      }
      if (this._photoToolbar && this._photoToolbar.style) {
        this._photoToolbar.style.justifyContent = multiPage ? '' : 'center';
      }
    }

    _preloadLetterPhotos() {
      if (typeof Image === 'undefined') return;
      this.photos.forEach((url) => {
        if (!url || this._letterPhotoCache.has(url)) return;
        const entry = { loaded: false, img: new Image() };
        this._letterPhotoCache.set(url, entry);
        entry.img.onload = () => {
          entry.loaded = true;
        };
        entry.img.onerror = () => {
          entry.loaded = false;
        };
        entry.img.src = url;
      });
    }

    _syncLightboxPhoto() {
      const lightboxImg = this._el['lightbox-img'];
      const stage = this._el['lightbox-stage'];
      if (!lightboxImg || this.photos.length === 0) return;

      const idx = this.state.getPageIndex();
      const src = this.photos[idx];
      const token = ++this._lightboxRenderToken;
      const cacheEntry = src ? this._letterPhotoCache.get(src) : null;
      const currentAttr = typeof lightboxImg.getAttribute === 'function'
        ? String(lightboxImg.getAttribute('src') || '')
        : '';
      const alreadyReady = Boolean(
        src && (
          (cacheEntry && cacheEntry.loaded) ||
          (currentAttr === src && lightboxImg.complete && lightboxImg.naturalWidth > 0)
        )
      );

      lightboxImg.setAttribute(
        'alt',
        this.photos.length > 1
          ? `手写信放大预览 第 ${idx + 1} 页`
          : '手写信放大预览'
      );

      if (alreadyReady) {
        if (stage && stage.classList) stage.classList.remove('is-loading');
        if (currentAttr !== src) {
          lightboxImg.setAttribute('src', src);
          if ('src' in lightboxImg) lightboxImg.src = src;
        }
        this._setLightboxTransform(1, 0, 0, false);
      } else {
        if (stage && stage.classList) stage.classList.add('is-loading');
        const finishLightbox = (ok) => {
          if (token !== this._lightboxRenderToken) return;
          if (ok && src) {
            const entry = this._letterPhotoCache.get(src) || { loaded: true, img: null };
            entry.loaded = true;
            this._letterPhotoCache.set(src, entry);
          }
          if (stage && stage.classList) stage.classList.remove('is-loading');
          this._setLightboxTransform(1, 0, 0, false);
        };
        lightboxImg.onload = () => finishLightbox(true);
        lightboxImg.onerror = () => finishLightbox(false);
        lightboxImg.setAttribute('src', src);
        if ('src' in lightboxImg) lightboxImg.src = src;
        this._setLightboxTransform(1, 0, 0, false);
        if (lightboxImg.complete && lightboxImg.naturalWidth > 0) {
          finishLightbox(true);
        }
      }
    }

    _clampPan(tx, ty, scale) {
      if (scale <= MIN_LIGHTBOX_SCALE + 0.01) {
        return { tx: 0, ty: 0 };
      }
      const stage = this._el['lightbox-stage'];
      const img = this._el['lightbox-img'];
      const stageW = (stage && stage.clientWidth) || (this.win && this.win.innerWidth) || 360;
      const stageH = (stage && stage.clientHeight) || (this.win && this.win.innerHeight) || 640;
      const baseW = (img && img.offsetWidth) || stageW;
      const baseH = (img && img.offsetHeight) || stageH;

      const overflowX = baseW * scale - stageW;
      const overflowY = baseH * scale - stageH;
      const maxTx = overflowX > 0 ? overflowX / 2 + 24 : 0;
      const maxTy = overflowY > 0 ? overflowY / 2 + 24 : 0;

      return {
        tx: clamp(tx, -maxTx, maxTx),
        ty: clamp(ty, -maxTy, maxTy),
      };
    }

    _setLightboxTransform(scale, tx, ty, animate) {
      const nextScale = clamp(scale, MIN_LIGHTBOX_SCALE, MAX_LIGHTBOX_SCALE);
      const clamped = this._clampPan(tx, ty, nextScale);

      this._scale = nextScale;
      this._tx = clamped.tx;
      this._ty = clamped.ty;

      const zoomed = this._scale > 1.02;
      this.state.setZoom(zoomed);

      const img = this._el['lightbox-img'];
      if (img) {
        img.classList.toggle('is-zoomed', zoomed);
        if (img.style) {
          img.style.transition = animate
            ? 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)'
            : 'none';
          img.style.transform = `translate3d(${this._tx.toFixed(1)}px, ${this._ty.toFixed(1)}px, 0) scale(${this._scale.toFixed(3)})`;
          img.style.cursor = zoomed
            ? (this._mouseDragging ? 'grabbing' : 'grab')
            : 'zoom-in';
        }
      }

      const toggleBtn = this._el['lightbox-zoom-toggle'];
      if (toggleBtn) {
        toggleBtn.textContent = zoomed ? '还原' : '放大';
        toggleBtn.setAttribute('aria-pressed', zoomed ? 'true' : 'false');
      }

      const hint = this._el['lightbox-hint'];
      if (hint) {
        hint.textContent = zoomed
          ? '拖动查看字迹细节 · 双击或点按钮还原'
          : '双指或双击放大阅读字迹';
      }
    }

    _zoomAroundPoint(targetScale, clientX, clientY, animate) {
      const stage = this._el['lightbox-stage'];
      if (!stage || typeof stage.getBoundingClientRect !== 'function') {
        this._setLightboxTransform(targetScale, 0, 0, animate);
        return;
      }

      const rect = stage.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const px = clientX - centerX;
      const py = clientY - centerY;

      const prevScale = this._scale || 1;
      const nextScale = clamp(targetScale, MIN_LIGHTBOX_SCALE, MAX_LIGHTBOX_SCALE);
      const ratio = nextScale / prevScale;

      const nextTx = px - (px - this._tx) * ratio;
      const nextTy = py - (py - this._ty) * ratio;
      this._setLightboxTransform(nextScale, nextTx, nextTy, animate);
    }

    _openLightbox() {
      if (this.photos.length === 0) return;
      const lightbox = this._el['letter-lightbox'];
      if (!lightbox) return;

      this._lastFocusedEl = this.doc.activeElement || null;
      if (this.doc.body && this.doc.body.style) {
        this._prevBodyOverflow = this.doc.body.style.overflow;
        this.doc.body.style.overflow = 'hidden';
      }

      this._lightboxOpen = true;
      this._lastTapTime = 0;
      this._suppressClickUntil = 0;
      lightbox.hidden = false;
      this._syncLightboxPhoto();

      const closeBtn = this._el['lightbox-close'];
      if (closeBtn && typeof closeBtn.focus === 'function') {
        closeBtn.focus();
      }
    }

    _closeLightbox() {
      const lightbox = this._el['letter-lightbox'];
      if (!this._lightboxOpen && (!lightbox || lightbox.hidden)) {
        return;
      }

      this._lightboxOpen = false;
      this._pinchActive = false;
      this._didPinchInGesture = false;
      this._mouseDragging = false;
      this._mouseDragged = false;

      if (lightbox) {
        lightbox.hidden = true;
      }

      this._setLightboxTransform(1, 0, 0, false);

      if (this.doc && this.doc.body && this.doc.body.style) {
        this.doc.body.style.overflow = this._prevBodyOverflow || '';
      }

      if (this._lastFocusedEl && typeof this._lastFocusedEl.focus === 'function') {
        try {
          this._lastFocusedEl.focus();
        } catch (_err) {
          // 忽略已销毁元素的焦点恢复异常
        }
      }
      this._lastFocusedEl = null;
    }

    _bindLightboxEvents() {
      const stage = this._el['lightbox-stage'];
      const img = this._el['lightbox-img'];
      const zoomToggle = this._el['lightbox-zoom-toggle'];
      const closeBtn = this._el['lightbox-close'];

      if (zoomToggle) {
        zoomToggle.addEventListener('click', () => {
          if (this._scale > 1.05) {
            this._setLightboxTransform(1, 0, 0, true);
          } else {
            this._setLightboxTransform(DOUBLE_TAP_SCALE, 0, 0, true);
          }
        });
      }

      if (closeBtn) {
        closeBtn.addEventListener('click', () => this._closeLightbox());
      }

      if (stage) {
        // 阻止点击背景之外的拖拽误关闭
        stage.addEventListener('click', (event) => {
          if (Date.now() < this._suppressClickUntil) return;
          if (event.target === stage && !this._mouseDragged) {
            this._closeLightbox();
          }
          this._mouseDragged = false;
        });

        stage.addEventListener('touchstart', (event) => {
          if (!this._lightboxOpen || !event.touches) return;

          if (event.touches.length === 2) {
            const t1 = event.touches[0];
            const t2 = event.touches[1];
            this._pinchActive = true;
            this._didPinchInGesture = true;
            this._touchMoved = true;
            this._pinchStartDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
            this._pinchStartScale = this._scale;
            this._pinchStartTx = this._tx;
            this._pinchStartTy = this._ty;
            this._pinchStartMidX = (t1.clientX + t2.clientX) / 2;
            this._pinchStartMidY = (t1.clientY + t2.clientY) / 2;
          } else if (event.touches.length === 1) {
            const t = event.touches[0];
            this._pinchActive = false;
            this._didPinchInGesture = false;
            this._touchMoved = false;
            this._touchDragStartX = t.clientX;
            this._touchDragStartY = t.clientY;
            this._touchDragStartTx = this._tx;
            this._touchDragStartTy = this._ty;
          }
        }, { passive: true });

        stage.addEventListener('touchmove', (event) => {
          if (!this._lightboxOpen || !event.touches) return;

          if (event.touches.length === 2) {
            event.preventDefault();
            const t1 = event.touches[0];
            const t2 = event.touches[1];
            const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
            if (this._pinchStartDist <= 0) return;

            const midX = (t1.clientX + t2.clientX) / 2;
            const midY = (t1.clientY + t2.clientY) / 2;
            const nextScale = clamp(
              this._pinchStartScale * (dist / this._pinchStartDist),
              MIN_LIGHTBOX_SCALE,
              MAX_LIGHTBOX_SCALE
            );

            const rect = typeof stage.getBoundingClientRect === 'function'
              ? stage.getBoundingClientRect()
              : { left: 0, top: 0, width: 360, height: 640 };
            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;

            const qx = (this._pinchStartMidX - centerX - this._pinchStartTx) / (this._pinchStartScale || 1);
            const qy = (this._pinchStartMidY - centerY - this._pinchStartTy) / (this._pinchStartScale || 1);
            const rawTx = (midX - centerX) - qx * nextScale;
            const rawTy = (midY - centerY) - qy * nextScale;

            this._setLightboxTransform(nextScale, rawTx, rawTy, false);
          } else if (event.touches.length === 1 && !this._pinchActive) {
            // 始终阻止灯箱内单指滑动穿透到微信 WebView 页面弹性滚动
            event.preventDefault();
            const t = event.touches[0];
            const dx = t.clientX - this._touchDragStartX;
            const dy = t.clientY - this._touchDragStartY;

            if (this._scale > 1.01) {
              if (Math.hypot(dx, dy) > 6) {
                this._touchMoved = true;
              }
              this._setLightboxTransform(
                this._scale,
                this._touchDragStartTx + dx,
                this._touchDragStartTy + dy,
                false
              );
            } else if (Math.hypot(dx, dy) > 10) {
              this._touchMoved = true;
            }
          }
        }, { passive: false });

        const handleTouchEnd = (event) => {
          if (!this._lightboxOpen) return;
          const remaining = event.touches ? event.touches.length : 0;

          if (remaining === 1) {
            // 从双指抬起一根手指后，平滑重锚单指拖动起点，避免跳变
            const t = event.touches[0];
            this._pinchActive = false;
            this._touchDragStartX = t.clientX;
            this._touchDragStartY = t.clientY;
            this._touchDragStartTx = this._tx;
            this._touchDragStartTy = this._ty;
            return;
          }

          if (remaining === 0) {
            this._pinchActive = false;
            if (this._scale <= 1.04) {
              this._setLightboxTransform(1, 0, 0, true);
            }

            if (
              event.type === 'touchend' &&
              !this._didPinchInGesture &&
              !this._touchMoved &&
              event.changedTouches &&
              event.changedTouches.length === 1
            ) {
              const t = event.changedTouches[0];
              const now = Date.now();
              const isDoubleTap =
                now - this._lastTapTime <= DOUBLE_TAP_MS &&
                Math.hypot(t.clientX - this._lastTapX, t.clientY - this._lastTapY) <= DOUBLE_TAP_DIST_PX;

              if (isDoubleTap) {
                this._lastTapTime = 0;
                this._suppressClickUntil = now + 420;
                if (this._scale > 1.05) {
                  this._setLightboxTransform(1, 0, 0, true);
                } else {
                  this._zoomAroundPoint(DOUBLE_TAP_SCALE, t.clientX, t.clientY, true);
                }
              } else {
                this._lastTapTime = now;
                this._lastTapX = t.clientX;
                this._lastTapY = t.clientY;
              }
            }

            this._didPinchInGesture = false;
            this._touchMoved = false;
          }
        };

        stage.addEventListener('touchend', handleTouchEnd, { passive: true });
        stage.addEventListener('touchcancel', handleTouchEnd, { passive: true });

        // 桌面端鼠标拖拽平移与双击放大
        stage.addEventListener('mousedown', (event) => {
          if (!this._lightboxOpen || event.button !== 0) return;
          if (event.target === img) {
            event.preventDefault();
          }
          if (this._scale <= 1.02) {
            this._mouseDragging = false;
            this._mouseDragged = false;
            return;
          }
          this._mouseDragging = true;
          this._mouseDragged = false;
          this._mouseStartX = event.clientX;
          this._mouseStartY = event.clientY;
          this._mouseStartTx = this._tx;
          this._mouseStartTy = this._ty;
          if (img && img.style) {
            img.style.cursor = 'grabbing';
          }
        });
      }

      if (img) {
        img.addEventListener('dblclick', (event) => {
          if (!this._lightboxOpen || Date.now() < this._suppressClickUntil) return;
          if (this._scale > 1.05) {
            this._setLightboxTransform(1, 0, 0, true);
          } else {
            this._zoomAroundPoint(DOUBLE_TAP_SCALE, event.clientX, event.clientY, true);
          }
        });
      }

      if (this.win && typeof this.win.addEventListener === 'function') {
        this.win.addEventListener('mousemove', (event) => {
          if (!this._mouseDragging || !this._lightboxOpen) return;
          const dx = event.clientX - this._mouseStartX;
          const dy = event.clientY - this._mouseStartY;
          if (Math.hypot(dx, dy) > 4) {
            this._mouseDragged = true;
          }
          this._setLightboxTransform(
            this._scale,
            this._mouseStartTx + dx,
            this._mouseStartTy + dy,
            false
          );
        });

        this.win.addEventListener('mouseup', () => {
          if (!this._mouseDragging) return;
          this._mouseDragging = false;
          const targetImg = this._el['lightbox-img'];
          if (targetImg && targetImg.style && this._scale > 1.02) {
            targetImg.style.cursor = 'grab';
          }
        });

        this.win.addEventListener('resize', () => {
          if (this._lightboxOpen) {
            this._setLightboxTransform(this._scale, this._tx, this._ty, false);
          }
        });
      }

      if (this.doc && typeof this.doc.addEventListener === 'function') {
        this.doc.addEventListener('keydown', (event) => {
          if (this._lightboxOpen && event.key === 'Escape') {
            this._closeLightbox();
          }
        });
      }
    }

    _bindGiftEvents() {
      const giftBtn = this._el['gift-box-btn'];
      const replayBtn = this._el['replay-btn'];

      if (giftBtn) {
        giftBtn.addEventListener('click', () => this._openGift());
      }

      if (replayBtn) {
        replayBtn.addEventListener('click', () => {
          if (this.particles && typeof this.particles.stopFinaleFireworks === 'function') {
            this.particles.stopFinaleFireworks();
          }
          this.reset();
          if (this.onReplay) {
            this.onReplay();
          } else if (this.onActChange) {
            this.onActChange('journey');
          }
        });
      }
    }

    _openGift() {
      if (this._giftOpening || this._giftOpened) return;
      this._giftOpening = true;

      const giftBtn = this._el['gift-box-btn'];
      const boxStage = this._el['gift-box-stage'];
      const revealCard = this._el['gift-reveal-card'];

      if (giftBtn) {
        giftBtn.classList.add('is-opening');
      }

      this._burstFromElement(giftBtn, 28);
      if (this.particles && typeof this.particles.startFinaleFireworks === 'function') {
        this.particles.startFinaleFireworks();
      }

      const reduced = this._isReducedMotion();
      const wobbleDelay = reduced ? 80 : 540;
      const revealDelay = reduced ? 40 : 320;

      this._schedule(() => {
        if (giftBtn) {
          giftBtn.classList.remove('is-opening');
          giftBtn.classList.add('is-opened');
        }
        this._schedule(() => {
          this._giftOpening = false;
          this._giftOpened = true;
          if (boxStage) boxStage.hidden = true;
          if (revealCard) revealCard.hidden = false;
          this._burstFromElement(revealCard, 20);
        }, revealDelay);
      }, wobbleDelay);
    }

    enterLetterAct() {
      if (!this._initialized) {
        this.init();
      }
      this._closeLightbox();
      this._preloadLetterPhotos();
      if (this.particles && typeof this.particles.stopFinaleFireworks === 'function') {
        this.particles.stopFinaleFireworks();
      }
      if (this.onActChange) {
        this.onActChange('letter');
      }
    }

    enterGiftAct() {
      if (!this._initialized) {
        this.init();
      }
      this._closeLightbox();
      if (this.onActChange) {
        this.onActChange('gift');
      }
    }

    reset() {
      this._clearTimers();
      this._closeLightbox();

      if (this.particles && typeof this.particles.stopFinaleFireworks === 'function') {
        this.particles.stopFinaleFireworks();
      }

      this._envelopeOpening = false;
      this._envelopeOpened = false;
      this._giftOpening = false;
      this._giftOpened = false;

      this.state.reset();

      const envelope = this._el['wax-envelope'];
      const envStage = this._el['envelope-stage'];
      const panel = this._el['letter-panel'];
      const giftBtn = this._el['gift-box-btn'];
      const boxStage = this._el['gift-box-stage'];
      const revealCard = this._el['gift-reveal-card'];

      if (envelope) {
        envelope.classList.remove('is-opening');
        envelope.classList.remove('is-opened');
      }
      if (envStage) envStage.hidden = false;
      if (panel) panel.hidden = true;

      if (giftBtn) {
        giftBtn.classList.remove('is-opening');
        giftBtn.classList.remove('is-opened');
      }
      if (boxStage) boxStage.hidden = false;
      if (revealCard) revealCard.hidden = true;

      this._renderLetterView();
    }
  }

  root.FinaleLogic = FinaleLogic;
  root.FinaleController = FinaleController;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { FinaleLogic, FinaleController };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
