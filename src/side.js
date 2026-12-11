// Side columns on wide PC screens (public/side.js + side.css): the Focus panel (fixes ticked each day, goals, notes),
// market sessions on a globe, a quote, the last session, "Watch out today" (the member's repeat mistakes, from the
// Insights leaks), a 3D garage, and a small "Request a feature" button (Admin > Requests).
// Focus is saved on the account (users.focus, small JSON) so it follows the member to every device.
const express = require('express');
const { analyze } = require('./insights');
const cmeoi = require('./cmeoi');

const QUOTES = [
  ['The goal is not to trade a lot. It is to trade <em>well</em>, and let the rest go.'],
  ['One red day is a lesson. <em>Two</em> in a row is a pattern. Stop and read it.'],
  ['Your stop is a decision you made with a clear head. <em>Respect</em> that version of you.'],
  ['The market pays patience. It charges <em>hurry</em>.'],
  ['You do not need every move. You need <em>your</em> move.'],
  ['Protect the account first. Profits come to the ones still <em>in the game</em>.'],
  ['A plan you skip is just a <em>wish</em>.'],
  ['Small losses are the cost of business. Big losses are the cost of <em>ego</em>.'],
  ['Sit on your hands until the setup <em>comes to you</em>.'],
  ['Discipline is doing the boring thing, <em>again</em>, on the day you do not feel like it.'],
  ['The best trade today might be <em>no trade</em>.'],
  ['Fix one habit this week. That is how the curve <em>bends</em>.'],
  ['Revenge is not a strategy. <em>Close the chart</em>, take a walk.'],
  ['Trade the market in front of you, not the one you <em>wanted</em>.'],
  ['Your journal remembers what your mind <em>forgets</em>.'],
  ['Win or lose, write it down. <em>Honest notes</em> build real edges.'],
  ['Calm hands, clear rules, <em>small size</em>.'],
  ['Every pro was once a beginner who <em>did not quit</em>.'],
  ['Green days feel good. <em>Following your rules</em> feels better, and lasts longer.'],
  ['Five rivers, one direction. <em>Stay on course</em>.'],
  ['Risk what you can lose without <em>flinching</em>.'],
  ['The open is loud. Let it <em>settle</em> before you speak.'],
  ['Being early is the same as being <em>wrong</em>. Wait for your signal.'],
  ['Consistency is not exciting. That is why it <em>works</em>.'],
  ['A missed trade costs nothing. A forced one costs <em>twice</em>.'],
  ['Know your number for the day. Hit it, <em>walk away</em>.'],
  ['Losses are tuition. Make sure you <em>learn the lesson</em>.'],
  ['The chart does not know your bills. Trade the <em>setup</em>, not the need.'],
  ['Your edge shows up over a hundred trades, not <em>one</em>.'],
  ['Today: fewer trades, <em>better trades</em>.'],
  ['Strong mind, small stop, <em>big patience</em>.'],
  ['Write the plan. Trade the plan. <em>Review</em> the plan.'],
  ['Funded traders are not lucky. They are <em>repeatable</em>.'],
  ['If you would not take it again, do not take it <em>now</em>.'],
  ['Slow is smooth. Smooth is <em>fast</em>.'],
  ['The market will be open tomorrow. Make sure <em>your account is too</em>.'],
  ['You are building a career, not a <em>highlight reel</em>.'],
  ['Mistakes repeated are choices. <em>Choose again</em>.'],
  ['Courage is taking the stop. <em>Wisdom</em> is placing it right.'],
  ['Show up, follow the rules, <em>log it</em>. Repeat.'],
];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
let uid = 0;
const newId = () => (Date.now().toString(36) + (uid++).toString(36)).slice(-10);

