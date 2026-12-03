// Demo data for /copier screenshots (scripts/shots.js --copier): a Master, two Followers,
// copied trades in the journal (for Copy check) and a fresh Phone link state (live board + planner).
module.exports = function copierDemo(db, uid) {
  const M = '52114877', F1 = '1520331', F2 = '1520912';
  for (const [a, l] of [[M, 'FundedNext 6k'], [F1, 'FTMO 100k'], [F2, 'FTMO 50k']]) {
    db.prepare('INSERT OR IGNORE INTO accounts (user_id, account_number, label) VALUES (?, ?, ?)').run(uid, a, l);
  }
  const ins = db.prepare(`INSERT INTO journal_trades (user_id, account_number, position_id, symbol, side, lots, entry, exit, sl, tp, digits,
    open_time, close_time, profit, net, r, currency, broker, comment, magic) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let d = 20; d >= 1; d--) {
    const day = new Date(Date.now() - d * 864e5); if ([0, 6].includes(day.getDay())) continue;
    for (let k = 0; k < 2; k++) {
      const t = `${day.toISOString().slice(0, 10)}T1${k + 4}:05:00`, c = t.replace(':05:00', ':48:00');
      const buy = rnd() < 0.5, entry = 2650 + rnd() * 40, win = rnd() < 0.56, mv = win ? 6 : -4;
      const exit = buy ? entry + mv : entry - mv, mt = `${900000 + d * 10 + k}`;
      ins.run(uid, M, mt, 'XAUUSD', buy ? 'BUY' : 'SELL', 0.03, entry, exit, 0, 0, 2, t, c, mv * 3, mv * 3, win ? 1.5 : -1, 'USD', 'FundedNext', '', 0);
      const slip = () => (rnd() * 0.5 - 0.12) * (buy ? 1 : -1);
      ins.run(uid, F1, `${700000 + d * 10 + k}`, 'XAUUSD', buy ? 'BUY' : 'SELL', 0.5, entry + slip(), exit, 0, 0, 2, t, c, mv * 50, mv * 50, win ? 1.5 : -1, 'USD', 'FTMO', `5C|${mt}|0.03|0.50`, 55102026);
      if (d % 7 !== 3) ins.run(uid, F2, `${800000 + d * 10 + k}`, 'XAUUSD', buy ? 'BUY' : 'SELL', 0.25, entry + slip(), exit, 0, 0, 2, t, c, mv * 25, mv * 25, win ? 1.5 : -1, 'USD', 'FTMO', `5C|${mt}|0.03|0.25`, 55102026);
    }
  }

  // Futures: 8 NinjaTrader accounts (Topstep / Apex, evaluation + funded) copying one lead account on MNQ
  const fut = [['TS-50K-01', 'Topstep 50K', 50000, 2, 3, 6], ['TS-50K-02', 'Topstep 50K', 50000, 2, 3, 6], ['TS-150K-01', 'Topstep 150K', 150000, 2, 3, 0],
    ['APEX-50K-11', 'Apex 50K', 50000, 0, 5, 6], ['APEX-50K-12', 'Apex 50K', 50000, 0, 5, 6], ['APEX-100K-07', 'Apex 100K', 100000, 0, 6, 0],
    ['APEX-100K-08', 'Apex 100K', 100000, 0, 6, 0], ['TS-100K-03', 'Topstep 100K', 100000, 2, 4, 6]];
  for (const [a, l, st, dl, mx, tg] of fut) {
    db.prepare('INSERT OR IGNORE INTO accounts (user_id, account_number, label, prop_daily, prop_max, prop_target, prop_start) VALUES (?, ?, ?, ?, ?, ?, ?)').run(uid, a, l, dl || null, mx, tg || null, st);
  }
  const fi = db.prepare(`INSERT INTO journal_trades (user_id, account_number, position_id, symbol, side, lots, entry, exit, sl, tp, digits,
    open_time, close_time, profit, net, r, currency, broker, comment, magic, platform) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (let d = 24; d >= 0; d--) {
    const day = new Date(Date.now() - d * 864e5); if ([0, 6].includes(day.getDay())) continue;
    for (let k = 0; k < 2; k++) {
      const t = `${day.toISOString().slice(0, 10)}T1${k + 4}:3${k}:0${k}`, c = t.replace(/:0\d$/, ':40').replace(/T1(\d):3/, 'T1$1:5');
      const buy = rnd() < 0.55, entry = 21000 + rnd() * 300, win = rnd() < 0.6, pts = win ? 18 + rnd() * 20 : -(10 + rnd() * 8);
      fut.forEach(([a, l], i) => {
        if (d === 2 && k === 1 && i === 5) return;   // one copy that did not land
        const q = l.includes('150K') ? 3 : l.includes('100K') ? 2 : 1, net = Math.round(pts * 2 * q * 100) / 100;
        fi.run(uid, a, `F${d}${k}${i}`, 'MNQZ6', buy ? 'BUY' : 'SELL', q, entry + i * 0.25, buy ? entry + pts : entry - pts, 0, 0, 2,
          t.slice(0, 17) + String(i).padStart(2, '0'), c, net, net, win ? 1.4 : -1, 'USD', l.split(' ')[0], '', 0, 'NinjaTrader');
      });
    }
  }
  // the live state, refreshed every 2 s so the board shows "Live" while shots are taken
  const live = () => {
  const now = Math.floor(Date.now() / 1000);
  const body = [
    '#M', `H;1.30;${M};4410;${now};${now + 7200};6182.40;6201.10;0;1;2`,
    `P;910001;XAUUSD;0;0.03;2671.35;2664.80;2684.00;${now};19.65;3.000000`,
    `P;910002;NAS100;1;0.10;21140.5;21178.0;21060.0;${now};3.75;0.100000`, 'E;2',
    '#C', 'X;0;0', `P;${F2}`, 'E',
    '#F',
    `S;${F1};FTMO;Copying;3;0.25% (M 0.25%);3820;8820;2;214.50;${now};106240.00;106454.50;100000;10;1210.00;USD;4.00;9.00`, 'E',
    `S;${F2};FTMO;Paused by Master;1;0.25% (M 0.25%);2140;4310;0;0;${now};51310.00;51310.00;50000;8;0.00;USD;4.00;9.00`, 'E',
    '#A;0',
  ].join('\n');
  db.prepare(`INSERT INTO copier_state (user_id, channel, account, body, updated_at) VALUES (?, 'MAIN', ?, ?, datetime('now'))
    ON CONFLICT(user_id, channel) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`).run(uid, M, body);
  };
  live();
  setInterval(live, 2000).unref();
};
