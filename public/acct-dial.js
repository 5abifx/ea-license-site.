// Account picker dial (journal, Desk, Insights; owner picked style B1, 2026-11-22): on a computer the row of account
// boxes becomes one floating strip with no card behind it. The chosen account sits in the middle with a thin orange
// line under it; the others fade and shrink to the sides (with 5+ boxes it turns all the way round). Scroll over it, use ‹ › or the arrow keys to turn; click
// the middle one (or press Enter) to open that account. Phones get the same strip and swipe it. Styles: public/fit.css (.ad-*).
(function () {
  document.querySelectorAll('.accts:not(.ad)').forEach(function (bar) {
    var items = [].slice.call(bar.querySelectorAll(':scope > a.acct'));
    if (!items.length) return;
    bar.classList.add('ad');
    var drum = document.createElement('div'); drum.className = 'ad-drum'; drum.tabIndex = 0;
    drum.setAttribute('aria-label', 'Accounts: scroll or use the arrow keys to turn, Enter to open');
    items.forEach(function (a) { drum.appendChild(a); });
    var prev = document.createElement('button'), next = document.createElement('button');
    prev.type = next.type = 'button'; prev.className = next.className = 'ad-arr';
    prev.textContent = '‹'; next.textContent = '›';
    prev.setAttribute('aria-label', 'Previous account'); next.setAttribute('aria-label', 'Next account');
    bar.appendChild(prev); bar.appendChild(drum); bar.appendChild(next);
    var on = Math.max(0, items.findIndex(function (a) { return a.classList.contains('on'); })), cur = on;
    function lay() {
      var cw = drum.clientWidth, w = cw < 520 ? cw * 0.36 : Math.max(140, Math.min(190, cw * 0.19)), L = items.length;   // phones: neighbours peek at the edges
      items.forEach(function (a, i) {
        var d = i - cur;
        if (L >= 5) { if (d > L / 2) d -= L; else if (d < -L / 2) d += L; }   // turns round like a real dial
        var k = Math.abs(d);
        a.style.transform = 'translate(calc(-50% + ' + (d * w) + 'px), -50%) scale(' + (k ? (k === 1 ? 0.86 : 0.76) : 1) + ')';
        a.style.opacity = k === 0 ? 1 : k === 1 ? 0.5 : k === 2 ? 0.28 : 0;
        a.style.pointerEvents = k > 2 ? 'none' : '';
        a.classList.toggle('cur', !d); a.tabIndex = -1;
      });
      prev.disabled = L < 5 && cur === 0; next.disabled = L < 5 && cur === L - 1;
      bar.classList.toggle('moved', cur !== on);
    }
    // Journal and Desk: turning the dial loads that account in place, everything from the dial down to the
    // [data-live-end] marker, without leaving the page. The P&L loading screen (public/hero.js) covers the swap:
    // it opens at once with the account's name, then counts up to the new month's P&L once it has arrived.
    var end = null, wait = 0;   // the marker is found on first use: this script runs before the rest of the page is parsed
    function findEnd() { return (end = end || (bar.parentNode && bar.parentNode.querySelector('[data-live-end]'))); }
    // the page swaps in place (public/swap.js keeps the top bar, menu and scroll); the loading screen covers it
    function load() {
      var a = items[cur], href = a.getAttribute('href'); if (cur === on || !findEnd()) return;
      cover(a);   // public/hero.js on the new page counts up in it and lifts it (a failed swap is a full load)
      if (window.swapGo) window.swapGo(href); else location.href = href;
    }
    // the loading screen, shown the moment an account is picked (hero.js takes it over and counts up)
    function cover(a) {
      var old = document.querySelector('.plx.sw'); if (old) old.remove();
      var lbl = a.querySelector('small'), ov = document.createElement('div');
      ov.className = 'plx lite sw pos'; ov.setAttribute('aria-hidden', 'true');
      ov.innerHTML = '<div class="plx-in"><img src="/logo.png" alt="" width="64" height="40"><span class="plx-k"></span>'
        + '<b class="plx-n">&nbsp;</b><i class="plx-bar"><i></i></i><span class="plx-s">Loading account</span></div>';
      ov.querySelector('.plx-k').textContent = ((lbl ? (lbl.innerText || lbl.textContent) : 'Account').replace(/\s+/g, ' ').trim() + ' \u00b7 NET P&L').toUpperCase();
      ov.addEventListener('click', function () { shut(ov); });
      Node.prototype.appendChild.call(document.body, ov); window.__acctSwitch = ov;
      requestAnimationFrame(function () { ov.classList.add('go'); });
      return ov;
    }
    function shut(ov) { if (ov.dataset.shut) return; ov.dataset.shut = 1; ov.classList.add('out'); setTimeout(function () { ov.remove(); }, 700); if (window.__acctSwitch === ov) window.__acctSwitch = null; }
    function go(i) {
      var L = items.length; cur = L >= 5 ? (i + L) % L : Math.max(0, Math.min(L - 1, i)); lay();
      if (findEnd()) { clearTimeout(wait); wait = setTimeout(load, 350); }
    }
    items.forEach(function (a, i) {
      a.addEventListener('click', function (e) { if (i !== cur || (findEnd() && i === on)) { e.preventDefault(); go(i); } });   // a side one turns the dial first
    });
    prev.onclick = function () { go(cur - 1); }; next.onclick = function () { go(cur + 1); };
    var lock = 0;
    drum.addEventListener('wheel', function (e) {
      var d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; if (!d) return;
      e.preventDefault(); var t = Date.now(); if (t - lock < 180) return; lock = t; go(cur + (d > 0 ? 1 : -1));
    }, { passive: false });
    var sx = null;   // phones: swipe left / right to turn
    drum.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; }, { passive: true });
    drum.addEventListener('touchend', function (e) { if (sx == null) return; var dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 30) go(cur + (dx < 0 ? 1 : -1)); }, { passive: true });
    drum.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); go(cur + 1); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); go(cur - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); items[cur].click(); }
    });
    if (window.ResizeObserver) new ResizeObserver(lay).observe(drum); else window.addEventListener('resize', lay);
    lay();
  });
})();
