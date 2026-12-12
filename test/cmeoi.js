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

// fake CME: 10 trade days of volume + OI (both up on the 4th oldest), candles for the last 5 from settlements, older from Yahoo
const days = cm.weekdays(10).reverse();   // oldest first
const ymd = (d) => d.replace(/-/g, ''), mdy = (d) => `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}`;
const fetchFn = async (url) => {
  let body;
  if (url.includes('/Volume/LastTotals/')) body = { vdate: days.map((d, k) => ({ formattedDate: ymd(d), futureVolume: String(k === 3 ? 9000 : 5000 + k), futureOi: String(k === 3 ? 2000 : 1000 + k) })) };
  else if (url.includes('/Settlements/Futures/TradeDate/')) body = days.slice(-5).reverse().map((d) => [mdy(d), 'Final']);
  else if (url.includes('/Settlements/Futures/Settlements/')) body = { settlements: [{ month: 'FEB 27', open: '100', high: '105', low: '95', settle: '102', volume: '5000', openInterest: '1' }, { month: 'Total', volume: '5000', openInterest: '1' }] };
  else if (url.includes('yahoo')) { const ts = days.map((d) => Date.parse(d + 'T05:00:00Z') / 1000); body = { chart: { result: [{ meta: { gmtoffset: -18000 }, timestamp: ts, indicators: { quote: [{ open: ts.map(() => 100), high: ts.map(() => 105), low: days.map((d, k) => (k === 3 ? 90 : 95)), close: ts.map(() => 102) }] } }] } }; }
  return { ok: true, text: async () => JSON.stringify(body) };
};
(async () => {
  const n = await cm.refresh(db, { fetchFn, gap: 0, keys: ['GC'] });
  assert.strictEqual(n, 10);
  assert.strictEqual(db.prepare("SELECT COUNT(*) n FROM cme_days WHERE prod='GC' AND c IS NOT NULL").get().n, 10, 'every day has a candle');
  const S = cm.snapshot(db, 'GC');
  assert.ok(S.both.some((b) => b.d === days[3] && b.l === 90), 'both-up day found');
  assert.strictEqual(S.both.find((b) => b.d === days[3]).held, true, 'its low held (later lows 95)');
  assert.strictEqual(cm.readDay(true, true).t, 'New buyers coming in');
  assert.ok(cm.html([S]).includes('Where big money stepped in'));
  assert.ok(cm.widget(S).bars.length > 0);
  assert.strictEqual(cm.paste(db, 'NQ', '2026-12-08 113094 352525\n12/09/2026, 120000, 353000\njunk'), 2);
  assert.deepStrictEqual(cm.marketsFor(db, ['NAS100']), ['NQ', 'GC']);

  // the owner's bookmark: run it like a browser on cmegroup.com, catch the form it posts, feed that to takePush
  const vm = require('vm');
  const key = cm.pushKey(db);
  assert.ok(cm.keyOk(db, key) && !cm.keyOk(db, key + 'x') && !cm.keyOk(db, ''));
  const js = decodeURIComponent(cm.bookmarklet('https://5abifx.com', key).slice('javascript:'.length));
  let posted = null;
  const mk = () => { const e = { children: [], appendChild(c) { this.children.push(c); }, submit() { posted = { action: e.action, f: Object.fromEntries(e.children.map((c) => [c.name, c.value])) }; } }; return e; };
  const bfetch = async (u) => { const r = await fetchFn('https://www.cmegroup.com' + u); return { ok: true, json: async () => JSON.parse(await r.text()) }; };
  vm.runInNewContext(js, { location: { hostname: 'www.cmegroup.com' }, fetch: bfetch, navigator: {}, alert() {}, encodeURIComponent, JSON, Number, String,
    document: { title: '', createElement: mk, body: { appendChild() {} } } });
  for (let i = 0; i < 50 && !posted; i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(posted, 'bookmark posted a form');
  assert.strictEqual(posted.action, 'https://5abifx.com/api/cme-push');
  assert.strictEqual(posted.f.key, key);
  const db2 = new Database(':memory:'); cm.init(db2);
  assert.ok(posted.f.data.length < 90000, 'fits the form body limit');
  assert.strictEqual(cm.takePush(db2, JSON.parse(posted.f.data)), 60, '6 markets x 10 days');
  assert.strictEqual(db2.prepare("SELECT COUNT(*) n FROM cme_days WHERE prod='SI' AND c = 102").get().n, 5, 'last 5 candles from settlements');
  assert.strictEqual(cm.paste(db2, '', posted.f.data), 60, 'the copied text pastes too');

  // CME blocks the server (403): stop asking CME, still fill older candles from Yahoo
  const db3 = new Database(':memory:'); cm.init(db3);
  cm.takePush(db3, { GC: { v: days.map((d, k) => [ymd(d), 5000 + k, 1000 + k]) } });
  const seen = [];
  const f403 = async (url) => { seen.push(url); if (url.includes('cmegroup')) return { ok: false, status: 403, text: async () => '' }; return fetchFn(url); };
  await cm.refresh(db3, { fetchFn: f403, gap: 0, keys: ['GC'] });
  assert.match(cm.status().lastErr, /HTTP 403/);
  assert.strictEqual(db3.prepare("SELECT COUNT(*) n FROM cme_days WHERE c IS NOT NULL").get().n, 10, 'candles filled from Yahoo');
  seen.length = 0; await cm.refresh(db3, { fetchFn: f403, gap: 0, keys: ['GC'] });
  assert.ok(!seen.some((u) => u.includes('cmegroup')), 'no more CME calls once blocked');
  console.log('cmeoi ok');
})().catch((e) => { console.error(e); process.exit(1); });
