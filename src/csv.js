// Trades in and out as CSV files, and deleting your own account.
//   GET  /journal/export.csv   every trade of the signed-in member (Profile page button)
//   GET  /journal/import       page: pick a CSV from a broker, another journal or a spreadsheet
//   POST /journal/import       the file's text (read in the browser, sent as text/csv); columns matched by name
//   POST /account/delete       the member deletes their own account (type DELETE); journal, pictures and settings go with it
// Imported trades land on the "Manual" account like Log trade, with position ids from a hash of the row, so the same
// file imported twice adds nothing new.
const crypto = require('crypto');
const express = require('express');
const { esc } = require('./views');
const { rFromStop } = require('./rcalc');
const MANUAL = '0';   // same account as trades logged by hand (src/logtrade.js)

// one CSV line -> cells (quotes, doubled quotes, commas or semicolons or tabs inside quotes)
function parseCsv(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] || '';
  const sep = [',', ';', '\t'].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

// header names other platforms use for each field (lower case, spaces and symbols removed)
const NAMES = {
  symbol: ['symbol', 'instrument', 'ticker', 'market', 'pair', 'contract', 'item'],
  side: ['side', 'type', 'direction', 'action', 'buysell', 'longshort', 'marketpos', 'position'],
  lots: ['lots', 'lot', 'volume', 'size', 'qty', 'quantity', 'contracts', 'shares', 'units'],
  entry: ['entry', 'entryprice', 'openprice', 'priceopen', 'avgentry', 'buyprice', 'price'],
  exit: ['exit', 'exitprice', 'closeprice', 'priceclose', 'avgexit', 'sellprice'],
  sl: ['sl', 'stoploss', 'stop', 's/l'],
  tp: ['tp', 'takeprofit', 'target', 't/p'],
  open: ['opentime', 'entrytime', 'opendate', 'entrydate', 'timeopen', 'open', 'date', 'time', 'datetime'],
  close: ['closetime', 'exittime', 'closedate', 'exitdate', 'timeclose', 'close'],
  net: ['net', 'netpnl', 'netprofit', 'pnl', 'profit', 'p/l', 'pl', 'result', 'realizedpnl', 'grosspnl', 'gain'],
  commission: ['commission', 'commissions', 'fees', 'fee'],
  swap: ['swap', 'swaps', 'rollover'],
  notes: ['notes', 'note', 'comment', 'comments'],
  setup: ['setup', 'strategy', 'playbook', 'tags', 'tag'],
};
const key = (h) => String(h || '').toLowerCase().replace(/[^a-z/]/g, '');
const num = (v) => { const s = String(v ?? '').replace(/[$€£\s]/g, '').replace(/\((.*)\)/, '-$1'); const n = Number(s.includes(',') && !s.includes('.') ? s.replace(',', '.') : s.replace(/,/g, '')); return Number.isFinite(n) && s !== '' ? n : null; };
// dates like 2026.11.27 14:05, 2026-11-27T14:05:00, 11/27/2026 2:05 PM -> "2026-11-27 14:05:00"
function when(v) {
  const s = String(v || '').trim();
  let m = /^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  let y, mo, d, h = 0, mi = 0, se = 0;
  if (m) [, y, mo, d, h = 0, mi = 0, se = 0] = m;
  else if ((m = /^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?/i.exec(s))) {
    [, mo, d, y, h = 0, mi = 0, se = 0] = m;
    if (Number(mo) > 12) [mo, d] = [d, mo];   // 27/11/2026
    if (m[7]) h = (Number(h) % 12) + (/pm/i.test(m[7]) ? 12 : 0);
  } else return null;
  const p = (n) => String(n).padStart(2, '0');
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return null;
  return `${y}-${p(mo)}-${p(d)} ${p(h)}:${p(mi)}:${p(se || 0)}`;
}

