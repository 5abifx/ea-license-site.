/* /copier tabs: Desk, Live, Accounts, Rules, Share Studio. Everything renders from the page's JSON (#cfData),
   built on the server from the journal (src/copier-hub.js). Settings save at once (POST /copier/acct, /copier/rules). */
(function () {
'use strict';
const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
let D;
try { D = JSON.parse($('#cfData').textContent); } catch (e) { return; }
const NF = new Intl.NumberFormat('en-US');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (v) => (v < 0 ? '−' : '+') + '$' + NF.format(Math.abs(Math.round(v || 0)));
const plain = (v) => '$' + NF.format(Math.round(v || 0));
const kf = (v) => (Math.abs(v) >= 1000 ? (v < 0 ? '−' : '+') + '$' + (Math.abs(v) / 1000).toFixed(1) + 'k' : money(v));
const cls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const toast = (t) => { const e = document.createElement('div'); e.className = 'cf-toast'; e.textContent = t; document.body.appendChild(e); setTimeout(() => e.remove(), 2200); };
const post = (url, body) => fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  .then((r) => r.json()).then((j) => { if (j.error) toast(j.error); return j; }).catch(() => toast('Could not save. Check your connection.'));
const PH = { ev: ['ev', 'Evaluation'], fu: ['fu', 'Funded'], li: ['li', 'Live'] };
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const FCOL = { Apex: '#ffb07a', Topstep: '#f2f2f4', MyFundedFutures: '#26c6a0', 'Take Profit Trader': '#8fa8ff', FTMO: '#c9b6ff', FundedNext: '#7dd3fc', Tradeify: '#fde68a', 'Alpha Futures': '#f9a8d4', Bulenox: '#a7f3d0' };
const PAL = ['#7dd3fc', '#fde68a', '#f9a8d4', '#a7f3d0', '#fca5a5', '#c4b5fd', '#fdba74'];
const fcol = (f) => FCOL[f] || PAL[[...f].reduce((s, ch) => s + ch.charCodeAt(0), 0) % PAL.length];
const fshort = (f) => (f === 'Live' ? 'L' : f === 'MyFundedFutures' ? 'MF' : f === 'Take Profit Trader' ? 'TP' : f.replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || f.slice(0, 2).toUpperCase());
const fname = (f) => (f === 'MyFundedFutures' ? 'MFFU' : f === 'Take Profit Trader' ? 'TPT' : f);
const last2 = (n) => String(n).slice(-2);
const ACC = D.accounts;
ACC.forEach((a, i) => { a.i = i; a.mask = `${fname(a.firm)} ··${last2(a.num)}`; a.real = `${fname(a.firm)} ${a.num}`; });
const byNum = Object.fromEntries(ACC.map((a) => [a.num, a]));
const nameHtml = (a) => `<span class="priv"><span class="priv-real">${esc(a.real)}</span><span class="priv-mask">${esc(a.mask)}</span></span>`;
const fam = (a) => (a.platform === 'MT5' ? 'MT5' : 'NT8');
const unitOf = (a) => (a.platform === 'MT5' ? 'lots' : 'contracts');
let phase = 'all', firm = 'all';
const vis = (a) => (phase === 'all' || a.phase === phase) && (firm === 'all' || a.firm === firm);
const VA = () => ACC.filter(vis);
const sum = (l, f) => l.reduce((s, x) => s + (f(x) || 0), 0);
const firms = () => { const m = new Map(); ACC.forEach((a) => { if (!m.has(a.firm)) m.set(a.firm, []); m.get(a.firm).push(a); }); return [...m.entries()].map(([n, a]) => ({ n, a })); };
const ring = (p, c, label) => `<div class="cf-ring"><svg viewBox="0 0 92 92"><circle class="bg" cx="46" cy="46" r="40"/><circle class="fg" cx="46" cy="46" r="40" stroke="${c}" data-p="${Math.max(0, Math.min(100, p))}"/></svg><b>${label}</b></div>`;
const rings = () => requestAnimationFrame(() => requestAnimationFrame(() => $$('.cf-ring .fg').forEach((c) => { if (c.closest('[hidden]')) return; c.style.strokeDashoffset = 252; requestAnimationFrame(() => { c.style.strokeDashoffset = 252 * (1 - c.dataset.p / 100); }); })));
const ICO = {
  flag: '<path d="M5 21V4h11l-2 4 2 4H5"/>', pay: '<circle cx="12" cy="12" r="8"/><path d="M14.5 9.5c-.5-1-1.5-1.5-2.5-1.5-1.4 0-2.5.8-2.5 2s1.2 1.7 2.5 2 2.5.8 2.5 2-1.1 2-2.5 2c-1 0-2-.5-2.5-1.5M12 6.5v11"/>',
  warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>', cons: '<path d="M4 18l5-6 4 3 7-9"/>', miss: '<circle cx="12" cy="12" r="8"/><path d="M8 12h8"/>',
};
const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICO[k]}</svg>`;
const loadScript = (src) => { const s = document.createElement('script'); s.src = src; document.body.appendChild(s); };

/* ---------- empty account list ---------- */
if (!ACC.length) {
  $('#cfDesk').innerHTML = `<section class="cf-glass cf-empty"><b>Add your accounts first</b>Your Copier accounts come from the Trade Journal. Connect MT5, NinjaTrader 8 or Quantower on <a href="/dashboard#platforms">My Tools</a>; each account shows here, grouped by firm.</section>`;
}

/* ---------- firm strip (same dial as the journal) ---------- */
function firmStrip() {
  const fs = firms(); if (!ACC.length) { $('#cfFirms').remove(); return; }
  $('#cfFirms').innerHTML = `<a class="acct on" href="#" data-firm="all"><small>All firms · ${ACC.length} account${ACC.length > 1 ? 's' : ''}</small><b class="${cls(sum(ACC, (a) => a.today))}">${money(sum(ACC, (a) => a.today))}</b><small>today</small></a>`
    + fs.map((f) => `<a class="acct" href="#" data-firm="${esc(f.n)}"><small>${fs.length > 1 ? `${f.a.some((a) => a.platform === 'MT5') ? 'MT5' : 'NT8'} · ` : ''}${esc(f.n)}</small><b class="${cls(sum(f.a, (a) => a.today))}">${money(sum(f.a, (a) => a.today))}</b><small>${f.a.length} account${f.a.length > 1 ? 's' : ''}</small></a>`).join('');
  if (fs.length > 1) loadScript('/acct-dial.js');
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('#cfFirms a.acct'); if (!a) return;
  e.preventDefault();
  if (a.closest('.ad') && !a.classList.contains('on')) return;   // the dial turns first, then a click opens
  firm = a.dataset.firm; renderAll();
}, true);
$('#cfPhase').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; phase = b.dataset.p; $$('#cfPhase button').forEach((x) => x.setAttribute('aria-pressed', x === b)); renderAll(); });

/* ---------- tabs ---------- */
const TABS = ['control', 'desk', 'live', 'accounts', 'rules', 'studio'];
function show(t) {
  if (!TABS.includes(t)) t = 'control';
  $$('#cfTabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.t === t));
  $$('.cf-panel').forEach((p) => { const on = p.dataset.p === t; p.hidden = !on; if (on) $$(':scope>*', p).forEach((c) => { c.style.animation = 'none'; void c.offsetHeight; c.style.animation = ''; }); });
  if (t === 'desk') rings();
  if (t === 'studio') Studio.start(); else Studio.stop();
  try { sessionStorage.setItem('cfTab', t); } catch (e) { /* private mode */ }
  if (location.hash.slice(1) !== t && history.replaceState) history.replaceState(null, '', '#' + t);
}
$('#cfTabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (b) show(b.dataset.t); });

/* ---------- DESK ---------- */
const groupsFor = (pred) => D.groups.map((g) => Object.assign({}, g, { copies: g.copies.filter((c) => byNum[c.a] && vis(byNum[c.a])) })).filter((g) => g.copies.length && (!pred || pred(g)))
  .map((g) => Object.assign(g, { total: sum(g.copies, (c) => c.net) }));
function nextItems(V) {
  const out = [];
  V.filter((a) => a.phase === 'ev' && a.target >= 0.8 && a.target < 1).sort((x, y) => y.target - x.target).slice(0, 1)
    .forEach((a) => out.push(['flag', '#8fa8ff', `${a.mask} · ${Math.round(a.target * 100)}% to target`, 'Close to passing. Half size protects it.', [['Half size', () => setSize(a, a.size ? a.size / 2 : null, true)], ['Skip', null]]]));
  V.filter((a) => a.limit && a.used >= a.limit * 0.7).slice(0, 1)
    .forEach((a) => out.push(['warn', '#f0464b', `${a.mask} · ${Math.round(a.used / a.limit * 100)}% of loss used`, a.used >= a.limit ? 'Limit reached today.' : 'Near its daily loss limit.', [['Pause today', () => setCopy(a, 0)], ['OK', null]]]));
  const iss = D.health && D.health.issues.filter((m) => byNum[m.a] && vis(byNum[m.a]))[0];
  if (iss) { const a = byNum[iss.a]; out.push(['miss', '#f5a524', `${a.mask} · ${iss.n} missed`, `Last: ${iss.last}. Check it is open and has margin.`, [['Untick', () => setCopy(a, 0)], ['OK', null]]]); }
  if (D.payouts.month > 0) out.push(['pay', '#26c6a0', `${plain(D.payouts.month)} paid out`, `${D.payouts.list.length} payout${D.payouts.list.length > 1 ? 's' : ''} this month. Share it.`, [['Make a card', () => { show('studio'); Studio.pick('payout'); }]]]);
  V.filter((a) => !a.limit).slice(0, 1).forEach((a) => { if (out.length < 4) out.push(['cons', '#ff7a3d', `${a.mask} · no loss limit`, 'Set one so the copier stops it in time.', [['Set it', () => show('accounts')]]]); });
  return out.slice(0, 4);
}
let nextFns = [];
function desk() {
  if (!ACC.length) return;
  const V = VA(), today = D.today, month = today.slice(0, 7), mname = MON[+month.slice(5) - 1];
  const tot = sum(V, (a) => a.month);
  const mg = groupsFor((g) => g.d.slice(0, 7) === month && g.copies.length >= 2);
  const bal = V.filter((a) => a.balance != null), lim = V.filter((a) => a.limit);
  const usedPct = lim.length ? Math.round(sum(lim, (a) => Math.min(a.used, a.limit)) / sum(lim, (a) => a.limit) * 100) : null;
  const fut = V.filter((a) => a.platform !== 'MT5'), mt = V.filter((a) => a.platform === 'MT5');
  const sizeTxt = [fut.length ? `${NF.format(sum(fut, (a) => a.lotsToday))} ct` : '', mt.length ? `${sum(mt, (a) => a.lotsToday).toFixed(2)} lot` : ''].filter(Boolean).join(' · ') || '0';
  const ev = V.filter((a) => a.phase === 'ev'), passed = ev.filter((a) => a.target >= 1).length;
  const fs = firms().map((f) => [f.n, sum(f.a.filter(vis), (a) => a.month)]).filter((x) => x[1]).sort((x, y) => y[1] - x[1]);
  // month line: running total per day
  const ds = Object.keys(D.days).filter((d) => d.slice(0, 7) === month).sort();
  let run = 0; const pts = [0, ...ds.map((d) => (run += sum(Object.entries(D.days[d].acc), ([n, v]) => (byNum[n] && vis(byNum[n]) ? v : 0))))];
  const mn = Math.min(...pts), mx = Math.max(...pts), sp = mx - mn || 1;
  const path = pts.map((v, i) => `${i ? 'L' : 'M'}${(i / Math.max(1, pts.length - 1) * 1000).toFixed(1)},${(160 - (v - mn) / sp * 150).toFixed(1)}`).join(' ');
  const N = nextItems(V); nextFns = N.map((n) => n[4]);
  const H = D.health;
  $('#cfDesk').innerHTML = `
  <section class="ov-hero jv-hero" data-net="${Math.round(tot)}">
    <svg class="ov-hline${tot < 0 ? ' dn' : ''}" viewBox="0 0 1000 170" preserveAspectRatio="none" aria-hidden="true"><path d="${path}"/></svg>
    <div class="ov-lbl">${mname} ${month.slice(0, 4)} · Copied P&amp;L · ${V.length} account${V.length > 1 ? 's' : ''}</div>
    <div class="ov-big pl-big"><span class="ov-num pl-num ${cls(tot)}" data-count="${tot.toFixed(2)}" data-pre="$">${money(tot)}</span></div>
    <div class="ov-subl"><span><b>${sum(mg, (g) => g.copies.length)}</b> copies</span><span><b>${V.filter((a) => a.copy).length}</b> of ${V.length} copying</span>${H ? `<span><b>${H.pct}%</b> copied right</span>` : ''}</div>
    <dl class="ov-hstats"><div><dt>Balance</dt><dd>${bal.length ? plain(sum(bal, (a) => a.balance)) : '—'}</dd></div><div><dt>Loss used</dt><dd>${usedPct == null ? '—' : usedPct + '%'}</dd></div><div><dt>Size today</dt><dd>${sizeTxt}</dd></div>
      <div><dt>Payouts</dt><dd class="${D.payouts.month ? 'pos' : ''}">${D.payouts.month ? plain(D.payouts.month) : '—'}</dd></div><div><dt>${ev.length ? 'Passed' : 'Trades'}</dt><dd>${ev.length ? `${passed} of ${ev.length}` : NF.format(sum(mg, (g) => g.copies.length))}</dd></div><div><dt>Best firm</dt><dd>${fs.length ? esc(fname(fs[0][0])) : '—'}</dd></div></dl>
  </section>
  ${N.length ? `<div class="cf-next" style="grid-template-columns:repeat(${N.length},minmax(0,1fr))">${N.map(([i, c, t, p, bs], k) => `<div class="cf-nx" style="--c:${c}"><div class="t"><span class="ic">${svg(i)}</span><b>${esc(t)}</b></div><p>${esc(p)}</p><div class="go">${bs.map(([b], j) => `<button type="button" class="small ${j ? 'secondary' : ''}" data-nx="${k}:${j}">${b}</button>`).join('')}</div></div>`).join('')}</div>` : ''}
  <div class="cal-split cf-cal">
    <section class="card" style="margin:0"><div class="row between cal-head"><h2>Last 5 weeks</h2><span class="cal-unit" role="group"><button type="button" data-unit="m" aria-pressed="true">$</button><button type="button" data-unit="r" aria-pressed="false">Accounts</button></span></div>
      <div class="cal-grid cx" data-unit="m" id="cfCal"></div></section>
    <aside class="card day-panel" style="margin:0;display:flex;flex-direction:column"><div class="cf-h"><div><h2 id="cfDayT" style="margin:0"></h2><span class="muted small" id="cfDayS"></span></div></div><div class="cf-dp" id="cfDay"></div><div class="cf-df" id="cfDayF"></div></aside>
  </div>
  ${phaseRow(V)}
  ${H ? health(H) : ''}`;
  cal();
  day(D.days[today] ? today : Object.keys(D.days).sort().pop() || today);
  if (!window.__cfHero) { window.__cfHero = 1; loadScript('/hero.js'); }
  rings();
}
function phaseRow(V) {
  const P = [];
  const ev = V.filter((a) => a.phase === 'ev'), fu = V.filter((a) => a.phase === 'fu'), li = V.filter((a) => a.phase === 'li');
  if (ev.length) {
    const tg = ev.filter((a) => a.target != null), best = tg.slice().sort((x, y) => y.target - x.target)[0];
    const avg = tg.length ? Math.round(sum(tg, (a) => Math.min(1, a.target)) / tg.length * 100) : 0;
    P.push(['ev', '#d9d9de', ev, tg.length ? `${tg.filter((a) => a.target >= 1).length} of ${ev.length} passed` : `${ev.length} in evaluation`, avg, tg.length ? avg + '%' : '—',
      [['Closest', best ? `${esc(best.mask)} · ${Math.round(best.target * 100)}%` : 'Set targets in Insights'], ['Month', money(sum(ev, (a) => a.month))], ['Today', money(sum(ev, (a) => a.today))]]]);
  }
  if (fu.length) {
    const dd = fu.filter((a) => a.ddAllow), room = dd.length ? Math.round(sum(dd, (a) => Math.max(0, a.ddLeft) / a.ddAllow) / dd.length * 100) : 0;
    P.push(['fu', '#d9d9de', fu, D.payouts.month ? `${plain(D.payouts.month)} paid out` : `${fu.length} funded`, room, dd.length ? room + '%' : '—',
      [['Drawdown room', dd.length ? room + '% avg' : 'Set max loss'], ['Month', money(sum(fu, (a) => a.month))], ['Today', money(sum(fu, (a) => a.today))]]]);
  }
  if (li.length) {
    const lm = li.filter((a) => a.limit), used = lm.length ? Math.round(sum(lm, (a) => Math.min(a.used, a.limit)) / sum(lm, (a) => a.limit) * 100) : 0;
    P.push(['li', '#d9d9de', li, `${money(sum(li, (a) => a.month))} this month`, used, lm.length ? used + '%' : '—',
      [['Loss used today', lm.length ? used + '%' : 'No limit set'], ['Accounts', String(li.length)], ['Today', money(sum(li, (a) => a.today))]]]);
  }
  if (!P.length) return '';
  return `<div class="cf-row3" style="grid-template-columns:repeat(${P.length},minmax(0,1fr))">${P.map(([k, c, l, h, p, lab, dl]) => `<section class="cf-glass cf-ph">${ring(p, c, lab)}<div><span class="cf-tag ${k}">${PH[k][1]} · ${l.length}</span><h3>${h}</h3><dl>${dl.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl></div></section>`).join('')}</div>`;
}
function health(H) {
  const iss = H.issues.filter((m) => byNum[m.a] && vis(byNum[m.a]));
  const why = Object.entries(H.why || {}).map(([k, n]) => `${({ off: 'unticked', limit: 'loss limit', target: 'target reached' })[k] || k} ×${n}`).join(', ');
  const tiles = iss.length ? iss.map((m) => { const a = byNum[m.a]; return `<div class="cf-is" style="--c:#f0464b"><div class="row1"><i></i><b>${esc(a.mask)} · missed ${m.n}</b></div><p>Last: ${esc(m.last)}${m.est ? ` · about ${money(m.est)}` : ''}. Is the platform open, with margin for the size?</p><div class="go"><button type="button" class="small" data-untick="${esc(a.num)}">Untick it</button><button type="button" class="small secondary" data-dismiss>OK</button></div></div>`; }).join('')
    : `<div class="cf-is" style="--c:#26c6a0;grid-column:span 3"><div class="row1"><i></i><b>Every copy landed this week</b></div><p>${H.copied} copies on ${ACC.length} accounts. Nothing needs you.</p></div>`;
  return `<section class="cf-glass"><div class="cf-h"><h2>Copy health</h2>${H.skipped ? `<span class="muted small" title="Copies your own rules stopped on purpose">${H.skipped} skipped by your rules${why ? ` (${esc(why)})` : ''}</span>` : '<span class="muted small">Last 7 days</span>'}</div>
    <div class="cf-health" style="grid-template-columns:200px repeat(${iss.length || 3},minmax(0,1fr))"><div class="cf-hg">${ring(H.pct, H.pct >= 95 ? '#26c6a0' : H.pct >= 85 ? '#f5a524' : '#f0464b', H.pct + '%')}<div><div class="cf-k">Copied right</div><div class="muted small" style="margin-top:6px">${H.copied} of ${H.copied + H.missed} this week</div></div></div>${tiles}</div></section>`;
}
function dayKey(d) { return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`; }
function dayVal(k) { const x = D.days[k]; if (!x) return null; let v = 0, n = 0, neg = 0; Object.entries(x.acc).forEach(([a, z]) => { if (byNum[a] && vis(byNum[a])) { v += z; n++; if (z < 0) neg++; } }); return n ? { v, n, neg } : null; }
function cal() {
  const t = new Date(D.today + 'T12:00:00Z'), dow = (t.getUTCDay() + 6) % 7, start = new Date(t.getTime() - (dow + 28) * 864e5);
  let h = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Week'].map((x) => `<div class="dow">${x}</div>`).join('');
  const vals = []; for (let i = 0; i < 35; i++) { const v = dayVal(dayKey(new Date(start.getTime() + i * 864e5))); if (v) vals.push(Math.abs(v.v)); }
  const max = Math.max(1, ...vals);
  for (let w = 0; w < 5; w++) {
    let s = 0, nd = 0;
    for (let i = 0; i < 7; i++) {
      const d = new Date(start.getTime() + (w * 7 + i) * 864e5), k = dayKey(d), x = dayVal(k), lab = d.getUTCDate() === 1 ? `1 ${MON[d.getUTCMonth()].slice(0, 3)}` : d.getUTCDate();
      if (x) {
        s += x.v; nd++;
        h += `<button type="button" class="day ${x.v >= 0 ? 'win' : 'loss'}" data-day="${k}" aria-pressed="false" style="--a:${(0.08 + 0.32 * Math.abs(x.v) / max).toFixed(3)}"><span class="cd ${k === D.today ? 'now' : ''}">${lab}</span><span class="cn" aria-hidden="true">${Array.from({ length: Math.min(x.n, 12) }, (_, j) => `<i class="${j < x.neg ? 'x' : ''}"></i>`).join('')}</span><span class="cv"><span class="cv-m ${cls(x.v)}">${kf(x.v)}</span><span class="cv-r">${x.n - x.neg}/${x.n} green</span></span></button>`;
      } else h += `<div class="day ${i > 4 ? 'off ' : ''}${k > D.today ? 'fut' : ''}"><span class="cd ${k === D.today ? 'now' : ''}">${lab}</span></div>`;
    }
    h += `<div class="wk${nd ? '' : ' none'}"><span class="wl">Week ${w + 1}</span><b class="cv"><span class="cv-m ${cls(s)}">${nd ? kf(s) : '—'}</span><span class="cv-r">${nd ? nd + ' days' : '—'}</span></b><span class="wn">${nd ? nd + ' days' : 'No trades'}</span></div>`;
  }
  $('#cfCal').innerHTML = h;
}
function day(k) {
  const d = new Date(k + 'T12:00:00Z'), x = dayVal(k);
  $$('#cfCal .day[data-day]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.day === k));
  $('#cfDayT').textContent = `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}`;
  const G = groupsFor((g) => g.d === k).reverse();
  $('#cfDayS').innerHTML = x ? `${G.length} trade${G.length === 1 ? '' : 's'} · <span class="${cls(x.v)}">${money(x.v)}</span>` : 'No trades';
  const exp = (g) => ACC.filter((a) => vis(a) && a.copy && (a.platform === 'MT5') === (g.fam === 'mt5')).length;
  $('#cfDay').innerHTML = G.slice(0, 6).map((g, i) => { const n = Math.max(exp(g), g.copies.length); return `<button type="button" class="cf-tr" data-g="${D.groups.findIndex((z) => z.t === g.t && z.sym === g.sym && z.side === g.side)}" style="animation:cfIn .4s ${i * 0.06}s both"><span class="tm">${g.t.slice(11)}</span><span class="sy">${esc(g.sym)}<small>${g.side === 'BUY' ? 'Long' : 'Short'} · ${g.copies.length}/${n}</small></span><span class="v ${cls(g.total)}">${money(g.total)}</span><span class="cells">${Array.from({ length: Math.min(n, 14) }, (_, j) => { const c = g.copies[j]; return `<i class="${!c ? 'o' : c.net < 0 ? 'x' : ''}" style="animation-delay:${0.1 + j * 0.04}s"></i>`; }).join('')}</span></button>`; }).join('') || '<p class="muted small">No trades this day.</p>';
  const fv = firms().map((f) => [f.n, sum(f.a.filter(vis), (a) => (D.days[k] && D.days[k].acc[a.num]) || 0)]).filter((z) => z[1]).sort((p, q) => Math.abs(q[1]) - Math.abs(p[1])).slice(0, 4);
  const mx = Math.max(1, ...fv.map((z) => Math.abs(z[1])));
  $('#cfDayF').innerHTML = fv.length > 1 ? '<div class="cf-k" style="display:block;margin-bottom:2px">Top firms</div>' + fv.map(([f, v], i) => `<div><span class="cf-badge" style="background:${fcol(f)}">${esc(fshort(f))}</span><span>${esc(f)}</span><b class="${cls(v)}">${money(v)}</b><span class="b" style="margin-top:0"><i style="width:${Math.abs(v) / mx * 100}%;background:${v < 0 ? '#f0464b' : '#26c6a0'};animation-delay:${0.2 + i * 0.06}s"></i></span></div>`).join('') : '';
}
function sheet(gi) {
  const g = D.groups[gi]; if (!g) return;
  const lead = byNum[g.lead];
  const rows = g.copies.map((c, i) => { const a = byNum[c.a]; return `<tr style="animation-delay:${i * 0.04}s"><td><b>${a ? nameHtml(a) : '••' + esc(last2(c.a))}</b>${c.a === g.lead ? ' <span class="cf-tag li">Leader</span>' : ''}</td><td>${a ? `<span class="cf-tag ${a.phase}">${PH[a.phase][1]}</span>` : ''}</td><td>${c.lots ?? ''}</td><td>${c.a === g.lead ? '—' : (c.fill > 0 ? '+' : '') + c.fill + ' pts'}</td><td>${c.a === g.lead ? '0 s' : c.delay + ' s'}</td><td class="${cls(c.net)}">${money(c.net)}</td></tr>`; }).join('');
  const missing = ACC.filter((a) => a.copy && (a.platform === 'MT5') === (g.fam === 'mt5') && !g.copies.some((c) => c.a === a.num));
  const s = document.createElement('div'); s.className = 'cf-sheet';
  s.innerHTML = `<div class="cf-glass box"><div class="cf-h"><div><div class="cf-k">${esc(g.sym)} ${g.side === 'BUY' ? 'long' : 'short'} · ${esc(g.t.replace('T', ' '))}${lead ? ' · from ' + esc(lead.mask) : ''}</div><h2 style="margin:6px 0 0;font:600 28px var(--display)" class="${cls(g.total)}">${money(g.total)}</h2></div><button type="button" class="small secondary" data-x>Close</button></div>
    <table class="cf-tbl"><thead><tr><th>Account</th><th>Phase</th><th>Size</th><th>Fill</th><th>Delay</th><th>P&amp;L</th></tr></thead><tbody>${rows}
    ${missing.map((a) => `<tr><td><b>${nameHtml(a)}</b></td><td><span class="cf-tag ${a.phase}">${PH[a.phase][1]}</span></td><td colspan="3"><span class="cf-tag off">Not copied</span></td><td>—</td></tr>`).join('')}</tbody></table></div>`;
  s.addEventListener('click', (e) => { if (e.target === s || e.target.closest('[data-x]')) s.remove(); });
  document.body.appendChild(s);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('#cfCal .day[data-day]'); if (b) { day(b.dataset.day); return; }
  const t = e.target.closest('.cf-tr[data-g]'); if (t) { sheet(+t.dataset.g); return; }
  const u = e.target.closest('.cf-cal .cal-unit button'); if (u) { $$('.cf-cal .cal-unit button').forEach((x) => x.setAttribute('aria-pressed', x === u)); $('#cfCal').dataset.unit = u.dataset.unit; return; }
  const nx = e.target.closest('[data-nx]'); if (nx) { const [i, j] = nx.dataset.nx.split(':').map(Number); const f = nextFns[i] && nextFns[i][j] && nextFns[i][j][1]; if (f) f(); nx.closest('.cf-nx').style.opacity = 0.45; return; }
  const un = e.target.closest('[data-untick]'); if (un) { setCopy(byNum[un.dataset.untick], 0); un.closest('.cf-is').style.opacity = 0.45; return; }
  const dm = e.target.closest('[data-dismiss]'); if (dm) dm.closest('.cf-is').style.opacity = 0.45;
});

