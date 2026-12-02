// Headless check.  Serve the package folder on :8799 (NOT 8765, that is the Watcher's port), then: node tools/test.js
// The real Watcher is not reachable from this box, so Watcher states are tested with a request interceptor
// that answers http://127.0.0.1:8765/status.json with a MOCK in the real schema. Those screenshots are named MOCKTEST-*.
const { chromium } = require("playwright-core");
const OUT = process.env.OUT || "/workspace/earth-sky-watch-hud/screenshots";
const BASE = process.env.BASE || "http://127.0.0.1:8799/";
const WAIT = Number(process.env.WAIT || 25000);
const nowEpoch = () => Date.now() / 1000;
function mockStatus(kind) {
  const iso = (e) => new Date(e * 1000).toISOString();
  const t = nowEpoch();
  const sig = (title, state = "ok", message = null) => ({ title, state, since: null, message, last_event: null });
  const b = { watcher: "NEG-Lab Watcher", version: "MOCK-1.0", mode: "read-only", pid: 4242, watcher_state: "running", heartbeat: iso(t), heartbeat_epoch: t, updated: iso(t), uptime_s: 1234, health: "ok",
    sandbox_level: { code: "S0", label: "PASS", reason: "all 8 signals ok (MOCK DATA)" },
    signals: { "1.tests": sig("Tests"), "2.integrity": sig("Integrity"), "3.refusals": sig("Refusals"), "4.wrongs": sig("Wrongs"), "5.gate": sig("Gate"), "6.drift": sig("Drift"), "7.shots": sig("Shots"), "8.crashes": sig("Crashes") },
    last_event: null, recent: [], triggered_test: null, baseline: { tests_total: 24, tests_pass: 24 },
    tests: { report: "MOCK_report.json", total: 24, clean_pass: 22, with_expected_warning: 2, fail: 0, failed_tests: [], new_warnings: {}, new_errors: {}, green: true },
    integrity: { ok: true, checked_at: iso(t), files: 31, changed: [] }, open_wrongs: [], pending_shots: {}, counts: { info: 5, low: 1, medium: 0, high: 0 }, latency_s: { n: 3, median: 0.8, max: 1.4 }, watched_files: 4, kill_file: "/MOCK/path/STOP" };
  if (kind === "wrong") {
    b.sandbox_level = { code: "S2", label: "WRONG", reason: "open tortoise wrong (MOCK DATA)", tag: "TRIGGERED TEST", catch_s: 0.742 };
    b.signals["4.wrongs"] = sig("Wrongs", "wrong", "MOCK wrong open");
    b.triggered_test = { label: "TRIGGERED TEST", reason: "MOCK TestReason", line_ts: iso(t - 1), detected: iso(t), catch_s: 0.742, cleared: null };
    b.last_event = { ts: iso(t), signal: "4.wrong", severity: "high", message: "MOCK TestReason: triggered wrong", line_ts: iso(t - 1), latency_s: 0.742 };
    b.open_wrongs = [{ tortoise: "Tortoise-3", reason: "MOCK wrong", for_s: 12 }];
  }
  if (kind === "stale") { b.heartbeat_epoch = t - 30; b.heartbeat = iso(t - 30); }          // status still answers, but the heartbeat is dead
  return b;
}
(async () => {
  const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
  const report = {};
  for (const [name, vp] of [["desktop", { width: 1440, height: 900 }], ["mobile", { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]]) {
    const ctx = await browser.newContext({ viewport: vp, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, deviceScaleFactor: vp.deviceScaleFactor || 1, timezoneId: "America/New_York", serviceWorkers: "allow", acceptDownloads: true });
    const page = await ctx.newPage();
    const errors = [], failed = [], csp = [];
    let mock = null;                                                     // null = Watcher unreachable
    page.on("console", m => { const x = m.text(); if (m.type() === "error") { errors.push(x.slice(0, 220)); if (/Content Security Policy/i.test(x)) csp.push(x.slice(0, 220)); } });
    page.on("pageerror", e => errors.push("PAGEERROR " + e.message));
    page.on("requestfailed", r => failed.push(r.url().slice(0, 100) + " " + ((r.failure() || {}).errorText || "")));
    await page.route("http://127.0.0.1:8765/**", route => {
      if (mock === null) return route.abort("connectionrefused");
      const body = mock === "frozen" ? FROZEN : mockStatus(mock);
      return route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
    });
    let FROZEN = null;
    await page.goto(BASE + "#/board", { waitUntil: "load" });
    await page.waitForTimeout(WAIT);
    const r = (report[name] = {});
    r.feeds = await page.evaluate(() => Object.values(FEEDS).map(f => ({ id: f.id, status: f.status, state: feedState(f), ms: f.latency && Math.round(f.latency), count: f.count, asOf: f.asOf && f.asOf.toISOString(), err: f.err })));
    r.overall = await page.evaluate(() => ({ level: CUR.O.level, why: CUR.O.why, hazards: CUR.H.map(h => [h.id, h.level, h.fresh]) }));
    r.sandboxNoWatcher = await page.evaluate(() => ({ box: document.getElementById("sandboxVal").textContent, kind: CUR.sb.kind }));
    r.errors = errors; r.csp = csp; r.failed = failed;
    const shot = async (file, sel) => { if (sel) { await page.locator(sel).first().scrollIntoViewIfNeeded(); await page.locator(sel).first().screenshot({ path: `${OUT}/${name}-${file}.png` }); } else await page.screenshot({ path: `${OUT}/${name}-${file}.png` }); };
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot("01-top");
    await page.screenshot({ path: `${OUT}/${name}-02-fullpage.png`, fullPage: true });
    for (const [f, s] of [["board", "#board"], ["sandbox-offline", "#sandbox"], ["tiles", "#tilesSec"], ["health", "#healthSec"], ["legend", "#legendSec"], ["log", "#logSec"], ["map", "#mapSec"]]) await shot(f, s);
    for (const id of ["quakes", "space", "volcano", "wx", "world", "outbreaks", "conflict", "local"]) { await page.evaluate(i => setPanel(i, true), id); await page.waitForTimeout(250); await shot("panel-" + id, "#ctxSec"); }
    // detail drawer from a quake row, and from a tile
    await page.evaluate(() => setPanel("quakes")); await page.waitForTimeout(300);
    if (await page.locator("#panelHost .row").count()) { await page.locator("#panelHost .row").first().click(); await page.waitForTimeout(400);
      r.drawerOpen = await page.evaluate(() => !document.getElementById("drawer").hidden); r.hashAfterOpen = await page.evaluate(() => location.hash); await page.screenshot({ path: `${OUT}/${name}-drawer-quake.png` }); await page.keyboard.press("Escape"); }
    await page.evaluate(() => { location.hash = "#/feed/kp"; }); await page.waitForTimeout(400);
    r.feedDeepLink = await page.evaluate(() => ({ open: !document.getElementById("drawer").hidden, title: document.getElementById("drawerTitle").textContent }));
    await page.screenshot({ path: `${OUT}/${name}-drawer-feed-kp.png` }); await page.keyboard.press("Escape");
    await page.evaluate(() => { location.hash = "#/hazard/quakes"; }); await page.waitForTimeout(400);
    r.hazardDeepLink = await page.evaluate(() => ({ open: !document.getElementById("drawer").hidden, title: document.getElementById("drawerTitle").textContent }));
    await page.keyboard.press("Escape");
    await page.evaluate(() => { location.hash = "#/map?lat=42.18&lon=-72.34&z=8"; }); await page.waitForTimeout(500);
    r.mapDeepLink = await page.evaluate(() => map && { c: map.getCenter(), z: map.getZoom() });
    await page.evaluate(() => { location.hash = "#/log?scope=sandbox&since=2020-01-01T00:00:00Z"; }); await page.waitForTimeout(300);
    r.logDeepLink = await page.evaluate(() => ({ scope: UI.logScope, since: UI.logSince }));
    await page.evaluate(() => { location.hash = "#/log"; });
    await page.evaluate(() => openRules()); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/${name}-rules-drawer.png` }); await page.keyboard.press("Escape");
    // keyboard shortcuts
    await page.keyboard.press("3"); r.kbPanel = await page.evaluate(() => ACTIVE);
    await page.keyboard.press("?"); r.helpOpen = await page.evaluate(() => document.getElementById("dlg").open); await page.keyboard.press("Escape");
    // ---- Watcher states (MOCK) ----
    const states = {};
    for (const [label, kind, wait] of [["live-pass", "pass", 4500], ["triggered-wrong", "wrong", 4500]]) {
      mock = kind; await page.waitForTimeout(wait); await page.evaluate(() => window.scrollTo(0, 0));
      states[label] = await page.evaluate(() => ({ box: document.getElementById("sandboxVal").textContent, kind: CUR.sb.kind, text: document.getElementById("sbBody").innerText.slice(0, 260) }));
      await page.locator("#sandbox").scrollIntoViewIfNeeded(); await page.locator("#sandbox").screenshot({ path: `${OUT}/${name}-MOCKTEST-sandbox-${label}.png` });
      if (name === "desktop" || label === "live-pass") { await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: `${OUT}/${name}-MOCKTEST-top-${label}.png` }); }
    }
    // heartbeat goes stale while the endpoint still answers -> must be OFFLINE
    FROZEN = mockStatus("pass"); mock = "frozen"; await page.waitForTimeout(9000);
    states["frozen-heartbeat"] = await page.evaluate(() => ({ box: document.getElementById("sandboxVal").textContent, kind: CUR.sb.kind, hasGreenBadge: !!document.querySelector("#sandboxBox.bs0") }));
    // endpoint dies -> OFFLINE and nothing from the last status
    mock = "pass"; await page.waitForTimeout(3500); mock = null; await page.waitForTimeout(9000);
    states["unreachable-after-live"] = await page.evaluate(() => ({ box: document.getElementById("sandboxVal").textContent, kind: CUR.sb.kind, hasGreenBadge: !!document.querySelector("#sandboxBox.bs0"), body: document.getElementById("sbBody").innerText.slice(0, 200), watcherData: DATA.watcher }));
    await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: `${OUT}/${name}-MOCKTEST-top-offline-after-live.png` });
    r.watcherStates = states;
    r.sandboxLogRows = await page.evaluate(() => LOG.filter(x => x.scope === "sandbox").map(x => ({ from: x.level_from, to: x.level_to, test: x.test, s: x.summary.slice(0, 80) })));
    if (name === "desktop") {
      await page.evaluate(() => { location.hash = "#/log?scope=sandbox"; }); await page.waitForTimeout(400); await page.locator("#logSec").scrollIntoViewIfNeeded(); await page.locator("#logSec").screenshot({ path: `${OUT}/${name}-MOCKTEST-log-sandbox.png` });
      // exports
      const [dj] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => exportJsonl())]);
      r.jsonl = { name: dj.suggestedFilename(), first: require("fs").readFileSync(await dj.path(), "utf8").split("\n").filter(Boolean).slice(-1)[0] };
      const [dc] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => exportCsv())]);
      r.csv = { name: dc.suggestedFilename(), head: require("fs").readFileSync(await dc.path(), "utf8").split("\n").slice(0, 3) };
      await page.evaluate(() => doSnapshot()); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/${name}-snapshot.png` });
      r.snapshotHead = await page.evaluate(() => snapshotText().split("\n").slice(0, 14).join("\n")); await page.keyboard.press("Escape");
      // PWA
      r.serviceWorker = await page.evaluate(async () => { const g = await navigator.serviceWorker.getRegistration(); return !!g; });
      r.manifest = await page.evaluate(async () => { const m = await (await fetch("manifest.webmanifest")).json(); return { name: m.name, icons: m.icons.length, shortcuts: m.shortcuts && m.shortcuts.length }; });
      // stale look: take the whole page offline
      await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event("offline"))); await page.waitForTimeout(1800); await page.evaluate(() => window.scrollTo(0, 0));
      r.offline = await page.evaluate(() => ({ banner: !document.getElementById("offline").hidden, overall: document.getElementById("worldVal").textContent }));
      await page.screenshot({ path: `${OUT}/desktop-OFFLINE-top.png` });
      await ctx.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event("online")));
    } else {
      await page.evaluate(() => { location.hash = "#/board"; window.scrollTo(0, 0); });
    }
    await ctx.close();
  }
  console.log(JSON.stringify(report, null, 1));
  await browser.close();
})();
