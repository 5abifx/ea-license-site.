// Trader DNA accuracy checks: node test/dna.js
const assert = require('assert');
const D = require('../src/dna');
const iso = (m) => new Date(m).toISOString().slice(0, 19);
let id = 0;
const T = (o, h, lots, net) => ({ id: ++id, account_number: '1', symbol: 'XAUUSD', side: 'BUY', lots, open_time: iso(o), close_time: iso(o + h * 6e4), net, r: net / 100 });
const base = Date.UTC(2026, 9, 1, 10);

// a scalper firing fast trades at the same small lot is never flagged
const scalp = [];
for (let d = 0; d < 10; d++) for (let k = 0; k < 9; k++) scalp.push(T(base + d * 864e5 + k * 80e3, 1, 0.2, k % 3 ? 20 : -20));
assert.deepStrictEqual(D.flagList(D.prep(scalp), new Set()).map((f) => f.code), [], 'scalper bursts must not be flagged');

// a loss, then back in 2 minutes later with double the lot = revenge
const rev = [];
for (let d = 0; d < 25; d++) {
  const t0 = base + d * 864e5;
  rev.push(T(t0, 30, 0.5, -100));
  rev.push(d % 5 === 0 ? T(t0 + 32 * 6e4, 10, 1.0, -200) : T(t0 + 3 * 36e5, 60, 0.5, 150));
}
const f = D.flagList(D.prep(rev), new Set());
assert.strictEqual(f[0].code, 'revenge'); assert.strictEqual(f[0].total, 5);
// "This was planned" drops a trade from the checks
const planned = new Set([rev[1].id]);
assert.strictEqual(D.flagList(D.prep(rev.filter((t) => !planned.has(t.id))), planned).find((x) => x.code === 'revenge').total, 4);

// the test: consistent answers give one style and high confidence; every set has two twin pairs
for (const code of Object.keys(D.SETS)) {
  const R = D.scoreTest(code, D.SETS[code].map((q) => (q.a.find((a) => a[1] === 'trend') || q.a[0])[1]));
  assert.strictEqual(R.style, 'trend', code);
  const twins = D.SETS[code].filter((q) => q.twin).length;
  assert.strictEqual(twins, 4, `set ${code} has 2 twin pairs`);
}
assert.ok(D.scoreTest('A', []).error, 'too few answers is refused');
assert.strictEqual(D.nextSet({ set_code: 'D' }), 'A');
console.log('Trader DNA checks passed');
