// Journal "By market" pills: pick markets without reloading the page. Fetches the filtered journal and swaps the
// page parts in place (same way as the account dial, public/acct-dial.js), keeps the scroll, no loading screen.
(function () {
  if (window.__mkFilter) return; window.__mkFilter = 1;
  var ONCE = {}; (window.__SWAP_ONCE || []).forEach(function (p) { ONCE[p] = 1; });
  var pth = function (u) { try { return new URL(u, location.href).pathname; } catch (e) { return u; } };
  var want = '';
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('#mk a.mk-pill, #mk a.btn');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    var bar = document.querySelector('.app-body .accts'), end = document.querySelector('[data-live-end]');
    if (!bar || !end) return;
    e.preventDefault();
    var href = a.getAttribute('href').split('#')[0];
    want = href;
    // instant feedback on the pills while the page is fetched
    var mk = document.getElementById('mk'); if (mk) mk.classList.add('mk-busy');
    a.classList.add('mk-pick');
    fetch(href, { credentials: 'same-origin', headers: { 'X-Requested-With': 'mkfilter' } }).then(function (r) { if (!r.ok) throw 0; return r.text(); }).then(function (html) {
      if (want !== href) return;
      var doc = new DOMParser().parseFromString(html, 'text/html'), nb = doc.querySelector('.accts'), ne = doc.querySelector('[data-live-end]');
      if (!nb || !ne) throw 0;
      var y = window.scrollY, frag = [], n;
      for (n = nb.nextElementSibling; n && n !== ne; n = n.nextElementSibling) frag.push(n);
      var olds = []; for (n = bar.nextElementSibling; n && n !== end; n = n.nextElementSibling) olds.push(n);
      window.__acctSwitch = 1; window.__acctSwitchAt = Date.now();   // hero.js: count up, no loading screen
      olds.forEach(function (o) { if (o.parentNode) o.parentNode.removeChild(o); });
      frag.forEach(function (f) {
        var el = document.importNode(f, true);
        end.parentNode.insertBefore(el, end);
        [].slice.call(el.tagName === 'SCRIPT' ? [el] : el.querySelectorAll('script')).forEach(function (s0) {
          if (s0.type && s0.type !== 'text/javascript') return;
          var src = s0.getAttribute('src');
          if (src && (ONCE[pth(src)] || pth(src) === '/mkfilter.js')) { s0.remove(); return; }
          var s1 = document.createElement('script'); s1.__swap = true;
          if (src) { s1.src = src; s1.async = false; } else s1.textContent = s0.textContent;
          s0.parentNode.replaceChild(s1, s0);
        });
      });
      window.scrollTo(0, y);
      try { history.replaceState(history.state, '', href); } catch (x) {}
    }).catch(function () { if (want === href) { if (window.swapGo) window.swapGo(href); else location.href = href; } });
  });
})();
