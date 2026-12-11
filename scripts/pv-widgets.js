// Live preview only (scripts/snap-preview.js inlines this): the frozen page has no side.js, so this gives the side
// columns their widget editing back: dots, Edit, × to take a widget off, + Add widget, drag between columns and pages.
(function () {
  var h = document.documentElement, g = document.querySelector('.sc-pgr');
  var park = document.querySelector('.sc-park'); if (!park) { park = document.createElement('div'); park.className = 'sc-park'; park.hidden = true; document.body.appendChild(park); }
  var NAMES = { accounts: 'Accounts', focus: 'Today’s goal & notes', sessions: 'Sessions', quote: 'Today’s thought', gallery: 'My gallery', garage: 'Garage', last: 'Last session', watch: 'Watch out today' };
  var ps = g && g.querySelector('.sc-pages'), ds = function () { return g ? [].slice.call(g.querySelectorAll('.sc-dots button[data-i]')) : []; };
  function mk() { if (!ps) return; var i = Math.round(ps.scrollLeft / Math.max(1, ps.clientWidth)); ds().forEach(function (b, k) { b.classList.toggle('on', k === i); }); }
  if (ps) { ps.addEventListener('scroll', function () { setTimeout(mk, 60); }); mk(); }
  function cols() { return [].slice.call(document.querySelectorAll(g ? '.sc-pgr .sc-col' : 'body > .sc-col')); }
  function mark() { cols().forEach(function (c) { c.classList.toggle('sc-empty', !c.querySelector(':scope > [data-w]:not([hidden])')); }); }
  function edit(on) {
    h.classList.toggle('sc-edit', on);
    document.querySelectorAll('.sc-wed').forEach(function (b) { b.textContent = on ? 'Done' : 'Edit'; b.setAttribute('aria-pressed', String(on)); });
    document.querySelectorAll('.sc-col > [data-w]').forEach(function (c) {
      var x = c.querySelector(':scope > .sc-wx');
      if (on) { c.setAttribute('draggable', 'true'); if (!x) { x = document.createElement('button'); x.type = 'button'; x.className = 'sc-wx'; x.textContent = '×'; c.appendChild(x); } }
      else { c.removeAttribute('draggable'); if (x) x.remove(); }
    });
    closePick(); mark();
  }
  var pop = null;
  function closePick() { if (pop) { pop.remove(); pop = null; } }
  function pick(col, btn) {
    closePick();
    pop = document.createElement('div'); pop.className = 'sc-wpick';
    pop.innerHTML = '<div class="sc-wpt">Add a widget</div>' + Object.keys(NAMES).map(function (id) {
      var n = document.querySelector('.sc-col > [data-w="' + id + '"], .sc-park > [data-w="' + id + '"]'); if (!n) return '';
      var here = n.parentNode === col, off = n.parentNode === park;
      return '<button type="button" data-id="' + id + '"' + (here ? ' disabled' : '') + '><b>' + NAMES[id] + '</b><small>' + (off ? 'Not on screen' : 'In another column') + '</small><em>' + (here ? 'Here' : off ? 'Add' : 'Move here') + '</em></button>';
    }).join('');
    document.body.appendChild(pop);
    var r = btn.getBoundingClientRect(), ph = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left)) + 'px';
    pop.style.top = (r.bottom + 6 + ph > innerHeight - 8 ? Math.max(8, r.top - 6 - ph) : r.bottom + 6) + 'px';
    pop.onclick = function (e) {
      e.stopPropagation(); var b = e.target.closest('button[data-id]'); if (!b || b.disabled) return;
      var n = document.querySelector('[data-w="' + b.getAttribute('data-id') + '"]'); col.insertBefore(n, col.querySelector(':scope > .sc-wadd'));
      closePick(); edit(true);
    };
  }
  document.addEventListener('pointerdown', function (e) {
    var x = e.target.closest && e.target.closest('.sc-wx'); if (!x) return;
    e.preventDefault(); e.stopPropagation(); var w = x.parentNode; x.remove(); park.appendChild(w); mark();
  }, true);
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('.sc-wed')) { edit(!h.classList.contains('sc-edit')); return; }
    if (t.closest('.sc-wx')) { e.preventDefault(); return; }
    var a = t.closest('.sc-wadd'); if (a) { e.stopPropagation(); if (pop) closePick(); else pick(a.parentNode, a); return; }
    var d = t.closest('.sc-dots button[data-i]'); if (d && ps) { ps.scrollTo({ left: ds().indexOf(d) * ps.clientWidth, behavior: 'smooth' }); return; }
    if (pop && !t.closest('.sc-wpick')) closePick();
  }, true);
  var dr = null, ph = null, ft = 0;
  document.addEventListener('dragstart', function (e) {
    var c = e.target.closest && e.target.closest('.sc-col > [data-w]'); if (!c || !h.classList.contains('sc-edit')) return;
    dr = c; ph = document.createElement('div'); ph.className = 'sc-wph'; ph.style.height = Math.min(220, c.offsetHeight) + 'px';
    try { e.dataTransfer.setData('text/plain', 'w'); } catch (x) {}
    setTimeout(function () { if (dr) c.classList.add('sc-wdrag'); }, 0);
  });
  document.addEventListener('dragover', function (e) {
    if (!dr) return;
    var d = e.target.closest && e.target.closest('.sc-dots button[data-i]');
    if (d && ps) { e.preventDefault(); if (!ft) ft = setTimeout(function () { ft = 0; ps.scrollTo({ left: ds().indexOf(d) * ps.clientWidth, behavior: 'smooth' }); }, 350); return; }
    var col = e.target.closest && e.target.closest('.sc-col'); if (!col || cols().indexOf(col) < 0) return;
    e.preventDefault();
    var cs = [].slice.call(col.querySelectorAll(':scope > [data-w]')).filter(function (c) { return c !== dr; }), bf = col.querySelector(':scope > .sc-wadd');
    for (var i = 0; i < cs.length; i++) { var r = cs[i].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { bf = cs[i]; break; } }
    col.insertBefore(ph, bf);
  });
  document.addEventListener('drop', function (e) {
    if (!dr) return; e.preventDefault();
    var d = e.target.closest && e.target.closest('.sc-dots button[data-i]');
    if (d) { var col = cols()[ds().indexOf(d)]; if (col) col.insertBefore(dr, col.querySelector(':scope > .sc-wadd')); }
    else if (ph.parentNode) ph.parentNode.insertBefore(dr, ph);
    end();
  });
  function end() { clearTimeout(ft); ft = 0; if (!dr) return; if (ph && ph.parentNode) ph.parentNode.removeChild(ph); dr.classList.remove('sc-wdrag'); dr = null; ph = null; mark(); }
  document.addEventListener('dragend', end);
  addEventListener('keydown', function (e) { if (e.key === 'Escape') { if (pop) closePick(); else edit(false); } });
  mark();
})();
