// Insights Overview, the guided version: where you stand -> what your habits cost -> fix one and watch it change.
// Also the account type picker (Challenge / Funded / Live) that the whole Insights page reads through,
// so a challenge is never mixed into the trader you are on a live account.
// Server builds the HTML and a small JSON blob; public/insights-guide.js animates it and runs the "Fix this" switches.
const { esc } = require('./views');
const hub = require('./copier-hub');
const { numbers, score, REVENGE_MIN } = require('./insights');

const TYPES = { ev: 'Challenge', fu: 'Funded', li: 'Live' };
const TYPE_KEYS = Object.keys(TYPES);

// ---------- account types ----------
// the copier's phase when the member set one (shared with /copier), else a guess from the name and the prop rules
function typesOf(db, uid, accts, MANUAL) {
  const rows = Object.fromEntries(db.prepare('SELECT account_number, label, prop_daily, prop_max, prop_target, prop_start, prop_firm FROM accounts WHERE user_id = ?')
    .all(uid).map((a) => [a.account_number, a]));
  let set = {};
  try { set = Object.fromEntries(db.prepare('SELECT account_number, phase FROM copier_accounts WHERE user_id = ?').all(uid).map((r) => [r.account_number, r.phase])); } catch (e) { /* no copier table yet */ }
  const out = {};
  accts.forEach((a) => {
    const num = a.account_number;
    if (TYPES[set[num]]) { out[num] = set[num]; return; }
    if (num === MANUAL) { out[num] = 'li'; return; }
    const base = { ...(rows[num] || {}), account_number: num, broker: a.broker || '' };
    let t = hub.guessPhase(base, hub.guessFirm(base));
    if (t === 'ev' && (a.status === 'payout')) t = 'fu';   // a payout means it was funded
    out[num] = TYPES[t] ? t : 'li';
  });
  return out;
}

function saveType(db, uid, num, type) {
  if (!TYPES[type]) return false;
  hub.setup(db);
  db.prepare(`INSERT INTO copier_accounts (user_id, account_number, phase) VALUES (?, ?, ?)
    ON CONFLICT(user_id, account_number) DO UPDATE SET phase = excluded.phase, updated_at = datetime('now')`).run(uid, num, type);
  return true;
}

// the picker above the tabs: Challenge / Funded / Live / All, with an editor for each account's type
function lensHtml({ accts, types, type, href, back, label }) {
  const counts = {};
  accts.forEach((a) => { const t = types[a.account_number]; counts[t] = (counts[t] || 0) + 1; });
  const have = TYPE_KEYS.filter((k) => counts[k]);
  const btn = (k, l, n) => `<a class="ig-lb${type === k ? ' on' : ''}" href="${href(k)}"${type === k ? ' aria-current="true"' : ''}>${l}${n ? ` <small>${n}</small>` : ''}</a>`;
  const hint = type === 'all'
    ? (have.length > 1 ? 'Everything together is good for counting, not for reading who you are. Pick one type.' : 'Tell us which accounts are challenges, funded or live.')
    : { ev: 'Challenges, read on their own. Most people take more risk when it is "only a challenge".', fu: 'Funded accounts. Passed, so the money is real now.', li: 'Live accounts. The trader you are when it really counts.' }[type];
  return `<section class="ig-lens">
    <div class="ig-lens-top"><div><span class="ig-k">Whose trading are you looking at?</span><h2>Pick the accounts that show the real you</h2></div>
      <nav class="ig-seg" aria-label="Account type">${TYPE_KEYS.map((k) => btn(k, TYPES[k], counts[k] || 0)).join('')}${btn('all', 'All', accts.length)}</nav></div>
    <p class="ig-hint">${esc(hint)}</p>
    <details class="ig-edit"><summary>Set each account's type ›</summary>
      <form method="post" action="/journal/insights/types" class="ig-types"><input type="hidden" name="back" value="${esc(back)}">
        ${accts.map((a) => `<label class="ig-trow"><span>${label(a)}</span><select name="t_${esc(a.account_number)}" aria-label="Type">${TYPE_KEYS.map((k) => `<option value="${k}"${types[a.account_number] === k ? ' selected' : ''}>${TYPES[k]}</option>`).join('')}</select></label>`).join('')}
        <p class="ig-note">We guess the type from the account name and its prop rules. Fix the wrong ones. The Copier uses the same types. Fees and payouts come from <a href="/journal/accounts">Prop accounts</a>.</p>
        <button class="small">Save types</button></form></details>
  </section>`;
}

