// Appearance: each member picks their own members-area background, panel tint and accent colour.
const express = require('express');
// Saved on the account (users.look, small JSON) so it follows them to every device. An uploaded photo or clip
// stays on the device it was picked on (browser storage); other devices fall back to Ember.
// Client: public/look.js (draws the background, measures it, recolours text/panels) + public/look-picker.js.

const BG = new Set(['none', 'colour', 'grad', 'upload', 'ember', 'rivers', 'heat', 'grid', 'aurora', 'candles', 'gold', 'lagoon', 'porcelain',
  'ph-hyper', 'ph-gt', 'ph-chromecar', 'ph-coupe', 'ph-nightrun', 'ph-katana', 'ph-rivers', 'ph-ridge', 'ph-chrome', 'ph-still']);
const CAR = new Set(['hyper', 'gwagon']);
const SIDE = new Set(['pin', 'slide', 'one']);
const PAINT = new Set(['original', 'obsidian', 'matte', 'ember', 'chrome', 'teal', 'royal', 'gold']);
const PANEL = new Set(['auto', 'midnight', 'onyx', 'graphite']);
const HEX = /^#[0-9a-f]{6}$/i;
const num = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

function clean(raw) {
  let o = {};
  try { o = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {}); } catch (e) { o = {}; }
  const accent = String(o.accent || '');
  return {
    bg: BG.has(o.bg) ? o.bg : 'none',
    motion: o.motion !== false,
    depth: num(o.depth, 0, 100, 40),
    dim: num(o.dim, 0, 80, 0),
    blur: num(o.blur, 0, 24, 0),
    panel: PANEL.has(o.panel) ? o.panel : 'auto',
    accent: /^(m|f)-[a-z]{2,10}$/.test(accent) || /^c-#[0-9a-f]{6}$/i.test(accent) ? accent : 'm-ember',
    colour: HEX.test(o.colour) ? o.colour : '#1d3557',
    g1: HEX.test(o.g1) ? o.g1 : '#ff5a1f',
    g2: HEX.test(o.g2) ? o.g2 : '#1a1033',
    paint: PAINT.has(o.paint) ? o.paint : 'original',   // 3D garage car colour (wide PC side column)
    car: CAR.has(o.car) ? o.car : 'hyper',               // which garage car
    side: SIDE.has(o.side) ? o.side : '',
    dial: o.dial === true,                                // sliding account strip above the page (off: only the button beside the P&L)
    oneR: o.oneR === true,                                // One column on the right instead of the left                 // PC side cards: 'pin' on screen, 'slide' hidden at the edges; '' = by screen size (public/side.js)
    calm: o.calm === true,
    pos: HEX.test(o.pos) ? o.pos : '',                   // own profit colour (Appearance > Colours), '' = site default / accessibility choice
    at: Number.isFinite(Number(o.at)) && Number(o.at) > 0 ? Math.round(Number(o.at)) : 0,   // when it was saved (server clock): a page switch applies a newer copy saved on another device
    neg: HEX.test(o.neg) ? o.neg : '',                   // own loss colour                                // Reduce motion: no number sweeps or slide-ins (intro + garage stay)
  };
}

// <script> tags for every signed-in page: the saved choice + the engine. JSON is escaped for a script block.
function tags(u) {
  const look = clean(u && u.look);
  const json = JSON.stringify(look).replace(/</g, '\\u003c');
  return `<script>window.__LOOK=${json}${look.calm ? ";document.documentElement.classList.add('calm')" : ''}${look.dial ? ";document.documentElement.classList.add('ad-on')" : ''}</script><script src="/look.js"></script>`;
}

