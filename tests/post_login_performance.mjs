import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const origin = process.env.HOLOCRON_ORIGIN || "http://127.0.0.1:8765";
const output = "performance-reports";
const attempts = 3;
await mkdir(output, { recursive: true });

const optimizerProfiles = JSON.parse(await readFile(
  new URL("../python/optimizer_profiles.json", import.meta.url),
  "utf8"
));
const gameData = JSON.parse(await readFile(
  new URL("../statCalcData/gameData.json", import.meta.url),
  "utf8"
));
const profileRows = Object.values(optimizerProfiles).filter(profile =>
  profile && profile.base_id && profile.name && Number(profile.level) > 0
);
assert.ok(profileRows.length >= 300,
  "The performance fixture must use at least 300 real character identities.");

const units = profileRows.map(profile => {
  const gearPieces = gameData.unitData?.[profile.base_id]?.gearLvl?.[profile.gear_level]?.gear;
  assert.ok(Array.isArray(gearPieces) && gearPieces.length === 6,
    "The Crinolo fixture must resolve six gear slots for " + profile.base_id);
  return {
    base_id: profile.base_id,
    name: profile.name,
    level: profile.level,
    rarity: profile.rarity,
    gear_level: profile.gear_level,
    relic_tier: profile.relic_tier,
    combat_type: 1,
    gear: gearPieces.map((base_id, index) => ({
      slot: index + 1,
      base_id,
      is_obtained: true
    }))
  };
});
const slotDefinitions = [
  { slot: 2, primary: "Offense", value: 5 },
  { slot: 3, primary: "Speed", value: 30 },
  { slot: 4, primary: "Defense", value: 5 },
  { slot: 5, primary: "Critical Damage", value: 36 },
  { slot: 6, primary: "Health", value: 5 },
  { slot: 7, primary: "Potency", value: 5 }
];
const mods = units.flatMap(unit => slotDefinitions.map(definition => ({
  id: "perf-" + unit.base_id + "-" + definition.slot,
  slot: definition.slot,
  level: 15,
  set: 4,
  pips: 6,
  primary_stat: { name: definition.primary, value: definition.value },
  secondary_stats: [
    { name: "Speed", value: 5 },
    { name: "Health", value: 100 },
    { name: "Protection", value: 100 },
    { name: "Tenacity", value: 2 }
  ],
  unit_equiped: unit.base_id
})));

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function runAttempt(browser, attempt) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce"
  });
  const page = await context.newPage();
  const pageErrors = [];
  const failedLocalAssets = [];
  const relayRequests = [];

  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("response", response => {
    const url = new URL(response.url());
    if (url.origin === new URL(origin).origin && /\.(?:css|js)$/.test(url.pathname) && response.status() >= 400) {
      failedLocalAssets.push({ path: url.pathname, status: response.status() });
    }
    if (url.hostname === "swgoh-optimizer-relay.lorg75017.workers.dev") {
      relayRequests.push({ path: url.searchParams.get("path"), status: response.status() });
    }
  });

  await page.addInitScript(() => {
    window.__holocronLongTasks = [];
    try {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          window.__holocronLongTasks.push({
            startTime: Math.round(entry.startTime),
            duration: Math.round(entry.duration)
          });
        }
      }).observe({ type: "longtask", buffered: true });
    } catch {}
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
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: {
          name: "Performance Fixture",
          galactic_power: 12000000,
          character_galactic_power: 10000000,
          ship_galactic_power: 2000000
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
    try {
      await page.waitForFunction(() => {
        const chambers = document.querySelector("#holocronChambers");
        const state = document.querySelector("#gateMessage")?.dataset.state;
        return Boolean(chambers && !chambers.hidden) || state === "error";
      }, null, { timeout: 180000 });
    } catch (error) {
      const diagnostic = await page.evaluate(() => ({
        gate: {
          state: document.querySelector("#gateMessage")?.dataset.state,
          message: document.querySelector("#gateMessage")?.textContent
        },
        log: document.querySelector("#log")?.textContent,
        characters: rosterCharacters?.length || 0,
        mods: mods?.length || 0,
        profileName: currentData?.name || null
      }));
      throw new Error("Profile synchronization timed out: " + JSON.stringify(diagnostic) + "; " + error.message);
    }
    const gateState = await page.locator("#gateMessage").evaluate(node => ({
      text: node.textContent,
      state: node.dataset.state
    }));
    assert.equal(await page.locator("#holocronChambers").isVisible(), true,
      "Profile synchronization must open the chambers: " + JSON.stringify({
        attempt, gateState, relayRequests, loadLog: await page.locator("#log").textContent()
      }));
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
      characters: units.length,
      ships: 0,
      mods: mods.length,
      gp: 12000000
    }, "The measured scenario must contain the full representative roster fixture");

    const cdp = await context.newCDPSession(page);
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.start");
    const sanctuaryStarted = Date.now();
    await page.locator("#redHolocron").click();
    await page.locator("#appShell").waitFor({ state: "visible", timeout: 30000 });
    const sanctuaryReadyMs = Date.now() - sanctuaryStarted;
    const cpuProfile = (await cdp.send("Profiler.stop")).profile;
    await cdp.detach();
    const cpuNodes = new Map(cpuProfile.nodes.map(node => [node.id, node]));
    const cpuTotals = new Map();
    cpuProfile.samples.forEach((nodeId, index) => {
      const node = cpuNodes.get(nodeId);
      if (!node) return;
      const frame = node.callFrame || {};
      const key = [frame.url || "", frame.functionName || "(anonymous)"].join("|");
      const previous = cpuTotals.get(key) || { url: frame.url || "", functionName: frame.functionName || "(anonymous)", microseconds: 0 };
      previous.microseconds += cpuProfile.timeDeltas?.[index] || 0;
      cpuTotals.set(key, previous);
    });
    const cpuHotspots = [...cpuTotals.values()]
      .sort((a, b) => b.microseconds - a.microseconds)
      .slice(0, 20)
      .map(item => ({
        url: item.url,
        functionName: item.functionName,
        selfTimeMs: Math.round(item.microseconds / 10) / 100
      }));

    await page.waitForFunction(() =>
      (document.querySelector("#log")?.textContent || "").includes("Profils Crinolo validés :"),
      null, { timeout: 180000 });
    const logText = await page.locator("#log").textContent();
    const profileMatch = logText.match(/Profils Crinolo validés\s*:\s*(\d+)\s*\/\s*(\d+)/i);
    const crinoloProfiles = profileMatch
      ? { applied: Number(profileMatch[1]), total: Number(profileMatch[2]) }
      : { applied: 0, total: 0 };
    assert.equal(crinoloProfiles.applied, units.length,
      "Every fixture character must receive a Crinolo profile: " + JSON.stringify(crinoloProfiles));
    assert.equal(crinoloProfiles.total, units.length,
      "The Crinolo batch must cover the complete fixture roster: " + JSON.stringify(crinoloProfiles));
    const profilePrecomputeMs = await page.evaluate(() => {
      const entries = performance.getEntriesByName("holocron-crinolo-precompute");
      return entries.length ? Math.round(entries[entries.length - 1].duration) : null;
    });
    assert.ok(profilePrecomputeMs !== null,
      "The background Crinolo batch must publish a measurable completion time.");

    await page.evaluate(() => document.fonts?.ready.then(() => true));
    const browserMetrics = await page.evaluate(() => {
      const resources = performance.getEntriesByType("resource");
      const relevant = resources.filter(entry =>
        /\.(?:css|js)(?:\?|$)/i.test(entry.name) &&
        (entry.name.startsWith(location.origin) || entry.name.includes("pyodide"))
      );
      const local = relevant.filter(entry => entry.name.startsWith(location.origin));
      const total = entries => entries.reduce((sum, entry) => sum + (entry.transferSize || 0), 0);
      const longTasks = window.__holocronLongTasks || [];
      return {
        resourceCount: relevant.length,
        localAssetCount: local.length,
        localTransferBytes: total(local),
        localDecodedBytes: local.reduce((sum, entry) => sum + (entry.decodedBodySize || 0), 0),
        localResources: local.map(entry => ({
          path: new URL(entry.name).pathname,
          durationMs: Math.round(entry.duration * 100) / 100,
          transferBytes: entry.transferSize || 0,
          decodedBytes: entry.decodedBodySize || 0
        })).sort((a, b) => b.decodedBytes - a.decodedBytes),
        longTasks,
        totalLongTaskMs: longTasks.reduce((sum, entry) => sum + entry.duration, 0),
        maxLongTaskMs: Math.max(0, ...longTasks.map(entry => entry.duration)),
        paint: performance.getEntriesByType("paint").map(entry => ({
          name: entry.name,
          startTimeMs: Math.round(entry.startTime)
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

    return {
      attempt,
      timingsMs: { portalReady: portalReadyMs, profileSync: profileSyncMs, sanctuaryReady: sanctuaryReadyMs, profilePrecompute: profilePrecomputeMs },
      syncedProfile,
      crinoloProfiles,
      browserMetrics,
      cpuHotspots,
      relayRequests,
      pageErrors,
      failedLocalAssets
    };
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({ headless: true, channel: "chrome" });
try {
  const runs = [];
  for (let attempt = 1; attempt <= attempts; attempt++) {
    runs.push(await runAttempt(browser, attempt));
  }
  const mediansMs = {
    portalReady: median(runs.map(run => run.timingsMs.portalReady)),
    profileSync: median(runs.map(run => run.timingsMs.profileSync)),
    sanctuaryReady: median(runs.map(run => run.timingsMs.sanctuaryReady)),
    profilePrecompute: median(runs.map(run => run.timingsMs.profilePrecompute))
  };
  const performanceBudget = {
    limits: {
      portalReadyMs: 350,
      profileSyncMs: 700,
      sanctuaryReadyMs: 450,
      profilePrecomputeMs: 200,
      medianMaxLongTaskMs: 300,
      localTransferBytes: 450000,
      localDecodedBytes: 1300000
    },
    observed: {
      medianMaxLongTaskMs: median(runs.map(run => run.browserMetrics.maxLongTaskMs)),
      medianLocalTransferBytes: median(runs.map(run => run.browserMetrics.localTransferBytes)),
      medianLocalDecodedBytes: median(runs.map(run => run.browserMetrics.localDecodedBytes))
    }
  };
  assert.ok(mediansMs.portalReady <= performanceBudget.limits.portalReadyMs,
    "Portal readiness exceeded its performance budget: " + JSON.stringify(mediansMs));
  assert.ok(mediansMs.profileSync <= performanceBudget.limits.profileSyncMs,
    "Profile synchronization exceeded its performance budget: " + JSON.stringify(mediansMs));
  assert.ok(mediansMs.sanctuaryReady <= performanceBudget.limits.sanctuaryReadyMs,
    "Sanctuary readiness exceeded its performance budget: " + JSON.stringify(mediansMs));
  assert.ok(mediansMs.profilePrecompute <= performanceBudget.limits.profilePrecomputeMs,
    "Crinolo precomputation exceeded its performance budget: " + JSON.stringify(mediansMs));
  assert.ok(performanceBudget.observed.medianMaxLongTaskMs <= performanceBudget.limits.medianMaxLongTaskMs,
    "Median long-task duration exceeded its performance budget: " + JSON.stringify(performanceBudget));
  assert.ok(performanceBudget.observed.medianLocalTransferBytes <= performanceBudget.limits.localTransferBytes,
    "Local asset transfer exceeded its performance budget: " + JSON.stringify(performanceBudget));
  assert.ok(performanceBudget.observed.medianLocalDecodedBytes <= performanceBudget.limits.localDecodedBytes,
    "Decoded local assets exceeded their performance budget: " + JSON.stringify(performanceBudget));
  const report = {
    scenario: "334 real optimizer-profile identities + six equipped mods each -> real sync and Crinolo batch -> red Holocron",
    generatedAt: new Date().toISOString(),
    viewport: { width: 1440, height: 1000 },
    attempts,
    fixture: {
      characters: units.length,
      mods: mods.length,
      optimizerProfileSource: "python/optimizer_profiles.json",
      crinoloProfileCoverage: runs.map(run => run.crinoloProfiles)
    },
    mediansMs,
    performanceBudget,
    runs
  };
  await writeFile(output + "/post-login-baseline.json", JSON.stringify(report, null, 2) + "\n");
  console.log("Post-login performance budgets passed:", JSON.stringify({ mediansMs, performanceBudget }, null, 2));
  console.log("Representative post-login performance baseline:", JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
