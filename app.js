/* =====================================================================
   N.E.G. Mission HUD (Earth & Sky Watch). Client-side only, no keys.
   Built to Mira's design pack: W0-W4 world levels, S0-S3 sandbox levels,
   stale greyed out and excluded, WATCHER OFF grey never green, house rules labelled.
   Sections: 1 CONFIG · 2 HELPERS · 3 STORE/LOG · 4 FEED ENGINE · 5 FEEDS
             6 LEVELS/HAZARDS/TILES · 7 SANDBOX (Watcher) · 8 BADGES · 9 MAP
             10 CONTEXT PANELS · 11 UI/ROUTER · 12 BOOT
   Honesty rules: never invent data; every value keeps source + age; a stale or failed
   feed shows "no live value" and is left out of the overall level.
   ===================================================================== */
"use strict";

/* ============================ 1. CONFIG ============================ */
const CONFIG = {
  home: { name: "Bondsville / Palmer, MA", lat: 42.18, lon: -72.34 },
  tz: "America/New_York",
  fetchTimeoutMs: 15000,
  logCap: 1000,                 // Mira: capped, e.g. 1,000 rows
  seenCap: 2500,
  newHighlightMs: 15 * 60 * 1000,
  staleFactor: 3,               // N.E.G. HOUSE RULE: stale = no good fetch within 3 x poll interval
  deescalatePolls: 2,           // N.E.G. HOUSE RULE: escalate at once, de-escalate after 2 fresh polls
  /* The Watcher publishes status.json on the Mac. See README for the Safari / Chrome notes. */
  watcherUrl: "http://127.0.0.1:8765/status.json",
  watcherPollMs: 2000,                // the Watcher rewrites status.json every ~1 s
  watcherMaxHeartbeatAgeS: 5,         // schema: if now - heartbeat_epoch > 5 s the Watcher is treated as OFF
  neoUrl: "data/neo.json",
  /* Optional: address of your Atlas chat. Left empty on purpose (nothing invented). */
  atlasUrl: "",
  crimeUrl: "crime/",
  scannerUrl: "https://www.broadcastify.com/listen/feed/13375"
};
const U = {
  quakeDay:  "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson",
  quakeSig:  "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_month.geojson",
  scales:    "https://services.swpc.noaa.gov/products/noaa-scales.json",
  kp1m:      "https://services.swpc.noaa.gov/json/planetary_k_index_1m.json",
  xray6h:    "https://services.swpc.noaa.gov/json/goes/primary/xrays-6-hour.json",
  swpcAlerts:"https://services.swpc.noaa.gov/products/alerts.json",
  volc:      "https://volcanoes.usgs.gov/hans-public/api/volcano/getCapElevated",
  nwsSevere: "https://api.weather.gov/alerts/active?status=actual&message_type=alert&severity=Extreme,Severe",
  nwsMA:     "https://api.weather.gov/alerts/active?area=MA",
  nwsPoint:  "https://api.weather.gov/alerts/active?point=42.18,-72.34",
  nwsPoints: "https://api.weather.gov/points/42.18,-72.34",
  openMeteo: "https://api.open-meteo.com/v1/forecast?latitude=42.18&longitude=-72.34&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_gusts_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch&timezone=America%2FNew_York",
  eonet:     "https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=300&category=severeStorms,volcanoes,floods,earthquakes,drought,dustHaze,landslides,snow,tempExtremes,manmade,seaLakeIce",
  eonetFires:"https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=14&limit=300&category=wildfires",
  who:       "https://www.who.int/api/news/diseaseoutbreaknews?$top=15&$orderby=PublicationDate%20desc&$select=Title,PublicationDate,PublicationDateAndTime,UrlName,DonId,LastModified",
  gdelt:     "https://api.gdeltproject.org/api/v2/doc/doc?query=(airstrike%20OR%20missile%20OR%20shelling%20OR%20%22armed%20conflict%22)%20sourcelang:english&mode=artlist&maxrecords=25&format=json&timespan=12h&sort=datedesc"
};
const gdacsUrl = () => {
  const d = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  return `https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=EQ;TC;FL;VO;DR;WF&alertlevel=Orange;Red&fromdate=${d(30)}&todate=${d(-1)}`;
};

/* Level tables, straight from threat_levels.json */
const W = [
  { code: "W0", word: "QUIET",    hex: "#56B4E9", shape: "circle" },
  { code: "W1", word: "NOTICE",   hex: "#F0E442", shape: "triangle" },
  { code: "W2", word: "ELEVATED", hex: "#E69F00", shape: "diamond" },
  { code: "W3", word: "HIGH",     hex: "#CC79A7", shape: "pentagon" },
  { code: "W4", word: "EXTREME",  hex: "#FFFFFF", shape: "octagon" }
];
const S = [
  { code: "S0", word: "PASS",  hex: "#3DDC97" },
  { code: "S1", word: "WARN",  hex: "#F2C14E" },
  { code: "S2", word: "WRONG", hex: "#E0443A" },
  { code: "S3", word: "FAIL",  hex: "#A4133C" }
];

/* ============================ 2. HELPERS ============================ */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = (u) => { try { const x = new URL(u, location.href); return /^https?:$/.test(x.protocol) ? x.href : "#"; } catch { return "#"; } };
const ext = (u, label = "source ↗") => { const s = safeUrl(u); return s === "#" ? "" : `<a href="${esc(s)}" target="_blank" rel="noopener">${esc(label)}</a>`; };
const fmtET = new Intl.DateTimeFormat("en-US", { timeZone: CONFIG.tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true });
const fmtETs = new Intl.DateTimeFormat("en-GB", { timeZone: CONFIG.tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const fmtUTCs = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const fmtETday = new Intl.DateTimeFormat("en-US", { timeZone: CONFIG.tz, month: "short", day: "numeric" });
const toDate = (d) => d instanceof Date ? d : new Date(d);
const valid = (d) => d != null && !isNaN(toDate(d).getTime());
const et = (d) => valid(d) ? fmtET.format(toDate(d)) + " ET" : "time unknown";
const etDay = (d) => valid(d) ? fmtETday.format(toDate(d)) : "";
const utcStr = (d) => valid(d) ? toDate(d).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "";
function parseUTC(s) {                      // SWPC/GDACS stamps without a zone are UTC
  if (s == null) return null;
  let t = String(s).trim().replace(" ", "T");
  if (!/[zZ]|[+-]\d\d:?\d\d$/.test(t)) t += "Z";
  const d = new Date(t); return isNaN(d) ? null : d;
}
const secsAgo = (d) => valid(d) ? Math.round((Date.now() - toDate(d).getTime()) / 1000) : null;
function ago(d) {
  const s = secsAgo(d); if (s == null) return "age unknown";
  if (s < -90) return "in the future?";
  if (s < 45) return "just now";
  if (s < 3600) return Math.round(s / 60) + " min ago";
  if (s < 172800) return Math.round(s / 3600) + " h ago";
  return Math.round(s / 86400) + " d ago";
}
function ageShort(d) {                      // live counter text
  const s = secsAgo(d); if (s == null) return "–";
  if (s < 0) return "0 s";
  if (s < 120) return s + " s";
  if (s < 7200) return Math.floor(s / 60) + " min " + (s % 60) + " s";
  if (s < 172800) return (s / 3600).toFixed(1) + " h";
  return (s / 86400).toFixed(1) + " d";
}
const dur = (s) => s < 90 ? Math.round(s) + " s" : s < 5400 ? Math.round(s / 60) + " min" : s < 172800 ? (s / 3600).toFixed(1) + " h" : (s / 86400).toFixed(1) + " d";
const hav = (a, b, c, d) => { const R = 6371, r = Math.PI / 180, dl = (c - a) * r, dn = (d - b) * r; const x = Math.sin(dl / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const when = (d) => valid(d) ? `${et(d)} · ${utcStr(d)} · ${ago(d)}` : "";
const kv = (rows) => `<dl class="kv">${rows.filter(r => r[1] !== undefined && r[1] !== null && r[1] !== "").map(r => `<dt>${esc(r[0])}</dt><dd>${r[2] ? r[1] : esc(r[1])}</dd>`).join("")}</dl>`;
const jsonPre = (o) => `<pre class="msg">${esc(JSON.stringify(o, null, 2))}</pre>`;

/* ============================ 3. STORE / EVENT LOG ============================ */
const LS = {
  get(k, def) { try { const v = localStorage.getItem("esw." + k); return v == null ? def : JSON.parse(v); } catch { return def; } },
  set(k, v) { try { localStorage.setItem("esw." + k, JSON.stringify(v)); return true; } catch { return false; } }
};
const state = { persisted: LS.get("state", {}), save() { LS.set("state", this.persisted); } };
let LOG = LS.get("log2", []);               // rows in Mira's export shape (see logRow)
const session = { id: Date.now().toString(36), start: new Date(), newKeys: new Map(), unread: 0 };

/* "seen" sets per feed: the first ever load of a feed is a silent baseline, so the log
   only records things that appeared while the HUD was watching. */
const seen = {};
function seenSet(ns) {
  if (!seen[ns]) { const a = LS.get("seen." + ns, null); seen[ns] = { set: new Set(a || []), baselined: a !== null }; }
  return seen[ns];
}
function persistSeen(ns) {
  const s = seen[ns]; if (!s) return;
  let a = [...s.set]; if (a.length > CONFIG.seenCap) { a = a.slice(-CONFIG.seenCap); s.set = new Set(a); }
  LS.set("seen." + ns, a);
}
/** One log row = one transition or one newly appeared item. Fields follow Mira's export proposal. */
function logRow(r) {
  const now = new Date(), ev = r.eventTime && valid(r.eventTime) ? toDate(r.eventTime) : null;
  const row = {
    id: now.getTime().toString(36) + Math.random().toString(36).slice(2, 5),
    ts_utc: now.toISOString(), ts_et: et(now),
    scope: r.scope || "world", hazard: r.hazard || "", kind: r.kind || "event",
    level_from: r.from ?? null, level_to: r.to ?? null,
    summary: r.summary || "", source_url: r.url || "", raw: r.raw || null, test: !!r.test,
    event_time_utc: ev ? ev.toISOString() : null, lag_s: ev ? Math.max(0, Math.round((now - ev) / 1000)) : null,
    feed: r.feed || "", lat: r.lat ?? null, lon: r.lon ?? null, session: session.id
  };
  LOG.push(row); if (LOG.length > CONFIG.logCap) LOG = LOG.slice(-CONFIG.logCap);
  LS.set("log2", LOG);
  if (r.key) session.newKeys.set(r.key, Date.now());
  if (row.kind !== "system") { session.unread++; updateTitle(); }
  if (r.toast !== false && row.kind !== "system") toast(row);
  if (isLoud(row)) notifyLoud(row);
  return row;
}
const isLoud = (row) => (row.scope === "world" && typeof row.level_to === "number" && row.level_to >= 3) || (row.scope === "sandbox" && typeof row.level_to === "number" && row.level_to >= 2);
/** candidates: [{key, hazard, level (0-4 or null), summary, eventTime, url, raw, lat, lon, feed}] */
function detect(ns, candidates) {
  const s = seenSet(ns), fresh = [];
  for (const c of candidates) if (!s.set.has(c.key)) { s.set.add(c.key); fresh.push(c); }
  if (!s.baselined) { s.baselined = true; persistSeen(ns); return; }
  if (fresh.length) { fresh.forEach(c => logRow({ scope: "world", kind: "event", hazard: c.hazard, from: null, to: c.level, summary: c.summary, url: c.url, raw: c.raw, eventTime: c.eventTime, key: c.key, feed: c.feed || ns, lat: c.lat, lon: c.lon })); persistSeen(ns); }
}
const isNew = (key) => { const t = session.newKeys.get(key); return !!t && Date.now() - t < CONFIG.newHighlightMs; };
function updateTitle() { document.title = (session.unread ? `(${session.unread}) ` : "") + "N.E.G. Mission HUD · Earth & Sky Watch"; }

let alertsOn = LS.get("alertsOn", false), audioCtx = null;
function beep() { try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); const o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.type = "sine"; o.frequency.value = 880; g.gain.value = .06; o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + .25); } catch { /* no audio */ } }
function notifyLoud(row) {
  if (!alertsOn) return; beep();
  try { if ("Notification" in window && Notification.permission === "granted") new Notification(`${row.scope === "sandbox" ? "SANDBOX" : "WORLD"}: ${row.summary}`, { body: row.hazard, tag: row.id }); } catch { /* ignore */ }
}

/* ============================ 4. FEED ENGINE ============================ */
const FEEDS = {}, DATA = {};
function defFeed(id, def) {
  FEEDS[id] = Object.assign({ id, optional: false, group: "world", intervalMs: 60000, status: "pending", lastOk: null, lastTry: null, latency: null, lat: [], ok: 0, fail: 0, fails: 0, err: null,
    asOf: null, count: null, due: 0, running: false, maxBackoffMs: 600000, wasFresh: null }, def);
}
async function timedFetch(url, opts = {}) {
  const t0 = performance.now(), ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || CONFIG.fetchTimeoutMs);
  try {
    const res = await fetch(url, Object.assign({ signal: ctrl.signal, cache: "no-store" }, opts.init || {}));
    if (!res.ok) { const e = new Error("HTTP " + res.status); e.http = res.status; throw e; }
    return { body: await res.json(), ms: performance.now() - t0 };
  } catch (e) {
    if (e.name === "AbortError") throw new Error("timed out after " + (opts.timeoutMs || CONFIG.fetchTimeoutMs) / 1000 + " s");
    if (e instanceof SyntaxError) throw new Error("reply was not valid JSON (possibly rate-limited)");
    if (e instanceof TypeError) throw new Error("network/CORS blocked: " + (e.message || "failed to fetch"));
    throw e;
  } finally { clearTimeout(timer); }
}
/** Stale rule. Live feeds: no good fetch within 3 x poll interval. Snapshots (NEO): older than the
    snapshot job's own cron interval + margin, counted from the file's generated_at, not from our fetch. */
function staleLimitMs(f) {
  if (f.staleLimit) return f.staleLimit();
  return Math.max(f.intervalMs * CONFIG.staleFactor, 0);
}
function refTime(f) { return f.snapshot ? f.asOf : f.lastOk; }
function isFresh(f) {
  if (!f || f.status !== "ok" || !f.lastOk) return false;
  if (!navigator.onLine) return false;                       // offline: the whole HUD goes to the stale look at once
  const ref = refTime(f); if (!valid(ref)) return false;
  return Date.now() - toDate(ref).getTime() <= staleLimitMs(f);
}
/** UI state: fresh | stale | snap | pend | link | none */
function feedState(f) {
  if (f.status === "pending") return "pend";
  if (f.status === "none") return "none";
  return isFresh(f) ? (f.snapshot ? "snap" : "fresh") : "stale";
}
async function runFeed(id) {
  const f = FEEDS[id]; if (!f || f.running) return;
  f.running = true; f.lastTry = new Date();
  try {
    const out = await f.load();
    f.status = "ok"; f.lastOk = new Date(); f.err = null; f.ok++; f.fails = 0;
    f.latency = out.ms; f.lat.push(out.ms); if (f.lat.length > 30) f.lat.shift();
    f.asOf = out.asOf || null; f.count = out.count ?? null;
    f.due = Date.now() + f.intervalMs;
  } catch (e) {
    f.err = e.message || String(e); f.fail++; f.fails++;
    if (f.optional && e.http === 404) { f.status = "none"; f.err = "not published yet (HTTP 404)"; f.fails = 0; f.due = Date.now() + f.intervalMs; }
    else { if (f.status === "pending") f.status = "err"; f.due = Date.now() + Math.min(f.intervalMs * Math.pow(2, Math.min(f.fails, 3)) / 2, f.maxBackoffMs); }
    if (f.onFail) f.onFail(e);
  } finally { f.running = false; checkFeedTransition(f); scheduleRender(); }
}
/** feed-health transitions go to the log as scope "feed" */
function checkFeedTransition(f) {
  if (f.group === "lab") return;
  const fr = isFresh(f);
  if (f.wasFresh !== null && f.wasFresh !== fr && f.status !== "pending") {
    logRow({ scope: "feed", kind: "feed", hazard: f.id, from: f.wasFresh ? "FRESH" : "STALE", to: fr ? "FRESH" : "STALE", summary: `${f.name}: ${fr ? "fresh again" : "STALE" + (f.err ? " (" + f.err + ")" : "")}`, url: f.home, feed: f.id, toast: false });
  }
  if (f.status !== "pending" && !(f.status === "none")) f.wasFresh = fr;
}
function sweepFeedStates() { Object.values(FEEDS).forEach(checkFeedTransition); }
let lastGdelt = 0;
function tickFeeds() {
  const now = Date.now();
  for (const f of Object.values(FEEDS)) {
    if (f.running || now < f.due) continue;
    if (!navigator.onLine && f.id !== "watcher") continue;
    if (f.id === "gdelt") { if (now - lastGdelt < 6000) continue; lastGdelt = now; }
    runFeed(f.id);
  }
}
function refreshAll() { Object.values(FEEDS).forEach(f => { f.due = 0; }); tickFeeds(); toast({ scope: "sys", summary: "Refreshing all feeds…" }); }

/* ============================ 5. FEEDS ============================ */
const ITEMS = new Map();                      // key -> item (drawer + deep links)
const reg = (it) => { ITEMS.set(it.key, it); return it; };

/* ---- level rules (each tagged OFFICIAL SCALE vs HOUSE RULE in the rules drawer) ---- */
const rankW = (n) => n <= 0 ? 0 : n >= 4 ? 4 : n;                   // NOAA R/S/G 1-5 -> W (HOUSE rank map: 4 or 5 -> W4)
const PAGER_W = { red: 4, orange: 3, yellow: 2 };
function quakeW(q) {                                                // USGS PAGER + magnitude classes
  if (q.alert && PAGER_W[q.alert]) return PAGER_W[q.alert];
  if (q.mag >= 7) return 2;                                         // HOUSE: PAGER can lag a big quake
  if (q.mag >= 6 || q.tsunami) return 1;                            // HOUSE: M>=6.0 or USGS tsunami flag set
  return 0;
}
const VOLC_RANK = { ADVISORY: 1, YELLOW: 1, WATCH: 2, ORANGE: 2, WARNING: 3, RED: 3 };
function volcW(v) {
  const r = Math.max(VOLC_RANK[String(v.alert || "").toUpperCase()] || 0, VOLC_RANK[String(v.color || "").toUpperCase()] || 0);
  if (!v.elevated) return 0;
  return r === 3 && String(v.capSeverity || "").toLowerCase() === "extreme" ? 4 : r;   // HOUSE: WARNING + Extreme -> W4
}
const nwsW = (sev) => ({ Minor: 1, Moderate: 2, Severe: 3, Extreme: 4 }[sev] ?? 1);   // Unknown -> W1 "severity unknown" (HOUSE)
const kpToG = (kp) => Math.max(0, Math.floor(kp + 1e-9) - 4);                          // NOAA Kp->G table: 5=G1 ... 9=G5
const fluxClass = (f) => { if (!(f > 0)) return "–"; const k = f < 1e-7 ? ["A", 1e-8] : f < 1e-6 ? ["B", 1e-7] : f < 1e-5 ? ["C", 1e-6] : f < 1e-4 ? ["M", 1e-5] : ["X", 1e-4]; return k[0] + (f / k[1]).toFixed(1); };

