// Prop accounts page visuals (owner picked the Higgsfield concepts, 2026-11-30): 1 cockpit ring, 2 stamped account cards,
// 3 prop journey (profit line + one lane per account), 4 Blown VS Paid out gauges + the last 10 days before accounts blew.
// Plain HTML + inline SVG; styles in public/fit.css (.pv-*).
const { esc } = require('./views');

const DAY = 864e5;
const tOf = (d) => Date.parse(String(d).slice(0, 10) + 'T00:00:00Z');
const COL = { blown: '#f0464b', passed: '#26c6a0', payout: '#ffb020', ended: '#8a8a94', active: '#e8e8ec' };
const IC = {   // 24x24 stroke icons
  coins: '<ellipse cx="9" cy="6" rx="6" ry="2.5"/><path d="M3 6v4c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V6M3 10v4c0 1.4 2.7 2.5 6 2.5M15 12.5c3.3 0 6 1.1 6 2.5s-2.7 2.5-6 2.5-6-1.1-6-2.5 2.7-2.5 6-2.5zM9 15v3c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-3"/>',
  wallet: '<path d="M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 7l12-3v3M16 13.5h2"/>',
  stack: '<path d="M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/>',
  x: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
  dollar: '<circle cx="12" cy="12" r="9"/><path d="M14.8 9.2c-.5-.9-1.6-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2s1.2 1.7 2.8 2 2.8.8 2.8 2-1.2 2-2.8 2c-1.3 0-2.4-.6-2.9-1.5M12 6.5v11"/>',
  risk: '<path d="M12 3l9 5-9 5-9-5zM3 12l9 5 9-5"/>',
  candles: '<path d="M6 3v4M6 15v6M18 3v6M18 17v4M12 5v3M12 16v3"/><rect x="4" y="7" width="4" height="8" rx="1"/><rect x="10" y="8" width="4" height="8" rx="1"/><rect x="16" y="9" width="4" height="8" rx="1"/>',
  down: '<path d="M4 6l6 6 4-4 6 7M20 15v-5M20 15h-5"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.6 8-8 9-4.4-1-8-4-8-9V6z"/><path d="M12 7l-2 4 3 1-2 4"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 21h8M9 17h6"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8" r="1.5"/>',
  live: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/>',
};
const ic = (k, s = 18) => `<svg class="pv-ic" viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k]}</svg>`;
const STAMP = { blown: ['x', 'Blown'], passed: ['check', 'Passed'], payout: ['dollar', 'Paid out'], ended: ['x', 'Ended'], active: ['live', 'Trading'] };
const sizeOf = (start) => (start > 0 ? `$${start >= 1000 ? Math.round(start / 1000) + 'K' : Math.round(start)}` : '');
const firmOf = (a) => (a.broker ? String(a.broker).split(/[-\s]/)[0] : 'Account');

// 1. hero: spent tile, ring with the net result, payouts tile, then the count chips
function heroHtml({ spent, paid, nFee, nReset, nPay, counts, money }) {
  const net = paid - spent, tot = spent + paid, share = tot ? paid / tot : 0;
  const R = 92, C = 2 * Math.PI * R, gap = tot && share > 0 && share < 1 ? 6 : 0;
  const tealLen = Math.max(0, share * C - gap), redLen = Math.max(0, (1 - share) * C - gap);
  const ring = `<svg class="pv-ring-svg" viewBox="0 0 220 220" aria-hidden="true">
    <defs><linearGradient id="pv-g-red" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff5a1f"/><stop offset="1" stop-color="#f0464b"/></linearGradient>
    <linearGradient id="pv-g-teal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5fffd2"/><stop offset="1" stop-color="#26c6a0"/></linearGradient></defs>
    <circle cx="110" cy="110" r="${R}" fill="none" stroke="rgba(255,255,255,.06)" stroke-width="14"/>
    ${tot ? `<circle class="pv-arc red" cx="110" cy="110" r="${R}" fill="none" stroke="url(#pv-g-red)" stroke-width="14" stroke-linecap="round" stroke-dasharray="${redLen.toFixed(1)} ${C.toFixed(1)}" transform="rotate(${(-90 + share * 360 + (gap / C) * 180).toFixed(2)} 110 110)"/>
    <circle class="pv-arc teal" cx="110" cy="110" r="${R}" fill="none" stroke="url(#pv-g-teal)" stroke-width="14" stroke-linecap="round" stroke-dasharray="${tealLen.toFixed(1)} ${C.toFixed(1)}" transform="rotate(${(-90 + (gap / C) * 180).toFixed(2)} 110 110)"/>` : ''}</svg>`;
  const chip = (k, n, l, c) => `<div class="pv-chip" style="--c:${c}">${ic(k, 20)}<b>${n}</b><small>${l}</small></div>`;
  return `<section class="pv-hero">
    <div class="pv-glow" aria-hidden="true"></div>
    <div class="pv-tile out">${ic('coins', 26)}<div><small>Spent</small><b>${money(spent).replace('+', '').replace('.00', '')}</b><span>${nFee} fee${nFee === 1 ? '' : 's'}${nReset ? ` · ${nReset} reset${nReset === 1 ? '' : 's'}` : ''}</span></div></div>
    <div class="pv-ring">${ring}<div class="pv-ring-in">${ic('stack', 22)}<small>Net result</small><b class="${net >= 0 ? 'pos' : 'neg'}">${money(net)}</b>
      <span class="pv-pill">${spent ? `${(paid / spent).toFixed(2)}× return` : 'Add your fees'}</span></div></div>
    <div class="pv-tile in">${ic('wallet', 26)}<div><small>Payouts</small><b>${money(paid).replace('+', '').replace('.00', '')}</b><span>${nPay} payout${nPay === 1 ? '' : 's'}</span></div></div>
    <div class="pv-chips">${chip('stack', counts.all, 'Accounts', '#e8e8ec')}${chip('check', counts.passed, 'Passed', COL.passed)}${chip('dollar', counts.payout, 'Paid out', COL.payout)}${chip('x', counts.blown, 'Blown', COL.blown)}
      ${counts.decided ? chip('target', Math.round(counts.ok / counts.decided * 100) + '%', 'Success rate', '#ff5a1f') : ''}</div>
  </section>`;
}

