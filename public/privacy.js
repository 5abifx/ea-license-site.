// "Hide private info": masks account numbers, broker servers, your name and the journal key
// so the journal can be screenshotted and shared. The choice is remembered on this browser.
// Loaded once per full page load (src/views.js). Pages that arrive by smooth page switching (public/swap.js) bring new
// buttons, so clicks are handled on the document and the buttons are set again on every 'swap:load'.
(function () {
  if (window.__privOn) return;   // already running: the document listener below covers every page
  window.__privOn = true;
  const KEY = 'hidePrivate';
  const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return document.body.classList.contains('private'); } };
  const apply = (on) => {
    document.body.classList.toggle('private', on);
    document.querySelectorAll('.priv-toggle').forEach((b) => {
      b.setAttribute('aria-pressed', String(on));
      b.textContent = on ? 'Show private info' : 'Hide private info';
    });
    if (on) document.querySelectorAll('details.connect[open]').forEach((d) => { d.open = false; });
  };
  const keyParts = (el) => {
    const box = el.closest('.keybox'), code = box && box.querySelector('code');
    if (!code) return null;
    if (code.dataset.dots == null) code.dataset.dots = code.textContent;
    return { code, key: code.dataset.key, dots: code.dataset.dots, show: box.querySelector('.key-show') };
  };
  apply(read());
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('.priv-toggle, .keybox .key-show, .keybox .key-copy');
    if (!t) return;
    if (t.classList.contains('priv-toggle')) {
      const on = !document.body.classList.contains('private');
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (x) { /* private window: still works for this page */ }
      apply(on);
      return;
    }
    // journal key: hidden until "Show"; "Copy" works without showing it
    const k = keyParts(t);
    if (!k) return;
    if (t.classList.contains('key-show')) {
      const hidden = k.code.textContent === k.dots;
      k.code.textContent = hidden ? k.key : k.dots;
      t.textContent = hidden ? 'Hide' : 'Show';
    } else {
      (navigator.clipboard ? navigator.clipboard.writeText(k.key) : Promise.reject(new Error('no clipboard')))
        .then(() => { t.textContent = 'Copied'; }, () => { k.code.textContent = k.key; if (k.show) k.show.textContent = 'Hide'; })
        .then(() => setTimeout(() => { t.textContent = 'Copy'; }, 1500));
    }
  });
  // a page swapped in by smooth page switching: its buttons show the remembered choice
  window.addEventListener('swap:load', () => apply(read()));
})();