/* ---------- settings (shared by tabs) ---------- */
function setCopy(a, v) { a.copy = v ? 1 : 0; post('/copier/acct', { account: a.num, field: 'copy', value: !!v }).then((j) => { if (j && j.ok) toast(v ? `Copying to ${a.mask} again` : `Stopped copying to ${a.mask}. An open trade stays.`); }); renderAll(); }
function setSize(a, v, say) { a.size = v; post('/copier/acct', { account: a.num, field: 'size', value: v }).then((j) => { if (j && j.ok && say) toast(v ? `Max size ${v} on ${a.mask}` : `Set a max size on the Accounts tab`); }); }

/* ---------- LIVE ---------- */
const SESS = [['as', 0, 9, 'Asia'], ['ld', 9, 15.5, 'London'], ['ny', 15.5, 22, 'New York'], ['cl', 22, 23, 'Close']];   // hours after 18:00 New York
const nyHours = () => { const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()); const h = +p.find((x) => x.type === 'hour').value, m = +p.find((x) => x.type === 'minute').value; return { h, m, f: ((h + 6) % 24) + m / 60 }; };
const spark = (s, col) => { if (!s || s.length < 2) return '<svg class="spk" viewBox="0 0 96 30"></svg>'; const mn = Math.min(...s), mx = Math.max(...s), sp = mx - mn || 1; return `<svg class="spk" viewBox="0 0 96 30" preserveAspectRatio="none"><path d="${s.map((v, i) => `${i ? 'L' : 'M'}${(i / (s.length - 1) * 96).toFixed(1)},${(27 - (v - mn) / sp * 24).toFixed(1)}`).join(' ')}" stroke="${col}"/></svg>`; };
function live() {
  if (!ACC.length) { $('#cfLiveTop').innerHTML = '<section class="cf-glass cf-empty"><b>No accounts yet</b>Connect your platforms on My Tools.</section>'; return; }
  const V = VA(), tot = sum(V, (a) => a.today), lim = V.filter((a) => a.limit);
  const used = lim.length ? Math.round(sum(lim, (a) => Math.min(a.used, a.limit)) / sum(lim, (a) => a.limit) * 100) : null;
  const tg = groupsFor((g) => g.d === D.today), hit = V.filter((a) => a.limit && a.used >= a.limit);
  const fut = V.filter((a) => a.platform !== 'MT5'), mt = V.filter((a) => a.platform === 'MT5');
  const ny = nyHours(), S = D.rules.sessions;
  $('#cfLiveTop').innerHTML = `<div class="cf-lh"><div><div class="cf-k">Today P&amp;L · New York day</div><div class="big ${tot < 0 ? 'neg' : ''}" style="${tot < 0 ? 'color:#f3f3f5;text-shadow:none' : ''}">${money(tot)}</div>
    <div class="sub"><span><b>${tg.length}</b> trade${tg.length === 1 ? '' : 's'}</span><span><b>${sum(tg, (g) => g.copies.length)}</b> copies</span><span><b>${V.filter((a) => a.copy).length}</b> of ${V.length} copying</span></div></div>
    <dl><div><dt>Loss used</dt><dd>${used == null ? '—' : used + '%'}</dd></div><div><dt>Limits hit</dt><dd class="${hit.length ? 'neg' : ''}">${hit.length}</dd></div>
    <div><dt>${fut.length ? 'Contracts' : 'Lots'}</dt><dd>${fut.length ? NF.format(sum(fut, (a) => a.lotsToday)) : sum(mt, (a) => a.lotsToday).toFixed(2)}</dd></div><div><dt>New York</dt><dd id="cfClock">${String(ny.h).padStart(2, '0')}:${String(ny.m).padStart(2, '0')}</dd></div></dl></div>
  <section><div class="cf-sess">${SESS.map(([k, a, b, n]) => `<div class="blk ${S[k] ? 'ok' : 'no'}" style="left:${a / 23 * 100}%;width:${(b - a) / 23 * 100}%">${b - a < 2 ? '' : n + (S[k] ? '' : ' · blocked')}</div>`).join('')}<div class="now" style="left:${Math.min(23, ny.f) / 23 * 100}%"></div></div>
    <div class="cf-sl"><span>18:00</span><span>00:00</span><span>06:00</span><span>12:00</span><span>17:00</span></div></section>
  <div class="cf-grid">${V.map((a, i) => {
    const st = !a.copy ? ['off', 'Paused'] : a.limit && a.used >= a.limit ? ['lk', 'Limit hit'] : a.phase === 'ev' && a.target >= 1 ? ['pay', 'Target hit'] : ['ok', 'Copying'];
    const lp = a.limit ? Math.max(0, 1 - a.used / a.limit) : null, dp = a.ddAllow ? Math.max(0, a.ddLeft / a.ddAllow) : null;
    const col = (p) => (p < 0.3 ? '#f0464b' : p < 0.6 ? '#f5a524' : '#26c6a0');
    return `<div class="cf-ac ${st[0] === 'off' || st[0] === 'lk' ? 'dim' : ''}" style="animation:cfIn .5s ${Math.min(i, 12) * 0.04}s both"><div class="top"><span class="cf-badge" style="background:${fcol(a.firm)}">${esc(fshort(a.firm))}</span><div class="nm"><b>${nameHtml(a)}</b><small>${fam(a)} · ${a.lotsToday ? `${a.lotsToday} ${unitOf(a)} today` : 'no trade today'}</small></div><span class="cf-tag ${st[0]}">${st[1]}</span></div>
      <div class="mid"><span class="cf-pv ${cls(a.today)}">${a.today ? money(a.today) : '$0'}</span>${spark(a.series, (a.series[a.series.length - 1] || 0) < 0 ? '#f0464b' : '#26c6a0')}</div>
      <div class="cf-bars"><div><span>Loss room</span><span class="b"><i style="width:${lp == null ? 0 : lp * 100}%;background:${lp == null ? '#555' : col(lp)}"></i></span><em>${a.limit ? plain(Math.max(0, a.limit - a.used)) : 'not set'}</em></div>
      <div><span>Drawdown</span><span class="b"><i style="width:${dp == null ? 0 : dp * 100}%;background:${dp == null ? '#555' : col(dp)}"></i></span><em>${a.ddLeft != null ? plain(a.ddLeft) : 'not set'}</em></div></div></div>`;
  }).join('')}</div>`;
  const n = ACC.filter((a) => a.limit && a.used >= a.limit).length + ((D.health && D.health.issues.length) || 0);
  const badge = $('#cfLiveN'); if (badge) { badge.hidden = !n; badge.textContent = n; }
}
setInterval(() => { const c = $('#cfClock'); if (c) { const ny = nyHours(); c.textContent = `${String(ny.h).padStart(2, '0')}:${String(ny.m).padStart(2, '0')}`; const nw = $('.cf-sess .now'); if (nw) nw.style.left = Math.min(23, ny.f) / 23 * 100 + '%'; } }, 20000);
// MT5 Copier live board (public/copier.js) only shows once the Phone link has reported
fetch('/copier/state', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => { if (j.channels && j.channels.length) { mt5Live = j; control(); $('#cfMt5').hidden = false; $('#cfLiveTag').innerHTML = '<i></i>Live · MT5 link'; } }).catch(() => {});

