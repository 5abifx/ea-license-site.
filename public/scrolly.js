/* Scrollbars show only while something is being scrolled (or the mouse is over a scroll box).
   Adds .is-scr to the box being scrolled (the page = <html>) and takes it off ~0.9s after the last scroll. */
(function () {
  var timers = typeof WeakMap === 'function' ? new WeakMap() : null;
  document.addEventListener('scroll', function (e) {
    var el = e.target === document ? document.documentElement : e.target;
    if (!el || !el.classList) return;
    el.classList.add('is-scr');
    if (!timers) return;
    clearTimeout(timers.get(el));
    timers.set(el, setTimeout(function () { el.classList.remove('is-scr'); }, 900));
  }, { capture: true, passive: true });
})();
