// The Desk page HTML: a terminal-style screen. Ticker strip, day map (with news), forecast, rules, news catalysts,
// next trade check and you vs your rules. Charts are inline SVG drawn here; public/terminal.js adds the live parts
// (clock, session, countdowns, the news panel and the trade check).
const { esc } = require('./views');

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function gauge(score, level) {
  const len = 348.7, col = level === 'High' ? 'var(--danger)' : level === 'Medium' ? 'var(--warn)' : 'var(--ok)';
  const ticks = Array.from({ length: 21 }, (_, i) => {
    const a = ((135 + i * 13.5) * Math.PI) / 180, r1 = 86, r2 = i % 5 ? 82 : 78;
    return `<line x1="${(90 + r1 * Math.cos(a)).toFixed(1)}" y1="${(90 + r1 * Math.sin(a)).toFixed(1)}" x2="${(90 + r2 * Math.cos(a)).toFixed(1)}" y2="${(90 + r2 * Math.sin(a)).toFixed(1)}" class="tm-gt"/>`;
  }).join('');
  return `<div class="tm-gauge"><svg viewBox="0 0 180 180" aria-hidden="true">${ticks}
    <circle cx="90" cy="90" r="68" fill="none" stroke="var(--card-2)" stroke-width="12" stroke-dasharray="${(len * 68) / 74} 465" transform="rotate(135 90 90)" stroke-linecap="round"/>
    <circle class="tm-arc" cx="90" cy="90" r="68" fill="none" stroke="${col}" stroke-width="12" stroke-dasharray="${((len * 68) / 74) * score / 100} 465" transform="rotate(135 90 90)" stroke-linecap="round"/></svg>
    <div class="tm-gc"><b>${score}</b><span class="tm-lvl ${level}">${level} risk</span></div></div>`;
}


