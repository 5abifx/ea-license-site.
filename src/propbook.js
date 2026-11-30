// Prop accounts (/journal/accounts): money in and out of funded accounts, and what blown accounts did differently.
// - Money: the trader adds what each account cost (fee, reset) and each payout. Totals: spent, paid out, net, return.
// - Blown vs Paid out: the journal trades of accounts marked Blown against those marked Passed / Paid out
//   (status from journal_acct_status, set on the journal page), on risk, size, trades per day, trading after a loss,
//   the day each account blew, rules followed and mistakes. The biggest differences are written as plain lines.
const { esc } = require('./views');

const KINDS = { fee: 'Account fee', reset: 'Reset', payout: 'Payout' };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const avg = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const median = (l) => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// one account's trades (oldest first) -> its numbers
function acctStats(trades) {
  const t = trades.filter((x) => x.close_time);
  if (!t.length) return null;
  const first = t[0];
  const start = first.balance_after != null ? Number(first.balance_after) - Number(first.net || 0) : null;
  const days = {};
  t.forEach((x) => { (days[x.close_time.slice(0, 10)] ||= []).push(x); });
  const dayKeys = Object.keys(days).sort();
  const lots = t.map((x) => Number(x.lots) || 0).filter((v) => v > 0), medLots = median(lots);
  // risk per trade in % of the account: the EA's risk_pct, else money at risk / start balance
  const risk = t.map((x) => (x.risk_pct != null ? Number(x.risk_pct) : x.risk_money != null && start > 0 ? Math.abs(x.risk_money) / start * 100 : null)).filter((v) => v != null && v > 0 && v < 100);
  // trades taken later the same day after a losing trade
  let afterLoss = 0;
  dayKeys.forEach((d) => { let lost = false; days[d].forEach((x) => { if (lost) afterLoss++; if (x.net < 0) lost = true; }); });
  const dayNet = dayKeys.map((d) => days[d].reduce((s, x) => s + (x.net || 0), 0));
  const grossLoss = t.filter((x) => x.net < 0).reduce((s, x) => s - x.net, 0);
  const worstDay = Math.min(0, ...dayNet);
  const wdLoss = {}; dayKeys.forEach((d, i) => { if (dayNet[i] < 0) { const w = new Date(d + 'T00:00:00Z').getUTCDay(); wdLoss[w] = (wdLoss[w] || 0) - dayNet[i]; } });
  const followed = t.filter((x) => x.followed === 0 || x.followed === 1);
  const mistakes = {};
  t.forEach((x) => String(x.mistakes || '').split(/[,;]+/).map((m) => m.trim()).filter(Boolean).forEach((m) => { mistakes[m] = (mistakes[m] || 0) + 1; }));
  const last = dayKeys[dayKeys.length - 1];
  return {
    n: t.length, wins: t.filter((x) => x.net > 0).length, start, net: t.reduce((s, x) => s + (x.net || 0), 0),
    days: dayKeys.length, perDay: t.length / dayKeys.length, maxDay: Math.max(...dayKeys.map((d) => days[d].length)),
    risk: avg(risk), riskMax: risk.length ? Math.max(...risk) : null, noStop: t.filter((x) => !x.sl).length,
    sizeUp: medLots ? t.filter((x) => Number(x.lots) > medLots * 1.5).length : 0,
    afterLoss, worstShare: grossLoss > 0 ? -worstDay / grossLoss : null,
    followedN: followed.length, followedY: followed.filter((x) => x.followed === 1).length, mistakes, wdLoss,
    lastDayN: days[last].length, lastDayNet: dayNet[dayNet.length - 1],
    lastDayShare: grossLoss > 0 && dayNet[dayNet.length - 1] < 0 ? -dayNet[dayNet.length - 1] / grossLoss : null,
    life: Math.round((Date.parse(last) - Date.parse(dayKeys[0])) / 864e5) + 1,
  };
}

