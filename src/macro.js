// Rates for the Desk: 2-year yield, 10-year real yield, 10-year breakeven and the Fed outlook.
// Free public data: US Treasury daily yield curves (nominal + real, home.treasury.gov) and the New York Fed's
// effective fed funds rate (markets.newyorkfed.org). Refreshed for everyone every 6 hours into macro_days.
// The Fed outlook reads the 2-year yield against the fed funds rate (the market's own bet on the next moves):
// CME's FedWatch numbers are licensed data, so they are not copied here.
const { esc } = require('./views');

function init(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS macro_days (
    d TEXT PRIMARY KEY,               -- YYYY-MM-DD
    y2 REAL, y10 REAL, r10 REAL,      -- 2-year and 10-year Treasury yield, 10-year real (TIPS) yield, percent
    effr REAL)`);                     // effective fed funds rate, percent
}

const TRES = (type, yr) => `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${yr}/all?type=${type}&field_tdr_date_value=${yr}&page&_format=csv`;
const EFFR = 'https://markets.newyorkfed.org/api/rates/unsecured/effr/last/120.json';

// "Date","1 Mo",...,"2 Yr",...,"10 Yr" (real curve: "Date","5 YR","7 YR","10 YR",...); dates MM/DD/YYYY
function parseCsv(text, cols) {
  const lines = String(text || '').trim().split(/\r?\n/);
  if (lines.length < 2) return {};
  const head = lines[0].split(',').map((h) => h.replace(/"/g, '').trim().toUpperCase());
  const idx = Object.fromEntries(Object.entries(cols).map(([k, name]) => [k, head.indexOf(name)]));
  const out = {};
  lines.slice(1).forEach((l) => {
    const c = l.split(',').map((x) => x.replace(/"/g, '').trim());
    const m = c[0].match(/^(\d{2})\/(\d{2})\/(\d{4})$/); if (!m) return;
    const d = `${m[3]}-${m[1]}-${m[2]}`;
    out[d] = {};
    Object.entries(idx).forEach(([k, i]) => { const v = i >= 0 ? Number(c[i]) : NaN; if (Number.isFinite(v) && c[i] !== '') out[d][k] = v; });
  });
  return out;
}

function store(db, days) {
  const up = db.prepare(`INSERT INTO macro_days (d, y2, y10, r10, effr) VALUES (@d, @y2, @y10, @r10, @effr)
    ON CONFLICT(d) DO UPDATE SET y2 = COALESCE(excluded.y2, y2), y10 = COALESCE(excluded.y10, y10), r10 = COALESCE(excluded.r10, r10), effr = COALESCE(excluded.effr, effr)`);
  db.transaction(() => Object.entries(days).forEach(([d, v]) => up.run({ d, y2: v.y2 ?? null, y10: v.y10 ?? null, r10: v.r10 ?? null, effr: v.effr ?? null })))();
  db.prepare("DELETE FROM macro_days WHERE d < date('now', '-800 days')").run();
}

async function refresh(db, { fetchFn = globalThis.fetch } = {}) {
  const get = async (url, json) => {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 20000);
    try { const r = await fetchFn(url, { signal: ctl.signal }); if (!r.ok) throw new Error(url.split('/')[2] + ' HTTP ' + r.status); return json ? r.json() : r.text(); } finally { clearTimeout(tm); }
  };
  const now = new Date(), yrs = [now.getUTCFullYear()]; if (now.getUTCMonth() < 3) yrs.unshift(yrs[0] - 1);
  const days = {};
  const add = (o) => Object.entries(o).forEach(([d, v]) => { days[d] = { ...(days[d] || {}), ...v }; });
  for (const y of yrs) {
    add(parseCsv(await get(TRES('daily_treasury_yield_curve', y)), { y2: '2 YR', y10: '10 YR' }));
    add(parseCsv(await get(TRES('daily_treasury_real_yield_curve', y)), { r10: '10 YR' }));
  }
  try {
    const j = await get(EFFR, true);
    (j.refRates || []).forEach((r) => { const v = Number(r.percentRate); if (/^\d{4}-\d{2}-\d{2}$/.test(r.effectiveDate) && Number.isFinite(v)) add({ [r.effectiveDate]: { effr: v } }); });
  } catch (e) { console.error('EFFR refresh failed:', e.message); }
  store(db, days);
  return Object.keys(days).length;
}
function schedule(db) {
  if (process.env.COT_OFF === '1' || process.env.NODE_ENV === 'test') return;
  const run = () => refresh(db).catch((e) => console.error('Rates refresh failed:', e.message));
  setTimeout(run, 20000).unref();
  setInterval(run, 6 * 3600e3).unref();
}

// ---------- reading it ----------
function snapshot(db) {
  const rows = db.prepare('SELECT * FROM macro_days WHERE y2 IS NOT NULL ORDER BY d DESC LIMIT 260').all();
  if (rows.length < 6) return null;
  const effrRow = db.prepare('SELECT effr, d FROM macro_days WHERE effr IS NOT NULL ORDER BY d DESC LIMIT 1').get();
  const now = rows[0], wk = rows[Math.min(5, rows.length - 1)];
  const series = (k) => rows.slice(0, 130).map((r) => r[k]).filter((v) => v !== null && v !== undefined).reverse();
  const be = (r) => (r.y10 !== null && r.r10 !== null ? +(r.y10 - r.r10).toFixed(2) : null);
  const tile = (k, v, v1, hist) => ({ k, v, ch: v !== null && v1 !== null ? +(v - v1).toFixed(2) : null, hist });
  const T = {
    date: now.d,
    y2: tile('y2', now.y2, wk.y2, series('y2')),
    r10: tile('r10', now.r10, wk.r10, series('r10')),
    be: tile('be', be(now), be(wk), rows.slice(0, 130).map(be).filter((v) => v !== null).reverse()),
    effr: effrRow ? effrRow.effr : null,
  };
  // Fed outlook: the 2-year yield is where the market expects the fed funds rate to average over two years
  if (T.effr !== null && now.y2 !== null) {
    const gap = +(now.y2 - T.effr).toFixed(2), moves = Math.round(Math.abs(gap) / 0.25);
    T.fed = { gap, moves, lean: gap <= -0.15 ? 'cuts' : gap >= 0.15 ? 'hikes' : 'hold',
      head: gap <= -0.15 ? `Market expects about ${moves || 1} rate cut${moves > 1 ? 's' : ''}` : gap >= 0.15 ? `Market expects about ${moves || 1} rate hike${moves > 1 ? 's' : ''}` : 'Market expects the Fed to hold',
      was: wk.y2 !== null ? +(wk.y2 - T.effr).toFixed(2) : null };
  }
  return T;
}

// ---------- HTML ----------
const pct = (v) => (v === null || v === undefined ? '–' : `${v.toFixed(2)}%`);
const bp = (v) => (v === null ? '' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.round(Math.abs(v) * 100)} bp`);
function spark(h, cls) {
  if (h.length < 2) return '';
  const W = 200, H = 36, lo = Math.min(...h), hi = Math.max(...h), y = (v) => +(H - 3 - ((v - lo) / (hi - lo || 1)) * (H - 6)).toFixed(1);
  return `<svg class="cot-sp" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polyline class="${cls}" points="${h.map((v, i) => `${+((i / (h.length - 1)) * W).toFixed(1)},${y(v)}`).join(' ')}"/></svg>`;
}
// for gold: real yield up = bad, breakeven up = good, 2Y up = dollar stronger = bad
function tileHtml(t, name, what, goldWhenUp) {
  const dir = t.ch === null || Math.abs(t.ch) < 0.03 ? 0 : Math.sign(t.ch);
  const g = dir * goldWhenUp;
  return `<div class="mc-t"><div class="mc-n"><b>${name}</b><span>${what}</span></div>
    <div class="mc-v"><b>${pct(t.v)}</b><span>${dir ? bp(t.ch) : 'flat'} <small>vs last week</small></span></div>
    ${spark(t.hist, 'mc-l')}
    <p class="mc-g ${g > 0 ? 'pos' : g < 0 ? 'neg' : ''}">${g > 0 ? 'Good for gold' : g < 0 ? 'Weighs on gold' : 'No push on gold'}</p></div>`;
}
function html(T) {
  if (!T) return '';
  const F = T.fed;
  const fedTile = F ? `<div class="mc-t mc-fed"><div class="mc-n"><b>Fed outlook</b><span>what the market is betting the Fed does next</span></div>
    <div class="mc-v"><b class="mc-fh">${esc(F.head)}</b></div>
    <div class="mc-odds" aria-label="Fed funds ${pct(T.effr)}, 2-year ${pct(T.y2.v)}">
      <span>Fed rate now <b>${pct(T.effr)}</b></span><i class="${F.lean}"></i><span>2-year yield <b>${pct(T.y2.v)}</b></span></div>
    <p class="mc-g">${F.lean === 'cuts' ? 'Cuts ahead usually help gold and Nasdaq and weaken the dollar.' : F.lean === 'hikes' ? 'Hikes ahead usually help the dollar and weigh on gold and Nasdaq.' : 'No big move priced: data and Fed speeches move markets more.'}
      ${F.was !== null && Math.abs(F.gap - F.was) >= 0.05 ? ` Since last week the market priced ${F.gap < F.was ? 'more cuts' : 'fewer cuts'}.` : ''}</p></div>` : '';
  return `<link rel="stylesheet" href="/cot.css"><section class="cot mc cot2" id="rates"><h2 class="c2-t">Rates and the Fed<span class="pz-info" tabindex="0" role="button" aria-label="How to read rates"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r=".6"/></svg><span class="pz-tip c2-tip" role="tooltip"><b>How to read rates</b>
      <span><em>Fed outlook</em>: the 2-year yield is where traders expect the Fed rate to be on average. Below today's rate = cuts expected, above = hikes.</span>
      <span><em>2-year yield</em> up = stronger dollar, usually harder for gold and Nasdaq.</span>
      <span><em>10-year real yield</em> is gold's biggest enemy: gold pays no interest, so when real yields rise gold usually falls.</span>
      <span><em>10-year breakeven</em> = inflation the market expects. Rising inflation fears usually help gold.</span>
      <span>A backdrop for bias, not an entry signal.</span></span></span></h2>
    <p class="cot-sub">The numbers that move gold, Nasdaq and the dollar, updated every day. Close of ${new Date(T.date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}.</p>
    <div class="mc-grid">${fedTile}
      ${tileHtml(T.y2, '2-year yield', 'follows Fed rate bets', -1)}
      ${tileHtml(T.r10, '10-year real yield', 'yield after inflation', -1)}
      ${tileHtml(T.be, '10-year breakeven', 'inflation the market expects', 1)}</div>
</section>`;
}

module.exports = { init, refresh, schedule, store, parseCsv, snapshot, html };
