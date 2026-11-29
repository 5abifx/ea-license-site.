// 5ABI Copier on the website (/copier):
//  - Phone control: the EA's "Phone link" chart POSTs the Copier state to /api/copier/sync every 3 s
//    and takes back commands (pause all, pause one, close copies). The Master applies them from a file,
//    so a slow website can never hold up a copy.
//  - Payout planner: profit, target and payout per Follower (from the live state + journal days).
//  - Copy check: copied trades in the journal (comment "5C|master ticket|...") matched to the Master
//    trade, for slippage, and Master trades with no copy (missed).
const crypto = require('crypto');
const express = require('express');
const { esc } = require('./views');

const CMDS = new Set(['pause_all', 'resume_all', 'close_all', 'pause', 'resume', 'close']);
const cleanChannel = (v) => (/^[A-Za-z0-9_-]{1,30}$/.test(String(v || '')) ? String(v) : null);
const mask = (n) => `••${String(n || '').slice(-2)}`;
const num = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

// the text the Phone link sends: #M (Master file), #C (control file), #F (Follower status lines), #A;applied
function parseBody(body) {
  const out = { master: null, trades: [], paused: [], followers: [], applied: 0 };
  let sec = '';
  for (const raw of String(body || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#A;')) { out.applied = num(line.slice(3)); continue; }
    if (line[0] === '#') { sec = line; continue; }
    const f = line.split(';');
    if (sec === '#M' && f[0] === 'H' && f.length >= 11) {
      out.master = { ver: f[1], login: f[2], gmt: num(f[4]), balance: num(f[6]), equity: num(f[7]), paused: f[8] === '1', connected: f[9] === '1', count: num(f[10]) };
    } else if (sec === '#M' && f[0] === 'P' && f.length >= 9 && out.trades.length < 50) {
      out.trades.push({ symbol: f[2].slice(0, 20), side: f[3] === '0' ? 'BUY' : 'SELL', lots: num(f[4]), price: num(f[5]), sl: num(f[6]), tp: num(f[7]) });
    } else if (sec === '#C' && f[0] === 'P' && f[1]) {
      out.paused.push(String(f[1]));
    } else if (sec === '#F' && f[0] === 'S' && f.length >= 12 && out.followers.length < 20) {
      out.followers.push({
        login: f[1], name: f[2].slice(0, 16), status: f[3].slice(0, 30), copies: num(f[4]), risk: f[5].slice(0, 30),
        daily: num(f[6]), total: num(f[7]), open: num(f[8]), pl: num(f[9]), gmt: num(f[10]),
        balance: num(f[11]), equity: num(f[12]), base: num(f[13]), target: num(f[14]), dayPl: num(f[15]), ccy: (f[16] || '').slice(0, 4), dailyPct: num(f[17]), maxPct: num(f[18]),
      });
    }
  }
  return out;
}

module.exports = function registerCopier(app, { db, page, requireUser, isExpired }) {
  db.exec(`
CREATE TABLE IF NOT EXISTS copier_links (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  link_key   TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS copier_state (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel    TEXT NOT NULL,
  account    TEXT NOT NULL,
  body       TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, channel)
);
CREATE TABLE IF NOT EXISTS copier_cmds (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel    TEXT NOT NULL,
  cmd        TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_copier_cmds ON copier_cmds(user_id, channel, id);
`);

  const hasCopier = (u) => !!u && (u.is_admin || (u.status === 'active' && !isExpired(u) && !!db.prepare(`
    SELECT 1 FROM user_eas ue JOIN eas e ON e.id = ue.ea_id WHERE ue.user_id = ? AND e.code = 'COPIER'`).get(u.id)));

  const keyFor = (userId, fresh) => {
    const row = db.prepare('SELECT link_key FROM copier_links WHERE user_id = ?').get(userId);
    if (row && !fresh) return row.link_key;
    const k = `cp_${crypto.randomBytes(18).toString('base64url')}`;
    db.prepare(`INSERT INTO copier_links (user_id, link_key) VALUES (?, ?)
      ON CONFLICT(user_id) DO UPDATE SET link_key = excluded.link_key, created_at = datetime('now')`).run(userId, k);
    return k;
  };

  // ---------- the EA's Phone link ----------
  app.post('/api/copier/sync', express.text({ type: () => true, limit: '64kb' }), (req, res) => {
    res.type('text/plain');
    const key = String(req.get('x-link-key') || '').trim();
    const link = key && db.prepare('SELECT user_id FROM copier_links WHERE link_key = ?').get(key);
    if (!link) return res.status(401).send('bad key\n');
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(link.user_id);
    const channel = cleanChannel(req.query.channel);
    const account = String(req.query.account || '').trim();
    if (!u || !hasCopier(u)) return res.status(403).send('not licensed\n');
    if (!channel || !db.prepare('SELECT 1 FROM accounts WHERE user_id = ? AND account_number = ?').get(u.id, account)) {
      return res.status(403).send('account not on your list\n');
    }
    const body = typeof req.body === 'string' ? req.body : '';
    const applied = parseBody(body).applied;
    db.prepare(`INSERT INTO copier_state (user_id, channel, account, body, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
      ON CONFLICT(user_id, channel) DO UPDATE SET account = excluded.account, body = excluded.body, updated_at = excluded.updated_at`)
      .run(u.id, channel, account, body);
    // commands live 2 minutes: an old tap never fires when the PC comes back hours later
    db.prepare(`DELETE FROM copier_cmds WHERE user_id = ? AND created_at < datetime('now', '-1 day')`).run(u.id);
    const cmds = db.prepare(`SELECT id, cmd FROM copier_cmds WHERE user_id = ? AND channel = ? AND id > ?
      AND created_at >= datetime('now', '-120 seconds') ORDER BY id LIMIT 20`).all(u.id, channel, applied);
    res.send(`${cmds.map((c) => `C;${c.id};${c.cmd}`).join('\n')}${cmds.length ? '\n' : ''}E\n`);
  });

  // ---------- live state for the page (polled every 3 s) ----------
  function stateFor(userId) {
    const rows = db.prepare(`SELECT channel, account, body, (strftime('%s','now') - strftime('%s', updated_at)) AS age
      FROM copier_state WHERE user_id = ? AND updated_at >= datetime('now', '-7 days') ORDER BY channel`).all(userId);
    const now = Math.floor(Date.now() / 1000);
    return rows.map((r) => {
      const p = parseBody(r.body);
      const last = db.prepare('SELECT id, cmd FROM copier_cmds WHERE user_id = ? AND channel = ? ORDER BY id DESC LIMIT 1').get(userId, r.channel);
      const linkOn = r.age <= 15;
      return {
        channel: r.channel, age: r.age, linkOn,
        master: p.master && {
          name: mask(p.master.login), balance: p.master.balance, equity: p.master.equity, paused: p.master.paused,
          // Master file older than 10 s while the link is online = the Master chart is not running
          online: linkOn && p.master.connected && now - p.master.gmt <= 10 + r.age, trades: p.trades,
        },
        followers: p.followers.map((f) => ({
          id: f.login, name: `${f.name} ${mask(f.login)}`, status: f.status, offline: now - f.gmt > 10 + r.age,
          pausedHere: p.paused.includes(String(f.login)), copies: f.copies, open: f.open, pl: f.pl,
          daily: f.daily, total: f.total, balance: f.balance, equity: f.equity, base: f.base, target: f.target, dayPl: f.dayPl, ccy: f.ccy, dailyPct: f.dailyPct, maxPct: f.maxPct,
        })),
        lastCmd: last ? { cmd: last.cmd, done: p.applied >= last.id } : null,
      };
    });
  }

  app.get('/copier/state', requireUser, (req, res) => {
    if (!hasCopier(req.user)) return res.status(403).json({ error: 'no access' });
    res.set('Cache-Control', 'no-store').json({ channels: stateFor(req.user.id) });
  });

  app.post('/copier/cmd', requireUser, express.json({ limit: '4kb' }), (req, res) => {
    const u = req.user;
    if (!hasCopier(u)) return res.status(403).json({ error: 'no access' });
    const channel = cleanChannel(req.body && req.body.channel);
    const cmd = String((req.body && req.body.cmd) || '');
    const who = String((req.body && req.body.login) || '');
    if (!channel || !CMDS.has(cmd)) return res.status(400).json({ error: 'bad command' });
    const st = db.prepare('SELECT body FROM copier_state WHERE user_id = ? AND channel = ?').get(u.id, channel);
    if (!st) return res.status(404).json({ error: 'Phone link not seen yet' });
    let full = cmd;
    if (['pause', 'resume', 'close'].includes(cmd)) {
      if (!parseBody(st.body).followers.some((f) => String(f.login) === who)) return res.status(400).json({ error: 'unknown follower' });
      full = `${cmd}:${who}`;
    }
    db.prepare('INSERT INTO copier_cmds (user_id, channel, cmd) VALUES (?, ?, ?)').run(u.id, channel, full);
    res.json({ ok: true });
  });

  app.post('/copier/key', requireUser, (req, res) => {
    if (!hasCopier(req.user)) return res.redirect('/copier');
    keyFor(req.user.id, true);
    req.session.flash = { type: 'ok', msg: 'New link key made. Paste it in the Phone link chart (the old key stops working).' };
    res.redirect('/copier#key');
  });

  // ---------- copy check (journal) ----------
  function copyCheck(userId) {
    const rows = db.prepare(`SELECT account_number AS acct, position_id AS pid, symbol, side, entry, digits, open_time, comment, net
      FROM journal_trades WHERE user_id = ? AND open_time >= strftime('%Y-%m-%dT%H:%M:%S', 'now', '-30 days')`).all(userId);
    const byPid = new Map(rows.map((r) => [`${r.pid}`, r]));
    const fol = new Map();   // follower account -> { master acct, copies, slips[], copied master tickets, first }
    for (const r of rows) {
      if (!String(r.comment || '').startsWith('5C|')) continue;
      const mt = String(r.comment).split('|')[1];
      const m = byPid.get(mt);
      const f = fol.get(r.acct) || { acct: r.acct, master: null, copies: 0, slips: [], tickets: new Set(), first: r.open_time };
      f.copies++;
      f.tickets.add(mt);
      if (r.open_time < f.first) f.first = r.open_time;
      if (m && m.acct !== r.acct) {
        f.master = m.acct;
        const pt = 10 ** -(Number.isFinite(r.digits) ? r.digits : 2);
        // positive = worse price than the Master
        const slip = (r.side === 'BUY' ? r.entry - m.entry : m.entry - r.entry) / pt;
        if (Number.isFinite(slip) && Math.abs(slip) < 1e5) f.slips.push(slip);
      }
      fol.set(r.acct, f);
    }
    return [...fol.values()].map((f) => {
      const missed = f.master ? rows.filter((r) => r.acct === f.master && !String(r.comment || '').startsWith('5C|')
        && r.open_time >= f.first && !f.tickets.has(`${r.pid}`)) : [];
      const avg = f.slips.length ? f.slips.reduce((a, b) => a + b, 0) / f.slips.length : null;
      return {
        acct: mask(f.acct), master: f.master ? mask(f.master) : null, copies: f.copies, matched: f.slips.length,
        avgSlip: avg, worstSlip: f.slips.length ? Math.max(...f.slips) : null,
        missed: missed.length, missedList: missed.slice(-4).map((r) => `${r.symbol} ${r.side.toLowerCase()} ${String(r.open_time).slice(5, 16).replace('T', ' ')}`),
      };
    });
  }

  // average day per account over the last 30 days (for the payout planner)
  function avgDays(userId) {
    const rows = db.prepare(`SELECT account_number AS acct, substr(close_time, 1, 10) AS d, SUM(net) AS net FROM journal_trades
      WHERE user_id = ? AND close_time >= strftime('%Y-%m-%dT%H:%M:%S', 'now', '-30 days') GROUP BY acct, d`).all(userId);
    const m = {};
    for (const r of rows) (m[r.acct] = m[r.acct] || []).push(r.net || 0);
    return Object.fromEntries(Object.entries(m).map(([a, list]) => [a, { avg: list.reduce((x, y) => x + y, 0) / list.length, days: list.length }]));
  }

  // ---------- the page ----------
  app.get('/copier', requireUser, (req, res) => {
    const u = req.user;
    if (!hasCopier(u)) {
      return page(req, res, 'Copier', `<link rel="stylesheet" href="/copier.css">
<section class="cp-hero cp-glass"><span class="cp-k">5ABI Copier</span><h1>Trade once. Every account follows.</h1>
<p>Copy your trades to every prop firm account with its own size and its own loss limits, and control all of them from your phone.</p>
<a class="btn" href="/pricing#copier">See the Copier plan</a></section>`);
    }
    const key = keyFor(u.id, false);
    const days = avgDays(u.id);
    const check = copyCheck(u.id);
    const fmt = (v, d = 1) => (v == null ? '-' : (v > 0 ? '+' : '') + v.toFixed(d));
    page(req, res, 'Copier', `<link rel="stylesheet" href="/copier.css">
<div class="cp">
  <header class="cp-head">
    <div><span class="cp-k">5ABI Copier</span><h1>Copier</h1><p class="muted">Every account, live. Taps reach your MT5 in a few seconds.</p></div>
    <span class="cp-live" id="cpLive"><i></i><b>Connecting</b></span>
  </header>
  <div id="cpBoard" class="cp-board" data-days='${esc(JSON.stringify(days))}'>
    <section class="cp-glass cp-empty" id="cpEmpty" hidden>
      <h2>Connect your phone</h2>
      <ol class="cp-steps">
        <li>In the <b>Master</b> MT5, open a 2nd chart (any symbol) and drag <b>5ABI Copier</b> on it.</li>
        <li>Set <b>Role = Phone link</b>, the same <b>Channel</b> as your Master, and paste your link key (below).</li>
        <li>Allow WebRequest for <code>https://5abifx.com</code> in Tools → Options → Expert Advisors.</li>
      </ol>
      <p class="muted small">The Master and Followers keep copying on their own. The link only reports and passes on your taps, so the internet can never slow a copy.</p>
    </section>
  </div>

  <section class="cp-glass cp-plan" id="cpPlan" hidden>
    <div class="cp-sh"><h2>Payout planner</h2>
      <label class="cp-split">Profit split <input id="cpSplit" type="number" min="1" max="100" step="1" value="80">%</label></div>
    <div id="cpPlanRows" class="cp-rows"></div>
    <p class="muted small">Target and account size come from each Follower's inputs (Target %, Account size). Days to go use that account's average day in your journal (last 30 days).</p>
  </section>

  <section class="cp-glass">
    <div class="cp-sh"><h2>Copy check</h2><span class="muted small">Last 30 days, from your journal</span></div>
    ${check.length ? `<div class="cp-table"><table><thead><tr><th>Follower</th><th>Copies</th><th>Avg slippage</th><th>Worst</th><th>Not copied</th></tr></thead><tbody>
      ${check.map((c) => `<tr><td><b>${esc(c.acct)}</b>${c.master ? `<small>from ${esc(c.master)}</small>` : ''}</td><td>${c.copies}</td>
        <td class="${c.avgSlip > 0 ? 'bad' : 'good'}">${c.avgSlip == null ? '-' : `${fmt(c.avgSlip)} pts`}</td>
        <td>${c.worstSlip == null ? '-' : `${fmt(c.worstSlip)} pts`}</td>
        <td>${c.missed ? `<b class="bad">${c.missed}</b><small>${c.missedList.map(esc).join('<br>')}</small>` : (c.master ? '<span class="good">0</span>' : '-')}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="muted small">Slippage: points worse (+) or better (−) than the Master's price. Not copied: Master trades with no copy (filters, guards, pauses or a closed MT5). Needs the Trade Journal on the Master and the Follower.</p>`
    : '<p class="muted small">Nothing yet. Run the Trade Journal on the Master and on each Follower: copied trades show here with their slippage, and any Master trade that did not copy.</p>'}
  </section>

  <section class="cp-glass" id="key">
    <div class="cp-sh"><h2>Link key</h2><span class="muted small">Paste it in the Phone link chart</span></div>
    <div class="cp-key"><code id="cpKey" data-k="${esc(key)}">${esc(key.slice(0, 6))}••••••••••••</code>
      <button type="button" class="secondary small" id="cpShow">Show</button><button type="button" class="small" id="cpCopy">Copy</button>
      <form method="post" action="/copier/key" onsubmit="return confirm('Make a new key? The old one stops working.')"><button class="secondary small">New key</button></form></div>
    <p class="muted small">Keep it private: anyone with it can pause or close your copies.</p>
  </section>
</div>
<script src="/copier.js" defer></script>`);
  });

  return { hasCopier, parseBody };
};
module.exports.parseBody = parseBody;
