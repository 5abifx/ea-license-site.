// Owner-only demo account for walkthrough videos (Owner > Demo account, /admin/demo).
// A separate member ("Alex Carter") filled with made-up, modestly profitable trades on four accounts
// (FundedNext 100K funded, FTMO 50K evaluation, a small live account and an evaluation that passed),
// with candles, tags, notes, prop rules, fees, a payout and a few trade plans. Nothing in it comes from a real member.
// The owner opens it from Admin: this browser switches to the demo member, a small pill (or /demo/exit) switches back.
// Members never see it: every route here needs an admin, and the demo member can't sign in with a password.
// It shows as a Pro member, but is left out of shared learning (data_share = 0) and of Sales / sign-up numbers (source = 'demo').
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { esc } = require('./views');
const TP = require('./tradeplans');

const DEMO_EMAIL = 'walkthrough-demo@5abifx.com';
const DEMO_NAME = 'Alex Carter';
const OFFSET = 7;   // broker clock = New York + 7 (most prop servers)

// symbol: digits, money per 1.0 price move per lot, usual stop distance, start price, commission per lot (round turn)
const SYM = {
  XAUUSD: { d: 2, cv: 100, stop: 6, p: 4210, com: 7 },
  NAS100: { d: 1, cv: 1, stop: 45, p: 25480, com: 0 },
  US30: { d: 1, cv: 1, stop: 70, p: 47350, com: 0 },
  BTCUSD: { d: 2, cv: 1, stop: 950, p: 94200, com: 0 },
  EURUSD: { d: 5, cv: 100000, stop: 0.0018, p: 1.1640, com: 7 },
  GBPUSD: { d: 5, cv: 100000, stop: 0.0022, p: 1.3320, com: 7 },
};
// how each market goes for this trader: win chance, average win in R (gold is the edge, bitcoin the leak)
const EDGE = { XAUUSD: [0.56, 1.75], NAS100: [0.5, 1.55], US30: [0.47, 1.5], BTCUSD: [0.3, 1.3], EURUSD: [0.5, 1.4], GBPUSD: [0.48, 1.45] };
// broker hours each market is traded in (London open 10:00, New York open 16:30 on a NY+7 server)
const HOURS = { XAUUSD: [10, 11, 15, 16, 17], NAS100: [16, 17, 18], US30: [16, 17], BTCUSD: [3, 11, 16, 20], EURUSD: [9, 10, 11], GBPUSD: [9, 10, 11] };
const SETUPS = ['London breakout', 'NY open pullback', 'Trend continuation', 'Range fade', 'Asia range sweep'];
const NOTES_WIN = ['Waited for the retest and it paid. Patience was the whole trade.', 'Clean entry, took partials at 1R and let the rest run.',
  'Followed the plan exactly. Nothing to change.', 'Good read of the open, sized right.'];
const NOTES_LOSS = ['Entered before the candle closed. Next time wait for confirmation.', 'Valid setup, just didn\'t work. Stop was in the right place.',
  'Chased after missing the first entry. Skip it next time.', 'Took it right before news. Should have waited.'];

const ACCOUNTS = [
  { num: '20418837', label: 'FundedNext 100K', nick: 'Funded 100K', icon: 'fundednext', grp: 'funded', cur: 'USD', broker: 'FundedNext-Server 2',
    start: 100000, risk: 0.4, aim: [5, 8], from: 70, to: 0, mix: { XAUUSD: 45, NAS100: 25, BTCUSD: 15, EURUSD: 15 },
    prop: { firm: 'fundednext', daily: 5, max: 10, target: 0 }, money: [['fee', 549, 112, '100K Stellar 2-Step'], ['payout', 2860, 34, 'First payout'], ['payout', 1740, 6, '']] },
  { num: '1510392740', label: 'FTMO 50K', nick: 'Eval 50K', icon: 'ftmo', grp: 'evals', cur: 'USD', broker: 'FTMO-Server3',
    start: 50000, risk: 0.5, aim: [4, 6.5], from: 26, to: 0, mix: { XAUUSD: 50, NAS100: 30, GBPUSD: 20 },
    prop: { firm: 'ftmo', daily: 5, max: 10, target: 10 }, money: [['fee', 345, 27, 'FTMO Challenge 50K']] },
  { num: '7300125', label: 'Live', nick: 'Main live', icon: 'katana', grp: 'live', cur: 'USD', broker: 'Prime Markets-Live',
    start: 10000, risk: 1, aim: [4, 9], from: 60, to: 0, mix: { XAUUSD: 40, BTCUSD: 30, US30: 30 }, density: 0.45 },
  { num: '20377451', label: 'FundedNext 25K', nick: 'Eval 25K', icon: 'fundednext', grp: 'evals', cur: 'USD', broker: 'FundedNext-Server 2',
    start: 25000, risk: 0.6, aim: [8.2, 10], from: 118, to: 84, mix: { XAUUSD: 60, NAS100: 25, EURUSD: 15 }, status: 'passed',
    prop: { firm: 'fundednext', daily: 5, max: 10, target: 8 }, money: [['fee', 199, 119, '25K Stellar 2-Step']] },
];

