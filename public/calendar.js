// Journal calendar: tapping a day shows that day's trades in the side panel.
(function () {
  const days = document.querySelectorAll('[data-day].day, [data-day].arow');
  const panels = document.querySelectorAll('.dayp');
  days.forEach((b) => b.addEventListener('click', () => {
    const d = b.dataset.day;
    days.forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.day === d)));
    panels.forEach((p) => { p.hidden = p.dataset.day !== d; });
    // on phones the panel sits under the calendar: bring it into view
    if (window.matchMedia('(max-width: 860px)').matches) document.querySelector('.day-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
})();

// "What we found": one row of cards, ‹ › scroll it
(function () {
  const g = document.querySelector('.fq-grid');
  if (!g) return;
  const btns = document.querySelectorAll('.fq-btn');
  const sync = () => {
    btns.forEach((b) => { b.disabled = b.dataset.d < 0 ? g.scrollLeft < 4 : g.scrollLeft + g.clientWidth >= g.scrollWidth - 4; });
  };
  btns.forEach((b) => b.addEventListener('click', () => g.scrollBy({ left: Number(b.dataset.d) * g.clientWidth * 0.9, behavior: 'smooth' })));
  g.addEventListener('scroll', sync, { passive: true });
  window.addEventListener('resize', sync);
  sync();
})();

// Calendar R / $ switch (remembered on this device)
(function () {
  const btns = document.querySelectorAll('.cal-unit button');
  if (!btns.length) return;
  const set = (u) => {
    document.querySelectorAll('.cx[data-unit]').forEach((g) => { g.dataset.unit = u; });
    btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.unit === u)));
    try { localStorage.setItem('calUnit', u); } catch (e) { /* private mode */ }
  };
  btns.forEach((b) => b.addEventListener('click', () => set(b.dataset.unit)));
  let u = 'r';
  try { u = localStorage.getItem('calUnit') || 'r'; } catch (e) { /* private mode */ }
  set(u === 'm' ? 'm' : 'r');
})();

// Day panel markets: tap a market chip to leave it out and see the day without it
(function () {
  const fmt = (v, cur) => `${v < 0 ? '−' : '+'}${cur === 'USD' ? '$' : ''}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur && cur !== 'USD' ? ' ' + cur : ''}`;
  const cl = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  document.querySelectorAll('.dayp').forEach((p) => {
    const chips = [...p.querySelectorAll('.mk-chip')];
    if (!chips.length) return;
    const what = p.querySelector('.mk-what'), cur = (p.dataset.cur || '').replace(/[^A-Za-z]/g, ''), day = Number(p.dataset.sum) || 0;
    const sync = () => {
      const on = chips.filter((c) => c.getAttribute('aria-pressed') === 'true');
      p.querySelectorAll('.mk-grp').forEach((g) => g.classList.toggle('off', !on.some((c) => c.dataset.g === g.dataset.g)));
      if (on.length === chips.length) { what.hidden = true; return; }
      const kept = on.reduce((a, c) => a + Number(c.dataset.net), 0), diff = kept - day;
      const names = on.map((c) => c.querySelector('b').textContent.replace(/[<>&"]/g, '')).join(' + ');
      what.innerHTML = `Only ${names}: <b class="${cl(kept)}">${fmt(kept, cur)}</b> · your day <b class="${cl(day)}">${fmt(day, cur)}</b> · <b class="${cl(diff)}">${fmt(diff, cur)}</b> ${diff >= 0 ? 'better' : 'worse'}`;
      what.hidden = false;
    };
    chips.forEach((c) => c.addEventListener('click', () => {
      c.setAttribute('aria-pressed', String(c.getAttribute('aria-pressed') !== 'true'));
      if (!chips.some((x) => x.getAttribute('aria-pressed') === 'true')) chips.forEach((x) => x.setAttribute('aria-pressed', 'true'));
      sync();
    }));
  });
})();