// ---------- the guided overview ----------
const sumNet = (l) => l.reduce((s, t) => s + t.net, 0);
// trades after applying one or more leaks' what-if: 0 = trade not taken, else the resized net
function applyAdj(trades, adjs) {
  const m = new Map();
  adjs.forEach((adj) => (adj || []).forEach(([id, v]) => { const cur = m.get(id); m.set(id, cur === 0 || v === 0 ? 0 : v); }));
  return trades.map((t) => (m.has(t.id) ? { ...t, net: m.get(t.id), r: m.get(t.id) === 0 ? null : t.r } : t)).filter((t) => !(m.get(t.id) === 0));
}

// Planner deep links (agreed with the Planner): /journal/day?s=asia|london|ny|late&habit=...
const HABIT = { revenge: 'revenge', overtrade: 'overtrade', risk: 'size_up', tilt: 'revenge' };
const SESS_KEY = { Asia: 'asia', London: 'london', 'New York': 'ny', Late: 'late' };
const plannerHref = (i) => (HABIT[i.kind] ? `/journal/day?habit=${HABIT[i.kind]}` : i.kind === 'time' && SESS_KEY[i.session] ? `/journal/day?s=${SESS_KEY[i.session]}` : '');

// what each leak means in one line, and why fixing it pays
const WHAT = {
  revenge: ['You jump back in right after a loss.', 'A loss makes you want it back fast. Those trades are rushed, so they lose more often. Waiting lets your normal plan take over again.'],
  overtrade: ['Your later trades of the day lose.', 'Your first trades are your best ideas. After that you trade to be busy. A daily cap keeps only the good ones.'],
  tilt: ['After two losses in a row, you keep losing.', 'Two red trades change how you see the chart. Stopping for the day protects the account and your head.'],
  risk: ['Your bigger positions are your losing ones.', 'A bigger lot after a loss turns one bad trade into a bad day. Same risk every trade means no single trade can hurt you.'],
  time: ['One session keeps losing.', 'Some hours do not suit your style. Skipping them is the easiest money you will ever keep.'],
  weekday: ['One day of the week keeps losing.', 'Every trader has a bad day of the week. Taking it off costs nothing.'],
  leak: ['One setup or market keeps losing.', 'Not every idea is an edge. Drop the one that keeps losing until you know why.'],
  mistakes: ['Your own mistake notes add up.', 'You already wrote down what went wrong. This is what it cost.'],
};

