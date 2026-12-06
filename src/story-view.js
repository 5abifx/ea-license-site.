// Insights "Account story" HTML (data from src/story.js). Quiet colours: white/grey lines, orange only where it went wrong,
// teal/red only on result numbers. Inline SVG, no JS. Styles: public/story.css (.st-*).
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
// The story is a REPLAY (public/story.js): the real balance and the same trades at the usual size draw trade by trade,
// a card follows every trade, and it slows down and flashes on the trades that broke the account. Then the breakers,
// one by one, with what each cost against what it costs at the usual size. Then "Replay with my rule".
function storyHtml(S, { name, status, money, progress, planHref, cur }) {
  const tm = (o) => { const d = nice(String(o).slice(0, 10)); const h = String(o).slice(11, 16); return h ? `${d} · ${h}` : d; };
  const data = {
    cur: cur || 'USD', pct: S.pct, start: S.start, base: S.hasRisk ? +S.base.toFixed(2) : null, max: S.max, status: status || '',
    turnR: S.before ? +S.before.R.toFixed(1) : null, R: +S.R.toFixed(1), fix: S.fix.line,
    ch: S.chapters.map((c) => ({ name: c.name, from: c.from, to: c.to, day: nice(c.day), n: c.n, R: +c.R.toFixed(1), net: Math.round(c.net), bad: c.bad, ns: c.ns, maxX: +c.maxX.toFixed(1), maxRisk: c.maxRisk ? +c.maxRisk.toFixed(2) : null, mins: c.mins })),
    p: S.pts.map((p) => ({ t: tm(p.o || p.day), s: String(p.side || '').toUpperCase().startsWith('S') ? 'SELL' : 'BUY', l: p.lots, k: p.risk ? +p.risk.toFixed(2) : null,
      n: Math.round(p.net * 100) / 100, sn: Math.round(p.steadyNet * 100) / 100, re: +p.real.toFixed(3), fx: +p.fixed.toFixed(3), x: +p.x.toFixed(2), b: p.bad ? 1 : 0, ns: p.noStop ? 1 : 0, w: p.why })),
  };
  const stamp = { blown: 'Blown', passed: 'Passed', payout: 'Paid out' }[status] || '';
  const stage = `<section class="sp" id="sp" data-no-ig aria-label="Account story replay">
    <div class="sp-top"><div><span class="st-k">Account story</span><h2>${name}${stamp ? ` <em class="st-stamp ${status}">${stamp}</em>` : ''}</h2></div>
      <div class="sp-ctl"><button type="button" class="sp-btn" data-sp="play" aria-label="Play">▶ Replay</button><button type="button" class="sp-btn rule" data-sp="fix">Replay with my rule</button></div></div>
    <nav class="sp-ch" aria-label="Chapters">${S.chapters.map((c, i) => `<button type="button" data-ch="${i}"><i>${i + 1}</i><span>${esc(c.name)}</span></button>`).join('')}</nav>
    <div class="sp-stage">
      <div class="sp-meters">
        <div class="sp-m re"><small>Real account</small><b data-m="re">0%</b></div>
        <div class="sp-m fx"><small>Same trades at ${S.hasRisk ? rp(S.base) + '%' : 'your usual size'}</small><b data-m="fx">0%</b></div>
        <div class="sp-m lost"><small>Lost to size</small><b data-m="lost">$0</b></div>
      </div>
      <div class="sp-cap" aria-live="polite"></div>
      <svg class="sp-svg" aria-hidden="true"></svg>
      <div class="sp-card" hidden></div>
      <div class="sp-end" hidden></div>
    </div>
    <script type="application/json" class="sp-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
  </section>`;

  // the trades that broke it: each one, real loss vs the same trade at the usual size
  const br = S.breakers;
  const brMax = Math.max(1, ...br.map((p) => -p.net));
  const tot = br.reduce((a, p) => a + p.cost, 0);
  const breakers = br.length ? `<section class="card sb"><div class="st-h"><div><span class="st-k">${br.length} trades did it</span><h2>The trades that broke it</h2></div>
      <div class="st-key"><span><i class="sbk re"></i>What it cost</span><span><i class="sbk fx"></i>Same trade at ${S.hasRisk ? rp(S.base) + '%' : 'your usual size'}</span></div></div>
    <div class="sb-row">${br.map((p, i) => `<article class="sb-c" style="--d:${i * 120}ms">
      <header><span>${esc(tm(p.o || p.day))}</span><b>${esc(String(p.side || '').toUpperCase().startsWith('S') ? 'SELL' : 'BUY')} ${p.lots ?? ''}</b></header>
      <div class="sb-bars"><div class="sb-b re"><i style="--w:${((-p.net / brMax) * 100).toFixed(1)}%"></i><b>${money(p.net).replace('.00', '')}</b></div>
        <div class="sb-b fx"><i style="--w:${((-p.steadyNet / brMax) * 100).toFixed(1)}%"></i><b>${money(p.steadyNet).replace('.00', '')}</b></div></div>
      <ul>${p.why.slice(0, 3).map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
      <footer>${money(-p.cost).replace('.00', '')} extra</footer></article>`).join('')}</div>
    <p class="sb-sum"><b>${money(-tot).replace('.00', '')}</b> of the account went on these ${br.length} trades, on top of what they would have cost at your usual size.</p></section>` : '';

  const fix = `<section class="card st-fix"><span class="st-k">Next time</span><p>${esc(S.fix.line)}</p>
    <div class="st-fix-row">${S.fix.katana ? `<span class="st-chip">${esc(S.fix.katana)}</span>` : ''}${S.fix.key && S.fix.key !== 'keep' ? `<a class="st-chip ln" href="${esc(planHref(S.fix.key))}">Add it to my plan ›</a>` : ''}<button type="button" class="st-chip ln" data-sp="fix">See it with this rule ▶</button></div></section>`;

  return `<link rel="stylesheet" href="/story.css"><div class="st-wrap">${stage}${breakers}<div class="st-two">${fix}${progress || ''}</div></div><script src="/story.js"></script>`;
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
