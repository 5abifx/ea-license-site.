// Insights "Account story": how ONE account really went.
// Two lines: the real balance (in % of the start) and the SAME trades at the trader's own usual risk (R x usual risk %).
// The gap between them is what changing the size cost (or made). We mark the trade where the size first jumped and stayed up,
// list what changed after it, give one "next time" rule, and read across accounts (or weeks) whether the trader gets better.
// Pure functions; HTML in src/story-view.js. Revenge = fast re-entry after a loss AND a much bigger size (src/dna.js rule).
const dna = require('./dna');

const fin = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
const median = (l) => { const s = l.filter(Number.isFinite).sort((a, b) => a - b); const m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const p75 = (l) => { const s = l.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.75))] : null; };
const avg = (l) => (l.length ? l.reduce((s, x) => s + x, 0) / l.length : null);
const day = (t) => String(t.close_time || t.open_time).slice(0, 10);
const MIN = 8;   // fewer trades than this: no story

// risk % of one trade: the EA's own number, else the money lost at the stop / the balance before, else the loss / R
function riskOf(t, balBefore) {
  if (fin(t.risk_pct) && t.risk_pct > 0) return Number(t.risk_pct);
  if (fin(t.risk_money) && t.risk_money > 0 && balBefore > 0) return (t.risk_money / balBefore) * 100;
  if (fin(t.r) && Math.abs(t.r) >= 0.2 && balBefore > 0) return (Math.abs(t.net) / Math.abs(t.r) / balBefore) * 100;
  return null;
}

