// HTML for the journal hero, the recap, the prop firm desk, and the Time and Habits tabs of Insights.
// Charts are inline SVG / HTML drawn on the server, colored from the site theme tokens.
const { esc } = require('./views');
const { hhmm, FIRMS } = require('./desk');

const f2 = (v) => Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sgn = (v) => (v < 0 ? '−' : '+');
const cls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const short = (v) => `${sgn(v)}${Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toFixed(1) + 'k' : Math.round(Math.abs(v))}`;
const rTxt = (v) => (v === null || v === undefined ? '' : `${sgn(v)}${Math.abs(v).toFixed(2)}R`);
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const dayName = (iso) => `${DOW[(new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7]} ${Number(iso.slice(8))} ${new Date(iso + 'T00:00:00Z').toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })}`;
const unit = (cur) => (cur && cur !== 'USD' ? `<small class="u">${esc(cur)}</small>` : '');
const dol = (cur) => (cur === 'USD' ? '$' : '');

// small trend line (or bars) that fills the empty half of a tile; vals in time order
function tileSpark(vals, { bars = false } = {}) {
  const v = vals.filter((x) => Number.isFinite(x));
  if (v.length < 2) return '';
  const W = 120, H = 44, mn = Math.min(...v, bars ? 0 : Infinity), mx = Math.max(...v, bars ? 0 : -Infinity), span = mx - mn || 1;
  const y = (x) => +(H - 3 - ((x - mn) / span) * (H - 8)).toFixed(1);
  if (bars) {
    const bw = W / v.length, z = y(0);
    return `<svg class="tl-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${v.map((x, i) => `<rect x="${(i * bw + bw * 0.18).toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" y="${Math.min(y(x), z)}" height="${Math.max(1, Math.abs(z - y(x))).toFixed(1)}" class="${x < 0 ? 'dn' : 'up'}"/>`).join('')}</svg>`;
  }
  const pts = v.map((x, i) => `${((i * W) / (v.length - 1)).toFixed(1)},${y(x)}`);
  return `<svg class="tl-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,${H} ${pts.join(' ')} ${W},${H}" class="ar"/><polyline points="${pts.join(' ')}" class="ln"/></svg>`;
}

// ---------- hero: the month's P&L, big, counting up on load ----------
function heroHtml(h, { cur, shareHref }) {
  const pf = h.pf === null ? '-' : h.pf === Infinity ? '∞' : h.pf.toFixed(2);
  const ratio = h.avgL ? (h.avgW / h.avgL).toFixed(2) : '-';
  const sp = h.spark || {};
  return `<section class="pl-hero" data-net="${h.n ? h.net : 0}" data-label="${esc(h.label)}">
    <span class="kicker">${esc(h.label)} · Net P&amp;L</span>
    <div class="pl-big ${cls(h.net)}"><span class="pl-num" data-count="${h.n ? h.net : 0}" data-pre="${dol(cur)}">${h.n ? sgn(h.net) + dol(cur) + f2(h.net) : dol(cur) + '0.00'}</span>${unit(cur)}</div>
    <p class="pl-sub">${h.pct !== null && h.n ? `<b class="${cls(h.pct)}">${h.pct >= 0 ? '↗' : '↘'} ${sgn(h.pct)}${Math.abs(h.pct).toFixed(2)}%</b> · ` : ''}${h.wins}W / ${h.losses}L · ${h.n} trade${h.n === 1 ? '' : 's'}${h.n && shareHref ? ` · <a href="${shareHref}">Share report ›</a>` : ''}</p>
  </section>
  <div class="pl-tiles">
    <div class="pl-tile"><span>Win rate</span><strong>${h.n ? Math.round(h.winRate * 100) + '%' : '-'}</strong><small>${h.days ? `${h.greenDays} of ${h.days} days green` : 'No trades yet'}</small>${tileSpark(sp.win || [])}</div>
    <div class="pl-tile"><span>Profit factor</span><strong>${pf}</strong><small>${h.avgR !== null ? `Avg ${rTxt(h.avgR)} a trade` : 'Needs a stop-loss for R'}</small>${tileSpark(sp.pf || [])}</div>
    <div class="pl-tile"><span>Avg win / avg loss</span><strong>${ratio}${ratio !== '-' ? '×' : ''}</strong><small>${h.n ? `Win ${dol(cur)}${f2(h.avgW)} · Loss ${dol(cur)}${f2(h.avgL)}` : '-'}</small>${tileSpark(sp.ratio || [])}</div>
    <div class="pl-tile"><span>Best day</span><strong class="${cls(h.bestDay)}">${h.bestDay === null ? '-' : sgn(h.bestDay) + dol(cur) + f2(h.bestDay)}</strong><small>${h.worstDay === null ? '-' : `Worst ${sgn(h.worstDay)}${dol(cur)}${f2(h.worstDay)}`}</small>${tileSpark(sp.days || [], { bars: true })}</div>
  </div>`;
}

