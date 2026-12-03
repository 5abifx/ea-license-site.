// Trader DNA: the member's own trader identity (Trader Awareness Test), the style each account is traded in,
// and behaviour read from the member's OWN normal (their usual lot, gap between trades, trades a day).
// Pure functions only (no database): src/dna-routes.js reads the rows and renders src/dna-view.js.
//
// Accuracy rules (the owner's ask: members apply this to their daily routine):
//  - every behaviour flag needs two signals (e.g. speed AND size for a revenge trade), never one
//  - a scalper's fast same-size re-entries are normal and never flagged
//  - every flag carries the exact trades as proof; the member can mark a trade "This was planned" to drop it
//  - nothing is read until an account has MIN trades
const { SETS, ORDER } = require('./dna-questions');

const MIN = 20;
const STYLES = {
  scalp: { name: 'Scalper', id: 'The Striker', line: 'Fast and sharp. You see small chances others miss.', strength: 'Quick decisions under pressure.',
    blind: 'Too many trades when bored or after a loss.', fit: 'Short holds, small fixed targets, a hard limit on trades a day.', watch: 'Lot size jumping up after two losses.' },
  trend: { name: 'Trend follower', id: 'The Rider', line: 'Patient. You want a clear direction before you move.', strength: 'Holding winners while the move lasts.',
    blind: 'Getting in late, then cutting a good trade too early.', fit: "Trades with the day's move, 2R+ targets, one or two a session.", watch: 'Scalping on quiet days just to be busy.' },
  counter: { name: 'Counter-trend', id: 'The Contrarian', line: "You see the crowd's mistake before they do.", strength: 'Spotting stretched, tired moves.',
    blind: "Fighting a strong move because it 'must' turn.", fit: 'Entries at clear extremes, tight stops, quick exits.', watch: 'Adding to a loser that keeps going.' },
  swing: { name: 'Swing', id: 'The Strategist', line: 'Calm and big picture. Screen time is not your edge.', strength: 'Planning ahead and sticking to it.',
    blind: "Getting bored and taking small trades you don't believe in.", fit: 'Holds over days, wider stops, small size.', watch: 'Watching the 1-minute chart.' },
};
const ACCOUNT_STYLES = { scalp: 'Scalper', trend: 'Trend follower', counter: 'Counter-trend', swing: 'Swing', bot: 'Bot / EA', none: 'No fixed plan' };
// colour report: how each style answer pushes (+) or holds back (−) the 8 colours. Private scoring, never shown as a key.
const COLOURS = [['Yellow', '#e9c84a'], ['Blue', '#4a8fe9'], ['Orange', '#ff8a3d'], ['Turquoise', '#2fd3b0'], ['Green', '#4cc76a'], ['Beige', '#cdb79a'], ['Purple', '#9a6be9'], ['Red', '#e5484d']];
const W = { scalp: [0, -1, 2, 0, 0, -1, 0, 3], trend: [2, 2, 1, 1, 0, 1, 0, -1], counter: [1, 0, 0, 2, 1, 0, 2, 0], swing: [1, 1, -1, 1, 2, 2, 1, -2] };
const RETEST_DAYS = 90;

