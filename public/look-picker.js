// Appearance page (/appearance): tiles, sliders and colour dots that drive public/look.js live, then save to the account.
(function () {
  'use strict';
  const LK = window.LOOK; if (!LK) return;
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  let S = LK.state;

  /* save: debounced POST, the page never reloads */
  let tSave = 0;
  const say = (t) => { const el = $('#apSaved'); if (el) el.textContent = t; };
  function send() {
    tSave = 0;
    const body = new URLSearchParams({ look: JSON.stringify(S) });
    // keepalive: a save started just as the member opens another page still reaches the server
    return fetch('/appearance', { method: 'POST', body, credentials: 'same-origin', keepalive: true, headers: { 'content-type': 'application/x-www-form-urlencoded' } })
      .then((r) => { if (!r.ok) throw 0; return r.json(); })
      .then((j) => { document.dispatchEvent(new CustomEvent('look:saved', { detail: j && j.look })); say('Saved to your account.'); })
      .catch(() => { say('Could not save. Check your connection and try again.'); });
  }
  function save() { clearTimeout(tSave); say('Saving…'); tSave = setTimeout(send, 400); }
  // leaving within the 400 ms wait (another page, closing the tab): save now instead of dropping the change
  const flush = () => { if (tSave) { clearTimeout(tSave); send(); } };
  addEventListener('swap:leave', flush); addEventListener('pagehide', flush);
  // the change shows at once everywhere on the page (background, side cards, 3D car): public/look.js sends 'look:change'
  function set(patch, noSave) { Object.assign(S, patch); LK.apply(S); sync(); if (!noSave) save(); }

  /* tiles */
  function tile(p, host, photo) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'ap-tile'; b.dataset.bg = p.id;
    b.innerHTML = `<span class="th">${photo ? `<img alt="" loading="lazy" src="${p.src}">` : '<canvas width="200" height="125"></canvas>'}<span class="tag">${p.tag}</span></span><span class="nm">${p.name}</span>`;
    host.appendChild(b); b.onclick = () => set({ bg: p.id });
    if (!photo) {
      const cv = b.querySelector('canvas'), cx = cv.getContext('2d'); const still = () => p.draw(cx, 200, 125, 3); still(); let raf, st;
      b.onmouseenter = () => { if (p.still) return; st = performance.now(); const f = (n) => { p.draw(cx, 200, 125, 3 + (n - st) / 1000); raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); };
      b.onmouseleave = () => { cancelAnimationFrame(raf); still(); };
    }
  }
  LK.PHOTO.forEach((p) => tile(p, p.grp === 'car' ? $('#apCars') : $('#apScenes'), true));
  LK.LIVE.forEach((p) => tile(p, $('#apLive'), false));
  $('[data-bg="none"]').onclick = () => set({ bg: 'none' });

  const gth = $('#apGradTh').getContext('2d');
  const drawGradTh = () => { const g = gth.createLinearGradient(0, 0, 160, 100); g.addColorStop(0, S.g1); g.addColorStop(1, S.g2); gth.fillStyle = g; gth.fillRect(0, 0, 160, 100); };
  const PAIRS = [['#ff5a1f', '#1a1033'], ['#26c6a0', '#06121a'], ['#d4a64a', '#0d0b08'], ['#e9ecf2', '#8d95a6'], ['#3b5bdb', '#0b0b14'], ['#f0464b', '#120607']];
  $('#apGrad').onclick = () => {
    let i = PAIRS.findIndex((p) => p[0] === S.g1 && p[1] === S.g2);
    i = S.bg === 'grad' ? (i + 1) % PAIRS.length : Math.max(0, i);
    set({ bg: 'grad', g1: PAIRS[i][0], g2: PAIRS[i][1] }); drawGradTh();
  };
  $('#apColour').value = S.colour;
  $('#apColour').oninput = (e) => { $('#apColourTh').style.background = e.target.value; set({ bg: 'colour', colour: e.target.value }); };
  $('#apUpload').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 60 * 1024 * 1024) { $('#apSaved').textContent = 'That file is over 60 MB. Pick a smaller one.'; return; }
    if (!(await LK.useFile(f))) { $('#apSaved').textContent = 'That file could not be opened. Try a JPG, PNG or MP4.'; return; }
    await LK.saveUpload(f); showUploadThumb(f); set({ bg: 'upload' });
  };
  function showUploadThumb(f) { if (f && /^image\//.test(f.type)) $('#apUpTh').style.background = `center/cover url(${URL.createObjectURL(f)})`; }
  LK.readUpload().then(showUploadThumb);

  /* accent dots */
  function dots(list, host, metal) {
    list.forEach(([id, name, h]) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ap-dot' + (metal ? ' metal' : ''); b.dataset.acc = id; b.title = name;
      b.setAttribute('aria-label', name + (metal ? ' metallic' : ' matte'));
      b.style.background = metal ? LK.metalFill(h) : h; b.style.setProperty('--ck', LK.CR(LK.hex2(h), [255, 255, 255]) > 2.2 ? '#fff' : '#0b0b0e');
      b.onclick = () => set({ accent: id }); host.appendChild(b);
    });
  }
  dots(LK.METAL, $('#apMetal'), true); dots(LK.MATTE, $('#apMatte'), false);
  const pk = document.createElement('label'); pk.className = 'ap-dot pick'; pk.title = 'Any colour';
  pk.innerHTML = '<input type="color" id="apAccPick" value="#ff5a1f" aria-label="Pick any accent colour">'; $('#apMatte').appendChild(pk);
  $('#apAccPick').oninput = (e) => set({ accent: 'c-' + e.target.value });

  /* profit / loss colours: presets or any two colours */
  $$('#apPL [data-pl]').forEach((b) => { b.onclick = () => { const [pos, neg] = (b.dataset.pl || ',').split(','); set({ pos: pos || '', neg: neg || '' }); }; });
  $('#apPos').oninput = (e) => set({ pos: e.target.value, neg: S.neg || '#f0464b' });
  $('#apNeg').oninput = (e) => set({ pos: S.pos || '#26c6a0', neg: e.target.value });
  function syncPL() {
    const pos = S.pos || '#26c6a0', neg = S.neg || '#f0464b', key = S.pos && S.neg ? S.pos + ',' + S.neg : '';
    $$('#apPL [data-pl]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pl === key)));
    $('#apPos').value = pos; $('#apNeg').value = neg;
    $('#apPLv .p').style.color = pos; $('#apPLv .n').style.color = neg;
    // both must read on the dark panels and look different from each other
    const bg = [11, 11, 14], P = LK.hex2(pos), N = LK.hex2(neg);
    const dist = Math.hypot(P[0] - N[0], P[1] - N[1], P[2] - N[2]);
    const h = $('#apPLh'), msg = LK.CR(P, bg) < 3 || LK.CR(N, bg) < 3 ? 'One of these is hard to read on the dark panels. Pick a lighter shade.' : dist < 90 ? 'These two look alike. Pick colours that are easy to tell apart.' : '';
    h.textContent = msg; h.hidden = !msg;
  }

  /* tabs (same as Share Studio); last tab remembered on this device */
  const showTab = (t) => { $$('.ap-tabs [data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === t))); $$('.ap-body [data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== t; }); try { localStorage.setItem('apTab', t); } catch (e) {} };
  $$('.ap-tabs [data-tab]').forEach((b) => { b.onclick = () => showTab(b.dataset.tab); });
  try { const t = location.hash.slice(1) || localStorage.getItem('apTab'); if (t && document.querySelector('.ap-body [data-pane="' + t + '"]')) showTab(t); } catch (e) {}

  /* panel tint, motion, sliders */
  $$('#apPanel button').forEach((b) => { b.onclick = () => set({ panel: b.dataset.v }); });
  $('#apMotion').onclick = () => set({ motion: !S.motion });
  $$('#apPaint button').forEach((b) => { b.onclick = () => set({ paint: b.dataset.v }); });
  $$('#apCar button').forEach((b) => { b.onclick = () => set({ car: b.dataset.v }); });
  $$('#apCalm button').forEach((b) => { b.onclick = () => set({ calm: b.dataset.v === '1' }); });
  const supOn = () => { try { return localStorage.getItem('supHide') !== '1'; } catch (e) { return true; } };
  const supMark = () => $$('#apSup button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.v === '1') === supOn())));
  $$('#apSup button').forEach((b) => { b.onclick = () => { const on = b.dataset.v === '1'; try { localStorage.setItem('supHide', on ? '0' : '1'); } catch (e) {} window.dispatchEvent(new CustomEvent('sup:show', { detail: { show: on } })); supMark(); }; });
  supMark();
  const pdOn = () => { try { return localStorage.getItem('pcDock') !== '0'; } catch (e) { return true; } };
  const pdMark = () => $$('#apPcDock button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.v === '1') === pdOn())));
  $$('#apPcDock button').forEach((b) => { b.onclick = () => { const v = b.dataset.v === '1'; try { localStorage.setItem('pcDock', v ? '1' : '0'); } catch (e) {} document.documentElement.classList.toggle('pcdock', v); pdMark(); }; });
  pdMark();
  $$('#apSide button').forEach((b) => { b.onclick = () => set({ side: b.dataset.v }); });
  $$('#apOneR button').forEach((b) => { b.onclick = () => set({ oneR: b.dataset.v === '1' }); });
  [['apDepth', 'depth'], ['apDim', 'dim'], ['apBlur', 'blur']].forEach(([id, k]) => { const el = $('#' + id); el.value = S[k]; el.oninput = () => set({ [k]: +el.value }); });

  // Side cards are saved on the account, but each screen can only show them when it has room (public/side.css):
  // say so here, so a laptop that shows "Cards on sides" picked but no cards explains itself
  const SIDE_FIT = matchMedia('(min-width: 1280px) and (pointer: fine)'), SIDE_ANY = matchMedia('(min-width: 1200px) and (pointer: fine)');
  function sideNote() {
    const el = $('#apSideNote'); if (!el) return;
    const want = S.side || (screen.width >= 1920 ? 'one' : 'slide'), w = innerWidth;
    const t = !SIDE_ANY.matches ? (matchMedia('(pointer: fine)').matches ? `This window is ${w}px wide. Side cards show from 1200px: make the window wider or zoom out (Ctrl or ⌘ and minus).` : 'Side cards are for computers. Phones and tablets keep the full page.')
      : (want === 'pin' || want === 'one') && !SIDE_FIT.matches ? `This window is ${w}px wide, too narrow to keep cards on both sides (needs 1280px), so here they slide in from the edge. Zoom out (Ctrl or ⌘ and minus) to pin them.` : '';
    el.textContent = t; el.hidden = !t;
  }
  [SIDE_FIT, SIDE_ANY].forEach((m) => m.addEventListener && m.addEventListener('change', sideNote));
  function sync() {
    syncPL();
    $$('.ap-tile[data-bg]').forEach((b) => b.classList.toggle('on', b.dataset.bg === S.bg));
    $$('#apPanel button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === S.panel));
    $$('.ap-dot[data-acc]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.acc === S.accent));
    $('#apMotion').setAttribute('aria-checked', S.motion);
    $$('#apPaint button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === (S.paint || 'original')));
    $$('#apCar button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === (S.car || 'hyper')));
    $$('#apSide button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === (S.side || (screen.width >= 1920 ? 'one' : 'slide'))));
    sideNote();
    $$('#apOneR button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.v === '1') === !!S.oneR)));
    const oneRow = $('#apOneR'); if (oneRow) oneRow.hidden = (S.side || (screen.width >= 1920 ? 'one' : 'slide')) !== 'one';
    $$('#apCalm button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === (S.calm ? '1' : '0'))));
    [['apDepth', 'depth'], ['apDim', 'dim'], ['apBlur', 'blur']].forEach(([id, k]) => { const el = $('#' + id); $('#' + id + 'O').textContent = S[k]; el.style.setProperty('--v', (S[k] - el.min) / (el.max - el.min) * 100 + '%'); });
    if (S.bg === 'colour') $('#apColourTh').style.background = S.colour;
    if (S.bg === 'none') { $('#apScore').textContent = '-'; $('#apOk').textContent = 'AAA'; $('#apReadTxt').textContent = 'Classic look: white text on near-black panels.'; }
  }
  document.addEventListener('look:measured', (e) => {
    const m = e.detail;
    $('#apScore').textContent = m.contrast.toFixed(1) + ':1';
    $('#apOk').textContent = m.muted >= 7 ? 'AAA' : 'AA';
    $('#apReadTxt').textContent = `Main text ${m.contrast.toFixed(1)}:1, small grey text ${m.muted.toFixed(1)}:1. Titles on the background use ${m.headDark ? 'dark' : 'light'} text.`;
    $('#apAdj').textContent = m.shifted
      ? 'Your accent is a little faint on these panels, so numbers and icons use a brighter shade of it. Buttons keep the exact colour.'
      : 'The site measures your background and picks text colour, panel tint and accent shade so nothing gets lost.';
  });

  /* preview line */
  (function () { let s = 11; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; let v = 0; const pts = []; for (let i = 0; i < 40; i++) { v += (r() - 0.36) * 10; pts.push(v); }
    const mn = Math.min(...pts), mx = Math.max(...pts); const P = pts.map((p, i) => [i / 39 * 390 + 5, 100 - (p - mn) / (mx - mn) * 90]);
    const d = 'M' + P.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join(' L');
    $('.ap-spark .l').setAttribute('d', d); $('.ap-spark .a').setAttribute('d', d + ' L395 110 L5 110 Z'); const e = P[P.length - 1]; $('.ap-spark .e').setAttribute('cx', e[0]); $('.ap-spark .e').setAttribute('cy', e[1]); })();

  drawGradTh(); sync();
})();
