// Planner (/journal/day): one home for every plan a member writes, so nothing turns into a long list.
//   Calendar  - month grid (Mon-Fri + a week-plan column). Each day lists its plans like calendar events, one row each:
//               "LDN Sell 2,648". A thin bar on the row says what happened: kept (teal), broken (amber),
//               traded with no plan (red), planned but not traded (grey). Session lanes on top (Asia / London / New York / Late).
//   Sessions  - /journal/day?s=london: what that session cost in the last 30 days, which habits it came from, what the
//               member's Trader DNA says about it, one rule to keep there, and the same calendar for that session only.
//               Insights links here (?s=asia|london|ny|late, &habit=late|moved_stop|closed_early|off_plan|overtrade|revenge|size_up).
//   New plan  - /journal/day/new: This week / A session / Today (the Day plan, src/dayplan.js) / One trade (/journal/plan).
//   Look back - /journal/day/p/:id (week or session plan), /journal/day/t/:id (a trade plan that was never traded):
//               the thesis, the levels and "Did price do what you said?" so a plan can be judged even if it was not taken.
// The Day plan pages keep their ?tab= URLs; /journal/plan is the trade plan, now in the same one-question style.
const { esc } = require('./views');
const TP = require('./tradeplans');
const DP = require('./dayplan');
const D = require('./dna');

const NY_DEFAULT = 7;
// broker hours, the same split Insights uses (src/insights.js SESSIONS)
const SES = [
  { k: 'asia', n: 'Asia', ab: 'AS', from: 0, to: 7 }, { k: 'london', n: 'London', ab: 'LDN', from: 8, to: 12 },
  { k: 'ny', n: 'New York', ab: 'NY', from: 13, to: 16 }, { k: 'late', n: 'Late', ab: 'LATE', from: 17, to: 23 },
];
const SK = Object.fromEntries(SES.map((s) => [s.k, s]));
const HABITS = {
  off_plan: 'Trades with no plan', late: 'Entered late', moved_stop: 'Moved the stop', closed_early: 'Closed winners early',
  revenge: 'Back in fast after a loss', size_up: 'Bigger lot after a loss', overtrade: 'Too many trades',
};
const RULES = [['noplan', 'No trade without a plan'], ['wait15', 'Wait 15 min after the open'], ['max1', 'Max 1 trade']];
const BIAS = [['Buyers', 'Expect higher prices'], ['Sellers', 'Expect lower prices'], ['Both ways', 'A range, trade both edges'], ['Not sure', 'Wait for the market to show it']];
const MAXT = ['0', '1', '2', '3'];
const MARKET = [['yes', 'Yes'], ['partly', 'Partly'], ['no', 'No']];
const WHY = [['away', 'Not at the screen'], ['trust', 'Did not trust it'], ['never', 'Price never came'], ['plan', 'By plan']];
const KEPT = [['yes', 'Yes'], ['no', 'No']];
const ST_TEXT = { k: 'Kept', h: 'Broke plan', g: 'Not traded', x: 'No plan', w: 'Waiting' };