module.exports = function setup(app, { db, page, requireUser }) {
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'look')) db.exec("ALTER TABLE users ADD COLUMN look TEXT NOT NULL DEFAULT ''");

  app.get('/appearance', requireUser, (req, res) => {
    page(req, res, 'Customize', `<div class="ap">
  <div class="ap-prev">
    <div class="ap-intro"><h1>Customize</h1><button type="button" class="btn small secondary ap-guide" data-tour-custom>Guide me</button><p class="muted">Everything that changes how 5ABI.FX looks for you, in one place: background, colours, the car, layout, your picture, your public page and accessibility. Text and panels adjust by themselves so everything stays easy to read.</p></div>
    <section class="card ap-hero" aria-label="Preview">
      <div>
        <div class="k">Total P&amp;L · preview</div>
        <div class="big">+$4,812</div>
        <div class="ap-chips"><span class="ap-chip"><b class="pos">↗ 3.1%</b> in 7 days</span><span class="ap-chip"><b>31W</b> / 19L</span><span class="ap-chip">Sample numbers</span></div>
      </div>
      <svg class="ap-spark" viewBox="0 0 400 110" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="apg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--accent-2)" stop-opacity=".28"/><stop offset="1" stop-color="var(--accent-2)" stop-opacity="0"/></linearGradient></defs>
        <path class="a" fill="url(#apg)" d=""/><path class="l" fill="none" stroke="var(--accent-2)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" d=""/><circle class="e" r="4.5" fill="var(--accent-2)"/>
      </svg>
    </section>
    <section class="ap-stats" aria-label="Preview tiles">
      <div class="card"><span class="muted">Win rate</span><span class="v">62%</span><span class="muted">50 trades</span></div>
      <div class="card"><span class="muted">Avg win</span><span class="v">1.8R</span><div class="ap-bar"><i style="width:60%"></i></div></div>
      <div class="card"><span class="muted">Profit factor</span><span class="v">2.14</span><div class="ap-bar"><i style="width:71%"></i></div></div>
      <div class="card"><span class="muted">Best day</span><span class="v pos">+$1,140</span><span class="muted">sample</span></div>
    </section>
  </div>

  <aside class="card ap-panel" aria-label="Appearance settings">
    <div class="ap-tabs" role="tablist" aria-label="Settings">
      <button type="button" role="tab" data-tab="bg" aria-selected="true">Background</button>
      <button type="button" role="tab" data-tab="col" aria-selected="false">Colours</button>
      <button type="button" role="tab" data-tab="car" aria-selected="false">Car</button>
      <button type="button" role="tab" data-tab="lay" aria-selected="false">Layout</button>
      <button type="button" role="tab" data-tab="you" aria-selected="false">You</button>
      <button type="button" role="tab" data-tab="acc" aria-selected="false" title="Accessibility">Access</button>
    </div>
    <div class="ap-body">
    <div class="ap-sec" data-pane="bg">
      <div class="ap-sec-h"><b>Background</b><span class="ap-tog">Motion <button type="button" class="ap-sw" id="apMotion" role="switch" aria-checked="true" aria-label="Background motion"></button></span></div>
      <div class="ap-well ap-sl"><div class="row"><label for="apDepth">3D depth</label><output id="apDepthO">40</output></div><input type="range" id="apDepth" min="0" max="100" value="40"></div>
      <div class="ap-tiles"><button type="button" class="ap-tile" data-bg="none"><span class="th classic"><img src="/logo.png" alt=""></span><span class="nm">Classic 5ABI.FX</span></button></div>
      <div class="ap-grp">5ABI garage · move your mouse, the car floats</div>
      <div class="ap-tiles" id="apCars"></div>
      <div class="ap-grp">5ABI scenes</div>
      <div class="ap-tiles" id="apScenes"></div>
      <div class="ap-grp">Live</div>
      <div class="ap-tiles" id="apLive"></div>
      <div class="ap-grp">Your own</div>
      <div class="ap-tiles">
        <label class="ap-tile" data-bg="colour"><span class="th add" id="apColourTh"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18" opacity=".4"/></svg><input type="color" id="apColour" value="#1d3557" aria-label="Pick any background colour"></span><span class="nm">Any colour</span></label>
        <label class="ap-tile" data-bg="upload"><span class="th add" id="apUpTh"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 16V4M7 9l5-5 5 5M4 20h16"/></svg><input type="file" id="apUpload" accept="image/*,video/*" aria-label="Upload a picture or clip"></span><span class="nm">Photo / clip</span></label>
        <button type="button" class="ap-tile" data-bg="grad" id="apGrad"><span class="th"><canvas width="160" height="100" id="apGradTh"></canvas><span class="tag">MIX</span></span><span class="nm">Two-colour mix</span></button>
      </div>
      <p class="ap-note">Your own photo or clip stays on this device only.</p>
      <div class="ap-well ap-sl">
        <div class="row"><label for="apDim">Dim background</label><output id="apDimO">0</output></div><input type="range" id="apDim" min="0" max="80" value="0">
        <div class="row"><label for="apBlur">Soften (blur)</label><output id="apBlurO">0</output></div><input type="range" id="apBlur" min="0" max="24" value="0">
      </div>
    </div>
    <div class="ap-sec" data-pane="you" hidden>
      <div class="ap-sub">Profile picture <small>The circle on the top bar, your share cards and your public page</small></div>
      <button type="button" class="ap-opt ap-link" data-av-open><b>Change picture</b><small>Upload a photo, pick one of ours, or use your letter</small></button>
      <div class="ap-sub">Public page <small>5abifx.com/@you: off until you switch it on</small></div>
      <a class="ap-opt ap-link" href="/profile"><b>My page</b><small>Username, bio, social links and the trades you choose to show</small></a>
      <div class="ap-sub">Live screen <small>Set on each device</small></div>
      <a class="ap-opt ap-link" href="/journal/live"><b>Live screen look</b><small>Open Live and tap Customize: background, clip or photo, and what shows</small></a>
      <div class="ap-sub">Trading profile <small>Not looks, but yours too</small></div>
      <a class="ap-opt ap-link" href="/settings"><b>Trading profile</b><small>Style, market, prop firm and goals the journal uses</small></a>
    </div>
    <div class="ap-sec" data-pane="acc" hidden>
      <div class="ap-sub">Accessibility <small>Saved to your account, works on every device</small></div>
      <button type="button" class="ap-opt ap-link" data-a11y-open><b>Open accessibility settings</b><small>Colour-blind safe colours, bigger text, bold cursor, less motion</small></button>
      <p class="ap-note">Reduce motion for backgrounds is under Layout.</p>
    </div>
    <div class="ap-sec" data-pane="col" hidden>
      <div class="ap-sub">Panel tint <small>Auto picks for you</small></div>
      <div class="ap-chips2" id="apPanel">
        <button type="button" data-v="auto"><i style="background:conic-gradient(#0b0b0e 0 50%,#3a3a42 0)"></i>Auto</button>
        <button type="button" data-v="midnight"><i style="background:#141a2e"></i>Midnight</button>
        <button type="button" data-v="onyx"><i style="background:#050507"></i>Onyx</button>
        <button type="button" data-v="graphite"><i style="background:#2a2b31"></i>Graphite</button>
      </div>
      <div class="ap-sub">Profit and loss <small>The colour of every winning and losing number</small></div>
      <div class="ap-chips2" id="apPL">
        <button type="button" data-pl=""><i style="background:linear-gradient(90deg,#26c6a0 50%,#f0464b 50%)"></i>Teal and red</button>
        <button type="button" data-pl="#3ddc84,#ef3b36"><i style="background:linear-gradient(90deg,#3ddc84 50%,#ef3b36 50%)"></i>Green and red</button>
        <button type="button" data-pl="#4ea8ff,#ff8a3d"><i style="background:linear-gradient(90deg,#4ea8ff 50%,#ff8a3d 50%)"></i>Blue and orange</button>
        <button type="button" data-pl="#f5c542,#b06cff"><i style="background:linear-gradient(90deg,#f5c542 50%,#b06cff 50%)"></i>Gold and purple</button>
        <button type="button" data-pl="#f4f4f5,#8e8e96"><i style="background:linear-gradient(90deg,#f4f4f5 50%,#8e8e96 50%)"></i>White and grey</button>
      </div>
      <div class="ap-pl">
        <label>Profit <input type="color" id="apPos" value="#26c6a0"></label>
        <label>Loss <input type="color" id="apNeg" value="#f0464b"></label>
        <span class="ap-plv" id="apPLv"><b class="p">+$412</b><b class="n">−$250</b></span>
      </div>
      <p class="ap-hint" id="apPLh" hidden></p>
      <div class="ap-sub">Accent <small>Buttons, highlights, the page you are on</small></div>
      <div class="ap-grp">Metallic</div><div class="ap-dots" id="apMetal"></div>
      <div class="ap-grp">Matte</div><div class="ap-dots" id="apMatte"></div>
    </div>
    <div class="ap-sec" data-pane="car" hidden>
      <div class="ap-sub">Model <small>The 3D car on wide computer screens</small></div>
      <div class="ap-opts" id="apCar">
        <button type="button" class="ap-opt" data-v="hyper"><b>Hyper</b><small>Low mid-engine supercar</small></button>
        <button type="button" class="ap-opt" data-v="gwagon"><b>G-Wagon widebody</b><small>Boxy off-roader on wide arches</small></button>
      </div>
      <div class="ap-sub">Paint</div>
      <div class="ap-chips2" id="apPaint">
        <button type="button" data-v="original"><i style="background:conic-gradient(#333,#ff5a1f,#333)"></i>Original</button>
        <button type="button" data-v="obsidian"><i style="background:radial-gradient(circle at 35% 30%,#8a8a92,#111114 60%)"></i>Gloss black</button>
        <button type="button" data-v="matte"><i style="background:#2a2a2e"></i>Matte black</button>
        <button type="button" data-v="ember"><i style="background:#ff7a45"></i>Ember</button>
        <button type="button" data-v="chrome"><i style="background:#d8dde6"></i>Chrome</button>
        <button type="button" data-v="teal"><i style="background:#38d6b4"></i>Teal</button>
        <button type="button" data-v="royal"><i style="background:#6f8bff"></i>Royal</button>
        <button type="button" data-v="gold"><i style="background:#f2c14e"></i>Gold</button>
      </div>
    </div>
    <div class="ap-sec" data-pane="lay" hidden>
      <div class="ap-sub">Side widgets <small>Computer only</small></div>
      <div class="ap-opts" id="apSide">
        <button type="button" class="ap-opt" data-v="pin"><b>Two columns</b><small>Widgets on both sides of the page, for big screens</small></button>
        <button type="button" class="ap-opt" data-v="slide"><b>Full width</b><small>Widgets hide and slide in when the mouse touches the edge</small></button>
        <button type="button" class="ap-opt" data-v="one"><b>One column</b><small>One column of widget pages you swipe, left or right</small></button>
      </div>
      <div class="ap-opts ap-two" id="apOneR">
        <button type="button" class="ap-opt" data-v="0"><b>Column on the left</b><small>Your widgets on the left of the page</small></button>
        <button type="button" class="ap-opt" data-v="1"><b>Column on the right</b><small>Your widgets on the right of the page</small></button>
      </div>
      <p class="ap-hint" id="apSideNote" hidden></p>
      <div id="apWslot"><section class="card ap-wbox" id="apWbox" aria-label="Your widgets"><div class="ap-sub">Your widgets <small>This is your layout. Drag a widget to another column, × takes it off, + adds one. Saved on this device</small></div>
      <div class="ap-wmap" id="apWmap" aria-label="Where your widgets sit"></div>
      <div class="ap-wbtns"><button type="button" class="btn small" id="apWedit">Edit on the page</button><button type="button" class="btn small secondary" id="apWreset">Reset widgets</button></div></section></div>
      <div class="ap-sub">Account switcher <small>How you change account on the Desk and Journal</small></div>
      <div class="ap-opts" id="apDial">
        <button type="button" class="ap-opt" data-v="0"><b>Button beside the P&amp;L</b><small>Tap the small arrow next to the big number to pick an account</small></button>
        <button type="button" class="ap-opt" data-v="1"><b>Button + sliding strip</b><small>Also the strip of account names above the page you slide left and right</small></button>
      </div>
      <div class="ap-sub">Page bar <small>The floating Desk · Journal · Insights · My tools bar at the bottom, computer only, on this device</small></div>
      <div class="ap-opts" id="apPcDock">
        <button type="button" class="ap-opt" data-v="1"><b>Show</b><small>Jump between your main pages from the bottom</small></button>
        <button type="button" class="ap-opt" data-v="0"><b>Hidden</b><small>Use the top menu only</small></button>
      </div>
      <div class="ap-sub">Help button <small>The orange chat button in the corner, on this device</small></div>
      <div class="ap-opts" id="apSup">
        <button type="button" class="ap-opt" data-v="1"><b>Show</b><small>Help, contact and Request a feature</small></button>
        <button type="button" class="ap-opt" data-v="0"><b>Hidden</b><small>Same as the small × on the button</small></button>
      </div>
      <div class="ap-sub">Motion</div>
      <div class="ap-opts" id="apCalm">
        <button type="button" class="ap-opt" data-v="0"><b>Full motion</b><small>Numbers count up and pages slide in</small></button>
        <button type="button" class="ap-opt" data-v="1"><b>Reduce motion</b><small>Numbers show at once, pages switch calmly. Journal intro and garage car stay</small></button>
      </div>
    </div>
    </div>
    <div class="ap-foot">
      <div class="ap-sec-h"><b>Readability check</b><span class="ap-ok" id="apOk">AAA</span></div>
      <div class="ap-well ap-read"><span class="sc" id="apScore">-</span><p id="apReadTxt">Choose a background to see the check.</p></div>
      <p class="ap-note" id="apAdj">The site measures your background and picks text colour, panel tint and accent shade so nothing gets lost.</p>
      <div class="ap-save"><span id="apSaved" aria-live="polite">Changes save by themselves.</span></div>
    </div>
  </aside>
</div>
<script src="/look-picker.js"></script>`);
  });

  app.post('/appearance', requireUser, (req, res) => {
    const look = clean(req.body.look); look.at = Date.now();
    db.prepare('UPDATE users SET look = ? WHERE id = ?').run(JSON.stringify(look), req.user.id);
    res.json({ ok: true, look });
  });

  // Accessibility (public/a11y.js): colour-safe P&L colours, bigger text, contrast, glass cursor. Saved per account.
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'a11y')) db.exec("ALTER TABLE users ADD COLUMN a11y TEXT NOT NULL DEFAULT ''");
  app.post('/api/a11y', requireUser, express.json({ limit: '2kb' }), (req, res) => {
    const a = a11yClean(req.body);
    db.prepare('UPDATE users SET a11y = ? WHERE id = ?').run(JSON.stringify(a), req.user.id);
    res.json({ ok: true, a11y: a });
  });
};
function a11yClean(raw) {
  let o = {};
  try { o = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {}); } catch (e) { o = {}; }
  return { cb: ['off', 'rg', 'by', 'mono'].includes(o.cb) ? o.cb : 'off', big: !!o.big, hc: !!o.hc, cur: !!o.cur };
}
// <head> tags for every page: the saved choice (signed in) + the engine, so it applies before the page paints
function a11yHead(u) {
  const json = u ? JSON.stringify(u.a11y ? a11yClean(u.a11y) : {}).replace(/</g, '\\u003c') : '';
  return `<link rel="stylesheet" href="/a11y.css">${u ? `<script>window.__A11Y=${json}</script>` : ''}<script src="/a11y.js"></script>`;
}
module.exports.a11yHead = a11yHead;
module.exports.tags = tags;
module.exports.clean = clean;