// ---------- recap: this week, last session, recent trades ----------
function recapHtml(R, { money, mask, list }) {
  if (!R) return '';
  const W = R.week, S = R.session;
  const mx = Math.max(1, ...W.days.map((d) => Math.abs(d.net)));
  const days = W.days.filter((d, i) => i < 5 || d.n);
  // week equity: running total trade by trade; session: each trade's result in order
  const curve = (vals, cls2) => {
    if (vals.length < 2) return '<p class="muted small rc-none">Not enough trades for a line yet.</p>';
    const pts = [0, ...vals], mn = Math.min(...pts), mxv = Math.max(...pts), span = mxv - mn || 1, Wd = 200, H = 90;
    const xy = pts.map((v, i) => [+((i * Wd) / (pts.length - 1)).toFixed(1), +(H - 4 - ((v - mn) / span) * (H - 10)).toFixed(1)]);
    const z = +(H - 4 - ((0 - mn) / span) * (H - 10)).toFixed(1);
    return `<svg class="rc-curve ${cls2}" viewBox="0 0 ${Wd} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${Wd}" y1="${z}" y2="${z}" class="z"/>
      <polygon points="0,${H} ${xy.map((p) => p.join(',')).join(' ')} ${Wd},${H}" class="ar"/><polyline points="${xy.map((p) => p.join(',')).join(' ')}" class="ln"/></svg>`;
  };
  let run = 0; const wk = W.list.map((t) => (run += t.net));
  const seq = S.list.map((t) => t.net);
  // last session, trade by trade: one rounded bar per trade (up = win, down = loss) with the running total as a soft line over them
  const dots = () => {
    if (!seq.length) return '';
    const Wd = 200, H = 70, n = seq.length, step = Wd / n, bw = Math.max(0.6, Math.min(7, step * 0.46));
    let r = 0; const run = seq.map((v) => (r += v));
    const lo = Math.min(0, ...seq, ...run), hi = Math.max(0, ...seq, ...run), sp = hi - lo || 1;
    const yy = (v) => +(H - 5 - ((v - lo) / sp) * (H - 12)).toFixed(1), z = yy(0);
    const xs = seq.map((v, i) => +(step * i + step / 2).toFixed(2));
    const line = `0,${z} ` + xs.map((x, i) => `${x},${yy(run[i])}`).join(' ');
    const end = run[n - 1] >= 0 ? 'up' : 'dn';
    return `<svg class="rc-seq rc-seq2 ${end}" viewBox="0 0 ${Wd} ${H}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="rcsg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" class="g0"/><stop offset="1" class="g1"/></linearGradient></defs>
      <line x1="0" x2="${Wd}" y1="${z}" y2="${z}" class="z"/>
      ${seq.map((v, i) => { const y = yy(v); return `<rect x="${(xs[i] - bw / 2).toFixed(2)}" width="${bw.toFixed(2)}" y="${Math.min(y, z)}" height="${Math.max(1, Math.abs(z - y)).toFixed(1)}" rx="${Math.min(2, bw / 2).toFixed(1)}" class="${v >= 0 ? 'up' : 'dn'}"/>`; }).join('')}
      <polygon points="${line} ${xs[n - 1]},${z}" class="ar"/>
      <polyline points="${line}" class="ln"/></svg>`;
  };
  return `<div class="recap">
    <div class="rc-left">
    <section class="card rc-week"><div class="row between"><span class="kicker">This week</span><span class="muted small">${dayName(W.from).slice(4)} – ${dayName(W.to).slice(4)}</span></div>
      <div class="rc-split">
        <div class="rc-main">
          <strong class="rc-big ${cls(W.net)}">${W.n ? money(W.net) : '-'}</strong>
          <dl class="rc-kv"><div><dt>Trades</dt><dd>${W.n}</dd></div><div><dt>Win rate</dt><dd>${W.n ? W.win + '%' : '-'}</dd></div><div><dt>W / L</dt><dd>${W.wins} / ${W.losses}</dd></div></dl>
          <div class="rc-bars">${days.map((d) => `<div title="${dayName(d.d)}: ${d.n} trades"><i class="${d.net >= 0 ? 'up' : 'down'}" style="height:${d.n ? Math.max(4, Math.round((Math.abs(d.net) / mx) * 56)) : 2}px"></i><span>${DOW[(new Date(d.d + 'T00:00:00Z').getUTCDay() + 6) % 7].slice(0, 1)}</span></div>`).join('')}</div>
        </div>
        <div class="rc-side"><span class="muted small">Week equity</span>${curve(wk, W.net >= 0 ? 'up' : 'dn')}</div>
      </div>
    </section>
    <section class="card rc-session"><div class="row between"><span class="kicker">Last session</span><span class="muted small">${dayName(S.d)}</span></div>
      <div class="rc-split">
        <div class="rc-main">
          <strong class="rc-big ${cls(S.net)}">${money(S.net)}</strong>
          <dl class="rc-kv"><div><dt>Trades</dt><dd>${S.n}</dd></div><div><dt>W / L</dt><dd>${S.wins} / ${S.losses}</dd></div><div><dt>Avg R</dt><dd>${S.avgR === null ? '-' : rTxt(S.avgR)}</dd></div></dl>
          <p class="small rc-line">Best <a href="/journal/${S.best.id}">${esc(S.best.symbol)} ${esc(S.best.side)}</a> <b class="${cls(S.best.net)}">${money(S.best.net)}</b>${S.n > 1 ? ` · Worst <a href="/journal/${S.worst.id}">${esc(S.worst.symbol)}</a> <b class="${cls(S.worst.net)}">${money(S.worst.net)}</b>` : ''}</p>
        </div>
        <div class="rc-side"><span class="muted small">Trade by trade</span>${dots()}</div>
      </div>
    </section>
    </div>
    <section class="card rc-recent"><div class="row between"><span class="kicker">Recent trades</span><a class="small" href="#cal">Calendar ›</a></div>
      ${list ? `<div class="tl-list">${list}</div>` : `<ul>${R.recent.map((t) => `<li><a href="/journal/${t.id}"><span class="rc-sym"><i class="${t.side === 'SELL' ? 'down' : 'up'}">${t.side === 'SELL' ? '↘' : '↗'}</i><b>${esc(t.symbol)}</b><small>${t.setup ? esc(t.setup) : mask(t)}${t.r !== null ? ` · ${rTxt(t.r)}` : ''}</small></span>
        <span class="rc-val"><b class="${cls(t.net)}">${money(t.net)}</b><small>${esc(t.close_time.slice(5, 10).replace('-', '/'))} ${esc(t.close_time.slice(11, 16))}</small></span></a></li>`).join('')}</ul>`}
    </section>
  </div>`;
}

