// Insights "Account story" HTML (data from src/story.js). Quiet colours: white/grey lines, orange only where it went wrong,
// teal/red only on result numbers. Inline SVG; public/story.js only adds the draw-in. Styles: public/story.css (.st-*).
const { esc } = require('./views');

const f1 = (v) => (Math.abs(v) < 10 ? v.toFixed(1) : Math.round(v).toString());
const sgn = (v, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)}`;
const rp = (v) => (v < 1 ? v.toFixed(2) : v.toFixed(1).replace(/\.0$/, ''));
const nice = (d) => { const t = Date.parse(d + 'T00:00:00Z'); return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : d; };

// the big chart: real line vs same trades at steady risk, the turn, the max loss line, and the size bars under it
function chart(S, { money, W = 1000, H = 300, B = 70, cls = '' }) {
  const padL = 46, padR = 14, padT = 16;
  const pts = S.pts, n = pts.length;
  const vals = pts.flatMap((p) => [p.real, p.fixed]).concat([0]);
  if (S.max && S.pct) vals.push(-S.max);
  if (S.target && S.pct && Math.max(...pts.map((p) => p.real)) >= S.target / 2) vals.push(S.target);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo || 1; lo -= span * 0.08; hi += span * 0.08;
  const x = (i) => padL + ((W - padL - padR) * (i + 1)) / n;
  const y = (v) => padT + ((H - padT - 10) * (hi - v)) / (hi - lo);
  const x0 = padL, y0 = y(0);
  const line = (key, a = 0, b = n) => `M${a === 0 ? `${x0},${y0} ` : ''}${pts.slice(a, b).map((p) => `${x(p.i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' L')}`;
  const unit = S.pct ? '%' : '';
  const lab = (v) => (S.pct ? `${sgn(v, Math.abs(v) < 10 && v % 1 ? 1 : 0)}%` : money(v).replace('.00', ''));
  // y grid: 0, the ends, and the limits
  const ticks = [0];
  const step = (() => { const raw = (hi - lo) / 4, p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw); })();
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) if (Math.abs(v) > step / 4) ticks.push(v);
  const grid = ticks.map((v) => `<line x1="${padL}" x2="${W - padR}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="${v === 0 ? 'z' : 'g'}"/><text x="${padL - 8}" y="${(y(v) + 4).toFixed(1)}" class="ax" text-anchor="end">${lab(v)}</text>`).join('');
  const lim = [];
  if (S.max && S.pct) lim.push(`<line x1="${padL}" x2="${W - padR}" y1="${y(-S.max).toFixed(1)}" y2="${y(-S.max).toFixed(1)}" class="lim"/><text x="${W - padR}" y="${(y(-S.max) - 6).toFixed(1)}" class="lim-t" text-anchor="end">Max loss −${S.max}%</text>`);
  if (S.target && S.pct && Math.max(...pts.map((p) => p.real)) >= S.target / 2) lim.push(`<line x1="${padL}" x2="${W - padR}" y1="${y(S.target).toFixed(1)}" y2="${y(S.target).toFixed(1)}" class="tgt"/><text x="${W - padR}" y="${(y(S.target) - 6).toFixed(1)}" class="tgt-t" text-anchor="end">Target +${S.target}%</text>`);
  // the gap after the turn, shaded orange
  const t = S.turn;
  let gapArea = '', turnMark = '';
  if (t > 0) {
    const a = pts.slice(t - 1);
    gapArea = `<path class="gap" d="M${a.map((p) => `${x(p.i).toFixed(1)},${y(p.fixed).toFixed(1)}`).join(' L')} L${[...a].reverse().map((p) => `${x(p.i).toFixed(1)},${y(p.real).toFixed(1)}`).join(' L')} Z"/>`;
    const tx = x(t - 0.5);
    turnMark = `<line x1="${tx.toFixed(1)}" x2="${tx.toFixed(1)}" y1="${padT}" y2="${H + B - 6}" class="turn"/>
      <g class="turn-tag" transform="translate(${Math.min(tx, W - 130).toFixed(1)},${padT})"><rect x="6" y="0" width="120" height="24" rx="12"/><text x="18" y="16">Changed · ${esc(nice(pts[t].day))}</text></g>`;
  }
  // size bars: one per trade, height = size vs usual; usual line at 1x
  const maxX = Math.max(2, ...pts.map((p) => p.x));
  const by = (v) => H + B - 6 - ((B - 18) * v) / maxX;
  const bw = Math.max(2, Math.min(14, ((W - padL - padR) / n) * 0.62));
  const bars = pts.map((p) => {
    const cls = (p.rev ? 'b rev' : p.up || p.afterLoss ? 'b up' : 'b') + (p.noStop ? ' ns' : '');
    const tip = `${nice(p.day)} · ${p.noStop ? 'NO STOP · ' + (p.lots || '') + ' lots' : S.hasRisk && p.risk ? rp(p.risk) + '% risk' : (p.lots || '') + ' lots'} (${p.x.toFixed(1)}× usual) · ${sgn(p.r, 1)}R${p.rev ? ' · back in fast after a loss' : p.afterLoss ? ' · sized up after a loss' : ''}`;
    return `<rect class="${cls}" x="${(x(p.i) - bw / 2).toFixed(1)}" y="${by(p.x).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1.5, H + B - 6 - by(p.x)).toFixed(1)}" rx="1.5"><title>${esc(tip)}</title></rect>${p.rev ? `<circle class="rd" cx="${x(p.i).toFixed(1)}" cy="${(by(p.x) - 6).toFixed(1)}" r="3"/>` : ''}`;
  }).join('');
  const usual = `<line x1="${padL}" x2="${W - padR}" y1="${by(1).toFixed(1)}" y2="${by(1).toFixed(1)}" class="u"/><text x="${padL - 8}" y="${(by(1) + 4).toFixed(1)}" class="ax" text-anchor="end">${S.hasRisk ? rp(S.base) + '%' : '1×'}</text>
    <text x="${padL - 8}" y="${(H + 12).toFixed(1)}" class="ax" text-anchor="end">Size</text>`;
  const end = pts[n - 1];
  return `<svg class="st-svg${cls}" viewBox="0 0 ${W} ${H + B}" role="img" aria-label="Real balance against the same trades at your usual risk">
    ${grid}${lim.join('')}${gapArea}
    <g class="ln"><path class="fx" d="${line('fixed')}"/>
    <path class="re" d="${line('real', 0, t > 0 ? t : n)}"/>
    ${t > 0 ? `<path class="re bad" d="M${x(t - 1).toFixed(1)},${y(pts[t - 1].real).toFixed(1)} L${pts.slice(t).map((p) => `${x(p.i).toFixed(1)},${y(p.real).toFixed(1)}`).join(' L')}"/>` : ''}</g>
    <circle class="end fx-e" cx="${x(end.i).toFixed(1)}" cy="${y(end.fixed).toFixed(1)}" r="4.5"/>
    <circle class="end re-e${S.real < S.fixed ? ' bad' : ''}" cx="${x(end.i).toFixed(1)}" cy="${y(end.real).toFixed(1)}" r="4.5"/>
    ${turnMark}${usual}${bars}
  </svg>`;
}

