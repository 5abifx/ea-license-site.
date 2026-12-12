const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(path.join(DATA_DIR, 'ea-files'), { recursive: true });

const db = new Database(path.join(DATA_DIR, 'licenses.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  is_admin      INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'pending',   -- pending | active | disabled
  max_accounts  INTEGER NOT NULL DEFAULT 10,
  expires_at    TEXT,                               -- NULL = never expires
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS eas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT NOT NULL UNIQUE,                 -- short id the EA sends, e.g. GOLD_SCALPER
  name        TEXT NOT NULL,
  version     TEXT NOT NULL DEFAULT '1.0',
  description TEXT NOT NULL DEFAULT '',
  file_name   TEXT,                                 -- original file name shown to users
  file_path   TEXT,                                 -- stored file name inside data/ea-files
  active      INTEGER NOT NULL DEFAULT 1,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Which EAs each user is licensed for
CREATE TABLE IF NOT EXISTS user_eas (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ea_id   INTEGER NOT NULL REFERENCES eas(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, ea_id)
);

-- MT5 account numbers a user registered (shared by all of that user's EAs)
CREATE TABLE IF NOT EXISTS accounts (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_number TEXT NOT NULL,
  label          TEXT NOT NULL DEFAULT '',
  last_check_at  TEXT,
  last_check_ea  TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, account_number)
);
CREATE INDEX IF NOT EXISTS idx_accounts_number ON accounts(account_number);

-- Trades sent by the Trade Journal EA (one row per closed position)
CREATE TABLE IF NOT EXISTS journal_trades (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_number TEXT NOT NULL,
  position_id    TEXT NOT NULL,
  symbol         TEXT NOT NULL,
  side           TEXT NOT NULL,                     -- BUY | SELL
  lots           REAL, entry REAL, exit REAL, sl REAL, tp REAL, digits INTEGER,
  open_time      TEXT, close_time TEXT,             -- broker time, ISO without zone
  profit REAL, commission REAL, swap REAL, net REAL,
  pips REAL, r REAL, risk_money REAL, risk_pct REAL, pct REAL, balance_after REAL,
  mfe REAL, mae REAL, magic INTEGER, comment TEXT, currency TEXT, broker TEXT, tf TEXT,
  partials       TEXT NOT NULL DEFAULT '[]',        -- JSON [{time, price, lots, profit}]
  candles        TEXT NOT NULL DEFAULT '[]',        -- JSON [[unix, o, h, l, c]]
  setup TEXT NOT NULL DEFAULT '', emotion TEXT NOT NULL DEFAULT '', mistakes TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '', rating INTEGER,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, account_number, position_id)
);
CREATE INDEX IF NOT EXISTS idx_journal_user_close ON journal_trades(user_id, close_time);
CREATE INDEX IF NOT EXISTS idx_journal_user_acct_close ON journal_trades(user_id, account_number, close_time);
`);

// Columns added after the first release
const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
if (!userCols.includes('journal_key')) db.exec('ALTER TABLE users ADD COLUMN journal_key TEXT');
if (!userCols.includes('card_handle')) db.exec("ALTER TABLE users ADD COLUMN card_handle TEXT NOT NULL DEFAULT ''");
if (!userCols.includes('google_sub')) {   // Google account id for "Sign in with Google"
  db.exec('ALTER TABLE users ADD COLUMN google_sub TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google ON users(google_sub)');
}
if (!userCols.includes('trial')) db.exec('ALTER TABLE users ADD COLUMN trial INTEGER NOT NULL DEFAULT 0');   // 1 = on the free trial, not paid yet
if (!userCols.includes('plan')) db.exec("ALTER TABLE users ADD COLUMN plan TEXT NOT NULL DEFAULT ''");              // paid plan id (src/plans.js)
if (!userCols.includes('billing')) db.exec("ALTER TABLE users ADD COLUMN billing TEXT NOT NULL DEFAULT ''");        // monthly | annual
if (!userCols.includes('plan_request')) db.exec("ALTER TABLE users ADD COLUMN plan_request TEXT NOT NULL DEFAULT ''"); // "katana:annual" picked on /subscribe, waiting for payment
if (!userCols.includes('ref_code')) { db.exec('ALTER TABLE users ADD COLUMN ref_code TEXT'); db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_ref_code ON users(ref_code)'); }
if (!userCols.includes('referred_by')) db.exec('ALTER TABLE users ADD COLUMN referred_by INTEGER');                 // user id of the referrer
if (!userCols.includes('student')) db.exec('ALTER TABLE users ADD COLUMN student INTEGER NOT NULL DEFAULT 0');           // 1 = mentorship student: unlocks student-only tools (Auction Compass)
if (!userCols.includes('ref_rewarded')) db.exec('ALTER TABLE users ADD COLUMN ref_rewarded INTEGER NOT NULL DEFAULT 0'); // 1 = first payment done, referrer rewarded

// Prop firm rules per account for the Insights page (percent of the start balance; start balance optional)
const accCols = db.prepare('PRAGMA table_info(accounts)').all().map((c) => c.name);
for (const c of ['prop_daily', 'prop_max', 'prop_target', 'prop_start', 'prop_consistency']) if (!accCols.includes(c)) db.exec(`ALTER TABLE accounts ADD COLUMN ${c} REAL`);
if (!accCols.includes('prop_firm')) db.exec("ALTER TABLE accounts ADD COLUMN prop_firm TEXT NOT NULL DEFAULT ''");   // preset key (src/desk.js FIRMS)
// the trader's own name and icon for an account (accounts column; any account with trades, ended ones too)
db.exec(`CREATE TABLE IF NOT EXISTS journal_acct_meta (
  user_id        INTEGER NOT NULL,
  account_number TEXT NOT NULL,
  nick           TEXT NOT NULL DEFAULT '',
  icon           TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (user_id, account_number)
)`);
{ const mc = db.prepare('PRAGMA table_info(journal_acct_meta)').all().map((c) => c.name);
  if (!mc.includes('grp')) db.exec("ALTER TABLE journal_acct_meta ADD COLUMN grp TEXT NOT NULL DEFAULT ''");   // accounts column group (src/journal.js ACCT_GROUPS)
  if (!mc.includes('pos')) db.exec('ALTER TABLE journal_acct_meta ADD COLUMN pos INTEGER'); }                    // order the trader dragged the cards into
// hours between New York time and the trader's MT5 server clock (most prop servers: NY + 7)
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'ny_offset')) db.exec('ALTER TABLE users ADD COLUMN ny_offset INTEGER NOT NULL DEFAULT 7');

// Journal: 1 = the trader typed the original stop-loss on the trade page, so EA re-sends keep it
const jCols = db.prepare('PRAGMA table_info(journal_trades)').all().map((c) => c.name);
if (!jCols.includes('sl_edited')) db.exec('ALTER TABLE journal_trades ADD COLUMN sl_edited INTEGER NOT NULL DEFAULT 0');
// Log trade / tagging (src/logtrade.js): A+..F grade, followed the plan (Yes/Partly/No), 1 = typed in by hand
if (!jCols.includes('grade')) {
  db.exec('ALTER TABLE journal_trades ADD COLUMN grade TEXT');
  db.exec(`UPDATE journal_trades SET grade = CASE rating WHEN 5 THEN 'A+' WHEN 4 THEN 'A' WHEN 3 THEN 'B' WHEN 2 THEN 'C' WHEN 1 THEN 'F' END WHERE rating IS NOT NULL`);
}
if (!jCols.includes('followed')) db.exec("ALTER TABLE journal_trades ADD COLUMN followed TEXT NOT NULL DEFAULT ''");
if (!jCols.includes('manual')) db.exec('ALTER TABLE journal_trades ADD COLUMN manual INTEGER NOT NULL DEFAULT 0');
// 1 = part of the position is closed (partial booked) but the rest is still running; the EA re-sends it on the final close
if (!jCols.includes('still_open')) db.exec('ALTER TABLE journal_trades ADD COLUMN still_open INTEGER NOT NULL DEFAULT 0');
// trading platform that sent the trade: MT5, NinjaTrader or Quantower (journal shows it per account)
if (!jCols.includes('platform')) db.exec("ALTER TABLE journal_trades ADD COLUMN platform TEXT NOT NULL DEFAULT 'MT5'");
// Auction Compass NT signals (src/compass-score.js): JSON of why the signal was taken (checks, level, events, rules version)
if (!jCols.includes('signal')) db.exec('ALTER TABLE journal_trades ADD COLUMN signal TEXT');
// extra downloads of an EA for other platforms (Trade Journal for NinjaTrader 8 / Quantower)
const eaCols = db.prepare('PRAGMA table_info(eas)').all().map((c) => c.name);
for (const c of ['nt_file_name', 'nt_file_path', 'qt_file_name', 'qt_file_path']) if (!eaCols.includes(c)) db.exec(`ALTER TABLE eas ADD COLUMN ${c} TEXT`);
// days the trader chose not to trade, with why and how they felt
db.exec(`CREATE TABLE IF NOT EXISTS journal_days (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        TEXT NOT NULL,
  reasons    TEXT NOT NULL DEFAULT '',
  emotion    TEXT NOT NULL DEFAULT '',
  notes      TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, day)
)`);
// A stop at entry or in profit (break-even / trailed before the journal saw the first stop)
// is not a risk, so R and risk % cannot be worked out from it.
db.exec(`UPDATE journal_trades SET r = NULL, risk_money = NULL, risk_pct = NULL
  WHERE sl_edited = 0 AND sl IS NOT NULL AND entry IS NOT NULL AND r IS NOT NULL
    AND ((side = 'BUY' AND sl >= entry) OR (side = 'SELL' AND sl <= entry))`);

// Every MT5 account number ever used on a free trial, so one account cannot get a second trial with a new email
db.exec(`CREATE TABLE IF NOT EXISTS trial_accounts (
  account_number TEXT PRIMARY KEY,
  user_id        INTEGER NOT NULL,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
)`);

// Journal accounts the user chose to hide (left out of the account tabs and "All accounts"; trades are kept)
// how a journal account ended (blown / passed / paid out). No row = active, or "ended" once it is off My Tools.
// Kept by account number, so the label stays after the account is removed from My Tools.
db.exec(`CREATE TABLE IF NOT EXISTS journal_acct_status (
  user_id        INTEGER NOT NULL,
  account_number TEXT NOT NULL,
  status         TEXT NOT NULL,
  set_at         TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, account_number)
)`);
db.exec(`CREATE TABLE IF NOT EXISTS journal_hidden (
  user_id        INTEGER NOT NULL,
  account_number TEXT NOT NULL,
  PRIMARY KEY (user_id, account_number)
)`);

// Sales track record for the Admin dashboard (src/sales.js): one row per trial start, payment or cancel.
// kind: trial | ea | mentorship | cancel. amount = US dollars actually paid (NULL when not known).
db.exec(`CREATE TABLE IF NOT EXISTS sales_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  kind       TEXT NOT NULL,
  plan       TEXT NOT NULL DEFAULT '',
  billing    TEXT NOT NULL DEFAULT '',
  amount     REAL,
  via        TEXT NOT NULL DEFAULT '',   -- stripe | admin | signup
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_sales_log_at ON sales_log(created_at)');
db.exec('CREATE INDEX IF NOT EXISTS idx_sales_log_user ON sales_log(user_id, kind)');
const logSale = (userId, kind, { plan = '', billing = '', amount = null, via = '' } = {}) => {
  try {
    db.prepare('INSERT INTO sales_log (user_id, kind, plan, billing, amount, via) VALUES (?, ?, ?, ?, ?, ?)')
      .run(Number(userId), kind, plan || '', billing || '', amount == null || Number.isNaN(Number(amount)) ? null : Number(amount), via);
  } catch (e) { console.error('sales_log:', e.message); }   // never break a payment over the log
};