// Goals fill up by themselves when the text says what to count (owner, 2026-11-22: "I add a goal and it stays at 0%"):
//   "$5k this month", "Make 2,000 this week", "20R this month", "60% win rate", "15 green days", "Pass phase 2" (prop firm target).
// Anything else stays a manual goal: tap the bar to set it.
// a goal can be set up by hand with ✎ (kind / target / period / trading days / account); otherwise it is read from its words
const GKINDS = ['auto', 'money', 'r', 'wr', 'green', 'prop', 'manual'];
function goalKind(g) {
  if (g && typeof g === 'object') {
    const x = { days: g.days === 7 ? 7 : 5, acct: g.acct || '' };
    if (g.kind === 'manual') return null;
    if (g.kind && g.kind !== 'auto') return g.kind === 'prop' || g.target > 0 ? { ...x, kind: g.kind, target: g.target, per: g.per || 'month' } : null;
    const k = goalKind(g.text); return k ? { ...k, ...x, target: g.target > 0 ? g.target : k.target, per: g.per || k.per } : null;
  }
  const t = String(g || ''), per = /\bweek/i.test(t) ? 'week' : /\b(today|day)\b/i.test(t) && !/days/i.test(t) ? 'day' : 'month';
  let m;
  if (/phase|challenge|funded|\bprop\b|evaluation|\beval\b/i.test(t)) return { kind: 'prop', per };
  if ((m = /(\d{1,3}(?:\.\d+)?)\s*%/.exec(t)) && /win/i.test(t)) return { kind: 'wr', target: +m[1], per };
  if ((m = /(\d+(?:\.\d+)?)\s*R\b/.exec(t))) return { kind: 'r', target: +m[1], per };
  if ((m = /(\d+)\s*green/i.exec(t))) return { kind: 'green', target: +m[1], per };
  if ((m = /(\$|usd|£|€)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/i.exec(t)) && (m[1] || m[3] || /make|profit|earn|generate|target|\bpnl\b|p&l/i.test(t))) {
    const v = parseFloat(m[2].replace(/,/g, '')) * (m[3] ? 1000 : 1); if (v > 0) return { kind: 'money', target: v, per };
  }
  return null;
}

// keep only what the panel needs: up to 6 fixes (each with the days it was kept), 3 goals, one note
function clean(raw) {
  let o = {};
  try { o = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {}); } catch (e) { o = {}; }
  const cut = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10);
  const fixes = (Array.isArray(o.fixes) ? o.fixes : []).slice(0, 6).map((f) => ({
    id: /^[a-z0-9]{1,12}$/.test(f && f.id) ? f.id : newId(),
    text: str(f && f.text, 80),
    days: Object.fromEntries(Object.keys((f && f.days) || {}).filter((d) => DAY.test(d) && d >= cut && f.days[d]).slice(-400).map((d) => [d, 1])),
    done: f && f.done && DAY.test(f.done) ? f.done : undefined,
  })).filter((f) => f.text);
  const goals = (Array.isArray(o.goals) ? o.goals : []).slice(0, 3).map((g) => ({
    id: /^[a-z0-9]{1,12}$/.test(g && g.id) ? g.id : newId(), text: str(g && g.text, 70), pct: Math.max(0, Math.min(100, Math.round(Number(g && g.pct) || 0))),
    ...(g && GKINDS.includes(g.kind) && g.kind !== 'auto' ? { kind: g.kind } : {}),
    ...(g && Number(g.target) > 0 ? { target: Math.min(1e9, Math.round(Number(g.target) * 100) / 100) } : {}),
    ...(g && ['day', 'week', 'month'].includes(g.per) ? { per: g.per } : {}),
    ...(g && Number(g.days) === 7 ? { days: 7 } : {}),
    ...(g && /^[\w.-]{1,24}$/.test(g.acct || '') ? { acct: g.acct } : {}),
  })).filter((g) => g.text);
  return { fixes, goals, notes: str(o.notes, 600), saved: DAY.test(o.saved) ? o.saved : '' };
}

