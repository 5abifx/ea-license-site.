// Plans shown on /pricing and applied by the admin "Mark as paid" button.
// Edit prices and features here. `eas`: 'all' = every active EA, or a list of EA codes.
// `annual` is the per-month price when billed yearly (charged as annual × 12).
// Launch price: `list` is the regular price; members pay LAUNCH_OFF % less until the owner ends the offer
// (env LAUNCH_OFF=0 = regular prices; nothing else changes). `monthly` / `annual` below are what is charged.
const LAUNCH_OFF = Math.max(0, Math.min(90, Number(process.env.LAUNCH_OFF ?? 50) || 0));
const sale = (n) => Math.round(n * (100 - LAUNCH_OFF)) / 100;
const PLANS = [
  { id: 'journal', name: 'Journal', tagline: 'for traders who want to review',
    list: { monthly: 30, annual: 22 }, accounts: 3, eas: ['JOURNAL'],
    features: ['Trade Journal for MT5, NinjaTrader 8 and Quantower', 'Syncs every trade by itself, or log trades by hand', 'Desk, calendar and Insights: edge score and leaks to fix',
      'Live screen for a second monitor, iPad or phone', 'Share Studio: cards and clips from real trades', 'Trade plans, Study room and what-if replay', 'Prop firm desk: room left today', 'Up to 3 accounts'] },
  { id: 'katana', name: 'KATANA', tagline: 'for active traders', popular: true,
    list: { monthly: 40, annual: 30 }, accounts: 3, eas: 'all',
    extrasTitle: 'Everything in Journal, plus',
    features: ['KATANA risk manager', 'Shield: closes all + locks at your daily or max loss', 'Prop firm presets, trailing drawdown', 'Payout consistency rule guard', 'R:R lock and floating loss limit', 'Prop or live account, set automatically', 'News lock and tilt guard', 'Phone alerts', 'Auto lot size and stop loss', 'Up to 3 MT5 accounts', 'Prop-firm support email'] },
  { id: 'pro', name: 'Pro', tagline: 'for funded and multi-account traders',
    list: { monthly: 78, annual: 58 }, accounts: 10, eas: 'all',
    extrasTitle: 'Everything in KATANA, plus',
    addEas: ['COPIER'],
    features: ['Up to 10 accounts', '5ABI Copier: copy trades to every account', 'Every new EA as it is released', 'Priority support'] },
  // Sold on its own for people who only want copying (shown as a band under the plan cards, not a 4th card).
  // COPIER is plan-only: 'all' plans do not include it (PLAN_ONLY_EAS in server.js); Pro adds it with addEas.
  { id: 'copier', name: 'Copier', tagline: 'copy one account to many', standalone: true,
    list: { monthly: 25, annual: 19 }, accounts: 5, eas: ['COPIER'],
    features: ['5ABI Copier for MT5', 'Same risk % on every account', 'Daily and max loss guards per account',
      'Pause or close every copy from one screen', 'Copies opens, SL/TP moves, partials and closes', 'Up to 5 MT5 accounts (1 master + 4 followers)'] },
].map((p) => ({ ...p, monthly: sale(p.list.monthly), annual: sale(p.list.annual) }));
// Free plan: never charged, so it is not in PLANS (Stripe, Admin "Mark as paid" and sales only see paid plans).
// Free limits (same env as src/free.js, which enforces them)
const FREE_TRADES = Math.max(0, Number(process.env.FREE_TRADES ?? 100) || 0);
const FREE_CARDS = Math.max(0, Number(process.env.FREE_CARDS ?? 5) || 0);
const FREE = { id: 'free', name: 'Free', tagline: 'to start journaling', accounts: 1,
  features: [`Log or import up to ${FREE_TRADES} trades (CSV)`, 'Calendar and basic stats', `${FREE_CARDS} share cards a month`, 'No auto-sync'] };

// What each plan has, row by row, for the compare table on /pricing. true = included, a string = included with a note.
const COMPARE = [
  ['Journal', [
    ['Log trades by hand', true, true, true, true],
    ['Import a CSV file', true, true, true, true],
    ['Trades you log or import', String(FREE_TRADES), 'No limit', 'No limit', 'No limit'],
    ['Auto-sync from MT5, NinjaTrader 8, Quantower', false, true, true, true],
    ['Accounts', '1', '3', '3', '10'],
    ['Calendar and basic stats', true, true, true, true],
    ['Insights: edge score, leaks and fixes', false, true, true, true],
    ['Desk, Live screen, prop firm desk', false, true, true, true],
    ['Share Studio: cards and video clips', `${FREE_CARDS} cards / mo`, true, true, true],
    ['Trade plans, Study room, what-if replay', false, true, true, true],
  ]],
  ['Risk manager', [
    ['KATANA: daily and max loss lock', false, false, true, true],
    ['Prop firm presets, news lock, tilt guard', false, false, true, true],
    ['Phone alerts', false, false, true, true],
    ['5ABI Copier: copy trades to every account', false, false, false, true],
    ['Every new EA as it is released', false, false, false, true],
    ['Priority support', false, false, false, true],
  ]],
];

const BILLING = { monthly: { label: 'Monthly', days: 30 }, annual: { label: 'Annual', days: 365 } };

// the plan cards (Copier is shown on its own band)
const cardPlans = () => PLANS.filter((p) => !p.standalone);
const getPlan = (id) => PLANS.find((p) => p.id === id) || null;
const cleanBilling = (b) => (b === 'annual' ? 'annual' : 'monthly');
const perMonth = (p, billing) => (billing === 'annual' ? p.annual : p.monthly);
const dueNow = (p, billing) => (billing === 'annual' ? p.annual * 12 : p.monthly);
const maxSave = () => Math.max(...cardPlans().map((p) => Math.floor((1 - p.annual / p.monthly) * 100)));

// the regular price per month for a billing period (shown struck through while the launch price is on)
const listPerMonth = (p, billing) => (billing === 'annual' ? p.list.annual : p.list.monthly);

module.exports = { cardPlans, FREE, COMPARE, LAUNCH_OFF, listPerMonth, PLANS, BILLING, getPlan, cleanBilling, perMonth, dueNow, maxSave };