// rows: every trade of ONE account. opts.start: start balance (prop rules), opts.max / opts.target: % limits
function storyOf(rows, opts = {}) {
  if (!rows || rows.length < MIN) return null;
  const P = dna.prep(rows);
  const R = Object.fromEntries(P.trades.map((t) => [t.id, t.R]));
  const ev = dna.behaviours(P);
  const revIds = new Set(ev.revenge.map((e) => e.t.id));
  const tr = [...rows].sort((a, b) => String(a.close_time).localeCompare(String(b.close_time)));
  const first = tr.find((t) => fin(t.balance_after));
  const start = opts.start > 0 ? opts.start : first ? first.balance_after - tr.slice(0, tr.indexOf(first) + 1).reduce((s, t) => s + t.net, 0) : null;
  const pct = start > 0;

  // per trade: balance, risk, R
  let bal = start || 0, cumR = 0, cumNet = 0;
  const pts = tr.map((t, i) => {
    const before = fin(t.balance_after) ? t.balance_after - t.net : bal;
    bal = fin(t.balance_after) ? Number(t.balance_after) : before + t.net;
    const risk = riskOf(t, before);
    // no stop: no real R. At a steady risk with a stop, a loser costs at most 1R; a winner is filled in below
    const noStop = !fin(t.r) && risk === null;
    const r = noStop ? (t.net < 0 ? -1 : null) : fin(R[t.id]) ? R[t.id] : 0;
    cumNet += t.net;
    return { i, id: t.id, day: day(t), o: String(t.open_time || ''), c: String(t.close_time || ''), side: t.side, net: t.net, r, real: pct ? ((bal - start) / start) * 100 : cumNet, risk, lots: Number(t.lots) || null, rev: revIds.has(t.id), noStop };
  });
  // lots stand in for risk when the EA sent no risk at all (manual / old trades)
  const hasRisk = pts.filter((p) => p.risk !== null).length >= pts.length * 0.6;
  const baseN = Math.max(5, Math.ceil(pts.length / 3));
  const size = (p) => (hasRisk ? p.risk : p.lots);
  // the usual size = the top of the normal range early on (traders mix a small and a full size; the full one is "usual")
  const base = p75(pts.slice(0, baseN).map(size)) || p75(pts.map(size));
  if (!base) return null;
  const lotBase = p75(pts.slice(0, baseN).map((p) => p.lots)) || 1;
  pts.forEach((p, i) => {
    p.x = size(p) ? size(p) / base : p.lots ? p.lots / lotBase : 1;
    p.up = p.x >= 1.5;
    const prev = pts[i - 1];
    p.afterLoss = !!(prev && prev.net < 0 && p.x >= 1.5 && size(p) > (size(prev) || 0) * 1.2);
  });
  // the same trades at the usual risk: R x usual risk %. Without % we use the usual loss in money as 1R
  const lossUnit = median(pts.filter((p) => p.net < 0 && p.x < 1.3).map((p) => -p.net)) || median(pts.filter((p) => p.net < 0).map((p) => -p.net)) || 1;
  // steady risk in %: the usual risk, or (no risk data) the usual loss as a % of the start
  const unit = pct ? (hasRisk ? base : (lossUnit / start) * 100) : null;
  const oneR = unit ? (start * unit) / 100 : lossUnit;
  pts.forEach((p) => { if (p.r === null) p.r = p.net / oneR; cumR += p.r; p.cumR = cumR; p.fixed = unit ? p.cumR * unit : p.cumR * lossUnit; p.steadyNet = p.r * oneR; });

  // why a trade hurt: plain reasons, in the order a trader would feel them
  const tms = (s2) => Date.parse(String(s2).replace(' ', 'T') + (String(s2).length <= 19 ? 'Z' : ''));
  let maxRisk = 0;
  pts.forEach((p, i) => {
    const why = [];
    if (p.noStop) why.push('No stop');
    if (p.x >= 1.5) why.push(`${p.x >= 10 ? Math.round(p.x) : p.x.toFixed(1)}× your size`);
    const prev = pts[i - 1];
    if (prev && prev.net < 0) {
      const gap = (tms(p.o) - tms(prev.c)) / 6e4;
      if (Number.isFinite(gap) && gap >= 0 && gap <= 10) { p.fast = true; why.push(gap < 1 ? 'Straight back in after a loss' : `Back in ${Math.round(gap)} min after a loss`); }
    }
    const sz = hasRisk ? p.risk : p.x;
    if (sz && i >= 3 && sz > maxRisk && p.x >= 1.5) why.push('Biggest risk yet');
    if (sz) maxRisk = Math.max(maxRisk, sz);
    p.why = why;
    p.bad = p.noStop || p.x >= 1.5;
    p.cost = p.net < 0 ? p.steadyNet - p.net : 0;   // money lost beyond what the same trade costs at the usual size
  });

  // ---- what broke it: every usual cause, each with what it cost in money against the trader's own normal ----
  // one cause per trade (the first that fits): no stop > size jump (fast after a loss = revenge) > back in fast > over the
  // normal trades a day > held past the stop. Then a session that loses while the rest wins, and one bad day as a last resort.
  const dayKeys = [...new Set(pts.map((p) => p.day))];
  const perDay = dayKeys.map((d) => pts.filter((p) => p.day === d).length);
  const normalDay = Math.max(2, Math.round(p75(perDay.slice(0, Math.max(2, Math.ceil(dayKeys.length / 3)))) || 2));
  const seen = {};
  pts.forEach((p) => { p.nDay = (seen[p.day] = (seen[p.day] || 0) + 1); p.over = p.nDay > normalDay; p.hold = !p.noStop && p.r <= -1.3; });
  const C = {};
  const add = (k, p, v, note) => { (C[k] ||= { key: k, dmg: 0, ids: [] }); C[k].dmg += v; C[k].ids.push(p.i); p.cause = k; p.dmg = v; p.note = note; };
  const stLbl = hasRisk ? `${base < 1 ? base.toFixed(2) : base.toFixed(1).replace(/\.0$/, '')}%` : 'your usual size';
  pts.forEach((p) => {
    if (p.noStop) { if (p.net < 0) add('nostop', p, p.steadyNet - p.net, `With a stop at ${stLbl}: ${'−'}1R`); }
    else if (p.x >= 1.5) add(p.fast ? 'revenge' : 'size', p, p.steadyNet - p.net, `At ${stLbl}: `);
    else if (p.fast) add('revenge', p, -p.net, 'Taken in the heat of a loss');
    else if (p.over) add('overtrade', p, -p.net, `Your normal day is ${normalDay} trades`);
    else if (p.hold) add('hold', p, Math.abs(p.net) * (1 - 1 / Math.abs(p.r)), `Held to ${p.r.toFixed(1)}R · the stop was ${'−'}1R`);
  });
  if (opts.sessionOf) {
    const by = {};
    pts.forEach((p) => { p.sess = opts.sessionOf({ open_time: p.o, close_time: p.c }); (by[p.sess] ||= []).push(p); });
    const totR = pts.reduce((a, p) => a + p.r, 0);
    const worst = Object.entries(by).filter(([, l]) => l.length >= 5).map(([k, l]) => ({ k, l, R: l.reduce((a, p) => a + p.r, 0) })).sort((a, b) => a.R - b.R)[0];
    if (worst && worst.R < -2 && totR - worst.R > 0) {
      worst.l.filter((p) => !p.cause).forEach((p) => add('session', p, -p.net, `${worst.k} · ${worst.l.length} trades there, ${worst.R.toFixed(1)}R`));
      if (C.session) C.session.name = worst.k;
    }
  }
  Object.values(C).forEach((c) => { if (c.dmg < 0) c.dmg = 0; });
  let causes = Object.values(C).filter((c) => c.dmg >= oneR * 0.5).sort((a, b) => b.dmg - a.dmg);
  if (!causes.length) {
    const dn = dayKeys.map((d) => ({ d, net: pts.filter((p) => p.day === d).reduce((a, p) => a + p.net, 0) })), lossD = dn.filter((x) => x.net < 0);
    const w = lossD.sort((a, b) => a.net - b.net)[0], tot = lossD.reduce((a, x) => a - x.net, 0);
    if (w && dayKeys.length >= 4 && -w.net >= tot * 0.4 && -w.net >= oneR * 2) {
      const typical = median(lossD.slice(1).map((x) => -x.net)) || 0;
      pts.filter((p) => p.day === w.d && p.net < 0).forEach((p) => add('bigday', p, 0, 'On the day that did most of the damage'));
      C.bigday.dmg = -w.net - typical; C.bigday.day = w.d;
      causes = [C.bigday];
    }
  }
  const main = causes[0] || null;
  pts.forEach((p) => { if (!p.cause) { p.dmg = 0; } if (p.cause && p.cause !== (main && main.key) && p.dmg <= 0) p.dmg = 0; });

  // where it turned: the first size jump that stayed (2 of the next 4 also big) or a revenge trade
  let turn = -1;
  for (let i = 3; i < pts.length; i++) {
    const next = pts.slice(i + 1, i + 5);
    if ((pts[i].up && next.filter((p) => p.x >= 1.3).length >= Math.min(2, next.length)) || pts[i].rev) { turn = i; break; }
  }
  if (main && !['size', 'nostop'].includes(main.key)) {
    const ids = main.ids;
    const t2 = ids.find((i, k) => ids[k + 1] !== undefined && ids[k + 1] - i <= 10);
    turn = t2 !== undefined ? t2 : ids[0];
  }
  // what led into it: losses in a row just before
  let streak = 0;
  if (turn > 0) for (let i = turn - 1; i >= 0 && pts[i].net < 0; i--) streak++;
  const peak = pts.reduce((b, p) => (p.real > b.real ? p : b), pts[0]);

  const part = (l) => {
    if (!l.length) return null;
    const days = new Set(l.map((p) => p.day)).size;
    return { n: l.length, risk: hasRisk ? avg(l.map((p) => p.risk).filter(fin)) : null, x: avg(l.map((p) => p.x)), win: (l.filter((p) => p.net > 0).length / l.length) * 100,
      perDay: l.length / days, ns: l.filter((p) => p.noStop).length, rev: l.filter((p) => p.rev).length, ups: l.filter((p) => p.up).length, R: l.reduce((s, p) => s + p.r, 0),
      res: l[l.length - 1].real - (l[0].real - (pct ? (l[0].net / start) * 100 : l[0].net)) };
  };
  const before = turn > 0 ? part(pts.slice(0, turn)) : null, after = turn > 0 ? part(pts.slice(turn)) : null;
  const last = pts[pts.length - 1];
  let gap = last.fixed - last.real;   // > 0: the size changes cost this much

  // one rule for next time: the biggest thing that changed
  let fix;
  const mainFix = main && {
    overtrade: { key: 'overtrade', line: `Stop at ${normalDay} trades a day. Trade ${normalDay + 1} and after is where the money went.`, katana: 'KATANA max trades a day' },
    hold: { key: 'moved_stop', line: 'Take the stop at \u22121R. Never move it further away or close the trade by hand to wait.', katana: 'KATANA hard stop on every trade' },
    session: { key: 'session', line: `Skip ${main.name || 'that session'}, or trade it at half size until it turns green.`, katana: 'KATANA session filter' },
    bigday: { key: 'revenge', line: 'Stop for the day after 2 losses. One bad day should never cost more than a normal one.', katana: 'KATANA daily loss limit' },
  }[main.key];
  const afterLossN = pts.filter((p) => p.afterLoss).length, revN = pts.filter((p) => p.rev).length;
  const r2 = (v) => (v < 1 ? v.toFixed(2) : v.toFixed(1).replace(/\.0$/, ''));
  const nsN = pts.filter((p) => p.noStop).length;
  const sizeFix = { key: 'size_up', line: `Same risk on every trade: ${hasRisk ? r2(base) + '%' : 'your usual lot'}.${nsN ? ` And a stop on every one: ${nsN} trades had none.` : ' Your edge was fine, the size was not.'}`, katana: 'KATANA max risk per trade' };
  if (mainFix) fix = mainFix;
  else if (main && main.key === 'size') fix = sizeFix;
  else if (main && main.key === 'revenge') fix = { key: 'revenge', line: `After a loss, wait 15 minutes and keep ${hasRisk ? r2(base) + '%' : 'the same lot'}. Never size up to win it back.`, katana: 'KATANA cooldown after a loss + max lot' };
  else if (nsN >= 2 && nsN >= revN) fix = { key: 'size_up', line: `A stop on every trade, at ${hasRisk ? r2(base) + '%' : 'your usual lot'}. ${nsN} trades had no stop.`, katana: '' };
  else if (revN >= 2 || afterLossN >= 3) fix = { key: 'revenge', line: `After a loss, wait 15 minutes and keep ${hasRisk ? r2(base) + '%' : 'the same lot'}. Never size up to win it back.`, katana: 'KATANA cooldown after a loss + max lot' };
  else if (gap > 0 && pts.filter((p) => p.up).length >= 2) fix = { key: 'size_up', line: `Same risk on every trade: ${hasRisk ? r2(base) + '%' : 'your usual lot'}. Your edge was fine, the size was not.`, katana: 'KATANA max risk per trade' };
  else if (after && before && after.perDay > before.perDay * 1.5) fix = { key: 'overtrade', line: `Cap it at ${Math.max(1, Math.round(before.perDay))} trades a day, like when it was going well.`, katana: 'KATANA max trades a day' };
  else fix = gap <= 0 ? { key: 'keep', line: 'Your size stayed steady. Keep it this way.', katana: '' } : { key: 'size_up', line: `Keep ${hasRisk ? r2(base) + '%' : 'your usual lot'} on every trade.`, katana: 'KATANA max risk per trade' };

  // chapters: going well -> the turn (that day) -> chasing it back -> the last day
  const chapters = [];
  const span = (a, b) => ({ from: a, to: b });
  if (turn > 0) {
    chapters.push({ key: 'well', name: 'Going well', ...span(0, turn - 1) });
    const tDay = pts[turn].day;
    let tEnd = turn; while (tEnd + 1 < pts.length && pts[tEnd + 1].day === tDay) tEnd++;
    chapters.push({ key: 'turn', name: 'The turn', ...span(turn, tEnd) });
    const lastDay = pts[pts.length - 1].day;
    let lStart = pts.length - 1; while (lStart - 1 > tEnd && pts[lStart - 1].day === lastDay) lStart--;
    if (lStart > tEnd + 1) chapters.push({ key: 'chase', name: 'Chasing it back', ...span(tEnd + 1, lStart - 1) });
    if (lStart > tEnd) chapters.push({ key: 'end', name: opts.status === 'blown' ? 'Blown' : 'Where it ended', ...span(lStart, pts.length - 1) });
  } else chapters.push({ key: 'all', name: 'Your account', ...span(0, pts.length - 1) });
  chapters.forEach((c) => {
    const l = pts.slice(c.from, c.to + 1);
    c.day = l[0].day; c.n = l.length; c.R = l.reduce((a, p) => a + p.r, 0); c.net = l.reduce((a, p) => a + p.net, 0);
    c.bad = l.filter((p) => p.bad).length; c.ns = l.filter((p) => p.noStop).length;
    c.maxX = Math.max(...l.map((p) => p.x)); c.maxRisk = hasRisk ? Math.max(...l.map((p) => p.risk || 0)) : null;
    c.mins = Math.round((tms(l[l.length - 1].c) - tms(l[0].o)) / 6e4);
  });
  // the second line: the same account without the main cause (for size / no stop: the same trades at the usual risk)
  const sizeLike = !main || ['size', 'nostop'].includes(main.key);
  if (!sizeLike) {
    let keep = 0;
    pts.forEach((p) => { if (p.cause === main.key) keep += p.dmg; p.fixed = p.real + (pct ? (keep / start) * 100 : keep); });
  }
  // the trades that broke it: the biggest damage of the top causes, shown in time order
  const top = new Set(causes.slice(0, 2).map((c) => c.key));
  const breakers = pts.filter((p) => p.dmg > 0 && top.has(p.cause)).sort((a, b) => b.dmg - a.dmg).slice(0, 6).sort((a, b) => a.i - b.i);

  gap = last.fixed - last.real;
  return {
    main, causes, normalDay, sizeLike, stLbl,
    pts, start, oneR, chapters, breakers, pct, hasRisk, base, unit, turn, streak, peak, before, after, gap, fix,
    R: last.cumR, noStop: pts.filter((p) => p.noStop).length, noStopNet: pts.filter((p) => p.noStop).reduce((a, p) => a + p.net, 0), real: last.real, fixed: last.fixed, revN, upN: pts.filter((p) => p.up).length, afterLossN,
    max: fin(opts.max) && opts.max > 0 ? Number(opts.max) : null, target: fin(opts.target) && opts.target > 0 ? Number(opts.target) : null,
  };
}

