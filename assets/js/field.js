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
  var VOL = 0.42, cur = 0, directVol = 0, routed = false;
  var MEDIA_URL = 'assets/audio/bgm.mp3';
  var audioEl = null, mediaSrc = null;
  var userMuted = false;   // 用户主动关声后，手势不再自动开

  // A 小调上的慢速分解：A3 C4 E4 A4 G4 E4 C4 G3
  var ARP = [220.00, 261.63, 329.63, 440.00, 392.00, 329.63, 261.63, 196.00];

  function buildAudio() {
    if (audioEl) return true;
    if (AC && !actx) { try { actx = new AC(); } catch (e) { actx = null; } }
    if (actx && !master) {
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
      actx.onstatechange = function () {
        if (!audioEl) return;
        if (actx.state === 'running' && MODE === 'live' && !userMuted && !audioEl.paused && !audioEl.muted) attachGraph();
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
    }

    // 背景音乐：优先接管页面里的原生 <audio autoplay>（浏览器最宽容的自动播放路径），
    // 没有才创建；等 AudioContext 真的 running 了再把同一个元素接进分析图，不拿可视化绑架出声
    audioEl = document.getElementById('bgmAudio');
    if (!audioEl) {
      audioEl = new Audio();
      audioEl.src = MEDIA_URL;
      audioEl.loop = true;
      audioEl.preload = 'auto';
      audioEl.setAttribute('playsinline', '');
    }
    audioEl.loop = true;
    window.__musiAudio = audioEl;
    // 原生 autoplay 若已经放起来了，保持音量直接进入 live；否则先从 0 淡入
    if (audioEl.paused === false && audioEl.muted === false) {
      directVol = VOL;
      audioEl.volume = VOL;
    } else {
      audioEl.volume = 0;
    }

    // 跨页续播：跳页时把位置记在 sessionStorage，新页从同一处接上
    var savedT = 0, savedAt = 0;
    try {
      savedT = parseFloat(sessionStorage.getItem('musi_t') || '0') || 0;
      savedAt = parseFloat(sessionStorage.getItem('musi_ts') || '0') || 0;
      // 旧版可能把“被策略拦下”误记成静音：一律清掉，每次打开网站都必须自动出声
      sessionStorage.removeItem('musi_mute');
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
    userMuted = false;

    var lastSave = 0;
    audioEl.addEventListener('timeupdate', function () {
      var now = Date.now();
      if (now - lastSave < 900) return;
      lastSave = now;
      try {
        sessionStorage.setItem('musi_t', audioEl.currentTime.toFixed(2));
        sessionStorage.setItem('musi_ts', String(Date.now()));
      } catch (e) {}
    });
    return true;
  }

  /* ---------- 接进分析图：只在声场真的跑起来之后才接 ---------- */
  function attachGraph() {
    if (routed || !audioEl || !actx || !master || actx.state !== 'running') return false;
    try {
      mediaSrc = actx.createMediaElementSource(audioEl);
      mediaSrc.connect(window.__musiBus);
      routed = true;
      cur = directVol;
      master.gain.value = cur * cur * (3 - 2 * cur);
      audioEl.volume = 1;
      return true;
    } catch (e) { mediaSrc = null; routed = false; return false; }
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
    if (tag) tag.textContent = m === 'live' ? '正在出声' : m === 'off' ? '已静音' : '静音';
  }

  // 静默停放：浏览器不让出声时，先静音接着走，位置不丢，等任意一次触碰自然接上
  function parkMuted() {
    if (!audioEl || userMuted || MODE === 'live') return;
    audioEl.muted = true;
    audioEl.volume = 1;
    if (audioEl.paused) {
      try {
        var q = audioEl.play();
        if (q && q.catch) q.catch(function () {});
      } catch (e) {}
    }
  }

  function whenRunning(cb) {
    if (!actx) return;
    if (actx.state === 'running') { cb(); return; }
    try {
      var r = actx.resume();
      if (r && r.then) r.then(cb).catch(function () {});
    } catch (e) {}
  }

  function enterLive(fast) {
    if (userMuted || !audioEl) return;
    setMode('live');
    whenRunning(function () { if (MODE === 'live') attachGraph(); });
  }

  // 试声：有声直接 play；被策略打回就静音停放，不弹任何提示
  function tryLive(fast) {
    if (userMuted || !audioEl) return;
    var already = !audioEl.paused && !audioEl.muted;
    if (!already) {
      // 从静音停放或尚未起播里接声：先把音量归到推子 0，避免“啪”一声
      if (!routed) audioEl.volume = 0;
      directVol = 0;
    }
    audioEl.muted = false;
    var p = null;
    try { p = audioEl.play(); } catch (e) {}
    if (p && p.then) {
      p.then(function () {
        if (userMuted) return;
        enterLive(fast);
      }).catch(function () {
        if (userMuted) return;
        setMode('armed');
        // 被策略打回的这一拍先别立刻重放，隔半拍再用静音续上（Chrome 会放行）
        setTimeout(parkMuted, 160);
      });
    } else {
      enterLive(fast);
    }
    // 同时尽早点亮 AudioContext（有手势时这一步会成功，可视化随之上线）
    whenRunning(function () { if (MODE === 'live') attachGraph(); });
  }

  function boot() {
    if (!buildAudio()) return setMode('off');
    if (userMuted) {
      audioEl.muted = true;
      audioEl.volume = 1;
      setMode('off');
      return;
    }
    // 不先静音、不试探：一进来就按真声起播，浏览器放行就立刻是背景音乐
    tryLive(true);
    // 被拦时静默接着走：隔一会儿再试两次静音续播（不弹任何提示）
    setTimeout(function () { if (!userMuted && MODE !== 'live') parkMuted(); }, 700);
    setTimeout(function () { if (!userMuted && MODE !== 'live') parkMuted(); }, 2200);
  }

  function turnOn(fast) {
    if (!audioEl) return;
    userMuted = false;
    directVol = 0;
    if (routed) { cur = 0; master.gain.value = 0; }
    tryLive(fast);
  }

  function turnOff() {
    userMuted = true;
    directVol = 0;
    cur = 0;
    if (master) master.gain.value = 0;
    if (audioEl) { audioEl.muted = true; audioEl.volume = 0; }
    setMode('off');
    try {
      sessionStorage.setItem('musi_t', audioEl ? audioEl.currentTime.toFixed(2) : '0');
      sessionStorage.setItem('musi_ts', String(Date.now()));
    } catch (e) {}
  }

  /* ---------- 音量推子：60ms 一步，smoothstep ---------- */
  setInterval(function () {
    if (!audioEl) return;
    var tgt = MODE === 'live' ? VOL : 0;
    if (routed) {
      cur += (tgt - cur) * 0.085;
      var s = cur * cur * (3 - 2 * cur);
      master.gain.value = s;
    } else if (!audioEl.muted) {
      directVol += (tgt - directVol) * 0.1;
      var dv = Math.max(0, Math.min(1, directVol));
      audioEl.volume = dv * dv * (3 - 2 * dv);
    }
  }, 60);

  /* ---------- 无感续声：不弹提示，任意一次触碰就把声音接上 ---------- */
  function firstGesture(e) {
    if (e && e.target && e.target.closest && e.target.closest('#bgmBtn')) return;
    if (userMuted || !audioEl) return;
    if (MODE === 'live' && !audioEl.paused && !audioEl.muted) {
      whenRunning(function () { if (MODE === 'live') attachGraph(); });
      return;
    }
    tryLive(false);
  }
  ['pointerdown', 'pointerup', 'mousedown', 'click', 'keydown', 'touchstart', 'touchend', 'wheel'].forEach(function (ev) {
    window.addEventListener(ev, firstGesture, { passive: true });
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && !userMuted) {
      if (MODE !== 'live') tryLive(false);
      else whenRunning(function () { if (MODE === 'live') attachGraph(); });
    }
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
      sessionStorage.removeItem('musi_mute');
    } catch (e) {}
  });

  /* ---------- 起跑 ---------- */
  boot();
  // 站内跳转时浏览器会继承上一次点击的激活：已经起播的话顺手把声场接上
  try {
    if (navigator.userActivation && navigator.userActivation.hasBeenActive && !userMuted) {
      if (actx && actx.resume) { var ar = actx.resume(); if (ar && ar.catch) ar.catch(function () {}); }
      if (audioEl && audioEl.paused) tryLive(false);
    }
  } catch (e) {}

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
