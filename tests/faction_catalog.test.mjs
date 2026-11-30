import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../modules/faction-catalog.js", import.meta.url), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const catalog = sandbox.window.HolocronFactionCatalog;
assert.ok(catalog, "Faction catalog must expose its browser API");

const pinnedData = {
  schemaVersion: 1,
  source: { repository: "swgoh-utils/gamedata", commit: "pinned-test-commit" },
  units: {
    KYLOREN: ["affiliation_firstorder"],
    DARTHSIDIOUS: ["profession_sith"],
    EWOKSCOUT: ["species_ewok"],
    SAKURA: []
  }
};
assert.deepEqual(Array.from(catalog.forCharacter({ baseId: "KYLOREN", name: "Kylo Ren" }, pinnedData)), ["First Order"]);
assert.deepEqual(Array.from(catalog.forCharacter({ baseId: "DARTHSIDIOUS", name: "Darth Sidious" }, pinnedData)), ["Sith"]);
assert.deepEqual(Array.from(catalog.forCharacter({ baseId: "EWOKSCOUT", name: "Ewok Scout" }, pinnedData)), ["Ewok"]);
assert.deepEqual(Array.from(catalog.forCharacter({ baseId: "SAKURA", name: "Sakura Sith" }, pinnedData)), []);
assert.deepEqual(Array.from(catalog.forCharacter({ baseId: "UNKNOWN", name: "Darth Unknown" }, pinnedData)), [],
  "Names and aliases must never infer faction membership");
assert.deepEqual(Array.from(catalog.forCharacter({ baseId: "KYLOREN" }, { ...pinnedData, source: null })), [],
  "Unpinned faction data must not be trusted");
assert.deepEqual(Array.from(catalog.forCharacter({ baseId: "KYLOREN" }, { ...pinnedData, schemaVersion: 2 })), [],
  "Unknown faction data schemas must not be trusted");

console.log("Pinned gameData faction catalog tests passed.");
