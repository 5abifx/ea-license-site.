// My Tools page (/dashboard): downloads grouped per trading platform (MT5, NinjaTrader 8, Quantower),
// each with its own install steps; the journal key every platform's Trade Journal needs; accounts.
// Tools the member does not have yet still show, locked, with why they need it and where to unlock it.
// Chart themes sit in the MT5 tab with a colour preview. Accounts show whether an EA checked in lately.
const crypto = require('crypto');
const { esc, fmtDate } = require('./views');
const { db } = require('./db');

// platforms the Trade Journal runs on; MT5 also has KATANA, Compass (students) and the chart themes.
// col = the eas column prefix of that build's upload (Admin > EAs), dl = /download/:id/<dl>
const PLATFORMS = [
  { key: 'mt5', name: 'MetaTrader 5', short: 'MT5', logo: '/platforms/mt5.webp', has: 'KATANA · Trade Journal · Chart themes' },
  { key: 'nt8', name: 'NinjaTrader 8', short: 'NinjaTrader 8', logo: '/platforms/nt8.svg', has: 'Trade Journal', col: 'nt', dl: 'nt8', file: '.zip add-on',
    steps: [
      ['Import it', 'In NinjaTrader: <b>Tools → Import → NinjaScript Add-On</b> and pick the .zip you downloaded. No need to unzip it.'],
      ['Add it to one chart', 'Open any chart, right-click → <b>Indicators</b>, add <b>5ABI Journal</b>. One chart is enough: it logs every account and instrument.'],
      ['Paste your journal key', 'Paste the key from the top of this page into <b>Journal key</b> and press OK.'],
      ['Add your account names', 'The panel on the chart lists each account name (e.g. <code>Sim101</code>). Add those names under <a href="#accounts">Your accounts</a> below.'],
    ] },
  { key: 'qt', name: 'Quantower', short: 'Quantower', logo: '/platforms/quantower.svg', has: 'Trade Journal', col: 'qt', dl: 'qt', file: '.zip folder',
    steps: [
      ['Unzip it into Quantower', 'Unzip the download. Copy the folder <b>5ABI Journal</b> into <code>Quantower\\Settings\\Scripts\\Strategies</code>, then restart Quantower.'],
      ['Add it in Strategies Manager', 'Open <b>Strategies Manager</b> and add <b>5ABI Journal</b>.'],
      ['Paste your journal key', 'Paste the key from the top of this page into <b>Journal key</b> and press <b>Start</b>.'],
      ['Add your account names', 'Its panel lists each account name. Add those names under <a href="#accounts">Your accounts</a> below.'],
    ] },
];
const platLogo = (p, cls = 'pf-logo') => `<span class="${cls} pf-${p.key}"><img src="${p.logo}" alt="" width="28" height="28"></span>`;