const ts = (s) => (s ? Date.parse(String(s).replace(' ', 'T') + (String(s).length <= 19 ? 'Z' : '')) : NaN);
const fin = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
const median = (l) => { const s = l.filter(Number.isFinite).sort((a, b) => a - b); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const mean = (l) => { const v = l.filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const sum = (l, f = (x) => x) => l.reduce((s, x) => s + (f(x) || 0), 0);
const day = (t) => String(t.open_time || t.close_time).slice(0, 10);

// ---------- the test ----------
// which set a member answers next: the one after their last test (A -> B -> C -> D -> A)
function nextSet(last) { return last ? ORDER[(ORDER.indexOf(last.set_code) + 1) % ORDER.length] : 'A'; }
function retestDue(last, now = Date.now()) {
  if (!last) return { due: true, days: 0 };
  const left = Math.ceil((ts(last.created_at) + RETEST_DAYS * 864e5 - now) / 864e5);
  return { due: left <= 0, days: Math.max(0, left) };
}
// answers: [style key | null] per question of the set. Returns everything we save.
function scoreTest(code, answers) {
  const set = SETS[code];
  if (!set) throw new Error('unknown set');
  const picks = set.map((q, i) => (q.a.some((a) => a[1] === answers[i]) ? answers[i] : null));
  const done = picks.filter(Boolean);
  if (done.length < Math.ceil(set.length * 0.75)) return { error: 'Please answer at least ' + Math.ceil(set.length * 0.75) + ' questions.' };
  const count = { scalp: 0, trend: 0, counter: 0, swing: 0 };
  done.forEach((s) => { count[s]++; });
  const ranked = Object.entries(count).sort((a, b) => b[1] - a[1]);
  const style = ranked[0][0];
  const share = Math.round((ranked[0][1] / done.length) * 100);
  // colour report: 0-100 push and hold-back per colour
  const pos = COLOURS.map(() => 0), neg = COLOURS.map(() => 0);
  done.forEach((s) => W[s].forEach((w, k) => { if (w > 0) pos[k] += w; else neg[k] -= w; }));
  const cap = Math.max(...pos, ...neg, 1) * 1.15;   // the strongest colour fills most of its bar
  const colours = COLOURS.map(([name], k) => ({ name, pos: Math.min(100, Math.round((pos[k] / cap) * 100)), neg: Math.min(100, Math.round((neg[k] / cap) * 100)) }));
  // honesty: twin questions should get the same style
  const twins = {};
  set.forEach((q, i) => { if (q.twin && picks[i]) (twins[q.twin] = twins[q.twin] || []).push(picks[i]); });
  const clashes = Object.values(twins).filter((l) => l.length > 1 && new Set(l).size > 1).length;
  const confidence = clashes === 0 && share >= 35 ? 'high' : clashes <= 1 ? 'medium' : 'low';
  return { style, share, count, colours, confidence, clashes, answers: picks };
}

// ---------- reading trades ----------
// price direction in the last ~20 candles before entry: +1 up, -1 down, 0 flat or unknown
function dirBefore(t) {
  let c; try { c = typeof t.candles === 'string' ? JSON.parse(t.candles || '[]') : (t.candles || []); } catch (e) { return 0; }
  if (!Array.isArray(c) || c.length < 6) return 0;
  const open = ts(t.open_time) / 1000;
  const before = c.filter((k) => Array.isArray(k) && (k[0] > 1e12 ? k[0] / 1000 : k[0]) < open).slice(-20);
  if (before.length < 6) return 0;
  const hi = Math.max(...before.map((k) => k[2])), lo = Math.min(...before.map((k) => k[3]));
  const move = before[before.length - 1][4] - before[0][1];
  if (!(hi > lo) || Math.abs(move) < 0.25 * (hi - lo)) return 0;
  return move > 0 ? 1 : -1;
}
function tradeStyle(t, bot) {
  if (bot) return 'bot';
  const tag = String(t.setup || '').toLowerCase();
  if (/scalp/.test(tag)) return 'scalp';
  if (/swing/.test(tag)) return 'swing';
  if (/counter|revers|fade/.test(tag)) return 'counter';
  if (/trend|continu|pullback|breakout/.test(tag)) return 'trend';
  const hold = (ts(t.close_time) - ts(t.open_time)) / 6e4;
  if (hold >= 16 * 60) return 'swing';
  if (!(hold >= 15)) return 'scalp';
  const d = dirBefore(t);
  if (d) return d === (t.side === 'SELL' ? -1 : 1) ? 'trend' : 'counter';
  const plan = fin(t.sl) && fin(t.tp) && fin(t.entry) && t.entry !== t.sl ? Math.abs(t.tp - t.entry) / Math.abs(t.entry - t.sl) : null;
  return plan !== null && plan < 1.5 ? 'counter' : 'trend';
}
// a robot: many entries in the same second with the same lot, or EA-numbered trades around the clock
function botLike(trades) {
  if (trades.length < MIN) return false;
  const byOpen = [...trades].sort((a, b) => ts(a.open_time) - ts(b.open_time));
  let burst = 0;
  for (let i = 1; i < byOpen.length; i++) if (ts(byOpen[i].open_time) - ts(byOpen[i - 1].open_time) <= 2000 && byOpen[i].lots === byOpen[i - 1].lots) burst++;
  const magic = trades.filter((t) => fin(t.magic) && Number(t.magic) !== 0).length / trades.length;
  const hours = new Set(trades.map((t) => Number(String(t.open_time).slice(11, 13)))).size;
  return burst / trades.length >= 0.2 || (magic >= 0.9 && hours >= 20);
}
const plannedRR = (t) => (fin(t.sl) && fin(t.tp) && fin(t.entry) && t.entry !== t.sl ? Math.abs(t.tp - t.entry) / Math.abs(t.entry - t.sl) : null);
const rOf = (t, unit) => (fin(t.r) ? Number(t.r) : unit ? t.net / unit : 0);

// prep: trades of ONE account (or all), sorted by open time, with style and the trader's own normal
function prep(rows) {
  const byAcct = {};
  rows.forEach((t) => { (byAcct[t.account_number] = byAcct[t.account_number] || []).push(t); });
  const bots = new Set(Object.entries(byAcct).filter(([, l]) => botLike(l)).map(([k]) => k));
  const losses = rows.filter((t) => t.net < 0).map((t) => -t.net);
  const unit = median(losses) || null;   // a typical loss, as 1R when a trade has no R
  const trades = rows.map((t) => ({ ...t, o: ts(t.open_time), c: ts(t.close_time), style: tradeStyle(t, bots.has(t.account_number)), R: rOf(t, unit) }))
    .filter((t) => Number.isFinite(t.o) && Number.isFinite(t.c)).sort((a, b) => a.o - b.o);
  const gaps = [];
  Object.values(byAcct).forEach((l) => {
    const s = l.map((t) => ({ o: ts(t.open_time), c: ts(t.close_time) })).sort((a, b) => a.o - b.o);
    for (let i = 1; i < s.length; i++) { const g = (s[i].o - s[i - 1].c) / 6e4; if (g >= 0 && g < 24 * 60) gaps.push(g); }
  });
  const perDay = {};
  trades.forEach((t) => { perDay[day(t)] = (perDay[day(t)] || 0) + 1; });
  const norm = {
    lots: median(trades.map((t) => Number(t.lots))),
    risk: median(trades.filter((t) => fin(t.risk_pct) && t.risk_pct > 0).map((t) => Number(t.risk_pct))),
    gap: median(gaps),
    perDay: median(Object.values(perDay)),
    unit,
  };
  return { trades, norm, bots };
}

// ---------- behaviour ----------
// size of a trade next to the trader's normal: risk % when both have it, else lots
const sizeX = (t, norm) => (fin(t.risk_pct) && t.risk_pct > 0 && norm.risk ? t.risk_pct / norm.risk : norm.lots ? t.lots / norm.lots : 1);

function behaviours(P, planned = new Set()) {
  const { trades, norm } = P;
  const human = trades.filter((t) => t.style !== 'bot');
  const ev = { revenge: [], chase: [], overconf: [], overtrade: [], early: [] };
  // per account, in time order
  const byAcct = {};
  human.forEach((t) => { (byAcct[t.account_number] = byAcct[t.account_number] || []).push(t); });
  Object.values(byAcct).forEach((l) => {
    const closed = [...l].sort((a, b) => a.c - b.c);
    l.forEach((t, i) => {
      if (planned.has(t.id)) return;
      const prev = closed.filter((p) => p.c <= t.o && p.id !== t.id).pop();
      if (!prev) return;
      const gap = (t.o - prev.c) / 6e4;
      const x = sizeX(t, norm), vsPrev = prev.lots ? t.lots / prev.lots : 1;
      // revenge: a loss, back in fast (signal 1) with a much bigger size (signal 2)
      if (prev.net < 0 && gap <= 15 && x >= 1.5 && vsPrev >= 1.3) {
        ev.revenge.push({ ids: [prev.id, t.id], t, gap, x, vsPrev, net: t.net, R: t.R });
        return;
      }
      // chasing: size grows trade after trade through 2+ losses in a row on the same day
      const p2 = closed.filter((p) => p.c <= prev.o && p.id !== prev.id).pop();
      if (p2 && prev.net < 0 && p2.net < 0 && day(p2) === day(t) && t.lots > prev.lots && prev.lots > p2.lots && t.lots >= p2.lots * 1.3) {
        ev.chase.push({ ids: [p2.id, prev.id, t.id], t, x: t.lots / p2.lots, net: t.net, R: t.R });
      }
    });
  });
  // days
  const days = {};
  human.forEach((t) => { (days[day(t)] = days[day(t)] || []).push(t); });
  const dk = Object.keys(days).sort();
  const winDays = dk.map((d) => sum(days[d], (t) => t.net)).filter((v) => v > 0);
  const bigWin = (median(winDays) || 0) * 2;
  dk.forEach((d, i) => {
    const L = days[d];
    // overtrading: twice your usual trades a day, and the extra ones lose
    const usual = Math.max(1, Math.round(norm.perDay || 1));
    if (L.length >= Math.max(usual * 2, usual + 3)) {
      const extra = L.slice(usual).filter((t) => !planned.has(t.id));
      const net = sum(extra, (t) => t.net);
      if (extra.length && net < 0) ev.overtrade.push({ ids: extra.slice(0, 6).map((t) => t.id), t: extra[0], n: L.length, usual, net, R: sum(extra, (t) => t.R) });
    }
    // overconfidence: a big win day, then the next day's size is 1.8x normal
    const net = sum(L, (t) => t.net);
    const next = days[dk[i + 1]];
    if (bigWin > 0 && net >= bigWin && next) {
      const big = next.filter((t) => sizeX(t, norm) >= 1.8 && !planned.has(t.id));
      if (big.length) ev.overconf.push({ ids: big.slice(0, 4).map((t) => t.id), t: big[0], x: Math.max(...big.map((t) => sizeX(t, norm))), net: sum(big, (t) => t.net), R: sum(big, (t) => t.R) });
    }
  });
  // closed early: a winner closed under 1R after it had been 2R+ in profit
  human.forEach((t) => {
    if (planned.has(t.id) || !(t.net > 0) || !fin(t.mfe) || !fin(t.sl) || !fin(t.entry) || t.entry === t.sl) return;
    const risk = Math.abs(t.entry - t.sl);
    if (t.R < 1 && t.mfe >= 2 * risk) ev.early.push({ ids: [t.id], t, net: t.net, R: t.R, best: t.mfe / risk });
  });
  return ev;
}

const FLAGS = {
  revenge: { name: 'Revenge trades', fix: 'After a loss, wait 15 minutes and keep the same lot. Set the KATANA cooldown.',
    say: (e) => `back in ${Math.max(1, Math.round(e.gap))} min after a loss with ${e.x.toFixed(1)}× your normal size` },
  chase: { name: 'Chasing losses', fix: 'Never raise the lot after a loss. Lock the lot in KATANA after 2 losses in a row.',
    say: (e) => `size grew ${e.x.toFixed(1)}× over 3 losing trades in a row` },
  overconf: { name: 'Overconfidence', fix: 'After a big day, trade the next day at your normal size.',
    say: (e) => `${e.x.toFixed(1)}× your normal size the day after a big win` },
  overtrade: { name: 'Overtrading', fix: (e) => `Stop at ${e.usual} trades a day. Your extra trades lose.`,
    say: (e) => `${e.n} trades in a day, your normal is ${e.usual}` },
  early: { name: 'Closing winners early', fix: 'Move the stop to entry instead of closing. Let the trade reach your target.',
    say: (e) => `closed at ${e.R.toFixed(1)}R after it was ${e.best.toFixed(1)}R in profit` },
};

// counts this month vs the month before, for the "was 11 last month" line
function flagList(P, planned, latestMs) {
  const ev = behaviours(P, planned);
  const end = latestMs || Math.max(0, ...P.trades.map((t) => t.c));
  const inWin = (e, a, b) => e.t.o > end - b * 864e5 && e.t.o <= end - a * 864e5;
  return Object.entries(ev).map(([code, list]) => {
    const now = list.filter((e) => inWin(e, 0, 30)), before = list.filter((e) => inWin(e, 30, 60));
    const F = FLAGS[code];
    const last = list[list.length - 1];
    return {
      code, name: F.name, n: now.length, before: before.length, total: list.length,
      cost: sum(now, (e) => e.net), costR: sum(now, (e) => e.R),
      line: last ? F.say(last) : '', fix: last ? (typeof F.fix === 'function' ? F.fix(last) : F.fix) : '',
      proof: list.slice(-3).reverse().map((e) => ({ ids: e.ids, when: e.t.open_time, symbol: e.t.symbol, net: e.net })),
    };
  }).filter((f) => f.total > 0).sort((a, b) => a.cost - b.cost);
}

// before vs after the first loss of each day
function afterLoss(P) {
  const days = {};
  P.trades.filter((t) => t.style !== 'bot').forEach((t) => { (days[day(t)] = days[day(t)] || []).push(t); });
  const pre = [], post = [];
  Object.values(days).forEach((L) => {
    const first = [...L].sort((a, b) => a.c - b.c).find((t) => t.net < 0);
    L.forEach((t) => (first && t.o >= first.c && t.id !== first.id ? post : pre).push(t));
  });
  if (pre.length < 5 || post.length < 5) return null;
  const side = (L) => {
    const byO = [...L].sort((a, b) => a.o - b.o), g = [];
    for (let i = 1; i < byO.length; i++) if (day(byO[i]) === day(byO[i - 1])) g.push((byO[i].o - byO[i - 1].c) / 6e4);
    return {
      n: L.length,
      size: mean(L.map((t) => sizeX(t, P.norm))),
      risk: mean(L.filter((t) => fin(t.risk_pct) && t.risk_pct > 0).map((t) => Number(t.risk_pct))),
      gap: median(g.filter((x) => x >= 0)),
      stop: Math.round((L.filter((t) => fin(t.sl) && Number(t.sl) !== 0).length / L.length) * 100),
      tagged: Math.round((L.filter((t) => String(t.setup || '').trim()).length / L.length) * 100),
      R: sum(L, (t) => t.R), net: sum(L, (t) => t.net), win: Math.round((L.filter((t) => t.net > 0).length / L.length) * 100),
    };
  };
  const a = side(pre), b = side(post);
  const worse = (b.size || 1) >= (a.size || 1) * 1.3 || (b.gap !== null && a.gap !== null && b.gap < a.gap * 0.5) || (b.R < 0 && a.R > 0);
  return { before: a, after: b, changes: worse };
}

// the account's style mix, match with the identity / chosen style, R by style, day strip
function mirror(P, target) {
  const human = P.trades.filter((t) => t.style !== 'bot');
  const mix = {}, by = {};
  human.forEach((t) => { mix[t.style] = (mix[t.style] || 0) + 1; (by[t.style] = by[t.style] || []).push(t); });
  const n = human.length || 1;
  const order = Object.entries(mix).sort((a, b) => b[1] - a[1]);
  const top = order[0] ? order[0][0] : null;
  const topShare = order[0] ? order[0][1] / n : 0;
  const styles = Object.fromEntries(Object.entries(by).map(([k, l]) => [k, { n: l.length, share: Math.round((l.length / n) * 100), R: sum(l, (t) => t.R), net: sum(l, (t) => t.net), win: Math.round((l.filter((t) => t.net > 0).length / l.length) * 100) }]));
  const days = {};
  human.forEach((t) => { (days[day(t)] = days[day(t)] || []).push(t); });
  const strip = Object.keys(days).sort().slice(-22).map((d) => {
    const c = {}; days[d].forEach((t) => { c[t.style] = (c[t.style] || 0) + 1; });
    const other = Object.entries(c).filter(([k]) => k !== target).sort((a, b) => b[1] - a[1])[0];
    return { d, style: Object.entries(c).sort((a, b) => b[1] - a[1])[0][0], net: sum(days[d], (t) => t.net), R: Math.round(sum(days[d], (t) => t.R) * 10) / 10, n: days[d].length,
      you: target ? (c[target] || 0) / days[d].length >= 0.6 : null, other: other ? other[0] : null };   // a day is "you" when 60%+ of its trades are your style
  });
  const switches = strip.filter((x, i) => i && x.style !== strip[i - 1].style).length;
  return {
    n: human.length, bots: P.trades.length - human.length, top, label: !top ? '' : topShare >= 0.6 ? (STYLES[top] || {}).name : `Mixed · mostly ${String((STYLES[top] || {}).name || top).toLowerCase()}`,
    styles, strip, switches, match: target && styles[target] ? styles[target].share : target ? 0 : null,
  };
}

// your own rules for the account, next to what the trades did
function rulesCheck(P, rules, nyOffset = 7) {
  const human = P.trades.filter((t) => t.style !== 'bot');
  if (!human.length || !rules) return [];
  const out = [];
  const range = (l, f) => (l.length ? [Math.min(...l), Math.max(...l)].map(f).join(' to ') : '-');
  const risks = human.filter((t) => fin(t.risk_pct) && t.risk_pct > 0).map((t) => Number(t.risk_pct));
  if (rules.risk > 0 && risks.length >= 5) {
    const ok = risks.filter((v) => Math.abs(v - rules.risk) <= rules.risk * 0.3).length / risks.length;
    out.push({ name: 'Risk per trade', want: `${rules.risk}%`, got: range(risks, (v) => v.toFixed(1) + '%'), pct: Math.round(ok * 100), note: `of trades near your ${rules.risk}%` });
  }
  const rr = human.map(plannedRR).filter((v) => v !== null && v < 20);
  if (rules.target > 0 && rr.length >= 5) {
    const ok = rr.filter((v) => Math.abs(v - rules.target) <= rules.target * 0.25).length / rr.length;
    out.push({ name: 'Target', want: `${rules.target}R`, got: range(rr, (v) => v.toFixed(1) + 'R'), pct: Math.round(ok * 100), note: `of trades aimed for ${rules.target}R` });
  }
  const SESS = { asia: [19, 3], london: [3, 8], ny: [8, 17] };
  if (SESS[rules.session]) {
    const [a, b] = SESS[rules.session];
    const inS = (t) => { const h = ((Number(String(t.open_time).slice(11, 13)) - nyOffset) % 24 + 24) % 24; return a < b ? h >= a && h < b : h >= a || h < b; };
    const ok = human.filter(inS).length / human.length;
    out.push({ name: 'Session', want: { asia: 'Asia', london: 'London', ny: 'New York' }[rules.session], got: `${Math.round(ok * 100)}% in it`, pct: Math.round(ok * 100), note: 'of trades in your session' });
  }
  if (rules.maxday > 0) {
    const days = {}; human.forEach((t) => { days[day(t)] = (days[day(t)] || 0) + 1; });
    const v = Object.values(days), ok = v.filter((x) => x <= rules.maxday).length / v.length;
    out.push({ name: 'Trades a day', want: `max ${rules.maxday}`, got: `${Math.min(...v)} to ${Math.max(...v)}`, pct: Math.round(ok * 100), note: 'of days within your limit' });
  }
  return out;
}

// ---------- the mentor's view: where a student is on the road ----------
// Learning (losing) -> Break-even (±2R over 30 trades) -> Profitable (up over 60 trades) -> Consistent (3 green months in a row)
const STAGES = ['Learning', 'Break-even', 'Profitable', 'Consistent'];
function journey(rows) {
  const P = prep(rows);
  const t = [...P.trades].sort((a, b) => a.c - b.c);
  const reached = [t.length ? t[0].close_time.slice(0, 10) : null, null, null, null];
  const months = {};
  let stage = 0, cum = 0;
  const line = [];
  t.forEach((x, i) => {
    cum += x.R;
    const m = x.close_time.slice(0, 7);
    months[m] = (months[m] || 0) + x.net;
    const last = (k) => sum(t.slice(Math.max(0, i + 1 - k), i + 1), (y) => y.R);
    let s = 0;
    if (i + 1 >= 20 && last(30) >= -2) s = 1;
    if (i + 1 >= 40 && last(60) > 3) s = 2;
    const mk = Object.keys(months).sort();
    if (s === 2 && mk.length >= 3 && mk.slice(-3).every((k) => months[k] > 0)) s = 3;
    stage = s;
    for (let k = 1; k <= s; k++) if (!reached[k]) reached[k] = x.close_time.slice(0, 10);
    const d = x.close_time.slice(0, 10);
    if (line.length && line[line.length - 1][0] === d) line[line.length - 1][1] = cum; else line.push([d, cum]);
  });
  const ev = behaviours(P);
  const end = t.length ? t[t.length - 1].c : 0;
  const rev = (a, b) => ev.revenge.filter((e) => e.t.o > end - b * 864e5 && e.t.o <= end - a * 864e5).length;
  return { stage, name: STAGES[stage], reached, line, R: cum, n: t.length, revenge: rev(0, 30), revengeBefore: rev(30, 60) };
}

module.exports = { MIN, STYLES, ACCOUNT_STYLES, COLOURS, STAGES, SETS, RETEST_DAYS, nextSet, retestDue, scoreTest, prep, tradeStyle, botLike, behaviours, flagList, afterLoss, mirror, rulesCheck, journey, FLAGS };
