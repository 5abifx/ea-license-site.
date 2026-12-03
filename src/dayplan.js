// Day plan (/journal/day): a pre-market plan written before the session and a post-market review after it.
//   Pre-market  - one question at a time (public/dayplan.js): chart screenshot, how the market reads, who is in control,
//                 Plan A, Plan B, the day's rules and how the trader feels. The plan locks once the first trade of the day opens.
//   Post-market - the day's journal trades, each tagged Plan A / Plan B / Not in plan by side and price, four quick checks
//                 and one lesson -> a Plan score and an Execution score, and where that leaves the trader
//                 ("Good plan, slow hand" = planned well but did not act on it).
//   Mentor      - /mentor/plans: who planned before the open and who reviewed, each plan with a comment thread.
// The market-read chips with method words are for students only; other members get plain-word chips.
const express = require('express');
const { esc } = require('./views');
const TP = require('./tradeplans');

const NY_DEFAULT = 7;
const CAP = Number(process.env.DAYPLAN_SHOT_CAP) || 120;     // chart screenshots kept per member
const READ_STUDENT = [
  ['p shape', 'Buyers built the day high, thin below'], ['b shape', 'Sellers built the day low, thin above'], ['D shape', 'Balanced day, both sides traded'],
  ['Thin / trending', 'A one-way move with little two-sided trade'], ['Single prints above', 'A fast move left a gap above'], ['Single prints below', 'A fast move left a gap below'],
  ['Poor high', 'The top was not finished, likely revisited'], ['Poor low', 'The bottom was not finished, likely revisited'],
  ['Open above value', "Opened over yesterday's main area"], ['Open in value', "Opened inside yesterday's main area"], ['Open below value', "Opened under yesterday's main area"],
];
const READ_ALL = [
  ['Trending up', 'Higher highs and higher lows'], ['Trending down', 'Lower highs and lower lows'], ['Range', 'Price stuck between two levels'],
  ['At a key level', 'Price is sitting on a level you marked'], ['Gap at the open', 'Opened far from last close'], ['Big news today', 'A red-folder event is on the calendar'],
];
const CTRL = [['Buyers', 'Expect higher prices'], ['Sellers', 'Expect lower prices'], ['Nobody yet', 'Balanced, wait for the open']];
const MAXT = ['1', '2', '3'], RISK = ['0.25', '0.5', '1'], MIND = ['Calm', 'Sharp', 'Tired', 'Unsure', 'Eager'];
const MARKET = [['A', 'Yes, Plan A'], ['B', 'Yes, Plan B'], ['none', 'Neither']];
const ENTRY = [['ontime', 'On time'], ['late', 'Late'], ['early', 'Too early'], ['missed', 'Missed it'], ['none', 'No trade, by plan']];
const MANAGE = [['yes', 'Yes'], ['moved', 'Moved my stop'], ['closed', 'Closed early']];
const RULES = [['yes', 'Yes'], ['off', 'Took a trade off plan'], ['over', 'Too many trades']];
const VERDICT = {
  good: ['Disciplined', 'Good plan, and you followed it.', 'You planned it and you did it.', 'That is the whole job. Do the same tomorrow.'],
  slow: ['Good plan, slow hand', 'The read was right, the click was not.', 'You read it right.', 'The click was late.'],
  fix: ['Fix the plan', 'You followed a plan that did not play out.', 'You followed your plan.', 'The plan needs work.'],
  reset: ['Reset', 'The read was off and so was the trading.', 'A day to learn from.', 'Plan smaller tomorrow.'],
};

const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n);
const num = (v) => { const n = Number(String(v ?? '').replace(',', '.').trim()); return String(v ?? '').trim() !== '' && Number.isFinite(n) && n > 0 ? n : null; };
const parse = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch (e) { return d; } };
const pick = (v, list) => (list.some((x) => (Array.isArray(x) ? x[0] : x) === v) ? v : '');
const fmt = (v) => (v == null ? '' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 5 }));
const money = (v, cur = '') => (v == null ? '-' : `${v < 0 ? '−' : '+'}${cur === 'USD' || !cur ? '$' : ''}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur && cur !== 'USD' ? ' ' + esc(cur) : ''}`);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const dayName = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortDay = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

// a plan leg {idea, e, s, t} -> side and reward : risk
function leg(p) {
  if (!p || p.e == null || p.s == null) return { side: '', rr: null };
  const side = p.s > p.e ? 'SELL' : p.s < p.e ? 'BUY' : '';
  const rr = p.t != null && p.e !== p.s ? Math.abs(p.t - p.e) / Math.abs(p.e - p.s) : null;
  return { side, rr: rr && Number.isFinite(rr) ? Math.round(rr * 10) / 10 : null };
}

// which plan a trade belongs to: same direction, entry within one stop-distance of the planned entry
const symKey = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const sameSym = (a, b) => { const x = symKey(a), y = symKey(b); return !x || !y || x.startsWith(y) || y.startsWith(x); };
function tagTrade(t, plan) {
  if (!sameSym(t.symbol, plan.symbol)) return { k: '', note: `not ${plan.symbol}, the market you planned`, late: false, other: true };
  for (const k of ['a', 'b']) {
    const p = plan[k]; const l = leg(p);
    if (!l.side || l.side !== t.side || t.entry == null) continue;
    const risk = Math.abs(p.e - p.s);
    if (Math.abs(t.entry - p.e) > risk * 1.25) continue;
    const dir = l.side === 'BUY' ? 1 : -1, worse = (t.entry - p.e) * dir;   // > 0 = a worse price than planned
    const off = risk ? worse / risk : 0;
    return { k: k.toUpperCase(), note: off > 0.15 ? `${fmt(Math.abs(t.entry - p.e))} ${l.side === 'BUY' ? 'above' : 'below'} your entry` : off < -0.15 ? 'better than your entry' : 'at your entry', late: off > 0.15 };
  }
  return { k: '', note: 'no Plan A or Plan B level near', late: false };
}