// Unique visitors per day and page (no IP stored: a random id in the visitor's cookie), and where they came from
db.exec(`CREATE TABLE IF NOT EXISTS visits (
  day  TEXT NOT NULL,
  path TEXT NOT NULL,
  vid  TEXT NOT NULL,
  src  TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (day, path, vid)
)`);
// visitor details for the sales dashboard filters (src/visitors.js): device, country (from time zone), campaign
const visCols = db.prepare('PRAGMA table_info(visits)').all().map((c) => c.name);
for (const c of ['dev', 'ctry', 'cmp']) if (!visCols.includes(c)) db.exec(`ALTER TABLE visits ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
// by visitor: the country beacon (UPDATE ... WHERE vid = ?) and the new/returning filter used to scan the whole table
db.exec('CREATE INDEX IF NOT EXISTS idx_visits_vid ON visits(vid, day)');
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'campaign')) db.exec("ALTER TABLE users ADD COLUMN campaign TEXT NOT NULL DEFAULT ''");
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'source')) db.exec("ALTER TABLE users ADD COLUMN source TEXT NOT NULL DEFAULT ''");   // where the sign-up came from (instagram, discord, referral...)
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'ins_type')) db.exec("ALTER TABLE users ADD COLUMN ins_type TEXT NOT NULL DEFAULT ''");   // Insights account type: ev / fu / li / all ('' = not picked yet)

// Economic calendar, sent by the Trade Journal EA from MT5's own calendar (shared by everyone; times in UTC ms)
db.exec(`CREATE TABLE IF NOT EXISTS news_events (
  id        TEXT PRIMARY KEY,           -- event_id:utc
  event_id  TEXT NOT NULL,
  t         INTEGER NOT NULL,           -- release time, UTC milliseconds
  cur       TEXT NOT NULL,
  name      TEXT NOT NULL,
  imp       INTEGER NOT NULL,           -- 1 low, 2 medium, 3 high
  actual    REAL, forecast REAL, previous REAL,
  unit      TEXT NOT NULL DEFAULT '',
  move      REAL,                       -- gold: high-low in the 15 minutes after the release (price)
  dir       INTEGER,                    -- gold: +1 up, -1 down over those 15 minutes
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_news_t ON news_events(t)');
db.exec('CREATE INDEX IF NOT EXISTS idx_news_ev ON news_events(event_id, t)');
// Trade Journal EA 1.36+: gold's signed move over the first 10 minutes and the range of the hour before (price)
if (!db.prepare('PRAGMA table_info(news_events)').all().some((c) => c.name === 'm10')) db.exec('ALTER TABLE news_events ADD COLUMN m10 REAL');
if (!db.prepare('PRAGMA table_info(news_events)').all().some((c) => c.name === 'pre')) db.exec('ALTER TABLE news_events ADD COLUMN pre REAL');

// One-off (2026-12-11): trades typed by hand, imported from CSV or with a stop typed in later had R from prices only
// (no commission/swap, last exit only), so the trades list and the trade page could show different R. Recount them
// the same way the Journal EA does (src/rcalc.js). Only those rows; EA-sent rows already use this R.
db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
if (!db.prepare("SELECT 1 FROM settings WHERE key = 'r_money_v1'").get()) {
  try {
    const { rFromStop } = require('./rcalc');
    const rows = db.prepare(`SELECT id, side, entry, exit, sl, lots, partials, profit, commission, swap, net, balance_after FROM journal_trades
      WHERE sl IS NOT NULL AND (sl_edited = 1 OR manual = 1)`).all();
    const up = db.prepare('UPDATE journal_trades SET r = ?, risk_money = ?, risk_pct = ? WHERE id = ?');
    db.transaction(() => rows.forEach((t) => {
      const R = rFromStop(t, t.sl);
      if (!R) return;
      const start = t.balance_after !== null && t.net !== null ? t.balance_after - t.net : null;
      up.run(R.r, R.riskMoney, R.riskMoney && start > 0 ? (R.riskMoney / start) * 100 : null, t.id);
    }))();
    db.prepare("INSERT INTO settings (key, value) VALUES ('r_money_v1', ?)").run(String(rows.length));
  } catch (e) { console.error('r_money_v1:', e.message); }
}

module.exports = { db, DATA_DIR, logSale, FILES_DIR: path.join(DATA_DIR, 'ea-files') };
