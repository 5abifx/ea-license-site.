// Invite links (Admin > Invites): the owner makes a link for an influencer, e.g. 5abifx.com/i/K7QX2M9PDA.
// The influencer opens it, continues with Google (or email when Google is off) and a Pro trial starts at once:
// every tool, up to 10 accounts, no card, no "pick a plan" step. Works for a new account or one they already have.
// An invite can be tied to a creator (their code gets the sign-up, src/affiliates.js), be used once or by N people,
// and stop working after a date. The owner can stop a link at any time.
const crypto = require('crypto');
const { esc, fmtDate } = require('./views');

const PRO_ACCOUNTS = 10;   // Pro plan accounts (src/plans.js), so the Copier and multi-account views work in the trial
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no 0/O or 1/I: easy to read out loud
const newToken = () => Array.from(crypto.randomBytes(10), (b) => ALPHA[b % ALPHA.length]).join('');
const cleanToken = (t) => (/^[A-Z2-9]{6,16}$/.test(String(t || '').toUpperCase()) ? String(t).toUpperCase() : null);
const clamp = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo ? Math.min(hi, n) : d; };

module.exports = function invites(app, { db, page, flash, requireAdmin, startTrial, googleOn, googleButton }) {
  db.exec(`CREATE TABLE IF NOT EXISTS invites (
    id INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL, label TEXT NOT NULL DEFAULT '', days INTEGER NOT NULL DEFAULT 30,
    max_uses INTEGER NOT NULL DEFAULT 1, creator_id INTEGER, expires_at TEXT, stopped INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  db.exec(`CREATE TABLE IF NOT EXISTS invite_uses (invite_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
    at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (invite_id, user_id))`);

  const uses = (id) => db.prepare('SELECT COUNT(*) AS n FROM invite_uses WHERE invite_id = ?').get(id).n;
  const find = (token) => (cleanToken(token) ? db.prepare('SELECT * FROM invites WHERE token = ?').get(cleanToken(token)) : null);
  // why a link cannot be used right now, or '' when it can
  const problem = (inv) => {
    if (!inv) return 'This invite link does not exist. Check you copied all of it.';
    if (inv.stopped) return 'This invite link was switched off.';
    if (inv.expires_at && new Date(inv.expires_at + 'Z') < new Date()) return 'This invite link has expired.';
    if (uses(inv.id) >= inv.max_uses) return inv.max_uses === 1 ? 'This invite link was already used.' : 'Every place on this invite was taken.';
    return '';
  };
  const creatorOf = (inv) => (inv && inv.creator_id ? db.prepare('SELECT id, name, handle, ref_code FROM users WHERE id = ?').get(inv.creator_id) : null);

  // Give user `u` the invite's Pro trial. Returns a message for the page, or '' when nothing was done.
  function redeem(inv, u) {
    if (!inv || !u || problem(inv)) return '';
    if (u.is_admin) return 'You are the owner, so your account already has everything.';
    if (u.plan || u.mentor_plan) return 'Your account already has a paid plan, so the invite was not needed.';
    if (db.prepare('SELECT 1 FROM invite_uses WHERE invite_id = ? AND user_id = ?').get(inv.id, u.id)) return '';
    if (!startTrial(u.id, inv.days, 'invite')) return '';
    db.prepare('UPDATE users SET max_accounts = MAX(max_accounts, ?), trial_used = 1 WHERE id = ?').run(PRO_ACCOUNTS, u.id);
    // the creator gets the sign-up when the member was not already someone else's
    if (inv.creator_id && inv.creator_id !== u.id) db.prepare('UPDATE users SET referred_by = COALESCE(referred_by, ?) WHERE id = ?').run(inv.creator_id, u.id);
    db.prepare('INSERT OR IGNORE INTO invite_uses (invite_id, user_id) VALUES (?, ?)').run(inv.id, u.id);
    return `Your ${inv.days}-day Pro trial has started. Every tool is unlocked, no card needed.`;
  }

  // the invite this browser opened (set on /i/:token), still usable
  const pending = (req) => { const inv = req.session && req.session.invite ? find(req.session.invite) : null; return inv && !problem(inv) ? inv : null; };
  // after any sign-in or sign-up: use the invite this browser is holding, then forget it
  function afterSignIn(req, userId) {
    const inv = pending(req);
    if (req.session) req.session.invite = null;
    if (!inv) return false;
    const msg = redeem(inv, db.prepare('SELECT * FROM users WHERE id = ?').get(userId));
    if (msg) flash(req, 'ok', msg);
    return Boolean(msg);
  }

  // ---------- the influencer's page ----------
  const shell = (inv, body) => {
    const c = creatorOf(inv);
    const who = inv && inv.label ? esc(inv.label.split(/\s+/)[0]) : '';
    return `<link rel="stylesheet" href="/invite.css"><div class="auth inv">
  <section class="auth-hero">
    <span class="inv-pill">Private invite</span>
    <h1>${who ? `${who}, you're<br>` : 'You\'re<br>'}<em>invited.</em></h1>
    <p>${inv ? `${inv.days} days of 5ABI.FX Pro. Every tool unlocked. No card, nothing to pay.` : 'Risk management, licensed EAs and a trade journal for serious traders.'}</p>
    <div class="feats">
      <div class="feat"><i>▤</i><b>Trade Journal</b><span>Auto-sync from MT5, NinjaTrader and Quantower.</span></div>
      <div class="feat"><i>⚔</i><b>KATANA risk manager</b><span>Daily loss Shield, news lock, lot size.</span></div>
      <div class="feat"><i>◆</i><b>Share Studio</b><span>Cards and clips from your real trades.</span></div>
      <div class="feat"><i>⧉</i><b>Copier + Insights</b><span>Up to 10 accounts, edge score and leaks.</span></div>
    </div>
    ${c ? `<p class="muted small">Invited with ${esc(c.handle ? '@' + c.handle : c.name || 'a creator')}${c.ref_code ? ` · code ${esc(c.ref_code)}` : ''}</p>` : ''}
  </section>
  <section class="auth-form"><div class="card">${body}</div></section>
</div>`;
  };

  app.get('/i/:token', (req, res) => {
    const inv = find(req.params.token);
    const bad = problem(inv);
    const title = 'Your invite';
    if (bad) {
      return page(req, res, title, shell(null, `<div class="eyebrow">Invite</div><h1>Link not active</h1>
        <p class="muted" style="text-align:left">${esc(bad)} Ask the person who sent it for a new one.</p>
        <p><a class="btn secondary full" href="/">See 5ABI.FX</a></p>`));
    }
    req.session.invite = inv.token;
    const u = req.user;
    let body;
    if (u && (u.is_admin || u.plan || u.mentor_plan)) {
      body = `<div class="eyebrow">Pro trial · ${inv.days} days</div><h1>You're signed in</h1>
        <p class="muted" style="text-align:left">${u.is_admin ? 'This is the owner account, so it already has everything. Open the link in a private window to see what the influencer sees.' : 'Your account already has a paid plan.'}</p>
        <p><a class="btn full" href="/dashboard">Go to my account</a></p>`;
    } else if (u) {
      body = `<div class="eyebrow">Pro trial · ${inv.days} days</div><h1>Start your Pro trial</h1>
        <p class="muted" style="text-align:left">Signed in as ${esc(u.email)}. One tap and every tool is unlocked.</p>
        <form method="post" action="/i/${esc(inv.token)}"><button class="full">Start my ${inv.days}-day Pro trial</button></form>`;
    } else {
      body = `<div class="eyebrow">Pro trial · ${inv.days} days</div><h1>Start in one tap</h1>
        <p class="muted" style="text-align:left">Continue with Google and you're in. No card, no plan to pick.</p>
        ${googleOn() ? googleButton('Continue with Google') : `<p><a class="btn full" href="/signup">Create my account</a></p>`}
        <ul class="inv-steps"><li>Your trial starts the moment you sign in</li><li>Pro: every tool, up to 10 accounts</li><li>After ${inv.days} days you keep a free journal. Nothing is charged.</li></ul>
        <p class="muted">Already have an account? <a href="/login">Sign in</a>, the invite still applies.</p>`;
    }
    page(req, res, title, shell(inv, body));
  });

  // signed in already: claim with one tap
  app.post('/i/:token', (req, res) => {
    const inv = find(req.params.token);
    if (!req.user) { if (inv) req.session.invite = inv.token; return res.redirect('/login'); }
    const msg = redeem(inv, req.user);
    req.session.invite = null;
    flash(req, msg ? 'ok' : 'error', msg || problem(inv) || 'This invite was already used on your account.');
    res.redirect(msg ? '/journal/desk' : `/i/${esc(req.params.token)}`);
  });

  // ---------- Admin > Invites ----------
  app.get('/admin/invites', requireAdmin, (req, res) => {
    const rows = db.prepare('SELECT * FROM invites ORDER BY id DESC LIMIT 200').all();
    const creators = db.prepare("SELECT id, email, name, handle, ref_code FROM users WHERE aff_rate IS NOT NULL OR (ref_code IS NOT NULL AND ref_code != '') ORDER BY (aff_rate IS NULL), name").all();
    const host = `${req.protocol}://${req.get('host')}`;
    const used = db.prepare(`SELECT iu.at, u.id, u.email, u.name, u.expires_at, u.plan FROM invite_uses iu JOIN users u ON u.id = iu.user_id WHERE iu.invite_id = ? ORDER BY iu.at`);
    const state = (inv, n) => {
      if (inv.stopped) return '<span class="tag">Stopped</span>';
      if (inv.expires_at && new Date(inv.expires_at + 'Z') < new Date()) return '<span class="tag">Expired</span>';
      if (n >= inv.max_uses) return '<span class="tag ok">Used</span>';
      return '<span class="tag warn">Waiting</span>';
    };
    const list = rows.map((inv) => {
      const who = used.all(inv.id);
      const c = creatorOf(inv);
      const link = `${host}/i/${inv.token}`;
      const open = !problem(inv);
      return `<article class="inv-row">
        <div class="inv-top"><b>${esc(inv.label || 'Invite')}</b> ${state(inv, who.length)}
          <span class="muted small">${inv.days}-day Pro · ${who.length}/${inv.max_uses} used${inv.expires_at ? ` · link ends ${esc(inv.expires_at.slice(0, 10))}` : ''}${c ? ` · creator ${esc(c.ref_code || c.handle || c.email)}` : ''}</span></div>
        ${open ? `<div class="inv-link"><code>${esc(link)}</code><button type="button" class="small" data-copy="${esc(link)}">Copy link</button></div>` : ''}
        ${who.length ? `<ul class="inv-who">${who.map((w) => `<li><a href="/admin/users/${w.id}">${esc(w.name || w.email)}</a> <span class="muted small">joined ${esc(fmtDate(w.at).slice(0, 10))} · ${w.plan ? `paying (${esc(w.plan)})` : w.expires_at && new Date(w.expires_at + 'Z') > new Date() ? `trial ends ${esc(w.expires_at.slice(0, 10))}` : 'trial ended'}</span></li>`).join('')}</ul>` : ''}
        ${open ? `<form method="post" action="/admin/invites/${inv.id}/stop" class="inline"><button class="small secondary">Stop link</button></form>` : ''}
      </article>`;
    }).join('');
    page(req, res, 'Invites', `<link rel="stylesheet" href="/affiliate.css"><link rel="stylesheet" href="/invite.css">
<div class="mp">
  <form method="post" action="/admin/invites" class="mp-glass">
    <div class="mp-head"><h1>Invite links</h1></div>
    <p class="muted small">Make a link for an influencer. They open it, continue with Google and a Pro trial starts at once: every tool, no card, no plan to pick.</p>
    <div class="inv-form">
      <label class="mp-field"><span>Who is it for</span><span class="mp-inp"><input name="label" maxlength="60" placeholder="e.g. John (YouTube)" required></span></label>
      <label class="mp-field"><span>Pro trial</span><span class="mp-inp"><input name="days" value="30" inputmode="numeric"><i>days</i></span></label>
      <label class="mp-field"><span>People who can use it</span><span class="mp-inp"><input name="max_uses" value="1" inputmode="numeric"></span></label>
      <label class="mp-field"><span>Link works for</span><span class="mp-inp"><input name="valid_days" value="14" inputmode="numeric"><i>days</i></span></label>
      <label class="mp-field"><span>Creator (gets the sign-ups)</span><span class="mp-inp inv-sel"><select name="creator_id"><option value="">None</option>${creators.map((c) => `<option value="${c.id}">${esc(c.ref_code ? `${c.ref_code} · ` : '')}${esc(c.handle ? '@' + c.handle : c.name || c.email)}</option>`).join('')}</select></span></label>
    </div>
    <button>Make invite link</button>
  </form>
  <section class="mp-glass">
    <div class="mp-head"><h2>Your invites</h2><b>${rows.length}</b></div>
    ${list || '<p class="muted">No invites yet. Make one above, then send the link to the influencer.</p>'}
  </section>
</div>
<script src="/affiliate.js"></script>`);
  });

  app.post('/admin/invites', requireAdmin, (req, res) => {
    const label = String(req.body.label || '').trim().slice(0, 60);
    const days = clamp(req.body.days, 1, 365, 30);
    const maxUses = clamp(req.body.max_uses, 1, 1000, 1);
    const valid = clamp(req.body.valid_days, 0, 365, 14);
    const cid = Number(req.body.creator_id) || null;
    const creator = cid ? db.prepare('SELECT id FROM users WHERE id = ?').get(cid) : null;
    let token;
    do { token = newToken(); } while (db.prepare('SELECT 1 FROM invites WHERE token = ?').get(token));
    db.prepare(`INSERT INTO invites (token, label, days, max_uses, creator_id, expires_at) VALUES (?, ?, ?, ?, ?, ${valid ? "datetime('now', ?)" : 'NULL'})`)
      .run(...[token, label, days, maxUses, creator ? creator.id : null].concat(valid ? [`+${valid} days`] : []));
    flash(req, 'ok', `Invite ready for ${label || 'your influencer'}. Copy the link below and send it.`);
    res.redirect('/admin/invites');
  });

  app.post('/admin/invites/:id/stop', requireAdmin, (req, res) => {
    db.prepare('UPDATE invites SET stopped = 1 WHERE id = ?').run(Number(req.params.id));
    flash(req, 'ok', 'Invite link stopped. Anyone who already joined keeps their trial.');
    res.redirect('/admin/invites');
  });

  return { pending, afterSignIn };
};
