// Insights > Account story: replays the account trade by trade (src/story-view.js puts the data in .sp-data).
// White line = the real balance, dashed = the same trades at the usual size. Normal trades run fast; a trade that broke
// the rules (no stop, much bigger size) slows down, flashes, and its card says why. Chapters get a caption first.
// "Replay with my rule" plays the same trades at the usual size. Runs again after a smooth page switch (public/swap.js).
(function () {
  const root = document.getElementById('sp');
  if (!root) return;
  const D = JSON.parse(root.querySelector('.sp-data').textContent);
  const P = D.p, N = P.length;
  if (N < 2) return;
  const svg = root.querySelector('.sp-svg'), stage = root.querySelector('.sp-stage');
  const card = root.querySelector('.sp-card'), cap = root.querySelector('.sp-cap'), endBox = root.querySelector('.sp-end');
  const M = { re: root.querySelector('[data-m=re]'), fx: root.querySelector('[data-m=fx]'), lost: root.querySelector('[data-m=lost]') };
  const chBtns = [...root.querySelectorAll('[data-ch]')];
  const NS = 'http://www.w3.org/2000/svg';
  const usd = !D.cur || D.cur === 'USD';
  const money = (v, sign = true) => { const a = Math.abs(v); return (sign ? (v < 0 ? '−' : '+') : '') + (usd ? '$' : '') + Math.round(a).toLocaleString('en-US') + (usd ? '' : ' ' + D.cur); };
  const pc = (v) => (D.pct ? `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(1)}%` : money(v));
  const chOf = (i) => D.ch.findIndex((c) => i >= c.from && i <= c.to);
  const turn = D.ch.length > 1 ? D.ch[1].from : -1;
  const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); (parent || svg).appendChild(e); return e; };

  let W, H, B, padL, padR, padT, x, y, by, parts = {}, mode = 'real', i = -1, timer = null, raf = null, playing = false;

  // ---------- drawing ----------
  function layout() {
    const phone = root.clientWidth < 600;
    W = Math.max(300, stage.clientWidth); H = phone ? 230 : 330; B = phone ? 54 : 70; padL = phone ? 34 : 48; padR = phone ? 10 : 18; padT = phone ? 66 : 74;
    svg.setAttribute('viewBox', `0 0 ${W} ${H + B}`); svg.style.height = (H + B) + 'px';
    const vals = P.flatMap((p) => [p.re, p.fx]).concat([0]);
    if (D.max && D.pct) vals.push(-D.max);
    let lo = Math.min(...vals), hi = Math.max(...vals); const sp = hi - lo || 1; lo -= sp * 0.06; hi += sp * 0.1;
    x = (k) => padL + ((W - padL - padR) * (k + 1)) / N;
    y = (v) => padT + ((H - padT - 8) * (hi - v)) / (hi - lo);
    const maxX = Math.min(8, Math.max(2.5, ...P.map((p) => p.x)));
    by = (v) => H + B - 4 - ((B - 14) * Math.min(v, maxX)) / maxX;
    svg.innerHTML = '';
    // grid
    const step = (() => { const raw = (hi - lo) / 4, p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw); })();
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
      const yy = y(v).toFixed(1), z = Math.abs(v) < step / 4;
      el('line', { x1: padL, x2: W - padR, y1: yy, y2: yy, class: z ? 'z' : 'g' });
      el('text', { x: padL - 6, y: +yy + 4, class: 'ax', 'text-anchor': 'end' }).textContent = D.pct ? `${v > 0 ? '+' : ''}${Math.round(v * 10) / 10}%` : money(v);
    }
    if (D.max && D.pct) {
      el('line', { x1: padL, x2: W - padR, y1: y(-D.max), y2: y(-D.max), class: 'lim' });
      el('text', { x: W - padR, y: y(-D.max) - 6, class: 'lim-t', 'text-anchor': 'end' }).textContent = `Max loss −${D.max}%`;
    }
    el('text', { x: padL - 6, y: H + 14, class: 'ax', 'text-anchor': 'end' }).textContent = 'Size';
    el('line', { x1: padL, x2: W - padR, y1: by(1), y2: by(1), class: 'u' });
    parts.turnLine = el('line', { x1: 0, x2: 0, y1: padT - 10, y2: H + B - 4, class: 'turn', opacity: 0 });
    parts.gap = el('path', { class: 'gap', d: '' });
    parts.fx = el('path', { class: 'fx', d: '' });
    parts.reA = el('path', { class: 're', d: '' });
    parts.reB = el('path', { class: 're bad', d: '' });
    parts.bars = el('g', { class: 'bars' });
    parts.ring = el('circle', { class: 'ring', r: 6, cx: -50, cy: -50 });
    parts.dot = el('circle', { class: 'dot', r: 5, cx: -50, cy: -50 });
    parts.ghost = el('circle', { class: 'ghost', r: 3.5, cx: -50, cy: -50 });
    const bw = Math.max(3, Math.min(16, ((W - padL - padR) / N) * 0.6));
    parts.bar = P.map((p, k) => {
      const r = el('rect', { x: x(k) - bw / 2, width: bw, y: by(p.x), height: Math.max(2, H + B - 4 - by(p.x)), rx: 2, class: 'b' + (p.b ? ' up' : '') + (p.ns ? ' ns' : '') }, parts.bars);
      r.style.transformOrigin = `${x(k)}px ${H + B - 4}px`;
      return r;
    });
  }

  // path up to trade k, plus a part u (0..1) of the way to trade k+1
  const pts = (key, k, u) => {
    const out = [[padL, y(0)]];
    for (let j = 0; j <= k; j++) out.push([x(j), y(P[j][key])]);
    if (u > 0 && k + 1 < N) { const a = out[out.length - 1], b = [x(k + 1), y(P[k + 1][key])]; out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]); }
    return out;
  };
  const d = (l) => 'M' + l.map((q) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' L');
  function paint(k, u) {
    const re = pts('re', k, u), fx = pts('fx', k, u);
    parts.fx.setAttribute('d', d(fx));
    if (turn > 0 && re.length > turn + 1) {
      parts.reA.setAttribute('d', d(re.slice(0, turn + 1)));
      parts.reB.setAttribute('d', d(re.slice(turn)));
      const a = fx.slice(turn), b = re.slice(turn).reverse();
      parts.gap.setAttribute('d', d(a.concat(b)) + ' Z');
      parts.turnLine.setAttribute('x1', (x(turn) + x(turn - 1)) / 2); parts.turnLine.setAttribute('x2', (x(turn) + x(turn - 1)) / 2); parts.turnLine.setAttribute('opacity', 1);
    } else { parts.reA.setAttribute('d', d(re)); parts.reB.setAttribute('d', ''); parts.gap.setAttribute('d', ''); parts.turnLine.setAttribute('opacity', 0); }
    const main = mode === 'fix' ? fx : re, last = main[main.length - 1];
    parts.dot.setAttribute('cx', last[0]); parts.dot.setAttribute('cy', last[1]);
    const g = (mode === 'fix' ? re : fx)[main.length - 1] || last;
    parts.ghost.setAttribute('cx', g[0]); parts.ghost.setAttribute('cy', g[1]);
    parts.bar.forEach((r, j) => r.classList.toggle('on', j <= k + (u > 0.3 ? 1 : 0)));
  }

  // ---------- meters, card, caption ----------
  let shown = { re: 0, fx: 0, lost: 0 };
  function meters(k, animate) {
    const p = k >= 0 ? P[k] : { re: 0, fx: 0 };
    // lost to size = what the rule-breaking losers cost beyond the same trade at the usual size, so far
    let lost = 0; for (let j = 0; j <= k; j++) if (P[j].b && P[j].n < 0) lost += Math.max(0, P[j].sn - P[j].n);
    const to = { re: p.re, fx: p.fx, lost }, from = { ...shown }, t0 = performance.now(), dur = animate ? 500 : 0;
    const tick = (now) => {
      const u = dur ? Math.min(1, (now - t0) / dur) : 1, e = 1 - (1 - u) ** 3;
      const v = (kk) => from[kk] + (to[kk] - from[kk]) * e;
      M.re.textContent = pc(v('re')); M.fx.textContent = pc(v('fx')); M.lost.textContent = money(v('lost'), false);
      M.re.className = v('re') < 0 ? 'neg' : 'pos'; M.fx.className = v('fx') < 0 ? 'neg' : 'pos';
      if (u < 1) requestAnimationFrame(tick); else shown = to;
    };
    requestAnimationFrame(tick);
    root.querySelector('.sp-m.lost').classList.toggle('hot', lost > 0);
  }
  function showCard(k) {
    const p = P[k], fix = mode === 'fix';
    const net = fix ? p.sn : p.n;
    card.className = 'sp-card' + (p.b && !fix ? ' bad' : '') + (fix ? ' fixm' : '');
    card.innerHTML = `<div class="sp-ct"><span>${p.t}</span><b>${p.s} ${p.l ?? ''}</b></div>
      <div class="sp-cn ${net < 0 ? 'neg' : 'pos'}">${money(net)}</div>
      ${fix ? (Math.abs(p.n - p.sn) > 1 ? `<div class="sp-cw">Real: <s>${money(p.n)}</s></div>` : '<div class="sp-cw">Same as real</div>')
        : `<div class="sp-cw">${p.ns ? 'No stop' : p.k ? `Risk ${p.k}%` : ''}${p.x >= 1.3 ? ` · <b>${p.x.toFixed(1)}× your size</b>` : ''}</div>
      ${p.b && p.w.length ? `<ul>${p.w.filter((w) => !/× your size|^No stop$/.test(w)).slice(0, 2).map((w) => `<li>${w}</li>`).join('')}</ul>` : ''}`}`;
    card.hidden = false;
    const phone = root.clientWidth < 600;
    if (!phone) {
      const px = x(k), py = y(fix ? p.fx : p.re), cw = card.offsetWidth || 220, ch = card.offsetHeight || 100;
      let left = px + 18, top = py - ch - 14;
      if (left + cw > W - 4) left = px - cw - 18;
      if (top < padT - 4) top = py + 18;
      if (top + ch > H) top = Math.max(padT - 4, H - ch);
      card.style.left = left + 'px'; card.style.top = top + 'px';
    }
    card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop');
  }
  function caption(c, cb) {
    const ch = D.ch[c];
    const line = mode === 'fix'
      ? (c === 0 ? 'Same trades. Your usual size. A stop on every trade.' : `Same ${ch.n} trades, at ${D.base ? D.base + '%' : 'your usual size'}: ${money(P.slice(ch.from, ch.to + 1).reduce((a, p) => a + p.sn, 0))} instead of ${money(ch.net)}.`)
      : ({
        'Going well': `${ch.R >= 0 ? '+' : ''}${ch.R}R in ${ch.n} trades. Small size, account steady.`,
        'The turn': `${ch.n} trades in ${ch.mins < 120 ? ch.mins + ' minutes' : Math.round(ch.mins / 60) + ' hours'}.${ch.ns ? ` ${ch.ns} with no stop.` : ''} Size up to ${ch.maxX}×.`,
        'Chasing it back': `Trying to win it back.${ch.maxRisk ? ` Risk up to ${ch.maxRisk}%.` : ` Size up to ${ch.maxX}×.`}`,
      }[ch.name] || `${ch.n} trades.${ch.maxRisk ? ` Biggest risk ${ch.maxRisk}%.` : ''} ${money(ch.net)}.`);
    cap.innerHTML = `<i>${c + 1}</i><div><b>${ch.name}</b><span>${ch.day}</span><p>${line}</p></div>`;
    cap.className = 'sp-cap on' + (ch.bad && mode !== 'fix' ? ' bad' : '');
    chBtns.forEach((b, j) => { b.classList.toggle('on', j === c); b.classList.toggle('done', j < c); });
    timer = setTimeout(() => { cap.classList.remove('on'); cb(); }, ch.bad && mode !== 'fix' ? 2300 : 1700);
  }

  // ---------- play ----------
  function stop() { clearTimeout(timer); cancelAnimationFrame(raf); playing = false; }
  function stepTo(k) {
    const p = P[k], bad = p.b && mode !== 'fix';
    const dur = bad ? 800 : mode === 'fix' && p.b ? 700 : N > 60 ? 120 : 230;
    const t0 = performance.now();
    if (bad || (mode === 'fix' && p.b)) showCard(k); else if (k % 3 === 0 || N < 25) showCard(k);
    const frame = (now) => {
      const u = Math.min(1, (now - t0) / dur);
      paint(k - 1, u < 1 ? 1 - (1 - u) ** 2 : 0);
      if (u < 1) { raf = requestAnimationFrame(frame); return; }
      paint(k, 0); i = k; meters(k, true);
      if (bad) {
        stage.classList.remove('hit'); void stage.offsetWidth; stage.classList.add('hit');
        parts.ring.setAttribute('cx', x(k)); parts.ring.setAttribute('cy', y(p.re));
        parts.ring.classList.remove('go'); void parts.ring.getBBox(); parts.ring.classList.add('go');
        parts.bar[k].classList.add('hit');
      }
      timer = setTimeout(next, bad ? 1000 : mode === 'fix' && p.b ? 500 : 60);
    };
    raf = requestAnimationFrame(frame);
  }
  function next() {
    if (!playing) return;
    const k = i + 1;
    if (k >= N) { finish(); return; }
    const c = chOf(k);
    if (D.ch[c] && D.ch[c].from === k) caption(c, () => stepTo(k)); else stepTo(k);
  }
  function play(m, from) {
    stop(); mode = m || 'real'; root.classList.toggle('fixmode', mode === 'fix');
    root.querySelector('.sp-m.lost small').textContent = mode === 'fix' ? 'Kept by the rule' : 'Lost to size';
    endBox.hidden = true; card.hidden = true; layout();
    i = (from || 0) - 1; shown = { re: 0, fx: 0, lost: 0 };
    if (i >= 0) { paint(i, 0); meters(i, false); } else { paint(-1, 0); meters(-1, false); }
    playing = true; next();
  }
  function finish() {
    playing = false; card.hidden = true;
    chBtns.forEach((b) => { b.classList.remove('on'); b.classList.add('done'); });
    const last = P[N - 1];
    endBox.innerHTML = mode === 'fix'
      ? `<b>With your rule: <span class="${last.fx < 0 ? 'neg' : 'pos'}">${pc(last.fx)}</span></b><p>Instead of ${pc(last.re)}. Same trades, same entries. Only the size and the stop changed.</p>
         <div><button type="button" class="sp-btn" data-sp="play">▶ Replay what happened</button></div>`
      : `<b>${D.turnR !== null && D.turnR > 0 ? `You were <span class="pos">+${D.turnR}R</span>. ` : ''}${P.some((p) => p.ns) ? 'Bigger size and no stops took it.' : 'Bigger size took it.'}</b>
         <p>${D.status === 'blown' ? 'The account blew' : 'The account ended'} at <span class="neg">${pc(last.re)}</span>. The same trades at your usual size, with a stop, end at <span class="${last.fx < 0 ? 'neg' : 'pos'}">${pc(last.fx)}</span>.</p>
         <div><button type="button" class="sp-btn rule" data-sp="fix">Replay with my rule ▶</button><a class="sp-btn" href="#sb">See the trades ↓</a></div>`;
    endBox.hidden = false;
  }

  let io = null;
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sp],[data-ch]');
    if (!b) return;
    if (io) io.disconnect();
    if (b.dataset.ch !== undefined) { play(mode, D.ch[+b.dataset.ch].from); return; }
    play(b.dataset.sp === 'fix' ? 'fix' : 'real', 0);
  });
  document.querySelectorAll('.st-fix [data-sp=fix]').forEach((b) => b.addEventListener('click', () => { root.scrollIntoView({ behavior: 'smooth', block: 'start' }); play('fix', 0); }));
  window.addEventListener('resize', () => { if (!playing) { layout(); if (i >= 0) paint(i, 0); } });

  // start when the replay is on screen; the breaker cards grow their bars when they come into view
  layout(); paint(-1, 0); meters(-1, false);
  io = new IntersectionObserver((es) => { if (es.some((x2) => x2.isIntersecting)) { io.disconnect(); play('real', 0); } }, { threshold: 0.35 });
  io.observe(root);
  const sb = document.querySelector('.sb');
  if (sb) { sb.id = 'sb'; const io2 = new IntersectionObserver((es) => { if (es.some((x2) => x2.isIntersecting)) { io2.disconnect(); sb.classList.add('in'); } }, { threshold: 0.2 }); io2.observe(sb); }
})();
