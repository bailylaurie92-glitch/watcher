# N.E.G. Mission HUD · Earth & Sky Watch

A view-only mission-control page. It reads free, keyless public feeds in your browser and shows
every value with its source link and age. No server, no build step, no API keys.

> N.E.G. house scheme, not an official warning system. For emergencies follow local authorities and official alerts.

## What is in this folder

| Path | What it is |
|---|---|
| `index.html`, `style.css`, `app.js` | The HUD |
| `manifest.webmanifest`, `sw.js`, `icons/` | Installable app (PWA); the service worker caches only the page shell, never feeds |
| `vendor/leaflet/` | Map library (bundled, so no CDN is needed) |
| `data/neo.json` | Near-Earth-object snapshot (see "NEO snapshot") |
| `.github/workflows/neo-snapshot.yml`, `.github/scripts/make_neo.py` | Scheduled job that refreshes `data/neo.json` |
| `crime/index.html` | The Western MA crime watch, unchanged |
| `tools/` | Headless test script (optional, not needed on the website) |
| `screenshots/` | Desktop and mobile screenshots from the headless test |

## Put it on GitHub Pages (web UI only, about 10 minutes)

The GitHub connection I use is read-only, so you upload it yourself.

1. Open https://github.com/bailylaurie92-glitch/earth-sky-watch (the repo already has a LICENSE).
2. Click **Add file → Upload files**. Unzip `earth-sky-watch-hud-upload.zip` on your computer first.
   Drag in everything **except the `.github` folder**: `index.html`, `style.css`, `app.js`, `sw.js`,
   `manifest.webmanifest`, `README.md`, and the folders `icons`, `vendor`, `data`, `crime`.
   (Dragging folders works in Chrome and Safari. Skip `tools` and `screenshots`; they are optional.)
   Write a commit message such as "Add mission HUD" and click **Commit changes**.
3. The `.github` folder is hidden on many computers, so make its two files by hand:
   - **Add file → Create new file**. In the name box type `.github/workflows/neo-snapshot.yml`
     (typing the slashes creates the folders). Paste the contents of that file from the zip. Commit.
   - Again **Add file → Create new file**, name `.github/scripts/make_neo.py`, paste its contents. Commit.
4. Turn on the website: **Settings → Pages → Build and deployment → Source: Deploy from a branch →
   Branch: `main`, folder `/ (root)` → Save.** After a minute the address is
   `https://bailylaurie92-glitch.github.io/earth-sky-watch/`.
5. Let the NEO job write files: **Settings → Actions → General → Workflow permissions →
   Read and write permissions → Save.**
6. Run the NEO job once: **Actions → neo-snapshot → Run workflow.** It refreshes `data/neo.json`
   every 3 hours after that.

Note: GitHub switches off scheduled workflows on a public repo after 60 days with no repo activity.
If the NEO tiles say STALE, open Actions and re-enable the workflow.

## NEO snapshot (why it is a snapshot)

JPL's Sentry and Close-Approach APIs do not allow reads from a web page (no CORS headers), and NASA's NeoWs
needs a key. So a scheduled GitHub Action fetches them every 3 hours and commits `data/neo.json`.
The page marks those tiles **SNAPSHOT** and **PROPOSED**, shows the snapshot's age, and calls it STALE once it is
older than its own schedule plus a margin (3 h + 90 min = 4.5 h, counted from `generated_at`).
The file in this folder was generated for real on 2026-12-01 and will go stale after 4.5 h until the job runs.

## Sandbox panel (the Watcher)

The panel polls `http://127.0.0.1:8765/status.json` every 2 s. If the Watcher is not reachable, or its
`heartbeat_epoch` is older than 5 s, the panel shows **WATCHER OFFLINE** (grey, never green) and ignores the last status.

Browsers treat a public https page talking to your own computer carefully:

- **Chrome / Edge**: Local Network Access (Private Network Access) shows a permission prompt the first time
  the public page reaches 127.0.0.1. Click **Allow** once, before recording or demoing. The Watcher answers the
  preflight with `Access-Control-Allow-Private-Network: true`.
- **Safari**: may block `http://127.0.0.1` / `http://localhost` from an https page (mixed content). If the panel stays OFFLINE
  in Safari while the Watcher runs, use Chrome, or serve this folder locally (next bullet).
- **Firefox**: loopback is generally allowed, but it can be blocked by tracking-protection add-ons.
- **Always works**: serve the folder next to the Watcher, for example `python3 -m http.server 8799` in this folder, then open
  `http://127.0.0.1:8799/`. It is http to http on the same machine, so there is nothing to block.

The Watcher only accepts CORS from the exact origin `https://bailylaurie92-glitch.github.io` (plus its own `http://127.0.0.1:<port>`). Other `github.io` pages, a custom domain, and `localhost` will not get CORS headers.

## Using it

- Everything refreshes by itself (60 s to 15 min per feed, see **Feed health**). **R** refreshes now.
- Click any card, tile, row or map marker for details. Links like `#/feed/kp`, `#/hazard/space`,
  `#/log?scope=sandbox&since=2026-12-01T00:00:00Z`, `#/map?lat=42.18&lon=-72.34&z=8` open that view directly.
- Keys: **R** refresh · **E** export log · **S** snapshot · **A** alerts · **L** log · **M** map · **H / W** map home / world · **1–8** context panels · **?** help · **Esc** close.
- **Export log** gives JSONL (`ts_utc, ts_et, scope, hazard, level_from, level_to, summary, source_url, raw, test`, plus a few extras) or CSV (same columns without `raw`).
  The log keeps the newest 1000 rows in your browser and only records while the page is open.
- **Snapshot** copies a paste-ready text summary. A web page cannot embed a live chat with Atlas, so this is the honest "direct access":
  copy, Web Share, or download. To show an **Open Atlas** button, put its address in `CONFIG.atlasUrl` at the top of `app.js`.
- Phone: open the page, then "Add to Home Screen" (iPhone) or the Install button (Chrome). Shortcuts open the log, sandbox and health.

## Feeds used (all free, no key)

Working in testing: USGS earthquakes (4.5_day, significant_month), USGS HANS volcano alerts, NOAA SWPC (scales, Kp, X-ray, alerts),
NWS (point, Massachusetts, national severe, forecast), Open-Meteo, NASA EONET, WHO Disease Outbreak News, GDACS.
Best effort: GDELT (conflict headlines) is rate-limited and sends no CORS header at times; it then shows "no live data".
Link only (no readable feed): tsunami.gov, NHC, CDC, ECDC, ProMED, ACLED, ReliefWeb.

## Limits

- Levels are the N.E.G. house scheme (see **How levels work**). GDACS, EONET, WHO and GDELT are shown with no level.
- The log only sees events while the page is open. Detection lag is shown per row.
- EONET lags real events by hours. Tsunami and hurricane alerts are link only.
- Quakes: PAGER can lag a large quake by minutes; magnitude rules cover that gap.

## Run the headless test (optional)

```
cd tools && npm install && cd ..
python3 -m http.server 8799 &      # not 8765: that is the Watcher's port
node tools/test.js
```