// a group of accounts (blown, or passed / paid out) -> the averages we compare
function groupStats(list) {
  const S = list.map(acctStats).filter(Boolean);
  if (!S.length) return null;
  const n = S.reduce((a, s) => a + s.n, 0);
  const pct = (k) => S.reduce((a, s) => a + s[k], 0) / n * 100;
  const mistakes = {}, wd = {};
  S.forEach((s) => { Object.entries(s.mistakes).forEach(([m, c]) => { mistakes[m] = (mistakes[m] || 0) + c; }); Object.entries(s.wdLoss).forEach(([w, v]) => { wd[w] = (wd[w] || 0) + v; }); });
  const topM = Object.entries(mistakes).sort((a, b) => b[1] - a[1])[0];
  const topWd = Object.entries(wd).sort((a, b) => b[1] - a[1])[0];
  const fN = S.reduce((a, s) => a + s.followedN, 0);
  const val = (k) => avg(S.map((s) => s[k]).filter((v) => v != null));
  return {
    accounts: S.length, trades: n, winRate: S.reduce((a, s) => a + s.wins, 0) / n * 100,
    risk: val('risk'), riskMax: val('riskMax'), noStop: pct('noStop'), sizeUp: pct('sizeUp'), afterLoss: pct('afterLoss'),
    perDay: val('perDay'), maxDay: val('maxDay'), worstShare: val('worstShare') == null ? null : val('worstShare') * 100,
    followed: fN ? S.reduce((a, s) => a + s.followedY, 0) / fN * 100 : null,
    topMistake: topM ? { name: topM[0], pct: topM[1] / n * 100 } : null,
    topWeekday: topWd ? DOW[topWd[0]] : null, life: val('life'),
    lastDayN: val('lastDayN'), lastDayShare: val('lastDayShare') == null ? null : val('lastDayShare') * 100,
  };
}

// blown vs worked -> rows for the table + the biggest differences as plain lines
function compare(blownAccts, okAccts) {
  const B = groupStats(blownAccts), W = groupStats(okAccts);
  if (!B || !W) return { B, W, rows: [], lines: [] };
  const f1 = (v) => (v == null ? '—' : v.toFixed(1));
  const f0 = (v) => (v == null ? '—' : Math.round(v) + '%');
  const rows = [
    ['Accounts', B.accounts, W.accounts],
    ['Trades', B.trades, W.trades],
    ['Win rate', f0(B.winRate), f0(W.winRate)],
    ['Risk per trade', B.risk == null ? '—' : B.risk.toFixed(2) + '%', W.risk == null ? '—' : W.risk.toFixed(2) + '%'],
    ['Biggest risk on one trade', B.riskMax == null ? '—' : B.riskMax.toFixed(2) + '%', W.riskMax == null ? '—' : W.riskMax.toFixed(2) + '%'],
    ['Trades with no stop loss', f0(B.noStop), f0(W.noStop)],
    ['Trades sized up (1.5× usual lots)', f0(B.sizeUp), f0(W.sizeUp)],
    ['Trades taken after a loss, same day', f0(B.afterLoss), f0(W.afterLoss)],
    ['Trades per day', f1(B.perDay), f1(W.perDay)],
    ['Most trades in one day', f1(B.maxDay), f1(W.maxDay)],
    ['Worst day, share of all losses', f0(B.worstShare), f0(W.worstShare)],
    ['Plan followed', f0(B.followed), f0(W.followed)],
    ['Days the account lasted', B.life == null ? '—' : Math.round(B.life), W.life == null ? '—' : Math.round(W.life)],
    ['Weekday that lost the most', B.topWeekday || '—', W.topWeekday || '—'],
  ];
  // each candidate: how much worse the blown accounts were (ratio or points), and the line to show
  const c = [];
  const ratio = (b, w) => (b != null && w != null && w > 0 ? b / w : null);
  const r1 = ratio(B.risk, W.risk);
  if (r1 && r1 >= 1.3) c.push([r1, `Risk: blown accounts risked <b>${B.risk.toFixed(2)}%</b> a trade, paid-out ones <b>${W.risk.toFixed(2)}%</b>. Keep risk at the paid-out size.`]);
  const r2 = ratio(B.perDay, W.perDay);
  if (r2 && r2 >= 1.3) c.push([r2, `Overtrading: <b>${B.perDay.toFixed(1)}</b> trades a day on blown accounts against <b>${W.perDay.toFixed(1)}</b>. Set a max trades per day.`]);
  if (B.afterLoss - W.afterLoss >= 8) c.push([1 + (B.afterLoss - W.afterLoss) / 25, `After a loss: <b>${Math.round(B.afterLoss)}%</b> of blown-account trades came after a losing trade that day (<b>${Math.round(W.afterLoss)}%</b> on paid-out). Stop for the day after a loss.`]);
  if (B.sizeUp - W.sizeUp >= 5) c.push([1 + (B.sizeUp - W.sizeUp) / 20, `Size: <b>${Math.round(B.sizeUp)}%</b> of blown-account trades were 1.5× your usual lots (<b>${Math.round(W.sizeUp)}%</b> on paid-out). Same size on every trade.`]);
  if (B.noStop - W.noStop >= 5) c.push([1 + (B.noStop - W.noStop) / 20, `No stop: <b>${Math.round(B.noStop)}%</b> of blown-account trades had no stop loss (<b>${Math.round(W.noStop)}%</b> on paid-out).`]);
  if (B.worstShare != null && W.worstShare != null && B.worstShare - W.worstShare >= 10) c.push([1 + (B.worstShare - W.worstShare) / 30, `One bad day: the worst day did <b>${Math.round(B.worstShare)}%</b> of the damage on blown accounts (<b>${Math.round(W.worstShare)}%</b> on paid-out). A daily loss limit would have saved them.`]);
  if (B.lastDayN != null && W.perDay && B.lastDayN >= W.perDay * 1.5) c.push([B.lastDayN / W.perDay, `The day they blew: <b>${B.lastDayN.toFixed(1)}</b> trades on average, your paid-out normal is <b>${W.perDay.toFixed(1)}</b>.`]);
  if (B.followed != null && W.followed != null && W.followed - B.followed >= 10) c.push([1 + (W.followed - B.followed) / 25, `Plan: you followed it on <b>${Math.round(B.followed)}%</b> of blown-account trades, <b>${Math.round(W.followed)}%</b> on paid-out.`]);
  if (W.winRate - B.winRate >= 8) c.push([1 + (W.winRate - B.winRate) / 40, `Win rate: <b>${Math.round(B.winRate)}%</b> on blown accounts, <b>${Math.round(W.winRate)}%</b> on paid-out. The setups taken were not the same quality.`]);
  if (B.topMistake && B.topMistake.pct >= 10) c.push([1.1, `Most common mistake on blown accounts: <b>${esc(B.topMistake.name)}</b> (${Math.round(B.topMistake.pct)}% of trades).`]);
  if (B.topWeekday) c.push([1.01, `<b>${B.topWeekday}</b> lost the most on blown accounts${W.topWeekday && W.topWeekday !== B.topWeekday ? ` (on paid-out it was ${W.topWeekday})` : ''}.`]);
  const lines = c.sort((a, b) => b[0] - a[0]).slice(0, 5).map((x) => x[1]);
  // mirror chart rows: label, blown value, worked value, unit, true when a higher number is worse
  const mirror = [
    ['Risk per trade', B.risk, W.risk, '%', true, 2],
    ['Trades a day', B.perDay, W.perDay, '', true, 1],
    ['Trades after a loss', B.afterLoss, W.afterLoss, '%', true, 0],
    ['No stop loss', B.noStop, W.noStop, '%', true, 0],
    ['Bigger lots', B.sizeUp, W.sizeUp, '%', true, 0],
    ['Worst day share', B.worstShare, W.worstShare, '%', true, 0],
    ['Win rate', B.winRate, W.winRate, '%', false, 0],
    ['Plan followed', B.followed, W.followed, '%', false, 0],
  ].filter((r) => r[1] != null && r[2] != null && (r[1] > 0 || r[2] > 0));
  return { B, W, rows, lines, mirror };
}