function rng(seed) { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const pad = (n) => String(n).padStart(2, '0');
const fmt = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`; };
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

// one account's trades, oldest first. now = broker clock in ms (as if UTC)
function tradesFor(a, idx, nowMs, R) {
  const out = [];
  const today = Date.UTC(new Date(nowMs).getUTCFullYear(), new Date(nowMs).getUTCMonth(), new Date(nowMs).getUTCDate());
  const price = Object.fromEntries(Object.entries(SYM).map(([k, s]) => [k, s.p * (1 - 0.04 + R() * 0.02)]));
  const syms = Object.entries(a.mix);
  const total = syms.reduce((s, [, w]) => s + w, 0);
  const pickSym = () => { let x = R() * total; for (const [k, w] of syms) { if ((x -= w) < 0) return k; } return syms[0][0]; };
  let bal = a.start, seq = 0;
  for (let d = a.from; d >= a.to; d--) {
    const day = today - d * 864e5, wd = new Date(day).getUTCDay();
    Object.keys(price).forEach((k) => { price[k] *= 1 + (R() - 0.48) * 0.012; });   // the market drifts a little every day
    if (wd === 0 || wd === 6) continue;
    const x = R() * (a.density || 1);
    const n = x < 0.22 ? 0 : x < 0.62 ? 1 : x < 0.9 ? 2 : 3;
    let dayR = 0;
    const used = new Set();
    for (let k = 0; k < n; k++) {
      if (dayR <= -2) break;   // this trader stops after -2R in a day
      const sym = pickSym(), S = SYM[sym];
      const hrs = HOURS[sym];
      let hr = hrs[Math.floor(R() * hrs.length)];
      while (used.has(hr)) hr = (hr + 1) % 24;
      used.add(hr);
      const openMs = day + hr * 3600e3 + Math.floor(R() * 50) * 60e3;
      const dur = 8 + Math.floor(R() * (sym === 'BTCUSD' ? 180 : 95));
      const closeMs = openMs + dur * 60e3;
      if (closeMs > nowMs - 5 * 60e3) continue;   // today: only trades already closed
      const side = R() < 0.5 ? 'BUY' : 'SELL', dir = side === 'BUY' ? 1 : -1;
      const entry = round(price[sym], S.d);
      const stop = S.stop * (0.75 + R() * 0.5);
      const sl = round(entry - dir * stop, S.d), tp = round(entry + dir * stop * 2, S.d);
      const [pw, aw] = EDGE[sym];
      const u = R();
      let rr;
      if (u < pw) rr = R() < 0.35 ? 2 : Math.max(0.6, aw + (R() - 0.5) * 1.1);          // win (a third run to the full 2R target)
      else if (u < pw + 0.08) rr = round((R() - 0.4) * 0.25, 2);                            // scratch near break-even
      else rr = -(0.92 + R() * 0.08);                                                      // stopped out (a little slippage)
      if (sym === 'XAUUSD' && rr > 0 && R() < 0.12) rr = 2.6 + R() * 0.8;                  // the odd runner on gold
      const exit = round(entry + dir * stop * rr, S.d);
      const riskMoney0 = bal * a.risk / 100;
      const step = S.cv >= 100 ? 0.01 : 0.1;
      const lots = Math.max(step, round(Math.round(riskMoney0 / (stop * S.cv) / step) * step, 2));
      const riskMoney = round(lots * Math.abs(entry - sl) * S.cv, 2);
      const profit = round((exit - entry) * dir * lots * S.cv, 2);
      const commission = -round(lots * S.com, 2);
      const swap = dur > 300 ? -round(lots * 2, 2) : 0;
      const net = round(profit + commission + swap, 2);
      const before = bal;
      bal = round(bal + net, 2);
      dayR += net / riskMoney;
      const pip = 10 ** -(S.d - 1);
      out.push({
        account_number: a.num, position_id: `${a.num.slice(-4)}${idx}${String(++seq).padStart(4, '0')}`, symbol: sym, side, lots, entry, exit, sl, tp, digits: S.d,
        open_time: fmt(openMs), close_time: fmt(closeMs), profit, commission, swap, net, pips: round((exit - entry) * dir / pip, 1),
        r: round(net / riskMoney, 2), risk_money: riskMoney, risk_pct: round(riskMoney / before * 100, 2), pct: round(net / before * 100, 2), balance_after: bal,
        currency: a.cur, broker: a.broker, tf: 'M5', candles: JSON.stringify(candles(S, side, entry, exit, sl, tp, openMs, closeMs, R)),
        _rr: rr,
      });
      price[sym] = exit + dir * stop * (R() - 0.5);
    }
  }
  return out;
}

// M5 candles: 40 before the entry, the trade itself, 20 after the exit. Winners never touch the stop first.
function candles(S, side, entry, exit, sl, tp, openMs, closeMs, R) {
  const dir = side === 'BUY' ? 1 : -1, stop = Math.abs(entry - sl), vol = stop * 0.2, bar = 300e3;
  const t0 = Math.floor(openMs / bar) * bar, t1 = Math.floor(closeMs / bar) * bar;
  const m = Math.max(1, Math.round((t1 - t0) / bar));
  const nrm = () => (R() + R() + R() - 1.5) * 1.4;
  const path = [];
  let p = entry;
  const pre = [];
  for (let i = 0; i < 40; i++) { pre.unshift(p); p = p - dir * vol * 0.12 + nrm() * vol; }
  pre.unshift(p);
  pre.forEach((v) => path.push(v));
  const win = (exit - entry) * dir > 0;
  for (let k = 1; k <= m; k++) {
    let v = entry + (exit - entry) * (k / m) + nrm() * vol * Math.sqrt(k * (m - k) / m) * 0.7;
    if (win && (v - sl) * dir < stop * 0.2) v = sl + dir * stop * 0.2;
    if ((v - tp) * dir > 0) v = tp - dir * stop * 0.05;
    if (k === m) v = exit;
    path.push(v);
  }
  p = exit;
  for (let i = 0; i < 20; i++) { p = p + nrm() * vol; path.push(p); }
  const startT = t0 - 40 * bar;
  const out = [];
  for (let i = 1; i < path.length; i++) {
    const o = path[i - 1], c = path[i], t = startT + (i - 1) * bar;
    let h = Math.max(o, c) + Math.abs(nrm()) * vol * 0.45, l = Math.min(o, c) - Math.abs(nrm()) * vol * 0.45;
    const inTrade = t >= t0 && t <= t1;
    if (inTrade && win) { if (dir > 0) l = Math.max(l, sl + stop * 0.12); else h = Math.min(h, sl - stop * 0.12); }
    if (t === t1) { h = Math.max(h, exit); l = Math.min(l, exit); }
    if (t === t0) { h = Math.max(h, entry); l = Math.min(l, entry); }
    out.push([Math.round(t / 1000), round(o, S.d), round(h, S.d), round(l, S.d), round(c, S.d)]);
  }
  return out;
}

// the trader's own review of a trade: feelings, mistakes, grade, plan, setup, sometimes a note
function tags(t, R) {
  const win = t._rr > 0.3, loss = t._rr < -0.3;
  const one = (a) => a[Math.floor(R() * a.length)];
  if (win) return { emotion: one(['Patient', 'Focused', 'Calm', 'Followed rules', 'Patient, Focused', 'Calm, Selective']), mistakes: R() < 0.1 ? 'Closed too early' : '',
    grade: one(['A+', 'A', 'A', 'B']), followed: R() < 0.9 ? 'Yes' : 'Partly', setup: one(SETUPS), notes: R() < 0.22 ? one(NOTES_WIN) : '' };
  if (loss) {
    const bad = R() < 0.45;
    return { emotion: bad ? one(['FOMO', 'Impatient', 'Impatient, FOMO', 'Revenge', 'Distracted']) : one(['Calm', 'Focused', 'Followed rules']),
      mistakes: bad ? one(['Entered early', 'Chased price', 'Moved my stop', 'Traded the news', 'Too many trades']) : '',
      grade: bad ? one(['C', 'F', 'C']) : one(['A', 'B']), followed: bad ? one(['No', 'Partly']) : 'Yes', setup: one(SETUPS), notes: R() < 0.3 ? one(NOTES_LOSS) : '' };
  }
  return { emotion: one(['Calm', 'Patient', 'Anxious']), mistakes: '', grade: 'B', followed: 'Yes', setup: one(SETUPS), notes: '' };
}

module.exports = function demo(app, { db, page, flash, requireAdmin, grantAllActiveEas, grantEaCodes }) {
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const demoId = () => Number((db.prepare("SELECT value FROM settings WHERE key = 'demo_uid'").get() || {}).value) || 0;
  const demoUser = () => { const id = demoId(); return id ? db.prepare('SELECT * FROM users WHERE id = ?').get(id) : null; };
  const isDemo = (u) => !!u && u.id === demoId();
  const tryRun = (sql, ...a) => { try { db.prepare(sql).run(...a); } catch (e) { /* column not in this version */ } };

  // every row of the demo member in every table (journal, plans, accounts, looks, gallery...), user row kept
  function wipe(uid) {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name).filter((n) => n !== 'users');
    for (const t of tables) {
      const cols = db.prepare(`PRAGMA table_info("${t}")`).all().map((c) => c.name);
      if (cols.includes('user_id')) db.prepare(`DELETE FROM "${t}" WHERE user_id = ?`).run(uid);
    }
  }

  function build() {
    let u = demoUser();
    if (!u) {
      const pw = bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 10);   // a random password nobody knows: no one can sign in to it
      const ex = db.prepare('SELECT id FROM users WHERE email = ?').get(DEMO_EMAIL);
      const id = ex ? ex.id : Number(db.prepare("INSERT INTO users (email, name, password_hash, status, created_at) VALUES (?, ?, ?, 'active', datetime('now', '-150 days'))")
        .run(DEMO_EMAIL, DEMO_NAME, pw).lastInsertRowid);
      db.prepare("INSERT INTO settings (key, value) VALUES ('demo_uid', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(id));
      u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    }
    const uid = u.id;
    db.transaction(() => {
      wipe(uid);
      db.prepare(`UPDATE users SET name = ?, is_admin = 0, status = 'active', expires_at = NULL, trial = 0, plan = 'pro', billing = 'annual', plan_request = '',
        student = 0, max_accounts = 10, ny_offset = ?, journal_key = ? WHERE id = ?`).run(DEMO_NAME, OFFSET, crypto.randomBytes(16).toString('hex'), uid);
      tryRun("UPDATE users SET card_handle = '5abi.fx' WHERE id = ?", uid);
      tryRun("UPDATE users SET ins_type = 'all' WHERE id = ?", uid);
      tryRun('UPDATE users SET data_share = 0 WHERE id = ?', uid);   // never part of the shared learning from ended accounts
      tryRun("UPDATE users SET source = 'demo' WHERE id = ?", uid);
      tryRun("UPDATE users SET intro_welcome = 0, intro_reveal = 'never' WHERE id = ?", uid);
      tryRun("UPDATE users SET tour = 'done' WHERE id = ?", uid);
      tryRun("UPDATE users SET whatsnew_seen = '2999-01-01' WHERE id = ?", uid);
      tryRun("UPDATE users SET look = '' WHERE id = ?", uid);
      db.prepare('DELETE FROM user_eas WHERE user_id = ?').run(uid);
      grantAllActiveEas(uid);
      grantEaCodes(uid, ['COPIER']);

      const R = rng(20261211);
      const nowMs = Date.parse(TP.brokerNow(OFFSET).replace(' ', 'T') + 'Z');
      const day = (k) => new Date(nowMs - k * 864e5).toISOString().slice(0, 10);
      const insAcc = db.prepare(`INSERT INTO accounts (user_id, account_number, label, last_check_at, last_check_ea, prop_daily, prop_max, prop_target, prop_start, prop_firm)
        VALUES (?, ?, ?, datetime('now'), 'JOURNAL', ?, ?, ?, ?, ?)`);
      const insMeta = db.prepare('INSERT INTO journal_acct_meta (user_id, account_number, nick, icon, grp, pos) VALUES (?, ?, ?, ?, ?, ?)');
      const cols = ['user_id', 'account_number', 'position_id', 'symbol', 'side', 'lots', 'entry', 'exit', 'sl', 'tp', 'digits', 'open_time', 'close_time',
        'profit', 'commission', 'swap', 'net', 'pips', 'r', 'risk_money', 'risk_pct', 'pct', 'balance_after', 'currency', 'broker', 'tf', 'candles',
        'setup', 'emotion', 'mistakes', 'notes', 'grade', 'followed'];
      const insT = db.prepare(`INSERT INTO journal_trades (${cols.join(', ')}) VALUES (${cols.map((c) => '@' + c).join(', ')})`);
      const all = [];
      ACCOUNTS.forEach((a, i) => {
        const p = a.prop || {};
        insAcc.run(uid, a.num, a.label, p.daily ?? null, p.max ?? null, p.target || null, a.prop ? a.start : null, p.firm || '');
        insMeta.run(uid, a.num, a.nick, a.icon, a.grp, i);
        if (a.status) db.prepare('INSERT INTO journal_acct_status (user_id, account_number, status) VALUES (?, ?, ?)').run(uid, a.num, a.status);
        (a.money || []).forEach(([kind, amount, ago, note]) => db.prepare('INSERT INTO prop_money (user_id, account_number, kind, amount, day, note) VALUES (?, ?, ?, ?, ?, ?)')
          .run(uid, a.num, kind, amount, day(ago), note));
        // each account gets its own dice: the first one that lands in the account's aim (normal, modestly profitable) is kept
        let got = [];
        for (let seed = 1; seed <= 400; seed++) {
          got = tradesFor(a, i, nowMs, rng(seed * 7919 + i * 104729));
          const gain = got.length ? (got[got.length - 1].balance_after / a.start - 1) * 100 : 0;
          const wr = got.filter((t) => t.net > 0).length / Math.max(1, got.length);
          const bySym = {};
          got.forEach((t) => { bySym[t.symbol] = (bySym[t.symbol] || 0) + t.net; });
          if (gain >= a.aim[0] && gain <= a.aim[1] && wr >= 0.44 && wr <= 0.6 && (!a.mix.BTCUSD || bySym.BTCUSD < 0)) break;
        }
        got.forEach((t) => all.push(t));
      });
      all.sort((x, y) => (x.close_time < y.close_time ? -1 : 1));
      const lastIds = [];
      all.forEach((t, i) => {
        const fresh = i >= all.length - 3;   // the latest trades stay untagged, so "Tag trades" has something to show
        const g = fresh || R() < 0.12 ? { setup: '', emotion: '', mistakes: '', notes: '', grade: null, followed: '' } : tags(t, R);
        const row = { ...t, ...g, user_id: uid };
        delete row._rr;
        const id = Number(insT.run(row).lastInsertRowid);
        lastIds.push([id, t]);
      });
      // a few trades that started as a plan on the site (Planner shows them, the trade page shows plan vs result)
      const insP = db.prepare(`INSERT INTO trade_plans (user_id, account_number, symbol, side, entry, sl, tp, risk_pct, setup, reason, source, plan_time, status, trade_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'site', ?, 'matched', ?)`);
      lastIds.filter(([, t]) => t.symbol === 'XAUUSD').slice(-6).forEach(([id, t]) => {
        const at = new Date(Date.parse(t.open_time.replace(' ', 'T') + 'Z') - 12 * 60e3).toISOString().slice(0, 19).replace('T', ' ');
        insP.run(uid, t.account_number, t.symbol, t.side, t.entry, t.sl, t.tp, t.risk_pct, 'London breakout', 'Plan: wait for the retest of the range, stop beyond the wick.', at, id);
      });
      // days the trader chose to sit out
      const noTrade = [['News day', 'Calm', 'CPI at 15:30. Sat on my hands.'], ['Choppy market', 'Patient', 'No clean structure, nothing to do.'], ['Hit my daily goal', 'Confident', '']];
      let k = 2;
      noTrade.forEach(([why, emo, note]) => {
        let d;
        do { d = day(k++); } while ([0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay()) || all.some((t) => t.open_time.startsWith(d)));
        if (k < 40) db.prepare('INSERT OR IGNORE INTO journal_days (user_id, day, reasons, emotion, notes) VALUES (?, ?, ?, ?, ?)').run(uid, d, why, emo, note);
      });
    })();
    return db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
  }

  const stats = (uid) => db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(net), 0) AS net, SUM(net > 0) AS wins,
    COUNT(DISTINCT account_number) AS acc, MIN(open_time) AS first, MAX(close_time) AS last FROM journal_trades WHERE user_id = ?`).get(uid);

  // the owner opens the demo member in this browser; the session remembers who to switch back to
  const openDemo = (req, res) => {
    let u = demoUser();
    if (!u || !stats(u.id).n) u = build();
    req.session.demoBack = req.user.id;
    req.session.uid = u.id;
    req.session.pv = null;
    res.redirect('/journal/desk');
  };
  const exitDemo = (req, res) => {
    const back = req.session && req.session.demoBack;
    const owner = back ? db.prepare('SELECT * FROM users WHERE id = ?').get(back) : null;
    if (!owner || !owner.is_admin || owner.status === 'disabled') { if (req.session) req.session = null; return res.redirect('/login'); }
    req.session.demoBack = null;
    req.session.uid = owner.id;
    req.session.pv = null;
    res.redirect('/admin/demo');
  };

  app.get('/admin/demo', requireAdmin, (req, res) => {
    const u = demoUser();
    const s = u ? stats(u.id) : null;
    const usd = (v) => `${v < 0 ? '−' : '+'}$${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
    page(req, res, 'Demo account', `
      <h1>Demo account</h1>
      <section class="card">
        <h2>For walkthrough videos</h2>
        <p>A separate member called <b>${esc(DEMO_NAME)}</b> with made-up trades on four accounts (a funded 100K, a 50K evaluation, a small live account and an evaluation that passed).
          The stats are profitable but normal: no real member's data and none of yours. Members can't see or open it.</p>
        ${s && s.n ? `<p class="muted">${s.n} trades · ${s.acc} accounts · ${Math.round(100 * s.wins / s.n)}% wins · ${usd(s.net)} · ${esc(String(s.first).slice(0, 10))} to ${esc(String(s.last).slice(0, 10))}</p>` : '<p class="muted">Not built yet: it is made the first time you open it.</p>'}
        <div class="row" style="gap:10px;flex-wrap:wrap">
          <form method="post" action="/admin/demo/open"><button>Open demo account</button></form>
          <form method="post" action="/admin/demo/reset" onsubmit="return confirm('Build the demo again? Anything you changed in it is replaced, and the dates move up to today.')"><button class="secondary">Rebuild demo data</button></form>
        </div>
        <p class="small muted">This browser switches to the demo member. To come back, press <b>Back to my account</b> in the small pill at the bottom left (× hides it while you record), or open <b>/demo/exit</b>.
          Rebuild before recording on another day so the latest trades are from this week.</p>
      </section>`);
  });
  app.post('/admin/demo/open', requireAdmin, openDemo);
  app.post('/admin/demo/reset', requireAdmin, (req, res) => { build(); flash(req, 'ok', 'Demo account rebuilt with fresh dates.'); res.redirect('/admin/demo'); });
  app.get('/demo/exit', exitDemo);
  app.post('/demo/exit', exitDemo);
  // the demo member keeps no password of its own (opened only from Admin)
  app.use(['/password'], (req, res, next) => (isDemo(req.user) && req.method === 'POST' ? res.redirect('/journal') : next()));

  return { isDemo, build };
};

// small pill shown only while the owner is inside the demo account (src/views.js layout)
module.exports.pill = (req) => (req.session && req.session.demoBack ? `<div class="demo-pill" id="demoPill" role="status">
  <span>Demo account</span><form method="post" action="/demo/exit"><button type="submit">Back to my account</button></form>
  <button type="button" class="demo-x" aria-label="Hide while recording" onclick="sessionStorage.setItem('demoPillOff','1');this.parentNode.remove()">×</button>
  <script>if(sessionStorage.getItem('demoPillOff'))document.getElementById('demoPill').remove()</script>
  <style>.demo-pill{position:fixed;left:14px;bottom:14px;z-index:9999;display:flex;align-items:center;gap:8px;padding:6px 8px 6px 12px;border-radius:999px;background:rgba(12,12,16,.86);border:1px solid rgba(255,90,31,.45);backdrop-filter:blur(10px);font:600 12px Manrope,system-ui,sans-serif;color:#e9e9ee}
  .demo-pill form{margin:0}.demo-pill button{margin:0;padding:5px 10px;border-radius:999px;font:600 12px Manrope,system-ui,sans-serif;text-transform:none;letter-spacing:0;background:#ff5a1f;color:#fff;border:0;cursor:pointer;min-height:0;box-shadow:none}
  @media (max-width:760px){.demo-pill{bottom:calc(92px + env(safe-area-inset-bottom))}}
  .demo-pill .demo-x{width:24px;height:24px;padding:0;background:transparent;color:#9a9aa5;font-size:16px;line-height:1}</style></div>` : '');
module.exports.ACCOUNTS = ACCOUNTS;
