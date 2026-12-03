// Planner flows (week plan, session plan, trade plan): one question at a time with the plan filling in on the left,
// the same feel as the Day plan (public/dayplan.js). Each record line is built from what the step holds:
// ticked chips, typed text and levels. The trade plan's live R:R, risk and lot come from public/plan.js.
(() => {
  const root = document.querySelector('.pl'); if (!root) return;
  const form = root.querySelector('form[data-flow]'); if (!form) return;
  const $ = (s, r = root) => r.querySelector(s), $$ = (s, r = root) => [...r.querySelectorAll(s)];
  root.classList.add('js');
  const steps = $$('.dp-step'), bars = $$('.dp-bar i'), recs = $$('.dp-rec[data-rec]'), cta = $('.dp-cta'), back = $('[data-back]');
  const num = (v) => { const n = parseFloat(String(v || '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
  const fmt = (v) => (v == null ? '' : v.toLocaleString('en-US', { maximumFractionDigits: 5 }));
  let at = 0;

  // one short line per step from its own fields
  function line(step) {
    const out = [];
    const sides = $$('input[name=side]:checked', step).map((i) => (i.value === 'SELL' ? 'Sell' : 'Buy'));
    const sym = $('input[name=symbol]', step);
    if (sym && sym.value) out.push(sym.value.toUpperCase() + (sides[0] ? ' · ' + sides[0] : ''));
    $$('input[type=radio]:checked, input[type=checkbox]:checked', step).filter((i) => i.name !== 'side').forEach((i) => {
      const t = (i.nextElementSibling && i.nextElementSibling.textContent) || i.parentElement.textContent; if (t.trim()) out.push(t.trim());
    });
    const lv = ['entry', 'sl', 'tp'].map((n) => num((form.elements[n] || {}).value)).filter((v) => v != null);
    const lv2 = ['e', 's_', 't'].map((n) => num((form.elements[n] || {}).value)).filter((v) => v != null);
    const L = $('input[name=entry]', step) ? lv : $('input[name=e]', step) ? lv2 : [];
    $$('textarea', step).forEach((t) => { if (t.value.trim()) out.push(t.value.trim().split('\n')[0].slice(0, 70)); });
    if (L.length) out.push(L.map(fmt).join(' · '));
    return out.join(' · ');
  }
  function rr() {
    const e = num((form.elements.e || {}).value), s = num((form.elements.s_ || {}).value), t = num((form.elements.t || {}).value);
    const el = $('[data-rr]'); if (!el) return;
    el.textContent = e && s && t && e !== s ? '1 : ' + Math.round(Math.abs(t - e) / Math.abs(e - s) * 10) / 10 : '-';
  }
  function record() {
    recs.forEach((r, i) => { r.classList.toggle('now', i === at); const b = $('b', r); if (b && steps[i]) b.textContent = line(steps[i]); });
    rr();
  }
  function go(i) {
    at = Math.max(0, Math.min(steps.length - 1, i));
    steps.forEach((s, k) => s.classList.toggle('on', k === at));
    bars.forEach((b, k) => { b.className = k < at ? 'done' : k === at ? 'now' : ''; });
    back.classList.toggle('on', at > 0);
    cta.classList.toggle('last', at === steps.length - 1);
    record();
    const f = steps[at].querySelector('textarea, input[inputmode]');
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
  // pair chips fill the pair box (trade plan)
  $$('.tp-chips .tp-chip').forEach((b) => b.addEventListener('click', () => setTimeout(record, 0)));
  // Enter in a short field moves on instead of saving half a plan
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && at < steps.length - 1) { e.preventDefault(); go(at + 1); } });
  go(0);
})();