// what each tool does; codes match Admin > EAs. Tools not listed here show only when the member has them.
const TOOLS = {
  KATANA: {
    kind: 'Risk manager', glow: 'rgba(255,90,31,.55)', icon: 'shield',
    why: 'Sizes every trade to your risk and stops you before a bad day becomes a blown account.',
    feats: ['Lot size from your risk % and stop, in one click', 'Daily loss lock that closes and blocks trading', 'Split take-profits and automatic break-even', 'News lock around high-impact releases'],
    steps: ['In MT5: File → Open Data Folder → MQL5 → Experts. Put the downloaded file there.', 'Restart MT5, or right-click Expert Advisors in the Navigator → Refresh.',
      'Add the website address below in Tools → Options → Expert Advisors (Allow WebRequest).', 'Drag KATANA onto one chart, set your risk %, and switch on Algo Trading.'],
    unlock: { href: '/pricing', label: 'See plans' },
  },
  JOURNAL: {
    kind: 'Trade journal', glow: 'rgba(47,211,180,.45)', icon: 'journal',
    why: 'Sends every closed trade to your journal with its real chart, so the Desk and Insights can find what costs you money.',
    feats: ['Every trade logged with entry, stop, target and candles', 'Trade replay and share cards come from it', 'Feeds the news calendar on your Desk', 'Light: runs on its own chart next to KATANA'],
    steps: ['Copy your journal key from the top of this page.', 'Put the file in MQL5 → Experts and refresh the Navigator.',
      'Drag it onto any one chart (one chart is enough), paste the key, switch on Algo Trading.', 'Close a trade: it shows in your journal within a minute.'],
    unlock: { href: '/pricing', label: 'See plans' }, extra: { href: '/journal', label: 'Open journal' },
  },
  COPIER: {
    kind: 'Trade copier', glow: 'rgba(255,176,122,.45)', icon: 'copy',
    why: 'Trade once on your main account and every other account copies it, each with its own size and its own loss limits.',
    feats: ['Same risk % on every account, even across brokers', 'Daily loss, max loss, profit target and day cap per account', 'Pauses by itself while KATANA locks an account', 'Pause, resume or close every copy from your phone'],
    steps: ['Each account needs its own MT5 (install the broker MT5 twice, on the same PC or VPS). Add every account number below.',
      'Put the file in MQL5 → Experts in every MT5 and refresh the Navigator.',
      'Main account: drag it on one chart, Role = Master. Other accounts: Role = Follower, same Channel name.',
      'Phone control: on a 2nd chart of the Master MT5 set Role = Phone link and paste the key from the Copier page.'],
    unlock: { href: '/pricing', label: 'See plans' }, extra: { href: '/copier', label: 'Open Copier' },
  },
  COMPASS: {
    kind: 'Directional bias', glow: 'rgba(120,140,255,.4)', icon: 'compass',
    why: 'Shows where the day is likely to go before you take a trade, on the chart you already use.',
    feats: ['Daily and weekly levels drawn for you', 'The session bias in one glance', 'Marks untouched levels until price reaches them', 'Matches the 5ABI.FX chart themes'],
    steps: ['Put the file in MQL5 → Indicators and refresh the Navigator.', 'Keep the Trade Journal EA running on any chart in the same MT5: it unlocks the indicator.',
      'Drag Auction Compass onto your chart, or load a chart theme "with Auction Compass" below.'],
    unlock: { href: '/faq', label: 'How to get access', note: 'Students only' },
  },
};

const ICONS = {
  shield: '<path d="M12 3 4 6v6c0 4.5 3.4 8.2 8 9 4.6-.8 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  journal: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  palette: '<path d="M3 3v18h18"/><path d="M7 15v-4M11 15V7M15 15v-6M19 15v-3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01"/>',
};
const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k] || ICONS.bot}</svg>`;

// chart theme preview: a few candles in the theme's own colours (from the .tpl files)
const THEMES = [
  { name: 'Ember', bg: '#0a0a0b', grid: '#1c1c1f', up: '#26c6a0', dn: '#f0464f', hollow: false },
  { name: 'Paper', bg: '#f5f3ef', grid: '#e6e2da', up: '#1b1b1d', dn: '#1b1b1d', hollow: true },
  { name: 'Cobalt', bg: '#000000', grid: '#10141c', up: '#3d8bff', dn: '#f0464f', hollow: false },
];
function themeSvg(t, seed) {
  let s = seed, p = 50; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const cs = Array.from({ length: 28 }, (_, i) => { const o = p; p += (i > 12 ? (seed % 2 ? 1.1 : -0.9) : 0) + (rnd() - 0.5) * 4; return [o, Math.max(o, p) + rnd() * 2, Math.min(o, p) - rnd() * 2, p]; });
  const hi = Math.max(...cs.map((c) => c[1])), lo = Math.min(...cs.map((c) => c[2])), y = (v) => (6 + (1 - (v - lo) / (hi - lo || 1)) * 72).toFixed(1), bw = 300 / cs.length;
  let out = `<svg viewBox="0 0 300 84" preserveAspectRatio="none" aria-hidden="true"><rect width="300" height="84" fill="${t.bg}"/>`;
  [21, 42, 63].forEach((g) => { out += `<line x1="0" x2="300" y1="${g}" y2="${g}" stroke="${t.grid}"/>`; });
  cs.forEach(([o, h, l, c], i) => { const x = i * bw + bw / 2, up = c >= o, col = up ? t.up : t.dn;
    out += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${y(h)}" y2="${y(l)}" stroke="${col}"/><rect x="${(x - bw * 0.3).toFixed(1)}" width="${(bw * 0.6).toFixed(1)}" y="${Math.min(y(o), y(c))}" height="${Math.max(1, Math.abs(y(o) - y(c))).toFixed(1)}" fill="${up && t.hollow ? t.bg : col}" stroke="${col}"/>`; });
  return out + '</svg>';
}

