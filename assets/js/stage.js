/* ============================================================
   MUSI · v4 舞台层
   首屏：追光池、两束光柱、光尘、指挥棒轨迹、点击节拍。
   滚动与指针：台词逐字亮、卡片聚光、磁吸按钮、大字视差。
   全部原生实现，无依赖；减少动效时一律退成静态。
   ============================================================ */
(function () {
  'use strict';

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  var docEl = document.documentElement;
  /* 潜入滚动开始后，首屏的鼠标视差/指挥棒轨迹不再响应，免得和滚动抢帧 */
  function diveScrolled() {
    return docEl.classList.contains('dive-on') && window.scrollY > 2;
  }

  /* ---------------------------------------------------------
     1 · 首屏舞台 canvas
     --------------------------------------------------------- */
  function initStage(hero) {
    var host = hero.querySelector('.hero-pin') || hero;
    var cv = document.createElement('canvas');
    cv.className = 'hero-stage';
    cv.setAttribute('aria-hidden', 'true');
    host.insertBefore(cv, host.firstChild);
    var ctx = cv.getContext('2d');
    if (!ctx) return;

    var W = 0, H = 0, dpr = 1;
    var dust = [];
    var mouse = { x: 0, y: 0, on: false };
    var trail = [], rings = [];
    var env = 0, fbuf = null;
    var visible = true;

    function makeMote(anywhere) {
      return {
        x: Math.random() * W,
        y: anywhere ? Math.random() * H : H + 12,
        r: 0.5 + Math.random() * 1.7,
        vy: 0.07 + Math.random() * 0.2,
        ph: Math.random() * 6.283,
        sp: 0.2 + Math.random() * 0.5,
        a: 0.14 + Math.random() * 0.42
      };
    }

    function resize() {
      var r = host.getBoundingClientRect();
      W = Math.max(1, Math.round(r.width));
      H = Math.max(1, Math.round(r.height));
      dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dust.length = 0;
      var n = W < 760 ? 26 : 62;
      for (var i = 0; i < n; i++) dust.push(makeMote(true));
    }

    var rz = 0;
    function onResize() {
      if (rz) return;
      rz = requestAnimationFrame(function () { rz = 0; resize(); });
    }
    window.addEventListener('resize', onResize);

    hero.addEventListener('pointermove', function (e) {
      if (diveScrolled()) return;
      if (e.pointerType && e.pointerType !== 'mouse') return;
      var r = host.getBoundingClientRect();
      var x = e.clientX - r.left, y = e.clientY - r.top;
      mouse.x = x; mouse.y = y; mouse.on = true;
      trail.push({ x: x, y: y, t: performance.now() });
      if (trail.length > 90) trail.shift();
    }, { passive: true });
    hero.addEventListener('pointerleave', function () { mouse.on = false; });
    hero.addEventListener('pointerdown', function (e) {
      if (diveScrolled()) return;
      if (e.pointerType && e.pointerType !== 'mouse') return;
      var r = host.getBoundingClientRect();
      rings.push({ x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() });
    }, { passive: true });

    try {
      var io = new IntersectionObserver(function (es) {
        visible = es[0].isIntersecting;
      }, { threshold: 0.02 });
      io.observe(host);
    } catch (e) {}

    function audioLevel() {
      var ana = window.__musiAna;
      if (!window.__musiLive || !ana) return 0;
      try {
        if (!fbuf || fbuf.length !== ana.frequencyBinCount) fbuf = new Uint8Array(ana.frequencyBinCount);
        ana.getByteFrequencyData(fbuf);
        var binHz = (ana.context.sampleRate / ana.fftSize) || 46;
        var n = Math.max(4, Math.min(fbuf.length - 1, Math.floor(150 / binHz)));
        var s = 0;
        for (var i = 1; i <= n; i++) s += fbuf[i];
        return Math.min(1, (s / n) / 255 * 1.5);
      } catch (e) { return 0; }
    }

    var t0 = performance.now();

    function draw(now) {
      if (!visible || document.hidden || hero.classList.contains('dive-under') || hero.classList.contains('dive-moving')) return;
      ctx.clearRect(0, 0, W, H);
      var t = (now - t0) / 1000;
      var lv = audioLevel();
      env += (lv - env) * (lv > env ? 0.25 : 0.045);

      var poolX = W * 0.5 + Math.sin(t * 0.11) * W * 0.07;
      var poolY = H * 0.58;

      ctx.globalCompositeOperation = 'lighter';

      /* 追光池：舞台地板上一团椭圆的光 */
      var R = Math.max(W, H) * 0.56;
      ctx.save();
      ctx.translate(poolX, poolY);
      ctx.scale(1, 0.52);
      var g = ctx.createRadialGradient(0, 0, 0, 0, 0, R);
      g.addColorStop(0, 'rgba(244,242,234,' + (0.08 + env * 0.05).toFixed(3) + ')');
      g.addColorStop(0.55, 'rgba(244,242,234,0.024)');
      g.addColorStop(1, 'rgba(244,242,234,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, 6.2832);
      ctx.fill();
      ctx.restore();

      /* 两束光柱：从台顶斜打下来，缓慢摇动。十层由宽到窄叠出软边，没有硬边 */
      var LAYERS = 10;
      for (var b = 0; b < 2; b++) {
        var dir = b ? 1 : -1;
        var ax = W * (0.5 + dir * 0.34) + Math.sin(t * 0.13 + b * 1.7) * 46;
        var ay = -H * 0.14;
        var ang = Math.PI / 2 + dir * 0.2 + Math.sin(t * 0.17 + b * 2.1) * 0.11;
        var spread = 0.17 + env * 0.03;
        var len = H * 1.55;
        var lg = ctx.createLinearGradient(ax, ay, ax, H * 1.05);
        lg.addColorStop(0, 'rgba(244,242,234,' + (0.02 + env * 0.018).toFixed(3) + ')');
        lg.addColorStop(0.5, 'rgba(244,242,234,0.009)');
        lg.addColorStop(1, 'rgba(244,242,234,0)');
        ctx.fillStyle = lg;
        for (var s = 0; s < LAYERS; s++) {
          var kk = s / (LAYERS - 1);
          var sp = spread * (1 - kk * 0.86);
          var x1 = ax + Math.cos(ang - sp) * len, y1 = ay + Math.sin(ang - sp) * len;
          var x2 = ax + Math.cos(ang + sp) * len, y2 = ay + Math.sin(ang + sp) * len;
          ctx.beginPath();
          ctx.moveTo(ax - 2, ay);
          ctx.lineTo(ax + 2, ay);
          ctx.lineTo(x2, y2);
          ctx.lineTo(x1, y1);
          ctx.closePath();
          ctx.fill();
        }
      }

      /* 光尘：被追光点亮，随声音微微一振 */
      for (var i = 0; i < dust.length; i++) {
        var d = dust[i];
        d.y -= d.vy * (1 + env * 1.8);
        d.x += Math.sin(t * d.sp + d.ph) * 0.18;
        if (d.y < -10) { dust[i] = makeMote(false); d = dust[i]; }
        var dd = Math.sqrt(
          Math.pow((d.x - poolX) / (W * 0.52), 2) + Math.pow((d.y - poolY) / (H * 0.46), 2)
        );
        var lit = Math.max(0.14, 1 - dd * 0.8);
        var tw = 0.62 + 0.38 * Math.sin(t * (1.1 + d.sp) + d.ph);
        var al = d.a * tw * lit * (0.7 + env * 0.9);
        if (al < 0.012) continue;
        ctx.fillStyle = 'rgba(244,242,234,' + al.toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, 6.2832);
        ctx.fill();
      }

      /* 指挥棒：鼠标划过的一道光，先宽后窄，四百年后散尽 */
      var LIFE = 600;
      while (trail.length && now - trail[0].t > LIFE) trail.shift();
      if (trail.length > 1) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (var pass = 0; pass < 2; pass++) {
          for (var k = 1; k < trail.length; k++) {
            var p0 = trail[k - 1], p1 = trail[k];
            var age = (now - p1.t) / LIFE;
            if (age < 0 || age > 1) continue;
            var a = Math.pow(1 - age, 1.6);
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            if (pass === 0) {
              ctx.strokeStyle = 'rgba(217,96,74,' + (0.115 * a).toFixed(3) + ')';
              ctx.lineWidth = 2 + 15 * a;
            } else {
              ctx.strokeStyle = 'rgba(244,242,234,' + (0.42 * a).toFixed(3) + ')';
              ctx.lineWidth = 0.7 + 2.4 * a;
            }
            ctx.stroke();
          }
        }
        var head = trail[trail.length - 1];
        var hg = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, 30);
        hg.addColorStop(0, 'rgba(244,242,234,0.16)');
        hg.addColorStop(0.4, 'rgba(217,96,74,0.08)');
        hg.addColorStop(1, 'rgba(217,96,74,0)');
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.arc(head.x, head.y, 30, 0, 6.2832);
        ctx.fill();
      }

      /* 点击节拍：一圈朱砂荡开 */
      for (var r2 = rings.length - 1; r2 >= 0; r2--) {
        var rg = rings[r2];
        var ra = (now - rg.t) / 640;
        if (ra >= 1) { rings.splice(r2, 1); continue; }
        var rad = 6 + ra * 120;
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rad, 0, 6.2832);
        ctx.strokeStyle = 'rgba(217,96,74,' + (0.55 * (1 - ra) * (1 - ra)).toFixed(3) + ')';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }

      ctx.globalCompositeOperation = 'source-over';
    }

    resize();
    function loop(now) {
      draw(now);
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }

  /* ---------------------------------------------------------
     2 · 首屏标语逐字落定
     --------------------------------------------------------- */
  function initHeroSay() {
    if (reduce) return;
    var say = document.querySelector('.hero-say');
    if (!say) return;
    var idx = 0;
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (n) {
        if (n.nodeType === 3) {
          var frag = document.createDocumentFragment();
          Array.from(n.nodeValue).forEach(function (ch) {
            var s = document.createElement('span');
            s.className = 'hs';
            s.style.setProperty('--i', idx++);
            s.textContent = ch === ' ' ? '\u00a0' : ch;
            frag.appendChild(s);
          });
          node.replaceChild(frag, n);
        } else if (n.nodeType === 1) {
          walk(n);
        }
      });
    })(say);
    say.classList.add('hs-ready');
  }

  /* ---------------------------------------------------------
     3 · 首屏大字：四枚字母跟着鼠标错开深度
     --------------------------------------------------------- */
  function initHeroParallax(hero) {
    if (!fine || reduce) return;
    var masks = hero.querySelectorAll('.hero-mark .mask');
    if (!masks.length) return;
    var depths = [0.35, 0.7, 1.05, 1.4];
    var tx = 0, ty = 0, cx = 0, cy = 0, raf = 0;
    function loop() {
      raf = 0;
      cx += (tx - cx) * 0.09;
      cy += (ty - cy) * 0.09;
      for (var i = 0; i < masks.length; i++) {
        var d = depths[i] || 1;
        masks[i].style.transform =
          'translate3d(' + (cx * d).toFixed(2) + 'px,' + (cy * d * 0.7).toFixed(2) + 'px,0)';
      }
      if (Math.abs(tx - cx) > 0.04 || Math.abs(ty - cy) > 0.04) raf = requestAnimationFrame(loop);
    }
    var phost = hero.querySelector('.hero-pin') || hero;
    hero.addEventListener('pointermove', function (e) {
      if (diveScrolled()) return;
      if (e.pointerType && e.pointerType !== 'mouse') return;
      var r = phost.getBoundingClientRect();
      tx = ((e.clientX - r.left) / r.width - 0.5) * 2 * -16;
      ty = ((e.clientY - r.top) / r.height - 0.5) * 2 * -10;
      if (!raf) raf = requestAnimationFrame(loop);
    }, { passive: true });
    hero.addEventListener('pointerleave', function () {
      tx = 0; ty = 0;
      if (!raf) raf = requestAnimationFrame(loop);
    });
  }

  /* ---------------------------------------------------------
     4 · 磁吸按钮
     --------------------------------------------------------- */
  function initMagnetic() {
    if (!fine || reduce) return;
    document.querySelectorAll('.btn, .nav-cta').forEach(function (el) {
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        var dx = e.clientX - (r.left + r.width / 2);
        var dy = e.clientY - (r.top + r.height / 2);
        var mx = Math.max(-7, Math.min(7, dx * 0.16));
        var my = Math.max(-5, Math.min(5, dy * 0.22));
        el.style.setProperty('--tx', mx.toFixed(1) + 'px');
        el.style.setProperty('--ty', my.toFixed(1) + 'px');
      }, { passive: true });
      var leave = function () {
        el.style.setProperty('--tx', '0px');
        el.style.setProperty('--ty', '0px');
      };
      el.addEventListener('pointerleave', leave);
      el.addEventListener('blur', leave);
    });
  }

  /* ---------------------------------------------------------
     5 · 声明段台词：随滚动逐字亮起
     --------------------------------------------------------- */
  function initStatement() {
    if (reduce) return;
    if (window.innerWidth < 900) return;
    var st = document.querySelector('.statement');
    if (!st) return;
    var chars = [];
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (n) {
        if (n.nodeType === 3) {
          var frag = document.createDocumentFragment();
          Array.from(n.nodeValue).forEach(function (ch) {
            var s = document.createElement('span');
            s.className = 'c';
            s.textContent = ch;
            chars.push(s);
            frag.appendChild(s);
          });
          node.replaceChild(frag, n);
        } else if (n.nodeType === 1) {
          walk(n);
        }
      });
    })(st);
    st.classList.add('lit');
    var N = chars.length, last = -1, raf = 0;
    function update() {
      raf = 0;
      var r = st.getBoundingClientRect();
      var vh = window.innerHeight;
      var p = (vh * 0.88 - r.top) / (vh * 0.56);
      p = Math.max(0, Math.min(1, p));
      var on = Math.floor(p * (N + 5));
      if (on === last) return;
      last = on;
      for (var i = 0; i < N; i++) chars[i].classList.toggle('is-on', i < on);
    }
    function onScroll() { if (!raf) raf = requestAnimationFrame(update); }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();
  }

  /* ---------------------------------------------------------
     6 · 卡片聚光 + 三列卡片轻微倾斜
     --------------------------------------------------------- */
  function initSpotlight() {
    if (!fine || reduce) return;
    var els = document.querySelectorAll('.how-c, .person, .flow-step, .index-grid a, .svc-detail, .faq-item');
    els.forEach(function (el) {
      el.classList.add('sp');
      el.addEventListener('pointermove', function (e) {
        var r = el.getBoundingClientRect();
        var x = e.clientX - r.left, y = e.clientY - r.top;
        el.style.setProperty('--px', x.toFixed(0) + 'px');
        el.style.setProperty('--py', y.toFixed(0) + 'px');
        if (el.classList.contains('how-c') && r.width > 0) {
          var nx = (x / r.width - 0.5) * 2;
          var ny = (y / r.height - 0.5) * 2;
          el.style.setProperty('--ry', (nx * 2.2).toFixed(2) + 'deg');
          el.style.setProperty('--rx', (-ny * 2.2).toFixed(2) + 'deg');
        }
      }, { passive: true });
      el.addEventListener('pointerleave', function () {
        if (el.classList.contains('how-c')) {
          el.style.setProperty('--rx', '0deg');
          el.style.setProperty('--ry', '0deg');
        }
      });
    });
  }

  /* ---------------------------------------------------------
     7 · 导航链接：悬停时文字上滚换色
     --------------------------------------------------------- */
  function initNavRoll() {
    document.querySelectorAll('.nav-links a').forEach(function (a) {
      if (a.querySelector('.nl')) return;
      var txt = a.textContent.trim();
      if (!txt) return;
      a.textContent = '';
      var wrap = document.createElement('span');
      wrap.className = 'nl';
      var i1 = document.createElement('i');
      i1.textContent = txt;
      var i2 = document.createElement('i');
      i2.textContent = txt;
      i2.setAttribute('aria-hidden', 'true');
      wrap.appendChild(i1);
      wrap.appendChild(i2);
      a.appendChild(wrap);
    });
  }

  /* ---------------------------------------------------------
     7.5 · 内页页头水印：第几幕
     --------------------------------------------------------- */
  function initWatermark() {
    var h1 = document.querySelector('.page-head .h1');
    if (!h1) return;
    var map = { 'services.html': 'I', 'about.html': 'II', 'contact.html': 'III' };
    var path = (location.pathname.split('/').pop() || 'index.html');
    var wm = map[path] || h1.getAttribute('data-n') || '';
    var w = h1.closest('.wrap');
    if (w && wm) w.setAttribute('data-wm', wm);
  }

  /* ---------------------------------------------------------
     8 · 排谱试听：一根谱线跟着音符走
     --------------------------------------------------------- */
  function initLab() {
    var frame = document.querySelector('.score-frame');
    var svg = document.querySelector('[data-score-svg]');
    var btn = document.querySelector('[data-score-play]');
    if (!frame || !svg) return;
    var line = document.createElement('i');
    line.className = 'score-playhead';
    line.setAttribute('aria-hidden', 'true');
    frame.appendChild(line);
    var hideT = 0;
    if (btn) btn.addEventListener('click', function () { frame.classList.add('is-playing'); });
    try {
      var mo = new MutationObserver(function (muts) {
        muts.forEach(function (m) {
          if (m.type !== 'attributes' || m.attributeName !== 'class') return;
          var el = m.target;
          if (!el.classList || !el.classList.contains('is-hit')) return;
          var cx = parseFloat(el.getAttribute('cx') || '0');
          var vb = (svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width) || 760;
          line.style.left = (cx / vb * 100).toFixed(2) + '%';
          frame.classList.add('is-playing');
          clearTimeout(hideT);
          hideT = setTimeout(function () { frame.classList.remove('is-playing'); }, 420);
        });
      });
      mo.observe(svg, { attributes: true, subtree: true, attributeFilter: ['class'] });
    } catch (e) {}
  }

  /* ---------------------------------------------------------
     启动
     --------------------------------------------------------- */
  var hero = document.querySelector('.hero');
  if (hero && !reduce) initStage(hero);
  initHeroSay();
  if (hero) initHeroParallax(hero);
  initMagnetic();
  initStatement();
  initSpotlight();
  initNavRoll();
  initWatermark();
  initLab();
})();