// Insights Overview (src/insights-guide.js): score ring, count-ups, "Fix this" switches that redraw the money bar,
// the score and the equity curve, the hour bars, and the private pay-per-hour box (kept on this device only).
(function () {
  const el = document.getElementById('ig-data');
  if (!el) return;
  const D = JSON.parse(el.textContent);
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const fmt = (v) => {
    const a = Math.abs(v), s = a.toLocaleString('en-US', { minimumFractionDigits: a < 1000 ? 2 : 0, maximumFractionDigits: a < 1000 ? 2 : 0 });
    const cur = D.cur === 'USD' || !D.cur ? '$' + s : s + ' ' + D.cur;
    return (v < 0 ? '−' : v > 0 ? '+' : '') + cur;
  };
  const count = (node, to, f, ms = 1000) => {
    if (!node) return;
    const from = Number(node.dataset.v || 0); node.dataset.v = to;
    const t0 = performance.now();
    (function step(t) { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); node.textContent = f(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); })(t0);
  };
  const fixed = new Set();

  // score ring
  const C = 2 * Math.PI * 86;
  const arc = $('[data-ig-ring]'), fixRing = $('[data-ig-fixring]');
  const ring = () => {
    const up = Math.min(100 - D.base, D.leaks.filter((l) => fixed.has(l.k)).reduce((s, l) => s + l.up, 0));
    if (arc) arc.style.strokeDasharray = `${(C * D.base) / 100} ${C}`;
    if (fixRing) fixRing.style.strokeDasharray = `${(C * (D.base + up)) / 100} ${C}`;
    count($('[data-ig-score]'), D.base + up, (v) => Math.round(v));
    const u = $('[data-ig-up]');
    if (u) { u.textContent = up > 0 ? `+${up} with your fixes` : ''; u.classList.toggle('on', up > 0); }
  };
  requestAnimationFrame(() => { ring(); $$('.ig-part b').forEach((b, i) => setTimeout(() => b.classList.add('in'), 150 + i * 80)); });

  // score parts: tap for what it means
  const tip = $('[data-ig-tip]');
  $$('.ig-part').forEach((b) => b.addEventListener('click', () => { if (tip) { tip.textContent = b.dataset.tip; tip.hidden = false; } }));
  // "?" on a leak card
  $$('[data-ig-why]').forEach((b) => b.addEventListener('click', () => { const t = b.closest('.ig-leak').querySelector('.ig-tip'); if (t) t.hidden = !t.hidden; }));

  // equity: real vs with the fixes switched on
  const svg = $('[data-ig-eq]');
  let shown = null;
  const series = () => {
    const m = new Map();
    D.leaks.filter((l) => fixed.has(l.k) && l.adj).forEach((l) => l.adj.forEach(([id, v]) => { const c = m.get(id); m.set(id, c === 0 || v === 0 ? 0 : v); }));
    let a = 0, b = 0; const r = [0], f = [0];
    D.t.forEach(([id, net]) => { a += net; b += m.has(id) ? m.get(id) : net; r.push(a); f.push(b); });
    return { r, f };
  };
  const path = (arr, mx, mn) => arr.map((v, i) => `${i ? 'L' : 'M'}${((i / Math.max(1, arr.length - 1)) * 800).toFixed(1)} ${(190 - ((v - mn) / (mx - mn || 1)) * 176).toFixed(1)}`).join(' ');
  const eq = () => {
    if (!svg) return;
    const s = series(), to = s.f, from = shown || s.r.map(() => 0), t0 = performance.now();
    const mx = Math.max(...s.r, ...to) * 1.04 || 1, mn = Math.min(0, ...s.r, ...to);
    const z = 190 - ((0 - mn) / (mx - mn || 1)) * 176;
    (function step(t) {
      const k = Math.min(1, (t - t0) / 900), e = 1 - Math.pow(1 - k, 3);
      const mid = to.map((v, i) => from[i] + (v - from[i]) * e);
      svg.innerHTML = `<defs><linearGradient id="igEf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#26c6a0" stop-opacity=".26"/><stop offset="1" stop-color="#26c6a0" stop-opacity="0"/></linearGradient></defs>
        <line x1="0" x2="800" y1="${z.toFixed(1)}" y2="${z.toFixed(1)}" class="z"/>
        <path d="${path(mid, mx, mn)} L800 ${z.toFixed(1)} L0 ${z.toFixed(1)}Z" fill="url(#igEf)"/>
        <path d="${path(s.r, mx, mn)}" class="real${fixed.size ? ' dash' : ''}" vector-effect="non-scaling-stroke"/>
        <path d="${path(mid, mx, mn)}" class="fix" vector-effect="non-scaling-stroke"/>`;
      if (k < 1) requestAnimationFrame(step); else shown = to;
    })(t0);
  };
  eq();

  // money bar
  const now = $('[data-ig-now]');
  if (now) now.dataset.v = D.net;
  const money = () => {
    const extra = (() => { const s = series(); return s.f[s.f.length - 1] - s.r[s.r.length - 1]; })();
    count(now, D.net + extra, fmt, 800);
    const k = $('[data-ig-nowk]'); if (k) k.textContent = fixed.size ? 'With your fixes' : 'You made';
    $$('[data-ig-seg]').forEach((b) => b.classList.toggle('fixed', fixed.has(b.dataset.igSeg)));
  };

  // the switches
  $$('[data-ig-fix]').forEach((i) => i.addEventListener('change', () => {
    const k = i.dataset.igFix, L = D.leaks.find((l) => l.k === k);
    if (i.checked) fixed.add(k); else fixed.delete(k);
    const card = i.closest('.ig-leak');
    card.classList.toggle('fixed', i.checked);
    const c = card.querySelector('.ig-cost'), ck = card.querySelector('[data-ig-ck]');
    if (ck) ck.textContent = i.checked ? 'You get back' : 'Cost you';
    if (c) c.textContent = fmt(i.checked ? L.saved : -L.saved);
    const tl = card.querySelector('[data-ig-tl]');
    if (tl) tl.textContent = i.checked ? `Fixed: ${fmt(L.saved)}${L.up ? ` and +${L.up} score` : ''}` : 'Fix this: see what you get';
    ring(); eq(); money();
    $$('.ig-step').forEach((s, n) => { s.classList.toggle('done', n < 2 || (fixed.size > 0 && n === 2)); s.classList.toggle('on', n === 2 && !fixed.size); });
  }));
  // red block -> its card
  $$('[data-ig-seg]').forEach((b) => b.addEventListener('click', (e) => {
    const c = document.getElementById('leak-' + b.dataset.igSeg); if (!c) return;
    e.preventDefault(); c.scrollIntoView({ behavior: 'smooth', block: 'center' }); c.classList.remove('flash'); void c.offsetWidth; c.classList.add('flash');
  }));
  // guide steps
  $$('.ig-step').forEach((s) => s.addEventListener('click', () => $$('.ig-step').forEach((x) => x.classList.toggle('on', x === s))));

  // hour bars
  const hb = $('[data-ig-hours]');
  if (hb && D.hours) {
    const mx = Math.max(1, ...D.hours.map((h) => Math.abs(h[0])));
    hb.innerHTML = D.hours.map((h, k) => `<button type="button" class="${h[0] > 0 ? 'p' : h[0] < 0 ? 'n' : 'z'}" data-h="${k}" style="--h:${Math.max(4, (Math.abs(h[0]) / mx) * 100)}%;--d:${k * 30}ms" aria-label="${k}:00"></button>`).join('');
    requestAnimationFrame(() => hb.classList.add('in'));
    const info = $('[data-ig-hinfo]');
    $$('button', hb).forEach((b) => {
      const show = () => { const k = +b.dataset.h, [v, n] = D.hours[k];
        info.innerHTML = n ? `<b>${k}:00 to ${(k + 1) % 24}:00</b>: <span class="${v >= 0 ? 'pos' : 'neg'}">${fmt(v)}</span> from ${n} trade${n > 1 ? 's' : ''}. ${v < 0 ? 'This hour is costing you.' : 'A good hour for you.'}` : `<b>${k}:00</b>: no trades.`; };
      b.addEventListener('mouseenter', show); b.addEventListener('click', show); b.addEventListener('focus', show);
    });
  }

  // tickets fill in
  $$('.ig-tix i').forEach((t) => requestAnimationFrame(() => t.classList.add('in')));

  // pay per hour: private, this device only
  const pay = $('#ig-pay'), hrs = $('[data-ig-hrs]');
  if (pay && hrs) {
    const show = () => { const p = parseFloat(String(pay.value).replace(',', '.')); hrs.textContent = p > 0 ? `${Math.round(Number(hrs.dataset.lost) / p).toLocaleString('en-US')} hours of work` : 'Type your pay to see it'; };
    try { pay.value = localStorage.getItem('igPay') || ''; } catch (e) { /* storage off */ }
    pay.addEventListener('input', () => { try { localStorage.setItem('igPay', pay.value); } catch (e) { /* storage off */ } show(); });
    show();
  }
})();