function mapTrades(rows) {
  const head = rows[0].map(key);
  const col = {};
  for (const [f, names] of Object.entries(NAMES)) {
    // exact names first, then a header that starts with one of them (e.g. "Profit (USD)")
    let i = head.findIndex((h) => names.includes(h));
    if (i < 0) i = head.findIndex((h) => names.some((n) => n.length > 3 && h.startsWith(n)));
    if (i >= 0 && !Object.values(col).includes(i)) col[f] = i;
  }
  const out = [], skipped = [];
  rows.slice(1).forEach((row, n) => {
    const g = (f) => (col[f] === undefined ? '' : String(row[col[f]] ?? '').trim());
    const symbol = g('symbol').toUpperCase().replace(/[^A-Z0-9._#/!-]/g, '').slice(0, 20);
    const sideRaw = g('side').toLowerCase();
    const side = /sell|short|^s$/.test(sideRaw) ? 'SELL' : /buy|long|^b$/.test(sideRaw) ? 'BUY' : null;
    let net = num(g('net'));
    const commission = num(g('commission')) || 0, swap = num(g('swap')) || 0;
    const open = when(g('open')), close = when(g('close')) || open;
    if (!symbol || !side || net === null || !open) { skipped.push(n + 2); return; }
    const entry = num(g('entry')), exit = num(g('exit')), lots = num(g('lots'));
    let sl = num(g('sl')), tp = num(g('tp'));
    if (!(sl > 0)) sl = null; if (!(tp > 0)) tp = null;
    // R the same way the Journal EA counts it: net (after costs) / money lost at the stop (src/rcalc.js)
    const R0 = rFromStop({ side, entry, exit, lots, net, profit: net - commission - swap }, sl);
    const r = R0 ? R0.r : null, risk = R0 ? R0.riskMoney : null;
    const id = 'C' + crypto.createHash('sha1').update(row.join('|')).digest('hex').slice(0, 16);
    out.push({ id, symbol, side, lots, entry, exit, sl, tp, open, close: close < open ? open : close, profit: net - commission - swap, commission, swap, net, r, risk,
      notes: g('notes').replace(/[<>]/g, '').slice(0, 500), setup: g('setup').replace(/[<>]/g, '').slice(0, 60) });
  });
  return { out, skipped, found: Object.keys(col) };
}

const cell = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const EXPORT_COLS = ['account_number', 'symbol', 'side', 'lots', 'entry', 'exit', 'sl', 'tp', 'open_time', 'close_time', 'profit', 'commission', 'swap', 'net', 'r', 'risk_money', 'risk_pct', 'pips', 'currency', 'broker', 'setup', 'emotion', 'mistakes', 'grade', 'followed', 'notes'];

module.exports = function csv(app, { db, page, flash, requireUser, requireJournal, free }) {
  db.exec('CREATE TABLE IF NOT EXISTS used_trials (k TEXT PRIMARY KEY)');
  const tcols = new Set(db.prepare('PRAGMA table_info(journal_trades)').all().map((c) => c.name));

  app.get('/journal/export.csv', requireUser, (req, res) => {
    const cols = EXPORT_COLS.filter((c) => tcols.has(c));
    const rows = db.prepare(`SELECT ${cols.join(', ')} FROM journal_trades WHERE user_id = ? ORDER BY close_time`).all(req.user.id);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="5abifx-trades-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send('﻿' + [cols.join(','), ...rows.map((t) => cols.map((c) => cell(c === 'account_number' && t[c] === MANUAL ? 'Manual' : t[c])).join(','))].join('\r\n'));
  });

  app.get('/journal/import', requireUser, requireJournal, (req, res) => {
    page(req, res, 'Import trades', `
    <p><a href="/journal">← Journal</a></p>
    <section class="card narrow imp">
      <h1>Import trades from a CSV file</h1>
      <p class="muted">From your broker, another journal (TradeZella, TraderSync, Tradervue, Edgewonk) or a spreadsheet. Imported trades go on your <b>Manual</b> account. Importing the same file twice adds nothing new.</p>
      <label class="imp-drop"><input type="file" accept=".csv,text/csv,text/plain" data-imp-file><span data-imp-name>Pick a .csv file</span></label>
      <button type="button" data-imp-go disabled>Import</button>
      <p class="imp-msg" data-imp-msg role="status"></p>
      <details><summary>Which columns does it need?</summary>
        <p class="small">The first row must be the column names. Needed: <b>Symbol</b>, <b>Side</b> (Buy/Sell or Long/Short), <b>Profit</b> (or Net P&amp;L) and an <b>open time</b>. Used when there: Lots, Entry, Exit, Stop loss, Take profit, Close time, Commission, Swap, Notes, Setup. Most names other platforms use work, for example Instrument, Qty, Entry price, Realized PnL.</p>
        <p class="small">MT5: in the History tab, right-click → Report → Open XML, save it as CSV in Excel. NinjaTrader: Trade Performance → Trades → right-click → Export.</p>
      </details>
    </section>
    <style>.imp{display:grid;gap:14px}.imp-drop{display:block;border:1px dashed var(--line);border-radius:14px;padding:26px;text-align:center;cursor:pointer;font-weight:600}.imp-drop input{display:none}.imp-drop:hover{border-color:var(--accent)}.imp-msg:empty{display:none}</style>
    <script>(function(){var f=document.querySelector('[data-imp-file]'),go=document.querySelector('[data-imp-go]'),msg=document.querySelector('[data-imp-msg]'),nm=document.querySelector('[data-imp-name]');
      f.addEventListener('change',function(){nm.textContent=f.files[0]?f.files[0].name:'Pick a .csv file';go.disabled=!f.files[0];});
      go.addEventListener('click',function(){var file=f.files[0];if(!file)return;if(file.size>4e6){msg.textContent='That file is over 4 MB. Split it into smaller files.';return;}
        go.disabled=true;msg.textContent='Importing…';file.text().then(function(t){return fetch('/journal/import',{method:'POST',headers:{'Content-Type':'text/csv'},body:t,credentials:'same-origin'});})
        .then(function(r){return r.json();}).then(function(d){msg.innerHTML=d.html||'Done.';go.disabled=false;}).catch(function(){msg.textContent='Could not import. Try again.';go.disabled=false;});});})();</script>`);
  });

  app.post('/journal/import', requireUser, requireJournal, express.text({ type: ['text/csv', 'text/plain'], limit: '4mb' }), (req, res) => {
    const rows = parseCsv(req.body);
    if (rows.length < 2) return res.json({ html: 'The file has no trades in it.' });
    const { out, skipped, found } = mapTrades(rows.slice(0, 20001));
    if (!out.length) {
      return res.json({ html: `No trades could be read. Found columns: ${esc(found.join(', ') || 'none')}. It needs Symbol, Side, Profit and an open time.` });
    }
    const ins = db.prepare(`INSERT OR IGNORE INTO journal_trades (user_id, account_number, position_id, symbol, side, lots, entry, exit, sl, tp, digits, open_time, close_time,
        profit, commission, swap, net, r, risk_money, currency, broker, setup, notes${tcols.has('manual') ? ', manual' : ''})
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'USD', 'Imported', ?, ?${tcols.has('manual') ? ', 1' : ''})`);
    const digits = (t) => Math.min(5, Math.max(0, ...[t.entry, t.exit].map((v) => (String(v ?? '').split('.')[1] || '').length)));
    let added = 0;
    const room = free ? free.tradesLeft(req.user) : Infinity;
    if (room <= 0) return res.json({ html: `The Free plan holds ${free.FREE_TRADES} trades you add yourself, and it is full. <a href="/pricing?plan=journal">Upgrade</a> to import more, and get auto-sync too.` });
    db.transaction(() => {
      for (const t of out) if (added < room) added += ins.run(req.user.id, MANUAL, t.id, t.symbol, t.side, t.lots, t.entry, t.exit, t.sl, t.tp, digits(t), t.open, t.close,
        t.profit, t.commission, t.swap, t.net, t.r, t.risk, t.setup, t.notes).changes;
    })();
    res.json({ html: `<b>${added} trade${added === 1 ? '' : 's'} added</b>${out.length - added ? `, ${out.length - added} already in your journal` : ''}${skipped.length ? `, ${skipped.length} row${skipped.length === 1 ? '' : 's'} skipped (no symbol, side, profit or date)` : ''}.${room !== Infinity && added >= room ? ` The Free plan is now full (${free.FREE_TRADES} trades): <a href="/pricing?plan=journal">upgrade</a> to import the rest.` : ''} <a href="/journal?account=${MANUAL}">See them in the journal →</a>` });
  });

  // Settings > Your data: quiet switch to leave the anonymous shared learning (src/patterns.js)
  app.post('/account/data-share', requireUser, (req, res) => {
    const on = req.body.share ? 1 : 0;
    db.prepare('UPDATE users SET data_share = ? WHERE id = ?').run(on, req.user.id);
    if (!on) require('./patterns').forget(db, req.user.id);
    flash(req, 'success', 'Saved.');
    res.redirect('/settings#delete');
  });

  app.post('/account/delete', requireUser, (req, res) => {
    const u = req.user;
    if (u.is_admin) { flash(req, 'error', 'Admin accounts cannot be deleted here.'); return res.redirect('/settings'); }
    if (u.stripe_sub && u.plan) { flash(req, 'error', 'Cancel your subscription in Manage billing first, so you are not charged again. Then delete your account.'); return res.redirect('/settings#delete'); }
    if (String(req.body.confirm || '').trim().toUpperCase() !== 'DELETE') { flash(req, 'error', 'Type DELETE to confirm.'); return res.redirect('/settings#delete'); }
    // one free trial per person: keep the email and Google id of a deleted account that already had its trial
    if (u.trial || u.trial_used || u.plan) {
      const k = db.prepare('INSERT OR IGNORE INTO used_trials (k) VALUES (?)');
      k.run('e:' + String(u.email || '').toLowerCase()); if (u.google_sub) k.run('g:' + u.google_sub);
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
    req.session = null;
    res.redirect('/?deleted=1');
  });

};

// Profile page block: download, import, delete
const profileBox = (u) => `<section class="card prof-data" id="delete">
      <h2>Your data</h2>
      <p><a class="btn small secondary" href="/journal/export.csv" download>Download all my trades (CSV)</a> <a class="btn small secondary" href="/journal/import">Import trades from a CSV</a></p>
      <details><summary class="muted">Help improve Insights</summary>
        <form method="post" action="/account/data-share" style="margin-top:10px">
          <p class="small muted" style="margin:0 0 8px">When an account ends, its patterns (which habits it had and how it ended) are counted anonymously to make Insights more accurate for everyone. No names, account numbers or trades.</p>
          <label style="display:inline-flex;gap:8px;align-items:center;font-size:13px;cursor:pointer"><input type="checkbox" name="share" value="1" style="width:auto;margin:0"${u.data_share === 0 ? '' : ' checked'} onchange="this.form.submit()"> Include my ended accounts</label>
        </form></details>
      ${u.is_admin ? '' : `<details><summary class="muted">Delete my account</summary>
        <form method="post" action="/account/delete" class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap" onsubmit="return confirm('Delete your account, journal and pictures for good? This cannot be undone.')">
          <p class="small muted" style="flex-basis:100%;margin:0">Deletes your account, every trade, note, picture and setting. Cancel any subscription in Manage billing first. This cannot be undone.</p>
          <input name="confirm" placeholder="Type DELETE" aria-label="Type DELETE to confirm" autocomplete="off" style="max-width:200px;margin:0"><button class="small danger">Delete my account</button>
        </form></details>`}
    </section>`;
module.exports.profileBox = profileBox;
module.exports.parseCsv = parseCsv;
module.exports.mapTrades = mapTrades;
