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
})();
