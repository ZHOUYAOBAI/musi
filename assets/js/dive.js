/* ============================================================
   MUSI · v5 首屏「潜入」
   往下滚：一条晃动的光的水面从脚边升起来，漫过整块首屏，
   最后挂到顶上变成从水下看到的水面——光柱穿过它落下来。
   全程序生成（canvas 2D），不加载任何外部素材；减少动效时不启用。

   v5.1 顺滑版：
   - 画布内部分辨率封顶（桌面 1.25×、手机 1×），发光场景放大后观感不变
   - 光柱、暗角/收边、顶部压暗在 resize 时各烘一张离屏图层，每帧只贴一次
   - 主水波一帧只算一遍，五层亮线、水波丝、碎光共用
   - 每帧不再读布局（用 scrollY 换算进度），CSS 变量只在数值变了才写
   - 滚进潜入段后给首屏挂 dive-moving，v4 舞台画布 / 大字呼吸暂停
   - 首屏滚出视口或停在顶部时循环自停，由 scroll / resize / visibilitychange 唤醒
   ============================================================ */
(function () {
  'use strict';

  var root = document.documentElement;
  if (!root.classList.contains('dive-on')) return;
  var hero = document.querySelector('.hero');
  var pin = hero && hero.querySelector('.hero-pin');
  if (!hero || !pin) { root.classList.remove('dive-on'); return; }
  var heroIn = hero.querySelector('.hero-in');

  var cv = document.createElement('canvas');
  cv.className = 'dive-stage';
  cv.setAttribute('aria-hidden', 'true');
  var ctx = cv.getContext('2d');
  if (!ctx) { root.classList.remove('dive-on'); return; }
  pin.insertBefore(cv, pin.querySelector('.hero-in') || null);

  var nav = document.getElementById('nav');
  var W = 0, H = 0, rs = 1, pinH = 0, total = 1, heroTop = 0, heroH = 0, solidY = 1e18;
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

  /* ---------- 烘焙图层：光柱场、四角暗角+底部收边、顶部压暗 ---------- */
  var rayCv = null, rayPad = 0;
  var frameCv = null, topCv = null, warmGrad = null;

  function buildLayers() {
    /* 1 · 整片光柱烘成一张：每束的角度/位置/呼吸相位取 t=0 的定格，
       之后整张图层用慢速左右漂移 + 整体明暗呼吸来“活”。 */
    rayPad = Math.round(W * 0.03);
    var rw = W + rayPad * 2, rh = H;
    rayCv = mkCanvas(Math.max(2, Math.round(rw * rs)), Math.max(2, Math.round(rh * rs)));
    var rx = rayCv.getContext('2d');
    rx.setTransform(rs, 0, 0, rs, 0, 0);
    rx.globalCompositeOperation = 'lighter';
    for (var r = 0; r < rays.length; r++) {
      var ray = rays[r];
      var br = 0.55 + 0.45 * Math.sin(ray.ph);
      rx.save();
      rx.globalAlpha = Math.min(0.80, ray.a * (0.5 + 0.5 * br) * 1.42);
      rx.translate(ray.x + rayPad, -H * 0.01);
      rx.rotate(ray.ang + Math.sin(ray.ph) * ray.wob);
      rx.drawImage(spRays[ray.kind], -ray.w / 2, 0, ray.w, ray.len);
      rx.restore();
    }
    rayCv._pad = rayPad; rayCv._w = rw; rayCv._h = rh;

    /* 2 · 四角暗角 + 底部收进下一段的底色（平滑渐变，半分辨率烘即可） */
    var fs = 0.5;
    frameCv = mkCanvas(Math.max(2, Math.round(W * fs)), Math.max(2, Math.round(H * fs)));
    var fx = frameCv.getContext('2d');
    fx.setTransform(fs, 0, 0, fs, 0, 0);
    var vg2 = fx.createRadialGradient(W * 0.5, H * 0.4, H * 0.3, W * 0.5, H * 0.4, H * 1.04);
    vg2.addColorStop(0, 'rgba(7,26,22,0)');
    vg2.addColorStop(0.64, 'rgba(7,26,22,.09)');
    vg2.addColorStop(1, 'rgba(7,26,22,.48)');
    fx.fillStyle = vg2; fx.fillRect(0, 0, W, H);
    var bf = fx.createLinearGradient(0, H * 0.86, 0, H);
    bf.addColorStop(0, 'rgba(12,43,38,0)');
    bf.addColorStop(1, 'rgba(12,43,38,.92)');
    fx.fillStyle = bf; fx.fillRect(0, H * 0.86, W, H * 0.14);

    /* 3 · 顶部压暗 118px，让导航字站得住 */
    topCv = mkCanvas(Math.max(2, Math.round(W * fs)), Math.max(2, Math.round(118 * fs)));
    var tx = topCv.getContext('2d');
    tx.setTransform(fs, 0, 0, fs, 0, 0);
    var tg = tx.createLinearGradient(0, 0, 0, 118);
    tg.addColorStop(0, 'rgba(7,28,24,.64)');
    tg.addColorStop(0.55, 'rgba(7,28,24,.3)');
    tg.addColorStop(1, 'rgba(7,28,24,0)');
    tx.fillStyle = tg; tx.fillRect(0, 0, W, 118);

    /* 4 · 右上角那团暖光（坐标只跟尺寸有关，存成渐变复用） */
    warmGrad = ctx.createRadialGradient(W * 0.72, H * 0.015, 0, W * 0.72, H * 0.015, W * 0.36);
    warmGrad.addColorStop(0, 'rgba(255,240,220,.42)');
    warmGrad.addColorStop(0.32, 'rgba(255,224,192,.18)');
    warmGrad.addColorStop(1, 'rgba(255,224,192,0)');
  }

  /* 主水波每帧的采样（x 从 -16 到 W+16，步长 12），五层亮线与碎光共用 */
  var MSTEP = 12, mainY = new Float32Array(1), mainN = 0;
  function ensureMain() {
    var n = Math.ceil((W + 32) / MSTEP) + 1;
    if (mainN !== n) { mainN = n; mainY = new Float32Array(n); }
  }

  function resize() {
    var r = pin.getBoundingClientRect();
    var nw = Math.max(1, Math.round(r.width));
    var nh = Math.max(1, Math.round(r.height));
    if (nw === W && nh === H) { measureSay(); return; }
    W = nw; H = nh;
    /* 画布内部分辨率：发光/渐变场景不需要跟满设备像素，封顶省一半以上像素 */
    rs = Math.min(1.25, window.devicePixelRatio || 1);
    if (W < 760) rs = Math.min(1, window.devicePixelRatio || 1);
    cv.width = Math.round(W * rs);
    cv.height = Math.round(H * rs);
    ctx.setTransform(rs, 0, 0, rs, 0, 0);
    pinH = r.height;
    heroH = hero.offsetHeight;
    total = Math.max(1, heroH - pinH);
    var hr = hero.getBoundingClientRect();
    heroTop = hr.top + window.scrollY;
    solidY = heroTop + heroH - pinH * 0.62;
    drawn = false;
    ensureMain();
    buildField();
    buildLayers();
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
    var x, y, i;

    function waveAt(xx, am, fr, ph) {
      var f = f1 * fr;
      return baseY
        + amp * am * Math.sin(xx * f + t * spd + ph)
        + amp * am * 0.42 * Math.sin(xx * f * 2.3 - t * 1.55 + 1.4 + ph * 0.7)
        + amp * am * 0.18 * Math.sin(xx * f * 5.3 + t * 2.3 + 0.5 + ph * 1.3);
    }

    /* 主水波一帧只算一次 */
    if (appear > 0.002) {
      for (i = 0; i < mainN; i++) mainY[i] = waveAt(-16 + i * MSTEP, 1, 1, 0);
    }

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

      /* 水面之上那一截亮（从底下看到的天），边界贴着主水波 */
      ctx.globalAlpha = under;
      ctx.beginPath();
      ctx.moveTo(-12, -12); ctx.lineTo(W + 12, -12);
      for (i = mainN - 1; i >= 0; i--) ctx.lineTo(-16 + i * MSTEP, mainY[i] - amp * 0.1);
      ctx.closePath();
      var cg = ctx.createLinearGradient(0, 0, 0, Math.max(6, baseY + amp));
      cg.addColorStop(0, 'rgba(14,54,47,.8)');
      cg.addColorStop(0.45, 'rgba(52,128,114,.72)');
      cg.addColorStop(1, 'rgba(190,230,216,.86)');
      ctx.fillStyle = cg;
      ctx.fill();

      /* 右上角那团暖光：水上那盏追光落下来的地方（只填它会亮到的那块） */
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = under;
      ctx.fillStyle = warmGrad;
      ctx.fillRect(W * 0.34, 0, W * 0.66, Math.min(H, W * 0.38));

      /* 水面下贴着的几团柔光，横向慢慢漂 */
      var smearY = baseY + amp + H * 0.06;
      for (var sm = 0; sm < 3; sm++) {
        var sxm = ((t * (7 + sm * 3) + sm * W * 0.37 + W * 0.2) % (W + 500)) - 250;
        ctx.globalAlpha = under * (0.075 - sm * 0.015) * (0.7 + 0.3 * Math.sin(t * 0.5 + sm * 2));
        var smw = W * (0.26 - sm * 0.04), smh = H * (0.14 - sm * 0.025);
        ctx.drawImage(spBokeh, sxm - smw / 2, smearY + sm * H * 0.035 - smh / 2, smw, smh);
      }

      /* 光柱：整片烘好的图层贴一次，慢速侧移 + 明暗呼吸 */
      var sway = Math.sin(t * 0.17) * W * 0.006;
      /* 夹到 1 以内：globalAlpha 超出 [0,1] 会被浏览器忽略，反而沿用上一笔的 0.02，光柱就“消失”了 */
      ctx.globalAlpha = Math.min(1, under * (0.93 + 0.07 * Math.sin(t * 0.33)));
      ctx.drawImage(rayCv, -rayCv._pad + sway, 0, rayCv._w, rayCv._h);

      /* 顶部压一点暗，让导航字站得住（普通混合，盖在光柱之上） */
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = under;
      ctx.drawImage(topCv, 0, 0, W, 118);
      ctx.restore();
    }

    /* 3 · 那条光的水面：几层粗细不同的亮线叠出来，外加几根水波丝 */
    if (appear > 0.002) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = appear;

      function strip(lw, a, col) {
        ctx.beginPath();
        for (var k = 0; k < mainN; k++) {
          if (k === 0) ctx.moveTo(-16 + k * MSTEP, mainY[k]);
          else ctx.lineTo(-16 + k * MSTEP, mainY[k]);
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
      strip(56, 0.032 * boost, CREAM);
      strip(24, 0.055 * boost, JADE);
      strip(9, 0.11 * boost, CREAM);
      strip(2.6, 0.46 * boost, CREAM);
      strip(1.1, 0.82, '255,248,240');

      /* 水线上的碎光，靠右偏亮，像水上那盏追光的倒影 */
      var sstep = W < 760 ? 14 : 10;
      var sunX = W * 0.72;
      ctx.fillStyle = 'rgb(255,238,214)';
      for (var sx2 = -4; sx2 < W + 8; sx2 += sstep) {
        var gauss = Math.exp(-Math.pow((sx2 - sunX) / (W * 0.24), 2));
        var cluster = 0.45 + 0.55 * Math.sin(sx2 * 0.007 + t * 0.5) * Math.sin(sx2 * 0.019 - t * 0.8 + 1);
        var tw = Math.sin(sx2 * 0.12 + t * 2.5) * Math.sin(sx2 * 0.039 - t * 1.5 + 0.6);
        var k = tw * (0.45 + 0.55 * cluster) * (0.5 + 0.9 * gauss);
        if (k > 0.16) {
          var rr = (k - 0.16) * (3.6 + 3.4 * (1 - q)) * (0.8 + gauss * 0.9);
          var yy2 = waveAt(sx2, 1, 1, 0);
          ctx.globalAlpha = appear * Math.min(0.92, 0.25 + k * 1.6);
          ctx.beginPath();
          ctx.ellipse(sx2, yy2, rr * 2.1, rr * 0.62, 0, 0, 6.283);
          ctx.fill();
        }
      }

      /* 追光落点那一片金屑：只在水面挂到上方以后才显出来 */
      if (under > 0.01) {
        ctx.fillStyle = 'rgb(255,232,200)';
        for (var gi = 0; gi < sparks.length && gi < 48; gi++) {
          var gp = sparks[gi];
          var gx = sunX + (gp.ph / 6.283 - 0.5) * W * 0.52;
          var gy = waveAt(gx, 1, 1, 0) + gp.dy * amp * 1.8 + 1.5;
          var gpulse = Math.sin(t * gp.sp * 1.3 + gp.ph * 3);
          if (gpulse < 0.15) continue;
          ctx.globalAlpha = appear * under * gp.a * gpulse * 0.95;
          ctx.beginPath();
          ctx.ellipse(gx, gy, gp.rx * 1.5 * (0.5 + gpulse * 0.6), gp.ry * 1.1, (gp.ph % 0.3) - 0.15, 0, 6.283);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    /* 4 · 水下的浮尘、散景 */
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
      ctx.fillStyle = 'rgb(244,242,234)';
      for (var m = 0; m < motes.length; m++) {
        var mo = motes[m];
        var my = ((mo.y - t * mo.vy) % H + H) % H;
        var mx = mo.x + Math.sin(t * 0.5 + mo.ph) * mo.sw;
        var ma = under * mo.a * (0.55 + 0.45 * Math.sin(t * mo.tw + mo.ph));
        if (ma <= 0.01) continue;
        ctx.globalAlpha = ma;
        ctx.beginPath(); ctx.arc(mx, my, mo.r, 0, 6.283); ctx.fill();
      }
      ctx.restore();
    }

    /* 5 · 收边：四角压暗 + 底部收进下一段的底色（烘好的一张贴上去） */
    if (appear > 0.002) {
      ctx.save();
      ctx.globalAlpha = appear;
      ctx.drawImage(frameCv, 0, 0, W, H);
      ctx.restore();
    }
  }

  /* ============================================================
     滚动 → 进度 → DOM 变量 + 画布
     ============================================================ */
  var last = { din: '', din2: '', past: null, under: null, moving: null, solid: null };
  var lastIn = { fo: '', dy: '', ds: '' };
  function setVar(k, v) {
    if (last[k] !== v) { last[k] = v; hero.style.setProperty(k, v); }
  }
  /* --fo / --dy / --ds 只被 .hero-in 及其子元素读，写到 .hero-in 自己身上，不连累 hero 下别的子树 */
  function setIn(k, prop, v) {
    if (lastIn[k] === v) return;
    lastIn[k] = v;
    if (heroIn) heroIn.style.setProperty(prop, v);
  }
  function setCls(key, cls, on) {
    if (last[key] === on) return;
    last[key] = on;
    hero.classList.toggle(cls, on);
  }
  function updateVars(p, y) {
    var fo = smooth(0.035, 0.3, p);
    setIn('fo', '--fo', fo.toFixed(3));
    setIn('dy', '--dy', (-72 * fo).toFixed(1) + 'px');
    setIn('ds', '--ds', (1 + 0.13 * fo).toFixed(4));
    setVar('--din', smooth(0.6, 0.77, p).toFixed(3));
    setVar('--din2', smooth(0.72, 0.88, p).toFixed(3));
    setCls('past', 'dive-past', p > 0.2);
    setCls('under', 'dive-under', p > 0.43);
    setCls('moving', 'dive-moving', p > 0.05);   /* 暂停 v4 舞台画布 / 大字呼吸 */
    if (nav) {
      var solid = y > 30 && y > solidY;
      if (last.solid !== solid) { last.solid = solid; nav.classList.toggle('is-solid', solid); }
    }
  }

  var running = false;
  function queue() {
    if (running || document.hidden) return;
    running = true;
    requestAnimationFrame(frame);
  }
  function frame(now) {
    running = false;
    if (document.hidden) return;
    var y = window.scrollY || window.pageYOffset || 0;
    var p = c01((y - heroTop) / total);
    updateVars(p, y);
    /* 首屏整段滚出去 / 停在顶部：不排下一帧，等 scroll / resize 唤醒 */
    if (y >= heroTop + heroH || y + pinH <= heroTop) return;
    if (p <= 0.0005) {
      if (drawn) { ctx.clearRect(0, 0, W, H); drawn = false; }
      return;
    }
    ctx.clearRect(0, 0, W, H);
    drawScene(now / 1000, p);
    drawn = true;
    queue();
  }
  window.addEventListener('scroll', queue, { passive: true });
  document.addEventListener('visibilitychange', queue);

  /* ---------- 起跑 ---------- */
  resize();
  window.addEventListener('resize', function () {
    if (rz) return;
    rz = requestAnimationFrame(function () { rz = 0; resize(); queue(); });
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { setTimeout(measureSay, 60); });
  setTimeout(measureSay, 900);
  setTimeout(measureSay, 1900);
  setTimeout(measureSay, 3200);
  queue();
})();