// Plan score and Execution score from the four checks (plus what the journal saw)
function score(plan, trades) {
  const r = plan.review || {};
  if (!r.market) return null;
  const pl = r.market === 'A' ? 90 : r.market === 'B' ? 75 : 25;
  let ex = 100;
  ex -= { ontime: 0, none: 0, late: 25, early: 20, missed: 30 }[r.entry] ?? 0;
  ex -= { yes: 0, moved: 20, closed: 15 }[r.manage] ?? 0;
  ex -= { yes: 0, off: 20, over: 20 }[r.rules] ?? 0;
  const offPlan = trades.filter((t) => !t.tag.k).length;
  if (offPlan && r.rules === 'yes') ex -= 10 * offPlan;
  const max = Number(plan.rules.max) || 0;
  if (max && trades.length > max && r.rules !== 'over') ex -= 10;
  ex = Math.max(5, Math.min(100, ex));
  const v = pl >= 60 ? (ex >= 60 ? 'good' : 'slow') : (ex >= 60 ? 'fix' : 'reset');
  return { plan: pl, exec: ex, v };
}

module.exports = (app, { db, page, flash, requireUser, requireAdmin }) => {
  db.exec(`CREATE TABLE IF NOT EXISTS day_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day TEXT NOT NULL,                                  -- broker day, YYYY-MM-DD (same clock as journal_trades)
      symbol TEXT NOT NULL DEFAULT '',
      read TEXT NOT NULL DEFAULT '[]', ctrl TEXT NOT NULL DEFAULT '', expect TEXT NOT NULL DEFAULT '',
      a TEXT NOT NULL DEFAULT '{}', b TEXT NOT NULL DEFAULT '{}', rules TEXT NOT NULL DEFAULT '{}',
      chart BLOB, chart_bytes INTEGER NOT NULL DEFAULT 0,
      saved_at TEXT,                                      -- broker clock when the pre-market plan was saved
      review TEXT NOT NULL DEFAULT '{}', reviewed_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_id, day))`);
  db.exec(`CREATE TABLE IF NOT EXISTS day_plan_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT, plan_id INTEGER NOT NULL, author_id INTEGER NOT NULL, by_mentor INTEGER NOT NULL DEFAULT 0,
      body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_day_plan_notes ON day_plan_notes(plan_id)');

  const student = (u) => !!(u && (u.student || u.mentor_plan || u.is_admin));
  const today = (u) => TP.brokerNow(u.ny_offset ?? NY_DEFAULT).slice(0, 10);
  const nowB = (u) => TP.brokerNow(u.ny_offset ?? NY_DEFAULT);
  const journalOnly = (req, res, next) => (req.hasJournal ? next() : res.redirect('/journal'));
  const load = (row) => row && { ...row, read: parse(row.read, []), a: parse(row.a, {}), b: parse(row.b, {}), rules: parse(row.rules, {}), review: parse(row.review, {}), hasChart: !!row.chart_bytes };
  const getPlan = (uid, day) => load(db.prepare('SELECT id, user_id, day, symbol, read, ctrl, expect, a, b, rules, chart_bytes, saved_at, review, reviewed_at FROM day_plans WHERE user_id = ? AND day = ?').get(uid, day));
  const ensure = (uid, day) => { db.prepare('INSERT OR IGNORE INTO day_plans (user_id, day) VALUES (?, ?)').run(uid, day); return db.prepare('SELECT id FROM day_plans WHERE user_id = ? AND day = ?').get(uid, day).id; };
  const tradesOf = (uid, day, plan) => db.prepare(`SELECT id, symbol, side, entry, exit, sl, tp, lots, net, r, currency, open_time, close_time FROM journal_trades
      WHERE user_id = ? AND substr(open_time, 1, 10) = ? ORDER BY open_time`).all(uid, day)
    .map((t) => ({ ...t, tag: plan ? tagTrade(t, plan) : { k: '', note: '' } }));
  // locked = a trade opened after the plan was saved (Plan A / B can't be rewritten after the fact)
  const norm = (v) => String(v || '').replace('T', ' ').slice(0, 16);
  const lockedAt = (plan, trades) => (plan && plan.saved_at ? norm((trades.find((t) => norm(t.open_time) >= norm(plan.saved_at)) || {}).open_time) || null : null);
  const notesOf = (pid) => db.prepare('SELECT n.*, u.name, u.email FROM day_plan_notes n LEFT JOIN users u ON u.id = n.author_id WHERE plan_id = ? ORDER BY n.id').all(pid);

  // ---------- small pieces of markup ----------
  const I = {
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M9 7h8v8"/></svg>',
    dn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7l10 10M17 9v8H9"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
    pic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="16" cy="9" r="1.6"/></svg>',
  };
  const chips = (name, list, val, multi) => `<div class="dp-chips">${list.map(([v, l, hint]) => {
    const on = multi ? (val || []).includes(v) : val === v;
    return `<label class="dp-chip"${hint ? ` data-hint="${esc(hint)}"` : ''}><input type="${multi ? 'checkbox' : 'radio'}" name="${name}" value="${esc(v)}"${on ? ' checked' : ''}><span>${esc(l)}</span></label>`;
  }).join('')}</div>`;
  const ring = (v, label, sub) => `<div class="dp-ring"><div class="dp-dial${v < 60 ? ' low' : ''}" style="--v:${v}"><b>${v}</b><small>of 100</small></div><b>${label}</b><small>${sub}</small></div>`;
  const rrText = (p) => { const l = leg(p); return l.rr ? `1 : ${l.rr}` : ''; };
  const legLine = (p) => { const l = leg(p); return l.side ? `${l.side === 'BUY' ? 'Buy' : 'Sell'} ${fmt(p.e)}${p.t != null ? ` · target ${fmt(p.t)}` : ''}${l.rr ? ` · 1 : ${l.rr}` : ''}` : (p.idea ? clean(p.idea, 60) : ''); };
  const discordText = (u, plan) => {
    const lines = [`**${u.name || 'Day plan'} · Day plan · ${shortDay(plan.day)}${plan.symbol ? ' · ' + plan.symbol : ''}**`];
    if (plan.read.length) lines.push('Read: ' + plan.read.join(' · '));
    if (plan.ctrl) lines.push(`In control: ${plan.ctrl}${plan.rules.mind ? ' · feeling ' + plan.rules.mind.toLowerCase() : ''}`);
    if (plan.expect) lines.push('Expect: ' + plan.expect);
    for (const k of ['a', 'b']) { const p = plan[k] || {}; const l = leg(p); if (p.idea || l.side) lines.push(`**Plan ${k.toUpperCase()}** ${p.idea || ''}${l.side ? ` (${l.side === 'BUY' ? 'buy' : 'sell'} ${fmt(p.e)} · stop ${fmt(p.s)}${p.t != null ? ' · target ' + fmt(p.t) : ''}${l.rr ? ' · 1:' + l.rr : ''})` : ''}`); }
    if (plan.rules.max || plan.rules.risk) lines.push(`Rules: ${plan.rules.max ? 'max ' + plan.rules.max + ' trade' + (plan.rules.max === '1' ? '' : 's') : ''}${plan.rules.risk ? ' · ' + plan.rules.risk + '% risk' : ''}`);
    return lines.join('\n');
  };

  // the plan levels and the day's trades drawn to scale (SVG, no chart data needed)
  function ladder(plan, trades) {
    const lv = [];
    const add = (v, label, cls) => { if (v != null) lv.push({ v, label, cls }); };
    add(plan.a.e, `Plan A ${leg(plan.a).side === 'BUY' ? 'buy' : 'sell'} ${fmt(plan.a.e)}`, 'a'); add(plan.a.s, `A stop ${fmt(plan.a.s)}`, 'as'); add(plan.a.t, `A target ${fmt(plan.a.t)}`, 'at');
    add(plan.b.e, `Plan B ${leg(plan.b).side === 'BUY' ? 'buy' : 'sell'} ${fmt(plan.b.e)}`, 'b'); add(plan.b.t, `B target ${fmt(plan.b.t)}`, 'bt');
    const pts = trades.filter((t) => t.entry != null && !t.tag.other);
    const all = lv.map((x) => x.v).concat(pts.flatMap((t) => [t.entry, t.exit].filter((v) => v != null)));
    if (all.length < 2) return '';
    let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo || hi * 0.001) * 0.12; lo -= pad; hi += pad;
    const W = 1000, H = 420, L = 8, R = W - 8, T = 24, B = H - 24;
    const Y = (v) => T + (hi - v) / (hi - lo) * (B - T);
    const mins = (s) => { const m = /(\d{2}):(\d{2})/.exec(String(s || '').slice(11)); return m ? +m[1] * 60 + +m[2] : null; };
    const tm = pts.flatMap((t) => [mins(t.open_time), mins(t.close_time)]).filter((v) => v != null);
    const t0 = tm.length ? Math.min(...tm) - 20 : 0, t1 = tm.length ? Math.max(...tm) + 20 : 1;
    const X = (s, i) => { const m = mins(s); return m == null || t1 === t0 ? L + 180 + i * 120 : L + 180 + (m - t0) / (t1 - t0) * (R - L - 220); };
    let svg = '';
    const z = (e, t, cls) => { if (e == null || t == null) return; const y1 = Math.min(Y(e), Y(t)), y2 = Math.max(Y(e), Y(t)); svg += `<rect x="${L}" y="${y1.toFixed(1)}" width="${R - L}" height="${(y2 - y1).toFixed(1)}" class="z${cls}"/>`; };
    z(plan.a.e, plan.a.t, 'a'); z(plan.a.e, plan.a.s, 's');
    lv.forEach((x) => { const right = x.cls[0] === 'b' || x.cls === 'as'; svg += `<line x1="${L}" x2="${R}" y1="${Y(x.v).toFixed(1)}" y2="${Y(x.v).toFixed(1)}" class="l${x.cls}"/><text x="${right ? R - 6 : L + 6}" y="${(Y(x.v) + (x.cls === 'as' ? 20 : -7)).toFixed(1)}" text-anchor="${right ? 'end' : 'start'}" class="t${x.cls}">${esc(x.label)}</text>`; });
    pts.forEach((t, i) => {
      const x1 = X(t.open_time, i), y1 = Y(t.entry), x2 = t.exit != null ? X(t.close_time, i + 0.6) : x1, y2 = t.exit != null ? Y(t.exit) : y1;
      const c = t.tag.k ? 'in' : 'off';
      svg += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="tr ${c}"/><circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="7" class="en ${c}"/>${t.exit != null ? `<circle cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="5" class="ex"/>` : ''}
        <text x="${(x1 + 12).toFixed(1)}" y="${(y1 + 22).toFixed(1)}" class="tl">${t.side === 'BUY' ? 'Bought' : 'Sold'} ${esc(fmt(t.entry))}</text>`;
    });
    return `<svg class="dp-ladder" viewBox="0 0 ${W} ${H}" role="img" aria-label="Your plan levels and today's trades, to scale">${svg}</svg>`;
  }

  // ---------- member pages ----------
  function head(req, day, tab) {
    const t = today(req.user);
    const q = (k) => `/journal/day?tab=${k}${day !== t ? '&d=' + day : ''}`;
    const prev = new Date(Date.parse(day + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10), next = new Date(Date.parse(day + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
    return `<div class="dp-top">
      <div class="dp-days"><a class="dp-arrow" href="/journal/day?tab=${tab}&d=${prev}" aria-label="Day before">‹</a><span>${day === t ? 'Today · ' : ''}${esc(dayName(day))}</span>${day < t ? `<a class="dp-arrow" href="/journal/day?tab=${tab}&d=${next}" aria-label="Next day">›</a>` : ''}</div>
      <nav class="dp-seg" aria-label="Day plan"><a href="/journal/day?d=${day}">Calendar</a><a href="${q('pre')}"${tab === 'pre' ? ' class="on" aria-current="page"' : ''}>Pre-market</a><a href="${q('post')}"${tab === 'post' ? ' class="on" aria-current="page"' : ''}>Post-market</a><a href="/journal/day?tab=history"${tab === 'history' ? ' class="on" aria-current="page"' : ''}>History</a></nav>
    </div>`;
  }

  app.get('/journal/day', requireUser, journalOnly, (req, res) => {
    const u = req.user, t = today(u);
    const day = isDay(req.query.d) && req.query.d <= t ? req.query.d : t;
    const plan = getPlan(u.id, day);
    const tab = ['pre', 'post', 'history'].includes(req.query.tab) ? req.query.tab : (plan && plan.saved_at ? 'post' : 'pre');
    const body = tab === 'history' ? history(u) : tab === 'post' ? post(u, day, plan) : pre(u, day, plan);
    page(req, res, 'Day plan', `<link rel="stylesheet" href="/dayplan.css"><div class="dp">${head(req, day, tab)}${body}</div><script src="/dayplan.js" defer></script>`);
  });

  function pre(u, day, plan) {
    const p = plan || { read: [], a: {}, b: {}, rules: {}, ctrl: '', expect: '', symbol: '' };
    const trades = tradesOf(u.id, day, plan);
    const locked = lockedAt(plan, trades);
    const READ = student(u) ? READ_STUDENT : READ_ALL;
    const syms = db.prepare('SELECT symbol, COUNT(*) AS n FROM journal_trades WHERE user_id = ? GROUP BY symbol ORDER BY n DESC LIMIT 4').all(u.id).map((r) => r.symbol);
    const lastSym = db.prepare("SELECT symbol FROM day_plans WHERE user_id = ? AND symbol != '' ORDER BY day DESC LIMIT 1").get(u.id)?.symbol;
    const sym = p.symbol || lastSym || syms[0] || 'XAUUSD';
    const quick = [...new Set([sym, ...syms, 'XAUUSD', 'NAS100'])].slice(0, 5);
    const legForm = (k, l) => {
      const v = p[k] || {}, ro = locked ? ' readonly' : '';
      return `<textarea name="${k}_idea" rows="2" maxlength="400" class="dp-idea" placeholder="${k === 'a' ? 'e.g. Sell the retest of the level after a failed push back up.' : 'e.g. If price holds above, buy the pullback and aim for the high.'}"${ro}>${esc(v.idea || '')}</textarea>
        <div class="dp-levels" data-leg="${k}">
          <label class="dp-lvl"><span>Entry</span><input name="${k}_e" inputmode="decimal" value="${v.e ?? ''}" autocomplete="off"${ro}></label>
          <label class="dp-lvl"><span>Stop</span><input name="${k}_s" inputmode="decimal" value="${v.s ?? ''}" autocomplete="off"${ro}></label>
          <label class="dp-lvl"><span>Target</span><input name="${k}_t" inputmode="decimal" value="${v.t ?? ''}" autocomplete="off"${ro}></label>
          <div class="dp-lvl rr"><span>Risk : reward</span><b data-rr="${k}">${rrText(v) || '-'}</b></div>
        </div>
        <p class="dp-hint">${l}</p>`;
    };
    const steps = [
      ['Chart', "Drop today's chart.", `<div class="dp-drop${p.hasChart ? ' has' : ''}" data-drop tabindex="0" role="button" aria-label="Add a chart screenshot">
          <img data-shot alt="Your chart screenshot"${p.hasChart ? ` src="/journal/day/chart/${plan.id}.jpg?v=${esc(plan.saved_at || '')}"` : ''}>
          <div class="dp-drop-empty">${I.pic}<b>Paste, drop or tap to add a screenshot</b><small>One picture of the chart you are trading today</small></div>
          <input type="file" accept="image/*" data-file hidden></div>
        <label class="dp-sym"><span>Pair</span><input name="symbol" value="${esc(sym)}" maxlength="20" list="dp-syms" class="up"></label>
        <datalist id="dp-syms">${quick.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
        <p class="dp-hint" data-shot-msg>Optional. It is only shown to you${student(u) ? ' and your mentor' : ''}.</p>`, () => (p.hasChart ? '<img class="dp-thumb" data-rec-shot alt="">' : '')],
      ['Market read', 'What is the market telling you?', `${chips('read', READ.map(([v, h]) => [v, v, h]), p.read, true)}<p class="dp-hint" data-hint-out>Pick all that fit.</p>
        <label class="dp-txt"><span>What do you expect today?</span><textarea name="expect" rows="2" maxlength="400" placeholder="e.g. If we stay under the level, I expect a push down to the low.">${esc(p.expect)}</textarea></label>`],
      ['In control', 'Who is in control going in?', `<div class="dp-ctrl">${CTRL.map(([v, h], i) => `<label class="dp-card"><input type="radio" name="ctrl" value="${v}"${p.ctrl === v ? ' checked' : ''}><svg viewBox="0 0 120 40" aria-hidden="true"><path d="${['M2 34 C20 30 26 22 40 24 S60 14 74 16 S100 6 118 4', 'M2 6 C20 10 26 18 40 16 S60 26 74 24 S100 34 118 36', 'M2 20 C14 10 26 30 40 20 S64 10 76 22 S100 30 118 20'][i]}"/></svg><b>${v}</b><small>${h}</small></label>`).join('')}</div>`],
      ['Plan A', 'Plan A. What is the main idea?', legForm('a', 'Write it so future you can check it. The risk : reward works itself out.')],
      ['Plan B', 'Plan B. What if you are wrong?', legForm('b', 'Plan B is what keeps you calm when Plan A fails.')],
      ['Rules and mind', 'Your rules and how you feel.', `<div class="dp-lbl">Most trades today</div>${chips('max', MAXT.map((v) => [v, `${v} trade${v === '1' ? '' : 's'}`]), p.rules.max || '2')}
        <div class="dp-lbl">Risk per trade</div>${chips('risk', RISK.map((v) => [v, v + '%']), p.rules.risk || '0.5')}
        <div class="dp-lbl">How do you feel?</div>${chips('mind', MIND.map((v) => [v, v, { Calm: 'Good. Trade what you wrote, nothing else.', Sharp: 'Good. Stay with the plan, not the excitement.', Tired: 'Tired? Half size, or watch only.', Unsure: 'Unsure days: wait for Plan A exactly, or sit out.', Eager: 'Eager days are when most off-plan trades happen. Keep to your number.' }[v]]), p.rules.mind || '')}
        <p class="dp-hint" data-hint-out></p>`],
    ];
    return `${locked ? `<p class="dp-locked">${I.lock}Plan A and Plan B locked at ${esc(locked.slice(11, 16))}, when your first trade opened. You can still add notes.</p>` : ''}
    <form method="post" action="/journal/day" class="dp-flow" id="dp-flow" autocomplete="off">
      <input type="hidden" name="d" value="${day}">
      <aside class="dp-record" aria-label="Your plan so far"><h4>${day === today(u) ? "Today's plan" : 'Plan'} · ${esc(shortDay(day))}</h4>
        ${steps.map(([k], i) => `<div class="dp-rec" data-rec="${i}"><span>${k}</span><b></b></div>`).join('')}</aside>
      <div class="dp-q">
        <button type="button" class="dp-back" data-back>‹ Back</button>
        <div class="dp-bar" aria-hidden="true">${steps.map(() => '<i></i>').join('')}</div>
        ${steps.map(([k, q, html], i) => `<section class="dp-step" data-step="${i}"><div class="dp-eyebrow">Step ${i + 1} of ${steps.length} · ${k}</div><h2>${q}</h2>${html}</section>`).join('')}
        <div class="dp-cta"><button type="button" class="dp-white" data-next>Continue ${I.arrow}</button><button class="dp-white" data-save>${plan && plan.saved_at ? 'Save changes' : 'Save my plan'} ${I.arrow}</button><button type="button" class="dp-link" data-skip>Skip this</button></div>
      </div>
    </form>`;
  }

  function post(u, day, plan) {
    if (!plan || !plan.saved_at) {
      return `<section class="dp-empty"><div class="dp-eyebrow">${esc(dayName(day))}</div><h2>No plan for this day yet.</h2>
        <p>Write a pre-market plan first. After the session, come back here to check it against what you did.</p>
        <a class="dp-white" href="/journal/day?tab=pre${day !== today(u) ? '&d=' + day : ''}">Write the plan ${I.arrow}</a></section>`;
    }
    const trades = tradesOf(u.id, day, plan);
    const sc = score(plan, trades);
    const r = plan.review || {};
    const net = trades.reduce((a, t) => a + (t.net || 0), 0), rSum = trades.reduce((a, t) => a + (t.r || 0), 0), cur = (trades[0] || {}).currency || '';
    const V = sc ? VERDICT[sc.v] : null;
    const planR = r.market === 'A' ? leg(plan.a).rr : r.market === 'B' ? leg(plan.b).rr : null;
    const notes = notesOf(plan.id);
    const late = trades.find((t) => t.tag.late);
    const sub = !sc ? `${trades.length ? `${trades.length} trade${trades.length === 1 ? '' : 's'} today.` : 'No trades yet today.'} Answer the four checks below to see how the plan and the trading went.`
      : [r.market === 'none' ? 'Price did not do what Plan A or Plan B said.' : `Price did what Plan ${r.market} said.`,
        r.entry === 'late' ? (late ? `You entered ${late.tag.note}.` : 'You entered late.') : r.entry === 'missed' ? 'You missed the entry.' : r.entry === 'early' ? 'You went in too early.' : r.entry === 'ontime' ? 'You took your entry on time.' : '',
        r.manage === 'moved' ? 'You moved your stop.' : r.manage === 'closed' ? 'You closed early.' : '',
        r.rules === 'off' ? 'You took a trade that was not in your plan.' : r.rules === 'over' ? 'You took more trades than your plan allowed.' : ''].filter(Boolean).join(' ');
    // this month: one square per weekday, coloured by the verdict
    const mStart = day.slice(0, 8) + '01';
    const monthRows = Object.fromEntries(db.prepare("SELECT id, day, review, saved_at FROM day_plans WHERE user_id = ? AND day >= ? AND day <= ? AND saved_at IS NOT NULL").all(u.id, mStart, day.slice(0, 8) + '31')
      .map((x) => [x.day, x]));
    const first = new Date(mStart + 'T12:00:00Z'), lead = (first.getUTCDay() + 6) % 7, dim = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    let cells = '<i class="pad"></i>'.repeat(lead);
    for (let d = 1; d <= dim; d++) {
      const ds = mStart.slice(0, 8) + String(d).padStart(2, '0'), wd = (lead + d - 1) % 7, row = monthRows[ds];
      let c = '';
      if (row) { const rv = parse(row.review, {}); const s2 = rv.market ? score({ review: rv, rules: {} }, []) : null; c = s2 ? (s2.v === 'good' ? 'f' : s2.v === 'slow' ? 'l' : 'o') : 'p'; }
      if (wd > 4 && !row) c = 'we';
      cells += `<a class="${c}${ds === day ? ' now' : ''}" href="/journal/day?tab=post&d=${ds}" aria-label="${ds}">${d}</a>`;
    }
    const tRows = trades.map((t) => `<div class="dp-tr"><span class="dp-ico">${t.side === 'BUY' ? I.up : I.dn}</span>
        <div><b>${esc(t.symbol)} ${t.side === 'BUY' ? 'buy' : 'sell'}<span class="dp-badge${t.tag.k ? '' : ' off'}">${t.tag.k ? `Plan ${t.tag.k}${t.tag.late ? ' · late' : ''}` : 'Not in plan'}</span></b><small>${esc(String(t.open_time || '').slice(11, 16))} · ${esc(t.tag.note)}</small></div>
        <a class="dp-r" href="/journal/${t.id}"><b class="${t.net > 0 ? 'pos' : t.net < 0 ? 'neg' : ''}">${money(t.net, t.currency)}</b>${t.r != null ? `<small>${t.r > 0 ? '+' : ''}${(+t.r).toFixed(1)}R</small>` : ''}</a></div>`).join('');
    const q = (name, label, list) => `<div class="dp-ck"><span>${label}</span>${chips(name, list, r[name])}</div>`;
    const lad = ladder(plan, trades);
    return `<div class="dp-hero">
      <div><div class="dp-eyebrow">Day review · ${esc(shortDay(day))}${plan.symbol ? ' · ' + esc(plan.symbol) : ''}</div>
        <h2>${V ? `${V[2]} <span>${V[3]}</span>` : 'How did the plan go? <span>Four quick checks.</span>'}</h2>
        <p>${esc(sub)}</p></div>
      ${sc ? `<div class="dp-rings">${ring(sc.plan, 'Plan', 'Where you said it would go')}${ring(sc.exec, 'Execution', 'How you followed it')}</div>` : ''}
    </div>
    <div class="dp-grid2">
      <section class="dp-panel grain"><div class="dp-ph"><span class="dp-lbl">Your plan vs your trades</span><span class="dp-legend"><i class="a"></i>Plan A<i class="b"></i>Plan B<i class="w"></i>Your trades</span></div>
        ${lad || (plan.hasChart ? '' : '<p class="dp-muted">Add entry, stop and target to Plan A to see your trades against it.</p>')}
        ${plan.hasChart ? `<details class="dp-shot"${lad ? '' : ' open'}><summary>Your pre-market chart</summary><img src="/journal/day/chart/${plan.id}.jpg" alt="Pre-market chart" loading="lazy"></details>` : ''}
        <div class="dp-trs">${tRows || '<p class="dp-muted">No trades on this day. If your plan said wait, that counts as following it.</p>'}</div>
        ${trades.length ? `<div class="dp-sum"><span>Day</span><b class="${net > 0 ? 'pos' : net < 0 ? 'neg' : ''}">${money(net, cur)}</b><small>${rSum > 0 ? '+' : ''}${rSum.toFixed(1)}R</small></div>` : ''}
      </section>
      <form method="post" action="/journal/day/review" class="dp-panel dp-checks"><input type="hidden" name="d" value="${day}">
        <span class="dp-lbl">Four quick checks</span>
        ${q('market', 'Did the market do what you planned?', MARKET)}
        ${q('entry', 'Did you take your entry on time?', ENTRY)}
        ${q('manage', 'Did you manage it like the plan?', MANAGE)}
        ${q('rules', 'Did you keep your rules?', RULES)}
        <label class="dp-txt"><span>One lesson for tomorrow</span><textarea name="lesson" rows="2" maxlength="400" placeholder="e.g. Put a limit order at the plan price, then step away.">${esc(r.lesson || '')}</textarea></label>
        <button class="dp-white">${sc ? 'Update review' : 'Save review'} ${I.arrow}</button>
      </form>
    </div>
    <div class="dp-row3">
      <section class="dp-panel"><span class="dp-lbl">${planR ? 'What the plan was worth' : 'Your day'}</span>
        <div class="dp-big">${planR ? `+${planR}R <small>planned</small>` : trades.length ? `${rSum > 0 ? '+' : ''}${rSum.toFixed(1)}R <small>taken</small>` : '0 <small>trades</small>'}</div>
        <p class="dp-muted">${planR ? `You took ${rSum > 0 ? '+' : ''}${rSum.toFixed(1)}R of it.${rSum < planR - 0.3 ? ' The gap is what execution costs you.' : ' You got what the plan offered.'}` : 'Check Plan A or Plan B above when price did what you said.'}</p></section>
      <section class="dp-panel"><span class="dp-lbl">Where you stand today</span>
        <div class="dp-quad">${['slow', 'good', 'fix', 'reset'].map((k) => `<div class="${sc && sc.v === k ? 'you' : ''}"><b>${VERDICT[k][0]}</b>${VERDICT[k][1]}</div>`).join('')}</div></section>
      <section class="dp-panel grain"><span class="dp-lbl">Planned days this month</span>
        <div class="dp-month"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span>${cells}</div>
        <div class="dp-key"><span><i class="f"></i>Followed</span><span><i class="l"></i>Good plan, slow hand</span><span><i class="p"></i>Planned</span></div></section>
    </div>
    <section class="dp-panel dp-notes"><div class="dp-ph"><span class="dp-lbl">${student(u) ? 'Notes with your mentor' : 'Notes'}</span>
      <button type="button" class="dp-ghost" data-copy="dp-discord">${I.copy}Copy for Discord</button></div>
      <textarea id="dp-discord" hidden>${esc(discordText(u, plan) + (sc ? `\nReview: Plan ${sc.plan} · Execution ${sc.exec} · ${VERDICT[sc.v][0]}${r.lesson ? '\nLesson: ' + r.lesson : ''}` : ''))}</textarea>
      <div class="dp-thread">${notes.map((n) => `<div class="dp-bubble${n.by_mentor ? '' : ' me'}"><small>${n.by_mentor ? 'Mentor' : 'You'} · ${esc(String(n.created_at).slice(5, 16).replace('-', '/'))}</small>${esc(n.body).replace(/\n/g, '<br>')}</div>`).join('') || '<p class="dp-muted">Nothing yet. Write a note to yourself, or your mentor will reply here.</p>'}</div>
      <form method="post" action="/journal/day/${plan.id}/note" class="dp-write"><input name="body" maxlength="1000" placeholder="Write a note…" required aria-label="Note"><button class="dp-white">Send</button></form>
    </section>`;
  }

  function history(u) {
    const rows = db.prepare("SELECT id, day, symbol, a, review, saved_at FROM day_plans WHERE user_id = ? AND saved_at IS NOT NULL ORDER BY day DESC LIMIT 90").all(u.id);
    if (!rows.length) return `<section class="dp-empty"><h2>Your plans show here.</h2><p>Write your first pre-market plan and it starts a streak.</p><a class="dp-white" href="/journal/day?tab=pre">Write today's plan ${I.arrow}</a></section>`;
    const counts = { good: 0, slow: 0, fix: 0, reset: 0, open: 0 };
    const list = rows.map((x) => {
      const rv = parse(x.review, {}), s = rv.market ? score({ review: rv, rules: {} }, []) : null;
      counts[s ? s.v : 'open']++;
      return `<a class="dp-hrow" href="/journal/day?tab=post&d=${x.day}"><span class="dp-hday">${esc(shortDay(x.day))}</span><span>${esc(x.symbol || '')}<small>${esc(legLine(parse(x.a, {})))}</small></span>
        <span class="dp-badge${s ? (s.v === 'good' ? ' w' : '') : ' off'}">${s ? VERDICT[s.v][0] : 'Not reviewed'}</span>${s ? `<span class="dp-hs">${s.plan} · ${s.exec}</span>` : '<span class="dp-hs"></span>'}</a>`;
    }).join('');
    const reviewed = rows.length - counts.open;
    return `<div class="dp-hero"><div><div class="dp-eyebrow">Last ${rows.length} planned day${rows.length === 1 ? '' : 's'}</div>
      <h2>${reviewed ? `${Math.round(counts.slow / reviewed * 100)}% <span>of your reviewed days were good plans with a slow hand.</span>` : `${rows.length} plan${rows.length === 1 ? '' : 's'} written. <span>Review them after the session.</span>`}</h2></div></div>
      <div class="dp-row4">${[['good', 'Disciplined'], ['slow', 'Good plan, slow hand'], ['fix', 'Fix the plan'], ['reset', 'Reset']].map(([k, l]) => `<div class="dp-panel"><span class="dp-lbl">${l}</span><div class="dp-big">${counts[k]}</div></div>`).join('')}</div>
      <section class="dp-panel dp-hist">${list}</section>`;
  }

  // ---------- saving ----------
  app.post('/journal/day', requireUser, journalOnly, (req, res) => {
    const u = req.user, b = req.body || {}, t = today(u);
    const day = isDay(b.d) && b.d <= t ? b.d : t;
    const old = getPlan(u.id, day);
    const READ = (student(u) ? READ_STUDENT : READ_ALL).map((x) => x[0]);
    const legOf = (k) => ({ idea: clean(b[k + '_idea'], 400), e: num(b[k + '_e']), s: num(b[k + '_s']), t: num(b[k + '_t']) });
    let a = legOf('a'), bb = legOf('b');
    if (old && lockedAt(old, tradesOf(u.id, day, old))) { a = old.a; bb = old.b; }
    const read = [].concat(b.read || []).map(String).filter((v) => READ.includes(v)).slice(0, 12);
    const rules = { max: pick(String(b.max || ''), MAXT), risk: pick(String(b.risk || ''), RISK), mind: pick(String(b.mind || ''), MIND) };
    const symbol = clean(b.symbol, 20).toUpperCase().replace(/[^A-Z0-9._#-]/g, '');
    ensure(u.id, day);
    db.prepare(`UPDATE day_plans SET symbol = ?, read = ?, ctrl = ?, expect = ?, a = ?, b = ?, rules = ?, saved_at = COALESCE(saved_at, ?), updated_at = datetime('now') WHERE user_id = ? AND day = ?`)
      .run(symbol, JSON.stringify(read), pick(String(b.ctrl || ''), CTRL), clean(b.expect, 400), JSON.stringify(a), JSON.stringify(bb), JSON.stringify(rules), nowB(u), u.id, day);
    flash(req, 'ok', old && old.saved_at ? 'Plan updated.' : 'Plan saved. Come back after the session for the review.');
    res.redirect(`/journal/day?tab=post${day !== t ? '&d=' + day : ''}`);
  });

  app.post('/journal/day/review', requireUser, journalOnly, (req, res) => {
    const u = req.user, b = req.body || {}, t = today(u);
    const day = isDay(b.d) && b.d <= t ? b.d : t;
    const plan = getPlan(u.id, day);
    if (!plan || !plan.saved_at) return res.redirect('/journal/day?tab=pre');
    const rv = { market: pick(String(b.market || ''), MARKET), entry: pick(String(b.entry || ''), ENTRY), manage: pick(String(b.manage || ''), MANAGE), rules: pick(String(b.rules || ''), RULES), lesson: clean(b.lesson, 400) };
    db.prepare("UPDATE day_plans SET review = ?, reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(rv), plan.id);
    if (!rv.market) flash(req, 'ok', 'Saved. Pick an answer for "Did the market do what you planned?" to see your scores.');
    res.redirect(`/journal/day?tab=post${day !== t ? '&d=' + day : ''}`);
  });

  // chart screenshot: JPEG already shrunk in the browser
  app.post('/journal/day/chart', requireUser, journalOnly, express.raw({ type: 'image/jpeg', limit: '2mb' }), (req, res) => {
    const u = req.user, t = today(u), day = isDay(req.query.d) && req.query.d <= t ? req.query.d : t, b = req.body;
    if (!Buffer.isBuffer(b) || b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8) return res.status(400).json({ error: 'That is not a picture.' });
    const used = db.prepare('SELECT COUNT(*) AS n FROM day_plans WHERE user_id = ? AND chart_bytes > 0 AND day != ?').get(u.id, day).n;
    if (used >= CAP) {   // keep the newest: drop the oldest chart
      db.prepare("UPDATE day_plans SET chart = NULL, chart_bytes = 0 WHERE id = (SELECT id FROM day_plans WHERE user_id = ? AND chart_bytes > 0 ORDER BY day LIMIT 1)").run(u.id);
    }
    const id = ensure(u.id, day);
    db.prepare("UPDATE day_plans SET chart = ?, chart_bytes = ?, updated_at = datetime('now') WHERE id = ?").run(b, b.length, id);
    res.json({ ok: true, url: `/journal/day/chart/${id}.jpg?v=${Date.now()}` });
  });
  app.get('/journal/day/chart/:id.jpg', requireUser, (req, res) => {
    const r = db.prepare('SELECT user_id, chart FROM day_plans WHERE id = ?').get(Number(req.params.id) || 0);
    if (!r || !r.chart || (r.user_id !== req.user.id && !req.user.is_admin)) return res.status(404).end();
    res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' }).send(r.chart);
  });

  // notes on a plan: the member, or the mentor (admin)
  app.post('/journal/day/:id/note', requireUser, (req, res) => {
    const p = db.prepare('SELECT id, user_id, day FROM day_plans WHERE id = ?').get(Number(req.params.id) || 0);
    const body = clean(req.body && req.body.body, 1000);
    if (!p || (p.user_id !== req.user.id && !req.user.is_admin)) return res.status(404).send('Not found');
    const mentor = p.user_id !== req.user.id;
    if (body) db.prepare('INSERT INTO day_plan_notes (plan_id, author_id, by_mentor, body) VALUES (?, ?, ?, ?)').run(p.id, req.user.id, mentor ? 1 : 0, body);
    res.redirect(mentor ? `/mentor/plans?d=${p.day}&u=${p.user_id}#note` : `/journal/day?tab=post&d=${p.day}`);
  });

  // ---------- mentor ----------
  app.get('/mentor/plans', requireAdmin, (req, res) => {
    const t = TP.brokerNow(NY_DEFAULT).slice(0, 10);
    const day = isDay(req.query.d) && req.query.d <= t ? req.query.d : t;
    const studs = db.prepare('SELECT id, name, email, ny_offset FROM users WHERE (student = 1 OR mentor_plan IS NOT NULL AND mentor_plan != \'\') AND is_admin = 0 ORDER BY name').all();
    const plans = Object.fromEntries(db.prepare('SELECT * FROM day_plans WHERE day = ?').all(day).map((p) => [p.user_id, load(p)]));
    const extra = Object.keys(plans).map(Number).filter((id) => id !== req.user.id && !studs.some((s) => s.id === id));
    if (extra.length) studs.push(...db.prepare(`SELECT id, name, email, ny_offset FROM users WHERE is_admin = 0 AND id IN (${extra.map(() => '?').join(',')})`).all(...extra));
    const info = studs.map((s) => { const p = plans[s.id]; const tr = p ? tradesOf(s.id, day, p) : db.prepare('SELECT id FROM journal_trades WHERE user_id = ? AND substr(open_time, 1, 10) = ?').all(s.id, day);
      const sc = p && p.saved_at ? score(p, tr) : null;
      const line = sc ? `${VERDICT[sc.v][0]} · ${sc.plan} · ${sc.exec}` : p && p.saved_at ? (tr.length ? 'Waiting for the review' : (p.ctrl ? `${p.ctrl} in control` : 'Planned')) : tr.length ? 'Traded without a plan' : 'No plan yet';
      return { s, p, sc, line, pre: !!(p && p.saved_at), postd: !!(p && p.review && p.review.market) }; })
      .sort((a, b) => (b.pre - a.pre) || (b.postd - a.postd));
    const sel = info.find((x) => String(x.s.id) === String(req.query.u)) || info.find((x) => x.pre) || info[0];
    const name = (s) => esc(s.name || (s.email || '').split('@')[0] || 'Student');
    const nPre = info.filter((x) => x.pre).length;
    let detail = '<p class="dp-muted">No students yet.</p>';
    if (sel && sel.p && sel.p.saved_at) {
      const p = sel.p, tr = tradesOf(sel.s.id, day, p), notes = notesOf(p.id);
      detail = `<div class="dp-ph"><div><span class="dp-lbl">${name(sel.s)}${p.symbol ? ' · ' + esc(p.symbol) : ''}</span><div class="dp-h3">${sel.sc ? `Plan ${sel.sc.plan} · Execution ${sel.sc.exec}` : 'Not reviewed yet'}</div></div>${sel.sc ? `<span class="dp-badge">${VERDICT[sel.sc.v][0]}</span>` : ''}</div>
        ${p.hasChart ? `<img class="dp-mshot" src="/journal/day/chart/${p.id}.jpg" alt="Pre-market chart" loading="lazy">` : ''}
        <div class="dp-plan-ab">${['a', 'b'].map((k) => { const v = p[k] || {}; return v.idea || v.e != null ? `<div class="dp-pab"><div><b>Plan ${k.toUpperCase()}</b><small>${rrText(v)}</small></div><p>${esc(v.idea || '')}</p><span>${esc(legLine(v))}</span></div>` : ''; }).join('')}</div>
        ${p.read.length || p.ctrl ? `<p class="dp-muted">${esc(p.read.join(' · '))}${p.ctrl ? ` · ${esc(p.ctrl)} in control` : ''}${p.rules.mind ? ` · feeling ${esc(p.rules.mind.toLowerCase())}` : ''}</p>` : ''}
        ${p.expect ? `<p class="dp-quote">${esc(p.expect)}</p>` : ''}
        ${ladder(p, tr)}
        ${p.review.lesson ? `<div class="dp-bubble"><small>${name(sel.s)} · lesson</small>${esc(p.review.lesson)}</div>` : ''}
        <div class="dp-thread" id="note">${notes.map((n) => `<div class="dp-bubble${n.by_mentor ? ' me' : ''}"><small>${n.by_mentor ? 'You' : name(sel.s)} · ${esc(String(n.created_at).slice(5, 16).replace('-', '/'))}</small>${esc(n.body).replace(/\n/g, '<br>')}</div>`).join('')}</div>
        <form method="post" action="/journal/day/${p.id}/note" class="dp-write"><input name="body" maxlength="1000" placeholder="Write to ${name(sel.s)}…" required aria-label="Comment"><button class="dp-white">Send</button></form>`;
    } else if (sel) detail = `<div class="dp-h3">${name(sel.s)}</div><p class="dp-muted">${esc(sel.line)} for ${esc(shortDay(day))}.</p>`;
    const prev = new Date(Date.parse(day + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10), next = new Date(Date.parse(day + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
    page(req, res, 'Day plans', `<link rel="stylesheet" href="/dayplan.css"><div class="dp">
      <div class="dp-top"><div class="dp-days"><a class="dp-arrow" href="/mentor/plans?d=${prev}" aria-label="Day before">‹</a><span>${esc(dayName(day))}</span>${day < t ? `<a class="dp-arrow" href="/mentor/plans?d=${next}" aria-label="Next day">›</a>` : ''}</div>
        <nav class="dp-seg"><a href="/mentor">Questions</a><a class="on" href="/mentor/plans">Day plans</a></nav></div>
      <div class="dp-hero"><div><div class="dp-eyebrow">Mentor · Day plans</div><h2>${nPre} of ${info.length} <span>planned before the open.</span></h2></div></div>
      <div class="dp-mgrid">
        <section class="dp-panel dp-stus">${info.map((x) => `<a class="dp-stu${x === sel ? ' on' : ''}" href="/mentor/plans?d=${day}&u=${x.s.id}"><span class="dp-av">${esc((x.s.name || x.s.email || '?').trim()[0].toUpperCase())}</span><div><b>${name(x.s)}</b><small>${esc(x.line)}</small></div><span class="dp-pp"><i${x.pre ? ' class="y"' : ''}>Pre</i><i${x.postd ? ' class="y"' : ''}>Post</i></span></a>`).join('') || '<p class="dp-muted">No students yet.</p>'}</section>
        <section class="dp-panel grain">${detail}</section>
      </div></div><script src="/dayplan.js" defer></script>`);
  });

  return { score, tagTrade, leg };
};
module.exports.score = score;
module.exports.tagTrade = tagTrade;
module.exports.leg = leg;
