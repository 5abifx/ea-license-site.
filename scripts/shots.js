// Pre-PR screenshots: exactly 3 per page (wide PC 2560, laptop 1366, phone 390) + a layout check.
//   node scripts/shots.js /journal /appearance          signed in as a seeded admin with ~90 demo trades
//   node scripts/shots.js --public / /mentorship        signed out
//   node scripts/shots.js --look ph-gt /journal           same, with a members Appearance background (names: BG list in src/look.js)
//   node scripts/shots.js --out /mnt/project-files/shots/my-change /journal
//   node scripts/shots.js --upload clip.webm --click '[data-tq=end]' --at '#soTrim' /journal/studio   picks a file in Share Studio's own-background upload, then clicks
//   add --full for whole-page shots instead of the first screen, --at '.css-selector' to scroll to a part first
//   node scripts/shots.js --longnames /journal/desk           + 4 prop accounts with long broker names (account dial overlap check)
//   node scripts/shots.js --markets /journal                   + demo trades in gold, NAS100 and BTCUSD (By market card, day market chips)
//   node scripts/shots.js --ended /journal                     + ended prop accounts (blown, paid out, removed) with trades
//   node scripts/shots.js --copier /copier                     + 5ABI Copier demo (Master, 2 Followers, copies)
//   node scripts/shots.js --dayplan /journal/day /mentor/plans   + Day plan demo (plan, review, students)
//   node scripts/shots.js --invite --public /i/DEMO2345     + invite demo (link DEMO2345 for "John", used and waiting invites)
//   node scripts/shots.js --cot /journal/desk          + COT report demo (made-up weekly reports for gold, euro, yen, Nasdaq + drivers; EURUSD/USDJPY/NAS100 trades)
//   node scripts/shots.js --news /journal/desk /settings   + made-up red news (CPI, FOMC, NFP this week; 15 past releases each with gold's 10-min move)
//   node scripts/shots.js --cme /journal/desk          + CME volume/open interest demo (45 made-up days for gold, Nasdaq; Big money panel + side card)
//   node scripts/shots.js --story '/journal/insights?tab=story&account=510039871'   + FTMO 100K that breached at +7.5R (Account story)
//   node scripts/shots.js --dna /journal/insights?tab=dna /mentor/journey   + Trader DNA demo (test, behaviour, students)
// Starts its own server on a throwaway database (never touches real data). Needs Playwright (preinstalled in cloud sessions).
// Prints FAIL lines when content is not centred on wide screens, a round icon is off-centre, or a phone page scrolls sideways.
const fs = require('fs'), os = require('os'), path = require('path');

const args = process.argv.slice(2);
const pub = args.includes('--public');
const oi = args.indexOf('--out');
const out = oi >= 0 ? args[oi + 1] : path.join(os.tmpdir(), 'shots');
const li = args.indexOf('--look');
const look = li >= 0 ? args[li + 1] : '';
const sdi = args.indexOf('--side');   // Customize > Layout side cards: pin / slide / one
const sideL = sdi >= 0 ? args[sdi + 1] : '';
const dnaDemo = args.includes('--dna');
const copierDemo = args.includes('--copier');
const dayDemo = args.includes('--dayplan');   // + Day plan demo (today's plan and review, past days, students)   // + 5ABI Copier demo (live board, planner, copy check)
const pages = args.filter((a, i) => a.startsWith('/') && !['--out', '--look', '--side', '--upload', '--click', '--at', '--trades', '--video', '--js', '--prof'].includes(args[i - 1]));
if (!pages.length) { console.log('usage: node scripts/shots.js [--public] [--out dir] /page [/page ...]'); process.exit(1); }
fs.mkdirSync(out, { recursive: true });

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-db-'));
process.env.SESSION_SECRET = 'shots-secret-1234567890';
process.env.ADMIN_EMAIL = 'admin@test.com';
process.env.ADMIN_PASSWORD = 'adminpass123';
process.env.RATE_LIMIT_PER_MIN = '100000';
process.env.COT_OFF = '1';   // no CFTC download from screenshot runs
process.env.PATTERNS_OFF = '1';   // no shared-learning refresh timer in screenshot runs
const app = require('../src/server');
const { db } = require('../src/db');

const uid = db.prepare("SELECT id FROM users WHERE email = 'admin@test.com'").get().id;
if (look || sideL) db.prepare('UPDATE users SET look = ? WHERE id = ?').run(JSON.stringify({ ...(look ? { bg: look } : {}), ...(sideL ? (sideL === 'one-r' ? { side: 'one', oneR: true } : { side: sideL }) : {}) }), uid);
// clean shots: an MT5 account for the demo trades, no welcome screen or tour on top
db.prepare("INSERT INTO accounts (user_id, account_number, label) VALUES (?, '1234567', 'Demo')").run(uid);
for (const sql of ["UPDATE users SET intro_welcome = 0, intro_reveal = 'never' WHERE id = ?", "UPDATE users SET tour = 'done' WHERE id = ?", "UPDATE users SET whatsnew_seen = '2999-01-01' WHERE id = ?"]) {
  try { db.prepare(sql).run(uid); } catch (e) { /* column not in this version */ }
}

