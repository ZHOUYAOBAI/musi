/* field3.js · 渐强记号：声明段里的朱砂线随滚动从一点长满
   与 logo 上的 hairpin 同一个意思。只改 background-size，不碰布局。 */
(function () {
  var em = document.querySelector('.statement em');
  if (!em) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (innerWidth < 900) return;

  var root = document.documentElement;
  root.classList.add('ul-grow');

  var sec = em.closest('section') || em;
  var raf = 0, lastP = '';
  function update() {
    raf = 0;
    /* 声明段在首屏（270vh）之后：还没滚到附近就别读布局、别写变量，免得和潜入段抢帧 */
    if (window.scrollY < innerHeight * 1.5) {
      if (lastP !== '0.000') { lastP = '0.000'; em.style.setProperty('--g', '0.000'); }
      return;
    }
    var r = sec.getBoundingClientRect();
    var vh = innerHeight;
    var p = (vh * 0.95 - r.top) / (vh * 0.58);
    p = Math.max(0, Math.min(1, p));
    var v = p.toFixed(3);
    if (v !== lastP) { lastP = v; em.style.setProperty('--g', v); }
  }
  function onScroll() { if (!raf) raf = requestAnimationFrame(update); }

  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  update();
})();
