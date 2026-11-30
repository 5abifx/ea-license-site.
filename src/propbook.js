// Prop accounts (/journal/accounts): money in and out of funded accounts, and what blown accounts did differently.
// - Money: the trader adds what each account cost (fee, reset) and each payout. Totals: spent, paid out, net, return.
// - Blown vs Paid out: the journal trades of accounts marked Blown against those marked Passed / Paid out
//   (status from journal_acct_status, set on the journal page), on risk, size, trades per day, trading after a loss,
//   the day each account blew, rules followed and mistakes. The biggest differences are written as plain lines.
const { esc } = require('./views');

const KINDS = { fee: 'Account fee', reset: 'Reset', payout: 'Payout' };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const avg = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const median = (l) => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// one account's trades (oldest first) -> its numbers
function acctStats(trades) {
  const t = trades.filter((x) => x.close_time);
  if (!t.length) return null;
  const first = t[0];
  const start = first.balance_after != null ? Number(first.balance_after) - Number(first.net || 0) : null;
  const days = {};
  t.forEach((x) => { (days[x.close_time.slice(0, 10)] ||= []).push(x); });
  const dayKeys = Object.keys(days).sort();
  const lots = t.map((x) => Number(x.lots) || 0).filter((v) => v > 0), medLots = median(lots);
  // risk per trade in % of the account: the EA's risk_pct, else money at risk / start balance
  const risk = t.map((x) => (x.risk_pct != null ? Number(x.risk_pct) : x.risk_money != null && start > 0 ? Math.abs(x.risk_money) / start * 100 : null)).filter((v) => v != null && v > 0 && v < 100);
  // trades taken later the same day after a losing trade
  let afterLoss = 0;
  dayKeys.forEach((d) => { let lost = false; days[d].forEach((x) => { if (lost) afterLoss++; if (x.net < 0) lost = true; }); });
  const dayNet = dayKeys.map((d) => days[d].reduce((s, x) => s + (x.net || 0), 0));
  const grossLoss = t.filter((x) => x.net < 0).reduce((s, x) => s - x.net, 0);
  const worstDay = Math.min(0, ...dayNet);
  const wdLoss = {}; dayKeys.forEach((d, i) => { if (dayNet[i] < 0) { const w = new Date(d + 'T00:00:00Z').getUTCDay(); wdLoss[w] = (wdLoss[w] || 0) - dayNet[i]; } });
  const followed = t.filter((x) => x.followed === 0 || x.followed === 1);
  const mistakes = {};
  t.forEach((x) => String(x.mistakes || '').split(/[,;]+/).map((m) => m.trim()).filter(Boolean).forEach((m) => { mistakes[m] = (mistakes[m] || 0) + 1; }));
  const last = dayKeys[dayKeys.length - 1];
  return {
    n: t.length, wins: t.filter((x) => x.net > 0).length, start, net: t.reduce((s, x) => s + (x.net || 0), 0),
    days: dayKeys.length, perDay: t.length / dayKeys.length, maxDay: Math.max(...dayKeys.map((d) => days[d].length)),
    risk: avg(risk), riskMax: risk.length ? Math.max(...risk) : null, noStop: t.filter((x) => !x.sl).length,
    sizeUp: medLots ? t.filter((x) => Number(x.lots) > medLots * 1.5).length : 0,
    afterLoss, worstShare: grossLoss > 0 ? -worstDay / grossLoss : null,
    followedN: followed.length, followedY: followed.filter((x) => x.followed === 1).length, mistakes, wdLoss,
    lastDayN: days[last].length, lastDayNet: dayNet[dayNet.length - 1],
    lastDayShare: grossLoss > 0 && dayNet[dayNet.length - 1] < 0 ? -dayNet[dayNet.length - 1] / grossLoss : null,
    life: Math.round((Date.parse(last) - Date.parse(dayKeys[0])) / 864e5) + 1,
  };
}

