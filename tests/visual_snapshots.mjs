import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

const origin = "http://127.0.0.1:8765";
const output = "visual-snapshots";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: "chrome" });
const snapshots = [];

async function capture(viewport, name, page, pageId) {
  if (pageId) {
    await page.evaluate(id => showPage(id), pageId);
    await page.locator(`#${pageId}`).waitFor({ state: "visible" });
  }
  await page.evaluate(() => document.fonts?.ready.then(() => true));
  const metrics = await page.evaluate(({ name, pageId }) => {
    const rect = selector => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const box = node.getBoundingClientRect();
      return {
        x: Math.round(box.x), y: Math.round(box.y),
        width: Math.round(box.width), height: Math.round(box.height)
      };
    };
    const style = selector => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const css = getComputedStyle(node);
      return {
        display: css.display,
        color: css.color,
        backgroundColor: css.backgroundColor,
        borderColor: css.borderTopColor,
        fontFamily: css.fontFamily
      };
    };
    return {
      name, pageId, viewport: { width: innerWidth, height: innerHeight },
      body: style("body"),
      topbar: rect(".topbar"),
      sidebar: rect(".sidebar"),
      content: rect(".content"),
      page: pageId ? rect(`#${pageId}`) : rect("#holocronGate"),
      topbarStyle: style(".topbar")
    };
  }, { name, pageId });
  assert.ok(metrics.page?.width > 0 && metrics.page?.height > 0, `${name}: page must have visible geometry`);
  if (pageId) assert.notEqual(metrics.pageId, "not-a-page");
  await page.screenshot({
    path: `${output}/${viewport}-${name}.png`,
    fullPage: false,
    animations: "disabled"
  });
  snapshots.push(metrics);
}

try {
  for (const viewport of [
    { name: "desktop", width: 1440, height: 1000 },
    { name: "mobile", width: 390, height: 844 }
  ]) {
    const page = await browser.newPage({
      viewport: { width: viewport.width, height: viewport.height },
      reducedMotion: "reduce"
    });
    const pageErrors = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    await page.route("https://cdn.jsdelivr.net/pyodide/**", route =>
      route.fulfill({ status: 200, contentType: "text/javascript", body: "export async function loadPyodide(){return {FS:{writeFile(){}},runPython(){},globals:{set(){}},runPythonAsync:async()=>\"[]\"}}" })
    );
    const response = await page.goto(origin, { waitUntil: "domcontentloaded" });
    assert.equal(response?.status(), 200);
    await page.locator("#gateActivate").waitFor({ state: "visible" });
    await page.addStyleTag({
      content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}"
    });
    await page.evaluate(() => document.querySelector("#holocronGate")?.classList.add("intro-seen"));
    await capture(viewport.name, "portal", page, null);
    await page.evaluate(() => {
      document.querySelector("#templeScene").hidden = true;
      document.querySelector("#holocronChambers").hidden = false;
      document.querySelector("#holocronGate").classList.add("intro-seen");
    });
    await page.locator("#redHolocron").evaluate(button => button.click());
    await page.locator("#appShell").waitFor({ state: "visible" });
    await page.evaluate(() => showPage("dashboard"));
    await capture(viewport.name, "sanctuaire", page, "dashboard");
    await capture(viewport.name, "codex", page, "data");
    await capture(viewport.name, "seigneur", page, "mods-analysis");
    await capture(viewport.name, "visionnaire", page, "visionnaire");
    assert.deepEqual(pageErrors, [], `${viewport.name}: browser page errors`);
    await page.close();

    const bluePage = await browser.newPage({
      viewport: { width: viewport.width, height: viewport.height },
      reducedMotion: "reduce"
    });
    const blueErrors = [];
    bluePage.on("pageerror", error => blueErrors.push(error.message));
    const blueResponse = await bluePage.goto(`${origin}/blue-gac/index.html`, { waitUntil: "domcontentloaded" });
    assert.equal(blueResponse?.status(), 200, "The Salle du Conseil must return HTTP 200");
    await bluePage.addStyleTag({
      content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}"
    });
    await bluePage.evaluate(() => document.fonts?.ready.then(() => true));
    const blueMetrics = await bluePage.evaluate(() => {
      const body = document.body.getBoundingClientRect();
      const header = document.querySelector("header")?.getBoundingClientRect();
      return {
        name: "salle-du-conseil",
        viewport: { width: innerWidth, height: innerHeight },
        body: { width: Math.round(body.width), height: Math.round(body.height) },
        header: header ? { width: Math.round(header.width), height: Math.round(header.height) } : null,
        backgroundColor: getComputedStyle(document.body).backgroundColor
      };
    });
    assert.ok(blueMetrics.body.width > 0 && blueMetrics.body.height > 0, "The Salle du Conseil must have visible geometry");
    snapshots.push(blueMetrics);
    await bluePage.screenshot({
      path: `${output}/${viewport.name}-salle-du-conseil.png`,
      fullPage: false,
      animations: "disabled"
    });
    assert.deepEqual(blueErrors, [], `${viewport.name}: Salle du Conseil browser page errors`);
    await bluePage.close();
  }
  await writeFile(`${output}/layout-snapshots.json`, JSON.stringify(snapshots, null, 2) + "\n");
  console.log(`Captured ${snapshots.length} deterministic Holocron visual snapshots.`);
} finally {
  await browser.close();
}
