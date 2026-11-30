import assert from "node:assert/strict";
import { loadCrinoloGameData, validateCrinoloGameData } from "../modules/crinolo-game-data.mjs";

const validData = {
  unitData: { TEST_UNIT: {} },
  gearData: { TEST_GEAR: {} },
  relicData: { TEST_RELIC: {} },
};

let installed = null;
const loaded = await loadCrinoloGameData("/statCalcData/gameData.json", {
  fetchImpl: async (url, options) => {
    assert.equal(url, "/statCalcData/gameData.json");
    assert.deepEqual(options, { cache: "force-cache" });
    return { ok: true, json: async () => validData };
  },
  setGameData: value => { installed = value; },
});
assert.equal(loaded, validData);
assert.equal(installed, validData);

await assert.rejects(
  loadCrinoloGameData("/statCalcData/gameData.json", {
    fetchImpl: async () => ({ ok: false, status: 404 }),
    setGameData: () => assert.fail("Aucune donnée ne doit être installée"),
  }),
  /gameData\.json inaccessible \(HTTP 404\)/
);

await assert.rejects(
  loadCrinoloGameData("/statCalcData/gameData.json", {
    fetchImpl: async () => ({ ok: true, json: async () => { throw new SyntaxError("bad JSON"); } }),
    setGameData: () => assert.fail("Aucune donnée ne doit être installée"),
  }),
  /JSON valide/
);

for (const invalid of [
  null,
  {},
  { ...validData, unitData: {} },
  { ...validData, gearData: [] },
  { ...validData, relicData: null },
]) {
  assert.throws(() => validateCrinoloGameData(invalid));
  await assert.rejects(
    loadCrinoloGameData("/statCalcData/gameData.json", {
      fetchImpl: async () => ({ ok: true, json: async () => invalid }),
      setGameData: () => assert.fail("Un gameData invalide ne doit pas être installé"),
    }),
    /Données de jeu Crinolo indisponibles/
  );
}

console.log("Crinolo gameData loader: chargement valide, 404, JSON invalide et structures absentes/vides vérifiés.");
