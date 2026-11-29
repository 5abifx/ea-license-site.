// HTML for Trader DNA: the Insights "Trader DNA" tab, the test page and the mentor's journey page.
const { esc } = require('./views');
const D = require('./dna');

const C = { scalp: 'var(--dn-scalp)', trend: 'var(--dn-trend)', counter: 'var(--dn-counter)', swing: 'var(--dn-swing)', bot: 'var(--dn-bot)', none: 'var(--dn-none)' };
const sName = (k) => (D.STYLES[k] ? D.STYLES[k].name : D.ACCOUNT_STYLES[k] || k);
const rx = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}R`;
const cls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const pill = (k, text) => `<span class="dn-pill" style="--c:${C[k] || 'var(--dn-none)'}">${esc(text || sName(k))}</span>`;
const when = (s) => { const d = new Date(String(s).replace(' ', 'T') + 'Z'); return isNaN(d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); };

function colourBars(colours) {
  return `<div class="dn-colours">${colours.map((c, k) => `<div class="dn-cb"><span>${esc(c.name)}</span>
    <div class="n"><i style="--w:${c.neg}%;--c:${D.COLOURS[k][1]}"></i></div><div class="p"><i style="--w:${c.pos}%;--c:${D.COLOURS[k][1]}"></i></div>
    <b>+${c.pos} / −${c.neg}</b></div>`).join('')}
    <div class="dn-cb-legend"><span>← Holds back</span><span>Pushes forward →</span></div></div>`;
}

// ---------- locked (free trial / not opened yet) ----------
function lockedHtml(reason) {
  return `<section class="card dn-lock">
    <div class="dn-lock-blur" aria-hidden="true"><b>The Rider</b><div class="dn-mix"><i style="width:47%;background:${C.scalp}"></i><i style="width:38%;background:${C.trend}"></i><i style="width:15%;background:${C.counter}"></i></div><b class="neg">6 revenge trades</b><div class="dn-mix"><i style="width:70%;background:#fff3"></i></div></div>
    <div class="dn-lock-msg"><span class="dn-eyebrow">Trader DNA</span><h2>Your trader identity is ready</h2>
      <p class="muted">${esc(reason)}</p>
      <a class="btn" href="/subscribe">See full membership</a></div>
  </section>`;
}

// ---------- the identity card ----------
function identityHtml(last, due, setCode) {
  if (!last) {
    return `<section class="card dn-start" id="identity">
      <div><span class="dn-eyebrow">Trader Awareness Test</span><h2 class="dn-h">Find out what kind of trader you really are</h2>
      <p class="muted">12 short questions about everyday life, not trading, so there are no right answers. About 4 minutes. Your result is private.</p></div>
      <a class="btn" href="/journal/dna/test">Start the test</a></section>`;
  }
  const S = D.STYLES[last.style];
  const conf = { high: ['High', 'pos', 'Your answers agree with each other.'], medium: ['Medium', '', 'One idea got two different answers. Your trades will settle it.'], low: ['Low', 'neg', 'Several answers clash. Retake the test when you have a calm moment.'] }[last.confidence] || ['-', '', ''];
  return `<section class="dn-id" id="identity">
    <div class="dn-id-main">
      <span class="dn-eyebrow">Your trader identity · ${esc(when(last.created_at))}</span>
      <h2 class="dn-name" data-dn-type>${esc(S.id)}</h2>
      <div class="dn-row">${pill(last.style)}<span class="muted small">${last.share}% of your answers</span></div>
      <p class="dn-line">${esc(S.line)}</p>
      <div class="dn-quad">
        <div><span>Your strength</span><p>${esc(S.strength)}</p></div>
        <div><span>Your blind spot</span><p>${esc(S.blind)}</p></div>
        <div><span>Trades that fit you</span><p>${esc(S.fit)}</p></div>
        <div><span>Watch out for</span><p>${esc(S.watch)}</p></div>
      </div>
    </div>
    <div class="dn-id-side">
      <div class="dn-sub"><span class="dn-k">Colour report</span>${colourBars(last.colours)}</div>
      <div class="dn-sub dn-conf"><span class="dn-k">Answer confidence</span><b class="${conf[1]}">${conf[0]}</b><p class="muted small">${conf[2]}</p></div>
      <div class="dn-sub dn-conf"><span class="dn-k">Next check-in</span>${due.due
        ? `<b>Due now</b><p class="muted small">New questions (set ${esc(setCode)}). See if you changed.</p><a class="btn small" href="/journal/dna/test">Take it</a>`
        : `<b>In ${due.days} days</b><p class="muted small">Every 3 months, with different questions.</p>`}</div>
    </div>
  </section>`;
}

function historyHtml(tests) {
  if (tests.length < 2) return '';
  return `<div class="dn-hist">${tests.slice(-4).map((t, i, a) => `<div${i === a.length - 1 ? ' class="on"' : ''}><span class="dn-k">${esc(when(t.created_at))} · set ${esc(t.set_code)}</span><b>${esc(D.STYLES[t.style].id)}</b><span class="muted small">${esc(D.STYLES[t.style].name)}</span></div>`).join('<i aria-hidden="true">→</i>')}</div>`;
}

// ---------- account style form ----------
function accountForm(sel, acc, back) {
  if (!sel) return `<section class="card dn-acct"><h2>How do you trade each account?</h2><p class="muted small">Pick an account above to tell us its style and your rules. Then its trades are checked against them.</p></section>`;
  const r = acc.rules || {};
  return `<section class="card dn-acct"><div class="row between"><h2>How do you trade this account?</h2><span class="muted small">Change it any time</span></div>
    <form method="post" action="/journal/dna/account">
      <input type="hidden" name="account" value="${esc(sel.account_number)}"><input type="hidden" name="back" value="${esc(back)}">
      <div class="dn-chips" role="radiogroup" aria-label="Style">${Object.entries(D.ACCOUNT_STYLES).map(([k, l]) => `<label class="dn-chip" style="--c:${C[k]}">
        <input type="radio" name="style" value="${k}"${(acc.style || '') === k ? ' checked' : ''}><b>${esc(l)}</b><small>${esc({ scalp: 'In and out, minutes', trend: 'With the move, hours', counter: 'Fade the extremes', swing: 'Hold for days', bot: 'A robot places the trades', none: 'Let my trades tell me' }[k])}</small></label>`).join('')}</div>
      <div class="dn-rules">
        <label>Risk per trade %<input name="risk" type="number" step="0.05" min="0" max="10" value="${r.risk || ''}" placeholder="0.5"></label>
        <label>Target R<input name="target" type="number" step="0.1" min="0" max="20" value="${r.target || ''}" placeholder="3"></label>
        <label>Session<select name="session"><option value="">Any</option>${[['asia', 'Asia'], ['london', 'London'], ['ny', 'New York']].map(([v, l]) => `<option value="${v}"${r.session === v ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Max trades a day<input name="maxday" type="number" min="0" max="200" value="${r.maxday || ''}" placeholder="3"></label>
      </div>
      <button class="small">Save</button>
    </form></section>`;
}

// ---------- the mirror ----------
function ring(pct) {
  const L = 2 * Math.PI * 50, v = Math.max(0, Math.min(100, pct || 0));
  return `<svg class="dn-ring" viewBox="0 0 120 120" role="img" aria-label="${v}% of trades match">
    <circle cx="60" cy="60" r="50" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="9"/>
    <circle class="dn-ring-v" cx="60" cy="60" r="50" fill="none" stroke="var(--accent)" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(L * v / 100).toFixed(1)} ${L.toFixed(1)}" style="--len:${L.toFixed(1)}" transform="rotate(-90 60 60)"/>
    <text x="60" y="62" text-anchor="middle" class="dn-ring-n" data-dn-count="${v}">${v}%</text><text x="60" y="80" text-anchor="middle" class="dn-ring-l">match</text></svg>`;
}

function mirrorHtml(M, { test, acc, money }) {
  if (!M || M.n < D.MIN) return `<section class="card"><h2>Your trades say</h2><p class="muted">Keep trading. We read your style after ${D.MIN} trades${M ? ` (you have ${M.n})` : ''}.</p></section>`;
  const declared = acc && acc.style && D.STYLES[acc.style] ? acc.style : null;
  const target = declared || (test ? test.style : null);
  const order = Object.entries(M.styles).sort((a, b) => b[1].n - a[1].n);
  const mine = target && M.styles[target];
  const other = order.find(([k]) => k !== target);
  const tiles = target ? `<div class="dn-tiles">
      <div class="dn-tile"><span class="dn-k">${esc(sName(target))} trades (your style)</span><b class="${cls(mine ? mine.R : 0)}">${mine ? rx(mine.R) : '0R'}</b><small>${mine ? `${mine.n} trades · ${mine.win}% win` : 'none in this period'}</small></div>
      ${other ? `<div class="dn-tile"><span class="dn-k">${esc(sName(other[0]))} trades${D.STYLES[other[0]] ? ' (not your style)' : ''}</span><b class="${cls(other[1].R)}">${rx(other[1].R)}</b><small>${other[1].n} trades · ${other[1].win}% win</small></div>` : ''}
      <div class="dn-tile"><span class="dn-k">If you only took your style</span><b class="${cls(mine ? mine.net : 0)}">${money(mine ? mine.net : 0)}</b><small>instead of ${money(Object.values(M.styles).reduce((s, x) => s + x.net, 0))}</small></div>
    </div>` : '';
  return `<section class="card dn-mirror">
    <div class="row between"><h2>The mirror</h2><span class="muted small">${M.n} trades${M.bots ? ` · ${M.bots} bot trades left out` : ''}</span></div>
    <div class="dn-m3">
      <div class="dn-sub"><span class="dn-k">Your test says</span>${test ? pill(test.style) : '<a class="small" href="/journal/dna/test">Take the test</a>'}
        <span class="dn-k" style="margin-top:10px">You said for this account</span>${acc && acc.style ? pill(acc.style, D.ACCOUNT_STYLES[acc.style]) : '<span class="muted small">Not set yet</span>'}</div>
      <div class="dn-ringwrap">${target ? ring(M.match) : '<span class="muted small">Take the test or set the account style to see the match</span>'}</div>
      <div class="dn-sub"><span class="dn-k">Your trades say</span>${pill(M.top, M.label)}
        <div class="dn-mix" aria-label="Style mix">${order.map(([k, v]) => `<i style="--w:${v.share}%;background:${C[k]}"></i>`).join('')}</div>
        <div class="dn-legend">${order.map(([k, v]) => `<span style="--c:${C[k]}">${esc(sName(k))} ${v.share}%</span>`).join('')}</div></div>
    </div>
    ${M.strip.length >= 5 ? `<div class="dn-sub"><div class="row between"><span class="dn-k">Style of each trading day · red edge = losing day</span><span class="muted small">${M.switches} style switches</span></div>
      <div class="dn-days" style="--n:${M.strip.length}">${M.strip.map((x, i) => `<i class="${x.net < 0 ? 'l' : ''}" style="--c:${C[x.style]};--i:${i}" title="${esc(x.d)} · ${esc(sName(x.style))}"></i>`).join('')}</div></div>` : ''}
    ${tiles}
  </section>`;
}

function rulesHtml(list) {
  if (!list.length) return '';
  return `<section class="card"><h2>Are you trading your own rules?</h2><div class="dn-meters">${list.map((m) => `<div class="dn-meter">
    <div class="row between"><span>${esc(m.name)} <small class="muted">· yours ${esc(m.want)}</small></span><b class="${m.pct >= 70 ? 'pos' : m.pct >= 45 ? '' : 'neg'}">${esc(m.got)}</b></div>
    <div class="dn-track"><i style="--w:${m.pct}%" class="${m.pct >= 70 ? 'ok' : m.pct >= 45 ? 'mid' : 'bad'}"></i></div>
    <small class="muted">${m.pct}% ${esc(m.note)}</small></div>`).join('')}</div></section>`;
}

function afterLossHtml(A, { canAsk, shareOff }) {
  if (!A) return '';
  const a = A.before, b = A.after;
  const f = (v, d = 0, u = '') => (v === null || v === undefined ? '-' : v.toFixed(d) + u);
  const row = (name, x, y, worse) => `<div><span>${name}</span><b>${x}</b><b class="${worse ? 'neg' : ''}">${y}</b></div>`;
  const risk = a.risk !== null && b.risk !== null;
  return `<section class="card dn-after"><div class="row between"><h2>Before vs after your first loss of the day</h2><span class="muted small">${a.n} trades before · ${b.n} after</span></div>
    <div class="dn-ba"><div class="h"><span></span><span>Before a loss</span><span>After a loss</span></div>
      ${risk ? row('Risk per trade', f(a.risk, 2, '%'), f(b.risk, 2, '%'), b.risk > a.risk * 1.3) : row('Size vs your normal', f(a.size, 1, '×'), f(b.size, 1, '×'), b.size > a.size * 1.3)}
      ${row('Time to next trade', a.gap === null ? '-' : Math.round(a.gap) + ' min', b.gap === null ? '-' : Math.round(b.gap) + ' min', a.gap !== null && b.gap !== null && b.gap < a.gap * 0.5)}
      ${row('Trades with a stop', a.stop + '%', b.stop + '%', b.stop < a.stop - 10)}
      ${row('Setup tagged', a.tagged + '%', b.tagged + '%', b.tagged < a.tagged - 15)}
      ${row('Win rate', a.win + '%', b.win + '%', b.win < a.win - 10)}
      <div><span>Result</span><b class="${cls(a.R)}">${rx(a.R)}</b><b class="${cls(b.R)}">${rx(b.R)}</b></div></div>
    <p class="dn-verdict">${A.changes ? '<b>Your trading changes after a loss.</b> ' + (b.R < a.R ? 'Most of the damage comes from trades taken after the first loss.' : 'Watch your size and speed after a loss.') : '<b>You stay the same trader after a loss.</b> That is rare. Keep it.'}</p>
    ${A.changes ? askBox('afterloss', 'Before vs after a loss', { canAsk, shareOff }) : ''}
  </section>`;
}

function askBox(code, name, { canAsk, shareOff }) {
  if (!canAsk) return '';
  if (shareOff) return `<p class="small muted dn-ask-off">Want to talk to your mentor about this? Switch on sharing in <a href="/journal/mentor">Mentor</a> first.</p>`;
  return `<details class="dn-ask"><summary class="btn small secondary">Talk to my mentor about this</summary>
    <form method="post" action="/journal/dna/ask"><input type="hidden" name="code" value="${esc(code)}">
      <textarea name="note" rows="2" maxlength="600" placeholder="Anything you want to add (optional)"></textarea>
      <button class="small">Send to my mentor</button><small class="muted">Sends this pattern and its trades to your mentor.</small></form></details>`;
}

function flagsHtml(flags, fix, { money, canAsk, shareOff, back }) {
  if (!flags.length) return `<section class="card"><h2>Behaviour</h2><p class="muted">No revenge trades, chasing, overtrading or early exits found against your own normal. Keep it this way.</p></section>`;
  return `<section class="card dn-flags"><div class="row between"><h2>Behaviour, read from your own normal</h2><span class="muted small">Tick what you want to work on</span></div>
    <div class="dn-flag-list">${flags.map((f) => {
      const on = fix.has(f.code);
      const trend = f.before ? (f.n < f.before ? `<span class="pos">was ${f.before} last month</span>` : f.n > f.before ? `<span class="neg">was ${f.before} last month</span>` : `same as last month`) : '';
      return `<article class="dn-flag${on ? ' on' : ''}">
        <form method="post" action="/journal/dna/fix" class="dn-fixbox"><input type="hidden" name="code" value="${esc(f.code)}"><input type="hidden" name="back" value="${esc(back)}">
          <button class="dn-tick" aria-pressed="${on}" title="${on ? 'Stop tracking' : 'Work on this'}"><i></i></button></form>
        <div class="dn-flag-b">
          <div class="row between"><b>${esc(f.name)}</b><span class="dn-n">${f.n} this month${trend ? ' · ' + trend : ''}</span></div>
          <p class="muted small">Last one: ${esc(f.line)}.${f.n ? ` Cost this month <b class="${cls(f.cost)}">${money(f.cost)}</b>.` : ''}</p>
          <p class="dn-fix"><b>Fix:</b> ${esc(f.fix)}</p>
          <div class="dn-proof">${f.proof.map((p) => `<span><a href="/journal/${p.ids[p.ids.length - 1]}">${esc(when(p.when))} · ${esc(p.symbol)} · <span class="${cls(p.net)}">${money(p.net)}</span></a>
            <form method="post" action="/journal/dna/planned" class="inline"><input type="hidden" name="id" value="${p.ids[p.ids.length - 1]}"><input type="hidden" name="back" value="${esc(back)}"><button class="dn-link" title="Leave this trade out of the behaviour checks">This was planned</button></form></span>`).join('')}</div>
          ${on ? askBox(f.code, f.name, { canAsk, shareOff }) : ''}
        </div></article>`;
    }).join('')}</div></section>`;
}

function howHtml() {
  return `<details class="card dn-how"><summary><h2>How we read your trades</h2></summary>
    <div class="dn-how-g"><ul>
      <li><b>Scalp:</b> held under 15 minutes.</li><li><b>Swing:</b> held 16 hours or more.</li>
      <li><b>Trend:</b> entry in the direction price moved in the 20 candles before it.</li>
      <li><b>Counter-trend:</b> entry against that move.</li>
      <li>Your own Setup tag (scalp, trend, reversal, swing) always wins over our guess.</li></ul>
    <ul>
      <li><b>Revenge:</b> back in within 15 min of a loss AND 1.5× your normal size. Same-size fast trades (scalping) are never flagged.</li>
      <li><b>Chasing:</b> size grows through 2+ losses in a row.</li>
      <li><b>Overtrading:</b> twice your usual trades a day, and the extra ones lose.</li>
      <li><b>Bot accounts:</b> many entries in the same second. They get left out, so a robot never blurs your stats.</li>
      <li>Everything is private. Your mentor only sees it if you share your journal.</li></ul></div></details>`;
}

// ---------- the test page ----------
function testHtml(code, retake) {
  const set = D.SETS[code];
  return `<section class="dn-test" data-dn-test>
    <div class="dn-test-head"><span class="dn-eyebrow">Trader Awareness Test${retake ? ' · check-in' : ''}</span>
      <div class="dn-prog"><i></i></div><span class="muted small" data-dn-count-q>${set.length} questions</span></div>
    <form method="post" action="/journal/dna/test"><input type="hidden" name="set" value="${esc(code)}">
      ${set.map((q, i) => `<fieldset class="dn-q" data-kind="${q.k}" data-i="${i}">
        <legend><span class="muted small">${i + 1} of ${set.length}${q.k === 'pair' ? ' · this or that' : ''}</span><b>${esc(q.t)}</b></legend>
        ${q.k === 'gut' ? '<div class="dn-gut"><i></i><span>Go with your first answer</span></div>' : ''}
        <div class="dn-ans${q.k === 'pair' ? ' pair' : ''}">${q.a.map((a, k) => `<label><input type="radio" name="q${i}" value="${a[1]}"><i>${'ABCD'[k]}</i><span>${esc(a[0])}</span></label>`).join('')}</div>
      </fieldset>`).join('')}
      <div class="dn-test-foot"><button type="button" class="secondary small" data-dn-back>Back</button><span class="muted small">There are no right answers.</span><button class="dn-submit">See my identity</button></div>
    </form></section><link rel="stylesheet" href="/dna.css"><script src="/dna.js" defer></script>`;
}

// ---------- the mentor's journey page ----------
function journeyHtml(list, { open, money }) {
  const counts = D.STAGES.map((_, k) => list.filter((s) => s.j.stage === k).length);
  const W = 1000, H = 300, pad = 34;
  const lines = list.filter((s) => s.j.line.length > 1);
  const maxDays = Math.max(30, ...lines.map((s) => (Date.parse(s.j.line[s.j.line.length - 1][0]) - Date.parse(s.j.line[0][0])) / 864e5));
  const ys = lines.flatMap((s) => s.j.line.map((p) => p[1]));
  const yMax = Math.max(5, ...ys), yMin = Math.min(-5, ...ys);
  const X = (d0, d) => pad + ((Date.parse(d) - Date.parse(d0)) / 864e5 / maxDays) * (W - pad * 2);
  const Y = (v) => pad / 2 + ((yMax - v) / (yMax - yMin)) * (H - pad * 1.5);
  const palette = ['#ff5a1f', '#26c6a0', '#9a7bff', '#4aa3ff', '#f5a524', '#e86bb0', '#c9c9cf', '#7fd1ff'];
  const ticks = []; [0, yMax, yMin, yMax / 2, yMin / 2].forEach((v) => { if (ticks.every((t) => Math.abs(Y(t) - Y(v)) > 22)) ticks.push(v); });
  const grid = ticks.map((v) => `<line x1="${pad}" x2="${W - pad}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="${v === 0 ? 'z' : ''}"/><text x="${pad - 6}" y="${(Y(v) + 4).toFixed(1)}" text-anchor="end">${v > 0 ? '+' : ''}${Math.round(v)}R</text>`).join('');
  const paths = lines.map((s, i) => {
    const d0 = s.j.line[0][0];
    const pts = s.j.line.map((p) => `${X(d0, p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`);
    const marks = s.j.reached.map((d, k) => (k && d ? (() => { const p = s.j.line.find((q) => q[0] >= d) || s.j.line[s.j.line.length - 1]; return `<g class="dn-st" style="--i:${i}"><circle cx="${X(d0, p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="4.5"/><title>${esc(s.name)}: ${D.STAGES[k]} on ${esc(d)}</title></g>`; })() : '')).join('');
    const last = pts[pts.length - 1].split(',');
    return `<g class="dn-line" data-who="${i}" style="--c:${palette[i % palette.length]};--i:${i}"><polyline points="${pts.join(' ')}" pathLength="1"/>${marks}<circle class="dn-head" cx="${last[0]}" cy="${last[1]}" r="5"/></g>`;
  }).join('');
  const chart = lines.length ? `<svg class="dn-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Each student's total R since their first trade">${grid}<text x="${W - pad}" y="${H - 4}" text-anchor="end">days since first trade → ${Math.round(maxDays)}</text>${paths}</svg>
    <div class="dn-legend dn-who">${lines.map((s, i) => `<button type="button" data-who="${i}" style="--c:${palette[i % palette.length]}">${esc(s.name)}</button>`).join('')}</div>` : '<p class="muted">No student trades yet.</p>';
  return `<div class="row between page-head"><h1>Student journey</h1><span class="head-btns"><a class="btn small secondary" href="/mentor">Review queue</a></span></div>
  <section class="dn-stages">${D.STAGES.map((n, k) => `<div class="dn-stage" style="--i:${k}"><span class="dn-k">${n}</span><b data-dn-count="${counts[k]}">${counts[k]}</b><small class="muted">${['losing over the last 30 trades', 'within ±2R over 30 trades', 'up over the last 60 trades', '3 green months in a row'][k]}</small><i class="dn-bar" style="--w:${list.length ? (counts[k] / list.length) * 100 : 0}%"></i></div>`).join('<span class="dn-arrow" aria-hidden="true">→</span>')}</section>
  <section class="card dn-chartcard"><div class="row between"><h2>Total R since their first trade</h2><span class="muted small">Dots = a new stage reached · tap a name to focus</span></div>${chart}</section>
  <section class="card"><h2>Students</h2>${list.length ? `<div class="table-wrap"><table class="dn-jt"><thead><tr><th>Student</th><th>Identity</th><th>Journey</th><th>Working on</th><th>Revenge / 30 days</th><th>Total</th><th>Now</th></tr></thead><tbody>
    ${list.map((s) => `<tr><td><a href="/mentor/${s.id}"><b>${esc(s.name)}</b></a>${s.student ? '' : ' <span class="tag">shares</span>'}</td>
      <td>${s.test ? `${esc(D.STYLES[s.test.style].id)}<br><small class="muted">${esc(D.STYLES[s.test.style].name)}</small>` : '<small class="muted">No test yet</small>'}</td>
      <td><div class="dn-jr">${D.STAGES.map((_, k) => `<i class="${s.j.reached[k] ? 'on' : ''}" title="${D.STAGES[k]}${s.j.reached[k] ? ' · ' + s.j.reached[k] : ''}"></i>`).join('')}</div><small class="muted">${s.j.reached.map((d, k) => (d ? `${['Start', 'BE', 'Prof', 'Cons'][k]} ${esc(when(d))}` : '')).filter(Boolean).join(' → ')}</small></td>
      <td>${s.fix.length ? s.fix.map((c) => esc(D.FLAGS[c] ? D.FLAGS[c].name : c)).join(', ') : '<small class="muted">-</small>'}</td>
      <td class="${s.j.revenge > s.j.revengeBefore ? 'neg' : s.j.revenge < s.j.revengeBefore ? 'pos' : ''}">${s.j.revenge}${s.j.revenge !== s.j.revengeBefore ? (s.j.revenge > s.j.revengeBefore ? ' ↑' : ' ↓') : ''}</td>
      <td class="${cls(s.j.R)}">${rx(s.j.R)}</td>
      <td><span class="tag dn-nw ${['bad', 'warn', 'ok', 'ok'][s.j.stage]}">${D.STAGES[s.j.stage]}</span></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">Students show here once they share their journal with you (Mentor › Share).</p>'}</section>
  <section class="card"><div class="row between"><h2>Who gets Trader DNA</h2><span class="tag ${open ? 'ok' : 'warn'}">${open ? 'All full members' : 'Students only'}</span></div>
    <p class="muted small">Students and admins always have it. Free trial members only see a locked card. ${open ? 'Full (paid) members have it too.' : 'Open it to all full (paid) members when the students test went well.'}</p>
    <form method="post" action="/mentor/journey/open"><input type="hidden" name="open" value="${open ? '0' : '1'}"><button class="small${open ? ' secondary' : ''}">${open ? 'Back to students only' : 'Open to all full members'}</button></form></section>
  <link rel="stylesheet" href="/dna.css"><script src="/dna.js" defer></script>`;
}

module.exports = { lockedHtml, identityHtml, historyHtml, accountForm, mirrorHtml, rulesHtml, afterLossHtml, flagsHtml, howHtml, testHtml, journeyHtml };