// 2. account cards: firm, size, the balance curve in % and a big stamp
function cardsHtml(accts, { money, payOf }) {
  return `<div class="pv-cards">${accts.map((a) => {
    const st = a.status, [sic, sl] = STAMP[st] || STAMP.active, c = COL[st] || COL.active;
    // balance in % of the start when the EA sent balances, else the running P&L in money
    const pct = (a.eq || []).some((q) => q.p != null);
    const eq = (a.eq || []).map((q) => ({ p: pct ? q.p : q.m })).filter((q) => q.p != null);
    const axl = (v) => (pct ? `${v > 0 ? '+' : ''}${v.toFixed(0)}%` : money(v).replace('.00', ''));
    let chart = '<div class="pv-nochart">No journal trades</div>';
    if (eq.length > 1) {
      const lo = Math.min(0, ...eq.map((q) => q.p)), hi = Math.max(0, ...eq.map((q) => q.p)), sp = hi - lo || 1;
      const X = (i) => (i / (eq.length - 1)) * 100, Y = (p) => 6 + (1 - (p - lo) / sp) * 88;
      const line = `M0,${Y(0).toFixed(1)} ` + eq.map((q, i) => `L${X(i).toFixed(2)},${Y(q.p).toFixed(1)}`).join(' ');
      const id = 'pvc' + String(a.account_number).replace(/\W/g, '');
      chart = `<div class="pv-chart"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".35"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs>
        <line x1="0" x2="100" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="rgba(255,255,255,.14)" stroke-dasharray="2 2" vector-effect="non-scaling-stroke"/>
        <path d="${line} L100,100 L0,100 Z" fill="url(#${id})"/>
        <path d="${line}" fill="none" stroke="${c}" stroke-width="2" vector-effect="non-scaling-stroke" style="filter:drop-shadow(0 0 4px ${c})"/></svg>
        <span class="pv-ax t">${axl(hi)}</span><span class="pv-ax b">${axl(lo)}</span></div>`;
    }
    const pay = payOf(a);
    return `<a class="pv-card st-${st}" style="--c:${c}" href="${a.money_only ? '#pv-money' : `/journal?account=${encodeURIComponent(a.account_number)}`}">
      <div class="pv-card-h"><b>${esc(firmOf(a))}</b><span>${sizeOf(a.start)}<small>${a.start ? 'account' : ''}</small></span></div>
      <div class="pv-card-n"><span class="priv"><span class="priv-real">${esc(a.account_number)}</span><span class="priv-mask">••${esc(String(a.account_number).slice(-2))}</span></span>${a.n ? ` · ${a.n} trades` : ''}</div>
      ${chart}
      <div class="pv-stamp">${ic(sic, 22)}<b>${sl}</b>${st === 'payout' && pay ? `<small>${money(pay).replace('+', '')}</small>` : ''}</div></a>`;
  }).join('')}</div>`;
}

