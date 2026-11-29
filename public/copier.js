// /copier: live board (polls /copier/state every 3 s), phone taps, payout planner
(() => {
  const board = document.getElementById('cpBoard');
  if (!board) return;
  const empty = document.getElementById('cpEmpty');
  const live = document.getElementById('cpLive');
  const plan = document.getElementById('cpPlan');
  const planRows = document.getElementById('cpPlanRows');
  const split = document.getElementById('cpSplit');
  let days = {};
  try { days = JSON.parse(board.dataset.days || '{}'); } catch (e) { days = {}; }
  try { const s = localStorage.getItem('cpSplit'); if (s) split.value = s; } catch (e) { /* private mode */ }

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (v, ccy) => `${v < 0 ? '-' : ''}${ccy === 'EUR' ? '€' : ccy === 'GBP' ? '£' : '$'}${Math.abs(Math.round(v)).toLocaleString()}`;
  const signed = (v, ccy) => (v > 0 ? '+' : '') + money(v, ccy);
  const tone = (s, off) => (off ? 'bad' : /^Copying|^Sending/.test(s) ? 'good' : /^Stopped|offline|^Wrong|^Not licensed/i.test(s) ? 'bad' : 'warn');
  let last = null;
  let armed = '';
  let armT = 0;

  async function send(channel, cmd, login, btn) {
    // closing needs a 2nd tap within 3 s
    const id = `${channel}|${cmd}|${login || ''}`;
    if (cmd.startsWith('close') && armed !== id) {
      armed = id;
      clearTimeout(armT);
      armT = setTimeout(() => { armed = ''; render(); }, 3000);
      render();
      return;
    }
    armed = '';
    if (btn) { btn.disabled = true; btn.textContent = 'Sending'; }
    try {
      const r = await fetch('/copier/cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channel, cmd, login }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not send');
    } catch (e) {
      alertBox(e.message);
    }
    load();
  }
  function alertBox(msg) {
    let n = document.getElementById('cpToast');
    if (!n) { n = document.createElement('div'); n.id = 'cpToast'; n.className = 'cp-toast'; document.body.appendChild(n); }
    n.textContent = msg;
    n.classList.add('on');
    setTimeout(() => n.classList.remove('on'), 3000);
  }

  function bar(label, left, full, ccy) {
    if (!(full > 0) || left < 0) return `<div class="cp-bar"><span>${label}</span><b>off</b></div>`;
    const f = Math.max(0, Math.min(1, left / full));
    return `<div class="cp-bar"><span>${label}</span><b>${money(left, ccy)} left</b><i><u class="${f < 0.25 ? 'bad' : f < 0.5 ? 'warn' : 'good'}" style="width:${Math.max(3, f * 100)}%"></u></i></div>`;
  }

  function followerCard(ch, f) {
    const st = f.offline ? 'Follower offline' : f.pausedHere ? 'Paused from Master' : f.status;
    const closeId = `${ch.channel}|close|${f.id}`;
    return `<article class="cp-f">
      <div class="cp-fh"><i class="dot ${tone(st, f.offline)}"></i><b>${esc(f.name)}</b>${f.open ? `<em class="${f.pl >= 0 ? 'good' : 'bad'}">${signed(f.pl, f.ccy)}</em>` : ''}</div>
      <div class="cp-fs">${esc(st)} · ${f.copies} today${f.open ? ` · ${f.open} open` : ''}</div>
      ${bar('Daily room', f.daily, f.base * f.dailyPct / 100, f.ccy)}
      ${bar('Total room', f.total, f.base * f.maxPct / 100, f.ccy)}
      <div class="cp-btns">
        <button type="button" class="small ${f.pausedHere ? '' : 'secondary'}" data-ch="${esc(ch.channel)}" data-cmd="${f.pausedHere ? 'resume' : 'pause'}" data-login="${esc(f.id)}">${f.pausedHere ? 'Resume' : 'Pause'}</button>
        <button type="button" class="small cp-red${armed === closeId ? ' on' : ''}" data-ch="${esc(ch.channel)}" data-cmd="close" data-login="${esc(f.id)}">${armed === closeId ? 'Tap again' : 'Close copies'}</button>
      </div>
    </article>`;
  }

  function channelCard(ch) {
    const m = ch.master;
    const allId = `${ch.channel}|close_all|`;
    const mSt = !ch.linkOn ? 'Phone link offline' : !m ? 'Waiting for Master' : !m.online ? 'Master offline' : m.paused ? 'Paused' : 'Sending';
    const lastTxt = ch.lastCmd ? `Last tap: ${ch.lastCmd.cmd.replace('_', ' ').replace(/:.*/, '')} · ${ch.lastCmd.done ? 'done' : 'on its way'}` : '';
    return `<section class="cp-glass cp-ch">
      <div class="cp-mh">
        <div><span class="cp-k">Channel ${esc(ch.channel)}</span>
          <h2><i class="dot ${tone(mSt === 'Sending' ? 'Sending' : mSt, !ch.linkOn)}"></i>Master ${m ? esc(m.name) : ''}</h2>
          <p class="muted small">${esc(mSt)}${m ? ` · ${m.trades.length} open · balance ${money(m.balance)}` : ''}${lastTxt ? ` · ${esc(lastTxt)}` : ''}</p></div>
        <div class="cp-btns">
          <button type="button" class="small ${m && m.paused ? '' : 'secondary'}" data-ch="${esc(ch.channel)}" data-cmd="${m && m.paused ? 'resume_all' : 'pause_all'}">${m && m.paused ? 'Resume all' : 'Pause all'}</button>
          <button type="button" class="small cp-red${armed === allId ? ' on' : ''}" data-ch="${esc(ch.channel)}" data-cmd="close_all">${armed === allId ? 'Tap again' : 'Close all copies'}</button>
        </div>
      </div>
      ${m && m.trades.length ? `<div class="cp-trades">${m.trades.slice(0, 6).map((t) => `<span><b class="${t.side === 'BUY' ? 'good' : 'bad'}">${t.side}</b> ${esc(t.symbol)} ${t.lots.toFixed(2)}</span>`).join('')}</div>` : ''}
      <div class="cp-fgrid">${ch.followers.length ? ch.followers.map((f) => followerCard(ch, f)).join('') : '<p class="muted small">No Followers on this channel yet.</p>'}</div>
    </section>`;
  }

  function planner(chs) {
    const all = chs.flatMap((c) => c.followers).filter((f) => f.base > 0);
    plan.hidden = !all.length;
    if (!all.length) return;
    const sp = Math.max(1, Math.min(100, Number(split.value) || 80)) / 100;
    planRows.innerHTML = all.map((f) => {
      const profit = f.equity - f.base;
      const goal = f.target > 0 ? f.base * f.target / 100 : 0;
      const d = days[f.id];
      const togo = goal > 0 ? Math.max(0, goal - profit) : 0;
      const eta = goal > 0 && togo > 0 && d && d.avg > 0 ? Math.ceil(togo / d.avg) : null;
      const pct = goal > 0 ? Math.max(0, Math.min(100, profit / goal * 100)) : 0;
      return `<div class="cp-pr">
        <div class="cp-pn"><b>${esc(f.name)}</b><small>${money(f.base, f.ccy)} account</small></div>
        <div class="cp-pc"><small>Profit</small><b class="${profit >= 0 ? 'good' : 'bad'}">${signed(profit, f.ccy)}</b></div>
        <div class="cp-pc"><small>${goal > 0 ? `Target ${f.target}%` : 'Target'}</small><b>${goal > 0 ? (togo > 0 ? `${money(togo, f.ccy)} to go` : 'Reached') : 'Not set'}</b></div>
        <div class="cp-pc"><small>Payout now</small><b>${profit > 0 ? money(profit * sp, f.ccy) : money(0, f.ccy)}</b></div>
        <div class="cp-pc"><small>Days to go</small><b>${goal > 0 && togo <= 0 ? '0' : eta ? `~${eta}` : '-'}</b></div>
        ${goal > 0 ? `<i class="cp-pbar"><u style="width:${Math.max(2, pct)}%" class="${pct >= 100 ? 'good' : ''}"></u></i>` : ''}
      </div>`;
    }).join('');
  }

  function render() {
    if (!last) return;
    const chs = last.channels || [];
    const on = chs.some((c) => c.linkOn);
    live.className = `cp-live ${on ? 'on' : chs.length ? 'off' : ''}`;
    live.querySelector('b').textContent = on ? 'Live' : chs.length ? 'Phone link offline' : 'Not connected';
    empty.hidden = chs.length > 0;
    board.querySelectorAll('.cp-ch').forEach((n) => n.remove());
    board.insertAdjacentHTML('beforeend', chs.map(channelCard).join(''));
    planner(chs);
  }

  let busy = false;
  async function load() {
    if (busy) return;
    busy = true;
    try {
      const r = await fetch('/copier/state', { cache: 'no-store' });
      if (r.ok) { last = await r.json(); render(); }
    } catch (e) { /* offline: keep the last picture */ }
    busy = false;
  }

  board.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-cmd]');
    if (b) send(b.dataset.ch, b.dataset.cmd, b.dataset.login, b);
  });
  split.addEventListener('input', () => { try { localStorage.setItem('cpSplit', split.value); } catch (e) { /* ignore */ } render(); });

  const key = document.getElementById('cpKey');
  document.getElementById('cpShow').addEventListener('click', (e) => {
    const shown = key.textContent === key.dataset.k;
    key.textContent = shown ? `${key.dataset.k.slice(0, 6)}••••••••••••` : key.dataset.k;
    e.target.textContent = shown ? 'Show' : 'Hide';
  });
  document.getElementById('cpCopy').addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(key.dataset.k); e.target.textContent = 'Copied'; } catch (err) { e.target.textContent = 'Press Show'; }
    setTimeout(() => { e.target.textContent = 'Copy'; }, 1500);
  });

  load();
  setInterval(() => { if (!document.hidden) load(); }, 3000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();
