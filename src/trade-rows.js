// Compact trade rows for the journal (day panel + Recent trades), MT5 History style:
// result bar · symbol + side/exit tags · lots · open → close · duration | P&L · entry → exit
const { esc } = require('./views');

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fin = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
const ms = (iso) => (iso ? Date.parse(String(iso).replace(' ', 'T').slice(0, 19) + 'Z') : NaN);

// "Sat · 5 Dec" (with "Today" / "Yesterday" when it is)
function dayLabel(d, today) {
  const dt = new Date(d + 'T00:00:00Z');
  const base = `${DOW[dt.getUTCDay()]} · ${dt.getUTCDate()} ${MON[dt.getUTCMonth()]}`;
  if (!today) return base;
  const diff = Math.round((Date.parse(today + 'T00:00:00Z') - dt.getTime()) / 864e5);
  return diff === 0 ? `Today · ${dt.getUTCDate()} ${MON[dt.getUTCMonth()]}` : diff === 1 ? `Yesterday · ${dt.getUTCDate()} ${MON[dt.getUTCMonth()]}` : base;
}

function dur(a, b) {
  const m = Math.round((ms(b) - ms(a)) / 60000);
  if (!Number.isFinite(m) || m < 0) return '';
  if (m < 1) return '<1m';
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`;
}

// how the trade ended: TP / SL / BE (stop at entry) / Part (partial booked, rest open)
function exitTag(t) {
  if (t.still_open) return '<span class="tl-tag part" title="Partial booked, the rest of the position is still running">Part</span>';
  if (!fin(t.exit)) return '';
  const x = Number(t.exit), tol = Math.max(Math.abs(x) * 0.0002, 1e-9);
  if (fin(t.tp) && Number(t.tp) && Math.abs(x - t.tp) <= tol) return '<span class="tl-tag tp" title="Closed at take profit">TP</span>';
  if (fin(t.sl) && Number(t.sl) && Math.abs(x - t.sl) <= tol) {
    return fin(t.entry) && Math.abs(Number(t.sl) - Number(t.entry)) <= tol
      ? '<span class="tl-tag be" title="Closed at break-even stop">BE</span>'
      : '<span class="tl-tag sl" title="Closed at stop loss">SL</span>';
  }
  return '';
}

const px = (v, d) => (fin(v) ? Number(v).toFixed(Math.max(0, Math.min(6, fin(d) ? Number(d) : 2))) : '');

// one trade row. opts: money(v) -> text, acct(t) -> html (account line, already privacy-masked) or '', extra(t) -> html tags
function row(t, { money, acct, extra } = {}) {
  const net = Number(t.net) || 0, side = t.side === 'SELL' ? 'SELL' : 'BUY';
  const o = (t.open_time || '').slice(11, 16), c = (t.close_time || '').slice(11, 16), d = dur(t.open_time, t.close_time);
  const ent = px(t.entry, t.digits), ex = px(t.exit, t.digits);
  const a = acct ? acct(t) : '';
  return `<a class="tl-row ${net > 0 ? 'win' : net < 0 ? 'loss' : 'flat'}" href="/journal/${t.id}">
    <span class="tl-l"><span class="tl-sym"><b>${esc(t.symbol)}</b><span class="tl-tag ${side === 'SELL' ? 'sell' : 'buy'}">${side}</span>${exitTag(t)}${extra ? extra(t) : ''}</span>
      <span class="tl-meta">${fin(t.lots) ? `${Number(t.lots)}` : ''}${o ? ` · ${esc(o)}${c ? ` → ${esc(c)}` : ''}` : ''}${d ? ` · ${d}` : ''}</span>${a ? `<span class="tl-acct">${a}</span>` : ''}${t.setup ? `<span class="tl-setup">${esc(t.setup)}</span>` : ''}</span>
    <span class="tl-r"><b class="${net > 0 ? 'pos' : net < 0 ? 'neg' : ''}">${money(net)}</b>${ent && ex ? `<span class="tl-px">${ent} → ${ex}</span>` : ''}</span></a>`;
}

// trades grouped by close day, newest day first; each day gets a header with its total
function grouped(trades, opts) {
  const days = {};
  trades.forEach((t) => { (days[(t.close_time || '').slice(0, 10)] ||= []).push(t); });
  return Object.keys(days).sort().reverse().map((d) => {
    const l = days[d].slice().sort((x, y) => String(y.close_time).localeCompare(String(x.close_time)));
    const s = l.reduce((a, t) => a + (Number(t.net) || 0), 0);
    return `<div class="tl-day"><span>${dayLabel(d, opts.today)}</span><b class="tl-pill ${s > 0 ? 'pos' : s < 0 ? 'neg' : ''}">${opts.money(s)}</b></div>${l.map((t) => row(t, opts)).join('')}`;
  }).join('');
}

module.exports = { row, grouped, dayLabel, dur, exitTag };
