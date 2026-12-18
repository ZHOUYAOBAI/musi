/* MUSI 音乐工作站 · 站内交互 */
(function () {
  const root = document.documentElement;

  /* ---------- 导航 ---------- */
  const nav = document.querySelector('.nav');
  const toggle = document.querySelector('.nav-toggle');
  if (nav) {
    const onScroll = () => { if (document.documentElement.classList.contains('dive-on')) return; nav.classList.toggle('is-solid', window.scrollY > 30); };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    if (toggle) {
      toggle.addEventListener('click', () => {
        const open = nav.getAttribute('data-open') === 'true';
        nav.setAttribute('data-open', open ? 'false' : 'true');
        toggle.setAttribute('aria-expanded', open ? 'false' : 'true');
      });
      document.querySelectorAll('.nav-links a').forEach((a) =>
        a.addEventListener('click', () => {
          nav.setAttribute('data-open', 'false');
          toggle.setAttribute('aria-expanded', 'false');
        })
      );
    }
  }

  /* ---------- 进场：给子元素排延迟 ---------- */
  const blocks = document.querySelectorAll('[data-reveal]');
  blocks.forEach((el) => {
    const kids = Array.from(el.children);
    if (!kids.length) { el.classList.add('rv-leaf'); return; }
    kids.forEach((c, i) => c.style.setProperty('--i', Math.min(i, 6)));
  });
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
        });
      },
      { rootMargin: '0px 0px -10% 0px', threshold: 0.08 }
    );
    blocks.forEach((el) => io.observe(el));
  } else {
    blocks.forEach((el) => el.classList.add('is-in'));
  }

  /* ---------- 右侧渐强轨道：滚动多远，开口多大 ---------- */
  const rail = document.querySelector('.rail');
  if (rail) {
    let raf = 0;
    const paint = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      rail.style.setProperty('--p', p.toFixed(3));
    };
    const queue = () => { if (!raf) raf = requestAnimationFrame(paint); };
    paint();
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
  }


  /* ---------- 章节标题：逐字升起 ---------- */
  // 章节编号：整站一套 01 / 02 / 03，标题上方一行，编辑体的目录感
  Array.from(document.querySelectorAll('.h1')).forEach((el, i) => {
    el.setAttribute('data-n', String(i + 1).padStart(2, '0'));
  });
  const titles = Array.from(document.querySelectorAll('.h1')).filter(
    (el) => !el.closest('.page-head') && !el.classList.contains('split') && !el.children.length
  );
  titles.forEach((el) => {
    const txt = el.textContent.trim();
    if (!txt) return;
    el.setAttribute('aria-label', txt);
    const frag = document.createDocumentFragment();
    Array.from(txt).forEach((ch, i) => {
      const c = document.createElement('span');
      c.className = 'ch';
      c.setAttribute('aria-hidden', 'true');
      c.style.setProperty('--i', i);
      const inner = document.createElement('span');
      inner.textContent = ch === ' ' ? '\u00a0' : ch;
      c.appendChild(inner);
      frag.appendChild(c);
    });
    el.textContent = '';
    el.appendChild(frag);
    el.classList.add('split');
  });
  if (titles.length) {
    if ('IntersectionObserver' in window) {
      const io2 = new IntersectionObserver(
        (entries) => entries.forEach((e) => {
          if (e.isIntersecting) { e.target.classList.add('is-in'); io2.unobserve(e.target); }
        }),
        { rootMargin: '0px 0px -8% 0px', threshold: 0.05 }
      );
      titles.forEach((el) => io2.observe(el));
    } else {
      titles.forEach((el) => el.classList.add('is-in'));
    }
  }

  /* ---------- 年份 ---------- */
  document.querySelectorAll('[data-year]').forEach((n) => { n.textContent = new Date().getFullYear(); });


  /* ---------- 页脚滚动带：随滚动带速 ---------- */
  const mqTrack = document.querySelector('.mq');
  if (mqTrack) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      mqTrack.style.animation = 'none';
    } else {
      mqTrack.style.animation = 'none';
      let x = 0, boost = 0, half = 0, lastY = window.scrollY;
      const measure = () => { half = mqTrack.scrollWidth / 2; };
      measure();
      window.addEventListener('resize', measure);
      window.addEventListener('load', measure);
      const loop = () => {
        requestAnimationFrame(loop);
        const y = window.scrollY;
        const d = Math.abs(y - lastY);
        lastY = y;
        boost += (Math.min(d, 80) * 0.14 - boost) * 0.1;
        x -= 0.55 + boost;
        if (half && x <= -half) x += half;
        mqTrack.style.transform = 'translateX(' + x.toFixed(2) + 'px)';
      };
      if (half) requestAnimationFrame(loop);
      else window.addEventListener('load', () => { measure(); requestAnimationFrame(loop); });
    }
  }

  /* ---------- 把一句话排成谱 ---------- */
  const labInput = document.querySelector('[data-score-input]');
  const labSvg = document.querySelector('[data-score-svg]');
  const playBtn = document.querySelector('[data-score-play]');
  const labHint = document.querySelector('[data-score-hint]');

  if (labInput && labSvg) {
    const SCALE = [0, 2, 4, 5, 7, 9, 11, 12];      // 大调音阶，八个音够用
    const NS = 'http://www.w3.org/2000/svg';
    let notes = [];

    const render = () => {
      const raw = (labInput.value || '').replace(/\s+/g, '');
      const chars = Array.from(raw).slice(0, 20);
      const text = chars.length ? chars : ['把', '想', '法', '排', '成', '谱'];
      notes = text.map((ch, i) => {
        const cp = ch.codePointAt(0);
        const deg = cp % SCALE.length;
        return { ch, deg, semi: SCALE[deg], beat: 0.5 + ((cp >> 3) % 3) * 0.25, i };
      });

      const W = 760, left = 26, right = 18;
      const stepW = Math.min(58, (W - left - right) / notes.length);
      const staffTop = 56, gap = 11;
      const bottom = staffTop + gap * 4;
      labSvg.setAttribute('viewBox', `0 0 ${W} 210`);

      let out = '';
      // 五线
      for (let l = 0; l < 5; l++) {
        const y = staffTop + l * gap;
        out += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="rgba(243,236,224,.32)" stroke-width="1"/>`;
      }
      // 起始竖线
      out += `<line x1="0" y1="${staffTop}" x2="0" y2="${bottom}" stroke="rgba(243,236,224,.55)" stroke-width="1.4"/>`;

      notes.forEach((n, idx) => {
        const x = left + (idx + 0.5) * stepW;
        const y = bottom - n.deg * (gap / 2) - 2;
        const stemUp = n.deg < 4;
        const stemLen = 30;
        if (n.deg > 6) out += `<line x1="${x - 10}" y1="${y}" x2="${x + 10}" y2="${y}" stroke="rgba(243,236,224,.4)" stroke-width="1"/>`;
        out += `<line x1="${stemUp ? x + 5.6 : x - 5.6}" y1="${y}" x2="${stemUp ? x + 5.6 : x - 5.6}" y2="${stemUp ? y - stemLen : y + stemLen}" stroke="var(--copper-2)" stroke-width="1.4"/>`;
        out += `<ellipse class="score-note" data-note="${idx}" cx="${x}" cy="${y}" rx="6.4" ry="4.7" transform="rotate(-22 ${x} ${y})"/>`;
      });

      // 收尾复纵线
      out += `<line x1="${W - 3}" y1="${staffTop}" x2="${W - 3}" y2="${bottom}" stroke="rgba(243,236,224,.32)" stroke-width="1"/>`;
      labSvg.innerHTML = out;
      if (labHint) labHint.textContent = `「${text.join('')}」排成了 ${notes.length} 个音，每个字一个音。`;
    };

    labInput.addEventListener('input', render);
    render();

    /* 试听：三角波 + 包络，节拍 96 */
    let ctx = null, timers = [];
    const stopAll = () => { timers.forEach(clearTimeout); timers = []; };
    const play = () => {
      if (!notes.length) return;
      stopAll();
      try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
      if (ctx.state === 'suspended') ctx.resume();
      const beat = 60 / 96;
      let t = ctx.currentTime + 0.06;
      notes.forEach((n, idx) => {
        const freq = 261.63 * Math.pow(2, n.semi / 12);
        const dur = n.beat * beat * 0.92;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0, t + idx * 0.0001);
        g.gain.linearRampToValueAtTime(0.16, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        osc.connect(g).connect(ctx.destination);
        osc.start(t); osc.stop(t + dur + 0.02);
        t += n.beat * beat;
        timers.push(setTimeout(() => {
          const el = labSvg.querySelector(`[data-note="${idx}"]`);
          if (!el) return;
          el.classList.add('is-hit');
          setTimeout(() => el.classList.remove('is-hit'), 260);
        }, (t - ctx.currentTime) * 1000 - n.beat * beat * 900));
      });
    };
    if (playBtn) playBtn.addEventListener('click', play);
  }

  /* ---------- 项目说明生成 ---------- */
  const briefForm = document.querySelector('[data-brief]');
  if (briefForm) {
    const out = briefForm.querySelector('.brief-out');
    const EMAIL = 'hello@musi.cn'; // 上线前替换成真实邮箱
    briefForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = (n) => (briefForm.querySelector(`[name="${n}"]`) || {}).value || '';
      const lines = [
        'MUSI 音乐工作站 · 项目说明',
        '',
        `要做的事：${v('type') || '待定'}`,
        `项目描述：${v('desc') || '待补充'}`,
        `希望的时间：${v('when') || '待定'}`,
        `预算区间：${v('budget') || '待定'}`,
        '',
        `称呼：${v('name') || '未填'}`,
        `联系方式：${v('contact') || '未填'}`
      ].join('\n');
      out.textContent = lines;
      out.classList.add('is-on');
      const mail = briefForm.querySelector('[data-brief-mail]');
      if (mail) {
        mail.href = `mailto:${EMAIL}?subject=${encodeURIComponent('MUSI 项目咨询 · ' + (v('type') || '待定'))}&body=${encodeURIComponent(lines)}`;
        mail.hidden = false;
      }
      const copy = briefForm.querySelector('[data-brief-copy]');
      if (copy) {
        copy.hidden = false;
        copy.onclick = () => {
          navigator.clipboard && navigator.clipboard.writeText(lines);
          copy.textContent = '已复制';
          setTimeout(() => { copy.textContent = '复制这段说明'; }, 1800);
        };
      }
      out.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }
  /* ---------- 页面之间的幕布 ---------- */
  const curtain = document.querySelector('.curtain');
  if (curtain) {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      root.classList.remove('from-nav');
    } else {
      if (root.classList.contains('from-nav')) {
        // 从上一页过来：先盖住，再往上退走
        curtain.style.transition = 'none';
        curtain.classList.add('is-in');
        void curtain.offsetHeight;
        root.classList.remove('from-nav');   /* 必须摘掉：html.from-nav .curtain 的优先级高于 .is-out，不摘就永远盖在页面上 */
        curtain.style.transition = '';
        requestAnimationFrame(() => {
          curtain.classList.remove('is-in');
          curtain.classList.add('is-out');
          setTimeout(() => {
            curtain.style.transition = 'none';
            curtain.classList.remove('is-out');
            void curtain.offsetHeight;
            curtain.style.transition = '';
          }, 560);
        });
      }
      document.addEventListener('click', (e) => {
        const a = e.target.closest('a');
        if (!a) return;
        const href = a.getAttribute('href') || '';
        if (a.target === '_blank' || a.hasAttribute('download') || e.metaKey || e.ctrlKey || e.shiftKey) return;
        if (!/^[\w.-]+\.html?(#|\?|$)/.test(href)) return;
        e.preventDefault();
        try { sessionStorage.setItem('musi-nav', '1'); } catch (err) {}
        curtain.classList.remove('is-out');
        curtain.style.transition = '';
        void curtain.offsetHeight;
        curtain.classList.add('is-in');
        setTimeout(() => { window.location.href = href; }, 440);
      });
      window.addEventListener('pageshow', (ev) => {
        if (ev.persisted) {
          curtain.style.transition = 'none';
          curtain.classList.remove('is-in', 'is-out');
          void curtain.offsetHeight;
          curtain.style.transition = '';
        }
      });
    }
  }

})();
