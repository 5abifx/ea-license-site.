// Side columns on PC (styles: public/side.css, data: GET /api/side, saves: POST /api/focus, POST /api/feature).
// Left: Focus (this week's fixes ticked each day, goals, notes, Activity-style rings) + market sessions on a globe.
// Right: a quote, the last session, "Watch out today" (repeat mistakes from Insights) and the 3D garage.
// PC screens >= 1600px keep both columns fixed on screen (the middle narrows to make room); smaller ones slide them in.
(function () {
  // version tag of this script (?v=build), passed on to the 3D garage so a new build never plays an old copy
  var sc0 = document.currentScript, VER = sc0 && sc0.src.indexOf('?') > -1 ? sc0.src.slice(sc0.src.indexOf('?')) : '';
  // only on a computer window 1200px+ wide. A window opened smaller and made bigger later (or a laptop moved to a big
  // monitor) gets the columns the moment it is wide enough, no reload needed.
  var PC = matchMedia('(min-width: 1200px) and (pointer: fine)');
  if (PC.matches) boot();
  else if (PC.addEventListener) PC.addEventListener('change', function grow() { if (PC.matches) { PC.removeEventListener('change', grow); boot(); } });
  function boot() {
  // while the page is scrolling the slow globe / garage spins pause, so the scroll itself stays smooth
  window.__scBusy = 0;
  ['scroll', 'wheel'].forEach(function (ev) { addEventListener(ev, function () { window.__scBusy = performance.now(); }, { passive: true, capture: true }); });
  var calm = function (now) { return now - window.__scBusy > 300; };
  var root = document.documentElement, host = document.querySelector('[data-sc]');
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var el = function (tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  var wide = matchMedia('(min-width: 1280px)');   // owner: the side cards always stay on screen on a PC (was 2360px, then 1600px)
  // Appearance > Layout: 'pin' keeps the cards on screen, 'slide' gives the middle the full width and the cards slide in
  // default (owner 2026-11-28): laptops and tablets get the full-width page, cards slide in from the edge; only big
  // monitors (1920+ CSS px screen) start with them pinned. Customize > Layout changes it.
  var sidePref = (window.__LOOK && window.__LOOK.side) || (screen.width >= 1920 ? 'one' : 'slide');
  // the middle column's own width drives the page layout (public/fit.css): mid-m < 1180px, mid-s < 900px
  var edgeQ = [];
  function edge(c) {
    if (edgeQ.indexOf(c) > -1) return;
    edgeQ.push(c);
    if (edgeQ.length === 1) requestAnimationFrame(function () {
      edgeQ.splice(0).forEach(function (k) {
        var t = k.scrollTop, room = k.scrollHeight - k.clientHeight;
        k.classList.toggle('ft', room > 2 && t > 2); k.classList.toggle('fb', room > 2 && t < room - 2);
      });
    });
  }
  function edges() { document.querySelectorAll('.sc-col').forEach(edge); }
  function fit() {
    var b = document.querySelector('.app-main > .app-body'), w = b ? b.getBoundingClientRect().width : innerWidth;
    root.classList.toggle('mid-m', w > 0 && w < 1180); root.classList.toggle('mid-s', w > 0 && w < 900);
    corner(); edges();
  }
  // both columns end on the same line: above the help button corner, or at the screen edge when it is hidden (fit.css)
  function corner() { root.classList.toggle('sc-nohelp', !document.querySelector('.sup:not([hidden]), body > .fr')); }
  addEventListener('sup:show', function () { setTimeout(corner, 0); });
  document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('.sup-hide')) setTimeout(corner, 0); }, true);
  root.classList.toggle('sc-one-r', !!(window.__LOOK && window.__LOOK.oneR));
  function mode() { root.classList.toggle('sc-wide', wide.matches && sidePref === 'pin'); oneSync(); pinSync(); fit(); }
  var pinSync = function () {};
  var oneSync = function () {};
  mode(); wide.addEventListener && wide.addEventListener('change', mode);
  // Customize > Layout / Car: applies at once (public/look.js sends 'look:change' on every change)
  addEventListener('look:change', function (e) {
    var l = e.detail.look, p = e.detail.prev || {};
    var want = l.side || (screen.width >= 1920 ? 'one' : 'slide');
    root.classList.toggle('sc-one-r', !!l.oneR);
    if (want !== sidePref) { sidePref = want; mode(); }
    if (l.car !== p.car) newCar(); else if (l.paint !== p.paint && GAR && GAR.setPaint) GAR.setPaint(l.paint);
  });
  var GAR = null, newCar = function () {};
  var fitT = 0; addEventListener('resize', function () { clearTimeout(fitT); fitT = setTimeout(fit, 80); });
  addEventListener('swap:load', fit);

  // ---------- request a feature (every members page) ----------
  var supList = document.querySelector('#sup-panel .sup-list');
  if (supList) {   // the help panel is on: "Request a feature" is one of its rows, no separate + button
    var rq = el('button', 'sup-req', '<span class="sup-ic">+</span><span><b>Request a feature</b><small>What would make your journal better?</small></span>'); rq.type = 'button';
    supList.appendChild(rq);
    rq.addEventListener('click', function (e) {
      e.stopPropagation();
      var f = el('div', 'sup-form', '<textarea maxlength="1000" placeholder="I wish I could…"></textarea><button type="button" class="sup-send">Send</button>');
      supList.replaceChild(f, rq);
      var ta = f.querySelector('textarea'), b = f.querySelector('button'); ta.focus();
      b.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (ta.value.trim().length < 3) { ta.focus(); return; }
        b.disabled = true; b.textContent = 'Sending…';
        fetch('/api/feature', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: ta.value, page: location.pathname }) })
          .then(function (r) { return r.json(); }).then(function (j) {
            f.innerHTML = '<div class="sup-done"><b>' + (j.ok ? 'Thank you!' : esc(j.error || 'Could not send')) + '</b> ' + (j.ok ? 'We read every request.' : 'Try again later.') + '</div>';
            setTimeout(function () { if (f.parentNode) f.parentNode.replaceChild(rq, f); }, 2600);
          }).catch(function () { b.disabled = false; b.textContent = 'Send'; });
      });
    });
  }
  var fr = el('button', 'fr', '+'); fr.type = 'button'; fr.title = 'Request a feature'; fr.setAttribute('aria-label', 'Request a feature');
  if (!supList) document.body.appendChild(fr);
  corner(); if (document.readyState !== 'complete') addEventListener('load', corner);
  var pop = null;
  fr.addEventListener('click', function () {
    if (pop) { pop.remove(); pop = null; return; }
    pop = el('div', 'fr-pop', '<b>Request a feature</b><div class="sc-sub">What would make your journal better?</div><textarea maxlength="1000" placeholder="I wish I could…"></textarea><button type="button">Send</button>' +
      (window.bugForm ? '<a href="#bug" class="fr-bug">Found a bug? Report it</a>' : ''));
    document.body.appendChild(pop);
    var fb = pop.querySelector('.fr-bug');
    if (fb) fb.addEventListener('click', function (e) {   // public/bug.js: same form as in the help panel
      e.preventDefault(); pop.innerHTML = ''; pop.appendChild(window.bugForm(function () { if (pop) { pop.remove(); pop = null; } }, true));
    });
    var ta = pop.querySelector('textarea'), b = pop.querySelector('button'); ta.focus();
    b.addEventListener('click', function () {
      if (ta.value.trim().length < 3) { ta.focus(); return; }
      b.disabled = true; b.textContent = 'Sending…';
      fetch('/api/feature', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: ta.value, page: location.pathname }) })
        .then(function (r) { return r.json(); }).then(function (j) {
          pop.innerHTML = '<b>' + (j.ok ? 'Thank you!' : esc(j.error || 'Could not send')) + '</b><div class="sc-sub">' + (j.ok ? 'We read every request.' : 'Try again later.') + '</div>';
          setTimeout(function () { if (pop) { pop.remove(); pop = null; } }, 2200);
        }).catch(function () { b.disabled = false; b.textContent = 'Send'; });
    });
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && pop) { pop.remove(); pop = null; } });

  if (!host) return;

  // ---------- columns ----------
  var L = el('aside', 'sc-col sc-l'), R = el('aside', 'sc-col sc-r');
  L.setAttribute('aria-label', 'Focus and sessions'); R.setAttribute('aria-label', 'Today');
  document.body.appendChild(L); document.body.appendChild(R);
  // a column taller than the screen scrolls: fade the cut edge (top and/or bottom) instead of a hard line
  [L, R].forEach(function (c) {
    c.addEventListener('scroll', function () { edge(c); }, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(function () { edge(c); }).observe(c);
    if (window.MutationObserver) new MutationObserver(function () { edge(c); }).observe(c, { childList: true, subtree: true });
  });
  document.body.appendChild(el('span', 'sc-tab l')); document.body.appendChild(el('span', 'sc-tab r'));
  addEventListener('pointermove', function (e) {
    if (root.classList.contains('sc-wide') || root.classList.contains('sc-one')) return;
    var x = e.clientX, w = innerWidth;
    if (x <= 6) { R.classList.remove('open'); L.classList.add('open'); }
    else if (x >= w - 7) { L.classList.remove('open'); R.classList.add('open'); }
    if (x > 460) L.classList.remove('open');
    if (x < w - 460) R.classList.remove('open');
  }, { passive: true });

  // ---------- one column (Customize > Layout > One column) ----------
  // a single column on the left with pages you swipe, dots under it like an iPhone home screen:
  // 1 accounts (the accounts column of the journal pages), 2 today (focus goal, notes, sessions), 3 quote, share cards, garage
  var ONE = null, PKEY = 'scPage';
  function onePages() { return ONE ? [].slice.call(ONE.querySelectorAll('.sc-pg')).filter(function (p) { return !p.hidden; }) : []; }
  function oneAdopt() {
    if (!ONE) return;
    var slot = ONE.querySelector('.sc-pg[data-pg="0"]'), r = document.querySelector('.app-body aside.acct-rail');
    if (r) { [].slice.call(slot.children).forEach(function (x) { if (x !== r) x.remove(); }); slot.appendChild(r); }
    else if (!document.querySelector('.app-body') || !slot.querySelector('aside.acct-rail') || !document.body.contains(slot)) { /* keep */ }
    var has = !!slot.querySelector('aside.acct-rail') && !!document.querySelector('.app-body .accts, .app-body .ov, .app-body [data-ov]');
    slot.hidden = !slot.querySelector('aside.acct-rail');
    oneDots();
  }
  function oneDots() {
    if (!ONE) return;
    var ps = onePages(), d = ONE.querySelector('.sc-dots'), pages = ONE.querySelector('.sc-pages');
    d.innerHTML = ps.map(function (p, i) { return '<button type="button" role="tab" aria-label="' + p.getAttribute('aria-label') + '" title="' + p.getAttribute('aria-label') + '" data-i="' + i + '"></button>'; }).join('');
    oneMark();
  }
  function oneMark() {
    if (!ONE) return;
    var pages = ONE.querySelector('.sc-pages'), i = Math.round(pages.scrollLeft / Math.max(1, pages.clientWidth));
    ONE.querySelectorAll('.sc-dots button').forEach(function (b, k) { b.classList.toggle('on', k === i); b.setAttribute('aria-selected', String(k === i)); });
    var p = onePages()[i]; if (p) try { localStorage.setItem(PKEY, p.getAttribute('data-pg')); } catch (e) {}
  }
  function oneBuild() {
    ONE = el('div', 'sc-pgr', '<div class="sc-pages"><section class="sc-pg" data-pg="0" aria-label="Accounts"></section><section class="sc-pg" data-pg="1" aria-label="Today"></section><section class="sc-pg" data-pg="2" aria-label="Quote, cards and garage"></section></div><div class="sc-dbar"><div class="sc-dots" role="tablist" aria-label="Side pages"></div></div>');
    var pg = ONE.querySelectorAll('.sc-pg'), pages = ONE.querySelector('.sc-pages');
    pg[1].appendChild(L); pg[2].appendChild(R);
    document.body.appendChild(ONE);
    wArrange(); wWire();
    oneAdopt();
    var want = null; try { want = localStorage.getItem(PKEY); } catch (e) {}
    var idx = Math.max(0, onePages().findIndex(function (p) { return p.getAttribute('data-pg') === want; }));
    pages.scrollLeft = idx * pages.clientWidth; oneMark();
    var t = 0; pages.addEventListener('scroll', function () { clearTimeout(t); t = setTimeout(oneMark, 60); }, { passive: true });
    ONE.querySelector('.sc-dots').addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      pages.scrollTo({ left: +b.getAttribute('data-i') * pages.clientWidth, behavior: 'smooth' });
    });
  }
  function oneDrop() {
    if (!ONE) return;
    var r = ONE.querySelector('aside.acct-rail'), main = document.querySelector('.app-body');
    if (r && main) main.insertBefore(r, main.firstElementChild);
    wEdit(false);
    [['L', L], ['R', R]].forEach(function (p) { DEF[p[0]].forEach(function (id) { var c = document.querySelector('.sc-card[data-w="' + id + '"]'); if (c) p[1].appendChild(c); }); });
    var g = L.querySelector('.sc-gal'); if (g) L.insertBefore(g, L.children[1] || null);
    var gr = R.querySelector('.sc-garage'), q = R.querySelector('[data-w="quote"]'); if (gr && q) R.insertBefore(gr, q.nextSibling);
    document.body.appendChild(L); document.body.appendChild(R);
    ONE.remove(); ONE = null;
    window.dispatchEvent(new Event('resize'));
  }
  oneSync = function () {
    var on = sidePref === 'one' && wide.matches;
    root.classList.toggle('sc-one', on);
    if (on && !ONE) oneBuild(); else if (!on && ONE) oneDrop();
  };
  // cards on both sides: the accounts sit at the top of the left column, never as a column of their own
  pinSync = function () {
    var on = root.classList.contains('sc-wide');
    root.classList.toggle('sc-pinrail', on);
    var inL = L.querySelector(':scope > aside.acct-rail'), main = document.querySelector('.app-body'), r = main && main.querySelector('aside.acct-rail');
    if (on) { if (r) { if (inL && inL !== r) inL.remove(); L.insertBefore(r, L.firstChild); } }
    else if (inL && main && !main.querySelector('aside.acct-rail')) main.insertBefore(inL, main.firstElementChild);
  };
  addEventListener('swap:load', function () { setTimeout(function () { oneAdopt(); pinSync(); }, 0); });
  addEventListener('side:ready', function () { pinSync(); });
  // ---------- widgets (one column): the cards on the Today and Quote pages are widgets. "Edit" makes them wiggle like an
  // iPhone home screen: drag to re-order, drag onto a dot to move one to that page. Saved per device (localStorage scWidgets).
  var WKEY = 'scWidgets', DEF = { L: ['focus', 'sessions'], R: ['quote', 'gallery', 'garage', 'last', 'watch'] };
  function wLoad() { try { var x = JSON.parse(localStorage.getItem(WKEY) || 'null'); if (x && Array.isArray(x.L) && Array.isArray(x.R)) return x; } catch (e) {} return DEF; }
  function wSave() {
    var ids = function (c) { return [].slice.call(c.querySelectorAll(':scope > .sc-card[data-w]')).map(function (x) { return x.getAttribute('data-w'); }); };
    try { localStorage.setItem(WKEY, JSON.stringify({ L: ids(L), R: ids(R) })); } catch (e) {}
  }
  function wArrange() {
    if (!ONE) return;
    var lay = wLoad();
    [['L', L], ['R', R]].forEach(function (p) { lay[p[0]].forEach(function (id) { var c = document.querySelector('.sc-card[data-w="' + id + '"]'); if (c) p[1].appendChild(c); }); });
  }
  var wDrag = null, wPh = null, flipT = 0;
  function wEdit(on) {
    root.classList.toggle('sc-edit', on);
    document.querySelectorAll('.sc-pgr .sc-card[data-w]').forEach(function (c) { if (on) c.setAttribute('draggable', 'true'); else c.removeAttribute('draggable'); });
    var b = ONE && ONE.querySelector('.sc-wed'); if (b) { b.textContent = on ? 'Done' : 'Edit'; b.setAttribute('aria-pressed', String(on)); }
  }
  function wWire() {
    var bar = ONE.querySelector('.sc-dots');
    var ed = el('button', 'sc-wed', 'Edit'); ed.type = 'button'; ed.title = 'Move your widgets'; ed.setAttribute('aria-pressed', 'false');
    ONE.querySelector('.sc-dbar').appendChild(ed);
    ed.addEventListener('click', function () { wEdit(!root.classList.contains('sc-edit')); });
    ONE.addEventListener('dragstart', function (e) {
      var c = e.target.closest && e.target.closest('.sc-card[data-w]'); if (!c || !root.classList.contains('sc-edit')) return;
      wDrag = c; try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.getAttribute('data-w')); } catch (x) {}
      wPh = el('div', 'sc-wph'); wPh.style.height = c.offsetHeight + 'px';
      setTimeout(function () { if (wDrag) c.classList.add('sc-wdrag'); }, 0);
    });
    ONE.addEventListener('dragover', function (e) {
      if (!wDrag) return;
      var dot = e.target.closest && e.target.closest('.sc-dots button');
      if (dot) {
        e.preventDefault();
        if (!flipT) flipT = setTimeout(function () { flipT = 0; var pages = ONE.querySelector('.sc-pages'); pages.scrollTo({ left: +dot.getAttribute('data-i') * pages.clientWidth, behavior: 'smooth' }); }, 350);
        return;
      }
      var col = e.target.closest && e.target.closest('.sc-pgr .sc-col'); if (!col) return;
      e.preventDefault();
      var cards = [].slice.call(col.querySelectorAll(':scope > .sc-card[data-w]')).filter(function (c) { return c !== wDrag && !c.hidden; }), before = null;
      for (var i = 0; i < cards.length; i++) { var r = cards[i].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { before = cards[i]; break; } }
      col.insertBefore(wPh, before);
    });
    ONE.addEventListener('drop', function (e) {
      if (!wDrag) return; e.preventDefault();
      var dot = e.target.closest && e.target.closest('.sc-dots button');
      if (dot) { var p = onePages()[+dot.getAttribute('data-i')], col = p && p.querySelector('.sc-col'); if (col) col.appendChild(wDrag); }
      else if (wPh.parentNode) wPh.parentNode.insertBefore(wDrag, wPh);
      wEnd(true);
    });
    document.addEventListener('dragend', function () { wEnd(false); });
  }
  function wEnd(saved) {
    clearTimeout(flipT); flipT = 0;
    if (!wDrag) return;
    if (wPh && wPh.parentNode) wPh.parentNode.removeChild(wPh);
    wDrag.classList.remove('sc-wdrag'); wDrag = null; wPh = null;
    if (saved) wSave();
  }
  addEventListener('side:ready', function () { if (ONE) { wArrange(); if (root.classList.contains('sc-edit')) wEdit(true); } });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && root.classList.contains('sc-edit')) wEdit(false); });
  oneSync(); pinSync();

  var D = null, F = null;
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var dayStr = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  var today = dayStr(new Date());

  // ---------- focus ----------
  var saveT = null;
  var goalDirty = false;
  function refreshGoals() { goalDirty = true; save(); }
  function save(now) {
    clearTimeout(saveT);
    saveT = setTimeout(function () {
      F.saved = today;
      fetch('/api/focus', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(F) })
        .then(function (r) { return r.json(); }).then(function (j) {
          j.fixes.forEach(function (f, i) { if (F.fixes[i]) F.fixes[i].id = f.id; });
          if (goalDirty && j.goalAuto) { goalDirty = false; D.goalAuto = j.goalAuto; drawFocus(); }
          var b = L.querySelector('.sc-save'); if (b && now) { b.classList.add('ok'); b.textContent = 'Saved'; setTimeout(function () { b.classList.remove('ok'); b.textContent = 'Save today'; }, 1600); }
        }).catch(function () {});
    }, now ? 0 : 900);
  }
  function weekDays() {   // Monday .. today
    var d = new Date(), out = [], wd = (d.getDay() + 6) % 7;
    for (var i = wd; i >= 0; i--) out.push(dayStr(new Date(d.getFullYear(), d.getMonth(), d.getDate() - i)));
    return out;
  }
  function stats() {
    var fx = F.fixes, n = fx.length;
    if (!n) return { today: 0, week: 0, streak: 0, t: '0/0' };
    var kept = function (d) { return fx.filter(function (f) { return f.days[d]; }).length; };
    var t = kept(today), wk = weekDays(), wsum = wk.reduce(function (s, d) { return s + kept(d); }, 0);
    var streak = 0, d = new Date();
    if (t < n) d.setDate(d.getDate() - 1);   // today is not over yet
    for (var i = 0; i < 400; i++) { if (kept(dayStr(d)) >= n) { streak++; d.setDate(d.getDate() - 1); } else break; }
    return { today: t / n, week: wsum / (n * wk.length), streak: streak, t: t + '/' + n };
  }
  function ring(r, c, v) {
    var len = 2 * Math.PI * r;
    return '<circle cx="66" cy="66" r="' + r + '" stroke="' + c + '" stroke-opacity=".18" stroke-width="13"/>'
      + '<circle cx="66" cy="66" r="' + r + '" stroke="' + c + '" stroke-width="13" stroke-dasharray="' + len.toFixed(1) + '" stroke-dashoffset="' + (len * (1 - Math.min(1, v))).toFixed(1) + '"/>';
  }
  function last5() {   // the last 5 weekdays, oldest first
    var out = [], d = new Date();
    while (out.length < 5) { if (d.getDay() % 6) out.unshift(dayStr(d)); d.setDate(d.getDate() - 1); }
    return out;
  }
  function drawFocus() {
    var s = stats(), acc = 'var(--accent, #ff5a1f)', days5 = last5();
    var mon = new Date(); mon.setDate(mon.getDate() - (mon.getDay() + 6) % 7);
    var c = L.querySelector('.sc-focus');
    c.innerHTML = '<div class="sc-lbl">Focus · week of ' + mon.getDate() + ' ' + mon.toLocaleString('en', { month: 'short' }) + '</div>'
      + '<div class="sc-h">' + (F.fixes.length ? 'Fix ' + F.fixes.length + ' thing' + (F.fixes.length > 1 ? 's' : '') + ' this week' : 'What will you fix this week?') + '</div>'
      + '<div class="sc-rings"><svg viewBox="0 0 132 132" aria-hidden="true"><g fill="none" stroke-linecap="round" transform="rotate(-90 66 66)">'
      + ring(58, acc, s.today) + ring(42, '#f4f4f5', s.week) + ring(26, '#ffb05a', Math.min(1, s.streak / 5)) + '</g></svg>'
      + '<div class="sc-leg"><div><i style="background:' + acc + '"></i><b>' + s.t + '</b> today</div><div><i style="background:#f4f4f5"></i><b>' + Math.round(s.week * 100) + '%</b> this week</div>'
      + '<div><i style="background:#ffb05a"></i><b>' + s.streak + '</b> day streak</div></div></div>'
      + '<div class="sc-lbl">Today\'s checklist</div>'
      + F.fixes.map(function (f, i) {
        return '<div class="sc-row"><button type="button" class="sc-ck" role="checkbox" aria-checked="' + !!f.days[today] + '" data-ck="' + i + '" aria-label="Kept today: ' + esc(f.text) + '"></button>'
          + '<span class="t">' + esc(f.text) + '</span><span class="sc-dots" title="Last 5 trading days">' + days5.map(function (d) { return '<span class="' + (f.days[d] ? 'y' : '') + '"></span>'; }).join('') + '</span>'
          + '<button type="button" class="sc-x" data-rm="' + i + '" aria-label="Remove">×</button></div>';
      }).join('')
      + (F.fixes.length < 6 ? '<form class="sc-add" data-add="fix"><input maxlength="80" placeholder="' + (D.watch[0] && !F.fixes.length ? esc(D.watch[0].fix || '+ Add a fix').slice(0, 70) : '+ Add a fix') + '"></form>' : '')
      + '<div class="sc-sec"><div class="sc-lbl">Goals</div>'
      + F.goals.map(function (g, i) {
        // goals the journal can measure fill up by themselves (src/side.js goalKind); the rest: tap the bar
        if (EG === i) return goalEditor(g, i);
        var a = (D.goalAuto || [])[i], pct = a ? a.pct : g.pct, line;
        if (a && a.split) {
          // money / R target: one line you flip with ‹ › between Today, This week, This month and Pace (owner: keep the card small)
          var vs = a.split.concat([{ lab: 'Pace', pace: 1, pct: a.split[2].pct }]);
          var v = GV[i] != null ? GV[i] : Math.max(0, vs.findIndex(function (r) { return r.main; })); GV[i] = v = (v + vs.length) % vs.length;
          var r = vs[v]; pct = r.pct;
          line = '<div class="sc-gv"><button type="button" data-gv="' + i + '" data-d="-1" aria-label="Previous view">‹</button>'
            + (r.pace ? '<span class="sc-pace ' + (a.ahead ? 'up' : 'dn') + '" title="' + esc(a.paceLong || a.pace) + '">' + esc(a.pace) + '</span>'
              : '<span><em>' + esc(r.lab) + '</em> <b class="' + (r.neg ? 'neg' : '') + '">' + esc(r.got) + '</b> / ' + esc(r.tgt) + '</span>')
            + '<button type="button" data-gv="' + i + '" data-d="1" aria-label="Next view">›</button></div>';
        } else line = '<div class="sc-gnow">' + (a ? esc(a.now) : 'Tap the bar to set progress') + '</div>';
        return '<div class="sc-goal' + (a ? ' auto' : '') + '"><div class="top"><span>' + esc(g.text) + '</span><span>' + pct + '% <button type="button" class="sc-x" data-edg="' + i + '" aria-label="Edit goal" title="Edit">✎</button><button type="button" class="sc-x" data-rmg="' + i + '" aria-label="Remove">×</button></span></div>'
          + '<div class="sc-bar"' + (a ? ' title="Fills from your journal"' : ' data-g="' + i + '" title="Tap the bar to set your progress"') + '><i style="width:' + pct + '%"></i></div>'
          + line + '</div>';
      }).join('')
      + (F.goals.length < 3 ? '<form class="sc-add" data-add="goal"><input maxlength="70" placeholder="+ Add a goal (e.g. $10k this month, 2R a day, 60% win rate)"></form>' : '') + '</div>'
      + '<div class="sc-sec"><div class="sc-lbl" style="margin-bottom:8px">Notes</div><textarea class="sc-note" maxlength="600" placeholder="What did today teach you?">' + esc(F.notes) + '</textarea></div>'
      + '<button type="button" class="sc-save">Save today</button>';
  }
  var GV = {};   // which view (Today / week / month / pace) each target goal shows
  var EG = null;   // goal open in the ✎ editor
  function goalEditor(g, i) {
    var opt = function (list, cur) { return list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(cur) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); };
    var accts = [['', 'All accounts']].concat((D.goalAccts || []).map(function (x) { return [x.n, (x.label ? x.label + ' ' : '') + '••' + String(x.n).slice(-2)]; }));
    return '<form class="sc-ged" data-ged="' + i + '">'
      + '<label>Name<input title="Auto reads the amount and period from the name" name="text" maxlength="70" value="' + esc(g.text) + '"></label>'
      + '<div class="r"><label>Counts<select name="kind">' + opt([['auto', 'Auto'], ['money', 'Money ($)'], ['r', 'R'], ['wr', 'Win rate %'], ['green', 'Green days'], ['prop', 'Prop target'], ['manual', 'By hand (tap bar)']], g.kind || 'auto') + '</select></label>'
      + '<label>Target<input name="target" type="number" min="0" step="any" inputmode="decimal" value="' + (g.target || '') + '" placeholder="10000"></label></div>'
      + '<div class="r"><label>Per<select name="per">' + opt([['', 'Auto'], ['day', 'Day'], ['week', 'Week'], ['month', 'Month']], g.per || '') + '</select></label>'
      + '<label>Trading days<select name="days">' + opt([[5, 'Mon–Fri'], [7, 'Every day']], g.days || 5) + '</select></label></div>'
      + '<label>Account<select name="acct">' + opt(accts, g.acct || '') + '</select></label>'
      + '<div class="b"><button type="button" data-egx="1">Cancel</button><button type="submit">Save goal</button></div></form>';
  }
  function focusEvents() {
    var c = L.querySelector('.sc-focus');
    c.addEventListener('click', function (e) {
      var t = e.target.closest('[data-ck],[data-rm],[data-rmg],[data-g],[data-gv],[data-edg],[data-egx],.sc-save'); if (!t) return;
      if (t.dataset.edg != null) { EG = +t.dataset.edg; drawFocus(); var nm = c.querySelector('.sc-ged input'); if (nm) nm.focus(); return; }
      if (t.dataset.egx != null) { EG = null; drawFocus(); return; }
      if (t.dataset.gv != null) { GV[+t.dataset.gv] = (GV[+t.dataset.gv] || 0) + Number(t.dataset.d); drawFocus(); return; }
      if (t.dataset.ck != null) { var f = F.fixes[+t.dataset.ck]; if (f.days[today]) delete f.days[today]; else f.days[today] = 1; drawFocus(); save(); return; }
      if (t.dataset.rm != null) { F.fixes.splice(+t.dataset.rm, 1); drawFocus(); save(); return; }
      if (t.dataset.rmg != null) { GV = {}; EG = null; F.goals.splice(+t.dataset.rmg, 1); if (D.goalAuto) D.goalAuto.splice(+t.dataset.rmg, 1); drawFocus(); save(); return; }
      if (t.dataset.g != null) { var bb = t.getBoundingClientRect(); F.goals[+t.dataset.g].pct = Math.max(0, Math.min(100, Math.round((e.clientX - bb.left) / bb.width * 20) * 5)); drawFocus(); save(); return; }
      if (t.classList.contains('sc-save')) save(true);
    });
    c.addEventListener('submit', function (e) {
      e.preventDefault();
      if (e.target.dataset.ged != null) {   // ✎ editor: keep the name, store how it is counted
        var gi = +e.target.dataset.ged, fd = new FormData(e.target), g = F.goals[gi], nm = String(fd.get('text') || '').trim();
        if (!g || !nm) return;
        g.text = nm; g.kind = fd.get('kind') === 'auto' ? undefined : fd.get('kind');
        g.target = Number(fd.get('target')) > 0 ? Number(fd.get('target')) : undefined; g.per = fd.get('per') || undefined;
        g.days = fd.get('days') === '7' ? 7 : undefined; g.acct = fd.get('acct') || undefined;
        EG = null; delete GV[gi]; drawFocus(); refreshGoals(); return;
      }
      var i = e.target.querySelector('input'), v = i.value.trim(); if (!v) return;
      if (e.target.dataset.add === 'fix') F.fixes.push({ id: '', text: v, days: {} }); else F.goals.push({ id: '', text: v, pct: 0 });
      drawFocus(); save(); var n = c.querySelector('[data-add="' + e.target.dataset.add + '"] input'); if (n) n.focus();
      if (e.target.dataset.add === 'goal') refreshGoals();
    });
    c.addEventListener('input', function (e) { if (e.target.classList.contains('sc-note')) { F.notes = e.target.value; save(); } });
  }

  // ---------- sessions globe ----------
  var SES = [['Sydney', 'Australia/Sydney', 7, 16, 151.2, -33.9], ['Tokyo', 'Asia/Tokyo', 9, 18, 139.7, 35.7], ['London', 'Europe/London', 8, 17, -0.1, 51.5], ['New York', 'America/New_York', 8, 17, -74, 40.7]];
  // ?sesAt=2026-12-08T13:30:00Z on the page shows the card at another moment (screenshots only)
  var AT = (location.search.match(/[?&]sesAt=([^&]+)/) || [])[1], AT0 = AT ? Date.parse(decodeURIComponent(AT)) - Date.now() : 0;
  function nowMs() { return Date.now() + AT0; }
  function sesNow() {
    var n = nowMs();
    return SES.map(function (s) {
      var d = new Date(new Date(n).toLocaleString('en-US', { timeZone: s[1] })), h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600, wd = d.getDay();
      var on = wd > 0 && wd < 6 && h >= s[2] && h < s[3], next = 0, end = 0;
      if (on) { var e = new Date(d); e.setHours(s[3], 0, 0, 0); end = e - d; }
      else for (var k = 0; k < 8; k++) {   // next weekday open in the session's own clock
        var c = new Date(d); c.setDate(c.getDate() + k); c.setHours(s[2], 0, 0, 0);
        if (c > d && c.getDay() > 0 && c.getDay() < 6) { next = c - d; break; }
      }
      return { name: s[0], lon: s[4], lat: s[5], on: on, next: next, end: end, time: pad(d.getHours()) + ':' + pad(d.getMinutes()) };
    });
  }
  function hm(ms) { var m = Math.max(0, Math.ceil(ms / 6e4)); return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
  function sessions() {
    var c = L.querySelector('.sc-ses'), S = sesNow(), on = S.filter(function (s) { return s.on; }), lb = L.querySelector('.sc-seslbl');
    if (on.length) {   // only the session(s) open now; two at once = an overlap
      if (lb) lb.textContent = on.length > 1 ? 'Sessions · live overlap' : 'Sessions · live';
      c.innerHTML = on.map(function (s) {
        return '<div class="on"><span><i></i>' + s.name + '<small>' + s.time + ' local</small></span><em>Ends in <b>' + hm(s.end) + '</b></em></div>';
      }).join('');
    } else {
      var nx = S.filter(function (s) { return s.next; }).sort(function (a, b) { return a.next - b.next; })[0];
      if (lb) lb.textContent = 'Sessions · market closed';
      c.innerHTML = nx ? '<div class="off"><span><i></i>Market closed<small>' + nx.name + ' opens next</small></span><em>Live in <b>' + hm(nx.next) + '</b></em></div>' : '';
    }
    return S;
  }
  function globe() {
    var cv = L.querySelector('.sc-globe'), x = cv.getContext('2d'), R0 = 118, C = 125, dots = null, rot = -40, tilt = 25, drag = null, S = sessions();
    cv.width = cv.height = 500; x.scale(2, 2);
    fetch('/side/globe-dots.json').then(function (r) { return r.json(); }).then(function (a) { dots = a; });
    // center on the open session(s)
    var open = S.filter(function (s) { return s.on; });
    if (!open.length) open = S.filter(function (s) { return s.next; }).sort(function (a, b) { return a.next - b.next; }).slice(0, 1);   // closed: face the next open
    if (open.length) rot = -open.reduce(function (a, s) { return a + s.lon; }, 0) / open.length;
    var rad = Math.PI / 180;
    function sun() {   // where the sun is overhead right now
      var n = new Date(), doy = (Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()) - Date.UTC(n.getUTCFullYear(), 0, 0)) / 864e5;
      return [(12 - n.getUTCHours() - n.getUTCMinutes() / 60) * 15, 23.44 * Math.sin(2 * Math.PI * (doy - 81) / 365)];
    }
    function proj(lon, lat) {
      var l = (lon + rot) * rad, p = lat * rad, t = tilt * rad;
      var X = Math.cos(p) * Math.sin(l), Y = Math.sin(p), Z = Math.cos(p) * Math.cos(l);
      var y2 = Y * Math.cos(t) - Z * Math.sin(t), z2 = Y * Math.sin(t) + Z * Math.cos(t);
      return [C + X * R0, C - y2 * R0, z2];
    }
    // 20 frames a second is plenty for a slow spin; skip frames while the globe is off screen, the tab is hidden or the page scrolls
    var seen = true, lastF = 0, acc = '';
    if (window.IntersectionObserver) new IntersectionObserver(function (e) { seen = e[0].isIntersecting; }).observe(cv);
    function frame(now) {
      requestAnimationFrame(frame);
      if (!seen || document.hidden || (now && now - lastF < 50) || !calm(now)) return;
      lastF = now || 0;
      if (!acc) acc = getComputedStyle(root).getPropertyValue('--accent').trim() || '#ff5a1f';
      x.clearRect(0, 0, 250, 250);
      var g = x.createRadialGradient(C - 40, C - 50, 10, C, C, R0);
      g.addColorStop(0, '#26262c'); g.addColorStop(1, '#060608');
      x.fillStyle = g; x.beginPath(); x.arc(C, C, R0, 0, 7); x.fill();
      var sn = sun(), sl = sn[0] * rad, sp = sn[1] * rad, sv = [Math.cos(sp) * Math.sin(sl), Math.sin(sp), Math.cos(sp) * Math.cos(sl)];
      if (dots) for (var i = 0; i < dots.length; i += 2) {
        var q = proj(dots[i], dots[i + 1]); if (q[2] <= 0) continue;
        var l = dots[i] * rad, p = dots[i + 1] * rad, lit = Math.cos(p) * Math.sin(l) * sv[0] + Math.sin(p) * sv[1] + Math.cos(p) * Math.cos(l) * sv[2];
        x.fillStyle = 'rgba(255,255,255,' + ((lit > 0 ? 0.55 : 0.2) * (0.35 + 0.65 * q[2])).toFixed(3) + ')';
        x.fillRect(q[0] - 0.9, q[1] - 0.9, 1.8, 1.8);
      }
      var tnow = Date.now() / 600;
      S.forEach(function (s) {
        var q = proj(s.lon, s.lat); if (q[2] <= 0) return;
        if (s.on) { var rr = 10 + 6 * (0.5 + 0.5 * Math.sin(tnow)); x.globalAlpha = 0.35; x.fillStyle = acc; x.beginPath(); x.arc(q[0], q[1], rr, 0, 7); x.fill(); x.globalAlpha = 1; }
        x.fillStyle = s.on ? acc : '#71717a'; x.beginPath(); x.arc(q[0], q[1], s.on ? 3.6 : 2.6, 0, 7); x.fill();
      });
      x.strokeStyle = 'rgba(255,255,255,.16)'; x.lineWidth = 1; x.beginPath(); x.arc(C, C, R0, 0, 7); x.stroke();
      if (!drag) rot += 0.08;
    }
    cv.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY, r: rot, t: tilt }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', function (e) { if (drag) { rot = drag.r + (e.clientX - drag.x) * 0.5; tilt = Math.max(-60, Math.min(60, drag.t + (e.clientY - drag.y) * 0.4)); } });
    cv.addEventListener('pointerup', function () { drag = null; });
    setInterval(function () { S = sessions(); acc = ''; }, 15000);
    frame();
  }

  // ---------- right column ----------
  function right() {
    var h = '<div class="sc-card" data-w="quote"><div class="sc-lbl">Today\'s thought</div><div class="sc-quote">“' + D.quote + '”</div></div>';
    // the car sits right under the quote so it is on screen without scrolling the column (owner, 2026-11-22)
    h += '<div class="sc-card sc-garage" data-w="garage"><canvas aria-label="3D car you can turn"></canvas><span class="sc-hint"></span></div>';
    if (D.last) {
      var dt = new Date(D.last.day + 'T12:00:00'), lab = dt.toLocaleString('en', { weekday: 'short' }) + ' ' + dt.getDate() + ' ' + dt.toLocaleString('en', { month: 'short' });
      var L0 = D.last, rr = L0.backR != null ? L0.backR : (L0.r != null && L0.r < 0 ? -L0.r : null);
      if (L0.net < 0) {
        // never a big red number: show the way back
        h += '<div class="sc-card" data-w="last"><div class="sc-lbl">Bounce back · after ' + lab + '</div>'
          + (rr != null ? '<div class="sc-pl">+' + rr + 'R</div><div class="sc-sub">is all it takes at 1% risk to win back ' + esc(L0.lost) + '.' + (rr > 1.5 ? ' Two clean ' + Math.round(rr / 2 * 10) / 10 + 'R trades do it too.' : ' One good trade.') + '</div>'
            : '<div class="sc-pl">One good trade</div><div class="sc-sub">Small size, your best setup only. ' + esc(L0.lost) + ' comes back one trade at a time.</div>')
          + '<div class="sc-sub" style="margin-top:10px;color:#d4d4d8">Lost the battle, not the war. Trade your plan today.</div></div>';
      } else {
        h += '<div class="sc-card" data-w="last"><div class="sc-lbl">Last session · ' + lab + '</div><div class="sc-pl sc-pos">' + esc(L0.text) + '</div>'
          + '<div class="sc-sub">' + L0.n + ' trade' + (L0.n > 1 ? 's' : '') + ' · ' + L0.wins + ' win' + (L0.wins === 1 ? '' : 's') + (L0.r != null ? ' · ' + (L0.r > 0 ? '+' : '') + L0.r + 'R' : '') + '</div>'
          + '<div class="sc-mini">' + L0.trades.map(function (t) { return '<span class="' + (t.net >= 0 ? 'sc-pos' : '') + '">' + (t.r != null ? (t.r > 0 ? '+' : '') + Math.round(t.r * 10) / 10 + 'R' : (t.net >= 0 ? 'Win' : 'Loss')) + '</span>'; }).join('') + '</div></div>';
      }
    }
    var w = D.watch || [];
    h += '<div class="sc-card" data-w="watch"><div class="sc-lbl">Watch out today</div>' + (w.length
      ? '<div class="sc-wt"><div class="sc-lbl" style="color:#ffb08a">Your #1 repeat mistake</div><div class="sc-wt-h">' + esc(w[0].title) + '</div><p>' + esc(w[0].text) + '</p>' + (w[0].fix ? '<p class="sc-wt-fix">Today: ' + esc(w[0].fix) + '</p>' : '') + '</div>'
        + w.slice(1).map(function (m) { return '<div class="sc-mis"><span>' + esc(m.title) + (m.tag ? '<small>' + esc(m.tag) + '</small>' : '') + '</span>' + (m.cost ? '<b>' + esc(m.cost) + '</b>' : '') + '</div>'; }).join('')
      : '<p class="sc-sub" style="margin:10px 0 0">' + (D.watchNeed ? 'Log ' + D.watchNeed + ' more trades and your repeat mistakes show here.' : D.last ? 'No repeat mistakes in your last 90 days. Keep it that way.' : 'Connect your MT5 account and your repeat mistakes show here.') + '</p>') + '</div>';
    R.innerHTML = h;
    var g = R.querySelector('.sc-garage canvas');
    // the 3D car is the heaviest thing on the page: start it only after the page has loaded and gone quiet,
    // so switching pages stays smooth, then fade it in
    // wait while the journal P&L intro is on screen so it stays smooth
    var go = function () { if (document.querySelector('.plx')) { setTimeout(go, 400); return; } go2(); };
    var go2 = function () {
      var card = document.querySelector('.sc-garage'); if (!card) return;
      import('/side/garage.js' + VER).then(function (m) { if (card.isConnected) GAR = m.default(card); }).catch(function () { card.remove(); });
    };
    // another car picked in Customize: take the old one out of the garage and roll the new one in
    newCar = function () {
      var old = document.querySelector('.sc-garage'); if (!old) return;
      if (GAR && GAR.dispose) GAR.dispose();
      GAR = null;
      var card = el('div', 'sc-card sc-garage', '<canvas aria-label="3D car you can turn"></canvas><span class="sc-hint"></span>');
      card.setAttribute('data-w', 'garage'); old.replaceWith(card); go2();
    };
    var idle = function () { setTimeout(function () { (window.requestIdleCallback || function (f) { setTimeout(f, 1); })(go, { timeout: 2500 }); }, 700); };
    var start = function () { if (document.readyState === 'complete') idle(); else addEventListener('load', idle, { once: true }); };
    if ('IntersectionObserver' in window) { var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); start(); } }); io.observe(g); } else start();
  }

  // ---------- My gallery: the last cards saved in Share Studio, fanned out ----------
  function gallery() {
    var g = document.querySelector('.sc-gal'); if (!g) return;
    fetch('/journal/studio/gallery.json', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j) return;
      var c = (j.cards || []).filter(function (x) { return !x.w || x.h > x.w; }).slice(0, 3), n = (j.cards || []).length;
      var fan = c.length ? '<a class="sc-fan" href="/journal/studio#gallery" aria-label="Open my gallery">' + [c[1], c[0], c[2]].map(function (x, i) { return x ? '<img class="f' + i + '" src="' + esc(x.src) + '" alt="">' : ''; }).join('') + '</a>'
        + '<div class="sc-sub sc-gcap">' + esc(c[0].label || 'Latest card') + '</div>'
        : '<div class="sc-sub sc-gcap">Cards you save in Share Studio show up here.</div>';
      g.innerHTML = '<div class="sc-gh"><span class="sc-lbl">My gallery</span><span class="sc-lbl">' + (n ? n + (n === 1 ? ' card' : ' cards') : '') + '</span></div>' + fan
        + '<div class="sc-gb"><a class="sc-gadd" href="/journal/studio">+ Add a card</a>' + (n ? '<a class="sc-gall" href="/journal/studio#gallery">See all</a>' : '') + '</div>';
      g.hidden = false;
    }).catch(function () {});
  }

  fetch('/api/side', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (d) {
    D = d; F = d.focus || { fixes: [], goals: [], notes: '' };
    var keepRail = L.querySelector(':scope > aside.acct-rail');
    L.innerHTML = '<div class="sc-card sc-focus" data-w="focus"></div><div class="sc-card sc-gal" data-w="gallery" hidden></div><div class="sc-card" data-w="sessions"><div class="sc-lbl sc-seslbl">Sessions · live</div><canvas class="sc-globe" aria-label="World map of the market sessions"></canvas><div class="sc-ses"></div></div>';
    if (keepRail) L.insertBefore(keepRail, L.firstChild);
    gallery(); addEventListener('gallery:change', gallery); drawFocus(); focusEvents(); (function g() { if (document.querySelector('.plx')) setTimeout(g, 400); else globe(); })(); right();
    window.dispatchEvent(new CustomEvent('side:ready'));
  }).catch(function () {});
  }
})();