// ---------- top tiles: your day (one bar per hour), today, mistake risk, up next, today's rule ----------
// Plain HTML with fixed heights, so the tiles keep their size on any screen width.
const SESS_BANDS = [['Asia', 0, 3], ['London', 3, 8], ['NY AM', 8, 12], ['NY PM', 12, 17], ['Asia', 19, 24]];
function dayTile(T, N) {
  const hrs = Array.from({ length: 24 }, (_, h) => {
    const a = T.halves[h * 2] || { n: 0, u: 0 }, b = T.halves[h * 2 + 1] || { n: 0, u: 0 };
    const today = T.todayTrades.filter((t) => Math.floor(t.min / 60) === h);
    const inWin = T.best && (() => { const f = T.best.from, to = T.best.to > f ? T.best.to : 1440; return h * 60 < to && (h + 1) * 60 > f; })();
    const red = T.avoid.includes(h * 60) || T.avoid.includes(h * 60 + 30);
    const news = N && N.has ? N.events.filter((e) => e.day === 0 && Math.floor(e.nyMin / 60) === h) : [];
    return { h, n: a.n + b.n, u: a.u + b.u, today, inWin, red, news };
  });
  const mx = Math.max(0.5, ...hrs.map((x) => Math.abs(x.u)));
  // one slim row of 24 hour cells (colour = how that hour usually goes, empty hours stay quiet),
  // your trading window as a bracket above, today's trades as numbered dots, news as small marks, then 3 plain facts
  const cells = hrs.map((x) => {
    const net = x.today.reduce((s, t) => s + t.net, 0);
    const tip = `${String(x.h).padStart(2, '0')}:00 · ${x.n ? `usually ${x.n} trades, ${T.fmtU(x.u)}` : 'no trades yet'}${x.today.length ? ` · today ${x.today.length}` : ''}${x.red ? ' · red hour' : ''}${x.inWin ? ' · your window' : ''}${x.news.length ? ' · news: ' + x.news.map((e) => `${T.hhmm(e.nyMin)} ${e.cur} ${e.name}`).join(', ') : ''}`;
    const k = x.n ? Math.abs(x.u) / mx : 0;
    return `<div class="yd-c${x.n ? (x.u >= 0 ? ' up' : ' dn') : ''}${x.red ? ' red' : ''}" title="${esc(tip)}" style="--k:${(0.25 + k * 0.75).toFixed(2)}">
      ${x.today.length ? `<b class="yd-t ${net >= 0 ? 'pos' : 'neg'}">${x.today.length}</b>` : ''}${x.news.length ? `<i class="yd-nw tm-hnw i${Math.max(...x.news.map((e) => e.imp))}"></i>` : ''}</div>`;
  }).join('');
  const hl = Array.from({ length: 8 }, (_, i) => `<span style="left:${((i * 3) / 24 * 100).toFixed(2)}%">${String(i * 3).padStart(2, '0')}</span>`).join('');
  let win = '';
  if (T.best) { const f = T.best.from, to = T.best.to > f ? T.best.to : 1440; win = `<span class="yd-win" style="left:${((f / 1440) * 100).toFixed(2)}%;width:${(((to - f) / 1440) * 100).toFixed(2)}%"><em>Your window</em></span>`; }
  const traded = hrs.filter((x) => x.n);
  const best = traded.filter((x) => x.u > 0).sort((p, q) => q.u - p.u)[0], worst = traded.filter((x) => x.u < 0).sort((p, q) => p.u - q.u)[0];
  const hh = (h) => `${String(h).padStart(2, '0')}:00`;
  const nToday = T.todayTrades.length, redH = new Set(T.avoid.map((m) => Math.floor(m / 60))).size;
  const facts = [
    ['Best hour', best ? `<b class="pos">${hh(best.h)}</b><small>${T.fmtU(best.u)} · ${best.n} trades</small>` : '<b>–</b><small>No winning hour yet</small>'],
    ['Worst hour', worst ? `<b class="neg">${hh(worst.h)}</b><small>${T.fmtU(worst.u)} · ${worst.n} trades</small>` : '<b>–</b><small>No losing hour</small>'],
    T.best ? ['Your window', `<b>${T.hhmm(T.best.from)}–${T.hhmm(T.best.to)}</b><small>${traded.length} hours traded</small>`] : ['Hours traded', `<b>${traded.length}</b><small>of 24</small>`],
    ['Today', `<b>${nToday} trade${nToday === 1 ? '' : 's'}</b><small>${redH ? `${redH} red hour${redH === 1 ? '' : 's'} to skip` : 'No red hours'}</small>`],
  ].map(([k, v]) => `<div><span>${k}</span>${v}</div>`).join('');
  const bands = SESS_BANDS.map(([n, a, b]) => `<span style="left:${((a / 24) * 100).toFixed(2)}%;width:${(((b - a) / 24) * 100).toFixed(2)}%">${n}</span>`).join('');
  return `<section class="card tp tm-day yd" aria-label="Your day">
    <div class="tp-h"><span class="tp-l"><span class="tm-live"></span>Your day · New York time<span class="pz-info" tabindex="0" role="button" aria-label="What the colours mean"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r=".6"/></svg><span class="pz-tip tm-leg" role="tooltip"><b>Reading your day</b><span><i class="up"></i>Hour you usually win</span><span><i class="dn"></i>Hour you usually lose</span><span><i class="bl"></i>Red hour: avoid trading</span><span><i class="wn"></i>Your trading window</span><span><i class="nw"></i>News event</span><span><i class="nm">3</i>Number = trades today</span></span></span></span>
      <span class="tm-sessn"><b id="tm-sess">${esc(T.sessNow)}</b> <span id="tm-sessnext" class="muted">&nbsp;</span><span class="tm-sessbar"><i id="tm-sessbar" style="width:0%"></i></span></span></div>
    <div class="yd-tl">
      <div class="tm-ss" aria-hidden="true">${bands}</div>
      <div class="yd-wr">${win}</div>
      <div class="yd-tr">${cells}<i class="tm-hnow" aria-hidden="true"></i></div>
      <div class="yd-hl" aria-hidden="true">${hl}</div>
    </div>
    <div class="yd-f">${facts}</div>
  </section>`;
}