function mini(i, byNum) {
  if (i.kind === 'revenge' || i.kind === 'tilt') return `<svg class="ig-mini" viewBox="0 0 260 56" aria-hidden="true"><line x1="10" y1="30" x2="250" y2="30" class="g"/>
    <circle cx="40" cy="30" r="7" class="neg"/><text x="40" y="52" text-anchor="middle">loss</text>
    <path d="M48 22 Q 70 4 92 22" class="arc"/><text x="70" y="10" text-anchor="middle" class="a">${i.kind === 'tilt' ? 'again' : `&lt; ${REVENGE_MIN} min`}</text>
    <circle cx="100" cy="30" r="7" class="neg"/><text x="100" y="52" text-anchor="middle">rushed</text>
    <rect x="130" y="18" width="84" height="24" rx="12" class="pill"/><text x="172" y="34" text-anchor="middle" class="p">${i.kind === 'tilt' ? 'stop for today' : 'wait 30 min'}</text>
    <circle cx="234" cy="30" r="7" class="pos"/></svg>`;
  if (i.kind === 'risk') return `<svg class="ig-mini" viewBox="0 0 260 56" aria-hidden="true"><text x="0" y="9">lot size, red = right after a loss</text>${[0.5, 0.5, 0.5, 0.9, 1.4, 0.5, 0.5, 0.8, 1.3, 0.5].map((v, k) => `<rect x="${12 + k * 24}" y="${54 - v * 26}" width="14" height="${v * 26}" rx="3" class="${v > 0.6 ? 'negf' : 'wf'}" style="--i:${k}"/>`).join('')}</svg>`;
  if (i.kind === 'overtrade' && byNum) {
    const mx = Math.max(1, ...byNum.map((b) => Math.abs(b.net)));
    return `<svg class="ig-mini" viewBox="0 0 260 56" aria-hidden="true"><line x1="10" y1="28" x2="250" y2="28" class="g"/>${byNum.map((b, k) => { const h = Math.max(2, (Math.abs(b.net) / mx) * 22); return `<rect x="${20 + k * 60}" y="${b.net >= 0 ? 28 - h : 28}" width="36" height="${h}" rx="3" class="${b.net >= 0 ? 'wf' : 'negf'}"/><text x="${38 + k * 60}" y="54" text-anchor="middle">${b.label}</text>`; }).join('')}</svg>`;
  }
  return '';
}

// 24 bars of net by New York hour + the worst 2-hour window
function hoursOf(timeRows) {
  const h = Array.from({ length: 24 }, (_, k) => ({ net: 0, n: 0, w: 0, k }));
  timeRows.forEach((r) => r.cells.forEach((c, k) => { h[k].net += c.net; h[k].n += c.n; }));
  let worst = null;
  for (let k = 0; k < 24; k++) {
    const a = h[k], b = h[(k + 1) % 24], net = a.net + b.net, n = a.n + b.n;
    if (n >= 3 && net < 0 && (!worst || net < worst.net)) worst = { from: k, net, n };
  }
  return { hours: h.map((x) => [Math.round(x.net * 100) / 100, x.n]), worst };
}
const nySess = (h) => (h >= 19 || h < 3 ? 'asia' : h < 8 ? 'london' : h < 17 ? 'ny' : 'late');
const SESS_NAME = { asia: 'Asia', london: 'London', ny: 'New York', late: 'late' };

