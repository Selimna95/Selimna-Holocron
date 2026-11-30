import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const core = await readFile(new URL("../modules/core.js", import.meta.url), "utf8");
const seigneur = await readFile(new URL("../modules/seigneur.js", import.meta.url), "utf8");

function extract(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `Could not locate ${start}`);
  return source.slice(from, to);
}

const factionSource =
  extract(core, "const V176_FACTION_RULES =", "\nfunction buildRosterOwnerResolver") +
  "\nfunction compactKey(v){ return String(v??'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,''); }" +
  extract(core, "function factionsForCharacter(c){", "\nfunction buildFactionMap");
const factionSandbox = {};
vm.runInNewContext(factionSource + "\nthis.factionsForCharacter=factionsForCharacter;", factionSandbox);
const factionsFor = factionSandbox.factionsForCharacter;

const kylo = factionsFor({ baseId: "KYLOREN", name: "Kylo Ren" });
assert.ok(kylo.includes("First Order"));
assert.ok(!kylo.includes("Sith"), "Kylo Ren must not be classified as Sith");

const sakura = factionsFor({ baseId: "SAKURA", name: "Sakura" });
assert.ok(!sakura.includes("Sith"), "Unknown Sakura alias must not create Sith membership");

const ewokScout = factionsFor({ baseId: "EWOKSCOUT", name: "Ewok Scout" });
assert.ok(ewokScout.includes("Ewok"));
assert.ok(!ewokScout.includes("Scoundrel"));

const scoutTrooper = factionsFor({ baseId: "SCOUTTROOPER_V3", name: "Scout Trooper" });
assert.ok(scoutTrooper.includes("Imperial Trooper"));
assert.ok(!scoutTrooper.includes("Ewok"));
assert.ok(!scoutTrooper.includes("Scoundrel"));

const compositionSource = extract(core, "function kyberSetComposition(value){", "\nfunction kyberPageHasNoReference");
const compact = "function compactKey(v){ return String(v??'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,''); }";
const summarySource = extract(core, "function optimizerRecommendationSummary(profile){", "\nfunction optimizerSlotKey");
const summarySandbox = {};
vm.runInNewContext(compositionSource + "\n" + summarySource + "\nthis.optimizerRecommendationSummary=optimizerRecommendationSummary;", summarySandbox);
const recommendation = summarySandbox.optimizerRecommendationSummary({
  sets: [
    { name: "Health", count: 6, weight: 0.9017 },
    { name: "Double Health", count: 4, weight: 0.0115 }
  ]
});
assert.ok(recommendation.sets.some(item => item.label === "Health ×4"));
assert.ok(!recommendation.sets.some(item => item.label === "Double Health"));

const distSource = extract(seigneur, "function forgeKyberSetDistribution(profile){", "\nfunction forgeKyberSetRules");
const rulesSource = extract(seigneur, "function forgeKyberSetRules(profile){", "\nfunction forgeModSetConformity");
const conformitySource = extract(seigneur, "function forgeModSetConformity(mod,profile){", "\nfunction forgeModPrimaryConformity");
const setSandbox = {
  compactKey: value => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, ""),
  kyberSetComposition: value => summarySandbox.kyberSetComposition(value),
  window: { HolocronModEngine: { canonicalSetFromMod: mod => String(mod.set_name || '').toUpperCase(), canonicalSet: value => String(value || "").toUpperCase() } }
};
vm.runInNewContext(distSource + "\n" + rulesSource + "\n" + conformitySource + "\nthis.forgeKyberSetDistribution=forgeKyberSetDistribution; this.forgeModSetConformity=forgeModSetConformity;", setSandbox);
const profile = { sets: [
  { name: "Health", count: 6, weight: 0.9017 },
  { name: "Double Health", count: 4, weight: 0.0115 }
] };
const distribution = setSandbox.forgeKyberSetDistribution(profile);
assert.equal(distribution.length, 1, "Double Health must fold into the Health set");
assert.equal(distribution[0].name, "Health");
assert.ok(Math.abs(distribution[0].weight - 0.9132) < 1e-9);
assert.equal(setSandbox.forgeModSetConformity({ set_name: "Health" }, profile).ok, true);
assert.equal(setSandbox.forgeModSetConformity({ set_name: "Double Health" }, profile).ok, false);

console.log("Faction and Kyber reference integrity tests passed.");