function todayTile(T, money) {
  const u = T.today.u, usual = Math.max(1, Math.round(T.usualTrades)), n = T.today.n, won = T.today.list.filter((v) => v >= 0).length;
  const top = Math.max(usual, n), d = T.daily, used = d ? clamp(d.used / d.allow, 0, 1) : 0;
  return `<section class="card tp tm-tdy"><span class="tp-l">Today</span>
    <b class="tm-big ${u > 0 ? 'pos' : u < 0 ? 'neg' : ''}">${T.fmtU(u)}</b>
    <small class="muted">${n} trade${n === 1 ? '' : 's'} · usual ${usual}${n ? ` · ${won} won` : ''}</small>
    <div class="tm-bar tm-count${n > usual ? ' warn' : ''}" title="${n} trades today, you usually take ${usual}"><i style="width:${((n / top) * 100).toFixed(0)}%"></i><b style="left:${((usual / top) * 100).toFixed(0)}%"></b></div>
    <small class="${n > usual ? 'tm-warn' : 'muted'}">${n > usual ? 'Above your usual count' : n === usual ? 'At your usual count' : `${usual - n} left before your usual count`}</small>
    <div class="tm-dl"><span>Daily loss used</span>${d ? `<b class="${used >= 0.8 ? 'neg' : ''}">${Math.round(used * 100)}% · ${money(d.left).replace(/^[+−]/, '')} left</b>` : '<a class="pz-go" href="/journal/insights?tab=prop"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Add firm rules</a>'}</div>
  </section>`;
}

function riskTile(T) {
  const t = T.level === 'High' ? 'Today looks like your bad days' : T.level === 'Medium' ? 'Today needs some care' : 'Today looks like your good days';
  const top = T.drivers[0];
  return `<section class="card tp tm-rsk"><span class="tp-l">Mistake risk</span>
    <div class="tm-rskb">${gauge(T.score, T.level)}<div><b class="tm-rt">${t}</b>${top ? `<small class="muted">${esc(top.title.replace(/\.$/, ''))}</small>` : ''}<a class="small" href="#tm-fcp">Why ↓</a></div></div>
  </section>`;
}

function upNext(N, T) {
  const fut = N && N.has ? N.events.filter((e) => e.t > Date.now()).sort((a, b) => b.imp - a.imp || a.t - b.t).slice(0, 4).sort((a, b) => a.t - b.t) : [];
  const day = (e) => new Date(e.t).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' });
  const rows = fut.length ? fut.map((e) => `<div class="tm-ux"><span class="tm-un"><i class="tm-hnw i${e.imp}"></i>${esc(e.cur)} ${esc(e.name)}</span><small class="muted">${e.day === 0 ? 'Today' : esc(day(e))} ${T.hhmm(e.nyMin)} · <em data-cd="${e.t}">--</em></small></div>`).join('')
    : `<div class="tm-empty"><i class="ok"></i>${N && N.has ? 'No medium or high impact news this week.' : 'News switches on with Trade Journal EA 1.30.'}</div>`;
  return `<section class="card tp tm-upn"><div class="tp-h"><span class="tp-l">Coming up</span><a class="small" href="#tm-newsp">All news ↓</a></div>${rows}</section>`;
}

function ruleTile(T, money) {
  const r = T.rules[0];
  return `<section class="card tp tm-rl1"><div class="tp-h"><span class="tp-l">Today's rule</span>${T.rules.length > 1 ? `<a class="small" href="#tm-rulesp">All ${T.rules.length} ↓</a>` : ''}</div>
    ${r ? `<b class="tm-rt">${esc(r.rule)}</b>${r.saved ? `<small class="neg">${esc(r.tag)}: ${money(-r.saved).replace(/^[+]/, '')}</small>` : `<small class="muted">${esc(r.tag)}</small>`}` : '<div class="tm-empty"><i class="ok"></i>No leaks found yet.</div>'}
  </section>`;
}

