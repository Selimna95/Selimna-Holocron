import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { stampBuildAssets } from "../scripts/stamp-build-assets.mjs";

const sha = "b".repeat(40);
const root = await mkdtemp(path.join(os.tmpdir(), "holocron-build-stamp-"));
try {
  await mkdir(path.join(root, "modules"), { recursive: true });
  await writeFile(path.join(root, "modules", "build-identity.js"), "(function(){})()\n");
  await writeFile(path.join(root, "index.html"), [
    '<script src="modules/build-identity.js?v=old-build-id"></script>',
    '<link rel="stylesheet" href="app.css?v=old-css">',
    '<script src="modules/core.js?v=old-core"></script>',
    '<a href="https://example.test/page?v=remote">external</a>'
  ].join("\n"));
  await writeFile(path.join(root, "sw.js"), "const CACHE_NAME = 'holocron-static-__HOLOCRON_BUILD_ID__';\nconst ASSETS = ['./index.html?v=old-html'];");
  await writeFile(path.join(root, "modules", "worker.mjs"), 'import "./engine.mjs?v=old-engine";');
  await writeFile(path.join(root, "notes.txt"), "Documentation may mention holocron-static-__HOLOCRON_BUILD_ID__ without defining a cache.");

  const result = await stampBuildAssets(root, sha);
  assert.equal(result.buildId, sha);
  assert.equal(result.cacheName, "holocron-static-" + sha);
  assert.equal(result.versionedReferences, 5);

  const html = await readFile(path.join(root, "index.html"), "utf8");
  const sw = await readFile(path.join(root, "sw.js"), "utf8");
  const worker = await readFile(path.join(root, "modules", "worker.mjs"), "utf8");
  const notes = await readFile(path.join(root, "notes.txt"), "utf8");
  assert.equal(html.split("?v=").length - 1, 4);
  assert.equal(sw.split("?v=").length - 1, 1);
  assert.equal(worker.split("?v=").length - 1, 1);
  for (const content of [html, sw, worker]) assert.equal(content.includes(sha), true);
  assert.equal(html.includes("https://example.test/page?v=remote"), true);
  assert.equal(html.includes("app.css?v=" + sha), true);
  assert.equal(html.includes("modules/build-identity.js?v=" + sha), true);
  assert.equal(sw.includes("holocron-static-" + sha), true);
  assert.equal(worker.includes("engine.mjs?v=" + sha), true);
  assert.equal(notes.includes("holocron-static-__HOLOCRON_BUILD_ID__"), true);

  await assert.rejects(() => stampBuildAssets(root, "not-a-full-sha"), /SHA Git complet/);
  console.log("Build asset identity tests: OK");
} finally {
  await rm(root, { recursive: true, force: true });
}
