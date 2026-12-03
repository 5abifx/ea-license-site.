// Monthly recap player (/journal/recap): story slides with progress bars, tap / swipe / arrow keys, count-ups and confetti.
// Motion stays on with Reduce Motion (owner rule for cinematic pages); confetti is drawn without shadowBlur (phone lag).
(function () {
  const root = document.querySelector('[data-mr]');
  if (!root) return;
  const slides = [...root.querySelectorAll('.mr-s')];
  const bars = [...root.querySelectorAll('.mr-bars b')];
  const cur = root.dataset.cur || 'USD';
  const DUR = 6500;
  let at = -1, t0 = 0, paused = false, pausedAt = 0, raf = 0;
  try { localStorage.setItem('rcSeen', new URLSearchParams(location.search).get('month') || ''); } catch (e) { /* private window */ }

  const money = (v) => `${v < 0 ? '−' : '+'}${cur === 'USD' ? '$' : ''}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur !== 'USD' ? ' ' + cur : ''}`;
  const fmt = { money, pct: (v) => `${Math.round(v)}%`, int: (v) => String(Math.round(v)), r: (v) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}R` };
  const ease = (x) => 1 - Math.pow(1 - x, 4);

  function countUp(el) {
    const to = Number(el.dataset.count) || 0, f = fmt[el.dataset.fmt] || fmt.int, start = performance.now(), len = 1400, delay = 350;
    el.textContent = f(0);
    const step = (now) => {
      const x = Math.min(1, Math.max(0, (now - start - delay) / len));
      el.textContent = f(to * ease(x));
      if (x < 1 && el.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------- confetti ----------
  const cv = root.querySelector('.mr-fx'), cx = cv.getContext('2d');
  const COLORS = ['#ff5a1f', '#26c6a0', '#ffffff', '#ffc65a', '#ff8a5b'];
  let bits = [], fxRaf = 0;
  function size() { const r = root.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1); cv.width = r.width * d; cv.height = r.height * d; cx.setTransform(d, 0, 0, d, 0, 0); }
  function boom(big) {
    size();
    const r = root.getBoundingClientRect(), n = big ? 170 : 90;
    for (let k = 0; k < n; k++) {
      const left = k % 2 === 0, a = (left ? -60 : -120) * Math.PI / 180 + (Math.random() - 0.5) * 0.9, sp = 7 + Math.random() * 9;
      bits.push({ x: left ? 0 : r.width, y: r.height * 0.85, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 1.3, w: 5 + Math.random() * 6, h: 3 + Math.random() * 5,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.35, c: COLORS[k % COLORS.length], life: 0, max: 150 + Math.random() * 60, round: Math.random() < 0.25 });
    }
    if (!fxRaf) fxRaf = requestAnimationFrame(tick);
  }
  function tick() {
    const r = root.getBoundingClientRect();
    cx.clearRect(0, 0, r.width, r.height);
    bits = bits.filter((b) => b.life < b.max && b.y < r.height + 30);
    bits.forEach((b) => {
      b.life++; b.vy += 0.22; b.vx *= 0.985; b.vy *= 0.985; b.x += b.vx; b.y += b.vy; b.rot += b.vr;
      cx.globalAlpha = Math.min(1, (b.max - b.life) / 40);
      cx.fillStyle = b.c;
      cx.save(); cx.translate(b.x, b.y); cx.rotate(b.rot);
      if (b.round) { cx.beginPath(); cx.arc(0, 0, b.h / 1.6, 0, 7); cx.fill(); } else cx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h * Math.abs(Math.cos(b.rot * 2)) + 1);
      cx.restore();
    });
    cx.globalAlpha = 1;
    fxRaf = bits.length ? requestAnimationFrame(tick) : 0;
  }

  // ---------- player ----------
  function show(n) {
    n = Math.max(0, Math.min(slides.length - 1, n));
    if (n === at) return;
    at = n;
    slides.forEach((s, k) => {
      const on = k === n;
      s.classList.toggle('on', on);
      s.setAttribute('aria-hidden', String(!on));
      if (on) {   // restart the slide's motion
        s.classList.remove('play'); void s.offsetWidth; s.classList.add('play');
        s.querySelectorAll('[data-count]').forEach(countUp);
        if (s.hasAttribute('data-boom')) setTimeout(() => { if (at === k) boom(s.dataset.k === 'result'); }, s.dataset.k === 'result' ? 1500 : 700);
      }
    });
    bars.forEach((b, k) => { b.style.width = k < n ? '100%' : '0%'; });
    root.classList.toggle('last', n === slides.length - 1);
    t0 = performance.now(); pausedAt = 0;
  }
  function loop(now) {
    if (!paused && at < slides.length - 1) {
      const x = Math.min(1, (now - t0) / DUR);
      if (bars[at]) bars[at].style.width = (x * 100) + '%';
      if (x >= 1) show(at + 1);
    } else if (at === slides.length - 1 && bars[at]) bars[at].style.width = '100%';
    raf = requestAnimationFrame(loop);
  }
  function pause(on) {
    if (on === paused) return;
    paused = on;
    if (on) pausedAt = performance.now(); else if (pausedAt) t0 += performance.now() - pausedAt;
    root.classList.toggle('paused', on);
    const b = root.querySelector('[data-mr-pause]');
    b.setAttribute('aria-label', on ? 'Play' : 'Pause');
    b.innerHTML = on ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>';
  }

  root.querySelector('[data-mr-prev]').addEventListener('click', (e) => { e.stopPropagation(); show(at - 1); });
  root.querySelector('[data-mr-next]').addEventListener('click', (e) => { e.stopPropagation(); show(at + 1); });
  root.querySelector('[data-mr-pause]').addEventListener('click', (e) => { e.stopPropagation(); pause(!paused); });
  root.querySelectorAll('[data-mr-replay]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); at = -1; show(0); pause(false); }));
  // tap: left third back, the rest forward; hold to pause (like stories)
  let downAt = 0, held = 0, sx = 0;
  root.addEventListener('pointerdown', (e) => {
    if (e.target.closest('a, button, select')) return;
    downAt = performance.now(); sx = e.clientX;
    held = setTimeout(() => pause(true), 260);
  });
  root.addEventListener('pointerup', (e) => {
    if (!downAt) return;
    clearTimeout(held);
    const long = performance.now() - downAt > 260, dx = e.clientX - sx;
    downAt = 0;
    if (long) { pause(false); return; }
    if (Math.abs(dx) > 40) { show(at + (dx < 0 ? 1 : -1)); return; }
    const r = root.getBoundingClientRect();
    show(at + (e.clientX - r.left < r.width / 3 ? -1 : 1));
  });
  root.addEventListener('pointercancel', () => { clearTimeout(held); downAt = 0; pause(false); });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, select, textarea')) return;
    if (e.key === 'ArrowRight') show(at + 1);
    else if (e.key === 'ArrowLeft') show(at - 1);
    else if (e.key === ' ') { e.preventDefault(); pause(!paused); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
  window.addEventListener('resize', () => { if (bits.length) size(); });

  const ins = root.querySelector('[data-mr-ins]');
  if (ins) ins.href += location.search.includes('account=') ? '?account=' + encodeURIComponent(new URLSearchParams(location.search).get('account')) : '';
  // ?slide=N opens on a slide (screenshots)
  show(Math.max(0, (Number(new URLSearchParams(location.search).get('slide')) || 1) - 1));
  if (new URLSearchParams(location.search).has('slide')) pause(true);
  raf = requestAnimationFrame(loop);
})();
