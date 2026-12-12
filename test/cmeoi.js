// CME volume + open interest (src/cmeoi.js): parsing CME's settlements JSON, storing, the "both up" days, paste fallback.
const assert = require('assert');
const Database = require('better-sqlite3');
const cm = require('../src/cmeoi');
const db = new Database(':memory:'); cm.init(db);

const v = cm.parseSettlements({ settlementType: 'Final', settlements: [
  { month: 'FEB 27', open: '3,801.0', high: '3,810.5', low: '3,788.0', last: '3,796.0', settle: '3,795.5', volume: '100,000', openInterest: '300,000' },
  { month: 'APR 27', open: '3,820.0', high: '3,830.0', low: '3,800.0', last: '3,815.0', settle: '3,815.0', volume: '13,094', openInterest: '52,525' },
  { month: 'Total', volume: '113,094', openInterest: '352,525' }] });
assert.deepStrictEqual([v.o, v.h, v.l, v.c, v.vol, v.oi], [3801, 3810.5, 3788, 3795.5, 113094, 352525]);
assert.strictEqual(cm.parseSettlements({ settlements: [] }), null);

// fake CME: 10 weekdays, OI and volume both up on the 6th
const days = cm.weekdays(10);   // refresh asks newest first
let i = 0;
const fetchFn = async () => { const k = i++; const both = k === 5;
  const body = ({ settlements: [{ month: 'FEB 27', open: '100', high: '105', low: both ? '90' : '95', settle: '102', volume: String(both ? 9000 : 5000 + k), openInterest: '1' }, { month: 'Total', volume: String(both ? 9000 : 5000 + k), openInterest: String(both ? 2000 : 1000 + k) }] });
  return { ok: true, text: async () => JSON.stringify(body) }; };
(async () => {
  const n = await cm.refresh(db, { fetchFn, days: 10, gap: 0, keys: ['GC'] });
  assert.strictEqual(n, 10);
  const S = cm.snapshot(db, 'GC');
  assert.ok(S.both.some((b) => b.d === days[5] && b.l === 90), 'both-up day found');
  assert.strictEqual(S.both.find((b) => b.d === days[5]).held, true, 'its low held (later lows 95)');
  assert.strictEqual(cm.readDay(true, true).t, 'New buyers coming in');
  assert.ok(cm.html([S]).includes('Where big money stepped in'));
  assert.ok(cm.widget(S).bars.length > 0);
  assert.strictEqual(cm.paste(db, 'NQ', '2026-12-08 113094 352525\n12/09/2026, 120000, 353000\njunk'), 2);
  assert.deepStrictEqual(cm.marketsFor(db, ['NAS100']), ['NQ', 'GC']);
  console.log('cmeoi ok');
})().catch((e) => { console.error(e); process.exit(1); });
