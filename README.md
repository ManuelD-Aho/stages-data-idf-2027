# Stages Data, IA & Machine Learning en Île-de-France (Avril 2027)

Site interactif filtrable regroupant **1 486 offres uniques de stage** en Data, IA, Machine Learning, Data Engineering et BI en Île-de-France, arrêtées au **31 décembre 2026**.

## Contenu

- **1 486 offres uniques** issues de `9 463` annonces brutes parcourues sur `11 792` sites ATS d'entreprises et portails publics (`27` sources contributrices), après suppression de `882` doublons.
- **`1 106` offres datées novembre–décembre 2026** (`721` en décembre, `385` en novembre) et `380` annonces actives non datées.
- **Séparation stricte par niveau d'études** dans 5 onglets :
  - **`Bac+3`** (`20` offres) : uniquement Bac+2/3, Bac+3 et Bac+3/4/5.
  - **`Autres Bac+`** (`534` offres) : Bac+4, Bac+4/5, Bac+5 et PhD / Doctorat.
  - **`Non précisé`** (`932` offres) : annonces publiques sans niveau d'études indiqué dans le flux source.
  - **`Analyse`** : graphiques interactifs par niveau, domaine, département, démarrage, stack, recruteur et source.
  - **`Suivi`** : favoris, statuts et notes persistés localement dans le navigateur (`localStorage`) + export CSV.

## Fichiers publiés

- `index.html`, `assets/styles.css`, `assets/app.js` : interface web statique (sans dépendance build, fonctionne aussi en `file://`).
- `data/offers_bundle.js` : jeu de données embarqué pour affichage immédiat.
- `data/offers_verified.json` : jeu de données complet en JSON.
- `data/stats.json` : statistiques agrégées.

## Sources et limites

Sources ouvertes principales : Welcome to the Jungle, the-inroad (liens vers sites carrières publics), 1jeune1solution, Glassdoor FR, Adzuna FR, Jobijoba, Meteojob, SmartRecruiters, LinkedIn Jobs (`100` cartes publiques avant `HTTP 429`), Orange Jobs, SuccessFactors, Station F, France Travail, Lever, Ashby, Workday, Workable, TalentSoft, TotalEnergies, Inria, Recruitee, Greenhouse, Talent.com FR.

Les plateformes protégées par CAPTCHA, Cloudflare ou connexion obligatoire (`APEC`, `HelloWork`, `ChooseYourBoss`, `Cadremploi`, `Jooble`, `Monster FR`, `Indeed FR`, `Optioncarriere`, `JobTeaser`, `Reddit`) n'ont pas été contournées.
