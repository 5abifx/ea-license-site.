// Demo data for the Day plan screenshots (scripts/shots.js --dayplan): today's plan with its trades and review,
// three weeks of past plans, and four students for Mentor > Day plans. Throwaway database only.
const TP = require('../src/tradeplans');

module.exports = (db, uid) => {
  const today = TP.brokerNow(7).slice(0, 10);
  const dayMs = Date.parse(today + 'T12:00:00Z');
  const ds = (k) => new Date(dayMs - k * 864e5).toISOString().slice(0, 10);
  const plan = db.prepare(`INSERT OR REPLACE INTO day_plans (user_id, day, symbol, read, ctrl, expect, a, b, rules, saved_at, review, reviewed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const A = { idea: 'Sell the retest of VAL after a failed push back into value.', e: 2648, s: 2654.5, t: 2629 };
  const B = { idea: 'Price accepts back in value: buy the POC hold, aim for the single prints.', e: 2656, s: 2651, t: 2671 };
  const R = { max: '2', risk: '0.5', mind: 'Calm' };
  const rv = (market, entry, manage, rules, lesson) => JSON.stringify({ market, entry, manage, rules, lesson });
  const put = (u, day, review) => plan.run(u, day, 'XAUUSD', JSON.stringify(['b shape', 'Single prints above', 'Poor high', 'Open below value']), 'Sellers',
    'Sellers held yesterday\'s value. If we stay under VAL, I expect a push to the poor low.', JSON.stringify(A), JSON.stringify(B), JSON.stringify(R),
    day + ' 00:40:00', review || '{}', review ? day + ' 09:00:00' : null);
  put(uid, today, rv('A', 'late', 'moved', 'off', 'I saw the retest and waited for one more candle. Next time: limit order at the plan price.'));
  const tr = db.prepare(`INSERT INTO journal_trades (user_id, account_number, position_id, symbol, side, lots, entry, exit, sl, tp, digits,
    open_time, close_time, profit, net, r, currency, broker) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  db.prepare("DELETE FROM journal_trades WHERE user_id = ? AND substr(open_time, 1, 10) = ?").run(uid, today);
  tr.run(uid, '1234567', 'dp1', 'XAUUSD', 'SELL', 0.5, 2641.2, 2644.0, 2647.6, 2629, 2, today + ' 00:52:00', today + ' 01:40:00', -112, -112, -1.0, 'USD', 'Demo');
  tr.run(uid, '1234567', 'dp2', 'XAUUSD', 'BUY', 0.5, 2663.5, 2666.0, 2660, 2670, 2, today + ' 02:14:00', today + ' 02:50:00', 48, 48, 0.4, 'USD', 'Demo');
  const past = [['A', 'ontime', 'yes', 'yes'], ['A', 'late', 'yes', 'yes'], ['B', 'ontime', 'yes', 'yes'], ['A', 'late', 'moved', 'yes'], ['none', 'ontime', 'yes', 'yes'],
    ['A', 'ontime', 'yes', 'yes'], ['A', 'missed', 'yes', 'yes'], ['B', 'ontime', 'closed', 'yes'], ['A', 'ontime', 'yes', 'yes'], null, ['A', 'late', 'yes', 'off'], ['none', 'early', 'moved', 'off']];
  let k = 1;
  past.forEach((p) => { let d; do { d = ds(k++); } while ([0, 6].includes(new Date(d + 'T12:00:00Z').getUTCDay())); put(uid, d, p ? rv(p[0], p[1], p[2], p[3], '') : null); });
  // students for Mentor > Day plans
  [['Arjun', rv('A', 'late', 'moved', 'yes', 'Saw the retest, waited one more candle.')], ['Simran', rv('A', 'ontime', 'yes', 'yes', 'Patient, took Plan A at the price.')],
    ['Harpreet', null], ['Navdeep', 'none']].forEach(([name, review], i) => {
    const id = db.prepare("INSERT INTO users (email, name, password_hash, status, student, mentor_share) VALUES (?, ?, 'x', 'active', 1, 1)").run(`dp${i}@test.com`, name).lastInsertRowid;
    if (review !== 'none') put(id, today, review);
    tr.run(id, '55' + i, 'sp' + i, 'XAUUSD', 'SELL', 0.5, 2647 - i, 2638, 2654.5, 2629, 2, today + ' 01:0' + i + ':00', today + ' 02:00:00', i === 1 ? 210 : -80, i === 1 ? 210 : -80, i === 1 ? 2.1 : -0.8, 'USD', 'Demo');
  });
};
