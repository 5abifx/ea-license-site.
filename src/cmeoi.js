// "Where big money stepped in": CME futures daily volume and open interest on the Desk (owner idea, 2026-12-11).
// Days when volume AND open interest both rose = new money opened positions; the owner reads a low made on such a day
// as a likely low of the week. Students and admins only (owner's choice: CME's free site data, not for every member).
// Source: CME's own settlements page data (cmegroup.com, the JSON its "Settlements" tab loads): per trade date the
// open/high/low/settle of each contract month plus the day's total volume and open interest. Refreshed every 2 hours
// into cme_days; CME posts final numbers about 7 AM Chicago the next morning, so the newest day may update once.
// If CME ever blocks the server, an admin can paste days by hand on the Desk (POST /journal/desk/cme-paste).
// 2026-12-12: CME DOES block the Render server (HTTP 403, every market). So the owner sends the data from their own
// browser: a bookmark ("Send CME data") run on cmegroup.com reads the same CME data calls there and posts a compact
// copy to /api/cme-push with the owner's private key. Older candles come from Yahoo / Stooq daily futures charts.
const { esc } = require('./views');

// CME product ids (the number in cmegroup.com's own data calls) and the broker symbols that map to each
const PRODUCTS = {
  GC: { id: 437, name: 'Gold', full: 'Gold futures', re: /XAU|GOLD|^GC/ },
  SI: { id: 458, name: 'Silver', full: 'Silver futures', re: /XAG|SILVER|^SI/ },
  NQ: { id: 146, name: 'Nasdaq', full: 'E-mini Nasdaq-100', re: /NAS|NDX|USTEC|US100|^NQ|^MNQ/ },
  ES: { id: 133, name: 'S&P 500', full: 'E-mini S&P 500', re: /SPX|US500|SP500|^ES|^MES/ },
  CL: { id: 425, name: 'Crude oil', full: 'WTI crude oil', re: /WTI|USOIL|CRUDE|XTI|^CL|^MCL/ },
  BTC: { id: 8478, name: 'Bitcoin', full: 'Bitcoin futures', re: /BTC|BITCOIN|^MBT/ },
};
const KEYS = () => {
  const want = String(process.env.CME_OI_PRODUCTS || '').toUpperCase().split(/[\s,]+/).filter((k) => PRODUCTS[k]);
  return want.length ? want : Object.keys(PRODUCTS);
};

function init(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS cme_days (
    prod TEXT NOT NULL, d TEXT NOT NULL,     -- GC, YYYY-MM-DD trade date
    o REAL, h REAL, l REAL, c REAL,          -- most active month: open, high, low, settle
    vol INTEGER, oi INTEGER,                  -- all months: total volume, open interest at close
    final INTEGER NOT NULL DEFAULT 0,         -- 1 once CME marks the day final
    src TEXT NOT NULL DEFAULT 'cme',
    PRIMARY KEY (prod, d))`);
  db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)'); // owner push key lives here
}

// ---------- reading CME's JSON ----------
const num = (v) => { const x = Number(String(v ?? '').replace(/[,\s']/g, '').replace(/[AB]$/, '')); return String(v ?? '').trim() && Number.isFinite(x) ? x : null; };
// one settlements answer -> { o, h, l, c, vol, oi, final } or null
function parseSettlements(j) {
  const rows = Array.isArray(j && j.settlements) ? j.settlements : [];
  if (!rows.length) return null;
  const tot = rows.find((r) => /total/i.test(String(r.month || '')));
  const months = rows.filter((r) => r !== tot && num(r.volume) !== null);
  const vol = tot ? num(tot.volume) : months.reduce((s, r) => s + (num(r.volume) || 0), 0);
  const oi = tot ? num(tot.openInterest) : months.reduce((s, r) => s + (num(r.openInterest) || 0), 0);
  const act = months.filter((r) => num(r.high) !== null && num(r.low) !== null).sort((a, b) => (num(b.volume) || 0) - (num(a.volume) || 0))[0];
  if (!vol || !oi) return null;
  return { o: act ? num(act.open) ?? num(act.settle) : null, h: act ? num(act.high) : null, l: act ? num(act.low) : null,
    c: act ? num(act.settle) ?? num(act.last) : null, vol: Math.round(vol), oi: Math.round(oi), final: /final/i.test(String(j.settlementType || j.updateTime || '')) || !/prelim/i.test(String(j.settlementType || '')) ? 1 : 0 };
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const mdY = (d) => `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}`;
const SETTLE = (id, d) => `https://www.cmegroup.com/CmeWS/mvc/Settlements/Futures/Settlements/${id}/FUT?strategy=DEFAULT&tradeDate=${encodeURIComponent(mdY(d))}&pageSize=500&isProtected&_t=${Date.now()}`;