/* ---- Earth: USGS earthquakes ---- */
function normQuake(f) {
  const p = f.properties || {}, c = (f.geometry && f.geometry.coordinates) || [];
  const q = { key: "q:" + f.id, kind: "quake", id: f.id, mag: p.mag, place: p.place || "Unknown location", time: p.time, updated: p.updated, url: p.url,
    tsunami: !!p.tsunami, alert: p.alert, felt: p.felt, sig: p.sig, magType: p.magType, status: p.status, lon: c[0], lat: c[1], depth: c[2] };
  q.title = `M${p.mag != null ? p.mag.toFixed(1) : "?"} ${q.place}`; q.w = p.mag != null ? quakeW(q) : 0; return reg(q);
}
const quakeRaw = (q) => ({ id: q.id, mag: q.mag, alert: q.alert || null, tsunami: q.tsunami ? 1 : 0, time: q.time });
defFeed("quakes", { name: "USGS quakes M4.5+ (24 h)", short: "USGS quakes", group: "earth", intervalMs: 60000, url: U.quakeDay, home: "https://earthquake.usgs.gov/earthquakes/map/", asOfLabel: "feed generated",
  async load() {
    const { body, ms } = await timedFetch(U.quakeDay);
    const qs = (body.features || []).map(normQuake).filter(q => q.mag != null);
    DATA.quakes = qs;
    const s = seenSet("quakes"), cands = [];
    for (const q of qs) {
      cands.push({ key: q.key, hazard: "quake", level: q.w, summary: `M${q.mag.toFixed(1)} earthquake: ${q.place}${q.alert ? " · PAGER " + q.alert.toUpperCase() : ""}${q.tsunami ? " · tsunami flag set, check tsunami.gov" : ""}`, eventTime: q.time, url: q.url, raw: quakeRaw(q), lat: q.lat, lon: q.lon });
      if (q.alert && s.set.has(q.key)) cands.push({ key: `qa:${q.id}:${q.alert}`, hazard: "quake", level: q.w, summary: `PAGER ${q.alert.toUpperCase()} assigned: M${q.mag.toFixed(1)} ${q.place}`, eventTime: q.updated, url: q.url, raw: quakeRaw(q), lat: q.lat, lon: q.lon });
    }
    detect("quakes", cands);
    return { ms, asOf: body.metadata && body.metadata.generated ? new Date(body.metadata.generated) : null, count: qs.length };
  } });
defFeed("quakesSig", { name: "USGS significant quakes (30 d)", short: "USGS significant", group: "earth", intervalMs: 60000, url: U.quakeSig, home: "https://earthquake.usgs.gov/earthquakes/map/", asOfLabel: "feed generated",
  async load() {
    const { body, ms } = await timedFetch(U.quakeSig);
    DATA.quakesSig = (body.features || []).map(normQuake).filter(q => q.mag != null);
    return { ms, asOf: body.metadata && body.metadata.generated ? new Date(body.metadata.generated) : null, count: DATA.quakesSig.length };
  } });

/* ---- Earth: USGS volcanoes (U.S. only) ---- */
defFeed("volc", { name: "USGS HANS volcano alerts (U.S.)", short: "USGS HANS", group: "earth", intervalMs: 300000, url: U.volc, home: "https://volcanoes.usgs.gov/hans-public/", asOfLabel: "newest notice",
  async load() {
    const { body, ms } = await timedFetch(U.volc);
    const list = (Array.isArray(body) ? body : []).map(v => {
      const it = { key: "v:" + (v.notice_identifier || v.vnum), kind: "volcano", vnum: String(v.vnum), name: String(v.volcano_name_appended || v.volcano_name || "Volcano").replace(/\s+Volcano$/, ""),
        lat: v.latitude, lon: v.longitude, color: v.color_code, alert: v.alert_level, obs: v.obs_fullname, synopsis: v.synopsis, capSeverity: v.cap_severity,
        sent: v.sent_date_cap ? new Date(v.sent_date_cap) : null, elevated: v.is_elevated_cap !== false, nid: v.notice_identifier,
        url: v.notice_identifier ? "https://volcanoes.usgs.gov/hans-public/notice/" + encodeURIComponent(v.notice_identifier) : "https://volcanoes.usgs.gov/" };
      it.w = volcW(it); it.title = `${it.name}: ${it.alert || ""} (${it.color || ""})`; return reg(it);
    });
    DATA.volc = list;
    detect("volc", list.map(v => ({ key: v.key, hazard: "volcano", level: v.w, summary: `${v.name}: ${v.alert} / ${v.color}${v.elevated ? "" : " (no longer elevated)"}`, eventTime: v.sent, url: v.url, lat: v.lat, lon: v.lon,
      raw: { vnum: v.vnum, alert_level: v.alert, color_code: v.color, cap_severity: v.capSeverity, sent_date_cap: v.sent && v.sent.toISOString() } })));
    const newest = list.reduce((m, v) => v.sent && (!m || v.sent > m) ? v.sent : m, null);
    return { ms, asOf: newest, count: list.filter(v => v.elevated).length };
  } });

/* ---- Space: NOAA SWPC ---- */
defFeed("scales", { name: "NOAA SWPC scales (R/S/G)", short: "NOAA scales", group: "space", intervalMs: 60000, url: U.scales, home: "https://www.swpc.noaa.gov/noaa-scales-explanation", asOfLabel: "SWPC stamp",
  async load() {
    const { body, ms } = await timedFetch(U.scales);
    const c = body["0"]; if (!c) throw new Error("unexpected scales format");
    const n = (x) => { const v = parseInt(x && x.Scale, 10); return isNaN(v) ? null : v; };
    const cur = { R: n(c.R), S: n(c.S), G: n(c.G) };
    const asOf = parseUTC(`${c.DateStamp}T${c.TimeStamp}`);
    const fc = ["1", "2", "3"].map(k => body[k]).filter(Boolean).map(d => ({ date: d.DateStamp, G: n(d.G), R: d.R, S: d.S }));
    DATA.scales = { cur, asOf, fc, raw: c };
    return { ms, asOf, count: 3 };
  } });
defFeed("kp", { name: "NOAA SWPC Kp (1-min estimate)", short: "NOAA Kp", group: "space", intervalMs: 60000, url: U.kp1m, home: "https://www.swpc.noaa.gov/products/planetary-k-index", asOfLabel: "latest sample",
  async load() {
    const { body, ms } = await timedFetch(U.kp1m);
    if (!Array.isArray(body) || !body.length) throw new Error("empty Kp feed");
    const series = body.slice(-360).map(r => ({ t: parseUTC(r.time_tag), kp: r.estimated_kp })).filter(r => r.t && r.kp != null);
    const last = series[series.length - 1];
    DATA.kp = { series, cur: last.kp, asOf: last.t };
    return { ms, asOf: last.t, count: series.length };
  } });
defFeed("xray", { name: "GOES X-ray flux (6 h)", short: "GOES X-ray", group: "space", ctx: true, intervalMs: 60000, url: U.xray6h, home: "https://www.swpc.noaa.gov/products/goes-x-ray-flux", asOfLabel: "latest sample",
  async load() {
    const { body, ms } = await timedFetch(U.xray6h);
    const rows = (Array.isArray(body) ? body : []).filter(r => r.energy === "0.1-0.8nm" && r.flux > 0).map(r => ({ t: parseUTC(r.time_tag), f: r.flux }));
    if (!rows.length) throw new Error("no 0.1-0.8nm samples");
    const cur = rows[rows.length - 1], max = rows.reduce((m, r) => r.f > m.f ? r : m, rows[0]);
    DATA.xray = { rows, cur, max, asOf: cur.t };
    if (max.f >= 1e-5) detect("xray", [{ key: "xf:" + max.t.getTime(), hazard: "space", level: null, summary: `Solar flare peak ${fluxClass(max.f)} (context, not scored)`, eventTime: max.t, url: "https://www.swpc.noaa.gov/products/goes-x-ray-flux", raw: { flux: max.f } }]); else detect("xray", []);
    return { ms, asOf: cur.t, count: rows.length };
  } });