// one bar pair: before (grey) vs after (orange when worse)
function pair(label, a, b, fmt, worse) {
  const m = Math.max(a, b) || 1, bad = worse(a, b);
  return `<div class="st-pr${bad ? ' bad' : ''}"><span class="st-pl">${label}</span>
    <div class="st-pb"><i style="width:${Math.max(2, (a / m) * 100).toFixed(0)}%"></i><b>${fmt(a)}</b></div>
    <div class="st-pb af"><i style="width:${Math.max(2, (b / m) * 100).toFixed(0)}%"></i><b>${fmt(b)}</b></div></div>`;
}

// name / labels are HTML from acctLabel (already escaped, private-mode aware)
// Quiet v3 (same look as the rest of Insights / Prop accounts): one plain headline, 3 tiles, the chart that draws in
// (public/story.js), what changed before vs after, next time, then the trades that broke it as quiet rows.
function storyHtml(S, { name, status, money, progress, planHref }) {
  const pc = (v) => (S.pct ? `${sgn(v)}%` : money(v));
  const mo = (v) => money(v).replace('.00', '');
  const cost = S.gap;
  const lost = S.breakers.reduce((a, p) => a + p.cost, 0) || 0;
  const stamp = { blown: 'Blown', passed: 'Passed', payout: 'Paid out' }[status] || '';
  const steadyLbl = S.hasRisk ? rp(S.base) + '%' : 'your usual size';
  const lead = cost > 0.5 && S.fixed > S.real
    ? (S.R >= 0 ? `Your trades made <b>${sgn(S.R)}R</b>. <em>The size changes lost the account.</em>` : `Your trades lost <b>${sgn(S.R)}R</b>, but <em>the size changes made it ${S.pct ? f1(cost) + '%' : mo(cost)} worse.</em>`)
    : 'Your size stayed steady. The balance follows your trades.';
  const head = `<div class="st-h"><div><span class="st-k">Account story</span><h2>${name}${stamp ? ` <em class="st-stamp ${status}">${stamp}</em>` : ''}</h2></div>
    <div class="st-key"><span><i class="re"></i>Real account</span><span><i class="fx"></i>Same trades at ${steadyLbl}</span>${S.turn > 0 ? '<span><i class="gp"></i>What the size cost</span>' : ''}</div></div>`;
  const nums = `<div class="st-nums">
    <div><small>Your trades</small><b class="${S.R >= 0 ? 'pos' : 'neg'}">${sgn(S.R)}R</b><span>${S.noStop ? `${S.noStop} with no stop counted as −1R` : `${S.pts.length} trades`}</span></div>
    <div><small>Same trades at ${steadyLbl}</small><b>${pc(S.fixed)}</b><span>what your trading was worth</span></div>
    <div class="${cost > 0.5 ? 'hot' : ''}"><small>Real account</small><b>${pc(S.real)}</b><span>${cost > 0.05 ? `${S.pct ? f1(cost) + '%' : mo(cost)} lost to size changes` : 'same as steady'}</span></div></div>`;
  let said = '';
  if (S.turn > 0 && S.before && S.after) {
    const p = S.pts[S.turn];
    const rk = S.pts.slice(0, S.turn).map((q) => q.risk).filter((v) => v > 0), lo = Math.min(...rk), hi = Math.max(...rk);
    said = `<p class="st-say">Up to <b>${nice(S.pts[S.turn - 1].day)}</b> you were <b>${sgn(S.before.R)}R</b>${S.hasRisk && rk.length ? `, risking ${rp(lo)}${hi > lo * 1.2 ? '–' + rp(hi) : ''}% a trade` : ''}.
      ${S.streak >= 2 ? `After <b>${S.streak} losses in a row</b>, ` : S.streak === 1 ? 'After a loss, ' : 'Then '}the size went to <b>${p.x.toFixed(1)}×</b>${S.after.ns ? `, <b>${S.after.ns} trade${S.after.ns === 1 ? '' : 's'}</b> had no stop` : ''}${S.after.rev ? ` and <b>${S.after.rev} trade${S.after.rev === 1 ? '' : 's'}</b> came fast after losses` : ''}.</p>`;
  }
  const barKey = `<div class="st-key st-bk"><span><i class="sz"></i>Size of each trade</span><span><i class="sz up"></i>Bigger than usual</span>${S.noStop ? '<span><i class="sz ns"></i>No stop</span>' : ''}${S.revN ? '<span><i class="dt"></i>Back in fast after a loss</span>' : ''}</div>`;
  const chartCard = `<section class="card st st-anim">${head}<p class="st-lead">${lead}</p>${nums}<div class="st-chart">${chart(S, { money })}${chart(S, { money, W: 400, H: 230, B: 60, cls: ' ph' })}</div>${barKey}${said}</section>`;

  let changed = '';
  if (S.before && S.after) {
    const b = S.before, a = S.after;
    changed = `<section class="card st-ch"><div class="st-h"><h2>What changed after ${esc(nice(S.pts[S.turn].day))}</h2><div class="st-key"><span><i class="bf"></i>Before</span><span><i class="af"></i>After</span></div></div>
      ${S.hasRisk ? pair('Risk a trade', b.risk, a.risk, (v) => rp(v) + '%', (p, q) => q > p * 1.25) : pair('Size vs usual', b.x, a.x, (v) => v.toFixed(1) + '×', (p, q) => q > p * 1.25)}
      ${pair('Win rate', b.win, a.win, (v) => Math.round(v) + '%', (p, q) => q < p - 8)}
      ${b.ns || a.ns ? pair('Trades with no stop', b.ns, a.ns, (v) => String(v), (p, q) => q > p) : ''}
      ${b.rev || a.rev ? pair('Back in fast after a loss', b.rev, a.rev, (v) => String(v), (p, q) => q > p) : ''}
      ${pair('Trades a day', b.perDay, a.perDay, (v) => v.toFixed(1), (p, q) => q > p * 1.4)}</section>`;
  }
  const fix = `<section class="card st-fix"><span class="st-k">Next time</span><p>${esc(S.fix.line)}</p>
    <div class="st-fix-row">${S.fix.katana ? `<span class="st-chip">${esc(S.fix.katana)}</span>` : ''}${S.fix.key && S.fix.key !== 'keep' ? `<a class="st-chip ln" href="${esc(planHref(S.fix.key))}">Add it to my plan ›</a>` : ''}</div></section>`;

  const tm = (o) => { const d = nice(String(o).slice(0, 10)); const h = String(o).slice(11, 16); return h ? `${d} · ${h}` : d; };
  const br = [...S.breakers].sort((a, b) => String(a.o || a.day).localeCompare(String(b.o || b.day)));
  const brMax = Math.max(1, ...br.map((p) => -p.net));
  const breakers = br.length ? `<section class="card st-anim"><div class="st-h"><div><span class="st-k">${br.length} trades</span><h2>The trades that broke it</h2></div>
      <div class="st-key"><span><i class="af"></i>What it cost</span><span><i class="bf"></i>Same trade at ${steadyLbl}</span></div></div>
    <div class="sbq-rows">${br.map((p, i) => `<div class="sbq">
      <div class="sbq-d"><b>${esc(tm(p.o || p.day))}</b><small>${String(p.side || '').toUpperCase().startsWith('S') ? 'Sell' : 'Buy'}${p.lots ? ' · ' + p.lots + ' lots' : ''}</small></div>
      <div class="sbq-w">${p.why.slice(0, 3).map((w) => `<span>${esc(w)}</span>`).join('')}</div>
      <div class="sbq-b"><div class="re"><i style="--w:${((-p.net / brMax) * 100).toFixed(1)}%;--d:${i * 120}ms"></i><b>${mo(p.net)}</b></div>
        <div class="fx"><i style="--w:${Math.max(0.5, (-p.steadyNet / brMax) * 100).toFixed(1)}%;--d:${i * 120 + 300}ms"></i><b>${mo(p.steadyNet)}</b></div></div>
      <div class="sbq-c"><b>${mo(-p.cost)}</b><small>extra</small></div></div>`).join('')}</div>
    <p class="sbq-sum"><b>${mo(-lost)}</b> went on these ${br.length} trades, on top of what they would have cost at ${steadyLbl}.</p></section>` : '';

  return `<link rel="stylesheet" href="/story.css"><div class="st-wrap">${chartCard}<div class="st-two">${changed}${fix}</div>${breakers}${progress || ''}</div><script src="/story.js"></script>`;
}