// a group of accounts (blown, or passed / paid out) -> the averages we compare
function groupStats(list) {
  const S = list.map(acctStats).filter(Boolean);
  if (!S.length) return null;
  const n = S.reduce((a, s) => a + s.n, 0);
  const pct = (k) => S.reduce((a, s) => a + s[k], 0) / n * 100;
  const mistakes = {}, wd = {};
  S.forEach((s) => { Object.entries(s.mistakes).forEach(([m, c]) => { mistakes[m] = (mistakes[m] || 0) + c; }); Object.entries(s.wdLoss).forEach(([w, v]) => { wd[w] = (wd[w] || 0) + v; }); });
  const topM = Object.entries(mistakes).sort((a, b) => b[1] - a[1])[0];
  const topWd = Object.entries(wd).sort((a, b) => b[1] - a[1])[0];
  const fN = S.reduce((a, s) => a + s.followedN, 0);
  const val = (k) => avg(S.map((s) => s[k]).filter((v) => v != null));
  return {
    accounts: S.length, trades: n, winRate: S.reduce((a, s) => a + s.wins, 0) / n * 100,
    risk: val('risk'), riskMax: val('riskMax'), noStop: pct('noStop'), sizeUp: pct('sizeUp'), afterLoss: pct('afterLoss'),
    perDay: val('perDay'), maxDay: val('maxDay'), worstShare: val('worstShare') == null ? null : val('worstShare') * 100,
    followed: fN ? S.reduce((a, s) => a + s.followedY, 0) / fN * 100 : null,
    topMistake: topM ? { name: topM[0], pct: topM[1] / n * 100 } : null,
    topWeekday: topWd ? DOW[topWd[0]] : null, life: val('life'),
    lastDayN: val('lastDayN'), lastDayShare: val('lastDayShare') == null ? null : val('lastDayShare') * 100,
  };
}

// blown vs worked -> rows for the table + the biggest differences as plain lines
function compare(blownAccts, okAccts) {
  const B = groupStats(blownAccts), W = groupStats(okAccts);
  if (!B || !W) return { B, W, rows: [], lines: [] };
  const f1 = (v) => (v == null ? '—' : v.toFixed(1));
  const f0 = (v) => (v == null ? '—' : Math.round(v) + '%');
  const rows = [
    ['Accounts', B.accounts, W.accounts],
    ['Trades', B.trades, W.trades],
    ['Win rate', f0(B.winRate), f0(W.winRate)],
    ['Risk per trade', B.risk == null ? '—' : B.risk.toFixed(2) + '%', W.risk == null ? '—' : W.risk.toFixed(2) + '%'],
    ['Biggest risk on one trade', B.riskMax == null ? '—' : B.riskMax.toFixed(2) + '%', W.riskMax == null ? '—' : W.riskMax.toFixed(2) + '%'],
    ['Trades with no stop loss', f0(B.noStop), f0(W.noStop)],
    ['Trades sized up (1.5× usual lots)', f0(B.sizeUp), f0(W.sizeUp)],
    ['Trades taken after a loss, same day', f0(B.afterLoss), f0(W.afterLoss)],
    ['Trades per day', f1(B.perDay), f1(W.perDay)],
    ['Most trades in one day', f1(B.maxDay), f1(W.maxDay)],
    ['Worst day, share of all losses', f0(B.worstShare), f0(W.worstShare)],
    ['Plan followed', f0(B.followed), f0(W.followed)],
    ['Days the account lasted', B.life == null ? '—' : Math.round(B.life), W.life == null ? '—' : Math.round(W.life)],
    ['Weekday that lost the most', B.topWeekday || '—', W.topWeekday || '—'],
  ];
  // each candidate: how much worse the blown accounts were (ratio or points), and the line to show
  const c = [];
  const ratio = (b, w) => (b != null && w != null && w > 0 ? b / w : null);
  const r1 = ratio(B.risk, W.risk);
  if (r1 && r1 >= 1.3) c.push([r1, `Risk: blown accounts risked <b>${B.risk.toFixed(2)}%</b> a trade, paid-out ones <b>${W.risk.toFixed(2)}%</b>. Keep risk at the paid-out size.`]);
  const r2 = ratio(B.perDay, W.perDay);
  if (r2 && r2 >= 1.3) c.push([r2, `Overtrading: <b>${B.perDay.toFixed(1)}</b> trades a day on blown accounts against <b>${W.perDay.toFixed(1)}</b>. Set a max trades per day.`]);
  if (B.afterLoss - W.afterLoss >= 8) c.push([1 + (B.afterLoss - W.afterLoss) / 25, `After a loss: <b>${Math.round(B.afterLoss)}%</b> of blown-account trades came after a losing trade that day (<b>${Math.round(W.afterLoss)}%</b> on paid-out). Stop for the day after a loss.`]);
  if (B.sizeUp - W.sizeUp >= 5) c.push([1 + (B.sizeUp - W.sizeUp) / 20, `Size: <b>${Math.round(B.sizeUp)}%</b> of blown-account trades were 1.5× your usual lots (<b>${Math.round(W.sizeUp)}%</b> on paid-out). Same size on every trade.`]);
  if (B.noStop - W.noStop >= 5) c.push([1 + (B.noStop - W.noStop) / 20, `No stop: <b>${Math.round(B.noStop)}%</b> of blown-account trades had no stop loss (<b>${Math.round(W.noStop)}%</b> on paid-out).`]);
  if (B.worstShare != null && W.worstShare != null && B.worstShare - W.worstShare >= 10) c.push([1 + (B.worstShare - W.worstShare) / 30, `One bad day: the worst day did <b>${Math.round(B.worstShare)}%</b> of the damage on blown accounts (<b>${Math.round(W.worstShare)}%</b> on paid-out). A daily loss limit would have saved them.`]);
  if (B.lastDayN != null && W.perDay && B.lastDayN >= W.perDay * 1.5) c.push([B.lastDayN / W.perDay, `The day they blew: <b>${B.lastDayN.toFixed(1)}</b> trades on average, your paid-out normal is <b>${W.perDay.toFixed(1)}</b>.`]);
  if (B.followed != null && W.followed != null && W.followed - B.followed >= 10) c.push([1 + (W.followed - B.followed) / 25, `Plan: you followed it on <b>${Math.round(B.followed)}%</b> of blown-account trades, <b>${Math.round(W.followed)}%</b> on paid-out.`]);
  if (W.winRate - B.winRate >= 8) c.push([1 + (W.winRate - B.winRate) / 40, `Win rate: <b>${Math.round(B.winRate)}%</b> on blown accounts, <b>${Math.round(W.winRate)}%</b> on paid-out. The setups taken were not the same quality.`]);
  if (B.topMistake && B.topMistake.pct >= 10) c.push([1.1, `Most common mistake on blown accounts: <b>${esc(B.topMistake.name)}</b> (${Math.round(B.topMistake.pct)}% of trades).`]);
  if (B.topWeekday) c.push([1.01, `<b>${B.topWeekday}</b> lost the most on blown accounts${W.topWeekday && W.topWeekday !== B.topWeekday ? ` (on paid-out it was ${W.topWeekday})` : ''}.`]);
  const lines = c.sort((a, b) => b[0] - a[0]).slice(0, 5).map((x) => x[1]);
  // mirror chart rows: label, blown value, worked value, unit, true when a higher number is worse
  const mirror = [
    ['Risk per trade', B.risk, W.risk, '%', true, 2],
    ['Trades a day', B.perDay, W.perDay, '', true, 1],
    ['Trades after a loss', B.afterLoss, W.afterLoss, '%', true, 0],
    ['No stop loss', B.noStop, W.noStop, '%', true, 0],
    ['Bigger lots', B.sizeUp, W.sizeUp, '%', true, 0],
    ['Worst day share', B.worstShare, W.worstShare, '%', true, 0],
    ['Win rate', B.winRate, W.winRate, '%', false, 0],
    ['Plan followed', B.followed, W.followed, '%', false, 0],
  ].filter((r) => r[1] != null && r[2] != null && (r[1] > 0 || r[2] > 0));
  return { B, W, rows, lines, mirror };
}


