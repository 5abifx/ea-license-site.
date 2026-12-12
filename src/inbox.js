// Notifications inbox: a bell beside What's new in the top bar (src/views.js appShell) opens one panel with three tabs:
//   For you   - the latest monthly recap (until watched), today's trades waiting for a tag, an unfinished Log-trade draft
//               (the draft lives on this device, so public/inbox.js adds it from localStorage)
//   What's new - the latest update lines (same rows as /whats-new)
//   Replays   - past monthly recaps, watched or not
// Nothing pops up on the pages any more: the bell shows a number instead. A recap is "watched" for the member's account
// (notice_seen), on every device, as soon as its page opens (src/recap.js) or when they press Dismiss.
const { esc } = require('./views');

let ready = false;
const db = () => {
  const d = require('./db').db;
  if (!ready) {
    d.exec(`CREATE TABLE IF NOT EXISTS notice_seen (user_id INTEGER NOT NULL, key TEXT NOT NULL, seen_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, key))`);
    ready = true;
  }
  return d;
};
const KEY = /^(recap:\d{4}-\d\d|newsweek:\d{4}-\d\d-\d\d)$/;
const seen = (uid, key) => { if (KEY.test(key)) db().prepare('INSERT OR IGNORE INTO notice_seen (user_id, key) VALUES (?, ?)').run(uid, key); };
const thisMonth = () => new Date().toISOString().slice(0, 7);
const monthName = (ym, month = 'long') => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1)).toLocaleString('en-US', { month, year: month === 'long' ? undefined : 'numeric', timeZone: 'UTC' });
const svg = (d, s = 15) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

// what the bell holds for this member
function items(req, u) {
  const out = { recap: null, replays: [], tag: 0, news: { week: null, next: null } };
  const d = db();
  // red-news reminders (src/newsalerts.js): the week's summary until dismissed, and the next red release within 3 hours
  try {
    const nk = new Set(d.prepare("SELECT key FROM notice_seen WHERE user_id = ? AND key LIKE 'newsweek:%'").all(u.id).map((r) => r.key));
    out.news = require('./newsalerts').inboxItems(u, nk);
  } catch (e) { /* no calendar yet */ }
  if (!req.hasJournal) return out;
  const mine = 'user_id = ? AND account_number IN (SELECT account_number FROM accounts WHERE user_id = ?)';
  const months = d.prepare(`SELECT substr(close_time, 1, 7) AS ym, COUNT(*) AS n, SUM(net) AS net FROM journal_trades
    WHERE ${mine} AND close_time >= ? AND close_time < ? GROUP BY ym ORDER BY ym DESC`)
    .all(u.id, u.id, new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 7) + '-01', thisMonth() + '-01')
    .filter((m) => /^\d{4}-\d\d$/.test(m.ym));
  const watched = new Set(d.prepare("SELECT key FROM notice_seen WHERE user_id = ? AND key LIKE 'recap:%'").all(u.id).map((r) => r.key.slice(6)));
  const last = months[0];
  if (last && !watched.has(last.ym)) out.recap = last;
  out.replays = months.filter((m) => m !== out.recap).slice(0, 6).map((m) => ({ ...m, watched: watched.has(m.ym) }));
  // same rule as the journal's old strip (src/logtrade.js): only today's closed trades ask for a tag
  out.tag = d.prepare(`SELECT COUNT(*) AS n FROM journal_trades WHERE ${mine} AND emotion = '' AND grade IS NULL AND followed = ''
    AND rating IS NULL AND close_time >= ?`).get(u.id, u.id, new Date().toISOString().slice(0, 10)).n;
  return out;
}