// "Are you getting better?": one column per account (or week), steady size % + size-ups after a loss + R a trade
function progressHtml(G, { by }) {
  if (!G) return '';
  const V = { better: ['Getting better', 'pos'], same: ['About the same', ''], worse: ['Slipping', 'bad'] }[G.verdict];
  const cols = G.rows.map((r, i) => `<div class="st-pc${i === G.rows.length - 1 ? ' now' : ''}">
      <b class="st-pv">${r.steady}%</b><div class="st-pbar"><i style="height:${r.steady}%"></i></div>
      <div class="st-dots">${'<i></i>'.repeat(Math.min(6, r.rev))}${r.rev > 6 ? '<small>+' + (r.rev - 6) + '</small>' : ''}</div>
      <span class="${r.rPer >= 0 ? 'pos' : 'neg'}">${sgn(r.rPer, 2)}R</span><small>${r.label}</small></div>`).join('');
  return `<section class="card st-prog"><div class="st-h"><div><span class="st-k">${by === 'week' ? 'Week by week' : 'Account by account'}</span><h2>Are you getting better?</h2></div><em class="st-verdict ${V[1]}">${V[0]}</em></div>
    <div class="st-pcols">${cols}</div>
    <div class="st-key"><span><i class="re"></i>Trades at your usual size</span><span><i class="dt"></i>Sized up after a loss</span><span>R a trade</span></div></section>`;
}

