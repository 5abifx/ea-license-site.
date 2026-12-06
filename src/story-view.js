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
    const cls = S.sizeLike ? (p.rev ? 'b rev' : p.up || p.afterLoss ? 'b up' : 'b') + (p.noStop ? ' ns' : '') : p.cause === S.main.key && p.dmg > 0 ? 'b up' : 'b';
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
function storyHtml(S, { name, status, money, progress, planHref, tradeRow, dayLabelOf }) {
  const pc = (v) => (S.pct ? `${sgn(v)}%` : money(v));
  const mo = (v) => money(v).replace('.00', '');
  const amt = (v) => money(Math.abs(v)).replace(/^[+−-]/, '').replace('.00', '');   // a size of money, no sign
  const cost = S.gap;
  const lost = S.breakers.reduce((a, p) => a + p.dmg, 0) || 0;
  const stamp = { blown: 'Blown', passed: 'Passed', payout: 'Paid out' }[status] || '';
  const steadyLbl = S.hasRisk ? rp(S.base) + '%' : 'your usual size';
  // the main cause (src/story.js causes): headline, labels and the second line follow it
  const M = S.main, K = M ? M.key : '';
  const HEAD = { size: 'The size changes', nostop: 'Trades without a stop', revenge: 'Jumping back in after losses', overtrade: 'Overtrading', hold: 'Holding losers past the stop',
    session: `Trading ${M && M.name ? M.name : 'the wrong session'}`, bigday: `One day, ${M && M.day ? nice(M.day) : ''},` };
  const NOUN = { size: 'size changes', nostop: 'trades with no stop', revenge: 'trades after losses', overtrade: 'overtrading', hold: 'holding losers', session: M && M.name ? M.name : 'one session', bigday: 'one bad day' };
  const altLbl = S.sizeLike ? `Same trades at ${steadyLbl}` : { revenge: 'Without the trades after losses', overtrade: `At ${S.normalDay} trades a day`, hold: 'Stops taken at −1R', session: `Without ${NOUN.session}`, bigday: 'With a normal bad day' }[K];
  const blew = status === 'blown' || (S.max && S.pct && S.real <= -S.max * 0.85);
  const lead = M
    ? `${S.R >= 0 && S.sizeLike ? `Your trades made <b>${sgn(S.R)}R</b>. ` : ''}<em>${HEAD[K]} ${blew ? 'lost the account' : `cost you ${amt(M.dmg)}`}.</em>`
    : 'Nothing stands out. The balance follows your trades.';
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const also = S.causes.length > 1 ? `<p class="st-also">Also: ${S.causes.slice(1, 3).map((c) => `${esc(cap(c.key === 'session' && c.name ? c.name : NOUN[c.key] || c.key))} cost another <b>${amt(c.dmg)}</b>`).join(' · ')}.</p>` : '';
  const head = `<div class="st-h"><div><span class="st-k">Account story</span><h2>${name}${stamp ? ` <em class="st-stamp ${status}">${stamp}</em>` : ''}</h2></div>
    <div class="st-key"><span><i class="re"></i>Real account</span><span><i class="fx"></i>${altLbl || 'Same trades at ' + steadyLbl}</span>${S.turn > 0 && M ? `<span><i class="gp"></i>What ${esc(NOUN[K])} cost</span>` : ''}</div></div>`;
  const nums = `<div class="st-nums">
    <div><small>Your trades</small><b class="${S.R >= 0 ? 'pos' : 'neg'}">${sgn(S.R)}R</b><span>${S.noStop ? `${S.noStop} with no stop counted as −1R` : `${S.pts.length} trades`}</span></div>
    <div><small>${altLbl || 'Same trades at ' + steadyLbl}</small><b>${pc(S.fixed)}</b><span>${S.sizeLike ? 'what your trading was worth' : 'the same account without it'}</span></div>
    <div class="${cost > 0.5 ? 'hot' : ''}"><small>Real account</small><b>${pc(S.real)}</b><span>${cost > 0.05 && M ? `${S.pct ? f1(cost) + '%' : mo(cost)} lost to ${esc(NOUN[K])}` : 'nothing big lost'}</span></div></div>`;
  let said = '';
  if (!S.sizeLike && S.turn > 0 && S.before && S.after) {
    const b = S.before, a = S.after, at = `Up to <b>${nice(S.pts[S.turn - 1].day)}</b> you were <b>${sgn(b.R)}R</b>`;
    said = `<p class="st-say">${{
      overtrade: `${at} with about <b>${b.perDay.toFixed(1)} trades a day</b>. Then it went to <b>${a.perDay.toFixed(1)} a day</b>, and the trades past ${S.normalDay} a day lost <b>${amt(M.dmg)}</b>.`,
      revenge: `${at}. Then trades came within minutes of a loss: <b>${M.ids.length}</b> of them, and they lost <b>${amt(M.dmg)}</b>.`,
      hold: `${at}. Then losers were held past the stop: <b>${M.ids.length}</b> trades went beyond −1R and cost <b>${amt(M.dmg)}</b> more than the stop would have.`,
      session: `Your other sessions made money. <b>${esc(M.name || '')}</b> lost <b>${amt(M.dmg)}</b> over ${M.ids.length} trades.`,
      bigday: `One day did most of the damage: <b>${nice(M.day)}</b>.`,
    }[K] || ''}</p>`;
  } else if (S.turn > 0 && S.before && S.after) {
    const p = S.pts[S.turn];
    const rk = S.pts.slice(0, S.turn).map((q) => q.risk).filter((v) => v > 0), lo = Math.min(...rk), hi = Math.max(...rk);
    said = `<p class="st-say">Up to <b>${nice(S.pts[S.turn - 1].day)}</b> you were <b>${sgn(S.before.R)}R</b>${S.hasRisk && rk.length ? `, risking ${rp(lo)}${hi > lo * 1.2 ? '–' + rp(hi) : ''}% a trade` : ''}.
      ${S.streak >= 2 ? `After <b>${S.streak} losses in a row</b>, ` : S.streak === 1 ? 'After a loss, ' : 'Then '}the size went to <b>${p.x.toFixed(1)}×</b>${S.after.ns ? `, <b>${S.after.ns} trade${S.after.ns === 1 ? '' : 's'}</b> had no stop` : ''}${S.after.rev ? ` and <b>${S.after.rev} trade${S.after.rev === 1 ? '' : 's'}</b> came fast after losses` : ''}.</p>`;
  }
  const MARK = { revenge: 'Taken fast after a loss', overtrade: `Over ${S.normalDay} trades that day`, hold: 'Held past the stop', session: `In ${M && M.name ? M.name : 'that session'}`, bigday: 'On the worst day' }[K];
  const barKey = !S.sizeLike ? `<div class="st-key st-bk"><span><i class="sz"></i>Each trade</span><span><i class="sz up"></i>${esc(MARK || '')}</span></div>` : `<div class="st-key st-bk"><span><i class="sz"></i>Size of each trade</span><span><i class="sz up"></i>Bigger than usual</span>${S.noStop ? '<span><i class="sz ns"></i>No stop</span>' : ''}${S.revN ? '<span><i class="dt"></i>Back in fast after a loss</span>' : ''}</div>`;
  const chartCard = `<section class="card st st-anim">${head}<p class="st-lead">${lead}</p>${also}${nums}<div class="st-chart">${chart(S, { money })}${chart(S, { money, W: 400, H: 230, B: 60, cls: ' ph' })}</div>${barKey}${said}</section>`;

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

  // the trades that broke it: the journal's own trade rows (src/trade-rows.js, MT5 History style), grouped by day,
  // each with why it broke the rules and what the same trade costs at the usual size
  const br = [...S.breakers].sort((a, b) => String(a.o || a.day).localeCompare(String(b.o || b.day)));
  const days = {};
  br.forEach((p) => (days[p.day] ||= []).push(p));
  const breakers = br.length && tradeRow ? `<section class="card sbt"><div class="st-h"><div><span class="st-k">${br.length} trades</span><h2>The trades that broke it</h2></div>
      <b class="tl-pill neg big">${mo(-lost)}</b></div>
    <div class="tl-list">${Object.keys(days).map((d) => `<div class="tl-day"><span>${esc(dayLabelOf ? dayLabelOf(d) : nice(d))}</span><b class="tl-pill neg">${mo(days[d].reduce((a, p) => a + p.net, 0))}</b></div>
      ${days[d].map((p) => { const extra = ['size', 'nostop'].includes(p.cause) || (p.cause === 'revenge' && p.x >= 1.5);
        const tag = { overtrade: `Trade ${p.nDay} of the day`, hold: `Held to ${p.r.toFixed(1)}R`, session: p.sess || '', bigday: 'Worst day' }[p.cause];
        return `<div class="sbt-t">${tradeRow(p.id, [...(tag ? [tag] : []), ...p.why].slice(0, 3))}
        <div class="sbt-u"><span>${esc(p.note || '')}${/: $/.test(p.note || '') ? `<b>${mo(p.steadyNet)}</b>` : ''}</span><span class="x">${mo(-p.dmg)} ${extra ? 'extra' : 'lost'}</span></div></div>`; }).join('')}`).join('')}</div>
    <p class="sbq-sum"><b>${mo(-lost)}</b> went on these ${br.length} trades${S.sizeLike ? `, on top of what they would have cost at ${steadyLbl}` : ''}.</p></section>` : '';

  return `<link rel="stylesheet" href="/story.css"><div class="st-wrap">${chartCard}<div class="st-two">${changed}${fix}</div>${breakers}${progress || ''}</div><script src="/story.js"></script>`;
}

