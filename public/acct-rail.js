// Accounts rail (PC, middle column >= 1100px): the accounts from src/journal.js railHtml as a left column with
// small details, like a desk of accounts. A switch goes through the dial (.accts, public/acct-dial.js) so the page
// swaps in place. Also adds a small ⌄ next to the big P&L label: a menu of the accounts (phones too).
// Hide with « (localStorage acctRail = 0); "Accounts »" brings it back.
(function () {
  var root = document.documentElement, K = 'acctRail';
  var rail = document.querySelector('aside.acct-rail');
  if (!rail || rail.__ar) return;
  rail.__ar = 1;
  var main = rail.closest('main') || rail.parentNode;
  var want = function () { try { return localStorage.getItem(K) !== '0'; } catch (e) { return true; } };
  var wide = function () { return (main.clientWidth || innerWidth) >= 1100; };
  if (main.firstElementChild !== rail) main.insertBefore(rail, main.firstElementChild);
  var open = document.createElement('button');
  open.type = 'button'; open.className = 'ar-open'; open.innerHTML = 'Accounts <span aria-hidden="true">»</span>';
  open.title = 'Show your accounts column';
  main.insertBefore(open, rail.nextSibling);

  function fit() {
    var w = wide(), on = w && want();
    rail.hidden = !on; open.hidden = !(w && !want());
    root.classList.toggle('has-rail', on); root.classList.toggle('ar-closed', w && !want());
  }
  rail.querySelector('.ar-x').onclick = function () { try { localStorage.setItem(K, '0'); } catch (e) {} fit(); };
  open.onclick = function () { try { localStorage.removeItem(K); } catch (e) {} fit(); };
  fit();
  addEventListener('resize', fit);

  function cards() { return [].slice.call(rail.querySelectorAll('a.ar-c')); }
  function go(href, e) {
    var bar = document.querySelector('.accts.ad');
    if (bar && bar.__go && bar.__go(href)) { if (e) e.preventDefault(); mark(href); return; }
    if (!e) location.href = href;   // a menu item: plain page load
  }
  function mark(href) {
    cards().forEach(function (c) { c.classList.toggle('on', c.getAttribute('href') === href); });
    var c = rail.querySelector('a.ar-c.on'); if (c && c.closest('details')) c.closest('details').open = true;
    pick();
  }
  cards().forEach(function (c) { c.addEventListener('click', function (e) { go(c.getAttribute('href'), e); }); });
  document.addEventListener('acct:switch', function (e) { mark(e.detail.href); });

  // ---------- edit panel: name, icon, prop rules ----------
  var tpl = rail.querySelector('template.ar-edit-t'), ed = null;
  function closeEd() { if (ed) { ed.parentNode.remove(); ed = null; } }
  rail.addEventListener('click', function (e) {
    var b = e.target.closest('.ar-ed'); if (!b || !tpl) return;
    e.preventDefault(); closeEd();
    var d = JSON.parse(b.getAttribute('data-ed'));
    var wrap = document.createElement('div'); wrap.className = 'ar-edit-bg';
    wrap.appendChild(tpl.content.cloneNode(true)); document.body.appendChild(wrap);
    ed = wrap.querySelector('form');
    var f = ed.elements, icon = d.icon || '';
    ed.querySelector('.are-sub').textContent = d.name;
    f.nick.value = d.nick || ''; f.nick.placeholder = d.name; if (f.grp) f.grp.value = d.grp || '';
    ['firm', 'start', 'target', 'daily', 'max', 'cons'].forEach(function (k) { f[k].value = d[k] || ''; });
    var rules = ed.querySelector('.are-rules');
    if (!d.live) { rules.disabled = true; rules.classList.add('off'); ed.querySelector('.are-no').hidden = false; }
    function mark() { ed.querySelectorAll('.aip').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-icon') === icon); }); }
    mark();
    ed.addEventListener('click', function (ev) {
      var x = ev.target.closest('.aip'); if (x) { icon = x.getAttribute('data-icon'); mark(); }
      if (ev.target.closest('.are-x, .are-c')) closeEd();
    });
    f.firm.addEventListener('change', function () { var o = f.firm.selectedOptions[0]; if (!o || !o.dataset.daily) return; f.daily.value = o.dataset.daily; f.max.value = o.dataset.max; f.target.value = o.dataset.target; });
    wrap.addEventListener('mousedown', function (ev) { if (ev.target === wrap) closeEd(); });
    ed.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var btn = ed.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Saving…';
      var body = { nick: f.nick.value, icon: icon, grp: f.grp ? f.grp.value : '', rules: d.live ? 1 : 0 };
      ['firm', 'start', 'target', 'daily', 'max', 'cons'].forEach(function (k) { body[k] = f[k].value; });
      fetch('/journal/accounts/' + encodeURIComponent(d.acct) + '/meta', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json(); }).then(function (j) { if (!j.ok) throw j; location.reload(); })
        .catch(function (j) { btn.disabled = false; btn.textContent = (j && j.error) || 'Could not save, try again'; });
    });
    setTimeout(function () { f.nick.focus(); }, 30);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeEd(); });

  // ---------- ⌄ next to the big P&L ----------
  var menu = null;
  function close() { if (menu) { menu.remove(); menu = null; } document.querySelectorAll('.ar-pick[aria-expanded="true"]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); }); }
  function curName() {
    var c = rail.querySelector('a.ar-c.on .ar-n');
    return c ? c.innerHTML : 'All accounts';
  }
  function pick() {
    if (cards().length < 2) return;
    var lbl = main.querySelector('.ov-hero .ov-lbl, .ov-lbl');
    if (!lbl) return;
    var b = lbl.querySelector('.ar-pick');
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'ar-pick';
      b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false');
      b.title = 'Change account';
      lbl.appendChild(b);
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (menu) { close(); return; }
        menu = document.createElement('div'); menu.className = 'ar-menu'; menu.setAttribute('role', 'menu');
        cards().forEach(function (c) {
          var a = document.createElement('a'); a.href = c.getAttribute('href'); a.setAttribute('role', 'menuitem');
          a.className = c.classList.contains('on') ? 'on' : '';
          a.innerHTML = c.querySelector('.ar-t').innerHTML;
          a.addEventListener('click', function (ev) { ev.preventDefault(); close(); go(a.getAttribute('href')); });
          menu.appendChild(a);
        });
        var r = b.getBoundingClientRect();
        menu.style.left = Math.max(10, Math.min(innerWidth - 300, r.left + r.width / 2 - 140)) + 'px';
        menu.style.top = (r.bottom + 8) + 'px';
        document.body.appendChild(menu); b.setAttribute('aria-expanded', 'true');
      });
    }
    b.innerHTML = '<span class="ar-pn">' + curName() + '</span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  }
  document.addEventListener('click', function (e) { if (menu && !menu.contains(e.target)) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  addEventListener('scroll', close, { passive: true });
  pick();
  // the hero is redrawn when an account swaps in: put the ⌄ back
  if (window.MutationObserver) { var t = null; new MutationObserver(function () { clearTimeout(t); t = setTimeout(pick, 60); }).observe(main, { childList: true }); }
})();