/* ---------- CONTROL (opens first: leader + followers, guardrails, every copy) ---------- */
let mt5Live = null, ctlLeads = {};   // MT5 Phone link state, when it has reported (positions + commands)
const hm = (t) => String(t || '').slice(11, 16);
const resetLeft = () => { const ny = nyHours(); let m = 18 * 60 - (ny.h * 60 + ny.m); if (m <= 0) m += 24 * 60; return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
const sessNow = () => { const f = nyHours().f; const s = SESS.find(([, a, b]) => f >= a && f < b); return s || ['cl', 22, 23, 'Close']; };
function leaderOf(list) {
  const famK = list[0] && list[0].platform === 'MT5' ? 'mt5' : 'fut';
  const n = {}; D.groups.filter((g) => g.fam === famK && g.copies.length >= 2).slice(-60).forEach((g) => { n[g.lead] = (n[g.lead] || 0) + 1; });
  const best = Object.entries(n).filter(([a]) => list.some((x) => x.num === a)).sort((x, y) => y[1] - x[1])[0];
  return best ? best[0] : null;
}
function stOf(a, lead, miss) {
  if (a.num === lead) return ['ok', 'Leading', ''];
  if (!a.copy) return ['p', 'Paused', 'by you'];
  if (a.limit && a.used >= a.limit) return ['l', 'Locked', 'daily loss hit'];
  if (a.phase === 'ev' && a.target >= 1) return ['p', 'Target hit', 'copies stop'];
  const S = D.rules.sessions, [k] = sessNow(); if (!S[k] || (a.locks || []).includes(k)) return ['p', 'Blocked', 'this session'];
  if (miss[a.num]) return ['m', `${miss[a.num].n} missed`, 'check margin'];
  return ['ok', 'Copying', ''];
}
function control() {
  const box = $('#cfControl'); if (!box) return;
  if (!ACC.length) { box.innerHTML = '<section class="cf-glass cf-empty"><b>Add your accounts first</b>Connect MT5, NinjaTrader 8 or Quantower on <a href="/dashboard#platforms">My Tools</a>. Each account shows here, with its leader on top.</section>'; return; }
  const V = VA(), miss = Object.fromEntries(((D.health && D.health.issues) || []).map((m) => [m.a, m]));
  const tg = groupsFor((g) => g.d === D.today && g.copies.length >= 2);
  const fams = [['fut', V.filter((a) => a.platform !== 'MT5'), 'Futures', 'NinjaTrader / Quantower'], ['mt5', V.filter((a) => a.platform === 'MT5'), 'MT5', 'MetaTrader 5']].filter((f) => f[1].length);
  const leads = Object.fromEntries(fams.map(([k, l]) => [k, leaderOf(l)])); ctlLeads = leads;
  const fol = V.filter((a) => a.num !== leads.fut && a.num !== leads.mt5), on = fol.filter((a) => stOf(a, null, miss)[0] === 'ok').length;
  const lastG = tg[tg.length - 1] || D.groups[D.groups.length - 1];
  const delays = tg.flatMap((g) => g.copies.slice(1).map((c) => c.delay)).filter((x) => x != null);
  const avgD = delays.length ? sum(delays, (x) => x) / delays.length : null;
  const tot = sum(V, (a) => a.today), lim = V.filter((a) => a.limit), hit = lim.filter((a) => a.used >= a.limit), near = lim.filter((a) => a.used < a.limit && a.used >= a.limit * 0.7);
  const fut = V.filter((a) => a.platform !== 'MT5'), mt = V.filter((a) => a.platform === 'MT5');
  const [sk, , , sn] = sessNow(), sBlocked = !D.rules.sessions[sk];
  const leadA = byNum[leads.fut] || byNum[leads.mt5];
  const openPl = mt5Live ? sum(mt5Live.channels, (c) => (c.master ? (c.master.equity || 0) - (c.master.balance || 0) : 0) + sum(c.followers || [], (f) => f.pl || 0)) : null;
  const H = D.health, recentG = groupsFor((g) => g.copies.length >= 2).slice(-7).reverse();
  const kpi = (k, v, s, c = '') => `<div class="ck-k"><small>${k}</small><b class="${c}">${v}</b><span>${s}</span></div>`;
  box.innerHTML = `
  <div class="ck-bar">
    <div class="ck-eng ${on ? '' : 'idle'}"><span class="ck-pulse"></span><div><b>${on ? `Copying · ${on} of ${fol.length} follower${fol.length === 1 ? '' : 's'}` : fol.length ? 'Not copying right now' : 'No followers yet'}</b>
      <span>${leadA ? `Leader <span class="priv"><span class="priv-real">${esc(leadA.real)}</span><span class="priv-mask">${esc(leadA.mask)}</span></span>` : 'Leader: the account you trade first'}${lastG ? ` · last copy ${lastG.d === D.today ? hm(lastG.t) : lastG.d.slice(5).replace('-', '/')}` : ''}${avgD != null ? ` · ${avgD < 1 ? 'under 1 s' : avgD.toFixed(1) + ' s'} behind` : ''}</span></div></div>
    <div class="ck-chips"><span class="ck-chip">${esc(sn)} <i class="${sBlocked ? 'no' : ''}">${sBlocked ? 'blocked' : 'open'}</i></span><span class="ck-chip">Reset 17:00 CT · <span id="ckReset">${resetLeft()}</span></span></div>
    <button type="button" class="ck-btn" id="ckPause">${fol.some((a) => a.copy) ? 'Pause all' : 'Resume all'}</button>
    ${mt5Live ? '<button type="button" class="ck-btn red" id="ckFlat">Close all MT5</button>' : ''}
  </div>
  <div class="ck-kpis">
    ${kpi('Today', money(tot), `${V.length} account${V.length === 1 ? '' : 's'} · New York day`, tot > 0 ? 'up' : tot < 0 ? 'dn' : '')}
    ${openPl != null ? kpi('Open P&amp;L · MT5', money(openPl), 'live from the Phone link', openPl > 0 ? 'up' : openPl < 0 ? 'dn' : '') : kpi('Size today', [fut.length ? `${NF.format(sum(fut, (a) => a.lotsToday))} ct` : '', mt.length ? `${sum(mt, (a) => a.lotsToday).toFixed(2)} lot` : ''].filter(Boolean).join(' · ') || '0', 'contracts and lots copied')}
    ${kpi('Copies today', `${sum(tg, (g) => g.copies.length - 1)}`, H ? `${H.pct}% landed this week` : `${tg.length} trade${tg.length === 1 ? '' : 's'} by the leader`)}
    ${kpi('Guardrails', hit.length ? `${hit.length} locked` : lim.length ? 'All clear' : 'Not set', near.length ? `${near.length} near daily loss` : lim.length ? `${lim.length} account${lim.length === 1 ? '' : 's'} protected` : 'Set limits on Accounts', hit.length ? 'dn' : '')}
  </div>
  ${fams.map(([k, list, name, plat]) => { const ld = leads[k]; const rows = list.slice().sort((x, y) => (x.num === ld ? -1 : y.num === ld ? 1 : 0));
    const fl = new Set(list.map((a) => a.firm));
    return `<div class="ck-grp"><div class="ck-gh"><h3>${name}</h3><span class="muted">${ld ? '1 leader · ' : ''}${list.length - (ld ? 1 : 0)} follower${list.length - (ld ? 1 : 0) === 1 ? '' : 's'} · ${fl.size} firm${fl.size === 1 ? '' : 's'} · ${plat}</span></div>
    <div class="ck-scroll"><table class="ck-t"><thead><tr><th></th><th>Account</th><th>Phase</th><th class="r">Balance</th><th>Last copy</th><th class="r">Today</th><th>Max size</th><th>Daily loss room</th><th>Status</th></tr></thead><tbody>
    ${rows.map((a) => { const s = stOf(a, ld, miss), lg = D.groups.filter((g) => g.copies.some((c) => c.a === a.num)).pop(), lc = lg && lg.copies.find((c) => c.a === a.num);
      const used = a.limit ? Math.min(1, a.used / a.limit) : 0, bc = used >= 1 ? 'x' : used >= 0.7 ? 'w' : '';
      return `<tr class="${a.num === ld ? 'ck-lrow' : ''} ${s[0] === 'p' || s[0] === 'l' ? 'off' : ''}" data-a="${esc(a.num)}">
        <td class="c-sw">${a.num === ld ? '<span class="ck-dot"></span>' : `<button type="button" class="cf-sw" role="switch" aria-checked="${!!a.copy}" aria-label="Copy to this account"></button>`}</td>
        <td class="c-acc"><div class="ck-acc"><span class="cf-badge" style="background:${fcol(a.firm)}">${esc(fshort(a.firm))}</span><div><b>${nameHtml(a)}${a.num === ld ? '<span class="ck-lead">Leader</span>' : ''}</b><small>${esc(a.firm)} · ${fam(a)}</small></div></div></td>
        <td class="c-ph"><span class="ck-ph ${a.phase}">${PH[a.phase][1]}</span></td>
        <td class="r c-bal">${a.balance != null ? plain(a.balance) : '—'}</td>
        <td class="c-pos">${lg ? `<span class="ck-pos ${lg.side === 'BUY' ? '' : 's'}">${esc(lg.sym)} ${lg.side === 'BUY' ? 'long' : 'short'} ${lc ? lc.lots : ''}</span><small class="ck-when">${lg.d === D.today ? hm(lg.t) : lg.d.slice(5).replace('-', '/')}${lc && a.num !== ld ? ` · ${lc.delay < 1 ? '<1' : lc.delay} s` : ''}</small>` : '<span class="ck-pos f">No copy yet</span>'}</td>
        <td class="r c-pnl ${cls(a.today)}">${a.today ? money(a.today) : '$0'}</td>
        <td class="c-x">${a.num === ld ? '<span class="muted small">Leader</span>' : `<span class="cf-step"><button type="button" data-st="-1" aria-label="Less">−</button><b>${a.size ?? '—'}</b><button type="button" data-st="1" aria-label="More">+</button></span>`}</td>
        <td class="c-g"><div class="ck-g"><div class="ck-gb"><i class="${bc}" style="width:${a.limit ? Math.round(used * 100) : 0}%"></i></div><small>${a.limit ? (used >= 1 ? 'Limit hit' : `${plain(a.limit - a.used)} left of ${plain(a.limit)}`) : 'No limit set'}</small></div></td>
        <td class="c-st"><span class="ck-st ${s[0]}"><i></i>${s[1]}${s[2] ? ` <em>· ${s[2]}</em>` : ''}</span></td></tr>`; }).join('')}
    </tbody></table></div></div>`; }).join('')}
  <div class="ck-low">
    <div class="ck-card"><h3>Latest copies <small>Every trade, every account</small></h3>${recentG.length ? `<ul class="ck-feed">${recentG.map((g, i) => { const mx = Math.max(...g.copies.slice(1).map((c) => c.delay), 0);
      return `<li style="animation-delay:${i * 0.06}s"><time>${g.d === D.today ? hm(g.t) : g.d.slice(5).replace('-', '/') + ' ' + hm(g.t)}</time><span>Leader <b>${g.side === 'BUY' ? 'buy' : 'sell'} ${esc(g.sym)}</b> · ${g.copies.length - 1} cop${g.copies.length === 2 ? 'y' : 'ies'}</span><span class="ms ${g.total < 0 ? 'dn' : ''}">${money(g.total)} · ${mx < 1 ? '<1' : mx} s</span></li>`; }).join('')}</ul>`
      : '<p class="ck-none">No copied trades yet. When the leader trades, every copy lands here with how far behind it was.</p>'}</div>
    <div class="ck-card"><h3>Guardrails <small>Today</small></h3><div class="ck-rails">${rails(V)}</div>
      <div class="ck-reset"><span>Locked accounts open again at the reset</span><b id="ckReset2">${resetLeft()}</b></div></div>
  </div>`;
}
function rails(V) {
  const R = [], lim = V.filter((a) => a.limit), dd = V.filter((a) => a.ddAllow), ev = V.filter((a) => a.phase === 'ev' && a.target != null);
  const bar = (n, p, c, s) => `<div class="ck-rail"><b>${n}</b><span>${Math.round(p * 100)}%</span><div class="ck-gb"><i style="width:${Math.min(100, p * 100)}%;background:${c}"></i></div><small>${s}</small></div>`;
  if (lim.length) { const u = sum(lim, (a) => Math.min(a.used, a.limit)), t = sum(lim, (a) => a.limit), h = lim.filter((a) => a.used >= a.limit).length; R.push(bar('Daily loss used', u / t, u / t > 0.7 ? '#f5a524' : '#26c6a0', `${plain(u)} of ${plain(t)}${h ? ` · ${h} locked` : ''}`)); }
  if (dd.length) { const w = dd.slice().sort((x, y) => x.ddLeft / x.ddAllow - y.ddLeft / y.ddAllow)[0], p = Math.max(0, 1 - w.ddLeft / w.ddAllow); R.push(bar('Drawdown used (worst)', p, p > 0.7 ? '#f0464b' : p > 0.4 ? '#f5a524' : '#26c6a0', `${w.mask} · ${plain(Math.max(0, w.ddLeft))} left`)); }
  if (ev.length) { const p = sum(ev, (a) => Math.min(1, a.target)) / ev.length; R.push(bar('Evaluations to target', p, '#d9d9de', `${ev.filter((a) => a.target >= 1).length} of ${ev.length} passed`)); }
  const S = D.rules.sessions, blk = SESS.filter(([k]) => !S[k]).map((s) => s[3]);
  R.push(`<div class="ck-rail"><b>Sessions blocked</b><span>${blk.length}</span><small>${blk.length ? blk.join(', ') : 'None. Copies run in every session.'}</small></div>`);
  return R.join('');
}
setInterval(() => { [$('#ckReset'), $('#ckReset2')].forEach((e) => { if (e) e.textContent = resetLeft(); }); }, 30000);
document.addEventListener('click', (e) => {
  if (!e.target.closest('#cfControl')) return;
  if (e.target.closest('#ckPause')) {
    const fol = VA().filter((a) => a.num !== ctlLeads.fut && a.num !== ctlLeads.mt5);
    const v = fol.some((a) => a.copy) ? 0 : 1;
    fol.forEach((a) => { a.copy = v; post('/copier/acct', { account: a.num, field: 'copy', value: !!v }); });
    toast(v ? 'Copying to every follower again' : 'Paused every follower. Open trades stay.'); renderAll(); return;
  }
  const fb = e.target.closest('#ckFlat');
  if (fb) {
    if (!fb.classList.contains('arm')) { fb.classList.add('arm'); fb.textContent = 'Tap again to close all'; setTimeout(() => { fb.classList.remove('arm'); fb.textContent = 'Close all MT5'; }, 3000); return; }
    fb.classList.remove('arm'); fb.textContent = 'Close all MT5';
    (mt5Live ? mt5Live.channels : []).forEach((c) => post('/copier/cmd', { channel: c.channel, cmd: 'close_all' }));
    toast('Close all sent. MT5 closes every copy in a few seconds.'); return;
  }
  const row = e.target.closest('tr[data-a]'); if (!row) return; const a = byNum[row.dataset.a];
  if (e.target.closest('.cf-sw')) { setCopy(a, a.copy ? 0 : 1); return; }
  const st = e.target.closest('[data-st]');
  if (st) { const step = a.platform === 'MT5' ? 0.01 : 1; const cur = a.size ?? (a.platform === 'MT5' ? 0.1 : 1); const v = Math.max(step, +(cur + step * +st.dataset.st).toFixed(2)); setSize(a, a.size == null ? cur : v); row.querySelector('.cf-step b').textContent = a.size; }
});

/* ---------- ACCOUNTS ---------- */
let groupBy = 'firm';
function accounts() {
  if (!ACC.length) { $('#cfAccTop').innerHTML = ''; $('#cfAcc').innerHTML = ''; return; }
  $('#cfAccTop').innerHTML = `<div class="cf-bar" style="margin:0"><div class="cf-seg" role="group" id="cfGroup">${[['firm', 'By firm'], ['phase', 'By phase'], ['platform', 'By platform']].map(([k, n]) => `<button type="button" data-g="${k}" aria-pressed="${groupBy === k}">${n}</button>`).join('')}</div>
    <span style="display:flex;gap:6px"><button type="button" class="small secondary" id="cfFold">Fold all</button><button type="button" class="small secondary" id="cfOpenAll">Open all</button><a class="btn small" href="/dashboard#platforms">+ Add account</a></span></div>`;
  const V = VA(), G = new Map();
  V.forEach((a) => { const k = groupBy === 'firm' ? a.firm : groupBy === 'phase' ? PH[a.phase][1] : fam(a) === 'MT5' ? 'MT5' : 'NinjaTrader / Quantower'; if (!G.has(k)) G.set(k, []); G.get(k).push(a); });
  let open = {}; try { open = JSON.parse(localStorage.getItem('cfOpen') || '{}'); } catch (e) { open = {}; }
  $('#cfAcc').innerHTML = [...G.entries()].map(([k, as], gi) => {
    const on = as.filter((a) => a.copy).length, bal = as.filter((a) => a.balance != null);
    const badgeBg = groupBy === 'firm' ? fcol(k) : groupBy === 'phase' ? '#d9d9de' : '#d9d9de';
    const isOpen = open[groupBy + k] != null ? open[groupBy + k] : gi < 3;
    return `<details class="cf-firm" data-k="${esc(groupBy + k)}" ${isOpen ? 'open' : ''}><summary><span class="cf-badge" style="background:${badgeBg}">${esc(groupBy === 'firm' ? fshort(k) : k.slice(0, 2).toUpperCase())}</span>
      <div>${groupBy === 'firm' ? `<button type="button" class="cf-firmname" data-firmname="${esc(k)}" title="Rename this firm">${esc(k)}</button>` : `<b>${esc(k)}</b>`}<small>${as.length} account${as.length > 1 ? 's' : ''}</small></div>
      <div class="hm"><small>Balance</small><span class="v">${bal.length ? plain(sum(bal, (a) => a.balance)) : '—'}</span></div><div class="hm"><small>This month</small><span class="v ${cls(sum(as, (a) => a.month))}">${money(sum(as, (a) => a.month))}</span></div>
      <div><small>Copying</small><span class="v">${on} of ${as.length}</span></div><span class="chev"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg></span></summary>
      <div class="rows"><div class="cf-row head"><span>Copy</span><span>Account</span><span>Balance</span><span>Phase</span><span>Today</span><span>Daily loss limit</span><span>Max size</span><span>Blocked</span></div>
      ${as.map((a) => { const locks = a.locks || []; return `<div class="cf-row ${a.copy ? '' : 'off'}" data-a="${esc(a.num)}"><button type="button" class="cf-sw" role="switch" aria-checked="${!!a.copy}" aria-label="Copy to this account"></button>
        <div class="an"><b>${nameHtml(a)}</b><small>${fam(a)}${a.target != null ? ` · ${Math.round(a.target * 100)}% to target` : ''}</small></div>
        <span>${a.balance != null ? plain(a.balance) : '—'}</span>
        <span><select class="cf-sel" data-f="phase" aria-label="Phase">${Object.entries(PH).map(([k2, [, n]]) => `<option value="${k2}" ${a.phase === k2 ? 'selected' : ''}>${n}</option>`).join('')}</select></span>
        <span class="cf-pv ${cls(a.today)}">${a.today ? money(a.today) : '$0'}</span>
        <label class="cf-in" style="margin:0"><span>$</span><input data-f="loss" value="${a.loss != null ? NF.format(a.loss) : ''}" placeholder="${a.limit ? NF.format(a.limit) : 'none'}" inputmode="decimal" aria-label="Daily loss limit"></label>
        <span class="cf-step"><button type="button" data-st="-1" aria-label="Less">−</button><b>${a.size ?? '—'}</b><button type="button" data-st="1" aria-label="More">+</button></span>
        <span class="cf-lockc">${[['as', 'Asia'], ['ld', 'LDN'], ['ny', 'NY']].map(([k2, t]) => `<button type="button" data-lock="${k2}" aria-pressed="${locks.includes(k2)}" title="Block copies in ${t === 'LDN' ? 'London' : t === 'NY' ? 'New York' : 'Asia'} hours">${t}</button>`).join('')}</span></div>`; }).join('')}</div></details>`;
  }).join('');
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('#cfAccPanel')) return;
  const g = e.target.closest('#cfGroup button'); if (g) { groupBy = g.dataset.g; accounts(); return; }
  if (e.target.closest('#cfFold')) { $$('#cfAcc details').forEach((d) => { d.open = false; }); return; }
  if (e.target.closest('#cfOpenAll')) { $$('#cfAcc details').forEach((d) => { d.open = true; }); return; }
  const fn = e.target.closest('[data-firmname]');
  if (fn) {
    e.preventDefault(); const old = fn.dataset.firmname; const nn = (prompt('Firm name for these accounts', old) || '').trim().slice(0, 30); if (!nn || nn === old) return;
    ACC.filter((a) => a.firm === old).forEach((a) => { a.firm = nn; a.mask = `${fname(nn)} ··${last2(a.num)}`; a.real = `${fname(nn)} ${a.num}`; post('/copier/acct', { account: a.num, field: 'firm', value: nn }); });
    if (firm === old) firm = 'all'; firmStrip(); renderAll(); return;
  }
  const row = e.target.closest('.cf-row[data-a]'); if (!row) return; const a = byNum[row.dataset.a];
  if (e.target.closest('.cf-sw')) { setCopy(a, a.copy ? 0 : 1); return; }
  const lk = e.target.closest('[data-lock]');
  if (lk) { const L = new Set(a.locks || []); L.has(lk.dataset.lock) ? L.delete(lk.dataset.lock) : L.add(lk.dataset.lock); a.locks = [...L]; lk.setAttribute('aria-pressed', L.has(lk.dataset.lock)); post('/copier/acct', { account: a.num, field: 'locks', value: a.locks }); return; }
  const st = e.target.closest('[data-st]');
  if (st) { const step = a.platform === 'MT5' ? 0.01 : 1; const cur = a.size ?? (a.platform === 'MT5' ? 0.1 : 1); const v = Math.max(step, +(cur + step * +st.dataset.st).toFixed(2)); setSize(a, a.size == null ? cur : v); row.querySelector('.cf-step b').textContent = a.size; }
});
document.addEventListener('toggle', (e) => { const d = e.target; if (!d.matches || !d.matches('#cfAcc details')) return; try { const o = JSON.parse(localStorage.getItem('cfOpen') || '{}'); o[d.dataset.k] = d.open; localStorage.setItem('cfOpen', JSON.stringify(o)); } catch (x) { /* private mode */ } }, true);
document.addEventListener('change', (e) => {
  const row = e.target.closest('#cfAcc .cf-row[data-a]'); if (!row) return; const a = byNum[row.dataset.a];
  if (e.target.dataset.f === 'phase') { a.phase = e.target.value; post('/copier/acct', { account: a.num, field: 'phase', value: a.phase }).then((j) => { if (j && j.ok) toast(`${a.mask} is now ${PH[a.phase][1]}`); }); }
  if (e.target.dataset.f === 'loss') { const v = Number(String(e.target.value).replace(/[$,\s]/g, '')); a.loss = v > 0 ? v : null; a.limit = a.loss ?? a.limit; post('/copier/acct', { account: a.num, field: 'loss', value: a.loss }).then((j) => { if (j && j.ok) toast(a.loss ? `Daily loss limit ${plain(a.loss)} on ${a.mask}` : 'Limit removed'); }); }
});

