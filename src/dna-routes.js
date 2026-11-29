// Trader DNA routes: the test, account style, "work on this", "this was planned", ask the mentor,
// the Insights "Trader DNA" tab (tabHtml, called by src/journal.js) and the mentor's Student journey page.
// Who gets it: admins and mentorship students always; full (paid) members once the owner opens it
// (Mentor › Student journey › "Open to all full members"); free trial members see a locked card.
const D = require('./dna');
const V = require('./dna-view');

module.exports = function registerDna(app, { db, page, flash, requireUser, requireAdmin }) {
  db.exec(`CREATE TABLE IF NOT EXISTS dna_tests (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    set_code TEXT NOT NULL, style TEXT NOT NULL, share INTEGER NOT NULL, confidence TEXT NOT NULL,
    colours TEXT NOT NULL, answers TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_dna_tests_user ON dna_tests(user_id, id)');
  db.exec(`CREATE TABLE IF NOT EXISTS dna_accounts (user_id INTEGER NOT NULL, account_number TEXT NOT NULL,
    style TEXT NOT NULL DEFAULT '', rules TEXT NOT NULL DEFAULT '{}', PRIMARY KEY (user_id, account_number))`);
  db.exec('CREATE TABLE IF NOT EXISTS dna_fix (user_id INTEGER NOT NULL, code TEXT NOT NULL, since TEXT NOT NULL DEFAULT (datetime(\'now\')), PRIMARY KEY (user_id, code))');
  db.exec('CREATE TABLE IF NOT EXISTS dna_planned (user_id INTEGER NOT NULL, trade_id INTEGER NOT NULL, PRIMARY KEY (user_id, trade_id))');
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');

  const isOpen = () => ((db.prepare("SELECT value FROM settings WHERE key = 'dna_open'").get() || {}).value === '1');
  const isStudent = (u) => !!(u && (u.is_admin || u.student || u.mentor_plan));
  const paid = (u) => !!(u && u.plan && u.plan !== 'free' && !u.trial && u.status === 'active');
  const can = (u) => isStudent(u) || (isOpen() && paid(u));
  const lockReason = (u) => (u.trial ? 'Your style, your habits and what to fix are part of full membership.'
    : isOpen() || !paid(u) ? 'See your style, your habits and what to fix with full membership.'
      : 'Trader DNA is with our mentorship students first. It opens to all full members soon.');

  const tests = (uid) => db.prepare('SELECT * FROM dna_tests WHERE user_id = ? ORDER BY id').all(uid)
    .map((t) => ({ ...t, colours: JSON.parse(t.colours || '[]') }));
  const accountOf = (uid, num) => {
    const a = db.prepare('SELECT style, rules FROM dna_accounts WHERE user_id = ? AND account_number = ?').get(uid, num);
    let rules = {}; try { rules = JSON.parse((a && a.rules) || '{}'); } catch (e) { /* bad json */ }
    return { style: a ? a.style : '', rules };
  };
  const fixes = (uid) => new Set(db.prepare('SELECT code FROM dna_fix WHERE user_id = ?').all(uid).map((r) => r.code));
  const planned = (uid) => new Set(db.prepare('SELECT trade_id FROM dna_planned WHERE user_id = ?').all(uid).map((r) => r.trade_id));
  const COLS = 'id, account_number, symbol, side, lots, entry, exit, sl, tp, open_time, close_time, net, r, risk_pct, mfe, setup, magic, candles';
  const okBack = (b) => (/^\/journal\/insights\?[\w=&%.-]*$/.test(String(b || '')) ? b : '/journal/insights?tab=dna');

  // ---------- the Insights tab ----------
  function tabHtml(req, { sel, where, args, since, money, back }) {
    const u = req.user;
    if (!can(u)) return V.lockedHtml(lockReason(u));
    const T = tests(u.id), last = T[T.length - 1] || null;
    const rows = db.prepare(`SELECT ${COLS} FROM journal_trades WHERE ${where}${since ? ' AND close_time >= ?' : ''} ORDER BY close_time`).all(...args, ...(since ? [since] : []));
    const P = D.prep(rows);
    const acc = sel ? accountOf(u.id, sel.account_number) : null;
    const target = acc && D.STYLES[acc.style] ? acc.style : last ? last.style : null;
    const M = rows.length ? D.mirror(P, target) : null;
    const pl = planned(u.id);
    const flags = P.trades.length >= D.MIN ? D.flagList(D.prep(rows.filter((t) => !pl.has(t.id))), pl) : [];
    const AL = P.trades.length >= D.MIN ? D.afterLoss(P) : null;
    const canAsk = isStudent(u) && !u.is_admin;
    const opts = { money, canAsk, shareOff: !u.mentor_share, back };
    return `<link rel="stylesheet" href="/dna.css"><div class="dn">
      ${V.identityHtml(last, D.retestDue(last), D.nextSet(last))}
      ${V.historyHtml(T)}
      ${acc && acc.style === 'bot' ? '<section class="card"><h2>Bot account</h2><p class="muted">You said a robot trades this account, so it gets rule checks only and stays out of your personal trader identity.</p></section>' : ''}
      ${V.mirrorHtml(M, { test: last, acc, money })}
      ${V.accountForm(sel, acc || {}, back)}
      ${acc ? V.rulesHtml(D.rulesCheck(P, acc.rules, u.ny_offset ?? 7)) : ''}
      ${V.afterLossHtml(AL, opts)}
      ${P.trades.length >= D.MIN ? V.flagsHtml(flags, fixes(u.id), opts) : ''}
      ${V.howHtml()}
    </div><script src="/dna.js" defer></script>`;
  }

  // ---------- the test ----------
  const needDna = (req, res, next) => (can(req.user) ? next() : res.redirect('/journal/insights?tab=dna'));
  app.get('/journal/dna/test', requireUser, needDna, (req, res) => {
    const T = tests(req.user.id), last = T[T.length - 1];
    page(req, res, 'Trader Awareness Test', V.testHtml(D.nextSet(last), !!last));
  });
  app.post('/journal/dna/test', requireUser, needDna, (req, res) => {
    const u = req.user;
    const code = String(req.body.set || '');
    if (!D.SETS[code]) return res.redirect('/journal/dna/test');
    const R = D.scoreTest(code, D.SETS[code].map((_, i) => String(req.body['q' + i] || '')));
    if (R.error) { flash(req, 'error', R.error); return res.redirect('/journal/dna/test'); }
    db.prepare('INSERT INTO dna_tests (user_id, set_code, style, share, confidence, colours, answers) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(u.id, code, R.style, R.share, R.confidence, JSON.stringify(R.colours), JSON.stringify(R.answers));
    flash(req, 'ok', `You are ${D.STYLES[R.style].id}: ${D.STYLES[R.style].name.toLowerCase()}.`);
    res.redirect('/journal/insights?tab=dna#identity');
  });

  // ---------- account style + rules ----------
  app.post('/journal/dna/account', requireUser, needDna, (req, res) => {
    const u = req.user, num = String(req.body.account || '').slice(0, 40);
    const own = db.prepare('SELECT 1 FROM journal_trades WHERE user_id = ? AND account_number = ? LIMIT 1').get(u.id, num);
    if (own) {
      const style = Object.keys(D.ACCOUNT_STYLES).includes(req.body.style) ? req.body.style : '';
      const n = (v, max) => { const x = Number(v); return Number.isFinite(x) && x > 0 && x <= max ? Math.round(x * 100) / 100 : 0; };
      const rules = { risk: n(req.body.risk, 10), target: n(req.body.target, 20), maxday: Math.round(n(req.body.maxday, 200)),
        session: ['asia', 'london', 'ny'].includes(req.body.session) ? req.body.session : '' };
      db.prepare(`INSERT INTO dna_accounts (user_id, account_number, style, rules) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, account_number) DO UPDATE SET style = excluded.style, rules = excluded.rules`).run(u.id, num, style, JSON.stringify(rules));
      flash(req, 'ok', 'Saved. This account is now checked against your style and rules.');
    }
    res.redirect(okBack(req.body.back));
  });

  // ---------- work on this / this was planned ----------
  app.post('/journal/dna/fix', requireUser, needDna, (req, res) => {
    const code = String(req.body.code || '');
    if (D.FLAGS[code]) {
      const on = db.prepare('SELECT 1 FROM dna_fix WHERE user_id = ? AND code = ?').get(req.user.id, code);
      if (on) db.prepare('DELETE FROM dna_fix WHERE user_id = ? AND code = ?').run(req.user.id, code);
      else db.prepare('INSERT INTO dna_fix (user_id, code) VALUES (?, ?)').run(req.user.id, code);
    }
    res.redirect(okBack(req.body.back));
  });
  app.post('/journal/dna/planned', requireUser, needDna, (req, res) => {
    const t = db.prepare('SELECT id FROM journal_trades WHERE id = ? AND user_id = ?').get(Number(req.body.id), req.user.id);
    if (t) {
      db.prepare('INSERT OR IGNORE INTO dna_planned (user_id, trade_id) VALUES (?, ?)').run(req.user.id, t.id);
      flash(req, 'ok', 'Got it. That trade is left out of the behaviour checks.');
    }
    res.redirect(okBack(req.body.back));
  });

  // ---------- talk to the mentor about a pattern ----------
  app.post('/journal/dna/ask', requireUser, needDna, (req, res) => {
    const u = req.user;
    if (!isStudent(u) || !u.mentor_share) return res.redirect('/journal/mentor');
    const code = String(req.body.code || '');
    const rows = db.prepare(`SELECT ${COLS} FROM journal_trades WHERE user_id = ? ORDER BY close_time DESC LIMIT 1500`).all(u.id).reverse();
    const pl = planned(u.id);
    const P = D.prep(rows.filter((t) => !pl.has(t.id)));
    let tradeId = null, what = '';
    if (code === 'afterloss') {
      const A = D.afterLoss(P);
      const lastLossDay = [...P.trades].reverse().find((t) => t.net < 0);
      tradeId = lastLossDay ? lastLossDay.id : null;
      if (A) what = `My trading changes after a loss: before ${A.before.R.toFixed(1)}R, after ${A.after.R.toFixed(1)}R (${A.after.n} trades).`;
    } else if (D.FLAGS[code]) {
      const f = D.flagList(P, pl).find((x) => x.code === code);
      if (f && f.proof[0]) { tradeId = f.proof[0].ids[f.proof[0].ids.length - 1]; what = `${f.name}: ${f.n} this month. Last one: ${f.line}.`; }
    }
    if (!tradeId) { flash(req, 'error', 'Nothing to send yet for this pattern.'); return res.redirect('/journal/insights?tab=dna'); }
    const note = String(req.body.note || '').replace(/\r/g, '').trim().slice(0, 600);
    const body = `[Trader DNA] ${what}${note ? '\n\n' + note : ''}`;
    db.prepare('INSERT INTO trade_notes (trade_id, student_id, author_id, by_mentor, body) VALUES (?, ?, ?, 0, ?)').run(tradeId, u.id, u.id, body);
    db.prepare('UPDATE journal_trades SET review_req = 1 WHERE id = ?').run(tradeId);
    flash(req, 'ok', 'Sent to your mentor with the trades. You will see the reply in Mentor.');
    res.redirect(`/journal/${tradeId}#mentor`);
  });

  // ---------- the mentor's Student journey ----------
  app.get('/mentor/journey', requireAdmin, (req, res) => {
    const people = db.prepare(`SELECT id, name, email, student, mentor_plan FROM users WHERE mentor_share = 1
      ORDER BY (student = 1 OR mentor_plan != '') DESC, id`).all();
    const list = people.map((p) => {
      const rows = db.prepare(`SELECT ${COLS.replace(', candles', '')} FROM journal_trades WHERE user_id = ? ORDER BY close_time`).all(p.id);
      const T = tests(p.id);
      return { id: p.id, name: p.name || String(p.email || '').split('@')[0], student: !!(p.student || p.mentor_plan), j: D.journey(rows),
        test: T[T.length - 1] || null, fix: [...fixes(p.id)] };
    }).filter((s) => s.j.n > 0 || s.test);
    page(req, res, 'Student journey', V.journeyHtml(list, { open: isOpen() }));
  });
  app.post('/mentor/journey/open', requireAdmin, (req, res) => {
    const on = req.body.open === '1' ? '1' : '0';
    db.prepare("INSERT INTO settings (key, value) VALUES ('dna_open', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(on);
    flash(req, 'ok', on === '1' ? 'Trader DNA is open to all full members.' : 'Trader DNA is back to students only.');
    res.redirect('/mentor/journey');
  });

  return { tabHtml, can };
};
