// Accounts column: drag the open accounts' cards to re-order them, or drop them into a group
// (Live, Evals, Funded, Futures, CFD, Strategy tester). Empty groups show as drop zones while dragging.
// Saves with POST /journal/accounts/order. Group headers fold (remembered per browser, localStorage acctGrpFold).
(function () {
  var rail = document.querySelector('aside.acct-rail');
  if (!rail || rail.__ao) return;
  rail.__ao = 1;
  var root = document.documentElement, K = 'acctGrpFold', drag = null, ph = null;
  var fold = {}; try { fold = JSON.parse(localStorage.getItem(K) || '{}') || {}; } catch (e) {}

  function groups() { return [].slice.call(rail.querySelectorAll('.ar-g')); }
  function count() {
    groups().forEach(function (g) {
      var n = g.querySelectorAll('.ar-cw[data-num]').length, s = g.querySelector('.ar-gh small');
      if (s) s.textContent = n;
      g.classList.toggle('ar-g0', !n);
    });
  }
  function save() {
    var order = [];
    rail.querySelectorAll('.ar-g').forEach(function (g) {
      g.querySelectorAll('.ar-cw[data-num]').forEach(function (c) { order.push({ num: c.getAttribute('data-num'), grp: g.getAttribute('data-g') || '' }); });
    });
    try {
      fetch('/journal/accounts/order', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ order: order }) }).catch(function () {});
    } catch (e) {}
  }

  // fold / unfold a group
  groups().forEach(function (g) {
    var k = g.getAttribute('data-g'), h = g.querySelector('.ar-gh');
    if (!h) return;
    if (fold[k]) { g.classList.add('fold'); h.setAttribute('aria-expanded', 'false'); }
    h.addEventListener('click', function () {
      var f = !g.classList.contains('fold');
      g.classList.toggle('fold', f); h.setAttribute('aria-expanded', f ? 'false' : 'true');
      fold[k] = f ? 1 : 0; try { localStorage.setItem(K, JSON.stringify(fold)); } catch (e) {}
    });
  });

  rail.addEventListener('dragstart', function (e) {
    var c = e.target.closest && e.target.closest('.ar-cw[data-num]');
    if (!c) return;
    drag = c;
    try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.getAttribute('data-num')); } catch (x) {}
    ph = document.createElement('div'); ph.className = 'ar-ph'; ph.style.height = c.offsetHeight + 'px';
    setTimeout(function () { if (drag) { c.classList.add('ar-drag'); root.classList.add('ar-dragging'); } }, 0);
  });
  rail.addEventListener('dragover', function (e) {
    if (!drag) return;
    var g = e.target.closest && e.target.closest('.ar-g');
    if (!g) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'move'; } catch (x) {}
    if (g.classList.contains('fold')) { g.classList.remove('fold'); }
    var list = g.querySelector('.ar-gl'), cards = [].slice.call(list.querySelectorAll('.ar-cw[data-num]')).filter(function (c) { return c !== drag; });
    var before = null;
    for (var i = 0; i < cards.length; i++) { var r = cards[i].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { before = cards[i]; break; } }
    if (before) list.insertBefore(ph, before); else list.appendChild(ph);
  });
  function end(dropped) {
    if (!drag) return;
    if (dropped && ph && ph.parentNode) { ph.parentNode.insertBefore(drag, ph); }
    if (ph && ph.parentNode) ph.parentNode.removeChild(ph);
    drag.classList.remove('ar-drag'); root.classList.remove('ar-dragging');
    drag = null; ph = null;
    count();
    if (dropped) save();
  }
  rail.addEventListener('drop', function (e) { if (!drag) return; e.preventDefault(); end(true); });
  document.addEventListener('dragend', function () { end(false); });
})();
