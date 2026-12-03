// Trader DNA: one question per screen on the test, number count-ups, focus a student on the journey chart.
(function () {
  // ---------- the test: one question at a time, auto-next on answer ----------
  var box = document.querySelector('[data-dn-test]');
  if (box) {
    var qs = [].slice.call(box.querySelectorAll('.dn-q'));
    var bar = box.querySelector('.dn-prog i'), cnt = box.querySelector('[data-dn-count-q]');
    var back = box.querySelector('[data-dn-back]');
    var i = 0;
    box.classList.add('js');
    var show = function (n) {
      i = Math.max(0, Math.min(qs.length - 1, n));
      qs.forEach(function (q, k) { q.classList.toggle('cur', k === i); });
      bar.style.width = ((i + 1) / qs.length * 100) + '%';
      if (cnt) cnt.textContent = 'Question ' + (i + 1) + ' of ' + qs.length;
      var answered = qs.every(function (q) { return q.querySelector('input:checked'); });
      box.classList.toggle('end', i === qs.length - 1 && answered);
      back.disabled = i === 0;
    };
    qs.forEach(function (q, k) {
      q.addEventListener('change', function () {
        if (k < qs.length - 1) setTimeout(function () { show(k + 1); }, 260);
        else show(k);
      });
    });
    back.addEventListener('click', function () { show(i - 1); });
    show(0);
  }

  // ---------- count numbers up when they come into view ----------
  var nums = [].slice.call(document.querySelectorAll('[data-dn-count]'));
  var run = function (el) {
    var to = Number(el.getAttribute('data-dn-count')) || 0, suf = /%$/.test(el.textContent) ? '%' : '', t0 = null;
    var step = function (t) { t0 = t0 || t; var p = Math.min(1, (t - t0) / 700); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))) + suf; if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { run(e.target); io.unobserve(e.target); } }); });
    nums.forEach(function (n) { io.observe(n); });
  }

  // ---------- journey chart: tap a name to focus that student ----------
  var chart = document.querySelector('.dn-chart');
  var who = [].slice.call(document.querySelectorAll('.dn-who button'));
  who.forEach(function (b) {
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', function () {
      var on = b.getAttribute('aria-pressed') !== 'true';
      who.forEach(function (x) { x.setAttribute('aria-pressed', 'false'); });
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      chart.classList.toggle('focus', on);
      [].forEach.call(chart.querySelectorAll('.dn-line'), function (g) { g.classList.toggle('on', on && g.getAttribute('data-who') === b.getAttribute('data-who')); });
    });
  });

  // ---------- identity card: colour bars grow in ----------
  var idc = document.querySelector('.dn-idc');
  if (idc) requestAnimationFrame(function () { setTimeout(function () { idc.classList.add('in'); }, 120); });

  // ---------- the mirror: "the ride", total R day by day; off-style days dashed red ----------
  var rs = document.querySelector('[data-dn-ride]'), rd = document.querySelector('[data-dn-ride-data]');
  if (rs && rd) {
    var R = JSON.parse(rd.textContent), D = R.days, info = document.querySelector('[data-dn-info]');
    var mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    var nice = function (d) { return mon[+d.slice(5, 7) - 1] + ' ' + (+d.slice(8, 10)); };
    var fr = function (v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1) + 'R'; };
    var draw = function () {
      var W = Math.max(300, rs.clientWidth || 800), H = 230, nar = W < 600, c = 0;
      var pts = D.map(function (d) { c += d[2]; return c; });
      var mn = Math.min.apply(null, [0].concat(pts)), mx = Math.max.apply(null, [0].concat(pts)); if (mx === mn) mx = mn + 1;
      var X = function (i) { return 18 + i * ((W - 36) / Math.max(1, D.length - 1)); }, Y = function (v) { return 196 - (v - mn) / (mx - mn) * 166; };
      var seg = '';
      for (var i = 1; i < D.length; i++) {
        var off = !D[i][4];
        seg += '<line class="seg' + (off ? ' off' : '') + '" x1="' + X(i - 1).toFixed(1) + '" y1="' + Y(pts[i - 1]).toFixed(1) + '" x2="' + X(i).toFixed(1) + '" y2="' + Y(pts[i]).toFixed(1) + '" style="transition-delay:' + (i * 0.05).toFixed(2) + 's"/>';
      }
      var area = 'M' + X(0) + ' ' + Y(mn) + ' ' + pts.map(function (v, i) { return 'L' + X(i).toFixed(1) + ' ' + Y(v).toFixed(1); }).join(' ') + ' L' + X(D.length - 1) + ' ' + Y(mn) + 'Z';
      rs.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      rs.innerHTML = '<defs><linearGradient id="dnRa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5a1f" stop-opacity=".22"/><stop offset="1" stop-color="#ff5a1f" stop-opacity="0"/></linearGradient></defs>' +
        '<line class="z" x1="0" x2="' + W + '" y1="' + Y(0).toFixed(1) + '" y2="' + Y(0).toFixed(1) + '"/><path d="' + area + '" fill="url(#dnRa)"/>' + seg +
        D.map(function (d, i) {
          var off = !d[4];
          return '<g>' + (off && !nar ? '<text x="' + X(i).toFixed(1) + '" y="' + (Y(pts[i]) - 14).toFixed(1) + '" text-anchor="middle" class="lb">' + (R.names[d[1]] || d[1]).toLowerCase() + '</text>' : '') +
            '<circle class="dot' + (off ? ' off' : '') + '" tabindex="0" data-i="' + i + '" cx="' + X(i).toFixed(1) + '" cy="' + Y(pts[i]).toFixed(1) + '" r="' + (off ? 7 : 5) + '"/>' +
            '<text x="' + X(i).toFixed(1) + '" y="226" text-anchor="middle" class="dt">' + (nar && i % 2 ? '' : +d[0].slice(8, 10)) + '</text></g>';
        }).join('');
      requestAnimationFrame(function () { rs.classList.add('in'); });
      [].forEach.call(rs.querySelectorAll('.dot'), function (dot) {
        var show = function () {
          var d = D[+dot.getAttribute('data-i')];
          info.innerHTML = '<b>' + nice(d[0]) + '</b> · ' + (d[4] ? 'You traded as <b>' + R.name + '</b>' : 'Too many <b>' + (R.names[d[1]] || d[1]).toLowerCase() + '</b> trades. Not your style') +
            ' · ' + d[3] + ' trade' + (d[3] > 1 ? 's' : '') + ' · <span class="' + (d[2] > 0 ? 'pos' : d[2] < 0 ? 'neg' : '') + '">' + fr(d[2]) + '</span>' +
            ' · <a href="/journal/day?d=' + d[0] + '">Open in Planner ›</a>';
        };
        dot.addEventListener('click', show); dot.addEventListener('focus', show);
      });
    };
    draw();
    var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { rs.classList.remove('in'); draw(); }, 200); });
  }
})();
