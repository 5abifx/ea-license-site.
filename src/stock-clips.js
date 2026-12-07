// "Shuffle" backgrounds for Share Studio: free stock clips from Pixabay or Pexels (both free for commercial use).
// Nothing is stored on our side: the search runs live and the clip plays from their own servers.
// Needs env PIXABAY_API_KEY (pixabay.com/api/docs) or PEXELS_API_KEY (pexels.com/api); with neither, Shuffle is not shown.
// With both, each shuffle picks one of them at random.
// No movie / show / music-video clips: those are copyrighted, members use their own clip for that.
// q: search words (one picked at random); must: a clip is kept only if its tags (Pixabay) or page link (Pexels)
// contain one of these words, so a "Watches" shuffle never shows a city.
const TOPICS = {
  racing: { q: ['car burnout', 'drift car smoke', 'race car', 'tire smoke', 'drag race', 'sports car speed', 'motorcycle wheelie'], must: ['burnout', 'drift', 'race', 'racing', 'tire', 'tyre', 'smoke', 'speed', 'motorcycle', 'motorbike', 'sports car', 'supercar'] },
  dark: { q: ['dark city rain night', 'man silhouette rain', 'dark alley', 'man in hood dark', 'city night rain', 'thunder night city'], must: ['dark', 'night', 'rain', 'silhouette', 'shadow', 'hood', 'alley', 'thunder', 'noir'] },
  war: { q: ['soldier', 'army soldiers', 'military tank', 'battlefield smoke', 'military helicopter', 'warrior', 'explosion'], must: ['soldier', 'army', 'military', 'tank', 'war', 'battle', 'warrior', 'helicopter', 'explosion', 'weapon'] },
  beast: { q: ['lion roar', 'lion', 'wolf', 'tiger', 'black panther', 'bull', 'eagle', 'gorilla'], must: ['lion', 'wolf', 'tiger', 'panther', 'leopard', 'bull', 'eagle', 'gorilla', 'bear', 'predator'] },
  fight: { q: ['boxing', 'boxer training', 'mma fight', 'punching bag', 'gym workout dark', 'kickboxing'], must: ['boxing', 'boxer', 'mma', 'fight', 'punch', 'kick', 'gym', 'workout', 'martial'] },
  supercars: { q: ['supercar', 'lamborghini', 'ferrari', 'sports car night', 'luxury car'], must: ['supercar', 'lamborghini', 'ferrari', 'porsche', 'sports car', 'luxury car', 'car'] },
  money: { q: ['money cash', 'dollar bills', 'gold bars', 'money counting', 'luxury lifestyle', 'private jet', 'yacht'], must: ['money', 'cash', 'dollar', 'gold', 'banknote', 'luxury', 'jet', 'yacht', 'rich', 'wealth'] },
  watches: { q: ['luxury watch', 'wrist watch', 'gold watch', 'watch mechanism'], must: ['watch', 'wristwatch', 'clock'] },
  football: { q: ['soccer goal', 'football stadium', 'soccer player kick', 'football free kick', 'soccer ball net', 'stadium crowd cheering'], must: ['soccer', 'football', 'stadium', 'striker', 'goalkeeper', 'penalty'] },
  sports: { q: ['basketball dunk', 'formula 1 race', 'sprinter running track', 'stadium crowd', 'tennis serve', 'american football', 'cricket', 'athlete training'], must: ['basketball', 'formula', 'sprint', 'stadium', 'tennis', 'cricket', 'athlete', 'olympic', 'soccer', 'football'] },
  gaming: { q: ['gamer playing video game', 'game controller', 'gaming setup neon', 'esports', 'retro arcade', 'neon city night', 'cyberpunk city', 'rgb keyboard'], must: ['gaming', 'gamer', 'video game', 'controller', 'gamepad', 'joystick', 'esports', 'arcade', 'console', 'neon', 'cyberpunk', 'synthwave', 'rgb'] },
  fire: { q: ['fire flames', 'explosion fire', 'lightning storm', 'sparks', 'burning'], must: ['fire', 'flame', 'explosion', 'lightning', 'spark', 'burn', 'storm'] },
};
// query -> { at, list }. Kept 6 hours, and an old list is still served while a fresh one loads in the background,
// so a member almost never waits on Pixabay / Pexels (one live search took ~1.5 s and showed up in the slow log).
const cache = new Map();
const FRESH = 6 * 3600e3;
const inflight = new Map();   // query -> the search already running, so 12 tile thumbnails at once never search twice
module.exports = function registerStockClips(app, { requireUser, requireJournal }) {
  const ownerOnly = requireJournal;
  const pexels = () => process.env.PEXELS_API_KEY || '', pixabay = () => process.env.PIXABAY_API_KEY || '';
  const key = () => pexels() || pixabay();
  async function fromPexels(q, portrait) {
    const r = await fetch(`https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&orientation=${portrait ? 'portrait' : 'landscape'}&size=medium&per_page=40`, { headers: { Authorization: pexels() }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('pexels ' + r.status);
    const j = await r.json();
    return (j.videos || []).map((v) => {
      // the smallest file that is still at least 1080 on its short side (else the biggest), mp4 only
      const files = (v.video_files || []).filter((f) => f.file_type === 'video/mp4' && f.width && f.height).sort((a, b) => a.width * a.height - b.width * b.height);
      const f = files.find((x) => Math.min(x.width, x.height) >= 1080) || files[files.length - 1];
      return f && v.duration >= 5 ? { url: f.link, w: f.width, h: f.height, by: v.user?.name || '', page: v.url, src: 'Pexels', thumb: v.image || '', tags: String(v.url || '').toLowerCase().replace(/[-/]/g, ' ') } : null;
    }).filter(Boolean);
  }
  async function fromPixabay(q, portrait) {
    const r = await fetch(`https://pixabay.com/api/videos/?key=${encodeURIComponent(pixabay())}&q=${encodeURIComponent(q)}&video_type=film&safesearch=true&per_page=80`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error('pixabay ' + r.status);
    const j = await r.json();
    const list = (j.hits || []).map((h) => {
      const v = h.videos || {}, f = [v.large, v.medium, v.small].find((x) => x && x.url && Math.min(x.width, x.height) >= 720) || v.medium || v.small;
      return f && f.url && h.duration >= 5 ? { url: f.url, w: f.width, h: f.height, by: h.user || '', page: h.pageURL, src: 'Pixabay', thumb: (v.tiny && v.tiny.thumbnail) || (v.small && v.small.thumbnail) || (f && f.thumbnail) || '', tags: String(h.tags || '').toLowerCase() } : null;
    }).filter(Boolean);
    // Pixabay has no orientation filter for videos: prefer the ones that match, else keep all (they are cropped to fit)
    const fit = list.filter((c) => (portrait ? c.h > c.w : c.w >= c.h));
    return fit.length >= 5 ? fit : list;
  }
  // one search, shared by everyone who asks for it while it runs; the result lands in the cache
  function search(use, q, portrait, T) {
    const ck = use + '|' + q + (portrait ? '|p' : '|l');
    if (inflight.has(ck)) return inflight.get(ck);
    const p = (use === 'pexels' ? fromPexels(q, portrait) : fromPixabay(q, portrait)).then((all) => {
      const list = all.filter((c) => T.must.some((w) => c.tags.includes(w))).map(({ tags, ...c }) => c);
      cache.set(ck, { at: Date.now(), list });
      return list;
    }).finally(() => inflight.delete(ck));
    inflight.set(ck, p);
    return p;
  }
  const provider = () => (pexels() && pixabay() ? (Math.random() < 0.5 ? 'pexels' : 'pixabay') : pexels() ? 'pexels' : 'pixabay');
  // every clip already found for this topic and shape (any search word, either site), newest searches first
  function pool(topic, portrait) {
    const T = TOPICS[topic], tail = portrait ? '|p' : '|l', seen = new Set(), out = [];
    for (const use of ['pixabay', 'pexels']) for (const q of T.q) {
      const hit = cache.get(use + '|' + q + tail);
      if (hit) for (const c of hit.list) if (!seen.has(c.url)) { seen.add(c.url); out.push(c); }
    }
    return out;
  }
  app.get('/journal/studio/clips', requireUser, ownerOnly, async (req, res) => {
    if (!key()) return res.status(404).json({ clips: [] });
    const topic = TOPICS[req.query.topic] ? req.query.topic : 'racing', portrait = req.query.wide !== '1', T = TOPICS[topic];
    const q = T.q[Math.floor(Math.random() * T.q.length)], use = provider();
    const hit = cache.get(use + '|' + q + (portrait ? '|p' : '|l'));
    const have = pool(topic, portrait);
    // Answer at once from what is already found; the picked search word refreshes in the background when it is
    // missing or old, so each shuffle still adds variety for the next one.
    if (have.length) {
      if (!hit || Date.now() - hit.at > FRESH) search(use, q, portrait, T).catch(() => {});
      return res.json({ clips: have });
    }
    try { res.json({ clips: await search(use, q, portrait, T) }); } catch (e) { res.status(502).json({ clips: [] }); }
  });
  // After a start or a deploy the cache is empty: fill one search per topic and shape in the background, slowly
  // (one every 1.5 s, 24 in all, well inside the Pixabay and Pexels limits), so the first visitor does not wait.
  if (key() && process.env.NODE_ENV !== 'test') {
    const jobs = [];
    for (const [topic, T] of Object.entries(TOPICS)) for (const portrait of [true, false]) jobs.push([topic, T, portrait]);
    let i = 0;
    const next = () => {
      const j = jobs[i++]; if (!j) return;
      const [topic, T, portrait] = j;
      if (!pool(topic, portrait).length) search(provider(), T.q[0], portrait, T).catch(() => {});
      setTimeout(next, 1500).unref();
    };
    setTimeout(next, 5000).unref();
  }
  // same-origin copy of a Pexels / Pixabay clip, only for browsers where the direct file cannot be drawn into the video
  app.get('/journal/studio/clip', requireUser, ownerOnly, async (req, res) => {
    let u; try { u = new URL(String(req.query.u || '')); } catch { return res.status(400).end(); }
    if (u.protocol !== 'https:' || !/(^|\.)(pexels|pixabay)\.com$/.test(u.hostname)) return res.status(400).end();
    try {
      const r = await fetch(u, { headers: req.headers.range ? { Range: req.headers.range } : {} });
      res.status(r.status);
      ['content-type', 'content-length', 'content-range', 'accept-ranges'].forEach((h) => { const v = r.headers.get(h); if (v) res.setHeader(h, v); });
      res.setHeader('Cache-Control', 'private, max-age=3600');
      if (!r.body) return res.end();
      const reader = r.body.getReader();
      req.on('close', () => reader.cancel().catch(() => {}));
      for (;;) { const { done, value } = await reader.read(); if (done) break; if (!res.write(value)) await new Promise((ok) => res.once('drain', ok)); }
      res.end();
    } catch (e) { if (!res.headersSent) res.status(502); res.end(); }
  });
  return { enabled: () => !!key(), topics: Object.keys(TOPICS) };
};