// ---------- you vs your rules ----------
function ghost(G) {
  const c = G.curve; if (c.length < 2) return '<p class="muted small">Not enough trades in the last 30 days yet.</p>';
  const smooth = require('./overview').smooth;
  const W = 440, H = 200, l = 40, r = 360, t = 14, b = 176;
  const vals = c.flatMap((p) => [p[0], p[1]]).concat(0);
  const mn0 = Math.min(...vals), mx0 = Math.max(...vals);
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200].find((k) => (mx0 - mn0) / k <= 4) || 500;
  const mn = Math.floor(mn0 / step) * step, mx = Math.ceil(mx0 / step) * step || step;
  const x = (i) => l + ((r - l) * i) / (c.length - 1), y = (v) => b - ((b - t) * (v - mn)) / (mx - mn || 1);
  const pts = (k) => c.map((p, i) => [+x(i).toFixed(1), +y(p[k]).toFixed(1)]);
  const top = smooth(pts(1)), you = smooth(pts(0)), back = smooth(pts(0).reverse()).replace(/^M/, 'L');
  let s = `<svg class="tm-ghost" viewBox="0 0 ${W} ${H}" role="img" aria-label="Your last 30 trading days: actual against rules kept"><defs><linearGradient id="tmGap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5a1f" stop-opacity=".28"/><stop offset="1" stop-color="#ff5a1f" stop-opacity=".04"/></linearGradient></defs>`;
  for (let v = mn; v <= mx + 1e-9; v += step) s += `<line x1="${l}" x2="${r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="${v === 0 ? 'tm-zero' : 'tm-grid'}"/><text x="${l - 8}" y="${(y(v) + 4).toFixed(1)}" class="tm-tick" text-anchor="end">${v > 0 ? '+' : ''}${v}R</text>`;
  s += `<path d="${top} ${back} Z" fill="url(#tmGap)"/><path d="${top}" class="tm-gr"/><path d="${you}" class="tm-ga"/>`;
  const L = c[c.length - 1], ex = x(c.length - 1), yr = y(L[1]), ya = y(L[0]);
  const sep = Math.abs(yr - ya) < 26 ? (26 - Math.abs(yr - ya)) / 2 : 0;
  const f = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}R`;
  s += `<circle cx="${ex}" cy="${yr}" r="3.5" class="tm-ge r"/><circle cx="${ex}" cy="${ya}" r="3.5" class="tm-ge"/>`;
  s += `<g class="tm-gp r"><rect x="${ex + 10}" y="${(yr - 11 - (yr <= ya ? sep : -sep)).toFixed(1)}" width="68" height="22" rx="11"/><text x="${ex + 44}" y="${(yr + 4 - (yr <= ya ? sep : -sep)).toFixed(1)}" text-anchor="middle">${f(L[1])}</text></g>`;
  s += `<g class="tm-gp"><rect x="${ex + 10}" y="${(ya - 11 + (yr <= ya ? sep : -sep)).toFixed(1)}" width="68" height="22" rx="11"/><text x="${ex + 44}" y="${(ya + 4 + (yr <= ya ? sep : -sep)).toFixed(1)}" text-anchor="middle">${f(L[0])}</text></g>`;
  s += `<text x="${l}" y="${H - 4}" class="tm-tick">${G.days} trading days ago</text><text x="${r}" y="${H - 4}" class="tm-tick" text-anchor="end">today</text></svg>`;
  const key = '<div class="tm-gk"><span><i class="r"></i>If you kept your rules</span><span><i></i>What you did</span></div>';
  // where the broken-rule trades went: one row per habit, bar = R it cost (or made)
  const mxu = Math.max(0.1, ...G.types.map((k) => Math.abs(k.u)));
  const rows = G.types.length ? `<div class="tm-gb"><b class="tm-gbh">Trades that broke a rule</b>${G.types.map((k) => `<div class="tm-gbr"><span>${esc(k.name)}</span><span class="tm-gbt"><i class="${k.u < 0 ? 'neg' : 'pos'}" style="width:${Math.round((Math.abs(k.u) / mxu) * 100)}%"></i></span><em>${k.n} · <b class="${k.u < 0 ? 'neg' : 'pos'}">${f(k.u)}</b></em></div>`).join('')}</div>` : '';
  return key + s + rows;
}

// under the reasons: where today's score sits on the Low / Medium / High scale, and today so far vs usual
function fcScale(T) {
  const usual = Math.max(1, Math.round(T.usualTrades || 0)), n = T.today ? T.today.n : 0, u = T.today ? T.today.u : 0;
  return `<div class="tm-scale" aria-label="Risk score ${T.score} of 100"><div class="tm-sc"><span class="lo">Low</span><span class="md">Medium</span><span class="hi">High</span><i style="left:${Math.max(2, Math.min(98, T.score))}%"><b>${T.score}</b></i></div></div>
    <div class="tm-fcst"><span><small>Trades today</small><b>${n}<em> / usual ${usual}</em></b></span><span><small>Today</small><b class="${u > 0 ? 'pos' : u < 0 ? 'neg' : ''}">${T.fmtU(u)}</b></span><span><small>Reasons found</small><b>${T.drivers.length}</b></span></div>`;
}

// last 14 trading days as a row of tiles: colour strength = size of the day, the R inside, the weekday under it.
// Reads well in a short space (bars needed height to show anything).
function recent(T) {
  const d = T.recentDays || []; if (d.length < 3) return '';
  const mx = Math.max(0.5, ...d.map((x) => Math.abs(x[1])));
  const wd = (day) => { const t = new Date(String(day).slice(0, 10) + 'T12:00:00Z'); return isNaN(t) ? '' : 'SMTWTFS'[t.getUTCDay()]; };
  const green = d.filter((x) => x[1] > 0).length, sum = d.reduce((s, x) => s + x[1], 0);
  const tiles = d.map(([day, u, n]) => {
    const k = Math.min(1, Math.abs(u) / mx), a = (0.18 + 0.72 * k).toFixed(2);
    const bg = u > 0 ? `rgba(38,198,160,${a})` : u < 0 ? `rgba(240,74,75,${a})` : 'rgba(255,255,255,.06)';
    return `<span class="tm-dy" title="${esc(day)} · ${n} trade${n === 1 ? '' : 's'} · ${T.fmtU(u)}"><i style="background:${bg}">${u > 0 ? '+' : u < 0 ? '−' : ''}${Math.abs(u).toFixed(1)}</i><small>${wd(day)}</small></span>`;
  }).join('');
  return `<div class="tm-rd"><div class="tm-rdh"><span class="tp-l">Your last ${d.length} trading days</span><span class="tm-rds"><b>${green}</b> of ${d.length} green · <b class="${sum >= 0 ? 'pos' : 'neg'}">${T.fmtU(sum)}</b></span></div>
    <div class="tm-dts" role="img" aria-label="Result of your recent days">${tiles}</div></div>`;
}

// red news of the next 7 days, one column per day, each with gold's usual reaction (Trade Journal EA 1.36 data)
function weekAhead(N, T) {
  if (!N || !N.has) return '';
  const red = N.events.filter((e) => e.imp === 3 && e.day >= 0 && e.day < 7);
  if (!red.length) return '';
  const avgMove = (e) => {
    const l = (e.rel || []).slice(0, 5);
    const m10 = l.map((r) => r[3]).filter((v) => v !== null);
    if (m10.length >= 3) return { v: m10.reduce((a, v) => a + Math.abs(v), 0) / m10.length, k: '10 min' };
    const m15 = l.map((r) => r[5]).filter((v) => v !== null);
    return m15.length >= 3 ? { v: m15.reduce((a, v) => a + v, 0) / m15.length, k: '15 min' } : null;
  };
  const short = (n) => n.replace(/\s*(m\/m|y\/y|q\/q|\(.*?\))$/i, '').trim();
  const names = [...new Set(red.map((e) => short(e.name)))];
  const days = [...new Set(red.map((e) => e.day))].sort((a, b) => a - b);
  const dayLbl = (e) => (e.day === 0 ? 'Today' : e.day === 1 ? 'Tomorrow' : new Date(e.t).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long' }));
  const cols = days.map((d) => {
    const l = red.filter((e) => e.day === d);
    return `<div class="wk-d"><h4>${esc(dayLbl(l[0]))}</h4>${l.slice(0, 4).map((e) => { const m = avgMove(e);
      return `<a class="wk-e${e.released ? ' past' : ''}" href="#tm-newsp" data-wk="${esc(e.id)}"><b>${T.hhmm(e.nyMin)} ${esc(short(e.name))}</b><small>${e.released ? 'Out' : m ? `last 5: ±$${m.v.toFixed(1)} in ${m.k}` : esc(e.cur)}</small></a>`; }).join('')}
      ${l.length > 4 ? `<small class="muted">+${l.length - 4} more</small>` : ''}</div>`;
  }).join('');
  const pres = red.flatMap((e) => (e.rel || []).slice(0, 5).map((r) => r[4])).filter((v) => v !== null);
  const fut = red.filter((e) => !e.released);
  const tip = fut.length ? `<div class="wk-tip"><i>!</i><p><b>Expect a quiet market before ${fut.slice(0, 2).map((e) => `${esc(dayLbl(e))} ${T.hhmm(e.nyMin)}`).join(' and ')}.</b> ${pres.length ? `In the hour before these releases gold's range was about $${(pres.reduce((a, v) => a + v, 0) / pres.length).toFixed(1)}: tight and choppy, then it moves.` : 'The hour before big news is often tight and choppy. Avoid forcing trades in it.'} <a href="/settings#notifications">Reminders on your phone ›</a></p></div>` : '';
  return `<section class="card tp tm-wide tm-wk"><div class="tp-h"><span class="tp-l">Next 7 days · ${esc((N.curs || []).join(', '))} · New York time</span></div>
    <h2 class="tp-t">${red.length} red event${red.length > 1 ? 's' : ''}: <span class="wk-hl">${esc(names.slice(0, 2).join(' and '))}</span>${names.length > 2 ? ` +${names.length - 2}` : ''}</h2>
    <div class="wk-g">${cols}</div>${tip}</section>`;
}

const panel = (cls, label, title, body, right = '') => `<section class="card tp ${cls}"><div class="tp-h"><span class="tp-l">${label}</span>${right}</div>${title ? `<h2 class="tp-t">${title}</h2>` : ''}${body}</section>`;

function html(T, { news: N, money, cur, acctNote, market }) {
  if (T.locked) {
    const pct = Math.round((T.have / T.need) * 100);
    return `<section class="card tp tm-lock"><span class="tp-l">Desk locked</span><b class="tm-kv">${T.have}<em>/${T.need}</em></b>
      <div class="tm-bar"><i style="width:${pct}%"></i></div><p class="muted">The Desk starts after 10 closed trades. You have ${T.have}. Keep the Trade Journal EA running.</p></section>`;
  }
  const newsData = N && N.has ? N.events : [];
  const data = JSON.stringify({ ...T.check, cur, news: newsData.filter((e) => e.day === 0).map((e) => [e.nyMin, e.imp, e.cur + ' ' + e.name]) }).replace(/</g, '\\u003c');
  const ndata = JSON.stringify({ events: newsData, has: !!(N && N.has), curs: N ? N.curs || [] : [] }).replace(/</g, '\\u003c');
  const maxW = Math.max(1, ...T.drivers.map((d) => Math.abs(d.w)));
  const drivers = T.drivers.length ? T.drivers.slice(0, 5).map((d) => `<div class="tm-drv ${d.tone}" title="${esc(d.text)}">
      <div class="tm-dt"><b>${esc(d.title.replace(/\.$/, ''))}</b><span>${esc(d.stat)}</span></div>
      <div class="tm-dw"><i style="width:${Math.round((Math.abs(d.w) / maxW) * 100)}%"></i></div><em>${d.w > 0 ? '+' : ''}${d.w}</em></div>`).join('')
    : '<div class="tm-empty"><i class="ok"></i>Nothing in your history flags today.</div>';
  const maxCost = Math.max(1, ...T.rules.map((r) => Math.abs(r.saved)));
  const rules = T.rules.length ? T.rules.map((r, i) => `<div class="tm-rule" title="Found by Insights. The next KATANA update can enforce it in MT5.">
      <span class="tm-rn">${String(i + 1).padStart(2, '0')}</span>
      <div class="tm-rb"><b>${esc(r.rule)}</b><div class="tm-cost"><i style="width:${Math.round((Math.abs(r.saved) / maxCost) * 100)}%"></i></div></div>
      <div class="tm-rc"><span class="neg">${r.saved ? money(-r.saved).replace(/^[+]/, '') : '-'}</span><small>${esc(r.tag)}</small></div></div>`).join('')
    : '<div class="tm-empty"><i class="ok"></i>No leaks found yet.</div>';
  const G = T.ghost, mk = marketPanel(market || []);
  return `
