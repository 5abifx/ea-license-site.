// Compass Scorecard (/journal/compass, admins only): every signal the 5ABI Auction Compass NT indicator sends to the
// journal (journal_trades.signal = why it was taken), scored in R. Same pieces as the Journal and Desk: the hero,
// the P&L calendar (public/pnlcal.js, in R; Year > Quarter > Month > Week > Day with sessions), the trades list
// (src/trade-rows.js) for the period in view, breakdowns, and the Strategy book (rules + lessons pinned on periods).
const { esc } = require('./views');
const TR = require('./trade-rows');
const desk = require('./desk');

const rx = (v) => `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}R`;
const cls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const parse = (s) => { try { return JSON.parse(s || '{}') || {}; } catch (e) { return {}; } };
const DEFAULT_BOOK = {
  version: '1.0',
  rules: [
    { t: 'Price at a level (VAL, VAH, POC, VWAP, naked POC)', auto: 1, on: 1 },
    { t: 'Other side absorbed or exhausted at the level', auto: 1, on: 1 },
    { t: 'Response candle: volume strength 85 or more', auto: 1, on: 1 },
    { t: 'Trigger candle closes past the test candle within 3 bars', auto: 1, on: 1 },
    { t: 'Target is the next level, at least 0.5R away', auto: 1, on: 1 },
  ],
  lessons: [],
};

