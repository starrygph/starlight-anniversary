/**
 * app.js — 四幕一周年纪念旅程主控编排器
 * 负责初始化背景星空、背景音乐（含微信自动播放桥接）、四幕切换、控制器串联与图片容错兜底。
 */
(function (root) {
  'use strict';

  const ACT_IDS = {
    cover: 'act-cover',
    journey: 'act-journey',
    letter: 'act-letter',
    gift: 'act-gift',
  };

  /**
   * 生成零外链的内联 SVG 星空兜底图（仅在某张图片加载失败时触发）。
   */
  function buildFallbackImageDataUri() {
    const svg = [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800">',
      '<defs>',
      '<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">',
      '<stop offset="0%" stop-color="#0b1026"/>',
      '<stop offset="55%" stop-color="#19163b"/>',
      '<stop offset="100%" stop-color="#2a1b43"/>',
      '</linearGradient>',
      '<radialGradient id="glow" cx="50%" cy="44%" r="42%">',
      '<stop offset="0%" stop-color="#f5d59c" stop-opacity="0.34"/>',
      '<stop offset="60%" stop-color="#ff7aa8" stop-opacity="0.12"/>',
      '<stop offset="100%" stop-color="#0b1026" stop-opacity="0"/>',
      '</radialGradient>',
      '</defs>',
      '<rect width="600" height="800" fill="url(#sky)"/>',
      '<circle cx="300" cy="352" r="240" fill="url(#glow)"/>',
      '<circle cx="118" cy="146" r="2.6" fill="#faf6ef" opacity="0.82"/>',
      '<circle cx="486" cy="184" r="2.2" fill="#f5d59c" opacity="0.9"/>',
      '<circle cx="176" cy="260" r="1.8" fill="#cfd9ff" opacity="0.72"/>',
      '<circle cx="422" cy="242" r="1.6" fill="#faf6ef" opacity="0.65"/>',
      '<circle cx="142" cy="520" r="2" fill="#ff9ec2" opacity="0.58"/>',
      '<circle cx="458" cy="560" r="2.4" fill="#f5d59c" opacity="0.68"/>',
      '<path d="M300 302l10 26 26 10-26 10-10 26-10-26-26-10 26-10z" fill="#ffe8be" opacity="0.92"/>',
      '<text x="300" y="424" text-anchor="middle" fill="#faf6ef" font-size="28" font-family="serif" letter-spacing="4">星光正在赶来</text>',
      '<text x="300" y="468" text-anchor="middle" fill="#d4cfe6" font-size="18" font-family="sans-serif" opacity="0.86">暂未读取到照片 · 请检查 assets 目录路径</text>',
      '</svg>',
    ].join('');

    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

  function installImageFallback(doc) {
    if (!doc || typeof doc.addEventListener !== 'function') return;
    const fallbackUri = buildFallbackImageDataUri();

    doc.addEventListener('error', (event) => {
      const target = event && event.target;
      if (!target || String(target.tagName || '').toUpperCase() !== 'IMG') return;

      const currentSrc = typeof target.getAttribute === 'function'
        ? String(target.getAttribute('src') || '')
        : String(target.src || '');

      if (!currentSrc || currentSrc === fallbackUri || currentSrc.indexOf('data:image/svg+xml') === 0) {
        return;
      }

      if (typeof target.setAttribute === 'function') {
        target.setAttribute('src', fallbackUri);
      } else {
        target.src = fallbackUri;
      }
    }, true);
  }

  function initApp(opts = {}) {
    const doc = opts.doc || (typeof document !== 'undefined' ? document : null);
    const win = opts.win || (typeof window !== 'undefined' ? window : null);
    if (!doc) return null;

    const content = opts.content || root.ANNIVERSARY_CONTENT || {};
    const meta = content.meta || {};
    const bgmCfg = content.bgm || {};

    if (meta.pageTitle) {
      doc.title = meta.pageTitle;
    }

    installImageFallback(doc);

    const phoneStage = typeof doc.querySelector === 'function'
      ? doc.querySelector('.phone-stage')
      : null;

    let currentAct = null;

    function scrollActiveActToTop() {
      if (phoneStage) {
        phoneStage.scrollTop = 0;
      }
      if (win && typeof win.scrollTo === 'function') {
        try {
          win.scrollTo({ top: 0, behavior: 'auto' });
        } catch (_err) {
          win.scrollTo(0, 0);
        }
      }
    }

    function setActiveAct(actName) {
      const targetKey = ACT_IDS[actName] ? actName : 'cover';
      const changed = currentAct !== targetKey;
      currentAct = targetKey;

      Object.keys(ACT_IDS).forEach((key) => {
        const el = doc.getElementById(ACT_IDS[key]);
        if (!el) return;
        const active = key === targetKey;
        el.hidden = !active;
        if (el.classList && typeof el.classList.toggle === 'function') {
          el.classList.toggle('is-active', active);
        }
      });

      if (changed) {
        scrollActiveActToTop();
      }
    }

    // 1. 星空粒子、飘雪与心形烟花引擎
    const canvasEl = doc.getElementById('starlight-canvas');
    const particles = root.StarlightCanvas && canvasEl
      ? new root.StarlightCanvas(canvasEl, { win: win || undefined })
      : null;
    if (particles && typeof particles.start === 'function') {
      particles.start();
    }

    // 2. 背景音乐控制器（含 iOS Safari / 微信桥接自动播放与右上角黑胶按钮）
    const audioEl = doc.getElementById('bgm-audio');
    const bgmToggleBtn = doc.getElementById('bgm-toggle');
    const bgmTitleEl = doc.getElementById('bgm-title');

    if (audioEl && bgmCfg.src) {
      audioEl.setAttribute('src', bgmCfg.src);
    }
    if (bgmTitleEl && bgmCfg.title) {
      bgmTitleEl.textContent = bgmCfg.title;
    }

    const bgm = root.BgmController && audioEl
      ? new root.BgmController(audioEl, bgmToggleBtn, {
        targetVolume: bgmCfg.targetVolume,
        fadeDurationMs: bgmCfg.fadeDurationMs,
      })
      : null;

    if (bgm) {
      bgm.bindWeChatAutoplay(doc, win);
      if (typeof bgm.installGestureRecovery === 'function') {
        bgm.installGestureRecovery(doc);
      }
      if (bgmToggleBtn) {
        bgmToggleBtn.addEventListener('click', () => {
          bgm.toggle();
        });
      }
    }

    // 3. 第三、四幕控制器（火漆信封、手写信双模式与放大灯箱、丝带礼盒揭晓）
    let journey = null;
    const finale = root.FinaleController
      ? new root.FinaleController({
        content,
        rootDoc: doc,
        particles,
        onActChange(actId) {
          setActiveAct(actId);
        },
        onReplay() {
          if (particles && typeof particles.stopFinaleFireworks === 'function') {
            particles.stopFinaleFireworks();
          }
          if (journey && typeof journey.reset === 'function') {
            journey.reset('journey');
          } else {
            setActiveAct('journey');
          }
        },
      })
      : null;

    // 4. 第一、二幕控制器（封面密码锁与十二个月星光旅途拍立得）
    journey = root.JourneyController
      ? new root.JourneyController({
        content,
        rootDoc: doc,
        particles,
        bgm,
        onActChange(actId) {
          setActiveAct(actId);
        },
        onEnterFinale() {
          if (finale && typeof finale.enterLetterAct === 'function') {
            finale.enterLetterAct();
          } else {
            setActiveAct('letter');
          }
        },
      })
      : null;

    if (journey && typeof journey.init === 'function') {
      journey.init();
    }
    if (finale && typeof finale.init === 'function') {
      finale.init();
    }

    setActiveAct('cover');

    return {
      particles,
      bgm,
      journey,
      finale,
      setActiveAct,
    };
  }

  const AnniversaryApp = {
    buildFallbackImageDataUri,
    installImageFallback,
    initApp,
  };

  root.AnniversaryApp = AnniversaryApp;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = AnniversaryApp;
  }

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        initApp({ doc: document, win: window });
      }, { once: true });
    } else {
      initApp({ doc: document, win: window });
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