<div class="tm${mk ? '' : ' nomkt'}">
  ${dayTile(T, N)}
  ${todayTile(T, money)}
  ${riskTile(T)}
  ${mk}
  ${upNext(N, T)}
  ${ruleTile(T, money)}
  ${panel('tm-fc" id="tm-fcp', 'Mistake forecast', T.level === 'High' ? 'Today looks like your bad days' : T.level === 'Medium' ? 'Today needs some care' : 'Today looks like your good days',
    `<div class="tm-fcb">${gauge(T.score, T.level)}<div class="tm-fcr"><div class="tm-drvs">${drivers}</div>${fcScale(T)}</div></div>${recent(T)}`, `<span class="tp-r">${esc(acctNote)}</span>`)}
  ${panel('tm-rules" id="tm-rulesp', "Today's rules", 'From your own leaks', `<div class="tm-rl">${rules}</div>`, '<span class="tp-r" title="KATANA can enforce these after its next update">reminders</span>')}
  ${weekAhead(N, T)}
  ${panel('tm-wide tm-news" id="tm-newsp', 'News catalysts', '', `<div id="tm-news"></div><script id="tm-ndata" type="application/json">${ndata}</script>`,
    `<div class="seg tm-days" id="tm-days"><button type="button" data-d="0" aria-pressed="true">Today</button><button type="button" data-d="1" aria-pressed="false">Tomorrow</button><button type="button" data-d="w" aria-pressed="false">This week</button></div>`)}
  ${panel('tm-ckp', 'Next trade check', '', `<div class="tm-ck" id="tm-ck"><noscript><p class="muted">Turn on JavaScript to use the trade check.</p></noscript></div>
    <script id="tm-data" type="application/json">${data}</script>`)}
  ${panel('tm-gh', 'You vs your rules', '', `${ghost(G)}
    <div class="tm-facts">
      <div><span>Left on table</span><b class="${G.gap > 0 ? 'pos' : ''}">${T.fmtU(G.gap)}</b></div>
      <div><span>Broke a rule</span><b>${G.broke}</b><small>trades · ${T.fmtU(G.brokeU)}</small></div>
      <div><span>Kept your rules</span><b>${G.kept + G.broke ? Math.round((G.kept / (G.kept + G.broke)) * 100) : 0}%</b><small>${G.kept} of ${G.kept + G.broke} trades</small></div>
    </div>`, `<span class="tp-r" title="R where your trades have a stop, otherwise the trade's money against your average loss. Rules: no trade within 15 min of a loss${T.check.cap ? `, max ${T.check.cap} a day` : ''}, none in your red hours.">last ${G.days} days ⓘ</span>`)}