const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n);
const num = (v) => { const n = Number(String(v ?? '').replace(',', '.').trim()); return String(v ?? '').trim() !== '' && Number.isFinite(n) && n > 0 ? n : null; };
const parse = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } };
const pick = (v, list) => (list.some((x) => (Array.isArray(x) ? x[0] : x) === v) ? v : '');
const fmt = (v) => (v == null ? '' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 5 }));
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const monday = (d) => addDays(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7));
const dayName = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortDay = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthName = (m) => new Date(m + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const usd = (v) => `${v < 0 ? '−' : '+'}$${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
const rr = (v) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}R`;
const hourOf = (s) => Number(String(s || '').slice(11, 13));
const minOf = (s) => Number(String(s || '').slice(14, 16));
const sesOf = (s) => SES.find((x) => hourOf(s) >= x.from && hourOf(s) <= x.to) || SES[0];
const legSide = (p) => (p && p.e != null && p.s != null ? (p.s > p.e ? 'Sell' : p.s < p.e ? 'Buy' : '') : '');
const legShort = (p) => (legSide(p) ? `${legSide(p)} ${fmt(p.e)}` : clean(p && p.idea, 40));
const legRR = (p) => (p && p.e != null && p.s != null && p.t != null && p.e !== p.s ? Math.round(Math.abs(p.t - p.e) / Math.abs(p.e - p.s) * 10) / 10 : null);

const I = {
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg>',
  dn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7l10 10M17 9v8H9"/></svg>',
};

module.exports = (app, { db, page, flash, requireUser }) => {
  db.exec(`CREATE TABLE IF NOT EXISTS period_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,                                   -- week | session
      day TEXT NOT NULL,                                    -- broker day; a week plan uses that week's Monday
      session TEXT NOT NULL DEFAULT '',                     -- asia | london | ny | late (session plans)
      symbol TEXT NOT NULL DEFAULT '', bias TEXT NOT NULL DEFAULT '', thesis TEXT NOT NULL DEFAULT '',
      plan TEXT NOT NULL DEFAULT '{}',                      -- {idea, e, s, t}
      levels TEXT NOT NULL DEFAULT '', change TEXT NOT NULL DEFAULT '', max TEXT NOT NULL DEFAULT '',
      review TEXT NOT NULL DEFAULT '{}', saved_at TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_id, kind, day, session))`);
  db.exec(`CREATE TABLE IF NOT EXISTS planner_rules (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, session TEXT NOT NULL, rule TEXT NOT NULL,
      set_at TEXT NOT NULL, PRIMARY KEY (user_id, session))`);
  try { db.exec("ALTER TABLE trade_plans ADD COLUMN review TEXT NOT NULL DEFAULT '{}'"); } catch (e) { /* already there */ }

  const journalOnly = (req, res, next) => (req.hasJournal ? next() : res.redirect('/journal'));
  const nowB = (u) => TP.brokerNow(u.ny_offset ?? NY_DEFAULT);
  const today = (u) => nowB(u).slice(0, 10);
  const student = (u) => !!(u && (u.student || u.mentor_plan || u.is_admin));

  // ---------- everything planned and traded between two broker days ----------
  function load(u, from, to) {
    TP.match(db, u);
    const trades = db.prepare(`SELECT id, account_number, symbol, side, entry, exit, sl, tp, lots, net, r, profit, currency, risk_pct, risk_money, open_time, close_time
        FROM journal_trades WHERE user_id = ? AND substr(open_time, 1, 10) BETWEEN ? AND ? ORDER BY open_time`).all(u.id, from, to);
    const tps = db.prepare(`SELECT p.*, t.entry AS t_entry, t.exit AS t_exit, t.sl AS t_sl, t.tp AS t_tp, t.risk_pct AS t_risk, t.risk_money AS t_riskm, t.profit AS t_profit, t.net AS t_net, t.lots AS t_lots
        FROM trade_plans p LEFT JOIN journal_trades t ON t.id = p.trade_id WHERE p.user_id = ? AND substr(p.plan_time, 1, 10) BETWEEN ? AND ? ORDER BY p.plan_time`).all(u.id, from, to);
    const dps = db.prepare("SELECT id, day, symbol, a, b, rules, review, saved_at FROM day_plans WHERE user_id = ? AND saved_at IS NOT NULL AND day BETWEEN ? AND ?").all(u.id, from, to)
      .map((x) => ({ ...x, a: parse(x.a, {}), b: parse(x.b, {}), rules: parse(x.rules, {}), review: parse(x.review, {}) }));
    const pps = db.prepare("SELECT * FROM period_plans WHERE user_id = ? AND saved_at IS NOT NULL AND day BETWEEN ? AND ?").all(u.id, addDays(from, -6), to)
      .map((x) => ({ ...x, plan: parse(x.plan, {}), review: parse(x.review, {}) }));
    const byId = new Map(trades.map((t) => [t.id, t]));
    const covered = new Map();   // trade id -> what planned it
    const items = [];            // calendar events
    const cmp = new Map();       // trade id -> compare() of its trade plan
    // trade plans
    tps.forEach((p) => {
      const s = sesOf(p.plan_time); let st = p.status === 'open' ? 'w' : 'g', net = null, href = `/journal/day/t/${p.id}`;
      if (p.status === 'matched' && p.trade_id) {
        const c = TP.compare(p, { entry: p.t_entry, exit: p.t_exit, sl: p.t_sl, tp: p.t_tp, risk_pct: p.t_risk, risk_money: p.t_riskm, profit: p.t_profit, net: p.t_net });
        st = c.followed === c.total ? 'k' : 'h'; net = p.t_net; href = `/journal/${p.trade_id}`;
        covered.set(p.trade_id, 'trade'); cmp.set(p.trade_id, c);
      }
      items.push({ day: p.plan_time.slice(0, 10), ses: s.k, ab: s.ab, kind: 'trade', text: `${p.side === 'SELL' ? 'Sell' : 'Buy'} ${fmt(p.entry)}`, st, net, href, title: `Trade plan · ${esc(p.symbol)}` });
    });
    // day plans (Plan A / Plan B)
    const dayTag = new Map();
    dps.forEach((p) => {
      const L = trades.filter((t) => t.open_time.slice(0, 10) === p.day).map((t) => ({ ...t, tag: DP.tagTrade(t, p) }));
      L.forEach((t) => { if (t.tag.k) { if (!covered.has(t.id)) covered.set(t.id, 'day'); dayTag.set(t.id, t.tag); } });
      const sc = DP.score(p, L);
      let st;
      if (sc) st = sc.v === 'good' || sc.v === 'fix' ? 'k' : 'h';
      else { const mine = L.filter((t) => !t.tag.other); st = !mine.length ? 'g' : mine.some((t) => !t.tag.k) ? 'h' : 'k'; }
      items.push({ day: p.day, ses: 'day', ab: 'DAY', kind: 'day', text: legShort(p.a) || 'Day plan', st, href: `/journal/day?tab=post&d=${p.day}`, title: 'Day plan' });
    });
    // session plans
    pps.filter((p) => p.kind === 'session').forEach((p) => {
      const s = SK[p.session] || SES[0];
      const L = trades.filter((t) => t.open_time.slice(0, 10) === p.day && sesOf(t.open_time).k === s.k && (!p.symbol || TP.sameSym(t.symbol, p.symbol)));
      const hasLv = legSide(p.plan);
      const tagged = L.map((t) => ({ t, k: hasLv ? DP.tagTrade(t, { symbol: p.symbol, a: p.plan, b: {} }).k : 'A' }));
      tagged.forEach(({ t, k }) => { if (k && !covered.has(t.id)) covered.set(t.id, 'session'); });
      const off = tagged.filter((x) => !x.k).length, over = p.max !== '' && L.length > Number(p.max);
      const st = !L.length ? 'g' : (p.review.kept === 'no' || off || over) ? 'h' : 'k';
      items.push({ day: p.day, ses: s.k, ab: s.ab, kind: 'session', text: legShort(p.plan) || clean(p.thesis, 40) || `${s.n} plan`, st, href: `/journal/day/p/${p.id}`, title: `${s.n} plan` });
    });
    // trades nobody planned: one row per day and session
    const loose = {};
    trades.forEach((t) => { if (!covered.has(t.id)) { const k = t.open_time.slice(0, 10) + '|' + sesOf(t.open_time).k; (loose[k] ||= []).push(t); } });
    Object.entries(loose).forEach(([k, L]) => {
      const [d, sk] = k.split('|'); const s = SK[sk];
      items.push({ day: d, ses: sk, ab: s.ab, kind: 'loose', text: L.length > 1 ? `No plan · ${L.length}` : 'No plan', st: 'x', net: L.reduce((a, t) => a + (t.net || 0), 0), href: L.length === 1 ? `/journal/${L[0].id}` : `/journal/day?d=${d}`, title: `${L.length} trade${L.length > 1 ? 's' : ''} with no plan` });
    });
    const order = ['day', ...SES.map((s) => s.k)];
    items.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : order.indexOf(a.ses) - order.indexOf(b.ses)));
    return { trades, byId, tps, dps, pps, items, covered, cmp, dayTag, weeks: pps.filter((p) => p.kind === 'week') };
  }

  // ---------- small markup ----------
  const ev = (it) => `<a class="pl-ev ${it.st}" href="${it.href}" title="${esc(it.title)}: ${ST_TEXT[it.st]}"><span><b>${it.ab}</b>${esc(it.text)}</span></a>`;
  const dayTotal = (L) => {
    if (!L.length) return '';
    const withR = L.filter((t) => t.r != null);
    if (withR.length === L.length) { const v = L.reduce((a, t) => a + t.r, 0); return `<span class="pl-v ${v >= 0 ? 'p' : 'n'}">${rr(v)}</span>`; }
    const v = L.reduce((a, t) => a + (t.net || 0), 0); return `<span class="pl-v ${v >= 0 ? 'p' : 'n'}">${usd(v)}</span>`;
  };
  // Mon-Fri month grid with a week column; filter keeps one session only (session page)
  function grid(u, month, data, { sel, ses, base }) {
    const first = month + '-01', t = today(u);
    const dim = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
    const items = ses ? data.items.filter((x) => x.ses === ses) : data.items;
    const trades = ses ? data.trades.filter((x) => sesOf(x.open_time).k === ses) : data.trades;
    let h = '', col = (new Date(first + 'T12:00:00Z').getUTCDay() + 6) % 7, wk = [];
    const lead = Math.min(col, 5);
    h += '<i class="pl-cell pad"></i>'.repeat(lead);
    const weekCell = (mon) => {
      const days = [0, 1, 2, 3, 4].map((i) => addDays(mon, i));
      const L = trades.filter((x) => days.includes(x.open_time.slice(0, 10)));
      const wp = !ses && data.weeks.find((w) => w.day === mon);
      const v = L.length ? dayTotal(L) : '<span class="pl-v">–</span>';
      if (ses) return `<div class="pl-wk"><small>Week of ${esc(shortDay(mon).replace(/^\w+, /, ''))}</small>${v}${L.length ? `<em>${L.filter((x) => !data.covered.has(x.id)).length} with no plan</em>` : ''}</div>`;
      return wp ? `<a class="pl-wk has" href="/journal/day/p/${wp.id}"><small>Week plan</small>${v}<em>${esc(clean(wp.thesis, 70) || legShort(wp.plan) || wp.bias)}</em></a>`
        : `<a class="pl-wk" href="/journal/day/new?k=week&d=${mon}"><small>Week</small>${v}${mon >= monday(t) ? '<em class="add">+ Week plan</em>' : ''}</a>`;
    };
    for (let d = 1; d <= dim; d++) {
      const ds = `${month}-${String(d).padStart(2, '0')}`, wd = (new Date(ds + 'T12:00:00Z').getUTCDay() + 6) % 7;
      if (wd > 4) continue;
      const its = items.filter((x) => x.day === ds), L = trades.filter((x) => x.open_time.slice(0, 10) === ds);
      const more = its.length > 3 ? its.length - 3 : 0;
      h += `<div class="pl-cell${ds === sel ? ' sel' : ''}${ds > t ? ' fut' : ''}${ds === t ? ' now' : ''}"><a class="pl-dhit" href="${base}d=${ds}" aria-label="${esc(dayName(ds))}"></a>
        <span class="pl-top"><span class="pl-d">${d}</span>${dayTotal(L)}</span>
        <span class="pl-evs">${its.slice(0, more ? 2 : 3).map(ev).join('')}${more ? `<a class="pl-more" href="${base}d=${ds}">+${more + 1} more</a>` : ''}</span></div>`;
      if (wd === 4) h += weekCell(addDays(ds, -4));
    }
    const lastWd = (new Date(`${month}-${String(dim).padStart(2, '0')}T12:00:00Z`).getUTCDay() + 6) % 7;
    if (lastWd < 4) { h += '<i class="pl-cell pad"></i>'.repeat(4 - lastWd); h += weekCell(monday(`${month}-${String(dim).padStart(2, '0')}`)); }
    return `<div class="pl-cal"><div class="pl-dow"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>${ses ? 'Week' : 'Week plan'}</span></div><div class="pl-grid">${h}</div></div>`;
  }
  const key = (ses) => `<div class="pl-key"><span><i class="k"></i>Plan kept</span><span><i class="h"></i>Plan broken</span><span><i class="x"></i>Traded with no plan</span><span><i class="g"></i>Planned, not traded</span>${ses ? '' : '<span class="pl-ab">AS Asia · LDN London · NY New York · DAY Day plan</span>'}</div>`;
  function top(u, { month, tab, base }) {
    const prev = addDays(month + '-01', -1).slice(0, 7), next = addDays(month + '-28', 6).slice(0, 7);
    return `<div class="dp-top">
      <div class="dp-days"><a class="dp-arrow" href="${base}m=${prev}" aria-label="Month before">‹</a><span>${esc(monthName(month))}</span>${next <= today(u).slice(0, 7) ? `<a class="dp-arrow" href="${base}m=${next}" aria-label="Next month">›</a>` : ''}</div>
      <nav class="dp-seg" aria-label="Planner"><a href="/journal/day"${tab === 'cal' ? ' class="on" aria-current="page"' : ''}>Calendar</a><a href="/journal/day?s=london"${tab === 'ses' ? ' class="on" aria-current="page"' : ''}>Sessions</a><a href="/journal/day/new"${tab === 'new' ? ' class="on" aria-current="page"' : ''}>New plan</a><a href="/journal/day?tab=history">History</a></nav>
    </div>`;
  }
  const shell = (req, res, title, body) => page(req, res, title, `<link rel="stylesheet" href="/dayplan.css"><link rel="stylesheet" href="/planner.css"><div class="dp pl">${body}</div><script src="/planner.js" defer></script>`);

  // ---------- Calendar home ----------
  app.get('/journal/day', requireUser, journalOnly, (req, res, next) => {
    if (req.query.tab) return next();                              // the Day plan pages (src/dayplan.js)
    const u = req.user, t = today(u);
    if (req.query.s || req.query.habit) return sessionPage(req, res);
    const sel = isDay(req.query.d) && req.query.d <= t ? req.query.d : t;
    const month = /^\d{4}-\d{2}$/.test(req.query.m || '') && req.query.m <= t.slice(0, 7) ? req.query.m : sel.slice(0, 7);
    const data = load(u, month + '-01', month + '-31');
    const plans = data.items.filter((x) => x.kind !== 'loose').length + data.weeks.length;
    // session lanes for the month
    const lanes = SES.map((s) => {
      const L = data.trades.filter((x) => sesOf(x.open_time).k === s.k);
      return { s, L, net: L.reduce((a, x) => a + (x.net || 0), 0), n: data.items.filter((x) => x.ses === s.k && x.kind !== 'loose').length };
    }).filter((x) => x.s.k !== 'late' || x.L.length || x.n);
    const weak = lanes.filter((x) => x.L.length >= 3 && x.net < 0).sort((a, b) => a.net - b.net)[0];
    const total = data.trades.reduce((a, x) => a + (x.net || 0), 0);
    // the selected day
    const its = data.items.filter((x) => x.day === sel), L = data.trades.filter((x) => x.open_time.slice(0, 10) === sel);
    const dp = data.dps.find((x) => x.day === sel);
    const badge = (st) => `<span class="pl-badge ${st}">${ST_TEXT[st]}</span>`;
    const side = `<aside class="dp-panel pl-side">
      <div class="dp-eyebrow">${sel === t ? 'Today · ' : ''}${esc(dayName(sel))}</div>
      <h3 class="dp-h3">${dp ? `Day plan: ${esc(legShort(dp.a) || 'written')}` : its.length ? `${its.length} plan${its.length > 1 ? 's' : ''} and trades` : 'Nothing planned yet'}</h3>
      ${its.length ? `<div class="pl-rows">${its.map((x) => `<a class="pl-row ${x.st}" href="${x.href}"><div><b>${esc(x.title)}</b><small>${x.ab !== 'DAY' ? x.ab + ' · ' : ''}${esc(x.text)}</small></div>${x.net != null ? `<span class="${x.net >= 0 ? 'pos' : 'neg'}">${usd(x.net)}</span>` : ''}${badge(x.st)}</a>`).join('')}</div>`
        : `<p class="dp-muted">${sel >= t ? 'Plan the day, a session or one trade. Even if you never take it, you can look back and see if you were right.' : 'No plans or trades on this day.'}</p>`}
      ${L.length ? `<details class="pl-fold"><summary>${L.length} trade${L.length > 1 ? 's' : ''} this day <span class="${total >= 0 ? '' : ''}">${dayTotal(L)}</span></summary>${L.map((x) => `<a class="pl-tr" href="/journal/${x.id}"><span class="dp-ico">${x.side === 'BUY' ? I.up : I.dn}</span><div><b>${esc(x.symbol)} ${x.side === 'BUY' ? 'buy' : 'sell'} ${esc(fmt(x.entry))}</b><small>${esc(String(x.open_time).slice(11, 16))} · ${sesOf(x.open_time).n} · ${data.covered.has(x.id) ? 'planned' : 'no plan'}</small></div><span class="${x.net >= 0 ? 'pos' : 'neg'}">${usd(x.net || 0)}</span></a>`).join('')}</details>` : ''}
      <div class="pl-acts">${sel <= t ? `<a class="dp-white" href="/journal/day/new?d=${sel}">${I.plus} Plan</a>` : ''}${dp ? `<a class="dp-ghost" href="/journal/day?tab=post&d=${sel}">Look back at this day ›</a>` : ''}</div>
    </aside>`;
    const base = '/journal/day?';
    shell(req, res, 'Planner', `${top(u, { month, tab: 'cal', base: `${base}` })}
      <div class="pl-head"><div><div class="dp-eyebrow">Planner · ${esc(monthName(month).split(' ')[0])}</div>
        <h2>${plans ? `${plans} plan${plans > 1 ? 's' : ''} this month.` : 'Plan before you trade.'} <span>${weak ? `${weak.s.n} is where it goes wrong.` : plans ? 'Look back at any of them, traded or not.' : 'The week, each session, each trade.'}</span></h2></div>
        <a class="dp-white" href="/journal/day/new">${I.plus} New plan</a></div>
      <div class="pl-lanes">
        <a class="pl-lane on" href="/journal/day"><span>All sessions</span><b>${plans} plan${plans === 1 ? '' : 's'}</b><small class="${total >= 0 ? 'pos' : 'neg'}">${data.trades.length ? usd(total) : 'No trades'}</small></a>
        ${lanes.map((x) => `<a class="pl-lane${x === weak ? ' bad' : ''}" href="/journal/day?s=${x.s.k}"><span>${x.s.n}</span><b>${x.n} plan${x.n === 1 ? '' : 's'}</b><small class="${x.net >= 0 ? 'pos' : 'neg'}">${x.L.length ? usd(x.net) : 'No trades'}</small>${x === weak ? '<em>Your weak spot · open</em>' : ''}</a>`).join('')}
      </div>
      <div class="pl-wrap"><section class="dp-panel pl-calp">${grid(u, month, data, { sel, base: `${base}m=${month}&` })}${key()}</section>${side}</div>`);
  });

  // ---------- Session page ----------
  function sessionPage(req, res) {
    const u = req.user, t = today(u);
    const sk = SK[req.query.s] ? req.query.s : 'all', S = SK[sk] || { k: 'all', n: 'All sessions', from: 0 };
    const habit = HABITS[req.query.habit] ? req.query.habit : '';
    const from = addDays(t, -29);
    const data = load(u, from, t);
    const inS = (x) => sk === 'all' || sesOf(x.open_time).k === sk;
    const L = data.trades.filter(inS);
    const net = L.reduce((a, x) => a + (x.net || 0), 0);
    // where the money went: losing trades per habit
    const bars = {};
    const add = (k, v, id) => { if (!(v < 0) && k !== 'closed_early') return; const b = (bars[k] ||= { k, cost: 0, ids: new Set() }); if (!b.ids.has(id)) { b.ids.add(id); b.cost += Math.abs(v); } };
    L.forEach((x) => {
      if (!data.covered.has(x.id)) add('off_plan', x.net, x.id);
      const c = data.cmp.get(x.id), tag = data.dayTag.get(x.id);
      if ((c && c.rows.some((r) => r.label === 'Worse entry')) || (tag && tag.late)) add('late', x.net, x.id);
      if (c && c.rows.some((r) => r.label === 'Stop moved' || r.label === 'No stop')) add('moved_stop', x.net, x.id);
      const ce = c && c.rows.find((r) => r.label === 'Closed early');
      if (ce && ce.cost > 0) { const b = (bars.closed_early ||= { k: 'closed_early', cost: 0, ids: new Set() }); b.ids.add(x.id); b.cost += ce.cost; }
    });
    const rows = db.prepare(`SELECT id, account_number, symbol, side, lots, entry, exit, sl, tp, net, r, risk_pct, open_time, close_time FROM journal_trades
        WHERE user_id = ? AND substr(open_time, 1, 10) BETWEEN ? AND ? AND close_time IS NOT NULL`).all(u.id, addDays(from, -1), t);
    if (rows.length >= 5) {
      const ev = D.behaviours(D.prep(rows));
      const map = { revenge: 'revenge', chase: 'size_up', overtrade: 'overtrade' };
      Object.entries(map).forEach(([code, k]) => (ev[code] || []).forEach((e) => {
        (code === 'overtrade' ? e.ids : [e.t.id]).map((id) => data.byId.get(id)).filter((x) => x && inS(x)).forEach((x) => add(k, x.net, x.id));
      }));
    }
    const list = Object.values(bars).filter((b) => b.cost > 0).sort((a, b) => b.cost - a.cost);
    const maxC = list.length ? list[0].cost : 1;
    const planned = L.filter((x) => data.covered.has(x.id) && x.r != null), loose = L.filter((x) => !data.covered.has(x.id) && x.r != null);
    const avg = (l) => (l.length ? l.reduce((a, x) => a + x.r, 0) / l.length : null);
    const pA = avg(planned), lA = avg(loose);
    // Trader DNA
    const test = db.prepare('SELECT style FROM dna_tests WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(u.id);
    const St = test && D.STYLES[test.style];
    const looseAll = L.filter((x) => !data.covered.has(x.id));
    const early = sk === 'all' ? [] : looseAll.filter((x) => hourOf(x.open_time) === S.from && minOf(x.open_time) < 15);
    const dnaLine = !St ? '' : early.length ? `${early.length} of your ${looseAll.length} no-plan ${S.n} trades came in the first 15 minutes. ${St.blind}`
      : looseAll.length ? `${looseAll.length} ${sk === 'all' ? '' : S.n + ' '}trade${looseAll.length > 1 ? 's' : ''} had no plan. ${St.blind}` : `${St.strength} Keep planning ${sk === 'all' ? 'every session' : S.n} like this.`;
    // one rule for this session
    const rule = db.prepare('SELECT rule, set_at FROM planner_rules WHERE user_id = ? AND session = ?').get(u.id, sk);
    let ruleLine = 'Pick one. We check every trade here against it.';
    if (rule) {
      const since = data.trades.filter((x) => inS(x) && x.open_time.replace('T', ' ') >= rule.set_at);
      const perDay = {}; since.forEach((x) => { const d = x.open_time.slice(0, 10); perDay[d] = (perDay[d] || 0) + 1; });
      const broke = rule.rule === 'noplan' ? since.filter((x) => !data.covered.has(x.id)).length
        : rule.rule === 'wait15' ? since.filter((x) => sk !== 'all' && hourOf(x.open_time) === S.from && minOf(x.open_time) < 15).length
          : Object.values(perDay).reduce((a, n) => a + Math.max(0, n - 1), 0);
      ruleLine = since.length ? `Since ${esc(shortDay(rule.set_at.slice(0, 10)))}: ${broke ? `<b class="neg">${broke} of ${since.length} trades broke it.</b>` : `<b class="pos">all ${since.length} trades kept it.</b>`}` : `Set ${esc(shortDay(rule.set_at.slice(0, 10)))}. No trades here since.`;
    }
    const month = /^\d{4}-\d{2}$/.test(req.query.m || '') && req.query.m <= t.slice(0, 7) ? req.query.m : t.slice(0, 7);
    const mData = month === t.slice(0, 7) && from.slice(0, 7) === month ? data : load(u, month + '-01', month + '-31');
    const fromIns = /\/journal\/insights/.test(req.get('referer') || '');
    const base = `/journal/day?s=${sk}${habit ? '&habit=' + habit : ''}&`;
    shell(req, res, `${S.n} · Planner`, `${top(u, { month, tab: 'ses', base })}
      <nav class="pl-stabs" aria-label="Sessions">${[{ k: 'all', n: 'All' }, ...SES].map((x) => `<a href="/journal/day?s=${x.k}"${x.k === sk ? ' class="on" aria-current="page"' : ''}>${x.n}</a>`).join('')}</nav>
      <div class="pl-head"><div><div class="dp-eyebrow">${esc(S.n)}${sk === 'all' ? '' : ' session'} · last 30 days</div>
        <h2>${!L.length ? `No ${sk === 'all' ? '' : esc(S.n) + ' '}trades yet. <span>Plan it before you trade it.</span>` : net < 0 ? `${esc(S.n)} cost you <em class="neg">$${Math.abs(net).toLocaleString('en-US', { maximumFractionDigits: 0 })}.</em> <span>Here is why.</span>` : `${esc(S.n)} made you <em class="pos">$${net.toLocaleString('en-US', { maximumFractionDigits: 0 })}.</em> <span>${list.length ? 'Here is what still leaks.' : 'Nothing is leaking.'}</span>`}</h2></div>
        ${fromIns ? '<div class="pl-from"><small>Opened from</small><b>Insights</b></div>' : `<a class="dp-white" href="/journal/day/new?k=session${sk === 'all' ? '' : '&s=' + sk}">${I.plus} Plan ${sk === 'all' ? 'a session' : esc(S.n)}</a>`}</div>
      <div class="pl-sx">
        <section class="dp-panel"><span class="dp-lbl">Where the money went</span>
          ${list.length ? `<div class="pl-bars">${list.map((b) => `<div class="${b.k === habit ? 'hl' : ''}"><span>${HABITS[b.k]}</span><i style="--w:${Math.max(4, Math.round(b.cost / maxC * 100))}%"></i><b>−$${Math.round(b.cost).toLocaleString('en-US')}</b><small>${b.ids.size} trade${b.ids.size > 1 ? 's' : ''}</small></div>`).join('')}</div>`
            : `<p class="dp-muted">${L.length ? 'No losing habit found in these trades.' : 'Your trades show here once you trade this session.'}</p>`}
          ${habit && !list.some((b) => b.k === habit) ? `<p class="dp-muted">${HABITS[habit]}: nothing in the last 30 days${sk === 'all' ? '' : ' in this session'}.</p>` : ''}
          ${pA != null || lA != null ? `<p class="dp-muted pl-cmp">Planned trades: <b class="${(pA || 0) >= 0 ? 'pos' : 'neg'}">${pA != null ? rr(pA) + ' each' : 'none yet'}</b>. No plan: <b class="${(lA || 0) >= 0 ? 'pos' : 'neg'}">${lA != null ? rr(lA) + ' each' : 'none'}</b>.${pA != null && lA != null && pA > lA ? ' The plan is not the problem. Trading without one is.' : ''}</p>` : ''}
        </section>
        <section class="dp-panel pl-dna"><span class="dp-lbl">Your Trader DNA says</span>
          ${St ? `<div class="pl-dnaid"><span class="pl-dnaav">${esc(St.id.replace('The ', '')[0])}</span><div><b>${esc(St.id)}</b><small>${esc(St.line)}</small></div></div><p class="pl-dnaq">${esc(dnaLine)}</p>`
            : '<p class="dp-muted">Take the Trader DNA test and this tells you why this session goes the way it does.</p><a class="dp-ghost" href="/journal/dna/test">Take the test ›</a>'}
          <form method="post" action="/journal/day/rule" class="pl-rule"><input type="hidden" name="s" value="${sk}"><span class="dp-lbl">One rule for ${sk === 'all' ? 'every session' : esc(S.n)}</span>
            <div class="dp-chips">${RULES.filter((r) => sk !== 'all' || r[0] !== 'wait15').map(([v, l]) => `<button class="pl-chip${rule && rule.rule === v ? ' on' : ''}" name="rule" value="${rule && rule.rule === v ? '' : v}" aria-pressed="${!!(rule && rule.rule === v)}">${l}</button>`).join('')}</div>
            <p class="dp-muted">${ruleLine}</p></form>
        </section>
      </div>
      <section class="dp-panel pl-calp"><div class="dp-ph"><span class="dp-lbl">${esc(S.n)}, ${esc(monthName(month))} · plans and results</span><span class="dp-lbl">Tap a plan to look back</span></div>
        ${grid(u, month, mData, { sel: '', ses: sk === 'all' ? '' : sk, base: '/journal/day?' })}${key(true)}</section>`);
  }

  app.post('/journal/day/rule', requireUser, journalOnly, (req, res) => {
    const s = SK[req.body.s] || req.body.s === 'all' ? req.body.s : '';
    if (s) {
      const r = pick(String(req.body.rule || ''), RULES);
      if (r) db.prepare('INSERT INTO planner_rules (user_id, session, rule, set_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, session) DO UPDATE SET rule = excluded.rule, set_at = excluded.set_at').run(req.user.id, s, r, nowB(req.user));
      else db.prepare('DELETE FROM planner_rules WHERE user_id = ? AND session = ?').run(req.user.id, s);
    }
    res.redirect(`/journal/day?s=${s || 'all'}`);
  });

  // ---------- New plan ----------
  const chips = (name, list, val, multi) => `<div class="dp-chips">${list.map(([v, l, hint]) => {
    const on = multi ? (val || []).includes(v) : val === v;
    return `<label class="dp-chip"${hint ? ` data-hint="${esc(hint)}"` : ''}><input type="${multi ? 'checkbox' : 'radio'}" name="${name}" value="${esc(v)}"${on ? ' checked' : ''}><span>${esc(l)}</span></label>`;
  }).join('')}</div>`;
  const levels = (v, ro) => `<div class="dp-levels" data-leg="a">
      <label class="dp-lvl"><span>Entry</span><input name="e" inputmode="decimal" value="${v.e ?? ''}" autocomplete="off"${ro}></label>
      <label class="dp-lvl"><span>Stop</span><input name="s_" inputmode="decimal" value="${v.s ?? ''}" autocomplete="off"${ro}></label>
      <label class="dp-lvl"><span>Target</span><input name="t" inputmode="decimal" value="${v.t ?? ''}" autocomplete="off"${ro}></label>
      <div class="dp-lvl rr"><span>Risk : reward</span><b data-rr>${legRR(v) ? '1 : ' + legRR(v) : '-'}</b></div></div>`;
  function flow({ id, action, record, steps, hidden, saved }) {
    return `<form method="post" action="${action}" class="dp-flow" id="${id}" data-flow autocomplete="off">${hidden}
      <aside class="dp-record" aria-label="Your plan so far"><h4>${record}</h4>${steps.map(([k], i) => `<div class="dp-rec" data-rec="${i}"><span>${k}</span><b></b></div>`).join('')}</aside>
      <div class="dp-q"><button type="button" class="dp-back" data-back>‹ Back</button>
        <div class="dp-bar" aria-hidden="true">${steps.map(() => '<i></i>').join('')}</div>
        ${steps.map(([k, q, html], i) => `<section class="dp-step" data-step="${i}"><div class="dp-eyebrow">Step ${i + 1} of ${steps.length} · ${k}</div><h2>${q}</h2>${html}</section>`).join('')}
        <div class="dp-cta"><button type="button" class="dp-white" data-next>Continue ${I.arrow}</button><button class="dp-white" data-save>${saved ? 'Save changes' : 'Save my plan'} ${I.arrow}</button><button type="button" class="dp-link" data-skip>Skip this</button></div>
      </div></form>`;
  }
  const symList = (u) => db.prepare('SELECT symbol, COUNT(*) AS n FROM journal_trades WHERE user_id = ? GROUP BY symbol ORDER BY n DESC LIMIT 4').all(u.id).map((r) => r.symbol);

  app.get('/journal/day/new', requireUser, journalOnly, (req, res) => {
    const u = req.user, t = today(u);
    const d = isDay(req.query.d) && req.query.d <= t ? req.query.d : t;
    const k = req.query.k;
    if (k === 'week' || k === 'session') return periodForm(req, res, k, d);
    const cur = sesOf(nowB(u));
    const card = (href, when, pic, name, line) => `<a class="pl-scope" href="${href}"><span class="pl-when">${when}</span>${pic}<b>${name}</b><small>${line}</small></a>`;
    shell(req, res, 'New plan', `${top(u, { month: d.slice(0, 7), tab: 'new', base: '/journal/day?' })}
      <div class="pl-head"><div><div class="dp-eyebrow">New plan · ${esc(shortDay(d))}</div><h2>What are you planning? <span>They link up by themselves.</span></h2></div></div>
      <div class="pl-scopes">
        ${card(`/journal/day/new?k=week&d=${monday(d)}`, 'Before the week', '<svg viewBox="0 0 200 64" aria-hidden="true"><rect x="6" y="40" width="30" height="18" rx="4" fill="#2a2a2f"/><rect x="44" y="30" width="30" height="28" rx="4" fill="#2a2a2f"/><rect x="82" y="22" width="30" height="36" rx="4" fill="#3a3a40"/><rect x="120" y="14" width="30" height="44" rx="4" fill="#4a4a52"/><rect x="158" y="6" width="30" height="52" rx="4" fill="#f2f2f4"/></svg>', 'This week', 'Your big picture: bias, the levels that matter, and what would change your mind.')}
        ${card(`/journal/day/new?k=session&d=${d}&s=${cur.k}`, 'Before an open', '<svg viewBox="0 0 200 64" aria-hidden="true"><path d="M4 50 C40 50 50 46 66 44" stroke="#3a3a40" stroke-width="2" fill="none"/><path d="M66 44 C90 40 100 14 130 12 S170 22 196 18" stroke="#f2f2f4" stroke-width="2.2" fill="none"/><line x1="66" y1="4" x2="66" y2="60" stroke="#ff5a1f" stroke-dasharray="3 4"/></svg>', 'A session', 'Asia, London or New York. What you expect at the open and how you will act.')}
        ${card(`/journal/day?tab=pre${d !== t ? '&d=' + d : ''}`, 'Each morning', '<svg viewBox="0 0 200 64" aria-hidden="true"><rect x="4" y="8" width="192" height="16" rx="5" fill="rgba(38,198,160,.18)"/><rect x="4" y="34" width="192" height="12" rx="5" fill="rgba(240,70,75,.18)"/><line x1="4" y1="30" x2="196" y2="30" stroke="#ff5a1f" stroke-width="2"/></svg>', 'Today', 'The full day plan: chart, market read, who is in control, Plan A and B, rules.')}
        ${card('/journal/plan', 'Before you click', '<svg viewBox="0 0 200 64" aria-hidden="true"><rect x="70" y="4" width="60" height="30" rx="4" fill="rgba(38,198,160,.22)"/><rect x="70" y="34" width="60" height="14" rx="4" fill="rgba(240,70,75,.25)"/><line x1="60" y1="34" x2="140" y2="34" stroke="#f2f2f4" stroke-width="2"/></svg>', 'One trade', 'Entry, stop, target and size. It links to your MT5 trade by itself.')}
      </div>
      <section class="dp-panel pl-note"><span class="dp-lbl">Every plan starts with your thesis</span><p class="dp-muted">One or two lines: what you think will happen and why. Then the plan: what you will do about it. Even if you never take the trade, you can look back later and see if you were right.</p></section>`);
  });

  function periodForm(req, res, k, d) {
    const u = req.user, t = today(u);
    const ses = k === 'session' ? (SK[req.query.s] ? req.query.s : sesOf(nowB(u)).k) : '';
    const day = k === 'week' ? monday(d) : d;
    const old = db.prepare('SELECT * FROM period_plans WHERE user_id = ? AND kind = ? AND day = ? AND session = ?').get(u.id, k, day, ses);
    const p = old ? { ...old, plan: parse(old.plan, {}) } : { symbol: '', bias: '', thesis: '', plan: {}, levels: '', change: '', max: '' };
    const syms = symList(u), sym = p.symbol || syms[0] || 'XAUUSD';
    const quick = [...new Set([sym, ...syms, 'XAUUSD', 'NAS100'])].slice(0, 5);
    const symField = `<label class="dp-sym"><span>Pair</span><input name="symbol" value="${esc(sym)}" maxlength="20" list="pl-syms" class="up"></label><datalist id="pl-syms">${quick.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>`;
    const thesis = (ph) => `<label class="dp-txt"><span>Your thesis: what do you think happens, and why?</span><textarea name="thesis" rows="3" maxlength="500" placeholder="${ph}">${esc(p.thesis)}</textarea></label>`;
    const steps = k === 'week' ? [
      ['Market', 'Which market this week?', `${symField}<p class="dp-hint">One plan for the pair you trade most. You can add another.</p>`],
      ['Bias', 'Who is in control this week?', `${chips('bias', BIAS.map(([v, h]) => [v, v, h]), p.bias)}<p class="dp-hint" data-hint-out></p>${thesis('e.g. Gold stays heavy under 2,660. I sell rallies into it and only buy back above.')}`],
      ['Levels', 'The levels that matter.', `<label class="dp-txt"><span>Key levels, one per line</span><textarea name="levels" rows="4" maxlength="300" placeholder="2,660 sell zone&#10;2,629 target&#10;2,612 weekly low">${esc(p.levels)}</textarea></label>`],
      ['Change of mind', 'What would make you wrong?', `<label class="dp-txt"><span>If this happens, the week plan is off</span><textarea name="change" rows="2" maxlength="300" placeholder="e.g. A daily close above 2,660.">${esc(p.change)}</textarea></label>`],
    ] : [
      ['Session', 'Which session are you planning?', `${chips('session', SES.map((s) => [s.k, s.n]), ses)}${symField}`],
      ['Thesis', 'What do you expect at the open?', thesis('e.g. Sellers defend yesterday’s value. A push up into 2,648 fails.')],
      ['Plan', 'And what will you do about it?', `<textarea name="idea" rows="2" maxlength="400" class="dp-idea" placeholder="e.g. Sell the retest of 2,648 after a failed push up.">${esc(p.plan.idea || '')}</textarea>${levels(p.plan, '')}<p class="dp-hint">Levels are optional. With them, your trades are matched to this plan by themselves.</p>`],
      ['Rules', 'How many trades this session?', `${chips('max', MAXT.map((v) => [v, v === '0' ? 'Sit out' : `${v} trade${v === '1' ? '' : 's'}`, v === '0' ? 'A no-trade plan counts. Staying out is a decision.' : '']), p.max || '1')}<p class="dp-hint" data-hint-out></p>`],
    ];
    const S = SK[ses];
    shell(req, res, k === 'week' ? 'Week plan' : 'Session plan', `${top(u, { month: day.slice(0, 7), tab: 'new', base: '/journal/day?' })}
      ${flow({ id: 'pl-flow', action: '/journal/day/period', record: k === 'week' ? `Week plan · ${esc(shortDay(day))}` : `${S ? esc(S.n) : 'Session'} plan · ${esc(shortDay(day))}`, steps, saved: old && old.saved_at,
        hidden: `<input type="hidden" name="k" value="${k}"><input type="hidden" name="d" value="${day}">${k === 'week' ? '' : ''}` })}`);
  }

  app.post('/journal/day/period', requireUser, journalOnly, (req, res) => {
    const u = req.user, b = req.body || {}, t = today(u);
    const k = b.k === 'week' ? 'week' : 'session';
    let day = isDay(b.d) && b.d <= addDays(t, 6) ? b.d : t;
    if (k === 'week') day = monday(day);
    const ses = k === 'session' ? (SK[b.session] ? b.session : sesOf(nowB(u)).k) : '';
    const plan = k === 'session' ? { idea: clean(b.idea, 400), e: num(b.e), s: num(b.s_), t: num(b.t) } : {};
    const symbol = clean(b.symbol, 20).toUpperCase().replace(/[^A-Z0-9._#-]/g, '');
    db.prepare(`INSERT INTO period_plans (user_id, kind, day, session, symbol, bias, thesis, plan, levels, change, max, saved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (user_id, kind, day, session) DO UPDATE SET symbol = excluded.symbol, bias = excluded.bias, thesis = excluded.thesis, plan = excluded.plan,
        levels = excluded.levels, change = excluded.change, max = excluded.max, updated_at = datetime('now')`)
      .run(u.id, k, day, ses, symbol, pick(String(b.bias || ''), BIAS), clean(b.thesis, 500), JSON.stringify(plan), clean(b.levels, 300), clean(b.change, 300), pick(String(b.max || ''), MAXT), nowB(u));
    flash(req, 'ok', k === 'week' ? 'Week plan saved.' : `${SK[ses].n} plan saved. Your trades in that session link to it by themselves.`);
    res.redirect(`/journal/day?d=${k === 'week' ? (day > t ? t : day) : day}`);
  });

  // ---------- Look back ----------
  // plan levels as zones (target teal, stop red) with the trades that belong to the plan
  function zones(p, L) {
    if (!legSide(p)) return '';
    const vals = [p.e, p.s, p.t].filter((v) => v != null).concat(L.flatMap((x) => [x.entry, x.exit].filter((v) => v != null)));
    let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo || hi * 0.001) * 0.14; lo -= pad; hi += pad;
    const W = 640, H = 260, Y = (v) => 14 + (hi - v) / (hi - lo) * (H - 28);
    const rect = (a, b2, cls) => (a == null || b2 == null ? '' : `<rect x="0" y="${Math.min(Y(a), Y(b2)).toFixed(1)}" width="${W}" height="${Math.abs(Y(a) - Y(b2)).toFixed(1)}" class="${cls}"/>`);
    const line = (v, cls, txt, dy) => (v == null ? '' : `<line x1="0" x2="${W}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="${cls}"/><text x="8" y="${(Y(v) + dy).toFixed(1)}" class="${cls}t">${txt}</text>`);
    let tr = '';
    L.forEach((x, i) => {
      if (x.entry == null) return;
      const x1 = 160 + i * 90, x2 = x1 + 200;
      tr += `<line x1="${x1}" y1="${Y(x.entry).toFixed(1)}" x2="${x2}" y2="${Y(x.exit ?? x.entry).toFixed(1)}" class="ptr"/><circle cx="${x1}" cy="${Y(x.entry).toFixed(1)}" r="6" class="pen"/>${x.exit != null ? `<circle cx="${x2}" cy="${Y(x.exit).toFixed(1)}" r="5" class="pex"/>` : ''}`;
    });
    return `<svg class="pl-zones" viewBox="0 0 ${W} ${H}" role="img" aria-label="Plan entry, stop and target, with your trades">${rect(p.e, p.t, 'zt')}${rect(p.e, p.s, 'zs')}
      ${line(p.t, 'lt', `Target ${fmt(p.t)}`, -7)}${line(p.e, 'le', `${legSide(p)} ${fmt(p.e)}`, -7)}${line(p.s, 'ls', `Stop ${fmt(p.s)}`, 18)}${tr}</svg>`;
  }
  function lookBack(req, res, { kind, p, S, title, eyebrow, thesis, leg, L, action, editHref, extra }) {
    const r = p.review || {};
    const traded = L.length > 0;
    const R = legRR(leg);
    const head = r.market === 'yes' && !traded ? ['You called it.', 'You just did not take it.'] : r.market === 'yes' ? ['You read it right.', r.kept === 'no' ? 'The trading broke the plan.' : 'And you followed it.']
      : r.market === 'no' ? ['The market went the other way.', traded ? 'Check how you managed it.' : 'Staying out saved you.'] : r.market === 'partly' ? ['Partly right.', 'Note what you missed.'] : [title, 'Did price do what you said?'];
    const netL = L.reduce((a, x) => a + (x.net || 0), 0), rL = L.reduce((a, x) => a + (x.r || 0), 0);
    shell(req, res, 'Look back', `${top(req.user, { month: p.day.slice(0, 7), tab: '', base: '/journal/day?' })}
      <div class="pl-head"><div><div class="dp-eyebrow">${eyebrow}</div><h2>${esc(head[0])} <span>${esc(head[1])}</span></h2></div>${editHref ? `<a class="dp-ghost" href="${editHref}">Edit plan</a>` : ''}</div>
      <div class="pl-rp">
        <section class="dp-panel"><div class="dp-ph"><span class="dp-lbl">${legSide(leg) ? 'Your plan' : 'Your trades'}${traded ? ' and your trades' : ''}</span>${S ? `<span class="dp-lbl">${esc(S)}</span>` : ''}</div>
          ${zones(leg, L) || (extra || '<p class="dp-muted">No entry, stop and target on this plan. Add them next time to see your trades against it.</p>')}
          <div class="dp-trs">${L.map((x) => `<a class="dp-tr" href="/journal/${x.id}"><span class="dp-ico">${x.side === 'BUY' ? I.up : I.dn}</span><div><b>${esc(x.symbol)} ${x.side === 'BUY' ? 'buy' : 'sell'} ${esc(fmt(x.entry))}</b><small>${esc(String(x.open_time).slice(11, 16))}</small></div><span class="dp-r"><b class="${x.net >= 0 ? 'pos' : 'neg'}">${usd(x.net || 0)}</b>${x.r != null ? `<small>${rr(x.r)}</small>` : ''}</span></a>`).join('') || '<p class="dp-muted">Not traded. You can still judge the plan: was the read right?</p>'}</div>
          <p class="dp-muted pl-small">Price is drawn from your trades. Days you did not trade show your levels only.</p></section>
        <section class="dp-panel pl-verdict"><span class="dp-eyebrow">Your thesis${p.saved_at || p.plan_time ? ` · written ${esc(String(p.saved_at || p.plan_time).slice(11, 16))}` : ''}</span>
          <p class="pl-thesis">${thesis ? `“${esc(thesis)}”` : '<span class="dp-muted">No thesis written.</span>'}</p>
          <form method="post" action="${action}" class="pl-vq">
            <div class="dp-ck"><span>Did price do what you said?</span>${chips('market', MARKET, r.market)}</div>
            ${traded ? `<div class="dp-ck"><span>Did you keep the plan?</span>${chips('kept', KEPT, r.kept)}</div>` : `<div class="dp-ck"><span>Why no trade?</span>${chips('why', WHY, r.why)}</div>`}
            <label class="dp-txt"><span>One lesson</span><textarea name="lesson" rows="2" maxlength="400" placeholder="e.g. Put a limit order at the plan price.">${esc(r.lesson || '')}</textarea></label>
            <button class="dp-white">${r.market ? 'Update' : 'Save'} ${I.arrow}</button></form>
          <div class="pl-kpis"><div><span class="dp-lbl">Plan was worth</span><div class="dp-big ${r.market === 'yes' && R ? 'pos' : ''}">${r.market === 'yes' && R ? '+' + R + 'R' : R ? R + 'R' : '–'}</div></div>
            <div><span class="dp-lbl">You took</span><div class="dp-big">${traded ? (L.every((x) => x.r != null) ? rr(rL) : usd(netL)) : '0R'}</div></div></div>
        </section>
      </div>`);
  }

  app.get('/journal/day/p/:id', requireUser, journalOnly, (req, res) => {
    const row = db.prepare('SELECT * FROM period_plans WHERE id = ? AND user_id = ?').get(Number(req.params.id) || 0, req.user.id);
    if (!row) return res.redirect('/journal/day');
    const p = { ...row, plan: parse(row.plan, {}), review: parse(row.review, {}) };
    const S = SK[p.session];
    const to = p.kind === 'week' ? addDays(p.day, 4) : p.day;
    const L = db.prepare('SELECT id, symbol, side, entry, exit, net, r, open_time FROM journal_trades WHERE user_id = ? AND substr(open_time, 1, 10) BETWEEN ? AND ? ORDER BY open_time').all(req.user.id, p.day, to)
      .filter((x) => (!S || sesOf(x.open_time).k === S.k) && (!p.symbol || TP.sameSym(x.symbol, p.symbol)));
    const extra = p.kind === 'week' ? `<div class="pl-wkinfo">${p.bias ? `<div><span class="dp-lbl">Bias</span><b>${esc(p.bias)}</b></div>` : ''}${p.levels ? `<div><span class="dp-lbl">Levels</span><b>${esc(p.levels).replace(/\n/g, '<br>')}</b></div>` : ''}${p.change ? `<div><span class="dp-lbl">Wrong if</span><b>${esc(p.change)}</b></div>` : ''}</div>` : '';
    lookBack(req, res, {
      kind: p.kind, p, S: S ? `${S.n} · ${S.from}:00 to ${S.to + 1}:00 broker time` : `Week of ${shortDay(p.day)}`, title: p.kind === 'week' ? 'Your week plan.' : `Your ${S.n} plan.`,
      eyebrow: `${p.kind === 'week' ? 'Week plan' : `${esc(S.n)} plan`} · ${esc(shortDay(p.day))}${p.symbol ? ' · ' + esc(p.symbol) : ''}${L.length ? '' : ' · not traded'}`,
      thesis: p.thesis || p.plan.idea, leg: p.plan, L, action: `/journal/day/p/${p.id}/review`,
      editHref: `/journal/day/new?k=${p.kind}&d=${p.day}${S ? '&s=' + S.k : ''}`, extra,
    });
  });
  app.get('/journal/day/t/:id', requireUser, journalOnly, (req, res) => {
    const row = db.prepare('SELECT * FROM trade_plans WHERE id = ? AND user_id = ?').get(Number(req.params.id) || 0, req.user.id);
    if (!row) return res.redirect('/journal/day');
    if (row.status === 'matched' && row.trade_id) return res.redirect(`/journal/${row.trade_id}`);
    const p = { ...row, day: row.plan_time.slice(0, 10), review: parse(row.review, {}) };
    const leg = { e: row.entry, s: row.sl, t: row.tp };
    lookBack(req, res, {
      kind: 'trade', p, S: `${sesOf(row.plan_time).n} · ${row.status === 'open' ? 'waiting for MT5' : 'not traded'}`, title: 'Your trade plan.',
      eyebrow: `Trade plan · ${esc(shortDay(p.day))} · ${esc(row.symbol)} ${row.side === 'BUY' ? 'buy' : 'sell'}${row.status === 'open' ? ' · waiting' : ' · not traded'}`,
      thesis: row.reason, leg, L: [], action: `/journal/day/t/${row.id}/review`, editHref: '',
    });
  });
  const saveReview = (table) => (req, res) => {
    const id = Number(req.params.id) || 0, b = req.body || {};
    const rv = { market: pick(String(b.market || ''), MARKET), kept: pick(String(b.kept || ''), KEPT), why: pick(String(b.why || ''), WHY), lesson: clean(b.lesson, 400) };
    db.prepare(`UPDATE ${table} SET review = ? WHERE id = ? AND user_id = ?`).run(JSON.stringify(rv), id, req.user.id);
    res.redirect(`/journal/day/${table === 'period_plans' ? 'p' : 't'}/${id}`);
  };
  app.post('/journal/day/p/:id/review', requireUser, journalOnly, saveReview('period_plans'));
  app.post('/journal/day/t/:id/review', requireUser, journalOnly, saveReview('trade_plans'));

  // ---------- Plan a trade (same one-question flow as the Day plan) ----------
  const tagForm = (cur) => { const have = new Set(TP.setupTags(cur)); return `<div class="tp-tags">${TP.TAGS.map(([k, l, opts, one]) => `<div class="tp-tg"><span>${l}</span><div class="tp-seg"${one ? ' data-one' : ''}>${opts.map((o) => `<label><input type="${one ? 'radio' : 'checkbox'}" name="${k}" value="${esc(o)}"${have.has(o) ? ' checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div></div>`).join('')}</div>`; };
  app.get('/journal/plan', requireUser, journalOnly, (req, res) => {
    const u = req.user, t = today(u), now = nowB(u);
    const accts = db.prepare('SELECT account_number FROM accounts WHERE user_id = ? ORDER BY id').all(u.id).map((a) => a.account_number);
    const last = {};
    db.prepare('SELECT account_number, balance_after, broker, currency FROM journal_trades WHERE user_id = ? AND balance_after IS NOT NULL ORDER BY close_time').all(u.id).forEach((x) => { last[x.account_number] = x; });
    // money per 1.0 price move per lot, per symbol, from the trader's own trades (for the lot size)
    const vpl = {}, symCount = {};
    db.prepare("SELECT symbol, entry, exit, lots, profit FROM journal_trades WHERE user_id = ? AND lots > 0 AND exit IS NOT NULL AND entry IS NOT NULL AND exit != entry AND partials = '[]' ORDER BY close_time DESC LIMIT 3000").all(u.id)
      .forEach((x) => { if (!x.profit) return; (vpl[x.symbol] ||= []).push(Math.abs(x.profit / ((x.exit - x.entry) * x.lots))); symCount[x.symbol] = (symCount[x.symbol] || 0) + 1; });
    Object.keys(vpl).forEach((k) => { const l = vpl[k].sort((a, b) => a - b); vpl[k] = l[l.length >> 1]; });
    const syms = Object.keys(symCount).sort((a, b) => symCount[b] - symCount[a]);
    const lastPlan = db.prepare('SELECT risk_pct FROM trade_plans WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(u.id);
    const medRisk = (() => { const l = db.prepare('SELECT risk_pct FROM journal_trades WHERE user_id = ? AND risk_pct > 0 ORDER BY close_time DESC LIMIT 40').all(u.id).map((r) => r.risk_pct).sort((a, b) => a - b); return l.length ? l[l.length >> 1] : null; })();
    const risk = lastPlan?.risk_pct || (medRisk ? Math.round(medRisk * 10) / 10 : 1);
    const data = JSON.stringify({ vpl, bal: Object.fromEntries(Object.entries(last).map(([k, x]) => [k, { b: x.balance_after, c: x.currency }])) }).replace(/</g, '\\u003c');
    // what this trade belongs to: today's day plan and this session's plan; Plan A (or ?leg=b) fills the levels
    const dp = db.prepare('SELECT symbol, a, b FROM day_plans WHERE user_id = ? AND day = ? AND saved_at IS NOT NULL').get(u.id, t);
    const S = sesOf(now);
    const sp = db.prepare("SELECT id, symbol, plan, thesis FROM period_plans WHERE user_id = ? AND kind = 'session' AND day = ? AND session = ? AND saved_at IS NOT NULL").get(u.id, t, S.k);
    const wp = db.prepare("SELECT thesis, bias FROM period_plans WHERE user_id = ? AND kind = 'week' AND day = ? AND saved_at IS NOT NULL").get(u.id, monday(t));
    const legK = req.query.leg === 'b' ? 'b' : 'a';
    let fill = null, from = '';
    if (req.query.fill !== 'none') {
      if (dp) { const l = parse(dp[legK], {}); if (legSide(l)) { fill = { ...l, symbol: dp.symbol, why: l.idea }; from = `Plan ${legK.toUpperCase()} of today's plan`; } }
      if (!fill && sp) { const l = parse(sp.plan, {}); if (legSide(l)) { fill = { ...l, symbol: sp.symbol, why: sp.thesis || l.idea }; from = `your ${S.n} plan`; } }
    }
    const sym = (fill && fill.symbol) || syms[0] || 'XAUUSD';
    const quick = [...new Set([sym, ...(syms.length ? syms : ['XAUUSD', 'NAS100', 'EURUSD', 'GBPUSD'])])].slice(0, 4);
    const side = fill ? (legSide(fill) === 'Sell' ? 'SELL' : 'BUY') : 'BUY';
    const tie = [dp && `Today: Plan ${legK.toUpperCase()}`, sp && `${S.n} plan`, wp && `Week: ${clean(wp.thesis || wp.bias, 26)}`].filter(Boolean);
    const steps = [
      ['Pair', 'Which pair, which way?', `${accts.length > 1 ? `<label class="dp-sym pl-acct"><span>Account</span><select name="account">${accts.map((a) => `<option value="${esc(a)}">${esc((last[a]?.broker ? last[a].broker + ' · ' : '') + a)}</option>`).join('')}</select></label>` : `<input type="hidden" name="account" value="${esc(accts[0] || '')}">`}
        <div class="pl-sides" role="radiogroup" aria-label="Direction"><label class="pl-side b"><input type="radio" name="side" value="BUY"${side === 'BUY' ? ' checked' : ''}><span>${I.up}Buy</span></label><label class="pl-side s"><input type="radio" name="side" value="SELL"${side === 'SELL' ? ' checked' : ''}><span>${I.dn}Sell</span></label></div>
        <label class="dp-sym"><span>Pair</span><input name="symbol" list="plan-syms" maxlength="20" value="${esc(sym)}" class="up"></label>
        <datalist id="plan-syms">${syms.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
        <div class="tp-chips" data-for="symbol">${quick.map((x) => `<button type="button" class="tp-chip" data-v="${esc(x)}">${esc(x)}</button>`).join('')}</div>`],
      ['Thesis', 'Why this trade?', `<label class="dp-txt"><span>What do you expect price to do, and why?</span><textarea name="reason" rows="3" maxlength="600" placeholder="e.g. London high taken, price back inside value. Long back to the high.">${esc(fill ? fill.why || '' : '')}</textarea></label>`],
      ['Levels', 'Where in, where wrong, <span>where out?</span>', `<div class="pl-lv"><div class="pl-lvl">
          <div class="pl-nums">
            <label class="pl-num"><span>Entry</span><input name="entry" inputmode="decimal" value="${fill ? fill.e ?? '' : ''}" autocomplete="off"></label>
            <label class="pl-num"><span>Stop</span><input name="sl" inputmode="decimal" value="${fill ? fill.s ?? '' : ''}" autocomplete="off"></label>
            <label class="pl-num"><span>Target</span><input name="tp" inputmode="decimal" value="${fill ? fill.t ?? '' : ''}" autocomplete="off"></label>
            <label class="pl-num"><span>Risk %</span><input name="risk_pct" inputmode="decimal" value="${risk}" autocomplete="off"></label>
          </div>
          <div class="pl-calc" id="plan-calc" aria-live="polite">
            <div><span>Reward : risk</span><b id="pc-rr">-</b><span class="pc-blocks" id="pc-blocks"></span></div>
            <div><span>You risk</span><b id="pc-risk">-</b></div>
            <div><span>Lot size</span><b id="pc-lot">-</b></div>
          </div>
          <p class="dp-hint plan-warn" id="pc-warn" hidden></p>
          <p class="dp-hint">${fill ? `Filled from ${esc(from)}. Change anything.${dp && legK === 'a' && legSide(parse(dp.b, {})) ? ' <a href="/journal/plan?leg=b">Use Plan B</a> ·' : ''} <a href="/journal/plan?fill=none">Start blank</a>` : 'The lot size uses your own past trades on this pair.'}</p>
        </div><div class="pl-ladder"><svg id="pc-lad" viewBox="0 0 150 168" aria-label="Target, entry and stop drawn to scale"></svg></div></div>`],
      ['Before I enter', 'Before you click.', `<div class="pl-checks">${TP.CHECKS.map(([k, l]) => `<label class="pl-ck"><input type="checkbox" name="checks" value="${k}"><i></i>${l}</label>`).join('')}</div><p class="dp-hint">Tick what is true right now. Your trade page shows it next to the result.</p>`],
      ['Setup', 'Tag the setup.', `${tagForm('')}<p class="dp-hint">Optional. Tap again to clear. Open it on MT5 within 4 hours and the journal links it to this plan.</p>`],
    ];
    shell(req, res, 'Plan a trade', `${top(u, { month: t.slice(0, 7), tab: 'new', base: '/journal/day?' })}
      ${flow({ id: 'plan-form', action: '/journal/plan', record: `Trade plan · ${esc(shortDay(t))}`, steps, hidden: '' }).replace('<div class="dp-rec" data-rec="0"><span>Pair</span><b></b></div>',
        `<div class="dp-rec" data-rec="0"><span>Pair</span><b></b></div>${tie.length ? `<div class="dp-rec pl-tie"><span>Part of</span><div>${tie.map((x) => `<em>${esc(x)}</em>`).join('')}</div></div>` : ''}`)}
      <script id="plan-data" type="application/json">${data}</script><script src="/plan.js" defer></script>`);
  });
};

module.exports.SES = SES;