function alertTitle(msg) {
  const lines = String(msg || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  return lines.find(l => /^(ALERT|WARNING|WATCH|SUMMARY|EXTENDED WARNING|CONTINUED ALERT|CANCEL WARNING|CANCEL WATCH):/i.test(l)) || lines.find(l => /Space Weather Message Code/i.test(l)) || lines[0] || "SWPC message";
}
defFeed("swpcAlerts", { name: "NOAA SWPC alerts & watches", short: "NOAA alerts", group: "space", ctx: true, intervalMs: 60000, url: U.swpcAlerts, home: "https://www.swpc.noaa.gov/products/alerts-watches-and-warnings", asOfLabel: "newest message",
  async load() {
    const { body, ms } = await timedFetch(U.swpcAlerts);
    if (!Array.isArray(body)) throw new Error("unexpected alerts format");
    const list = body.map(a => {
      const title = alertTitle(a.message), m = title.match(/\b([GSR])([1-5])\b/);
      return reg({ key: `s:${a.product_id}:${a.issue_datetime}`, kind: "swpc", title, w: m ? rankW(parseInt(m[2], 10)) : 0, time: parseUTC(a.issue_datetime), message: a.message, pid: a.product_id, url: "https://www.swpc.noaa.gov/products/alerts-watches-and-warnings" });
    }).filter(a => a.time).sort((a, b) => b.time - a.time);
    DATA.swpcAlerts = list;
    // alerts/watches are logged (info) but forecasts and watches never raise the level (HOUSE RULE)
    detect("swpcAlerts", list.slice(0, 60).map(a => ({ key: a.key, hazard: "space", level: a.w, summary: a.title, eventTime: a.time, url: a.url, raw: { product_id: a.pid } })));
    return { ms, asOf: list[0] && list[0].time, count: list.length };
  } });

/* ---- Weather: NWS ---- */
function normNws(f, scope) {
  const p = f.properties || {};
  return reg({ key: "n:" + (p.id || f.id), kind: "nws", id: p.id || f.id, scope, event: p.event, severity: p.severity, urgency: p.urgency, certainty: p.certainty, headline: p.headline,
    description: p.description, instruction: p.instruction, area: p.areaDesc, sent: parseUTC(p.sent), onset: p.onset && parseUTC(p.onset), expires: p.expires && parseUTC(p.expires), ends: p.ends && parseUTC(p.ends), sender: p.senderName,
    geometry: f.geometry, w: nwsW(p.severity), url: p["@id"] || f.id, title: `${p.event || "Alert"}: ${String(p.areaDesc || "").slice(0, 90)}` });
}
defFeed("nwsSevere", { name: "NWS Extreme/Severe alerts (U.S.)", short: "NWS U.S. severe", group: "weather", ctx: true, intervalMs: 180000, url: U.nwsSevere, home: "https://alerts.weather.gov/", asOfLabel: "feed updated",
  async load() {
    const { body, ms } = await timedFetch(U.nwsSevere);
    const list = (body.features || []).map(f => normNws(f, "us")).sort((a, b) => b.w - a.w || (b.sent || 0) - (a.sent || 0));
    DATA.nwsSevere = list;
    detect("nwsSevere", list.filter(a => a.severity === "Extreme").map(a => ({ key: a.key, hazard: "us-weather", level: null, summary: `${a.event}: ${String(a.area).slice(0, 100)} (U.S. context, not scored)`, eventTime: a.sent, url: a.url, raw: { severity: a.severity } })));
    return { ms, asOf: body.updated ? new Date(body.updated) : null, count: list.length };
  } });
function localDetect(list, ns) {
  detect("local." + ns, list.map(a => ({ key: "l:" + a.id, feed: a.scope === "point" ? "nwsPoint" : "nwsMA", hazard: a.scope === "point" ? "home-weather" : "ma-weather", level: a.scope === "point" ? a.w : null,
    summary: `${a.scope === "point" ? "AT HOME POINT" : "Massachusetts"}: ${a.event} (${a.severity || "severity unknown"})`, eventTime: a.sent, url: a.url, raw: { severity: a.severity, urgency: a.urgency, certainty: a.certainty, event: a.event }, lat: CONFIG.home.lat, lon: CONFIG.home.lon })));
}
defFeed("nwsPoint", { name: "NWS alerts at Bondsville/Palmer", short: "NWS point", group: "local", intervalMs: 60000, url: U.nwsPoint, home: "https://forecast.weather.gov/MapClick.php?lat=42.18&lon=-72.34", asOfLabel: "feed updated",
  async load() {
    const { body, ms } = await timedFetch(U.nwsPoint);
    DATA.nwsPoint = (body.features || []).map(f => normNws(f, "point"));
    localDetect(DATA.nwsPoint, "point");
    return { ms, asOf: body.updated ? new Date(body.updated) : null, count: DATA.nwsPoint.length };
  } });
defFeed("nwsMA", { name: "NWS alerts, Massachusetts", short: "NWS MA", group: "local", ctx: true, intervalMs: 60000, url: U.nwsMA, home: "https://alerts.weather.gov/search?area=MA", asOfLabel: "feed updated",
  async load() {
    const { body, ms } = await timedFetch(U.nwsMA);
    DATA.nwsMA = (body.features || []).map(f => normNws(f, "state")).sort((a, b) => b.w - a.w);
    const pids = new Set((DATA.nwsPoint || []).map(a => a.id));
    localDetect(DATA.nwsMA.filter(a => !pids.has(a.id)), "ma");
    return { ms, asOf: body.updated ? new Date(body.updated) : null, count: DATA.nwsMA.length };
  } });
defFeed("forecast", { name: "NWS forecast, Bondsville/Palmer", short: "NWS forecast", group: "local", ctx: true, intervalMs: 600000, url: U.nwsPoints, home: "https://www.weather.gov/box/", asOfLabel: "forecast issued",
  async load() {
    const F = FEEDS.forecast;
    if (!F.fcUrl) { const pt = await timedFetch(U.nwsPoints); F.fcUrl = pt.body.properties.forecast; F.place = pt.body.properties.relativeLocation && pt.body.properties.relativeLocation.properties; F.office = pt.body.properties.gridId; }
    const { body, ms } = await timedFetch(F.fcUrl), pr = body.properties || {};
    DATA.forecast = { periods: (pr.periods || []).slice(0, 6), updated: pr.updateTime ? new Date(pr.updateTime) : null, place: F.place, office: F.office };
    return { ms, asOf: DATA.forecast.updated, count: DATA.forecast.periods.length };
  } });
const WMO = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Rime fog", 51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle", 56: "Freezing drizzle", 57: "Freezing drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain", 71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Rain showers", 81: "Rain showers", 82: "Violent showers", 85: "Snow showers", 86: "Snow showers", 95: "Thunderstorm", 96: "Thunderstorm, hail", 99: "Thunderstorm, hail" };
defFeed("current", { name: "Open-Meteo current conditions", short: "Open-Meteo", group: "local", ctx: true, intervalMs: 300000, url: U.openMeteo, home: "https://open-meteo.com/", asOfLabel: "model time",
  async load() {
    const { body, ms } = await timedFetch(U.openMeteo);
    const c = body.current; if (!c) throw new Error("no current block");
    const t = new Date(Date.parse(c.time + ":00Z") - (body.utc_offset_seconds || 0) * 1000);
    DATA.current = { c, t }; return { ms, asOf: t, count: 1 };
  } });

/* ---- NEO: scheduled snapshot of JPL Sentry + CAD (PROPOSED in the design) ---- */
const AU_LD = 149597870.7 / 384400;
defFeed("neo", { name: "JPL Sentry + CAD (snapshot)", short: "JPL snapshot", group: "space", snapshot: true, optional: true, proposed: true, intervalMs: 3600000, url: CONFIG.neoUrl, home: "https://ssd.jpl.nasa.gov/sentry/", asOfLabel: "snapshot made",
  staleLimit() { const d = DATA.neo; const h = d && d.cron_interval_hours > 0 ? d.cron_interval_hours : 3, m = d && d.stale_margin_minutes >= 0 ? d.stale_margin_minutes : 90; return (h * 60 + m) * 60000; },
  async load() {
    const { body, ms } = await timedFetch(CONFIG.neoUrl + "?t=" + Math.floor(Date.now() / 60000));
    const gen = body && body.generated_at ? new Date(body.generated_at) : null;
    if (!valid(gen)) throw new Error("snapshot has no valid generated_at");
    DATA.neo = body;
    return { ms, asOf: gen, count: ((body.cad && body.cad.count) || 0) };
  } });
/** derived NEO view: passes still in the future, nearest, <1 LD within 7 days, Sentry top */
function neoView() {
  const d = DATA.neo; if (!d) return null;
  const now = Date.now(), objs = ((d.cad && d.cad.objects) || []).map(o => Object.assign({}, o, { t: new Date(o.time_utc) })).filter(o => valid(o.t)).sort((a, b) => a.t - b.t);
  const future = objs.filter(o => o.t.getTime() >= now);
  const next = future[0] || null;
  const close7 = future.filter(o => o.t.getTime() <= now + 7 * 864e5 && o.dist_ld < 1);
  const so = ((d.sentry && d.sentry.objects) || []);
  const torinoMax = d.sentry ? d.sentry.torino_max : null;                       // null = no rated objects, never 0
  const ps = so.map(o => Math.max(o.ps_cum ?? -99, o.ps_max ?? -99));
  const psMax = ps.length ? Math.max(...ps) : null;
  const top = so.slice().sort((a, b) => Math.max(b.ps_cum ?? -99, b.ps_max ?? -99) - Math.max(a.ps_cum ?? -99, a.ps_max ?? -99))[0] || null;
  let wCad = close7.length ? 1 : 0;                                              // HOUSE: pass inside 1 LD within 7 d -> W1, never above W1
  let wSentry = torinoMax == null ? 0 : torinoMax <= 0 ? 0 : torinoMax === 1 ? 1 : torinoMax <= 4 ? 2 : torinoMax <= 7 ? 3 : 4;
  if (psMax != null && psMax > 0) wSentry = Math.max(wSentry, 2);               // HOUSE: Palermo > 0 -> at least W2
  const monitoring = so.filter(o => Math.max(o.ps_cum ?? -99, o.ps_max ?? -99) > -2 && Math.max(o.ps_cum ?? -99, o.ps_max ?? -99) <= 0);
  return { next, close7, torinoMax, psMax, top, wCad, wSentry, w: Math.max(wCad, wSentry), monitoring, sentryCount: d.sentry && d.sentry.count, passes: future.length };
}

/* ---- World context: GDACS, EONET, WHO, GDELT (shown, no level: not in Mira's scheme) ---- */
defFeed("gdacs", { name: "GDACS Orange/Red disaster alerts", short: "GDACS", group: "world", ctx: true, intervalMs: 600000, url: "https://www.gdacs.org/gdacsapi/", home: "https://www.gdacs.org/", asOfLabel: "newest modification",
  async load() {
    const { body, ms } = await timedFetch(gdacsUrl());
    const cutoff = Date.now() - 3 * 864e5, names = { EQ: "Earthquake", TC: "Tropical cyclone", FL: "Flood", VO: "Volcano", DR: "Drought", WF: "Wildfire" };
    const list = (body.features || []).map(f => {
      const p = f.properties || {}, c = f.geometry && f.geometry.coordinates;
      return reg({ key: `g:${p.eventtype}${p.eventid}:${p.alertlevel}`, kind: "gdacs", type: p.eventtype, typeName: names[p.eventtype] || p.eventtype, alertlevel: p.alertlevel, name: p.name, country: p.country,
        from: parseUTC(p.fromdate), to: parseUTC(p.todate), modified: parseUTC(p.datemodified), lat: c && c[1], lon: c && c[0], url: (p.url && p.url.report) || "https://www.gdacs.org/", score: p.alertscore,
        title: `${p.alertlevel} ${names[p.eventtype] || p.eventtype}: ${p.name || p.eventname || ""}`.trim() });
    }).filter(g => g.to && g.to.getTime() >= cutoff).sort((a, b) => (a.alertlevel === "Red" ? 0 : 1) - (b.alertlevel === "Red" ? 0 : 1) || (b.modified || 0) - (a.modified || 0));
    DATA.gdacs = list;
    detect("gdacs", list.map(g => ({ key: g.key, hazard: "gdacs", level: null, summary: g.title + " (GDACS " + g.alertlevel + ", context, not scored)", eventTime: g.from, url: g.url, lat: g.lat, lon: g.lon, raw: { alertlevel: g.alertlevel } })));
    const newest = list.reduce((m, g) => g.modified && (!m || g.modified > m) ? g.modified : m, null);
    return { ms, asOf: newest, count: list.length };
  } });
const EO_COL = { wildfires: "#E69F00", severeStorms: "#9aa8ff", volcanoes: "#CC79A7", floods: "#56B4E9", seaLakeIce: "#bfeaff", earthquakes: "#F0E442", drought: "#c9a36b", dustHaze: "#b59b7a", landslides: "#a0846a", snow: "#dfeeff", tempExtremes: "#ffb4c8", manmade: "#d9b2ff" };
defFeed("eonet", { name: "NASA EONET open natural events", short: "NASA EONET", group: "world", ctx: true, intervalMs: 300000, url: U.eonet, home: "https://eonet.gsfc.nasa.gov/", asOfLabel: "newest observation",
  async load() {
    const [a, b] = await Promise.all([timedFetch(U.eonet), timedFetch(U.eonetFires).catch(() => ({ body: { events: [] }, ms: 0 }))]);
    const ms = Math.max(a.ms, b.ms), evs = [...(a.body.events || []), ...(b.body.events || [])];
    const list = evs.filter((e, i, arr) => arr.findIndex(x => x.id === e.id) === i).map(e => {
      const g = (e.geometry || [])[(e.geometry || []).length - 1] || {}; let c = g.coordinates; if (g.type === "Polygon" && c) c = c[0][0];
      const cat = (e.categories || [])[0] || {};
      return reg({ key: "e:" + e.id, kind: "eonet", id: e.id, title: e.title, cat: cat.id || "other", catTitle: cat.title || "Other", lat: c && c[1], lon: c && c[0], time: g.date ? new Date(g.date) : null,
        mag: g.magnitudeValue, magUnit: g.magnitudeUnit, url: (e.sources && e.sources[0] && e.sources[0].url) || e.link, desc: e.description, eonet: e.link });
    });
    DATA.eonet = list;
    detect("eonet", list.filter(e => e.cat !== "wildfires" || (e.magUnit === "acres" && e.mag >= 10000)).map(e => ({ key: e.key, hazard: "eonet", level: null, summary: `${e.catTitle}: ${e.title} (NASA EONET, context)`, eventTime: e.time, url: e.url, lat: e.lat, lon: e.lon, raw: { category: e.cat } })));
    const newest = list.reduce((m, e) => e.time && (!m || e.time > m) ? e.time : m, null);
    return { ms, asOf: newest, count: list.length };
  } });
defFeed("who", { name: "WHO Disease Outbreak News", short: "WHO DON", group: "world", ctx: true, intervalMs: 900000, url: U.who, home: "https://www.who.int/emergencies/disease-outbreak-news", asOfLabel: "newest DON",
  async load() {
    const { body, ms } = await timedFetch(U.who);
    const list = (body.value || []).map(d => reg({ key: "w:" + (d.DonId || d.UrlName), kind: "who", title: d.Title, time: new Date(d.PublicationDateAndTime || d.PublicationDate), don: d.DonId,
      url: "https://www.who.int/emergencies/disease-outbreak-news/item/" + d.UrlName })).sort((a, b) => b.time - a.time);
    DATA.who = list;
    detect("who", list.map(w => ({ key: w.key, hazard: "outbreak", level: null, summary: "WHO DON: " + w.title + " (context, not scored)", eventTime: w.time, url: w.url, raw: { don: w.don } })));
    return { ms, asOf: list[0] && list[0].time, count: list.length };
  } });
defFeed("gdelt", { name: "GDELT conflict headlines (media)", short: "GDELT", group: "world", ctx: true, intervalMs: 600000, url: U.gdelt, home: "https://www.gdeltproject.org/", asOfLabel: "newest headline",
  async load() {
    const { body, ms } = await timedFetch(U.gdelt, { timeoutMs: 30000 });
    const list = (body.articles || []).map(a => {
      const m = String(a.seendate || "").match(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/);
      return reg({ key: "x:" + a.url, kind: "gdelt", title: a.title, url: a.url, publisher: a.domain, country: a.sourcecountry, time: m ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`) : null });
    });
    DATA.gdelt = list; return { ms, asOf: list[0] && list[0].time, count: list.length };
  } });

/* ============================ 6. LEVELS / HAZARDS / TILES ============================ */
const fresh = (...ids) => ids.every(i => isFresh(FEEDS[i]));
const sumOk = (...ids) => ids.reduce((a, i) => a + FEEDS[i].ok, 0);
const maxW = (arr) => arr.length ? Math.max(...arr) : 0;
const HS = {};                                   // per-hazard hysteresis state
const wWord = (l) => `${W[l].code} ${W[l].word}`;
/** Escalate at once; de-escalate only after 2 consecutive FRESH polls below the shown level (HOUSE RULE). */
function applyHys(h, raw, polls) {
  const s = HS[h.id] || (HS[h.id] = { shown: null, lower: 0, polls });
  if (s.shown == null) { s.shown = raw; s.polls = polls; s.lower = 0; return s.shown; }
  if (raw >= s.shown) {
    if (raw > s.shown) transition(h, s.shown, raw);
    s.shown = raw; s.lower = 0; s.polls = polls; return s.shown;
  }
  if (polls !== s.polls) { s.polls = polls; s.lower++; }
  if (s.lower >= CONFIG.deescalatePolls) { transition(h, s.shown, raw); s.shown = raw; s.lower = 0; }
  return s.shown;
}
function transition(h, from, to) {
  logRow({ scope: "world", kind: "transition", hazard: h.id, from, to, summary: `${h.name}: ${wWord(from)} → ${wWord(to)}${h.driver ? ". " + h.driver : ""}`, url: h.srcUrl, raw: h.rawInputs || null, feed: h.feeds[0], key: "t:" + h.id + ":" + to + ":" + Date.now(), toast: true });
}
const volcTxt = (v) => `${v.name} ${v.alert || ""} (${v.color || ""})`;
function computeHazards() {
  const now = Date.now(), H = [];
  // ---- Space weather ----
  { const h = { id: "space", name: "Space weather", scale: "NOAA Space Weather Scales R/S/G", house: "rank map 1,2,3,4-5 → W1,W2,W3,W4; forecasts never raise the level", feeds: ["scales", "kp"], srcUrl: "https://www.swpc.noaa.gov/noaa-scales-explanation", srcLabel: "NOAA SWPC", panel: "space" };
    if (fresh("scales")) {
      const c = DATA.scales.cur, vals = ["R", "S", "G"].map(k => c[k]).filter(v => v != null), mx = vals.length ? Math.max(...vals) : 0;
      h.raw = rankW(mx); h.detail = `R${c.R ?? "?"} S${c.S ?? "?"} G${c.G ?? "?"} observed now`;
      h.driver = mx > 0 ? `NOAA scale ${["R", "S", "G"].filter(k => c[k] === mx).map(k => k + mx).join("/")} observed now` : "all NOAA scales at 0";
      const fg = DATA.scales.fc.find(f => f.G >= 1); h.chip = fg ? `G${fg.G} forecast ${etDay(parseUTC(fg.date))} (not counted)` : "";
      h.rawInputs = { R: c.R, S: c.S, G: c.G, stamp: DATA.scales.asOf && DATA.scales.asOf.toISOString() };
    } else if (fresh("kp")) {
      const g = kpToG(DATA.kp.cur); h.raw = rankW(g); h.detail = `Kp ${DATA.kp.cur.toFixed(2)} (scales feed stale)`; h.derived = true; h.driver = `derived from Kp ${DATA.kp.cur.toFixed(2)}`; h.rawInputs = { kp: DATA.kp.cur };
    }
    h.polls = sumOk("scales", "kp"); H.push(h); }
  // ---- Earthquakes ----
  { const h = { id: "quakes", name: "Earthquakes", scale: "USGS PAGER + magnitude classes", house: "M≥7 with no PAGER → W2; M≥6 or tsunami flag → W1", feeds: ["quakes", "quakesSig"], srcUrl: "https://earthquake.usgs.gov/earthquakes/map/", srcLabel: "USGS", panel: "quakes" };
    if (fresh("quakes")) {
      const pool = [...DATA.quakes, ...(fresh("quakesSig") ? DATA.quakesSig : [])].filter((q, i, a) => a.findIndex(x => x.id === q.id) === i && q.time >= now - 864e5);
      const top = pool.slice().sort((a, b) => b.w - a.w || b.mag - a.mag)[0];
      h.raw = maxW(pool.map(q => q.w)); h.n = pool.length;
      h.detail = top ? `largest M${top.mag.toFixed(1)}${top.alert ? " · PAGER " + top.alert : ""}${top.tsunami ? " · tsunami flag set, check tsunami.gov" : ""}` : "no M4.5+ in 24 h";
      h.driver = h.raw > 0 && top ? `M${top.mag.toFixed(1)} ${top.place}${top.alert ? ", PAGER " + top.alert : ""}${top.tsunami ? ", tsunami flag set" : ""}` : "no event above background";
      h.rawInputs = top ? quakeRaw(top) : null;
    }
    h.polls = sumOk("quakes", "quakesSig"); H.push(h); }
  // ---- US volcanoes ----
  { const h = { id: "volcanoes", name: "Volcanoes (U.S.)", scale: "USGS Volcano Alert Levels", house: "WARNING + cap_severity Extreme → W4", feeds: ["volc"], srcUrl: "https://volcanoes.usgs.gov/hans-public/", srcLabel: "USGS HANS", panel: "volcano" };
    if (fresh("volc")) {
      const el = DATA.volc.filter(v => v.elevated).sort((a, b) => b.w - a.w || (a.sent || 0) - (b.sent || 0));
      h.raw = maxW(el.map(v => v.w)); const top = el[0];
      h.detail = el.length ? `${el.length} elevated · ${[...new Set(el.map(v => v.alert))].map(a => `${el.filter(v => v.alert === a).length} ${a}`).join(" · ")}` : "none above NORMAL";
      h.driver = top && h.raw > 0 ? `${volcTxt(top)}, ongoing${top.sent ? " since " + etDay(top.sent) : ""}` : "no U.S. volcano elevated";
      h.ongoing = top && top.sent; h.rawInputs = top ? { volcano: top.name, alert_level: top.alert, color_code: top.color, cap_severity: top.capSeverity } : null;
    }
    h.polls = sumOk("volc"); H.push(h); }
  // ---- Home weather ----
  { const h = { id: "home", name: "Home weather", scale: "NWS CAP severity at the point", house: "Unknown severity → W1", feeds: ["nwsPoint"], srcUrl: "https://forecast.weather.gov/MapClick.php?lat=42.18&lon=-72.34", srcLabel: "NWS", panel: "local" };
    if (fresh("nwsPoint")) {
      const L_ = DATA.nwsPoint; h.raw = maxW(L_.map(a => a.w)); h.n = L_.length;
      h.detail = `${L_.length} NWS alert${L_.length === 1 ? "" : "s"} · Palmer / Bondsville, MA`;
      h.driver = L_.length ? L_.slice().sort((a, b) => b.w - a.w)[0].event + " (" + (L_.slice().sort((a, b) => b.w - a.w)[0].severity || "severity unknown") + ")" : "no active alerts at the point";
      h.rawInputs = { alerts: L_.map(a => ({ event: a.event, severity: a.severity })) };
    }
    h.polls = sumOk("nwsPoint"); H.push(h); }
  // ---- NEO (PROPOSED, snapshot) ----
  { const h = { id: "neo", name: "Near-Earth objects", scale: "Torino + Palermo (Sentry); lunar distance (CAD)", house: "pass <1 LD within 7 d → W1 (never higher); Palermo >0 → at least W2", feeds: ["neo"], srcUrl: "https://ssd.jpl.nasa.gov/sentry/", srcLabel: "JPL Sentry / CAD", proposed: true, snapshot: true, panel: "space" };
    if (fresh("neo")) {
      const v = neoView(); h.raw = v.w; h.view = v;
      h.detail = `Torino ${v.torinoMax ?? "no rating"} · Palermo max ${v.psMax != null ? v.psMax.toFixed(2) : "n/a"}`;
      h.driver = v.w === 0 ? "no Torino rating above 0, no pass inside 1 LD within 7 d" : [v.wSentry > 0 ? `Sentry: Torino ${v.torinoMax}, Palermo ${v.psMax != null ? v.psMax.toFixed(2) : "n/a"}` : "", v.close7.length ? `${v.close7[0].des} passes at ${v.close7[0].dist_ld.toFixed(2)} LD` : ""].filter(Boolean).join("; ");
      h.rawInputs = { torino_max: v.torinoMax, palermo_max: v.psMax, passes_inside_1LD_7d: v.close7.map(o => o.des) };
    }
    h.polls = sumOk("neo"); H.push(h); }
  // ---- Tsunami / global: LINK ONLY ----
  H.push({ id: "tsunami", name: "Tsunami · global watch", scale: "none: no browser-readable feed", house: "", feeds: [], linkOnly: true, srcUrl: "https://www.tsunami.gov/", srcLabel: "tsunami.gov", panel: "world", detail: "LINK ONLY · no level" });
  // ---- freshness, hysteresis ----
  H.forEach(h => {
    if (h.linkOnly) return;
    h.fresh = h.raw != null;
    if (h.fresh) h.level = applyHys(h, h.raw, h.polls);
    else { h.level = null; if (HS[h.id]) HS[h.id].shown = null; }
  });
  return H;
}
function overallLevel(H, T) {
  const counted = H.filter(h => !h.linkOnly), live = counted.filter(h => h.fresh);
  const tilesFresh = T.filter(t => t.fresh).length, tilesAll = T.length;
  const stale = tilesAll - tilesFresh;
  const suffix = `${tilesFresh} of ${tilesAll} live feeds fresh${stale ? ` · excludes ${stale} stale feed${stale === 1 ? "" : "s"}` : ""}`;
  if (!live.length) return { level: null, why: "no fresh hazard feed · " + suffix, suffix };
  const mx = Math.max(...live.map(h => h.level)), drv = live.filter(h => h.level === mx && mx > 0);
  const out = { level: mx, driver: drv[0] || null, why: (drv.length ? "driver: " + drv.map(h => `${h.name}: ${h.driver}`).join(" · ") : "driver: all fresh hazards QUIET") + " · " + suffix, suffix };
  if (OV.shown != null && OV.shown !== mx && OV.confirm !== mx) { OV.confirm = mx; logRow({ scope: "world", kind: "transition", hazard: "overall", from: OV.shown, to: mx, summary: `Overall world level: ${wWord(OV.shown)} → ${wWord(mx)}. ${out.why}`, feed: "", key: "t:overall:" + mx + ":" + Date.now() }); }
  if (OV.shown !== mx) OV.confirm = null;
  OV.shown = mx; return out;
}
const OV = { shown: null, confirm: null };

/* ---- the 8 live feed tiles ---- */
function computeTiles(H) {
  const hz = (id) => H.find(h => h.id === id), now = Date.now(), T = [];
  const q24 = (arr) => (arr || []).filter(q => q.time >= now - 864e5);
  { const k = DATA.kp, g = k ? kpToG(k.cur) : 0;
    T.push({ id: "kp", label: "Kp index now", feeds: ["kp"], level: k ? rankW(g) : null, value: k ? k.cur.toFixed(2) : "…", detail: k ? `estimated, 1-min · ${g < 1 ? "below G1" : "G" + g + " level"}` : "", srcUrl: U.kp1m, srcLabel: "services.swpc.noaa.gov/json/planetary_k_index_1m.json", stamp: k && k.asOf, raw: k && { estimated_kp: k.cur, time_tag: k.asOf } }); }
  { const s = DATA.scales, c = s && s.cur, mx = c ? Math.max(...["R", "S", "G"].map(x => c[x] ?? 0)) : 0, fg = s && s.fc.find(f => f.G >= 1);
    T.push({ id: "scales", label: "NOAA scales R / S / G", feeds: ["scales"], level: s ? rankW(mx) : null, value: c ? `R${c.R ?? "?"} S${c.S ?? "?"} G${c.G ?? "?"}` : "…", detail: s ? (fg ? `G${fg.G} forecast ${etDay(parseUTC(fg.date))} (not counted)` : "no G1+ forecast in NOAA's 3-day outlook") : "", srcUrl: U.scales, srcLabel: "services.swpc.noaa.gov/products/noaa-scales.json", stamp: s && s.asOf, raw: s && s.raw }); }
  { const qs = q24(DATA.quakes), top = qs.slice().sort((a, b) => b.mag - a.mag)[0];
    T.push({ id: "quakes", label: "Quakes M4.5+ · 24 h", feeds: ["quakes"], level: DATA.quakes ? maxW(qs.map(q => q.w)) : null, value: DATA.quakes ? String(qs.length) : "…", detail: top ? `largest M${top.mag.toFixed(1)} · ${qs.filter(q => q.alert).length} PAGER-rated${top.tsunami ? " · tsunami flag" : ""}` : (DATA.quakes ? "none in 24 h" : ""), srcUrl: U.quakeDay, srcLabel: "earthquake.usgs.gov/…/4.5_day.geojson", stamp: FEEDS.quakes.asOf, raw: top && quakeRaw(top) }); }
  { const all = DATA.quakesSig || [], l24 = q24(all), latest = all.slice().sort((a, b) => b.time - a.time)[0];
    T.push({ id: "sig", label: "Significant quakes · 30 d", feeds: ["quakesSig"], level: DATA.quakesSig ? maxW(l24.map(q => q.w)) : null, value: DATA.quakesSig ? String(all.length) : "…", detail: latest ? `latest M${latest.mag.toFixed(1)} · PAGER ${latest.alert || "none"}${latest.tsunami ? " · tsunami flag" : ""}` : "", note: "level looks at the last 24 h only", srcUrl: U.quakeSig, srcLabel: "earthquake.usgs.gov/…/significant_month.geojson", stamp: FEEDS.quakesSig.asOf, raw: latest && quakeRaw(latest) }); }
  { const el = (DATA.volc || []).filter(v => v.elevated);
    T.push({ id: "volc", label: "U.S. volcanoes elevated", feeds: ["volc"], level: DATA.volc ? maxW(el.map(v => v.w)) : null, value: DATA.volc ? String(el.length) : "…", detail: el.length ? [...new Set(el.map(v => v.alert))].map(a => `${a} ${el.filter(v => v.alert === a).length}`).join(" · ") : (DATA.volc ? "none above NORMAL" : ""), srcUrl: U.volc, srcLabel: "volcanoes.usgs.gov/hans-public/api/volcano/getCapElevated", stamp: FEEDS.volc.asOf, raw: el.map(v => ({ n: v.name, alert: v.alert, color: v.color })) }); }
  { const L_ = DATA.nwsPoint;
    T.push({ id: "nws", label: "Home alerts · Palmer MA", feeds: ["nwsPoint"], level: L_ ? maxW(L_.map(a => a.w)) : null, value: L_ ? String(L_.length) : "…", detail: L_ ? (L_.length ? L_.map(a => a.event).slice(0, 2).join(", ") : "NWS point query · none active") : "", srcUrl: U.nwsPoint, srcLabel: "api.weather.gov/alerts/active?point=42.18,-72.34", stamp: FEEDS.nwsPoint.asOf, raw: L_ && L_.map(a => ({ event: a.event, severity: a.severity })) }); }
  { const v = neoView();
    T.push({ id: "neo", label: "NEO next pass", feeds: ["neo"], proposed: true, snapshot: true, level: v ? v.wCad : null, value: v ? (v.next ? v.next.dist_ld.toFixed(1) + " LD" : "none in 30 d") : "…", detail: v && v.next ? `${v.next.des} · ${etDay(v.next.t)} · miss distance${v.next.pha ? " · PHA" : ""}` : (v ? "no CAD pass in window" : ""), srcUrl: "https://ssd-api.jpl.nasa.gov/cad.api", srcLabel: "ssd-api.jpl.nasa.gov/cad.api (via snapshot)", stamp: FEEDS.neo.asOf, raw: v && v.next }); }
  { const v = neoView();
    T.push({ id: "sentry", label: "Sentry top risk", feeds: ["neo"], proposed: true, snapshot: true, level: v ? v.wSentry : null, value: v ? (v.torinoMax == null ? "no Torino rating" : "Torino " + v.torinoMax) : "…", detail: v && v.top ? `highest Palermo ${v.psMax != null ? v.psMax.toFixed(2) : "n/a"} · ${v.top.fullname || v.top.des}` : "", srcUrl: "https://ssd-api.jpl.nasa.gov/sentry.api", srcLabel: "ssd-api.jpl.nasa.gov/sentry.api (via snapshot)", stamp: FEEDS.neo.asOf, raw: v && { torino_max: v.torinoMax, palermo_max: v.psMax, top: v.top } }); }
  T.forEach(t => { t.fresh = fresh(...t.feeds); t.ref = FEEDS[t.feeds[0]]; });
  return T;
}

/* ============================ 7. SANDBOX (Watcher) ============================ */
/* Wired to the real schema: negsandbox-src/logs/watcher_demo/status.schema.json (NEG-Lab Watcher v1.x).
   HARD RULE: if the fetch fails, or heartbeat_epoch is older than ~5 s, the panel shows WATCHER OFFLINE
   and the last status is ignored (not even shown). A green badge can never outlive a dead Watcher. */
const SB = { prev: undefined, prevState: null, lastEvent: null };
defFeed("watcher", { name: "Watcher status.json (sandbox)", short: "Watcher", group: "lab", intervalMs: CONFIG.watcherPollMs, maxBackoffMs: 10000, url: CONFIG.watcherUrl, home: CONFIG.watcherUrl, asOfLabel: "heartbeat",
  async load() {
    const t0 = Date.now();
    const { body, ms } = await timedFetch(CONFIG.watcherUrl, { timeoutMs: 3000, init: { mode: "cors", cache: "no-store" } });
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("status.json is not a JSON object");
    DATA.watcher = parseWatcher(body); DATA.watcherRaw = body; DATA.watcherFetchedAt = new Date();
    return { ms, asOf: DATA.watcher.heartbeat, count: null };
  },
  onFail() { DATA.watcher = null; DATA.watcherRaw = null; }       // ignore the last status the moment the Watcher is unreachable
});
const num = (v) => (typeof v === "number" && isFinite(v)) ? v : (typeof v === "string" && v.trim() !== "" && isFinite(Number(v)) ? Number(v) : undefined);
function parseWatcher(b) {
  const o = { raw: b };
  o.version = b.version; o.pid = b.pid; o.mode = b.mode; o.uptime = num(b.uptime_s);
  o.state = typeof b.watcher_state === "string" ? b.watcher_state : undefined;       // "running" | "off"
  const he = num(b.heartbeat_epoch);
  o.heartbeatEpoch = he; o.heartbeat = he !== undefined ? new Date(he * 1000) : (b.heartbeat ? new Date(b.heartbeat) : null);
  o.updated = b.updated ? new Date(b.updated) : null;
  const sl = b.sandbox_level && typeof b.sandbox_level === "object" ? b.sandbox_level : {};
  o.code = typeof sl.code === "string" ? sl.code.toUpperCase() : undefined;
  o.label = sl.label; o.reason = sl.reason; o.tag = sl.tag; o.catchS = num(sl.catch_s);
  const m = /^S([0-3])$/.exec(o.code || ""); o.level = m ? Number(m[1]) : undefined;
  o.signals = b.signals && typeof b.signals === "object" ? Object.entries(b.signals).map(([k, v]) => ({ key: k, title: v && v.title, state: v && v.state, message: v && v.message, since: v && v.since })) : [];
  o.anySignalNotOk = o.signals.some(x => x.state && x.state !== "ok");
  o.health = b.health;
  const tt = b.triggered_test && typeof b.triggered_test === "object" ? b.triggered_test : null;
  o.trigger = tt ? { label: tt.label || "TRIGGERED TEST", reason: tt.reason, lineTs: tt.line_ts, detected: tt.detected, catchS: num(tt.catch_s), cleared: tt.cleared ?? null } : null;
  const t = b.tests && typeof b.tests === "object" ? b.tests : null;
  o.tests = t ? { report: t.report, total: num(t.total), clean: num(t.clean_pass), expWarn: num(t.with_expected_warning), fail: num(t.fail), green: typeof t.green === "boolean" ? t.green : undefined,
    newWarn: t.new_warnings && typeof t.new_warnings === "object" ? Object.keys(t.new_warnings).length : undefined, newErr: t.new_errors && typeof t.new_errors === "object" ? Object.keys(t.new_errors).length : undefined, failed: Array.isArray(t.failed_tests) ? t.failed_tests : [] } : null;
  const i = b.integrity && typeof b.integrity === "object" ? b.integrity : null;
  o.integrity = i ? { ok: i.ok, files: num(i.files), changed: Array.isArray(i.changed) ? i.changed : [], checkedAt: i.checked_at } : null;
  o.openWrongs = Array.isArray(b.open_wrongs) ? b.open_wrongs : undefined;
  o.counts = b.counts && typeof b.counts === "object" ? b.counts : undefined;
  o.latency = b.latency_s && typeof b.latency_s === "object" ? { n: num(b.latency_s.n), median: num(b.latency_s.median), max: num(b.latency_s.max) } : null;
  const ev = (e) => e && typeof e === "object" ? { ts: e.ts ? new Date(e.ts) : null, signal: e.signal, severity: e.severity, message: String(e.message ?? ""), lineTs: e.line_ts, latencyS: num(e.latency_s), raw: e } : null;
  o.lastEvent = ev(b.last_event); o.recent = Array.isArray(b.recent) ? b.recent.map(ev).filter(Boolean) : [];
  o.baseline = b.baseline; o.pending = b.pending_shots; o.watchedFiles = num(b.watched_files); o.killFile = b.kill_file;
  return o;
}
const isTestEvent = (p, e) => !!(e && p.trigger && (e.lineTs && e.lineTs === p.trigger.lineTs || (p.trigger.reason && e.message.includes(p.trigger.reason)) || /TestReason/i.test(e.message)));
/** What the sandbox box shows right now. Grey for anything that is not a verified live reading. Never green by silence. */
function sandboxState() {
  const f = FEEDS.watcher, p = DATA.watcher;
  if (f.status === "pending") return { kind: "pending", word: "CHECKING", why: "reading the Watcher…" };
  if (f.status !== "ok" || !p || f.fails > 0) return { kind: "offline", word: "WATCHER OFFLINE", why: `cannot read ${CONFIG.watcherUrl}${f.err ? " (" + f.err + ")" : ""}. Last status ignored.` };
  const fetchAge = (Date.now() - toDate(f.lastOk).getTime()) / 1000;
  if (fetchAge > CONFIG.watcherMaxHeartbeatAgeS + 1) return { kind: "offline", word: "WATCHER OFFLINE", why: `no reading for ${ageShort(f.lastOk)}. Last status ignored.` };
  if (p.heartbeatEpoch === undefined && !p.heartbeat) return { kind: "unknown", word: "STATUS UNKNOWN", why: "status.json has no heartbeat_epoch, so liveness cannot be verified" };
  const hbAge = (Date.now() - p.heartbeat.getTime()) / 1000;
  if (hbAge > CONFIG.watcherMaxHeartbeatAgeS) return { kind: "offline", word: "WATCHER OFFLINE", why: `heartbeat ${hbAge.toFixed(0)} s old (limit ${CONFIG.watcherMaxHeartbeatAgeS} s). Last status ignored.` };
  if (hbAge < -CONFIG.watcherMaxHeartbeatAgeS) return { kind: "unknown", word: "CLOCK MISMATCH", why: `heartbeat is ${Math.abs(hbAge).toFixed(0)} s in the future: this device and the Watcher disagree on the time, so liveness cannot be verified` };
  if (p.state === "off" || p.code === "OFF") return { kind: "off", word: "WATCHER OFF", why: p.reason || "the Watcher was stopped (final status written)" };
  if (p.code === "UNKNOWN") return { kind: "unknown", word: "STATUS UNKNOWN", why: p.reason || "the Watcher cannot verify a green level (a required signal is not live)" };
  if (p.level === undefined) return { kind: "unknown", word: "STATUS UNKNOWN", why: p.code ? ("sandbox_level.code is " + p.code + ", not S0–S3 or UNKNOWN") : "sandbox_level.code is missing or not S0–S3 or UNKNOWN" };
  let level = p.level, note = "";
  if (level === 0 && p.anySignalNotOk) { level = 1; note = " (raised to WARN: a signal is not ok although the Watcher reported PASS)"; }
  return { kind: "level", level, word: S[level].word, why: (p.reason || "") + note, hbAge };
}
function trackSandbox() {
  const s = sandboxState(), key = s.kind === "level" ? "S" + s.level : s.kind;
  if (s.kind === "pending") return s;
  const nm = (st) => st.kind === "level" ? `${S[st.level].code} ${S[st.level].word}` : st.word;
  if (SB.prev === undefined) { SB.prev = key; SB.prevState = s; }
  else if (SB.prev !== key) {
    logRow({ scope: "sandbox", kind: "transition", hazard: "sandbox", from: SB.prevState.kind === "level" ? SB.prevState.level : SB.prevState.word, to: s.kind === "level" ? s.level : s.word, summary: `Sandbox: ${nm(SB.prevState)} → ${nm(s)}. ${s.why}`, url: CONFIG.watcherUrl, feed: "watcher", raw: s.kind === "offline" ? null : (DATA.watcherRaw ? { sandbox_level: DATA.watcherRaw.sandbox_level, triggered_test: DATA.watcherRaw.triggered_test } : null), test: !!(s.kind === "level" && DATA.watcher && (DATA.watcher.tag === "TRIGGERED TEST" || (DATA.watcher.trigger && DATA.watcher.trigger.cleared == null))), key: "sb:" + key + ":" + Date.now() });
    SB.prev = key; SB.prevState = s;
  }
  const p = DATA.watcher;
  if (s.kind !== "offline" && p && p.lastEvent && p.lastEvent.message) {
    const e = p.lastEvent, k = `${e.ts ? e.ts.getTime() : ""}|${e.signal}|${e.message}`;
    if (SB.lastEvent === null) SB.lastEvent = k;
    else if (SB.lastEvent !== k) {
      SB.lastEvent = k;
      logRow({ scope: "sandbox", kind: "event", hazard: "sandbox", from: null, to: null, summary: `${e.signal || "event"} [${e.severity || "?"}]: ${e.message}`, url: CONFIG.watcherUrl, raw: e.raw, test: isTestEvent(p, e), eventTime: e.lineTs ? new Date(e.lineTs) : e.ts, feed: "watcher" });
    }
  }
  return s;
}

/* ============================ 8. BADGES + RENDER OF BOARD / TILES / SANDBOX ============================ */
function polyPts(n, r, rot) { const a = []; for (let i = 0; i < n; i++) { const t = (rot + i * 360 / n) * Math.PI / 180; a.push((16 + r * Math.cos(t)).toFixed(2) + "," + (16 + r * Math.sin(t)).toFixed(2)); } return a.join(" "); }
function svgWrap(px, label, inner) { return `<svg class="bdg" viewBox="0 0 32 32" width="${px}" height="${px}" role="img" aria-label="${esc(label)}">${inner}</svg>`; }
const INK = "#0b1020";
/** World badge: shape + number + (word elsewhere). circle, triangle, diamond, pentagon, octagon (double outline). */
function wBadge(l, px = 34) {
  if (l == null) return staleBadge(px);
  const w = W[l], c = w.hex, t = (y = 20.5) => `<text x="16" y="${y}" text-anchor="middle" font-size="14" font-weight="700" font-family="DejaVu Sans,Arial,sans-serif" fill="${INK}">${l}</text>`;
  const sh = { 0: `<circle cx="16" cy="16" r="13.5" fill="${c}"/>${t()}`,
    1: `<polygon points="16,3 30,28 2,28" fill="${c}"/>${t(24.5)}`,
    2: `<polygon points="16,1.5 30.5,16 16,30.5 1.5,16" fill="${c}"/>${t()}`,
    3: `<polygon points="16,2 29.5,11.8 24.4,27.6 7.6,27.6 2.5,11.8" fill="${c}"/>${t(21.5)}`,
    4: `<polygon points="${polyPts(8, 15, -67.5)}" fill="none" stroke="#fff" stroke-width="1.6"/><polygon points="${polyPts(8, 12, -67.5)}" fill="#fff"/>${t()}` }[l];
  return svgWrap(px, `${w.code} ${w.word}`, sh);
}
const sGlyph = { 0: `<polyline points="8,17 14,23 24,10" fill="none" stroke="${INK}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`,
  1: `<line x1="16" y1="7" x2="16" y2="19" stroke="${INK}" stroke-width="3.6" stroke-linecap="round"/><circle cx="16" cy="24.5" r="2.2" fill="${INK}"/>`,
  2: `<g stroke="${INK}" stroke-width="3" stroke-linecap="round"><line x1="9" y1="12" x2="23" y2="12"/><line x1="9" y1="20" x2="23" y2="20"/><line x1="20" y1="6.5" x2="12" y2="25.5"/></g>`,
  3: `<g stroke="#fff" stroke-width="3.4" stroke-linecap="round"><line x1="9.5" y1="9.5" x2="22.5" y2="22.5"/><line x1="22.5" y1="9.5" x2="9.5" y2="22.5"/></g>` };
/** Sandbox badge: rounded square + glyph. FAIL always carries a white outline. */
function sBadge(l, px = 34) {
  const s = S[l], extra = l === 3 ? ' stroke="#fff" stroke-width="2"' : "";
  return svgWrap(px, `${s.code} ${s.word}`, `<rect x="3" y="3" width="26" height="26" rx="6" fill="${s.hex}"${extra}/>${sGlyph[l]}`);
}
/** Stale / watcher-off: hollow dashed ring with a dash. */
function staleBadge(px = 34) { return svgWrap(px, "stale or off: no live value", `<circle cx="16" cy="16" r="12.5" fill="none" stroke="#5E6A80" stroke-width="2.6" stroke-dasharray="4 3"/><line x1="10.5" y1="16" x2="21.5" y2="16" stroke="#9AA5B8" stroke-width="2.6" stroke-linecap="round"/>`); }
function linkBadge(px = 34) { return svgWrap(px, "link only, no level", `<rect x="3.5" y="3.5" width="25" height="25" rx="5" fill="none" stroke="#9AA5B8" stroke-width="2"/><path d="M11 21 L21 11 M13 10.5 H21.5 V19" fill="none" stroke="#9AA5B8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`); }

const tag = (t, cls = "") => `<span class="tag ${cls}">${esc(t)}</span>`;
const ageSpan = (d, pre = "") => valid(d) ? `<b class="age" data-ts="${toDate(d).getTime()}">${esc(ageShort(d))}</b>` : "<b>–</b>";
const lastGoodAgo = (f) => f.lastOk ? ago(f.lastOk) : "never";

function renderHeader(H, T, O, sb) {
  const wb = $("#worldBox");
  if (O.level == null) { wb.className = "hbox stale"; $("#worldBadge").innerHTML = staleBadge(40); $("#worldVal").textContent = "NO LIVE DATA"; }
  else { wb.className = "hbox bw" + O.level; $("#worldBadge").innerHTML = wBadge(O.level, 40); $("#worldVal").textContent = wWord(O.level); }
  $("#worldWhy").textContent = O.why;
  const sbx = $("#sandboxBox");
  if (sb.kind === "level") { sbx.className = "hbox sbox bs" + sb.level; $("#sandboxBadge").innerHTML = sBadge(sb.level, 40); $("#sandboxVal").textContent = `${S[sb.level].code} ${S[sb.level].word}`; }
  else { sbx.className = "hbox sbox stale"; $("#sandboxBadge").innerHTML = staleBadge(40); $("#sandboxVal").textContent = sb.word; }
}
function cardHtml(h) {
  if (h.linkOnly) return `<article class="hz link" tabindex="0" data-hazard="${h.id}"><div class="head">${linkBadge(38)}<div><div class="nm">${esc(h.name)}</div><div class="lv">LINK ONLY</div></div></div>
    <div class="drv">No level. tsunami.gov blocks cross-site reads; disease, conflict, food and wildlife have no free browser-readable scale. No news is never shown as "no hazard".</div>
    <div class="scale">${ext("https://www.tsunami.gov/", "tsunami.gov ↗")} · ${ext("https://www.nhc.noaa.gov/", "NHC ↗")} · ${ext("https://www.gdacs.org/", "GDACS ↗")}</div><div class="meta">no feed · no age</div></article>`;
  const f = FEEDS[h.feeds[0]], st = h.level == null;
  const lvl = st ? `STALE` : wWord(h.level);
  const dat = st ? `no live value` : h.detail;
  return `<article class="hz ${st ? "stale" : "bw" + h.level}" tabindex="0" data-hazard="${h.id}" aria-label="${esc(h.name)}: ${st ? "stale, no live value" : "level " + h.level + ", " + W[h.level].word}">
    <div class="head">${st ? staleBadge(38) : wBadge(h.level, 38)}<div><div class="nm">${esc(h.name)}${h.proposed ? tag("PROPOSED", "prop") : ""}${h.snapshot ? tag("SNAPSHOT", "snap") : ""}${h.derived ? tag("derived from Kp") : ""}</div><div class="lv">${esc(lvl)}</div></div></div>
    <div class="drv">${st ? `STALE · last good ${esc(lastGoodAgo(f))}. Excluded from the overall level.` : esc(h.driver || "")}</div>
    <div class="drv muted">${esc(dat || "")}${h.chip ? " · " + esc(h.chip) : ""}</div>
    <div class="scale">${esc(h.scale)}${h.house ? ` · <span class="tag house">N.E.G. HOUSE RULE</span> ${esc(h.house)}` : ""}</div>
    <div class="meta">${ext(h.srcUrl, h.srcLabel + " ↗")} · ${h.snapshot ? "snapshot " : "fetched "}${ageSpan(h.snapshot ? FEEDS[h.feeds[0]].asOf : f.lastOk)}</div></article>`;
}
function renderBoard(H, O) {
  const over = `<article class="hz overall ${O.level == null ? "stale" : "bw" + O.level}" data-hazard="overall">${O.level == null ? staleBadge(52) : wBadge(O.level, 52)}<div><div class="nm">OVERALL WORLD</div><div class="lv big">${O.level == null ? "NO LIVE DATA" : esc(wWord(O.level))}</div><div class="drv">${esc(O.why)}</div><div class="scale">highest FRESH hazard · stale feeds and LINK ONLY hazards never count · <button type="button" class="linklike" data-act="rules">how levels work</button></div></div></article>`;
  $("#cards").innerHTML = over + H.map(cardHtml).join("");
}
function tileHtml(t) {
  const f = FEEDS[t.feeds[0]], st = !t.fresh, snap = !!t.snapshot;
  const ref = snap ? f.asOf : f.lastOk;
  const lvlChip = st ? `<span class="chip cst">${staleBadge(18)}STALE</span>` : (t.level == null ? "" : `<span class="chip bw${t.level}" style="--c:${W[t.level].hex}">${wBadge(t.level, 18)}${W[t.level].code} ${W[t.level].word}</span>`);
  const nothing = f.status === "none";
  const val = nothing ? "no snapshot yet" : st ? "— no live value" : esc(t.value);
  const det = nothing ? "data/neo.json is not published yet. Run the neo-snapshot workflow once." : st ? `STALE · last good ${esc(lastGoodAgo(f))}${snap ? " (snapshot older than its schedule allows)" : ""}` : esc(t.detail || "");
  const last = st && !nothing && t.value && t.value !== "…" ? `<span class="notlive">last good value is NOT live</span> <span class="muted" style="font-size:.66rem">${esc(t.value)}</span>` : "";
  return `<article class="tile${st ? " stale" : ""}" tabindex="0" data-feed="${t.id}" aria-label="${esc(t.label)}: ${st ? "stale" : "level " + (t.level ?? "none")}">
    <div class="top"><span class="tl">${esc(t.label)}${t.proposed ? tag("PROPOSED", "prop") : ""}${snap ? tag("SNAPSHOT", "snap") : ""}</span>${lvlChip}</div>
    <div class="val">${val}</div><div class="det">${det}</div>${last ? `<div>${last}</div>` : ""}${t.note && !st ? `<div class="det">${esc(t.note)}</div>` : ""}
    <div class="foot"><span>${snap ? "snapshot age" : "age"} ${ageSpan(ref)}</span><a href="#/feed/${t.id}">#/feed/${t.id}</a><span>${ext(t.srcUrl, "src ↗")}</span></div></article>`;
}
function renderTiles(T) { $("#tiles").innerHTML = T.map(tileHtml).join(""); }

const HEALTH_GROUPS = [
  { name: "USGS quakes", feeds: ["quakes", "quakesSig"] }, { name: "NOAA SWPC", feeds: ["scales", "kp", "xray", "swpcAlerts"] }, { name: "USGS HANS", feeds: ["volc"] },
  { name: "NWS", feeds: ["nwsPoint", "nwsMA", "nwsSevere", "forecast"] }, { name: "JPL Sentry", feeds: ["neo"], proposed: true }, { name: "JPL CAD", feeds: ["neo"], proposed: true },
  { name: "NASA EONET", feeds: ["eonet"] }, { name: "GDACS", feeds: ["gdacs"] }, { name: "WHO DON", feeds: ["who"] }, { name: "GDELT", feeds: ["gdelt"] }, { name: "Open-Meteo", feeds: ["current"] },
  { name: "Tsunami / global links", link: true, feeds: [] }, { name: "Watcher", feeds: ["watcher"], lab: true }
];
function renderHealth() {
  $("#healthStrip").innerHTML = HEALTH_GROUPS.map((g, i) => {
    if (g.link) return `<button type="button" class="hc link" data-group="${i}"><span class="n">${esc(g.name)}</span><span class="st">LINK · no poll</span></button>`;
    const fs = g.feeds.map(id => FEEDS[id]);
    let cls, word;
    if (g.lab) { const s = sandboxState(); cls = s.kind === "level" || s.kind === "off" && false ? "ok" : (s.kind === "level" ? "ok" : "stale"); word = s.kind === "level" ? "OK" : s.kind === "pending" ? "…" : "OFFLINE"; if (s.kind === "pending") cls = "pend"; }
    else {
      const sts = fs.map(feedState);
      if (sts.every(x => x === "pend")) { cls = "pend"; word = "…"; }
      else if (sts.includes("none")) { cls = "stale"; word = "NO SNAPSHOT"; }
      else if (sts.some(x => x === "stale")) { cls = "stale"; word = `STALE (${sts.filter(x => x === "stale").length} of ${fs.length})`; }
      else if (sts.every(x => x === "snap")) { cls = "snap"; word = "SNAPSHOT"; }
      else { cls = "ok"; word = "OK"; }
    }
    const oldest = fs.map(f => g.lab ? DATA.watcherFetchedAt : (f.snapshot ? f.asOf : f.lastOk)).filter(valid).sort((a, b) => a - b)[0];
    const poll = fs.length ? dur(Math.min(...fs.map(f => f.intervalMs)) / 1000) : "";
    return `<button type="button" class="hc ${cls}" data-group="${i}" title="Open details"><span class="n">${esc(g.name)}${g.proposed ? tag("PROPOSED", "prop") : ""} <span class="muted">${fs.length > 1 ? fs.length + " feeds" : ""}</span></span><span class="st">${word} · ${oldest ? "age " + ageShort(oldest) : "no data"} · poll ${poll}</span></button>`;
  }).join("");
}
function renderLegend() {
  $("#legend").innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:.5rem 1rem;align-items:center">${W.map((w, i) => `<span style="display:flex;gap:.3rem;align-items:center">${wBadge(i, 24)}<span class="cw${i}" style="font-size:.74rem"><b>${w.code}</b> ${w.word}</span></span>`).join("")}</div>
   <p class="fine">World = circle, triangle, diamond, pentagon, octagon. Sandbox = rounded squares: ${S.map((s, i) => `<span class="cs${i}">${s.code} ${s.word}</span>`).join(" · ")}. Stale or off = dashed ring. Link only = boxed arrow. A badge is always shape + number + word + colour.</p>
   <div style="display:flex;flex-wrap:wrap;gap:.6rem;align-items:center">${S.map((s, i) => `<span style="display:flex;gap:.3rem;align-items:center">${sBadge(i, 24)}</span>`).join("")}<span style="display:flex;gap:.3rem;align-items:center">${staleBadge(24)}<span class="cst" style="font-size:.74rem">STALE / WATCHER OFF</span></span><span style="display:flex;gap:.3rem;align-items:center">${linkBadge(24)}<span class="cst" style="font-size:.74rem">LINK ONLY</span></span></div>`;
}
function renderSandbox(sb) {
  const p = DATA.watcher, f = FEEDS.watcher;
  const stateDefs = `<div class="states">${S.map((s, i) => `<div>${sBadge(i, 22)}<span><b class="cs${i}">${s.code} ${s.word}</b></span></div>`).join("")}<div style="grid-column:1/-1">${staleBadge(22)}<span><b class="cst">WATCHER OFF / OFFLINE</b> · grey, never green: silence is not a pass</span></div></div>`;
  const conn = `<p class="fine">Reads ${esc(CONFIG.watcherUrl)} every ${CONFIG.watcherPollMs / 1000} s. If the fetch fails, or <code>heartbeat_epoch</code> is older than ${CONFIG.watcherMaxHeartbeatAgeS} s, this panel shows WATCHER OFFLINE and ignores the last status. See the README for the browser notes (Chrome permission prompt, Safari).</p>`;
  if (sb.kind !== "level") {
    const cls = sb.kind === "pending" ? "" : " off";
    $("#sbBody").innerHTML = `<div class="sbbadge${cls}" style="--c:var(--stale)">${staleBadge(54)}<div><div class="big">${esc(sb.word)}</div><div class="fine" style="margin:0">${esc(sb.why)}</div></div></div>
      <p class="fine">Nothing from an earlier reading is shown while the Watcher is not verified live. Sandbox events appear in the event log only while it is running.</p>${stateDefs}${conn}`; return;
  }
  const lv = sb.level, trig = p.trigger && p.trigger.cleared == null && (p.tag === "TRIGGERED TEST" || p.trigger), ev = p.lastEvent;
  let h = `<div class="sbbadge bs${lv}" style="--c:${S[lv].hex}">${sBadge(lv, 54)}<div><div class="big">${S[lv].code}&nbsp; ${S[lv].word}</div><div class="fine" style="margin:0">${esc(sb.why)}</div>
    ${p.tag === "TRIGGERED TEST" || trig ? `<div>${tag("TRIGGERED TEST", "test")} <span class="mono" style="font-size:.74rem">${(p.trigger && p.trigger.catchS != null ? p.trigger.catchS : p.catchS) != null ? "caught in " + (p.trigger && p.trigger.catchS != null ? p.trigger.catchS : p.catchS).toFixed(3) + " s" : "catch time not reported"}</span> <span class="muted" style="font-size:.7rem">not a real fault</span></div>` : ""}</div></div>`;
  h += kv([["Watcher", `${p.version ? "v" + esc(p.version) : "version n/a"} · ${esc(p.mode || "mode n/a")}${p.pid ? " · pid " + p.pid : ""}`, true], ["Heartbeat", `${ageSpan(p.heartbeat)} ago · status.json read ${ageSpan(DATA.watcherFetchedAt)} ago`, true], ["Uptime", p.uptime != null ? dur(p.uptime) : ""], ["Watching", p.watchedFiles != null ? p.watchedFiles + " log files (read-only)" : ""]]);
  const t = p.tests;
  h += `<h3 class="lbl" style="margin:.6rem 0 .2rem">LAST FULL RUN</h3>` + (t ? kv([["Result", `<b class="${t.green === true ? "cs0" : t.green === false ? "cs3" : "cst"}">${t.green === true ? "GREEN" : t.green === false ? "NOT GREEN" : "unknown"}</b> · ${t.total ?? "?"} tests`, true],
    ["Breakdown", `${t.clean ?? "?"} pass + ${t.expWarn ?? 0} expected-warning · ${t.fail ?? "?"} fail${t.newWarn ? " · " + t.newWarn + " new warning key(s)" : ""}${t.newErr ? " · " + t.newErr + " new error key(s)" : ""}`], ["Report", t.report]]) : `<p class="fine">No automation report evaluated yet.</p>`);
  const i = p.integrity;
  h += kv([["Integrity", i ? (i.ok === true ? `OK (${i.files ?? "?"} files)` : i.ok === false ? `CHANGED: ${(i.changed || []).slice(0, 4).map(c => typeof c === "string" ? c : JSON.stringify(c)).join(", ")}${i.changed && i.changed.length > 4 ? " …" : ""}` : "not checked yet") : "n/a"],
    ["Active wrongs", p.openWrongs === undefined ? "n/a" : p.openWrongs.length === 0 ? "none" : p.openWrongs.map(w => (w && typeof w === "object" && (w.tortoise || w.reason)) ? `${w.tortoise || "?"}: ${w.reason || "?"}${w.for_s != null ? " (" + w.for_s + " s)" : ""}` : (typeof w === "object" ? JSON.stringify(w) : String(w))).join("; ")]]);
  if (p.counts) h += `<div class="sbgrid">${Object.entries(p.counts).slice(0, 6).map(([k, v]) => `<div><b>${esc(v && typeof v === "object" ? JSON.stringify(v) : v)}</b><span>${esc(k.toUpperCase())}</span></div>`).join("") || ""}</div><p class="fine">Event counts exactly as the Watcher reports them in <code>counts</code> (by severity).</p>`;
  h += `<h3 class="lbl" style="margin:.6rem 0 .2rem">LATEST SANDBOX EVENT</h3>` + (ev && ev.message ? `<div class="row bs${lv}" style="--c:var(--line2);display:block"><div>${isTestEvent(p, ev) ? tag("TRIGGERED TEST", "test") : ""} <b>${esc(ev.signal || "event")}</b> <span class="muted">[${esc(ev.severity || "?")}]</span></div><div>${esc(ev.message)}</div><div class="s mono muted">${ev.ts ? esc(et(ev.ts)) : ""}${ev.latencyS != null ? " · caught in " + ev.latencyS.toFixed(3) + " s" : ""} · evidence: events.jsonl / game log on the Mac</div></div>` : `<p class="fine">No sandbox event reported yet.</p>`);
  if (p.signals.length) h += `<details><summary>8 signals</summary>${kv(p.signals.map(x => [x.key, `${x.state || "?"}${x.message ? " · " + x.message : ""}`]))}</details>`;
  h += `<details><summary>raw status.json</summary>${jsonPre(DATA.watcherRaw)}</details>`;
  h += `<h3 class="lbl" style="margin:.6rem 0 .2rem">STATES</h3>${stateDefs}${p.killFile ? `<p class="fine">Off switch: <code>stop.sh</code> on the Mac, or create <code>${esc(p.killFile)}</code>. The panel then shows WATCHER OFF / OFFLINE.</p>` : ""}${conn}`;
  $("#sbBody").innerHTML = h;
}
function tickAges() { $$(".age[data-ts]").forEach(el => { el.textContent = ageShort(new Date(Number(el.dataset.ts))); }); }

/* ============================ 9. MAP ============================ */
let map = null;
const LAYERS = {
  quakes: { label: "Quakes M4.5+ 24 h", color: "#F0E442", on: true },
  sig:    { label: "Significant 30 d", color: "#E69F00", on: true },
  volc:   { label: "Volcanoes (U.S.)", color: "#CC79A7", on: true },
  gdacs:  { label: "GDACS alerts", color: "#E69F00", on: true },
  eonet:  { label: "NASA EONET", color: "#56B4E9", on: true },
  fires:  { label: "Wildfires", color: "#E69F00", on: false },
  nws:    { label: "NWS alert areas", color: "#CC79A7", on: true },
  home:   { label: "Home", color: "#6fd3ff", on: true }
};
const lg = {}, layerRev = {};
const wHex = (l) => W[l == null ? 0 : l].hex;
function initMap() {
  const saved = LS.get("layers", {}); Object.keys(saved).forEach(k => { if (LAYERS[k]) LAYERS[k].on = !!saved[k]; });
  if (typeof L === "undefined") { $("#map").innerHTML = '<div class="unavail" style="margin:1rem">Map library failed to load. Everything else still works.</div>'; return; }
  map = L.map("map", { worldCopyJump: true, minZoom: 1, zoomSnap: .5 }).setView([22, -30], 2);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  Object.keys(LAYERS).forEach(k => { lg[k] = L.layerGroup(); if (LAYERS[k].on) lg[k].addTo(map); });
  L.marker([CONFIG.home.lat, CONFIG.home.lon], { icon: L.divIcon({ className: "", html: '<div class="mk home"></div>', iconSize: [14, 14], iconAnchor: [7, 7] }), title: CONFIG.home.name }).bindTooltip(CONFIG.home.name).addTo(lg.home);
  $("#mapViews").addEventListener("click", e => { const b = e.target.closest("[data-view]"); if (b) mapView(b.dataset.view); });
  renderChips();
  $("#mapLegend").innerHTML = `Quake colour = W level (${W.map((w, i) => `<span class="cw${i}">${w.code}</span>`).join(" ")}) · size = magnitude · ▲ volcano · ◆ GDACS · ● NASA EONET · white ring = new this session`;
}
function renderChips() {
  const el = $("#mapChips"); if (!el) return;
  el.innerHTML = Object.entries(LAYERS).map(([k, v]) => `<button type="button" data-layer="${k}" aria-pressed="${v.on}" style="--sw:${v.color}"><span class="sw"></span>${esc(v.label)} <span class="n" data-n="${k}"></span></button>`).join("");
  el.onclick = (e) => { const b = e.target.closest("[data-layer]"); if (b) toggleLayer(b.dataset.layer); };
}
function toggleLayer(k) {
  const v = LAYERS[k]; if (!v) return; v.on = !v.on;
  if (map && lg[k]) v.on ? lg[k].addTo(map) : map.removeLayer(lg[k]);
  LS.set("layers", Object.fromEntries(Object.entries(LAYERS).map(([a, b]) => [a, b.on]))); renderChips(); layerRev[k] = null; renderMap();
}
function mapView(v) { if (!map) return; if (v === "home") map.setView([CONFIG.home.lat, CONFIG.home.lon], 8); else map.setView([22, -30], 2); }
const dIcon = (cls, c) => L.divIcon({ className: "", html: `<div class="mk ${cls}" style="--c:${c}"></div>`, iconSize: [14, 14], iconAnchor: [7, 7] });
function fillLayer(k, fn) { lg[k].clearLayers(); const n = fn(); const el = document.querySelector(`[data-n="${k}"]`); if (el) el.textContent = n; }
function renderMap() {
  if (!map) return;
  const need = (k, ...ids) => { const r = ids.map(i => FEEDS[i].ok + (isFresh(FEEDS[i]) ? "f" : "s")).join("-") + "|" + session.newKeys.size; if (layerRev[k] === r) return false; layerRev[k] = r; return true; };
  const open = (key) => () => openItem(key);
  const live = (...ids) => ids.every(i => FEEDS[i].status === "ok" && isFresh(FEEDS[i]));     // stale data is not drawn as if live
  if (need("quakes", "quakes")) fillLayer("quakes", () => { const L_ = live("quakes") ? DATA.quakes : []; L_.forEach(q => { if (q.lat == null) return;
    L.circleMarker([q.lat, q.lon], { radius: Math.max(5, Math.pow(Math.max(q.mag, 0), 1.5)), color: isNew(q.key) ? "#fff" : wHex(q.w), weight: isNew(q.key) ? 3 : 1.5, fillColor: wHex(q.w), fillOpacity: .45 }).bindTooltip(q.title).on("click", open(q.key)).addTo(lg.quakes); }); return L_.length; });
  if (need("sig", "quakesSig")) fillLayer("sig", () => { const L_ = live("quakesSig") ? DATA.quakesSig : []; L_.forEach(q => { if (q.lat == null) return;
    L.circleMarker([q.lat, q.lon], { radius: Math.max(8, q.mag * 2.2), color: "#dfe7f5", weight: 1, dashArray: "3 3", fillColor: wHex(q.w), fillOpacity: .12 }).bindTooltip("Significant: " + q.title).on("click", open(q.key)).addTo(lg.sig); }); return L_.length; });
  if (need("volc", "volc")) fillLayer("volc", () => { const L_ = live("volc") ? DATA.volc.filter(v => v.elevated) : []; L_.forEach(v => { if (v.lat == null) return;
    L.marker([v.lat, v.lon], { icon: dIcon("tri" + (isNew(v.key) ? " new" : ""), wHex(v.w)) }).bindTooltip(v.title).on("click", open(v.key)).addTo(lg.volc); }); return L_.length; });
  if (need("gdacs", "gdacs")) fillLayer("gdacs", () => { const L_ = live("gdacs") ? DATA.gdacs : []; L_.forEach(g => { if (g.lat == null) return;
    L.marker([g.lat, g.lon], { icon: dIcon("dia" + (isNew(g.key) ? " new" : ""), g.alertlevel === "Red" ? "#E0443A" : "#E69F00") }).bindTooltip(g.title).on("click", open(g.key)).addTo(lg.gdacs); }); return L_.length; });
  const eo = (wild) => () => { const L_ = live("eonet") ? DATA.eonet.filter(e => (e.cat === "wildfires") === wild) : []; let n = 0; L_.forEach(e => { if (e.lat == null) return; n++;
    L.marker([e.lat, e.lon], { icon: dIcon(isNew(e.key) ? "new" : "", EO_COL[e.cat] || "#56B4E9") }).bindTooltip(`${e.catTitle}: ${e.title}`).on("click", open(e.key)).addTo(wild ? lg.fires : lg.eonet); }); return n; };
  if (need("eonet", "eonet")) fillLayer("eonet", eo(false));
  if (need("fires", "eonet")) fillLayer("fires", eo(true));
  if (need("nws", "nwsSevere", "nwsPoint", "nwsMA")) fillLayer("nws", () => {
    const all = [...(live("nwsSevere") ? DATA.nwsSevere.filter(a => a.w >= 3) : []), ...(live("nwsMA") ? DATA.nwsMA : []), ...(live("nwsPoint") ? DATA.nwsPoint : [])];
    const done = new Set(); let n = 0;
    all.forEach(a => { if (!a.geometry || done.has(a.id) || n > 300) return; done.add(a.id); n++; L.geoJSON(a.geometry, { style: { color: wHex(a.w), weight: 1.3, fillOpacity: .12 } }).bindTooltip(a.title).on("click", open(a.key)).addTo(lg.nws); });
    return n; });
}
function focusItem(it) { if (map && it && it.lat != null && it.lon != null) map.setView([it.lat, it.lon], Math.max(map.getZoom(), 5)); }

/* ============================ 10. CONTEXT PANELS (no level) ============================ */
const UI = LS.get("ui2", { qWin: "day", qMin: 4.5, wxSev: "Extreme,Severe", eoCat: "all", logScope: "all", logSince: "" });
const saveUI = () => LS.set("ui2", UI);
const asOfTxt = (f) => f.asOf ? `${f.asOfLabel || "data"} ${et(f.asOf)} (${ago(f.asOf)})` : "no data timestamp in feed";
function srcLine(ids) {
  return ids.map(id => { const f = FEEDS[id]; if (!f) return "";
    const s = feedState(f);
    const st = f.status === "err" ? `<b style="color:var(--stale-text)">NO LIVE DATA</b> ${esc(f.err)}` : s === "pend" ? "loading…" : s === "none" ? "not published yet" : s === "stale" ? `<b style="color:var(--stale-text)">STALE</b> · last good ${esc(lastGoodAgo(f))}` : `${esc(asOfTxt(f))} · fetched ${esc(lastGoodAgo(f))} · ${f.latency != null ? Math.round(f.latency) + " ms" : ""}`;
    return `<p class="srcline"><span>${esc(f.name)}</span> · <span class="age2">${st}</span> · ${ext(f.home, "source ↗")}</p>`; }).join("");
}
function staleBox(ids) {
  return ids.map(i => FEEDS[i]).filter(f => f && f.status !== "pending").map(f => {
    if (f.status === "err") return `<div class="unavail"><strong>${esc(f.name)}</strong>: no live data (${esc(f.err)}). Showing nothing rather than guessing. ${ext(f.home, "Check the source ↗")}</div>`;
    if (f.status === "ok" && !isFresh(f)) return `<div class="unavail"><strong>${esc(f.name)}</strong> is STALE (last good ${esc(lastGoodAgo(f))}). Values below are NOT live and are left out of every level.</div>`;
    return ""; }).join("");
}
const noLevel = '<span class="tag">no level</span>';
function row(key, { badge, title, sub, right, w }) {
  return `<li><button type="button" class="row${isNew(key) ? " isnew" : ""}" data-open="${esc(key)}" style="--c:${w != null ? W[w].hex : "var(--line2)"}"><span class="bdgs">${badge || ""}</span><span class="main"><span class="t">${esc(title)}${isNew(key) ? ' <span class="pill" style="--c:#fff">NEW</span>' : ""}</span><span class="s">${sub || ""}</span></span><span class="r">${right || ""}</span></button></li>`;
}
const magBadge = (q) => `<span class="badge-mag" style="--c:${wHex(q.w)}">M${q.mag.toFixed(1)}</span>`;
const timeCol = (d) => `${esc(et(d))}<br>${esc(ago(d))}`;
function spark(vals, { min, max, lines = [], log = false, w = 360, h = 80, color = "#6fd3ff", bars = false }) {
  if (!vals.length) return "";
  const f = (v) => log ? Math.log10(v) : v, lo = f(min), hi = f(max), y = (v) => h - 4 - ((Math.min(Math.max(f(v), lo), hi) - lo) / (hi - lo)) * (h - 8), x = (i) => 2 + (i / Math.max(1, vals.length - 1)) * (w - 4);
  let g = lines.map(l => `<line x1="0" x2="${w}" y1="${y(l.v)}" y2="${y(l.v)}" stroke="#2b3c5e" stroke-dasharray="3 4"/><text x="3" y="${y(l.v) - 2}" fill="#8a99b5" font-size="9">${esc(l.t)}</text>`).join("");
  g += bars ? vals.map((v, i) => `<rect x="${x(i) - 1}" y="${y(v)}" width="2.2" height="${h - 4 - y(v)}" fill="${color}"/>`).join("") : `<polyline fill="none" stroke="${color}" stroke-width="1.6" points="${vals.map((v, i) => x(i).toFixed(1) + "," + y(v).toFixed(1)).join(" ")}"/>`;
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="chart">${g}</svg>`;
}
const wTiny = (l) => l == null ? "" : wBadge(l, 22);
const panels = [];
const addPanel = (id, key, label, render) => panels.push({ id, key, label, render });
addPanel("quakes", "1", "Quakes", () => {
  const src = UI.qWin === "sig" ? DATA.quakesSig : DATA.quakes, ids = UI.qWin === "sig" ? ["quakesSig"] : ["quakes"];
  const lst = (src || []).filter(q => q.mag >= UI.qMin).sort((a, b) => b.time - a.time);
  return `<div class="phead"><h2>EARTHQUAKES <small>USGS · badge = W level from PAGER + magnitude rules</small></h2></div>${srcLine(ids)}${staleBox(ids)}
   <div class="toolbar"><label>Window <select data-ui="qWin"><option value="day"${UI.qWin === "day" ? " selected" : ""}>Past 24 h (M4.5+)</option><option value="sig"${UI.qWin === "sig" ? " selected" : ""}>Significant, 30 d</option></select></label>
   <label>Min mag <select data-ui="qMin">${[4.5, 5, 5.5, 6, 7].map(m => `<option value="${m}"${UI.qMin == m ? " selected" : ""}>${m}+</option>`).join("")}</select></label><span class="muted">${lst.length} shown</span></div>
   ${src ? (lst.length ? `<ul class="list">${lst.slice(0, 80).map(q => row(q.key, { w: q.w, badge: `${wTiny(q.w)}${magBadge(q)}`, title: q.place, sub: `depth ${q.depth != null ? q.depth.toFixed(0) : "?"} km${q.alert ? " · PAGER " + q.alert.toUpperCase() : ""}${q.tsunami ? " · tsunami flag set, check tsunami.gov" : ""}`, right: timeCol(q.time) })).join("")}</ul>` : '<p class="empty">No events match.</p>') : ""}`;
});
addPanel("space", "2", "Space", () => {
  const sc = DATA.scales;
  let h = `<div class="phead"><h2>SPACE WEATHER DETAIL <small>NOAA scales are on the board; this is the supporting detail. Forecasts and messages never raise the level.</small></h2></div>${srcLine(["scales", "kp", "xray", "swpcAlerts"])}${staleBox(["scales", "kp", "xray", "swpcAlerts"])}`;
  if (DATA.kp) h += `<h3 class="lbl" style="margin:.6rem 0 .2rem">Kp, last 6 h (1-min estimate) · now ${DATA.kp.cur.toFixed(2)}</h3>${spark(DATA.kp.series.map(r => r.kp), { min: 0, max: 9, bars: true, color: "#56B4E9", lines: [{ v: 5, t: "G1" }, { v: 7, t: "G3" }] })}`;
  if (DATA.xray) { const r = DATA.xray.rows, step = Math.max(1, Math.floor(r.length / 180)); h += `<h3 class="lbl" style="margin:.6rem 0 .2rem">GOES X-ray, last 6 h · now ${fluxClass(DATA.xray.cur.f)} · peak ${fluxClass(DATA.xray.max.f)} at ${esc(et(DATA.xray.max.t))}</h3>${spark(r.filter((_, i) => i % step === 0).map(x => x.f), { min: 1e-8, max: 1e-3, log: true, color: "#E69F00", lines: [{ v: 1e-7, t: "A|B" }, { v: 1e-6, t: "B|C" }, { v: 1e-5, t: "C|M" }, { v: 1e-4, t: "M|X" }] })}`; }
  if (sc && sc.fc.length) h += `<p class="fine">NOAA 3-day outlook (not counted): ${sc.fc.map(f => `${etDay(parseUTC(f.date))}: G${f.G ?? "?"}`).join(" · ")}</p>`;
  if (DATA.swpcAlerts) h += `<h3 class="lbl" style="margin:.7rem 0 .3rem">Latest NOAA SWPC messages</h3><ul class="list">${DATA.swpcAlerts.slice(0, 14).map(a => row(a.key, { w: a.w, badge: wTiny(a.w), title: a.title, sub: esc(a.pid), right: timeCol(a.time) })).join("")}</ul>`;
  const v = neoView();
  if (v) h += `<h3 class="lbl" style="margin:.8rem 0 .3rem">Close approaches in the snapshot (next ${v.passes} passes) ${tag("SNAPSHOT", "snap")} ${tag("PROPOSED", "prop")}</h3><div class="tblwrap" style="max-height:260px"><table class="tbl"><thead><tr><th>Object</th><th>Time (ET)</th><th>Miss distance</th><th>H</th></tr></thead><tbody>${((DATA.neo.cad.objects) || []).filter(o => new Date(o.time_utc) >= Date.now()).slice(0, 12).map(o => `<tr><td>${esc(o.des)}${o.pha ? " " + tag("PHA") : ""}</td><td class="mono">${esc(et(o.time_utc))}</td><td class="mono">${o.dist_ld.toFixed(2)} LD</td><td class="mono">${o.h ?? ""}</td></tr>`).join("")}</tbody></table></div><p class="fine">Snapshot made ${esc(et(FEEDS.neo.asOf))} (${esc(ago(FEEDS.neo.asOf))}) by a scheduled job. ${ext("https://cneos.jpl.nasa.gov/ca/", "CNEOS close approaches ↗")}</p>`;
  return h;
});
addPanel("volcano", "3", "Volcanoes", () => {
  const v = (DATA.volc || []).filter(x => x.elevated).sort((a, b) => b.w - a.w);
  return `<div class="phead"><h2>VOLCANOES, U.S. <small>USGS alert levels. U.S. only: global activity is at the Smithsonian link.</small></h2></div>${srcLine(["volc"])}${staleBox(["volc"])}
   ${DATA.volc ? (v.length ? `<ul class="list">${v.map(x => row(x.key, { w: x.w, badge: wTiny(x.w), title: x.name, sub: esc(`${x.alert} / ${x.color} · ${x.obs || ""}`), right: timeCol(x.sent) })).join("")}</ul>` : '<p class="empty">No U.S. volcano is above NORMAL.</p>') : ""}
   <p class="fine">${ext("https://volcano.si.edu/reports_weekly.cfm", "Smithsonian GVP weekly report ↗")} · ${ext("https://volcanoes.usgs.gov/", "USGS Volcano Hazards ↗")}</p>`;
});
addPanel("wx", "4", "U.S. alerts", () => {
  const sel = UI.wxSev.split(","), L_ = (DATA.nwsSevere || []).filter(a => sel.includes(a.severity));
  return `<div class="phead"><h2>NWS ALERTS, UNITED STATES <small>Extreme and Severe only. Context: the national list does not drive any level (only the home point does).</small></h2></div>${srcLine(["nwsSevere"])}${staleBox(["nwsSevere"])}
   <div class="toolbar"><label>Show <select data-ui="wxSev"><option value="Extreme,Severe"${UI.wxSev === "Extreme,Severe" ? " selected" : ""}>Extreme + Severe</option><option value="Extreme"${UI.wxSev === "Extreme" ? " selected" : ""}>Extreme only</option></select></label><span class="muted">${L_.length} shown</span></div>
   ${DATA.nwsSevere ? (L_.length ? `<ul class="list">${L_.slice(0, 70).map(a => row(a.key, { w: a.w, badge: wTiny(a.w), title: a.event, sub: esc(String(a.area).slice(0, 120)), right: timeCol(a.sent) })).join("")}</ul>` : '<p class="empty">None active.</p>') : ""}
   <p class="fine">Tsunami bulletins are not machine-readable from a web page: ${ext("https://www.tsunami.gov/", "tsunami.gov ↗")} · Hurricanes: ${ext("https://www.nhc.noaa.gov/", "NHC ↗")}</p>`;
});
addPanel("world", "5", "World events", () => {
  const cats = [...new Set((DATA.eonet || []).map(e => e.cat))].sort(), eo = (DATA.eonet || []).filter(e => UI.eoCat === "all" || e.cat === UI.eoCat).sort((a, b) => (b.time || 0) - (a.time || 0));
  return `<div class="phead"><h2>WORLD EVENTS <small>Real feeds from GDACS (EU/UN) and NASA EONET. Shown ${noLevel}: they are not part of the N.E.G. threat scale.</small></h2></div>${srcLine(["gdacs", "eonet"])}${staleBox(["gdacs", "eonet"])}
   <h3 class="lbl">GDACS Orange / Red, last 3 days</h3>
   ${DATA.gdacs ? (DATA.gdacs.length ? `<ul class="list">${DATA.gdacs.map(g => row(g.key, { badge: `<span class="badge-mag" style="--c:${g.alertlevel === "Red" ? "#E0443A" : "#E69F00"}">${esc(g.alertlevel)}</span>`, title: g.title, sub: esc(g.country || ""), right: timeCol(g.modified) })).join("")}</ul>` : '<p class="empty">No Orange or Red GDACS alerts active.</p>') : ""}
   <h3 class="lbl" style="margin-top:.8rem">NASA EONET open events</h3>
   <div class="toolbar"><label>Category <select data-ui="eoCat"><option value="all">All (${(DATA.eonet || []).length})</option>${cats.map(c => `<option value="${esc(c)}"${UI.eoCat === c ? " selected" : ""}>${esc(c)}</option>`).join("")}</select></label></div>
   ${DATA.eonet ? `<ul class="list">${eo.slice(0, 60).map(e => row(e.key, { badge: `<span class="badge-mag" style="--c:${EO_COL[e.cat] || "#56B4E9"};font-size:.6rem">${esc(e.cat.slice(0, 8))}</span>`, title: e.title, sub: esc(e.mag ? `${e.mag} ${e.magUnit || ""}` : ""), right: timeCol(e.time) })).join("")}</ul>` : ""}`;
});
addPanel("outbreaks", "6", "Outbreaks", () => `<div class="phead"><h2>DISEASE OUTBREAKS <small>WHO Disease Outbreak News. WHO publishes no numeric threat scale, so these are listed ${noLevel}.</small></h2></div>${srcLine(["who"])}${staleBox(["who"])}
   ${DATA.who ? `<ul class="list">${DATA.who.map(w => row(w.key, { badge: '<span class="badge-mag" style="--c:#56B4E9;font-size:.6rem">DON</span>', title: w.title, sub: esc(w.don || ""), right: timeCol(w.time) })).join("")}</ul>` : ""}
   <p class="fine">Also check: ${ext("https://wwwnc.cdc.gov/travel/notices", "CDC travel notices ↗")} · ${ext("https://www.ecdc.europa.eu/en/publications-and-data/monitoring/weekly-threats-reports", "ECDC weekly threats ↗")} · ${ext("https://promedmail.org/", "ProMED ↗")}</p>`);
addPanel("conflict", "7", "Conflict news", () => `<div class="phead"><h2>CONFLICT HEADLINES <small>News headlines GDELT matched on armed-conflict keywords. Media reports: unverified, ${noLevel}, not an official source.</small></h2></div>${srcLine(["gdelt"])}${staleBox(["gdelt"])}
   ${DATA.gdelt ? (DATA.gdelt.length ? `<ul class="list">${DATA.gdelt.map(a => row(a.key, { badge: '<span class="badge-mag" style="--c:#5E6A80;font-size:.6rem">NEWS</span>', title: a.title, sub: esc(`${a.publisher || ""}${a.country ? " · " + a.country : ""}`), right: timeCol(a.time) })).join("")}</ul>` : '<p class="empty">No matching headlines in the last 12 h.</p>') : ""}
   <p class="fine">Verified sources (no live browser feed): ${ext("https://acleddata.com/", "ACLED ↗")} · ${ext("https://reliefweb.int/disasters", "ReliefWeb ↗")} · ${ext("https://www.unhcr.org/emergencies", "UNHCR ↗")}</p>`);
addPanel("local", "8", "Local", () => {
  const fc = DATA.forecast, cu = DATA.current, near = (DATA.quakes || []).filter(q => q.lat != null).map(q => ({ q, d: hav(CONFIG.home.lat, CONFIG.home.lon, q.lat, q.lon) })).sort((a, b) => a.d - b.d).slice(0, 3);
  let h = `<div class="phead"><h2>LOCAL FOCUS · ${esc(CONFIG.home.name)} <small>${CONFIG.home.lat}°N, ${Math.abs(CONFIG.home.lon)}°W</small></h2></div>${srcLine(["nwsPoint", "nwsMA", "forecast", "current"])}${staleBox(["nwsPoint", "nwsMA", "forecast", "current"])}`;
  h += `<div class="linkgrid"><a class="linkbtn" href="${esc(CONFIG.crimeUrl)}">🛡 Western MA Crime Watch</a><a class="linkbtn" href="${esc(CONFIG.scannerUrl)}" target="_blank" rel="noopener">📻 Palmer scanner</a><a class="linkbtn" href="https://www.weather.gov/box/" target="_blank" rel="noopener">⛅ NWS Boston/Norton</a><a class="linkbtn" href="https://www.swpc.noaa.gov/products/aurora-30-minute-forecast" target="_blank" rel="noopener">🌌 Aurora forecast</a></div>`;
  if (cu) { const c = cu.c; h += kv([["Now (model)", `<b>${Math.round(c.temperature_2m)}°F</b> (feels ${Math.round(c.apparent_temperature)}°) · ${esc(WMO[c.weather_code] || "code " + c.weather_code)} · wind ${Math.round(c.wind_speed_10m)} mph, gusts ${Math.round(c.wind_gusts_10m)} · humidity ${c.relative_humidity_2m}%<br><span class="muted">Open-Meteo model value for the point at ${esc(et(cu.t))}: not a station observation</span>`, true]]); }
  if (fc) h += kv(fc.periods.slice(0, 4).map(p => [p.name, `<b>${esc(p.temperature)}°${esc(p.temperatureUnit)}</b> · ${esc(p.shortForecast)} · wind ${esc(p.windSpeed)} ${esc(p.windDirection)}`, true])) + `<p class="fine">NWS ${esc(fc.office || "")} forecast issued ${esc(et(fc.updated))}</p>`;
  h += `<h3 class="lbl" style="margin:.6rem 0 .3rem">Alerts at the home point (drives the Home weather level)</h3>`;
  h += DATA.nwsPoint ? (DATA.nwsPoint.length ? `<ul class="list">${DATA.nwsPoint.map(a => row(a.key, { w: a.w, badge: wTiny(a.w), title: a.event, sub: esc(a.headline || a.severity || "severity unknown"), right: timeCol(a.sent) })).join("")}</ul>` : '<p class="empty">None active at the home point.</p>') : "";
  const pid = new Set((DATA.nwsPoint || []).map(a => a.id)), ma = (DATA.nwsMA || []).filter(a => !pid.has(a.id));
  h += `<h3 class="lbl" style="margin:.6rem 0 .3rem">Elsewhere in Massachusetts (${ma.length}, incl. marine) · context only</h3>`;
  h += DATA.nwsMA ? (ma.length ? `<ul class="list">${ma.slice(0, 12).map(a => row(a.key, { w: a.w, badge: wTiny(a.w), title: a.event, sub: esc(String(a.area).slice(0, 110)), right: timeCol(a.sent) })).join("")}</ul>` : '<p class="empty">None.</p>') : "";
  if (near.length) h += `<h3 class="lbl" style="margin:.6rem 0 .3rem">Nearest M4.5+ quakes in the past 24 h</h3><ul class="list">${near.map(({ q, d }) => row(q.key, { w: q.w, badge: `${wTiny(q.w)}${magBadge(q)}`, title: q.place, sub: `${Math.round(d)} km from home`, right: timeCol(q.time) })).join("")}</ul>`;
  return h;
});

/* ---- detail drawer ---- */
function detailFor(it) {
  let rows = [], body = "", feed = "";
  switch (it.kind) {
    case "quake": feed = "quakes"; rows = [["Level", `${wWord(it.w)} (PAGER + magnitude rules)`], ["Magnitude", `${it.mag.toFixed(1)} ${it.magType || ""}`], ["Place", it.place], ["Time", when(it.time)], ["Depth", it.depth != null ? it.depth.toFixed(1) + " km" : ""], ["PAGER alert", it.alert ? it.alert.toUpperCase() : "none assigned"], ["Tsunami flag", it.tsunami ? "set by USGS (a flag, not a warning): check tsunami.gov" : "not set"], ["Felt reports", it.felt], ["Status", it.status], ["Last updated", when(it.updated)], ["Position", `${it.lat.toFixed(3)}, ${it.lon.toFixed(3)}`]]; break;
    case "volcano": feed = "volc"; rows = [["Level", wWord(it.w)], ["USGS alert", `${it.alert} / ${it.color}${it.elevated ? "" : " (no longer elevated)"}`], ["CAP severity", it.capSeverity], ["Observatory", it.obs], ["Notice sent", when(it.sent)]]; body = it.synopsis; break;
    case "nws": feed = it.scope === "us" ? "nwsSevere" : it.scope === "point" ? "nwsPoint" : "nwsMA"; rows = [["Level", wWord(it.w) + (it.severity ? "" : " (severity unknown)")], ["Event", it.event], ["Severity", `${it.severity || "unknown"} · urgency ${it.urgency} · certainty ${it.certainty}`], ["Area", it.area], ["Sent", when(it.sent)], ["Onset", it.onset ? when(it.onset) : ""], ["Expires", it.expires ? when(it.expires) : ""], ["Issued by", it.sender]]; body = [it.headline, it.description, it.instruction ? "INSTRUCTIONS: " + it.instruction : ""].filter(Boolean).join("\n\n"); break;
    case "swpc": feed = "swpcAlerts"; rows = [["Product", it.pid], ["Issued", when(it.time)], ["Level", "messages never raise the board level"]]; body = it.message; break;
    case "gdacs": feed = "gdacs"; rows = [["GDACS alert", it.alertlevel], ["Type", it.typeName], ["Where", it.country], ["From", when(it.from)], ["To", when(it.to)], ["Modified", when(it.modified)], ["Alert score", it.score], ["Level", "context: no N.E.G. level"]]; break;
    case "eonet": feed = "eonet"; rows = [["Category", it.catTitle], ["Observed", when(it.time)], ["Size", it.mag ? `${it.mag} ${it.magUnit || ""}` : ""], ["Position", it.lat != null ? `${it.lat.toFixed(3)}, ${it.lon.toFixed(3)}` : ""], ["EONET record", `<a href="${esc(safeUrl(it.eonet))}" target="_blank" rel="noopener">API record ↗</a>`, true], ["Level", "context: no N.E.G. level"]]; body = it.desc; break;
    case "who": feed = "who"; rows = [["Notice", it.don], ["Published", when(it.time)], ["Level", "context: no N.E.G. level"]]; break;
    case "gdelt": feed = "gdelt"; rows = [["Publisher", it.publisher], ["Country", it.country], ["Seen by GDELT", when(it.time)], ["Caution", "A media headline matched by keyword. Not verified, not scored."]]; break;
  }
  const f = FEEDS[feed];
  return { title: it.title || "Details", html: kv(rows) + (body ? `<pre class="msg">${esc(body)}</pre>` : "") + `<p class="fine">Source feed: ${f ? esc(f.name) + " · last good " + esc(lastGoodAgo(f)) + (isFresh(f) ? "" : " · STALE") : "—"}</p>
    <div class="toolbar">${it.url ? `<a class="linkbtn" href="${esc(safeUrl(it.url))}" target="_blank" rel="noopener">Open source ↗</a>` : ""}${it.lat != null ? `<button type="button" data-act="locate" data-key="${esc(it.key)}">Show on map</button>` : ""}<button type="button" data-act="copylink" data-key="${esc(it.key)}">Copy link</button></div>` };
}
let drawerHash = "";
function openDrawer(title, html, hash) { $("#drawerTitle").textContent = title; $("#drawerBody").innerHTML = html; $("#drawer").hidden = false; drawerHash = hash || ""; if (hash) setHash(hash); }
function closeDrawer() { $("#drawer").hidden = true; if (drawerHash) { drawerHash = ""; setHash(""); } }
function openItem(key, noHash) {
  const it = ITEMS.get(key); if (!it) return false; const d = detailFor(it);
  openDrawer(d.title, d.html, noHash ? "" : "/item/" + encodeURIComponent(key)); if (it.lat != null) focusItem(it); return true;
}

/* ============================ 11. UI: tabs, log, drawer, rules, router, snapshot ============================ */
let ACTIVE = LS.get("panel", "quakes"), CUR = { H: [], T: [], O: {}, sb: {} };
function setPanel(id, noHash) {
  if (!panels.find(p => p.id === id)) id = "quakes"; ACTIVE = id; LS.set("panel", id); renderTabs(); renderPanel();
  if (!noHash) setHash("/panel/" + id);
}
function renderTabs() { $("#tabs").innerHTML = panels.map(p => `<button type="button" role="tab" id="tab-${p.id}" data-panel="${p.id}" aria-selected="${p.id === ACTIVE}" title="Key ${p.key}">${esc(p.label)}</button>`).join(""); }
function renderPanel() {
  const host = $("#panelHost"), p = panels.find(x => x.id === ACTIVE); if (!p) return;
  const keep = host.scrollTop; host.setAttribute("aria-labelledby", "tab-" + p.id);
  try { host.innerHTML = p.render(); } catch (e) { host.innerHTML = `<div class="unavail">This panel hit a bug: ${esc(e.message)}</div>`; console.error(e); }
  host.scrollTop = keep;
}

/* ---- event log ---- */
const LOG_COLS = ["ts_utc", "ts_et", "scope", "hazard", "level_from", "level_to", "summary", "source_url", "raw", "test"];
const lvlCell = (r, v) => {
  if (v == null || v === "") return '<span class="muted">–</span>';
  if (r.scope === "world" && typeof v === "number") return `<span class="lv">${wBadge(v, 18)}<b class="cw${v}">${W[v].code}</b></span>`;
  if (r.scope === "sandbox" && typeof v === "number") return `<span class="lv">${sBadge(v, 18)}<b class="cs${v}">${S[v].code}</b></span>`;
  return `<span class="cst">${esc(v)}</span>`;
};
function filteredLog() {
  let rows = LOG.slice();
  const sc = UI.logScope;
  if (sc === "test") rows = rows.filter(r => r.test); else if (sc !== "all") rows = rows.filter(r => r.scope === sc);
  if (UI.logSince) { const t = Date.parse(UI.logSince); if (!isNaN(t)) rows = rows.filter(r => Date.parse(r.ts_utc) >= t); }
  return rows.reverse();
}
function renderLog() {
  const rows = filteredLog(), shown = rows.slice(0, 150);
  const f = (k, l) => `<button type="button" data-logf="${k}" aria-pressed="${UI.logScope === k}">${l}</button>`;
  $("#logBody").innerHTML = `<div class="toolbar">${f("all", "ALL")}${f("world", "WORLD")}${f("sandbox", "SANDBOX")}${f("feed", "FEED")}${f("test", "TEST ONLY")}
    <span class="muted">${rows.length} of ${LOG.length} rows${UI.logSince ? " since " + esc(UI.logSince) : ""} · cap ${CONFIG.logCap}</span>${UI.logSince ? '<button type="button" data-act="clearsince">clear time filter</button>' : ""}
    <span style="flex:1"></span><button type="button" data-act="exportjsonl">⤓ JSONL</button><button type="button" data-act="exportcsv">⤓ CSV</button><button type="button" data-act="clearlog">Clear log</button></div>
    ${shown.length ? `<div class="tblwrap"><table class="tbl logtbl"><thead><tr><th>Time (ET)</th><th>Scope</th><th>From → to</th><th>What happened</th><th>Lag</th></tr></thead><tbody>${shown.map(r => `<tr class="${r.test ? "testrow" : ""}">
      <td class="mono nowrap">${esc(r.ts_et)}<br><span class="muted">${esc(r.ts_utc.slice(11, 19))} UTC</span></td><td><span class="tag">${esc(r.scope.toUpperCase())}</span><br><span class="muted s">${esc(r.hazard)}</span></td>
      <td class="nowrap">${r.level_from != null || r.level_to != null ? `${lvlCell(r, r.level_from)} → ${lvlCell(r, r.level_to)}` : '<span class="muted">event</span>'}</td>
      <td>${r.test ? tag("TRIGGERED TEST", "test") + " " : ""}${esc(r.summary)} ${r.source_url ? ext(r.source_url, "src ↗") : ""}</td>
      <td class="mono nowrap">${r.lag_s != null ? esc(dur(r.lag_s)) : "–"}</td></tr>`).join("")}</tbody></table></div>${rows.length > shown.length ? `<p class="fine">Showing newest ${shown.length}. Export has all ${rows.length}.</p>` : ""}`
      : `<p class="empty">${LOG.length ? "No rows match this filter." : "Nothing logged yet. The log records changes and new items that appear while this page is open: the first load is a silent baseline, so it never replays old events."}</p>`}
    <p class="fine">Logged only while this page is open. Lag = time between the event's own timestamp and when this page noticed it. Rows are stored in this browser (localStorage), newest ${CONFIG.logCap} kept.</p>`;
}
function download(name, text, mime) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
const stamp = () => new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
function exportJsonl() {
  const out = LOG.map(r => JSON.stringify(Object.assign(Object.fromEntries(LOG_COLS.map(k => [k, r[k]])), { kind: r.kind, event_time_utc: r.event_time_utc, lag_s: r.lag_s, feed: r.feed, session: r.session })));
  download(`neg-hud-log-${stamp()}.jsonl`, out.join("\n") + "\n", "application/x-ndjson"); toast({ scope: "sys", summary: `Exported ${LOG.length} rows (JSONL)` });
}
const csvCell = (v) => { let s = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
function exportCsv() {
  const cols = LOG_COLS.filter(c => c !== "raw");
  download(`neg-hud-log-${stamp()}.csv`, [cols.join(","), ...LOG.map(r => cols.map(c => csvCell(r[c])).join(","))].join("\n") + "\n", "text/csv"); toast({ scope: "sys", summary: `Exported ${LOG.length} rows (CSV)` });
}

/* ---- toasts ---- */
function toast(row) {
  const host = $("#toasts"); if (!host) return;
  const lvl = row.scope === "world" && typeof row.level_to === "number" ? `bw${row.level_to}` : row.scope === "sandbox" && typeof row.level_to === "number" ? `bs${row.level_to}` : "";
  const el = document.createElement("div"); el.className = "toast " + lvl; el.setAttribute("role", "status");
  el.innerHTML = `${row.test ? tag("TRIGGERED TEST", "test") + " " : ""}<b>${esc((row.scope || "").toUpperCase())}</b> ${esc(String(row.summary || "").slice(0, 160))}`;
  el.onclick = () => { el.remove(); location.hash = "#/log"; };
  host.appendChild(el); while (host.children.length > 4) host.firstChild.remove();
  setTimeout(() => el.remove(), row.scope === "sys" ? 3000 : 9000);
}

/* ---- drawers ---- */
const tileFor = (id) => CUR.T.find(t => t.id === id) || CUR.T.find(t => t.feeds[0] === id);
function openFeed(id, noHash) {
  const t = tileFor(id), f = FEEDS[t ? t.feeds[0] : id]; if (!f) return false;
  const lat = f.lat.length ? f.lat.slice().sort((a, b) => a - b)[Math.floor(f.lat.length / 2)] : null;
  const rows = [["State", feedState(f).toUpperCase() + (f.status === "err" ? " · " + f.err : "")], t ? ["Value", t.fresh ? t.value : "no live value (stale)"] : null, t && t.fresh && t.level != null ? ["Level", wWord(t.level)] : null,
    ["Last good fetch", f.lastOk ? when(f.lastOk) : "never"], ["Data timestamp", f.asOf ? when(f.asOf) + " (" + (f.asOfLabel || "feed") + ")" : "none in feed"], ["Poll interval", dur(f.intervalMs / 1000)],
    ["Stale after", dur(staleLimitMs(f) / 1000) + (f.snapshot ? " (snapshot schedule + margin, house rule)" : " (3 × poll, house rule)")], ["Latency", f.latency != null ? `${Math.round(f.latency)} ms last · ${Math.round(lat)} ms median` : ""], ["Fetches", `${f.ok} ok · ${f.fail} failed`], ["Last error", f.err]].filter(Boolean);
  let h = kv(rows);
  if (t && t.raw) h += `<h3 class="lbl" style="margin:.6rem 0 .2rem">Raw inputs</h3>${jsonPre(t.raw)}`;
  h += `<div class="toolbar"><a class="linkbtn" href="${esc(safeUrl(f.home || f.url))}" target="_blank" rel="noopener">Open source ↗</a><button type="button" data-act="refeed" data-id="${esc(f.id)}">⟳ Refresh this feed</button><button type="button" data-act="copylink" data-hash="/feed/${esc(id)}">Copy link</button></div><p class="fine">API: <code>${esc(f.url || "")}</code></p>`;
  openDrawer(t ? t.label : f.name, h, noHash ? "" : "/feed/" + id); return true;
}
function openHazard(id, noHash) {
  if (id === "overall") {
    const O = CUR.O; openDrawer("Overall world level", `<p>${O.level == null ? "NO LIVE DATA" : esc(wWord(O.level))}</p><p class="fine">${esc(O.why)}</p>` + kv(CUR.H.map(h => [h.name, h.linkOnly ? "LINK ONLY · no level" : h.level == null ? "STALE · excluded" : wWord(h.level)])) +
      `<p class="fine">Overall = highest FRESH hazard level. Stale feeds and LINK ONLY hazards never count, and a stale feed can never pull the level down to look calm.</p>`, noHash ? "" : "/hazard/overall"); return true;
  }
  const h = CUR.H.find(x => x.id === id); if (!h) return false;
  const hist = LOG.filter(r => r.hazard === id && r.kind === "transition").slice(-6).reverse();
  let body = kv([["Level", h.linkOnly ? "LINK ONLY · no level" : h.level == null ? "STALE · no live value" : wWord(h.level)], ["Driver", h.driver], ["Detail", h.detail], ["Scale", h.scale], ["House rules on top", h.house || "none"], ["Feeds", h.feeds.map(i => FEEDS[i].name + " (" + feedState(FEEDS[i]) + ")").join("; ")]]);
  if (h.rawInputs) body += `<h3 class="lbl" style="margin:.6rem 0 .2rem">Inputs</h3>${jsonPre(h.rawInputs)}`;
  body += `<h3 class="lbl" style="margin:.6rem 0 .2rem">Recent transitions</h3>` + (hist.length ? `<ul class="list">${hist.map(r => `<li class="row" style="display:block"><span class="s mono">${esc(r.ts_et)}</span> ${esc(r.summary)}</li>`).join("")}</ul>` : '<p class="fine">None logged in this browser yet.</p>');
  body += `<div class="toolbar">${ext(h.srcUrl, h.srcLabel + " ↗")}${h.panel ? `<button type="button" data-act="panel" data-id="${h.panel}">Open ${esc(h.panel)} panel</button>` : ""}<button type="button" data-act="copylink" data-hash="/hazard/${esc(id)}">Copy link</button></div>`;
  openDrawer(h.name, body, noHash ? "" : "/hazard/" + id); return true;
}
const RULES = [
  ["World levels W0–W4, shapes, colours", "H", "Five levels: circle, triangle, diamond, pentagon, octagon. Shape + number + word + colour, so no single cue is needed."],
  ["NOAA Space Weather Scales R / S / G (0–5)", "O", "Published by NOAA SWPC. The HUD reads the current observed value only."],
  ["Rank map: scale 1 → W1, 2 → W2, 3 → W3, 4 and 5 → W4", "H", "NOAA and the HUD have different numbers of levels; this mapping is ours."],
  ["Forecasts never raise a level", "H", "NOAA's 3-day outlook is shown as a note, not counted."],
  ["USGS PAGER alert (yellow, orange, red)", "O", "yellow → W2, orange → W3, red → W4."],
  ["Magnitude ≥ 7.0 with no PAGER → at least W2", "H", "PAGER can lag a large quake by minutes."],
  ["Magnitude ≥ 6.0, or USGS tsunami flag set → W1", "H", "The flag is USGS's, not a tsunami warning."],
  ["USGS Volcano Alert Levels (NORMAL → WARNING)", "O", "ADVISORY → W1, WATCH → W3."],
  ["WARNING + cap_severity Extreme → W4; WARNING otherwise W3", "H", ""],
  ["NWS alert severity (Minor, Moderate, Severe, Extreme)", "O", "Moderate → W1, Severe → W2, Extreme → W3 (cap only)."],
  ["NWS alert with unknown severity → W1", "H", "Never hidden, never ranked high."],
  ["Torino scale (0–10) and Palermo scale (Sentry)", "O", "Torino null means unrated, never 0."],
  ["Palermo > 0 → at least W2", "H", "Sentry's own wording for a concern above background."],
  ["Close approach inside 1 lunar distance within 7 days → W1, never higher", "H", "CAD data from the snapshot."],
  ["Stale = no good fetch in 3 × the feed's poll interval", "H", "A stale tile is grey, shows no live value, and is left out of the overall level."],
  ["NEO snapshot is stale after its own schedule + margin", "H", "Counted from the file's generated_at (default 3 h + 90 min), not from the page poll."],
  ["Escalate at once, de-escalate after 2 fresh polls", "H", "Stops a flapping feed from flipping the badge."],
  ["Overall = highest fresh hazard", "H", ""],
  ["Sandbox ordering S0 PASS < S1 WARN < S2 WRONG < S3 FAIL", "H", "Its own scale, never mixed with W0–W4."],
  ["Watcher offline if the fetch fails or heartbeat_epoch is older than 5 s", "H", "Grey, never green. Silence is not a pass."],
  ["GDACS, NASA EONET, WHO and GDELT shown with no level", "H", "No agreed mapping yet, so they are context only. Tsunami and NHC are link only."]
];
function openRules() {
  $("#dlgTitle").textContent = "How levels work";
  $("#dlgBody").innerHTML = `<p class="fine"><b>N.E.G. house scheme, not an official warning system. For emergencies follow local authorities and official alerts.</b></p><p class="fine">Tags: <span class="tag official">OFFICIAL SCALE</span> = published by the source agency. <span class="tag house">N.E.G. HOUSE RULE</span> = our own choice on top.</p>
  <table class="tbl"><thead><tr><th>Rule</th><th>Kind</th><th>Detail</th></tr></thead><tbody>${RULES.map(r => `<tr><td>${esc(r[0])}</td><td>${r[1] === "O" ? '<span class="tag official">OFFICIAL SCALE</span>' : '<span class="tag house">N.E.G. HOUSE RULE</span>'}</td><td class="s">${esc(r[2])}</td></tr>`).join("")}</tbody></table>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
}
function openHelp() {
  $("#dlgTitle").textContent = "Keyboard shortcuts";
  $("#dlgBody").innerHTML = kv([["R", "Refresh all feeds now"], ["E", "Export the event log (JSONL)"], ["S", "Copy a snapshot to paste to Atlas"], ["A", "Alerts on / off"], ["L", "Jump to the event log"], ["M", "Jump to the map"], ["H / W", "Map: home / world view"], ["1–8", "Context panels"], ["?", "This help"], ["Esc", "Close details"]].map(([a, b]) => [a, b]))
    + `<p class="fine">Deep links: <code>#/feed/kp</code> <code>#/hazard/space</code> <code>#/log?scope=sandbox&amp;since=2026-12-01T00:00:00Z</code> <code>#/map?lat=42.18&amp;lon=-72.34&amp;z=8</code> <code>#/panel/local</code> <code>#/sandbox</code> <code>#/health</code></p>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
}

/* ---- snapshot: honest "direct access" to Atlas = paste-ready text, since a web page cannot embed a live chat ---- */
function snapshotText() {
  const { H, T, O, sb } = CUR, L = [];
  L.push(`N.E.G. MISSION HUD SNAPSHOT · ${et(new Date())} · ${utcStr(new Date())}`, "N.E.G. house scheme, not an official warning system.", "");
  L.push(`WORLD: ${O.level == null ? "NO LIVE DATA" : wWord(O.level)} · ${O.why}`);
  H.forEach(h => L.push(`  ${h.name}: ${h.linkOnly ? "LINK ONLY (no level)" : h.level == null ? "STALE, no live value" : wWord(h.level)}${h.fresh ? " · " + h.driver : ""}${h.proposed ? " [PROPOSED]" : ""}${h.snapshot ? " [SNAPSHOT]" : ""}`));
  L.push("", `SANDBOX: ${sb.kind === "level" ? S[sb.level].code + " " + S[sb.level].word + " · " + sb.why : sb.word + " · " + sb.why}`, "", "TILES:");
  T.forEach(t => L.push(`  ${t.label}: ${t.fresh ? t.value + " · " + (t.detail || "") : "STALE / no live value"} (age ${ageShort(t.snapshot ? FEEDS[t.feeds[0]].asOf : FEEDS[t.feeds[0]].lastOk)})`));
  const fl = LOG.slice(-8).reverse(); if (fl.length) { L.push("", "RECENT LOG:"); fl.forEach(r => L.push(`  ${r.ts_et} [${r.scope}] ${r.summary}${r.test ? " (TRIGGERED TEST)" : ""}`)); }
  L.push("", "Link: " + location.href.split("#")[0]);
  return L.join("\n");
}
async function doSnapshot() {
  const txt = snapshotText();
  let copied = false; try { await navigator.clipboard.writeText(txt); copied = true; } catch { /* fall through */ }
  const share = (navigator.share && !copied) ? '<button type="button" data-act="share">Share…</button>' : "";
  $("#dlgTitle").textContent = "Snapshot for Atlas";
  $("#dlgBody").innerHTML = `<p class="fine">${copied ? "Copied to the clipboard. Paste it into your chat with Atlas." : "Select and copy this text, then paste it into your chat with Atlas."} A web page cannot open a live chat on its own.</p>
   <textarea id="snapTxt" readonly rows="14" style="width:100%">${esc(txt)}</textarea>
   <div class="toolbar"><button type="button" data-act="copysnap">Copy</button>${(navigator.share ? '<button type="button" data-act="share">Share…</button>' : "")}<button type="button" data-act="dlsnap">Download .txt</button>${CONFIG.atlasUrl ? `<a class="linkbtn" href="${esc(safeUrl(CONFIG.atlasUrl))}" target="_blank" rel="noopener">Open Atlas ↗</a>` : ""}</div>`;
  const d = $("#dlg"); if (!d.open) d.showModal();
}

/* ---- router ---- */
function setHash(h) { try { history.replaceState(null, "", h ? "#" + h : location.pathname + location.search); } catch { /* ignore */ } }
function scrollTo_(id) { const el = document.getElementById(id); if (el) el.scrollIntoView({ block: "start" }); }
let routed = false;
function route() {
  const raw = location.hash.replace(/^#/, ""); if (!raw || raw === "/") { if (!$("#drawer").hidden) { drawerHash = ""; $("#drawer").hidden = true; } return true; }
  const [path, qs] = raw.split("?"), segs = path.split("/").filter(Boolean), q = new URLSearchParams(qs || "");
  const a = segs[0]; let ok = true;
  switch (a) {
    case "feed": ok = openFeed(decodeURIComponent(segs[1] || ""), true); break;
    case "hazard": ok = openHazard(decodeURIComponent(segs[1] || ""), true); break;
    case "item": ok = openItem(decodeURIComponent(segs.slice(1).join("/")), true); break;
    case "log": { const sc = q.get("scope"); UI.logScope = ["world", "sandbox", "feed", "test", "all"].includes(sc) ? sc : "all"; UI.logSince = q.get("since") || ""; renderLog(); scrollTo_("logSec"); break; }
    case "map": { const lat = parseFloat(q.get("lat")), lon = parseFloat(q.get("lon")), z = parseFloat(q.get("z")); if (map && isFinite(lat) && isFinite(lon)) map.setView([lat, lon], isFinite(z) ? z : 6); scrollTo_("mapSec"); break; }
    case "panel": setPanel(segs[1] || "quakes", true); scrollTo_("ctxSec"); break;
    case "sandbox": scrollTo_("sandbox"); break; case "health": scrollTo_("healthSec"); break; case "tiles": scrollTo_("tilesSec"); break; case "board": scrollTo_("board"); break;
    case "rules": openRules(); break;
    default: ok = true;
  }
  return ok;
}

/* ---- header helpers ---- */
function renderClocks() { const n = new Date(); $("#clkET").textContent = fmtETs.format(n); $("#clkUTC").textContent = fmtUTCs.format(n); }
function renderAlertBtn() { const b = $("#btnAlert"); b.setAttribute("aria-pressed", alertsOn); b.lastElementChild.textContent = alertsOn ? "Alerts on" : "Alerts off"; if (b.querySelector(".hide-sm")) b.querySelector(".hide-sm").textContent = alertsOn ? "Alerts on" : "Alerts off"; }
async function toggleAlerts() {
  alertsOn = !alertsOn; LS.set("alertsOn", alertsOn);
  if (alertsOn) { try { if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission(); } catch { /* ignore */ } beep(); }
  renderAlertBtn(); toast({ scope: "sys", summary: alertsOn ? "Alerts on: sound + notification for W3/W4 and S2/S3 while this page is open" : "Alerts off" });
}
async function copyText(t, msg) { try { await navigator.clipboard.writeText(t); toast({ scope: "sys", summary: msg || "Copied" }); } catch { toast({ scope: "sys", summary: "Could not copy: select the address bar link instead" }); } }
let deferredInstall = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; $("#btnInstall").hidden = false; });
window.addEventListener("appinstalled", () => { $("#btnInstall").hidden = true; });

function bindUI() {
  $("#btnRefresh").onclick = refreshAll; $("#btnExport").onclick = exportJsonl; $("#btnSnapshot").onclick = doSnapshot; $("#btnAlert").onclick = toggleAlerts;
  $("#btnHelp").onclick = openHelp; $("#btnRules").onclick = openRules; $("#worldBox").onclick = openRules;
  $("#sandboxBox").onclick = () => { scrollTo_("sandbox"); };
  $("#btnLink").onclick = () => copyText(location.href, "Link copied");
  $("#btnInstall").onclick = async () => { if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; $("#btnInstall").hidden = true; } };
  $("#drawerClose").onclick = closeDrawer; $("#dlgClose").onclick = () => $("#dlg").close();
  $("#dlg").addEventListener("click", e => { if (e.target === $("#dlg")) $("#dlg").close(); });
  $("#tabs").onclick = (e) => { const b = e.target.closest("[data-panel]"); if (b) setPanel(b.dataset.panel); };
  $("#panelHost").addEventListener("change", (e) => { const s = e.target.closest("[data-ui]"); if (s) { UI[s.dataset.ui] = isNaN(Number(s.value)) ? s.value : Number(s.value); saveUI(); renderPanel(); } });
  document.addEventListener("click", (e) => {
    const t = e.target;
    const o = t.closest("[data-open]"); if (o) { openItem(o.dataset.open); return; }
    const lf = t.closest("[data-logf]"); if (lf) { UI.logScope = lf.dataset.logf; saveUI(); renderLog(); return; }
    const a = t.closest("[data-act]"); if (a) {
      const k = a.dataset.act;
      if (k === "rules") openRules(); else if (k === "exportjsonl") exportJsonl(); else if (k === "exportcsv") exportCsv();
      else if (k === "clearlog") { if (confirm("Clear the event log stored in this browser?")) { LOG = []; LS.set("log2", LOG); renderLog(); } }
      else if (k === "clearsince") { UI.logSince = ""; saveUI(); setHash("/log"); renderLog(); }
      else if (k === "refeed") { const f = FEEDS[a.dataset.id]; if (f) { f.due = 0; tickFeeds(); toast({ scope: "sys", summary: "Refreshing " + f.name }); } }
      else if (k === "panel") { setPanel(a.dataset.id); scrollTo_("ctxSec"); }
      else if (k === "locate") { const it = ITEMS.get(a.dataset.key); focusItem(it); scrollTo_("mapSec"); }
      else if (k === "copylink") copyText(a.dataset.key ? location.href.split("#")[0] + "#/item/" + encodeURIComponent(a.dataset.key) : location.href.split("#")[0] + "#" + (a.dataset.hash || ""), "Link copied");
      else if (k === "copysnap") { const x = $("#snapTxt"); copyText(x.value, "Snapshot copied"); }
      else if (k === "share") { try { navigator.share({ title: "N.E.G. Mission HUD snapshot", text: $("#snapTxt").value }); } catch { /* ignore */ } }
      else if (k === "dlsnap") download(`neg-hud-snapshot-${stamp()}.txt`, $("#snapTxt").value, "text/plain");
      return;
    }
    if (t.closest("a, button, select, input, textarea, summary, details")) return;
    const hz = t.closest("[data-hazard]"); if (hz) { openHazard(hz.dataset.hazard); return; }
    const tl = t.closest(".tile[data-feed]"); if (tl) { openFeed(tl.dataset.feed); return; }
  });
  $("#healthStrip").addEventListener("click", (e) => { const b = e.target.closest("[data-group]"); if (!b) return; const g = HEALTH_GROUPS[b.dataset.group];
    if (g.lab) scrollTo_("sandbox"); else if (g.feeds[0]) openFeed(g.feeds[0] === "neo" ? "neo" : g.feeds[0]); else openHazard("tsunami"); });
  document.addEventListener("keydown", (e) => {
    if (e.target.matches("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-hazard], .tile[data-feed]")) { e.preventDefault(); e.target.click(); return; }
    const k = e.key.toLowerCase();
    if (k === "escape") { if ($("#dlg").open) $("#dlg").close(); else closeDrawer(); }
    else if (k === "r") refreshAll(); else if (k === "e") exportJsonl(); else if (k === "s") doSnapshot(); else if (k === "a") toggleAlerts();
    else if (k === "?") openHelp(); else if (k === "l") { location.hash = "#/log"; } else if (k === "m") { scrollTo_("mapSec"); }
    else if (k === "h") mapView("home"); else if (k === "w") mapView("world");
    else { const p = panels.find(x => x.key === k); if (p) { setPanel(p.id); scrollTo_("ctxSec"); } }
  });
  window.addEventListener("hashchange", route);
  const sync = () => { $("#offline").hidden = navigator.onLine; scheduleRender(); };
  window.addEventListener("online", () => { sync(); refreshAll(); }); window.addEventListener("offline", sync); sync();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { session.unread = 0; updateTitle(); Object.values(FEEDS).forEach(f => { if (Date.now() > f.due) f.due = 0; }); tickFeeds(); } });
  window.addEventListener("focus", () => { session.unread = 0; updateTitle(); });
}

/* ============================ 12. RENDER LOOP + BOOT ============================ */
let renderQueued = false;
function scheduleRender() { if (renderQueued) return; renderQueued = true; setTimeout(() => { renderQueued = false; renderAll(); }, 120); }
let sbSig = "";
function renderAll() {
  try {
    const H = computeHazards(), T = computeTiles(H), O = overallLevel(H, T), sb = trackSandbox();
    CUR = { H, T, O, sb };
    renderHeader(H, T, O, sb); renderBoard(H, O); renderTiles(T); renderHealth(); renderSandbox(sb); sbSig = sb.kind + (DATA.watcherFetchedAt ? DATA.watcherFetchedAt.getTime() : "");
    renderLog(); renderPanel(); renderMap(); sweepFeedStates();
    if (!routed && Object.values(FEEDS).filter(f => f.status !== "pending").length >= 6) { routed = true; route(); }
  } catch (e) { console.error("renderAll", e); $("#cards").innerHTML = `<div class="unavail">The HUD hit a bug while drawing: ${esc(e.message)}</div>`; }
}
function sandboxTick() {   // runs every second: the Watcher hard rule must react within seconds, not minutes
  const sb = trackSandbox(), sig = sb.kind + (DATA.watcherFetchedAt ? DATA.watcherFetchedAt.getTime() : "");
  CUR.sb = sb; renderHeaderSandbox(sb);
  if (sig !== sbSig) { sbSig = sig; renderSandbox(sb); renderHealth(); }
}
function renderHeaderSandbox(sb) {
  const sbx = $("#sandboxBox");
  if (sb.kind === "level") { sbx.className = "hbox sbox bs" + sb.level; $("#sandboxBadge").innerHTML = sBadge(sb.level, 40); $("#sandboxVal").textContent = `${S[sb.level].code} ${S[sb.level].word}`; }
  else { sbx.className = "hbox sbox stale"; $("#sandboxBadge").innerHTML = staleBadge(40); $("#sandboxVal").textContent = sb.word; }
}
function boot() {
  renderTabs(); renderAlertBtn(); renderLegend(); initMap(); bindUI(); updateTitle();
  logRow({ scope: "feed", kind: "system", hazard: "hud", summary: `HUD session started (${session.id}). Logging begins now; earlier history is not replayed.`, toast: false });
  renderClocks(); renderAll();
  setInterval(() => { renderClocks(); tickAges(); tickFeeds(); sandboxTick(); }, 1000);
  setInterval(renderAll, 15000);
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) navigator.serviceWorker.register("sw.js").catch(() => { /* optional */ });
  tickFeeds();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