// ---------- prop firm desk ----------
const statusTag = (s) => ({ active: '<span class="tag">Active</span>', passed: '<span class="tag ok">Target hit</span>',
  consistency: '<span class="tag warn">Target hit · consistency rule</span>', breached: '<span class="tag bad">Max loss breached</span>' }[s] || '');
function meter(label, frac, txt, col) {
  const w = Math.round(Math.max(0, Math.min(1, frac)) * 100);
  return `<div class="dk-m"><div class="row between"><span>${label}</span><span class="mono small">${txt}</span></div><span class="t"><i style="width:${w}%;background:${col}"></i></span></div>`;
}
const room = (used) => (used >= 0.9 ? 'var(--danger)' : used >= 0.7 ? 'var(--warn)' : 'var(--ok)');
function deskCard(D, { title, money, href }) {
  const abs$ = (v) => money(v).replace(/^[+−]/, '');
  if (!D) return `<div class="dk-card empty"><div class="row between"><b>${title}</b></div><p class="muted small">No prop firm rules yet. <a href="${href}">Set them ›</a></p></div>`;
  if (D.error) return `<div class="dk-card empty"><div class="row between"><b>${title}</b></div><p class="muted small">${esc(D.error)} <a href="${href}">Open ›</a></p></div>`;
  const m = [];
  if (D.daily) { const u = D.daily.used / D.daily.allow; m.push(meter(`Room left today <small class="muted">(${D.daily.pct}% daily)</small>`, 1 - u, `${money(D.daily.left).replace('+', '')} of ${abs$(D.daily.allow)}`, room(u))); }
  if (D.max) { const u = 1 - D.max.left / D.max.allow; m.push(meter(`Room to max loss <small class="muted">(${D.max.pct}%)</small>`, 1 - u, `${money(D.max.left).replace('+', '')} left · floor ${abs$(D.max.floor)}`, room(u))); }
  if (D.target) m.push(meter(`Profit target <small class="muted">(${D.target.pct}%)</small>`, D.target.done, D.target.done >= 1 ? 'Reached' : `${Math.round(D.target.done * 100)}% · ${abs$(D.target.left)} to go`, 'var(--accent)'));
  if (D.consistency) m.push(meter(`Best day share <small class="muted">(max ${D.consistency.pct}%)</small>`, D.consistency.share / D.consistency.pct, `${Math.round(D.consistency.share)}%`, D.consistency.ok ? 'var(--ok)' : 'var(--danger)'));
  return `<div class="dk-card ${D.status}"><div class="row between"><b>${title}</b>${statusTag(D.status)}</div>
    <div class="dk-top"><strong class="${cls(D.gain)}">${money(D.gain)}</strong><span class="muted small">${D.gainPct >= 0 ? '+' : '−'}${Math.abs(D.gainPct).toFixed(2)}% · ${D.days} trading day${D.days === 1 ? '' : 's'}${D.firm ? ' · ' + esc(D.firm) : ''}</span></div>
    ${m.join('')}${href ? `<a class="small dk-link" href="${href}">Rules and details ›</a>` : ''}</div>`;
}
function deskForm(acct, L) {
  const v = (x) => (x ? String(x) : '');
  return `<form method="post" action="/journal/insights/limits" class="prop-form dk-form">
    <input type="hidden" name="account" value="${esc(acct)}">
    <label>Firm preset<select name="firm" class="firm-pick">${['', ...Object.keys(FIRMS)].map((k) => `<option value="${k}"${(L.firm || '') === k ? ' selected' : ''}
      ${k ? `data-daily="${FIRMS[k].daily}" data-max="${FIRMS[k].max}" data-target="${FIRMS[k].target}"` : ''}>${k ? esc(FIRMS[k].name) : 'Custom (type your own)'}</option>`).join('')}</select></label>
    <label>Daily loss limit %<input name="daily" inputmode="decimal" value="${v(L.daily)}" placeholder="e.g. 5"></label>
    <label>Max loss %<input name="max" inputmode="decimal" value="${v(L.max)}" placeholder="e.g. 10"></label>
    <label>Profit target %<input name="target" inputmode="decimal" value="${v(L.target)}" placeholder="e.g. 8"></label>
    <label>Consistency: best day max %<input name="consistency" inputmode="decimal" value="${v(L.consistency)}" placeholder="optional, e.g. 40"></label>
    <label>Start balance<input name="start" inputmode="decimal" value="${v(L.start)}" placeholder="from the first trade"></label>
    <div><button class="small">Save rules</button></div>
    <p class="small muted">Presets are the usual 2-step rules. Firms change them, so check your firm's dashboard.</p>
  </form>
  <script>document.querySelectorAll('.firm-pick').forEach(function(s){s.addEventListener('change',function(){var o=s.selectedOptions[0];if(!o.dataset.daily)return;var f=s.form;f.daily.value=o.dataset.daily;f.max.value=o.dataset.max;f.target.value=o.dataset.target;});});</script>`;
}

