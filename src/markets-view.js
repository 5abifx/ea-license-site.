// Insights > Markets: how the same trader does in each market (Gold, NQ, BTC ...), from src/symbol-group.js.
// "Trade only these" chart (public/markets.js), a card per market, market x session, and the days one market dragged a green day down.
const SG = require('./symbol-group');
const { esc } = require('./views');

const cls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const fR = (v) => (v === null || v === undefined ? '—' : `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}R`);
const SESS = ['Asia', 'London', 'NY AM', 'NY PM', 'After hours'];

// cumulative line of a list of nets as an SVG path in a w x h box
function spark(nets, w = 220, h = 46) {
  if (nets.length < 2) return '';
  let c = 0; const pts = [0, ...nets.map((v) => (c += v))];
  const lo = Math.min(...pts), hi = Math.max(...pts), sp = hi - lo || 1;
  const xy = pts.map((v, i) => [(i / (pts.length - 1)) * w, h - 3 - ((v - lo) / sp) * (h - 6)]);
  const d = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('');
  const zero = h - 3 - ((0 - lo) / sp) * (h - 6);
  return `<svg class="mkx-spark ${cls(c)}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <line x1="0" x2="${w}" y1="${zero.toFixed(1)}" y2="${zero.toFixed(1)}" class="z"/><path d="${d}L${w},${h}L0,${h}Z" class="a"/><path d="${d}" class="l"/></svg>`;
}

function verdict(s) {
  if (s.n < 8) return ['few', 'Few trades yet'];
  if (s.net < 0) return ['leak', 'Costing you'];
  if (s.pf !== null && s.pf >= 1.3) return ['edge', 'Your edge'];
  return ['flat', 'About even'];
}