// the same trader under different pressure: stats per account type
function pressure(byType) {
  const keys = TYPE_KEYS.filter((k) => byType[k] && byType[k].length >= 10);
  if (keys.length < 2) return null;
  const st = (l) => {
    const days = new Set(l.map((t) => `${t.account_number}|${t.close_time.slice(0, 10)}`)).size || 1;
    const risk = l.filter((t) => Number(t.risk_pct) > 0);
    const byA = {};
    l.forEach((t) => (byA[t.account_number] ||= []).push(t));
    let rev = 0;
    Object.values(byA).forEach((a) => {
      const s = [...a].sort((x, y) => x.c - y.c);
      s.forEach((t) => { const o = Number.isFinite(t.o) ? t.o : t.c; if (s.some((p) => p !== t && p.net < 0 && p.c <= o && o - p.c <= REVENGE_MIN * 60000)) rev++; });
    });
    const rr = l.filter((t) => t.r !== null);
    return { risk: risk.length >= l.length * 0.5 ? risk.reduce((s, t) => s + Number(t.risk_pct), 0) / risk.length : null,
      perDay: l.length / days, rev: (rev / l.length) * 100, win: (l.filter((t) => t.net > 0).length / l.length) * 100,
      avgR: rr.length >= l.length * 0.5 ? rr.reduce((s, t) => s + t.r, 0) / rr.length : null };
  };
  const S = Object.fromEntries(keys.map((k) => [k, st(byType[k])]));
  const rows = [
    ['Risk per trade', 'risk', (v) => v.toFixed(2) + '%', true],
    ['Trades a day', 'perDay', (v) => v.toFixed(1), true],
    ['Revenge trades', 'rev', (v) => Math.round(v) + '%', true],
    ['Win rate', 'win', (v) => Math.round(v) + '%', false],
    ['Average result', 'avgR', (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2) + 'R', false],
  ].filter((r) => keys.every((k) => S[k][r[1]] !== null));
  // the one line: where the worst type differs most from the best one
  let verdict = '';
  const worse = [];
  rows.filter((r) => r[3]).forEach(([name, key]) => {
    const vals = keys.map((k) => [k, S[k][key]]).sort((a, b) => b[1] - a[1]);
    const [hiK, hi] = vals[0], [loK, lo] = vals[vals.length - 1];
    if (lo > 0 && hi / lo >= 1.3) worse.push({ name, hiK, loK, x: hi / lo });
  });
  worse.sort((a, b) => b.x - a.x);
  if (worse.length) {
    const w = worse[0], same = worse.filter((x) => x.hiK === w.hiK && x.loK === w.loK).slice(0, 2);
    verdict = `On <b>${TYPES[w.hiK].toLowerCase()}</b> accounts your ${same.map((x) => `<b>${x.name.toLowerCase()}</b> is ${x.x.toFixed(1)}x`).join(' and ')} what it is on ${TYPES[w.loK].toLowerCase()}. That habit is what costs accounts, not your strategy. Trade every account like a live one.`;
  } else verdict = 'You trade every account type the same way. That is rare. Keep it.';
  return { keys, S, rows, verdict };
}

