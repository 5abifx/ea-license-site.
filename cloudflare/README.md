# "Updating" page (Cloudflare Worker)

While Render deploys, the site is offline for about a minute (Render always stops the old copy
first because the site has a disk). Without this, visitors see Cloudflare's grey "502 Bad Gateway".
With it, they see the 5ABI.FX "We're making 5ABI.FX better" page, which reloads itself when the site is back.

- `worker.js`: passes every request straight to the site. Only for browser pages, and only when the
  site answers 502/503/504/52x or does not answer, it returns `updating.html` (status 503, not cached).
  `/api/...` (EAs, Stripe) always gets the real answer.
- `updating.html`: the page (logo built in, no other files needed).
- `wrangler.toml`: name + routes (5abifx.com and www.5abifx.com).

Free plan is enough (100,000 Worker requests a day).

## One-time setup (phone is fine)
1. Open dash.cloudflare.com > **Workers & Pages** > **Create** > **Import a repository**.
2. Connect GitHub if asked, then pick **5abifx/ea-license-site**.
3. Open **Advanced settings** and set **Path / Root directory** to `cloudflare`. Leave the rest as is.
4. Tap **Create and deploy**. Cloudflare reads `wrangler.toml` and adds the two routes by itself.
5. (Saves the free quota) Open the **5abifx.com** site > **Workers Routes** > **Add route**:
   route `5abifx.com/api/*`, Worker **None**. Do the same for `www.5abifx.com/api/*`.

The 5abifx.com DNS records must be orange-cloud (Proxied), which they already are when you see Cloudflare's 502 page.

To test: open https://5abifx.com while a Render deploy is running.
To turn it off: Workers & Pages > 5abifx-updating > Settings > Domains & Routes > remove the routes.