// ---------- visuals (HTML + inline SVG, no library) ----------
const DAY = 864e5;
const tOf = (d) => Date.parse(String(d).slice(0, 10) + 'T00:00:00Z');
const STCOL = { blown: '#f0464b', passed: '#26c6a0', payout: '#ff5a1f', ended: '#8a8a94', active: '#e8e8ec' };
const ENDMARK = { blown: '✕', passed: '✓', payout: '$', ended: '■', active: '' };

// one account's balance path as % of its start: [{t, p}]
function eqPath(trades) {
  const t = trades.filter((x) => x.close_time);
  if (!t.length) return [];
  const st = acctStats(t), start = st && st.start > 0 ? st.start : null;
  let run = 0;
  return t.map((x) => { run += Number(x.net) || 0; return { t: Date.parse(x.close_time.replace(' ', 'T') + (x.close_time.length <= 16 ? ':00Z' : 'Z')) || tOf(x.close_time), p: start ? (x.balance_after != null ? (Number(x.balance_after) - start) / start * 100 : run / start * 100) : null, m: run }; });
}

// timeline: money flow (spent vs payouts, step line) on top, one lifeline per account under it, same time axis
function journeyHtml(accts, entries, { money, label }) {
  const pts = [];
  accts.forEach((a) => { if (a.first_t) pts.push(tOf(a.first_t), tOf(a.last_t)); });
  entries.forEach((e) => pts.push(tOf(e.day)));
  if (!pts.length) return '';
  const now = tOf(new Date().toISOString());
  let t0 = Math.min(...pts), t1 = Math.max(now, ...pts);
  const pad = Math.max(2 * DAY, (t1 - t0) * 0.02); t0 -= pad; t1 += pad;
  const X = (t) => ((t - t0) / (t1 - t0)) * 100;
  // month ticks
  const ticks = []; const d = new Date(t0); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
  for (; d.getTime() < t1; d.setUTCMonth(d.getUTCMonth() + 1)) if (Math.abs(X(d.getTime()) - X(now)) > 5) ticks.push([X(d.getTime()), d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })]);
  const axis = `<div class="jy-axis">${ticks.map(([x, l]) => `<span style="left:${x.toFixed(2)}%">${l}</span>`).join('')}<span class="jy-now" style="left:${X(now).toFixed(2)}%">Today</span></div>`;
  const grid = `<div class="jy-grid" aria-hidden="true">${ticks.map(([x]) => `<i style="left:${x.toFixed(2)}%"></i>`).join('')}</div>`;

  // money flow: cumulative payouts minus spent, as a step line from 0
  const ev = [...entries].sort((a, b) => tOf(a.day) - tOf(b.day) || a.id - b.id);
  let flow = '';
  if (ev.length) {
    let cum = 0; const steps = [[t0, 0]];
    ev.forEach((e) => { steps.push([tOf(e.day), cum]); cum += e.kind === 'payout' ? e.amount : -e.amount; steps.push([tOf(e.day), cum]); });
    steps.push([t1, cum]);
    const lo = Math.min(0, ...steps.map((x) => x[1])), hi = Math.max(0, ...steps.map((x) => x[1]));
    const span = hi - lo || 1, Y = (v) => 8 + (1 - (v - lo) / span) * 84;
    const path = steps.map(([t, v], i) => `${i ? 'L' : 'M'}${X(t).toFixed(2)},${Y(v).toFixed(2)}`).join(' ');
    const area = `${path} L100,${Y(0).toFixed(2)} L0,${Y(0).toFixed(2)} Z`;
    const z = Y(0).toFixed(2);
    const coins = ev.map((e) => `<span class="jy-coin ${e.kind === 'payout' ? 'in' : 'out'}" style="left:${X(tOf(e.day)).toFixed(2)}%;top:${Y(e.kind === 'payout' ? Math.max(0, 0) : 0).toFixed(0)}%" title="${esc(e.day)} · ${KINDS[e.kind]} ${money(e.kind === 'payout' ? e.amount : -e.amount)}">${e.kind === 'payout' ? '$' : '−'}</span>`).join('');
    flow = `<div class="jy-flow">
      <div class="jy-lbl"><small>Money in and out</small><b class="${cum >= 0 ? 'pos' : 'neg'}">${money(cum)}</b></div>
      <div class="jy-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><clipPath id="jy-up"><rect x="0" y="0" width="100" height="${z}"/></clipPath><clipPath id="jy-dn"><rect x="0" y="${z}" width="100" height="${(100 - z).toFixed(2)}"/></clipPath></defs>
        <path d="${area}" fill="rgba(38,198,160,.22)" clip-path="url(#jy-up)"/><path d="${area}" fill="rgba(240,70,75,.2)" clip-path="url(#jy-dn)"/>
        <line x1="0" x2="100" y1="${z}" y2="${z}" stroke="rgba(255,255,255,.25)" stroke-dasharray="1 1" vector-effect="non-scaling-stroke"/>
        <path d="${path}" fill="none" stroke="#fff" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>${coins}
        <span class="jy-zero" style="top:${z}%">$0</span></div></div>`;
  }

  // lifelines
  const rows = accts.map((a) => {
    const name = `<span class="jy-dot" style="background:${STCOL[a.status]}"></span><span class="jy-nm">${label(a)}</span>`;
    const e = entries.filter((x) => x.account_number === a.account_number);
    const marks = e.map((x) => `<span class="jy-mk ${x.kind}" style="left:${X(tOf(x.day)).toFixed(2)}%" title="${esc(x.day)} · ${KINDS[x.kind]} ${money(x.kind === 'payout' ? x.amount : -x.amount)}">${x.kind === 'payout' ? '$' : ''}</span>`).join('');
    if (!a.first_t) return `<div class="jy-row st-${a.status}"><div class="jy-name">${name}</div><div class="jy-track">${marks}<span class="jy-none">No journal trades</span></div><div class="jy-v"></div></div>`;
    const a0 = tOf(a.first_t), a1 = a.ended ? tOf(a.last_t) + DAY : now;
    const left = X(a0), width = Math.max(1.2, X(a1) - left);
    const eq = (a.eq || []).filter((q) => q.p != null);
    let spark = '';
    if (eq.length > 1) {
      const lo = Math.min(0, ...eq.map((q) => q.p)), hi = Math.max(0, ...eq.map((q) => q.p)), sp = hi - lo || 1;
      const xs = (t) => Math.min(100, Math.max(0, ((t - a0) / Math.max(DAY, a1 - a0)) * 100));
      const ys = (p) => 12 + (1 - (p - lo) / sp) * 76;
      spark = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="100" y1="${ys(0).toFixed(1)}" y2="${ys(0).toFixed(1)}" stroke="rgba(255,255,255,.18)" vector-effect="non-scaling-stroke"/>
        <path d="M0,${ys(0).toFixed(1)} ${eq.map((q) => `L${xs(q.t).toFixed(2)},${ys(q.p).toFixed(1)}`).join(' ')}" fill="none" stroke="${STCOL[a.status]}" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;
    }
    const end = a.ended ? `<span class="jy-end" style="left:${(left + width).toFixed(2)}%;--c:${STCOL[a.status]}">${ENDMARK[a.status]}</span>` : '<span class="jy-live" aria-hidden="true"></span>';
    return `<a class="jy-row st-${a.status}" href="/journal?account=${encodeURIComponent(a.account_number)}"><div class="jy-name">${name}</div>
      <div class="jy-track"><div class="jy-bar" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%;--c:${STCOL[a.status]}">${spark}${a.ended ? '' : '<span class="jy-live" aria-hidden="true"></span>'}</div>${a.ended ? end : ''}${marks}</div>
      <div class="jy-v"><b class="${a.net > 0 ? 'pos' : a.net < 0 ? 'neg' : ''}">${money(a.net)}</b><small>${a.n} trades</small></div></a>`;
  }).join('');
  const legend = `<div class="jy-legend">${[['blown', 'Blown'], ['passed', 'Passed'], ['payout', 'Paid out'], ['active', 'Trading now']].map(([k, l]) => `<span><i style="background:${STCOL[k]}"></i>${l}</span>`).join('')}<span><em class="jy-mk payout">$</em>Payout</span><span><em class="jy-mk fee"></em>Fee or reset</span></div>`;
  return `${flow}<div class="jy-wrap">${grid}<div class="jy-rows">${rows}</div>${axis}</div>${legend}`;
}

