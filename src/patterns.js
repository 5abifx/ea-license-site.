// Shared learning for Insights: every ENDED account (blown / passed / paid out) adds one anonymous row to pattern_book:
// which mistakes it had (src/story.js causes) and how it ended. Rows hold no user id, name, account number or trade,
// only a one-way key (so an account is counted once and can be taken out again). Read back as plain lines such as
// "Of 140 ended accounts with this, 82% blew", shown only once MIN_N accounts stand behind the number.
// Members can opt out quietly in Settings > Your data (users.data_share = 0). Refreshed every 6 hours.
const crypto = require('crypto');
const story = require('./story');
const desk = require('./desk');

const MIN_N = 20;
const CAUSES = ['size', 'nostop', 'revenge', 'overtrade', 'hold', 'session', 'bigday'];
const SALT = process.env.PATTERN_SALT || process.env.SESSION_SECRET || 'pattern-book';
const keyOf = (uid, acct) => crypto.createHash('sha256').update(`${SALT}|${uid}|${acct}`).digest('hex').slice(0, 32);

function init(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS pattern_book (
    k          TEXT PRIMARY KEY,
    ended      TEXT NOT NULL,              -- blown / passed / payout
    trades     INTEGER NOT NULL,
    normal_day INTEGER,                    -- usual trades a day early on
    max_day    INTEGER,                    -- most trades in one day
    steady     INTEGER,                    -- % of trades at the usual size
    r_per      REAL,                       -- R a trade
    causes     TEXT NOT NULL DEFAULT '',   -- causes that cost at least half an R, comma separated
    main       TEXT NOT NULL DEFAULT '',
    updated    TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'data_share')) db.exec('ALTER TABLE users ADD COLUMN data_share INTEGER NOT NULL DEFAULT 1');
}

const COLS = 'id, account_number, symbol, side, lots, entry, exit, sl, tp, open_time, close_time, net, r, risk_pct, risk_money, balance_after, mfe, mae, setup';

// one row for one ended account, from its own trades
function rowOf(trades, status, offset) {
  const S = story.storyOf(trades, { status, sessionOf: (t) => desk.sessionOf(t, offset) });
  if (!S) return null;
  const perDay = {};
  S.pts.forEach((p) => { perDay[p.day] = (perDay[p.day] || 0) + 1; });
  const sc = story.scoreOf(S.pts);
  return { ended: status, trades: S.pts.length, normal_day: S.normalDay, max_day: Math.max(...Object.values(perDay)), steady: sc.steady,
    r_per: Math.round(sc.rPer * 100) / 100, causes: S.causes.map((c) => c.key).join(','), main: S.main ? S.main.key : '' };
}

// one account at a time with a pause between, so the 0.5 CPU server keeps answering pages while it runs (CLAUDE.md)
async function refresh(db) {
  const ended = db.prepare(`SELECT s.user_id, s.account_number, s.status, u.data_share, u.ny_offset FROM journal_acct_status s JOIN users u ON u.id = s.user_id
    WHERE s.status IN ('blown', 'passed', 'payout')`).all();
  const up = db.prepare(`INSERT INTO pattern_book (k, ended, trades, normal_day, max_day, steady, r_per, causes, main, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(k) DO UPDATE SET ended = excluded.ended, trades = excluded.trades, normal_day = excluded.normal_day, max_day = excluded.max_day, steady = excluded.steady,
      r_per = excluded.r_per, causes = excluded.causes, main = excluded.main, updated = excluded.updated`);
  const del = db.prepare('DELETE FROM pattern_book WHERE k = ?');
  const get = db.prepare(`SELECT ${COLS} FROM journal_trades WHERE user_id = ? AND account_number = ? ORDER BY close_time LIMIT 5000`);
  let n = 0;
  for (const e of ended) {
    const k = keyOf(e.user_id, e.account_number);
    if (!e.data_share) { del.run(k); continue; }
    const r = rowOf(get.all(e.user_id, e.account_number), e.status, e.ny_offset ?? desk.NY_DEFAULT);
    if (!r) del.run(k);
    else { up.run(k, r.ended, r.trades, r.normal_day, r.max_day, r.steady, r.r_per, r.causes, r.main); n++; }
    await new Promise((res) => setImmediate(res));
  }
  return n;
}

// take one member out of the book right away (opt-out, account deleted)
function forget(db, uid) {
  db.prepare('SELECT account_number FROM journal_acct_status WHERE user_id = ?').all(uid).forEach((a) => db.prepare('DELETE FROM pattern_book WHERE k = ?').run(keyOf(uid, a.account_number)));
}

// "Of N ended accounts with this, X% blew. Without it, Y%." null until MIN_N accounts had it
function causeStats(db, cause) {
  if (!CAUSES.includes(cause)) return null;
  const rows = db.prepare('SELECT ended, causes FROM pattern_book').all();
  const has = rows.filter((r) => r.causes.split(',').includes(cause)), not = rows.filter((r) => !r.causes.split(',').includes(cause));
  if (has.length < MIN_N) return null;
  const blew = (l) => (l.length ? Math.round((l.filter((r) => r.ended === 'blown').length / l.length) * 100) : null);
  return { total: rows.length, n: has.length, blew: blew(has), without: not.length >= MIN_N ? blew(not) : null };
}

// the trades-a-day line where most accounts blew: first max_day bucket (2..12) with MIN_N accounts and 60%+ blown
function dayLine(db) {
  const rows = db.prepare('SELECT ended, max_day FROM pattern_book WHERE max_day IS NOT NULL').all();
  for (let d = 2; d <= 12; d++) {
    const l = rows.filter((r) => r.max_day >= d);
    if (l.length < MIN_N) break;
    const p = Math.round((l.filter((r) => r.ended === 'blown').length / l.length) * 100);
    if (p >= 60) return { day: d, n: l.length, blew: p };
  }
  return null;
}

function schedule(db) {
  if (process.env.PATTERNS_OFF === '1' || process.env.NODE_ENV === 'test') return;
  const run = () => refresh(db).catch((e) => console.error('pattern book refresh failed:', e.message));
  setTimeout(run, 30000).unref();
  setInterval(run, 6 * 3600e3).unref();
}

module.exports = { init, refresh, forget, causeStats, dayLine, schedule, keyOf, MIN_N };
