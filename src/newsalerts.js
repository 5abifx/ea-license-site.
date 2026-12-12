// Red-news reminders: a summary when the week opens (Sunday 18:00 New York) and a reminder 1 hour (optionally also
// 10 minutes) before each high-impact release for the currencies the member trades. They show in the bell
// (src/inbox.js reads inboxItems) and, once the member taps "Turn on" in Settings, as phone / desktop push (Web Push,
// public/push.js + public/sw.js). The push keys (VAPID) are made once and kept in the settings table: nothing to set up.
// Data: news_events (MT5's calendar, sent by the Trade Journal EA, src/news.js). Gold's reaction to past releases
// (m10 = signed move in the first 10 minutes, pre = range of the hour before) comes from EA 1.36+.
const webpush = require('web-push');
const { db } = require('./db');
const news = require('./news');

db.exec(`CREATE TABLE IF NOT EXISTS push_subs (
  endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
  ua TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
db.exec('CREATE INDEX IF NOT EXISTS idx_push_user ON push_subs(user_id)');
db.exec(`CREATE TABLE IF NOT EXISTS notify_sent (user_id INTEGER NOT NULL, key TEXT NOT NULL, at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, key))`);
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'news_alerts')) db.exec("ALTER TABLE users ADD COLUMN news_alerts TEXT NOT NULL DEFAULT ''");

const DEF = { week: 1, h1: 1, m10: 0 };
const prefs = (u) => { let p = {}; try { p = JSON.parse((u && u.news_alerts) || '{}') || {}; } catch (e) { /* default */ } return { ...DEF, ...p }; };

// ---------- push keys ----------
let vapid = null;
function keys() {
  if (vapid) return vapid;
  const row = db.prepare("SELECT value FROM settings WHERE key = 'vapid_keys'").get();
  let k = null;
  try { k = row && JSON.parse(row.value); } catch (e) { k = null; }
  if (!k || !k.publicKey || !k.privateKey) {
    k = webpush.generateVAPIDKeys();
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('vapid_keys', ?)").run(JSON.stringify(k));
  }
  webpush.setVapidDetails(process.env.PUSH_SUBJECT || 'https://5abifx.com', k.publicKey, k.privateKey);
  vapid = k;
  return k;
}

async function push(uid, msg) {
  const subs = db.prepare('SELECT * FROM push_subs WHERE user_id = ?').all(uid);
  if (!subs.length) return 0;
  keys();
  let ok = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 3600, urgency: 'high' });
      ok++;
    } catch (e) {
      if (e && (e.statusCode === 404 || e.statusCode === 410)) db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(s.endpoint);
      else console.warn('[push]', e && (e.statusCode || e.message));
    }
  }
  return ok;
}

// ---------- New York time ----------
const nyParts = (ms) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), min: (+p.hour % 24) * 60 + +p.minute };
};
const hhmm = (ms) => { const m = news.utcToNyMin(ms); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const dayName = (ms) => new Date(ms).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short' });
// the trading week that has opened: Sunday 18:00 New York (UTC ms) up to the next one
function weekOpen(nowUtc = Date.now()) {
  const p = nyParts(nowUtc);
  const back = p.dow === 0 && p.min < 18 * 60 ? 7 : p.dow;
  const start = news.nyToUtc(Date.UTC(p.y, p.m - 1, p.d - back, 18, 0));
  const mon = new Date(Date.UTC(p.y, p.m - 1, p.d - back + 1)).toISOString().slice(0, 10);
  return { start, end: start + 7 * 864e5, key: mon };
}

// ---------- what to say ----------
// the currencies a member trades (gold, indices and crypto follow USD); USD when they have no trades yet
const curCache = new Map();
function currencies(uid) {
  const c = curCache.get(uid);
  if (c && c.at > Date.now() - 3600e3) return c.v;
  const syms = db.prepare('SELECT DISTINCT symbol FROM journal_trades WHERE user_id = ? AND close_time >= ? LIMIT 60')
    .all(uid, new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10)).map((r) => r.symbol);
  const v = syms.length ? [...new Set(syms.flatMap(news.currenciesOf))] : ['USD'];
  curCache.set(uid, { at: Date.now(), v });
  return v;
}

// short name for a group of releases at the same minute ("CPI m/m, Core CPI m/m" -> first one, "+1")
const groupName = (l) => l[0].name + (l.length > 1 ? ` +${l.length - 1}` : '');
const shortList = (l) => [...new Set(l.map((e) => e.name.replace(/\s*(m\/m|y\/y|q\/q|\(.*?\))$/i, '').trim()))];

// gold's reaction to the last 5 releases of an event: avg size and direction (10 min from EA 1.36, else 15-min range)
const relQ = () => db.prepare('SELECT m10, pre, move, dir FROM news_events WHERE event_id = ? AND t < ? AND actual IS NOT NULL ORDER BY t DESC LIMIT 5');
function stats(eventIds, before) {
  const q = relQ();
  let best = null;
  for (const id of eventIds) {
    const r = q.all(id, before);
    const m10 = r.filter((x) => x.m10 !== null);
    const s = m10.length >= 3
      ? { kind: 10, n: m10.length, avg: m10.reduce((a, x) => a + Math.abs(x.m10), 0) / m10.length, down: m10.filter((x) => x.m10 < 0).length,
        pre: r.filter((x) => x.pre !== null).length ? r.filter((x) => x.pre !== null).reduce((a, x) => a + x.pre, 0) / r.filter((x) => x.pre !== null).length : null }
      : r.filter((x) => x.move !== null).length >= 3
        ? { kind: 15, n: r.filter((x) => x.move !== null).length, avg: r.filter((x) => x.move !== null).reduce((a, x) => a + x.move, 0) / r.filter((x) => x.move !== null).length, down: r.filter((x) => x.dir < 0).length, pre: null }
        : null;
    if (s && (!best || s.kind < best.kind || s.n > best.n)) best = s;
  }
  return best;
}
function statLine(s) {
  if (!s) return '';
  const dir = s.down >= Math.ceil(s.n * 0.7) ? `, ${s.down} of ${s.n} down` : s.n - s.down >= Math.ceil(s.n * 0.7) ? `, ${s.n - s.down} of ${s.n} up` : ', either way';
  return s.kind === 10 ? `Last ${s.n}: gold moved $${s.avg.toFixed(1)} in the first 10 min${dir}.` : `Last ${s.n}: gold swung $${s.avg.toFixed(1)} in 15 min${dir}.`;
}

// red events for these currencies between two times, grouped by release minute
function redSlots(curs, from, to) {
  if (!curs.length) return [];
  const rows = db.prepare(`SELECT id, event_id, t, cur, name FROM news_events WHERE imp = 3 AND t >= ? AND t < ? AND cur IN (${curs.map(() => '?').join(',')}) ORDER BY t`).all(from, to, ...curs);
  const by = new Map();
  rows.forEach((e) => { const k = `${e.t}`; if (!by.has(k)) by.set(k, []); by.get(k).push(e); });
  return [...by.values()].map((l) => ({ t: l[0].t, cur: l[0].cur, list: l }));
}

function weekMsg(curs, nowUtc = Date.now()) {
  const W = weekOpen(nowUtc);
  const slots = redSlots(curs, W.start, W.end);
  if (!slots.length) return { key: W.key, slots, title: 'Quiet week for your markets', body: `No high-impact news for ${curs.join(', ')} this week.` };
  const names = [...new Set(slots.flatMap((s) => shortList(s.list)))];
  const top = names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : '');
  const when = slots.slice(0, 4).map((s) => `${shortList(s.list)[0]} ${dayName(s.t)} ${hhmm(s.t)}`).join(' · ');
  return { key: W.key, slots, title: `This week: ${top}`, body: `${when} (New York). Markets often go quiet before big news.` };
}

function soonMsg(slot, mins) {
  const s = stats(slot.list.map((e) => e.event_id), slot.t);
  const head = `${groupName(slot.list)} in ${mins >= 55 && mins <= 65 ? '1 hour' : mins < 60 ? mins + ' min' : `${Math.floor(mins / 60)} h ${mins % 60} min`} · ${hhmm(slot.t)} NY`;
  const quiet = mins >= 30 ? (s && s.pre !== null ? ` The hour before is usually quiet ($${s.pre.toFixed(1)} range).` : ' Expect a quiet market until then.') : ' Flatten or wait if you are not planning to trade it.';
  return { title: head, body: (statLine(s) + quiet).trim() };
}

// ---------- the bell ----------
// week summary (until dismissed) and the next red release within 3 hours
function inboxItems(u, seenKeys) {
  const p = prefs(u);
  const curs = currencies(u.id);
  const out = { week: null, next: null };
  const now = Date.now();
  if (p.week) {
    // from Friday's close (17:00 NY) the bell already shows the coming week, so the weekend can be used to prepare
    const ny = nyParts(now), weekend = ny.dow === 6 || (ny.dow === 5 && ny.min >= 17 * 60) || (ny.dow === 0 && ny.min < 18 * 60);
    const w = weekMsg(curs, weekend ? weekOpen(now).end + 60000 : now);
    if (w.slots.length && !seenKeys.has(`newsweek:${w.key}`) && w.slots.some((s) => s.t > now)) out.week = w;
  }
  const n = redSlots(curs, now, now + 3 * 3600e3)[0];
  if (n) out.next = { ...soonMsg(n, Math.max(1, Math.round((n.t - now) / 60000))), t: n.t, mins: Math.round((n.t - now) / 60000) };
  return out;
}

// ---------- the clock: runs every minute ----------
const once = (uid, key) => db.prepare('INSERT OR IGNORE INTO notify_sent (user_id, key) VALUES (?, ?)').run(uid, key).changes > 0;
let busy = false;
async function tick(nowUtc = Date.now()) {
  if (busy) return; busy = true;
  try {
    const users = db.prepare('SELECT DISTINCT u.id, u.news_alerts FROM push_subs s JOIN users u ON u.id = s.user_id').all();
    if (!users.length) return;
    const W = weekOpen(nowUtc);
    const inWeekOpen = nowUtc >= W.start && nowUtc < W.start + 3 * 3600e3;   // first 3 hours after Sunday 18:00 NY
    for (const u of users) {
      const p = prefs(u), curs = currencies(u.id);
      if (p.week && inWeekOpen) {
        const w = weekMsg(curs, nowUtc);
        if (w.slots.length && once(u.id, `week:${w.key}`)) await push(u.id, { title: w.title, body: w.body, url: '/journal/desk#tm-newsp', tag: 'news-week' });
      }
      for (const [on, lead, win] of [[p.h1, 60, 6], [p.m10, 10, 3]]) {
        if (!on) continue;
        const slot = redSlots(curs, nowUtc + (lead - win) * 60000, nowUtc + lead * 60000 + 60000)[0];
        if (slot && once(u.id, `soon${lead}:${slot.t}`)) {
          const m = soonMsg(slot, lead);
          await push(u.id, { title: m.title, body: m.body, url: '/journal/desk#tm-newsp', tag: `news-${slot.t}` });
        }
      }
    }
    db.prepare("DELETE FROM notify_sent WHERE at < datetime('now', '-30 days')").run();
  } catch (e) { console.error('[newsalerts]', e && e.message); }
  finally { busy = false; }
}

// ---------- Settings card ----------
function settingsCard(u) {
  const p = prefs(u);
  const sw = (k, t, sub) => `<label class="na-sw"><span><b>${t}</b><small>${sub}</small></span><input type="checkbox" data-na="${k}"${p[k] ? ' checked' : ''}><i aria-hidden="true"></i></label>`;
  return `<section class="card na-card" id="notifications">
    <h2>News reminders</h2>
    <p class="muted small">High-impact news only, for the markets you trade (gold, NQ, ES and BTC follow USD news). They show in the bell, and on this device once you turn on push.</p>
    <div class="na-sw na-push"><span><b>Phone and desktop push</b><small data-push-st>Checking this device…</small></span><button type="button" class="btn small" data-push-btn hidden>Turn on</button></div>
    <p class="small na-ios" data-push-ios hidden>On iPhone, add the app to your Home Screen first (Share → Add to Home Screen), open it from there, then tap Turn on.</p>
    ${sw('week', 'Week open summary', 'Sunday 18:00 New York: every red event of the week')}
    ${sw('h1', '1 hour before red news', 'With how gold moved the last 5 times')}
    ${sw('m10', 'Also 10 minutes before', 'A last nudge to flatten or wait')}
    <style>
      .na-card{display:grid;gap:10px;max-width:760px;margin-top:16px}.na-card h2{margin:0}
      .na-sw{display:flex;align-items:center;gap:14px;padding:12px 14px;border-radius:12px;background:rgba(255,255,255,.04);cursor:pointer}
      .na-sw>span{flex:1;display:grid}.na-sw small{color:var(--muted,#8a8a94);font-size:13px}
      .na-sw input{position:absolute;opacity:0;pointer-events:none}
      .na-sw i{flex:none;width:44px;height:26px;border-radius:999px;background:#2c2c31;position:relative;transition:.2s}
      .na-sw i:after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:.2s}
      .na-sw input:checked+i{background:#26c6a0}.na-sw input:checked+i:after{left:21px}
      .na-sw input:focus-visible+i{outline:2px solid #ff5a1f;outline-offset:2px}
      .na-card [hidden]{display:none!important}.na-push{cursor:default}.na-ios{margin:0;color:#f5a524}
    </style>
    <script src="/push.js" defer></script>
  </section>`;
}

module.exports = function newsAlerts(app, { requireUser }) {
  const json = require('express').json({ limit: '8kb' });
  app.get('/api/push/key', (req, res) => res.json({ key: keys().publicKey }));
  app.post('/api/push/sub', requireUser, json, (req, res) => {
    const b = req.body || {}, k = b.keys || {};
    const ep = String(b.endpoint || '');
    if (!/^https:\/\/[^\s]{10,800}$/.test(ep) || !k.p256dh || !k.auth) return res.status(400).json({ ok: false });
    db.prepare(`INSERT INTO push_subs (endpoint, user_id, p256dh, auth, ua) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`)
      .run(ep, req.user.id, String(k.p256dh).slice(0, 200), String(k.auth).slice(0, 100), String(req.get('user-agent') || '').slice(0, 200));
    if (b.test) push(req.user.id, { title: 'Push is on', body: 'You will get red-news reminders on this device.', url: '/settings#notifications', tag: 'push-on' }).catch(() => {});
    res.json({ ok: true });
  });
  app.post('/api/push/unsub', requireUser, json, (req, res) => {
    db.prepare('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?').run(String((req.body || {}).endpoint || ''), req.user.id);
    res.json({ ok: true });
  });
  app.post('/api/news-alerts/prefs', requireUser, json, (req, res) => {
    const b = req.body || {}, p = prefs(req.user);
    ['week', 'h1', 'm10'].forEach((k) => { if (k in b) p[k] = b[k] ? 1 : 0; });
    db.prepare('UPDATE users SET news_alerts = ? WHERE id = ?').run(JSON.stringify(p), req.user.id);
    res.json({ ok: true, prefs: p });
  });
  if (process.env.NODE_ENV !== 'test') setInterval(() => tick(), 60 * 1000).unref();
};
module.exports.inboxItems = inboxItems;
module.exports.settingsCard = settingsCard;
module.exports.tick = tick;
module.exports.weekOpen = weekOpen;
module.exports.stats = stats;
