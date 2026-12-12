// End-to-end smoke test: node test/smoke.js
const os = require('os');
const fs = require('fs');
const path = require('path');
const assert = require('assert');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ealic-'));
process.env.SESSION_SECRET = 'test-secret-1234567890';
process.env.ADMIN_EMAIL = 'admin@test.com';
process.env.ADMIN_PASSWORD = 'adminpass123';
process.env.SIGNUP_MODE = 'approval';
process.env.TRIAL_DAYS = '0';
process.env.RATE_LIMIT_PER_MIN = '100000';   // the tests send many requests from one address; the limit test lowers it          // trial is switched on further down
const app = require('../src/server');
const { db } = require('../src/db');

const anonGet = async (base, u) => { const r = await fetch(base + u, { redirect: 'manual' }); return { status: r.status, text: await r.text() }; };
function client(base, ip) {
  let cookies = {};
  const go = async (method, url, body) => {
    const headers = { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') };
    if (ip) headers['x-forwarded-for'] = ip;   // its own network, for the per-network limits
    let payload = body;
    if (body && body.__raw !== undefined) { headers['content-type'] = body.type; payload = body.__raw; }
    else if (body && !(body instanceof FormData)) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      payload = new URLSearchParams(body).toString();
    }
    const r = await fetch(base + url, { method, headers, body: payload, redirect: 'manual' });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); cookies[kv.slice(0, i)] = kv.slice(i + 1); }
    const text = await r.text();
    if (r.status === 302 || r.status === 303) {
      const loc = r.headers.get('location');
      if (loc.startsWith('/')) return go('GET', loc);
    }
    return { status: r.status, text, location: r.headers.get('location') };
  };
  return { get: (u) => go('GET', u), post: (u, b) => go('POST', u, b || {}), send: (u, text, type) => go('POST', u, { __raw: text, type }) };
}

