// Invite links: node test/invites.js
// Admin makes a link, a new person signs up through it and gets a Pro trial with no card; single-use links stop after one;
// an existing member signing in through a link gets the trial too; stopped links do nothing.
const os = require('os');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'invite-'));
process.env.SESSION_SECRET = 'test-secret-1234567890';
process.env.ADMIN_EMAIL = 'admin@test.com';
process.env.ADMIN_PASSWORD = 'adminpass123';
process.env.SIGNUP_MODE = 'approval';   // a normal sign-up would wait for approval: the invite must skip that
process.env.TRIAL_DAYS = '7';
process.env.RATE_LIMIT_PER_MIN = '100000';
const app = require('../src/server');
const { db } = require('../src/db');

function client(base) {
  const cookies = {};
  const go = async (method, url, body) => {
    const headers = { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') };
    if (body) headers['content-type'] = 'application/x-www-form-urlencoded';
    const r = await fetch(base + url, { method, headers, body: body ? new URLSearchParams(body).toString() : undefined, redirect: 'manual' });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); cookies[kv.slice(0, i)] = kv.slice(i + 1); }
    const text = await r.text();
    if ((r.status === 302 || r.status === 303) && r.headers.get('location').startsWith('/')) return go('GET', r.headers.get('location'));
    return { status: r.status, text };
  };
  return { get: (u) => go('GET', u), post: (u, b) => go('POST', u, b || {}) };
}
const user = (email) => db.prepare('SELECT * FROM users WHERE email = ?').get(email);

(async () => {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const admin = client(base);
    await admin.post('/login', { email: 'admin@test.com', password: 'adminpass123' });
    let r = await admin.post('/admin/invites', { label: 'John (YouTube)', days: '30', max_uses: '1', valid_days: '14' });
    assert.match(r.text, /Invite ready for John/);
    const token = db.prepare('SELECT token FROM invites ORDER BY id DESC').get().token;
    assert.match(r.text, new RegExp(`/i/${token}`));
    assert.match(r.text, /Copy message \+ link/);
    assert.match(r.text, /NinjaTrader or Quantower/);
    assert.match(r.text, /Hey John/);

    // new person: open the link, sign up, Pro trial on, no card step
    const john = client(base);
    r = await john.get(`/i/${token}`);
    assert.match(r.text, /John, you're/);
    assert.match(r.text, /30 days of 5ABI.FX Pro/);
    r = await john.post('/signup', { name: 'John', email: 'john@test.com', password: 'johnpass123' });
    assert.match(r.text, /30-day Pro trial has started/);
    let u = user('john@test.com');
    assert.equal(u.status, 'active');
    assert.equal(u.trial, 1);
    assert.equal(u.max_accounts, 10);
    const left = (new Date(u.expires_at + 'Z') - Date.now()) / 86400000;
    assert.ok(left > 29 && left <= 30, 'trial is the invite length, not TRIAL_DAYS');

    // single-use: the next person sees it is used, can still join free, and shows up for the owner
    const other = client(base);
    r = await other.get(`/i/${token}`);
    assert.match(r.text, /already used/);
    assert.match(r.text, /You can still join/);
    await other.post('/signup', { name: 'Late Larry', email: 'larry@test.com', password: 'larrypass123' });
    let lu = user('larry@test.com');
    assert.equal(lu.status, 'active');
    assert.equal(lu.trial, 0);
    assert.ok(new Date(lu.expires_at + 'Z') <= new Date(), 'late joiner is on Free, no trial');
    r = await admin.get('/admin/invites');
    assert.match(r.text, /Joined after the link ended/);
    assert.match(r.text, /Late Larry/);
    const iid = db.prepare('SELECT id FROM invites WHERE token = ?').get(token).id;
    r = await admin.post(`/admin/invites/late/${iid}/${lu.id}/give`, { days: '21' });
    assert.match(r.text, /21-day Pro trial/);
    lu = user('larry@test.com');
    assert.equal(lu.trial, 1);
    assert.equal(lu.max_accounts, 10);
    assert.doesNotMatch(r.text, /Joined after the link ended/);
    r = await admin.get('/admin/invites');
    assert.match(r.text, /1\/1 used/);
    assert.match(r.text, /John/);

    // existing member signs in through a 10-person link and gets the trial; creator gets the sign-up
    await admin.post('/admin/users', { name: 'Kim', email: 'kim@test.com', password: 'kimpass123', max_accounts: '1' });
    db.prepare("UPDATE users SET expires_at = datetime('now', '-1 day') WHERE email = 'kim@test.com'").run();
    const creator = user('admin@test.com');
    db.prepare("UPDATE users SET ref_code = 'BOSS' WHERE id = ?").run(creator.id);
    await admin.post('/admin/invites', { label: 'Group', days: '14', max_uses: '10', valid_days: '0', creator_id: String(creator.id) });
    const t2 = db.prepare('SELECT token FROM invites ORDER BY id DESC').get().token;
    const kim = client(base);
    await kim.get(`/i/${t2}`);
    r = await kim.post('/login', { email: 'kim@test.com', password: 'kimpass123' });
    assert.match(r.text, /14-day Pro trial has started/);
    u = user('kim@test.com');
    assert.equal(u.trial, 1);
    assert.equal(u.referred_by, creator.id);

    // signed-in member: one-tap claim works once
    const t2used = await kim.post(`/i/${t2}`);
    assert.match(t2used.text, /already used on your account/);

    // stopped link
    const id2 = db.prepare('SELECT id FROM invites WHERE token = ?').get(t2).id;
    await admin.post(`/admin/invites/${id2}/stop`);
    r = await client(base).get(`/i/${t2}`);
    assert.match(r.text, /switched off/);
    r = await client(base).get('/i/NOPE2345');
    assert.match(r.text, /does not exist/);
    console.log('Invite checks passed');
  } catch (e) { console.error(e); process.exitCode = 1; } finally { srv.close(); process.exit(); }
})();