// weekdays back from today (UTC), newest first
function weekdays(n, from = new Date()) {
  const out = []; const t = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  while (out.length < n) { t.setUTCDate(t.getUTCDate() - 1); const w = t.getUTCDay(); if (w && w < 6) out.push(t.toISOString().slice(0, 10)); }
  return out;
}

function store(db, prod, d, v, src = 'cme') {
  db.prepare(`INSERT INTO cme_days (prod, d, o, h, l, c, vol, oi, final, src) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(prod, d) DO UPDATE SET o = COALESCE(excluded.o, o), h = COALESCE(excluded.h, h), l = COALESCE(excluded.l, l), c = COALESCE(excluded.c, c),
      vol = excluded.vol, oi = excluded.oi, final = MAX(final, excluded.final), src = excluded.src`)
    .run(prod, d, v.o ?? null, v.h ?? null, v.l ?? null, v.c ?? null, v.vol, v.oi, v.final ? 1 : 0, src);
}

// volume / open interest only (keeps any candle already stored)
function storeVO(db, prod, d, vol, oi) {
  db.prepare(`INSERT INTO cme_days (prod, d, vol, oi, final, src) VALUES (?, ?, ?, ?, 1, 'cme')
    ON CONFLICT(prod, d) DO UPDATE SET vol = excluded.vol, oi = excluded.oi, final = 1, src = 'cme'`).run(prod, d, vol, oi);
}
// candle only, on a day that already has volume / open interest
function storeOHLC(db, prod, d, o, h, l, c) {
  db.prepare('UPDATE cme_days SET o = ?, h = ?, l = ?, c = ? WHERE prod = ? AND d = ?').run(o, h, l, c, prod, d);
}

