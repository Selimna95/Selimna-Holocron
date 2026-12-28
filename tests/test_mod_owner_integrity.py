"""Regression checks for exact mod ownership and Acolyte donor eligibility."""
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class ModOwnerIntegrityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.core = (ROOT / "modules/core.js").read_text(encoding="utf-8")
        cls.index = (ROOT / "index.html").read_text(encoding="utf-8")
        cls.adapter = (ROOT / "interface-adapter.js").read_text(encoding="utf-8")
        cls.disciple = (ROOT / "modules/disciple.js").read_text(encoding="utf-8")
        cls.acolyte = (ROOT / "modules/acolyte.js").read_text(encoding="utf-8")
        cls.seigneur = (ROOT / "modules/seigneur.js").read_text(encoding="utf-8")
        cls.seigneur_impact = (ROOT / "modules/seigneur-impact.js").read_text(encoding="utf-8")

    def test_core_indexes_mod_owners_once_and_keeps_base_id_identity(self):
        start = self.core.index("function getCharacterModsIndex(){")
        end = self.core.index("\nfunction getCharacterMods(c)", start)
        body = self.core[start:end]
        self.assertIn("baseIdOwners", body)
        self.assertIn("uniqueOwners", body)
        self.assertIn("rawOwners", body)
        self.assertIn("rawOwners.size>1", body)
        self.assertIn("rawOwners.size===1", body)
        self.assertIn("characterModsIndexCache", body)
        lookup_start = self.core.index("function getCharacterMods(c){")
        lookup_end = self.core.index("\nfunction modSpeedMetrics(m)", lookup_start)
        lookup = self.core[lookup_start:lookup_end]
        self.assertIn("getCharacterModsIndex().get(characterKey(c))", lookup)

    def test_disciple_resolves_exact_owner_without_partial_matches(self):
        start = self.disciple.index("function reallocationSourceRows(selected){")
        end = self.disciple.index("\nfunction renderReallocationResults()", start)
        body = self.disciple[start:end]
        self.assertIn("resolveModOwnerKey(m,ownerResolver)", body)
        self.assertIn("buildRosterOwnerResolver(rosterCharacters)", body)
        self.assertNotIn("owner.includes(", body)
        self.assertNotIn("k.includes(owner)", body)

    def test_acolyte_only_uses_incomplete_or_weak_non_gl_donors(self):
        start = self.acolyte.index("const donorStatuses=")
        end = self.acolyte.index("const modIdentity=", start)
        body = self.acolyte[start:end]
        self.assertIn("'INCOMPLETS'", body)
        self.assertIn("'TRÈS FAIBLES'", body)
        self.assertIn("'FAIBLES'", body)
        self.assertIn("!unit.isGL", body)
        self.assertNotIn("donorPool.slice(0,donorCount)", body)

    def test_active_mod_engines_wire_the_speed_safety_gate(self):
        self.assertIn("holocronAcolyteTransferPreservesSpeed(currentMod,donorMod,r.mods)", self.acolyte)
        self.assertIn("discipleSpeedSafeCandidates(selected,sourceRows,secondaryKey)", self.disciple)
        self.assertIn("forgeCandidatePreservesSpeed(character,profile,equipped,current,m)", self.seigneur)

    def test_disciple_selection_uses_the_same_base_id_first_resolver(self):
        self.assertIn("resolveModOwnerKey(mod)", self.disciple)
        self.assertIn("resolveModOwnerKey(m,ownerResolver)", self.disciple)
        self.assertIn("ownerKey===selectedOwnerKey", self.disciple)

    def test_seigneur_six_mod_builds_keep_target_speed_and_report_roster_impact(self):
        self.assertIn("safeBuilds=builds.filter(row=>forgeBuildPreservesSpeed", self.seigneur)
        self.assertIn("currentTargetMods);", self.seigneur)
        self.assertIn("forgeBuildPreservesSpeed(character,profile,currentTargetMods", self.seigneur)
        self.assertIn("function forgeBuildPreservesSpeed", self.seigneur_impact)
        self.assertIn("function forgeBuildGlobalImpact", self.seigneur_impact)
        self.assertIn("statusWorsened", self.seigneur_impact)
        self.assertIn("priorityGap", self.seigneur_impact)
        self.assertIn("BILAN GLOBAL DU TRANSFERT", self.seigneur_impact)

    def test_galactic_legend_registry_is_defined_once_and_shared(self):
        self.assertEqual(self.core.count("const HOLOCRON_GALACTIC_LEGENDS = new Set(["), 1)
        self.assertIn("window.HOLOCRON_GALACTIC_LEGENDS=HOLOCRON_GALACTIC_LEGENDS", self.core)
        self.assertIn("const KNOWN_GALACTIC_LEGEND_IDS=window.HOLOCRON_GALACTIC_LEGENDS;", self.seigneur)
        self.assertNotIn("JEDIMASTERKENOBI','GRANDMASTERLUKE','SITHPALPATINE", self.seigneur)
        self.assertNotIn('src="modules/core.js', self.index)
        self.assertNotIn('src="modules/seigneur.js', self.index)
        mod_engine_script = self.adapter.index("'modules/mod-engine.js?")
        search_index_script = self.adapter.index("'modules/search-index.js?")
        faction_catalog_script = self.adapter.index("'modules/faction-catalog.js?")
        core_script = self.adapter.index("'modules/core.js?")
        seigneur_script = self.adapter.index("'modules/seigneur.js?")
        impact_script = self.adapter.index("'modules/seigneur-impact.js?")
        visionnaire_script = self.adapter.index("'modules/visionnaire.js?")
        runtime_script = self.adapter.index("'modules/runtime.js?")
        self.assertLess(mod_engine_script, search_index_script)
        self.assertLess(search_index_script, faction_catalog_script)
        self.assertLess(faction_catalog_script, core_script)
        self.assertLess(seigneur_script, impact_script)
        self.assertLess(impact_script, visionnaire_script)
        self.assertLess(visionnaire_script, runtime_script)
        self.assertIn("SYNC_SCRIPT_ASSETS.reduce(", self.adapter)
        self.assertIn("for(const src of APP_SCRIPT_ASSETS) await loadScript(src)", self.adapter)
        self.assertIn("await ensureSyncAssets()", self.adapter)
        self.assertIn("await ensureAppAssets()", self.adapter)

    def test_speed_set_bonus_is_counted_when_base_speed_is_known(self):
        self.assertIn("beforeProjection.baseSpeed<=0&&beforeProjection.hasFourPieceSpeedSet", self.seigneur)
        self.assertIn("afterProjection.total+1e-9>=beforeProjection.total", self.seigneur)


if __name__ == "__main__":
    unittest.main()