// demo trades so the journal, calendar and insights have something to show
const ins = db.prepare(`INSERT INTO journal_trades (user_id, account_number, position_id, symbol, side, lots, entry, exit, sl, tp, digits,
  open_time, close_time, profit, net, r, currency, broker) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
let n = 0, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let d = 40; d >= 0; d--) {
  const day = new Date(Date.now() - d * 864e5); if ([0, 6].includes(day.getDay())) continue;
  for (let k = 0; k < 3; k++) {
    const r = rnd() < 0.55 ? 1 + rnd() * 1.5 : -1, t = day.toISOString().slice(0, 10) + `T1${k}:00:00`;
    // --markets: gold, NQ and BTC trades (gold wins most, NQ loses) for the journal "By market" view
    const mk = args.includes('--markets') ? [['XAUUSD', 0.62, 9], ['NAS100', 0.3, 16], ['BTCUSD', 0.45, 2]][k] : null;
    const rr = mk ? (rnd() < mk[1] ? 1 + rnd() * 1.5 : -1) : r;
    const tm = mk ? day.toISOString().slice(0, 10) + `T${String(mk[2] + Math.floor(rnd() * 5)).padStart(2, '0')}:00:00` : t;
    ins.run(uid, '1234567', 'p' + n++, mk ? mk[0] : 'XAUUSD', (mk ? rnd() < 0.5 : k % 2) ? 'BUY' : 'SELL', 0.5, 2650, 2655, 2645, 2660, 2, tm, tm.replace(':00:00', ':30:00'), rr * 100, rr * 100, rr, 'USD', 'Demo');
  }
}

// --compass: ~5 months of Auction Compass NT signals (GC) with why-it-was-taken, for /journal/compass
if (args.includes('--compass')) {
  db.prepare("INSERT INTO accounts (user_id, account_number, label) VALUES (?, 'NT-Compass', 'Ninja Auction Compass')").run(uid);
  const insC = db.prepare(`INSERT INTO journal_trades (user_id, account_number, position_id, symbol, side, lots, entry, exit, sl, tp, digits,
    open_time, close_time, profit, net, r, risk_money, currency, broker, platform, candles, signal) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  let sd = 11, id = 0, px = 3880; const rn = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const LV = ['VAL prior', 'VAH prior', 'POC prior', 'POC today', 'VWAP', 'nPOC 11-18', 'Poor low', 'Poor high'];
  const p2 = (n) => String(n).padStart(2, '0'), fmt = (d) => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:00`;
  const start = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 5, 1);
  for (let t0 = start; t0 < Date.now() - 864e5; t0 += 864e5) {
    const dd = new Date(t0); if ([0, 6].includes(dd.getUTCDay())) continue;
    const n = Math.floor(rn() * 2.6);
    for (let k = 0; k < n; k++) {
      const h = [2, 3, 4, 6, 9, 9, 10, 10, 11, 13, 14, 20][Math.floor(rn() * 12)], m = Math.floor(rn() * 60);
      const ses = h >= 18 || h < 3 ? 'Asia' : h < 8 ? 'London' : 'New York';   // NY time = broker time - 7h in the seed
      const dir = rn() < 0.52 ? 1 : -1, lvl = LV[Math.floor(rn() * LV.length)];
      const bias = (ses === 'New York' ? 0.05 : ses === 'London' ? 0 : -0.1) + (lvl.startsWith('VA') ? 0.05 : 0) + (dd.getUTCMonth() === 7 ? -0.12 : 0);
      const risk = +(2 + rn() * 4).toFixed(1), rr = +(1.2 + rn() * 2.2).toFixed(1), u = rn();
      const out = u < 0.32 + bias ? 'TARGET' : u < 0.86 ? 'STOPPED' : 'TIME OUT';
      const r = out === 'TARGET' ? rr : out === 'STOPPED' ? -1 : +(rn() * 1.4 - 0.5).toFixed(1);
      px += (rn() - 0.47) * 18;
      const entry = +px.toFixed(1), stop = +(entry - dir * risk).toFixed(1), tgt = +(entry + dir * risk * rr).toFixed(1), exit = +(entry + dir * risk * r).toFixed(1);
      const open = new Date(t0 + ((h + 7) % 24) * 3600e3 + m * 60e3), dur = 6 + Math.floor(rn() * 40), close = new Date(open.getTime() + dur * 60e3);
      const vol = Math.round(85 + rn() * 14), dl = Math.round(22 + rn() * 30), tb = 1 + Math.floor(rn() * 3), fade = out !== 'STOPPED' && rn() < 0.4;
      id++;
      const hm = (d) => `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`, nyHm = (d) => `${p2((d.getUTCHours() + 17) % 24)}:${p2(d.getUTCMinutes())}`;
      const L = dir > 0 ? 'Long' : 'Short', other = dir > 0 ? 'Sellers' : 'Buyers', ours = dir > 0 ? 'buyers' : 'sellers';
      const signal = { id: 'A' + id, grade: 'A', level: lvl, session: ses, mode: close.getTime() > Date.now() - 12 * 864e5 ? 'live' : 'history', rules: close.getTime() > Date.now() - 6 * 864e5 ? '1.1' : '1.0', wall: ['Walls holding', 'Walls breaking', 'No wall test yet', 'Walls holding', 'Walls mixed'][id % 5],
        checks: [{ t: `Price came to ${lvl} (${(entry - dir * risk * 0.6).toFixed(1)})`, ok: 1 }, { t: `${other} absorbed: big ${dir > 0 ? 'sells' : 'buys'}, no ${dir > 0 ? 'lower low' : 'higher high'}`, ok: 1 },
          { t: `Response candle: volume strength ${vol}, delta ${dir > 0 ? '+' : '−'}${dl}%`, ok: 1 }, { t: `Trigger closed ${dir > 0 ? 'above' : 'below'} the test candle ${tb} bar${tb > 1 ? 's' : ''} later`, ok: 1 }, { t: `Target ${tgt} = next level, ${rr}R away`, ok: 1 }],
        events: [{ time: nyHm(new Date(open.getTime() - tb * 60e3)), kind: 'test', text: `Level test at ${lvl}` }, { time: nyHm(new Date(open.getTime() - tb * 60e3)), kind: 'absorb', text: `${other} absorbed at the level` },
          { time: nyHm(open), kind: 'signal', text: `${L} signal, entry ${entry}` }, ...(fade ? [{ time: nyHm(new Date(open.getTime() + dur * 36e3)), kind: 'exhaust', text: `${dir > 0 ? 'Buyers' : 'Sellers'} exhausted at the ${dir > 0 ? 'high' : 'low'}, secure it` }] : []),
          { time: nyHm(close), kind: r >= 0 ? 'end' : 'exit', text: out === 'TARGET' ? `Target hit ${r >= 0 ? '+' : ''}${r}R` : out === 'STOPPED' ? 'Stopped out −1R' : `Time out ${r >= 0 ? '+' : '−'}${Math.abs(r)}R` }] };
      // 1-minute candles around the trade for the chart on the trade page
      const cs = []; let c = entry + dir * risk * 1.4; const o0 = Math.floor(open.getTime() / 1000) - 30 * 60;
      for (let i = 0; i < 30 + dur + 10; i++) {
        const tt = o0 + i * 60, goal = i < 28 ? entry - dir * risk * 0.5 + dir * risk * 1.9 * (1 - i / 28) : i < 30 ? entry : i < 30 + dur ? entry + (exit - entry) * ((i - 30) / dur) : exit;
        const nc = goal + (rn() - 0.5) * risk * 0.3; cs.push([tt, +c.toFixed(1), +(Math.max(c, nc) + rn() * risk * 0.15).toFixed(1), +(Math.min(c, nc) - rn() * risk * 0.15).toFixed(1), +nc.toFixed(1)]); c = nc;
      }
      insC.run(uid, 'NT-Compass', 'CMP' + id, 'GC 02-27', dir > 0 ? 'BUY' : 'SELL', 1, entry, exit, stop, tgt, 1, fmt(open), fmt(close), r * risk * 100, r * risk * 100, r, risk * 100, 'USD', 'Ninja Auction Compass', 'NinjaTrader', JSON.stringify(cs), JSON.stringify(signal));
    }
  }
  require('../src/compass-score').saveBook(db, uid, { version: '1.1', rules: [
    { t: 'Price at a level (VAL, VAH, POC, VWAP, naked POC)', auto: 1, on: 1 }, { t: 'Other side absorbed or exhausted at the level', auto: 1, on: 1 },
    { t: 'Response candle: volume strength 85 or more', auto: 1, on: 1 }, { t: 'Trigger candle closes past the test candle within 3 bars', auto: 1, on: 1 },
    { t: 'No longs below weekly VWAP', auto: 1, on: 1 }, { t: 'Not in the first 15 min after news', auto: 0, on: 1 }, { t: 'Target is the next level, at least 0.5R away', auto: 1, on: 1 }],
    lessons: [{ p: 'Aug 2026', r: -6.2, t: 'Price kept accepting below value. Longs at VAL lost most. Added: no longs below weekly VWAP (v1.1).' }, { p: 'Week of 9 Nov', r: 8.4, t: 'Every winner had sellers absorbed at the level first. Keep absorption as a must.' }] });
}

// --ended: prop accounts that ended (2 blown, 1 passed, 1 paid out, one blown removed from My Tools) with trades, fees and payouts
if (args.includes('--cot')) {
  require('../src/cot').init(db);
  const rows = []; let sd = 3; const rn = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const base = { '088691': [210000, 60000, 520000], '099741': [120000, 150000, 700000], '097741': [60000, 130000, 260000], '209742': [40000, 30000, 270000], '098662': [30000, 12000, 40000], '043602': [700000, 1200000, 4500000], '084691': [60000, 20000, 150000], '13874A': [300000, 350000, 2100000], '124603': [20000, 15000, 90000], '096742': [50000, 60000, 220000] };
  for (const [code, [L0, S0, OI]] of Object.entries(base)) {
    let L = L0, S = S0;
    for (let w = 55; w >= 0; w--) {
      const d = new Date(Date.now() - ((new Date().getUTCDay() + 5) % 7) * 864e5 - w * 7 * 864e5).toISOString().slice(0, 10);
      L = Math.max(5000, Math.round(L * (0.97 + rn() * 0.07))); S = Math.max(5000, Math.round(S * (0.96 + rn() * 0.07)));
      rows.push({ code, d, oi: Math.round(OI * (0.95 + rn() * 0.1)), nl: L, ns: S, cl: Math.round(S * 1.6), cs: Math.round(L * 1.5), sl: Math.round(OI * 0.08), ss: Math.round(OI * 0.06) });
    }
  }
  require('../src/cot').store(db, rows);
  // made-up rates: 2Y, 10Y, 10Y real, fed funds for ~120 trading days
  require('../src/macro').init(db); const md = {}; let y2 = 4.1, y10 = 4.3, r10 = 1.95;
  for (let i = 170; i >= 0; i--) { const dt = new Date(Date.now() - i * 864e5); if ([0, 6].includes(dt.getUTCDay())) continue;
    y2 += (rn() - 0.56) * 0.06; y10 += (rn() - 0.5) * 0.05; r10 += (rn() - 0.53) * 0.05;
    md[dt.toISOString().slice(0, 10)] = { y2: +y2.toFixed(2), y10: +y10.toFixed(2), r10: +r10.toFixed(2), effr: 4.33 }; }
  require('../src/macro').store(db, md);
  db.prepare("INSERT INTO cot_meta (k, v) VALUES ('fetched', ?)").run(new Date().toISOString());
  ['EURUSD', 'USDJPY', 'NAS100'].forEach((sym, j) => { for (let k = 0; k < 6 - j; k++) { const t = new Date(Date.now() - (k + 1) * 864e5).toISOString().slice(0, 10) + 'T14:00:00';
    ins.run(uid, '1234567', 'c' + n++, sym, 'BUY', 0.5, 1.1, 1.101, 1.099, 1.103, 5, t, t.replace(':00:00', ':20:00'), 50, 50, 0.5, 'USD', 'Demo'); } });
}

if (args.includes('--cme')) {   // made-up CME daily volume + open interest (gold, Nasdaq), last 45 weekdays
  const cm = require('../src/cmeoi'); cm.init(db); let sd = 11; const rn = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  [['GC', 3700, 200000, 400000, 30], ['NQ', 21000, 450000, 260000, 160]].forEach(([k, p0, v0, oi0, mv]) => {
    let c = p0, oi = oi0; cm.weekdays(45).reverse().forEach((d) => {
      const o = c; c = +(o + (rn() - 0.48) * mv * 2).toFixed(1); const h = Math.max(o, c) + rn() * mv, l = Math.min(o, c) - rn() * mv;
      oi = Math.round(oi * (0.985 + rn() * 0.03)); cm.store(db, k, d, { o, h: +h.toFixed(1), l: +l.toFixed(1), c, vol: Math.round(v0 * (0.5 + rn() * 1.3)), oi, final: 1 });
    });
  });
}

if (args.includes('--news')) {   // made-up calendar: this week's CPI/FOMC/NFP and their past releases with gold's reaction (EA 1.36 fields)
  const nws = require('../src/news'); let sd = 7; const rn = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const now = Date.now(), ev = [];
  [['840030016', 'CPI m/m', 2, 0.3, '%', 9, 13.5], ['840050014', 'Fed Interest Rate Decision', 3, 3.75, '%', 13, 18], ['840040012', 'Nonfarm Payrolls', 4, 75, 'K', 7.5, 15]].forEach(([id, name, inD, f, unit, hr, size], j) => {
    ev.push([id, Math.round((now + inD * 864e5 - ((now / 3600e3) % 1) * 3600e3) / 1000 + hr * 0), 'USD', name, 3, null, f, f, unit]);
    for (let k = 1; k <= 15; k++) {
      const t = Math.round((now - k * 30 * 864e5) / 1000), a = +(f + (rn() - 0.45) * (unit === 'K' ? 80 : 0.3)).toFixed(unit === 'K' ? 0 : 2);
      const m10 = +((a > f ? -1 : 1) * (rn() > 0.2 ? 1 : -1) * size * (0.6 + rn() * 0.8)).toFixed(1);
      ev.push([id, t, 'USD', name, 3, a, f, f, unit, Math.abs(m10) * 1.3, Math.sign(m10), m10, +(2.5 + rn() * 2.5).toFixed(1)]);
    }
  });
  ev.push(['840010001', Math.round((now + 864e5) / 1000), 'USD', 'ISM Services PMI', 2, null, 52, 51.4, '']);
  nws.save(db, ev);
}

if (args.includes('--longnames')) {   // real-looking long MT5 server names: the account dial must cut them, never overlap
  [['14379412', 'FundedNext-Server 2'], ['37198804', 'VantageMarkets-Live 13'], ['29451177', 'VantageMarkets-Live 21'], ['55102938', 'ICMarketsSC-MT5-4 Live']].forEach(([num, br], j) => {
    db.prepare("INSERT INTO accounts (user_id, account_number, label) VALUES (?, ?, 'Prop')").run(uid, num);
    if (j < 2) db.prepare('UPDATE accounts SET prop_daily = 5, prop_max = 10, prop_target = 8, prop_start = ?, prop_firm = ?, prop_consistency = ? WHERE user_id = ? AND account_number = ?').run(j ? 50000 : 10000, j ? '' : 'fundednext', j ? 40 : null, uid, num);
    db.prepare('INSERT OR REPLACE INTO journal_acct_meta (user_id, account_number, nick, icon, grp) VALUES (?, ?, ?, ?, ?)').run(uid, num, ['FundedNext 10K', 'Vantage 50K challenge', '', 'Swing account'][j], ['fundednext', 'crown', '', 'mountain'][j], ['funded', 'evals', 'cfd', 'live'][j]);
    for (let k = 0; k < 5; k++) { const t = new Date(Date.now() - (k + 1) * 864e5).toISOString().slice(0, 10) + 'T14:00:00', r = (k + j) % 3 ? 1.2 : -1;
      ins.run(uid, num, 'L' + n++, 'XAUUSD', 'BUY', 0.5, 2650, 2655, 2645, 2660, 2, t, t.replace(':00:00', ':30:00'), r * 90, r * 90, r, 'USD', br); }
  });
}

if (args.includes('--ended')) {
  const insE = db.prepare(`INSERT INTO journal_trades (user_id, account_number, position_id, symbol, side, lots, entry, exit, sl, tp, digits,
    open_time, close_time, profit, net, r, risk_pct, balance_after, currency, broker) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const ended = [['8800121', 'FundedNext-Server', 'blown', 1, 25000], ['5512090', 'FTMO-Server3', 'blown', 0, 50000],
    ['8800544', 'FTMO-Server3', 'payout', 1, 25000], ['8800900', 'FundedNext-Server', 'passed', 1, 25000]];
  ended.forEach(([num, broker, st, keep, start], j) => {
    if (keep) db.prepare("INSERT INTO accounts (user_id, account_number, label) VALUES (?, ?, 'Prop')").run(uid, num);
    db.prepare('INSERT INTO journal_acct_status (user_id, account_number, status) VALUES (?, ?, ?)').run(uid, num, st);
    const blown = st === 'blown'; let bal = start, dead = false;
    for (let d = 70 - j * 10; d >= 22 - j * 4 && !dead; d--) {
      const day = new Date(Date.now() - d * 864e5); if ([0, 6].includes(day.getDay()) || rnd() < 0.3) continue;
      if (blown && bal < start * 0.95) {   // the day it blew: many trades, bigger size, down to the max loss
        for (let k = 0; bal > start * 0.9; k++) { const net = -Math.round(start * 0.012 * 100) / 100; bal += net; const t = day.toISOString().slice(0, 10) + `T${13 + (k % 9)}:${10 + k}:00`;
          insE.run(uid, num, 'e' + n++, 'XAUUSD', 'SELL', 3, 2650, 2645, k % 3 ? 2655 : null, 2640, 2, t, t, net, net, -1, 2.4, bal, 'USD', broker); }
        dead = true; break;
      }
      const per = blown ? 2 + Math.floor(rnd() * 4) : 1 + Math.floor(rnd() * 2);
      let lost = false;
      for (let k = 0; k < per; k++) {
        const risk = blown ? (lost ? 1.4 : 0.9) : 0.5, win = rnd() < (blown ? (lost ? 0.35 : 0.5) : 0.55);
        const r = win ? 1.5 : -1, net = Math.round(start * risk / 100 * r * 100) / 100; bal += net; if (net < 0) lost = true;
        const t = day.toISOString().slice(0, 10) + `T${13 + k}:10:00`;
        insE.run(uid, num, 'e' + n++, 'XAUUSD', k % 2 ? 'BUY' : 'SELL', blown && lost ? 3 : 1, 2650, 2655, blown && rnd() < 0.2 ? null : 2645, 2660, 2,
          t, t.replace(':10:00', ':40:00'), net, net, r, risk, bal, 'USD', broker);
      }
    }
  });
  const m = db.prepare("INSERT INTO prop_money (user_id, account_number, kind, amount, day, note) VALUES (?, ?, ?, ?, date('now', ?), ?)");
  [['8800121', 'fee', 199, '-75 days', 'FundedNext 25k'], ['5512090', 'fee', 345, '-65 days', 'FTMO 50k'], ['5512090', 'reset', 99, '-40 days', ''],
   ['8800544', 'fee', 199, '-60 days', 'FTMO 25k'], ['8800544', 'payout', 1840, '-20 days', 'First payout'], ['8800544', 'payout', 960, '-6 days', ''],
   ['8800900', 'fee', 199, '-45 days', 'FundedNext 25k'], ['7700310', 'fee', 155, '-90 days', 'Old account, no journal']].forEach((x) => m.run(uid, ...x));
}
// --story: an FTMO 100K that was +7.5R but breached (risk went up after 3 losses, fast re-entries), + 2 older accounts
if (args.includes('--story')) {
  const insS = db.prepare(`INSERT INTO journal_trades (user_id, account_number, position_id, symbol, side, lots, entry, exit, sl, tp, digits,
    open_time, close_time, profit, net, r, risk_pct, risk_money, balance_after, currency, broker) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const acct = (num, broker, start, list, d0, perDay, st, lim) => {
    db.prepare("INSERT INTO accounts (user_id, account_number, label, prop_daily, prop_max, prop_target, prop_start) VALUES (?, ?, 'Prop', ?, ?, ?, ?)").run(uid, num, ...(lim || [null, null, null, null]));
    if (st) db.prepare('INSERT INTO journal_acct_status (user_id, account_number, status) VALUES (?, ?, ?)').run(uid, num, st);
    let bal = start, d = d0, k = 0, prevLoss = false;
    list.forEach(([r, risk], i) => {
      let day = new Date(Date.now() - d * 864e5); while ([0, 6].includes(day.getUTCDay())) { d--; day = new Date(Date.now() - d * 864e5); }
      const pd = typeof perDay === 'function' ? perDay(i) : perDay;
      const fast = prevLoss && risk > list[Math.max(0, i - 1)][1] * 1.3;   // back in 4 minutes with a bigger size
      const hh = 14 + Math.floor(k * 0.8), mm = fast ? 20 + k * 2 : 5 + k * 9;
      const o = day.toISOString().slice(0, 10) + `T${String(hh).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}:00`;
      const c = o.replace(/:(\d\d):00$/, (x, m2) => `:${String(Math.min(59, Number(m2) + (fast ? 2 : 6))).padStart(2, '0')}:30`);
      const rm = Math.round(start * risk) / 100, net = Math.round(rm * r * 100) / 100; bal += net;
      insS.run(uid, num, 's' + n++, 'XAUUSD', i % 3 ? 'BUY' : 'SELL', Math.round(risk * 10 * (start / 100000) * 100) / 100, 2650, 2650 + r * 5, 2645, 2660, 2,
        o, c, net, net, r, risk, rm, Math.round(bal * 100) / 100, 'USD', broker);
      prevLoss = net < 0; k++;
      if (k >= pd) { k = 0; d--; }
    });
  };
  const A = [2, -1, 1.5, -1, 2, 1, -1, 2, -1, 1.5, 2, -1, -1, 2, -1, 1.5, -1, 2, 0.2, -1].map((r) => [r, 0.5]);
  const B = [[-1, .5], [-1, .5], [-1, .5], [-1, 1.2], [-1, 1.8], [2, .8], [-1, 2.0], [1.5, .7], [-1, 2.4], [2, .7], [-1, 2.2], [-1, 2.6], [2, .7], [-1, 2.5], [1.5, .6], [-1, 2.0], [2, .7], [-1, 2.4], [-1, 2.6], [1, .6]];
  acct('510039871', 'FTMO-Server3', 100000, [...A, ...B], 30, (i) => (i < 20 ? 2 : 4), 'blown', [5, 10, 10, 100000]);
  // older: a sloppy 25K (blown) and a better 50K (passed)
  const old1 = [1.5, -1, -1, -1, 2, -1, -1, 1.5, -1, 2, -1, -1, 1].map((r, i) => [r, i > 2 && i % 2 ? 1.6 : 0.6]);
  const old2 = [2, -1, 1.5, -1, 2, -1, 1, 2, -1, -1, 2, 1.5, -1, 2].map((r, i) => [r, i === 9 ? 1.2 : 0.5]);
  acct('80021455', 'FundedNext-Server', 25000, old1, 80, 3, 'blown');
  acct('520011877', 'FTMO-Server3', 50000, old2, 60, 2, 'passed');
}
// --trades file.json: load accounts from a file [{num, broker, status, lim:[daily,max,target,start], trades:[{side,lots,open,close,net,r,rm,rp}]}]
const tfi = args.indexOf('--trades');
if (tfi >= 0) {
  const insT = db.prepare(`INSERT INTO journal_trades (user_id, account_number, position_id, symbol, side, lots, entry, exit, sl, tp, digits,
    open_time, close_time, profit, net, r, risk_pct, risk_money, balance_after, currency, broker) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  JSON.parse(fs.readFileSync(args[tfi + 1], 'utf8')).forEach((a) => {
    db.prepare("INSERT INTO accounts (user_id, account_number, label, prop_daily, prop_max, prop_target, prop_start) VALUES (?, ?, 'Prop', ?, ?, ?, ?)").run(uid, a.num, ...(a.lim || [null, null, null, null]));
    if (a.status) db.prepare('INSERT INTO journal_acct_status (user_id, account_number, status) VALUES (?, ?, ?)').run(uid, a.num, a.status);
    const tr = a.trades.sort((x, y) => x.close.localeCompare(y.close));
    let pre = 0, start = a.lim ? a.lim[3] : 0;
    if (!start) for (const t of tr) { if (t.rm && t.rp) { start = (t.rm / t.rp) * 100 - pre; break; } pre += t.net; }
    let bal = start;
    tr.forEach((t) => { bal += t.net;
      insT.run(uid, a.num, 't' + n++, 'XAUUSD', t.side, t.lots, 2650, 2655, t.r === null ? null : 2645, null, 2, t.open, t.close, t.net, t.net, t.r, t.rp, t.rm, Math.round(bal * 100) / 100, 'USD', a.broker); });
  });
}
// --crowd: a made-up shared learning book (src/patterns.js) so Account story shows its "Of N accounts..." lines
if (args.includes('--crowd')) {
  const ins = db.prepare('INSERT INTO pattern_book (k, ended, trades, normal_day, max_day, steady, r_per, causes, main) VALUES (?,?,?,?,?,?,?,?,?)');
  const C = ['size', 'nostop', 'revenge', 'overtrade', 'hold'];
  for (let i = 0; i < 160; i++) {
    const has = C.filter((c, j) => ((i * 7 + j * 13) % 10) < [4, 2, 3, 4, 2][j]);
    const risk = has.length * 0.25 + ((i * 37) % 100) / 100;
    const ended = risk > 0.75 ? 'blown' : (i % 3 ? 'passed' : 'payout');
    ins.run('demo' + i, ended, 30 + (i % 40), 2 + (i % 3), 2 + (has.includes('overtrade') ? 5 + (i % 5) : i % 3), 60 + (i % 40), 0.2, has.join(','), has[0] || '');
  }
}
// --rr: trade 9999 = a gold buy with a partial and commission, R as the Journal EA sends it (net / money at the stop),
// to check the trade page chart shows the same R as the trades list (open /journal/9999)
if (args.includes('--rr')) {
  const t0 = Math.floor(Date.now() / 3e5) * 300 - 3600 * 6, bars = [];
  for (let i = 0; i < 70; i++) { const o = 2648 + Math.sin(i / 6) * 2 + Math.max(0, i - 30) * 0.45; bars.push([t0 + i * 300, o, o + 1.6, o - 1.2, o + 0.5]); }
  const iso = (s) => new Date(s * 1000).toISOString().slice(0, 19).replace('T', ' ');
  db.prepare(`INSERT INTO journal_trades (id, user_id, account_number, position_id, symbol, side, lots, entry, exit, sl, tp, digits, open_time, close_time,
    profit, commission, swap, net, r, risk_money, risk_pct, balance_after, currency, broker, tf, partials, candles) VALUES (9999, ?, '1234567', 'rr1', 'XAUUSD', 'BUY', 1, 2650, 2665, 2645, 2665, 2,
    ?, ?, 1000, -7, 0, 993, 1.99, 500, 0.5, 100993, 'USD', 'Demo', 'M5', ?, ?)`)
    .run(uid, iso(t0 + 30 * 300), iso(t0 + 62 * 300), JSON.stringify([{ time: iso(t0 + 45 * 300), price: 2655, lots: 0.5, profit: 250 }]), JSON.stringify(bars));
}
if (copierDemo) require('./copier-demo')(db, uid);
if (dayDemo) require('./dayplan-demo')(db, uid);
if (args.includes('--invite')) {
  // invites table is made when the server starts (src/invites.js)
  const ins = db.prepare("INSERT INTO invites (token, label, days, max_uses, expires_at) VALUES (?, ?, ?, ?, datetime('now', '+14 days'))");
  ins.run('DEMO2345', 'John (YouTube)', 30, 1);
  const used = ins.run('USED2345', 'Sara (Instagram)', 30, 1).lastInsertRowid;
  ins.run('GROUP234', 'Discord giveaway', 14, 20);
  const sara = db.prepare("INSERT INTO users (email, name, password_hash, status, trial, expires_at, max_accounts) VALUES ('sara@test.com', 'Sara K', 'x', 'active', 1, datetime('now', '+27 days'), 10)").run().lastInsertRowid;
  db.prepare("INSERT INTO invite_uses (invite_id, user_id, at) VALUES (?, ?, datetime('now', '-3 days'))").run(used, sara);
  const old = ins.run('ENDED234', 'Mike (TikTok)', 30, 1).lastInsertRowid;
  db.prepare("UPDATE invites SET expires_at = datetime('now', '-2 days') WHERE id = ?").run(old);
  const mike = db.prepare("INSERT INTO users (email, name, password_hash, status, trial, expires_at) VALUES ('mike@test.com', 'Mike T', 'x', 'active', 0, datetime('now'))").run().lastInsertRowid;
  db.prepare("INSERT INTO invite_late (invite_id, user_id, at) VALUES (?, ?, datetime('now', '-1 hour'))").run(old, mike);
}

// a NinjaTrader account too, so the platform tags on the account tabs show
db.prepare("INSERT INTO accounts (user_id, account_number, label) VALUES (?, 'Sim101', 'NinjaTrader')").run(uid);
for (let d = 6; d >= 0; d--) {
  const t = new Date(Date.now() - d * 864e5).toISOString().slice(0, 10) + 'T16:00:00', r = rnd() < 0.5 ? 1.4 : -1;
  db.prepare(`INSERT INTO journal_trades (user_id, account_number, position_id, symbol, side, lots, entry, exit, sl, tp, digits, open_time, close_time,
    profit, net, r, currency, broker, platform) VALUES (?, 'Sim101', ?, 'MNQ', 'BUY', 2, 21000, 21010, 20990, 21020, 2, ?, ?, ?, ?, ?, 'USD', 'Simulation', 'NinjaTrader')`)
    .run(uid, 'NT' + d, t, t.replace(':00:00', ':20:00'), r * 40, r * 40, r);
}


// --dna: a test result, an account with revenge trades and style switches, and four students for the mentor's journey
if (dnaDemo) {
  const D = require('../src/dna');
  const put = db.prepare(`INSERT INTO journal_trades (user_id, account_number, position_id, symbol, side, lots, entry, exit, sl, tp, digits,
    open_time, close_time, profit, net, r, risk_pct, setup, currency, broker) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const iso = (ms) => new Date(ms).toISOString().slice(0, 19);
  let pid = 0, sd = 11; const rr = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  const trade = (uid, acct, o, holdMin, lots, R, risk, setup, tpR = 3) => {
    put.run(uid, acct, 'd' + pid++, 'XAUUSD', rr() < 0.5 ? 'BUY' : 'SELL', lots, 2650, 2650 + R * 5, 2645, 2650 + tpR * 5, 2,
      iso(o), iso(o + holdMin * 6e4), R * 100 * lots / 0.5, R * 100 * lots / 0.5, R, risk, setup, 'USD', 'FundedNext');
  };
  db.prepare("INSERT INTO accounts (user_id, account_number, label) VALUES (?, '7654321', 'FundedNext')").run(uid);
  const start = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()) - 45 * 864e5;
  for (let d = 0; d < 45; d++) {
    const day0 = start + d * 864e5; if ([0, 6].includes(new Date(day0).getUTCDay())) continue;
    let t = day0 + 15 * 36e5;   // NY morning in broker time
    const scalpDay = d % 3 === 1;
    // before the first loss: patient trend trades, tagged, normal size
    const first = rr() < 0.55 ? 2.4 : -1;
    trade(uid, '7654321', t, 95, 0.5, first, 0.5, 'Trend pullback');
    t += 95 * 6e4;
    if (first < 0) {   // after a loss: fast, bigger, untagged
      trade(uid, '7654321', t + 3 * 6e4, 6, rr() < 0.5 ? 1.0 : 0.8, rr() < 0.3 ? 1 : -1, 1.0, '');
      trade(uid, '7654321', t + 14 * 6e4, 5, 0.5, rr() < 0.35 ? 0.8 : -1, 0.5, '');
    } else if (scalpDay) {
      for (let k = 0; k < 4; k++) trade(uid, '7654321', t + (20 + k * 9) * 6e4, 4, 0.5, rr() < 0.45 ? 0.7 : -1, 0.5, '', 1);
    } else trade(uid, '7654321', t + 60 * 6e4, 120, 0.5, rr() < 0.5 ? 2.8 : -1, 0.5, 'Trend', 3);
  }
  db.prepare("INSERT INTO dna_accounts (user_id, account_number, style, rules) VALUES (?, '7654321', 'trend', ?)").run(uid, JSON.stringify({ risk: 0.5, target: 3, session: 'ny', maxday: 3 }));
  const T1 = D.scoreTest('A', D.SETS.A.map((q, i) => (i % 4 === 3 ? q.a[0][1] : (q.a.find((a) => a[1] === 'scalp') || q.a[0])[1])));
  const T2 = D.scoreTest('B', D.SETS.B.map((q) => (q.a.find((a) => a[1] === 'trend') || q.a[0])[1]));
  const addT = db.prepare("INSERT INTO dna_tests (user_id, set_code, style, share, confidence, colours, answers, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
  addT.run(uid, 'A', T1.style, T1.share, T1.confidence, JSON.stringify(T1.colours), '[]', iso(Date.now() - 100 * 864e5).replace('T', ' '));
  addT.run(uid, 'B', T2.style, T2.share, T2.confidence, JSON.stringify(T2.colours), '[]', iso(Date.now() - 8 * 864e5).replace('T', ' '));
  db.prepare("INSERT INTO dna_fix (user_id, code) VALUES (?, 'revenge')").run(uid);
  // students: different roads over ~4 months
  const roads = [['Ranjeet S.', 0.55, 0.62, 'trend'], ['Karam', 0.35, 0.58, 'counter'], ['Daytona_FX', 0.3, 0.42, 'scalp'], ['Rajinder', 0.25, 0.33, 'swing']];
  roads.forEach(([name, w0, w1, style], k) => {
    const id = db.prepare("INSERT INTO users (email, name, password_hash, status, student, mentor_share) VALUES (?, ?, 'x', 'active', 1, 1)").run(`s${k}@test.com`, name).lastInsertRowid;
    const T = D.scoreTest('A', D.SETS.A.map((q) => (q.a.find((a) => a[1] === style) || q.a[0])[1]));
    addT.run(id, 'A', T.style, T.share, T.confidence, JSON.stringify(T.colours), '[]', iso(Date.now() - 110 * 864e5).replace('T', ' '));
    if (k === 2) db.prepare("INSERT INTO dna_fix (user_id, code) VALUES (?, 'revenge')").run(id);
    const s0 = Date.now() - (120 - k * 18) * 864e5;
    for (let d = 0; d < 120 - k * 18; d++) {
      const day0 = s0 + d * 864e5; if ([0, 6].includes(new Date(day0).getUTCDay())) continue;
      const w = w0 + (w1 - w0) * (d / 120);
      for (let j = 0; j < 2; j++) trade(id, '99' + k, day0 + (14 + j * 2) * 36e5, 40, 0.5, rr() < w ? 2 : -1, 0.5, '');
      if (k === 2 && d % 6 === 0) { trade(id, '99' + k, day0 + 17 * 36e5, 20, 0.5, -1, 0.5, ''); trade(id, '99' + k, day0 + 17 * 36e5 + 23 * 6e4, 3, 1.2, -1, 1.2, ''); }
    }
  });
}

const SIZES = [['pc-2560', 2560, 1300], ['laptop-1366', 1366, 768], ['phone-390', 390, 844]];

const server = app.listen(0, async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  let fails = 0;
  try {
    for (const [name, w, h] of SIZES) {
      const phone = w < 500;
      const vi = args.indexOf('--video');   // --video <seconds>: also record a .webm of each page (motion check), waits that long
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: phone, hasTouch: phone, ...(vi >= 0 ? { recordVideo: { dir: path.join(out, 'video-' + name), size: { width: w, height: h } } } : {}) });
      await ctx.addInitScript(() => { try { sessionStorage.setItem('plx', '1'); localStorage.setItem('appTipOff', '1'); } catch (e) {} });   // skip the journal's profit loading screen
      const p = await ctx.newPage();
      p.on('pageerror', (e) => console.log(`JS ERROR ${name}: ${e.message}`));
      if (!pub) {
        await p.goto(base + '/login');
        await p.fill('input[name=email]', 'admin@test.com'); await p.fill('input[name=password]', 'adminpass123');
        await Promise.all([p.waitForNavigation(), p.press('input[name=password]', 'Enter')]);
      }
      for (const u of pages) {
        await p.goto(base + u, { waitUntil: 'networkidle' }).catch(() => {});
        await p.waitForTimeout(1500);   // loaders and rise-in animations
        const up = args.indexOf('--upload');   // --upload <file>: a file in the page's own-background picker (Share Studio)
        if (up >= 0) { await p.setInputFiles('#own', args[up + 1]); await p.waitForTimeout(2500); }
        // --click <css selector>: click it before the shot (give it more than once to click in order); --js <code>: run it in the page after
        for (let i = 0; i < args.length; i++) {
          if (args[i] === '--click') { await p.click(args[i + 1], { force: true }).catch((e) => console.log('click failed', args[i + 1], e.message.split('\n')[0])); await p.waitForTimeout(900); }
          if (args[i] === '--js' && args.includes('--prof')) {   // --prof: CPU profile of the --js step, top functions by own time
            const cdp = await p.context().newCDPSession(p); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); await cdp.send('Performance.enable'); const pm = (x) => Object.fromEntries(x.metrics.map((m) => [m.name, m.value])); const m0 = pm(await cdp.send('Performance.getMetrics'));
            const r = await p.evaluate(args[i + 1]).catch((e) => 'js error ' + e.message); console.log('js:', JSON.stringify(r));
            const m1 = pm(await cdp.send('Performance.getMetrics')); console.log('metrics:', ['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'LayoutCount', 'RecalcStyleCount', 'Nodes'].map((k) => k + ' ' + (k.endsWith('Duration') ? Math.round((m1[k] - m0[k]) * 1000) + 'ms' : Math.round(m1[k] - (k === 'Nodes' ? 0 : m0[k])))).join(', '));
            const { profile } = await cdp.send('Profiler.stop'); const self = {}, dt = profile.timeDeltas, byId = {}; profile.nodes.forEach((n) => { byId[n.id] = n; });
            profile.samples.forEach((s, k) => { const n = byId[s], f = n.callFrame, key = (f.functionName || '(anon)') + ' ' + f.url.replace(/^.*\//, '') + ':' + f.lineNumber; self[key] = (self[key] || 0) + (dt[k] || 0) / 1000; });
            const par = {}; profile.nodes.forEach((n) => (n.children || []).forEach((c) => { par[c] = n; }));
            const callers = {}; profile.samples.forEach((s, k) => { const n = byId[s]; if (!/^(get |getBoundingClientRect|getComputedStyle|focus)/.test(n.callFrame.functionName)) return; const q = par[s]; const f = q && q.callFrame; const key = n.callFrame.functionName + ' <- ' + (f ? (f.functionName || '(anon)') + ' ' + f.url.replace(/^.*\//, '') + ':' + f.lineNumber : '?'); callers[key] = (callers[key] || 0) + (dt[k] || 0) / 1000; });
            console.log('layout reads:', Object.entries(callers).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => Math.round(v) + 'ms ' + k).join('\n  '));
            console.log('prof:', Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => Math.round(v) + 'ms ' + k).join('\n  '));
            continue;
          }
          if (args[i] === '--js') { const r = await Promise.race([p.evaluate(args[i + 1]), new Promise((ok) => setTimeout(() => ok('js timeout'), 30000))]).catch((e) => 'js error ' + e.message); if (r != null) console.log('js:', JSON.stringify(r)); await p.waitForTimeout(700); }
        }
        const m = await p.evaluate(() => {
          const res = {};
          const body = document.querySelector('.app-main > .app-body') || document.querySelector('main');
          if (body) { const b = body.getBoundingClientRect(), pg = document.documentElement.classList.contains('sc-one') && document.querySelector('.sc-pgr'); const pr = document.documentElement.classList.contains('sc-one-r'); if (pg) {   // one column: column + page sit together in the middle; the gap between them stays small
              const q = pg.getBoundingClientRect(), L = pr ? b.left : q.left, R = innerWidth - (pr ? q.right : b.right);
              res.left = Math.round(L); res.right = Math.round(R); res.gap = Math.round(pr ? q.left - b.right : b.left - q.right);
            } else { res.left = Math.round(b.left); res.right = Math.round(innerWidth - b.right); } }
          res.sideways = document.documentElement.scrollWidth > innerWidth + 1;
          res.icons = [...document.querySelectorAll('.tb-round, .menu-btn')].filter((e) => e.offsetParent && e.querySelector('i, svg')).map((btn) => {
            const bb = btn.getBoundingClientRect(), is = [...btn.querySelectorAll(':scope > i, :scope > svg')].map((i) => i.getBoundingClientRect());
            if (!is.length) return 0;
            const cx = (Math.min(...is.map((i) => i.left)) + Math.max(...is.map((i) => i.right))) / 2;
            return Math.round(Math.abs(cx - (bb.left + bb.width / 2)));
          });
          // account dial: no two visible names may overlap (they did on PC with long broker names, 2026-12-05)
          res.dial = 0;
          document.querySelectorAll('.ad-drum').forEach((dr) => {
            const r = [...dr.children].filter((a) => +getComputedStyle(a).opacity > 0.05).map((a) => a.getBoundingClientRect()).sort((x, y) => x.left - y.left);
            for (let i = 1; i < r.length; i++) res.dial = Math.max(res.dial, Math.round(r[i - 1].right - r[i].left));
          });
          return res;
        });
        const bad = [];
        if (m.gap != null && (m.gap > 72 || m.gap < 4)) bad.push(`gap between side column and page ${m.gap}px`);
        if (m.left != null && Math.abs(m.left - m.right) > (m.gap != null ? 24 : 2)) bad.push(`content not centred (left ${m.left}px, right ${m.right}px)`);
        if (m.sideways) bad.push('page scrolls sideways');
        if (m.dial > 0) bad.push(`account names overlap by ${m.dial}px`);
        if (m.icons.some((x) => x > 1)) bad.push(`round icon off-centre by ${Math.max(...m.icons)}px`);
        const file = path.join(out, `${u.replace(/^\/$/, '/home').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}-${name}.png`);
        const at = args.indexOf('--at');   // --at <css selector>: scroll that part of the page into view first
        if (at >= 0) { await p.evaluate((sel) => { const el = document.querySelector(sel); if (el) el.scrollIntoView({ block: 'start' }); }, args[at + 1]); await p.waitForTimeout(400); }
        if (vi >= 0) await p.waitForTimeout(Number(args[vi + 1]) * 1000);
        await p.screenshot({ path: file, fullPage: args.includes('--full') && !phone });   // phones scroll inside the app frame
        console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name} ${u}${bad.length ? '  ' + bad.join('; ') : ''}  -> ${file}`);
        fails += bad.length ? 1 : 0;
      }
      await ctx.close();
    }
  } finally { await browser.close(); server.close(); }
  console.log(fails ? `${fails} check(s) failed` : 'all layout checks passed');
  process.exit(fails ? 1 : 0);
});
