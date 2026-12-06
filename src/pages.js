// Public info pages: FAQ, terms, privacy, robots.txt and the 404 page
const { esc, SITE_NAME } = require('./views');
const seo = require('./seo');

module.exports = function pages(app, { page, trialDays, PRICE_TEXT, PAID_DAYS, TRIAL_ACCOUNTS, MAX_ACCOUNTS_DEFAULT }) {
  const CONTACT_URL = process.env.CONTACT_URL || process.env.PAYMENT_URL || '';
  const contact = (text) => (CONTACT_URL ? `<a href="${esc(CONTACT_URL)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));
  const updated = '6 December 2026';
  const name = esc(SITE_NAME);

  app.get('/robots.txt', (req, res) => {
    // AI search bots (they find and recommend the site) may read the public pages; bots that only
    // collect AI training data are told to stay out. Everything behind sign-in is closed to all bots.
    const open = 'Allow: /$\nAllow: /katana\nAllow: /trade-journal\nAllow: /pricing\nAllow: /why\nAllow: /faq\nAllow: /terms\nAllow: /privacy\nAllow: /help/\nAllow: /cine/\nAllow: /shots/\nAllow: /*.css\nAllow: /*.js\nAllow: /*.png\nAllow: /*.webp\nDisallow: /\n';
    const noTraining = ['GPTBot', 'CCBot', 'Google-Extended', 'Applebot-Extended', 'anthropic-ai', 'ClaudeBot', 'Bytespider', 'meta-externalagent', 'cohere-training-data-crawler', 'Diffbot', 'Omgilibot'];
    res.type('text/plain').send(noTraining.map((b) => `User-agent: ${b}\nDisallow: /\n`).join('\n') + `\nUser-agent: *\n${open}\nSitemap: ${seo.SITE_URL}/sitemap.xml\n`);
  });
  seo.routes(app);

  app.get('/faq', (req, res) => {
    const trial = trialDays();
    const qa = [
      ...(trial ? [
        ['How does the free trial work?', `Create an account and you get ${trial} days of full access to every ${name} tool: the Trade Journal, KATANA and every EA. Sign up with Google and no card is needed.`],
        ['What happens when the trial ends?', `The EA stops opening trades on your account. To keep using it, pick a plan on the <a href="/pricing">pricing page</a> (from ${esc(PRICE_TEXT)}) and we reactivate your license.`],
        ['Can I get a second free trial?', 'No. Each MT5 account number can only be used for one free trial, even with a different email.'],
      ] : []),
      ['Why is it called 5ABI.FX?', '5ABI is said "Punjabi": panj means five and aab means water, so Punjab is the land of five rivers. That is why many traders know us as Punjabi FX. Same site, same tools.'],
      ['Is there a free plan?', 'Yes. The Free plan lets you log trades by hand or import a CSV file, with the calendar, basic stats and share cards on 1 account. Paid plans add auto-sync from MT5, NinjaTrader 8 and Quantower, Insights, the Desk and Live screen.'],
      ['Which platforms does the Trade Journal work with?', 'MetaTrader 5, NinjaTrader 8 and Quantower. Each has its own small add-on on My Tools and they all use the same journal key. You can also log trades by hand or import a CSV file from any platform.'],
      ['Does MT5 have to stay open for the journal?', 'Only for trades to arrive live. When you open MT5 again, the Journal EA also sends every trade closed while it was off (up to a year back), so nothing is missed. A VPS is not needed for the journal.'],
      ['Who can see my trades?', 'Only you. Nothing is public unless you switch on your public page or post a share card yourself. Account numbers and broker are never shown on cards or public pages.'],
      ['Can I add trades by hand or import them?', 'Yes. Use Log a trade in the Journal menu for one trade, or import a CSV file (from your broker, another journal or a spreadsheet) for many at once.'],
      ['Can I download or delete my data?', 'Yes. Under Account → Profile you can download every trade as a CSV file and delete your account and all its data yourself.'],
      ['How do I pay?', `Use the Subscribe button in your dashboard, or ${contact('contact us')}. Once your payment is confirmed we extend your license by ${PAID_DAYS} days.`],
      ['How many MT5 accounts can I use?', `${trial ? `${TRIAL_ACCOUNTS} during the trial and ` : ''}up to ${MAX_ACCOUNTS_DEFAULT} on a paid plan. Add and remove account numbers yourself in the dashboard.`],
      ['Can I change broker or account?', 'Yes. Remove the old account number in your dashboard and add the new one. The EA works on the new account within the hour.'],
      ['Which platform does KATANA run on?', 'MetaTrader 5 (MT5). KATANA needs MT5 to stay open to protect your account, so most traders run it on a VPS.'],
      ['How do I install the EA?', 'Download it from your dashboard, copy it into MT5 (File → Open Data Folder → MQL5 → Experts), allow WebRequest for this website under Tools → Options → Expert Advisors, then attach it to a chart. The dashboard shows the exact URL to allow.'],
      ['My prop firm blocks the EA ("AutoTrading disabled by server").', 'Many prop firms switch EA trading off until you ask. Use our <a href="/help/ea-blocked">ready-to-send support email</a>: fill in your account and copy it to their support. On FundedNext, EAs need their paid EA add-on (about $5) first.'],
      ['What does KATANA Shield do?', 'When your daily loss or max drawdown is reached (open trades count), KATANA closes every trade on the account, deletes pending orders and locks trading: until tomorrow for the daily limit, and until you unlock it for max drawdown. It stops a small safety buffer before your firm\'s limit. Turn it on or off under SETTINGS → SHIELD.'],
      ['Does KATANA know my prop firm\'s rules?', 'Pick FundedNext, FTMO, FundingPips or The5ers under SETTINGS → RULES and the daily loss, max drawdown and target fill in. You can also choose static, trailing or end-of-day drawdown. Firms change rules, so always check the numbers on your firm\'s dashboard.'],
      ['Does KATANA stop me trading the news?', 'Yes, if you want. The news lock reads MT5\'s own economic calendar and pauses new KATANA trades a few minutes before and after high-impact news for your pair (5 minutes by default). It can also close that pair\'s trades before the news.'],
      ['Can KATANA send alerts to my phone?', 'Yes. Add your MetaQuotes ID in MT5 under Tools → Options → Notifications. KATANA then sends a push when you have used 50% and 80% of a limit, before news, when it locks, and when a stop or target is hit.'],
      ['What is a consistency rule, and how does KATANA handle it?', 'Many prop firms only pay out if no single day is more than a set share of your profit, for example 40%. KATANA tracks it for you, shows how much today can still make, and stops new trades for the day before you go over. Trades already open keep running.'],
      ['Which firms\' consistency rules are built in?', 'FundedNext On-Demand (40%), FundingPips On-Demand (35%) and FTMO 1-Step (best day under 50% of your winning days). For any other firm, type its % once in KATANA\'s settings. Firms change their rules often, so check your firm\'s current rules page.'],
      ['Will the R:R lock or floating loss limit affect my live account?', 'No. They are prop tools. KATANA knows a prop account from a live one and switches them on only where they belong. You can also set it by hand, and every account keeps its own settings.'],
      ['Can I still move my stop to break-even with the R:R lock on?', 'Yes. KATANA\'s own break-even still works with the lock on. Lines dragged by hand on the chart are put back.'],
      ['Do I get updates?', 'Yes. New versions appear in your dashboard as soon as they are released, at no extra cost.'],
      ['Can I cancel?', 'Yes, anytime. There is no contract. If you do not renew, your license simply ends at the end of the period you paid for.'],
      ['Is profit guaranteed?', 'No. Trading forex and CFDs is risky and you can lose money. An EA follows fixed rules, but no strategy wins every trade. Only trade money you can afford to lose.'],
    ];
    page(req, res, 'FAQ', `
    <div class="prose">
      <h1>Frequently asked questions</h1>
      ${qa.map(([q, a]) => `<details class="faq"><summary>${q}</summary><p>${a}</p></details>`).join('')}
      <p class="muted">Still stuck? ${contact('Get in touch')}${CONTACT_URL ? '' : ' with us'} and we will help.</p>
    </div>`, { ld: seo.faqData(qa) });
  });

  app.get('/terms', (req, res) => page(req, res, 'Terms of service', `
    <div class="prose">
      <h1>Terms of service</h1>
      <p class="muted">Last updated ${updated}</p>
      <p>These terms apply when you create an account on this website or use any ${name} Expert Advisor ("EA"). By signing up you agree to them.</p>
      <h2>1. What you get</h2>
      <p>A personal, non-transferable license to use the ${name} website, Trade Journal and the EAs and add-ons assigned to your account (MetaTrader 5, NinjaTrader 8, Quantower) on the trading accounts you register, for as long as your plan is active. The Free plan has no end date but fewer features. You may not share, resell, copy, decompile or modify the EA files.</p>
      <h2>2. Free trial</h2>
      <p>New accounts may receive a free trial for a limited number of days, with or without a card. One trial is allowed per person, per Google account and per trading account. We may end a trial early if we see abuse, such as multiple accounts.</p>
      <h2>3. Price and payment</h2>
      <p>After any trial, access costs the price of your plan shown on the <a href="/pricing">pricing page</a> (from ${esc(PRICE_TEXT)}), paid in advance. Each payment extends your license by ${PAID_DAYS} days, or 365 days on annual billing. Prices may change; a change applies from your next payment.</p>
      <h2>4. Cancellation. All payments are final, no refunds</h2>
      <p>You can cancel at any time from your dashboard (Manage billing). Cancelling stops future renewals; you keep access until the end of the period you already paid for. Because you can test every EA and the Trade Journal during the free trial and on the Free plan, <strong>every payment is final and non-refundable</strong>, in full or in part, once it is made. This includes renewals you forgot to cancel, unused time, accounts you stopped trading, prop firm or broker rules that block EAs, and trading losses.</p>
      <h2>4a. Chargebacks and disputes</h2>
      <p>You agree to contact us first about any problem and not to open a chargeback or payment dispute for a payment covered by these terms. If a dispute is opened, we may share these terms, your acceptance record (date, time, plan, IP address and device), your license checks and your journal activity with the payment provider, and we may suspend your licenses while it is open.</p>
      <h2>4b. Trade Journal</h2>
      <p>The Trade Journal, Insights, edge score, prop firm guard and share cards are tools to review your own trading. Their numbers come from what your trading platform and the journal add-on send, or what you log or import yourself, and may be incomplete or delayed. They are not financial advice or a guarantee of prop firm rules; always check your firm's own dashboard. You are responsible for what you share publicly from your journal. To make Insights more accurate over time, anonymous patterns from ended accounts are used to improve them, as described in the <a href="/privacy">Privacy policy</a>.</p>
      <h2>5. Trading risk</h2>
      <p>Trading forex, CFDs and other leveraged products carries a high level of risk and may not be suitable for you. You can lose some or all of your money. ${name} provides software, not financial advice. Past or simulated performance does not guarantee future results. You alone decide whether and how to use the EA and you are responsible for all trades on your accounts.</p>
      <h2>6. Availability</h2>
      <p>We work to keep the website and license check running, but we do not guarantee uninterrupted service. We are not liable for losses caused by outages, broker or platform problems, internet issues or settings on your side.</p>
      <h2>7. Limitation of liability</h2>
      <p>To the extent the law allows, our total liability to you is limited to the amount you paid us in the last 30 days, and we are not liable for any trading losses or lost profits.</p>
      <h2>8. Suspension</h2>
      <p>We may suspend or close accounts that break these terms, share licenses or try to bypass the license check.</p>
      <h2>9. Changes</h2>
      <p>We may update these terms. The date at the top shows the latest version. Continuing to use the service means you accept the updated terms.</p>
      <h2>10. Contact</h2>
      <p>Questions about these terms? ${contact('Contact us')}.</p>
    </div>`));

  app.get('/privacy', (req, res) => page(req, res, 'Privacy policy', `
    <div class="prose">
      <h1>Privacy policy</h1>
      <p class="muted">Last updated ${updated}</p>
      <h2>What we collect</h2>
      <ul>
        <li><strong>Account details:</strong> your name, email address and a securely hashed password. If you sign in with Google we receive only your name, email and Google account ID.</li>
        <li><strong>License data:</strong> the trading account numbers or names you register (MetaTrader 5, NinjaTrader 8, Quantower) and when a tool last checked its license.</li>
        <li><strong>Trade journal</strong> (only if you use it): the trades your journal add-on sends, trades you log by hand or import from a file, and your notes, tags, plans, goals and set-up answers.</li>
        <li><strong>Pictures you add:</strong> chart screenshots, share cards you save, your profile picture and screenshots attached to a bug report. Pictures and clips you pick only as a background stay in your own browser and are never uploaded.</li>
        <li><strong>Public page</strong> (only if you switch it on): the username, bio, social links and trades you choose to show. Account numbers, broker and email are never shown.</li>
        <li><strong>Affiliates and creators</strong> (only if you take part): who joined through your link or code, their payments and your share, and the payout details you give us.</li>
        <li><strong>Agreement records:</strong> when you accept the terms before paying, the date, plan, IP address and device.</li>
        <li><strong>Technical data:</strong> IP addresses in server logs and for rate limiting sign-in attempts.</li>
      </ul>
      <h2>Why we use it</h2>
      <p>To run your account, check your license, match payments to your account, prevent abuse of free trials and contact you about your account. We do not sell your data or use it for advertising.</p>
      <p>To keep improving Insights, we use anonymous trading patterns from ended accounts (for example which habits an account had and whether it passed or ended early). These counts hold no names, account numbers or individual trades. You can leave them out under Settings → Your data.</p>
      <h2 id="cookies">Cookies</h2>
      <p>We use one cookie to keep you signed in. It is required for the site to work. The same cookie holds a random visitor number so we can count how many people open our pages and which link brought them (no IP address is stored and nothing is shared). We do not use advertising or third-party tracking cookies.</p>
      <p>One cookie is optional: if you came through someone's referral link and you choose <strong>Accept all</strong> in the cookie box, we remember who referred you for the referral period so they get credit. Choose <strong>Reject non-essential</strong> and it is not kept. A small cookie remembers your choice. To change it, clear this site's cookies and the box shows again.</p>
      <p>To keep bots out, the sign-up form (and the sign-in form after a few wrong passwords) may show a quick check by Cloudflare Turnstile. It does not track you for advertising.</p>
      <h2>Payments</h2>
      <p>Payments are handled by Stripe (or the payment provider you choose at checkout), under their own privacy policy. We do not see or store your card details.</p>
      <h2>Who else handles it</h2>
      <p>The site runs on Render (hosting) behind Cloudflare. Google handles Google sign-in, Stripe handles payments and Cloudflare Turnstile checks for bots. Each only gets what it needs to do that job. Mentors you choose to share your journal with in Mentor Mode can see it; account numbers stay masked.</p>
      <h2>How long we keep it</h2>
      <p>While your account exists. When you delete your account, your journal, pictures and settings are deleted with it. Records of trading accounts that used a free trial, payments and agreement records are kept as long as the law or a payment dispute needs them.</p>
      <h2>Your rights</h2>
      <p>Under Account → Profile you can download all your trades as a CSV file and delete your account yourself. You can also ask us for a copy of your data or to correct it: ${contact('contact us')}.</p>
      <h2>Changes</h2>
      <p>We may update this policy. The date at the top shows the latest version.</p>
    </div>`));

  // Anything not matched above
  app.use((req, res) => {
    res.status(404);
    page(req, res, 'Page not found', `
    <div class="prose center">
      <p class="big404">404</p>
      <h1>This page doesn't exist</h1>
      <p class="muted">The link may be old or mistyped.</p>
      <p><a class="btn" href="/">Go to the homepage</a></p>
    </div>`);
  });
};
module.exports.TERMS_VERSION = '2026-11-28';   // change when the terms change (saved with each buyer's acceptance)
