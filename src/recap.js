// Monthly recap (/journal/recap): the trader's month as a short story, Wrapped style, with a celebration on green months.
// Slides: intro, the result, win rate, best trades, the month's days, what worked, what hurt, vs last month, next month's focus.
// Numbers come from the same helpers as Insights (prep, numbers, score, analyze), on the month's closed trades only.
// Page: public/recap.css + public/recap.js (story player, count-ups, confetti). Private text uses the journal's priv() spans.
const { esc } = require('./views');
const { analyze, prep, numbers, score, MIN_TRADES } = require('./insights');
const desk = require('./desk');

const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const monthName = (ym, opt = { month: 'long', year: 'numeric' }) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1)).toLocaleString('en-US', { ...opt, timeZone: 'UTC' });
const shiftMonth = (ym, d) => { const t = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + d, 1)); return t.toISOString().slice(0, 7); };
const dayLabel = (d) => new Date(d + 'T00:00:00Z').toLocaleString('en-US', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const rx = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}R`;
const strip = (h) => String(h || '').replace(/<[^>]+>/g, '');

// everything the slides show, for one month of trades (and the month before, to compare)
function build(rows, prevRows, { money, offset, bestBefore }) {
  const T = prep(rows);
  const N = numbers(T);
  const P = prevRows.length ? numbers(prep(prevRows)) : null;
  const rT = T.filter((t) => t.r !== null);
  const totalR = rT.length ? rT.reduce((s, t) => s + t.r, 0) : null;

  const days = {};
  T.forEach((t) => { const d = t.close_time.slice(0, 10); const x = (days[d] ||= { net: 0, n: 0 }); x.net += t.net; x.n++; });
  const dayList = Object.entries(days).map(([d, x]) => ({ d, ...x }));
  const bestDay = [...dayList].sort((a, b) => b.net - a.net)[0] || null;
  const worstDay = [...dayList].sort((a, b) => a.net - b.net)[0] || null;

  let run = 0, bestRun = 0, lrun = 0, worstRun = 0;
  T.forEach((t) => { if (t.net > 0) { run++; lrun = 0; } else if (t.net < 0) { lrun++; run = 0; } bestRun = Math.max(bestRun, run); worstRun = Math.max(worstRun, lrun); });

  const group = (key) => {
    const g = {};
    T.forEach((t) => { const k = key(t); (g[k] ||= { k, n: 0, net: 0, w: 0 }); g[k].n++; g[k].net += t.net; if (t.net > 0) g[k].w++; });
    return Object.values(g).sort((a, b) => b.net - a.net);
  };
  const syms = group((t) => t.symbol);
  const sess = group((t) => desk.sessionOf(t, offset));
  const wdays = group((t) => DOW[new Date(t.c).getUTCDay()]);

  const top = T.filter((t) => t.net > 0).sort((a, b) => b.net - a.net).slice(0, 3);
  const worst = T.filter((t) => t.net < 0).sort((a, b) => a.net - b.net)[0] || null;

  // Insights' own finds when the month has enough trades
  const A = T.length >= MIN_TRADES ? analyze(rows, { money, esc }) : null;
  const S = T.length >= MIN_TRADES ? score(N) : null;

  const good = [], bad = [];
  if (N.days) good.push(`<b>${N.greenDays} green day${N.greenDays === 1 ? '' : 's'}</b> out of ${N.days} you traded.`);
  if (syms[0] && syms[0].net > 0 && syms[0].n >= 2) good.push(`<b>${esc(syms[0].k)}</b> paid you most: <b>${money(syms[0].net)}</b> from ${syms[0].n} trades.`);
  if (sess[0] && sess[0].net > 0 && sess.length > 1) good.push(`Your best hours were the <b>${esc(sess[0].k)}</b> session: ${Math.round((sess[0].w / sess[0].n) * 100)}% wins.`);
  if (bestRun >= 3) good.push(`<b>${bestRun} winners in a row</b>, your best run this month.`);
  if (P && N.winRate > P.winRate + 0.02 && P.n) good.push(`Win rate up from ${Math.round(P.winRate * 100)}% to <b>${Math.round(N.winRate * 100)}%</b>.`);
  if (A) A.items.filter((i) => i.tone === 'good' && !['streak', 'besttime'].includes(i.kind)).slice(0, 2).forEach((i) => good.push(i.html));

  if (A) A.items.filter((i) => i.tone === 'bad').slice(0, 2).forEach((i) => bad.push(i.title ? esc(i.title) : i.html));
  if (worstDay && worstDay.net < 0) bad.push(`Worst day: <b>${dayLabel(worstDay.d)}</b>, ${money(worstDay.net)} over ${worstDay.n} trade${worstDay.n === 1 ? '' : 's'}.`);
  if (worstRun >= 3) bad.push(`<b>${worstRun} losses in a row</b> at one point.`);
  const worstSym = syms[syms.length - 1];
  if (worstSym && worstSym.net < 0 && syms.length > 1) bad.push(`<b>${esc(worstSym.k)}</b> cost you ${money(worstSym.net)} over ${worstSym.n} trades.`);
  if (P && N.winRate < P.winRate - 0.02 && P.n) bad.push(`Win rate down from ${Math.round(P.winRate * 100)}% to <b>${Math.round(N.winRate * 100)}%</b>.`);

  const focus = A && A.focus ? { rule: A.focus.rule, why: A.focus.fix }
    : S ? { rule: S.weakest.tip, why: `Your weakest part this month: ${S.weakest.name.toLowerCase()}.` }
      : { rule: 'Same size, same rules, every day.', why: `Log at least ${MIN_TRADES} trades next month to unlock your full leak finder.` };

  // equity line for the result slide (max 120 points)
  const step = Math.max(1, Math.ceil(N.equity.length / 120));
  const eq = [0, ...N.equity.filter((e, i) => i % step === 0 || i === N.equity.length - 1).map((e) => e.eq)];

  return {
    N, P, S, totalR, days, dayList, bestDay, worstDay, bestRun, worstRun, syms, sess, wdays, top, worst, eq,
    good: good.slice(0, 4), bad: bad.slice(0, 3), focus,
    bestEver: N.net > 0 && bestBefore !== null && N.net > bestBefore,
    firstGreen: N.net > 0 && bestBefore === null,
  };
}

// ---------- slides ----------
function slidesHtml(R, { ym, money, cur, who, acct, tradeHref }) {
  const { N, P } = R;
  const green = N.net > 0, red = N.net < 0;
  const mLong = monthName(ym, { month: 'long' }), year = ym.slice(0, 4);
  const i = (n) => ` style="--i:${n}"`;
  const count = (v, fmt, extra = '') => `<b class="mr-num ${extra}" data-count="${Math.round(v * 100) / 100}" data-fmt="${fmt}">${fmt === 'money' ? money(0) : '0'}</b>`;
  const pct = Math.round(N.winRate * 100);
  const slides = [];

  // 1 intro
  slides.push({ k: 'intro', html: `
    <div class="mr-bigm" aria-hidden="true">${esc(mLong.slice(0, 3).toUpperCase())}</div>
    <p class="mr-k mr-in"${i(0)}>Monthly recap · ${esc(year)}</p>
    <h2 class="mr-h mr-in"${i(1)}>${who}, here is<br>your <em>${esc(mLong)}</em>.</h2>
    <p class="mr-sub mr-in"${i(2)}>${N.n} trade${N.n === 1 ? '' : 's'} · ${N.days} trading day${N.days === 1 ? '' : 's'} · ${acct}</p>
    <p class="mr-hint mr-in"${i(4)}>Tap to start</p>` });

  // 2 the result
  const badge = R.bestEver ? '<span class="mr-badge gold">Best month ever</span>' : R.firstGreen ? '<span class="mr-badge gold">First green month</span>'
    : green ? '<span class="mr-badge teal">Green month</span>' : red ? '<span class="mr-badge red">Red month</span>' : '';
  const W = 600, H = 150, lo = Math.min(0, ...R.eq), hi = Math.max(0, ...R.eq), span = hi - lo || 1;
  const pts = R.eq.map((v, j) => `${(j / Math.max(1, R.eq.length - 1)) * W},${H - ((v - lo) / span) * (H - 10) - 5}`).join(' ');
  slides.push({ k: 'result', boom: green, html: `
    <p class="mr-k mr-in"${i(0)}>Your ${esc(mLong)} result</p>
    <div class="mr-in"${i(1)}>${badge}</div>
    <div class="mr-hero mr-in ${green ? 'pos' : red ? 'neg' : ''}"${i(2)}>${count(N.net, 'money')}</div>
    ${R.totalR !== null ? `<p class="mr-sub mr-in"${i(3)}>${count(R.totalR, 'r', R.totalR >= 0 ? 'pos' : 'neg')} over the month</p>` : ''}
    <svg class="mr-eq mr-in${green ? '' : ' red'}"${i(3)} viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polyline pathLength="1" points="${pts}"/></svg>
    <p class="mr-line mr-in"${i(5)}>${green ? (R.bestEver ? 'Your biggest month so far. Remember how it felt, and what you did.' : 'Money in the bank. Now make it repeatable.')
      : red ? 'Red months build traders. What you learn here is what pays next month.' : 'Flat month. Capital protected, lesson learned.'}</p>` });

  // 3 win rate
  const C = 2 * Math.PI * 70;
  slides.push({ k: 'win', html: `
    <p class="mr-k mr-in"${i(0)}>How often you were right</p>
    <div class="mr-ring mr-in"${i(1)}><svg viewBox="0 0 160 160" aria-hidden="true"><circle cx="80" cy="80" r="70" class="bg"/><circle cx="80" cy="80" r="70" class="fg" style="--c:${C.toFixed(1)};--to:${(C * (1 - N.winRate)).toFixed(1)}"/></svg>
      <div><b class="mr-num" data-count="${pct}" data-fmt="pct">0%</b><small>win rate</small></div></div>
    <div class="mr-tiles">
      <div class="mr-tile mr-in"${i(2)}><small>Wins</small><b class="pos">${N.wins}</b></div>
      <div class="mr-tile mr-in"${i(3)}><small>Losses</small><b class="neg">${N.losses}</b></div>
      <div class="mr-tile mr-in"${i(4)}><small>Profit factor</small><b>${N.pf === null ? '–' : Number.isFinite(N.pf) ? N.pf.toFixed(2) : '∞'}</b></div>
      <div class="mr-tile mr-in"${i(5)}><small>Avg win / loss</small><b>${N.ratio === null ? '–' : N.ratio.toFixed(2)}</b></div>
    </div>` });

  // 4 best trades
  if (R.top.length) {
    slides.push({ k: 'best', boom: true, html: `
      <p class="mr-k mr-in"${i(0)}>Your best trade${R.top.length > 1 ? 's' : ''}</p>
      <div class="mr-podium">${R.top.map((t, j) => `<a class="mr-trophy mr-in p${j + 1}"${i(1 + j)} href="${tradeHref(t)}">
        <span class="mr-place">${['1st', '2nd', '3rd'][j]}</span>
        <b class="mr-sym">${esc(t.symbol)} <em class="${t.side === 'BUY' ? 'pos' : 'neg'}">${t.side === 'BUY' ? 'Buy' : 'Sell'}</em></b>
        <b class="mr-amt pos">${money(t.net)}</b>
        <small>${t.r !== null ? rx(t.r) + ' · ' : ''}${dayLabel(t.close_time.slice(0, 10))}</small></a>`).join('')}</div>
      ${R.worst ? `<p class="mr-line mr-in"${i(5)}>Biggest loss: ${esc(R.worst.symbol)} ${money(R.worst.net)} on ${dayLabel(R.worst.close_time.slice(0, 10))}.</p>` : ''}` });
  }

  // 5 the month's days (calendar)
  const first = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1));
  const nDays = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
  const maxAbs = Math.max(1, ...R.dayList.map((d) => Math.abs(d.net)));
  const lead = (first.getUTCDay() + 6) % 7;
  const cells = [...Array(lead).fill('<i class="e"></i>'), ...Array.from({ length: nDays }, (_, j) => {
    const d = `${ym}-${String(j + 1).padStart(2, '0')}`, x = R.days[d];
    const a = x ? (0.35 + 0.65 * Math.abs(x.net) / maxAbs).toFixed(2) : 0;
    const best = R.bestDay && d === R.bestDay.d && R.bestDay.net > 0;
    return `<i class="${x ? (x.net > 0 ? 'g' : x.net < 0 ? 'r' : 'z') : ''}${best ? ' best' : ''}" style="--a:${a};--j:${j}" title="${x ? esc(dayLabel(d) + ' ' + strip(money(x.net))) : ''}"><span>${j + 1}</span></i>`;
  })].join('');
  slides.push({ k: 'days', html: `
    <p class="mr-k mr-in"${i(0)}>Your ${esc(mLong)}, day by day</p>
    <div class="mr-cal mr-in"${i(1)}>${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x) => `<u>${x}</u>`).join('')}${cells}</div>
    <div class="mr-tiles">
      <div class="mr-tile mr-in"${i(3)}><small>Green days</small><b class="pos">${N.greenDays}<span class="muted"> / ${N.days}</span></b></div>
      ${R.bestDay && R.bestDay.net > 0 ? `<div class="mr-tile mr-in"${i(4)}><small>Best day · ${esc(dayLabel(R.bestDay.d))}</small><b class="pos">${money(R.bestDay.net)}</b></div>` : ''}
      <div class="mr-tile mr-in"${i(5)}><small>Best run</small><b>${R.bestRun} win${R.bestRun === 1 ? '' : 's'}</b></div>
    </div>` });

  // 6 what worked / 7 what hurt
  const list = (l, cls) => l.map((h, j) => `<li class="mr-in ${cls}"${i(1 + j)}><span class="mr-dot" aria-hidden="true"></span><p>${h}</p></li>`).join('');
  if (R.good.length) slides.push({ k: 'good', html: `
    <p class="mr-k mr-in"${i(0)}>What worked</p><h3 class="mr-h3 mr-in"${i(0)}>Keep doing this.</h3>
    <ul class="mr-list">${list(R.good, 'g')}</ul>` });
  slides.push({ k: 'bad', html: `
    <p class="mr-k mr-in"${i(0)}>What hurt</p><h3 class="mr-h3 mr-in"${i(0)}>${R.bad.length ? 'Fix these first.' : 'Nothing stood out.'}</h3>
    ${R.bad.length ? `<ul class="mr-list">${list(R.bad, 'r')}</ul>` : `<p class="mr-line mr-in"${i(1)}>No big leaks this month. Clean trading.</p>`}` });

  // 8 vs last month
  if (P && P.n) {
    const row = (label, now, before, fmt, j, betterUp = true) => {
      const d = now - before, up = d > 0, same = Math.abs(d) < 1e-9;
      const good2 = same ? '' : (up === betterUp ? 'pos' : 'neg');
      return `<div class="mr-vs mr-in"${i(j)}><small>${label}</small><span class="was">${fmt(before)}</span><span class="arr ${good2}" aria-hidden="true">${same ? '→' : up ? '↗' : '↘'}</span><b class="${good2}">${fmt(now)}</b></div>`;
    };
    const m0 = (v) => money(v), p0 = (v) => `${Math.round(v * 100)}%`, n0 = (v) => String(v), f2 = (v) => (v === null ? '–' : Number.isFinite(v) ? v.toFixed(2) : '∞');
    slides.push({ k: 'vs', html: `
      <p class="mr-k mr-in"${i(0)}>${esc(mLong)} vs ${esc(monthName(shiftMonth(ym, -1), { month: 'long' }))}</p>
      <div class="mr-vslist">
        ${row('Result', N.net, P.net, m0, 1)}
        ${row('Win rate', N.winRate, P.winRate, p0, 2)}
        ${row('Trades', N.n, P.n, n0, 3, N.net >= P.net)}
        ${row('Green days', N.greenDays, P.greenDays, n0, 4)}
        ${N.pf !== null && P.pf !== null ? row('Profit factor', Number.isFinite(N.pf) ? N.pf : 99, Number.isFinite(P.pf) ? P.pf : 99, f2, 5) : ''}
      </div>` });
  }

  // 9 focus + end
  slides.push({ k: 'end', boom: green, html: `
    <p class="mr-k mr-in"${i(0)}>Your focus for ${esc(monthName(shiftMonth(ym, 1), { month: 'long' }))}</p>
    ${R.S ? `<div class="mr-score mr-in"${i(1)}><b class="mr-num" data-count="${R.S.total}" data-fmt="int">0</b><small>Edge score<br>${esc(R.S.label)}</small></div>` : ''}
    <h3 class="mr-h3 mr-in"${i(2)}>${esc(R.focus.rule)}</h3>
    <p class="mr-line mr-in"${i(3)}>${esc(strip(R.focus.why))}</p>
    <div class="mr-btns mr-in"${i(4)}><button type="button" class="small secondary" data-mr-replay>↻ Watch again</button><a class="btn small" href="/journal/insights" data-mr-ins>Open Insights</a></div>
    <p class="mr-brand mr-in"${i(5)}><img src="/logo.png" alt="" width="26" height="16"> 5ABI.FX</p>` });

  return slides;
}

module.exports = function registerRecap(app, { db, page, requireUser, requireJournal, scope, money, priv }) {
  // months with closed trades, newest first
  const monthsOf = (where, args) => db.prepare(`SELECT substr(close_time, 1, 7) AS ym, COUNT(*) AS n, SUM(net) AS net FROM journal_trades
    WHERE ${where} AND close_time IS NOT NULL AND close_time != '' GROUP BY ym ORDER BY ym DESC`).all(...args).filter((m) => /^\d{4}-\d\d$/.test(m.ym));
  const COLS = `id, account_number, symbol, side, lots, entry, exit, sl, tp, open_time, close_time, net, r, risk_pct,
    balance_after, mfe, mae, setup, emotion, mistakes`;
  const thisMonth = () => new Date().toISOString().slice(0, 7);

  app.get('/journal/recap', requireUser, requireJournal, (req, res) => {
    const u = req.user;
    const sc = scope(req);
    const { liveAccts, sel, where, args } = sc;
    const cur = (sel ? sel.cur : liveAccts[0]?.cur) || '';
    const m = (v) => money(v, cur);
    const months = monthsOf(where, args);
    const qs = (o) => '?' + new URLSearchParams(Object.entries({ account: sel ? sel.account_number : '', ...o }).filter(([, v]) => v)).toString();
    const head = (picker) => `<div class="row between page-head"><h1>Monthly recap</h1>
      <span class="head-btns">${picker}<button type="button" class="small secondary priv-toggle" aria-pressed="false" title="Hides account numbers and your name, so you can screen-record the recap">Hide private info</button></span></div>`;
    if (!months.length) {
      return page(req, res, 'Monthly recap', `${head('')}<section class="card"><p class="muted">No closed trades yet. Your first recap appears after your first month of trading.</p></section>`);
    }
    // default: the last finished month with trades; the running month only when it is the only one
    const q = String(req.query.month || '');
    const done = months.find((x) => x.ym < thisMonth());
    const ym = months.some((x) => x.ym === q) ? q : (done || months[0]).ym;
    const prev = shiftMonth(ym, -1), next = shiftMonth(ym, 1);
    const rows = db.prepare(`SELECT ${COLS} FROM journal_trades WHERE ${where} AND close_time >= ? AND close_time < ? ORDER BY close_time`).all(...args, ym + '-01', next + '-01');
    const prevRows = db.prepare(`SELECT ${COLS} FROM journal_trades WHERE ${where} AND close_time >= ? AND close_time < ? ORDER BY close_time`).all(...args, prev + '-01', ym + '-01');
    const before = months.filter((x) => x.ym < ym);
    const bestBefore = before.length ? Math.max(...before.map((x) => x.net || 0)) : null;
    const R = build(rows, prevRows, { money: m, offset: u.ny_offset ?? desk.NY_DEFAULT, bestBefore });

    const first = String(u.name || '').trim().split(/\s+/)[0];
    const who = first ? priv(esc(first), 'Trader') : 'Trader';
    const acct = sel ? priv(`${esc(sel.broker || 'Account')} · ${esc(sel.account_number)}`, `Account ••${esc(String(sel.account_number).slice(-2))}`)
      : liveAccts.length > 1 ? `${liveAccts.length} accounts` : liveAccts[0] ? priv(esc(liveAccts[0].account_number), `Account ••${esc(String(liveAccts[0].account_number).slice(-2))}`) : '';
    const slides = slidesHtml(R, { ym, money: m, cur, who, acct, tradeHref: (t) => `/journal/${t.id}?back=${encodeURIComponent('/journal/recap' + qs({ month: ym }))}` });
    const running = ym >= thisMonth();

    const monthPick = `<form method="get" action="/journal/recap" class="mr-pick">${sel ? `<input type="hidden" name="account" value="${esc(sel.account_number)}">` : ''}
      <label class="sr-only" for="rcm">Month</label><select id="rcm" name="month" onchange="this.form.submit()">${months.map((x) => `<option value="${x.ym}"${x.ym === ym ? ' selected' : ''}>${esc(monthName(x.ym))}${x.ym >= thisMonth() ? ' (so far)' : ''}</option>`).join('')}</select>
      <noscript><button class="small">Show</button></noscript></form>`;
    const acctPick = liveAccts.length > 1 ? `<form method="get" action="/journal/recap" class="mr-pick"><input type="hidden" name="month" value="${ym}">
      <label class="sr-only" for="rca">Account</label><select id="rca" name="account" onchange="this.form.submit()"><option value="">All accounts</option>${liveAccts.map((a) => `<option value="${esc(a.account_number)}"${sel === a ? ' selected' : ''}>Account ••${esc(String(a.account_number).slice(-2))}</option>`).join('')}</select></form>` : '';

    page(req, res, 'Monthly recap', `
    <link rel="stylesheet" href="/recap.css">
    ${head(acctPick + monthPick)}
    ${running ? `<p class="small muted mr-note">${esc(monthName(ym, { month: 'long' }))} is still running: this recap fills in as you trade.</p>` : ''}
    <section class="mr" data-mr data-no-ig data-cur="${esc(cur || 'USD')}" aria-roledescription="story" aria-label="${esc(monthName(ym))} recap">
      <canvas class="mr-fx" aria-hidden="true"></canvas>
      <div class="mr-bars" aria-hidden="true">${slides.map(() => '<i><b></b></i>').join('')}</div>
      <button type="button" class="mr-pause" data-mr-pause aria-label="Pause"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg></button>
      ${slides.map((s, j) => `<div class="mr-s mr-s-${s.k}" data-k="${s.k}"${s.boom ? ' data-boom' : ''} role="group" aria-label="${j + 1} of ${slides.length}"${j ? ' aria-hidden="true"' : ''}><div class="mr-c">${s.html}</div></div>`).join('')}
      <button type="button" class="mr-nav prev" data-mr-prev aria-label="Previous"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
      <button type="button" class="mr-nav next" data-mr-next aria-label="Next"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>
    </section>
    <script src="/recap.js"></script>`);
  });

  // small banner for the Journal and Desk pages in the first days of a month: "Your November recap is ready"
  return {
    banner(u, where, args) {
      const now = new Date();
      if (now.getUTCDate() > 10) return '';
      const last = shiftMonth(thisMonth(), -1);
      const r = db.prepare(`SELECT COUNT(*) AS n, SUM(net) AS net FROM journal_trades WHERE ${where} AND close_time >= ? AND close_time < ?`).get(...args, last + '-01', thisMonth() + '-01');
      if (!r || !r.n) return '';
      return `<link rel="stylesheet" href="/recap.css"><a class="mr-ready" href="/journal/recap?month=${last}" data-mr-ready="${last}" hidden>
        <span class="mr-ready-ic" aria-hidden="true">✦</span><span><b>Your ${esc(monthName(last, { month: 'long' }))} recap is ready</b><small>${r.n} trades, best moments and what to fix. 1 minute.</small></span><em>Watch ›</em></a>
        <script>(function(){var a=document.querySelector('[data-mr-ready]');try{if(localStorage.getItem('rcSeen')===a.dataset.rcReady)return;}catch(e){}a.hidden=false;})();</script>`;
    },
  };
};
module.exports.build = build;