// no account picked: a mini card per account, both lines, the gap
function pickHtml(list, { href, money }) {
  if (!list.length) return '<section class="card"><p class="muted">Each account needs 8 trades for its story.</p></section>';
  const mini = (S) => {
    const W = 240, H = 70, pts = S.pts, n = pts.length;
    const vals = pts.flatMap((p) => [p.real, p.fixed]).concat([0]);
    const lo = Math.min(...vals), hi = Math.max(...vals), sp = hi - lo || 1;
    const x = (i) => (W * (i + 1)) / n, y = (v) => 4 + ((H - 8) * (hi - v)) / sp;
    const l = (k) => `M0,${y(0).toFixed(1)} L${pts.map((p) => `${x(p.i).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' L')}`;
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="z"/><path class="fx" d="${l('fixed')}"/><path class="re${S.gap > 0.5 ? ' bad' : ''}" d="${l('real')}"/></svg>`;
  };
  return `<link rel="stylesheet" href="/story.css"><p class="muted small">Pick an account to see its story: the real balance next to the same trades at a steady risk.</p>
    <div class="st-picks">${list.map(({ a, S, name, status }) => `<a class="st-pick" href="${esc(href(a))}"><div class="st-ph"><b>${name}</b>${{ blown: 1, passed: 1, payout: 1 }[status] ? `<em class="st-stamp ${status}">${{ blown: 'Blown', passed: 'Passed', payout: 'Paid out' }[status]}</em>` : ''}</div>
      ${mini(S)}<div class="st-pn"><span>${sgn(S.R)}R</span><span class="${S.real >= 0 ? 'pos' : 'neg'}">${S.pct ? sgn(S.real) + '%' : money(S.real)}</span>${S.gap > 0.5 ? `<span class="hot">${S.pct ? f1(S.gap) + '%' : money(S.gap)} lost to size</span>` : '<span>steady</span>'}</div></a>`).join('')}</div>`;
}

module.exports = { storyHtml, progressHtml, pickHtml };
