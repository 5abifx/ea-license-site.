// One R for every trade, everywhere: R = net result (after commission and swap) / money lost at the first stop.
// The Journal EA and the NinjaTrader/Quantower ports send R this way. Trades typed by hand, imported from CSV
// or with a stop typed in later get it from here, so the trades list, the trade page, the chart and the stats agree.
const fin = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

// t: { side, entry, exit, lots, partials (array or JSON), profit, commission, swap, net }, sl: the first stop.
// Returns { r, riskMoney } or null when R cannot be known (no stop on the losing side, no prices).
function rFromStop(t, sl) {
  const dir = t.side === 'SELL' ? -1 : 1;
  const entry = Number(t.entry), exit = Number(t.exit), net = Number(t.net);
  if (!fin(t.entry) || !fin(t.exit) || !fin(sl) || !fin(t.net) || entry <= 0 || exit <= 0) return null;
  const dist = (entry - Number(sl)) * dir;
  if (!(dist > 0)) return null;
  // average exit price over every close (partials + the last close), weighted by lots
  let parts = t.partials;
  if (typeof parts === 'string') { try { parts = JSON.parse(parts || '[]'); } catch (e) { parts = []; } }
  parts = (Array.isArray(parts) ? parts : []).filter((p) => fin(p.price) && fin(p.lots) && p.lots > 0);
  const lots = Number(t.lots) || 0, partLots = parts.reduce((a, p) => a + Number(p.lots), 0), rest = Math.max(0, lots - partLots);
  const avgExit = parts.length && partLots + rest > 0 ? (parts.reduce((a, p) => a + p.price * p.lots, 0) + exit * rest) / (partLots + rest) : exit;
  const move = (avgExit - entry) * dir;
  // money per 1.0 of price for the whole size, from the result before costs
  const gross = fin(t.profit) ? Number(t.profit) : net - (Number(t.commission) || 0) - (Number(t.swap) || 0);
  const perPrice = Math.abs(move) > Math.abs(entry) * 1e-6 && gross * move > 0 ? gross / move : null;
  if (perPrice) {
    const riskMoney = perPrice * dist;
    return { r: net / riskMoney, riskMoney };
  }
  // closed at entry (or no money known): R from prices only
  const r = move / dist;
  return { r, riskMoney: r ? Math.abs(net / r) : null };
}

module.exports = { rFromStop };
