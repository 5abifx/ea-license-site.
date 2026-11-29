// Free plan: what a member keeps when no paid plan or trial is running (trial ended, plan lapsed, card never added).
// They keep their journal: the calendar, every trade page, Log trade, CSV import and share cards, with limits that
// let them try it and then nudge them to a paid plan:
//   FREE_TRADES  trades they can log or import by hand (default 100; synced trades never arrive on Free)
//   FREE_CARDS   share cards saved per calendar month (default 5)
// Auto-sync from MT5 / NinjaTrader / Quantower and the paid pages (Desk, Insights, Live, Study room, trade plans,
// mentor) show an upgrade page instead. Admins are never on Free.
const { esc } = require('./views');

const FREE_TRADES = Math.max(0, Number(process.env.FREE_TRADES ?? 100) || 0);
const FREE_CARDS = Math.max(0, Number(process.env.FREE_CARDS ?? 5) || 0);

// pages that need a paid plan, with the line shown on the upgrade page
const PAID = [
  ['/journal/insights', 'Insights', 'Your edge score, the leaks that cost you money and how to fix each one.'],
  ['/journal/live', 'The Live screen', 'Today\'s P&L, your open trade and your limits on a second screen while you trade.'],
  ['/journal/study', 'The Study room', 'Chart screenshots with your own marks, setups and a playbook.'],
  ['/journal/plan', 'Trade plans', 'Plan a trade before you click, then see plan vs result.'],
  ['/journal/mentor', 'Mentor Mode', 'Share your journal with your mentor.'],
  ['/journal/studio/clip', 'Video backgrounds', 'Clips behind your share cards.'],
];

module.exports = function free(app, { db, page, isExpired }) {
  db.exec('CREATE TABLE IF NOT EXISTS card_uses (user_id INTEGER NOT NULL, month TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, month))');
  const tcols = () => new Set(db.prepare('PRAGMA table_info(journal_trades)').all().map((c) => c.name));

  const isFree = (u) => Boolean(u && !u.is_admin && u.status === 'active' && isExpired(u));
  const month = () => new Date().toISOString().slice(0, 7);
  const cardsUsed = (u) => (db.prepare('SELECT n FROM card_uses WHERE user_id = ? AND month = ?').get(u.id, month()) || {}).n || 0;
  // trades the member added by hand or from a file (Log trade and CSV import put them on account "0")
  const tradesUsed = (u) => db.prepare(`SELECT COUNT(*) AS n FROM journal_trades WHERE user_id = ? AND (account_number = '0'${tcols().has('manual') ? ' OR manual = 1' : ''})`).get(u.id).n;
  const tradesLeft = (u) => (isFree(u) ? Math.max(0, FREE_TRADES - tradesUsed(u)) : Infinity);

  const upgrade = (req, res, what, why) => page(req, res, what, `
    <section class="card narrow free-up">
      <span class="tag">Paid plans</span>
      <h1>${esc(what)} comes with a paid plan</h1>
      <p>${esc(why)}</p>
      <p class="muted">You're on the Free plan. Your journal, trades and cards stay as they are. Auto-sync from MT5, NinjaTrader and Quantower comes with every paid plan too.</p>
      <p><a class="btn" href="/pricing?plan=journal">See plans</a> <a class="btn secondary" href="/journal">Back to my journal</a></p>
    </section>`);

  app.use((req, res, next) => {
    req.freePlan = isFree(req.user);
    if (!req.freePlan || req.method !== 'GET') return next();
    // the Desk is the members' home: Free lands on the journal instead
    if (req.path === '/journal/desk') return res.redirect(req.user.onboard === 0 ? '/dashboard' : '/journal');   // new sign-ups get the set-up first
    const hit = PAID.find(([p]) => req.path === p || req.path.startsWith(p + '/') || (p.endsWith('/clip') && req.path.startsWith(p)));
    if (hit && !req.path.endsWith('.json')) return upgrade(req, res, hit[1], hit[2]);
    next();
  });

  // a share card is about to be saved: Free counts them per month (public/save-file.js asks first)
  app.post('/api/card/use', (req, res) => {
    const u = req.user;
    if (!u) return res.status(401).json({ ok: false });
    if (!isFree(u)) return res.json({ ok: true });
    const used = cardsUsed(u);
    if (used >= FREE_CARDS) return res.json({ ok: false, used, max: FREE_CARDS, message: `You've saved ${FREE_CARDS} share cards this month, the most on the Free plan. Upgrade for unlimited cards, or wait until next month.` });
    db.prepare('INSERT INTO card_uses (user_id, month, n) VALUES (?, ?, 1) ON CONFLICT(user_id, month) DO UPDATE SET n = n + 1').run(u.id, month());
    res.json({ ok: true, used: used + 1, max: FREE_CARDS });
  });

  // small strip on the journal page for Free members
  // owner: a × in the corner closes it; each time the journal opens it slides back in after a few seconds
  const strip = (u) => (isFree(u) ? `<div class="notice free-strip" data-free-strip hidden><span><strong>Free plan</strong> · ${Math.min(tradesUsed(u), FREE_TRADES)} of ${FREE_TRADES} trades · ${Math.min(cardsUsed(u), FREE_CARDS)} of ${FREE_CARDS} share cards this month · no auto-sync</span><a class="btn small" href="/pricing?plan=journal">Upgrade</a><button type="button" class="free-x" aria-label="Close">×</button></div>
    <style>.notice.free-strip{position:relative;padding-right:56px;animation:free-in .5s cubic-bezier(.2,.8,.2,1)}@keyframes free-in{from{opacity:0;transform:translateY(-10px)}}
    .notice.free-strip .free-x{position:absolute;top:50%;right:12px;margin-top:-15px;width:30px;height:30px;min-width:0;min-height:0;padding:0;border-radius:50%;display:grid;place-items:center;font-size:18px;line-height:1;letter-spacing:0;text-transform:none;background:rgba(255,255,255,.08);color:#f4f4f5;border:0;box-shadow:none}.notice.free-strip .free-x:hover{background:rgba(255,255,255,.16)}</style>
    <script>(function(){var s=document.querySelector('[data-free-strip]');if(!s)return;s.querySelector('.free-x').onclick=function(){s.hidden=true;};setTimeout(function(){s.hidden=false;},4000);})();</script>` : '');

  return { isFree, tradesLeft, strip, FREE_TRADES, FREE_CARDS };
};
module.exports.FREE_TRADES = FREE_TRADES;
module.exports.FREE_CARDS = FREE_CARDS;