// the bell button (PC side bar and the phone bar) and its panel; n = items waiting (the draft is added by public/inbox.js)
function shell(req, u) {
  const I = items(req, u);
  // members without the journal get no journal links (they could not open them)
  const wn = require('./whatsnew').latest(u, 10).filter((r) => req.hasJournal || !/^\/journal(\/|$|\?)/.test(r.link || '')).slice(0, 6);
  const wnNew = wn.filter((r) => r.fresh).length;
  const NW = I.news || {};
  const n = (I.recap ? 1 : 0) + (I.tag ? 1 : 0) + (NW.week ? 1 : 0) + (NW.next ? 1 : 0);
  const bell = `<button type="button" class="tb-round nt-top${n ? ' on' : ''}" data-tbp="n" aria-expanded="false" aria-controls="tbp-n" aria-label="Notifications${n ? `, ${n} new` : ''}" title="Notifications">
      ${svg('M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0', 16)}<em class="nt-n count"${n ? '' : ' hidden'}>${n || ''}</em></button>`;
  const go = (href, ic, title, sub, cta, extra = '') => `<a class="nt-row" href="${href}"${extra}><span class="nt-ic">${svg(ic)}</span>
      <span class="nt-tx"><b>${title}</b><small>${sub}</small></span><em>${cta} ›</em></a>`;
  const R = I.recap;
  const recap = R ? `<div class="nt-recap" data-nt-key="recap:${R.ym}">
      <a href="/journal/recap?month=${R.ym}" class="nt-rc">
        <span class="nt-thumb" aria-hidden="true">${svg('M2 19l6-5 5 3 6-8 4 3', 40)}<i>${esc(monthName(R.ym, 'short').slice(0, 3).toUpperCase())}</i></span>
        <span class="nt-tx"><small class="nt-k">Monthly recap · New</small><b>Your ${esc(monthName(R.ym))} recap is ready</b>
          <small>${R.n} trade${R.n === 1 ? '' : 's'} · best moments and what to fix · 1 min</small></span>
        <span class="nt-play" aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12" fill="#fff"><path d="M7 4l13 8-13 8z"/></svg></span></a>
      <button type="button" class="nt-x" data-nt-dismiss aria-label="Dismiss: keep it in Replays">${svg('M6 6l12 12M18 6L6 18', 12)}</button></div>` : '';
  const deskNews = req.hasJournal ? '/journal/desk#tm-newsp' : '/settings#notifications';
  const nextNews = NW.next ? go(deskNews, 'M12 8v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', esc(NW.next.title), esc(NW.next.body), 'See') : '';
  const weekNews = NW.week ? `<div class="nt-recap nt-news" data-nt-key="newsweek:${NW.week.key}">
      <a href="${deskNews}" class="nt-row"><span class="nt-ic">${svg('M4 5h16v15H4zM4 10h16M9 3v4M15 3v4')}</span>
        <span class="nt-tx"><b>${esc(NW.week.title)}</b><small>${esc(NW.week.body)}</small></span><em>Plan ›</em></a>
      <button type="button" class="nt-x" data-nt-dismiss aria-label="Dismiss">${svg('M6 6l12 12M18 6L6 18', 12)}</button></div>` : '';
  const tag = I.tag ? go('/journal/tag', 'M3 12V4h8l10 10-8 8zM7.5 6.5h0', `${I.tag} trade${I.tag > 1 ? 's' : ''} from today need${I.tag > 1 ? '' : 's'} a tag`, 'How you felt and a grade, 10 seconds each', 'Tag now') : '';
  const draft = req.hasJournal ? `<a class="nt-row" href="/journal/log" data-nt-draft="lt-draft-${u.id}" hidden><span class="nt-ic">${svg('M4 20h4L19 9l-4-4L4 16z')}</span>
      <span class="nt-tx"><b>Unfinished trade</b><small>Draft saved on this device</small></span><em>Continue ›</em></a>` : '';
  const res = (m) => `<i class="${m.net >= 0 ? 'up' : 'dn'}">${m.net >= 0 ? 'Green month' : 'Red month'}</i> · ${m.n} trades`;
  const replays = I.replays.length ? I.replays.map((m) => `<a class="nt-rp" href="/journal/recap?month=${m.ym}"><b>${esc(monthName(m.ym, 'short'))}</b>
      <span>${res(m)}</span><small>${m.watched ? 'Watched ✓ · replay' : 'Not watched yet'}</small></a>`).join('')
    : '<p class="nt-empty">Your recaps show here after your first month of trading.</p>';
  const wnRows = wn.length ? wn.map((r) => {
    const inner = `<span class="nt-ic">${svg(r.icon)}</span><span class="nt-tx"><b>${esc(r.name)}${r.fresh ? ' <i class="nt-new">New</i>' : ''}</b><small>${esc(r.line)}</small></span>`;
    return r.link ? `<a class="nt-row" href="${esc(r.link)}"${r.link === '#tour' ? ' data-tour-open' : ''}>${inner}<em>›</em></a>` : `<div class="nt-row">${inner}</div>`;
  }).join('') + '<a class="nt-all" href="/whats-new">See all updates ›</a>' : '<p class="nt-empty">Nothing yet.</p>';
  const panel = `<div class="tb-panel tb-glass tb-p-n" id="tbp-n" role="dialog" aria-label="Notifications">
    <i class="nt-grab" aria-hidden="true"></i>
    <div class="nt-tabs" role="tablist">
      <button type="button" role="tab" aria-selected="true" data-nt-tab="you">For you <b class="nt-tn" data-nt-you${n ? '' : ' hidden'}>${n || ''}</b></button>
      <button type="button" role="tab" aria-selected="false" data-nt-tab="wn">What's new${wnNew ? ` <b class="nt-tn">${wnNew}</b>` : ''}</button>
      ${req.hasJournal ? '<button type="button" role="tab" aria-selected="false" data-nt-tab="rp">Replays</button>' : ''}
    </div>
    <div class="nt-pane" data-nt-pane="you">${nextNews}${weekNews}${recap}${tag}${draft}<p class="nt-empty" data-nt-none${n ? ' hidden' : ''}>You're all caught up.</p>
      ${I.replays.length ? `<div class="nt-sub"><span>Past recaps, replay any time</span><button type="button" class="nt-link" data-nt-tab="rp">All replays ›</button></div>
      <div class="nt-rps">${I.replays.slice(0, 2).map((m) => `<a class="nt-rp" href="/journal/recap?month=${m.ym}"><b>${esc(monthName(m.ym, 'long'))}</b><span>${res(m)}</span><small>${m.watched ? 'Watched ✓' : 'Replay'}</small></a>`).join('')}</div>` : ''}</div>
    <div class="nt-pane" data-nt-pane="wn" hidden>${wnRows}</div>
    ${req.hasJournal ? `<div class="nt-pane" data-nt-pane="rp" hidden><div class="nt-rps grid">${replays}</div></div>` : ''}
  </div>`;
  return { bell, panel, css: '<link rel="stylesheet" href="/inbox.css"><script src="/inbox.js" defer></script>' };
}

module.exports = function inbox(app, { requireUser }) {
  db();
  // Dismiss on the recap card: it counts as watched and moves to Replays
  app.post('/api/inbox/seen', requireUser, require('express').json(), (req, res) => {
    seen(req.user.id, String((req.body || {}).key || ''));
    res.json({ ok: true });
  });
};
module.exports.shell = shell;
module.exports.seen = seen;
