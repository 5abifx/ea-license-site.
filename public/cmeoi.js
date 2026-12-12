// Desk "Where big money stepped in" chart (src/cmeoi.js): daily candles, volume bars, open interest line.
// Days when volume and open interest both rose glow orange (candle and bar). Hover or tap a candle: a small card
// beside the cursor says what that day means. Market chips switch the panel.
// Owner's "Send CME data" bookmark lands here with #cmedata=... : save it with the owner's login, then reload.
(function () {
  function go() {
  var h = location.hash, form = document.querySelector('.bm-paste form[action="/journal/desk/cme-paste"]');
  if (h.indexOf('#cmedata=') !== 0 || !form || window.__cmeSent) return; window.__cmeSent = 1;
  var data = decodeURIComponent(h.slice(9)); history.replaceState(null, '', location.pathname + '#bigmoney');
  var note = document.createElement('p'); note.className = 'small muted'; note.textContent = 'Saving CME data...'; form.parentNode.insertBefore(note, form);
  fetch('/journal/desk/cme-paste', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ prod: '', rows: data }) })
    .then(function (r) { return r.text(); })
    .then(function (t) { var m = t.match(/Saved \d+ days?/); note.textContent = m ? m[0] + ' of CME data. Reloading...' : 'CME data was not saved. Paste it below (it is on your clipboard).'; if (m) setTimeout(function () { location.href = '/journal/desk?cme=' + Date.now() + '#bigmoney'; }, 900); })
    .catch(function () { note.textContent = 'CME data was not saved. Paste it below (it is on your clipboard).'; });
  }
  go(); setTimeout(go, 400);
  if (!window.__cmeHook) { window.__cmeHook = 1; addEventListener('hashchange', go); document.addEventListener('swap:shown', function () { setTimeout(go, 50); }); }
})();
(function () {
  var box = document.getElementById('bigmoney'); if (!box || box.dataset.on) return; box.dataset.on = '1';
  var f = function (n) { return n == null ? '–' : Math.round(n).toLocaleString('en-US'); };
  var sg = function (n) { return (n > 0 ? '+' : n < 0 ? '−' : '') + f(Math.abs(n)); };
  var day = function (d) { return new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' }); };
  var READ = [['Price down, open interest down', 'Buyers giving up', 'Long exit. Often ends a drop.', 'neg'], ['Price up, open interest down', 'Sellers closing out', 'Short covering. Can fade fast.', 'pos'],
    ['Price down, open interest up', 'New sellers coming in', 'Strong selling. Watch for a low that holds.', 'neg'], ['Price up, open interest up', 'New buyers coming in', 'Strong move, trust it more.', 'pos']];
  function chart(p) {
    var svg = p.querySelector('.bm-svg'), tip = p.querySelector('.bm-tip'), raw = p.querySelector('.bm-data'); if (!svg || !raw) return;
    var D = JSON.parse(raw.textContent).map(function (a) { return { d: a[0], o: a[1], h: a[2], l: a[3], c: a[4], v: a[5], oi: a[6], dv: a[7], doi: a[8], both: !!a[9], pu: !!a[10] }; });
    var hasP = D.some(function (x) { return x.h != null; });
    function draw() {
      var W = svg.clientWidth; if (!W) return;
      var H = svg.clientHeight || 300, pl = 4, pr = 60, top = 12, vh = Math.round(H * .24), vt = H - 22 - vh, ph = hasP ? vt - 30 - top : 0, n = D.length, bw = (W - pl - pr) / n;
      var hs = D.filter(function (x) { return x.h != null; }), hi = Math.max.apply(0, hs.map(function (x) { return x.h; })), lo = Math.min.apply(0, hs.map(function (x) { return x.l; }));
      var pad = (hi - lo) * .04 || 1; hi += pad; lo -= pad;
      var py = function (v) { return top + (hi - v) / (hi - lo) * ph; };
      var vm = Math.max.apply(0, D.map(function (x) { return x.v; })), vy = function (v) { return vt + vh - v / vm * vh; };
      var om = Math.max.apply(0, D.map(function (x) { return x.oi; })), on = Math.min.apply(0, D.map(function (x) { return x.oi; })), og = (om - on) * .25 || 1;
      var oy = function (o) { return vt + vh - (o - on + og) / (om - on + og) * vh; };
      var glow = function (id, col) { return '<filter id="' + id + '" x="-200%" y="-50%" width="500%" height="200%"><feGaussianBlur stdDeviation="4.5" result="b"/><feFlood flood-color="' + col + '" flood-opacity=".95"/><feComposite in2="b" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>'; };
      var s = '<defs>' + glow('bmgl', '#ff5a1f') + glow('bmgu', '#26c6a0') + glow('bmgd', '#f0464b')
        + '<linearGradient id="bmu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3fe0b8"/><stop offset="1" stop-color="#1c9e80"/></linearGradient>'
        + '<linearGradient id="bmd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff6a6e"/><stop offset="1" stop-color="#c7383d"/></linearGradient>'
        + '<linearGradient id="bmv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4a52"/><stop offset="1" stop-color="#26262b"/></linearGradient>'
        + '<linearGradient id="bmo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff7a3d"/><stop offset="1" stop-color="#c2410c"/></linearGradient>'
        + '<linearGradient id="bma" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#26c6a0" stop-opacity=".1"/><stop offset="1" stop-color="#26c6a0" stop-opacity="0"/></linearGradient></defs>';
      if (hasP) [0, .25, .5, .75, 1].forEach(function (t) { var v = lo + (hi - lo) * t; s += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + py(v) + '" y2="' + py(v) + '" stroke="rgba(255,255,255,.035)"/><text x="' + (W - pr + 8) + '" y="' + (py(v) + 4) + '" fill="#6a6a74" font-size="11">' + f(v) + '</text>'; });
      var pts = D.map(function (x, i) { return (pl + bw * i + bw / 2) + ',' + oy(x.oi); });
      s += '<polygon points="' + (pl + bw / 2) + ',' + (vt + vh) + ' ' + pts.join(' ') + ' ' + (pl + bw * (n - 1) + bw / 2) + ',' + (vt + vh) + '" fill="url(#bma)"/>';
      var step = Math.ceil(n / Math.max(3, W / 72));
      D.forEach(function (x, i) {
        var cx = pl + bw * i + bw / 2, w = Math.max(3, bw * .56), g = x.both ? ' filter="url(#bmgl)"' : '';
        if (hasP && x.h != null) {
          var up = x.c >= x.o;   // a "both up" candle glows in its own colour (owner: orange was too much)
          s += '<g' + (x.both ? ' filter="url(#' + (up ? 'bmgu' : 'bmgd') + ')"' : '') + '><line x1="' + cx + '" x2="' + cx + '" y1="' + py(x.h) + '" y2="' + py(x.l) + '" stroke="' + (up ? '#26c6a0' : '#f0464b') + '" stroke-width="1.4"/>'
            + '<rect x="' + (cx - w / 2) + '" y="' + py(Math.max(x.o, x.c)) + '" width="' + w + '" height="' + Math.max(1.5, Math.abs(py(x.o) - py(x.c))) + '" rx="1.5" fill="url(#' + (up ? 'bmu' : 'bmd') + ')"' + (x.both ? ' stroke="' + (up ? '#7ff0d2' : '#ff9a9d') + '" stroke-width="1.2"' : '') + '/></g>';
        }
        s += '<rect x="' + (cx - w / 2) + '" y="' + vy(x.v) + '" width="' + w + '" height="' + (vt + vh - vy(x.v)) + '" rx="2" fill="url(#' + (x.both ? 'bmo' : 'bmv') + ')"' + g + '/>';
        if (i % step === 0) s += '<text x="' + cx + '" y="' + (H - 4) + '" fill="#6a6a74" font-size="11" text-anchor="middle">' + day(x.d) + '</text>';
      });
      s += '<polyline points="' + pts.join(' ') + '" fill="none" stroke="#26c6a0" stroke-width="2" stroke-linejoin="round"/>';
      var L = D[n - 1];
      if (hasP && L.c != null) { var ly = py(L.c); s += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + ly + '" y2="' + ly + '" stroke="#ff5a1f" stroke-dasharray="2 4" opacity=".6"/><rect x="' + (W - pr + 3) + '" y="' + (ly - 10) + '" width="' + (pr - 5) + '" height="20" rx="6" fill="#ff5a1f"/><text x="' + (W - pr / 2 + 1) + '" y="' + (ly + 4) + '" fill="#fff" font-size="11" font-weight="700" text-anchor="middle">' + f(L.c) + '</text>'; }
      s += '<text x="' + (W - pr + 8) + '" y="' + (vt + 4) + '" fill="#6a6a74" font-size="11">Volume</text><text x="' + (W - pr + 8) + '" y="' + (oy(L.oi) + 4) + '" fill="#3fe0b8" font-size="11">OI</text>';
      s += '<line class="bm-xh" x1="0" x2="0" y1="' + top + '" y2="' + (vt + vh) + '" stroke="#fff" stroke-opacity=".12" style="display:none"/>';
      D.forEach(function (x, i) { s += '<rect class="bm-hit" data-i="' + i + '" x="' + (pl + bw * i) + '" y="0" width="' + bw + '" height="' + H + '" fill="transparent"/>'; });
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.innerHTML = s;
    }
    function show(e) {
      var r = e.target.closest && e.target.closest('.bm-hit'), xh = svg.querySelector('.bm-xh');
      if (!r) { tip.hidden = true; if (xh) xh.style.display = 'none'; return; }
      var i = +r.getAttribute('data-i'), x = D[i], c = svg.parentNode.getBoundingClientRect(), rd = READ[(x.pu ? 1 : 0) + (x.doi >= 0 ? 2 : 0)];
      var cx = +r.getAttribute('x') + (+r.getAttribute('width')) / 2; xh.setAttribute('x1', cx); xh.setAttribute('x2', cx); xh.style.display = '';
      var p0 = i ? D[i - 1].c : x.o, ch = x.c != null && p0 != null ? x.c - p0 : null;
      tip.innerHTML = '<div class="t1"><b>' + day(x.d) + '</b>' + (x.both ? '<span class="tg">Volume + OI up</span>' : '') + '</div><div class="g">'
        + (x.c != null ? '<span>Settle</span><b>' + f(x.c) + (ch != null ? ' <span class="' + (ch >= 0 ? 'pos' : 'neg') + '">' + (ch >= 0 ? '▲ ' : '▼ ') + f(Math.abs(ch)) + '</span>' : '') + '</b><span>High / low</span><b>' + f(x.h) + ' / ' + f(x.l) + '</b>' : '')
        + '<span>Volume</span><b>' + f(x.v) + (i ? ' <span class="' + (x.dv >= 0 ? 'pos' : 'neg') + '">' + sg(x.dv) + '</span>' : '') + '</b>'
        + '<span>Open interest</span><b>' + f(x.oi) + (i ? ' <span class="' + (x.doi >= 0 ? 'pos' : 'neg') + '">' + sg(x.doi) + '</span>' : '') + '</b></div>'
        + '<div class="res"><span>' + rd[0] + '</span><b class="' + rd[3] + '">' + rd[1] + '</b><span>' + rd[2] + '</span></div>';
      tip.hidden = false;
      var Lx = e.clientX - c.left + 16; if (Lx + tip.offsetWidth + 8 > c.width) Lx = e.clientX - c.left - tip.offsetWidth - 16;
      Lx = Math.max(8, Math.min(Lx, c.width - tip.offsetWidth - 8));
      tip.style.left = Lx + 'px'; tip.style.top = Math.max(8, Math.min(e.clientY - c.top - 30, c.height - tip.offsetHeight - 8)) + 'px';
    }
    svg.addEventListener('pointermove', show); svg.addEventListener('pointerdown', show);
    svg.addEventListener('pointerleave', function () { tip.hidden = true; var xh = svg.querySelector('.bm-xh'); if (xh) xh.style.display = 'none'; });
    if (window.ResizeObserver) { var ro = new ResizeObserver(draw); ro.observe(svg); } else { draw(); addEventListener('resize', draw); }
  }
  box.querySelectorAll('.bm-p').forEach(function (p) { if (!p.hidden) chart(p); });
  box.addEventListener('click', function (e) {
    var b = e.target.closest('.bm-chips button'); if (!b) return;
    box.querySelectorAll('.bm-chips button').forEach(function (x) { var on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
    box.querySelectorAll('.bm-p').forEach(function (p) { var on = p.getAttribute('data-prod') === b.getAttribute('data-prod'); p.hidden = !on; if (on && !p.dataset.drawn) { p.dataset.drawn = 1; chart(p); } });
    try { localStorage.setItem('bmProd', b.getAttribute('data-prod')); } catch (x) {}
  });
  box.querySelectorAll('.bm-p').forEach(function (p) { if (!p.hidden) p.dataset.drawn = 1; });
  try { var k = localStorage.getItem('bmProd'), b = k && box.querySelector('.bm-chips button[data-prod="' + k + '"]'); if (b && !b.classList.contains('on')) b.click(); } catch (x) {}
})();