/* ---------- RULES ---------- */
const RULES = [['ev', [['stopTarget', 'Stop at the target', 'Pass, then stop copying'], ['halfNear', 'Half size near target', 'From 80% of the target'], ['consistency', 'Consistency guard', 'Stop before the best-day rule'], ['minDays', 'Min trading days', 'Keep 1 small trade a day']]],
  ['fu', [['payoutGuard', 'Protect payout line', 'Stop when a payout is ready'], ['lossStop', 'Daily loss stop', 'Flatten at 80% of the limit'], ['maxContracts', 'Max size', 'Never above the account max'], ['newsLock', 'News lock', 'No copies 2 min around red news']]],
  ['li', [['riskTrade', 'Risk per trade', 'Size from the account balance'], ['lossStop', 'Daily loss stop', 'Flatten at the limit'], ['sizeByBalance', 'Size by balance', 'Bigger account, bigger size'], ['weekendClose', 'Weekend close', 'Flat on Friday']]]];
function rules() {
  const R = D.rules, S = R.sessions, fs = firms();
  $('#cfRulesPanel').innerHTML = `<div class="cf-row3">${RULES.map(([k, rs]) => { const n = ACC.filter((a) => a.phase === k).length; return `<section class="cf-glass"><div class="cf-h"><span class="cf-tag ${k}">${PH[k][1]}</span><span class="muted small">${n} account${n === 1 ? '' : 's'}</span></div>${rs.map(([key, t, s]) => `<div class="cf-rule"><div>${t}<small>${s}</small></div><button type="button" class="cf-sw" role="switch" data-rule="${k}:${key}" aria-checked="${!!R[k][key]}"></button></div>`).join('')}</section>`; }).join('')}</div>
  <section class="cf-glass"><div class="cf-h"><div><h2>Session lock</h2><span class="muted small">Tap a session to block or allow copies for every account. New York time.</span></div></div>
    <div class="cf-24">${SESS.map(([k, a, b, n]) => `<div class="blk ${S[k] ? 'ok' : 'no'}" data-sess="${k}" style="left:calc(${a / 23 * 100}% + 4px);width:calc(${(b - a) / 23 * 100}% - 8px)">${b - a < 2 ? '<span></span>' : `<span>${S[k] ? 'Allowed' : 'Blocked'}</span><b>${n}</b>`}</div>`).join('')}</div>
    <div class="cf-sl"><span>18:00</span><span>00:00</span><span>06:00</span><span>12:00</span><span>17:00</span></div>
    ${fs.length ? `<div class="cf-lbl">Per firm (adds to the above)</div><div class="cf-who">${fs.map((f) => { const L = (k) => f.a.every((a) => (a.locks || []).includes(k)); return `<div class="cf-firmlock"><span class="cf-badge" style="background:${fcol(f.n)}">${esc(fshort(f.n))}</span><b>${esc(f.n)}</b><span class="cf-lockc">${[['as', 'Asia'], ['ld', 'LDN'], ['ny', 'NY']].map(([k, t]) => `<button type="button" data-flock="${esc(f.n)}|${k}" aria-pressed="${L(k)}">${t}</button>`).join('')}</span></div>`; }).join('')}</div>` : ''}
  </section>`;
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('#cfRulesPanel')) return;
  const r = e.target.closest('[data-rule]');
  if (r) { const [p, k] = r.dataset.rule.split(':'); D.rules[p][k] = D.rules[p][k] ? 0 : 1; r.setAttribute('aria-checked', !!D.rules[p][k]); post('/copier/rules', { phase: p, key: k, value: !!D.rules[p][k] }); return; }
  const s = e.target.closest('[data-sess]');
  if (s) { const k = s.dataset.sess; D.rules.sessions[k] = D.rules.sessions[k] ? 0 : 1; post('/copier/rules', { phase: 'sessions', key: k, value: !!D.rules.sessions[k] }); rules(); live(); return; }
  const f = e.target.closest('[data-flock]');
  if (f) {
    const [fn, k] = f.dataset.flock.split('|'); const on = f.getAttribute('aria-pressed') !== 'true';
    ACC.filter((a) => a.firm === fn).forEach((a) => { const L = new Set(a.locks || []); on ? L.add(k) : L.delete(k); a.locks = [...L]; post('/copier/acct', { account: a.num, field: 'locks', value: a.locks }); });
    f.setAttribute('aria-pressed', on);
  }
});

