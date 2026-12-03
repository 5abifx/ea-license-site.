// Copier hub (/copier tabs): every copier account from the journal, grouped by firm and phase, with its copy
// settings (copy on/off, daily loss limit, max size, blocked sessions), the trades grouped into "copies"
// (same symbol and side opened within 2 minutes on several accounts) and Copy health (copies that should
// have landed and did not, with the reason). Futures accounts come from the NinjaTrader journal add-on,
// MT5 ones from the Journal EA. The settings are read by the copier itself (GET /api/copier/rules),
// so the website is never in the copy path.
const MANUAL = '0';
const PHASES = ['ev', 'fu', 'li'];
const SESS = ['as', 'ld', 'ny', 'cl'];
const RULE_KEYS = { ev: ['stopTarget', 'halfNear', 'consistency', 'minDays'], fu: ['payoutGuard', 'lossStop', 'maxContracts', 'newsLock'], li: ['riskTrade', 'lossStop', 'sizeByBalance', 'weekendClose'] };
const DEFAULT_RULES = {
  ev: { stopTarget: 1, halfNear: 1, consistency: 1, minDays: 0 },
  fu: { payoutGuard: 1, lossStop: 1, maxContracts: 1, newsLock: 0 },
  li: { riskTrade: 1, lossStop: 1, sizeByBalance: 1, weekendClose: 0 },
  sessions: { as: 0, ld: 1, ny: 1, cl: 0 },   // 1 = copying allowed
};
// firm from the account name / broker server / label (members can change it on the Accounts tab)
const FIRMS = [
  [/apex|^pa-?apex|^apex/i, 'Apex'], [/topstep|^tsx|express funded/i, 'Topstep'], [/myfundedfut|mffu/i, 'MyFundedFutures'],
  [/take ?profit ?trader|^tpt/i, 'Take Profit Trader'], [/tradeify/i, 'Tradeify'], [/alpha ?futures|^aff/i, 'Alpha Futures'],
  [/bulenox/i, 'Bulenox'], [/lucid/i, 'Lucid Trading'], [/earn2trade|e2t/i, 'Earn2Trade'], [/ftmo/i, 'FTMO'],
  [/fundednext/i, 'FundedNext'], [/fundingpips/i, 'FundingPips'], [/the ?5ers|5ers/i, 'The5ers'], [/goat/i, 'GoatFunded'],
];
const PROP_FIRM_KEYS = { fundednext: 'FundedNext', ftmo: 'FTMO', fundingpips: 'FundingPips', the5ers: 'The5ers' };
const guessFirm = (a) => {
  const s = `${a.account_number} ${a.broker || ''} ${a.label || ''}`;
  const hit = FIRMS.find(([re]) => re.test(s));
  if (hit) return hit[1];
  if (a.prop_firm && PROP_FIRM_KEYS[a.prop_firm]) return PROP_FIRM_KEYS[a.prop_firm];
  return '';
};
const guessPhase = (a, firm) => {
  const s = `${a.account_number} ${a.broker || ''} ${a.label || ''}`;
  if (/eval|combine|challenge|phase ?1|step ?1|trial/i.test(s)) return 'ev';
  if (/^pa-|funded|express|xfa|master|payout/i.test(s)) return 'fu';
  if (a.prop_target) return 'ev';
  if (firm || a.prop_daily || a.prop_max) return 'fu';
  return 'li';
};
const symRoot = (s) => String(s || '').toUpperCase().split(/[\s.]/)[0].replace(/[FGHJKMNQUVXZ]\d{1,2}$/, '').slice(0, 12);
const tsec = (t) => { const x = Date.parse(String(t || '').replace(' ', 'T').slice(0, 19) + 'Z'); return Number.isFinite(x) ? x / 1000 : 0; };
const dayOf = (t) => String(t || '').slice(0, 10);
const r2 = (v) => Math.round(v * 100) / 100;

