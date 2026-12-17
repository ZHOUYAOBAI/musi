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
  var VOL = 0.5, cur = 0, want = 0;
  var arpTimer = null, arpStep = 0;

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

    // 底噪房间气
    var nlen = Math.floor(actx.sampleRate * 2);
    var nbuf = actx.createBuffer(1, nlen, actx.sampleRate);
    var nd = nbuf.getChannelData(0);
    for (var n = 0; n < nlen; n++) nd[n] = (Math.random() * 2 - 1) * 0.5;
    var noise = actx.createBufferSource();
    noise.buffer = nbuf; noise.loop = true;
    var nlp = actx.createBiquadFilter();
    nlp.type = 'lowpass'; nlp.frequency.value = 620; nlp.Q.value = 0.6;
    var ng = actx.createGain(); ng.gain.value = 0.028;
    noise.connect(nlp); nlp.connect(ng); ng.connect(bus);
    noise.start();

    // 两层持续音：A2 + E3，各自成对微失谐，慢拍频像弦在呼吸
    [110.00, 164.81, 220.00].forEach(function (f, k) {
      [0, 0.6].forEach(function (det) {
        var o = actx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        o.detune.value = det;
        var g = actx.createGain();
        g.gain.value = [0.020, 0.013, 0.006][k];
        o.connect(g); g.connect(bus);
        o.start();
        // 极慢的幅度呼吸：让低频段不是一条恒定的横线
        var lfo = actx.createOscillator();
        lfo.frequency.value = [0.061, 0.084, 0.047][k] + det * 0.013;
        var lfoG = actx.createGain();
        lfoG.gain.value = [0.008, 0.005, 0.003][k];
        lfo.connect(lfoG); lfoG.connect(g.gain);
        lfo.start();
        // 慢速揉弦：低音在相邻音分之间游走，低频段跟着缓缓推过，不留死条
        var vib = actx.createOscillator();
        vib.frequency.value = [0.031, 0.023, 0.041][k] + det * 0.009;
        var vibD = actx.createGain();
        vibD.gain.value = [95, 78, 62][k];
        vib.connect(vibD); vibD.connect(o.detune);
        vib.start();
      });
    });

    // 缓慢琶音（三角波，长衰减）
    var step = 0;
    arpTimer = setInterval(function () {
      if (!actx || actx.state !== 'running' || cur < 0.02) return;
      var f = ARP[step % ARP.length]; step++;
      var o = actx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      var g = actx.createGain();
      var t = actx.currentTime;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.095, t + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0006, t + 1.9);
      o.connect(g); g.connect(bus);
      o.start(t); o.stop(t + 2.0);
      // 弱泛音：给 1k 以上留口气，不做成逐根死条
      var o2 = actx.createOscillator();
      o2.type = 'sine'; o2.frequency.value = f * 2;
      var g2 = actx.createGain();
      g2.gain.setValueAtTime(0, t);
      g2.gain.linearRampToValueAtTime(0.014, t + 0.05);
      g2.gain.exponentialRampToValueAtTime(0.0004, t + 1.1);
      o2.connect(g2); g2.connect(bus);
      o2.start(t); o2.stop(t + 1.2);
    }, 2350);

    return true;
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
    want = 0;
    setMode('off');
    setTimeout(function () {
      if (want === 0 && actx && actx.state === 'running') { try { actx.suspend(); } catch (e) {} }
    }, 700);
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
  function firstGesture() {
    if (MODE === 'armed' || MODE === 'off') turnOn(false);
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
    window.addEventListener(ev, firstGesture, { once: false, passive: true });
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

  /* ---------- 起跑 ---------- */
  boot();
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