/* ---------- SHARE STUDIO ---------- */
const Studio = (function () {
  const panel = $('#cfStudioPanel');
  if (!window.CopierCard || !ACC.length) { if (ACC.length) panel.innerHTML = '<p class="muted">Loading…</p>'; return { start() {}, stop() {}, pick() {} }; }
  const mt5only = ACC.every((a) => a.platform === 'MT5');
  const GRPS = D.groups.filter((g) => g.copies.length >= 2).slice().reverse();
  const DAYS = Object.keys(D.days).sort().reverse();
  const month = D.today.slice(0, 7), mname = MON[+month.slice(5) - 1].toUpperCase();
  const evs = ACC.filter((a) => a.phase === 'ev' && a.target != null);
  const tagOf = (a, i) => `#${i + 1} ${a ? fshort(a.firm) : ''}`;
  const sym = (s) => (/^M?NQ/.test(s) ? 'NQ' : /^M?ES/.test(s) ? 'ES' : /^M?YM/.test(s) ? 'YM' : /^M?GC|XAU/.test(s) ? 'Au' : /^M?CL/.test(s) ? 'CL' : /BTC/.test(s) ? '₿' : s.slice(0, 2));
  const nm = (a, hide) => (hide ? a.mask : a.real);
  const sel = { group: 0, day: 0 };
  const TYPES = [
    ['fleet', 'One trade', () => GRPS.length], ['day', 'Day', () => DAYS.length], ['risk', 'Loss & size', () => ACC.some((a) => a.limit)],
    ['firm', 'By firm', () => firms().length > 1], ['pass', 'Evaluations', () => evs.length], ['payout', 'Payouts', () => D.payouts.list.length],
    ['equity', 'Equity', () => DAYS.length > 1], ['single', 'One account', () => GRPS.length],
  ].filter((t) => t[2]());
  let type = TYPES.length ? TYPES[0][0] : null;
  function build(t, hide) {
    const g = GRPS[sel.group], dk = DAYS[sel.day];
    if (t === 'fleet' && g) {
      const d = new Date(g.t.slice(0, 10) + 'T12:00:00Z');
      return { type: 'fleet', title: g.sym, sub: `${g.side === 'BUY' ? 'LONG' : 'SHORT'} · ${MON[d.getUTCMonth()].slice(0, 3).toUpperCase()} ${d.getUTCDate()}`, badge: sym(g.sym), big: g.total, label: `${g.copies.length} accounts · one click`, synced: !g.man,
        items: g.copies.map((c, i) => ({ tag: tagOf(byNum[c.a], i), v: c.net })) };
    }
    if (t === 'single' && g) {
      const c = g.copies[0], a = byNum[c.a];
      return { type: 'single', title: a ? nm(a, hide).toUpperCase() : 'ACCOUNT', sub: `${g.sym} ${g.side === 'BUY' ? 'LONG' : 'SHORT'} · LEADER`, badge: sym(g.sym), big: c.net, label: `1 of ${g.copies.length} copies`, synced: !g.man,
        rows: [['ENTRY', String(c.entry ?? '—')], ['SIZE', `${c.lots} ${a ? (a.platform === 'MT5' ? 'lot' : 'ct') : ''}`], ['COPIES', String(g.copies.length)], ['GROUP P&L', money(g.total)]] };
    }
    if (t === 'day' && dk) {
      const x = D.days[dk], d = new Date(dk + 'T12:00:00Z'), items = Object.entries(x.acc).filter(([n]) => byNum[n]).map(([n, v]) => ({ name: nm(byNum[n], hide), v })).sort((p, q) => q.v - p.v);
      const ng = D.groups.filter((z) => z.d === dk).length;
      return { type: 'day', title: `${MON[d.getUTCMonth()].slice(0, 3).toUpperCase()} ${d.getUTCDate()}`, sub: `${DOW[d.getUTCDay()].toUpperCase()} · ${ng} TRADE${ng === 1 ? '' : 'S'}`, badge: 'D', big: x.v, label: `${items.length} accounts`, synced: !x.man, items };
    }
    if (t === 'risk') {
      const L = ACC.filter((a) => a.limit), h = L.filter((a) => a.used >= a.limit).length, fut = ACC.filter((a) => a.platform !== 'MT5');
      return { type: 'risk', title: 'RULES KEPT', sub: `TODAY · ${L.length} ACCOUNTS`, badge: '✓', big: 0, bigText: () => `${h} / ${L.length}`, label: 'daily loss limits hit',
        items: L.map((a, i) => ({ tag: `${fshort(a.firm)} ${last2(a.num)}`, lp: a.used / a.limit })), foot: `${fut.length ? NF.format(sum(fut, (a) => a.lotsToday)) + ' CONTRACTS' : sum(ACC, (a) => a.lotsToday).toFixed(2) + ' LOTS'} · ${h ? h + ' PAUSED' : 'NONE PAUSED'}`, synced: !D.manual };
    }
    if (t === 'firm') {
      const fs = firms().map((f) => ({ s: fshort(f.n), c: fcol(f.n), n: hide ? fname(f.n) : f.n, v: sum(f.a, (a) => a.month), k: f.a.length })).sort((p, q) => q.v - p.v);
      return { type: 'rows', title: 'BY FIRM', sub: mname, badge: '$', big: sum(fs, (f) => f.v), label: `this month · ${fs.length} firms`, rows: fs, synced: !D.manual };
    }
    if (t === 'pass') {
      const p = evs.filter((a) => a.target >= 1).length;
      return { type: 'rows', title: 'EVALUATIONS', sub: mname, badge: '★', big: 0, bigText: (k) => `${Math.round(p * k)} / ${evs.length}`, label: 'passed', synced: !D.manual,
        rows: evs.map((a) => ({ s: fshort(a.firm), c: fcol(a.firm), n: nm(a, hide), pct: a.target, tag: a.target >= 1 ? 'PASSED' : Math.round(a.target * 100) + '%' })) };
    }
    if (t === 'payout') {
      return { type: 'rows', title: 'PAYOUTS', sub: mname, badge: '$', big: D.payouts.month, bigText: (k) => '$' + NF.format(Math.round(D.payouts.month * k)), label: `paid out · ${D.payouts.list.length} payout${D.payouts.list.length > 1 ? 's' : ''}`, synced: false,
        rows: D.payouts.list.map((p) => { const a = byNum[p.a]; return { s: a ? fshort(a.firm) : '$', c: a ? fcol(a.firm) : '#555', n: a ? nm(a, hide) : '••' + last2(p.a), v: p.amount, tag: '$' + NF.format(p.amount) }; }) };
    }
    if (t === 'equity') {
      const ds = DAYS.slice(0, 30).reverse(); let run = 0; const s = [0, ...ds.map((d) => (run += D.days[d].v))];
      let peak = s[0], dd = 0, a0 = 0, b0 = 0, pi = 0; s.forEach((v, i) => { if (v > peak) { peak = v; pi = i; } if (peak - v > dd) { dd = peak - v; a0 = pi; b0 = i; } });
      return { type: 'equity', title: 'COMBINED', sub: `LAST ${ds.length} DAYS`, badge: '~', big: run, label: dd ? `max drawdown −$${NF.format(Math.round(dd))}` : 'no drawdown', series: s, dd: [a0, b0], synced: !D.manual };
    }
    return null;
  }
  const BGL = [['nightrun', 'Night run', '/look/nightrun.jpg'], ['coupe', 'Coupe', '/look/coupe.jpg'], ['katana', 'Katana', '/look/katana.jpg'], ['rivers', 'Five rivers', '/look/rivers.jpg'], ['smoke', 'Smoke'], ['ember', 'Ember'], ['floor', 'Trading floor'], ['chromecar', 'Chrome', '/look/chromecar.jpg']];
  let card = null, built = false;
  function ui() {
    panel.innerHTML = `<div class="cf-st"><div class="cf-cardcol">
      <select class="cf-pickr" id="stPick" aria-label="Pick what to share"></select>
      <div class="cf-stage"><canvas id="stCv"></canvas><button type="button" class="rp" id="stReplay" aria-label="Play again"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg></button></div></div>
    <div class="cf-glass cf-sp">
      <div class="st-tabs" id="stTabs">${[['card', 'Card'], ['bg', 'Background'], ['adj', 'Adjust'], ['fmt', 'Format'], ['txt', 'Text']].map(([k, n], i) => `<button type="button" aria-selected="${!i}" data-s="${k}">${n}</button>`).join('')}</div>
      <div data-s="card"><div class="cf-types" id="stTypes"></div>
        <div class="cf-lbl">Colour</div><div class="cf-chips" id="stCol"><button type="button" aria-pressed="true" data-v="ember">Ember</button><button type="button" aria-pressed="false" data-v="teal">Green &amp; silver</button><button type="button" aria-pressed="false" data-v="mono">White</button></div>
        <div class="cf-tick"><b>✓ Verified</b>Numbers come from your synced platforms, never typed in.</div></div>
      <div data-s="bg" hidden><div class="cf-bgs" id="stBgs">${BGL.map(([k, n, u], i) => `<button type="button" class="cf-bg" data-v="${k}" aria-pressed="${!i}" style="${u ? `background-image:linear-gradient(transparent 50%,rgba(0,0,0,.75)),url(${u})` : k === 'smoke' ? 'background:radial-gradient(circle at 40% 30%,#55555c,#0a0a0c 70%)' : k === 'ember' ? 'background:radial-gradient(circle at 50% 45%,#c2410c,#1a0702 70%)' : 'background:repeating-linear-gradient(90deg,#07100e 0 18px,#1b5c4d 18px 20px)'}"><span>${n}</span></button>`).join('')}</div>
        <div class="cf-up"><button type="button" class="secondary" id="stShuffle">Shuffle</button></div></div>
      <div data-s="adj" hidden>${[['dark', 'Darken', 45, 90], ['zoom', 'Zoom motion', 8, 20], ['glow', 'Glow', 70, 100]].map(([k, n, v, mx]) => `<div class="cf-range"><span>${n}</span><input type="range" min="0" max="${mx}" value="${v}" data-adj="${k}"><em>${v}%</em></div>`).join('')}</div>
      <div data-s="fmt" hidden><div class="cf-lbl" style="margin-top:0">Size</div><div class="cf-chips" data-opt="size"><button type="button" aria-pressed="true" data-v="story">9:16 Story</button><button type="button" aria-pressed="false" data-v="post">4:5 Post</button><button type="button" aria-pressed="false" data-v="wide">16:9 Wide</button></div>
        <div class="cf-lbl">Length</div><div class="cf-chips" data-opt="len"><button type="button" aria-pressed="false" data-v="8">8 s</button><button type="button" aria-pressed="true" data-v="12">12 s</button><button type="button" aria-pressed="false" data-v="15">15 s</button></div>
        <div class="cf-lbl">Privacy</div><div class="cf-chips"><button type="button" aria-pressed="true" id="stHide">Hide account numbers</button></div></div>
      <div data-s="txt" hidden><div class="cf-txt"><label>Name tag<input id="stName" maxlength="24" placeholder="@yourname"></label><label>Quote<input id="stQuote" maxlength="44" placeholder="Same plan. Every account."></label></div></div>
      <div class="cf-exp" style="grid-template-columns:repeat(3,minmax(0,1fr))"><button type="button" class="pri" id="stShare"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>Share</button>
        <button type="button" class="secondary" id="stVid"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14"/></svg><span>Video</span></button>
        <button type="button" class="secondary" id="stPhoto"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12M7 10l5 5 5-5M4 19h16"/></svg>Photo</button></div>
      <div id="stSt" class="muted small" style="margin-top:10px"></div>
    </div>
    <div class="cf-glass cf-gal"><div class="cf-h"><h2>Quick picks</h2><span class="muted small">Tap one</span></div><div class="g" id="stGal"></div></div></div>`;
    card = window.CopierCard.create($('#stCv'));
    try { const n = localStorage.getItem('cfName'); if (n) { $('#stName').value = n; card.set({ name: n }); } } catch (e) { /* private mode */ }
    picker(); apply();
    setTimeout(() => {
      $('#stTypes').innerHTML = TYPES.map(([k, n]) => `<button type="button" class="cf-type" data-v="${k}" aria-pressed="${type === k}"><img alt="" src="${card.still(0.16, { size: 'story' }, build(k, card.opts.hide)).toDataURL('image/jpeg', 0.8)}"><span>${n}</span></button>`).join('');
      const picks = TYPES.slice(0, 6).map(([k], i) => [k, BGL[i % 5][0], ['ember', 'teal', 'ember'][i % 3]]);
      $('#stGal').innerHTML = picks.map(([k, b, c], i) => `<button type="button" class="cf-type" data-pick="${k}|${b}|${c}" style="animation:cfIn .5s ${i * 0.06}s both"><img alt="" src="${card.still(0.2, { size: 'story', bg: b, col: c }, build(k, true)).toDataURL('image/jpeg', 0.82)}"></button>`).join('');
    }, 400);
  }
  function picker() {
    const p = $('#stPick'); const g = type === 'fleet' || type === 'single', d = type === 'day';
    p.disabled = !(g || d);
    p.innerHTML = g ? GRPS.slice(0, 60).map((x, i) => `<option value="${i}" ${i === sel.group ? 'selected' : ''}>${esc(x.sym)} ${x.side === 'BUY' ? 'long' : 'short'} · ${esc(x.t.slice(5, 10).replace('-', '/'))} ${esc(x.t.slice(11))} · ${x.copies.length} accounts · ${money(x.total)}</option>`).join('')
      : d ? DAYS.slice(0, 60).map((x, i) => `<option value="${i}" ${i === sel.day ? 'selected' : ''}>${x} · ${money(D.days[x].v)}</option>`).join('')
        : `<option>${MON[+month.slice(5) - 1]} ${month.slice(0, 4)}</option>`;
  }
  function apply() { if (type) card.data(build(type, card.opts.hide)); }
  panel.addEventListener('click', (e) => {
    const tb = e.target.closest('#stTabs button'); if (tb) { $$('#stTabs button').forEach((x) => x.setAttribute('aria-selected', x === tb)); $$('.cf-sp>[data-s]').forEach((p) => { p.hidden = p.dataset.s !== tb.dataset.s; }); return; }
    const ty = e.target.closest('#stTypes .cf-type'); if (ty) { type = ty.dataset.v; $$('#stTypes .cf-type').forEach((x) => x.setAttribute('aria-pressed', x === ty)); picker(); apply(); return; }
    const gp = e.target.closest('[data-pick]'); if (gp) { const [k, b, c] = gp.dataset.pick.split('|'); type = k; card.set({ bg: b, col: c }); $$('#stTypes .cf-type').forEach((x) => x.setAttribute('aria-pressed', x.dataset.v === k)); $$('#stBgs .cf-bg').forEach((x) => x.setAttribute('aria-pressed', x.dataset.v === b)); $$('#stCol button').forEach((x) => x.setAttribute('aria-pressed', x.dataset.v === c)); picker(); apply(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    const bg = e.target.closest('#stBgs .cf-bg'); if (bg) { card.set({ bg: bg.dataset.v }); $$('#stBgs .cf-bg').forEach((x) => x.setAttribute('aria-pressed', x === bg)); return; }
    if (e.target.closest('#stShuffle')) { const l = BGL.map((x) => x[0]).filter((x) => x !== card.opts.bg); const b = l[Math.floor(Math.random() * l.length)]; card.set({ bg: b }); $$('#stBgs .cf-bg').forEach((x) => x.setAttribute('aria-pressed', x.dataset.v === b)); card.replay(); return; }
    const co = e.target.closest('#stCol button'); if (co) { card.set({ col: co.dataset.v }); $$('#stCol button').forEach((x) => x.setAttribute('aria-pressed', x === co)); return; }
    const op = e.target.closest('[data-opt] button'); if (op) { const k = op.parentNode.dataset.opt; card.set({ [k]: k === 'len' ? +op.dataset.v : op.dataset.v }); $$('button', op.parentNode).forEach((x) => x.setAttribute('aria-pressed', x === op)); card.replay(); return; }
    const hd = e.target.closest('#stHide'); if (hd) { const v = hd.getAttribute('aria-pressed') !== 'true'; hd.setAttribute('aria-pressed', v); card.set({ hide: v }); apply(); return; }
    if (e.target.closest('#stReplay')) { card.replay(); return; }
    if (e.target.closest('#stPhoto')) { card.still(1).toBlob((b) => offer(b, 'png'), 'image/png'); return; }
    if (e.target.closest('#stShare')) {
      card.still(1).toBlob((b) => {
        const f = new File([b], 'copier-card.png', { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [f] })) navigator.share({ files: [f] }).catch(() => {}); else offer(b, 'png');
      }, 'image/png'); return;
    }
    const vb = e.target.closest('#stVid');
    if (vb && !vb.disabled) { vb.disabled = true; const sp = vb.querySelector('span'); card.record((s) => { sp.textContent = s > 0 ? s + ' s' : 'Saving…'; }, (blob) => { vb.disabled = false; sp.textContent = 'Video'; if (blob) offer(blob, blob.type.includes('mp4') ? 'mp4' : 'webm'); else toast('Video needs Chrome, Edge or Safari'); }); }
  });
  panel.addEventListener('change', (e) => { if (e.target.id === 'stPick') { if (type === 'day') sel.day = +e.target.value; else sel.group = +e.target.value; apply(); } });
  panel.addEventListener('input', (e) => {
    const k = e.target.dataset.adj; if (k) { card.set({ [k]: +e.target.value }); e.target.nextElementSibling.textContent = e.target.value + '%'; return; }
    if (e.target.id === 'stName') { card.set({ name: e.target.value }); try { localStorage.setItem('cfName', e.target.value); } catch (x) { /* private mode */ } }
    if (e.target.id === 'stQuote') card.set({ quote: e.target.value });
  });
  function offer(blob, ext) {
    const st = $('#stSt'); const name = `copier-${type}-${D.today}.${ext}`;
    if (window.SaveFile) window.SaveFile.offer({ status: st, blob, name, kind: ext === 'png' ? 'picture' : 'video', btn: 'btn small', alt: 'btn small secondary' });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); }
  }
  return {
    start() { if (!type) { panel.innerHTML = '<section class="cf-glass cf-empty"><b>Nothing to share yet</b>Cards appear after your first copied trade.</section>'; return; } if (!built) { built = true; ui(); } card.start(); },
    stop() { if (card) card.stop(); },
    pick(k) { if (!TYPES.some((t) => t[0] === k)) return; type = k; if (built) { picker(); apply(); $$('#stTypes .cf-type').forEach((x) => x.setAttribute('aria-pressed', x.dataset.v === k)); } },
  };
})();

function renderAll() { control(); desk(); live(); accounts(); rules(); }
let first = location.hash.slice(1);
if (!TABS.includes(first)) { try { first = sessionStorage.getItem('cfTab') || 'control'; } catch (e) { first = 'control'; } }
// one broken part must never leave a blank page: show what failed with a Reload button
try { firmStrip(); renderAll(); show(first); } catch (e) {
  if (window.console) console.error('[copier]', e);
  $$('.cf-panel').forEach((x) => { x.hidden = x.dataset.p !== 'control'; });
  $('#cfControl').innerHTML = `<section class="cf-glass cf-empty" role="alert"><b>The Copier could not load</b>Something on this page went wrong. Your copies keep running in MT5 and NinjaTrader. <button type="button" class="small" onclick="location.reload()">Reload</button></section>`;
}
addEventListener('hashchange', () => { const t = location.hash.slice(1); if (TABS.includes(t)) show(t); });
})();
