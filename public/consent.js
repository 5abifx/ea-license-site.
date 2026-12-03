/* Cookie choice for signed-out visitors. Only one optional cookie exists: "ref" (who referred you, for affiliates).
   The sign-in cookie is required and needs no choice. The answer is kept in the "ck" cookie (all / ess) for a year. */
(function () {
  if (/(?:^|;\s*)ck=(all|ess)/.test(document.cookie)) return;
  function show() {
    if (document.querySelector('.ck-cookie')) return;
    var d = document.createElement('div');
    d.className = 'ck-cookie'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Cookies');
    d.innerHTML = '<h4>Cookies</h4><p>One cookie keeps you signed in. With your OK we also remember who referred you, so they get credit. No ads, no trackers. <a href="/privacy#cookies">Cookie policy</a></p>'
      + '<div class="ckc-row"><button type="button" class="ckc-yes" data-ck="all">Accept all</button><button type="button" data-ck="ess">Reject non-essential</button></div>';
    d.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ck]'); if (!b) return;
      var v = b.getAttribute('data-ck');
      document.cookie = 'ck=' + v + '; Max-Age=31536000; Path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
      fetch('/consent', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ all: v === 'all' }) }).catch(function () {});
      d.remove();
    });
    document.body.appendChild(d);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(show, 900); }); else setTimeout(show, 900);
})();
