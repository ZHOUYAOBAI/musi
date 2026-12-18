/* ============================================================
   MUSI · 首屏
   渐强符号是这页的签名：声音越大，它张得越开。
   其余只有三件小事——柔光跟着鼠标、大字随音量轻轻呼吸、滚动时上浮。
   ============================================================ */
(function () {
  'use strict';

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var hero = document.querySelector('.hero');
  if (!hero) return;

  var ptA = document.querySelector('.hero-hairpin .hx-a');
  var ptB = document.querySelector('.hero-hairpin .hx-b');
  var word = document.querySelector('.hero-mark .word');

  var buf = new Uint8Array(1024);
  var amp = 0, ampS = 0;
  var t0 = performance.now();

  function rms(ana) {
    ana.getByteTimeDomainData(buf);
    var s = 0;
    for (var i = 0; i < buf.length; i += 4) {
      var v = (buf[i] - 128) / 128;
      s += v * v;
    }
    return Math.sqrt(s / (buf.length / 4));
  }

  var docEl = document.documentElement;
  function diveScrolled() {
    /* 潜入段一开始滚动，就停掉渐强线的 d 重写和大字 scaleY —— 这两样是首屏掉帧的大头 */
    return docEl.classList.contains('dive-on') && window.scrollY > 2;
  }

  function tick(now) {
    requestAnimationFrame(tick);
    if (reduce || !ptA) return;
    if (diveScrolled()) return;

    var ana = window.__musiAna;
    var live = !!(ana && window.__musiLive);

    if (live) {
      amp = Math.min(1, rms(ana) * 5.2);
    } else {
      var t = (now - t0) / 1000;
      amp = 0.16 + 0.06 * Math.sin(t * 0.7);
    }
    ampS += (amp - ampS) * (amp > ampS ? 0.42 : 0.07);

    var k = ampS * 45;
    ptA.setAttribute('d', 'M2 46 L1142 ' + (6 - k).toFixed(2));
    ptB.setAttribute('d', 'M2 46 L1142 ' + (86 + k).toFixed(2));

    if (word) {
      var sc = 1 + ampS * 0.009;
      word.style.transform = 'scaleY(' + sc.toFixed(4) + ')';
    }
  }
  requestAnimationFrame(tick);

  if (!reduce) {
    hero.addEventListener('pointermove', function (e) {
      if (diveScrolled()) return;
      var r = hero.getBoundingClientRect();
      hero.style.setProperty('--mx', (((e.clientX - r.left) / r.width) * 100).toFixed(1) + '%');
      hero.style.setProperty('--my', (((e.clientY - r.top) / r.height) * 100).toFixed(1) + '%');
    }, { passive: true });
  }

  if (!reduce) {
    var raf = 0;
    var paint = function () {
      raf = 0;
      if (docEl.classList.contains('dive-on')) return;   /* 潜入段由 dive.js 接管 --sy/--so */
      var y = window.scrollY;
      if (y > 1000) return;
      hero.style.setProperty('--sy', Math.min(110, y * 0.2).toFixed(1));
      hero.style.setProperty('--so', Math.min(1, y / 720).toFixed(3));
    };
    window.addEventListener('scroll', function () { if (!raf) raf = requestAnimationFrame(paint); }, { passive: true });
    paint();
  }
})();
