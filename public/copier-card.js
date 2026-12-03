/* Copier Share Studio cards: one canvas engine for the bulk cards (one trade on every account, the day per account,
   loss used and contracts, by firm, evaluations, payouts, combined equity, one account). 1080 px wide,
   9:16 / 4:5 / 16:9, animated (count-up, tiles rise in, bars grow) so the same frames make the video.
   No shadowBlur on the moving parts except the big number (blur on many moving parts lags phones).
   window.CopierCard.create(canvas) -> { set(opts), data(D), replay(), start(), stop(), still(scale, opts, D), record(onTick) } */
(function () {
'use strict';
const NF = new Intl.NumberFormat('en-US');
const SIZES = { story: [1080, 1920], post: [1080, 1350], wide: [1920, 1080] };
const GR = { ember: { a: '255,90,31', pos: '#5ff0c8' }, teal: { a: '38,198,160', pos: '#5ff0c8' }, mono: { a: '220,220,230', pos: '#ffffff' } };
const BG = { stealth: '/ghost/stealth.jpg', fighter: '/ghost/fighter.jpg', supercar: '/ghost/supercar.jpg', privatejet: '/ghost/privatejet.jpg', convoy: '/ghost/convoy.jpg', helicopter: '/ghost/helicopter.jpg', tactical: '/ghost/tactical.jpg', armoury: '/ghost/armoury.jpg', penthouse: '/ghost/penthouse.jpg', cashgold: '/ghost/cashgold.jpg' };
const imgs = {};
const img = (k) => { if (!BG[k]) return null; if (!imgs[k]) { imgs[k] = new Image(); imgs[k].src = BG[k]; } return imgs[k]; };
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));
const eo = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(1 - t, 3));
const cl = (v, a, b) => Math.max(a, Math.min(b, v));
const MONO = '"JetBrains Mono", ui-monospace, monospace', HEAD = 'Sora, Manrope, system-ui, sans-serif';

function T(c, s, x, y, o) {
  o = o || {};
  c.save(); c.font = `${o.w || 600} ${o.size || 40}px ${o.fam || HEAD}`; c.fillStyle = o.color || '#fff'; c.textAlign = o.align || 'center';
  c.globalAlpha = o.a == null ? 1 : o.a; if ('letterSpacing' in c) c.letterSpacing = (o.ls || 0) + 'px';
  if (o.glow) { c.shadowColor = o.glow; c.shadowBlur = o.blur || 30; }
  c.fillText(s, x, y); c.restore();
}
function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

