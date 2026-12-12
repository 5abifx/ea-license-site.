// Settings > News reminders: turn on Web Push on this device and save the three switches (src/newsalerts.js).
(function () {
  var card = document.getElementById('notifications');
  if (!card || card.__na) return; card.__na = 1;
  var st = card.querySelector('[data-push-st]'), btn = card.querySelector('[data-push-btn]'), ios = card.querySelector('[data-push-ios]');
  var post = function (u, b) { return fetch(u, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); };

  card.addEventListener('change', function (e) {
    var k = e.target.dataset && e.target.dataset.na; if (!k) return;
    var b = {}; b[k] = e.target.checked; post('/api/news-alerts/prefs', b).catch(function () {});
  });

  var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  function say(t, b) { st.textContent = t; btn.hidden = !b; if (b) btn.textContent = b; }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    if (isIOS && !standalone) { say('Add the app to your Home Screen first'); ios.hidden = false; }
    else say('This browser cannot show push. You still get them in the bell.');
    return;
  }
  var b64 = function (s) { s = (s + '===='.slice(s.length % 4)).replace(/-/g, '+').replace(/_/g, '/'); var r = atob(s), a = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) a[i] = r.charCodeAt(i); return a; };
  function reg() { return navigator.serviceWorker.register('/sw.js').then(function () { return navigator.serviceWorker.ready; }); }
  function check() {
    if (Notification.permission === 'denied') return say('Blocked in this browser\'s settings. Allow notifications for this site, then reload.');
    reg().then(function (r) { return r.pushManager.getSubscription(); }).then(function (s) {
      if (s) { post('/api/push/sub', s.toJSON()).catch(function () {}); say('On for this device', 'Turn off'); btn.dataset.on = '1'; }
      else { say('Off on this device', 'Turn on'); btn.dataset.on = ''; }
    }).catch(function () { say('Off on this device', 'Turn on'); });
  }
  btn.addEventListener('click', function () {
    btn.disabled = true;
    if (btn.dataset.on) {
      reg().then(function (r) { return r.pushManager.getSubscription(); }).then(function (s) {
        if (!s) return; post('/api/push/unsub', { endpoint: s.endpoint }); return s.unsubscribe();
      }).finally(function () { btn.disabled = false; check(); });
      return;
    }
    Notification.requestPermission().then(function (p) {
      if (p !== 'granted') { btn.disabled = false; return check(); }
      return Promise.all([reg(), fetch('/api/push/key').then(function (r) { return r.json(); })]).then(function (x) {
        return x[0].pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(x[1].key) });
      }).then(function (s) { var j = s.toJSON(); j.test = 1; return post('/api/push/sub', j); })
        .catch(function () { say('Could not turn on. Try again in a minute.', 'Turn on'); })
        .finally(function () { btn.disabled = false; check(); });
    });
  });
  check();
})();