const DAY = 864e5;
const tOf = (d) => Date.parse(String(d).slice(0, 10) + 'T00:00:00Z');
// one account's balance path as % of its start: [{t, p}]
function eqPath(trades) {
  const t = trades.filter((x) => x.close_time);
  if (!t.length) return [];
  const st = acctStats(t), start = st && st.start > 0 ? st.start : null;
  let run = 0;
  return t.map((x) => { run += Number(x.net) || 0; return { t: Date.parse(x.close_time.replace(' ', 'T') + (x.close_time.length <= 16 ? ':00Z' : 'Z')) || tOf(x.close_time), p: start ? (x.balance_after != null ? (Number(x.balance_after) - start) / start * 100 : run / start * 100) : null, m: run }; });
}

const PV = require('./propbook-view');

module.exports = function registerPropbook(app, { db, page, flash, requireUser, requireJournal, cleanAccount, scope, money, statusTag, acctLabel, platTag, LT }) {
  db.exec(`CREATE TABLE IF NOT EXISTS prop_money (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id        INTEGER NOT NULL,
    account_number TEXT NOT NULL,
    kind           TEXT NOT NULL,
    amount         REAL NOT NULL,
    day            TEXT NOT NULL,
    note           TEXT NOT NULL DEFAULT '',
    created_at     TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.exec('CREATE INDEX IF NOT EXISTS prop_money_user ON prop_money (user_id, account_number)');
  const usd = (v) => money(v, 'USD');
  const cls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const fmtDay = (d) => (d ? new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');
  const TCOLS = 'account_number, lots, sl, net, risk_pct, risk_money, balance_after, close_time, followed, mistakes';
  const shortName = (a) => (a.money_only ? `<span class="priv"><span class="priv-real">${esc(a.account_number)}</span><span class="priv-mask">Account ••${esc(String(a.account_number).slice(-2))}</span></span>`
    : `<span class="priv"><span class="priv-real">${esc(a.broker ? String(a.broker).split(/[-\s]/)[0] : 'Account')} ${esc(a.account_number)}</span><span class="priv-mask">${esc(a.broker ? String(a.broker).split(/[-\s]/)[0] : 'Account')} ••${esc(String(a.account_number).slice(-2))}</span></span>`);

  app.get('/journal/accounts', requireUser, requireJournal, (req, res) => {
    const u = req.user;
    const { accts } = scope(req);
    const list = accts.filter((a) => a.account_number !== LT.MANUAL);
    const entries = db.prepare('SELECT * FROM prop_money WHERE user_id = ? ORDER BY day DESC, id DESC').all(u.id);
    const byAcct = {};
    entries.forEach((e) => { (byAcct[e.account_number] ||= []).push(e); });
    // accounts that only have money entries (bought, never journaled) get a row too
    const known = new Set(list.map((a) => a.account_number));
    const extra = Object.keys(byAcct).filter((n) => !known.has(n)).map((n) => ({ account_number: n, n: 0, net: 0, status: 'active', ended: false, money_only: true }));
    const rows = [...list, ...extra];
    const spent = entries.filter((e) => e.kind !== 'payout').reduce((s, e) => s + e.amount, 0);
    const paid = entries.filter((e) => e.kind === 'payout').reduce((s, e) => s + e.amount, 0);
    const nPay = entries.filter((e) => e.kind === 'payout').length;
    const count = (k) => rows.filter((a) => a.status === k).length;
    const blownN = count('blown'), passedN = count('passed'), payoutN = count('payout');
    const decided = blownN + passedN + payoutN;

    // blown vs worked
    const tradesOf = (a) => (a.trades ||= db.prepare(`SELECT ${TCOLS} FROM journal_trades WHERE user_id = ? AND account_number = ? ORDER BY close_time`).all(u.id, a.account_number));
    list.forEach((a) => { a.eq = eqPath(tradesOf(a)); });
    const blownL = list.filter((a) => a.status === 'blown'), okL = list.filter((a) => a.status === 'passed' || a.status === 'payout');
    const C = compare(blownL.map(tradesOf), okL.map(tradesOf));
    list.forEach((a) => { const st = acctStats(a.trades); a.start = st && st.start > 0 ? st.start : null; });
    const payOf = (a) => (byAcct[a.account_number] || []).filter((x) => x.kind === 'payout').reduce((s, x) => s + x.amount, 0);
    const counts = { all: rows.length, blown: blownN, passed: passedN, payout: payoutN, decided, ok: passedN + payoutN };
    // order: active first, then newest ended
    const ord = [...rows].sort((a, b) => (b.status === 'active') - (a.status === 'active') || String(b.last_t || '').localeCompare(String(a.last_t || '')));
    const tl = [...rows].filter((a) => a.first_t).sort((a, b) => String(a.first_t).localeCompare(String(b.first_t)));
    const hero = PV.heroHtml({ spent, paid, nFee: entries.filter((e) => e.kind === 'fee').length, nReset: entries.filter((e) => e.kind === 'reset').length, nPay, counts, money: usd });
    const cards = PV.cardsHtml(ord, { money: usd, payOf });
    const journey = PV.journeyHtml(tl, entries, { money: usd, counts, payOf });
    const vs = C.B && C.W ? PV.versusHtml(C, blownL)
      : `<section class="pv-vs pq"><div class="pq-h"><div><small class="pq-k">Blown vs paid out</small><h2>Why accounts blew</h2><p>Mark at least one account <b>Blown</b> and one <b>Passed</b> or <b>Paid out</b> (on the journal, under the account tabs). Then this compares how you traded on each side.</p></div></div></section>`;

    const acctOpts = rows.map((a) => `<option value="${esc(a.account_number)}">${esc(a.broker || '')}</option>`).join('');
    const rowHtml = rows.map((a) => {
      const e = byAcct[a.account_number] || [];
      if (!e.length) return '';
      const name = `<span class="priv"><span class="priv-real">${esc(a.broker ? String(a.broker).split(/[-\s]/)[0] + ' ' : '')}${esc(a.account_number)}</span><span class="priv-mask">Account ••${esc(String(a.account_number).slice(-2))}</span></span>`;
      return `<div class="pv-mrow"><div class="pv-mrow-h"><span class="pv-dot" style="background:${PV.COL[a.status] || PV.COL.active}"></span><b>${name}</b></div>
        <table class="pb-e"><tbody>${e.map((x) => `<tr><td class="muted">${fmtDay(x.day)}</td><td>${KINDS[x.kind]}${x.note ? ` <span class="muted small">· ${esc(x.note)}</span>` : ''}</td>
          <td class="right ${x.kind === 'payout' ? 'pos' : 'neg'}">${usd(x.kind === 'payout' ? x.amount : -x.amount)}</td>
          <td class="right"><form method="post" action="/journal/accounts/money/${x.id}/delete" class="inline"><button class="small secondary pv-del" aria-label="Remove">✕</button></form></td></tr>`).join('')}</tbody></table></div>`;
    }).join('');

    page(req, res, 'Prop accounts', `
    <div class="row between page-head"><h1>Prop accounts</h1>
      <span class="head-btns"><a class="btn small" href="#pv-money">+ Fee or payout</a><button type="button" class="small secondary priv-toggle" aria-pressed="false">Hide private info</button></span></div>
    <div class="pv">
    ${hero}
    ${rows.length ? cards : ''}
    ${journey}
    ${vs}
    <section class="pv-money" id="pv-money"><div class="pv-sec-h"><h2>Fees and payouts</h2><p>Add what each account cost and every payout. Totals at the top update by themselves.</p></div>
      <form method="post" action="/journal/accounts/money" class="pb-add">
        <label>Account<input name="account" list="pb-accts" required maxlength="40" placeholder="Account number"></label>
        <datalist id="pb-accts">${acctOpts}</datalist>
        <label>What<select name="kind">${Object.entries(KINDS).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
        <label>Amount (USD)<input name="amount" type="number" step="0.01" min="0.01" required placeholder="99"></label>
        <label>Date<input name="day" type="date" value="${new Date().toISOString().slice(0, 10)}" required></label>
        <label class="pb-note">Note<input name="note" maxlength="60" placeholder="e.g. FundedNext 25k Stellar"></label>
        <button class="small">Add</button>
      </form>
      ${rowHtml ? `<div class="pv-mlist">${rowHtml}</div>` : ''}
    </section>
    </div>`);
  });

  app.post('/journal/accounts/money', requireUser, requireJournal, (req, res) => {
    const num = cleanAccount(req.body.account), kind = String(req.body.kind || ''), amount = Math.round(Number(req.body.amount) * 100) / 100;
    const day = /^\d{4}-\d{2}-\d{2}$/.test(req.body.day || '') ? req.body.day : new Date().toISOString().slice(0, 10);
    if (!num || !KINDS[kind] || !(amount > 0 && amount < 1e7)) { flash(req, 'error', 'Pick an account, what it was and an amount.'); return res.redirect('/journal/accounts'); }
    db.prepare('INSERT INTO prop_money (user_id, account_number, kind, amount, day, note) VALUES (?, ?, ?, ?, ?, ?)')
      .run(req.user.id, num, kind, amount, day, String(req.body.note || '').trim().slice(0, 60));
    if (kind === 'payout' && !db.prepare('SELECT 1 FROM journal_acct_status WHERE user_id = ? AND account_number = ?').get(req.user.id, num)
      && db.prepare('SELECT 1 FROM journal_trades WHERE user_id = ? AND account_number = ? LIMIT 1').get(req.user.id, num)) {
      db.prepare("INSERT INTO journal_acct_status (user_id, account_number, status) VALUES (?, ?, 'payout')").run(req.user.id, num);   // a payout marks the account Paid out
    }
    flash(req, 'ok', `${KINDS[kind]} of $${amount.toFixed(2)} added to account ${num}.`);
    res.redirect('/journal/accounts');
  });
  app.post('/journal/accounts/money/:id/delete', requireUser, requireJournal, (req, res) => {
    db.prepare('DELETE FROM prop_money WHERE id = ? AND user_id = ?').run(Number(req.params.id) || 0, req.user.id);
    res.redirect('/journal/accounts');
  });
};
module.exports.compare = compare;

