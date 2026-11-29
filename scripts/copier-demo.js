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
