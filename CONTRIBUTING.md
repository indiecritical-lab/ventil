# Contribuer à Ventil

Merci de votre intérêt ! Ventil est un petit projet maintenu sur le temps libre : les contributions sont bienvenues, surtout les corrections de calcul sourcées, les retours d'utilisateurs d'autres banques et les améliorations de la documentation.

> *English: contributions are welcome in English too. The app and its docs are French-first; please keep French texts in French and add the English version in `src/lib/i18n/en.ts`.*

## Avant de commencer

- **Une question ?** Ouvrez une [discussion](../../discussions) plutôt qu'un ticket.
- **Un bug ou une idée ?** Ouvrez un ticket avec le modèle proposé. Pour un changement important, discutons-en dans un ticket avant d'écrire le code.
- **Une faille de sécurité ?** Ne l'ouvrez pas en public : suivez [SECURITY.md](SECURITY.md).
- **Une règle fiscale ou sociale ?** Donnez la source (BOFiP, service-public.fr, urssaf.fr, Légifrance…). Ventil donne des estimations ; un calcul plus juste mais non sourcé ne peut pas être vérifié.
- **Jamais de vraies données** dans un ticket, un test ou une capture : chiffres, IBAN, noms de société et clés API doivent être fictifs.

## Installer le projet

Node.js 26 (ou 22 et plus) et npm.

```bash
npm ci
npm run dev        # http://localhost:3000 ; sans APP_PASSWORD, pas d'écran de connexion
```

La base SQLite est créée dans `data/` (ou au chemin de `DATABASE_PATH`).

## Vérifications

La CI lance exactement ceci ; lancez-le avant d'ouvrir une pull request :

```bash
npm run typecheck
npm run lint
npm run format:check   # npm run format pour corriger
npm test
npm run build
```

`PDF_OUT=/tmp/ventil npm test` garde les PDF générés par les tests, pour les regarder.

## Conventions

- **Calculs** : les fonctions de `src/lib/pockets/` et `src/lib/planning/` sont pures et testées. Tout changement de calcul vient avec un test, et avec la mise à jour de [docs/MATH.md](docs/MATH.md) si la règle change.
- **Montants** : arrondis uniquement avec `round2`, `toCents` et `toEuros` (`src/lib/money.ts`).
- **Mois** : passez par `src/lib/months.ts` (`monthIndex`, `addMonths`…), jamais `année * 12 + mois` à la main.
- **Données d'une société** : toute requête passe par `cid()` ; les routes API sont enveloppées par `scoped()` et les pages par `withCompany()`.
- **Textes** : tout texte affiché est dans `src/lib/i18n/fr.ts` et `en.ts`. La documentation (`README.md`, `docs/`) est en français.
- **Style** : Prettier (largeur 140) et ESLint décident ; pas de débat de format en revue.
- **Interface** : pour un changement visible, joignez une capture en thème clair et sombre, avec des données fictives.

## Pull requests

1. Créez une branche depuis `main`.
2. Gardez la pull request centrée sur un sujet ; décrivez le pourquoi, pas seulement le quoi.
3. Remplissez le modèle de pull request et vérifiez que la CI est verte.
4. Les pull requests sont fusionnées en *squash* : le titre devient le message du commit, écrivez-le comme une phrase claire.

En contribuant, vous acceptez que votre contribution soit publiée sous la licence du projet, [GNU AGPL v3.0](LICENSE).

## Publier une version (mainteneur)

Poussez un tag `vX.Y.Z` sur `main` : le workflow *Release* construit l'image Docker (amd64 et arm64), la publie sur `ghcr.io` et crée la release GitHub avec les notes générées.
