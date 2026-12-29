import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from publish_gac_snapshot import prepare_snapshot


class PublishGacSnapshotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.artifacts = self.root / "artifacts"
        self.artifacts.mkdir()

    def tearDown(self):
        self.temp.cleanup()

    def write(self, name, value):
        (self.artifacts / name).write_text(json.dumps(value), encoding="utf-8")

    def test_unchanged_stale_usage_snapshot_is_not_republished(self):
        import json
        self.write("gac-usage.json", {
            "schemaVersion": 1,
            "sourceStatus": "stale",
            "updatedAt": "2026-11-06T12:15:23Z",
            "currentSeasons": {"5v5": 84, "3v3": 83},
            "coverage": [{"format": "5v5", "units": 8}],
            "seasons": [{"season": 84, "characters": {"Rey": {"uses": 120}}}],
            "fallbackReason": "HTTP 401",
        })
        (self.root / "gac-usage.json").write_text(json.dumps({
            "schemaVersion": 1,
            "sourceStatus": "stale",
            "updatedAt": "2026-11-06T12:15:23Z",
            "currentSeasons": {"5v5": 84, "3v3": 83},
            "coverage": [{"format": "5v5", "units": 8}],
            "seasons": [{"season": 84, "characters": {"Rey": {"uses": 120}}}],
            "fallbackReason": "previous error",
        }), encoding="utf-8")
        from publish_gac_snapshot import stale_usage_has_new_observations
        self.assertFalse(stale_usage_has_new_observations(self.artifacts, self.root))

    def test_fresh_usage_snapshot_is_eligible_for_publication(self):
        self.write("gac-usage.json", {
            "schemaVersion": 1,
            "sourceStatus": "observed",
            "updatedAt": "2026-12-29T09:00:00Z",
            "seasons": [{"season": 85, "characters": {"Rey": {"uses": 150}}}],
        })
        from publish_gac_snapshot import stale_usage_has_new_observations
        self.assertTrue(stale_usage_has_new_observations(self.artifacts, self.root))

    def test_usage_regenerates_public_js_from_validated_json(self):
        self.write("gac-usage.json", {
            "schemaVersion": 1,
            "sourceStatus": "observed",
            "seasons": [{"characters": {"DARTH_VADER": {"usage": 12}}}],
            "method": "private source detail",
        })
        files = prepare_snapshot("usage", self.artifacts, self.root)
        self.assertEqual(files, ["gac-usage.json", "gac-usage.js"])
        js = (self.root / "gac-usage.js").read_text(encoding="utf-8")
        self.assertIn("window.__SWGOH_GAC_USAGE__", js)
        self.assertNotIn("private source detail", js)

    def test_observed_empty_usage_is_rejected(self):
        self.write("gac-usage.json", {"schemaVersion": 1, "sourceStatus": "observed", "seasons": []})
        with self.assertRaises(RuntimeError):
            prepare_snapshot("usage", self.artifacts, self.root)

    def test_defense_catalogue_requires_complete_teams(self):
        self.write("gac-catalog.json", {
            "schemaVersion": 1,
            "teams": [{"members": ["A", "B", "C"]}],
        })
        files = prepare_snapshot("defense", self.artifacts, self.root)
        self.assertEqual(files, ["blue-gac/gac-catalog.json"])
        self.assertTrue((self.root / files[0]).is_file())

    def test_defense_catalogue_rejects_incomplete_teams(self):
        self.write("gac-catalog.json", {"schemaVersion": 1, "teams": [{"members": ["A", "B"]}]})
        with self.assertRaises(RuntimeError):
            prepare_snapshot("defense", self.artifacts, self.root)

    def test_official_snapshot_regenerates_js_only_after_full_coverage(self):
        self.write("gac-official-leaderboards.json", {
            "schemaVersion": 2,
            "status": "collected",
            "coverage": {"top50BoardsCollected": 25, "top50BoardsExpected": 25},
            "top50Boards": [{"entries": [{"playerId": "123"}]}],
        })
        files = prepare_snapshot("official", self.artifacts, self.root)
        self.assertEqual(files, ["gac-official-leaderboards.json", "gac-official-leaderboards.js"])
        js = (self.root / "gac-official-leaderboards.js").read_text(encoding="utf-8")
        self.assertIn("window.GAC_OFFICIAL_LEADERBOARDS", js)

    def test_official_snapshot_rejects_partial_coverage(self):
        self.write("gac-official-leaderboards.json", {
            "schemaVersion": 2,
            "status": "collected",
            "coverage": {"top50BoardsCollected": 24, "top50BoardsExpected": 25},
        })
        with self.assertRaises(RuntimeError):
            prepare_snapshot("official", self.artifacts, self.root)


if __name__ == "__main__":
    unittest.main()
