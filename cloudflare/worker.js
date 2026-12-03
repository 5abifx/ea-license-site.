// 5ABI.FX "updating" page.
// Runs on Cloudflare in front of Render. Every request goes straight through to the site.
// Only when the site is down (Render restarting during a deploy) AND a person opened a page
// in a browser, it shows updating.html instead of Cloudflare's grey 502 page.
// That page checks every 5 seconds and reloads itself when the site is back.
import PAGE from './updating.html';

const DOWN = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530]);

function wantsPage(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  const url = new URL(request.url);
  if (url.pathname.startsWith('/api/')) return false; // EAs, webhooks: keep real errors
  return (request.headers.get('accept') || '').includes('text/html');
}

function updatingPage() {
  return new Response(PAGE, {
    status: 503,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'retry-after': '30',
      'x-robots-tag': 'noindex',
    },
  });
}

export default {
  async fetch(request) {
    if (!wantsPage(request)) return fetch(request);
    try {
      const res = await fetch(request);
      if (DOWN.has(res.status)) return updatingPage();
      return res;
    } catch (e) {
      return updatingPage();
    }
  },
};