// ---------- time ----------
function sessionClock(T, shift) {
  // "heat ring": 48 half-hour tiles round the day, brighter teal = more profit, red = loss; sessions on the rim;
  // the centre shows the session you are in now and how it usually goes (filled by public/clock.js)
  const C = 200, RR = 124, RW = 40, mx = Math.max(1, ...T.halves.map((h) => Math.abs(h.net)));
  const ang = (min) => (min / 1440) * Math.PI * 2 - Math.PI / 2;
  const P = (min, r) => [+(C + Math.cos(ang(min)) * r).toFixed(1), +(C + Math.sin(ang(min)) * r).toFixed(1)];
  const arc = (a, b, r) => { const [x1, y1] = P(a, r), [x2, y2] = P(b, r); return `M${x1} ${y1} A${r} ${r} 0 ${b - a > 720 ? 1 : 0} 1 ${x2} ${y2}`; };
  const sessOf = (min) => (T.sessions.find((x) => (x.from < x.to ? min >= x.from && min < x.to : min >= x.from || min < x.to)) || {}).key;
  const RIM = RR + RW / 2 + 14, best = T.ranked[0] ? T.ranked[0].key : '';
  let s = `<defs>
    <radialGradient id="ckbg"><stop offset="0" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="ckhot" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb35c"/><stop offset="1" stop-color="#ff5a1f"/></linearGradient>
    <filter id="ckglow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="ckglow2" filterUnits="userSpaceOnUse" x="-20" y="-20" width="440" height="440"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    <circle cx="${C}" cy="${C}" r="${RR - RW / 2 - 4}" fill="url(#ckbg)"/>`;
  // the 48 tiles
  T.halves.forEach((h) => {
    const k = Math.abs(h.net) / mx, col = !h.n ? 'rgba(255,255,255,.045)'
      : h.net >= 0 ? `rgba(var(--ok-rgb),${(0.2 + 0.8 * k).toFixed(2)})` : `rgba(var(--danger-rgb),${(0.28 + 0.72 * k).toFixed(2)})`;
    s += `<path data-s="${sessOf(h.from)}" class="ck-t" data-m="${h.from}" d="${arc(h.from + 1.6, h.from + 28.4, RR)}" style="stroke:${col}" stroke-width="${RW}" fill="none"${h.n && k > 0.6 && h.net > 0 ? ' filter="url(#ckglow2)"' : ''}><title>${hhmm(h.from)}–${hhmm(h.from + 30)} · ${h.n} trades</title></path>`;
  });
  // fine ticks just outside the ring, hour labels inside
  for (let i = 0; i < 24; i++) { const big = i % 6 === 0, [x1, y1] = P(i * 60, RR + RW / 2 + 3), [x2, y2] = P(i * 60, RR + RW / 2 + (big ? 9 : 6));
    s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(255,255,255,${big ? 0.45 : 0.16})" stroke-width="1"/>`; }
  [0, 6, 12, 18].forEach((h) => { const [x, y] = P(h * 60, RR - RW / 2 - 13); s += `<text x="${x}" y="${y + 4}" text-anchor="middle" class="ck-h">${String(h).padStart(2, '0')}</text>`; });
  // the sessions on the rim, names written along the arc
  T.sessions.filter((x) => x.key !== 'off').forEach((x) => {
    const a = x.from, b = x.to < x.from ? x.to + 1440 : x.to, large = b - a > 720 ? 1 : 0, on = x.key === best;
    const [t1x, t1y] = P(a, RIM + 16), [t2x, t2y] = P(b, RIM + 16), bottom = ((a + b) / 2) % 1440 > 360 && ((a + b) / 2) % 1440 < 1080;
    s += `<path data-s="${x.key}" d="${arc(a + 8, b - 8, RIM)}" fill="none" stroke="${on ? 'url(#ckhot)' : 'rgba(255,255,255,.28)'}" stroke-width="${on ? 4 : 2}" stroke-linecap="round"${on ? ' filter="url(#ckglow)"' : ''}/>`;
    s += `<path id="ckt-${x.key}" d="${bottom ? `M${t2x} ${t2y} A${RIM + 16} ${RIM + 16} 0 ${large} 0 ${t1x} ${t1y}` : `M${t1x} ${t1y} A${RIM + 16} ${RIM + 16} 0 ${large} 1 ${t2x} ${t2y}`}" fill="none"/>
      <text data-s="${x.key}" class="ck-s${on ? ' on' : ''}" dy="${bottom ? 9 : 0}"><textPath href="#ckt-${x.key}" startOffset="50%" text-anchor="middle">${esc(x.name.toUpperCase())}</textPath></text>`;
  });
  // live "now" tick across the ring + centre read-out
  s += `<g class="ck-hand" data-shift="${shift}"><line x1="${C}" y1="${C - RR + RW / 2 + 4}" x2="${C}" y2="${C - RIM - 4}" stroke="#fff" stroke-width="2.5" stroke-linecap="round" filter="url(#ckglow2)"/>
      <circle cx="${C}" cy="${C - RIM - 4}" r="3.5" fill="#fff"/></g>
    <text x="${C}" y="${C - 30}" text-anchor="middle" class="ck-c3" id="ck-sess"></text>
    <text x="${C}" y="${C + 8}" text-anchor="middle" class="ck-c2" id="ck-net"></text>
    <text x="${C}" y="${C + 28}" text-anchor="middle" class="ck-c1" id="ck-sub"></text>
    <text x="${C}" y="${C + 48}" text-anchor="middle" class="ck-c1 ck-now" id="ck-time">--:--</text>`;
  const stats = T.sessions.map((x) => { const r = T.ranked.find((y) => y.key === x.key);
    return { k: x.key, n: x.name, f: x.from, t: x.to, net: r ? short(r.net) : '', pos: r ? r.net >= 0 : true, sub: r ? `${r.win}% win · ${r.n} trades` : 'No trades yet' }; });
  return `<svg class="ck" viewBox="-14 -14 ${C * 2 + 28} ${C * 2 + 28}" role="img" aria-label="Profit by half hour of the day" data-sessions='${esc(JSON.stringify(stats))}'>${s}</svg>`;
}
function spark(pts) {
  if (pts.length < 2) return '';
  const W = 140, H = 34, lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), sp = hi - lo || 1;
  const pt = (v, i) => `${((i / (pts.length - 1)) * W).toFixed(1)} ${(H - ((v - lo) / sp) * H).toFixed(1)}`;
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${pt(v, i)}`).join(' '), col = pts.at(-1) >= 0 ? 'var(--ok)' : 'var(--danger)';
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><path d="${d} L${W} ${H} L0 ${H} Z" fill="${col}" fill-opacity=".1"/><path d="${d}" fill="none" style="stroke:${col}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}
function timeHtml(T, { money, offsetForm, tzName, shift = 0, data = '', candle = null, nyOff = 7 }) {
  if (!T.ranked.length) return '<section class="card"><p class="muted">No trades in this period.</p></section>';
  const mx = Math.max(1, ...T.rows.flatMap((r) => r.cells.map((c) => Math.abs(c.net))));
  const rows = T.rows.filter((r, i) => i < 5 || r.n);
  const heat = `<div class="hw" style="--cols:24">
    <span></span>${Array.from({ length: 24 }, (_, h) => `<span class="hw-h">${h % 3 ? '' : String(h).padStart(2, '0')}</span>`).join('')}<span class="hw-h">Total</span>
    ${rows.map((r) => `<span class="hw-d">${DOW[r.dow]}</span>${r.cells.map((c, h) => `<i data-d="${r.dow}" data-h="${h}"${c.n ? ' tabindex="0" role="button"' : ''} title="${DOW[r.dow]} ${String(h).padStart(2, '0')}:00 · ${c.n} trades${c.n ? ' · ' + money(c.net) : ''}" style="${c.n ? `background:${c.net >= 0 ? 'rgba(var(--ok-rgb),' : 'rgba(var(--danger-rgb),'}${(0.18 + 0.72 * Math.min(1, Math.abs(c.net) / mx)).toFixed(2)})` : ''}"></i>`).join('')}<b class="${cls(r.total)}">${r.n ? short(r.total) : '-'}</b>`).join('')}
  </div>`;
  const top = T.ranked[0];
  return `<div class="tm-top">
    <section class="card tm-clock"><h2>Session clock</h2><p class="muted small">Every half hour of the day, ${esc(tzName)}. Brighter teal made more money, red lost it. The sessions sit on the rim, and the white tick is now. Hover a session to light it up, tap it to see its trades.</p>
      <div class="ck-wrap">${sessionClock(T, shift)}
        <div class="ck-side">${T.sessions.filter((x) => x.key !== 'off').map((x) => { const r = T.ranked.find((y) => y.key === x.key);
          return `<div class="ck-l${top.key === x.key ? ' on' : ''}" data-s="${x.key}" tabindex="0"><i></i><span>${esc(x.name)}<small class="muted">${hhmm(x.from)}–${hhmm(x.to)}</small></span><b class="${r ? cls(r.net) : ''}">${r ? short(r.net) : '-'}</b></div>`; }).join('')}
          <hr>${T.best ? `<p class="small"><span class="muted">Best half hour</span><br><b>${hhmm(T.best.from)}–${hhmm(T.best.from + 30)}</b> <b class="${cls(T.best.net)}">${money(T.best.net)}</b> <span class="muted">· ${T.best.n} trades</span></p>` : ''}
          ${T.worst && T.worst !== T.best && T.worst.net < 0 ? `<p class="small"><span class="muted">Worst half hour</span><br><b>${hhmm(T.worst.from)}–${hhmm(T.worst.from + 30)}</b> <b class="neg">${money(T.worst.net)}</b> <span class="muted">· ${T.worst.n} trades</span></p>` : ''}</div></div>
    </section>
    <section class="card tm-rank"><h2>Sessions, ranked</h2><p class="muted small">${esc(top.name)} made the most. Scroll, tap or use the arrows to turn the dial. Tap the big one to see its trades.</p>
      <div class="dial" tabindex="0" aria-label="Sessions ranked by profit">
        <svg class="dial-arc" viewBox="0 0 60 400" preserveAspectRatio="none" aria-hidden="true"><path d="M48 0 Q-8 200 48 400" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="1.5"/></svg>
        <ol class="rank">${T.ranked.map((x, i) => `<li data-i="${i}" data-s="${x.key}" class="${i ? '' : 'first'}"><span class="rk-n">${String(i + 1).padStart(2, '0')}</span>
          <div class="rk-b"><b class="rk-name">${esc(x.name)}</b><span class="rk-net ${cls(x.net)}">${money(x.net)}</span>
            <small class="rk-more">${x.win}% win · ${x.n} trades${x.avgR !== null ? ` · ${rTxt(x.avgR)} avg` : ''}<br>${x.range}</small></div><span class="rk-spark">${spark(x.spark)}</span></li>`).join('')}</ol>
        <span class="dial-btns"><button type="button" class="small secondary" data-d="-1" aria-label="Previous">▲</button><button type="button" class="small secondary" data-d="1" aria-label="Next">▼</button></span>
      </div>
    </section></div>
  ${candle ? candleClockHtml(candle, { money, nyOff }) : ''}
  <section class="card"><div class="row between"><h2>Hour by weekday</h2>${offsetForm}</div>
    <p class="muted small">Open time of each trade, ${esc(tzName)}. Brighter = more money made (green) or lost (red). Tap a square to see those trades.</p>${heat}</section>
  ${data ? `<script id="drill-data" type="application/json">${data}</script><script src="/drill.js"></script>` : ''}
  <script src="/clock.js"></script>`;
}

// ---------- candle clock ----------
// same heat-ring look as the session clock, zoomed into one candle: a tile per minute (1H) or per 5 minutes (4H),
// the open at the top, the parts of the candle on the rim, the worst part glowing orange. public/candleclock.js runs the hand.
function candleWheel(D, money) {
  const C = 200, RR = 124, RW = 40, tf = D.tf, mx = Math.max(1, ...D.cells.map((h) => Math.abs(h.net)));
  const ang = (m) => (m / tf) * Math.PI * 2 - Math.PI / 2;
  const P = (m, r) => [+(C + Math.cos(ang(m)) * r).toFixed(1), +(C + Math.sin(ang(m)) * r).toFixed(1)];
  const arc = (a, b, r) => { const [x1, y1] = P(a, r), [x2, y2] = P(b, r); return `M${x1} ${y1} A${r} ${r} 0 ${b - a > tf / 2 ? 1 : 0} 1 ${x2} ${y2}`; };
  const partOf = (m) => D.parts.find((p) => m >= p.from && m < p.to).key;
  const RIM = RR + RW / 2 + 14, id = `cc${tf}`, pad = D.step * 0.12;
  const mm = (m) => (tf === 60 ? `:${String(m % 60).padStart(2, '0')}` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`);
  let s = `<defs>
    <radialGradient id="${id}bg"><stop offset="0" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <linearGradient id="${id}hot" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb35c"/><stop offset="1" stop-color="#ff5a1f"/></linearGradient>
    <filter id="${id}g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <filter id="${id}g2" filterUnits="userSpaceOnUse" x="-20" y="-20" width="440" height="440"><feGaussianBlur stdDeviation="4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    <circle cx="${C}" cy="${C}" r="${RR - RW / 2 - 4}" fill="url(#${id}bg)"/>`;
  D.cells.forEach((h) => {
    const k = Math.abs(h.net) / mx, col = !h.n ? 'rgba(255,255,255,.045)'
      : h.net >= 0 ? `rgba(var(--ok-rgb),${(0.2 + 0.8 * k).toFixed(2)})` : `rgba(var(--danger-rgb),${(0.28 + 0.72 * k).toFixed(2)})`;
    s += `<path class="ck-t" data-z="${partOf(h.from)}" d="${arc(h.from + pad, h.from + D.step - pad, RR)}" style="stroke:${col}" stroke-width="${RW}" fill="none"${h.n && k > 0.6 && h.net > 0 ? ` filter="url(#${id}g2)"` : ''}><title>${mm(h.from)}${D.step > 1 ? '–' + mm(h.from + D.step) : ''} · ${h.n} trade${h.n === 1 ? '' : 's'}${h.n ? ' · ' + money(h.net) : ''}</title></path>`;
  });
  for (let i = 0; i < 60; i++) { const m = (i * tf) / 60, big = i % 15 === 0, [x1, y1] = P(m, RR + RW / 2 + 3), [x2, y2] = P(m, RR + RW / 2 + (big ? 9 : i % 5 ? 5 : 7));
    s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(255,255,255,${big ? 0.45 : 0.16})" stroke-width="1"/>`; }
  (tf === 60 ? [[15, ':15'], [30, ':30'], [45, ':45']] : [[60, '1h'], [120, '2h'], [180, '3h']]).forEach(([m, l]) => { const [x, y] = P(m, RR - RW / 2 - 13); s += `<text x="${x}" y="${y + 4}" text-anchor="middle" class="ck-h">${l}</text>`; });
  s += `<text x="${C}" y="${C - RR + RW / 2 + 17}" text-anchor="middle" class="ck-h cc-open">OPEN</text>
    <line x1="${C}" y1="${C - RR - RW / 2 - 2}" x2="${C}" y2="${C - RR + RW / 2 + 2}" stroke="#ff5a1f" stroke-width="1.5" stroke-dasharray="3 3" filter="url(#${id}g)"/>`;
  D.parts.forEach((p) => {
    const on = p.key === D.worst, a = p.from, b = p.to, mid = (a + b) / 2 / tf, bottom = mid > 0.25 && mid < 0.75, large = b - a > tf / 2 ? 1 : 0;
    const [t1x, t1y] = P(a, RIM + 16), [t2x, t2y] = P(b, RIM + 16), short = (b - a) / tf < 0.1;
    s += `<path data-z="${p.key}" d="${arc(a + tf * 0.006, b - tf * 0.006, RIM)}" fill="none" stroke="${on ? `url(#${id}hot)` : 'rgba(255,255,255,.28)'}" stroke-width="${on ? 4 : 2}" stroke-linecap="round"${on ? ` filter="url(#${id}g)"` : ''}/>`;
    s += `<path id="${id}t-${p.key}" d="${bottom ? `M${t2x} ${t2y} A${RIM + 16} ${RIM + 16} 0 ${large} 0 ${t1x} ${t1y}` : `M${t1x} ${t1y} A${RIM + 16} ${RIM + 16} 0 ${large} 1 ${t2x} ${t2y}`}" fill="none"/>
      <text data-z="${p.key}" class="ck-s${on ? ' on' : ''}" dy="${bottom ? 9 : 0}"><textPath href="#${id}t-${p.key}" startOffset="50%" text-anchor="middle">${short ? (p.key === 'pre' ? '−10' : '+10') : esc(p.name.toUpperCase())}</textPath></text>`;
  });
  s += `<g class="ck-hand"><line x1="${C}" y1="${C - RR + RW / 2 + 4}" x2="${C}" y2="${C - RIM - 4}" stroke="#fff" stroke-width="2.5" stroke-linecap="round" filter="url(#${id}g2)"/>
      <circle cx="${C}" cy="${C - RIM - 4}" r="3.5" fill="#fff"/></g>
    <text x="${C}" y="${C - 30}" text-anchor="middle" class="ck-c3" data-c="z"></text>
    <text x="${C}" y="${C + 8}" text-anchor="middle" class="ck-c2" data-c="net"></text>
    <text x="${C}" y="${C + 28}" text-anchor="middle" class="ck-c1" data-c="sub"></text>
    <text x="${C}" y="${C + 48}" text-anchor="middle" class="ck-c1 ck-now" data-c="now"></text>`;
  const parts = D.parts.map((p) => ({ k: p.key, n: p.name, f: p.from, t: p.to, net: p.n ? short(p.net) : '-', pos: p.net >= 0,
    sub: p.n ? `${p.win}% win · ${p.n} trade${p.n === 1 ? '' : 's'}${p.avgR !== null ? ' · ' + rTxt(p.avgR) : ''}` : 'No trades yet' }));
  return `<svg class="ck cc" data-tf="${tf}" viewBox="-14 -14 ${C * 2 + 28} ${C * 2 + 28}" role="img" aria-label="Profit by minute of the ${tf === 60 ? '1 hour' : '4 hour'} candle" data-parts='${esc(JSON.stringify(parts))}'${tf === 60 ? '' : ' hidden'}>${s}</svg>`;
}
function candleClockHtml(CS, { money, nyOff }) {
  const side = (D) => {
    const mm = (m) => (D.tf === 60 ? `:${String(m % 60).padStart(2, '0')}` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`);
    const w = D.parts.find((p) => p.key === D.worst), b = D.parts.find((p) => p.key === D.best);
    return `<div class="ck-side cc-side" data-tf="${D.tf}"${D.tf === 60 ? '' : ' hidden'}>${D.parts.map((p) => `<div class="ck-l${p.key === D.worst ? ' on' : ''}" data-z="${p.key}" tabindex="0"><i></i><span>${esc(p.name)}<small class="muted">${mm(p.from)}–${mm(p.to)} · ${p.n} trade${p.n === 1 ? '' : 's'}</small></span><b class="${cls(p.net)}">${p.n ? short(p.net) : '-'}</b></div>`).join('')}
      ${w || b ? `<hr><p class="small">${w ? `<span class="muted">Costs you most</span><br><b class="cc-hot">${esc(w.name)}</b> <b class="neg">${money(w.net)}</b> <span class="muted">· ${w.n} trades${w.avgR !== null ? ' · ' + rTxt(w.avgR) + ' avg' : ''}</span>` : ''}</p>
      ${b ? `<p class="small"><span class="muted">Works best</span><br><b>${esc(b.name)}</b> <b class="pos">${money(b.net)}</b> <span class="muted">· ${b.n} trades${b.avgR !== null ? ' · ' + rTxt(b.avgR) + ' avg' : ''}</span></p>` : ''}` : ''}</div>`;
  };
  return `<section class="card tm-clock cc-card" data-off="${Number(nyOff) || 0}"><div class="row between"><h2>Candle clock</h2>
      <div class="tz-pick cc-tf"><a href="#" data-tf="60" class="on">1H candle</a><a href="#" data-tf="240">4H candle</a></div></div>
    <p class="muted small">Where inside the candle you opened your trades, MT5 time. The new candle opens at the top. Brighter teal made more money, red lost it. The parts of the candle sit on the rim, the one that costs you most glows orange, and the white tick is now. Hover a part to light it up.</p>
    <div class="ck-wrap">${candleWheel(CS[60], money)}${candleWheel(CS[240], money)}${side(CS[60])}${side(CS[240])}</div>
  </section>
  <script src="/candleclock.js"></script>`;
}

// ---------- habits ----------
function hbars(list, { money, sub }) {
  const mx = Math.max(1, ...list.map((x) => Math.abs(x.net ?? x.avg)));
  return `<div class="hb">${list.map((x) => { const v = x.net ?? x.avg, w = Math.round((Math.abs(v) / mx) * 100);
    return `<div class="hb-r"><span class="hb-l">${esc(x.label)}<small class="muted">${sub(x)}</small></span>
      <span class="hb-t"><i class="${v >= 0 ? 'up' : 'down'}" style="width:${(x.n ?? x.days) ? Math.max(2, w) : 0}%"></i></span><b class="mono ${cls(v)}">${(x.n ?? x.days) ? money(v) : '-'}</b></div>`; }).join('')}</div>`;
}
function habitsHtml(H, { money }) {
  const tr = (x) => `${x.n} trade${x.n === 1 ? '' : 's'}${x.n ? ` · ${x.win}% win` : ''}`;
  const cards = [];
  const n = H.nth.filter((x) => x.n), best = n.length ? n.reduce((a, b) => (b.net > a.net ? b : a)) : null, late = H.nth.slice(1).filter((x) => x.n && x.net < 0);
  cards.push(['Trade number of the day', hbars(H.nth, { money, sub: tr }),
    best ? `Your <b>${best.label}</b> trade of the day makes the most.${late.length ? ` The ${late.map((x) => x.label).join(', ')} trade${late.length > 1 ? 's' : ''} lose${late.length > 1 ? '' : 's'} money: try a daily trade limit.` : ''}` : '']);
  const aw = H.after[0], al = H.after[1], q = H.after[2];
  cards.push(['After a win, after a loss', hbars(H.after, { money, sub: tr }),
    al.n && aw.n ? (al.win < aw.win - 5 ? `After a loss you win <b>${al.win}%</b> of the next trades, against <b>${aw.win}%</b> after a win. Take a pause after a loss.` : `Your next trade holds up after a loss (${al.win}% win). Good control.`) + (q.n && q.net < 0 ? ` Trades within 15 minutes of a loss cost <b>${money(q.net)}</b>.` : '') : '']);
  const hw = H.holdWin, hl = H.holdLoss, fm = (m) => (m === null ? '-' : m >= 120 ? `${(m / 60).toFixed(1)} h` : `${Math.round(m)} min`);
  cards.push(['How long you hold', hbars(H.hold, { money, sub: tr }),
    hw !== null && hl !== null ? `Winners are held <b>${fm(hw)}</b>, losers <b>${fm(hl)}</b> (middle trade).${hl > hw * 1.3 ? ' You give losers more time than winners: cut them at the stop.' : ''}` : '']);
  const dc = H.dayCount.filter((x) => x.days), bestDc = dc.length ? dc.reduce((a, b) => (b.avg > a.avg ? b : a)) : null;
  cards.push(['Trades in a day', hbars(H.dayCount, { money, sub: (x) => `${x.days} day${x.days === 1 ? '' : 's'}${x.days ? ` · ${x.green}% green` : ''}` }),
    bestDc ? `Days with <b>${bestDc.label}</b> are your best on average. Each bar is the average day.` : '']);
  const [b, s] = H.side;
  cards.push(['Buys vs sells', hbars(H.side, { money, sub: tr }),
    b.n && s.n ? `${b.net >= s.net ? 'Buys' : 'Sells'} make more for you${Math.min(b.net, s.net) < 0 ? `; ${b.net < s.net ? 'buys' : 'sells'} lose money` : ''}.` : '']);
  const [u, g] = H.size;
  cards.push(['Position size', hbars(H.size, { money, sub: tr }),
    g.n ? (g.net < 0 ? `Trades at 1.5× your usual size or more lost <b>${money(g.net)}</b>. Keep the size the same every trade.`
      : g.win < u.win - 5 ? `Bigger trades win less often (<b>${g.win}%</b> against <b>${u.win}%</b>). Keep the size the same every trade.`
      : 'Bigger trades hold up. Keep the risk per trade the same anyway.') : 'You keep the same size. Good.']);
  return `<div class="hab">${cards.map(([t, body, note]) => `<section class="card"><h2>${t}</h2>${body}${note ? `<p class="small hb-note">${note}</p>` : ''}</section>`).join('')}</div>`;
}

// Journal hero in the Desk's style: big month P&L over a faint equity line, one sub-line, six stats in a row.
// Keeps .pl-num/data-count and data-label so the opening animation (public/hero.js) still counts it up.
function deskHeroHtml(h, { cur, smooth }) {
  const pf = h.pf === null ? '-' : h.pf === Infinity ? '∞' : h.pf.toFixed(2);
  const ratio = h.avgL ? (h.avgW / h.avgL).toFixed(2) + '×' : '-';
  let run = 0; const eq = [0, ...(h.nets || []).map((v) => (run += v))];
  const mn = Math.min(...eq), mx = Math.max(...eq), sp = mx - mn || 1;
  const pts = eq.length > 2 ? eq.map((v, i) => [+((i * 1000) / (eq.length - 1)).toFixed(1), +(10 + (1 - (v - mn) / sp) * 150).toFixed(1)]) : [];
  const line = pts.length ? `<svg class="ov-hline${h.net < 0 ? ' dn' : ''}" viewBox="0 0 1000 170" preserveAspectRatio="none" aria-hidden="true"><path d="${smooth(pts)}"/></svg>` : '';
  const chip = h.pct !== null && h.n ? `<span class="ov-chip${h.pct < 0 ? ' dn' : ''}"><i>${h.pct < 0 ? '↓' : '↑'}</i>${sgn(h.pct)}${Math.abs(h.pct).toFixed(1)}%</span>` : '';
  const money2 = (v) => (v === null ? '-' : sgn(v) + dol(cur) + f2(v));
  const stats = [
    ['Win rate', h.n ? Math.round(h.winRate * 100) + '%' : '-'],
    ['Profit factor', pf],
    ['Avg win / loss', ratio],
    ['Best day', money2(h.bestDay), cls(h.bestDay)],
    ['Worst day', money2(h.worstDay), h.worstDay !== null && h.worstDay < 0 ? 'neg' : ''],
    ['Avg R', h.avgR !== null ? rTxt(h.avgR) : '-'],
  ];
  return `<section class="ov-hero jv-hero" data-net="${h.n ? h.net : 0}" data-label="${esc(h.label)}">${line}
    <div class="ov-lbl">${esc(h.label)} · Net P&amp;L</div>
    <div class="ov-big pl-big"><span class="ov-num pl-num ${cls(h.net)}" data-count="${h.n ? h.net : 0}" data-pre="${dol(cur)}">${h.n ? sgn(h.net) + dol(cur) + f2(h.net) : dol(cur) + '0.00'}</span>${chip}</div>
    <div class="ov-subl"><span><b>${h.wins}W</b> / ${h.losses}L</span><span>${h.n} trade${h.n === 1 ? '' : 's'}</span>${h.days ? `<span><b>${h.greenDays}</b> of ${h.days} days green</span>` : ''}</div>
    ${h.n ? `<dl class="ov-hstats">${stats.map(([k, v, c]) => `<div><dt>${k}</dt><dd${c ? ` class="${c}"` : ''}>${v}</dd></div>`).join('')}</dl>` : ''}
  </section>`;
}

module.exports = { deskHeroHtml, heroHtml, recapHtml, deskCard, deskForm, timeHtml, habitsHtml };
