// Account picker dial (journal, Desk, Insights; owner picked style B1, 2026-11-22): on a computer the row of account
// boxes becomes one floating strip with no card behind it. The chosen account sits in the middle with a thin orange
// line under it; the others fade and shrink to the sides (with 5+ boxes it turns all the way round). Scroll over it, use ‹ › or the arrow keys to turn; click
// the middle one (or press Enter) to open that account. Phones get the same strip and swipe it. Styles: public/fit.css (.ad-*).
(function () {
  // "⋯ Manage account" stays as the member left it (open or closed) when they switch accounts or pages (owner asked, 2026-12-06)
  var MK = 'acctMore';
  function moreOpen() { try { return localStorage.getItem(MK) === '1'; } catch (e) { return false; } }
  function applyMore() { document.querySelectorAll('details.acct-more').forEach(function (d) { if (d.open !== moreOpen()) { d.__set = 1; d.open = moreOpen(); } }); }
  if (!window.__acctMoreOn) {
    window.__acctMoreOn = 1;
    document.addEventListener('toggle', function (e) {   // toggle does not bubble: listen in the capture phase
      var d = e.target; if (!d.matches || !d.matches('details.acct-more')) return;
      if (d.__set) { d.__set = 0; return; }   // our own open/close above, not the member's
      try { localStorage.setItem(MK, d.open ? '1' : '0'); } catch (x) { /* private window */ }
    }, true);
    window.addEventListener('swap:load', applyMore);
  }
  applyMore(); setTimeout(applyMore, 0);   // the Manage box comes after this script in the page
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyMore);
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
      var cw = drum.clientWidth, ph = cw < 520, w = ph ? cw * 0.5 : 0, L = items.length;   // phones: neighbours only peek in at the edges, never under the middle name
      var SC = [1, 0.86, 0.76], G = 16, half = cw / 2;
      var C = Math.round(Math.max(170, Math.min(300, cw * 0.3))), S = Math.round(Math.max(90, Math.min(210, (half - C / 2 - 2 * G) / (SC[1] + SC[2]))));
      var ds = items.map(function (a, i) {
        var d = i - cur;
        if (L >= 5) { if (d > L / 2) d -= L; else if (d < -L / 2) d += L; }   // turns round like a real dial
        // a long broker name is cut with … so it can never run into the next one
        a.style.maxWidth = ph ? Math.floor(cw * (d ? 0.36 : 0.64)) + 'px' : (d ? S : C) + 'px';
        a.classList.toggle('cur', !d);   // before measuring: the middle one has bigger text
        return d;
      });
      // PC: each box sits a fixed gap from its neighbour, measured on its real (cut) width, so names never touch at any width
      var wd = items.map(function (a, i) { return a.offsetWidth * SC[Math.min(2, Math.abs(ds[i]))]; });
      var byD = {}; ds.forEach(function (d, i) { byD[d] = i; });
      var pos = { 0: 0 }, fits = { 0: true };
      [1, -1].forEach(function (sg) {
        var x = 0, prevW = byD[0] != null ? wd[byD[0]] : C;
        for (var k = 1; k < L; k++) {
          var d = sg * k, j = byD[d], ww = j != null ? wd[j] : S * 0.76;
          x += prevW / 2 + G + ww / 2; pos[d] = sg * x; fits[d] = x + ww / 2 <= half - 4; prevW = ww;
        }
      });
      items.forEach(function (a, i) {
        var d = ds[i], k = Math.abs(d), sc = SC[Math.min(2, k)], tx = ph ? d * w : pos[d];
        a.style.transform = 'translate(calc(-50% + ' + tx + 'px), -50%) scale(' + sc + ')';
        var show = ph ? k <= 1 : k <= 2 && fits[d];
        a.style.opacity = !show ? 0 : k === 0 ? 1 : k === 1 ? 0.5 : 0.28;
        a.style.pointerEvents = show ? '' : 'none';
        a.tabIndex = -1;
      });
      prev.disabled = L < 5 && cur === 0; next.disabled = L < 5 && cur === L - 1;
      bar.classList.toggle('moved', cur !== on);
    }
    // Journal and Desk: turning the dial loads that account in place. Only the part under the dial changes (down to the
    // [data-live-end] marker): the dial, menu and scroll stay still, the old part dims, the new one rises in and its
    // net P&L counts up (public/hero.js, public/pnlcal.js). Pages are fetched the moment the dial turns and kept 30 s,
    // and the accounts next to the current one are fetched when a finger or mouse reaches the dial, so a switch is quick.
    var end = null, wait = 0, want = '', cache = {};
    function findEnd() { return (end = end || (bar.parentNode && bar.parentNode.querySelector('[data-live-end]'))); }
    function page(href) {
      var c = cache[href];
      if (c && Date.now() - c.t < 30000) return c.p;
      var p = fetch(href, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw 0; return r.text(); });
      cache[href] = { t: Date.now(), p: p };
      p.catch(function () { delete cache[href]; });
      return p;
    }
    var near = false;
    function warm() {   // the accounts either side, once
      if (near || !findEnd()) return; near = true;
      [cur - 1, cur + 1].forEach(function (i) { var x = items[(i + items.length) % items.length]; if (x && x !== items[on]) page(x.getAttribute('href')); });
    }
    var ONCE = {}; (window.__SWAP_ONCE || []).forEach(function (p) { ONCE[p] = 1; });
    var pth = function (u) { try { return new URL(u, location.href).pathname; } catch (e) { return u; } };
    function load() {
      var a = items[cur], href = a.getAttribute('href'); if (cur === on || !findEnd()) return;
      want = href;
      var olds = []; for (var n = bar.nextElementSibling; n && n !== end; n = n.nextElementSibling) { olds.push(n); n.classList.add('ad-ld'); }
      page(href).then(function (html) {
        if (want !== href) return;   // turned on again meanwhile
        var doc = new DOMParser().parseFromString(html, 'text/html'), nb = doc.querySelector('.accts'), ne = doc.querySelector('[data-live-end]');
        if (!nb || !ne) throw 0;
        var frag = [], n2;
        for (n2 = nb.nextElementSibling; n2 && n2 !== ne; n2 = n2.nextElementSibling) frag.push(n2);
        window.__acctSwitch = 1; window.__acctSwitchAt = Date.now();
        olds.forEach(function (o) { if (o.parentNode) o.parentNode.removeChild(o); });
        frag.forEach(function (f) {
          var el = document.importNode(f, true);
          if (el.tagName !== 'SCRIPT' && el.tagName !== 'LINK') el.classList.add('ad-in');
          end.parentNode.insertBefore(el, end);
          [].slice.call(el.tagName === 'SCRIPT' ? [el] : el.querySelectorAll('script')).forEach(function (s0) {   // scripts added this way don't run by themselves
            if (s0.type && s0.type !== 'text/javascript') return;
            var src = s0.getAttribute('src');
            if (src && ONCE[pth(src)]) { s0.remove(); return; }   // a library already loaded once (swap.js rule)
            var s1 = document.createElement('script'); s1.__swap = true;
            if (src) { s1.src = src; s1.async = false; } else s1.textContent = s0.textContent;   // keep their order
            s0.parentNode.replaceChild(s1, s0);
          });
        });
        // .ad-in stays on: taking it off would restart each part's own rise-in animation (owner saw it play twice)
        items.forEach(function (x) { x.classList.remove('on'); }); a.classList.add('on'); on = cur; lay();
        applyMore();
        try { history.replaceState(history.state, '', href); } catch (e) {}
        try { document.dispatchEvent(new CustomEvent('acct:switch', { detail: { href: href } })); } catch (e) {}
      }).catch(function () { if (want === href) { if (window.swapGo) window.swapGo(href); else location.href = href; } });
    }
    function go(i) {
      var L = items.length; cur = L >= 5 ? (i + L) % L : Math.max(0, Math.min(L - 1, i)); lay();
      if (!findEnd()) return;
      if (cur !== on) page(items[cur].getAttribute('href'));   // start downloading now, show it once the dial settles
      clearTimeout(wait); wait = setTimeout(load, 260);
    }
    drum.addEventListener('pointerenter', warm); drum.addEventListener('touchstart', warm, { passive: true });
    prev.addEventListener('pointerenter', warm); next.addEventListener('pointerenter', warm);
    items.forEach(function (a, i) {
      a.addEventListener('click', function (e) { if (i !== cur || (findEnd() && i === on)) { e.preventDefault(); go(i); } });   // a side one turns the dial first
    });
    prev.onclick = function () { go(cur - 1); }; next.onclick = function () { go(cur + 1); };
    // the accounts rail and the hero's ⌄ menu (public/acct-rail.js) switch through the dial, so the page swaps in place
    bar.__go = function (href) { var i = items.findIndex(function (a) { return a.getAttribute('href') === href; }); if (i < 0 || !findEnd()) return false; if (i !== on) { cur = i; lay(); page(href); load(); } return true; };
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
    // names change width when "Hide private info" is switched or the fonts arrive: lay the boxes out again
    if (window.MutationObserver) new MutationObserver(lay).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(lay);
    lay();
  });
})();
