// Compass Scorecard: the calendar (public/pnlcal.js) says which period is in view (pc:range); this shows that
// period's signals in the list, its totals, the breakdowns, and fills the "pin a lesson" form with the period.
(function () {
  var box = document.querySelector('.pc'), list = document.getElementById('csList');
  if (!box || !list) return;
  var range = null, ses = 'All';
  var rx = function (v) { return (v < 0 ? '−' : '+') + Math.abs(v).toFixed(1) + 'R'; };
  var cls = function (v) { return v > 0 ? 'pos' : v < 0 ? 'neg' : ''; };
  function bars(el, groups) {
    var mx = 1; groups.forEach(function (g) { mx = Math.max(mx, Math.abs(g[1])); });
    el.innerHTML = groups.length ? groups.map(function (g) {
      var w = Math.abs(g[1]) / mx * 50;
      return '<div class="cps-bar"><span>' + g[0] + '<small>' + g[2] + '</small></span><span class="t"><i class="' + (g[1] < 0 ? 'dn' : '') + '" style="left:' + (g[1] < 0 ? 50 - w : 50) + '%;width:' + w + '%"></i></span><b class="' + cls(g[1]) + '">' + rx(g[1]) + '</b></div>';
    }).join('') : '<p class="muted small">No signals in this period.</p>';
  }
  function by(rows, key) {
    var o = {}; rows.forEach(function (r) { var k = r.dataset[key] || '–'; if (key === 'lv' && /^nPOC/.test(k)) k = 'Naked POC'; if (key === 'dir') k = k === 'SELL' ? 'Short' : 'Long'; (o[k] = o[k] || [k, 0, 0])[1] += +r.dataset.r; o[k][2]++; });
    return Object.keys(o).map(function (k) { return o[k]; }).sort(function (a, b) { return b[1] - a[1]; });
  }
  function show() {
    var shown = [], days = list.querySelectorAll('.cps-day');
    days.forEach(function (d) {
      var inR = !range || (d.dataset.d >= range.from && d.dataset.d <= range.to), any = false;
      d.querySelectorAll('.tl-row').forEach(function (r) { var ok = inR && (ses === 'All' || r.dataset.ses === ses); r.hidden = !ok; if (ok) { any = true; shown.push(r); } });
      d.hidden = !any;
    });
    var net = 0, w = 0; shown.forEach(function (r) { net += +r.dataset.r; if (+r.dataset.r > 0) w++; });
    var lab = range ? range.label : 'All signals';
    document.getElementById('cpsTitle').textContent = 'Signals · ' + lab + (ses !== 'All' ? ' · ' + ses : '');
    document.getElementById('csSum').innerHTML = shown.length ? '<b class="' + cls(net) + '">' + rx(net) + '</b> · ' + shown.length + ' signal' + (shown.length > 1 ? 's' : '') + ' · win rate ' + Math.round(w / shown.length * 100) + '%' : '';
    document.querySelector('.cps-none').hidden = shown.length > 0;
    document.querySelectorAll('.cps-per').forEach(function (e) { e.textContent = lab; });
    bars(document.getElementById('csLvl'), by(shown, 'lv'));
    bars(document.getElementById('csSes'), by(shown, 'ses'));
    bars(document.getElementById('csDir'), by(shown, 'dir').concat(by(shown, 'mode')));
    if (document.getElementById('csWall')) bars(document.getElementById('csWall'), by(shown, 'wall'));
    var all = [].slice.call(list.querySelectorAll('.tl-row')), ver = by(all, 'v').map(function (g) { return ['Rules v' + g[0], g[1] / g[2], g[2]]; });
    var ve = document.getElementById('csVer'); if (ve) { bars(ve, ver); ve.insertAdjacentHTML('beforeend', '<p class="muted small">Average per signal, all periods.</p>'); }
    var lp = document.getElementById('csLessonP'), lr = document.getElementById('csLessonR'), lb = document.getElementById('csLessonB');
    if (lp) { lp.value = lab; lr.value = shown.length ? net.toFixed(1) : ''; lb.textContent = 'Pin to ' + lab; }
  }
  box.addEventListener('pc:range', function (e) { range = e.detail; show(); });
  document.querySelector('.cps-seg').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ses]'); if (!b) return; ses = b.dataset.ses;
    this.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); show();
  });
  show();
})();
