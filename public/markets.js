// Insights > Markets: "Trade only these" chart. Data: { cur, m: [{k,l,n}], t: [[day, marketKey, net, r]] }
(function () {
  const box = document.getElementById('mkx');
  const el = document.getElementById('mkx-data');
  if (!box || !el || box.dataset.on) return;
  box.dataset.on = '1';
  const D = JSON.parse(el.textContent);
  const cur = String(D.cur || '').replace(/[^A-Za-z]/g, '');
  const fmt = (v) => `${v < 0 ? '−' : '+'}${cur === 'USD' ? '$' : ''}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur && cur !== 'USD' ? ' ' + cur : ''}`;
  const cl = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const days = [...new Set(D.t.map((x) => x[0]))].sort();
  const di = Object.fromEntries(days.map((d, i) => [d, i]));
  const chips = [...box.querySelectorAll('.mkx-chip')];
  const svg = box.querySelector('svg'), nums = box.querySelector('.mkx-nums'), reset = box.querySelector('[data-mkx-reset]');
  const ax = document.createElement('div'); ax.className = 'mkx-ax'; box.querySelector('.mkx-chart').after(ax);
  const W = 800, H = 220, P = 10;

  function stats(list) {
    let net = 0, w = 0, gw = 0, gl = 0, peak = 0, dd = 0, c = 0;
    list.forEach((x) => { net += x[2]; if (x[2] > 0) { w++; gw += x[2]; } else if (x[2] < 0) gl -= x[2]; c += x[2]; peak = Math.max(peak, c); dd = Math.max(dd, peak - c); });
    return { net, n: list.length, win: list.length ? Math.round((w / list.length) * 100) : 0, pf: gl ? gw / gl : null, dd };
  }
  function curve(list) {
    const per = new Array(days.length).fill(0);
    list.forEach((x) => { per[di[x[0]]] += x[2]; });
    let c = 0; return [0, ...per.map((v) => (c += v))];
  }
  function draw() {
    const keep = new Set(chips.filter((c) => c.getAttribute('aria-pressed') === 'true').map((c) => c.dataset.k));
    const allL = D.t, kept = D.t.filter((x) => keep.has(x[1]));
    const a = curve(allL), k = curve(kept);
    const lo = Math.min(0, ...a, ...k), hi = Math.max(0, ...a, ...k), sp = hi - lo || 1;
    const X = (i) => P + (i / Math.max(1, a.length - 1)) * (W - 2 * P), Y = (v) => H - P - ((v - lo) / sp) * (H - 2 * P);
    const path = (l) => l.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('');
    const same = keep.size === chips.length;
    svg.innerHTML = `<line x1="${P}" x2="${W - P}" y1="${Y(0)}" y2="${Y(0)}" class="z"/>`
      + `<path d="${path(k)}L${X(k.length - 1)},${Y(0)}L${X(0)},${Y(0)}Z" class="ka"/>`
      + (same ? '' : `<path d="${path(a)}" class="al"/>`)
      + `<path d="${path(k)}" class="kl" />`
      + `<circle cx="${X(k.length - 1)}" cy="${Y(k[k.length - 1])}" r="4" class="kd"/>`;
    const S = stats(kept), A = stats(allL), diff = S.net - A.net;
    const tile = (l, v, sub) => `<div><small>${l}</small><b>${v}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
    nums.innerHTML = tile('Net', `<em class="${cl(S.net)}">${fmt(S.net)}</em>`, same ? '' : `real <em class="${cl(A.net)}">${fmt(A.net)}</em>`)
      + tile('Trades', S.n, same ? '' : `of ${A.n}`)
      + tile('Win rate', `${S.win}%`, same ? '' : `real ${A.win}%`)
      + tile('Profit factor', S.pf === null ? '—' : S.pf.toFixed(2), same ? '' : `real ${A.pf === null ? '—' : A.pf.toFixed(2)}`)
      + tile('Deepest dip', `<em class="neg">${S.dd ? fmt(-S.dd) : '—'}</em>`, same ? '' : `real ${A.dd ? fmt(-A.dd) : '—'}`)
      + (same ? '' : tile('Difference', `<em class="${cl(diff)}">${fmt(diff)}</em>`, diff >= 0 ? 'better' : 'worse'));
    reset.hidden = same;
    const dd = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    ax.innerHTML = days.length ? `<span>${dd(days[0])}</span><span>top ${fmt(hi)}${lo < 0 ? ` · low ${fmt(lo)}` : ''}</span><span>${dd(days[days.length - 1])}</span>` : '';
  }
  chips.forEach((c) => c.addEventListener('click', () => {
    c.setAttribute('aria-pressed', String(c.getAttribute('aria-pressed') !== 'true'));
    if (!chips.some((x) => x.getAttribute('aria-pressed') === 'true')) chips.forEach((x) => x.setAttribute('aria-pressed', 'true'));
    draw();
  }));
  reset.addEventListener('click', () => { chips.forEach((x) => x.setAttribute('aria-pressed', 'true')); draw(); });
  draw();
})();