function setup(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS copier_accounts (
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_number TEXT NOT NULL,
  firm           TEXT,
  phase          TEXT,
  copy_on        INTEGER NOT NULL DEFAULT 1,
  loss_limit     REAL,
  max_size       REAL,
  locks          TEXT,
  updated_at     TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, account_number)
);
CREATE TABLE IF NOT EXISTS copier_rules (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data       TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);`);
}

function rulesOf(db, userId) {
  const row = db.prepare('SELECT data FROM copier_rules WHERE user_id = ?').get(userId);
  let d = {};
  try { d = row ? JSON.parse(row.data) : {}; } catch (e) { d = {}; }
  const out = {};
  for (const k of [...PHASES, 'sessions']) out[k] = Object.assign({}, DEFAULT_RULES[k], d[k] || {});
  return out;
}

// every account the member trades (not hidden, not ended, not the manual log), with its copier settings
function accountsOf(db, userId) {
  const live = db.prepare('SELECT account_number, label, prop_daily, prop_max, prop_target, prop_start, prop_consistency, prop_firm FROM accounts WHERE user_id = ?').all(userId);
  const hidden = new Set(db.prepare('SELECT account_number FROM journal_hidden WHERE user_id = ?').all(userId).map((r) => r.account_number));
  let ended = new Set();
  try { ended = new Set(db.prepare("SELECT account_number FROM journal_acct_status WHERE user_id = ? AND status IN ('blown','ended')").all(userId).map((r) => r.account_number)); } catch (e) { /* older db */ }
  const stats = Object.fromEntries(db.prepare(`SELECT account_number, COUNT(*) AS n, SUM(net) AS net, MAX(broker) AS broker, MAX(currency) AS cur,
      MAX(CASE WHEN manual = 1 THEN '' ELSE platform END) AS platform FROM journal_trades WHERE user_id = ? GROUP BY account_number`).all(userId)
    .map((r) => [r.account_number, r]));
  const set = Object.fromEntries(db.prepare('SELECT * FROM copier_accounts WHERE user_id = ?').all(userId).map((r) => [r.account_number, r]));
  return live.filter((a) => a.account_number !== MANUAL && !hidden.has(a.account_number) && !ended.has(a.account_number)).map((a) => {
    const s = stats[a.account_number] || {};
    const c = set[a.account_number] || {};
    const base = Object.assign({}, a, { broker: s.broker || '' });
    const firm = c.firm || guessFirm(base);
    let locks = null;
    try { locks = c.locks ? JSON.parse(c.locks) : null; } catch (e) { locks = null; }
    return {
      num: a.account_number, label: a.label || '', broker: s.broker || '', platform: s.platform || 'MT5', ccy: s.cur || 'USD',
      firm: firm || (s.platform === 'NinjaTrader' || s.platform === 'Quantower' ? 'Futures' : 'Live'), firmSet: !!c.firm,
      phase: PHASES.includes(c.phase) ? c.phase : guessPhase(base, firm),
      copy: c.copy_on === undefined ? 1 : c.copy_on ? 1 : 0, loss: c.loss_limit ?? null, size: c.max_size ?? null, locks,
      prop: { daily: a.prop_daily, max: a.prop_max, target: a.prop_target, start: a.prop_start, consistency: a.prop_consistency },
      n: s.n || 0, net: s.net || 0,
    };
  });
}

// the whole page's data (one query of the last 40 days of trades + a few sums)
function hubData(db, userId, today) {
  const accts = accountsOf(db, userId);
  const byNum = new Map(accts.map((a) => [a.num, a]));
  const nums = accts.map((a) => a.num);
  const rules = rulesOf(db, userId);
  if (!nums.length) return { accounts: [], days: {}, groups: [], health: null, rules, today, payouts: { month: 0, list: [] } };
  const qs = nums.map(() => '?').join(',');
  const trades = db.prepare(`SELECT account_number AS a, symbol, side, lots, entry, exit, digits, open_time, close_time, net, balance_after, manual
    FROM journal_trades WHERE user_id = ? AND account_number IN (${qs}) AND close_time >= strftime('%Y-%m-%dT%H:%M:%S', 'now', '-40 days')
    ORDER BY open_time`).all(userId, ...nums);
  // balance: start (prop rules) + every trade, else the last balance the platform sent
  const sums = Object.fromEntries(db.prepare(`SELECT account_number AS a, SUM(net) AS net FROM journal_trades WHERE user_id = ? AND account_number IN (${qs}) GROUP BY account_number`).all(userId, ...nums).map((r) => [r.a, r.net || 0]));
  const lastBal = Object.fromEntries(db.prepare(`SELECT account_number AS a, balance_after AS b FROM journal_trades t WHERE user_id = ? AND account_number IN (${qs})
    AND balance_after IS NOT NULL AND close_time = (SELECT MAX(close_time) FROM journal_trades WHERE user_id = t.user_id AND account_number = t.account_number AND balance_after IS NOT NULL)`).all(userId, ...nums).map((r) => [r.a, r.b]));
  const month = today.slice(0, 7);
  const days = {};
  for (const a of accts) {
    a.balance = a.prop.start > 0 ? r2(a.prop.start + (sums[a.num] || 0)) : lastBal[a.num] ?? null;
    a.start = a.prop.start > 0 ? a.prop.start : null;
    a.today = 0; a.month = 0; a.lotsToday = 0; a.used = 0; a.series = [];
    // daily loss limit in money: the member's own number, else the prop rule (% of start)
    a.limit = a.loss != null ? a.loss : a.prop.daily && a.start ? r2(a.prop.daily / 100 * a.start) : null;
    if (a.prop.max && a.start) { const floor = a.start * (1 - a.prop.max / 100); a.ddLeft = a.balance != null ? r2(a.balance - floor) : null; a.ddAllow = r2(a.start - floor); }
    if (a.prop.target && a.start && a.balance != null) a.target = Math.max(0, Math.min(1, (a.balance - a.start) / (a.prop.target / 100 * a.start)));
  }
  let run = {}, manualSeen = false;
  let low = {};
  for (const t of [...trades].sort((x, y) => (x.close_time < y.close_time ? -1 : 1))) {
    const a = byNum.get(t.a); if (!a) continue;
    const d = dayOf(t.close_time), v = t.net || 0;
    const D = days[d] || (days[d] = { v: 0, acc: {} });
    D.v = r2(D.v + v); D.acc[t.a] = r2((D.acc[t.a] || 0) + v);
    if (t.manual) { D.man = 1; manualSeen = true; }   // a typed-in trade: cards from this day get no verified tick
    if (d.slice(0, 7) === month) a.month = r2(a.month + v);
    a.series.push(v);
    if (d === today) {
      a.today = r2(a.today + v); a.lotsToday = r2(a.lotsToday + (t.lots || 0));
      run[t.a] = (run[t.a] || 0) + v; low[t.a] = Math.min(low[t.a] || 0, run[t.a]); a.used = r2(-low[t.a]);
    }
  }
  for (const a of accts) { let c = 0; a.series = a.series.slice(-24).map((v) => (c += v, r2(c))); }

  // copies: same symbol + side opened within 120 s on different accounts
  const groups = [];
  const open = new Map();
  for (const t of trades) {
    const a = byNum.get(t.a); if (!a) continue;
    const fam = a.platform === 'MT5' ? 'mt5' : 'fut';
    const key = `${fam}|${symRoot(t.symbol)}|${t.side}`;
    const ts = tsec(t.open_time);
    let g = open.get(key);
    if (!g || ts - g.ts > 120 || g.copies.some((c) => c.a === t.a)) {
      g = { key, fam, ts, t: String(t.open_time).slice(0, 16), d: dayOf(t.open_time), sym: symRoot(t.symbol), side: t.side, copies: [], digits: t.digits };
      open.set(key, g); groups.push(g);
    }
    if (t.manual) g.man = 1;
    g.copies.push({ a: t.a, lots: t.lots, entry: t.entry, net: r2(t.net || 0), delay: Math.max(0, Math.round((ts - g.ts) * 10) / 10) });
  }
  for (const g of groups) {
    const lead = g.copies[0];
    const pt = 10 ** -(Number.isFinite(g.digits) ? g.digits : 2);
    g.lead = lead.a; g.total = r2(g.copies.reduce((s, c) => s + c.net, 0));
    g.copies.forEach((c) => { c.fill = lead.entry && c.entry ? Math.round(((g.side === 'BUY' ? c.entry - lead.entry : lead.entry - c.entry) / pt) * 10) / 10 : 0; });
    delete g.key; delete g.ts; delete g.digits;
  }

  // Copy health, last 7 days: a copy group missing an account that copies the same platform
  const since = new Date(Date.parse(today + 'T00:00:00Z') - 6 * 864e5).toISOString().slice(0, 10);
  const recent = groups.filter((g) => g.d >= since && g.copies.length >= 2);
  const active = { mt5: new Set(), fut: new Set() };
  recent.forEach((g) => g.copies.forEach((c) => active[g.fam].add(c.a)));
  let copied = 0, missed = 0, skipped = 0;
  const why = {}, miss = {};
  for (const g of recent) {
    copied += g.copies.length;
    const avg = g.total / g.copies.length;
    for (const num of active[g.fam]) {
      if (g.copies.some((c) => c.a === num)) continue;
      const a = byNum.get(num);
      const dayLoss = days[g.d] && days[g.d].acc[num];
      if (!a.copy) { skipped++; why.off = (why.off || 0) + 1; continue; }
      if (a.limit && dayLoss != null && dayLoss <= -a.limit) { skipped++; why.limit = (why.limit || 0) + 1; continue; }
      if (a.phase === 'ev' && a.target >= 1) { skipped++; why.target = (why.target || 0) + 1; continue; }
      missed++;
      const m = miss[num] || (miss[num] = { a: num, n: 0, est: 0, last: null });
      m.n++; m.est = r2(m.est + avg); m.last = `${g.sym} ${g.side === 'BUY' ? 'long' : 'short'} ${g.t.slice(5, 10).replace('-', '/')} ${g.t.slice(11)}`;
    }
  }
  const health = recent.length ? { pct: copied + missed ? Math.round(copied / (copied + missed) * 1000) / 10 : 100, copied, missed, skipped, why,
    issues: Object.values(miss).sort((x, y) => y.n - x.n).slice(0, 3) } : null;

  let payouts = { month: 0, list: [] };
  try {
    const p = db.prepare(`SELECT account_number AS a, amount, day FROM prop_money WHERE user_id = ? AND kind = 'payout' AND substr(day, 1, 7) = ? ORDER BY day DESC`).all(userId, month);
    payouts = { month: r2(p.reduce((s, x) => s + x.amount, 0)), list: p.filter((x) => byNum.has(x.a)).slice(0, 6) };
  } catch (e) { /* prop book not set up */ }

  accts.forEach((a) => { delete a.prop; });
  return { accounts: accts, days, groups: groups.slice(-400), health, rules, today, payouts, manual: manualSeen };
}

const num = (v, max) => { const x = Number(String(v ?? '').replace(/[$,\s]/g, '')); return String(v ?? '').trim() !== '' && Number.isFinite(x) && x > 0 && x <= max ? x : null; };

// one change from the Accounts tab (validated field by field)
function saveAccount(db, userId, body) {
  const acct = String(body.account || '');
  if (!db.prepare('SELECT 1 FROM accounts WHERE user_id = ? AND account_number = ?').get(userId, acct)) return 'unknown account';
  db.prepare('INSERT OR IGNORE INTO copier_accounts (user_id, account_number) VALUES (?, ?)').run(userId, acct);
  const set = (col, v) => db.prepare(`UPDATE copier_accounts SET ${col} = ?, updated_at = datetime('now') WHERE user_id = ? AND account_number = ?`).run(v, userId, acct);
  const f = String(body.field || ''), v = body.value;
  if (f === 'copy') set('copy_on', v ? 1 : 0);
  else if (f === 'loss') set('loss_limit', num(v, 1e7));
  else if (f === 'size') set('max_size', num(v, 1e4));
  else if (f === 'phase') { if (!PHASES.includes(v)) return 'bad phase'; set('phase', v); }
  else if (f === 'firm') { const s = String(v || '').replace(/[<>]/g, '').trim().slice(0, 30); set('firm', s || null); }
  else if (f === 'locks') { if (!Array.isArray(v)) return 'bad locks'; set('locks', JSON.stringify(SESS.filter((k) => v.includes(k)))); }
  else return 'bad field';
  return null;
}

function saveRules(db, userId, body) {
  const cur = rulesOf(db, userId);
  const p = String(body.phase || ''), k = String(body.key || '');
  if (p === 'sessions') { if (!SESS.includes(k)) return 'bad session'; cur.sessions[k] = body.value ? 1 : 0; }
  else if (RULE_KEYS[p] && RULE_KEYS[p].includes(k)) cur[p][k] = body.value ? 1 : 0;
  else return 'bad rule';
  db.prepare(`INSERT INTO copier_rules (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')`).run(userId, JSON.stringify(cur));
  return null;
}

// what the copier add-on reads every few seconds (by link key): which accounts copy, their limits and blocked sessions
function rulesFeed(db, userId) {
  const r = rulesOf(db, userId);
  return {
    rules: r,
    accounts: accountsOf(db, userId).map((a) => ({ account: a.num, firm: a.firm, phase: a.phase, copy: !!a.copy, lossLimit: a.loss, maxSize: a.size,
      blocked: a.locks || SESS.filter((k) => !r.sessions[k]) })),
  };
}

module.exports = { setup, hubData, saveAccount, saveRules, rulesFeed, rulesOf, guessFirm, guessPhase, symRoot };
