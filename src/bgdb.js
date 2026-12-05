// Heavy read-only reports run their SQL here, on a worker thread with its own read-only connection, so a
// slow query never freezes the site. The server has 0.5 CPU: a 2 s query locally is ~15 s there, and while
// the main thread waits every page (and Render's proxy) waits too, so visitors get the "updating" page.
// Use it for any report that scans a whole table (visits, journal_trades, sales_log...):
//   const rows = await bg.all('SELECT ...', [args]);  const row = await bg.get('SELECT ...', [args]);
// Falls back to the main connection if the worker cannot start (tests, odd platforms).
const path = require('path');
const { Worker } = require('worker_threads');

const SRC = `
const { parentPort, workerData } = require('worker_threads');
const Database = require(workerData.mod);
const db = new Database(workerData.file, { readonly: true, fileMustExist: true });
db.pragma('busy_timeout = 5000');
const cache = new Map();
parentPort.on('message', ({ id, sql, args, one }) => {
  try {
    let st = cache.get(sql); if (!st) { st = db.prepare(sql); cache.set(sql, st); }
    parentPort.postMessage({ id, rows: one ? st.get(...args) : st.all(...args) });
  } catch (e) { parentPort.postMessage({ id, err: e.message }); }
});`;

module.exports = function makeBg(db, dataDir) {
  let w = null, seq = 0, dead = false;
  const waiting = new Map();
  const start = () => {
    if (w || dead) return w;
    try {
      w = new Worker(SRC, { eval: true, workerData: { mod: require.resolve('better-sqlite3'), file: path.join(dataDir, 'licenses.db') } });
      w.unref();
      w.on('message', ({ id, rows, err }) => { const p = waiting.get(id); if (!p) return; waiting.delete(id); err ? p.reject(new Error(err)) : p.resolve(rows); });
      w.on('error', (e) => { console.error('[bgdb]', e.message); });
      w.on('exit', () => { w = null; for (const p of waiting.values()) p.reject(new Error('report worker stopped')); waiting.clear(); });
    } catch (e) { console.error('[bgdb] off:', e.message); dead = true; w = null; }
    return w;
  };
  const run = (sql, args = [], one = false) => {
    const wk = process.env.NODE_ENV === 'test' ? null : start();
    if (!wk) { const st = db.prepare(sql); return Promise.resolve(one ? st.get(...args) : st.all(...args)); }
    return new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, { resolve, reject }); wk.ref(); wk.postMessage({ id, sql, args, one }); })
      .finally(() => { if (!waiting.size && w) w.unref(); });
  };
  return { all: (sql, args) => run(sql, args, false), get: (sql, args) => run(sql, args, true) };
};
