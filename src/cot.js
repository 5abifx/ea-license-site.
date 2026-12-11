// COT report (CFTC Commitments of Traders, legacy futures-only) for the Desk.
// Public data from the CFTC's open API (publicreporting.cftc.gov), refreshed for everyone every 6 hours and kept in cot_rows
// so a restart or a CFTC outage still shows the last report. Each trader sees only the markets of the symbols they trade,
// explained in plain words: who is buying, who is selling, and what changed since the week before.
const { esc } = require('./views');

// market code -> name. inv: true when the futures contract is quoted against the USD the other way round (yen futures vs USDJPY)
const MARKETS = {
  '088691': { name: 'Gold', short: 'Gold' },
  '084691': { name: 'Silver', short: 'Silver' },
  '085692': { name: 'Copper', short: 'Copper' },
  '067651': { name: 'Crude oil (WTI)', short: 'Oil' },
  '023651': { name: 'Natural gas', short: 'Gas' },
  '099741': { name: 'Euro', short: 'EUR' },
  '096742': { name: 'British pound', short: 'GBP' },
  '097741': { name: 'Japanese yen', short: 'JPY' },
  '092741': { name: 'Swiss franc', short: 'CHF' },
  '090741': { name: 'Canadian dollar', short: 'CAD' },
  '232741': { name: 'Australian dollar', short: 'AUD' },
  '112741': { name: 'New Zealand dollar', short: 'NZD' },
  '095741': { name: 'Mexican peso', short: 'MXN' },
  '098662': { name: 'US dollar index', short: 'DXY' },
  '13874A': { name: 'S&P 500 (E-mini)', short: 'S&P 500' },
  '209742': { name: 'Nasdaq 100 (E-mini)', short: 'Nasdaq' },
  '124603': { name: 'Dow Jones (E-mini)', short: 'Dow' },
  '240741': { name: 'Nikkei 225', short: 'Nikkei' },
  '133741': { name: 'Bitcoin', short: 'Bitcoin' },
  '043602': { name: 'US 10-year bonds', short: 'Bonds' },
};
const CUR = { EUR: '099741', GBP: '096742', JPY: '097741', CHF: '092741', CAD: '090741', AUD: '232741', NZD: '112741', MXN: '095741' };

