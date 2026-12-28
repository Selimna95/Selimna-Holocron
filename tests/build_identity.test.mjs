import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../modules/build-identity.js", import.meta.url), "utf8");
const sha = "6613d9f26739b00455fe216a58849d166d4934f7";
const sandbox = {
  URL,
  document: {
    baseURI: "https://selimna95.github.io/Selimna-Holocron/",
    currentScript: { src: "https://selimna95.github.io/Selimna-Holocron/modules/build-identity.js?v=" + sha }
  }
};
vm.runInNewContext(source, sandbox, { filename: "modules/build-identity.js" });
const identity = sandbox.HolocronBuildIdentity;
assert.equal(identity.id, sha, "The build identity must come from the deployed helper script URL.");
assert.equal(identity.assetUrl("./python/optimizer_profiles.json"),
  "https://selimna95.github.io/Selimna-Holocron/python/optimizer_profiles.json?v=" + sha);
assert.equal(identity.assetUrl("./statCalcData/optimizer_profile_coverage.json?v=old", "https://example.test/"),
  "https://example.test/statCalcData/optimizer_profile_coverage.json?v=" + sha,
  "A stale v parameter must be replaced while preserving the resource path.");
assert.equal(identity.assetUrl("https://raw.githubusercontent.com/Selimna95/Selimna-Holocron/main/blue-gac/gac-catalog.json"),
  "https://raw.githubusercontent.com/Selimna95/Selimna-Holocron/main/blue-gac/gac-catalog.json?v=" + sha);

const devSandbox = { URL, document: { baseURI: "https://localhost/", currentScript: { src: "https://localhost/modules/build-identity.js" } } };
vm.runInNewContext(source, devSandbox);
assert.equal(devSandbox.HolocronBuildIdentity.id, "dev");
assert.equal(devSandbox.HolocronBuildIdentity.assetUrl("./data.json"), "https://localhost/data.json?v=dev");

const seigneur = await readFile(new URL("../modules/seigneur.js", import.meta.url), "utf8");
const blueGac = await readFile(new URL("../blue-gac/blue-gac.js", import.meta.url), "utf8");
const collector = await readFile(new URL("../tools/gac-collector.html", import.meta.url), "utf8");
assert.match(seigneur, /seigneurBuildAssetUrl/);
assert.doesNotMatch(seigneur, /\\?v=4\\.1\\.91-profile-coverage|\\?v=3\\.4\\.4-cache-sync/);
assert.match(blueGac, /buildAssetUrl\\(catalogSource\\)/);
assert.doesNotMatch(blueGac, /\\?v=4\\.1\\.3/);
assert.match(collector, /HolocronBuildIdentity\\?\.assetUrl/);
assert.doesNotMatch(collector, /gac-collector\\.js\\?v=1\\.2\\.0/);

console.log("Single build identity tests: OK");
