import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";

const origin = process.env.HOLOCRON_ORIGIN || "http://127.0.0.1:8765";
const output = "performance-reports";
await mkdir(output, { recursive: true });

const browser = await chromium.launch({ headless: true, channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 1000 },
  reducedMotion: "reduce"
});
const pageErrors = [];
const failedLocalAssets = [];
const relayRequests = [];

page.on("pageerror", error => pageErrors.push(error.message));
page.on("response", response => {
  const url = new URL(response.url());
  if (url.origin === new URL(origin).origin && /\\.(?:css|js)$/.test(url.pathname) && response.status() >= 400) {
    failedLocalAssets.push({ path: url.pathname, status: response.status() });
  }
  if (url.hostname === "swgoh-optimizer-relay.lorg75017.workers.dev") {
    relayRequests.push({ path: url.searchParams.get("path"), status: response.status() });
  }
});

await page.route("https://cdn.jsdelivr.net/pyodide/**", async route => {
  const url = route.request().url();
  if (url.endsWith(".mjs")) {
    await route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: 'const fakePyodide = { FS: { writeFile() {} }, runPython() {}, globals: { set() {} }, runPythonAsync: async () => "[]" }; export async function loadPyodide(){ return fakePyodide; }'
    });
  } else {
    await route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: 'window.loadPyodide = async () => ({ FS: { writeFile() {} }, runPython() {}, globals: { set() {} }, runPythonAsync: async () => "[]" });'
    });
  }
});

await page.route("**/swgoh-optimizer-relay.lorg75017.workers.dev/**", async route => {
  const url = new URL(route.request().url());
  if (url.searchParams.get("path") !== "api-profile") {
    await route.fulfill({ status: 502, contentType: "text/plain", body: "unexpected relay path" });
    return;
  }
  const units = [{
    base_id: "TESTCHAR",
    name: "Test Character",
    level: 85,
    rarity: 7,
    gear_level: 13,
    combat_type: 1
  }];
  const mods = [2, 3, 4, 5, 6, 7].map((slot, index) => ({
    id: "perf-mod-" + index,
    slot,
    level: 15,
    set: 4,
    pips: 5,
    primary_stat: { name: "Offense", value: 5 },
    secondary_stats: [{ name: "Speed", value: 5 }],
    unit_equiped: "TESTCHAR"
  }));
  await route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      data: {
        name: "Performance Fixture",
        galactic_power: 12345,
        character_galactic_power: 10000,
        ship_galactic_power: 2345
      },
      units,
      mods
    })
  });
});
await page.route("https://swgoh.gg/**", route =>
  route.fulfill({ status: 502, contentType: "text/plain", body: "upstream unavailable" })
);

try {
  const navigationStarted = Date.now();
  const response = await page.goto(origin, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200, "Portal must return HTTP 200");
  await page.locator("#gateActivate").waitFor({ state: "visible" });
  const portalReadyMs = Date.now() - navigationStarted;

  await page.locator("#gateAllyCode").fill("123456789");
  const syncStarted = Date.now();
  await page.locator("#gateActivate").click();
  await page.waitForFunction(() => {
    const chambers = document.querySelector("#holocronChambers");
    const state = document.querySelector("#gateMessage")?.dataset.state;
    return Boolean(chambers && !chambers.hidden) || state === "error";
  }, null, { timeout: 30000 });
  const gateState = await page.locator("#gateMessage").evaluate(node => ({ text: node.textContent, state: node.dataset.state }));
  assert.equal(await page.locator("#holocronChambers").isVisible(), true,
    "Profile synchronization must open the chambers: " + JSON.stringify({ gateState, relayRequests, loadLog: await page.locator("#log").textContent() }));
  const profileSyncMs = Date.now() - syncStarted;

  const syncedProfile = await page.evaluate(() => ({
    name: currentData?.name,
    characters: rosterCharacters?.length || 0,
    ships: rosterShips?.length || 0,
    mods: mods?.length || 0,
    gp: accountGalacticPower?.total || 0
  }));
  assert.deepEqual(syncedProfile, {
    name: "Performance Fixture",
    characters: 1,
    ships: 0,
    mods: 6,
    gp: 12345
  }, "The measured scenario must contain a complete synchronized fixture");

  const sanctuaryStarted = Date.now();
  await page.locator("#redHolocron").click();
  await page.locator("#appShell").waitFor({ state: "visible", timeout: 30000 });
  const sanctuaryReadyMs = Date.now() - sanctuaryStarted;

  await page.evaluate(() => document.fonts?.ready.then(() => true));
  const browserMetrics = await page.evaluate(() => {
    const resources = performance.getEntriesByType("resource");
    const relevant = resources.filter(entry =>
      /\\.(?:css|js)(?:\\?|$)/i.test(entry.name) &&
      (entry.name.startsWith(location.origin) || entry.name.includes("pyodide"))
    );
    const local = relevant.filter(entry => entry.name.startsWith(location.origin));
    const total = entries => entries.reduce((sum, entry) => sum + (entry.transferSize || 0), 0);
    return {
      resourceCount: relevant.length,
      localAssetCount: local.length,
      localTransferBytes: total(local),
      localResources: local.map(entry => ({
        path: new URL(entry.name).pathname,
        durationMs: Math.round(entry.duration * 100) / 100,
        transferBytes: entry.transferSize || 0,
        decodedBytes: entry.decodedBodySize || 0
      })),
      appShellVisible: Boolean(document.querySelector("#appShell")?.getClientRects().length),
      dashboardVisible: Boolean(document.querySelector("#dashboard")?.getClientRects().length)
    };
  });

  assert.equal(browserMetrics.appShellVisible, true, "Sanctuary shell must be visible after its assets load");
  assert.deepEqual(pageErrors, [], "No uncaught browser errors are allowed");
  assert.deepEqual(failedLocalAssets, [], "No local CSS/JS asset may fail to load");
  assert.ok(relayRequests.some(item => item.path === "api-profile" && item.status === 200),
    "The real profile synchronization path must be exercised");

  const report = {
    scenario: "synthetic Ally Code profile -> real sync pipeline -> red Holocron",
    generatedAt: new Date().toISOString(),
    viewport: { width: 1440, height: 1000 },
    timingsMs: { portalReady: portalReadyMs, profileSync: profileSyncMs, sanctuaryReady: sanctuaryReadyMs },
    syncedProfile,
    browserMetrics,
    relayRequests,
    pageErrors,
    failedLocalAssets
  };
  await writeFile(output + "/post-login-baseline.json", JSON.stringify(report, null, 2) + "\n");
  console.log("Post-login performance baseline:", JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