// broker symbol -> [{ code, inv }] (inv: big funds buying this market pushes the symbol DOWN)
function marketsOf(sym) {
  const s = String(sym || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const one = (code, inv = false) => [{ code, inv }];
  const FX = 'EUR|GBP|USD|JPY|CHF|CAD|AUD|NZD|MXN';
  const fx = s.match(new RegExp(`^(${FX})(${FX})`));
  if (fx) return fxPair(fx[1], fx[2]);
  if (/XAU|GOLD/.test(s)) return one('088691');
  if (/XAG|SILVER/.test(s)) return one('084691');
  if (/COPPER|XCU|HG/.test(s) && !/[A-Z]{3}HG/.test(s)) return one('085692');
  if (/WTI|USOIL|CRUDE|XTI|^CL|OIL/.test(s)) return one('067651');
  if (/NGAS|NATGAS|XNG/.test(s)) return one('023651');
  if (/NAS|NDX|USTEC|US100|NQ/.test(s)) return one('209742');
  if (/SPX|US500|SP500|SPX500|^ES/.test(s)) return one('13874A');
  if (!fx && /US30|DJ30|DJI|DOW|WS30|^YM/.test(s)) return one('124603');
  if (/JP225|NIK|JPN225/.test(s)) return one('240741');
  if (/BTC|BITCOIN/.test(s)) return one('133741');
  if (/DXY|USDX|DOLLAR/.test(s)) return one('098662');
  return [];
}
// forex pair, e.g. EURUSD, USDJPY, EURJPYm: base currency as is, quote currency read the other way round
function fxPair(base, quote) {
  const out = [];
  if (CUR[base]) out.push({ code: CUR[base], inv: false });
  if (CUR[quote]) out.push({ code: CUR[quote], inv: true });
  return out;
}

// ---------- storage + refresh ----------
function init(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS cot_rows (
    code TEXT NOT NULL, d TEXT NOT NULL,            -- market code, report date (Tuesday) YYYY-MM-DD
    oi INTEGER, nl INTEGER, ns INTEGER,             -- open interest, big funds (non-commercial) long / short
    cl INTEGER, cs INTEGER, sl INTEGER, ss INTEGER, -- commercials (hedgers) long / short, small traders long / short
    PRIMARY KEY (code, d))`);
  db.exec('CREATE TABLE IF NOT EXISTS cot_meta (k TEXT PRIMARY KEY, v TEXT)');
}

const API = 'https://publicreporting.cftc.gov/resource/6dca-aqww.json';
const num = (v) => { const x = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(x) ? Math.round(x) : null; };
function parseRow(r) {
  const g = (k) => r[k] ?? r[k.toUpperCase()];
  const code = String(g('cftc_contract_market_code') || '').trim();
  const d = String(g('report_date_as_yyyy_mm_dd') || '').slice(0, 10);
  if (!MARKETS[code] || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  return { code, d, oi: num(g('open_interest_all')), nl: num(g('noncomm_positions_long_all')), ns: num(g('noncomm_positions_short_all')),
    cl: num(g('comm_positions_long_all')), cs: num(g('comm_positions_short_all')), sl: num(g('nonrept_positions_long_all')), ss: num(g('nonrept_positions_short_all')) };
}
function store(db, rows) {
  const up = db.prepare(`INSERT INTO cot_rows (code, d, oi, nl, ns, cl, cs, sl, ss) VALUES (@code, @d, @oi, @nl, @ns, @cl, @cs, @sl, @ss)
    ON CONFLICT(code, d) DO UPDATE SET oi = excluded.oi, nl = excluded.nl, ns = excluded.ns, cl = excluded.cl, cs = excluded.cs, sl = excluded.sl, ss = excluded.ss`);
  let n = 0;
  db.transaction(() => rows.forEach((r) => { const p = r && r.code ? r : parseRow(r); if (p && p.nl !== null && p.ns !== null) { up.run(p); n++; } }))();
  db.prepare("DELETE FROM cot_rows WHERE d < date('now', '-800 days')").run();
  return n;
}

// last ~14 months of every market in one request
async function refresh(db, { fetchFn = globalThis.fetch } = {}) {
  const since = new Date(Date.now() - 430 * 864e5).toISOString().slice(0, 10);
  const codes = Object.keys(MARKETS).map((c) => `'${c}'`).join(',');
  const q = new URLSearchParams({
    $select: 'cftc_contract_market_code,report_date_as_yyyy_mm_dd,open_interest_all,noncomm_positions_long_all,noncomm_positions_short_all,comm_positions_long_all,comm_positions_short_all,nonrept_positions_long_all,nonrept_positions_short_all',
    $where: `cftc_contract_market_code in (${codes}) AND report_date_as_yyyy_mm_dd >= '${since}T00:00:00'`,
    $order: 'report_date_as_yyyy_mm_dd DESC', $limit: '5000',
  });
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetchFn(`${API}?${q}`, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('CFTC HTTP ' + r.status);
    const n = store(db, await r.json());
    db.prepare("INSERT INTO cot_meta (k, v) VALUES ('fetched', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(new Date().toISOString());
    return n;
  } finally { clearTimeout(tm); }
}
// refresh now (unless fresh) and every 6 hours; never in tests or screenshot runs
function schedule(db) {
  if (process.env.COT_OFF === '1' || process.env.NODE_ENV === 'test') return;
  const run = () => refresh(db).catch((e) => console.error('COT refresh failed:', e.message));
  const last = db.prepare("SELECT v FROM cot_meta WHERE k = 'fetched'").get();
  if (!last || Date.now() - Date.parse(last.v) > 6 * 3600e3) setTimeout(run, 15000).unref();
  setInterval(run, 6 * 3600e3).unref();
}

// ---------- reading it ----------
const net = (r, g) => (g === 'n' ? r.nl - r.ns : g === 'c' ? r.cl - r.cs : r.sl - r.ss);
function market(db, code) {
  const rows = db.prepare('SELECT * FROM cot_rows WHERE code = ? ORDER BY d DESC LIMIT 53').all(code);
  if (rows.length < 2) return null;
  const [now, prev] = rows;
  const yr = rows.map((r) => net(r, 'n'));
  const lo = Math.min(...yr), hi = Math.max(...yr);
  const idx = hi > lo ? Math.round(((yr[0] - lo) / (hi - lo)) * 100) : 50;   // where big funds' position sits in its 1-year range
  const grp = (g) => {
    const L = g + 'l', S = g + 's', n0 = net(now, g), n1 = net(prev, g);
    const tot = (now[L] || 0) + (now[S] || 0), totP = (prev[L] || 0) + (prev[S] || 0);
    return { long: now[L], short: now[S], dl: now[L] - prev[L], ds: now[S] - prev[S], net: n0, dnet: n0 - n1,
      pct: tot ? Math.round((now[L] / tot) * 100) : 50, pctPrev: totP ? Math.round((prev[L] / totP) * 100) : 50 };
  };
  // weeks in a row the big funds' net moved the same way
  let streak = 0; const dir0 = Math.sign(yr[0] - yr[1]);
  for (let i = 0; i + 1 < yr.length && dir0 && Math.sign(yr[i] - yr[i + 1]) === dir0; i++) streak++;
  return { code, ...MARKETS[code], date: now.d, prevDate: prev.d, oi: now.oi, doi: (now.oi || 0) - (prev.oi || 0),
    funds: grp('n'), comm: grp('c'), small: grp('s'), idx, streak, dir: dir0, hist: yr.slice(0, 52).reverse() };
}

// plain-word reading of one market (for a symbol; inv flips the meaning for that symbol)
function read(M, inv, sym) {
  const F = M.funds, side = F.net >= 0 ? 'buyers' : 'sellers';
  const adding = Math.sign(F.dnet) === Math.sign(F.net || 1);
  const small = Math.abs(F.dnet) < Math.max(1, (M.oi || 0) * 0.004);   // under 0.4% of open contracts: noise
  const bet = F.net >= 0 ? 'buys' : 'sells';
  const head = small ? `Big funds barely moved on ${M.short}` : adding ? `Big funds added to their ${M.short} ${bet}` : `Big funds cut their ${M.short} ${bet}`;
  const lines = [];
  lines.push(`Big funds are net <b>${side}</b> of ${esc(M.short)} (${fmt(Math.abs(F.net))} contracts) and ${F.dnet === 0 ? 'did not change it' : adding ? 'added to that bet' : 'cut that bet'} (${sg(F.dnet)}${fmt(Math.abs(F.dnet))}).`);
  if (M.streak >= 3) lines.push(`That is ${M.streak} weeks in a row of ${M.dir > 0 ? 'buying' : 'selling'}.`);
  lines.push(M.idx >= 85 ? (F.net > 0 ? 'Their buying is near the most in a year: the trade is crowded, late buyers can get trapped.' : 'Their selling is the smallest in a year: sellers are giving up.')
    : M.idx <= 15 ? (F.net < 0 ? 'Their selling is near the most in a year: the trade is crowded, late sellers can get trapped.' : 'Their buying is the smallest in a year: buyers are giving up.')
    : `Their position sits at ${M.idx}% of its 1-year range (0 = most short, 100 = most long).`);
  lines.push(M.doi > 0 ? 'More contracts are open than last week: new money is coming in.' : M.doi < 0 ? 'Fewer contracts are open than last week: money is leaving.' : 'Open contracts are flat.');
  if (Math.sign(M.comm.net) !== Math.sign(F.net) && M.comm.net) lines.push('Hedgers (producers, banks) sit on the other side, as usual.');
  // lean for the symbol traded
  const base = small ? 0 : Math.sign(F.dnet), crowded = (M.idx >= 90 && base > 0) || (M.idx <= 10 && base < 0);
  const lean = base * (inv ? -1 : 1) * (crowded ? 0.5 : 1);
  const leanTxt = lean >= 1 ? 'Supports buys' : lean <= -1 ? 'Supports sells' : lean > 0 ? 'Buys, but crowded' : lean < 0 ? 'Sells, but crowded' : 'No clear push';
  const forSym = inv && !small ? `For ${esc(sym)}: funds ${F.dnet >= 0 ? 'buying' : 'selling'} ${esc(M.short)} pushes ${esc(sym)} ${F.dnet >= 0 ? 'down' : 'up'}.` : '';
  return { head, lines, lean, leanTxt, forSym };
}
const fmt = (v) => Number(v || 0).toLocaleString('en-US');
const sg = (v) => (v < 0 ? '−' : '+');

// cards for the symbols a trader uses, most traded first (max 4 markets)
function forTrader(db, symbols) {
  const seen = new Map();
  symbols.forEach((sym) => marketsOf(sym).forEach((x) => { if (!seen.has(x.code) && seen.size < 4) seen.set(x.code, { ...x, sym }); }));
  const fetched = db.prepare("SELECT v FROM cot_meta WHERE k = 'fetched'").get();
  // the dollar moves everything: its panel shows for every trader
  const dk = [...seen.keys()]; if (!dk.includes('098662')) dk.push('098662');
  return { drivers: dk.map((c) => drivers(db, c)).filter(Boolean), picks: [...seen.values()], cards: [...seen.values()].map((x) => { const M = market(db, x.code); return M ? { M, sym: x.sym, inv: x.inv, R: read(M, x.inv, x.sym) } : null; }).filter(Boolean),
    fetched: fetched ? fetched.v : null };
}

// ---------- drivers: gold and Nasdaq move with more than their own futures ----------
// each driver: market, group (n big funds, c hedgers), how its change pushes the asset (+1 same way, -1 against), plain words
const DRIVERS = {
  '088691': { name: 'Gold', list: [
    { code: '088691', g: 'n', dir: 1, label: 'Demand', who: 'Big funds on gold', up: 'bought', dn: 'sold' },
    { code: '088691', g: 'c', dir: 1, label: 'Supply', who: 'Miners and banks', up: 'hedged less', dn: 'hedged more' },
    { code: '098662', g: 'n', dir: -1, label: 'US dollar', who: 'Big funds on the dollar', up: 'bought', dn: 'sold', why: 'gold moves against the dollar' },
    { code: '043602', g: 'n', dir: 1, label: 'Yields', who: 'Big funds on US bonds', up: 'bought', dn: 'sold', why: 'bonds bought = yields fall = gold likes it' },
    { code: '084691', g: 'n', dir: 1, label: 'Silver', who: 'Big funds on silver', up: 'bought', dn: 'sold', why: 'sister metal' },
  ] },
  '098662': { name: 'the US dollar', list: [
    { code: '098662', g: 'n', dir: 1, label: 'Dollar index', who: 'Big funds on the dollar', up: 'bought', dn: 'sold' },
    { code: '099741', g: 'n', dir: -1, label: 'Euro', who: 'Big funds on the euro', up: 'bought', dn: 'sold', why: 'biggest part of the dollar index' },
    { code: '097741', g: 'n', dir: -1, label: 'Yen', who: 'Big funds on the yen', up: 'bought', dn: 'sold', why: 'safe haven vs the dollar' },
    { code: '096742', g: 'n', dir: -1, label: 'Pound', who: 'Big funds on the pound', up: 'bought', dn: 'sold' },
    { code: '043602', g: 'n', dir: -1, label: 'Yields', who: 'Big funds on US bonds', up: 'bought', dn: 'sold', why: 'bonds bought = yields fall = dollar softer' },
  ] },
  '209742': { name: 'Nasdaq', list: [
    { code: '209742', g: 'n', dir: 1, label: 'Demand', who: 'Big funds on Nasdaq', up: 'bought', dn: 'sold' },
    { code: '13874A', g: 'n', dir: 1, label: 'S&P 500', who: 'Big funds on the S&P', up: 'bought', dn: 'sold', why: 'the whole market' },
    { code: '124603', g: 'n', dir: 1, label: 'Dow', who: 'Big funds on the Dow', up: 'bought', dn: 'sold', why: 'the whole market' },
    { code: '043602', g: 'n', dir: 1, label: 'Yields', who: 'Big funds on US bonds', up: 'bought', dn: 'sold', why: 'bonds bought = yields fall = tech likes it' },
    { code: '098662', g: 'n', dir: -1, label: 'US dollar', who: 'Big funds on the dollar', up: 'bought', dn: 'sold', why: 'a strong dollar weighs on stocks' },
  ] },
};
function drivers(db, code) {
  const D = DRIVERS[code]; if (!D) return null;
  const memo = {};
  const rows = D.list.map((x) => {
    const M = memo[x.code] || (memo[x.code] = market(db, x.code)); if (!M) return null;
    const G = x.g === 'c' ? M.comm : M.funds;
    const quiet = Math.abs(G.dnet) < Math.max(1, (M.oi || 0) * 0.004);
    const push = quiet ? 0 : Math.sign(G.dnet) * x.dir;
    return { ...x, dnet: G.dnet, push, did: quiet ? 'barely moved' : G.dnet > 0 ? x.up : x.dn };
  }).filter(Boolean);
  if (rows.length < 2) return null;
  const up = rows.filter((r) => r.push > 0).length, dn = rows.filter((r) => r.push < 0).length;
  const verdict = up >= dn + 2 ? `Mostly pushing ${D.name} up` : dn >= up + 2 ? `Mostly pushing ${D.name} down` : 'Mixed: no clear push';
  return { name: D.name, rows, up, dn, flat: rows.length - up - dn, verdict, tone: up >= dn + 2 ? 'pos' : dn >= up + 2 ? 'neg' : '' };
}

// ---------- HTML ----------
const day = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
function spark(h) {
  if (h.length < 2) return '';
  const W = 220, H = 44, lo = Math.min(...h, 0), hi = Math.max(...h, 0), y = (v) => +(H - 4 - ((v - lo) / (hi - lo || 1)) * (H - 8)).toFixed(1);
  const pts = h.map((v, i) => `${+((i / (h.length - 1)) * W).toFixed(1)},${y(v)}`).join(' ');
  const last = h[h.length - 1];
  return `<svg class="cot-sp" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="z"/>
    <polyline points="${pts}" class="${last >= 0 ? 'up' : 'dn'}"/><circle cx="${W}" cy="${y(last)}" r="3" class="${last >= 0 ? 'up' : 'dn'}"/></svg>`;
}
function bar(label, who, G) {
  const d = G.pct - G.pctPrev;
  return `<div class="cot-bar"><div class="cot-bl"><b>${label}</b><span>${who}</span></div>
    <div class="cot-track" title="Long ${fmt(G.long)} · Short ${fmt(G.short)}"><i class="l" style="width:${G.pct}%"></i><i class="was" style="left:${G.pctPrev}%"></i></div>
    <div class="cot-bn"><b class="${G.pct >= 50 ? 'pos' : 'neg'}">${G.pct}% long</b><span class="${d > 0 ? 'pos' : d < 0 ? 'neg' : ''}">${d ? `${sg(d)}${Math.abs(d)} pts` : 'same'}</span></div></div>`;
}
function card({ M, sym, R }) {
  const leanCls = R.lean > 0 ? 'pos' : R.lean < 0 ? 'neg' : '';
  return `<article class="cot-card">
    <div class="cot-h"><div><span class="cot-sym">${esc(sym)}</span><span class="cot-mk">${esc(M.name)} futures</span></div><span class="cot-lean ${leanCls}">${R.leanTxt}</span></div>
    <h3 class="cot-head">${esc(R.head)}</h3>
    <div class="cot-meter" aria-label="Big funds position in its 1-year range: ${M.idx}%"><div class="cot-mt"><i style="left:${M.idx}%"></i></div>
      <div class="cot-ml"><span>Most short</span><span>1-year range</span><span>Most long</span></div></div>
    <div class="cot-bars">${bar('Big funds', 'trend followers', M.funds)}${bar('Hedgers', 'producers, banks', M.comm)}${bar('Small traders', 'retail', M.small)}</div>
    <div class="cot-trend"><span>Big funds' net, 1 year</span>${spark(M.hist)}</div>
    <ul class="cot-read">${R.forSym ? `<li class="cot-for">${R.forSym}</li>` : ''}${R.lines.map((l) => `<li>${l}</li>`).join('')}</ul>
    <div class="cot-f">Report of ${day(M.date)} vs ${day(M.prevDate)} · the line under each bar marks last week</div>
  </article>`;
}
const arrow = (p) => (p > 0 ? '<i class="ar up">▲</i>' : p < 0 ? '<i class="ar dn">▼</i>' : '<i class="ar">–</i>');
function driversHtml(D) {
  const n = D.rows.length;
  return `<article class="cot-drv">
    <div class="cot-dh"><div><span class="cot-sym">What moves ${esc(D.name)}</span><span class="cot-mk">${n} drivers from this week's report</span></div><span class="cot-lean ${D.tone}">${esc(D.verdict)}</span></div>
    <div class="cot-tug" aria-label="${D.up} up, ${D.dn} down, ${D.flat} flat"><i class="u" style="width:${(D.up / n) * 100}%"></i><i class="f" style="width:${(D.flat / n) * 100}%"></i><i class="d" style="width:${(D.dn / n) * 100}%"></i></div>
    <div class="cot-tl"><span class="pos">${D.up} up</span><span>${D.flat} flat</span><span class="neg">${D.dn} down</span></div>
    <ul class="cot-dl">${D.rows.map((r) => `<li class="${r.push > 0 ? 'pos' : r.push < 0 ? 'neg' : ''}">${arrow(r.push)}<div><b>${esc(r.label)}</b><span>${esc(r.who)} ${esc(r.did)}${r.push ? ` (${sg(r.dnet)}${fmt(Math.abs(r.dnet))})` : ''}${r.why ? ` · ${esc(r.why)}` : ''}</span></div></li>`).join('')}</ul>
  </article>`;
}
// One card: a tab per market the trader uses (CSS radio tabs, no script). Each tab: verdict + 1-year meter + funds' net line
// on the left; who holds what and the drivers on the right; three plain lines under. The how-to sits behind an ⓘ.
const MAXT = 6;
function pane(c, D, i) {
  const { M, sym, R } = c, leanCls = R.lean > 0 ? 'pos' : R.lean < 0 ? 'neg' : '';
  const plain = [R.forSym, ...R.lines].filter(Boolean).slice(0, 3);
  const drv = D ? `<div class="c2-drv"><div class="c2-dh"><b>What moves ${esc(D.name)}</b><span class="cot-lean ${D.tone}">${esc(D.verdict)}</span></div>
      <div class="cot-tug" aria-label="${D.up} up, ${D.dn} down, ${D.flat} flat"><i class="u" style="width:${(D.up / D.rows.length) * 100}%"></i><i class="f" style="width:${(D.flat / D.rows.length) * 100}%"></i><i class="d" style="width:${(D.dn / D.rows.length) * 100}%"></i></div>
      <div class="c2-chips">${D.rows.map((r) => `<span class="c2-chip ${r.push > 0 ? 'pos' : r.push < 0 ? 'neg' : ''}" title="${esc(r.who)} ${esc(r.did)}${r.push ? ` (${sg(r.dnet)}${fmt(Math.abs(r.dnet))})` : ''}${r.why ? ' · ' + esc(r.why) : ''}">${r.push > 0 ? '▲' : r.push < 0 ? '▼' : '–'} ${esc(r.label)}</span>`).join('')}</div></div>` : '';
  return `<div class="c2-p p${i}">
    <div class="c2-l"><span class="c2-lean ${leanCls}">${R.leanTxt}</span><h3 class="c2-head">${esc(R.head)}${plain.length ? ` <span class="pz-info" tabindex="0" role="button" aria-label="What this means"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r=".6"/></svg><span class="pz-tip c2-why" role="tooltip"><b>What this means</b><ul class="c2-plain">${plain.map((l, k) => `<li${k === 0 && R.forSym ? ' class="cot-for"' : ''}>${l}</li>`).join('')}</ul></span></span>` : ''}</h3>
      <div class="c2-mk">${esc(M.name)} futures · big funds sit at <b>${M.idx}%</b> of their 1-year range</div>
      <div class="cot-meter" aria-label="Big funds position in its 1-year range: ${M.idx}%"><div class="cot-mt"><i style="left:${M.idx}%"></i></div><div class="cot-ml"><span>Most short</span><span>Most long</span></div></div>
      <div class="c2-sp"><span>Big funds' net position, last year</span>${spark(M.hist)}</div></div>
    <div class="c2-r"><b class="c2-k">Who holds what</b><div class="cot-bars">${bar('Big funds', 'trend followers', M.funds)}${bar('Hedgers', 'producers, banks', M.comm)}${bar('Small traders', 'retail', M.small)}</div>${drv}</div>
  </div>`;
}
function html(T) {
  const tip = `<span class="pz-info" tabindex="0" role="button" aria-label="How to read the COT report"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r=".6"/></svg><span class="pz-tip c2-tip" role="tooltip"><b>How to read it</b>
    <span>Every Friday the US regulator (CFTC) shows who held futures on Tuesday.</span>
    <span><em>Big funds</em> trade for profit and follow trends: their change from last week matters most.</span>
    <span><em>Hedgers</em> (miners, banks) protect a business and usually sit against the trend.</span>
    <span><em>Small traders</em> are retail: a crowded side is often late.</span>
    <span><em>The meter</em>: near either end the trade is crowded and turns get more likely.</span>
    <span>A weekly backdrop for bias, not an entry signal. The data is 3 days old.</span></span></span>`;
  if (!T.picks.length && !(T.drivers || []).length) return '';
  const cards = T.cards.slice(0, MAXT);
  const dOf = (c) => (T.drivers || []).find((d) => DRIVERS[c.M.code] && d.name === DRIVERS[c.M.code].name) || (T.drivers || []).find((d) => d.name === 'the US dollar' && !/Gold|Nasdaq/.test(c.M.name));
  const when = cards[0] ? `Report of ${day(cards[0].M.date)} · compared with ${day(cards[0].M.prevDate)}` : '';
  const body = cards.length ? `${cards.map((c, i) => `<input type="radio" name="c2t" id="c2t${i}" class="c2-in"${i ? '' : ' checked'}>`).join('')}
      <div class="c2-tabs" role="tablist">${cards.map((c, i) => `<label for="c2t${i}" role="tab"><i class="${c.R.lean > 0 ? 'pos' : c.R.lean < 0 ? 'neg' : ''}"></i>${esc(c.sym)}</label>`).join('')}</div>
      <div class="c2-panes">${cards.map((c, i) => pane(c, dOf(c), i)).join('')}</div>`
    : '<p class="muted small cot-wait">The COT report is loading. It shows here after the next update (every 6 hours).</p>';
  return `<link rel="stylesheet" href="/cot.css"><section class="cot cot2 card" id="cot"><div class="c2-top"><div><h2 class="c2-t">COT report${tip}</h2>
    <p class="cot-sub">What the big money did this week in the markets you trade.</p></div><span class="c2-when">${when}</span></div>
    ${body}</section>`;
}

module.exports = { DRIVERS, drivers, MARKETS, marketsOf, init, refresh, schedule, store, market, read, forTrader, html };
