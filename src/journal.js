// Trade Journal: receives trades from the Trade Journal EA and shows them to the customer.
const crypto = require('crypto');
const { analyze, propGuard, prep, numbers, score, MIN_TRADES } = require('./insights');
const insightsView = require('./insights-view');
const guide = require('./insights-guide');
const story = require('./story');
const patterns = require('./patterns');
const storyView = require('./story-view');
const desk = require('./desk');
const deskView = require('./desk-view');
const terminal = require('./terminal');
const news = require('./news');
const cot = require('./cot');
const macro = require('./macro');
const cmeoi = require('./cmeoi');
const terminalView = require('./terminal-view');
const overview = require('./overview');
const TP = require('./tradeplans');
const LT = require('./logtrade');
const RV = require('./review-view');
const TR = require('./trade-rows');
const SG = require('./symbol-group');
const AI = require('./acct-icons');
// accounts column groups (journal_acct_meta.grp); the trader drags cards between them or picks one in the edit panel
const ACCT_GROUPS = { live: 'Live', evals: 'Evals', funded: 'Funded', futures: 'Futures', cfd: 'CFD', tester: 'Strategy tester (demo)' };
const express = require('express');
const { esc, fmtDate } = require('./views');
const { rFromStop } = require('./rcalc');
// setup tag chips (members-only): one shape and one target, any number of levels and confluences
const tagForm = (cur) => { const have = new Set(TP.setupTags(cur)); return `<div class="tp-tags">${TP.TAGS.map(([k, l, opts, one]) => `<div class="tp-tg"><span>${l}</span><div class="tp-seg"${one ? ' data-one' : ''}>${opts.map((o) => `<label><input type="${one ? 'radio' : 'checkbox'}" name="${k}" value="${esc(o)}"${have.has(o) ? ' checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div></div>`).join('')}</div>`; };

const JOURNAL_CODE = process.env.JOURNAL_EA_CODE || 'JOURNAL';

const PLATFORMS = ['MT5', 'NinjaTrader', 'Quantower'];   // what the journal plugins send as "platform"
const KEEP_IF_EDITED = ['sl', 'r', 'risk_money', 'risk_pct'];   // columns the trader can correct

const CARD_MEMO = new Map();   // accounts column card visuals, see card() in railHtml
module.exports = function registerJournal(app, { db, page, flash, requireUser, isExpired, cleanAccount, mentorBox, setJournalAccess, onboard, free, dna }) {
  TP.init(db);
  // the journal pages: also on the Free plan (expired, src/free.js limits it); auto-sync only with a plan or trial running
  const hasJournal = (u) => !!u && (u.is_admin || (u.status === 'active' && !!db.prepare(`
    SELECT 1 FROM user_eas ue JOIN eas e ON e.id = ue.ea_id
    WHERE ue.user_id = ? AND e.code = ? AND e.active = 1`).get(u.id, JOURNAL_CODE)));

  const syncOk = (u) => !!u && (u.is_admin || (hasJournal(u) && !isExpired(u)));
  const NO_SYNC = 'Auto-sync needs a paid plan. You are on the Free plan: upgrade at 5abifx.com/pricing';

  const ensureKey = (u) => {
    if (u.journal_key) return u.journal_key;
    const key = crypto.randomBytes(16).toString('hex');
    db.prepare('UPDATE users SET journal_key = ? WHERE id = ?').run(key, u.id);
    u.journal_key = key;
    return key;
  };

  // tell the layout whether to show the Journal link
  cot.init(db); cot.schedule(db); macro.init(db); macro.schedule(db); cmeoi.init(db); cmeoi.loadPushTime(db); cmeoi.schedule(db);   // CFTC COT report for the Desk, refreshed every 6 hours
  patterns.init(db); patterns.schedule(db);   // shared learning from ended accounts (anonymous), every 6 hours
  if (setJournalAccess) setJournalAccess(hasJournal);
  app.use((req, res, next) => { req.hasJournal = hasJournal(req.user); next(); });
  const requireJournal = (req, res, next) => {
    if (req.hasJournal) return next();
    page(req, res, 'Trade Journal', `
      <div class="card narrow"><h1>Trade Journal</h1>
      <p>The Trade Journal is not part of your plan yet. It comes with every plan, from the Journal plan up.</p><p><a class="btn" href="/pricing">See plans</a></p></div>`);
  };

  // ---------- API: the EA sends one closed trade ----------
  // POST /api/journal/calendar  { key, account, events: [[event_id, utc_seconds, cur, name, imp, actual, forecast, previous, unit, move, dir]] }
  // MT5's own economic calendar, sent by the Trade Journal EA; feeds the Desk's news catalysts for everyone
  app.post('/api/journal/calendar', express.json({ limit: '2mb' }), (req, res) => {
    const b = req.body || {};
    const account = cleanAccount(b.account);
    const u = b.key ? db.prepare('SELECT * FROM users WHERE journal_key = ?').get(String(b.key)) : null;
    if (!u) return res.status(403).json({ ok: false, message: 'Wrong journal key' });
    if (!hasJournal(u)) return res.status(403).json({ ok: false, message: 'Trade Journal license is not active' });
    if (!account || !db.prepare('SELECT 1 FROM accounts WHERE user_id = ? AND account_number = ?').get(u.id, account)) {
      return res.status(403).json({ ok: false, message: `Account ${account} is not registered on your dashboard` });
    }
    res.json({ ok: true, saved: news.save(db, b.events) });
  });

  // POST /api/journal/plan  { key, account, plan: { symbol, side, entry, sl, tp, risk_pct, risk_money, lots, balance, time, shape, loc, target, conf } }
  // KATANA's PLAN button: the trade set up on the chart becomes a plan, with the profile shape and level Compass saw
  app.post('/api/journal/plan', express.json({ limit: '32kb' }), (req, res) => {
    const b = req.body || {}, p = b.plan;
    const fail = (status, message) => res.status(status).json({ ok: false, message });
    const account = cleanAccount(b.account);
    if (!account || !p || typeof p !== 'object') return fail(400, 'Missing account or plan');
    const u = b.key ? db.prepare('SELECT * FROM users WHERE journal_key = ?').get(String(b.key)) : null;
    if (!u) return fail(403, 'Wrong journal key');
    if (!hasJournal(u)) return fail(403, 'Trade Journal license is not active');
    if (!syncOk(u)) return fail(402, NO_SYNC);
    if (!db.prepare('SELECT 1 FROM accounts WHERE user_id = ? AND account_number = ?').get(u.id, account)) return fail(403, `Account ${account} is not on your dashboard`);
    const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
    const side = String(p.side || '').toUpperCase() === 'SELL' ? 'SELL' : 'BUY', dir = side === 'SELL' ? -1 : 1;
    const entry = n(p.entry), sl = n(p.sl), tp = n(p.tp), risk = n(p.risk_pct);
    const symbol = String(p.symbol || '').trim().toUpperCase().replace(/[^A-Z0-9._#-]/g, '').slice(0, 20);
    if (!symbol || !(entry > 0 && sl > 0)) return fail(400, 'Set entry and stop first');
    if (!(tp > 0) || (tp - entry) * dir <= 0) return fail(400, 'Pick a target first');
    if ((entry - sl) * dir <= 0) return fail(400, 'Stop is on the wrong side');
    const t = /^\d{4}[.-]\d\d[.-]\d\d \d\d:\d\d(:\d\d)?$/.test(String(p.time || '')) ? String(p.time).replace(/\./g, '-').slice(0, 19).padEnd(19, ':00').slice(0, 19) : TP.brokerNow(u.ny_offset ?? desk.NY_DEFAULT);
    const dup = db.prepare("SELECT id FROM trade_plans WHERE user_id = ? AND symbol = ? AND side = ? AND entry = ? AND sl = ? AND tp = ? AND status = 'open' AND created_at > datetime('now', '-10 minutes')").get(u.id, symbol, side, entry, sl, tp);
    if (dup) return res.json({ ok: true, id: dup.id, message: 'Already saved' });
    const r = db.prepare(`INSERT INTO trade_plans (user_id, account_number, symbol, side, entry, sl, tp, risk_pct, risk_money, lots, balance, setup, checks, reason, source, plan_time)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', '', 'katana', ?)`).run(u.id, account, symbol, side, entry, sl, tp,
      risk > 0 && risk <= 10 ? risk : null, n(p.risk_money), n(p.lots), n(p.balance), TP.setupText(p), t);
    res.json({ ok: true, id: Number(r.lastInsertRowid), message: 'Plan saved' });
  });

  // POST /api/journal/trades  { key, ea, account, broker, currency, trade: {...} }
  app.post('/api/journal/trades', express.json({ limit: '3mb' }), (req, res) => {
    const b = req.body || {};
    const fail = (status, message) => res.status(status).json({ ok: false, message });
    const account = cleanAccount(b.account);
    const t = b.trade;
    if (!account || !t || typeof t !== 'object') return fail(400, 'Missing account or trade');
    const u = db.prepare('SELECT * FROM users WHERE journal_key = ?').get(String(b.key || ''));
    if (!u || !b.key) return fail(403, 'Wrong journal key');
    if (!hasJournal(u)) return fail(403, 'Trade Journal license is not active');
    if (!syncOk(u)) return fail(402, NO_SYNC);
    // Auction Compass NT signals (admins only for now): the signal account is added on the first post
    const isSignal = !!u.is_admin && !!t.signal && typeof t.signal === 'object' && !Array.isArray(t.signal);
    if (!db.prepare('SELECT 1 FROM accounts WHERE user_id = ? AND account_number = ?').get(u.id, account)) {
      if (!isSignal) return fail(403, `Account ${account} is not registered on your dashboard`);
      db.prepare("INSERT OR IGNORE INTO accounts (user_id, account_number, label) VALUES (?, ?, 'Ninja Auction Compass')").run(u.id, account);
    }

    const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
    const s = (v, max = 120) => String(v ?? '').slice(0, max);
    const side = s(t.side).toUpperCase() === 'SELL' ? 'SELL' : 'BUY';
    const positionId = s(t.position_id, 40);
    if (!positionId || !s(t.symbol)) return fail(400, 'Missing position_id or symbol');

    // partial closes: every closing deal except the final one. While the trade is still open
    // (sent right after a partial booking) every closing deal so far is a partial.
    const stillOpen = t.still_open === true || t.still_open === 1 || t.still_open === '1';
    const outs = (Array.isArray(t.partials) ? t.partials : []).slice(0, 100)
      .map((p) => ({ time: s(p.time, 25), price: n(p.price), lots: n(p.lots), profit: n(p.profit) }))
      .filter((p) => p.price !== null);
    const partials = stillOpen ? outs : outs.slice(0, -1);
    const candles = (Array.isArray(t.candles) ? t.candles : []).slice(-1500)
      .filter((k) => Array.isArray(k) && k.length >= 5 && k.slice(0, 5).every((v) => Number.isFinite(Number(v))))
      .map((k) => k.slice(0, 5).map(Number));

    const row = {
      user_id: u.id, account_number: account, position_id: positionId, symbol: s(t.symbol, 40), side,
      lots: n(t.lots), entry: n(t.entry), exit: n(t.exit), sl: n(t.sl) || null, tp: n(t.tp) || null, digits: n(t.digits),
      open_time: s(t.open_time, 25), close_time: s(t.close_time, 25),
      profit: n(t.profit), commission: n(t.commission), swap: n(t.swap), net: n(t.net),
      pips: n(t.pips), r: n(t.risk_money) ? n(t.r) : null, risk_money: n(t.risk_money) || null,
      risk_pct: n(t.risk_pct) || null, pct: n(t.pct), balance_after: n(t.balance_after),
      mfe: n(t.mfe), mae: n(t.mae), magic: n(t.magic), comment: s(t.comment, 64),
      currency: s(b.currency, 8), broker: s(b.broker, 80), tf: s(t.tf, 8),
      platform: PLATFORMS.includes(b.platform) ? b.platform : 'MT5',
      partials: JSON.stringify(partials), candles: JSON.stringify(candles), still_open: stillOpen ? 1 : 0,
      signal: isSignal ? JSON.stringify(t.signal).slice(0, 6000) : null,   // Auction Compass NT only (admins)
    };
    // break-even / trailed stop is not the risk: no R or risk % from it
    if (row.sl !== null && row.entry !== null && (side === 'BUY' ? row.sl >= row.entry : row.sl <= row.entry)) {
      row.r = null; row.risk_money = null; row.risk_pct = null;
    }
    const cols = Object.keys(row);
    db.prepare(`INSERT INTO journal_trades (${cols.join(', ')}) VALUES (${cols.map((c) => '@' + c).join(', ')})
      ON CONFLICT (user_id, account_number, position_id) DO UPDATE SET
      ${cols.filter((c) => !['user_id', 'account_number', 'position_id'].includes(c))
        .map((c) => (KEEP_IF_EDITED.includes(c) ? `${c} = CASE WHEN sl_edited = 1 THEN ${c} ELSE excluded.${c} END` : `${c} = excluded.${c}`)).join(', ')},
      updated_at = datetime('now')`).run(row);
    db.prepare(`UPDATE accounts SET last_check_at = datetime('now'), last_check_ea = ? WHERE user_id = ? AND account_number = ?`)
      .run(JOURNAL_CODE, u.id, account);
    res.json({ ok: true, message: 'Stored' });
  });

  // ---------- pages ----------
  // "+$1,234.56" for dollar accounts (app-like), "+1,234.56 EUR" for the rest
  const money = (v, cur = '') => (v === null || v === undefined ? '-' : `${v < 0 ? '−' : '+'}${cur === 'USD' ? '$' : ''}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur && cur !== 'USD' ? ' ' + esc(cur) : ''}`);
  const cls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  // big numbers in the stat boxes: the currency is small, so "+1,868.45 USD" fits the box
  const bigMoney = (v, cur) => (cur === 'USD' ? money(v, cur) : `${money(v)}${cur ? `<small class="u">${esc(cur)}</small>` : ''}`);

  // private text (account numbers, broker servers): hidden when "Hide private info" is on
  const priv = (real, mask) => `<span class="priv"><span class="priv-real">${real}</span><span class="priv-mask">${mask}</span></span>`;
  const acctLabel = (a) => (a.nick ? esc(a.nick) : a.account_number === LT.MANUAL ? 'Manual trades' : priv(`${esc(a.broker || 'Account')} · ${esc(a.account_number)}`, `Account ••${esc(String(a.account_number).slice(-2))}`));
  // small platform tag on each account tab: MT5 / NinjaTrader / Quantower
  const platTag = (a) => (a.platform && a.account_number !== LT.MANUAL ? `<span class="plat">${esc(a.platform === 'NinjaTrader' ? 'NT8' : a.platform)}</span> · ` : '');

  // account status: how an account ended. Ended accounts (blown, passed, paid out, or gone from My Tools)
  // keep their trades in the calendar, "All accounts" and the stats, with a badge on the account.
  const STATUS = { active: 'Active', blown: 'Blown', passed: 'Passed', payout: 'Paid out', ended: 'Ended' };
  const statusTag = (a) => (a.ended ? `<span class="tag st st-${a.status}">${STATUS[a.status]}</span>` : '');

  // accounts: live ones are still on My Tools; removed ones keep their trades and count as "Ended";
  // hidden ones (user's choice) are left out of the tabs and "All accounts" until shown again.
  // ?account= picks one (hidden ones too); without it, every account that is not hidden.
  // liveAccts = the accounts in "All accounts" (active first, then ended); activeAccts = still trading (prop desk).
  const scope = (req) => {
    const u = req.user;
    const live = new Set(db.prepare('SELECT account_number FROM accounts WHERE user_id = ?').all(u.id).map((a) => a.account_number));
    live.add(LT.MANUAL);   // trades logged by hand are always live
    const hidden = new Set(db.prepare('SELECT account_number FROM journal_hidden WHERE user_id = ?').all(u.id).map((a) => a.account_number));
    const st = Object.fromEntries(db.prepare('SELECT account_number, status FROM journal_acct_status WHERE user_id = ?').all(u.id).map((a) => [a.account_number, a.status]));
    const accts = db.prepare(`SELECT account_number, COUNT(*) AS n, SUM(net) AS net, SUM(CASE WHEN net > 0 THEN 1 ELSE 0 END) AS w, MAX(broker) AS broker, MAX(currency) AS cur,
        MAX(CASE WHEN manual = 1 THEN '' ELSE platform END) AS platform, MIN(close_time) AS first_t, MAX(close_time) AS last_t
        FROM journal_trades WHERE user_id = ? GROUP BY account_number ORDER BY MAX(close_time) DESC`).all(u.id);
    const meta = Object.fromEntries(db.prepare('SELECT account_number, nick, icon, grp, pos FROM journal_acct_meta WHERE user_id = ?').all(u.id).map((m) => [m.account_number, m]));
    accts.forEach((a) => {
      a.nick = meta[a.account_number]?.nick || ''; a.icon = meta[a.account_number]?.icon || '';
      a.grp = ACCT_GROUPS[meta[a.account_number]?.grp] ? meta[a.account_number].grp : ''; a.pos = meta[a.account_number]?.pos ?? null;
      a.removed = !live.has(a.account_number); a.hidden = hidden.has(a.account_number);
      a.status = STATUS[st[a.account_number]] && st[a.account_number] !== 'ended' ? st[a.account_number] : a.removed ? 'ended' : 'active';
      if (a.account_number === LT.MANUAL) a.status = 'active';
      a.ended = a.status !== 'active';
    });
    // the trader's own order (dragged in the accounts column) first; accounts never placed keep "last traded first" after them
    accts.forEach((a, i) => { a._i = i; });
    accts.sort((x, y) => (x.pos ?? 1e9) - (y.pos ?? 1e9) || x._i - y._i);
    const shown = accts.filter((a) => !a.hidden);
    const activeAccts = shown.filter((a) => !a.ended), removedAccts = shown.filter((a) => a.ended);
    const liveAccts = [...activeAccts, ...removedAccts];
    const hiddenAccts = accts.filter((a) => a.hidden);
    const q = cleanAccount(req.query.account);
    const sel = accts.find((a) => a.account_number === q) || null;
    const liveNums = liveAccts.map((a) => a.account_number);
    const where = sel ? 'user_id = ? AND account_number = ?'
      : `user_id = ? AND account_number IN (${liveNums.map(() => '?').join(', ') || "''"})`;
    const args = sel ? [u.id, sel.account_number] : [u.id, ...liveNums];
    return { accts, liveAccts, activeAccts, removedAccts, hiddenAccts, sel, where, args };
  };

  // PC: the accounts as a left rail (public/acct-rail.js, styles in public/polish.css), each with its P&L and a
  // small line under it: prop rules -> target progress + room left today; else win rate + last trade. The dial
  // (.accts) stays in the page for phones and does the in-place switch; the rail and the hero's ⌄ menu ask it to.
  const railDay = (t) => (t ? new Date(t.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');
  // accounts column: cards without a group first, then one section per group (empty groups only show while dragging)
  const groupsHtml = (list, card) => {
    const by = { '': [] }; Object.keys(ACCT_GROUPS).forEach((k) => { by[k] = []; });
    list.forEach((a) => by[a.grp || ''].push(a));
    const sec = (k) => `<section class="ar-g${by[k].length ? '' : ' ar-g0'}" data-g="${k}">${k ? `<button type="button" class="ar-gh" aria-expanded="true"><span>${esc(ACCT_GROUPS[k])}</span><small>${by[k].length}</small><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>` : ''}<div class="ar-gl">${by[k].map(card).join('')}</div></section>`;
    return sec('') + Object.keys(ACCT_GROUPS).map(sec).join('');
  };
  const railHtml = (req, base, qs, { liveAccts, activeAccts, removedAccts, sel }, cur, allNet, allN, openHidden) => {
    if (!liveAccts.length) return '';
    const u = req.user, today = desk.serverToday(u.ny_offset ?? desk.NY_DEFAULT);
    const short = (v, c) => money(Math.round(v || 0), c).replace(/\.00\b/, '');
    const abs = (v, c) => short(Math.abs(v), c).replace(/^[+−-]/, '');
    const pct = (x) => Math.round(Math.max(0, Math.min(1, x)) * 100);
    // equity line of the account's last 60 trades (no prop rules): area under it, the end dot
    // under 15 trades: one small bar per trade (green up / red down from a middle line), so a short history
    // doesn't draw as a few straight strokes; from 15 trades: smooth equity line of the last 60 with soft fill
    const spark = (nets) => {
      if (!nets.length) return '<span class="ar-sp none"></span>';
      if (nets.length < 15) {
        const mx = Math.max(...nets.map(Math.abs)) || 1, n = nets.length, w = 200 / Math.max(n, 9), bw = Math.min(w * 0.5, 12);
        const x0 = 200 - n * w;   // right-aligned: newest trade at the right edge, like the line
        return `<svg class="ar-sp bars" viewBox="0 0 200 34" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="200" y1="17" y2="17" class="z"/>${nets.map((v, i) => {
          const h = Math.max(2, (Math.abs(v) / mx) * 15), x = x0 + i * w + (w - bw) / 2;
          return `<rect class="${v >= 0 ? 'u' : 'd'}" x="${x.toFixed(1)}" y="${(v >= 0 ? 17 - h : 17).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="1.2"/>`; }).join('')}</svg>`;
      }
      let run = 0; const eq = [0, ...nets.slice(-60).map((v) => (run += v))];
      const mn = Math.min(...eq), mx = Math.max(...eq), sp = mx - mn || 1;
      const pts = eq.map((v, i) => [(i / (eq.length - 1)) * 200, 4 + (1 - (v - mn) / sp) * 26]);
      const d = require('./overview').smooth(pts);
      const last = pts[pts.length - 1], up = eq[eq.length - 1] >= 0, z = (4 + (1 - (0 - mn) / sp) * 26).toFixed(1);
      return `<svg class="ar-sp ${up ? 'up' : 'dn'}" viewBox="0 0 200 34" preserveAspectRatio="none" aria-hidden="true">
        <line x1="0" x2="200" y1="${z}" y2="${z}" class="z"/><path class="f" d="${d}L200 34L0 34Z"/><path class="l" d="${d}"/><circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2.6"/></svg>`;
    };
    const card = (a) => {
      let D = null, L = {}, isLive = false;
      if (a.account_number !== LT.MANUAL) {
        const row = db.prepare(`SELECT ${PROP_COLS} FROM accounts WHERE user_id = ? AND account_number = ?`).get(u.id, a.account_number);
        isLive = !!row; L = limitsOf(row || {});
      }
      // the card only needs a sparkline or the prop state, but that read every trade of every account on every page
      // (a 3,000-trade account: most of the Desk's build time). Remembered until a trade changes (count / last close / sum)
      const ver = db.prepare('SELECT COUNT(*) n, MAX(close_time) c, ROUND(SUM(net), 2) s, MAX(id) i FROM journal_trades WHERE user_id = ? AND account_number = ?').get(u.id, a.account_number);
      const ck = [u.id, a.account_number, ver.n, ver.c, ver.s, ver.i, JSON.stringify(L), today].join('|');
      let hit = CARD_MEMO.get(ck);
      if (!hit) {
        const rows = desk.prepRows(db.prepare(`SELECT ${DESK_COLS} FROM journal_trades WHERE user_id = ? AND account_number = ? ORDER BY close_time`).all(u.id, a.account_number));
        hit = { D: L.daily || L.max || L.target ? desk.desk(rows, L, today) : null, sp: spark(rows.map((t) => Number(t.net) || 0)) };
        CARD_MEMO.set(ck, hit); while (CARD_MEMO.size > 300) CARD_MEMO.delete(CARD_MEMO.keys().next().value);
      }
      D = hit.D;
      const firmName = desk.FIRMS[L.firm]?.name.replace(/\s*\(.*\)$/, '') || AI.FIRM[a.icon]?.[1] || '';
      const plat = a.platform ? (a.platform === 'NinjaTrader' ? 'NT8' : a.platform === 'Quantower' ? 'QT' : a.platform) : a.account_number === LT.MANUAL ? '✎' : '';
      const icon = AI.html(a.icon || AI.auto(a, L.firm), plat);
      let body;
      if (D && !D.error && (D.target || D.max || D.daily)) {
        const hit = D.target && D.target.done >= 1, bad = D.status === 'breached';
        const tgt = D.target ? `<div class="ar-meter t${hit ? ' ok' : ''}${bad ? ' bad' : ''}"><span class="ar-ml"><small>Target</small><small>${hit ? 'Reached' : `${pct(D.target.done)}% · ${abs(D.target.left, a.cur)} to go`}</small></span>
          <span class="ar-track"><i style="width:${pct(D.target.done)}%"></i></span></div>` : '';
        const used = D.daily ? D.daily.used / D.daily.allow : 0;
        const day = D.daily ? `<div class="ar-meter d ${used >= 0.9 ? 'hot' : used >= 0.6 ? 'warm' : 'cool'}"><span class="ar-ml"><small>Daily limit</small><small>${abs(D.daily.left, a.cur)} left of ${abs(D.daily.allow, a.cur)}</small></span>
          <span class="ar-track"><i style="width:${pct(1 - used)}%"></i></span></div>` : '';
        const mx = !D.target && D.max ? `<div class="ar-meter d ${D.max.left / D.max.allow <= 0.2 ? 'hot' : 'cool'}"><span class="ar-ml"><small>Max loss room</small><small>${abs(D.max.left, a.cur)} left</small></span>
          <span class="ar-track"><i style="width:${pct(D.max.left / D.max.allow)}%"></i></span></div>` : '';
        const con = D.consistency ? `<span class="ar-r"><small>Consistency</small><small class="${D.consistency.ok ? '' : 'neg'}">${Math.round(D.consistency.share)}% of ${D.consistency.pct}%</small></span>` : '';
        body = `<span class="ar-k"><em>${bad ? 'Breached' : hit ? 'Target hit' : esc(firmName || 'Prop')}</em>${D.days ? `<em class="ar-d">${D.days} day${D.days === 1 ? '' : 's'}</em>` : ''}</span>${tgt}${day}${mx}${con}`;
      } else {
        const wr = a.n ? a.w / a.n : 0;
        body = `${hit.sp}<span class="ar-r"><small>${firmName ? esc(firmName) + ' · ' : ''}${Math.round(wr * 100)}% win · ${a.n} trades</small><small>${railDay(a.last_t)}</small></span>`;
      }
      const on = sel === a || (!sel && liveAccts.length === 1);
      const ed = { acct: a.account_number, nick: a.nick, icon: a.icon, grp: a.grp, live: isLive ? 1 : 0, firm: L.firm || '', start: L.start || '', target: L.target || '', daily: L.daily || '', max: L.max || '', cons: L.consistency || '',
        name: a.account_number === LT.MANUAL ? 'Manual trades' : `${a.broker || 'Account'} · ${a.account_number}` };
      return `<div class="ar-cw"${a.ended ? '' : ` draggable="true" data-num="${esc(a.account_number)}"`}><a draggable="false" class="ar-c${on ? ' on' : ''}${a.ended ? ' ended' : ''}" href="${base}${qs({ account: a.account_number })}">
        <span class="ar-t">${icon}<b class="ar-n">${acctLabel(a)}</b><b class="ar-v ${cls(a.net)}">${short(a.net, a.cur)}</b></span>
        ${a.ended ? `<span class="ar-k">${statusTag(a)}</span>` : ''}${body}</a>
        <button type="button" class="ar-ed" data-ed="${esc(JSON.stringify(ed))}" aria-label="Edit name, icon and rules" title="Edit name, icon and rules"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg></button></div>`;
    };
    const all = liveAccts.length > 1 ? `<div class="ar-cw"><a class="ar-c ar-all${sel || openHidden ? '' : ' on'}" href="${base}${qs({ account: '' })}">
        <span class="ar-t"><span class="ai ai-all" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/></svg></span><b class="ar-n">All accounts</b><b class="ar-v ${cls(allNet)}">${short(allNet, cur)}</b></span>
        <span class="ar-r"><small>${liveAccts.length} accounts</small><small>${allN} trades</small></span></a></div>` : '';
    const firms = Object.entries(desk.FIRMS).map(([k, f]) => `<option value="${k}" data-daily="${f.daily}" data-max="${f.max}" data-target="${f.target}">${esc(f.name)}</option>`).join('');
    return `<aside class="acct-rail" aria-label="Your accounts" hidden><div class="ar-in">
      <div class="ar-h"><span>Accounts</span><small>${activeAccts.length} open${removedAccts.length ? ` · ${removedAccts.length} ended` : ''}</small><button type="button" class="ar-x" aria-label="Hide the accounts column" title="Hide this column">«</button></div>
      <div class="ar-list">${all}${groupsHtml(activeAccts, card)}
      ${removedAccts.length ? `<details class="ar-ended"${sel && sel.ended ? ' open' : ''}><summary>Ended accounts <small>${removedAccts.length}</small></summary>${removedAccts.map(card).join('')}</details>` : ''}
      <a class="ar-manage" href="/journal/accounts"><span class="ai" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M16 14.5h2"/></svg></span><span class="am-t"><b>Prop accounts</b><small>Fees, payouts and results</small></span><svg class="am-c" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></a></div></div>
      <template class="ar-edit-t"><form class="ar-edit" role="dialog" aria-label="Edit account">
        <div class="are-h"><b>Edit account</b><small class="are-sub"></small><button type="button" class="are-x" aria-label="Close">×</button></div>
        <label class="are-f"><span>Name</span><input name="nick" maxlength="40" placeholder="e.g. FTMO 100K #2" autocomplete="off"></label>
        <label class="are-f w"><span>Group</span><select name="grp"><option value="">No group</option>${Object.entries(ACCT_GROUPS).map(([k, g]) => `<option value="${k}">${esc(g)}</option>`).join('')}</select></label>
        <div class="are-f"><span>Icon</span>${AI.picker('')}</div>
        <fieldset class="are-rules"><legend>Prop firm rules <small>(leave empty for a live account)</small></legend>
          <label class="are-f w"><span>Firm preset</span><select name="firm"><option value="">Custom (type your own)</option>${firms}</select></label>
          <label class="are-f"><span>Start balance</span><input name="start" inputmode="decimal" placeholder="e.g. 100000"></label>
          <label class="are-f"><span>Profit target %</span><input name="target" inputmode="decimal" placeholder="e.g. 8"></label>
          <label class="are-f"><span>Daily loss limit %</span><input name="daily" inputmode="decimal" placeholder="e.g. 5"></label>
          <label class="are-f"><span>Max loss %</span><input name="max" inputmode="decimal" placeholder="e.g. 10"></label>
          <label class="are-f"><span>Consistency: best day max %</span><input name="cons" inputmode="decimal" placeholder="optional, e.g. 40"></label>
        </fieldset>
        <p class="are-no small muted" hidden>This account is off My Tools, so its rules can't change. Name and icon still can.</p>
        <div class="are-b"><button type="button" class="secondary are-c">Cancel</button><button type="submit">Save</button></div>
      </form></template></aside><script src="/acct-rail.js"></script><script src="/acct-order.js"></script>`;
  };

  // account tabs (journal and insights pages) + the status / hide bar of the picked account
  const acctBar = (req, base, qs, { accts, liveAccts, activeAccts, removedAccts, hiddenAccts, sel }, cur) => {
    if (!accts.length) return '';
    const chip = (a, label, sub, href, on) => `<a class="acct${a && (a.ended || a.hidden) ? ' removed' : ''}${a && a.ended ? ' st-' + a.status : ''}${on ? ' on' : ''}" href="${href}">
      <small>${label}</small><b class="${cls(a ? a.net : 0)}">${a ? money(a.net, a.cur) : ''}</b><small>${sub}</small></a>`;
    const allNet = liveAccts.reduce((s, a) => s + (a.net || 0), 0), allN = liveAccts.reduce((s, a) => s + a.n, 0);
    const openHidden = hiddenAccts.length && req.query.hidden === '1' && !sel;
    // "Hidden accounts" tab: under the dial, a list of every hidden account with its own Show again button
    const hidList = openHidden ? `<div class="acct-hidebar acct-hidlist"><span class="muted small">Hidden accounts are left out of the tabs and "All accounts". Their trades are kept.</span>
      <ul>${hiddenAccts.map((a) => `<li><span class="hl-n">${platTag(a)}${acctLabel(a)}</span><span class="hl-s"><b class="${cls(a.net)}">${money(a.net, a.cur)}</b> · ${a.n} trades</span>
        <form method="post" action="/journal/accounts/${esc(a.account_number)}/show?back=${encodeURIComponent(base + '?account=' + a.account_number)}" class="inline"><button class="small">Show again</button></form></li>`).join('')}</ul></div>` : '';
    const back = encodeURIComponent(base + qs({}));
    const stBtns = sel && sel.account_number !== LT.MANUAL ? `<form method="post" action="/journal/accounts/${esc(sel.account_number)}/status?back=${back}" class="inline acct-st" role="group" aria-label="Account status">
        <span class="muted small">Account status</span>${['active', 'blown', 'passed', 'payout'].map((k) => {
          const on = sel.status === k || (k === 'active' && sel.status === 'ended');
          return `<button class="small${on ? '' : ' secondary'} st-b st-${k}" name="status" value="${k}" aria-pressed="${on}">${k === 'active' && sel.removed ? 'Ended' : STATUS[k]}</button>`; }).join('')}</form>` : '';
    const bar = !sel ? hidList : `<div class="acct-hidebar">${sel.hidden
      ? `<span class="muted small">This account is hidden: it is left out of the tabs and "All accounts". Its trades are kept.</span>
        <form method="post" action="/journal/accounts/${esc(sel.account_number)}/show?back=${back}" class="inline"><button class="small">Show account again</button></form>`
      : `<details class="acct-more"><summary title="Mark this account Blown, Passed or Paid out, or hide it"><span aria-hidden="true">⋯</span> Manage account</summary><div class="acct-more-in">${stBtns}<form method="post" action="/journal/accounts/${esc(sel.account_number)}/hide?back=${encodeURIComponent(base)}" class="inline"><button class="small secondary" title="Leaves this account out of the tabs and All accounts. Its trades stay saved and you can show it again.">Hide this account</button></form></div></details>`}</div>`;
    return `${railHtml(req, base, qs, { accts, liveAccts, activeAccts, removedAccts, hiddenAccts, sel }, cur, allNet, allN, openHidden)}<div class="accts" role="navigation" aria-label="Accounts">
      ${liveAccts.length > 1 || (hiddenAccts.length && liveAccts.length) ? `<a class="acct${sel || openHidden ? '' : ' on'}" href="${base}${qs({ account: '' })}"><small>All accounts${removedAccts.length ? ` · ${removedAccts.length} ended` : ''}</small><b class="${cls(allNet)}">${money(allNet, cur)}</b><small>${allN} trades</small></a>` : ''}
      ${activeAccts.map((a) => chip(a, platTag(a) + acctLabel(a), `${a.n} trades`, `${base}${qs({ account: a.account_number })}`, sel === a || (!sel && liveAccts.length === 1 && !hiddenAccts.length))).join('')}
      ${removedAccts.map((a) => chip(a, statusTag(a) + platTag(a) + acctLabel(a), `${a.n} trades`, `${base}${qs({ account: a.account_number })}`, sel === a || (!sel && liveAccts.length === 1 && !hiddenAccts.length))).join('')}
      ${sel && sel.hidden ? chip(sel, platTag(sel) + acctLabel(sel), '<span class="tag">Hidden</span>', `${base}${qs({ account: sel.account_number })}`, true) : ''}
      ${hiddenAccts.length ? `<a class="acct acct-hid${openHidden ? ' on' : ''}" href="${base}${qs({ account: '', hidden: '1' })}"><small>Hidden accounts</small><b>${hiddenAccts.length}</b><small>Tap to see</small></a>` : ''}
    </div><script src="/acct-dial.js"></script>${bar}`;
  };

  // "Account history": every ended account with its badge, trades, result and dates (journal page, All accounts)
  const fmtDay = (t) => (t ? new Date(t.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
  const historyCard = (list, qs) => (!list.length ? '' : `<section class="card acct-hist">
      <div class="row between"><h2>Account history</h2><span class="muted small">${list.length} ended · trades kept in your calendar and stats · <a href="/journal/accounts">Costs, payouts, blown vs paid out ›</a></span></div>
      <div class="ah-list">${list.map((a) => `<a class="ah-row st-${a.status}" href="/journal${qs({ account: a.account_number, month: '' })}">
        <span class="ah-n">${statusTag(a)}<b>${platTag(a)}${acctLabel(a)}</b><small class="muted">${fmtDay(a.first_t)} – ${fmtDay(a.last_t)}${a.removed ? ' · off My Tools' : ''}</small></span>
        <span class="ah-v"><b class="${cls(a.net)}">${money(a.net, a.cur)}</b><small class="muted">${a.n} trades</small></span></a>`).join('')}</div>
    </section>`);

  // columns the insights read
  const INS_COLS = `id, account_number, symbol, side, lots, entry, exit, sl, tp, open_time, close_time, net, r, risk_pct,
    balance_after, mfe, mae, candles, setup, emotion, mistakes, grade, followed, rating`;
  // lighter set for the recap, the desk and the Time / Habits tabs
  const DESK_COLS = 'id, account_number, symbol, side, lots, open_time, close_time, net, r, balance_after, setup';
  const PROP_COLS = 'prop_daily, prop_max, prop_target, prop_start, prop_consistency, prop_firm';
  const limitsOf = (a) => ({ daily: a.prop_daily, max: a.prop_max, target: a.prop_target, start: a.prop_start, consistency: a.prop_consistency, firm: a.prop_firm });
  const maskNum = (n) => `Account ••${esc(String(n).slice(-2))}`;

  // trade plans: { trade id: plan } for the matched ones, and the small tag shown next to a trade
  const plansByTrade = (uid) => Object.fromEntries(db.prepare("SELECT * FROM trade_plans WHERE user_id = ? AND status = 'matched'").all(uid).map((p) => [p.trade_id, p]));
  const planTag = (p) => (p ? '<br><span class="ptag">Planned</span>' : '<br><span class="ptag no">No plan</span>');
  // prop firm desk cards for these accounts (all their trades)
  const deskCards = (u, accounts, cur, linkTo) => accounts.map((a) => {
    const L = limitsOf(db.prepare(`SELECT ${PROP_COLS} FROM accounts WHERE user_id = ? AND account_number = ?`).get(u.id, a.account_number) || {});
    const rows = desk.prepRows(db.prepare(`SELECT ${DESK_COLS} FROM journal_trades WHERE user_id = ? AND account_number = ? ORDER BY close_time`).all(u.id, a.account_number));
    const D = desk.desk(rows, L, desk.serverToday(u.ny_offset ?? desk.NY_DEFAULT));
    return { has: !!D, html: deskView.deskCard(D, { title: priv(`${esc(a.broker || 'Account')} · ${esc(a.account_number)}`, maskNum(a.account_number)), money: (v) => money(v, cur), href: linkTo(a) }) };
  });

  app.get('/journal', requireUser, requireJournal, (req, res) => {
    const u = req.user;
    ensureKey(u);

    const sc = scope(req);
    const { accts, liveAccts, removedAccts, sel, where, args } = sc;

    // month shown: ?month=YYYY-MM, else the month of the latest trade
    const latest = db.prepare(`SELECT MAX(close_time) AS t FROM journal_trades WHERE ${where}`).get(...args).t;
    const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month || '') ? req.query.month
      : (latest || new Date().toISOString()).slice(0, 7);
    const allTrades = db.prepare(`SELECT id, account_number, symbol, side, lots, net, r, open_time, close_time, balance_after, setup, currency, broker, still_open, entry, exit, sl, tp, digits
        FROM journal_trades WHERE ${where} AND substr(close_time, 1, 7) = ? ORDER BY close_time`).all(...args, month);
    // By market: ?sym=gold,nq keeps only those markets in the hero, calendar and day panels (the month's other trades stay in the journal)
    const mkts = SG.stats(allTrades);
    const want = new Set(String(req.query.sym || '').toLowerCase().split(',').filter(Boolean));
    const symSel = mkts.filter((m) => want.has(m.key)).map((m) => m.key);
    const symOn = symSel.length > 0 && symSel.length < mkts.length;
    const trades = symOn ? allTrades.filter((t) => symSel.includes(SG.group(t.symbol).key)) : allTrades;
    TP.match(db, u);
    const plans = plansByTrade(u.id);
    const cur = (sel ? sel.cur : liveAccts[0]?.cur) || '';
    const days = {}, aBy = Object.fromEntries(accts.map((a) => [a.account_number, a]));
    trades.forEach((t) => { (days[t.close_time.slice(0, 10)] ||= []).push(t); });
    // days the trader logged as "no trade" (from Log trade)
    const noTrade = Object.fromEntries(db.prepare('SELECT day, reasons FROM journal_days WHERE user_id = ? AND substr(day, 1, 7) = ?').all(u.id, month).map((d) => [d.day, d.reasons]));
    const sum = (l) => l.reduce((s, t) => s + (t.net || 0), 0);
    const dayKeys = Object.keys(days).sort();
    const net = sum(trades), wins = trades.filter((t) => t.net > 0).length;
    const greenDays = dayKeys.filter((d) => sum(days[d]) > 0).length;
    const bestDay = dayKeys.length ? Math.max(...dayKeys.map((d) => sum(days[d]))) : null;

    // calendar geometry (Monday first)
    const [yy, mm] = month.split('-').map(Number);
    const nDays = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    const lead = (new Date(Date.UTC(yy, mm - 1, 1)).getUTCDay() + 6) % 7;
    const iso = (d) => `${month}-${String(d).padStart(2, '0')}`;
    const shift = (n) => { const dt = new Date(Date.UTC(yy, mm - 1 + n, 1)); return dt.toISOString().slice(0, 7); };
    const monthName = new Date(Date.UTC(yy, mm - 1, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const short = (v) => `${v < 0 ? '−' : '+'}${Math.abs(v) >= 1000 ? (Math.abs(v) / 1000).toFixed(1) + 'k' : Math.round(Math.abs(v))}`;
    const qs = (o) => '?' + new URLSearchParams(Object.entries({ account: sel ? sel.account_number : '', month, sym: symOn ? symSel.join(',') : '', ...o }).filter(([, v]) => v)).toString();
    const pickDay = dayKeys[dayKeys.length - 1] || '';

    // R of a list of trades (only trades with a stop have R)
    const rOf = (l) => { const r = l.filter((t) => t.r !== null && t.r !== undefined); return r.length ? r.reduce((a, t) => a + Number(t.r), 0) : null; };
    const fmtR = (v) => (v === null ? '' : `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}R`);
    // each value comes in R and in money; the R / $ switch shows one
    const both = (l, big) => { const s = sum(l), r = rOf(l);
      return `<span class="cv-r ${r === null ? '' : cls(r)}">${r === null ? '—' : fmtR(r)}</span><span class="cv-m ${cls(s)}">${big ? money(s, cur) : short(s)}</span>`; };
    const today = new Date().toISOString().slice(0, 10);
    let grid = DOW.map((d) => `<div class="dow">${d}</div>`).join('') + '<div class="dow">Week</div>';
    let cell = 0, week = [];
    // compact calendar: a day's colour gets stronger with a bigger result (R when the trades have stops, else money vs the month's biggest day)
    const maxDay = Math.max(1, ...dayKeys.map((d) => Math.abs(sum(days[d]))));
    const tint = (l) => { const r = rOf(l), m = r !== null ? Math.min(1, Math.abs(r) / 3) : Math.abs(sum(l)) / maxDay; return (0.07 + m * 0.25).toFixed(3); };
    const wkSums = []; let wkNo = 0;
    const weekCell = () => { const l = week.flat(), nd = week.filter((x) => x.length).length; wkNo++;
      if (l.length) wkSums.push([wkNo, l]);
      grid += `<div class="wk${l.length ? '' : ' none'}"><span class="wl">Week ${wkNo}</span><b class="cv">${l.length ? both(l) : '—'}</b><span class="wn">${nd ? `${nd} day${nd > 1 ? 's' : ''}` : 'No trades'}</span></div>`; week = []; };
    for (let i = 0; i < lead; i++, cell++) grid += '<div class="day out"></div>';
    for (let d = 1; d <= nDays; d++, cell++) {
      const l = days[iso(d)] || [], s = sum(l), weekend = cell % 7 >= 5, k = iso(d);
      const dt = `<span class="cd${k === today ? ' now' : ''}">${d}</span>`;
      if (l.length) {
        const w = l.filter((t) => t.net > 0).length, pc = Math.round((w / l.length) * 100);
        grid += `<button type="button" class="day ${s > 0 ? 'win' : s < 0 ? 'loss' : 'flat'}" data-day="${k}" aria-pressed="${k === pickDay}" style="--a:${tint(l)}" title="${l.length} trade${l.length > 1 ? 's' : ''} · ${pc}% won">${dt}
          <span class="cn" aria-hidden="true">${'<i></i>'.repeat(Math.min(l.length, 5))}</span>
          <span class="cv">${both(l)}</span></button>`;
      } else {
        const nt = noTrade[k] !== undefined;
        grid += `<div class="day${weekend ? ' off' : ''}${k > today ? ' fut' : ''}${nt ? ' lt-nt' : ''}"${noTrade[k] ? ` title="${esc(noTrade[k])}"` : ''}>${dt}${nt ? '<span class="cnt">No trade</span>' : ''}</div>`;
      }
      week.push(l);
      if ((cell + 1) % 7 === 0) weekCell();
    }
    if (cell % 7) { for (; cell % 7; cell++) grid += '<div class="day out"></div>'; weekCell(); }
    const withR = trades.filter((t) => t.r !== null && t.r !== undefined).length;
    const redDays = dayKeys.filter((d) => sum(days[d]) < 0).length;
    const calNote = trades.length ? `<b>${dayKeys.length}</b> trading day${dayKeys.length === 1 ? '' : 's'} · <b>${greenDays}</b> green · <b>${redDays}</b> red · R from <b>${withR}</b> of ${trades.length} trade${trades.length === 1 ? '' : 's'} (a trade with no stop has no R)` : '';

    // phone: days with trades, newest first, grouped by week
    const weeks = {};
    [...dayKeys].reverse().forEach((d) => { const w = Math.floor((Number(d.slice(8)) + lead - 1) / 7); (weeks[w] ||= []).push(d); });
    const list = Object.keys(weeks).map(Number).sort((a, b) => b - a).map((w) => {
      return `<div class="wkhead"><span>Week ${w + 1} · ${weeks[w].length} day${weeks[w].length > 1 ? 's' : ''}</span><span class="cv">${both(weeks[w].flatMap((d) => days[d]), true)}</span></div>` + weeks[w].map((d) => {
        const l = days[d], s = sum(l), mx = Math.max(...l.map((t) => Math.abs(t.net || 0)), 1);
        const wd = DOW[(new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7];
        const pc = Math.round((l.filter((t) => t.net > 0).length / l.length) * 100);
        return `<button type="button" class="arow" data-day="${d}" aria-pressed="${d === pickDay}"><span class="dt">${wd} ${Number(d.slice(8))}<small>${l.length} trade${l.length > 1 ? 's' : ''} · ${pc}%</small></span>
          <span class="bars">${l.map((t) => `<i class="${(t.net || 0) >= 0 ? 'up' : 'down'}" style="height:${Math.max(4, Math.round(Math.abs(t.net || 0) / mx * 22))}px"></i>`).join('')}</span>
          <span class="v cv">${both(l, true)}</span>${s > 0 ? `<span class="cb"><i style="width:${pc}%"></i></span>` : ''}</button>`;
      }).join('');
    }).join('');

    // one hidden panel per trading day; the calendar shows the picked one
    const rowOpts = { money: (v) => money(v, cur),
      acct: (t) => (!sel && liveAccts.length > 1 ? `${aBy[t.account_number] ? statusTag(aBy[t.account_number]) : ''}${priv(`${esc(t.broker || 'Account')} · ${esc(t.account_number)}`, `Account ••${esc(String(t.account_number).slice(-2))}`)}` : ''),
      extra: (t) => (plans[t.id] ? '<span class="tl-tag plan" title="Matched a trade plan">Plan</span>' : '') };
    // a day with more than one market: chips to switch a market off and see the day without it, rows grouped by market
    const dayMarkets = (l) => {
      const ms = SG.stats(l), newest = l.slice().reverse();
      if (ms.length < 2) return `<div class="dayp-scroll tl-list">${newest.map((t) => TR.row(t, rowOpts)).join('')}</div>`;
      const rTxt = (m) => (m.rSum === null ? '' : `${m.rSum < 0 ? '−' : '+'}${Math.abs(m.rSum).toFixed(1)}R`);
      return `<div class="mk-chips" role="group" aria-label="Markets this day">${ms.map((m) => `<button type="button" class="mk-chip ${cls(m.net)}" data-g="${m.key}" data-net="${m.net.toFixed(2)}" aria-pressed="true" title="${esc(m.syms.join(', '))} · tap to leave this market out">
          <i aria-hidden="true"></i><b>${esc(m.label)}</b><span>${money(m.net, cur)}</span><small>${m.n} · ${rTxt(m) || `${Math.round((m.w / m.n) * 100)}%`}</small></button>`).join('')}</div>
        <p class="mk-what" hidden></p>
        <div class="dayp-scroll tl-list">${ms.map((m) => `<div class="mk-grp" data-g="${m.key}"><div class="mk-head"><span>${esc(m.label)} · ${m.n} trade${m.n > 1 ? 's' : ''} · ${m.w} won</span><b class="${cls(m.net)}">${money(m.net, cur)}</b></div>
          ${newest.filter((t) => SG.group(t.symbol).key === m.key).map((t) => TR.row(t, rowOpts)).join('')}</div>`).join('')}</div>`;
    };
    const panels = dayKeys.map((d) => {
      const l = days[d], s = sum(l), wd = DOW[(new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7];
      return `<div class="dayp" data-day="${d}" data-cur="${esc(cur)}" data-sum="${s.toFixed(2)}"${d === pickDay ? '' : ' hidden'}>
        <div class="tl-bar"><span class="tl-date"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="2"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3"/></svg>${TR.dayLabel(d, today)}</span><b class="tl-pill big ${cls(s)}">${money(s, cur)}</b></div>
        <div class="tl-sub">${l.length} trade${l.length > 1 ? 's' : ''} · ${l.filter((t) => t.net > 0).length} won</div>
        ${dayMarkets(l)}</div>`;
    }).join('');

    // insights strip: last 90 days of the shown accounts; the full page is /journal/insights
    const since = latest ? new Date(Date.parse(latest.slice(0, 10) + 'T00:00:00Z') - 89 * 864e5).toISOString().slice(0, 10) : '';
    const ins = latest ? analyze(db.prepare(`SELECT ${INS_COLS} FROM journal_trades WHERE ${where} AND close_time >= ? ORDER BY close_time`)
      .all(...args, since), { money: (v) => money(v, cur), esc }) : null;
    const insHref = `/journal/insights?tab=overview${sel ? '&account=' + encodeURIComponent(sel.account_number) : ''}`;
    const insightsHtml = !ins ? '' : `<section class="card insights">
      <div class="row between"><h2>Insights</h2><span class="muted small">${ins.locked ? '' : `Last 90 days · ${ins.count} trades${sel ? '' : liveAccts.length > 1 ? ' · all accounts' : ''}`}</span></div>
      ${insightsView.stripHtml(ins, { money: (v) => money(v, cur), href: insHref })}
    </section>`;

    const site = req.protocol + '://' + req.get('host');

    // What we found: questions most traders can't answer about their own trading, last 90 days
    const foundRows = latest ? db.prepare(`SELECT ${INS_COLS}, profit, risk_money FROM journal_trades WHERE ${where} AND close_time >= ? ORDER BY close_time`).all(...args, since) : [];
    const F = TP.found(foundRows, plans, { money: (v) => money(v, cur), esc, off: u.ny_offset ?? desk.NY_DEFAULT });
    // trade cards show that trade's own candles and open it straight into the replay
    if (F) {
      const one = db.prepare('SELECT side, entry, exit, net, open_time, close_time, candles FROM journal_trades WHERE id = ? AND user_id = ?');
      F.items.forEach((x) => { if (!x.tid) return; const t = one.get(x.tid, u.id); const th = t && TP.thumb(t);
        if (th) { x.thumb = th; x.viz = ''; x.href = `/journal/${x.tid}?replay=1#tv`; } });
    }
    const foundHtml = TP.foundHtml(F);

    // hero: the month's P&L big, with four tiles under it
    const N = numbers(prep(trades));
    const rT = trades.filter((t) => t.r !== null && t.r !== undefined);
    const dayNets = dayKeys.map((d) => sum(days[d]));
    const heroHtml = deskView.deskHeroHtml({ nets: trades.map((t) => t.net), label: symOn ? `${monthName} · ${mkts.filter((m) => symSel.includes(m.key)).map((m) => m.label).join(' + ')}` : monthName, n: trades.length, net, wins, losses: trades.filter((t) => t.net < 0).length,
      winRate: N.winRate, pf: N.pf, avgW: N.avgW, avgL: N.avgL, avgR: rT.length ? rT.reduce((a, t) => a + Number(t.r), 0) / rT.length : null,
      pct: N.start ? (net / N.start) * 100 : null, days: dayKeys.length, greenDays, bestDay, worstDay: dayNets.length ? Math.min(...dayNets) : null , spark: (() => {
      // running win rate, profit factor and win/loss size day by day through the month, plus each day's result
      const sp = { win: [], pf: [], ratio: [], days: dayNets }; let w = 0, n = 0, gw = 0, gl = 0, nl = 0;
      dayKeys.forEach((d) => { days[d].forEach((t) => { n++; if (t.net > 0) { w++; gw += t.net; } else if (t.net < 0) { nl++; gl -= t.net; } });
        sp.win.push(n ? (w / n) * 100 : 0); if (gl) sp.pf.push(gw / gl); if (w && nl) sp.ratio.push((gw / w) / (gl / nl)); });
      return sp; })() },
    { cur, smooth: require('./overview').smooth });
    // By market: each market's month, tap one to keep only it (tap more to add them), and what the month looks like without the rest
    const symHtml = (() => {
      if (mkts.length < 2) return '';
      const allNet = sum(allTrades), keep = new Set(symOn ? symSel : []);
      const href = (k) => { const n = new Set(keep); if (!symOn) { n.clear(); n.add(k); } else if (n.has(k)) n.delete(k); else n.add(k);
        return `/journal${qs({ sym: n.size && n.size < mkts.length ? [...n].join(',') : '' })}#mk`; };
      const fR = (v) => (v === null ? '—' : `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}R`);
      const gross = mkts.reduce((t, m) => t + Math.abs(m.net), 0) || 1;
      const rows = mkts.map((m) => { const on = !symOn || keep.has(m.key);
        return `<a class="mk-pill ${cls(m.net)}${on ? '' : ' off'}" href="${href(m.key)}" aria-pressed="${symOn && on}" title="${esc(m.syms.join(', '))}">
          <span class="mk-l1"><i class="mk-tick" aria-hidden="true"></i><b>${esc(m.label)}</b><em>${money(m.net, cur)}</em></span>
          <small>${m.n} trade${m.n > 1 ? 's' : ''} · ${Math.round((m.w / m.n) * 100)}% won${m.pf !== null ? ` · PF ${m.pf.toFixed(2)}` : ''}${m.rSum !== null ? ` · ${fR(m.rSum)}` : ''}</small>
          <span class="mk-share" aria-hidden="true"><i style="width:${Math.max(4, Math.round(Math.abs(m.net) / gross * 100))}%"></i></span></a>`; }).join('');
      let foot;
      if (symOn) {
        const kept = sum(trades), diff = kept - allNet;
        foot = `<p class="mk-foot">Only ${esc(mkts.filter((m) => keep.has(m.key)).map((m) => m.label).join(' + '))}: <b class="${cls(kept)}">${money(kept, cur)}</b> in ${trades.length} trade${trades.length > 1 ? 's' : ''}
          · all markets <b class="${cls(allNet)}">${money(allNet, cur)}</b> · <b class="${cls(diff)}">${money(diff, cur)}</b> ${diff >= 0 ? 'better' : 'worse'} without the rest</p>`;
      } else {
        const worst = mkts.slice().sort((a, b) => a.net - b.net)[0];
        foot = worst.net < 0
          ? `<p class="mk-foot">Without <b>${esc(worst.label)}</b> this month: <b class="${cls(allNet - worst.net)}">${money(allNet - worst.net, cur)}</b> instead of <b class="${cls(allNet)}">${money(allNet, cur)}</b></p>`
          : `<p class="mk-foot">Every market is green this month</p>`;
      }
      return `<section class="card mk-card" id="mk">
        <div class="mk-top"><h2>By market</h2>${foot}${symOn ? `<a class="btn small secondary" href="/journal${qs({ sym: '' })}#mk">Show all</a>` : ''}</div>
        <div class="mk-pills">${rows}</div></section>`;
    })();
    // recap: the week of the latest trade, the last session, recent trades
    const recent = latest ? desk.prepRows(db.prepare(`SELECT ${DESK_COLS} FROM journal_trades WHERE ${where} ORDER BY close_time DESC LIMIT 300`).all(...args).reverse()) : [];
    const recapHtml = deskView.recapHtml(desk.recap(recent), { money: (v) => money(v, cur) });
    // prop firm desk: accounts with rules
    const dk = deskCards(u, sel ? (sel.ended ? [] : [sel]) : sc.activeAccts, cur, (a) => `/journal/insights?tab=prop&account=${encodeURIComponent(a.account_number)}`);
    const deskHtml = !sc.activeAccts.length ? '' : dk.some((x) => x.has)
      ? `<section class="desk-row"><div class="row between"><h2>Prop firm desk</h2><a class="small" href="/journal/insights?tab=prop${sel ? '&account=' + encodeURIComponent(sel.account_number) : ''}">All rules ›</a></div><div class="dk-grid">${dk.filter((x) => x.has).map((x) => x.html).join('')}</div></section>`
      : `<p class="small muted desk-hint">Trading a prop firm? <a href="/journal/insights?tab=prop${sel ? '&account=' + encodeURIComponent(sel.account_number) : ''}">Add its rules</a> to see the room left today, the room to max loss and the target on this page.</p>`;

    page(req, res, 'Trade Journal', `
    ${free ? free.strip(u) : ''}
    <div class="row between page-head"><h1>Trade Journal</h1>
      <span class="head-btns"><button type="button" class="small secondary replay-btn" data-replay title="Play the opening animation again">↻ Replay</button><a class="btn small secondary" href="/journal/day">Planner</a><a class="btn small lt-logbtn" href="/journal/log">+ Log trade</a>${accts.length ? `<a class="btn small" href="/journal/report${qs({})}" title="A picture of this month's results to share, like the trade cards">Share report</a>` : ''}
      <button type="button" class="small secondary priv-toggle" aria-pressed="false" title="Hides account numbers, broker servers, your name and the journal key, so you can screenshot this page">Hide private info</button></span></div>
    ${acctBar(req, '/journal', qs, sc, cur)}
    <script src="/logtrade.js" defer></script>

    ${sel && sel.ended ? `<section class="card notice acct-ended">
      <p>${statusTag(sel)} <strong>${sel.removed ? `Account ${esc(sel.account_number)} is no longer on <a href="/dashboard">My Tools</a>.` : `Account ${esc(sel.account_number)} is marked ${esc(STATUS[sel.status].toLowerCase())}.`}</strong>
      Its ${sel.n} trades stay in your journal, calendar and stats (All accounts), from ${fmtDay(sel.first_t)} to ${fmtDay(sel.last_t)}. The Journal EA does not need to stay on it.</p>
      ${sel.removed ? `<form method="post" action="/journal/accounts/${esc(sel.account_number)}/delete" onsubmit="return confirm('Delete all ${sel.n} trades of account ${esc(sel.account_number)}? This cannot be undone.')">
        <button class="small danger">Delete these trades</button></form>` : ''}
    </section>` : ''}

    ${heroHtml}
    <div class="cal-split" id="cal">
      <section class="card">
        <div class="row between cal-head"><h2>${esc(monthName)}${calNote ? `<details class="cal-i"><summary aria-label="About this month">ⓘ</summary><div class="cal-i-pop">${calNote}</div></details>` : ''}</h2>
          <span>${accts.length ? '<span class="cal-unit" role="group" aria-label="Show results in"><button type="button" data-unit="r" aria-pressed="true">R</button><button type="button" data-unit="m" aria-pressed="false">$</button></span>' : ''}<a class="btn small secondary" href="/journal${qs({ month: shift(-1) })}" aria-label="Previous month">‹</a>
          <a class="btn small secondary" href="/journal${qs({ month: shift(1) })}" aria-label="Next month">›</a></span></div>
        ${accts.length ? `<div class="cal-grid cx" data-unit="r">${grid}</div>
        ${wkSums.length ? `<div class="cal-wks cx" data-unit="r">${wkSums.map(([n, l]) => `<div><small>Week ${n}</small><b>${both(l)}</b></div>`).join('')}</div>` : ''}
        <div class="cal-list cx" data-unit="r">${list || '<p class="muted">No trades this month.</p>'}</div>
`
        : '<p class="muted">No trades yet. Connect the Trade Journal from <a href="/dashboard#platforms">My Tools</a>; every trade you close will appear here.</p>'}
      </section>
      <aside class="card day-panel" aria-live="polite">${panels || `<p class="muted">${accts.length ? 'No trades this month. Use ‹ › to change month.' : 'Tap a day to see its trades.'}</p>`}</aside>
    </div>
    ${symHtml}
    <script src="/mkfilter.js"></script>
    <script src="/calendar.js"></script>
    <script src="/hero.js"></script>
    ${recapHtml}
    ${foundHtml}
    ${deskHtml}
    ${sel ? '' : historyCard(sc.removedAccts, qs)}

    ${insightsHtml}

    <section class="card connect-to priv-hide">
      <div><h2>Connect your platform</h2>
      <p class="muted small">Downloads, install steps and your journal key for MT5, NinjaTrader 8 and Quantower are on My Tools.</p></div>
      <span class="ct-logos"><a href="/dashboard?p=mt5#platforms" title="MetaTrader 5"><img src="/platforms/mt5.webp" alt="MetaTrader 5" width="26" height="26"></a><a href="/dashboard?p=nt8#platforms" title="NinjaTrader 8" class="ct-nt"><img src="/platforms/nt8.svg" alt="NinjaTrader 8" width="26" height="26"></a><a href="/dashboard?p=qt#platforms" title="Quantower" class="ct-qt"><img src="/platforms/quantower.svg" alt="Quantower" width="26" height="26"></a></span>
      <a class="btn small" href="/dashboard#key">Journal key and downloads →</a>
    </section>
    <i data-live-end hidden></i>`);
  });

  // ---------- account report: share cards of a whole account (or all accounts) ----------
  // ?period=YYYY-MM (a month) | 30 | 90 | all, ?account= as on the journal. Account numbers are always masked.
  // Share Studio: motion share cards for a trade, day, session, week, month or quarter.
  // The page gets a compact list of recent trades; candles load per trade when a trade card is picked.
  const stock = require('./stock-clips')(app, { requireUser, requireJournal });
  app.get('/journal/studio', requireUser, requireJournal, (req, res) => {
    const u = req.user;
    const { liveAccts, sel, where, args } = scope(req);
    const cur = (sel ? sel.cur : liveAccts[0]?.cur) || '';
    const rows = db.prepare(`SELECT id, symbol, side, lots, entry, exit, open_time, close_time, net, r, risk_pct, pips, pct, manual FROM journal_trades
      WHERE ${where} AND close_time >= date('now', '-400 days') ORDER BY close_time DESC LIMIT 2000`).all(...args);
    const off = u.ny_offset ?? desk.NY_DEFAULT;
    const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
    const trades = prep(rows).map((t) => ({
      id: t.id, s: t.symbol, side: t.side, o: t.open_time, c: t.close_time, net: t.net, r: t.r, pips: num(t.pips), pct: num(t.pct),
      entry: num(t.entry), exit: num(t.exit), lots: num(t.lots), risk: num(t.risk_pct), sess: desk.sessionOf(t, off), m: t.manual ? 1 : 0,
    }));
    // the full Share panel (clip Shuffle, quote, photo, layout, length, GIF, no trade day) is open to every member with the Journal
    const owner = true;
    const json = JSON.stringify({ trades, owner, stock: owner && stock.enabled(), cur, handle: u.card_handle || u.name || '' }).replace(/</g, '\\u003c');
    const acctOpts = [...(liveAccts.length > 1 ? [['', 'All accounts']] : []), ...liveAccts.map((a) => [a.account_number, `Account ••${String(a.account_number).slice(-2)}`])];
    page(req, res, 'Share Studio', `
    <link rel="stylesheet" href="/studio.css">
    <div class="ss">
      <div class="ss-top"><h1 class="ss-title">Share Studio</h1>${acctOpts.length > 1 ? `<form method="get" class="ss-acct"><select name="account" onchange="this.form.requestSubmit ? this.form.requestSubmit() : this.form.submit()" aria-label="Account">${acctOpts.map(([v, l]) => `<option value="${esc(v)}"${(sel ? sel.account_number : '') === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></form>` : ''}</div>
      ${trades.length ? `<nav class="ss-steps" id="steps" aria-label="Steps"></nav><div class="ss-bar"><i id="pb"></i></div>
      <div class="ss-wrap"><canvas id="pv"></canvas><div id="q" class="ss-q" aria-live="polite"></div></div>
      <input type="file" id="own" accept="image/*,video/*" hidden>` : `<p class="muted">No trades in the last year yet. Once the Journal EA sends trades (or you log one), your cards show up here.</p>`}
    </div>
    <script id="studio-data" type="application/json">${json}</script>
    <script src="/cards.js"></script>
    <script src="/video-out.js"></script><script src="/cine-card.js"></script>
    <script src="/save-file.js"></script>
    ${owner ? '<link rel="stylesheet" href="/studio-owner.css"><link rel="stylesheet" href="/gallery.css"><script src="/gallery.js"></script><script src="/studio-owner.js"></script>' : ''}
    <script src="/studio.js"></script>`);
  });

  // closing prices of one trade's saved candles, for the price line on a trade card
  app.get('/journal/studio/line/:id', requireUser, requireJournal, (req, res) => {
    const t = db.prepare('SELECT candles, open_time, close_time FROM journal_trades WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
    if (!t) return res.status(404).json({ closes: [] });
    let k = []; try { k = JSON.parse(t.candles || '[]'); } catch { k = []; }
    const o = Date.parse(String(t.open_time).replace(' ', 'T') + 'Z') / 1000, c = Date.parse(String(t.close_time).replace(' ', 'T') + 'Z') / 1000;
    const closes = k.map((x) => Number(x[4])).filter(Number.isFinite);
    const idx = (ts) => { let best = 0; k.forEach((x, i) => { if (x[0] <= ts) best = i; }); return best; };
    res.json({ closes, iEntry: k.length ? idx(o) : 0, iExit: k.length ? idx(c) : 0 });
  });

  app.get('/journal/report', requireUser, requireJournal, (req, res) => {
    const u = req.user;
    const sc = scope(req);
    const { liveAccts, sel, where, args } = sc;
    const cur = (sel ? sel.cur : liveAccts[0]?.cur) || '';
    const latest = db.prepare(`SELECT MAX(close_time) AS t FROM journal_trades WHERE ${where}`).get(...args).t;
    if (!latest) return res.redirect('/journal');
    const q = String(req.query.period || req.query.month || '');
    const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(q) || ['day', 'week', 'quarter', '30', '90', 'all'].includes(q) ? q : latest.slice(0, 7);
    const isMonth = /^\d{4}-\d\d$/.test(period);
    let from = '', to = '';
    if (isMonth) {
      const [y, m] = period.split('-').map(Number);
      from = period + '-01'; to = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
    } else if (period === 'day') {
      from = latest.slice(0, 10);
    } else if (period === 'week') {   // Monday of the week of the latest trade
      const d0 = new Date(latest.slice(0, 10) + 'T00:00:00Z');
      from = new Date(d0 - ((d0.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
    } else if (period === 'quarter') {
      const y = latest.slice(0, 4), qm = Math.floor((Number(latest.slice(5, 7)) - 1) / 3) * 3 + 1;
      from = `${y}-${String(qm).padStart(2, '0')}-01`;
    } else if (period !== 'all') {
      from = new Date(Date.parse(latest.slice(0, 10) + 'T00:00:00Z') - (Number(period) - 1) * 864e5).toISOString().slice(0, 10);
    }
    const rows = db.prepare(`SELECT ${INS_COLS} FROM journal_trades WHERE ${where}${from ? ' AND close_time >= ?' : ''}${to ? ' AND close_time < ?' : ''} ORDER BY close_time`)
      .all(...args, ...(from ? [from] : []), ...(to ? [to] : []));
    const trades = prep(rows);
    const N = numbers(trades);
    const S = trades.length >= MIN_TRADES ? score(N) : null;

    // per day: money, R and count (for the calendar card)
    const days = {};
    trades.forEach((t) => { const d = t.close_time.slice(0, 10); const x = (days[d] ||= { net: 0, r: 0, n: 0, rn: 0 }); x.net += t.net; x.n++; if (t.r !== null) { x.r += t.r; x.rn++; } });
    const rT = trades.filter((t) => t.r !== null);
    let run = 0, bestRun = 0, lrun = 0, worstRun = 0;
    trades.forEach((t) => { if (t.net > 0) { run++; lrun = 0; } else if (t.net < 0) { lrun++; run = 0; } bestRun = Math.max(bestRun, run); worstRun = Math.max(worstRun, lrun); });
    const step = Math.max(1, Math.ceil(N.equity.length / 240));
    const eq = N.equity.filter((e, i) => i % step === 0 || i === N.equity.length - 1).map((e) => Math.round(e.eq * 100) / 100);
    const dayNets = Object.values(days).map((d) => d.net);
    const symbols = {};
    trades.forEach((t) => { const k = t.symbol; (symbols[k] ||= { n: 0, net: 0 }); symbols[k].n++; symbols[k].net += t.net; });

    const monthName = (ym) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const dd = (x) => new Date(x + 'T00:00:00Z').toLocaleString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const label = isMonth ? monthName(period) : period === 'all' ? 'All time' : period === 'day' ? dd(from)
      : period === 'week' ? `Week of ${dd(from)}` : period === 'quarter' ? `Q${(Number(from.slice(5, 7)) + 2) / 3} ${from.slice(0, 4)}` : `Last ${period} days`;
    const first = trades[0]?.close_time.slice(0, 10) || '', last = trades.at(-1)?.close_time.slice(0, 10) || '';
    const acctName = sel ? `Account ••${String(sel.account_number).slice(-2)}` : liveAccts.length > 1 ? `${liveAccts.length} accounts` : liveAccts[0] ? `Account ••${String(liveAccts[0].account_number).slice(-2)}` : '';
    const data = {
      label, isMonth, month: isMonth ? period : '', from: first, to: last, acct: acctName, cur, handle: u.card_handle || '',
      n: N.n, net: N.net, wins: N.wins, losses: N.losses, winRate: N.winRate, pf: Number.isFinite(N.pf) ? N.pf : (N.pf === Infinity ? 'inf' : null),
      avgW: N.avgW, avgL: N.avgL, start: N.start, maxDD: N.maxDD, maxDDPct: N.maxDDPct,
      totalR: rT.length ? rT.reduce((s, t) => s + t.r, 0) : null, avgR: rT.length ? rT.reduce((s, t) => s + t.r, 0) / rT.length : null,
      bestTradeR: rT.length ? Math.max(...rT.map((t) => t.r)) : null, bestTrade: trades.length ? Math.max(...trades.map((t) => t.net)) : null,
      bestDay: dayNets.length ? Math.max(...dayNets) : null, worstDay: dayNets.length ? Math.min(...dayNets) : null,
      days: N.days, greenDays: N.greenDays, bestRun, worstRun, score: S ? S.total : null, scoreLabel: S ? S.label : '',
      equity: eq, daily: days,
      // where the edge is: sessions in New York time + buys vs sells (big report)
      sessions: desk.timeStats(trades, u.ny_offset ?? desk.NY_DEFAULT).ranked.slice(0, 4).map((x) => ({ k: x.name, n: x.n, net: x.net, win: x.win, avgR: x.avgR })),
      sides: [['Buys', trades.filter((t) => t.side !== 'SELL')], ['Sells', trades.filter((t) => t.side === 'SELL')]].map(([k, l]) => {
        const rl = l.filter((t) => t.r !== null);
        return { k, n: l.length, net: l.reduce((a, t) => a + t.net, 0), win: l.length ? Math.round(l.filter((t) => t.net > 0).length / l.length * 100) : 0, avgR: rl.length ? rl.reduce((a, t) => a + t.r, 0) / rl.length : null };
      }),
      parts: S ? S.parts.map((x) => ({ n: x.name, v: x.v })) : null, weakest: S ? S.weakest.name : '',
      symbols: Object.entries(symbols).sort((a, b) => b[1].n - a[1].n).slice(0, 3).map(([k, v]) => ({ s: k, n: v.n, net: v.net })),
    };
    const json = JSON.stringify(data).replace(/</g, '\\u003c');

    // periods to pick: the last 6 months with trades + ranges
    const months = db.prepare(`SELECT DISTINCT substr(close_time, 1, 7) AS m FROM journal_trades WHERE ${where} ORDER BY m DESC LIMIT 6`).all(...args).map((r) => r.m);
    if (isMonth && !months.includes(period)) months.unshift(period);
    const opts = [...months.map((m) => [m, monthName(m)]), ['day', 'Latest day'], ['week', 'This week'], ['quarter', 'This quarter'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['all', 'All time']];
    const acctOpts = [...(liveAccts.length > 1 ? [['', 'All accounts']] : []), ...liveAccts.map((a) => [a.account_number, `Account ••${String(a.account_number).slice(-2)}`]),
      ...(sel && !liveAccts.includes(sel) ? [[sel.account_number, `Account ••${String(sel.account_number).slice(-2)}`]] : [])];
    const back = `/journal?${new URLSearchParams(Object.entries({ account: sel ? sel.account_number : '', month: isMonth ? period : '' }).filter(([, v]) => v)).toString()}`;

    page(req, res, 'Share report', `
    <div class="row between page-head"><h1>Share report</h1><a class="btn small secondary" href="${back}">‹ Back to journal</a></div>
    <section class="card report-card">
      <p class="muted">Your whole account as two story cards (Instagram, WhatsApp) or one big picture (Discord, X, iPad). Account numbers are never shown.</p>
      <form method="get" action="/journal/report" class="card-controls report-pick">
        <label>Period <select name="period" onchange="this.form.requestSubmit ? this.form.requestSubmit() : this.form.submit()">${opts.map(([k, l]) => `<option value="${esc(k)}"${k === period ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        ${acctOpts.length > 1 ? `<label>Account <select name="account" onchange="this.form.requestSubmit ? this.form.requestSubmit() : this.form.submit()">${acctOpts.map(([k, l]) => `<option value="${esc(k)}"${(sel ? sel.account_number : '') === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>` : sel ? `<input type="hidden" name="account" value="${esc(sel.account_number)}">` : ''}
        <label>Show <select id="rmode">
          <option value="money">Money ($)</option>${N.start ? '<option value="pct">Percent of account</option>' : ''}<option value="r">R only (hide money)</option></select></label>
        <label class="check"><input type="checkbox" id="rkat" checked> KATANA line</label>
        <noscript><button class="small">Show</button></noscript>
      </form>
      ${trades.length ? `<div class="cards">
        <figure><canvas id="r1"></canvas><span class="share-btns"><button type="button" class="small" data-save="r1">Save card 1</button><button type="button" class="small secondary" data-share="r1" hidden>Share</button></span></figure>
        <figure><canvas id="r2"></canvas><span class="share-btns"><button type="button" class="small" data-save="r2">Save card 2</button><button type="button" class="small secondary" data-share="r2" hidden>Share</button></span></figure>
      </div>
      <h2 class="report-big-h">Big report <span class="muted small">one picture, iPad / desktop size (4:3)</span></h2>
      <h2 class="report-big-h">Motion card <span class="muted small">7-second video of this period</span></h2>
      <div class="row motion-card">
        <select id="mv-what" aria-label="What to show"><option value="period">Period total</option>${data.sessions && data.sessions.length ? '<option value="session">Best session</option>' : ''}</select>
        <select id="mv-scene" aria-label="Motion background"><option value="ember">Ember glow</option><option value="bars">Volume bars</option><option value="own">My photo or clip</option></select>
        <select id="mv-size" aria-label="Video size"><option value="story">Story 9:16</option><option value="post">Post 4:5</option></select>
        <input type="file" id="mv-file" accept="image/*,video/*" hidden>
      </div>
      <div class="cards"><figure><canvas id="mv"></canvas><span class="share-btns"><button type="button" class="small" id="mv-rec">Make video</button></span><span class="muted small" id="mv-st" aria-live="polite"></span></figure></div>
      <figure class="report-big"><canvas id="r3"></canvas><span class="share-btns"><button type="button" class="small" data-save="r3">Save big report</button><button type="button" class="small secondary" data-share="r3" hidden>Share</button></span></figure>` : '<p class="muted">No closed trades in this period. Pick another one above.</p>'}
      <p class="muted small">Your handle on the cards: <strong>${esc(u.card_handle || '5abifx.com')}</strong>. Change it on any trade page.</p>
    </section>
    <script id="report-data" type="application/json">${json}</script>
    <script src="/cards.js"></script>
    <script src="/save-file.js"></script>
    <script src="/video-out.js"></script><script src="/motion-card.js"></script>
    <script src="/report.js"></script>`);
  });

  // delete the trades of an account that was removed from My EAs (live accounts are refused)
  app.post('/journal/accounts/:num/delete', requireUser, requireJournal, (req, res) => {
    const num = cleanAccount(req.params.num);
    if (!num || db.prepare('SELECT 1 FROM accounts WHERE user_id = ? AND account_number = ?').get(req.user.id, num)) {
      flash(req, 'error', 'Only trades of removed accounts can be deleted.');
      return res.redirect('/journal');
    }
    const r = db.prepare('DELETE FROM journal_trades WHERE user_id = ? AND account_number = ?').run(req.user.id, num);
    flash(req, 'ok', `Deleted ${r.changes} trade${r.changes === 1 ? '' : 's'} of account ${num}.`);
    res.redirect('/journal');
  });

  // hide / show an account in the journal (its trades stay saved)
  const backTo = (req) => { const b = String(req.query.back || ''); return /^\/journal(\/insights|\/recap|\/desk|\/live)?(\?[\w=&%.-]*)?$/.test(b) ? b : '/journal'; };
  app.post('/journal/accounts/:num/hide', requireUser, requireJournal, (req, res) => {
    const num = cleanAccount(req.params.num);
    if (num && db.prepare('SELECT 1 FROM journal_trades WHERE user_id = ? AND account_number = ? LIMIT 1').get(req.user.id, num)) {
      db.prepare('INSERT OR IGNORE INTO journal_hidden (user_id, account_number) VALUES (?, ?)').run(req.user.id, num);
      flash(req, 'ok', `Account ${num} is hidden. Its trades are kept; tap "Hidden accounts" in the tabs to show it again.`);
    }
    res.redirect(backTo(req));
  });
  app.post('/journal/accounts/:num/show', requireUser, requireJournal, (req, res) => {
    const num = cleanAccount(req.params.num);
    if (num) db.prepare('DELETE FROM journal_hidden WHERE user_id = ? AND account_number = ?').run(req.user.id, num);
    res.redirect(backTo(req));
  });

  // the accounts column's edit panel: own name + icon (any account with trades), and the prop rules (accounts on My Tools)
  app.post('/journal/accounts/:num/meta', requireUser, requireJournal, express.json(), (req, res) => {
    const num = cleanAccount(req.params.num), b = req.body || {};
    if (!num || !db.prepare('SELECT 1 FROM journal_trades WHERE user_id = ? AND account_number = ? LIMIT 1').get(req.user.id, num)) return res.status(404).json({ ok: false, error: 'Account not found.' });
    const nick = String(b.nick || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40), icon = AI.ok(String(b.icon || '')) ? String(b.icon) : '';
    const grp = ACCT_GROUPS[b.grp] ? String(b.grp) : '';
    db.prepare('INSERT INTO journal_acct_meta (user_id, account_number, nick, icon, grp) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id, account_number) DO UPDATE SET nick = excluded.nick, icon = excluded.icon, grp = excluded.grp').run(req.user.id, num, nick, icon, grp);
    const acc = db.prepare('SELECT id FROM accounts WHERE user_id = ? AND account_number = ?').get(req.user.id, num);
    if (acc && b.rules) {
      const p = (v, max) => { const x = Number(String(v ?? '').replace(',', '.').replace('%', '').trim()); return String(v ?? '').trim() && Number.isFinite(x) && x > 0 && x <= max ? x : null; };
      const firm = Object.keys(desk.FIRMS).includes(String(b.firm)) ? String(b.firm) : '';
      db.prepare('UPDATE accounts SET prop_daily = ?, prop_max = ?, prop_target = ?, prop_start = ?, prop_consistency = ?, prop_firm = ? WHERE id = ?')
        .run(p(b.daily, 100), p(b.max, 100), p(b.target, 1000), p(b.start, 1e9), p(b.cons, 100), firm, acc.id);
    }
    res.json({ ok: true });
  });

  // the accounts column's drag and drop: new order + group of the open accounts ({ order: [{ num, grp }] }, top to bottom)
  app.post('/journal/accounts/order', requireUser, requireJournal, express.json(), (req, res) => {
    const list = Array.isArray(req.body?.order) ? req.body.order.slice(0, 500) : [];
    const has = new Set(db.prepare('SELECT DISTINCT account_number FROM journal_trades WHERE user_id = ?').all(req.user.id).map((r) => r.account_number));
    const up = db.prepare('INSERT INTO journal_acct_meta (user_id, account_number, grp, pos) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, account_number) DO UPDATE SET grp = excluded.grp, pos = excluded.pos');
    db.transaction(() => list.forEach((x, i) => {
      const num = cleanAccount(x && x.num); if (!num || !has.has(num)) return;
      up.run(req.user.id, num, ACCT_GROUPS[x.grp] ? String(x.grp) : '', i);
    }))();
    res.json({ ok: true });
  });

  // set how an account ended: active / blown / passed / payout (its trades always stay)
  app.post('/journal/accounts/:num/status', requireUser, requireJournal, (req, res) => {
    const num = cleanAccount(req.params.num), k = String(req.body.status || '');
    if (num && num !== LT.MANUAL && ['active', 'blown', 'passed', 'payout'].includes(k)
      && db.prepare('SELECT 1 FROM journal_trades WHERE user_id = ? AND account_number = ? LIMIT 1').get(req.user.id, num)) {
      if (k === 'active') db.prepare('DELETE FROM journal_acct_status WHERE user_id = ? AND account_number = ?').run(req.user.id, num);
      else db.prepare("INSERT INTO journal_acct_status (user_id, account_number, status) VALUES (?, ?, ?) ON CONFLICT(user_id, account_number) DO UPDATE SET status = excluded.status, set_at = datetime('now')").run(req.user.id, num, k);
      flash(req, 'ok', k === 'active' ? `Account ${num} is active again.` : `Account ${num} marked ${STATUS[k].toLowerCase()}. Its trades stay in your journal and calendar.`);
    }
    res.redirect(backTo(req));
  });

  app.post('/journal/key', requireUser, requireJournal, (req, res) => {
    db.prepare('UPDATE users SET journal_key = ? WHERE id = ?').run(crypto.randomBytes(16).toString('hex'), req.user.id);
    flash(req, 'ok', 'New journal key created. Paste it into the Trade Journal on every platform you use.');
    res.redirect('/dashboard#key');
  });

  // ---------- full Insights page ----------
  // Trader DNA opens first. The period chip shows only where numbers depend on dates (Overview, Time, Habits).
  // With "All accounts", the account type picker (Challenge / Funded / Live / All) narrows every tab to one kind of account.
  const PERIODS = { 30: 'Last 30 days', 90: 'Last 90 days', 365: 'Last 12 months', all: 'All time' };
  const PERIOD_TABS = ['overview', 'markets', 'time', 'habits'];
  app.post('/journal/insights/types', requireUser, requireJournal, (req, res) => {
    const nums = new Set(db.prepare('SELECT DISTINCT account_number FROM journal_trades WHERE user_id = ?').all(req.user.id).map((r) => r.account_number));
    let n = 0;
    Object.entries(req.body || {}).forEach(([k, v]) => { if (k.startsWith('t_') && nums.has(k.slice(2)) && guide.saveType(db, req.user.id, k.slice(2), String(v))) n++; });
    if (n) flash(req, 'ok', 'Account types saved. The Copier uses them too.');
    const b = String(req.body.back || ''); res.redirect(/^\/journal\/insights(\?[\w=&%.-]*)?$/.test(b) ? b : '/journal/insights');
  });
  app.get('/journal/insights', requireUser, requireJournal, (req, res) => {
    const u = req.user;
    const sc0 = scope(req);
    // account type: ?type= picks (and is remembered), else the member's last pick, else all
    const types = guide.typesOf(db, u.id, sc0.liveAccts, LT.MANUAL);
    const qType = String(req.query.type || '');
    if (['ev', 'fu', 'li', 'all'].includes(qType) && qType !== u.ins_type) db.prepare('UPDATE users SET ins_type = ? WHERE id = ?').run(qType, u.id);
    const typeCounts = {};
    sc0.liveAccts.forEach((a) => { typeCounts[types[a.account_number]] = (typeCounts[types[a.account_number]] || 0) + 1; });
    let type = ['ev', 'fu', 'li', 'all'].includes(qType) ? qType : ['ev', 'fu', 'li', 'all'].includes(u.ins_type) ? u.ins_type : 'all';
    if (type !== 'all' && !typeCounts[type]) type = 'all';
    const lensOn = !sc0.sel && sc0.liveAccts.length > 1;
    const sc = { ...sc0 };
    if (lensOn && type !== 'all') {
      const nums = sc0.liveAccts.filter((a) => types[a.account_number] === type).map((a) => a.account_number);
      sc.where = `user_id = ? AND account_number IN (${nums.map(() => '?').join(', ')})`;
      sc.args = [u.id, ...nums];
      sc.liveAccts = sc0.liveAccts.filter((a) => types[a.account_number] === type);
      sc.activeAccts = sc0.activeAccts.filter((a) => types[a.account_number] === type);
    }
    const { liveAccts, sel, where, args } = sc;
    const cur = (sel ? sel.cur : liveAccts[0]?.cur) || '';
    const m = (v) => money(v, cur);
    const period = Object.keys(PERIODS).includes(String(req.query.days)) ? String(req.query.days) : '90';
    const TABS = { dna: 'Trader DNA', overview: 'Overview', markets: 'Markets', story: 'Account story', time: 'Time', habits: 'Habits', prop: 'Prop firm' };
    const tab = Object.keys(TABS).includes(String(req.query.tab)) ? String(req.query.tab) : 'dna';
    const usesPeriod = PERIOD_TABS.includes(tab);
    const latest = db.prepare(`SELECT MAX(close_time) AS t FROM journal_trades WHERE ${where}`).get(...args).t;
    const since = usesPeriod && latest && period !== 'all'
      ? new Date(Date.parse(latest.slice(0, 10) + 'T00:00:00Z') - (Number(period) - 1) * 864e5).toISOString().slice(0, 10) : '';
    const tz = req.query.tz === 'mt5' ? 'mt5' : 'ny';
    const qs = (o) => '?' + new URLSearchParams(Object.entries({ account: sel ? sel.account_number : '', days: period === '90' ? '' : period, tab: tab === 'dna' ? '' : tab, tz: tz === 'mt5' ? 'mt5' : '', ...o }).filter(([, v]) => v)).toString();
    const insHref = (a2) => `/journal/insights${qs({ tab: 'prop', account: a2.account_number })}`;
    const nTrades = latest ? db.prepare(`SELECT COUNT(*) AS n FROM journal_trades WHERE ${where}${since ? ' AND close_time >= ?' : ''}`).get(...args, ...(since ? [since] : [])).n : 0;

    let body = '';
    if (tab === 'dna' && dna) body = dna.tabHtml(req, { sel, where, args, since: '', money: m, back: `/journal/insights${qs({})}` });
    else if (!latest) body = `<section class="card"><p class="muted">No trades yet. Connect the Trade Journal EA on the <a href="/journal">Journal</a> page; insights start after ${MIN_TRADES} closed trades.</p></section>`;
    else if (tab === 'overview') {
      const rows = db.prepare(`SELECT ${INS_COLS} FROM journal_trades WHERE ${where}${since ? ' AND close_time >= ?' : ''} ORDER BY close_time`).all(...args, ...(since ? [since] : []));
      const pr = desk.prepRows(rows);
      const off = u.ny_offset ?? desk.NY_DEFAULT;
      const wiData = JSON.stringify({ cur, ...desk.tagTrades(pr, off) }).replace(/</g, '\\u003c');
      const whatif = `<section class="card wi" id="whatif"><div class="row between"><h2>What if…</h2><button type="button" class="small secondary" data-wi-reset hidden>Reset</button></div>
        <p class="muted small">Switch off a session, a day, a symbol or a side, or cap your trades a day, and see what this period would have looked like. Your journal does not change.</p>
        <div class="wi-body"><div class="wi-ctl"></div><div class="wi-res"></div></div></section>
        <script id="wi-data" type="application/json">${wiData}</script><script src="/whatif.js"></script>`;
      const A = analyze(rows, { money: m, esc });
      // what the money means: challenge fees, payouts, or the live start balance of the accounts in view
      let stake = null;
      const inView = sel ? [sel] : liveAccts;
      const kinds = new Set(inView.map((a) => types[a.account_number]));
      const kind = kinds.size === 1 ? [...kinds][0] : null;
      if (kind) {
        const nums = inView.map((a) => a.account_number);
        let pm = [];
        try { pm = db.prepare(`SELECT kind, amount FROM prop_money WHERE user_id = ? AND account_number IN (${nums.map(() => '?').join(', ')})`).all(u.id, ...nums); } catch (e) { /* no prop money yet */ }
        const avg = (l) => (l.length ? l.reduce((s, x) => s + x.amount, 0) / l.length : 0);
        let unit = 0;
        if (kind === 'ev') unit = avg(pm.filter((x) => x.kind === 'fee' || x.kind === 'reset'));
        else if (kind === 'fu') unit = avg(pm.filter((x) => x.kind === 'payout'));
        else {
          const first = {};
          pr.forEach((t) => { if (!(t.account_number in first) && Number(t.balance_after) > 0) first[t.account_number] = t.balance_after - t.net; });
          unit = Object.values(first).reduce((s, v) => s + v, 0);
        }
        stake = { kind, unit: Math.round(unit * 100) / 100 };
      }
      // same trader, different pressure: every type in "All accounts", over the same period
      let press = null;
      if (!sel && Object.keys(typeCounts).length > 1) {
        const allRows = desk.prepRows(db.prepare(`SELECT ${INS_COLS} FROM journal_trades WHERE ${sc0.where}${since ? ' AND close_time >= ?' : ''} ORDER BY close_time`).all(...sc0.args, ...(since ? [since] : [])));
        const byType = {};
        allRows.forEach((t) => (byType[types[t.account_number]] ||= []).push(t));
        press = guide.pressure(byType);
      }
      const hours = guide.hoursOf(desk.timeStats(desk.prepRows(rows), off).rows);
      body = guide.guideHtml(A, {
        money: m, cur, trades: pr, periodLabel: PERIODS[period], stake, pressure: press, hours, tzName: 'New York time',
        goal: onboard ? onboard.goalHtml(u) : '', itemCard: insightsView.itemCard,
        numsRow: A.locked ? '' : insightsView.numsRow(A.numbers, m, cur), whatif, charts: A.locked ? '' : insightsView.chartsHtml(A, m), extra: LT.insightsHtml(rows, m),
      });
    }
    else if (tab === 'markets') {
      const rows = db.prepare(`SELECT id, symbol, side, net, r, open_time, close_time FROM journal_trades WHERE ${where}${since ? ' AND close_time >= ?' : ''} ORDER BY close_time`).all(...args, ...(since ? [since] : []));
      const off = u.ny_offset ?? desk.NY_DEFAULT;
      body = require('./markets-view').marketsHtml(desk.prepRows(rows), { money: m, cur, periodLabel: PERIODS[period], sessionOf: (t) => desk.sessionOf(t, off) });
    }
    else if (tab === 'story') {
      // Account story: real balance vs the same trades at a steady risk, where it changed, next time, getting better?
      const all = sc0.liveAccts.concat(sel && !sc0.liveAccts.includes(sel) ? [sel] : []);
      const nums = all.map((a) => a.account_number);
      const byA = {};
      db.prepare(`SELECT ${INS_COLS}, risk_money FROM journal_trades WHERE user_id = ? AND account_number IN (${nums.map(() => '?').join(', ') || "''"}) ORDER BY close_time`)
        .all(u.id, ...nums).forEach((t) => (byA[t.account_number] ||= []).push(t));
      const lim = Object.fromEntries(db.prepare(`SELECT account_number, ${PROP_COLS} FROM accounts WHERE user_id = ?`).all(u.id).map((a) => [a.account_number, limitsOf(a)]));
      const storyFor = (a) => { const L = lim[a.account_number] || {}; return story.storyOf(byA[a.account_number] || [], { start: L.start, max: L.max, target: L.target, status: a.status, sessionOf: (t) => desk.sessionOf(t, u.ny_offset ?? desk.NY_DEFAULT) }); };
      const one = sel || (liveAccts.length === 1 ? liveAccts[0] : null);
      const S = one ? storyFor(one) : null;
      if (one && S) {
        // getting better: account by account (oldest first); one account only -> week by week
        let G = null, by = 'account';
        const older = all.filter((a) => (byA[a.account_number] || []).length >= 5).sort((a, b) => String(a.first_t).localeCompare(String(b.first_t)));
        if (older.length >= 2) {
          G = story.progress(older.map((a) => { const s2 = a === one ? S : storyFor(a); return { label: acctLabel(a), firm: a.broker || '', plat: a.platform === 'NinjaTrader' ? 'NT8' : a.platform || '', status: a.status || '', cur: a === one, pts: s2 ? s2.pts : [] }; }));
        } else {
          by = 'week';
          const wk = {};
          S.pts.forEach((p) => { const d = new Date(p.day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); (wk[d.toISOString().slice(0, 10)] ||= []).push(p); });
          G = story.progress(Object.keys(wk).sort().map((k) => ({ label: new Date(k + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }), pts: wk[k] })));
        }
        const HAB = { revenge: 'revenge', size_up: 'size_up', overtrade: 'overtrade' };
        const byId = Object.fromEntries((byA[one.account_number] || []).map((t) => [t.id, t]));
        const tradeRow = (id, why) => (byId[id] ? TR.row(byId[id], { money: m, extra: () => why.map((w) => `<span class="tl-tag plan">${esc(w)}</span>`).join('') }) : '');
        const crowd = S.main ? { ...(patterns.causeStats(db, S.main.key) || {}), line: S.main.key === 'overtrade' ? patterns.dayLine(db) : null } : null;
        body = storyView.storyHtml(S, { crowd, name: platTag(one) + acctLabel(one), status: one.status, money: m, cur, tradeRow, dayLabelOf: (d) => TR.dayLabel(d), progress: storyView.progressHtml(G, { by, key: S.main ? S.main.key : '' }), planHref: (k) => (HAB[k] ? `/journal/day?habit=${HAB[k]}` : '/journal/day') });
      } else if (one) body = `<section class="card"><p class="muted">This account needs ${story.MIN} trades for its story.</p></section>`;
      else body = storyView.pickHtml(liveAccts.map((a) => ({ a, S: storyFor(a), name: platTag(a) + acctLabel(a), status: a.status })).filter((x) => x.S), { href: (a) => `/journal/insights${qs({ account: a.account_number })}`, money: m });
    }
    else if (tab === 'time' || tab === 'habits') {
      const dr = desk.prepRows(db.prepare(`SELECT ${DESK_COLS} FROM journal_trades WHERE ${where}${since ? ' AND close_time >= ?' : ''} ORDER BY close_time`).all(...args, ...(since ? [since] : [])));
      const off = tz === 'mt5' ? 0 : (u.ny_offset ?? desk.NY_DEFAULT);
      const offsetForm = `<div class="tz-pick"><a href="/journal/insights${qs({ tz: '' })}"${tz === 'ny' ? ' class="on"' : ''}>New York</a><a href="/journal/insights${qs({ tz: 'mt5' })}"${tz === 'mt5' ? ' class="on"' : ''}>MT5 time</a>
        <form method="post" action="/journal/settings/ny-offset" class="tz-off"><input type="hidden" name="back" value="/journal/insights${esc(qs({}))}"><label>MT5 = NY +<input name="offset" type="number" min="-12" max="14" value="${u.ny_offset ?? desk.NY_DEFAULT}"> h</label><button class="small secondary">Save</button></form></div>`;
      body = tab === 'time'
        ? deskView.timeHtml(desk.timeStats(dr, off), { data: JSON.stringify({ cur, ...desk.tagTrades(dr, off) }).replace(/</g, '\\u003c'), money: m, offsetForm, tzName: tz === 'mt5' ? 'MT5 server time' : 'New York time', shift: tz === 'mt5' ? (u.ny_offset ?? desk.NY_DEFAULT) : 0, candle: desk.candleStats(dr), nyOff: u.ny_offset ?? desk.NY_DEFAULT })
        : dr.length ? deskView.habitsHtml(desk.habits(dr), { money: (v) => money(v, cur === 'USD' ? 'USD' : '') }) : '<section class="card"><p class="muted">No trades in this period.</p></section>';
    } else {
      // prop firm: one account in full (desk + history + rules form), or a card per account
      if (sel && !sel.ended) {
        const acc = db.prepare(`SELECT ${PROP_COLS} FROM accounts WHERE user_id = ? AND account_number = ?`).get(u.id, sel.account_number);
        const L = limitsOf(acc);
        const card = deskCards(u, [sel], cur, () => '')[0];
        const P = propGuard(db.prepare(`SELECT ${INS_COLS} FROM journal_trades WHERE user_id = ? AND account_number = ? ORDER BY close_time`).all(u.id, sel.account_number), L, { money: m });
        body = `<div class="dk-detail"><section class="card"><h2>Today</h2>${card.has ? card.html : '<p class="muted small">Add the rules on the right to see the room left today, the room to max loss and the target.</p>'}</section>
          <section class="card"><h2>Your firm's rules</h2>${deskView.deskForm(sel.account_number, L)}</section></div>
          ${P && !P.error ? insightsView.propHtml(P, sel.account_number, L).replace(/<details[\s\S]*<\/details>/, '') : ''}`;
      } else if (sc.activeAccts.length) {
        const dk = deskCards(u, sc.activeAccts, cur, insHref);
        body = `<p class="muted small">Pick an account above to type or change its rules.</p><div class="dk-grid">${dk.map((x) => x.html).join('')}</div>`;
      } else body = '<section class="card"><p class="muted">No live accounts. Add one on My Tools.</p></section>';
    }
    const tabsNav = `<nav class="ins-tabs" aria-label="Insights">${Object.entries(TABS).map(([k, l]) => `<a href="/journal/insights${qs({ tab: k === 'dna' ? '' : k })}"${k === tab ? ' class="on" aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
    const what = sel ? '' : lensOn && type !== 'all' ? `${guide.TYPES[type]} accounts` : liveAccts.length > 1 ? 'All accounts' : '';
    const periodBar = `<link rel="stylesheet" href="/insights-guide.css"><div class="ig-bar"><span class="muted small">${[what, usesPeriod ? `${nTrades} trades` : ''].filter(Boolean).join(' · ')}</span>
      ${usesPeriod ? `<label class="ig-period"><select aria-label="Period" onchange="location.href=this.value">${Object.entries(PERIODS).map(([k, l]) => `<option value="/journal/insights${esc(qs({ days: k === '90' ? '' : k }))}"${k === period ? ' selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}</div>`;
    const lens = lensOn ? guide.lensHtml({ accts: sc0.liveAccts, types, type, href: (k) => `/journal/insights${qs({ type: k })}`, back: `/journal/insights${qs({})}`, label: (a) => platTag(a) + acctLabel(a) }) : '';
    page(req, res, 'Insights', `
    <div class="row between page-head"><h1>Insights</h1>
      <span class="head-btns">${latest ? `<a class="btn small" href="/journal/report?${new URLSearchParams(Object.entries({ account: sel ? sel.account_number : '', period: period === '365' ? 'all' : period }).filter(([, v]) => v)).toString()}">Share report</a>` : ''}
      <button type="button" class="small secondary priv-toggle" aria-pressed="false" title="Hides account numbers, broker servers and your name, so you can screenshot this page">Hide private info</button></span></div>
    ${acctBar(req, '/journal/insights', qs, sc0, cur)}
    ${lens}
    ${tabsNav}
    ${periodBar}
    ${body}`);
  });

  // the Desk: mistake forecast, today's rules, day map, next trade check, you vs your rules
  // second-screen live view (src/live.js); before /journal/:id
  require('./propbook')(app, { db, page, flash, requireUser, requireJournal, cleanAccount, scope, money, statusTag, acctLabel, platTag, LT });   // Prop accounts: costs, payouts, blown vs paid out
  require('./recap')(app, { db, page, requireUser, requireJournal, scope, money, priv });   // Monthly recap (Wrapped style); its "ready" notice lives in the bell inbox (src/inbox.js)
  require('./live')(app, { db, page, requireUser, requireJournal, scope, acctBar, desk, prep, DESK_COLS, PROP_COLS, limitsOf, hasJournal: syncOk });

  app.get('/journal/desk', requireUser, requireJournal, (req, res) => {
    const u = req.user;
    const sc = scope(req);
    const { liveAccts, sel, where, args } = sc;
    const cur = (sel ? sel.cur : liveAccts[0]?.cur) || '';
    const m = (v) => money(v, cur);
    const qs = (o) => '?' + new URLSearchParams(Object.entries({ account: sel ? sel.account_number : '', ...o }).filter(([, v]) => v)).toString();
    const off = u.ny_offset ?? desk.NY_DEFAULT;
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date()).map((x) => [x.type, x.value]));
    const nyNow = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
    const rows = db.prepare(`SELECT ${INS_COLS} FROM journal_trades WHERE ${where} ORDER BY close_time`).all(...args);
    const A = rows.length >= MIN_TRADES ? analyze(rows, { money: m, esc }) : { items: [] };
    // prop firm numbers when one live account is in view and it has rules
    const one = sel && !sel.ended ? sel : !sel && sc.activeAccts.length === 1 ? sc.activeAccts[0] : null;
    let prop = null;
    if (one) {
      const acc = db.prepare(`SELECT ${PROP_COLS} FROM accounts WHERE user_id = ? AND account_number = ?`).get(u.id, one.account_number);
      if (acc) {
        const dr = desk.prepRows(db.prepare(`SELECT ${DESK_COLS} FROM journal_trades WHERE user_id = ? AND account_number = ? ORDER BY close_time`).all(u.id, one.account_number));
        const D = desk.desk(dr, limitsOf(acc), desk.serverToday(off));
        if (D && !D.error) prop = D;
      }
    }
    const T = terminal.build(prep(rows), { offset: off, todayNy: new Date(nyNow).toISOString().slice(0, 10), nowMin: (+p.hour % 24) * 60 + +p.minute,
      nowBroker: nyNow + off * 3600e3, prop, leaks: A.items, money: m });
    const N = T.locked ? null : news.catalysts(db, prep(rows), { offset: off });
    // most traded instruments of the last 90 days, for the live chart
    const cnt = {}; const since90 = rows.length ? rows[rows.length - 1].close_time.slice(0, 10) : '';
    const cut = since90 ? new Date(Date.parse(since90 + 'T00:00:00Z') - 89 * 864e5).toISOString().slice(0, 10) : '';
    rows.forEach((t) => { if (t.close_time >= cut) cnt[t.symbol] = (cnt[t.symbol] || 0) + 1; });
    const topSyms = Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([sym, n]) => ({ sym, n }));
    // COT report for the markets this trader uses (all their trades, most traded first)
    const allCnt = {}; rows.forEach((t) => { allCnt[t.symbol] = (allCnt[t.symbol] || 0) + 1; });
    const cotHtml = cot.html(cot.forTrader(db, [...topSyms.map((x) => x.sym), ...Object.entries(allCnt).sort((a, b) => b[1] - a[1]).map(([k]) => k)]));
    // CME volume + open interest ("where big money stepped in"): students and admins only (owner, 2026-12-11)
    const bmOk = !!(u.is_admin || u.student || u.mentor_plan);
    const bmHtml = bmOk ? cmeoi.html(cmeoi.marketsFor(db, [...topSyms.map((x) => x.sym), ...Object.keys(allCnt)]).map((k) => cmeoi.snapshot(db, k))) : '';
    // graphite overview on top: balance, account cards, month chart, weekday, recent, sessions, days traded
    const ovAccts = (sel ? [sel] : liveAccts).map((a) => {
      const manual = a.account_number === LT.MANUAL;
      const lb = manual ? null : db.prepare('SELECT balance_after FROM journal_trades WHERE user_id = ? AND account_number = ? AND balance_after IS NOT NULL ORDER BY close_time DESC LIMIT 1').get(u.id, a.account_number);
      const short = manual ? 'Manual' : priv(esc(a.broker ? String(a.broker).split(/[-\s]/)[0] : 'Account'), `••${esc(String(a.account_number).slice(-2))}`);
      return { account_number: a.account_number, broker: a.broker, manual, balance: lb ? Number(lb.balance_after) : NaN, short,
        label: manual ? 'Manual trades' : priv(`${esc(a.broker ? String(a.broker).split(/[-\s]/)[0] : 'Account')} ••${esc(String(a.account_number).slice(-2))}`, maskNum(a.account_number)),
        href: `/journal/desk?account=${encodeURIComponent(a.account_number)}` };
    });
    const plainMoney = (v) => `${v < 0 ? '−' : ''}${cur === 'USD' || !cur ? '$' : ''}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur && cur !== 'USD' ? ' ' + esc(cur) : ''}`;
    const ovHtml = overview.html(prep(rows), ovAccts, { today: desk.serverToday(off), cur, money: m, plain: plainMoney, sessionOf: (t) => desk.sessionOf(t, off) });
    // P&L calendar card: every trading day of the account(s) in view, with the session split (public/pnlcal.js)
    const pcDays = {};
    prep(rows).forEach((t) => {
      const k = String(t.close_time || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
      const r = pcDays[k] || (pcDays[k] = [0, 0, 0, 0, 0]), v = Number(t.net) || 0, ses = desk.sessionOf(t, off);
      r[0] += v; r[1] += 1; r[ses === 'Asia' ? 2 : ses === 'London' ? 3 : 4] += v;
    });
    Object.values(pcDays).forEach((r) => { for (let i = 0; i < 5; i++) if (i !== 1) r[i] = Math.round(r[i] * 100) / 100; });
    const pcHtml = rows.length ? `<section class="pc" data-no-ig data-days="${esc(JSON.stringify(pcDays))}" data-cur="${esc(cur || 'USD')}" data-today="${esc(desk.serverToday(off))}">
      <div class="pc-head"><div><div class="pc-lbl">P&amp;L</div><div class="pc-l2"><b class="pc-tot"></b><span class="pc-sub"></span></div></div>
        <div class="pc-ctl"><span class="pc-sw"><button type="button" data-v="-1" aria-label="Bigger view">‹</button><span class="pc-vn">Year</span><button type="button" data-v="1" aria-label="Closer view">›</button></span>
        <span class="pc-sw o"><button type="button" data-s="-1" aria-label="Earlier">‹</button><span class="pc-dn"></span><button type="button" data-s="1" aria-label="Later">›</button></span></div></div>
      <div class="pc-body"></div></section><script src="/pnlcal.js"></script>` : '';
    page(req, res, 'Desk', `
    <div class="row between page-head"><h1>Desk</h1>
      <span class="head-btns"><button type="button" class="small secondary replay-btn" data-replay title="Play the opening animation again">↻ Replay</button><button type="button" class="small secondary priv-toggle" aria-pressed="false" title="Hides account numbers, broker servers and your name, so you can screenshot this page">Hide private info</button></span></div>
    ${acctBar(req, '/journal/desk', qs, sc, cur)}
    ${pcHtml}
    ${ovHtml}
    <script src="/hero.js"></script>
    <h2 class="ov-sec">Today's desk</h2>
    ${terminalView.html(T, { news: N, money: m, cur, market: topSyms, acctNote: one ? (prop ? 'Prop firm rules included' : 'Add firm rules in Insights › Prop firm to include them') : 'All accounts' })}
    ${bmHtml}
    ${macro.html(macro.snapshot(db))}
    ${cotHtml}
    <i data-live-end hidden></i>`);
  });

  // owner: load CME now (waits up to ~60 s for the newest days)
  app.post('/journal/desk/cme-fetch', requireUser, async (req, res) => {
    if (!req.user.is_admin) return res.status(403).send('Owner only');
    let n = 0;
    try { n = await Promise.race([cmeoi.refresh(db, { gap: 800 }), new Promise((r) => setTimeout(() => r(-1), 60000))]); } catch (e) { /* shown in status */ }
    const st = cmeoi.status();
    flash(req, n > 0 ? 'ok' : 'error', n > 0 ? `Loaded ${n} day(s) from CME.` : n < 0 ? 'Still loading in the background, check again in a minute.' : `CME gave no data. ${st.lastErr || ''}`);
    res.redirect('/admin/cme');
  });

  // the owner's "Send CME data" bookmark posts here from cmegroup.com (CME blocks this server, not the owner's browser).
  // No login cookie comes with a cross-site post, so the owner's private key in the bookmark is the check.
  app.post('/api/cme-push', (req, res) => {
    if (!cmeoi.keyOk(db, req.body && req.body.key)) return res.status(403).send('Wrong key. Drag the Send CME data button from your Desk to your bookmarks again.');
    let n = 0;
    try { n = cmeoi.takePush(db, JSON.parse(String(req.body.data || '{}'))); } catch (e) { n = 0; }
    if (n) cmeoi.refresh(db, { cme: false }).catch(() => {});
    page(req, res, 'CME data', `<div class="card" style="max-width:520px;margin:40px auto"><h2>${n ? `Saved ${n} days of CME data` : 'No CME data came through'}</h2>
      <p class="muted">${n ? 'Gold, silver, Nasdaq, S&amp;P, oil and Bitcoin volume and open interest are on your Desk now.' : 'Open a cmegroup.com page, wait for it to load, then click the bookmark again. If CME asks you to confirm you are human, do that first.'}</p>
      <p><a class="btn" href="/admin/cme">Back to CME data</a></p></div>`);
  });

  // Owner > CME data: status, the Send CME data bookmark, paste box (kept off the Desk, owner records videos there)
  app.get('/admin/cme', requireUser, (req, res) => {
    if (!req.user.is_admin) return res.status(403).send('Owner only');
    page(req, res, 'CME data', cmeoi.ownerPage(db, cmeoi.bookmarklet(`https://${req.get('host')}`, cmeoi.pushKey(db))));
  });

  // CME volume + open interest by hand, only if CME stops answering the server (owner)
  app.post('/journal/desk/cme-paste', requireUser, (req, res) => {
    if (!req.user.is_admin) return res.status(403).send('Owner only');
    const n = cmeoi.paste(db, String(req.body.prod || '').toUpperCase(), String(req.body.rows || '').slice(0, 90000));
    if (n) cmeoi.refresh(db, { cme: false }).catch(() => {});
    flash(req, n ? 'ok' : 'error', n ? `Saved ${n} day${n === 1 ? '' : 's'}.` : 'No days found. One per line: date volume open-interest.');
    res.redirect('/admin/cme');
  });

  // prop firm rules of one account (percent of the start balance)
  app.post('/journal/insights/limits', requireUser, requireJournal, (req, res) => {
    const num = cleanAccount(req.body.account);
    const acc = num && db.prepare('SELECT id FROM accounts WHERE user_id = ? AND account_number = ?').get(req.user.id, num);
    if (!acc) { flash(req, 'error', 'Pick one of your accounts first.'); return res.redirect('/journal/insights'); }
    const p = (v, max) => { const x = Number(String(v ?? '').replace(',', '.').replace('%', '').trim()); return String(v ?? '').trim() && Number.isFinite(x) && x > 0 && x <= max ? x : null; };
    const firm = Object.keys(desk.FIRMS).includes(String(req.body.firm)) ? String(req.body.firm) : '';
    db.prepare('UPDATE accounts SET prop_daily = ?, prop_max = ?, prop_target = ?, prop_start = ?, prop_consistency = ?, prop_firm = ? WHERE id = ?')
      .run(p(req.body.daily, 100), p(req.body.max, 100), p(req.body.target, 1000), p(req.body.start, 1e9), p(req.body.consistency, 100), firm, acc.id);
    flash(req, 'ok', 'Prop firm rules saved.');
    res.redirect(`/journal/insights?tab=prop&account=${encodeURIComponent(num)}`);
  });

  // hours between New York time and the trader's MT5 server clock (Time tab)
  app.post('/journal/settings/ny-offset', requireUser, requireJournal, (req, res) => {
    const n = Math.round(Number(req.body.offset));
    if (Number.isFinite(n) && n >= -12 && n <= 14) db.prepare('UPDATE users SET ny_offset = ? WHERE id = ?').run(n, req.user.id);
    const back = String(req.body.back || '');
    res.redirect(back.startsWith('/journal/insights') ? back : '/journal/insights?tab=time');
  });

  // ---------- trade plans: written before the trade, matched to it when it opens on MT5 ----------
  const num = (v) => { const n = Number(String(v ?? '').replace(',', '.').trim()); return Number.isFinite(n) ? n : NaN; };
  // GET /journal/plan (the trade plan form) lives in src/planner.js
  app.post('/journal/plan', requireUser, requireJournal, (req, res) => {
    const u = req.user, b = req.body || {};
    const side = b.side === 'SELL' ? 'SELL' : 'BUY', dir = side === 'SELL' ? -1 : 1;
    const entry = num(b.entry), sl = num(b.sl), tp = num(b.tp), risk = num(b.risk_pct);
    const symbol = String(b.symbol || '').trim().toUpperCase().replace(/[^A-Z0-9._#-]/g, '').slice(0, 20);
    const bad = !symbol ? 'Type the pair.' : !(entry > 0 && sl > 0 && tp > 0) ? 'Type the entry, stop-loss and target prices.'
      : (entry - sl) * dir <= 0 ? `The stop-loss must be ${side === 'BUY' ? 'below' : 'above'} the entry for a ${side === 'BUY' ? 'buy' : 'sell'}.`
        : (tp - entry) * dir <= 0 ? `The target must be ${side === 'BUY' ? 'above' : 'below'} the entry for a ${side === 'BUY' ? 'buy' : 'sell'}.`
          : !(risk > 0 && risk <= 10) ? 'Risk % must be between 0.01 and 10.' : '';
    if (bad) { flash(req, 'error', bad); return res.redirect('/journal/plan'); }
    const acct = db.prepare('SELECT account_number FROM accounts WHERE user_id = ? AND account_number = ?').get(u.id, String(b.account || ''));
    const bal = acct ? db.prepare('SELECT balance_after FROM journal_trades WHERE user_id = ? AND account_number = ? AND balance_after IS NOT NULL ORDER BY close_time DESC LIMIT 1').get(u.id, acct.account_number)?.balance_after ?? null : null;
    const checks = [].concat(b.checks || []).filter((c) => TP.CHECKS.some(([k]) => k === c));
    db.prepare(`INSERT INTO trade_plans (user_id, account_number, symbol, side, entry, sl, tp, risk_pct, risk_money, balance, setup, checks, reason, plan_time)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(u.id, acct ? acct.account_number : '', symbol, side, entry, sl, tp, risk,
      bal ? Math.round(bal * risk) / 100 : null, bal, TP.setupText(b), JSON.stringify(checks),
      String(b.reason || '').trim().slice(0, 600), TP.brokerNow(u.ny_offset ?? desk.NY_DEFAULT));
    flash(req, 'ok', `Plan saved. Open the ${symbol} ${side === 'BUY' ? 'buy' : 'sell'} on MT5 within 4 hours and the journal links it to this plan.`);
    res.redirect('/journal/day');
  });

  // setup tags on a saved plan (KATANA plans arrive with the shape and level Compass saw; add the rest here)
  app.get('/journal/plan/:id/tags', requireUser, requireJournal, (req, res) => {
    const p = db.prepare('SELECT * FROM trade_plans WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
    if (!p) return res.redirect('/journal/day');
    page(req, res, 'Setup tags', `
    <div class="row between page-head"><h1>Setup tags</h1><a class="small" href="/journal/day">← Planner</a></div>
    <form method="post" action="/journal/plan/${p.id}/tags" class="card plan-form tp-tagcard">
      <p class="muted small">${esc(p.symbol)} ${p.side === 'BUY' ? 'buy' : 'sell'} · entry ${p.entry} · stop ${p.sl} · target ${p.tp}${p.source === 'katana' ? ' · from KATANA' : ''}</p>
      ${tagForm(p.setup)}
      <button>Save tags</button>
    </form>
    <script src="/plan.js"></script>`);
  });
  app.post('/journal/plan/:id/tags', requireUser, requireJournal, (req, res) => {
    const p = db.prepare('SELECT id, trade_id FROM trade_plans WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
    if (p) {
      const st = TP.setupText(req.body || {});
      db.prepare('UPDATE trade_plans SET setup = ? WHERE id = ?').run(st, p.id);
      flash(req, 'ok', 'Tags saved.');
    }
    res.redirect('/journal/day');
  });

  app.post('/journal/plan/:id/delete', requireUser, requireJournal, (req, res) => {
    db.prepare("DELETE FROM trade_plans WHERE id = ? AND user_id = ? AND status = 'open'").run(req.params.id, req.user.id);
    res.redirect('/journal/day');
  });

  require('./compass-score').routes(app, { db, page, flash, requireUser, requireJournal, money });   // /journal/compass (admin): Compass NT signals scorecard

  const getTrade = (req) => db.prepare('SELECT * FROM journal_trades WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);

  const LTR = LT.routes(app, { db, page, flash, requireUser, requireJournal, money, free });
  require('./csv')(app, { db, page, flash, requireUser, requireJournal, free });   // CSV export / import, delete my account

  app.get('/journal/:id', requireUser, requireJournal, (req, res) => {
    const t = getTrade(req);
    if (!t) return res.status(404).send('Not found');
    const d = t.digits ?? 5;
    const fx = (v) => (v === null || v === undefined ? '' : Number(v).toFixed(d));
    const card = {
      handle: req.user.card_handle || '', symbol: t.symbol, side: t.side, lots: t.lots === null ? '' : t.lots.toFixed(2),
      entry: fx(t.entry), exit: fx(t.exit), sl: fx(t.sl), tp: fx(t.tp),
      pnl: t.net, pct: t.pct, pips: t.pips, r: t.r, open: t.open_time, close: t.close_time,
      setup: t.setup, risk: t.risk_pct === null ? '' : t.risk_pct.toFixed(1), ticket: t.position_id, tf: t.tf,
      partials: JSON.parse(t.partials || '[]'), candles: JSON.parse(t.candles || '[]'),
    };
    const json = JSON.stringify(card).replace(/</g, '\\u003c');
    const partials = card.partials;
    TP.match(db, req.user);
    const plan = db.prepare("SELECT * FROM trade_plans WHERE trade_id = ? AND user_id = ? AND status = 'matched'").get(t.id, req.user.id);
    let planHtml = '<p class="muted small plan-none" data-tab="chart"><span class="ptag no">No plan</span> <a href="/journal/plan">Plan your next trade</a></p>';
    if (plan) {
      const c = TP.compare(plan, t);
      const ck = JSON.parse(plan.checks || '[]');
      const cost = (r) => (r.cost && r.cost > 0 ? `<em class="${r.kind === 'left' ? 'left' : 'risk'}">${r.kind === 'left' ? `${money(r.cost, t.currency).replace(/^[+]/, '')} left` : `+${money(r.cost, t.currency).replace(/^[+]/, '')} risk`}</em>` : '');
      planHtml = `<section class="card pvr" data-tab="chart">
        <div class="row between"><h2>Plan vs result</h2><span class="pvr-score"><span class="pips">${c.rows.map((r) => `<i class="${r.ok ? 'ok' : ''}"></i>`).join('')}</span><b>${c.followed}/${c.total}</b> kept</span></div>
        <div class="pvr-split">
          <div class="pvr-chart">${TP.chartSvg(plan, t)}<p class="small muted"><i class="k-pl"></i>Plan <i class="k-ac"></i>What you did</p></div>
          <ul class="pvr-rows">${c.rows.map((r) => `<li class="${r.ok ? 'ok' : 'bad'}"><i>${r.ok ? '✓' : '!'}</i><span><b>${r.label}</b><small>${esc(r.detail)}</small></span>${cost(r)}</li>`).join('')}</ul>
        </div>
        <div class="pvr-foot">
          <span>Result <b class="${cls(t.net)}">${money(t.net, t.currency)}</b></span>
          ${c.planPays ? `<span>Plan target <b>${money(c.planPays, t.currency)}</b></span>` : ''}
          <span class="muted">${plan.setup ? esc(plan.setup) + ' · ' : ''}${ck.length ? ck.map((k) => `✓ ${esc((TP.CHECKS.find((x) => x[0] === k) || [k, k])[1])}`).join('  ') : ''}</span>
        </div>
        ${plan.reason ? `<p class="pvr-why">“${esc(plan.reason)}”</p>` : ''}
      </section>`;
    }

    const offR = req.user.ny_offset ?? desk.NY_DEFAULT;
    const hist = db.prepare('SELECT net, r, grade, rating FROM journal_trades WHERE user_id = ? AND symbol = ? AND id != ? ORDER BY close_time DESC LIMIT 500').all(req.user.id, t.symbol, t.id);
    const setups = db.prepare("SELECT setup, COUNT(*) n FROM journal_trades WHERE user_id = ? AND setup IS NOT NULL AND setup != '' GROUP BY lower(setup) ORDER BY n DESC LIMIT 6").all(req.user.id).map((x) => x.setup);
    let session = '';
    try { session = desk.sessionOf(t, offR); } catch (e) { session = ''; }
    const reviewHtml = RV.html(t, { money, setups, R: RV.recap(t, { hist, session, planCheck: plan ? (() => { const c = TP.compare(plan, t); return { followed: c.followed, total: c.total }; })() : null }) });
    page(req, res, `${t.symbol} ${t.side}`, `
    <link rel="stylesheet" href="/studio.css">
    <p><a href="/journal">← All trades</a></p>
    <h1>${esc(t.symbol)} ${esc(t.side)} <span class="${cls(t.net)}">${money(t.net, t.currency)}</span></h1>
    ${t.still_open ? '<p class="muted small">Partial booked: this is the profit taken so far. The rest of the position is still running and updates here when it closes.</p>' : ''}
    <p class="muted"><span class="priv"><span class="priv-real">Account ${esc(t.account_number)} · position ${esc(t.position_id)}</span><span class="priv-mask">Account ••${esc(String(t.account_number).slice(-2))}</span></span> · ${fmtDate(t.open_time)} → ${fmtDate(t.close_time)} (broker time)${t.manual ? '' : ` · ${esc(t.platform || 'MT5')}`}</p>

    <nav class="ttabs" id="ttabs" aria-label="Trade page">
      <button type="button" data-go="chart" aria-pressed="true">Chart</button><button type="button" data-go="review" aria-pressed="false">Review${LT.gradeOf(t) ? ` · ${esc(LT.gradeOf(t))}` : ''}</button><button type="button" data-go="share" aria-pressed="false">Share</button>
    </nav>

    ${t.manual && !card.candles.length ? `<section class="card" data-tab="chart"><div class="row between"><h2>Logged by hand</h2><span class="muted small">No chart: the Journal EA did not see this trade</span></div>
      <dl class="tv-kv lt-mkv"><div><dt>Entry</dt><dd>${fx(t.entry) || '-'}</dd></div><div><dt>Stop loss</dt><dd class="neg">${fx(t.sl) || '-'}</dd></div><div><dt>Take profit</dt><dd class="pos">${fx(t.tp) || '-'}</dd></div><div><dt>Exit</dt><dd>${fx(t.exit) || '-'}</dd></div><div><dt>Result</dt><dd class="${cls(t.net)}">${money(t.net, t.currency)}${t.r !== null && t.r !== undefined ? ` · ${t.r >= 0 ? '+' : '−'}${Math.abs(t.r).toFixed(2)}R` : ''}</dd></div><div><dt>Lots</dt><dd>${t.lots ?? '-'}</dd></div></dl></section>` : `<section class="card tv-card" id="tv" data-tab="chart">
      <div class="row between"><h2>Trade replay</h2><span class="muted small">${esc(t.tf || '')} candles saved by the Journal EA</span></div>
      <div class="tv-grid">
        <div class="tv-main">
          <div class="tv-chart" id="tv-chart"></div>
          <div class="tv-ctrl" id="tv-ctrl"><button type="button" class="small" id="tv-play" aria-pressed="false">▶ Replay</button>
            <input type="range" id="tv-pos" min="1" max="2" value="2" aria-label="Replay position">
            <span class="seg tv-spd" id="tv-spd"><button type="button" data-s="1" aria-pressed="false">1×</button><button type="button" data-s="4" aria-pressed="true">4×</button><button type="button" data-s="10" aria-pressed="false">10×</button></span></div>
          <p class="tv-story" id="tv-story" aria-live="polite"></p>
          <a class="small muted tv-credit" href="https://www.tradingview.com/" target="_blank" rel="noopener">Charting by TradingView</a>
        </div>
        <dl class="tv-kv">
          <div><dt>Entry</dt><dd>${fx(t.entry) || '-'}</dd></div>
          <div><dt>Stop loss</dt><dd class="neg">${fx(t.sl) || '-'}</dd></div>
          <div><dt>Take profit</dt><dd class="pos">${fx(t.tp) || '-'}</dd></div>
          <div><dt>Exit</dt><dd>${fx(t.exit) || '-'}</dd></div>
          <div><dt>Result</dt><dd class="${cls(t.net)}">${money(t.net, t.currency)}${t.r !== null && t.r !== undefined ? ` · ${t.r >= 0 ? '+' : '−'}${Math.abs(t.r).toFixed(2)}R` : ''}</dd></div>
          <div><dt>Held</dt><dd>${(() => { const m = Math.round((Date.parse(String(t.close_time).replace(' ', 'T') + 'Z') - Date.parse(String(t.open_time).replace(' ', 'T') + 'Z')) / 60000); return Number.isFinite(m) ? (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`) : '-'; })()}</dd></div>
          <div><dt>Lots</dt><dd>${t.lots ?? '-'}</dd></div>
        </dl>
      </div>
      <script type="application/json" id="tv-data">${JSON.stringify({ candles: card.candles, r: t.r, entry: t.entry, exit: t.exit, sl: t.sl, tp: t.tp, side: t.side, open: t.open_time, close: t.close_time, digits: d, partials: card.partials }).replace(/</g, '\\u003c')}</script>
      <script src="/vendor/lightweight-charts.js"></script>
      <script src="/replay.js"></script>
    </section>`}

    ${planHtml}
    ${t.signal ? require('./compass-score').whyCard(t) : ''}

    <section class="card" data-tab="chart">
      <details class="tdet"${t.r === null && t.entry !== null ? ' open' : ''}><summary><h2>All trade details</h2><span class="muted small">costs, best and worst move, partials, original stop</span></summary>
      <table><tbody>
        <tr><th>Entry</th><td>${fx(t.entry)}</td><th>Exit</th><td>${fx(t.exit)}</td></tr>
        <tr><th>Stop loss</th><td>${fx(t.sl) || '-'}${t.sl_edited ? ' <span class="muted">(edited)</span>' : ''}</td><th>Take profit</th><td>${fx(t.tp) || '-'}</td></tr>
        <tr><th>Lots</th><td>${t.lots ?? '-'}</td><th>Pips</th><td>${t.pips ?? '-'}</td></tr>
        <tr><th>R multiple</th><td>${t.r === null ? '-' : t.r.toFixed(2)}</td><th>Risk</th><td>${t.risk_pct === null ? '-' : t.risk_pct.toFixed(2) + '%'}</td></tr>
        <tr><th>Gross / costs</th><td>${money(t.profit)} / ${money((t.commission || 0) + (t.swap || 0))}</td><th>Best / worst move</th><td>${fx(t.mfe) || '-'} / ${fx(t.mae) || '-'}</td></tr>
        <tr><th>Magic / comment</th><td>${t.magic ?? '-'} ${esc(t.comment)}</td><th>Partial closes</th><td>${partials.length ? partials.map((p) => `${p.lots} @ ${fx(p.price)}`).join('<br>') : 'none'}</td></tr>
      </tbody></table>
      ${t.r === null && t.entry !== null ? `<p class="muted">${t.sl !== null && (t.side === 'BUY' ? t.sl >= t.entry : t.sl <= t.entry)
        ? 'The stop shown is at break-even or in profit, so it was moved before the journal saw your first stop. Type your original stop-loss to get R and risk %.'
        : 'No stop-loss was recorded. Type the stop-loss you used to get R and risk %.'}</p>` : ''}
      <form method="post" action="/journal/${t.id}/sl" class="inline-form">
        <label>Original stop-loss <input name="sl" inputmode="decimal" placeholder="${t.side === 'BUY' ? 'below' : 'above'} entry ${fx(t.entry)}" value="${t.sl_edited ? fx(t.sl) : ''}" required></label>
        <button class="secondary small">Save stop</button>
      </form>
      </details>
    </section>

    ${reviewHtml}

    <div data-tab="review">${mentorBox ? mentorBox(req, t) : ''}</div>

    <section class="ss tsh" id="share" data-tab="share">
      <nav class="ss-steps" id="tsteps" aria-label="Steps"></nav><div class="ss-bar"><i id="tpb"></i></div>
      <div class="ss-wrap">
        <div class="tsh-pv"><canvas id="mv" class="tsh-cv"></canvas><canvas id="c1" class="tsh-cv" hidden></canvas><canvas id="c2" class="tsh-cv" hidden></canvas>${req.user.is_admin ? '<canvas id="ov" class="tsh-cv overlay" hidden></canvas>' : ''}
          <a class="tsh-studio" href="/journal/studio">Share a whole day, week or month in Share Studio →</a></div>
        <div id="tq" class="ss-q" aria-live="polite"></div>
      </div>
      <input type="file" id="tfile" accept="image/*,video/*" hidden>${req.user.is_admin ? '<input type="file" id="tovfile" accept="image/*" hidden>' : ''}
      ${req.app.locals.affTradeBox ? `<div id="taff" class="tsh-aff" hidden>${req.app.locals.affTradeBox(req.user, t)}</div>` : ''}
    </section>

    ${req.user.is_admin ? '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Serif+Display:ital@0;1&family=Montserrat:wght@500;600&display=swap">' : ''}
    <script id="trade-data" type="application/json">${json}</script>
    <script src="/cards.js"></script>
    <script src="/save-file.js"></script>
    <script src="/video-out.js"></script><script src="/motion-card.js"></script>
    ${req.user.is_admin ? '<script src="/overlay.js"></script>' : ''}
    <script src="/journal.js"></script>
    <script src="/trade-tabs.js"></script>`);
  });

  app.post('/journal/handle', requireUser, requireJournal, (req, res) => {
    db.prepare('UPDATE users SET card_handle = ? WHERE id = ?').run(String(req.body.card_handle || '').trim().slice(0, 40), req.user.id);
    res.redirect(`/journal/${Number(req.body.back) || ''}`);
  });

  // The trader corrects the stop-loss (e.g. moved to break-even before the EA saw it).
  // R = net result / money lost at the typed stop (src/rcalc.js), like the EA sends it.
  app.post('/journal/:id/sl', requireUser, requireJournal, (req, res) => {
    const t = getTrade(req);
    if (!t) return res.status(404).send('Not found');
    const sl = Number(String(req.body.sl || '').replace(',', '.').trim());
    const buy = t.side === 'BUY';
    if (!Number.isFinite(sl) || sl <= 0 || t.entry === null || (buy ? sl >= t.entry : sl <= t.entry)) {
      flash(req, 'error', `The original stop must be ${buy ? 'below' : 'above'} the entry price ${t.entry}.`);
      return res.redirect(`/journal/${t.id}`);
    }
    // same R as the Journal EA: net result (after commission and swap) / money lost at this stop
    const R0 = rFromStop(t, sl);
    const r = R0 ? R0.r : null, riskMoney = R0 ? R0.riskMoney : null;
    const startBal = t.balance_after !== null && t.net !== null ? t.balance_after - t.net : null;
    const riskPct = riskMoney && startBal > 0 ? (riskMoney / startBal) * 100 : null;
    db.prepare(`UPDATE journal_trades SET sl = ?, r = ?, risk_money = ?, risk_pct = ?, sl_edited = 1, updated_at = datetime('now')
      WHERE id = ? AND user_id = ?`).run(sl, r, riskMoney, riskPct, t.id, req.user.id);
    flash(req, 'ok', r === null ? 'Stop-loss saved.' : `Stop-loss saved. This trade is ${r >= 0 ? '+' : '−'}${Math.abs(r).toFixed(2)}R.`);
    res.redirect(`/journal/${t.id}`);
  });

  app.post('/journal/:id', requireUser, requireJournal, (req, res) => {
    const t = getTrade(req);
    if (!t) return res.status(404).send('Not found');
    const R = LT.parse(req.body || {}, t);
    db.prepare(`UPDATE journal_trades SET setup = ?, emotion = ?, mistakes = ?, notes = ?, rating = ?, grade = ?, followed = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(R.setup, R.emotion, R.mistakes, R.notes, R.rating, R.grade, R.followed, t.id);
    if (req.body.next === 'tag') { flash(req, 'ok', `${t.symbol} tagged.`); return res.redirect('/journal/tag'); }
    flash(req, 'ok', 'Review saved.');
    res.redirect(`/journal/${t.id}#review`);
  });
};
