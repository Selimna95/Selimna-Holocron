# Audit de maintenance CSS — chantier 3

## Architecture actuelle

Les feuilles de style sont séparées par responsabilité et chargées dans cet ordre :

1. `app.css` — structure, thème et composants communs.
2. `visionnaire.css` — présentation propre au module Visionnaire.
3. `holocron-system.css` — tokens et raffinements transversaux.
4. `entrance.css` — entrée du temple, choix des holocrons et règles statiques associées.

Le petit fichier `holocron-static.css` a été fusionné à la fin de `entrance.css`. Son ordre de cascade est donc conservé : ses neutralisations d’animations restent postérieures aux règles de l’entrée.

Il n’y a pas de fusion massive de `app.css` ou `holocron-system.css` dans cette étape. Ces feuilles contiennent des règles actives et des répétitions sensibles aux media queries ; elles ne doivent être consolidées qu’avec une comparaison visuelle déterministe.

## Dette de sélecteurs répétées

Le test `tests/test_css_maintenance.py` conserve les plafonds mesurés dans le dépôt :

| Feuille | Occurrences supplémentaires de sélecteurs répétées autorisées |
|---|---:|
| `app.css` | 585 |
| `holocron-system.css` | 239 |
| `visionnaire.css` | 4 |

Ces chiffres sont des garde-fous de maintenance, pas un nombre de bugs confirmés. Les répétitions à l’intérieur de media queries ou de keyframes peuvent être légitimes.

Une passe complémentaire retire onze règles exactes déjà couvertes par un breakpoint supérieur ou par une version ultérieure du même composant dans `app.css`. Les deux répétitions de keyframes et les règles responsive réellement nécessaires sont conservées. Le plafond de `app.css` passe de 596 à 585.

## Consolidations sûres réalisées

- Suppression du doublon exact de l'état actif du lien Codex.
- Suppression d'un bloc de quatre déclarations de base du Sanctuaire répété à l'identique.
- Suppression du masquage mobile des lignes d'énergie déjà couvert par le breakpoint supérieur.
- Suppression de deux media queries vides sans déclaration.

Le plafond de `holocron-system.css` passe de 249 à 243 occurrences supplémentaires. Les snapshots bureau/mobile doivent rester pixel-identiques.

## Validation visuelle

Le workflow `browser-smoke` capture des snapshots Playwright reproductibles du portail, du Sanctuaire, du Codex, de Seigneur Sith, du Visionnaire et de la Salle du Conseil bleue, en bureau et mobile. Les animations et transitions sont neutralisées pendant la capture. Les images sont conservées comme artefact CI pour revue visuelle avant toute consolidation plus large.

Le smoke test conserve aussi ses contrôles fonctionnels de navigation et de structure. Une modification ultérieure du thème ou de la cascade devra comparer les snapshots avant/après ; aucune fusion de règles actives ne doit être faite sur la seule base d’un doublon textuel.

## Règles de prudence

- Modifier une règle existante avant d’ajouter un correctif concurrent.
- Conserver les media queries et le chargement des feuilles dans leur ordre testé.
- Ne pas mélanger présentation CSS et logique métier.
- Respecter `prefers-reduced-motion`.
- Garder le rouge pour les sémantiques du Sanctuaire et le bleu pour la Salle du Conseil.
