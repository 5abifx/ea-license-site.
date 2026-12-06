// Account story (Insights): quiet motion. When a card scrolls into view the real line draws in, the size bars rise,
// the "changed" mark and the steady line fade in, and the breaker bars fill. Runs again after swap.js page changes.
(function () {
  const cards = document.querySelectorAll('.st-anim:not(.go)');
  if (!cards.length) return;
  document.querySelectorAll('.st-anim .st-svg path.re').forEach((p) => { try { p.style.setProperty('--len', Math.ceil(p.getTotalLength() * 2) + 10); } catch (e) {} });
  document.querySelectorAll('.st-anim .st-svg').forEach((svg) => svg.querySelectorAll('rect.b').forEach((r, i) => r.style.setProperty('--i', i)));
  if (!('IntersectionObserver' in window)) { cards.forEach((c) => c.classList.add('go')); return; }
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('go'); io.unobserve(e.target); } }), { threshold: 0.25 });
  cards.forEach((c) => io.observe(c));
})();