</div>
<link rel="stylesheet" href="/newsdesk.css"><script src="/terminal.js"></script>`;
}

// MT5 symbol -> TradingView symbol for the free live chart widget (broker suffixes like .sc, .m, -pro, # are dropped)
const TV_MAP = { XAUUSD: 'OANDA:XAUUSD', GOLD: 'OANDA:XAUUSD', XAGUSD: 'OANDA:XAGUSD', SILVER: 'OANDA:XAGUSD',
  US30: 'OANDA:US30USD', DJ30: 'OANDA:US30USD', WS30: 'OANDA:US30USD', NAS100: 'OANDA:NAS100USD', US100: 'OANDA:NAS100USD', USTEC: 'OANDA:NAS100USD', NDX100: 'OANDA:NAS100USD',
  SPX500: 'OANDA:SPX500USD', US500: 'OANDA:SPX500USD', SP500: 'OANDA:SPX500USD', GER40: 'OANDA:DE30EUR', DE40: 'OANDA:DE30EUR', GER30: 'OANDA:DE30EUR', UK100: 'OANDA:UK100GBP',
  JP225: 'OANDA:JP225USD', USOIL: 'TVC:USOIL', WTI: 'TVC:USOIL', XTIUSD: 'TVC:USOIL', UKOIL: 'TVC:UKOIL', BRENT: 'TVC:UKOIL', XBRUSD: 'TVC:UKOIL',
  BTCUSD: 'BITSTAMP:BTCUSD', ETHUSD: 'BITSTAMP:ETHUSD', DXY: 'TVC:DXY', USDX: 'TVC:DXY' };
function tvSymbol(sym) {
  const s = String(sym || '').toUpperCase().replace(/[^A-Z0-9]/g, ' ').trim().split(' ')[0];
  if (TV_MAP[s]) return TV_MAP[s];
  for (const k of Object.keys(TV_MAP)) if (s.startsWith(k)) return TV_MAP[k];
  if (/^[A-Z]{6}/.test(s)) return 'FX:' + s.slice(0, 6);
  return '';
}

// live chart of the trader's most traded instruments: TradingView's free Advanced Chart widget (live prices, no cost)
function marketPanel(syms) {
  const list = syms.map((x) => ({ ...x, tv: tvSymbol(x.sym) })).filter((x) => x.tv).filter((x, i, l) => l.findIndex((y) => y.tv === x.tv) === i).slice(0, 4);
  if (!list.length) return '';
  const chips = list.map((x, i) => `<button type="button" data-tv="${esc(x.tv)}" aria-pressed="${i === 0}">${esc(x.sym)}<small>${x.n} trades</small></button>`).join('');
  return `<section class="card tp tm-mkt">
    <div class="tp-h"><span class="tp-l">Live market · your most traded</span><span class="seg tm-mkts" id="tm-mkts">${chips}</span></div>
    <div class="tm-tv" id="tm-tv" data-tv="${esc(list[0].tv)}"></div>
    <p class="small muted tm-tvnote">Live prices from TradingView. Your broker's price can differ slightly.</p>
  </section>`;
}

module.exports = { html, tvSymbol };