function create(cv) {
  const c = cv.getContext('2d');
  const O = { bg: 'stealth', col: 'ember', size: 'story', len: 12, dark: 45, zoom: 8, glow: 70, name: '', quote: '', unit: 'usd', hide: true };
  let D = null, W = 1080, H = 1920, raf = 0, t0 = 0, running = false;
  const SC = Math.min(0.5, (window.devicePixelRatio || 1) * 0.34);

  const money = (v) => {
    if (O.unit === 'pct' && D && D.base) return (v < 0 ? '−' : '+') + Math.abs(v / D.base * 100).toFixed(2) + '%';
    return (v < 0 ? '−' : '+') + (D && D.cur || '$') + NF.format(Math.abs(Math.round(v)));
  };

  function bg(x, tm, w, h, o) {
    const g = GR[o.col] || GR.ember;
    x.fillStyle = '#050507'; x.fillRect(0, 0, w, h);
    const im = img(o.bg);
    if (im && im.complete && im.width) {
      const z = 1 + o.zoom / 100 * cl(tm / o.len, 0, 1), s = Math.max(w / im.width, h / im.height) * z;
      x.drawImage(im, (w - im.width * s) / 2, (h - im.height * s) / 2, im.width * s, im.height * s);
    } else if (o.bg === 'smoke') {
      for (let i = 0; i < 5; i++) {
        const px = w * (0.3 + 0.4 * Math.sin(tm * 0.15 + i * 1.7)), py = h * (0.25 + 0.15 * i + 0.05 * Math.cos(tm * 0.2 + i));
        const r = x.createRadialGradient(px, py, 0, px, py, w * 0.6); r.addColorStop(0, 'rgba(140,140,150,.16)'); r.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = r; x.fillRect(0, 0, w, h);
      }
    } else if (o.bg === 'ember') {
      const r = x.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.42, h * 0.6);
      r.addColorStop(0, `rgba(255,90,31,${0.55 + 0.08 * Math.sin(tm * 1.3)})`); r.addColorStop(0.5, 'rgba(120,30,8,.35)'); r.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = r; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(255,${120 + i % 80},40,${0.25 + 0.03 * (i * 7 % 10)})`; x.fillRect(i * 137 % w, h - ((tm * 60 + i * 97) % h), 3, 3); }
    } else if (o.bg === 'floor') {
      for (let i = 0; i < 14; i++) { const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(38,198,160,0)'); gr.addColorStop(0.5, `rgba(38,198,160,${0.18 + 0.1 * Math.sin(tm * 2 + i)})`); gr.addColorStop(1, 'rgba(38,198,160,0)'); x.fillStyle = gr; x.fillRect((i + 0.5) * w / 14 - 1.5, 0, 3, h); }
    }
    x.fillStyle = `rgba(0,0,0,${o.dark / 100})`; x.fillRect(0, 0, w, h);
    const lg = x.createLinearGradient(0, 0, 0, h); lg.addColorStop(0, 'rgba(0,0,0,.55)'); lg.addColorStop(0.35, 'rgba(0,0,0,.1)'); lg.addColorStop(0.62, 'rgba(0,0,0,.45)'); lg.addColorStop(1, 'rgba(0,0,0,.92)'); x.fillStyle = lg; x.fillRect(0, 0, w, h);
    const rg = x.createRadialGradient(w / 2, h * 0.3, 0, w / 2, h * 0.3, Math.max(w, h) * 0.7); rg.addColorStop(0, `rgba(${g.a},${0.16 * o.glow / 100})`); rg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = rg; x.fillRect(0, 0, w, h);
  }
  function badge(x, cx, cy, r, txt, col) {
    x.save(); x.beginPath(); x.arc(cx, cy, r, 0, 7); const g = x.createLinearGradient(cx - r, cy - r, cx + r, cy + r); g.addColorStop(0, 'rgba(255,255,255,.22)'); g.addColorStop(1, 'rgba(255,255,255,.04)');
    x.fillStyle = g; x.fill(); x.strokeStyle = 'rgba(255,255,255,.35)'; x.lineWidth = 2; x.stroke(); x.restore();
    T(x, txt, cx, cy + r * 0.34, { size: r * (txt.length > 2 ? 0.62 : 0.85), w: 700, color: col || '#fff' });
  }
  function head(x, tm, d, cx, y) {
    const a = eo((tm - 0.1) / 0.6); x.save(); x.globalAlpha = a; x.translate(0, (1 - a) * 20);
    x.font = `700 64px ${HEAD}`; const tw = Math.min(x.measureText(d.title).width, 700);
    badge(x, cx - tw / 2 - 60, y - 22, 34, d.badge || '·', d.badge === '✓' ? GR[O.col].pos : '#fff');
    T(x, d.title, cx + 20, y, { size: 64, w: 700, ls: -1 });
    T(x, d.sub || '', cx, y + 56, { size: 24, w: 500, fam: MONO, ls: 5, a: 0.7 }); x.restore();
  }
  function bigNum(x, tm, d, px, y, align, o, W0) {
    const g = GR[o.col]; const p = ease((tm - 0.3) / 1.8);
    const s = d.bigText ? d.bigText(p) : money(d.big * p);
    let size = 210; x.font = `600 ${size}px ${HEAD}`; const mw = align === 'left' ? W0 * 0.44 : 900;
    while (x.measureText(s).width > mw && size > 60) { size -= 6; x.font = `600 ${size}px ${HEAD}`; }
    const neg = d.big < 0 && !d.bigText;
    const col = neg ? '#e9e9ee' : o.col === 'mono' ? '#fff' : g.pos;
    T(x, s, px, y, { size, ls: -size * 0.04, color: col, glow: neg ? 'rgba(200,200,210,.3)' : `rgba(${o.col === 'mono' ? '255,255,255' : '95,240,200'},${0.55 * o.glow / 100})`, blur: 60, align });
    T(x, s, px, y, { size, ls: -size * 0.04, color: col, align });
    T(x, (d.label || '').toUpperCase(), px, y + 64, { size: 26, w: 500, fam: MONO, ls: 6, a: 0.8 * cl((tm - 1.2) / 0.6, 0, 1), align });
  }
  function block(x, tm, d, bx, by, bw, bh, o) {
    const g = GR[o.col]; const ap = (i) => eo((tm - 1.4 - i * 0.09) / 0.6);
    const posC = o.col === 'mono' ? '#fff' : g.pos;
    if (d.type === 'fleet') {
      const L = d.items.slice(0, 10), cols = Math.min(5, L.length) || 1, rows = Math.ceil(L.length / cols), gp = 14;
      const tw = (bw - gp * (cols - 1)) / cols, th = Math.min(150, (bh - gp * (rows - 1)) / rows);
      L.forEach((a, i) => {
        const cx = bx + (i % cols) * (tw + gp), cy = by + Math.floor(i / cols) * (th + gp), p = ap(i);
        x.save(); x.globalAlpha = p; x.translate(0, (1 - p) * 24); rr(x, cx, cy, tw, th, 20);
        x.fillStyle = a.off ? 'rgba(255,255,255,.05)' : a.v < 0 ? 'rgba(240,70,75,.16)' : `rgba(${o.col === 'mono' ? '255,255,255' : '38,198,160'},.13)`; x.fill();
        x.strokeStyle = a.v < 0 ? 'rgba(240,70,75,.4)' : 'rgba(255,255,255,.12)'; x.lineWidth = 1.5; x.stroke();
        T(x, a.tag, cx + tw / 2, cy + th * 0.36, { size: 19, fam: MONO, ls: 3, a: 0.65 });
        T(x, a.off ? 'OFF' : money(a.v * ease((tm - 1.5 - i * 0.09) / 1)), cx + tw / 2, cy + th * 0.74, { size: tw < 160 ? 28 : 32, color: a.off ? '#8a8a94' : a.v < 0 ? '#ff8f92' : '#fff' });
        x.restore();
      });
    } else if (d.type === 'day') {
      const L = d.items.slice(0, 12), rh = Math.min(76, bh / Math.max(1, L.length)), mx = Math.max(1, ...L.map((a) => Math.abs(a.v)));
      L.forEach((a, i) => {
        const p = ap(i * 0.6), yy = by + i * rh + rh / 2; x.save(); x.globalAlpha = p;
        T(x, a.name, bx, yy + 9, { size: 24, w: 500, align: 'left', a: 0.85 });
        const sx = bx + bw * 0.38, sw = bw * 0.38; rr(x, sx, yy - 6, sw, 12, 6); x.fillStyle = 'rgba(255,255,255,.08)'; x.fill();
        rr(x, sx, yy - 6, Math.max(4, sw * Math.abs(a.v) / mx * eo((tm - 1.5 - i * 0.06) / 0.9)), 12, 6); x.fillStyle = a.v < 0 ? '#f0464b' : posC; x.fill();
        T(x, money(a.v), bx + bw, yy + 10, { size: 28, align: 'right', color: a.v < 0 ? '#ff8f92' : '#fff' }); x.restore();
      });
    } else if (d.type === 'risk') {
      const L = d.items.slice(0, 10), cols = 5, gp = 18, tw = (bw - gp * 4) / 5, r = tw * 0.36;
      L.forEach((a, i) => {
        const p = ap(i * 0.7), cx = bx + (i % cols) * (tw + gp) + tw / 2, cy = by + Math.floor(i / cols) * (tw * 1.25) + r + 10;
        x.save(); x.globalAlpha = p; x.lineWidth = 10; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.strokeStyle = 'rgba(255,255,255,.08)'; x.stroke();
        const used = cl(a.lp, 0, 1) * eo((tm - 1.5 - i * 0.07) / 1.1); x.beginPath(); x.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + used * Math.PI * 2);
        x.strokeStyle = a.lp > 0.9 ? '#f0464b' : a.lp > 0.6 ? '#f5a524' : posC; x.lineCap = 'round'; x.stroke();
        T(x, a.lp == null ? '—' : Math.round(a.lp * 100) + '%', cx, cy + 10, { size: 26 }); T(x, a.tag, cx, cy + r + 38, { size: 17, fam: MONO, ls: 2, a: 0.6 }); x.restore();
      });
      const yy = by + bh - 40, a2 = eo((tm - 2.6) / 0.6); x.save(); x.globalAlpha = a2; rr(x, bx, yy - 56, bw, 84, 42); x.fillStyle = 'rgba(255,255,255,.07)'; x.fill();
      T(x, d.foot || '', bx + bw / 2, yy - 4, { size: 24, fam: MONO, ls: 3 }); x.restore();
    } else if (d.type === 'rows') {
      const rh = Math.min(120, bh / Math.max(1, d.rows.length));
      d.rows.slice(0, 7).forEach((r, i) => {
        const p = ap(i * 0.8), yy = by + i * rh, mid = yy + (rh - 14) / 2; x.save(); x.globalAlpha = p; x.translate((1 - p) * -30, 0);
        rr(x, bx, yy, bw, rh - 14, 22); x.fillStyle = 'rgba(255,255,255,.06)'; x.fill();
        rr(x, bx + 18, mid - 26, 52, 52, 14); x.fillStyle = r.c || '#555'; x.fill(); T(x, r.s || '·', bx + 44, mid + 8, { size: 18, w: 700, color: '#0a0a0b' });
        T(x, r.n, bx + 90, mid + 10, { size: 28, align: 'left' });
        if (r.pct != null) {
          const sx = bx + bw * 0.52, sw = bw * 0.28; rr(x, sx, mid - 5, sw, 10, 5); x.fillStyle = 'rgba(255,255,255,.1)'; x.fill();
          rr(x, sx, mid - 5, Math.max(4, sw * cl(r.pct, 0, 1) * eo((tm - 1.6 - i * 0.1) / 1)), 10, 5); x.fillStyle = r.pct >= 1 ? posC : '#8fa8ff'; x.fill();
          T(x, r.tag, bx + bw - 22, mid + 9, { size: 20, fam: MONO, ls: 3, align: 'right', color: r.pct >= 1 ? g.pos : '#a9bbff' });
        } else T(x, r.tag || money(r.v), bx + bw - 22, mid + 11, { size: 32, align: 'right', color: r.v < 0 ? '#ff8f92' : '#fff' });
        x.restore();
      });
    } else if (d.type === 'equity') {
      const P0 = d.series.length > 1 ? d.series : [0, 0], N = P0.length, mn = Math.min(...P0), mx = Math.max(...P0), span = mx - mn || 1;
      const P = P0.map((v, i) => [bx + i / (N - 1) * bw, by + bh * 0.85 - (v - mn) / span * bh * 0.75]);
      const n = Math.max(2, Math.floor(eo((tm - 1.3) / 1.8) * N));
      x.save(); x.beginPath(); P.slice(0, n).forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.lineTo(P[n - 1][0], by + bh * 0.9); x.lineTo(bx, by + bh * 0.9);
      const fg = x.createLinearGradient(0, by, 0, by + bh); fg.addColorStop(0, `rgba(${o.col === 'mono' ? '255,255,255' : '38,198,160'},.35)`); fg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = fg; x.fill();
      x.beginPath(); P.slice(0, n).forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.strokeStyle = posC; x.lineWidth = 5; x.lineJoin = 'round'; x.stroke(); x.restore();
      if (d.dd && d.dd[1] > d.dd[0]) {
        const dx = bx + d.dd[0] / (N - 1) * bw, dw = (d.dd[1] - d.dd[0]) / (N - 1) * bw;
        x.save(); x.globalAlpha = 0.6 * cl((tm - 2.6) / 0.5, 0, 1); x.fillStyle = 'rgba(240,70,75,.18)'; x.fillRect(dx, by, dw, bh * 0.9);
        T(x, 'MAX DD', dx + dw / 2, by + 30, { size: 18, fam: MONO, ls: 3, color: '#ff8f92' }); x.restore();
      }
    } else if (d.type === 'single') {
      const a = ap(0); x.save(); x.globalAlpha = a; rr(x, bx, by, bw, Math.min(bh, 90 * d.rows.length + 60), 28); x.fillStyle = 'rgba(255,255,255,.07)'; x.fill(); x.strokeStyle = 'rgba(255,255,255,.14)'; x.stroke();
      d.rows.forEach(([l, v], i) => { const yy = by + 70 + i * 90; T(x, l, bx + 40, yy, { size: 22, fam: MONO, ls: 4, a: 0.6, align: 'left' }); T(x, v, bx + bw - 40, yy, { size: 38, align: 'right' }); });
      x.restore();
    }
  }
  function foot(x, tm, cx, y, align, o) {
    const lbl = 'GHOST' + (o.name ? ' × ' + o.name.toUpperCase() : '');
    x.save(); x.font = `600 24px ${MONO}`; if ('letterSpacing' in x) x.letterSpacing = '4px'; const fw = x.measureText(lbl).width + (D && D.synced ? 40 : 0); x.restore();
    x.save(); x.globalAlpha = cl(tm / 0.4, 0, 1);
    if (o.quote) T(x, '“' + o.quote + '”', cx, y - 90, { size: 34, w: 400, align, a: 0.92 });
    let tx = align === 'left' ? cx : cx - fw / 2;
    if (D && D.synced) {
      x.beginPath(); x.arc(tx + 14, y - 10, 14, 0, 7); x.fillStyle = GR[o.col].pos; x.fill(); x.strokeStyle = '#0a0a0b'; x.lineWidth = 3.5;
      x.beginPath(); x.moveTo(tx + 7, y - 10); x.lineTo(tx + 12, y - 4); x.lineTo(tx + 21, y - 16); x.stroke(); tx += 40;
    }
    T(x, lbl, tx, y, { size: 24, fam: MONO, ls: 4, align: 'left' }); x.restore();
  }
  function frame(x, tm, w, h, o, d) {
    bg(x, tm, w, h, o);
    T(x, '5ABIFX', w > h ? 56 : 60, w > h ? 64 : 76, { size: 24, w: 700, ls: 6, a: 0.4, align: 'left' });
    T(x, 'GHOST', w - (w > h ? 56 : 60), w > h ? 64 : 76, { size: 20, fam: MONO, ls: 5, a: 0.45, align: 'right' });
    if (!d) return;
    if (w > h) { head(x, tm, d, 370, 300); bigNum(x, tm, d, 110, 560, 'left', o, w); block(x, tm, d, w * 0.52, 220, w * 0.42, 640, o); foot(x, tm, 110, h - 80, 'left', o); return; }
    const post = h / w < 1.4, cx = w / 2;
    head(x, tm, d, cx, post ? 220 : 320); bigNum(x, tm, d, cx, post ? 440 : 720, 'center', o, w);
    block(x, tm, d, 70, post ? 560 : 880, w - 140, post ? 480 : 680, o); foot(x, tm, cx, h - (post ? 60 : 90), 'center', o);
  }
  function size() { [W, H] = SIZES[O.size] || SIZES.story; cv.width = Math.round(W * SC); cv.height = Math.round(H * SC); }
  function loop(now) { if (!t0) t0 = now; const tm = ((now - t0) / 1000) % (O.len + 1); c.setTransform(SC, 0, 0, SC, 0, 0); frame(c, Math.min(tm, O.len), W, H, O, D); raf = requestAnimationFrame(loop); }
  const api = {
    set(o) { const s = O.size; Object.assign(O, o || {}); if (O.size !== s) size(); return api; },
    data(d) { D = d; t0 = 0; return api; },
    opts: O,
    replay() { t0 = 0; },
    start() { if (running) return; running = true; size(); t0 = 0; raf = requestAnimationFrame(loop); },
    stop() { running = false; cancelAnimationFrame(raf); },
    still(scale, o, d) {
      const oo = Object.assign({}, O, o || {}), [w, h] = SIZES[oo.size] || SIZES.story, cc = document.createElement('canvas');
      cc.width = Math.round(w * scale); cc.height = Math.round(h * scale); const x = cc.getContext('2d'); x.setTransform(scale, 0, 0, scale, 0, 0);
      const keep = D; D = d || D; frame(x, oo.len, w, h, oo, D); D = keep; return cc;
    },
    // records the live canvas for the card length (MP4 where the browser can, else WebM)
    record(onTick, done) {
      if (!window.MediaRecorder || !cv.captureStream) { done(null); return; }
      const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
      const mt = types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const rec = new MediaRecorder(cv.captureStream(30), mt ? { mimeType: mt, videoBitsPerSecond: 8e6 } : undefined), ch = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) ch.push(e.data); };
      rec.onstop = () => done(new Blob(ch, { type: (rec.mimeType || 'video/webm').split(';')[0] }));
      t0 = 0; rec.start(); let s = O.len; onTick(s);
      const iv = setInterval(() => { s--; onTick(s); if (s <= 0) { clearInterval(iv); rec.stop(); } }, 1000);
    },
  };
  return api;
}
window.CopierCard = { create, sizes: SIZES };
})();