function marketsHtml(rows, { money, cur, sessionOf, periodLabel }) {
  const M = SG.stats(rows);
  if (!rows.length) return '<section class="card"><p class="muted">No trades in this period.</p></section>';
  if (M.length < 2) {
    return `<section class="card"><h2>Markets</h2><p class="muted">All ${rows.length} trades in this period are ${esc(M[0].label)}. Trade a second market (gold, NQ, ES, BTC ...) and this page compares them.</p></section>`;
  }
  const all = rows.reduce((a, t) => a + (Number(t.net) || 0), 0);
  const best = M.slice().sort((a, b) => b.net - a.net)[0], worst = M.slice().sort((a, b) => a.net - b.net)[0];
  const gross = M.filter((m) => m.net > 0).reduce((a, m) => a + m.net, 0);

  // one line that says it all
  const head = worst.net < 0
    ? `<b>${esc(best.label)}</b> made ${best.net > 0 && gross ? `${Math.round((best.net / gross) * 100)}% of your profit` : money(best.net)}. <b>${esc(worst.label)}</b> cost you <b class="neg">${money(worst.net)}</b>: without it this period ends <b class="${cls(all - worst.net)}">${money(all - worst.net)}</b> instead of <b class="${cls(all)}">${money(all)}</b>.`
    : `Every market made money this period. <b>${esc(best.label)}</b> led with <b class="pos">${money(best.net)}</b>.`;

  // the chart data: day, market, net (client side)
  const data = JSON.stringify({ cur, m: M.map((m) => ({ k: m.key, l: m.label, n: m.net })),
    t: rows.map((t) => [String(t.close_time || '').slice(0, 10), SG.group(t.symbol).key, Math.round((Number(t.net) || 0) * 100) / 100, t.r === null || t.r === undefined || t.r === '' ? null : Number(t.r)]) }).replace(/</g, '\\u003c');

  const only = `<section class="card mkx-only" id="mkx">
    <div class="row between"><h2>Trade only these</h2><button type="button" class="small secondary" data-mkx-reset hidden>All markets</button></div>
    <p class="muted small">Tap markets off and on. The orange line is your ${esc(periodLabel.toLowerCase())} with only the markets you keep, the grey line is what really happened. Your journal does not change.</p>
    <div class="mkx-chips" role="group" aria-label="Markets">${M.map((m) => `<button type="button" class="mkx-chip ${cls(m.net)}" data-k="${m.key}" aria-pressed="true"><b>${esc(m.label)}</b><span>${money(m.net)}</span></button>`).join('')}</div>
    <div class="mkx-chart"><svg viewBox="0 0 800 220" preserveAspectRatio="none" aria-label="Equity with only the picked markets"></svg></div>
    <div class="mkx-nums"></div>
    <script id="mkx-data" type="application/json">${data}</script><script src="/markets.js" defer></script></section>`;

  // a card per market
  const cards = `<div class="mkx-grid">${M.map((m) => {
    const tr = rows.filter((t) => SG.group(t.symbol).key === m.key);
    const buy = tr.filter((t) => t.side !== 'SELL').reduce((a, t) => a + (Number(t.net) || 0), 0), sell = m.net - buy;
    const wins = tr.filter((t) => t.net > 0), losses = tr.filter((t) => t.net < 0);
    const aw = wins.length ? wins.reduce((a, t) => a + t.net, 0) / wins.length : null, al = losses.length ? losses.reduce((a, t) => a + t.net, 0) / losses.length : null;
    const [vk, vl] = verdict(m);
    return `<article class="mkx-card ${vk}">
      <div class="row between"><h3>${esc(m.label)}</h3><span class="mkx-v ${vk}">${vl}</span></div>
      <small class="muted" title="${esc(m.syms.join(', '))}">${esc(m.syms.slice(0, 3).join(' · '))}${m.syms.length > 3 ? ' …' : ''}</small>
      <div class="mkx-big"><b class="${cls(m.net)}">${money(m.net)}</b><span class="${m.rSum === null ? '' : cls(m.rSum)}">${fR(m.rSum)}</span></div>
      ${spark(m.nets)}
      <dl class="mkx-dl"><div><dt>Trades</dt><dd>${m.n}</dd></div><div><dt>Win rate</dt><dd>${Math.round((m.w / m.n) * 100)}%</dd></div>
        <div><dt>Profit factor</dt><dd>${m.pf === null ? '—' : m.pf.toFixed(2)}</dd></div><div><dt>Avg win / loss</dt><dd>${aw === null || al === null ? '—' : `${(aw / -al).toFixed(2)}×`}</dd></div></dl>
      <div class="mkx-side"><span>Buys <b class="${cls(buy)}">${money(buy)}</b></span><span>Sells <b class="${cls(sell)}">${money(sell)}</b></span></div>
    </article>`; }).join('')}</div>`;

  // market x session (New York time)
  const cell = {};
  rows.forEach((t) => { const k = `${SG.group(t.symbol).key}|${sessionOf(t)}`; const c = (cell[k] ||= { n: 0, net: 0 }); c.n++; c.net += Number(t.net) || 0; });
  const used = SESS.filter((s) => M.some((m) => cell[`${m.key}|${s}`]));
  const mx = Math.max(1, ...Object.values(cell).map((c) => Math.abs(c.net)));
  const grid = `<section class="card"><h2>Where each market works <span class="muted small">New York sessions</span></h2>
    <div class="mkx-tbl" style="--cols:${used.length}"><span></span>${used.map((s) => `<span class="h">${s}</span>`).join('')}
    ${M.map((m) => `<span class="rl">${esc(m.label)}</span>${used.map((s) => { const c = cell[`${m.key}|${s}`];
      return c ? `<span class="c ${cls(c.net)}" style="--a:${(0.08 + (Math.abs(c.net) / mx) * 0.4).toFixed(2)}" title="${c.n} trade${c.n > 1 ? 's' : ''}"><b>${money(c.net)}</b><small>${c.n}</small></span>` : '<span class="c none">—</span>'; }).join('')}`).join('')}</div></section>`;

  // days a losing market pulled a winning market's day down
  const days = {};
  rows.forEach((t) => { const d = String(t.close_time || '').slice(0, 10); const g = SG.group(t.symbol); const x = ((days[d] ||= {})[g.key] ||= { l: g.label, net: 0 }); x.net += Number(t.net) || 0; });
  const drag = Object.entries(days).filter(([, g]) => { const v = Object.values(g); return v.length > 1 && v.some((x) => x.net > 0) && v.some((x) => x.net < 0); })
    .sort((a, b) => b[0].localeCompare(a[0]));
  const cost = drag.reduce((a, [, g]) => a + Object.values(g).filter((x) => x.net < 0).reduce((s, x) => s + x.net, 0), 0);
  const flipped = drag.filter(([, g]) => Object.values(g).reduce((s, x) => s + x.net, 0) < 0).length;
  const dragHtml = !drag.length ? '' : `<section class="card"><h2>Days one market pulled you down</h2>
    <p class="mk-foot">On <b>${drag.length}</b> day${drag.length > 1 ? 's' : ''} one market won while another lost${flipped ? `, and <b>${flipped}</b> of them ended red because of it` : ''}. The losing markets on those days cost <b class="neg">${money(cost)}</b>.</p>
    <div class="mkx-days">${drag.slice(0, 6).map(([d, g]) => { const v = Object.values(g).sort((a, b) => b.net - a.net), tot = v.reduce((s, x) => s + x.net, 0);
      return `<div class="mkx-day"><span class="d">${new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>
        <span class="g">${v.map((x) => `<i class="${cls(x.net)}">${esc(x.l)} ${money(x.net)}</i>`).join('')}</span><b class="${cls(tot)}">${money(tot)}</b></div>`; }).join('')}</div></section>`;

  return `<link rel="stylesheet" href="/markets.css">
    <section class="card mkx-head"><p>${head}</p></section>
    ${only}${cards}${grid}${dragHtml}`;
}

module.exports = { marketsHtml };
