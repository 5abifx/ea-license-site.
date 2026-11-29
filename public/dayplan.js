// Day plan (/journal/day): pre-market plan one question at a time, the "Today's plan" column filling in as the member
// answers, live risk : reward, chart screenshot (paste / drop / pick, shrunk to JPEG before upload), Copy for Discord.
(() => {
  const root = document.querySelector('.dp'); if (!root) return;
  const $ = (s, r = root) => r.querySelector(s), $$ = (s, r = root) => [...r.querySelectorAll(s)];
  const num = (v) => { const n = parseFloat(String(v || '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };

  // copy buttons (Copy for Discord)
  $$('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const el = document.getElementById(b.dataset.copy); if (!el) return;
    const done = () => { const t = b.lastChild.textContent; b.lastChild.textContent = 'Copied'; setTimeout(() => { b.lastChild.textContent = t; }, 1600); };
    try { await navigator.clipboard.writeText(el.value); done(); } catch (e) { el.hidden = false; el.select(); try { document.execCommand('copy'); done(); } catch (e2) { /* left selected */ } el.hidden = true; }
  }));

  const form = $('#dp-flow'); if (!form) return;
  root.classList.add('js');
  const steps = $$('.dp-step'), bars = $$('.dp-bar i'), recs = $$('.dp-rec'), cta = $('.dp-cta'), back = $('[data-back]');
  let at = 0;

  // reward : risk per leg
  const legOf = (k) => ({ idea: (form[k + '_idea'] || {}).value || '', e: num(form[k + '_e']?.value), s: num(form[k + '_s']?.value), t: num(form[k + '_t']?.value) });
  const rr = (p) => (p.e && p.s && p.t && p.e !== p.s ? Math.round(Math.abs(p.t - p.e) / Math.abs(p.e - p.s) * 10) / 10 : null);
  const side = (p) => (p.e && p.s ? (p.s > p.e ? 'Sell' : 'Buy') : '');
  const fmt = (v) => (v == null ? '' : v.toLocaleString('en-US', { maximumFractionDigits: 5 }));

  // the left column: a short line per step
  const checked = (n) => $$(`input[name="${n}"]:checked`, form).map((i) => i.value);
  const lines = [
    () => [form.symbol.value.toUpperCase(), $('.dp-drop.has') ? 'Chart added' : ''].filter(Boolean).join(' · '),
    () => checked('read').join(' · '),
    () => (checked('ctrl')[0] ? checked('ctrl')[0] + (checked('ctrl')[0] === 'Nobody yet' ? '' : ' in control') : ''),
    () => { const p = legOf('a'); return side(p) ? `${side(p)} ${fmt(p.e)}${rr(p) ? ' · 1 : ' + rr(p) : ''}` : p.idea.slice(0, 60); },
    () => { const p = legOf('b'); return side(p) ? `${side(p)} ${fmt(p.e)}${rr(p) ? ' · 1 : ' + rr(p) : ''}` : p.idea.slice(0, 60); },
    () => [checked('max')[0] && `${checked('max')[0]} trade${checked('max')[0] === '1' ? '' : 's'}`, checked('risk')[0] && checked('risk')[0] + '%', checked('mind')[0]].filter(Boolean).join(' · '),
  ];
  function record() {
    recs.forEach((r, i) => { r.classList.toggle('now', i === at); $('b', r).textContent = lines[i] ? lines[i]() : ''; });
    const img = $('.dp-drop img'); const shot = $('.dp-drop.has') && img && img.src;
    if (shot) { let th = $('.dp-rec[data-rec="0"] .dp-thumb'); if (!th) { th = document.createElement('img'); th.className = 'dp-thumb'; th.alt = ''; $('.dp-rec[data-rec="0"]').appendChild(th); } if (th.src !== img.src) th.src = img.src; }
    ['a', 'b'].forEach((k) => { const el = $(`[data-rr="${k}"]`); if (el) { const v = rr(legOf(k)); el.textContent = v ? '1 : ' + v : '-'; } });
  }
  function go(i) {
    at = Math.max(0, Math.min(steps.length - 1, i));
    steps.forEach((s, k) => s.classList.toggle('on', k === at));
    bars.forEach((b, k) => { b.className = k < at ? 'done' : k === at ? 'now' : ''; });
    back.classList.toggle('on', at > 0);
    cta.classList.toggle('last', at === steps.length - 1);
    record();
    const f = steps[at].querySelector('textarea:not([readonly]), input[inputmode]:not([readonly])');
    if (f && window.matchMedia('(pointer: fine)').matches) setTimeout(() => f.focus({ preventScroll: true }), 60);
    if (window.innerWidth < 760) root.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  $('[data-next]').addEventListener('click', () => go(at + 1));
  $('[data-skip]').addEventListener('click', () => go(at + 1));
  back.addEventListener('click', () => go(at - 1));
  recs.forEach((r, i) => r.addEventListener('click', () => go(i)));
  form.addEventListener('input', record);
  form.addEventListener('change', (e) => {
    const lab = e.target.closest('[data-hint]'), out = e.target.closest('.dp-step')?.querySelector('[data-hint-out]');
    if (lab && out && e.target.checked !== false) out.textContent = lab.dataset.hint;
    record();
  });
  // Enter in a short field moves on instead of saving half a plan
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && at < steps.length - 1) { e.preventDefault(); go(at + 1); } });

    go(0);

  // ---------- chart screenshot ----------
  const drop = $('[data-drop]'), file = $('[data-file]'), img = $('[data-shot]'), msg = $('[data-shot-msg]');
  if (!drop) return;
  const day = form.d.value;
  function shrink(blob) {
    return new Promise((ok, bad) => {
      const im = new Image(); const url = URL.createObjectURL(blob);
      im.onload = () => {
        const s = Math.min(1, 2000 / im.naturalWidth); const c = document.createElement('canvas');
        c.width = Math.round(im.naturalWidth * s); c.height = Math.round(im.naturalHeight * s);
        const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); c.toBlob((b) => (b ? ok(b) : bad(new Error('no picture'))), 'image/jpeg', 0.86);
      };
      im.onerror = () => { URL.revokeObjectURL(url); bad(new Error('That is not a picture.')); };
      im.src = url;
    });
  }
  async function send(blob) {
    if (!blob || !/^image\//.test(blob.type)) return;
    msg.textContent = 'Adding your chart…';
    try {
      const jpg = await shrink(blob);
      const r = await fetch('/journal/day/chart?d=' + encodeURIComponent(day), { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: jpg, credentials: 'same-origin' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Could not add the picture.');
      img.src = j.url; drop.classList.add('has'); msg.textContent = 'Chart added. Tap it to change it.'; record();
    } catch (e) { msg.textContent = e.message || 'Could not add the picture.'; }
  }
  drop.addEventListener('click', () => file.click());
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
  file.addEventListener('change', () => { send(file.files[0]); file.value = ''; });
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); send(e.dataTransfer.files[0]); });
  document.addEventListener('paste', (e) => {
    if (at !== 0) return;
    const it = [...(e.clipboardData?.items || [])].find((x) => x.type.startsWith('image/'));
    if (it) { e.preventDefault(); send(it.getAsFile()); }
  });
})();