// 3. prop journey (quiet, like "Why accounts blew"): a white money line (fees down, payouts up, only payouts labelled),
// then one thin grey lane per account on the same dates. Orange only marks a blown account.
function journeyHtml(accts, entries, { money, counts, payOf }) {
  const now = tOf(new Date().toISOString());
  const pts = [];
  accts.forEach((a) => { if (a.first_t) pts.push(tOf(a.first_t), tOf(a.last_t)); });
  entries.forEach((e) => pts.push(tOf(e.day)));
  if (!pts.length) return '';
  let t0 = Math.min(...pts), t1 = Math.max(now, ...pts);
  const pad = Math.max(2 * DAY, (t1 - t0) * 0.03); t0 -= pad; t1 += pad;
  const X = (t) => ((t - t0) / (t1 - t0)) * 100;
  const ev = [...entries].sort((a, b) => tOf(a.day) - tOf(b.day) || a.id - b.id);
  let cum = 0; const P = [[t0, 0]];
  ev.forEach((e) => { cum += e.kind === 'payout' ? e.amount : -e.amount; P.push([tOf(e.day), cum, e]); });
  P.push([t1, cum]);
  const lo = Math.min(0, ...P.map((p) => p[1])), hi = Math.max(0, ...P.map((p) => p[1])), sp = (hi - lo) || 1;
  const Y = (v) => 12 + (1 - (v - lo) / sp) * 76, z = Y(0);
  const d = P.map(([t, v], i) => `${i ? 'L' : 'M'}${X(t).toFixed(2)},${Y(v).toFixed(2)}`).join(' ');
  const short = (v) => money(v).replace('.00', '');
  const dots = P.filter((p) => p[2]).map(([t, v, e]) => `<span class="pj-dot ${e.kind === 'payout' ? 'in' : 'out'}" style="left:${X(t).toFixed(2)}%;top:${Y(v).toFixed(2)}%" title="${esc(e.day)} · ${short(e.kind === 'payout' ? e.amount : -e.amount)}">${e.kind === 'payout' ? `<em>${short(e.amount)}</em>` : ''}</span>`).join('');
  const ticks = []; const dt = new Date(t0); dt.setUTCDate(1);
  for (dt.setUTCMonth(dt.getUTCMonth() + 1); dt.getTime() < t1; dt.setUTCMonth(dt.getUTCMonth() + 1)) ticks.push(dt.getTime());
  const axis = ticks.filter((t) => Math.abs(X(t) - X(now)) > 5).map((t) => `<span style="left:${X(t).toFixed(2)}%">${new Date(t).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })}</span>`).join('') + `<span class="now" style="left:${X(now).toFixed(2)}%">Today</span>`;
  const MARK = { blown: ['x', 'Blown'], passed: ['check', 'Passed'], payout: ['dollar', 'Paid out'], ended: ['x', 'Ended'], active: ['', 'Trading'] };
  const lanes = accts.filter((a) => a.first_t).map((a) => {
    const s = X(tOf(a.first_t)), e = a.ended ? X(tOf(a.last_t) + DAY) : X(now), st = MARK[a.status] ? a.status : 'active';
    const pay = st === 'payout' && payOf ? payOf(a) : 0;
    return `<a class="pj-lane st-${st}" href="/journal?account=${encodeURIComponent(a.account_number)}">
      <span class="pj-n"><b>${esc(firmOf(a))}</b><small>${sizeOf(a.start) || ''}</small></span>
      <span class="pj-t"><i style="left:${s.toFixed(2)}%;width:${Math.max(0.6, e - s).toFixed(2)}%"></i><u style="left:${s.toFixed(2)}%"></u>
        <span class="pj-end" style="left:${e.toFixed(2)}%">${MARK[st][0] ? ic(MARK[st][0], 14) : ''}</span></span>
      <span class="pj-r">${MARK[st][1]}${pay ? ` <b>${short(pay)}</b>` : ''}</span></a>`;
  }).join('');
  return `<section class="pv-jy pj">
    <div class="pj-h"><div><small class="pq-k">Your prop journey</small><h2>Money in and out</h2>
      <p>${counts.all} account${counts.all === 1 ? '' : 's'} · ${counts.passed} passed · ${counts.payout} paid out · ${counts.blown} blown</p></div>
      <div class="pj-big"><b>${money(cum)}</b><small>after every fee and payout</small></div></div>
    ${ev.length ? `<div class="pj-chart"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="pj-a" x1="0" y1="0" x2="0" y2="100" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity=".14"/><stop offset="${z.toFixed(2)}" stop-color="#fff" stop-opacity=".02"/><stop offset="1" stop-color="#fff" stop-opacity=".06"/></linearGradient></defs>
        <line x1="0" x2="100" y1="${z.toFixed(2)}" y2="${z.toFixed(2)}" stroke="rgba(255,255,255,.2)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>
        <path d="${d} L100,${z.toFixed(2)} L0,${z.toFixed(2)} Z" fill="url(#pj-a)"/>
        <path d="${d}" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>
        <span class="pj-zero" style="top:${z.toFixed(2)}%">$0</span>${dots}</div>` : ''}
    <div class="pj-axis">${axis}</div>
    <div class="pj-lanes">${lanes}</div>
    <div class="pj-key"><span><i class="ln"></i>Money in and out</span><span><i class="fee"></i>Fee or reset</span><span><i class="pay"></i>Payout</span><span><i class="bl"></i>Blown</span></div>
  </section>`;
}

