/* ============================================================
   MUSI · 首屏声场
   数据链与档位照搬《青春创·歌》站的实测结论：
   <源> → AnalyserNode(1024/.35/-94) → 20 段对数分频(50–4000Hz)
   → pow(.92) 轻微伽马 + 静态高频补偿 → 快攻慢放 → DOM 条高
   三条红线：不匀速晃、不靠 BPM 猜拍、不空转假装在跳。
   ============================================================ */
(function () {
  'use strict';

  var FIELD = document.getElementById('heroField');
  var REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- 档位（实测出来的，不要回退） ---------- */
  var VW = window.innerWidth;
  var WAVE_N = VW < 760 ? 14 : VW < 1200 ? 26 : 36;
  var MAXH = VW < 760 ? 34 : 48;
  var F0 = 50, F1 = 2600;

  /* ---------- 注入竖条 ---------- */
  var wave = FIELD && FIELD.querySelector('.hf-wave');
  var bars = [], caps = [], capHold = [];
  if (wave) {
    for (var i = 0; i < WAVE_N; i++) {
      var b = document.createElement('i');
      var em = document.createElement('em');
      b.appendChild(em);
      wave.appendChild(b);
      bars.push(b); caps.push(em); capHold.push(0);
    }
  }

  /* ---------- 程序化和声：调音中的一把琴 ---------- */
  var AC = window.AudioContext || window.webkitAudioContext;
  var actx = window.__musiCtx || null;
  var master = null, ana = null, freqData = null, bands = null, binHz = 1;
  var MODE = 'idle';           // idle | armed | live | off
  var VOL = 0.42, cur = 0, want = 0;
  var MEDIA_URL = 'assets/audio/bgm.mp3';
  var audioEl = null, mediaSrc = null;
  var userMuted = false;   // 用户主动关声后，手势不再自动开

  // A 小调上的慢速分解：A3 C4 E4 A4 G4 E4 C4 G3
  var ARP = [220.00, 261.63, 329.63, 440.00, 392.00, 329.63, 261.63, 196.00];

  function buildAudio() {
    if (!AC) return false;
    if (!actx) { try { actx = new AC(); } catch (e) { return false; } }
    if (master) return true;

    var bus = actx.createGain();
    bus.gain.value = 1;
    master = actx.createGain();
    master.gain.value = 0;
    ana = actx.createAnalyser();
    ana.fftSize = 1024;
    ana.smoothingTimeConstant = 0.35;
    ana.minDecibels = -94;
    // 旁链：分析器听"推子之前"的信号，渐入/静音都不影响视觉
    bus.connect(ana);
    bus.connect(master);
    master.connect(actx.destination);
    // 状态一变就同步界面：running 就是出声，suspended 就是等手势
    actx.onstatechange = function () {
      if (!audioEl) return;
      if (actx.state === 'running' && !userMuted) setMode('live');
      else if (!userMuted) setMode('armed');
    };
    window.__musiBus = bus;
    window.__musiAna = ana;
    freqData = new Uint8Array(ana.frequencyBinCount);
    binHz = actx.sampleRate / ana.fftSize;   // ← 必须是这个，不是 sampleRate/2/fftSize

    // 频段：50–4000Hz 对数分 20 段
    bands = [];
    for (var i = 0; i < WAVE_N; i++) {
      var a = F0 * Math.pow(F1 / F0, i / WAVE_N);
      var b2 = F0 * Math.pow(F1 / F0, (i + 1) / WAVE_N);
      bands.push([Math.max(1, Math.floor(a / binHz)), Math.max(2, Math.floor(b2 / binHz))]);
    }

    // 背景音乐：整段音频，首尾已做淡入淡出，loop 接缝无声
    audioEl = new Audio();
    audioEl.src = MEDIA_URL;
    audioEl.loop = true;
    audioEl.preload = 'auto';
    audioEl.setAttribute('playsinline', '');
    try {
      mediaSrc = actx.createMediaElementSource(audioEl);
      mediaSrc.connect(bus);
    } catch (e) { mediaSrc = null; }
    window.__musiAudio = audioEl;

    // 跨页续播：跳页时把位置记在 sessionStorage，新页从同一处接上
    var savedT = 0, savedMute = false, savedAt = 0;
    try {
      savedT = parseFloat(sessionStorage.getItem('musi_t') || '0') || 0;
      savedMute = sessionStorage.getItem('musi_mute') === '1';
      savedAt = parseFloat(sessionStorage.getItem('musi_ts') || '0') || 0;
    } catch (e) {}
    function seekResume() {
      if (!(savedT > 0.5) || !audioEl.duration) return;
      var gap = savedAt ? (Date.now() - savedAt) / 1000 : 0;
      if (gap < 0 || gap > 30) gap = 0;
      var t = (savedT + gap) % audioEl.duration;
      if (t < audioEl.duration - 1) audioEl.currentTime = t;
    }
    if (savedT > 0.5) audioEl.addEventListener('loadedmetadata', seekResume, { once: true });
    if (audioEl.readyState >= 1) seekResume();
    audioEl.__resumeMuted = savedMute;

    var lastSave = 0;
    audioEl.addEventListener('timeupdate', function () {
      var now = Date.now();
      if (now - lastSave < 900) return;
      lastSave = now;
      try {
        sessionStorage.setItem('musi_t', audioEl.currentTime.toFixed(2));
        sessionStorage.setItem('musi_ts', String(Date.now()));
        sessionStorage.setItem('musi_mute', (audioEl.muted || MODE === 'off') ? '1' : '0');
      } catch (e) {}
    });

    // 一进来就起播：先按有声试，被策略打回就静音起播，等第一个手势再开口
    // 先静音起播（浏览器一定放行），再试着直接出声；被打回就静音续走等手势
    audioEl.muted = true;
    var p = audioEl.play();
    if (p && p.then) {
      p.then(function () {
        if (audioEl.__resumeMuted) { userMuted = true; setMode('off'); return; }
        turnOn(true);
        audioEl.muted = false;
        setTimeout(function () {
          if (audioEl.paused) {
            audioEl.muted = true;
            var q = audioEl.play();
            if (q && q.catch) q.catch(function () {});
            setMode('armed');
          }
        }, 350);
      }).catch(function () {});
    } else if (p && p.catch) {
      p.catch(function () {});
    }
    return true;
  }

  function unmute() {
    if (!audioEl) return;
    audioEl.muted = false;
    var p2 = audioEl.paused ? audioEl.play() : null;
    if (p2 && p2.catch) p2.catch(function () {
      // 被策略打回去：退回静音继续走，等下一次交互
      audioEl.muted = true;
      var q = audioEl.play();
      if (q && q.catch) q.catch(function () {});
    });
    if (actx && actx.state !== 'running') {
      var r = actx.resume();
      if (r && r.catch) r.catch(function () {});
    }
  }

  /* ---------- 三态机 ---------- */
  function setMode(m) {
    MODE = m;
    window.__musiLive = (m === 'live');
    if (FIELD) FIELD.setAttribute('data-live', m === 'live' ? 'true' : 'false');
    var btn = document.getElementById('bgmBtn');
    if (btn) {
      btn.setAttribute('data-mode', m);
      btn.setAttribute('aria-pressed', m === 'live' ? 'true' : 'false');
      var lab = btn.querySelector('.bgm-lab');
      if (lab) lab.textContent = m === 'live' ? '声音' : m === 'off' ? '静音' : '开声';
      if (m === 'armed' && !userMuted) btn.classList.add('is-hint');
      else btn.classList.remove('is-hint');
    }
    var tag = FIELD && FIELD.querySelector('.hf-tag span');
    if (tag) tag.textContent = m === 'live' ? '正在出声' : m === 'off' ? '已静音' : '静音 · 点一下';
  }

  function boot() {
    if (!buildAudio()) return setMode('off');
    setMode(actx.state === 'running' ? 'live' : 'armed');
    if (actx.state === 'running') turnOn(true);
  }

  function turnOn(fast) {
    if (!actx) return;
    userMuted = false;
    unmute();
    want = VOL;
    var p = actx.resume();
    if (p && p.then) {
      p.then(function () {
        setMode('live');
        // 220ms 后复核，被策略打回就退回 armed 并提示一次
        setTimeout(function () {
          if (actx.state !== 'running') setMode('armed');
        }, 220);
      }).catch(function () { setMode('armed'); });
    } else {
      setMode(actx.state === 'running' ? 'live' : 'armed');
    }
    if (fast) cur = Math.min(cur, 0.05);
  }

  function turnOff() {
    userMuted = true;
    want = 0;
    cur = 0;
    if (master) master.gain.value = 0;
    setMode('off');
    try {
      sessionStorage.setItem('musi_t', audioEl ? audioEl.currentTime.toFixed(2) : '0');
      sessionStorage.setItem('musi_ts', String(Date.now()));
      sessionStorage.setItem('musi_mute', '1');
    } catch (e) {}
  }

  /* ---------- 音量推子：60ms 一步，smoothstep ---------- */
  setInterval(function () {
    if (!master) return;
    if (MODE !== 'live' && want > 0) { /* 等等 */ }
    var tgt = MODE === 'live' ? VOL : (MODE === 'off' ? 0 : 0);
    cur += (tgt - cur) * 0.085;
    var s = cur * cur * (3 - 2 * cur);
    master.gain.value = s;
  }, 60);

  /* ---------- 手势兜底 ---------- */
  function tryOpen() {
    if (userMuted || !audioEl) return;
    if (actx && actx.state !== 'running') {
      var r = actx.resume();
      if (r && r.catch) r.catch(function () {});
    }
    unmute();
  }
  function firstGesture(e) {
    if (e && e.target && e.target.closest && e.target.closest('#bgmBtn')) return;
    if (userMuted) return;
    if (MODE === 'live' && actx && actx.state === 'running' && !audioEl.paused && !audioEl.muted) return;
    tryOpen();
  }
  ['pointerdown', 'pointerup', 'click', 'keydown', 'touchstart', 'touchend', 'wheel', 'scroll'].forEach(function (ev) {
    window.addEventListener(ev, firstGesture, { once: false, passive: true });
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && !userMuted && MODE !== 'live') tryOpen();
  });

  /* ---------- 按钮 ---------- */
  var btn = document.getElementById('bgmBtn');
  if (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      if (MODE === 'live') turnOff(); else turnOn(false);
    });
  }

  /* ---------- 频谱 → 条 ---------- */
  var svv = new Float32Array(WAVE_N);
  var env = 0, lastEnv = -1;
  var lowLong = 0, lowShort = 0, dotK = 0;
  var wires = FIELD ? document.querySelectorAll('.hero-lines i') : [];

  function frame() {
    if (!FIELD) return;
    requestAnimationFrame(frame);
    if (REDUCED) return;
    if (!ana) return;
    if (document.documentElement.classList.contains('dive-on') && window.scrollY > 2) return;  /* 潜入滚动时不抢帧 */

    ana.getByteFrequencyData(freqData);

    // 全局增益跟最响那根走（只有一条全局的，不做逐根自适应）
    var peak = 0;
    for (var i = 0; i < WAVE_N; i++) {
      var band = bands[i];
      var best = 0;
      for (var k = band[0]; k <= band[1]; k++) if (freqData[k] > best) best = freqData[k];
      var v = best / 255;
      var sp = Math.pow(Math.min(1, v * (1 + (i / WAVE_N) * 0.55)), 0.92);
      // 快攻慢放
      svv[i] = sp > svv[i] ? sp : svv[i] + (sp - svv[i]) * 0.16;
      if (svv[i] > peak) peak = svv[i];

      var h = Math.round(3 + svv[i] * (MAXH - 4));
      if (bars[i]._h !== h) { bars[i].style.height = h + 'px'; bars[i]._h = h; }

    }

    // 包络：慢起慢落，给谱线呼吸
    env += (peak - env) * (peak > env ? 0.18 : 0.045);
    if (Math.abs(env - lastEnv) > 0.012) {
      lastEnv = env;
      for (var w = 0; w < wires.length; w++) {
        wires[w].style.opacity = (0.34 + env * 0.55).toFixed(3);
        wires[w].style.transform = 'translateY(' + ((w - 2) * env * 2.2).toFixed(2) + 'px)';
      }
    }

    // 低频冲击：短窗 vs 长窗，超过即"咔"一下（圆点放大）
    var lo = 0, lc = 0;
    var hiBin = Math.max(2, Math.floor(140 / binHz));
    for (var q = 1; q <= hiBin; q++) { lo += freqData[q]; lc++; }
    lo = lc ? lo / lc / 255 : 0;
    lowShort += (lo - lowShort) * 0.5;
    lowLong += (lo - lowLong) * 0.02;
    var hit = lowShort > lowLong * 1.45 && lowShort > 0.16;
    dotK += ((hit ? 1 : 0) - dotK) * (hit ? 0.55 : 0.06);
    var dot = FIELD.querySelector('.hf-dot');
    if (dot) dot.style.transform = 'scale(' + (1 + dotK * 0.9).toFixed(3) + ')';
  }

  window.addEventListener('pagehide', function () {
    if (!audioEl) return;
    try {
      sessionStorage.setItem('musi_t', audioEl.currentTime.toFixed(2));
      sessionStorage.setItem('musi_ts', String(Date.now()));
      sessionStorage.setItem('musi_mute', (audioEl.muted || MODE === 'off') ? '1' : '0');
    } catch (e) {}
  });

  /* ---------- 起跑 ---------- */
  boot();
  // 站内跳转时浏览器会继承上一次点击的激活，能直接出声就直接出
  try {
    if (navigator.userActivation && navigator.userActivation.hasBeenActive && !userMuted) {
      actx && actx.resume && actx.resume().catch(function () {});
      unmute();
    }
  } catch (e) {}

  /* ---------- 等不到自动播放时，明说一句 ---------- */
  var hint = null, hintT = null;
  function showHint() {
    if (hint || userMuted || MODE === 'live') return;
    hint = document.createElement('button');
    hint.className = 'sound-hint';
    hint.type = 'button';
    hint.textContent = '点一下，音乐就开';
    hint.addEventListener('click', function (e) {
      e.stopPropagation();
      hideHint();
      turnOn(false);
    });
    document.body.appendChild(hint);
    requestAnimationFrame(function () { hint.classList.add('on'); });
  }
  function hideHint() {
    if (!hint) return;
    hint.classList.remove('on');
    var el = hint; hint = null;
    setTimeout(function () { if (el && el.parentNode) el.parentNode.removeChild(el); }, 420);
  }
  hintT = setTimeout(showHint, 3600);
  var watchLive = setInterval(function () {
    if (MODE === 'live') { clearInterval(watchLive); hideHint(); clearTimeout(hintT); }
  }, 500);

  if (FIELD) requestAnimationFrame(frame);
  setMode(MODE === 'idle' ? 'armed' : MODE);

  // 调试探针：?diag=1 时把状态写进标题
  if (/[?&]diag=1/.test(location.search)) {
    setInterval(function () {
      if (!actx) return;
      document.title = 'BGM ' + MODE + ' v' + (master ? master.gain.value.toFixed(2) : '0') +
        ' ' + (actx.state === 'running' ? 'RUN' : actx.state) + ' env' + env.toFixed(2);
    }, 400);
  }
})();