(async () => {
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const check = async (ea, acc) => (await fetch(`${base}/api/check?ea=${ea}&account=${acc}`)).json();
  try {
    const admin = client(base);
    let r = await admin.post('/login', { email: 'admin@test.com', password: 'adminpass123' });
    assert.match(r.text, /Share Studio/);   // signed-in members with the journal land on the Share Studio

    const fd = new FormData();
    fd.append('name', 'Gold Scalper'); fd.append('code', 'GOLD_SCALPER'); fd.append('version', '1.2');
    fd.append('active', '1'); fd.append('grant_all', '1');
    fd.append('file', new Blob(['FAKE-EX5']), 'GoldScalper.ex5');
    r = await admin.post('/admin/eas', fd);
    assert.match(r.text, /EA added/);

    r = await admin.post('/admin/users', { name: 'Bob', email: 'bob@test.com', password: 'bobpass123', max_accounts: '10', ea: '1' });
    assert.match(r.text, /User bob@test.com created/);

    const bob = client(base);
    r = await bob.post('/login', { email: 'bob@test.com', password: 'bobpass123' });
    assert.match(r.text, /Gold Scalper/);
    r = await bob.get('/download/1');
    assert.strictEqual(r.text, 'FAKE-EX5');
    // feature usage: members' page views are counted, admins are left out unless asked
    await new Promise((ok) => setTimeout(ok, 50));
    r = await admin.get('/admin/usage');
    assert.match(r.text, /Feature usage/);
    assert.match(r.text, /id="f-my-eas"[\s\S]*?<td class="right">1<\/td>/);
    assert.match(r.text, /id="f-ea-download"[\s\S]*?<td class="right">1<\/td>/);
    assert.match(r.text, /Too new to judge/);
    r = await admin.post('/admin/usage/support?p=30', { status: 'remove', note: 'test note' });
    assert.match(r.text, /Your decisions[\s\S]*test note/);
    assert.match((await bob.get('/dashboard')).text, /window.__FT=/);
    // security headers, and a password change signs out other devices
    const hr = await fetch(base + '/login');
    assert.strictEqual(hr.headers.get('x-frame-options'), 'DENY');
    assert.strictEqual(hr.headers.get('x-content-type-options'), 'nosniff');
    const bob2 = client(base);
    await bob2.post('/login', { email: 'bob@test.com', password: 'bobpass123' });
    assert.match((await bob2.get('/dashboard')).text, /Gold Scalper/);
    // My EAs: setup steps with the next step open, own stylesheet
    { const d = (await bob2.get('/dashboard')).text;
      assert.match(d, /data-setup/); assert.match(d, /Add your trading account/); assert.match(d, /data-pf-tab="nt8"/); assert.match(d, /\/platforms\/quantower\.svg/); assert.match(d, /myeas\.css/); }
    // student intro: not for regular members, on for admins
    assert.equal(JSON.parse((await bob2.get('/api/intro')).text).ok, false);
    assert.doesNotMatch((await bob2.get('/dashboard')).text, /intro\.js/);
    assert.equal(JSON.parse((await admin.get('/api/intro?reveal=1')).text).ok, true);
    r = await bob.post('/password', { current: 'bobpass123', password: 'bobnewpass1' });
    assert.match(r.text, /Other devices are signed out/);
    assert.doesNotMatch((await bob2.get('/dashboard')).text, /Gold Scalper/);
    assert.match((await bob.get('/dashboard')).text, /Gold Scalper/);
    await bob.post('/password', { current: 'bobnewpass1', password: 'bobpass123' });
    assert.match((await bob.get('/dashboard')).text, /Gold Scalper/);

    assert.strictEqual((await check('GOLD_SCALPER', '1001')).valid, false);
    for (let i = 0; i < 10; i++) await bob.post('/accounts', { account_number: String(1001 + i) });
    r = await bob.post('/accounts', { account_number: '9999' });
    assert.match(r.text, /maximum number of accounts|at most 10/);
    r = await bob.post('/accounts', { account_number: 'abc' });
    const c = await check('GOLD_SCALPER', '1001');
    assert.strictEqual(c.valid, true, JSON.stringify(c));
    assert.strictEqual((await check('GOLD_SCALPER', '9999')).valid, false);
    assert.strictEqual((await check('OTHER_EA', '1001')).valid, false);

    // pending signup cannot download or add accounts
    const eve = client(base);
    r = await eve.post('/signup', { name: 'Eve', email: 'eve@test.com', password: 'evepass123' });
    assert.match(r.text, /waiting for approval/);
    assert.strictEqual((await eve.get('/download/1')).status, 404);
    await eve.post('/accounts', { account_number: '5555' });
    assert.strictEqual((await check('GOLD_SCALPER', '5555')).valid, false);
    assert.strictEqual((await eve.get('/admin')).status, 404);

    // approve → access to all EAs
    r = await admin.get('/admin');
    const eveId = r.text.match(/\/admin\/users\/(\d+)\/approve/)[1];
    await admin.post(`/admin/users/${eveId}/approve`);
    await eve.post('/accounts', { account_number: '5555' });
    assert.strictEqual((await check('GOLD_SCALPER', '5555')).valid, true);

    // expiry and disable
    await admin.post(`/admin/users/${eveId}`, { name: 'Eve', status: 'active', max_accounts: '10', expires_at: '2020-01-01', ea: '1' });
    assert.strictEqual((await check('GOLD_SCALPER', '5555')).message, 'License expired');
    await admin.post(`/admin/users/${eveId}`, { name: 'Eve', status: 'disabled', max_accounts: '10', expires_at: '', ea: '1' });
    assert.strictEqual((await check('GOLD_SCALPER', '5555')).valid, false);
    assert.match((await eve.get('/dashboard')).text, /Sign in/);

    // free trial: instant access, one account, one trial per MT5 account, admin marks paid
    process.env.TRIAL_DAYS = '15';
    assert.match((await client(base).get('/')).text, /15-day free trial/);
    const tia = client(base);
    r = await tia.post('/signup', { name: 'Tia', email: 'tia@test.com', password: 'tiapass123' });
    // new sign-ups get the guided set-up first; answers save to the profile
    assert.match(r.text, /Set up your desk/);
    r = await tia.post('/start', { name: 'Tia', style: 'day', market: 'gold', acct: 'eval', firm: 'ftmo', goal: 'pass', pain: 'bogus', done: '1', reset: '1' });
    assert.match(r.text, /Free trial: 15 days left/);
    r = await tia.get('/settings');
    assert.match(r.text, /value="ftmo" checked/);
    assert.match(r.text, /value="day" checked/);
    assert.doesNotMatch(r.text, /value="bogus"/);
    await tia.post('/accounts', { account_number: '7777' });
    assert.strictEqual((await check('GOLD_SCALPER', '7777')).valid, true);
    r = await tia.post('/accounts', { account_number: '7778' });
    assert.match(r.text, /at most 1 accounts/);
    const tom = client(base);
    await tom.post('/signup', { name: 'Tom', email: 'tom@test.com', password: 'tompass123' });
    r = await tom.post('/accounts', { account_number: '7777' });
    assert.match(r.text, /already used a free trial/);
    r = await admin.get('/admin');
    const tiaId = r.text.match(/href="\/admin\/users\/(\d+)"><strong>Tia/)[1];
    await admin.post(`/admin/users/${tiaId}`, { name: 'Tia', status: 'active', max_accounts: '1', expires_at: '2020-01-01', ea: '1' });
    assert.match((await tia.get('/dashboard')).text, /free trial has ended/);
    assert.strictEqual((await check('GOLD_SCALPER', '7777')).valid, false);
    // pricing: trial-ended banner links to plans; picking a plan is saved for the admin
    assert.match((await tia.get('/dashboard')).text, /href="\/pricing">See plans/);
    r = await client(base).get('/pricing');
    assert.match(r.text, /Most popular/);
    assert.match(r.text, /data-billing="annual" hidden><s class="pl-was">\$30<\/s><b>\$15<\/b>/);   // launch price: regular price struck through
    assert.match(r.text, /Compare plans/);
    assert.match((await client(base).get('/subscribe?plan=pro')).text, /free trial|Create your account/);   // signed out: sign up first
    r = await tia.get('/subscribe?plan=journal&billing=annual');
    assert.match(r.text, /Journal · Annual/);
    assert.match(r.text, /\$132 USD/);
    assert.match((await tia.post('/subscribe', { plan: 'journal', billing: 'annual' })).text, /accept the Terms of service/);   // no tick, no payment
    r = await tia.post('/subscribe', { plan: 'journal', billing: 'annual', agree: '1' });
    assert.match((await admin.get('/admin')).text, /wants a plan/);
    assert.match((await admin.get(`/admin/users/${tiaId}`)).text, /Requested on the site: <strong>Journal<\/strong>, annual/);
    // Journal plan: 3 accounts, only the JOURNAL EA, a year added
    r = await admin.post(`/admin/users/${tiaId}/paid`, { plan: 'journal', billing: 'annual' });
    assert.match(r.text, /marked as paid on Journal \(annual\)/);
    let tu = db.prepare('SELECT * FROM users WHERE id = ?').get(tiaId);
    assert.strictEqual(tu.max_accounts, 3);
    assert.strictEqual(tu.plan_request, '');
    assert.ok(Date.parse(tu.expires_at + 'Z') - Date.now() > 360 * 864e5);
    assert.strictEqual((await check('GOLD_SCALPER', '7777')).valid, false);       // not in the Journal plan
    // KATANA plan: every EA, 3 accounts
    r = await admin.post(`/admin/users/${tiaId}/paid`, { plan: 'katana', billing: 'monthly' });
    assert.match(r.text, /marked as paid/);
    assert.strictEqual(db.prepare('SELECT max_accounts FROM users WHERE id = ?').get(tiaId).max_accounts, 3);
    assert.strictEqual((await check('GOLD_SCALPER', '7777')).valid, true);
    assert.doesNotMatch((await tia.get('/dashboard')).text, /Free trial/);

    // referrals: friend signs up through Tia's link, gets 20% off the first payment, Tia gets 30 days when it is paid
    const refLink = (await tia.get('/dashboard')).text.match(/id="ref-link">https?:\/\/[^/]+(\/r\/[A-Z0-9]+)</)[1];
    const ria = client(base);
    await ria.get(refLink);
    assert.match((await ria.get('/pricing')).text, /Referral code [A-Z0-9]+/);
    await ria.post('/signup', { name: 'Ria', email: 'ria@test.com', password: 'secret123' });
    r = await ria.get('/subscribe?plan=katana&billing=monthly');
    assert.match(r.text, /20% off first payment/);
    assert.match(r.text, /\$16\.00 USD/);
    const riaId = db.prepare("SELECT id FROM users WHERE email = 'ria@test.com'").get().id;
    assert.match((await admin.get(`/admin/users/${riaId}`)).text, /Referred by .*tia/);
    const tiaExp = db.prepare('SELECT expires_at FROM users WHERE id = ?').get(tiaId).expires_at;
    r = await admin.post(`/admin/users/${riaId}/paid`, { plan: 'katana', billing: 'monthly' });
    assert.match(r.text, /Affiliate tia@test.com earns \$3\.20/);                     // 20% of the $16 she paid
    const tiaExp2 = db.prepare('SELECT expires_at FROM users WHERE id = ?').get(tiaId).expires_at;
    assert.strictEqual(tiaExp2, tiaExp);                                                // no free days any more
    r = await admin.post(`/admin/users/${riaId}/paid`, { plan: 'katana', billing: 'monthly' });   // every payment earns
    assert.match(r.text, /earns \$4\.00/);
    assert.doesNotMatch((await ria.get('/subscribe?plan=katana')).text, /off first payment/);
    assert.match((await tia.get('/dashboard')).text, /1 joined · 1 paid/);
    // affiliate page: commissions wait for the hold days, then the admin pays them
    r = await tia.get('/affiliate');
    assert.match(r.text, /Get paid every month/);
    assert.match(r.text, /Ri•+/);                                                       // name cut short
    assert.doesNotMatch(r.text, /ria@test\.com/);
    assert.match(r.text, /\$7\.20 counting soon/);
    assert.doesNotMatch((await admin.get('/admin/affiliates')).text, /Mark \$/);
    db.prepare("UPDATE commissions SET ready_at = datetime('now', '-1 minute')").run();
    await tia.post('/affiliate/payout', { payout_method: 'Interac · tia@test.com' });
    r = await admin.get('/admin/affiliates');
    assert.match(r.text, /Interac · tia@test.com/);
    r = await admin.post(`/admin/affiliates/${tiaId}/paid`);
    assert.match(r.text, /\$7\.20 marked as paid to tia@test.com/);
    assert.match((await tia.get('/affiliate')).text, /Interac · tia@test.com/);       // in her payout history
    r = await admin.post('/admin/affiliates/settings', { aff_ea_pct: '25', aff_mentor_flat: '200', aff_friend_pct: '10', aff_min_payout: '50', aff_hold_days: '14', aff_cookie_days: '60' });
    assert.match(r.text, /Affiliate settings saved/);
    assert.match((await tia.get('/dashboard')).text, /<b>10% off<\/b>.*<b>25%<\/b>/s);
    db.prepare("DELETE FROM settings WHERE key LIKE 'aff_%'").run();
    // public page: off by default, then on with a username; the referral link sits behind it
    assert.strictEqual((await anonGet(base, '/@tiatrades')).status, 404);
    r = await tia.post('/profile', { on: '1', handle: '@TiaTrades', name: 'Tia K', bio: 'Gold scalper <b>', ig: 'https://instagram.com/tia.fx/', stats: '1', join: '1' });
    assert.match(r.text, /live at 5abifx.com\/@tiatrades/);
    r = await anonGet(base, '/@tiatrades');
    assert.strictEqual(r.status, 200);
    assert.match(r.text, /Tia K/);
    assert.match(r.text, /Gold scalper &lt;b&gt;/);
    assert.match(r.text, /instagram.com\/tia.fx"/);
    assert.match(r.text, /href="\/r\/[A-Z0-9]+\?to=signup"/);
    assert.doesNotMatch(r.text, /tia@test\.com/);
    assert.strictEqual(db.prepare('SELECT SUM(n) AS n FROM ref_clicks WHERE user_id = ?').get(tiaId).n, 2);   // Ria's /r/ visit + this one
    r = await ria.post('/profile', { on: '1', handle: 'tiatrades' });
    assert.match(r.text, /@tiatrades is taken/);
    process.env.TRIAL_DAYS = '0';

    // public info pages, 404 and link preview tags
    const anon = client(base);
    for (const u of ['/faq', '/terms', '/privacy']) assert.strictEqual((await anon.get(u)).status, 200, u);
    r = await anon.get('/help/ea-blocked');
    assert.strictEqual(r.status, 200);
    assert.match(r.text, /AutoTrading disabled by server/);
    assert.match(r.text, /EA add-on/);
    r = await tia.get('/help/ea-blocked');
    assert.match(r.text, /<option value="7777" selected/);
    assert.match((await tia.get('/dashboard')).text, /help\/ea-blocked/);
    r = await anon.get('/no-such-page');
    assert.strictEqual(r.status, 404);
    assert.match(r.text, /doesn&#39;t exist|doesn't exist/);
    assert.match((await anon.get('/')).text, /property="og:image" content="http:\/\/127\.0\.0\.1:\d+\/og\.png\?v=3"/);
    // mentorship page is hidden from the public (owner, 2026-11-23): visitors go home, no links anywhere
    assert.strictEqual((await anonGet(base, '/mentorship')).status, 302);
    assert.doesNotMatch((await anon.get('/mentorship')).text, /og-mentorship/);           // lands on home
    assert.strictEqual((await anonGet(base, '/mentorship/claim')).status, 302);
    assert.strictEqual((await anon.post('/mentorship/checkout', { plan: 'full' })).status, 404);
    assert.strictEqual((await anon.get('/mentorship/agreement')).status, 200);
    assert.doesNotMatch((await anon.get('/')).text, /href="\/mentorship/);
    assert.doesNotMatch((await anon.get('/sitemap.xml')).text, /mentorship/);
    assert.doesNotMatch((await anon.get('/robots.txt')).text, /mentorship/);
    process.env.MENTORSHIP_PUBLIC = '1';
    assert.match((await anon.get('/mentorship')).text, /property="og:image" content="[^"]+\/og-mentorship\.png\?v=3"/);
    r = await anon.get('/why');                                                   // with vs without showcase
    assert.strictEqual(r.status, 200);
    assert.match(r.text, /Smaller damage/);
    assert.match(r.text, /esma\.europa\.eu/);                                    // facts carry their source
    assert.match((await tia.get('/why')).text, /href="\/pricing">See plans/);
    assert.match((await anon.get('/')).text, /href="\/why"/);
    assert.match((await fetch(base + '/robots.txt').then((x) => x.text())), /Disallow: \//);
    const robots = await fetch(base + '/robots.txt').then((x) => x.text());
    assert.match(robots, /User-agent: GPTBot\nDisallow: \//);                     // AI training bots stay out
    assert.match(robots, /User-agent: \*\nAllow: \/\$\nAllow: \/katana\n[\s\S]*Allow: \/pricing\n/);     // search and AI search bots read public pages
    assert.match(robots, /Sitemap: https:\/\/5abifx\.com\/sitemap\.xml/);
    const sm = await fetch(base + '/sitemap.xml').then((x) => x.text());
    assert.match(sm, /<loc>https:\/\/5abifx\.com\/katana<\/loc>/);
    for (const p of ['/', '/katana', '/trade-journal', '/faq']) {
      const h = await fetch(base + p).then((x) => x.text());
      assert.match(h, /<link rel="canonical" href="https:\/\/5abifx\.com\//, p);
      assert.match(h, /application\/ld\+json/, p);
      assert.doesNotMatch(h, /Compass/i, p);                                       // indicator stays private
    }
    assert.doesNotMatch(robots, /OAI-SearchBot|PerplexityBot/);

    // Sign in with Google: fake token endpoint returns an ID token for a verified Gmail address
    const http = require('http');
    let claims = {};
    const tokenSrv = http.createServer((q, s2) => {
      const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
      s2.setHeader('content-type', 'application/json');
      s2.end(JSON.stringify({ id_token: `${b64({ alg: 'RS256' })}.${b64(claims)}.sig` }));
    }).listen(0);
    Object.assign(process.env, { GOOGLE_CLIENT_ID: 'cid.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'secret',
      GOOGLE_TOKEN_URL: `http://127.0.0.1:${tokenSrv.address().port}/token`, TRIAL_DAYS: '15' });
    const gUser = client(base);
    assert.match((await gUser.get('/signup')).text, /Start free trial with Google/);
    r = await gUser.post('/signup', { name: 'Fake', email: 'fake@test.com', password: 'fakepass123' });
    assert.match(r.text, /sign up with your Google account/);
    r = await gUser.get('/auth/google');
    assert.match(r.location, /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?.*client_id=cid/);
    const state = new URL(r.location).searchParams.get('state');
    r = await gUser.get(`/auth/google/callback?state=wrong&code=abc`);
    assert.match(r.text, /Google sign in failed/);
    await gUser.get('/auth/google');
    claims = { iss: 'https://accounts.google.com', aud: 'cid.apps.googleusercontent.com', sub: 'g-123', email: 'gina@gmail.com', email_verified: true, name: 'Gina', exp: Date.now() / 1000 + 600 };
    const st2 = new URL((await gUser.get('/auth/google')).location).searchParams.get('state');
    r = await gUser.get(`/auth/google/callback?state=${st2}&code=abc`);
    assert.match(r.text, /Set up your desk/);
    assert.match(r.text, /"name":"Gina"/);
    r = await gUser.post('/start', { done: '1' });   // Skip keeps the Google name
    assert.match(r.text, /Free trial: 15 days left/);
    assert.match(r.text, /Welcome, Gina/);
    // signing in again with the same Google account reuses the account, no new trial
    const gAgain = client(base);
    const st3 = new URL((await gAgain.get('/auth/google')).location).searchParams.get('state');
    r = await gAgain.get(`/auth/google/callback?state=${st3}&code=abc`);
    assert.match(r.text, /Welcome, Gina/);
    assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'gina@gmail.com'").get().n, 1);
    // wrong audience is rejected
    claims = { ...claims, aud: 'someone-else', sub: 'g-999', email: 'x@gmail.com' };
    const gBad = client(base);
    const st4 = new URL((await gBad.get('/auth/google')).location).searchParams.get('state');
    assert.match((await gBad.get(`/auth/google/callback?state=${st4}&code=abc`)).text, /Google sign in failed/);
    assert.ok(state);
    tokenSrv.close();
    for (const k of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_TOKEN_URL']) delete process.env[k];
    process.env.TRIAL_DAYS = '0';

    // cross-site post blocked
    const xr = await fetch(base + '/accounts', { method: 'POST', headers: { origin: 'https://evil.com' } });
    assert.strictEqual(xr.status, 403);

    // ---------- trade journal ----------
    const fdj = new FormData();
    fdj.append('name', 'Trade Journal'); fdj.append('code', 'JOURNAL'); fdj.append('version', '1.0'); fdj.append('active', '1');
    r = await admin.post('/admin/eas', fdj);
    assert.match(r.text, /EA added/);
    assert.doesNotMatch((await bob.get('/dashboard')).text, /href="\/journal"/);   // not licensed yet
    assert.match((await bob.get('/journal')).text, /not part of your plan/);
    r = await admin.get('/admin');
    const bobId = r.text.match(/\/admin\/users\/(\d+)">\s*<strong>Bob/)?.[1] || r.text.match(/href="\/admin\/users\/(\d+)"><strong>Bob/)[1];
    await admin.post(`/admin/users/${bobId}`, [['name', 'Bob'], ['status', 'active'], ['max_accounts', '10'], ['expires_at', ''], ['ea', '1'], ['ea', '2']]);
    r = await bob.get('/journal');
    assert.match(r.text, /No trades yet/);
    assert.match(r.text, /dashboard#key/);                    // journal points to My Tools for the key and downloads
    const key = (await bob.get('/dashboard')).text.match(/<code class="block" data-key="([0-9a-f]{32})">/)[1];

    const send = (body) => fetch(`${base}/api/journal/trades`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const trade = { position_id: '777', symbol: 'XAUUSD', side: 'BUY', lots: 0.5, entry: 2641.2, exit: 2668.9, sl: 2631.2, tp: 2668.9, digits: 2,
      open_time: '2026-10-28T14:32:00', close_time: '2026-10-28T16:05:00', profit: 1390, commission: -5, swap: 0, net: 1385,
      pips: 277, r: 2.77, risk_money: 500, risk_pct: 1, pct: 2.77, tf: 'M5',
      partials: [{ time: '2026-10-28T15:12:00', price: 2655, lots: 0.25, profit: 345 }, { time: '2026-10-28T16:05:00', price: 2668.9, lots: 0.25, profit: 1045 }],
      candles: [[1793197800, 2640, 2642, 2639, 2641.5], [1793198100, 2641.5, 2650, 2641, 2649]] };
    let jr = await send({ key: 'wrong', account: '1001', trade });
    assert.strictEqual(jr.status, 403);
    jr = await send({ key, account: '424242', trade });
    assert.strictEqual(jr.status, 403);                        // account not registered
    jr = await send({ key, account: '1001', currency: 'USD', trade });
    assert.strictEqual(jr.status, 200, await jr.text());
    jr = await send({ key, account: '1001', currency: 'USD', trade: { ...trade, net: 1390 } });   // resend updates, no duplicate
    assert.strictEqual(jr.status, 200);
    // NinjaTrader / Quantower journals: account names (Sim101), platform tag on the account tab
    await admin.post(`/admin/users/${bobId}`, [['name', 'Bob'], ['status', 'active'], ['max_accounts', '12'], ['expires_at', ''], ['ea', '1'], ['ea', '2']]);
    r = await bob.post('/accounts', { account_number: 'bad name!' });
    assert.match(r.text, /letters, digits/);
    r = await bob.post('/accounts', { account_number: 'Sim101' });
    assert.match(r.text, /Account Sim101 added/);
    assert.strictEqual((await check('JOURNAL', 'Sim101')).valid, true);
    jr = await send({ key, platform: 'NinjaTrader', account: 'Sim101', broker: 'Simulation', currency: 'USD',
      trade: { ...trade, position_id: 'NT1793200000MNQ', symbol: 'MNQ', candles: [] } });
    assert.strictEqual(jr.status, 200, await jr.text());
    r = await bob.get('/journal?account=Sim101');
    assert.match(r.text, /MNQ/);
    assert.match(r.text, /class="plat">NT8</);
    { const d = (await bob.get('/dashboard')).text;          // My Tools: per-platform downloads, the NT8 tab opens after an NT8 trade
      assert.match(d, /data-pf="nt8"/); assert.match(d, /Trade journal for NinjaTrader 8/); assert.match(d, /Download coming soon/); }
    assert.strictEqual((await bob.get('/download/2/nt8')).status, 404);   // nothing uploaded yet
    await bob.post('/accounts/' + (await bob.get('/dashboard')).text.match(/\/accounts\/(\d+)\/delete" onsubmit="return confirm\('Remove account Sim101/)[1] + '/delete', {});
    await admin.post(`/admin/users/${bobId}`, [['name', 'Bob'], ['status', 'active'], ['max_accounts', '10'], ['expires_at', ''], ['ea', '1'], ['ea', '2']]);
    r = await bob.get('/journal');
    assert.match(r.text, /XAUUSD/);
    // the removed Sim101 account keeps its trade in All accounts, marked Ended, plus the MT5 trade
    assert.strictEqual(new Set(r.text.match(/href="\/journal\/\d+"/g) || []).size, 2);
    assert.match(r.text, /class="tag st st-ended">Ended</);
    assert.match(r.text, /Account history/);
    r = await bob.post('/journal/accounts/Sim101/status?back=%2Fjournal%3Faccount%3DSim101', { status: 'blown' });
    assert.match(r.text, /marked blown/);
    assert.match(r.text, /class="tag st st-blown">Blown</);
    assert.match(r.text, /Its 1 trades stay in your journal, calendar and stats/);
    // Prop accounts page: costs and payouts, totals, blown vs paid out
    r = await bob.post('/journal/accounts/money', { account: 'Sim101', kind: 'fee', amount: '99', day: '2026-11-01', note: 'Test fee' });
    assert.match(r.text, /Account fee of \$99\.00 added/);
    assert.match(r.text, /Net result/);
    assert.match(r.text, /−\$99\.00/);
    assert.match(r.text, /Mark at least one account/);
    assert.match(r.text, /Fees and payouts/);
    { const C = require('../src/propbook').compare(
        [[{ close_time: '2026-11-02T10:00', net: -500, lots: 2, sl: 1, risk_pct: 2 }, { close_time: '2026-11-02T11:00', net: -500, lots: 2, sl: 0, risk_pct: 2 }]],
        [[{ close_time: '2026-11-03T10:00', net: 300, lots: 1, sl: 1, risk_pct: 0.5 }]]);
      assert.strictEqual(C.rows.length > 5, true);
      assert.match(C.lines.join(' '), /Risk: blown accounts risked/); }
    r = await bob.post('/journal/accounts/Sim101/delete', {});   // a removed account's trades can be deleted for good
    assert.match(r.text, /Deleted 1 trade of account Sim101/);
    r = await bob.get('/journal');
    assert.strictEqual(new Set(r.text.match(/href="\/journal\/\d+"/g) || []).size, 1);
    const tid = r.text.match(/href="\/journal\/(\d+)"/)[1];
    assert.match(r.text, /Share report/);
    // trade page: TradingView chart + replay, served from our own copy of the library
    assert.match((await bob.get(`/journal/${tid}`)).text, /id="tv-chart"/);
    const lw = await fetch(base + '/vendor/lightweight-charts.js');
    assert.strictEqual(lw.status, 200);
    assert.match(lw.headers.get('content-type'), /javascript/);
    r = await bob.get('/journal/desk');
    assert.strictEqual(r.status, 200);
    assert.match(r.text, /The Desk starts after 10 closed trades/);
    r = await bob.get('/journal/report');
    assert.match(r.text, /id="report-data"/);
    assert.doesNotMatch(r.text.split('report-data')[1], /\d{6,}/);   // no full account number in the card data
    r = await bob.get('/journal');
    r = await bob.post(`/journal/${tid}`, { setup: 'London breakout', emotion: 'Calm', rating: '5', notes: 'Clean <b>setup</b>' });
    assert.match(r.text, /Review saved/);
    assert.match(r.text, /Clean &lt;b&gt;setup&lt;\/b&gt;/);
    assert.match(r.text, /"partials":\[\{"time":"2026-10-28T15:12:00"/);          // final close is not a partial
    // Log trade: chips + grade on an EA trade, a hand-logged trade, a no-trade day, quick tagging
    assert.match(r.text, /TRADE RECAP/);
    assert.match(r.text, /value="A\+" checked/);                                   // 5 stars became A+
    r = await bob.post(`/journal/${tid}`, [['feel', 'Patient'], ['feel', 'FOMO'], ['feel_own', 'Tired'], ['mist', 'Entered early'], ['mist_own', ''], ['grade', 'B'], ['followed', 'Partly'], ['notes', 'ok']]);
    assert.match(r.text, /value="Tired" checked/);
    assert.match(r.text, /value="B" checked/);
    assert.strictEqual(db.prepare('SELECT emotion, grade, followed, mistakes FROM journal_trades WHERE id = ?').get(tid).emotion, 'Patient, FOMO, Tired');
    r = await bob.get('/journal/log');
    assert.match(r.text, /Continue your draft\?/);
    r = await bob.post('/journal/log', { kind: 'trade', account: '0', symbol: 'eurusd', side: 'SELL', entry: '1.0850', sl: '1.0870', exit: '1.0810', net: '200', open_time: '2026-10-29T09:00', close_time: '2026-10-29T10:00', feel: 'Calm', grade: 'A' });
    assert.match(r.text, /Trade saved/);
    assert.match(r.text, /Logged by hand/);
    assert.match(r.text, /\+2\.00R/);
    assert.match((await bob.post('/journal/log', { kind: 'trade', symbol: 'X' })).text, /Type the result/);
    assert.match((await bob.post('/journal/log', { kind: 'trade', account: '999999', symbol: 'X', net: '1' })).text, /Pick one of your accounts/);
    r = await bob.post('/journal/log', { kind: 'none', day: '2026-10-30', why: 'News day', feel: 'Calm' });
    assert.match(r.text, /No-trade day saved/);
    assert.match(r.text, /No trade<\/span>/);
    assert.match(r.text, /Manual trades/);
    r = await bob.get('/journal/tag');
    assert.strictEqual(r.status, 200);
    assert.match((await bob.get('/journal/insights?tab=overview')).text, /Feelings and grades/);
    db.prepare("DELETE FROM journal_trades WHERE manual = 1").run();             // later checks count the EA trade only
    assert.strictEqual((await eve.get(`/journal/${tid}`)).status !== 200 || !(await eve.get(`/journal/${tid}`)).text.includes('XAUUSD'), true);

    // Mentor Mode: only students; Bob shares, asks about a trade, the mentor replies, Bob sees the reply
    assert.doesNotMatch((await bob.get(`/journal/${tid}`)).text, /Mentor review/);     // not a student
    assert.strictEqual((await bob.post(`/journal/${tid}/note`, { body: 'hi' })).status, 404);
    db.prepare("UPDATE users SET student = 1 WHERE email = 'bob@test.com'").run();
    r = await bob.get(`/journal/${tid}`);
    assert.match(r.text, /Share my journal with my mentor/);
    assert.strictEqual((await admin.get(`/mentor/trade/${tid}`)).status, 404);          // not shared yet
    await bob.post('/journal/mentor/share', { share: '1', back: `/journal/${tid}` });
    r = await bob.post(`/journal/${tid}/note`, { body: 'Was my <stop> too tight?' });
    assert.match(r.text, /Sent to your mentor/);
    assert.match(r.text, /Waiting for your mentor/);
    r = await admin.get('/mentor');
    assert.match(r.text, /Was my &lt;stop&gt; too tight\?/);
    assert.match(r.text, /<em class="[^"]*\bcount">1<\/em>/);
    r = await admin.get(`/mentor/trade/${tid}`);
    assert.match(r.text, /London breakout/);
    assert.match(r.text, /Account ••01/);
    assert.doesNotMatch(r.text, /Account 1001/);
    r = await admin.post(`/mentor/trade/${tid}/note`, { body: 'Stop was fine, entry was early.' });
    assert.match(r.text, /Sent\. The student sees it/);
    assert.doesNotMatch((await admin.get('/mentor')).text, /<em class="[^"]*\bcount">/);
    r = await bob.get('/journal/mentor');
    assert.match(r.text, /1 new from mentor/);
    assert.match(r.text, /<em class="[^"]*\bcount">1<\/em>/);
    r = await bob.get(`/journal/${tid}`);
    assert.match(r.text, /Stop was fine, entry was early\./);
    assert.doesNotMatch((await bob.get('/journal/mentor')).text, /new from mentor/);   // read now
    assert.strictEqual((await bob.post(`/mentor/trade/${tid}/note`, { body: 'x' })).status, 404);   // students cannot post as mentor
    await bob.post('/journal/mentor/share', { share: '0' });
    assert.strictEqual((await admin.get(`/mentor/trade/${tid}`)).status, 404);          // stopped sharing
    db.prepare("UPDATE users SET student = 0 WHERE email = 'bob@test.com'").run();

    // insights: locked under 10 trades, then a revenge-trade pattern shows up
    assert.match((await bob.get('/journal')).text, /Insights unlock after 10 closed trades\. 1 so far/);
    for (let i = 0; i < 6; i++) {
      const d = String(10 + i).padStart(2, '0');
      await send({ key, account: '1001', currency: 'USD', trade: { position_id: `L${i}`, symbol: 'EURUSD', side: 'SELL', lots: 1, net: -100, r: -1, open_time: `2026-10-${d}T18:00:00`, close_time: `2026-10-${d}T18:40:00` } });
      await send({ key, account: '1001', currency: 'USD', trade: { position_id: `R${i}`, symbol: 'EURUSD', side: 'SELL', lots: 1, net: -50, r: -0.5, open_time: `2026-10-${d}T18:45:00`, close_time: `2026-10-${d}T19:00:00` } });
    }
    r = await bob.get('/journal');
    assert.match(r.text, /<b>6 revenge trades<\/b>/);
    assert.match(r.text, /Last 90 days · 13 trades/);
    assert.match(r.text, /Edge score/);
    assert.match(r.text, /href="\/journal\/insights"/);
    // full Insights page: score, focus, leaks with a Fix line, charts, prop firm guard per account
    r = await bob.get('/journal/insights?tab=overview');
    assert.match(r.text, /What your habits cost you/);
    assert.match(r.text, /Fix one\. Watch what changes\./);
    assert.match(r.text, /data-ig-fix=/);
    assert.match(r.text, /Equity and drawdown/);                                   // charts kept in the Deep dive
    assert.match((await bob.get('/journal/insights')).text, /Trader Awareness Test|Trader DNA/);   // DNA opens first
    assert.match((await bob.get('/journal/insights?tab=prop')).text, /Pick an account above/);
    // monthly recap: a story with the month's result, win rate and focus
    r = await bob.get('/journal/recap');
    assert.match(r.text, /data-mr[\s\S]*Monthly recap[\s\S]*How often you were right[\s\S]*Your focus for/);
    // Time and Habits tabs, journal hero + recap
    assert.match((await bob.get('/journal/insights?tab=time')).text, /Session clock[\s\S]*Sessions, ranked[\s\S]*Candle clock[\s\S]*BEFORE THE OPEN[\s\S]*Hour by weekday/);
    assert.match((await bob.get('/journal/insights?tab=time&tz=mt5')).text, /MT5 server time/);
    assert.match((await bob.get('/journal/insights?tab=habits')).text, /Trade number of the day[\s\S]*After a win, after a loss/);
    r = await bob.get('/journal');   // Recent trades card removed 2026-12-12 (the calendar's day panel lists the trades)
    assert.match(r.text, /class="ov-hero jv-hero"[\s\S]*id="cal"[\s\S]*This week[\s\S]*Last session/);
    assert.doesNotMatch(r.text, /rc-recent/);
    assert.match((await bob.get('/journal/insights?days=all&tab=overview')).text, /selected>All time/);   // period chip only on time tabs
    assert.doesNotMatch((await bob.get('/journal/insights?tab=dna')).text, /Last 90 days/);
    r = await bob.get('/journal/insights?account=1001&days=all&tab=prop');
    assert.match(r.text, /Your firm's rules/);
    r = await bob.post('/journal/insights/limits', { account: '1001', daily: '5', max: '10', target: '8', start: '10000', consistency: '40', firm: 'ftmo' });
    assert.match(r.text, /Prop firm rules saved/);
    assert.match(r.text, /Room left today/);
    assert.match(r.text, /FTMO \(2-Step\)/);
    assert.match((await bob.get('/journal')).text, /Prop firm desk/);
    assert.match(r.text, /Worst day <b>−[\d.]+%<\/b>/);
    assert.match(r.text, /Set KATANA&#39;s daily loss limit to 3%/);
    r = await eve.post('/journal/insights/limits', { account: '1001', daily: '1' });
    assert.doesNotMatch(r.text, /Prop firm rules saved/);
    for (let i = 0; i < 6; i++) for (const p of ['L', 'R']) assert.ok(db.prepare("DELETE FROM journal_trades WHERE position_id = ?").run(p + i).changes);
    // stop moved to break-even before the EA saw it: no fake R, and the trader can type the real stop
    const be = { position_id: 'BE1', symbol: 'XAUUSD', side: 'BUY', lots: 0.1, entry: 3944.16, exit: 3948.03, sl: 3944.37, tp: 3964.62, digits: 2,
      open_time: '2026-11-03T04:17:00', close_time: '2026-11-03T04:56:00', net: 48.37, r: 23.03, risk_money: 2.1, risk_pct: 0.03, balance_after: 10048.37 };
    await send({ key, account: '1001', currency: 'USD', trade: be });
    let beRow = db.prepare("SELECT * FROM journal_trades WHERE position_id = 'BE1'").get();
    assert.strictEqual(beRow.r, null);
    assert.strictEqual(beRow.risk_pct, null);
    r = await bob.get(`/journal/${beRow.id}`);
    assert.match(r.text, /break-even or in profit/);
    r = await bob.post(`/journal/${beRow.id}/sl`, { sl: '3950' });
    assert.match(r.text, /must be below the entry/);
    r = await bob.post(`/journal/${beRow.id}/sl`, { sl: '3940.00' });
    assert.match(r.text, /This trade is \+0\.93R/);
    await send({ key, account: '1001', currency: 'USD', trade: be });          // EA re-send keeps the typed stop
    beRow = db.prepare("SELECT * FROM journal_trades WHERE position_id = 'BE1'").get();
    assert.strictEqual(beRow.sl, 3940);
    assert.ok(Math.abs(beRow.r - 0.93) < 0.01);
    assert.ok(Math.abs(beRow.risk_money - 52) < 0.5 && beRow.risk_pct > 0.5 && beRow.risk_pct < 0.53);
    assert.match((await bob.get(`/journal/${beRow.id}`)).text, /\(edited\)/);
    assert.strictEqual(db.prepare("DELETE FROM journal_trades WHERE position_id = 'BE1'").run().changes, 1);

    // calendar: the trade's day is on the October 2026 calendar
    r = await bob.get('/journal');
    assert.match(r.text, /October 2026/);
    assert.match(r.text, /data-day="2026-10-28"/);
    // hiding an account: out of the tabs and "All accounts", trades kept, can be shown again
    r = await bob.get('/journal?account=1001');
    assert.match(r.text, /Hide this account/);
    r = await bob.post('/journal/accounts/1001/hide?back=%2Fjournal', {});
    assert.match(r.text, /Account 1001 is hidden/);
    assert.match(r.text, /Hidden accounts/);
    assert.doesNotMatch(r.text, /href="\/journal\/\d+"/);
    assert.doesNotMatch((await bob.get('/journal/insights')).text, /\?account=1001/);
    r = await bob.get('/journal?hidden=1');
    assert.match(r.text, /\/journal\/accounts\/1001\/show/);   // listed under the dial with its own Show again button
    r = await bob.get('/journal?account=1001');
    assert.match(r.text, /This account is hidden/);
    assert.match(r.text, /href="\/journal\/\d+"/);
    assert.strictEqual((await bob.post('/journal/accounts/1001/hide?back=https%3A%2F%2Fevil.com', {})).status, 200);   // open redirect refused
    r = await bob.post('/journal/accounts/1001/show?back=%2Fjournal', {});
    assert.match(r.text, /href="\/journal\/\d+"/);
    assert.doesNotMatch(r.text, /Hidden accounts/);
    // removing the account keeps its trades in the journal, calendar and "All accounts", marked Ended
    const accId = (await bob.get('/dashboard')).text.match(/action="\/accounts\/(\d+)\/delete"/)[1];
    await bob.post(`/accounts/${accId}/delete`, {});
    r = await bob.get('/journal');
    assert.match(r.text, /st-ended">Ended</);
    assert.match(r.text, /href="\/journal\/\d+"/);                               // still in the calendar
    r = await bob.get('/journal?account=1001');
    assert.match(r.text, /no longer on/);
    assert.match(r.text, /href="\/journal\/\d+"/);
    r = await bob.post('/journal/accounts/1001/delete', {});
    assert.match(r.text, /Deleted 1 trade of/);

    // Auction Compass: students only. Paid plans and EA ticks do not unlock it; the admin's Student switch does
    const fdc = new FormData();
    fdc.append('name', 'Auction Compass'); fdc.append('code', 'COMPASS'); fdc.append('version', '1.1'); fdc.append('active', '1');
    fdc.append('file', new Blob(['FAKE-EX5']), '5ABI_Auction_Compass.ex5');
    assert.match((await admin.post('/admin/eas', fdc)).text, /EA added/);          // adding an EA ticks it for every active user
    let tc = await check('COMPASS', '7777');                                         // Tia: paid KATANA plan, not a student
    assert.strictEqual(tc.valid, false);
    assert.match(tc.message, /Only for 5ABI\.FX students/);
    r = await tia.get('/dashboard');
    const compassId = db.prepare("SELECT id FROM eas WHERE code = 'COMPASS'").get().id;
    // members who are not students do not see it at all (no teaser card), and no download
    assert.doesNotMatch(r.text, /How to get access/);
    assert.doesNotMatch(r.text, /href="\/mentorship/);
    assert.doesNotMatch(r.text, new RegExp(`/download/${compassId}"`));
    assert.doesNotMatch(r.text, /Compass\.tpl/);
    assert.strictEqual((await tia.get(`/download/${compassId}`)).status, 404);
    assert.doesNotMatch((await client(base).get('/pricing')).text, /Compass/);
    // the admin marks Tia as a student: Compass unlocks on her account and shows on her dashboard
    const tiaRow = db.prepare('SELECT * FROM users WHERE id = ?').get(tiaId);
    r = await admin.get(`/admin/users/${tiaId}`);
    assert.match(r.text, /name="student"/);
    const tiaForm = { name: tiaRow.name, status: 'active', max_accounts: String(tiaRow.max_accounts), expires_at: tiaRow.expires_at.slice(0, 10), ea: '1' };
    await admin.post(`/admin/users/${tiaId}`, { ...tiaForm, student: '1' });
    assert.strictEqual((await check('COMPASS', '7777')).valid, true);
    assert.match((await admin.get('/admin')).text, /student<\/span>/);
    r = await tia.get('/dashboard');
    assert.match(r.text, /Auction Compass/);
    assert.match(r.text, /5ABI\.FX%20Ember%20Compass\.tpl/);
    assert.strictEqual((await tia.get(`/download/${compassId}`)).status, 200);
    // switching it off locks it again
    await admin.post(`/admin/users/${tiaId}`, tiaForm);
    assert.strictEqual((await check('COMPASS', '7777')).valid, false);
    // a trial user who is not a student does not get it; other EAs still work on the trial
    process.env.TRIAL_DAYS = '15';
    const tess = client(base);
    await tess.post('/signup', { name: 'Tess', email: 'tess@test.com', password: 'tesspass123' });
    await tess.post('/accounts', { account_number: '8888' });
    process.env.TRIAL_DAYS = '0';
    tc = await check('COMPASS', '8888');
    assert.strictEqual(tc.valid, false);
    assert.strictEqual((await check('GOLD_SCALPER', '8888')).valid, true);
    r = await tess.get('/dashboard');
    assert.doesNotMatch(r.text, new RegExp(`/download/${compassId}"`));
    assert.strictEqual((await tess.get(`/download/${compassId}`)).status, 404);

    // bulk tools: early members (no expiry, no trial, no plan) become students in one click
    await admin.post('/admin/users', { name: 'Early', email: 'early@test.com', password: 'earlypass1', max_accounts: '10', expires_at: '', ea: '1' });
    const earlyId = db.prepare("SELECT id FROM users WHERE email = 'early@test.com'").get().id;
    r = await admin.get('/admin');
    assert.match(r.text, /not marked as student yet/);
    r = await admin.post('/admin/users/early-students', {});
    assert.match(r.text, /marked as student/);
    assert.strictEqual(db.prepare('SELECT student FROM users WHERE id = ?').get(earlyId).student, 1);
    assert.strictEqual(db.prepare("SELECT student FROM users WHERE email = 'tess@test.com'").get().student, 0);   // trial user untouched
    assert.doesNotMatch((await admin.get('/admin')).text, /not marked as student yet/);
    r = await admin.post('/admin/users/bulk', `action=expiry&expires_at=2030-01-31&ids=${earlyId}&ids=${tiaId}`);
    assert.match(r.text, /2 users set to expire on 2030-01-31/);
    assert.strictEqual(db.prepare('SELECT expires_at FROM users WHERE id = ?').get(earlyId).expires_at, '2030-01-31 23:59:59');
    r = await admin.post('/admin/users/bulk', `action=student_off&ids=${earlyId}`);
    assert.match(r.text, /1 user no longer students/);
    r = await admin.post('/admin/users/bulk', `action=never&ids=${earlyId}`);
    assert.strictEqual(db.prepare('SELECT expires_at FROM users WHERE id = ?').get(earlyId).expires_at, null);

    // free trial for an existing user: bulk and from the user page
    r = await admin.post('/admin/users/bulk', `action=trial&trial_days=7&ids=${earlyId}`);
    assert.match(r.text, /1 user started a 7-day free trial/);
    let er = db.prepare('SELECT * FROM users WHERE id = ?').get(earlyId);
    assert.strictEqual(er.trial, 1);
    assert.ok(Math.abs(new Date(er.expires_at + 'Z') - Date.now() - 7 * 86400000) < 120000);
    assert.match((await admin.get(`/admin/users/${earlyId}`)).text, /Restart free trial/);
    r = await admin.post(`/admin/users/${earlyId}/trial`, { trial_days: '3' });
    assert.match(r.text, /3-day free trial started/);
    er = db.prepare('SELECT * FROM users WHERE id = ?').get(earlyId);
    assert.ok(Math.abs(new Date(er.expires_at + 'Z') - Date.now() - 3 * 86400000) < 120000);

    // Stripe: checkout for the picked plan, then the signed webhook switches the plan on
    {
      const http = require('http');
      const crypto = require('crypto');
      const calls = [];
      const fake = http.createServer((q, s2) => {
        let body = '';
        q.on('data', (c) => { body += c; });
        q.on('end', () => {
          calls.push({ method: q.method, url: q.url, body: new URLSearchParams(body), auth: q.headers.authorization });
          s2.setHeader('content-type', 'application/json');
          if (q.url === '/v1/checkout/sessions') return s2.end(JSON.stringify({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' }));
          if (q.url === '/v1/subscriptions/sub_1') return s2.end(JSON.stringify({ id: 'sub_1', metadata: { user_id: String(payId), plan: 'pro', billing: 'annual' } }));
          if (q.url === '/v1/coupons') return s2.end(JSON.stringify({ id: 'co_1' }));
          if (q.url === '/v1/subscriptions/sub_m') return s2.end(JSON.stringify({ id: 'sub_m', metadata: { kind: 'mentorship', user_id: String(payId), mplan: 'full' } }));
          if (q.url === '/v1/billing_portal/sessions') return s2.end(JSON.stringify({ url: 'https://billing.stripe.com/p/session/x' }));
          s2.statusCode = 404; s2.end('{}');
        });
      }).listen(0);
      Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x', STRIPE_API_BASE: `http://127.0.0.1:${fake.address().port}` });
      await admin.post('/admin/users', { name: 'Payer', email: 'payer@test.com', password: 'payerpass1', max_accounts: '1', expires_at: '2020-01-01', ea: '1' });
      const payId = db.prepare("SELECT id FROM users WHERE email = 'payer@test.com'").get().id;
      const payer = client(base);
      await payer.post('/login', { email: 'payer@test.com', password: 'payerpass1' });
      r = await payer.get('/subscribe?plan=pro&billing=annual');
      assert.match(r.text, /Pay \$348 by card/);
      r = await payer.post('/subscribe', { plan: 'pro', billing: 'annual', agree: '1' });
      assert.strictEqual(r.location, 'https://checkout.stripe.com/c/pay/cs_1');
      const cs = calls.find((c) => c.url === '/v1/checkout/sessions');
      assert.strictEqual(cs.auth, 'Bearer sk_test_x');
      assert.strictEqual(cs.body.get('mode'), 'subscription');
      assert.strictEqual(cs.body.get('line_items[0][price_data][unit_amount]'), '34800');
      assert.strictEqual(cs.body.get('line_items[0][price_data][recurring][interval]'), 'year');
      assert.strictEqual(cs.body.get('subscription_data[metadata][user_id]'), String(payId));
      assert.strictEqual(cs.body.get('customer_email'), 'payer@test.com');

      const hook = async (ev, secret = 'whsec_x') => {
        const raw = JSON.stringify(ev);
        const t = Math.floor(Date.now() / 1000);
        const sig = crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
        return fetch(`${base}/api/stripe/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': `t=${t},v1=${sig}` }, body: raw });
      };
      assert.strictEqual((await hook({ id: 'evt_bad', type: 'invoice.paid', data: { object: {} } }, 'wrong')).status, 400);
      assert.strictEqual((await hook({ id: 'evt_1', type: 'checkout.session.completed', data: { object: { client_reference_id: String(payId), customer: 'cus_1', subscription: 'sub_1' } } })).status, 200);
      const periodEnd = Math.floor(Date.now() / 1000) + 365 * 86400;
      const inv = { id: 'evt_2', type: 'invoice.paid', data: { object: { customer: 'cus_1', amount_paid: 34800,
        parent: { subscription_details: { subscription: 'sub_1' } }, lines: { data: [{ period: { end: periodEnd } }] } } } };
      assert.strictEqual((await hook(inv)).status, 200);
      let pu = db.prepare('SELECT * FROM users WHERE id = ?').get(payId);
      assert.strictEqual(pu.plan, 'pro');
      assert.strictEqual(pu.billing, 'annual');
      assert.strictEqual(pu.max_accounts, 10);
      assert.strictEqual(pu.stripe_customer, 'cus_1');
      assert.strictEqual(pu.stripe_sub, 'sub_1');
      const exp1 = pu.expires_at;
      assert.ok(new Date(exp1 + 'Z') >= new Date((periodEnd + 86400) * 1000));
      assert.strictEqual((await hook(inv)).status, 200);                                 // replayed event changes nothing
      assert.strictEqual(db.prepare('SELECT expires_at FROM users WHERE id = ?').get(payId).expires_at, exp1);
      r = await payer.get('/dashboard');
      assert.match(r.text, /Manage billing/);
      r = await payer.post('/billing', {});
      assert.strictEqual(r.location, 'https://billing.stripe.com/p/session/x');
      assert.match((await payer.get('/subscribe?plan=pro&billing=annual')).text, /already have an active subscription/);
      await hook({ id: 'evt_3', type: 'customer.subscription.deleted', data: { object: { id: 'sub_1' } } });
      pu = db.prepare('SELECT * FROM users WHERE id = ?').get(payId);
      assert.strictEqual(pu.stripe_sub, null);
      assert.strictEqual(pu.expires_at, exp1);                                             // keeps what was paid

      // card trial: sign up gives no access until a card is added; Stripe trial starts the free trial
      process.env.TRIAL_DAYS = '15';
      delete process.env.GOOGLE_CLIENT_ID;
      const ct = client(base);
      // (another IP: the sign up rate limit is used up by earlier tests)
      const su = await fetch(`${base}/signup`, { method: 'POST', redirect: 'manual',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '10.9.9.9' },
        body: new URLSearchParams({ name: 'Cara', email: 'cara@test.com', password: 'carapass123' }).toString() });
      assert.strictEqual(su.status, 302);
      r = await ct.post('/login', { email: 'cara@test.com', password: 'carapass123' });
      assert.match(r.text, /Set up your desk/);   // guided set-up first, ending on the card step
      assert.match(r.text, /"card":15/);
      r = await ct.get('/dashboard');
      assert.match(r.text, /Your 15-day free trial is ready/);
      const caraId = db.prepare("SELECT id FROM users WHERE email = 'cara@test.com'").get().id;
      await ct.post('/accounts', { account_number: '4242' });
      assert.strictEqual((await check('GOLD_SCALPER', '4242')).valid, false);          // no card yet: nothing works
      r = await ct.get('/subscribe?plan=journal&billing=monthly');
      assert.match(r.text, /Due today<\/span><b>\$0 USD/);
      assert.match(r.text, /Add card and start free trial/);
      calls.length = 0;
      r = await ct.post('/subscribe', { plan: 'journal', billing: 'monthly', agree: '1' });
      const cs2 = calls.find((c) => c.url === '/v1/checkout/sessions');
      assert.strictEqual(cs2.body.get('subscription_data[trial_period_days]'), '15');
      assert.strictEqual(cs2.body.get('payment_method_collection'), 'always');
      assert.strictEqual(cs2.body.get('metadata[trial]'), '1');
      await hook({ id: 'evt_t1', type: 'checkout.session.completed', data: { object: { client_reference_id: String(caraId), customer: 'cus_2', subscription: 'sub_2',
        metadata: { user_id: String(caraId), plan: 'journal', billing: 'monthly', trial: '1' } } } });
      let cu = db.prepare('SELECT * FROM users WHERE id = ?').get(caraId);
      assert.strictEqual(cu.trial, 1);
      assert.strictEqual(cu.trial_used, 1);
      assert.ok(Math.abs(new Date(cu.expires_at + 'Z') - Date.now() - 16 * 86400000) < 120000);
      assert.strictEqual((await check('GOLD_SCALPER', '4242')).valid, true);           // trial running
      assert.ok(db.prepare("SELECT 1 FROM trial_accounts WHERE account_number = '4242'").get());
      // the $0 trial invoice does not end the trial
      await hook({ id: 'evt_t2', type: 'invoice.paid', data: { object: { customer: 'cus_2', amount_paid: 0, billing_reason: 'subscription_create',
        subscription: { id: 'sub_2', status: 'trialing', trial_end: 1, metadata: { user_id: String(caraId), plan: 'journal', billing: 'monthly' } } } } });
      assert.strictEqual(db.prepare('SELECT trial FROM users WHERE id = ?').get(caraId).trial, 1);
      // first real charge after the trial switches the plan on
      await hook({ id: 'evt_t3', type: 'invoice.paid', data: { object: { customer: 'cus_2', amount_paid: 1200, billing_reason: 'subscription_cycle',
        subscription: { id: 'sub_2', status: 'active', metadata: { user_id: String(caraId), plan: 'journal', billing: 'monthly' } } } } });
      cu = db.prepare('SELECT * FROM users WHERE id = ?').get(caraId);
      assert.strictEqual(cu.trial, 0);
      assert.strictEqual(cu.plan, 'journal');
      assert.doesNotMatch((await ct.get('/dashboard')).text, /Start your 15-day free trial/);   // no second card trial
      // Mentorship: prices only for members, waitlist, mystery discount, one-time and 3-part checkout, EA discount
      const anon = client(base);
      r = await anon.get('/mentorship');
      assert.match(r.text, /Sign up free to see prices/);
      assert.doesNotMatch(r.text, /\$2,797/);
      assert.match((await anon.get('/signup?next=mentorship')).text, /See the mentorship prices/);
      r = await ct.get('/mentorship');
      assert.match(r.text, /\$2,797/);
      assert.match(r.text, /Pay in 3 parts/);
      await ct.post('/mentorship/waitlist', {});
      assert.match((await ct.get('/mentorship')).text, /on the list/);
      r = await admin.post('/admin/mentorship/promo', { pct: '10', ends: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 16) });
      assert.match(r.text, /Mystery discount on: 10% off/);
      assert.match((await anon.get('/mentorship')).text, /id="mys"/);
      r = await ct.get('/mentorship');
      assert.doesNotMatch(r.text, /id="mys"/);                                       // pop-up is for signed-out visitors only
      assert.match(r.text, /href="\/mentorship\/claim"/);                               // the price section still offers the claim
      r = await ct.get('/mentorship/claim');
      assert.match(r.text, /Mystery discount unlocked/);
      assert.match(r.text, /\$2,880/);                                                    // 3,200 less 10%
      calls.length = 0;
      r = await ct.post('/mentorship/checkout', { plan: 'full', pay: 'once' });
      assert.match(r.text, /Mentorship Agreement/);                                  // no tick, no payment
      r = await ct.post('/mentorship/checkout', { plan: 'full', pay: 'once', agree: '1' });
      assert.strictEqual(r.location, 'https://checkout.stripe.com/c/pay/cs_1');
      const ms = calls.find((c) => c.url === '/v1/checkout/sessions');
      assert.strictEqual(ms.body.get('mode'), 'payment');
      assert.strictEqual(ms.body.get('line_items[0][price_data][unit_amount]'), '288000');
      assert.strictEqual(ms.body.get('metadata[kind]'), 'mentorship');
      const caraPlan = db.prepare('SELECT plan FROM users WHERE id = ?').get(caraId).plan;
      await hook({ id: 'evt_m1', type: 'checkout.session.completed', data: { object: { mode: 'payment', payment_status: 'paid', customer: 'cus_2',
        client_reference_id: String(caraId), metadata: { kind: 'mentorship', user_id: String(caraId), mplan: 'full', parts: '1' } } } });
      cu = db.prepare('SELECT * FROM users WHERE id = ?').get(caraId);
      assert.strictEqual(cu.mentor_plan, 'full');
      assert.strictEqual(cu.plan, caraPlan);                                               // EA plan untouched
      assert.strictEqual(cu.student, 0);                                                   // indicator waits for graduation
      assert.ok(new Date(cu.expires_at + 'Z') - Date.now() > 170 * 86400000);              // KATANA + Journal for 6 months
      assert.match((await ct.get('/mentorship')).text, /You're in/);
      r = await admin.get('/admin/mentorship');
      assert.match(r.text, /cara@test\.com/);
      await admin.post(`/admin/mentorship/${caraId}/graduate`, {});
      assert.strictEqual(db.prepare('SELECT student FROM users WHERE id = ?').get(caraId).student, 1);
      // a student who paid directly gets 30% off every EA payment
      r = await admin.post('/admin/mentorship/add', { email: 'payer@test.com', plan: 'mentorship' });
      assert.match(r.text, /added as a Mentorship student/);
      calls.length = 0;
      await payer.post('/subscribe', { plan: 'journal', billing: 'monthly', agree: '1' });
      const co = calls.find((c) => c.url === '/v1/coupons');
      assert.strictEqual(co.body.get('percent_off'), '30');
      assert.strictEqual(co.body.get('duration'), 'forever');
      // 3 monthly parts: a subscription that is cancelled after the 3rd payment; paying upgrades to Full
      calls.length = 0;
      await payer.post('/mentorship/checkout', { plan: 'full', pay: 'parts', agree: '1' });
      const mp = calls.find((c) => c.url === '/v1/checkout/sessions');
      assert.strictEqual(mp.body.get('mode'), 'subscription');
      assert.strictEqual(mp.body.get('line_items[0][price_data][unit_amount]'), '109900');
      assert.strictEqual(mp.body.get('subscription_data[metadata][kind]'), 'mentorship');
      await hook({ id: 'evt_m2', type: 'checkout.session.completed', data: { object: { mode: 'subscription', subscription: 'sub_m', customer: 'cus_1',
        metadata: { kind: 'mentorship', user_id: String(payId), mplan: 'full', parts: '3' } } } });
      const cancel = calls.find((c) => c.url === '/v1/subscriptions/sub_m' && c.method === 'POST');
      assert.ok(Number(cancel.body.get('cancel_at')) > Date.now() / 1000 + 60 * 86400);
      assert.strictEqual(db.prepare('SELECT stripe_sub FROM users WHERE id = ?').get(payId).stripe_sub, null);   // not an EA subscription
      await hook({ id: 'evt_m3', type: 'invoice.paid', data: { object: { customer: 'cus_1', amount_paid: 109900, parent: { subscription_details: { subscription: 'sub_m' } } } } });
      pu = db.prepare('SELECT * FROM users WHERE id = ?').get(payId);
      assert.strictEqual(pu.mentor_plan, 'full');
      assert.strictEqual(pu.plan, 'pro');

      // sales track record: payments, trials and mentorship sales are logged; the dashboard shows them
      const sl = db.prepare('SELECT kind, via, amount FROM sales_log').all();
      assert.ok(sl.some((x) => x.kind === 'trial' && x.via === 'stripe'));
      assert.ok(sl.some((x) => x.kind === 'ea' && x.via === 'stripe'));
      assert.ok(sl.some((x) => x.kind === 'mentorship' && x.amount === 1099));
      r = await admin.get('/admin/sales');
      assert.strictEqual(r.status, 200);
      assert.match(r.text, /Where people drop off/);
      assert.match(r.text, /Track record by month/);
      assert.match(r.text, /People to follow up/);
      for (const pp of ['30', '90', '365', 'all', 'junk']) assert.strictEqual((await admin.get('/admin/sales?p=' + pp)).status, 200);
      assert.strictEqual((await payer.get('/admin/sales')).status, 404);
      // visitors are counted once a day per page, with the source from ?utm_source
      const vc = client(base, '10.8.0.1');
      await vc.get('/?utm_source=Instagram'); await vc.get('/'); await vc.get('/pricing');
      assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM visits WHERE src = 'instagram'").get().n, 2);
      // device, campaign and the time-zone beacon (country) for the visitor filters
      const vc2 = client(base, '10.8.0.2');
      r = await vc2.get('/mentorship?utm_source=youtube&utm_campaign=CPI-Recap');
      assert.match(r.text, /\/api\/vtz/);
      assert.ok(db.prepare("SELECT 1 FROM visits WHERE src = 'youtube' AND cmp = 'cpi-recap' AND dev = 'pc'").get());
      const V = require('../src/visitors');
      assert.strictEqual(V.countryOf('America/Toronto'), 'Canada');
      assert.strictEqual(V.countryOf('Asia/Kolkata'), 'India');
      assert.strictEqual(V.appOf('Mozilla/5.0 (iPhone) Instagram 300.0'), 'instagram');
      assert.strictEqual(V.deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148'), 'phone');
      r = await admin.get('/admin/sales?p=30&vs=youtube&vd=pc&vn=new');
      assert.match(r.text, /cpi-recap/);

      process.env.TRIAL_DAYS = '0';
      fake.close();
      for (const k of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_API_BASE']) delete process.env[k];
    }

    // bot check (Cloudflare Turnstile): off without keys; on: sign-up needs it, sign-in after 3 wrong passwords
    {
      const http = require('http');
      const ts = http.createServer((q, s2) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => {
        const p = new URLSearchParams(b); s2.setHeader('content-type', 'application/json');
        s2.end(JSON.stringify({ success: p.get('secret') === 'sec' && p.get('response') === 'good' })); }); });
      await new Promise((ok) => ts.listen(0, ok));
      assert.doesNotMatch((await fetch(base + '/signup').then((x) => x.text())), /cf-turnstile/);
      Object.assign(process.env, { TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET_KEY: 'sec', TURNSTILE_API: `http://127.0.0.1:${ts.address().port}/` });
      const vis = client(base, '10.9.0.1');
      r = await vis.get('/signup');
      assert.match(r.text, /class="cf-turnstile" data-sitekey="site-key"/);
      r = await vis.post('/signup', { name: 'Bot', email: 'bot@test.com', password: 'botpass123' });
      assert.match(r.text, /complete the quick check/);
      assert.strictEqual(db.prepare("SELECT 1 FROM users WHERE email = 'bot@test.com'").get(), undefined);
      const guess = client(base, '10.9.0.2');
      assert.doesNotMatch((await guess.get('/login')).text, /cf-turnstile/);
      for (let i = 0; i < 3; i++) await guess.post('/login', { email: 'bob@test.com', password: 'wrong-one' });
      r = await guess.get('/login');
      assert.match(r.text, /cf-turnstile/);
      r = await guess.post('/login', { email: 'bob@test.com', password: 'bobpass123' });
      assert.match(r.text, /complete the quick check/);                                  // right password, no check: refused
      r = await guess.post('/login', { email: 'bob@test.com', password: 'bobpass123', 'cf-turnstile-response': 'bad' });
      assert.match(r.text, /complete the quick check/);
      r = await guess.post('/login', { email: 'bob@test.com', password: 'bobpass123', 'cf-turnstile-response': 'good' });
      assert.match(r.text, /Gold Scalper|Share Studio/);                                               // passed: signed in, counter reset
      assert.doesNotMatch((await client(base, '10.9.0.3').get('/login')).text, /cf-turnstile/);
      ts.close();
      for (const k of ['TURNSTILE_SITE_KEY', 'TURNSTILE_SECRET_KEY', 'TURNSTILE_API']) delete process.env[k];
    }

    // ---- Admin > Security: nightly backup to S3-compatible storage, locked with BACKUP_PASSWORD ----
    {
      const http = require('http');
      const { decrypt } = require('../src/backup');
      const puts = [];
      const s3 = http.createServer((q, s) => { const b = []; q.on('data', (c) => b.push(c)); q.on('end', () => { puts.push({ url: q.url, auth: q.headers.authorization, body: Buffer.concat(b) }); s.end(); }); });
      await new Promise((ok) => s3.listen(0, ok));
      r = await admin.get('/admin/security');
      assert.match(r.text, /Nightly backup <span class="tag warn">NOT SET UP/);
      Object.assign(process.env, { BACKUP_PASSWORD: 'correct horse battery', R2_ACCESS_KEY_ID: 'kid', R2_SECRET_ACCESS_KEY: 'sk', R2_BUCKET: 'site-backups', BACKUP_S3_ENDPOINT: `http://127.0.0.1:${s3.address().port}` });
      r = await admin.post('/admin/security/backup');
      assert.match(r.text, /Backup sent to your storage/);
      assert.match(r.text, /WORKING/);
      assert.strictEqual(puts.length, 1);
      assert.match(puts[0].url, /^\/site-backups\/backups\/backup-day-\d\d\.5abi$/);
      assert.match(puts[0].auth, /^AWS4-HMAC-SHA256 Credential=kid\//);
      assert.strictEqual(decrypt(puts[0].body, 'correct horse battery').subarray(0, 15).toString(), 'SQLite format 3');
      assert.throws(() => decrypt(puts[0].body, 'wrong password!!'));
      const dl = await admin.get('/admin/security/download');
      assert.strictEqual(dl.status, 200);
      assert.strictEqual((await client(base).get('/admin/security/download')).status, 404);   // admins only
      s3.close();
      for (const k of ['BACKUP_PASSWORD', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'BACKUP_S3_ENDPOINT']) delete process.env[k];
    }

    // ---- Admin sign-in code (authenticator app) ----
    {
      const { totp } = require('../src/security');
      const step = () => Math.floor(Date.now() / 30000);
      r = await admin.get('/admin/security');
      assert.match(r.text, /Sign-in code <span class="tag warn">OFF/);
      r = await admin.post('/admin/security/code/start');
      const secret = db.prepare("SELECT totp_pending FROM users WHERE email = 'admin@test.com'").get().totp_pending;
      assert.match(r.text, /otpauth:\/\/totp\//);
      r = await admin.post('/admin/security/code/confirm', { code: '000000' === totp(secret, step()) ? '111111' : '000000' });
      assert.match(r.text, /That code is not right/);
      r = await admin.post('/admin/security/code/confirm', { code: totp(secret, step()) });
      assert.match(r.text, /Save these recovery codes/);
      const rec = r.text.match(/<pre class="rec-codes">([^<]+)<\/pre>/)[1].split('\n');
      assert.strictEqual(rec.length, 8);

      const a2 = client(base, '10.8.0.1');
      r = await a2.post('/login', { email: 'admin@test.com', password: 'adminpass123' });
      assert.match(r.text, /Enter your sign-in code/);
      assert.strictEqual((await a2.get('/admin')).status, 404);                 // password alone does not open Admin
      r = await a2.post('/login/code', { code: totp(secret, step()) });          // same code as set-up: already used
      assert.match(r.text, /That code is not right/);
      r = await a2.post('/login/code', { code: totp(secret, step() + 1) });
      assert.match(r.text, /Share Studio/);

      const a3 = client(base, '10.8.0.2');
      await a3.post('/login', { email: 'admin@test.com', password: 'adminpass123' });
      r = await a3.post('/login/code', { code: rec[0] });
      assert.match(r.text, /Recovery code used\. 7 left/);
      const a4 = client(base, '10.8.0.3');
      await a4.post('/login', { email: 'admin@test.com', password: 'adminpass123' });
      r = await a4.post('/login/code', { code: rec[0] });                       // each recovery code works once
      assert.match(r.text, /That code is not right/);
      assert.strictEqual((await client(base).get('/login/code')).text.includes('sign-in code'), false);   // nothing pending: back to sign in
      db.prepare("UPDATE users SET totp_secret = NULL WHERE email = 'admin@test.com'").run();
    }

    // ---- wrong passwords for one account from many networks: that account waits ----
    {
      for (let i = 0; i < 8; i++) await client(base, `10.7.0.${i + 1}`).post('/login', { email: 'bob@test.com', password: 'nope-nope' });
      r = await client(base, '10.7.1.1').post('/login', { email: 'bob@test.com', password: 'bobpass123' });
      assert.match(r.text, /Too many wrong passwords for this account/);
    }

    // ---- site-wide request limit per network ----
    {
      process.env.RATE_LIMIT_PER_MIN = '5';
      process.env.RATE_LIMIT_API_PER_MIN = '3';
      const hit = (url, ip, extra = {}) => fetch(base + url, { headers: { 'x-forwarded-for': ip, ...extra }, redirect: 'manual' });
      for (let i = 0; i < 5; i++) assert.notStrictEqual((await hit('/login', '10.6.0.1')).status, 429);
      let x = await hit('/login', '10.6.0.1');
      assert.strictEqual(x.status, 429);
      assert.ok(Number(x.headers.get('retry-after')) > 0);
      assert.match(await x.text(), /Too many requests/);
      assert.strictEqual((await hit('/style.css', '10.6.0.1')).status, 200);       // files never count
      assert.notStrictEqual((await hit('/login', '10.6.0.2')).status, 429);        // other networks are not affected
      for (let i = 0; i < 3; i++) await hit('/api/check?ea=X&account=1', '10.6.0.3');
      x = await hit('/api/check?ea=X&account=1', '10.6.0.3');
      assert.strictEqual(x.status, 429);
      assert.strictEqual((await x.json()).error, 'too_many_requests');
      // behind Cloudflare: each visitor counted by their own address, and a faked header from elsewhere is ignored
      for (let i = 0; i < 5; i++) assert.notStrictEqual((await hit('/login', '104.16.0.9', { 'cf-connecting-ip': `10.5.0.${i}` })).status, 429);
      for (let i = 0; i < 5; i++) await hit('/login', '10.6.0.4', { 'cf-connecting-ip': `10.4.0.${i}` });
      assert.strictEqual((await hit('/login', '10.6.0.4', { 'cf-connecting-ip': '10.4.0.99' })).status, 429);
      process.env.RATE_LIMIT_PER_MIN = '100000';
      delete process.env.RATE_LIMIT_API_PER_MIN;
    }

    // installable app: manifest + icons, and a service worker that is never cached and never caches
    {
      const mf = await fetch(base + '/manifest.webmanifest');
      assert.strictEqual(mf.status, 200);
      const m = await mf.json();
      assert.strictEqual(m.display, 'standalone');
      for (const ic of m.icons) assert.strictEqual((await fetch(base + ic.src)).status, 200);
      const sw = await fetch(base + '/sw.js');
      assert.strictEqual(sw.status, 200);
      assert.strictEqual(sw.headers.get('cache-control'), 'no-cache');
      assert.doesNotMatch(await sw.text(), /cache\.put|cache\.add|addAll/);
      const home = await fetch(base + '/login').then((x) => x.text());
      assert.match(home, /rel="manifest" href="\/manifest\.webmanifest"/);
      assert.match(home, /src="\/app\/install\.js\?v=/);
    }

    // What's new: draft is hidden, publish shows it once, closing marks it seen
    {
      r = await admin.get('/admin/whatsnew');
      assert.match(r.text, /Next update/);
      assert.match(r.text, /Share Studio/);   // seeded draft
      r = await admin.post('/admin/whatsnew', { name: 'Test feature', line: 'One short line', link: 'https://evil.example', icon: 'clock', audience: 'all' });
      assert.match(r.text, /Added &quot;Test feature&quot;/);
      const row = db.prepare("SELECT * FROM whatsnew WHERE name = 'Test feature'").get();
      assert.strictEqual(row.link, '');   // off-site links are dropped
      assert.strictEqual(row.published_at, null);
      await admin.post('/admin/users', { name: 'Wes', email: 'wes@test.com', password: 'wespass123', max_accounts: '10' });
      const wes = client(base, '10.9.9.9');
      db.prepare("UPDATE users SET status = 'active', tour = 'skip', created_at = datetime('now', '-1 day') WHERE email = 'wes@test.com'").run();
      await wes.post('/login', { email: 'wes@test.com', password: 'wespass123' });
      // lines in src/whatsnew-notes.json are published by themselves on start-up
      const notes = require('../src/whatsnew-notes.json');
      assert.strictEqual(db.prepare('SELECT COUNT(*) AS n FROM whatsnew WHERE note_id IS NOT NULL AND published_at IS NOT NULL').get().n, notes.length);
      notes.forEach((n) => { assert.ok(n.line.length <= 50 && n.name.length <= 30, 'What\'s new line too long: ' + n.id); assert.ok(n.audience === 'students' || !/compass/i.test(n.name + n.line), 'Compass is students only: ' + n.id); assert.ok(n.audience !== 'admins' && !/^\/admin/.test(n.link || ''), 'No owner-only lines in What\'s new: ' + n.id); });
      assert.match((await wes.get('/dashboard')).text, /id="wn-data"/);
      // profile picture: a site picture, an upload, back to the letter
      assert.ok((await wes.post('/api/avatar', { pick: 'katana' })).text.includes('/look/katana.jpg'));
      assert.match((await wes.get('/dashboard')).text, /class="av-img" src="\/look\/katana\.jpg"/);
      await wes.post('/api/avatar', { pick: 'nope' });
      assert.strictEqual(db.prepare("SELECT avatar FROM users WHERE email = 'wes@test.com'").get().avatar, '');
      db.prepare("UPDATE users SET whatsnew_seen = datetime('now', '-1 second') WHERE email = 'wes@test.com'").run();   // seen them (a second ago, so the next publish counts as newer)
      assert.doesNotMatch((await wes.get('/dashboard')).text, /id="wn-data"/);   // drafts are not shown
      await admin.post('/admin/whatsnew/publish');
      r = await wes.get('/dashboard');
      assert.match(r.text, /id="wn-data"/);
      assert.match(r.text, /Test feature/);
      assert.match(r.text, /class="wn-dot"/);
      r = await wes.post('/api/whatsnew/seen');
      assert.doesNotMatch((await wes.get('/dashboard')).text, /id="wn-data"/);
      assert.match((await wes.get('/whats-new')).text, /Test feature/);
      assert.strictEqual((await wes.get('/admin/whatsnew')).status, 404);
    }

    {
      // CSV import (columns matched by name; the same file twice adds nothing) and export
      const csv = 'Instrument,Side,Qty,Entry Price,Exit Price,Open Time,Close Time,Realized PnL\nXAUUSD,Long,0.5,2641.2,2650.1,2026.11.27 14:05,2026.11.27 14:40,445\nNQZ26,Short,1,21000,20990,11/27/2026 9:31 AM,11/27/2026 9:50 AM,(200)\n';
      r = await admin.send('/journal/import', csv, 'text/csv');
      assert.match(r.text, /2 trades added/);
      assert.match((await admin.send('/journal/import', csv, 'text/csv')).text, /0 trades added.*2 already/);
      r = await admin.get('/journal/export.csv');
      assert.match(r.text, /^\uFEFF?account_number,symbol,side/);
      assert.match(r.text, /Manual,NQZ26,SELL/);
      // creators: the owner gives a member a short code and their own share; a code typed on /pricing counts like the link
      const cre = client(base, '10.9.0.1');
      await admin.post('/admin/users', { name: 'Cree', email: 'cree@test.com', password: 'creepass123', max_accounts: '1' });
      r = await admin.post('/admin/affiliates/creator', { email: 'cree@test.com', code: 'cree', rate: '30' });
      assert.match(r.text, /code CREE, 30%/);
      assert.match((await admin.post('/admin/affiliates/creator', { email: 'admin@test.com', code: 'CREE' })).text, /already someone else/);
      r = await cre.post('/code', { code: 'NOPE99' });
      assert.match(r.text, /does not exist/);
      r = await cre.post('/code', { code: 'cree' });
      assert.match(r.text, /Code CREE saved/);
      await cre.post('/signup', { name: 'Fan', email: 'fan@test.com', password: 'fanpass1234' });
      const fan = db.prepare("SELECT * FROM users WHERE email = 'fan@test.com'").get();
      const cid = db.prepare("SELECT id FROM users WHERE email = 'cree@test.com'").get().id;
      assert.ok(fan, 'fan signed up');
      {
        assert.strictEqual(fan.referred_by, cid);
        db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(fan.id);
        await admin.post(`/admin/users/${fan.id}/paid`, { plan: 'journal', billing: 'monthly' });
        const c = db.prepare('SELECT * FROM commissions WHERE affiliate_id = ? ORDER BY id DESC').get(cid);
        assert.ok(c && Math.abs(c.amount - c.paid * 0.3) < 0.01, 'creator earns their own 30% share');
        // delete my account: needs DELETE typed; the free trial is remembered
        await cre.post('/login', { email: 'fan@test.com', password: 'fanpass1234' });
        db.prepare("UPDATE users SET stripe_sub = NULL WHERE id = ?").run(fan.id);
        assert.match((await cre.post('/account/delete', { confirm: 'no' })).text, /Type DELETE/);
        await cre.post('/account/delete', { confirm: 'DELETE' });
        assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'fan@test.com'").get().n, 0);
      }
    }

    {
      // Free plan: plan or trial over -> the journal stays, with limits and upgrade pages
      process.env.TRIAL_DAYS = '7';
      await admin.post('/admin/users', { name: 'Fia', email: 'fia@test.com', password: 'fiapass123', max_accounts: '1' });
      const fiaId = db.prepare("SELECT id FROM users WHERE email = 'fia@test.com'").get().id;
      const jea = db.prepare("SELECT id FROM eas WHERE code = 'JOURNAL'").get();
      if (jea) db.prepare('INSERT OR IGNORE INTO user_eas (user_id, ea_id) VALUES (?, ?)').run(fiaId, jea.id);
      db.prepare("UPDATE users SET status = 'active', onboard = 1, tour = 'skip', expires_at = datetime('now', '-1 day'), journal_key = 'fiakey123' WHERE id = ?").run(fiaId);
      const fia = client(base, '10.9.0.7');
      await fia.post('/login', { email: 'fia@test.com', password: 'fiapass123' });
      assert.ok(jea, 'JOURNAL EA exists');
      {
        r = await fia.get('/journal');
        assert.match(r.text, /Free plan<\/strong>/);
        assert.match((await fia.get('/journal/insights')).text, /Insights comes with a paid plan/);
        assert.match((await fia.get('/journal/live')).text, /comes with a paid plan/);
        const api = await fetch(`${base}/api/journal/trades`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: 'fiakey123', account: '123', trade: { position_id: '1', symbol: 'EURUSD' } }) });
        assert.strictEqual(api.status, 402);   // no auto-sync on Free
        const { FREE_CARDS, FREE_TRADES } = require('../src/free');
        for (let i = 0; i < FREE_CARDS; i++) assert.match((await fia.post('/api/card/use')).text, /"ok":true/);
        assert.match((await fia.post('/api/card/use')).text, /"ok":false/);
        assert.match((await admin.post('/api/card/use')).text, /"ok":true/);   // paid / admin: no limit
        const rows = ['Symbol,Side,Profit,Open Time'];
        for (let i = 0; i < FREE_TRADES + 5; i++) rows.push(`EURUSD,Buy,${i + 1},2026.10.01 10:${String(i % 60).padStart(2, '0')}`);
        r = await fia.send('/journal/import', rows.join('\n'), 'text/csv');
        assert.match(r.text, new RegExp(`${FREE_TRADES} trades added`));
        assert.match(r.text, /Free plan is now full/);
      }
    }

    // Day plan: save a pre-market plan, add a chart, review the day, note, mentor page
    {
      r = await admin.post('/journal/day', { symbol: 'xauusd', read: 'b shape', ctrl: 'Sellers', a_idea: 'sell the retest', a_e: '2648.5', a_s: '2655', a_t: '2629', max: '2', risk: '0.5', mind: 'Calm' });
      assert.equal(r.status, 200);
      const dp = db.prepare("SELECT * FROM day_plans WHERE user_id = (SELECT id FROM users WHERE email = 'admin@test.com')").get();
      assert.equal(dp.symbol, 'XAUUSD'); assert.equal(JSON.parse(dp.a).e, 2648.5); assert.ok(dp.saved_at);
      r = await admin.send('/journal/day/chart', Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(200)]), 'image/jpeg');
      assert.match(r.text, /"ok":true/);
      r = await admin.post('/journal/day/review', { market: 'A', entry: 'ontime', manage: 'yes', rules: 'yes', lesson: 'limit order' });
      assert.match(r.text, /You planned it and you did it/);
      assert.equal((await admin.get('/journal/day?tab=pre')).status, 200);
      assert.match((await admin.get('/journal/day?tab=history')).text, /Disciplined/);
      r = await admin.post(`/journal/day/${dp.id}/note`, { body: 'hello' });
      assert.match(r.text, /hello/);
      assert.equal((await admin.get('/mentor/plans')).status, 200);
    }

    // Planner: calendar, session page (Insights links), new plans, look back, trade plan flow
    {
      r = await admin.get('/journal/day');
      assert.equal(r.status, 200); assert.match(r.text, /pl-cal|Planner/);
      for (const q of ['?s=london', '?s=ny&habit=revenge', '?habit=overtrade', '?s=all']) assert.equal((await admin.get('/journal/day' + q)).status, 200, q);
      assert.equal((await admin.get('/journal/day/new')).status, 200);
      assert.equal((await admin.get('/journal/day/new?k=session&s=london')).status, 200);
      assert.equal((await admin.get('/journal/day/new?k=week')).status, 200);
      r = await admin.post('/journal/day/period', { k: 'session', session: 'london', symbol: 'xauusd', bias: 'short', thesis: 'sell the open', idea: 'retest', e: '2650.12', s_: '2656', t: '2630' });
      assert.equal(r.status, 200);
      const pp = db.prepare("SELECT * FROM period_plans WHERE kind = 'session' AND session = 'london'").get();
      assert.ok(pp); assert.equal(pp.symbol, 'XAUUSD'); assert.equal(JSON.parse(pp.plan).e, 2650.12);
      r = await admin.post('/journal/day/period', { k: 'week', thesis: 'gold range week' });
      assert.ok(db.prepare("SELECT 1 FROM period_plans WHERE kind = 'week'").get());
      assert.match((await admin.get(`/journal/day/p/${pp.id}`)).text, /sell the open/);
      r = await admin.post(`/journal/day/p/${pp.id}/review`, { market: 'A', lesson: 'waited' });
      assert.match(db.prepare('SELECT review FROM period_plans WHERE id = ?').get(pp.id).review, /waited/);
      r = await admin.post('/journal/day/rule', { s: 'london', rule: 'wait15' });
      assert.equal(r.status, 200);
      r = await admin.get('/journal/plan');
      assert.equal(r.status, 200); assert.match(r.text, /plan-form/);
      assert.equal((await admin.get('/journal/plan?fill=none')).status, 200);
    }

    console.log('All smoke tests passed');
  } finally {
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