// setup steps for a new member: each one ticks itself from what the site can see
// (an account added, an EA checking in, a first journal trade); "allow the website" can also be ticked by hand.
function setupSteps({ eas, accounts, hasJournal, trades, site }) {
  const ea = eas.find((e) => e.code === 'KATANA') || eas.find((e) => e.code !== 'JOURNAL') || eas[0];
  const jr = eas.find((e) => e.code === 'JOURNAL');
  const seenAny = accounts.some((a) => a.last_check_at);
  const T = (ea && TOOLS[ea.code]) || { steps: [] };
  const dl = (e, label) => (e && e.file_path ? `<a class="mx-pill" href="/download/${e.id}">${esc(label)} <span aria-hidden="true">↓</span></a>` : '<span class="muted small">Download coming soon</span>');
  const steps = [
    { key: 'acc', label: 'Add your trading account', short: 'Account', done: accounts.length > 0,
      sub: accounts.length ? `<span class="priv-real">${esc(accounts[0].account_number)}</span><span class="priv-mask">Account</span> added` : 'The tools only run on accounts listed here',
      body: `<h2>Add your trading account</h2>
        <p>The tools only run on accounts listed here. MT5: the number under <b>File → Login to Trade Account</b>. NinjaTrader / Quantower: the account name the 5ABI Journal panel shows (e.g. Sim101).</p>
        <form method="post" action="/accounts" class="mx-inp">
          <input name="account_number" placeholder="MT5 number, e.g. 51234567, or NinjaTrader / Quantower account name" pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,39}" required aria-label="Account number or name">
          <input name="label" placeholder="Note (optional), e.g. IC Markets live" maxlength="60" aria-label="Note">
          <button class="mx-pill">Add account <span aria-hidden="true">→</span></button></form>` },
    { key: 'allow', label: 'Allow this website in MT5', short: 'Allow site', done: seenAny, manual: true, sub: 'One setting, once',
      body: `<h2>Allow this website in MT5</h2>
        <p>Your EAs check your licence with this website. MT5 blocks that until you add the address once.</p>
        <div class="mx-path"><span>Tools</span><span>Options</span><span>Expert Advisors</span><span>Allow WebRequest for listed URL</span></div>
        <div class="mx-copy mx-g"><code>${esc(site)}</code><button type="button" class="mx-pill sm" data-copy="${esc(site)}">Copy</button></div>
        <div class="mx-act"><button type="button" class="mx-pill" data-did="allow">I did this <span aria-hidden="true">→</span></button></div>
        <p class="mx-tip">Prop firm says "AutoTrading disabled by server"? <a href="/help/ea-blocked">Get a ready-to-send email</a> for their support.</p>` },
    ...(ea ? [{ key: 'ea', label: `Download and attach ${ea.name}`, short: ea.code === 'KATANA' ? 'KATANA' : 'EA', done: seenAny, sub: 'Ticks when it checks in',
      body: `<h2>Download and attach ${esc(ea.name)}</h2>
        ${T.steps.length ? `<ol class="mx-ol">${T.steps.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : '<p>Put the file in MQL5 → Experts, refresh the Navigator and drag it onto a chart.</p>'}
        <div class="mx-act">${dl(ea, `Download ${ea.name}`)}</div>
        <p class="mx-tip">This step ticks by itself a minute after the EA checks in from your account.</p>` }] : []),
    ...(hasJournal && jr && jr !== ea ? [{ key: 'jr', label: 'Connect the Trade Journal', short: 'Journal', done: trades > 0, sub: 'Ticks on your first trade',
      body: `<h2>Connect the Trade Journal</h2>
        <p>On NinjaTrader 8 or Quantower? Use the <a href="#platforms">platform tabs below</a> for their own download and steps.</p>
        <ol class="mx-ol"><li>Copy your <a href="#key">journal key</a> from this page.</li><li>MT5: put the file in MQL5 → Experts and refresh the Navigator.</li>
          <li>Drag it onto one extra chart (any symbol), paste the key and switch on Algo Trading.</li><li>Close a trade: it shows in your journal within a minute.</li></ol>
        <div class="mx-act">${dl(jr, 'Download for MT5')}<a class="mx-ghost" href="#key">My journal key →</a></div>` }] : []),
  ];
  steps.push({ key: 'app', label: 'Get the app', short: 'App', opt: true, done: false, sub: 'Optional, phone or PC',
    body: `<h2>Put 5ABI.FX on your home screen</h2>
      <p>Open your journal and Desk in one tap, full screen, on your phone or PC. Nothing to download from a store.</p>
      <div class="mx-act"><a class="mx-pill" href="/?install=1">Show me how <span aria-hidden="true">→</span></a></div>` });
  return steps;
}

function html({ u, eas, allEas, accounts, full, student, hasJournal, notices, site, refCard, isStudentOnly, plat }) {
  const owned = new Set(eas.map((e) => e.code));
  // owned tools first, then the known tools they do not have yet (locked)
  const cards = [...eas.map((e) => ({ e, locked: false })),
    // locked teaser cards; student-only tools (Compass) stay out of sight for everyone else
    ...allEas.filter((e) => TOOLS[e.code] && !owned.has(e.code) && !(isStudentOnly && isStudentOnly(e) && !student)).map((e) => ({ e, locked: true }))];
  const now = Date.now();
  const ago = (t) => {
    const h = (now - Date.parse(String(t).replace(' ', 'T') + 'Z')) / 3600e3;
    if (!Number.isFinite(h)) return [99, fmtDate(t)];
    return [h, h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`];
  };
  const seen = (a) => {
    if (!a.last_check_at) return ['off', 'EA not seen yet'];
    const [h, txt] = ago(a.last_check_at);
    return [h <= 24 ? 'on' : 'off', `EA seen ${txt}`];
  };
  const withCompass = student && eas.some(isStudentOnly);
  const trades = hasJournal ? (db.prepare('SELECT COUNT(*) n FROM journal_trades WHERE user_id = ?').get(u.id) || {}).n || 0 : 0;
  const steps = setupSteps({ eas, accounts, hasJournal, trades, site });
  const need = steps.filter((s) => !s.opt);
  const doneN = need.filter((s) => s.done).length;
  const allDone = doneN === need.length;
  const first = String(u.name || '').trim().split(/\s+/)[0];
  const hi = first ? `, ${esc(first.slice(0, 20))}` : '';
  const last = accounts.filter((a) => a.last_check_at).sort((a, b) => String(b.last_check_at).localeCompare(String(a.last_check_at)))[0];
  const R = 58, C = +(2 * Math.PI * R).toFixed(1);

  // journal key: one key for the Trade Journal on every platform (made on first view)
  let jkey = '';
  if (hasJournal) {
    jkey = u.journal_key || '';
    if (!jkey) { jkey = crypto.randomBytes(16).toString('hex'); db.prepare('UPDATE users SET journal_key = ? WHERE id = ?').run(jkey, u.id); u.journal_key = jkey; }
  }
  const jea = eas.find((e) => e.code === 'JOURNAL') || allEas.find((e) => e.code === 'JOURNAL');
  // open the tab of the platform this member last journaled from (?p= wins)
  const lastPlat = hasJournal ? (db.prepare('SELECT platform FROM journal_trades WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(u.id) || {}).platform : '';
  const pick = PLATFORMS.find((p) => p.key === plat) ? plat : ({ NinjaTrader: 'nt8', Quantower: 'qt' }[lastPlat] || 'mt5');
  // one tool on a platform's branch: icon, name, status, why, download, install steps (folded unless open)
  const node = ({ ico, name, kind, why, tag, tagCls, cta, steps, open, extra }) => `<article class="pf-node mx-g">
      <div class="pn-top"><span class="ea-ico">${icon(ico)}</span><div class="pn-name"><b>${esc(name)}</b><small>${esc(kind)}</small></div><span class="tag ${tagCls}">${esc(tag)}</span></div>
      ${why ? `<p class="pn-why">${why}</p>` : ''}
      ${extra || ''}
      ${open ? `<div class="pn-act">${cta}</div>` : ''}
      ${steps && steps.length ? `<details class="pn-how"${open ? ' open' : ''}><summary>How to install</summary><ol class="pn-steps">${steps.map((x, i) => `<li><i>${i + 1}</i><div>${Array.isArray(x) ? `<b>${x[0]}</b><p>${x[1]}</p>` : `<p>${esc(x)}</p>`}</div></li>`).join('')}</ol></details>` : ''}
      ${open ? '' : `<div class="pn-act">${cta}</div>`}
    </article>`;
  const mt5Nodes = () => {
    const tools = cards.map(({ e, locked }) => {
      const T = TOOLS[e.code] || { kind: e.description || 'Expert Advisor', feats: [], steps: [], icon: 'bot' };
      const cta = locked ? `<a class="mx-ghost hi" href="${T.unlock.href}">${esc(T.unlock.label)} →</a>`
        : `${e.file_path ? `<a class="mx-pill sm" href="/download/${e.id}">Download <span aria-hidden="true">↓</span></a>` : '<span class="mx-soon">Coming soon</span>'}${T.extra && hasJournal ? `<a class="mx-ghost" href="${T.extra.href}">${esc(T.extra.label)}</a>` : ''}<span class="mx-ver">v${esc(e.version)}</span>`;
      return node({ ico: locked ? 'lock' : T.icon, name: e.name, kind: T.kind, why: esc(T.why || e.description || ''), tag: locked ? (T.unlock.note || 'Locked') : 'Unlocked',
        tagCls: locked ? 'lock' : 'ok', cta, steps: locked ? [] : T.steps });
    });
    tools.push(node({ ico: 'palette', name: 'Chart themes', kind: 'MT5 chart templates', why: 'KATANA and Compass are drawn to match them.', tag: 'Free', tagCls: 'ok',
      extra: `<div class="th-grid pn-themes">${THEMES.map((t, i) => `<div class="th"><div class="th-pic">${themeSvg(t, 7 + i * 13)}</div>
        <a class="th-dl" href="/templates/5ABI.FX%20${t.name}.tpl" download><b>${t.name}</b><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14"/></svg></a>${withCompass ? `<a class="th-dl th-cp" href="/templates/5ABI.FX%20${t.name}%20Compass.tpl" download><span>+ Compass</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14"/></svg></a>` : ''}</div>`).join('')}</div>`,
      steps: ['Put the file in MQL5 → Profiles → Templates.', 'Right-click a chart → Templates and pick it.'], cta: '' }));
    return tools;
  };
  const otherNodes = (p) => {
    const ready = jea && jea[`${p.col}_file_path`];
    const cta = !hasJournal ? '<a class="mx-ghost hi" href="/pricing">See plans →</a><span class="muted small">Comes with the Journal and Pro plans.</span>'
      : ready ? `<a class="mx-pill sm" href="/download/${jea.id}/${p.dl}">Download for ${esc(p.short)} <span aria-hidden="true">↓</span></a><span class="muted small">${esc(p.file)}</span>`
        : '<span class="mx-soon">Download coming soon</span>';
    return [node({ ico: 'journal', name: '5ABI Journal', kind: `Trade journal for ${p.name}`, tag: hasJournal ? 'Unlocked' : 'Locked', tagCls: hasJournal ? 'ok' : 'lock',
      why: 'Sends every closed trade on every account to your journal: calendar, Desk, Insights and share cards. It never places trades.', cta, steps: p.steps, open: hasJournal })];
  };
  const branch = (p) => (p.key === 'mt5' ? mt5Nodes() : otherNodes(p));
  const counts = Object.fromEntries(PLATFORMS.map((p) => [p.key, branch(p).length]));

  return `<link rel="stylesheet" href="/myeas.css">
  <div class="mx-amb" aria-hidden="true"><i></i><i></i><i></i></div>
  <section class="mx-hero">
    <div>
      <div class="mx-chips"><span class="mx-chip mx-g"><b>${eas.length}</b> of ${cards.length} tools unlocked</span><span class="mx-chip mx-g"><b>${accounts.length}</b> of ${u.max_accounts} accounts</span><span class="mx-chip mx-g mx-plats">${PLATFORMS.map((p) => platLogo(p, 'pf-logo xs')).join('')}MT5 · NinjaTrader 8 · Quantower</span></div>
      <h1>${allDone ? `Welcome back${hi}. <em>${owned.has('KATANA') ? 'KATANA' : 'Your tools'}</em> ${owned.has('KATANA') ? 'is' : 'are'} on guard.` : `Welcome${hi}. Let's get you <em>protected</em>.`}</h1>
      <p class="mx-lede">${allDone ? 'Your downloads, journal key, accounts and chart themes, for every platform you trade on.' : `${need.length} short steps and your tools are running on your trading account. It takes about five minutes.`}</p>
    </div>
    ${allDone ? '' : `<div class="mx-ring" role="img" aria-label="${doneN} of ${need.length} steps done">
      <svg viewBox="0 0 132 132"><defs><linearGradient id="mxg"><stop offset="0" stop-color="#ff5a1f"/><stop offset="1" stop-color="#ffb07a"/></linearGradient></defs>
        <circle cx="66" cy="66" r="${R}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="6"/>
        <circle cx="66" cy="66" r="${R}" fill="none" stroke="url(#mxg)" stroke-width="6" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${(C * (1 - doneN / need.length)).toFixed(1)}"/></svg>
      <div><b>${doneN}/${need.length}</b><span>steps done</span></div></div>`}
  </section>
  ${notices}
  ${allDone ? `<section class="mx-done mx-g"><span class="mx-live"></span><span><b>All set.</b> <span class="muted">${last ? `EA seen ${ago(last.last_check_at)[1]} on <span class="priv-real">${esc(last.account_number)}</span><span class="priv-mask">your account</span>` : ''}${hasJournal && trades ? ` · Journal has ${trades} trade${trades === 1 ? '' : 's'}` : ''}</span></span><button type="button" class="mx-ghost" data-open-setup>Setup steps</button></section>` : ''}
  <section class="mx-setup mx-g" data-setup${allDone ? ' hidden' : ''} aria-label="Setup steps">
    <div class="mx-steps" role="tablist">${steps.map((s, i) => `<button type="button" role="tab" class="mx-st${s.done ? ' done' : ''}${s.opt ? ' opt' : ''}" data-step="${s.key}"${s.manual ? ' data-manual' : ''}>
      <i>${s.done ? '✓' : s.opt ? '+' : i + 1}</i><div><span class="l">${esc(s.label)}</span><span class="s">${esc(s.short)}</span><small>${s.sub}</small></div></button>`).join('')}</div>
    ${steps.map((s, i) => `<div class="mx-focus" data-panel="${s.key}" hidden><span class="mx-k">${s.opt ? 'Optional' : `Step ${i + 1} of ${need.length}`}${s.done ? ' · Done' : ''}</span>${s.body}</div>`).join('')}
  </section>

  ${hasJournal ? `<section class="mx-g mx-key" id="key">
    <div class="mx-key-t"><span class="ea-ico">${icon('journal')}</span><div><h2>Your journal key</h2>
      <p>One key for the Trade Journal on MT5, NinjaTrader 8 and Quantower. Paste it into the <b>Journal key</b> input. Keep it private.</p></div>
      <button type="button" class="mx-ghost priv-toggle" aria-pressed="false" title="Hides account numbers and the journal key, so you can screenshot this page">Hide private info</button></div>
    <div class="mx-key-row">
      <span class="keybox priv-hide"><code class="block" data-key="${esc(jkey)}">••••••••••••••••••••••••••••••••</code>
        <button type="button" class="mx-pill sm key-show">Show</button><button type="button" class="mx-pill sm key-copy">Copy</button></span>
      <span class="priv-mask muted small">Key hidden while private info is hidden.</span>
      <form method="post" action="/journal/key" class="priv-hide" onsubmit="return confirm('Make a new key? The old key stops working and you must paste the new one into the Trade Journal on every platform.')">
        <button class="mx-ghost">Make a new key</button></form>
    </div>
  </section>` : ''}

  <section class="mx-pf" id="platforms" data-pf="${pick}" aria-label="Your platforms">
    <div class="mx-sec"><h2>Your platforms</h2><span>Pick the one you trade on to see its tools</span></div>
    <div class="pf-main" role="tablist">${PLATFORMS.map((p) => `<button type="button" role="tab" class="pf-tab mx-g${p.key === pick ? ' on' : ''}" data-pf-tab="${p.key}" aria-selected="${p.key === pick}" aria-controls="pf-${p.key}">
      ${platLogo(p, 'pf-logo lg')}<span class="pf-tx"><b>${esc(p.name)}</b><small>${counts[p.key]} tool${counts[p.key] === 1 ? '' : 's'}</small></span><span class="pf-chk" aria-hidden="true"></span></button>`).join('')}</div>
    ${PLATFORMS.map((p) => `<div class="pf-panel" id="pf-${p.key}" role="tabpanel" data-pf-panel="${p.key}"${p.key === pick ? '' : ' hidden'}>
      <div class="pf-trunk"><span>${platLogo(p, 'pf-logo xs')}${esc(p.name)} tools</span></div>
      <div class="pf-branch">${branch(p).join('')}</div>
      ${p.key === 'mt5' ? `<p class="muted small mx-tipline">Every MT5 tool needs <code>${esc(site)}</code> in <b>Tools → Options → Expert Advisors → Allow WebRequest</b>. Older journal trades missing? In the Trade Journal inputs set <b>On start, also send trades closed in the last N days</b> to <b>365</b>.</p>` : ''}
    </div>`).join('')}
  </section>

  <div class="mx-lower">
  <section class="card mx-g mx-box" id="accounts">
    <div class="row between"><h2>Your accounts</h2><span class="muted small">${accounts.length} of ${u.max_accounts}</span></div>
    ${accounts.length ? `<div class="acc-list">${accounts.map((a) => { const [st, txt] = seen(a); const isName = !/^\d+$/.test(a.account_number); return `<div class="acc-row">
      <span class="acc-n"><i class="acc-dot ${st}" aria-hidden="true"></i><strong><span class="priv-real">${esc(a.account_number)}</span><span class="priv-mask">${isName ? 'Account' : `Account ••${esc(String(a.account_number).slice(-2))}`}</span></strong><span class="acc-pf">${isName ? 'NT8 / Quantower' : 'MT5'}</span>${a.label ? `<span class="muted priv-real"> · ${esc(a.label)}</span>` : ''}</span>
      <span class="muted small">${isName ? (a.last_check_at ? txt.replace('EA', 'Journal') : 'Journal not seen yet') : txt}</span>
      <form method="post" action="/accounts/${a.id}/delete" onsubmit="return confirm('Remove account ${esc(a.account_number)}? The tools will stop on it.')"><button class="small danger">Remove</button></form></div>`; }).join('')}</div>` : '<p class="muted small">No accounts yet. The tools only run on accounts listed here.</p>'}
    ${full ? '<p class="muted small">You have reached the maximum number of accounts. Remove one to add another.</p>' : `
    <form method="post" action="/accounts" class="mx-inp acc-add">
      <input name="account_number" placeholder="MT5 number or NinjaTrader / Quantower name" pattern="[A-Za-z0-9][A-Za-z0-9._\\-]{0,39}" required aria-label="Account number or name">
      <input name="label" placeholder="Note (optional)" maxlength="60" aria-label="Note">
      <button class="mx-pill sm">Add account</button>
    </form>`}
    <div class="acc-how">
      <p>${platLogo(PLATFORMS[0], 'pf-logo xs')}<span><b>MT5:</b> the number under File → Login to Trade Account.</span></p>
      <p>${platLogo(PLATFORMS[1], 'pf-logo xs')}${platLogo(PLATFORMS[2], 'pf-logo xs')}<span><b>NinjaTrader / Quantower:</b> the account name exactly as the 5ABI Journal panel shows it (e.g. Sim101).</span></p>
    </div>
  </section>

  <div class="mx-help mx-help-col">
    <a class="mx-g" href="/faq"><b>Help and FAQ</b><span>Install, accounts, billing</span></a>
    <a class="mx-g" href="/help/ea-blocked"><b>EA blocked by my prop firm</b><span>Ready-to-send email for their support</span></a>
    <a class="mx-g" href="/pricing"><b>Plans</b><span>Unlock more tools</span></a>
  </div>
  </div>
  ${refCard ? `<div class="mx-lower">${refCard}</div>` : ''}
  <script src="/myeas.js"></script>`;
}

module.exports = { html, TOOLS, PLATFORMS };