let busy = false, lastErr = '', lastOk = '', blocked = false;
const YAHOO = { GC: 'GC=F', SI: 'SI=F', NQ: 'NQ=F', ES: 'ES=F', CL: 'CL=F', BTC: 'BTC=F' };
// Checked in a real browser on 2026-12-12: the Volume page's own call /CmeWS/mvc/Volume/LastTotals/{id} gives the last
// 30 trade days of futures volume + open interest (futureVolume, futureOi). The Settlements page only keeps the last
// 5 trade dates, and its "Total" open interest is the day BEFORE, so it is used for candles only. Older candles come
// from Yahoo's daily futures chart (GC=F...).
async function refresh(db, { fetchFn = globalThis.fetch, gap = 1500, keys = KEYS(), cme = !blocked } = {}) {
  if (busy) return 0; busy = true;
  let got = 0;
  const get = async (url, ref, json = true) => {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetchFn(url, { signal: ctl.signal, headers: { 'user-agent': UA, accept: 'application/json, text/plain, */*', 'accept-language': 'en-US,en;q=0.9', ...(ref ? { referer: ref } : {}) } });
      if (!r.ok) throw new Error(url.split('/')[2] + ' HTTP ' + r.status);
      const txt = await r.text();
      if (!json) return txt;
      try { return JSON.parse(txt); } catch (e) { throw new Error(url.split('/')[2] + ' sent a page, not data: ' + txt.replace(/\s+/g, ' ').slice(0, 100)); }
    } finally { clearTimeout(tm); if (gap) await new Promise((res) => setTimeout(res, gap)); }
  };
  try {
    for (const k of keys) {
      const id = PRODUCTS[k].id, ref = 'https://www.cmegroup.com/markets/metals/precious/gold.volume.html';
      if (!cme) { got += await olderCandles(db, k, get); continue; }
      // 1) volume + open interest, last 30 trade days
      try {
        const j = await get(`https://www.cmegroup.com/CmeWS/mvc/Volume/LastTotals/${id}`, ref);
        const rows = (j && Array.isArray(j.vdate) ? j.vdate : []).map((x) => ({ d: String(x.formattedDate || ''), vol: num(x.futureVolume), oi: num(x.futureOi) }))
          .filter((x) => /^\d{8}$/.test(x.d) && x.vol && x.oi);
        db.transaction(() => rows.forEach((x) => storeVO(db, k, `${x.d.slice(0, 4)}-${x.d.slice(4, 6)}-${x.d.slice(6, 8)}`, Math.round(x.vol), Math.round(x.oi))))();
        if (rows.length) { got += rows.length; lastOk = new Date().toISOString(); } else lastErr = `${k}: CME volume list was empty`;
      } catch (e) {
        lastErr = `${k} volume: ${e.message}`; console.error('CME volume/OI:', lastErr);
        if (/HTTP 403/.test(e.message)) { blocked = true; cme = false; } // CME blocks this server: stop asking, the owner's bookmark sends it
        got += await olderCandles(db, k, get); continue;
      }
      // 2) candles for the last 5 trade dates from CME's settlements
      const noC = new Set(db.prepare('SELECT d FROM cme_days WHERE prod = ? AND c IS NULL').all(k).map((r) => r.d));
      try {
        const td = await get(`https://www.cmegroup.com/CmeWS/mvc/Settlements/Futures/TradeDate/${id}`, ref);
        for (const [mdy] of (Array.isArray(td) ? td : [])) {
          const m = String(mdy).match(/^(\d{2})\/(\d{2})\/(\d{4})$/); if (!m) continue;
          const d = `${m[3]}-${m[1]}-${m[2]}`; if (!noC.has(d)) continue;
          const v = parseSettlements(await get(SETTLE(id, d), ref));
          if (v && v.h !== null) { storeOHLC(db, k, d, v.o, v.h, v.l, v.c); noC.delete(d); }
        }
      } catch (e) { lastErr = `${k} candles: ${e.message}`; }
      await olderCandles(db, k, get);
    }
    db.prepare("DELETE FROM cme_days WHERE d < date('now', '-400 days')").run();
  } finally { busy = false; }
  return got;
}
// candles still missing on days that have volume / open interest: Yahoo daily futures chart, then Stooq
const STOOQ = { GC: 'gc.f', SI: 'si.f', NQ: 'nq.f', ES: 'es.f', CL: 'cl.f' };
async function olderCandles(db, k, get) {
  const noC = new Set(db.prepare('SELECT d FROM cme_days WHERE prod = ? AND c IS NULL').all(k).map((r) => r.d));
  if (!noC.size) return 0;
  let n = 0;
  const put = (d, o, h, l, c) => { if (noC.has(d) && h != null && l != null) { storeOHLC(db, k, d, o, h, l, c); noC.delete(d); n++; } };
  if (YAHOO[k]) {
    try {
      const y = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(YAHOO[k])}?interval=1d&range=3mo`);
      const R = y && y.chart && y.chart.result && y.chart.result[0], q = R && R.indicators && R.indicators.quote && R.indicators.quote[0];
      (R && R.timestamp || []).forEach((t, i) => put(new Date((t + (R.meta && R.meta.gmtoffset || 0)) * 1000).toISOString().slice(0, 10), q.open[i], q.high[i], q.low[i], q.close[i]));
    } catch (e) { lastErr = `${k} older candles (Yahoo): ${e.message}`; }
  }
  if (noC.size && STOOQ[k]) {
    try {
      const csv = await get(`https://stooq.com/q/d/l/?s=${STOOQ[k]}&i=d`, null, false);
      String(csv || '').split(/\r?\n/).forEach((line) => { const c = line.split(','); if (/^\d{4}-\d{2}-\d{2}$/.test(c[0])) put(c[0], num(c[1]), num(c[2]), num(c[3]), num(c[4])); });
    } catch (e) { lastErr = `${k} older candles (Stooq): ${e.message}`; }
  }
  return n;
}

