// Notifications inbox (src/inbox.js): tabs, the Log-trade draft kept on this device, Dismiss on the recap card,
// and "seen" for What's new when its tab opens. The panel itself opens and closes with the top bar (public/topbar.js).
(function () {
  var p = document.getElementById('tbp-n');
  if (!p || p.__nt) return; p.__nt = 1;
  var $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };

  // bell number = items waiting in "For you"
  function bump(d) {
    $$('.nt-top').forEach(function (b) {
      var em = b.querySelector('.nt-n'), n = Math.max(0, (parseInt(em.textContent, 10) || 0) + d);
      em.textContent = n || ''; em.hidden = !n; b.classList.toggle('on', !!n);
      b.setAttribute('aria-label', 'Notifications' + (n ? ', ' + n + ' new' : ''));
    });
    var t = p.querySelector('[data-nt-you]'), n2 = Math.max(0, (parseInt(t.textContent, 10) || 0) + d);
    t.textContent = n2 || ''; t.hidden = !n2;
    var none = p.querySelector('[data-nt-none]'); if (none) none.hidden = !!n2;
  }

  // the unfinished Log-trade draft (saved by public/logtrade.js on this device)
  var dr = p.querySelector('[data-nt-draft]');
  if (dr) {
    var d = null; try { d = JSON.parse(localStorage.getItem(dr.dataset.ntDraft) || 'null'); } catch (e) {}
    if (d && d.at && Array.isArray(d.f)) {
      var get = function (k) { var x = d.f.find(function (v) { return v[0] === k; }); return x ? x[1] : ''; };
      var sym = String(get('symbol')).replace(/[<>]/g, '').slice(0, 20), side = get('side') === 'SELL' ? 'Sell' : 'Buy';
      var m = Math.round((Date.now() - d.at) / 60000);
      dr.querySelector('b').textContent = sym ? 'Unfinished trade: ' + sym + ' ' + side : 'Unfinished trade';
      dr.querySelector('small').textContent = 'Draft saved on this device · ' + (m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago');
      dr.hidden = false; bump(1);
    }
  }

  // tabs
  function show(k) {
    $$('[role="tab"]', p).forEach(function (t) { t.setAttribute('aria-selected', t.dataset.ntTab === k ? 'true' : 'false'); });
    $$('[data-nt-pane]', p).forEach(function (x) { x.hidden = x.dataset.ntPane !== k; });
    if (k === 'wn' && !p.__wn && p.querySelector('.nt-new')) {
      p.__wn = 1;
      try { fetch('/api/whatsnew/seen', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{}' }); } catch (e) {}
      $$('.wn-dot').forEach(function (x) { x.remove(); });
      $$('.wn-top').forEach(function (x) { x.classList.remove('on'); });
    }
  }
  p.addEventListener('click', function (e) {
    var t = e.target.closest('[data-nt-tab]'); if (t) { e.preventDefault(); show(t.dataset.ntTab); return; }
    var x = e.target.closest('[data-nt-dismiss]');
    if (x) {
      e.preventDefault();
      var card = x.closest('[data-nt-key]');
      try { fetch('/api/inbox/seen', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: card.dataset.ntKey }) }); } catch (err) {}
      setTimeout(function () { card.remove(); bump(-1); }, 0);   // later, so the top bar does not read the click as outside the panel
    }
  });
})();