function setup(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS compass_book (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')))`);
}
const bookOf = (db, uid) => { const r = db.prepare('SELECT data FROM compass_book WHERE user_id = ?').get(uid); return r ? Object.assign({}, DEFAULT_BOOK, parse(r.data)) : JSON.parse(JSON.stringify(DEFAULT_BOOK)); };
const saveBook = (db, uid, b) => db.prepare(`INSERT INTO compass_book (user_id, data) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')`).run(uid, JSON.stringify(b));
const bump = (v) => { const [a, b] = String(v || '1.0').split('.').map(Number); return `${a || 1}.${(b || 0) + 1}`; };

// "Why it was taken" card on the trade page of a Compass signal
function whyCard(t) {
  const s = parse(t.signal);
  const checks = Array.isArray(s.checks) ? s.checks : [];
  const ev = Array.isArray(s.events) ? s.events : [];
  const evCls = (k) => (k === 'exhaust' || k === 'fade' ? 'warn' : k === 'absorb' ? 'ok' : k === 'exit' ? 'bad' : '');
  return `<link rel="stylesheet" href="/compass-score.css"><section class="card cps-why" data-tab="chart">
    <div class="row between"><h2><span class="cps-id">${esc(s.id || 'A')}</span> Why Compass took it</h2><span class="muted small">${esc(s.level || '')}${s.session ? ' · ' + esc(s.session) : ''} · rules v${esc(s.rules || '1.0')} · ${s.mode === 'history' ? 'History' : 'Live'}</span></div>
    <div class="cps-why-g">
      <ul class="cps-checks">${checks.map((c) => `<li class="${c.ok ? 'ok' : 'no'}"><i>${c.ok ? '✓' : '✕'}</i><span>${esc(c.t)}</span></li>`).join('')}</ul>
      <ol class="cps-tl">${ev.map((e) => `<li class="${evCls(e.kind)}"><time>${esc(e.time || '')}</time><span>${esc(e.text || '')}</span></li>`).join('')}</ol>
    </div></section>`;
}

function routes(app, { db, page, flash, requireUser, requireJournal }) {
  setup(db);
  const admin = (req, res, next) => (req.user && req.user.is_admin ? next() : res.status(404).send('Not found'));

  app.get('/journal/compass', requireUser, requireJournal, admin, (req, res) => {
    const u = req.user, off = u.ny_offset ?? desk.NY_DEFAULT;
    const rows = db.prepare(`SELECT id, account_number, symbol, side, lots, entry, exit, sl, tp, digits, open_time, close_time, net, r, signal
      FROM journal_trades WHERE user_id = ? AND signal IS NOT NULL ORDER BY close_time`).all(u.id);
    const book = bookOf(db, u.id);
    const S = rows.map((t) => {
      const s = parse(t.signal);
      return { ...t, s, R: Number.isFinite(t.r) ? t.r : 0, day: String(t.close_time).slice(0, 10), ses: s.session || desk.sessionOf(t, off) };
    });
    const today = desk.serverToday(off);
    if (!S.length) {
      return page(req, res, 'Compass Scorecard', `<div class="row between page-head"><h1>Compass Scorecard</h1></div>
        <section class="card"><h2>No Compass signals yet</h2><p class="muted">Turn on "Send signals to website" in 5ABI Auction Compass NT (it uses your journal key). Every finished signal shows up here with why it was taken, and the history on your chart is sent once too.</p></section>`);
    }
    // hero numbers (all signals)
    const wins = S.filter((x) => x.R > 0), losses = S.filter((x) => x.R <= 0);
    const gw = wins.reduce((a, x) => a + x.R, 0), gl = -losses.reduce((a, x) => a + x.R, 0), net = gw - gl;
    const wk = {}; S.forEach((x) => { const d = new Date(x.day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); const k = d.toISOString().slice(0, 10); wk[k] = (wk[k] || 0) + x.R; });
    const bestWk = Object.entries(wk).sort((a, b) => b[1] - a[1])[0];
    const live = S.filter((x) => x.s.mode !== 'history');
    let run = 0; const eq = [0, ...S.map((x) => (run += x.R))];
    const mn = Math.min(...eq), mx = Math.max(...eq), sp = mx - mn || 1;
    const line = eq.map((v, i) => `${((i * 1000) / (eq.length - 1)).toFixed(1)},${(10 + (1 - (v - mn) / sp) * 150).toFixed(1)}`).join(' ');
    const first = S[0].day, last = S[S.length - 1].day;
    const stats = [['Win rate', `${Math.round((wins.length / S.length) * 100)}%`], ['Profit factor', gl > 0 ? (gw / gl).toFixed(2) : '∞'], ['Avg per signal', rx(net / S.length)],
      ['Best week', bestWk ? rx(bestWk[1]) : '–'], ['Signals', String(S.length)], ['Live', `${live.length} · ${rx(live.reduce((a, x) => a + x.R, 0))}`]];
    const hero = `<section class="ov-hero cps-hero">
      <svg class="ov-hline${net < 0 ? ' dn' : ''}" viewBox="0 0 1000 170" preserveAspectRatio="none" aria-hidden="true"><path d="M${line.replace(/ /g, ' L')}"/></svg>
      <div class="ov-lbl">Ninja Auction Compass · ${esc(S[S.length - 1].symbol)} · since ${esc(TR.dayLabel(first).split(' · ')[1])}</div>
      <div class="ov-big"><span class="ov-num ${cls(net)}">${rx(net)}</span></div>
      <div class="ov-subl"><span>${wins.length}W / ${losses.length}L</span><span>History <b>${S.length - live.length}</b> · Live <b>${live.length}</b></span><span>Last signal <b>${esc(TR.dayLabel(last, today))}</b></span></div>
      <dl class="ov-hstats">${stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      <div class="ov-btns"><a class="ov-btn o" href="#book">Strategy book</a><a class="ov-btn" href="/journal?account=${encodeURIComponent(S[S.length - 1].account_number)}">Open in Journal</a></div>
    </section>`;
    // calendar data in R: [net, signals, asia, london, newYork]
    const days = {};
    S.forEach((x) => { const r = days[x.day] || (days[x.day] = [0, 0, 0, 0, 0]); r[0] += x.R; r[1] += 1; r[x.ses === 'Asia' ? 2 : x.ses === 'London' ? 3 : 4] += x.R; });
    Object.values(days).forEach((r) => { for (const i of [0, 2, 3, 4]) r[i] = Math.round(r[i] * 10) / 10; });
    const cal = `<section class="pc" data-no-ig data-days="${esc(JSON.stringify(days))}" data-cur="R" data-lbl="Result" data-today="${esc(last)}">
      <div class="pc-head"><div><div class="pc-lbl">Result</div><div class="pc-l2"><b class="pc-tot"></b><span class="pc-sub"></span></div></div>
        <div class="pc-ctl"><span class="pc-sw"><button type="button" data-v="-1" aria-label="Bigger view">‹</button><span class="pc-vn">Year</span><button type="button" data-v="1" aria-label="Closer view">›</button></span>
        <span class="pc-sw o"><button type="button" data-s="-1" aria-label="Earlier">‹</button><span class="pc-dn"></span><button type="button" data-s="1" aria-label="Later">›</button></span></div></div>
      <div class="pc-body"></div></section>`;
    // trades list (all signals, grouped by day; public/compass-score.js shows only the period in view)
    const rowsR = S.map((x) => ({ ...x, net: x.R, lots: 1, setup: `${x.s.level || ''} · ${x.ses}${x.s.mode === 'history' ? ' · history' : ''}` }));
    const byDay = {}; rowsR.forEach((x) => { (byDay[x.day] ||= []).push(x); });
    const list = Object.keys(byDay).sort().reverse().map((d) => {
      const l = byDay[d].slice().reverse(), s = l.reduce((a, x) => a + x.R, 0);
      return `<div class="cps-day" data-d="${d}"><div class="tl-day"><span>${TR.dayLabel(d, today)}</span><b class="tl-pill ${cls(s)}">${rx(s)}</b></div>${l.map((x) => TR.row(x, {
        money: rx, extra: (t) => `<span class="tl-tag cps-tag">${esc(t.s.id || 'A')}</span>`,
      }).replace('<a class="tl-row', `<a data-ses="${esc(x.ses)}" data-r="${x.R}" data-lv="${esc(x.s.level || '')}" data-dir="${x.side}" data-mode="${x.s.mode === 'history' ? 'History' : 'Live'}" data-v="${esc(x.s.rules || '1.0')}" data-wall="${esc(x.s.wall || 'No wall test yet')}" class="tl-row`)).join('')}</div>`;
    }).join('');
    const sesBtns = ['All', 'Asia', 'London', 'New York'].map((k, i) => `<button type="button" data-ses="${k}" aria-pressed="${i === 0}">${k}</button>`).join('');
    const listCard = `<section class="card rc-recent cps-list"><div class="row between"><span class="kicker" id="cpsTitle">Signals</span><span class="cps-seg" role="group" aria-label="Session">${sesBtns}</span></div>
      <p class="cps-sum muted small" id="csSum"></p><div class="tl-list" id="csList">${list}</div><p class="muted small cps-none" hidden>No signals in this period.</p></section>`;
    const brk = (id, title) => `<section class="card cps-brk"><div class="row between"><span class="kicker">${title}</span><span class="muted small cps-per"></span></div><div id="${id}"></div></section>`;
    // Strategy book
    const lessons = (book.lessons || []).slice().reverse();
    const bookHtml = `<h2 class="ov-sec" id="book">Strategy book</h2>
    <div class="cps-book">
      <section class="card"><div class="row between"><span class="kicker">A setup checklist</span><span class="tag">Rules v${esc(book.version)}</span></div>
        <ul class="cps-rules">${book.rules.map((r, i) => `<li class="${r.on ? '' : 'off'}"><span>${esc(r.t)}<small>${r.auto ? 'Checked by Compass' : 'You tick it on the trade page'}</small></span>
          <form method="post" action="/journal/compass/rule" class="inline"><input type="hidden" name="i" value="${i}"><button class="small secondary" name="do" value="toggle">${r.on ? 'On' : 'Off'}</button></form></li>`).join('')}</ul>
        <form method="post" action="/journal/compass/rule" class="cps-add"><input name="t" maxlength="120" placeholder="Add a rule, e.g. No longs below weekly VWAP" aria-label="New rule" required><button class="small" name="do" value="add">Add rule</button></form>
        <p class="muted small">Every change makes a new rules version, so you can compare before and after below.</p></section>
      <section class="card"><div class="row between"><span class="kicker">Lessons</span><span class="muted small">Pinned on a period</span></div>
        ${lessons.length ? lessons.map((l) => `<div class="cps-lesson"><b>${esc(l.p)} <span class="${cls(l.r)}">${l.r !== undefined && l.r !== null ? rx(l.r) : ''}</span></b><p>${esc(l.t)}</p></div>`).join('') : '<p class="muted small">No lessons yet. Open a week, month or quarter in the calendar, then write what you learned from it.</p>'}
        <form method="post" action="/journal/compass/lesson" class="cps-add"><input type="hidden" name="p" id="csLessonP" value=""><input type="hidden" name="r" id="csLessonR" value="">
          <input name="t" maxlength="300" placeholder="Lesson for the period in view" aria-label="Lesson" required><button class="small" id="csLessonB">Pin</button></form>
        <div class="cps-ver"><span class="kicker">Rules versions</span><div id="csVer"></div></div></section>
    </div>`;
    page(req, res, 'Compass Scorecard', `
    <link rel="stylesheet" href="/compass-score.css">
    <div class="row between page-head"><h1>Compass Scorecard</h1><span class="head-btns"><span class="tag">Admin only</span></span></div>
    ${hero}
    ${cal}
    <div class="cps-grid">${listCard}<div class="cps-side">${brk('csLvl', 'By level')}${brk('csSes', 'By session')}${brk('csDir', 'Long vs short · live vs history')}${brk('csWall', 'Walls that session')}</div></div>
    ${bookHtml}
    <script src="/compass-score.js"></script><script src="/pnlcal.js"></script>`);
  });

  app.post('/journal/compass/rule', requireUser, requireJournal, admin, (req, res) => {
    const b = bookOf(db, req.user.id);
    if (req.body.do === 'add' && String(req.body.t || '').trim()) b.rules.push({ t: String(req.body.t).trim().slice(0, 120), auto: 0, on: 1 });
    else if (req.body.do === 'toggle' && b.rules[+req.body.i]) b.rules[+req.body.i].on = b.rules[+req.body.i].on ? 0 : 1;
    else return res.redirect('/journal/compass#book');
    b.version = bump(b.version);
    saveBook(db, req.user.id, b);
    flash(req, 'ok', `Rules saved as v${b.version}.`);
    res.redirect('/journal/compass#book');
  });
  app.post('/journal/compass/lesson', requireUser, requireJournal, admin, (req, res) => {
    const b = bookOf(db, req.user.id), t = String(req.body.t || '').trim();
    if (t) {
      const r = Number(req.body.r);
      (b.lessons ||= []).push({ p: String(req.body.p || 'All signals').slice(0, 40), r: Number.isFinite(r) && String(req.body.r) !== '' ? r : null, t: t.slice(0, 300), at: new Date().toISOString().slice(0, 10) });
      saveBook(db, req.user.id, b);
    }
    res.redirect('/journal/compass#book');
  });
}

module.exports = { routes, whyCard, bookOf, saveBook };