// "Are you getting better?": cards in the Copier Live look (public/copier-hub.css .cf-ac), one per account (or week),
// oldest first: badge + name, Better/Same/Worse vs the one before, R a trade + its R line, bars for usual size and size-ups after a loss
function progressHtml(G, { by, key }) {
  if (!G) return '';
  const V = { better: ['Getting better', 'ok'], same: ['About the same', 'pay'], worse: ['Slipping', 'lk'] }[G.verdict];
  const short = (f) => String(f || '?').replace(/[^A-Za-z0-9 ]/g, '').split(/[\s-]+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
  const col = (p) => (p < 0.6 ? '#f0464b' : p < 0.8 ? '#f5a524' : '#26c6a0');
  const spark = (pts) => {
    let c = 0; const v = [0, ...pts.map((p) => (c += p.r))];
    const lo = Math.min(...v), hi = Math.max(...v), sp = hi - lo || 1, W = 96, H = 30;
    const d = v.map((y, i) => `${i ? 'L' : 'M'}${((W * i) / (v.length - 1)).toFixed(1)},${(H - ((y - lo) / sp) * H).toFixed(1)}`).join(' ');
    return `<svg class="spk" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" stroke="${c < 0 ? '#f0464b' : '#26c6a0'}"/></svg>`;
  };
  // second bar follows this account's main cause
  const B2 = { overtrade: ['Over normal', (r) => r.cnt.overtrade, 'trades'], hold: ['Past stop', (r) => r.cnt.hold, 'held'], nostop: ['No stop', (r) => r.cnt.nostop, 'trades'],
    revenge: ['After loss', (r) => r.cnt.revenge, 'fast'] }[key] || ['Size-ups', (r) => r.rev, 'after a loss'];
  const maxRev = Math.max(1, ...G.rows.map(B2[1]));
  const cards = G.rows.map((r, i) => {
    const prev = G.rows[i - 1];
    const vs = !prev ? ['off', 'First'] : r.steady >= prev.steady + 8 && r.rev <= prev.rev ? ['ok', 'Better'] : r.steady <= prev.steady - 8 || r.rev > prev.rev ? ['lk', 'Worse'] : ['pay', 'Same'];
    const st = { blown: 'Blown', passed: 'Passed', payout: 'Paid out' }[r.status];
    return `<div class="sl-ac${r.cur ? ' cur' : ''}" style="--d:${i * 60}ms"><div class="top"><span class="sl-badge">${by === 'week' ? 'W' : esc(short(r.firm))}</span>
        <div class="nm"><b>${r.label}</b><small>${by === 'week' ? 'Week' : esc(r.plat || '')}${st ? ' · ' + st : ''} · ${r.n} trades</small></div><span class="sl-tag ${vs[0]}">${vs[1]}</span></div>
      <div class="mid"><span class="sl-pv ${r.rPer >= 0 ? 'pos' : 'neg'}">${sgn(r.rPer, 2)}R<small>a trade</small></span>${spark(r.pts)}</div>
      <div class="sl-bars"><div><span>Usual size</span><span class="b"><i style="--w:${r.steady}%;background:${col(r.steady / 100)}"></i></span><em>${r.steady}%</em></div>
        <div><span>${B2[0]}</span><span class="b"><i style="--w:${B2[1](r) ? Math.max(8, (B2[1](r) / maxRev) * 100) : 0}%;background:#f0464b"></i></span><em>${B2[1](r) ? B2[1](r) + ' ' + B2[2] : 'none'}</em></div></div></div>`;
  }).join('');
  return `<section class="card sl st-anim"><div class="st-h"><div><span class="st-k">${by === 'week' ? 'Week by week' : 'Account by account'} · oldest first</span><h2>Are you getting better?</h2></div><span class="sl-tag big ${V[1]}">${V[0]}</span></div>
    <div class="sl-grid">${cards}</div></section>`;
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
