/**
 * BgmController — 背景音乐控制与平滑淡入（兼容 iOS Safari / 微信 / 安卓手机浏览器自动播放限制）
 * 支持浏览器 <script> 全局挂载与 Node.js (module.exports) 双兼容。
 */
(function (root) {
  'use strict';

  function isAutoplayBlockedError(err) {
    if (!err) return false;
    const name = String(err.name || '');
    const msg = String(err.message || '');
    return (
      name === 'NotAllowedError' ||
      /NotAllowedError|user didn't interact|gesture|autoplay/i.test(msg)
    );
  }

  class BgmController {
    /**
     * @param {HTMLAudioElement} audioEl
     * @param {HTMLElement} toggleBtn
     * @param {object} [opts]
     * @param {number} [opts.targetVolume=0.72]
     * @param {number} [opts.fadeDurationMs=1200]
     * @param {Function} [opts.onStateChange]
     */
    constructor(audioEl, toggleBtn, opts = {}) {
      this.audioEl = audioEl || null;
      this.toggleBtn = toggleBtn || null;
      this.targetVolume = typeof opts.targetVolume === 'number'
        ? Math.max(0, Math.min(1, opts.targetVolume))
        : 0.72;
      this.fadeDurationMs = typeof opts.fadeDurationMs === 'number' && opts.fadeDurationMs >= 0
        ? opts.fadeDurationMs
        : 1200;
      this.onStateChange = typeof opts.onStateChange === 'function' ? opts.onStateChange : null;

      this._playing = false;
      this._failed = false;
      this._wantPlay = false;
      this._userPaused = false;
      this._internalAction = false;
      this._fadeTimer = null;
      this._fadeResolve = null;
      this._weChatBound = false;
      this._gestureRecoveryBound = false;

      this._bindAudioEvents();
      this._syncUi();
    }

    _bindAudioEvents() {
      if (!this.audioEl || typeof this.audioEl.addEventListener !== 'function') {
        return;
      }

      const handlePauseOrEnded = () => {
        if (this._internalAction) return;
        this._clearFade();
        if (!this._playing) return;
        this._playing = false;
        this._syncUi();
      };

      const handlePlay = () => {
        if (this._internalAction) return;
        if (this._playing) return;
        this._userPaused = false;
        this._playing = true;
        this._failed = false;
        this._syncUi();
      };

      const handleError = () => {
        this._clearFade();
        this._playing = false;
        this._failed = true;
        this._syncUi();
      };

      this.audioEl.addEventListener('pause', handlePauseOrEnded);
      this.audioEl.addEventListener('ended', handlePauseOrEnded);
      this.audioEl.addEventListener('play', handlePlay);
      this.audioEl.addEventListener('playing', handlePlay);
      this.audioEl.addEventListener('error', handleError);
    }

    getState() {
      return {
        playing: this._playing,
        failed: this._failed,
      };
    }

    _syncUi() {
      if (this.toggleBtn) {
        if (typeof this.toggleBtn.setAttribute === 'function') {
          this.toggleBtn.setAttribute('aria-pressed', this._playing ? 'true' : 'false');
        }
        if (this.toggleBtn.classList && typeof this.toggleBtn.classList.toggle === 'function') {
          this.toggleBtn.classList.toggle('is-playing', this._playing);
          this.toggleBtn.classList.toggle('is-failed', this._failed);
        }
      }
      if (this.onStateChange) {
        this.onStateChange(this.getState());
      }
    }

    _clearFade() {
      if (this._fadeTimer !== null) {
        clearInterval(this._fadeTimer);
        this._fadeTimer = null;
      }
      if (this._fadeResolve) {
        const resolve = this._fadeResolve;
        this._fadeResolve = null;
        resolve();
      }
    }

    _fadeIn(startVolume) {
      this._clearFade();
      if (!this.audioEl) return Promise.resolve();

      const target = this.targetVolume;
      const duration = this.fadeDurationMs;

      if (duration <= 0 || startVolume >= target) {
        this.audioEl.volume = target;
        return Promise.resolve();
      }

      const steps = Math.max(2, Math.min(20, Math.round(duration / 30)));
      const intervalMs = Math.max(10, Math.floor(duration / steps));
      let currentStep = 0;

      this.audioEl.volume = startVolume;

      return new Promise((resolve) => {
        this._fadeResolve = resolve;
        this._fadeTimer = setInterval(() => {
          if (!this._playing || !this.audioEl) {
            this._clearFade();
            return;
          }
          currentStep += 1;
          const ratio = Math.min(1, currentStep / steps);
          const nextVol = startVolume + (target - startVolume) * ratio;
          this.audioEl.volume = Number(Math.min(target, nextVol).toFixed(4));
          if (currentStep >= steps) {
            this.audioEl.volume = target;
            this._clearFade();
          }
        }, intervalMs);
      });
    }

    async unlockAndPlay() {
      if (!this.audioEl || typeof this.audioEl.play !== 'function') {
        this._playing = false;
        this._failed = true;
        this._syncUi();
        return this.getState();
      }

      this._clearFade();
      this._wantPlay = true;
      this._userPaused = false;

      // 始终确保取消静音且以清晰可听的初始音量起步，避免部分手机 WebView 在 volume=0 后锁死无声
      const startVol = this.fadeDurationMs <= 0
        ? this.targetVolume
        : Math.min(this.targetVolume, Math.max(0.35, Number((this.targetVolume * 0.5).toFixed(2))));

      try {
        this.audioEl.muted = false;
        this.audioEl.volume = startVol;

        // 若之前加载异常（networkState === 3 / error），重试前重新 load()
        if (this.audioEl.error && typeof this.audioEl.load === 'function') {
          this.audioEl.load();
        }

        let playResult;
        this._internalAction = true;
        try {
          playResult = this.audioEl.play();
        } finally {
          this._internalAction = false;
        }
        if (playResult && typeof playResult.then === 'function') {
          await playResult;
        }
        this._playing = true;
        this._failed = false;
        this._syncUi();
        await this._fadeIn(startVol);
      } catch (err) {
        this._playing = false;
        this._failed = !isAutoplayBlockedError(err);
        this._syncUi();
      }

      return this.getState();
    }

    async toggle() {
      if (!this.audioEl) {
        return this.getState();
      }

      if (this._playing) {
        this._wantPlay = false;
        this._userPaused = true;
        this._clearFade();
        this._internalAction = true;
        try {
          if (typeof this.audioEl.pause === 'function') {
            this.audioEl.pause();
          }
        } finally {
          this._internalAction = false;
        }
        this._playing = false;
        this._syncUi();
        return this.getState();
      }

      return this.unlockAndPlay();
    }

    /**
     * 若输入密码时的自动播放被部分手机浏览器拦截，在用户下一次真实点击/触碰屏幕时自动补播。
     */
    installGestureRecovery(doc) {
      if (this._gestureRecoveryBound) return;
      const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
      if (!targetDoc || typeof targetDoc.addEventListener !== 'function') return;

      this._gestureRecoveryBound = true;
      const onGesture = (event) => {
        if (!this._wantPlay || this._playing || this._userPaused) {
          return;
        }
        if (this.toggleBtn && event && event.target) {
          if (event.target === this.toggleBtn || (typeof this.toggleBtn.contains === 'function' && this.toggleBtn.contains(event.target))) {
            return;
          }
        }
        this.unlockAndPlay();
      };

      targetDoc.addEventListener('click', onGesture, true);
      targetDoc.addEventListener('touchend', onGesture, { capture: true, passive: true });
    }

    bindWeChatAutoplay(doc, win) {
      if (this._weChatBound) return;
      const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
      const targetWin = win || (typeof window !== 'undefined' ? window : null);
      if (!targetDoc && !targetWin) return;

      this._weChatBound = true;
      const triggerPlay = () => {
        if (this._playing || this._userPaused) {
          return;
        }
        if (targetWin && targetWin.WeixinJSBridge && typeof targetWin.WeixinJSBridge.invoke === 'function') {
          try {
            targetWin.WeixinJSBridge.invoke('getNetworkType', {}, () => {
              if (this._playing || this._userPaused) {
                return;
              }
              this.unlockAndPlay();
            });
            return;
          } catch (_err) {
            // 忽略微信桥接异常，回退普通播放尝试
          }
        }
        this.unlockAndPlay();
      };

      if (targetDoc && typeof targetDoc.addEventListener === 'function') {
        targetDoc.addEventListener('WeixinJSBridgeReady', triggerPlay, { once: true });
      }
    }
  }

  root.BgmController = BgmController;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { BgmController };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
