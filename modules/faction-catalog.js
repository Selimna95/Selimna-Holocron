/* Faction labels are an explicit UI vocabulary; membership itself comes only
 * from category IDs generated from the same pinned Crinolo gameData source. */
(function (root) {
  "use strict";

  const CATEGORY_LABELS = Object.freeze({
    profession_jedi: "Jedi",
    profession_sith: "Sith",
    profession_scoundrel: "Scoundrel",
    profession_clonetrooper: "Clone Trooper",
    profession_bountyhunter: "Bounty Hunter",
    profession_smuggler: "Smuggler",
    profession_inquisitorius: "Inquisitorius",
    species_ewok: "Ewok",
    species_droid: "Droid",
    species_geonosian: "Geonosian",
    species_tusken: "Tusken",
    affiliation_212th: "212th",
    affiliation_501st_visible: "501st",
    affiliation_mandalorian: "Mandalorian",
    affiliation_rebels: "Rebel",
    affiliation_phoenix: "Phoenix",
    affiliation_rogue_one: "Rogue One",
    affiliation_rebelfighter: "Rebel Fighter",
    affiliation_republic: "Galactic Republic",
    affiliation_spectre: "Spectre",
    affiliation_oldrepublic: "Old Republic",
    affiliation_empire: "Empire",
    affiliation_imperialtrooper: "Imperial Trooper",
    affiliation_nightsisters: "Nightsister",
    affiliation_resistance: "Resistance",
    affiliation_firstorder: "First Order",
    affiliation_separatist: "Separatist",
    affiliation_sithempire: "Sith Empire",
    affiliation_badbatch: "Bad Batch",
    affiliation_imperialremnant: "Imperial Remnant",
    affiliation_huttcartel: "Hutt Cartel",
    affiliation_jedivanguard: "Jedi Vanguard",
    affiliation_imperialsecuritybureau: "Imperial Security Bureau",
    affiliation_newrepublic: "New Republic"
  });

  function forCharacter(character, factionData) {
    const baseId = String(character?.baseId ?? character?.base_id ?? character?.defId ?? "").trim();
    if (!baseId || !factionData || factionData.schemaVersion !== 1 ||
        !factionData.source?.commit || !factionData.units || typeof factionData.units !== "object") return [];
    const categoryIds = factionData.units[baseId];
    if (!Array.isArray(categoryIds)) return [];
    return [...new Set(categoryIds.map(id => CATEGORY_LABELS[String(id)]).filter(Boolean))];
  }

  root.HolocronFactionCatalog = Object.freeze({
    categoryLabels: CATEGORY_LABELS,
    forCharacter
  });
})(typeof window !== "undefined" ? window : globalThis);
