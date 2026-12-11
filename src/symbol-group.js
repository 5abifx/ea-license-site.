// Puts a trade's symbol into its market, so one market reads as one group whatever the broker calls it:
// XAUUSD, XAUUSD.r, XAUUSDm, GC, MGCZ5 -> Gold · NQ, MNQ, NAS100, US100, USTEC -> NQ · BTCUSD, MBT -> BTC ...
// Anything else keeps its own name without the broker suffix (EURUSD.pro -> EURUSD, CLZ5 -> Oil, ZBH6 -> ZB).
const FAM = [
  ['gold', 'Gold', /^(XAU|GC$|MGC$|GOLD)/],
  ['silver', 'Silver', /^(XAG|SI$|SIL$|SILVER)/],
  ['nq', 'NQ', /^(MNQ$|NQ$|NAS|US100|USTEC|NDX|NSDQ|USATEC)/],
  ['es', 'ES', /^(MES$|ES$|US500|SPX|SP500|USA500)/],
  ['ym', 'YM', /^(MYM$|YM$|US30|DJ30|WS30|DJI|USA30)/],
  ['rty', 'RTY', /^(M2K$|RTY$|US2000|RUSSELL)/],
  ['btc', 'BTC', /^(BTC|MBT$|XBT)/],
  ['eth', 'ETH', /^(ETH|MET$)/],
  ['oil', 'Oil', /^(MCL$|CL$|USOIL|WTI|XTI|XBR|UKOIL|BRENT)/],
  ['dax', 'DAX', /^(GER|DE40|DE30|FDAX|FDXM|DAX)/],
];
const CCY = new Set('USD EUR GBP JPY AUD NZD CAD CHF SGD HKD ZAR MXN NOK SEK TRY PLN CNH'.split(' '));

function root(sym) {
  let s = String(sym || '').toUpperCase().trim().split(/[\s.#!_\-:/]/)[0] || '';
  // futures month code at the end: NQZ5, MNQZ25, ESH26
  const f = s.match(/^([A-Z0-9][A-Z0-9]{0,3}?)[FGHJKMNQUVXZ]\d{1,2}$/);
  if (f) s = f[1];
  return s;
}

const memo = new Map();
// -> { key, label }  key is lower case and safe in a URL
function group(sym) {
  const raw = String(sym || '');
  if (memo.has(raw)) return memo.get(raw);
  const r = root(raw);
  let out = null;
  for (const [key, label, re] of FAM) if (re.test(r)) { out = { key, label }; break; }
  if (!out) {
    // forex with a broker letter on the end: EURUSDM, GBPJPYC
    const fx = r.length > 6 && CCY.has(r.slice(0, 3)) && CCY.has(r.slice(3, 6)) ? r.slice(0, 6) : r;
    out = { key: (fx || 'other').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16) || 'other', label: fx || 'Other' };
  }
  if (memo.size > 5000) memo.clear();
  memo.set(raw, out);
  return out;
}

// stats per market for a list of trades, biggest market (most trades) first
function stats(trades) {
  const by = {};
  trades.forEach((t) => {
    const g = group(t.symbol);
    const s = (by[g.key] ||= { key: g.key, label: g.label, syms: new Set(), n: 0, w: 0, net: 0, gw: 0, gl: 0, r: 0, nr: 0, nets: [] });
    const v = Number(t.net) || 0;
    s.syms.add(t.symbol); s.n++; s.net += v; s.nets.push(v);
    if (v > 0) { s.w++; s.gw += v; } else if (v < 0) s.gl -= v;
    if (t.r !== null && t.r !== undefined && t.r !== '') { s.r += Number(t.r); s.nr++; }
  });
  return Object.values(by).map((s) => ({ ...s, syms: [...s.syms], pf: s.gl ? s.gw / s.gl : null, rSum: s.nr ? s.r : null }))
    .sort((a, b) => b.n - a.n || b.net - a.net);
}

module.exports = { group, root, stats };
