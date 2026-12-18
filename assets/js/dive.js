/* ============================================================
   MUSI · v5 首屏「潜入」
   往下滚：一条晃动的光的水面从脚边升起来，漫过整块首屏，
   最后挂到顶上变成从水下看到的水面——光柱穿过它落下来。
   全程序生成（canvas 2D），不加载任何外部素材；减少动效时不启用。
   ============================================================ */
(function () {
  'use strict';

  var root = document.documentElement;
  if (!root.classList.contains('dive-on')) return;
  var hero = document.querySelector('.hero');
  var pin = hero && hero.querySelector('.hero-pin');
  if (!hero || !pin) { root.classList.remove('dive-on'); return; }

  var cv = document.createElement('canvas');
  cv.className = 'dive-stage';
  cv.setAttribute('aria-hidden', 'true');
  var ctx = cv.getContext('2d');
  if (!ctx) { root.classList.remove('dive-on'); return; }
  pin.insertBefore(cv, pin.querySelector('.hero-in') || null);

  var nav = document.getElementById('nav');
  var W = 0, H = 0, dpr = 1, pinH = 0, total = 1;
  var drawn = false, rz = 0;

  var CREAM = '244,242,234';
  var WARM = '255,214,186';
  var JADE = '168,220,204';

  /* ---------- 小工具 ---------- */
  function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function smooth(a, b, x) { var t = c01((x - a) / (b - a)); return t * t * (3 - 2 * t); }
  function seeded(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function mkCanvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  /* ---------- 预渲染：光柱、散景光斑 ---------- */
  function makeRay(col) {
    var w = 260, h = 860, c = mkCanvas(w, h), x = c.getContext('2d');
    var g = x.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.28, 'rgba(255,255,255,.26)');
    g.addColorStop(0.5, 'rgba(255,255,255,1)');
    g.addColorStop(0.72, 'rgba(255,255,255,.26)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g;
    /* 由宽到窄叠十几层梯形：横向刷出柔边，纵向交给下面那张蒙版收 */
    for (var i = 0; i < 18; i++) {
      var k = i / 17;
      var tw = 10 + (1 - k) * 86;
      var bw = 34 + (1 - k) * 220;
      x.globalAlpha = 0.07 + 0.04 * Math.sin(k * Math.PI);
      x.beginPath();
      x.moveTo(w / 2 - tw / 2, 0); x.lineTo(w / 2 + tw / 2, 0);
      x.lineTo(w / 2 + bw / 2, h); x.lineTo(w / 2 - bw / 2, h);
      x.closePath(); x.fill();
    }
    x.globalAlpha = 1;
    x.globalCompositeOperation = 'destination-in';
    var vg = x.createLinearGradient(0, 0, 0, h);
    vg.addColorStop(0, 'rgba(0,0,0,.96)');
    vg.addColorStop(0.18, 'rgba(0,0,0,.68)');
    vg.addColorStop(0.5, 'rgba(0,0,0,.3)');
    vg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = vg; x.fillRect(0, 0, w, h);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = 'rgb(' + col + ')';
    x.fillRect(0, 0, w, h);
    return c;
  }
  function makeBokeh() {
    var s = 96, c = mkCanvas(s, s), x = c.getContext('2d');
    var g = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(' + CREAM + ',.85)');
    g.addColorStop(0.42, 'rgba(' + CREAM + ',.3)');
    g.addColorStop(0.8, 'rgba(' + CREAM + ',.07)');
    g.addColorStop(1, 'rgba(' + CREAM + ',0)');
    x.fillStyle = g; x.beginPath(); x.arc(s / 2, s / 2, s / 2, 0, 6.2832); x.fill();
    return c;
  }
  var spRays = {}, spBokeh = null;
  spRays.cream = makeRay(CREAM);
  spRays.copper = makeRay(WARM);
  spRays.jade = makeRay(JADE);
  spBokeh = makeBokeh();

  /* ---------- 生成的元素 ---------- */
  var rays = [], motes = [], bokes = [], sparks = [];
  var rnd = seeded(20261218);

  function buildField() {
    var mob = W < 760;
    rays.length = 0; motes.length = 0; bokes.length = 0; sparks.length = 0;

    var nr = mob ? 5 : 8;
    var kinds = ['cream', 'jade', 'copper', 'cream', 'jade', 'cream', 'copper', 'jade', 'cream'];
    for (var i = 0; i < nr; i++) {
      var u = 0.16 + (i + rnd() * 0.7) / nr * 0.8;
      rays.push({
        x: u * W,
        ang: (u - 0.68) * 0.66 + (rnd() - 0.5) * 0.12,
        w: H * (0.32 + rnd() * 0.46),
        len: H * (0.84 + rnd() * 0.46),
        ph: rnd() * 6.283,
        sp: 0.2 + rnd() * 0.36,
        wob: 0.01 + rnd() * 0.02,
        a: 0.28 + rnd() * 0.2,
        kind: kinds[i % kinds.length]
      });
    }
    var nm = mob ? 30 : 64;
    for (i = 0; i < nm; i++) {
      motes.push({
        x: rnd() * W, y: rnd() * H, r: 0.5 + rnd() * 1.6,
        vy: 4 + rnd() * 15, ph: rnd() * 6.283, sw: 8 + rnd() * 16,
        tw: 0.4 + rnd() * 1.3, a: 0.1 + rnd() * 0.36
      });
    }
    var nb = mob ? 4 : 8;
    for (i = 0; i < nb; i++) {
      bokes.push({
        x: rnd() * W, y: rnd() * H, r: 9 + rnd() * 26,
        vy: 3 + rnd() * 9, ph: rnd() * 6.283, sw: 14 + rnd() * 26,
        a: 0.045 + rnd() * 0.08
      });
    }
    var ns = mob ? 34 : 84;
    for (i = 0; i < ns; i++) {
      sparks.push({
        x: rnd() * W,
        dy: (rnd() * 2 - 1),
        rx: 3 + rnd() * 10, ry: 0.7 + rnd() * 1.3,
        ph: rnd() * 6.283, sp: 0.8 + rnd() * 2.2,
        a: 0.28 + rnd() * 0.56
      });
    }
  }

  function resize() {
    var r = pin.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width));
    H = Math.max(1, Math.round(r.height));
    dpr = Math.min(1.75, window.devicePixelRatio || 1);
    if (W < 760) dpr = Math.min(1.5, dpr);
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    pinH = r.height;
    total = Math.max(1, hero.offsetHeight - pinH);
    buildField();
    measureSay();
  }
  function measureSay() {
    /* 用 offsetTop 叠加来量：不受 hero-in 的滚动缩放/位移影响，什么时候量都准 */
    var say = hero.querySelector('.hero-say');
    if (!say) return;
    var y = 0, n = say;
    while (n && n !== pin) { y += n.offsetTop; n = n.offsetParent; }
    if (y > 0) hero.style.setProperty('--say-top', y + 'px');
  }

  /* ============================================================
     一场连续的水下戏：水位从屏幕底升到顶，然后变成水下的天光
     ============================================================ */
  function drawScene(t, p) {
    var q = smooth(0.05, 0.5, p);              /* 水面行程 0→1 */
    var appear = smooth(0.05, 0.135, p);       /* 水体显影 */
    var under = smooth(0.42, 0.62, p);         /* 水下元素进场 */
    var burst = Math.exp(-Math.pow((q - 0.56) / 0.16, 2)); /* 越过水面那一下提亮 */

    var amp = H * (0.015 + 0.05 * Math.pow(1 - q, 1.6));
    var f1 = 0.0048 + 0.008 * (1 - q);
    var baseY = H * (1.11 - 1.03 * Math.pow(q, 0.94));
    var spd = 0.9 + 0.8 * (1 - q);

    function waveAt(x, am, fr, ph) {
      var f = f1 * fr;
      return baseY
        + amp * am * Math.sin(x * f + t * spd + ph)
        + amp * am * 0.42 * Math.sin(x * f * 2.3 - t * 1.55 + 1.4 + ph * 0.7)
        + amp * am * 0.18 * Math.sin(x * f * 5.3 + t * 2.3 + 0.5 + ph * 1.3);
    }
    var x, y;

    /* 1 · 水体：一条软边，从水线往下沉进页面本来的深青绿 */
    if (appear > 0.002) {
      ctx.save();
      ctx.globalAlpha = appear;
      var y0 = baseY - amp * 2.8;
      var len = H + 4 - y0;
      var s1 = Math.max(0.03, (amp * 2.8 + 24) / len);
      var g = ctx.createLinearGradient(0, y0, 0, H + 4);
      g.addColorStop(0, 'rgba(108,196,176,0)');
      g.addColorStop(Math.min(0.6, s1), 'rgba(84,172,154,.3)');
      g.addColorStop(Math.min(0.7, s1 + 0.085), 'rgba(32,104,90,.88)');
      g.addColorStop(Math.min(0.82, s1 + 0.22), 'rgba(15,58,51,.985)');
      g.addColorStop(Math.min(1, s1 + 0.44), 'rgba(12,43,38,1)');
      g.addColorStop(1, 'rgba(12,43,38,1)');
      ctx.fillStyle = g;
      ctx.fillRect(-4, y0, W + 8, len);

      /* 水线下面透出来的一层光 */
      ctx.globalCompositeOperation = 'lighter';
      var g2 = ctx.createLinearGradient(0, baseY, 0, baseY + H * 0.3);
      g2.addColorStop(0, 'rgba(244,242,234,' + (0.14 + 0.12 * burst).toFixed(3) + ')');
      g2.addColorStop(0.2, 'rgba(255,214,186,.07)');
      g2.addColorStop(1, 'rgba(244,242,234,0)');
      ctx.fillStyle = g2;
      ctx.fillRect(-4, baseY, W + 8, H * 0.3);
      ctx.restore();
    }

    /* 2 · 水下才有的东西：天光、光柱、浮尘 */
    if (under > 0.002) {
      ctx.save();

      /* 水面之上那一截亮（从底下看到的天） */
      ctx.globalAlpha = under;
      ctx.beginPath();
      ctx.moveTo(-12, -12); ctx.lineTo(W + 12, -12);
      for (x = W + 12; x >= -12; x -= 12) ctx.lineTo(x, waveAt(x, 1, 1, 0) - amp * 0.1);
      ctx.closePath();
      var cg = ctx.createLinearGradient(0, 0, 0, Math.max(6, baseY + amp));
      cg.addColorStop(0, 'rgba(14,54,47,.8)');
      cg.addColorStop(0.45, 'rgba(52,128,114,.72)');
      cg.addColorStop(1, 'rgba(190,230,216,.86)');
      ctx.fillStyle = cg;
      ctx.fill();
      ctx.restore();

      /* 右上角那团暖光：水上那盏追光落下来的地方 */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = under;
      var sg0 = ctx.createRadialGradient(W * 0.72, H * 0.015, 0, W * 0.72, H * 0.015, W * 0.36);
      sg0.addColorStop(0, 'rgba(255,240,220,.42)');
      sg0.addColorStop(0.32, 'rgba(255,224,192,.18)');
      sg0.addColorStop(1, 'rgba(255,224,192,0)');
      ctx.fillStyle = sg0; ctx.fillRect(0, 0, W, H);
      ctx.restore();

      /* 水面下贴着的几团柔光，横向慢慢漂 */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      var smearY = baseY + amp + H * 0.06;
      for (var sm = 0; sm < 3; sm++) {
        var sxm = ((t * (7 + sm * 3) + sm * W * 0.37 + W * 0.2) % (W + 500)) - 250;
        ctx.globalAlpha = under * (0.075 - sm * 0.015) * (0.7 + 0.3 * Math.sin(t * 0.5 + sm * 2));
        var smw = W * (0.26 - sm * 0.04), smh = H * (0.14 - sm * 0.025);
        ctx.drawImage(spBokeh, sxm - smw / 2, smearY + sm * H * 0.035 - smh / 2, smw, smh);
      }
      ctx.restore();

      /* 光柱 */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = under;
      for (var r = 0; r < rays.length; r++) {
        var ray = rays[r];
        var br = 0.55 + 0.45 * Math.sin(t * ray.sp + ray.ph);
        ctx.save();
        ctx.globalAlpha = under * ray.a * (0.5 + 0.5 * br);
        ctx.translate(ray.x + Math.sin(t * 0.11 + ray.ph) * W * 0.012, -H * 0.01);
        ctx.rotate(ray.ang + Math.sin(t * 0.23 + ray.ph) * ray.wob);
        ctx.drawImage(spRays[ray.kind], -ray.w / 2, 0, ray.w, ray.len);
        ctx.restore();
      }
      ctx.restore();

      /* 顶部压一点暗，让导航字站得住 */
      ctx.save();
      ctx.globalAlpha = under;
      var tg = ctx.createLinearGradient(0, 0, 0, 118);
      tg.addColorStop(0, 'rgba(7,28,24,.64)');
      tg.addColorStop(0.55, 'rgba(7,28,24,.3)');
      tg.addColorStop(1, 'rgba(7,28,24,0)');
      ctx.fillStyle = tg; ctx.fillRect(0, 0, W, 118);
      ctx.restore();
    }

    /* 3 · 那条光的水面：几层粗细不同的亮线叠出来，外加几根水波丝 */
    if (appear > 0.002) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = appear;

      function strip(am, fr, ph, lw, a, col, step) {
        ctx.beginPath();
        for (var sx = -16; sx <= W + 16; sx += (step || 10)) {
          var yy = waveAt(sx, am, fr, ph);
          if (sx === -16) ctx.moveTo(sx, yy); else ctx.lineTo(sx, yy);
        }
        ctx.lineWidth = lw;
        ctx.strokeStyle = 'rgba(' + col + ',' + a.toFixed(3) + ')';
        ctx.stroke();
      }

      /* 水波丝：贴在水面下缓缓漂的几根细光，只用两个谐波，线条才顺 */
      function threadY(sx, am, fr, ph) {
        return baseY
          + amp * am * Math.sin(sx * f1 * fr + t * spd * 0.9 + ph)
          + amp * am * 0.4 * Math.sin(sx * f1 * fr * 1.9 - t * 1.25 + 1.1 + ph * 0.6);
      }
      var threads = [
        [0.9, 1.6, 0.7, 1.3, 0.15, CREAM, 0.62],
        [0.75, 2.2, 2.6, 1.5, 0.11, JADE, 1.35],
        [1.05, 1.35, 4.1, 1.8, 0.085, WARM, 2.2],
        [0.66, 2.8, 1.3, 1.1, 0.12, CREAM, -0.52]
      ];
      for (var th = 0; th < threads.length; th++) {
        var d = threads[th];
        ctx.beginPath();
        for (x = -14; x <= W + 14; x += 12) {
          y = threadY(x, d[0], d[1], d[2]) + d[6] * amp
            + amp * 0.22 * Math.sin(x * f1 * 1.6 + t * 1.9 + th * 2.3);
          if (x === -14) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.lineWidth = d[3];
        ctx.strokeStyle = 'rgba(' + d[5] + ',' + (d[4] * (0.8 + 0.7 * burst)).toFixed(3) + ')';
        ctx.stroke();
      }

      var boost = 1 + 0.85 * burst;
      strip(1, 1, 0, 56, 0.032 * boost, CREAM, 18);
      strip(1, 1, 0, 24, 0.055 * boost, JADE, 16);
      strip(1, 1, 0, 9, 0.11 * boost, CREAM, 14);
      strip(1, 1, 0, 2.6, 0.46 * boost, CREAM, 12);
      strip(1, 1, 0, 1.1, 0.82, '255,248,240', 12);

      /* 水线上的碎光，靠右偏亮，像水上那盏追光的倒影 */
      var sstep = W < 760 ? 14 : 10;
      var sunX = W * 0.72;
      for (var sx2 = -4; sx2 < W + 8; sx2 += sstep) {
        var gauss = Math.exp(-Math.pow((sx2 - sunX) / (W * 0.24), 2));
        var cluster = 0.45 + 0.55 * Math.sin(sx2 * 0.007 + t * 0.5) * Math.sin(sx2 * 0.019 - t * 0.8 + 1);
        var tw = Math.sin(sx2 * 0.12 + t * 2.5) * Math.sin(sx2 * 0.039 - t * 1.5 + 0.6);
        var k = tw * (0.45 + 0.55 * cluster) * (0.5 + 0.9 * gauss);
        if (k > 0.16) {
          var rr = (k - 0.16) * (3.6 + 3.4 * (1 - q)) * (0.8 + gauss * 0.9);
          var yy2 = waveAt(sx2, 1, 1, 0);
          ctx.fillStyle = 'rgba(255,238,214,' + Math.min(0.92, 0.25 + k * 1.6).toFixed(3) + ')';
          ctx.beginPath();
          ctx.ellipse(sx2, yy2, rr * 2.1, rr * 0.62, 0, 0, 6.283);
          ctx.fill();
        }
      }

      /* 追光落点那一片金屑：只在水面挂到上方以后才显出来 */
      if (under > 0.01) {
        for (var gi = 0; gi < sparks.length && gi < 48; gi++) {
          var gp = sparks[gi];
          var gx = sunX + (gp.ph / 6.283 - 0.5) * W * 0.52;
          var gy = waveAt(gx, 1, 1, 0) + gp.dy * amp * 1.8 + 1.5;
          var gpulse = Math.sin(t * gp.sp * 1.3 + gp.ph * 3);
          if (gpulse < 0.15) continue;
          ctx.fillStyle = 'rgba(255,232,200,' + (under * gp.a * gpulse * 0.95).toFixed(3) + ')';
          ctx.beginPath();
          ctx.ellipse(gx, gy, gp.rx * 1.5 * (0.5 + gpulse * 0.6), gp.ry * 1.1, (gp.ph % 0.3) - 0.15, 0, 6.283);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    /* 4 · 水下的浮尘、散景、水面碎光 */
    if (under > 0.002) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (var b = 0; b < bokes.length; b++) {
        var bo = bokes[b];
        var by = ((bo.y - t * bo.vy) % H + H) % H;
        var bx = bo.x + Math.sin(t * 0.3 + bo.ph) * bo.sw;
        ctx.globalAlpha = under * bo.a * (0.6 + 0.4 * Math.sin(t * 0.8 + bo.ph));
        ctx.drawImage(spBokeh, bx - bo.r, by - bo.r, bo.r * 2, bo.r * 2);
      }
      for (var m = 0; m < motes.length; m++) {
        var mo = motes[m];
        var my = ((mo.y - t * mo.vy) % H + H) % H;
        var mx = mo.x + Math.sin(t * 0.5 + mo.ph) * mo.sw;
        var ma = under * mo.a * (0.55 + 0.45 * Math.sin(t * mo.tw + mo.ph));
        if (ma <= 0.01) continue;
        ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(244,242,234,' + ma.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(mx, my, mo.r, 0, 6.283); ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    /* 5 · 收边：四角压暗 + 底部收进下一段的底色 */
    if (appear > 0.002) {
      ctx.save();
      ctx.globalAlpha = appear;
      var vg2 = ctx.createRadialGradient(W * 0.5, H * 0.4, H * 0.3, W * 0.5, H * 0.4, H * 1.04);
      vg2.addColorStop(0, 'rgba(7,26,22,0)');
      vg2.addColorStop(0.64, 'rgba(7,26,22,.09)');
      vg2.addColorStop(1, 'rgba(7,26,22,.48)');
      ctx.fillStyle = vg2; ctx.fillRect(0, 0, W, H);

      var bf = ctx.createLinearGradient(0, H * 0.86, 0, H);
      bf.addColorStop(0, 'rgba(12,43,38,0)');
      bf.addColorStop(1, 'rgba(12,43,38,.92)');
      ctx.fillStyle = bf; ctx.fillRect(0, H * 0.86, W, H * 0.14);
      ctx.restore();
    }
  }

  /* ============================================================
     滚动 → 进度 → DOM 变量 + 画布
     ============================================================ */
  function updateVars(p, hr) {
    var fo = smooth(0.035, 0.3, p);
    hero.style.setProperty('--fo', fo.toFixed(3));
    hero.style.setProperty('--dy', (-72 * fo).toFixed(1) + 'px');
    hero.style.setProperty('--ds', (1 + 0.13 * fo).toFixed(4));
    hero.style.setProperty('--din', smooth(0.6, 0.77, p).toFixed(3));
    hero.style.setProperty('--din2', smooth(0.72, 0.88, p).toFixed(3));
    hero.classList.toggle('dive-past', p > 0.2);
    if (nav) nav.classList.toggle('is-solid', window.scrollY > 30 && hr.bottom < pinH * 0.62);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    var t = now / 1000;
    var hr = hero.getBoundingClientRect();
    var p = c01(-hr.top / total);
    updateVars(p, hr);
    var inView = hr.bottom > 0 && hr.top < pinH * 0.999;
    if (!inView) return;
    if (p <= 0.0005) {
      if (drawn) { ctx.clearRect(0, 0, W, H); drawn = false; }
      hero.classList.remove('dive-under');
      return;
    }
    hero.classList.toggle('dive-under', p > 0.43);

    ctx.clearRect(0, 0, W, H);
    drawScene(t, p);
    drawn = true;
  }

  /* ---------- 起跑 ---------- */
  resize();
  window.addEventListener('resize', function () {
    if (rz) return;
    rz = requestAnimationFrame(function () { rz = 0; resize(); });
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { setTimeout(measureSay, 60); });
  setTimeout(measureSay, 900);
  setTimeout(measureSay, 1900);
  setTimeout(measureSay, 3200);
  requestAnimationFrame(frame);
})();