// equity race: every account's balance in % of its start, by day of the account. Blown red, paid out orange, passed teal.
function raceHtml(accts) {
  const L = accts.filter((a) => (a.eq || []).some((q) => q.p != null) && a.status !== 'active' && a.status !== 'ended');
  if (!L.length) return '';
  let maxD = 1, lo = -10, hi = 10;
  L.forEach((a) => { const t0 = a.eq[0].t; a.eq.forEach((q) => { if (q.p == null) return; maxD = Math.max(maxD, (q.t - t0) / DAY); lo = Math.min(lo, q.p); hi = Math.max(hi, q.p); }); });
  lo = Math.floor(lo - 1); hi = Math.ceil(hi + 1);
  const X = (d) => (d / maxD) * 100, Y = (p) => (1 - (p - lo) / (hi - lo)) * 100;
  const lines = L.map((a) => { const t0 = a.eq[0].t; const pts = a.eq.filter((q) => q.p != null);
    return `<path d="M0,${Y(0).toFixed(2)} ${pts.map((q) => `L${X((q.t - t0) / DAY).toFixed(2)},${Y(q.p).toFixed(2)}`).join(' ')}" fill="none" stroke="${STCOL[a.status]}" stroke-width="${a.status === 'blown' ? 2 : 2.2}" stroke-opacity=".9" vector-effect="non-scaling-stroke"/>`; }).join('');
  const ends = L.map((a) => { const t0 = a.eq[0].t, q = a.eq.filter((x) => x.p != null).slice(-1)[0];
    return `<span class="rc-end" style="left:${X((q.t - t0) / DAY).toFixed(2)}%;top:${Y(q.p).toFixed(2)}%;--c:${STCOL[a.status]}">${ENDMARK[a.status]}</span>`; }).join('');
  const gl = (p, t, c) => (p > lo && p < hi ? `<div class="rc-gl ${c}" style="top:${Y(p).toFixed(2)}%"><span>${t}</span></div>` : '');
  return `<div class="rc"><div class="rc-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <rect x="0" y="${Y(-10).toFixed(2)}" width="100" height="${(100 - Y(-10)).toFixed(2)}" fill="rgba(240,70,75,.08)"/>
      <line x1="0" x2="100" y1="${Y(0).toFixed(2)}" y2="${Y(0).toFixed(2)}" stroke="rgba(255,255,255,.3)" vector-effect="non-scaling-stroke"/>${lines}</svg>
      ${gl(8, '+8% usual target', 'up')}${gl(-10, '−10% usual max loss', 'dn')}<span class="rc-y0" style="top:${Y(0).toFixed(2)}%">Start</span>${ends}</div>
    <div class="rc-x"><span>Day 1</span><span>Day ${Math.round(maxD)}</span></div></div>`;
}