// 4. Why accounts blew (owner: "too many colours" -> quiet version): black, white and grey, one orange accent for the blown side.
// Four metric tiles (blown value big, paid-out value small, how much worse), the last 10 days before the accounts blew, 3 fixes.
function versusHtml(C, blownAccts) {
  const M = [['risk', 'Risk per trade', C.B.risk, C.W.risk, (v) => v.toFixed(1) + '%', 'x', true],
    ['candles', 'Trades a day', C.B.perDay, C.W.perDay, (v) => v.toFixed(1), 'x', true],
    ['down', 'Trades after a loss', C.B.afterLoss, C.W.afterLoss, (v) => Math.round(v) + '%', 'pt', true],
    ['target', 'Win rate', C.B.winRate, C.W.winRate, (v) => Math.round(v) + '%', 'pt', false]].filter((m) => m[2] != null && m[3] != null);
  const tiles = M.map(([k, l, b, w, fmt, mode, highBad]) => {
    const worse = highBad ? b > w * 1.1 : b < w * 0.9;
    const diff = mode === 'x' ? (w > 0 ? `${(b / w).toFixed(1)}× ${highBad ? 'higher' : 'lower'}` : '') : `${b - w > 0 ? '+' : '−'}${Math.abs(Math.round(b - w))} pts`;
    const mx = Math.max(b, w) || 1;
    return `<div class="pq-t${worse ? ' bad' : ''}"><div class="pq-l">${ic(k, 16)}<span>${l}</span></div>
      <div class="pq-v"><b>${fmt(b)}</b><span>vs ${fmt(w)}</span></div>
      <div class="pq-bars"><i class="b" style="width:${(b / mx * 100).toFixed(1)}%"></i><i class="w" style="width:${(w / mx * 100).toFixed(1)}%"></i></div>
      <div class="pq-d">${worse ? diff : 'About the same'}</div></div>`;
  }).join('');
  // last 10 trading days of each blown account, averaged by "days before it blew", as % of the account
  const byD = Array.from({ length: 10 }, () => []);
  blownAccts.forEach((a) => {
    const days = {}; (a.trades || []).forEach((x) => { const d = x.close_time.slice(0, 10); days[d] = (days[d] || 0) + (Number(x.net) || 0); });
    const keys = Object.keys(days).sort().slice(-10), start = a.start > 0 ? a.start : null;
    keys.forEach((k, i) => { byD[10 - keys.length + i].push(start ? days[k] / start * 100 : null); });
  });
  const vals = byD.map((l) => { const v = l.filter((x) => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null; });
  const mx = Math.max(0.5, ...vals.filter((v) => v != null).map(Math.abs));
  const fmtP = (v) => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`);
  const bars = vals.map((v, i) => `<div class="pq-day${i === 9 ? ' last' : ''}${v > 0 ? ' up' : ''}">
    <div class="pq-up">${v != null && v > 0 ? `<i style="height:${(v / mx * 100).toFixed(1)}%"></i>` : ''}</div>
    <div class="pq-dn">${v != null && v < 0 ? `<i style="height:${(-v / mx * 100).toFixed(1)}%"></i>` : ''}</div>
    <b>${fmtP(v)}</b><small>${i === 9 ? 'Last day' : `D-${10 - i}`}</small></div>`).join('');
  return `<section class="pv-vs pq">
    <div class="pq-h"><div><small class="pq-k">Blown vs paid out</small><h2>Why accounts blew</h2>
      <p>How you traded on ${C.B.accounts} blown account${C.B.accounts === 1 ? '' : 's'}, next to ${C.W.accounts} that passed or paid out.</p></div>
      <div class="pq-key"><span><i class="b"></i>Blown</span><span><i class="w"></i>Paid out</span></div></div>
    <div class="pq-grid">${tiles}</div>
    <div class="pq-days"><div class="pq-days-h"><h3>The last 10 days before an account blew</h3><span>Result of each day, % of the account</span></div><div class="pq-dbars">${bars}</div></div>
    ${C.lines.length ? `<ol class="pq-fix">${C.lines.slice(0, 3).map((l) => `<li>${l}</li>`).join('')}</ol>` : ''}
  </section>`;
}

module.exports = { heroHtml, cardsHtml, journeyHtml, versusHtml, sizeOf, COL };