// ---------- the owner's browser sends CME data (bookmark run on cmegroup.com) ----------
const crypto = require('crypto');
function pushKey(db) {
  const g = db.prepare("SELECT value FROM settings WHERE key = 'cme_push_key'").get();
  if (g) return g.value;
  const k = crypto.randomBytes(18).toString('base64url');
  db.prepare("INSERT INTO settings (key, value) VALUES ('cme_push_key', ?)").run(k);
  return k;
}
function keyOk(db, k) {
  const g = db.prepare("SELECT value FROM settings WHERE key = 'cme_push_key'").get();
  const a = Buffer.from(String(k || '')), b = Buffer.from(g ? g.value : '');
  return !!g && a.length === b.length && crypto.timingSafeEqual(a, b);
}
let lastPush = '';
// data = { GC: { v: [[YYYYMMDD, volume, oi], ...], c: { 'MM/DD/YYYY': [open, high, low, settle] } }, ... }
function takePush(db, data) {
  let n = 0;
  db.transaction(() => {
    Object.entries(data && typeof data === 'object' ? data : {}).forEach(([k, x]) => {
      if (!PRODUCTS[k] || !x) return;
      (Array.isArray(x.v) ? x.v : []).slice(0, 60).forEach((r) => {
        const d = String(r && r[0] || ''), vol = num(r[1]), oi = num(r[2]);
        if (/^\d{8}$/.test(d) && vol && oi) { storeVO(db, k, `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, Math.round(vol), Math.round(oi)); n++; }
      });
      Object.entries(x.c && typeof x.c === 'object' ? x.c : {}).slice(0, 10).forEach(([mdy, r]) => {
        const m = String(mdy).match(/^(\d{2})\/(\d{2})\/(\d{4})$/); if (!m || !Array.isArray(r)) return;
        const [o, h, l, c] = r.map(num); if (r.some((x) => /[AB]$/.test(String(x)))) return; // CME's A/B = ask/bid only, not a real high/low (seen: BTC low 40985A on a 47k day)
        if (h !== null && l !== null) storeOHLC(db, k, `${m[3]}-${m[1]}-${m[2]}`, o ?? c, h, l, c);
      });
    });
  })();
  if (n) { lastPush = lastOk = new Date().toISOString(); lastErr = ''; db.prepare("INSERT INTO settings (key, value) VALUES ('cme_push_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(lastPush); }
  return n;
}
// the bookmark itself: runs on cmegroup.com in the owner's own browser, reads CME's data calls there, then opens
// Owner > CME data (/admin/cme) with the data in the address #hash (never sent to any server); public/cmeoi.js saves it with the owner's own
// login. 2026-12-12: the first version posted a form across sites and the owner saw "blocked". Clipboard gets a copy too.
function bookmarklet(origin, key) {
  const ids = JSON.stringify(Object.fromEntries(Object.entries(PRODUCTS).map(([k, p]) => [k, p.id])));
  const js = `(async()=>{if(!/(^|\\.)cmegroup\\.com$/.test(location.hostname)){alert('Open cmegroup.com first, then click this bookmark.');return}
const P=${ids},o={},n=s=>Number(String(s||'').replace(/[^0-9.]/g,''))||0,g=u=>fetch(u,{credentials:'include'}).then(r=>r.ok?r.json():null).catch(()=>null);
document.title='Sending CME data...';
for(const k in P){const id=P[k],v=await g('/CmeWS/mvc/Volume/LastTotals/'+id),td=await g('/CmeWS/mvc/Settlements/Futures/TradeDate/'+id)||[],c={};
for(const t of td.slice(0,5)){const j=await g('/CmeWS/mvc/Settlements/Futures/Settlements/'+id+'/FUT?strategy=DEFAULT&tradeDate='+encodeURIComponent(t[0])+'&pageSize=500');
const a=(j&&j.settlements||[]).filter(r=>!/total/i.test(r.month)).sort((x,y)=>n(y.volume)-n(x.volume))[0];if(a)c[t[0]]=[a.open,a.high,a.low,a.settle]}
o[k]={v:(v&&v.vdate||[]).map(x=>[x.formattedDate,x.futureVolume,x.futureOi]),c}}
const d=JSON.stringify(o);try{await navigator.clipboard.writeText(d)}catch(e){}
location.href='${origin}/admin/cme#cmedata='+encodeURIComponent(d)})()`;
  return 'javascript:' + encodeURIComponent(js.replace(/\n/g, ''));
}

function schedule(db) {
  if (process.env.CME_OI_OFF === '1' || process.env.NODE_ENV === 'test') return;
  const run = () => refresh(db).catch((e) => console.error('CME volume/OI refresh failed:', e.message));
  setTimeout(run, 45000).unref();
  setInterval(run, 2 * 3600e3).unref();
}

// admin fallback: lines "2026-12-08 113094 352525" (optionally o h l c after), tabs/commas fine
function paste(db, prod, text) {
  if (/^\s*\{/.test(String(text || ''))) { try { return takePush(db, JSON.parse(text)); } catch (e) { return 0; } }
  if (!PRODUCTS[prod]) return 0;
  let n = 0;
  String(text || '').split(/\r?\n/).forEach((line) => {
    const c = line.trim().split(/[\s,;]+/);
    let d = c[0] || '';
    const m = d.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (m) d = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    const [vol, oi, o, h, l, cl] = c.slice(1).map(num);
    if (!vol || !oi) return;
    store(db, prod, d, { vol, oi, o, h, l, c: cl, final: 1 }, 'paste'); n++;
  });
  return n;
}

// ---------- reading it ----------
// what price + open interest say about one day (the four boxes of "How to read it", per candle)
function readDay(pu, ou) {
  return pu && ou ? { k: 'Price up, open interest up', t: 'New buyers coming in', s: 'Strong move, trust it more.', tone: 'pos' }
    : !pu && ou ? { k: 'Price down, open interest up', t: 'New sellers coming in', s: 'Strong selling. Watch for a low that holds.', tone: 'neg' }
      : pu ? { k: 'Price up, open interest down', t: 'Sellers closing out', s: 'Short covering. Can fade fast.', tone: 'pos' }
        : { k: 'Price down, open interest down', t: 'Buyers giving up', s: 'Long exit. Often ends a drop.', tone: 'neg' };
}
function series(db, prod, n = 60) {
  const rows = db.prepare('SELECT d, o, h, l, c, vol, oi, final FROM cme_days WHERE prod = ? ORDER BY d DESC LIMIT ?').all(prod, n + 1).reverse();
  return rows.map((r, i) => {
    const p = rows[i - 1];
    const dv = p ? r.vol - p.vol : 0, doi = p ? r.oi - p.oi : 0;
    const pc = p && p.c !== null ? p.c : r.o;
    const pu = r.c !== null && pc !== null ? r.c >= pc : doi >= 0;
    return { ...r, dv, doi, both: !!p && dv > 0 && doi > 0, pu, chg: r.c !== null && pc !== null ? +(r.c - pc).toFixed(2) : null };
  }).slice(rows.length > n ? 1 : 0);
}
function snapshot(db, prod) {
  const D = series(db, prod, 60);
  if (D.length < 3) return null;
  const last = D[D.length - 1], avg20 = D.slice(-20).reduce((s, x) => s + x.vol, 0) / Math.min(20, D.length);
  // every "both up" day and whether its low held for the next 5 trading days
  const both = D.map((x, i) => {
    if (!x.both) return null;
    const after = D.slice(i + 1, i + 6);
    const held = x.l === null ? null : after.every((y) => y.l === null || y.l >= x.l);
    return { d: x.d, vol: x.vol, doi: x.doi, l: x.l, held, n: after.length };
  }).filter(Boolean);
  const done = both.filter((b) => b.n >= 5 && b.held !== null);
  const lb = both[both.length - 1];
  return { prod, name: PRODUCTS[prod].name, full: PRODUCTS[prod].full, last, avg20, read: readDay(last.pu, last.doi >= 0), both: both.reverse(),
    hit: done.filter((b) => b.held).length, tested: done.length, lastBoth: lb || null,
    chart: D.slice(-30).map((x) => [x.d, x.o, x.h, x.l, x.c, x.vol, x.oi, x.dv, x.doi, x.both ? 1 : 0, x.pu ? 1 : 0]) };
}
// markets for this trader: the ones they trade first, gold always in
function marketsFor(db, symbols) {
  const have = new Set(db.prepare('SELECT DISTINCT prod FROM cme_days').all().map((r) => r.prod));
  const out = [];
  [...(symbols || []), 'XAUUSD'].forEach((s) => {
    const k = Object.keys(PRODUCTS).find((key) => PRODUCTS[key].re.test(String(s).toUpperCase().replace(/[^A-Z0-9]/g, '')));
    if (k && !out.includes(k)) out.push(k);
  });
  Object.keys(PRODUCTS).forEach((k) => { if (!out.includes(k)) out.push(k); });
  return out.filter((k) => have.has(k));
}

// ---------- HTML ----------
const f = (n) => (n === null || n === undefined ? '–' : Math.round(n).toLocaleString('en-US'));
const sg = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${f(Math.abs(n))}`;
const day = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
const INFO = (label, body) => `<span class="pz-info" tabindex="0" role="button" aria-label="${esc(label)}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="7.8" r=".6"/></svg><span class="pz-tip c2-tip" role="tooltip">${body}</span></span>`;

function panel(S) {
  const L = S.last, vs = Math.round((L.vol / S.avg20 - 1) * 100), lb = S.lastBoth;
  const lbHeld = lb && lb.held !== false;
  return `<div class="bm-p" data-prod="${esc(S.prod)}">
  <div class="bm-tiles">
    <div class="bm-t"><div class="k">Volume, ${day(L.d)}</div><div class="v">${f(L.vol)}</div><div class="s"><span class="${vs >= 0 ? 'pos' : 'neg'}">${vs >= 0 ? '+' : '−'}${Math.abs(vs)}%</span> vs 20-day average</div></div>
    <div class="bm-t"><div class="k">Open interest</div><div class="v">${f(L.oi)}</div><div class="s"><span class="${L.doi >= 0 ? 'pos' : 'neg'}">${sg(L.doi)}</span> contracts vs day before</div></div>
    <div class="bm-t"><div class="k">Last "both up" day</div><div class="v">${lb ? day(lb.d) : 'None yet'}</div><div class="s">${lb && lb.l !== null ? `Low ${f(lb.l)} ${lbHeld ? 'still holding' : 'was broken'}` : 'Shows once volume and OI rise together'}</div></div>
    <div class="bm-t bm-read"><div class="k">${day(L.d)} in one line</div><div class="v">${esc(S.read.t)}</div><div class="s">${esc(S.read.k)}</div></div>
  </div>
  <div class="bm-card bm-chart"><div class="bm-ch-h"><h3>${esc(S.full)}, last ${S.chart.length} trading days ${INFO('What the colours mean', `<b>What you see</b>
      <span><i class="bm-sw" style="background:#4a4a52"></i>Grey bars: volume, how many contracts traded.</span>
      <span><i class="bm-sw" style="background:#ff5a1f;box-shadow:0 0 8px #ff5a1f"></i>Glowing candle (in its own colour) and orange bar: volume and open interest both rose that day.</span>
      <span><i class="bm-sw" style="background:#26c6a0;height:3px"></i>Teal line: open interest, how many positions are still open.</span>
      <span>Hover or tap any candle to see what that day means.</span>`)}</h3>${L.c !== null ? `<span class="bm-last">Settle ${f(L.c)}</span>` : ''}</div>
    <svg class="bm-svg" height="300" role="img" aria-label="${esc(S.full)} daily candles with volume and open interest"></svg><div class="bm-tip" hidden></div>
    <script type="application/json" class="bm-data">${JSON.stringify(S.chart).replace(/</g, '\\u003c')}</script></div>
  <div class="bm-row2">
    <div class="bm-card"><h3>Days both rose ${INFO('About this list', `<b>Days both rose</b>
      <span>Every day volume and open interest both went up, newest first.</span>
      <span><em>Low held</em> = price did not trade below that day's low for the next 5 trading days.</span>
      <span>Price up + OI up = new buyers. Price down + OI up = new sellers. Price up + OI down = shorts covering. Price down + OI down = longs exiting.</span>`)}</h3>
      ${S.tested ? `<div class="bm-big"><b>${S.hit} of ${S.tested}</b><span>lows held for the next 5 days</span></div>` : ''}
      ${S.both.length ? `<div class="bm-tw"><table class="bm-tb"><thead><tr><th>Day</th><th class="n hm">Volume</th><th class="n">OI change</th><th class="n">Low</th><th>After</th></tr></thead><tbody>
        ${S.both.slice(0, 12).map((b) => `<tr><td>${day(b.d)}</td><td class="n hm">${f(b.vol)}</td><td class="n pos">${sg(b.doi)}</td><td class="n">${f(b.l)}</td><td><span class="bm-pill ${b.held === null || b.n < 5 ? '' : b.held ? 'ok' : 'no'}">${b.held === false ? 'Broken' : b.n === 0 ? 'New' : b.n < 5 ? `Holding, ${b.n} day${b.n === 1 ? '' : 's'}` : 'Low held'}</span></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted small">No day with both rising in this window yet.</p>'}
    </div>
  </div></div>`;
}
function html(snaps, { admin = false, bm = '' } = {}) {
  const list = (snaps || []).filter(Boolean);
  const head = `<link rel="stylesheet" href="/cmeoi.css"><section class="cot bm" id="bigmoney"><h2 class="c2-t">Where big money stepped in${INFO('About this panel', `<b>Volume and open interest</b>
      <span>Each day after the close, CME publishes how many futures traded (<em>volume</em>) and how many positions are still open (<em>open interest</em>).</span>
      <span>When <em>both rise together</em>, new money committed that day, so that day's low or high often holds as the low or high of the week.</span>
      <span>Final numbers arrive the next morning, about 7 AM Chicago. Students only.</span>`)}<span class="bm-tag">Students</span></h2>`;
  if (!list.length) {
    return `${head}<p class="cot-wait">CME volume and open interest load in the background. Check back in a few minutes.</p></section>`;
  }
  return `${head}
    ${list.length > 1 ? `<div class="bm-chips" role="tablist">${list.map((S, i) => `<button type="button" role="tab" data-prod="${esc(S.prod)}" aria-selected="${i ? 'false' : 'true'}"${i ? '' : ' class="on"'}>${esc(S.name)}</button>`).join('')}</div>` : ''}
    ${list.map((S, i) => (i ? panel(S).replace('<div class="bm-p"', '<div class="bm-p" hidden') : panel(S))).join('')}
  </section><script src="/cmeoi.js"></script>`;
}
// Owner > CME data page (/admin/cme): what is stored per market + the Send CME data bookmark + paste box.
// Kept off the Desk (owner records product videos there).
function ownerPage(db, bm) {
  const rows = db.prepare('SELECT prod, COUNT(*) n, MAX(d) last, SUM(c IS NOT NULL) wc FROM cme_days GROUP BY prod').all();
  const by = Object.fromEntries(rows.map((r) => [r.prod, r]));
  return `<h1>CME data</h1>
    <section class="card"><h2>Where big money stepped in</h2>
      <p class="muted">CME volume and open interest for the students' Desk panel. CME blocks the website's server, so your browser sends it: click the bookmark on cmegroup.com once a day.</p>
      <table class="bm-own"><thead><tr><th>Market</th><th>Days</th><th>With candles</th><th>Newest day</th></tr></thead><tbody>
      ${Object.entries(PRODUCTS).map(([k, p]) => { const r = by[k]; return `<tr><td>${esc(p.name)}</td><td>${r ? r.n : 0}</td><td>${r ? r.wc : 0}</td><td>${r ? esc(day(r.last)) : '–'}</td></tr>`; }).join('')}
      </tbody></table>
      ${pasteForm(true, bm, false)}
    </section><link rel="stylesheet" href="/cmeoi.css"><script src="/cmeoi.js"></script>`;
}
function pasteForm(open = false, bm = '', wrap = true) {
  const t = (x) => (x ? esc(x.slice(0, 16).replace('T', ' ')) + ' UTC' : 'never');
  const st = `<p class="small muted">Last data: ${t(lastOk)}${lastPush ? ` · last sent from your browser: ${t(lastPush)}` : ''}${lastErr ? ` · last error: <b>${esc(lastErr)}</b>` : ''}${busy ? ' · loading now' : ''}</p>`;
  const send = bm ? `<div class="bm-send"><a class="btn small" href="${esc(bm)}" onclick="event.preventDefault();alert('Drag this button to your bookmarks bar. Then open cmegroup.com and click the bookmark once a day.')">Send CME data</a>
    <span class="pz-info" tabindex="0" aria-label="How it works">ⓘ<span class="pz-tip c2-tip">CME blocks the website's server, but not your browser. Drag the button to your bookmarks bar. Once a day (after about 8 AM Chicago, when CME posts the final numbers) open any cmegroup.com page and click the bookmark. It reads gold, silver, Nasdaq, S&amp;P, oil and Bitcoin volume and open interest there, then opens this page and saves them. You need to be signed in here.</span></span></div>` : '';
  return `${wrap ? `<details class="cot-help bm-paste"${open ? ' open' : ''}><summary>Owner: send CME data</summary>` : '<div class="bm-paste">'}${st}${send}
    <form method="post" action="/journal/desk/cme-fetch" class="inline"><button class="small secondary">Try loading from CME on the server</button></form>
    <form method="post" action="/journal/desk/cme-paste"><p class="small muted">Or paste: what the bookmark copied, or one day per line (date, total volume, open interest, then open high low settle if you have them). Example: <code>2026-12-08 113094 352525</code></p>
    <select name="prod">${Object.entries(PRODUCTS).map(([k, p]) => `<option value="${k}">${esc(p.name)}</option>`).join('')}</select>
    <textarea name="rows" rows="4" placeholder="2026-12-08 113094 352525"></textarea><button class="small">Save days</button></form>${wrap ? '</details>' : '</div>'}`;
}
// small version for the side card widget (public/side.js)
function widget(S) {
  if (!S) return null;
  const L = S.last;
  return { prod: S.prod, name: S.name, read: S.read.t, tone: S.read.tone, vol: L.vol, oi: L.oi, doi: L.doi,
    vs: Math.round((L.vol / S.avg20 - 1) * 100), bars: S.chart.slice(-20).map((x) => [x[5], x[9]]),
    lastBoth: S.lastBoth ? { d: day(S.lastBoth.d), l: S.lastBoth.l, held: S.lastBoth.held !== false } : null };
}

module.exports = { PRODUCTS, init, refresh, ownerPage, pushKey, keyOk, takePush, bookmarklet, loadPushTime: (db) => { const g = db.prepare("SELECT value FROM settings WHERE key = 'cme_push_at'").get(); if (g && !lastPush) { lastPush = g.value; if (!lastOk) lastOk = g.value; } }, schedule, store, paste, parseSettlements, weekdays, series, snapshot, marketsFor, readDay, html, widget, status: () => ({ lastOk, lastErr }) };