module.exports = function setup(app, { db, page, requireUser, requireAdmin, esc }) {
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'focus')) db.exec("ALTER TABLE users ADD COLUMN focus TEXT NOT NULL DEFAULT ''");
  db.exec(`CREATE TABLE IF NOT EXISTS feature_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, text TEXT NOT NULL,
    page TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), status TEXT NOT NULL DEFAULT 'new')`);
  const json = express.json({ limit: '24kb' });
  const money = (v, cur) => `${v < 0 ? '−' : '+'}${cur === 'USD' || !cur ? '$' : ''}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur && cur !== 'USD' ? ' ' + cur : ''}`;

  // everything the side columns show, in one call
  app.get('/api/side', requireUser, (req, res) => {
    const u = req.user;
    const out = { focus: clean(u.focus), quote: QUOTES[Math.floor(Math.random() * QUOTES.length)][0], last: null, watch: [] };
    if (req.hasJournal) {
      const live = 'user_id = ? AND account_number IN (SELECT account_number FROM accounts WHERE user_id = ?)';
      const latest = db.prepare(`SELECT close_time, currency FROM journal_trades WHERE ${live} ORDER BY close_time DESC LIMIT 1`).get(u.id, u.id);
      if (latest) {
        const cur = latest.currency || 'USD', day = latest.close_time.slice(0, 10);
        const ts = db.prepare(`SELECT net, r, balance_after FROM journal_trades WHERE ${live} AND substr(close_time, 1, 10) = ? ORDER BY close_time`).all(u.id, u.id, day);
        const net = ts.reduce((s, t) => s + (t.net || 0), 0), rs = ts.map((t) => (Number.isFinite(t.r) ? t.r : null));
        // a red day is shown as the way back, not as a red number: the R needed at 1% risk of the balance
        const bal = [...ts].reverse().find((t) => t.balance_after > 0);
        const startBal = bal ? bal.balance_after - net : 0;
        const backR = net < 0 && startBal > 0 ? Math.ceil((-net / (startBal * 0.01)) * 10) / 10 : null;
        out.last = { day, net, text: money(net, cur), lost: net < 0 ? money(net, cur).replace(/^[+−-]/, '') : '', backR, n: ts.length, wins: ts.filter((t) => t.net > 0).length,
          r: rs.every((r) => r !== null) ? Math.round(rs.reduce((s, r) => s + r, 0) * 100) / 100 : null, trades: ts.slice(-8).map((t) => ({ net: t.net, r: t.r })) };
        const since = new Date(Date.parse(day + 'T00:00:00Z') - 89 * 864e5).toISOString().slice(0, 10);
        const rows = db.prepare(`SELECT id, account_number, symbol, side, lots, entry, exit, sl, tp, open_time, close_time, net, r, risk_pct,
          balance_after, mfe, mae, candles, setup, emotion, mistakes, grade, followed, rating FROM journal_trades WHERE ${live} AND close_time >= ? ORDER BY close_time`).all(u.id, u.id, since);
        try {
          const A = analyze(rows, { money: (v) => money(v, cur), esc });
          if (!A.locked) out.watch = A.items.filter((i) => i.tone === 'bad').slice(0, 4).map((i) => ({ tag: i.tag || '', title: i.title,
            text: String(i.html || '').replace(/<[^>]+>/g, '').slice(0, 220), fix: i.fix || '', cost: i.saved > 0 ? money(-i.saved, cur) : '' }));
          else out.watchNeed = A.need - A.have;
        } catch (e) { /* insights are optional here */ }
      }
    }
    // "Big money" widget (CME volume + open interest), students and admins only
    if (u.is_admin || u.student || u.mentor_plan) {
      try {
        let syms = [];
        if (req.hasJournal) syms = db.prepare("SELECT symbol FROM journal_trades WHERE user_id = ? AND close_time >= date('now', '-90 days') GROUP BY symbol ORDER BY COUNT(*) DESC LIMIT 5").all(u.id).map((r) => r.symbol);
        const k = cmeoi.marketsFor(db, syms)[0];
        out.cme = k ? cmeoi.widget(cmeoi.snapshot(db, k)) : null;
      } catch (e) { out.cme = null; }
    }
    out.goalAuto = goalProgress(u, out.focus.goals, req.hasJournal);
    try { out.goalAccts = db.prepare('SELECT account_number AS n, label FROM accounts WHERE user_id = ? ORDER BY id').all(u.id).slice(0, 30); } catch (e) { out.goalAccts = []; }
    res.json(out);
  });

  // money / R goals (owner, 2026-11-22): one target split into today / this week / this month, so the member sees
  // what they made against what they need. Trading days = Mon-Fri. "$10k this month" -> about $476 a day, $2,381 a week.
  // Pace: where you should be by today; "need" = what each trading day left has to bring to still hit the month.
  function paceGoal(u, k, live, A, from, now) {
    const y = now.getUTCFullYear(), mo = now.getUTCMonth(), today = now.getUTCDate(), last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    const wd = (d) => { const g = new Date(Date.UTC(y, mo, d)).getUTCDay(); return k.days === 7 || (g > 0 && g < 6); };   // ✎ can set every day (crypto)
    let mDays = 0, done = 0; for (let d = 1; d <= last; d++) if (wd(d)) { mDays++; if (d < today) done++; }
    const left = Math.max(1, mDays - done);   // trading days left in the month, today included
    const wk = k.days === 7 ? 7 : 5, daily = k.per === 'day' ? k.target : k.per === 'week' ? k.target / wk : k.target / Math.max(1, mDays);
    const tgt = { day: daily, week: daily * wk, month: daily * mDays };
    const sum = (rows) => rows.reduce((x, t) => x + (k.kind === 'r' ? (Number.isFinite(t.r) ? t.r : 0) : (t.net || 0)), 0);
    const got = {}; ['day', 'week', 'month'].forEach((p) => { got[p] = sum(db.prepare(`SELECT net, r FROM journal_trades WHERE ${live} AND close_time >= ?`).all(...A, from[p])); });
    const f = (v) => k.kind === 'r' ? (Math.round(v * 10) / 10) + 'R' : (v < 0 ? '−$' : '$') + Math.round(Math.abs(v)).toLocaleString('en-US');
    const pc = (a, b) => Math.max(0, Math.min(100, Math.round(a / b * 100)));
    const wkend = !wd(today);   // Saturday / Sunday: no daily target
    const split = [['day', wkend ? 'Weekend' : 'Today'], ['week', 'This week'], ['month', 'This month']].map(([p, lab]) => ({ lab, got: f(got[p]), tgt: p === 'day' && wkend ? 'market shut' : f(tgt[p]), pct: p === 'day' && wkend ? 0 : pc(got[p], tgt[p]), neg: got[p] < 0, main: p === (k.per === 'day' && wkend ? 'week' : k.per) }));
    const should = daily * done, diff = got.month - should;   // where the month should be before today's trades
    const hit = got.month >= tgt.month, need = f((tgt.month - got.month) / left);
    const pace = hit ? `Month hit, ${f(got.month - tgt.month)} over` : `${diff >= 0 ? 'Ahead' : 'Behind'} ${f(Math.abs(diff))} · ${need}/day`;
    const paceLong = hit ? pace : `${diff >= 0 ? 'Ahead by' : 'Behind by'} ${f(Math.abs(diff))}. Need ${need} a day for the ${left} trading day${left > 1 ? 's' : ''} left this month.`;
    const mp = k.per === 'day' && wkend ? 'week' : k.per;   // weekend: a daily goal shows the week's progress
    return { pct: pc(got[mp], tgt[mp]), now: `${f(got[k.per])} of ${f(tgt[k.per])} ${k.per === 'day' ? 'today' : 'this ' + k.per}`, split, pace, paceLong, ahead: diff >= 0 };
  }

  // progress of each goal the journal can measure ({ pct, now } or null = manual)
  function goalProgress(u, goals, has) {
    const live0 = 'user_id = ? AND account_number IN (SELECT account_number FROM accounts WHERE user_id = ?)';
    const now = new Date(), iso = (d) => d.toISOString().slice(0, 10);
    const from = { day: iso(now), week: iso(new Date(now - ((now.getUTCDay() + 6) % 7) * 864e5)), month: iso(now).slice(0, 8) + '01' };
    const fmt = (v) => '$' + Math.round(v).toLocaleString('en-US');
    return goals.map((g) => {
      const k = goalKind(g); if (!k || !has) return null;
      const live = k.acct ? live0 + ' AND account_number = ?' : live0, A = k.acct ? [u.id, u.id, k.acct] : [u.id, u.id];
      try {
        if (k.kind === 'prop') {
          const a = db.prepare(`SELECT account_number, prop_target, prop_start FROM accounts WHERE user_id = ? AND prop_target > 0${k.acct ? ' AND account_number = ?' : ''} ORDER BY id`).get(...(k.acct ? [u.id, k.acct] : [u.id]));
          if (!a) return { pct: 0, now: 'Add your firm target in Insights › Prop firm', need: 1 };
          const ts = db.prepare('SELECT net, balance_after FROM journal_trades WHERE user_id = ? AND account_number = ? ORDER BY close_time').all(u.id, a.account_number);
          if (!ts.length) return { pct: 0, now: 'No trades yet' };
          const first = ts.find((t) => t.balance_after > 0), last = [...ts].reverse().find((t) => t.balance_after > 0);
          const start = a.prop_start > 0 ? a.prop_start : first ? first.balance_after - (first.net || 0) : 0;
          const gain = last && start ? last.balance_after - start : ts.reduce((x, t) => x + (t.net || 0), 0);
          const goal = start * a.prop_target / 100; if (!(goal > 0)) return null;
          return { pct: Math.max(0, Math.min(100, Math.round(gain / goal * 100))), now: `${fmt(Math.max(0, gain))} of ${fmt(goal)} target` };
        }
        const rows = db.prepare(`SELECT net, r, substr(close_time, 1, 10) AS d FROM journal_trades WHERE ${live} AND close_time >= ?`).all(...A, from[k.per]);
        const lab = k.per === 'day' ? 'today' : 'this ' + k.per;
        let v = 0, txt = '';
        if (k.kind === 'money' || k.kind === 'r') return paceGoal(u, k, live, A, from, now);
        if (k.kind === 'wr') { if (!rows.length) return { pct: 0, now: `No trades ${lab} yet` }; v = rows.filter((t) => t.net > 0).length / rows.length * 100; txt = `${Math.round(v)}% win ${lab} (${rows.length} trades)`; }
        if (k.kind === 'green') { const by = {}; rows.forEach((t) => { by[t.d] = (by[t.d] || 0) + (t.net || 0); }); v = Object.values(by).filter((x) => x > 0).length; txt = `${v} of ${k.target} green days ${lab}`; }
        return { pct: Math.max(0, Math.min(100, Math.round(v / k.target * 100))), now: txt };
      } catch (e) { return null; }
    });
  }

  // save the Focus panel
  app.post('/api/focus', requireUser, json, (req, res) => {
    const f = clean(req.body);
    db.prepare('UPDATE users SET focus = ? WHERE id = ?').run(JSON.stringify(f), req.user.id);
    res.json({ ...f, goalAuto: goalProgress(req.user, f.goals, req.hasJournal) });
  });

  // "Request a feature"
  app.post('/api/feature', requireUser, json, (req, res) => {
    const text = str(req.body && req.body.text, 1000);
    if (text.length < 3) return res.status(400).json({ error: 'Tell us a little more.' });
    const recent = db.prepare("SELECT COUNT(*) n FROM feature_requests WHERE user_id = ? AND created_at > datetime('now', '-1 day')").get(req.user.id).n;
    if (recent >= 10) return res.status(429).json({ error: 'Thanks! That is plenty for today.' });
    db.prepare('INSERT INTO feature_requests (user_id, text, page) VALUES (?, ?, ?)').run(req.user.id, text, str(req.body.page, 120));
    res.json({ ok: true });
  });

  app.get('/admin/requests', requireAdmin, (req, res) => {
    const rows = db.prepare(`SELECT f.*, u.email, u.name FROM feature_requests f LEFT JOIN users u ON u.id = f.user_id ORDER BY f.id DESC LIMIT 500`).all();
    page(req, res, 'Feature requests', `<h1>Feature requests</h1>
      <p class="muted">What members asked for from the small + button on wide screens. Newest first.</p>
      ${rows.length ? `<div class="card"><table><thead><tr><th>When</th><th>Member</th><th>Request</th><th>Page</th></tr></thead><tbody>${rows.map((r) => `<tr>
        <td class="muted small">${esc(r.created_at.slice(0, 16))}</td><td><a href="/admin/user/${r.user_id}">${esc(r.name || r.email || '#' + r.user_id)}</a></td>
        <td>${esc(r.text)}</td><td class="muted small">${esc(r.page)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="card"><p class="muted">No requests yet.</p></div>'}`);
  });
};
module.exports.clean = clean;
