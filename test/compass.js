// Auction Compass NT signals -> journal + Compass Scorecard (admins only): node test/compass.js
const os = require('os');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ealic-cmp-'));
process.env.SESSION_SECRET = 'test-secret-1234567890';
process.env.ADMIN_EMAIL = 'admin@test.com';
process.env.ADMIN_PASSWORD = 'adminpass123';
process.env.RATE_LIMIT_PER_MIN = '100000';
const app = require('../src/server');
const { db } = require('../src/db');

(async () => {
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const KEY = 'a'.repeat(32), BOBKEY = 'b'.repeat(32);
    db.prepare('UPDATE users SET journal_key = ? WHERE email = ?').run(KEY, 'admin@test.com');
    const send = (body) => fetch(`${base}/api/journal/trades`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    // the shape AuctionCompass5ABI.cs v1.4 sends (SigJson)
    const signal = { id: 'A3', grade: 'A', level: 'VAL prior', session: 'London', mode: 'history', rules: '1.4', result: 'TARGET', wall: 'Walls holding', walls: { held: 2, broken: 0 },
      checks: [{ t: 'Price came to VAL prior (3881.4)', ok: 1 }, { t: 'Sellers absorbed at the level', ok: 0 }],
      events: [{ time: '03:04', kind: 'test', text: 'Level test at VAL prior' }, { time: '03:07', kind: 'signal', text: 'A3 long signal, entry 3884.2' }, { time: '03:31', kind: 'end', text: 'Target hit +2.1R' }] };
    const body = (key, account, extra) => ({ key, ea: 'COMPASS', platform: 'NinjaTrader', account, broker: 'Ninja Auction Compass', currency: 'USD',
      trade: { position_id: 'CMP-GC-202612050307L', symbol: 'GC 02-27', side: 'BUY', lots: 1, entry: 3884.2, exit: 3892.6, sl: 3880.2, tp: 3892.6, digits: 1,
        open_time: '2026-12-05T10:07:00', close_time: '2026-12-05T10:31:00', profit: 840, commission: 0, swap: 0, net: 840, pips: 84, r: 2.1, risk_money: 400,
        comment: 'Compass A3', tf: 'M1', signal, candles: [[1796465220, 3885, 3886, 3881, 3884], [1796465280, 3884, 3885.5, 3883.9, 3885.2]], ...extra } });

    // admin: the NT-Compass account is added on the first signal, the signal is stored
    let r = await send(body(KEY, 'NT-Compass'));
    assert.strictEqual(r.status, 200, await r.text());
    const acct = db.prepare("SELECT a.label FROM accounts a JOIN users u ON u.id = a.user_id WHERE u.email = 'admin@test.com' AND a.account_number = 'NT-Compass'").get();
    assert.strictEqual(acct.label, 'Ninja Auction Compass');
    let row = db.prepare("SELECT signal, r, platform FROM journal_trades WHERE position_id = 'CMP-GC-202612050307L'").get();
    assert.strictEqual(JSON.parse(row.signal).id, 'A3');
    assert.strictEqual(row.r, 2.1);
    assert.strictEqual(row.platform, 'NinjaTrader');
    r = await send(body(KEY, 'NT-Compass'));                       // sent again: updated, not doubled
    assert.strictEqual(r.status, 200);
    assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM journal_trades WHERE position_id = 'CMP-GC-202612050307L'").get().n, 1);
    // an unregistered account without a signal is still refused, also for admins
    r = await send({ ...body(KEY, 'Sim999'), trade: { ...body(KEY, 'Sim999').trade, signal: undefined } });
    assert.strictEqual(r.status, 403);

    // a member (not admin): signal never stored, no account added for it
    const bob = db.prepare("INSERT INTO users (email, name, password_hash, status, journal_key) VALUES ('bob@test.com', 'Bob', 'x', 'active', ?)").run(BOBKEY).lastInsertRowid;
    let jid = db.prepare("SELECT id FROM eas WHERE code = 'JOURNAL'").get();
    if (!jid) jid = { id: db.prepare("INSERT INTO eas (code, name) VALUES ('JOURNAL', 'Trade Journal')").run().lastInsertRowid };
    db.prepare('INSERT INTO user_eas (user_id, ea_id) VALUES (?, ?)').run(bob, jid.id);
    r = await send(body(BOBKEY, 'NT-Compass'));
    assert.strictEqual(r.status, 403);
    assert.match(await r.text(), /not registered/);                 // licensed member: refused for the account, not the licence
    db.prepare("INSERT INTO accounts (user_id, account_number) VALUES (?, 'Sim101')").run(bob);
    r = await send(body(BOBKEY, 'Sim101'));
    assert.strictEqual(r.status, 200, await r.text());
    assert.strictEqual(db.prepare("SELECT signal FROM journal_trades WHERE user_id = ? AND account_number = 'Sim101'").get(bob).signal, null);
    assert.ok(!db.prepare("SELECT 1 FROM accounts WHERE user_id = ? AND account_number = 'NT-Compass'").get(bob));

    // Scorecard page (admin) lists the signal with its wall label and breakdown box
    let cookie = '';
    const login = await fetch(`${base}/login`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'email=admin%40test.com&password=adminpass123', redirect: 'manual' });
    cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const page = await (await fetch(`${base}/journal/compass`, { headers: { cookie } })).text();
    assert.match(page, /Compass Scorecard/);
    assert.match(page, /data-wall="Walls holding"/);
    assert.match(page, /id="csWall"/);
    assert.match(page, /cps-tag">A3</);
    console.log('Compass signal checks passed');
  } finally {
    server.close();
    setTimeout(() => process.exit(process.exitCode || 0), 50);
  }
})().catch((e) => { console.error(e); process.exit(1); });
