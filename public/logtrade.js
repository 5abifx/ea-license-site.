// Log trade + review chips: own chips, the live "record" column, and the draft kept on this device.
(() => {
  if (window.__lt) return; window.__lt = 1;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const store = { get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }, del(k) { try { localStorage.removeItem(k); } catch {} } };
  const ago = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

  // journal page: "Untitled trade" strip when a draft is waiting
  $$('#lt-draft').forEach((el) => {
    const d = store.get(el.dataset.draft);
    if (!d || !d.at) return;
    const sym = (d.f.find(([k]) => k === 'symbol') || [])[1];
    const side = (d.f.find(([k]) => k === 'side') || [])[1];
    $('b', el).textContent = sym ? `Untitled trade · ${sym} ${side === 'SELL' ? 'Sell' : 'Buy'}` : 'Untitled trade';
    $('.muted', el).textContent = `Draft saved on this device · ${ago(d.at)}`;
    el.hidden = false;
    $('[data-lt-del]', el).onclick = () => { store.del(el.dataset.draft); el.hidden = true; };
  });

  // a chip for a word the trader typed
  const addChip = (box, name, v, bad) => {
    v = v.replace(/[<>]/g, '').trim().slice(0, 30);
    if (!v) return;
    const have = $$(`input[name="${name}"]`, box.closest('form') || document).find((i) => i.value.toLowerCase() === v.toLowerCase());
    if (have) { have.checked = true; have.dispatchEvent(new Event('change', { bubbles: true })); return; }
    const l = document.createElement('label'); l.className = 'lt-chip' + (bad ? ' bad' : '') + ' lt-new';
    const i = document.createElement('input'); i.type = 'checkbox'; i.name = name; i.value = v; i.checked = true;
    const s = document.createElement('span'); s.textContent = v; l.append(i, s); box.append(l);
    i.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const ownBox = (inp) => { const name = inp.name.replace(/_own$/, ''); const blk = inp.closest('.lt-blk'); const boxes = $$(`.lt-chips[data-own="${name}"]`, blk); return { name, box: boxes[0] }; };
  const commit = (inp) => { const { name, box } = ownBox(inp); if (!box) return; inp.value.split(/[,;]+/).forEach((v) => addChip(box, name, v, name === 'mist')); inp.value = ''; };
  $$('.lt-own').forEach((inp) => {
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commit(inp); } });
    inp.addEventListener('blur', () => commit(inp));
  });
  $$('form').forEach((f) => { if ($('.lt-own', f)) f.addEventListener('submit', () => $$('.lt-own', f).forEach(commit)); });

  // ---------- Log trade page: one question at a time (same feel as the Planner) ----------
  const form = $('#lt-form');
  if (!form) return;
  const root = form.closest('.dp'); root.classList.add('js');
  const key = form.dataset.draft;
  const allSteps = $$('.dp-step', form), allRecs = $$('.dp-rec', form);
  const bar = $('.dp-bar', form), cta = $('.dp-cta', form), back = $('[data-back]', form);
  const val = (n) => { const el = form.elements[n]; return el ? (el.value ?? '') : ''; };
  const kindV = () => { const k = document.querySelector('input[name="kind"]:checked'); return k ? k.value : 'trade'; };
  const checked = (n) => $$(`input[name="${n}"]:checked`, form).map((i) => i.value);
  const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
  const label = (i) => { const s = i.closest('label').querySelector('span'); return (s ? s.textContent : i.value).trim(); };
  let at = 0, steps = [], ready = false;

  // the steps for this kind (trade or no-trade day)
  const pickSteps = () => { const k = kindV() === 'none' ? 'n' : 't'; steps = allSteps.filter((s) => !s.dataset.k || s.dataset.k === k); };
  // one short line per step for the record column
  const LINE = {
    pair: () => { const s = val('symbol').toUpperCase(), acc = $('input[name="account"]:checked', form); return [s ? `${s} · ${val('side') === 'SELL' || checked('side')[0] === 'SELL' ? 'Sell' : 'Buy'}` : '', acc ? label(acc) : ''].filter(Boolean).join(' · '); },
    why: () => [...checked('why'), val('day')].filter(Boolean).join(' · '),
    price: () => { const e = val('entry'), x = val('exit'), l = val('lots'); return [e && x ? `${e} → ${x}` : e || x, l && `${l} lots`, rr() !== '-' && `RR ${rr()}`].filter(Boolean).join(' · '); },
    net: () => { const p = num(val('net')); return p === null ? '' : `${p < 0 ? '−' : '+'}$${Math.abs(p).toFixed(2)}`; },
    plan: () => [checked('followed')[0], val('setup').trim()].filter(Boolean).join(' · '),
    feel: () => checked('feel').join(', '),
    mist: () => checked('mist').join(', '),
    grade: () => checked('grade')[0] || '',
    notes: () => val('notes').trim().split('\n')[0].slice(0, 70),
  };
  function rr() {
    const en = num(val('entry')), sl = num(val('sl')), tp = num(val('tp'));
    return en && sl && tp && en !== sl ? `1 : ${(Math.abs(tp - en) / Math.abs(en - sl)).toFixed(1)}` : '-';
  }
  function record() {
    const none = kindV() === 'none';
    const keys = steps.map((s) => s.dataset.step);
    allRecs.forEach((r) => {
      const k = r.dataset.rec, i = keys.indexOf(k);
      r.hidden = i < 0; r.classList.toggle('now', i === at);
      const b = $('b', r), t = LINE[k] ? LINE[k]() : '';
      if (b.textContent !== t) b.textContent = t;
      const n = r.querySelector('b'); if (k === 'net') n.className = num(val('net')) === null ? '' : num(val('net')) < 0 ? 'neg' : 'pos';
    });
    const rrEl = $('[data-rr]', form); if (rrEl) rrEl.textContent = rr();
    const h = $('[data-rh]', form); if (h) h.textContent = none ? 'No-trade day' : 'New trade';
    return keys.filter((k) => LINE[k] && LINE[k]()).length;
  }
  function go(i) {
    at = Math.max(0, Math.min(steps.length - 1, i));
    allSteps.forEach((s) => s.classList.toggle('on', s === steps[at]));
    if (bar.children.length !== steps.length) bar.innerHTML = steps.map(() => '<i></i>').join('');
    [...bar.children].forEach((b, k) => { b.className = k < at ? 'done' : k === at ? 'now' : ''; });
    steps.forEach((s, k) => { const eb = $('[data-eb]', s); eb.textContent = `Step ${k + 1} of ${steps.length} · ${$$('.dp-rec', form).find((r) => r.dataset.rec === s.dataset.step).querySelector('span').textContent}`; });
    back.classList.toggle('on', at > 0);
    cta.classList.toggle('last', at === steps.length - 1);
    record();
    const f = steps[at].querySelector('input[inputmode], input[name=symbol], textarea');
    if (f && window.matchMedia('(pointer: fine)').matches) setTimeout(() => f.focus({ preventScroll: true }), 60);
    if (ready && window.innerWidth < 760) window.scrollTo({ top: 0, behavior: 'smooth' });
    ready = true;
  }
  const setKind = () => { const cur = steps[at] && steps[at].dataset.step; pickSteps(); const i = steps.findIndex((s) => s.dataset.step === cur); go(i < 0 ? 0 : i); };
  $('[data-next]', form).addEventListener('click', () => go(at + 1));
  $('[data-skip]', form).addEventListener('click', () => go(at + 1));
  back.addEventListener('click', () => go(at - 1));
  allRecs.forEach((r) => r.addEventListener('click', () => { const i = steps.findIndex((s) => s.dataset.step === r.dataset.rec); if (i >= 0) go(i); }));
  $$('input[name="kind"]').forEach((k) => k.addEventListener('change', () => { setKind(); save(); }));
  $$('[data-sym]', form).forEach((b) => b.addEventListener('click', () => { form.elements.symbol.value = b.dataset.sym; record(); save(); }));
  // Enter in a short field moves on instead of saving half a trade
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.target.classList.contains('lt-own') && at < steps.length - 1) { e.preventDefault(); go(at + 1); } });
  // a missing must-have sends the trader back to its step instead of a page reload with an error
  form.addEventListener('submit', (e) => {
    if (kindV() === 'none') return;
    const need = !val('symbol').trim() ? 'pair' : num(val('net')) === null ? 'net' : '';
    if (!need) return;
    e.preventDefault();
    go(steps.findIndex((s) => s.dataset.step === need));
    const f = steps[at].querySelector(need === 'pair' ? 'input[name=symbol]' : 'input[name=net]');
    f.classList.add('lt-need'); f.focus(); setTimeout(() => f.classList.remove('lt-need'), 1600);
  });

  // draft: every change is kept on this device until Save
  const fields = () => [...new FormData(form).entries()].filter(([k, v]) => !/_own$/.test(k) && typeof v === 'string');
  const blank = JSON.stringify(fields());
  let t0 = 0;
  function save() {
    const f = fields();
    if (JSON.stringify(f) === blank) return;
    store.set(key, { at: Date.now(), f, n: record() });
    $('.lt-st', form).classList.add('on');
  }
  form.addEventListener('input', () => { record(); clearTimeout(t0); t0 = setTimeout(save, 400); });
  form.addEventListener('change', () => { record(); clearTimeout(t0); t0 = setTimeout(save, 200); });
  form.addEventListener('submit', (e) => { if (!e.defaultPrevented) store.del(key); });

  const restore = (d) => {
    $$('input[type=checkbox],input[type=radio]', form).forEach((i) => { i.checked = false; });
    $$('input[name="kind"]').forEach((i) => { i.checked = i.value === 'trade'; });
    const multi = {};
    d.f.forEach(([k, v]) => {
      const els = $$(`[name="${k}"]`, k === 'kind' ? document : form);
      if (!els.length) return;
      if (els[0].type === 'checkbox' || els[0].type === 'radio') {
        const hit = els.find((e) => e.value === v);
        if (hit) hit.checked = true;
        else if (els[0].type === 'checkbox') { const box = els[0].closest('.lt-chips'); if (box) addChip(box, k, v, k === 'mist'); }
      } else { multi[k] = (multi[k] || 0); if (els[multi[k]]) els[multi[k]].value = v; multi[k]++; }
    });
    if (!$('input[name="side"]:checked', form)) $('input[name="side"]', form).checked = true;
    if (!$('input[name="account"]:checked', form)) $('input[name="account"]', form).checked = true;
    setKind(); $('.lt-st', form).classList.add('on');
  };

  pickSteps(); go(0);
  const d = store.get(key);
  const dlg = $('#lt-dlg');
  if (d && d.f && dlg) {
    const sym = (d.f.find(([k]) => k === 'symbol') || [])[1];
    const side = (d.f.find(([k]) => k === 'side') || [])[1];
    const none = (d.f.find(([k]) => k === 'kind') || [])[1] === 'none';
    $('[data-d="t"]', dlg).textContent = none ? 'No-trade day' : sym ? `Untitled trade · ${sym} ${side === 'SELL' ? 'Sell' : 'Buy'}` : 'Untitled trade';
    $('[data-d="s"]', dlg).textContent = `${d.n || 0} answered · ${ago(d.at)}`;
    dlg.hidden = false;
    const close = () => { dlg.classList.add('out'); setTimeout(() => { dlg.hidden = true; }, 220); };
    $('[data-d="go"]', dlg).onclick = () => { restore(d); close(); };
    $('[data-d="new"]', dlg).onclick = () => { store.del(key); close(); };
    $('[data-d="go"]', dlg).focus();
    dlg.addEventListener('keydown', (e) => { if (e.key === 'Escape') { restore(d); close(); } });
  }
})();
