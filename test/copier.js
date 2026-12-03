// 5ABI Copier website checks: node test/copier.js
// Phone link sync (key, account, licence), commands round trip, /copier page and /copier/cmd validation.
const os = require('os');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'copier-'));
process.env.SESSION_SECRET = 'test-secret-1234567890';
process.env.ADMIN_EMAIL = 'admin@test.com';
process.env.ADMIN_PASSWORD = 'adminpass123';
process.env.RATE_LIMIT_PER_MIN = '100000';
const app = require('../src/server');
const { db } = require('../src/db');
const { parseBody } = require('../src/copier');

(async () => {
  const srv = app.listen(0);
  const base = `http://localhost:${srv.address().port}`;
  try {
    const uid = db.prepare("SELECT id FROM users WHERE email = 'admin@test.com'").get().id;
    const now = Math.floor(Date.now() / 1000);
    const body = ['#M', `H;1.30;5001;1;${now};${now};6000;6010;0;1;1`, `P;77;XAUUSD;0;0.03;2650;2645;2660;${now};15;3`, 'E;1',
      '#C', 'X;0;0', 'E', '#F', `S;6001;FTMO;Copying;2;0.25%;3000;8000;1;12.5;${now};100000;100012;100000;10;12;USD;4;9`, 'E', '#A;0'].join('\n');
    const p = parseBody(body);
    assert.equal(p.master.login, '5001');
    assert.equal(p.trades.length, 1);
    assert.equal(p.followers[0].target, 10);
    assert.equal(p.followers[0].maxPct, 9);

    const sync = (key, account, b, applied = 0) => fetch(`${base}/api/copier/sync?account=${account}&channel=MAIN`, {
      method: 'POST', headers: { 'Content-Type': 'text/plain', 'X-Link-Key': key }, body: b.replace('#A;0', `#A;${applied}`) });

    let r = await sync('nope', '5001', body);
    assert.equal(r.status, 401, 'bad key is refused');

    // the page makes the key
    const cookies = {};
    const go = async (method, url, data, json) => {
      const headers = { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') };
      let payload;
      if (json) { headers['content-type'] = 'application/json'; payload = JSON.stringify(data); }
      else if (data) { headers['content-type'] = 'application/x-www-form-urlencoded'; payload = new URLSearchParams(data).toString(); }
      const res = await fetch(base + url, { method, headers, body: payload, redirect: 'manual' });
      for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); cookies[kv.slice(0, i)] = kv.slice(i + 1); }
      return { status: res.status, text: await res.text() };
    };
    await go('POST', '/login', { email: 'admin@test.com', password: 'adminpass123' });
    r = await go('GET', '/copier');
    assert.equal(r.status, 200);
    assert.ok(r.text.includes('Link key'), 'copier page shows the key');
    const key = db.prepare('SELECT link_key FROM copier_links WHERE user_id = ?').get(uid).link_key;

    r = await sync(key, '5001', body);
    assert.equal(r.status, 403, 'account must be on the member list');
    db.prepare("INSERT INTO accounts (user_id, account_number) VALUES (?, '5001')").run(uid);
    r = await sync(key, '5001', body);
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'E\n');

    // phone taps
    r = await go('POST', '/copier/cmd', { channel: 'MAIN', cmd: 'rm -rf' }, true);
    assert.equal(r.status, 400, 'unknown command refused');
    r = await go('POST', '/copier/cmd', { channel: 'MAIN', cmd: 'pause', login: '9999' }, true);
    assert.equal(r.status, 400, 'unknown follower refused');
    r = await go('POST', '/copier/cmd', { channel: 'MAIN', cmd: 'pause', login: '6001' }, true);
    assert.equal(r.status, 200);
    r = await go('POST', '/copier/cmd', { channel: 'MAIN', cmd: 'close_all' }, true);
    assert.equal(r.status, 200);
    r = await sync(key, '5001', body);
    const lines = (await r.text()).trim().split('\n');
    assert.equal(lines.length, 3);
    assert.match(lines[0], /^C;\d+;pause:6001$/);
    assert.match(lines[1], /^C;\d+;close_all$/);
    const last = Number(lines[1].split(';')[1]);
    r = await sync(key, '5001', body, last);
    assert.equal(await r.text(), 'E\n', 'applied commands are not sent again');

    // old taps never fire later
    db.prepare("INSERT INTO copier_cmds (user_id, channel, cmd, created_at) VALUES (?, 'MAIN', 'close_all', datetime('now', '-10 minutes'))").run(uid);
    r = await sync(key, '5001', body, last);
    assert.equal(await r.text(), 'E\n', 'stale command skipped');

    r = await go('GET', '/copier/state');
    const st = JSON.parse(r.text);
    assert.equal(st.channels[0].followers[0].id, '6001');
    assert.equal(st.channels[0].linkOn, true);

    // Copier is plan-only: "give to everyone" refuses it
    db.prepare("INSERT INTO eas (code, name, version, active) VALUES ('COPIER', '5ABI Copier', '1.30', 1)").run();
    const eid = db.prepare("SELECT id FROM eas WHERE code = 'COPIER'").get().id;
    await go('POST', `/admin/eas/${eid}/grant-all`, {});
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM user_eas WHERE ea_id = ?').get(eid).n, 0);

    // undo a mass grant: Match plans keeps only Pro / Copier plan members (admins keep it)
    const mk = (email, plan) => db.prepare("INSERT INTO users (email, password_hash, status, plan) VALUES (?, 'x', 'active', ?)").run(email, plan).lastInsertRowid;
    const pro = mk('pro@test.com', 'pro'), kat = mk('kat@test.com', 'katana'), cop = mk('cop@test.com', 'copier');
    db.prepare("INSERT OR IGNORE INTO user_eas (user_id, ea_id) SELECT id, ? FROM users WHERE status = 'active'").run(eid);   // the mistake
    await go('POST', `/admin/eas/${eid}/match-plans`, {});
    const has = (id) => !!db.prepare('SELECT 1 FROM user_eas WHERE user_id = ? AND ea_id = ?').get(id, eid);
    assert.ok(has(pro) && has(cop) && has(uid), 'Pro, Copier plan and admin keep it');
    assert.ok(!has(kat), 'KATANA plan loses it');
    await go('POST', `/admin/eas/${eid}/remove-all`, {});
    assert.ok(!has(pro) && !has(cop) && has(uid), 'Remove from all keeps admins only');


    // Copier hub: account settings, rules and the feed the copier reads
    r = await go('POST', '/copier/acct', { account: '9999', field: 'copy', value: false }, true);
    assert.equal(r.status, 400, 'unknown account refused');
    r = await go('POST', '/copier/acct', { account: '5001', field: 'evil', value: 1 }, true);
    assert.equal(r.status, 400, 'unknown field refused');
    r = await go('POST', '/copier/acct', { account: '5001', field: 'phase', value: 'xx' }, true);
    assert.equal(r.status, 400, 'bad phase refused');
    for (const [field, value] of [['loss', 800], ['size', 3], ['phase', 'ev'], ['firm', 'Topstep<b>'], ['locks', ['as', 'zz']], ['copy', false]]) {
      r = await go('POST', '/copier/acct', { account: '5001', field, value }, true);
      assert.equal(r.status, 200, field);
    }
    r = await go('POST', '/copier/rules', { phase: 'ev', key: 'nope', value: 1 }, true);
    assert.equal(r.status, 400, 'unknown rule refused');
    r = await go('POST', '/copier/rules', { phase: 'sessions', key: 'as', value: 1 }, true);
    assert.equal(r.status, 200);
    let fr = await fetch(`${base}/api/copier/rules`, { headers: { 'X-Link-Key': 'nope' } });
    assert.equal(fr.status, 401);
    fr = await (await fetch(`${base}/api/copier/rules`, { headers: { 'X-Link-Key': key } })).json();
    const a5 = fr.accounts.find((a) => a.account === '5001');
    assert.equal(a5.copy, false); assert.equal(a5.lossLimit, 800); assert.equal(a5.maxSize, 3); assert.equal(a5.phase, 'ev');
    assert.equal(a5.firm, 'Topstepb'); assert.deepEqual(a5.blocked, ['as']);
    assert.equal(fr.rules.sessions.as, 1);
    r = await go('GET', '/copier');
    assert.ok(r.text.includes('id="cfData"') && !/<\/script><script/.test(r.text.split('id="cfData"')[1].split('</script>')[0]), 'page data embedded safely');

    // Control tab is on the page, and the cookie choice is saved
    assert.ok(r.text.includes('id="cfControl"'), 'Control tab panel');
    let ck = await fetch(`${base}/consent`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ all: false }) });
    assert.equal(ck.status, 200);
    assert.ok(ck.headers.getSetCookie().some((c) => c.startsWith('ck=ess')), 'reject saves ck=ess');
    ck = await fetch(`${base}/consent`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ all: true }) });
    assert.ok(ck.headers.getSetCookie().some((c) => c.startsWith('ck=all')), 'accept saves ck=all');
    const home = await (await fetch(`${base}/privacy`)).text();
    assert.ok(home.includes('/consent.js'), 'signed-out pages load the cookie box');
    console.log('Copier checks passed');
  } finally {
    srv.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