// small numbers for the "getting better?" read: one row per account (oldest first) or per week of one account
function scoreOf(pts) {
  const n = pts.length;
  return {
    n,
    steady: Math.round((pts.filter((p) => p.x < 1.3).length / n) * 100),        // % of trades at the usual size
    rev: pts.filter((p) => p.rev || p.afterLoss).length,                          // size-ups after a loss
    rPer: pts.reduce((s, p) => s + p.r, 0) / n,                                   // R per trade (the edge)
    cnt: { size: pts.filter((p) => p.x >= 1.5).length, nostop: pts.filter((p) => p.noStop).length, revenge: pts.filter((p) => p.fast).length,
      overtrade: pts.filter((p) => p.over).length, hold: pts.filter((p) => p.hold).length },
  };
}
function progress(list) {
  // list: [{ label, pts }] oldest first, each with >= 5 trades
  const rows = list.filter((x) => x.pts && x.pts.length >= 5).map((x) => ({ ...x, ...scoreOf(x.pts) }));
  if (rows.length < 2) return null;
  const lastRow = rows[rows.length - 1], prev = rows.slice(0, -1);
  const was = avg(prev.map((r) => r.steady)), wasRev = avg(prev.map((r) => r.rev / r.n * 10)), nowRev = (lastRow.rev / lastRow.n) * 10;
  const d = lastRow.steady - was;
  const verdict = d >= 8 && nowRev <= wasRev ? 'better' : d <= -8 || nowRev > wasRev + 1 ? 'worse' : 'same';
  return { rows, verdict, was: Math.round(was), now: lastRow.steady, wasRev, nowRev };
}

module.exports = { storyOf, progress, scoreOf, MIN };