// mirror chart: blown to the left, paid out / passed to the right, the worse side glows
function mirrorHtml(rows) {
  return `<div class="mr"><div class="mr-head"><span class="b">Blown</span><span></span><span class="w">Paid out / Passed</span></div>${rows.map(([l, b, w, u, highBad, dp]) => {
    const mx = Math.max(b, w) || 1, f = (v) => `${v.toFixed(dp)}${u}`;
    const bWorse = highBad ? b > w * 1.15 : b < w * 0.87;
    return `<div class="mr-row${bWorse ? ' hot' : ''}"><div class="mr-side b"><i style="width:${(b / mx * 100).toFixed(1)}%"></i><span>${f(b)}</span></div>
      <div class="mr-l">${l}</div><div class="mr-side w"><i style="width:${(w / mx * 100).toFixed(1)}%"></i><span>${f(w)}</span></div></div>`; }).join('')}</div>`;
}

// the last 10 trading days of each blown account: bars = trades that day, red = losing day, the last one is the day it blew
function blowDaysHtml(blown, normal, { label, money }) {
  if (!blown.length) return '';
  return `<div class="bd">${blown.map((a) => {
    const days = {};
    a.trades.forEach((x) => { const d = x.close_time.slice(0, 10); (days[d] ||= { n: 0, net: 0 }); days[d].n++; days[d].net += Number(x.net) || 0; });
    const keys = Object.keys(days).sort().slice(-10), mx = Math.max(4, ...keys.map((k) => days[k].n), normal || 0);
    const last = days[keys[keys.length - 1]];
    return `<div class="bd-card"><div class="bd-t"><span class="jy-nm">${label(a)}</span></div>
      <div class="bd-bars">${normal ? `<div class="bd-norm" style="bottom:${(normal / mx * 100).toFixed(1)}%"><span>your normal</span></div>` : ''}${keys.map((k, i) => `<i class="${days[k].net < 0 ? 'l' : 'g'}${i === keys.length - 1 ? ' last' : ''}" style="height:${(days[k].n / mx * 100).toFixed(1)}%" title="${k}: ${days[k].n} trades, ${money(days[k].net)}"></i>`).join('')}</div>
      <div class="bd-f"><span>Last 10 trading days</span><b class="${last.net < 0 ? 'neg' : ''}">Last day: ${last.n} trades · ${money(last.net)}</b></div></div>`; }).join('')}</div>`;
}