function guideHtml(a, o) {
  const { money } = o;
  if (a.locked) return `<section class="card"><p class="muted">Insights unlock after ${a.need} closed trades. ${a.have} so far.</p></section>${o.goal || ''}${o.extra || ''}`;
  const N = a.numbers, S = a.score;
  const bad = a.items.filter((i) => i.tone === 'bad' && i.saved > 0).sort((x, y) => y.saved - x.saved);
  const top = bad.slice(0, 3), rest = bad.slice(3);
  const good = a.items.filter((i) => i.tone === 'good').slice(0, 3);
  const trades = o.trades;
  // money all top habits took back (overlaps counted once) and the score with each one fixed
  const fixable = top.filter((i) => i.adj && i.adj.length);
  const allFixed = fixable.length ? applyAdj(trades, fixable.map((i) => i.adj)) : trades;
  const lost = fixable.length ? sumNet(allFixed) - N.net : top.reduce((s, i) => s + i.saved, 0);
  const scoreUp = Object.fromEntries(fixable.map((i) => {
    const t = applyAdj(trades, [i.adj]);
    return [i.code + i.kind, t.length ? Math.max(0, score(numbers(t)).total - S.total) : 0];
  }));
  const data = {
    base: S.total, net: N.net, cur: o.cur,
    t: trades.map((t) => [t.id || 0, Math.round(t.net * 100) / 100]),
    leaks: top.map((i) => ({ k: i.code + i.kind, saved: Math.round(i.saved * 100) / 100, adj: i.adj || null, up: scoreUp[i.code + i.kind] || 0 })),
    hours: o.hours ? o.hours.hours : null,
    stake: o.stake || null,
  };
  const pct = (v) => Math.round(v);
  const parts = S.parts.map((p) => `<button type="button" class="ig-part${p === S.weakest ? ' weak' : ''}" data-tip="${esc(p.name + ': ' + p.tip)}"><span>${esc(p.name)}</span><i><b style="--w:${p.v}%"></b></i></button>`).join('');
  const sentence = lost > 0
    ? `You made <em class="${N.net >= 0 ? 'pos' : 'neg'}">${money(N.net)}</em>. ${top.length === 1 ? 'One habit' : `${['', 'One', 'Two', 'Three'][top.length]} habits`} took <u>${money(lost).replace(/^[+−-]/, '')}</u> back.`
    : `You made <em class="${N.net >= 0 ? 'pos' : 'neg'}">${money(N.net)}</em>. No habit is costing you money right now.`;

  const steps = `<div class="ig-steps">
    <a class="ig-step on" href="#ig-stand"><i>1</i><span><b>See where you stand</b>Your score in one line</span></a>
    <a class="ig-step" href="#ig-cost"><i>2</i><span><b>Find what costs you</b>Money your habits took</span></a>
    <a class="ig-step" href="#ig-fix"><i>3</i><span><b>Fix one, watch it grow</b>Flip a switch, see the result</span></a></div>`;

  const hero = `<section class="card ig-hero" id="ig-stand">
    <div class="ig-ring"><svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="86" class="trk"/><circle cx="100" cy="100" r="86" class="fix" data-ig-fixring/><circle cx="100" cy="100" r="86" class="arc" data-ig-ring style="--v:${S.total}"/></svg>
      <div class="ig-rn"><small>Edge score</small><b data-ig-score>${S.total}</b><small>${esc(S.label)}</small><span class="ig-up" data-ig-up></span></div></div>
    <div class="ig-say"><span class="ig-k">${esc(o.periodLabel)} in one line</span><p class="ig-line">${sentence}</p>
      <div class="ig-parts">${parts}</div>
      <p class="ig-sub">Weakest part: <b>${esc(S.weakest.name.toLowerCase())}</b>. Tap a bar to see what it means.</p><p class="ig-tip" data-ig-tip hidden></p></div>
  </section>`;

  const segs = top.map((i) => `<a class="ig-seg-b" href="#leak-${esc(i.code + i.kind)}" data-ig-seg="${esc(i.code + i.kind)}" style="flex-grow:${Math.max(1, i.saved)}">${money(i.saved).replace(/^[+−-]/, '')}</a>`).join('');
  const costCard = top.length ? `<section class="card ig-money" id="ig-cost">
    <div class="ig-h"><h2>What your habits cost you</h2><span class="muted small">Tap a red block to jump to it</span></div>
    <div class="ig-ml"><span><span class="ig-k" data-ig-nowk>You made</span><b class="ig-big ${N.net >= 0 ? 'pos' : 'neg'}" data-ig-now>${money(N.net)}</b></span>
      <span class="r"><span class="ig-k">You could have made</span><b class="ig-big">${money(N.net + lost)}</b></span></div>
    <div class="ig-mbar"><span class="ig-kept" style="flex-grow:${Math.max(1, N.net)}">${N.net > 0 ? 'You kept' : ''}</span>${segs}</div>
    <p class="muted small">Green is what you kept. Each striped block is money one habit took back. Fix a habit below and its block turns green.</p>
  </section>` : '';

  // what that money really is, in this trader's own terms
  let stakeCard = '';
  if (top.length && lost > 0) {
    const st = o.stake;
    const unitLine = st && st.unit > 0 ? (st.kind === 'li'
      ? `<b class="ig-big neg">${pct((lost / st.unit) * 100)}%</b><span class="muted">of your live start balance (${money(st.unit).replace(/^\+/, '')})</span>`
      : `<b class="ig-big neg">${(lost / st.unit).toFixed(1)} ${st.kind === 'ev' ? 'challenges' : 'payouts'}</b><span class="muted">at your usual ${st.kind === 'ev' ? 'challenge fee' : 'payout'} of ${money(st.unit).replace(/^\+/, '')}</span>`)
      : '';
    const tickets = st && st.unit > 0 && st.kind !== 'li' ? `<div class="ig-tix" aria-hidden="true">${Array.from({ length: Math.min(12, Math.ceil(lost / st.unit)) }, (_, k) => `<i style="--f:${Math.round(Math.min(1, lost / st.unit - k) * 100)}%;--d:${k * 0.1}s"></i>`).join('')}</div>` : '';
    const missing = !st ? '' : st.unit > 0 ? '' : st.kind === 'ev' ? '<p class="muted small">Add your challenge fees on <a href="/journal/accounts">Prop accounts</a> to see this in challenges.</p>'
      : st.kind === 'fu' ? '<p class="muted small">Add your payouts on <a href="/journal/accounts">Prop accounts</a> to see this in payouts.</p>' : '';
    stakeCard = `<section class="card ig-stake">
      <div class="ig-h"><h2>What that money really is</h2></div>
      <div class="ig-st2"><div><span class="ig-k">Your habits took</span><b class="ig-big neg">${money(lost).replace(/^[+−-]/, '')}</b>${unitLine ? `<div class="ig-unit">${unitLine}</div>` : ''}${tickets}${missing}</div>
        <div class="ig-pay"><label for="ig-pay">Your pay for one hour of work</label><div><input id="ig-pay" inputmode="decimal" placeholder="e.g. 20" autocomplete="off"><span class="muted small">Only you see this. It stays on this device.</span></div>
          <span class="ig-k">In hours of your work</span><b class="ig-hrs" data-ig-hrs data-lost="${Math.round(lost)}">Type your pay to see it</b>
          <p class="muted small">A challenge fee is a week of rent for some people and pocket money for others. This shows the cost in your own terms.</p></div></div>
    </section>`;
  }

  const P = o.pressure;
  const press = P ? `<section class="card ig-press">
    <div class="ig-h"><h2>Same you, different pressure</h2><span class="muted small">${esc(o.periodLabel)} · every account type</span></div>
    <div class="ig-vs">${P.rows.map(([name, key, f]) => {
      const mx = Math.max(...P.keys.map((k) => Math.abs(P.S[k][key]))) || 1;
      return `<div class="ig-vr"><b>${name}</b><div>${P.keys.map((k) => `<div class="ig-vb"><span>${TYPES[k]}</span><span class="t"><i class="t-${k}" style="--w:${Math.round((Math.abs(P.S[k][key]) / mx) * 100)}%"></i></span><em>${f(P.S[k][key])}</em></div>`).join('')}</div></div>`;
    }).join('')}</div>
    <p class="ig-verdict">${P.verdict}</p></section>` : '';

  const card = (i) => {
    const k = i.code + i.kind, w = WHAT[i.kind] || [i.title || i.tag, ''];
    const href = plannerHref(i);
    return `<article class="ig-leak" id="leak-${esc(k)}" data-ig-leak="${esc(k)}">
      <div class="ig-lt"><span class="ig-tag">${esc(i.tag)}</span><button type="button" class="ig-why" aria-label="Why this matters" data-ig-why>?</button></div>
      <div><span class="ig-k" data-ig-ck>Cost you</span><b class="ig-cost" data-ig-cost="${Math.round(i.saved)}">${money(-i.saved)}</b></div>
      ${mini(i, a.byNum)}
      <p class="ig-what">${esc(w[0])}</p>
      <p class="ig-tip" hidden>${i.html}${w[1] ? ' ' + esc(w[1]) : ''}</p>
      <div class="ig-fixl"><b>Fix:</b> ${i.fix}</div>
      ${href ? `<a class="ig-plink" href="${href}">See these trades in the Planner ›</a>` : ''}
      ${i.adj && i.adj.length ? `<label class="ig-tog"><input type="checkbox" data-ig-fix="${esc(k)}"><span class="sw"></span><span data-ig-tl>Fix this: see what you get</span></label>` : ''}
    </article>`;
  };
  const fixCard = top.length ? `<section class="card ig-fix" id="ig-fix">
    <div class="ig-h"><h2>Fix one. Watch what changes.</h2><span class="muted small">Biggest cost first. Pick one for this week.</span></div>
    <div class="ig-leaks">${top.map(card).join('')}</div>
    ${rest.length ? `<details class="ig-more"><summary>${rest.length} more ${rest.length === 1 ? 'habit' : 'habits'} that cost you</summary><div class="ins-grid">${rest.map(o.itemCard).join('')}</div></details>` : ''}
  </section>` : `<section class="card"><h2>No habit is costing you money</h2><p class="muted">Nothing to fix in this period. Keep your size and your rules the same.</p></section>`;

  const eq = `<section class="card ig-eqc"><div class="ig-h"><h2>Your equity, with and without the habits</h2><span class="ig-leg"><span><i class="r"></i>Real</span><span><i class="f"></i>With your fixes</span></span></div>
    <div class="ig-eq"><svg data-ig-eq viewBox="0 0 800 200" preserveAspectRatio="none" role="img" aria-label="Equity curve"></svg>
      <div class="ig-stats"><div><span class="ig-k">Profit factor</span><b>${N.pf === null ? '-' : N.pf === Infinity ? '∞' : N.pf.toFixed(2)}</b><small>Aim for 1.8 or more</small></div>
        <div><span class="ig-k">Win rate</span><b>${Math.round(N.winRate * 100)}%</b><small>${N.breakEvenWin === null ? '' : `You need ${Math.round(N.breakEvenWin * 100)}% to break even`}</small></div>
        <div><span class="ig-k">Worst drop</span><b class="neg">${N.maxDDPct !== null ? `−${N.maxDDPct.toFixed(1)}%` : money(-N.maxDD)}</b><small>Biggest fall from a high</small></div></div></div></section>`;

  let clock = '';
  if (o.hours && o.hours.hours.some((h) => h[1])) {
    const W = o.hours.worst;
    const s = W ? nySess(W.from) : '';
    clock = `<section class="card ig-clock"><div class="ig-h"><h2>When you make and lose money</h2><span class="muted small">${esc(o.tzName)} · tap an hour</span></div>
      <div class="ig-hrsb" data-ig-hours></div><div class="ig-hl">${Array.from({ length: 24 }, (_, k) => `<span>${k}</span>`).join('')}</div>
      <p class="ig-hinfo muted small" data-ig-hinfo>Each bar is one hour of the day. Green made money, red lost it.</p>
      ${W ? `<div class="ig-costly"><span class="ig-k">This time is costing you</span><p><b>${String(W.from).padStart(2, '0')}:00 to ${String((W.from + 2) % 24).padStart(2, '0')}:00</b> <span class="muted">${W.n} trades, <span class="neg">${money(W.net)}</span>. Skipping it keeps about ${money(-W.net).replace(/^\+/, '')} in this period.</span></p>
        <a class="ig-plink" href="/journal/day?s=${s}">Open my ${SESS_NAME[s]} session plans in the Planner ›</a></div>` : ''}
    </section>`;
  }

  const keep = good.length ? `<section class="card ig-keep"><h2>Keep doing this</h2><div class="ig-kg">${good.map((i) => `<div><b>${esc(i.tag)}</b><p>${i.html}</p></div>`).join('')}</div></section>` : '';

  const deep = `<details class="card ig-deep"><summary><h2>Deep dive</h2><span class="muted small">Key numbers, What if, charts ›</span></summary>
    ${o.numsRow}${o.whatif}${o.charts}${o.extra || ''}
    <p class="small muted">Plain rules on your own trades, nothing is sent anywhere. Exit, stop and R insights need trades with a stop-loss. Mistake and emotion insights use the notes you write on each trade.</p></details>`;

  return `<div class="ig">${o.goal || ''}${steps}${hero}${costCard}${stakeCard}${press}${fixCard}${eq}${clock}${keep}${deep}</div>
    <script id="ig-data" type="application/json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script><script src="/insights-guide.js" defer></script>`;
}

module.exports = { TYPES, typesOf, saveType, lensHtml, guideHtml, hoursOf, pressure, applyAdj };
