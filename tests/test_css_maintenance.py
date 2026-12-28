"""Guardrails for incremental CSS cleanup.

Repeated selectors are not automatically defects: responsive media queries and
keyframes legitimately repeat them. This baseline prevents accidental growth
while the visual cascade is being refactored with browser coverage.
"""
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]
BASELINE_EXTRA_SELECTOR_BLOCKS = {
    "app.css": 585,  # recalculated after removing five superseded mod-tier color rules
    "holocron-system.css": 239,
    "visionnaire.css": 4,
}


def repeated_selector_extras(css: str) -> int:
    blocks = re.findall(r"([^{}]+)\{[^{}]*\}", css, re.S)
    selectors = []
    for raw in blocks:
        selector = re.sub(r"/\*[\s\S]*?\*/", "", raw).strip()
        if selector and not selector.startswith("@") and len(selector) < 250:
            selectors.append(selector)
    counts = {}
    for selector in selectors:
        counts[selector] = counts.get(selector, 0) + 1
    return sum(max(0, count - 1) for count in counts.values())


class CssMaintenanceTests(unittest.TestCase):
    def test_stylesheets_keep_the_intended_cascade_order(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        adapter = (ROOT / "interface-adapter.js").read_text(encoding="utf-8")
        initial_head = html.split("<noscript>", 1)[0]
        for name in ["app.css", "visionnaire.css", "holocron-system.css", "entrance.css"]:
            self.assertNotIn(f'href="{name}?', initial_head)
        self.assertIn("const STYLE_ORDER=['app.css','visionnaire.css','holocron-system.css','entrance.css']", adapter)
        self.assertIn("'app.css?v=4.1.4-defense-percent-diagnostics'", adapter)
        self.assertIn("'visionnaire.css?v=4.1.61-kyber-refresh'", adapter)
        self.assertIn("'holocron-system.css?v=4.0.0-disciple-clarity'", adapter)
        self.assertIn("'entrance.css?v=4.0.46-crawl-restart'", adapter)
        self.assertIn("function ensureChambersStyles()", adapter)
        self.assertIn("function ensureAppAssets()", adapter)
        self.assertIn("'modules/search-index.js?v=1.0.0-incremental-prefix-cache'", adapter)
        self.assertIn("'modules/faction-catalog.js?v=1.0.0-gamedata-factions'", adapter)
        self.assertIn("async function showApp()", adapter)
        self.assertNotIn("holocron-static.css", html)

    def test_intro_crawl_does_not_hide_the_initial_portal_title(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        critical = html.split('<style id="portal-critical">', 1)[1].split("</style>", 1)[0]
        brand_rule = next((line.split("{", 1)[1].rsplit("}", 1)[0]
                           for line in critical.splitlines()
                           if "#holocronGate .gate-brand strong{" in line), None)
        crawl_rule = next((line.split("{", 1)[1].rsplit("}", 1)[0]
                           for line in critical.splitlines()
                           if "#holocronGate .temple-crawl-copy{" in line), None)
        self.assertIsNotNone(brand_rule, "The portal title must remain in critical CSS.")
        self.assertIsNotNone(crawl_rule, "The decorative crawl must remain in critical CSS.")
        self.assertNotIn("animation", brand_rule)
        self.assertNotIn("opacity:0", brand_rule)
        self.assertNotIn("visibility:hidden", brand_rule)
        self.assertIn("animation:templeCrawlDepth 1.4s cubic-bezier(.38,0,.68,.25) forwards", crawl_rule)
        entrance = (ROOT / "entrance.css").read_text(encoding="utf-8")
        self.assertIn("animation:templeCrawlDepth 1.4s cubic-bezier(.38,0,.68,.25) forwards", entrance)
        self.assertIn("animation:templeCrawlDepth 1.4s cubic-bezier(.38,0,.68,.25) both!important", entrance)
        self.assertNotIn("animation-duration:18s!important", entrance)
        self.assertIn("@media(prefers-reduced-motion:reduce)", critical)

    def test_static_chamber_overrides_are_consolidated_after_entrance_rules(self):
        entrance = (ROOT / "entrance.css").read_text(encoding="utf-8")
        self.assertIn("Static Holocron chamber presentation", entrance)
        self.assertIn("#holocronChambers {", entrance)
        self.assertIn("animation: none !important", entrance)
        self.assertFalse((ROOT / "holocron-static.css").exists())

    def test_sanctuary_modules_are_loaded_on_demand_in_dependency_order(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        adapter = (ROOT / "interface-adapter.js").read_text(encoding="utf-8")
        modules = [
            "acolyte.js", "disciple.js", "seigneur.js",
            "seigneur-impact.js", "visionnaire.js", "runtime.js",
        ]
        for module in modules:
            with self.subTest(module=module):
                self.assertNotIn(f'src="modules/{module}?', html)
                self.assertIn(f"modules/{module}?", adapter)
        positions = [adapter.index(f"modules/{module}?") for module in modules]
        self.assertEqual(positions, sorted(positions))
        self.assertIn("for(const src of APP_SCRIPT_ASSETS) await loadScript(src)", adapter)
        self.assertIn("async function showApp()", adapter)

    def test_visionnaire_logic_remains_separate_from_its_visual_styles(self):
        visionnaire_js = (ROOT / "modules" / "visionnaire.js").read_text(encoding="utf-8")
        visionnaire_css = (ROOT / "visionnaire.css").read_text(encoding="utf-8")
        self.assertIn("const inspectCharacter = (character,profile)", visionnaire_js)
        self.assertIn(".visionnaire-page", visionnaire_css)
        self.assertNotIn("<script", visionnaire_css)
        self.assertFalse((ROOT / "modules" / "sithari.js").exists())

    def test_duplicate_selector_debt_does_not_grow(self):
        for filename, maximum in BASELINE_EXTRA_SELECTOR_BLOCKS.items():
            with self.subTest(stylesheet=filename):
                css = (ROOT / filename).read_text(encoding="utf-8")
                self.assertLessEqual(
                    repeated_selector_extras(css),
                    maximum,
                    f"{filename} gained repeated selector blocks; review the cascade before adding another override.",
                )


if __name__ == "__main__":
    unittest.main()