module.exports = function registerPropbook(app, { db, page, flash, requireUser, requireJournal, cleanAccount, scope, money, statusTag, acctLabel, platTag, LT }) {
  db.exec(`CREATE TABLE IF NOT EXISTS prop_money (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id        INTEGER NOT NULL,
    account_number TEXT NOT NULL,
    kind           TEXT NOT NULL,
    amount         REAL NOT NULL,
    day            TEXT NOT NULL,
    note           TEXT NOT NULL DEFAULT '',
    created_at     TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS prop_money_user ON prop_money (user_id, account_number)');
  const usd = (v) => money(v, 'USD');
  const cls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const fmtDay = (d) => (d ? new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
  const TCOLS = 'account_number, lots, sl, net, risk_pct, risk_money, balance_after, close_time, followed, mistakes';
  const shortName = (a) => (a.money_only ? `<span class="priv"><span class="priv-real">${esc(a.account_number)}</span><span class="priv-mask">Account ••${esc(String(a.account_number).slice(-2))}</span></span>`
    : `<span class="priv"><span class="priv-real">${esc(a.broker ? String(a.broker).split(/[-\s]/)[0] : 'Account')} ${esc(a.account_number)}</span><span class="priv-mask">${esc(a.broker ? String(a.broker).split(/[-\s]/)[0] : 'Account')} ••${esc(String(a.account_number).slice(-2))}</span></span>`);

  app.get('/journal/accounts', requireUser, requireJournal, (req, res) => {
    const u = req.user;
    const { accts } = scope(req);
    const list = accts.filter((a) => a.account_number !== LT.MANUAL);
    const entries = db.prepare('SELECT * FROM prop_money WHERE user_id = ? ORDER BY day DESC, id DESC').all(u.id);
    const byAcct = {};
    entries.forEach((e) => { (byAcct[e.account_number] ||= []).push(e); });
    // accounts that only have money entries (bought, never journaled) get a row too
    const known = new Set(list.map((a) => a.account_number));
    const extra = Object.keys(byAcct).filter((n) => !known.has(n)).map((n) => ({ account_number: n, n: 0, net: 0, status: 'active', ended: false, money_only: true }));
    const rows = [...list, ...extra];
    const spent = entries.filter((e) => e.kind !== 'payout').reduce((s, e) => s + e.amount, 0);
    const paid = entries.filter((e) => e.kind === 'payout').reduce((s, e) => s + e.amount, 0);
    const nPay = entries.filter((e) => e.kind === 'payout').length;
    const count = (k) => rows.filter((a) => a.status === k).length;
    const blownN = count('blown'), passedN = count('passed'), payoutN = count('payout');
    const decided = blownN + passedN + payoutN;

    // blown vs worked
    const tradesOf = (a) => (a.trades ||= db.prepare(`SELECT ${TCOLS} FROM journal_trades WHERE user_id = ? AND account_number = ? ORDER BY close_time`).all(u.id, a.account_number));
    list.forEach((a) => { a.eq = eqPath(tradesOf(a)); });
    const blownL = list.filter((a) => a.status === 'blown'), okL = list.filter((a) => a.status === 'passed' || a.status === 'payout');
    const C = compare(blownL.map(tradesOf), okL.map(tradesOf));
    // timeline order: active first, then by start date
    const tl = [...rows].sort((a, b) => (a.status === 'active') - (b.status === 'active') || String(a.first_t || '9').localeCompare(String(b.first_t || '9')));
    const journey = journeyHtml(tl, entries, { money: usd, label: shortName });

    const acctOpts = rows.map((a) => `<option value="${esc(a.account_number)}">${esc(a.broker || '')}</option>`).join('');
    const rowHtml = rows.map((a) => {
      const e = byAcct[a.account_number] || [];
      const cost = e.filter((x) => x.kind !== 'payout').reduce((s, x) => s + x.amount, 0), pay = e.filter((x) => x.kind === 'payout').reduce((s, x) => s + x.amount, 0);
      const name = a.money_only ? `<span class="priv"><span class="priv-real">${esc(a.account_number)}</span><span class="priv-mask">Account ••${esc(String(a.account_number).slice(-2))}</span></span>` : platTag(a) + acctLabel(a);
      return `<details class="pb-row st-${a.status}"><summary>
        <span class="pb-a">${statusTag(a) || '<span class="tag st st-active">Active</span>'}<b>${name}</b><small class="muted">${a.money_only ? 'No journal trades' : `${a.n} trades · ${fmtDay(a.first_t)} – ${fmtDay(a.last_t)}`}</small></span>
        <span class="pb-c"><small>Cost</small><b>${cost ? usd(-cost) : '—'}</b></span>
        <span class="pb-c"><small>Payouts</small><b class="${pay ? 'pos' : ''}">${pay ? usd(pay) : '—'}</b></span>
        <span class="pb-c"><small>Net</small><b class="${cls(pay - cost)}">${cost || pay ? usd(pay - cost) : '—'}</b></span>
        <span class="pb-c pb-t"><small>Trading P&amp;L</small><b class="${cls(a.net)}">${a.money_only ? '—' : money(a.net, a.cur)}</b></span></summary>
        <div class="pb-body">${e.length ? `<table class="pb-e"><tbody>${e.map((x) => `<tr><td class="muted">${fmtDay(x.day)}</td><td>${KINDS[x.kind]}${x.note ? ` <span class="muted small">· ${esc(x.note)}</span>` : ''}</td>
          <td class="right ${x.kind === 'payout' ? 'pos' : 'neg'}">${usd(x.kind === 'payout' ? x.amount : -x.amount)}</td>
          <td class="right"><form method="post" action="/journal/accounts/money/${x.id}/delete" class="inline"><button class="small secondary" aria-label="Remove">✕</button></form></td></tr>`).join('')}</tbody></table>` : '<p class="muted small">No cost or payout added yet.</p>'}
          ${a.money_only ? '' : `<a class="small" href="/journal?account=${encodeURIComponent(a.account_number)}">Open in the journal ›</a>`}</div></details>`;
    }).join('');

    const cmpHtml = C.B && C.W ? `<section class="card pb-cmp">
        <div class="row between"><h2>Blown vs Paid out</h2><span class="muted small">${C.B.accounts} blown · ${C.W.accounts} passed or paid out</span></div>
        <div class="pb-vis">
          <div><h3 class="pb-h">How each account's balance moved</h3>${raceHtml(list)}</div>
          <div><h3 class="pb-h">Habits side by side</h3>${mirrorHtml(C.mirror)}<p class="muted small pb-key"><span class="pb-hot"></span> where the blown accounts were worse</p></div>
        </div>
        <h3 class="pb-h">The last 10 days of each blown account</h3>
        ${blowDaysHtml(blownL, C.W.perDay, { label: shortName, money: usd })}
        ${C.lines.length ? `<ol class="pb-lines">${C.lines.slice(0, 3).map((l) => `<li>${l}</li>`).join('')}</ol>` : ''}
      </section>` : `<section class="card pb-cmp"><h2>Blown vs Paid out</h2>
        <p class="muted">Mark at least one account <b>Blown</b> and one <b>Passed</b> or <b>Paid out</b> (on the journal, under the account tabs). Then this shows the balance of every account, your habits side by side and the days before each account blew.</p></section>`;

    page(req, res, 'Prop accounts', `
    <div class="row between page-head"><h1>Prop accounts</h1>
      <span class="head-btns"><button type="button" class="small secondary priv-toggle" aria-pressed="false">Hide private info</button></span></div>
    <section class="card pb-money">
      <div class="pb-tiles">
        <div><small>Spent on accounts</small><b class="neg">${usd(-spent)}</b><span class="muted small">fees and resets</span></div>
        <div><small>Payouts received</small><b class="pos">${usd(paid)}</b><span class="muted small">${nPay} payout${nPay === 1 ? '' : 's'}</span></div>
        <div><small>Net</small><b class="${cls(paid - spent)}">${usd(paid - spent)}</b><span class="muted small">payouts minus spent</span></div>
        <div><small>Return</small><b class="${paid >= spent ? 'pos' : 'neg'}">${spent ? (paid / spent).toFixed(2) + '×' : '—'}</b><span class="muted small">${spent ? `every $1 spent gave $${(paid / spent).toFixed(2)}` : 'add a fee to see it'}</span></div>
      </div>
      <p class="pb-sum muted small"><b>${rows.length}</b> account${rows.length === 1 ? '' : 's'} · <b class="neg">${blownN}</b> blown · <b>${passedN}</b> passed · <b class="pos">${payoutN}</b> paid out${decided ? ` · success rate <b>${Math.round((passedN + payoutN) / decided * 100)}%</b>` : ''}${nPay && spent ? ` · cost per payout <b>${usd(spent / nPay).replace('+', '')}</b>` : ''}</p>
      <form method="post" action="/journal/accounts/money" class="pb-add">
        <label>Account<input name="account" list="pb-accts" required maxlength="40" placeholder="Account number"></label>
        <datalist id="pb-accts">${acctOpts}</datalist>
        <label>What<select name="kind">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
        <label>Amount (USD)<input name="amount" type="number" step="0.01" min="0.01" required placeholder="99"></label>
        <label>Date<input name="day" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label>
        <label class="pb-note">Note<input name="note" maxlength="60" placeholder="e.g. FundedNext 25k Stellar"></label>
        <button class="small">Add</button>
      </form>
    </section>
    ${journey ? `<section class="card pb-jy"><div class="row between"><h2>Your prop journey</h2><span class="muted small">Every account on one timeline</span></div>${journey}</section>` : ''}
    ${cmpHtml}
    <section class="card pb-list"><div class="row between"><h2>Accounts</h2><span class="muted small">Tap an account to see its costs and payouts</span></div>
      ${rowHtml || '<p class="muted">No accounts yet.</p>'}</section>`);
  });

  app.post('/journal/accounts/money', requireUser, requireJournal, (req, res) => {
    const num = cleanAccount(req.body.account), kind = String(req.body.kind || ''), amount = Math.round(Number(req.body.amount) * 100) / 100;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(req.body.day || '') ? req.body.day : new Date().toISOString().slice(0, 10);
    if (!num || !KINDS[kind] || !(amount > 0 && amount < 1e7)) { flash(req, 'error', 'Pick an account, what it was and an amount.'); return res.redirect('/journal/accounts'); }
    db.prepare('INSERT INTO prop_money (user_id, account_number, kind, amount, day, note) VALUES (?, ?, ?, ?, ?, ?)')
      .run(req.user.id, num, kind, amount, day, String(req.body.note || '').trim().slice(0, 60));
    if (kind === 'payout' && !db.prepare('SELECT 1 FROM journal_acct_status WHERE user_id = ? AND account_number = ?').get(req.user.id, num)
      && db.prepare('SELECT 1 FROM journal_trades WHERE user_id = ? AND account_number = ? LIMIT 1').get(req.user.id, num)) {
      db.prepare("INSERT INTO journal_acct_status (user_id, account_number, status) VALUES (?, ?, 'payout')").run(req.user.id, num);   // a payout marks the account Paid out
    }
    flash(req, 'ok', `${KINDS[kind]} of $${amount.toFixed(2)} added to account ${num}.`);
    res.redirect('/journal/accounts');
  });
  app.post('/journal/accounts/money/:id/delete', requireUser, requireJournal, (req, res) => {
    db.prepare('DELETE FROM prop_money WHERE id = ? AND user_id = ?').run(Number(req.params.id) || 0, req.user.id);
    res.redirect('/journal/accounts');
  });
};
module.exports.compare = compare;
module.exports.viz = { journeyHtml, raceHtml, mirrorHtml, blowDaysHtml };
