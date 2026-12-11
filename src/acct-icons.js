// Account icons for the accounts column (src/journal.js railHtml): theme icons drawn as line art in the
// member's accent colour (Appearance), and plain monogram tiles for prop firms (our own style, not their logos).
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const P = {
  katana: '<path d="M4 20 15 9"/><path d="m13 7 5-5 4 4-5 5z"/><path d="m6 15 3 3"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  flame: '<path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 2-8 2 1 3 3 3 5 1-2 1-6 1-9z"/>',
  crown: '<path d="m3 8 4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>',
  diamond: '<path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20M9 3l3 18 3-18"/>',
  shield: '<path d="M12 2 20 5v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  rocket: '<path d="M12 2c4 3 5.5 8 4 13H8C6.5 10 8 5 12 2z"/><path d="m8 15-3 4h4m7-4 3 4h-4"/><circle cx="12" cy="9" r="1.6"/>',
  mountain: '<path d="M2 20 9 8l4 6 3-4 6 10z"/>',
  chart: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 6-7"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18M16 14.5h2"/>',
  star: '<path d="m12 2.5 2.9 6.2 6.6.6-5 4.5 1.5 6.7L12 17l-6 3.5 1.5-6.7-5-4.5 6.6-.6z"/>',
};
const THEME = { katana: 'Katana', bolt: 'Bolt', flame: 'Flame', crown: 'Crown', diamond: 'Diamond', shield: 'Shield',
  target: 'Target', rocket: 'Rocket', mountain: 'Peak', chart: 'Chart', wallet: 'Wallet', star: 'Star' };
// prop firms: short monogram + name. Picking one also names the firm on the card.
const FIRM = { fundednext: ['FN', 'FundedNext'], ftmo: ['FTMO', 'FTMO'], fundingpips: ['FP', 'FundingPips'], the5ers: ['5%', 'The5ers'],
  topstep: ['TS', 'Topstep'], apex: ['APX', 'Apex'], lucid: ['LU', 'Lucid'], e8: ['E8', 'E8 Markets'], alpha: ['AC', 'Alpha Capital'],
  tpt: ['TPT', 'Take Profit Trader'], tradeify: ['TF', 'Tradeify'], mff: ['MFF', 'MyFundedFutures'] };
const ok = (k) => !!(P[k] || FIRM[k]);
// default when nothing is picked: the firm preset's monogram, else the platform
const auto = (a, firmKey) => (FIRM[firmKey] ? firmKey : '');
function html(key, fallback) {
  if (P[key]) return `<span class="ai ai-t" aria-hidden="true"><svg viewBox="0 0 24 24">${P[key]}</svg></span>`;
  if (FIRM[key]) return `<span class="ai ai-f${FIRM[key][0].length > 2 ? ' sm' : ''}" aria-hidden="true">${esc(FIRM[key][0])}</span>`;
  return `<span class="ai ai-p" aria-hidden="true">${esc(String(fallback || '•').slice(0, 3))}</span>`;
}
function picker(cur) {
  const b = (k, inner, label) => `<button type="button" class="aip${cur === k ? ' on' : ''}" data-icon="${k}" title="${esc(label)}" aria-label="${esc(label)}">${inner}</button>`;
  return `<div class="aip-g"><small>Theme</small><div class="aip-row">${b('', html('', 'A'), 'Automatic')}${Object.keys(P).map((k) => b(k, html(k), THEME[k])).join('')}</div></div>
    <div class="aip-g"><small>Prop firm</small><div class="aip-row">${Object.keys(FIRM).map((k) => b(k, html(k), FIRM[k][1])).join('')}</div></div>`;
}
module.exports = { ok, html, picker, auto, FIRM };
